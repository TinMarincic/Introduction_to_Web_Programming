<?php

declare(strict_types=1);

namespace UniSport\Service;

use UniSport\Clock;
use UniSport\Dao\AvailabilityDao;
use UniSport\Dao\BookingDao;
use UniSport\Dao\UserDao;
use UniSport\Http\ApiException;
use UniSport\Http\Validator;
use UniSport\Security\CurrentUser;

/** Instructors manage only their own availability rows. */
final class AvailabilityService
{
    private const STATUSES = ['active', 'not_active'];

    public function __construct(
        private readonly AvailabilityDao $availability = new AvailabilityDao(),
        private readonly BookingDao $bookings = new BookingDao()
    ) {
    }

    /** @param array<string, mixed> $data */
    public function create(CurrentUser $instructor, array $data): int
    {
        $date = (string) Validator::date($data, 'date', 'Datum');
        $status = (string) Validator::enum($data, 'status', 'Status', self::STATUSES);
        $this->assertNotPast($date);
        if ($this->availability->existsFor($instructor->id, $date)) {
            throw ApiException::conflict('Za ovaj datum već postoji unos dostupnosti.', 'availability_exists');
        }
        try {
            return $this->availability->create($instructor->id, $date, $status);
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000') {
                throw ApiException::conflict('Za ovaj datum već postoji unos dostupnosti.', 'availability_exists');
            }
            throw $e;
        }
    }

    /** @param array<string, mixed> $data */
    public function update(CurrentUser $instructor, int $id, array $data): void
    {
        $this->ownRow($instructor, $id);
        $date = Validator::date($data, 'date', 'Datum', false);
        $status = (string) Validator::enum($data, 'status', 'Status', self::STATUSES);

        // Same instructor-row lock as booking creation, so a booking cannot
        // be committed between the "no bookings that day" check and the change.
        $this->availability->transaction(function () use ($instructor, $id, $date, $status): void {
            (new UserDao())->lockInstructor($instructor->id);
            $row = $this->ownRow($instructor, $id, true);
            $date ??= (string) $row['date'];
            $this->assertNotPast($date);
            if ((string) $row['date'] < Clock::today()) {
                throw ApiException::conflict('Prošle unose nije moguće mijenjati.', 'availability_in_past');
            }
            if ($date !== $row['date'] && $this->availability->existsFor($instructor->id, $date, $id)) {
                throw ApiException::conflict('Za ovaj datum već postoji unos dostupnosti.', 'availability_exists');
            }
            $leavingDay = $date !== $row['date'] || $status === 'not_active';
            if ($leavingDay && $row['status'] === 'active' && $this->bookings->instructorHasBookingsOn($instructor->id, (string) $row['date'], true)) {
                throw ApiException::conflict('Na taj datum već postoje rezervacije, pa se dostupnost ne može ukloniti.', 'has_bookings');
            }
            $this->availability->update($id, $date, $status);
        });
    }

    public function delete(CurrentUser $instructor, int $id): void
    {
        $this->ownRow($instructor, $id);
        $this->availability->transaction(function () use ($instructor, $id): void {
            (new UserDao())->lockInstructor($instructor->id);
            $row = $this->ownRow($instructor, $id, true);
            if ($row['status'] === 'active' && $this->bookings->instructorHasBookingsOn($instructor->id, (string) $row['date'], true)) {
                throw ApiException::conflict('Na taj datum već postoje rezervacije, pa se dostupnost ne može ukloniti.', 'has_bookings');
            }
            $this->availability->delete($id);
        });
    }

    /** @return array<string, mixed> */
    private function ownRow(CurrentUser $instructor, int $id, bool $lock = false): array
    {
        $row = $this->availability->find($id, $lock);
        if ($row === null || (int) $row['instructor_id'] !== $instructor->id) {
            throw ApiException::notFound('Unos dostupnosti nije pronađen.');
        }
        return $row;
    }

    private function assertNotPast(string $date): void
    {
        if ($date < Clock::today()) {
            throw ApiException::badRequest('Nije moguće postaviti dostupnost za prošle datume.', 'date_in_past');
        }
        $limit = Clock::now()->modify('+365 days')->format('Y-m-d');
        if ($date > $limit) {
            throw ApiException::badRequest('Datum je predaleko u budućnosti.', 'validation');
        }
    }
}
