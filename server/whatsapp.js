// WhatsApp alerts for bakers, sent through Meta's WhatsApp Cloud API using pre-approved message templates.
// Off until both WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are set. WHATSAPP_ENABLED=false turns it off again.
//
//   WHATSAPP_TOKEN                 permanent System User access token (whatsapp_business_messaging permission)
//   WHATSAPP_PHONE_NUMBER_ID       the sending number's "Phone number ID" from WhatsApp > API Setup
//   WHATSAPP_TEMPLATE_APPROVED     template sent when an admin approves a bakery     (default: bakery_approved)
//                                    body variables: {{1}} bakery name
//   WHATSAPP_TEMPLATE_NEW_REQUEST  template sent when a cake request matches a bakery (default: new_cake_request)
//                                    body variables: {{1}} item ("Birthday cake", "Cupcakes"), {{2}} area, {{3}} delivery date
//   WHATSAPP_TEMPLATE_LANG         language code the templates were approved in      (default: en)
//   WHATSAPP_API_VERSION           Graph API version                                  (default: v23.0)
//   WHATSAPP_API_URL               only for tests: replaces https://graph.facebook.com
//
// Alerts never carry customer names, phones or addresses. Sending is fire-and-forget: a WhatsApp failure is
// logged and never blocks approving a bakery or posting a request (the in-app notification is still created).

import { isBakedItem } from './constants.js';

export const whatsappConfigured = () =>
  process.env.WHATSAPP_ENABLED !== 'false' && !!process.env.WHATSAPP_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID;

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

const clean = (v) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 200) || '-';

export async function sendTemplate(phone, template, params = []) {
  const to = waNumber(phone);
  if (!whatsappConfigured() || !to) return { sent: false };
  const base = (process.env.WHATSAPP_API_URL || 'https://graph.facebook.com').replace(/\/$/, '');
  const url = `${base}/${process.env.WHATSAPP_API_VERSION || 'v23.0'}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const template_ = { name: template, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'en' } };
  if (params.length) template_.components = [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: clean(p) })) }];
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template', template: template_ }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`WhatsApp error (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return { sent: true };
}

const pending = new Set();
function fire(label, p) {
  const t = p.catch((e) => console.error(`[whatsapp] ${label}: ${e.message}`)).finally(() => pending.delete(t));
  pending.add(t);
}
/** Waits for alerts still being sent (used by tests and graceful shutdown). */
export const flushWhatsapp = () => Promise.all([...pending]);

export function alertBakeryApproved(bakery) {
  if (!whatsappConfigured() || bakery.is_demo) return;
  fire(`approval of bakery ${bakery.id}`,
    sendTemplate(bakery.phone, process.env.WHATSAPP_TEMPLATE_APPROVED || 'bakery_approved', [bakery.name]));
}

export function alertNewRequest(bakery, request, areaName) {
  if (!whatsappConfigured() || bakery.is_demo || request.is_demo) return;
  fire(`request ${request.id} to bakery ${bakery.id}`,
    sendTemplate(bakery.phone, process.env.WHATSAPP_TEMPLATE_NEW_REQUEST || 'new_cake_request',
      [isBakedItem(request.cake_type) ? request.cake_type : `${request.cake_type} cake`, areaName, request.delivery_date]));
}

export const whatsappStartupReport = () =>
  `WhatsApp alerts for bakers: ${whatsappConfigured() ? 'live' : 'off (set WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID to turn on)'}`;
