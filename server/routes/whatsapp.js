// Where Meta delivers bakers' WhatsApp replies: https://<site>/api/whatsapp/webhook
import { forbidden, notFound, badRequest } from '../lib/app.js';
import { whatsappConfigured, fromMeta, verifyTokenOk } from '../whatsapp.js';
import { receive, reported } from '../baker-chat.js';

export default function (app) {
  // Meta checks the address once, when it is typed in.
  app.get('/api/whatsapp/webhook', (req, res) => {
    if (!whatsappConfigured()) throw notFound();
    if (req.query['hub.mode'] !== 'subscribe' || !verifyTokenOk(req.query['hub.verify_token'])) throw forbidden();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(req.query['hub.challenge'] || '');
  });

  app.webhook('/api/whatsapp/webhook', async (req) => {
    if (!whatsappConfigured()) throw notFound();
    const raw = await req.raw();
    if (!fromMeta(raw, req.headers['x-hub-signature-256'])) throw forbidden('Bad signature.');
    let body; try { body = JSON.parse(raw.toString('utf8')); } catch { throw badRequest('Malformed JSON.'); }
    for (const { value } of (body.entry || []).flatMap((e) => e.changes || [])) {
      if (value?.metadata?.phone_number_id !== process.env.WHATSAPP_PHONE_NUMBER_ID) continue;
      for (const s of value.statuses || []) reported(s);
      for (const m of value.messages || []) receive(m);
    }
    return { ok: true };
  });
}
