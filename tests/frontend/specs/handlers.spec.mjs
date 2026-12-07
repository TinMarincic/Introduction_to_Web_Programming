import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday } from "../mock-api.mjs";
import { gotoView, clickNav } from "./helpers.mjs";

const count = (api, method, path) => api.calls.filter((c) => c.method === method && c.path === path).length;

test("contact form sends exactly one request after visiting the page three times", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "home");
  for (let i = 0; i < 3; i++) {
    await clickNav(page, "contact");
    await clickNav(page, "about");
  }
  await clickNav(page, "contact");
  await page.fill("#contact-subject", "Pitanje");
  await page.fill("#contact-message", "Kada počinje škola?");
  await page.click("#contact-form [type=submit]");
  await expect(page.locator("#contact-result")).toContainText("Poruka je poslana");
  expect(count(api, "POST", "contact")).toBe(1);
  expect(api.calls.find((c) => c.path === "contact").body).toEqual({ subject: "Pitanje", message: "Kada počinje škola?", lang: "bs" });
});

test("admin create service sends exactly one request after visiting the panel three times", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "home");
  for (let i = 0; i < 3; i++) {
    await clickNav(page, "admin_panel");
    await clickNav(page, "home");
  }
  await clickNav(page, "admin_panel");
  await page.click("#tab-services");
  await page.click("[data-action=add-service]");
  await expect(page.locator("#serviceModal")).toBeVisible();
  await page.fill("#service-name", "1 na 3");
  await page.selectOption("#service-category", "private_instruction");
  await page.fill("#service-description", "Tri polaznika");
  await page.fill("#service-price", "100");
  await page.click("#service-form [type=submit]");
  await expect(page.locator("#serviceModal")).toBeHidden();
  expect(count(api, "POST", "api/services")).toBe(1);
  expect(api.calls.find((c) => c.method === "POST" && c.path === "api/services").body)
    .toEqual({ name: "1 na 3", category: "private_instruction", description: "Tri polaznika", price: 100, ski_level: null });
});

test("booking date change loads instructors once after several visits", async ({ page }) => {
  const api = await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "home");
  for (let i = 0; i < 3; i++) {
    await clickNav(page, "booking");
    await clickNav(page, "home");
  }
  await clickNav(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  const before = count(api, "GET", "instructors/available");
  await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), daysFromToday(1));
  await expect(page.locator("#booking-instructor-select option")).toHaveCount(3);
  expect(count(api, "GET", "instructors/available") - before).toBe(1);
});
