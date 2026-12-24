// Forgotten passwords: a code sent to the account's email sets a new password, and can't be guessed, reused or swapped
// with a sign-up code.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5800 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-acc-'));
let proc;

before(async () => {
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    // Sign-up verification is off here on purpose: reset codes must still be checked.
    cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_EMAIL: 'admin@test.example', ADMIN_PASSWORD: 'AdminPass123', DEMO_MODE: 'false', OTP_REQUIRED: 'false', OTP_DEV_ECHO: 'true', EMAIL_VERIFY: 'off', OTP_COOLDOWN_SECONDS: '0' },
  });
  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    proc.on('exit', (c) => reject(new Error('server exited ' + c)));
    setTimeout(() => reject(new Error('server start timeout')), 10000);
  });
});
after(() => { proc?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const post = async (url, body, cookie = '') => {
  const res = await fetch(BASE + url, { method: 'POST', headers: { 'X-Requested-With': 'test', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) });
  const sid = (res.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).find((c) => c.startsWith('sid='));
  return { status: res.status, data: await res.json(), sid };
};
const me = async (cookie) => (await (await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookie } })).json()).user;
const email = 'asha@test.example';
let old;

test('a reset code sets a new password and signs out other devices', async () => {
  old = (await post('/api/auth/register', { name: 'Asha', email, phone: '9876500001', password: 'FirstPass1', accept_terms: true })).sid;
  assert.ok(await me(old));
  const asked = await post('/api/auth/forgot', { email });
  assert.equal(asked.data.via, 'email');
  const otp = asked.data.dev_code;

  const wrong = otp === '000000' ? '111111' : '000000';
  assert.equal((await post('/api/auth/reset', { email, otp: wrong, password: 'SecondPass2' })).status, 400);
  assert.equal((await post('/api/auth/reset', { email, password: 'SecondPass2' })).status, 400, 'no code');
  assert.equal((await post('/api/auth/reset', { email, otp, password: 'short' })).status, 400, 'weak password');
  assert.equal((await post('/api/auth/reset', { email: 'admin@test.example', otp, password: 'SecondPass2' })).status, 400, 'code belongs to one account');

  const done = await post('/api/auth/reset', { email, otp, password: 'SecondPass2' });
  assert.equal(done.status, 200);
  assert.equal((await me(done.sid)).email, email);
  assert.equal(await me(old), null, 'old session has ended');
  assert.equal((await post('/api/auth/login', { email, password: 'FirstPass1' })).status, 401);
  assert.equal((await post('/api/auth/login', { email, password: 'SecondPass2' })).status, 200);
  assert.equal((await post('/api/auth/reset', { email, otp, password: 'ThirdPass3' })).status, 400, 'a code works once');
});

test('an unknown email gets the same answer and no code', async () => {
  const r = await post('/api/auth/forgot', { email: 'nobody@test.example' });
  assert.deepEqual([r.status, r.data], [200, { sent: true, via: 'email' }]);
});

test('five wrong guesses use up a code, and codes are limited per hour', async () => {
  const { data } = await post('/api/auth/forgot', { email });
  const wrong = data.dev_code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await post('/api/auth/reset', { email, otp: wrong, password: 'ThirdPass3' });
  assert.equal((await post('/api/auth/reset', { email, otp: data.dev_code, password: 'ThirdPass3' })).status, 400);
  await post('/api/auth/forgot', { email });
  assert.equal((await post('/api/auth/forgot', { email })).status, 429);
});
