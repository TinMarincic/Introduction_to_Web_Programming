<?php

declare(strict_types=1);

namespace UniSport\Service;

use DateTimeImmutable;
use UniSport\Clock;
use UniSport\Dao\AvailabilityDao;
use UniSport\Dao\BlockedDateDao;
use UniSport\Dao\BookingDao;
use UniSport\Dao\ServiceDao;
use UniSport\Dao\SkiSchoolWeekDao;
use UniSport\Dao\UserDao;
use UniSport\Http\ApiException;
use UniSport\Http\Validator;
use UniSport\I18n\Locale;
use UniSport\Mail\Emails;
use UniSport\Security\CurrentUser;
use UniSport\Security\RateLimiter;

final class BookingService
{
    public const FIRST_HOUR = 9;
    public const LAST_START_HOUR = 15;
    public const CLOSING_HOUR = 16;
    public const MAX_HOURS = 6;
    public const MAX_DAYS_AHEAD = 365;
    public const SKI_LEVELS = ServiceDao::SKI_LEVELS;
    /** Anti-hoarding caps for non-admin accounts. */
    public const MAX_ACTIVE_PRIVATE_PER_USER = 6;
    public const MAX_SKI_SCHOOL_PER_USER_WEEK = 6;
    /** Active sign-ups in weeks that have not ended, across all weeks. */
    public const MAX_SKI_SCHOOL_PER_USER_TOTAL = 12;
    /** New bookings (private lessons and sign-ups together) per account and day. */
    public const MAX_NEW_BOOKINGS_PER_USER_DAY = 20;
    /** Cancellations per account and day. */
    public const MAX_CANCELLATIONS_PER_USER_DAY = 10;

    private BookingDao $bookings;

    public function __construct()
    {
        $this->bookings = new BookingDao();
    }

    /** @param array<string, mixed> $data */
    public function createPrivate(CurrentUser $user, array $data): int
    {
        RateLimiter::hit('booking:user', (string) $user->id, 30, 3600);

        $instructorId = (int) Validator::int($data, 'instructor_id', 'Instruktor', 1, PHP_INT_MAX >> 1);
        $serviceId = (int) Validator::int($data, 'service_id', 'Usluga', 1, PHP_INT_MAX >> 1);
        $date = (string) Validator::date($data, 'date', 'Datum');
        $start = Validator::hourTime($data, 'start_time', 'Početno vrijeme');
        $hours = (int) Validator::int($data, 'num_of_hours', 'Broj sati', 1, self::MAX_HOURS);

        $participant = ['first' => null, 'last' => null, 'phone' => null];
        if ($user->isAdmin()) {
            $participant['first'] = Validator::line($data, 'participant_first_name', 'Ime učesnika', 1, 100, false);
            $participant['last'] = Validator::line($data, 'participant_last_name', 'Prezime učesnika', 1, 100, false);
            $participant['phone'] = Validator::phone($data, 'participant_phone', 'Telefon učesnika', false);
        }

        $startHour = (int) substr($start, 0, 2);
        if ($startHour < self::FIRST_HOUR || $startHour > self::LAST_START_HOUR) {
            throw ApiException::badRequest('Početno vrijeme mora biti između 09:00 i 15:00.', 'validation');
        }
        if ($startHour + $hours > self::CLOSING_HOUR) {
            throw ApiException::badRequest('Termin mora završiti najkasnije u 16:00.', 'validation');
        }
        $this->assertBookableDate($date, $startHour);

        // Only private-lesson services. valid_from/valid_to are not enforced:
        // the admin UI cannot edit them.
        $service = (new ServiceDao())->find($serviceId);
        if ($service === null || $service['category'] !== 'private_instruction') {
            throw ApiException::badRequest('Odabrana usluga nije dostupna za privatne časove.', 'invalid_service');
        }

        $users = new UserDao();
        $availability = new AvailabilityDao();
        $blocked = new BlockedDateDao();

        self::checkDailyCap($user);
        $today = Clock::today();
        $bookingId = $this->bookings->transaction(function () use ($users, $availability, $blocked, $instructorId, $date, $start, $hours, $user, $serviceId, $participant, $today): int {
            // Lock order everywhere: instructor row, then the user row.
            // The instructor lock serialises bookings, availability changes,
            // instructor deletion and range cancellation for that instructor.
            if (!$users->lockInstructor($instructorId)) {
                throw ApiException::badRequest('Odabrani instruktor ne postoji.', 'invalid_instructor');
            }
            // Locking reads: always the latest committed data (TiDB snapshot
            // semantics, see BaseDao::transaction).
            if ($blocked->isBlocked($date, true)) {
                throw ApiException::conflict('Na odabrani datum nije moguće rezervisati termin.', 'date_blocked');
            }
            if (!$availability->isActive($instructorId, $date, true)) {
                throw ApiException::conflict('Odabrani instruktor nije dostupan na ovaj datum.', 'instructor_unavailable');
            }
            if ($this->bookings->hasConflict($instructorId, $date, $start, $hours, true)) {
                throw ApiException::conflict('Instruktor je već zauzet u ovom terminu.', 'slot_taken');
            }
            if (!$user->isAdmin()) {
                $users->lockUser($user->id);
                if ($this->bookings->countActiveFutureForUser($user->id, $today) >= self::MAX_ACTIVE_PRIVATE_PER_USER) {
                    throw ApiException::conflict(
                        'Možete imati najviše ' . self::MAX_ACTIVE_PRIVATE_PER_USER . ' aktivnih rezervacija. Za više termina nas kontaktirajte.',
                        'too_many_bookings'
                    );
                }
            }
            return $this->bookings->createPrivate([
                'user_id' => $user->id,
                'instructor_id' => $instructorId,
                'service_id' => $serviceId,
                'date' => $date,
                'start_time' => $start,
                'num_of_hours' => $hours,
                'participant_first_name' => $participant['first'],
                'participant_last_name' => $participant['last'],
                'participant_phone' => $participant['phone'],
            ]);
        });
        self::countForDailyCap($user);
        // The page's language becomes the customer's email language (Locale::remember).
        $locale = Locale::remember($user, Locale::fromRequest($data));

        // Emails go out after the response (Deferred).
        $details = $this->bookings->findDetailed($bookingId);
        if ($details !== null && !empty($details['instructor_email'])) {
            Emails::instructorNewBooking(
                (string) $details['instructor_email'],
                (string) $details['instructor_name'],
                (string) ($details['client_name'] ?? ''),
                (string) $details['date'],
                substr((string) $details['start_time'], 0, 5),
                (int) $details['num_of_hours']
            );
        }
        // Confirmation to the client (not for the admin's own phone bookings).
        if ($details !== null && !$user->isAdmin() && !empty($details['client_email'])) {
            Emails::userBookingConfirmation(
                (string) $details['client_email'],
                $user->fullName(),
                (string) $details['date'],
                substr((string) $details['start_time'], 0, 5),
                (int) $details['num_of_hours'],
                (string) ($details['instructor_name'] ?? ''),
                (string) ($details['service_name'] ?? ''),
                $details['service_price'] !== null ? (int) $details['service_price'] : null,
                $locale
            );
        }
        return $bookingId;
    }

    /** @param array<string, mixed> $data */
    public function createSkiSchool(CurrentUser $user, array $data): int
    {
        RateLimiter::hit('booking:user', (string) $user->id, 30, 3600);

        $weekId = (int) Validator::int($data, 'week_id', 'Sedmica', 1, PHP_INT_MAX >> 1);
        $first = (string) Validator::line($data, 'first_name', 'Ime', 1, 100);
        $last = (string) Validator::line($data, 'last_name', 'Prezime', 1, 100);
        $phone = (string) Validator::phone($data, 'phone_number');
        $dob = (string) Validator::date($data, 'date_of_birth', 'Datum rođenja');
        $level = (string) Validator::enum($data, 'ski_level', 'Nivo skijanja', self::SKI_LEVELS);
        $address = Validator::string($data, 'address', 'Adresa', 1, 255, false);
        $veg = Validator::bool01($data, 'is_vegetarian', 'Vegetarijanac');
        $allergies = Validator::string($data, 'allergies', 'Alergije / napomene', 1, 500, false);

        $today = Clock::today();
        $minDob = Clock::now()->modify('-100 years')->format('Y-m-d');
        if ($dob > $today || $dob < $minDob) {
            throw ApiException::badRequest('Datum rođenja nije ispravan.', 'validation');
        }

        // The service (and so the price) depends on the level chosen.
        $service = (new ServiceDao())->skiSchoolServiceFor($level);
        if ($service === null) {
            throw ApiException::conflict('Prijave za ski školu trenutno nisu otvorene.', 'ski_school_unavailable');
        }
        $serviceId = (int) $service['id'];

        $weeks = new SkiSchoolWeekDao();
        $users = new UserDao();
        self::checkDailyCap($user);
        $bookingId = $this->bookings->transaction(function () use ($weeks, $users, $weekId, $today, $user, $serviceId, $first, $last, $phone, $dob, $level, $address, $veg, $allergies): int {
            // The week row lock serialises sign-ups; the counts are locking
            // reads (latest committed data on TiDB, see BaseDao::transaction).
            $week = $weeks->find($weekId, true);
            if ($week === null || (int) $week['is_active'] !== 1 || $week['end_date'] < $today) {
                throw ApiException::badRequest('Odabrana sedmica nije dostupna.', 'invalid_week');
            }
            // The same child twice in the same week by the same account (a
            // resubmitted form after a slow answer, a second tab): refused.
            // Safe against parallel requests because every sign-up for the
            // week holds the week row lock taken above.
            if ($this->bookings->childSignedUp($user->id, $weekId, $first, $last, $dob)) {
                throw ApiException::conflict('Ovo dijete je već prijavljeno za odabranu sedmicu.', 'already_signed_up');
            }
            if ($this->bookings->countSkiSchoolForWeekLocked($weekId) >= (int) $week['capacity']) {
                throw ApiException::conflict('Nema više slobodnih mjesta za odabranu sedmicu.', 'week_full');
            }
            if (!$user->isAdmin()) {
                $users->lockUser($user->id);
                if ($this->bookings->countSkiSchoolForUserWeek($user->id, $weekId) >= self::MAX_SKI_SCHOOL_PER_USER_WEEK) {
                    throw ApiException::conflict(
                        'Za jednu sedmicu možete prijaviti najviše ' . self::MAX_SKI_SCHOOL_PER_USER_WEEK . ' učesnika. Za više nas kontaktirajte.',
                        'too_many_signups'
                    );
                }
                if ($this->bookings->countSkiSchoolForUserOpenWeeks($user->id, $today) >= self::MAX_SKI_SCHOOL_PER_USER_TOTAL) {
                    throw ApiException::conflict(
                        'Možete imati najviše ' . self::MAX_SKI_SCHOOL_PER_USER_TOTAL . ' aktivnih prijava za ski školu. Za više nas kontaktirajte.',
                        'too_many_signups'
                    );
                }
            }
            return $this->bookings->createSkiSchool([
                'user_id' => $user->id,
                'service_id' => $serviceId,
                'week_id' => $weekId,
                'first_name' => $first,
                'last_name' => $last,
                'phone_number' => $phone,
                'date_of_birth' => $dob,
                'ski_level' => $level,
                'address' => $address,
                'is_vegetarian' => $veg,
                'allergies' => $allergies,
            ]);
        });
        self::countForDailyCap($user);
        $locale = Locale::remember($user, Locale::fromRequest($data));

        // Confirmation to the parent and a notice to the school inbox (after
        // the response). Sign-ups the admin enters themselves send neither.
        $details = $this->bookings->findDetailed($bookingId);
        if ($details !== null && !$user->isAdmin()) {
            $child = trim($first . ' ' . $last);
            $price = $service['price'] !== null ? (int) $service['price'] : null;
            $weekLabel = (string) ($details['week_label'] ?? '');
            Emails::userSkiSchoolConfirmation($user->username, $user->fullName(), [
                'child' => $child,
                'week' => $weekLabel,
                'start' => (string) ($details['week_start_date'] ?? ''),
                'end' => (string) ($details['week_end_date'] ?? ''),
                'level' => $level,
                'price' => $price,
            ], $locale);
            Emails::adminSkiSchoolSignup($child, $weekLabel, [
                'Sedmica' => $weekLabel . ' (' . Emails::niceDate((string) ($details['week_start_date'] ?? '')) . ' – '
                    . Emails::niceDate((string) ($details['week_end_date'] ?? '')) . ')',
                'Polaznik' => $child,
                'Datum rođenja' => Emails::niceDate($dob),
                'Nivo' => $level,
                'Telefon' => $phone,
                'Adresa' => (string) ($address ?? '-'),
                'Vegetarijanac' => $veg === 1 ? 'da' : 'ne',
                'Alergije / napomene' => (string) ($allergies ?? '-'),
                'Prijavio/la' => $user->fullName() . ' (' . $user->username . ')',
                'Cijena' => $price === null ? 'na upit' : $price . ' KM',
            ]);
        }
        return $bookingId;
    }

    /**
     * Cancels a booking: the row stays (status 'cancelled', who and when),
     * so history, instructor hours and the audit trail survive. Customers
     * may cancel a private lesson only before it starts and a ski-school
     * sign-up only before the week starts; admins may always cancel.
     */
    public function cancel(CurrentUser $user, int $bookingId): void
    {
        if (!$user->isAdmin()) {
            RateLimiter::hit('cancel:user', (string) $user->id, self::MAX_CANCELLATIONS_PER_USER_DAY, 86400);
        }
        $booking = $this->bookings->findDetailed($bookingId);
        if ($booking === null || $booking['status'] === 'cancelled') {
            throw ApiException::notFound('Rezervacija nije pronađena.');
        }
        $isOwner = (int) $booking['user_id'] === $user->id;
        if (!$user->isAdmin() && !$isOwner) {
            // Same answer as "not found": do not reveal other users' bookings.
            throw ApiException::notFound('Rezervacija nije pronađena.');
        }
        if (!$user->isAdmin() && self::hasStarted($booking)) {
            throw ApiException::conflict(
                $booking['session_type'] === 'Ski_school'
                    ? 'Sedmica ski škole je već počela, pa prijavu nije moguće otkazati. Za pomoć nas kontaktirajte.'
                    : 'Čas je već počeo ili je završen, pa ga nije moguće otkazati. Za pomoć nas kontaktirajte.',
                'booking_started'
            );
        }

        // Atomic: of two simultaneous cancellations only one changes the
        // row, and only that one sends the emails.
        if (!$this->bookings->markCancelled($bookingId, $user->id)) {
            throw ApiException::notFound('Rezervacija nije pronađena.');
        }

        $when = Emails::bookingWhen(Locale::BS, $booking);
        $what = $booking['session_type'] === 'Ski_school'
            ? 'Ski škola – ' . trim((string) $booking['first_name'] . ' ' . (string) $booking['last_name'])
            : 'Privatni čas – ' . (string) ($booking['instructor_name'] ?? '');

        // The instructor always hears about a cancelled private lesson,
        // whoever cancels it.
        if ($booking['session_type'] === 'Private_instruction' && !empty($booking['instructor_email'])) {
            Emails::instructorCancellation(
                (string) $booking['instructor_email'],
                (string) $booking['instructor_name'],
                (string) ($booking['client_name'] ?? ''),
                (string) $booking['date'],
                substr((string) $booking['start_time'], 0, 5)
            );
        }
        if ($user->isAdmin()) {
            // The customer is told, unless this was the admin's own phone
            // booking (the participant has no account email). In the
            // customer's language (users.locale).
            if (!$isOwner && $booking['client_role'] !== 'admin' && !empty($booking['client_email'])) {
                Emails::userCancellation(
                    (string) $booking['client_email'],
                    (string) ($booking['client_name'] ?? ''),
                    $booking,
                    Locale::of($booking['client_locale'] ?? null)
                );
            }
            return;
        }
        Emails::adminCancellationAlert($user->fullName(), $user->username, $what, $when);
    }

    /**
     * A private lesson has started once its date and start time are reached
     * (Europe/Sarajevo); a ski-school sign-up once its week's first day is.
     *
     * @param array<string, mixed> $booking from BookingDao::findDetailed
     */
    public static function hasStarted(array $booking): bool
    {
        $now = Clock::now();
        if ($booking['session_type'] === 'Ski_school') {
            $start = $booking['week_start_date'] ?? null;
            return $start !== null && (string) $start <= $now->format('Y-m-d');
        }
        if ($booking['date'] === null) {
            return false;
        }
        $time = $booking['start_time'] !== null ? substr((string) $booking['start_time'], 0, 8) : '00:00:00';
        if (strlen($time) === 5) {
            $time .= ':00';
        }
        return (string) $booking['date'] . ' ' . $time <= $now->format('Y-m-d H:i:s');
    }

    /** @return array{cancelled:int} */
    public function cancelRange(CurrentUser $admin, string $start, string $end): array
    {
        if ($start < Clock::today()) {
            // Past lessons are history: never deleted, never "cancelled" by email.
            throw ApiException::badRequest('Nije moguće otkazati prošle datume. Početni datum mora biti danas ili kasnije.', 'date_in_past');
        }
        if ($start > $end) {
            throw ApiException::badRequest('Početni datum mora biti prije krajnjeg.', 'validation');
        }
        $span = (new DateTimeImmutable($start))->diff(new DateTimeImmutable($end))->days;
        if ($span > 366) {
            throw ApiException::badRequest('Raspon može biti najviše godinu dana.', 'validation');
        }

        $affected = $this->bookings->transaction(function () use ($admin, $start, $end): array {
            // Serialise with bookings being created right now (same lock).
            (new UserDao())->lockAllInstructors();
            $rows = $this->bookings->findInRange($start, $end);
            $this->bookings->cancelInRange($start, $end, $admin->id);
            $blocked = new BlockedDateDao();
            $day = new DateTimeImmutable($start);
            $last = new DateTimeImmutable($end);
            while ($day <= $last) {
                $blocked->block($day->format('Y-m-d'), 'Otkazano od strane administratora');
                $day = $day->modify('+1 day');
            }
            return $rows;
        });

        // The school closed these days: both emails say so (not "the client cancelled").
        foreach ($affected as $b) {
            if ($b['user_role'] !== 'admin' && !empty($b['email'])) {
                Emails::userClosureCancellation(
                    (string) $b['email'],
                    (string) $b['name'],
                    (string) $b['date'],
                    (string) $b['start_time'],
                    (string) ($b['instructor_name'] ?? ''),
                    Locale::of($b['locale'] ?? null)
                );
            }
            if (!empty($b['instructor_email'])) {
                Emails::instructorClosure(
                    (string) $b['instructor_email'],
                    (string) $b['instructor_name'],
                    (string) ($b['client_name'] ?? $b['name']),
                    (string) $b['date'],
                    (string) $b['start_time']
                );
            }
        }
        return ['cancelled' => count($affected)];
    }

    /**
     * Daily cap on new bookings per account (each booking sends emails).
     * Only bookings that were actually created count; admins are exempt.
     */
    private static function checkDailyCap(CurrentUser $user): void
    {
        if (!$user->isAdmin()) {
            RateLimiter::check('booking:user:day', (string) $user->id, self::MAX_NEW_BOOKINGS_PER_USER_DAY, 86400);
        }
    }

    private static function countForDailyCap(CurrentUser $user): void
    {
        if (!$user->isAdmin()) {
            RateLimiter::record('booking:user:day', (string) $user->id, 86400);
        }
    }

    private function assertBookableDate(string $date, int $startHour): void
    {
        $now = Clock::now();
        $today = $now->format('Y-m-d');
        if ($date < $today) {
            throw ApiException::badRequest('Nije moguće rezervisati termine u prošlosti.', 'date_in_past');
        }
        if ($date === $today && $startHour <= (int) $now->format('G')) {
            throw ApiException::badRequest('Odabrani termin je već prošao.', 'date_in_past');
        }
        $limit = $now->modify('+' . self::MAX_DAYS_AHEAD . ' days')->format('Y-m-d');
        if ($date > $limit) {
            throw ApiException::badRequest('Datum je predaleko u budućnosti.', 'validation');
        }
    }
}
