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
    /** bcrypt hash of a random discarded value: equalises login timing for unknown emails. */
    private const DUMMY_HASH = '$2y$10$ZmRHnZDc6xHv2q4z6ZP8TOrgTrwCLFLlbHSjmp0eyIMiPdn6eXzGu';

    private const GENERIC_EMAIL_SENT = 'Ako postoji račun s tom email adresom, poslali smo vam email s daljnjim uputama.';

    public function __construct(private readonly UserDao $users = new UserDao())
    {
    }

    /** @param array<string, mixed> $data */
    public function register(array $data): void
    {
        $ip = ClientIp::get();
        RateLimiter::hit('register:ip', $ip, 5, 3600);

        $name = (string) Validator::line($data, 'name', 'Ime', 1, 100);
        $surname = (string) Validator::line($data, 'surname', 'Prezime', 1, 100);
        $email = Validator::email($data, 'username', 'Email');
        $password = Validator::password($data, 'password');
        $phone = (string) Validator::phone($data, 'phone');

        if ($this->users->emailExists($email)) {
            throw ApiException::conflict('Email adresa je već u upotrebi.', 'email_taken');
        }
        if ($this->users->phoneExists($phone)) {
            throw ApiException::conflict('Broj telefona je već u upotrebi.', 'phone_taken');
        }

        $token = Tokens::generate();
        try {
            $this->users->createUser(
                $name,
                $surname,
                $email,
                password_hash($password, PASSWORD_DEFAULT),
                $phone,
                Tokens::hash($token),
                Clock::inSeconds(self::VERIFY_TTL)
            );
        } catch (\PDOException $e) {
            // Unique index race: two registrations with the same email at once.
            if ($e->getCode() === '23000') {
                throw ApiException::conflict('Email adresa je već u upotrebi.', 'email_taken');
            }
            throw $e;
        }

        Emails::verification($email, $name, $token);
    }

    /**
     * @param array<string, mixed> $data
     * @return array{token:string, user:array<string, mixed>}
     */
    public function login(array $data): array
    {
        $ip = ClientIp::get();
        RateLimiter::hit('login:ip', $ip, 10, 900);

        $emailRaw = $data['username'] ?? null;
        $password = $data['password'] ?? null;
        if (!is_string($emailRaw) || trim($emailRaw) === '' || !is_string($password) || $password === '') {
            throw ApiException::badRequest('Unesite email i lozinku.', 'validation');
        }
        $email = mb_strtolower(trim($emailRaw));
        RateLimiter::hit('login:email', $email, 10, 900);

        $user = strlen($password) <= 72 ? $this->users->findForLogin($email) : null;
        $hash = $user !== null && is_string($user['password']) && $user['password'] !== '' ? $user['password'] : self::DUMMY_HASH;
        $valid = strlen($password) <= 72 && password_verify($password, $hash) && $user !== null;

        if (!$valid) {
            throw new ApiException(401, 'Pogrešan email ili lozinka.', 'invalid_credentials');
        }
        if ((int) $user['email_verified'] !== 1) {
            throw new ApiException(403, 'Molimo potvrdite svoju email adresu prije prijave.', 'email_not_verified');
        }
        if (password_needs_rehash($user['password'], PASSWORD_DEFAULT)) {
            $this->users->updatePasswordHash((int) $user['id'], password_hash($password, PASSWORD_DEFAULT));
        }
        if (!in_array($user['role'], Roles::ALL, true)) {
            throw ApiException::forbidden();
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
        RateLimiter::hit('resend:ip', ClientIp::get(), 5, 3600);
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
        RateLimiter::hit('forgot:ip', ClientIp::get(), 5, 3600);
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
        RateLimiter::hit('reset:ip', ClientIp::get(), 10, 3600);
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
