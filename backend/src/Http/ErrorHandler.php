<?php

declare(strict_types=1);

namespace UniSport\Http;

use Flight;
use Throwable;
use UniSport\Config;

/** Converts every failure into a JSON response without leaking internals. */
final class ErrorHandler
{
    public static function handle(Throwable $e): void
    {
        $status = 500;
        $body = ['error' => 'Došlo je do greške na serveru. Pokušajte ponovo kasnije.'];
        $headers = [];

        if ($e instanceof ApiException) {
            $status = $e->status;
            $body = ['error' => $e->getMessage()];
            if ($e->errorCode !== null) {
                $body['code'] = $e->errorCode;
            }
            $headers = $e->headers;
        } else {
            error_log(sprintf(
                '[unisport] %s: %s in %s:%d%s%s',
                get_class($e),
                $e->getMessage(),
                $e->getFile(),
                $e->getLine(),
                PHP_EOL,
                $e->getTraceAsString()
            ));
            if (Config::debug()) {
                $body['debug'] = get_class($e) . ': ' . $e->getMessage();
            }
        }

        try {
            $response = Flight::response();
            $response->clearBody();
            $response->status($status);
            $response->header('Content-Type', 'application/json; charset=utf-8');
            $response->header('Cache-Control', 'no-store');
            foreach ($headers as $name => $value) {
                $response->header($name, $value);
            }
            $response->write(json_encode($body, Response::JSON_FLAGS));
            $response->send();
        } catch (Throwable $inner) {
            error_log('[unisport] error while sending error response: ' . $inner->getMessage());
            if (!headers_sent()) {
                http_response_code($status);
                header('Content-Type: application/json; charset=utf-8');
            }
            echo json_encode($body);
        }
    }

    public static function notFound(): void
    {
        self::handle(ApiException::notFound('Tražena adresa ne postoji.'));
    }

    /** @param list<string> $methods */
    public static function methodNotAllowed(array $methods): void
    {
        Flight::response()->header('Allow', implode(', ', $methods));
        self::handle(new ApiException(405, 'Metoda nije dozvoljena.', 'method_not_allowed'));
    }
}
