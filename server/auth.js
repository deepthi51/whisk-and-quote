import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { get, run, now } from './db.js';
import { unauthorized, forbidden } from './lib/app.js';

const scrypt = promisify(crypto.scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;
const SESSION_DAYS = 14;
const DEVICE_DAYS = 365;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const [alg, n, r, p, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
  });
  return crypto.timingSafeEqual(expected, actual);
}

let dummyHash;
/** Burn the same time as a real check so login timing does not reveal which emails exist. */
export async function fakeVerify(password) {
  dummyHash ||= await hashPassword('not-a-real-password-1');
  await verifyPassword(password, dummyHash);
}

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

export function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  run('INSERT INTO sessions(token_hash, user_id, expires_at, created_at, user_agent) VALUES (?,?,?,?,?)',
    sha(token), userId, expires, now(), String(req.headers['user-agent'] || '').slice(0, 200));
  run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), userId);
  res.setCookie('sid', token, { maxAge: SESSION_DAYS * 86400 });
  if (!isKnownDevice(req, userId)) {
    const device = crypto.randomBytes(32).toString('base64url');
    run('INSERT INTO known_devices(token_hash, user_id, created_at) VALUES (?,?,?)', sha(device), userId, now());
    res.setCookie('device', device, { maxAge: DEVICE_DAYS * 86400 });
  }
}

/** Has this browser signed in to this account before? */
export function isKnownDevice(req, userId) {
  const t = req.cookies.device;
  return !!t && !!get('SELECT 1 FROM known_devices WHERE token_hash = ? AND user_id = ? AND created_at > ?',
    sha(t), userId, new Date(Date.now() - DEVICE_DAYS * 86400_000).toISOString());
}

export function endSession(req, res) {
  const t = req.cookies.sid;
  if (t) run('DELETE FROM sessions WHERE token_hash = ?', sha(t));
  res.setCookie('sid', '', { maxAge: 0 });
}

export function endAllSessions(userId) {
  run('DELETE FROM sessions WHERE user_id = ?', userId);
  run('DELETE FROM known_devices WHERE user_id = ?', userId);
}

/** Global middleware: attaches req.user when the session cookie is valid. */
export function loadSession(req) {
  req.user = null;
  const t = req.cookies.sid;
  if (!t) return;
  const row = get(
    `SELECT u.id, u.role, u.name, u.email, u.phone, u.status, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`, sha(t));
  if (!row) return;
  if (row.expires_at < now()) { run('DELETE FROM sessions WHERE token_hash = ?', sha(t)); return; }
  if (row.status !== 'active') return;
  req.user = { id: row.id, role: row.role, name: row.name, email: row.email, phone: row.phone };
}

export const requireAuth = (req) => { if (!req.user) throw unauthorized(); };
export const requireRole = (...roles) => (req) => {
  if (!req.user) throw unauthorized();
  if (!roles.includes(req.user.role)) throw forbidden();
};

/** Loads the bakery row owned by the signed-in bakery user into req.bakery. */
export const requireBakery = (req) => {
  requireRole('bakery')(req);
  const b = get('SELECT * FROM bakeries WHERE user_id = ?', req.user.id);
  if (!b) throw forbidden('No bakery profile found for this account.');
  req.bakery = b;
};
/** Like requireBakery but also requires admin approval, for actions that touch customer requests. */
export const requireApprovedBakery = (req) => {
  requireBakery(req);
  if (req.bakery.status !== 'approved') {
    throw forbidden(req.bakery.status === 'pending'
      ? 'Your bakery is awaiting verification. You can quote as soon as it is approved.'
      : 'Your bakery account is not active. Please contact support.');
  }
};
