<?php

declare(strict_types=1);

namespace UniSport;

use DateTimeImmutable;
use DateTimeZone;
use PDO;

/**
 * Single PDO connection per request.
 *
 * TLS is controlled by DB_SSL / DB_SSL_CA / DB_SSL_VERIFY. TiDB Cloud requires
 * TLS with certificate verification against the system CA bundle.
 */
final class Database
{
    private static ?PDO $pdo = null;

    public static function connection(): PDO
    {
        if (self::$pdo === null) {
            self::$pdo = self::create();
        }
        return self::$pdo;
    }

    /** Used by tests and CLI scripts that need a fresh connection. */
    public static function reset(): void
    {
        self::$pdo = null;
    }

    private static function create(): PDO
    {
        $host = Config::required('DB_HOST');
        $port = Config::int('DB_PORT', 3306);
        $name = Config::required('DB_NAME');
        $user = Config::required('DB_USER');
        $password = Config::get('DB_PASSWORD', '') ?? '';

        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $host, $port, $name);

        $options = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
            PDO::ATTR_TIMEOUT => 10,
        ];

        if (Config::bool('DB_SSL', false)) {
            $options[self::mysqlAttr('SSL_CA')] = Config::get('DB_SSL_CA', '/etc/ssl/certs/ca-certificates.crt');
            $options[self::mysqlAttr('SSL_VERIFY_SERVER_CERT')] = Config::bool('DB_SSL_VERIFY', true);
        }

        $pdo = new PDO($dsn, $user, $password, $options);

        // Use the local offset for TIMESTAMP columns. Application date logic
        // ("today") is computed in PHP and passed as parameters.
        $offset = (new DateTimeImmutable('now', new DateTimeZone(Config::timezone())))->format('P');
        $pdo->exec("SET time_zone = '" . $offset . "'");

        return $pdo;
    }

    /**
     * PHP 8.4 added Pdo\Mysql::ATTR_*; PHP 8.5 deprecates PDO::MYSQL_ATTR_*.
     */
    private static function mysqlAttr(string $name): int
    {
        $modern = 'Pdo\\Mysql::ATTR_' . $name;
        if (defined($modern)) {
            return (int) constant($modern);
        }
        return (int) constant('PDO::MYSQL_ATTR_' . $name);
    }
}
