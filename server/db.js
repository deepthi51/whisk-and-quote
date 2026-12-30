import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS, HYDERABAD_AREAS, OLD_CUPCAKES } from './constants.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, process.env.DB_FILE || 'marketplace.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

const clean = (params) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
export const get = (sql, ...p) => db.prepare(sql).get(...clean(p));
export const all = (sql, ...p) => db.prepare(sql).all(...clean(p));
export const run = (sql, ...p) => {
  const r = db.prepare(sql).run(...clean(p));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
};
export const exec = (sql) => db.exec(sql);
let inTx = false;
/** Runs fn in a transaction. A tx() inside another one joins it. */
export function tx(fn) {
  if (inTx) return fn();
  db.exec('BEGIN IMMEDIATE');
  inTx = true;
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { inTx = false; }
}
export const now = () => new Date().toISOString();
export const inList = (arr) => arr.map(() => '?').join(',');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS cities (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, state TEXT, active INTEGER NOT NULL DEFAULT 1, UNIQUE(name, state)
);
CREATE TABLE IF NOT EXISTS areas (
  id INTEGER PRIMARY KEY, city_id INTEGER NOT NULL REFERENCES cities(id), name TEXT NOT NULL, pincode TEXT,
  active INTEGER NOT NULL DEFAULT 1, UNIQUE(city_id, name)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('customer','bakery','admin')),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL, created_at TEXT NOT NULL, user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
-- Browsers that have signed in to an account before. They can still sign in while someone else is guessing its password.
CREATE TABLE IF NOT EXISTS known_devices (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_devices_user ON known_devices(user_id);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY, owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('reference','portfolio','license')),
  stored_name TEXT NOT NULL, original_name TEXT, mime TEXT NOT NULL, size INTEGER NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0, is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price_monthly INTEGER NOT NULL DEFAULT 0,
  perks TEXT, active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS bakeries (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, owner_name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('shop','home')),
  city_id INTEGER NOT NULL REFERENCES cities(id), address TEXT NOT NULL,
  serves_all_city INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  categories TEXT NOT NULL DEFAULT '[]', flavors TEXT NOT NULL DEFAULT '[]',
  offers_egg INTEGER NOT NULL DEFAULT 1, offers_eggless INTEGER NOT NULL DEFAULT 1,
  min_weight_kg REAL NOT NULL DEFAULT 0.5, min_order_amount INTEGER NOT NULL DEFAULT 0,
  price_from_per_kg INTEGER,
  pricing_notes TEXT,
  lead_time_hours INTEGER NOT NULL DEFAULT 24, max_orders_per_day INTEGER NOT NULL DEFAULT 5,
  offers_delivery INTEGER NOT NULL DEFAULT 1, offers_pickup INTEGER NOT NULL DEFAULT 1,
  delivery_notes TEXT,
  hours TEXT NOT NULL DEFAULT '{}',
  license_no TEXT,
  accepting_requests INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  status_reason TEXT,
  promoted_until TEXT, plan_id INTEGER REFERENCES subscription_plans(id),
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, verified_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bakeries_city ON bakeries(city_id, status);
CREATE TABLE IF NOT EXISTS bakery_areas (
  bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE,
  area_id INTEGER NOT NULL REFERENCES areas(id), PRIMARY KEY (bakery_id, area_id)
);
CREATE TABLE IF NOT EXISTS bakery_images (
  id INTEGER PRIMARY KEY, bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, caption TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bakery_documents (
  id INTEGER PRIMARY KEY, bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, label TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bakery_blackouts (
  bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE, day TEXT NOT NULL, PRIMARY KEY (bakery_id, day)
);

CREATE TABLE IF NOT EXISTS cake_requests (
  id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES users(id),
  city_id INTEGER NOT NULL REFERENCES cities(id), area_id INTEGER NOT NULL REFERENCES areas(id),
  cake_type TEXT NOT NULL, flavor TEXT NOT NULL, servings INTEGER, weight_kg REAL,
  shape TEXT, design_notes TEXT, egg_pref TEXT NOT NULL, fulfilment TEXT NOT NULL,
  delivery_date TEXT NOT NULL, delivery_time TEXT NOT NULL, delivery_ts TEXT NOT NULL,
  delivery_address TEXT, budget INTEGER, notes TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','booking','booked','completed','cancelled','expired')),
  quotes_close_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_requests_customer ON cake_requests(customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_requests_status ON cake_requests(status, quotes_close_at);
CREATE TABLE IF NOT EXISTS request_images (
  request_id INTEGER NOT NULL REFERENCES cake_requests(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (request_id, file_id)
);
CREATE TABLE IF NOT EXISTS request_recipients (
  id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES cake_requests(id) ON DELETE CASCADE,
  bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','viewed','declined','quoted')),
  decline_reason TEXT, score REAL NOT NULL DEFAULT 0, viewed_at TEXT, created_at TEXT NOT NULL,
  UNIQUE (request_id, bakery_id)
);
CREATE INDEX IF NOT EXISTS idx_recipients_bakery ON request_recipients(bakery_id, status);
CREATE TABLE IF NOT EXISTS request_messages (
  id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES cake_requests(id) ON DELETE CASCADE,
  bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer','bakery')),
  body TEXT NOT NULL, created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wa_messages (
  id INTEGER PRIMARY KEY, wamid TEXT UNIQUE, bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE,
  request_id INTEGER REFERENCES cake_requests(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, price INTEGER, flavor TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wa_bakery ON wa_messages(bakery_id, id);

CREATE TABLE IF NOT EXISTS quotations (
  id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES cake_requests(id) ON DELETE CASCADE,
  bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','accepted','not_selected','withdrawn','expired')),
  feasibility TEXT NOT NULL CHECK (feasibility IN ('yes','with_changes')),
  design_note TEXT,
  breakdown TEXT NOT NULL, cake_price INTEGER NOT NULL, delivery_charge INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
  confirmed_flavor TEXT NOT NULL, confirmed_weight_kg REAL NOT NULL, confirmed_servings INTEGER,
  prep_hours INTEGER NOT NULL, offers_delivery INTEGER NOT NULL DEFAULT 1, offers_pickup INTEGER NOT NULL DEFAULT 1,
  notes TEXT, valid_until TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (request_id, bakery_id)
);
CREATE INDEX IF NOT EXISTS idx_quotes_request ON quotations(request_id, status);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES cake_requests(id),
  quotation_id INTEGER NOT NULL REFERENCES quotations(id),
  customer_id INTEGER NOT NULL REFERENCES users(id), bakery_id INTEGER NOT NULL REFERENCES bakeries(id),
  status TEXT NOT NULL DEFAULT 'pending_booking',
  fulfilment TEXT, contact_name TEXT, contact_phone TEXT, delivery_address TEXT, customer_note TEXT,
  delivery_date TEXT NOT NULL, delivery_time TEXT NOT NULL,
  cake_price INTEGER NOT NULL, delivery_charge INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
  payment_method TEXT, payment_status TEXT NOT NULL DEFAULT 'unpaid', payment_ref TEXT, gateway_order_id TEXT,
  commission_rate REAL NOT NULL DEFAULT 0, commission_amount INTEGER NOT NULL DEFAULT 0,
  hold_expires_at TEXT, cancel_reason TEXT, cancelled_by TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, confirmed_at TEXT, delivered_at TEXT, completed_at TEXT, cancelled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
-- A quotation can be re-accepted after an abandoned booking, but only one live order may exist for it.
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_active_quote ON orders(quotation_id) WHERE status != 'cancelled';
CREATE INDEX IF NOT EXISTS idx_orders_bakery ON orders(bakery_id, status);
CREATE TABLE IF NOT EXISTS order_photos (
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, created_at TEXT NOT NULL,
  PRIMARY KEY (order_id, file_id)
);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL, note TEXT, actor_role TEXT, created_at TEXT NOT NULL
);

-- One row per attempt to pay online. An order can have several (the customer closed the window, or changed to pickup).
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  gateway_order_id TEXT NOT NULL UNIQUE, payment_id TEXT, amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','refund_due','refunded')),
  checked_at TEXT, created_at TEXT NOT NULL, paid_at TEXT, refund_id TEXT, refunded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);

-- One row per rider booked through the delivery service. Only one can be in progress for an order.
CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('booking','active','done','failed','cancelled')),
  courier_order_id TEXT, courier_status TEXT, cost REAL,
  from_lat REAL, from_lng REAL, to_lat REAL, to_lng REAL, lat REAL, lng REAL, located_at TEXT,
  checked_at TEXT, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_deliveries_active ON deliveries(order_id) WHERE status IN ('booking','active');

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
  bakery_id INTEGER NOT NULL REFERENCES bakeries(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  design_rating INTEGER CHECK (design_rating BETWEEN 1 AND 5),
  punctuality_rating INTEGER CHECK (punctuality_rating BETWEEN 1 AND 5),
  title TEXT, body TEXT, reply TEXT, replied_at TEXT,
  hidden INTEGER NOT NULL DEFAULT 0, is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviews_bakery ON reviews(bakery_id, hidden);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id), request_id INTEGER REFERENCES cake_requests(id),
  reporter_id INTEGER NOT NULL REFERENCES users(id), reporter_role TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('issue','dispute','cancellation')),
  subject TEXT NOT NULL, description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','dismissed')),
  resolution TEXT, resolved_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT,
  is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);

CREATE TABLE IF NOT EXISTS otp_codes (
  id INTEGER PRIMARY KEY, phone TEXT NOT NULL, code_hash TEXT NOT NULL, ip TEXT,
  expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, consumed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone, created_at);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, actor_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id INTEGER, meta TEXT, created_at TEXT NOT NULL
);
`;

db.exec(SCHEMA);
try { db.exec('ALTER TABLE users ADD COLUMN phone_verified INTEGER NOT NULL DEFAULT 0'); } catch { /* column already exists */ }
try { db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0'); } catch { /* column already exists */ }
// Bakers who picked the old "Cupcakes / dessert table" now have "Cupcakes".
for (const b of all('SELECT id, categories FROM bakeries WHERE categories LIKE ?', `%${OLD_CUPCAKES}%`)) {
  const cats = JSON.parse(b.categories).map((c) => (c === OLD_CUPCAKES ? 'Cupcakes' : c));
  run('UPDATE bakeries SET categories = ? WHERE id = ?', JSON.stringify([...new Set(cats)]), b.id);
}

// Columns added after the first release. Each is skipped if the database already has it.
for (const [table, name] of [
  ['bakeries', 'pincode'], // where the rider collects: decides the delivery charge
  ['bakeries', 'upi_id'], // where the platform sends the bakery's money
  ['orders', 'rider_name'], ['orders', 'rider_phone'], ['orders', 'rider_link'],
  ['orders', 'rider_error'], ['orders', 'rider_try_at'], ['orders', 'rider_manual'], // problems with automatic booking
  ['orders', 'payout_amount'], ['orders', 'payout_ref'], ['orders', 'payout_at'],
  ['orders', 'vehicle'], // scooter or car
  ['orders', 'delivery_quote'], // the delivery company's price last shown to the customer (JSON)
  ['orders', 'photo_asked_at'], // the customer asked to see the finished cake
]) {
  if (!all(`PRAGMA table_info(${table})`).some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${{ payout_amount: 'INTEGER', rider_manual: 'INTEGER NOT NULL DEFAULT 0' }[name] || 'TEXT'}`);
}
// The delivery charge used to be part of the quote. It is now added when the customer books.
db.exec("UPDATE quotations SET delivery_charge = 0, total = cake_price WHERE status = 'submitted' AND delivery_charge > 0");
// The platform arranges riders for every bakery, so all of them can take delivery orders.
db.exec('UPDATE bakeries SET offers_delivery = 1 WHERE offers_delivery = 0');

for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
  db.prepare('INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)').run(k, v);
}

// Reference data: a starting city and its real neighbourhoods. Admins add more cities/areas from the dashboard,
// so the marketplace can expand city by city without code changes.
if (!get('SELECT 1 FROM cities LIMIT 1')) {
  const cityId = run('INSERT INTO cities(name, state) VALUES (?, ?)', 'Hyderabad', 'Telangana').id;
  const areas = [
    'Kukatpally', 'KPHB Colony', 'Miyapur', 'Madhapur', 'Hitech City', 'Gachibowli', 'Kondapur', 'Manikonda',
    'Banjara Hills', 'Jubilee Hills', 'Ameerpet', 'Begumpet', 'Secunderabad', 'Kompally', 'Bachupally',
    'Nizampet', 'Uppal', 'LB Nagar', 'Dilsukhnagar', 'Mehdipatnam', 'Tolichowki', 'Attapur',
  ];
  for (const a of areas) run('INSERT INTO areas(city_id, name) VALUES (?, ?)', cityId, a);
}
// Keep Hyderabad's area list complete. Only missing names are added; areas an admin turned off stay off.
{
  const hyd = get("SELECT id FROM cities WHERE name = 'Hyderabad'");
  if (hyd) for (const a of HYDERABAD_AREAS) db.prepare('INSERT OR IGNORE INTO areas(city_id, name) VALUES (?, ?)').run(hyd.id, a);
}

export function setting(key) {
  return get('SELECT value FROM settings WHERE key = ?', key)?.value;
}
export const settingNum = (key) => Number(setting(key));
export const settingBool = (key) => setting(key) === 'true';
export function audit(actorId, action, entity, entityId, meta) {
  run('INSERT INTO audit_log(actor_id, action, entity, entity_id, meta, created_at) VALUES (?,?,?,?,?,?)',
    actorId ?? null, action, entity ?? null, entityId ?? null, meta ? JSON.stringify(meta) : null, now());
}

export default db;
