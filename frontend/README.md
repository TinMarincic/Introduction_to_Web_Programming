# UniSport frontend

Static single-page site (HTML, CSS, jQuery). No build step: the `frontend/` folder is what gets deployed.

## Structure

| Path | What it is |
|---|---|
| `index.html` | Page shell: header, footer, one `<section id="view-NAME">` per page |
| `tpl/*.html` | Page templates, loaded by the router on first visit (plain HTML, no scripts) |
| `js/config.js` | API base URL (production `https://api.skiunisport.com/`, `http://localhost:8000/` on localhost) |
| `js/api.js`, `js/session.js`, `js/router.js`, `js/utils.js`, `js/ui.js` | API client, login session, hash router, helpers, page chrome |
| `js/pages/*.js` | One file per page (`onCreate` binds handlers once, `onReady` loads data on every visit) |
| `css/main.css`, `css/fonts.css` | Styles and self-hosted Roboto |
| `vendor/` | Self-hosted libraries, versions in `vendor/VERSIONS.md` |
| `_headers` | Cloudflare Pages security headers (CSP etc.) |
| `tools/optimize-media.sh` | Re-compresses images/videos (ImageMagick + ffmpeg) |
| `tests/` | Playwright tests (not part of the deployed site) |

Rules the code follows: every API value is escaped (`Utils.esc`) or set with `textContent`, URLs go through
`Utils.safeUrl`, no inline scripts or `onclick` attributes (the CSP forbids them), and nothing is loaded from a CDN.

## Run locally

```bash
cd frontend/tests
npm install
node server.mjs 5173            # serves ../ on http://127.0.0.1:5173 with the _headers CSP
```

The site talks to the API at `http://localhost:8000/` (start the backend as described in `backend/README.md`).
To use another local port: `localStorage.setItem("unisport.apiBase", "http://localhost:8080/")` in the browser console.

## Tests

```bash
cd frontend/tests
npm install
npx playwright test             # uses the installed Google Chrome (channel "chrome")
```

The tests mock the API in the browser (`tests/mock-api.mjs`, same shapes as the backend contract), so they need no
backend. They cover page loads without console/CSP errors, XSS payloads rendered as text, handlers firing once,
booking flows, sign-in/registration/reset/verification, role-based navigation, 401/429 handling, the admin and
instructor panels and the mobile menu. `specs/screens.spec.mjs` writes full-page screenshots at 1280 px and 375 px
to `tests/screens/`.

### End-to-end against a real backend

`e2e/real-backend.spec.mjs` runs the main flows with no mocks: register → verify (link read from the backend's mail
log) → sign in → private lesson → my bookings → review → cancel, ski-school sign-up, admin panel (services, weeks,
closed days), instructor availability and password reset. Start the backend locally on port 8000 with the dev seed,
`MAIL_DRIVER=log` and `CORS_ALLOWED_ORIGINS=http://127.0.0.1:5173`, then:

```bash
E2E_MAIL_LOG=/path/to/mail.log npx playwright test --config playwright.e2e.config.mjs
```

## Deploy (Cloudflare Pages)

- Framework preset: none. Root directory: `frontend`. Build command: `rm -rf tests tools`. Build output directory: `.`
  (the build command keeps the test and tool files off the public site).
- Custom domain: `skiunisport.com` (and `www`).
- Before going live, replace the media placeholder `https://media.skiunisport.com` in `_headers` with the real
  public URL of the R2 bucket that serves uploaded photos and videos.
