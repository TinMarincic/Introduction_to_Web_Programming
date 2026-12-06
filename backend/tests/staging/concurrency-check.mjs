#!/usr/bin/env node
// Concurrency check against a DEPLOYED API (staging), e.g. Render + TiDB.
//
// The local test suite runs on MySQL; TiDB uses snapshot reads and
// optimistic/pessimistic transactions that behave differently under load.
// This script fires N identical requests at the same moment and reports how
// many succeeded, so the booking locks can be verified on the real stack.
//
//   API_BASE=https://api-staging.example.com \
//   USER1_EMAIL=... USER1_PASSWORD=... USER2_EMAIL=... USER2_PASSWORD=... \
//   [ADMIN_EMAIL=... ADMIN_PASSWORD=...] [N=10] [BOOKING_DATE=YYYY-MM-DD] \
//   node backend/tests/staging/concurrency-check.mjs
//
// What it does (only with test accounts on a staging database!):
// 1. Private lesson: N parallel POST /bookings for the same instructor, date
//    and hour, split between the two users. Expected: exactly 1 success.
// 2. Ski school: with ADMIN_* set, creates a temporary week with capacity 3
//    and sends N parallel sign-ups split between the two users. Expected:
//    exactly 3 successes (each user stays under the 6-per-week cap when N <= 12).
//    Without ADMIN_* it uses the first open week and only reports the counts.
// Everything it created is cancelled/deleted again at the end.
// Exit code 0 = expectations met, 1 = a check failed, 2 = setup problem.

const env = (name, fallback) => {
  const v = process.env[name];
  if (v === undefined || v === '') {
    if (fallback !== undefined) return fallback;
    console.error(`Missing environment variable ${name}`);
    process.exit(2);
  }
  return v;
};

const API = env('API_BASE').replace(/\/+$/, '');
const N = Math.max(2, Math.min(50, Number(env('N', '10'))));
const users = [
  { email: env('USER1_EMAIL'), password: env('USER1_PASSWORD') },
  { email: env('USER2_EMAIL'), password: env('USER2_PASSWORD') },
];
const adminCreds = process.env.ADMIN_EMAIL ? { email: env('ADMIN_EMAIL'), password: env('ADMIN_PASSWORD') } : null;

async function call(method, path, { token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, json };
}

async function login({ email, password }) {
  const r = await call('POST', '/auth/login', { body: { username: email, password } });
  if (r.status !== 200) {
    console.error(`Login failed for a test account (${r.status} ${r.json?.code ?? ''})`);
    process.exit(2);
  }
  return r.json.token;
}

function localDate(offset) {
  const d = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sarajevo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function tally(results) {
  const counts = {};
  for (const r of results) {
    const key = `${r.status}${r.json?.code ? ` ${r.json.code}` : ''}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

async function privateLessonCheck(tokens) {
  const services = (await call('GET', '/api/services')).json ?? [];
  const service = services.find((s) => s.category === 'private_instruction');
  if (!service) return { ok: false, note: 'no private_instruction service' };

  // Find an instructor/date with a free 15:00 slot in the next 3 weeks.
  let date = process.env.BOOKING_DATE;
  let instructor = null;
  for (let i = 2; i < 23 && !instructor; i++) {
    const d = date ?? localDate(i);
    const available = (await call('GET', `/instructors/available?date=${d}`)).json ?? [];
    for (const ins of available) {
      const busy = (await call('GET', `/instructors/${ins.id}/busy?date=${d}`)).json ?? [];
      if (!busy.some((b) => Number(b.start_time.slice(0, 2)) <= 15 && Number(b.start_time.slice(0, 2)) + b.num_of_hours > 15)) {
        instructor = ins; date = d; break;
      }
    }
    if (process.env.BOOKING_DATE) break;
  }
  if (!instructor) return { ok: false, note: 'no instructor with a free 15:00 slot found' };

  const body = { instructor_id: instructor.id, service_id: service.id, date, start_time: '15:00', num_of_hours: 1 };
  const results = await Promise.all(Array.from({ length: N }, (_, i) => call('POST', '/bookings', { token: tokens[i % tokens.length], body })));
  const ok = results.filter((r) => r.status === 201);
  for (const r of ok) {
    const owner = tokens[results.indexOf(r) % tokens.length];
    await call('DELETE', `/bookings/${r.json.booking_id}`, { token: owner });
  }
  return { ok: ok.length === 1, successes: ok.length, counts: tally(results), note: `instructor ${instructor.id}, ${date} 15:00` };
}

async function skiSchoolCheck(tokens, adminToken) {
  let weekId;
  let created = false;
  const capacity = 3;
  if (adminToken) {
    const r = await call('POST', '/admin/ski-school/weeks', {
      token: adminToken, body: { label: 'Concurrency check (temporary)', start_date: localDate(300), end_date: localDate(304), capacity },
    });
    if (r.status !== 201) return { ok: false, note: `could not create a temporary week (${r.status})` };
    weekId = r.json.id; created = true;
  } else {
    const weeks = (await call('GET', '/ski-school/weeks')).json ?? [];
    const open = weeks.find((w) => w.spots_left > 0);
    if (!open) return { ok: false, note: 'no open week' };
    weekId = open.id;
  }
  const child = (i) => ({ week_id: weekId, first_name: 'Test', last_name: `Paralelno${i}`, phone_number: '+387 61 000 000', date_of_birth: '2016-01-01', ski_level: 'početnik', is_vegetarian: 0 });
  const results = await Promise.all(Array.from({ length: N }, (_, i) => call('POST', '/bookings/ski-school', { token: tokens[i % tokens.length], body: child(i) })));
  const ok = results.filter((r) => r.status === 201);
  for (const r of ok) {
    const owner = tokens[results.indexOf(r) % tokens.length];
    await call('DELETE', `/bookings/${r.json.booking_id}`, { token: owner });
  }
  if (created) await call('DELETE', `/admin/ski-school/weeks/${weekId}`, { token: adminToken });
  const expected = created ? Math.min(capacity, N) : null;
  return { ok: expected === null ? true : ok.length === expected, successes: ok.length, expected, counts: tally(results) };
}

const tokens = [await login(users[0]), await login(users[1])];
const adminToken = adminCreds ? await login(adminCreds) : null;

const lesson = await privateLessonCheck(tokens);
console.log(`Private lesson, ${N} parallel identical bookings: ${lesson.successes ?? '-'} succeeded (expected 1) ${JSON.stringify(lesson.counts ?? {})} ${lesson.note ?? ''}`);
const school = await skiSchoolCheck(tokens, adminToken);
console.log(`Ski school, ${N} parallel sign-ups: ${school.successes ?? '-'} succeeded (expected ${school.expected ?? 'n/a without ADMIN_*'}) ${JSON.stringify(school.counts ?? {})} ${school.note ?? ''}`);

const failed = !lesson.ok || !school.ok;
console.log(failed ? 'RESULT: FAILED' : 'RESULT: OK');
process.exit(failed ? 1 : 0);
