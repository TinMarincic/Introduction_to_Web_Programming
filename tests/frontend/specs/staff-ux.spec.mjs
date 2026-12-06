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
