import { expect } from "@playwright/test";

// Collects console errors, page errors and CSP violations for a page.
export function watchErrors(page, { ignore = [] } = {}) {
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (ignore.some((re) => re.test(text))) return;
    errors.push("console: " + text);
  });
  page.on("pageerror", (err) => errors.push("pageerror: " + err.message));
  return errors;
}

export async function gotoView(page, view) {
  await page.goto("/#" + view);
  await expect(page.locator(`main#spapp > section#view-${view}.is-active`)).toBeVisible();
  await page.waitForLoadState("networkidle");
}

export async function clickNav(page, view) {
  const link = page.locator(`#nav-links a[data-view="${view}"]`);
  if (!(await link.isVisible())) {
    await page.locator(".mobile-nav-toggle").click();
  }
  await link.click();
  await expect(page.locator(`main#spapp > section#view-${view}.is-active`)).toBeVisible();
}

// "2026-12-09" -> "09.12.2026." (the site's date format)
export function fmt(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}.`;
}
