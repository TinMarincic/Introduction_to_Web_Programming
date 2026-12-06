<?php

declare(strict_types=1);

namespace UniSport\Service;

use UniSport\Clock;
use UniSport\Dao\BookingDao;
use UniSport\Mail\Emails;

/** Daily email to the admin with today's private lessons per instructor. */
final class ReportService
{
    /** @return array{sent:bool, bookings:int, date:string} */
    public function sendDailyReport(?string $date = null): array
    {
        $date ??= Clock::today();
        $rows = (new BookingDao())->privateForDate($date);
        if ($rows === []) {
            return ['sent' => false, 'bookings' => 0, 'date' => $date];
        }
        $byInstructor = [];
        foreach ($rows as $r) {
            $id = (int) $r['instructor_id'];
            if (!isset($byInstructor[$id])) {
                $byInstructor[$id] = ['name' => (string) $r['instructor_name'], 'total_hours' => 0, 'rows' => []];
            }
            $byInstructor[$id]['rows'][] = $r;
            $byInstructor[$id]['total_hours'] += (int) $r['num_of_hours'];
        }
        $sent = Emails::dailyReport($date, $byInstructor);
        return ['sent' => $sent, 'bookings' => count($rows), 'date' => $date];
    }
}
