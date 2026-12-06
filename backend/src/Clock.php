<?php

declare(strict_types=1);

namespace UniSport;

use DateTimeImmutable;
use DateTimeZone;

/** Local (Europe/Sarajevo) time helpers. All "today" logic goes through here. */
final class Clock
{
    public static function zone(): DateTimeZone
    {
        return new DateTimeZone(Config::timezone());
    }

    public static function now(): DateTimeImmutable
    {
        return new DateTimeImmutable('now', self::zone());
    }

    public static function today(): string
    {
        return self::now()->format('Y-m-d');
    }

    /** Local datetime string for DATETIME columns. */
    public static function nowSql(): string
    {
        return self::now()->format('Y-m-d H:i:s');
    }

    public static function inSeconds(int $seconds): string
    {
        return self::now()->modify('+' . $seconds . ' seconds')->format('Y-m-d H:i:s');
    }

    public static function monthBounds(): array
    {
        $now = self::now();
        return [$now->format('Y-m-01'), $now->format('Y-m-t')];
    }
}
