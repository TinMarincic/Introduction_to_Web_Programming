<?php

declare(strict_types=1);

namespace UniSport\Http;

use Flight;

/** Reads request input. Only whitelisted keys are ever read by callers. */
final class Input
{
    /** @var array<string, mixed>|null */
    private static ?array $jsonCache = null;

    /**
     * The JSON request body as an associative array. Empty body = [].
     *
     * @return array<string, mixed>
     */
    public static function json(): array
    {
        if (self::$jsonCache !== null) {
            return self::$jsonCache;
        }
        $raw = Flight::request()->getBody();
        if (trim($raw) === '') {
            return self::$jsonCache = [];
        }
        try {
            $data = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw ApiException::badRequest('Neispravan JSON zahtjev.', 'invalid_json');
        }
        if (!is_array($data) || ($data !== [] && array_is_list($data))) {
            throw ApiException::badRequest('Zahtjev mora biti JSON objekat.', 'invalid_json');
        }
        return self::$jsonCache = $data;
    }

    /** Form field from a multipart request. */
    public static function post(string $key): ?string
    {
        $value = $_POST[$key] ?? null;
        return is_string($value) ? $value : null;
    }

    public static function query(string $key): ?string
    {
        $value = $_GET[$key] ?? null;
        return is_string($value) ? $value : null;
    }

    /** Path parameter that must be a positive integer id. */
    public static function id(string $raw): int
    {
        if (!preg_match('/^[1-9]\d{0,9}\z/', $raw)) {
            throw ApiException::notFound();
        }
        return (int) $raw;
    }

    public static function resetCache(): void
    {
        self::$jsonCache = null;
    }
}
