// Sending a price to a customer. Used by the quote form on the website and by replies on WhatsApp.
import { get, run, now, tx } from './db.js';
import { badRequest, conflict } from './lib/app.js';
import { validate } from './lib/validate.js';
import { quoteSchema } from './schemas.js';
import { notify, money } from './util.js';
import { isBakedItem } from './constants.js';

export const quoteFor = (requestId, bakeryId) => get('SELECT * FROM quotations WHERE request_id = ? AND bakery_id = ?', requestId, bakeryId);

/** Checks and saves a bakery's quotation, or updates the one it already sent, and tells the customer. Returns its id. */
export function submitQuote(bakery, request, input) {
  if (request.status !== 'open') throw conflict('This request is no longer open for quotations.');
  if (request.quotes_close_at < now()) throw conflict('The quotation window for this request has closed.');
  const d = validate(quoteSchema, input);
  const f = {};
  if (d.feasibility === 'with_changes' && !d.design_note) f.design_note = 'Explain what you would change about the design.';
  if (request.fulfilment === 'pickup' && !d.offers_pickup) f.offers_pickup = 'The customer plans to pick this order up.';
  const hoursLeft = (new Date(request.delivery_ts).getTime() - Date.now()) / 3600_000;
  if (d.prep_hours > hoursLeft - 1) f.prep_hours = hoursLeft < 2 ? 'This order is due too soon to quote.' : `This order is due in ${Math.floor(hoursLeft)} hours. Enter ${Math.floor(hoursLeft - 1)} or less, so the customer has time to accept.`;
  if (isBakedItem(request.cake_type)) {
    // Brownies, cookies… are quoted in pieces; weight is not used.
    d.confirmed_weight_kg = 0;
    if (!d.confirmed_servings) f.confirmed_servings = 'Enter how many pieces you will make.';
  } else if (d.confirmed_weight_kg == null) f.confirmed_weight_kg = 'Enter the cake weight.';
  else if (d.confirmed_weight_kg < bakery.min_weight_kg) f.confirmed_weight_kg = `Your minimum cake size is ${bakery.min_weight_kg} kg.`;
  const cakePrice = d.breakdown.reduce((s, x) => s + x.amount, 0);
  if (cakePrice <= 0) f.breakdown = 'The total cake price must be more than zero.';
  const first = Object.keys(f)[0];
  if (first) throw badRequest(f[first], f);

  // The customer can accept only while the baker still has the full preparation time left.
  const validUntil = new Date(Math.min(Date.now() + d.validity_hours * 3600_000, new Date(request.delivery_ts).getTime() - d.prep_hours * 3600_000)).toISOString();
  const existing = quoteFor(request.id, bakery.id);
  if (existing?.status === 'accepted') throw conflict('The customer has already accepted your quotation.');
  const isDemo = bakery.is_demo ? 1 : 0;
  let id;
  tx(() => {
    if (existing) {
      run(`UPDATE quotations SET status='submitted', feasibility=?, design_note=?, breakdown=?, cake_price=?, delivery_charge=?, total=?,
             confirmed_flavor=?, confirmed_weight_kg=?, confirmed_servings=?, prep_hours=?, offers_delivery=?, offers_pickup=?,
             notes=?, valid_until=?, updated_at=? WHERE id = ?`,
        d.feasibility, d.design_note, JSON.stringify(d.breakdown), cakePrice, 0, cakePrice,
        d.confirmed_flavor, d.confirmed_weight_kg, d.confirmed_servings, d.prep_hours, d.offers_delivery, d.offers_pickup,
        d.notes, validUntil, now(), existing.id);
      id = existing.id;
    } else {
      id = run(`INSERT INTO quotations(request_id, bakery_id, status, feasibility, design_note, breakdown, cake_price, delivery_charge, total,
                  confirmed_flavor, confirmed_weight_kg, confirmed_servings, prep_hours, offers_delivery, offers_pickup, notes, valid_until,
                  is_demo, created_at, updated_at) VALUES (?,?, 'submitted', ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        request.id, bakery.id, d.feasibility, d.design_note, JSON.stringify(d.breakdown), cakePrice, 0, cakePrice,
        d.confirmed_flavor, d.confirmed_weight_kg, d.confirmed_servings, d.prep_hours, d.offers_delivery, d.offers_pickup,
        d.notes, validUntil, isDemo, now(), now()).id;
    }
    run("UPDATE request_recipients SET status = 'quoted' WHERE request_id = ? AND bakery_id = ?", request.id, bakery.id);
  });
  notify(request.customer_id, 'new_quote', existing ? `${bakery.name} updated their quotation` : `New quotation from ${bakery.name}`,
    money(cakePrice), `#/requests/${request.id}`);
  return id;
}
