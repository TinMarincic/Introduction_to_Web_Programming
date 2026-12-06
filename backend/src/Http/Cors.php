<?php

declare(strict_types=1);

namespace UniSport\Http;

use Flight;
use UniSport\Config;

final class Cors
{
    /**
     * Adds CORS and security headers. Returns true when the request was a
     * preflight that has been fully answered.
     */
    public static function apply(): bool
    {
        $response = Flight::response();
        $response->header('X-Content-Type-Options', 'nosniff');
        $response->header('Referrer-Policy', 'no-referrer');
        $response->header('X-Frame-Options', 'DENY');
        $response->header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
        $response->header('Vary', 'Origin');
        if (Config::isProduction()) {
            $response->header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }

        $origin = rtrim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''), '/');
        $allowed = $origin !== '' && in_array($origin, Config::corsOrigins(), true);
        if ($allowed) {
            $response->header('Access-Control-Allow-Origin', $origin);
            $response->header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
            $response->header('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
            $response->header('Access-Control-Max-Age', '600');
            // Lets the frontend read how long to wait after a 429.
            $response->header('Access-Control-Expose-Headers', 'Retry-After');
        }

        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
            $response->status(204);
            $response->send();
            return true;
        }
        return false;
    }
}
