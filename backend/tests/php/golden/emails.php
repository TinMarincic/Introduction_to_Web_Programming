<?php
declare(strict_types=1);

/*
 * Renders every email of src/Mail/Emails.php with fixed inputs, Bosnian (every customer's default), for
 * tests/php/EmailsGoldenTest.php. The golden file tests/fixtures/emails-golden.json was made with the code that
 * was live before the English emails (origin/main, afbbbd4), so the test proves the Bosnian emails did not
 * change by a single byte. Regenerate it only from the code that is live (never from a branch under work):
 *
 *   git worktree add --detach /tmp/unisport-main origin/main
 *   (cd /tmp/unisport-main/backend && composer install)
 *   php backend/tests/php/golden/emails.php /tmp/unisport-main/backend > backend/tests/fixtures/emails-golden.json
 *   git worktree remove --force /tmp/unisport-main
 *
 * It calls the Emails API of whichever code it runs against: the one before English emails (no $locale,
 * userCancellation with a $when string) or the current one ('bs', userCancellation with the booking row).
 */

use UniSport\Http\Deferred;
use UniSport\Mail\Emails;
use UniSport\Mail\Mailer;
use UniSport\Mail\MailerFactory;
use UniSport\Mail\Message;

/** @return array<string, array<string, string|null>> case name => message fields */
function render_golden_emails(): array
{
    $env = ['FRONTEND_URL' => 'https://skiunisport.test', 'MAIL_ADMIN_ADDRESS' => 'inbox@unisport.test',
        'MAIL_REPLY_TO' => 'reply@unisport.test', 'MAIL_FROM_ADDRESS' => 'no-reply@unisport.test'];
    $saved = [];
    foreach ($env as $k => $v) {
        $saved[$k] = $_ENV[$k] ?? null;
        $_ENV[$k] = $v;
    }
    $capture = new class implements Mailer {
        /** @var list<Message> */
        public array $sent = [];

        public function send(Message $message): bool
        {
            $this->sent[] = $message;
            return true;
        }
    };
    MailerFactory::set($capture);

    $current = (new ReflectionMethod(Emails::class, 'userCancellation'))->getParameters()[2]->getName() === 'booking';
    $bs = $current ? ['bs'] : [];
    $name = 'Ana <b>Šarić</b> & Co';
    $out = [];
    $case = static function (string $label, callable $fn) use (&$out, $capture): void {
        $capture->sent = [];
        $fn();
        Deferred::runNow();
        foreach ($capture->sent as $i => $m) {
            $out[$label . (count($capture->sent) > 1 ? "#{$i}" : '')] = [
                'to' => $m->toEmail, 'to_name' => $m->toName, 'subject' => $m->subject,
                'html' => $m->html, 'text' => $m->text, 'reply_to' => $m->replyToEmail, 'reply_to_name' => $m->replyToName,
            ];
        }
    };

    try {
        $case('verification', fn() => Emails::verification('ana+test@example.com', $name, str_repeat('a', 64), ...$bs));
        $case('passwordReset', fn() => Emails::passwordReset('ana+test@example.com', $name, str_repeat('b', 64), ...$bs));
        $case('existingAccount', fn() => Emails::existingAccount('ana+test@example.com', $name, ...$bs));
        $case('userClosureCancellation', fn() => Emails::userClosureCancellation('ana@example.com', $name, '2027-01-05', '09:00', 'Marko Uzorak', ...$bs));
        $case('userClosureCancellation-noInstructor', fn() => Emails::userClosureCancellation('ana@example.com', $name, '2027-01-05', '14:00', '', ...$bs));
        $case('userBookingConfirmation', fn() => Emails::userBookingConfirmation('ana@example.com', $name, '2026-12-07', '10:00', 2, 'Marko Uzorak', '1 na 2', 80, ...$bs));
        $case('userBookingConfirmation-noPrice', fn() => Emails::userBookingConfirmation('ana@example.com', $name, '2026-12-31', '15:00', 1, 'Lejla Testna', 'nesto pored ponuđenih opcija', null, ...$bs));
        $case('userSkiSchoolConfirmation', fn() => Emails::userSkiSchoolConfirmation('ana@example.com', $name,
            ['child' => 'Mia Šarić', 'week' => '4.–8. januar 2027.', 'start' => '2027-01-04', 'end' => '2027-01-08', 'level' => 'početnik', 'price' => 560], ...$bs));
        $case('userSkiSchoolConfirmation-advanced-noPrice', fn() => Emails::userSkiSchoolConfirmation('ana@example.com', $name,
            ['child' => 'Mak', 'week' => 'Sedmica 2', 'start' => '2027-01-11', 'end' => '2027-01-15', 'level' => 'napredni', 'price' => null], ...$bs));
        $private = ['session_type' => 'Private_instruction', 'date' => '2027-01-05', 'start_time' => '11:00:00',
            'week_label' => null, 'week_start_date' => null, 'week_end_date' => null];
        $school = ['session_type' => 'Ski_school', 'date' => null, 'start_time' => null,
            'week_label' => '4.–8. januar 2027.', 'week_start_date' => '2027-01-04', 'week_end_date' => '2027-01-08'];
        foreach (['private' => $private, 'skiSchool' => $school] as $kind => $booking) {
            // Before English emails BookingService::cancel built "when" with exactly this expression.
            $when = $booking['session_type'] === 'Ski_school'
                ? 'Ski škola, ' . (string) ($booking['week_label'] ?? '')
                : Emails::niceDate((string) $booking['date']) . ' ' . substr((string) $booking['start_time'], 0, 5);
            $case("userCancellation-{$kind}", fn() => $current
                ? Emails::userCancellation('ana@example.com', $name, $booking, 'bs')
                : Emails::userCancellation('ana@example.com', $name, $when));
        }
        // Staff and school emails (Bosnian only).
        $case('instructorNewBooking', fn() => Emails::instructorNewBooking('marko@example.com', 'Marko Uzorak', $name, '2027-01-05', '10:00', 2));
        $case('instructorCancellation', fn() => Emails::instructorCancellation('marko@example.com', 'Marko Uzorak', $name, '2027-01-05', '10:00'));
        $case('instructorClosure', fn() => Emails::instructorClosure('marko@example.com', 'Marko Uzorak', $name, '2027-01-05', '10:00'));
        $case('adminSkiSchoolSignup', fn() => Emails::adminSkiSchoolSignup('Mia Šarić', '4.–8. januar 2027.', ['Polaznik' => 'Mia Šarić', 'Cijena' => '560 KM']));
        $case('adminCancellationAlert', fn() => Emails::adminCancellationAlert($name, 'ana@example.com', 'Privatni čas – Marko Uzorak', '05.01.2027. 10:00'));
        $case('contact', fn() => Emails::contact($name, 'ana@example.com', 'Pitanje <x>', "Zdravo\nškola"));
        $case('dailyReport', fn() => Emails::dailyReport('2027-01-05', [
            ['name' => 'Marko Uzorak', 'total_hours' => 3, 'rows' => [
                ['start_time' => '10:00', 'num_of_hours' => 2, 'service_name' => '1 na 2', 'client_name' => $name, 'client_phone' => '+387 61 111 222'],
                ['start_time' => '14:00', 'num_of_hours' => 1, 'service_name' => '1 na 1', 'client_name' => 'Mak', 'client_phone' => null],
            ]],
        ], [
            ['label' => '4.–8. januar 2027.', 'start_date' => '2027-01-04', 'end_date' => '2027-01-08', 'capacity' => 50, 'participants' => [
                ['first_name' => 'Mia', 'last_name' => 'Šarić', 'date_of_birth' => '2016-03-04', 'ski_level' => 'početnik', 'phone_number' => '+387 61 222 333',
                 'is_vegetarian' => 1, 'allergies' => 'orasi', 'address' => 'Sarajevo', 'parent_name' => $name],
            ]],
            ['label' => 'Sedmica 2', 'start_date' => '2027-01-11', 'end_date' => '2027-01-15', 'capacity' => 50, 'participants' => []],
        ]));
        $case('dailyReport-empty', fn() => Emails::dailyReport('2027-01-06', []));
    } finally {
        MailerFactory::set(null);
        foreach ($saved as $k => $v) {
            if ($v === null) {
                unset($_ENV[$k]);
            } else {
                $_ENV[$k] = $v;
            }
        }
    }
    return $out;
}

if (PHP_SAPI === 'cli' && realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    $backend = $argv[1] ?? (__DIR__ . '/../../..');
    require rtrim($backend, '/') . '/vendor/autoload.php';
    echo json_encode(render_golden_emails(), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
}
