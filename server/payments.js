// Online payments through Razorpay. The customer pays the platform; the platform later pays the bakery (see Admin > Payments).
// Online payment is on only when RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set. Without them, customers pay when they
// get the cake.
//
// A payment is recorded in one of two ways, whichever comes first:
//   1. the customer's browser sends back Razorpay's signed receipt, or
//   2. checkPayments() asks Razorpay about unfinished payments every minute, so a closed tab never loses a payment.
import crypto from 'node:crypto';
import { all, get, run, now, tx, audit } from './db.js';
import { conflict, badRequest, HttpError } from './lib/app.js';
import { finalizeBooking, releaseHold } from './orders.js';
import { notify, notifyAdmins, hoursFromNow, money } from './util.js';

const KEY_ID = process.env.RAZORPAY_KEY_ID;
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const API = process.env.RAZORPAY_API_URL || 'https://api.razorpay.com'; // changed only by the tests

export const paymentsConfigured = () => !!(KEY_ID && KEY_SECRET);
export const paymentsPublicKey = () => KEY_ID;
export const paymentsStartupReport = () => (!paymentsConfigured() ? 'Online payment: off (set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET)'
  : `Online payment: Razorpay ${KEY_ID.startsWith('rzp_live_') ? 'LIVE' : 'test mode'}`);

async function razorpay(method, path, body, headers = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64'), ...headers },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Razorpay error (${res.status}): ${data.error?.description || 'unknown'}`);
  return data;
}

/** Starts a payment for an order, or returns the one already started for the same amount. */
export async function startPayment(order) {
  const open = get("SELECT * FROM payments WHERE order_id = ? AND status = 'created' AND amount = ? ORDER BY id DESC LIMIT 1", order.id, order.total);
  const gatewayOrderId = open?.gateway_order_id
    ?? (await razorpay('POST', '/v1/orders', { amount: order.total * 100, currency: 'INR', receipt: `order_${order.id}` })).id;
  if (!open) run('INSERT INTO payments(order_id, gateway_order_id, amount, created_at) VALUES (?,?,?,?)', order.id, gatewayOrderId, order.total, now());
  // Don't let the booking run out while the customer is paying.
  run('UPDATE orders SET gateway_order_id = ?, hold_expires_at = MAX(hold_expires_at, ?) WHERE id = ?', gatewayOrderId, hoursFromNow(20 / 60), order.id);
  return { key: KEY_ID, gateway_order_id: gatewayOrderId, amount: order.total * 100, currency: 'INR' };
}

export function verifyGatewaySignature({ gatewayOrderId, paymentId, signature }) {
  const expected = crypto.createHmac('sha256', KEY_SECRET).update(`${gatewayOrderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Records money that has arrived and confirms the booking. Safe to call twice for the same payment. If the booking can no
 * longer be confirmed (it ran out, was cancelled, or was already paid), the payment is put on the admin's refund list.
 */
export function settlePayment(gatewayOrderId, paymentId) {
  tx(() => {
    const p = get('SELECT * FROM payments WHERE gateway_order_id = ?', gatewayOrderId);
    if (!p || p.status !== 'created') return;
    const o = get('SELECT * FROM orders WHERE id = ?', p.order_id);
    run("UPDATE payments SET status = 'paid', payment_id = ?, paid_at = ? WHERE id = ?", paymentId, now(), p.id);
    let problem = null;
    if (o.status !== 'pending_booking') problem = o.status === 'cancelled' ? 'The booking had already ended.' : 'This order was already paid.';
    else if (p.amount !== o.total) problem = 'The order changed while you were paying.';
    else {
      try { finalizeBooking(o.id); } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        problem = e.message;
        releaseHold(o, 'system', 'The bakery became unavailable before the booking was confirmed.');
      }
    }
    if (!problem) {
      run("UPDATE orders SET payment_status = 'paid', payment_ref = ? WHERE id = ?", paymentId, o.id);
      return;
    }
    run("UPDATE payments SET status = 'refund_due' WHERE id = ?", p.id);
    if (get('SELECT status FROM orders WHERE id = ?', o.id).status === 'cancelled') {
      run("UPDATE orders SET payment_status = 'refund_due', payment_method = 'online', payment_ref = ? WHERE id = ?", paymentId, o.id);
    }
    notify(o.customer_id, 'refund_due', `We’ll refund your ${money(p.amount)}`, `${problem} Our team will send your money back.`, `#/orders/${o.id}`);
    notifyAdmins('refund_due', `Refund ${money(p.amount)} for order #${o.id}`, problem, '#/admin/payments');
  });
}

/** Asks Razorpay about payments that were started but never reported back. New ones every minute, older ones hourly for 4 days. */
export async function checkPayments() {
  if (!paymentsConfigured()) return;
  const rows = all(`SELECT * FROM payments WHERE status = 'created' AND created_at > ? AND (created_at > ? OR checked_at IS NULL OR checked_at < ?)`,
    hoursFromNow(-96), hoursFromNow(-1), hoursFromNow(-1));
  for (const p of rows) {
    try {
      const { items = [] } = await razorpay('GET', `/v1/orders/${encodeURIComponent(p.gateway_order_id)}/payments`);
      run('UPDATE payments SET checked_at = ? WHERE id = ?', now(), p.id);
      const done = items.find((x) => x.status === 'captured');
      if (done) settlePayment(p.gateway_order_id, done.id);
    } catch (e) { console.error('[payments] check:', e.message); }
  }
}

/** Sends a customer's money back. The idempotency key means pressing the button twice can't refund twice. */
export async function refundPayment(paymentRowId, adminId) {
  const p = get('SELECT * FROM payments WHERE id = ?', paymentRowId);
  if (p?.status !== 'refund_due') throw conflict('No refund is due on this payment.');
  if (!paymentsConfigured()) throw badRequest('Razorpay is not set up, so the refund can’t be sent.');
  let refund;
  try {
    refund = await razorpay('POST', `/v1/payments/${encodeURIComponent(p.payment_id)}/refund`, { amount: p.amount * 100 }, { 'X-Refund-Idempotency': `wq-refund-${p.id}-${p.payment_id}` });
    if (refund.status === 'failed') throw new Error('Razorpay could not send the refund.');
  } catch (e) {
    console.error('[payments] refund:', e.message);
    throw badRequest(`The refund didn’t go through. ${e.message}`);
  }
  tx(() => {
    if (!run("UPDATE payments SET status = 'refunded', refund_id = ?, refunded_at = ? WHERE id = ? AND status = 'refund_due'", refund.id, now(), p.id).changes) return;
    run("UPDATE orders SET payment_status = 'refunded' WHERE id = ? AND payment_status = 'refund_due'", p.order_id);
    const o = get('SELECT customer_id FROM orders WHERE id = ?', p.order_id);
    notify(o.customer_id, 'refunded', `Your ${money(p.amount)} refund is on its way`, 'It goes back to the way you paid and can take a few working days.', `#/orders/${p.order_id}`);
    audit(adminId, 'payment.refund', 'order', p.order_id, { amount: p.amount, refund_id: refund.id });
  });
}
