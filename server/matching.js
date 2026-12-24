// Request distribution: decides which bakeries receive a customer's request.
// Only bakeries that can plausibly fulfil it are contacted, so nobody gets irrelevant requests.
import { all, get, run, now, settingNum } from './db.js';
import { j, notify, bakeryStats, effectiveWeight } from './util.js';
import { alertNewRequest } from './baker-chat.js';
import { isBakedItem, OLD_CUPCAKES } from './constants.js';

const BUSY_STATUSES = "('confirmed','preparing','ready','out_for_delivery','delivered','completed')";

const cityBakeries = (cityId) => all(
  `SELECT b.* FROM bakeries b JOIN users u ON u.id = b.user_id
    WHERE b.status = 'approved' AND u.status = 'active' AND b.city_id = ?`, cityId);

/** Why this bakery would not be sent this request, or null when it fits. Also shown to the bakery (see missedRequests). */
function whyNot(b, request) {
  if (!b.accepting_requests) return 'paused';
  // Egg / eggless
  if (request.egg_pref === 'egg' && !b.offers_egg) return 'egg';
  if (request.egg_pref === 'eggless' && !b.offers_eggless) return 'eggless';
  // Cake type (only filters when the bakery lists what it makes)
  const cats = j(b.categories);
  const wanted = request.cake_type === OLD_CUPCAKES ? 'Cupcakes' : request.cake_type;
  if (cats.length && wanted !== 'Other' && !cats.includes(wanted)) return 'type';
  // Fulfilment method
  if (request.fulfilment === 'delivery' ? !b.offers_delivery : request.fulfilment === 'pickup' ? !b.offers_pickup : !b.offers_delivery && !b.offers_pickup) return 'fulfilment';
  // Date & lead time
  const hoursUntil = (new Date(request.delivery_ts).getTime() - Date.now()) / 3600_000;
  if (hoursUntil < b.lead_time_hours) return 'notice';
  if (get('SELECT 1 FROM bakery_blackouts WHERE bakery_id = ? AND day = ?', b.id, request.delivery_date)) return 'day_off';
  const booked = get(
    `SELECT COUNT(*) AS n FROM orders WHERE bakery_id = ? AND delivery_date = ? AND status IN ${BUSY_STATUSES}`,
    b.id, request.delivery_date).n;
  if (booked >= b.max_orders_per_day) return 'full';
  // Minimum order requirements
  const weight = effectiveWeight(request);
  if (weight != null && weight < b.min_weight_kg) return 'size';
  if (request.budget != null && b.min_order_amount && request.budget < b.min_order_amount) return 'budget';
  return null;
}

// An area that isn't switched on (one a customer typed because it wasn't listed) has no bakeries yet,
// so the request goes to bakeries across the whole city; each can still decline.
const isListed = (areaId) => get('SELECT active FROM areas WHERE id = ?', areaId)?.active === 1;
export const servesArea = (b, areaId) => !!b.serves_all_city || !isListed(areaId)
  || !!get('SELECT 1 FROM bakery_areas WHERE bakery_id = ? AND area_id = ?', b.id, areaId);

/**
 * Returns the approved bakeries to send a request to, with a relevance score.
 * Bakeries that serve the area come first. If there are none, or all of them declined, able bakeries across the
 * city are asked, because we arrange the rider. Pickup orders stay in the area.
 */
export function findMatches(request) {
  const able = cityBakeries(request.city_id).filter((b) => !whyNot(b, request));
  const local = able.filter((b) => servesArea(b, request.area_id));
  const sent = all('SELECT bakery_id, status FROM request_recipients WHERE request_id = ?', request.id);
  const declined = new Set(sent.filter((s) => s.status === 'declined').map((s) => s.bakery_id));
  const someoneHasIt = sent.length > declined.size || local.some((b) => !declined.has(b.id));
  const chosen = someoneHasIt || request.fulfilment === 'pickup' ? local : able;

  const stats = bakeryStats(chosen.map((b) => b.id));
  return chosen.map((b) => {
    let score = 50;
    if (j(b.categories).includes(request.cake_type)) score += 10;
    if (j(b.flavors).some((f) => f.toLowerCase() === request.flavor.toLowerCase())) score += 10;
    const s = stats[b.id];
    if (s.avg_rating) score += s.avg_rating * 4;
    score += Math.min(10, s.completed_orders);
    return { bakery: b, score };
  }).sort((a, b) => b.score - a.score);
}

/** Open requests in the bakery's city that it was not sent, counted by reason, so the bakery can see what to change. */
export function missedRequests(b) {
  if (b.status !== 'approved') return [];
  const rows = all(
    `SELECT r.*, a.name AS area FROM cake_requests r JOIN areas a ON a.id = r.area_id
      WHERE r.status = 'open' AND r.quotes_close_at > ? AND r.city_id = ?
        AND NOT EXISTS (SELECT 1 FROM request_recipients rr WHERE rr.request_id = r.id AND rr.bakery_id = ?)`, now(), b.city_id, b.id);
  const by = new Map();
  for (const r of rows) {
    const reason = whyNot(b, r) || (servesArea(b, r.area_id) ? null : 'area');
    if (!reason) continue; // it fits: it arrives within a minute, or enough bakeries already have it
    if (!by.has(reason)) by.set(reason, { reason, count: 0, details: new Set() });
    const m = by.get(reason);
    m.count += 1;
    if (reason === 'area') m.details.add(r.area);
    if (reason === 'type') m.details.add(r.cake_type);
  }
  return [...by.values()].map((m) => ({ ...m, details: [...m.details].slice(0, 5) }));
}

/**
 * Sends the request to matching bakeries that have not received it yet.
 * Safe to call repeatedly (e.g. when a bakery is approved later). Returns how many bakeries were added.
 */
export function distribute(requestId) {
  const request = get('SELECT * FROM cake_requests WHERE id = ?', requestId);
  if (!request || request.status !== 'open' || request.quotes_close_at < now()) return 0;
  const existing = new Set(all('SELECT bakery_id FROM request_recipients WHERE request_id = ?', requestId).map((r) => r.bakery_id));
  const cap = settingNum('max_bakeries_per_request') || 15;
  const room = Math.max(0, cap - existing.size);
  if (!room) return 0;
  const area = get('SELECT name FROM areas WHERE id = ?', request.area_id)?.name;
  let added = 0;
  for (const m of findMatches(request)) {
    if (added >= room) break;
    if (existing.has(m.bakery.id)) continue;
    run('INSERT INTO request_recipients(request_id, bakery_id, status, score, created_at) VALUES (?,?,?,?,?)',
      requestId, m.bakery.id, 'pending', m.score, now());
    notify(m.bakery.user_id, 'new_request', isBakedItem(request.cake_type) ? 'New order request' : 'New cake request',
      `${isBakedItem(request.cake_type) ? request.cake_type : `${request.cake_type} cake`} in ${area} for ${request.delivery_date}. Review and send your quote.`,
      `#/bakery/requests/${requestId}`);
    alertNewRequest(m.bakery, request, area);
    added += 1;
  }
  return added;
}

/**
 * Offers every open request to bakeries that now fit it. Runs when a bakery is approved or changes its profile or
 * availability, and every minute, so nobody misses a request because of the order things happened in.
 */
export function distributeOpen() {
  const open = all("SELECT id FROM cake_requests WHERE status = 'open' AND quotes_close_at > ?", now());
  let n = 0;
  for (const { id } of open) n += distribute(id);
  return n;
}
