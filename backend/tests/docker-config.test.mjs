// Static checks of the Docker/Apache/PHP configuration (Docker itself is not
// available in the development sandbox; the image is built by Render).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKEND } from './lib/harness.mjs';

const read = (p) => readFileSync(join(BACKEND, p), 'utf8');
const PHP = process.env.TEST_PHP ?? 'php';

test('Dockerfile pins the patched PHP image and serves only public/', () => {
  const df = read('Dockerfile');
  assert.match(df, /^FROM php:8\.5\.13-apache-trixie$/m);
  assert.match(df, /^FROM composer:2\.8 AS vendor$/m, 'composer stage pinned to a minor line');
  assert.match(df, /a2dismod -f deflate/, 'mod_deflate off so deferred emails do not delay responses');
  assert.doesNotMatch(df, /:latest\b/);
  assert.match(df, /php\.ini-production/);
  assert.match(df, /docker-php-ext-install[^\n]*pdo_mysql[^\n]*gd/);
  assert.match(df, /--with-jpeg --with-webp/);
  assert.match(df, /composer install --no-dev/);
  assert.match(df, /apache2ctl -t/);
  assert.doesNotMatch(df, /COPY \. /, 'no blanket copy of the build context');
  assert.doesNotMatch(df, /(PASSWORD|SECRET|API_KEY)=/i, 'no secrets baked into the image');
  const ignore = read('.dockerignore');
  for (const p of ['.env', 'vendor/', 'tests/', 'database/seed.dev.sql']) assert.ok(ignore.split('\n').includes(p), p);
});

test('php ini overrides parse and contain the hardening settings', () => {
  const r = spawnSync(PHP, ['-r', 'echo json_encode(parse_ini_file($argv[1], false, INI_SCANNER_RAW));', join(BACKEND, 'docker/php/zz-unisport.ini')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const ini = JSON.parse(r.stdout);
  const expected = {
    display_errors: 'Off', display_startup_errors: 'Off', log_errors: 'On', expose_php: 'Off',
    'session.upload_progress.enabled': '0', 'zend.exception_ignore_args': 'On', fatal_error_backtraces: '0',
    'date.timezone': 'Europe/Sarajevo', upload_max_filesize: '50M', allow_url_fopen: 'Off',
  };
  for (const [k, v] of Object.entries(expected)) assert.equal(ini[k], v, k);
  assert.equal(ini.error_log, undefined, 'error_log must not point to a file');
  const toBytes = (s) => Number.parseInt(s, 10) * (s.endsWith('M') ? 1048576 : 1);
  assert.ok(toBytes(ini.post_max_size) > toBytes(ini.upload_max_filesize));
});

test('Apache config: balanced blocks, DocumentRoot public, root denied, hardening on', () => {
  const vhost = read('docker/apache/000-default.conf');
  for (const tag of ['VirtualHost', 'Directory']) {
    const open = (vhost.match(new RegExp(`<${tag}[ >]`, 'g')) ?? []).length;
    const close = (vhost.match(new RegExp(`</${tag}>`, 'g')) ?? []).length;
    assert.equal(open, close, tag);
  }
  assert.match(vhost, /DocumentRoot \/var\/www\/html\/public/);
  assert.match(vhost, /<Directory \/var\/www\/html>\s+Options None\s+AllowOverride None\s+Require all denied/);
  assert.match(vhost, /<Directory \/var\/www\/html\/public>[\s\S]*AllowOverride All[\s\S]*Require all granted/);
  assert.match(vhost, /<Directory \/var\/www\/html\/public>[^<]*\n\s*Options SymLinksIfOwnerMatch\n/, 'rewrite rules need symlink following');
  const sec = read('docker/apache/zz-security.conf');
  for (const d of ['ServerTokens Prod', 'ServerSignature Off', 'TraceEnable Off']) assert.ok(sec.includes(d), d);
  // Bodies: 1 MB everywhere; the 52 MB upload limit only for POST to the three upload routes, matched on
  // the original request line (the .htaccess rewrite to /index.php would defeat a <Location> match).
  assert.match(sec, /^LimitRequestBody 1048576$/m, 'small global body limit');
  const big = sec.match(/<If "%\{THE_REQUEST\} =~ m#(.+)#">\s*\n\s*LimitRequestBody 54525952\s*\n\s*<\/If>/);
  assert.ok(big, 'large limit only inside the upload-route <If>');
  const uploadLine = new RegExp(big[1]);
  for (const line of ['POST /gallery HTTP/1.1', 'POST /instructors HTTP/1.1', 'POST /instructors/12/image HTTP/1.1', 'POST /gallery?x=1 HTTP/1.1']) {
    assert.match(line, uploadLine, line);
  }
  for (const line of ['POST /auth/login HTTP/1.1', 'POST /bookings HTTP/1.1', 'DELETE /gallery HTTP/1.1', 'POST /gallery/ HTTP/1.1',
    'POST /instructors/12 HTTP/1.1', 'PUT /instructors/12/image HTTP/1.1', 'POST /x/gallery HTTP/1.1']) {
    assert.doesNotMatch(line, uploadLine, line);
  }
  assert.equal((sec.match(/LimitRequestBody/g) ?? []).length, 2);
  const mpm = read('docker/apache/zz-mpm.conf');
  const workers = Number(mpm.match(/MaxRequestWorkers\s+(\d+)/)[1]);
  assert.ok(workers >= 4 && workers <= 5, `MaxRequestWorkers ${workers} fits a 512 MB instance`);
  const ht = read('public/.htaccess');
  assert.match(ht, /RewriteRule \^ index\.php \[QSA,L\]/);
  assert.match(ht, /HTTP_AUTHORIZATION/);
});

test('entrypoint rewrites the listen port and rejects junk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'us-entry-'));
  writeFileSync(join(dir, 'ports.conf'), 'Listen 80\n\n<IfModule ssl_module>\n\tListen 443\n</IfModule>\n');
  writeFileSync(join(dir, 'vhost.conf'), read('docker/apache/000-default.conf'));
  const script = read('docker/entrypoint.sh')
    .replaceAll('/etc/apache2/ports.conf', join(dir, 'ports.conf'))
    .replaceAll('/etc/apache2/sites-available/000-default.conf', join(dir, 'vhost.conf'))
    .replace('php /var/www/html/bin/migrate.php', 'echo migrated')
    .replace('exec apache2-foreground', 'echo started');
  writeFileSync(join(dir, 'entry.sh'), script);
  assert.equal(spawnSync('sh', ['-n', join(BACKEND, 'docker/entrypoint.sh')]).status, 0, 'shell syntax');

  const ok = spawnSync('sh', [join(dir, 'entry.sh')], { env: { PORT: '10000' }, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /migrated\nstarted/, 'migrations run before Apache by default');
  const noMig = spawnSync('sh', [join(dir, 'entry.sh')], { env: { PORT: '10000', RUN_MIGRATIONS: '0' }, encoding: 'utf8' });
  assert.equal(noMig.status, 0, noMig.stderr);
  assert.doesNotMatch(noMig.stdout, /migrated/, 'RUN_MIGRATIONS=0 skips migrations');
  assert.match(readFileSync(join(dir, 'ports.conf'), 'utf8'), /^Listen 10000$/m);
  assert.match(readFileSync(join(dir, 'ports.conf'), 'utf8'), /Listen 443/, 'ssl block untouched');
  assert.match(readFileSync(join(dir, 'vhost.conf'), 'utf8'), /<VirtualHost \*:10000>/);

  const bad = spawnSync('sh', [join(dir, 'entry.sh')], { env: { PORT: '80; rm -rf /' }, encoding: 'utf8' });
  assert.notEqual(bad.status, 0);
});
