<?php

declare(strict_types=1);

namespace UniSport\Routes;

use Flight;
use UniSport\Clock;
use UniSport\Dao\AvailabilityDao;
use UniSport\Dao\BookingDao;
use UniSport\Dao\ReviewDao;
use UniSport\Dao\ServiceDao;
use UniSport\Dao\SkiSchoolWeekDao;
use UniSport\Dao\UserDao;
use UniSport\Database;
use UniSport\Http\ApiException;
use UniSport\Http\Input;
use UniSport\Http\Response;
use UniSport\Http\Validator;
use UniSport\Service\MediaService;

/** Endpoints anyone may call. They only ever return public fields. */
final class PublicRoutes
{
    public static function register(): void
    {
        Flight::route('GET /health', static function (): void {
            Response::json(['status' => 'ok']);
        });

        Flight::route('GET /health/db', static function (): void {
            try {
                Database::connection()->query('SELECT 1');
            } catch (\Throwable $e) {
                error_log('[unisport] health/db failed: ' . $e->getMessage());
                throw new ApiException(503, 'Baza podataka nije dostupna.', 'db_unavailable');
            }
            Response::json(['status' => 'ok']);
        });

        Flight::route('GET /instructors', static function (): void {
            Response::json(array_map([self::class, 'publicInstructor'], (new UserDao())->listInstructorsPublic()));
        });

        Flight::route('GET /instructors/available', static function (): void {
            $date = self::queryDate();
            $rows = (new AvailabilityDao())->availableInstructors($date);
            Response::json(array_map(static fn(array $r): array => [
                'id' => (int) $r['id'],
                'name' => (string) ($r['name'] ?? ''),
                'surname' => (string) ($r['surname'] ?? ''),
            ], $rows));
        });

        Flight::route('GET /instructors/@id/busy', static function (string $id): void {
            $instructorId = Input::id($id);
            $date = self::queryDate();
            $rows = (new BookingDao())->busySlots($instructorId, $date);
            Response::json(array_map(static fn(array $r): array => [
                'start_time' => (string) $r['start_time'],
                'num_of_hours' => (int) $r['num_of_hours'],
            ], $rows));
        });

        Flight::route('GET /api/services', static function (): void {
            Response::json(array_map(static fn(array $s): array => [
                'id' => (int) $s['id'],
                'name' => (string) ($s['name'] ?? ''),
                'description' => $s['description'] !== null ? (string) $s['description'] : null,
                'price' => $s['price'] !== null ? (int) $s['price'] : null,
                'category' => (string) $s['category'],
                'ski_level' => $s['ski_level'] !== null ? (string) $s['ski_level'] : null,
            ], (new ServiceDao())->listAll()));
        });

        Flight::route('GET /reviews', static function (): void {
            Response::json(array_map(static fn(array $r): array => [
                'id' => (int) $r['id'],
                'grade' => (int) $r['grade'],
                'note' => $r['note'] !== null ? (string) $r['note'] : null,
                'user_full_name' => $r['user_full_name'] !== null ? (string) $r['user_full_name'] : null,
                'created_at' => $r['created_at'] !== null ? (string) $r['created_at'] : null,
            ], (new ReviewDao())->listPublic()));
        });

        Flight::route('GET /gallery', static function (): void {
            Response::json((new MediaService())->listGallery());
        });

        Flight::route('GET /ski-school/weeks', static function (): void {
            Response::json(array_map([self::class, 'week'], (new SkiSchoolWeekDao())->listPublic(Clock::today())));
        });
    }

    /** @param array<string, mixed> $r */
    public static function publicInstructor(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'name' => (string) ($r['name'] ?? ''),
            'surname' => (string) ($r['surname'] ?? ''),
            'licence' => $r['licence'] !== null && $r['licence'] !== '' ? (string) $r['licence'] : null,
            'image_url' => $r['image_url'] !== null && $r['image_url'] !== '' ? (string) $r['image_url'] : null,
        ];
    }

    /** @param array<string, mixed> $w */
    public static function week(array $w): array
    {
        $out = [
            'id' => (int) $w['id'],
            'label' => (string) $w['label'],
            'start_date' => (string) $w['start_date'],
            'end_date' => (string) $w['end_date'],
            'capacity' => (int) $w['capacity'],
            'spots_left' => (int) $w['spots_left'],
        ];
        if (array_key_exists('is_active', $w)) {
            $out['is_active'] = (int) $w['is_active'] === 1;
        }
        return $out;
    }

    private static function queryDate(): string
    {
        $date = Input::query('date');
        if ($date === null || !Validator::isDate($date)) {
            throw ApiException::badRequest('Parametar "date" mora biti datum (YYYY-MM-DD).', 'validation');
        }
        return $date;
    }
}
