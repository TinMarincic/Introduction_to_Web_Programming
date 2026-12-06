<?php

declare(strict_types=1);

namespace UniSport\Security;

use Firebase\JWT\JWT as FirebaseJwt;
use Firebase\JWT\Key;
use Throwable;
use UniSport\Config;

/** HS256 access tokens: sub (user id), role, tv (token version), iat, exp. */
final class Jwt
{
    private const ALG = 'HS256';

    public static function issue(int $userId, string $role, int $tokenVersion): string
    {
        $now = time();
        return FirebaseJwt::encode([
            'sub' => $userId,
            'role' => $role,
            'tv' => $tokenVersion,
            'iat' => $now,
            'exp' => $now + Config::jwtTtl(),
        ], Config::jwtSecret(), self::ALG);
    }

    /**
     * @return array{sub:int, role:string, tv:int}|null null when invalid/expired
     */
    public static function verify(string $token): ?array
    {
        if ($token === '' || strlen($token) > 4096) {
            return null;
        }
        $secret = Config::jwtSecret();
        try {
            FirebaseJwt::$leeway = 30;
            $payload = (array) FirebaseJwt::decode($token, new Key($secret, self::ALG));
        } catch (Throwable) {
            return null;
        }
        if (!isset($payload['sub'], $payload['tv'], $payload['role'], $payload['exp'], $payload['iat'])
            || !is_int($payload['sub']) || !is_int($payload['tv']) || !is_string($payload['role'])
            || !is_int($payload['exp']) || !is_int($payload['iat'])) {
            return null;
        }
        // Defence in depth: tokens we issue never live longer than the TTL.
        if ($payload['exp'] - $payload['iat'] > Config::jwtTtl() || $payload['exp'] <= $payload['iat']) {
            return null;
        }
        return ['sub' => $payload['sub'], 'role' => $payload['role'], 'tv' => $payload['tv']];
    }
}
