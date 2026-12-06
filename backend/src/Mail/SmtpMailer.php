<?php

declare(strict_types=1);

namespace UniSport\Mail;

use PHPMailer\PHPMailer\PHPMailer;
use Throwable;

/** SMTP via PHPMailer, for hosts where ports 587/465 are open. */
final class SmtpMailer implements Mailer
{
    public function __construct(
        private readonly string $host,
        private readonly int $port,
        private readonly string $username,
        private readonly string $password,
        private readonly string $encryption,
        private readonly string $fromEmail,
        private readonly string $fromName
    ) {
    }

    public function send(Message $message): bool
    {
        try {
            $mail = new PHPMailer(true);
            $mail->CharSet = 'UTF-8';
            $mail->isSMTP();
            $mail->Host = $this->host;
            $mail->Port = $this->port;
            $mail->SMTPAuth = true;
            $mail->Username = $this->username;
            $mail->Password = $this->password;
            $mail->SMTPSecure = $this->encryption === 'ssl' ? PHPMailer::ENCRYPTION_SMTPS : PHPMailer::ENCRYPTION_STARTTLS;
            $mail->Timeout = 15;
            $mail->setFrom($this->fromEmail, $this->fromName);
            $mail->addAddress($message->toEmail, $message->toName);
            if ($message->replyToEmail !== null) {
                $mail->addReplyTo($message->replyToEmail, $message->replyToName ?? '');
            }
            $mail->isHTML(true);
            $mail->Subject = $message->subject;
            $mail->Body = $message->html;
            $mail->AltBody = $message->text;
            return $mail->send();
        } catch (Throwable $e) {
            error_log('[unisport] SMTP send failed: ' . $e->getMessage());
            return false;
        }
    }
}
