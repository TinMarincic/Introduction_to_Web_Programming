<?php

declare(strict_types=1);

namespace UniSport\Security;

/** One-time tokens for email verification and password reset. */
final class Tokens
{
    /** Raw token sent by email (64 hex chars). */
    public static function generate(): string
    {
        return bin2hex(random_bytes(32));
    }

    /** What we store: sha256 hex of the raw token (same as MySQL SHA2(x, 256)). */
    public static function hash(string $raw): string
    {
        return hash('sha256', $raw);
    }

    public static function looksValid(mixed $raw): bool
    {
        return is_string($raw) && preg_match('/^[a-f0-9]{64}\z/', $raw) === 1;
    }
}
