<?php

declare(strict_types=1);

namespace UniSport\Mail;

use RuntimeException;
use UniSport\Config;

final class MailerFactory
{
    private static ?Mailer $instance = null;

    public static function get(): Mailer
    {
        if (self::$instance !== null) {
            return self::$instance;
        }
        $driver = Config::get('MAIL_DRIVER', Config::isProduction() ? 'brevo' : 'log');
        $fromEmail = Config::get('MAIL_FROM_ADDRESS', 'no-reply@skiunisport.com');
        $fromName = Config::get('MAIL_FROM_NAME', 'Unisport Škola Skijanja');

        self::$instance = match ($driver) {
            'brevo' => new BrevoMailer(Config::required('BREVO_API_KEY'), $fromEmail, $fromName),
            'smtp' => new SmtpMailer(
                Config::required('SMTP_HOST'),
                Config::int('SMTP_PORT', 587),
                Config::required('SMTP_USERNAME'),
                Config::required('SMTP_PASSWORD'),
                Config::get('SMTP_ENCRYPTION', 'tls'),
                $fromEmail,
                $fromName
            ),
            'log' => new LogMailer(
                Config::get('MAIL_LOG_PATH', sys_get_temp_dir() . '/unisport-mail.log'),
                Config::isProduction() ? 0 : max(0, min(10000, Config::int('MAIL_LOG_DELAY_MS', 0)))
            ),
            'null' => new NullMailer(),
            default => throw new RuntimeException('Unknown MAIL_DRIVER ' . $driver),
        };
        return self::$instance;
    }

    public static function adminAddress(): string
    {
        return Config::get('MAIL_ADMIN_ADDRESS', Config::get('MAIL_FROM_ADDRESS', 'unisportskolaskijanja@gmail.com'));
    }

    /**
     * Reply-To for automatic emails: MAIL_REPLY_TO, else the admin inbox.
     * Null when it would just repeat the sender address.
     */
    public static function replyToAddress(): ?string
    {
        $replyTo = Config::get('MAIL_REPLY_TO', self::adminAddress());
        $from = Config::get('MAIL_FROM_ADDRESS', 'no-reply@skiunisport.com');
        if ($replyTo === '' || filter_var($replyTo, FILTER_VALIDATE_EMAIL) === false || strcasecmp($replyTo, $from) === 0) {
            return null;
        }
        return $replyTo;
    }

    public static function set(?Mailer $mailer): void
    {
        self::$instance = $mailer;
    }
}
