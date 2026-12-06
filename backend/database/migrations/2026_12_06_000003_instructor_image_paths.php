<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * Instructor photos in the 2025/26 database:
 * - https://<old backend>/uploads/team/<file>: the old backend is archived;
 *   the same files ship with the static site in assets/img/team/, so the
 *   URL becomes the relative path assets/img/team/<file> (percent-encoding
 *   decoded; the frontend encodes it again for the src attribute).
 * - https://*.digitaloceanspaces.com/...: that bucket was deleted; NULL
 *   (the site shows its default photo).
 * - empty strings: NULL.
 * Only counts are logged. Safe to re-run.
 */
return static function (Migrator $m): void {
    if (!$m->tableExists('users') || $m->column('users', 'image_url') === null) {
        return;
    }
    $rows = $m->pdo->query("SELECT id, image_url FROM users WHERE image_url IS NOT NULL")->fetchAll(PDO::FETCH_ASSOC);
    $moved = 0;
    $spaces = 0;
    $empty = 0;
    $invalid = 0;
    $update = $m->pdo->prepare('UPDATE users SET image_url = :url WHERE id = :id');
    foreach ($rows as $row) {
        $url = trim((string) $row['image_url']);
        $new = $url;
        if ($url === '') {
            $new = null;
            $empty++;
        } elseif (preg_match('#^https?://[^/]*\.digitaloceanspaces\.com(?:[/?\#]|\z)#i', $url)) {
            $new = null;
            $spaces++;
        } elseif (preg_match('#^https?://[^/]+/uploads/team/([^?\#]+)#i', $url, $match)) {
            $file = rawurldecode($match[1]);
            $ok = mb_check_encoding($file, 'UTF-8')
                && strlen($file) <= 200
                && !preg_match('#[/\\\\\x00-\x1F\x7F]#', $file)
                && !str_starts_with($file, '.')
                && preg_match('#\.(?:jpe?g|png|webp|gif)\z#i', $file);
            if ($ok) {
                $new = 'assets/img/team/' . $file;
                $moved++;
            } else {
                $new = null;
                $invalid++;
            }
        }
        if ($new !== $row['image_url']) {
            $update->execute(['url' => $new, 'id' => $row['id']]);
        }
    }
    if ($moved + $spaces + $empty + $invalid > 0) {
        $m->note("instructor photos: {$moved} moved to assets/img/team/, {$spaces} cleared (deleted Spaces bucket), {$empty} cleared (empty), {$invalid} cleared (unusable file name)");
    }
};
