<?php

declare(strict_types=1);

namespace UniSport\Http;

use Flight;

final class Response
{
    public const JSON_FLAGS = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION;

    /** @param mixed $data */
    public static function json($data, int $status = 200): void
    {
        Flight::response()
            ->status($status)
            ->header('Content-Type', 'application/json; charset=utf-8')
            ->write(json_encode($data, self::JSON_FLAGS));
    }

    /** Marks the response as private/uncacheable (authenticated data). */
    public static function noStore(): void
    {
        Flight::response()->header('Cache-Control', 'no-store');
    }
}
