#!/usr/bin/env node
/*
 * Builds the crawlable public pages of the site (no dependencies, Node 18+):
 *   frontend/index.html and frontend/<slug>/index.html  from tools/pages/shell.html + frontend/tpl/<view>.html
 *   frontend/sitemap.xml                                 lists exactly those pages
 * Each page is the same single-page shell with its own <head> (title, description, canonical, Open Graph,
 * JSON-LD) and its own view's template already inside its <section>, so the content is in the raw HTML.
 * The other views are still loaded by the router from /tpl/<view> when visited.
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FRONTEND = path.join(ROOT, "frontend");
const SHELL = path.join(ROOT, "tools", "pages", "shell.html");

export const ORIGIN = "https://skiunisport.com";

// Link-preview image of every page (Open Graph / Twitter), made by tools/icons/build-icons.mjs: landscape
// 1200x630, so chats and social sites show it whole. A page may set its own landscape `image` instead.
export const SHARE_IMAGE = {
  url: "/assets/img/share/unisport-share.jpg", width: 1200, height: 630,
  alt: "Polaznici škole skijanja Unisport na snijegu Bjelašnice, s logom i natpisom Škola skijanja Unisport · Bjelašnica"
};

// The hero photos (alt texts as in tpl/home.html): the school's images in the structured data.
const IMG = {
  hero1: { url: "/assets/img/hero-carousel/pozadina1.jpg", width: 1200, height: 1600, alt: "Staze Bjelašnice pod snijegom" },
  hero2: { url: "/assets/img/hero-carousel/pozadina2.jpg", width: 1200, height: 1600, alt: "Polaznici Unisport škole skijanja" },
  hero3: { url: "/assets/img/hero-carousel/pozadina3.jpg", width: 1200, height: 1600, alt: "Skijanje na Bjelašnici" }
};

/*
 * The public pages. view = the router view (section id view-<view>, template tpl/<view>.html),
 * path = its URL (trailing slash: Cloudflare Pages serves <slug>/index.html there), crumb = its name in
 * the navigation (BreadcrumbList). Titles at most 60 characters, descriptions at most 155.
 */
export const PAGES = [
  {
    view: "home", path: "/", crumb: "Početna",
    title: "Škola skijanja na Bjelašnici – Unisport, Sarajevo",
    description: "Škola skijanja Unisport – više od 20 godina na Bjelašnici. Januarska ski škola za djecu i odrasle i privatni časovi skijanja s licenciranim instruktorima."
  },
  {
    view: "about", path: "/o-nama/", crumb: "O nama",
    title: "O nama – škola skijanja Unisport na Bjelašnici",
    description: "Unisport je više od 20 godina jedan od najpouzdanijih izbora za učenje skijanja na Bjelašnici: licencirani instruktori, grupni i individualni časovi."
  },
  {
    view: "team", path: "/tim/", crumb: "Tim",
    title: "Instruktori skijanja na Bjelašnici – tim Unisport",
    description: "Upoznajte licencirane instruktore skijanja škole Unisport na Bjelašnici kod Sarajeva i rezervišite privatni čas kod instruktora po vašem izboru."
  },
  {
    view: "services", path: "/usluge/", crumb: "Usluge",
    title: "Usluge i cijene: časovi skijanja i ski škola za djecu",
    description: "Ski škola za djecu i odrasle svakog januara, privatni časovi skijanja (1 na 1, 1 na 2, 1 na 3) i noćno skijanje na Bjelašnici. Usluge i cijene."
  },
  {
    view: "reviews", path: "/recenzije/", crumb: "Recenzije",
    title: "Recenzije – škola skijanja Unisport, Bjelašnica",
    description: "Iskustva polaznika škole skijanja Unisport na Bjelašnici: utisci o januarskoj ski školi i privatnim časovima skijanja s našim instruktorima."
  },
  {
    view: "contact", path: "/kontakt/", crumb: "Kontakt", business: true,
    title: "Kontakt – škola skijanja Unisport, Bjelašnica",
    description: "Škola skijanja Unisport, Babin Do, Bjelašnica. Pozovite nas na +387 61 337 548 ili +387 62 714 198, ili pišite na unisportskolaskijanja@gmail.com."
  },
  {
    view: "booking", path: "/rezervacija/", crumb: "Rezervacija",
    title: "Rezervacija časa skijanja na Bjelašnici – Unisport",
    description: "Rezervišite privatni čas skijanja s instruktorom po izboru ili se prijavite za januarsku školu skijanja Unisport na Bjelašnici."
  }
];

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
  description: PAGES[0].description,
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
  const graph = [];
  if (page.path === "/") graph.push(WEBSITE);
  if (page.path === "/" || page.business) graph.push(BUSINESS);
  if (page.path !== "/") {
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: [PAGES[0], page].map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.crumb, item: ORIGIN + p.path }))
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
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
    `<meta property="og:locale" content="bs_BA">`,
    `<meta property="og:url" content="${attr(url)}">`,
    `<meta property="og:title" content="${attr(page.title)}">`,
    `<meta property="og:description" content="${attr(page.description)}">`,
    `<meta property="og:image" content="${attr(image)}">`,
    `<meta property="og:image:width" content="${img.width}">`,
    `<meta property="og:image:height" content="${img.height}">`,
    `<meta property="og:image:alt" content="${attr(img.alt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${attr(page.title)}">`,
    `<meta name="twitter:description" content="${attr(page.description)}">`,
    `<meta name="twitter:image" content="${attr(image)}">`,
    `<meta name="twitter:image:alt" content="${attr(img.alt)}">`
  ];
  lines.push(`<script type="application/ld+json">\n${json}\n  </script>`);
  return lines.join("\n  ");
}

function readTemplate(view) {
  return fs.readFileSync(path.join(FRONTEND, "tpl", view + ".html"), "utf8").replace(/\s+$/, "");
}

/* The HTML of one page. */
export function renderPage(page, shell = fs.readFileSync(SHELL, "utf8")) {
  const byView = Object.fromEntries(PAGES.map((p) => [p.view, p]));
  const source = page.path === "/" ? "tpl/home.html" : `tpl/${page.view}.html`;
  let html = shell
    .replace("<!-- @notice -->", `<!-- Generated by tools/build-pages.mjs from tools/pages/shell.html and ${source}. ` +
      "Do not edit: change those files and run \"node tools/build-pages.mjs\". -->")
    .replace("<!-- @head -->", headFor(page));
  html = html.replace(/<section id="view-([a-z_]+)" data-template="\/tpl\/\1"><\/section>/g, (whole, view) => {
    const p = byView[view];
    if (!p) return whole;
    // Every public section carries its URL, title and description, so the router can switch them client-side.
    let open = `<section id="view-${view}" data-template="/tpl/${view}" data-path="${attr(p.path)}" ` +
      `data-title="${attr(p.title)}" data-description="${attr(p.description)}"`;
    if (view !== page.view) return open + "></section>";
    // This page's own view: shown without JavaScript and without fetching the template again.
    open += ` class="is-active" data-inlined>`;
    return `${open}\n${readTemplate(view)}\n    </section>`;
  });
  if (html.includes("@notice") || html.includes("@head") || !html.includes("data-inlined>")) {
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
  const urls = PAGES.map((p) => `  <url>\n    <loc>${ORIGIN}${p.path}</loc>\n    <lastmod>${lastmods[p.path]}</lastmod>\n  </url>`);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    "<!-- Generated by tools/build-pages.mjs: do not edit. -->\n" +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.join("\n") + "\n</urlset>\n";
}

/* { "<path relative to frontend/>": content } for every generated file. */
export function buildAll({ today = new Date().toISOString().slice(0, 10) } = {}) {
  const shell = fs.readFileSync(SHELL, "utf8");
  const files = {};
  const oldSitemap = readExisting("sitemap.xml") || "";
  const oldLastmod = {};
  for (const m of oldSitemap.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)) oldLastmod[m[1]] = m[2];
  const lastmods = {};
  for (const page of PAGES) {
    const rel = fileFor(page);
    files[rel] = renderPage(page, shell);
    const prev = oldLastmod[ORIGIN + page.path];
    lastmods[page.path] = prev && readExisting(rel) === files[rel] ? prev : today;
  }
  files["sitemap.xml"] = renderSitemap(lastmods);
  return files;
}

/* Paths (relative to frontend/) whose committed content differs from the generated one. */
export function staleFiles(files = buildAll()) {
  return Object.keys(files).filter((rel) => readExisting(rel) !== files[rel]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = buildAll();
  if (process.argv.includes("--check")) {
    const stale = staleFiles(files);
    if (stale.length) {
      console.error("Out of date (run node tools/build-pages.mjs): " + stale.map((f) => "frontend/" + f).join(", "));
      process.exit(1);
    }
    console.log("Generated pages are up to date.");
  } else {
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(FRONTEND, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (readExisting(rel) !== content) {
        fs.writeFileSync(file, content);
        console.log("wrote frontend/" + rel);
      }
    }
  }
}
