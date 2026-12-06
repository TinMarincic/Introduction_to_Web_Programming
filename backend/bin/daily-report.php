<?php

declare(strict_types=1);

// Sends the daily report to the admin, once per date (like POST /cron/daily-report).
// Usage: php bin/daily-report.php [YYYY-MM-DD] [--force]
//   --force  send again even if the report for that date already went out

require __DIR__ . '/../vendor/autoload.php';

use UniSport\App;
use UniSport\Http\Validator;
use UniSport\Service\ReportService;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

App::bootstrapEnvironment(dirname(__DIR__));

$args = array_slice($argv, 1);
$force = in_array('--force', $args, true);
$args = array_values(array_filter($args, static fn(string $a): bool => $a !== '--force'));
$date = $args[0] ?? null;
if (count($args) > 1 || ($date !== null && !Validator::isDate($date))) {
    fwrite(STDERR, "Usage: php bin/daily-report.php [YYYY-MM-DD] [--force]\n");
    exit(2);
}

try {
    $result = (new ReportService())->sendDailyReport($date, $force);
    fwrite(STDOUT, json_encode($result) . PHP_EOL);
    exit(!$result['sent'] && !$result['already_sent'] ? 1 : 0);
} catch (Throwable $e) {
    fwrite(STDERR, 'Daily report failed: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
