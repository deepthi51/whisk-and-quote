import { all, get, run, now, tx, audit, settingNum } from '../db.js';
import { rules as r, validate } from '../lib/validate.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/app.js';
import { requireBakery, requireApprovedBakery } from '../auth.js';
import { bakeryProfileSchema, checkBakeryProfile, quoteSchema } from '../schemas.js';
import { saveUpload, deleteFile } from '../files.js';
import { j, notify, addHours } from '../util.js';
import { requestForBakery, quoteView, areaNames } from '../views.js';
import { isBakedItem } from '../constants.js';
import { distributeOpen, missedRequests, servesArea } from '../matching.js';
import { keyFor } from '../otp.js';

function recipientFor(req) {
  const rec = get('SELECT * FROM request_recipients WHERE request_id = ? AND bakery_id = ?', req.params.id, req.bakery.id);
  if (!rec) throw notFound('That request was not sent to your bakery.');
  const request = get('SELECT * FROM cake_requests WHERE id = ?', req.params.id);
  return { rec, request };
}

function bucketOf(rec, request, quote) {
  if (rec.status === 'declined') return 'declined';
  if (quote?.status === 'accepted') return 'booked';
  if (request.status !== 'open') return 'closed';
  if (quote && quote.status === 'submitted') return 'quoted';
  if (request.quotes_close_at < now()) return 'closed';
  return 'new';
}

function privateProfile(b) {
  return {
    id: b.id, name: b.name, owner_name: b.owner_name, phone: b.phone, email: b.email, type: b.type, city_id: b.city_id,
    address: b.address, serves_all_city: !!b.serves_all_city, area_ids: areaNames(b.id).map((a) => a.id),
    description: b.description, categories: j(b.categories), flavors: j(b.flavors),
    offers_egg: !!b.offers_egg, offers_eggless: !!b.offers_eggless, min_weight_kg: b.min_weight_kg,
    min_order_amount: b.min_order_amount, price_from_per_kg: b.price_from_per_kg, pricing_notes: b.pricing_notes,
    lead_time_hours: b.lead_time_hours, max_orders_per_day: b.max_orders_per_day,
    offers_delivery: !!b.offers_delivery, offers_pickup: !!b.offers_pickup, delivery_notes: b.delivery_notes,
    hours: j(b.hours, {}), license_no: b.license_no, upi_id: b.upi_id, accepting_requests: !!b.accepting_requests,
    status: b.status, status_reason: b.status_reason, is_demo: !!b.is_demo,
    blackouts: all('SELECT day FROM bakery_blackouts WHERE bakery_id = ? ORDER BY day', b.id).map((x) => x.day),
    images: all('SELECT id, file_id, caption FROM bakery_images WHERE bakery_id = ? ORDER BY id DESC', b.id),
    documents: all('SELECT id, file_id, label FROM bakery_documents WHERE bakery_id = ? ORDER BY id DESC', b.id),
  };
}

function saveAreas(bakeryId, cityId, areaIds, all_) {
  run('DELETE FROM bakery_areas WHERE bakery_id = ?', bakeryId);
  if (all_) return;
  for (const aid of new Set(areaIds)) {
    if (get('SELECT 1 FROM areas WHERE id = ? AND city_id = ?', aid, cityId)) run('INSERT INTO bakery_areas(bakery_id, area_id) VALUES (?,?)', bakeryId, aid);
  }
}

export default function (app) {
  app.get('/api/bakery/me', requireBakery, (req) => privateProfile(req.bakery));

  app.put('/api/bakery/me', requireBakery, async (req) => {
    const d = validate(bakeryProfileSchema, await req.json());
    const problem = checkBakeryProfile(d);
    if (problem) throw badRequest(problem.message, problem.fields);
    if (!get('SELECT 1 FROM cities WHERE id = ? AND active = 1', d.city_id)) throw badRequest('Please choose a valid city.');
    tx(() => {
      run(`UPDATE bakeries SET name=?, owner_name=?, phone=?, type=?, city_id=?, address=?, serves_all_city=?, description=?,
             categories=?, flavors=?, offers_egg=?, offers_eggless=?, min_weight_kg=?, min_order_amount=?, price_from_per_kg=?,
             pricing_notes=?, lead_time_hours=?, max_orders_per_day=?, offers_delivery=?, offers_pickup=?, delivery_notes=?,
             hours=?, license_no=?, upi_id=? WHERE id = ?`,
        d.name, d.owner_name, d.phone, d.type, d.city_id, d.address, d.serves_all_city, d.description,
        JSON.stringify(d.categories), JSON.stringify(d.flavors), d.offers_egg, d.offers_eggless,
        d.min_weight_kg ?? 0.5, d.min_order_amount ?? 0, d.price_from_per_kg, d.pricing_notes,
        d.lead_time_hours ?? 24, d.max_orders_per_day ?? 5, d.offers_delivery, d.offers_pickup, d.delivery_notes,
        JSON.stringify(d.hours), d.license_no, d.upi_id, req.bakery.id);
      saveAreas(req.bakery.id, d.city_id, d.area_ids, d.serves_all_city);
      const same = keyFor('phone', d.phone) === keyFor('phone', req.user.phone || ''); // a new number has not been verified yet
      run('UPDATE users SET name = ?, phone = ?, phone_verified = CASE WHEN ? THEN phone_verified ELSE 0 END WHERE id = ?', d.owner_name, d.phone, same ? 1 : 0, req.user.id);
    });
    distributeOpen(); // open requests may fit now
    return privateProfile(get('SELECT * FROM bakeries WHERE id = ?', req.bakery.id));
  });

  app.put('/api/bakery/availability', requireBakery, async (req) => {
    const d = validate({
      accepting_requests: r.bool(),
      blackouts: r.list('Unavailable dates', r.date('Date'), { max: 200 }),
    }, await req.json());
    tx(() => {
      run('UPDATE bakeries SET accepting_requests = ? WHERE id = ?', d.accepting_requests, req.bakery.id);
      run('DELETE FROM bakery_blackouts WHERE bakery_id = ?', req.bakery.id);
      for (const day of new Set(d.blackouts)) run('INSERT INTO bakery_blackouts(bakery_id, day) VALUES (?,?)', req.bakery.id, day);
    });
    distributeOpen();
    return { ok: true };
  });

  // ---- Portfolio (public gallery) and verification documents (private) ----
  app.post('/api/bakery/portfolio', requireBakery, async (req) => {
    const { fields, files } = await req.multipart({ maxFiles: 6 });
    const imgs = files.filter((f) => f.field === 'images');
    if (!imgs.length) throw badRequest('Please choose at least one photo.');
    const have = get('SELECT COUNT(*) AS n FROM bakery_images WHERE bakery_id = ?', req.bakery.id).n;
    if (have + imgs.length > 40) throw badRequest('Your gallery can hold up to 40 photos. Remove some first.');
    const ids = [];
    try {
      for (const f of imgs) {
        const fid = saveUpload(f, { kind: 'portfolio', ownerId: req.user.id, isPublic: true });
        ids.push(fid);
        run('INSERT INTO bakery_images(bakery_id, file_id, caption, created_at) VALUES (?,?,?,?)',
          req.bakery.id, fid, (fields.caption || '').slice(0, 120) || null, now());
      }
    } catch (e) { ids.forEach(deleteFile); throw e; }
    return { added: ids.length };
  });

  app.delete('/api/bakery/portfolio/:id', requireBakery, (req) => {
    const img = get('SELECT * FROM bakery_images WHERE id = ? AND bakery_id = ?', req.params.id, req.bakery.id);
    if (!img) throw notFound();
    run('DELETE FROM bakery_images WHERE id = ?', img.id);
    deleteFile(img.file_id);
    return { ok: true };
  });

  app.post('/api/bakery/documents', requireBakery, async (req) => {
    const { fields, files } = await req.multipart({ maxFiles: 3 });
    if (!files.length) throw badRequest('Please choose a file.');
    if (get('SELECT COUNT(*) AS n FROM bakery_documents WHERE bakery_id = ?', req.bakery.id).n + files.length > 8) throw badRequest('You can upload up to 8 documents.');
    for (const f of files) {
      const fid = saveUpload(f, { kind: 'license', ownerId: req.user.id, isPublic: false, allowPdf: true });
      run('INSERT INTO bakery_documents(bakery_id, file_id, label, created_at) VALUES (?,?,?,?)',
        req.bakery.id, fid, (fields.label || 'Licence / registration').slice(0, 80), now());
    }
    return { added: files.length };
  });

  app.delete('/api/bakery/documents/:id', requireBakery, (req) => {
    const doc = get('SELECT * FROM bakery_documents WHERE id = ? AND bakery_id = ?', req.params.id, req.bakery.id);
    if (!doc) throw notFound();
    run('DELETE FROM bakery_documents WHERE id = ?', doc.id);
    deleteFile(doc.file_id);
    return { ok: true };
  });

  // ---- Incoming requests ----
  app.get('/api/bakery/missed', requireBakery, (req) => missedRequests(req.bakery));

  app.get('/api/bakery/requests', requireBakery, (req) => {
    const rows = all(
      `SELECT rr.status AS recipient_status, rr.created_at AS received_at, r.* FROM request_recipients rr
         JOIN cake_requests r ON r.id = rr.request_id WHERE rr.bakery_id = ? ORDER BY rr.created_at DESC LIMIT 200`, req.bakery.id);
    return rows.map((row) => {
      const quote = get('SELECT * FROM quotations WHERE request_id = ? AND bakery_id = ?', row.id, req.bakery.id);
      const rec = { status: row.recipient_status };
      return {
        ...requestForBakery(row), images: requestForBakery(row).images.slice(0, 1), received_at: row.received_at,
        outside_areas: !servesArea(req.bakery, row.area_id),
        recipient_status: row.recipient_status, bucket: bucketOf(rec, row, quote),
        my_quote: quote ? { id: quote.id, status: quote.status, cake_price: quote.cake_price, valid_until: quote.valid_until } : null,
      };
    });
  });

  app.get('/api/bakery/requests/:id', requireBakery, (req) => {
    const { rec, request } = recipientFor(req);
    if (rec.status === 'pending') run("UPDATE request_recipients SET status = 'viewed', viewed_at = ? WHERE id = ?", now(), rec.id);
    const quote = get('SELECT * FROM quotations WHERE request_id = ? AND bakery_id = ?', request.id, req.bakery.id);
    const order = get("SELECT id, status FROM orders WHERE request_id = ? AND bakery_id = ? AND status NOT IN ('pending_booking') ORDER BY id DESC LIMIT 1", request.id, req.bakery.id);
    const messages = all('SELECT id, sender_role, body, created_at FROM request_messages WHERE request_id = ? AND bakery_id = ? ORDER BY id', request.id, req.bakery.id);
    return {
      request: requestForBakery(request),
      recipient_status: rec.status === 'pending' ? 'viewed' : rec.status,
      decline_reason: rec.decline_reason,
      bucket: bucketOf(rec, request, quote),
      my_quote: quote ? quoteView(quote) : null,
      order: order || null, messages,
      defaults: { flavors: j(req.bakery.flavors), offers_delivery: !!req.bakery.offers_delivery, offers_pickup: !!req.bakery.offers_pickup, lead_time_hours: req.bakery.lead_time_hours, min_weight_kg: req.bakery.min_weight_kg },
    };
  });

  app.post('/api/bakery/requests/:id/decline', requireApprovedBakery, async (req) => {
    const { rec } = recipientFor(req);
    const d = validate({ reason: r.str('Reason', { required: false, max: 200 }) }, await req.json());
    const q = get("SELECT status FROM quotations WHERE request_id = ? AND bakery_id = ?", req.params.id, req.bakery.id);
    if (q && ['submitted', 'accepted'].includes(q.status)) throw conflict('Withdraw your quotation before declining this request.');
    run("UPDATE request_recipients SET status = 'declined', decline_reason = ? WHERE id = ?", d.reason, rec.id);
    return { ok: true };
  });

  app.post('/api/bakery/requests/:id/question', requireApprovedBakery, async (req) => {
    const { rec, request } = recipientFor(req);
    if (request.status !== 'open') throw conflict('This request is no longer open.');
    const d = validate({ body: r.str('Question', { max: 800, multiline: true }) }, await req.json());
    run('INSERT INTO request_messages(request_id, bakery_id, sender_role, body, created_at) VALUES (?,?,?,?,?)', request.id, req.bakery.id, 'bakery', d.body, now());
    notify(request.customer_id, 'question', `${req.bakery.name} has a question`, d.body.slice(0, 140), `#/requests/${request.id}`);
    return { ok: true };
  });

  app.post('/api/bakery/requests/:id/quote', requireApprovedBakery, async (req) => {
    const { rec, request } = recipientFor(req);
    if (request.status !== 'open') throw conflict('This request is no longer open for quotations.');
    if (request.quotes_close_at < now()) throw conflict('The quotation window for this request has closed.');
    const d = validate(quoteSchema, await req.json());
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
    else if (d.confirmed_weight_kg < req.bakery.min_weight_kg) f.confirmed_weight_kg = `Your minimum cake size is ${req.bakery.min_weight_kg} kg.`;
    const cakePrice = d.breakdown.reduce((s, x) => s + x.amount, 0);
    if (cakePrice <= 0) f.breakdown = 'The total cake price must be more than zero.';
    const first = Object.keys(f)[0];
    if (first) throw badRequest(f[first], f);

    const delivery = settingNum('delivery_fee') || 0;
    // The customer can accept only while the baker still has the full preparation time left.
    const validUntil = new Date(Math.min(Date.now() + d.validity_hours * 3600_000, new Date(request.delivery_ts).getTime() - d.prep_hours * 3600_000)).toISOString();
    const existing = get('SELECT * FROM quotations WHERE request_id = ? AND bakery_id = ?', request.id, req.bakery.id);
    if (existing?.status === 'accepted') throw conflict('The customer has already accepted your quotation.');
    const isDemo = req.bakery.is_demo ? 1 : 0;
    let id;
    tx(() => {
      if (existing) {
        run(`UPDATE quotations SET status='submitted', feasibility=?, design_note=?, breakdown=?, cake_price=?, delivery_charge=?, total=?,
               confirmed_flavor=?, confirmed_weight_kg=?, confirmed_servings=?, prep_hours=?, offers_delivery=?, offers_pickup=?,
               notes=?, valid_until=?, updated_at=? WHERE id = ?`,
          d.feasibility, d.design_note, JSON.stringify(d.breakdown), cakePrice, delivery, cakePrice + delivery,
          d.confirmed_flavor, d.confirmed_weight_kg, d.confirmed_servings, d.prep_hours, d.offers_delivery, d.offers_pickup,
          d.notes, validUntil, now(), existing.id);
        id = existing.id;
      } else {
        id = run(`INSERT INTO quotations(request_id, bakery_id, status, feasibility, design_note, breakdown, cake_price, delivery_charge, total,
                    confirmed_flavor, confirmed_weight_kg, confirmed_servings, prep_hours, offers_delivery, offers_pickup, notes, valid_until,
                    is_demo, created_at, updated_at) VALUES (?,?, 'submitted', ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          request.id, req.bakery.id, d.feasibility, d.design_note, JSON.stringify(d.breakdown), cakePrice, delivery, cakePrice + delivery,
          d.confirmed_flavor, d.confirmed_weight_kg, d.confirmed_servings, d.prep_hours, d.offers_delivery, d.offers_pickup,
          d.notes, validUntil, isDemo, now(), now()).id;
      }
      run("UPDATE request_recipients SET status = 'quoted' WHERE id = ?", rec.id);
    });
    notify(request.customer_id, 'new_quote', existing ? `${req.bakery.name} updated their quotation` : `New quotation from ${req.bakery.name}`,
      `Total ₹${(cakePrice + delivery).toLocaleString('en-IN')}`, `#/requests/${request.id}`);
    return { id };
  });

  app.post('/api/bakery/quotations/:id/withdraw', requireApprovedBakery, (req) => {
    const q = get('SELECT * FROM quotations WHERE id = ? AND bakery_id = ?', req.params.id, req.bakery.id);
    if (!q) throw notFound();
    if (q.status !== 'submitted') throw conflict('Only open quotations can be withdrawn.');
    run("UPDATE quotations SET status = 'withdrawn', updated_at = ? WHERE id = ?", now(), q.id);
    run("UPDATE request_recipients SET status = 'viewed' WHERE request_id = ? AND bakery_id = ?", q.request_id, req.bakery.id);
    const c = get('SELECT customer_id FROM cake_requests WHERE id = ?', q.request_id);
    notify(c.customer_id, 'quote_withdrawn', `${req.bakery.name} withdrew their quotation`, null, `#/requests/${q.request_id}`);
    return { ok: true };
  });

  // ---- Dashboard numbers: all real, computed from this bakery's own history ----
  app.get('/api/bakery/stats', requireBakery, (req) => {
    const id = req.bakery.id;
    const funnel = get(
      `SELECT COUNT(*) AS received, SUM(status = 'quoted') AS quoted, SUM(status = 'declined') AS declined FROM request_recipients WHERE bakery_id = ?`, id);
    const won = get("SELECT COUNT(DISTINCT request_id) AS n FROM orders WHERE bakery_id = ? AND confirmed_at IS NOT NULL", id).n;
    const money = get(
      `SELECT COALESCE(SUM(CASE WHEN status = 'completed' THEN cake_price END), 0) AS earned,
              COALESCE(SUM(CASE WHEN status = 'completed' THEN commission_amount END), 0) AS commission,
              COALESCE(SUM(CASE WHEN status IN ('confirmed','preparing','ready','out_for_delivery','delivered') THEN cake_price END), 0) AS upcoming,
              SUM(status = 'completed') AS completed, SUM(status IN ('confirmed','preparing','ready','out_for_delivery')) AS active
         FROM orders WHERE bakery_id = ?`, id);
    const monthly = all(
      `SELECT substr(completed_at, 1, 7) AS month, COUNT(*) AS orders, SUM(cake_price) AS total FROM orders
        WHERE bakery_id = ? AND status = 'completed' GROUP BY month ORDER BY month DESC LIMIT 6`, id);
    return { funnel: { received: funnel.received || 0, quoted: funnel.quoted || 0, declined: funnel.declined || 0, won },
      earnings: { earned: money.earned, commission: money.commission, net: money.earned - money.commission, upcoming: money.upcoming, completed: money.completed || 0, active: money.active || 0 },
      monthly };
  });
}
