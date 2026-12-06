<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * Differences found in the real 2025/26 production schema that the v2
 * migration did not cover, so that an upgraded production database ends up
 * with exactly the structure of a fresh install:
 *
 * - bookings.instructor_id and availabilitycalendar.instructor_id had
 *   ON DELETE CASCADE: deleting an instructor row would silently delete
 *   their booking history. v2 never cascades (instructors with history are
 *   soft-deleted); the constraints are re-created without it.
 * - Both columns also had a separate single-column index named after the
 *   foreign key, redundant with the v2 composite indexes; it is dropped.
 *
 * Safe to re-run.
 */
return static function (Migrator $m): void {
    $targets = [
        'bookings' => ['composite' => 'idx_bookings_instructor_date', 'fk' => 'bookings_ibfk_2'],
        'availabilitycalendar' => ['composite' => 'uniq_availability_instructor_date', 'fk' => 'availabilitycalendar_ibfk_1'],
    ];
    foreach ($targets as $table => $t) {
        if (!$m->tableExists($table) || !$m->indexExists($table, $t['composite'])) {
            continue;
        }
        $fk = $m->foreignKeyOn($table, 'instructor_id');
        $rule = $fk === null ? null : $m->foreignKeyDeleteRule($table, $fk);
        if ($fk !== null && !in_array($rule, ['NO ACTION', 'RESTRICT'], true)) {
            $m->exec("ALTER TABLE `{$table}` DROP FOREIGN KEY `{$fk}`");
            $m->note("dropped foreign key {$table}.{$fk} (ON DELETE {$rule})");
            $fk = null;
        }
        $stmt = $m->pdo->prepare(
            "SELECT INDEX_NAME FROM information_schema.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t AND NON_UNIQUE = 1
             GROUP BY INDEX_NAME HAVING COUNT(*) = 1 AND MAX(COLUMN_NAME) = 'instructor_id'"
        );
        $stmt->execute(['t' => $table]);
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $index) {
            $m->exec("ALTER TABLE `{$table}` DROP INDEX `{$index}`");
            $m->note("dropped redundant index {$table}.{$index} (covered by {$t['composite']})");
        }
        if ($fk === null) {
            $m->exec("ALTER TABLE `{$table}` ADD CONSTRAINT `{$t['fk']}` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`)");
            $m->note("added {$table}.{$t['fk']} without ON DELETE CASCADE");
        }
    }
};
