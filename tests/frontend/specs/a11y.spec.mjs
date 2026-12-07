import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { installMockApi, loginAs, daysFromToday } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const PAGES = [["home"], ["about"], ["team"], ["reviews"], ["services"], ["contact"], ["sign_in"], ["register"],
  ["forgot_password"], ["booking", "user"], ["admin_panel", "admin"], ["instructor_panel", "instructor"]];

async function axeViolations(page) {
  await page.evaluate(AXE); // evaluated over CDP: the page CSP (rightly) blocks injected inline scripts
  return page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { resultTypes: ["violations"], rules: { "color-contrast": { enabled: true } } });
    return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  });
}

// The English pages too (the staff panels are Bosnian only).
const EN_PAGES = PAGES.filter(([view]) => !/_panel$/.test(view)).map(([view, role]) => [view, role, "en"]);

for (const [view, role, lang] of PAGES.concat(EN_PAGES)) {
  test(`accessibility: ${view}${role ? " as " + role : ""}${lang ? " (English)" : ""} has no serious or critical axe violations`, async ({ page }) => {
    await installMockApi(page);
    if (role) await loginAs(page, role);
    await gotoView(page, view, { lang });
    await page.waitForTimeout(500);
    expect(await axeViolations(page)).toEqual([]);
  });
}

// The states QA measured: a selected choice card, the slot grid with disabled slots, the summary and every toast colour.
test("accessibility: booking with a selected lesson, slots, summary and toasts has no serious or critical axe violations", async ({ page }) => {
  await installMockApi(page);
  await loginAs(page, "user");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await page.selectOption("#booking-service", "82");
  await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), daysFromToday(1));
  await page.selectOption("#booking-instructor-select", "2");
  await page.click('.slot[data-hour="12"]');
  await page.selectOption("#booking-hours", "1");
  await page.evaluate(() => { UI.toast.success("Uspjeh"); UI.toast.info("Informacija"); UI.toast.warning("Upozorenje"); UI.toast.error("Greška"); });
  await expect(page.locator("#toast-container > div")).toHaveCount(4);
  await page.waitForTimeout(400);
  expect(await axeViolations(page)).toEqual([]);
});

test("accessibility: the focus ring has at least 3:1 contrast against the page", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "home");
  const ratio = await page.evaluate(() => {
    const el = document.querySelector("#auth-button");
    el.focus({ focusVisible: true });
    const c = getComputedStyle(el).outlineColor.match(/\d+(\.\d+)?/g).map(Number);
    const lum = (r, g, b) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const L = lum(c[0], c[1], c[2]);
    return { alpha: c.length > 3 ? c[3] : 1, ratio: (1 + 0.05) / (L + 0.05) };
  });
  expect(ratio.alpha).toBe(1);
  expect(ratio.ratio).toBeGreaterThanOrEqual(3);
});
