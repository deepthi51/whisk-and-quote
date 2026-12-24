// End-to-end test: boots a real server on a temp database and drives the whole marketplace through its HTTP API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3200 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-test-'));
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

test('config exposes cities and areas', async () => {
  const c = new Client();
  const { data } = await c.get('/api/config');
  ctx.cityId = data.cities[0].id;
  ctx.areaA = data.cities[0].areas[0].id;
  ctx.areaB = data.cities[0].areas[1].id;
  assert.ok(ctx.cityId && ctx.areaA && ctx.areaB);
  assert.equal(data.demo_mode, false);
  assert.equal(data.pilot_free, true);
});

test('security basics: CSRF header, auth required, validation', async () => {
  const c = new Client();
  const noHeader = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(noHeader.status, 403);
  assert.equal((await c.get('/api/requests')).status, 401);
  assert.equal((await c.get('/api/admin/overview')).status, 401);
  const weak = await c.post('/api/auth/register', { name: 'A B', email: 'x@y.com', phone: '9876543210', password: 'short', accept_terms: true });
  assert.equal(weak.status, 400);
  assert.ok(weak.data.fields.password);
  const login = await c.post('/api/auth/login', { email: 'nobody@test.example', password: 'whatever123' });
  assert.equal(login.status, 401);
  // path traversal on static files
  const trav = await fetch(`${BASE}/..%2f..%2fetc/passwd`);
  assert.ok([403, 404].includes(trav.status));
});

test('OTP: verify by phone OR email (the one chosen), single-use, wrong codes rejected, sends rate limited', async () => {
  const base = { name: 'Otp Person', password: 'Passw0rdTest', accept_terms: true };
  const wrong = (x) => (x === '000000' ? '111111' : '000000');
  // no code at all
  const none = await new Client().call('POST', '/api/auth/register', { ...base, email: 'n@test.example', phone: '9811100000', otp: '' });
  assert.equal(none.status, 400); assert.ok(none.data.fields.otp);
  // phone route
  const c = new Client();
  const p1 = await c.post('/api/auth/otp/send', { phone: '9811100001' });
  assert.equal(p1.status, 200); assert.match(p1.data.dev_code, /^\d{6}$/);
  assert.equal((await c.post('/api/auth/otp/send', { phone: '9811100001' })).status, 429); // 30s cooldown
  const badP = await c.call('POST', '/api/auth/register', { ...base, email: 'p@test.example', phone: '9811100001', verify_via: 'phone', otp: wrong(p1.data.dev_code) });
  assert.equal(badP.status, 400); assert.ok(badP.data.fields.otp);
  const okP = await c.call('POST', '/api/auth/register', { ...base, email: 'p@test.example', phone: '9811100001', verify_via: 'phone', otp: p1.data.dev_code });
  assert.equal(okP.status, 200, JSON.stringify(okP.data));
  // the same (now used) code cannot register another account
  assert.equal((await new Client().call('POST', '/api/auth/register', { ...base, email: 'p2@test.example', phone: '9811100001', verify_via: 'phone', otp: p1.data.dev_code })).status, 400);
  // email route: the code must be for that email address
  const e = new Client();
  const e1 = await e.post('/api/auth/otp/send', { email: 'e1@test.example' });
  assert.equal(e1.status, 200); assert.match(e1.data.dev_code, /^\d{6}$/);
  const wrongTarget = await e.call('POST', '/api/auth/register', { ...base, email: 'someone-else@test.example', phone: '9811100002', verify_via: 'email', otp: e1.data.dev_code });
  assert.equal(wrongTarget.status, 400);
  const okE = await e.call('POST', '/api/auth/register', { ...base, email: 'e1@test.example', phone: '9811100002', verify_via: 'email', otp: e1.data.dev_code });
  assert.equal(okE.status, 200, JSON.stringify(okE.data));
});

test('registration for customers and bakeries; bakeries start unverified', async () => {
  ctx.cust = new Client();
  const r = await ctx.cust.post('/api/auth/register', { name: 'Priya Sharma', email: 'priya@test.example', phone: '9876500001', password: 'Passw0rdTest', accept_terms: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, 'customer');
  assert.equal((await new Client().post('/api/auth/register', { name: 'Dup', email: 'priya@test.example', phone: '9876500001', password: 'Passw0rdTest', accept_terms: true })).status, 409);

  ctx.b = [];
  const variants = [
    {}, // 1: shop, serves area A
    {}, // 2: home, serves area A
    { area_ids: [ctx.areaB] }, // 3: serves a different area (must NOT match)
    { offers_eggless: false }, // 4: no eggless (must NOT match eggless request)
    { categories: ['Wedding'] }, // 5: does not make birthday cakes (must NOT match)
  ];
  for (let i = 0; i < variants.length; i++) {
    const c = new Client();
    const res = await c.post('/api/auth/register-bakery', bakeryPayload(i + 1, variants[i]));
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.bakery.status, 'pending');
    ctx.b.push(c);
  }
  // unverified bakery cannot quote or receive requests
  const profile = await ctx.b[0].get('/api/bakery/me');
  assert.equal(profile.data.status, 'pending', JSON.stringify(profile.data));
});

test('admin verifies bakeries', async () => {
  ctx.admin = new Client();
  assert.equal((await ctx.admin.post('/api/auth/login', { email: 'admin@test.example', password: 'AdminPass123' })).status, 200);
  const list = await ctx.admin.get('/api/admin/bakeries?status=pending');
  assert.equal(list.data.length, 5);
  assert.equal((await ctx.cust.get('/api/admin/overview')).status, 403);
  // upload a licence doc as bakery 1 and a portfolio image
  const fd = new FormData(); fd.append('label', 'FSSAI'); fd.append('files', new Blob([Buffer.from('%PDF-1.4 test document body')]), 'lic.pdf');
  assert.equal((await ctx.b[0].call('POST', '/api/bakery/documents', fd)).status, 200);
  const fd2 = new FormData(); fd2.append('images', new Blob([PNG], { type: 'image/png' }), 'cake.png');
  assert.equal((await ctx.b[0].call('POST', '/api/bakery/portfolio', fd2)).status, 200);
  const bad = new FormData(); bad.append('images', new Blob([Buffer.from('<script>alert(1)</script> not an image')], { type: 'image/png' }), 'evil.png');
  assert.equal((await ctx.b[0].call('POST', '/api/bakery/portfolio', bad)).status, 400);
  for (const b of list.data) {
    const r = await ctx.admin.post(`/api/admin/bakeries/${b.id}/status`, { action: 'approve' });
    assert.equal(r.status, 200);
  }
  const pub = await new Client().get('/api/bakeries');
  assert.equal(pub.data.length, 5);
  assert.ok(pub.data.every((b) => !('phone' in b) && !('email' in b)), 'public bakery data must not expose contact details');
});

test('customer posts one request; only matching bakeries receive it', async () => {
  const fd = new FormData();
  fd.append('data', JSON.stringify({
    cake_type: 'Birthday', flavor: 'Vanilla', servings: 12, shape: 'Round', design_notes: 'Unicorn theme like the photo',
    egg_pref: 'eggless', fulfilment: 'either', delivery_date: futureDate(4), delivery_time: '17:00',
    city_id: ctx.cityId, area_id: ctx.areaA, delivery_address: '12 Rose Villa, Kukatpally, Hyderabad', budget: 2500, notes: 'No nuts please',
  }));
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
  const res = await ctx.cust.call('POST', '/api/requests', fd);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  ctx.requestId = res.data.id;
  assert.equal(res.data.matched, 2, 'only bakeries 1 and 2 qualify');

  // request without image is rejected
  const fd2 = new FormData(); fd2.append('data', JSON.stringify({ cake_type: 'Birthday', flavor: 'Vanilla', servings: 12, egg_pref: 'either', fulfilment: 'pickup', delivery_date: futureDate(4), delivery_time: '17:00', city_id: ctx.cityId, area_id: ctx.areaA }));
  assert.equal((await ctx.cust.call('POST', '/api/requests', fd2)).status, 400);
  // too-soon delivery rejected
  const fd3 = new FormData(); fd3.append('data', JSON.stringify({ cake_type: 'Birthday', flavor: 'Vanilla', servings: 12, egg_pref: 'either', fulfilment: 'pickup', delivery_date: futureDate(0), delivery_time: '00:30', city_id: ctx.cityId, area_id: ctx.areaA }));
  fd3.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
  assert.equal((await ctx.cust.call('POST', '/api/requests', fd3)).status, 400);
});

test('privacy: bakeries see cake details only; reference images are access-controlled', async () => {
  const view = await ctx.b[0].get(`/api/bakery/requests/${ctx.requestId}`);
  assert.equal(view.status, 200);
  const text = JSON.stringify(view.data);
  assert.ok(!text.includes('Priya'), 'customer name hidden');
  assert.ok(!text.includes('Rose Villa'), 'street address hidden');
  assert.ok(!text.includes('9876500001'), 'phone hidden');
  assert.equal(view.data.request.area.length > 0, true);
  const imgId = view.data.request.images[0];
  assert.equal((await ctx.b[0].call('GET', `/api/files/${imgId}`, undefined, { raw: true })).status, 200);
  assert.equal((await ctx.cust.call('GET', `/api/files/${imgId}`, undefined, { raw: true })).status, 200);
  // unrelated bakery (not matched) cannot see the request or the image
  assert.equal((await ctx.b[2].get(`/api/bakery/requests/${ctx.requestId}`)).status, 404);
  assert.equal((await ctx.b[2].call('GET', `/api/files/${imgId}`, undefined, { raw: true })).status, 403);
  assert.equal((await new Client().call('GET', `/api/files/${imgId}`, undefined, { raw: true })).status, 401);
  // another customer cannot read it either
  const other = new Client();
  await other.post('/api/auth/register', { name: 'Other Person', email: 'other@test.example', phone: '9876500002', password: 'Passw0rdTest', accept_terms: true });
  assert.equal((await other.call('GET', `/api/files/${imgId}`, undefined, { raw: true })).status, 403);
  assert.equal((await other.get(`/api/requests/${ctx.requestId}`)).status, 404);
  // licence documents are private
  const me = await ctx.b[0].get('/api/bakery/me');
  const docFile = me.data.documents[0].file_id;
  assert.equal((await ctx.cust.call('GET', `/api/files/${docFile}`, undefined, { raw: true })).status, 403);
  assert.equal((await ctx.admin.call('GET', `/api/files/${docFile}`, undefined, { raw: true })).status, 200);
  // portfolio is public
  assert.equal((await new Client().call('GET', `/api/files/${me.data.images[0].file_id}`, undefined, { raw: true })).status, 200);
  // uploaded files can never execute: sandboxed CSP + nosniff
  const hdr = await ctx.cust.call('GET', `/api/files/${imgId}`, undefined, { raw: true });
  assert.match(hdr.headers.get('content-security-policy'), /sandbox/);
  // regression: the response must be exactly the image bytes, typed as an image (not a JSON reply appended to it)
  assert.equal(hdr.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await hdr.arrayBuffer()), PNG);
});

test('bakeries quote independently with validated pricing', async () => {
  const base = { feasibility: 'yes', breakdown: [{ label: 'Cake (1.2 kg)', amount: 1500 }, { label: 'Design', amount: 400 }], delivery_charge: 9999, // ignored: the platform sets the delivery charge
   
    confirmed_flavor: 'Vanilla', confirmed_weight_kg: 1.2, confirmed_servings: 12, prep_hours: 24, offers_delivery: true, offers_pickup: true, validity_hours: 24, notes: 'Happy to make this!' };
  // missing price lines
  const bad = await ctx.b[0].post(`/api/bakery/requests/${ctx.requestId}/quote`, { ...base, breakdown: [] });
  assert.equal(bad.status, 400);
  const q1 = await ctx.b[0].post(`/api/bakery/requests/${ctx.requestId}/quote`, base);
  assert.equal(q1.status, 200, JSON.stringify(q1.data));
  const q2 = await ctx.b[1].post(`/api/bakery/requests/${ctx.requestId}/quote`, { ...base, feasibility: 'with_changes', design_note: 'Simpler topper', breakdown: [{ label: 'Cake', amount: 1300 }] });
  assert.equal(q2.status, 200);
  // unmatched bakery cannot quote
  assert.equal((await ctx.b[2].post(`/api/bakery/requests/${ctx.requestId}/quote`, base)).status, 404);
  // with_changes needs a note
  assert.equal((await ctx.b[1].post(`/api/bakery/requests/${ctx.requestId}/quote`, { ...base, feasibility: 'with_changes' })).status, 400);

  const cmp = await ctx.cust.get(`/api/requests/${ctx.requestId}`);
  assert.equal(cmp.status, 200);
  assert.equal(cmp.data.quotes.length, 2);
  const totals = cmp.data.quotes.map((q) => q.total).sort((a, b) => a - b);
  assert.deepEqual(totals, [1300, 1900], 'a quote is the bakery’s price only; delivery is added at booking');
  assert.equal(cmp.data.counts.matched, 2);
  ctx.quotes = Object.fromEntries(cmp.data.quotes.map((q) => [q.total, q]));
});

test('accept -> booking -> confirmed order; other quotes released', async () => {
  const pick = ctx.quotes[1900];
  const acc = await ctx.cust.post(`/api/quotations/${pick.id}/accept`);
  assert.equal(acc.status, 200);
  ctx.orderId = acc.data.order_id;
  // not a confirmed order yet; bakery cannot see it
  const pending = await ctx.cust.get(`/api/orders/${ctx.orderId}`);
  assert.equal(pending.data.order.status, 'pending_booking');
  assert.equal((await ctx.b[0].get(`/api/orders/${ctx.orderId}`)).status, 403);
  // can't accept a second quote while one is awaiting booking
  assert.equal((await ctx.cust.post(`/api/quotations/${ctx.quotes[1300].id}/accept`)).status, 409);
  // booking validation
  const noAddr = await ctx.cust.post(`/api/orders/${ctx.orderId}/confirm`, { fulfilment: 'delivery', contact_name: 'Priya', contact_phone: '9876500001', payment_method: 'pay_later' });
  assert.equal(noAddr.status, 400);
  // online payment is not configured -> refused
  const online = await ctx.cust.post(`/api/orders/${ctx.orderId}/confirm`, { fulfilment: 'pickup', contact_name: 'Priya', contact_phone: '9876500001', payment_method: 'online' });
  assert.equal(online.status, 400);
  const ok = await ctx.cust.post(`/api/orders/${ctx.orderId}/confirm`, { fulfilment: 'delivery', contact_name: 'Priya Sharma', contact_phone: '9876500001', delivery_address: '12 Rose Villa, Kukatpally, Hyderabad', delivery_pincode: '500072', payment_method: 'pay_later' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const o = await ctx.cust.get(`/api/orders/${ctx.orderId}`);
  assert.equal(o.data.order.status, 'confirmed');
  assert.equal(o.data.order.total, 2000);
  // bakery now sees customer's contact + address
  const bo = await ctx.b[0].get(`/api/orders/${ctx.orderId}`);
  assert.equal(bo.status, 200);
  assert.equal(bo.data.customer.phone, '9876500001');
  assert.ok(!JSON.stringify(bo.data).includes('Rose Villa'), 'the address is for the rider, not the bakery');
  // the losing bakery learns the request went elsewhere, and cannot view that order
  assert.equal((await ctx.b[1].get(`/api/orders/${ctx.orderId}`)).status, 403);
  const cmp = await ctx.cust.get(`/api/requests/${ctx.requestId}`);
  assert.equal(cmp.data.request.status, 'booked');
});

test('order tracking, completion, review, reply', async () => {
  assert.equal((await ctx.cust.post(`/api/orders/${ctx.orderId}/status`, {})).status, 403, 'customers cannot advance orders');
  const step = async (who) => { const r = await who.post(`/api/orders/${ctx.orderId}/status`, {}); return r.data.status || r.status; };
  assert.equal(await step(ctx.admin), 403, 'the bakery does the baking steps');
  assert.equal(await step(ctx.b[0]), 'preparing');
  // the customer can ask for a photo only once the cake is ready
  assert.equal((await ctx.cust.post(`/api/orders/${ctx.orderId}/photo-request`)).status, 409);
  assert.equal(await step(ctx.b[0]), 'ready');
  assert.equal((await ctx.cust.post(`/api/orders/${ctx.orderId}/photo-request`)).status, 200);
  assert.ok((await ctx.b[0].get('/api/notifications')).data.items.some((n) => n.type === 'photo_request'));
  const photo = () => { const fd = new FormData(); fd.append('images', new Blob([PNG], { type: 'image/png' }), 'cake.png'); return fd; };
  assert.equal((await ctx.b[1].call('POST', `/api/orders/${ctx.orderId}/photos`, photo())).status, 403, 'only the bakery that made it');
  assert.equal((await ctx.b[0].call('POST', `/api/orders/${ctx.orderId}/photos`, photo())).status, 200);
  const seen = (await ctx.cust.get(`/api/orders/${ctx.orderId}`)).data;
  assert.equal(seen.photos.length, 1);
  for (const [who, status] of [[ctx.cust, 200], [ctx.b[0], 200], [ctx.admin, 200], [ctx.b[1], 403], [new Client(), 401]]) {
    assert.equal((await who.call('GET', `/api/files/${seen.photos[0]}`, undefined, { raw: true })).status, status);
  }
  // Delivery is not the bakery's job, and the cake can't leave until our team has a rider.
  assert.equal(await step(ctx.b[0]), 403);
  assert.equal(await step(ctx.admin), 400);
  assert.equal((await ctx.admin.get('/api/admin/overview')).data.riders_needed, 1);
  assert.equal((await ctx.admin.get('/api/admin/deliveries')).data[0].id, ctx.orderId);
  const rider = { name: 'Ravi', phone: '9000011111', link: 'https://track.example/1' };
  assert.equal((await ctx.b[0].post(`/api/admin/orders/${ctx.orderId}/rider`, rider)).status, 403);
  assert.equal((await ctx.admin.post(`/api/admin/orders/${ctx.orderId}/rider`, { ...rider, link: 'javascript:alert(1)' })).status, 400);
  assert.equal((await ctx.admin.post(`/api/admin/orders/${ctx.orderId}/rider`, rider)).status, 200);
  assert.deepEqual((await ctx.cust.get(`/api/orders/${ctx.orderId}`)).data.rider, rider);
  assert.equal(await step(ctx.admin), 'out_for_delivery');
  assert.equal(await step(ctx.b[0]), 403, 'only our team marks a delivery as delivered');
  assert.equal(await step(ctx.admin), 'delivered');
  assert.equal(await step(ctx.admin), 400);
  const rv0 = await ctx.cust.post(`/api/orders/${ctx.orderId}/review`, { rating: 5, title: 'Lovely', body: 'Looked just like the photo.' });
  assert.equal(rv0.status, 200);
  assert.equal((await ctx.cust.post(`/api/orders/${ctx.orderId}/review`, { rating: 4 })).status, 409, 'one review per order');
  assert.equal((await ctx.cust.post(`/api/orders/${ctx.orderId}/complete`)).status, 200);
  const done = await ctx.cust.get(`/api/orders/${ctx.orderId}`);
  assert.equal(done.data.order.status, 'completed');
  assert.ok(done.data.events.length >= 6);
  // pilot: no commission is charged
  const stats = await ctx.b[0].get('/api/bakery/stats');
  assert.equal(stats.data.earnings.earned, 1900);
  assert.equal(stats.data.earnings.commission, 0);
  // review shows publicly with an abbreviated name and real aggregate stats
  const bakeryId = done.data.bakery.id;
  const pub = await new Client().get(`/api/bakeries/${bakeryId}/reviews`);
  assert.equal(pub.data.reviews.length, 1);
  assert.equal(pub.data.reviews[0].reviewer, 'Priya S.');
  assert.equal(pub.data.stats.avg_rating, 5);
  const mine = await ctx.b[0].get('/api/reviews/mine');
  assert.equal((await ctx.b[0].post(`/api/reviews/${mine.data.received[0].id}/reply`, { reply: 'Thank you!' })).status, 200);
  // bakery 2 cannot reply to bakery 1's review
  assert.equal((await ctx.b[1].post(`/api/reviews/${mine.data.received[0].id}/reply`, { reply: 'hijack' })).status, 403);
});

test('cancellation and dispute flow with admin resolution', async () => {
  // second request, booked then cancelled by the bakery
  const mk = async () => {
    const fd = new FormData();
    fd.append('data', JSON.stringify({ cake_type: 'Birthday', flavor: 'Vanilla', weight_kg: 1, egg_pref: 'either', fulfilment: 'pickup', delivery_date: futureDate(5), delivery_time: '12:00', city_id: ctx.cityId, area_id: ctx.areaA }));
    fd.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
    return (await ctx.cust.call('POST', '/api/requests', fd)).data.id;
  };
  const rid = await mk();
  const quote = { feasibility: 'yes', breakdown: [{ label: 'Cake', amount: 900 }], confirmed_flavor: 'Vanilla', confirmed_weight_kg: 1, prep_hours: 12, offers_delivery: false, offers_pickup: true, validity_hours: 12 };
  assert.equal((await ctx.b[1].post(`/api/bakery/requests/${rid}/quote`, quote)).status, 200);
  const qid = (await ctx.cust.get(`/api/requests/${rid}`)).data.quotes[0].id;
  const oid = (await ctx.cust.post(`/api/quotations/${qid}/accept`)).data.order_id;
  // customer abandons before confirming -> hold released, request reopens
  assert.equal((await ctx.cust.post(`/api/orders/${oid}/cancel`, {})).status, 200);
  assert.equal((await ctx.cust.get(`/api/requests/${rid}`)).data.request.status, 'open');
  const oid2 = (await ctx.cust.post(`/api/quotations/${qid}/accept`)).data.order_id;
  assert.equal((await ctx.cust.post(`/api/orders/${oid2}/confirm`, { fulfilment: 'pickup', contact_name: 'Priya', contact_phone: '9876500001', payment_method: 'pay_later' })).status, 200);
  assert.equal((await ctx.b[1].post(`/api/orders/${oid2}/cancel`, {})).status, 400, 'reason required');
  assert.equal((await ctx.b[1].post(`/api/orders/${oid2}/cancel`, { reason: 'Oven broke down, sorry' })).status, 200);
  const rep = await ctx.cust.post('/api/reports', { order_id: oid2, type: 'dispute', subject: 'Late cancellation', description: 'Bakery cancelled with short notice, please review.' });
  assert.equal(rep.status, 200);
  assert.equal((await ctx.b[0].post('/api/reports', { order_id: oid2, type: 'issue', subject: 'Not my order', description: 'I should not be able to report this.' })).status, 403);
  const reports = await ctx.admin.get('/api/admin/reports?status=active');
  assert.ok(reports.data.some((r) => r.type === 'cancellation'), 'cancellation auto-logged');
  const disp = reports.data.find((r) => r.type === 'dispute');
  assert.equal((await ctx.admin.post(`/api/admin/reports/${disp.id}`, { status: 'resolved' })).status, 400, 'resolution note required');
  assert.equal((await ctx.admin.post(`/api/admin/reports/${disp.id}`, { status: 'resolved', resolution: 'Warned bakery.' })).status, 200);
  const notes = await ctx.cust.get('/api/notifications');
  assert.ok(notes.data.unread > 0);
});

test('admin overview, settings (commission off during pilot), city expansion', async () => {
  const ov = await ctx.admin.get('/api/admin/overview');
  assert.equal(ov.status, 200);
  assert.equal(ov.data.orders.completed, 1);
  assert.equal(ov.data.orders.gmv >= 2000, true);
  assert.equal(ov.data.orders.commission, 0);
  const st = await ctx.admin.get('/api/admin/settings');
  assert.equal(st.data.settings.pilot_free, 'true');
  assert.equal((await ctx.admin.put('/api/admin/settings', { commission_percent: 99 })).status, 400);
  assert.equal((await ctx.admin.put('/api/admin/settings', { commission_enabled: true, commission_percent: 10 })).status, 200);
  const city = await ctx.admin.post('/api/admin/cities', { name: 'Bengaluru', state: 'Karnataka' });
  assert.equal(city.status, 200);
  assert.equal((await ctx.admin.post(`/api/admin/cities/${city.data.id}/areas`, { names: ['Indiranagar', 'Koramangala'] })).data.added, 2);
  const cfg = await new Client().get('/api/config');
  assert.ok(cfg.data.cities.find((c) => c.name === 'Bengaluru').areas.length === 2);
  // suspended customers are locked out
  const users = await ctx.admin.get('/api/admin/users?role=customer&q=other@');
  assert.equal((await ctx.admin.post(`/api/admin/users/${users.data[0].id}/status`, { status: 'suspended' })).status, 200);
  assert.equal((await new Client().post('/api/auth/login', { email: 'other@test.example', password: 'Passw0rdTest' })).status, 403);
});

test('other bakes: a brownies request needs only photo, quantity, date and area; quoted in pieces', async () => {
  // Bakery 1 adds brownies to what it makes (with a 1 kg minimum cake size, which must not apply to pieces).
  const bc = ctx.b[0];
  const { password, accept_terms, email, ...profile } = bakeryPayload(1, { categories: ['Birthday', 'Anniversary', 'Brownies'], min_weight_kg: 1 });
  const upd = await bc.call('PUT', '/api/bakery/me', profile);
  assert.equal(upd.status, 200, JSON.stringify(upd.data));

  // Minimal request: no flavour, no address, pieces instead of weight.
  const fd = new FormData();
  fd.append('data', JSON.stringify({ cake_type: 'Brownies', servings: 12, egg_pref: 'either', fulfilment: 'either', delivery_date: futureDate(6), delivery_time: '17:00', city_id: ctx.cityId, area_id: ctx.areaA }));
  fd.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
  const res = await ctx.cust.call('POST', '/api/requests', fd);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.matched, 1, 'only the bakery that makes brownies gets it');
  const reqId = res.data.id;
  assert.equal((await ctx.cust.get(`/api/requests/${reqId}`)).data.request.flavor, 'Any flavour');

  // A request with no quantity is refused with a "pieces" message.
  const fd2 = new FormData();
  fd2.append('data', JSON.stringify({ cake_type: 'Brownies', egg_pref: 'either', fulfilment: 'either', delivery_date: futureDate(6), delivery_time: '17:00', city_id: ctx.cityId, area_id: ctx.areaA }));
  fd2.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
  const bad = await ctx.cust.call('POST', '/api/requests', fd2);
  assert.equal(bad.status, 400);
  assert.ok(JSON.stringify(bad.data).includes('pieces'));

  // The bakery quotes in pieces; no weight needed (and its 1 kg minimum cake size does not apply).
  const quote = { feasibility: 'yes', breakdown: [{ label: 'Brownies', amount: 600 }], delivery_charge: 0, confirmed_flavor: 'Walnut',
    confirmed_servings: 12, prep_hours: 24, offers_delivery: true, offers_pickup: true, validity_hours: 24 };
  assert.equal((await bc.post(`/api/bakery/requests/${reqId}/quote`, { ...quote, confirmed_servings: null })).status, 400);
  const q = await bc.post(`/api/bakery/requests/${reqId}/quote`, quote);
  assert.equal(q.status, 200, JSON.stringify(q.data));
  const cmp = await ctx.cust.get(`/api/requests/${reqId}`);
  assert.equal(cmp.data.quotes[0].confirmed_servings, 12);
});

test('areas: a customer can type an area that is not listed; it goes to bakeries across the city', async () => {
  const send = async (extra) => {
    const fd = new FormData();
    fd.append('data', JSON.stringify({ cake_type: 'Birthday', weight_kg: 1, egg_pref: 'either', fulfilment: 'either', delivery_date: futureDate(7), delivery_time: '17:00', city_id: ctx.cityId, ...extra }));
    fd.append('images', new Blob([PNG], { type: 'image/png' }), 'ref.png');
    return ctx.cust.call('POST', '/api/requests', fd);
  };
  // Neither a listed area nor a typed one: refused.
  assert.equal((await send({})).status, 400);

  const res = await send({ area_name: '  Sunshine   Valley Colony ' });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  // Bakery 3 only serves area B, but an unlisted area reaches bakeries across the city.
  assert.equal((await ctx.b[2].get(`/api/bakery/requests/${res.data.id}`)).status, 200);
  const r = await ctx.cust.get(`/api/requests/${res.data.id}`);
  assert.equal(r.data.request.area, 'Sunshine Valley Colony');
  // The typed area is saved switched off, so it is not offered in the public list until an admin turns it on.
  const cfg = await new Client().get('/api/config');
  assert.ok(!cfg.data.cities.find((c) => c.id === ctx.cityId).areas.some((a) => a.name === 'Sunshine Valley Colony'));
  const cities = await ctx.admin.get('/api/admin/cities');
  assert.ok(cities.data.find((c) => c.id === ctx.cityId).areas.some((a) => a.name === 'Sunshine Valley Colony' && !a.active));
  const notes = await ctx.admin.get('/api/notifications');
  assert.ok(JSON.stringify(notes.data).includes('Sunshine Valley Colony'));

  // Typing a listed area's name (any capitals) uses that area, and does not create a copy.
  const listed = cfg.data.cities.find((c) => c.id === ctx.cityId).areas.find((a) => a.id === ctx.areaA);
  const res2 = await send({ area_name: listed.name.toUpperCase() });
  assert.equal(res2.status, 200);
  assert.equal((await ctx.cust.get(`/api/requests/${res2.data.id}`)).data.request.area_id, ctx.areaA);
});
