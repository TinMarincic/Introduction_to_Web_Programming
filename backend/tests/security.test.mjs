// Injection-shaped input, payload limits and data exposure checks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, SEED, localDate } from './lib/harness.mjs';

let app;
before(async () => { app = await startApp('security'); });
after(async () => { await app.stop(); });

test('SQL-injection-shaped values are treated as data', async () => {
  for (const username of ["' OR '1'='1", "admin@unisport.test' -- ", 'admin@unisport.test" OR 1=1 #']) {
    const r = await app.request('POST', '/auth/login', { body: { username, password: "' OR '1'='1" } });
    assert.equal(r.status, 400, username); // not an email address
    assert.equal(r.json.token, undefined);
  }
  const wrong = await app.request('POST', '/auth/login', { body: { username: SEED.admin.username, password: "' OR '1'='1" } });
  assert.equal(wrong.status, 401);
  const user = await app.login(SEED.user1);
  const r = await app.request('POST', '/contact', { token: user, body: { subject: "x'); DROP TABLE users; --", message: "1' OR '1'='1" } });
  assert.equal(r.status, 200);
  assert.equal((await app.query('SELECT COUNT(*) n FROM users'))[0].n, 7);
});

test('SQL-injection-shaped JSON keys are ignored everywhere', async () => {
  const admin = await app.login(SEED.admin);
  const evilKeys = {
    'name = (SELECT password FROM users LIMIT 1), description': 'x',
    'price`=0 WHERE 1=1 -- ': 1,
    'id) VALUES (1); DROP TABLE services; --': 1,
  };
  const r = await app.request('PUT', '/api/services/1', { token: admin, body: { ...evilKeys, description: 'Novi opis' } });
  assert.equal(r.status, 200);
  const rows = await app.query('SELECT id, name, price, description FROM services ORDER BY id');
  assert.equal(rows.length, 4);
  assert.equal(rows[0].description, 'Novi opis');
  assert.equal(rows[0].name, '1 na 1');
  assert.equal(rows[1].price, 80);
});

test('XSS payloads are stored and returned unchanged as JSON data', async () => {
  const payload = '"><svg onload=alert(document.domain)>';
  const reg = await app.request('POST', '/auth/register', {
    body: { name: payload, surname: '<script>x</script>', username: 'xss@example.test', password: 'Sigurna#Lozinka1', phone: '+387 62 999 000' },
  });
  assert.equal(reg.status, 201);
  const [row] = await app.query("SELECT name, surname FROM users WHERE username = 'xss@example.test'");
  assert.equal(row.name, payload);
  assert.equal(row.surname, '<script>x</script>');
  // Emails escape it.
  const [mail] = await app.waitForMails((m) => m.to === 'xss@example.test');
  assert.ok(!mail.html.includes('<svg'), 'escaped in the HTML email');
});

test('oversized and deeply nested JSON is refused', async () => {
  let deep = '{"a":1}';
  for (let i = 0; i < 40; i++) deep = `{"a":${deep}}`;
  assert.equal((await app.request('POST', '/auth/login', { rawBody: deep })).status, 400);
  const user = await app.login(SEED.user1);
  const huge = await app.request('POST', '/contact', { token: user, body: { subject: 'x', message: 'y'.repeat(6000) } });
  assert.equal(huge.status, 400);
  assert.equal((await app.request('GET', '/me', { headers: { Authorization: `Bearer ${'a'.repeat(5000)}` } })).status, 401);
});

test('authenticated responses carry Cache-Control: no-store and no secrets', async () => {
  const user = await app.login(SEED.user1);
  await app.request('POST', '/bookings', { token: user, body: { instructor_id: SEED.ana.id, service_id: 1, date: localDate(2), start_time: '09:00', num_of_hours: 1 } });
  for (const path of ['/me', '/me/bookings', '/me/can-review']) {
    const r = await app.request('GET', path, { token: user });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store', path);
    assert.doesNotMatch(r.text, /password|token_version|reset_token|verification_token|\$2y\$/, path);
  }
});
