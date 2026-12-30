import { all, get, run, now, tx, audit, setting } from '../db.js';
import { rules as r, validate } from '../lib/validate.js';
import { badRequest, conflict, notFound, forbidden } from '../lib/app.js';
import { requireRole, endAllSessions } from '../auth.js';
import { eraseUser } from '../erase.js';
import { distributeOpen } from '../matching.js';
import { alertBakeryApproved } from '../baker-chat.js';
import { notify, bakeryStats, j } from '../util.js';
import { quoteView, orderSummary, requestImages, orderEvents } from '../views.js';
import { setRider, recordPayout, bakeryShare, PAYOUT_DUE } from '../orders.js';
import { bookRider, cancelRider, courierConfigured } from '../courier.js';
import { refundPayment, paymentsConfigured } from '../payments.js';
import { DEFAULT_SETTINGS } from '../constants.js';

const admin = requireRole('admin');

const SETTING_RULES = {
  pilot_free: r.bool(), commission_enabled: r.bool(), subscriptions_enabled: r.bool(), promoted_enabled: r.bool(),
  commission_percent: r.num('Commission %', { min: 0, max: 40 }),
  quote_window_hours: r.int('Quote window (hours)', { min: 1, max: 168 }),
  min_lead_hours: r.int('Minimum lead time (hours)', { min: 1, max: 168 }),
  max_bakeries_per_request: r.int('Bakeries per request', { min: 1, max: 100 }),
  booking_hold_minutes: r.int('Booking hold (minutes)', { min: 10, max: 1440 }),
  rider_lead_hours: r.int('Book riders (hours before)', { min: 2, max: 24 }),
  delivery_fee: r.int('Delivery charge', { min: 0, max: 5000 }),
  delivery_base_km: r.int('Distance included (km)', { min: 0, max: 200 }),
  delivery_per_km: r.num('Charge per extra km', { min: 0, max: 500 }),
  car_fee: r.int('Car charge', { min: 0, max: 10000 }),
  car_base_km: r.int('Distance included for a car (km)', { min: 0, max: 200 }),
  car_per_km: r.num('Car charge per extra km', { min: 0, max: 500 }),
  scooter_max_kg: r.num('Heaviest cake by scooter (kg)', { min: 0.5, max: 20 }),
  scooter_max_pieces: r.int('Most pieces by scooter', { min: 1, max: 1000 }),
  delivery_max_km: r.int('Farthest delivery (km)', { min: 1, max: 500 }),
  auto_complete_hours: r.int('Auto-complete (hours)', { min: 1, max: 240 }),
};

// With a delivery service, only orders it couldn't handle need a person.
const NEEDS_RIDER = `fulfilment = 'delivery' AND rider_name IS NULL AND status IN ('confirmed','preparing','ready')${courierConfigured() ? " AND (rider_error IS NOT NULL OR vehicle = 'car')" : ''}`;

function daySeries(table, col, days = 14, where = '1=1') {
  const rows = all(`SELECT substr(${col}, 1, 10) AS d, COUNT(*) AS n FROM ${table} WHERE ${where} AND ${col} >= ? GROUP BY d`,
    new Date(Date.now() - days * 86400_000).toISOString());
  const map = Object.fromEntries(rows.map((x) => [x.d, x.n]));
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.now() - (days - 1 - i) * 86400_000).toISOString().slice(0, 10);
    return { day: d, n: map[d] || 0 };
  });
}

export default function (app) {
  app.get('/api/admin/overview', admin, () => {
    const users = get("SELECT SUM(role='customer') AS customers, SUM(role='bakery') AS bakery_users FROM users");
    const bakeries = get("SELECT SUM(status='approved') AS approved, SUM(status='pending') AS pending, SUM(status='suspended') AS suspended, SUM(status='rejected') AS rejected FROM bakeries");
    const reqs = get(`SELECT COUNT(*) AS total, SUM(status='open') AS open, SUM(created_at > ?) AS last7,
                      SUM(NOT EXISTS (SELECT 1 FROM request_recipients rr WHERE rr.request_id = cake_requests.id)) AS unmatched
                      FROM cake_requests`, new Date(Date.now() - 7 * 86400_000).toISOString());
    const quoted = get('SELECT COUNT(DISTINCT q.request_id) AS n FROM quotations q WHERE EXISTS (SELECT 1 FROM request_recipients rr WHERE rr.request_id = q.request_id)').n;
    const withRecipients = get('SELECT COUNT(DISTINCT request_id) AS n FROM request_recipients').n;
    const quotes = get('SELECT COUNT(*) AS n FROM quotations').n;
    const orders = get(`SELECT COUNT(*) AS total, SUM(status = 'completed') AS completed, SUM(status = 'cancelled' AND confirmed_at IS NOT NULL) AS cancelled,
                         COALESCE(SUM(CASE WHEN confirmed_at IS NOT NULL AND status != 'cancelled' THEN total END), 0) AS gmv,
                         COALESCE(SUM(commission_amount), 0) AS commission,
                         SUM(confirmed_at IS NOT NULL) AS booked
                         FROM orders`);
    const reports = get("SELECT SUM(status IN ('open','investigating')) AS open FROM reports");
    const byCity = all(`SELECT c.name, COUNT(r.id) AS requests FROM cities c LEFT JOIN cake_requests r ON r.city_id = c.id GROUP BY c.id ORDER BY requests DESC`);
    const topAreas = all(`SELECT a.name, COUNT(*) AS requests, SUM(NOT EXISTS (SELECT 1 FROM request_recipients rr WHERE rr.request_id = r.id)) AS unmatched
                          FROM cake_requests r JOIN areas a ON a.id = r.area_id GROUP BY a.id ORDER BY requests DESC LIMIT 8`);
    return {
      users: { customers: users.customers || 0, bakery_users: users.bakery_users || 0 },
      bakeries: { approved: bakeries.approved || 0, pending: bakeries.pending || 0, suspended: bakeries.suspended || 0, rejected: bakeries.rejected || 0 },
      requests: { total: reqs.total, open: reqs.open || 0, last7: reqs.last7 || 0, unmatched: reqs.unmatched || 0 },
      quotes: { total: quotes, requests_quoted: quoted, quote_rate: withRecipients ? quoted / withRecipients : null, avg_per_quoted_request: quoted ? quotes / quoted : null },
      orders: { booked: orders.booked || 0, completed: orders.completed || 0, cancelled: orders.cancelled || 0, gmv: orders.gmv, commission: orders.commission,
        conversion: reqs.total ? (orders.booked || 0) / reqs.total : null },
      open_reports: reports.open || 0,
      riders_needed: get(`SELECT COUNT(*) AS n FROM orders WHERE ${NEEDS_RIDER}`).n,
      refunds_due: get("SELECT COUNT(*) AS n FROM payments WHERE status = 'refund_due'").n,
      payouts_due: get(`SELECT COUNT(*) AS n FROM orders o WHERE ${PAYOUT_DUE}`).n,
      series: {
        requests: daySeries('cake_requests', 'created_at'),
        quotes: daySeries('quotations', 'created_at'),
        orders: daySeries('orders', 'confirmed_at', 14, 'confirmed_at IS NOT NULL'),
      },
      by_city: byCity, top_areas: topAreas,
    };
  });

  // ---- Bakery verification ----
  app.get('/api/admin/bakeries', admin, (req) => {
    const where = ['1=1']; const p = [];
    if (req.query.status) { where.push('b.status = ?'); p.push(req.query.status); }
    if (req.query.q) { where.push('(b.name LIKE ? OR b.owner_name LIKE ? OR b.email LIKE ?)'); p.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`); }
    return all(`SELECT b.*, c.name AS city FROM bakeries b JOIN cities c ON c.id = b.city_id WHERE ${where.join(' AND ')} ORDER BY
                  CASE b.status WHEN 'pending' THEN 0 ELSE 1 END, b.created_at DESC LIMIT 200`, ...p).map((b) => ({
      id: b.id, name: b.name, owner_name: b.owner_name, email: b.email, phone: b.phone, type: b.type, city: b.city, status: b.status,
      created_at: b.created_at, promoted_until: b.promoted_until, is_demo: !!b.is_demo,
      documents: get('SELECT COUNT(*) AS n FROM bakery_documents WHERE bakery_id = ?', b.id).n,
      portfolio: get('SELECT COUNT(*) AS n FROM bakery_images WHERE bakery_id = ?', b.id).n,
    }));
  });

  app.get('/api/admin/bakeries/:id', admin, (req) => {
    const b = get('SELECT b.*, c.name AS city FROM bakeries b JOIN cities c ON c.id = b.city_id WHERE b.id = ?', req.params.id);
    if (!b) throw notFound();
    return {
      ...b, categories: j(b.categories), flavors: j(b.flavors), hours: j(b.hours, {}),
      areas: b.serves_all_city ? ['Entire city'] : all('SELECT a.name FROM bakery_areas ba JOIN areas a ON a.id = ba.area_id WHERE ba.bakery_id = ?', b.id).map((a) => a.name),
      documents: all('SELECT id, file_id, label FROM bakery_documents WHERE bakery_id = ?', b.id),
      images: all('SELECT file_id, caption FROM bakery_images WHERE bakery_id = ? LIMIT 12', b.id),
      stats: bakeryStats([b.id])[b.id],
    };
  });

  app.post('/api/admin/bakeries/:id/status', admin, async (req) => {
    const d = validate({ action: r.oneOf('Action', ['approve', 'reject', 'suspend', 'reinstate']), reason: r.str('Reason', { required: false, max: 400 }) }, await req.json());
    const b = get('SELECT * FROM bakeries WHERE id = ?', req.params.id);
    if (!b) throw notFound();
    if ((d.action === 'reject' || d.action === 'suspend') && !d.reason) throw badRequest('Please give a reason. The bakery will see it.', { reason: 'A reason is required.' });
    const map = { approve: 'approved', reinstate: 'approved', reject: 'rejected', suspend: 'suspended' };
    run('UPDATE bakeries SET status = ?, status_reason = ?, verified_at = CASE WHEN ? = \'approved\' THEN COALESCE(verified_at, ?) ELSE verified_at END WHERE id = ?',
      map[d.action], d.reason ?? null, map[d.action], now(), b.id);
    if (d.action === 'suspend') {
      const open = all("SELECT id, request_id FROM quotations WHERE bakery_id = ? AND status = 'submitted'", b.id);
      run("UPDATE quotations SET status = 'withdrawn', updated_at = ? WHERE bakery_id = ? AND status = 'submitted'", now(), b.id);
      void open;
    }
    audit(req.user.id, `bakery.${d.action}`, 'bakery', b.id, { reason: d.reason });
    const msgs = {
      approve: ['Your bakery is verified', 'You can now receive cake requests and send quotations.'],
      reinstate: ['Your bakery is active again', 'You can receive requests again.'],
      reject: ['Your registration was not approved', d.reason],
      suspend: ['Your bakery has been suspended', d.reason],
    }[d.action];
    notify(b.user_id, 'bakery_status', msgs[0], msgs[1], '#/bakery/dashboard');
    if (d.action === 'approve' && b.status !== 'approved') alertBakeryApproved(b);
    let sent = 0;
    if (map[d.action] === 'approved') sent = distributeOpen();
    return { ok: true, requests_sent: sent };
  });

  app.post('/api/admin/bakeries/:id/promote', admin, async (req) => {
    const d = validate({ days: r.int('Days', { min: 0, max: 365 }) }, await req.json());
    const b = get('SELECT id FROM bakeries WHERE id = ?', req.params.id);
    if (!b) throw notFound();
    run('UPDATE bakeries SET promoted_until = ? WHERE id = ?', d.days ? new Date(Date.now() + d.days * 86400_000).toISOString() : null, b.id);
    audit(req.user.id, 'bakery.promote', 'bakery', b.id, { days: d.days });
    return { ok: true };
  });

  // ---- Accounts ----
  app.get('/api/admin/users', admin, (req) => {
    const where = ['1=1']; const p = [];
    if (req.query.role) { where.push('role = ?'); p.push(req.query.role); }
    if (req.query.q) { where.push('(name LIKE ? OR email LIKE ?)'); p.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    return all(`SELECT id, role, name, email, phone, status, is_demo, created_at, last_login_at FROM users WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 200`, ...p);
  });

  app.post('/api/admin/users/:id/status', admin, async (req) => {
    const d = validate({ status: r.oneOf('Status', ['active', 'suspended']) }, await req.json());
    const u = get('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) throw notFound();
    if (u.id === req.user.id) throw forbidden('You cannot change your own account status.');
    if (u.role === 'admin') throw forbidden('Admin accounts cannot be suspended here.');
    if (u.email.endsWith('@deleted.invalid')) throw conflict('This account’s data was deleted, so it can’t be used again.');
    run('UPDATE users SET status = ? WHERE id = ?', d.status, u.id);
    if (d.status === 'suspended') endAllSessions(u.id);
    audit(req.user.id, `user.${d.status}`, 'user', u.id);
    return { ok: true };
  });

  // Someone asked us to delete their data. This can't be undone.
  app.post('/api/admin/users/:id/delete-data', admin, async (req) => {
    const u = get('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) throw notFound();
    if (u.role === 'admin') throw forbidden('Admin accounts can’t be deleted here.');
    if (u.email.endsWith('@deleted.invalid')) throw conflict('This account’s data was already deleted.');
    await eraseUser(u, req.user.id);
    return { ok: true };
  });

  // ---- Marketplace monitoring ----
  app.get('/api/admin/requests', admin, (req) => {
    const where = ['1=1']; const p = [];
    if (req.query.status) { where.push('r.status = ?'); p.push(req.query.status); }
    return all(
      `SELECT r.*, u.name AS customer_name, u.email AS customer_email, a.name AS area,
              (SELECT COUNT(*) FROM request_recipients WHERE request_id = r.id) AS matched,
              (SELECT COUNT(*) FROM quotations WHERE request_id = r.id) AS quotes
         FROM cake_requests r JOIN users u ON u.id = r.customer_id JOIN areas a ON a.id = r.area_id
        WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC LIMIT 200`, ...p)
      .map((x) => ({ id: x.id, status: x.status, cake_type: x.cake_type, flavor: x.flavor, delivery_date: x.delivery_date, area: x.area,
        customer_name: x.customer_name, customer_email: x.customer_email, matched: x.matched, quotes: x.quotes, budget: x.budget, created_at: x.created_at, is_demo: !!x.is_demo }));
  });

  app.get('/api/admin/requests/:id', admin, (req) => {
    const row = get('SELECT r.*, a.name AS area, u.name AS customer_name FROM cake_requests r JOIN areas a ON a.id = r.area_id JOIN users u ON u.id = r.customer_id WHERE r.id = ?', req.params.id);
    if (!row) throw notFound();
    return {
      request: { ...row, images: requestImages(row.id) },
      recipients: all('SELECT rr.status, rr.decline_reason, b.id AS bakery_id, b.name FROM request_recipients rr JOIN bakeries b ON b.id = rr.bakery_id WHERE rr.request_id = ?', row.id),
      quotes: all('SELECT q.*, b.name AS bakery_name FROM quotations q JOIN bakeries b ON b.id = q.bakery_id WHERE q.request_id = ? ORDER BY q.total', row.id).map((q) => ({ ...quoteView(q), bakery_name: q.bakery_name })),
    };
  });

  app.get('/api/admin/orders', admin, (req) => {
    const where = ['1=1']; const p = [];
    if (req.query.status) { where.push('o.status = ?'); p.push(req.query.status); }
    return all(
      `SELECT o.*, b.name AS bakery_name, u.name AS customer_name FROM orders o JOIN bakeries b ON b.id = o.bakery_id JOIN users u ON u.id = o.customer_id
        WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC LIMIT 200`, ...p)
      .map((o) => ({ ...orderSummary(o), bakery_name: o.bakery_name, customer_name: o.customer_name, commission_amount: o.commission_amount }));
  });

  // ---- Deliveries: the platform books a rider for every delivery order ----
  app.get('/api/admin/deliveries', admin, () =>
    all(`SELECT o.*, b.name AS bakery_name, b.address AS bakery_address, a.name AS area,
                (SELECT cost FROM deliveries d WHERE d.order_id = o.id AND d.status = 'active') AS cost FROM orders o
           JOIN bakeries b ON b.id = o.bakery_id JOIN cake_requests r ON r.id = o.request_id JOIN areas a ON a.id = r.area_id
          WHERE o.fulfilment = 'delivery' AND o.status IN ('confirmed','preparing','ready','out_for_delivery')
          ORDER BY o.delivery_date, o.delivery_time`)
      .map((o) => ({ ...orderSummary(o), bakery_name: o.bakery_name, bakery_address: o.bakery_address, area: o.area, rider_name: o.rider_name, rider_error: o.rider_error, automatic: courierConfigured() && !o.rider_manual, cost: o.cost, vehicle: o.vehicle })));

  app.post('/api/admin/orders/:id/rider', admin, async (req) => {
    const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o) throw notFound();
    const d = validate({
      name: r.str('Rider’s name', { max: 80 }), phone: r.phone('Rider’s phone'),
      link: r.str('Tracking link', { required: false, max: 500, pattern: /^https:\/\/\S+$/i, patternMsg: 'The tracking link should start with https://' }),
    }, await req.json());
    if (get("SELECT 1 FROM deliveries WHERE order_id = ? AND status IN ('booking','active')", o.id)) throw conflict('Cancel the automatic booking first.');
    setRider(o, d, req.user.id);
    return { ok: true };
  });

  app.post('/api/admin/orders/:id/vehicle', admin, async (req) => {
    const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o) throw notFound();
    const d = validate({ vehicle: r.oneOf('Vehicle', ['scooter', 'car']) }, await req.json());
    if (o.fulfilment !== 'delivery' || !['confirmed', 'preparing', 'ready'].includes(o.status)) throw badRequest('This order can’t be changed any more.');
    if (o.rider_name || get("SELECT 1 FROM deliveries WHERE order_id = ? AND status IN ('booking','active')", o.id)) throw conflict('A rider is already booked. Cancel or replace the rider instead.');
    run('UPDATE orders SET vehicle = ?, rider_manual = ? WHERE id = ?', d.vehicle, d.vehicle === 'car', o.id);
    audit(req.user.id, `order.vehicle_${d.vehicle}`, 'order', o.id);
    return { ok: true };
  });

  // Book through the delivery service now, or call it off and take over by hand.
  app.post('/api/admin/orders/:id/courier', admin, async (req) => {
    const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o) throw notFound();
    const d = validate({ action: r.oneOf('Action', ['book', 'cancel']) }, await req.json());
    if (!courierConfigured()) throw badRequest('The delivery service is not set up yet.');
    if (d.action === 'cancel') {
      try { await cancelRider(o.id); } catch (e) { throw e.status ? e : badRequest(`Borzo didn’t cancel it. ${e.message}`); }
      run('UPDATE orders SET rider_manual = 1 WHERE id = ?', o.id);
    } else {
      if (o.fulfilment !== 'delivery' || !['confirmed', 'preparing', 'ready'].includes(o.status)) throw badRequest('This order doesn’t need a rider.');
      if (o.vehicle === 'car') throw badRequest('This order needs a car, and Borzo is set up for motorbikes only. Add a driver yourself, or change the vehicle to scooter.');
      run('UPDATE orders SET rider_manual = 0, rider_name = NULL, rider_phone = NULL, rider_link = NULL WHERE id = ?', o.id);
      await bookRider({ ...o, rider_name: null });
      const { rider_error: err } = get('SELECT rider_error FROM orders WHERE id = ?', o.id);
      if (err) throw badRequest(err);
    }
    audit(req.user.id, `order.courier_${d.action}`, 'order', o.id);
    return { ok: true };
  });

  // ---- Money: refunds to customers and payments to bakeries ----
  app.get('/api/admin/payments', admin, () => ({
    enabled: paymentsConfigured(),
    refunds: all(`SELECT p.id, p.order_id, p.amount, p.payment_id, u.name AS customer_name, o.cancelled_by, o.cancel_reason FROM payments p
                    JOIN orders o ON o.id = p.order_id JOIN users u ON u.id = o.customer_id WHERE p.status = 'refund_due' ORDER BY p.id`),
    payouts: all(`SELECT o.*, b.name AS bakery_name, b.phone, b.upi_id,
                         EXISTS (SELECT 1 FROM reports rp WHERE rp.order_id = o.id AND rp.status IN ('open','investigating')) AS has_report
                    FROM orders o JOIN bakeries b ON b.id = o.bakery_id WHERE ${PAYOUT_DUE} ORDER BY o.completed_at`)
      .map((o) => ({ order_id: o.id, bakery_name: o.bakery_name, phone: o.phone, upi_id: o.upi_id, amount: bakeryShare(o), completed_at: o.completed_at, has_report: !!o.has_report })),
    paid: all(`SELECT o.id AS order_id, b.name AS bakery_name, o.payout_amount AS amount, o.payout_ref AS reference, o.payout_at FROM orders o
                 JOIN bakeries b ON b.id = o.bakery_id WHERE o.payout_at IS NOT NULL ORDER BY o.payout_at DESC LIMIT 50`),
  }));

  app.post('/api/admin/payments/:id/refund', admin, async (req) => {
    await refundPayment(Number(req.params.id), req.user.id);
    return { ok: true };
  });

  app.post('/api/admin/orders/:id/payout', admin, async (req) => {
    const d = validate({ reference: r.str('Reference', { required: false, max: 60 }) }, await req.json());
    recordPayout(Number(req.params.id), d.reference, req.user.id);
    return { ok: true };
  });

  // ---- Reports, cancellations & disputes ----
  app.get('/api/admin/reports', admin, (req) => {
    const where = ['1=1']; const p = [];
    if (req.query.status === 'active') where.push("rp.status IN ('open','investigating')");
    else if (req.query.status) { where.push('rp.status = ?'); p.push(req.query.status); }
    if (req.query.type) { where.push('rp.type = ?'); p.push(req.query.type); }
    return all(
      `SELECT rp.*, u.name AS reporter_name, u.email AS reporter_email FROM reports rp JOIN users u ON u.id = rp.reporter_id
        WHERE ${where.join(' AND ')} ORDER BY CASE rp.status WHEN 'open' THEN 0 WHEN 'investigating' THEN 1 ELSE 2 END, rp.created_at DESC LIMIT 200`, ...p);
  });

  app.post('/api/admin/reports/:id', admin, async (req) => {
    const d = validate({ status: r.oneOf('Status', ['open', 'investigating', 'resolved', 'dismissed']), resolution: r.str('Resolution note', { required: false, max: 1000, multiline: true }) }, await req.json());
    const rp = get('SELECT * FROM reports WHERE id = ?', req.params.id);
    if (!rp) throw notFound();
    if (['resolved', 'dismissed'].includes(d.status) && !d.resolution) throw badRequest('Add a short resolution note.', { resolution: 'A note is required.' });
    run('UPDATE reports SET status = ?, resolution = ?, resolved_by = ?, updated_at = ? WHERE id = ?', d.status, d.resolution, req.user.id, now(), rp.id);
    if (rp.type !== 'cancellation') notify(rp.reporter_id, 'report_update', `Update on your report: ${rp.subject}`, d.resolution || `Status: ${d.status}`, '#/dashboard');
    audit(req.user.id, 'report.update', 'report', rp.id, { status: d.status });
    return { ok: true };
  });

  app.get('/api/admin/orders/:id', admin, (req) => {
    const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o) throw notFound();
    return { order: orderSummary(o), events: orderEvents(o.id) };
  });

  // ---- Reviews moderation ----
  app.get('/api/admin/reviews', admin, () =>
    all(`SELECT rv.id, rv.rating, rv.title, rv.body, rv.reply, rv.hidden, rv.is_demo, rv.created_at, b.name AS bakery_name, u.name AS customer_name
           FROM reviews rv JOIN bakeries b ON b.id = rv.bakery_id JOIN users u ON u.id = rv.customer_id ORDER BY rv.created_at DESC LIMIT 200`));
  app.post('/api/admin/reviews/:id/hide', admin, async (req) => {
    const d = validate({ hidden: r.bool() }, await req.json());
    run('UPDATE reviews SET hidden = ? WHERE id = ?', d.hidden, req.params.id);
    audit(req.user.id, d.hidden ? 'review.hide' : 'review.show', 'review', Number(req.params.id));
    return { ok: true };
  });

  // ---- Platform settings: commission, subscriptions, promoted listings ----
  app.get('/api/admin/settings', admin, () => {
    const out = {};
    for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = setting(k);
    return {
      settings: out,
      plans: all('SELECT * FROM subscription_plans ORDER BY price_monthly'),
      note: 'Commission is only charged on completed orders when "Free pilot" is OFF and "Commission" is ON.',
    };
  });
  app.put('/api/admin/settings', admin, async (req) => {
    const body = await req.json();
    const picked = Object.fromEntries(Object.keys(SETTING_RULES).filter((k) => k in body).map((k) => [k, body[k]]));
    const d = validate(Object.fromEntries(Object.keys(picked).map((k) => [k, SETTING_RULES[k]])), picked);
    tx(() => { for (const [k, v] of Object.entries(d)) run('UPDATE settings SET value = ? WHERE key = ?', String(v), k); });
    audit(req.user.id, 'settings.update', 'settings', null, d);
    return { ok: true };
  });
  app.post('/api/admin/plans', admin, async (req) => {
    const d = validate({ name: r.str('Plan name', { max: 50 }), price_monthly: r.int('Monthly price', { min: 0, max: 100000 }), perks: r.str('Perks', { required: false, max: 400 }), active: r.bool() }, await req.json());
    return { id: run('INSERT INTO subscription_plans(name, price_monthly, perks, active) VALUES (?,?,?,?)', d.name, d.price_monthly, d.perks, d.active).id };
  });
  app.put('/api/admin/plans/:id', admin, async (req) => {
    const d = validate({ name: r.str('Plan name', { max: 50 }), price_monthly: r.int('Monthly price', { min: 0, max: 100000 }), perks: r.str('Perks', { required: false, max: 400 }), active: r.bool() }, await req.json());
    run('UPDATE subscription_plans SET name = ?, price_monthly = ?, perks = ?, active = ? WHERE id = ?', d.name, d.price_monthly, d.perks, d.active, req.params.id);
    return { ok: true };
  });

  // ---- Cities & areas (how the marketplace expands) ----
  app.get('/api/admin/cities', admin, () =>
    all('SELECT * FROM cities ORDER BY name').map((c) => ({ ...c, areas: all('SELECT * FROM areas WHERE city_id = ? ORDER BY name', c.id) })));
  app.post('/api/admin/cities', admin, async (req) => {
    const d = validate({ name: r.str('City', { max: 60 }), state: r.str('State', { required: false, max: 60 }) }, await req.json());
    try { return { id: run('INSERT INTO cities(name, state) VALUES (?,?)', d.name, d.state).id }; } catch { throw badRequest('That city already exists.'); }
  });
  app.put('/api/admin/cities/:id', admin, async (req) => {
    const d = validate({ active: r.bool() }, await req.json());
    run('UPDATE cities SET active = ? WHERE id = ?', d.active, req.params.id);
    return { ok: true };
  });
  app.post('/api/admin/cities/:id/areas', admin, async (req) => {
    const d = validate({ names: r.list('Areas', r.str('Area', { max: 60 }), { min: 1, max: 100 }) }, await req.json());
    if (!get('SELECT 1 FROM cities WHERE id = ?', req.params.id)) throw notFound();
    let n = 0;
    for (const name of d.names) n += run('INSERT OR IGNORE INTO areas(city_id, name) VALUES (?,?)', req.params.id, name).changes;
    return { added: n };
  });
  app.put('/api/admin/areas/:id', admin, async (req) => {
    const d = validate({ active: r.bool() }, await req.json());
    run('UPDATE areas SET active = ? WHERE id = ?', d.active, req.params.id);
    return { ok: true };
  });

  app.get('/api/admin/audit', admin, () =>
    all('SELECT a.*, u.name AS actor FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT 100'));

  app.post('/api/admin/demo/clear', admin, async () => {
    if (process.env.DEMO_MODE !== 'true') throw badRequest('Demo mode is not enabled.');
    return (await import('../demo.js')).clearDemoData();
  });
}
