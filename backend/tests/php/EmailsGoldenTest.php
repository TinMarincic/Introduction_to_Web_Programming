<?php
declare(strict_types=1);

// Bosnian emails (every customer's default, and every staff/school email) are byte for byte what the live code
// produced before English emails: tests/fixtures/emails-golden.json, made from origin/main (afbbbd4) with
// tests/php/golden/emails.php (how to regenerate is at the top of that file).

require_once __DIR__ . '/golden/emails.php';

$GLOBALS['TESTS']['Golden: every Bosnian email is byte-identical to the live code before English emails'] = function (): void {
    $golden = json_decode((string) file_get_contents(__DIR__ . '/../fixtures/emails-golden.json'), true);
    $now = render_golden_emails();
    T::eq(array_keys($golden), array_keys($now), 'the same emails, in the same order');
    foreach ($golden as $case => $fields) {
        foreach ($fields as $field => $value) {
            T::eq($value, $now[$case][$field] ?? null, "{$case}: {$field}");
        }
    }
};
