-- Development / test data only. NEVER load this into production.
-- Every person here is fictional. Passwords (dev only):
--   admin@unisport.test       DevAdmin#2026
--   *.instruktor@unisport.test DevInstructor#2026
--   korisnik1@unisport.test, korisnik2@unisport.test, korisnik3@unisport.test  DevUser#2026
-- Run after bin/migrate.php on an empty database.

SET NAMES utf8mb4;

INSERT INTO users (id, name, surname, licence, username, password, phone, role, email_verified) VALUES
  (1, "Admin", "Unisport", NULL, "admin@unisport.test", "$2y$10$cpp0JgDzKGjvdxaOEmqjHe.5dQDh8H7tQWbmdVqCF3ar07NfRfEUO", "+387 61 000 001", "admin", 1),
  (2, "Ana", "Primjer", "U2", "ana.instruktor@unisport.test", "$2y$10$.65VB7M4tWw4T0a2XTeDBuJBLiC8.3EMyMpqYRHq8KBn22MTluzOS", "+387 61 000 002", "instructor", 1),
  (3, "Marko", "Uzorak", "U1", "marko.instruktor@unisport.test", "$2y$10$.65VB7M4tWw4T0a2XTeDBuJBLiC8.3EMyMpqYRHq8KBn22MTluzOS", "+387 61 000 003", "instructor", 1),
  (4, "Lejla", "Testna", "U1", "lejla.instruktor@unisport.test", "$2y$10$.65VB7M4tWw4T0a2XTeDBuJBLiC8.3EMyMpqYRHq8KBn22MTluzOS", "+387 61 000 004", "instructor", 1),
  (5, "Korisnik", "Jedan", NULL, "korisnik1@unisport.test", "$2y$10$t2pHCWxjz3y4NzbS9Uc41OxZbr3831O0DYMCwcNVkwKQGrwOC5qve", "+387 61 100 001", "user", 1),
  (6, "Korisnik", "Dva", NULL, "korisnik2@unisport.test", "$2y$10$t2pHCWxjz3y4NzbS9Uc41OxZbr3831O0DYMCwcNVkwKQGrwOC5qve", "+387 61 100 002", "user", 1),
  (7, "Korisnik", "Tri", NULL, "korisnik3@unisport.test", "$2y$10$t2pHCWxjz3y4NzbS9Uc41OxZbr3831O0DYMCwcNVkwKQGrwOC5qve", "+387 61 100 003", "user", 1);

INSERT INTO services (id, name, description, price, category) VALUES
  (1, "1 na 1", "Privatni čas: jedan instruktor, jedan polaznik.", 60, "private_instruction"),
  (2, "1 na 2", "Privatni čas za dvije osobe.", 80, "private_instruction"),
  (3, "1 na 3", "Privatni čas za tri osobe.", 100, "private_instruction"),
  (4, "Ski škola za početnike", "Sedmična ski škola, ponedjeljak–petak.", 560, "ski_school"),
  (5, "Ski škola za napredne", "Sedmična ski škola, ponedjeljak–petak.", 630, "ski_school");
UPDATE services SET ski_level = "početnik" WHERE id = 4;
UPDATE services SET ski_level = "napredni" WHERE id = 5;

-- Each instructor is available on the next 14 days.
INSERT INTO availabilitycalendar (instructor_id, date, status)
SELECT i.id, DATE_ADD(CURDATE(), INTERVAL d.n DAY), "active"
FROM (SELECT 2 AS id UNION ALL SELECT 3 UNION ALL SELECT 4) i
CROSS JOIN (SELECT 0 AS n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6
            UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13) d;

INSERT INTO reviews (user_id, grade, note) VALUES
  (5, "5", "Odlično iskustvo, preporučujem!"),
  (6, "4", "Vrlo dobri instruktori.");
