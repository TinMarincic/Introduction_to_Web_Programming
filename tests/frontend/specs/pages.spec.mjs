import { test, expect } from "@playwright/test";
import { installMockApi, loginAs } from "../mock-api.mjs";
import { watchErrors, gotoView } from "./helpers.mjs";

const PUBLIC = ["home", "about", "team", "reviews", "services", "booking", "contact", "sign_in", "register", "forgot_password", "reset_password"];

for (const [view, lang] of PUBLIC.map((v) => [v, "bs"]).concat(PUBLIC.map((v) => [v, "en"]))) {
  test(`${view}${lang === "en" ? " (English)" : ""} loads without console errors`, async ({ page }) => {
    const errors = watchErrors(page);
    await installMockApi(page);
    await gotoView(page, view, { lang });
    await page.waitForTimeout(300);
    expect(errors).toEqual([]);
    // Exactly one view is visible and it is the requested one.
    await expect(page.locator("main#spapp > section.is-active")).toHaveCount(1);
  });
}

test("admin panel loads for an admin without console errors", async ({ page }) => {
  const errors = watchErrors(page);
  await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await expect(page.locator("#private-bookings table")).toBeVisible();
  expect(errors).toEqual([]);
});

test("instructor panel loads for an instructor without console errors", async ({ page }) => {
  const errors = watchErrors(page);
  await installMockApi(page);
  await loginAs(page, "instructor");
  await gotoView(page, "instructor_panel");
  await expect(page.locator("#instructor-bookings table")).toBeVisible();
  await expect(page.locator(".day-toggle")).toHaveCount(14);
  expect(errors).toEqual([]);
});

test("unknown route falls back to home", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/#does_not_exist");
  await expect(page.locator("section#view-home.is-active")).toBeVisible();
});

test("the page does not jump below the header on load", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/#services");
  await expect(page.locator("section#view-services.is-active")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("static gallery is shown when the API has no media", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "home");
  await expect(page.locator("#gallery-grid .gallery-item")).toHaveCount(15);
  await expect(page.locator("#gallery-upload-form")).toBeHidden();
});

test("admin sees gallery upload and delete controls for API media", async ({ page }) => {
  await installMockApi(page, { data: { gallery: [{ key: "gallery/a.jpg", url: "https://media.skiunisport.com/gallery/a.jpg", type: "image" }] } });
  await loginAs(page, "admin");
  await gotoView(page, "home");
  await expect(page.locator("#gallery-upload-form")).toBeVisible();
  await expect(page.locator(".gallery-delete")).toHaveCount(1);
});

test("no third-party script or stylesheet is loaded", async ({ page }) => {
  const external = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!["127.0.0.1", "localhost"].includes(u.hostname) && ["script", "stylesheet", "font"].includes(r.resourceType())) external.push(r.url());
  });
  await installMockApi(page);
  await gotoView(page, "home");
  await gotoView(page, "register");
  expect(external).toEqual([]);
});
