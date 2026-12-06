-- Structure of the 2025/26 production database (DigitalOcean Managed MySQL)
-- as of December 2026: the CREATE TABLE statements below are copied from a
-- structure-only dump (AUTO_INCREMENT counters removed). Used only to test
-- that bin/migrate.php upgrades it to exactly the structure of a fresh
-- install. The rows are fictional (no production data).
SET FOREIGN_KEY_CHECKS = 0;
SET NAMES utf8mb4;

CREATE TABLE `availabilitycalendar` (
  `id` int NOT NULL AUTO_INCREMENT,
  `instructor_id` int NOT NULL,
  `date` date DEFAULT NULL,
  `status` enum('active','not_active') DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `availabilitycalendar_ibfk_1` (`instructor_id`),
  CONSTRAINT `availabilitycalendar_ibfk_1` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `bookings` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `instructor_id` int DEFAULT NULL,
  `service_id` int NOT NULL,
  `session_type` enum('Private_instruction','Ski_school') DEFAULT NULL,
  `week` enum('sedmica_1','sedmica_2','sedmica_3','sedmica_4') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `date_of_birth` date DEFAULT NULL,
  `other` varchar(255) DEFAULT NULL,
  `date` date DEFAULT NULL,
  `num_of_hours` int DEFAULT NULL,
  `start_time` time DEFAULT NULL,
  `status` enum('confirmed','pending','cancelled') DEFAULT NULL,
  `first_name` varchar(50) DEFAULT NULL,
  `last_name` varchar(50) DEFAULT NULL,
  `phone_number` varchar(20) DEFAULT NULL,
  `age_group` enum('child','teen','adult') DEFAULT NULL,
  `ski_level` enum('početnik','napredni') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `is_vegetarian` tinyint(1) DEFAULT NULL,
  `allergies` varchar(255) DEFAULT NULL,
  `participant_first_name` varchar(100) DEFAULT NULL,
  `participant_last_name` varchar(100) DEFAULT NULL,
  `participant_phone` varchar(50) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `user_id` (`user_id`),
  KEY `service_id` (`service_id`),
  KEY `bookings_ibfk_2` (`instructor_id`),
  CONSTRAINT `bookings_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `bookings_ibfk_2` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `bookings_ibfk_3` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `reviews` (
  `id` int NOT NULL AUTO_INCREMENT,
  `booking_id` int DEFAULT NULL,
  `user_id` int NOT NULL,
  `grade` enum('1','2','3','4','5') DEFAULT NULL,
  `note` text,
  PRIMARY KEY (`id`),
  KEY `booking_id` (`booking_id`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `reviews_ibfk_1` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`),
  CONSTRAINT `reviews_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `services` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) DEFAULT NULL,
  `description` varchar(255) DEFAULT NULL,
  `price` int DEFAULT NULL,
  `valid_from` date DEFAULT NULL,
  `valid_to` date DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `users` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) DEFAULT NULL,
  `surname` varchar(255) DEFAULT NULL,
  `licence` varchar(255) DEFAULT NULL,
  `username` varchar(255) DEFAULT NULL,
  `password` varchar(255) DEFAULT NULL,
  `phone` varchar(20) DEFAULT NULL,
  `role` enum('user','instructor','admin') DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `reset_token` varchar(255) DEFAULT NULL,
  `reset_expires` datetime DEFAULT NULL,
  `email_verified` tinyint DEFAULT '0',
  `verification_token` varchar(255) DEFAULT NULL,
  `image_url` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO users (id, name, surname, licence, username, password, phone, role, created_at, reset_token, reset_expires, email_verified, verification_token, image_url) VALUES
 (1, 'Admin', 'Primjer', NULL, 'admin@prod.test', 'x', '061100001', 'admin', '2025-04-06 22:54:07', NULL, NULL, 1, NULL, NULL),
 (2, 'Ina', 'Primjer', 'U1', 'ina@prod.test', NULL, NULL, 'instructor', '2025-04-06 22:54:07', NULL, NULL, 1, NULL, 'https://unisport-9kjwi.ondigitalocean.app/uploads/team/Ina Primjer U1.jpg'),
 (3, 'Žana', 'Test', 'U2', 'zana@prod.test', NULL, NULL, 'instructor', '2025-04-06 22:54:07', NULL, NULL, 1, NULL, 'https://unisport-9kjwi.ondigitalocean.app/uploads/team/%C5%BDana%20Test.jpg'),
 (4, 'Ivo', 'Primjer', 'U1', 'ivo@prod.test', NULL, NULL, 'instructor', '2025-04-06 22:54:07', NULL, NULL, 1, NULL, 'https://skiunisport-media.fra1.digitaloceanspaces.com/instructors/instructor_4.jpg'),
 (5, 'Una', 'Primjer', 'U1', 'una@prod.test', NULL, NULL, 'instructor', '2025-04-06 22:54:07', NULL, NULL, 1, NULL, ''),
 (6, 'Edo', 'Primjer', 'U1', 'edo@prod.test', NULL, NULL, 'instructor', '2025-04-06 22:54:07', NULL, NULL, 1, NULL, NULL),
 (7, 'Ado', 'Primjer', 'U1', 'ado@prod.test', NULL, NULL, 'instructor', '2025-04-06 22:54:07', NULL, NULL, 1, NULL, 'http://old.example/uploads/team/../../etc/passwd'),
 (8, 'Roditelj', 'Jedan', NULL, 'roditelj1@prod.test', 'x', '061200001', 'user', '2025-12-20 10:00:00', NULL, NULL, 1, NULL, NULL),
 (9, 'Roditelj', 'Dva', NULL, 'roditelj2@prod.test', 'x', '+387 61 200 002', 'user', NULL, NULL, NULL, NULL, NULL, NULL);

INSERT INTO services (id, name, description, price, valid_from, valid_to) VALUES
 (82, '1 na 1', 'Privatni čas', 60, NULL, NULL),
 (83, '1 na 2', 'Dvije osobe', 80, NULL, NULL),
 (4, 'Ski Škola za Početnike', 'Sedmica ski škole', 560, NULL, NULL),
 (5, 'Ski Škola za Napredne', 'Sedmica ski škole', 630, NULL, NULL);

INSERT INTO availabilitycalendar (id, instructor_id, date, status) VALUES
 (1, 2, '2026-01-10', 'active'),
 (2, 3, '2026-01-10', 'active');

-- The old frontend always sent service_id 4, also for 'napredni'.
INSERT INTO bookings (id, user_id, instructor_id, service_id, session_type, week, date_of_birth, date, num_of_hours, start_time, status,
                      first_name, last_name, phone_number, ski_level, address, is_vegetarian, allergies) VALUES
 (1, 8, NULL, 4, 'Ski_school', 'sedmica_1', '2016-05-05', NULL, NULL, NULL, NULL, 'Dijete', 'Jedan', '061200001', 'početnik', 'Sarajevo', 0, NULL),
 (2, 9, NULL, 4, 'Ski_school', 'sedmica_2', '2015-05-05', NULL, NULL, NULL, NULL, 'Dijete', 'Dva', '061200002', 'napredni', NULL, 1, 'kikiriki');

INSERT INTO reviews (id, booking_id, user_id, grade, note) VALUES
 (1, 1, 8, '5', 'Odlično!'),
 (2, NULL, 9, '4', 'Djeca su zadovoljna.');

SET FOREIGN_KEY_CHECKS = 1;
