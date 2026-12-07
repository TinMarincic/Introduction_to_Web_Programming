<?php

declare(strict_types=1);

namespace UniSport\Dao;

final class UserDao extends BaseDao
{
    private const ACTIVE = 'deleted_at IS NULL AND is_system = 0';

    /** @return array<string, mixed>|null */
    public function findActiveById(int $id): ?array
    {
        return $this->one(
            'SELECT id, name, surname, username, phone, role, email_verified, token_version, licence, image_url, locale
             FROM users WHERE id = :id AND ' . self::ACTIVE,
            ['id' => $id]
        );
    }

    /** Includes the password hash; only for login. @return array<string, mixed>|null */
    public function findForLogin(string $email): ?array
    {
        return $this->one(
            'SELECT id, name, surname, username, role, password, email_verified, token_version
             FROM users WHERE username = :email AND ' . self::ACTIVE,
            ['email' => $email]
        );
    }

    /** Any row with that email, including deleted ones (uniqueness). */
    public function emailExists(string $email): bool
    {
        return $this->scalar('SELECT 1 FROM users WHERE username = :email LIMIT 1', ['email' => $email]) !== null;
    }

    /**
     * Phone numbers are unique per account (owner decision), compared without
     * spaces, including deleted accounts (the unique index covers them too).
     */
    public function phoneExists(string $phone): bool
    {
        return $this->scalar(
            "SELECT 1 FROM users WHERE REPLACE(phone, ' ', '') = :phone LIMIT 1",
            ['phone' => (string) preg_replace('/\s+/', '', $phone)]
        ) !== null;
    }

    /** $locale: 'bs' or 'en' (Locale::BS / Locale::EN). */
    public function createUser(string $name, string $surname, string $email, string $passwordHash, string $phone, string $verifyHash, string $verifyExpires, string $locale = 'bs'): int
    {
        return $this->insert(
            "INSERT INTO users (name, surname, username, password, phone, role, email_verified,
                                verification_token_hash, verification_expires, token_version, locale, created_at)
             VALUES (:name, :surname, :email, :password, :phone, 'user', 0, :vhash, :vexp, 0, :locale, NOW())",
            ['name' => $name, 'surname' => $surname, 'email' => $email, 'password' => $passwordHash,
             'phone' => $phone, 'vhash' => $verifyHash, 'vexp' => $verifyExpires, 'locale' => $locale]
        );
    }

    /** Sets the email language of a customer account (never of a staff account). $locale: 'bs' or 'en'. */
    public function setCustomerLocale(int $userId, string $locale): void
    {
        $this->exec(
            "UPDATE users SET locale = :locale WHERE id = :id AND role = 'user' AND locale <> :same",
            ['locale' => $locale, 'id' => $userId, 'same' => $locale]
        );
    }

    public function createInstructor(string $name, string $surname, ?string $licence, string $email, string $passwordHash): int
    {
        return $this->insert(
            "INSERT INTO users (name, surname, licence, username, password, role, email_verified, token_version, created_at)
             VALUES (:name, :surname, :licence, :email, :password, 'instructor', 1, 0, NOW())",
            ['name' => $name, 'surname' => $surname, 'licence' => $licence, 'email' => $email, 'password' => $passwordHash]
        );
    }

    public function setVerification(int $userId, string $hash, string $expires): void
    {
        $this->exec(
            'UPDATE users SET verification_token_hash = :hash, verification_expires = :exp WHERE id = :id',
            ['hash' => $hash, 'exp' => $expires, 'id' => $userId]
        );
    }

    /** @return array<string, mixed>|null */
    public function findByVerificationHash(string $hash, string $now): ?array
    {
        return $this->one(
            'SELECT id FROM users WHERE verification_token_hash = :hash AND verification_expires > :now AND ' . self::ACTIVE,
            ['hash' => $hash, 'now' => $now]
        );
    }

    public function markVerified(int $userId): void
    {
        $this->exec(
            'UPDATE users SET email_verified = 1, verification_token_hash = NULL, verification_expires = NULL WHERE id = :id',
            ['id' => $userId]
        );
    }

    /** @return array<string, mixed>|null */
    public function findActiveByEmail(string $email): ?array
    {
        return $this->one(
            'SELECT id, name, surname, username, role, email_verified, locale FROM users WHERE username = :email AND ' . self::ACTIVE,
            ['email' => $email]
        );
    }

    public function setResetToken(int $userId, string $hash, string $expires): void
    {
        $this->exec(
            'UPDATE users SET reset_token_hash = :hash, reset_expires = :exp WHERE id = :id',
            ['hash' => $hash, 'exp' => $expires, 'id' => $userId]
        );
    }

    /** @return array<string, mixed>|null */
    public function findByResetHash(string $hash, string $now): ?array
    {
        return $this->one(
            'SELECT id FROM users WHERE reset_token_hash = :hash AND reset_expires > :now AND ' . self::ACTIVE,
            ['hash' => $hash, 'now' => $now]
        );
    }

    /**
     * Sets a new password, consumes the reset token, invalidates every
     * existing session (token_version + 1) and marks the email verified
     * (the user just proved they control it).
     */
    public function resetPassword(int $userId, string $passwordHash): void
    {
        $this->exec(
            'UPDATE users SET password = :password, reset_token_hash = NULL, reset_expires = NULL,
                    token_version = token_version + 1, email_verified = 1,
                    verification_token_hash = NULL, verification_expires = NULL
             WHERE id = :id',
            ['password' => $passwordHash, 'id' => $userId]
        );
    }

    public function updatePasswordHash(int $userId, string $passwordHash): void
    {
        $this->exec('UPDATE users SET password = :p WHERE id = :id', ['p' => $passwordHash, 'id' => $userId]);
    }

    /** Public team list. @return list<array<string, mixed>> */
    public function listInstructorsPublic(): array
    {
        return $this->all(
            "SELECT id, name, surname, licence, image_url FROM users
             WHERE role = 'instructor' AND " . self::ACTIVE . ' ORDER BY surname, name, id'
        );
    }

    /** @return list<array<string, mixed>> */
    public function listInstructorsAdmin(): array
    {
        return $this->all(
            "SELECT id, name, surname, licence, username, image_url FROM users
             WHERE role = 'instructor' AND " . self::ACTIVE . ' ORDER BY surname, name, id'
        );
    }

    /** @return array<string, mixed>|null */
    public function findInstructor(int $id): ?array
    {
        return $this->one(
            "SELECT id, name, surname, licence, username, image_url FROM users
             WHERE id = :id AND role = 'instructor' AND " . self::ACTIVE,
            ['id' => $id]
        );
    }

    /** Locks the instructor row for the current transaction. */
    public function lockInstructor(int $id): bool
    {
        return $this->scalar(
            "SELECT id FROM users WHERE id = :id AND role = 'instructor' AND " . self::ACTIVE . ' FOR UPDATE',
            ['id' => $id]
        ) !== null;
    }

    /** Locks the user's row (per-user booking limits). */
    public function lockUser(int $id): void
    {
        $this->scalar('SELECT id FROM users WHERE id = :id FOR UPDATE', ['id' => $id]);
    }

    /**
     * Locks every instructor row, in id order (same order as single-row
     * locks, so no deadlock): used by admin range cancellation so it cannot
     * interleave with a booking being created.
     */
    public function lockAllInstructors(): void
    {
        $this->all("SELECT id FROM users WHERE role = 'instructor' ORDER BY id FOR UPDATE");
    }

    /** @param array<string, mixed> $fields already validated, keys from code */
    public function updateInstructor(int $id, array $fields): void
    {
        if ($fields === []) {
            return;
        }
        [$set, $params] = self::assignments($fields, ['name', 'surname', 'licence']);
        $params['id'] = $id;
        $this->exec("UPDATE users SET {$set} WHERE id = :id AND role = 'instructor' AND " . self::ACTIVE, $params);
    }

    public function setImageUrl(int $id, string $url): void
    {
        $this->exec('UPDATE users SET image_url = :url WHERE id = :id', ['url' => $url, 'id' => $id]);
    }

    public function hasAnyReferences(int $userId): bool
    {
        return $this->scalar(
            'SELECT 1 FROM bookings WHERE instructor_id = :a OR user_id = :b
             UNION ALL SELECT 1 FROM reviews WHERE user_id = :c LIMIT 1',
            ['a' => $userId, 'b' => $userId, 'c' => $userId]
        ) !== null;
    }

    /**
     * Deletes customer accounts that were never verified and whose
     * verification link has expired, which frees their email and phone
     * number for a new registration. Such accounts cannot have signed in,
     * so they have no bookings or reviews (checked anyway). Accounts in the
     * middle of a password reset (which also verifies) are kept until the
     * reset link expires. Rows without an expiry (old site) are never touched.
     */
    public function deleteExpiredUnverified(string $now): int
    {
        return $this->exec(
            "DELETE FROM users
             WHERE email_verified = 0 AND role = 'user' AND is_system = 0 AND deleted_at IS NULL
               AND verification_expires IS NOT NULL AND verification_expires < :now1
               AND (reset_expires IS NULL OR reset_expires < :now2)
               AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.user_id = users.id)
               AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.user_id = users.id)",
            ['now1' => $now, 'now2' => $now]
        );
    }

    /** Clears password-reset tokens whose link has expired. */
    public function clearExpiredResetTokens(string $now): int
    {
        return $this->exec(
            'UPDATE users SET reset_token_hash = NULL, reset_expires = NULL WHERE reset_expires IS NOT NULL AND reset_expires < :now',
            ['now' => $now]
        );
    }

    public function hardDelete(int $userId): void
    {
        $this->exec('DELETE FROM availabilitycalendar WHERE instructor_id = :id', ['id' => $userId]);
        $this->exec('DELETE FROM users WHERE id = :id', ['id' => $userId]);
    }

    public function softDelete(int $userId, string $today): void
    {
        $this->exec('DELETE FROM availabilitycalendar WHERE instructor_id = :id AND date >= :today', ['id' => $userId, 'today' => $today]);
        $this->exec(
            'UPDATE users SET deleted_at = NOW(), token_version = token_version + 1,
                    reset_token_hash = NULL, reset_expires = NULL, verification_token_hash = NULL, verification_expires = NULL
             WHERE id = :id',
            ['id' => $userId]
        );
    }
}
