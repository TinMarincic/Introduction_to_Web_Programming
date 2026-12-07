<?php

declare(strict_types=1);

namespace UniSport\Routes;

use Flight;
use UniSport\Clock;
use UniSport\Dao\BookingDao;
use UniSport\Dao\ReviewDao;
use UniSport\Http\ApiException;
use UniSport\Http\Input;
use UniSport\Http\Response;
use UniSport\Http\Validator;
use UniSport\I18n\Locale;
use UniSport\Mail\Emails;
use UniSport\Security\Auth;
use UniSport\Security\RateLimiter;
use UniSport\Security\Roles;
use UniSport\Service\BookingService;

/** Endpoints for any signed-in user (identity always from the token). */
final class UserRoutes
{
    public static function register(): void
    {
        Flight::route('GET /me', static function (): void {
            $u = Auth::require();
            Response::noStore();
            Response::json([
                'id' => $u->id,
                'name' => $u->name,
                'surname' => $u->surname,
                'username' => $u->username,
                'phone' => $u->phone,
                'role' => $u->role,
            ]);
        });

        Flight::route('GET /me/bookings', static function (): void {
            $u = Auth::require();
            $rows = (new BookingDao())->listForUser($u->id, Clock::today());
            Response::noStore();
            Response::json(array_map(static fn(array $b): array => [
                'id' => (int) $b['id'],
                'session_type' => (string) $b['session_type'],
                'date' => $b['date'],
                'start_time' => $b['start_time'],
                'num_of_hours' => $b['num_of_hours'] !== null ? (int) $b['num_of_hours'] : null,
                'status' => $b['status'],
                'service_name' => $b['service_name'],
                'instructor_name' => $b['instructor_name'],
                'instructor_surname' => $b['instructor_surname'],
                'week_label' => $b['week_label'],
                'week_start_date' => $b['week_start_date'],
                'week_end_date' => $b['week_end_date'],
                'participant_first_name' => $b['participant_first_name'],
                'participant_last_name' => $b['participant_last_name'],
                'participant_phone' => $b['participant_phone'],
                'first_name' => $b['first_name'],
                'last_name' => $b['last_name'],
                'phone_number' => $b['phone_number'],
                'date_of_birth' => $b['date_of_birth'],
                'ski_level' => $b['ski_level'],
                'address' => $b['address'],
                'is_vegetarian' => $b['is_vegetarian'] !== null ? (int) $b['is_vegetarian'] : 0,
                'allergies' => $b['allergies'],
            ], $rows));
        });

        Flight::route('GET /me/can-review', static function (): void {
            $u = Auth::require();
            Response::noStore();
            Response::json(['can_review' => $u->role === Roles::USER && self::hasStartedBooking($u->id)]);
        });

        Flight::route('POST /bookings', static function (): void {
            $u = Auth::requireRole([Roles::USER, Roles::ADMIN]);
            $id = (new BookingService())->createPrivate($u, Input::json());
            Response::json(['booking_id' => $id, 'message' => 'Rezervacija je uspješno napravljena.'], 201);
        });

        Flight::route('POST /bookings/ski-school', static function (): void {
            $u = Auth::requireRole([Roles::USER, Roles::ADMIN]);
            $id = (new BookingService())->createSkiSchool($u, Input::json());
            Response::json(['booking_id' => $id, 'message' => 'Prijava za ski školu je uspješno poslana.'], 201);
        });

        Flight::route('DELETE /bookings/@id', static function (string $id): void {
            $u = Auth::requireRole([Roles::USER, Roles::ADMIN]);
            (new BookingService())->cancel($u, Input::id($id));
            Response::json(['message' => 'Rezervacija je otkazana.']);
        });

        Flight::route('POST /reviews', static function (): void {
            $u = Auth::requireRole([Roles::USER]);
            $data = Input::json();
            $grade = (int) Validator::int($data, 'grade', 'Ocjena', 1, 5);
            $note = Validator::string($data, 'note', 'Komentar', 1, 500, false);
            RateLimiter::hit('review:user', (string) $u->id, 5, 86400);
            // Only after a lesson or ski-school week that has started and is
            // not cancelled. Customers cannot cancel once it has started, so
            // a review cannot outlive a booking that never took place.
            if (!self::hasStartedBooking($u->id)) {
                throw ApiException::forbidden('Recenziju mogu ostaviti korisnici nakon održanog časa ili ski škole.');
            }
            $id = (new ReviewDao())->create($u->id, $grade, $note);
            Response::json(['id' => $id, 'message' => 'Hvala na recenziji!'], 201);
        });

        Flight::route('POST /contact', static function (): void {
            $u = Auth::require();
            $data = Input::json();
            $subject = (string) Validator::line($data, 'subject', 'Predmet', 1, 150);
            $message = (string) Validator::string($data, 'message', 'Poruka', 1, 5000);
            RateLimiter::hit('contact:user', (string) $u->id, 5, 3600);
            // The page's language becomes the customer's email language; the
            // school's copy (Bosnian) says when the message came from the English site.
            $lang = Locale::fromRequest($data);
            Locale::remember($u, $lang);
            if (!Emails::contact($u->fullName(), $u->username, $subject, $message, $lang)) {
                throw new ApiException(502, 'Poruku trenutno nije moguće poslati. Pokušajte ponovo kasnije.', 'mail_failed');
            }
            Response::json(['message' => 'Poruka je uspješno poslana.']);
        });
    }

    private static function hasStartedBooking(int $userId): bool
    {
        $now = Clock::now();
        return (new BookingDao())->userHasStartedBooking($userId, $now->format('Y-m-d'), $now->format('H:i:s'));
    }
}
