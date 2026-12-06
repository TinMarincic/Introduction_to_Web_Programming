// Exercises src/Storage/S3Client.php against a local mock S3 server that
// verifies every SigV4 signature with an independent JavaScript
// implementation (put, list with continuation tokens, delete, errors).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKEND } from './lib/harness.mjs';

const KEY = 'TESTKEYID123';
const SECRET = 'test/secret+key=';
const BUCKET = 'unisport-media';
const objects = new Map();
const requests = [];
let server;
let port;

const hmac = (k, s) => createHmac('sha256', k).update(s).digest();
const sha = (b) => createHash('sha256').update(b).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function verify(req, body) {
  const auth = req.headers.authorization ?? '';
  const m = auth.match(/^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/);
  if (!m) return 'malformed authorization';
  const [, key, date, region, signedHeaders, signature] = m;
  if (key !== KEY) return 'unknown key';
  const payloadHash = req.headers['x-amz-content-sha256'];
  if (!payloadHash) return 'missing x-amz-content-sha256';
  if (payloadHash !== 'UNSIGNED-PAYLOAD' && payloadHash !== sha(body)) return 'payload hash mismatch';
  const url = new URL(req.url, 'http://x');
  const query = [...url.searchParams.entries()].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const headers = signedHeaders.split(';').map((h) => `${h}:${String(req.headers[h] ?? '').trim().replace(/\s+/g, ' ')}\n`).join('');
  const creq = [req.method, url.pathname, query, headers, signedHeaders, payloadHash].join('\n');
  const amzDate = req.headers['x-amz-date'];
  const sts = ['AWS4-HMAC-SHA256', amzDate, `${date}/${region}/s3/aws4_request`, sha(creq)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${SECRET}`, date), region), 's3'), 'aws4_request');
  const expected = createHmac('sha256', kSigning).update(sts).digest('hex');
  return expected === signature ? null : 'signature mismatch';
}

before(async () => {
  server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, 'http://x');
      requests.push({ method: req.method, path: url.pathname, query: url.search, headers: req.headers });
      const problem = verify(req, body);
      if (problem) {
        res.writeHead(403, { 'Content-Type': 'application/xml' });
        res.end(`<?xml version="1.0"?><Error><Code>SignatureDoesNotMatch</Code><Message>${problem}</Message></Error>`);
        return;
      }
      const prefix = `/${BUCKET}/`;
      if (req.method === 'PUT' && url.pathname.startsWith(prefix)) {
        objects.set(decodeURIComponent(url.pathname.slice(prefix.length)), { body, type: req.headers['content-type'], cache: req.headers['cache-control'] });
        res.writeHead(200); res.end(); return;
      }
      if (req.method === 'DELETE' && url.pathname.startsWith(prefix)) {
        objects.delete(decodeURIComponent(url.pathname.slice(prefix.length)));
        res.writeHead(204); res.end(); return;
      }
      if (req.method === 'GET' && url.pathname === `/${BUCKET}/` && url.searchParams.get('list-type') === '2') {
        const p = url.searchParams.get('prefix') ?? '';
        const max = Number(url.searchParams.get('max-keys') ?? 1000);
        const start = Number(url.searchParams.get('continuation-token') ?? 0);
        const keys = [...objects.keys()].filter((k) => k.startsWith(p)).sort();
        const page = keys.slice(start, start + Math.min(max, 2)); // pages of 2 to force continuation
        const truncated = start + page.length < keys.length;
        res.writeHead(200, { 'Content-Type': 'application/xml' });
        res.end(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${BUCKET}</Name>`
          + page.map((k) => `<Contents><Key>${k}</Key><Size>1</Size></Contents>`).join('')
          + `<IsTruncated>${truncated}</IsTruncated>${truncated ? `<NextContinuationToken>${start + page.length}</NextContinuationToken>` : ''}</ListBucketResult>`);
        return;
      }
      res.writeHead(404); res.end();
    });
  });
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  port = server.address().port;
});
after(() => server.close());

// Must be asynchronous: the mock server runs in this same process.
function php(code, secret = SECRET) {
  const script = `<?php require '${BACKEND}/vendor/autoload.php';
    $c = new UniSport\\Storage\\S3Client('http://127.0.0.1:${port}', 'auto', '${KEY}', '${secret}', '${BUCKET}', true);
    ${code}`;
  const dir = mkdtempSync(join(tmpdir(), 'us-s3-'));
  writeFileSync(join(dir, 't.php'), script);
  return new Promise((resolve) => {
    const p = spawn(process.env.TEST_PHP ?? 'php', [join(dir, 't.php')]);
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('putObject streams the file with a correct SigV4 signature and content hash', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'us-s3f-'));
  const file = join(dir, 'photo.jpg');
  const content = Buffer.alloc(300000, 7);
  writeFileSync(file, content);
  const r = await php(`$c->putObject('gallery/1_abc.jpg', '${file}', 'image/jpeg', 'public, max-age=60'); echo 'ok';`);
  assert.equal(r.stdout, 'ok', r.stderr + r.stdout);
  const stored = objects.get('gallery/1_abc.jpg');
  assert.ok(stored.body.equals(content));
  assert.equal(stored.type, 'image/jpeg');
  assert.equal(stored.cache, 'public, max-age=60');
  const put = requests.findLast((x) => x.method === 'PUT');
  assert.equal(put.headers['x-amz-acl'], undefined, 'no ACL header (R2 has no object ACLs)');
  assert.equal(put.headers.expect, undefined);
});

test('listObjectsV2 follows continuation tokens; delete removes; bad keys refused', async () => {
  for (const k of ['gallery/2.png', 'gallery/3.mp4', 'gallery/4.webp', 'instructors/x.jpg']) objects.set(k, { body: Buffer.from('x') });
  const r = await php(`echo json_encode($c->listAll('gallery/'));`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ['gallery/1_abc.jpg', 'gallery/2.png', 'gallery/3.mp4', 'gallery/4.webp']);
  assert.ok(requests.filter((x) => x.query.includes('continuation-token')).length >= 1);

  const d = await php(`$c->deleteObject('gallery/2.png'); echo 'ok';`);
  assert.equal(d.stdout, 'ok', d.stderr);
  assert.ok(!objects.has('gallery/2.png'));

  const bad = await php(`try { $c->deleteObject('../etc/passwd'); echo 'no'; } catch (RuntimeException $e) { echo 'refused'; }`);
  assert.equal(bad.stdout, 'refused');
});

test('S3 errors become exceptions without leaking credentials', async () => {
  const r = await php(`try { $c->deleteObject('gallery/3.mp4'); echo 'no'; } catch (RuntimeException $e) { echo $e->getMessage(); }`, 'wrong-secret');
  assert.match(r.stdout, /HTTP 403 SignatureDoesNotMatch/);
  assert.doesNotMatch(r.stdout, /wrong-secret|TESTKEYID/);
  assert.ok(objects.has('gallery/3.mp4'));
});
