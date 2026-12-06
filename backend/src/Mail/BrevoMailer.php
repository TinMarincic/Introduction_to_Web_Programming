<?php

declare(strict_types=1);

namespace UniSport\Mail;

use Throwable;

/**
 * Brevo transactional email API (HTTPS), used where outbound SMTP is blocked
 * (Render free tier). https://developers.brevo.com/reference/sendtransacemail
 */
final class BrevoMailer implements Mailer
{
    private const ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

    public function __construct(
        private readonly string $apiKey,
        private readonly string $fromEmail,
        private readonly string $fromName
    ) {
    }

    public function send(Message $message): bool
    {
        $payload = [
            'sender' => ['email' => $this->fromEmail, 'name' => $this->fromName],
            'to' => [['email' => $message->toEmail, 'name' => $message->toName !== '' ? $message->toName : $message->toEmail]],
            'subject' => $message->subject,
            'htmlContent' => $message->html,
            'textContent' => $message->text,
        ];
        if ($message->replyToEmail !== null) {
            $payload['replyTo'] = ['email' => $message->replyToEmail, 'name' => $message->replyToName ?? $message->replyToEmail];
        }

        try {
            $ch = curl_init(self::ENDPOINT);
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_TIMEOUT => 15,
                CURLOPT_HTTPHEADER => [
                    'accept: application/json',
                    'content-type: application/json',
                    'api-key: ' . $this->apiKey,
                ],
                CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ]);
            $body = curl_exec($ch);
            $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $error = curl_error($ch);
            if ($status >= 200 && $status < 300) {
                return true;
            }
            error_log(sprintf('[unisport] Brevo send failed (HTTP %d): %s %s', $status, $error, is_string($body) ? substr($body, 0, 300) : ''));
            return false;
        } catch (Throwable $e) {
            error_log('[unisport] Brevo send exception: ' . $e->getMessage());
            return false;
        }
    }
}
