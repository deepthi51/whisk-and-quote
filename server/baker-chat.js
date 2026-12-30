// What we tell bakers on WhatsApp, and what their replies do. A baker answers a request with a price, we read it back,
// and the customer gets it only after the baker presses "Send". Everything still works on the website too, and a
// WhatsApp failure is only logged: it never blocks approving a bakery, posting a request or booking.
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, now, UPLOAD_DIR } from './db.js';
import { HttpError, rateLimit } from './lib/app.js';
import { hoursFromNow, notifyAdmins, money, effectiveWeight, j } from './util.js';
import { isBakedItem } from './constants.js';
import { phoneRequired } from './otp.js';
import { quoteFor, submitQuote } from './quotes.js';
import { whatsappConfigured, sendTemplate, sendReply, uploadPhoto, waNumber } from './whatsapp.js';

// Every message leaves a line in the log: accepted or refused here, then delivered or failed when Meta reports back.
const labels = new Map(); // Meta's message id -> what it was, for the last few hundred messages
function problem(label, why) {
  console.error(`[whatsapp] ${label}: ${why}`);
  const title = 'A WhatsApp message to a baker failed';
  if (get("SELECT 1 FROM notifications WHERE type = 'whatsapp_failed' AND is_read = 0 AND created_at > ?", hoursFromNow(-24))) return; // one reminder is enough
  notifyAdmins('whatsapp_failed', title, `${label}: ${why}`.slice(0, 300), null);
}
function fire(label, p) {
  p.then((id) => {
    if (!id) return console.error(`[whatsapp] ${label}: not sent, there is no phone number`);
    labels.set(id, label);
    if (labels.size > 500) labels.delete(labels.keys().next().value);
    console.log(`[whatsapp] ${label}: accepted by Meta`);
  }).catch((e) => problem(label, e.message));
}
/** Meta tells us later what became of a message: sent, delivered, read or failed. */
export function reported(status) {
  const label = labels.get(status.id) || 'a message sent earlier';
  if (status.status === 'delivered') console.log(`[whatsapp] ${label}: delivered`);
  if (status.status === 'failed') problem(label, `not delivered. ${(status.errors || []).map((e) => `Meta error ${e.code}: ${[e.title, e.error_data?.details].filter(Boolean).join('. ')}`).join('; ') || 'Meta gave no reason.'}`);
}

// ---- Wording ----
const itemName = (r) => (isBakedItem(r.cake_type) ? r.cake_type : `${r.cake_type} cake`);
const sizeOf = (r) => (isBakedItem(r.cake_type) ? r.servings && `${r.servings} pieces` : r.weight_kg ? `${r.weight_kg} kg` : r.servings && `${r.servings} servings`);
const EGG = { egg: 'with egg', eggless: 'eggless', either: 'egg or eggless' };
const when = (r) => {
  const [hh, mm] = r.delivery_time.split(':').map(Number);
  const day = new Date(`${r.delivery_date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${day}, ${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
};
const short = (r) => [itemName(r), sizeOf(r), r.flavor, when(r)].filter(Boolean).join(', ');

// ---- Messages we start (Meta must have approved these templates; their texts are in the README) ----
export function alertBakeryApproved(bakery) {
  if (!whatsappConfigured() || bakery.is_demo) return;
  fire(`approval of bakery ${bakery.id}`, sendTemplate(bakery.phone, 'bakery_approved', [bakery.name]));
}

// One upload is enough for all the bakers who get the same request.
const uploads = new Map();
/** Meta's id for the request's photo, or null when there is none it can show (it takes JPG and PNG up to 5 MB). */
async function photoFor(requestId) {
  const f = get(`SELECT f.* FROM request_images i JOIN files f ON f.id = i.file_id
                  WHERE i.request_id = ? AND f.mime IN ('image/jpeg','image/png') AND f.size <= ? ORDER BY i.position LIMIT 1`, requestId, 5 * 1024 * 1024);
  if (!f) return null;
  if (!uploads.has(f.id)) {
    uploads.set(f.id, fs.promises.readFile(path.join(UPLOAD_DIR, f.stored_name)).then((b) => uploadPhoto(b, f.mime)));
    setTimeout(() => uploads.delete(f.id), 3600_000).unref();
  }
  return uploads.get(f.id).catch((e) => { uploads.delete(f.id); console.error(`[whatsapp] photo of request ${requestId}: ${e.message}`); return null; });
}

export function alertNewRequest(bakery, r, areaName) {
  if (!whatsappConfigured() || bakery.is_demo || r.is_demo) return;
  const item = [itemName(r), sizeOf(r), r.flavor, r.shape, EGG[r.egg_pref], r.budget && `budget ${money(r.budget)}`].filter(Boolean).join(', ');
  fire(`request ${r.id} to bakery ${bakery.id}`, (async () => {
    const photo = await photoFor(r.id);
    const id = await sendTemplate(bakery.phone, photo ? 'cake_request_photo' : 'cake_request',
      [r.id, item, areaName, when(r), [r.design_notes, r.notes].filter(Boolean).join(' / ') || 'none'], photo);
    remember(id, bakery.id, r.id, 'request');
    return id;
  })());
}

export function alertOrderConfirmed(bakery, order) {
  if (!whatsappConfigured() || bakery.is_demo || order.is_demo) return;
  const r = get('SELECT * FROM cake_requests WHERE id = ?', order.request_id);
  fire(`order ${order.id} to bakery ${bakery.id}`, sendTemplate(bakery.phone, 'order_confirmed', [order.id, `${itemName(r)}, ${sizeOf(r) || r.flavor}`, when(order)]));
}

// ---- Replies ----
// wa_messages remembers which request each of our messages was about:
//   request   a new request          asked    we asked for a (new) price for this request
//   confirm   "Send this price?"     sent     that price went to the customer        in   a baker's message (seen once)
const remember = (wamid, bakeryId, requestId, kind) =>
  wamid && run('INSERT OR IGNORE INTO wa_messages(wamid, bakery_id, request_id, kind, created_at) VALUES (?,?,?,?,?)', wamid, bakeryId, requestId, kind, now());

const NOT_A_FLAVOUR = /\b(kgs?|grams?|gm|per|each|pcs?|pieces?|hours?|hrs?|days?|k|hundred|thousand|lakh|plus|extra|delivery)\b/i;
/** "1200", "Rs. 1,200/-", "#12 1200", "1200 Rasmalai" → { request, price, flavor }. null when it isn't clearly a price. */
export function readPrice(text) {
  const m = /^(?:#\s*(\d{1,9})[\s:,-]+)?(?:(?:₹|rs\b\.?|inr\b)\s*)?(\d{1,3}(?:,\d{2,3})+|\d{1,6})(?:\.0{1,2})?(?!\d)\s*(?:\/-)?\s*(?:(?:rs|rupees|inr)\b\.?|₹)?\s*(?:only\b)?\s*[,.:-]?\s*([^\d]{2,60})?$/iu.exec(text.trim());
  if (!m) return null;
  const flavor = m[3]?.trim().replace(/[.!]+$/, '') || null;
  const price = Number(m[2].replace(/,/g, ''));
  if (!price || price > 500000 || (flavor && NOT_A_FLAVOUR.test(flavor))) return null;
  return { request: m[1] ? Number(m[1]) : null, price, flavor };
}

/** The rest of the quotation is what the website's form fills in: the customer's own choices, or the last quote sent. */
function quoteInput(bakery, r, price, flavor) {
  const q = quoteFor(r.id, bakery.id);
  const hoursLeft = (new Date(r.delivery_ts).getTime() - Date.now()) / 3600_000;
  const usual = q?.prep_hours ?? bakery.lead_time_hours;
  const own = r.flavor === 'Any flavour' ? j(bakery.flavors).find((x) => x !== 'Other / custom') : r.flavor;
  const weight = q?.confirmed_weight_kg || effectiveWeight(r) || 1;
  return {
    feasibility: q?.feasibility || 'yes', design_note: q?.design_note || null, notes: q?.notes || null,
    breakdown: [{ label: isBakedItem(r.cake_type) ? r.cake_type : 'Cake', amount: price }],
    confirmed_flavor: flavor || q?.confirmed_flavor || own || null,
    confirmed_weight_kg: weight,
    confirmed_servings: q?.confirmed_servings ?? r.servings ?? (isBakedItem(r.cake_type) ? null : Math.round(weight * 10)),
    prep_hours: usual <= hoursLeft - 1 ? usual : Math.max(1, Math.floor(hoursLeft / 2)),
    offers_pickup: q ? !!q.offers_pickup : !!bakery.offers_pickup || r.fulfilment === 'pickup', validity_hours: 24,
  };
}

const requestOf = (bakery, id) => get(`SELECT r.* FROM cake_requests r JOIN request_recipients rr ON rr.request_id = r.id
                                        WHERE r.id = ? AND rr.bakery_id = ? AND rr.status != 'declined'`, id, bakery.id);
const waiting = (bakery) => all(`SELECT r.* FROM cake_requests r JOIN request_recipients rr ON rr.request_id = r.id
                                  WHERE rr.bakery_id = ? AND rr.status IN ('pending','viewed') AND r.status = 'open' AND r.quotes_close_at > ?
                                  ORDER BY r.delivery_ts LIMIT 10`, bakery.id, now());
const closed = (r) => r.status !== 'open' || r.quotes_close_at < now();

/** Handles one message from a baker. Returns { text, buttons, kind, request, row }: what to answer, and what it is about. */
function answer(bakery, msg, context) {
  if (msg.type === 'interactive') {
    const [action, id] = String(msg.interactive?.button_reply?.id || '').split(':');
    const row = get("SELECT * FROM wa_messages WHERE id = ? AND bakery_id = ? AND kind IN ('confirm','sent')", Number(id) || 0, bakery.id);
    if (!row) return { text: 'That button doesn’t work any more. Please reply with your price.' };
    return action === 'send' ? sendPrice(bakery, row) : askAgain(row);
  }
  const text = msg.type === 'text' ? String(msg.text?.body || '') : '';
  const last = get("SELECT * FROM wa_messages WHERE bakery_id = ? AND kind != 'in' ORDER BY id DESC LIMIT 1", bakery.id);
  if (/^\s*(yes|ok|okay|send|send it|confirm)\s*[.!]*\s*$/i.test(text) && last?.kind === 'confirm' && last.created_at > hoursFromNow(-24)) return sendPrice(bakery, last);

  const got = readPrice(text);
  const list = waiting(bakery);
  if (!got) return { text: `Sorry, I can only read a price here. Please reply with one amount in rupees, like: 1200${list.length > 1 ? `\n\n${choose(list)}` : ''}\n\nTo ask the customer something or change the details, open the request on our website.` };

  // Which request? The number they typed, the message they replied to, the one we just asked about, or the only one waiting.
  let r;
  const id = got.request ?? context?.request_id ?? (last?.kind === 'asked' && last.created_at > hoursFromNow(-1) ? last.request_id : null);
  if (id) {
    r = requestOf(bakery, id);
    if (!r) return { text: `I can’t find request #${id} among yours. Please check the number.` };
  } else if (list.length === 1) [r] = list;
  else if (list.length) return { text: `You have ${list.length} requests waiting, so I need to know which one this is for.\n\n${choose(list)}` };
  else return { text: 'No request is waiting for your price right now. To change a price you already sent, swipe on that request and reply with the new price.' };

  if (closed(r) || quoteFor(r.id, bakery.id)?.status === 'accepted') return { text: `Request #${r.id} is closed, so its price can’t be sent or changed any more.` };
  if (got.flavor && r.flavor !== 'Any flavour' && got.flavor.toLowerCase() !== r.flavor.toLowerCase()) return { text: `The customer asked for ${r.flavor}. If you can make that, reply with only your price, like: ${got.price}\n\nTo offer something else, open the request on our website.`, kind: 'asked', request: r.id };
  const d = quoteInput(bakery, r, got.price, r.flavor === 'Any flavour' ? got.flavor : null);
  if (!d.confirmed_flavor) return { text: `Which flavour will you make? The customer is happy with any. Reply with the price and the flavour, like: ${got.price} Chocolate`, kind: 'asked', request: r.id };
  const { id: rowId } = run('INSERT INTO wa_messages(bakery_id, request_id, kind, price, flavor, created_at) VALUES (?,?,?,?,?,?)', bakery.id, r.id, 'confirm', got.price, d.confirmed_flavor, now());
  const size = isBakedItem(r.cake_type) ? `${d.confirmed_servings} pieces` : `${d.confirmed_weight_kg} kg`;
  return {
    text: `Request #${r.id}: ${itemName(r)}\n${size}, ${d.confirmed_flavor}\n${when(r)}\n\nYour price: ${money(got.price)}\nTime you need: ${d.prep_hours} hour${d.prep_hours === 1 ? '' : 's'}\n\nWe add the delivery charge separately. Shall I send this to the customer?`,
    buttons: [[`send:${rowId}`, `Send ${money(got.price)}`], [`change:${rowId}`, 'Change price']], row: rowId,
  };
}

const choose = (list) => `Swipe on the right request and reply with the price, or start with its number, like: #${list[0].id} 1200\n\n${list.map((r) => `#${r.id} ${short(r)}`).join('\n')}`;
const askAgain = (row) => (row.kind === 'sent' ? { text: `That price was already sent. To change it, reply with the new price for request #${row.request_id}.`, kind: 'asked', request: row.request_id }
  : { text: `No problem. What is your price for request #${row.request_id}?`, kind: 'asked', request: row.request_id });

function sendPrice(bakery, row) {
  if (row.kind === 'sent') return { text: `${money(row.price)} was already sent for request #${row.request_id}.` };
  const r = requestOf(bakery, row.request_id);
  if (!r) return { text: `Request #${row.request_id} is closed.` };
  submitQuote(bakery, r, quoteInput(bakery, r, row.price, row.flavor));
  run("UPDATE wa_messages SET kind = 'sent' WHERE id = ?", row.id);
  return { text: `Done! ${money(row.price)} was sent to the customer for request #${r.id}. We’ll tell you here if they book you.` };
}

const tooMany = rateLimit({ windowMs: 10 * 60_000, max: 40, key: (from) => from });

/** The bakeries that may answer from this number: approved, active, and verified whenever the site verifies phones. */
const bakeriesAt = (from) => all(`SELECT b.*, u.phone_verified FROM bakeries b JOIN users u ON u.id = b.user_id
                                   WHERE b.status = 'approved' AND u.status = 'active' AND b.is_demo = 0`)
  .filter((b) => waNumber(b.phone) === from && (b.phone_verified || !phoneRequired()));

export function receive(msg) {
  if (!['text', 'interactive', 'image', 'audio', 'video', 'document', 'sticker'].includes(msg.type)) return; // reactions etc.
  const mine = bakeriesAt(msg.from);
  if (!mine.length) return; // strangers get no answer
  const context = msg.context?.id ? get("SELECT * FROM wa_messages WHERE wamid = ? AND kind != 'in'", msg.context.id) : null;
  const bakery = mine.find((b) => b.id === context?.bakery_id) || mine[0];
  // Meta sends a message again when it isn't sure we got it.
  if (!run('INSERT OR IGNORE INTO wa_messages(wamid, bakery_id, kind, created_at) VALUES (?,?,?,?)', msg.id, bakery.id, 'in', now()).changes) return;
  try { tooMany(msg.from); } catch { return; }
  let a;
  try {
    a = mine.length > 1 && context?.bakery_id !== bakery.id ? { text: 'This number belongs to more than one bakery. Please swipe on the request and reply to it.' }
      : answer(bakery, msg, context?.bakery_id === bakery.id ? context : null);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error('[whatsapp] reply:', e);
    a = { text: e instanceof HttpError ? `${e.message} You can also open the request on our website.` : 'Something went wrong on our side. Please try again, or send your price on our website.' };
  }
  fire(`answer to bakery ${bakery.id}`, sendReply(bakery.phone, a.text.slice(0, 1024), a.buttons).then((id) => {
    if (a.row) run('UPDATE wa_messages SET wamid = ? WHERE id = ?', id, a.row);
    else if (a.kind) remember(id, bakery.id, a.request, a.kind);
    return id;
  }));
}
