<?php
// Minimal test runner for PHP unit-level tests (no PHPUnit: packagist is not
// reachable from the development sandbox). Usage: php tests/php/run.php
declare(strict_types=1);

require __DIR__ . '/../../vendor/autoload.php';

final class T
{
    public static int $passed = 0;
    public static array $failures = [];

    public static function eq(mixed $expected, mixed $actual, string $message): void
    {
        if ($expected === $actual) {
            self::$passed++;
            return;
        }
        self::$failures[] = $message . "\n    expected: " . var_export($expected, true) . "\n    actual:   " . var_export($actual, true);
    }

    public static function true(bool $condition, string $message): void
    {
        self::eq(true, $condition, $message);
    }

    public static function throws(callable $fn, string $message): void
    {
        try {
            $fn();
        } catch (Throwable) {
            self::$passed++;
            return;
        }
        self::$failures[] = $message . ' (no exception thrown)';
    }
}

foreach (glob(__DIR__ . '/*Test.php') as $file) {
    require $file;
}

foreach (self_tests() as $name => $fn) {
    try {
        $fn();
    } catch (Throwable $e) {
        T::$failures[] = "{$name} threw " . get_class($e) . ': ' . $e->getMessage();
    }
}

function self_tests(): array
{
    return $GLOBALS['TESTS'] ?? [];
}

echo 'PHP unit tests: ' . T::$passed . ' assertions passed, ' . count(T::$failures) . " failed\n";
foreach (T::$failures as $f) {
    echo "FAIL: {$f}\n";
}
exit(T::$failures === [] ? 0 : 1);
