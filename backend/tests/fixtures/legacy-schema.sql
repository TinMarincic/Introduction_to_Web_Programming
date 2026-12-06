-- Approximation of the 2025/26 production schema (DigitalOcean), built from
-- database_dump/dump-web_db-updated.sql (June 2025) plus the columns the
-- December 2025 code reads and writes. Used only to test migrations.
-- All people and data below are fictional.
SET FOREIGN_KEY_CHECKS = 0;
SET NAMES utf8mb4;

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
  `email_verified` tinyint(1) DEFAULT '0',
  `verification_token` varchar(255) DEFAULT NULL,
  `reset_token` varchar(255) DEFAULT NULL,
  `reset_expires` datetime DEFAULT NULL,
  `image_url` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `phone` (`phone`)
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

CREATE TABLE `availabilitycalendar` (
  `id` int NOT NULL AUTO_INCREMENT,
  `instructor_id` int NOT NULL,
  `date` date DEFAULT NULL,
  `status` enum('active','not_active') DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `instructor_id` (`instructor_id`),
  CONSTRAINT `availabilitycalendar_ibfk_1` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `bookings` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `instructor_id` int DEFAULT NULL,
  `service_id` int NOT NULL,
  `session_type` enum('Private_instruction','Ski_school') DEFAULT NULL,
  `num_of_spots` int DEFAULT NULL,
  `week` enum('week1','week2','week3','week4','sedmica_1','sedmica_2','sedmica_3','sedmica_4') DEFAULT NULL,
  `age_group_child` int DEFAULT NULL,
  `age_group_teen` int DEFAULT NULL,
  `age_group_adult` int DEFAULT NULL,
  `ski_level_b` int DEFAULT NULL,
  `ski_level_i` int DEFAULT NULL,
  `ski_level_a` int DEFAULT NULL,
  `veg_count` int DEFAULT NULL,
  `other` varchar(255) DEFAULT NULL,
  `date` date DEFAULT NULL,
  `num_of_hours` int DEFAULT NULL,
  `start_time` time DEFAULT NULL,
  `status` enum('confirmed','pending','cancelled') DEFAULT NULL,
  `first_name` varchar(255) DEFAULT NULL,
  `last_name` varchar(255) DEFAULT NULL,
  `phone_number` varchar(50) DEFAULT NULL,
  `date_of_birth` date DEFAULT NULL,
  `ski_level` varchar(50) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `is_vegetarian` tinyint(1) DEFAULT NULL,
  `allergies` varchar(255) DEFAULT NULL,
  `age_group` varchar(50) DEFAULT NULL,
  `participant_first_name` varchar(255) DEFAULT NULL,
  `participant_last_name` varchar(255) DEFAULT NULL,
  `participant_phone` varchar(50) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `user_id` (`user_id`),
  KEY `instructor_id` (`instructor_id`),
  KEY `service_id` (`service_id`),
  CONSTRAINT `bookings_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `bookings_ibfk_2` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`),
  CONSTRAINT `bookings_ibfk_3` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `reviews` (
  `id` int NOT NULL AUTO_INCREMENT,
  `booking_id` int NOT NULL,
  `user_id` int NOT NULL,
  `grade` enum('1','2','3','4','5') DEFAULT NULL,
  `note` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `booking_id` (`booking_id`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `reviews_ibfk_1` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`),
  CONSTRAINT `reviews_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO users (id, name, surname, licence, username, password, phone, role, created_at, email_verified, verification_token, reset_token, reset_expires, image_url) VALUES
 (1, 'Admin', 'Test', NULL, 'admin@legacy.test', '$2y$10$abcdefghijklmnopqrstuuJ9H1Bq0m7Hq1qkUdUu8yq1Yw0D0r9eW', '061000001', 'admin', '2025-04-06 22:54:07', 1, NULL, NULL, NULL, NULL),
 (2, 'Ina', 'Instruktor', 'U1', 'ina@legacy.test', '$2y$10$abcdefghijklmnopqrstuuJ9H1Bq0m7Hq1qkUdUu8yq1Yw0D0r9eW', '061000002', 'instructor', '2025-04-06 22:54:07', 1, NULL, NULL, NULL, 'https://example-bucket.fra1.digitaloceanspaces.com/instructors/instructor_2.jpg'),
 (3, 'Ivo', 'Instruktor', 'U2', 'ivo@legacy.test', '$2y$10$abcdefghijklmnopqrstuuJ9H1Bq0m7Hq1qkUdUu8yq1Yw0D0r9eW', '061000003', 'instructor', '2025-04-06 22:54:07', 1, NULL, NULL, NULL, NULL),
 (4, 'Uma', 'Korisnik', NULL, 'uma@legacy.test', '$2y$10$abcdefghijklmnopqrstuuJ9H1Bq0m7Hq1qkUdUu8yq1Yw0D0r9eW', '061000004', 'user', '2025-12-01 10:00:00', 1, NULL, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '2030-01-01 00:00:00', NULL),
 (5, 'Neva', 'Neverifikovana', NULL, 'neva@legacy.test', '$2y$10$abcdefghijklmnopqrstuuJ9H1Bq0m7Hq1qkUdUu8yq1Yw0D0r9eW', '061000005', 'user', '2025-12-02 10:00:00', 0, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', NULL, NULL, NULL),
 (6, 'System', 'Blocker', NULL, 'systemblocker@gmail.com', 'x', NULL, 'user', NULL, 1, NULL, NULL, NULL, NULL),
 (7, 'Stari', 'Korisnik', NULL, 'stari@legacy.test', '$2y$10$abcdefghijklmnopqrstuuJ9H1Bq0m7Hq1qkUdUu8yq1Yw0D0r9eW', '061000007', 'user', NULL, NULL, NULL, NULL, NULL, NULL);

INSERT INTO services (id, name, description, price) VALUES
 (82, '1 na 1', 'Privatni čas', 60),
 (83, '1 na 2', 'Dvije osobe', 80),
 (4, 'Ski Škola – sedmični program', 'Sedmica ski škole', 250);

INSERT INTO availabilitycalendar (id, instructor_id, date, status) VALUES
 (1, 2, '2026-01-10', 'active'),
 (2, 2, '2026-01-10', 'not_active'),
 (3, 3, '2026-01-10', 'active');

INSERT INTO bookings (id, user_id, instructor_id, service_id, session_type, week, date, num_of_hours, start_time, status,
                      first_name, last_name, phone_number, date_of_birth, ski_level, address, is_vegetarian, allergies,
                      participant_first_name, participant_last_name, participant_phone) VALUES
 (1, 4, 2, 82, 'Private_instruction', NULL, '2026-01-10', 2, '10:00:00', 'confirmed', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
 (2, 4, NULL, 4, 'Ski_school', 'sedmica_1', NULL, NULL, NULL, NULL, 'Dijete', 'Jedan', '+38761000004', '2016-05-05', 'početnik', 'Sarajevo', 1, 'nema', NULL, NULL, NULL),
 (3, 4, NULL, 4, 'Ski_school', 'week2', NULL, NULL, NULL, NULL, 'Dijete', 'Dva', '+38761000004', '2015-05-05', 'napredni', NULL, NULL, NULL, NULL, NULL, NULL),
 (4, 6, 2, 82, 'Private_instruction', NULL, '2026-02-01', 24, '00:00:00', 'cancelled', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
 (5, 6, 3, 82, 'Private_instruction', NULL, '2026-02-01', 24, '00:00:00', 'cancelled', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
 (6, 6, 2, 82, 'Private_instruction', NULL, '2026-02-02', 24, '00:00:00', 'cancelled', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
 (7, 1, 3, 83, 'Private_instruction', NULL, '2026-01-11', 1, '09:00:00', 'confirmed', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Telefonski', 'Klijent', '+38762000000');

INSERT INTO reviews (id, booking_id, user_id, grade, note) VALUES
 (1, 1, 4, '5', 'Super!'),
 (2, 2, 4, '4', 'Dobro');

SET FOREIGN_KEY_CHECKS = 1;
