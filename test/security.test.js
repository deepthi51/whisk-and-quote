// Bad requests can't crash the server, password guessing is limited per account, a changed admin password survives a
// restart, and uploaded photos lose their hidden location data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripMetadata } from '../server/lib/photo.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5200 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-sec-'));
// 8x4 photo, turned sideways (orientation 6), with a GPS position, camera name, comment and trailing data.
const GPS_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QCqRXhpZgAATU0AKgAAAAgAAwEPAAIAAAAKAAAAMgESAAMAAAABAAYAAIglAAQAAAABAAAAPAAAAABTZWNyZXRDYW0AAAQAAQACAAAAAk4AAAAAAgAFAAAAAwAAAHIAAwACAAAAAkUAAAAABAAFAAAAAwAAAIoAAAAAAAAAEQAAAAEAAAAdAAAAAQAAACkAAAABAAAATgAAAAEAAAAXAAAAAQAAADoAAAAB//4ADmhvbWUgYWRkcmVzc//bAEMAGxIUFxQRGxcWFx4cGyAoQisoJSUoUTo9MEJgVWVkX1VdW2p4mYFqcZBzW12FtYaQnqOrratngLzJuqbHmairpP/bAEMBHB4eKCMoTisrTqRuXW6kpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpP/AABEIAAQACAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AKVFFFZnsH//2U1PVElPTi1WSURFTw==', 'base64');
let proc;

async function start(password, email = 'admin@test.example') {
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_EMAIL: email, ADMIN_PASSWORD: password, DEMO_MODE: 'false', OTP_REQUIRED: 'false', EMAIL_VERIFY: 'off', TRUST_PROXY: 'true' } });
  await new Promise((resolve, reject) => { proc.stdout.on('data', (d) => String(d).includes('listening') && resolve()); proc.on('exit', (c) => reject(new Error(`server exited ${c}`))); });
}
const stop = () => new Promise((r) => { proc.removeAllListeners('exit'); proc.on('exit', r); proc.kill(); });
before(() => start('AdminPass123'));
after(async () => { await stop(); fs.rmSync(dataDir, { recursive: true, force: true }); });

let visitor = 0;
/** Every call comes from a new address unless one is given, like an attacker with many computers. */
async function call(method, url, body, cookie = '', ip = `10.0.${visitor >> 8}.${visitor++ & 255}`) {
  const form = body instanceof FormData;
  const res = await fetch(BASE + url, { method, headers: { 'X-Requested-With': 'test', 'X-Forwarded-For': ip, Cookie: cookie, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) }, body: form ? body : body && JSON.stringify(body) });
  const cookies = Object.fromEntries(res.headers.getSetCookie().map((c) => c.split(';')[0].split('=')));
  return { status: res.status, cookies, res };
}
const login = (password, cookie, email = 'admin@test.example') => call('POST', '/api/auth/login', { email, password }, cookie);
const rawRequest = (text) => new Promise((resolve) => {
  const s = net.connect(PORT, '127.0.0.1', () => s.write(text));
  let out = ''; s.on('data', (d) => { out += d; }); s.on('error', () => {}); s.on('close', () => resolve(out));
});

test('malformed requests get an answer and never stop the server', async () => {
  assert.match(await rawRequest('GET / HTTP/1.1\r\nHost: x\r\nCookie: a=%\r\nConnection: close\r\n\r\n'), /^HTTP\/1.1 200/);
  for (const target of ['//', 'http://', '/%', '/api/orders/%', '/api/%']) {
    assert.match(await rawRequest(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), /^HTTP\/1.1 [45]\d\d/, target);
  }
  assert.equal(proc.exitCode, null);
  assert.equal((await call('GET', '/api/health')).status, 200);
});

test('a changed admin password survives a restart; changing ADMIN_PASSWORD resets it', async () => {
  const s = await login('AdminPass123');
  assert.equal((await call('POST', '/api/auth/password', { current: 'AdminPass123', next: 'MyOwnPass456' }, `sid=${s.cookies.sid}`)).status, 200);
  await stop(); await start('AdminPass123');
  assert.equal((await login('AdminPass123')).status, 401);
  assert.equal((await login('MyOwnPass456')).status, 200);
  await stop(); await start('ResetPass789');
  assert.equal((await login('MyOwnPass456')).status, 401);
  assert.equal((await login('ResetPass789')).status, 200);
});

test('changing ADMIN_EMAIL moves the admin login and keeps the password; an address in use is refused without a crash', async () => {
  await stop(); await start('ResetPass789', ' New-Admin@test.example ');
  assert.equal((await login('ResetPass789', '', 'new-admin@test.example')).status, 200);
  assert.equal((await login('ResetPass789')).status, 401);
  assert.equal((await call('POST', '/api/auth/register', { name: 'Asha', email: 'taken@test.example', phone: '9876500001', password: 'CakeLover1', accept_terms: true })).status, 200);
  await stop(); await start('ResetPass789', 'taken@test.example');
  assert.equal((await login('ResetPass789', '', 'new-admin@test.example')).status, 200);
  await stop(); await start('ResetPass789');
});

test('guesses at one account are limited across addresses, without locking out its owner', async () => {
  const owner = await login('ResetPass789');
  assert.ok(owner.cookies.device);
  // All at once, so the limit can't be dodged by guessing in parallel.
  const tries = await Promise.all(Array.from({ length: 30 }, (_, i) => login(`wrong${i}`)));
  assert.equal(tries.filter((t) => t.status === 401).length, 20);
  assert.equal(tries.filter((t) => t.status === 429).length, 10);
  assert.equal((await login('ResetPass789')).status, 429); // even the right password, from an unknown browser
  assert.equal((await login('ResetPass789', `device=${owner.cookies.device}`)).status, 200);
  assert.equal((await login('ResetPass789', 'device=made-up')).status, 429);
  // An address nobody has registered behaves the same, so the limit doesn't reveal who has an account.
  const nobody = await Promise.all(Array.from({ length: 21 }, () => login('wrong', '', 'nobody@test.example')));
  assert.equal(nobody.filter((t) => t.status === 429).length, 1);
});

test('uploaded photos lose location, camera and comments but keep their orientation', async () => {
  const cfg = await (await call('GET', '/api/config')).res.json();
  const b = await call('POST', '/api/auth/register-bakery', { name: 'Photo Bakery', owner_name: 'Owner', email: 'p@test.example', phone: '9876543211', password: 'Passw0rdTest', type: 'home', city_id: cfg.cities[0].id,
    address: '1 Test Street, Hyderabad', pincode: '500072', serves_all_city: true, area_ids: [], categories: ['Birthday'], flavors: ['Vanilla'], offers_egg: true, offers_eggless: true, offers_delivery: true, offers_pickup: true, accept_terms: true });
  const cookie = `sid=${b.cookies.sid}`;
  const upload = (bytes) => { const fd = new FormData(); fd.append('images', new Blob([bytes]), 'cake.jpg'); return call('POST', '/api/bakery/portfolio', fd, cookie); };
  assert.equal((await upload(GPS_JPEG)).status, 200);
  const me = await (await call('GET', '/api/bakery/me', undefined, cookie)).res.json();
  const res = (await call('GET', `/api/files/${me.images[0].file_id}`)).res;
  const got = Buffer.from(await res.arrayBuffer());
  assert.deepEqual(got, stripMetadata(GPS_JPEG, 'jpg'));
  for (const s of ['SecretCam', 'home address', 'MOTION-VIDEO']) { assert.ok(GPS_JPEG.includes(s)); assert.ok(!got.includes(s), s); }
  assert.ok(!got.includes(Buffer.from([0x88, 0x25])), 'GPS pointer');
  assert.ok(got.includes(Buffer.from([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6])), 'orientation kept');
  // A photo that can't be cleaned is refused, not stored as it is.
  assert.equal((await upload(GPS_JPEG.subarray(0, 60))).status, 400);
});
