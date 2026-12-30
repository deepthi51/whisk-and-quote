import fs from 'node:fs';
import path from 'node:path';
import { all, get, UPLOAD_DIR, settingBool, settingNum } from '../db.js';
import { notFound, forbidden, unauthorized } from '../lib/app.js';
import { CATEGORIES, BAKED_ITEMS, FLAVORS, SHAPES, BRAND } from '../constants.js';
import { courierConfigured } from '../courier.js';
import { canViewFile } from '../files.js';
import { bakeryPublic, areaNames } from '../views.js';
import { bakeryStats, ratingBreakdown } from '../util.js';
import { paymentsConfigured } from '../payments.js';
import { phoneRequired, emailRequired, modeOf, canSend } from '../otp.js';
import { supportEmail } from '../privacy.js';
import { emailCheckMode } from '../emailcheck.js';

export default function (app) {
  app.get('/api/health', () => ({ ok: true }));

  app.get('/api/config', () => {
    const cities = all('SELECT id, name, state FROM cities WHERE active = 1 ORDER BY name').map((c) => ({
      ...c, areas: all('SELECT id, name FROM areas WHERE city_id = ? AND active = 1 ORDER BY name', c.id),
    }));
    return {
      brand: BRAND, support_email: supportEmail(),
      demo_mode: process.env.DEMO_MODE === 'true',
      payments_enabled: paymentsConfigured(),
      email_check: emailCheckMode() !== 'off', otp_cooldown: Number(process.env.OTP_COOLDOWN_SECONDS ?? 60), otp_phone: phoneRequired(), otp_email: emailRequired(), otp_phone_mode: modeOf('phone'), otp_email_mode: modeOf('email'), live_delivery: courierConfigured(), can_reset: canSend('email') || canSend('phone'),
      pilot_free: settingBool('pilot_free'),
      min_lead_hours: settingNum('min_lead_hours'),
      quote_window_hours: settingNum('quote_window_hours'),
      categories: CATEGORIES, items: BAKED_ITEMS, flavors: FLAVORS, shapes: SHAPES, cities,
    };
  });

  app.get('/api/bakeries', (req) => {
    const where = ["b.status = 'approved'", "u.status = 'active'"];
    const params = [];
    if (req.query.city_id) { where.push('b.city_id = ?'); params.push(Number(req.query.city_id)); }
    if (req.query.q) { where.push('(b.name LIKE ? OR b.description LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    if (req.query.category) { where.push('b.categories LIKE ?'); params.push(`%"${req.query.category}"%`); }
    const rows = all(`SELECT b.* FROM bakeries b JOIN users u ON u.id = b.user_id WHERE ${where.join(' AND ')} LIMIT 60`, ...params);
    const stats = bakeryStats(rows.map((b) => b.id));
    // Promoted bakeries are listed first and always carry a visible "Promoted" label.
    return rows.map((b) => bakeryPublic(b, { stats: stats[b.id] }))
      .sort((a, b) => (b.promoted - a.promoted) || ((b.stats.avg_rating || 0) - (a.stats.avg_rating || 0)));
  });

  app.get('/api/bakeries/:id', (req) => {
    const b = get(`SELECT b.* FROM bakeries b JOIN users u ON u.id = b.user_id
                    WHERE b.id = ? AND b.status = 'approved' AND u.status = 'active'`, req.params.id);
    if (!b) throw notFound('That bakery is not available.');
    return { ...bakeryPublic(b, { detail: true }), rating_breakdown: ratingBreakdown(b.id) };
  });

  app.get('/api/bakeries/:id/reviews', (req) => {
    const b = get("SELECT id, name FROM bakeries WHERE id = ? AND status = 'approved'", req.params.id);
    if (!b) throw notFound('That bakery is not available.');
    const rows = all(
      `SELECT r.id, r.rating, r.design_rating, r.punctuality_rating, r.title, r.body, r.reply, r.replied_at, r.created_at,
              r.is_demo, u.name AS customer_name
         FROM reviews r JOIN users u ON u.id = r.customer_id
        WHERE r.bakery_id = ? AND r.hidden = 0 ORDER BY r.created_at DESC LIMIT 100`, b.id);
    // Show first name + initial only.
    const reviews = rows.map((r) => {
      const parts = r.customer_name.trim().split(/\s+/);
      const { customer_name, ...rest } = r;
      return { ...rest, reviewer: parts[0] + (parts[1] ? ` ${parts[1][0]}.` : '') };
    });
    return { bakery: { id: b.id, name: b.name }, stats: bakeryStats([b.id])[b.id], breakdown: ratingBreakdown(b.id), reviews };
  });

  app.get('/api/files/:id', async (req, res) => {
    const f = get('SELECT * FROM files WHERE id = ?', req.params.id);
    if (!f) throw notFound();
    if (!canViewFile(f, req.user)) throw req.user ? forbidden() : unauthorized();
    const full = path.join(UPLOAD_DIR, path.basename(f.stored_name));
    if (!fs.existsSync(full)) throw notFound();
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Length', f.size);
    res.setHeader('Cache-Control', f.is_public ? 'public, max-age=86400' : 'private, max-age=3600');
    // Uploaded content can never execute in our origin.
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', 'inline');
    // Wait for the stream to finish so the framework doesn't append its own JSON reply to the image bytes.
    await new Promise((resolve) => {
      const stream = fs.createReadStream(full);
      stream.on('error', () => { res.destroy(); resolve(); });
      res.on('close', resolve);
      stream.pipe(res);
    });
    return undefined;
  });
}
