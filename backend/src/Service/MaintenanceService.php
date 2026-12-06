<?php

declare(strict_types=1);

namespace UniSport\Service;

use Throwable;
use UniSport\Clock;
use UniSport\Dao\UserDao;
use UniSport\Security\RateLimiter;

/** Housekeeping run by the daily cron call (before the report). */
final class MaintenanceService
{
    /**
     * Each step is independent: one failing (logged) does not stop the
     * others or the daily report. Returns counts only.
     *
     * @return array{unverified_users_deleted:int, reset_tokens_cleared:int, rate_limit_rows_deleted:int}
     */
    public function run(): array
    {
        $now = Clock::nowSql();
        $users = new UserDao();
        return [
            'unverified_users_deleted' => self::step('unverified users', static fn(): int => $users->deleteExpiredUnverified($now)),
            'reset_tokens_cleared' => self::step('reset tokens', static fn(): int => $users->clearExpiredResetTokens($now)),
            'rate_limit_rows_deleted' => self::step('rate limits', static fn(): int => RateLimiter::prune()),
        ];
    }

    /** @param callable(): int $fn */
    private static function step(string $name, callable $fn): int
    {
        try {
            return $fn();
        } catch (Throwable $e) {
            error_log('[unisport] cleanup step "' . $name . '" failed: ' . get_class($e));
            return 0;
        }
    }
}
