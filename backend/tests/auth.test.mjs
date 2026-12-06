// Registration, verification, login, password reset, JWT handling, rate limits.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { startApp, SEED } from './lib/harness.mjs';

let app;
before(async () => { app = await startApp('auth'); });
after(async () => { await app.stop(); });

const newUser = (n, extra = {}) => ({
  name: 'Test', surname: `Korisnik${n}`, username: `novi${n}@example.test`, password: 'Sigurna#Lozinka1', phone: `+387 62 555 ${String(n).padStart(3, '0')}`, ...extra,
});

test('registration validates input', async () => {
  const cases = [
    [{ ...newUser(1), username: 'not-an-email' }, /email/i],
    [{ ...newUser(1), password: 'short' }, /8/],
    [{ ...newUser(1), password: 'x'.repeat(73) }, /72/],
    [{ ...newUser(1), phone: 'abc' }, /telefon/i],
    [{ ...newUser(1), name: '' }, /Ime/],
    [{ ...newUser(1), name: 'a\nb' }, /redove/],
    [{ ...newUser(1), surname: 'x'.repeat(101) }, /predugo/],
  ];
  for (const [body, msg] of cases) {
    const r = await app.request('POST', '/auth/register', { body });
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.match(r.json.error, msg);
  }
});

test('registration ignores mass-assignment fields and sends a verification email', async () => {
  const body = newUser(2, { role: 'admin', email_verified: 1, id: 1, token_version: 99, is_system: 1, 'name`=1,role=`admin': 'x' });
  const r = await app.request('POST', '/auth/register', { body });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const [row] = await app.query('SELECT id, role, email_verified, token_version, is_system, password, verification_token_hash FROM users WHERE username = ?', ['novi2@example.test']);
  assert.equal(row.role, 'user');
  assert.equal(row.email_verified, 0);
  assert.equal(row.token_version, 0);
  assert.equal(row.is_system, 0);
  assert.notEqual(row.id, 1);
  assert.match(row.password, /^\$2y\$/);
  assert.match(row.verification_token_hash, /^[a-f0-9]{64}$/);
  const token = await app.tokenFor('novi2@example.test', 'verify_email');
  assert.ok(token, 'verification link was emailed');
  const verifyMail = app.mails().filter((m) => m.to === 'novi2@example.test').pop();
  assert.equal(verifyMail.reply_to, 'inbox@unisport.test', 'automatic emails reply to the school inbox');
  assert.notEqual(token, row.verification_token_hash, 'only the hash is stored');
});

test('existing email (any case): same answer as a new account, the owner is emailed instead', async () => {
  const fresh = await app.request('POST', '/auth/register', { body: newUser(6) });
  assert.equal(fresh.status, 201);
  const r = await app.request('POST', '/auth/register', { body: newUser(3, { username: 'NOVI2@example.test', password: 'Druga#Lozinka99' }) });
  assert.equal(r.status, 201, 'no account enumeration through registration');
  assert.deepEqual(r.json, fresh.json);
  const [{ n }] = await app.query("SELECT COUNT(*) n FROM users WHERE username = 'novi2@example.test'");
  assert.equal(n, 1);
  const [row] = await app.query("SELECT name, surname, password FROM users WHERE username = 'novi2@example.test'");
  assert.equal(row.surname, 'Korisnik2', 'existing account untouched');
  const [notice] = await app.waitForMails((m) => m.to === 'novi2@example.test' && /forgot_password/.test(m.text));
  assert.ok(notice, 'owner is told they already have an account');
  assert.doesNotMatch(notice.text, /token=/, 'no verification or reset link in the notice');
  assert.doesNotMatch(notice.text, /Druga#Lozinka99/);

});

test('phone numbers are unique (owner decision): 409 phone_taken, spacing ignored, same answer for any email', async () => {
  for (const [n, extra] of [
    [4, { phone: '+387 62 555 002' }],
    [7, { phone: '+38762555002' }],
    [8, { phone: '+387 62 555 002', username: 'NOVI2@example.test' }], // existing email: still phone_taken, so a known phone cannot probe emails
  ]) {
    const r = await app.request('POST', '/auth/register', { body: newUser(n, extra) });
    assert.equal(r.status, 409, JSON.stringify(extra));
    assert.equal(r.json.code, 'phone_taken');
  }
  const [{ p }] = await app.query("SELECT COUNT(*) p FROM users WHERE REPLACE(phone, ' ', '') = '+38762555002'");
  assert.equal(p, 1);
});

test('unverified account: wrong password says nothing about verification, right password asks to verify', async () => {
  const wrong = await app.request('POST', '/auth/login', { body: { username: 'novi2@example.test', password: 'Pogresna#123' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.code, 'invalid_credentials');
  const right = await app.request('POST', '/auth/login', { body: { username: 'novi2@example.test', password: 'Sigurna#Lozinka1' } });
  assert.equal(right.status, 403);
  assert.equal(right.json.code, 'email_not_verified');
  const unknown = await app.request('POST', '/auth/login', { body: { username: 'nema@example.test', password: 'Sigurna#Lozinka1' } });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.json.error, wrong.json.error);
});

test('email verification is single-use; then login works and returns token + user', async () => {
  const token = await app.tokenFor('novi2@example.test', 'verify_email');
  assert.equal((await app.request('POST', '/auth/verify-email', { body: { token: 'nope' } })).status, 400);
  const ok = await app.request('POST', '/auth/verify-email', { body: { token } });
  assert.equal(ok.status, 200);
  const again = await app.request('POST', '/auth/verify-email', { body: { token } });
  assert.equal(again.status, 400);

  const login = await app.request('POST', '/auth/login', { body: { username: 'Novi2@Example.test', password: 'Sigurna#Lozinka1' } });
  assert.equal(login.status, 200);
  assert.deepEqual(Object.keys(login.json).sort(), ['token', 'user']);
  assert.deepEqual(Object.keys(login.json.user).sort(), ['id', 'name', 'role', 'surname', 'username']);
  assert.equal(login.json.user.role, 'user');
  assert.equal(login.headers.get('cache-control'), 'no-store');
  const payload = JSON.parse(Buffer.from(login.json.token.split('.')[1], 'base64url').toString());
  assert.deepEqual(Object.keys(payload).sort(), ['exp', 'iat', 'role', 'sub', 'tv']);

  const me = await app.request('GET', '/me', { token: login.json.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.username, 'novi2@example.test');
});

test('expired verification links are refused; resend is generic and issues a new link', async () => {
  await app.request('POST', '/auth/register', { body: newUser(5) });
  await app.query("UPDATE users SET verification_expires = '2000-01-01 00:00:00' WHERE username = 'novi5@example.test'");
  const old = await app.tokenFor('novi5@example.test', 'verify_email');
  assert.ok(old);
  assert.equal((await app.request('POST', '/auth/verify-email', { body: { token: old } })).status, 400);

  const unknown = await app.request('POST', '/auth/resend-verification', { body: { email: 'nobody@example.test' } });
  const known = await app.request('POST', '/auth/resend-verification', { body: { email: 'novi5@example.test' } });
  assert.equal(unknown.status, 200);
  assert.equal(known.status, 200);
  assert.equal(unknown.json.message, known.json.message, 'no account enumeration');
  const fresh = await app.tokenFor('novi5@example.test', 'verify_email', { not: old });
  assert.ok(fresh);
  assert.notEqual(fresh, old);
  assert.equal((await app.request('POST', '/auth/verify-email', { body: { token: fresh } })).status, 200);
});

test('password reset: generic answer, single-use token, expiry, old sessions revoked', async () => {
  const sessionBefore = await app.login(SEED.user3);
  assert.equal((await app.request('GET', '/me', { token: sessionBefore })).status, 200);

  const unknown = await app.request('POST', '/auth/forgot-password', { body: { email: 'nobody@example.test' } });
  const known = await app.request('POST', '/auth/forgot-password', { body: { email: SEED.user3.username } });
  assert.equal(unknown.status, 200);
  assert.equal(known.status, 200);
  assert.equal(unknown.json.message, known.json.message);
  const token = await app.tokenFor(SEED.user3.username, 'reset_password');
  assert.ok(token);

  assert.equal((await app.request('POST', '/auth/reset-password', { body: { token, password: 'kratka' } })).status, 400);
  const ok = await app.request('POST', '/auth/reset-password', { body: { token, password: 'NovaLozinka#2026' } });
  assert.equal(ok.status, 200);
  const reuse = await app.request('POST', '/auth/reset-password', { body: { token, password: 'JosJedna#2026' } });
  assert.equal(reuse.status, 400, 'token is single use');

  assert.equal((await app.request('GET', '/me', { token: sessionBefore })).status, 401, 'old JWT revoked by token_version');
  assert.equal((await app.request('POST', '/auth/login', { body: { username: SEED.user3.username, password: SEED.user3.password } })).status, 401);
  assert.equal((await app.request('POST', '/auth/login', { body: { username: SEED.user3.username, password: 'NovaLozinka#2026' } })).status, 200);

  // Expired reset token.
  await app.request('POST', '/auth/forgot-password', { body: { email: SEED.user2.username } });
  const t2 = await app.tokenFor(SEED.user2.username, 'reset_password');
  await app.query("UPDATE users SET reset_expires = '2000-01-01 00:00:00' WHERE username = ?", [SEED.user2.username]);
  assert.equal((await app.request('POST', '/auth/reset-password', { body: { token: t2, password: 'NovaLozinka#2026' } })).status, 400);
});

test('password reset link carries the account e-mail, encoded the way the frontend router reads it', async () => {
  const address = 'ana+reset@example.test';
  await app.query("INSERT INTO users (name, surname, username, password, role, email_verified) VALUES ('Ana', 'Plus', ?, ?, 'user', 1)",
    [address, (await app.query('SELECT password FROM users WHERE id = 5'))[0].password]);
  const r = await app.request('POST', '/auth/forgot-password', { body: { email: 'Ana+Reset@example.test' } });
  assert.equal(r.status, 200);
  const token = await app.tokenFor(address, 'reset_password');
  assert.ok(token);
  const mail = app.mails().filter((m) => m.to === address).pop();
  const link = `https://skiunisport.test/#reset_password/token=${token}&email=ana%2Breset%40example.test`;
  assert.ok(mail.text.includes(link), mail.text);
  assert.ok(mail.html.includes(link.replace('&', '&amp;')), 'HTML part escapes the & in the link');

  // frontend/js/router.js parseHash: split on "&", "+" means space, then decodeURIComponent.
  const query = link.slice(link.indexOf('#reset_password/') + '#reset_password/'.length);
  const params = Object.fromEntries(query.split('&').map((pair) => {
    const i = pair.indexOf('=');
    return [pair.slice(0, i), decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '))];
  }));
  assert.deepEqual(params, { token, email: address });

  const ok = await app.request('POST', '/auth/reset-password', { body: { token, password: 'NovaLozinka#2026' } });
  assert.equal(ok.status, 200, 'the token taken from the new link format still works');
});

test('forged, tampered and alg=none tokens are rejected', async () => {
  const good = await app.login(SEED.user1);
  const [h, p, s] = good.split('.');
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());

  const elevated = Buffer.from(JSON.stringify({ ...payload, sub: 1, role: 'admin' })).toString('base64url');
  assert.equal((await app.request('GET', '/me', { token: `${h}.${elevated}.${s}` })).status, 401);

  const noneHeader = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'none' })).toString('base64url');
  assert.equal((await app.request('GET', '/me', { token: `${noneHeader}.${elevated}.` })).status, 401);

  // Signed with the old public fallback secret that was in config.php.
  const oldSecret = 'e9f8a4b2c6d71e13f3RANDOMa9ba08c4d5e7b9f8c2a1e6';
  const body = Buffer.from(JSON.stringify({ user: { id: 1, role: 'admin' }, sub: 1, role: 'admin', tv: 0, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const sig = createHmac('sha256', oldSecret).update(`${h}.${body}`).digest('base64url');
  assert.equal((await app.request('GET', '/me', { token: `${h}.${body}.${sig}` })).status, 401);

  assert.equal((await app.request('GET', '/me', { headers: { Authorization: 'Basic abc' } })).status, 401);
  assert.equal((await app.request('GET', '/me')).status, 401);
});

test('a deleted (soft-deleted) user loses access immediately', async () => {
  const token = await app.login(SEED.user2);
  await app.query('UPDATE users SET deleted_at = NOW() WHERE id = ?', [SEED.user2.id]);
  assert.equal((await app.request('GET', '/me', { token })).status, 401);
  assert.equal((await app.request('POST', '/auth/login', { body: { username: SEED.user2.username, password: SEED.user2.password } })).status, 401);
  await app.query('UPDATE users SET deleted_at = NULL WHERE id = ?', [SEED.user2.id]);
});

test('system placeholder accounts cannot log in', async () => {
  await app.query("INSERT INTO users (name, username, password, role, email_verified, is_system) VALUES ('Sys', 'systemblocker@gmail.com', ?, 'user', 1, 1)",
    [(await app.query('SELECT password FROM users WHERE id = 5'))[0].password]);
  const r = await app.request('POST', '/auth/login', { body: { username: 'systemblocker@gmail.com', password: SEED.user1.password } });
  assert.equal(r.status, 401);
});

test('login is rate limited per IP (429 with Retry-After)', async () => {
  const ip = '203.0.113.7';
  const statuses = [];
  for (let i = 0; i < 11; i++) {
    const r = await app.request('POST', '/auth/login', { ip, body: { username: `x${i}@example.test`, password: 'Wrong#12345' } });
    statuses.push(r.status);
    if (r.status === 429) {
      assert.ok(Number(r.headers.get('retry-after')) > 0);
      assert.equal(r.json.code, 'rate_limited');
    }
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.equal(statuses[10], 429);
  // A different client IP is not affected.
  assert.equal((await app.request('POST', '/auth/login', { ip: '203.0.113.8', body: { username: 'x@example.test', password: 'Wrong#12345' } })).status, 401);
});

test('failed logins are limited per email and IP; a higher per-email cap across IPs is the backstop', async () => {
  // Per email + IP: the 11th attempt from the guessing IP is refused, even with the right password ...
  const ip = '203.0.113.50';
  for (let i = 0; i < 10; i++) {
    assert.equal((await app.request('POST', '/auth/login', { ip, body: { username: SEED.lejla.username, password: 'Wrong#12345' } })).status, 401);
  }
  assert.equal((await app.request('POST', '/auth/login', { ip, body: SEED.lejla })).status, 429);
  // ... while the owner, from another IP, still signs in.
  assert.equal((await app.request('POST', '/auth/login', { ip: '203.0.113.51', body: SEED.lejla })).status, 200);
  // Across IPs: after 50 failures in an hour the address is refused everywhere.
  const rest = await Promise.all(Array.from({ length: 40 }, () =>
    app.request('POST', '/auth/login', { body: { username: SEED.lejla.username, password: 'Wrong#12345' } })));
  assert.ok(rest.every((r) => r.status === 401), JSON.stringify(rest.map((r) => r.status)));
  const blocked = await app.request('POST', '/auth/login', { ip: '203.0.113.52', body: SEED.lejla });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.json.code, 'rate_limited');
});

test('registration and forgot-password are rate limited', async () => {
  const ip = '203.0.113.20';
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await app.request('POST', '/auth/register', { ip, body: newUser(100 + i) })).status);
  }
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);

  let r;
  for (let i = 0; i < 4; i++) {
    r = await app.request('POST', '/auth/forgot-password', { body: { email: 'novi100@example.test' } });
  }
  assert.equal(r.status, 429, 'per-email limit (3/h)');
});

test('the X-Forwarded-For client part cannot be used to dodge the limit', async () => {
  // Render appends the real client address as the last entry; a client can only prepend.
  const statuses = [];
  for (let i = 0; i < 11; i++) {
    const r = await app.request('POST', '/auth/login', {
      headers: { 'X-Forwarded-For': `1.2.3.${i}, 198.51.100.77` }, ip: `1.2.3.${i}, 198.51.100.77`,
      body: { username: `y${i}@example.test`, password: 'Wrong#12345' },
    });
    statuses.push(r.status);
  }
  assert.equal(statuses[10], 429);
});
