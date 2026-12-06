// Booking times follow Europe/Sarajevo (like the API) whatever the visitor's own time zone is.
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

const enabled = (page, iso) => page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.isEnabled(d), iso);

async function openPrivateBooking(page) {
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
}

async function slotStates(page, iso, instructor = "3") {
  await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), iso);
  await page.selectOption("#booking-instructor-select", instructor);
  await expect(page.locator("#start-slots .slot").first()).toBeVisible();
  return page.locator("#start-slots .slot").evaluateAll((els) => els.map((b) => b.getAttribute("data-hour") + (b.disabled ? "x" : "")));
}

for (const timezoneId of ["America/New_York", "Asia/Tokyo"]) {
  test.describe(`visitor in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("at 14:30 in Sarajevo only the 15:00 start is left today", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2026-12-08T13:30:00Z")); // Tue 08.12. 14:30 in Sarajevo
      await installMockApi(page);
      await loginAs(page, "user");
      await openPrivateBooking(page);
      expect(await enabled(page, "2026-12-07")).toBe(false);
      expect(await enabled(page, "2026-12-08")).toBe(true);
      expect(await enabled(page, "2026-12-20")).toBe(true);   // Sunday of next week
      expect(await enabled(page, "2026-12-21")).toBe(false);
      expect(await slotStates(page, "2026-12-08")).toEqual(["9x", "10x", "11x", "12x", "13x", "14x", "15"]);
    });

    test("after the last start in Sarajevo today is closed in the calendar", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2026-12-08T15:10:00Z")); // 16:10 in Sarajevo
      await installMockApi(page);
      await loginAs(page, "user");
      await openPrivateBooking(page);
      expect(await enabled(page, "2026-12-08")).toBe(false);
      expect(await enabled(page, "2026-12-09")).toBe(true);
      expect(await slotStates(page, "2026-12-09")).toEqual(["9", "10", "11", "12", "13", "14", "15"]);
    });

    test("just after midnight in Sarajevo the new day is bookable", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2026-12-08T23:30:00Z")); // Wed 09.12. 00:30 in Sarajevo
      await installMockApi(page);
      await loginAs(page, "user");
      await openPrivateBooking(page);
      expect(await enabled(page, "2026-12-08")).toBe(false);
      expect(await enabled(page, "2026-12-09")).toBe(true);
      expect(await enabled(page, "2026-12-20")).toBe(true);
      expect(await slotStates(page, "2026-12-09")).toEqual(["9", "10", "11", "12", "13", "14", "15"]);
    });

    test("the instructor panel lists 14 days from today in Sarajevo", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2026-12-08T23:30:00Z"));
      await installMockApi(page, { data: { availability: [], instructorBookings: [] } });
      await loginAs(page, "instructor");
      await gotoView(page, "instructor_panel");
      const days = await page.locator(".day-toggle").evaluateAll((els) => els.map((b) => b.getAttribute("data-date")));
      expect(days).toHaveLength(14);
      expect(days[0]).toBe("2026-12-09");
      expect(days[13]).toBe("2026-12-22");
    });

    test("the admin's closed-days list keeps Sarajevo's today", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2026-12-08T15:10:00Z")); // still 08.12. in Sarajevo, 09.12. in Tokyo
      await installMockApi(page, { data: { blocked: [{ date: "2026-12-07", reason: "jučer" }, { date: "2026-12-08", reason: "danas" }] } });
      await loginAs(page, "admin");
      await gotoView(page, "admin_panel");
      await page.click("#tab-closed");
      await expect(page.locator("#blocked-list li")).toHaveCount(1);
      await expect(page.locator("#blocked-list")).toContainText("08.12.2026.");
    });
  });
}
