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

    public static function passwordReset(string $email, string $name, string $token): bool
    {
        $link = Config::frontendUrl() . '/#reset_password/token=' . rawurlencode($token);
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
    public static function dailyReport(string $date, array $byInstructor): bool
    {
        $nice = self::niceDate($date);
        $html = '<p>Dnevni izvještaj privatnih časova za datum <strong>' . self::e($nice) . '</strong>.</p>';
        $text = "Dnevni izvještaj privatnih časova za {$nice}\n";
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
        $html .= self::signatureHtml(false);
        return self::sendNow(MailerFactory::adminAddress(), 'Unisport Admin', 'Dnevni izvještaj privatnih časova – ' . $nice, $html, $text . "\n" . self::SIGNATURE_BS);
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

    private static function signatureHtml(bool $bilingual = true): string
    {
        return '<br><p><strong>' . self::SIGNATURE_BS . '</strong>' . ($bilingual ? '<br>' . self::SIGNATURE_EN : '') . '</p>';
    }

    private static function e(string $value): string
    {
        return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
    }
}
