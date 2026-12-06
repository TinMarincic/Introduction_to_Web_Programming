<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * users.phone is unique (owner decision; the 2025/26 production database
 * already has a unique index named `phone`). The index is renamed to the v2
 * name, or added when missing and the data allows it. Duplicates are never
 * changed automatically: every migrate run prints a WARNING with the user ids
 * (not the numbers) until they are resolved. Runs on every migrate and is not
 * recorded.
 */
return static function (Migrator $m): void {
    if (!$m->tableExists('users')) {
        return;
    }
    $existing = $m->pdo->query(
        "SELECT INDEX_NAME FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND NON_UNIQUE = 0
         GROUP BY INDEX_NAME HAVING COUNT(*) = 1 AND MAX(COLUMN_NAME) = 'phone'"
    )->fetchAll(PDO::FETCH_COLUMN);
    if (in_array('uniq_users_phone', $existing, true)) {
        return;
    }
    if ($existing !== []) {
        $old = (string) $existing[0];
        $m->exec("ALTER TABLE `users` RENAME INDEX `{$old}` TO `uniq_users_phone`");
        $m->note("renamed unique index users.{$old} to uniq_users_phone");
        return;
    }

    // An empty string is "no phone", not a number shared by several accounts.
    $m->exec("UPDATE users SET phone = NULL WHERE phone = ''");
    $dupes = $m->pdo->query(
        'SELECT COUNT(*) AS n, GROUP_CONCAT(id ORDER BY id) AS ids
         FROM users WHERE phone IS NOT NULL
         GROUP BY phone HAVING COUNT(*) > 1
         ORDER BY MIN(id) LIMIT 100'
    )->fetchAll(PDO::FETCH_ASSOC);
    if ($dupes === []) {
        $m->exec('ALTER TABLE `users` ADD UNIQUE KEY `uniq_users_phone` (`phone`)');
        $m->note('added unique index on users.phone');
        return;
    }
    $m->note('WARNING: ' . count($dupes) . ' phone numbers are used by more than one account; the unique index on users.phone is NOT in place.'
        . ' Change the phone of all but one account in each group (user ids below), then run migrations again:');
    foreach ($dupes as $d) {
        $m->note("WARNING:   {$d['n']} accounts: ids {$d['ids']}");
    }
};
