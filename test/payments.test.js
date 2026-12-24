// Online payment, refunds and bakery payouts, against a fake Razorpay server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4200 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'test-secret';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-pay-'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const razor = { orders: [], captured: {}, refunds: [], failRefund: false };
let proc; let fake; let cityId; let areaId;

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
const day = (n) => new Date(Date.now() + n * 86400_000 + 5.5 * 3600_000).toISOString().slice(0, 10);
const sign = (order, payment) => crypto.createHmac('sha256', SECRET).update(`${order}|${payment}`).digest('hex');
const until = async (fn) => { for (let i = 0; i < 50; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail('timed out'); };
const status = async (id) => (await cust.get(`/api/orders/${id}`)).data.order;

/** Posts a request, quotes ₹1000 for it, accepts, and fills in the booking form. Returns the order id. */
async function book(fulfilment = 'delivery', deliveryDay = 5) {
  const fd = new FormData();
  fd.append('data', JSON.stringify({ cake_type: 'Birthday', weight_kg: 1, egg_pref: 'either', fulfilment: 'either', delivery_date: day(deliveryDay), delivery_time: '17:00', city_id: cityId, area_id: areaId }));
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
  const rid = (await cust.call('POST', '/api/requests', fd)).data.id;
  const q = await baker.post(`/api/bakery/requests/${rid}/quote`, { feasibility: 'yes', breakdown: [{ label: 'Cake', amount: 1000 }], confirmed_flavor: 'Vanilla', confirmed_weight_kg: 1, prep_hours: 12, offers_pickup: true, validity_hours: 24 });
  assert.equal(q.status, 200, JSON.stringify(q.data));
  const id = (await cust.post(`/api/quotations/${q.data.id}/accept`)).data.order_id;
  const ok = await cust.post(`/api/orders/${id}/confirm`, { ...details, fulfilment });
  assert.deepEqual(ok.data, { requires_payment: true }, JSON.stringify(ok.data));
  return id;
}
const details = { contact_name: 'Priya', contact_phone: '9876500001', delivery_address: '12 Rose Villa, Kukatpally', delivery_pincode: '500072', payment_method: 'online' };
async function pay(id, paymentId) {
  const p = (await cust.post(`/api/orders/${id}/pay/create`)).data;
  return cust.post(`/api/orders/${id}/pay/verify`, { gateway_order_id: p.gateway_order_id, payment_id: paymentId, signature: sign(p.gateway_order_id, paymentId) });
}

before(async () => {
  fake = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const send = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.headers.authorization !== 'Basic ' + Buffer.from(`rzp_test_x:${SECRET}`).toString('base64')) return send(401, { error: { description: 'bad key' } });
    if (req.method === 'POST' && req.url === '/v1/orders') { const o = { id: `order_${razor.orders.length + 1}`, ...JSON.parse(body) }; razor.orders.push(o); return send(200, o); }
    let m = /^\/v1\/orders\/(\w+)\/payments$/.exec(req.url);
    if (m) return send(200, { items: razor.captured[m[1]] ? [{ id: 'pay_failed', status: 'failed' }, { id: razor.captured[m[1]], status: 'captured' }] : [] });
    m = /^\/v1\/payments\/(\w+)\/refund$/.exec(req.url);
    if (m) {
      if (razor.failRefund) return send(400, { error: { description: 'Not enough balance' } });
      razor.refunds.push({ payment: m[1], key: req.headers['x-refund-idempotency'], ...JSON.parse(body) });
      return send(200, { id: `rfnd_${razor.refunds.length}`, status: 'processed' });
    }
    return send(404, {});
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir,
    ADMIN_EMAIL: 'admin@test.example', ADMIN_PASSWORD: 'AdminPass123', DEMO_MODE: 'false', OTP_REQUIRED: 'false', EMAIL_VERIFY: 'off', JOBS_INTERVAL_MS: '200',
    RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_API_URL: `http://127.0.0.1:${fake.address().port}` } });
  proc.stderr.on('data', (d) => process.stderr.write(d));
  await new Promise((resolve, reject) => { proc.stdout.on('data', (d) => String(d).includes('listening') && resolve()); proc.on('exit', (c) => reject(new Error(`server exited ${c}`))); });

  const cfg = (await cust.get('/api/config')).data;
  assert.equal(cfg.payments_enabled, true);
  cityId = cfg.cities[0].id; areaId = cfg.cities[0].areas[0].id;
  const c = await cust.post('/api/auth/register', { name: 'Priya Sharma', email: 'priya@test.example', phone: '9876500001', password: 'Passw0rdTest', accept_terms: true });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const b = await baker.post('/api/auth/register-bakery', { name: 'Pay Bakery', owner_name: 'Owner', email: 'b@test.example', phone: '9876543211', password: 'Passw0rdTest', type: 'home', city_id: cityId,
    address: '1 Test Street, Hyderabad', pincode: '500072', serves_all_city: true, area_ids: [], categories: ['Birthday'], flavors: ['Vanilla'], offers_egg: true, offers_eggless: true, offers_pickup: true, max_orders_per_day: 1, upi_id: 'Baker@OkAxis', accept_terms: true });
  assert.equal(b.status, 200, JSON.stringify(b.data));
  await admin.post('/api/auth/login', { email: 'admin@test.example', password: 'AdminPass123' });
  assert.equal((await admin.post(`/api/admin/bakeries/${b.data.bakery.id}/status`, { action: 'approve' })).status, 200);
});
after(() => { proc?.kill(); fake?.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('pay, deliver, then pay the bakery', async () => {
  const id = await book('delivery', 5);
  const refused = await cust.post(`/api/orders/${id}/confirm`, { ...details, fulfilment: 'delivery', payment_method: 'pay_later' });
  assert.equal(refused.status, 400, 'paying later is not offered once online payment is on');
  const p = (await cust.post(`/api/orders/${id}/pay/create`)).data;
  assert.equal(p.amount, 110000, 'cake ₹1000 + delivery ₹100, in paise');
  assert.equal((await cust.post(`/api/orders/${id}/pay/create`)).data.gateway_order_id, p.gateway_order_id, 'trying again reuses the same payment');
  const forged = await cust.post(`/api/orders/${id}/pay/verify`, { gateway_order_id: p.gateway_order_id, payment_id: 'pay_1', signature: 'nope' });
  assert.equal(forged.status, 400);
  assert.equal((await status(id)).status, 'pending_booking');
  assert.deepEqual((await pay(id, 'pay_1')).data, { confirmed: true });
  let o = await status(id);
  assert.equal(o.status, 'confirmed'); assert.equal(o.payment_status, 'paid');

  await admin.post(`/api/admin/orders/${id}/rider`, { name: 'Ravi', phone: '9000011111' });
  for (const who of [baker, baker, admin]) assert.equal((await who.post(`/api/orders/${id}/status`)).status, 200);
  assert.equal((await admin.post(`/api/admin/orders/${id}/payout`)).status, 409, 'not before the order is completed');
  // The customer can confirm receipt before our team marks it delivered.
  assert.equal((await cust.post(`/api/orders/${id}/complete`)).status, 200);
  o = await status(id);
  assert.equal(o.status, 'completed');

  const due = (await admin.get('/api/admin/payments')).data.payouts;
  assert.equal(due.length, 1); assert.equal(due[0].amount, 1000); assert.equal(due[0].upi_id, 'baker@okaxis');
  assert.equal((await baker.post(`/api/admin/orders/${id}/payout`)).status, 403);
  assert.equal((await admin.post(`/api/admin/orders/${id}/payout`, { reference: 'UTR123' })).status, 200);
  assert.equal((await admin.post(`/api/admin/orders/${id}/payout`)).status, 409, 'cannot be recorded twice');
  assert.equal((await baker.get(`/api/orders/${id}`)).data.payout.reference, 'UTR123');
});

test('a payment is found even if the customer closed the tab', async () => {
  const id = await book('pickup', 6);
  const p = (await cust.post(`/api/orders/${id}/pay/create`)).data;
  assert.equal(p.amount, 100000, 'no delivery charge for pickup');
  razor.captured[p.gateway_order_id] = 'pay_2';
  await until(async () => (await status(id)).status === 'confirmed');
  // The browser reporting the same payment afterwards changes nothing.
  assert.deepEqual((await pay2(id, p.gateway_order_id, 'pay_2')).data, { confirmed: true });
  assert.equal((await admin.get('/api/admin/payments')).data.refunds.length, 0);
});
const pay2 = (id, gw, payment) => cust.post(`/api/orders/${id}/pay/verify`, { gateway_order_id: gw, payment_id: payment, signature: sign(gw, payment) });

test('cancelled and late payments are refunded once', async () => {
  const id = await book('delivery', 7);
  await pay(id, 'pay_3');
  assert.equal((await cust.post(`/api/orders/${id}/cancel`, { reason: 'Party called off' })).status, 200);
  assert.equal((await status(id)).payment_status, 'refund_due');
  let [r] = (await admin.get('/api/admin/payments')).data.refunds;
  assert.equal(r.amount, 1100);
  razor.failRefund = true;
  assert.equal((await admin.post(`/api/admin/payments/${r.id}/refund`)).status, 400);
  assert.equal((await admin.get('/api/admin/payments')).data.refunds.length, 1, 'a failed refund stays on the list');
  razor.failRefund = false;
  assert.equal((await cust.post(`/api/admin/payments/${r.id}/refund`)).status, 403);
  const [a, b] = await Promise.all([1, 2].map(() => admin.post(`/api/admin/payments/${r.id}/refund`)));
  assert.ok(a.status === 200 || b.status === 200);
  assert.equal(new Set(razor.refunds.map((x) => x.key)).size, 1, 'both presses use the same idempotency key');
  assert.equal(razor.refunds[0].amount, 110000);
  assert.equal((await status(id)).payment_status, 'refunded');
  assert.equal((await admin.post(`/api/admin/payments/${r.id}/refund`)).status, 409);

  // Paid after the customer had already released the quotation.
  const late = await book('delivery', 8);
  const p = (await cust.post(`/api/orders/${late}/pay/create`)).data;
  await cust.post(`/api/orders/${late}/cancel`);
  assert.deepEqual((await pay2(late, p.gateway_order_id, 'pay_4')).data, { confirmed: false });
  [r] = (await admin.get('/api/admin/payments')).data.refunds;
  assert.equal(r.order_id, late);
  assert.equal((await status(late)).status, 'cancelled');
});

test('if the bakery fills up while two people pay, the second is refunded', async () => {
  // The bakery takes one order a day.
  const first = await book('pickup', 9); const second = await book('pickup', 9);
  const p2 = (await cust.post(`/api/orders/${second}/pay/create`)).data;
  assert.deepEqual((await pay(first, 'pay_5')).data, { confirmed: true });
  assert.deepEqual((await pay2(second, p2.gateway_order_id, 'pay_6')).data, { confirmed: false });
  const o = await status(second);
  assert.equal(o.status, 'cancelled'); assert.equal(o.payment_status, 'refund_due');
  assert.ok((await admin.get('/api/admin/payments')).data.refunds.some((x) => x.order_id === second && x.amount === 1000));
});
