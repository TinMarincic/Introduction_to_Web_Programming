<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * The old site inserted ski-school sign-ups without a status (NULL). Every
 * query filters on status <> 'cancelled', which is never true for NULL, so
 * those bookings would vanish from lists, capacity counts and conflict
 * checks. Backfill them as confirmed (what the old site meant) and make the
 * column NOT NULL so it cannot happen again. Safe to re-run.
 */
return static function (Migrator $m): void {
    if (!$m->tableExists('bookings') || $m->column('bookings', 'status') === null) {
        return;
    }
    $n = $m->exec("UPDATE bookings SET status = 'confirmed' WHERE status IS NULL");
    if ($n > 0) {
        $m->note("set status 'confirmed' on {$n} bookings that had none");
    }
    $m->modifyColumn(
        'bookings',
        'status',
        "ENUM('confirmed','pending','cancelled') NOT NULL DEFAULT 'confirmed'",
        "enum('confirmed','pending','cancelled')",
        false,
        'confirmed'
    );
};
