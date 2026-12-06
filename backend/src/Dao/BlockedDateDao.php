<?php

declare(strict_types=1);

namespace UniSport\Dao;

final class BlockedDateDao extends BaseDao
{
    public function isBlocked(string $date, bool $lock = false): bool
    {
        return $this->scalar('SELECT date FROM blocked_dates WHERE date = :d' . ($lock ? ' FOR UPDATE' : ''), ['d' => $date]) !== null;
    }

    public function block(string $date, ?string $reason): void
    {
        $this->exec(
            'INSERT INTO blocked_dates (date, reason, created_at) VALUES (:d, :r, NOW())
             ON DUPLICATE KEY UPDATE date = date',
            ['d' => $date, 'r' => $reason]
        );
    }

    /** @return list<array<string, mixed>> */
    public function listFrom(string $today): array
    {
        return $this->all('SELECT date, reason FROM blocked_dates WHERE date >= :t ORDER BY date', ['t' => $today]);
    }

    /** @return list<string> Y-m-d */
    public function datesBetween(string $from, string $to): array
    {
        $rows = $this->all("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS d FROM blocked_dates WHERE date BETWEEN :f AND :t", ['f' => $from, 't' => $to]);
        return array_map(static fn(array $r): string => (string) $r['d'], $rows);
    }

    public function unblock(string $date): bool
    {
        return $this->exec('DELETE FROM blocked_dates WHERE date = :d', ['d' => $date]) > 0;
    }
}
