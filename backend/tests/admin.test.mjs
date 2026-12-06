// Admin panel endpoints, uploads, cron.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startApp, SEED, localDate, CRON_SECRET, PNG_1PX } from './lib/harness.mjs';

let app;
let admin;
let user1;
let ana;

before(async () => {
  app = await startApp('admin');
  admin = await app.login(SEED.admin);
  user1 = await app.login(SEED.user1);
  ana = await app.login(SEED.ana);
});
after(async () => { await app.stop(); });

const ADMIN_ENDPOINTS = [
  ['GET', '/admin/bookings/private'], ['GET', '/admin/bookings/ski-school'], ['DELETE', '/admin/bookings/range'],
  ['GET', '/admin/blocked-dates'], ['DELETE', '/admin/blocked-dates/2027-01-01'],
  ['GET', '/admin/ski-school/weeks'], ['POST', '/admin/ski-school/weeks'], ['PUT', '/admin/ski-school/weeks/1'], ['DELETE', '/admin/ski-school/weeks/1'],
  ['POST', '/api/services'], ['PUT', '/api/services/1'], ['DELETE', '/api/services/1'],
  ['GET', '/admin/instructors'], ['POST', '/instructors'], ['PUT', '/instructors/2'], ['POST', '/instructors/2/image'], ['DELETE', '/instructors/2'],
  ['POST', '/gallery'], ['DELETE', '/gallery'], ['DELETE', '/reviews/1'],
];

test('every admin endpoint refuses anonymous, user and instructor callers', async () => {
  for (const [method, path] of ADMIN_ENDPOINTS) {
    const body = method === 'GET' ? undefined : {};
    assert.equal((await app.request(method, path, { body })).status, 401, `${method} ${path} anon`);
    assert.equal((await app.request(method, path, { token: user1, body })).status, 403, `${method} ${path} user`);
    assert.equal((await app.request(method, path, { token: ana, body })).status, 403, `${method} ${path} instructor`);
  }
  assert.equal((await app.query('SELECT COUNT(*) n FROM services'))[0].n, 5, 'nothing changed');
});

test('admin booking overviews', async () => {
  const date = localDate(2);
  await app.request('POST', '/bookings', { token: user1, body: { instructor_id: SEED.ana.id, service_id: 1, date, start_time: '11:00', num_of_hours: 1 } });
  const weeks = (await app.request('GET', '/ski-school/weeks')).json;
  await app.request('POST', '/bookings/ski-school', { token: user1, body: { week_id: weeks[0].id, first_name: '<b>Mia</b>', last_name: 'K', phone_number: '+387 61 999 888', date_of_birth: '2017-01-01', ski_level: 'napredni', is_vegetarian: 0 } });

  const priv = await app.request('GET', '/admin/bookings/private', { token: admin });
  assert.equal(priv.status, 200);
  assert.deepEqual(Object.keys(priv.json), ['Ana Primjer']);
  assert.equal(priv.json['Ana Primjer'][0].client_phone, '+387 61 100 001');
  const booked = priv.json['Ana Primjer'].find((b) => b.date === date && b.start_time === '11:00');
  assert.ok(booked, 'the new booking is listed');
  assert.equal(booked.service_name, '1 na 1', 'the admin panel can show the lesson type');
  assert.ok(priv.json['Ana Primjer'].every((b) => 'service_name' in b), 'every row has the field (null without a service)');

  const ski = await app.request('GET', '/admin/bookings/ski-school', { token: admin });
  assert.equal(ski.status, 200);
  const w = ski.json.find((x) => x.week.id === weeks[0].id);
  assert.equal(w.bookings.length, 1);
  assert.equal(w.bookings[0].child_first_name, '<b>Mia</b>');
  assert.equal(w.week.spots_left, 99);
  assert.ok(ski.json.some((x) => x.week.label === '5.–9. januar 2026.' && x.week.is_active === false));
});

test('ski-school weeks CRUD with validation; weeks with bookings cannot be deleted', async () => {
  const created = await app.request('POST', '/admin/ski-school/weeks', { token: admin, body: { label: 'Feb 1–5', start_date: '2027-02-01', end_date: '2027-02-05', capacity: 30, id: 1 } });
  assert.equal(created.status, 201);
  assert.ok((await app.request('GET', '/ski-school/weeks')).json.some((w) => w.label === 'Feb 1–5' && w.capacity === 30));

  assert.equal((await app.request('POST', '/admin/ski-school/weeks', { token: admin, body: { label: 'x', start_date: '2027-02-05', end_date: '2027-02-01' } })).status, 400);
  assert.equal((await app.request('PUT', `/admin/ski-school/weeks/${created.json.id}`, { token: admin, body: { end_date: '2027-01-01' } })).status, 400);
  assert.equal((await app.request('PUT', `/admin/ski-school/weeks/${created.json.id}`, { token: admin, body: { is_active: 0 } })).status, 200);
  assert.ok(!(await app.request('GET', '/ski-school/weeks')).json.some((w) => w.label === 'Feb 1–5'));
  assert.equal((await app.request('DELETE', `/admin/ski-school/weeks/${created.json.id}`, { token: admin })).status, 200);

  const used = (await app.query('SELECT ski_school_week_id id FROM bookings WHERE ski_school_week_id IS NOT NULL LIMIT 1'))[0].id;
  const del = await app.request('DELETE', `/admin/ski-school/weeks/${used}`, { token: admin });
  assert.equal(del.status, 409);
});

test('cancel a date range: deletes bookings, emails people, blocks the days, and can be undone', async () => {
  const date = localDate(5);
  const b = await app.request('POST', '/bookings', { token: user1, body: { instructor_id: SEED.ana.id, service_id: 1, date, start_time: '09:00', num_of_hours: 1 } });
  assert.equal(b.status, 201);
  await app.waitForMails((m) => m.to === SEED.ana.username); // booking notice (+ client confirmation)
  await app.settleMails();
  const before = app.mails().length;
  const r = await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: date, end_date: localDate(6) } });
  assert.equal(r.status, 200);
  assert.equal(r.json.cancelled, 1);
  const sent = await app.mailsSince(before, 2);
  const toUser = sent.find((m) => m.to === SEED.user1.username);
  const toInstructor = sent.find((m) => m.to === SEED.ana.username);
  assert.ok(toUser && toInstructor);
  // The school closed the day: neither email says the client cancelled.
  assert.match(toUser.text, /škola skijanja ne radi na dan/);
  assert.match(toUser.text, /ski school is closed on/);
  assert.match(toUser.text, /instruktor: Ana Primjer/);
  assert.match(toUser.text, /#booking/);
  assert.match(toInstructor.text, /Škola skijanja ne radi na dan/);
  assert.match(toInstructor.text, /Klijent: Korisnik Jedan/);
  assert.doesNotMatch(toInstructor.text, /je otkazao/);

  assert.deepEqual((await app.request('GET', `/instructors/available?date=${date}`)).json, []);
  const again = await app.request('POST', '/bookings', { token: user1, body: { instructor_id: SEED.ana.id, service_id: 1, date, start_time: '10:00', num_of_hours: 1 } });
  assert.equal(again.status, 409);
  assert.equal(again.json.code, 'date_blocked');

  const blocked = (await app.request('GET', '/admin/blocked-dates', { token: admin })).json;
  assert.deepEqual(blocked.map((x) => x.date), [date, localDate(6)]);
  assert.equal((await app.request('DELETE', `/admin/blocked-dates/${date}`, { token: admin })).status, 200);
  assert.equal((await app.request('GET', `/instructors/available?date=${date}`)).json.length, 3);

  assert.equal((await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: localDate(9), end_date: localDate(8) } })).status, 400);
  assert.equal((await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: 'x', end_date: localDate(8) } })).status, 400);
});

test('services CRUD with field whitelist', async () => {
  const c = await app.request('POST', '/api/services', { token: admin, body: { name: 'Noćno skijanje', description: 'Pod reflektorima', price: 70, category: 'other', id: 1, 'price`=0 --': 1 } });
  assert.equal(c.status, 201);
  const [row] = await app.query('SELECT name, price, category FROM services WHERE id = ?', [c.json.id]);
  assert.deepEqual(row, { name: 'Noćno skijanje', price: 70, category: 'other' });
  assert.notEqual(c.json.id, 1);

  assert.equal((await app.request('POST', '/api/services', { token: admin, body: { name: 'x', price: -1 } })).status, 400);
  assert.equal((await app.request('POST', '/api/services', { token: admin, body: { name: 'x', price: 10.5 } })).status, 400);
  assert.equal((await app.request('POST', '/api/services', { token: admin, body: { name: 'x', category: 'free' } })).status, 400);

  assert.equal((await app.request('PUT', `/api/services/${c.json.id}`, { token: admin, body: { price: 75, category: 'ski_school' } })).status, 200);
  const [upd] = await app.query('SELECT price, category FROM services WHERE id = ?', [c.json.id]);
  assert.deepEqual(upd, { price: 75, category: 'ski_school' });
  assert.equal((await app.request('PUT', '/api/services/9999', { token: admin, body: { price: 1 } })).status, 404);

  // ski_level: only for ski_school services, one of the two levels.
  const lvl = await app.request('POST', '/api/services', { token: admin, body: { name: 'Ski škola vikend', price: 200, category: 'ski_school', ski_level: 'napredni' } });
  assert.equal(lvl.status, 201);
  const levelOf = async (id) => (await app.query('SELECT ski_level FROM services WHERE id = ?', [id]))[0].ski_level;
  assert.equal(await levelOf(lvl.json.id), 'napredni');
  assert.equal((await app.request('GET', '/api/services')).json.find((x) => x.id === lvl.json.id).ski_level, 'napredni');
  assert.equal((await app.request('POST', '/api/services', { token: admin, body: { name: 'x', category: 'ski_school', ski_level: 'expert' } })).status, 400);
  assert.equal((await app.request('PUT', `/api/services/${lvl.json.id}`, { token: admin, body: { ski_level: 'početnik' } })).status, 200);
  assert.equal(await levelOf(lvl.json.id), 'početnik');
  assert.equal((await app.request('PUT', `/api/services/${lvl.json.id}`, { token: admin, body: { ski_level: null } })).status, 200);
  assert.equal(await levelOf(lvl.json.id), null);
  await app.request('PUT', `/api/services/${lvl.json.id}`, { token: admin, body: { ski_level: 'napredni' } });
  assert.equal((await app.request('PUT', `/api/services/${lvl.json.id}`, { token: admin, body: { category: 'other' } })).status, 200);
  assert.equal(await levelOf(lvl.json.id), null, 'leaving ski_school clears the level');
  const other = await app.request('POST', '/api/services', { token: admin, body: { name: 'Najam', category: 'other', ski_level: 'napredni' } });
  assert.equal(await levelOf(other.json.id), null, 'ignored outside ski_school');
  await app.request('DELETE', `/api/services/${lvl.json.id}`, { token: admin });
  await app.request('DELETE', `/api/services/${other.json.id}`, { token: admin });

  assert.equal((await app.request('DELETE', `/api/services/${c.json.id}`, { token: admin })).status, 200);
  assert.equal((await app.request('DELETE', '/api/services/1', { token: admin })).status, 409, 'used by bookings');
});

test('instructors: list with email for admin, create with photo, validation, edit, delete rules', async () => {
  const list = (await app.request('GET', '/admin/instructors', { token: admin })).json;
  assert.ok(list.every((i) => typeof i.username === 'string'));
  assert.ok(list.every((i) => !('password' in i)));

  const form = new FormData();
  form.append('name', 'Novi');
  form.append('surname', 'Instruktor');
  form.append('licence', 'U3');
  form.append('username', 'Novi.Instruktor@unisport.test');
  form.append('password', 'Instruktor#2026');
  form.append('role', 'admin');
  form.append('image', new Blob([PNG_1PX], { type: 'image/png' }), 'slika.png');
  const c = await app.request('POST', '/instructors', { token: admin, form });
  assert.equal(c.status, 201, JSON.stringify(c.json));
  assert.match(c.json.image_url, /\/media\/instructors\/instructor_\d+_\d+_[a-f0-9]+\.png$/);
  const [row] = await app.query('SELECT role, email_verified, username, image_url FROM users WHERE id = ?', [c.json.id]);
  assert.deepEqual([row.role, row.email_verified, row.username], ['instructor', 1, 'novi.instruktor@unisport.test']);
  const stored = join(app.dir, 'storage', row.image_url.split('/media/')[1]);
  assert.ok(existsSync(stored));
  assert.equal((await app.request('POST', '/auth/login', { body: { username: 'novi.instruktor@unisport.test', password: 'Instruktor#2026' } })).status, 200);

  const bad = new FormData();
  for (const [k, v] of [['name', 'X'], ['surname', 'Y'], ['username', 'x.y@unisport.test'], ['password', 'Instruktor#2026']]) bad.append(k, v);
  bad.append('image', new Blob(['<?php echo 1; ?>'], { type: 'image/png' }), 'shell.php.png');
  const rejected = await app.request('POST', '/instructors', { token: admin, form: bad });
  assert.equal(rejected.status, 400);
  assert.equal(rejected.json.code, 'invalid_file_type');
  assert.equal((await app.query("SELECT COUNT(*) n FROM users WHERE username = 'x.y@unisport.test'"))[0].n, 0, 'not created when the photo is rejected');

  const dup = new FormData();
  for (const [k, v] of [['name', 'X'], ['surname', 'Y'], ['username', SEED.ana.username], ['password', 'Instruktor#2026']]) dup.append(k, v);
  assert.equal((await app.request('POST', '/instructors', { token: admin, form: dup })).status, 409);

  const edit = await app.request('PUT', `/instructors/${c.json.id}`, { token: admin, body: { licence: 'U1', role: 'admin', password: 'x', username: 'hijack@evil.test' } });
  assert.equal(edit.status, 200);
  const [after] = await app.query('SELECT licence, role, username FROM users WHERE id = ?', [c.json.id]);
  assert.deepEqual(after, { licence: 'U1', role: 'instructor', username: 'novi.instruktor@unisport.test' });
  assert.equal((await app.request('PUT', `/instructors/${SEED.user1.id}`, { token: admin, body: { licence: 'U1' } })).status, 404, 'only instructors');

  const img = new FormData();
  img.append('image', new Blob([PNG_1PX], { type: 'image/png' }), 'nova.png');
  const up = await app.request('POST', `/instructors/${c.json.id}/image`, { token: admin, form: img });
  assert.equal(up.status, 200);
  assert.notEqual(up.json.image_url, c.json.image_url);

  // Hard delete when unused.
  assert.equal((await app.request('DELETE', `/instructors/${c.json.id}`, { token: admin })).status, 200);
  assert.equal((await app.query('SELECT COUNT(*) n FROM users WHERE id = ?', [c.json.id]))[0].n, 0);

  // Ana has a future booking -> refused.
  const del = await app.request('DELETE', `/instructors/${SEED.ana.id}`, { token: admin });
  assert.equal(del.status, 409);

  // Lejla: past booking only -> soft delete, hidden from lists, cannot log in.
  await app.query('INSERT INTO bookings (user_id, instructor_id, service_id, session_type, date, start_time, num_of_hours, status) VALUES (?, ?, 1, "Private_instruction", ?, "10:00:00", 1, "confirmed")', [SEED.user1.id, SEED.lejla.id, localDate(-10)]);
  const lejlaToken = await app.login(SEED.lejla);
  assert.equal((await app.request('DELETE', `/instructors/${SEED.lejla.id}`, { token: admin })).status, 200);
  const [lejla] = await app.query('SELECT deleted_at FROM users WHERE id = ?', [SEED.lejla.id]);
  assert.ok(lejla.deleted_at);
  assert.ok(!(await app.request('GET', '/instructors')).json.some((i) => i.id === SEED.lejla.id));
  assert.equal((await app.request('GET', '/me', { token: lejlaToken })).status, 401);
});

test('gallery: upload images/videos by content type, reject others, list, delete only gallery keys', async () => {
  const form = new FormData();
  form.append('media[]', new Blob([PNG_1PX], { type: 'image/png' }), 'a.png');
  form.append('media[]', new Blob(['not an image'], { type: 'image/jpeg' }), 'b.jpg');
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(16)]);
  form.append('media[]', new Blob([mp4], { type: 'video/mp4' }), 'c.mp4');
  const r = await app.request('POST', '/gallery', { token: admin, form });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.items.length, 2);
  assert.deepEqual(r.json.items.map((i) => i.type).sort(), ['image', 'video']);
  assert.equal(r.json.rejected.length, 1);
  assert.equal(r.json.rejected[0].name, 'b.jpg');

  const list = (await app.request('GET', '/gallery')).json;
  assert.equal(list.length, 2);
  assert.ok(list.every((i) => /^gallery\/\d+_[a-f0-9]+\.(png|mp4)$/.test(i.key)));

  const big = new FormData();
  big.append('media', new Blob([Buffer.concat([PNG_1PX, Buffer.alloc(11 * 1024 * 1024)])], { type: 'image/png' }), 'big.png');
  const tooBig = await app.request('POST', '/gallery', { token: admin, form: big });
  assert.equal(tooBig.status, 400);

  for (const key of ['instructors/instructor_2.jpg', '../etc/passwd', 'gallery/../x', 'gallery/a b.png', null]) {
    assert.equal((await app.request('DELETE', '/gallery', { token: admin, body: { key } })).status, 400, String(key));
  }
  assert.equal((await app.request('DELETE', '/gallery', { token: admin, body: { key: list[0].key } })).status, 200);
  assert.equal((await app.request('GET', '/gallery')).json.length, 1);
});

test('daily report cron: secret required, report lists today\'s lessons', async () => {
  assert.equal((await app.request('POST', '/cron/daily-report')).status, 403);
  assert.equal((await app.request('POST', '/cron/daily-report', { headers: { 'X-Cron-Secret': 'wrong' } })).status, 403);
  assert.equal((await app.request('GET', '/cron/daily-report', { headers: { 'X-Cron-Secret': CRON_SECRET } })).status, 405);

  await app.query('INSERT INTO bookings (user_id, instructor_id, service_id, session_type, date, start_time, num_of_hours, status) VALUES (?, ?, 1, "Private_instruction", ?, "15:00:00", 1, "confirmed")', [SEED.user1.id, SEED.marko.id, localDate(0)]);
  const before = app.mails().length;
  const r = await app.request('POST', '/cron/daily-report', { headers: { 'X-Cron-Secret': CRON_SECRET } });
  assert.equal(r.status, 200);
  assert.equal(r.json.sent, true);
  assert.equal(r.json.already_sent, false);
  assert.equal(r.json.bookings, 1);
  const mail = app.mails().slice(before).at(-1);
  assert.equal(mail.to, 'admin-inbox@unisport.test');
  assert.match(mail.text, /Marko Uzorak \(ukupno: 1 h\)/);
  assert.match(mail.text, /Klijent: Korisnik Jedan \(\+387 61 100 001\)/);
});
