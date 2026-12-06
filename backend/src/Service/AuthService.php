<?php

declare(strict_types=1);

namespace UniSport\Service;

use UniSport\Clock;
use UniSport\Dao\UserDao;
use UniSport\Http\ApiException;
use UniSport\Http\ClientIp;
use UniSport\Http\Validator;
use UniSport\Mail\Emails;
use UniSport\Security\Jwt;
use UniSport\Security\RateLimiter;
use UniSport\Security\Roles;
use UniSport\Security\Tokens;

final class AuthService
{
    private const VERIFY_TTL = 48 * 3600;
    private const RESET_TTL = 3600;
    private const REGISTERED = 'Registracija uspješna! Provjerite email i potvrdite svoju adresu.';

    private static ?string $dummyHash = null;

    private const GENERIC_EMAIL_SENT = 'Ako postoji račun s tom email adresom, poslali smo vam email s daljnjim uputama.';

    public function __construct(private readonly UserDao $users = new UserDao())
    {
    }

    /**
     * Hash of a random discarded value made with the same algorithm and cost
     * as real hashes (PASSWORD_DEFAULT: cost 10 on PHP 8.3, 12 on 8.4+), so
     * checking a password for an unknown email takes as long as for a real
     * account. Computed once per process.
     */
    public static function dummyHash(): string
    {
        return self::$dummyHash ??= password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT);
    }

    /**
     * Registers a new account. The answer is the same whether or not the
     * email is already registered (no account enumeration); the owner of an
     * existing address gets an email instead. Returns the message to show.
     *
     * @param array<string, mixed> $data
     */
    public function register(array $data): string
    {
        RateLimiter::hit('register:ip', ClientIp::bucket(), 5, 3600);

        $name = (string) Validator::line($data, 'name', 'Ime', 1, 100);
        $surname = (string) Validator::line($data, 'surname', 'Prezime', 1, 100);
        $email = Validator::email($data, 'username', 'Email');
        $password = Validator::password($data, 'password');
        $phone = (string) Validator::phone($data, 'phone');

        // Phone numbers stay unique (owner decision). This reveals whether a
        // phone number is registered: an accepted risk, limited by the
        // per-IP rate limit above. It is checked BEFORE the email so that a
        // taken phone answers the same for every email address and cannot be
        // used to learn whether an email has an account.
        if ($this->users->phoneExists($phone)) {
            throw ApiException::conflict('Broj telefona je već u upotrebi.', 'phone_taken');
        }

        // Hash in every remaining branch so they take the same time.
        $passwordHash = password_hash($password, PASSWORD_DEFAULT);

        if ($this->users->emailExists($email)) {
            $this->notifyExistingAccount($email);
            return self::REGISTERED;
        }

        $token = Tokens::generate();
        try {
            $this->users->createUser($name, $surname, $email, $passwordHash, $phone, Tokens::hash($token), Clock::inSeconds(self::VERIFY_TTL));
        } catch (\PDOException $e) {
            // Unique index race: two registrations with the same email or
            // phone at the same moment.
            if ($e->getCode() === '23000') {
                if ($this->users->emailExists($email)) {
                    $this->notifyExistingAccount($email);
                    return self::REGISTERED;
                }
                if ($this->users->phoneExists($phone)) {
                    throw ApiException::conflict('Broj telefona je već u upotrebi.', 'phone_taken');
                }
            }
            throw $e;
        }

        Emails::verification($email, $name, $token);
        return self::REGISTERED;
    }

    private function notifyExistingAccount(string $email): void
    {
        $existing = $this->users->findActiveByEmail($email);
        if ($existing !== null) {
            Emails::existingAccount($email, (string) ($existing['name'] ?? ''));
        }
    }

    /**
     * @param array<string, mixed> $data
     * @return array{token:string, user:array<string, mixed>}
     */
    public function login(array $data): array
    {
        RateLimiter::hit('login:ip', ClientIp::bucket(), 10, 900);

        $password = $data['password'] ?? null;
        if (!is_string($data['username'] ?? null) || trim((string) $data['username']) === '' || !is_string($password) || $password === '') {
            throw ApiException::badRequest('Unesite email i lozinku.', 'validation');
        }
        // Same rules as registration: ASCII address, lower-cased. Accent or
        // full-width variants (equal under the DB collation) are refused, so
        // they cannot be used to get fresh rate-limit buckets.
        $email = Validator::email($data, 'username', 'Email');
        RateLimiter::hit('login:email', $email, 10, 900);

        $user = strlen($password) <= 72 ? $this->users->findForLogin($email) : null;
        if ($user !== null && strtolower((string) $user['username']) !== $email) {
            $user = null;
        }
        if ($user !== null) {
            RateLimiter::hit('login:user', (string) $user['id'], 10, 900);
        }
        $hash = $user !== null && is_string($user['password']) && $user['password'] !== '' ? $user['password'] : self::dummyHash();
        $valid = strlen($password) <= 72 && password_verify($password, $hash) && $user !== null;

        if (!$valid) {
            throw new ApiException(401, 'Pogrešan email ili lozinka.', 'invalid_credentials');
        }
        if ((int) $user['email_verified'] !== 1) {
            throw new ApiException(403, 'Molimo potvrdite svoju email adresu prije prijave.', 'email_not_verified');
        }
        if (!in_array($user['role'], Roles::ALL, true)) {
            throw ApiException::forbidden();
        }
        if (password_needs_rehash($user['password'], PASSWORD_DEFAULT)) {
            // e.g. cost 10 hashes from PHP 8.3 become cost 12 on PHP 8.4+.
            $this->users->updatePasswordHash((int) $user['id'], password_hash($password, PASSWORD_DEFAULT));
        }

        return [
            'token' => Jwt::issue((int) $user['id'], (string) $user['role'], (int) $user['token_version']),
            'user' => [
                'id' => (int) $user['id'],
                'name' => (string) ($user['name'] ?? ''),
                'surname' => (string) ($user['surname'] ?? ''),
                'username' => (string) $user['username'],
                'role' => (string) $user['role'],
            ],
        ];
    }

    /** @param array<string, mixed> $data */
    public function verifyEmail(array $data): void
    {
        $token = $data['token'] ?? null;
        if (!Tokens::looksValid($token)) {
            throw ApiException::badRequest('Link za potvrdu nije važeći ili je istekao.', 'invalid_token');
        }
        $user = $this->users->findByVerificationHash(Tokens::hash($token), Clock::nowSql());
        if ($user === null) {
            throw ApiException::badRequest('Link za potvrdu nije važeći ili je istekao.', 'invalid_token');
        }
        $this->users->markVerified((int) $user['id']);
    }

    /** @param array<string, mixed> $data */
    public function resendVerification(array $data): string
    {
        RateLimiter::hit('resend:ip', ClientIp::bucket(), 5, 3600);
        $email = Validator::email($data, 'email', 'Email');
        RateLimiter::hit('resend:email', $email, 3, 3600);

        $user = $this->users->findActiveByEmail($email);
        if ($user !== null && (int) $user['email_verified'] !== 1) {
            $token = Tokens::generate();
            $this->users->setVerification((int) $user['id'], Tokens::hash($token), Clock::inSeconds(self::VERIFY_TTL));
            Emails::verification($email, (string) ($user['name'] ?? ''), $token);
        }
        return self::GENERIC_EMAIL_SENT;
    }

    /** @param array<string, mixed> $data */
    public function forgotPassword(array $data): string
    {
        RateLimiter::hit('forgot:ip', ClientIp::bucket(), 5, 3600);
        $email = Validator::email($data, 'email', 'Email');
        RateLimiter::hit('forgot:email', $email, 3, 3600);

        $user = $this->users->findActiveByEmail($email);
        if ($user !== null) {
            $token = Tokens::generate();
            $this->users->setResetToken((int) $user['id'], Tokens::hash($token), Clock::inSeconds(self::RESET_TTL));
            Emails::passwordReset($email, (string) ($user['name'] ?? ''), $token);
        }
        return self::GENERIC_EMAIL_SENT;
    }

    /** @param array<string, mixed> $data */
    public function resetPassword(array $data): void
    {
        RateLimiter::hit('reset:ip', ClientIp::bucket(), 10, 3600);
        $token = $data['token'] ?? null;
        if (!Tokens::looksValid($token)) {
            throw ApiException::badRequest('Link za promjenu lozinke nije važeći ili je istekao.', 'invalid_token');
        }
        $password = Validator::password($data, 'password');
        $user = $this->users->findByResetHash(Tokens::hash($token), Clock::nowSql());
        if ($user === null) {
            throw ApiException::badRequest('Link za promjenu lozinke nije važeći ili je istekao.', 'invalid_token');
        }
        $this->users->resetPassword((int) $user['id'], password_hash($password, PASSWORD_DEFAULT));
    }
}
