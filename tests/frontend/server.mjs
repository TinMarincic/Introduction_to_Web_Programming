// Static server for the frontend folder, used by the Playwright tests.
// It sends the security headers from frontend/_headers so CSP problems show up in tests.
// Usage: node server.mjs [port] [apiOrigin]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "frontend");
const port = Number(process.argv[2] || process.env.PORT || 5173);
const apiOrigin = process.argv[3] || process.env.API_ORIGIN || "http://localhost:8000";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".mp4": "video/mp4", ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml"
};

// The rules of _headers ("/*", "/tpl/*", …; rules for other hosts such as the pages.dev previews are
// skipped). "/*" is adapted for http://localhost (no HSTS, no upgrade-insecure-requests, local API origin
// instead of the production one).
function loadHeaderRules() {
  const text = fs.readFileSync(path.join(root, "_headers"), "utf8");
  const rules = [];
  let rule = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("#") || !line.trim()) { continue; }
    if (!line.startsWith(" ")) {
      const pattern = line.trim();
      rule = pattern.startsWith("/") ? { pattern, headers: {} } : null;
      if (rule) {
        const re = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/:[a-z]+/g, "[^/]+");
        rule.re = new RegExp("^" + re + "$");
        rules.push(rule);
      }
      continue;
    }
    if (!rule) continue;
    const i = line.indexOf(":");
    rule.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const all = rules.find((r) => r.pattern === "/*");
  if (all) {
    delete all.headers["Strict-Transport-Security"];
    if (all.headers["Content-Security-Policy"]) {
      all.headers["Content-Security-Policy"] = all.headers["Content-Security-Policy"]
        .replace(/;\s*upgrade-insecure-requests/, "")
        .replace("https://api.skiunisport.com", apiOrigin);
    }
  }
  return rules;
}
const headerRules = loadHeaderRules();
// Like Cloudflare Pages: the headers of every rule whose path matches (Cache-Control is set below).
const headersFor = (pathname) => Object.assign({}, ...headerRules.filter((r) => r.re.test(pathname)).map((r) => r.headers));
const securityHeaders = headersFor("/");

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  // Like Cloudflare Pages ("pretty URLs"): /tpl/x.html redirects to /tpl/x, and /tpl/x serves x.html;
  // a folder's page is served at /folder/ (/folder, /folder/index and /folder/index.html redirect there).
  // /index.html itself is still served (the Playwright web server check asks for it).
  const index = /^(.*\/)index(\.html)?$/.exec(url.pathname);
  if (index && url.pathname !== "/index.html") {
    res.writeHead(308, { Location: index[1] + url.search }).end();
    return;
  }
  if (/\.html$/.test(url.pathname) && url.pathname !== "/index.html") {
    res.writeHead(308, { Location: url.pathname.replace(/\.html$/, "") + url.search }).end();
    return;
  }
  let file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!url.pathname.endsWith("/")) {
      res.writeHead(308, { Location: url.pathname + "/" + url.search }).end();
      return;
    }
    file = path.join(file, "index.html");
  }
  if (!fs.existsSync(file) && !path.extname(file) && fs.existsSync(file + ".html")) file += ".html";
  if (!fs.existsSync(file)) {
    // Like Cloudflare Pages with a top-level 404.html: every unknown path gets that page with status 404
    // (no single-page fallback to index.html).
    // The nearest 404.html up the path (frontend/en/404.html for /en/…), as Cloudflare Pages picks it.
    let dir = path.dirname(path.join(root, decodeURIComponent(url.pathname).replace(/\/$/, "/x")));
    while (dir.startsWith(root) && dir !== root && !fs.existsSync(path.join(dir, "404.html"))) dir = path.dirname(dir);
    const notFound = path.join(dir.startsWith(root) ? dir : root, "404.html");
    if (fs.existsSync(notFound)) {
      res.writeHead(404, { ...securityHeaders, "Content-Type": TYPES[".html"], "Cache-Control": "no-store" }).end(fs.readFileSync(notFound));
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
    }
    return;
  }
  const stat = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
  const headers = { ...headersFor(url.pathname), "Content-Type": type, "Cache-Control": "no-store" };

  // Range requests so <video> works in Chrome.
  const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : stat.size - 1;
    res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, "Content-Length": stat.size, "Accept-Ranges": "bytes" });
  if (req.method === "HEAD") { res.end(); return; }
  fs.createReadStream(file).pipe(res);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`frontend on http://localhost:${port} (API ${apiOrigin})`);
});
