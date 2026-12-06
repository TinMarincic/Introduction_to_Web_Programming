<?php

declare(strict_types=1);

namespace UniSport\Mail;

interface Mailer
{
    /** Returns true when the provider accepted the message. Never throws. */
    public function send(Message $message): bool;
}
