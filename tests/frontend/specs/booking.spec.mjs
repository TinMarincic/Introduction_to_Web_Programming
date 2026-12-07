import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

const tomorrow = daysFromToday(1);

async function pickDate(page, iso) {
  await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), iso);
}

test("logged-out visitors see the sign-in prompt instead of the form", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "booking");
  await expect(page.locator("#booking-login")).toBeVisible();
  await expect(page.locator("#booking-form")).toBeHidden();
});

test("private lesson: busy slots are disabled and the request contains only contract fields", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await expect(page.locator("#private-fields")).toBeVisible();
  await expect(page.locator("#admin-participant")).toBeHidden();
  // only private-instruction services are offered
  await expect(page.locator("#booking-service option")).toHaveText(["Izaberite vrstu časa", "1 na 1 · 60 KM/sat", "1 na 2 · 80 KM/sat"]);
  await page.selectOption("#booking-service", "82");
  await pickDate(page, tomorrow);
  await page.selectOption("#booking-instructor-select", "2");
  await expect(page.locator('.slot[data-hour="10"]')).toBeDisabled();
  await expect(page.locator('.slot[data-hour="10"]')).toContainText("zauzeto");
  await expect(page.locator('.slot[data-hour="11"]')).toBeDisabled();
  await page.click('.slot[data-hour="12"]');
  await expect(page.locator("#booking-hours option")).toHaveCount(5); // placeholder + 1..4 h (closes at 16:00)
  await page.selectOption("#booking-hours", "2");
  await page.click("#booking-submit");
  await expect(page.locator(".toast-success")).toContainText("Privatni čas je rezervisan");
  const post = api.calls.find((c) => c.method === "POST" && c.path === "bookings");
  expect(post.body).toEqual({ instructor_id: 2, service_id: 82, date: tomorrow, start_time: "12:00", num_of_hours: 2, lang: "bs" });
  expect(post.auth).toBe("Bearer token-user");
});

test("private lesson: slot ending before a later booking limits the duration", async ({ page }) => {
  await installMockApi(page, { data: { busy: { "2": [{ start_time: "13:00", num_of_hours: 1 }] } } });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await pickDate(page, tomorrow);
  await page.selectOption("#booking-instructor-select", "2");
  await page.click('.slot[data-hour="11"]');
  await expect(page.locator("#booking-hours option")).toHaveText(["Izaberite trajanje", "1 sat (do 12:00)", "2 sata (do 13:00)"]);
});

test("private lesson: empty submit shows errors and sends nothing", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await page.click("#booking-submit");
  await expect(page.locator("#private-fields .invalid-feedback:visible").first()).toBeVisible();
  // No start time to choose yet, so no message about it.
  await expect(page.locator("#start-error")).toBeHidden();
  expect(api.calls.filter((c) => c.method === "POST")).toEqual([]);
});

test("private lesson: no instructors for a date shows a clear state", async ({ page }) => {
  await installMockApi(page, { data: { available: { default: [] } } });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await pickDate(page, tomorrow);
  await expect(page.locator("#instructor-note")).toBeVisible();
  await expect(page.locator("#booking-instructor-select")).toBeDisabled();
});

test("private lesson: a 409 conflict shows the API message and reloads slots", async ({ page }) => {
  const api = await installMockApi(page, { handlers: { "POST bookings": () => ({ status: 409, body: { error: "Instruktor je već zauzet u ovom terminu." } }) } });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await page.selectOption("#booking-service", "82");
  await pickDate(page, tomorrow);
  await page.selectOption("#booking-instructor-select", "2");
  await page.click('.slot[data-hour="14"]');
  await page.selectOption("#booking-hours", "1");
  const busyBefore = api.calls.filter((c) => c.path === "instructors/2/busy").length;
  await page.click("#booking-submit");
  await expect(page.locator("#start-error")).toHaveText("Instruktor je već zauzet u ovom terminu.");
  await expect(page.locator(".toast-error")).toHaveCount(0);
  await expect.poll(() => api.calls.filter((c) => c.path === "instructors/2/busy").length).toBe(busyBefore + 1);
});

test("admin booking by phone includes participant fields", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await expect(page.locator("#admin-participant")).toBeVisible();
  await page.fill("#participant-first-name", "Haris");
  await page.fill("#participant-last-name", "Hasić");
  await page.fill("#participant-phone", "61 123 456");
  await page.selectOption("#booking-service", "83");
  await pickDate(page, tomorrow);
  await page.selectOption("#booking-instructor-select", "3");
  await page.click('.slot[data-hour="9"]');
  await page.selectOption("#booking-hours", "3");
  await page.click("#booking-submit");
  await expect(page.locator(".toast-success")).toBeVisible();
  const post = api.calls.find((c) => c.method === "POST" && c.path === "bookings");
  expect(post.body).toEqual({
    instructor_id: 3, service_id: 83, date: tomorrow, start_time: "09:00", num_of_hours: 3,
    participant_first_name: "Haris", participant_last_name: "Hasić", participant_phone: "+387 61 123 456", lang: "bs"
  });
});

test("ski school: full weeks are disabled and the request has the contract fields", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="skiSchool"])');
  await expect(page.locator("#school-fields")).toBeVisible();
  await expect(page.locator('#school-week option[value="12"]')).toBeDisabled();
  await expect(page.locator('#school-week option[value="11"]')).toHaveText("4.–8. jan. · 73 mjesta");
  await expect(page.locator('#school-week option[value="12"]')).toHaveText("11.–15. jan. · popunjeno");
  await page.selectOption("#school-week", "11");
  await page.fill("#school-first-name", "Lejla");
  await page.fill("#school-last-name", "Anić");
  await page.fill("#school-dob", "2016-05-01");
  await page.selectOption("#school-level", "početnik");
  await page.fill("#school-phone", "61 123 456");
  await page.fill("#school-address", "Ilidža");
  await page.click('label[for="veg-yes"]');
  await page.fill("#school-allergies", "Kikiriki");
  await page.click("#booking-submit");
  await expect(page.locator(".toast-success")).toContainText("školu skijanja");
  const post = api.calls.find((c) => c.method === "POST" && c.path === "bookings/ski-school");
  expect(post.body).toEqual({
    week_id: 11, first_name: "Lejla", last_name: "Anić", phone_number: "+387 61 123 456", date_of_birth: "2016-05-01",
    ski_level: "početnik", address: "Ilidža", is_vegetarian: 1, allergies: "Kikiriki", lang: "bs"
  });
});

test("ski school: no open weeks shows one line with a contact link instead of the form", async ({ page }) => {
  await installMockApi(page, { data: { weeks: [] } });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="skiSchool"])');
  await expect(page.locator("#school-closed")).toContainText("Trenutno nema otvorenih termina škole skijanja.");
  await expect(page.locator("#school-closed a")).toHaveAttribute("href", "/kontakt/");
  await expect(page.locator("#school-fields")).toBeHidden();
  await expect(page.locator("#school-week")).toBeDisabled();
  await expect(page.locator("#booking-submit")).toBeHidden();
});

test("my bookings: cancel asks for confirmation and calls DELETE", async ({ page }) => {
  const api = await installMockApi(page, {
    data: { myBookings: [{ id: 321, session_type: "Private_instruction", date: daysFromToday(2), start_time: "10:00:00", num_of_hours: 2, status: "confirmed", service_name: "1 na 1", instructor_name: "Iman", instructor_surname: "Sijerčić" }] }
  });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await expect(page.locator(".booking-card")).toContainText("10:00–12:00");
  await page.click('[data-cancel="321"]');
  await expect(page.locator("#confirm-modal")).toBeVisible();
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-success")).toBeVisible();
  expect(api.calls.some((c) => c.method === "DELETE" && c.path === "bookings/321")).toBe(true);
});

test("instructors cannot see the booking form", async ({ page }) => {
  await installMockApi(page);
  await loginAs(page, "instructor");
  await gotoView(page, "booking");
  await expect(page.locator("#booking-instructor")).toBeVisible();
  await expect(page.locator("#booking-form")).toBeHidden();
});
