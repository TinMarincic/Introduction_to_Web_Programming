<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * Additive only (nothing is changed or removed):
 *
 * - bookings.cancelled_at / bookings.cancelled_by: a cancellation now sets
 *   status 'cancelled' and keeps the row (it used to be deleted), with when
 *   and by which account. Nullable, no default, no foreign key (the column
 *   is an audit note; user rows are never hard-deleted once they have
 *   bookings anyway).
 * - report_runs: one row per date the daily report was sent, so a repeated
 *   cron call does not send it twice.
 *
 * Safe to re-run: each step checks the current structure first.
 */
return static function (Migrator $m): void {
    if ($m->tableExists('bookings')) {
        $m->addColumn('bookings', 'cancelled_at', 'DATETIME DEFAULT NULL');
        $m->addColumn('bookings', 'cancelled_by', 'INT DEFAULT NULL');
    }
    if (!$m->tableExists('report_runs')) {
        $m->exec('CREATE TABLE IF NOT EXISTS `report_runs` (
            `report_date` DATE NOT NULL,
            `sent_at` DATETIME DEFAULT NULL,
            `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (`report_date`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci');
        $m->note('created table report_runs');
    }
};
