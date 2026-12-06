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
  Storage/           S3 client (SigV4), local storage, upload checks
bin/migrate.php      applies database migrations
bin/daily-report.php sends today's lesson report (CLI)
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

The local tests run on MySQL. To check the booking locks on the deployed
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

`/health` still answers 200 so the logs can be read. There are no built-in
fallback secrets. Production responses carry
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
3. Health check path: `/health`.
4. Migrations run automatically when the container starts
   (`RUN_MIGRATIONS=1`, the default). They are a no-op once the schema is
   current; if one fails the new deploy doesn't start and Render keeps the
   previous one running.
5. Custom domain `api.skiunisport.com` → CNAME to the Render hostname.
6. cron-job.org:
   - every day at 07:00 Europe/Sarajevo: `POST /cron/daily-report` with
     header `X-Cron-Secret: <CRON_SECRET>`;
   - every 10 minutes: `GET /health` (keeps the free instance awake; it
     sleeps after 15 idle minutes and takes about a minute to wake).

Notes:
- Render free services cannot send SMTP (ports 25/465/587 are blocked), so use
  `MAIL_DRIVER=brevo` with a verified skiunisport.com sender.
- The PHP image tag is pinned in the Dockerfile; bump it for PHP security
  releases (8.5.14 is planned for 17 December 2026).
- Composer packages are locked in `composer.lock`; run `composer audit`
  regularly where packagist is reachable.

## API overview

All responses are JSON. Errors look like `{"error": "<message>", "code": "<code>"}`.
Authenticated calls send `Authorization: Bearer <token>` from `POST /auth/login`.

| Who | Endpoints |
|---|---|
| Public | `GET /health`, `/health/db`, `/instructors`, `/instructors/available?date=`, `/availability/days?from=&to=`, `/instructors/{id}/busy?date=`, `/api/services`, `/reviews`, `/gallery`, `/ski-school/weeks`; `POST /auth/register`, `/auth/login`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password` |
| Signed in | `GET /me`, `/me/bookings`, `/me/can-review`; `POST /bookings`, `/bookings/ski-school`, `/reviews` (users), `/contact`; `DELETE /bookings/{id}` (own) |
| Instructor | `GET /me/instructor/summary`, `/me/instructor/bookings`, `/me/availability`; `POST /availability`; `PUT`/`DELETE /availability/{id}` (own) |
| Admin | `GET /admin/diagnostics/request`, `/admin/bookings/private`, `/admin/bookings/ski-school`, `/admin/blocked-dates`, `/admin/ski-school/weeks`, `/admin/instructors`; `DELETE /admin/bookings/range`, `/admin/blocked-dates/{date}`; weeks, services (`/api/services`), instructors (`/instructors`, `/instructors/{id}/image`), gallery and review management |
| Cron | `POST /cron/daily-report` with `X-Cron-Secret` |
