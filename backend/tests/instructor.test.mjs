// Instructor panel: own summary, bookings and availability only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, SEED, localDate } from './lib/harness.mjs';

let app;
let ana;
let marko;
let user1;

before(async () => {
  app = await startApp('instructor');
  ana = await app.login(SEED.ana);
  marko = await app.login(SEED.marko);
  user1 = await app.login(SEED.user1);
});
after(async () => { await app.stop(); });

test('instructor endpoints require the instructor role', async () => {
  for (const path of ['/me/instructor/summary', '/me/instructor/bookings', '/me/availability']) {
    assert.equal((await app.request('GET', path)).status, 401, path);
    assert.equal((await app.request('GET', path, { token: user1 })).status, 403, path);
    assert.equal((await app.request('GET', path, { token: ana })).status, 200, path);
  }
  assert.equal((await app.request('POST', '/availability', { token: user1, body: { date: localDate(30), status: 'active' } })).status, 403);
});

test('summary and bookings show only the instructor\'s own data', async () => {
  const date = localDate(2);
  const b = await app.request('POST', '/bookings', { token: user1, body: { instructor_id: SEED.ana.id, service_id: 1, date, start_time: '09:00', num_of_hours: 3 } });
  assert.equal(b.status, 201);
  const mine = (await app.request('GET', '/me/instructor/bookings', { token: ana })).json;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].client_name, 'Korisnik Jedan');
  assert.equal(mine[0].phone, '+387 61 100 001');
  assert.equal(mine[0].start_time, '09:00');
  const [service] = await app.query('SELECT name FROM services WHERE id = 1');
  assert.equal(mine[0].service_name, service.name, 'the panel shows the booked service (QA B20)');
  const other = (await app.request('GET', '/me/instructor/bookings', { token: marko })).json;
  assert.equal(other.length, 0);

  const summary = (await app.request('GET', '/me/instructor/summary', { token: ana })).json;
  assert.deepEqual(Object.keys(summary).sort(), ['hours_this_month', 'upcoming_this_month']);
  if (date.slice(0, 7) === localDate(0).slice(0, 7)) {
    assert.equal(summary.hours_this_month, 3);
    assert.equal(summary.upcoming_this_month, 1);
  }
});

test('availability: create, duplicates, past dates, ownership', async () => {
  const d = localDate(40);
  const created = await app.request('POST', '/availability', { token: ana, body: { date: d, status: 'active', instructor_id: SEED.marko.id } });
  assert.equal(created.status, 201);
  const [row] = await app.query('SELECT instructor_id FROM availabilitycalendar WHERE id = ?', [created.json.id]);
  assert.equal(row.instructor_id, SEED.ana.id, 'instructor_id comes from the token');

  assert.equal((await app.request('POST', '/availability', { token: ana, body: { date: d, status: 'not_active' } })).status, 409);
  assert.equal((await app.request('POST', '/availability', { token: ana, body: { date: localDate(-2), status: 'active' } })).status, 400);
  assert.equal((await app.request('POST', '/availability', { token: ana, body: { date: d, status: 'busy' } })).status, 400);

  // Marko cannot change or delete Ana's row.
  assert.equal((await app.request('PUT', `/availability/${created.json.id}`, { token: marko, body: { status: 'not_active' } })).status, 404);
  assert.equal((await app.request('DELETE', `/availability/${created.json.id}`, { token: marko })).status, 404);

  const upd = await app.request('PUT', `/availability/${created.json.id}`, { token: ana, body: { status: 'not_active' } });
  assert.equal(upd.status, 200);
  const list = (await app.request('GET', '/me/availability', { token: ana })).json;
  assert.equal(list.find((a) => a.id === created.json.id).status, 'not_active');
  assert.equal((await app.request('DELETE', `/availability/${created.json.id}`, { token: ana })).status, 200);
});

test('availability cannot be removed on a day that has bookings', async () => {
  const date = localDate(2);
  const row = (await app.query("SELECT id FROM availabilitycalendar WHERE instructor_id = ? AND date = ?", [SEED.ana.id, date]))[0];
  const off = await app.request('PUT', `/availability/${row.id}`, { token: ana, body: { status: 'not_active' } });
  assert.equal(off.status, 409);
  const move = await app.request('PUT', `/availability/${row.id}`, { token: ana, body: { date: localDate(60), status: 'active' } });
  assert.equal(move.status, 409);
  assert.equal((await app.request('DELETE', `/availability/${row.id}`, { token: ana })).status, 409);
});
