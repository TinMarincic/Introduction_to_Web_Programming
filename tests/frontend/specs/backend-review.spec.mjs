// Frontend side of the launch-day backend review fixes: cancellation cutoff, duplicate
// ski-school sign-ups, daily limits in hours, gallery upload one file per request.
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday, sarajevoToday } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const lesson = (id, date, start, extra = {}) => ({
  id, session_type: "Private_instruction", date, start_time: start, num_of_hours: 1, status: "confirmed",
  service_name: "1 na 1", instructor_name: "Iman", instructor_surname: "Sijerčić", ...extra
});
const signup = (id, start, end) => ({
  id, session_type: "Ski_school", date: null, start_time: null, num_of_hours: null, status: "confirmed",
  week_label: "Sedmica", week_start_date: start, week_end_date: end, first_name: "Lejla", last_name: "Anić",
  date_of_birth: "2016-05-01", ski_level: "početnik", phone_number: "+38761111222", is_vegetarian: 0
});

test("a lesson that has started and a running ski-school week offer no cancel button, with a reason", async ({ page }) => {
  await installMockApi(page, {
    data: {
      myBookings: [
        lesson(401, sarajevoToday(), "00:00:00"),
        lesson(402, daysFromToday(2), "10:00:00"),
        signup(403, daysFromToday(-1), daysFromToday(3)),
        signup(404, daysFromToday(5), daysFromToday(9))
      ]
    }
  });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  const card = (id) => page.locator(`.booking-card[data-booking-id="${id}"]`);
  await expect(card(401).locator("[data-cancel]")).toHaveCount(0);
  await expect(card(401).locator(".booking-locked")).toHaveText("Čas je počeo, pa ga više nije moguće otkazati. Kontaktirajte nas ako trebate pomoć.");
  await expect(card(401).locator(".booking-locked a")).toHaveAttribute("href", "/kontakt/");
  await expect(card(402).locator("[data-cancel]")).toBeVisible();
  await expect(card(403).locator("[data-cancel]")).toHaveCount(0);
  await expect(card(403).locator(".booking-locked")).toContainText("Sedmica je počela, pa prijavu više nije moguće otkazati.");
  await expect(card(404).locator("[data-cancel]")).toBeVisible();
});

test("the admin can still cancel a lesson that has started", async ({ page }) => {
  const api = await installMockApi(page, { data: { myBookings: [lesson(405, sarajevoToday(), "00:00:00")] } });
  await loginAs(page, "admin");
  await gotoView(page, "booking");
  await page.click('[data-cancel="405"]');
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-success")).toBeVisible();
  expect(api.calls.some((c) => c.method === "DELETE" && c.path === "bookings/405")).toBe(true);
});

test("a cancellation refused because the lesson started meanwhile shows the reason and refreshes the list", async ({ page }) => {
  // The list was loaded while the lesson had not started; the API now refuses.
  const api = await installMockApi(page, {
    data: { myBookings: [lesson(406, daysFromToday(1), "10:00:00")] },
    handlers: {
      "DELETE bookings/406": () => ({ status: 409, body: { error: "Čas je već počeo ili je završen, pa ga nije moguće otkazati. Za pomoć nas kontaktirajte.", code: "booking_started" } })
    }
  });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  const loads = () => api.calls.filter((c) => c.method === "GET" && c.path === "me/bookings").length;
  const before = loads();
  await page.click('[data-cancel="406"]');
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-error")).toContainText("Čas je već počeo ili je završen");
  await expect.poll(loads).toBeGreaterThan(before);
});

test("the same child twice in one week: the API's message is shown under the form", async ({ page }) => {
  await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "booking");
  const fill = async () => {
    await page.click('label.choice-card:has(input[value="skiSchool"])');
    await page.selectOption("#school-week", "11");
    await page.fill("#school-first-name", "Lejla");
    await page.fill("#school-last-name", "Anić");
    await page.fill("#school-dob", "2016-05-01");
    await page.selectOption("#school-level", "početnik");
    await page.fill("#school-phone", "61 123 456");
  };
  await fill();
  await page.click("#booking-submit");
  await expect(page.locator(".toast-success")).toContainText("školu skijanja");
  await expect(page.locator("#submit-error")).toBeHidden();
  await fill();
  await page.click("#booking-submit");
  await expect(page.locator("#submit-error")).toBeVisible();
  await expect(page.locator("#submit-error")).toHaveText("Ovo dijete je već prijavljeno za odabranu sedmicu.");
  await expect(page.locator("#week-error")).toBeHidden();
  // A different child goes through and clears the message.
  await page.fill("#school-first-name", "Amar");
  await page.click("#booking-submit");
  await expect(page.locator("#submit-error")).toBeHidden();
});

test("a daily limit (Retry-After in hours) is said in hours", async ({ page }) => {
  await installMockApi(page, {
    data: { myBookings: [lesson(407, daysFromToday(3), "10:00:00")] },
    handlers: {
      "DELETE bookings/407": () => ({ status: 429, body: { error: "Previše pokušaja. Pokušajte ponovo kasnije.", code: "rate_limited" }, headers: { "Retry-After": "82000", "Access-Control-Expose-Headers": "Retry-After" } })
    }
  });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('[data-cancel="407"]');
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-error")).toContainText("Previše pokušaja. Pokušajte ponovo za 23 sata.");
});

test("gallery upload sends one file per request and reports each failed file", async ({ page }) => {
  let n = 0;
  const api = await installMockApi(page, {
    data: { gallery: [{ type: "image", key: "gallery/a1.jpg", url: "assets/img/gallery/gallery2.jpg" }] },
    handlers: {
      "POST gallery": () => {
        n += 1;
        if (n === 2) return { status: 400, body: { error: "Slika ima previše piksela (najviše 24 MP). Smanjite je i pokušajte ponovo.", code: "upload_rejected" } };
        return { status: 201, body: { success: true, items: [{ key: `gallery/new${n}.png`, url: "assets/img/gallery/gallery3.jpg", type: "image" }], rejected: [] } };
      }
    }
  });
  await loginAs(page, "admin");
  await gotoView(page, "home");
  await page.setInputFiles("#gallery-media-input", [
    { name: "prva.png", mimeType: "image/png", buffer: PNG },
    { name: "velika.png", mimeType: "image/png", buffer: PNG },
    { name: "treca.png", mimeType: "image/png", buffer: PNG }
  ]);
  await page.click("#gallery-upload-form [type=submit]");
  const status = page.locator("#gallery-upload-status");
  await expect(status).toContainText("Otpremljeno 2 od 3.");
  await expect(status.locator("li")).toHaveText(["velika.png: Slika ima previše piksela (najviše 24 MP). Smanjite je i pokušajte ponovo."]);
  await expect(page.locator(".toast-warning")).toContainText("Neke datoteke nisu otpremljene.");
  const posts = api.calls.filter((c) => c.method === "POST" && c.path === "gallery");
  expect(posts.length).toBe(3);
  expect(posts.every((c) => c.body === "multipart")).toBe(true);
  await expect(page.locator("#gallery-media-name")).toHaveText("Nije izabrano");
});
