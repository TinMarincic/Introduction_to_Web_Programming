<?php

declare(strict_types=1);

namespace UniSport\Mail;

use UniSport\Config;
use UniSport\Http\Deferred;

/**
 * Every email the system sends. All interpolated values are escaped for the
 * HTML part; subjects have line breaks removed.
 *
 * Emails triggered by a request are queued with Deferred and sent after the
 * response (their methods return true once queued). Only the contact form
 * and the cron report send synchronously, because their callers report the
 * outcome. Sending never throws: failures are logged.
 */
final class Emails
{
    private const SIGNATURE_BS = 'Unisport Škola Skijanja';
    private const SIGNATURE_EN = 'Unisport Ski School';

    public static function verification(string $email, string $name, string $token): bool
    {
        $link = Config::frontendUrl() . '/#verify_email/token=' . rawurlencode($token);
        $n = self::e($name);
        $l = self::e($link);
        $html = "<p>Poštovani/Poštovana <strong>{$n}</strong>,</p>"
            . '<p>Molimo vas da kliknete na link kako biste potvrdili svoju email adresu:</p>'
            . "<p><a href=\"{$l}\">{$l}</a></p>"
            . '<p>Link vrijedi 48 sati.</p>'
            . '<hr>'
            . "<p>Dear <strong>{$n}</strong>,</p>"
            . '<p>Please click the link below to verify your email address (valid for 48 hours):</p>'
            . "<p><a href=\"{$l}\">{$l}</a></p>"
            . self::signatureHtml();
        $text = "Poštovani/Poštovana {$name},\n\nPotvrdite svoju email adresu (link vrijedi 48 sati):\n{$link}\n\n"
            . "Dear {$name},\n\nPlease verify your email address (valid for 48 hours):\n{$link}\n\n" . self::SIGNATURE_BS;
        return self::send($email, $name, 'Potvrdite vašu email adresu / Verify your email address', $html, $text);
    }

    /**
     * The link carries the account's address too (…&email=…), so the reset page can tell
     * password managers which account the new password is for. It is in the fragment, so it
     * never reaches a server. rawurlencode gives %2B for "+" (the frontend reads a bare "+"
     * as a space) and %40 for "@".
     */
    public static function passwordReset(string $email, string $name, string $token): bool
    {
        $link = Config::frontendUrl() . '/#reset_password/token=' . rawurlencode($token)
            . '&email=' . rawurlencode($email);
        $n = self::e($name);
        $l = self::e($link);
        $html = "<p>Poštovani/Poštovana <strong>{$n}</strong>,</p>"
            . '<p>Kliknite na link da postavite novu lozinku:</p>'
            . "<p><a href=\"{$l}\">{$l}</a></p>"
            . '<p>Link ističe za 1 sat i može se iskoristiti samo jednom. Ako niste tražili promjenu lozinke, zanemarite ovaj email.</p>'
            . self::signatureHtml();
        $text = "Poštovani/Poštovana {$name},\n\nNova lozinka (link ističe za 1 sat):\n{$link}\n\n"
            . "Ako niste tražili promjenu lozinke, zanemarite ovaj email.\n\n" . self::SIGNATURE_BS;
        return self::send($email, $name, 'Resetovanje lozinke - Unisport', $html, $text);
    }

    /**
     * Someone tried to register with an address that already has an account.
     * The API answers exactly as for a new registration (no enumeration); the
     * owner of the address learns about it here.
     */
    public static function existingAccount(string $email, string $name): bool
    {
        $forgot = Config::frontendUrl() . '/#forgot_password';
        $n = self::e($name);
        $l = self::e($forgot);
        $html = "<p>Poštovani/Poštovana <strong>{$n}</strong>,</p>"
            . '<p>Neko je pokušao napraviti novi račun s ovom email adresom, ali vi već imate račun kod nas.</p>'
            . "<p>Prijavite se postojećom lozinkom. Ako ste je zaboravili, postavite novu ovdje: <a href=\"{$l}\">{$l}</a></p>"
            . '<p>Ako to niste bili vi, zanemarite ovaj email.</p>'
            . '<hr>'
            . "<p>Dear <strong>{$n}</strong>,</p>"
            . '<p>Someone tried to register with this email address, but you already have an account. Sign in with your password or reset it: '
            . "<a href=\"{$l}\">{$l}</a></p>"
            . self::signatureHtml();
        $text = "Poštovani/Poštovana {$name},\n\nVeć imate račun s ovom email adresom. Prijavite se ili postavite novu lozinku:\n{$forgot}\n\n"
            . "Ako to niste bili vi, zanemarite ovaj email.\n\n" . self::SIGNATURE_BS;
        return self::send($email, $name, 'Već imate račun / You already have an account', $html, $text);
    }

    public static function instructorNewBooking(string $email, string $instructorName, string $clientName, string $date, string $time, int $hours): bool
    {
        $html = '<p>Poštovani <strong>' . self::e($instructorName) . '</strong>,</p><p>Imate novu rezervaciju!</p>'
            . self::rows(['Klijent' => $clientName, 'Datum' => self::niceDate($date), 'Početak' => $time, 'Broj sati' => (string) $hours])
            . self::signatureHtml();
        $text = "Poštovani {$instructorName},\n\nImate novu rezervaciju.\nKlijent: {$clientName}\nDatum: " . self::niceDate($date)
            . "\nPočetak: {$time}\nBroj sati: {$hours}\n\n" . self::SIGNATURE_BS;
        return self::send($email, $instructorName, 'Nova rezervacija – ' . $clientName, $html, $text);
    }

    public static function instructorCancellation(string $email, string $instructorName, string $clientName, string $date, string $time): bool
    {
        $html = '<p>Poštovani <strong>' . self::e($instructorName) . '</strong>,</p>'
            . '<p>Klijent <strong>' . self::e($clientName) . '</strong> je otkazao rezervaciju.</p>'
            . self::rows(['Datum' => self::niceDate($date), 'Vrijeme' => $time])
            . self::signatureHtml();
        $text = "Poštovani {$instructorName},\n\nKlijent {$clientName} je otkazao rezervaciju.\nDatum: " . self::niceDate($date)
            . "\nVrijeme: {$time}\n\n" . self::SIGNATURE_BS;
        return self::send($email, $instructorName, 'Otkazana rezervacija – ' . $clientName, $html, $text);
    }

    /** The admin closed the day(s) (range cancellation): not the client's doing. */
    public static function instructorClosure(string $email, string $instructorName, string $clientName, string $date, string $time): bool
    {
        $html = '<p>Poštovani <strong>' . self::e($instructorName) . '</strong>,</p>'
            . '<p>Škola skijanja ne radi na dan <strong>' . self::e(self::niceDate($date)) . '</strong> (dan je zatvoren), pa je vaš čas otkazan. '
            . 'Klijent je obaviješten.</p>'
            . self::rows(['Klijent' => $clientName, 'Datum' => self::niceDate($date), 'Vrijeme' => $time])
            . self::signatureHtml();
        $text = "Poštovani {$instructorName},

Škola skijanja ne radi na dan " . self::niceDate($date) . " (dan je zatvoren), pa je vaš čas otkazan. "
            . "Klijent je obaviješten.
Klijent: {$clientName}
Datum: " . self::niceDate($date) . "
Vrijeme: {$time}

" . self::SIGNATURE_BS;
        return self::send($email, $instructorName, 'Škola ne radi ' . self::niceDate($date) . ' – čas otkazan', $html, $text);
    }

    /** The admin closed the day(s): tell the client why, and that they can rebook. */
    public static function userClosureCancellation(string $email, string $name, string $date, string $time, string $instructorName): bool
    {
        $n = self::e($name);
        $d = self::e(self::niceDate($date));
        $w = self::e(self::niceDate($date) . ' ' . $time);
        $i = self::e($instructorName);
        $link = self::e(Config::frontendUrl() . '/#booking');
        $html = "<p>Poštovani/Poštovana <strong>{$n}</strong>,</p>"
            . "<p>Nažalost, škola skijanja ne radi na dan <strong>{$d}</strong>, pa je vaša rezervacija za termin <strong>{$w}</strong>"
            . ($instructorName !== '' ? " (instruktor: {$i})" : '') . ' otkazana.</p>'
            . "<p>Izvinjavamo se zbog neugodnosti. Novi termin možete rezervisati ovdje: <a href=\"{$link}\">{$link}</a></p>"
            . '<hr>'
            . "<p>Dear <strong>{$n}</strong>,</p>"
            . "<p>Unfortunately the ski school is closed on <strong>{$d}</strong>, so your booking for <strong>{$w}</strong>"
            . ($instructorName !== '' ? " (instructor: {$i})" : '') . ' has been cancelled.</p>'
            . "<p>We apologise for the inconvenience. You can book a new lesson here: <a href=\"{$link}\">{$link}</a></p>"
            . self::signatureHtml();
        $plainLink = Config::frontendUrl() . '/#booking';
        $who = $instructorName !== '' ? " (instruktor: {$instructorName})" : '';
        $whoEn = $instructorName !== '' ? " (instructor: {$instructorName})" : '';
        $text = "Poštovani/Poštovana {$name},

Nažalost, škola skijanja ne radi na dan " . self::niceDate($date)
            . ", pa je vaša rezervacija za termin " . self::niceDate($date) . " {$time}{$who} otkazana.
"
            . "Novi termin: {$plainLink}

"
            . "Dear {$name},

Unfortunately the ski school is closed on " . self::niceDate($date) . ", so your booking for "
            . self::niceDate($date) . " {$time}{$whoEn} has been cancelled.
Book a new lesson: {$plainLink}

" . self::SIGNATURE_BS;
        return self::send($email, $name, 'Škola ne radi – rezervacija otkazana / School closed – booking cancelled', $html, $text);
    }

    /** Confirmation to the client for a new private lesson. $pricePerHour null = price on request. */
    public static function userBookingConfirmation(
        string $email,
        string $name,
        string $date,
        string $start,
        int $hours,
        string $instructorName,
        string $serviceName,
        ?int $pricePerHour
    ): bool {
        $end = sprintf('%02d:00', (int) substr($start, 0, 2) + $hours);
        $range = "{$start}–{$end}";
        $price = $pricePerHour === null ? null : ($pricePerHour * $hours) . " KM ({$pricePerHour} KM × {$hours} h)";
        $rowsBs = ['Datum' => self::niceDate($date), 'Vrijeme' => $range, 'Instruktor' => $instructorName, 'Usluga' => $serviceName]
            + ($price === null ? [] : ['Cijena' => $price]);
        $rowsEn = ['Date' => self::niceDate($date), 'Time' => $range, 'Instructor' => $instructorName, 'Service' => $serviceName]
            + ($price === null ? [] : ['Price' => $price]);
        $n = self::e($name);
        $html = "<p>Poštovani/Poštovana <strong>{$n}</strong>,</p><p>Vaša rezervacija je potvrđena:</p>" . self::rows($rowsBs)
            . '<p>Ako ne možete doći, otkažite rezervaciju na stranici (Moje rezervacije).</p>'
            . '<hr>'
            . "<p>Dear <strong>{$n}</strong>,</p><p>Your booking is confirmed:</p>" . self::rows($rowsEn)
            . '<p>If you cannot come, please cancel it on the website (My bookings).</p>'
            . self::signatureHtml();
        $text = "Poštovani/Poštovana {$name},

Vaša rezervacija je potvrđena:
" . self::textRows($rowsBs)
            . "
Dear {$name},

Your booking is confirmed:
" . self::textRows($rowsEn) . "
" . self::SIGNATURE_BS;
        return self::send($email, $name, 'Rezervacija potvrđena / Booking confirmed – ' . self::niceDate($date) . ' ' . $range, $html, $text);
    }

    /**
     * Confirmation of a ski-school sign-up to the parent.
     *
     * @param array{child:string, week:string, start:string, end:string, level:string, price:?int} $d
     */
    public static function userSkiSchoolConfirmation(string $email, string $name, array $d): bool
    {
        $dates = self::niceDate($d['start']) . ' – ' . self::niceDate($d['end']);
        $rowsBs = ['Polaznik' => $d['child'], 'Sedmica' => $d['week'] . ' (' . $dates . ')', 'Nivo' => $d['level']]
            + ($d['price'] === null ? [] : ['Cijena' => $d['price'] . ' KM']);
        $rowsEn = ['Participant' => $d['child'], 'Week' => $d['week'] . ' (' . $dates . ')', 'Level' => $d['level'] === 'napredni' ? 'advanced' : 'beginner']
            + ($d['price'] === null ? [] : ['Price' => $d['price'] . ' KM']);
        $n = self::e($name);
        $html = "<p>Poštovani/Poštovana <strong>{$n}</strong>,</p><p>Prijava za ski školu je zaprimljena:</p>" . self::rows($rowsBs)
            . '<hr>'
            . "<p>Dear <strong>{$n}</strong>,</p><p>We have received the ski-school sign-up:</p>" . self::rows($rowsEn)
            . self::signatureHtml();
        $text = "Poštovani/Poštovana {$name},

Prijava za ski školu je zaprimljena:
" . self::textRows($rowsBs)
            . "
Dear {$name},

We have received the ski-school sign-up:
" . self::textRows($rowsEn) . "
" . self::SIGNATURE_BS;
        return self::send($email, $name, 'Prijava za ski školu / Ski-school sign-up – ' . $d['child'], $html, $text);
    }

    /**
     * New ski-school sign-up, to the school inbox.
     *
     * @param array<string, string> $rows
     */
    public static function adminSkiSchoolSignup(string $childName, string $week, array $rows): bool
    {
        $html = '<p><strong>Nova prijava za ski školu</strong></p>' . self::rows($rows);
        $text = "Nova prijava za ski školu
" . self::textRows($rows);
        return self::send(MailerFactory::adminAddress(), 'Unisport Admin', 'Nova prijava za ski školu – ' . $childName . ', ' . $week, $html, $text);
    }

    public static function adminCancellationAlert(string $clientName, string $clientEmail, string $what, string $when): bool
    {
        $html = '<p><strong>Obavijest:</strong> Korisnik je otkazao rezervaciju.</p>'
            . self::rows(['Korisnik' => $clientName . ' (' . $clientEmail . ')', 'Rezervacija' => $what, 'Termin' => $when]);
        $text = "Korisnik je otkazao rezervaciju.\nKorisnik: {$clientName} ({$clientEmail})\nRezervacija: {$what}\nTermin: {$when}\n";
        return self::send(MailerFactory::adminAddress(), 'Unisport Admin', 'Korisnik je otkazao rezervaciju', $html, $text);
    }

    public static function userCancellation(string $email, string $name, string $when): bool
    {
        $n = self::e($name);
        $w = self::e($when);
        $html = "<p>Poštovani/Poštovana <strong>{$n}</strong>,</p>"
            . "<p>Izvinjavamo se, ali vaša rezervacija za termin <strong>{$w}</strong> je otkazana.</p>"
            . '<p>Ukoliko želite, možete napraviti novu rezervaciju putem naše stranice.</p>'
            . '<hr>'
            . "<p>Dear <strong>{$n}</strong>,</p>"
            . "<p>We are sorry, but your booking for <strong>{$w}</strong> has been cancelled. You may book a new session at any time.</p>"
            . self::signatureHtml();
        $text = "Poštovani/Poštovana {$name},\n\nVaša rezervacija za termin {$when} je otkazana.\n\n"
            . "Dear {$name},\n\nYour booking for {$when} has been cancelled.\n\n" . self::SIGNATURE_BS;
        return self::send($email, $name, 'Vaša rezervacija je otkazana / Your booking was cancelled', $html, $text);
    }

    public static function contact(string $fromName, string $fromEmail, string $subject, string $message): bool
    {
        $html = '<p><strong>Poruka od ' . self::e($fromName) . ' (' . self::e($fromEmail) . ')</strong></p>'
            . '<p>' . nl2br(self::e($message)) . '</p>';
        $text = "Poruka od {$fromName} ({$fromEmail})\n\n{$message}\n";
        return self::sendNow(
            MailerFactory::adminAddress(),
            'Unisport Admin',
            'Kontakt forma: ' . $subject,
            $html,
            $text,
            $fromEmail,
            $fromName
        );
    }

    /**
     * @param array<int, array{name:string, total_hours:int, rows:list<array<string, mixed>>}> $byInstructor
     */
    public static function dailyReport(string $date, array $byInstructor, array $weeks = []): bool
    {
        $nice = self::niceDate($date);
        $html = '<p>Dnevni izvještaj privatnih časova za datum <strong>' . self::e($nice) . '</strong>.</p>';
        $text = "Dnevni izvještaj privatnih časova za {$nice}\n";
        if ($byInstructor === []) {
            $html .= '<p>Danas nema privatnih časova.</p>';
            $text .= "\nDanas nema privatnih časova.\n";
        }
        foreach ($byInstructor as $inst) {
            $html .= '<hr><h3>' . self::e($inst['name']) . ' (ukupno: ' . (int) $inst['total_hours'] . ' h)</h3><ul>';
            $text .= "\n{$inst['name']} (ukupno: {$inst['total_hours']} h)\n";
            foreach ($inst['rows'] as $r) {
                $line = sprintf(
                    '%s – %d h – %s',
                    (string) $r['start_time'],
                    (int) $r['num_of_hours'],
                    (string) ($r['service_name'] ?? '')
                );
                $client = (string) ($r['client_name'] ?? '') . ' (' . (string) ($r['client_phone'] ?? '-') . ')';
                $html .= '<li><strong>' . self::e($line) . '</strong><br>Klijent: ' . self::e($client) . '</li>';
                $text .= "- {$line}\n  Klijent: {$client}\n";
            }
            $html .= '</ul>';
        }
        if ($weeks !== []) {
            [$weeksHtml, $weeksText] = self::reportWeeks($date, $weeks);
            $html .= $weeksHtml;
            $text .= $weeksText;
        }
        $html .= self::signatureHtml(false);
        return self::sendNow(MailerFactory::adminAddress(), 'Unisport Admin', 'Dnevni izvještaj privatnih časova – ' . $nice, $html, $text . "\n" . self::SIGNATURE_BS);
    }

    /**
     * Ski-school section of the daily report: each running or upcoming week
     * with its participants (age, level, phone, food, allergies).
     *
     * @param list<array<string, mixed>> $weeks with 'participants'
     * @return array{0:string, 1:string}
     */
    private static function reportWeeks(string $date, array $weeks): array
    {
        $html = '<hr><h2>Ski škola</h2>';
        $text = "\n=== Ski škola ===\n";
        foreach ($weeks as $w) {
            $state = (string) $w['start_date'] <= $date ? 'u toku' : 'počinje ' . self::niceDate((string) $w['start_date']);
            $people = $w['participants'];
            $head = sprintf('%s (%s – %s), %s: %d/%d polaznika', (string) $w['label'], self::niceDate((string) $w['start_date']),
                self::niceDate((string) $w['end_date']), $state, count($people), (int) $w['capacity']);
            $html .= '<h3>' . self::e($head) . '</h3>';
            $text .= "\n{$head}\n";
            if ($people === []) {
                $html .= '<p>Nema prijava.</p>';
                $text .= "- nema prijava\n";
                continue;
            }
            $html .= '<ul>';
            foreach ($people as $p) {
                $name = trim((string) $p['first_name'] . ' ' . (string) $p['last_name']);
                $age = self::ageOn((string) ($p['date_of_birth'] ?? ''), $date);
                $line = $name . ($age !== null ? ", {$age} god." : '') . ' – ' . (string) ($p['ski_level'] ?? '-');
                $details = 'Tel: ' . (string) ($p['phone_number'] ?? '-')
                    . ' · Vegetarijanac: ' . ((int) ($p['is_vegetarian'] ?? 0) === 1 ? 'da' : 'ne')
                    . ' · Alergije / napomene: ' . ((string) ($p['allergies'] ?? '') !== '' ? (string) $p['allergies'] : '-')
                    . ((string) ($p['address'] ?? '') !== '' ? ' · Adresa: ' . (string) $p['address'] : '')
                    . ' · Prijavio/la: ' . (string) ($p['parent_name'] ?? '-');
                $html .= '<li><strong>' . self::e($line) . '</strong><br>' . self::e($details) . '</li>';
                $text .= "- {$line}\n  {$details}\n";
            }
            $html .= '</ul>';
        }
        return [$html, $text];
    }

    private static function ageOn(string $dob, string $date): ?int
    {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}\z/', $dob)) {
            return null;
        }
        $years = (int) substr($date, 0, 4) - (int) substr($dob, 0, 4);
        if (substr($date, 5) < substr($dob, 5)) {
            $years--;
        }
        return $years >= 0 ? $years : null;
    }

    public static function niceDate(?string $date): string
    {
        if ($date === null || !preg_match('/^(\d{4})-(\d{2})-(\d{2})\z/', $date, $m)) {
            return (string) $date;
        }
        return "{$m[3]}.{$m[2]}.{$m[1]}.";
    }

    /** Queues the email; it is sent after the HTTP response (see Deferred). */
    private static function send(string $to, string $toName, string $subject, string $html, string $text, ?string $replyTo = null, ?string $replyToName = null): bool
    {
        $message = self::message($to, $toName, $subject, $html, $text, $replyTo, $replyToName);
        Deferred::push('email: ' . $message->subject, static function () use ($message): void {
            if (!self::deliver($message)) {
                error_log('[unisport] email not sent: "' . $message->subject . '"');
            }
        });
        return true;
    }

    /** Sends immediately and reports whether the provider accepted it. */
    private static function sendNow(string $to, string $toName, string $subject, string $html, string $text, ?string $replyTo = null, ?string $replyToName = null): bool
    {
        return self::deliver(self::message($to, $toName, $subject, $html, $text, $replyTo, $replyToName));
    }

    private static function message(string $to, string $toName, string $subject, string $html, string $text, ?string $replyTo, ?string $replyToName): Message
    {
        $subject = trim((string) preg_replace('/[\r\n]+/', ' ', $subject));
        $wrapped = '<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#222;line-height:1.5">'
            . $html . '</body></html>';
        if ($replyTo === null) {
            // Replies to automatic emails go to the school's inbox, not to the no-reply sender.
            $replyTo = MailerFactory::replyToAddress();
            $replyToName = $replyTo === null ? null : 'Unisport';
        }
        return new Message($to, $toName, $subject, $wrapped, $text, $replyTo, $replyToName);
    }

    /** Never throws (a misconfigured mailer is logged, not propagated). */
    private static function deliver(Message $message): bool
    {
        try {
            return MailerFactory::get()->send($message);
        } catch (\Throwable $e) {
            error_log('[unisport] mailer unavailable: ' . get_class($e) . ': ' . $e->getMessage());
            return false;
        }
    }

    /** @param array<string, string> $rows */
    private static function rows(array $rows): string
    {
        $out = '';
        foreach ($rows as $label => $value) {
            $out .= '<p><strong>' . self::e($label) . ':</strong> ' . self::e($value) . '</p>';
        }
        return $out;
    }

    /** @param array<string, string> $rows */
    private static function textRows(array $rows): string
    {
        $out = '';
        foreach ($rows as $label => $value) {
            $out .= "{$label}: {$value}\n";
        }
        return $out;
    }

    private static function signatureHtml(bool $bilingual = true): string
    {
        return '<br><p><strong>' . self::SIGNATURE_BS . '</strong>' . ($bilingual ? '<br>' . self::SIGNATURE_EN : '') . '</p>';
    }

    private static function e(string $value): string
    {
        return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
    }
}
