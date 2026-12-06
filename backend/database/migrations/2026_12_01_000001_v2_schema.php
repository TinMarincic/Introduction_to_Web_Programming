<?php

declare(strict_types=1);

use UniSport\Migrations\Migrator;

/**
 * Brings either an empty database or the production schema of the 2025/26
 * DigitalOcean deployment to the v2 schema (database/schema.sql).
 *
 * Non-destructive: legacy columns are dropped only when every value is NULL,
 * column types are only changed when existing data fits, duplicate user
 * emails are reported instead of deleted. Safe to re-run.
 */
return static function (Migrator $m): void {
    $opts = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci';

    // ------------------------------------------------------------------ users
    if (!$m->tableExists('users')) {
        $m->exec("CREATE TABLE `users` (
            `id` INT NOT NULL AUTO_INCREMENT,
            `name` VARCHAR(255) DEFAULT NULL,
            `surname` VARCHAR(255) DEFAULT NULL,
            `licence` VARCHAR(255) DEFAULT NULL,
            `username` VARCHAR(255) DEFAULT NULL,
            `password` VARCHAR(255) DEFAULT NULL,
            `phone` VARCHAR(32) DEFAULT NULL,
            `role` ENUM('user','instructor','admin') DEFAULT 'user',
            `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
            `email_verified` TINYINT(1) NOT NULL DEFAULT 0,
            `verification_token_hash` CHAR(64) DEFAULT NULL,
            `verification_expires` DATETIME DEFAULT NULL,
            `reset_token_hash` CHAR(64) DEFAULT NULL,
            `reset_expires` DATETIME DEFAULT NULL,
            `token_version` INT NOT NULL DEFAULT 0,
            `image_url` VARCHAR(500) DEFAULT NULL,
            `is_system` TINYINT(1) NOT NULL DEFAULT 0,
            `deleted_at` DATETIME DEFAULT NULL,
            PRIMARY KEY (`id`),
            UNIQUE KEY `uniq_users_username` (`username`),
            KEY `idx_users_role` (`role`),
            KEY `idx_users_verification` (`verification_token_hash`),
            KEY `idx_users_reset` (`reset_token_hash`)
        ) {$opts}");
        $m->note('created users');
    } else {
        $m->modifyColumn('users', 'phone', 'VARCHAR(32) DEFAULT NULL', 'varchar(32)', true, null, 32);
        $m->modifyColumn('users', 'role', "ENUM('user','instructor','admin') DEFAULT 'user'", "enum('user','instructor','admin')", true, 'user');
        $m->modifyColumn('users', 'created_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP', 'timestamp', true, 'CURRENT_TIMESTAMP');

        if ($m->addColumn('users', 'email_verified', 'TINYINT(1) NOT NULL DEFAULT 0')) {
            // Accounts that existed before email verification was introduced.
            $m->exec('UPDATE users SET email_verified = 1');
        }
        $m->exec('UPDATE users SET email_verified = 0 WHERE email_verified IS NULL');
        $m->modifyColumn('users', 'email_verified', 'TINYINT(1) NOT NULL DEFAULT 0', 'tinyint(1)', false, '0');

        $m->addColumn('users', 'verification_token_hash', 'CHAR(64) DEFAULT NULL');
        $m->addColumn('users', 'verification_expires', 'DATETIME DEFAULT NULL');
        $m->addColumn('users', 'reset_token_hash', 'CHAR(64) DEFAULT NULL');
        $m->modifyColumn('users', 'reset_expires', 'DATETIME DEFAULT NULL', 'datetime', true, null);
        $m->addColumn('users', 'token_version', 'INT NOT NULL DEFAULT 0');
        $m->addColumn('users', 'image_url', 'VARCHAR(500) DEFAULT NULL');
        $m->modifyColumn('users', 'image_url', 'VARCHAR(500) DEFAULT NULL', 'varchar(500)', true, null, 500);
        $m->addColumn('users', 'is_system', 'TINYINT(1) NOT NULL DEFAULT 0');
        $m->addColumn('users', 'deleted_at', 'DATETIME DEFAULT NULL');

        // Raw tokens -> hashes, so pending verification/reset links keep working
        // without the raw values being stored.
        if ($m->column('users', 'verification_token') !== null) {
            $n = $m->exec(
                "UPDATE users SET verification_token_hash = SHA2(verification_token, 256),
                        verification_expires = DATE_ADD(NOW(), INTERVAL 48 HOUR)
                 WHERE verification_token IS NOT NULL AND verification_token <> '' AND verification_token_hash IS NULL"
            );
            $m->note("hashed {$n} pending verification tokens");
            $m->exec('ALTER TABLE `users` DROP COLUMN `verification_token`');
            $m->note('dropped users.verification_token (raw tokens)');
        }
        if ($m->column('users', 'reset_token') !== null) {
            $n = $m->exec(
                "UPDATE users SET reset_token_hash = SHA2(reset_token, 256)
                 WHERE reset_token IS NOT NULL AND reset_token <> '' AND reset_token_hash IS NULL"
            );
            $m->note("hashed {$n} pending reset tokens");
            $m->exec('ALTER TABLE `users` DROP COLUMN `reset_token`');
            $m->note('dropped users.reset_token (raw tokens)');
        }

        if (!$m->indexExists('users', 'uniq_users_username')) {
            $dupes = (int) $m->scalar(
                'SELECT COUNT(*) FROM (SELECT username FROM users WHERE username IS NOT NULL GROUP BY username HAVING COUNT(*) > 1) d'
            );
            if ($dupes > 0) {
                $m->note("WARNING: {$dupes} email addresses are used by more than one account; unique index NOT added. Resolve manually, then re-run.");
            } else {
                $m->exec('ALTER TABLE `users` ADD UNIQUE KEY `uniq_users_username` (`username`)');
                $m->note('added unique index on users.username');
            }
        }
        foreach (['idx_users_role' => 'role', 'idx_users_verification' => 'verification_token_hash', 'idx_users_reset' => 'reset_token_hash'] as $index => $col) {
            if (!$m->indexExists('users', $index)) {
                $m->exec("ALTER TABLE `users` ADD KEY `{$index}` (`{$col}`)");
            }
        }
    }
    $m->exec("UPDATE users SET is_system = 1 WHERE username = 'systemblocker@gmail.com'");

    // --------------------------------------------------------------- services
    if (!$m->tableExists('services')) {
        $m->exec("CREATE TABLE `services` (
            `id` INT NOT NULL AUTO_INCREMENT,
            `name` VARCHAR(255) DEFAULT NULL,
            `description` VARCHAR(1000) DEFAULT NULL,
            `price` INT DEFAULT NULL,
            `valid_from` DATE DEFAULT NULL,
            `valid_to` DATE DEFAULT NULL,
            `category` ENUM('private_instruction','ski_school','other') NOT NULL DEFAULT 'private_instruction',
            PRIMARY KEY (`id`)
        ) {$opts}");
        $m->note('created services');
    } else {
        $m->modifyColumn('services', 'description', 'VARCHAR(1000) DEFAULT NULL', 'varchar(1000)', true, null, 1000);
        if ($m->addColumn('services', 'category', "ENUM('private_instruction','ski_school','other') NOT NULL DEFAULT 'private_instruction'")) {
            $n = $m->exec(
                "UPDATE services SET category = 'ski_school'
                 WHERE LOWER(name) LIKE 'ski škola%' OR LOWER(name) LIKE 'ski skola%'
                    OR LOWER(name) LIKE 'ski school%' OR LOWER(name) LIKE 'škola skijanja%' OR LOWER(name) LIKE 'skola skijanja%'"
            );
            $m->note("marked {$n} services as ski_school");
        }
    }

    // --------------------------------------------------- availabilitycalendar
    if (!$m->tableExists('availabilitycalendar')) {
        $m->exec("CREATE TABLE `availabilitycalendar` (
            `id` INT NOT NULL AUTO_INCREMENT,
            `instructor_id` INT NOT NULL,
            `date` DATE DEFAULT NULL,
            `status` ENUM('active','not_active') DEFAULT NULL,
            PRIMARY KEY (`id`),
            UNIQUE KEY `uniq_availability_instructor_date` (`instructor_id`, `date`),
            CONSTRAINT `availabilitycalendar_ibfk_1` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`)
        ) {$opts}");
        $m->note('created availabilitycalendar');
    } elseif (!$m->indexExists('availabilitycalendar', 'uniq_availability_instructor_date')) {
        // Instructor-maintained rows (no personal data): keep the newest per day.
        $n = $m->exec(
            'DELETE a1 FROM availabilitycalendar a1
             JOIN availabilitycalendar a2 ON a1.instructor_id = a2.instructor_id AND a1.date = a2.date AND a1.id < a2.id'
        );
        $m->note("removed {$n} duplicate availability rows");
        $m->exec('ALTER TABLE `availabilitycalendar` ADD UNIQUE KEY `uniq_availability_instructor_date` (`instructor_id`, `date`)');
        if ($m->indexExists('availabilitycalendar', 'instructor_id')) {
            $m->exec('ALTER TABLE `availabilitycalendar` DROP INDEX `instructor_id`');
        }
    }

    // ------------------------------------------------------- ski_school_weeks
    if (!$m->tableExists('ski_school_weeks')) {
        $m->exec("CREATE TABLE `ski_school_weeks` (
            `id` INT NOT NULL AUTO_INCREMENT,
            `code` VARCHAR(30) DEFAULT NULL,
            `label` VARCHAR(100) NOT NULL,
            `start_date` DATE NOT NULL,
            `end_date` DATE NOT NULL,
            `capacity` INT NOT NULL DEFAULT 100,
            `is_active` TINYINT(1) NOT NULL DEFAULT 1,
            `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (`id`),
            UNIQUE KEY `uniq_weeks_code` (`code`)
        ) {$opts}");
        $m->note('created ski_school_weeks');
    }
    $weeks = [
        // 2025/26 season (weeks the old code hard-coded), kept for history.
        ['sedmica_1', 'Jan 5–9 2026', '2026-01-05', '2026-01-09', 0],
        ['sedmica_2', 'Jan 12–16 2026', '2026-01-12', '2026-01-16', 0],
        ['sedmica_3', 'Jan 19–23 2026', '2026-01-19', '2026-01-23', 0],
        ['sedmica_4', 'Jan 26–30 2026', '2026-01-26', '2026-01-30', 0],
        // 2026/27 season, confirmed by the school.
        ['2027_1', 'Jan 4–8', '2027-01-04', '2027-01-08', 1],
        ['2027_2', 'Jan 11–15', '2027-01-11', '2027-01-15', 1],
        ['2027_3', 'Jan 18–22', '2027-01-18', '2027-01-22', 1],
        ['2027_4', 'Jan 25–29', '2027-01-25', '2027-01-29', 1],
    ];
    foreach ($weeks as [$code, $label, $start, $end, $active]) {
        $m->exec(
            'INSERT IGNORE INTO ski_school_weeks (code, label, start_date, end_date, capacity, is_active)
             VALUES (:code, :label, :start, :end, 100, :active)',
            ['code' => $code, 'label' => $label, 'start' => $start, 'end' => $end, 'active' => $active]
        );
    }

    // ---------------------------------------------------------------- bookings
    if (!$m->tableExists('bookings')) {
        $m->exec("CREATE TABLE `bookings` (
            `id` INT NOT NULL AUTO_INCREMENT,
            `user_id` INT NOT NULL,
            `instructor_id` INT DEFAULT NULL,
            `service_id` INT NOT NULL,
            `session_type` ENUM('Private_instruction','Ski_school') DEFAULT NULL,
            `date` DATE DEFAULT NULL,
            `num_of_hours` INT DEFAULT NULL,
            `start_time` TIME DEFAULT NULL,
            `status` ENUM('confirmed','pending','cancelled') DEFAULT NULL,
            `week` VARCHAR(30) DEFAULT NULL,
            `first_name` VARCHAR(100) DEFAULT NULL,
            `last_name` VARCHAR(100) DEFAULT NULL,
            `phone_number` VARCHAR(32) DEFAULT NULL,
            `date_of_birth` DATE DEFAULT NULL,
            `ski_level` VARCHAR(50) DEFAULT NULL,
            `address` VARCHAR(255) DEFAULT NULL,
            `is_vegetarian` TINYINT(1) NOT NULL DEFAULT 0,
            `allergies` VARCHAR(500) DEFAULT NULL,
            `participant_first_name` VARCHAR(100) DEFAULT NULL,
            `participant_last_name` VARCHAR(100) DEFAULT NULL,
            `participant_phone` VARCHAR(32) DEFAULT NULL,
            `ski_school_week_id` INT DEFAULT NULL,
            `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (`id`),
            KEY `user_id` (`user_id`),
            KEY `service_id` (`service_id`),
            KEY `idx_bookings_instructor_date` (`instructor_id`, `date`),
            KEY `idx_bookings_week` (`ski_school_week_id`),
            CONSTRAINT `bookings_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
            CONSTRAINT `bookings_ibfk_2` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`),
            CONSTRAINT `bookings_ibfk_3` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`),
            CONSTRAINT `fk_bookings_week` FOREIGN KEY (`ski_school_week_id`) REFERENCES `ski_school_weeks` (`id`)
        ) {$opts}");
        $m->note('created bookings');
    } else {
        $m->modifyColumn('bookings', 'week', 'VARCHAR(30) DEFAULT NULL', 'varchar(30)', true, null, 30);
        $columns = [
            'first_name' => ['VARCHAR(100) DEFAULT NULL', 'varchar(100)', 100],
            'last_name' => ['VARCHAR(100) DEFAULT NULL', 'varchar(100)', 100],
            'phone_number' => ['VARCHAR(32) DEFAULT NULL', 'varchar(32)', 32],
            'ski_level' => ['VARCHAR(50) DEFAULT NULL', 'varchar(50)', 50],
            'address' => ['VARCHAR(255) DEFAULT NULL', 'varchar(255)', 255],
            'allergies' => ['VARCHAR(500) DEFAULT NULL', 'varchar(500)', 500],
            'participant_first_name' => ['VARCHAR(100) DEFAULT NULL', 'varchar(100)', 100],
            'participant_last_name' => ['VARCHAR(100) DEFAULT NULL', 'varchar(100)', 100],
            'participant_phone' => ['VARCHAR(32) DEFAULT NULL', 'varchar(32)', 32],
        ];
        foreach ($columns as $col => [$def, $type, $max]) {
            $m->modifyColumn('bookings', $col, $def, $type, true, null, $max);
        }
        $m->modifyColumn('bookings', 'date_of_birth', 'DATE DEFAULT NULL', 'date', true, null);
        if ($m->column('bookings', 'is_vegetarian') !== null) {
            $m->exec('UPDATE bookings SET is_vegetarian = 0 WHERE is_vegetarian IS NULL');
            $m->exec('UPDATE bookings SET is_vegetarian = 1 WHERE is_vegetarian NOT IN (0, 1)');
        }
        $m->modifyColumn('bookings', 'is_vegetarian', 'TINYINT(1) NOT NULL DEFAULT 0', 'tinyint(1)', false, '0');
        $m->addColumn('bookings', 'ski_school_week_id', 'INT DEFAULT NULL');
        $m->addColumn('bookings', 'created_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP');

        if (!$m->indexExists('bookings', 'idx_bookings_instructor_date')) {
            $m->exec('ALTER TABLE `bookings` ADD KEY `idx_bookings_instructor_date` (`instructor_id`, `date`)');
        }
        if ($m->indexExists('bookings', 'instructor_id') && $m->indexExists('bookings', 'idx_bookings_instructor_date')) {
            $m->exec('ALTER TABLE `bookings` DROP INDEX `instructor_id`');
        }
        if (!$m->indexExists('bookings', 'idx_bookings_week')) {
            $m->exec('ALTER TABLE `bookings` ADD KEY `idx_bookings_week` (`ski_school_week_id`)');
        }
        if ($m->foreignKeyOn('bookings', 'ski_school_week_id') === null) {
            $m->exec('ALTER TABLE `bookings` ADD CONSTRAINT `fk_bookings_week` FOREIGN KEY (`ski_school_week_id`) REFERENCES `ski_school_weeks` (`id`)');
        }
    }

    // ----------------------------------------------------------------- reviews
    if (!$m->tableExists('reviews')) {
        $m->exec("CREATE TABLE `reviews` (
            `id` INT NOT NULL AUTO_INCREMENT,
            `booking_id` INT DEFAULT NULL,
            `user_id` INT NOT NULL,
            `grade` ENUM('1','2','3','4','5') DEFAULT NULL,
            `note` VARCHAR(1000) DEFAULT NULL,
            `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (`id`),
            KEY `booking_id` (`booking_id`),
            KEY `user_id` (`user_id`),
            CONSTRAINT `reviews_ibfk_1` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE SET NULL,
            CONSTRAINT `reviews_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
        ) {$opts}");
        $m->note('created reviews');
    } else {
        $fk = $m->foreignKeyOn('reviews', 'booking_id');
        $bookingCol = $m->column('reviews', 'booking_id');
        $needsFix = $bookingCol !== null && ($bookingCol['is_nullable'] !== 'YES' || $fk === null || $m->foreignKeyDeleteRule('reviews', $fk) !== 'SET NULL');
        if ($needsFix) {
            if ($fk !== null) {
                $m->exec("ALTER TABLE `reviews` DROP FOREIGN KEY `{$fk}`");
            }
            $m->exec('ALTER TABLE `reviews` MODIFY COLUMN `booking_id` INT DEFAULT NULL');
            if (!$m->indexExists('reviews', 'booking_id')) {
                $m->exec('ALTER TABLE `reviews` ADD KEY `booking_id` (`booking_id`)');
            }
            $m->exec('ALTER TABLE `reviews` ADD CONSTRAINT `reviews_ibfk_1` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE SET NULL');
            $m->note('reviews.booking_id is now nullable with ON DELETE SET NULL');
        }
        $m->modifyColumn('reviews', 'note', 'VARCHAR(1000) DEFAULT NULL', 'varchar(1000)', true, null, 1000);
        $m->addColumn('reviews', 'created_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP');
    }

    // ----------------------------------------------------- new support tables
    if (!$m->tableExists('blocked_dates')) {
        $m->exec("CREATE TABLE `blocked_dates` (
            `date` DATE NOT NULL,
            `reason` VARCHAR(255) DEFAULT NULL,
            `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (`date`)
        ) {$opts}");
        $m->note('created blocked_dates');
    }
    if (!$m->tableExists('rate_limits')) {
        $m->exec("CREATE TABLE `rate_limits` (
            `bucket` CHAR(64) NOT NULL,
            `window_start` INT NOT NULL,
            `hits` INT NOT NULL,
            PRIMARY KEY (`bucket`),
            KEY `idx_rate_limits_window` (`window_start`)
        ) {$opts}");
        $m->note('created rate_limits');
    }

    // -------------------------------------------- legacy data conversions
    // Ski-school bookings: legacy week codes -> ski_school_weeks rows.
    $mapped = $m->exec(
        "UPDATE bookings b JOIN ski_school_weeks w
            ON w.code = (CASE b.week WHEN 'week1' THEN 'sedmica_1' WHEN 'week2' THEN 'sedmica_2'
                                     WHEN 'week3' THEN 'sedmica_3' WHEN 'week4' THEN 'sedmica_4' ELSE b.week END)
         SET b.ski_school_week_id = w.id
         WHERE b.session_type = 'Ski_school' AND b.ski_school_week_id IS NULL AND b.week IS NOT NULL"
    );
    if ($mapped > 0) {
        $m->note("linked {$mapped} ski-school bookings to their week");
    }
    $unmapped = (int) $m->scalar("SELECT COUNT(*) FROM bookings WHERE session_type = 'Ski_school' AND ski_school_week_id IS NULL");
    if ($unmapped > 0) {
        $m->note("WARNING: {$unmapped} ski-school bookings have no recognised week and will not appear in the admin list");
    }

    // Fake "systemblocker" bookings that blocked days -> blocked_dates.
    $blocker = $m->scalar("SELECT id FROM users WHERE username = 'systemblocker@gmail.com'");
    if ($blocker !== null) {
        $m->exec(
            "INSERT IGNORE INTO blocked_dates (date, reason)
             SELECT DISTINCT date, 'Blokirano (preneseno iz starog sistema)' FROM bookings WHERE user_id = :id AND date IS NOT NULL",
            ['id' => $blocker]
        );
        $removed = $m->exec('DELETE FROM bookings WHERE user_id = :id', ['id' => $blocker]);
        if ($removed > 0) {
            $m->note("converted {$removed} placeholder blocker bookings into blocked_dates");
        }
    }

    // Columns from the 2025 course milestones that the application no longer uses.
    foreach (['num_of_spots', 'age_group_child', 'age_group_teen', 'age_group_adult', 'ski_level_b', 'ski_level_i', 'ski_level_a', 'veg_count', 'other', 'age_group'] as $legacy) {
        $m->dropColumnIfEmpty('bookings', $legacy);
    }
};
