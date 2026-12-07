// Regression tests for the staff UX review (handoff/ux-review/staff.md); ids are the finding numbers.
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

test.describe("forms", () => {
  test("S5: the first click on Sačuvaj submits and shows every field's error, even after a blur error", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-school");
    const shown = page.evaluate(() => new Promise((r) => document.getElementById("weekModal").addEventListener("shown.bs.modal", r, { once: true })));
    await page.click("[data-action=add-week]");
    await shown;
    await page.fill("#week-capacity", "");
    await page.fill("#week-start", "2027-01-18");
    await page.fill("#week-end", "2027-01-15");
    // The end date keeps the focus, so the click below also blurs it.
    await page.evaluate(() => {
      window.__submits = 0;
      document.getElementById("week-form").addEventListener("submit", () => window.__submits++);
    });
    // A real press: down and up at the same point of the button.
    const box = await page.locator("#week-form [type=submit]").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator("#week-label-error")).toHaveText("Unesite naziv sedmice.");
    await expect(page.locator("#week-end-error")).toHaveText("Krajnji datum ne može biti prije početnog.");
    await expect(page.locator("#week-capacity-error")).toHaveText("Unesite broj mjesta.");
    expect(await page.evaluate(() => window.__submits)).toBe(1);
  });

  test("S5: a valid form is saved with one click while a field still has the focus", async ({ page }) => {
    const api = await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-team");
    await page.click("[data-action=add-instructor]");
    await page.fill("#instructor-name", "Lejla");
    await page.fill("#instructor-surname", "Hodžić");
    await page.selectOption("#instructor-licence", "U2");
    await page.fill("#instructor-password", "dugalozinka1");
    await page.fill("#instructor-email", "lejla@example.com");
    await page.click("#instructor-form [type=submit]");
    await expect(page.locator("#instructorModal")).toBeHidden();
    expect(api.calls.filter((c) => c.method === "POST" && c.path === "instructors")).toHaveLength(1);
  });

  test("S5: leaving a field with a wrong value shows no message until the form is submitted", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-team");
    await page.click("[data-action=add-instructor]");
    await page.fill("#instructor-email", "nije-email");
    await page.focus("#instructor-name");
    await expect(page.locator("#instructor-email-error")).toHaveCount(0);
    await page.click("#instructor-form [type=submit]");
    await expect(page.locator("#instructor-email-error")).toHaveText("Unesite ispravnu email adresu.");
    await expect(page.locator("#instructor-name-error")).toHaveText("Unesite ime.");
    // Once shown, the message follows the value.
    await page.fill("#instructor-email", "lejla@example.com");
    await expect(page.locator("#instructor-email-error")).toBeHidden();
  });
});

const LONG_NOTE = "Alergija na kikiriki i orašaste plodove, nosi EpiPen u jakni; roditelj dolazi po dijete u 15:30 kod kase";
function bigSchool() {
  const week = (id, label, start, end) => ({ id, label, start_date: start, end_date: end, capacity: 30, spots_left: 10, is_active: 1 });
  const kid = (id, first, last, allergies) => ({
    booking_id: id, user_name: "Amra", user_surname: "Hadžiselimović-Kovačević", child_first_name: first, child_last_name: last,
    phone_number: "+38761222333", date_of_birth: "2016-05-01", ski_level: "napredni",
    address: "Ulica Maršala Tita 123, 71000 Sarajevo, Bosna i Hercegovina", allergies, is_vegetarian: 1, status: "confirmed"
  });
  return [
    { week: week(11, "Sedmica 1", daysFromToday(3), daysFromToday(7)), bookings: [kid(601, "Muhamed-Abdurahman", "Hadžiselimović", LONG_NOTE), kid(602, "Lejla", "Anić", "")] },
    { week: week(12, "Sedmica 2", daysFromToday(10), daysFromToday(14)), bookings: [kid(603, "Tarik", "Begić", "Laktoza")] }
  ];
}

test.describe("admin: ski-school sign-ups", () => {
  for (const width of [320, 576, 768, 990, 1024, 1280]) {
    test(`S1: allergy notes and the cancel button are visible at ${width} px without sideways scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await installMockApi(page, { data: { adminSchool: bigSchool() } });
      await loginAs(page, "admin");
      await gotoView(page, "admin_panel");
      await page.click("#tab-school");
      const group = page.locator('#school-bookings details[data-group="school:11"]');
      await expect(group).toHaveAttribute("open", "");
      const section = await page.locator("#school-bookings").boundingBox();
      const note = group.locator('td[data-label="Napomene"]').first();
      await expect(note).toContainText("EpiPen");
      const cancel = group.locator('[data-action="delete-booking"][data-id="601"]');
      await expect(cancel).toHaveText("Otkaži");
      for (const box of [await note.boundingBox(), await cancel.boundingBox()]) {
        expect(box.x).toBeGreaterThanOrEqual(section.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(section.x + section.width + 1);
      }
      const scroll = await group.locator(".table-responsive").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(scroll).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }

  test("S2/S3: on a phone only the upcoming week is open, and a closed week opens on tap", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await installMockApi(page, { data: { adminSchool: bigSchool() } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-school");
    await expect(page.locator("#school-bookings .panel-section")).toHaveCount(0);
    await expect(page.locator('#school-bookings details[data-group="school:11"]')).toHaveAttribute("open", "");
    const later = page.locator('#school-bookings details[data-group="school:12"]');
    await expect(later).not.toHaveAttribute("open", "");
    await expect(later.locator("summary")).toContainText("Sedmica 2");
    await later.locator("summary").click();
    await expect(later.locator('td[data-label="Napomene"]')).toContainText("Laktoza");
  });

  test("S6: cancelling a sign-up names the child and the week", async ({ page }) => {
    const api = await installMockApi(page, { data: { adminSchool: bigSchool() } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-school");
    await page.click('[data-action="delete-booking"][data-id="602"]');
    await expect(page.locator("#confirm-modal-message")).toContainText("Otkazati prijavu: Lejla Anić, Sedmica 1 (");
    await expect(page.locator("#confirm-modal-ok")).toHaveText("Otkaži prijavu");
    await page.click("#confirm-modal-ok");
    await expect.poll(() => api.calls.some((c) => c.method === "DELETE" && c.path === "bookings/602")).toBe(true);
  });
});

test.describe("admin: private lessons", () => {
  function lessons() {
    const l = (id, client, days, time, extra = {}) => ({ booking_id: id, client_name: client, client_phone: "+38761111222", date: daysFromToday(days), start_time: time, session_type: "Private_instruction", num_of_hours: 2, status: "confirmed", ...extra });
    return {
      "Iman Sijerčić": [l(503, "Kasni Klijent", 3, "13:00:00"), l(501, "Ana Anić", 0, "10:00:00"), l(502, "Sutrašnji Klijent", 1, "09:00:00")],
      "Vedad Šarić": [l(504, "Mak Dalilić", 1, "14:00:00"), l(505, "Ilma Ćatić", 5, "09:00:00")]
    };
  }

  test("S8: lessons are sorted by date and time, and Danas / Sutra / Sve filter them", async ({ page }) => {
    await installMockApi(page, { data: { adminPrivate: lessons() } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    const iman = page.locator('#private-bookings details[data-group="private:Iman Sijerčić"]');
    await expect(iman.locator('td[data-label="Klijent"]')).toHaveText(["Ana Anić", "Sutrašnji Klijent", "Kasni Klijent"]);
    await expect(page.locator('label[for="private-day-today"]')).toHaveText("Danas 1");
    await expect(page.locator('label[for="private-day-tomorrow"]')).toHaveText("Sutra 2");
    await expect(page.locator('label[for="private-day-all"]')).toHaveText("Sve 5");
    await page.click('label[for="private-day-tomorrow"]');
    await expect(page.locator('#private-bookings td[data-label="Klijent"]')).toHaveText(["Sutrašnji Klijent", "Mak Dalilić"]);
    await page.click('label[for="private-day-today"]');
    await expect(page.locator('#private-bookings td[data-label="Klijent"]')).toHaveText(["Ana Anić"]);
    await expect(page.locator('#private-bookings details[data-group="private:Vedad Šarić"]')).toHaveCount(0);
    await page.click('label[for="private-day-all"]');
    await expect(page.locator('#private-bookings td[data-label="Klijent"]')).toHaveCount(5);
  });

  test("S8: the lesson type column appears when the API sends service_name", async ({ page }) => {
    const data = lessons();
    data["Iman Sijerčić"][0].service_name = "1 na 2";
    await installMockApi(page, { data: { adminPrivate: data } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await expect(page.locator('#private-bookings td[data-label="Vrsta"]', { hasText: "1 na 2" })).toHaveCount(1);
    await expect(page.locator('#private-bookings td[data-label="Vrsta"]', { hasText: "Privatna instrukcija" })).toHaveCount(4);
  });

  test("S8: the admin's private bookings show the lesson type from GET admin/bookings/private", async ({ page }) => {
    // The default mock answers like the API does now: every row carries service_name.
    await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    const group = page.locator('#private-bookings details[data-group="private:Iman Sijerčić"]');
    await expect(group.locator("thead th")).toHaveText(["Datum", "Vrijeme", "Klijent", "Telefon", "Vrsta", "Akcije"]);
    await expect(group.locator('td[data-label="Vrsta"]')).toHaveText(["1 na 2"]);
  });

  test("S8: without service_name (older API) the lesson type column stays out", async ({ page }) => {
    const data = lessons();
    await installMockApi(page, { data: { adminPrivate: data } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await expect(page.locator('#private-bookings td[data-label="Klijent"]').first()).toBeVisible();
    await expect(page.locator('#private-bookings th', { hasText: "Vrsta" })).toHaveCount(0);
    await expect(page.locator('#private-bookings td[data-label="Vrsta"]')).toHaveCount(0);
  });

  test("S6/S7: the cancel button says Otkaži and the dialog names client, day, time and instructor", async ({ page }) => {
    await installMockApi(page, { data: { adminPrivate: lessons() } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    const button = page.locator('[data-action="delete-booking"][data-id="504"]');
    await expect(button).toHaveText("Otkaži");
    await expect(button).toHaveAccessibleName(/^Otkaži: Mak Dalilić, /);
    await button.click();
    const [y, m, d] = daysFromToday(1).split("-");
    await expect(page.locator("#confirm-modal-message")).toContainText(`Otkazati čas: Mak Dalilić, `);
    await expect(page.locator("#confirm-modal-message")).toContainText(`${d}.${m}.${y}. 14:00–16:00 (Vedad Šarić)?`);
    await expect(page.locator("#confirm-modal-ok")).toHaveText("Otkaži čas");
  });

  test("S3: on a phone only the instructor with the next lesson is open; a group stays as the admin left it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await installMockApi(page, { data: { adminPrivate: lessons() } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    const iman = page.locator('#private-bookings details[data-group="private:Iman Sijerčić"]');
    const vedad = page.locator('#private-bookings details[data-group="private:Vedad Šarić"]');
    await expect(iman).toHaveAttribute("open", "");
    await expect(vedad).not.toHaveAttribute("open", "");
    await vedad.locator("summary").click();
    await page.click('label[for="private-day-tomorrow"]');
    await page.click('label[for="private-day-all"]');
    await expect(vedad).toHaveAttribute("open", "");
  });
});

test.describe("admin: other tabs", () => {
  test("S10: a long e-mail wraps and the instructor buttons stay in the table at 768 px", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await installMockApi(page, {
      data: { instructors: [{ id: 2, name: "Muhamed-Abdurahman", surname: "Hadžiselimović", licence: "Asistent učitelja", image_url: null, username: "muhamed.abdurahman.hadziselimovic.instruktor@skiunisport-bjelasnica.com" }] }
    });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-team");
    const scroll = await page.locator("#pane-team .table-responsive").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(scroll).toBeLessThanOrEqual(0);
  });

  test("S20: prices get a thousands separator", async ({ page }) => {
    await installMockApi(page, { data: { services: [{ id: 1, name: "Sezona", description: "", price: 100000, category: "other", ski_level: null }] } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-services");
    await expect(page.locator('#services-body td[data-label="Cijena"]')).toHaveText("100.000 KM");
  });

  test("S21: consecutive closed days are one row that opens into days with Ponovo otvori", async ({ page }) => {
    const api = await installMockApi(page, {
      data: { blocked: [3, 4, 5, 6].map((n) => ({ date: daysFromToday(n), reason: "Vjetar" })).concat([{ date: daysFromToday(9), reason: "Vjetar" }]) }
    });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-closed");
    await expect(page.locator("#blocked-list > li")).toHaveCount(2);
    const run = page.locator("#blocked-list > li.blocked-run");
    await expect(run.locator("summary")).toContainText("4 dana");
    await run.locator("summary").click();
    await run.locator(`[data-action=unblock][data-id="${daysFromToday(4)}"]`).click();
    await expect(page.locator("#confirm-modal-ok")).toHaveText("Ponovo otvori");
    await page.click("#confirm-modal-ok");
    await expect.poll(() => api.calls.some((c) => c.method === "DELETE" && c.path === "admin/blocked-dates/" + daysFromToday(4))).toBe(true);
  });

  test("S19: an empty weeks list is plain text on a phone, not a card", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await installMockApi(page, { data: { weeks: [], adminSchool: [] } });
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-school");
    await expect(page.locator("#weeks-body")).toContainText("Nema sedmica.");
    const border = await page.locator("#weeks-body tr").evaluate((el) => getComputedStyle(el).borderTopWidth);
    expect(border).toBe("0px");
  });
});

test.describe("instructor panel", () => {
  test("S9: on a phone the save button follows the screen while there are unsaved changes", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 480 });
    const api = await installMockApi(page, { data: { availability: [], instructorBookings: [] } });
    await loginAs(page, "instructor");
    await gotoView(page, "instructor_panel");
    await expect(page.locator("#save-bar")).toBeHidden();
    await expect(page.locator("#save-availability")).toBeHidden();
    const last = page.locator(`.day-toggle[data-date="${daysFromToday(13)}"]`);
    await last.scrollIntoViewIfNeeded();
    await last.click();
    const bar = page.locator("#save-availability-bar");
    await expect(bar).toHaveText("Sačuvaj promjene (1)");
    // Back up to the first days: the grid's end (and the bar's own place) is below the screen.
    await page.locator("#availability-title").evaluate((el) => el.scrollIntoView({ block: "start" }));
    // The page scrolls smoothly; the bar reaches the bottom of the screen once the grid's end has left it.
    await expect.poll(async () => { const b = await bar.boundingBox(); return Math.round(b.y + b.height); }).toBe(480 - 12);
    const box = await bar.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    await bar.click();
    await expect(page.locator(".toast-success")).toContainText("Dostupnost je sačuvana");
    await expect(page.locator("#save-bar")).toBeHidden();
    expect(api.calls.filter((c) => c.method === "POST" && c.path === "availability").map((c) => c.body)).toEqual([{ date: daysFromToday(13), status: "active" }]);
  });

  test("S9: leaving with unsaved changes asks first; staying keeps the changes, leaving drops them", async ({ page }) => {
    const api = await installMockApi(page, { data: { availability: [], instructorBookings: [] } });
    await loginAs(page, "instructor");
    await gotoView(page, "instructor_panel");
    await page.click(`.day-toggle[data-date="${daysFromToday(3)}"]`);
    await page.click('#nav-links a[data-view="services"]');
    await expect(page.locator("#confirm-modal-message")).toHaveText("Niste sačuvali promjene dostupnosti (1). Napustiti stranicu bez spremanja?");
    await page.click("#confirm-modal .btn-outline-secondary");
    await expect(page.locator("#confirm-modal")).toBeHidden();
    await expect(page.locator("section#view-instructor_panel.is-active")).toBeVisible();
    expect(new URL(page.url()).hash).toBe("#instructor_panel");
    await expect(page.locator("#save-availability")).toHaveText("Sačuvaj promjene (1)");

    await page.click('#nav-links a[data-view="services"]');
    await page.click("#confirm-modal-ok");
    await expect(page.locator("section#view-services.is-active")).toBeVisible();
    expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/usluge/");
    // Coming back shows the saved state, and nothing was sent.
    await page.goBack();
    await expect(page.locator("section#view-instructor_panel.is-active")).toBeVisible();
    await expect(page.locator(`.day-toggle[data-date="${daysFromToday(3)}"]`)).toContainText("Nedostupan");
    await expect(page.locator("#save-availability")).toBeDisabled();
    expect(api.calls.filter((c) => c.method === "POST" || c.method === "PUT")).toEqual([]);
  });

  test("S9: Odjava with unsaved changes asks first", async ({ page }) => {
    await installMockApi(page, { data: { availability: [], instructorBookings: [] } });
    await loginAs(page, "instructor");
    await gotoView(page, "instructor_panel");
    await page.click(`.day-toggle[data-date="${daysFromToday(3)}"]`);
    await page.click("#auth-button");
    await expect(page.locator("#confirm-modal-message")).toContainText("Niste sačuvali promjene dostupnosti");
    await page.click("#confirm-modal .btn-outline-secondary");
    await expect(page.locator("#confirm-modal")).toBeHidden();
    await expect(page.locator("#auth-button")).toHaveText("Odjava");
    await page.click("#auth-button");
    await page.click("#confirm-modal-ok");
    await expect(page.locator("#auth-button")).toHaveText("Prijava");
    await expect(page.locator("section#view-home.is-active")).toBeVisible();
  });

  test("S9: without changes the panel is left without a question", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "instructor");
    await gotoView(page, "instructor_panel");
    await page.click('#nav-links a[data-view="services"]');
    await expect(page.locator("section#view-services.is-active")).toBeVisible();
    await expect(page.locator("#confirm-modal")).toBeHidden();
  });

  test("S9: reloading with unsaved changes gets the browser's leave question", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "beforeunload dialogs are only reported reliably by Chromium");
    await installMockApi(page, { data: { availability: [], instructorBookings: [] } });
    await loginAs(page, "instructor");
    await gotoView(page, "instructor_panel");
    await page.click(`.day-toggle[data-date="${daysFromToday(3)}"]`);
    const seen = [];
    let answered = Promise.resolve();
    // The answer must have reached the browser before the test ends, or closing the context fails.
    page.on("dialog", (d) => { seen.push(d.type()); answered = d.dismiss().catch(() => {}); });
    await page.close({ runBeforeUnload: true });
    await expect.poll(() => seen).toEqual(["beforeunload"]);
    await answered;
  });

  test("S23: from 576 px the day grid's columns are Pon … Ned", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "instructor");
    await gotoView(page, "instructor_panel");
    const tiles = page.locator(".day-toggle");
    // Every tile in the first column is a Monday.
    const firstColumnNames = await tiles.evaluateAll((els) => {
      const left = Math.min(...els.map((e) => e.getBoundingClientRect().left));
      return els.filter((e) => Math.abs(e.getBoundingClientRect().left - left) < 2).map((e) => e.querySelector(".day-name").textContent);
    });
    expect(new Set(firstColumnNames)).toEqual(new Set(["Pon"]));
  });
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test.describe("photos and gallery", () => {
  test("S6/S25: deleting a gallery photo shows that photo in the dialog", async ({ page }) => {
    await installMockApi(page, {
      data: { gallery: [{ type: "image", key: "gallery/a1.jpg", url: "assets/img/gallery/gallery2.jpg", thumb: "assets/img/gallery/gallery2-thumb.jpg" }] }
    });
    await loginAs(page, "admin");
    await gotoView(page, "home");
    const del = page.locator(".gallery-delete");
    await expect(del).toHaveAccessibleName("Obriši fotografiju 1");
    await expect(del).toHaveClass(/btn-light/);
    await del.click();
    await expect(page.locator("#confirm-modal-message")).toHaveText("Obrisati ovu fotografiju iz galerije?");
    await expect(page.locator("#confirm-modal-message img.confirm-image")).toHaveAttribute("src", /gallery2-thumb\.jpg$/);
    await page.click("#confirm-modal .btn-outline-secondary");
    await expect(page.locator("#confirm-modal")).toBeHidden();
    // The next dialog does not keep the picture.
    await page.evaluate(() => { UI.confirm("Druga potvrda?"); });
    await expect(page.locator("#confirm-modal-message")).toHaveText("Druga potvrda?");
    await expect(page.locator("#confirm-modal-message img")).toHaveCount(0);
  });

  test("S12: the gallery file picker is in Bosnian and names the chosen files", async ({ page }) => {
    await installMockApi(page, { data: { gallery: [{ type: "image", key: "gallery/a1.jpg", url: "assets/img/gallery/gallery2.jpg" }] } });
    await loginAs(page, "admin");
    await gotoView(page, "home");
    await expect(page.locator('label[for="gallery-media-input"]')).toHaveText("Izaberite datoteke");
    await expect(page.locator("#gallery-media-name")).toHaveText("Nije izabrano");
    await page.click("#gallery-upload-form [type=submit]");
    await expect(page.locator(".toast-error")).toContainText("Izaberite slike ili video");
    await page.setInputFiles("#gallery-media-input", [
      { name: "staza.png", mimeType: "image/png", buffer: PNG },
      { name: "vrh.png", mimeType: "image/png", buffer: PNG }
    ]);
    await expect(page.locator("#gallery-media-name")).toHaveText("2 datoteke");
    await page.setInputFiles("#gallery-media-input", [{ name: "staza.png", mimeType: "image/png", buffer: PNG }]);
    await expect(page.locator("#gallery-media-name")).toHaveText("staza.png");
  });

  test("S12/S13: editing an instructor shows the current photo and previews a new one", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "admin_panel");
    await page.click("#tab-team");
    await page.click('[data-action=edit-instructor][data-id="2"]');
    await expect(page.locator("#instructor-image-preview")).toHaveAttribute("src", /assets\/img\/team\/Iman\.jpg$/);
    await expect(page.locator("#instructor-image-name")).toHaveText("Trenutna fotografija");
    await page.setInputFiles("#instructor-image", { name: "nova.png", mimeType: "image/png", buffer: PNG });
    await expect(page.locator("#instructor-image-name")).toHaveText("nova.png");
    await expect(page.locator("#instructor-image-preview")).toHaveAttribute("src", /^blob:/);
    // Bootstrap ignores a close while the modal is still fading in, so retry until it has gone.
    await expect(async () => {
      await page.click("#instructorModal .btn-close", { timeout: 1000 });
      await expect(page.locator("#instructorModal")).toBeHidden({ timeout: 1500 });
    }).toPass();
    await page.click("[data-action=add-instructor]");
    await expect(page.locator("#instructor-image-preview")).toHaveAttribute("src", /default\.svg$/);
    await expect(page.locator("#instructor-image-name")).toHaveText("Nije izabrana");
  });
});

test.describe("small fixes", () => {
  test("S15: the toast close button is a 44 px target", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await installMockApi(page);
    await gotoView(page, "home");
    await page.evaluate(() => UI.toast.error("Probna poruka koja je dovoljno duga da pređe u drugi red na telefonu."));
    const box = await page.locator("#toast-container .toast-close-button").boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    const toast = await page.locator("#toast-container .toast-error").boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(toast.x + toast.width + 1);
  });

  test("S24: the phone booking summary starts with the client", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "admin");
    await gotoView(page, "booking");
    await page.click('label.choice-card:has(input[value="privateInstruction"])');
    await page.selectOption("#booking-service", "82");
    await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), daysFromToday(1));
    await page.selectOption("#booking-instructor-select", "3");
    await page.click('.slot[data-hour="10"]');
    await page.selectOption("#booking-hours", "2");
    const first = page.locator("#booking-summary > div").first();
    await expect(first).toHaveText("InstruktorVedad Šarić");
    await page.fill("#participant-first-name", "Ana");
    await page.fill("#participant-last-name", "Anić");
    await page.fill("#participant-phone", "61 222 333");
    await expect(first).toHaveText("KlijentAna Anić (+387 61 222 333)");
    await expect(page.locator("#booking-summary > div").nth(1)).toHaveText("InstruktorVedad Šarić");
  });
});
