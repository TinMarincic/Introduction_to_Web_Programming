// Public endpoints, error format, CORS and framework-level hardening.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, ORIGIN, SECRET_FIELD_PATTERN, deepKeys, localDate, SEED } from './lib/harness.mjs';

let app;
before(async () => { app = await startApp('public'); });
after(async () => { await app.stop(); });

test('GET /health is JSON with security headers', async () => {
  const r = await app.request('GET', '/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { status: 'ok' });
  assert.match(r.headers.get('content-type'), /application\/json; charset=utf-8/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
});

test('GET /health/db checks the database', async () => {
  const r = await app.request('GET', '/health/db');
  assert.equal(r.status, 200);
});

test('public endpoints never expose secrets or contact data', async () => {
  const date = localDate(2);
  const paths = ['/instructors', `/instructors/available?date=${date}`, `/instructors/2/busy?date=${date}`, '/api/services', '/reviews', '/ski-school/weeks', '/gallery'];
  for (const p of paths) {
    const r = await app.request('GET', p);
    assert.equal(r.status, 200, p);
    const leaked = deepKeys(r.json).filter((k) => SECRET_FIELD_PATTERN.test(k));
    assert.deepEqual(leaked, [], `${p} leaks ${leaked}`);
    assert.doesNotMatch(r.text, /\$2y\$/, `${p} contains a password hash`);
  }
});

test('GET /instructors returns the public team list', async () => {
  const r = await app.request('GET', '/instructors');
  assert.equal(r.json.length, 3);
  assert.deepEqual(Object.keys(r.json[0]).sort(), ['id', 'image_url', 'licence', 'name', 'surname']);
});

test('the removed user-listing endpoints are gone', async () => {
  const admin = await app.login(SEED.admin);
  for (const p of ['/users/instructor', '/users/admin', '/users/user', '/users']) {
    const anon = await app.request('GET', p);
    assert.equal(anon.status, 404, p);
    const authed = await app.request('GET', p, { token: admin });
    assert.equal(authed.status, 404, p);
  }
});

test('GET /instructors/available and busy validate the date', async () => {
  assert.equal((await app.request('GET', '/instructors/available')).status, 400);
  assert.equal((await app.request('GET', '/instructors/available?date=2026-13-01')).status, 400);
  assert.equal((await app.request('GET', "/instructors/available?date=2026-01-01' OR 1=1")).status, 400);
  const ok = await app.request('GET', `/instructors/available?date=${localDate(2)}`);
  assert.equal(ok.json.length, 3);
  assert.deepEqual(Object.keys(ok.json[0]).sort(), ['id', 'name', 'surname']);
  assert.equal((await app.request('GET', '/instructors/abc/busy?date=2026-01-01')).status, 404);
});

test('GET /api/services, /reviews and /ski-school/weeks shapes', async () => {
  const services = (await app.request('GET', '/api/services')).json;
  assert.equal(services.length, 5);
  assert.equal(typeof services[0].price, 'number');
  assert.deepEqual(Object.keys(services[0]).sort(), ['category', 'description', 'id', 'name', 'price', 'ski_level']);
  assert.deepEqual(services.filter((s) => s.category === 'ski_school').map((s) => [s.id, s.ski_level, s.price]),
    [[4, 'početnik', 560], [5, 'napredni', 630]]);
  assert.ok(services.filter((s) => s.category !== 'ski_school').every((s) => s.ski_level === null));

  const reviews = (await app.request('GET', '/reviews')).json;
  assert.equal(reviews.length, 2);
  assert.deepEqual(Object.keys(reviews[0]).sort(), ['created_at', 'grade', 'id', 'note', 'user_full_name']);
  assert.equal(typeof reviews[0].grade, 'number');

  const weeks = (await app.request('GET', '/ski-school/weeks')).json;
  assert.deepEqual(weeks.map((w) => w.label), ['4.–8. januar 2027.', '11.–15. januar 2027.', '18.–22. januar 2027.', '25.–29. januar 2027.']);
  assert.equal(weeks[0].spots_left, 100);
  assert.equal(weeks[0].start_date, '2027-01-04');
});

test('unknown routes return JSON 404, wrong methods JSON 405', async () => {
  const r = await app.request('GET', '/does-not-exist');
  assert.equal(r.status, 404);
  assert.equal(typeof r.json.error, 'string');
  const m = await app.request('PATCH', '/health');
  assert.ok([404, 405].includes(m.status));
  assert.equal(typeof m.json.error, 'string');
});

test('500 errors are generic JSON without internals', async () => {
  const r = await app.request('GET', '/__test/error');
  assert.equal(r.status, 500);
  assert.deepEqual(Object.keys(r.json), ['error']);
  assert.doesNotMatch(r.text, /secret|RuntimeException|\.php|#0|trace/i);
  // The worker's stderr arrives asynchronously; wait briefly for the log line.
  for (let i = 0; i < 40 && !/Simulated failure/.test(app.log()); i++) await new Promise((res) => setTimeout(res, 50));
  assert.match(app.log(), /Simulated failure/, 'the real error is logged server-side');
});

test('invalid or non-object JSON bodies are rejected with 400', async () => {
  for (const raw of ['{bad json', '[1,2,3]', '"string"']) {
    const r = await app.request('POST', '/auth/login', { rawBody: raw });
    assert.equal(r.status, 400, raw);
    assert.equal(r.json.code, 'invalid_json');
  }
});

test('CORS: allowed origin is echoed, others get no CORS headers', async () => {
  const ok = await app.request('GET', '/health', { headers: { Origin: ORIGIN } });
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(ok.headers.get('access-control-expose-headers') ?? '', /Retry-After/i);
  assert.equal(ok.headers.get('access-control-allow-credentials'), null);
  assert.match(ok.headers.get('vary'), /Origin/);

  const bad = await app.request('GET', '/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(bad.headers.get('access-control-allow-origin'), null);

  const pre = await app.request('OPTIONS', '/bookings', { headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);

  const preBad = await app.request('OPTIONS', '/bookings', { headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(preBad.headers.get('access-control-allow-origin'), null);
});

test('HTTP method override is disabled (header and _method)', async () => {
  const admin = await app.login(SEED.admin);
  const before = (await app.request('GET', '/reviews')).json.length;
  const target = (await app.request('GET', '/reviews')).json[0].id;
  const viaHeader = await app.request('POST', `/reviews/${target}`, { token: admin, headers: { 'X-HTTP-Method-Override': 'DELETE' }, body: {} });
  assert.notEqual(viaHeader.status, 200);
  const viaQuery = await app.request('POST', `/reviews/${target}?_method=DELETE`, { token: admin, body: {} });
  assert.notEqual(viaQuery.status, 200);
  const viaGet = await app.request('GET', `/reviews/${target}?_method=DELETE`, { token: admin });
  assert.notEqual(viaGet.status, 200);
  assert.equal((await app.request('GET', '/reviews')).json.length, before, 'no review was deleted');
});
