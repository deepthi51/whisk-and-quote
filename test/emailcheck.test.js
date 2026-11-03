// Unit tests for the email checker. Third-party services are replaced by a local mock server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let srv; let hits = 0;
before(async () => {
  srv = http.createServer((req, res) => {
    hits++;
    const u = new URL(req.url, 'http://x'); const email = u.searchParams.get('email');
    res.setHeader('content-type', 'application/json');
    if (u.pathname.startsWith('/kickbox')) {
      if (u.searchParams.get('apikey') !== 'KB') return res.end(JSON.stringify({ success: false, message: 'Invalid API key' }));
      res.end(JSON.stringify({ success: true, result: email.startsWith('nobody') ? 'undeliverable' : email.startsWith('risky') ? 'risky' : 'deliverable', disposable: email.startsWith('burner') }));
    } else {
      res.end(JSON.stringify({ status: email.startsWith('nobody') ? 'invalid' : email.startsWith('trap') ? 'spamtrap' : email.startsWith('catch') ? 'catch-all' : 'valid' }));
    }
  });
  await new Promise((r) => srv.listen(4670, r));
});
after(() => srv.close());

const load = async () => (await import('../server/emailcheck.js' + '?' + Math.random())).checkEmail;

test('built-in checks: syntax, typos of big providers, disposable domains', async () => {
  delete process.env.EMAIL_VERIFY; delete process.env.EMAIL_VERIFY_PROVIDER;
  const check = await load();
  assert.equal((await check('not-an-email')).ok, false);
  const typo = await check('ria@gmial.com');
  assert.equal(typo.ok, false); assert.equal(typo.suggestion, 'ria@gmail.com'); assert.match(typo.message, /Did you mean ria@gmail\.com/);
  assert.equal((await check('x@yahooo.com')).ok, false);
  assert.equal((await check('x@mailinator.com')).ok, false);
  assert.equal((await check('x@sub.mailinator.com')).ok, false);
  assert.equal((await check('x@10minutemail.com')).ok, false);
});

test('EMAIL_VERIFY=off accepts anything well-formed', async () => {
  process.env.EMAIL_VERIFY = 'off';
  const check = await load();
  assert.equal((await check('x@mailinator.com')).ok, true);
  delete process.env.EMAIL_VERIFY;
});

test('Kickbox: undeliverable and disposable rejected; deliverable/risky accepted; results cached', async () => {
  Object.assign(process.env, { EMAIL_VERIFY_PROVIDER: 'kickbox', KICKBOX_API_KEY: 'KB', KICKBOX_URL: 'http://localhost:4670/kickbox' });
  const check = await load();
  assert.equal((await check('nobody@gmail.com')).ok, false);
  assert.match((await check('nobody@gmail.com')).message, /doesn’t appear to exist/);
  assert.equal((await check('burner1@gmail.com')).ok, false);
  assert.equal((await check('ria@gmail.com')).ok, true);
  assert.equal((await check('risky1@gmail.com')).ok, true);
  const before = hits; await check('ria@gmail.com'); assert.equal(hits, before, 'repeat check must come from the cache');
});

test('ZeroBounce: invalid/spamtrap rejected; valid/catch-all accepted', async () => {
  Object.assign(process.env, { EMAIL_VERIFY_PROVIDER: 'zerobounce', ZEROBOUNCE_API_KEY: 'ZB', ZEROBOUNCE_URL: 'http://localhost:4670/zb' });
  const check = await load();
  assert.equal((await check('nobody@gmail.com')).ok, false);
  assert.equal((await check('trap1@gmail.com')).ok, false);
  assert.equal((await check('ria@gmail.com')).ok, true);
  assert.equal((await check('catch1@gmail.com')).ok, true);
});

test('service failure: falls back to built-in checks, or refuses in strict mode', async () => {
  Object.assign(process.env, { EMAIL_VERIFY_PROVIDER: 'kickbox', KICKBOX_API_KEY: 'WRONG', KICKBOX_URL: 'http://localhost:4670/kickbox' });
  let check = await load();
  assert.equal((await check('someone@gmail.com')).ok, true); // bad key -> service error -> fail open
  process.env.EMAIL_VERIFY_STRICT = 'true';
  check = await load();
  const r = await check('someone2@gmail.com');
  assert.equal(r.ok, false); assert.match(r.message, /try again/);
  delete process.env.EMAIL_VERIFY_STRICT;
});
