import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday } from "../mock-api.mjs";
import { gotoView, fmt } from "./helpers.mjs";

test("instructor toggles a day and saves exactly that change", async ({ page }) => {
  const api = await installMockApi(page, { data: { availability: [], instructorBookings: [] } });
  await loginAs(page, "instructor");
  await gotoView(page, "instructor_panel");
  const day = daysFromToday(2);
  await page.click(`.day-toggle[data-date="${day}"]`);
  await expect(page.locator("#save-availability")).toHaveText("Sačuvaj promjene (1)");
  await page.click("#save-availability");
  await expect(page.locator(".toast-success")).toContainText("Dostupnost je sačuvana");
  const posts = api.calls.filter((c) => c.method === "POST" && c.path === "availability");
  expect(posts.map((c) => c.body)).toEqual([{ date: day, status: "active" }]);
  expect(posts[0].body.instructor_id).toBeUndefined();
});

test("instructor cannot switch off a day that has a booking", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "instructor");
  await gotoView(page, "instructor_panel");
  const day = daysFromToday(1);
  await expect(page.locator(`.day-toggle[data-date="${day}"]`)).toHaveClass(/available/);
  await page.click(`.day-toggle[data-date="${day}"]`);
  await expect(page.locator(".toast-info")).toBeVisible();
  await expect(page.locator(`.day-toggle[data-date="${day}"]`)).toHaveClass(/available/);
  await expect(page.locator("#save-availability")).toBeDisabled();
  expect(api.calls.filter((c) => c.method === "PUT")).toEqual([]);
});

test("admin adds a ski-school week", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await page.click("#tab-school");
  await expect(page.locator("#weeks-body tr")).toHaveCount(2);
  await page.click("[data-action=add-week]");
  await page.fill("#week-label", "Sedmica 3 (18.–22. januar)");
  await page.fill("#week-start", "2027-01-18");
  await page.fill("#week-end", "2027-01-15");
  await page.click("#week-form [type=submit]");
  await expect(page.locator("#week-end-error")).toBeVisible();
  await page.fill("#week-end", "2027-01-22");
  await page.click("#week-form [type=submit]");
  await expect(page.locator("#weekModal")).toBeHidden();
  expect(api.calls.find((c) => c.method === "POST" && c.path === "admin/ski-school/weeks").body)
    .toEqual({ label: "Sedmica 3 (18.–22. januar)", start_date: "2027-01-18", end_date: "2027-01-22", capacity: 100, is_active: 1 });
});

test("admin sees the API reason when a delete is refused (409)", async ({ page }) => {
  await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await page.click("#tab-team");
  await page.click('[data-action=delete-instructor][data-id="2"]');
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-error")).toContainText("buduće rezervacije");
});

test("admin edits an instructor without sending email or password", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await page.click("#tab-team");
  await page.click('[data-action=edit-instructor][data-id="3"]');
  await expect(page.locator("#instructor-email")).toBeHidden();
  await page.selectOption("#instructor-licence", "U3");
  await page.click("#instructor-form [type=submit]");
  await expect(page.locator("#instructorModal")).toBeHidden();
  expect(api.calls.find((c) => c.method === "PUT" && c.path === "instructors/3").body).toEqual({ name: "Vedad", surname: "Šarić", licence: "U3" });
});

test("admin closes the resort for a date range and can reopen a blocked day", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await page.click("#tab-closed");
  const start = daysFromToday(10), end = daysFromToday(11);
  await page.fill("#range-start", start);
  await page.fill("#range-end", end);
  await page.click("#range-form [type=submit]");
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-success")).toContainText(`Otkazane 3 rezervacije. Blokirani su dani od ${fmt(start)} do ${fmt(end)}`);
  expect(api.calls.find((c) => c.method === "DELETE" && c.path === "admin/bookings/range").body).toEqual({ start_date: start, end_date: end });
  await page.click("[data-action=unblock]");
  await page.click("#confirm-modal-ok");
  await expect.poll(() => api.calls.some((c) => c.method === "DELETE" && c.path === "admin/blocked-dates/" + daysFromToday(5))).toBe(true);
});

test("admin cancels a booking only after confirming", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await page.click('[data-action=delete-booking][data-id="501"]');
  await page.click("#confirm-modal .btn-outline-secondary");
  await expect(page.locator("#confirm-modal")).toBeHidden();
  expect(api.calls.some((c) => c.method === "DELETE")).toBe(false);
  await page.click('[data-action=delete-booking][data-id="501"]');
  await page.click("#confirm-modal-ok");
  await expect.poll(() => api.calls.some((c) => c.method === "DELETE" && c.path === "bookings/501")).toBe(true);
});

test("review: only users with a booking see the button; posting sends grade and note", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "reviews");
  await expect(page.locator("#add-review-container")).toBeVisible();
  await page.click("#add-review-container button");
  await page.click('label[for="grade-4"]');
  await page.fill("#review-note", "Odlična škola!");
  await page.click("#review-form [type=submit]");
  await expect(page.locator(".toast-success")).toContainText("Hvala");
  expect(api.calls.find((c) => c.method === "POST" && c.path === "reviews").body).toEqual({ grade: 4, note: "Odlična škola!" });
});

test("review button stays hidden when the API says the user cannot review", async ({ page }) => {
  await installMockApi(page, { data: { canReview: false } });
  await loginAs(page, "user");
  await gotoView(page, "reviews");
  await page.waitForTimeout(400);
  await expect(page.locator("#add-review-container")).toBeHidden();
});

test("mobile menu opens, navigates and closes", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await installMockApi(page);
  await gotoView(page, "home");
  const toggle = page.locator(".mobile-nav-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.click('#nav-links a[data-view="services"]');
  await expect(page.locator("section#view-services.is-active")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/mobile-nav-active/);
  await toggle.click();
  await page.keyboard.press("Escape");
  await expect(page.locator("body")).not.toHaveClass(/mobile-nav-active/);
});

test("deleting a week with bookings offers to close it instead", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await page.click("#tab-school");
  await page.click('[data-action=delete-week][data-id="11"]');
  await page.click("#confirm-modal-ok");
  await expect(page.locator("#confirm-modal-message")).toContainText("ima prijave");
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-success")).toContainText("zatvorena");
  expect(api.calls.find((c) => c.method === "PUT" && c.path === "admin/ski-school/weeks/11").body).toEqual({ is_active: 0 });
});
