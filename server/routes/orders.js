import { all, get, run, now, tx, setting } from '../db.js';
import { rules as r, validate } from '../lib/validate.js';
import { badRequest, conflict, forbidden, notFound, rateLimit } from '../lib/app.js';
import { requireAuth, requireRole } from '../auth.js';
import { acceptQuote, releaseHold, finalizeBooking, advanceOrder, completeOrder, cancelConfirmed, assertBakeryFree, bakeryShare } from '../orders.js';
import { bakeryPublic, orderSummary, orderEvents, quoteView, requestForBakery, requestImages } from '../views.js';
import { deliveryCharge, withPincode, PINCODE } from '../delivery.js';
import { saveUpload, deleteFile } from '../files.js';
import { notify, notifyAdmins, j } from '../util.js';
import { courierConfigured, tracking, collectWindow, courierForAdmin } from '../courier.js';
import { paymentsConfigured, startPayment, settlePayment, verifyGatewaySignature } from '../payments.js';

const pincode = r.str('Pincode', { pattern: /^[1-9]\d{5}$/, patternMsg: 'Enter the 6-digit pincode.' });

/** Loads an order and checks the signed-in user is a party to it (customer, bakery owner or admin). */
function loadOrder(req) {
  const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!o) throw notFound('Order not found.');
  const bakery = get('SELECT * FROM bakeries WHERE id = ?', o.bakery_id);
  const isCustomer = req.user.role === 'customer' && o.customer_id === req.user.id;
  const isBakery = req.user.role === 'bakery' && bakery.user_id === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isCustomer && !isBakery && !isAdmin) throw forbidden('That order is not available.');
  return { o, bakery, isCustomer, isBakery, isAdmin };
}

const MAX_PHOTOS = 4;
const FINISHED = ['ready', 'out_for_delivery', 'delivered', 'completed'];
const finishedPhotos = (orderId) => all('SELECT file_id FROM order_photos WHERE order_id = ? ORDER BY file_id', orderId).map((p) => p.file_id);

export function orderDetail(o, bakery, viewer) {
  const reqRow = get('SELECT * FROM cake_requests WHERE id = ?', o.request_id);
  const q = get('SELECT * FROM quotations WHERE id = ?', o.quotation_id);
  const confirmed = o.status !== 'pending_booking' && !(o.status === 'cancelled' && !o.confirmed_at);
  const out = {
    order: { ...orderSummary(o), cancel_reason: o.cancel_reason, cancelled_by: o.cancelled_by, delivered_at: o.delivered_at, completed_at: o.completed_at,
      commission_amount: viewer === 'customer' ? undefined : o.commission_amount },
    request: { ...requestForBakery(reqRow), id: reqRow.id },
    quote: quoteView(q),
    bakery: bakeryPublic(bakery),
    events: orderEvents(o.id),
    photos: finishedPhotos(o.id), photo_asked: !!o.photo_asked_at,
    review: get('SELECT id, rating, design_rating, punctuality_rating, title, body, reply, replied_at, hidden, created_at FROM reviews WHERE order_id = ?', o.id) || null,
    can_review: ['delivered', 'completed'].includes(o.status) && viewer === 'customer' && !get('SELECT 1 FROM reviews WHERE order_id = ?', o.id),
  };
  if (viewer === 'customer' || viewer === 'admin') {
    out.request.delivery_address = reqRow.delivery_address;
    if (confirmed) {
      // The customer sees how to reach the bakery only once the booking is confirmed.
      out.bakery.contact = { phone: bakery.phone, address: viewer === 'admin' || o.fulfilment === 'pickup' || bakery.type === 'shop' ? bakery.address : undefined };
    }
  }
  if ((viewer === 'bakery' || viewer === 'admin') && confirmed) {
    // The address is for the rider, whom our team books, so the bakery doesn't get it.
    out.customer = { name: o.contact_name, phone: o.contact_phone, address: viewer === 'admin' ? o.delivery_address : undefined, note: o.customer_note };
    out.payout = { amount: o.payout_amount ?? bakeryShare(o), paid_at: o.payout_at, reference: o.payout_ref };
  }
  if (confirmed && o.rider_name) out.rider = { name: o.rider_name, phone: o.rider_phone, link: o.rider_link };
  // So the bakery knows when to have the cake ready.
  if (viewer !== 'customer' && o.fulfilment === 'delivery' && ['confirmed', 'preparing', 'ready'].includes(o.status)) out.collect_at = new Date(collectWindow(o).from).toISOString();
  if (viewer === 'admin') out.courier = courierForAdmin(o.id);
  if (viewer === 'admin') out.vehicle = o.vehicle;
  if (viewer === 'admin') out.admin = { customer_id: o.customer_id, payment_ref: o.payment_ref };
  return out;
}

export default function (app) {
  app.get('/api/orders', requireAuth, (req) => {
    if (req.user.role === 'customer') {
      return all(
        `SELECT o.*, b.name AS bakery_name FROM orders o JOIN bakeries b ON b.id = o.bakery_id
          WHERE o.customer_id = ? ORDER BY o.created_at DESC`, req.user.id)
        .map((o) => ({ ...orderSummary(o), bakery_name: o.bakery_name,
          reviewed: !!get('SELECT 1 FROM reviews WHERE order_id = ?', o.id) }));
    }
    if (req.user.role === 'bakery') {
      const b = get('SELECT id FROM bakeries WHERE user_id = ?', req.user.id);
      return all(
        `SELECT o.*, r.cake_type, r.flavor, a.name AS area FROM orders o
           JOIN cake_requests r ON r.id = o.request_id JOIN areas a ON a.id = r.area_id
          WHERE o.bakery_id = ? AND o.status != 'pending_booking' ORDER BY o.delivery_date ASC, o.delivery_time ASC`, b.id)
        .map((o) => ({ ...orderSummary(o), cake_type: o.cake_type, flavor: o.flavor, area: o.area, contact_name: o.contact_name, bakery_amount: bakeryShare(o) }));
    }
    throw forbidden();
  });

  app.get('/api/orders/:id', requireAuth, (req) => {
    const { o, bakery, isCustomer, isBakery } = loadOrder(req);
    if (isBakery && o.status === 'pending_booking') throw forbidden('This order is not confirmed yet.');
    return orderDetail(o, bakery, isCustomer ? 'customer' : isBakery ? 'bakery' : 'admin');
  });

  // Polled by the order page while a delivery is under way.
  app.get('/api/orders/:id/tracking', requireAuth, (req) => {
    const { o, isCustomer, isBakery } = loadOrder(req);
    return tracking(o, isCustomer ? 'customer' : isBakery ? 'bakery' : 'admin');
  });

  app.post('/api/quotations/:id/accept', requireRole('customer'), (req) => {
    const orderId = acceptQuote(req.user, Number(req.params.id));
    return { order_id: orderId };
  });

  // The delivery charge for a pincode, shown before the customer confirms.
  const chargeLimit = rateLimit({ windowMs: 60_000, max: 30, key: (req) => `charge ${req.user.id}` });
  app.post('/api/orders/:id/delivery-charge', requireRole('customer'), async (req) => {
    chargeLimit(req);
    const { o, bakery } = loadOrder(req);
    if (o.status !== 'pending_booking') throw conflict('This booking has already been completed or cancelled.');
    const d = validate({ pincode, address: r.str('Delivery address', { required: false, max: 300, multiline: true }) }, await req.json());
    if (courierConfigured() && (d.address || '').length < 10) throw badRequest('Please enter your full address first.');
    return deliveryCharge(o, bakery, { ...d, contact_name: req.user.name, contact_phone: req.user.phone });
  });

  // Step 2 of booking: the customer supplies contact + delivery details and chooses how to pay.
  app.post('/api/orders/:id/confirm', requireRole('customer'), async (req) => {
    const { o, bakery } = loadOrder(req);
    if (o.status !== 'pending_booking') throw conflict('This booking has already been completed or cancelled.');
    if (o.hold_expires_at < now()) {
      releaseHold(o, 'system', 'Booking was not completed in time.');
      throw conflict('The booking window has ended. Your quotation was released, so please choose it again if it is still valid.');
    }
    const d = validate({
      fulfilment: r.oneOf('Delivery or pickup', ['delivery', 'pickup']),
      contact_name: r.str('Contact name', { min: 2, max: 80 }),
      contact_phone: r.phone('Contact phone'),
      delivery_address: r.str('Delivery address', { required: false, min: 10, max: 300, multiline: true }),
      delivery_pincode: r.str('Pincode', { required: false, pattern: /^[1-9]\d{5}$/, patternMsg: 'Enter the 6-digit pincode.' }),
      delivery_charge: r.int('Delivery charge', { min: 0, required: false }), // what the customer was shown
      customer_note: r.str('Note for the bakery', { required: false, max: 500, multiline: true }),
      payment_method: r.oneOf('Payment option', ['pay_later', 'online']),
    }, await req.json());
    const q = get('SELECT * FROM quotations WHERE id = ?', o.quotation_id);
    if (d.fulfilment === 'delivery' && !q.offers_delivery) throw badRequest('This bakery quoted for pickup only.', { fulfilment: 'Choose pickup for this bakery.' });
    if (d.fulfilment === 'pickup' && !q.offers_pickup) throw badRequest('This bakery quoted for delivery only.', { fulfilment: 'Choose delivery for this bakery.' });
    if (d.fulfilment === 'delivery' && !d.delivery_address) throw badRequest('Please enter the delivery address.', { delivery_address: 'Please enter the delivery address.' });
    if (d.fulfilment === 'delivery' && !d.delivery_pincode) throw badRequest('Please enter the delivery pincode.', { delivery_pincode: 'Please enter the delivery pincode.' });
    if (d.fulfilment === 'delivery') {
      // The rider goes to the address, so it must match the pincode the charge is for.
      const typed = PINCODE.exec(d.delivery_address)?.[0];
      if (typed && typed !== d.delivery_pincode) throw badRequest('The pincode in the address is different. Please correct one of them.', { delivery_pincode: 'This doesn’t match the pincode in your address.' });
    }
    if (d.payment_method === 'online' && !paymentsConfigured()) throw badRequest('Online payment is not available right now. Choose pay at delivery/pickup.', { payment_method: 'Online payment is not available.' });
    if (d.payment_method === 'pay_later' && paymentsConfigured()) throw badRequest('Please pay online to confirm your booking.', { payment_method: 'Please pay online.' });
    if (d.payment_method === 'online') assertBakeryFree(o, bakery); // before taking any money
    const { charge: delivery, vehicle } = d.fulfilment === 'delivery' ? await deliveryCharge(o, bakery, { ...d, address: d.delivery_address, pincode: d.delivery_pincode }) : { charge: 0, vehicle: null };
    if (d.delivery_charge != null && d.delivery_charge !== delivery) throw conflict(`The delivery charge is now ₹${delivery}. Please check the new total and confirm again.`);
    if (d.fulfilment === 'delivery') d.delivery_address = withPincode(d.delivery_address, d.delivery_pincode);
    if (get('SELECT status FROM orders WHERE id = ?', o.id).status !== 'pending_booking') throw conflict('This booking has already been completed or cancelled.');
    run(`UPDATE orders SET fulfilment = ?, contact_name = ?, contact_phone = ?, delivery_address = ?, customer_note = ?,
           delivery_charge = ?, total = ?, payment_method = ?, vehicle = ?, rider_manual = ? WHERE id = ?`,
      d.fulfilment, d.contact_name, d.contact_phone, d.fulfilment === 'delivery' ? d.delivery_address : null, d.customer_note,
      delivery, q.cake_price + delivery, d.payment_method, vehicle, vehicle === 'car', o.id); // a person arranges cars
    if (d.payment_method === 'online') return { requires_payment: true };
    finalizeBooking(o.id);
    return { confirmed: true };
  });

  app.post('/api/orders/:id/pay/create', requireRole('customer'), async (req) => {
    const { o } = loadOrder(req);
    if (!paymentsConfigured()) throw badRequest('Online payment is not configured.');
    if (o.status !== 'pending_booking' || o.payment_method !== 'online') throw conflict('This order is not waiting for payment.');
    if (o.hold_expires_at < now()) throw conflict('The booking window has ended.');
    try { return await startPayment(o); } catch (e) {
      console.error('[payments]', e.message);
      throw badRequest('We could not start the payment. Please try again in a few minutes.');
    }
  });

  app.post('/api/orders/:id/pay/verify', requireRole('customer'), async (req) => {
    const { o } = loadOrder(req);
    const d = validate({
      gateway_order_id: r.str('Payment order id', { max: 80 }), payment_id: r.str('Payment id', { max: 80 }), signature: r.str('Signature', { max: 200 }),
    }, await req.json());
    if (!paymentsConfigured() || !get('SELECT 1 FROM payments WHERE gateway_order_id = ? AND order_id = ?', d.gateway_order_id, o.id)) throw badRequest('No payment was started for this order.');
    if (!verifyGatewaySignature({ gatewayOrderId: d.gateway_order_id, paymentId: d.payment_id, signature: d.signature })) {
      throw badRequest('We could not verify that payment.');
    }
    settlePayment(d.gateway_order_id, d.payment_id);
    return { confirmed: get('SELECT status FROM orders WHERE id = ?', o.id).status !== 'cancelled' };
  });

  app.post('/api/orders/:id/cancel', requireAuth, async (req) => {
    const { o, isCustomer, isBakery } = loadOrder(req);
    if (!isCustomer && !isBakery) throw forbidden();
    const d = validate({ reason: r.str('Reason', { required: false, min: 5, max: 400, multiline: true }) }, await req.json());
    if (o.status === 'pending_booking') {
      if (!isCustomer) throw forbidden();
      releaseHold(o, 'customer', d.reason || 'Customer cancelled before confirming.');
      return { ok: true, released: true };
    }
    if (!d.reason) throw badRequest('Please tell us why you are cancelling (at least 5 characters).', { reason: 'Please give a reason.' });
    cancelConfirmed(o, isCustomer ? 'customer' : 'bakery', d.reason);
    return { ok: true };
  });

  app.post('/api/orders/:id/status', requireRole('bakery', 'admin'), async (req) => {
    const { o } = loadOrder(req);
    const d = validate({ note: r.str('Note', { required: false, max: 300 }) }, await req.json());
    return { status: advanceOrder(o, d.note, req.user.role) };
  });

  app.post('/api/orders/:id/complete', requireRole('customer'), (req) => {
    const { o } = loadOrder(req);
    completeOrder(o, 'customer');
    return { ok: true };
  });

  // ---- Photo of the finished cake: seen only by this customer, this bakery and admins ----
  app.post('/api/orders/:id/photo-request', requireRole('customer'), (req) => {
    const { o, bakery } = loadOrder(req);
    if (!['ready', 'out_for_delivery'].includes(o.status)) throw conflict('You can ask for a photo once your order is ready.');
    if (o.photo_asked_at || finishedPhotos(o.id).length) return { ok: true };
    run('UPDATE orders SET photo_asked_at = ? WHERE id = ?', now(), o.id);
    notify(bakery.user_id, 'photo_request', `Order #${o.id}: the customer would like a photo`, 'Please add a photo of the finished order.', `#/orders/${o.id}`);
    return { ok: true };
  });

  app.post('/api/orders/:id/photos', requireRole('bakery'), async (req) => {
    const { o } = loadOrder(req);
    if (o.status !== 'preparing' && !FINISHED.includes(o.status)) throw conflict('Photos can be added once you start preparing the order.');
    const { files } = await req.multipart({ maxFiles: MAX_PHOTOS });
    const imgs = files.filter((f) => f.field === 'images');
    if (!imgs.length) throw badRequest('Please choose a photo.', { images: 'Please choose a photo.' });
    if (finishedPhotos(o.id).length + imgs.length > MAX_PHOTOS) throw badRequest(`You can add up to ${MAX_PHOTOS} photos to an order.`);
    const ids = [];
    try {
      for (const f of imgs) ids.push(saveUpload(f, { kind: 'reference', ownerId: req.user.id }));
      tx(() => ids.forEach((fid) => run('INSERT INTO order_photos(order_id, file_id, created_at) VALUES (?,?,?)', o.id, fid, now())));
    } catch (e) { ids.forEach(deleteFile); throw e; }
    notify(o.customer_id, 'order_photo', 'See your finished order', 'The bakery added a photo.', `#/orders/${o.id}`);
    return { added: ids.length };
  });

  // ---- Reviews ----
  app.post('/api/orders/:id/review', requireRole('customer'), async (req) => {
    const { o } = loadOrder(req);
    if (!['delivered', 'completed'].includes(o.status)) throw badRequest('You can review an order once it has been delivered.');
    if (get('SELECT 1 FROM reviews WHERE order_id = ?', o.id)) throw conflict('You have already reviewed this order.');
    const d = validate({
      rating: r.int('Overall rating', { min: 1, max: 5 }),
      design_rating: r.int('Design match', { min: 1, max: 5, required: false }),
      punctuality_rating: r.int('Punctuality', { min: 1, max: 5, required: false }),
      title: r.str('Title', { required: false, max: 80 }),
      body: r.str('Review', { required: false, max: 1500, multiline: true }),
    }, await req.json());
    run(`INSERT INTO reviews(order_id, bakery_id, customer_id, rating, design_rating, punctuality_rating, title, body, is_demo, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
      o.id, o.bakery_id, req.user.id, d.rating, d.design_rating, d.punctuality_rating, d.title, d.body, o.is_demo, now());
    const b = get('SELECT user_id FROM bakeries WHERE id = ?', o.bakery_id);
    notify(b.user_id, 'new_review', `New ${d.rating}-star review`, d.title || 'A customer reviewed your order.', '#/reviews');
    return { ok: true };
  });

  app.post('/api/reviews/:id/reply', requireRole('bakery'), async (req) => {
    const rv = get('SELECT r.*, b.user_id FROM reviews r JOIN bakeries b ON b.id = r.bakery_id WHERE r.id = ?', req.params.id);
    if (!rv || rv.user_id !== req.user.id) throw forbidden();
    const d = validate({ reply: r.str('Reply', { max: 800, multiline: true }) }, await req.json());
    run('UPDATE reviews SET reply = ?, replied_at = ? WHERE id = ?', d.reply, now(), rv.id);
    notify(rv.customer_id, 'review_reply', 'The bakery replied to your review', null, `#/bakeries/${rv.bakery_id}/reviews`);
    return { ok: true };
  });

  app.get('/api/reviews/mine', requireAuth, (req) => {
    if (req.user.role === 'customer') {
      const pending = all(
        `SELECT o.id AS order_id, b.name AS bakery_name, o.delivery_date FROM orders o JOIN bakeries b ON b.id = o.bakery_id
          WHERE o.customer_id = ? AND o.status IN ('delivered','completed') AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.order_id = o.id)`, req.user.id);
      const written = all(
        `SELECT r.id, r.order_id, r.rating, r.design_rating, r.punctuality_rating, r.title, r.body, r.reply, r.created_at, r.hidden, b.name AS bakery_name, b.id AS bakery_id
           FROM reviews r JOIN bakeries b ON b.id = r.bakery_id WHERE r.customer_id = ? ORDER BY r.created_at DESC`, req.user.id);
      return { role: 'customer', pending, written };
    }
    if (req.user.role === 'bakery') {
      const b = get('SELECT id FROM bakeries WHERE user_id = ?', req.user.id);
      const received = all(
        `SELECT r.id, r.rating, r.design_rating, r.punctuality_rating, r.title, r.body, r.reply, r.replied_at, r.created_at, r.is_demo, u.name AS customer_name
           FROM reviews r JOIN users u ON u.id = r.customer_id WHERE r.bakery_id = ? AND r.hidden = 0 ORDER BY r.created_at DESC`, b.id)
        .map((x) => { const p = x.customer_name.split(/\s+/); const { customer_name, ...rest } = x; return { ...rest, reviewer: p[0] + (p[1] ? ` ${p[1][0]}.` : '') }; });
      return { role: 'bakery', received, bakery_id: b.id };
    }
    throw forbidden();
  });

  // ---- Issues & disputes ----
  app.post('/api/reports', requireAuth, async (req) => {
    if (req.user.role === 'admin') throw forbidden();
    const d = validate({
      order_id: r.int('Order', { min: 1, required: false }),
      type: r.oneOf('Type', ['issue', 'dispute']),
      subject: r.str('Subject', { min: 4, max: 100 }),
      description: r.str('Details', { min: 10, max: 2000, multiline: true }),
    }, await req.json());
    let requestId = null;
    if (d.order_id) {
      const o = get('SELECT o.*, b.user_id AS bakery_user FROM orders o JOIN bakeries b ON b.id = o.bakery_id WHERE o.id = ?', d.order_id);
      if (!o || (o.customer_id !== req.user.id && o.bakery_user !== req.user.id)) throw forbidden('You can only report issues on your own orders.');
      requestId = o.request_id;
    }
    const rep = run(
      `INSERT INTO reports(order_id, request_id, reporter_id, reporter_role, type, subject, description, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,'open',?,?)`,
      d.order_id, requestId, req.user.id, req.user.role, d.type, d.subject, d.description, now(), now());
    notifyAdmins('report', `New ${d.type}: ${d.subject}`, `From a ${req.user.role}`, '#/admin/disputes');
    return { id: rep.id };
  });

  app.get('/api/reports/mine', requireAuth, (req) =>
    all('SELECT id, order_id, type, subject, description, status, resolution, created_at FROM reports WHERE reporter_id = ? ORDER BY id DESC', req.user.id));

  // ---- Notifications ----
  app.get('/api/notifications', requireAuth, (req) => ({
    unread: get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', req.user.id).n,
    items: all('SELECT id, type, title, body, link, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40', req.user.id),
  }));
  app.post('/api/notifications/read', requireAuth, async (req) => {
    const body = await req.json();
    if (Array.isArray(body.ids) && body.ids.length) {
      for (const id of body.ids.slice(0, 100)) run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', Number(id), req.user.id);
    } else {
      run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', req.user.id);
    }
    return { ok: true };
  });
}
