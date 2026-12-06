<?php

declare(strict_types=1);

namespace UniSport\Routes;

use Flight;
use UniSport\Config;
use UniSport\Http\ApiException;
use UniSport\Http\Response;
use UniSport\Service\ReportService;

final class CronRoutes
{
    public static function register(): void
    {
        Flight::route('POST /cron/daily-report', static function (): void {
            $expected = Config::get('CRON_SECRET');
            $given = (string) ($_SERVER['HTTP_X_CRON_SECRET'] ?? '');
            if ($expected === null || strlen($expected) < 24) {
                error_log('[unisport] CRON_SECRET is not configured (min 24 chars)');
                throw new ApiException(503, 'Cron nije podešen.', 'cron_disabled');
            }
            if ($given === '' || !hash_equals($expected, $given)) {
                throw ApiException::forbidden('Pristup odbijen.');
            }
            $result = (new ReportService())->sendDailyReport();
            Response::json(['sent' => $result['sent'], 'bookings' => $result['bookings']]);
        });
    }
}
