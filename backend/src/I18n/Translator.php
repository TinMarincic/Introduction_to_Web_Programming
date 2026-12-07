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
     * Admin-entered content (Bosnian) in $lang, as I18n.content does on the
     * English pages: a known text (matched without regard to case, spacing
     * or a final full stop) gets its English text; otherwise "1 na 2"
     * becomes "1 to 2" and "Termini:" "Dates:"; anything else is kept.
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
        $text = (string) preg_replace('/^\s*termini\s*:/i', 'Dates:', $text);
        return (string) preg_replace('/\b(\d+)\s+na\s+(\d+)\b/', '$1 to $2', $text);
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

    /** Same normalisation as contentKey() in frontend/js/utils.js. */
    private static function contentKey(string $text): string
    {
        // preg_replace answers null for invalid UTF-8: then the text is compared as it is.
        $s = trim(preg_replace('/[\s\x{00A0}\x{FEFF}]+/u', ' ', $text) ?? $text);
        $s = (string) preg_replace('/\.$/', '', $s);
        return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
    }
}
