<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * users.username (the login email) must be unique. A database copied from the
 * old deployment can contain the same address on more than one account; those
 * rows are never deleted automatically. Until someone merges or renames them,
 * every migrate run prints the duplicates; the run after they are resolved
 * adds the index. Runs on every migrate and is not recorded.
 */
return static function (Migrator $m): void {
    if (!$m->tableExists('users') || $m->indexExists('users', 'uniq_users_username')) {
        return;
    }
    $stmt = $m->pdo->query(
        'SELECT LOWER(username) AS email, COUNT(*) AS n, GROUP_CONCAT(id ORDER BY id) AS ids
         FROM users WHERE username IS NOT NULL
         GROUP BY username HAVING COUNT(*) > 1
         ORDER BY email LIMIT 100'
    );
    $dupes = $stmt->fetchAll(PDO::FETCH_ASSOC);
    if ($dupes === []) {
        $m->exec('ALTER TABLE `users` ADD UNIQUE KEY `uniq_users_username` (`username`)');
        $m->note('added unique index on users.username');
        return;
    }
    $m->note('WARNING: ' . count($dupes) . ' email addresses are used by more than one account; the unique index on users.username is NOT in place.'
        . ' Merge or rename these accounts (user ids in brackets), then run migrations again:');
    foreach ($dupes as $d) {
        $m->note("WARNING:   {$d['email']} ({$d['n']} accounts: ids {$d['ids']})");
    }
};
