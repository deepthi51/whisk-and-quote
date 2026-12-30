// Requests reach bakers whatever order things happen in, and a baker who isn't sent one is told why.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 7000 + Math.floor(Math.random() * 500); // fetch refuses some ports in the 6000s
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-match-'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let proc; let admin; let customer; let city; let n = 0;

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const form = body instanceof FormData;
    const res = await fetch(BASE + url, { method, headers: { 'X-Requested-With': 'test', Cookie: cookie, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) }, body: form ? body : body && JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) if (c.startsWith('sid=')) cookie = c.split(';')[0];
    const data = await res.json();
    assert.equal(res.status, 200, `${method} ${url}: ${data.error}`);
    return data;
  };
}
const area = (name) => city.areas.find((a) => a.name === name).id;
const hours = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, { closed: false, open: '09:00', close: '20:00' }]));
const profile = (over) => ({
  name: `Bakery ${n}`, owner_name: 'Owner', phone: `98765000${10 + n}`, type: 'home', city_id: city.id, address: 'Street 1', pincode: '500072', serves_all_city: false,
  area_ids: [area('KPHB Colony')], categories: ['Birthday'], flavors: [], offers_egg: true, offers_eggless: true, min_weight_kg: 0.5, min_order_amount: 0,
  lead_time_hours: 24, max_orders_per_day: 5, offers_pickup: true, hours, ...over,
});
async function bakery(over = {}) {
  n += 1;
  const call = client();
  const r = await call('POST', '/api/auth/register-bakery', { ...profile(over), email: `b${n}@test.example`, password: 'BakePass123', accept_terms: true });
  const base = profile(over);
  return {
    approve: () => admin('POST', `/api/admin/bakeries/${r.bakery.id}/status`, { action: 'approve' }),
    suspend: () => admin('POST', `/api/admin/bakeries/${r.bakery.id}/status`, { action: 'suspend', reason: 'Test is over' }),
    save: (more) => call('PUT', '/api/bakery/me', { ...base, ...more }),
    sees: async (id) => (await call('GET', '/api/bakery/requests')).find((x) => x.id === id),
    missed: () => call('GET', '/api/bakery/missed'), call,
  };
}
async function ask(over = {}) {
  const f = new FormData();
  f.append('data', JSON.stringify({ cake_type: 'Birthday', weight_kg: 1, egg_pref: 'either', fulfilment: 'either', delivery_date: new Date(Date.now() + 4 * 86400_000).toISOString().slice(0, 10), delivery_time: '17:00', city_id: city.id, area_id: area('KPHB Colony'), ...over }));
  f.append('images', new Blob([PNG]), 'a.png');
  return customer('POST', '/api/requests', f);
}

before(async () => {
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_EMAIL: 'admin@test.example', ADMIN_PASSWORD: 'AdminPass123', DEMO_MODE: 'false', OTP_REQUIRED: 'false', EMAIL_VERIFY: 'off' },
  });
  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    proc.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
  city = (await client()('GET', '/api/config')).cities[0];
  admin = client(); await admin('POST', '/api/auth/login', { email: 'admin@test.example', password: 'AdminPass123' });
  customer = client(); await customer('POST', '/api/auth/register', { name: 'Asha', email: 'asha@test.example', phone: '9876599999', password: 'CakeLover1', accept_terms: true });
});
after(() => { proc?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('a request outside the baker’s areas is explained, and arrives once the area is added', async () => {
  const b = await bakery({ area_ids: [area('Kukatpally')], categories: ['Cupcakes'] }); await b.approve();
  const r = await ask({ cake_type: 'Cupcakes', weight_kg: null, servings: 50, area_id: area('Sainikpuri'), fulfilment: 'pickup' });
  assert.equal(r.matched, 0);
  assert.deepEqual(await b.missed(), [{ reason: 'area', count: 1, details: ['Sainikpuri'] }]);
  await b.save({ area_ids: [area('Kukatpally'), area('Sainikpuri')] });
  assert.ok(await b.sees(r.id));
  assert.deepEqual(await b.missed(), []);
  await b.suspend();
});

test('changing the profile brings in requests that were already open', async () => {
  const b = await bakery(); await b.approve();
  const r = await ask({ cake_type: 'Brownies', weight_kg: null, servings: 12 });
  assert.equal(r.matched, 0);
  assert.ok((await b.missed()).some((m) => m.reason === 'type' && m.details.includes('Brownies')));
  await b.save({ categories: ['Birthday', 'Brownies'] });
  assert.ok(await b.sees(r.id));

  await b.call('PUT', '/api/bakery/availability', { accepting_requests: false, blackouts: [] });
  const paused = await ask();
  assert.equal(paused.matched, 0);
  assert.ok((await b.missed()).some((m) => m.reason === 'paused'));
  await b.call('PUT', '/api/bakery/availability', { accepting_requests: true, blackouts: [] });
  assert.ok(await b.sees(paused.id));
  await b.suspend();
});

test('“Other” cakes go to a bakery whatever it has ticked', async () => {
  const b = await bakery({ categories: ['Wedding'] }); await b.approve();
  const r = await ask({ cake_type: 'Other' });
  assert.ok(await b.sees(r.id));
  await b.suspend();
});

test('a baker who picked the old “Cupcakes / dessert table” gets cupcake requests, in any flavour', async () => {
  const b = await bakery({ categories: ['Birthday'], flavors: ['Chocolate truffle'] }); await b.approve();
  const file = path.join(dataDir, fs.readdirSync(dataDir).find((f) => /\.(db|sqlite)$/.test(f)));
  const old = new DatabaseSync(file);
  old.prepare('UPDATE bakeries SET categories = ? WHERE name = ?').run(JSON.stringify(['Birthday', 'Cupcakes / dessert table']), `Bakery ${n}`);
  old.close();
  const upgrade = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', "import('./server/db.js')"], { cwd: root, env: { ...process.env, DATA_DIR: dataDir }, encoding: 'utf8' });
  assert.equal(upgrade.status, 0, upgrade.stderr);
  assert.deepEqual((await b.call('GET', '/api/bakery/me')).categories, ['Birthday', 'Cupcakes']);
  const r = await ask({ cake_type: 'Cupcakes', weight_kg: null, servings: 50, flavor: 'Red velvet' });
  assert.ok(await b.sees(r.id));
  await b.suspend();
});

test('an accepted quote always leaves the baker the preparation time they asked for', async () => {
  const b = await bakery({ lead_time_hours: 2 }); await b.approve();
  const H = 3600_000;
  const at = (hours) => { const ist = new Date(Date.now() + hours * H + 5.5 * H).toISOString(); return { delivery_date: ist.slice(0, 10), delivery_time: ist.slice(11, 16) }; };
  const quote = (id, prep) => b.call('POST', `/api/bakery/requests/${id}/quote`, { feasibility: 'yes', breakdown: [{ label: 'Cake', amount: 900 }], confirmed_flavor: 'Vanilla', confirmed_weight_kg: 1, prep_hours: prep, offers_pickup: true, validity_hours: 168 });
  const near = (iso, hours) => Math.abs((new Date(iso) - Date.now()) / H - hours) < 0.1;

  const r = await ask(at(52));
  const view = await b.sees(r.id);
  assert.ok(near(view.quotes_close_at, 28), 'bakers quote until a day before');
  await quote(r.id, 30);
  assert.ok(near((await b.sees(r.id)).my_quote.valid_until, 22), 'the customer can accept until 30 hours before');

  const soon = await ask(at(14));
  assert.ok(near((await b.sees(soon.id)).quotes_close_at, 7), 'short notice: half of the time left');
  await assert.rejects(quote(soon.id, 14), /so the customer has time to accept/);
  await b.suspend();
});

test('with no baker in the area the rest of the city is asked, but local bakers go first', async () => {
  const far = await bakery({ area_ids: [area('Kukatpally')] }); await far.approve();
  const near = await ask();
  assert.equal(near.matched, 1);
  assert.equal((await far.sees(near.id)).outside_areas, true);
  const local = await bakery(); await local.approve();
  assert.ok(await local.sees(near.id), 'a local baker who joins later still gets it');
  const r = await ask();
  assert.equal(r.matched, 1);
  assert.ok(await local.sees(r.id)); assert.equal(await far.sees(r.id), undefined);
  await local.call('POST', `/api/bakery/requests/${r.id}/decline`, { reason: 'Too busy' });
  await customer('POST', `/api/requests/${r.id}/rematch`);
  assert.ok(await far.sees(r.id), 'asked once every local baker has declined');
});
