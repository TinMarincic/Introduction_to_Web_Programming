# UniSport frontend

Static single-page site (HTML, CSS, jQuery). No build step on the host: the `frontend/` folder is exactly what gets
deployed. The public pages are generated HTML files that are committed (see [Pages and URLs](#pages-and-urls)).
The site is in Bosnian (default) and English (under `/en/`, see [Languages](#languages)); the staff panels are Bosnian only.
Paths in the table are relative to `frontend/` unless they start with `tests/` or `tools/` (repository root).

## Structure

| Path | What it is |
|---|---|
| `index.html`, `<slug>/index.html` | **Generated** Bosnian public pages (home, `o-nama/`, `tim/`, `usluge/`, `recenzije/`, `kontakt/`, `rezervacija/`): the shell with that page's head and template filled in |
| `en/index.html`, `en/<slug>/index.html` | **Generated** English public pages (`en/`, `en/about/`, `en/team/`, `en/services/`, `en/reviews/`, `en/contact/`, `en/booking/`) |
| `tpl/en/*.html` | **Generated** English templates (translations of `tpl/*.html`) |
| `js/i18n/en.js` | **Generated** English texts for the scripts |
| `sitemap.xml` | **Generated**: the 14 public pages with `lastmod` and their hreflang alternates |
| `robots.txt` | Allows everything, points to the sitemap |
| `tpl/*.html` | Page templates in Bosnian (plain HTML, no scripts): inlined into their own generated page, fetched by the router for the other views; the source of the English ones |
| `tools/pages/shell.html` (repo root) | The one page shell: header, footer, one `<section id="view-NAME">` per view. Not deployed |
| `tools/build-pages.mjs` (repo root) | Page table (URLs, titles, descriptions per language) and the generator of the files marked generated |
| `tools/i18n.mjs` (repo root) | Finds the texts in the Bosnian markup and puts in their English translations |
| `tools/pages/i18n/en.json` (repo root) | The English dictionary: markup texts, script texts, API messages, admin-entered content |
| `backend/src/I18n/content.en.json` (repo root) | **Generated** copy of `en.json` → `content` for the backend's English e-mails |
| `js/config.js` | API base URL (production `https://api.skiunisport.com/`, `http://localhost:8000/` on localhost) |
| `js/api.js`, `js/session.js`, `js/router.js`, `js/utils.js`, `js/ui.js`, `js/app.js` | API client, login session, router (paths and hash routes), helpers, page chrome, start-up |
| `js/pages/*.js` | One file per page (`onCreate` binds handlers once, `onReady` loads data on every visit) |
| `css/main.css`, `css/fonts.css` | Styles and self-hosted Roboto |
| `vendor/` | Self-hosted libraries, versions in `vendor/VERSIONS.md` |
| `_headers` | Cloudflare Pages security headers (CSP etc.) |
| `favicon.ico`, `icon-96.png`, `icon-192.png`, `apple-touch-icon.png` | Site icons: the ICO holds 16, 32 and 48 px; `icon-192.png` is also the logo in the JSON-LD; the touch icon is the badge on white (180 px) |
| `assets/img/share/unisport-share.jpg` | Link-preview image (`og:image`, 1200×630) of every page |
| `tools/icons/build-icons.mjs` (repo root) | Makes the icons and the link-preview image from `tools/icons/logo-192.png` (the largest copy of the logo there is) and `assets/img/gallery/gallery9.jpg`; macOS `sips` + Playwright from `tests/frontend` |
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
| `/#sign_in`, `/#register`, `/#forgot_password`, `/#reset_password`, `/#verify_email/…`, `/#admin_panel`, `/#instructor_panel` | sign-in, staff and e-mailed links | hash routes at the root only; not in the sitemap |
| `/en/`, `/en/about/`, `/en/team/`, `/en/services/`, `/en/reviews/`, `/en/contact/`, `/en/booking/` | the same views in English | `frontend/en/…/index.html` |
| `/en/#sign_in`, `/en/#register`, `/en/#forgot_password`, `/en/#reset_password/…`, `/en/#verify_email/…` | English sign-in pages and links | `/en/#admin_panel` and `/en/#instructor_panel` send to the Bosnian panels |

- **Generated pages.** `node tools/build-pages.mjs` writes each public page from `tools/pages/shell.html` (the only
  copy of the header, footer and script list) and `frontend/tpl/<view>.html`: its own `<title>`, description,
  canonical URL, Open Graph/Twitter tags and JSON-LD, and its template already inside its section
  (`class="is-active" data-inlined`), so the content is in the raw HTML. It also writes `sitemap.xml` (a page's
  `lastmod` changes only when its generated HTML changes). Cloudflare Pages has no build step, so **commit the
  generated files**; `tests/frontend/specs/seo.spec.mjs` fails when they differ from what the script writes
  (`node tools/build-pages.mjs --check` shows which). Never edit `frontend/index.html` or `frontend/<slug>/index.html`
  by hand: change the shell, a template or the page table and run the script.
- **Router.** Every public section carries `data-path`, `data-title`, `data-description` and `data-alt-path` (the same
  page in the other language). On load the path picks
  the view, unless there is a hash: old and e-mailed hash links (`#services`, `#booking/type=skiSchool`,
  `#reset_password/token=…&email=…`) work on every page. A public view is always shown at its own path (`/#about` and
  `/usluge/#about` become `/o-nama/`) and every other view at `/#view`; parameters go to the view and are removed from
  the address bar, as before. Links to views (`href="/usluge/"`, `"/#sign_in"`, `"#booking/instructor=6"`) are
  handled with `history.pushState` without a page load; the router updates the title, description, canonical,
  `og:url`, the hreflang links and the language switch. Ctrl/Cmd-click and middle click open the real URL in a new tab.
  The router never leaves the page's language: links to the other language (the switch) load that page.
- **Structured data.** The home and contact pages (in both languages, in English with an English description) describe the school (`SportsActivityLocation`: name, logo, both
  phone numbers, e-mail, address and social links as in the footer, coordinates from the contact page's map embed);
  the other pages have a `BreadcrumbList`; the home page also has `WebSite`. No review or rating markup. A
  `<script type="application/ld+json">` block is data, not a script, so the CSP does not block it.
- **Search engines.** `robots.txt` allows everything; templates are fetched by Googlebot to render views but are sent
  with `X-Robots-Tag: noindex` (`_headers`, `/tpl/*`), and `404.html` is `noindex`.
- **Add a public page (both languages):** add its Bosnian template `frontend/tpl/<view>.html` and a
  `<section id="view-<view>" data-template="/tpl/<view>"></section>` in `tools/pages/shell.html`, `Router.define` it in
  `js/app.js` with `title: t("…")` (and its script in the shell and in `TRANSLATED_SCRIPTS`), add the view to `VIEWS`
  and `TRANSLATED_VIEWS` in `tools/build-pages.mjs` with a Bosnian and an English path, title (at most 60 characters)
  and description (at most 155), link it with its Bosnian path (`href="/<slug>/"`; English output gets the English
  path), run `node tools/build-pages.mjs` and add an English entry for every text it lists as missing, add both paths
  to `EXPECTED` and `PAIRS` in `seo.spec.mjs` and commit `frontend/<slug>/`, `frontend/en/<slug>/` and
  `frontend/tpl/en/<view>.html` with the rest.

## Languages

Bosnian is the default and its URLs did not change; English lives under `/en/`. The URL is the language: there is no
redirect by browser language. Every public page has `<link rel="alternate" hreflang>` for `bs`, `en` and `x-default`
(the Bosnian page), its own canonical URL, `og:locale` (`bs_BA` / `en_GB`) and `<html lang>`. A "BS | EN" switch,
the last item of the menu (inside the mobile menu on small screens), links to the same page in the other language
(a page load; accessible names "BS – Bosanski" / "EN – English"); the session (local storage) is shared. A view's
parameters (a reset or verification token, a booking preselection) are only in memory and never in the switch's
`href`; clicking the switch hands them to the other language's page in its address, whose router removes them again.
English pages load neither the staff scripts (`admin.js`, `instructor.js`) nor `flatpickr/bs.js` and have no staff
sections. Unknown addresses under `/en/` get `en/404.html` (Cloudflare Pages serves the nearest `404.html` up the
path; `tests/frontend/server.mjs` does the same), all others `404.html`.

- **Markup.** The Bosnian templates and the shell are the source; the build writes them out unchanged for Bosnian and
  translates them for English (`tools/i18n.mjs`). A text is the inner HTML of the smallest element with text of its
  own (a heading, a paragraph with a link inside, a button with its icon), plus the `alt`, `title`, `aria-label`,
  `placeholder` and `data-empty` attributes (always written `attr="…"`: any other quoting stops the build). Its English text is looked up in `tools/pages/i18n/en.json` → `html` by
  the Bosnian text itself, whitespace collapsed (`"Naša priča": "Our story"`); the value is HTML and keeps the same
  tags and ids (a test checks). `"<view>|<text>"` gives one view its own translation of a text. Texts without a letter
  (phone numbers) are left alone, and so are elements with `translate="no"`. Links in English output go to English
  pages (`/usluge/` → `/en/services/`, `/#sign_in` → `/en/#sign_in`; the staff panels stay at `/#…`).
- **Scripts.** Every text a visitor can see goes through `I18n.t("Bosnian text", { name: value })` (`js/utils.js`;
  pages use `var t = I18n.t`). Bosnian pages get the text as written; English pages load `js/i18n/en.js` (from
  `en.json` → `js`) before `utils.js` and get the English one. `"{name}"` takes a parameter. Plurals:
  `Utils.plural(n, "sat", "sata", "sati")` uses the entry `"sat|sata|sati": "hour|hours"`. The argument must be one
string literal (the build stops on anything else). `t("@context:Text")` gives one place its own English entry while
Bosnian pages show "Text" (the booking cancel dialog's "Odustani" is "Keep booking"). Dates: `Utils.formatDate`
  and friends give "04.01.2027." in Bosnian and "4 Jan 2027" in English, weekdays "Pon" / "Mon", times are 24-hour;
  the calendar uses flatpickr's English with Monday first; the phone field uses the library's English country names.
- **API texts.** The API answers in Bosnian with a stable `code`. On English pages `I18n.apiMessage` translates the
  message (`en.json` → `api`: exact texts, patterns such as `"Možete imati najviše {n} aktivnih rezervacija. …"`,
  field names as `"label:Ime"`), else its code (`"code:slot_taken"`), else shows the API's own text. Success
  messages the API sends are replaced by the page's own English text (`I18n.serverText`).
- **Admin-entered content** (Bosnian) on English pages: `I18n.content` translates known texts (`en.json` → `content`:
  service names and descriptions, licence titles; case, surrounding spaces and a final full stop do not matter),
  "1 na 2" → "2 people" and "Termini: …" → "Dates: …"; anything else is shown as entered and marked `lang="bs"`
  (`I18n.contentHtml`). **After adding or rewording a service or licence in the admin panel, add its English to
  `en.json` → `content`**, or English pages show it in Bosnian. Ski
  levels come from `ski_level`. Reviews, names, week labels and the instructors' licence codes are shown as written.
- **E-mails.** Registration, forgot password, resend verification, both kinds of booking and the contact form send
  the page's language as `lang` (`"bs"` / `"en"`, added by `I18n.withLang(body)` in `js/utils.js`). The API keeps it
  as the customer's language and writes their e-mails in it, with links to `/en/#…` for English (rules in
  `backend/README.md`, "Languages"). Service names in those e-mails come from the same `content` entries:
  `node tools/build-pages.mjs` copies them to `backend/src/I18n/content.en.json`. The backend repeats the "1 na N"
  pattern in PHP: **when you change the pattern in `I18n.content`, change `Translator::content` too**;
  `backend/tests/content-parity.test.mjs` runs both on the same names and fails on any difference.
- **Bosnian only:** the admin and instructor panels (an English page sends their users to `/#admin_panel` /
  `/#instructor_panel`), the admin's gallery upload and review moderation controls, and the e-mails to instructors
  and the school.
- **Add a text:** write it in Bosnian (template, or `t("…")` in a script) and run `node tools/build-pages.mjs`: it stops
  and lists every text without an English entry. Add them to `tools/pages/i18n/en.json`, run the script again and
  commit the generated files. `tests/frontend/specs/i18n.spec.mjs` also fails on entries nothing uses any more and on
  English pages that still show Bosnian text.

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
| `i18n` | The dictionary (no unused or missing entries, same markup), no Bosnian text on English pages and states, English flows (register, sign in, private lesson, ski school, cancel, reset, contact, review), API messages in English, the language switch, shared session, Bosnian-only staff panels |
| `icons` | Icon files served with their sizes (ICO and PNG headers parsed), icon links and the 1200×630 `og:image` in every page, icons loading under the CSP |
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
