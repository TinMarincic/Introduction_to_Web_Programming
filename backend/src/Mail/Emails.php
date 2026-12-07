<?php

declare(strict_types=1);

namespace UniSport\Mail;

use DateTimeImmutable;
use UniSport\Config;
use UniSport\Http\Deferred;
use UniSport\I18n\Locale;
use UniSport\I18n\Translator;

/**
 * Every email the system sends. All interpolated values are escaped for the
 * HTML part; subjects have line breaks removed.
 *
 * Emails to customers have a $locale (UniSport\I18n\Locale, users.locale):
 * - 'bs' (every account by default): the email exactly as it was before the
 *   site had English pages, Bosnian with an English summary. The code of
 *   these branches is unchanged and tests/php/EmailsGoldenTest.php checks
 *   them byte for byte against tests/fixtures/emails-golden.json.
 * - 'en': English only, one template per email written with its Bosnian
 *   texts through tx()/p() (English in src/I18n/en.php, checked by
 *   tests/php/I18nTest.php), links to the English pages (/en/#…), dates as
 *   the site shows them ("Mon 7 Dec 2026"), service names as on the English
 *   pages (Translator::content).
 * Emails to instructors and the school inbox, and the daily report, are
 * Bosnian only.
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

    public static function verification(string $email, string $name, string $token, string $locale = Locale::BS): bool
    {
        if ($locale === Locale::EN) {
            $l = Locale::EN;
            [$html, $text] = self::english([
                self::greeting($l, $name),
                self::p($l, 'Molimo vas da kliknete na link kako biste potvrdili svoju email adresu:'),
                self::url(self::link($l, '#verify_email/token=' . rawurlencode($token))),
                self::p($l, 'Link vrijedi 48 sati.'),
            ]);
            return self::send($email, $name, self::tx($l, 'Potvrdite vašu email adresu'), $html, $text);
        }
        // Bosnian (as before English emails; tests/php/EmailsGoldenTest.php).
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
    public static function passwordReset(string $email, string $name, string $token, string $locale = Locale::BS): bool
    {
        if ($locale === Locale::EN) {
            $l = Locale::EN;
            [$html, $text] = self::english([
                self::greeting($l, $name),
                self::p($l, 'Kliknite na link da postavite novu lozinku:'),
                self::url(self::link($l, '#reset_password/token=' . rawurlencode($token) . '&email=' . rawurlencode($email))),
                self::p($l, 'Link ističe za 1 sat i može se iskoristiti samo jednom. Ako niste tražili promjenu lozinke, zanemarite ovaj email.'),
            ]);
            return self::send($email, $name, self::tx($l, 'Resetovanje lozinke - Unisport'), $html, $text);
        }
        // Bosnian (as before English emails; tests/php/EmailsGoldenTest.php).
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
    public static function existingAccount(string $email, string $name, string $locale = Locale::BS): bool
    {
        if ($locale === Locale::EN) {
            $l = Locale::EN;
            [$html, $text] = self::english([
                self::greeting($l, $name),
                self::p($l, 'Neko je pokušao napraviti novi račun s ovom email adresom, ali vi već imate račun kod nas.'),
                self::p($l, 'Prijavite se postojećom lozinkom. Ako ste je zaboravili, postavite novu ovdje:'),
                self::url(self::link($l, '#forgot_password')),
                self::p($l, 'Ako to niste bili vi, zanemarite ovaj email.'),
            ]);
            return self::send($email, $name, self::tx($l, 'Već imate račun'), $html, $text);
        }
        // Bosnian (as before English emails; tests/php/EmailsGoldenTest.php).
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
    public static function userClosureCancellation(string $email, string $name, string $date, string $time, string $instructorName, string $locale = Locale::BS): bool
    {
        if ($locale === Locale::EN) {
            $l = Locale::EN;
            $params = ['date' => self::dateIn($l, $date), 'when' => self::dateTimeIn($l, $date, $time), 'instructor' => $instructorName];
            [$html, $text] = self::english([
                self::greeting($l, $name),
                $instructorName !== ''
                    ? self::p($l, 'Nažalost, škola skijanja ne radi na dan {date}, pa je vaša rezervacija za termin {when} (instruktor: {instructor}) otkazana.', $params, ['date', 'when'])
                    : self::p($l, 'Nažalost, škola skijanja ne radi na dan {date}, pa je vaša rezervacija za termin {when} otkazana.', $params, ['date', 'when']),
                self::p($l, 'Izvinjavamo se zbog neugodnosti. Novi termin možete rezervisati ovdje:'),
                self::url(self::link($l, '#booking')),
            ]);
            return self::send($email, $name, self::tx($l, 'Škola ne radi – rezervacija otkazana'), $html, $text);
        }
        // Bosnian (as before English emails; tests/php/EmailsGoldenTest.php).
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
        ?int $pricePerHour,
        string $locale = Locale::BS
    ): bool {
        $end = sprintf('%02d:00', (int) substr($start, 0, 2) + $hours);
        $range = "{$start}–{$end}";
        $price = $pricePerHour === null ? null : ($pricePerHour * $hours) . " KM ({$pricePerHour} KM × {$hours} h)";
        if ($locale === Locale::EN) {
            $l = Locale::EN;
            [$html, $text] = self::english([
                self::greeting($l, $name),
                self::p($l, 'Vaša rezervacija je potvrđena:'),
                self::table([
                    self::tx($l, 'Datum') => self::dateIn($l, $date),
                    self::tx($l, 'Vrijeme') => $range,
                    self::tx($l, 'Instruktor') => $instructorName,
                    self::tx($l, 'Usluga') => Translator::content($l, $serviceName),
                ] + ($price === null ? [] : [self::tx($l, 'Cijena') => $price])),
                self::p($l, 'Ako ne možete doći, otkažite rezervaciju na stranici (Moje rezervacije).'),
            ]);
            return self::send($email, $name, self::tx($l, 'Rezervacija potvrđena') . ' – ' . self::dateIn($l, $date) . ' ' . $range, $html, $text);
        }
        // Bosnian (as before English emails; tests/php/EmailsGoldenTest.php).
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
    public static function userSkiSchoolConfirmation(string $email, string $name, array $d, string $locale = Locale::BS): bool
    {
        if ($locale === Locale::EN) {
            $l = Locale::EN;
            [$html, $text] = self::english([
                self::greeting($l, $name),
                self::p($l, 'Prijava za ski školu je zaprimljena:'),
                self::table([
                    self::tx($l, 'Polaznik') => $d['child'],
                    // The week's dates, as the English pages show a week (the admin's label is Bosnian).
                    self::tx($l, 'Sedmica') => self::weekIn($l, $d['start'], $d['end']),
                    self::tx($l, 'Nivo') => self::levelIn($l, $d['level']),
                ] + ($d['price'] === null ? [] : [self::tx($l, 'Cijena') => $d['price'] . ' KM'])),
            ]);
            return self::send($email, $name, self::tx($l, 'Prijava za ski školu') . ' – ' . $d['child'], $html, $text);
        }
        // Bosnian (as before English emails; tests/php/EmailsGoldenTest.php).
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

    /**
     * The admin cancelled one of the customer's bookings.
     *
     * @param array<string, mixed> $booking from BookingDao::findDetailed (see bookingWhen)
     */
    public static function userCancellation(string $email, string $name, array $booking, string $locale = Locale::BS): bool
    {
        if ($locale === Locale::EN) {
            $l = Locale::EN;
            [$html, $text] = self::english([
                self::greeting($l, $name),
                self::p($l, 'Izvinjavamo se, ali vaša rezervacija za termin {when} je otkazana.', ['when' => self::bookingWhen($l, $booking)], ['when']),
                self::p($l, 'Ukoliko želite, možete napraviti novu rezervaciju putem naše stranice.'),
            ]);
            return self::send($email, $name, self::tx($l, 'Vaša rezervacija je otkazana'), $html, $text);
        }
        // Bosnian (as before English emails; tests/php/EmailsGoldenTest.php).
        $when = self::bookingWhen(Locale::BS, $booking);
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

    /** To the school inbox (Bosnian). $lang: the language of the page the message was sent from. */
    public static function contact(string $fromName, string $fromEmail, string $subject, string $message, ?string $lang = null): bool
    {
        $note = $lang === Locale::EN ? 'Poslano s engleske verzije stranice.' : null;
        $html = '<p><strong>Poruka od ' . self::e($fromName) . ' (' . self::e($fromEmail) . ')</strong></p>'
            . ($note !== null ? '<p><em>' . $note . '</em></p>' : '')
            . '<p>' . nl2br(self::e($message)) . '</p>';
        $text = "Poruka od {$fromName} ({$fromEmail})\n" . ($note !== null ? "{$note}\n" : '') . "\n{$message}\n";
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

    /* ---------- customer emails in English ---------- */

    /**
     * When a booking is, in $lang: "Ski škola, <week label>" / "Ski school, 4–8 January 2027", or
     * "07.12.2026. 10:00" / "Mon 7 Dec 2026, 10:00". The Bosnian form is the one the emails always had.
     *
     * @param array<string, mixed> $booking session_type, date, start_time, week_label, week_start_date, week_end_date
     */
    public static function bookingWhen(string $lang, array $booking): string
    {
        if (($booking['session_type'] ?? null) === 'Ski_school') {
            if ($lang !== Locale::EN) {
                return 'Ski škola, ' . (string) ($booking['week_label'] ?? '');
            }
            $week = (string) ($booking['week_label'] ?? '');
            if (!empty($booking['week_start_date']) && !empty($booking['week_end_date'])) {
                $week = self::weekIn($lang, (string) $booking['week_start_date'], (string) $booking['week_end_date']);
            }
            return self::tx($lang, 'Ski škola, {week}', ['week' => $week]);
        }
        return self::dateTimeIn($lang, (string) ($booking['date'] ?? ''), substr((string) ($booking['start_time'] ?? ''), 0, 5));
    }

    /**
     * HTML and text of an English email from its blocks ([HTML, text] each), with the English signature.
     * Plain text: a blank line between paragraphs; what a line ending in ":" introduces (a link, the
     * booking's details) follows on the next line.
     *
     * @param list<array{0:string, 1:string}> $blocks
     * @return array{0:string, 1:string}
     */
    private static function english(array $blocks): array
    {
        $html = implode('', array_column($blocks, 0));
        $text = '';
        foreach (array_column($blocks, 1) as $i => $block) {
            $text .= ($i === 0 ? '' : (str_ends_with($text, ':') ? "\n" : "\n\n")) . $block;
        }
        return [$html . '<br><p><strong>' . self::SIGNATURE_EN . '</strong></p>', $text . "\n\n" . self::SIGNATURE_EN];
    }

    /** @param array<string, string|int> $params */
    private static function tx(string $lang, string $bosnian, array $params = []): string
    {
        return Translator::t($lang, $bosnian, $params);
    }

    /**
     * A paragraph as [HTML, text]. The HTML part escapes the text and the
     * values; the values named in $strong are bold.
     *
     * @param array<string, string|int> $params
     * @param list<string> $strong
     * @return array{0:string, 1:string}
     */
    private static function p(string $lang, string $bosnian, array $params = [], array $strong = []): array
    {
        $template = Translator::text($lang, $bosnian);
        $html = [];
        foreach ($params as $key => $value) {
            $html[$key] = in_array($key, $strong, true) ? '<strong>' . self::e((string) $value) . '</strong>' : self::e((string) $value);
        }
        return ['<p>' . Translator::fill(self::e($template), $html) . '</p>', Translator::fill($template, $params)];
    }

    /** @return array{0:string, 1:string} */
    private static function greeting(string $lang, string $name): array
    {
        return self::p($lang, 'Poštovani/Poštovana {name},', ['name' => $name], ['name']);
    }

    /** @return array{0:string, 1:string} */
    private static function url(string $link): array
    {
        $l = self::e($link);
        return ["<p><a href=\"{$l}\">{$l}</a></p>", $link];
    }

    /**
     * @param array<string, string> $rows label => value
     * @return array{0:string, 1:string}
     */
    private static function table(array $rows): array
    {
        return [self::rows($rows), rtrim(self::textRows($rows), "\n")];
    }

    /** A page of the site in $lang: FRONTEND_URL/#… (Bosnian) or FRONTEND_URL/en/#… (English). */
    private static function link(string $lang, string $fragment): string
    {
        return Config::frontendUrl() . ($lang === Locale::EN ? '/en/' : '/') . $fragment;
    }

    /** "07.12.2026." in Bosnian, "Mon 7 Dec 2026" in English (as the site shows dates). */
    public static function dateIn(string $lang, ?string $date): string
    {
        if ($lang !== Locale::EN) {
            return self::niceDate($date);
        }
        $d = self::parseDate($date);
        return $d === null ? (string) $date : $d->format('D j M Y');
    }

    /** "07.12.2026. 10:00" / "Mon 7 Dec 2026, 10:00" (24-hour time). */
    private static function dateTimeIn(string $lang, string $date, string $time): string
    {
        return self::dateIn($lang, $date) . ($lang === Locale::EN ? ', ' : ' ') . $time;
    }

    /** A ski-school week: "04.01.2027. – 08.01.2027." / "4–8 January 2027" (Utils.formatWeek on the English pages). */
    public static function weekIn(string $lang, ?string $start, ?string $end): string
    {
        $a = self::parseDate($start);
        $b = self::parseDate($end);
        if ($lang !== Locale::EN || $a === null || $b === null) {
            return self::dateIn($lang, $start) . ' – ' . self::dateIn($lang, $end);
        }
        if ($a->format('Y-m') === $b->format('Y-m')) {
            return $a->format('j') . '–' . $b->format('j F Y');
        }
        return $a->format($a->format('Y') === $b->format('Y') ? 'j F' : 'j F Y') . ' – ' . $b->format('j F Y');
    }

    /** Ski level (početnik / napredni) in $lang. */
    private static function levelIn(string $lang, string $level): string
    {
        return match ($level) {
            'početnik' => self::tx($lang, 'početnik'),
            'napredni' => self::tx($lang, 'napredni'),
            default => $level,
        };
    }

    private static function parseDate(?string $date): ?DateTimeImmutable
    {
        if ($date === null || !preg_match('/^\d{4}-\d{2}-\d{2}\z/', $date)) {
            return null;
        }
        $d = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        return $d === false ? null : $d;
    }
}
