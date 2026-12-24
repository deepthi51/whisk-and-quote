// Delivery charge by distance and vehicle (scooter or car).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 7600 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-dlv-'));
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
    cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_EMAIL: 'admin@test.example', ADMIN_PASSWORD: 'AdminPass123', DEMO_MODE: 'false', OTP_DEV_ECHO: 'true', EMAIL_VERIFY: 'off', OTP_COOLDOWN_SECONDS: '2' },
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

test('the delivery charge is added at booking, from the distance and the vehicle', async () => {
  const S = (d) => ctx.admin.call('PUT', '/api/admin/settings', d);
  const baker = new Client(); const cust = new Client();
  const reg = await baker.post('/api/auth/register-bakery', bakeryPayload(8, { name: 'Distance Bakery', max_orders_per_day: 50 }));
  assert.equal(reg.status, 200, JSON.stringify(reg.data));
  await ctx.admin.post(`/api/admin/bakeries/${reg.data.bakery.id}/status`, { action: 'approve' });
  await cust.post('/api/auth/register', { name: 'Dee', email: 'dee@test.example', phone: '9876577777', password: 'Passw0rdTest', accept_terms: true });
  const accept = async (over = {}, kg = 1) => {
    const fd = new FormData();
    fd.append('data', JSON.stringify({ cake_type: 'Birthday', flavor: 'Vanilla', weight_kg: kg, egg_pref: 'either', fulfilment: 'either', delivery_date: futureDate(9), delivery_time: '17:00', city_id: ctx.cityId, area_id: ctx.areaA, ...over }));
    fd.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
    const rid = (await cust.call('POST', '/api/requests', fd)).data.id;
    const q = await baker.post(`/api/bakery/requests/${rid}/quote`, { feasibility: 'yes', breakdown: [{ label: 'Cake', amount: 1000 }], confirmed_flavor: 'Vanilla', confirmed_weight_kg: kg, prep_hours: 12, offers_pickup: true, validity_hours: 24 });
    assert.equal(q.status, 200, JSON.stringify(q.data));
    return (await cust.post(`/api/quotations/${q.data.id}/accept`)).data.order_id;
  };
  const charge = async (id, pin) => { const r = await cust.post(`/api/orders/${id}/delivery-charge`, { pincode: pin }); return r.status === 200 ? r.data : r.status; };
  const book = (id, over) => cust.post(`/api/orders/${id}/confirm`, { fulfilment: 'delivery', contact_name: 'Dee', contact_phone: '9876577777', delivery_address: 'Flat 2, Temple Road', delivery_pincode: '500094', payment_method: 'pay_later', ...over });

  // Kukatpally (500072) to Sainikpuri (500094) is about 15.5 km in a straight line, about 20 by road.
  const oid = await accept();
  assert.equal((await charge(oid, '500094')).charge, 100, 'no per-km rate yet: the first amount');
  assert.equal((await S({ delivery_fee: 60, delivery_base_km: 4, delivery_per_km: 10, car_fee: 200, car_base_km: 4, car_per_km: 20 })).status, 200);
  const far = await charge(oid, '500094');
  assert.ok(far.km >= 19 && far.km <= 22, `km: ${far.km}`);
  assert.equal(far.charge, 60 + (far.km - 4) * 10);
  assert.deepEqual(await charge(oid, '500072'), { charge: 60, km: 0, vehicle: 'scooter' });
  assert.deepEqual(await charge(oid, '500999'), { charge: 60, km: null, vehicle: 'scooter' }, 'unknown nearby pincode: the first amount');
  assert.equal(await charge(oid, '110001'), 400, 'another city');
  assert.equal(await charge(oid, 'abc'), 400);
  assert.equal((await baker.post(`/api/orders/${oid}/delivery-charge`, { pincode: '500094' })).status, 403);

  assert.equal((await book(oid, { delivery_pincode: null })).status, 400);
  assert.equal((await book(oid, { delivery_address: 'Flat 2, Temple Road 500033' })).status, 400, 'the address must match the pincode');
  assert.equal((await book(oid, { delivery_charge: 60 })).status, 409, 'never charge more than the customer was shown');
  assert.equal((await book(oid, { delivery_charge: far.charge })).status, 200);
  const { order } = (await cust.get(`/api/orders/${oid}`)).data;
  assert.deepEqual([order.cake_price, order.delivery_charge, order.total], [1000, far.charge, 1000 + far.charge]);

  // 2 kg still fits a scooter; 3 kg and tiered cakes need a car, at the car's rates.
  const two = await accept({}, 2); assert.equal((await charge(two, '500072')).vehicle, 'scooter');
  const heavy = await accept({}, 3); assert.deepEqual(await charge(heavy, '500094'), { charge: 200 + (far.km - 4) * 20, km: far.km, vehicle: 'car' });
  const tiered = await accept({ shape: 'Tiered' }, 2); assert.equal((await charge(tiered, '500062')).vehicle, 'car');
  assert.equal((await book(heavy)).status, 200);
  const board = (await ctx.admin.get('/api/admin/deliveries')).data;
  assert.deepEqual(board.map((o) => [o.id, o.vehicle]), [[oid, 'scooter'], [heavy, 'car']]);
  // the admin can overrule the vehicle; the customer's charge stays
  const before = (await cust.get(`/api/orders/${heavy}`)).data.order.total;
  assert.equal((await ctx.admin.post(`/api/admin/orders/${heavy}/vehicle`, { vehicle: 'scooter' })).status, 200);
  assert.equal((await ctx.admin.get(`/api/orders/${heavy}`)).data.vehicle, 'scooter');
  assert.equal((await cust.get(`/api/orders/${heavy}`)).data.order.total, before);
  // one driver may take several orders; the vehicle is then settled
  for (const id of [oid, heavy]) assert.equal((await ctx.admin.post(`/api/admin/orders/${id}/rider`, { name: 'Ravi', phone: '9000011111' })).status, 200);
  assert.equal((await ctx.admin.post(`/api/admin/orders/${heavy}/vehicle`, { vehicle: 'car' })).status, 409);
});
