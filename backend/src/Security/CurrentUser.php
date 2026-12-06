<?php

declare(strict_types=1);

namespace UniSport\Security;

final class CurrentUser
{
    public function __construct(
        public readonly int $id,
        public readonly string $role,
        public readonly string $name,
        public readonly string $surname,
        public readonly string $username,
        public readonly ?string $phone
    ) {
    }

    public function isAdmin(): bool
    {
        return $this->role === Roles::ADMIN;
    }

    public function fullName(): string
    {
        return trim($this->name . ' ' . $this->surname);
    }
}
