<?php

declare(strict_types=1);

namespace UniSport\Http;

use UniSport\Config;

/**
 * Client IP for rate limiting.
 *
 * Without a trusted proxy we use REMOTE_ADDR. Behind N trusted proxies that
 * each append to X-Forwarded-For (Render adds one hop), the client address is
 * the N-th entry from the right; anything further left is client-controlled.
 */
final class ClientIp
{
    public static function get(): string
    {
        $remote = (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
        $hops = Config::int('TRUSTED_PROXY_HOPS', 0);
        if ($hops <= 0) {
            return $remote;
        }
        $header = (string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? '');
        if ($header === '') {
            return $remote;
        }
        $parts = array_values(array_filter(array_map('trim', explode(',', $header)), static fn(string $p): bool => $p !== ''));
        $count = count($parts);
        if ($count === 0) {
            return $remote;
        }
        $candidate = $parts[max(0, $count - $hops)];
        return filter_var($candidate, FILTER_VALIDATE_IP) !== false ? $candidate : $remote;
    }
}
