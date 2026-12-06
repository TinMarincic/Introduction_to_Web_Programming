// Test harness: per-file database + PHP built-in server + HTTP helpers.
//
// Requirements (see backend/README.md): a local MySQL 8 with a user that may
// create databases named unisport_*, PHP 8.3+ with pdo_mysql, gd, fileinfo.
// Configure with TEST_DB_HOST, TEST_DB_PORT, TEST_DB_USER, TEST_DB_PASSWORD,
// TEST_PHP (php binary).

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import mysql from 'mysql2/promise';

export const BACKEND = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = join(BACKEND, 'tests', '.tmp');

export const DB = {
  host: process.env.TEST_DB_HOST ?? '127.0.0.1',
  port: Number(process.env.TEST_DB_PORT ?? 3306),
  user: process.env.TEST_DB_USER ?? 'unisport',
  password: process.env.TEST_DB_PASSWORD ?? 'unisport_test_pw',
};
const PHP = process.env.TEST_PHP ?? 'php';

export const ORIGIN = 'http://localhost:8080';
export const CRON_SECRET = 'test-cron-secret-0123456789abcdef';

export const SEED = {
  admin: { username: 'admin@unisport.test', password: 'DevAdmin#2026' },
  ana: { username: 'ana.instruktor@unisport.test', password: 'DevInstructor#2026', id: 2 },
  marko: { username: 'marko.instruktor@unisport.test', password: 'DevInstructor#2026', id: 3 },
  lejla: { username: 'lejla.instruktor@unisport.test', password: 'DevInstructor#2026', id: 4 },
  user1: { username: 'korisnik1@unisport.test', password: 'DevUser#2026', id: 5 },
  user2: { username: 'korisnik2@unisport.test', password: 'DevUser#2026', id: 6 },
  user3: { username: 'korisnik3@unisport.test', password: 'DevUser#2026', id: 7 },
};

/** The app's UTC offset right now, e.g. "+01:00" (the API sets the same session time zone). */
function sarajevoOffset() {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Sarajevo', timeZoneName: 'longOffset' })
    .formatToParts(new Date()).find((p) => p.type === 'timeZoneName').value;
  return part === 'GMT' ? '+00:00' : part.replace('GMT', '');
}

export async function adminConnection(database) {
  const conn = await mysql.createConnection({ ...DB, database, multipleStatements: true, dateStrings: true, charset: 'utf8mb4' });
  // The dev seed uses CURDATE(); without this it is the server's UTC date, a day behind localDate() around midnight.
  await conn.query('SET time_zone = ?', [sarajevoOffset()]);
  return conn;
}

export async function createDatabase(name) {
  const conn = await mysql.createConnection({ ...DB, multipleStatements: true });
  await conn.query(`DROP DATABASE IF EXISTS \`${name}\``);
  await conn.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  await conn.end();
}

export async function dropDatabase(name) {
  const conn = await mysql.createConnection(DB);
  await conn.query(`DROP DATABASE IF EXISTS \`${name}\``);
  await conn.end();
}

export async function loadSqlFile(database, file) {
  const conn = await adminConnection(database);
  await conn.query(readFileSync(file, 'utf8'));
  await conn.end();
}

export function dbEnv(database) {
  return {
    DB_HOST: DB.host, DB_PORT: String(DB.port), DB_NAME: database, DB_USER: DB.user, DB_PASSWORD: DB.password, DB_SSL: '0',
  };
}

export function runMigrate(database) {
  const r = spawnSync(PHP, ['bin/migrate.php'], {
    cwd: BACKEND, encoding: 'utf8', env: { ...process.env, APP_ENV: 'testing', ...dbEnv(database) },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

/**
 * Creates a migrated, seeded database and starts the API on a free port.
 * With opts.fixture (an SQL file), that file is loaded before migrating and
 * the dev seed is skipped (e.g. an old production structure).
 */
export async function startApp(name, extraEnv = {}, opts = {}) {
  const database = `unisport_t_${name}`;
  await createDatabase(database);
  if (opts.fixture) await loadSqlFile(database, opts.fixture);
  const m = runMigrate(database);
  if (m.code !== 0) throw new Error(`migrate failed: ${m.stderr}${m.stdout}`);
  if (!opts.fixture) await loadSqlFile(database, join(BACKEND, 'database', 'seed.dev.sql'));

  const dir = join(TMP, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'storage'), { recursive: true });
  const mailLog = join(dir, 'mail.log');
  writeFileSync(mailLog, '');

  let port;
  let server;
  let serverLog = '';
  let base;
  for (let attempt = 0; attempt < 5 && !base; attempt++) {
    port = await freePort();
    serverLog = '';
    const env = serverEnv(database, dir, mailLog, port, extraEnv);
    server = spawn(PHP, [
      '-d', 'upload_max_filesize=60M', '-d', 'post_max_size=64M', '-d', 'memory_limit=384M',
      '-d', 'display_errors=0', '-d', 'log_errors=1',
      '-S', `127.0.0.1:${port}`, 'tests/router.php',
    ], { cwd: BACKEND, env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout.on('data', (d) => { serverLog += d; });
    server.stderr.on('data', (d) => { serverLog += d; });
    let exited = false;
    server.on('exit', () => { exited = true; });
    for (let i = 0; i < 200 && !exited; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`);
        if (r.ok) { base = `http://127.0.0.1:${port}`; break; }
      } catch { /* not up yet */ }
      await new Promise((res) => setTimeout(res, 100));
    }
    if (!base) server.kill('SIGKILL');
  }
  if (!base) throw new Error(`PHP server did not start: ${serverLog}`);
  const env = serverEnv(database, dir, mailLog, port, extraEnv);

  const app = {
    base,
    database,
    migrateLog: m.stdout,
    dir,
    env,
    log: () => serverLog,
    db: () => adminConnection(database),
    async query(sql, params = []) {
      const conn = await adminConnection(database);
      try {
        const [rows] = await conn.query(sql, params);
        return rows;
      } finally {
        await conn.end();
      }
    },
    /** All emails sent so far. */
    mails() {
      if (!existsSync(mailLog)) return [];
      return readFileSync(mailLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    },
    /**
     * Emails are sent after the HTTP response (src/Http/Deferred.php), so a
     * test waits for them: resolves with the matching emails once at least
     * `count` exist, or with what is there after `timeout` ms.
     */
    async waitForMails(pred = () => true, count = 1, timeout = 5000) {
      const deadline = Date.now() + timeout;
      for (;;) {
        const found = app.mails().filter(pred);
        if (found.length >= count || Date.now() > deadline) return found;
        await sleep(20);
      }
    },
    /** Emails after the first `before`, once `count` new ones have arrived (plus a short settle). */
    async mailsSince(before, count = 1, timeout = 5000) {
      await app.waitForMails(() => true, before + count, timeout);
      await sleep(150);
      return app.mails().slice(before);
    },
    /** Waits until no new email has arrived for `quietMs` (lets earlier deferred emails land). */
    async settleMails(quietMs = 250, timeout = 5000) {
      const deadline = Date.now() + timeout;
      let count = app.mails().length;
      let since = Date.now();
      while (Date.now() < deadline) {
        await sleep(25);
        const now = app.mails().length;
        if (now !== count) { count = now; since = Date.now(); } else if (Date.now() - since >= quietMs) return;
      }
    },
    /** Latest token from a link like #verify_email/token=... sent to $to (waits for it; `not` skips an older one). */
    async tokenFor(to, kind, { not = null, timeout = 5000 } = {}) {
      const deadline = Date.now() + timeout;
      for (;;) {
        const mails = app.mails().filter((m) => m.to === to).reverse();
        for (const m of mails) {
          const match = m.text.match(new RegExp(`#${kind}/token=([a-f0-9]{64})`));
          if (match && match[1] !== not) return match[1];
          if (match) break;
        }
        if (Date.now() > deadline) return null;
        await sleep(20);
      }
    },
    async stop() {
      server.kill('SIGTERM');
      await new Promise((res) => setTimeout(res, 100));
      if (!process.env.KEEP_TEST_DB) await dropDatabase(database);
    },
    async login(who) {
      const r = await app.request('POST', '/auth/login', { body: { username: who.username, password: who.password } });
      if (r.status !== 200) throw new Error(`login failed for ${who.username}: ${r.status} ${JSON.stringify(r.json)}`);
      return r.json.token;
    },
    /**
     * HTTP helper. Each call uses a random client IP (X-Forwarded-For) unless
     * opts.ip is given, so IP-based rate limits only trigger where a test
     * wants them to.
     */
    async request(method, path, opts = {}) {
      const headers = { 'X-Forwarded-For': opts.ip ?? randomIp(), ...(opts.headers ?? {}) };
      if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
      let body;
      if (opts.form) {
        body = opts.form;
      } else if (opts.rawBody !== undefined) {
        body = opts.rawBody;
        headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
      } else if (opts.body !== undefined) {
        body = JSON.stringify(opts.body);
        headers['Content-Type'] = 'application/json';
      }
      const res = await fetch(base + path, { method, headers, body, redirect: 'manual' });
      const text = await res.text();
      let json = null;
      try { json = text === '' ? null : JSON.parse(text); } catch { json = undefined; }
      return { status: res.status, headers: res.headers, text, json };
    },
  };
  return app;
}

function serverEnv(database, dir, mailLog, port, extraEnv) {
  return {
    ...process.env,
    APP_ENV: 'testing',
    APP_DEBUG: '0',
    ...dbEnv(database),
    JWT_SECRET: JWT_SECRET,
    MAIL_DRIVER: 'log',
    MAIL_LOG_PATH: mailLog,
    MAIL_ADMIN_ADDRESS: 'admin-inbox@unisport.test',
    MAIL_REPLY_TO: 'inbox@unisport.test',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_PATH: join(dir, 'storage'),
    STORAGE_PUBLIC_BASE_URL: `http://127.0.0.1:${port}/media`,
    CORS_ALLOWED_ORIGINS: ORIGIN,
    FRONTEND_URL: 'https://skiunisport.test',
    CRON_SECRET,
    TRUSTED_PROXY_HOPS: '1',
    PHP_CLI_SERVER_WORKERS: '6',
    ...extraEnv,
  };
}

const JWT_SECRET = randomBytes(32).toString('hex');

export const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/** Asks the OS for a free TCP port. */
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

export function randomIp() {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}

/** YYYY-MM-DD in Europe/Sarajevo, offset by days. */
export function localDate(offsetDays = 0) {
  const now = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sarajevo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Fields that must never appear in public responses. */
export const SECRET_FIELD_PATTERN = /password|reset|verification|token|phone|username|email/i;

export function deepKeys(value, out = []) {
  if (Array.isArray(value)) value.forEach((v) => deepKeys(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) { out.push(k); deepKeys(v, out); }
  }
  return out;
}

// 1x1 PNG and JPEG images for upload tests.
export const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
