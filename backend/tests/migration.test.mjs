// Migration tests: a fresh install and a production-like legacy database
// must end up with the same structure, without losing data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BACKEND, SEED, adminConnection, createDatabase, dropDatabase, loadSqlFile, localDate, runMigrate, startApp } from './lib/harness.mjs';

const PROD_FIXTURE = join(BACKEND, 'tests', 'fixtures', 'legacy-structure-2026.sql');

async function structure(database) {
  const conn = await adminConnection(database);
  const [cols] = await conn.query(
    `SELECT TABLE_NAME t, COLUMN_NAME c, COLUMN_TYPE type, IS_NULLABLE n, COLUMN_DEFAULT d, COLLATION_NAME coll
     FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, COLUMN_NAME`, [database]);
  const [idx] = await conn.query(
    `SELECT TABLE_NAME t, INDEX_NAME i, NON_UNIQUE u, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) cols
     FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE ORDER BY 1, 2`, [database]);
  const [fks] = await conn.query(
    `SELECT k.TABLE_NAME t, k.CONSTRAINT_NAME name, k.COLUMN_NAME c, k.REFERENCED_TABLE_NAME rt, k.REFERENCED_COLUMN_NAME rc, r.DELETE_RULE del
     FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r
       ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
     WHERE k.TABLE_SCHEMA = ? ORDER BY 1, 2`, [database]);
  const [tables] = await conn.query(
    `SELECT TABLE_NAME t, TABLE_COLLATION coll FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY 1`, [database]);
  await conn.end();
  return { cols, idx, fks, tables };
}

test('fresh install and legacy upgrade produce identical structure; data preserved', async () => {
  const fresh = 'unisport_t_mig_fresh';
  const legacy = 'unisport_t_mig_legacy';
  await createDatabase(fresh);
  await createDatabase(legacy);
  try {
    let r = runMigrate(fresh);
    assert.equal(r.code, 0, r.stderr);

    await loadSqlFile(legacy, join(BACKEND, 'tests', 'fixtures', 'legacy-schema.sql'));
    r = runMigrate(legacy);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /hashed 1 pending verification tokens/);
    assert.match(r.stdout, /hashed 1 pending reset tokens/);
    assert.match(r.stdout, /removed 1 duplicate availability rows/);
    assert.match(r.stdout, /converted 3 placeholder blocker bookings/);
    assert.match(r.stdout, /linked 2 ski-school bookings/);
    assert.match(r.stdout, /marked 1 services as ski_school/);
    assert.match(r.stdout, /set status 'confirmed' on 2 bookings that had none/);
    assert.match(r.stdout, /added unique index on users\.username/);
    assert.match(r.stdout, /renamed unique index users\.phone to uniq_users_phone/);
    assert.doesNotMatch(r.stdout, /KEPT|WARNING/);

    const a = await structure(fresh);
    const b = await structure(legacy);
    assert.deepEqual(b.tables, a.tables, 'tables and collations');
    assert.deepEqual(b.cols, a.cols, 'columns');
    assert.deepEqual(b.idx, a.idx, 'indexes');
    assert.deepEqual(b.fks, a.fks, 'foreign keys');

    // Re-running is a no-op.
    r = runMigrate(legacy);
    assert.equal(r.code, 0);
    assert.match(r.stdout, /up to date/);

    // Interrupted-run safety: forget the version and apply again.
    const conn = await adminConnection(legacy);
    await conn.query('DELETE FROM schema_migrations');
    await conn.end();
    r = runMigrate(legacy);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual((await structure(legacy)).cols, a.cols);

    // Data checks.
    const db = await adminConnection(legacy);
    const [users] = await db.query('SELECT id, email_verified, verification_token_hash, reset_token_hash, is_system, image_url FROM users ORDER BY id');
    const byId = Object.fromEntries(users.map((u) => [u.id, u]));
    assert.equal(byId[5].verification_token_hash, (await sha256('b'.repeat(64))));
    assert.equal(byId[4].reset_token_hash, (await sha256('a'.repeat(64))));
    assert.equal(byId[5].email_verified, 0);
    assert.equal(byId[7].email_verified, 0, 'NULL email_verified stays unverified (old code treated NULL as unverified)');
    assert.equal(byId[1].email_verified, 1);
    assert.equal(byId[6].is_system, 1);
    assert.equal(byId[2].image_url, null, 'photo in the deleted Spaces bucket is cleared');

    const [blocked] = await db.query("SELECT DATE_FORMAT(date, '%Y-%m-%d') d FROM blocked_dates ORDER BY date");
    assert.deepEqual(blocked.map((x) => x.d), ['2026-02-01', '2026-02-02']);
    const [bookings] = await db.query('SELECT id, ski_school_week_id, week, is_vegetarian, status FROM bookings ORDER BY id');
    assert.deepEqual(bookings.map((x) => x.id), [1, 2, 3, 7]);
    // Old ski-school sign-ups had no status; they count as confirmed now (and NULL is no longer possible).
    assert.deepEqual(bookings.map((x) => x.status), ['confirmed', 'confirmed', 'confirmed', 'confirmed']);
    const [[statusCol]] = await db.query("SELECT IS_NULLABLE n, COLUMN_DEFAULT d FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bookings' AND COLUMN_NAME = 'status'");
    assert.deepEqual(statusCol, { n: 'NO', d: 'confirmed' });
    const [weeks] = await db.query('SELECT id, code FROM ski_school_weeks');
    const weekId = Object.fromEntries(weeks.map((w) => [w.code, w.id]));
    assert.equal(bookings[1].ski_school_week_id, weekId.sedmica_1);
    assert.equal(bookings[2].ski_school_week_id, weekId.sedmica_2);
    assert.equal(bookings[2].is_vegetarian, 0);
    assert.equal(bookings[1].is_vegetarian, 1);

    // Deleting a reviewed booking now works (FK ON DELETE SET NULL).
    await db.query('DELETE FROM bookings WHERE id = 1');
    const [reviews] = await db.query('SELECT id, booking_id FROM reviews ORDER BY id');
    assert.equal(reviews[0].booking_id, null);

    const [avail] = await db.query('SELECT id FROM availabilitycalendar ORDER BY id');
    assert.deepEqual(avail.map((x) => x.id), [2, 3], 'newest duplicate kept');
    await db.end();

    // schema.sql in the repository matches a fresh migration.
    const schema = readFileSync(join(BACKEND, 'database', 'schema.sql'), 'utf8');
    for (const { t } of a.tables) {
      assert.ok(schema.includes(`CREATE TABLE \`${t}\``), `schema.sql contains ${t}`);
    }
    for (const col of a.cols) {
      assert.ok(schema.includes(`\`${col.c}\` ${col.type}`), `schema.sql has ${col.t}.${col.c} ${col.type}`);
    }
  } finally {
    await dropDatabase(fresh);
    await dropDatabase(legacy);
  }
});

test('legacy columns with data are kept; duplicate emails block the unique index with a warning on every run until fixed', async () => {
  const legacy = 'unisport_t_mig_legacy2';
  await createDatabase(legacy);
  try {
    await loadSqlFile(legacy, join(BACKEND, 'tests', 'fixtures', 'legacy-schema.sql'));
    const conn = await adminConnection(legacy);
    await conn.query("UPDATE bookings SET other = 'stara napomena' WHERE id = 2");
    await conn.query("INSERT INTO users (id, name, username, role) VALUES (20, 'Dupli', 'UMA@legacy.test', 'user')");
    // A copy without the unique phone index and with a shared number.
    await conn.query('ALTER TABLE users DROP INDEX phone');
    await conn.query("UPDATE users SET phone = '061000003' WHERE id = 7");
    await conn.end();

    const r = runMigrate(legacy);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /KEPT legacy column bookings\.other: 1 rows contain data/);
    assert.match(r.stdout, /WARNING: 1 email addresses are used by more than one account/);
    assert.match(r.stdout, /WARNING: 1 phone numbers are used by more than one account/);
    assert.match(r.stdout, /WARNING: {3}2 accounts: ids 3,7/);
    assert.doesNotMatch(r.stdout, /061000003/, 'phone numbers are not printed');

    const db = await adminConnection(legacy);
    const [[other]] = await db.query("SELECT other FROM bookings WHERE id = 2");
    assert.equal(other.other, 'stara napomena');
    const [idx] = await db.query("SHOW INDEX FROM users WHERE Key_name = 'uniq_users_username'");
    assert.equal(idx.length, 0);
    const [[count]] = await db.query("SELECT COUNT(*) n FROM users WHERE username IN ('uma@legacy.test')");
    assert.equal(count.n, 2, 'duplicate accounts are not deleted');

    // The check is not recorded as done: every run repeats the warning,
    // naming the addresses and accounts, until someone resolves them.
    let again = runMigrate(legacy);
    assert.equal(again.code, 0);
    assert.match(again.stdout, /up to date/);
    assert.match(again.stdout, /WARNING: 1 email addresses are used by more than one account/);
    assert.match(again.stdout, /WARNING: {3}uma@legacy\.test \(2 accounts: ids 4,20\)/);

    // Once resolved, the next run adds the indexes; later runs stay quiet.
    await db.query("UPDATE users SET username = 'uma.stari@legacy.test' WHERE id = 20");
    await db.query("UPDATE users SET phone = '061000077' WHERE id = 7");
    again = runMigrate(legacy);
    assert.equal(again.code, 0, again.stderr);
    assert.match(again.stdout, /added unique index on users\.username/);
    assert.match(again.stdout, /added unique index on users\.phone/);
    assert.doesNotMatch(again.stdout, /WARNING/);
    const [idx2] = await db.query("SHOW INDEX FROM users WHERE Key_name = 'uniq_users_username'");
    assert.equal(idx2.length, 1);
    again = runMigrate(legacy);
    assert.equal(again.stdout.trim(), 'Database is up to date.');
    await db.end();
  } finally {
    await dropDatabase(legacy);
  }
});

test('the real 2025/26 production structure upgrades to exactly the fresh schema', async () => {
  const fresh = 'unisport_t_mig_fresh2';
  const prod = 'unisport_t_mig_prod';
  await createDatabase(fresh);
  await createDatabase(prod);
  let db;
  try {
    assert.equal(runMigrate(fresh).code, 0);
    await loadSqlFile(prod, PROD_FIXTURE);
    let r = runMigrate(prod);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    for (const line of [
      /marked 2 services as ski_school/,
      /linked 2 ski-school bookings to their week/,
      /set status 'confirmed' on 2 bookings that had none/,
      /dropped foreign key bookings\.bookings_ibfk_2 \(ON DELETE CASCADE\)/,
      /dropped redundant index bookings\.bookings_ibfk_2/,
      /dropped foreign key availabilitycalendar\.availabilitycalendar_ibfk_1 \(ON DELETE CASCADE\)/,
      /dropped redundant index availabilitycalendar\.availabilitycalendar_ibfk_1/,
      /instructor photos: 2 moved to assets\/img\/team\/, 1 cleared \(deleted Spaces bucket\), 1 cleared \(empty\), 1 cleared \(unusable file name\)/,
      /ski-school services: 1 set to level početnik, 1 to napredni/,
      /added unique index on users\.username/,
      /renamed unique index users\.phone to uniq_users_phone/,
      /modified reviews\.note: text NULL DEFAULT NULL -> VARCHAR\(1000\)/,
    ]) assert.match(r.stdout, line);
    assert.doesNotMatch(r.stdout, /KEPT|WARNING/);
    assert.doesNotMatch(r.stdout, /Ina|Žana|Primjer/, 'no names in the log');

    const a = await structure(fresh);
    const b = await structure(prod);
    assert.deepEqual(b.tables, a.tables, 'tables and collations');
    assert.deepEqual(b.cols, a.cols, 'columns (type, nullability, default, collation)');
    assert.deepEqual(b.idx, a.idx, 'indexes');
    assert.deepEqual(b.fks, a.fks, 'foreign keys and delete rules');

    r = runMigrate(prod);
    assert.equal(r.stdout.trim(), 'Database is up to date.');

    db = await adminConnection(prod);
    const [users] = await db.query('SELECT id, image_url, email_verified FROM users ORDER BY id');
    assert.deepEqual(users.map((u) => u.image_url), [
      null, 'assets/img/team/Ina Primjer U1.jpg', 'assets/img/team/Žana Test.jpg', null, null, null, null, null, null,
    ]);
    const [services] = await db.query('SELECT id, category, ski_level, price FROM services ORDER BY id');
    assert.deepEqual(services.map((x) => [x.id, x.category, x.ski_level]), [
      [4, 'ski_school', 'početnik'], [5, 'ski_school', 'napredni'], [82, 'private_instruction', null], [83, 'private_instruction', null],
    ]);
    const [bookings] = await db.query(
      'SELECT b.id, b.status, b.service_id, w.code FROM bookings b JOIN ski_school_weeks w ON w.id = b.ski_school_week_id ORDER BY b.id');
    assert.deepEqual(bookings.map((x) => [x.id, x.status, x.service_id, x.code]), [[1, 'confirmed', 4, 'sedmica_1'], [2, 'confirmed', 4, 'sedmica_2']],
      'historical bookings keep service 4');
    const [reviews] = await db.query('SELECT id, booking_id, note FROM reviews ORDER BY id');
    assert.deepEqual(reviews.map((x) => x.note), ['Odlično!', 'Djeca su zadovoljna.']);
    const [weeks] = await db.query('SELECT code, label FROM ski_school_weeks ORDER BY start_date');
    assert.deepEqual(weeks.map((w) => w.label), [
      '5.–9. januar 2026.', '12.–16. januar 2026.', '19.–23. januar 2026.', '26.–30. januar 2026.',
      '4.–8. januar 2027.', '11.–15. januar 2027.', '18.–22. januar 2027.', '25.–29. januar 2027.',
    ]);
  } finally {
    if (db) await db.end();
    await dropDatabase(fresh);
    await dropDatabase(prod);
  }
});

test('review notes longer than 1000 characters keep the TEXT column', async () => {
  const prod = 'unisport_t_mig_prod_text';
  await createDatabase(prod);
  try {
    await loadSqlFile(prod, PROD_FIXTURE);
    const conn = await adminConnection(prod);
    await conn.query('UPDATE reviews SET note = ? WHERE id = 2', ['š'.repeat(1001)]);
    await conn.end();
    const r = runMigrate(prod);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /KEPT reviews\.note as text: existing data up to 1001 chars exceeds target varchar\(1000\)/);
    const db = await adminConnection(prod);
    const [[col]] = await db.query("SELECT DATA_TYPE t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reviews' AND COLUMN_NAME = 'note'");
    const [[note]] = await db.query('SELECT CHAR_LENGTH(note) n FROM reviews WHERE id = 2');
    await db.end();
    assert.equal(col.t, 'text');
    assert.equal(note.n, 1001, 'nothing truncated');
  } finally {
    await dropDatabase(prod);
  }
});

test('the API on an upgraded production database: unique phones, ski-school levels, instructor photos', async () => {
  const app = await startApp('mig_prod_api', {}, { fixture: PROD_FIXTURE });
  try {
    const reg = (n, phone) => app.request('POST', '/auth/register', {
      body: { name: 'Novi', surname: `Roditelj${n}`, username: `novi${n}@prod.test`, password: 'Sigurna#Lozinka1', phone } });
    for (const phone of ['061200001', '061 200 001', '+38761200002']) {
      const r = await reg(1, phone);
      assert.equal(r.status, 409, phone);
      assert.equal(r.json.code, 'phone_taken');
    }
    assert.equal((await reg(1, '061300001')).status, 201);
    assert.equal((await reg(2, '061300002')).status, 201);

    const services = (await app.request('GET', '/api/services')).json;
    assert.deepEqual(services.filter((x) => x.category === 'ski_school').map((x) => [x.id, x.ski_level, x.price]), [[4, 'početnik', 560], [5, 'napredni', 630]]);

    const photos = Object.fromEntries((await app.request('GET', '/instructors')).json.map((i) => [i.id, i.image_url]));
    assert.equal(photos[2], 'assets/img/team/Ina Primjer U1.jpg');
    assert.equal(photos[3], 'assets/img/team/Žana Test.jpg');
    assert.equal(photos[4], null);

    const hash = spawnSync(process.env.TEST_PHP ?? 'php', ['-r', 'echo password_hash($argv[1], PASSWORD_DEFAULT);', 'Roditelj#2026'], { encoding: 'utf8' }).stdout;
    await app.query('UPDATE users SET password = ? WHERE id = 8', [hash]);
    const token = await app.login({ username: 'roditelj1@prod.test', password: 'Roditelj#2026' });
    const week = await app.query("INSERT INTO ski_school_weeks (code, label, start_date, end_date, capacity, is_active) VALUES ('t1', 'Test', ?, ?, 20, 1)", [localDate(40), localDate(44)]);
    const child = (level) => ({ week_id: week.insertId, first_name: level === 'napredni' ? 'Mali' : 'Mala', last_name: 'Skijaš', phone_number: '+387 61 222 333', date_of_birth: '2016-03-04', ski_level: level, is_vegetarian: 0 });
    for (const [level, serviceId] of [['napredni', 5], ['početnik', 4]]) {
      const r = await app.request('POST', '/bookings/ski-school', { token, body: child(level) });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      assert.equal((await app.query('SELECT service_id FROM bookings WHERE id = ?', [r.json.booking_id]))[0].service_id, serviceId, level);
    }
    assert.ok(SEED.admin); // the dev seed is not loaded here
    assert.equal((await app.query("SELECT COUNT(*) n FROM users WHERE username = ?", [SEED.admin.username]))[0].n, 0);
  } finally {
    await app.stop();
  }
});

async function sha256(s) {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(s).digest('hex');
}
