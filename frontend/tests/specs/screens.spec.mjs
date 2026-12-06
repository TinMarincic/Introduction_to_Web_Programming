import { test, expect } from "@playwright/test";
import { installMockApi, loginAs } from "../mock-api.mjs";
import { watchErrors, gotoView } from "./helpers.mjs";

const OUT = process.env.SCREENS_DIR || new URL("../screens", import.meta.url).pathname;
const PAGES = [
  ["home"], ["about"], ["team"], ["reviews"], ["services"], ["contact"], ["sign_in"], ["register"],
  ["forgot_password"], ["booking"], ["booking", "user"], ["admin_panel", "admin"], ["instructor_panel", "instructor"]
];

for (const width of [1280, 375]) {
  for (const [view, role] of PAGES) {
    const name = `${view}${role ? "-" + role : ""}-${width}`;
    test(`screenshot ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      const errors = watchErrors(page);
      await installMockApi(page);
      if (role) await loginAs(page, role);
      await gotoView(page, view);
      await page.waitForTimeout(500);
      // Scroll through the page so lazy images load before the full-page screenshot.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(800);
      await page.evaluate(() => document.querySelectorAll("video").forEach((v) => v.pause()));
      await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
      expect(errors).toEqual([]);
    });
  }
}

for (const width of [1280, 375]) {
  test(`screenshot booking states ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const errors = watchErrors(page);
    const { daysFromToday } = await import("../mock-api.mjs");
    await installMockApi(page, { data: { myBookings: [
      { id: 1, session_type: "Private_instruction", date: daysFromToday(2), start_time: "10:00:00", num_of_hours: 2, status: "confirmed", service_name: "1 na 1", instructor_name: "Iman", instructor_surname: "Sijerčić" },
      { id: 2, session_type: "Ski_school", week_label: "Sedmica 1 (4.–8. januar)", first_name: "Lejla", last_name: "Anić", phone_number: "+38761123456", date_of_birth: "2016-05-01", ski_level: "početnik", address: "", is_vegetarian: 0, allergies: "", status: "confirmed" }
    ] } });
    await loginAs(page, "admin");
    await gotoView(page, "booking");
    await page.check("input[name=sessionType][value=privateInstruction]", { force: true });
    await page.selectOption("#booking-service", "82");
    await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), daysFromToday(1));
    await page.selectOption("#booking-instructor-select", "2");
    await page.click('.slot[data-hour="12"]');
    await page.selectOption("#booking-hours", "2");
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/booking-private-admin-${width}.png`, fullPage: true });
    await page.check("input[name=sessionType][value=skiSchool]", { force: true });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/booking-school-admin-${width}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}
