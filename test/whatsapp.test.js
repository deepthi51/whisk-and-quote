// WhatsApp alerts: unit checks plus an end-to-end run against a fake Meta Graph API server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waNumber, whatsappConfigured, sendTemplate } from '../server/whatsapp.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3800 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-wa-'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const futureDate = (days) => new Date(Date.now() + days * 86400_000 + 5.5 * 3600_000).toISOString().slice(0, 10);

// ---- fake Meta server ----
const sent = [];
let failNext = 0;
const meta = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (failNext > 0) { failNext -= 1; res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"boom"}}'); }
    sent.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"messaging_product":"whatsapp","messages":[{"id":"wamid.test"}]}');
  });
});

let proc;
let logs = '';
before(async () => {
  await new Promise((r) => meta.listen(0, '127.0.0.1', r));
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: root,
    env: {
      ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_EMAIL: 'admin@test.example', ADMIN_PASSWORD: 'AdminPass123',
      DEMO_MODE: 'false', OTP_DEV_ECHO: 'true', EMAIL_VERIFY: 'off', OTP_COOLDOWN_SECONDS: '0',
      WHATSAPP_TOKEN: 'test-token', WHATSAPP_PHONE_NUMBER_ID: '1234567890', WHATSAPP_API_URL: `http://127.0.0.1:${meta.address().port}`,
    },
  });
  proc.stderr.on('data', (d) => { logs += d; });
  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => { logs += d; if (String(d).includes('listening')) resolve(); });
    proc.on('exit', (c) => reject(new Error('server exited ' + c + '\n' + logs)));
    setTimeout(() => reject(new Error('server start timeout')), 10000);
  });
});
after(() => { proc?.kill(); meta.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

class Client {
  constructor() { this.cookie = ''; }
  async call(method, url, body) {
    const h = { 'X-Requested-With': 'test' };
    if (/\/api\/auth\/register(-bakery)?$/.test(url) && body.phone && body.otp === undefined) {
      const r = await fetch(BASE + '/api/auth/otp/send', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: body.phone }) });
      body = { ...body, otp: (await r.json()).dev_code };
    }
    if (this.cookie) h.Cookie = this.cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: payload });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); if (kv.startsWith('sid=')) this.cookie = kv; }
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }
  get(u) { return this.call('GET', u); }
  post(u, b = {}) { return this.call('POST', u, b); }
}

const waitFor = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); }
  return fn();
};

test('waNumber adds India country code and keeps explicit international numbers', () => {
  assert.equal(waNumber('98765 43210'), '919876543210');
  assert.equal(waNumber('09876543210'), '919876543210');
  assert.equal(waNumber('+91 98765-43210'), '919876543210');
  assert.equal(waNumber('+44 7700 900123'), '447700900123');
  assert.equal(waNumber(''), null);
});

test('alerts are off unless both Meta settings are present, and the kill switch wins', async () => {
  const keep = { ...process.env };
  try {
    delete process.env.WHATSAPP_TOKEN; delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    assert.equal(whatsappConfigured(), false);
    assert.deepEqual(await sendTemplate('9876543210', 'bakery_approved', ['X']), { sent: false });
    process.env.WHATSAPP_TOKEN = 't';
    assert.equal(whatsappConfigured(), false);
    process.env.WHATSAPP_PHONE_NUMBER_ID = '1';
    assert.equal(whatsappConfigured(), true);
    process.env.WHATSAPP_ENABLED = 'false';
    assert.equal(whatsappConfigured(), false);
  } finally { process.env = keep; }
});

const ctx = {};

test('baker gets a WhatsApp message when approved, and only once', async () => {
  assert.match(logs, /WhatsApp alerts for bakers: live/);
  const cfg = (await new Client().get('/api/config')).data;
  ctx.cityId = cfg.cities[0].id; ctx.areaA = cfg.cities[0].areas[0].id; ctx.areaB = cfg.cities[0].areas[1].id;
  const payload = (n, over = {}) => ({
    name: `WA Bakery ${n}`, owner_name: `Owner ${n}`, email: `wa${n}@test.example`, phone: `98765 432${10 + n}`, password: 'Passw0rdTest',
    type: 'home', city_id: ctx.cityId, address: `${n} Test Street`, pincode: '500072', serves_all_city: false, area_ids: [ctx.areaA],
    description: 'Test', categories: ['Birthday'], flavors: ['Vanilla'], offers_egg: true, offers_eggless: true, min_weight_kg: 0.5,
    min_order_amount: 0, price_from_per_kg: 800, lead_time_hours: 12, max_orders_per_day: 5, offers_delivery: true, offers_pickup: true,
    accept_terms: true, ...over,
  });
  for (const [n, over] of [[1, {}], [2, { area_ids: [ctx.areaB] }]]) {
    const r = await new Client().post('/api/auth/register-bakery', payload(n, over));
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  ctx.admin = new Client();
  assert.equal((await ctx.admin.post('/api/auth/login', { email: 'admin@test.example', password: 'AdminPass123' })).status, 200);
  const list = (await ctx.admin.get('/api/admin/bakeries?status=pending')).data;
  ctx.ids = Object.fromEntries(list.map((b) => [b.name, b.id]));
  sent.length = 0;
  assert.equal((await ctx.admin.post(`/api/admin/bakeries/${ctx.ids['WA Bakery 1']}/status`, { action: 'approve' })).status, 200);
  assert.ok(await waitFor(() => sent.length === 1), 'one approval message');
  const m = sent[0];
  assert.equal(m.url, '/v23.0/1234567890/messages');
  assert.equal(m.auth, 'Bearer test-token');
  assert.equal(m.body.to, '919876543211');
  assert.equal(m.body.type, 'template');
  assert.equal(m.body.template.name, 'bakery_approved');
  assert.deepEqual(m.body.template.components[0].parameters, [{ type: 'text', text: 'WA Bakery 1' }]);
  // approving again (already approved) does not message again
  await ctx.admin.post(`/api/admin/bakeries/${ctx.ids['WA Bakery 1']}/status`, { action: 'approve' });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(sent.length, 1);
});

test('a Meta outage never blocks approval', async () => {
  failNext = 1; sent.length = 0;
  const r = await ctx.admin.post(`/api/admin/bakeries/${ctx.ids['WA Bakery 2']}/status`, { action: 'approve' });
  assert.equal(r.status, 200);
  assert.ok(await waitFor(() => /\[whatsapp\] approval of bakery/.test(logs)), 'failure is logged');
  const b = (await ctx.admin.get('/api/admin/bakeries?status=approved')).data;
  assert.equal(b.length, 2);
});

test('only matching bakers get a new-request message, without customer details', async () => {
  const cust = new Client();
  assert.equal((await cust.post('/api/auth/register', { name: 'Asha Rao', email: 'asha@test.example', phone: '9876511111', password: 'Passw0rdTest', accept_terms: true })).status, 200);
  sent.length = 0;
  const fd = new FormData();
  const date = futureDate(4);
  fd.append('data', JSON.stringify({
    cake_type: 'Birthday', flavor: 'Vanilla', servings: 12, shape: 'Round', egg_pref: 'egg', fulfilment: 'delivery',
    delivery_date: date, delivery_time: '17:00', city_id: ctx.cityId, area_id: ctx.areaA, delivery_address: '7 Lotus Lane, Hyderabad', budget: 2000,
  }));
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
  const res = await cust.call('POST', '/api/requests', fd);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.matched, 1);
  assert.ok(await waitFor(() => sent.length === 1));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(sent.length, 1, 'the bakery in the other area gets nothing');
  const m = sent[0].body;
  assert.equal(m.to, '919876543211');
  assert.equal(m.template.name, 'new_cake_request');
  const area = (await new Client().get('/api/config')).data.cities[0].areas[0].name;
  assert.deepEqual(m.template.components[0].parameters.map((p) => p.text), ['Birthday cake', area, date]);
  const raw = JSON.stringify(m);
  for (const secret of ['Asha', '9876511111', 'Lotus', 'asha@test.example']) assert.ok(!raw.includes(secret), `must not leak ${secret}`);
});
