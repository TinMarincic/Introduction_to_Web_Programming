# Deployment and maintenance

Everything runs on free plans. The order below avoids downtime: build the new setup next to DigitalOcean, test it,
then move the domain.

| Part | Service | Address |
|---|---|---|
| Frontend | Cloudflare Pages | `https://skiunisport.com` |
| API | Render free web service (Docker, Frankfurt) | `https://api.skiunisport.com` |
| Database | TiDB Cloud Starter (MySQL compatible) | private connection string |
| Photos and videos | Cloudflare R2 bucket with a custom domain | `https://media.skiunisport.com` |
| Email | Brevo transactional API | sender `@skiunisport.com` |
| Scheduled calls | cron-job.org | daily report and keep-alive |

## 1. Database (TiDB Cloud Starter)

1. Create a TiDB Cloud account and a **Starter** instance in **Frankfurt (eu-central-1)**.
2. Note the connection details (host, port 4000, user, password). TLS is required: the API uses
   `DB_SSL=1` with the system CA bundle.
3. Create a database named `unisport`.
4. Load the data:
   - **Moving from DigitalOcean:** dump the old database, migrate it on a local MySQL 8 with
     `php bin/migrate.php`, check the `KEPT` / `WARNING` lines, dump the migrated database and import that into
     TiDB. This way no `ALTER TABLE` runs on TiDB.
   - **Fresh install:** leave it empty. The API container runs the migrations when it starts.

Free quota per instance: 5 GiB row storage and 50 million Request Units a month. When the quota runs out TiDB
refuses new connections until the next month, so keep an eye on usage in the TiDB console.

## 2. Photos and videos (Cloudflare R2)

1. In the Cloudflare dashboard open R2 and create a bucket, for example `unisport-media`. R2 may ask for a payment
   method. The free allowance is 10 GB storage with free egress.
2. Bucket → Settings → Public access → **Custom domain** `media.skiunisport.com`.
3. R2 → Manage API tokens → create a token with **Object Read & Write** on this bucket only. Note the access key ID,
   secret and the S3 endpoint `https://<account-id>.r2.cloudflarestorage.com`.
4. Backend variables: `STORAGE_DRIVER=s3`, `S3_ENDPOINT`, `S3_REGION=auto`, `S3_BUCKET`, `S3_KEY`, `S3_SECRET`,
   `S3_PUBLIC_BASE_URL=https://media.skiunisport.com`, `S3_USE_PATH_STYLE=1`.
5. Gallery: upload the photos and videos from the admin panel (Admin panel → gallery on the home page), or put them
   under the `gallery/` prefix in the bucket.

## 3. Email (Brevo)

Render's free plan blocks SMTP ports, so the API sends email over Brevo's HTTPS API.

1. Create a Brevo account (free: 300 emails a day).
2. Senders, domains & dedicated IPs → **Domains** → add `skiunisport.com` and add the DNS records Brevo shows
   (DKIM, DMARC, verification code) in Cloudflare DNS.
3. Add a sender, for example `rezervacije@skiunisport.com`.
4. SMTP & API → API keys → create a key.
5. Backend variables: `MAIL_DRIVER=brevo`, `BREVO_API_KEY`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME`,
   `MAIL_ADMIN_ADDRESS` (where bookings, cancellations and contact messages go), `MAIL_REPLY_TO`.

## 4. API (Render)

1. New → Web Service → connect the GitHub repository. Branch: `main`. Root directory: `backend`.
   Runtime: Docker. Instance type: Free. Region: Frankfurt.
2. Health check path: `/health/ready`. It answers 503 while the production configuration is incomplete or the
   database cannot be reached, so a broken deploy never replaces the running one. (`/health` stays a liveness
   check without a database call, for the keep-alive job below.)
3. Environment variables: everything in `backend/.env.example`, with production values:
   - `APP_ENV=production`, `APP_DEBUG=0`, `TRUSTED_PROXY_HOPS=1`, `TIMEZONE=Europe/Sarajevo`
   - `FRONTEND_URL=https://skiunisport.com`
   - `CORS_ALLOWED_ORIGINS=https://skiunisport.com,https://www.skiunisport.com`
   - `JWT_SECRET`: at least 32 random bytes. Use Render's **Generate** button, or `openssl rand -base64 48`.
   - `CRON_SECRET`: at least 24 random characters (Generate, or `openssl rand -hex 24`).
   - `DB_*` from step 1 with `DB_SSL=1`, the storage variables from step 2 and the mail variables from step 3.
   - In production the API refuses to start serving (503) with development-only settings such as
     `MAIL_DRIVER=log`, `STORAGE_DRIVER=local` or `DB_SSL=0`. `ALLOW_INSECURE_CONFIG=1` overrides that for a short
     smoke test only; never leave it on.
4. Settings → Custom domains → `api.skiunisport.com`, then add the CNAME Render shows in Cloudflare DNS
   (DNS only, grey cloud).
5. Check `https://api.skiunisport.com/health` and `https://api.skiunisport.com/health/db`.
6. Client IP for rate limits: sign in as admin and open `GET /admin/diagnostics/request`. It shows the
   proxy headers Render sends. Set `CLIENT_IP_HEADER` to the header that holds the visitor's IP (for example
   `True-Client-IP` or `CF-Connecting-IP`) if there is one, otherwise set `TRUSTED_PROXY_HOPS` to the number of
   proxy addresses Render appends to `X-Forwarded-For`. Without this, all visitors can end up sharing one rate
   limit bucket.
7. Race check on TiDB: in the TiDB SQL editor, `SELECT @@tidb_txn_mode;` must be `pessimistic` (the default).
   Then run `backend/tests/staging/concurrency-check.mjs` against the deployed API (see `backend/README.md`):
   parallel bookings for the same slot must give exactly one success.

The free instance sleeps after 15 idle minutes and takes about a minute to wake up. The keep-alive job in step 6
prevents that. One always-on service uses about 744 of the 750 free instance hours a month, so don't add a second
free service to the same workspace.

## 5. Frontend (Cloudflare Pages)

1. Workers & Pages → Create → Pages → connect the GitHub repository.
2. Production branch: `main`. Framework preset: none. Root directory: `frontend`. Build command: empty.
   Build output directory: `.`
3. Custom domains: `skiunisport.com` and `www.skiunisport.com`. Cloudflare replaces the old DNS records that point
   to DigitalOcean.
4. `frontend/_headers` sets the security headers (CSP, HSTS and more). If the API or media address ever changes,
   update `connect-src`, `img-src` and `media-src` there and `frontend/js/config.js`.

## 6. Scheduled calls (cron-job.org)

| Job | Schedule | Request |
|---|---|---|
| Daily lesson report | every day 07:00, time zone Europe/Sarajevo | `POST https://api.skiunisport.com/cron/daily-report` with header `X-Cron-Secret: <CRON_SECRET>` |
| Keep-alive | every 10 minutes | `GET https://api.skiunisport.com/health` |

Turn on cron-job.org's **failure notifications** for the daily report. The call answers 502 when the email could
not be sent (calling it again sends it); a second call on the same day answers 200 with `already_sent: true` and
sends nothing. The same call also deletes never-verified customer accounts whose 48-hour verification link has
expired (their email and phone number can then be registered again), clears expired password-reset links and old
rate-limit rows. The JSON answer shows how many of each.

## Limits

Chosen so that a family booking several children never meets them, while one account or one address cannot
flood the inboxes or the Brevo quota (each booking or cancellation sends 2 emails). Numbers are constants in
`backend/src/Service/AuthService.php` and `backend/src/Service/BookingService.php`.

| What | Limit | Answer when exceeded |
|---|---|---|
| Failed logins, same email from the same IP | 10 per 15 minutes; a correct password clears it | 429 for that IP only |
| Failed logins, same email from all IPs together | 50 per hour | 429 for that address |
| Login attempts per IP (any email) | 10 per 15 minutes | 429 |
| Registrations per IP | 5 per hour and 10 per day | 429 |
| New bookings per account (private lessons and ski-school sign-ups together, only created ones count) | 20 per day | 429 |
| Booking attempts per account | 30 per hour | 429 |
| Cancellations per account | 10 per day | 429 |
| Active future private lessons per account | 6 | 409 `too_many_bookings` |
| Ski-school sign-ups per account and week | 6 | 409 `too_many_signups` |
| Active ski-school sign-ups per account, all weeks that have not ended | 12 | 409 `too_many_signups` |
| Same child (name + date of birth) twice in one week, same account | not allowed | 409 `already_signed_up` |
| Request body (all routes except the uploads) | 1 MB | 413 from Apache |
| Upload request (`POST /gallery`, `/instructors`, `/instructors/{id}/image`) | 52 MB; photos up to 10 MB and 24 MP, videos up to 50 MB | 413 / 400 per file |

Admins are exempt from the per-account booking and cancellation limits. Failed logins always take at least
400 ms, the same for known and unknown addresses.

## 7. After the move

- Test as a real user: register, verify the email, book, cancel, review, contact form, admin and instructor panels.
- Then delete the DigitalOcean database cluster, apps and Spaces bucket so nothing is billed any more.

## Maintenance

- **PHP security releases:** bump the image tag in `backend/Dockerfile` (`php:8.5.x-apache-trixie`). Render
  rebuilds on push.
- **Composer:** `composer update` and `composer audit` in `backend/` (GitHub Actions also runs `composer audit`).
- **Frontend libraries:** pinned in `frontend/vendor` (see `frontend/vendor/VERSIONS.md`).
- **Ski-school season:** admin panel → Škola skijanja → add the new weeks, deactivate the old ones.
- **Languages:** the API and the frontend can be deployed in either order: the API adds `users.locale` when the
  container starts, an older API ignores the `lang` field the pages send, and the new API treats requests without
  it as before (Bosnian). After renaming a service in the admin panel, add its English to
  `tools/pages/i18n/en.json` → `content` and run `node tools/build-pages.mjs`: that updates the English pages and
  `backend/src/I18n/content.en.json`, so deploy both.
- **CI:** `.github/workflows/ci.yml` runs the backend tests on PHP 8.5 + MySQL 8.4, builds the Docker image and
  runs the browser tests on every push.
