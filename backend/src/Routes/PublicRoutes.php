<?php

declare(strict_types=1);

namespace UniSport\Routes;

use Flight;
use UniSport\Clock;
use UniSport\Config;
use UniSport\Dao\AvailabilityDao;
use UniSport\Dao\BlockedDateDao;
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
use UniSport\Service\BookingService;
use UniSport\Service\MediaService;

/** Endpoints anyone may call. They only ever return public fields. */
final class PublicRoutes
{
    public const MAX_AVAILABILITY_DAYS = 62;

    public static function register(): void
    {
        Flight::route('GET /health', static function (): void {
            Response::json(['status' => 'ok']);
        });

        // Readiness for the platform's health check: 503 when production
        // configuration is incomplete or the database cannot be reached, so
        // a broken deploy never replaces a working one. Says only which
        // check failed, never why. /health stays a plain liveness probe.
        Flight::route('GET /health/ready', static function (): void {
            $config = !Config::isProduction() || Config::productionProblems() === [];
            $db = true;
            try {
                Database::connection()->query('SELECT 1');
            } catch (\Throwable $e) {
                error_log('[unisport] health/ready: database check failed: ' . get_class($e));
                $db = false;
            }
            Response::noStore();
            Response::json(['status' => $config && $db ? 'ok' : 'not_ready', 'config' => $config, 'database' => $db], $config && $db ? 200 : 503);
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

        // Which days can be booked at all (for the date picker): not blocked,
        // at least one instructor available, and for today a start hour left.
        // At most 62 days per call; two indexed queries, no per-call writes.
        Flight::route('GET /availability/days', static function (): void {
            $from = Input::query('from');
            $to = Input::query('to');
            if ($from === null || $to === null || !Validator::isDate($from) || !Validator::isDate($to)) {
                throw ApiException::badRequest('Parametri "from" i "to" moraju biti datumi (YYYY-MM-DD).', 'validation');
            }
            $now = Clock::now();
            $today = $now->format('Y-m-d');
            if ($from < $today) {
                throw ApiException::badRequest('Početni datum ne može biti u prošlosti.', 'date_in_past');
            }
            if ($to < $from) {
                throw ApiException::badRequest('Krajnji datum mora biti nakon početnog.', 'validation');
            }
            $first = new \DateTimeImmutable($from, Clock::zone());
            $days = $first->diff(new \DateTimeImmutable($to, Clock::zone()))->days + 1;
            if ($days > self::MAX_AVAILABILITY_DAYS) {
                throw ApiException::badRequest('Najviše ' . self::MAX_AVAILABILITY_DAYS . ' dana odjednom.', 'range_too_long');
            }
            $withInstructors = array_flip((new AvailabilityDao())->datesWithInstructors($from, $to));
            $blocked = array_flip((new BlockedDateDao())->datesBetween($from, $to));
            $lastBookable = $now->modify('+' . BookingService::MAX_DAYS_AHEAD . ' days')->format('Y-m-d');
            // Today: a start hour must still be ahead (bookings need start > current hour).
            $todayOpen = (int) $now->format('G') < BookingService::LAST_START_HOUR;
            $out = [];
            for ($i = 0; $i < $days; $i++) {
                $date = $first->modify("+{$i} days")->format('Y-m-d');
                $out[] = [
                    'date' => $date,
                    'available' => isset($withInstructors[$date]) && !isset($blocked[$date])
                        && $date <= $lastBookable && ($date !== $today || $todayOpen),
                ];
            }
            Response::json($out);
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
