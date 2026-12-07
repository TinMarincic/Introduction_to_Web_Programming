// Every API string that reaches the page must be shown as text, never parsed as HTML.
// The checks do not rely on script execution (the CSP would stop it anyway): each payload carries a
// data-pwn attribute, so any element created from API data is counted, and the payload text itself
// must be visible. The whole file runs with the site's CSP and with CSP bypassed, on Bosnian and on English pages
// (the staff panels are Bosnian only).
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday, USERS } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

const P1 = '<img src=x data-pwn=1 onerror="window.__xss=1">';
const P2 = '"><b data-pwn=2>b</b><script>window.__xss=2</script>';
const P3 = "'><i data-pwn=3 onmouseover=window.__xss=3>i</i>";
const P4 = "</p><svg data-pwn=4 onload=window.__xss=4></svg>";
const P5 = "`<u data-pwn=5>u</u>`";
const BAD_URLS = [
  "javascript:window.__xss=6",
  "java\nscript:window.__xss=7//%",
  "\u0001javascript:window.__xss=8//%",
  "\u0001//evil.example/x.jpg%",
  " javascript:window.__xss=9",
  "data:text/html,<b data-pwn=10>x</b>",
  "//evil.example/y.jpg"
];

async function expectInert(page, selector, texts) {
  await page.waitForTimeout(150);
  expect(await page.locator("[data-pwn]").count(), "elements created from API data").toBe(0);
  const visible = await page.locator(selector).innerText();
  for (const t of texts) expect(visible, `visible text of ${selector}`).toContain(t);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
}

for (const [bypassCSP, lang] of [[false, "bs"], [true, "bs"], [false, "en"], [true, "en"]]) {
  test.describe((bypassCSP ? "XSS without CSP" : "XSS with CSP") + (lang === "en" ? " (English)" : ""), () => {
    test.use({ bypassCSP });

    test("reviews: names and notes are text (also in the admin's delete control)", async ({ page }) => {
      await installMockApi(page, { data: { reviews: [{ id: 1, grade: 5, note: P1 + P4, user_full_name: P2, created_at: "2026-01-01" }, { id: 2, grade: 3, note: P5, user_full_name: P3 }] } });
      await loginAs(page, "admin");
      await gotoView(page, "reviews", { lang });
      await expect(page.locator("[data-action=delete-review]")).toHaveCount(2);
      await expectInert(page, "#review-list", [P1 + P4, P2, P3, P5]);
      await page.locator("[data-action=delete-review]").first().click();
      await expect(page.locator("#confirm-modal-message")).toContainText(P2);
      await expectInert(page, "#confirm-modal", [P2]);
    });

    test("team: instructor data is text and unsafe photo URLs fall back to the placeholder", async ({ page }) => {
      await installMockApi(page, {
        data: { instructors: BAD_URLS.map((url, i) => ({ id: i + 1, name: P1, surname: P2, licence: P3 + i, image_url: url })) }
      });
      await gotoView(page, "team", { lang });
      await expectInert(page, "#team-list", [P1, P2, P3 + "0"]);
      const srcs = await page.locator("#team-list img").evaluateAll((imgs) => imgs.map((i) => i.getAttribute("src")));
      expect(srcs).toHaveLength(BAD_URLS.length);
      for (const src of srcs) expect(src).toBe("/assets/img/team/default.svg");
    });

    test("prices and the ski-school schedule are text", async ({ page }) => {
      await installMockApi(page, {
        data: { services: [{ id: 1, name: P1, description: P2, price: 10, category: "private_instruction" }, { id: 2, name: P3, description: P4, price: null, category: "ski_school", ski_level: P5 }] }
      });
      await gotoView(page, "services", { lang });
      await expectInert(page, "#pricing-cards", [P1, P2, P3, P4]);
    });

    if (lang === "bs") test("admin panel: bookings, ski school, services, instructors, weeks and closed days are text", async ({ page }) => {
      await installMockApi(page, {
        data: {
          adminPrivate: { [P1]: [{ booking_id: 1, client_name: P2, client_phone: P3, date: daysFromToday(1), start_time: "10:00", num_of_hours: 1, status: P4 }] },
          adminSchool: [{ week: { id: 1, label: P3, capacity: 10, start_date: "2027-01-04", end_date: "2027-01-08" }, bookings: [{ booking_id: 2, user_name: P1, user_surname: P2, child_first_name: P3, child_last_name: P4, phone_number: P5, date_of_birth: P1, ski_level: P2, address: P3, allergies: P4, is_vegetarian: 0 }] }],
          services: [{ id: 3, name: P1, description: P2, price: 1, category: P3, ski_level: P4 }],
          instructors: [{ id: 4, name: P1, surname: P2, licence: P3, username: P4, image_url: BAD_URLS[1] }],
          weeks: [{ id: 5, label: P5, start_date: "2027-01-04", end_date: "2027-01-08", capacity: 1, spots_left: 1, is_active: 1 }],
          blocked: [{ date: daysFromToday(3), reason: P1 }]
        }
      });
      await loginAs(page, "admin");
      await gotoView(page, "admin_panel");
      await expectInert(page, "#private-bookings", [P1, P2, P3]);
      await page.click("#tab-school");
      await expectInert(page, "#pane-school", [P1, P2, P3, P4, P5]);
      await page.click("#tab-services");
      await expectInert(page, "#services-body", [P1, P2, P3]);
      await page.click("#tab-team");
      await expectInert(page, "#team-body", [P1, P2, P3, P4]);
      expect(await page.locator("#team-body img").getAttribute("src")).toBe("/assets/img/team/default.svg");
      await page.click("#tab-closed");
      await expectInert(page, "#blocked-list", [P1]);
      // Names also reach the confirm dialogs.
      await page.click("#tab-services");
      await page.click("[data-action=delete-service]");
      await expectInert(page, "#confirm-modal-message", [P1]);
    });

    test("booking: instructor and service options and the visitor's own bookings are text", async ({ page }) => {
      await installMockApi(page, {
        data: {
          instructors: [{ id: 2, name: P1, surname: P2 }],
          services: [{ id: 82, name: P3, price: 60, category: "private_instruction" }],
          myBookings: [
            { id: 1, session_type: "Ski_school", week_label: P1, first_name: P2, last_name: P3, phone_number: P4, date_of_birth: "2015-01-01", ski_level: P5, address: P1, is_vegetarian: 1, allergies: P2, status: P3 },
            { id: 2, session_type: "Private_instruction", date: daysFromToday(2), start_time: "10:00", num_of_hours: 1, instructor_name: P4, instructor_surname: P5, service_name: P1, participant_first_name: P2, participant_last_name: P3, participant_phone: P4 }
          ]
        }
      });
      await loginAs(page, "admin");
      await gotoView(page, "booking", { lang });
      await expectInert(page, "#my-bookings-list", [P1, P2, P3, P4, P5]);
      await page.click('label.choice-card:has(input[value="privateInstruction"])');
      await expect(page.locator("#booking-service option")).toHaveCount(2);
      expect(await page.locator("#booking-service option").nth(1).textContent()).toContain(P3);
      await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), daysFromToday(1));
      await expect(page.locator("#booking-instructor-select option")).toHaveCount(2);
      expect(await page.locator("#booking-instructor-select option").nth(1).textContent()).toBe(P1 + " " + P2);
      await page.selectOption("#booking-instructor-select", "2");
      await page.click('.slot[data-hour="12"]');
      await page.selectOption("#booking-hours", "1");
      await page.selectOption("#booking-service", "82");
      await expectInert(page, "#booking-summary", [P1 + " " + P2, P3]);
    });

    if (lang === "bs") test("instructor panel: client data is text", async ({ page }) => {
      await installMockApi(page, {
        data: { instructorBookings: [{ booking_id: 1, client_name: P1, phone: P2, date: daysFromToday(1), start_time: "10:00", session_type: P3, service_name: P4, num_of_hours: 1, status: P5 }] }
      });
      await loginAs(page, "instructor");
      await gotoView(page, "instructor_panel");
      await expectInert(page, "#instructor-bookings", [P1, P2, P4]);
    });

    test("API error messages and user names in toasts and alerts are text", async ({ page }) => {
      await installMockApi(page, {
        handlers: {
          "POST auth/login": (call) => call.body.username === "x@example.com"
            ? { status: 401, body: { error: P1 } }
            : { status: 200, body: { token: "token-user", user: { ...USERS.user, name: P2 } } }
        }
      });
      await gotoView(page, "sign_in", { lang });
      await page.fill("#login-email", "x@example.com");
      await page.fill("#login-password", "whatever");
      await page.click("#login-form [type=submit]");
      await expectInert(page, "#login-alert", [P1]);
      await page.fill("#login-email", "ana@example.com");
      await page.fill("#login-password", "whatever"); // cleared after the failed attempt
      await page.click("#login-form [type=submit]");
      await expect(page.locator(".toast-success")).toBeVisible();
      await expectInert(page, "#toast-container", [P2]);
    });

    test("API error messages under a form field are text (register; an English pattern with markup in its parameter)", async ({ page }) => {
      await installMockApi(page, { handlers: { "POST auth/register": () => ({ status: 400, body: { error: 'Polje "email ' + P1 + '" je obavezno.', code: "validation" } }) } });
      await gotoView(page, "register", { lang });
      await page.fill("#reg-name", "Li");
      await page.fill("#reg-surname", "O");
      await page.fill("#reg-email", "li.o@example.com");
      await page.fill("#reg-phone", "61 123 456");
      await page.fill("#reg-password", "long-enough-password");
      await page.click("#register-form [type=submit]");
      await expect(page.locator("#reg-email-error")).toBeVisible();
      await expectInert(page, "#reg-email-error", ["email " + P1]);
    });

    test("admin-entered texts shaped like dictionary entries or patterns are text", async ({ page }) => {
      await installMockApi(page, {
        data: { services: [
          { id: 1, name: "1 na 2 " + P1, description: "Termini: " + P2, price: 10, category: "private_instruction" },
          { id: 2, name: "Ski Škola za Početnike", description: "ukoliko " + P4, price: 5, category: "ski_school", ski_level: "početnik" }
        ], instructors: [{ id: 1, name: P3, surname: "x", licence: "Asistent učitelja " + P5, image_url: null }] }
      });
      await gotoView(page, "services", { lang });
      await expect(page.locator("#pricing-cards .pricing-item")).toHaveCount(2);
      await expectInert(page, "#pricing-cards", [P1, P2, P4]);
      await gotoView(page, "team", { lang });
      await expectInert(page, "#team-list", [P3, P5]);
    });

    test("gallery: unsafe media URLs are dropped and nothing runs when the lightbox opens", async ({ page }) => {
      await installMockApi(page, {
        data: {
          gallery: [
            ...BAD_URLS.map((url, i) => ({ key: "gallery/" + i, type: i % 2 ? "video" : "image", url })),
            { key: "gallery/ok", type: "image", url: "assets/img/gallery/gallery2.jpg" }
          ]
        }
      });
      await gotoView(page, "home", { lang });
      await expect(page.locator("#gallery-grid .gallery-item")).toHaveCount(1);
      const hrefs = await page.locator("#gallery-grid a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
      expect(hrefs).toEqual([expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/assets\/img\/gallery\/gallery2\.jpg$/)]);
      await page.click("#gallery-grid a");
      await expect(page.locator(".glightbox-container")).toBeVisible();
      expect(await page.locator(".glightbox-container iframe").count()).toBe(0);
      await expectInert(page, "body", []);
    });
  });
}
