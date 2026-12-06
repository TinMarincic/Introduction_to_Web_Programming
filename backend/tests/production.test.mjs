// APP_ENV=production behaviour over HTTP (F14, F19) and a broken mail
// provider never breaking a request (F4/F14).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, SEED, sleep } from './lib/harness.mjs';

const apps = [];
after(async () => { await Promise.all(apps.map((a) => a.stop())); });

async function start(name, env) {
  const app = await startApp(name, env);
  apps.push(app);
  return app;
}

const HSTS = 'max-age=31536000; includeSubDomains';

test('production with development drivers (log mail, local storage, no DB TLS) refuses to serve: 503, /health still up', async () => {
  const app = await start('prod_refused', { APP_ENV: 'production' });
  const r = await app.request('GET', '/api/services');
  assert.equal(r.status, 503);
  assert.equal(r.json.code, 'misconfigured');
  assert.doesNotMatch(r.text, /MAIL_DRIVER|STORAGE|DB_SSL/, 'details only in the log');
  assert.equal(r.headers.get('strict-transport-security'), HSTS);
  const health = await app.request('GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('strict-transport-security'), HSTS);
  await sleep(100);
  assert.match(app.log(), /configuration problems: .*MAIL_DRIVER log is for development only.*STORAGE_DRIVER local is for development only.*DB_SSL=1/);
});

test('production with ALLOW_INSECURE_CONFIG=1 serves (smoke test only) and sends HSTS', async () => {
  const app = await start('prod_insecure_ok', { APP_ENV: 'production', ALLOW_INSECURE_CONFIG: '1' });
  const r = await app.request('GET', '/api/services');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('strict-transport-security'), HSTS);
});

test('production with brevo selected but no API key: 503', async () => {
  const app = await start('prod_no_brevo', { APP_ENV: 'production', ALLOW_INSECURE_CONFIG: '1', MAIL_DRIVER: 'brevo', BREVO_API_KEY: '' });
  const r = await app.request('GET', '/api/services');
  assert.equal(r.status, 503);
  await sleep(100);
  assert.match(app.log(), /BREVO_API_KEY is not set/);
});

test('outside production: no HSTS; a failing mail provider never fails the request (contact form reports it)', async () => {
  // brevo without a key: creating the mailer throws.
  const app = await start('mail_broken', { MAIL_DRIVER: 'brevo', BREVO_API_KEY: '' });
  const reg = await app.request('POST', '/auth/register', {
    body: { name: 'Mail', surname: 'Kvar', username: 'kvar@example.test', password: 'Sigurna#Lozinka1', phone: '+387 62 777 000' } });
  assert.equal(reg.status, 201, 'registration succeeds; the email failure is only logged');
  assert.equal(reg.headers.get('strict-transport-security'), null);
  const token = await app.login(SEED.user1);
  const contact = await app.request('POST', '/contact', { token, body: { subject: 'Pitanje', message: 'Zdravo' } });
  assert.equal(contact.status, 502);
  assert.equal(contact.json.code, 'mail_failed');
  for (let i = 0; i < 50 && !/mailer unavailable/.test(app.log()); i++) await sleep(50);
  assert.match(app.log(), /mailer unavailable: RuntimeException: Missing required configuration value BREVO_API_KEY/);
  assert.doesNotMatch(app.log(), /Sigurna#Lozinka1/);
});
