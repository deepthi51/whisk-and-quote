import { rules as r } from './lib/validate.js';
import { CATEGORIES, EGG_PREFS, FULFILMENT, BAKERY_TYPES } from './constants.js';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function hoursRule(v) {
  if (v === undefined || v === null) {
    return Object.fromEntries(DAYS.map((d) => [d, { closed: d === 'sun' ? false : false, open: '09:00', close: '20:00' }]));
  }
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('Business hours are invalid.');
  const out = {};
  for (const d of DAYS) {
    const x = v[d] || {};
    const closed = r.bool()(x.closed);
    const open = r.time(`Opening time (${d})`, { required: !closed })(x.open);
    const close = r.time(`Closing time (${d})`, { required: !closed })(x.close);
    if (!closed && open >= close) throw new Error(`Closing time must be after opening time on ${d}.`);
    out[d] = { closed, open: open || '09:00', close: close || '20:00' };
  }
  return out;
}

export const bakeryProfileSchema = {
  name: r.str('Bakery name', { min: 2, max: 80 }),
  owner_name: r.str('Owner name', { min: 2, max: 80 }),
  phone: r.phone('Contact number'),
  type: r.oneOf('Bakery type', BAKERY_TYPES),
  city_id: r.int('City', { min: 1 }),
  address: r.str('Address', { min: 6, max: 300 }),
  pincode: r.str('Pincode', { pattern: /^[1-9]\d{5}$/, patternMsg: 'Enter the 6-digit pincode.' }),
  serves_all_city: r.bool(),
  area_ids: r.list('Serviceable areas', r.int('Area', { min: 1 }), { max: 1000 }),
  description: r.str('About your bakery', { required: false, max: 1000, multiline: true }),
  categories: r.list('What you make', r.oneOf('Category', CATEGORIES), { max: CATEGORIES.length }),
  flavors: r.list('Flavours', r.str('Flavour', { max: 40 }), { max: 25 }),
  offers_egg: r.bool(),
  offers_eggless: r.bool(),
  min_weight_kg: r.num('Minimum cake weight', { min: 0.25, max: 20, required: false }),
  min_order_amount: r.int('Minimum order amount', { min: 0, max: 200000, required: false }),
  price_from_per_kg: r.int('Starting price per kg', { min: 50, max: 50000, required: false }),
  pricing_notes: r.str('Pricing notes', { required: false, max: 600, multiline: true }),
  lead_time_hours: r.int('Minimum notice (hours)', { min: 2, max: 720, required: false }),
  max_orders_per_day: r.int('Orders per day', { min: 1, max: 100, required: false }),
  offers_delivery: () => true, // the platform arranges the rider
  offers_pickup: r.bool(),
  delivery_notes: r.str('Pickup notes', { required: false, max: 400, multiline: true }),
  upi_id: r.str('UPI ID', { required: false, max: 100, lower: true, pattern: /^[a-z0-9._-]{2,}@[a-z][a-z0-9]+$/, patternMsg: 'Enter a valid UPI ID, like name@okaxis.' }),
  hours: hoursRule,
  license_no: r.str('Licence / FSSAI number', { required: false, max: 40 }),
};

/** Cross-field checks shared by registration and profile updates. */
export function checkBakeryProfile(p) {
  const fields = {};
  if (!p.offers_egg && !p.offers_eggless) fields.offers_egg = 'Choose egg, eggless, or both.';
  if (!p.serves_all_city && !p.area_ids.length) fields.area_ids = 'Select at least one area you serve (or the whole city).';
  if (!p.categories.length) fields.categories = 'Select at least one thing you make.';
  const first = Object.keys(fields)[0];
  return first ? { message: fields[first], fields } : null;
}

export const requestSchema = {
  cake_type: r.oneOf('What you want', CATEGORIES),
  flavor: r.str('Flavour', { required: false, max: 60 }),
  servings: r.int('Servings', { min: 1, max: 1000, required: false }),
  weight_kg: r.num('Weight', { min: 0.25, max: 50, required: false }),
  shape: r.str('Shape', { required: false, max: 40 }),
  design_notes: r.str('Design requirements', { required: false, max: 1500, multiline: true }),
  egg_pref: r.oneOf('Egg preference', EGG_PREFS),
  fulfilment: r.oneOf('Delivery or pickup', FULFILMENT),
  delivery_date: r.date('Required date'),
  delivery_time: r.time('Required time'),
  city_id: r.int('City', { min: 1 }),
  area_id: r.int('Area', { min: 1, required: false }),
  area_name: r.str('Area', { required: false, max: 60 }),
  delivery_address: r.str('Delivery address', { required: false, max: 300, multiline: true }),
  budget: r.int('Budget', { min: 100, max: 1000000, required: false }),
  notes: r.str('Additional instructions', { required: false, max: 1500, multiline: true }),
};

export const quoteSchema = {
  feasibility: r.oneOf('Design feasibility', ['yes', 'with_changes']),
  design_note: r.str('Design note', { required: false, max: 600, multiline: true }),
  breakdown: r.list('Price breakdown', (x) => {
    if (!x || typeof x !== 'object') throw new Error('Each price line needs a label and amount.');
    return {
      label: r.str('Price line label', { max: 60 })(x.label),
      amount: r.int('Price line amount', { min: 0, max: 500000 })(x.amount),
    };
  }, { min: 1, max: 12 }),
  confirmed_flavor: r.str('Confirmed flavour', { max: 60 }),
  confirmed_weight_kg: r.num('Confirmed weight', { min: 0.25, max: 50, required: false }),
  confirmed_servings: r.int('Servings', { min: 1, max: 1000, required: false }),
  prep_hours: r.int('Preparation time (hours)', { min: 1, max: 720 }),
  offers_delivery: () => true, // the platform arranges the rider
  offers_pickup: r.bool(),
  validity_hours: r.int('Quote validity (hours)', { min: 1, max: 168 }),
  notes: r.str('Notes to customer', { required: false, max: 800, multiline: true }),
};
