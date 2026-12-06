<?php

declare(strict_types=1);

namespace UniSport\Mail;

/** Writes each message as one JSON line to a file (development and tests). */
final class LogMailer implements Mailer
{
    /** $delayMs simulates a slow provider in tests (never used in production). */
    public function __construct(private readonly string $path, private readonly int $delayMs = 0)
    {
    }

    public function send(Message $message): bool
    {
        if ($this->delayMs > 0) {
            usleep($this->delayMs * 1000);
        }
        $line = json_encode([
            'time' => date('c'),
            'to' => $message->toEmail,
            'to_name' => $message->toName,
            'subject' => $message->subject,
            'html' => $message->html,
            'text' => $message->text,
            'reply_to' => $message->replyToEmail,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        return file_put_contents($this->path, $line . PHP_EOL, FILE_APPEND | LOCK_EX) !== false;
    }
}
