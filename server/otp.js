// One-time codes for verifying a phone number (SMS) and an email address (email) at sign-up.
// Codes are 6 digits, stored only as a keyed hash, valid 5 minutes, single use, 5 tries.
//
// Delivery (configure with environment variables):
//   Phone (pick one with OTP_PROVIDER):
//     fast2sms : FAST2SMS_API_KEY                                   (OTP route; no DLT template needed)
//     msg91    : MSG91_AUTHKEY, MSG91_TEMPLATE_ID                   (needs a DLT-approved OTP template)
//     twilio   : TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM
//   Email (first one configured wins): RESEND_API_KEY + EMAIL_FROM | SENDGRID_API_KEY + EMAIL_FROM |
//          SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS, SMTP_FROM (e.g. a Gmail app password)
//   Anything not configured falls back to "console" mode: the code is printed in the server window, and is also
//   returned to the browser ONLY when OTP_DEV_ECHO=true (never enable those for real customers).
// OTP_PHONE=false / OTP_EMAIL=false turn off the requirement for that channel. OTP_REQUIRED=false turns off both.
import crypto from 'node:crypto';
import tls from 'node:tls';
import { all, get, run, now } from './db.js';
import { badRequest, HttpError } from './lib/app.js';

const production = () => process.env.NODE_ENV === 'production';
// In production a channel is offered only if a real sender is configured, so nobody is told "we sent a code" when nothing was sent.
export const phoneRequired = () => process.env.OTP_REQUIRED !== 'false' && process.env.OTP_PHONE !== 'false' && (!production() || smsConfigured());
export const emailRequired = () => process.env.OTP_REQUIRED !== 'false' && process.env.OTP_EMAIL !== 'false' && (!production() || smtpConfigured());
export const otpRequired = () => phoneRequired() || emailRequired();

const SMS_NEEDS = { twilio: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM'], fast2sms: ['FAST2SMS_API_KEY'], msg91: ['MSG91_AUTHKEY', 'MSG91_TEMPLATE_ID'] };
const smsConfigured = () => !!SMS_NEEDS[process.env.OTP_PROVIDER] && SMS_NEEDS[process.env.OTP_PROVIDER].every((k) => process.env[k]);
const emailProvider = () => {
  if (process.env.RESEND_API_KEY && (process.env.EMAIL_FROM || process.env.SMTP_FROM)) return 'resend';
  if (process.env.SENDGRID_API_KEY && (process.env.EMAIL_FROM || process.env.SMTP_FROM)) return 'sendgrid';
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) return 'smtp';
  return null;
};
const smtpConfigured = () => !!emailProvider(); // "an email sender is configured"
const COOLDOWN_MS = () => Number(process.env.OTP_COOLDOWN_SECONDS ?? 60) * 1000;
const EXPIRY_MS = 5 * 60_000;
const MAX_PER_HOUR = 3;
const echoOn = () => process.env.OTP_DEV_ECHO === 'true' && !production(); // never echo codes to the browser in production
export const modeOf = (kind) => ((kind === 'phone' ? smsConfigured() : smtpConfigured()) ? 'live' : echoOn() ? 'test' : 'console');

const SECRET = process.env.OTP_SECRET || crypto.randomBytes(16).toString('hex');
const hash = (key, code) => crypto.createHmac('sha256', SECRET).update(`${key}:${code}`).digest('hex');

/** Normalise so "98765 43210", "+919876543210" and "9876543210" are the same phone; emails compare lower-case. */
export const keyFor = (kind, v) => {
  if (kind === 'email') return String(v).trim().toLowerCase();
  const d = String(v).replace(/\D/g, '');
  return d.length > 10 ? d.slice(-10) : d;
};

// ---- Delivery ----
async function sendSms(phone, code) {
  const ten = keyFor('phone', phone);
  const prov = process.env.OTP_PROVIDER;
  if (prov === 'fast2sms') {
    const res = await fetch(process.env.FAST2SMS_URL || 'https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST', headers: { authorization: process.env.FAST2SMS_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ route: 'otp', variables_values: code, numbers: ten }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.return === false) throw new Error(`Fast2SMS error: ${j.message || res.status}`);
    return;
  }
  if (prov === 'msg91') {
    const url = new URL(process.env.MSG91_URL || 'https://control.msg91.com/api/v5/otp');
    url.search = new URLSearchParams({ template_id: process.env.MSG91_TEMPLATE_ID, mobile: `91${ten}`, authkey: process.env.MSG91_AUTHKEY, otp: code, otp_expiry: '5' });
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.type === 'error') throw new Error(`MSG91 error: ${j.message || res.status}`);
    return;
  }
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const to = String(phone).startsWith('+') ? phone : `+91${keyFor('phone', phone)}`;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM, Body: `Your Whisk and Quote verification code is ${code}. It expires in 5 minutes. Do not share it.` }),
  });
  if (!res.ok) throw new Error(`SMS provider error (${res.status})`);
}

const fromParts = () => { const f = process.env.EMAIL_FROM || process.env.SMTP_FROM; const m = /^(.*?)\s*<([^>]+)>$/.exec(f); return m ? { name: m[1].replace(/^"|"$/g, '').trim(), email: m[2] } : { name: '', email: f }; };
async function sendViaApi(which, { to, subject, text }) {
  const from = fromParts();
  if (which === 'resend') {
    const res = await fetch(process.env.RESEND_URL || 'https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: from.name ? `${from.name} <${from.email}>` : from.email, to: [to], subject, text }),
    });
    if (!res.ok) throw new Error(`Resend error (${res.status}): ${(await res.text()).slice(0, 120)}`);
    return;
  }
  const res = await fetch(process.env.SENDGRID_URL || 'https://api.sendgrid.com/v3/mail/send', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ personalizations: [{ to: [{ email: to }] }], from: from.name ? { email: from.email, name: from.name } : { email: from.email }, subject, content: [{ type: 'text/plain', value: text }] }),
  });
  if (!res.ok) throw new Error(`SendGrid error (${res.status}): ${(await res.text()).slice(0, 120)}`);
}

/** Minimal SMTP client over implicit TLS (port 465): enough for Gmail, Brevo, Zoho and most providers. */
function sendMail({ to, subject, text }) {
  return new Promise((resolve, reject) => {
    const host = process.env.SMTP_HOST; const port = Number(process.env.SMTP_PORT || 465);
    const user = process.env.SMTP_USER; const pass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM || user;
    const fromAddr = /<([^>]+)>/.exec(from)?.[1] || from;
    const sock = tls.connect({ host, port, servername: host });
    sock.setTimeout(15000, () => { sock.destroy(); reject(new Error('SMTP timeout')); });
    let buf = ''; let waiter = null;
    const onData = (d) => {
      buf += d.toString('utf8');
      const lines = buf.split('\r\n');
      const last = lines.filter(Boolean).at(-1) || '';
      if (/^\d{3} /.test(last) && buf.endsWith('\r\n') && waiter) { const w = waiter; waiter = null; const out = buf; buf = ''; w(out); }
    };
    sock.on('data', onData); sock.on('error', reject);
    const read = () => new Promise((r) => { waiter = r; onData(Buffer.alloc(0)); });
    const cmd = async (line, ok) => {
      if (line !== null) sock.write(line + '\r\n');
      const resp = await read();
      if (!ok.some((c) => resp.startsWith(String(c)))) throw new Error(`SMTP ${resp.trim().slice(0, 80)}`);
    };
    const clean = (s) => String(s).replace(/[\r\n]+/g, ' ');
    (async () => {
      await cmd(null, [220]);
      await cmd('EHLO whiskandquote', [250]);
      await cmd('AUTH LOGIN', [334]);
      await cmd(Buffer.from(user).toString('base64'), [334]);
      await cmd(Buffer.from(pass).toString('base64'), [235]);
      await cmd(`MAIL FROM:<${fromAddr}>`, [250]);
      await cmd(`RCPT TO:<${clean(to)}>`, [250, 251]);
      await cmd('DATA', [354]);
      const body = [`From: ${clean(from)}`, `To: ${clean(to)}`, `Subject: ${clean(subject)}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', ...text.split('\n')]
        .map((l) => (l.startsWith('.') ? '.' + l : l)).join('\r\n');
      await cmd(body + '\r\n.', [250]);
      sock.write('QUIT\r\n'); sock.end(); resolve();
    })().catch((e) => { sock.destroy(); reject(e); });
  });
}

async function deliver(kind, target, code, purpose) {
  if (kind === 'phone' && smsConfigured()) return sendSms(target, code);
  if (kind === 'email' && smtpConfigured()) {
    const mail = purpose === 'reset'
      ? { to: target, subject: 'Reset your Whisk and Quote password', text: `Your code to set a new password is ${code}.\n\nIt expires in 5 minutes. Never share it with anyone. If you didn't ask for it, you can ignore this email and your password stays the same.` }
      : { to: target, subject: 'Your Whisk and Quote verification code', text: `Your verification code is ${code}.\n\nIt expires in 5 minutes. Never share it with anyone. If you didn't ask for it, you can ignore this email.` };
    const which = emailProvider();
    return which === 'smtp' ? sendMail(mail) : sendViaApi(which, mail);
  }
  console.log(`[otp] ${kind} verification code for ${target}: ${code}`);
  return undefined;
}

/** Can a code really be sent this way? Outside production it is printed or echoed instead. */
export const canSend = (kind) => !production() || (kind === 'phone' ? smsConfigured() : smtpConfigured());
/** Password-reset codes are tied to the account's email and stored apart from sign-up codes, so one can't be used as the other
 *  (an email address can't contain a space, so no sign-up can produce this key). */
export const resetKey = (email) => `reset ${keyFor('email', email)}`;

export function sendOtp(kind, target, ip) {
  // Already registered? Say so now instead of after the person has typed everything in.
  const key = keyFor(kind, target);
  const taken = kind === 'email'
    ? get('SELECT 1 FROM users WHERE email = ?', key)
    : all('SELECT phone FROM users WHERE phone LIKE ?', `%${key}`).some((u) => keyFor('phone', u.phone) === key);
  if (taken) throw new HttpError(409, `That ${kind === 'email' ? 'email address' : 'phone number'} is already registered. Please sign in instead.`);
  return issueCode(kind, target, key, ip);
}
export const sendResetCode = (kind, target, email, ip) => issueCode(kind, target, resetKey(email), ip, 'reset');

async function issueCode(kind, target, key, ip, purpose = 'signup') {
  if (!canSend(kind)) {
    throw badRequest(`Verification by ${kind === 'phone' ? 'text message' : 'email'} isn’t available right now. Please choose the other option.`);
  }
  const recent = get('SELECT COUNT(*) AS n, MAX(created_at) AS last FROM otp_codes WHERE phone = ? AND created_at > ?', key, new Date(Date.now() - 3600_000).toISOString());
  if (recent.last && Date.now() - new Date(recent.last).getTime() < COOLDOWN_MS()) {
    const wait = Math.ceil((COOLDOWN_MS() - (Date.now() - new Date(recent.last).getTime())) / 1000);
    throw new HttpError(429, `Please wait ${wait} seconds before asking for another code.`);
  }
  if (recent.n >= MAX_PER_HOUR) throw new HttpError(429, `You can request ${MAX_PER_HOUR} codes per hour for the same ${kind === 'email' ? 'email address' : 'phone number'}. Please try again later.`);
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const { id } = run('INSERT INTO otp_codes(phone, code_hash, ip, expires_at, created_at) VALUES (?,?,?,?,?)',
    key, hash(key, code), ip || null, new Date(Date.now() + EXPIRY_MS).toISOString(), now());
  const mode = modeOf(kind);
  try { await deliver(kind, target, code, purpose); } catch (e) {
    run('DELETE FROM otp_codes WHERE id = ?', id);
    console.error('[otp]', e.message);
    throw badRequest(kind === 'phone' ? 'We could not send the SMS right now. Please check the number and try again.' : 'We could not send the email right now. Please check the address and try again.');
  }
  return { sent: true, kind, mode, dev_code: mode === 'test' ? code : undefined };
}

/** Checks and consumes a code for the chosen channel. Throws a field error on `otp`. */
export function checkOtp(kind, target, code, { consume = true } = {}) {
  if (kind === 'phone' ? !phoneRequired() : !emailRequired()) return;
  verifyCode(keyFor(kind, target), kind, code, consume);
}
/** Always checked, even when sign-up verification is switched off. */
export const checkResetCode = (email, code) => verifyCode(resetKey(email), 'email', code, true);

function verifyCode(key, kind, code, consume) {
  const bad = (m) => badRequest(m, { otp: m });
  if (!code || !/^\d{6}$/.test(String(code).trim())) throw bad(`Enter the 6-digit code we sent to your ${kind === 'phone' ? 'phone' : 'email'}.`);
  const row = get('SELECT * FROM otp_codes WHERE phone = ? AND consumed = 0 ORDER BY id DESC LIMIT 1', key);
  if (!row) throw bad(`Please request a verification code for this ${kind === 'phone' ? 'phone number' : 'email'} first.`);
  if (row.expires_at < now()) throw bad('That code has expired. Request a new one.');
  if (row.attempts >= 5) throw bad('Too many wrong attempts. Request a new code.');
  const a = Buffer.from(hash(key, String(code).trim())); const b = Buffer.from(row.code_hash);
  if (!(a.length === b.length && crypto.timingSafeEqual(a, b))) {
    run('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', row.id); // only wrong guesses count
    throw bad(row.attempts + 1 >= 5 ? 'Too many wrong attempts. Request a new code.' : 'That code is not correct.');
  }
  if (consume) run('UPDATE otp_codes SET consumed = 1 WHERE id = ?', row.id);
}

/** Which channel the person chose to verify with ('phone' or 'email'), limited to channels that are switched on. null = no verification. */
export function verifyChannel(body) {
  const want = body?.verify_via === 'email' ? 'email' : 'phone';
  if (want === 'email' && emailRequired()) return 'email';
  if (phoneRequired()) return 'phone';
  return emailRequired() ? 'email' : null;
}

/** Printed at startup so a public deployment never silently runs without working verification. */
export function otpStartupReport() {
  const lines = [];
  if (process.env.OTP_REQUIRED === 'false') lines.push('Sign-up verification is OFF (OTP_REQUIRED=false).');
  else if (!phoneRequired() && !emailRequired()) lines.push(production()
    ? 'WARNING: no SMS or email sender is configured, so sign-ups are NOT being verified. Set SMTP_* (email) and/or an SMS provider.'
    : 'Verification is switched off by OTP_PHONE/OTP_EMAIL settings.');
  else lines.push(`Sign-up verification: phone ${phoneRequired() ? modeOf('phone') : 'off'}, email ${emailRequired() ? modeOf('email') : 'off'}.`);
  return lines;
}
