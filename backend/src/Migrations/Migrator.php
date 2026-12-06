<?php

declare(strict_types=1);

namespace UniSport\Migrations;

use PDO;

/**
 * Applies database/migrations/*.php in name order, once each, then runs every
 * database/ensure/*.php check (on every run, never recorded).
 *
 * Every migration must be idempotent on its own (checks information_schema
 * before each change) because MySQL/TiDB DDL is not transactional: if a run
 * is interrupted, re-running it completes the remaining steps.
 *
 * Ensure steps are for conditions that may only become satisfiable later,
 * e.g. a unique index that needs someone to resolve duplicate rows first:
 * they apply the change as soon as it is safe and otherwise print a WARNING
 * on every run until the data is fixed.
 */
final class Migrator
{
    /** @var list<string> */
    public array $log = [];

    public function __construct(
        public readonly PDO $pdo,
        private readonly string $directory,
        private readonly ?string $ensureDirectory = null,
    ) {
    }

    /** @return list<string> versions applied in this run */
    public function run(): array
    {
        $this->pdo->exec(
            'CREATE TABLE IF NOT EXISTS schema_migrations (
                version VARCHAR(100) NOT NULL,
                applied_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (version)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci'
        );
        $done = $this->pdo->query('SELECT version FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN);
        $applied = [];
        $files = glob(rtrim($this->directory, '/') . '/*.php') ?: [];
        sort($files, SORT_STRING);
        foreach ($files as $file) {
            $version = basename($file, '.php');
            if (in_array($version, $done, true)) {
                continue;
            }
            $this->note("== applying {$version}");
            $migration = require $file;
            $migration($this);
            $stmt = $this->pdo->prepare('INSERT INTO schema_migrations (version) VALUES (:v)');
            $stmt->execute(['v' => $version]);
            $applied[] = $version;
        }
        $this->runEnsureSteps();
        return $applied;
    }

    private function runEnsureSteps(): void
    {
        if ($this->ensureDirectory === null) {
            return;
        }
        $files = glob(rtrim($this->ensureDirectory, '/') . '/*.php') ?: [];
        sort($files, SORT_STRING);
        foreach ($files as $file) {
            $step = require $file;
            $step($this);
        }
    }

    public function note(string $message): void
    {
        $this->log[] = $message;
    }

    public function exec(string $sql, array $params = []): int
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->rowCount();
    }

    public function scalar(string $sql, array $params = []): mixed
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $value = $stmt->fetchColumn();
        return $value === false ? null : $value;
    }

    public function tableExists(string $table): bool
    {
        return $this->scalar(
            'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t',
            ['t' => $table]
        ) !== null;
    }

    /** @return array<string, mixed>|null */
    public function column(string $table, string $column): ?array
    {
        $stmt = $this->pdo->prepare(
            'SELECT COLUMN_NAME, DATA_TYPE, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, CHARACTER_MAXIMUM_LENGTH
             FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t AND COLUMN_NAME = :c'
        );
        $stmt->execute(['t' => $table, 'c' => $column]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : array_change_key_case($row, CASE_LOWER);
    }

    public function indexExists(string $table, string $index): bool
    {
        return $this->scalar(
            'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t AND INDEX_NAME = :i LIMIT 1',
            ['t' => $table, 'i' => $index]
        ) !== null;
    }

    /** Name of the foreign key on $table.$column, if any. */
    public function foreignKeyOn(string $table, string $column): ?string
    {
        $name = $this->scalar(
            'SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t AND COLUMN_NAME = :c AND REFERENCED_TABLE_NAME IS NOT NULL
             LIMIT 1',
            ['t' => $table, 'c' => $column]
        );
        return $name === null ? null : (string) $name;
    }

    public function foreignKeyDeleteRule(string $table, string $constraint): ?string
    {
        $rule = $this->scalar(
            'SELECT DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS
             WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = :t AND CONSTRAINT_NAME = :c',
            ['t' => $table, 'c' => $constraint]
        );
        return $rule === null ? null : (string) $rule;
    }

    /** Adds a column when missing. $definition is the full column definition after the name. */
    public function addColumn(string $table, string $column, string $definition): bool
    {
        if ($this->column($table, $column) !== null) {
            return false;
        }
        $this->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$definition}");
        $this->note("added {$table}.{$column}");
        return true;
    }

    /**
     * Changes a column's definition when its current COLUMN_TYPE/nullability/
     * default differ from the target, but only when the data provably fits
     * ($maxLength = longest allowed string, null to skip the check).
     */
    public function modifyColumn(string $table, string $column, string $definition, string $targetType, bool $nullable, ?string $default, ?int $maxLength = null): void
    {
        $current = $this->column($table, $column);
        if ($current === null) {
            $this->addColumn($table, $column, $definition);
            return;
        }
        $same = strtolower((string) $current['column_type']) === strtolower($targetType)
            && ($current['is_nullable'] === 'YES') === $nullable
            && self::sameDefault($current['column_default'], $default);
        if ($same) {
            return;
        }
        if ($maxLength !== null) {
            $longest = (int) $this->scalar("SELECT COALESCE(MAX(CHAR_LENGTH(`{$column}`)), 0) FROM `{$table}`");
            if ($longest > $maxLength) {
                $this->note("KEPT {$table}.{$column} as {$current['column_type']}: existing data up to {$longest} chars exceeds target {$targetType}");
                return;
            }
        }
        if (!$nullable) {
            $nulls = (int) $this->scalar("SELECT COUNT(*) FROM `{$table}` WHERE `{$column}` IS NULL");
            if ($nulls > 0) {
                $this->note("KEPT {$table}.{$column} nullable: {$nulls} rows are NULL");
                return;
            }
        }
        $this->exec("ALTER TABLE `{$table}` MODIFY COLUMN `{$column}` {$definition}");
        $was = $current['column_type'] . ($current['is_nullable'] === 'YES' ? ' NULL' : ' NOT NULL')
            . ' DEFAULT ' . ($current['column_default'] ?? 'NULL');
        $this->note("modified {$table}.{$column}: {$was} -> {$definition}");
    }

    /** Drops a legacy column only when every value is NULL (or the column is absent). */
    public function dropColumnIfEmpty(string $table, string $column): void
    {
        if ($this->column($table, $column) === null) {
            return;
        }
        $used = (int) $this->scalar("SELECT COUNT(*) FROM `{$table}` WHERE `{$column}` IS NOT NULL");
        if ($used > 0) {
            $this->note("KEPT legacy column {$table}.{$column}: {$used} rows contain data");
            return;
        }
        $this->exec("ALTER TABLE `{$table}` DROP COLUMN `{$column}`");
        $this->note("dropped empty legacy column {$table}.{$column}");
    }

    private static function sameDefault(mixed $current, ?string $target): bool
    {
        if ($current === null || $current === 'NULL') {
            return $target === null;
        }
        $c = trim((string) $current, "'");
        return $target !== null && strcasecmp($c, trim($target, "'")) === 0;
    }
}
