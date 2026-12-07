// Regression tests for the QA/UX and security review findings (ids in the test names).
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday, USERS } from "../mock-api.mjs";
import { gotoView, clickNav } from "./helpers.mjs";

const tomorrow = daysFromToday(1);
const pickDate = (page, iso) => page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), iso);
const choose = (page, type) => page.click(`label.choice-card:has(input[value="${type}"])`);

test.describe("booking form", () => {
  test("B1: after a failed submit the date has one error and the first click on a start time selects it", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await page.click("#booking-submit");
    const dateField = page.locator("#booking-date").locator("xpath=ancestor::div[contains(@class,'field')][1]");
    await expect(dateField.locator(".invalid-feedback:visible")).toHaveCount(1);
    await expect(dateField.locator(".invalid-feedback:visible")).toHaveText("Izaberite datum.");
    await expect(page.locator("#booking-service-error")).toHaveText("Izaberite vrstu časa.");
    await page.selectOption("#booking-service", "82");
    await page.click("#booking-date-display");
    await pickDate(page, tomorrow);
    await page.selectOption("#booking-instructor-select", "3");
    await page.click('.slot[data-hour="10"]');
    await expect(page.locator('.slot[data-hour="10"]')).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#booking-hours")).toBeEnabled();
    await expect(dateField.locator(".invalid-feedback:visible")).toHaveCount(0);
  });

  test("B21/B22: the visible date input has the label; only one start time is a tab stop", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await expect(page.getByLabel("Datum", { exact: true })).toHaveAttribute("id", "booking-date-display");
    await expect(page.locator("#booking-date-display")).not.toHaveAttribute("required", "");
    await pickDate(page, tomorrow);
    await page.selectOption("#booking-instructor-select", "2"); // 10:00-12:00 busy
    await expect(page.locator('#start-slots .slot[tabindex="0"]')).toHaveCount(1);
    await expect(page.locator('#start-slots .slot[tabindex="0"]')).toHaveAttribute("data-hour", "9");
    await page.focus('.slot[data-hour="9"]');
    await page.keyboard.press("ArrowRight");
    await expect(page.locator('.slot[data-hour="12"]')).toBeFocused();
    await expect(page.locator('.slot[data-hour="12"]')).toHaveAttribute("aria-checked", "true");
    await expect(page.locator('#start-slots .slot[tabindex="0"]')).toHaveAttribute("data-hour", "12");
    await page.keyboard.press("End");
    await expect(page.locator('.slot[data-hour="15"]')).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator("#booking-hours")).toBeFocused();
  });

  test("UX5: a summary with instructor, date, time, lesson type and price precedes the confirm button", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await expect(page.locator("#booking-summary")).toBeHidden();
    await page.selectOption("#booking-service", "82");
    await pickDate(page, tomorrow);
    await page.selectOption("#booking-instructor-select", "3");
    await page.click('.slot[data-hour="10"]');
    await page.selectOption("#booking-hours", "2");
    const d = new Date(tomorrow + "T12:00:00");
    const day = ["Ned", "Pon", "Uto", "Sri", "Čet", "Pet", "Sub"][d.getDay()];
    const [y, m, dd] = tomorrow.split("-");
    const rows = page.locator("#booking-summary > div");
    await expect(rows.locator("dt")).toHaveText(["Instruktor", "Datum", "Vrijeme", "Vrsta časa", "Cijena"]);
    await expect(rows.locator("dd")).toHaveText(["Vedad Šarić", `${day} ${dd}.${m}.${y}.`, "10:00–12:00", "1 na 1", "120 KM"]);
    await choose(page, "skiSchool");
    await page.selectOption("#school-week", "11");
    await page.selectOption("#school-level", "napredni");
    await expect(rows.locator("dd")).toHaveText(["Škola skijanja", "04.01. – 08.01.2027.", "Napredni", "280 KM"]);
  });

  test("B9-B11: days without a free instructor are disabled; without the endpoint (404) every day stays open", async ({ page }) => {
    const blocked = daysFromToday(2);
    await installMockApi(page, { data: { unavailableDays: [blocked] } });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await expect.poll(() => page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.isEnabled(d), blocked)).toBe(false);
    expect(await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.isEnabled(d), daysFromToday(3))).toBe(true);
  });

  test("B11: a 404 from GET availability/days leaves the calendar usable", async ({ page }) => {
    const api = await installMockApi(page, { handlers: { "GET availability/days": () => ({ status: 404, body: { error: "Nije pronađeno." } }) } });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await expect.poll(() => api.calls.filter((c) => c.path === "availability/days").length).toBe(1);
    const q = api.calls.find((c) => c.path === "availability/days").query;
    expect(q.from <= tomorrow && q.to > tomorrow).toBe(true);
    expect(await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.isEnabled(d), daysFromToday(2))).toBe(true);
    await expect(page.locator(".toast-error")).toHaveCount(0);
  });

  test("B25/B7: the lesson type select shows loading, then a cold-start note after 5 s", async ({ page }) => {
    let release;
    const gate = new Promise((r) => { release = r; });
    await installMockApi(page, { handlers: { "GET api/services": async () => { await gate; return null; } } });
    await loginAs(page, "user");
    await page.goto("/#booking");
    await choose(page, "privateInstruction");
    await expect(page.locator("#booking-service option").first()).toHaveText("Učitavanje usluga…");
    await expect(page.locator("#booking-service")).toBeDisabled();
    await expect(page.locator("#booking-service ~ .slow-note")).toContainText("Server se pokreće", { timeout: 9000 });
    release();
    await expect(page.locator("#booking-service")).toBeEnabled();
    await expect(page.locator(".slow-note")).toHaveCount(0);
  });

  test("ski school: the API picks the price from ski_level, so no service_id is sent", async ({ page }) => {
    const api = await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "skiSchool");
    await expect(page.locator('#school-week option[value="11"]')).toHaveText("4.–8. jan. · 73 mjesta");
    await page.selectOption("#school-week", "11");
    await page.fill("#school-first-name", "Lejla");
    await page.fill("#school-last-name", "Anić");
    await page.fill("#school-dob", "2016-05-01");
    await page.selectOption("#school-level", "početnik");
    await page.fill("#school-phone", "61 123 456");
    await page.click("#booking-submit");
    await expect(page.locator(".toast-success")).toBeVisible();
    const body = api.calls.find((c) => c.path === "bookings/ski-school").body;
    expect(body).not.toHaveProperty("service_id");
    expect(body.ski_level).toBe("početnik");
  });

  test("too_many_bookings and too_many_signups show the API's Bosnian message", async ({ page }) => {
    await installMockApi(page, {
      handlers: {
        "POST bookings": () => ({ status: 409, body: { error: "Možete imati najviše 5 aktivnih rezervacija. Za više termina nas kontaktirajte.", code: "too_many_bookings" } }),
        "POST bookings/ski-school": () => ({ status: 409, body: { code: "too_many_signups" } })
      }
    });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await page.selectOption("#booking-service", "82");
    await pickDate(page, tomorrow);
    await page.selectOption("#booking-instructor-select", "3");
    await page.click('.slot[data-hour="9"]');
    await page.selectOption("#booking-hours", "1");
    await page.click("#booking-submit");
    await expect(page.locator(".toast-error")).toContainText("najviše 5 aktivnih rezervacija");
    await choose(page, "skiSchool");
    await page.selectOption("#school-week", "11");
    await page.fill("#school-first-name", "Lejla");
    await page.fill("#school-last-name", "Anić");
    await page.fill("#school-dob", "2016-05-01");
    await page.selectOption("#school-level", "početnik");
    await page.fill("#school-phone", "61 123 456");
    await page.click("#booking-submit");
    await expect(page.locator(".toast-error", { hasText: "najveći dozvoljeni broj polaznika" })).toBeVisible();
  });

  test("UX15/B24/B12: my bookings show week dates and phone-booking participants, without a status badge", async ({ page }) => {
    await installMockApi(page, {
      data: {
        myBookings: [
          { id: 1, session_type: "Ski_school", week_label: "Sedmica 1 (4.–8. januar)", first_name: "Lejla", last_name: "Anić", phone_number: "+38761123456", date_of_birth: "2016-05-01", ski_level: "početnik", is_vegetarian: 0, status: "confirmed" },
          { id: 2, session_type: "Private_instruction", date: tomorrow, start_time: "10:00", num_of_hours: 1, service_name: "1 na 3", instructor_name: "Iman", instructor_surname: "Sijerčić", participant_first_name: "Telefonski", participant_last_name: "Klijent", participant_phone: "+38762333444", status: "confirmed" }
        ]
      }
    });
    await loginAs(page, "admin");
    await gotoView(page, "booking");
    const cards = page.locator(".booking-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("04.01. – 08.01.2027.");
    await expect(cards.nth(0)).toContainText("+387 61 123 456");
    await expect(cards.nth(1)).toContainText("Telefonski Klijent");
    await expect(cards.nth(1)).toContainText("+387 62 333 444");
    await expect(page.locator("#my-bookings-list .status")).toHaveCount(0);
  });

  test("UX11: the booking form uses specific messages, never the generic one", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await page.click("#booking-submit");
    await choose(page, "skiSchool");
    await page.click("#booking-submit");
    await expect(page.locator("#school-level-error")).toHaveText("Izaberite nivo skijanja.");
    await expect(page.locator("#booking-form")).not.toContainText("Ovo polje je obavezno.");
  });
});

test.describe("admin panel", () => {
  test("B8: decimal prices get a Bosnian message; ski_level is offered only for ski-school services", async ({ page }) => {
    const api = await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-services");
    await expect(page.locator("#services-body")).toContainText("Škola skijanja · Napredni");
    await page.click("[data-action=add-service]");
    await expect(page.locator("#service-level-field")).toBeHidden();
    await page.fill("#service-name", "Ski škola");
    await page.selectOption("#service-category", "ski_school");
    await expect(page.locator("#service-level-field")).toBeVisible();
    await page.selectOption("#service-level", "napredni");
    await page.fill("#service-price", "62.5");
    await page.click("#service-form [type=submit]");
    await expect(page.locator("#service-price-error")).toHaveText("Cijena se unosi u cijelim KM, bez decimala (npr. 60).");
    await page.fill("#service-price", "62");
    await page.click("#service-form [type=submit]");
    await expect(page.locator("#serviceModal")).toBeHidden();
    expect(api.calls.find((c) => c.method === "POST" && c.path === "api/services").body)
      .toEqual({ name: "Ski škola", category: "ski_school", description: "", price: 62, ski_level: "napredni" });
  });

  test("B16: weeks that have ended are folded behind a toggle and weeks show their dates", async ({ page }) => {
    await installMockApi(page, {
      data: {
        weeks: [
          { id: 1, label: "Jan 5–9 2026", start_date: "2026-01-05", end_date: "2026-01-09", capacity: 100, spots_left: 100, is_active: 0 },
          { id: 11, label: "Sedmica 1", start_date: "2027-01-04", end_date: "2027-01-08", capacity: 100, spots_left: 73, is_active: 1 }
        ],
        adminSchool: [
          { week: { id: 1, label: "Jan 5–9 2026", start_date: "2026-01-05", end_date: "2026-01-09", capacity: 100 }, bookings: [] },
          { week: { id: 11, label: "Sedmica 1", start_date: "2027-01-04", end_date: "2027-01-08", capacity: 100 }, bookings: [] }
        ]
      }
    });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-school");
    await expect(page.locator("#weeks-body tr")).toHaveCount(1);
    await expect(page.locator("#weeks-body")).toContainText("04.01. – 08.01.2027.");
    await expect(page.locator("#school-bookings .panel-group")).toHaveCount(1);
    await page.click("#toggle-past-weeks");
    await expect(page.locator("#weeks-body tr")).toHaveCount(2);
    await expect(page.locator("#toggle-past-weeks")).toHaveText("Sakrij prošle sedmice");
  });

  test("B6: on a phone the tables become cards with the action inside, and all tabs stay on screen", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    for (const id of ["#tab-private", "#tab-school", "#tab-services", "#tab-team", "#tab-closed"]) {
      const box = await page.locator(id).boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const action = page.locator('#private-bookings [data-action="delete-booking"]');
    const box = await action.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('#private-bookings td[data-label="Klijent"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.click("#tab-services");
    const edit = await page.locator("[data-action=edit-service]").first().boundingBox();
    expect(edit.x + edit.width).toBeLessThanOrEqual(375);
    await context.close();
  });

  test("B13: closing the resort for one day reports the result in Bosnian with formatted dates", async ({ page }) => {
    await installMockApi(page, { handlers: { "DELETE admin/bookings/range": () => ({ body: { message: "x", cancelled: 1 } }) } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-closed");
    const day = daysFromToday(9);
    const [y, m, d] = day.split("-");
    await page.fill("#range-start", day);
    await page.fill("#range-end", day);
    await page.click("#range-form [type=submit]");
    await page.click("#confirm-modal-ok");
    await expect(page.locator(".toast-success")).toContainText(`Otkazana 1 rezervacija. Blokiran je ${d}.${m}.${y}.`);
  });

  test("B17: toasts appear at the bottom, away from the page heading and its main button", async ({ page }) => {
    await installMockApi(page);
    await gotoView(page, "sign_in");
    await page.fill("#login-email", USERS.admin.username);
    await page.fill("#login-password", "correct-password");
    await page.click("#login-form [type=submit]");
    await expect(page.locator("section#view-admin_panel.is-active")).toBeVisible();
    const toast = await page.locator(".toast-success").boundingBox();
    const button = await page.locator('.panel-header a[href="/rezervacija/"]').boundingBox();
    expect(toast.y).toBeGreaterThan(button.y + button.height);
  });
});

test.describe("instructor panel", () => {
  test("UX4: 14 days, available days say so with a check, booked days show a badge, no legend", async ({ page }) => {
    await installMockApi(page, {
      data: {
        availability: [{ id: 900, date: daysFromToday(1), status: "active" }, { id: 901, date: daysFromToday(2), status: "active" }],
        instructorBookings: [{ booking_id: 501, client_name: "Ana Anić", phone: "+38761111222", date: daysFromToday(2), start_time: "10:00", session_type: "Private_instruction", service_name: "1 na 2", num_of_hours: 2, status: "confirmed" }]
      }
    });
    await loginAs(page, "instructor");
    await gotoView(page, "instructor_panel");
    await expect(page.locator(".day-toggle")).toHaveCount(14);
    await expect(page.locator(`.day-toggle[data-date="${daysFromToday(1)}"]`)).toContainText("Dostupan");
    await expect(page.locator(`.day-toggle[data-date="${daysFromToday(1)}"] .bi-check-lg`)).toHaveCount(1);
    await expect(page.locator(`.day-toggle[data-date="${daysFromToday(3)}"]`)).toContainText("Nedostupan");
    await expect(page.locator(`.day-toggle[data-date="${daysFromToday(2)}"] .booked-badge`)).toHaveText("Rezervisano");
    await expect(page.locator(".availability-legend")).toHaveCount(0);
    // B20: the lesson type the API sends; B12: formatted phone
    await expect(page.locator("#instructor-bookings")).toContainText("1 na 2");
    await expect(page.locator("#instructor-bookings")).toContainText("+387 61 111 222");
    await page.click(`.day-toggle[data-date="${daysFromToday(3)}"]`);
    await expect(page.locator(`.day-toggle[data-date="${daysFromToday(3)}"]`)).toContainText("Dostupan");
    await expect(page.locator("#save-availability")).toHaveText("Sačuvaj promjene (1)");
  });

  test("F6: Save stays disabled until the saved state is reloaded, so changes are sent once", async ({ page }) => {
    let slow = false;
    const api = await installMockApi(page, {
      handlers: { "GET me/availability": async () => { if (slow) await new Promise((r) => setTimeout(r, 2500)); return null; } }
    });
    await loginAs(page, "instructor");
    await gotoView(page, "instructor_panel");
    await page.click(`.day-toggle[data-date="${daysFromToday(4)}"]`);
    slow = true;
    await page.click("#save-availability");
    await expect(page.locator(".toast-success")).toContainText("Dostupnost je sačuvana");
    await expect(page.locator("#save-availability")).toBeDisabled();
    await page.locator("#save-availability").click({ force: true });
    await expect(page.locator("#save-availability")).toHaveText("Sačuvaj promjene", { timeout: 6000 });
    await expect(page.locator("#save-availability")).toBeDisabled();
    expect(api.calls.filter((c) => c.method === "POST" && c.path === "availability")).toHaveLength(1);
  });
});

test.describe("public pages", () => {
  test("UX9: night skiing appears once and the ski-school schedule comes from the weeks", async ({ page }) => {
    await installMockApi(page);
    await gotoView(page, "services");
    await expect(page.locator("#school-schedule")).toHaveText("2 sedmična termina: 04.–08.01. i 11.–15.01. 2027.");
    await expect(page.locator("#school-capacity")).toHaveText(", do 100 polaznika sedmično");
    await expect(page.getByText("Noćno skijanje", { exact: true })).toHaveCount(1);
    await expect(page.locator("#pricing-cards .pricing-item")).toHaveCount(4);
    await expect(page.locator("#pricing-cards .pricing-item").nth(0)).toContainText("Početnici");
    await expect(page.locator("#pricing-cards .pricing-item").nth(0)).toContainText("250");
    await expect(page.locator("#pricing-cards .pricing-item").nth(1)).toContainText("Napredni");
    await expect(page.locator("#pricing-cards .pricing-item").nth(1)).toContainText("280");
  });

  test("UX9: with no open weeks the schedule says so", async ({ page }) => {
    await installMockApi(page, { data: { weeks: [] } });
    await gotoView(page, "services");
    await expect(page.locator("#school-schedule")).toHaveText("Termini za sljedeću sezonu bit će objavljeni uskoro.");
    await expect(page.locator("#school-capacity")).toBeHidden();
  });

  test("UX8: team cards use the calmer placeholder, and photo paths with spaces and diacritics load", async ({ page }) => {
    const responses = [];
    page.on("response", (r) => { if (r.url().includes("/assets/img/team/")) responses.push(`${r.status()} ${decodeURIComponent(new URL(r.url()).pathname)}`); });
    await installMockApi(page);
    await gotoView(page, "team");
    await expect(page.locator("#team-list .team-member")).toHaveCount(3);
    await expect(page.locator('#team-list img[alt="Vedad Šarić"]')).toHaveAttribute("src", /default\.svg$/);
    await expect(page.locator('#team-list img[alt="Goran Crnoja"]')).toHaveAttribute("src", /\/assets\/img\/team\/Goran%20Crnoja%20U1\.jpg$/);
    await expect.poll(() => responses).toContain("200 /assets/img/team/Goran Crnoja U1.jpg");
    await expect(page.locator('#team-list a[href="#booking/instructor=6"]')).toBeVisible();
  });

  test("UX12: photos are lazy stills that open the lightbox; videos loop in their tile once it is on screen", async ({ page }) => {
    const media = [];
    page.on("request", (r) => { if (/gallery\d+\.mp4/.test(r.url())) media.push(r.url()); });
    await installMockApi(page);
    await gotoView(page, "home");
    await expect(page.locator("#gallery-grid .gallery-item")).toHaveCount(15);
    await expect(page.locator("#gallery-grid video")).toHaveCount(5);
    await expect(page.locator("#gallery-grid .play-badge")).toHaveCount(0);
    await expect(page.locator("#gallery-grid .is-video a")).toHaveCount(0);
    for (const img of await page.locator("#gallery-grid img").all()) await expect(img).toHaveAttribute("loading", "lazy");
    // The gallery is below the hero: nothing is downloaded until a clip scrolls into view.
    expect(media).toEqual([]);
    const first = page.locator("#gallery-grid video").first();
    for (const attr of ["muted", "loop", "playsinline"]) await expect(first).toHaveAttribute(attr, "");
    await expect(first).not.toHaveAttribute("controls", "");
    await first.scrollIntoViewIfNeeded();
    await expect.poll(() => first.evaluate((v) => !v.paused && v.currentTime > 0)).toBe(true);
    expect(media.some((u) => u.endsWith("gallery1.mp4"))).toBe(true);
    // A clip that has not been on screen has still not been requested.
    expect(media.some((u) => u.endsWith("gallery14.mp4"))).toBe(false);
    // Off screen again: it pauses.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => first.evaluate((v) => v.paused)).toBe(true);
    // Photos still open the lightbox, which holds photos only.
    await page.locator('#gallery-grid a[data-index="0"]').click();
    await expect(page.locator(".glightbox-container .gslide.current img")).toBeVisible();
    await expect(page.locator(".glightbox-container video")).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  test("UX12: with reduced motion a gallery clip does not play by itself and shows its controls", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await installMockApi(page);
    await gotoView(page, "home");
    const first = page.locator("#gallery-grid video").first();
    await first.scrollIntoViewIfNeeded();
    await expect(first).toHaveAttribute("controls", "");
    expect(await first.evaluate((v) => v.paused)).toBe(true);
    await context.close();
  });

  test("the About page shows its text on a phone browser (it used to stay invisible)", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1"
    });
    const page = await context.newPage();
    await installMockApi(page);
    await gotoView(page, "home");
    await gotoView(page, "about");
    const text = page.locator("#view-about .about-text");
    await expect(text).toBeVisible();
    expect(await text.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    expect(await page.locator("#view-about .about-video").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await context.close();
  });

  for (const lang of ["bs", "en"]) {
    test(`the About page's video loops by itself and is not a control (${lang})`, async ({ page }) => {
      const media = [];
      page.on("request", (r) => { if (/skijanje\.mp4/.test(r.url())) media.push(r.url()); });
      await installMockApi(page);
      await page.goto(lang === "en" ? "/en/about/" : "/o-nama/");
      const clip = page.locator("#view-about .about-video video");
      await expect(clip).toHaveCount(1);
      for (const attr of ["muted", "loop", "playsinline"]) await expect(clip).toHaveAttribute(attr, "");
      await expect(clip).not.toHaveAttribute("controls", "");
      await expect(clip).toHaveAttribute("aria-label", lang === "en" ? "Unisport ski school on Bjelašnica – video" : "Škola skijanja Unisport na Bjelašnici – video");
      expect(await clip.evaluate((v) => getComputedStyle(v).pointerEvents)).toBe("none");
      await clip.scrollIntoViewIfNeeded();
      await expect.poll(() => clip.evaluate((v) => !v.paused && v.currentTime > 0)).toBe(true);
      expect(media.length).toBeGreaterThan(0);
      // Leaving the page pauses it; coming back plays it again.
      await gotoView(page, "home", { lang });
      await expect.poll(() => clip.evaluate((v) => v.paused)).toBe(true);
      await gotoView(page, "about", { lang });
      await clip.scrollIntoViewIfNeeded();
      await expect.poll(() => clip.evaluate((v) => !v.paused)).toBe(true);
    });
  }

  test("with reduced motion the About page's video does not play by itself and shows its controls", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await installMockApi(page);
    await page.goto("/o-nama/");
    const clip = page.locator("#view-about .about-video video");
    await clip.scrollIntoViewIfNeeded();
    await expect(clip).toHaveAttribute("controls", "");
    expect(await clip.evaluate((v) => v.paused)).toBe(true);
    expect(await clip.evaluate((v) => getComputedStyle(v).pointerEvents)).not.toBe("none");
    await context.close();
  });

  test("B18: with reduced motion the hero video does not play", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    await installMockApi(page);
    await gotoView(page, "home");
    const video = page.locator(".hero-video");
    await expect(video).toHaveAttribute("poster", "/assets/video/homepage-poster.jpg");
    await page.waitForTimeout(500);
    expect(await video.evaluate((v) => v.paused)).toBe(true);
    await expect(video).not.toHaveAttribute("autoplay", "");
    await context.close();
  });

  for (const [name, viewport, mustNot, must] of [
    ["phone", { width: 390, height: 844 }, "pozadina1.jpg", "homepage-poster.jpg"],
    ["desktop", { width: 1280, height: 900 }, "homepage-poster.jpg", "pozadina1.jpg"]
  ]) {
    test(`B19: the ${name} hero downloads only its own media`, async ({ browser }) => {
      const context = await browser.newContext({ viewport, isMobile: name === "phone" });
      const page = await context.newPage();
      const urls = [];
      page.on("request", (r) => urls.push(r.url()));
      await installMockApi(page);
      await gotoView(page, "home");
      await page.waitForTimeout(500);
      expect(urls.some((u) => u.endsWith(mustNot))).toBe(false);
      expect(urls.some((u) => u.endsWith(must))).toBe(true);
      await context.close();
    });
  }

  test("UX13: touch targets on a phone are at least 44 px high", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "services");
    const sizes = {};
    sizes.auth = await page.locator("#auth-button").boundingBox();
    sizes.menu = await page.locator(".mobile-nav-toggle").boundingBox();
    sizes.price = await page.locator("#pricing-cards .pricing-item .btn").first().boundingBox();
    sizes.footer = await page.locator(".footer-links a").first().boundingBox();
    await gotoView(page, "booking");
    await choose(page, "skiSchool");
    sizes.veg = await page.locator('label[for="veg-yes"]').boundingBox();
    for (const [k, b] of Object.entries(sizes)) expect(b.height, k).toBeGreaterThanOrEqual(44);
    expect(sizes.menu.width).toBeGreaterThanOrEqual(44);
    await context.close();
  });

  test("UX13: calendar days, month arrows and phone country rows are at least 44 px on a phone", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await page.click("#booking-date-display");
    const calendar = page.locator(".flatpickr-calendar.open");
    await expect(calendar).toBeVisible();
    const days = await calendar.locator(".flatpickr-day").evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height]; }));
    expect(days.length).toBeGreaterThanOrEqual(28);
    for (const [w, h] of days) {
      // Sub-pixel layout can report 43.99997.
      expect(Math.round(w)).toBeGreaterThanOrEqual(44);
      expect(Math.round(h)).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: test.info().outputPath("calendar-375.png") });
    // flatpickr hides an arrow when no bookable day lies in that direction; show both to measure them.
    const arrows = await calendar.locator(".flatpickr-prev-month, .flatpickr-next-month").evaluateAll((els) => els.map((el) => {
      el.classList.remove("flatpickr-disabled");
      const r = el.getBoundingClientRect();
      return [r.width, r.height];
    }));
    expect(arrows.length).toBe(2);
    for (const [w, h] of arrows) {
      expect(Math.round(w)).toBeGreaterThanOrEqual(44);
      expect(Math.round(h)).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: test.info().outputPath("calendar-arrows-375.png") });
    const cal = await calendar.boundingBox();
    expect(cal.x).toBeGreaterThanOrEqual(0);
    expect(cal.x + cal.width).toBeLessThanOrEqual(375);
    await page.keyboard.press("Escape");

    await choose(page, "skiSchool");
    await page.click("#view-booking .iti__selected-flag:visible");
    const rows = page.locator(".iti__country-list:visible .iti__country");
    await expect(rows.first()).toBeVisible();
    const heights = await rows.evaluateAll((els) => els.slice(0, 12).map((el) => el.getBoundingClientRect().height));
    for (const h of heights) expect(Math.round(h)).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: test.info().outputPath("countries-375.png") });
    await context.close();
  });

  test("the selected admin tab is readable on a phone (white text on the red pill)", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    const active = page.locator(".panel-tabs .nav-link.active");
    await expect(active).toHaveCount(1);
    await expect(active).toHaveCSS("color", "rgb(255, 255, 255)");
    const colours = await active.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--accent)";
      el.appendChild(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(el).backgroundColor, accent];
    });
    expect(colours[0]).toBe(colours[1]);
    await context.close();
  });

  test("UX15: phone country names are Bosnian", async ({ page }) => {
    await installMockApi(page);
    await gotoView(page, "register");
    await page.click("#view-register .iti__selected-flag");
    await expect(page.locator('#view-register .iti__country[data-country-code="de"] .iti__country-name').first()).toHaveText("Njemačka");
    await expect(page.locator('#view-register .iti__country[data-country-code="ch"] .iti__country-name').first()).toHaveText("Švicarska");
  });
});

test.describe("accounts and reviews", () => {
  test("registration with any email shows the same neutral 'check your email' state", async ({ page }) => {
    await installMockApi(page);
    await gotoView(page, "register");
    await page.fill("#reg-name", "Ana");
    await page.fill("#reg-surname", "Anić");
    await page.fill("#reg-email", USERS.user.username);
    await page.fill("#reg-phone", "61 123 456");
    await page.fill("#reg-password", "dovoljno-duga-lozinka");
    await page.click("#register-form [type=submit]");
    // The text is in the (hidden) template from the start: only "visible" proves the state was reached.
    await expect(page.locator("#register-done")).toBeVisible();
    await expect(page.locator("#register-done")).toContainText("Ako s ovom adresom već imate račun");
  });

  test("B14: opening the verification link again is not reported as an error", async ({ page }) => {
    await installMockApi(page, {
      handlers: { "POST auth/verify-email": (call) => (call.body.token === "used-token" ? { status: 400, body: { error: "Link nije važeći.", code: "invalid_token" } } : null) }
    });
    await page.goto("/#verify_email/token=good-token");
    await expect(page.locator(".toast-success")).toContainText("Email je potvrđen");
    await page.goto("/#home");
    await page.goto("/#verify_email/token=good-token");
    await expect(page.locator(".toast-success", { hasText: "već potvrđen" })).toBeVisible();
    await page.goto("/#home");
    await page.goto("/#verify_email/token=used-token");
    await expect(page.locator(".toast-info")).toContainText("već iskorišten ili je istekao");
    await expect(page.locator(".toast-error")).toHaveCount(0);
  });

  test("F7: the admin can delete a review after confirming; users see no delete control", async ({ page }) => {
    const api = await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "reviews");
    await expect(page.locator("[data-action=delete-review]")).toHaveCount(2);
    await page.click('[data-action=delete-review][data-id="2"]');
    await expect(page.locator("#confirm-modal-message")).toContainText("Ilma Ćatić");
    await page.click("#confirm-modal-ok");
    await expect(page.locator(".toast-success")).toContainText("Recenzija je obrisana");
    expect(api.calls.filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual(["reviews/2"]);
  });

  test("F7: visitors and users see no delete control on reviews", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "reviews");
    await expect(page.locator(".review-item")).toHaveCount(2);
    await expect(page.locator("[data-action=delete-review]")).toHaveCount(0);
  });

  test("B15: after posting a review the button is hidden for the rest of the visit", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "reviews");
    await page.click("#add-review-container button");
    await page.click('label[for="grade-5"]');
    await page.click("#review-form [type=submit]");
    await expect(page.locator(".toast-success")).toBeVisible();
    await expect(page.locator("#add-review-container")).toBeHidden();
    await clickNav(page, "services");
    await clickNav(page, "reviews");
    await expect(page.locator(".review-item").first()).toBeVisible();
    await expect(page.locator("#add-review-container")).toBeHidden();
  });

  test("B7: a sign-in that waits for a sleeping server explains why after 5 s", async ({ page }) => {
    await installMockApi(page, { handlers: { "POST auth/login": async () => { await new Promise((r) => setTimeout(r, 7000)); return null; } } });
    await gotoView(page, "sign_in");
    await page.fill("#login-email", USERS.user.username);
    await page.fill("#login-password", "correct-password");
    await page.click("#login-form [type=submit]");
    await expect(page.locator("#login-form .slow-note")).toHaveCount(0);
    await expect(page.locator("#login-form .slow-note")).toContainText("Server se pokreće, ovo može potrajati do minute…", { timeout: 6500 });
    await expect(page.locator("section#view-home.is-active")).toBeVisible({ timeout: 9000 });
    await expect(page.locator(".slow-note")).toHaveCount(0);
  });

  test("B7: lists waiting for the server show the same note in place", async ({ page }) => {
    await installMockApi(page, { handlers: { "GET reviews": async () => { await new Promise((r) => setTimeout(r, 7000)); return null; } } });
    await page.goto("/#reviews");
    await expect(page.locator("#review-list .state-loading")).toBeVisible();
    await expect(page.locator("#review-list .state-loading")).toContainText("Server se pokreće", { timeout: 7000 });
    await expect(page.locator(".review-item")).toHaveCount(2, { timeout: 9000 });
    await expect(page.locator(".toast")).toHaveCount(0);
  });
});

test("F3: safeUrl allows only http(s) and same-origin paths and encodes file names", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "home");
  const out = await page.evaluate(() => {
    const cases = [
      "assets/img/team/Goran Crnoja U1.jpg", "assets/img/team/Anes Mešetović U1.jpg", "https://media.skiunisport.com/team/a.jpg",
      "http://example.com/x.jpg", "javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\nscript:alert(1)//%", "java\tscript:alert(1)",
      "\u0001javascript:alert(1)//%", "\u0001//evil.example/x.jpg%", " https://a.example/x.jpg", "https://a.example/x y.jpg",
      "//evil.example/x.jpg", "\\\\evil.example/x.jpg", "data:image/png;base64,AAAA", "vbscript:x", "https://a.example/\"onerror=x",
      "assets/<b>.jpg", "", "https://", "ftp://example.com/x"
    ];
    return Object.fromEntries(cases.map((c) => [JSON.stringify(c), Utils.safeUrl(c, "FALLBACK")]));
  });
  const origin = new URL(page.url()).origin;
  expect(out).toEqual({
    '"assets/img/team/Goran Crnoja U1.jpg"': `${origin}/assets/img/team/Goran%20Crnoja%20U1.jpg`,
    '"assets/img/team/Anes Mešetović U1.jpg"': `${origin}/assets/img/team/Anes%20Me%C5%A1etovi%C4%87%20U1.jpg`,
    '"https://media.skiunisport.com/team/a.jpg"': "https://media.skiunisport.com/team/a.jpg",
    '"http://example.com/x.jpg"': "http://example.com/x.jpg",
    '"javascript:alert(1)"': "FALLBACK",
    '"JaVaScRiPt:alert(1)"': "FALLBACK",
    '"java\\nscript:alert(1)//%"': "FALLBACK",
    '"java\\tscript:alert(1)"': "FALLBACK",
    '"\\u0001javascript:alert(1)//%"': "FALLBACK",
    '"\\u0001//evil.example/x.jpg%"': "FALLBACK",
    '" https://a.example/x.jpg"': "FALLBACK",
    '"https://a.example/x y.jpg"': "FALLBACK",
    '"//evil.example/x.jpg"': "FALLBACK",
    '"\\\\\\\\evil.example/x.jpg"': "FALLBACK",
    '"data:image/png;base64,AAAA"': "FALLBACK",
    '"vbscript:x"': "FALLBACK",
    '"https://a.example/\\"onerror=x"': "FALLBACK",
    '"assets/<b>.jpg"': "FALLBACK",
    '""': "FALLBACK",
    '"https://"': "FALLBACK",
    '"ftp://example.com/x"': "FALLBACK"
  });
});

test("F10/F12: templates are requested without .html; headers and markup follow the review", async ({ page, request }) => {
  const res = await request.get("/");
  const headers = res.headers();
  expect(headers["permissions-policy"]).not.toContain("interest-cohort");
  expect(headers["content-security-policy"]).toContain("style-src 'self';");
  const html = await res.text();
  expect(html).not.toMatch(/data-template="[^"]*\.html"/);
  const contact = await (await request.get("/tpl/contact")).text();
  expect(contact).toContain('referrerpolicy="strict-origin-when-cross-origin"');
  const redirect = await request.get("/tpl/contact.html", { maxRedirects: 0 });
  expect(redirect.status()).toBe(308);
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).not.toMatch(/\/tests\/|\/tools\//);
});
