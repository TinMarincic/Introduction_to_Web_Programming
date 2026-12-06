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
        $pdo = Database::connection();
        $bucket = hash('sha256', $scope . '|' . mb_strtolower($identifier));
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
            $pdo->prepare('DELETE FROM rate_limits WHERE window_start < :old')->execute(['old' => $now - 86400 * 2]);
        }

        if ($data !== false && (int) $data['hits'] > $limit) {
            $retry = ((int) $data['window_start'] + $windowSeconds) - $now;
            throw ApiException::tooManyRequests($retry);
        }
    }
}
