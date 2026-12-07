# UniSport frontend

Static single-page site (HTML, CSS, jQuery). No build step on the host: the `frontend/` folder is exactly what gets
deployed. The public pages are generated HTML files that are committed (see [Pages and URLs](#pages-and-urls)).
Paths in the table are relative to `frontend/` unless they start with `tests/` or `tools/` (repository root).

## Structure

| Path | What it is |
|---|---|
| `index.html`, `<slug>/index.html` | **Generated** public pages (home, `o-nama/`, `tim/`, `usluge/`, `recenzije/`, `kontakt/`, `rezervacija/`, `en/`): the shell with that page's head and template filled in |
| `sitemap.xml` | **Generated**: the public pages with `lastmod` |
| `robots.txt` | Allows everything, points to the sitemap |
| `tpl/*.html` | Page templates (plain HTML, no scripts): inlined into their own generated page, fetched by the router for the other views |
| `tools/pages/shell.html` (repo root) | The one page shell: header, footer, one `<section id="view-NAME">` per view. Not deployed |
| `tools/build-pages.mjs` (repo root) | Page table (URL, title, description, Open Graph image) and the generator of the files marked generated |
| `js/config.js` | API base URL (production `https://api.skiunisport.com/`, `http://localhost:8000/` on localhost) |
| `js/api.js`, `js/session.js`, `js/router.js`, `js/utils.js`, `js/ui.js`, `js/app.js` | API client, login session, router (paths and hash routes), helpers, page chrome, start-up |
| `js/pages/*.js` | One file per page (`onCreate` binds handlers once, `onReady` loads data on every visit) |
| `css/main.css`, `css/fonts.css` | Styles and self-hosted Roboto |
| `vendor/` | Self-hosted libraries, versions in `vendor/VERSIONS.md` |
| `_headers` | Cloudflare Pages security headers (CSP etc.) |
| `tools/optimize-media.sh` (repo root) | Re-compresses images/videos in `frontend/` (ImageMagick + ffmpeg) |
| `tests/frontend/` (repo root) | Playwright tests, outside the deployed folder |

Rules the code follows: every API value is escaped (`Utils.esc`) or set with `textContent`, URLs go through
`Utils.safeUrl`, no inline scripts or `onclick` attributes (the CSP forbids them), and nothing is loaded from a CDN.
Asset paths are root-absolute (`/assets/…`, `/vendor/…`) because the same scripts and templates run under
`/usluge/` and the other page folders; `Utils.safeUrl` resolves relative API paths from the site root.

## Pages and URLs

| URL | View | Notes |
|---|---|---|
| `/` | `home` | `frontend/index.html`; also the page every hash route at the root runs on |
| `/o-nama/`, `/tim/`, `/usluge/`, `/recenzije/`, `/kontakt/`, `/rezervacija/` | `about`, `team`, `services`, `reviews`, `contact`, `booking` | `frontend/<slug>/index.html` |
| `/en/` | `en` | English landing page for visitors from abroad (`tpl/en.html`, `js/pages/en.js`); only its content is English, the shared header and footer stay Bosnian (`lang="bs"` on them) |
| `/#sign_in`, `/#register`, `/#forgot_password`, `/#reset_password`, `/#verify_email/…`, `/#admin_panel`, `/#instructor_panel` | sign-in, staff and e-mailed links | hash routes at the root only; not in the sitemap |

- **Generated pages.** `node tools/build-pages.mjs` writes each public page from `tools/pages/shell.html` (the only
  copy of the header, footer and script list) and `frontend/tpl/<view>.html`: its own `<title>`, description,
  canonical URL, Open Graph/Twitter tags and JSON-LD, and its template already inside its section
  (`class="is-active" data-inlined`), so the content is in the raw HTML. It also writes `sitemap.xml` (a page's
  `lastmod` changes only when its generated HTML changes). Cloudflare Pages has no build step, so **commit the
  generated files**; `tests/frontend/specs/seo.spec.mjs` fails when they differ from what the script writes
  (`node tools/build-pages.mjs --check` shows which). Never edit `frontend/index.html` or `frontend/<slug>/index.html`
  by hand: change the shell, a template or the page table and run the script.
- **Languages.** The page table has `lang` (default `bs`) and `locale` (default `bs_BA`) per page: `/en/` is
  generated with `<html lang="en">` and `og:locale` `en_GB`. `/` and `/en/` are the two language versions of the home
  page (`hreflang` in the table): both have `<link rel="alternate" hreflang>` for `bs` (`/`), `en` (`/en/`) and
  `x-default` (`/`); no other page has alternates. The footer links to `/en/` ("English") and the English page links
  back to `/` ("Bosanski"); there is no language switcher. The English page's prices come from `GET api/services`
  as on the home page (lowest price per kind, "from 60 KM per hour"); the block stays hidden while loading, when
  empty and on an error.
- **Router.** Every public section carries `data-path`, `data-title`, `data-description` and `data-lang` (and
  `data-hreflang` on `/` and `/en/`); the router sets `<html lang>` and adds or removes the hreflang links to match
  the generated page when it switches views. On load the path picks
  the view, unless there is a hash: old and e-mailed hash links (`#services`, `#booking/type=skiSchool`,
  `#reset_password/token=…&email=…`) work on every page. A public view is always shown at its own path (`/#about` and
  `/usluge/#about` become `/o-nama/`) and every other view at `/#view`; parameters go to the view and are removed from
  the address bar, as before. Links to views (`href="/usluge/"`, `"/#sign_in"`, `"#booking/instructor=6"`) are
  handled with `history.pushState` without a page load; the router updates the title, description, canonical and
  `og:url`. Ctrl/Cmd-click and middle click open the real URL in a new tab.
- **Structured data.** The home, contact and English pages describe the school (`SportsActivityLocation`: name,
  logo, both phone numbers, e-mail, address and social links as in the footer, coordinates from the contact page's
  map embed; on the English page with an English `description`);
  the other pages have a `BreadcrumbList`; the home page also has `WebSite`. No review or rating markup. A
  `<script type="application/ld+json">` block is data, not a script, so the CSP does not block it.
- **Search engines.** `robots.txt` allows everything; templates are fetched by Googlebot to render views but are sent
  with `X-Robots-Tag: noindex` (`_headers`, `/tpl/*`), and `404.html` is `noindex`.
- **Add a public page:** add its template `frontend/tpl/<view>.html` and a `<section id="view-<view>"
  data-template="/tpl/<view>"></section>` in `tools/pages/shell.html`, `Router.define` it in `js/app.js` (and its
  script in the shell), add a row to `PAGES` in `tools/build-pages.mjs` (path with trailing slash, title at most 60
  characters, description at most 155; `lang`/`locale` if it is not Bosnian), link it with its path (`href="/<slug>/"`), run `node tools/build-pages.mjs`,
  add the new path to `EXPECTED` in `seo.spec.mjs` and commit `frontend/<slug>/` with the rest.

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
  does the same, serves a folder's page at `/<slug>/` (redirecting `/<slug>` and `/<slug>/index.html` there, as
  Cloudflare Pages does) and sends the headers of every matching `_headers` rule.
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
| `seo` | Generated pages up to date; each page's raw HTML (one h1, content, title, description, canonical, Open Graph, JSON-LD); sitemap, robots and `X-Robots-Tag` on templates; links between pages; client-side navigation, back/forward, old hash and e-mailed links on any page; no CSP violations |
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
