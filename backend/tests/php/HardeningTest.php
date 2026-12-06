<?php
declare(strict_types=1);

// Unit tests for the fixes from the backend security review (F2, F3, F8,
// F14/F19, F17, F18). HTTP-level tests are in tests/hardening.test.mjs.

use Firebase\JWT\JWT as FirebaseJwt;
use UniSport\Config;
use UniSport\Http\ClientIp;
use UniSport\Http\Input;
use UniSport\Http\Validator;
use UniSport\Security\Jwt;
use UniSport\Security\Tokens;
use UniSport\Service\AuthService;
use UniSport\Service\MediaService;
use UniSport\Storage\S3Client;

/** Runs $fn with the given configuration values (via $_ENV, which Config reads first). */
function with_env(array $values, callable $fn): mixed
{
    $saved = [];
    foreach ($values as $k => $v) {
        $saved[$k] = array_key_exists($k, $_ENV) ? $_ENV[$k] : null;
        $_ENV[$k] = $v; // '' counts as "not set" for Config::get()
    }
    try {
        return $fn();
    } finally {
        foreach ($saved as $k => $v) {
            if ($v === null) {
                unset($_ENV[$k]);
            } else {
                $_ENV[$k] = $v;
            }
        }
    }
}

/** Runs $fn with the given $_SERVER entries (null removes one). */
function with_server(array $values, callable $fn): mixed
{
    $saved = $_SERVER;
    foreach ($values as $k => $v) {
        if ($v === null) {
            unset($_SERVER[$k]);
        } else {
            $_SERVER[$k] = $v;
        }
    }
    try {
        return $fn();
    } finally {
        $_SERVER = $saved;
    }
}

$GLOBALS['TESTS']['F3 dummy hash uses PASSWORD_DEFAULT with the default cost, once per process'] = function (): void {
    $dummy = AuthService::dummyHash();
    $real = password_get_info(password_hash('x', PASSWORD_DEFAULT));
    $info = password_get_info($dummy);
    T::eq($real['algo'], $info['algo'], 'same algorithm as real hashes');
    T::eq($real['options'], $info['options'], 'same cost as real hashes');
    T::eq(false, password_needs_rehash($dummy, PASSWORD_DEFAULT), 'dummy hash is current');
    T::eq($dummy, AuthService::dummyHash(), 'cached for the process');
    T::eq(false, password_verify('', $dummy), 'empty password never matches');
};

$GLOBALS['TESTS']['F18 JWT must carry int exp and iat within the TTL'] = function (): void {
    $secret = str_repeat('k', 40);
    with_env(['JWT_SECRET' => $secret, 'JWT_TTL_SECONDS' => '86400'], function () use ($secret): void {
        $now = time();
        $base = ['sub' => 5, 'role' => 'user', 'tv' => 0];
        $sign = static fn(array $p): string => FirebaseJwt::encode($p, $secret, 'HS256');

        T::true(Jwt::verify(Jwt::issue(5, 'user', 0)) !== null, 'issued token verifies');
        T::eq(null, Jwt::verify($sign($base)), 'no exp, no iat');
        T::eq(null, Jwt::verify($sign($base + ['iat' => $now])), 'no exp');
        T::eq(null, Jwt::verify($sign($base + ['exp' => $now + 60])), 'no iat');
        T::eq(null, Jwt::verify($sign($base + ['iat' => (string) $now, 'exp' => $now + 60])), 'iat must be an int');
        T::eq(null, Jwt::verify($sign($base + ['iat' => $now, 'exp' => $now + 30 * 86400])), 'lifetime longer than the TTL');
        T::eq(null, Jwt::verify($sign($base + ['iat' => $now, 'exp' => $now])), 'exp must be after iat');
        T::eq(null, Jwt::verify($sign($base + ['iat' => $now - 7200, 'exp' => $now - 3600])), 'expired');
        T::true(Jwt::verify($sign($base + ['iat' => $now, 'exp' => $now + 600])) !== null, 'well-formed token verifies');
    });
};

$GLOBALS['TESTS']['F8 IPv6 rate-limit buckets are /64 networks'] = function (): void {
    T::eq('2001:db8:1:2::/64', ClientIp::bucket('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), 'v6 -> /64');
    T::eq(ClientIp::bucket('2001:db8:1:2::1'), ClientIp::bucket('2001:0db8:0001:0002:ffff::9'), 'same /64, different spelling');
    T::true(ClientIp::bucket('2001:db8:1:2::1') !== ClientIp::bucket('2001:db8:1:3::1'), 'different /64');
    T::eq('203.0.113.9', ClientIp::bucket('203.0.113.9'), 'v4 unchanged');
    T::eq('203.0.113.9', ClientIp::bucket('::ffff:203.0.113.9'), 'v4-mapped v6 -> v4');
};

$GLOBALS['TESTS']['F2 CLIENT_IP_HEADER takes precedence over TRUSTED_PROXY_HOPS'] = function (): void {
    $server = ['REMOTE_ADDR' => '10.0.0.1', 'HTTP_X_FORWARDED_FOR' => '6.6.6.6, 198.51.100.7', 'HTTP_CF_CONNECTING_IP' => '203.0.113.50'];
    with_server($server, function (): void {
        T::eq('198.51.100.7', with_env(['TRUSTED_PROXY_HOPS' => '1', 'CLIENT_IP_HEADER' => ''], fn() => ClientIp::get()), 'hops=1: rightmost XFF');
        T::eq('6.6.6.6', with_env(['TRUSTED_PROXY_HOPS' => '2', 'CLIENT_IP_HEADER' => ''], fn() => ClientIp::get()), 'hops=2');
        T::eq('10.0.0.1', with_env(['TRUSTED_PROXY_HOPS' => '0', 'CLIENT_IP_HEADER' => ''], fn() => ClientIp::get()), 'hops=0: REMOTE_ADDR');
        T::eq('203.0.113.50', with_env(['TRUSTED_PROXY_HOPS' => '1', 'CLIENT_IP_HEADER' => 'CF-Connecting-IP'], fn() => ClientIp::get()), 'header wins');
        T::eq('203.0.113.50', with_env(['TRUSTED_PROXY_HOPS' => '0', 'CLIENT_IP_HEADER' => 'cf-connecting-ip'], fn() => ClientIp::get()), 'header name is case-insensitive');
        T::eq('198.51.100.7', with_env(['TRUSTED_PROXY_HOPS' => '1', 'CLIENT_IP_HEADER' => 'True-Client-IP'], fn() => ClientIp::get()), 'header absent: falls back to hops');
        T::eq('198.51.100.7', with_env(['TRUSTED_PROXY_HOPS' => '1', 'CLIENT_IP_HEADER' => 'Bad Header!'], fn() => ClientIp::get()), 'invalid header name ignored');
    });
    with_server(['REMOTE_ADDR' => '10.0.0.1', 'HTTP_X_FORWARDED_FOR' => null, 'HTTP_CF_CONNECTING_IP' => 'not-an-ip'], function (): void {
        T::eq('10.0.0.1', with_env(['TRUSTED_PROXY_HOPS' => '1', 'CLIENT_IP_HEADER' => 'CF-Connecting-IP'], fn() => ClientIp::get()), 'invalid header value ignored');
    });
};

$GLOBALS['TESTS']['F17 validation patterns are anchored at the very end (no trailing newline)'] = function (): void {
    T::throws(fn() => Validator::hourTime(['t' => "09:00\n"], 't', 'T'), 'hourTime with newline');
    T::eq('09:00:00', Validator::hourTime(['t' => '09:00'], 't', 'T'), 'hourTime ok');
    T::eq(false, Validator::isDate("2027-01-04\n"), 'date with newline');
    T::eq(true, Validator::isDate('2027-01-04'), 'date ok');
    T::throws(fn() => Input::id("5\n"), 'id with newline');
    T::eq(false, Tokens::looksValid(str_repeat('a', 64) . "\n"), 'token with newline');
    T::throws(fn() => Validator::phone(['p' => "+387 61\n000 000"], 'p'), 'phone with a line break');
    T::eq('+387 61 000 000', Validator::phone(['p' => " +387 61 000 000\n"], 'p'), 'surrounding whitespace is trimmed, not kept');
};

$GLOBALS['TESTS']['F17 gallery keys and storage keys are strict'] = function (): void {
    $ok = ['gallery/1765000000_0123456789ab.jpg', 'gallery/1700000000_65a1b2c3d4e5f.JPG', 'gallery/1765000000_ab.mp4', 'gallery/old_upload.gif'];
    foreach ($ok as $key) {
        T::eq(1, preg_match(MediaService::GALLERY_KEY, $key), "accepted: {$key}");
    }
    $bad = ['gallery/', 'gallery/.', 'gallery/..', 'gallery/.jpg', 'gallery/.htaccess', "gallery/a.jpg\n", 'gallery/a/b.jpg',
        'gallery/../x.jpg', 'gallery/a..jpg', 'gallery/x.php', 'gallery/x.jpg.php', 'instructors/a.jpg', 'gallery/a b.jpg', '/gallery/a.jpg'];
    foreach ($bad as $key) {
        T::eq(0, preg_match(MediaService::GALLERY_KEY, $key), 'rejected: ' . json_encode($key));
    }
    foreach (['gallery/a.jpg', 'instructors/instructor_2_1_ab.webp', 'a'] as $key) {
        T::eq(true, S3Client::validKey($key), "storage key ok: {$key}");
    }
    foreach (['', '.', '..', 'a/./b', 'a/../b', '../a', '/a', 'a//b', 'a/', "a\n", 'a b', str_repeat('a', 513)] as $key) {
        T::eq(false, S3Client::validKey($key), 'storage key rejected: ' . json_encode($key));
    }
};

$GLOBALS['TESTS']['F14/F19 production configuration fails closed'] = function (): void {
    $good = [
        'APP_ENV' => 'production', 'DB_HOST' => 'db', 'DB_NAME' => 'n', 'DB_USER' => 'u', 'DB_PASSWORD' => 'p',
        'DB_SSL' => '1', 'DB_SSL_VERIFY' => '1', 'JWT_SECRET' => str_repeat('j', 40), 'CRON_SECRET' => str_repeat('c', 30),
        'CORS_ALLOWED_ORIGINS' => 'https://skiunisport.com', 'FRONTEND_URL' => 'https://skiunisport.com',
        'MAIL_DRIVER' => 'brevo', 'BREVO_API_KEY' => 'xkeysib-test', 'MAIL_FROM_ADDRESS' => 'no-reply@skiunisport.com',
        'STORAGE_DRIVER' => 's3', 'S3_ENDPOINT' => 'https://r2.example', 'S3_BUCKET' => 'b', 'S3_KEY' => 'k', 'S3_SECRET' => 's',
        'S3_PUBLIC_BASE_URL' => 'https://media.example', 'ALLOW_INSECURE_CONFIG' => '',
        'SMTP_HOST' => '', 'SMTP_USERNAME' => '', 'SMTP_PASSWORD' => '',
    ];
    $problems = static fn(array $over): array => with_env(array_merge($good, $over), static fn(): array => Config::productionProblems());
    $has = static fn(array $list, string $needle): bool => array_filter($list, static fn(string $p): bool => str_contains($p, $needle)) !== [];

    T::eq([], $problems([]), 'complete configuration has no problems');
    T::true($has($problems(['BREVO_API_KEY' => '']), 'BREVO_API_KEY'), 'brevo without API key');
    T::true($has($problems(['MAIL_FROM_ADDRESS' => '']), 'MAIL_FROM_ADDRESS'), 'brevo without from address');
    T::true($has($problems(['MAIL_DRIVER' => '']), 'BREVO_API_KEY') === false, 'MAIL_DRIVER defaults to brevo');
    T::true($has($problems(['MAIL_DRIVER' => 'smtp']), 'SMTP_HOST'), 'smtp without SMTP_* settings');
    T::eq([], $problems(['MAIL_DRIVER' => 'smtp', 'SMTP_HOST' => 'smtp.example', 'SMTP_USERNAME' => 'u', 'SMTP_PASSWORD' => 'p']), 'complete smtp');
    T::true($has($problems(['MAIL_DRIVER' => 'log']), 'development only'), 'mail log refused');
    T::true($has($problems(['MAIL_DRIVER' => 'null']), 'development only'), 'mail null refused');
    T::true($has($problems(['MAIL_DRIVER' => 'carrier-pigeon']), 'unknown'), 'unknown mail driver');
    T::true($has($problems(['STORAGE_DRIVER' => 'local']), 'development only'), 'local storage refused');
    T::true($has($problems(['S3_SECRET' => '']), 'S3_SECRET'), 's3 without secret');
    T::true($has($problems(['DB_SSL' => '0']), 'DB_SSL'), 'database without TLS refused');
    T::true($has($problems(['DB_SSL_VERIFY' => '0']), 'DB_SSL'), 'database TLS without verification refused');
    T::eq([], $problems(['MAIL_DRIVER' => 'log', 'STORAGE_DRIVER' => 'local', 'DB_SSL' => '0', 'ALLOW_INSECURE_CONFIG' => '1']), 'ALLOW_INSECURE_CONFIG=1 permits dev drivers');
    T::true($has($problems(['ALLOW_INSECURE_CONFIG' => '1', 'BREVO_API_KEY' => '']), 'BREVO_API_KEY'), 'insecure flag does not excuse missing brevo settings');
};
