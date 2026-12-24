// DEMONSTRATION MODE ONLY (DEMO_MODE=true).
// Creates clearly labelled sample bakeries, sample quotations and sample reviews so the product can be explored
// without real participants. Every row is flagged is_demo = 1, shown with a "Demo" badge in the UI, and can be
// removed with `npm run demo:clear` or the admin dashboard. Nothing here runs in normal (production) mode.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, get, run, now, tx, UPLOAD_DIR, settingNum } from './db.js';
import { hashPassword } from './auth.js';
import { notify } from './util.js';

export const DEMO_PASSWORD = 'DemoPass123';
const DOMAIN = 'demo.invalid';

const BAKERIES = [
  { slug: 'sugar-loft', name: '[DEMO] Sugar Loft Studio', type: 'shop', perKg: 900, cats: ['Birthday', 'Wedding', 'Anniversary', 'Fondant / sculpted'], flavors: ['Chocolate truffle', 'Red velvet', 'Vanilla'], palette: ['#F4C7D4', '#C2415C', '#FFF4EA'], eggless: true },
  { slug: 'homemade-hearth', name: '[DEMO] Hearth & Whisk (home baker)', type: 'home', perKg: 650, cats: ['Birthday', 'Kids theme', 'Photo cake'], flavors: ['Butterscotch', 'Pineapple', 'Black forest'], palette: ['#F7D9A8', '#8A5A2B', '#FFF8EC'], eggless: true },
  { slug: 'tier-and-ribbon', name: '[DEMO] Tier & Ribbon Patisserie', type: 'shop', perKg: 1400, cats: ['Wedding', 'Anniversary', 'Corporate', 'Fondant / sculpted'], flavors: ['Red velvet', 'Cheesecake', 'Biscoff / lotus'], palette: ['#CFE3D2', '#4C7A5A', '#F8FBF5'], eggless: false },
  { slug: 'crumb-couture', name: '[DEMO] Crumb Couture', type: 'home', perKg: 800, cats: ['Birthday', 'Kids theme', 'Baby shower', 'Cupcakes / dessert table'], flavors: ['Strawberry', 'Vanilla', 'Fresh fruit'], palette: ['#D9D4F0', '#6A5BB5', '#FAF8FF'], eggless: true },
  { slug: 'golden-crust', name: '[DEMO] Golden Crust Cakes', type: 'shop', perKg: 750, cats: ['Birthday', 'Anniversary', 'Photo cake', 'Other'], flavors: ['Chocolate truffle', 'Mango', 'Coffee / mocha'], palette: ['#FCE2A9', '#B8893B', '#FFFBEF'], eggless: true },
];

function cakeSvg([light, dark, bg], variant) {
  const drip = Array.from({ length: 7 }, (_, i) => `<path d="M${95 + i * 62} 250 q0 ${30 + ((i * 17) % 30)} 18 0 z" fill="${light}"/>`).join('');
  const berries = Array.from({ length: 5 }, (_, i) => `<circle cx="${180 + i * 60}" cy="${205 + (i % 2) * 6}" r="14" fill="${dark}"/>`).join('');
  const tiers = variant % 3;
  const body = tiers === 0
    ? `<rect x="90" y="250" width="420" height="170" rx="22" fill="${dark}"/><rect x="90" y="235" width="420" height="40" rx="20" fill="${light}"/>${drip}${berries}`
    : tiers === 1
      ? `<rect x="80" y="340" width="440" height="110" rx="20" fill="${dark}"/><rect x="130" y="245" width="340" height="105" rx="20" fill="${light}"/><rect x="190" y="165" width="220" height="90" rx="20" fill="${dark}"/><circle cx="300" cy="150" r="16" fill="${light}"/><path d="M300 120v22" stroke="${dark}" stroke-width="5"/>`
      : `<ellipse cx="300" cy="400" rx="230" ry="40" fill="${dark}" opacity=".25"/><rect x="100" y="260" width="400" height="140" rx="70" fill="${light}"/><rect x="100" y="230" width="400" height="60" rx="30" fill="${dark}"/>${berries}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><rect width="600" height="600" fill="${bg}"/>${body}<ellipse cx="300" cy="470" rx="250" ry="26" fill="${dark}" opacity=".18"/><text x="300" y="560" font-family="Georgia,serif" font-size="22" text-anchor="middle" fill="${dark}" opacity=".7">DEMO ILLUSTRATION</text></svg>`;
}

function addDemoFile(svg, ownerId) {
  const stored = crypto.randomBytes(12).toString('hex') + '.svg';
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), svg);
  return run(`INSERT INTO files(owner_user_id, kind, stored_name, original_name, mime, size, is_public, is_demo, created_at)
              VALUES (?, 'portfolio', ?, 'demo-illustration.svg', 'image/svg+xml', ?, 1, 1, ?)`, ownerId, stored, svg.length, now()).id;
}

export async function seedDemoData() {
  if (get('SELECT 1 FROM users WHERE email = ?', `demo-customer@${DOMAIN}`)) return false;
  const hash = await hashPassword(DEMO_PASSWORD);
  const city = get("SELECT id FROM cities WHERE name = 'Hyderabad'") || get('SELECT id FROM cities LIMIT 1');
  const areaIds = all('SELECT id FROM areas WHERE city_id = ?', city.id).map((a) => a.id);

  const customer = run(`INSERT INTO users(role, name, email, phone, password_hash, is_demo, created_at) VALUES ('customer','Demo Customer',?,?,?,1,?)`,
    `demo-customer@${DOMAIN}`, '9000000000', hash, now()).id;

  const bakeryIds = [];
  BAKERIES.forEach((d, i) => {
    const uid = run(`INSERT INTO users(role, name, email, phone, password_hash, is_demo, created_at) VALUES ('bakery',?,?,?,?,1,?)`,
      `${d.name} (owner)`, `demo-${d.slug}@${DOMAIN}`, '9000000001', hash, now()).id;
    const bid = run(
      `INSERT INTO bakeries(user_id, name, owner_name, phone, email, type, city_id, address, serves_all_city, description, categories, flavors,
         offers_egg, offers_eggless, min_weight_kg, min_order_amount, price_from_per_kg, pricing_notes, lead_time_hours, max_orders_per_day,
         offers_delivery, offers_pickup, delivery_notes, hours, status, is_demo, created_at, verified_at)
       VALUES (?,?,?,?,?,?,?,?,1,?,?,?,1,?,0.5,0,?,?,12,6,1,1,?,?,'approved',1,?,?)`,
      uid, d.name, 'Demo Owner', '9000000001', `demo-${d.slug}@${DOMAIN}`, d.type, city.id, 'Sample address (demonstration)',
      'This is a fictional demonstration bakery used to show how profiles look. It is not a real business.',
      JSON.stringify(d.cats), JSON.stringify(d.flavors), d.eggless ? 1 : 0, d.perKg, 'Sample pricing for demonstration only.',
      'Pickup from 9 am to 8 pm (demonstration).',
      JSON.stringify(Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((k) => [k, { closed: false, open: '09:00', close: '20:00' }]))),
      now(), now()).id;
    bakeryIds.push({ id: bid, uid });
    for (let v = 0; v < 3; v++) {
      const fid = addDemoFile(cakeSvg(d.palette, v + i), uid);
      run('INSERT INTO bakery_images(bakery_id, file_id, caption, created_at) VALUES (?,?,?,?)', bid, fid, ['Birthday tier', 'Celebration cake', 'Custom design'][v] + ' (demo)', now());
    }
  });
  void areaIds;

  // Sample completed orders + reviews for the first three bakeries, all flagged as demo.
  const reviewText = [
    [5, 'Beautiful and on time', 'Sample review for demonstration purposes only.'],
    [4, 'Great flavour', 'Sample review for demonstration purposes only.'],
  ];
  bakeryIds.slice(0, 3).forEach((b, i) => {
    reviewText.forEach(([rating, title, body], k) => {
      const area = areaIds[(i + k) % areaIds.length];
      const past = new Date(Date.now() - (20 + i * 5 + k * 9) * 86400_000);
      const date = past.toISOString().slice(0, 10);
      const rq = run(`INSERT INTO cake_requests(customer_id, city_id, area_id, cake_type, flavor, servings, weight_kg, egg_pref, fulfilment, delivery_date,
                        delivery_time, delivery_ts, status, quotes_close_at, is_demo, created_at) VALUES (?,?,?,'Birthday','Vanilla',10,1,'either','delivery',?,'17:00',?,'completed',?,1,?)`,
        customer, city.id, area, date, past.toISOString(), past.toISOString(), past.toISOString()).id;
      const q = run(`INSERT INTO quotations(request_id, bakery_id, status, feasibility, breakdown, cake_price, delivery_charge, total, confirmed_flavor, confirmed_weight_kg,
                       prep_hours, valid_until, is_demo, created_at, updated_at) VALUES (?,?,'accepted','yes',?,1200,100,1300,'Vanilla',1,24,?,1,?,?)`,
        rq, b.id, JSON.stringify([{ label: 'Cake (demo)', amount: 1200 }]), past.toISOString(), past.toISOString(), past.toISOString()).id;
      const o = run(`INSERT INTO orders(request_id, quotation_id, customer_id, bakery_id, status, fulfilment, contact_name, delivery_date, delivery_time,
                       cake_price, delivery_charge, total, payment_method, is_demo, created_at, confirmed_at, delivered_at, completed_at)
                     VALUES (?,?,?,?,'completed','delivery','Demo Customer',?,'17:00',1200,100,1300,'pay_later',1,?,?,?,?)`,
        rq, q, customer, b.id, date, past.toISOString(), past.toISOString(), past.toISOString(), past.toISOString()).id;
      run("INSERT INTO request_recipients(request_id, bakery_id, status, score, created_at) VALUES (?,?,'quoted',50,?)", rq, b.id, past.toISOString());
      for (const s of ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'completed']) run("INSERT INTO order_events(order_id, status, actor_role, created_at) VALUES (?,?,'system',?)", o, s, past.toISOString());
      run(`INSERT INTO reviews(order_id, bakery_id, customer_id, rating, design_rating, punctuality_rating, title, body, is_demo, created_at)
           VALUES (?,?,?,?,?,?,?,?,1,?)`, o, b.id, customer, rating, rating, 5, title, body, past.toISOString());
    });
  });
  return true;
}

/** In demo mode, demo bakeries answer new requests after a few seconds so the comparison page can be explored. */
export function scheduleDemoQuotes(requestId) {
  const recips = all(
    `SELECT b.* FROM request_recipients rr JOIN bakeries b ON b.id = rr.bakery_id WHERE rr.request_id = ? AND b.is_demo = 1`, requestId);
  recips.forEach((b, i) => {
    if (i === recips.length - 1 && recips.length > 3) return; // leave one demo bakery "awaiting" to show that state
    setTimeout(() => {
      try {
        const rq = get('SELECT * FROM cake_requests WHERE id = ?', requestId);
        if (!rq || rq.status !== 'open') return;
        const weight = rq.weight_kg ?? Math.max(0.5, (rq.servings || 10) / 10);
        const base = Math.round((b.price_from_per_kg * weight * (0.95 + ((b.id * 7 + i * 13) % 40) / 100)) / 50) * 50;
        const design = 150 + ((b.id * 31) % 5) * 100;
        const delivery = settingNum('delivery_fee') || 0;
        const withChanges = i === 1;
        const breakdown = [{ label: `Cake base (${weight} kg)`, amount: base }, { label: 'Design & decoration', amount: design }];
        const price = base + design;
        const exists = get('SELECT 1 FROM quotations WHERE request_id = ? AND bakery_id = ?', requestId, b.id);
        if (exists) return;
        run(`INSERT INTO quotations(request_id, bakery_id, status, feasibility, design_note, breakdown, cake_price, delivery_charge, total, confirmed_flavor,
               confirmed_weight_kg, confirmed_servings, prep_hours, offers_delivery, offers_pickup, notes, valid_until, is_demo, created_at, updated_at)
             VALUES (?,?,'submitted',?,?,?,?,?,?,?,?,?,?,1,1,?,?,1,?,?)`,
          requestId, b.id, withChanges ? 'with_changes' : 'yes',
          withChanges ? 'Demo: we would simplify the topper slightly for a cleaner finish.' : null,
          JSON.stringify(breakdown), price, delivery, price + delivery, rq.flavor, weight, rq.servings, 12 + (i % 3) * 12,
          'DEMO QUOTATION - sample data generated in demonstration mode.', new Date(Date.now() + 24 * 3600_000).toISOString(), now(), now());
        run("UPDATE request_recipients SET status = 'quoted' WHERE request_id = ? AND bakery_id = ?", requestId, b.id);
        notify(rq.customer_id, 'new_quote', `New quotation from ${b.name}`, `Total ₹${(price + delivery).toLocaleString('en-IN')} (demo)`, `#/requests/${requestId}`);
      } catch (e) { console.error('[demo]', e.message); }
    }, 3000 + i * 2500 + Math.random() * 2000).unref();
  });
}

export function clearDemoData() {
  const files = [];
  tx(() => {
    run('DELETE FROM reviews WHERE is_demo = 1');
    run('DELETE FROM orders WHERE is_demo = 1');
    run('DELETE FROM cake_requests WHERE is_demo = 1');
    for (const f of all('SELECT stored_name FROM files WHERE is_demo = 1 OR owner_user_id IN (SELECT id FROM users WHERE is_demo = 1)')) files.push(f.stored_name);
    run('DELETE FROM files WHERE is_demo = 1 OR owner_user_id IN (SELECT id FROM users WHERE is_demo = 1)');
    run('DELETE FROM quotations WHERE is_demo = 1');
    run('DELETE FROM users WHERE is_demo = 1');
  });
  for (const f of files) fs.rmSync(path.join(UPLOAD_DIR, path.basename(f)), { force: true });
  return { ok: true, removed_files: files.length };
}
