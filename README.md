# UniSport – ski school booking site

Website of Škola skijanja Unisport, Bjelašnica: https://skiunisport.com

Visitors see the school, instructors, prices, reviews and a gallery. Registered customers book private lessons with
an instructor or sign children up for the January ski school. Instructors manage their availability, and the admin
manages bookings, prices, instructors, ski-school weeks, closed days and the gallery.

## Layout

| Folder | What it is | Docs |
|---|---|---|
| `frontend/` | Static site (HTML, CSS, jQuery). Deployed as is, no build step | [docs/frontend.md](docs/frontend.md) |
| `backend/` | PHP 8.5 REST API (FlightPHP), Docker image | [backend/README.md](backend/README.md) |
| `tests/frontend/` | Playwright browser tests for the frontend | [docs/frontend.md](docs/frontend.md) |
| `backend/tests/` | API, migration and S3 client tests | [backend/README.md](backend/README.md) |
| `tools/` | Media optimisation script | |
| `docs/` | Deployment and maintenance notes | [docs/deployment.md](docs/deployment.md) |

## Hosting (all on free plans)

| Part | Service |
|---|---|
| Frontend | Cloudflare Pages (`skiunisport.com`) |
| API | Render free web service, Docker, Frankfurt (`api.skiunisport.com`) |
| Database | TiDB Cloud Starter (MySQL compatible) |
| Photos and videos | Cloudflare R2 (`media.skiunisport.com`) |
| Email | Brevo transactional email API |
| Daily report and keep-alive | cron-job.org |

The step-by-step setup is in [docs/deployment.md](docs/deployment.md).

## Quick start (local)

```bash
# API (needs PHP 8.3+, Composer, MySQL 8)
cd backend && composer install && cp .env.example .env   # fill in DB_* and JWT_SECRET
php bin/migrate.php && php -S 127.0.0.1:8000 tests/router.php

# Site (needs Node 20+)
cd tests/frontend && npm install && node server.mjs 5173  # http://127.0.0.1:5173
```

## Security notes

- Secrets live only in environment variables (`backend/.env` locally, Render settings in production). Never commit
  `.env` files or database dumps; `.gitignore` blocks the usual names.
- The old history of this repository contains Gmail app passwords and a local database password from before
  December 2026. They have been revoked; do not reuse them.
