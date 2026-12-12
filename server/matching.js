// Request distribution: decides which bakeries receive a customer's request.
// Only bakeries that can plausibly fulfil it are contacted, so nobody gets irrelevant requests.
import { all, get, run, now, settingNum } from './db.js';
import { j, notify, bakeryStats, effectiveWeight } from './util.js';
import { alertNewRequest } from './whatsapp.js';
import { isBakedItem } from './constants.js';

const BUSY_STATUSES = "('confirmed','preparing','ready','out_for_delivery','delivered','completed')";

/** Returns every approved bakery that passes all hard requirements, with a relevance score. */
export function findMatches(request) {
  // An area that isn't switched on (one a customer typed because it wasn't listed) has no bakeries yet,
  // so the request goes to bakeries across the whole city; each can still decline.
  const listed = get('SELECT active FROM areas WHERE id = ?', request.area_id)?.active === 1;
  const candidates = all(
    `SELECT b.* FROM bakeries b JOIN users u ON u.id = b.user_id
      WHERE b.status = 'approved' AND u.status = 'active' AND b.accepting_requests = 1
        AND b.city_id = ?
        AND (? = 0 OR b.serves_all_city = 1 OR EXISTS (SELECT 1 FROM bakery_areas ba WHERE ba.bakery_id = b.id AND ba.area_id = ?))`,
    request.city_id, listed ? 1 : 0, request.area_id);

  const weight = effectiveWeight(request);
  const hoursUntil = (new Date(request.delivery_ts).getTime() - Date.now()) / 3600_000;
  const stats = bakeryStats(candidates.map((b) => b.id));
  const matches = [];

  for (const b of candidates) {
    // Fulfilment method
    if (request.fulfilment === 'delivery' && !b.offers_delivery) continue;
    if (request.fulfilment === 'pickup' && !b.offers_pickup) continue;
    if (request.fulfilment === 'either' && !b.offers_delivery && !b.offers_pickup) continue;
    // Egg / eggless
    if (request.egg_pref === 'egg' && !b.offers_egg) continue;
    if (request.egg_pref === 'eggless' && !b.offers_eggless) continue;
    // Date & lead time
    if (hoursUntil < b.lead_time_hours) continue;
    if (get('SELECT 1 FROM bakery_blackouts WHERE bakery_id = ? AND day = ?', b.id, request.delivery_date)) continue;
    const booked = get(
      `SELECT COUNT(*) AS n FROM orders WHERE bakery_id = ? AND delivery_date = ? AND status IN ${BUSY_STATUSES}`,
      b.id, request.delivery_date).n;
    if (booked >= b.max_orders_per_day) continue;
    // Minimum order requirements
    if (weight != null && weight < b.min_weight_kg) continue;
    if (request.budget != null && b.min_order_amount && request.budget < b.min_order_amount) continue;
    // Cake category (only filters when the bakery lists the categories it makes)
    const cats = j(b.categories);
    if (cats.length && request.cake_type !== 'Other' && !cats.includes(request.cake_type)) continue;

    let score = 50;
    if (cats.includes(request.cake_type)) score += 10;
    if (j(b.flavors).some((f) => f.toLowerCase() === request.flavor.toLowerCase())) score += 10;
    const s = stats[b.id];
    if (s.avg_rating) score += s.avg_rating * 4;
    score += Math.min(10, s.completed_orders);
    matches.push({ bakery: b, score });
  }
  matches.sort((a, b) => b.score - a.score);
  return matches;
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

/** When a bakery is newly approved, offer it all still-open requests it qualifies for. */
export function distributeToBakery(bakeryId) {
  const open = all("SELECT id FROM cake_requests WHERE status = 'open' AND quotes_close_at > ?", now());
  let n = 0;
  for (const { id } of open) n += distribute(id);
  return n;
}
