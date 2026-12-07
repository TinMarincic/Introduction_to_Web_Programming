<?php

declare(strict_types=1);

namespace UniSport\I18n;

/**
 * Translations for the customers' emails, the same idea as the site's
 * I18n.t (frontend/js/utils.js): the Bosnian text is written in the code and
 * is the key; its English text is in src/I18n/en.php. "{name}" takes a
 * parameter. tests/php/I18nTest.php fails when a text used in
 * src/Mail/Emails.php has no English entry, or an entry is no longer used.
 *
 * Content the admin enters in Bosnian (service names) is translated with
 * src/I18n/content.en.json, which tools/build-pages.mjs generates from the
 * site's dictionary (tools/pages/i18n/en.json -> content), so an English
 * email names a service exactly as the English pages do.
 */
final class Translator
{
    /** @var array<string, string>|null */
    private static ?array $en = null;
    /** @var array<string, string>|null normalised key => English */
    private static ?array $content = null;

    /** The text in $lang: Bosnian as written, English from en.php (the Bosnian text if an entry is missing). */
    public static function text(string $lang, string $bosnian): string
    {
        if ($lang !== Locale::EN) {
            return $bosnian;
        }
        $dict = self::dictionary();
        return array_key_exists($bosnian, $dict) ? $dict[$bosnian] : $bosnian;
    }

    /** @param array<string, string|int> $params */
    public static function t(string $lang, string $bosnian, array $params = []): string
    {
        return self::fill(self::text($lang, $bosnian), $params);
    }

    /** Replaces "{name}" with $params['name']; unknown names are left as they are. */
    public static function fill(string $template, array $params): string
    {
        if ($params === []) {
            return $template;
        }
        return (string) preg_replace_callback(
            '/\{(\w+)\}/',
            static fn(array $m): string => array_key_exists($m[1], $params) ? (string) $params[$m[1]] : $m[0],
            $template
        );
    }

    /** @return array<string, string> Bosnian => English */
    public static function dictionary(): array
    {
        return self::$en ??= require __DIR__ . '/en.php';
    }

    /**
     * JavaScript's \s (what frontend/js/utils.js matches with), for the
     * patterns below: PHP's \s is ASCII only, even with /u.
     */
    private const WS = '\t\n\x{000B}\f\r \x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}';
    /** JavaScript's \w (for \b): ASCII letters, digits and "_". */
    private const WORD = 'A-Za-z0-9_';

    /**
     * Admin-entered content (Bosnian) in $lang, exactly as I18n.content in
     * frontend/js/utils.js does it on the English pages (the same input gives
     * the same English: tests/content-parity.test.mjs runs both):
     * a known text (matched without regard to case, spacing or a final full
     * stop) gets its English text from en.json -> content; otherwise
     * "Termini:" becomes "Dates:" and "1 na N" (one instructor, N students)
     * "1 person" / "N people" ("A na B" with A > 1: "A to B"); anything else
     * is kept as entered.
     */
    public static function content(string $lang, ?string $text): string
    {
        $text = (string) $text;
        if ($lang !== Locale::EN || $text === '') {
            return $text;
        }
        $map = self::contentMap();
        $key = self::contentKey($text);
        if (array_key_exists($key, $map)) {
            return $map[$key];
        }
        $ws = self::WS;
        $w = self::WORD;
        $out = preg_replace("/^[{$ws}]*termini[{$ws}]*:/iu", 'Dates:', $text);
        $out = $out === null ? null : preg_replace_callback(
            "/(?<![{$w}])([0-9]+)[{$ws}]+na[{$ws}]+([0-9]+)(?![{$w}])/u",
            static fn(array $m): string => $m[1] !== '1' ? "{$m[1]} to {$m[2]}" : ($m[2] === '1' ? '1 person' : "{$m[2]} people"),
            $out
        );
        // null: invalid UTF-8 (cannot come from the database); keep the text as entered.
        return $out ?? $text;
    }

    /** @return array<string, string> */
    private static function contentMap(): array
    {
        if (self::$content !== null) {
            return self::$content;
        }
        self::$content = [];
        $raw = @file_get_contents(__DIR__ . '/content.en.json');
        $data = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($data) || !is_array($data['content'] ?? null)) {
            // Never break an email over it: the content is then shown as entered.
            error_log('[unisport] src/I18n/content.en.json is missing or invalid');
            return self::$content;
        }
        foreach ($data['content'] as $bs => $en) {
            if (is_string($en)) {
                self::$content[self::contentKey((string) $bs)] = $en;
            }
        }
        return self::$content;
    }

    /** contentKey() of frontend/js/utils.js: whitespace collapsed, trimmed, no final full stop, lower case. */
    private static function contentKey(string $text): string
    {
        $ws = self::WS;
        // null for invalid UTF-8: then the text is compared as it is.
        $s = trim(preg_replace("/[{$ws}]+/u", ' ', $text) ?? $text, ' ');
        $s = (string) preg_replace('/\.$/', '', $s);
        return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
    }
}
