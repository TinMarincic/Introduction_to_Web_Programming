<?php

declare(strict_types=1);

namespace UniSport\Dao;

use PDO;
use UniSport\Database;

/**
 * Minimal query helpers. Every DAO writes explicit SQL with fixed column
 * lists; request data is only ever bound as values.
 */
abstract class BaseDao
{
    protected PDO $pdo;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? Database::connection();
    }

    /** @return list<array<string, mixed>> */
    protected function all(string $sql, array $params = []): array
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** @return array<string, mixed>|null */
    protected function one(string $sql, array $params = []): ?array
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    protected function scalar(string $sql, array $params = []): mixed
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $value = $stmt->fetchColumn();
        return $value === false ? null : $value;
    }

    protected function exec(string $sql, array $params = []): int
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->rowCount();
    }

    protected function insert(string $sql, array $params = []): int
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return (int) $this->pdo->lastInsertId();
    }

    /**
     * Runs $fn inside a transaction (rolls back on any exception).
     *
     * @template T
     * @param callable(): T $fn
     * @return T
     */
    public function transaction(callable $fn): mixed
    {
        if ($this->pdo->inTransaction()) {
            return $fn();
        }
        $this->pdo->beginTransaction();
        try {
            $result = $fn();
            $this->pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Builds "col = :col" assignments for an UPDATE from an already
     * whitelisted map (keys must come from code, never from input).
     *
     * @param array<string, mixed> $fields
     * @param list<string> $allowed
     * @return array{0:string, 1:array<string, mixed>}
     */
    protected static function assignments(array $fields, array $allowed): array
    {
        $parts = [];
        $params = [];
        foreach ($fields as $column => $value) {
            if (!in_array($column, $allowed, true) || !preg_match('/^[a-z_]+$/', $column)) {
                throw new \LogicException("Column {$column} is not allowed");
            }
            $parts[] = "`{$column}` = :set_{$column}";
            $params['set_' . $column] = $value;
        }
        return [implode(', ', $parts), $params];
    }
}
