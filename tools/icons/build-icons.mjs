#!/usr/bin/env node
/*
 * Builds the site icons and the link-preview (Open Graph) image (macOS: needs `sips`; Playwright from
 * tests/frontend/node_modules, run `npm install` there first):
 *
 *   frontend/favicon.ico            16, 32 and 48 px (PNG entries in an ICO container)
 *   frontend/icon-96.png            96 px
 *   frontend/icon-192.png           192 px (also the logo in the JSON-LD of tools/build-pages.mjs)
 *   frontend/apple-touch-icon.png   180 px, the badge on white with padding (iOS rounds the corners)
 *   frontend/assets/img/share/unisport-share.jpg   1200x630 photo with the logo and the school's name
 *
 *   node tools/icons/build-icons.mjs
 *
 * Sources: tools/icons/logo-192.png, the largest copy of the badge there is (the original
 * frontend/assets/img/nav/logo.png, before it was reduced to 96 px). Nothing is scaled up, so there is no
 * 512 px icon: a larger logo file from the owner would allow one. The photo is
 * frontend/assets/img/gallery/gallery9.jpg (already public in the home page gallery).
 * Resizing is done by sips; the touch icon and the share image are laid out as HTML at their exact pixel
 * size and screenshotted by Playwright (images are pre-sized by sips, so the browser draws them 1:1).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FRONTEND = path.join(ROOT, "frontend");
const LOGO = path.join(ROOT, "tools", "icons", "logo-192.png");
const PHOTO = path.join(FRONTEND, "assets", "img", "gallery", "gallery9.jpg");
const FONTS = path.join(FRONTEND, "vendor", "fonts", "roboto");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "unisport-icons-"));

const require = createRequire(path.join(ROOT, "tests", "frontend", "package.json"));
const { chromium } = require("playwright");

/* sips: resize to fit size x size (keeps alpha), written as PNG or JPEG. */
function sips(src, size, out, format = "png") {
  execFileSync("sips", ["-s", "format", format, ...(format === "jpeg" ? ["-s", "formatOptions", "best"] : []),
    "-Z", String(size), src, "--out", out], { stdio: "ignore" });
  return out;
}

function pngSize(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47 || buf.toString("ascii", 12, 16) !== "IHDR") throw new Error("not a PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/* An ICO file whose entries are PNG images (valid since Windows Vista; what every browser reads). */
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map((png) => {
    const { width, height } = pngSize(png);
    const e = Buffer.alloc(16);
    e.writeUInt8(width >= 256 ? 0 : width, 0);
    e.writeUInt8(height >= 256 ? 0 : height, 1);
    e.writeUInt8(0, 2); // no palette
    e.writeUInt8(0, 3); // reserved
    e.writeUInt16LE(1, 4); // colour planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...pngs]);
}

const dataUrl = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString("base64")}`;
const write = (rel, buf) => {
  const file = path.join(FRONTEND, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  console.log(`wrote frontend/${rel} (${(buf.length / 1024).toFixed(1)} KB)`);
};

// 1. Favicons.
const small = [16, 32, 48].map((s) => fs.readFileSync(sips(LOGO, s, path.join(TMP, `logo-${s}.png`))));
write("favicon.ico", ico(small));
write("icon-96.png", fs.readFileSync(sips(LOGO, 96, path.join(TMP, "logo-96.png"))));
write("icon-192.png", fs.readFileSync(LOGO));

// 2. Touch icon and share image, rendered by Chromium.
const TOUCH_LOGO = 152; // 14 px of white around the badge in 180 px
const SHARE_LOGO = 132;
const fontFace = ["latin", "latin-ext"].map((subset) =>
  `@font-face{font-family:R;font-weight:700;src:url(${dataUrl(path.join(FONTS, `roboto-${subset}-700-normal.woff2`), "font/woff2")}) format("woff2")}`
).join("");

const touchHtml = `<!DOCTYPE html><html><head><style>
  html,body{margin:0;width:180px;height:180px;background:#fff;overflow:hidden}
  img{position:absolute;left:${(180 - TOUCH_LOGO) / 2}px;top:${(180 - TOUCH_LOGO) / 2}px;width:${TOUCH_LOGO}px;height:${TOUCH_LOGO}px}
</style></head><body><img src="${dataUrl(sips(LOGO, TOUCH_LOGO, path.join(TMP, "touch.png")), "image/png")}" alt=""></body></html>`;

// The photo is 1600x1200; at 1200 px wide it is 900 px high and the 630 px window starts 225 px down:
// mountains and slope at the top, the group in the middle, their legs under the caption band.
const photo = sips(PHOTO, 1200, path.join(TMP, "photo.jpg"), "jpeg");
const shareHtml = `<!DOCTYPE html><html><head><style>
  ${fontFace}
  html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:#1f2730}
  .photo{position:absolute;inset:0;background:url(${dataUrl(photo, "image/jpeg")}) 0 -225px/1200px 900px no-repeat}
  .shade{position:absolute;left:0;right:0;bottom:0;height:300px;
    background:linear-gradient(to bottom,rgba(20,26,33,0) 0%,rgba(20,26,33,.62) 42%,rgba(20,26,33,.9) 100%)}
  .bar{position:absolute;left:0;right:0;bottom:0;height:8px;background:#d9232d}
  .caption{position:absolute;left:48px;right:48px;bottom:40px;display:flex;align-items:center;gap:28px}
  .caption img{width:${SHARE_LOGO}px;height:${SHARE_LOGO}px;flex:none;filter:drop-shadow(0 2px 8px rgba(0,0,0,.45))}
  .caption p{margin:0;font:700 var(--fs,52px)/1.1 R,sans-serif;color:#fff;letter-spacing:.2px;white-space:nowrap;
    text-shadow:0 2px 10px rgba(0,0,0,.5)}
  .caption .dot{color:#ff5a63}
</style></head><body>
  <div class="photo"></div><div class="shade"></div><div class="bar"></div>
  <div class="caption">
    <img src="${dataUrl(sips(LOGO, SHARE_LOGO, path.join(TMP, "share-logo.png")), "image/png")}" alt="">
    <p>Škola skijanja Unisport <span class="dot">·</span> Bjelašnica</p>
  </div>
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 180, height: 180 }, deviceScaleFactor: 1 });
  await page.setContent(touchHtml);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  write("apple-touch-icon.png", await page.screenshot({ type: "png" }));

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(shareHtml);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  // Largest font size (up to 52 px) at which the caption fits on one line.
  await page.evaluate(() => {
    const caption = document.querySelector(".caption");
    const p = caption.querySelector("p");
    for (let size = 52; size > 30; size--) {
      p.style.setProperty("--fs", size + "px");
      if (p.getBoundingClientRect().right <= caption.getBoundingClientRect().right) break;
    }
  });
  const fontOk = await page.evaluate(() => document.fonts.check('700 52px R'));
  if (!fontOk) throw new Error("Roboto 700 did not load");
  write("assets/img/share/unisport-share.jpg", await page.screenshot({ type: "jpeg", quality: 84 }));
} finally {
  await browser.close();
  fs.rmSync(TMP, { recursive: true, force: true });
}
