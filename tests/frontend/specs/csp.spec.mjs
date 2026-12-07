// The site's Content-Security-Policy (frontend/_headers, sent by server.mjs) must not block anything the
// site does: every view, every role and the library widgets (flatpickr, intl-tel-input, GLightbox,
// Bootstrap modals and tabs, toasts) are exercised while CSP violations are recorded.
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

// Bootstrap ignores hide() while a dialog is still fading in, so wait until it is fully shown.
async function waitShown(page, id) {
  await expect(page.locator(id)).toBeVisible();
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    return el.classList.contains("show") && !window.bootstrap.Modal.getInstance(el)._isTransitioning;
  }, id);
}

async function recordViolations(page) {
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__csp.push(`${e.violatedDirective} ${e.blockedURI || ""} ${e.sourceFile || ""}:${e.lineNumber} ${e.sample || ""}`);
    });
  });
}
const violations = (page) => page.evaluate(() => window.__csp);

function watchTemplates(page) {
  const seen = [];
  page.on("response", (r) => { if (r.url().includes("/tpl/")) seen.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  return seen;
}

test("visitor: every public view and widget runs without CSP violations; templates load without redirects", async ({ page }) => {
  await recordViolations(page);
  const templates = watchTemplates(page);
  await installMockApi(page, {
    data: { gallery: [
      { key: "gallery/a", type: "image", url: "assets/img/gallery/gallery2.jpg" },
      { key: "gallery/b", type: "video", url: "assets/img/gallery/gallery1.mp4" },
      { key: "gallery/c", type: "image", url: "assets/img/gallery/gallery3.jpg" }
    ] }
  });
  await gotoView(page, "home");
  await page.click('#gallery-grid a[data-index="0"]');
  await expect(page.locator(".glightbox-container .gslide.current img")).toBeVisible();
  await page.click(".glightbox-container .gnext");
  await expect(page.locator(".glightbox-container .gslide.current img")).toBeVisible();
  await page.keyboard.press("Escape");
  // The clip plays in its tile (no lightbox for videos).
  const clip = page.locator("#gallery-grid video");
  await clip.scrollIntoViewIfNeeded();
  await expect.poll(() => clip.evaluate((v) => !v.paused)).toBe(true);
  await expect(page.locator(".glightbox-container")).toHaveCount(0);
  for (const view of ["about", "team", "reviews", "services", "contact", "booking", "forgot_password"]) await gotoView(page, view);
  await gotoView(page, "sign_in");
  await page.click("#view-sign_in .password-toggle");
  await gotoView(page, "register");
  await page.click("#view-register .iti__selected-flag");
  await expect(page.locator("#view-register .iti__country-list")).toBeVisible();
  await page.click('#view-register .iti__country[data-country-code="de"]');
  await page.click("#register-form [type=submit]");
  await page.evaluate(() => { location.hash = "#reset_password/token=reset-token-1234567890"; });
  await expect(page.locator("#reset-form")).toBeVisible();
  expect(await violations(page)).toEqual([]);
  expect(templates.length).toBeGreaterThanOrEqual(10);
  for (const t of templates) expect(t).toMatch(/^200 \/tpl\/[a-z_]+$/);
});

test("user and admin: booking, dialogs, admin panel and toasts run without CSP violations", async ({ page }) => {
  await recordViolations(page);
  await installMockApi(page, {
    data: { myBookings: [{ id: 321, session_type: "Private_instruction", date: daysFromToday(2), start_time: "10:00", num_of_hours: 2, service_name: "1 na 1", instructor_name: "Iman", instructor_surname: "Sijerčić" }] }
  });
  await loginAs(page, "admin");
  await gotoView(page, "booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await page.click("#booking-date-display");
  await expect(page.locator(".flatpickr-calendar.open")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), daysFromToday(1));
  await page.selectOption("#booking-instructor-select", "3");
  await page.click('.slot[data-hour="12"]');
  await page.click("#admin-participant .iti__selected-flag");
  await page.keyboard.press("Escape");
  await page.click("#booking-submit"); // validation messages
  await page.click('label.choice-card:has(input[value="skiSchool"])');
  await page.click('[data-cancel="321"]');
  await page.click("#confirm-modal .btn-outline-secondary");
  await expect(page.locator("#confirm-modal")).toBeHidden();

  await gotoView(page, "admin_panel");
  for (const tab of ["#tab-school", "#tab-services", "#tab-team", "#tab-closed", "#tab-private"]) await page.click(tab);
  await page.click("#tab-services");
  await page.click("[data-action=add-service]");
  await waitShown(page, "#serviceModal");
  await page.selectOption("#service-category", "ski_school");
  await page.fill("#service-price", "62.5");
  await page.click("#service-form [type=submit]");
  await page.click("#serviceModal .btn-close");
  await expect(page.locator("#serviceModal")).toBeHidden();
  await page.click("#tab-team");
  await page.click("[data-action=add-instructor]");
  await waitShown(page, "#instructorModal");
  await page.click("#instructor-form .password-toggle");
  await page.click("#instructorModal .btn-close");
  await expect(page.locator("#instructorModal")).toBeHidden();
  await page.click("#tab-school");
  await page.click("[data-action=add-week]");
  await waitShown(page, "#weekModal");
  await page.click("#weekModal .btn-close");
  await expect(page.locator("#weekModal")).toBeHidden();
  await page.click("#tab-private");
  await page.click("[data-action=delete-booking]");
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-success")).toBeVisible();

  await gotoView(page, "reviews");
  await page.click("[data-action=delete-review] >> nth=0");
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-success").first()).toBeVisible();
  await gotoView(page, "home");
  await expect(page.locator("#gallery-upload-form")).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test("user and instructor panels, review dialog and contact form run without CSP violations", async ({ browser }) => {
  for (const role of ["user", "instructor"]) {
    const page = await browser.newPage();
    await recordViolations(page);
    await installMockApi(page);
    await loginAs(page, role);
    if (role === "user") {
      await gotoView(page, "reviews");
      await page.click("#add-review-container button");
      await expect(page.locator("#addReviewModal")).toBeVisible();
      await page.click('label[for="grade-4"]');
      await page.click("#review-form [type=submit]");
      await expect(page.locator(".toast-success")).toBeVisible();
      await gotoView(page, "contact");
      await page.fill("#contact-subject", "Pitanje");
      await page.fill("#contact-message", "Poruka");
      await page.click("#contact-form [type=submit]");
      await expect(page.locator("#contact-result")).toBeVisible();
    } else {
      await gotoView(page, "instructor_panel");
      await page.click(".day-toggle >> nth=3");
      await page.click("#save-availability");
      await expect(page.locator(".toast-success")).toBeVisible();
    }
    expect(await violations(page), role).toEqual([]);
    await page.close();
  }
});

// Why style-src-attr 'unsafe-inline' is still in the policy: with a fully strict style-src, GLightbox's
// touch zoom resets the photo with setAttribute("style", ""), which the browser blocks and reports.
test("with a strict style policy GLightbox's pinch zoom is blocked (reason for style-src-attr)", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await page.route(/\/(index\.html)?(#.*)?$/, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const res = await route.fetch();
    const headers = { ...res.headers() };
    headers["content-security-policy"] = headers["content-security-policy"].replace("style-src-attr 'unsafe-inline';", "");
    await route.fulfill({ response: res, headers });
  });
  await recordViolations(page);
  await installMockApi(page, { data: { gallery: [{ key: "gallery/a", type: "image", url: "assets/img/gallery/gallery2.jpg" }] } });
  await page.goto("/#home");
  await page.locator('#gallery-grid a[data-index="0"]').tap();
  const img = page.locator(".glightbox-container .gslide.current img");
  await expect(img).toBeVisible();
  const box = await img.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const cdp = await context.newCDPSession(page);
  const touch = (type, d) => cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }]
  });
  await touch("touchStart", 80);
  for (const d of [70, 60, 50, 40]) await touch("touchMove", d);
  await touch("touchEnd", 0);
  await expect.poll(() => violations(page)).toEqual([expect.stringMatching(/^style-src-attr .*glightbox\.min\.js/)]);
  await context.close();
});
