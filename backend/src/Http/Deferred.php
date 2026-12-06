<?php

declare(strict_types=1);

namespace UniSport\Http;

use Flight;
use Throwable;

/**
 * "Respond first, then do the slow work."
 *
 * Jobs (emails) queued during a request run only after the complete JSON
 * response has been sent and flushed to the client. Response time then no
 * longer depends on the mail provider, so it cannot reveal whether an
 * account exists (forgot password, resend verification, registration), and
 * a slow provider does not delay bookings.
 *
 * Under Apache mod_php there is no fastcgi_finish_request(); the response
 * carries Content-Length and Connection: close, output buffers are flushed,
 * and the client has the whole response while PHP keeps running
 * (ignore_user_abort). mod_deflate is disabled in the image so the body is
 * not held back for compression.
 */
final class Deferred
{
    /** @var list<array{name:string, job:callable}> */
    private static array $jobs = [];

    public static function push(string $name, callable $job): void
    {
        self::$jobs[] = ['name' => $name, 'job' => $job];
        // The response that is about to be built must tell the client the
        // connection will be closed after the body.
        try {
            Flight::response()->header('Connection', 'close');
        } catch (Throwable) {
            // Outside an HTTP request (CLI): nothing to do.
        }
    }

    public static function pending(): int
    {
        return count(self::$jobs);
    }

    /** Called after the response has been sent. */
    public static function run(): void
    {
        if (self::$jobs === []) {
            return;
        }
        ignore_user_abort(true);
        if (PHP_SAPI !== 'cli') {
            while (ob_get_level() > 0) {
                @ob_end_flush();
            }
            flush();
            if (function_exists('fastcgi_finish_request')) {
                fastcgi_finish_request();
            }
        }
        @set_time_limit(120);
        $jobs = self::$jobs;
        self::$jobs = [];
        foreach ($jobs as $entry) {
            try {
                ($entry['job'])();
            } catch (Throwable $e) {
                error_log(sprintf('[unisport] deferred job "%s" failed: %s: %s', $entry['name'], get_class($e), $e->getMessage()));
            }
        }
    }

    /** Runs queued jobs immediately (CLI scripts). */
    public static function runNow(): void
    {
        $jobs = self::$jobs;
        self::$jobs = [];
        foreach ($jobs as $entry) {
            try {
                ($entry['job'])();
            } catch (Throwable $e) {
                error_log(sprintf('[unisport] job "%s" failed: %s', $entry['name'], $e->getMessage()));
            }
        }
    }
}
