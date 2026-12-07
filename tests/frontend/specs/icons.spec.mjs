// Site icons (browser tab, Google results, phone home screens) and the link-preview image (WhatsApp, Viber,
// Facebook, iMessage), made by tools/icons/build-icons.mjs; the head lines come from tools/pages/shell.html
// and tools/build-pages.mjs.
import { test, expect } from "@playwright/test";
import { installMockApi } from "../mock-api.mjs";
import { watchErrors } from "./helpers.mjs";
import { PAGES, ORIGIN, SHARE_IMAGE } from "../../../tools/build-pages.mjs";

const ICON_LINKS = [
  '<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">',
  '<link rel="icon" href="/icon-96.png" type="image/png" sizes="96x96">',
  '<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">'
];

function pngSize(buf) {
  expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(buf.toString("ascii", 12, 16)).toBe("IHDR");
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

// [width, height] from a JPEG's start-of-frame segment.
function jpegSize(buf) {
  expect(buf.readUInt16BE(0)).toBe(0xffd8);
  let i = 2;
  while (i < buf.length) {
    const marker = buf.readUInt16BE(i);
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    }
    i += 2 + len;
  }
  throw new Error("no SOF segment");
}

async function get(request, path, type) {
  const res = await request.get(path);
  expect(res.status(), path).toBe(200);
  expect(res.headers()["content-type"], path).toContain(type);
  return res.body();
}

test("favicon.ico holds 16, 32 and 48 px images", async ({ request }) => {
  const ico = await get(request, "/favicon.ico", "image/x-icon");
  expect(ico.readUInt16LE(0)).toBe(0);
  expect(ico.readUInt16LE(2)).toBe(1);
  const sizes = [];
  for (let i = 0; i < ico.readUInt16LE(4); i++) {
    const e = 6 + 16 * i;
    const [w, h] = [ico[e] || 256, ico[e + 1] || 256];
    const size = ico.readUInt32LE(e + 8);
    const offset = ico.readUInt32LE(e + 12);
    expect(offset + size).toBeLessThanOrEqual(ico.length);
    // Each entry is a PNG of the size its directory entry states.
    expect(pngSize(ico.subarray(offset, offset + size))).toEqual([w, h]);
    sizes.push(w);
  }
  expect(sizes).toEqual([16, 32, 48]);
});

for (const [path, size] of [["/icon-96.png", 96], ["/icon-192.png", 192], ["/apple-touch-icon.png", 180]]) {
  test(`${path} is a ${size}x${size} PNG`, async ({ request }) => {
    expect(pngSize(await get(request, path, "image/png"))).toEqual([size, size]);
  });
}

test("the link-preview image is a 1200x630 JPEG under 300 KB", async ({ request }) => {
  const jpg = await get(request, SHARE_IMAGE.url, "image/jpeg");
  expect(jpegSize(jpg)).toEqual([1200, 630]);
  expect([SHARE_IMAGE.width, SHARE_IMAGE.height]).toEqual([1200, 630]);
  expect(jpg.length).toBeLessThan(300 * 1024);
});

for (const page of PAGES) {
  test(`${page.path}: raw HTML has the icon links and the landscape link-preview image`, async ({ request }) => {
    const html = await (await request.get(page.path)).text();
    const head = html.slice(0, html.indexOf("</head>"));
    for (const link of ICON_LINKS) expect(head).toContain(link);
    const meta = (attr, name) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)">`).exec(head)?.[1];
    const image = ORIGIN + SHARE_IMAGE.url;
    expect(meta("property", "og:image")).toBe(image);
    expect(meta("property", "og:image:width")).toBe("1200");
    expect(meta("property", "og:image:height")).toBe("630");
    // The alt text is in the page's language (English pages under /en/ included).
    expect(meta("property", "og:image:alt").replace(/&amp;/g, "&")).toBe(SHARE_IMAGE.alt[page.lang]);
    expect(meta("name", "twitter:image")).toBe(image);
    expect(meta("name", "twitter:image:alt")).toBe(meta("property", "og:image:alt"));
    // One of each: no leftover tags from before.
    expect(head.match(/property="og:image"/g)).toHaveLength(1);
    expect(head.match(/rel="icon"/g)).toHaveLength(3);
  });
}

for (const path of ["/no-such-page/", "/en/no-such-page/"]) {
  test(`the 404 page for ${path} has the same icon links`, async ({ request }) => {
    const res = await request.get(path);
    expect(res.status()).toBe(404);
    const html = await res.text();
    for (const link of ICON_LINKS) expect(html).toContain(link);
  });
}

for (const start of ["/", "/en/"]) test(`the icons load in the page (${start}) under the CSP, at their stated sizes, and the touch icon has no transparency`, async ({ page }) => {
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  const errors = watchErrors(page);
  await installMockApi(page);
  await page.goto(start);
  await page.waitForLoadState("networkidle");
  const loaded = await page.evaluate(async () => {
    const links = [...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')];
    return Promise.all(links.map((l) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        // Corner pixel: iOS fills transparent touch-icon pixels with black, so it must be opaque white.
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        resolve({ href: l.getAttribute("href"), sizes: l.getAttribute("sizes"), w: img.naturalWidth, h: img.naturalHeight,
          corner: [...ctx.getImageData(0, 0, 1, 1).data] });
      };
      img.onerror = () => resolve({ href: l.getAttribute("href"), error: true });
      // Playwright aborts every request whose URL ends in /favicon.ico once routes are installed (the mocked
      // API), so the ICO is asked for with a query string: same file, decoded by the browser.
      img.src = l.href.endsWith("/favicon.ico") ? l.href + "?decode" : l.href;
    })));
  });
  expect(loaded.map((l) => l.href)).toEqual(["/favicon.ico", "/icon-96.png", "/icon-192.png", "/apple-touch-icon.png"]);
  for (const l of loaded) {
    expect(l.error, l.href).toBeUndefined();
    if (l.href !== "/favicon.ico") expect(l.sizes ?? "180x180", l.href).toBe(`${l.w}x${l.h}`);
  }
  // The browser shows the ICO's largest entry when it is drawn as an image.
  expect(loaded[0]).toMatchObject({ w: 48, h: 48 });
  expect(loaded.find((l) => l.href === "/apple-touch-icon.png").corner).toEqual([255, 255, 255, 255]);
  // The icons have transparent corners (round badge).
  expect(loaded.find((l) => l.href === "/icon-192.png").corner[3]).toBe(0);
  expect(await page.evaluate(() => window.__csp)).toEqual([]);
  expect(errors).toEqual([]);
});
