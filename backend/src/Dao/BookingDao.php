<?php

declare(strict_types=1);

namespace UniSport\Dao;

final class BookingDao extends BaseDao
{
    /** Client name: admin-entered participant name, else the booking user's name. */
    private const CLIENT_NAME = "COALESCE(NULLIF(TRIM(CONCAT_WS(' ', b.participant_first_name, b.participant_last_name)), ''),
                                         NULLIF(TRIM(CONCAT_WS(' ', c.name, c.surname)), ''))";
    private const CLIENT_PHONE = "COALESCE(NULLIF(b.participant_phone, ''), c.phone)";

    /** $lock = locking read (latest committed data, see BaseDao::transaction). */
    public function hasConflict(int $instructorId, string $date, string $startTime, int $hours, bool $lock = false): bool
    {
        return $this->scalar(
            "SELECT id FROM bookings
             WHERE instructor_id = :iid AND date = :date AND status <> 'cancelled'
               AND TIME_TO_SEC(start_time) < TIME_TO_SEC(:start1) + :dur1 * 3600
               AND TIME_TO_SEC(start_time) + num_of_hours * 3600 > TIME_TO_SEC(:start2)
             LIMIT 1" . ($lock ? ' FOR UPDATE' : ''),
            ['iid' => $instructorId, 'date' => $date, 'start1' => $startTime, 'dur1' => $hours, 'start2' => $startTime]
        ) !== null;
    }

    /**
     * Counts with a locking read of the matching rows. (Rows are fetched and
     * counted in PHP rather than with COUNT(*) ... FOR UPDATE, which is the
     * most portable locking form for MySQL and TiDB.)
     */
    private function lockedCount(string $sql, array $params): int
    {
        return count($this->all($sql . ' FOR UPDATE', $params));
    }

    /** Active (not cancelled) private lessons from today on, booked by the user. */
    public function countActiveFutureForUser(int $userId, string $today): int
    {
        return $this->lockedCount(
            "SELECT id FROM bookings WHERE user_id = :uid AND session_type = 'Private_instruction'
               AND date >= :today AND status <> 'cancelled'",
            ['uid' => $userId, 'today' => $today]
        );
    }

    public function countSkiSchoolForUserWeek(int $userId, int $weekId): int
    {
        return $this->lockedCount(
            "SELECT id FROM bookings WHERE user_id = :uid AND session_type = 'Ski_school'
               AND ski_school_week_id = :w AND status <> 'cancelled'",
            ['uid' => $userId, 'w' => $weekId]
        );
    }

    public function countSkiSchoolForWeekLocked(int $weekId): int
    {
        return $this->lockedCount(
            "SELECT id FROM bookings WHERE session_type = 'Ski_school' AND ski_school_week_id = :w AND status <> 'cancelled'",
            ['w' => $weekId]
        );
    }

    /**
     * Review eligibility: a lesson that already happened (private lesson on
     * or before today, or a ski-school week that has started).
     */
    public function userHasPastBooking(int $userId, string $today): bool
    {
        return $this->scalar(
            "SELECT 1 FROM bookings b LEFT JOIN ski_school_weeks w ON w.id = b.ski_school_week_id
             WHERE b.user_id = :uid AND b.status <> 'cancelled'
               AND ( (b.session_type = 'Private_instruction' AND b.date <= :t1)
                  OR (b.session_type = 'Ski_school' AND w.start_date <= :t2) )
             LIMIT 1",
            ['uid' => $userId, 't1' => $today, 't2' => $today]
        ) !== null;
    }

    /** @param array<string, mixed> $b validated values */
    public function createPrivate(array $b): int
    {
        return $this->insert(
            "INSERT INTO bookings (user_id, instructor_id, service_id, session_type, date, start_time, num_of_hours, status,
                                   participant_first_name, participant_last_name, participant_phone, created_at)
             VALUES (:user_id, :instructor_id, :service_id, 'Private_instruction', :date, :start_time, :hours, 'confirmed',
                     :pfirst, :plast, :pphone, NOW())",
            [
                'user_id' => $b['user_id'], 'instructor_id' => $b['instructor_id'], 'service_id' => $b['service_id'],
                'date' => $b['date'], 'start_time' => $b['start_time'], 'hours' => $b['num_of_hours'],
                'pfirst' => $b['participant_first_name'], 'plast' => $b['participant_last_name'], 'pphone' => $b['participant_phone'],
            ]
        );
    }

    /** @param array<string, mixed> $b validated values */
    public function createSkiSchool(array $b): int
    {
        return $this->insert(
            "INSERT INTO bookings (user_id, service_id, session_type, status, ski_school_week_id, first_name, last_name,
                                   phone_number, date_of_birth, ski_level, address, is_vegetarian, allergies, created_at)
             VALUES (:user_id, :service_id, 'Ski_school', 'confirmed', :week_id, :first_name, :last_name,
                     :phone, :dob, :level, :address, :veg, :allergies, NOW())",
            [
                'user_id' => $b['user_id'], 'service_id' => $b['service_id'], 'week_id' => $b['week_id'],
                'first_name' => $b['first_name'], 'last_name' => $b['last_name'], 'phone' => $b['phone_number'],
                'dob' => $b['date_of_birth'], 'level' => $b['ski_level'], 'address' => $b['address'],
                'veg' => $b['is_vegetarian'], 'allergies' => $b['allergies'],
            ]
        );
    }

    /** Full booking with client and instructor info (for emails and permission checks). @return array<string, mixed>|null */
    public function findDetailed(int $id): ?array
    {
        return $this->one(
            'SELECT b.id, b.user_id, b.instructor_id, b.session_type, b.date, b.start_time, b.num_of_hours, b.status,
                    b.first_name, b.last_name, b.ski_school_week_id,
                    ' . self::CLIENT_NAME . ' AS client_name,
                    c.username AS client_email, c.role AS client_role,
                    CONCAT_WS(\' \', i.name, i.surname) AS instructor_name, i.username AS instructor_email,
                    w.label AS week_label, w.start_date AS week_start_date, w.end_date AS week_end_date,
                    s.name AS service_name, s.price AS service_price
             FROM bookings b
             JOIN users c ON c.id = b.user_id
             LEFT JOIN users i ON i.id = b.instructor_id
             LEFT JOIN ski_school_weeks w ON w.id = b.ski_school_week_id
             LEFT JOIN services s ON s.id = b.service_id
             WHERE b.id = :id',
            ['id' => $id]
        );
    }

    public function delete(int $id): bool
    {
        return $this->exec('DELETE FROM bookings WHERE id = :id', ['id' => $id]) > 0;
    }

    /** @return list<array<string, mixed>> */
    public function busySlots(int $instructorId, string $date): array
    {
        return $this->all(
            "SELECT DATE_FORMAT(start_time, '%H:%i') AS start_time, num_of_hours
             FROM bookings WHERE instructor_id = :iid AND date = :date AND status <> 'cancelled'
             ORDER BY start_time",
            ['iid' => $instructorId, 'date' => $date]
        );
    }


    /** @return list<array<string, mixed>> */
    public function listForUser(int $userId, string $today): array
    {
        return $this->all(
            "SELECT b.id, b.session_type, b.date, DATE_FORMAT(b.start_time, '%H:%i') AS start_time, b.num_of_hours, b.status,
                    s.name AS service_name, i.name AS instructor_name, i.surname AS instructor_surname,
                    w.label AS week_label, w.start_date AS week_start_date, w.end_date AS week_end_date,
                    b.first_name, b.last_name, b.phone_number, b.date_of_birth, b.ski_level,
                    b.address, b.is_vegetarian, b.allergies,
                    b.participant_first_name, b.participant_last_name, b.participant_phone
             FROM bookings b
             LEFT JOIN services s ON s.id = b.service_id
             LEFT JOIN users i ON i.id = b.instructor_id
             LEFT JOIN ski_school_weeks w ON w.id = b.ski_school_week_id
             WHERE b.user_id = :uid AND b.status <> 'cancelled'
               AND ( (b.session_type = 'Private_instruction' AND b.date >= :today1)
                  OR (b.session_type = 'Ski_school' AND w.end_date >= :today2) )
             ORDER BY COALESCE(b.date, w.start_date), b.start_time",
            ['uid' => $userId, 'today1' => $today, 'today2' => $today]
        );
    }

    /** @return list<array<string, mixed>> */
    public function upcomingForInstructor(int $instructorId, string $today): array
    {
        return $this->all(
            'SELECT b.id AS booking_id, ' . self::CLIENT_NAME . ' AS client_name, ' . self::CLIENT_PHONE . " AS phone,
                    b.date, DATE_FORMAT(b.start_time, '%H:%i') AS start_time, b.session_type, b.num_of_hours, b.status,
                    s.name AS service_name
             FROM bookings b JOIN users c ON c.id = b.user_id
             LEFT JOIN services s ON s.id = b.service_id
             WHERE b.instructor_id = :iid AND b.date >= :today AND b.status <> 'cancelled' AND c.is_system = 0
             ORDER BY b.date, b.start_time",
            ['iid' => $instructorId, 'today' => $today]
        );
    }

    /** @return array{hours_this_month:int, upcoming_this_month:int} */
    public function instructorSummary(int $instructorId, string $monthStart, string $monthEnd, string $today): array
    {
        $row = $this->one(
            "SELECT COALESCE(SUM(b.num_of_hours), 0) AS hours,
                    COALESCE(SUM(CASE WHEN b.date >= :today THEN 1 ELSE 0 END), 0) AS upcoming
             FROM bookings b JOIN users c ON c.id = b.user_id
             WHERE b.instructor_id = :iid AND b.date BETWEEN :start AND :end AND b.status <> 'cancelled' AND c.is_system = 0",
            ['iid' => $instructorId, 'start' => $monthStart, 'end' => $monthEnd, 'today' => $today]
        );
        return ['hours_this_month' => (int) ($row['hours'] ?? 0), 'upcoming_this_month' => (int) ($row['upcoming'] ?? 0)];
    }

    /** @return list<array<string, mixed>> */
    public function upcomingPrivateForAdmin(string $today): array
    {
        return $this->all(
            "SELECT CONCAT_WS(' ', i.name, i.surname) AS instructor_full_name, i.id AS instructor_id,
                    b.id AS booking_id, " . self::CLIENT_NAME . ' AS client_name, ' . self::CLIENT_PHONE . " AS client_phone,
                    b.date, DATE_FORMAT(b.start_time, '%H:%i') AS start_time, b.session_type, b.num_of_hours, b.status,
                    s.name AS service_name
             FROM bookings b
             JOIN users i ON i.id = b.instructor_id
             JOIN users c ON c.id = b.user_id
             LEFT JOIN services s ON s.id = b.service_id
             WHERE b.session_type = 'Private_instruction' AND b.date >= :today AND b.status <> 'cancelled' AND c.is_system = 0
             ORDER BY i.surname, i.name, i.id, b.date, b.start_time",
            ['today' => $today]
        );
    }

    /** @return list<array<string, mixed>> */
    public function skiSchoolBookingsForAdmin(): array
    {
        return $this->all(
            "SELECT b.id AS booking_id, b.ski_school_week_id AS week_id, c.name AS user_name, c.surname AS user_surname,
                    b.first_name AS child_first_name, b.last_name AS child_last_name, b.phone_number, b.date_of_birth,
                    b.ski_level, b.address, b.allergies, b.is_vegetarian, b.status
             FROM bookings b JOIN users c ON c.id = b.user_id
             WHERE b.session_type = 'Ski_school' AND b.status <> 'cancelled' AND b.ski_school_week_id IS NOT NULL
             ORDER BY b.ski_school_week_id, b.last_name, b.first_name, b.id"
        );
    }

    /** Bookings by real users in a date range (to cancel). @return list<array<string, mixed>> */
    public function findInRange(string $start, string $end): array
    {
        return $this->all(
            "SELECT b.id, b.date, DATE_FORMAT(b.start_time, '%H:%i') AS start_time, b.num_of_hours, c.username AS email,
                    CONCAT_WS(' ', c.name, c.surname) AS name, c.role AS user_role,
                    " . self::CLIENT_NAME . " AS client_name,
                    i.username AS instructor_email, CONCAT_WS(' ', i.name, i.surname) AS instructor_name
             FROM bookings b
             JOIN users c ON c.id = b.user_id
             LEFT JOIN users i ON i.id = b.instructor_id
             WHERE b.date BETWEEN :start AND :end AND b.status <> 'cancelled'",
            ['start' => $start, 'end' => $end]
        );
    }

    public function deleteInRange(string $start, string $end): int
    {
        return $this->exec('DELETE FROM bookings WHERE date BETWEEN :start AND :end', ['start' => $start, 'end' => $end]);
    }

    public function instructorHasBookingsOn(int $instructorId, string $date, bool $lock = false): bool
    {
        return $this->scalar(
            "SELECT id FROM bookings WHERE instructor_id = :iid AND date = :date AND status <> 'cancelled' LIMIT 1" . ($lock ? ' FOR UPDATE' : ''),
            ['iid' => $instructorId, 'date' => $date]
        ) !== null;
    }

    public function instructorHasFutureBookings(int $instructorId, string $today, bool $lock = false): bool
    {
        return $this->scalar(
            "SELECT id FROM bookings WHERE instructor_id = :iid AND date >= :today AND status <> 'cancelled' LIMIT 1" . ($lock ? ' FOR UPDATE' : ''),
            ['iid' => $instructorId, 'today' => $today]
        ) !== null;
    }

    public function serviceIsUsed(int $serviceId): bool
    {
        return $this->scalar('SELECT 1 FROM bookings WHERE service_id = :id LIMIT 1', ['id' => $serviceId]) !== null;
    }

    public function weekIsUsed(int $weekId): bool
    {
        return $this->scalar('SELECT 1 FROM bookings WHERE ski_school_week_id = :id LIMIT 1', ['id' => $weekId]) !== null;
    }

    /** Confirmed private lessons on a date for the daily report. @return list<array<string, mixed>> */
    public function privateForDate(string $date): array
    {
        return $this->all(
            "SELECT b.id, DATE_FORMAT(b.start_time, '%H:%i') AS start_time, b.num_of_hours, s.name AS service_name,
                    " . self::CLIENT_NAME . ' AS client_name, ' . self::CLIENT_PHONE . " AS client_phone,
                    i.id AS instructor_id, CONCAT_WS(' ', i.name, i.surname) AS instructor_name
             FROM bookings b
             JOIN users c ON c.id = b.user_id
             JOIN users i ON i.id = b.instructor_id
             LEFT JOIN services s ON s.id = b.service_id
             WHERE b.session_type = 'Private_instruction' AND b.date = :date AND b.status = 'confirmed' AND c.is_system = 0
             ORDER BY i.name, i.surname, b.start_time",
            ['date' => $date]
        );
    }
}
