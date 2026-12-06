<?php

declare(strict_types=1);

namespace UniSport\Http;

use DateTimeImmutable;

/**
 * Small, explicit validators. Each returns a clean value or throws a 400
 * ApiException with a Bosnian message naming the field.
 */
final class Validator
{
    /** @param array<string, mixed> $data */
    public static function string(array $data, string $key, string $label, int $min = 1, int $max = 255, bool $required = true): ?string
    {
        $value = $data[$key] ?? null;
        if ($value === null || (is_string($value) && trim($value) === '')) {
            if ($required) {
                throw ApiException::badRequest("Polje \"{$label}\" je obavezno.", 'validation');
            }
            return null;
        }
        if (!is_string($value) && !is_int($value) && !is_float($value)) {
            throw ApiException::badRequest("Polje \"{$label}\" nije ispravno.", 'validation');
        }
        $value = trim((string) $value);
        // Strip ASCII control characters except tab/newline.
        $value = (string) preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $value);
        if (!mb_check_encoding($value, 'UTF-8')) {
            throw ApiException::badRequest("Polje \"{$label}\" nije ispravno.", 'validation');
        }
        $length = mb_strlen($value);
        if ($length < $min) {
            throw ApiException::badRequest("Polje \"{$label}\" je prekratko.", 'validation');
        }
        if ($length > $max) {
            throw ApiException::badRequest("Polje \"{$label}\" je predugo (najviše {$max} znakova).", 'validation');
        }
        return $value;
    }

    /** Single-line text: also rejects line breaks (names, subjects). */
    public static function line(array $data, string $key, string $label, int $min = 1, int $max = 100, bool $required = true): ?string
    {
        $value = self::string($data, $key, $label, $min, $max, $required);
        if ($value !== null && preg_match('/[\r\n\t]/', $value)) {
            throw ApiException::badRequest("Polje \"{$label}\" ne smije sadržavati nove redove.", 'validation');
        }
        return $value;
    }

    public static function email(array $data, string $key = 'email', string $label = 'Email'): string
    {
        $value = self::line($data, $key, $label, 3, 255);
        $value = mb_strtolower((string) $value);
        if (filter_var($value, FILTER_VALIDATE_EMAIL) === false) {
            throw ApiException::badRequest('Unesite ispravnu email adresu.', 'validation');
        }
        return $value;
    }

    public static function password(array $data, string $key = 'password'): string
    {
        $value = $data[$key] ?? null;
        if (!is_string($value) || $value === '') {
            throw ApiException::badRequest('Lozinka je obavezna.', 'validation');
        }
        $bytes = strlen($value);
        if (mb_strlen($value) < 8) {
            throw ApiException::badRequest('Lozinka mora imati najmanje 8 znakova.', 'validation');
        }
        if ($bytes > 72) {
            throw ApiException::badRequest('Lozinka može imati najviše 72 znaka.', 'validation');
        }
        return $value;
    }

    public static function phone(array $data, string $key, string $label = 'Broj telefona', bool $required = true): ?string
    {
        $value = self::line($data, $key, $label, 1, 32, $required);
        if ($value === null) {
            return null;
        }
        if (!preg_match('/^\+?[0-9][0-9 ]{5,19}\z/', $value)) {
            throw ApiException::badRequest('Unesite ispravan broj telefona.', 'validation');
        }
        return $value;
    }

    public static function date(array $data, string $key, string $label, bool $required = true): ?string
    {
        $value = $data[$key] ?? null;
        if ($value === null || $value === '') {
            if ($required) {
                throw ApiException::badRequest("Polje \"{$label}\" je obavezno.", 'validation');
            }
            return null;
        }
        if (!is_string($value) || !self::isDate($value)) {
            throw ApiException::badRequest("Polje \"{$label}\" mora biti datum (YYYY-MM-DD).", 'validation');
        }
        return $value;
    }

    public static function isDate(string $value): bool
    {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}\z/', $value)) {
            return false;
        }
        $d = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
        return $d !== false && $d->format('Y-m-d') === $value;
    }

    public static function int(array $data, string $key, string $label, int $min, int $max, bool $required = true): ?int
    {
        $value = $data[$key] ?? null;
        if ($value === null || $value === '') {
            if ($required) {
                throw ApiException::badRequest("Polje \"{$label}\" je obavezno.", 'validation');
            }
            return null;
        }
        if (is_float($value) && floor($value) === $value) {
            $value = (int) $value;
        }
        if (is_string($value) && preg_match('/^-?\d{1,9}\z/', $value)) {
            $value = (int) $value;
        }
        if (!is_int($value)) {
            throw ApiException::badRequest("Polje \"{$label}\" mora biti cijeli broj.", 'validation');
        }
        if ($value < $min || $value > $max) {
            throw ApiException::badRequest("Polje \"{$label}\" mora biti između {$min} i {$max}.", 'validation');
        }
        return $value;
    }

    /**
     * @param list<string> $allowed
     */
    public static function enum(array $data, string $key, string $label, array $allowed, bool $required = true): ?string
    {
        $value = $data[$key] ?? null;
        if ($value === null || $value === '') {
            if ($required) {
                throw ApiException::badRequest("Polje \"{$label}\" je obavezno.", 'validation');
            }
            return null;
        }
        if (!is_string($value) || !in_array($value, $allowed, true)) {
            throw ApiException::badRequest("Polje \"{$label}\" nije ispravno.", 'validation');
        }
        return $value;
    }

    public static function bool01(array $data, string $key, string $label, bool $default = false): int
    {
        $value = $data[$key] ?? null;
        if ($value === null || $value === '') {
            return $default ? 1 : 0;
        }
        if ($value === true || $value === 1 || $value === '1') {
            return 1;
        }
        if ($value === false || $value === 0 || $value === '0') {
            return 0;
        }
        throw ApiException::badRequest("Polje \"{$label}\" nije ispravno.", 'validation');
    }

    /** "HH:MM" or "HH:MM:SS" on the full hour. Returns "HH:00:00". */
    public static function hourTime(array $data, string $key, string $label): string
    {
        $value = $data[$key] ?? null;
        if (!is_string($value) || !preg_match('/^([01]\d|2[0-3]):00(:00)?\z/', $value)) {
            throw ApiException::badRequest("Polje \"{$label}\" mora biti puni sat (npr. 09:00).", 'validation');
        }
        return substr($value, 0, 2) . ':00:00';
    }
}
