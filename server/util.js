import { all, get, run, now, settingNum } from './db.js';
import { isBakedItem } from './constants.js';

export const j = (s, fallback = []) => { try { return JSON.parse(s); } catch { return fallback; } };

/** Delivery date + time are entered in the marketplace's local timezone (default Asia/Kolkata, UTC+05:30). */
export function deliveryTs(date, time) {
  const off = settingNum('timezone_offset_minutes') || 0;
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - off * 60_000).toISOString();
}
export const hoursFromNow = (h) => new Date(Date.now() + h * 3600_000).toISOString();
export const addHours = (iso, h) => new Date(new Date(iso).getTime() + h * 3600_000).toISOString();

export function notify(userId, type, title, body, link) {
  if (!userId) return;
  run('INSERT INTO notifications(user_id, type, title, body, link, is_read, created_at) VALUES (?,?,?,?,?,0,?)',
    userId, type, title, body ?? null, link ?? null, now());
}
export function notifyAdmins(type, title, body, link) {
  for (const a of all("SELECT id FROM users WHERE role = 'admin' AND status = 'active'")) notify(a.id, type, title, body, link);
}

/**
 * Reputation signals computed only from real data: reviews, completed and cancelled orders.
 * Nothing here is invented; a bakery with no history simply shows zeros and is labelled "New".
 */
export function bakeryStats(ids) {
  const out = {};
  for (const id of ids) {
    const r = get(
      `SELECT COUNT(*) AS review_count, ROUND(AVG(rating), 2) AS avg_rating,
              ROUND(AVG(design_rating), 2) AS avg_design, ROUND(AVG(punctuality_rating), 2) AS avg_punctuality
         FROM reviews WHERE bakery_id = ? AND hidden = 0`, id);
    const o = get(
      `SELECT SUM(status = 'completed') AS completed,
              SUM(status = 'cancelled' AND cancelled_by = 'bakery') AS bakery_cancelled
         FROM orders WHERE bakery_id = ? AND confirmed_at IS NOT NULL`, id);
    out[id] = {
      review_count: r.review_count, avg_rating: r.avg_rating, avg_design: r.avg_design, avg_punctuality: r.avg_punctuality,
      completed_orders: o.completed || 0, bakery_cancelled: o.bakery_cancelled || 0,
    };
  }
  return out;
}

export function ratingBreakdown(bakeryId) {
  const rows = all('SELECT rating, COUNT(*) AS n FROM reviews WHERE bakery_id = ? AND hidden = 0 GROUP BY rating', bakeryId);
  const out = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of rows) out[r.rating] = r.n;
  return out;
}

export const money = (n) => '₹' + Number(n).toLocaleString('en-IN');
// Baked items (brownies, cookies…) are ordered in pieces, so they have no comparable cake weight.
export const effectiveWeight = (req) => (isBakedItem(req.cake_type) ? null : req.weight_kg ?? (req.servings ? Math.max(0.5, req.servings / 10) : null));
