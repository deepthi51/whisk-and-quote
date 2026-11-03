// Response shaping. Anything private (customer contact details, addresses, licences) is only added by
// explicit, role-checked code paths, never by default.
import { all, get, now, settingBool } from './db.js';
import { j, bakeryStats } from './util.js';

export function areaNames(bakeryId) {
  return all('SELECT a.id, a.name FROM bakery_areas ba JOIN areas a ON a.id = ba.area_id WHERE ba.bakery_id = ? ORDER BY a.name', bakeryId);
}

export function isPromoted(b) {
  return settingBool('promoted_enabled') && !!b.promoted_until && b.promoted_until > now();
}

/** Public bakery card/profile. Phone, email and home addresses are intentionally excluded. */
export function bakeryPublic(b, { detail = false, stats } = {}) {
  const s = stats || bakeryStats([b.id])[b.id];
  const city = get('SELECT name FROM cities WHERE id = ?', b.city_id)?.name;
  const images = all('SELECT file_id, caption FROM bakery_images WHERE bakery_id = ? ORDER BY id DESC LIMIT ?', b.id, detail ? 40 : 4);
  const out = {
    id: b.id, name: b.name, type: b.type, city, description: b.description,
    categories: j(b.categories), flavors: j(b.flavors),
    offers_egg: !!b.offers_egg, offers_eggless: !!b.offers_eggless,
    offers_delivery: !!b.offers_delivery, offers_pickup: !!b.offers_pickup,
    min_weight_kg: b.min_weight_kg, min_order_amount: b.min_order_amount,
    price_from_per_kg: b.price_from_per_kg, lead_time_hours: b.lead_time_hours,
    promoted: isPromoted(b), is_demo: !!b.is_demo, verified: b.status === 'approved',
    member_since: b.verified_at || b.created_at,
    images, stats: s,
  };
  if (detail) {
    out.areas = b.serves_all_city ? ['Entire city'] : areaNames(b.id).map((a) => a.name);
    out.serves_all_city = !!b.serves_all_city;
    out.pricing_notes = b.pricing_notes;
    out.delivery_notes = b.delivery_notes;
    out.hours = j(b.hours, {});
    out.max_orders_per_day = b.max_orders_per_day;
    if (b.type === 'shop') out.address = b.address; // shop fronts are public; home addresses stay private
  }
  return out;
}

export function requestImages(requestId) {
  return all('SELECT file_id FROM request_images WHERE request_id = ? ORDER BY position', requestId).map((r) => r.file_id);
}

/** Request as a bakery sees it: cake details and area only. No customer name, phone or street address. */
export function requestForBakery(r) {
  const area = get('SELECT name FROM areas WHERE id = ?', r.area_id)?.name;
  const city = get('SELECT name FROM cities WHERE id = ?', r.city_id)?.name;
  return {
    id: r.id, status: r.status, cake_type: r.cake_type, flavor: r.flavor, servings: r.servings, weight_kg: r.weight_kg,
    shape: r.shape, design_notes: r.design_notes, egg_pref: r.egg_pref, fulfilment: r.fulfilment,
    delivery_date: r.delivery_date, delivery_time: r.delivery_time, budget: r.budget, notes: r.notes,
    area, city, images: requestImages(r.id), quotes_close_at: r.quotes_close_at, created_at: r.created_at,
    is_demo: !!r.is_demo,
  };
}

export function quoteView(q) {
  return {
    id: q.id, request_id: q.request_id, bakery_id: q.bakery_id, status: q.status, feasibility: q.feasibility,
    design_note: q.design_note, breakdown: j(q.breakdown), cake_price: q.cake_price, delivery_charge: q.delivery_charge,
    total: q.total, confirmed_flavor: q.confirmed_flavor, confirmed_weight_kg: q.confirmed_weight_kg,
    confirmed_servings: q.confirmed_servings, prep_hours: q.prep_hours,
    offers_delivery: !!q.offers_delivery, offers_pickup: !!q.offers_pickup, notes: q.notes,
    valid_until: q.valid_until, created_at: q.created_at, updated_at: q.updated_at, is_demo: !!q.is_demo,
  };
}

export function orderEvents(orderId) {
  return all('SELECT status, note, actor_role, created_at FROM order_events WHERE order_id = ? ORDER BY id', orderId);
}

export function orderSummary(o) {
  return {
    id: o.id, request_id: o.request_id, quotation_id: o.quotation_id, bakery_id: o.bakery_id, status: o.status,
    fulfilment: o.fulfilment, delivery_date: o.delivery_date, delivery_time: o.delivery_time,
    cake_price: o.cake_price, delivery_charge: o.delivery_charge, total: o.total,
    payment_method: o.payment_method, payment_status: o.payment_status,
    created_at: o.created_at, confirmed_at: o.confirmed_at, hold_expires_at: o.hold_expires_at, is_demo: !!o.is_demo,
  };
}
