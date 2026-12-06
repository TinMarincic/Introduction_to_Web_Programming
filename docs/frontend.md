# UniSport frontend

Static single-page site (HTML, CSS, jQuery). No build step: the `frontend/` folder is exactly what gets deployed.
Paths in the table are relative to `frontend/` unless they start with `tests/` or `tools/` (repository root).

## Structure

| Path | What it is |
|---|---|
| `index.html` | Page shell: header, footer, one `<section id="view-NAME">` per page |
| `tpl/*.html` | Page templates, loaded by the router on first visit (plain HTML, no scripts) |
| `js/config.js` | API base URL (production `https://api.skiunisport.com/`, `http://localhost:8000/` on localhost) |
| `js/api.js`, `js/session.js`, `js/router.js`, `js/utils.js`, `js/ui.js`, `js/app.js` | API client, login session, hash router, helpers, page chrome, start-up |
| `js/pages/*.js` | One file per page (`onCreate` binds handlers once, `onReady` loads data on every visit) |
| `css/main.css`, `css/fonts.css` | Styles and self-hosted Roboto |
| `vendor/` | Self-hosted libraries, versions in `vendor/VERSIONS.md` |
| `_headers` | Cloudflare Pages security headers (CSP etc.) |
| `tools/optimize-media.sh` (repo root) | Re-compresses images/videos in `frontend/` (ImageMagick + ffmpeg) |
| `tests/frontend/` (repo root) | Playwright tests, outside the deployed folder |

Rules the code follows: every API value is escaped (`Utils.esc`) or set with `textContent`, URLs go through
`Utils.safeUrl`, no inline scripts or `onclick` attributes (the CSP forbids them), and nothing is loaded from a CDN.

## Behaviour worth knowing

- **Time zone.** All booking logic (today, bookable days, start times that are still open, the instructor's 14 days,
  the admin's closed days) uses Europe/Sarajevo, whatever the visitor's own time zone is (`js/utils.js`).
- **Calendar.** Days without a free instructor are disabled from `GET /availability/days`; if that call fails the
  calendar stays usable and the API decides.
- **Session.** Logging out, an expired session, or a logout in another tab reloads the page. A visitor who is sent
  to sign in comes back to the page they wanted. Instructors land on their panel.
- **Slow start.** The API on Render's free plan sleeps when idle. After 5 s of waiting every loading state and busy
  button shows "Server se pokreće, ovo može potrajati do minute…". Requests time out after 75 s (`js/config.js`).
- **Optional API fields.** The instructor panel and the admin's private bookings ("Vrsta") show `service_name`, and
  the visitor's booking cards show `participant_first_name` / `participant_last_name` / `participant_phone` and
  `week_start_date` / `week_end_date`. The pages also work when these are missing.
- **Gallery.** Items uploaded in the admin panel replace the built-in gallery in `assets/img/gallery/`; the built-in
  files are shown only while nothing is uploaded. The admin's upload sends one file per request, one after the
  other; the line under the form shows which file is being sent, then how many were stored and why each failed one
  was refused.
- **Cancelling.** A visitor's booking card has no cancel button once the lesson has started or the ski-school week
  has begun (Sarajevo time, same rule as the API); it says why and links to the contact page. The admin still gets
  the button. If the API refuses anyway (`booking_started`, or 404 because it was cancelled elsewhere), the message
  is shown and the list reloads.
- **Duplicate sign-up.** `409 already_signed_up` for a ski-school sign-up is shown under the form (`#submit-error`).
- **Limits.** A 429 shows "Previše pokušaja. Pokušajte ponovo za N minuta", or in hours when `Retry-After` is
  longer than 90 minutes (the daily booking and cancellation limits).
- **Phones.** Below 576 px the admin and instructor tables become cards (the nine-column ski-school sign-ups up to
  1199 px), and below 768 px the panel tabs wrap as pills. Touch targets are at least 44 px, including calendar days
  and the phone country list.
- **Unsaved changes.** A view can define `canLeave(target)` in `Router.define` (true, or a promise of true/false);
  the router asks it before any in-app navigation and "Odjava" asks it through `Router.confirmLeave`. The instructor
  panel uses it for unsaved availability changes; closing the tab gets the browser's own question (`beforeunload`).
- **Templates** are requested without `.html` (`tpl/<view>`), as Cloudflare Pages serves them; `tests/frontend/server.mjs`
  does the same and sends the `_headers` policy.
- **Unknown paths.** `404.html` is a static page (root-absolute asset paths, no scripts). Because it sits at the top
  level, Cloudflare Pages answers every unknown path, nested ones too, with it and status 404 instead of falling back
  to `index.html`; `tests/frontend/server.mjs` does the same. `index.html` uses root-absolute paths as well.
- **CSP.** `style-src 'self'` with `style-src-attr 'unsafe-inline'`; the reason is written in `frontend/_headers`.

## Run locally

```bash
cd tests/frontend
npm install
node server.mjs 5173            # serves frontend/ on http://127.0.0.1:5173 with the _headers CSP
```

The site talks to the API at `http://localhost:8000/` (start the backend as described in `backend/README.md`).
To use another local port: `localStorage.setItem("unisport.apiBase", "http://localhost:8080/")` in the browser console.

## Tests

```bash
cd tests/frontend
npm install
npx playwright test             # uses the installed Google Chrome (channel "chrome")
```

The tests mock the API in the browser (`tests/frontend/mock-api.mjs`, same shapes as the backend contract), so they need no
backend.

| Spec | Covers |
|---|---|
| `pages`, `auth`, `booking`, `panels`, `handlers` | Page loads, sign-in/registration/reset/verification, booking flows, admin and instructor panels, handlers firing once |
| `session` | Expiry, logout in another tab, return to the wanted page, retry after a failed page start |
| `time` | Sarajevo time for visitors in New York and Tokyo |
| `xss` | Hostile API values rendered as text in every view, with and without the CSP |
| `csp` | No CSP violations in any view or role, or in the calendar, phone input, lightbox, dialogs and toasts |
| `a11y` | axe-core on every page and on the booking states |
| `review-fixes` | One regression test per QA/UX and security review finding (ids in the test names) |
| `public-ux` | Public-pages UX review fixes (ids P1–P26): 404 page, mobile menu, touch sizes, phone numbers, home blocks |
| `backend-review` | Frontend side of the backend review fixes: no cancel button after the start, `booking_started`, `already_signed_up`, limits in hours, one file per gallery upload request |
| `staff-ux` | Staff UX review fixes (finding numbers in the test names): first-click save, sign-ups and private lessons layout, named cancellations, unsaved-changes guard, file pickers |
| `screens` | Full-page screenshots at 1280 px and 375 px in `tests/frontend/screens/` (git-ignored) |

### End-to-end against a real backend

`e2e/real-backend.spec.mjs` runs the main flows with no mocks: register → verify (link read from the backend's mail
log) → sign in → private lesson → my bookings → review → cancel, ski-school sign-up, admin panel (services, weeks,
closed days), instructor availability and password reset. Start the backend locally on port 8000 with the dev seed,
`MAIL_DRIVER=log` and `CORS_ALLOWED_ORIGINS=http://127.0.0.1:5173`, then:

```bash
E2E_MAIL_LOG=/path/to/mail.log E2E_MYSQL="mysql -h 127.0.0.1 -u root unisport" \
  npx playwright test --config playwright.e2e.config.mjs
```

`E2E_MYSQL` is optional: a command that runs SQL from stdin on the backend's database. The test uses it to move a
lesson into the past, because reviews open only after a lesson has taken place; without it the review step is
skipped. Registrations are limited per IP (5 per hour, 10 per day), so empty the `rate_limits` table between
repeated runs.

## Deploy (Cloudflare Pages)

- Framework preset: none. Root directory: `frontend`. Build command: none. Build output directory: `.`
  (tests and tools live outside `frontend/`, so nothing extra gets published).
- Custom domain: `skiunisport.com` (and `www`).
- Uploaded photos and videos are served from the R2 bucket's custom domain `https://media.skiunisport.com`, which
  `_headers` allows in the CSP. If you ever serve media from another address, update `img-src`/`media-src` there.
