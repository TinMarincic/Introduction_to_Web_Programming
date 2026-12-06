<?php

declare(strict_types=1);

namespace UniSport\Dao;

final class ServiceDao extends BaseDao
{
    public const CATEGORIES = ['private_instruction', 'ski_school', 'other'];
    private const FIELDS = ['name', 'description', 'price', 'category', 'valid_from', 'valid_to'];

    /** @return list<array<string, mixed>> */
    public function listAll(): array
    {
        return $this->all('SELECT id, name, description, price, category, valid_from, valid_to FROM services ORDER BY id');
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array
    {
        return $this->one('SELECT id, name, description, price, category, valid_from, valid_to FROM services WHERE id = :id', ['id' => $id]);
    }

    public function skiSchoolServiceId(): ?int
    {
        $id = $this->scalar("SELECT id FROM services WHERE category = 'ski_school' ORDER BY id LIMIT 1");
        return $id === null ? null : (int) $id;
    }

    /** @param array<string, mixed> $fields validated, keys from code */
    public function create(array $fields): int
    {
        return $this->insert(
            'INSERT INTO services (name, description, price, category, valid_from, valid_to)
             VALUES (:name, :description, :price, :category, :valid_from, :valid_to)',
            [
                'name' => $fields['name'], 'description' => $fields['description'] ?? null, 'price' => $fields['price'] ?? null,
                'category' => $fields['category'] ?? 'private_instruction',
                'valid_from' => $fields['valid_from'] ?? null, 'valid_to' => $fields['valid_to'] ?? null,
            ]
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
        $this->exec("UPDATE services SET {$set} WHERE id = :id", $params);
    }

    public function delete(int $id): void
    {
        $this->exec('DELETE FROM services WHERE id = :id', ['id' => $id]);
    }
}
