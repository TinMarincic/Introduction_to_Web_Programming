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

  test("C3: the address in the e-mailed link (…&email=, as backend Emails::passwordReset writes it) names the account", async ({ page }) => {
    const api = await installMockApi(page);
    // Another device: nothing remembered from the forgot-password page. "+" and "@" arrive as %2B and %40.
    await page.goto(RESET_LINK + "&email=ana%2Breset%40example.com");
    await expect(page.locator("#reset-form")).toBeVisible();
    const user = page.locator("#reset-username");
    await expect(user).toHaveValue("ana+reset@example.com");
    await expect(user).toBeEnabled();
    await page.fill("#reset-password-input", "nova-lozinka-123");
    await page.click("#reset-form [type=submit]");
    await expect(page.locator("#login-email")).toHaveValue("ana+reset@example.com");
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

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, locale: "bs-BA", timezoneId: "Europe/Sarajevo" };
const PRIVATE_BOOKING = {
  id: 321, session_type: "Private_instruction", date: daysFromToday(2), start_time: "10:00:00", num_of_hours: 2, status: "confirmed",
  service_name: "1 na 1", instructor_name: "Iman", instructor_surname: "Sijerčić"
};
const SCHOOL_BOOKING = {
  id: 322, session_type: "Ski_school", week_start_date: "2027-01-04", week_end_date: "2027-01-08", first_name: "Lejla", last_name: "Anić",
  phone_number: "+38761123456", date_of_birth: "2016-05-01", ski_level: "početnik", is_vegetarian: 0, status: "confirmed"
};

async function headerBottom(page) {
  return page.evaluate(() => document.getElementById("header").getBoundingClientRect().bottom);
}

async function fillPrivate(page, { instructor = "2", hour = "14" } = {}) {
  await choose(page, "privateInstruction");
  await page.selectOption("#booking-service", "82");
  await pickDate(page, tomorrow);
  await page.selectOption("#booking-instructor-select", instructor);
  await page.click(`.slot[data-hour="${hour}"]`);
}

async function fillSchool(page) {
  await choose(page, "skiSchool");
  await page.selectOption("#school-week", "11");
  await page.fill("#school-first-name", "Lejla");
  await page.fill("#school-last-name", "Anić");
  await page.fill("#school-dob", "2016-05-01");
  await page.selectOption("#school-level", "početnik");
  await page.fill("#school-phone", "61 123 456");
}

test.describe("booking", () => {
  test("C15: after booking, 'Vaše rezervacije' is below the sticky header and the new card is marked", async ({ browser }) => {
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    await installMockApi(page, {
      handlers: {
        "POST bookings": (call, data) => {
          data.myBookings.push({ ...PRIVATE_BOOKING, id: 777, date: tomorrow, start_time: "14:00:00", num_of_hours: 1 });
          return { status: 201, body: { booking_id: 777 } };
        }
      },
      data: { myBookings: [{ ...SCHOOL_BOOKING }] }
    });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await fillPrivate(page);
    await page.click("#booking-submit");
    await expect(page.locator('.booking-card[data-booking-id="777"]')).toHaveClass(/is-new/);
    const title = page.locator("#my-bookings-title");
    await expect.poll(async () => (await title.boundingBox()).y, { timeout: 5000 }).toBeLessThan(400);
    await page.waitForTimeout(800); // smooth scrolling settles
    expect((await title.boundingBox()).y).toBeGreaterThanOrEqual(await headerBottom(page));
    await ctx.close();
  });

  test("C16: 'Izaberite početak.' appears only once start times are on screen", async ({ page }) => {
    const api = await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await page.click("#booking-submit");
    await expect(page.locator("#booking-service-error")).toBeVisible();
    await expect(page.locator("#start-error")).toBeHidden();
    await page.selectOption("#booking-service", "82");
    await pickDate(page, tomorrow);
    await page.selectOption("#booking-instructor-select", "2");
    await expect(page.locator('.slot[data-hour="9"]')).toBeEnabled();
    await page.click("#booking-submit");
    await expect(page.locator("#start-error")).toHaveText("Izaberite početak.");
    await page.click('.slot[data-hour="9"]');
    await expect(page.locator("#start-error")).toBeHidden();
    expect(api.calls.filter((c) => c.method === "POST")).toEqual([]);
  });

  test("C17: a full week is reported under the week select, not in a toast", async ({ page }) => {
    const weeks = [
      { id: 11, label: "S1", start_date: "2027-01-04", end_date: "2027-01-08", capacity: 100, spots_left: 1, is_active: 1 },
      { id: 13, label: "S3", start_date: "2027-01-18", end_date: "2027-01-22", capacity: 100, spots_left: 5, is_active: 1 }
    ];
    await installMockApi(page, {
      data: { weeks },
      handlers: {
        "POST bookings/ski-school": (call, data) => {
          data.weeks[0].spots_left = 0;
          return { status: 409, body: { error: "Nema više slobodnih mjesta za odabranu sedmicu.", code: "week_full" } };
        }
      }
    });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await fillSchool(page);
    await page.click("#booking-submit");
    await expect(page.locator("#week-error")).toHaveText("Nema više slobodnih mjesta za odabranu sedmicu.");
    await expect(page.locator('#school-week option[value="11"]')).toBeDisabled();
    await expect(page.locator(".toast-error")).toHaveCount(0);
    await page.selectOption("#school-week", "13");
    await expect(page.locator("#week-error")).toBeHidden();
  });

  test("C17: too_many_bookings is not about the slot and stays a toast", async ({ page }) => {
    await installMockApi(page, { handlers: { "POST bookings": () => ({ status: 409, body: { error: "Možete imati najviše 5 aktivnih rezervacija.", code: "too_many_bookings" } }) } });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await fillPrivate(page);
    await page.click("#booking-submit");
    await expect(page.locator(".toast-error")).toContainText("najviše 5");
    await expect(page.locator("#start-error")).toBeHidden();
  });

  for (const width of [390, 768]) {
    test(`C18: at ${width} px the scroll-to-top button is not shown over the booking and sign-in forms`, async ({ browser }) => {
      const ctx = await browser.newContext({ ...PHONE, viewport: { width, height: 844 } });
      const page = await ctx.newPage();
      await installMockApi(page);
      await loginAs(page, "user");
      await gotoView(page, "booking");
      await choose(page, "skiSchool");
      await page.mouse.wheel(0, 1200);
      await expect(page.locator("#scroll-top")).toHaveClass(/active/);
      await expect(page.locator("#scroll-top")).toBeHidden();
      await page.evaluate(() => { location.hash = "#about"; });
      await page.mouse.wheel(0, 600);
      await expect(page.locator("#scroll-top")).toBeVisible();
      await ctx.close();
    });
  }

  test("C19: calendar: no ring on a disabled today, static month, icon in the field, same date format as the cards", async ({ page }) => {
    const today = daysFromToday(0);
    await installMockApi(page, { data: { unavailableDays: [today] } });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await expect(page.locator("#booking-date ~ .date-icon, #booking-date-display ~ .date-icon")).toBeVisible();
    await page.click("#booking-date-display");
    const todayCell = page.locator(".flatpickr-calendar.open .flatpickr-day.today");
    await expect(todayCell).toHaveClass(/flatpickr-disabled/);
    expect(await todayCell.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe("rgba(0, 0, 0, 0)");
    await expect(page.locator(".flatpickr-calendar .flatpickr-monthDropdown-months")).toHaveCount(0);
    await pickDate(page, tomorrow);
    const [y, m, d] = tomorrow.split("-");
    const day = ["Ned", "Pon", "Uto", "Sri", "Čet", "Pet", "Sub"][new Date(tomorrow + "T12:00:00").getDay()];
    await expect(page.locator("#booking-date-display")).toHaveValue(`${day} ${d}.${m}.${y}.`);
  });

  test("C20: the only free instructor is chosen for you, and a start time comes with 1 sat", async ({ page }) => {
    const api = await installMockApi(page, { data: { available: { default: [3] } } });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await page.selectOption("#booking-service", "82");
    await pickDate(page, tomorrow);
    await expect(page.locator("#booking-instructor-select")).toHaveValue("3");
    await page.click('.slot[data-hour="9"]');
    await expect(page.locator("#booking-hours")).toHaveValue("1");
    await expect(page.locator("#booking-summary .summary-price dd")).toHaveText("60 KM");
    await page.selectOption("#booking-hours", "3");
    await page.click('.slot[data-hour="10"]'); // 3 h still fits from 10:00: kept
    await expect(page.locator("#booking-hours")).toHaveValue("3");
    await page.click("#booking-submit");
    await expect(page.locator(".toast-success")).toBeVisible();
    expect(api.calls.find((c) => c.method === "POST" && c.path === "bookings").body).toEqual({ instructor_id: 3, service_id: 82, date: tomorrow, start_time: "10:00", num_of_hours: 3, lang: "bs" });
  });

  test("C22/C25: 'zauzeto' is at least 12 px; the chosen Ne/Da uses the brand colour", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "privateInstruction");
    await pickDate(page, tomorrow);
    await page.selectOption("#booking-instructor-select", "2");
    const size = await page.locator('.slot[data-hour="10"] .slot-state').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(12);
    await choose(page, "skiSchool");
    await page.click('label[for="veg-yes"]');
    await expect.poll(() => page.locator('label[for="veg-yes"]').evaluate((el) => getComputedStyle(el).backgroundColor)).toMatch(/rgb\((181, 27, 36|217, 35, 45)\)/);
  });

  test("C23: when every week is full the form gives way to one line with a contact link", async ({ page }) => {
    await installMockApi(page, { data: { weeks: [{ id: 12, label: "S2", start_date: "2027-01-11", end_date: "2027-01-15", capacity: 100, spots_left: 0, is_active: 1 }] } });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await choose(page, "skiSchool");
    await expect(page.locator("#school-closed")).toHaveText("Sve sedmice škole skijanja su popunjene. Kontaktirajte nas");
    await expect(page.locator("#school-fields")).toBeHidden();
    await expect(page.locator("#booking-submit")).toBeHidden();
    await expect(page.locator("#booking-summary")).toBeHidden();
    await choose(page, "privateInstruction");
    await expect(page.locator("#school-closed")).toBeHidden();
    await expect(page.locator("#booking-submit")).toBeVisible();
  });

  test("C26: with bookings, a button at the top of the page leads to them", async ({ browser }) => {
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    await installMockApi(page, { data: { myBookings: [{ ...PRIVATE_BOOKING }] } });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    const jump = page.locator("#my-bookings-jump");
    await expect(jump).toBeVisible();
    await expect(jump).toHaveText(/Vaše rezervacije\s+\(1\)/);
    expect((await jump.boundingBox()).y).toBeLessThan(844);
    await jump.click();
    const title = page.locator("#my-bookings-title");
    await expect(title).toBeFocused();
    await expect.poll(async () => (await title.boundingBox()).y, { timeout: 5000 }).toBeLessThan(400);
    await page.waitForTimeout(800); // smooth scrolling settles
    expect((await title.boundingBox()).y).toBeGreaterThanOrEqual(await headerBottom(page));
    await ctx.close();
  });

  test("C26: without bookings there is no button", async ({ page }) => {
    await installMockApi(page);
    await loginAs(page, "user");
    await gotoView(page, "booking");
    await expect(page.locator("#booking-form")).toBeVisible();
    await expect(page.locator("#my-bookings-jump")).toBeHidden();
  });

  test("C27/C28: cards show when in the header and the level capitalised; the cancel dialog names the booking", async ({ browser }) => {
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    await installMockApi(page, { data: { myBookings: [{ ...PRIVATE_BOOKING }, { ...SCHOOL_BOOKING }] } });
    await loginAs(page, "user");
    await gotoView(page, "booking");
    const [y, m, d] = PRIVATE_BOOKING.date.split("-");
    const day = ["Ned", "Pon", "Uto", "Sri", "Čet", "Pet", "Sub"][new Date(PRIVATE_BOOKING.date + "T12:00:00").getDay()];
    const when = `${day} ${d}.${m}.${y}. · 10:00–12:00`;
    await expect(page.locator('.booking-card[data-booking-id="321"] .booking-when')).toHaveText(when);
    await expect(page.locator('.booking-card[data-booking-id="322"] .booking-when')).toHaveText("04.01. – 08.01.2027.");
    await expect(page.locator('.booking-card[data-booking-id="322"]')).toContainText("Početnik");
    const cancel = page.locator('[data-cancel="321"]');
    expect((await cancel.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await cancel.click();
    await expect(page.locator("#confirm-modal-message")).toHaveText(`Želite li otkazati rezervaciju: Privatni čas, ${when}, Iman Sijerčić?`);
    await ctx.close();
  });
});
