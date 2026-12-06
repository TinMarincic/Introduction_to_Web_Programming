// Private lessons, ski school, cancellations, reviews, contact form.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, SEED, localDate } from './lib/harness.mjs';

let app;
let user1;
let user2;
let admin;
const D = localDate(3);
const D2 = localDate(4);

before(async () => {
  app = await startApp('booking');
  user1 = await app.login(SEED.user1);
  user2 = await app.login(SEED.user2);
  admin = await app.login(SEED.admin);
});
after(async () => { await app.stop(); });

const lesson = (extra = {}) => ({ instructor_id: SEED.ana.id, service_id: 1, date: D, start_time: '10:00', num_of_hours: 2, ...extra });

test('booking requires login and the user/admin role', async () => {
  assert.equal((await app.request('POST', '/bookings', { body: lesson() })).status, 401);
  const instr = await app.login(SEED.ana);
  assert.equal((await app.request('POST', '/bookings', { token: instr, body: lesson() })).status, 403);
});

test('a private booking is created for the caller only; client-supplied ids/status are ignored', async () => {
  const r = await app.request('POST', '/bookings', {
    token: user1,
    body: lesson({ user_id: SEED.user2.id, status: 'pending', session_type: 'Ski_school', participant_first_name: 'Hacker', id: 1 }),
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const [row] = await app.query('SELECT * FROM bookings WHERE id = ?', [r.json.booking_id]);
  assert.equal(row.user_id, SEED.user1.id);
  assert.equal(row.status, 'confirmed');
  assert.equal(row.session_type, 'Private_instruction');
  assert.equal(row.participant_first_name, null, 'participant fields only from admins');
  assert.equal(row.start_time, '10:00:00');
});

test('the instructor is emailed about THIS booking (regression: used booking #1)', async () => {
  const mail = (await app.waitForMails((m) => m.to === SEED.ana.username)).at(-1);
  assert.ok(mail, 'instructor email sent');
  assert.match(mail.subject, /Korisnik Jedan/);
  assert.match(mail.text, /Početak: 10:00/);
  assert.match(mail.text, /Broj sati: 2/);
  const [d, m, y] = [D.slice(8, 10), D.slice(5, 7), D.slice(0, 4)];
  assert.match(mail.text, new RegExp(`${d}\\.${m}\\.${y}\\.`));
});

test('the client gets a confirmation with date, time range, instructor, service and price', async () => {
  const [mail] = await app.waitForMails((m) => m.to === SEED.user1.username && /potvrđena/.test(m.subject));
  assert.ok(mail, 'confirmation sent');
  const [d, m, y] = [D.slice(8, 10), D.slice(5, 7), D.slice(0, 4)];
  for (const re of [new RegExp(`Datum: ${d}\\.${m}\\.${y}\\.`), /Vrijeme: 10:00–12:00/, /Instruktor: Ana Primjer/, /Usluga: 1 na 1/,
    /Cijena: 120 KM \(60 KM × 2 h\)/, /Time: 10:00–12:00/, /Price: 120 KM/]) {
    assert.match(mail.text, re);
  }
  assert.equal(mail.reply_to, 'inbox@unisport.test');
});

test('overlapping bookings for the same instructor are refused', async () => {
  for (const [start, hours] of [['10:00', 1], ['09:00', 2], ['11:00', 1], ['09:00', 4]]) {
    const r = await app.request('POST', '/bookings', { token: user2, body: lesson({ start_time: start, num_of_hours: hours }) });
    assert.equal(r.status, 409, `${start}+${hours}`);
    assert.equal(r.json.code, 'slot_taken');
  }
  const ok = await app.request('POST', '/bookings', { token: user2, body: lesson({ start_time: '12:00', num_of_hours: 1 }) });
  assert.equal(ok.status, 201);
  const busy = await app.request('GET', `/instructors/${SEED.ana.id}/busy?date=${D}`);
  assert.deepEqual(busy.json, [{ start_time: '10:00', num_of_hours: 2 }, { start_time: '12:00', num_of_hours: 1 }]);
});

test('concurrent requests for the same slot: exactly one succeeds', async () => {
  const tokens = [user1, user2, admin, await app.login(SEED.user3)];
  const results = await Promise.all(tokens.map((token) => app.request('POST', '/bookings', {
    token, body: lesson({ instructor_id: SEED.marko.id, date: D2, start_time: '09:00', num_of_hours: 3 }),
  })));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409, 409, 409], JSON.stringify(results.map((r) => r.json)));
  const rows = await app.query('SELECT COUNT(*) n FROM bookings WHERE instructor_id = ? AND date = ?', [SEED.marko.id, D2]);
  assert.equal(rows[0].n, 1);
});

test('booking validation: hours, times, dates, service, instructor', async () => {
  const bad = [
    [lesson({ start_time: '08:00' }), 400],
    [lesson({ start_time: '16:00' }), 400],
    [lesson({ start_time: '10:30' }), 400],
    [lesson({ start_time: '15:00', num_of_hours: 2 }), 400],
    [lesson({ num_of_hours: 0 }), 400],
    [lesson({ num_of_hours: 7 }), 400],
    [lesson({ num_of_hours: '2; DROP TABLE bookings' }), 400],
    [lesson({ date: localDate(-1) }), 400],
    [lesson({ date: '2026-02-30' }), 400],
    [lesson({ date: localDate(400) }), 400],
    [lesson({ service_id: 4 }), 400],
    [lesson({ service_id: 999 }), 400],
    [lesson({ instructor_id: SEED.user1.id }), 400],
    [lesson({ instructor_id: 99999 }), 400],
    [lesson({ instructor_id: SEED.lejla.id, date: localDate(20) }), 409],
  ];
  for (const [body, status] of bad) {
    const r = await app.request('POST', '/bookings', { token: user1, body });
    assert.equal(r.status, status, JSON.stringify(body) + ' -> ' + JSON.stringify(r.json));
  }
});

test('admins can book on behalf of a phone client with participant details', async () => {
  await app.settleMails();
  const before = app.mails().length;
  const r = await app.request('POST', '/bookings', {
    token: admin,
    body: lesson({ instructor_id: SEED.lejla.id, start_time: '14:00', num_of_hours: 1, participant_first_name: 'Telefonski', participant_last_name: 'Gost', participant_phone: '+387 63 111 222' }),
  });
  assert.equal(r.status, 201);
  const [row] = await app.query('SELECT participant_first_name, participant_phone, user_id FROM bookings WHERE id = ?', [r.json.booking_id]);
  assert.equal(row.participant_first_name, 'Telefonski');
  assert.equal(row.user_id, 1);
  const sent = await app.mailsSince(before, 1);
  assert.deepEqual(sent.map((x) => x.to), [SEED.lejla.username], 'instructor only: no confirmation for the admin\'s own phone booking');
  assert.match(sent[0].subject, /Telefonski Gost/);

  // The admin's own list shows who the lesson is for (QA B24).
  const listed = (await app.request('GET', '/me/bookings', { token: admin })).json.find((b) => b.id === r.json.booking_id);
  assert.equal(listed.participant_first_name, 'Telefonski');
  assert.equal(listed.participant_last_name, 'Gost');
  assert.equal(listed.participant_phone, row.participant_phone);
  assert.equal(listed.week_start_date, null);
  assert.equal(listed.week_end_date, null);
});

test('GET /me/bookings shows only the caller\'s bookings', async () => {
  const mine = await app.request('GET', '/me/bookings', { token: user1 });
  assert.equal(mine.status, 200);
  assert.ok(mine.json.length >= 1);
  const ids = mine.json.map((b) => b.id);
  const owners = await app.query(`SELECT DISTINCT user_id FROM bookings WHERE id IN (${ids.join(',')})`);
  assert.deepEqual(owners.map((o) => o.user_id), [SEED.user1.id]);
  assert.equal(mine.json[0].instructor_name, 'Ana');
  for (const key of ['participant_first_name', 'participant_last_name', 'participant_phone', 'week_start_date', 'week_end_date']) {
    assert.ok(key in mine.json[0], key);
  }
  assert.equal(mine.headers.get('cache-control'), 'no-store');
});

test('users cannot cancel other users\' bookings (IDOR)', async () => {
  const other = (await app.query('SELECT id FROM bookings WHERE user_id = ? LIMIT 1', [SEED.user2.id]))[0].id;
  const r = await app.request('DELETE', `/bookings/${other}`, { token: user1 });
  assert.equal(r.status, 404);
  assert.equal((await app.query('SELECT COUNT(*) n FROM bookings WHERE id = ?', [other]))[0].n, 1);
  assert.equal((await app.request('DELETE', '/bookings/1%20OR%201=1', { token: user1 })).status, 404);
});

test('user cancellation emails the instructor and the admin; admin cancellation emails the user', async () => {
  const own = (await app.query('SELECT id FROM bookings WHERE user_id = ? AND date = ? LIMIT 1', [SEED.user1.id, D]))[0].id;
  await app.settleMails(); // let earlier emails land first
  const before = app.mails().length;
  const r = await app.request('DELETE', `/bookings/${own}`, { token: user1 });
  assert.equal(r.status, 200);
  const sent = await app.mailsSince(before, 2);
  assert.ok(sent.some((m) => m.to === SEED.ana.username && /otkazao/.test(m.text)));
  assert.ok(sent.some((m) => m.to === 'admin-inbox@unisport.test'));

  // Admin cancels a user's lesson: the user AND the instructor are told.
  const [otherRow] = await app.query(
    "SELECT b.id, u.username instructor FROM bookings b JOIN users u ON u.id = b.instructor_id WHERE b.user_id = ? AND b.session_type = 'Private_instruction' LIMIT 1",
    [SEED.user2.id]);
  const before2 = app.mails().length;
  assert.equal((await app.request('DELETE', `/bookings/${otherRow.id}`, { token: admin })).status, 200);
  const sent2 = await app.mailsSince(before2, 2);
  assert.ok(sent2.some((m) => m.to === SEED.user2.username && /otkazana/.test(m.text)));
  assert.ok(sent2.some((m) => m.to === otherRow.instructor), 'instructor emailed when the admin cancels');
  assert.ok(!sent2.some((m) => m.to === 'admin-inbox@unisport.test'), 'no alert to the admin about their own action');
});

test('users cannot cancel bookings in the past', async () => {
  const [{ id }] = await app.query(
    "SELECT id FROM bookings WHERE id = (SELECT MAX(id) FROM bookings)");
  await app.query('INSERT INTO bookings (user_id, instructor_id, service_id, session_type, date, start_time, num_of_hours, status) VALUES (?, ?, 1, "Private_instruction", ?, "10:00:00", 1, "confirmed")',
    [SEED.user1.id, SEED.ana.id, localDate(-5)]);
  const past = (await app.query('SELECT id FROM bookings WHERE date = ? AND user_id = ?', [localDate(-5), SEED.user1.id]))[0].id;
  assert.ok(past > id);
  assert.equal((await app.request('DELETE', `/bookings/${past}`, { token: user1 })).status, 409);
});

test('ski school: booking, validation, capacity and inactive weeks', async () => {
  const weeks = (await app.request('GET', '/ski-school/weeks')).json;
  const week = weeks[0];
  const child = (extra = {}) => ({ week_id: week.id, first_name: 'Mali', last_name: 'Skijaš', phone_number: '+387 61 222 333', date_of_birth: '2016-03-04', ski_level: 'početnik', address: 'Sarajevo', is_vegetarian: 1, allergies: 'kikiriki', ...extra });

  await app.settleMails();
  const mailsBefore = app.mails().length;
  const ok = await app.request('POST', '/bookings/ski-school', { token: user1, body: child({ user_id: SEED.user2.id, service_id: 1, status: 'pending' }) });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  // Confirmation to the parent, notice to the school inbox.
  const signupMails = await app.mailsSince(mailsBefore, 2);
  const parent = signupMails.find((x) => x.to === SEED.user1.username);
  const inbox = signupMails.find((x) => x.to === 'admin-inbox@unisport.test');
  assert.ok(parent && inbox, JSON.stringify(signupMails.map((x) => x.to)));
  for (const re of [/Polaznik: Mali Skijaš/, new RegExp(`Sedmica: ${week.label}`), /04\.01\.2027\. – 08\.01\.2027\./, /Nivo: početnik/, /Cijena: 560 KM/, /Level: beginner/]) {
    assert.match(parent.text, re);
  }
  for (const re of [/Polaznik: Mali Skijaš/, /Datum rođenja: 04\.03\.2016\./, /Alergije \/ napomene: kikiriki/, /Vegetarijanac: da/,
    /Prijavio\/la: Korisnik Jedan \(korisnik1@unisport\.test\)/, /Telefon: \+387 61 222 333/]) {
    assert.match(inbox.text, re);
  }
  assert.match(inbox.subject, /Nova prijava za ski školu – Mali Skijaš/);
  const [row] = await app.query('SELECT user_id, service_id, status, ski_school_week_id, is_vegetarian FROM bookings WHERE id = ?', [ok.json.booking_id]);
  assert.deepEqual(row, { user_id: SEED.user1.id, service_id: 4, status: 'confirmed', ski_school_week_id: week.id, is_vegetarian: 1 });

  for (const body of [child({ ski_level: 'expert' }), child({ date_of_birth: localDate(1) }), child({ date_of_birth: '1900-01-01' }), child({ phone_number: '12' }), child({ week_id: 9999 }), child({ first_name: '' })]) {
    assert.equal((await app.request('POST', '/bookings/ski-school', { token: user1, body })).status, 400, JSON.stringify(body));
  }

  // The service (price) follows the chosen level.
  const adv = await app.request('POST', '/bookings/ski-school', { token: user1, body: child({ ski_level: 'napredni', first_name: 'Napredni' }) });
  assert.equal(adv.status, 201);
  assert.equal((await app.query('SELECT service_id FROM bookings WHERE id = ?', [adv.json.booking_id]))[0].service_id, 5);
  // Fallback: no service for the level -> the single ski_school service without a level.
  await app.query('UPDATE services SET ski_level = NULL WHERE id IN (4, 5)');
  const ambiguous = await app.request('POST', '/bookings/ski-school', { token: user1, body: child({ ski_level: 'napredni', first_name: 'Opšti' }) });
  assert.equal(ambiguous.status, 409, 'two ski_school services without a level: ambiguous');
  assert.equal(ambiguous.json.code, 'ski_school_unavailable');
  await app.query("UPDATE services SET category = 'other' WHERE id = 5");
  const generic = await app.request('POST', '/bookings/ski-school', { token: user1, body: child({ ski_level: 'napredni', first_name: 'Opšti' }) });
  assert.equal(generic.status, 201);
  assert.equal((await app.query('SELECT service_id FROM bookings WHERE id = ?', [generic.json.booking_id]))[0].service_id, 4);
  await app.query("UPDATE services SET category = 'ski_school', ski_level = 'napredni' WHERE id = 5");
  await app.query("UPDATE services SET ski_level = 'početnik' WHERE id = 4");
  await app.query('DELETE FROM bookings WHERE id IN (?, ?)', [adv.json.booking_id, generic.json.booking_id]);

  const after1 = (await app.request('GET', '/ski-school/weeks')).json.find((w) => w.id === week.id);
  assert.equal(after1.spots_left, 99);

  await app.query('UPDATE ski_school_weeks SET capacity = 2 WHERE id = ?', [week.id]);
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user2, body: child() })).status, 201);
  const full = await app.request('POST', '/bookings/ski-school', { token: user2, body: child({ first_name: 'Treći' }) });
  assert.equal(full.status, 409);
  assert.equal(full.json.code, 'week_full');

  await app.query('UPDATE ski_school_weeks SET is_active = 0 WHERE id = ?', [weeks[1].id]);
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user2, body: child({ week_id: weeks[1].id }) })).status, 400);
  const old = (await app.query("SELECT id FROM ski_school_weeks WHERE code = 'sedmica_1'"))[0].id;
  assert.equal((await app.request('POST', '/bookings/ski-school', { token: user2, body: child({ week_id: old }) })).status, 400);

  const mine = (await app.request('GET', '/me/bookings', { token: user1 })).json.find((b) => b.id === ok.json.booking_id);
  assert.equal(mine.week_label, week.label);
  assert.equal(mine.week_start_date, week.start_date, 'week dates for the booking card (UX15)');
  assert.equal(mine.week_end_date, week.end_date);
  assert.equal(mine.participant_first_name, null);
  assert.equal(mine.allergies, 'kikiriki');
});

test('reviews: only users with a booking, stored verbatim (XSS is escaped by the frontend)', async () => {
  const user3 = await app.login(SEED.user3);
  await app.query('DELETE FROM bookings WHERE user_id = ?', [SEED.user3.id]);
  assert.deepEqual((await app.request('GET', '/me/can-review', { token: user3 })).json, { can_review: false });
  assert.equal((await app.request('POST', '/reviews', { token: user3, body: { grade: 5, note: 'x' } })).status, 403);

  assert.deepEqual((await app.request('GET', '/me/can-review', { token: user1 })).json, { can_review: true });
  const xss = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  const r = await app.request('POST', '/reviews', { token: user1, body: { grade: 5, note: xss, user_id: SEED.user2.id, booking_id: 1 } });
  assert.equal(r.status, 201);
  const [row] = await app.query('SELECT user_id, booking_id, note FROM reviews WHERE id = ?', [r.json.id]);
  assert.equal(row.user_id, SEED.user1.id);
  assert.equal(row.booking_id, null);
  const list = (await app.request('GET', '/reviews')).json;
  assert.equal(list.find((x) => x.id === r.json.id).note, xss);

  for (const body of [{ grade: 0 }, { grade: 6 }, { grade: '5"' }, { grade: 5, note: 'x'.repeat(501) }]) {
    assert.equal((await app.request('POST', '/reviews', { token: user1, body })).status, 400, JSON.stringify(body));
  }
  const instr = await app.login(SEED.ana);
  assert.equal((await app.request('POST', '/reviews', { token: instr, body: { grade: 5 } })).status, 403);
  assert.ok([404, 405].includes((await app.request('PUT', `/reviews/${r.json.id}`, { token: user1, body: { grade: 1 } })).status), 'editing reviews is not possible');
  assert.equal((await app.request('DELETE', `/reviews/${r.json.id}`, { token: user1 })).status, 403);
  assert.equal((await app.request('DELETE', `/reviews/${r.json.id}`, { token: admin })).status, 200);
});

test('contact form: logged in only, sends to the admin with reply-to, rate limited', async () => {
  assert.equal((await app.request('POST', '/contact', { body: { subject: 'a', message: 'b' } })).status, 401);
  assert.equal((await app.request('POST', '/contact', { token: user2, body: { subject: 'a\r\nBcc: x@evil.test', message: 'b' } })).status, 400);
  const r = await app.request('POST', '/contact', { token: user2, body: { subject: 'Pitanje', message: 'Zdravo <b>admin</b>' } });
  assert.equal(r.status, 200);
  // The contact form is sent before answering (the user must know if it failed).
  const mail = app.mails().filter((m) => m.reply_to === SEED.user2.username).at(-1);
  assert.equal(mail.to, 'admin-inbox@unisport.test');
  assert.equal(mail.reply_to, SEED.user2.username);
  assert.match(mail.html, /&lt;b&gt;admin&lt;\/b&gt;/);
  let last;
  for (let i = 0; i < 5; i++) {
    last = await app.request('POST', '/contact', { token: user2, body: { subject: 'Pitanje', message: 'x' } });
  }
  assert.equal(last.status, 429);
});
