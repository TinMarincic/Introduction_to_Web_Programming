<?php

declare(strict_types=1);

namespace UniSport\Mail;

final class NullMailer implements Mailer
{
    public function send(Message $message): bool
    {
        return true;
    }
}
