import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

const P1 = '<img src=x onerror="window.__xss=1">';
const P2 = '"><script>window.__xss=2</script>';
const P3 = "</p><svg onload=window.__xss=3>";

async function noXss(page) {
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
}

test("reviews render names and notes as text", async ({ page }) => {
  await installMockApi(page, { data: { reviews: [{ id: 1, grade: 5, note: P1 + P3, user_full_name: P2, created_at: "2026-01-01" }] } });
  await gotoView(page, "reviews");
  await expect(page.locator("#review-list")).toContainText(P1 + P3);
  await expect(page.locator("#review-list")).toContainText(P2);
  await noXss(page);
});

test("team renders instructor data as text and rejects javascript: image URLs", async ({ page }) => {
  await installMockApi(page, { data: { instructors: [{ id: 2, name: P1, surname: P2, licence: P3, image_url: "javascript:window.__xss=4" }] } });
  await gotoView(page, "team");
  await expect(page.locator("#team-list")).toContainText(P1);
  await expect(page.locator("#team-list img")).toHaveAttribute("src", "assets/img/team/default.jpg");
  await noXss(page);
});

test("services and prices render as text", async ({ page }) => {
  await installMockApi(page, { data: { services: [{ id: 1, name: P1, description: P2, price: P3, category: "private_instruction" }] } });
  await gotoView(page, "services");
  await expect(page.locator("#pricing-cards")).toContainText(P1);
  await noXss(page);
});

test("admin panel renders booking, ski-school, service and instructor data as text", async ({ page }) => {
  await installMockApi(page, {
    data: {
      adminPrivate: { [P1]: [{ booking_id: 1, client_name: P2, client_phone: P3, date: daysFromToday(1), start_time: "10:00", num_of_hours: 1, status: P1 }] },
      adminSchool: [{ week: { id: 1, label: P3, capacity: 10 }, bookings: [{ booking_id: 2, user_name: P1, user_surname: P2, child_first_name: P3, child_last_name: P1, phone_number: P2, date_of_birth: P3, ski_level: P1, address: P2, allergies: P3, is_vegetarian: 0 }] }],
      services: [{ id: 3, name: P1, description: P2, price: 1, category: P3 }],
      instructors: [{ id: 4, name: P1, surname: P2, licence: P3, username: P1, image_url: "javascript:alert(1)" }],
      weeks: [{ id: 5, label: P2, start_date: "2027-01-04", end_date: "2027-01-08", capacity: 1, spots_left: 1, is_active: 1 }],
      blocked: [{ date: daysFromToday(3), reason: P1 }]
    }
  });
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await expect(page.locator("#private-bookings")).toContainText(P2);
  for (const tab of ["#tab-school", "#tab-services", "#tab-team", "#tab-closed"]) await page.click(tab);
  await expect(page.locator("#school-bookings")).toContainText(P3);
  await expect(page.locator("#services-body")).toContainText(P1);
  await expect(page.locator("#team-body")).toContainText(P2);
  await expect(page.locator("#blocked-list")).toContainText(P1);
  await noXss(page);
});

test("my bookings and instructor panel render data as text", async ({ page }) => {
  await installMockApi(page, {
    data: {
      myBookings: [{ id: 1, session_type: "Ski_school", week_label: P1, first_name: P2, last_name: P3, phone_number: P1, date_of_birth: "2015-01-01", ski_level: P2, address: P3, is_vegetarian: 1, allergies: P1, status: "confirmed" }],
      instructorBookings: [{ booking_id: 1, client_name: P1, phone: P2, date: daysFromToday(1), start_time: "10:00", session_type: P3, num_of_hours: 1, status: P1 }]
    }
  });
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await expect(page.locator("#my-bookings-list")).toContainText(P2);
  await noXss(page);
});

test("instructor panel renders client data as text", async ({ page }) => {
  await installMockApi(page, {
    data: { instructorBookings: [{ booking_id: 1, client_name: P1, phone: P2, date: daysFromToday(1), start_time: "10:00", session_type: P3, num_of_hours: 1, status: P1 }] }
  });
  await loginAs(page, "instructor");
  await gotoView(page, "instructor_panel");
  await expect(page.locator("#instructor-bookings")).toContainText(P1);
  await noXss(page);
});

test("API error messages and user names in toasts are escaped", async ({ page }) => {
  await installMockApi(page, { handlers: { "POST auth/login": () => ({ status: 401, body: { error: P1 } }) } });
  await gotoView(page, "sign_in");
  await page.fill("#login-email", "ana@example.com");
  await page.fill("#login-password", "whatever");
  await page.click("#login-form [type=submit]");
  await expect(page.locator("#login-alert")).toContainText(P1);
  await noXss(page);
});
