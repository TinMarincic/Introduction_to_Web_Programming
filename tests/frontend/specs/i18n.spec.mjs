// Bosnian (default) and English: the dictionary, the "BS | EN" switch, English pages without Bosnian text,
// the main flows in English, API messages in English and the Bosnian-only staff panels.
import fs from "node:fs";
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday, defaultData, USERS } from "../mock-api.mjs";
import { gotoView, watchErrors } from "./helpers.mjs";
import { buildAll, readDictionary, TRANSLATED_SCRIPTS, PAGES } from "../../../tools/build-pages.mjs";
import { jsMessages, parseHtml } from "../../../tools/i18n.mjs";

const JS_DIR = new URL("../../../frontend/js/", import.meta.url);
const tomorrow = daysFromToday(1);

/* ---------- the dictionary ---------- */

test("every English text in tools/pages/i18n/en.json is used, and a missing one stops the build", () => {
  const dict = readDictionary();
  const files = buildAll({ dict: readDictionary() });
  const unusedHtml = Object.keys(dict.html).filter((k) => !files.usedHtmlKeys.has(k));
  expect(unusedHtml, "html entries no template uses").toEqual([]);
  const jsKeys = new Set(TRANSLATED_SCRIPTS.flatMap((f) => jsMessages(fs.readFileSync(new URL(f, JS_DIR), "utf8"))));
  expect(Object.keys(dict.js).filter((k) => !jsKeys.has(k)), "js entries no script uses").toEqual([]);

  const broken = readDictionary();
  delete broken.html["Naša priča"];
  expect(() => buildAll({ dict: broken })).toThrow(/about: Naša priča/);
  const brokenJs = readDictionary();
  delete brokenJs.js["Privatni čas je rezervisan."];
  expect(() => buildAll({ dict: brokenJs })).toThrow(/Privatni čas je rezervisan\./);
});

test("English texts keep the markup of the Bosnian ones (the same tags, ids and placeholders)", () => {
  const dict = readDictionary();
  const shape = (html) => {
    const tags = [];
    const walk = (el) => { for (const c of el.children) if (c.name) { tags.push(c.name + (/\sid="([^"]+)"/.exec(c.attrs) || [""])[0]); walk(c); } };
    walk(parseHtml(html));
    return tags.join(",");
  };
  for (const [bs, en] of Object.entries(dict.html)) expect(shape(en), bs).toBe(shape(bs));
  const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  for (const section of ["js", "api"]) {
    for (const [bs, en] of Object.entries(dict[section])) {
      expect(params(en), bs).toBe(params(bs.replace(/^(code|label):.*/, "")));
      if (/\|/.test(bs) && section === "js") expect(en.split("|"), bs).toHaveLength(2);
    }
  }
});

/* ---------- no Bosnian on English pages ---------- */

// Names and places that are the same in both languages (mock data and the site's address), and texts that stay as the
// API or the visitors wrote them (reviews, see docs/frontend.md).
const d = defaultData();
const NAMES = [...new Set([
  ...d.instructors.flatMap((i) => [i.name, i.surname]),
  ...d.reviews.map((r) => r.user_full_name).join(" ").split(" "),
  ...Object.values(USERS).flatMap((u) => [u.name, u.surname]),
  "Bjelašnica", "Bjelašnica's", "Babin Do", "Vučko", "Sarajevo", "Lejla", "Unisport", "WhatsApp"
])].sort((a, b) => b.length - a.length);
const BOSNIAN = /[čćžšđ]|\b(je|nije|za|ili|su|se|sa|da|ne|na|od|kod|već|Prijava|Odjava|Učitavanje|Izaberite|Unesite|Potvrdi|Odustani|Rezervišite|Sedmica|Cijena|termin|polaznik|Početna|Usluge|Kontakt)\b/i;

async function visibleTexts(page) {
  return page.evaluate(() => {
    const out = [];
    const skip = (el) => el.closest('script, style, noscript, .review-item blockquote, .lang-switch [lang="bs"], .gallery-admin');
    const visible = (el) => !!(el.offsetParent || el.getClientRects().length);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      const el = n.parentElement;
      if (!n.textContent.trim() || !el || skip(el) || !visible(el)) continue;
      out.push(n.textContent.trim());
    }
    document.querySelectorAll("select").forEach((s) => { if (visible(s) && !skip(s)) s.querySelectorAll("option").forEach((o) => out.push(o.textContent.trim())); });
    document.querySelectorAll("[aria-label], [alt], [placeholder], [title]").forEach((el) => {
      if (skip(el) || el.closest("section:not(.is-active)")) return;
      for (const a of ["aria-label", "alt", "placeholder", "title"]) if (el.getAttribute(a)) out.push(el.getAttribute(a));
    });
    out.push(document.title);
    return out;
  });
}

async function expectEnglish(page, where, extraNames = []) {
  const texts = await visibleTexts(page);
  const names = [...extraNames, ...NAMES].sort((a, b) => b.length - a.length);
  const bosnian = texts.map((t) => names.reduce((s, n) => s.split(n).join(" "), t)).filter((t) => BOSNIAN.test(t));
  expect(bosnian, where).toEqual([]);
  expect(texts.length, where).toBeGreaterThan(10);
}

test("the check finds Bosnian text (on a Bosnian page)", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/rezervacija/");
  await page.waitForLoadState("networkidle");
  const texts = await visibleTexts(page);
  const bosnian = texts.map((t) => NAMES.reduce((s, n) => s.split(n).join(" "), t)).filter((t) => BOSNIAN.test(t));
  expect(bosnian.length).toBeGreaterThan(10);
});

test("English pages logged out: every public page and the sign-in pages have no Bosnian text", async ({ page }) => {
  await installMockApi(page);
  for (const p of PAGES.filter((x) => x.lang === "en")) {
    await page.goto(p.path);
    await expect(page.locator(`section#view-${p.view}.is-active`)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectEnglish(page, p.path);
  }
  for (const view of ["sign_in", "register", "forgot_password", "reset_password"]) {
    await gotoView(page, view, { lang: "en" });
    await expectEnglish(page, "#" + view);
    // Empty forms: the validation messages.
    const submit = page.locator(`section#view-${view} form:visible [type=submit]`);
    if (await submit.count()) {
      await submit.click();
      await expect(page.locator(`section#view-${view} .invalid-feedback:visible`).first()).toBeVisible();
      await expectEnglish(page, "#" + view + " validation");
    }
  }
});

test("English pages signed in: home blocks, reviews, contact form, booking states and booking cards", async ({ page }) => {
  // The contact page's map is Google's page (WebKit keeps it loading): not part of this test.
  await page.route("https://www.google.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "" }));
  await installMockApi(page, { data: { myBookings: [
    { id: 401, session_type: "Private_instruction", date: daysFromToday(3), start_time: "10:00:00", num_of_hours: 2, status: "confirmed", service_name: "1 na 1", instructor_name: "Iman", instructor_surname: "Sijerčić" },
    { id: 402, session_type: "Private_instruction", date: daysFromToday(-1), start_time: "10:00:00", num_of_hours: 1, status: "confirmed", service_name: "1 na 2", instructor_name: "Goran", instructor_surname: "Crnoja" },
    { id: 403, session_type: "Ski_school", week_start_date: daysFromToday(-2), week_end_date: daysFromToday(2), first_name: "Lejla", last_name: "Anić", phone_number: "+38761123456", date_of_birth: "2016-05-01", ski_level: "početnik", is_vegetarian: 1, status: "confirmed" }
  ] } });
  await loginAs(page, "user");
  await page.goto("/en/");
  await expect(page.locator("#home-services .pricing-item")).toHaveCount(2);
  await expect(page.locator("#home-reviews .review-item")).toHaveCount(2);
  await expect(page.locator("#auth-button")).toHaveText("Sign out");
  await expectEnglish(page, "home");

  for (const view of ["services", "team", "reviews", "contact"]) {
    await page.click(`#nav-links a[data-view="${view}"]`);
    await expect(page.locator(`section#view-${view}.is-active`)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectEnglish(page, view);
  }
  await page.click("#contact-form [type=submit]");
  await expectEnglish(page, "contact validation");

  await page.click('#nav-links a[data-view="booking"]');
  await expect(page.locator(".booking-card")).toHaveCount(3);
  await expect(page.locator(".booking-locked")).toHaveCount(2);
  await expect(page.locator(".booking-locked a").first()).toHaveAttribute("href", "/en/contact/");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await page.click("#booking-submit");
  await expectEnglish(page, "booking validation");
  await page.selectOption("#booking-service", "82");
  await page.evaluate((dt) => document.querySelector("#booking-date")._flatpickr.setDate(dt, true), tomorrow);
  await page.selectOption("#booking-instructor-select", "2");
  await expect(page.locator('.slot[data-hour="10"]')).toContainText("booked");
  await page.click('.slot[data-hour="12"]');
  await page.selectOption("#booking-hours", "2");
  await expect(page.locator("#booking-summary")).toBeVisible();
  // English date: "Tue 8 Dec 2026"; 24-hour times.
  await expect(page.locator("#booking-summary")).toContainText(/Date\s*[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2} \d{4}/);
  await expect(page.locator("#booking-summary")).toContainText("12:00–14:00");
  await expect(page.locator("#booking-summary .summary-price")).toContainText("120 KM");
  await page.click("#booking-date-display");
  await expect(page.locator(".flatpickr-calendar.open .flatpickr-weekday").first()).toHaveText(/Mon/);
  await expectEnglish(page, "booking private");
  await page.evaluate(() => document.querySelector("#booking-date")._flatpickr.close());
  await page.click('label.choice-card:has(input[value="skiSchool"])');
  await page.selectOption("#school-week", "11");
  await page.selectOption("#school-level", "napredni");
  await expect(page.locator("#booking-summary")).toContainText("4–8 January 2027");
  await expect(page.locator("#booking-summary")).toContainText("Advanced");
  await expectEnglish(page, "booking ski school");

  await page.click('[data-cancel="401"]');
  await expect(page.locator("#confirm-modal-message")).toContainText("Do you want to cancel this booking: Private lesson,");
  await expectEnglish(page, "cancel dialog");
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-success .toast-message")).toHaveText("The booking has been cancelled.");
  await expect(page.locator(".booking-card")).toHaveCount(2);
});

/* ---------- flows in English ---------- */

test("English: register, then sign in, with English messages and the same request", async ({ page }) => {
  const api = await installMockApi(page);
  await gotoView(page, "register", { lang: "en" });
  await page.fill("#reg-name", "Li");
  await page.fill("#reg-surname", "O");
  await page.fill("#reg-email", "Li.O@Example.com");
  await page.fill("#reg-phone", "61 123 456");
  await page.fill("#reg-password", "short");
  await page.click("#register-form [type=submit]");
  await expect(page.locator("#reg-password-error")).toHaveText("The password must have at least 8 characters.");
  await page.fill("#reg-password", "long-enough-password");
  await page.click("#register-form [type=submit]");
  await expect(page.locator("#register-done")).toContainText("Check your email");
  expect(api.calls.find((c) => c.path === "auth/register").body).toEqual({
    name: "Li", surname: "O", username: "li.o@example.com", phone: "+387 61 123 456", password: "long-enough-password", lang: "en"
  });
  await page.click('#register-done a[href="#sign_in"]');
  await expect(page).toHaveURL(/\/en\/#sign_in$/);
  await page.fill("#login-email", USERS.user.username);
  await page.fill("#login-password", "wrong");
  await page.click("#login-form [type=submit]");
  await expect(page.locator("#login-alert")).toHaveText("Wrong email address or password.");
  await page.fill("#login-password", "correct-password");
  await page.click("#login-form [type=submit]");
  await expect(page.locator(".toast-success .toast-message")).toHaveText("Welcome, Ana!");
  await expect(page).toHaveURL(/\/en\/$/);
  await expect(page.locator("#auth-button")).toHaveText("Sign out");
});

test("English: private lesson and ski-school sign-up are booked with English confirmations", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "booking", { lang: "en" });
  await expect(page).toHaveURL(/\/en\/booking\/$/);
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await expect(page.locator("#booking-service option")).toHaveText(["Choose a type of lesson", "1 to 1 · 60 KM/hour", "1 to 2 · 80 KM/hour"]);
  await page.selectOption("#booking-service", "82");
  await page.evaluate((dt) => document.querySelector("#booking-date")._flatpickr.setDate(dt, true), tomorrow);
  await page.selectOption("#booking-instructor-select", "2");
  await page.click('.slot[data-hour="12"]');
  await expect(page.locator("#booking-hours option").nth(1)).toHaveText("1 hour (until 13:00)");
  await page.click("#booking-submit");
  await expect(page.locator(".toast-success .toast-message")).toHaveText("Your private lesson is booked.");
  expect(api.calls.find((c) => c.method === "POST" && c.path === "bookings").body).toEqual(
    { instructor_id: 2, service_id: 82, date: tomorrow, start_time: "12:00", num_of_hours: 1, lang: "en" });

  await page.click('label.choice-card:has(input[value="skiSchool"])');
  await expect(page.locator("#school-week option")).toHaveText(["Choose a week", "4–8 Jan · 73 places", "11–15 Jan · full"]);
  await page.selectOption("#school-week", "11");
  await page.fill("#school-first-name", "Lejla");
  await page.fill("#school-last-name", "Anić");
  await page.fill("#school-dob", "2016-03-02");
  await page.selectOption("#school-level", "početnik");
  await page.fill("#school-phone", "61 222 333");
  await page.click("#booking-submit");
  await expect(page.locator(".toast-success", { hasText: "Your ski school sign-up has been received." })).toBeVisible();
  expect(api.calls.find((c) => c.path === "bookings/ski-school").body).toMatchObject({ week_id: 11, ski_level: "početnik", lang: "en" });
});

test("English: API errors are shown in English (by message, pattern or code), unknown ones as the API sent them", async ({ page }) => {
  let reply = { status: 409, body: { error: "Instruktor je već zauzet u ovom terminu.", code: "slot_taken" } };
  await installMockApi(page, { handlers: { "POST bookings": () => reply } });
  await loginAs(page, "user");
  await gotoView(page, "booking", { lang: "en" });
  const book = async () => {
    await page.click('label.choice-card:has(input[value="privateInstruction"])');
    await page.selectOption("#booking-service", "82");
    await page.evaluate((dt) => document.querySelector("#booking-date")._flatpickr.setDate(dt, true), tomorrow);
    await page.selectOption("#booking-instructor-select", "2");
    await page.click('.slot[data-hour="13"]');
    await page.click("#booking-submit");
  };
  await book();
  await expect(page.locator("#start-error")).toHaveText("The instructor is already booked at this time.");
  reply = { status: 409, body: { error: "Možete imati najviše 3 aktivnih rezervacija. Za više termina nas kontaktirajte.", code: "too_many_bookings" } };
  await page.click('.slot[data-hour="14"]');
  await page.click("#booking-submit");
  await expect(page.locator(".toast-error", { hasText: "You can have at most 3 active bookings. Please contact us for more lessons." })).toBeVisible();
  reply = { status: 400, body: { error: "Neka nova poruka.", code: "date_in_past" } };
  await page.click("#booking-submit");
  await expect(page.locator(".toast-error", { hasText: "This date is in the past." })).toBeVisible();
  reply = { status: 429, body: { error: "Previše pokušaja. Pokušajte ponovo kasnije.", code: "rate_limited" }, headers: { "Retry-After": "120", "Access-Control-Expose-Headers": "Retry-After" } };
  await page.click("#booking-submit");
  await expect(page.locator(".toast-error", { hasText: "Too many attempts. Please try again in 2 minutes." })).toBeVisible();
  reply = { status: 400, body: { error: "Nepoznata greška.", code: "something_new" } };
  await page.click("#booking-submit");
  await expect(page.locator(".toast-error", { hasText: "Nepoznata greška." })).toBeVisible();
});

test("English: the reset link at /en/ and the contact form", async ({ page }) => {
  const api = await installMockApi(page);
  await page.goto("/en/#reset_password/token=reset-token-1234567890&email=ana%40example.com");
  await expect(page.locator("#reset-form")).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.pathname + location.hash)).toBe("/en/#reset_password");
  await page.fill("#reset-password-input", "new-password-123");
  await page.click("#reset-form [type=submit]");
  await expect(page.locator(".toast-success .toast-message")).toHaveText("Your password has been changed. Please sign in with the new password.");
  await expect.poll(() => page.evaluate(() => location.pathname + location.hash)).toBe("/en/#sign_in");
  await expect(page.locator("#login-email")).toHaveValue("ana@example.com");
  expect(api.calls.find((c) => c.path === "auth/reset-password").body).toEqual({ token: "reset-token-1234567890", password: "new-password-123" });

  await page.fill("#login-password", "correct-password");
  await page.click("#login-form [type=submit]");
  await page.click('#nav-links a[data-view="contact"]');
  await page.fill("#contact-subject", "Lessons");
  await page.fill("#contact-message", "Hello");
  await page.click("#contact-form [type=submit]");
  await expect(page.locator("#contact-result")).toHaveText("Your message has been sent. Thank you, we will get back to you soon!");
  expect(api.calls.find((c) => c.path === "contact").body).toEqual({ subject: "Lessons", message: "Hello", lang: "en" });
});

test("English: a review can be written and the verification link works under /en/", async ({ page }) => {
  const api = await installMockApi(page);
  await page.goto("/en/#verify_email/token=good-token");
  await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
  await expect(page.locator(".toast-success .toast-message")).toHaveText("Your email address is confirmed. You can now sign in.");
  await expect.poll(() => page.evaluate(() => location.pathname + location.hash)).toBe("/en/#sign_in");
  expect(api.calls.find((c) => c.path === "auth/verify-email").body).toEqual({ token: "good-token" });

  await page.fill("#login-email", USERS.user.username);
  await page.fill("#login-password", "correct-password");
  await page.click("#login-form [type=submit]");
  await page.click('#nav-links a[data-view="reviews"]');
  await page.click("#add-review-container button");
  await page.click("#review-form [type=submit]");
  await expect(page.locator("#review-form .invalid-feedback:visible")).toHaveText("Please choose a rating.");
  await expectEnglish(page, "review form");
  await page.click('label[for="grade-5"]');
  await page.click("#review-form [type=submit]");
  await expect(page.locator(".toast-success .toast-message", { hasText: "Thank you for your review!" })).toBeVisible();
});

/* ---------- the language switch, sessions and staff panels ---------- */

test("the switch goes to the same page in the other language and follows client-side navigation", async ({ page }) => {
  await installMockApi(page);
  const switchLinks = () => page.evaluate(() => [...document.querySelectorAll(".lang-switch a")].map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")]));
  const alternates = () => page.evaluate(() => [...document.querySelectorAll('link[rel="alternate"]')].map((l) => [l.hreflang, new URL(l.href).pathname]));
  await page.goto("/usluge/");
  expect(await switchLinks()).toEqual([["BS", "/usluge/", "true"], ["EN", "/en/services/", null]]);
  await page.click('.lang-switch a[hreflang="en"]');
  await expect(page).toHaveURL(/\/en\/services\/$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("section#view-services.is-active h1")).toHaveText("Lessons and prices");

  // Client-side navigation stays in English and moves the switch and the hreflang links along.
  await page.evaluate(() => { window.__noReload = true; });
  await page.click('#nav-links a[href="/en/about/"]');
  await expect(page.locator("section#view-about.is-active")).toBeVisible();
  expect(await switchLinks()).toEqual([["BS", "/o-nama/", null], ["EN", "/en/about/", "true"]]);
  expect(await alternates()).toEqual([["bs", "/o-nama/"], ["en", "/en/about/"], ["x-default", "/o-nama/"]]);
  await page.click("#auth-button");
  await expect(page).toHaveURL(/\/en\/#sign_in$/);
  expect(await switchLinks()).toEqual([["BS", "/#sign_in", null], ["EN", "/en/#sign_in", "true"]]);
  expect(await page.evaluate(() => window.__noReload)).toBe(true);
  await page.click('.lang-switch a[hreflang="bs"]');
  await expect(page).toHaveURL(/\/#sign_in$/);
  await expect(page.locator("section#view-sign_in.is-active h1")).toHaveText("Prijava");
  expect(await switchLinks()).toEqual([["BS", "/#sign_in", "true"], ["EN", "/en/#sign_in", null]]);
});

test("the switch is inside the mobile menu on a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true });
  const page = await context.newPage();
  await installMockApi(page);
  await page.goto("/kontakt/");
  await expect(page.locator(".lang-switch")).toBeHidden();
  await page.click(".mobile-nav-toggle");
  await expect(page.locator('.lang-switch a[hreflang="en"]')).toBeVisible();
  const box = await page.locator('.lang-switch a[hreflang="en"]').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  await page.click('.lang-switch a[hreflang="en"]');
  await expect(page).toHaveURL(/\/en\/contact\/$/);
  await context.close();
});

test("one session in both languages; staff panels are Bosnian only", async ({ page }) => {
  // WebKit logs "Load failed" for requests cut off by the page loads this test makes on purpose.
  const errors = watchErrors(page, { ignore: [/Load failed/] });
  await installMockApi(page);
  await loginAs(page, "instructor");
  await page.goto("/en/");
  await expect(page.locator("#auth-button")).toHaveText("Sign out");
  await expect(page.locator('#nav-links a[data-view="instructor_panel"]')).toHaveAttribute("href", "/#instructor_panel");
  await page.click('#nav-links a[data-view="instructor_panel"]');
  await expect(page).toHaveURL(/\/#instructor_panel$/);
  await expect(page.locator("section#view-instructor_panel.is-active")).toBeVisible();
  await expect(page.locator("#auth-button")).toHaveText("Odjava");
  // An English address of a panel goes to the Bosnian panel.
  await page.goto("/en/#instructor_panel");
  await expect(page).toHaveURL(/\/#instructor_panel$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "bs");
  await expect(page.locator("section#view-instructor_panel.is-active")).toBeVisible();
  expect(errors).toEqual([]);
});

test("signing in on an English page as an instructor lands on the Bosnian panel", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "sign_in", { lang: "en" });
  await page.fill("#login-email", USERS.instructor.username);
  await page.fill("#login-password", "correct-password");
  await page.click("#login-form [type=submit]");
  await expect(page).toHaveURL(/\/#instructor_panel$/);
  await expect(page.locator("section#view-instructor_panel.is-active")).toBeVisible();
});

/* ---------- the content entered in production (read from the live API on 7 Dec 2026) ---------- */

const LIVE = {
  services: [
    { id: 4, name: "Ski Škola za Početnike", description: "Termini: 04.01 - 08.01 ; 11.01 - 15.01 ; 18.01 - 22.01 ; 25.01 - 29.01", price: 640, category: "ski_school", ski_level: "početnik" },
    { id: 5, name: "Ski Škola za Napredne", description: "Termini: 04.01 - 08.01 ; 11.01 - 15.01 ; 18.01 - 22.01 ; 25.01 - 29.01", price: 740, category: "ski_school", ski_level: "napredni" },
    { id: 82, name: "1 na 1", description: "jedan polaznik i jedan instruktor. Potpuno prilagođen trening vašem tempu, znanju i samopouzdanju na skijama", price: 60, category: "private_instruction", ski_level: null },
    { id: 83, name: "1 na 2", description: "idealno za parove, prijatelje ili braću/sestre koji žele učiti zajedno uz puno individualne pažnje instruktora", price: 100, category: "private_instruction", ski_level: null },
    { id: 84, name: "1 na 3", description: "mala, kompaktna grupa od tri polaznika gdje se i dalje zadržava visok nivo individualnog pristupa, ali uz dodatnu zabavu i motivaciju u društvu.", price: 120, category: "private_instruction", ski_level: null },
    { id: 85, name: "1 na 4", description: "mala, kompaktna grupa od četiri polaznika gdje se i dalje zadržava visok nivo individualnog pristupa, ali uz dodatnu zabavu i motivaciju u društvu.", price: 140, category: "private_instruction", ski_level: null },
    // A small edit by the admin (case, spaces, a full stop) still finds the translation.
    { id: 86, name: "  Nesto pored ponuđenih opcija. ", description: "ukoliko želite drugačiju kombinaciju (npr. veći broj polaznika, poseban termin, specifičan tip treninga i sl.), kontaktirajte nas kako bismo provjerili mogućnosti i prilagodili ponudu vašim željama", price: null, category: "private_instruction", ski_level: null }
  ],
  instructors: [
    { id: 192, name: "Amila", surname: "Bilal", licence: "Asistent učitelja", image_url: null },
    { id: 186, name: "Zerina", surname: "Čajić", licence: "Asistent učitelja", image_url: null },
    { id: 92, name: "Ilma", surname: "Ćatović", licence: "U1", image_url: null },
    { id: 108, name: "Haris", surname: "Šarić", licence: "U2", image_url: null },
    { id: 193, name: "Anes", surname: "Škamo", licence: " asistent učitelja", image_url: null }
  ],
  weeks: [
    { id: 5, label: "4.–8. januar 2027.", start_date: "2027-01-04", end_date: "2027-01-08", capacity: 100, spots_left: 40, is_active: 1 },
    { id: 6, label: "11.–15. januar 2027.", start_date: "2027-01-11", end_date: "2027-01-15", capacity: 100, spots_left: 0, is_active: 1 }
  ]
};
const LIVE_NAMES = LIVE.instructors.flatMap((i) => [i.name, i.surname]);

test("production content (services, licences, weeks) shows in English on /en/, /en/services/, /en/team/ and /en/booking/", async ({ page }) => {
  await installMockApi(page, { data: { ...LIVE, available: { default: [192, 92] }, busy: {},
    myBookings: [{ id: 501, session_type: "Ski_school", week_label: "4.–8. januar 2027.", week_start_date: "2027-01-04", week_end_date: "2027-01-08",
      first_name: "Lejla", last_name: "Anić", phone_number: "+38761123456", date_of_birth: "2016-05-01", ski_level: "napredni", is_vegetarian: 0, status: "confirmed" }] } });
  await loginAs(page, "user");
  await page.goto("/en/");
  await expect(page.locator("#home-services .pricing-item")).toHaveCount(2);
  await expect(page.locator("#home-services")).toContainText("1 to 1 · 1 to 2 · 1 to 3 · 1 to 4 · Something else");
  await expectEnglish(page, "/en/", LIVE_NAMES);

  await page.click('#nav-links a[data-view="services"]');
  await expect(page.locator("#pricing-cards .pricing-item")).toHaveCount(7);
  const cards = page.locator("#pricing-cards .pricing-item");
  await expect(cards.nth(0)).toContainText("Ski school for beginners");
  await expect(cards.nth(0)).toContainText("Dates: 04.01 - 08.01 ; 11.01 - 15.01 ; 18.01 - 22.01 ; 25.01 - 29.01");
  await expect(cards.nth(1)).toContainText("Ski school for advanced skiers");
  await expect(cards.nth(2)).toContainText("one student and one instructor. Training fully adapted to your pace, skills and confidence on skis");
  await expect(cards.nth(6)).toContainText("Something else");
  await expect(cards.nth(6)).toContainText("if you would like a different combination");
  await expectEnglish(page, "/en/services/", LIVE_NAMES);

  await page.click('#nav-links a[data-view="team"]');
  await expect(page.locator("#team-list .team-member")).toHaveCount(5);
  await expect(page.locator("#team-list .licence")).toHaveText(["Assistant instructor", "Assistant instructor", "U1", "U2", "Assistant instructor"]);
  await expectEnglish(page, "/en/team/", LIVE_NAMES);

  await page.click('#nav-links a[data-view="booking"]');
  await expect(page.locator(".booking-card .booking-when")).toHaveText("4–8 January 2027");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await expect(page.locator("#booking-service option")).toHaveText(["Choose a type of lesson", "1 to 1 · 60 KM/hour", "1 to 2 · 100 KM/hour",
    "1 to 3 · 120 KM/hour", "1 to 4 · 140 KM/hour", "Something else"]);
  await page.selectOption("#booking-service", "86");
  await page.evaluate((dt) => document.querySelector("#booking-date")._flatpickr.setDate(dt, true), tomorrow);
  await page.selectOption("#booking-instructor-select", "192");
  await page.click('.slot[data-hour="9"]');
  await expect(page.locator("#booking-summary")).toContainText("Something else");
  await expectEnglish(page, "/en/booking/ private", LIVE_NAMES);
  await page.click('label.choice-card:has(input[value="skiSchool"])');
  await expect(page.locator("#school-week option")).toHaveText(["Choose a week", "4–8 Jan · 40 places", "11–15 Jan · full"]);
  await page.selectOption("#school-week", "5");
  await page.selectOption("#school-level", "početnik");
  await expect(page.locator("#booking-summary")).toContainText("4–8 January 2027");
  await expect(page.locator("#booking-summary")).toContainText("640 KM");
  await expectEnglish(page, "/en/booking/ ski school", LIVE_NAMES);
});
