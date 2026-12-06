<?php

declare(strict_types=1);

namespace UniSport\Security;

final class Roles
{
    public const ADMIN = 'admin';
    public const INSTRUCTOR = 'instructor';
    public const USER = 'user';

    public const ALL = [self::ADMIN, self::INSTRUCTOR, self::USER];
}
