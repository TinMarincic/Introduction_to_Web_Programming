// Migration tests: a fresh install and a production-like legacy database
// must end up with the same structure, without losing data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND, adminConnection, createDatabase, dropDatabase, loadSqlFile, runMigrate } from './lib/harness.mjs';

async function structure(database) {
  const conn = await adminConnection(database);
  const [cols] = await conn.query(
    `SELECT TABLE_NAME t, COLUMN_NAME c, COLUMN_TYPE type, IS_NULLABLE n, COLUMN_DEFAULT d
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
    assert.match(byId[2].image_url, /digitaloceanspaces/);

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

async function sha256(s) {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(s).digest('hex');
}
