<?php

declare(strict_types=1);

namespace UniSport\Dao;

final class AvailabilityDao extends BaseDao
{
    /** @return list<array<string, mixed>> */
    public function listForInstructor(int $instructorId, string $today): array
    {
        return $this->all(
            'SELECT id, date, status FROM availabilitycalendar WHERE instructor_id = :iid AND date >= :today ORDER BY date',
            ['iid' => $instructorId, 'today' => $today]
        );
    }

    /** @return array<string, mixed>|null */
    public function find(int $id, bool $lock = false): ?array
    {
        return $this->one('SELECT id, instructor_id, date, status FROM availabilitycalendar WHERE id = :id' . ($lock ? ' FOR UPDATE' : ''), ['id' => $id]);
    }

    public function existsFor(int $instructorId, string $date, ?int $exceptId = null): bool
    {
        return $this->scalar(
            'SELECT 1 FROM availabilitycalendar WHERE instructor_id = :iid AND date = :date AND id <> :except LIMIT 1',
            ['iid' => $instructorId, 'date' => $date, 'except' => $exceptId ?? 0]
        ) !== null;
    }

    public function create(int $instructorId, string $date, string $status): int
    {
        return $this->insert(
            'INSERT INTO availabilitycalendar (instructor_id, date, status) VALUES (:iid, :date, :status)',
            ['iid' => $instructorId, 'date' => $date, 'status' => $status]
        );
    }

    public function update(int $id, string $date, string $status): void
    {
        $this->exec('UPDATE availabilitycalendar SET date = :date, status = :status WHERE id = :id', ['date' => $date, 'status' => $status, 'id' => $id]);
    }

    public function delete(int $id): void
    {
        $this->exec('DELETE FROM availabilitycalendar WHERE id = :id', ['id' => $id]);
    }

    public function isActive(int $instructorId, string $date, bool $lock = false): bool
    {
        return $this->scalar(
            "SELECT id FROM availabilitycalendar WHERE instructor_id = :iid AND date = :date AND status = 'active' LIMIT 1" . ($lock ? ' FOR UPDATE' : ''),
            ['iid' => $instructorId, 'date' => $date]
        ) !== null;
    }

    /**
     * Dates in [from, to] on which at least one (non-deleted) instructor has
     * active availability. Blocked dates are not filtered here.
     *
     * @return list<string> Y-m-d
     */
    public function datesWithInstructors(string $from, string $to): array
    {
        $rows = $this->all(
            "SELECT DISTINCT DATE_FORMAT(a.date, '%Y-%m-%d') AS d FROM availabilitycalendar a
             JOIN users u ON u.id = a.instructor_id
             WHERE a.date BETWEEN :from AND :to AND a.status = 'active' AND u.role = 'instructor'
               AND u.deleted_at IS NULL AND u.is_system = 0",
            ['from' => $from, 'to' => $to]
        );
        return array_map(static fn(array $r): string => (string) $r['d'], $rows);
    }

    /** Instructors with active availability on a date that is not blocked. @return list<array<string, mixed>> */
    public function availableInstructors(string $date): array
    {
        return $this->all(
            "SELECT u.id, u.name, u.surname FROM availabilitycalendar a
             JOIN users u ON u.id = a.instructor_id
             WHERE a.date = :date AND a.status = 'active' AND u.role = 'instructor'
               AND u.deleted_at IS NULL AND u.is_system = 0
               AND NOT EXISTS (SELECT 1 FROM blocked_dates bd WHERE bd.date = :date2)
             ORDER BY u.surname, u.name, u.id",
            ['date' => $date, 'date2' => $date]
        );
    }
}
