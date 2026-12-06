<?php

declare(strict_types=1);

namespace UniSport;

use RuntimeException;

/**
 * Typed access to configuration from environment variables.
 *
 * Secrets never have fallback values. In production a missing required value
 * is a configuration error (logged, generic 500 to the client).
 */
final class Config
{
    public static function get(string $name, ?string $default = null): ?string
    {
        $value = $_ENV[$name] ?? $_SERVER[$name] ?? getenv($name);
        if ($value === false || $value === null) {
            return $default;
        }
        $value = trim((string) $value);
        return $value === '' ? $default : $value;
    }

    public static function required(string $name): string
    {
        $value = self::get($name);
        if ($value === null) {
            throw new RuntimeException("Missing required configuration value {$name}");
        }
        return $value;
    }

    public static function bool(string $name, bool $default = false): bool
    {
        $value = self::get($name);
        if ($value === null) {
            return $default;
        }
        return in_array(strtolower($value), ['1', 'true', 'yes', 'on'], true);
    }

    public static function int(string $name, int $default): int
    {
        $value = self::get($name);
        if ($value === null || !preg_match('/^-?\d+\z/', $value)) {
            return $default;
        }
        return (int) $value;
    }

    public static function env(): string
    {
        return self::get('APP_ENV', 'production');
    }

    public static function isProduction(): bool
    {
        return self::env() === 'production';
    }

    public static function isTesting(): bool
    {
        return self::env() === 'testing';
    }

    public static function debug(): bool
    {
        // Debug output is never allowed in production, whatever APP_DEBUG says.
        return !self::isProduction() && self::bool('APP_DEBUG', false);
    }

    public static function timezone(): string
    {
        return self::get('TIMEZONE', 'Europe/Sarajevo');
    }

    public static function frontendUrl(): string
    {
        return rtrim(self::get('FRONTEND_URL', 'https://skiunisport.com'), '/');
    }

    /** @return list<string> */
    public static function corsOrigins(): array
    {
        $raw = self::get('CORS_ALLOWED_ORIGINS', '');
        $origins = array_filter(array_map('trim', explode(',', (string) $raw)));
        return array_values(array_map(static fn(string $o): string => rtrim($o, '/'), $origins));
    }

    public static function jwtSecret(): string
    {
        $secret = self::required('JWT_SECRET');
        if (strlen($secret) < 32) {
            throw new RuntimeException('JWT_SECRET must be at least 32 bytes long');
        }
        return $secret;
    }

    public static function jwtTtl(): int
    {
        $ttl = self::int('JWT_TTL_SECONDS', 86400);
        return max(300, min($ttl, 7 * 86400));
    }

    /**
     * Validates configuration that must exist in production, so a broken
     * deploy fails loudly in the logs instead of running with weak defaults.
     *
     * @return list<string> problems found (empty when fine)
     */
    public static function productionProblems(): array
    {
        $problems = [];
        foreach (['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'JWT_SECRET', 'CRON_SECRET', 'CORS_ALLOWED_ORIGINS', 'FRONTEND_URL'] as $name) {
            if (self::get($name) === null) {
                $problems[] = "{$name} is not set";
            }
        }
        if (self::get('JWT_SECRET') !== null && strlen((string) self::get('JWT_SECRET')) < 32) {
            $problems[] = 'JWT_SECRET is shorter than 32 bytes';
        }
        if (self::get('CRON_SECRET') !== null && strlen((string) self::get('CRON_SECRET')) < 24) {
            $problems[] = 'CRON_SECRET is shorter than 24 characters';
        }
        return $problems;
    }
}
