// Regression tests for the customer-journey UX review (_private/handoff/ux-review/customer.md, finding numbers in the names).
import { test, expect } from "@playwright/test";
import { installMockApi, loginAs, daysFromToday, USERS } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

const RESET_LINK = "/#reset_password/token=reset-token-1234567890";
const tomorrow = daysFromToday(1);
const pickDate = (page, iso) => page.evaluate((d) => document.querySelector("#booking-date")._flatpickr.setDate(d, true), iso);
const choose = (page, type) => page.click(`label.choice-card:has(input[value="${type}"])`);

test.describe("password reset", () => {
  test("C1: an expired or used link (invalid_token) replaces the form with 'Zatražite novi link'", async ({ page }) => {
    const api = await installMockApi(page, {
      handlers: { "POST auth/reset-password": () => ({ status: 400, body: { error: "Link za promjenu lozinke nije važeći ili je istekao.", code: "invalid_token" } }) }
    });
    await page.goto(RESET_LINK);
    await page.fill("#reset-password-input", "nova-lozinka-123");
    await page.click("#reset-form [type=submit]");
    await expect(page.locator("#reset-invalid")).toBeVisible();
    await expect(page.locator("#reset-invalid a")).toHaveAttribute("href", "#forgot_password");
    await expect(page.locator("#reset-form")).toBeHidden();
    await expect(page.locator("#reset-alert")).toBeHidden();
    await expect(page.locator("#reset-password-input")).toHaveValue("");
    expect(api.calls.filter((c) => c.path === "auth/reset-password")).toHaveLength(1);
  });

  test("C2: the field is type=password when the form is submitted and when the page opens again", async ({ page }) => {
    let typeAtRequest = null;
    await installMockApi(page, {
      handlers: {
        "POST auth/reset-password": async () => {
          typeAtRequest = await page.evaluate(() => document.querySelector("#reset-password-input").type);
          return { status: 200, body: { message: "ok" } };
        }
      }
    });
    await page.goto(RESET_LINK);
    await page.fill("#reset-password-input", "nova-lozinka-123");
    await page.click("#view-reset_password .password-toggle");
    await expect(page.locator("#reset-password-input")).toHaveAttribute("type", "text");
    await page.click("#reset-form [type=submit]");
    await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
    expect(typeAtRequest).toBe("password");

    // Same tab, another link: the eye is "off" again.
    await page.click("#view-sign_in .password-toggle");
    await page.evaluate(() => { location.hash = "#reset_password/token=reset-token-1234567890"; });
    await expect(page.locator("#reset-form")).toBeVisible();
    await expect(page.locator("#reset-password-input")).toHaveAttribute("type", "password");
    await expect(page.locator("#view-reset_password .password-toggle")).toHaveAttribute("aria-pressed", "false");
    await page.evaluate(() => { location.hash = "#sign_in"; });
    await expect(page.locator("#login-password")).toHaveAttribute("type", "password");
  });

  test("C3/C5: the reset form names the account for password managers; afterwards sign-in has the e-mail filled", async ({ page }) => {
    const api = await installMockApi(page);
    await gotoView(page, "forgot_password");
    await page.fill("#forgot-email", "Ana@Example.com");
    await page.click("#forgot-form [type=submit]");
    await expect(page.locator("#forgot-alert")).toBeVisible();
    // The link from the e-mail opens in the same browser.
    await page.goto(RESET_LINK);
    await expect(page.locator("#reset-form")).toBeVisible();
    const user = page.locator("#reset-username");
    await expect(user).toHaveValue("ana@example.com");
    await expect(user).toHaveAttribute("autocomplete", "username");
    await expect(user).toBeEnabled();
    await expect(page.locator("#reset-password-input")).toHaveAttribute("autocomplete", "new-password");
    expect(await user.evaluate((el) => el.type)).not.toBe("hidden");
    await page.fill("#reset-password-input", "nova-lozinka-123");
    await page.click("#reset-form [type=submit]");
    await expect(page.locator("section#view-sign_in.is-active")).toBeVisible();
    await expect(page.locator("#login-email")).toHaveValue("ana@example.com");
    await expect(page.locator("#login-password")).toBeFocused();
    expect(api.calls.find((c) => c.path === "auth/reset-password").body).toEqual({ token: "reset-token-1234567890", password: "nova-lozinka-123" });
  });

  test("C3: without a known address the username field stays out of the form", async ({ page }) => {
    await installMockApi(page);
    await page.goto(RESET_LINK);
    await expect(page.locator("#reset-form")).toBeVisible();
    await expect(page.locator("#reset-username")).toBeDisabled();
  });

  test("C4: opening the page again without a token does not reuse the old one", async ({ page }) => {
    const api = await installMockApi(page);
    await page.goto(RESET_LINK);
    await expect(page.locator("#reset-form")).toBeVisible();
    await page.evaluate(() => { location.hash = "#about"; });
    await expect(page.locator("section#view-about.is-active")).toBeVisible();
    await page.evaluate(() => { location.hash = "#reset_password"; });
    await expect(page.locator("#reset-invalid")).toBeVisible();
    await expect(page.locator("#reset-form")).toBeHidden();
    expect(api.calls.filter((c) => c.path === "auth/reset-password")).toHaveLength(0);
  });

  test("C6/C7: a link back to sign-in; an error replaces the hint instead of repeating it; long passwords get a plain message", async ({ page }) => {
    const api = await installMockApi(page);
    await page.goto(RESET_LINK);
    await expect(page.locator("#view-reset_password .auth-switch a")).toHaveAttribute("href", "#sign_in");
    await expect(page.locator("#reset-password-help")).toBeVisible();
    await page.fill("#reset-password-input", "kratko");
    await page.click("#reset-form [type=submit]");
    await expect(page.locator("#reset-password-input-error")).toHaveText("Lozinka mora imati najmanje 8 znakova.");
    await expect(page.locator("#reset-password-help")).toBeHidden();
    await page.fill("#reset-password-input", "x".repeat(80));
    await page.click("#reset-form [type=submit]");
    await expect(page.locator("#reset-password-input-error")).toHaveText("Lozinka je preduga (najviše 72 znaka).");
    await expect(page.locator("#reset-password-input")).toBeFocused();
    expect(api.calls.filter((c) => c.path === "auth/reset-password")).toHaveLength(0);
  });

  test("C1: a server error other than the link stays in the alert above the form", async ({ page }) => {
    await installMockApi(page, { handlers: { "POST auth/reset-password": () => ({ status: 500, body: {} }) } });
    await page.goto(RESET_LINK);
    await page.fill("#reset-password-input", "nova-lozinka-123");
    await page.click("#reset-form [type=submit]");
    await expect(page.locator("#reset-alert")).toContainText("greške na serveru");
    await expect(page.locator("#reset-form")).toBeVisible();
  });
});

test.describe("sign in, registration, forgot password", () => {
  test("C8: a taken phone number is shown under the phone field", async ({ page }) => {
    await installMockApi(page, { handlers: { "POST auth/register": () => ({ status: 409, body: { error: "Broj telefona je već u upotrebi.", code: "phone_taken" } }) } });
    await gotoView(page, "register");
    await page.fill("#reg-name", "Ana");
    await page.fill("#reg-surname", "Anić");
    await page.fill("#reg-email", "ana@example.com");
    await page.fill("#reg-phone", "61 123 456");
    await page.fill("#reg-password", "dovoljno-duga-lozinka");
    await page.click("#register-form [type=submit]");
    await expect(page.locator("#reg-phone-error")).toHaveText("Broj telefona je već u upotrebi.");
    await expect(page.locator("#reg-phone")).toHaveClass(/is-invalid/);
    await expect(page.locator("#reg-phone")).toBeFocused();
    await expect(page.locator("#register-alert")).toBeHidden();
    // Changing the number clears it.
    await page.fill("#reg-phone", "61 123 457");
    await expect(page.locator("#reg-phone-error")).toBeHidden();
  });

  test("C8: a general registration error stays in the alert", async ({ page }) => {
    await installMockApi(page, { handlers: { "POST auth/register": () => ({ status: 500, body: {} }) } });
    await gotoView(page, "register");
    await page.fill("#reg-name", "Ana");
    await page.fill("#reg-surname", "Anić");
    await page.fill("#reg-email", "ana@example.com");
    await page.fill("#reg-phone", "61 123 456");
    await page.fill("#reg-password", "dovoljno-duga-lozinka");
    await page.click("#register-form [type=submit]");
    await expect(page.locator("#register-alert")).toContainText("greške na serveru");
  });

  test("C9: after a wrong password the field is empty and has the focus", async ({ page }) => {
    await installMockApi(page);
    await gotoView(page, "sign_in");
    await page.fill("#login-email", USERS.user.username);
    await page.fill("#login-password", "pogresna");
    await page.click("#login-form [type=submit]");
    await expect(page.locator("#login-alert")).toHaveText("Pogrešan email ili lozinka.");
    await expect(page.locator("#login-password")).toHaveValue("");
    await expect(page.locator("#login-password")).toBeFocused();
  });

  test("C10: after a 429 the sign-in button waits for the time the API asked for", async ({ page }) => {
    await page.clock.install();
    await installMockApi(page, { handlers: { "POST auth/login": () => ({ status: 429, body: { error: "Too many" }, headers: { "Retry-After": "120", "Access-Control-Expose-Headers": "Retry-After" } }) } });
    await gotoView(page, "sign_in");
    await page.fill("#login-email", USERS.user.username);
    await page.fill("#login-password", "correct-password");
    await page.click("#login-form [type=submit]");
    await expect(page.locator("#login-alert")).toHaveText("Previše pokušaja. Pokušajte ponovo za 2 minute.");
    await expect(page.locator("#login-form [type=submit]")).toBeDisabled();
    await page.clock.runFor(121000);
    await expect(page.locator("#login-form [type=submit]")).toBeEnabled();
  });

  test("C11: auth buttons and links are at least 44 px high on a phone", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: "bs-BA" });
    const page = await ctx.newPage();
    await installMockApi(page);
    await gotoView(page, "sign_in");
    for (const sel of ["#login-form [type=submit]", "a[href='#forgot_password']", ".auth-switch a"]) {
      const box = await page.locator("#view-sign_in " + sel).boundingBox();
      expect(box.height, sel).toBeGreaterThanOrEqual(44);
    }
    await ctx.close();
  });

  test("C12: after sending the reset link the form gives way to the confirmation", async ({ page }) => {
    await installMockApi(page);
    await gotoView(page, "forgot_password");
    await page.fill("#forgot-email", "someone@example.com");
    await page.click("#forgot-form [type=submit]");
    await expect(page.locator("#forgot-alert")).toContainText("poslali smo link");
    await expect(page.locator("#forgot-form")).toBeHidden();
    await expect(page.locator("#view-forgot_password .auth-switch a")).toBeVisible();
    await page.evaluate(() => { location.hash = "#sign_in"; });
    await page.evaluate(() => { location.hash = "#forgot_password"; });
    await expect(page.locator("#forgot-form")).toBeVisible();
  });
});
