<?php

declare(strict_types=1);

// Applies pending database migrations. Usage: php bin/migrate.php
// Reads DB_* settings from the environment (or .env in the backend folder).

require __DIR__ . '/../vendor/autoload.php';

use UniSport\App;
use UniSport\Database;
use UniSport\Migrations\Migrator;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

App::bootstrapEnvironment(dirname(__DIR__));

try {
    $migrator = new Migrator(
        Database::connection(),
        dirname(__DIR__) . '/database/migrations',
        dirname(__DIR__) . '/database/ensure',
    );
    $applied = $migrator->run();
    foreach ($migrator->log as $line) {
        fwrite(STDOUT, $line . PHP_EOL);
    }
    fwrite(STDOUT, $applied === [] ? "Database is up to date.\n" : 'Applied: ' . implode(', ', $applied) . PHP_EOL);
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, 'Migration failed: ' . get_class($e) . ': ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
