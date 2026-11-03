// Order lifecycle. A quotation only becomes a CONFIRMED order after (1) the customer accepts it and
// (2) the customer completes the booking step (contact + fulfilment + payment choice).
import { all, get, run, now, tx, settingNum, settingBool, audit } from './db.js';
import { conflict, badRequest, forbidden } from './lib/app.js';
import { notify, notifyAdmins, hoursFromNow } from './util.js';

const BUSY = "('confirmed','preparing','ready','out_for_delivery','delivered','completed')";

export function addEvent(orderId, status, note, actorRole) {
  run('INSERT INTO order_events(order_id, status, note, actor_role, created_at) VALUES (?,?,?,?,?)',
    orderId, status, note ?? null, actorRole ?? null, now());
}

/** Customer accepts a confirmed quotation: reserves it for a short booking window. */
export function acceptQuote(user, quoteId) {
  const created = tx(() => {
    const q = get(
      `SELECT q.*, r.customer_id, r.status AS request_status, r.delivery_date, r.delivery_time, r.quotes_close_at
         FROM quotations q JOIN cake_requests r ON r.id = q.request_id WHERE q.id = ?`, quoteId);
    if (!q || q.customer_id !== user.id) throw forbidden('That quotation is not available.');
    if (q.request_status === 'booking') throw conflict('You already have a quotation waiting to be booked. Finish or cancel that booking first.');
    if (q.request_status !== 'open') throw conflict('This request is no longer open for booking.');
    if (q.status !== 'submitted') throw conflict(q.status === 'expired' ? 'This quotation has expired.' : 'This quotation is no longer available.');
    if (q.valid_until < now()) {
      run("UPDATE quotations SET status = 'expired' WHERE id = ?", q.id);
      throw conflict('This quotation has expired. Ask the bakery to send an updated one, or choose another.');
    }
    const bakery = get('SELECT b.*, u.status AS user_status FROM bakeries b JOIN users u ON u.id = b.user_id WHERE b.id = ?', q.bakery_id);
    if (bakery.status !== 'approved' || bakery.user_status !== 'active') throw conflict('This bakery is not currently taking orders.');
    const hold = settingNum('booking_hold_minutes') || 120;
    const o = run(
      `INSERT INTO orders(request_id, quotation_id, customer_id, bakery_id, status, delivery_date, delivery_time,
         cake_price, delivery_charge, total, hold_expires_at, is_demo, created_at)
       VALUES (?,?,?,?,'pending_booking',?,?,?,?,?,?,?,?)`,
      q.request_id, q.id, user.id, q.bakery_id, q.delivery_date, q.delivery_time,
      q.cake_price, q.delivery_charge, q.total, hoursFromNow(hold / 60), q.is_demo, now());
    run("UPDATE quotations SET status = 'accepted', updated_at = ? WHERE id = ?", now(), q.id);
    run("UPDATE cake_requests SET status = 'booking' WHERE id = ?", q.request_id);
    addEvent(o.id, 'pending_booking', 'Quotation accepted. Waiting for booking confirmation.', 'customer');
    return { orderId: o.id, bakeryUserId: bakery.user_id };
  });
  notify(created.bakeryUserId, 'quote_accepted', 'A customer accepted your quotation',
    'They are completing the booking now. You will be notified when it is confirmed.', `#/orders/${created.orderId}`);
  return created.orderId;
}

/** Undo an unconfirmed booking (customer cancelled, or the hold timed out). */
export function releaseHold(order, by, reason) {
  tx(() => {
    const fresh = get('SELECT * FROM orders WHERE id = ?', order.id);
    if (fresh.status !== 'pending_booking') return;
    run("UPDATE orders SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?",
      now(), by, reason, order.id);
    const q = get('SELECT * FROM quotations WHERE id = ?', order.quotation_id);
    run('UPDATE quotations SET status = ?, updated_at = ? WHERE id = ?', q.valid_until > now() ? 'submitted' : 'expired', now(), q.id);
    run("UPDATE cake_requests SET status = 'open' WHERE id = ? AND status = 'booking'", order.request_id);
    addEvent(order.id, 'cancelled', reason, by);
  });
}

/** Booking confirmed: lock in the order, release the other quotations and tell everyone. */
export function finalizeBooking(orderId) {
  const info = tx(() => {
    const o = get('SELECT * FROM orders WHERE id = ?', orderId);
    if (o.status !== 'pending_booking') throw conflict('This booking has already been processed.');
    const b = get('SELECT * FROM bakeries WHERE id = ?', o.bakery_id);
    const busy = get(`SELECT COUNT(*) AS n FROM orders WHERE bakery_id = ? AND delivery_date = ? AND status IN ${BUSY}`, o.bakery_id, o.delivery_date).n;
    if (busy >= b.max_orders_per_day || get('SELECT 1 FROM bakery_blackouts WHERE bakery_id = ? AND day = ?', o.bakery_id, o.delivery_date)) {
      throw conflict('Sorry, this bakery just became unavailable on your date. Please choose another quotation.');
    }
    run("UPDATE orders SET status = 'confirmed', confirmed_at = ?, hold_expires_at = NULL WHERE id = ?", now(), orderId);
    run("UPDATE cake_requests SET status = 'booked' WHERE id = ?", o.request_id);
    const others = all("SELECT q.id, b.user_id FROM quotations q JOIN bakeries b ON b.id = q.bakery_id WHERE q.request_id = ? AND q.id != ? AND q.status = 'submitted'", o.request_id, o.quotation_id);
    run("UPDATE quotations SET status = 'not_selected', updated_at = ? WHERE request_id = ? AND id != ? AND status = 'submitted'", now(), o.request_id, o.quotation_id);
    addEvent(orderId, 'confirmed', 'Booking confirmed.', 'customer');
    return { o, bakeryUserId: b.user_id, others };
  });
  notify(info.bakeryUserId, 'order_confirmed', 'New confirmed order', 'A customer has booked your quotation. Open the order for their delivery details.', `#/orders/${orderId}`);
  notify(info.o.customer_id, 'order_confirmed', 'Your order is confirmed', 'The bakery has been notified. You can follow progress on the tracking page.', `#/orders/${orderId}`);
  for (const x of info.others) notify(x.user_id, 'quote_not_selected', 'Customer chose another bakery', 'Thanks for quoting. This request has now been booked elsewhere.', null);
}

const NEXT = {
  confirmed: () => 'preparing',
  preparing: () => 'ready',
  ready: (o) => (o.fulfilment === 'pickup' ? 'delivered' : 'out_for_delivery'),
  out_for_delivery: () => 'delivered',
};

export function advanceOrder(order, note) {
  const next = NEXT[order.status]?.(order);
  if (!next) throw badRequest('This order cannot be advanced from its current status.');
  run('UPDATE orders SET status = ?, delivered_at = CASE WHEN ? = \'delivered\' THEN ? ELSE delivered_at END WHERE id = ?',
    next, next, now(), order.id);
  addEvent(order.id, next, note, 'bakery');
  const msg = {
    preparing: ['Your cake is being prepared', 'The bakery has started working on your order.'],
    ready: [order.fulfilment === 'pickup' ? 'Your cake is ready for pickup' : 'Your cake is ready', order.fulfilment === 'pickup' ? 'You can collect it at the agreed time.' : 'It will be on its way soon.'],
    out_for_delivery: ['Your cake is out for delivery', 'It should reach you shortly.'],
    delivered: [order.fulfilment === 'pickup' ? 'Cake handed over' : 'Cake delivered', 'Please confirm you received it and rate your experience.'],
  }[next];
  notify(order.customer_id, 'order_status', msg[0], msg[1], `#/orders/${order.id}`);
  return next;
}

export function completeOrder(order, by) {
  if (order.status !== 'delivered') throw badRequest('Only delivered orders can be completed.');
  // Commission is only ever charged after the free pilot has ended AND commission has been switched on.
  const charge = !settingBool('pilot_free') && settingBool('commission_enabled');
  const rate = charge ? Number(get("SELECT value FROM settings WHERE key = 'commission_percent'").value) : 0;
  const amount = Math.round((order.cake_price * rate) / 100);
  run("UPDATE orders SET status = 'completed', completed_at = ?, commission_rate = ?, commission_amount = ? WHERE id = ?", now(), rate, amount, order.id);
  run("UPDATE cake_requests SET status = 'completed' WHERE id = ?", order.request_id);
  addEvent(order.id, 'completed', by === 'system' ? 'Automatically completed.' : 'Customer confirmed receipt.', by);
  const b = get('SELECT user_id FROM bakeries WHERE id = ?', order.bakery_id);
  notify(b.user_id, 'order_completed', 'Order completed', 'The customer confirmed receipt. Thank you!', `#/orders/${order.id}`);
}

/** Cancel a confirmed order. Cancellations are logged for admin review; refunds are handled by the admin. */
export function cancelConfirmed(order, by, reason) {
  const allowed = by === 'customer' ? ['confirmed', 'preparing'] : ['confirmed', 'preparing', 'ready'];
  if (!allowed.includes(order.status)) {
    throw badRequest(by === 'customer'
      ? 'This order can no longer be cancelled online. Please report an issue so our team can help.'
      : 'This order can no longer be cancelled.');
  }
  tx(() => {
    run("UPDATE orders SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, payment_status = CASE WHEN payment_status = 'paid' THEN 'refund_due' ELSE payment_status END WHERE id = ?",
      now(), by, reason, order.id);
    run("UPDATE cake_requests SET status = 'cancelled' WHERE id = ?", order.request_id);
    addEvent(order.id, 'cancelled', reason, by);
    const u = by === 'customer' ? order.customer_id : get('SELECT user_id FROM bakeries WHERE id = ?', order.bakery_id).user_id;
    run(`INSERT INTO reports(order_id, request_id, reporter_id, reporter_role, type, subject, description, status, created_at, updated_at)
         VALUES (?,?,?,?,'cancellation',?,?,'open',?,?)`,
      order.id, order.request_id, u, by, `Order #${order.id} cancelled by ${by}`, reason, now(), now());
  });
  const bakery = get('SELECT user_id FROM bakeries WHERE id = ?', order.bakery_id);
  if (by === 'customer') notify(bakery.user_id, 'order_cancelled', 'An order was cancelled', reason, `#/orders/${order.id}`);
  else notify(order.customer_id, 'order_cancelled', 'The bakery cancelled your order', `Reason: ${reason}. You can post a new request any time.`, `#/orders/${order.id}`);
  notifyAdmins('cancellation', `Order #${order.id} cancelled by ${by}`, reason, '#/admin/disputes');
  audit(null, 'order.cancel', 'order', order.id, { by });
}
