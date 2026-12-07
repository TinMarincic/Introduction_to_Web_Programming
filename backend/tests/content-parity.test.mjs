// Admin-entered content (service names and descriptions) must read the same in an English email as on the
// English pages. The site translates it in the browser (I18n.content in frontend/js/utils.js, with
// frontend/js/i18n/en.js); the backend in PHP (UniSport\I18n\Translator::content, with src/I18n/content.en.json).
// Both come from tools/pages/i18n/en.json -> content; this test runs the real frontend code and the real PHP
// on the same inputs and compares every result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { BACKEND } from './lib/harness.mjs';

const ROOT = join(BACKEND, '..');
const PHP = process.env.TEST_PHP ?? 'php';

/** I18n.content of an English page, from the frontend's own files. */
function frontendContent() {
  const document = {
    documentElement: { lang: 'en' },
    addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, getElementById() { return null; },
  };
  const window = { document, addEventListener() {} };
  window.window = window;
  const context = vm.createContext({ window, document, navigator: { userAgent: 'node' }, setTimeout, clearTimeout, Intl, console });
  for (const file of ['frontend/js/i18n/en.js', 'frontend/js/utils.js']) {
    vm.runInContext(readFileSync(join(ROOT, file), 'utf8'), context, { filename: file });
  }
  assert.equal(window.I18n.lang, 'en');
  return (text) => window.I18n.content(text);
}

/** Translator::content('en', …) for every input, in one PHP process. */
function backendContent(inputs) {
  const code = 'require "vendor/autoload.php"; $in = json_decode(stream_get_contents(STDIN), true);'
    + ' echo json_encode(array_map(fn($s) => UniSport\\I18n\\Translator::content("en", $s), $in), JSON_UNESCAPED_UNICODE);';
  const r = spawnSync(PHP, ['-r', code], { cwd: BACKEND, input: JSON.stringify(inputs), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

// Production services (names and descriptions, as in tests/frontend/specs/i18n.spec.mjs "production content")
// and the dev seed, every key of en.json -> content, and variants the admin panel can produce.
const PRODUCTION = [
  '1 na 1', '1 na 2', '1 na 3', '1 na 4', 'nesto pored ponuđenih opcija', 'Ski Škola za Početnike', 'Ski Škola za Napredne',
  'jedan polaznik i jedan instruktor. Potpuno prilagođen trening vašem tempu, znanju i samopouzdanju na skijama',
  'idealno za parove, prijatelje ili braću/sestre koji žele učiti zajedno uz puno individualne pažnje instruktora',
  'mala, kompaktna grupa od tri polaznika gdje se i dalje zadržava visok nivo individualnog pristupa, ali uz dodatnu zabavu i motivaciju u društvu.',
  'mala, kompaktna grupa od četiri polaznika gdje se i dalje zadržava visok nivo individualnog pristupa, ali uz dodatnu zabavu i motivaciju u društvu.',
  'ukoliko želite drugačiju kombinaciju (npr. veći broj polaznika, poseban termin, specifičan tip treninga i sl.), kontaktirajte nas kako bismo provjerili mogućnosti i prilagodili ponudu vašim željama.',
  'Ski škola za početnike', 'Ski škola za napredne', 'Privatni čas: jedan instruktor, jedan polaznik.', 'Sedmična ski škola, ponedjeljak–petak.',
];
const EDGE = [
  '', '1 na 10', '2 na 3', '11 na 2', '1na2', '1 na 2x', 'x1 na 2', 'Privatni čas 1 na 2', '1 na 2, 1 na 3 i 2 na 4', '1  na\t3', '1 na 3',
  '1 na 2', '１ na 2', 'Termini: 04.01 - 08.01 ; 11.01 - 15.01', '  TERMINI :04.01', 'termini', 'Večernje skijanje',
  '  SKI ŠKOLA ZA POČETNIKE.  ', 'ski škola za\nnapredne', 'Ski Škola za Početnike..', 'Trener.', 'NESTO POREĐ', 'Asistent　trenera',
];

test('admin-entered content: the English e-mails and the English pages say exactly the same', () => {
  const dict = JSON.parse(readFileSync(join(ROOT, 'tools', 'pages', 'i18n', 'en.json'), 'utf8')).content;
  const inputs = [...new Set([...PRODUCTION, ...Object.keys(dict), ...Object.keys(dict).map((k) => `  ${k.toUpperCase()}. `), ...EDGE])];
  const site = frontendContent();
  const mail = backendContent(inputs);
  const differences = inputs.map((s, i) => ({ input: s, site: site(s), mail: mail[i] })).filter((x) => x.site !== x.mail);
  assert.deepEqual(differences, []);

  // The reviewed names (en.json and the pattern), so a change on either side shows up here too.
  const names = Object.fromEntries(['1 na 1', '1 na 2', '1 na 3', '1 na 4', 'nesto pored ponuđenih opcija', 'Ski Škola za Početnike'].map((s) => [s, mail[inputs.indexOf(s)]]));
  assert.deepEqual(names, {
    '1 na 1': '1 person', '1 na 2': '2 people', '1 na 3': '3 people', '1 na 4': '4 people',
    'nesto pored ponuđenih opcija': 'Other (by arrangement)', 'Ski Škola za Početnike': 'Ski school for beginners',
  });
});

test('the backend copy of the content dictionary is the one the frontend ships', () => {
  const site = JSON.parse(readFileSync(join(ROOT, 'frontend', 'js', 'i18n', 'en.js'), 'utf8').replace(/^[\s\S]*?window\.I18N_DICT = /, '').replace(/;\s*$/, '')).content;
  const backend = JSON.parse(readFileSync(join(BACKEND, 'src', 'I18n', 'content.en.json'), 'utf8')).content;
  assert.deepEqual(backend, site);
});
