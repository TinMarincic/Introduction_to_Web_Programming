<?php

declare(strict_types=1);

namespace UniSport\Http;

use RuntimeException;

/**
 * An error that is safe to show to the client. Anything else becomes a
 * generic 500 response.
 */
final class ApiException extends RuntimeException
{
    /** @param array<string, string> $headers */
    public function __construct(
        public readonly int $status,
        string $message,
        public readonly ?string $errorCode = null,
        public readonly array $headers = []
    ) {
        parent::__construct($message, $status);
    }

    public static function badRequest(string $message, ?string $code = null): self
    {
        return new self(400, $message, $code);
    }

    public static function unauthorized(string $message = 'Morate biti prijavljeni.'): self
    {
        return new self(401, $message, 'unauthorized');
    }

    public static function forbidden(string $message = 'Nemate dozvolu za ovu akciju.'): self
    {
        return new self(403, $message, 'forbidden');
    }

    public static function notFound(string $message = 'Nije pronađeno.'): self
    {
        return new self(404, $message, 'not_found');
    }

    public static function conflict(string $message, ?string $code = null): self
    {
        return new self(409, $message, $code ?? 'conflict');
    }

    public static function tooManyRequests(int $retryAfter): self
    {
        return new self(
            429,
            'Previše pokušaja. Pokušajte ponovo kasnije.',
            'rate_limited',
            ['Retry-After' => (string) max(1, $retryAfter)]
        );
    }
}
