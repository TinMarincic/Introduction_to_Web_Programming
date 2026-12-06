<?php

declare(strict_types=1);

namespace UniSport\Dao;

final class ServiceDao extends BaseDao
{
    public const CATEGORIES = ['private_instruction', 'ski_school', 'other'];
    public const SKI_LEVELS = ['početnik', 'napredni'];
    private const FIELDS = ['name', 'description', 'price', 'category', 'ski_level', 'valid_from', 'valid_to'];

    /** @return list<array<string, mixed>> */
    public function listAll(): array
    {
        return $this->all('SELECT id, name, description, price, category, ski_level, valid_from, valid_to FROM services ORDER BY id');
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array
    {
        return $this->one('SELECT id, name, description, price, category, ski_level, valid_from, valid_to FROM services WHERE id = :id', ['id' => $id]);
    }

    /**
     * The ski_school service for a level: the one with that ski_level (lowest
     * id if several), otherwise the only ski_school service without a level.
     * Null when neither exists (or several have no level: ambiguous).
     *
     * @return array<string, mixed>|null
     */
    public function skiSchoolServiceFor(string $level): ?array
    {
        $sql = 'SELECT id, name, price, ski_level FROM services WHERE category = :c AND ';
        $match = $this->one($sql . 'ski_level = :l ORDER BY id LIMIT 1', ['c' => 'ski_school', 'l' => $level]);
        if ($match !== null) {
            return $match;
        }
        $generic = $this->all($sql . 'ski_level IS NULL ORDER BY id LIMIT 2', ['c' => 'ski_school']);
        return count($generic) === 1 ? $generic[0] : null;
    }

    /** @param array<string, mixed> $fields validated, keys from code */
    public function create(array $fields): int
    {
        return $this->insert(
            'INSERT INTO services (name, description, price, category, ski_level, valid_from, valid_to)
             VALUES (:name, :description, :price, :category, :ski_level, :valid_from, :valid_to)',
            [
                'name' => $fields['name'], 'description' => $fields['description'] ?? null, 'price' => $fields['price'] ?? null,
                'category' => $fields['category'] ?? 'private_instruction', 'ski_level' => $fields['ski_level'] ?? null,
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
