<?php
declare(strict_types=1);

// The customers' emails in Bosnian and English: the dictionary (src/I18n/en.php),
// the admin-entered content (src/I18n/content.en.json), dates and the `lang` field.
// The emails themselves are tested over HTTP in tests/i18n.test.mjs.

use UniSport\I18n\Locale;
use UniSport\I18n\Translator;
use UniSport\Mail\Emails;

/** The Bosnian texts Emails.php translates: the literal second argument of self::tx(), self::p() and self::subject(). */
function email_texts(): array
{
    $source = (string) file_get_contents(__DIR__ . '/../../src/Mail/Emails.php');
    preg_match_all("/self::(?:tx|p|subject)\\(\\s*\\$\\w+,\\s*'((?:[^'\\\\]|\\\\.)*)'/", $source, $m);
    return array_values(array_unique(array_map(static fn(string $s): string => stripslashes($s), $m[1])));
}

function placeholders(string $text): array
{
    preg_match_all('/\{(\w+)\}/', $text, $m);
    $names = $m[1];
    sort($names);
    return $names;
}

$GLOBALS['TESTS']['I18n: every text of the customer emails has an English entry, and every entry is used'] = function (): void {
    $used = email_texts();
    $dict = Translator::dictionary();
    T::true(count($used) >= 30, 'found the texts in Emails.php (' . count($used) . ')');
    T::eq([], array_values(array_filter($used, static fn(string $k): bool => !array_key_exists($k, $dict))), 'texts without an English entry in src/I18n/en.php');
    T::eq([], array_values(array_diff(array_keys($dict), $used)), 'entries in src/I18n/en.php that Emails.php does not use');
    foreach ($dict as $bs => $en) {
        T::eq(placeholders($bs), placeholders($en), "same {placeholders} in the English of: {$bs}");
        T::true(!preg_match('/[čćžšđČĆŽŠĐ]/u', $en), "no Bosnian letters in the English of: {$bs}");
    }
};

$GLOBALS['TESTS']['I18n: t() fills parameters; Bosnian is returned as written'] = function (): void {
    T::eq('Dear Ana,', Translator::t(Locale::EN, 'Poštovani/Poštovana {name},', ['name' => 'Ana']), 'English with a parameter');
    T::eq('Poštovani/Poštovana Ana,', Translator::t(Locale::BS, 'Poštovani/Poštovana {name},', ['name' => 'Ana']), 'Bosnian with a parameter');
    T::eq('Nepoznat tekst {x}', Translator::t(Locale::EN, 'Nepoznat tekst {x}'), 'no entry: the Bosnian text, unknown parameter kept');
    T::eq('{name}', Translator::fill('{name}', ['name' => '{name}']), 'a value is not filled in again');
};

$GLOBALS['TESTS']['I18n: admin-entered content is translated as on the English pages'] = function (): void {
    T::eq('Ski school for beginners', Translator::content(Locale::EN, 'Ski Škola za Početnike'), 'production ski-school service');
    T::eq('Ski school for advanced skiers', Translator::content(Locale::EN, '  ski škola   za NAPREDNE. '), 'case, spaces and a final full stop do not matter');
    T::eq('3 people', Translator::content(Locale::EN, '1 na 3'), '"1 na N" -> "N people"');
    T::eq('1 person', Translator::content(Locale::EN, '1 na 1'), '"1 na 1" -> "1 person"');
    T::eq('2 to 3', Translator::content(Locale::EN, '2 na 3'), '"A na B" -> "A to B"');
    T::eq('Other (by arrangement)', Translator::content(Locale::EN, 'nesto pored ponuđenih opcija'), 'reviewed name');
    T::eq('Dates: 04.01 - 08.01', Translator::content(Locale::EN, 'Termini: 04.01 - 08.01'), '"Termini:" -> "Dates:"');
    T::eq('Večernje skijanje', Translator::content(Locale::EN, 'Večernje skijanje'), 'unknown content is kept as entered');
    T::eq('Ski Škola za Početnike', Translator::content(Locale::BS, 'Ski Škola za Početnike'), 'Bosnian: as entered');
    T::eq('', Translator::content(Locale::EN, null), 'null');
};

$GLOBALS['TESTS']['I18n: src/I18n/content.en.json is the site dictionary\'s content section (tools/build-pages.mjs)'] = function (): void {
    $site = __DIR__ . '/../../../tools/pages/i18n/en.json';
    if (!is_file($site)) {
        T::true(true, 'backend checked out alone: skipped');
        return;
    }
    $generated = json_decode((string) file_get_contents(__DIR__ . '/../../src/I18n/content.en.json'), true);
    $dict = json_decode((string) file_get_contents($site), true);
    T::eq($dict['content'], $generated['content'] ?? null, 'content.en.json is up to date (run node tools/build-pages.mjs)');
};

$GLOBALS['TESTS']['I18n: dates in English as the site shows them, Bosnian unchanged'] = function (): void {
    T::eq('Mon 7 Dec 2026', Emails::dateIn(Locale::EN, '2026-12-07'), 'English date');
    T::eq('Fri 1 Jan 2027', Emails::dateIn(Locale::EN, '2027-01-01'), 'no leading zero');
    T::eq('07.12.2026.', Emails::dateIn(Locale::BS, '2026-12-07'), 'Bosnian date');
    T::eq('4–8 January 2027', Emails::weekIn(Locale::EN, '2027-01-04', '2027-01-08'), 'week in one month');
    T::eq('29 January – 2 February 2027', Emails::weekIn(Locale::EN, '2027-01-29', '2027-02-02'), 'week over two months');
    T::eq('28 December 2026 – 1 January 2027', Emails::weekIn(Locale::EN, '2026-12-28', '2027-01-01'), 'week over two years');
    T::eq('04.01.2027. – 08.01.2027.', Emails::weekIn(Locale::BS, '2027-01-04', '2027-01-08'), 'Bosnian week');
    T::eq('Ski school, 4–8 January 2027', Emails::bookingWhen(Locale::EN, ['session_type' => 'Ski_school', 'week_label' => '4.–8. januar 2027.', 'week_start_date' => '2027-01-04', 'week_end_date' => '2027-01-08']), 'ski-school booking in English');
    T::eq('Ski škola, 4.–8. januar 2027.', Emails::bookingWhen(Locale::BS, ['session_type' => 'Ski_school', 'week_label' => '4.–8. januar 2027.', 'week_start_date' => '2027-01-04', 'week_end_date' => '2027-01-08']), 'ski-school booking in Bosnian (as before)');
    T::eq('Mon 7 Dec 2026, 10:00', Emails::bookingWhen(Locale::EN, ['session_type' => 'Private_instruction', 'date' => '2026-12-07', 'start_time' => '10:00:00']), 'private lesson in English');
    T::eq('07.12.2026. 10:00', Emails::bookingWhen(Locale::BS, ['session_type' => 'Private_instruction', 'date' => '2026-12-07', 'start_time' => '10:00:00']), 'private lesson in Bosnian (as before)');
};

$GLOBALS['TESTS']['I18n: the lang field: absent -> null, "en" -> en, anything else -> bs, never an error'] = function (): void {
    T::eq(null, Locale::fromRequest([]), 'absent');
    T::eq(null, Locale::fromRequest(['lang' => null]), 'null');
    T::eq(null, Locale::fromRequest(['lang' => '']), 'empty');
    T::eq('en', Locale::fromRequest(['lang' => 'en']), 'en');
    T::eq('bs', Locale::fromRequest(['lang' => 'bs']), 'bs');
    foreach (['EN', 'en-GB', 'de', ' en', 1, true, ['en']] as $odd) {
        T::eq('bs', Locale::fromRequest(['lang' => $odd]), 'unknown value ' . json_encode($odd));
    }
    T::eq('bs', Locale::of(null), 'stored NULL');
    T::eq('en', Locale::of('en'), 'stored en');
    T::eq('bs', Locale::of('xx'), 'stored junk');
};
