<?php

declare(strict_types=1);

namespace UniSport\Routes;

use Flight;
use UniSport\Clock;
use UniSport\Dao\BlockedDateDao;
use UniSport\Dao\BookingDao;
use UniSport\Dao\ReviewDao;
use UniSport\Dao\ServiceDao;
use UniSport\Dao\SkiSchoolWeekDao;
use UniSport\Dao\UserDao;
use UniSport\Http\ApiException;
use UniSport\Http\ClientIp;
use UniSport\Http\Input;
use UniSport\Http\Response;
use UniSport\Http\Validator;
use UniSport\Security\Auth;
use UniSport\Security\Roles;
use UniSport\Service\BookingService;
use UniSport\Service\MediaService;

final class AdminRoutes
{
    public static function register(): void
    {
        $admin = static fn() => Auth::requireRole([Roles::ADMIN]);

        // ---- Diagnostics -------------------------------------------------
        // Shows how the client IP is seen behind the hosting proxies, to set
        // CLIENT_IP_HEADER / TRUSTED_PROXY_HOPS after deploying. Only these
        // headers, nothing else from the request or the configuration.
        Flight::route('GET /admin/diagnostics/request', static function () use ($admin): void {
            $admin();
            $h = static fn(string $key): ?string => isset($_SERVER[$key]) ? mb_substr((string) $_SERVER[$key], 0, 500) : null;
            Response::noStore();
            Response::json([
                'remote_addr' => $h('REMOTE_ADDR'),
                'x_forwarded_for' => $h('HTTP_X_FORWARDED_FOR'),
                'x_real_ip' => $h('HTTP_X_REAL_IP'),
                'cf_connecting_ip' => $h('HTTP_CF_CONNECTING_IP'),
                'true_client_ip' => $h('HTTP_TRUE_CLIENT_IP'),
                'forwarded' => $h('HTTP_FORWARDED'),
                'client_ip' => ClientIp::get(),
            ]);
        });

        // ---- Bookings ----------------------------------------------------
        Flight::route('GET /admin/bookings/private', static function () use ($admin): void {
            $admin();
            $grouped = [];
            foreach ((new BookingDao())->upcomingPrivateForAdmin(Clock::today()) as $b) {
                $grouped[(string) $b['instructor_full_name']][] = [
                    'booking_id' => (int) $b['booking_id'],
                    'client_name' => $b['client_name'],
                    'client_phone' => $b['client_phone'],
                    'date' => $b['date'],
                    'start_time' => $b['start_time'],
                    'session_type' => $b['session_type'],
                    'service_name' => $b['service_name'],
                    'num_of_hours' => (int) $b['num_of_hours'],
                    'status' => $b['status'],
                ];
            }
            Response::noStore();
            Response::json((object) $grouped);
        });

        Flight::route('GET /admin/bookings/ski-school', static function () use ($admin): void {
            $admin();
            $weeks = (new SkiSchoolWeekDao())->listAll();
            $byWeek = [];
            foreach ((new BookingDao())->skiSchoolBookingsForAdmin() as $b) {
                $byWeek[(int) $b['week_id']][] = [
                    'booking_id' => (int) $b['booking_id'],
                    'user_name' => $b['user_name'],
                    'user_surname' => $b['user_surname'],
                    'child_first_name' => $b['child_first_name'],
                    'child_last_name' => $b['child_last_name'],
                    'phone_number' => $b['phone_number'],
                    'date_of_birth' => $b['date_of_birth'],
                    'ski_level' => $b['ski_level'],
                    'address' => $b['address'],
                    'allergies' => $b['allergies'],
                    'is_vegetarian' => $b['is_vegetarian'] !== null ? (int) $b['is_vegetarian'] : 0,
                    'status' => $b['status'],
                ];
            }
            $out = [];
            foreach ($weeks as $w) {
                $out[] = ['week' => PublicRoutes::week($w), 'bookings' => $byWeek[(int) $w['id']] ?? []];
            }
            Response::noStore();
            Response::json($out);
        });

        Flight::route('DELETE /admin/bookings/range', static function () use ($admin): void {
            $user = $admin();
            $data = Input::json();
            $start = (string) Validator::date($data, 'start_date', 'Početni datum');
            $end = (string) Validator::date($data, 'end_date', 'Krajnji datum');
            $result = (new BookingService())->cancelRange($user, $start, $end);
            Response::json([
                'message' => "Otkazano rezervacija: {$result['cancelled']}. Datumi od {$start} do {$end} su blokirani.",
                'cancelled' => $result['cancelled'],
            ]);
        });

        Flight::route('GET /admin/blocked-dates', static function () use ($admin): void {
            $admin();
            Response::noStore();
            Response::json((new BlockedDateDao())->listFrom(Clock::today()));
        });

        Flight::route('DELETE /admin/blocked-dates/@date', static function (string $date) use ($admin): void {
            $admin();
            if (!Validator::isDate($date)) {
                throw ApiException::notFound();
            }
            if (!(new BlockedDateDao())->unblock($date)) {
                throw ApiException::notFound('Datum nije blokiran.');
            }
            Response::json(['message' => 'Datum je ponovo otvoren za rezervacije.']);
        });

        // ---- Ski school weeks ---------------------------------------------
        Flight::route('GET /admin/ski-school/weeks', static function () use ($admin): void {
            $admin();
            Response::noStore();
            Response::json(array_map([PublicRoutes::class, 'week'], (new SkiSchoolWeekDao())->listAll()));
        });

        Flight::route('POST /admin/ski-school/weeks', static function () use ($admin): void {
            $admin();
            $f = self::weekFields(Input::json(), true);
            $id = (new SkiSchoolWeekDao())->create($f);
            Response::json(['id' => $id, 'message' => 'Sedmica je dodana.'], 201);
        });

        Flight::route('PUT /admin/ski-school/weeks/@id', static function (string $id) use ($admin): void {
            $admin();
            $weekId = Input::id($id);
            $dao = new SkiSchoolWeekDao();
            $existing = $dao->find($weekId);
            if ($existing === null) {
                throw ApiException::notFound('Sedmica nije pronađena.');
            }
            $f = self::weekFields(Input::json(), false, $existing);
            $dao->update($weekId, $f);
            Response::json(['message' => 'Sedmica je ažurirana.']);
        });

        Flight::route('DELETE /admin/ski-school/weeks/@id', static function (string $id) use ($admin): void {
            $admin();
            $weekId = Input::id($id);
            $dao = new SkiSchoolWeekDao();
            if ($dao->find($weekId) === null) {
                throw ApiException::notFound('Sedmica nije pronađena.');
            }
            if ((new BookingDao())->weekIsUsed($weekId)) {
                throw ApiException::conflict('Sedmica ima prijave i ne može se obrisati. Deaktivirajte je umjesto brisanja.', 'week_has_bookings');
            }
            $dao->delete($weekId);
            Response::json(['message' => 'Sedmica je obrisana.']);
        });

        // ---- Services --------------------------------------------------------
        Flight::route('POST /api/services', static function () use ($admin): void {
            $admin();
            $f = self::serviceFields(Input::json(), null);
            $id = (new ServiceDao())->create($f);
            Response::json(['id' => $id, 'message' => 'Usluga je dodana.'], 201);
        });

        Flight::route('PUT /api/services/@id', static function (string $id) use ($admin): void {
            $admin();
            $serviceId = Input::id($id);
            $dao = new ServiceDao();
            $current = $dao->find($serviceId);
            if ($current === null) {
                throw ApiException::notFound('Usluga nije pronađena.');
            }
            $dao->update($serviceId, self::serviceFields(Input::json(), $current));
            Response::json(['message' => 'Usluga je ažurirana.']);
        });

        Flight::route('DELETE /api/services/@id', static function (string $id) use ($admin): void {
            $admin();
            $serviceId = Input::id($id);
            $dao = new ServiceDao();
            if ($dao->find($serviceId) === null) {
                throw ApiException::notFound('Usluga nije pronađena.');
            }
            if ((new BookingDao())->serviceIsUsed($serviceId)) {
                throw ApiException::conflict('Usluga je korištena u rezervacijama i ne može se obrisati.', 'service_in_use');
            }
            $dao->delete($serviceId);
            Response::json(['message' => 'Usluga je obrisana.']);
        });

        // ---- Instructors -----------------------------------------------------
        Flight::route('GET /admin/instructors', static function () use ($admin): void {
            $admin();
            Response::noStore();
            Response::json(array_map(static fn(array $r): array => PublicRoutes::publicInstructor($r) + ['username' => (string) $r['username']], (new UserDao())->listInstructorsAdmin()));
        });

        Flight::route('POST /instructors', static function () use ($admin): void {
            $admin();
            $data = [
                'name' => Input::post('name'),
                'surname' => Input::post('surname'),
                'licence' => Input::post('licence'),
                'username' => Input::post('username'),
                'password' => Input::post('password'),
            ];
            $name = (string) Validator::line($data, 'name', 'Ime', 1, 100);
            $surname = (string) Validator::line($data, 'surname', 'Prezime', 1, 100);
            $licence = Validator::line($data, 'licence', 'Licenca', 1, 50, false);
            $email = Validator::email($data, 'username', 'Email');
            $password = Validator::password($data, 'password');

            $media = new MediaService();
            $image = $media->prepareInstructorImage();

            $users = new UserDao();
            if ($users->emailExists($email)) {
                throw ApiException::conflict('Email adresa je već u upotrebi.', 'email_taken');
            }
            $id = $users->createInstructor($name, $surname, $licence, $email, password_hash($password, PASSWORD_DEFAULT));
            $imageUrl = $image !== null ? $media->tryStoreInstructorImage($id, $image) : null;
            Response::json([
                'id' => $id,
                'image_url' => $imageUrl,
                'message' => $image !== null && $imageUrl === null
                    ? 'Instruktor je dodan, ali slika nije spremljena. Pokušajte ponovo dodati sliku.'
                    : 'Instruktor je dodan.',
            ], 201);
        });

        Flight::route('PUT /instructors/@id', static function (string $id) use ($admin): void {
            $admin();
            $instructorId = Input::id($id);
            $users = new UserDao();
            if ($users->findInstructor($instructorId) === null) {
                throw ApiException::notFound('Instruktor nije pronađen.');
            }
            $data = Input::json();
            $fields = [];
            if (array_key_exists('name', $data)) {
                $fields['name'] = Validator::line($data, 'name', 'Ime', 1, 100);
            }
            if (array_key_exists('surname', $data)) {
                $fields['surname'] = Validator::line($data, 'surname', 'Prezime', 1, 100);
            }
            if (array_key_exists('licence', $data)) {
                $fields['licence'] = Validator::line($data, 'licence', 'Licenca', 1, 50, false);
            }
            $users->updateInstructor($instructorId, $fields);
            Response::json(['message' => 'Instruktor je ažuriran.']);
        });

        Flight::route('POST /instructors/@id/image', static function (string $id) use ($admin): void {
            $admin();
            $instructorId = Input::id($id);
            if ((new UserDao())->findInstructor($instructorId) === null) {
                throw ApiException::notFound('Instruktor nije pronađen.');
            }
            $media = new MediaService();
            $image = $media->prepareInstructorImage();
            if ($image === null) {
                throw ApiException::badRequest('Odaberite sliku.', 'no_files');
            }
            Response::json(['image_url' => $media->storeInstructorImage($instructorId, $image)]);
        });

        Flight::route('DELETE /instructors/@id', static function (string $id) use ($admin): void {
            $admin();
            $instructorId = Input::id($id);
            $users = new UserDao();
            if ($users->findInstructor($instructorId) === null) {
                throw ApiException::notFound('Instruktor nije pronađen.');
            }
            $today = Clock::today();
            // Same instructor-row lock as booking creation: no booking can be
            // committed between the check and the deletion.
            $users->transaction(static function () use ($users, $instructorId, $today): void {
                if (!$users->lockInstructor($instructorId)) {
                    throw ApiException::notFound('Instruktor nije pronađen.');
                }
                if ((new BookingDao())->instructorHasFutureBookings($instructorId, $today, true)) {
                    throw ApiException::conflict('Instruktor ima buduće rezervacije. Otkažite ih prije brisanja.', 'has_future_bookings');
                }
                if ($users->hasAnyReferences($instructorId)) {
                    $users->softDelete($instructorId, $today);
                } else {
                    $users->hardDelete($instructorId);
                }
            });
            Response::json(['message' => 'Instruktor je obrisan.']);
        });

        // ---- Gallery and reviews -------------------------------------------
        Flight::route('POST /gallery', static function () use ($admin): void {
            $admin();
            $result = (new MediaService())->uploadGallery();
            Response::json(['success' => true] + $result, 201);
        });

        Flight::route('DELETE /gallery', static function () use ($admin): void {
            $admin();
            (new MediaService())->deleteGallery(Input::json()['key'] ?? null);
            Response::json(['success' => true]);
        });

        Flight::route('DELETE /reviews/@id', static function (string $id) use ($admin): void {
            $admin();
            if (!(new ReviewDao())->delete(Input::id($id))) {
                throw ApiException::notFound('Recenzija nije pronađena.');
            }
            Response::json(['message' => 'Recenzija je obrisana.']);
        });
    }

    /**
     * @param array<string, mixed> $data
     * @param array<string, mixed>|null $existing
     * @return array<string, mixed>
     */
    private static function weekFields(array $data, bool $create, ?array $existing = null): array
    {
        $f = [];
        if ($create || array_key_exists('label', $data)) {
            $f['label'] = Validator::line($data, 'label', 'Naziv sedmice', 1, 100);
        }
        if ($create || array_key_exists('start_date', $data)) {
            $f['start_date'] = Validator::date($data, 'start_date', 'Početak');
        }
        if ($create || array_key_exists('end_date', $data)) {
            $f['end_date'] = Validator::date($data, 'end_date', 'Kraj');
        }
        if ($create || array_key_exists('capacity', $data)) {
            $f['capacity'] = Validator::int($data, 'capacity', 'Broj mjesta', 1, 1000, !$create) ?? 100;
        }
        if ($create || array_key_exists('is_active', $data)) {
            $f['is_active'] = Validator::bool01($data, 'is_active', 'Aktivna', true);
        }
        $start = $f['start_date'] ?? ($existing['start_date'] ?? null);
        $end = $f['end_date'] ?? ($existing['end_date'] ?? null);
        if ($start !== null && $end !== null && $start > $end) {
            throw ApiException::badRequest('Početak sedmice mora biti prije kraja.', 'validation');
        }
        return $f;
    }

    /**
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     */
    /**
     * @param array<string, mixed>|null $current the stored service when updating, null when creating
     * @return array<string, mixed>
     */
    private static function serviceFields(array $data, ?array $current): array
    {
        $create = $current === null;
        $f = [];
        if ($create || array_key_exists('name', $data)) {
            $f['name'] = Validator::line($data, 'name', 'Naziv', 1, 255);
        }
        if ($create || array_key_exists('description', $data)) {
            $f['description'] = Validator::string($data, 'description', 'Opis', 1, 1000, false);
        }
        if ($create || array_key_exists('price', $data)) {
            $f['price'] = Validator::int($data, 'price', 'Cijena', 0, 100000, false);
        }
        if ($create || array_key_exists('category', $data)) {
            $f['category'] = Validator::enum($data, 'category', 'Kategorija', ServiceDao::CATEGORIES, false) ?? 'private_instruction';
        }
        // ski_level only means something for ski_school services.
        if (array_key_exists('ski_level', $data)) {
            $f['ski_level'] = Validator::enum($data, 'ski_level', 'Nivo', ServiceDao::SKI_LEVELS, false);
        }
        $category = $f['category'] ?? ($current['category'] ?? 'private_instruction');
        if ($category !== 'ski_school' && ($create || array_key_exists('ski_level', $f) || array_key_exists('category', $f))) {
            $f['ski_level'] = null;
        }
        if (array_key_exists('valid_from', $data)) {
            $f['valid_from'] = Validator::date($data, 'valid_from', 'Vrijedi od', false);
        }
        if (array_key_exists('valid_to', $data)) {
            $f['valid_to'] = Validator::date($data, 'valid_to', 'Vrijedi do', false);
        }
        return $f;
    }
}
