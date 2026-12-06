<?php

declare(strict_types=1);

namespace UniSport\Dao;

/**
 * One row per date the daily report went out (or is being sent right now),
 * so a repeated or duplicated cron call does not send it twice.
 */
final class ReportRunDao extends BaseDao
{
    /** A claim without sent_at older than this is taken over (the sender died). */
    private const STALE_MINUTES = 10;

    /**
     * Claims the date for sending. True for exactly one caller: the first,
     * or whoever takes over a claim that was never completed.
     */
    public function claim(string $date): bool
    {
        if ($this->exec('INSERT IGNORE INTO report_runs (report_date, created_at) VALUES (:d, NOW())', ['d' => $date]) > 0) {
            return true;
        }
        return $this->exec(
            'UPDATE report_runs SET created_at = NOW()
             WHERE report_date = :d AND sent_at IS NULL AND created_at < NOW() - INTERVAL ' . self::STALE_MINUTES . ' MINUTE',
            ['d' => $date]
        ) > 0;
    }

    public function markSent(string $date): void
    {
        $this->exec(
            'INSERT INTO report_runs (report_date, sent_at, created_at) VALUES (:d, NOW(), NOW())
             ON DUPLICATE KEY UPDATE sent_at = NOW()',
            ['d' => $date]
        );
    }

    /** Gives up a claim whose report could not be sent, so the next call tries again. */
    public function release(string $date): void
    {
        $this->exec('DELETE FROM report_runs WHERE report_date = :d AND sent_at IS NULL', ['d' => $date]);
    }
}
