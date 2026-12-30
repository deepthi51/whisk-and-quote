// WhatsApp alerts and price replies: unit checks plus an end-to-end run against a fake Meta Graph API server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waNumber, whatsappConfigured, sendTemplate } from '../server/whatsapp.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8200 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wq-wa-'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const futureDate = (days) => new Date(Date.now() + days * 86400_000 + 5.5 * 3600_000).toISOString().slice(0, 10);

// ---- fake Meta server ----
const sent = []; const media = [];
let failNext = 0;
const meta = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    if (failNext > 0) { failNext -= 1; res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"boom"}}'); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url.endsWith('/media')) { media.push(body); return res.end(`{"id":"photo-${media.length}"}`); }
    const id = `wamid.${sent.length + 1}.${Math.random()}`;
    sent.push({ id, url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    res.end(JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id }] }));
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
      WHATSAPP_TOKEN: 'test-token', WHATSAPP_PHONE_NUMBER_ID: '1234567890', WHATSAPP_APP_SECRET: 'app-secret', WHATSAPP_VERIFY_TOKEN: 'verify-me', WHATSAPP_API_URL: `http://127.0.0.1:${meta.address().port}`,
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

test('WhatsApp is off unless all Meta settings are present, and the kill switch wins', async () => {
  const keep = { ...process.env };
  try {
    for (const k of ['TOKEN', 'PHONE_NUMBER_ID', 'APP_SECRET', 'VERIFY_TOKEN']) { delete process.env[`WHATSAPP_${k}`]; }
    assert.equal(whatsappConfigured(), false);
    assert.deepEqual(await sendTemplate('9876543210', 'bakery_approved', ['X']), null);
    Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_APP_SECRET: 's' });
    assert.equal(whatsappConfigured(), false);
    Object.assign(process.env, { WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_VERIFY_TOKEN: 'v' });
    assert.equal(whatsappConfigured(), true);
    process.env.WHATSAPP_ENABLED = 'false';
    assert.equal(whatsappConfigured(), false);
  } finally { process.env = keep; }
});

const ctx = {};

test('baker gets a WhatsApp message when approved, and only once', async () => {
  assert.match(logs, /WhatsApp for bakers: live/);
  const cfg = (await new Client().get('/api/config')).data;
  ctx.cityId = cfg.cities[0].id; ctx.areaA = cfg.cities[0].areas[0].id; ctx.areaB = cfg.cities[0].areas[1].id;
  const payload = (n, over = {}) => ({
    name: `WA Bakery ${n}`, owner_name: `Owner ${n}`, email: `wa${n}@test.example`, phone: `98765 432${10 + n}`, password: 'Passw0rdTest',
    type: 'home', city_id: ctx.cityId, address: `${n} Test Street`, pincode: '500072', serves_all_city: false, area_ids: [ctx.areaA],
    description: 'Test', categories: ['Birthday', 'Cupcakes'], flavors: ['Vanilla'], offers_egg: true, offers_eggless: true, min_weight_kg: 0.5,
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

const ask = async (over = {}, photo = true) => {
  if (!ctx.cust) {
    ctx.cust = new Client();
    assert.equal((await ctx.cust.post('/api/auth/register', { name: 'Asha Rao', email: 'asha@test.example', phone: '9876511111', password: 'Passw0rdTest', accept_terms: true })).status, 200);
  }
  const fd = new FormData();
  fd.append('data', JSON.stringify({
    cake_type: 'Birthday', flavor: 'Vanilla', weight_kg: 1, shape: 'Round', egg_pref: 'eggless', fulfilment: 'delivery', delivery_date: futureDate(4), delivery_time: '17:00',
    city_id: ctx.cityId, area_id: ctx.areaA, delivery_address: '7 Lotus Lane, Hyderabad', design_notes: 'Pink roses\non top', budget: 2000, ...over }));
  const webp = Buffer.concat([Buffer.from('RIFF\x16\0\0\0WEBPVP8X\x0a\0\0\0', 'latin1'), Buffer.alloc(10)]);
  fd.append('images', photo ? new Blob([PNG], { type: 'image/png' }) : new Blob([webp], { type: 'image/webp' }), photo ? 'ref.png' : 'ref.webp');
  const n = sent.length;
  const res = await ctx.cust.call('POST', '/api/requests', fd);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.matched, 1);
  assert.ok(await waitFor(() => sent.length > n), logs);
  return { id: res.data.id, msg: sent[n] };
};
const quotes = async (id) => (await ctx.cust.get(`/api/requests/${id}`)).data.quotes;

test('only matching bakers get a new request, with its photo and without customer details', async () => {
  sent.length = 0;
  const { id, msg } = await ask();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(sent.length, 1, 'the bakery in the other area gets nothing');
  const m = msg.body;
  assert.equal(m.to, '919876543211');
  assert.equal(m.template.name, 'cake_request_photo');
  const area = (await new Client().get('/api/config')).data.cities[0].areas[0].name;
  assert.deepEqual(m.template.components[0], { type: 'header', parameters: [{ type: 'image', image: { id: 'photo-1' } }] });
  assert.ok(media[0].includes(PNG.subarray(0, 40)), 'the photo itself goes to Meta, not a public link');
  const day = new Date(`${futureDate(4)}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  assert.deepEqual(m.template.components[1].parameters.map((p) => p.text),
    [String(id), 'Birthday cake, 1 kg, Vanilla, Round, eggless, budget ₹2,000', area, `${day}, 5:00 pm`, 'Pink roses on top']);
  const raw = JSON.stringify(m);
  for (const secret of ['Asha', '9876511111', 'Lotus', 'asha@test.example']) assert.ok(!raw.includes(secret), `must not leak ${secret}`);
  ctx.r1 = { id, msg };
});

// ---- Replies, as Meta delivers them ----
let n = 0;
const deliver = (msg, { secret = 'app-secret', phoneId = '1234567890' } = {}) => {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: phoneId }, messages: [msg] } }] }] });
  return fetch(`${BASE}/api/whatsapp/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}` }, body: raw });
};
const FROM = '919876543211';
/** Sends a baker's message and returns our answer. */
const say = async (what, { from = FROM, context } = {}) => {
  const k = sent.length; n += 1;
  const r = await deliver({ from, id: `in.${n}`, timestamp: '1', ...(context && { context: { id: context } }), ...(typeof what === 'string' ? { type: 'text', text: { body: what } } : what) });
  assert.equal(r.status, 200);
  assert.ok(await waitFor(() => sent.length > k), 'an answer');
  assert.equal(sent[k].body.to, from);
  return sent[k];
};
const press = (reply, i) => say({ type: 'interactive', interactive: { type: 'button_reply', button_reply: reply.body.interactive.action.buttons[i].reply } }, { context: reply.id });
const textOf = (m) => m.body.text?.body ?? m.body.interactive.body.text;
const silent = async (p) => { const k = sent.length; const r = await p; await new Promise((res) => setTimeout(res, 250)); assert.equal(sent.length, k, 'no answer'); return r; };

test('the webhook accepts only Meta', async () => {
  const check = (q) => fetch(`${BASE}/api/whatsapp/webhook?${new URLSearchParams(q)}`);
  const ok = await check({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-me', 'hub.challenge': '4242' });
  assert.equal(await ok.text(), '4242');
  assert.equal((await check({ 'hub.mode': 'subscribe', 'hub.verify_token': 'nope', 'hub.challenge': '1' })).status, 403);
  const msg = { from: FROM, id: 'forged', type: 'text', text: { body: '1' } };
  assert.equal((await silent(deliver(msg, { secret: 'guess' }))).status, 403);
  assert.equal((await fetch(`${BASE}/api/whatsapp/webhook`, { method: 'POST', body: '{}' })).status, 403, 'unsigned');
  await silent(deliver({ ...msg, id: 'x1' }, { phoneId: 'another number' }));
  await silent(deliver({ ...msg, id: 'x2', from: '919999999999' })); // a stranger
  assert.equal((await fetch(`${BASE}/api/auth/logout`, { method: 'POST' })).status, 403, 'other calls keep their protection');
});

test('Meta’s later reports are logged, and a failure is shown to the admin once', async () => {
  const report = (status) => {
    const raw = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '1234567890' }, statuses: [status] } }] }] });
    return fetch(`${BASE}/api/whatsapp/webhook`, { method: 'POST', headers: { 'X-Hub-Signature-256': `sha256=${crypto.createHmac('sha256', 'app-secret').update(raw).digest('hex')}` }, body: raw });
  };
  await waitFor(() => /request \d+ to bakery \d+: accepted by Meta/.test(logs));
  assert.match(logs, /request \d+ to bakery \d+: accepted by Meta/);
  const bell = async () => (await ctx.admin.get('/api/notifications')).data;
  const count = async () => JSON.stringify(await bell()).split('whatsapp_failed').length - 1;
  const before_ = await count(); // the outage above
  assert.equal(before_, 1);
  await report({ id: ctx.r1.msg.id, status: 'delivered' });
  await report({ id: ctx.r1.msg.id, status: 'failed', errors: [{ code: 131049, title: 'Not delivered', error_data: { details: 'healthy ecosystem' } }] });
  await waitFor(() => /131049/.test(logs));
  assert.match(logs, /request \d+ to bakery \d+: delivered/);
  assert.match(logs, /request \d+ to bakery \d+: not delivered\. Meta error 131049: Not delivered\. healthy ecosystem/);
  assert.equal(await count(), 1, 'one unread reminder is enough');
});

test('a price reply reaches the customer only after the baker confirms it', async () => {
  const { id } = ctx.r1;
  const a = await say('Rs. 1,200/-');
  assert.match(textOf(a), new RegExp(`Request #${id}: Birthday cake\\n1 kg, Vanilla`));
  assert.match(textOf(a), /₹1,200/);
  assert.deepEqual(a.body.interactive.action.buttons.map((b) => b.reply.title), ['Send ₹1,200', 'Change price']);
  assert.equal((await quotes(id)).length, 0, 'not sent yet');

  assert.match(textOf(await press(a, 1)), /What is your price/);
  const b = await say('1350');
  assert.match(textOf(await press(b, 0)), /₹1,350 was sent/);
  const [q] = await quotes(id);
  assert.deepEqual([q.cake_price, q.total, q.confirmed_flavor, q.confirmed_weight_kg, q.prep_hours, q.offers_pickup], [1350, 1350, 'Vanilla', 1, 12, true]);
  assert.match(textOf(await press(b, 0)), /already sent/);

  // changing it later: swipe on the request, then "yes" instead of the button
  assert.match(textOf(await say('1500')), /No request is waiting/);
  await say('1500 only', { context: ctx.r1.msg.id });
  assert.equal((await quotes(id))[0].total, 1350);
  assert.match(textOf(await say('Yes')), /₹1,500 was sent/);
  assert.equal((await quotes(id))[0].total, 1500);
});

test('with several requests open, the price goes to the right one', async () => {
  const cup = await ask({ cake_type: 'Cupcakes', flavor: null, weight_kg: null, servings: 12, shape: null, design_notes: null, budget: null }, false);
  assert.equal(cup.msg.body.template.name, 'cake_request', 'WhatsApp can’t show this photo type, so the text version is used');
  assert.equal(cup.msg.body.template.components[0].type, 'body');
  assert.equal(cup.msg.body.template.components[0].parameters.at(-1).text, 'none');
  const two = await ask({ weight_kg: 2 });

  const which = textOf(await say('900'));
  assert.match(which, /2 requests waiting/);
  assert.ok(which.includes(`#${cup.id} Cupcakes`) && which.includes(`#${two.id} Birthday cake`));
  assert.match(textOf(await say('900', { context: cup.msg.id })), new RegExp(`Request #${cup.id}: Cupcakes\\n12 pieces, Vanilla`));
  const r = await say(`#${cup.id} 950 Red velvet`);
  assert.match(textOf(r), /12 pieces, Red velvet/);
  await press(r, 0);
  assert.deepEqual((await quotes(cup.id)).map((q) => [q.total, q.confirmed_flavor, q.confirmed_servings]), [[950, 'Red velvet', 12]]);
  assert.equal((await quotes(two.id)).length, 0);
  assert.match(textOf(await say('1800 Mango')), /asked for Vanilla/);
  assert.match(textOf(await say('#9999 1800')), /can’t find/);

  // not a price
  for (const t of ['1-2 thousand', 'can I call?', '1200 per kg', '2 kg', '1.2k', '0']) assert.match(textOf(await say(t)), /only read a price/, t);
  assert.match(textOf(await say({ type: 'image', image: { id: '1' } })), /only read a price/);
  await silent(deliver({ from: FROM, id: 'react', type: 'reaction', reaction: { emoji: '👍' } }));
  await silent(deliver({ from: FROM, id: `in.${n}`, type: 'text', text: { body: '5' } })); // Meta repeats a message

  // another baker can neither press this baker's button nor price a request they never got
  const mine = await say('1800', { context: two.msg.id });
  assert.match(textOf(await press({ ...mine }, 0).then((x) => x)), /₹1,800 was sent/);
  assert.match(textOf(await say(`#${two.id} 10`, { from: '919876543212' })), /can’t find/);
  const stolen = await say({ type: 'interactive', interactive: { type: 'button_reply', button_reply: mine.body.interactive.action.buttons[0].reply } }, { from: '919876543212' });
  assert.match(textOf(stolen), /doesn’t work/);
  ctx.r2 = two;
});

test('the baker hears about a booking, and can’t change the price after it', async () => {
  const [q] = await quotes(ctx.r2.id);
  const oid = (await ctx.cust.post(`/api/quotations/${q.id}/accept`)).data.order_id;
  const k = sent.length;
  const r = await ctx.cust.post(`/api/orders/${oid}/confirm`, { fulfilment: 'pickup', contact_name: 'Asha Rao', contact_phone: '9876511111', payment_method: 'pay_later' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(await waitFor(() => sent.length > k));
  assert.equal(sent[k].body.template.name, 'order_confirmed');
  assert.equal(sent[k].body.template.components[0].parameters[0].text, String(oid));
  assert.ok(!JSON.stringify(sent[k]).includes('Asha'));
  assert.match(textOf(await say('10', { context: ctx.r2.msg.id })), /closed/);
});

test('a suspended bakery gets no answer', async () => {
  await ctx.admin.post(`/api/admin/bakeries/${ctx.ids['WA Bakery 1']}/status`, { action: 'suspend', reason: 'Test' });
  await silent(deliver({ from: FROM, id: 'late', type: 'text', text: { body: '100' } }));
});
