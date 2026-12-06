// Session edges: return to the page after sign-in, logout clears rendered data, stale 401s, router retry.
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, USERS, daysFromToday } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

async function signIn(page, email) {
  await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
  await page.fill("#login-email", email);
  await page.fill("#login-password", "correct-password");
  await page.click("#login-form [type=submit]");
}

test("after signing in, a visitor returns to the booking form they came from", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "home");
  await page.click(".carousel-item.active .btn-get-started");
  await expect(page.locator("#booking-login")).toBeVisible();
  await page.click('#booking-login a[href="#sign_in"]');
  await signIn(page, USERS.user.username);
  await expect(page.locator("section#view-booking.is-active")).toBeVisible();
  await expect(page.locator("#booking-form")).toBeVisible();
});

test("after signing in from the contact page, the visitor is back on the contact form", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "contact");
  await page.click('#contact-login a[href="#sign_in"]');
  await signIn(page, USERS.user.username);
  await expect(page.locator("section#view-contact.is-active")).toBeVisible();
  await expect(page.locator("#contact-form")).toBeVisible();
});

test("a link to a protected page leads there after signing in", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/#admin_panel");
  await signIn(page, USERS.admin.username);
  await expect(page.locator("section#view-admin_panel.is-active")).toBeVisible();
});

test("'Rezervišite termin' on a team card survives the sign-in and preselects that instructor", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "team");
  await page.click('#team-list a[href="#booking/instructor=3"]');
  await page.click('#booking-login a[href="#sign_in"]');
  await signIn(page, USERS.user.username);
  await expect(page.locator("section#view-booking.is-active")).toBeVisible();
  await expect(page.locator('input[value="privateInstruction"]')).toBeChecked();
  await page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), daysFromToday(1));
  await expect(page.locator("#booking-instructor-select")).toHaveValue("3");
  await expect(page.locator("#start-slots .slot")).toHaveCount(7);
});

test("instructors land on their panel even when they came from the booking page", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "booking");
  await page.click('#booking-login a[href="#sign_in"]');
  await signIn(page, USERS.instructor.username);
  await expect(page.locator("section#view-instructor_panel.is-active")).toBeVisible();
});

test("logout reloads the page so no admin data stays in the hidden views", async ({ page }) => {
  await installMockApi(page);
  await loginAs(page, "admin");
  await gotoView(page, "admin_panel");
  await expect(page.locator("#private-bookings")).toContainText("Ana Anić");
  await page.evaluate(() => { window.__beforeLogout = true; });
  await page.click("#auth-button");
  await expect(page.locator(".toast-info")).toContainText("Odjavljeni ste");
  expect(await page.evaluate(() => window.__beforeLogout)).toBeUndefined(); // a new document
  await expect(page.locator("section#view-home.is-active")).toBeVisible();
  expect(await page.locator("#view-admin_panel").innerHTML()).toBe("");
  expect(await page.evaluate(() => document.body.textContent.includes("Ana Anić"))).toBe(false);
});

test("logging out in another tab clears this tab too", async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  for (const p of [a, b]) {
    await installMockApi(p);
    await loginAs(p, "admin");
  }
  await a.goto("/#admin_panel");
  await expect(a.locator("#private-bookings")).toContainText("Ana Anić");
  await b.goto("/#admin_panel");
  await expect(b.locator("#private-bookings")).toContainText("Ana Anić");
  await b.click("#auth-button");
  await expect(a.locator("section#view-home.is-active")).toBeVisible();
  await expect(a.locator("#auth-button")).toHaveText("Prijava");
  expect(await a.locator("#view-admin_panel").innerHTML()).toBe("");
});

test("an expired session sends the visitor to sign in and back to the same page afterwards", async ({ page }) => {
  await installMockApi(page);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("__seeded")) {
      localStorage.setItem("unisport.session", JSON.stringify({ token: "expired", user: { id: 10, name: "Ana", surname: "Anić", role: "user" } }));
      sessionStorage.setItem("__seeded", "1");
    }
  });
  await page.goto("/#booking");
  await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
  await expect(page.locator(".toast-warning")).toContainText("sesija je istekla");
  await expect(page.locator(".toast-warning")).toHaveCount(1);
  await signIn(page, USERS.user.username);
  await expect(page.locator("section#view-booking.is-active")).toBeVisible();
});

test("a late 401 for an old token does not end the session that replaced it", async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  await installMockApi(page, {
    handlers: {
      "GET me/bookings": async (call) => {
        if (call.auth !== "Bearer token-user") return null;
        await gate;
        return { status: 401, body: { error: "Sesija je istekla." } };
      }
    }
  });
  await loginAs(page, "user");
  await page.goto("/#booking");
  await expect(page.locator("#booking-form")).toBeVisible();
  // Another tab signed in again meanwhile: the stored token is now a different one.
  await page.evaluate((u) => localStorage.setItem("unisport.session", JSON.stringify({ token: "token-new", user: u })), USERS.user);
  await page.evaluate(() => { window.__sameDocument = true; });
  release();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("unisport.session")).token)).toBe("token-new");
  expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
  await expect(page.locator(".toast-warning")).toHaveCount(0);
});

test("'Pokušaj ponovo' after a failed view start inserts the template again and runs its setup", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "home");
  // Make the register view's setup fail once (the phone widget is missing).
  await page.evaluate(() => { window.__iti = window.intlTelInput; window.intlTelInput = undefined; });
  await page.evaluate(() => { location.hash = "#register"; });
  await expect(page.locator("#view-register .state-error")).toContainText("Stranicu nije moguće učitati");
  await page.evaluate(() => { window.intlTelInput = window.__iti; });
  await page.click("#view-register [data-action=retry]");
  await expect(page.locator("#register-form")).toBeVisible();
  await expect(page.locator("#register-form .iti")).toHaveCount(1);
});
