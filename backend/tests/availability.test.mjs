// GET /availability/days: which dates the booking calendar should offer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, SEED, localDate } from './lib/harness.mjs';

let app;
before(async () => { app = await startApp('availability'); });
after(async () => { await app.stop(); });

const days = (from, to) => app.request('GET', `/availability/days?from=${from}&to=${to}`);
const sarajevoHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sarajevo', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));

test('one entry per date with exactly {date, available}', async () => {
  const r = await days(localDate(0), localDate(20));
  assert.equal(r.status, 200);
  assert.equal(r.json.length, 21);
  assert.deepEqual(r.json.map((d) => d.date), Array.from({ length: 21 }, (_, i) => localDate(i)));
  for (const d of r.json) assert.deepEqual(Object.keys(d).sort(), ['available', 'date']);
  // The seed gives every instructor availability on days 0..13, none after.
  assert.ok(r.json.slice(1, 14).every((d) => d.available === true));
  assert.ok(r.json.slice(14).every((d) => d.available === false));
  // Today only while a start hour (last start 15:00) is still ahead.
  assert.equal(r.json[0].available, sarajevoHour() < 15);
  assert.equal(r.headers.get('content-type')?.split(';')[0], 'application/json');
});

test('blocked days, days off for every instructor and deleted instructors are unavailable', async () => {
  const admin = await app.login(SEED.admin);
  const blocked = localDate(5);
  await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: blocked, end_date: blocked } });

  const allOff = localDate(6);
  await app.query("UPDATE availabilitycalendar SET status = 'not_active' WHERE date = ?", [allOff]);

  const oneLeft = localDate(7);
  await app.query("UPDATE availabilitycalendar SET status = 'not_active' WHERE date = ? AND instructor_id <> ?", [oneLeft, SEED.lejla.id]);

  const deletedOnly = localDate(8);
  await app.query("UPDATE availabilitycalendar SET status = 'not_active' WHERE date = ? AND instructor_id <> ?", [deletedOnly, SEED.marko.id]);
  await app.query('UPDATE users SET deleted_at = NOW() WHERE id = ?', [SEED.marko.id]);

  const r = (await days(localDate(4), localDate(9))).json;
  const byDate = Object.fromEntries(r.map((d) => [d.date, d.available]));
  assert.equal(byDate[localDate(4)], true);
  assert.equal(byDate[blocked], false, 'closed by the admin');
  assert.equal(byDate[allOff], false, 'nobody available');
  assert.equal(byDate[oneLeft], true, 'one instructor is enough');
  assert.equal(byDate[deletedOnly], false, 'deleted instructors do not count');
  assert.equal(byDate[localDate(9)], true);
  await app.query('UPDATE users SET deleted_at = NULL WHERE id = ?', [SEED.marko.id]);

  // Same answer as the per-date instructor list.
  for (const d of r) {
    const list = (await app.request('GET', `/instructors/available?date=${d.date}`)).json;
    assert.equal(list.length > 0, byDate[d.date] || d.date === deletedOnly, d.date);
  }
});

test('validation: dates required, not in the past, ordered, at most 62 days', async () => {
  for (const q of ['', `?from=${localDate(1)}`, `?to=${localDate(1)}`, '?from=2027-02-30&to=2027-03-01', `?from=${localDate(1)}%0A&to=${localDate(2)}`, `?from[]=x&to=${localDate(1)}`]) {
    const r = await app.request('GET', `/availability/days${q}`);
    assert.equal(r.status, 400, q);
    assert.equal(r.json.code, 'validation', q);
  }
  const past = await days(localDate(-1), localDate(3));
  assert.equal(past.status, 400);
  assert.equal(past.json.code, 'date_in_past');
  assert.equal((await days(localDate(3), localDate(2))).status, 400);
  const long = await days(localDate(0), localDate(62));
  assert.equal(long.status, 400);
  assert.equal(long.json.code, 'range_too_long');
  const max = await days(localDate(0), localDate(61));
  assert.equal(max.status, 200);
  assert.equal(max.json.length, 62);
  assert.deepEqual((await days(localDate(2), localDate(2))).json, [{ date: localDate(2), available: true }]);
});

test('dates beyond the booking horizon (365 days) are unavailable', async () => {
  await app.query("INSERT INTO availabilitycalendar (instructor_id, date, status) VALUES (?, ?, 'active'), (?, ?, 'active')",
    [SEED.ana.id, localDate(365), SEED.ana.id, localDate(366)]);
  const r = (await days(localDate(365), localDate(366))).json;
  assert.deepEqual(r.map((d) => d.available), [true, false]);
});
