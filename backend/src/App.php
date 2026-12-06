<?php

declare(strict_types=1);

namespace UniSport;

use Dotenv\Dotenv;
use Flight;
use flight\net\Route;
use Throwable;
use UniSport\Http\ApiException;
use UniSport\Http\Cors;
use UniSport\Http\Deferred;
use UniSport\Http\ErrorHandler;

final class App
{
    public static function bootstrapEnvironment(string $rootDir): void
    {
        // .env is optional (local development). Real environment variables win.
        Dotenv::createImmutable($rootDir)->safeLoad();

        date_default_timezone_set(Config::timezone());
        ini_set('display_errors', Config::debug() ? '1' : '0');
        ini_set('log_errors', '1');
        error_reporting(Config::isProduction() ? (E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED) : E_ALL);
    }

    public static function run(string $rootDir): void
    {
        self::bootstrapEnvironment($rootDir);

        Flight::set('flight.handle_errors', true);
        Flight::set('flight.log_errors', false); // ErrorHandler logs
        Flight::set('flight.debug', false);      // never render Flight's HTML error page
        Flight::set('flight.allow_method_override', false);
        Flight::set('flight.content_length', true);

        Flight::map('error', static function (Throwable $e): void {
            ErrorHandler::handle($e);
        });
        Flight::map('notFound', static function (): void {
            ErrorHandler::notFound();
        });
        Flight::map('methodNotFound', static function (Route $route): void {
            ErrorHandler::methodNotAllowed($route->methods);
        });

        try {
            if (Cors::apply()) {
                return; // preflight answered
            }
            if (Config::isProduction()) {
                $problems = Config::productionProblems();
                // /health (liveness) and /health/ready (which reports the
                // problem itself) still answer, so the logs can be read.
                $path = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH);
                if ($problems !== [] && !in_array($path, ['/health', '/health/ready'], true)) {
                    error_log('[unisport] configuration problems: ' . implode('; ', $problems));
                    throw new ApiException(503, 'Servis trenutno nije dostupan.', 'misconfigured');
                }
            }
            Routes\PublicRoutes::register();
            Routes\AuthRoutes::register();
            Routes\UserRoutes::register();
            Routes\InstructorRoutes::register();
            Routes\AdminRoutes::register();
            Routes\CronRoutes::register();
            if (Config::isTesting()) {
                Flight::route('GET /__test/error', static function (): void {
                    throw new \RuntimeException('Simulated failure with secret detail /var/www/secret.php');
                });
            }
            Flight::start();
        } catch (Throwable $e) {
            ErrorHandler::handle($e);
        } finally {
            // Emails and other slow work happen after the response is out.
            Deferred::run();
        }
    }
}
