<?php

declare(strict_types=1);

namespace UniSport\Http;

use UniSport\Config;

/**
 * Client IP for rate limiting.
 *
 * Resolution order:
 * 1. CLIENT_IP_HEADER (e.g. True-Client-IP or CF-Connecting-IP), when set and
 *    the header holds a valid address. Only use a header that the platform in
 *    front of the app always overwrites, otherwise clients can choose it.
 * 2. TRUSTED_PROXY_HOPS = N: the N-th address from the right of
 *    X-Forwarded-For (each trusted proxy appends one entry; anything further
 *    left is client-controlled).
 * 3. REMOTE_ADDR.
 *
 * GET /admin/diagnostics/request shows the raw values so the right setting
 * can be chosen after deploying.
 */
final class ClientIp
{
    public static function get(): string
    {
        $remote = (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');

        $headerName = Config::get('CLIENT_IP_HEADER');
        if ($headerName !== null && preg_match('/^[A-Za-z0-9-]{1,64}\z/', $headerName)) {
            $value = trim((string) ($_SERVER['HTTP_' . strtoupper(str_replace('-', '_', $headerName))] ?? ''));
            if ($value !== '' && filter_var($value, FILTER_VALIDATE_IP) !== false) {
                return $value;
            }
        }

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

    /**
     * Key for per-IP rate limits: the address itself for IPv4, the /64
     * network for IPv6 (one customer line usually owns a whole /64).
     */
    public static function bucket(?string $ip = null): string
    {
        $ip ??= self::get();
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) !== false) {
            $packed = inet_pton($ip);
            if ($packed !== false && strlen($packed) === 16) {
                $mapped = substr($packed, 0, 12) === str_repeat("\0", 10) . "\xff\xff";
                if ($mapped) {
                    return (string) inet_ntop(substr($packed, 12));
                }
                return (string) inet_ntop(substr($packed, 0, 8) . str_repeat("\0", 8)) . '/64';
            }
        }
        return $ip;
    }
}
