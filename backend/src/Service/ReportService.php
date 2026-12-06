<?php

declare(strict_types=1);

namespace UniSport\Service;

use DateTimeImmutable;
use Throwable;
use UniSport\Clock;
use UniSport\Dao\BookingDao;
use UniSport\Dao\ReportRunDao;
use UniSport\Dao\SkiSchoolWeekDao;
use UniSport\Mail\Emails;

/**
 * Daily email to the admin: the day's private lessons per instructor and the
 * ski-school weeks that are running or start within a week. Sent once per
 * date (report_runs), also on days without lessons, so a missing email
 * means "cron or API broken", not "nothing booked".
 */
final class ReportService
{
    /** Ski-school weeks starting within this many days are included. */
    public const SKI_SCHOOL_LOOKAHEAD_DAYS = 7;

    /**
     * $force sends even if the report for $date already went out (CLI only).
     *
     * @return array{sent:bool, already_sent:bool, bookings:int, ski_school:int, date:string}
     */
    public function sendDailyReport(?string $date = null, bool $force = false): array
    {
        $date ??= Clock::today();
        $runs = new ReportRunDao();
        if (!$runs->claim($date) && !$force) {
            return ['sent' => false, 'already_sent' => true, 'bookings' => 0, 'ski_school' => 0, 'date' => $date];
        }
        try {
            $bookings = new BookingDao();
            $rows = $bookings->privateForDate($date);
            $byInstructor = [];
            foreach ($rows as $r) {
                $id = (int) $r['instructor_id'];
                if (!isset($byInstructor[$id])) {
                    $byInstructor[$id] = ['name' => (string) $r['instructor_name'], 'total_hours' => 0, 'rows' => []];
                }
                $byInstructor[$id]['rows'][] = $r;
                $byInstructor[$id]['total_hours'] += (int) $r['num_of_hours'];
            }

            $until = (new DateTimeImmutable($date, Clock::zone()))->modify('+' . self::SKI_SCHOOL_LOOKAHEAD_DAYS . ' days')->format('Y-m-d');
            $weeks = [];
            $participants = 0;
            foreach ((new SkiSchoolWeekDao())->runningOrStartingBy($date, $until) as $w) {
                $list = $bookings->skiSchoolParticipants((int) $w['id']);
                $participants += count($list);
                $weeks[] = $w + ['participants' => $list];
            }

            $sent = Emails::dailyReport($date, $byInstructor, $weeks);
        } catch (Throwable $e) {
            $runs->release($date);
            throw $e;
        }
        if ($sent) {
            $runs->markSent($date);
        } else {
            $runs->release($date);
        }
        return ['sent' => $sent, 'already_sent' => false, 'bookings' => count($rows), 'ski_school' => $participants, 'date' => $date];
    }
}
