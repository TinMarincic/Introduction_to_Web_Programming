<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * Additive only (nothing is changed or removed):
 *
 * - users.locale: the language a customer's emails are written in ('bs' or
 *   'en'). NOT NULL with the default 'bs', so every existing account (and
 *   every staff account) is Bosnian, exactly as before, and the old code,
 *   which never names the column, keeps working while a deploy rolls over.
 *   MySQL 8 and TiDB add a column with a constant default without
 *   rewriting the table.
 *
 * Safe to re-run: the column is only added when it is missing.
 */
return static function (Migrator $m): void {
    if (!$m->tableExists('users')) {
        return;
    }
    $m->addColumn('users', 'locale', "ENUM('bs','en') NOT NULL DEFAULT 'bs'");
};
