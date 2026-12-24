// Delivery charge, worked out when the customer books and gives the address. Quotes carry only the bakery's price.
// With a delivery company connected (courier.js) it is that company's price; otherwise, or if it doesn't answer, our own rates by distance.
// Distance: straight line between the centres of the two pincodes, plus 30% because roads are not straight. No map service.
// data/pincodes.json covers pincodes starting with 50 (Hyderabad and around it); positions come from the npm package
// pincode-lat-long (ISC licence). To serve another city, add its pincodes there.
import fs from 'node:fs';
import { settingNum, get, run, now } from './db.js';
import { livePrice, courierConfigured } from './courier.js';
import { j } from './util.js';
import { badRequest } from './lib/app.js';
import { isBakedItem } from './constants.js';

const PINCODES = JSON.parse(fs.readFileSync(new URL('./data/pincodes.json', import.meta.url), 'utf8'));
const ROADS = 1.3;
export const PINCODE = /\b[1-9]\d{5}\b/;

const rad = (deg) => (deg * Math.PI) / 180;
function roadKm(from, to) {
  const [lat1, lng1] = PINCODES[from]; const [lat2, lng2] = PINCODES[to];
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.ceil(2 * 6371 * Math.asin(Math.sqrt(a)) * ROADS);
}

/** Small cakes ride in a scooter's leg space. Heavy or tiered cakes, and big orders sold by the piece, need a car. */
export function vehicleFor(quote, request) {
  if (isBakedItem(request.cake_type)) return quote.confirmed_servings > settingNum('scooter_max_pieces') ? 'car' : 'scooter';
  return request.shape === 'Tiered' || quote.confirmed_weight_kg > settingNum('scooter_max_kg') ? 'car' : 'scooter';
}

/**
 * { charge, km } from our own rates. km is null when a pincode isn't in our list or the bakery has not given one:
 * then the base charge applies.
 */
function byDistance(bakery, pincode, vehicle) {
  if (!PINCODES[pincode] && !pincode.startsWith('50')) throw tooFar(pincode);
  const [base, near, perKm] = (vehicle === 'car' ? ['car_fee', 'car_base_km', 'car_per_km'] : ['delivery_fee', 'delivery_base_km', 'delivery_per_km']).map(settingNum);
  const from = bakery.pincode || PINCODE.exec(bakery.address)?.[0];
  if (!PINCODES[from] || !PINCODES[pincode]) return { charge: base, km: null };
  const km = roadKm(from, pincode);
  if (km > settingNum('delivery_max_km')) throw tooFar(pincode);
  return { charge: Math.round(base + Math.max(0, km - near) * perKm), km };
}
const tooFar = (pincode) => {
  const m = `Sorry, we can’t deliver from this bakery to ${pincode}. Please check the pincode.`;
  return badRequest(m, { delivery_pincode: m });
};

const KEEP_MS = 30 * 60_000; // a live price can move; what the customer was shown holds this long

/** The charge for this address: { charge, km, vehicle }. A price already shown for the same address is kept. */
export async function deliveryCharge(order, bakery, { address, pincode, contact_name, contact_phone }) {
  const vehicle = vehicleFor(get('SELECT * FROM quotations WHERE id = ?', order.quotation_id), get('SELECT * FROM cake_requests WHERE id = ?', order.request_id));
  const shown = j(order.delivery_quote, null);
  if (shown && shown.pincode === pincode && shown.address === address && Date.now() - new Date(shown.at) < KEEP_MS) return { charge: shown.charge, km: shown.km, vehicle };
  const { charge, km } = byDistance(bakery, pincode, vehicle); // also refuses places we don't deliver to
  // The connected service is asked for motorbikes only, so our own team arranges cars, at our own rates.
  if (!courierConfigured() || vehicle === 'car') return { charge, km, vehicle };
  const live = await livePrice({ ...order, delivery_address: withPincode(address, pincode), contact_name, contact_phone });
  const out = { charge: live ?? charge, km };
  run('UPDATE orders SET delivery_quote = ? WHERE id = ?', JSON.stringify({ ...out, address, pincode, at: now() }), order.id);
  return { ...out, vehicle };
}
export const withPincode = (address, pincode) => (PINCODE.test(address) ? address : `${address}, ${pincode}`);
