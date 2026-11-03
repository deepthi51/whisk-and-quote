// Accept only real, deliverable email addresses.
// Layers, cheapest first:
//   1. Typos of big providers ("gmial.com") and disposable/throwaway domains are rejected locally.
//   2. The domain must be able to receive mail (MX or address record). Only a definite "no such domain" rejects;
//      DNS timeouts or errors never block a real person.
//   3. Optional third-party mailbox check that confirms the mailbox actually exists:
//        EMAIL_VERIFY_PROVIDER=kickbox   + KICKBOX_API_KEY
//        EMAIL_VERIFY_PROVIDER=zerobounce + ZEROBOUNCE_API_KEY
//      If the service is down or out of credits we fall back to layers 1-2 (set EMAIL_VERIFY_STRICT=true to refuse instead).
// EMAIL_VERIFY=off disables all of it (used by the automated tests).
import dns from 'node:dns/promises';

const TYPOS = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com', 'gmaill.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmeil.com': 'gmail.com', 'gmil.com': 'gmail.com', 'gmail.om': 'gmail.com',
  'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'yhoo.com': 'yahoo.com', 'yaoo.com': 'yahoo.com',
  'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'hotnail.com': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com', 'outloook.com': 'outlook.com', 'iclod.com': 'icloud.com', 'icloud.con': 'icloud.com',
};

const DISPOSABLE = new Set(`mailinator.com guerrillamail.com guerrillamail.net guerrillamail.org sharklasers.com grr.la 10minutemail.com 10minutemail.net
temp-mail.org tempmail.com tempmail.net tempmailo.com temp-mail.io tempail.com throwawaymail.com trashmail.com trashmail.net yopmail.com yopmail.fr yopmail.net
getnada.com nada.email dispostable.com maildrop.cc mailnesia.com mintemail.com fakeinbox.com fakemail.net spambox.us spamgourmet.com mohmal.com emailondeck.com
burnermail.io mytemp.email tmpmail.org tmpmail.net discard.email discardmail.com moakt.com mail.tm 1secmail.com 1secmail.net 1secmail.org tempinbox.com
harakirimail.com mailcatch.com mailsac.com inboxkitten.com anonbox.net byom.de dropmail.me emailfake.com fakemailgenerator.com minuteinbox.com mailpoof.com
tempr.email tempmailaddress.com luxusmail.org cool.fr.nf jetable.org  nospam.ze.tc no-spam.ws oneoffmail.com owlymail.com spam4.me trbvm.com`.split(/\s+/).filter(Boolean));

const enabled = () => process.env.EMAIL_VERIFY !== 'off';
const provider = () => {
  const p = process.env.EMAIL_VERIFY_PROVIDER;
  if (p === 'kickbox' && process.env.KICKBOX_API_KEY) return 'kickbox';
  if (p === 'zerobounce' && process.env.ZEROBOUNCE_API_KEY) return 'zerobounce';
  return null;
};
export const emailCheckMode = () => (!enabled() ? 'off' : provider() || 'builtin');

const cache = new Map(); // email -> { at, result }   (saves paid API credits and speeds up repeat checks)
const TTL = 24 * 3600_000;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), ms))]);

// If even a domain that certainly has mail servers fails to resolve, DNS itself is unusable on this host. In that case the
// "no mail server" check must be skipped, or it would wrongly reject every sign-up.
let dnsHealthy = { at: 0, ok: true };
async function dnsWorks() {
  if (Date.now() - dnsHealthy.at < 5 * 60_000) return dnsHealthy.ok;
  let ok = false;
  try { ok = (await withTimeout(dns.resolveMx('gmail.com'), 4000)).length > 0; } catch { ok = false; }
  dnsHealthy = { at: Date.now(), ok };
  return ok;
}

async function domainCanReceiveMail(domain) {
  const definiteNo = (e) => ['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes(e?.code);
  let no = false;
  try { const mx = await withTimeout(dns.resolveMx(domain), 4000); if (mx.length) return true; no = true; } catch (e) { if (!definiteNo(e)) return true; no = true; }
  // No MX record: mail can still go to the domain's address record.
  try { const a = await withTimeout(dns.resolve4(domain), 4000); if (a.length) return true; } catch (e) { if (!definiteNo(e)) return true; }
  return no ? !(await dnsWorks()) : true;
}

async function thirdParty(email, which) {
  const url = which === 'kickbox'
    ? new URL(process.env.KICKBOX_URL || 'https://api.kickbox.com/v2/verify')
    : new URL(process.env.ZEROBOUNCE_URL || 'https://api.zerobounce.net/v2/validate');
  if (which === 'kickbox') url.search = new URLSearchParams({ email, apikey: process.env.KICKBOX_API_KEY, timeout: '6000' });
  else url.search = new URLSearchParams({ email, api_key: process.env.ZEROBOUNCE_API_KEY, ip_address: '' });
  const res = await withTimeout(fetch(url, { headers: { Accept: 'application/json' } }), 9000);
  if (!res.ok) throw new Error(`verification service returned ${res.status}`);
  const j = await res.json();
  if (which === 'kickbox') {
    if (j.success === false) throw new Error(j.message || 'verification service error');
    if (j.disposable) return { ok: false, why: 'disposable' };
    if (j.result === 'undeliverable') return { ok: false, why: 'undeliverable' };
    return { ok: true }; // deliverable, risky, unknown: the emailed code proves ownership anyway
  }
  if (j.error) throw new Error(String(j.error));
  const bad = { invalid: 'undeliverable', spamtrap: 'undeliverable', abuse: 'undeliverable', do_not_mail: 'disposable' };
  return bad[j.status] ? { ok: false, why: bad[j.status] } : { ok: true }; // valid, catch-all, unknown
}

const MESSAGES = {
  typo: (s) => `That looks like a typo. Did you mean ${s}?`,
  disposable: 'Temporary or throwaway email addresses can’t be used. Please use your own email address.',
  nodomain: 'We couldn’t find a mail server for that email’s domain. Please check the spelling.',
  undeliverable: 'That email address doesn’t appear to exist. Please check it and try again.',
  unavailable: 'We couldn’t check that email address right now. Please try again in a moment.',
};

/** Returns { ok: true } or { ok: false, message, suggestion? }. Never throws. */
export async function checkEmail(raw) {
  if (!enabled()) return { ok: true };
  const email = String(raw || '').trim().toLowerCase();
  const m = /^([^\s@]+)@([^\s@]+\.[^\s@]{2,})$/.exec(email);
  if (!m) return { ok: false, message: 'Enter a valid email address.' };
  const [, local, domain] = m;
  if (TYPOS[domain]) return { ok: false, message: MESSAGES.typo(`${local}@${TYPOS[domain]}`), suggestion: `${local}@${TYPOS[domain]}` };
  if (DISPOSABLE.has(domain) || [...DISPOSABLE].some((d) => domain.endsWith('.' + d))) return { ok: false, message: MESSAGES.disposable };

  const hit = cache.get(email);
  if (hit && Date.now() - hit.at < TTL) return hit.result;
  let result = { ok: true };
  if (!(await domainCanReceiveMail(domain))) result = { ok: false, message: MESSAGES.nodomain };
  else if (provider()) {
    try {
      const r = await thirdParty(email, provider());
      if (!r.ok) result = { ok: false, message: MESSAGES[r.why] };
    } catch (e) {
      console.error('[email-verify]', e.message);
      if (process.env.EMAIL_VERIFY_STRICT === 'true') return { ok: false, message: MESSAGES.unavailable }; // not cached
    }
  }
  cache.set(email, { at: Date.now(), result });
  if (cache.size > 5000) cache.delete(cache.keys().next().value);
  return result;
}
