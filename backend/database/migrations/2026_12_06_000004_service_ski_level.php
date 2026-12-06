<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * Ski school is sold in two levels with different prices (production: "Ski
 * Škola za Početnike" and "Ski Škola za Napredne"). services.ski_level says
 * which level a ski_school service is for; POST /bookings/ski-school picks
 * the service by the level the parent chose. Filled from the names once;
 * existing bookings keep their service_id (the old site stored every
 * sign-up under the beginners' service). Safe to re-run.
 */
return static function (Migrator $m): void {
    if (!$m->tableExists('services')) {
        return;
    }
    $m->addColumn('services', 'ski_level', "ENUM('početnik','napredni') DEFAULT NULL");
    // The collation is accent-insensitive: 'početn%' also matches 'pocetn%'.
    $beginners = $m->exec(
        "UPDATE services SET ski_level = 'početnik'
         WHERE category = 'ski_school' AND ski_level IS NULL AND LOWER(name) LIKE '%početn%'"
    );
    $advanced = $m->exec(
        "UPDATE services SET ski_level = 'napredni'
         WHERE category = 'ski_school' AND ski_level IS NULL AND LOWER(name) LIKE '%napred%'"
    );
    if ($beginners + $advanced > 0) {
        $m->note("ski-school services: {$beginners} set to level početnik, {$advanced} to napredni");
    }
};
