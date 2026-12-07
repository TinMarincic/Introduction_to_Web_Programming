<?php

declare(strict_types=1);

namespace UniSport\I18n;

use UniSport\Dao\UserDao;
use UniSport\Security\CurrentUser;
use UniSport\Security\Roles;

/**
 * The language of a customer's emails: 'bs' (default) or 'en'.
 *
 * Stored in users.locale. The site sends the page's language as `lang` on
 * registration, forgot-password, resend-verification, bookings, ski-school
 * sign-ups and the contact form; the rules for when it is stored are in
 * backend/README.md ("Languages").
 */
final class Locale
{
    public const BS = 'bs';
    public const EN = 'en';
    public const ALL = [self::BS, self::EN];

    /**
     * The `lang` field of a request body: null when it is absent or empty
     * (older pages send none), 'en' for exactly "en", 'bs' for anything else.
     * Never an error.
     *
     * @param array<string, mixed> $data
     */
    public static function fromRequest(array $data): ?string
    {
        $value = $data['lang'] ?? null;
        if ($value === null || $value === '') {
            return null;
        }
        return $value === self::EN ? self::EN : self::BS;
    }

    /** A stored value (users.locale, possibly missing): 'en' or 'bs'. */
    public static function of(mixed $value): string
    {
        return $value === self::EN ? self::EN : self::BS;
    }

    /**
     * After a customer's authenticated write (booking, ski-school sign-up,
     * contact form): a `lang` sent with it becomes the account's locale, so
     * the next emails (e.g. a cancellation by the admin) follow the language
     * the customer last used. Without `lang` nothing changes. Staff accounts
     * are never changed. Returns the locale for this request's emails.
     */
    public static function remember(CurrentUser $user, ?string $lang): string
    {
        if ($lang === null) {
            return $user->locale;
        }
        if ($user->role === Roles::USER && $lang !== $user->locale) {
            (new UserDao())->setCustomerLocale($user->id, $lang);
        }
        return $lang;
    }
}
