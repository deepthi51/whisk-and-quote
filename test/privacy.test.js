// The privacy page, and deleting a person's data on request.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8700 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-prv-'));
let proc;

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

class Client {
  constructor() { this.cookie = ''; }
  async call(method, url, body, { raw = false, headers = {} } = {}) {
    const h = { 'X-Requested-With': 'test', ...headers };
    // Registration needs phone + email codes: fetch them (test mode echoes them) unless the test supplies its own.
    if (/\/api\/auth\/register(-bakery)?$/.test(url) && body && body.otp === undefined && body.phone) {
      const send = async (data) => (await (await fetch(BASE + '/api/auth/otp/send', { method: 'POST', headers: { 'X-Requested-With': 'test', 'Content-Type': 'application/json' }, body: JSON.stringify(data) })).json()).dev_code;
      body = { ...body, otp: await send({ phone: body.phone }) };
    }
    if (this.cookie) h.Cookie = this.cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: payload });
    const sc = res.headers.getSetCookie?.() || [];
    for (const c of sc) { const [kv] = c.split(';'); if (kv.startsWith('sid=')) this.cookie = kv.endsWith('=') ? '' : kv; }
    if (raw) return res;
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }
  get(u) { return this.call('GET', u); }
  post(u, b = {}) { return this.call('POST', u, b); }
  put(u, b = {}) { return this.call('PUT', u, b); }
}

const futureDate = (days) => new Date(Date.now() + days * 86400_000 + 5.5 * 3600_000).toISOString().slice(0, 10);

before(async () => {
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_EMAIL: 'admin@test.example', ADMIN_PASSWORD: 'AdminPass123', SUPPORT_EMAIL: 'help@test.example', DEMO_MODE: 'false', OTP_DEV_ECHO: 'true', EMAIL_VERIFY: 'off', OTP_COOLDOWN_SECONDS: '2' },
  });
  proc.stderr.on('data', (d) => process.stderr.write(d));
  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    proc.on('exit', (c) => reject(new Error('server exited ' + c)));
    setTimeout(() => reject(new Error('server start timeout')), 10000);
  });
});
after(() => { proc?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const ctx = {};

function bakeryPayload(n, over = {}) {
  return {
    name: `Test Bakery ${n}`, owner_name: `Owner ${n}`, email: `bakery${n}@test.example`, phone: `98765432${10 + n}`,
    password: 'Passw0rdTest', type: n === 1 ? 'shop' : 'home', city_id: ctx.cityId, address: `${n} Test Street, Hyderabad`, pincode: '500072',
    serves_all_city: false, area_ids: [ctx.areaA], description: 'Test bakery', categories: ['Birthday', 'Anniversary'],
    flavors: ['Vanilla', 'Chocolate truffle'], offers_egg: true, offers_eggless: true, min_weight_kg: 0.5, min_order_amount: 0,
    price_from_per_kg: 800, lead_time_hours: 12, max_orders_per_day: 5, offers_delivery: true, offers_pickup: true, accept_terms: true,
    ...over,
  };
}

test('setup', async () => {
  const cfg = (await new Client().get('/api/config')).data;
  ctx.cityId = cfg.cities[0].id; ctx.areaA = cfg.cities[0].areas[0].id;
  ctx.admin = new Client();
  assert.equal((await ctx.admin.post('/api/auth/login', { email: 'admin@test.example', password: 'AdminPass123' })).status, 200);
});

test('the privacy page opens without JavaScript, and only when there is a contact address', async () => {
  const res = await fetch(`${BASE}/privacy`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /id="delete"/);
  assert.match(html, /mailto:help@test\.example/);
  assert.doesNotMatch(html, /<script|undefined|WhatsApp|Razorpay|Borzo/, 'services that are off are not mentioned');
  assert.equal((await fetch(`${BASE}/privacy/`)).status, 200);
  const keep = process.env.SUPPORT_EMAIL; delete process.env.SUPPORT_EMAIL; process.env.DATA_DIR ||= dataDir;
  const { privacyPage } = await import('../server/privacy.js');
  assert.equal(privacyPage(), null);
  Object.assign(process.env, { SUPPORT_EMAIL: 'a"b@test.example', WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_APP_SECRET: 's', WHATSAPP_VERIFY_TOKEN: 'v' });
  assert.match(privacyPage(), /WhatsApp \(Meta\)/);
  assert.doesNotMatch(privacyPage(), /a"b@/);
  if (keep) process.env.SUPPORT_EMAIL = keep; else delete process.env.SUPPORT_EMAIL;
});

test('deleting a person’s data removes everything that identifies them, and keeps the order’s numbers', async () => {
  const baker = new Client(); const cust = new Client();
  const reg = await baker.post('/api/auth/register-bakery', bakeryPayload(8, { name: 'Secret Bakery', owner_name: 'Bakerperson', address: '9 Hidden Lane', upi_id: 'secret@upi' }));
  assert.equal(reg.status, 200, JSON.stringify(reg.data));
  await ctx.admin.post(`/api/admin/bakeries/${reg.data.bakery.id}/status`, { action: 'approve' });
  await cust.post('/api/auth/register', { name: 'Zelda Quill', email: 'zelda@test.example', phone: '9876577777', password: 'Passw0rdTest', accept_terms: true });
  const fd = new FormData();
  fd.append('data', JSON.stringify({ cake_type: 'Birthday', flavor: 'Vanilla', weight_kg: 1, egg_pref: 'either', fulfilment: 'either', design_notes: 'Write Zelda', notes: 'call Zelda', delivery_date: futureDate(9), delivery_time: '17:00', city_id: ctx.cityId, area_id: ctx.areaA }));
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'zelda.png');
  const rid = (await cust.call('POST', '/api/requests', fd)).data.id;
  const q = await baker.post(`/api/bakery/requests/${rid}/quote`, { feasibility: 'yes', breakdown: [{ label: 'Cake', amount: 1000 }], confirmed_flavor: 'Vanilla', confirmed_weight_kg: 1, prep_hours: 12, offers_pickup: true, validity_hours: 24 });
  const oid = (await cust.post(`/api/quotations/${q.data.id}/accept`)).data.order_id;
  const c = await cust.post(`/api/orders/${oid}/confirm`, { fulfilment: 'delivery', contact_name: 'Zelda Quill', contact_phone: '9876577777', delivery_address: 'Flat 2, Zelda Towers', delivery_pincode: '500072', payment_method: 'pay_later', customer_note: 'Zelda says hi' });
  assert.equal(c.status, 200, JSON.stringify(c.data));

  const users = (await ctx.admin.get('/api/admin/users')).data;
  const idOf = (role) => users.find((u) => u.role === role).id;
  const erase = (role, by = ctx.admin) => by.post(`/api/admin/users/${idOf(role)}/delete-data`);
  assert.equal((await erase('customer', cust)).status, 403);
  assert.equal((await erase('admin')).status, 403);
  assert.equal((await erase('customer')).status, 409, 'an order is in progress');
  assert.equal((await erase('bakery')).status, 409);
  for (let i = 0; i < 5; i += 1) await baker.post(`/api/orders/${oid}/advance`, {});
  const { DatabaseSync } = await import('node:sqlite');
  const file = fs.readdirSync(dataDir).find((f) => /\.(db|sqlite)$/.test(f));
  const sql = new DatabaseSync(path.join(dataDir, file));
  sql.exec('PRAGMA busy_timeout = 3000');
  sql.exec("UPDATE orders SET status = 'completed'");

  const uploads = () => fs.readdirSync(path.join(dataDir, 'uploads')).length;
  assert.equal(uploads(), 1);
  assert.equal((await erase('customer')).status, 200);
  assert.equal(uploads(), 0, 'the photo is gone from the disk');
  assert.equal((await erase('bakery')).status, 200);
  assert.equal((await erase('customer')).status, 409, 'only once');
  assert.equal((await ctx.admin.post(`/api/admin/users/${idOf('customer')}/status`, { status: 'active' })).status, 409);
  assert.equal((await cust.get('/api/auth/me')).data.user, null);
  assert.notEqual((await new Client().post('/api/auth/login', { email: 'zelda@test.example', password: 'Passw0rdTest' })).status, 200);

  // nothing identifying is left in any table
  for (const { name } of sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
    const dump = JSON.stringify(sql.prepare(`SELECT * FROM ${name}`).all());
    for (const secret of ['Zelda', 'zelda', '9876577777', 'Secret Bakery', 'Bakerperson', 'Hidden Lane', 'secret@upi', bakeryPayload(8).email, bakeryPayload(8).phone]) assert.ok(!dump.includes(secret), `${secret} is still in ${name}`);
  }
  assert.equal(sql.prepare('SELECT total FROM orders').get().total, 1100);
  assert.equal((await ctx.admin.get(`/api/orders/${oid}`)).status, 200, 'the order still opens');
  sql.close();
});
