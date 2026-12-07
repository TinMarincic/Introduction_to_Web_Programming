// Regression tests for the public-pages UX review (ids P1–P26 = findings in the review) and the owner's content changes.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { installMockApi, loginAs } from "../mock-api.mjs";
import { gotoView, watchErrors } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const PHONES = [["+387 61 337 548", "tel:+38761337548"], ["+387 62 714 198", "tel:+38762714198"]];

function overlap(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test.describe("P1: unknown paths", () => {
  test("a nested unknown path gets the styled 404 page with status 404", async ({ page, request }) => {
    const res = await request.get("/usluge/zima");
    expect(res.status()).toBe(404);
    expect(res.headers()["content-type"]).toContain("text/html");
    expect(res.headers()["content-security-policy"]).toContain("script-src 'self'");

    const errors = watchErrors(page, { ignore: [/status of 404/] });
    await installMockApi(page);
    await page.goto("/usluge/zima");
    await expect(page.locator("h1")).toHaveText("Stranica nije pronađena");
    await expect(page).toHaveTitle("Stranica nije pronađena · Page not found – Unisport");
    // Styled: the site's font and the brand-coloured header line, not the browser defaults.
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain("Roboto");
    expect(await page.locator(".header").evaluate((h) => getComputedStyle(h).borderBottomColor)).toBe("rgb(217, 35, 45)");
    await expect(page.locator(".logo img")).toHaveJSProperty("complete", true);
    expect(await page.locator(".logo img").evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole("link", { name: "Početna" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("main#spapp > section#view-home.is-active")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the page shell uses root-absolute paths and templates still load", async ({ page, request }) => {
    const html = await (await request.get("/")).text();
    const paths = [...html.matchAll(/\s(?:href|src|data-template)="([^"#][^"]*)"/g)].map((m) => m[1])
      .filter((p) => !/^(https?:|mailto:|tel:)/.test(p));
    expect(paths.length).toBeGreaterThan(20);
    expect(paths.filter((p) => !p.startsWith("/"))).toEqual([]);
    const notFound = await (await request.get("/404.html", { maxRedirects: 0 })).status();
    expect([200, 308]).toContain(notFound);
    expect((await request.get("/tpl/home")).status()).toBe(200);
    await installMockApi(page);
    await gotoView(page, "services");
    await expect(page.locator("#pricing-cards .pricing-item")).toHaveCount(4);
  });
});

test("P18: every page has its own title (public pages from tools/build-pages.mjs, the others name the view)", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "home");
  await expect(page).toHaveTitle("Škola skijanja na Bjelašnici – Unisport, Sarajevo");
  await gotoView(page, "about");
  await expect(page).toHaveTitle("O nama – škola skijanja Unisport na Bjelašnici");
  await gotoView(page, "sign_in");
  await expect(page).toHaveTitle("Prijava – Unisport");
});

test.describe("P2: open mobile menu", () => {
  for (const role of [null, "user", "admin", "instructor"]) {
    for (const width of [320, 390, 768]) {
      test(`the close button does not cover the auth button (${role || "guest"}, ${width} px)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await installMockApi(page);
        if (role) await loginAs(page, role);
        await gotoView(page, "about");
        const auth = page.locator("#auth-button");
        await expect(auth).toHaveText(role ? "Odjava" : "Prijava");
        const before = await auth.boundingBox();
        await page.locator(".mobile-nav-toggle").click();
        await expect(page.locator("#nav-links")).toBeVisible();
        const toggle = await page.locator(".mobile-nav-toggle").boundingBox();
        const after = await auth.boundingBox();
        expect(overlap(toggle, after)).toBe(false);
        expect(after).toEqual(before);
        expect(overlap(toggle, await page.locator("#nav-links").boundingBox())).toBe(false);
        // The dimmed backdrop still closes the menu.
        await page.mouse.click(5, 790);
        await expect(page.locator("body")).not.toHaveClass(/mobile-nav-active/);
      });
    }
  }

  test("P10/P24: the active link is readable and the menu is a dropdown on tablets", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await installMockApi(page);
    await gotoView(page, "about");
    await page.locator(".mobile-nav-toggle").click();
    const active = page.locator('#nav-links a[data-view="about"]');
    await expect(active).toHaveCSS("color", "rgb(181, 27, 36)");
    const box = await page.locator("#nav-links").boundingBox();
    expect(box.width).toBeLessThanOrEqual(300);
    expect(box.x + box.width).toBeGreaterThan(740);
    await page.evaluate(AXE);
    const violations = await page.evaluate(async () => {
      // eslint-disable-next-line no-undef
      const r = await axe.run("#nav-links", { runOnly: ["color-contrast"] });
      return r.violations.map((v) => v.id);
    });
    expect(violations).toEqual([]);
  });
});

test("P11: buttons are at least 44 px high on a touch phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await installMockApi(page);
  const heights = {};
  await gotoView(page, "about");
  heights.about = (await page.locator("#view-about .btn-primary").boundingBox()).height;
  await gotoView(page, "services");
  heights.school = (await page.locator('a[href="#booking/type=skiSchool"]').first().boundingBox()).height;
  heights.private = (await page.locator('a[href="#booking/type=privateInstruction"]').first().boundingBox()).height;
  heights.night = (await page.locator(".night-card .btn").first().boundingBox()).height;
  await gotoView(page, "contact");
  heights.signIn = (await page.locator('#contact-login a[href="#sign_in"]').boundingBox()).height;
  heights.register = (await page.locator('#contact-login a[href="#register"]').boundingBox()).height;
  await gotoView(page, "home");
  heights.homeService = (await page.locator("#home-services-cards .btn").first().boundingBox()).height;
  heights.homePhone = (await page.locator(".home-contact .btn").first().boundingBox()).height;
  for (const [k, h] of Object.entries(heights)) expect(h, k).toBeGreaterThanOrEqual(44);
  await context.close();
});

test.describe("second phone number", () => {
  test("both numbers are tel: links in the footer, on Kontakt, Usluge and Početna", async ({ page }) => {
    await installMockApi(page);
    const places = { home: ".home-contact", contact: ".contact-info", services: ".night-card" };
    for (const [view, scope] of Object.entries(places)) {
      await gotoView(page, view);
      for (const [label, href] of PHONES) {
        await expect(page.locator(`#view-${view} ${scope} a[href="${href}"]`)).toContainText(label);
        await expect(page.locator(`#footer a[href="${href}"]`)).toHaveText(label);
      }
    }
    expect(await page.evaluate(() => AppConfig.PHONES.map((p) => p.href))).toEqual(PHONES.map((p) => p[1]));
  });

  test("P8: at 320 px no phone number wraps", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await installMockApi(page);
    for (const view of ["home", "services", "contact"]) {
      await gotoView(page, view);
      await expect(page.locator(`#view-${view} a[href="tel:+38762714198"]`)).toBeVisible();
      const lines = await page.locator(`#view-${view} a[href^="tel:"], #footer a[href^="tel:"]`).evaluateAll((links) =>
        links.map((a) => {
          // Lines taken by the number's text (not the icon): rects whose tops differ by more than 3 px.
          const tops = [];
          const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            for (const r of range.getClientRects()) {
              if (r.width > 1 && !tops.some((t) => Math.abs(t - r.top) <= 3)) tops.push(r.top);
            }
          }
          return a.textContent.trim() + ": " + tops.length;
        }));
      expect(lines.length).toBeGreaterThanOrEqual(4);
      for (const l of lines) expect(l, view).toMatch(/: 1$/);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});

test("ski school: included items and the group size", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "services");
  await expect(page.locator("#school-included li")).toHaveText([
    "Organizovan prijevoz", "Ski oprema i ski pass", "Topli obrok i čaj", "Osiguranje i diploma"
  ]);
  await expect(page.locator("#view-services .feature-cards").first()).toContainText("Jedan instruktor na petero djece");
});

test("footer: Instagram link", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "home");
  await expect(page.locator('#footer a[aria-label="Instagram"]')).toHaveAttribute("href", "https://www.instagram.com/skiunisport/");
});

test.describe("P7: home blocks", () => {
  test("services, newest reviews and the contact strip sit between the hero and the gallery", async ({ page }) => {
    const errors = watchErrors(page);
    await installMockApi(page, { data: { reviews: [
      { id: 1, grade: 5, note: "Prva", user_full_name: "A A", created_at: "2026-01-20 10:00:00" },
      { id: 2, grade: 4, note: "", user_full_name: "B B", created_at: "2026-01-26 10:00:00" },
      { id: 3, grade: 5, note: "Treća", user_full_name: "C C", created_at: "2026-01-22 10:00:00" },
      { id: 4, grade: 5, note: "Četvrta", user_full_name: "D D", created_at: "2026-01-25 10:00:00" },
      { id: 5, grade: 3, note: "Peta", user_full_name: "E E", created_at: "2026-01-21 10:00:00" }
    ] } });
    await gotoView(page, "home");
    const order = await page.locator("#view-home > *").evaluateAll((els) => els.map((e) => e.id || e.className));
    expect(order.indexOf("home-services")).toBe(1);
    expect(order.indexOf("home-reviews")).toBe(2);
    expect(order.indexOf("gallery")).toBe(4);

    const cards = page.locator("#home-services-cards .pricing-item");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("Škola skijanja");
    await expect(cards.nth(0).locator(".price")).toHaveText("od 250 KM / sedmica");
    await expect(cards.nth(0).locator("a")).toHaveAttribute("href", "#booking/type=skiSchool");
    await expect(cards.nth(1).locator(".price")).toHaveText("od 60 KM / sat");
    await expect(cards.nth(1).locator("a")).toHaveAttribute("href", "#booking/type=privateInstruction");

    // Newest first, reviews with a comment before those without.
    await expect(page.locator("#home-reviews-list .review-item h3")).toHaveText(["D D", "C C", "E E"]);
    await expect(page.locator('#home-reviews a[href="/recenzije/"]')).toBeVisible();
    await expect(page.locator('.home-contact a[href="/rezervacija/"]')).toHaveText("Rezervišite termin");
    expect(errors).toEqual([]);
  });

  test("blocks stay hidden when the API fails or has nothing", async ({ page }) => {
    await installMockApi(page, { handlers: {
      "GET api/services": () => ({ status: 500, body: {} }),
      "GET reviews": () => ({ status: 200, body: [] })
    } });
    await gotoView(page, "home");
    await page.waitForTimeout(300);
    await expect(page.locator("#home-services")).toBeHidden();
    await expect(page.locator("#home-reviews")).toBeHidden();
    await expect(page.locator(".home-contact")).toBeVisible();
    await expect(page.locator("#view-home .state")).toHaveCount(0);
  });
});

test("P9/P22: pricing cards line up and use the formal form", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "services");
  const tops = await page.locator("#pricing-cards .pricing-item h3").evaluateAll((hs) => hs.map((h) => Math.round(h.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await expect(page.locator("#pricing-cards .btn").first()).toHaveText("Rezervišite");
  await expect(page.locator("#pricing-cards .pricing-level.is-empty").first()).toHaveAttribute("aria-hidden", "true");
});

test("P12: the error state has one formal sentence and a 44 px retry button", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let fail = true;
  await installMockApi(page, { handlers: { "GET reviews": () => (fail ? { status: 500, body: {} } : null) } });
  await gotoView(page, "reviews");
  const state = page.locator("#review-list .state-error");
  await expect(state).toHaveText("Došlo je do greške na serveru.Učitaj ponovo");
  const retry = state.locator("button[data-action=retry]");
  expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
  fail = false;
  await retry.click();
  await expect(page.locator("#review-list .review-item")).toHaveCount(2);
});

test("P13: a short team list is centred", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "team");
  const grid = await page.locator("#team-list").boundingBox();
  const cards = await page.locator("#team-list .team-member").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  const left = cards[0].x - grid.x;
  const right = grid.x + grid.width - (cards[cards.length - 1].x + cards[cards.length - 1].width);
  expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
});

test("P3: the active hero indicator is a thin bar", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "home");
  const active = page.locator("#hero-indicators .active");
  await expect(active).toHaveCSS("background-clip", "padding-box");
  await expect(active).toHaveCSS("background-color", "rgb(217, 35, 45)");
});
