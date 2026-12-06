<?php

declare(strict_types=1);

namespace UniSport\Security;

use PDO;
use UniSport\Database;
use UniSport\Http\ApiException;

/**
 * Fixed-window rate limiter stored in the rate_limits table.
 *
 * Buckets are hashed so identifiers such as email addresses are not stored.
 */
final class RateLimiter
{
    /**
     * Counts one hit and throws 429 when the limit is exceeded.
     */
    public static function hit(string $scope, string $identifier, int $limit, int $windowSeconds): void
    {
        $data = self::record($scope, $identifier, $windowSeconds);
        if ((int) $data['hits'] > $limit) {
            throw ApiException::tooManyRequests(((int) $data['window_start'] + $windowSeconds) - time());
        }
    }

    /**
     * Throws 429 when the bucket already holds $limit hits in the current
     * window, without counting this request. Used with record() for limits
     * that count only some outcomes (e.g. failed logins, created bookings).
     */
    public static function check(string $scope, string $identifier, int $limit, int $windowSeconds): void
    {
        $stmt = Database::connection()->prepare('SELECT hits, window_start FROM rate_limits WHERE bucket = :bucket');
        $stmt->execute(['bucket' => self::bucket($scope, $identifier)]);
        $data = $stmt->fetch(PDO::FETCH_ASSOC);
        $now = time();
        if ($data !== false && (int) $data['window_start'] > $now - $windowSeconds && (int) $data['hits'] >= $limit) {
            throw ApiException::tooManyRequests(((int) $data['window_start'] + $windowSeconds) - $now);
        }
    }

    /** Forgets a bucket (e.g. the failed-login count of one email and IP after a successful login). */
    public static function clear(string $scope, string $identifier): void
    {
        Database::connection()->prepare('DELETE FROM rate_limits WHERE bucket = :bucket')
            ->execute(['bucket' => self::bucket($scope, $identifier)]);
    }

    /** Deletes buckets whose window ended long ago (the longest window is one day). */
    public static function prune(): int
    {
        $stmt = Database::connection()->prepare('DELETE FROM rate_limits WHERE window_start < :old');
        $stmt->execute(['old' => time() - 86400 * 2]);
        return $stmt->rowCount();
    }

    private static function bucket(string $scope, string $identifier): string
    {
        return hash('sha256', $scope . '|' . mb_strtolower($identifier));
    }

    /**
     * Counts one hit (starting a new window when the old one has ended).
     *
     * @return array{hits:int|string, window_start:int|string}
     */
    public static function record(string $scope, string $identifier, int $windowSeconds): array
    {
        $pdo = Database::connection();
        $bucket = self::bucket($scope, $identifier);
        $now = time();
        $cutoff = $now - $windowSeconds;

        $stmt = $pdo->prepare(
            'INSERT INTO rate_limits (bucket, window_start, hits) VALUES (:bucket, :now, 1)
             ON DUPLICATE KEY UPDATE
               hits = IF(window_start <= :cutoff1, 1, hits + 1),
               window_start = IF(window_start <= :cutoff2, :now2, window_start)'
        );
        $stmt->execute([
            'bucket' => $bucket,
            'now' => $now,
            'cutoff1' => $cutoff,
            'cutoff2' => $cutoff,
            'now2' => $now,
        ]);

        $row = $pdo->prepare('SELECT hits, window_start FROM rate_limits WHERE bucket = :bucket');
        $row->execute(['bucket' => $bucket]);
        $data = $row->fetch(PDO::FETCH_ASSOC);

        if (random_int(1, 200) === 1) {
            self::prune();
        }

        return $data === false ? ['hits' => 1, 'window_start' => $now] : $data;
    }
}
