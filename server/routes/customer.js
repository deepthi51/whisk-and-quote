import { all, get, run, now, tx, settingNum } from '../db.js';
import { rules as r, validate } from '../lib/validate.js';
import { badRequest, forbidden, notFound, HttpError } from '../lib/app.js';
import { requireRole } from '../auth.js';
import { requestSchema } from '../schemas.js';
import { sniff, saveUpload, deleteFile } from '../files.js';
import { distribute } from '../matching.js';
import { deliveryTs, hoursFromNow, notify, notifyAdmins, bakeryStats, effectiveWeight, j } from '../util.js';
import { bakeryPublic, requestImages, quoteView, orderSummary } from '../views.js';
import { releaseHold, cancelConfirmed } from '../orders.js';
import { isBakedItem } from '../constants.js';

function ownRequest(req) {
  const row = get('SELECT * FROM cake_requests WHERE id = ?', req.params.id);
  if (!row || row.customer_id !== req.user.id) throw notFound('Request not found.');
  return row;
}

function requestOwnerView(row) {
  const area = get('SELECT name FROM areas WHERE id = ?', row.area_id)?.name;
  const city = get('SELECT name FROM cities WHERE id = ?', row.city_id)?.name;
  return {
    id: row.id, status: row.status, cake_type: row.cake_type, flavor: row.flavor, servings: row.servings, weight_kg: row.weight_kg,
    shape: row.shape, design_notes: row.design_notes, egg_pref: row.egg_pref, fulfilment: row.fulfilment,
    delivery_date: row.delivery_date, delivery_time: row.delivery_time, delivery_address: row.delivery_address,
    budget: row.budget, notes: row.notes, area, city, area_id: row.area_id, city_id: row.city_id,
    images: requestImages(row.id), quotes_close_at: row.quotes_close_at, created_at: row.created_at, is_demo: !!row.is_demo,
  };
}

export default function (app) {
  app.post('/api/requests', requireRole('customer'), async (req) => {
    const recent = get("SELECT COUNT(*) AS n FROM cake_requests WHERE customer_id = ? AND created_at > ?", req.user.id, hoursFromNow(-24)).n;
    if (recent >= 10) throw new HttpError(429, 'You have posted several requests today. Please wait before posting another.');

    const { fields, files } = await req.multipart({ maxFiles: 5 });
    let raw;
    try { raw = JSON.parse(fields.data || '{}'); } catch { throw badRequest('Malformed request.'); }
    if (!raw?.delivery_date) throw badRequest('Please choose the date you need it.', { delivery_date: 'Please choose the date you need it.' });
    const d = validate(requestSchema, raw);

    const fieldErr = {};
    if (d.servings == null && d.weight_kg == null) fieldErr[isBakedItem(d.cake_type) ? 'pieces' : 'weight_kg'] = isBakedItem(d.cake_type) ? 'Enter how many pieces you need.' : 'Enter the cake weight or the number of servings.';
    let area = d.area_id ? get('SELECT * FROM areas WHERE id = ? AND city_id = ? AND active = 1', d.area_id, d.city_id) : null;
    let newArea = null;
    if (!area && !d.area_id && d.area_name && get('SELECT 1 FROM cities WHERE id = ? AND active = 1', d.city_id)) {
      // The customer typed an area that is not in our list. Reuse a same-named area if we have one; otherwise
      // record it switched off (so it doesn't appear in lists until an admin checks it). Requests from areas
      // that are not on the list go to bakeries across the whole city (see matching.js).
      const name = d.area_name.replace(/\s+/g, ' ').trim();
      area = get('SELECT * FROM areas WHERE city_id = ? AND lower(name) = lower(?)', d.city_id, name);
      if (!area && name.length >= 2) { newArea = name; area = { id: null, name }; }
    }
    if (!area) fieldErr.area_id = 'Please choose your area, or type it if it isn’t listed.';
    // The address is optional here: customers give it when they book a bakery (checkout asks for it).
    if (!d.flavor) d.flavor = 'Any flavour';
    const ts = deliveryTs(d.delivery_date, d.delivery_time);
    const minLead = settingNum('min_lead_hours');
    const hoursAhead = (new Date(ts).getTime() - Date.now()) / 3600_000;
    if (hoursAhead < minLead) fieldErr.delivery_date = `Please choose a date and time at least ${minLead} hours from now.`;
    if (hoursAhead > 24 * 180) fieldErr.delivery_date = 'Please choose a date within the next 6 months.';
    const imgs = files.filter((f) => f.field === 'images');
    if (!imgs.length) fieldErr.images = 'Please add at least one reference photo of the cake you want.';
    for (const f of imgs) {
      const t = sniff(f.buffer);
      if (!t || !t.image) { fieldErr.images = `"${f.filename}" is not a supported image. Use JPG, PNG or WebP.`; break; }
    }
    const first = Object.keys(fieldErr)[0];
    if (first) throw badRequest(fieldErr[first], fieldErr);

    const windowH = settingNum('quote_window_hours') || 48;
    // Quotes close a day before the order is due, so there is time to choose and bake.
    // For short-notice requests, bakers get half of the time that is left.
    const due = new Date(ts).getTime();
    const lastCall = Math.max(due - 24 * 3600_000, Date.now() + (due - Date.now()) / 2);
    const close = Math.min(Date.now() + windowH * 3600_000, lastCall);

    const saved = [];
    try {
      for (const f of imgs) saved.push(saveUpload(f, { kind: 'reference', ownerId: req.user.id }));
    } catch (e) { saved.forEach(deleteFile); throw e; }

    const id = tx(() => {
      const areaId = newArea ? run('INSERT INTO areas(city_id, name, active) VALUES (?,?,0)', d.city_id, newArea).id : area.id;
      const row = run(
        `INSERT INTO cake_requests(customer_id, city_id, area_id, cake_type, flavor, servings, weight_kg, shape, design_notes,
           egg_pref, fulfilment, delivery_date, delivery_time, delivery_ts, delivery_address, budget, notes, status,
           quotes_close_at, is_demo, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'open',?,?,?)`,
        req.user.id, d.city_id, areaId, d.cake_type, d.flavor, d.servings, d.weight_kg, d.shape, d.design_notes,
        d.egg_pref, d.fulfilment, d.delivery_date, d.delivery_time, ts, d.fulfilment === 'pickup' ? null : d.delivery_address,
        d.budget, d.notes, new Date(close).toISOString(), process.env.DEMO_MODE === 'true' && req.user.email.endsWith('@demo.invalid') ? 1 : 0, now());
      saved.forEach((fid, i) => run('INSERT INTO request_images(request_id, file_id, position) VALUES (?,?,?)', row.id, fid, i));
      return row.id;
    });
    if (newArea) notifyAdmins('area_new', 'A customer typed a new area', `"${newArea}" isn’t on the area list. The request went to bakeries across the city. Turn the area on in Cities if it’s real.`, '#/admin/cities');

    const matched = distribute(id);
    if (process.env.DEMO_MODE === 'true') (await import('../demo.js')).scheduleDemoQuotes(id);
    return { id, matched };
  });

  app.get('/api/requests', requireRole('customer'), (req) => {
    const rows = all('SELECT * FROM cake_requests WHERE customer_id = ? ORDER BY created_at DESC', req.user.id);
    return rows.map((row) => {
      const c = get(
        `SELECT (SELECT COUNT(*) FROM request_recipients WHERE request_id = ?) AS matched,
                (SELECT COUNT(*) FROM quotations WHERE request_id = ? AND status IN ('submitted','accepted')) AS quotes,
                (SELECT MIN(total) FROM quotations WHERE request_id = ? AND status = 'submitted') AS best_total`,
        row.id, row.id, row.id);
      const order = get("SELECT id, status FROM orders WHERE request_id = ? AND status != 'cancelled' ORDER BY id DESC LIMIT 1", row.id);
      return { ...requestOwnerView(row), images: requestImages(row.id).slice(0, 1), ...c, order: order || null };
    });
  });

  // Request detail + everything needed for the quotation comparison page.
  app.get('/api/requests/:id', requireRole('customer'), (req) => {
    const row = ownRequest(req);
    const recips = all(
      `SELECT rr.status AS recipient_status, b.* FROM request_recipients rr JOIN bakeries b ON b.id = rr.bakery_id WHERE rr.request_id = ?`, row.id);
    const stats = bakeryStats(recips.map((b) => b.id));
    const weight = effectiveWeight(row);
    const quotes = all("SELECT * FROM quotations WHERE request_id = ? AND status IN ('submitted','accepted','expired') ORDER BY total ASC", row.id)
      .map((q) => {
        const b = recips.find((x) => x.id === q.bakery_id) || get('SELECT * FROM bakeries WHERE id = ?', q.bakery_id);
        return { ...quoteView(q), bakery: bakeryPublic(b, { stats: stats[b.id] || bakeryStats([b.id])[b.id] }) };
      });
    const quotedIds = new Set(quotes.map((q) => q.bakery_id));
    const awaiting = recips.filter((b) => !quotedIds.has(b.id) && b.recipient_status !== 'declined').map((b) => ({
      bakery: bakeryPublic(b, { stats: stats[b.id] }),
      // A starting-price guide from the bakery's own profile. It is NOT a quotation and can't be accepted.
      estimate: b.price_from_per_kg && weight ? Math.round(b.price_from_per_kg * weight) : null,
    }));
    const messages = all(
      `SELECT m.id, m.bakery_id, b.name AS bakery_name, m.sender_role, m.body, m.created_at FROM request_messages m
         JOIN bakeries b ON b.id = m.bakery_id WHERE m.request_id = ? ORDER BY m.id`, row.id);
    const order = get("SELECT * FROM orders WHERE request_id = ? AND status NOT IN ('cancelled') ORDER BY id DESC LIMIT 1", row.id);
    return {
      request: requestOwnerView(row),
      counts: { matched: recips.length, declined: recips.filter((b) => b.recipient_status === 'declined').length, quoted: quotes.filter((q) => q.status !== 'expired').length },
      quotes, awaiting, messages,
      order: order ? orderSummary(order) : null,
    };
  });

  app.post('/api/requests/:id/cancel', requireRole('customer'), async (req) => {
    const row = ownRequest(req);
    if (['cancelled', 'expired', 'completed'].includes(row.status)) throw badRequest('This request is already closed.');
    const live = get("SELECT * FROM orders WHERE request_id = ? AND status NOT IN ('cancelled','completed','delivered')", row.id);
    if (live) {
      if (live.status === 'pending_booking') releaseHold(live, 'customer', 'Customer cancelled the request.');
      else cancelConfirmed(live, 'customer', 'Customer cancelled the request.');
    }
    const notifyList = all("SELECT b.user_id FROM quotations q JOIN bakeries b ON b.id = q.bakery_id WHERE q.request_id = ? AND q.status = 'submitted'", row.id);
    run("UPDATE quotations SET status = 'not_selected', updated_at = ? WHERE request_id = ? AND status = 'submitted'", now(), row.id);
    run("UPDATE cake_requests SET status = 'cancelled' WHERE id = ?", row.id);
    for (const n of notifyList) notify(n.user_id, 'request_cancelled', 'A request you quoted on was cancelled', null, null);
    return { ok: true };
  });

  // Re-check for bakeries that joined or became available after the request was posted.
  app.post('/api/requests/:id/rematch', requireRole('customer'), (req) => {
    const row = ownRequest(req);
    return { added: distribute(row.id) };
  });

  app.post('/api/requests/:id/messages', requireRole('customer'), async (req) => {
    const row = ownRequest(req);
    const d = validate({ bakery_id: r.int('Bakery', { min: 1 }), body: r.str('Message', { max: 800, multiline: true }) }, await req.json());
    const rec = get('SELECT b.user_id FROM request_recipients rr JOIN bakeries b ON b.id = rr.bakery_id WHERE rr.request_id = ? AND rr.bakery_id = ?', row.id, d.bakery_id);
    if (!rec) throw forbidden('That bakery did not receive this request.');
    if (!['open', 'booking'].includes(row.status)) throw badRequest('This request is closed.');
    run('INSERT INTO request_messages(request_id, bakery_id, sender_role, body, created_at) VALUES (?,?,?,?,?)', row.id, d.bakery_id, 'customer', d.body, now());
    notify(rec.user_id, 'message', 'A customer replied to your question', d.body.slice(0, 120), `#/bakery/requests/${row.id}`);
    return { ok: true };
  });
}
