<?php

declare(strict_types=1);

namespace UniSport\Routes;

use Flight;
use UniSport\Clock;
use UniSport\Dao\AvailabilityDao;
use UniSport\Dao\BookingDao;
use UniSport\Http\Input;
use UniSport\Http\Response;
use UniSport\Security\Auth;
use UniSport\Security\Roles;
use UniSport\Service\AvailabilityService;

/** Instructor endpoints: always the signed-in instructor's own data. */
final class InstructorRoutes
{
    public static function register(): void
    {
        Flight::route('GET /me/instructor/summary', static function (): void {
            $u = Auth::requireRole([Roles::INSTRUCTOR]);
            [$start, $end] = Clock::monthBounds();
            Response::noStore();
            Response::json((new BookingDao())->instructorSummary($u->id, $start, $end, Clock::today()));
        });

        Flight::route('GET /me/instructor/bookings', static function (): void {
            $u = Auth::requireRole([Roles::INSTRUCTOR]);
            Response::noStore();
            Response::json(array_map(static fn(array $b): array => [
                'booking_id' => (int) $b['booking_id'],
                'client_name' => $b['client_name'],
                'phone' => $b['phone'],
                'date' => $b['date'],
                'start_time' => $b['start_time'],
                'session_type' => $b['session_type'],
                'service_name' => $b['service_name'],
                'num_of_hours' => (int) $b['num_of_hours'],
                'status' => $b['status'],
            ], (new BookingDao())->upcomingForInstructor($u->id, Clock::today())));
        });

        Flight::route('GET /me/availability', static function (): void {
            $u = Auth::requireRole([Roles::INSTRUCTOR]);
            Response::noStore();
            Response::json(array_map(static fn(array $a): array => [
                'id' => (int) $a['id'],
                'date' => (string) $a['date'],
                'status' => (string) $a['status'],
            ], (new AvailabilityDao())->listForInstructor($u->id, Clock::today())));
        });

        Flight::route('POST /availability', static function (): void {
            $u = Auth::requireRole([Roles::INSTRUCTOR]);
            $id = (new AvailabilityService())->create($u, Input::json());
            Response::json(['id' => $id, 'message' => 'Dostupnost je dodana.'], 201);
        });

        Flight::route('PUT /availability/@id', static function (string $id): void {
            $u = Auth::requireRole([Roles::INSTRUCTOR]);
            (new AvailabilityService())->update($u, Input::id($id), Input::json());
            Response::json(['message' => 'Dostupnost je ažurirana.']);
        });

        Flight::route('DELETE /availability/@id', static function (string $id): void {
            $u = Auth::requireRole([Roles::INSTRUCTOR]);
            (new AvailabilityService())->delete($u, Input::id($id));
            Response::json(['message' => 'Dostupnost je obrisana.']);
        });
    }
}
