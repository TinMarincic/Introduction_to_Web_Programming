# UniSport backend

REST API for the UniSport ski school site (skiunisport.com): accounts, private
lessons, ski school sign-ups, reviews, instructor and admin panels.

PHP 8.3+ (production image: PHP 8.5), [FlightPHP](https://docs.flightphp.com/),
MySQL 8 or TiDB Cloud (MySQL-compatible), any S3-compatible bucket for photos.

```
public/index.php     the only web-reachable file (front controller)
src/                 application code (namespace UniSport\)
  Routes/            endpoint definitions, grouped by who may call them
  Service/           business rules (bookings, auth, media, report)
  Dao/               SQL, always with explicit column lists
  Security/          JWT, current user, rate limiting, one-time tokens
  Http/              input validation, JSON errors, CORS
  Mail/              Brevo API / SMTP / log mailers and all email texts
  I18n/              customers' email language (Locale), t() and the English texts
  Storage/           S3 client (SigV4), local storage, upload checks
bin/migrate.php      applies database migrations
bin/daily-report.php sends the daily report (CLI, once per date; --force resends)
database/            migrations, generated schema.sql, fake dev seed
docker/              Apache, PHP and entrypoint config for the image
tests/               API, migration and config tests (Node) + PHP unit tests
```

## Run it locally

You need PHP 8.3+ with `pdo_mysql`, `gd`, `curl`, `fileinfo`, Composer, a
MySQL 8 server and Node 20+ (for the tests).

```bash
cd backend
composer install
cp .env.example .env          # then fill in DB_* and a JWT_SECRET
mysql -u root -e "CREATE DATABASE unisport CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
php bin/migrate.php           # creates/updates the schema
mysql -u root unisport < database/seed.dev.sql   # optional fake data (never in production)
php -S 127.0.0.1:8000 tests/router.php
curl http://127.0.0.1:8000/health
```

`tests/router.php` makes PHP's built-in server behave like `public/.htaccess`
and, with `STORAGE_DRIVER=local`, serves uploaded files under `/media/`.
The dev seed accounts and passwords are listed at the top of
`database/seed.dev.sql`.

## Tests

```bash
cd backend/tests
npm install
npm test                      # API, migration, S3 client and config tests
cd .. && php tests/php/run.php   # unit tests: SigV4 vectors, JWT, client IP, keys, config
```

The API tests create their own databases (`unisport_t_*`) and start the app on
random ports. Settings: `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`
(needs CREATE/DROP on `unisport_t_%`), `TEST_DB_PASSWORD`, `TEST_PHP`.
Set `KEEP_TEST_DB=1` to keep the databases for inspection.

The local tests run on MySQL. They also run against a throwaway local TiDB
(`docker run -d --name unisport-test-tidb -p 127.0.0.1:4001:4000 pingcap/tidb`,
then `TEST_DB_PORT=4001 TEST_DB_USER=root TEST_DB_PASSWORD= npm test`). Four
tests fail there for reasons of the test setup, not the app: TiDB reports
`int(11)` where `schema.sql` has `int`, the dev seed's `CURDATE()` uses the
container's UTC date (between midnight and 01:00/02:00 Sarajevo time), and the
`ALLOW_INSECURE_CONFIG` test needs a non-empty DB password.

To check the booking locks on the deployed
stack (Render + TiDB), run `tests/staging/concurrency-check.mjs` against a
staging API with two test accounts (instructions at the top of the file). It
fires parallel identical bookings and ski-school sign-ups and reports how many
succeeded (expected: exactly 1, and exactly the capacity), then cleans up.

## Database

- `php bin/migrate.php` applies every file in `database/migrations/` once and
  records it in `schema_migrations`. Each migration checks the current
  structure first, so running it again (or after an interruption) is safe.
- The first migration upgrades the 2025/26 production database in place and
  never deletes personal data: see the comment at the top of
  `database/migrations/2026_12_01_000001_v2_schema.php` and its output.
- `database/schema.sql` is generated, not hand-written:
  `bin/dump-schema.sh <fresh_db> -u root` after migrating an empty database.

Moving the production data:

```bash
mysqldump ... old_db > prod.sql                 # from DigitalOcean
mysql --ssl-mode=VERIFY_IDENTITY ... new_db < prod.sql   # into TiDB/MySQL
DB_*=... php bin/migrate.php                    # read the printed log
```

Read the migration log: lines starting with `KEPT` or `WARNING` need a
decision. Checks in `database/ensure/` run on every migrate (they are not
recorded): two accounts with the same email keep the unique email index from
being added, and every run prints a `WARNING` with the address and the user
ids until the accounts are merged or renamed; the next run then adds it.

## Configuration

Every setting is an environment variable; `.env.example` documents all of them.
With `APP_ENV=production` the API answers 503 (and logs why) when:

- `JWT_SECRET` (32+ bytes), `CRON_SECRET` (24+ chars), `DB_*`,
  `CORS_ALLOWED_ORIGINS` or `FRONTEND_URL` is missing;
- the mail driver is not fully configured (`brevo`: `BREVO_API_KEY`,
  `MAIL_FROM_ADDRESS`; `smtp`: `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD`,
  `MAIL_FROM_ADDRESS`), or storage (`s3`: `S3_*`) is incomplete;
- a development driver is used (`MAIL_DRIVER=log|null`,
  `STORAGE_DRIVER=local|null`) or the database connection is not TLS with
  certificate verification (`DB_SSL=1`, `DB_SSL_VERIFY=1`), unless
  `ALLOW_INSECURE_CONFIG=1` (off by default; only for a short smoke test).

`/health` still answers 200 so the logs can be read; `/health/ready` answers 503
(`{"status":"not_ready","config":false,...}`) so a misconfigured deploy never
goes live. There are no built-in fallback secrets. Production responses carry
`Strict-Transport-Security: max-age=31536000; includeSubDomains`.

Emails are queued during a request and sent after the response has been
delivered (`src/Http/Deferred.php`), so response times do not depend on the
mail provider and do not reveal whether an account exists. Only the contact
form (the user is told if sending failed) and the daily report send
immediately. mod_deflate is disabled in the image so the response is not held
back until the emails are out.

### Client IP (rate limits)

Rate limits are per client IP (IPv6: per /64) and per account/email. The
client IP comes from `CLIENT_IP_HEADER` if set (a header the platform
overwrites, e.g. `True-Client-IP` or `CF-Connecting-IP`), otherwise from
`X-Forwarded-For` with `TRUSTED_PROXY_HOPS` proxies (Render: 1), otherwise the
connection address. After deploying, sign in as admin and open
`GET /admin/diagnostics/request`: it shows `remote_addr`, `x_forwarded_for`,
`x_real_ip`, `cf_connecting_ip`, `true_client_ip`, `forwarded` and the
resolved `client_ip` (no other headers). Compare with your real address and
adjust the two settings.

## Deploy on Render (free web service)

1. New → Web Service → connect the GitHub repo. Root directory: `backend`.
   Runtime: Docker (uses `backend/Dockerfile`). Instance type: Free.
   Region: Frankfurt.
2. Environment: set the variables from `.env.example` with production values:
   `APP_ENV=production`, `TRUSTED_PROXY_HOPS=1`, `DB_SSL=1`,
   `MAIL_DRIVER=brevo`, `STORAGE_DRIVER=s3`, plus all secrets.
3. Health check path: `/health/ready` (503 while the production configuration
   is incomplete or the database is unreachable, so Render keeps the previous
   deploy). `/health` stays a plain liveness check without a database call,
   used by the keep-alive job.
4. Migrations run automatically when the container starts
   (`RUN_MIGRATIONS=1`, the default). They are a no-op once the schema is
   current; if one fails the new deploy doesn't start and Render keeps the
   previous one running.
5. Custom domain `api.skiunisport.com` → CNAME to the Render hostname.
6. cron-job.org:
   - every day at 07:00 Europe/Sarajevo: `POST /cron/daily-report` with
     header `X-Cron-Secret: <CRON_SECRET>`. Turn on cron-job.org's failure
     notifications: the call answers 502 when the report email could not be
     sent (a retry then sends it), and 200 `already_sent` when it already
     went out that day;
   - every 10 minutes: `GET /health` (keeps the free instance awake; it
     sleeps after 15 idle minutes and takes about a minute to wake).

Notes:
- Render free services cannot send SMTP (ports 25/465/587 are blocked), so use
  `MAIL_DRIVER=brevo` with a verified skiunisport.com sender.
- The PHP image tag is pinned in the Dockerfile; bump it for PHP security
  releases (8.5.14 is planned for 17 December 2026).
- Composer packages are locked in `composer.lock`; run `composer audit`
  regularly where packagist is reachable.

## Languages (customers' emails)

The site is Bosnian (`/…`) and English (`/en/…`). The API itself answers in
Bosnian with stable `code`s (the English pages translate them); only the
emails to customers follow the customer's language.

- **`users.locale`** (`'bs'` or `'en'`, NOT NULL, default `'bs'`; migration
  `2026_12_07_000001_users_locale.php`). Accounts from before it, staff
  accounts and accounts made by older pages are `'bs'`. It is never in an API
  response.
- **`lang`** in the request body (`"bs"` / `"en"`, the page's language) on
  `POST /auth/register`, `/auth/forgot-password`, `/auth/resend-verification`,
  `/bookings`, `/bookings/ski-school` and `/contact`. Missing or empty: as if
  it was not sent (older pages keep working exactly as before). Any value
  other than `"en"` counts as `"bs"`; it is never an error
  (`UniSport\I18n\Locale::fromRequest`).
- **When the locale is stored:** registration stores the `lang` it was sent
  from. After that, the language the customer last used on a signed-in write
  wins: a booking, a ski-school sign-up or a contact message with `lang`
  sets the account's locale (`Locale::remember`). Requests without a token
  (forgot password, resend verification, a registration with an address that
  already has an account) never change it, since anyone can send them for
  any address. Staff accounts are never changed.
- **Which language an email uses:** a request that carries `lang` (register,
  forgot password, resend verification, bookings) uses it for its own email;
  otherwise the stored locale. A cancellation by the admin (one booking, or
  closing days) uses each customer's stored locale.
- **Translated (customers):** verification, password reset, "you already have
  an account", private-lesson confirmation, ski-school confirmation, a
  booking cancelled by the admin, bookings cancelled because the admin closed
  the day. A customer cancelling their own booking gets no email (only the
  instructor and the school inbox are told), as before.
- **Bosnian only:** emails to instructors, to the school inbox (new ski-school
  sign-up, a customer cancelled, the contact form: it says "Poslano s engleske
  verzije stranice." when the message came from an English page) and the
  daily report.
- **An English email** is English only: subject, both the HTML and the text
  part, the signature "Unisport Ski School", links to the English pages
  (`FRONTEND_URL/en/#verify_email/token=…`,
  `FRONTEND_URL/en/#reset_password/token=…&email=…` with the same encoding as
  the Bosnian links, `/en/#booking`, `/en/#forgot_password`), dates like the
  site's ("Mon 7 Dec 2026", a week "4–8 January 2027", 24-hour times), prices
  "120 KM", in the site's words (booking, sign in, lesson, instructor,
  student, ski school).
- **A Bosnian email** (every `bs` account, every request without `lang`) is
  byte for byte the email from before English emails: each customer email
  runs the unchanged code (Bosnian with an English summary) unless the
  locale is `en`. `tests/php/EmailsGoldenTest.php` renders every email
  (customers, instructors, school inbox, daily report) with fixed inputs and
  compares subject, HTML and text with `tests/fixtures/emails-golden.json`,
  which was generated from `origin/main` (afbbbd4). To regenerate it (only
  from the code that is live), follow the comment at the top of
  `tests/php/golden/emails.php`.
- **Where the English texts are:** the English branch of each customer email
  in `src/Mail/Emails.php` is one template written with its Bosnian texts;
  each text goes through `tx()` / `p()` (`UniSport\I18n\Translator`, the
  same idea as `I18n.t` on the site). The English is in `src/I18n/en.php`,
  keyed by the Bosnian text. `tests/php/I18nTest.php` fails when a text has
  no English entry, an entry is unused, its `{placeholders}` differ or it
  contains Bosnian letters.
- **Admin-entered content** (service names such as "1 na 2" or "Ski Škola za
  Početnike") reads exactly as on the English pages: known texts from
  `tools/pages/i18n/en.json` → `content` (the site's one dictionary), which
  `node tools/build-pages.mjs` (repository root) copies to
  `src/I18n/content.en.json` (generated, committed, shipped in the image;
  `build-pages.mjs --check`, the frontend's `seo.spec.mjs` and
  `tests/php/I18nTest.php` fail when the copy is out of date); otherwise
  "1 na 1" → "1 person", "1 na N" → "N people", "A na B" → "A to B",
  "Termini:" → "Dates:", anything else as entered. `Translator::content`
  mirrors `I18n.content` in `frontend/js/utils.js`;
  `tests/content-parity.test.mjs` runs both (the frontend's own files in a
  Node VM, the PHP in a PHP process) on the production names, every
  `content` key and edge cases, and fails on any difference. Ski-school
  levels come from `ski_level` (Beginner / Advanced, as on the site).

## Booking rules, limits and the daily cron

- **Cancelling** keeps the booking row: `status = 'cancelled'`, `cancelled_at`,
  `cancelled_by` (account id). Every list, count and check ignores cancelled
  rows. A customer can cancel a private lesson only before its start time and
  a ski-school sign-up only before the week's first day (`409 booking_started`
  afterwards); the admin can always cancel. Two simultaneous cancels change
  the row once, and only that request sends the emails.
- **Reviews** need a booking that is not cancelled and has started (lesson
  date and start time reached, or the ski-school week begun). Since customers
  cannot cancel a started booking, a review always belongs to someone who was
  booked when the lesson took place.
- **Duplicate sign-ups:** the same account signing up the same child (first
  name, last name, date of birth; case-insensitive) for the same week gets
  `409 already_signed_up`.
- **Limits** (all numbers in `docs/deployment.md`, "Limits"): failed logins
  per email and IP plus a per-email backstop, registrations per IP per hour and
  day, new bookings and cancellations per account and day, active ski-school
  sign-ups per account. Over a limit the API answers `429 rate_limited` with
  `Retry-After`; caps on what one account may hold answer `409`
  (`too_many_bookings`, `too_many_signups`). Admins are exempt from the
  booking caps.
- **Daily cron** (`POST /cron/daily-report`): first housekeeping (deletes
  never-verified customer accounts whose verification link expired, which
  frees their email and phone; clears expired reset tokens; deletes old
  `rate_limits` rows), then the report: once per date (`report_runs`), also on
  days without lessons ("Danas nema privatnih časova."), with a section for
  the ski-school weeks running or starting within 7 days. 502 when the email
  fails. The response holds only counts.
- **Request bodies:** Apache refuses bodies over 1 MB (413) before PHP runs,
  except `POST /gallery`, `POST /instructors` and
  `POST /instructors/{id}/image` (52 MB). Photos over 24 MP are refused; the
  frontend uploads gallery files one per request.

## API overview

All responses are JSON. Errors look like `{"error": "<message>", "code": "<code>"}`.
Authenticated calls send `Authorization: Bearer <token>` from `POST /auth/login`.

| Who | Endpoints |
|---|---|
| Public | `GET /health`, `/health/ready`, `/health/db`, `/instructors`, `/instructors/available?date=`, `/availability/days?from=&to=`, `/instructors/{id}/busy?date=`, `/api/services`, `/reviews`, `/gallery`, `/ski-school/weeks`; `POST /auth/register`, `/auth/login`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password` |
| Signed in | `GET /me`, `/me/bookings`, `/me/can-review`; `POST /bookings`, `/bookings/ski-school`, `/reviews` (users), `/contact`; `DELETE /bookings/{id}` (own) |
| Instructor | `GET /me/instructor/summary`, `/me/instructor/bookings`, `/me/availability`; `POST /availability`; `PUT`/`DELETE /availability/{id}` (own) |
| Admin | `GET /admin/diagnostics/request`, `/admin/bookings/private`, `/admin/bookings/ski-school`, `/admin/blocked-dates`, `/admin/ski-school/weeks`, `/admin/instructors`; `DELETE /admin/bookings/range`, `/admin/blocked-dates/{date}`; weeks, services (`/api/services`), instructors (`/instructors`, `/instructors/{id}/image`), gallery and review management |
| Cron | `POST /cron/daily-report` with `X-Cron-Secret` |
