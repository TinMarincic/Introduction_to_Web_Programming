// Customers' languages: users.locale (migration, how it is set), and the
// customers' emails in Bosnian or English. Staff emails stay Bosnian.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BACKEND, SEED, adminConnection, createDatabase, dropDatabase, loadSqlFile, localDate, runMigrate, startApp } from './lib/harness.mjs';

const SITE = 'https://skiunisport.test';
let app;
let admin;

before(async () => {
  app = await startApp('i18n');
  admin = await app.login(SEED.admin);
});
after(async () => { await app.stop(); });

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Mon 7 Dec 2026" for YYYY-MM-DD. */
function enDate(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** "07.12.2026." for YYYY-MM-DD. */
const bsDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}.`;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let n = 0;
const newUser = (extra = {}) => {
  n += 1;
  return { name: 'Jezik', surname: `Test${n}`, username: `jezik${n}@example.test`, password: 'Sigurna#Lozinka1', phone: `+387 63 400 ${String(100 + n)}`, ...extra };
};
const localeOf = async (email) => (await app.query('SELECT locale FROM users WHERE username = ?', [email]))[0].locale;
const lastMailTo = async (to, pred = () => true) => (await app.waitForMails((m) => m.to === to && pred(m))).at(-1);

/** No Bosnian text in an English email: no greeting, no Bosnian labels, no Bosnian-only letters outside names. */
function assertEnglish(mail, names = []) {
  let text = mail.text;
  for (const name of names) text = text.split(name).join('');
  assert.doesNotMatch(text, /Poštovani|Datum:|Cijena:|Usluga:|Vrijeme:|Škola Skijanja/, mail.text);
  assert.doesNotMatch(text, /[čćžšđČĆŽŠĐ]/, mail.text);
  assert.match(mail.text, /\n\nUnisport Ski School$/, 'English signature');
  assert.doesNotMatch(mail.html, /Poštovani|<hr>/);
  assert.match(mail.html, /<strong>Unisport Ski School<\/strong>/);
}

/* ---------- migration ---------- */

test('migration: users.locale is added to an existing production database, every account Bosnian; running it again changes nothing', async () => {
  const db = 'unisport_t_i18n_mig';
  await createDatabase(db);
  let conn;
  try {
    await loadSqlFile(db, join(BACKEND, 'tests', 'fixtures', 'legacy-structure-2026.sql'));
    let r = runMigrate(db);
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /applying 2026_12_07_000001_users_locale\nadded users\.locale/);
    conn = await adminConnection(db);
    const [[col]] = await conn.query(
      "SELECT COLUMN_TYPE t, IS_NULLABLE n, COLUMN_DEFAULT d FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'locale'");
    assert.deepEqual(col, { t: "enum('bs','en')", n: 'NO', d: 'bs' });
    const [rows] = await conn.query('SELECT locale, COUNT(*) c FROM users GROUP BY locale');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].locale, 'bs');
    assert.ok(rows[0].c > 0);

    r = runMigrate(db);
    assert.equal(r.stdout.trim(), 'Database is up to date.');
    // As after an interrupted run: the version is not recorded, the column is there.
    await conn.query("UPDATE users SET locale = 'en' WHERE id = (SELECT id FROM (SELECT MIN(id) id FROM users) x)");
    await conn.query("DELETE FROM schema_migrations WHERE version = '2026_12_07_000001_users_locale'");
    r = runMigrate(db);
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /added users\.locale/);
    const [[{ en }]] = await conn.query("SELECT COUNT(*) en FROM users WHERE locale = 'en'");
    assert.equal(en, 1, 'data untouched by the re-run');
    await assert.rejects(conn.query("UPDATE users SET locale = 'de' WHERE id = 1"), 'only bs and en (strict mode)');
  } finally {
    if (conn) await conn.end();
    await dropDatabase(db);
  }
});

/* ---------- registration, verification, password reset ---------- */

test('register on the English site: locale en, English verification email with the /en/ link, and the token works', async () => {
  const u = newUser({ lang: 'en' });
  const r = await app.request('POST', '/auth/register', { body: u });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.message, 'Registracija uspješna! Provjerite email i potvrdite svoju adresu.', 'API messages stay Bosnian');
  assert.equal(await localeOf(u.username), 'en');

  const mail = await lastMailTo(u.username);
  assert.equal(mail.subject, 'Verify your email address');
  assert.match(mail.text, /^Dear Jezik,\n\nPlease click the link below to verify your email address:\nhttps:\/\/skiunisport\.test\/en\/#verify_email\/token=[a-f0-9]{64}\n\nThe link is valid for 48 hours\./);
  assert.match(mail.html, /<a href="https:\/\/skiunisport\.test\/en\/#verify_email\/token=[a-f0-9]{64}">/);
  assert.doesNotMatch(mail.text, /skiunisport\.test\/#/, 'no Bosnian link');
  assertEnglish(mail, ['Jezik']);

  const token = await app.tokenFor(u.username, 'verify_email');
  assert.equal((await app.request('POST', '/auth/verify-email', { body: { token } })).status, 200);
  assert.ok(await app.login(u));
});

test('register without lang (older pages) or with an unknown lang: Bosnian, exactly as before', async () => {
  for (const extra of [{}, { lang: 'bs' }, { lang: 'fr' }, { lang: 'EN' }, { lang: 7 }, { lang: ['en'] }, { lang: null }, { lang: '' }]) {
    const u = newUser(extra);
    const r = await app.request('POST', '/auth/register', { body: u });
    assert.equal(r.status, 201, `${JSON.stringify(extra)}: ${JSON.stringify(r.json)}`);
    assert.equal(await localeOf(u.username), 'bs', JSON.stringify(extra));
    const mail = await lastMailTo(u.username);
    assert.equal(mail.subject, 'Potvrdite vašu email adresu / Verify your email address');
    assert.match(mail.text, /^Poštovani\/Poštovana Jezik,\n\nMolimo vas da kliknete na link kako biste potvrdili svoju email adresu:\nhttps:\/\/skiunisport\.test\/#verify_email\/token=/);
    // Below the Bosnian text the same in English, with the English page's link (same token).
    assert.match(mail.text, /\n\nDear Jezik,\n\nPlease click the link below .*\nhttps:\/\/skiunisport\.test\/en\/#verify_email\/token=[a-f0-9]{64}\n/s);
    assert.match(mail.text, /\n\nUnisport Škola Skijanja$/);
    assert.match(mail.html, /<hr>/);
  }
});

test('an address that already has an account: the notice is in the language of the page', async () => {
  const u = newUser();
  assert.equal((await app.request('POST', '/auth/register', { body: u })).status, 201);
  await app.settleMails();
  const r = await app.request('POST', '/auth/register', { body: { ...u, phone: '+387 63 499 999', lang: 'en' } });
  assert.equal(r.status, 201);
  const notice = await lastMailTo(u.username, (m) => /forgot_password/.test(m.text));
  assert.equal(notice.subject, 'You already have an account');
  assert.ok(notice.text.includes(`${SITE}/en/#forgot_password`), notice.text);
  assert.doesNotMatch(notice.text, /token=/);
  assertEnglish(notice, ['Jezik']);
  assert.equal(await localeOf(u.username), 'bs', 'a request without a token never changes the locale');
});

test('forgot-password with lang=en for a Bosnian account: English email with the /en/ reset link (same encoding); locale unchanged', async () => {
  const email = SEED.user3.username;
  assert.equal(await localeOf(email), 'bs');
  const r = await app.request('POST', '/auth/forgot-password', { body: { email, lang: 'en' } });
  assert.equal(r.status, 200);
  const mail = await lastMailTo(email, (m) => /reset_password/.test(m.text));
  assert.equal(mail.subject, 'Password reset - Unisport');
  const token = mail.text.match(/#reset_password\/token=([a-f0-9]{64})/)[1];
  const link = `${SITE}/en/#reset_password/token=${token}&email=korisnik3%40unisport.test`;
  assert.ok(mail.text.includes(link), mail.text);
  assert.ok(mail.html.includes(link.replace('&', '&amp;')));
  assert.match(mail.text, /The link expires in 1 hour and can only be used once\./);
  assertEnglish(mail, ['Korisnik']);
  assert.equal(await localeOf(email), 'bs');
  const ok = await app.request('POST', '/auth/reset-password', { body: { token, password: 'NovaLozinka#2026' } });
  assert.equal(ok.status, 200, 'the token from the English link works');
});

test('forgot-password and resend-verification without lang use the stored locale', async () => {
  // An English account asks without lang (an older page): English.
  const u = newUser({ lang: 'en' });
  assert.equal((await app.request('POST', '/auth/register', { body: u })).status, 201);
  await app.settleMails();
  let before = app.mails().length;
  let r = await app.request('POST', '/auth/resend-verification', { body: { email: u.username } });
  assert.equal(r.status, 200);
  const [verify] = (await app.mailsSince(before, 1)).filter((m) => m.to === u.username);
  assert.equal(verify.subject, 'Verify your email address');
  assert.ok(verify.text.includes(`${SITE}/en/#verify_email/token=`));

  // A Bosnian account (the seed) asks without lang: Bosnian.
  const email = SEED.user2.username;
  await app.settleMails();
  before = app.mails().length;
  r = await app.request('POST', '/auth/forgot-password', { body: { email } });
  assert.equal(r.status, 200);
  let [mail] = (await app.mailsSince(before, 1)).filter((m) => m.to === email);
  assert.equal(mail.subject, 'Resetovanje lozinke - Unisport / Password reset - Unisport');
  assert.ok(mail.text.startsWith('Poštovani/Poštovana Korisnik,'));
  assert.ok(mail.text.includes(`${SITE}/#reset_password/token=`));

  // Resend for an unverified Bosnian account, from the English page.
  const b = newUser();
  assert.equal((await app.request('POST', '/auth/register', { body: b })).status, 201);
  await app.settleMails();
  before = app.mails().length;
  r = await app.request('POST', '/auth/resend-verification', { body: { email: b.username, lang: 'en' } });
  assert.equal(r.status, 200);
  [mail] = (await app.mailsSince(before, 1)).filter((m) => m.to === b.username);
  assert.equal(mail.subject, 'Verify your email address');
  assert.equal(await localeOf(b.username), 'bs');
});

/* ---------- bookings ---------- */

test('booking from the English site: locale becomes en; English confirmation with English date, service name and price; the instructor\'s email stays Bosnian', async () => {
  const token = await app.login(SEED.user1);
  const date = localDate(5);
  await app.settleMails();
  const before = app.mails().length;
  const r = await app.request('POST', '/bookings', { token, body: { instructor_id: SEED.ana.id, service_id: 1, date, start_time: '10:00', num_of_hours: 2, lang: 'en' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.message, 'Rezervacija je uspješno napravljena.');
  assert.equal(await localeOf(SEED.user1.username), 'en');
  const sent = await app.mailsSince(before, 2);
  const mail = sent.find((m) => m.to === SEED.user1.username);
  const instructor = sent.find((m) => m.to === SEED.ana.username);
  assert.equal(mail.subject, `Booking confirmed – ${enDate(date)} 10:00–12:00`);
  for (const line of [`Date: ${enDate(date)}`, 'Time: 10:00–12:00', 'Instructor: Ana Primjer', 'Service: 1 to 1', 'Price: 120 KM (60 KM × 2 h)',
    'Your booking is confirmed:', 'If you cannot come, please cancel the booking on the website (Your bookings).']) {
    assert.ok(mail.text.includes(line), `${line}\n${mail.text}`);
  }
  assert.match(mail.html, /<p><strong>Service:<\/strong> 1 to 1<\/p>/);
  assertEnglish(mail, ['Korisnik Jedan']);
  assert.match(instructor.text, /Imate novu rezervaciju\./);
  assert.match(instructor.text, new RegExp(`Datum: ${escape(bsDate(date))}`));
  assert.doesNotMatch(instructor.text, /Dear|Date:/);
});

test('a booking without lang keeps the stored locale; lang=bs switches back to Bosnian', async () => {
  const token = await app.login(SEED.user1); // locale en from the previous test
  assert.equal(await localeOf(SEED.user1.username), 'en');
  await app.settleMails();
  let before = app.mails().length;
  let r = await app.request('POST', '/bookings', { token, body: { instructor_id: SEED.marko.id, service_id: 2, date: localDate(6), start_time: '09:00', num_of_hours: 1 } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  let mail = (await app.mailsSince(before, 2)).find((m) => m.to === SEED.user1.username);
  assert.match(mail.subject, /^Booking confirmed – /);
  assert.ok(mail.text.includes('Service: 1 to 2'));
  assert.equal(await localeOf(SEED.user1.username), 'en');

  await app.settleMails();
  before = app.mails().length;
  r = await app.request('POST', '/bookings', { token, body: { instructor_id: SEED.marko.id, service_id: 2, date: localDate(6), start_time: '11:00', num_of_hours: 1, lang: 'bs' } });
  assert.equal(r.status, 201);
  mail = (await app.mailsSince(before, 2)).find((m) => m.to === SEED.user1.username);
  assert.equal(mail.subject, `Rezervacija potvrđena / Booking confirmed – ${bsDate(localDate(6))} 11:00–12:00`);
  assert.ok(mail.text.includes('Usluga: 1 na 2'));
  assert.ok(mail.text.includes('Service: 1 to 2'), 'the English part below maps the service too');
  assert.equal(await localeOf(SEED.user1.username), 'bs');
});

test('ski-school sign-up from the English site: English confirmation (week dates, level, price); the school inbox copy stays Bosnian', async () => {
  const token = await app.login(SEED.user2);
  const week = (await app.request('GET', '/ski-school/weeks')).json.find((w) => w.start_date === '2027-01-04');
  assert.ok(week, 'seeded week 4–8 January 2027');
  await app.settleMails();
  const before = app.mails().length;
  const r = await app.request('POST', '/bookings/ski-school', { token, body: {
    week_id: week.id, first_name: 'Mia', last_name: 'Engleska', phone_number: '+387 61 222 444', date_of_birth: '2016-03-04',
    ski_level: 'napredni', is_vegetarian: 0, lang: 'en' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const sent = await app.mailsSince(before, 2);
  const parent = sent.find((m) => m.to === SEED.user2.username);
  const inbox = sent.find((m) => m.to === 'admin-inbox@unisport.test');
  assert.equal(parent.subject, 'Ski-school sign-up – Mia Engleska');
  for (const line of ['We have received your ski-school sign-up:', 'Participant: Mia Engleska', 'Week: 4–8 January 2027', 'Level: advanced', 'Price: 630 KM']) {
    assert.ok(parent.text.includes(line), `${line}\n${parent.text}`);
  }
  assertEnglish(parent, ['Korisnik Dva']);
  assert.match(inbox.subject, /^Nova prijava za ski školu – Mia Engleska/);
  assert.match(inbox.text, /Nivo: napredni/);
  assert.equal(await localeOf(SEED.user2.username), 'en');
});

/* ---------- cancellations ---------- */

test('the admin cancels: the customer is told in their language (English and Bosnian), the instructor in Bosnian', async () => {
  // user2 is English now (previous test); user3 Bosnian.
  const t2 = await app.login(SEED.user2);
  const date = localDate(7);
  const b = await app.request('POST', '/bookings', { token: t2, body: { instructor_id: SEED.lejla.id, service_id: 3, date, start_time: '13:00', num_of_hours: 1 } });
  assert.equal(b.status, 201, JSON.stringify(b.json));
  await app.settleMails();
  let before = app.mails().length;
  assert.equal((await app.request('DELETE', `/bookings/${b.json.booking_id}`, { token: admin })).status, 200);
  let sent = await app.mailsSince(before, 2);
  const customer = sent.find((m) => m.to === SEED.user2.username);
  const instructor = sent.find((m) => m.to === SEED.lejla.username);
  assert.equal(customer.subject, 'Your booking was cancelled');
  assert.ok(customer.text.includes(`We are sorry, but your booking for ${enDate(date)}, 13:00 has been cancelled.`), customer.text);
  assert.match(customer.html, new RegExp(`<strong>${escape(enDate(date))}, 13:00</strong>`));
  assertEnglish(customer, ['Korisnik Dva']);
  assert.match(instructor.text, /je otkazao rezervaciju/);

  // The English customer's ski-school sign-up: the week in English.
  const signup = (await app.query("SELECT id FROM bookings WHERE user_id = ? AND first_name = 'Mia'", [SEED.user2.id]))[0].id;
  await app.settleMails();
  before = app.mails().length;
  assert.equal((await app.request('DELETE', `/bookings/${signup}`, { token: admin })).status, 200);
  const [school] = (await app.mailsSince(before, 1)).filter((m) => m.to === SEED.user2.username);
  assert.ok(school.text.includes('your booking for Ski school, 4–8 January 2027 has been cancelled.'), school.text);

  // A Bosnian customer: Bosnian first, as before.
  const t3 = await app.login({ ...SEED.user3, password: 'NovaLozinka#2026' }); // reset earlier in this file
  const b3 = await app.request('POST', '/bookings', { token: t3, body: { instructor_id: SEED.lejla.id, service_id: 1, date, start_time: '14:00', num_of_hours: 1 } });
  assert.equal(b3.status, 201);
  await app.settleMails();
  before = app.mails().length;
  assert.equal((await app.request('DELETE', `/bookings/${b3.json.booking_id}`, { token: admin })).status, 200);
  sent = await app.mailsSince(before, 2);
  const bs = sent.find((m) => m.to === SEED.user3.username);
  assert.equal(bs.subject, 'Vaša rezervacija je otkazana / Your booking was cancelled');
  assert.ok(bs.text.startsWith(`Poštovani/Poštovana Korisnik Tri,\n\nIzvinjavamo se, ali vaša rezervacija za termin ${bsDate(date)} 14:00 je otkazana.`), bs.text);
});

test('range cancellation (closed days): each customer in their language, link to their booking page; instructors in Bosnian', async () => {
  const date = localDate(9);
  const tEn = await app.login(SEED.user2); // en
  const tBs = await app.login({ ...SEED.user3, password: 'NovaLozinka#2026' }); // bs
  assert.equal((await app.request('POST', '/bookings', { token: tEn, body: { instructor_id: SEED.ana.id, service_id: 1, date, start_time: '09:00', num_of_hours: 1 } })).status, 201);
  assert.equal((await app.request('POST', '/bookings', { token: tBs, body: { instructor_id: SEED.marko.id, service_id: 1, date, start_time: '09:00', num_of_hours: 1 } })).status, 201);
  await app.settleMails();
  const before = app.mails().length;
  const r = await app.request('DELETE', '/admin/bookings/range', { token: admin, body: { start_date: date, end_date: date } });
  assert.equal(r.status, 200);
  assert.equal(r.json.cancelled, 2);
  const sent = await app.mailsSince(before, 4);
  const en = sent.find((m) => m.to === SEED.user2.username);
  const bs = sent.find((m) => m.to === SEED.user3.username);
  assert.equal(en.subject, 'School closed – booking cancelled');
  assert.ok(en.text.includes(`Unfortunately the ski school is closed on ${enDate(date)}, so your booking for ${enDate(date)}, 09:00 (instructor: Ana Primjer) has been cancelled.`), en.text);
  assert.ok(en.text.includes(`We apologise for the inconvenience. You can book a new lesson here:\n${SITE}/en/#booking`));
  assertEnglish(en, ['Korisnik Dva']);
  assert.equal(bs.subject, 'Škola ne radi – rezervacija otkazana / School closed – booking cancelled');
  assert.ok(bs.text.includes(`škola skijanja ne radi na dan ${bsDate(date)}, pa je vaša rezervacija za termin ${bsDate(date)} 09:00 (instruktor: Marko Uzorak) otkazana.`), bs.text);
  assert.ok(bs.text.includes(`${SITE}/#booking`));
  for (const who of [SEED.ana.username, SEED.marko.username]) {
    const m = sent.find((x) => x.to === who);
    assert.match(m.subject, /^Škola ne radi .* – čas otkazan$/);
    assert.doesNotMatch(m.text, /Dear|closed/);
  }
  // Undo the closed day for the other tests.
  assert.equal((await app.request('DELETE', `/admin/blocked-dates/${date}`, { token: admin })).status, 200);
});

/* ---------- staff, contact, nothing new exposed ---------- */

test('staff accounts stay Bosnian; the contact form sets the customer\'s locale and the school\'s copy says it came from the English site', async () => {
  const before0 = app.mails().length;
  const r = await app.request('POST', '/bookings', { token: admin, body: { instructor_id: SEED.ana.id, service_id: 1, date: localDate(10), start_time: '15:00', num_of_hours: 1, lang: 'en', participant_first_name: 'Telefon', participant_last_name: 'Gost' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  await app.mailsSince(before0, 1);
  assert.equal(await localeOf(SEED.admin.username), 'bs');

  const t3 = await app.login({ ...SEED.user3, password: 'NovaLozinka#2026' });
  await app.settleMails();
  const before = app.mails().length;
  const c = await app.request('POST', '/contact', { token: t3, body: { subject: 'Lessons', message: 'Hello', lang: 'en' } });
  assert.equal(c.status, 200);
  assert.equal(c.json.message, 'Poruka je uspješno poslana.');
  const [inbox] = (await app.mailsSince(before, 1)).filter((m) => m.to === 'admin-inbox@unisport.test');
  assert.match(inbox.text, /^Poruka od Korisnik Tri \(korisnik3@unisport\.test\)\nPoslano s engleske verzije stranice\.\n\nHello\n$/);
  assert.equal(await localeOf(SEED.user3.username), 'en');

  // Without lang: no note, locale unchanged.
  await app.settleMails();
  const before2 = app.mails().length;
  assert.equal((await app.request('POST', '/contact', { token: t3, body: { subject: 'Pitanje', message: 'Zdravo' } })).status, 200);
  const [inbox2] = (await app.mailsSince(before2, 1)).filter((m) => m.to === 'admin-inbox@unisport.test');
  assert.doesNotMatch(inbox2.text, /engleske/);
  assert.equal(await localeOf(SEED.user3.username), 'en');

  // The locale is not part of any response.
  const me = await app.request('GET', '/me', { token: t3 });
  assert.equal(me.status, 200);
  assert.ok(!('locale' in me.json) && !me.text.includes('"en"'), me.text);
  const mine = await app.request('GET', '/me/bookings', { token: t3 });
  assert.doesNotMatch(mine.text, /locale/);
});
