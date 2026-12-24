// Automatic delivery through Borzo (https://borzodelivery.com/in/business-api/doc). A few hours before each delivery is
// due, a rider is booked without anyone pressing a button. Borzo's updates then move the order along, and the rider's
// position is shown on the order page. Off until BORZO_API_TOKEN is set; until then the admin enters riders by hand.
import { all, get, run, now, tx, settingNum } from './db.js';
import { badRequest, conflict } from './lib/app.js';
import { courierProgress } from './orders.js';
import { waNumber } from './whatsapp.js';
import { deliveryTs, notify, notifyAdmins, hoursFromNow } from './util.js';

const TOKEN = process.env.BORZO_API_TOKEN;
const LIVE = process.env.BORZO_LIVE === 'true';
const API = process.env.BORZO_API_URL // changed only by the tests
  || `https://${LIVE ? 'robot-in' : 'robotapitest-in'}.borzodelivery.com/api/business/1.8`;
// Delivery is paid from the platform's Borzo account. Nobody at the bakery or the door should be asked for money.
const PAYMENT_METHOD = process.env.BORZO_PAYMENT_METHOD || 'non_cash';
const MOTORBIKE = 8;
const COLLECT_BEFORE_MIN = 90; // the rider reaches the bakery between 90 and 60 minutes before the delivery time
const RETRY_MIN = 10;

export const courierConfigured = () => !!TOKEN;
export const courierStartupReport = () => (!TOKEN ? 'Automatic delivery: off (set BORZO_API_TOKEN)' : `Automatic delivery: Borzo ${LIVE ? 'LIVE' : 'test mode (no real riders)'}`);

/** A clear "no" from Borzo. Any other error means we can't be sure whether the request went through. */
class Refused extends Error { constructor(message, fields) { super(message); this.fields = fields; } }

async function borzo(method, path, body, timeout = 15000) {
  const res = await fetch(API + path, {
    method, headers: { 'X-DV-Auth-Token': TOKEN, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.is_successful !== false) return data;
  const why = [...(data.errors || []), data.parameter_errors && JSON.stringify(data.parameter_errors)].filter(Boolean).join(' ').slice(0, 300);
  if (res.status >= 400 && res.status < 500 || data.is_successful === false) throw new Refused(why || `Borzo error ${res.status}`, data.parameter_errors);
  throw new Error(`Borzo error ${res.status}`);
}

/** Borzo wants 2026-12-23T12:30:36+05:30. The offset may be any zone, so plain UTC is fine. */
const stamp = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00');
const withPlace = (address, ...places) => places.reduce((s, p) => (p && !s.toLowerCase().includes(p.toLowerCase()) ? `${s}, ${p}` : s), address.replace(/\s+/g, ' ').trim()).slice(0, 350);

/** When the rider comes to the bakery. Late bookings are squeezed to start now. */
export function collectWindow(order) {
  const due = new Date(deliveryTs(order.delivery_date, order.delivery_time)).getTime();
  const from = Math.max(due - COLLECT_BEFORE_MIN * 60_000, Date.now() + 5 * 60_000);
  return { from, to: from + 30 * 60_000, due: Math.max(due, from + 60 * 60_000) };
}

function payload(order, ref) {
  const b = get('SELECT b.*, c.name AS city FROM bakeries b JOIN cities c ON c.id = b.city_id WHERE b.id = ?', order.bakery_id);
  const place = get('SELECT a.name AS area, c.name AS city FROM cake_requests r JOIN areas a ON a.id = r.area_id JOIN cities c ON c.id = r.city_id WHERE r.id = ?', order.request_id);
  const kg = get('SELECT confirmed_weight_kg AS kg FROM quotations WHERE id = ?', order.quotation_id).kg;
  const w = collectWindow(order);
  return {
    type: 'standard', matter: 'Cake', vehicle_type_id: MOTORBIKE, total_weight_kg: Math.max(1, Math.ceil(kg)), payment_method: PAYMENT_METHOD,
    points: [
      { address: withPlace(b.address, b.city), contact_person: { name: b.name, phone: waNumber(b.phone) },
        required_start_datetime: stamp(w.from), required_finish_datetime: stamp(w.to), note: `Collect order ${order.id}. It is a cake: keep it flat and upright.` },
      { address: withPlace(order.delivery_address, place.area, place.city), contact_person: { name: order.contact_name, phone: waNumber(order.contact_phone) },
        required_start_datetime: stamp(w.to), required_finish_datetime: stamp(w.due), client_order_id: ref, note: `Cake order ${order.id}. Already paid: do not collect money.` },
    ],
  };
}

/**
 * What the delivery company charges for this order right now, in whole rupees, or null when it can't say (none connected,
 * or no answer), and then our own distance rates apply. Refuses an address the company can't find.
 * To use another company, answer the same question here.
 */
export async function livePrice(order) {
  if (!courierConfigured()) return null;
  try {
    const amount = Number((await borzo('POST', '/calculate-order', payload(order, `check-${order.id}`), 6000)).order?.payment_amount);
    return amount > 0 ? Math.ceil(amount) : null;
  } catch (e) {
    if (e instanceof Refused && e.fields?.points?.[1]?.address) {
      const m = 'We couldn’t find this address. Please add the street, area and pincode.';
      throw badRequest(m, { delivery_address: m });
    }
    console.error('[courier] price:', e.message);
    return null;
  }
}

const activeDelivery = (orderId) => get("SELECT * FROM deliveries WHERE order_id = ? AND status IN ('booking','active')", orderId);

function failed(d, message) {
  run("UPDATE deliveries SET status = 'failed' WHERE id = ?", d.id);
  const o = get('SELECT * FROM orders WHERE id = ?', d.order_id);
  run('UPDATE orders SET rider_error = ?, rider_try_at = ? WHERE id = ?', message, hoursFromNow(RETRY_MIN / 60), o.id);
  if (o.rider_error !== message) notifyAdmins('rider_problem', `No rider yet for order #${o.id}`, `${message} We’ll keep trying every ${RETRY_MIN} minutes.`, `#/orders/${o.id}`);
}

/** Stops automatic booking for an order and asks the admin to step in. */
function needsPerson(o, message) {
  run('UPDATE orders SET rider_error = ?, rider_manual = 1 WHERE id = ?', message, o.id);
  notifyAdmins('rider_problem', `Order #${o.id} needs your help`, message, `#/orders/${o.id}`);
}

export async function bookRider(order) {
  if (activeDelivery(order.id)) throw conflict('A rider is already being booked for this order.');
  const id = run("INSERT INTO deliveries(order_id, status, created_at) VALUES (?, 'booking', ?)", order.id, now()).id;
  const d = { id, order_id: order.id };
  let res;
  try { res = (await borzo('POST', '/create-order', payload(order, `WQ-${order.id}-${id}`))).order; } catch (e) {
    console.error(`[courier] order ${order.id}:`, e.message);
    if (e instanceof Refused) failed(d, `Borzo refused the booking: ${e.message}.`);
    return; // unclear: the row stays 'booking' and findBooking() looks for it before anything is booked again
  }
  await booked(d, res);
}

async function booked(d, res) {
  run("UPDATE deliveries SET status = 'active', courier_order_id = ?, cost = ? WHERE id = ?", String(res.order_id), res.payment_amount, d.id);
  run('UPDATE orders SET rider_error = NULL, rider_try_at = NULL WHERE id = ?', d.order_id);
  if (res.payment_method === 'cash') {
    // Otherwise the rider would ask the bakery for the delivery money.
    await cancelRider(d.order_id);
    needsPerson({ id: d.order_id }, 'Borzo booked this as a cash delivery, so we cancelled it. Set BORZO_PAYMENT_METHOD to pay from your Borzo balance.');
    return;
  }
  apply(d.id, res);
}

/** After a timeout: did Borzo take the booking or not? */
async function findBooking(d) {
  const ref = `WQ-${d.order_id}-${d.id}`;
  const { orders = [] } = await borzo('GET', '/orders?count=50');
  const hit = orders.find((x) => x.points?.some((p) => p.client_order_id === ref));
  if (hit) await booked(d, hit); else failed(d, 'Borzo did not answer.');
}

export async function cancelRider(orderId) {
  const d = activeDelivery(orderId);
  if (!d) return;
  if (d.status === 'booking') throw conflict('The booking is still going through. Please try again in a minute.');
  await borzo('POST', '/cancel-order', { order_id: Number(d.courier_order_id) });
  tx(() => {
    run("UPDATE deliveries SET status = 'cancelled' WHERE id = ?", d.id);
    clearRider(orderId);
  });
}
const clearRider = (orderId) => run('UPDATE orders SET rider_name = NULL, rider_phone = NULL, rider_link = NULL WHERE id = ?', orderId);

const HAS_CAKE = ['parcel_picked_up', 'courier_arrived'];

/** Copies Borzo's view of a delivery into ours and moves the order along. */
function apply(deliveryId, res) {
  tx(() => {
    const d = get('SELECT * FROM deliveries WHERE id = ?', deliveryId);
    if (d.status !== 'active') return;
    const o = get('SELECT * FROM orders WHERE id = ?', d.order_id);
    const [from, to] = [res.points?.[0], res.points?.at(-1)];
    const step = to?.delivery?.status || 'planned';
    const c = res.courier;
    const has = c?.latitude != null && c?.longitude != null;
    run(`UPDATE deliveries SET courier_status = ?, checked_at = ?, cost = ?, from_lat = ?, from_lng = ?, to_lat = ?, to_lng = ?,
           lat = COALESCE(?, lat), lng = COALESCE(?, lng), located_at = COALESCE(?, located_at) WHERE id = ?`,
      step, now(), res.payment_amount ?? d.cost, from?.latitude, from?.longitude, to?.latitude, to?.longitude,
      has ? Number(c.latitude) : null, has ? Number(c.longitude) : null, has ? now() : null, d.id);
    if (c) {
      const name = [c.name, c.surname].filter(Boolean).join(' ') || 'Borzo rider';
      const link = /^https:\/\//.test(to?.tracking_url || '') ? to.tracking_url : null;
      run('UPDATE orders SET rider_name = ?, rider_phone = ?, rider_link = ? WHERE id = ?', name, c.phone, link, o.id);
      if (o.rider_name !== name && ['confirmed', 'preparing', 'ready'].includes(o.status)) {
        notify(get('SELECT user_id FROM bakeries WHERE id = ?', o.bakery_id).user_id, 'rider_booked', `${name} will collect order #${o.id}`, `Rider’s phone: ${c.phone}`, `#/orders/${o.id}`);
      }
    }
    if (step === 'failed' || step.startsWith('return_')) {
      run("UPDATE deliveries SET status = 'failed' WHERE id = ?", d.id);
      needsPerson(o, 'The rider couldn’t deliver the cake. Call the rider and the customer.');
    } else if (step === 'finished' || (res.status === 'completed' && step !== 'canceled')) {
      run("UPDATE deliveries SET status = 'done' WHERE id = ?", d.id);
      courierProgress(o, 'delivered');
    } else if (['canceled', 'deleted'].includes(res.status) || step === 'canceled') {
      run("UPDATE deliveries SET status = 'cancelled' WHERE id = ?", d.id);
      clearRider(o.id);
      if (o.status !== 'cancelled') needsPerson(o, 'Borzo cancelled the delivery. Book again or add a rider yourself.');
    } else if (HAS_CAKE.includes(step)) courierProgress(o, 'out_for_delivery');
  });
}

async function refresh(d) {
  run('UPDATE deliveries SET checked_at = ? WHERE id = ?', now(), d.id); // first, so two viewers don't both ask
  const { orders = [] } = await borzo('GET', `/orders?order_id=${encodeURIComponent(d.courier_order_id)}`);
  const res = orders.find((x) => String(x.order_id) === d.courier_order_id);
  if (res) apply(d.id, res);
}

/** Runs every minute: books riders that are due, follows the ones on the road, and cancels those no longer wanted. */
export async function runDeliveries() {
  if (!courierConfigured()) return;
  const safely = async (label, fn) => { try { await fn(); } catch (e) { console.error(`[courier] ${label}:`, e.message); } };
  for (const d of all("SELECT d.*, o.status AS order_status FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE d.status IN ('booking','active')")) {
    if (d.status === 'booking') await safely('find', () => findBooking(d));
    else if (d.order_status === 'cancelled') await safely('cancel', async () => { try { await cancelRider(d.order_id); } catch (e) { await refresh(d); throw e; } });
    else await safely('refresh', () => refresh(d));
  }
  const lead = (settingNum('rider_lead_hours') || 3) * 3600_000;
  for (const o of all(`SELECT * FROM orders o WHERE fulfilment = 'delivery' AND status IN ('confirmed','preparing','ready') AND is_demo = 0
                          AND rider_name IS NULL AND rider_manual = 0 AND (rider_try_at IS NULL OR rider_try_at < ?)
                          AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = o.id AND d.status IN ('booking','active'))`, now())) {
    const due = new Date(deliveryTs(o.delivery_date, o.delivery_time)).getTime();
    if (Date.now() < due - lead) continue;
    if (Date.now() > due + 3600_000) needsPerson(o, 'The delivery time has passed and no rider was found.');
    else await safely('book', () => bookRider(o));
  }
}

const LABEL = {
  planned: 'Finding a rider', courier_assigned: 'A rider is booked', courier_departed: 'The rider is on the way to the bakery', courier_at_pickup: 'The rider is at the bakery',
  parcel_picked_up: 'Your cake is on its way', courier_arrived: 'The rider has arrived', delayed: 'The rider is running late', finished: 'Delivered',
};

/** What the order page shows. The live position is only for the customer, once the rider has the cake, and for the admin. */
export async function tracking(order, viewer) {
  let d = get("SELECT * FROM deliveries WHERE order_id = ? AND status IN ('booking','active','done') ORDER BY id DESC LIMIT 1", order.id);
  if (d?.status === 'active' && (!d.checked_at || Date.now() - new Date(d.checked_at) > 15_000)) {
    try { await refresh(d); } catch (e) { console.error('[courier] refresh:', e.message); }
    d = get('SELECT * FROM deliveries WHERE id = ?', d.id);
  }
  const o = get('SELECT * FROM orders WHERE id = ?', order.id);
  const out = { status: o.status, rider: o.rider_name, label: null, position: null, home: null };
  if (!d || !['booking', 'active'].includes(d.status)) return out;
  out.label = LABEL[d.courier_status] || LABEL.planned;
  if (viewer === 'admin' || (viewer === 'customer' && o.status === 'out_for_delivery')) {
    if (d.lat != null) out.position = { lat: d.lat, lng: d.lng, at: d.located_at };
    if (d.to_lat != null) out.home = { lat: d.to_lat, lng: d.to_lng };
  }
  return out;
}

export const courierForAdmin = (orderId) => {
  const d = activeDelivery(orderId);
  const o = get('SELECT rider_error, rider_manual FROM orders WHERE id = ?', orderId);
  return { on: courierConfigured(), booked: !!d, courier_order_id: d?.courier_order_id, cost: d?.cost, error: o.rider_error, manual: !!o.rider_manual };
};
