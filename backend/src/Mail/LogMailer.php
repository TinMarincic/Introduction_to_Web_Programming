<?php

declare(strict_types=1);

namespace UniSport\Mail;

/** Writes each message as one JSON line to a file (development and tests). */
final class LogMailer implements Mailer
{
    public function __construct(private readonly string $path)
    {
    }

    public function send(Message $message): bool
    {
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
