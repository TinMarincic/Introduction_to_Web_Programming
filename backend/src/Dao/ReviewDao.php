<?php

declare(strict_types=1);

namespace UniSport\Dao;

final class ReviewDao extends BaseDao
{
    /** @return list<array<string, mixed>> */
    public function listPublic(): array
    {
        return $this->all(
            "SELECT r.id, CAST(r.grade AS UNSIGNED) AS grade, r.note,
                    NULLIF(TRIM(CONCAT_WS(' ', u.name, u.surname)), '') AS user_full_name, r.created_at
             FROM reviews r JOIN users u ON u.id = r.user_id
             WHERE u.is_system = 0
             ORDER BY r.created_at IS NULL, r.created_at DESC, r.id DESC"
        );
    }

    public function create(int $userId, int $grade, ?string $note): int
    {
        return $this->insert(
            'INSERT INTO reviews (user_id, booking_id, grade, note, created_at) VALUES (:uid, NULL, :grade, :note, NOW())',
            ['uid' => $userId, 'grade' => (string) $grade, 'note' => $note]
        );
    }

    public function delete(int $id): bool
    {
        return $this->exec('DELETE FROM reviews WHERE id = :id', ['id' => $id]) > 0;
    }
}
