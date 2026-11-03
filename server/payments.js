// Optional online payments. The marketplace works fully without a gateway ("pay at delivery/pickup").
// Online payment is offered only when RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are configured.
//
// NOTE: this integration follows Razorpay's documented Orders API + signature verification flow but has not
// been exercised against a live account in this build. Test it with Razorpay test keys before enabling.
import crypto from 'node:crypto';

const KEY_ID = process.env.RAZORPAY_KEY_ID;
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;

export const paymentsConfigured = () => !!(KEY_ID && KEY_SECRET);
export const paymentsPublicKey = () => KEY_ID;

export async function createGatewayOrder({ amountRupees, receipt }) {
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64'),
    },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: 'INR', receipt }),
  });
  if (!res.ok) throw new Error(`Payment gateway error (${res.status})`);
  return res.json();
}

export function verifyGatewaySignature({ gatewayOrderId, paymentId, signature }) {
  const expected = crypto.createHmac('sha256', KEY_SECRET).update(`${gatewayOrderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
