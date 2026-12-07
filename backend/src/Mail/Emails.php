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
 * Emails to customers are written in their language ($locale, see
 * UniSport\I18n\Locale): one template per email, its texts in Bosnian through
 * tx()/p() (English in src/I18n/en.php). An English email is English only,
 * with links to the English pages (/en/#…) and dates like "Mon 7 Dec 2026".
 * A Bosnian email is Bosnian with the same text in English below a line, as
 * before. Emails to instructors and the school inbox, and the daily report,
 * are Bosnian only.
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
        [$html, $text] = self::compose($locale, static fn(string $l): array => [
            self::greeting($l, $name),
            self::p($l, 'Molimo vas da kliknete na link kako biste potvrdili svoju email adresu:'),
            self::url(self::link($l, '#verify_email/token=' . rawurlencode($token))),
            self::p($l, 'Link vrijedi 48 sati.'),
        ]);
        return self::send($email, $name, self::subject($locale, 'Potvrdite vašu email adresu'), $html, $text);
    }

    /**
     * The link carries the account's address too (…&email=…), so the reset page can tell
     * password managers which account the new password is for. It is in the fragment, so it
     * never reaches a server. rawurlencode gives %2B for "+" (the frontend reads a bare "+"
     * as a space) and %40 for "@".
     */
    public static function passwordReset(string $email, string $name, string $token, string $locale = Locale::BS): bool
    {
        $fragment = '#reset_password/token=' . rawurlencode($token) . '&email=' . rawurlencode($email);
        [$html, $text] = self::compose($locale, static fn(string $l): array => [
            self::greeting($l, $name),
            self::p($l, 'Kliknite na link da postavite novu lozinku:'),
            self::url(self::link($l, $fragment)),
            self::p($l, 'Link ističe za 1 sat i može se iskoristiti samo jednom. Ako niste tražili promjenu lozinke, zanemarite ovaj email.'),
        ]);
        return self::send($email, $name, self::subject($locale, 'Resetovanje lozinke - Unisport'), $html, $text);
    }

    /**
     * Someone tried to register with an address that already has an account.
     * The API answers exactly as for a new registration (no enumeration); the
     * owner of the address learns about it here.
     */
    public static function existingAccount(string $email, string $name, string $locale = Locale::BS): bool
    {
        [$html, $text] = self::compose($locale, static fn(string $l): array => [
            self::greeting($l, $name),
            self::p($l, 'Neko je pokušao napraviti novi račun s ovom email adresom, ali vi već imate račun kod nas.'),
            self::p($l, 'Prijavite se postojećom lozinkom. Ako ste je zaboravili, postavite novu ovdje:'),
            self::url(self::link($l, '#forgot_password')),
            self::p($l, 'Ako to niste bili vi, zanemarite ovaj email.'),
        ]);
        return self::send($email, $name, self::subject($locale, 'Već imate račun'), $html, $text);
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
        [$html, $text] = self::compose($locale, static function (string $l) use ($name, $date, $time, $instructorName): array {
            $params = ['date' => self::dateIn($l, $date), 'when' => self::dateTimeIn($l, $date, $time), 'instructor' => $instructorName];
            return [
                self::greeting($l, $name),
                $instructorName !== ''
                    ? self::p($l, 'Nažalost, škola skijanja ne radi na dan {date}, pa je vaša rezervacija za termin {when} (instruktor: {instructor}) otkazana.', $params, ['date', 'when'])
                    : self::p($l, 'Nažalost, škola skijanja ne radi na dan {date}, pa je vaša rezervacija za termin {when} otkazana.', $params, ['date', 'when']),
                self::p($l, 'Izvinjavamo se zbog neugodnosti. Novi termin možete rezervisati ovdje:'),
                self::url(self::link($l, '#booking')),
            ];
        });
        return self::send($email, $name, self::subject($locale, 'Škola ne radi – rezervacija otkazana'), $html, $text);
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
        [$html, $text] = self::compose($locale, static fn(string $l): array => [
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
        $subject = self::subject($locale, 'Rezervacija potvrđena') . ' – ' . self::dateIn($locale, $date) . ' ' . $range;
        return self::send($email, $name, $subject, $html, $text);
    }

    /**
     * Confirmation of a ski-school sign-up to the parent.
     *
     * @param array{child:string, week:string, start:string, end:string, level:string, price:?int} $d
     */
    public static function userSkiSchoolConfirmation(string $email, string $name, array $d, string $locale = Locale::BS): bool
    {
        [$html, $text] = self::compose($locale, static fn(string $l): array => [
            self::greeting($l, $name),
            self::p($l, 'Prijava za ski školu je zaprimljena:'),
            self::table([
                self::tx($l, 'Polaznik') => $d['child'],
                // Bosnian: the week's label as the admin wrote it, with its dates; English: the dates, as the English pages show a week.
                self::tx($l, 'Sedmica') => $l === Locale::EN
                    ? self::weekIn($l, $d['start'], $d['end'])
                    : $d['week'] . ' (' . self::weekIn($l, $d['start'], $d['end']) . ')',
                self::tx($l, 'Nivo') => self::levelIn($l, $d['level']),
            ] + ($d['price'] === null ? [] : [self::tx($l, 'Cijena') => $d['price'] . ' KM'])),
        ]);
        return self::send($email, $name, self::subject($locale, 'Prijava za ski školu') . ' – ' . $d['child'], $html, $text);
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
        [$html, $text] = self::compose($locale, static fn(string $l): array => [
            self::greeting($l, $name),
            self::p($l, 'Izvinjavamo se, ali vaša rezervacija za termin {when} je otkazana.', ['when' => self::bookingWhen($l, $booking)], ['when']),
            self::p($l, 'Ukoliko želite, možete napraviti novu rezervaciju putem naše stranice.'),
        ]);
        return self::send($email, $name, self::subject($locale, 'Vaša rezervacija je otkazana'), $html, $text);
    }

    /**
     * When a booking is, in $lang: "Ski škola, <week label>" / "Ski school, 4–8 January 2027", or
     * "07.12.2026. 10:00" / "Mon 7 Dec 2026, 10:00".
     *
     * @param array<string, mixed> $booking session_type, date, start_time, week_label, week_start_date, week_end_date
     */
    public static function bookingWhen(string $lang, array $booking): string
    {
        if (($booking['session_type'] ?? null) === 'Ski_school') {
            $week = (string) ($booking['week_label'] ?? '');
            if ($lang === Locale::EN && !empty($booking['week_start_date']) && !empty($booking['week_end_date'])) {
                $week = self::weekIn($lang, (string) $booking['week_start_date'], (string) $booking['week_end_date']);
            }
            return self::tx($lang, 'Ski škola, {week}', ['week' => $week]);
        }
        return self::dateTimeIn($lang, (string) ($booking['date'] ?? ''), substr((string) ($booking['start_time'] ?? ''), 0, 5));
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

    /* ---------- customer emails in their language ---------- */

    /**
     * The HTML and text of a customer email: the body in $locale and the
     * signature. A Bosnian email has the English body below a line, as the
     * emails had before the site had English pages (accounts from before then
     * are all Bosnian); an English email is English only.
     *
     * @param callable(string): list<array{0:string, 1:string}> $body the blocks ([HTML, text]) in one language
     * @return array{0:string, 1:string}
     */
    private static function compose(string $locale, callable $body): array
    {
        $langs = $locale === Locale::EN ? [Locale::EN] : [Locale::BS, Locale::EN];
        $html = [];
        $text = [];
        foreach ($langs as $l) {
            $blocks = $body($l);
            $html[] = implode('', array_column($blocks, 0));
            // Plain text: a blank line between paragraphs; what a line ending in ":" introduces
            // (a link, the booking's details) follows on the next line.
            $plain = '';
            foreach (array_column($blocks, 1) as $i => $block) {
                $plain .= ($i === 0 ? '' : (str_ends_with($plain, ':') ? "\n" : "\n\n")) . $block;
            }
            $text[] = $plain;
        }
        if ($locale === Locale::EN) {
            return [$html[0] . '<br><p><strong>' . self::SIGNATURE_EN . '</strong></p>', $text[0] . "\n\n" . self::SIGNATURE_EN];
        }
        return [implode('<hr>', $html) . self::signatureHtml(), implode("\n\n", $text) . "\n\n" . self::SIGNATURE_BS];
    }

    /** "Bosnian / English" for a Bosnian email, the English text for an English one. */
    private static function subject(string $locale, string $bosnian): string
    {
        $english = Translator::text(Locale::EN, $bosnian);
        return $locale === Locale::EN ? $english : $bosnian . ' / ' . $english;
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
