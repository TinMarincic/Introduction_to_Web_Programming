#!/usr/bin/env node
/*
 * Builds the crawlable public pages of the site in Bosnian and English (no dependencies, Node 18+):
 *   frontend/index.html, frontend/<slug>/index.html         Bosnian pages: tools/pages/shell.html + frontend/tpl/<view>.html
 *   frontend/en/index.html, frontend/en/<slug>/index.html   English pages: the same, translated
 *   frontend/tpl/en/<view>.html                             English templates the router fetches on English pages
 *   frontend/js/i18n/en.js                                  English texts for the scripts (I18n.t in js/utils.js)
 *   frontend/sitemap.xml                                    all pages, with their hreflang alternates
 *   backend/src/I18n/content.en.json                        the dictionary's "content" section for the backend's
 *                                                           English emails (service names and descriptions)
 * Each page is the single-page shell with its own <head> (title, description, canonical, hreflang, Open Graph,
 * JSON-LD), a "BS | EN" switch to the same page in the other language and its own view's template already in its
 * <section>, so the content is in the raw HTML. The other views are loaded by the router when visited.
 *
 * Translation (tools/i18n.mjs): the Bosnian markup is the source and is written out unchanged; the English text of
 * every message is looked up in tools/pages/i18n/en.json by the Bosnian text itself. A message without an English
 * entry stops the build. Links to Bosnian pages in the English output are rewritten to the English pages.
 *
 *   node tools/build-pages.mjs           write the files
 *   node tools/build-pages.mjs --check   exit 1 if a committed file differs from what would be written
 *
 * Cloudflare Pages has no build step: the generated files are committed (tests/frontend/specs/seo.spec.mjs
 * fails when they are out of date).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { translateHtml, jsMessages, jsNonLiteralCalls } from "./i18n.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FRONTEND = path.join(ROOT, "frontend");
const SHELL = path.join(ROOT, "tools", "pages", "shell.html");
const DICT_FILE = path.join(ROOT, "tools", "pages", "i18n", "en.json");

export const ORIGIN = "https://skiunisport.com";
export const LANGS = ["bs", "en"];

// Views with an English template (the customer-facing ones); the staff panels stay Bosnian only.
export const TRANSLATED_VIEWS = ["home", "about", "team", "reviews", "services", "booking", "contact",
  "sign_in", "register", "forgot_password", "reset_password"];
// Scripts whose t("…") texts need an English entry (admin.js and instructor.js are Bosnian only).
export const TRANSLATED_SCRIPTS = ["utils.js", "ui.js", "api.js", "session.js", "router.js", "app.js", "pages/home.js",
  "pages/team.js", "pages/reviews.js", "pages/services.js", "pages/contact.js", "pages/auth.js", "pages/booking.js"];
const STAFF_VIEWS = new Set(["admin_panel", "instructor_panel"]);

// Link-preview image of every page (Open Graph / Twitter), made by tools/icons/build-icons.mjs: landscape
// 1200x630, so chats and social sites show it whole. A page may set its own landscape `image` instead.
// The words in the picture are Bosnian on both languages' pages; the alt text is in the page's language.
export const SHARE_IMAGE = {
  url: "/assets/img/share/unisport-share.jpg", width: 1200, height: 630,
  alt: {
    bs: "Polaznici škole skijanja Unisport na snijegu Bjelašnice, s logom i natpisom Škola skijanja Unisport · Bjelašnica",
    en: "Students of the Unisport ski school on the snow at Bjelašnica, with the logo and the words Škola skijanja Unisport · Bjelašnica"
  }
};

// The hero photos (alt texts as in tpl/home.html): the school's images in the structured data.
const IMG = {
  hero1: { url: "/assets/img/hero-carousel/pozadina1.jpg", width: 1200, height: 1600, alt: { bs: "Staze Bjelašnice pod snijegom", en: "Snow-covered slopes of Bjelašnica" } },
  hero2: { url: "/assets/img/hero-carousel/pozadina2.jpg", width: 1200, height: 1600, alt: { bs: "Staze i žičara na Bjelašnici", en: "Slopes and ski lift on Bjelašnica" } },
  hero3: { url: "/assets/img/hero-carousel/pozadina3.jpg", width: 1200, height: 1600, alt: { bs: "Skijanje na Bjelašnici", en: "Skiing on Bjelašnica" } }
};

/*
 * The public views. Per language: path (trailing slash: Cloudflare Pages serves <slug>/index.html there), crumb
 * (its name in the navigation, for BreadcrumbList), title (at most 60 characters) and description (at most 155).
 * business: the page also describes the school in JSON-LD.
 */
const VIEWS = [
  {
    view: "home", business: true,
    bs: { path: "/", crumb: "Početna", title: "Škola skijanja na Bjelašnici – Unisport, Sarajevo",
      description: "Škola skijanja Unisport – više od 20 godina na Bjelašnici. Januarska ski škola za djecu i odrasle i privatni časovi skijanja s licenciranim instruktorima." },
    en: { path: "/en/", crumb: "Home", title: "Unisport ski school, Bjelašnica – ski lessons near Sarajevo",
      description: "Unisport ski school on Bjelašnica near Sarajevo: private ski lessons with licensed instructors all season and a January ski school for children and adults." }
  },
  {
    view: "about",
    bs: { path: "/o-nama/", crumb: "O nama", title: "O nama – škola skijanja Unisport na Bjelašnici",
      description: "Unisport je više od 20 godina jedan od najpouzdanijih izbora za učenje skijanja na Bjelašnici: licencirani instruktori, grupni i individualni časovi." },
    en: { path: "/en/about/", crumb: "About us", title: "About us – Unisport ski school on Bjelašnica",
      description: "For more than 20 years Unisport has been one of the most trusted places to learn to ski on Bjelašnica: licensed instructors, group and private lessons." }
  },
  {
    view: "team",
    bs: { path: "/tim/", crumb: "Tim", title: "Instruktori skijanja na Bjelašnici – tim Unisport",
      description: "Upoznajte licencirane instruktore skijanja škole Unisport na Bjelašnici kod Sarajeva i rezervišite privatni čas kod instruktora po vašem izboru." },
    en: { path: "/en/team/", crumb: "Team", title: "Ski instructors on Bjelašnica – the Unisport team",
      description: "Meet the licensed ski instructors of the Unisport ski school on Bjelašnica near Sarajevo and book a private lesson with the instructor of your choice." }
  },
  {
    view: "services",
    bs: { path: "/usluge/", crumb: "Usluge", title: "Usluge i cijene: časovi skijanja i ski škola za djecu",
      description: "Ski škola za djecu i odrasle svakog januara, privatni časovi skijanja (1 na 1, 1 na 2, 1 na 3) i noćno skijanje na Bjelašnici. Usluge i cijene." },
    en: { path: "/en/services/", crumb: "Lessons", title: "Private ski lessons & ski school prices – Bjelašnica",
      description: "Ski school for children and adults every January, private ski lessons for one, two or three people and night skiing on Bjelašnica. Lessons and prices." }
  },
  {
    view: "reviews",
    bs: { path: "/recenzije/", crumb: "Recenzije", title: "Recenzije – škola skijanja Unisport, Bjelašnica",
      description: "Iskustva polaznika škole skijanja Unisport na Bjelašnici: utisci o januarskoj ski školi i privatnim časovima skijanja s našim instruktorima." },
    en: { path: "/en/reviews/", crumb: "Reviews", title: "Reviews – Unisport ski school, Bjelašnica",
      description: "What our students say about the Unisport ski school on Bjelašnica: the January ski school and private ski lessons with our instructors." }
  },
  {
    view: "contact", business: true,
    bs: { path: "/kontakt/", crumb: "Kontakt", title: "Kontakt – škola skijanja Unisport, Bjelašnica",
      description: "Škola skijanja Unisport, Babin Do, Bjelašnica. Pozovite nas na +387 61 337 548 ili +387 62 714 198, ili pišite na unisportskolaskijanja@gmail.com." },
    en: { path: "/en/contact/", crumb: "Contact", title: "Contact – Unisport ski school, Bjelašnica",
      description: "Unisport ski school, Babin Do, Bjelašnica. Call us on +387 61 337 548 or +387 62 714 198, or write to unisportskolaskijanja@gmail.com." }
  },
  {
    view: "booking",
    bs: { path: "/rezervacija/", crumb: "Rezervacija", title: "Rezervacija časa skijanja na Bjelašnici – Unisport",
      description: "Rezervišite privatni čas skijanja s instruktorom po izboru ili se prijavite za januarsku školu skijanja Unisport na Bjelašnici." },
    en: { path: "/en/booking/", crumb: "Booking", title: "Book a ski lesson on Bjelašnica – Unisport",
      description: "Book a private ski lesson with the instructor of your choice or sign up for the Unisport January ski school on Bjelašnica near Sarajevo." }
  }
];

const LOCALE = { bs: "bs_BA", en: "en_GB" };

/* Every public page, Bosnian first: { view, lang, path, altPath, crumb, title, description, image, locale, business }. */
export const PAGES = LANGS.flatMap((lang) => VIEWS.map((v) => ({
  view: v.view, lang, ...v[lang], altPath: v[lang === "bs" ? "en" : "bs"].path, image: v.image || null,
  locale: LOCALE[lang], business: !!v.business
})));

/* Bosnian page path -> English page path, for links in the translated markup. */
const EN_PATH = Object.fromEntries(VIEWS.map((v) => [v.bs.path, v.en.path]));

/*
 * The school as shown in the footer and on the contact page (tools/pages/shell.html, frontend/tpl/contact.html).
 * geo: the centre of the Google Maps embed on the contact page (…!2d18.279887495149822!3d43.71446008449174…),
 * the place "Bjelašnica" that the site itself shows as its location.
 */
const BUSINESS = {
  "@type": "SportsActivityLocation",
  "@id": ORIGIN + "/#skola",
  name: "Škola skijanja Unisport",
  alternateName: "Unisport",
  description: VIEWS[0].bs.description,
  url: ORIGIN + "/",
  logo: ORIGIN + "/icon-192.png", // the largest copy of the badge (Google wants at least 112 px)
  image: [IMG.hero1, IMG.hero2, IMG.hero3].map((i) => ORIGIN + i.url),
  telephone: "+387 61 337 548",
  email: "unisportskolaskijanja@gmail.com",
  address: {
    "@type": "PostalAddress",
    streetAddress: "Babin Do",
    addressLocality: "Bjelašnica",
    postalCode: "71000",
    addressCountry: "BA"
  },
  geo: { "@type": "GeoCoordinates", latitude: 43.71446, longitude: 18.279887 },
  contactPoint: ["+387 61 337 548", "+387 62 714 198"].map((telephone) => ({
    "@type": "ContactPoint", telephone, contactType: "reservations"
  })),
  sameAs: [
    "https://www.facebook.com/p/%C5%A0kola-skijanja-Unisport-100066648347319/",
    "https://www.instagram.com/skiunisport/"
  ]
};

const WEBSITE = { "@type": "WebSite", "@id": ORIGIN + "/#website", url: ORIGIN + "/", name: "Unisport", inLanguage: "bs" };

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const attr = (value) => String(value).replace(/[&<>"]/g, (c) => HTML_ESCAPES[c]);

export function structuredData(page) {
  const en = page.lang === "en";
  const home = PAGES.find((p) => p.view === "home" && p.lang === page.lang);
  const graph = [];
  if (page.view === "home") {
    graph.push(en ? { ...WEBSITE, "@id": ORIGIN + "/en/#website", url: ORIGIN + "/en/", inLanguage: "en" } : WEBSITE);
  }
  if (page.business) {
    // The same school (same @id) on every page; on English pages described in English, with its English home page.
    graph.push(en ? { ...BUSINESS, description: VIEWS[0].en.description, url: ORIGIN + "/en/" } : BUSINESS);
  }
  if (page.view !== "home") {
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: [home, page].map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.crumb, item: ORIGIN + p.path }))
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

/* hreflang alternates of a page: [hreflang, absolute URL] for bs, en and x-default (the Bosnian page). */
export function alternatesOf(page) {
  const bs = page.lang === "bs" ? page.path : page.altPath;
  const en = page.lang === "en" ? page.path : page.altPath;
  return [["bs", ORIGIN + bs], ["en", ORIGIN + en], ["x-default", ORIGIN + bs]];
}

function headFor(page) {
  const url = ORIGIN + page.path;
  const img = page.image || SHARE_IMAGE;
  const image = ORIGIN + img.url;
  // A data block (type application/ld+json) is never executed, so script-src 'self' does not block it.
  const json = JSON.stringify(structuredData(page), null, 2).replace(/</g, "\\u003c");
  const lines = [
    `<title>${attr(page.title)}</title>`,
    `<meta name="description" content="${attr(page.description)}">`,
    `<link rel="canonical" href="${attr(url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Unisport">`,
    `<meta property="og:locale" content="${page.locale}">`,
    `<meta property="og:url" content="${attr(url)}">`,
    `<meta property="og:title" content="${attr(page.title)}">`,
    `<meta property="og:description" content="${attr(page.description)}">`,
    `<meta property="og:image" content="${attr(image)}">`,
    `<meta property="og:image:width" content="${img.width}">`,
    `<meta property="og:image:height" content="${img.height}">`,
    `<meta property="og:image:alt" content="${attr(img.alt[page.lang])}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${attr(page.title)}">`,
    `<meta name="twitter:description" content="${attr(page.description)}">`,
    `<meta name="twitter:image" content="${attr(image)}">`,
    `<meta name="twitter:image:alt" content="${attr(img.alt[page.lang])}">`,
    ...alternatesOf(page).map(([lang, href]) => `<link rel="alternate" hreflang="${lang}" href="${attr(href)}">`),
    `<script type="application/ld+json">\n${json}\n  </script>`
  ];
  return lines.join("\n  ");
}

/* The "BS | EN" switch in the header: a link to this page in each language (the router keeps them current). */
function langSwitch(page) {
  const label = page.lang === "en" ? "Language" : "Jezik";
  // Visible "BS" / "EN"; the accessible name adds the language's own name ("BS – Bosanski"), keeping the visible text.
  const link = (lang, href, text, name) => `<a href="${attr(href)}" hreflang="${lang}" lang="${lang}"` +
    (lang === page.lang ? ' aria-current="true"' : "") + `>${text}<span class="visually-hidden"> – ${name}</span></a>`;
  const bs = page.lang === "bs" ? page.path : page.altPath;
  const en = page.lang === "en" ? page.path : page.altPath;
  return `<li class="nav-lang"><div class="lang-switch" role="group" aria-label="${label}">` +
    link("bs", bs, "BS", "Bosanski") + '<span class="lang-sep" aria-hidden="true">|</span>' +
    link("en", en, "EN", "English") + "</div></li>";
}

export function readDictionary() {
  return JSON.parse(fs.readFileSync(DICT_FILE, "utf8"));
}

/*
 * Links in translated markup: Bosnian pages -> English pages ("/usluge/" -> "/en/services/", "/" -> "/en/"),
 * hash views at the root -> the English root ("/#sign_in" -> "/en/#sign_in"), except the Bosnian-only staff views.
 * Relative hash links ("#booking/type=skiSchool") already stay on the English page.
 */
export function englishLinks(html) {
  return html.replace(/href="(\/[^"]*)"/g, (whole, href) => {
    if (Object.prototype.hasOwnProperty.call(EN_PATH, href)) return `href="${EN_PATH[href]}"`;
    const m = /^\/#([a-z_]+)(.*)$/.exec(href);
    if (m && !STAFF_VIEWS.has(m[1])) return `href="/en/#${m[1]}${m[2]}"`;
    return whole;
  });
}

function translate(html, dict, context, problems) {
  const out = translateHtml(html, dict.html, context);
  for (const key of out.missing) problems.push(`${context}: ${key}`);
  out.used.forEach((k) => dict.__used.add(k));
  return englishLinks(out.html);
}

function readTemplate(view, lang, dict, problems) {
  const source = fs.readFileSync(path.join(FRONTEND, "tpl", view + ".html"), "utf8");
  return lang === "en" ? translate(source, dict, view, problems) : source;
}

/* The shell in a language (before the per-page parts are filled in). */
function shellFor(lang, dict, problems) {
  let shell = fs.readFileSync(SHELL, "utf8");
  if (lang === "bs") return shell;
  shell = translate(shell, dict, "shell", problems);
  // English templates for the translated views; the English texts of the scripts load before them.
  shell = shell.replace(/data-template="\/tpl\/([a-z_]+)"/g, (whole, view) => TRANSLATED_VIEWS.includes(view) ? `data-template="/tpl/en/${view}"` : whole);
  // Each change must happen: a quiet miss would leave the English pages without their texts or with lang="bs".
  const change = (from, to) => {
    if (!shell.includes(from)) throw new Error(`tools/pages/shell.html: "${from}" not found (needed for the English pages)`);
    shell = shell.replace(from, to);
  };
  change('<script src="/js/utils.js"></script>', '<script src="/js/i18n/en.js"></script>\n  <script src="/js/utils.js"></script>');
  change('<html lang="bs">', '<html lang="en">');
  // The staff panels are Bosnian only (English pages send their users to /#…): no sections, no scripts, no
  // Bosnian calendar texts on English pages.
  for (const line of ['    <section id="view-admin_panel" data-template="/tpl/admin_panel"></section>\n',
    '    <section id="view-instructor_panel" data-template="/tpl/instructor_panel"></section>\n',
    '  <script src="/vendor/flatpickr/bs.js"></script>\n', '  <script src="/js/pages/admin.js"></script>\n',
    '  <script src="/js/pages/instructor.js"></script>\n']) change(line, "");
  return shell;
}

/* The HTML of one page. */
export function renderPage(page, shell, templates) {
  const byView = Object.fromEntries(PAGES.filter((p) => p.lang === page.lang).map((p) => [p.view, p]));
  const source = (page.lang === "en" ? "tpl/" + page.view + ".html (translated with tools/pages/i18n/en.json)" : "tpl/" + page.view + ".html");
  let html = shell
    .replace("<!-- @notice -->", `<!-- Generated by tools/build-pages.mjs from tools/pages/shell.html and ${source}. ` +
      "Do not edit: change those files and run \"node tools/build-pages.mjs\". -->")
    .replace("<!-- @head -->", headFor(page))
    .replace("<!-- @lang-switch -->", langSwitch(page));
  html = html.replace(/<section id="view-([a-z_]+)" data-template="(\/tpl\/(?:en\/)?\1)"><\/section>/g, (whole, view, tpl) => {
    const p = byView[view];
    if (!p) return whole;
    // Every public section carries its URL, title, description and the same page in the other language,
    // so the router can switch them client-side.
    let open = `<section id="view-${view}" data-template="${tpl}" data-path="${attr(p.path)}" ` +
      `data-title="${attr(p.title)}" data-description="${attr(p.description)}" data-alt-path="${attr(p.altPath)}"`;
    if (view !== page.view) return open + "></section>";
    // This page's own view: shown without JavaScript and without fetching the template again.
    open += ` class="is-active" data-inlined>`;
    return `${open}\n${templates[view].replace(/\s+$/, "")}\n    </section>`;
  });
  if (/@notice|@head|@lang-switch/.test(html) || !html.includes("data-inlined>")) {
    throw new Error("tools/pages/shell.html is missing a marker or the section of view " + page.view);
  }
  return html;
}

export function fileFor(page) {
  return page.path === "/" ? "index.html" : page.path.replace(/^\//, "") + "index.html";
}

function readExisting(rel) {
  try { return fs.readFileSync(path.join(FRONTEND, rel), "utf8"); } catch { return null; }
}

/*
 * lastmod of a page is the day its generated HTML last changed: kept from the current sitemap.xml while
 * the page is unchanged, today (UTC) when it changes. So running the script twice gives the same files.
 */
export function renderSitemap(lastmods) {
  const urls = PAGES.map((p) => `  <url>\n    <loc>${ORIGIN}${p.path}</loc>\n    <lastmod>${lastmods[p.path]}</lastmod>\n` +
    alternatesOf(p).map(([lang, href]) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${href}"/>\n`).join("") + "  </url>");
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    "<!-- Generated by tools/build-pages.mjs: do not edit. -->\n" +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    urls.join("\n") + "\n</urlset>\n";
}

/* The English texts of the scripts: frontend/js/i18n/en.js. */
function scriptDictionary(dict, problems) {
  for (const file of TRANSLATED_SCRIPTS) {
    const source = fs.readFileSync(path.join(FRONTEND, "js", file), "utf8");
    for (const call of jsNonLiteralCalls(source)) problems.push(`js/${file}: t() needs one string literal: ${call}`);
    for (const key of jsMessages(source)) {
      if (!Object.prototype.hasOwnProperty.call(dict.js, key)) problems.push(`js/${file}: ${key}`);
    }
  }
  const data = { js: dict.js, api: dict.api, content: dict.content };
  return "/* Generated by tools/build-pages.mjs from tools/pages/i18n/en.json: do not edit. English texts for the\n" +
    "   scripts on English pages (I18n in js/utils.js). */\n" +
    "window.I18N_DICT = " + JSON.stringify(data) + ";\n";
}

/*
 * The backend's copy of the admin-entered content translations (en.json -> content), so English emails name a
 * service as the English pages do (UniSport\I18n\Translator::content). Its key is relative to frontend/, like the
 * other generated files.
 */
export const BACKEND_CONTENT = "../backend/src/I18n/content.en.json";

function backendContent(dict) {
  return JSON.stringify({
    generated: "by tools/build-pages.mjs from tools/pages/i18n/en.json (content): do not edit",
    content: dict.content
  }, null, 1) + "\n";
}

/* { "<path relative to frontend/>": content } for every generated file. Throws if an English text is missing. */
export function buildAll({ today = new Date().toISOString().slice(0, 10), dict = readDictionary() } = {}) {
  dict.__used = new Set();
  const problems = [];
  const files = {};
  const templates = { bs: {}, en: {} };
  for (const view of TRANSLATED_VIEWS) {
    templates.bs[view] = readTemplate(view, "bs", dict, problems);
    templates.en[view] = readTemplate(view, "en", dict, problems);
    files[`tpl/en/${view}.html`] = templates.en[view];
  }
  const shells = { bs: shellFor("bs", dict, problems), en: shellFor("en", dict, problems) };
  files["js/i18n/en.js"] = scriptDictionary(dict, problems);
  files[BACKEND_CONTENT] = backendContent(dict);
  if (problems.length) {
    throw new Error("Missing English text in tools/pages/i18n/en.json (or a t() call the build cannot check):\n  " + [...new Set(problems)].join("\n  "));
  }
  const oldSitemap = readExisting("sitemap.xml") || "";
  const oldLastmod = {};
  for (const m of oldSitemap.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)) oldLastmod[m[1]] = m[2];
  const lastmods = {};
  for (const page of PAGES) {
    const rel = fileFor(page);
    files[rel] = renderPage(page, shells[page.lang], templates[page.lang]);
    const prev = oldLastmod[ORIGIN + page.path];
    lastmods[page.path] = prev && readExisting(rel) === files[rel] ? prev : today;
  }
  files["sitemap.xml"] = renderSitemap(lastmods);
  Object.defineProperty(files, "usedHtmlKeys", { value: dict.__used, enumerable: false });
  return files;
}

/* Paths (relative to frontend/) whose committed content differs from the generated one. */
export function staleFiles(files = buildAll()) {
  return Object.keys(files).filter((rel) => readExisting(rel) !== files[rel]);
}

/* A generated file's path from the repository root ("frontend/sitemap.xml", "backend/src/I18n/content.en.json"). */
const shown = (rel) => path.relative(ROOT, path.join(FRONTEND, rel));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let files;
  try {
    files = buildAll();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  if (process.argv.includes("--check")) {
    const stale = staleFiles(files);
    if (stale.length) {
      console.error("Out of date (run node tools/build-pages.mjs): " + stale.map(shown).join(", "));
      process.exit(1);
    }
    console.log("Generated pages are up to date.");
  } else {
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(FRONTEND, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (readExisting(rel) !== content) {
        fs.writeFileSync(file, content);
        console.log("wrote " + shown(rel));
      }
    }
  }
}
