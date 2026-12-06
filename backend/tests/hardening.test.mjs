// Fixes from the backend security review (reviews/backend-security.md),
// end to end. Unit-level checks are in tests/php/HardeningTest.php.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { startApp, SEED, localDate } from './lib/harness.mjs';

const PHP = process.env.TEST_PHP ?? 'php';
// The log mail driver sleeps this long per email (MAIL_LOG_DELAY_MS, refused
// in production), standing in for a slow mail provider.
// The mail takes this long; a response must come back well before it (bcrypt alone is ~0.7 s on a slow CI runner).
const MAIL_DELAY_MS = 1600;
const RESPONSE_LIMIT_MS = MAIL_DELAY_MS * 0.75;

let app;
let admin;
let user1;
let user2;

before(async () => {
  app = await startApp('hardening', { MAIL_LOG_DELAY_MS: String(MAIL_DELAY_MS) });
  admin = await app.login(SEED.admin);
  user1 = await app.login(SEED.user1);
  user2 = await app.login(SEED.user2);
});
after(async () => { await app.stop(); });

async function timed(fn) {
  const start = performance.now();
  const result = await fn();
  return [result, performance.now() - start];
}

const lesson = (extra = {}) => ({ instructor_id: SEED.ana.id, service_id: 1, start_time: '09:00', num_of_hours: 1, ...extra });
const child = (weekId, extra = {}) => ({
  week_id: weekId, first_name: 'Mali', last_name: 'Skijaš', phone_number: '+387 61 222 333', date_of_birth: '2016-03-04',
  ski_level: 'početnik', is_vegetarian: 0, ...extra,
});

async function newWeek(label, capacity, start = '2027-02-08', end = '2027-02-12') {
  const r = await app.request('POST', '/admin/ski-school/weeks', { token: admin, body: { label, start_date: start, end_date: end, capacity } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.id;
}

test('F4: emails go out after the response, so a slow mail provider reveals nothing and delays nothing', async () => {
  await app.settleMails(MAIL_DELAY_MS + 400);
  const before = app.mails().length;
  const [known, tKnown] = await timed(() => app.request('POST', '/auth/forgot-password', { body: { email: SEED.user2.username } }));
  const [unknown, tUnknown] = await timed(() => app.request('POST', '/auth/forgot-password', { body: { email: 'nobody-f4@example.test' } }));
  assert.equal(known.status, 200);
  assert.equal(unknown.status, 200);
  assert.deepEqual(known.json, unknown.json);
  assert.ok(tKnown < RESPONSE_LIMIT_MS, `existing account answered in ${tKnown.toFixed(0)} ms (mail takes ${MAIL_DELAY_MS})`);
  assert.ok(Math.abs(tKnown - tUnknown) < RESPONSE_LIMIT_MS, `known ${tKnown.toFixed(0)} ms vs unknown ${tUnknown.toFixed(0)} ms`);
  // ...and the email is still delivered.
  const sent = await app.mailsSince(before, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, SEED.user2.username);
  assert.match(sent[0].text, /#reset_password\/token=/);

  // Registration: a new address and an existing one answer equally fast.
  const [fresh, tFresh] = await timed(() => app.request('POST', '/auth/register', {
    body: { name: 'Nova', surname: 'Osoba', username: 'f4-new@example.test', password: 'Sigurna#Lozinka1', phone: '+387 62 400 400' } }));
  const [taken, tTaken] = await timed(() => app.request('POST', '/auth/register', {
    body: { name: 'Nova', surname: 'Osoba', username: SEED.user1.username, password: 'Sigurna#Lozinka1', phone: '+387 62 400 401' } }));
  assert.equal(fresh.status, 201);
  assert.equal(taken.status, 201);
  assert.deepEqual(fresh.json, taken.json);
  assert.ok(tFresh < RESPONSE_LIMIT_MS && tTaken < RESPONSE_LIMIT_MS, `register ${tFresh.toFixed(0)} / ${tTaken.toFixed(0)} ms`);

  // A booking is not held up by the instructor's notification either.
  const [booked, tBooked] = await timed(() => app.request('POST', '/bookings', { token: user1, body: lesson({ date: localDate(2), start_time: '15:00' }) }));
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  assert.ok(tBooked < RESPONSE_LIMIT_MS, `booking answered in ${tBooked.toFixed(0)} ms`);
  assert.match(booked.headers.get('connection') ?? '', /\bclose\b/i, 'deferred work closes the connection after the body');
  await app.waitForMails((m) => m.to === SEED.ana.username, 1, 5000);
  await app.request('DELETE', `/bookings/${booked.json.booking_id}`, { token: user1 });
});

test('F3: login upgrades password hashes made with an older/lower cost', async () => {
  const low = spawnSync(PHP, ['-r', 'echo password_hash($argv[1], PASSWORD_BCRYPT, ["cost" => 4]);', SEED.user3.password], { encoding: 'utf8' }).stdout;
  assert.match(low, /^\$2y\$04\$/);
  const cost = spawnSync(PHP, ['-r', 'echo password_get_info(password_hash("x", PASSWORD_DEFAULT))["options"]["cost"];'], { encoding: 'utf8' }).stdout;
  await app.query('UPDATE users SET password = ? WHERE id = ?', [low, SEED.user3.id]);
  await app.login(SEED.user3);
  const [row] = await app.query('SELECT password FROM users WHERE id = ?', [SEED.user3.id]);
  assert.notEqual(row.password, low);
  assert.match(row.password, new RegExp(`^\\$2y\\$${String(cost).padStart(2, '0')}\\$`), 'rehashed with PASSWORD_DEFAULT');
  await app.login(SEED.user3); // still the same password
  const wrong = await app.request('POST', '/auth/login', { body: { username: SEED.user3.username, password: 'Wrong#12345' } });
  assert.equal(wrong.status, 401);
});

test('F6: login accepts the canonical email only; look-alike variants are refused before any lookup', async () => {
  for (const username of ['korisnik1@unisport.tést', 'ｋorisnik1@unisport.test', 'korisnik1@unısport.test', 'korisnik1@@unisport.test']) {
    const r = await app.request('POST', '/auth/login', { body: { username, password: SEED.user1.password } });
    assert.equal(r.status, 400, username);
    assert.equal(r.json.code, 'validation');
  }
  assert.equal((await app.request('POST', '/auth/login', { body: { username: 'KORISNIK1@Unisport.TEST', password: SEED.user1.password } })).status, 200, 'case is normalised');

  // Case variants share one lockout bucket (failed logins per email and client IP).
  const ip = '198.51.100.66';
  let last;
  for (let i = 0; i < 10; i++) {
    const username = i % 2 ? SEED.marko.username.toUpperCase() : SEED.marko.username;
    last = await app.request('POST', '/auth/login', { ip: i < 5 ? ip : `::ffff:${ip}`, body: { username, password: 'Wrong#12345' } });
    assert.equal(last.status, 401);
  }
  last = await app.request('POST', '/auth/login', { ip, body: { username: 'Marko.Instruktor@unisport.test', password: SEED.marko.password } });
  assert.equal(last.status, 429);
});

test('F8: IPv6 clients are limited per /64 network', async () => {
  const statuses = [];
  for (let i = 1; i <= 11; i++) {
    const r = await app.request('POST', '/auth/login', { ip: `2001:db8:77:12::${i.toString(16)}`, body: { username: `v6-${i}@example.test`, password: 'Wrong#12345' } });
    statuses.push(r.status);
  }
  assert.deepEqual(statuses, [...Array(10).fill(401), 429], 'eleven addresses from one /64 share a bucket');
  const other = await app.request('POST', '/auth/login', { ip: '2001:db8:77:13::1', body: { username: 'v6-x@example.test', password: 'Wrong#12345' } });
  assert.equal(other.status, 401, 'the next /64 is a different client');
});

test('F18: tokens without exp/iat, or living longer than the TTL, are refused', async () => {
  const secret = app.env.JWT_SECRET;
  const [{ token_version: tv }] = await app.query('SELECT token_version FROM users WHERE id = ?', [SEED.user1.id]);
  const sign = (payload) => {
    const h = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'HS256' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
  };
  const now = Math.floor(Date.now() / 1000);
  const base = { sub: SEED.user1.id, role: 'user', tv };
  assert.equal((await app.request('GET', '/me', { token: sign({ ...base, iat: now, exp: now + 600 }) })).status, 200, 'control: well-formed token');
  assert.equal((await app.request('GET', '/me', { token: sign(base) })).status, 401, 'no exp/iat');
  assert.equal((await app.request('GET', '/me', { token: sign({ ...base, iat: now }) })).status, 401, 'no exp');
  assert.equal((await app.request('GET', '/me', { token: sign({ ...base, exp: now + 600 }) })).status, 401, 'no iat');
  assert.equal((await app.request('GET', '/me', { token: sign({ ...base, iat: now, exp: now + 365 * 86400 }) })).status, 401, 'longer than the TTL');
});

test('F2: admin request diagnostics show only the address headers', async () => {
  assert.equal((await app.request('GET', '/admin/diagnostics/request')).status, 401);
  assert.equal((await app.request('GET', '/admin/diagnostics/request', { token: user1 })).status, 403);
  const r = await app.request('GET', '/admin/diagnostics/request', {
    token: admin, ip: '198.51.100.1, 203.0.113.9',
    headers: { 'X-Real-IP': '192.0.2.5', 'CF-Connecting-IP': '192.0.2.6', 'True-Client-IP': '192.0.2.7', Forwarded: 'for=192.0.2.8', Cookie: 'session=secret' },
  });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(r.json).sort(), ['cf_connecting_ip', 'client_ip', 'forwarded', 'remote_addr', 'true_client_ip', 'x_forwarded_for', 'x_real_ip']);
  assert.equal(r.json.remote_addr, '127.0.0.1');
  assert.equal(r.json.x_forwarded_for, '198.51.100.1, 203.0.113.9');
  assert.equal(r.json.x_real_ip, '192.0.2.5');
  assert.equal(r.json.cf_connecting_ip, '192.0.2.6');
  assert.equal(r.json.true_client_ip, '192.0.2.7');
  assert.equal(r.json.forwarded, 'for=192.0.2.8');
  assert.equal(r.json.client_ip, '203.0.113.9', 'TRUSTED_PROXY_HOPS=1 in the tests');
  assert.ok(!r.text.includes('secret') && !r.text.includes('Bearer'), 'no other headers');
});

test('F7: at most 6 active future private lessons per user; past and cancelled ones do not count; admins exempt', async () => {
  const u = await app.login(SEED.user2);
  await app.query('DELETE FROM bookings WHERE user_id = ?', [SEED.user2.id]);
  await app.query("INSERT INTO bookings (user_id, instructor_id, service_id, session_type, date, start_time, num_of_hours, status) VALUES (?, ?, 1, 'Private_instruction', ?, '10:00:00', 1, 'confirmed')",
    [SEED.user2.id, SEED.ana.id, localDate(-3)]);
  const ids = [];
  for (let i = 0; i < 6; i++) {
    const r = await app.request('POST', '/bookings', { token: u, body: lesson({ instructor_id: SEED.marko.id, date: localDate(2 + i), start_time: '11:00' }) });
    assert.equal(r.status, 201, `booking ${i + 1}: ${JSON.stringify(r.json)}`);
    ids.push(r.json.booking_id);
  }
  const seventh = await app.request('POST', '/bookings', { token: u, body: lesson({ instructor_id: SEED.marko.id, date: localDate(9), start_time: '11:00' }) });
  assert.equal(seventh.status, 409);
  assert.equal(seventh.json.code, 'too_many_bookings');

  assert.equal((await app.request('DELETE', `/bookings/${ids[0]}`, { token: u })).status, 200);
  const again = await app.request('POST', '/bookings', { token: u, body: lesson({ instructor_id: SEED.marko.id, date: localDate(9), start_time: '11:00' }) });
  assert.equal(again.status, 201, 'a freed slot can be used');

  for (let i = 0; i < 7; i++) {
    const r = await app.request('POST', '/bookings', { token: admin, body: lesson({ instructor_id: SEED.lejla.id, date: localDate(2 + i), start_time: '13:00' }) });
    assert.equal(r.status, 201, `admin booking ${i + 1}`);
  }
});

test('F7: at most 6 ski-school sign-ups per user and week; admins exempt', async () => {
  const week = await newWeek('F7 tjedan', 50);
  const other = await newWeek('F7 drugi', 50, '2027-02-15', '2027-02-19');
  for (let i = 0; i < 6; i++) {
    assert.equal((await app.request('POST', '/bookings/ski-school', { token: user1, body: child(week, { first_name: `Dijete${i}` }) })).status, 201);
  }
  const seventh = await app.request('POST', '/bookings/ski-school', { token: user1, body: child(week) });
  assert.equal(seventh.status, 409);
  assert.equal(seventh.json.code, 'too_many_signups');
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user1, body: child(other) })).status, 201, 'another week is separate');
  for (let i = 0; i < 7; i++) {
    assert.equal((await app.request('POST', '/bookings/ski-school', { token: admin, body: child(week, { first_name: `Admin${i}` }) })).status, 201, 'admin is exempt');
  }
});

test('F1: parallel ski-school sign-ups never exceed the capacity', async () => {
  const week = await newWeek('F1 paralelno', 3, '2027-02-22', '2027-02-26');
  const user3 = await app.login(SEED.user3);
  const tokens = [user1, user2, user3, admin, user1, user2, user3, admin];
  const results = await Promise.all(tokens.map((token, i) => app.request('POST', '/bookings/ski-school', { token, body: child(week, { first_name: `P${i}` }) })));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 201, 201, 409, 409, 409, 409, 409], JSON.stringify(results.map((r) => r.json)));
  assert.ok(results.filter((r) => r.status === 409).every((r) => r.json.code === 'week_full'));
  const [{ n }] = await app.query("SELECT COUNT(*) n FROM bookings WHERE ski_school_week_id = ? AND status <> 'cancelled'", [week]);
  assert.equal(n, 3);
});

test('F16: an instructor switching a day off and a booking for that day never both succeed', async () => {
  const lejla = await app.login(SEED.lejla);
  for (let i = 0; i < 6; i++) {
    const date = localDate(40 + i);
    const created = await app.request('POST', '/availability', { token: lejla, body: { date, status: 'active' } });
    assert.equal(created.status, 201);
    const [booking, off] = await Promise.all([
      app.request('POST', '/bookings', { token: admin, body: lesson({ instructor_id: SEED.lejla.id, date, start_time: '10:00' }) }),
      app.request('PUT', `/availability/${created.json.id}`, { token: lejla, body: { status: 'not_active' } }),
    ]);
    const ok = [booking.status === 201, off.status === 200];
    assert.equal(ok.filter(Boolean).length, 1, `round ${i}: booking ${booking.status} ${JSON.stringify(booking.json)}, day off ${off.status} ${JSON.stringify(off.json)}`);
    const [{ n }] = await app.query("SELECT COUNT(*) n FROM bookings b JOIN availabilitycalendar a ON a.instructor_id = b.instructor_id AND a.date = b.date WHERE b.instructor_id = ? AND b.date = ? AND a.status = 'not_active'", [SEED.lejla.id, date]);
    assert.equal(n, 0, 'no booking on a day off');
  }
});

test('F9: cancelling the admin\'s own phone booking emails the instructor only', async () => {
  await app.settleMails(MAIL_DELAY_MS + 400);
  const before0 = app.mails().length;
  const b = await app.request('POST', '/bookings', { token: admin, body: lesson({ instructor_id: SEED.lejla.id, date: localDate(12), start_time: '14:00', participant_first_name: 'Telefon', participant_last_name: 'Gost' }) });
  assert.equal(b.status, 201);
  await app.mailsSince(before0, 1); // the booking notice to the instructor
  const before = app.mails().length;
  assert.equal((await app.request('DELETE', `/bookings/${b.json.booking_id}`, { token: admin })).status, 200);
  await app.mailsSince(before, 1);
  await app.settleMails(MAIL_DELAY_MS + 400); // would catch a second, unwanted email
  assert.deepEqual(app.mails().slice(before).map((m) => m.to), [SEED.lejla.username]);
});

test('F10: only a lesson that already happened (not cancelled) allows a review', async () => {
  const user3 = await app.login(SEED.user3);
  await app.query('DELETE FROM bookings WHERE user_id = ?', [SEED.user3.id]);
  const canReview = async () => (await app.request('GET', '/me/can-review', { token: user3 })).json.can_review;

  const future = await app.request('POST', '/bookings', { token: user3, body: lesson({ instructor_id: SEED.ana.id, date: localDate(11), start_time: '12:00' }) });
  assert.equal(future.status, 201);
  assert.equal(await canReview(), false, 'a future booking is not enough');
  assert.equal((await app.request('POST', '/reviews', { token: user3, body: { grade: 5, note: 'x' } })).status, 403);

  const insert = (date, status) => app.query(
    "INSERT INTO bookings (user_id, instructor_id, service_id, session_type, date, start_time, num_of_hours, status) VALUES (?, ?, 1, 'Private_instruction', ?, '10:00:00', 1, ?)",
    [SEED.user3.id, SEED.ana.id, date, status]);
  await insert(localDate(-2), 'cancelled');
  assert.equal(await canReview(), false, 'a cancelled past booking is not enough');

  const pastWeek = await app.query("INSERT INTO ski_school_weeks (code, label, start_date, end_date, capacity, is_active) VALUES ('f10', 'F10', ?, ?, 10, 0)", [localDate(-1), localDate(3)]);
  await app.query("INSERT INTO bookings (user_id, service_id, session_type, status, ski_school_week_id, first_name, last_name) VALUES (?, 4, 'Ski_school', 'confirmed', ?, 'A', 'B')", [SEED.user3.id, pastWeek.insertId]);
  assert.equal(await canReview(), true, 'a ski-school week that has started counts');
  await app.query("DELETE FROM bookings WHERE user_id = ? AND session_type = 'Ski_school'", [SEED.user3.id]);
  assert.equal(await canReview(), false);

  await insert(localDate(-1), 'confirmed');
  assert.equal(await canReview(), true);
  assert.equal((await app.request('POST', '/reviews', { token: user3, body: { grade: 4, note: 'Odlično' } })).status, 201);
});

test('F11: range cancellation cannot touch past dates or span more than a year', async () => {
  await app.query("INSERT INTO bookings (user_id, instructor_id, service_id, session_type, date, start_time, num_of_hours, status) VALUES (?, ?, 1, 'Private_instruction', ?, '10:00:00', 1, 'confirmed')",
    [SEED.user1.id, SEED.marko.id, localDate(-4)]);
  const past = await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: localDate(-5), end_date: localDate(1) } });
  assert.equal(past.status, 400);
  assert.equal(past.json.code, 'date_in_past');
  const [{ n }] = await app.query('SELECT COUNT(*) n FROM bookings WHERE date = ?', [localDate(-4)]);
  assert.equal(n, 1, 'history untouched');
  const long = await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: localDate(1), end_date: localDate(370) } });
  assert.equal(long.status, 400);
  const reversed = await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: localDate(3), end_date: localDate(2) } });
  assert.equal(reversed.status, 400);
});

test('F15: private lessons can only use private-lesson services', async () => {
  const other = await app.query("INSERT INTO services (name, description, price, category) VALUES ('Najam opreme', 'x', 10, 'other')");
  for (const serviceId of [4, other.insertId, 99999]) {
    const r = await app.request('POST', '/bookings', { token: user1, body: lesson({ service_id: serviceId, date: localDate(13) }) });
    assert.equal(r.status, 400, String(serviceId));
    assert.equal(r.json.code, 'invalid_service');
  }
  // valid_from/valid_to are deliberately not enforced (the admin cannot edit them).
  await app.query("UPDATE services SET valid_to = '2000-01-01' WHERE id = 2");
  const ok = await app.request('POST', '/bookings', { token: user1, body: lesson({ service_id: 2, date: localDate(13) }) });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
});

test('F17: values with a trailing newline and odd gallery keys are refused', async () => {
  const nl = await app.request('POST', '/bookings', { token: user1, body: lesson({ date: localDate(14), start_time: '10:00\n' }) });
  assert.equal(nl.status, 400);
  const week = await app.request('POST', '/admin/ski-school/weeks', { token: admin, body: { label: 'x', start_date: '2027-03-01\n', end_date: '2027-03-05' } });
  assert.equal(week.status, 400);
  assert.equal((await app.request('POST', '/auth/verify-email', { body: { token: `${'a'.repeat(64)}\n` } })).status, 400);
  for (const key of ['gallery/.', 'gallery/..', 'gallery/', 'gallery/.htaccess', 'gallery/x.php', 'gallery/a.jpg\n', 'gallery/a/b.jpg']) {
    const r = await app.request('DELETE', '/gallery', { token: admin, body: { key } });
    assert.equal(r.status, 400, JSON.stringify(key));
  }
});
