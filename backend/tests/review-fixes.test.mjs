// Fixes from the launch-day backend reviews (security S2–S9, correctness C1–C8):
// login lockout and timing, soft cancellation, review eligibility, per-account
// caps, duplicate sign-ups, daily report, cleanup, readiness, uploads.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { startApp, SEED, localDate, CRON_SECRET, sleep } from './lib/harness.mjs';

const PHP = process.env.TEST_PHP ?? 'php';
let app;
let admin;
let user1;
let user2;
let user3;

before(async () => {
  app = await startApp('review_fixes');
  admin = await app.login(SEED.admin);
  user1 = await app.login(SEED.user1);
  user2 = await app.login(SEED.user2);
  user3 = await app.login(SEED.user3);
});
after(async () => { await app.stop(); });

const bucket = (scope, id) => createHash('sha256').update(`${scope}|${String(id).toLowerCase()}`).digest('hex');
const nowSec = () => Math.floor(Date.now() / 1000);
const cron = () => app.request('POST', '/cron/daily-report', { headers: { 'X-Cron-Secret': CRON_SECRET } });
const lesson = (extra = {}) => ({ instructor_id: SEED.ana.id, service_id: 1, date: localDate(3), start_time: '09:00', num_of_hours: 1, ...extra });
const child = (weekId, extra = {}) => ({
  week_id: weekId, first_name: 'Mali', last_name: 'Skijaš', phone_number: '+387 61 222 333', date_of_birth: '2016-03-04',
  ski_level: 'početnik', is_vegetarian: 0, ...extra,
});
async function newWeek(label, start, end, capacity = 50) {
  const r = await app.request('POST', '/admin/ski-school/weeks', { token: admin, body: { label, start_date: start, end_date: end, capacity } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.id;
}
async function insertLesson(userId, date, start, instructorId = SEED.marko.id) {
  const r = await app.query(
    "INSERT INTO bookings (user_id, instructor_id, service_id, session_type, date, start_time, num_of_hours, status) VALUES (?, ?, 1, 'Private_instruction', ?, ?, 1, 'confirmed')",
    [userId, instructorId, date, start]);
  return r.insertId;
}
const hash = (pw, cost) => spawnSync(PHP, ['-r', 'echo password_hash($argv[1], PASSWORD_BCRYPT, ["cost" => (int) $argv[2]]);', pw, String(cost)], { encoding: 'utf8' }).stdout;

// ---------------------------------------------------------------- S2 / S6

test('S2: wrong passwords for an address do not lock its owner out; only failures count', async () => {
  const victim = { username: SEED.user3.username, password: SEED.user3.password };
  const attacker = '198.51.100.10';
  for (let i = 0; i < 10; i++) {
    assert.equal((await app.request('POST', '/auth/login', { ip: attacker, body: { ...victim, password: `Wrong#${i}x` } })).status, 401);
  }
  assert.equal((await app.request('POST', '/auth/login', { ip: attacker, body: { ...victim, password: 'Wrong#11x' } })).status, 429, 'the guessing IP is stopped');
  assert.equal((await app.request('POST', '/auth/login', { ip: '198.51.100.11', body: victim })).status, 200, 'the owner, elsewhere, signs in');

  // Successful logins never fill a bucket: 12 in a row from different IPs, then one typo and a login still work.
  for (let i = 0; i < 12; i++) assert.equal((await app.request('POST', '/auth/login', { body: victim })).status, 200);
  const ip = '198.51.100.12';
  assert.equal((await app.request('POST', '/auth/login', { ip, body: { ...victim, password: 'Typo#123' } })).status, 401);
  assert.equal((await app.request('POST', '/auth/login', { ip, body: victim })).status, 200);
  // A success clears that IP's failures for the address.
  const [row] = await app.query('SELECT hits FROM rate_limits WHERE bucket = ?', [bucket('login:fail:email-ip', `${victim.username}|${ip}`)]);
  assert.equal(row, undefined);
});

test('S6: failed logins take the same time for unknown emails, legacy cost-10 accounts and current accounts', async () => {
  await app.query('UPDATE users SET password = ? WHERE id = ?', [hash('Legacy#2026', 10), SEED.user2.id]);
  // The three kinds are measured in turns, so a busy moment on the machine hits them all alike.
  const names = { unknown: 'nobody-timing@example.test', legacy: SEED.user2.username, current: SEED.marko.username };
  const times = { unknown: [], legacy: [], current: [] };
  for (let round = 0; round < 5; round++) {
    for (const [kind, username] of Object.entries(names)) {
      const t = performance.now();
      const r = await app.request('POST', '/auth/login', { body: { username, password: 'Wrong#Password1' } });
      times[kind].push(performance.now() - t);
      assert.equal(r.status, 401);
    }
  }
  const median = (list) => [...list].sort((a, b) => a - b)[2];
  const unknown = median(times.unknown);
  const legacy = median(times.legacy);
  const current = median(times.current);
  for (const t of [unknown, legacy, current]) assert.ok(t >= 390, `padded to the minimum (${t.toFixed(0)} ms)`);
  // Before the fix the gap was a whole bcrypt (about 300 ms on a response of under 100 ms); allow noise only.
  const tolerance = Math.max(150, unknown * 0.3);
  assert.ok(Math.abs(unknown - legacy) < tolerance, `unknown ${unknown.toFixed(0)} ms vs legacy ${legacy.toFixed(0)} ms`);
  assert.ok(Math.abs(unknown - current) < tolerance, `unknown ${unknown.toFixed(0)} ms vs current ${current.toFixed(0)} ms`);
  // The legacy account still signs in (and is rehashed).
  assert.equal((await app.request('POST', '/auth/login', { body: { username: SEED.user2.username, password: 'Legacy#2026' } })).status, 200);
  const [{ password }] = await app.query('SELECT password FROM users WHERE id = ?', [SEED.user2.id]);
  assert.doesNotMatch(password, /^\$2y\$10\$/);
  await app.query('UPDATE users SET password = ? WHERE id = ?', [hash(SEED.user2.password, 10), SEED.user2.id]);
});

// ---------------------------------------------------------------- C1 / S8 / C11

test('C1: a cancellation keeps the row (status, when, by whom) and the booking disappears everywhere', async () => {
  const marko = await app.login(SEED.marko);
  const date = localDate(2);
  const b = await app.request('POST', '/bookings', { token: user1, body: lesson({ instructor_id: SEED.marko.id, date, start_time: '13:00', num_of_hours: 2 }) });
  assert.equal(b.status, 201);
  const id = b.json.booking_id;
  const hoursBefore = (await app.request('GET', '/me/instructor/summary', { token: marko })).json.hours_this_month;

  assert.equal((await app.request('DELETE', `/bookings/${id}`, { token: user1 })).status, 200);
  const [row] = await app.query('SELECT status, cancelled_at, cancelled_by FROM bookings WHERE id = ?', [id]);
  assert.equal(row.status, 'cancelled');
  assert.ok(row.cancelled_at);
  assert.equal(row.cancelled_by, SEED.user1.id);

  assert.ok(!(await app.request('GET', '/me/bookings', { token: user1 })).json.some((x) => x.id === id), '/me/bookings');
  assert.ok(!(await app.request('GET', `/instructors/${SEED.marko.id}/busy?date=${date}`)).json.some((x) => x.start_time === '13:00'), 'busy slots');
  assert.ok(!(await app.request('GET', '/me/instructor/bookings', { token: marko })).json.some((x) => x.booking_id === id), 'instructor list');
  const adminList = (await app.request('GET', '/admin/bookings/private', { token: admin })).json;
  assert.ok(!Object.values(adminList).flat().some((x) => x.booking_id === id), 'admin list');
  const hoursAfter = (await app.request('GET', '/me/instructor/summary', { token: marko })).json.hours_this_month;
  if (date.slice(0, 7) === localDate(0).slice(0, 7)) assert.equal(hoursAfter, hoursBefore - 2, 'instructor hours');
  // The slot is free again; a second cancel of the same booking is "not found".
  assert.equal((await app.request('POST', '/bookings', { token: user2, body: lesson({ instructor_id: SEED.marko.id, date, start_time: '13:00', num_of_hours: 2 }) })).status, 201);
  assert.equal((await app.request('DELETE', `/bookings/${id}`, { token: user1 })).status, 404);
  assert.equal((await app.request('DELETE', `/bookings/${id}`, { token: admin })).status, 404);
});

test('C1: cancelled bookings do not count for capacity, caps, the daily report or reviews', async () => {
  const week = await newWeek('C1 kapacitet', '2027-03-01', '2027-03-05', 1);
  const first = await app.request('POST', '/bookings/ski-school', { token: user1, body: child(week) });
  assert.equal(first.status, 201);
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user2, body: child(week) })).json.code, 'week_full');
  assert.equal((await app.request('DELETE', `/bookings/${first.json.booking_id}`, { token: user1 })).status, 200);
  const ski = (await app.request('GET', '/admin/bookings/ski-school', { token: admin })).json.find((w) => w.week.id === week);
  assert.equal(ski.bookings.length, 0, 'admin ski-school list');
  assert.equal(ski.week.spots_left, 1);
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user2, body: child(week) })).status, 201, 'the place is free again');

  // A cancelled lesson that already took place gives no right to review.
  await app.query('DELETE FROM bookings WHERE user_id = ?', [SEED.user3.id]);
  const past = await insertLesson(SEED.user3.id, localDate(-2), '10:00:00');
  assert.equal((await app.request('GET', '/me/can-review', { token: user3 })).json.can_review, true);
  assert.equal((await app.request('DELETE', `/bookings/${past}`, { token: admin })).status, 200, 'admins can cancel past lessons');
  assert.equal((await app.request('GET', '/me/can-review', { token: user3 })).json.can_review, false);
  assert.equal((await app.request('POST', '/reviews', { token: user3, body: { grade: 5 } })).status, 403);
});

test('S8: customers cannot cancel a lesson that has started or a ski-school week that is running; admins can', async () => {
  await app.query('DELETE FROM rate_limits');
  const today = await insertLesson(SEED.user1.id, localDate(0), '00:00:00', SEED.lejla.id);
  const yesterday = await insertLesson(SEED.user1.id, localDate(-1), '15:00:00', SEED.lejla.id);
  for (const id of [today, yesterday]) {
    const r = await app.request('DELETE', `/bookings/${id}`, { token: user1 });
    assert.equal(r.status, 409);
    assert.equal(r.json.code, 'booking_started');
    assert.match(r.json.error, /već počeo/);
  }
  const running = await newWeek('S8 u toku', localDate(-1), localDate(3));
  const [{ insertId: signup }] = [await app.query(
    "INSERT INTO bookings (user_id, service_id, session_type, status, ski_school_week_id, first_name, last_name, date_of_birth, ski_level) VALUES (?, 4, 'Ski_school', 'confirmed', ?, 'Tekući', 'Polaznik', '2016-01-01', 'početnik')",
    [SEED.user1.id, running])];
  const r = await app.request('DELETE', `/bookings/${signup}`, { token: user1 });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'booking_started');
  assert.match(r.json.error, /Sedmica ski škole je već počela/);
  // Not yet started: allowed.
  const later = await insertLesson(SEED.user1.id, localDate(5), '15:00:00', SEED.lejla.id);
  assert.equal((await app.request('DELETE', `/bookings/${later}`, { token: user1 })).status, 200);
  // Admins may still cancel all of them.
  for (const id of [today, yesterday, signup]) {
    assert.equal((await app.request('DELETE', `/bookings/${id}`, { token: admin })).status, 200);
  }
});

test('C11: two simultaneous cancellations: one succeeds and the emails go out once', async () => {
  await app.query('DELETE FROM rate_limits');
  const b = await app.request('POST', '/bookings', { token: user1, body: lesson({ instructor_id: SEED.ana.id, date: localDate(6), start_time: '11:00' }) });
  assert.equal(b.status, 201);
  await app.settleMails();
  const before = app.mails().length;
  const results = await Promise.all([1, 2, 3].map(() => app.request('DELETE', `/bookings/${b.json.booking_id}`, { token: user1 })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 404, 404]);
  await app.mailsSince(before, 2);
  await app.settleMails(400);
  const sent = app.mails().slice(before);
  assert.equal(sent.filter((m) => m.to === SEED.ana.username).length, 1, 'one email to the instructor');
  assert.equal(sent.filter((m) => m.to === 'admin-inbox@unisport.test').length, 1, 'one alert to the school');
});

test('admin range cancellation keeps the rows as cancelled', async () => {
  const date = localDate(6);
  const b = await app.request('POST', '/bookings', { token: user2, body: lesson({ instructor_id: SEED.ana.id, date, start_time: '14:00' }) });
  assert.equal(b.status, 201, JSON.stringify(b.json));
  const r = await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: date, end_date: date } });
  assert.equal(r.json.cancelled, 1);
  const [row] = await app.query('SELECT status, cancelled_by FROM bookings WHERE id = ?', [b.json.booking_id]);
  assert.deepEqual(row, { status: 'cancelled', cancelled_by: 1 });
  await app.request('DELETE', `/admin/blocked-dates/${date}`, { token: admin });
});

// ---------------------------------------------------------------- S7

test('S7: a review needs a lesson that has started (not a future one), and started lessons cannot be cancelled', async () => {
  await app.query('DELETE FROM bookings WHERE user_id = ?', [SEED.user3.id]);
  const future = await insertLesson(SEED.user3.id, localDate(4), '10:00:00', SEED.ana.id);
  assert.equal((await app.request('GET', '/me/can-review', { token: user3 })).json.can_review, false);
  assert.equal((await app.request('POST', '/reviews', { token: user3, body: { grade: 4 } })).status, 403);
  // Today, later than now: not yet (23:00 is outside lesson hours but works as "later today").
  const laterToday = await insertLesson(SEED.user3.id, localDate(0), '23:59:00', SEED.ana.id);
  assert.equal((await app.request('GET', '/me/can-review', { token: user3 })).json.can_review, false);
  // A ski-school week that has started counts; once started, the customer cannot cancel it.
  const week = await newWeek('S7 u toku', localDate(0), localDate(4));
  const s = await app.query(
    "INSERT INTO bookings (user_id, service_id, session_type, status, ski_school_week_id, first_name, last_name, date_of_birth, ski_level) VALUES (?, 4, 'Ski_school', 'confirmed', ?, 'Dijete', 'Recenzent', '2015-01-01', 'početnik')",
    [SEED.user3.id, week]);
  assert.equal((await app.request('GET', '/me/can-review', { token: user3 })).json.can_review, true);
  assert.equal((await app.request('POST', '/reviews', { token: user3, body: { grade: 5, note: 'Super' } })).status, 201);
  assert.equal((await app.request('DELETE', `/bookings/${s.insertId}`, { token: user3 })).status, 409);
  await app.query('DELETE FROM bookings WHERE id IN (?, ?, ?)', [future, laterToday, s.insertId]);
  await app.query('DELETE FROM reviews WHERE user_id = ?', [SEED.user3.id]);
});

// ---------------------------------------------------------------- S4 / S5

test('S4: at most 10 cancellations per account and day', async () => {
  const u = await app.login(SEED.user3);
  await app.query('DELETE FROM rate_limits WHERE bucket = ?', [bucket('cancel:user', SEED.user3.id)]);
  const ids = [];
  for (let i = 0; i < 11; i++) ids.push(await insertLesson(SEED.user3.id, localDate(30 + i), '12:00:00', SEED.lejla.id));
  for (let i = 0; i < 10; i++) assert.equal((await app.request('DELETE', `/bookings/${ids[i]}`, { token: u })).status, 200, `cancel ${i + 1}`);
  const r = await app.request('DELETE', `/bookings/${ids[10]}`, { token: u });
  assert.equal(r.status, 429);
  assert.equal(r.json.code, 'rate_limited');
  assert.ok(Number(r.headers.get('retry-after')) > 3600);
  assert.equal((await app.request('DELETE', `/bookings/${ids[10]}`, { token: admin })).status, 200, 'admins are not limited');
  await app.query('DELETE FROM rate_limits WHERE bucket = ?', [bucket('cancel:user', SEED.user3.id)]);
});

test('S4: at most 20 new bookings per account and day; refused attempts do not count; admins exempt', async () => {
  const key = bucket('booking:user:day', SEED.user3.id);
  await app.query('DELETE FROM rate_limits WHERE bucket = ?', [key]);
  const ok = await app.request('POST', '/bookings', { token: user3, body: lesson({ instructor_id: SEED.lejla.id, date: localDate(2), start_time: '15:00' }) });
  assert.equal(ok.status, 201);
  const taken = await app.request('POST', '/bookings', { token: user3, body: lesson({ instructor_id: SEED.lejla.id, date: localDate(2), start_time: '15:00' }) });
  assert.equal(taken.json.code, 'slot_taken');
  assert.equal((await app.query('SELECT hits FROM rate_limits WHERE bucket = ?', [key]))[0].hits, 1, 'only the created booking counted');

  await app.query('UPDATE rate_limits SET hits = 20, window_start = ? WHERE bucket = ?', [nowSec(), key]);
  const capped = await app.request('POST', '/bookings', { token: user3, body: lesson({ instructor_id: SEED.lejla.id, date: localDate(3), start_time: '15:00' }) });
  assert.equal(capped.status, 429);
  assert.equal(capped.json.code, 'rate_limited');
  const week = await newWeek('S4 dnevni', '2027-03-08', '2027-03-12');
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user3, body: child(week) })).status, 429, 'ski-school sign-ups share the cap');
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: admin, body: child(week) })).status, 201, 'admin exempt');
  await app.query('DELETE FROM rate_limits WHERE bucket = ?', [key]);
  await app.query('DELETE FROM bookings WHERE id = ?', [ok.json.booking_id]);
});

test('S5: at most 12 active ski-school sign-ups per account across all weeks', async () => {
  const u = await app.login(SEED.user2);
  await app.query("DELETE FROM bookings WHERE user_id = ? AND session_type = 'Ski_school'", [SEED.user2.id]);
  await app.query('DELETE FROM rate_limits WHERE bucket = ?', [bucket('booking:user:day', SEED.user2.id)]);
  const w1 = await newWeek('S5 prva', '2027-03-15', '2027-03-19');
  const w2 = await newWeek('S5 druga', '2027-03-22', '2027-03-26');
  const w3 = await newWeek('S5 treća', '2027-03-29', '2027-04-02');
  for (const w of [w1, w2]) {
    for (let i = 0; i < 6; i++) {
      assert.equal((await app.request('POST', '/bookings/ski-school', { token: u, body: child(w, { first_name: `Dijete${i}` }) })).status, 201);
    }
  }
  const r = await app.request('POST', '/bookings/ski-school', { token: u, body: child(w3) });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'too_many_signups');
  assert.match(r.json.error, /najviše 12 aktivnih prijava/);
  // Sign-ups in weeks that have ended do not count.
  await app.query("UPDATE ski_school_weeks SET start_date = '2026-01-05', end_date = '2026-01-09' WHERE id = ?", [w1]);
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: u, body: child(w3) })).status, 201);
  await app.query("DELETE FROM bookings WHERE user_id = ? AND session_type = 'Ski_school'", [SEED.user2.id]);
  await app.query('DELETE FROM rate_limits WHERE bucket = ?', [bucket('booking:user:day', SEED.user2.id)]);
});

test('S5: registration is limited per IP per hour (5) and per day (10)', async () => {
  const ip = '198.51.100.40';
  await app.query('INSERT INTO rate_limits (bucket, window_start, hits) VALUES (?, ?, 10)', [bucket('register:ip:day', ip), nowSec()]);
  const r = await app.request('POST', '/auth/register', {
    ip, body: { name: 'Dnevni', surname: 'Limit', username: 'dnevni.limit@example.test', password: 'Sigurna#Lozinka1', phone: '+387 62 555 000' } });
  assert.equal(r.status, 429);
  assert.equal(r.json.code, 'rate_limited');
});

// ---------------------------------------------------------------- C6

test('C6: the same child in the same week by the same account: 409 already_signed_up (also in parallel)', async () => {
  await app.query('DELETE FROM rate_limits');
  const week = await newWeek('C6 duplikat', '2027-04-05', '2027-04-09');
  const body = child(week, { first_name: 'Duplo', last_name: 'Dijete', date_of_birth: '2017-05-05' });
  const first = await app.request('POST', '/bookings/ski-school', { token: user1, body });
  assert.equal(first.status, 201);
  const again = await app.request('POST', '/bookings/ski-school', { token: user1, body });
  assert.equal(again.status, 409);
  assert.equal(again.json.code, 'already_signed_up');
  assert.match(again.json.error, /već prijavljeno/);
  // Same name, case-insensitive (the DB collation); a different birth date or another account is someone else.
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user1, body: { ...body, first_name: 'DUPLO' } })).json.code, 'already_signed_up');
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user1, body: { ...body, date_of_birth: '2018-05-05' } })).status, 201);
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user2, body })).status, 201);
  // After cancelling, the child can be signed up again.
  assert.equal((await app.request('DELETE', `/bookings/${first.json.booking_id}`, { token: user1 })).status, 200);
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user1, body })).status, 201);

  const par = { ...body, first_name: 'Paralelno' };
  const results = await Promise.all([1, 2, 3, 4].map(() => app.request('POST', '/bookings/ski-school', { token: user3, body: par })));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409]);
  const [{ n }] = await app.query("SELECT COUNT(*) n FROM bookings WHERE first_name = 'Paralelno' AND status <> 'cancelled'");
  assert.equal(n, 1);
});

// ---------------------------------------------------------------- C5 / C7

test('C5: the daily report is sent once per day, also without lessons, with the ski-school weeks', async () => {
  await app.query('DELETE FROM report_runs');
  await app.query("UPDATE bookings SET status = 'cancelled' WHERE date = ?", [localDate(0)]);
  const week = await newWeek('C5 sedmica', localDate(-1), localDate(3));
  await app.query(
    "INSERT INTO bookings (user_id, service_id, session_type, status, ski_school_week_id, first_name, last_name, phone_number, date_of_birth, ski_level, is_vegetarian, allergies) VALUES (?, 4, 'Ski_school', 'confirmed', ?, 'Lana', 'Izvještaj', '+387 61 000 111', '2016-01-01', 'početnik', 1, 'orasi')",
    [SEED.user1.id, week]);
  await app.settleMails();
  const before = app.mails().length;
  const r = await cron();
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.sent, true);
  assert.equal(r.json.already_sent, false);
  assert.equal(r.json.bookings, 0);
  assert.ok(r.json.ski_school >= 1);
  const mail = app.mails().slice(before).find((m) => m.to === 'admin-inbox@unisport.test');
  assert.ok(mail, 'sent on a day without private lessons');
  assert.match(mail.text, /Danas nema privatnih časova\./);
  assert.match(mail.text, /=== Ski škola ===/);
  assert.match(mail.text, /C5 sedmica .*u toku: 1\/50 polaznika/);
  assert.match(mail.text, /Lana Izvještaj, \d+ god\. – početnik/);
  assert.match(mail.text, /Vegetarijanac: da · Alergije \/ napomene: orasi/);

  const again = await cron();
  assert.equal(again.status, 200);
  assert.equal(again.json.already_sent, true);
  assert.equal(again.json.sent, false);
  await sleep(200);
  assert.equal(app.mails().slice(before).filter((m) => m.to === 'admin-inbox@unisport.test').length, 1, 'not sent twice');
  const runs = await app.query('SELECT report_date, sent_at FROM report_runs');
  assert.equal(runs.length, 1);
  assert.ok(runs[0].sent_at);
  await app.query('UPDATE ski_school_weeks SET is_active = 0 WHERE id = ?', [week]);
});

test('C5: parallel cron calls send one report', async () => {
  await app.query('DELETE FROM report_runs');
  await app.settleMails();
  const before = app.mails().length;
  const results = await Promise.all([1, 2, 3].map(() => cron()));
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
  assert.equal(results.filter((r) => r.json.sent).length, 1);
  await sleep(200);
  assert.equal(app.mails().slice(before).filter((m) => m.to === 'admin-inbox@unisport.test').length, 1);
});

test('C7: the daily cron removes expired unverified accounts (frees the phone), expired reset tokens and stale rate limits', async () => {
  const past = '2026-01-01 00:00:00';
  const future = '2099-01-01 00:00:00';
  const add = async (email, phone, verified, vexp, rexp = null) => (await app.query(
    "INSERT INTO users (name, surname, username, password, phone, role, email_verified, verification_token_hash, verification_expires, reset_token_hash, reset_expires) VALUES ('Ne', 'Potvrđen', ?, 'x', ?, 'user', ?, ?, ?, ?, ?)",
    [email, phone, verified, vexp ? 'a'.repeat(64) : null, vexp, rexp ? 'b'.repeat(64) : null, rexp])).insertId;
  const expired = await add('istekao@example.test', '+387 62 900 001', 0, past);
  const pending = await add('ceka@example.test', '+387 62 900 002', 0, future);
  const legacy = await add('stari@example.test', '+387 62 900 003', 0, null);
  const resetting = await add('reset@example.test', '+387 62 900 004', 0, past, future);
  const withBooking = await add('rezervacija@example.test', '+387 62 900 005', 0, past);
  await insertLesson(withBooking, localDate(-30), '10:00:00');
  const verified = await add('potvrden@example.test', '+387 62 900 006', 1, null, past);
  await app.query("UPDATE users SET reset_token_hash = 'c' WHERE id = ?", [verified]);
  await app.query('INSERT INTO rate_limits (bucket, window_start, hits) VALUES (?, ?, 3)', ['f'.repeat(64), nowSec() - 3 * 86400]);
  await app.query('DELETE FROM report_runs');

  const r = await cron();
  assert.equal(r.status, 200);
  assert.ok(r.json.cleanup.unverified_users_deleted >= 1);
  assert.ok(r.json.cleanup.reset_tokens_cleared >= 1);
  assert.ok(r.json.cleanup.rate_limit_rows_deleted >= 1);
  const left = (await app.query('SELECT id FROM users WHERE id IN (?, ?, ?, ?, ?, ?)', [expired, pending, legacy, resetting, withBooking, verified])).map((x) => x.id);
  assert.deepEqual(left.sort((a, b) => a - b), [pending, legacy, resetting, withBooking, verified].sort((a, b) => a - b));
  const [v] = await app.query('SELECT reset_token_hash, reset_expires FROM users WHERE id = ?', [verified]);
  assert.deepEqual(v, { reset_token_hash: null, reset_expires: null });
  assert.equal((await app.query('SELECT COUNT(*) n FROM rate_limits WHERE bucket = ?', ['f'.repeat(64)]))[0].n, 0);

  // The phone number of the deleted account can be registered again.
  const reg = await app.request('POST', '/auth/register', {
    body: { name: 'Nova', surname: 'Registracija', username: 'nova.reg@example.test', password: 'Sigurna#Lozinka1', phone: '+387 62 900 001' } });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
});

// ---------------------------------------------------------------- C8

test('C8: GET /health/ready is 200 when configuration and database are fine', async () => {
  const r = await app.request('GET', '/health/ready');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { status: 'ok', config: true, database: true });
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('C8: GET /health/ready is 503 when the database is unreachable or production config is incomplete; /health stays 200', async () => {
  const noDb = await startApp('ready_nodb', { DB_PORT: '1' });
  try {
    const r = await noDb.request('GET', '/health/ready');
    assert.equal(r.status, 503);
    assert.deepEqual(r.json, { status: 'not_ready', config: true, database: false });
    assert.equal((await noDb.request('GET', '/health')).status, 200);
  } finally {
    await noDb.stop();
  }
  const prod = await startApp('ready_prod', { APP_ENV: 'production' });
  try {
    const r = await prod.request('GET', '/health/ready');
    assert.equal(r.status, 503);
    assert.deepEqual(r.json, { status: 'not_ready', config: false, database: true });
    assert.doesNotMatch(r.text, /MAIL_DRIVER|STORAGE|DB_SSL/, 'no details');
    assert.equal((await prod.request('GET', '/health')).status, 200);
  } finally {
    await prod.stop();
  }
});

test('C5: when the report cannot be sent the cron gets 502 and the next call tries again', async () => {
  const broken = await startApp('report_broken', { MAIL_DRIVER: 'brevo', BREVO_API_KEY: '' });
  try {
    const r = await broken.request('POST', '/cron/daily-report', { headers: { 'X-Cron-Secret': CRON_SECRET } });
    assert.equal(r.status, 502);
    assert.equal(r.json.code, 'mail_failed');
    assert.deepEqual(await broken.query('SELECT * FROM report_runs'), [], 'the claim is released for a retry');
  } finally {
    await broken.stop();
  }
});

// ---------------------------------------------------------------- C3

/** A JPEG made by GD with an EXIF APP1 segment saying "rotate 90° clockwise" (Orientation 6). */
function portraitJpeg(width, height) {
  const r = spawnSync(PHP, ['-r', '$i = imagecreatetruecolor((int) $argv[1], (int) $argv[2]); ob_start(); imagejpeg($i, null, 80); echo base64_encode(ob_get_clean());', String(width), String(height)], { encoding: 'utf8' });
  const jpeg = Buffer.from(r.stdout, 'base64');
  const tiff = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), len, payload, jpeg.subarray(2)]);
}

/** A PNG header claiming the given size (getimagesize reads only this). */
function pngHeader(width, height) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crcBuf = Buffer.concat([Buffer.from(type), data]);
    let c = ~0;
    for (const b of crcBuf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
    const crc = Buffer.alloc(4); crc.writeUInt32BE((~c) >>> 0);
    return Buffer.concat([len, crcBuf, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.from([0, 0]))), chunk('IEND', Buffer.alloc(0))]);
}

test('C3: photos are rotated after resizing (portrait stays portrait); over 24 MP is refused per file', async () => {
  const form = new FormData();
  form.append('media', new Blob([portraitJpeg(3200, 1600)], { type: 'image/jpeg' }), 'portret.jpg');
  const r = await app.request('POST', '/gallery', { token: admin, form });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const stored = join(app.dir, 'storage', r.json.items[0].key);
  const size = spawnSync(PHP, ['-r', '$s = getimagesize($argv[1]); echo $s[0], "x", $s[1];', stored], { encoding: 'utf8' }).stdout;
  assert.equal(size, '800x1600', 'resized to 1600 px, then rotated to portrait');

  const huge = new FormData();
  huge.append('media', new Blob([pngHeader(5000, 5000)], { type: 'image/png' }), 'ogromna.png');
  const big = await app.request('POST', '/gallery', { token: admin, form: huge });
  assert.equal(big.status, 400);
  assert.match(big.json.error, /najviše 24 MP/);
});

test('C3: a storage failure for one file is reported for that file and the others are kept', async () => {
  const dir = join(app.dir, 'storage', 'gallery');
  assert.ok(existsSync(dir));
  chmodSync(dir, 0o555);
  try {
    const form = new FormData();
    form.append('media', new Blob([portraitJpeg(40, 20)], { type: 'image/jpeg' }), 'ne-moze.jpg');
    const r = await app.request('POST', '/gallery', { token: admin, form });
    assert.equal(r.status, 400, JSON.stringify(r.json));
    assert.equal(r.json.code, 'upload_rejected');
    assert.match(r.json.error, /nije moguće spremiti/);
    assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
  } finally {
    chmodSync(dir, 0o755);
  }
  assert.ok(readdirSync(dir).length >= 1, 'earlier uploads are still there');
});
