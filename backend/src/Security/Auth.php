<?php

declare(strict_types=1);

namespace UniSport\Security;

use UniSport\Dao\UserDao;
use UniSport\Http\ApiException;
use UniSport\I18n\Locale;

/**
 * Resolves the current user from the Bearer token. The token only carries
 * the user id and token version; role and status always come from the DB so
 * role changes, deletions and password resets take effect immediately.
 */
final class Auth
{
    private static ?CurrentUser $user = null;
    private static bool $resolved = false;

    public static function user(): ?CurrentUser
    {
        if (self::$resolved) {
            return self::$user;
        }
        self::$resolved = true;

        $token = self::bearerToken();
        if ($token === null) {
            return null;
        }
        $claims = Jwt::verify($token);
        if ($claims === null) {
            return null;
        }
        $row = (new UserDao())->findActiveById($claims['sub']);
        if ($row === null || (int) $row['token_version'] !== $claims['tv']) {
            return null;
        }
        if ((int) $row['email_verified'] !== 1 && $row['role'] === Roles::USER) {
            return null;
        }
        self::$user = new CurrentUser(
            (int) $row['id'],
            (string) $row['role'],
            (string) ($row['name'] ?? ''),
            (string) ($row['surname'] ?? ''),
            (string) $row['username'],
            $row['phone'] !== null ? (string) $row['phone'] : null,
            Locale::of($row['locale'] ?? null)
        );
        return self::$user;
    }

    public static function require(): CurrentUser
    {
        $user = self::user();
        if ($user === null) {
            throw ApiException::unauthorized('Sesija je istekla ili niste prijavljeni. Prijavite se ponovo.');
        }
        return $user;
    }

    /** @param list<string> $roles */
    public static function requireRole(array $roles): CurrentUser
    {
        $user = self::require();
        if (!in_array($user->role, $roles, true)) {
            throw ApiException::forbidden();
        }
        return $user;
    }

    public static function reset(): void
    {
        self::$user = null;
        self::$resolved = false;
    }

    private static function bearerToken(): ?string
    {
        $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? null;
        if ($header === null && function_exists('getallheaders')) {
            foreach (getallheaders() as $name => $value) {
                if (strcasecmp((string) $name, 'Authorization') === 0) {
                    $header = $value;
                    break;
                }
            }
        }
        if (!is_string($header) || !preg_match('/^Bearer\s+(\S+)\z/i', trim($header), $m)) {
            return null;
        }
        return $m[1];
    }
}
