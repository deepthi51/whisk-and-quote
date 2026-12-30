// WhatsApp for bakers, through Meta's WhatsApp Cloud API. This file only talks to Meta; what is said to bakers and
// what their replies mean is in baker-chat.js. Off until all four of these are set (WHATSAPP_ENABLED=false turns it off):
//
//   WHATSAPP_TOKEN            permanent System User access token (whatsapp_business_messaging permission)
//   WHATSAPP_PHONE_NUMBER_ID  the sending number's "Phone number ID" from WhatsApp > API Setup
//   WHATSAPP_APP_SECRET       the Meta app's secret (App settings > Basic): proves that incoming messages come from Meta
//   WHATSAPP_VERIFY_TOKEN     any long random text; type the same text in WhatsApp > Configuration > Webhook
//
// Optional: WHATSAPP_TEMPLATE_LANG (default en), WHATSAPP_API_VERSION (default v23.0),
// WHATSAPP_API_URL (only for tests: replaces https://graph.facebook.com).
import crypto from 'node:crypto';

const KEYS = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'];
export const whatsappConfigured = () => process.env.WHATSAPP_ENABLED !== 'false' && KEYS.every((k) => process.env[k]);

/** Bakery phones are stored as typed ("98765 43210", "+91 98765 43210"); WhatsApp wants digits with country code. */
export function waNumber(phone) {
  const s = String(phone || '').trim();
  const d = s.replace(/\D/g, '');
  if (!d) return null;
  if (s.startsWith('+')) return d;
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith('0')) return `91${d.slice(1)}`;
  return d;
}

/** Meta refuses line breaks, tabs and long runs of spaces in template texts. */
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || '-';

async function post(path, body) {
  const base = (process.env.WHATSAPP_API_URL || 'https://graph.facebook.com').replace(/\/$/, '');
  const form = body instanceof FormData;
  const res = await fetch(`${base}/${process.env.WHATSAPP_API_VERSION || 'v23.0'}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, ...(form ? {} : { 'Content-Type': 'application/json' }) },
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`WhatsApp error (${res.status}): ${(await res.text()).slice(0, 500)}`);
  return res.json();
}

/** Sends one message and returns its WhatsApp id, or null when WhatsApp is off or there is no number. */
async function send(phone, message) {
  const to = waNumber(phone);
  if (!whatsappConfigured() || !to) return null;
  return (await post('messages', { messaging_product: 'whatsapp', recipient_type: 'individual', to, ...message })).messages?.[0]?.id ?? null;
}

/** An approved template: the only kind of message allowed when the baker hasn't written in the last 24 hours. */
export function sendTemplate(phone, name, params = [], photoId = null) {
  const components = [];
  if (photoId) components.push({ type: 'header', parameters: [{ type: 'image', image: { id: photoId } }] });
  if (params.length) components.push({ type: 'body', parameters: params.map((p) => ({ type: 'text', text: clean(p) })) });
  return send(phone, { type: 'template', template: { name, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'en' }, components } });
}

/** An answer to a baker who just wrote to us, with up to 3 buttons: [[id, title], …] */
export const sendReply = (phone, text, buttons = []) => send(phone, buttons.length
  ? { type: 'interactive', interactive: { type: 'button', body: { text }, action: { buttons: buttons.map(([id, title]) => ({ type: 'reply', reply: { id, title } })) } } }
  : { type: 'text', text: { body: text } });

/** Gives Meta a photo directly, so it never needs a public link. Returns Meta's id for it. */
export async function uploadPhoto(buffer, mime) {
  const f = new FormData();
  f.append('messaging_product', 'whatsapp');
  f.append('type', mime);
  f.append('file', new Blob([buffer], { type: mime }), mime === 'image/png' ? 'cake.png' : 'cake.jpg');
  return (await post('media', f)).id;
}

const same = (a, b) => { const [x, y] = [a, b].map((v) => crypto.createHash('sha256').update(String(v ?? '')).digest()); return crypto.timingSafeEqual(x, y); };
/** Is this incoming call signed with our Meta app's secret? */
export const fromMeta = (raw, signature) => same(signature, `sha256=${crypto.createHmac('sha256', process.env.WHATSAPP_APP_SECRET).update(raw).digest('hex')}`);
export const verifyTokenOk = (token) => same(token, process.env.WHATSAPP_VERIFY_TOKEN);

export const whatsappStartupReport = () => {
  const missing = KEYS.filter((k) => !process.env[k]);
  return `WhatsApp for bakers: ${whatsappConfigured() ? 'live' : missing.length ? `off (not set: ${missing.join(', ')})` : 'off (WHATSAPP_ENABLED=false)'}`;
};
