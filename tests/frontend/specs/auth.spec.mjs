import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, USERS } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

async function login(page, email, password = "correct-password") {
  await gotoView(page, "sign_in");
  await page.fill("#login-email", email);
  await page.fill("#login-password", password);
  await page.click("#login-form [type=submit]");
}

const session = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("unisport.session") || "null"));

test("user login stores {token, user}, updates the nav and logout clears it", async ({ page }) => {
  const api = await installMockApi(page);
  await login(page, USERS.user.username);
  await expect(page.locator("section#view-home.is-active")).toBeVisible();
  await expect(page.locator("#auth-button")).toHaveText("Odjava");
  expect(await session(page)).toEqual({ token: "token-user", user: USERS.user });
  expect(api.calls.find((c) => c.path === "auth/login").body).toEqual({ username: USERS.user.username, password: "correct-password" });
  expect(api.calls.find((c) => c.path === "auth/login").auth).toBeNull();
  await page.click("#auth-button");
  await expect(page.locator("#auth-button")).toHaveText("Prijava");
  await expect(page.locator(".toast-info")).toContainText("Odjavljeni ste");
  expect(await session(page)).toBeNull();
});

test("login has no 16-character password limit and does not log the password", async ({ page }) => {
  const logs = [];
  page.on("console", (m) => logs.push(m.text()));
  const api = await installMockApi(page);
  const long = "a-very-long-passphrase-with-more-than-16-chars";
  await login(page, USERS.user.username, long);
  await expect(page.locator("#login-alert")).toBeVisible();
  expect(api.calls.find((c) => c.path === "auth/login").body.password).toBe(long);
  expect(logs.join("\n")).not.toContain(long);
});

test("admin login lands on the admin panel and shows the admin nav link", async ({ page }) => {
  await installMockApi(page);
  await login(page, USERS.admin.username);
  await expect(page.locator("section#view-admin_panel.is-active")).toBeVisible();
  await expect(page.locator('#nav-links a[data-view="admin_panel"]')).toBeVisible();
});

test("instructor login lands on the instructor panel and hides booking/team/contact", async ({ page }) => {
  await installMockApi(page);
  await login(page, USERS.instructor.username);
  await expect(page.locator("section#view-instructor_panel.is-active")).toBeVisible();
  for (const v of ["team", "booking", "contact"]) await expect(page.locator(`#nav-links a[data-view="${v}"]`)).toBeHidden();
  await expect(page.locator("#instructor-greeting")).toHaveText("Dobrodošli, Iman Sijerčić");
});

test("wrong password shows the API message", async ({ page }) => {
  await installMockApi(page);
  await login(page, USERS.user.username, "wrong");
  await expect(page.locator("#login-alert")).toHaveText("Pogrešan email ili lozinka.");
});

test("unverified account can request a new verification link", async ({ page }) => {
  const api = await installMockApi(page, { handlers: { "POST auth/login": () => ({ status: 403, body: { error: "Potvrdite email.", code: "email_not_verified" } }) } });
  await login(page, "New.User@Example.com");
  await expect(page.locator("#login-unverified")).toBeVisible();
  await page.click("#resend-verification");
  await expect(page.locator("#login-alert")).toContainText("poslali smo novi link");
  expect(api.calls.find((c) => c.path === "auth/resend-verification").body).toEqual({ email: "new.user@example.com", lang: "bs" });
});

test("429 shows how long to wait", async ({ page }) => {
  await installMockApi(page, { handlers: { "POST auth/login": () => ({ status: 429, body: { error: "Too many" }, headers: { "Retry-After": "120", "Access-Control-Expose-Headers": "Retry-After" } }) } });
  await login(page, USERS.user.username);
  await expect(page.locator("#login-alert")).toHaveText("Previše pokušaja. Pokušajte ponovo za 2 minute.");
});

test("an expired session (401) is cleared and the visitor is sent to sign in", async ({ page }) => {
  await installMockApi(page);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("unisport.session", JSON.stringify({ token: "expired", user: { id: 10, name: "Ana", surname: "Anić", role: "user" } }));
      sessionStorage.setItem("seeded", "1");
    }
  });
  await page.goto("/#booking");
  await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
  await expect(page.locator(".toast-warning")).toContainText("sesija je istekla");
  expect(await session(page)).toBeNull();
});

test("admin panel requires the admin role", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/#admin_panel");
  await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
});

test("a user cannot open the instructor panel", async ({ page }) => {
  await installMockApi(page);
  await loginAs(page, "user");
  await page.goto("/#instructor_panel");
  await expect(page.locator("section#view-home.is-active")).toBeVisible();
});

test("registration sends the contract fields and shows the check-email state", async ({ page }) => {
  const api = await installMockApi(page);
  await gotoView(page, "register");
  await page.fill("#reg-name", "Li");
  await page.fill("#reg-surname", "O");
  await page.fill("#reg-email", "Li.O@Example.com");
  await page.fill("#reg-phone", "61 123 456");
  await page.fill("#reg-password", "short");
  await page.click("#register-form [type=submit]");
  await expect(page.locator("#reg-password-error")).toContainText("najmanje 8");
  await page.fill("#reg-password", "dovoljno-duga-lozinka");
  await page.click("#register-form [type=submit]");
  await expect(page.locator("#register-done")).toBeVisible();
  await expect(page.locator("#register-done-email")).toHaveText("li.o@example.com");
  expect(api.calls.find((c) => c.path === "auth/register").body).toEqual({
    name: "Li", surname: "O", username: "li.o@example.com", phone: "+387 61 123 456", password: "dovoljno-duga-lozinka", lang: "bs"
  });
});

test("reset link: token is removed from the URL and sent with the new password", async ({ page }) => {
  const api = await installMockApi(page);
  await page.goto("/#reset_password/token=reset-token-1234567890");
  await expect(page.locator("#reset-form")).toBeVisible();
  expect(new URL(page.url()).hash).toBe("#reset_password");
  await page.fill("#reset-password-input", "nova-lozinka-123");
  await page.click("#reset-form [type=submit]");
  await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
  expect(api.calls.find((c) => c.path === "auth/reset-password").body).toEqual({ token: "reset-token-1234567890", password: "nova-lozinka-123" });
});

test("reset page without a token shows the invalid-link state", async ({ page }) => {
  await installMockApi(page);
  await gotoView(page, "reset_password");
  await expect(page.locator("#reset-invalid")).toBeVisible();
  await expect(page.locator("#reset-form")).toBeHidden();
});

test("verification link verifies the email and opens sign in", async ({ page }) => {
  const api = await installMockApi(page);
  await page.goto("/#verify_email/token=good-token");
  await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
  await expect(page.locator(".toast-success")).toContainText("Email je potvrđen");
  expect(api.calls.find((c) => c.path === "auth/verify-email").body).toEqual({ token: "good-token" });
  expect(new URL(page.url()).hash).toBe("#sign_in");
});

test("forgot password shows a generic confirmation", async ({ page }) => {
  const api = await installMockApi(page);
  await gotoView(page, "forgot_password");
  await page.fill("#forgot-email", "Someone@Example.com");
  await page.click("#forgot-form [type=submit]");
  await expect(page.locator("#forgot-alert")).toContainText("poslali smo link");
  expect(api.calls.find((c) => c.path === "auth/forgot-password").body).toEqual({ email: "someone@example.com", lang: "bs" });
});

test("server unreachable shows a clear message", async ({ page }) => {
  await page.route("http://localhost:8000/**", (r) => r.abort());
  await gotoView(page, "sign_in");
  await page.fill("#login-email", "a@b.ba");
  await page.fill("#login-password", "x");
  await page.click("#login-form [type=submit]");
  await expect(page.locator("#login-alert")).toContainText("Server trenutno nije dostupan");
});
