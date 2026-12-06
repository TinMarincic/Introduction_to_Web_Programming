<?php

declare(strict_types=1);

namespace UniSport\Dao;

final class SkiSchoolWeekDao extends BaseDao
{
    private const FIELDS = ['label', 'start_date', 'end_date', 'capacity', 'is_active'];
    private const SPOTS = "(w.capacity - (SELECT COUNT(*) FROM bookings b WHERE b.ski_school_week_id = w.id
                                AND b.session_type = 'Ski_school' AND b.status <> 'cancelled'))";

    /** @return list<array<string, mixed>> active weeks that have not ended */
    public function listPublic(string $today): array
    {
        return $this->all(
            'SELECT w.id, w.label, w.start_date, w.end_date, w.capacity, GREATEST(0, ' . self::SPOTS . ') AS spots_left
             FROM ski_school_weeks w WHERE w.is_active = 1 AND w.end_date >= :today ORDER BY w.start_date, w.id',
            ['today' => $today]
        );
    }

    /** @return list<array<string, mixed>> */
    public function listAll(): array
    {
        return $this->all(
            'SELECT w.id, w.label, w.start_date, w.end_date, w.capacity, w.is_active, GREATEST(0, ' . self::SPOTS . ') AS spots_left
             FROM ski_school_weeks w ORDER BY w.start_date, w.id'
        );
    }

    /**
     * Active weeks running on $today or starting by $until (daily report).
     *
     * @return list<array<string, mixed>>
     */
    public function runningOrStartingBy(string $today, string $until): array
    {
        return $this->all(
            'SELECT w.id, w.label, w.start_date, w.end_date, w.capacity FROM ski_school_weeks w
             WHERE w.is_active = 1 AND w.end_date >= :today AND w.start_date <= :until
             ORDER BY w.start_date, w.id',
            ['today' => $today, 'until' => $until]
        );
    }

    /** @return array<string, mixed>|null */
    public function find(int $id, bool $forUpdate = false): ?array
    {
        return $this->one(
            'SELECT id, label, start_date, end_date, capacity, is_active FROM ski_school_weeks WHERE id = :id' . ($forUpdate ? ' FOR UPDATE' : ''),
            ['id' => $id]
        );
    }

    /** @param array<string, mixed> $f */
    public function create(array $f): int
    {
        return $this->insert(
            'INSERT INTO ski_school_weeks (label, start_date, end_date, capacity, is_active, created_at)
             VALUES (:label, :start, :end, :capacity, :active, NOW())',
            ['label' => $f['label'], 'start' => $f['start_date'], 'end' => $f['end_date'], 'capacity' => $f['capacity'], 'active' => $f['is_active']]
        );
    }

    /** @param array<string, mixed> $fields */
    public function update(int $id, array $fields): void
    {
        if ($fields === []) {
            return;
        }
        [$set, $params] = self::assignments($fields, self::FIELDS);
        $params['id'] = $id;
        $this->exec("UPDATE ski_school_weeks SET {$set} WHERE id = :id", $params);
    }

    public function delete(int $id): void
    {
        $this->exec('DELETE FROM ski_school_weeks WHERE id = :id', ['id' => $id]);
    }
}
