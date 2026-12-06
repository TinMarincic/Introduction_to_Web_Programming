// End-to-end run against a real local backend (no mocks).
// Start the backend first (backend/README.md) with MAIL_DRIVER=log and CORS allowing http://127.0.0.1:5173, then:
//   E2E_MAIL_LOG=/path/to/mail.log npx playwright test --config playwright.e2e.config.mjs
// The seed accounts come from backend/database/seed.dev.sql.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { execSync } from "node:child_process";

const MAIL_LOG = process.env.E2E_MAIL_LOG || "/tmp/unisport-mail.log";
// Optional: a shell command that reads SQL on stdin and runs it on the backend's database, e.g.
//   E2E_MYSQL="mysql -h 127.0.0.1 -u root unisport". Used to move a lesson into the past, because
// reviews are only open to visitors whose lesson has already taken place. Without it that part is skipped.
const MYSQL = process.env.E2E_MYSQL || "";
const ADMIN = { email: "admin@unisport.test", password: "DevAdmin#2026" };
const INSTRUCTOR = { email: "ana.instruktor@unisport.test", password: "DevInstructor#2026", name: "Ana Primjer" };

test.describe.configure({ mode: "serial" });

let consoleErrors = [];
test.beforeEach(({ page }) => {
  consoleErrors = [];
  page.on("console", (m) => {
    // 4xx answers the tests provoke on purpose (unverified login) are logged by Chrome as failed resources.
    if (m.type() === "error" && !/Failed to load resource: the server responded with a status of 4\d\d/.test(m.text())) consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(e.message));
});
test.afterEach(() => {
  expect(consoleErrors).toEqual([]);
});

const stamp = Date.now();
const user = { name: "Test", surname: "Korisnik", email: `e2e.${stamp}@example.com`, password: "E2e-lozinka-123" };

function linkFromMail(email, kind) {
  const lines = fs.existsSync(MAIL_LOG) ? fs.readFileSync(MAIL_LOG, "utf8").trim().split("\n") : [];
  for (const line of lines.reverse()) {
    if (!line.includes(email)) continue;
    const m = new RegExp("#" + kind + "/token=([A-Za-z0-9_-]+)").exec(line);
    if (m) return m[1];
  }
  return null;
}

function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return iso(d); })();

async function signIn(page, email, password) {
  await page.goto("/#sign_in");
  await page.fill("#login-email", email);
  await page.fill("#login-password", password);
  await page.click("#login-form [type=submit]");
}

async function signOut(page) {
  await page.click("#auth-button");
  await expect(page.locator("#auth-button")).toHaveText("Prijava");
}

test("register, verify by e-mail link, sign in", async ({ page }) => {
  await page.goto("/#register");
  await page.fill("#reg-name", user.name);
  await page.fill("#reg-surname", user.surname);
  await page.fill("#reg-email", user.email);
  await page.fill("#reg-phone", "61 " + String(stamp).slice(-6, -3) + " " + String(stamp).slice(-3));
  await page.fill("#reg-password", user.password);
  await page.click("#register-form [type=submit]");
  await expect(page.locator("#register-done")).toBeVisible();

  // Signing in before verification offers to resend the link.
  await signIn(page, user.email, user.password);
  await expect(page.locator("#login-unverified")).toBeVisible();

  await expect.poll(() => linkFromMail(user.email, "verify_email")).not.toBeNull();
  await page.goto("/#verify_email/token=" + linkFromMail(user.email, "verify_email"));
  await expect(page.locator(".toast-success", { hasText: "Email je potvrđen" })).toBeVisible();

  await signIn(page, user.email, user.password);
  await expect(page.locator("#auth-button")).toHaveText("Odjava");
});

test("book a private lesson, see it, review, cancel it; join the ski school", async ({ page }) => {
  await signIn(page, user.email, user.password);
  await expect(page.locator("#auth-button")).toHaveText("Odjava");
  await page.goto("/#booking");
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  // The option text also carries the price ("1 na 1 · 60 KM/sat").
  await page.selectOption("#booking-service", await page.locator("#booking-service option", { hasText: /^1 na 1\b/ }).getAttribute("value"));
  await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), tomorrow);
  await page.selectOption("#booking-instructor-select", { label: INSTRUCTOR.name });
  const slot = page.locator(".slot:not([disabled])").first();
  const hour = await slot.getAttribute("data-hour");
  await slot.click();
  await page.selectOption("#booking-hours", "1");
  await page.click("#booking-submit");
  await expect(page.locator(".toast-success", { hasText: "Privatni čas je rezervisan" })).toBeVisible();
  await expect(page.locator(".booking-card")).toContainText(INSTRUCTOR.name);

  // The booked hour is now shown as taken.
  await page.click('label.choice-card:has(input[value="privateInstruction"])');
  await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), tomorrow);
  await page.selectOption("#booking-instructor-select", { label: INSTRUCTOR.name });
  await expect(page.locator(`.slot[data-hour="${hour}"]`)).toBeDisabled();

  // Ski school sign-up
  await page.click('label.choice-card:has(input[value="skiSchool"])');
  const weekValue = await page.locator("#school-week option:not([disabled])").nth(1).getAttribute("value");
  await page.selectOption("#school-week", weekValue);
  await page.fill("#school-first-name", "Dijete");
  await page.fill("#school-last-name", "Testno");
  await page.fill("#school-dob", "2016-03-02");
  await page.selectOption("#school-level", "početnik");
  await page.fill("#school-phone", "61 222 333");
  await page.click("#booking-submit");
  await expect(page.locator(".toast-success", { hasText: "školu skijanja" })).toBeVisible();
  await expect(page.locator(".booking-card")).toHaveCount(2);

  // Cancel the private lesson
  const card = page.locator(".booking-card", { hasText: INSTRUCTOR.name });
  await card.locator("[data-cancel]").click();
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".booking-card", { hasText: INSTRUCTOR.name })).toHaveCount(0);
  await expect(page.locator(".booking-card")).toHaveCount(1);

  // Reviews open only after a lesson has taken place.
  await page.goto("/#reviews");
  await expect(page.locator("#review-list")).toBeVisible();
  await expect(page.locator("#add-review-container")).toBeHidden();
  if (MYSQL) {
    await page.goto("/#booking");
    await page.click('label.choice-card:has(input[value="privateInstruction"])');
    await page.selectOption("#booking-service", await page.locator("#booking-service option", { hasText: /^1 na 1\b/ }).getAttribute("value"));
    await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), tomorrow);
    await page.selectOption("#booking-instructor-select", { label: INSTRUCTOR.name });
    await page.locator(".slot:not([disabled])").first().click();
    await page.selectOption("#booking-hours", "1");
    await page.click("#booking-submit");
    await expect(page.locator(".toast-success", { hasText: "Privatni čas je rezervisan" })).toBeVisible();
    execSync(MYSQL, { input: `UPDATE bookings b JOIN users u ON u.id = b.user_id SET b.date = DATE_SUB(CURDATE(), INTERVAL 1 DAY) WHERE u.username = '${user.email}' AND b.session_type = 'Private_instruction';` });
    await page.goto("/#home");
    await page.goto("/#reviews");
    await expect(page.locator("#add-review-container")).toBeVisible();
    await page.click("#add-review-container button");
    await page.click('label[for="grade-5"]');
    await page.fill("#review-note", "E2E: <b>odlično</b> " + stamp);
    await page.click("#review-form [type=submit]");
    await expect(page.locator("#review-list")).toContainText("E2E: <b>odlično</b> " + stamp);
  }
  await signOut(page);
});

test("admin panel: sees the ski-school sign-up, manages services, weeks and closed days", async ({ page }) => {
  await signIn(page, ADMIN.email, ADMIN.password);
  await expect(page.locator("section#view-admin_panel.is-active")).toBeVisible();
  await page.click("#tab-school");
  await expect(page.locator("#school-bookings")).toContainText("Dijete Testno");

  await page.click("#tab-services");
  await page.click("[data-action=add-service]");
  await page.fill("#service-name", "E2E usluga " + stamp);
  await page.fill("#service-price", "42");
  await page.click("#service-form [type=submit]");
  await expect(page.locator("#services-body")).toContainText("E2E usluga " + stamp);

  await page.click("#tab-school");
  await page.click("[data-action=add-week]");
  await page.fill("#week-label", "E2E sedmica");
  await page.fill("#week-start", "2027-02-01");
  await page.fill("#week-end", "2027-02-05");
  await page.click("#week-form [type=submit]");
  await expect(page.locator("#weeks-body")).toContainText("E2E sedmica");

  await page.click("#tab-closed");
  const d = new Date(); d.setDate(d.getDate() + 12);
  await page.fill("#range-start", iso(d));
  await page.fill("#range-end", iso(d));
  await page.click("#range-form [type=submit]");
  await page.click("#confirm-modal-ok");
  await expect(page.locator("#blocked-list")).toContainText(iso(d).split("-").reverse().join("."));
  await page.locator("#blocked-list [data-action=unblock]").first().click();
  await page.click("#confirm-modal-ok");
  await expect(page.locator(".toast-success", { hasText: "ponovo otvoren" })).toBeVisible();
  await signOut(page);
});

test("instructor panel: summary, lessons and availability", async ({ page }) => {
  await signIn(page, INSTRUCTOR.email, INSTRUCTOR.password);
  await expect(page.locator("section#view-instructor_panel.is-active")).toBeVisible();
  await expect(page.locator("#instructor-greeting")).toContainText(INSTRUCTOR.name);
  await expect(page.locator("#stat-hours")).not.toHaveText("–");
  // switch off a free day and save
  const free = page.locator(".day-toggle.available:not(.locked)").last();
  const date = await free.getAttribute("data-date");
  await free.click();
  await page.click("#save-availability");
  await expect(page.locator(".toast-success", { hasText: "Dostupnost je sačuvana" })).toBeVisible();
  await expect(page.locator(`.day-toggle[data-date="${date}"]`)).not.toHaveClass(/available/);
  // and back on
  await page.click(`.day-toggle[data-date="${date}"]`);
  await page.click("#save-availability");
  await expect(page.locator(`.day-toggle[data-date="${date}"]`)).toHaveClass(/available/);
  await signOut(page);
});

test("password reset by e-mail link", async ({ page }) => {
  await page.goto("/#forgot_password");
  await page.fill("#forgot-email", user.email);
  await page.click("#forgot-form [type=submit]");
  await expect(page.locator("#forgot-alert")).toBeVisible();
  await expect.poll(() => linkFromMail(user.email, "reset_password")).not.toBeNull();
  await page.goto("/#reset_password/token=" + linkFromMail(user.email, "reset_password"));
  await page.fill("#reset-password-input", "Nova-lozinka-456");
  await page.click("#reset-form [type=submit]");
  await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
  await signIn(page, user.email, "Nova-lozinka-456");
  await expect(page.locator("#auth-button")).toHaveText("Odjava");
});
