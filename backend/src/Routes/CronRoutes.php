<?php

declare(strict_types=1);

namespace UniSport\Routes;

use Flight;
use UniSport\Config;
use UniSport\Http\ApiException;
use UniSport\Http\Response;
use UniSport\Service\MaintenanceService;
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
            // Housekeeping first: it must not depend on the email provider.
            $cleanup = (new MaintenanceService())->run();
            $result = (new ReportService())->sendDailyReport();
            if (!$result['sent'] && !$result['already_sent']) {
                // A non-2xx answer makes cron-job.org report the failure.
                throw new ApiException(502, 'Izvještaj nije poslan.', 'mail_failed');
            }
            Response::json([
                'sent' => $result['sent'],
                'already_sent' => $result['already_sent'],
                'bookings' => $result['bookings'],
                'ski_school' => $result['ski_school'],
                'cleanup' => $cleanup,
            ]);
        });
    }
}
