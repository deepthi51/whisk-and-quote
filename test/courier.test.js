// Automatic delivery and live tracking, against a fake Borzo server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5200 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-courier-'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const borzo = { orders: [], refuse: null, dropReply: false, badAddress: false, paidBy: null };
let proc; let fake; let cfg;

class Client {
  cookie = '';
  async call(method, url, body) {
    const headers = { 'X-Requested-With': 'test', Cookie: this.cookie };
    if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers, body });
    for (const c of res.headers.getSetCookie()) if (c.startsWith('sid=')) this.cookie = c.split(';')[0];
    return { status: res.status, data: await res.json() };
  }
  get(u) { return this.call('GET', u); }
  post(u, b = {}) { return this.call('POST', u, b); }
}
const cust = new Client(); const baker = new Client(); const admin = new Client();
const until = async (fn, what) => { for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return assert.fail(`timed out: ${what}`); };
const order = async (id, who = cust) => (await who.get(`/api/orders/${id}`)).data;
const forOrder = (id) => borzo.orders.filter((o) => o.points[1].client_order_id.startsWith(`WQ-${id}-`));

async function book(confirm = {}) {
  const due = new Date(Date.now() + (13.5 + 5.5) * 3600_000).toISOString(); // 13.5 hours from now, in Indian time
  const fd = new FormData();
  fd.append('data', JSON.stringify({ cake_type: 'Birthday', weight_kg: 1, egg_pref: 'either', fulfilment: 'delivery', delivery_date: due.slice(0, 10), delivery_time: due.slice(11, 16), city_id: cfg.cities[0].id, area_id: cfg.cities[0].areas[0].id }));
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
  const rid = (await cust.call('POST', '/api/requests', fd)).data.id;
  const q = await baker.post(`/api/bakery/requests/${rid}/quote`, { feasibility: 'yes', breakdown: [{ label: 'Cake', amount: 1000 }], confirmed_flavor: 'Vanilla', confirmed_weight_kg: 1, prep_hours: 2, offers_pickup: true, validity_hours: 6 });
  assert.equal(q.status, 200, JSON.stringify(q.data));
  const id = (await cust.post(`/api/quotations/${q.data.id}/accept`)).data.order_id;
  const send = () => cust.post(`/api/orders/${id}/confirm`, { fulfilment: 'delivery', contact_name: 'Priya', contact_phone: '98765 00001', delivery_address: '12 Rose Villa, Road 3', delivery_pincode: '500072', payment_method: 'pay_later', ...confirm });
  return { id, send, res: await send() };
}

before(async () => {
  fake = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    body = body && JSON.parse(body);
    const send = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    const bad = (errors, parameter_errors = null) => send(400, { is_successful: false, errors, parameter_errors });
    const url = new URL(req.url, 'http://x');
    if (req.headers['x-dv-auth-token'] !== 'tok') return bad(['invalid_auth_token']);
    if (url.pathname === '/calculate-order') return borzo.badAddress ? bad(['invalid_parameters'], { points: [null, { address: ['address_not_found'] }] }) : send(200, { is_successful: true, order: { payment_amount: 'price' in borzo ? borzo.price : '80.00' } });
    if (url.pathname === '/create-order') {
      if (borzo.refuse) return bad([borzo.refuse]);
      const o = { ...body, order_id: 1000 + borzo.orders.length, status: 'available', payment_amount: '80.00', courier: null, payment_method: borzo.paidBy || body.payment_method };
      o.points[0] = { ...o.points[0], latitude: '17.49', longitude: '78.39', delivery: null };
      o.points[1] = { ...o.points[1], latitude: '17.44', longitude: '78.44', delivery: { status: 'planned' }, tracking_url: 'https://borzo.example/t/1' };
      borzo.orders.push(o);
      if (borzo.dropReply) { borzo.dropReply = false; return req.socket.destroy(); }
      return send(200, { is_successful: true, order: o });
    }
    if (url.pathname === '/orders') { const id = url.searchParams.get('order_id'); return send(200, { is_successful: true, orders: borzo.orders.filter((o) => !id || String(o.order_id) === id) }); }
    if (url.pathname === '/cancel-order') { const o = borzo.orders.find((x) => x.order_id === body.order_id); o.status = 'canceled'; return send(200, { is_successful: true, order: o }); }
    return send(404, {});
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir,
    ADMIN_EMAIL: 'admin@test.example', ADMIN_PASSWORD: 'AdminPass123', DEMO_MODE: 'false', OTP_REQUIRED: 'false', EMAIL_VERIFY: 'off', JOBS_INTERVAL_MS: '150',
    BORZO_API_TOKEN: 'tok', BORZO_API_URL: `http://127.0.0.1:${fake.address().port}` } });
  await new Promise((resolve, reject) => { proc.stdout.on('data', (d) => String(d).includes('listening') && resolve()); proc.on('exit', (c) => reject(new Error(`server exited ${c}`))); });
  cfg = (await cust.get('/api/config')).data;
  await cust.post('/api/auth/register', { name: 'Priya Sharma', email: 'priya@test.example', phone: '9876500001', password: 'Passw0rdTest', accept_terms: true });
  const b = await baker.post('/api/auth/register-bakery', { name: 'Rider Bakery', owner_name: 'Owner', email: 'b@test.example', phone: '9876543211', password: 'Passw0rdTest', type: 'home', city_id: cfg.cities[0].id,
    address: '1 Test Street', pincode: '500072', serves_all_city: true, area_ids: [], categories: ['Birthday'], flavors: ['Vanilla'], offers_egg: true, offers_eggless: true, offers_pickup: true, lead_time_hours: 2, max_orders_per_day: 50, accept_terms: true });
  assert.equal(b.status, 200, JSON.stringify(b.data));
  await admin.post('/api/auth/login', { email: 'admin@test.example', password: 'AdminPass123' });
  await admin.post(`/api/admin/bakeries/${b.data.bakery.id}/status`, { action: 'approve' });
});
after(() => { proc?.kill(); fake?.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('waits until the delivery is near, then books, tracks and completes it with no help from the bakery', async () => {
  const { id, res } = await book();
  assert.deepEqual(res.data, { confirmed: true });
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(forOrder(id).length, 0, 'not booked 13 hours early');
  assert.equal((await admin.call('PUT', '/api/admin/settings', { rider_lead_hours: 24 })).status, 200);
  const [o] = await until(() => forOrder(id).length && forOrder(id), 'booking');
  assert.match(o.points[1].address, /12 Rose Villa.*Hyderabad/);
  assert.equal(o.points[1].contact_person.phone, '919876500001');
  assert.match(o.points[0].required_start_datetime, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/);
  assert.equal((new Date(o.points[1].required_finish_datetime) - new Date(o.points[0].required_start_datetime)) / 60000, 90);

  o.status = 'active'; o.points[1].delivery.status = 'courier_departed';
  o.courier = { name: 'Ravi', surname: 'Kumar', phone: '919000011111', latitude: '17.48', longitude: '78.40' };
  await until(async () => (await order(id)).rider?.name === 'Ravi Kumar', 'rider');
  let t = (await cust.get(`/api/orders/${id}/tracking`)).data;
  assert.equal(t.label, 'The rider is on the way to the bakery');
  assert.equal(t.position, null, 'the position is shown only once the rider has the cake');

  o.points[1].delivery.status = 'parcel_picked_up';
  await until(async () => (await order(id)).order.status === 'out_for_delivery', 'on its way');
  t = (await cust.get(`/api/orders/${id}/tracking`)).data;
  assert.equal(t.position.lat, 17.48); assert.equal(t.home.lat, 17.44);
  assert.equal((await baker.get(`/api/orders/${id}/tracking`)).data.home, null, 'the bakery never learns where the customer lives');
  assert.equal((await baker.post(`/api/orders/${id}/status`)).status, 403);
  const other = new Client();
  await other.post('/api/auth/register', { name: 'Other', email: 'o@test.example', phone: '9876500002', password: 'Passw0rdTest', accept_terms: true });
  assert.equal((await other.get(`/api/orders/${id}/tracking`)).status, 403);

  o.status = 'completed'; o.points[1].delivery.status = 'finished'; o.courier.latitude = null;
  await until(async () => (await order(id)).order.status === 'delivered', 'delivered');
  assert.deepEqual((await order(id)).events.map((e) => e.status).slice(1), ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered']);
  assert.equal(forOrder(id).length, 1, 'booked exactly once');
});

test('the customer pays the delivery company’s price, held once shown', async () => {
  borzo.price = '143.20';
  const { id, res } = await book({ delivery_charge: 999 });
  assert.equal(res.status, 409, 'not the price the customer was shown');
  const ask = (address) => cust.post(`/api/orders/${id}/delivery-charge`, { pincode: '500072', address });
  assert.equal((await ask('short')).status, 400);
  assert.equal((await ask('12 Rose Villa, Road 3')).data.charge, 144);
  borzo.price = '300.00';
  assert.equal((await ask('12 Rose Villa, Road 3')).data.charge, 144, 'the shown price holds');
  assert.equal((await ask('90 Other Street, Road 8')).data.charge, 300);
  borzo.price = null; // no price in the answer: our own rates
  assert.equal((await ask('77 Third Street, Road 9')).data.charge, 100);
  borzo.price = '80.00';
  assert.equal((await ask('12 Rose Villa, Road 3')).data.charge, 80);
  assert.equal((await cust.post(`/api/orders/${id}/confirm`, { fulfilment: 'delivery', contact_name: 'Priya', contact_phone: '98765 00001', delivery_address: '12 Rose Villa, Road 3', delivery_pincode: '500072', delivery_charge: 80, payment_method: 'pay_later' })).status, 200);
  const o = (await order(id)).order;
  assert.deepEqual([o.delivery_charge, o.total], [80, 1080]);
});

test('a lost reply does not book two riders', async () => {
  borzo.dropReply = true;
  const { id } = await book();
  await until(async () => (await order(id, admin)).courier.courier_order_id, 'found the booking');
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(forOrder(id).length, 1);
});

test('a refusal tells the admin, who can book again, cancel, or add a rider', async () => {
  borzo.refuse = 'insufficient_balance';
  const { id } = await book();
  const c = await until(async () => { const x = (await order(id, admin)).courier; return x.error && x; }, 'error');
  assert.match(c.error, /insufficient_balance/);
  assert.equal((await admin.get('/api/admin/overview')).data.riders_needed, 1);
  borzo.refuse = null;
  assert.equal((await baker.post(`/api/admin/orders/${id}/courier`, { action: 'book' })).status, 403);
  assert.equal((await admin.post(`/api/admin/orders/${id}/courier`, { action: 'book' })).status, 200);
  assert.equal((await admin.post(`/api/admin/orders/${id}/courier`, { action: 'book' })).status, 409);
  const rider = { name: 'Asif', phone: '9000022222' };
  assert.equal((await admin.post(`/api/admin/orders/${id}/rider`, rider)).status, 409, 'cancel the booked rider first');
  assert.equal((await admin.post(`/api/admin/orders/${id}/courier`, { action: 'cancel' })).status, 200);
  assert.equal(forOrder(id)[0].status, 'canceled');
  assert.equal((await admin.post(`/api/admin/orders/${id}/rider`, rider)).status, 200);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(forOrder(id).length, 1, 'automatic booking stays off after the admin takes over');
});

test('cancelling the order cancels the rider', async () => {
  const { id } = await book();
  await until(() => forOrder(id).length, 'booking');
  assert.equal((await cust.post(`/api/orders/${id}/cancel`, { reason: 'Party called off' })).status, 200);
  await until(() => forOrder(id)[0].status === 'canceled', 'rider cancelled');
});

test('a cash booking is cancelled, so the bakery is never asked for money', async () => {
  borzo.paidBy = 'cash';
  const { id } = await book();
  await until(() => forOrder(id)[0]?.status === 'canceled', 'cancelled');
  borzo.paidBy = null;
  assert.match((await until(async () => { const x = (await order(id, admin)).courier; return x.manual && x; }, 'admin told')).error, /cash/);
});

test('an address Borzo cannot find is caught before booking', async () => {
  borzo.badAddress = true;
  const { id, send, res } = await book();
  assert.equal(res.status, 400); assert.ok(res.data.fields.delivery_address);
  borzo.badAddress = false;
  assert.deepEqual((await send()).data, { confirmed: true });
  assert.equal((await order(id)).order.status, 'confirmed');
});
