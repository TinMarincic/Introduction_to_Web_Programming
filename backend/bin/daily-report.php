<?php

declare(strict_types=1);

// Sends today's private-lesson report to the admin. Usage: php bin/daily-report.php [YYYY-MM-DD]

require __DIR__ . '/../vendor/autoload.php';

use UniSport\App;
use UniSport\Http\Validator;
use UniSport\Service\ReportService;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

App::bootstrapEnvironment(dirname(__DIR__));

$date = $argv[1] ?? null;
if ($date !== null && !Validator::isDate($date)) {
    fwrite(STDERR, "Usage: php bin/daily-report.php [YYYY-MM-DD]\n");
    exit(2);
}

try {
    $result = (new ReportService())->sendDailyReport($date);
    fwrite(STDOUT, json_encode($result) . PHP_EOL);
    exit($result['bookings'] > 0 && !$result['sent'] ? 1 : 0);
} catch (Throwable $e) {
    fwrite(STDERR, 'Daily report failed: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
