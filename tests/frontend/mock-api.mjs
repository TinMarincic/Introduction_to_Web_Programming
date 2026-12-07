// In-memory fake of the backend API contract (DESIGN.md), installed with page.route().
// Every request is recorded in api.calls so tests can assert what the frontend sent.
export const API = "http://localhost:8000/";

function iso(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
// "Today" as the site sees it: the calendar date in Europe/Sarajevo, whatever the test machine's zone.
export function sarajevoToday(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sarajevo", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function daysFromToday(n) {
  const [y, m, d] = sarajevoToday().split("-").map(Number);
  const date = new Date(y, m - 1, d, 12);
  date.setDate(date.getDate() + n);
  return iso(date);
}
function eachDay(from, to) {
  const out = [];
  const [y, m, d] = from.split("-").map(Number);
  const cur = new Date(y, m - 1, d, 12);
  for (let i = 0; i < 60 && iso(cur) <= to; i++) { out.push(iso(cur)); cur.setDate(cur.getDate() + 1); }
  return out;
}

/** Sarajevo date and time now as "yyyy-mm-dd" and "HH:MM". */
function sarajevoNow(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sarajevo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return { date: sarajevoToday(at), time: `${p.hour}:${p.minute}` };
}
/** Same rule as the API: a lesson has started at its date + start time, a ski-school sign-up on the week's first day. */
export function bookingStarted(b) {
  const now = sarajevoNow();
  if (b.session_type === "Ski_school") return !!b.week_start_date && b.week_start_date <= now.date;
  return !!b.date && `${b.date} ${String(b.start_time || "00:00").slice(0, 5)}` <= `${now.date} ${now.time}`;
}

export const USERS = {
  user: { id: 10, name: "Ana", surname: "Anić", username: "ana@example.com", role: "user" },
  admin: { id: 1, name: "Tin", surname: "Admin", username: "admin@example.com", role: "admin" },
  instructor: { id: 2, name: "Iman", surname: "Sijerčić", username: "iman@example.com", role: "instructor" }
};

export function defaultData() {
  return {
    instructors: [
      { id: 2, name: "Iman", surname: "Sijerčić", licence: "U1", image_url: "assets/img/team/Iman.jpg", username: "iman@example.com" },
      { id: 3, name: "Vedad", surname: "Šarić", licence: "U2", image_url: null, username: "vedad@example.com" },
      { id: 6, name: "Goran", surname: "Crnoja", licence: "U1", image_url: "assets/img/team/Goran Crnoja U1.jpg", username: "goran@example.com" }
    ],
    services: [
      { id: 4, name: "Ski škola", description: "Sedmični program", price: 250, category: "ski_school", ski_level: "početnik" },
      { id: 5, name: "Ski škola", description: "Sedmični program za skijaše", price: 280, category: "ski_school", ski_level: "napredni" },
      { id: 82, name: "1 na 1", description: "Jedan polaznik", price: 60, category: "private_instruction", ski_level: null },
      { id: 83, name: "1 na 2", description: "Dva polaznika", price: 80, category: "private_instruction", ski_level: null }
    ],
    reviews: [
      { id: 1, grade: 5, note: "Odlično iskustvo!", user_full_name: "Mak Dalilić", created_at: "2026-01-20 10:00:00" },
      { id: 2, grade: 4, note: "Super instruktori.", user_full_name: "Ilma Ćatić", created_at: "2026-01-22 10:00:00" }
    ],
    weeks: [
      { id: 11, label: "Sedmica 1 (4.–8. januar)", start_date: "2027-01-04", end_date: "2027-01-08", capacity: 100, spots_left: 73, is_active: 1 },
      { id: 12, label: "Sedmica 2 (11.–15. januar)", start_date: "2027-01-11", end_date: "2027-01-15", capacity: 100, spots_left: 0, is_active: 1 }
    ],
    available: { default: [2, 3] },
    unavailableDays: [],   // dates GET availability/days reports as available:false
    busy: { "2": [{ start_time: "10:00", num_of_hours: 2 }] },
    myBookings: [],
    schoolSignups: [],   // ski-school sign-ups sent in this test (duplicate check)
    gallery: [],
    canReview: true,
    adminPrivate: { "Iman Sijerčić": [{ booking_id: 501, client_name: "Ana Anić", client_phone: "+38761111222", date: daysFromToday(2), start_time: "10:00:00", session_type: "Private_instruction", service_name: "1 na 2", num_of_hours: 2, status: "confirmed" }] },
    adminSchool: [{ week: { id: 11, label: "Sedmica 1 (4.–8. januar)", capacity: 100, spots_left: 73 }, bookings: [{ booking_id: 601, user_name: "Ana", user_surname: "Anić", child_first_name: "Lejla", child_last_name: "Anić", phone_number: "+38761111222", date_of_birth: "2016-05-01", ski_level: "početnik", address: "", allergies: "", is_vegetarian: 0, status: "confirmed" }] }],
    blocked: [{ date: daysFromToday(5), reason: "Vjetar" }],
    availability: [{ id: 900, date: daysFromToday(1), status: "active" }],
    instructorBookings: [{ booking_id: 501, client_name: "Ana Anić", phone: "+38761111222", date: daysFromToday(1), start_time: "10:00:00", session_type: "Private_instruction", num_of_hours: 2, status: "confirmed" }],
    summary: { hours_this_month: 12, upcoming_this_month: 3 }
  };
}

export async function installMockApi(page, overrides = {}) {
  const data = Object.assign(defaultData(), overrides.data || {});
  const handlers = overrides.handlers || {};
  const api = { calls: [], data };

  await page.route(API + "**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\//, "");
    const method = req.method();
    let body = null;
    const ct = req.headers()["content-type"] || "";
    if (ct.includes("application/json")) {
      try { body = JSON.parse(req.postData() || "null"); } catch { body = null; }
    } else if (ct.includes("multipart/form-data")) {
      body = "multipart";
    }
    const auth = req.headers()["authorization"] || null;
    const call = { method, path, query: Object.fromEntries(url.searchParams), body, auth };
    api.calls.push(call);

    const json = (status, payload, headers = {}) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(payload),
      headers: { "Access-Control-Allow-Origin": "*", ...headers }
    });
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" } });

    const key = `${method} ${path}`;
    for (const [pattern, fn] of Object.entries(handlers)) {
      const [m, p] = pattern.split(" ");
      if (m === method && new RegExp("^" + p + "$").test(path)) {
        const r = await fn(call, data);
        if (r) return json(r.status || 200, r.body ?? {}, r.headers || {});
      }
    }

    // Default behaviour
    if (key === "GET instructors") return json(200, data.instructors.map(({ username, ...i }) => i));
    if (key === "GET instructors/available") return json(200, data.instructors.filter(i => (data.available[call.query.date] || data.available.default).includes(i.id)).map(({ id, name, surname }) => ({ id, name, surname })));
    let m;
    if (method === "GET" && (m = /^instructors\/(\d+)\/busy$/.exec(path))) return json(200, data.busy[m[1]] || []);
    if (key === "GET api/services") return json(200, data.services);
    if (key === "GET reviews") return json(200, data.reviews);
    if (key === "GET gallery") return json(200, data.gallery);
    if (key === "GET ski-school/weeks") return json(200, data.weeks.filter(w => w.is_active));
    if (key === "GET availability/days") {
      return json(200, eachDay(call.query.from, call.query.to).map((date) => ({ date, available: !data.unavailableDays.includes(date) })));
    }
    if (key === "POST auth/login") {
      const u = Object.values(USERS).find(x => x.username === body.username);
      if (!u || body.password !== "correct-password") return json(401, { error: "Pogrešan email ili lozinka." });
      return json(200, { token: "token-" + u.role, user: u });
    }
    // Registration, forgot password, resend verification, bookings and the contact form also carry `lang` ("bs" / "en":
    // the page's language, which the API uses for the customer's emails). Like the API, the mock never refuses it.
    if (key === "POST auth/register") return json(201, { message: "ok" });
    if (key === "POST auth/verify-email") return body.token === "good-token" ? json(200, { message: "ok" }) : json(400, { error: "bad" });
    if (key === "POST auth/resend-verification") return json(200, { message: "Ako račun postoji i nije potvrđen, poslali smo novi link." });
    if (key === "POST auth/forgot-password") return json(200, { message: "Ako račun postoji, poslali smo link." });
    if (key === "POST auth/reset-password") return body.token === "reset-token-1234567890" ? json(200, { message: "ok" }) : json(400, { error: "Link nije važeći." });

    // Everything below needs a token
    if (!auth) return json(401, { error: "Morate biti prijavljeni." });
    if (auth === "Bearer expired") return json(401, { error: "Sesija je istekla." });

    if (key === "GET me/bookings") return json(200, data.myBookings);
    if (key === "GET me/can-review") return json(200, { can_review: data.canReview });
    if (key === "POST bookings") return json(201, { booking_id: 777 });
    if (key === "POST bookings/ski-school") {
      // Like the API: the same child (name + birth date) twice in one week by the same account is refused.
      const same = (s) => s.week_id === body.week_id && s.date_of_birth === body.date_of_birth &&
        String(s.first_name).toLowerCase() === String(body.first_name).toLowerCase() &&
        String(s.last_name).toLowerCase() === String(body.last_name).toLowerCase();
      if (data.schoolSignups.some(same)) return json(409, { error: "Ovo dijete je već prijavljeno za odabranu sedmicu.", code: "already_signed_up" });
      data.schoolSignups.push({ ...body });
      return json(201, { booking_id: 778 });
    }
    if (method === "DELETE" && (m = /^bookings\/(\d+)$/.exec(path))) {
      // Like the API: customers cannot cancel a lesson that has started or a ski-school week that has begun.
      const b = data.myBookings.find((x) => String(x.id) === m[1]);
      if (b && auth !== "Bearer token-admin" && bookingStarted(b)) {
        return json(409, {
          error: b.session_type === "Ski_school"
            ? "Sedmica ski škole je već počela, pa prijavu nije moguće otkazati. Za pomoć nas kontaktirajte."
            : "Čas je već počeo ili je završen, pa ga nije moguće otkazati. Za pomoć nas kontaktirajte.",
          code: "booking_started"
        });
      }
      data.myBookings = data.myBookings.filter((x) => String(x.id) !== m[1]);
      return json(200, { message: "Rezervacija je otkazana." });
    }
    if (key === "POST reviews") return json(201, { id: 99 });
    if (method === "DELETE" && /^reviews\/\d+$/.test(path)) return json(200, { message: "Recenzija je obrisana." });
    if (key === "POST contact") return json(200, { message: "ok" });
    if (key === "GET me/instructor/summary") return json(200, data.summary);
    if (key === "GET me/instructor/bookings") return json(200, data.instructorBookings);
    if (key === "GET me/availability") return json(200, data.availability);
    if (key === "POST availability") return json(201, { id: 901 });
    if (method === "PUT" && /^availability\/\d+$/.test(path)) return json(200, { ok: true });
    if (key === "GET admin/bookings/private") return json(200, data.adminPrivate);
    if (key === "GET admin/bookings/ski-school") return json(200, data.adminSchool);
    if (key === "GET admin/ski-school/weeks") return json(200, data.weeks);
    if (key === "POST admin/ski-school/weeks") return json(201, { id: 13 });
    if (method === "PUT" && /^admin\/ski-school\/weeks\/\d+$/.test(path)) return json(200, {});
    if (method === "DELETE" && /^admin\/ski-school\/weeks\/\d+$/.test(path)) return json(409, { error: "Sedmica ima prijave.", code: "week_has_bookings" });
    if (key === "GET admin/instructors") return json(200, data.instructors);
    if (key === "POST instructors") return json(201, { id: 5 });
    if (method === "PUT" && /^instructors\/\d+$/.test(path)) return json(200, {});
    if (method === "POST" && /^instructors\/\d+\/image$/.test(path)) return json(200, {});
    if (method === "DELETE" && /^instructors\/\d+$/.test(path)) return json(409, { error: "Instruktor ima buduće rezervacije." });
    if (key === "POST api/services") return json(201, { id: 90 });
    if (method === "PUT" && /^api\/services\/\d+$/.test(path)) return json(200, {});
    if (method === "DELETE" && /^api\/services\/\d+$/.test(path)) return json(200, {});
    if (key === "GET admin/blocked-dates") return json(200, data.blocked);
    if (method === "DELETE" && /^admin\/blocked-dates\//.test(path)) return json(200, {});
    if (key === "DELETE admin/bookings/range") return json(200, { message: "Otkazano rezervacija: 3.", cancelled: 3 });
    if (key === "POST gallery") return json(201, { items: [] });
    if (key === "DELETE gallery") return json(200, {});

    return json(404, { error: "Nije pronađeno (mock): " + key });
  });

  return api;
}

export async function loginAs(page, role) {
  const u = USERS[role];
  await page.addInitScript(([token, user]) => {
    if (!sessionStorage.getItem("__session_seeded")) {
      localStorage.setItem("unisport.session", JSON.stringify({ token, user }));
      sessionStorage.setItem("__session_seeded", "1");
    }
  }, ["token-" + role, u]);
}
