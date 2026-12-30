import { get, run, now, tx, audit } from '../db.js';
import { rules as r, validate } from '../lib/validate.js';
import { badRequest, conflict, rateLimit, HttpError } from '../lib/app.js';
import { hashPassword, verifyPassword, fakeVerify, startSession, endSession, endAllSessions, requireAuth, isKnownDevice } from '../auth.js';
import { bakeryProfileSchema, checkBakeryProfile } from '../schemas.js';
import { notifyAdmins } from '../util.js';
import { sendOtp, checkOtp, verifyChannel, canSend, sendResetCode, checkResetCode, keyFor } from '../otp.js';
import { checkEmail } from '../emailcheck.js';

async function requireGoodEmail(email) {
  const c = await checkEmail(email);
  if (!c.ok) throw badRequest(c.message, { email: c.message });
}

const loginLimit = rateLimit({ windowMs: 10 * 60_000, max: 12, key: (req) => req.ip });
// Counts guesses at one account from all addresses together. Browsers that signed in before are exempt (loginLimit still
// applies), so a stranger guessing passwords can't lock the real owner out.
const accountLimit = rateLimit({ windowMs: 60 * 60_000, max: 20, key: (email) => email,
  message: 'Too many sign-in attempts for this account. Please try again in an hour, or use a browser you have signed in with before.' });
const registerLimit = rateLimit({ windowMs: 60 * 60_000, max: 15, key: (req) => req.ip });

export function meView(user) {
  if (!user) return { user: null };
  const out = { user: { id: user.id, role: user.role, name: user.name, email: user.email, phone: user.phone } };
  if (user.role === 'bakery') {
    const b = get('SELECT id, name, status, status_reason FROM bakeries WHERE user_id = ?', user.id);
    out.bakery = b || null;
  }
  return out;
}

const accountSchema = {
  name: r.str('Your name', { min: 2, max: 80 }),
  email: r.email(),
  phone: r.phone(),
  password: r.password(),
};

export default function (app) {
  const otpLimit = rateLimit({ windowMs: 60 * 60_000, max: 120, key: (req) => req.ip });
  app.post('/api/auth/otp/send', async (req) => {
    otpLimit(req);
    const body = await req.json();
    if (body.email !== undefined) { const d = validate({ email: r.email() }, body); await requireGoodEmail(d.email); return sendOtp('email', d.email, req.ip); }
    const d = validate({ phone: r.phone() }, body);
    return sendOtp('phone', d.phone, req.ip);
  });

  // Live "is this code right?" feedback while typing. Does not use the code up; registration still has to confirm it.
  app.post('/api/auth/otp/check', async (req) => {
    otpLimit(req);
    const body = await req.json();
    if (body.email !== undefined) { const d = validate({ email: r.email() }, body); checkOtp('email', d.email, body.otp, { consume: false }); }
    else { const d = validate({ phone: r.phone() }, body); checkOtp('phone', d.phone, body.otp, { consume: false }); }
    return { ok: true };
  });

  const checkLimit = rateLimit({ windowMs: 10 * 60_000, max: 60, key: (req) => req.ip });
  app.post('/api/auth/check-email', async (req) => {
    checkLimit(req);
    const body = await req.json();
    const d = validate({ email: r.email() }, body);
    return checkEmail(d.email);
  });

  app.post('/api/auth/register', async (req, res) => {
    registerLimit(req);
    const body = await req.json();
    const d = validate({ ...accountSchema, accept_terms: r.bool() }, body);
    if (!d.accept_terms) throw badRequest('Please accept the terms to continue.', { accept_terms: 'Please accept the terms to continue.' });
    if (get('SELECT 1 FROM users WHERE email = ?', d.email)) throw conflict('An account with this email already exists. Try signing in.');
    await requireGoodEmail(d.email);
    const via = verifyChannel(body);
    if (via) checkOtp(via, via === 'phone' ? d.phone : d.email, body.otp);
    const hash = await hashPassword(d.password);
    const { id } = run('INSERT INTO users(role, name, email, phone, phone_verified, email_verified, password_hash, created_at) VALUES (?,?,?,?,?,?,?,?)',
      'customer', d.name, d.email, d.phone, via === 'phone' ? 1 : 0, via === 'email' ? 1 : 0, hash, now());
    startSession(req, res, id);
    return meView(get('SELECT * FROM users WHERE id = ?', id));
  });

  app.post('/api/auth/register-bakery', async (req, res) => {
    registerLimit(req);
    const body = await req.json();
    const d = validate({ ...accountSchema, ...bakeryProfileSchema, accept_terms: r.bool() }, body);
    if (!d.accept_terms) throw badRequest('Please accept the partner terms to continue.', { accept_terms: 'Please accept the partner terms.' });
    const problem = checkBakeryProfile(d);
    if (problem) throw badRequest(problem.message, problem.fields);
    const city = get('SELECT id FROM cities WHERE id = ? AND active = 1', d.city_id);
    if (!city) throw badRequest('Please choose a valid city.', { city_id: 'Please choose a valid city.' });
    if (get('SELECT 1 FROM users WHERE email = ?', d.email)) throw conflict('An account with this email already exists. Try signing in.');
    await requireGoodEmail(d.email);
    const via = verifyChannel(body);
    if (via) checkOtp(via, via === 'phone' ? d.phone : d.email, body.otp);
    const hash = await hashPassword(d.password);

    const out = tx(() => {
      const u = run('INSERT INTO users(role, name, email, phone, phone_verified, email_verified, password_hash, created_at) VALUES (?,?,?,?,?,?,?,?)',
        'bakery', d.owner_name, d.email, d.phone, via === 'phone' ? 1 : 0, via === 'email' ? 1 : 0, hash, now());
      const b = run(
        `INSERT INTO bakeries(user_id, name, owner_name, phone, email, type, city_id, address, serves_all_city, description,
           categories, flavors, offers_egg, offers_eggless, min_weight_kg, min_order_amount, price_from_per_kg, pricing_notes,
           lead_time_hours, max_orders_per_day, offers_delivery, offers_pickup, delivery_notes, hours, license_no, upi_id, pincode, status, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?)`,
        u.id, d.name, d.owner_name, d.phone, d.email, d.type, d.city_id, d.address, d.serves_all_city, d.description,
        JSON.stringify(d.categories), JSON.stringify(d.flavors), d.offers_egg, d.offers_eggless,
        d.min_weight_kg ?? 0.5, d.min_order_amount ?? 0, d.price_from_per_kg, d.pricing_notes,
        d.lead_time_hours ?? 24, d.max_orders_per_day ?? 5, d.offers_delivery, d.offers_pickup, d.delivery_notes,
        JSON.stringify(d.hours), d.license_no, d.upi_id, d.pincode, now());
      if (!d.serves_all_city) {
        for (const aid of new Set(d.area_ids)) {
          if (get('SELECT 1 FROM areas WHERE id = ? AND city_id = ?', aid, d.city_id)) {
            run('INSERT INTO bakery_areas(bakery_id, area_id) VALUES (?,?)', b.id, aid);
          }
        }
      }
      audit(u.id, 'bakery.register', 'bakery', b.id);
      return u.id;
    });
    notifyAdmins('bakery_pending', 'New bakery awaiting verification', `${d.name} has registered.`, '#/admin/bakeries');
    startSession(req, res, out);
    return meView(get('SELECT * FROM users WHERE id = ?', out));
  });

  app.post('/api/auth/login', async (req, res) => {
    loginLimit(req);
    const d = validate({ email: r.email(), password: (v) => { if (typeof v !== 'string' || !v) throw new Error('Password is required.'); return v; } }, await req.json());
    const user = get('SELECT * FROM users WHERE email = ?', d.email);
    const known = !!user && isKnownDevice(req, user.id);
    if (!known) accountLimit(d.email); // before the slow check, so parallel guesses are counted too
    const generic = new HttpError(401, 'That email and password do not match.');
    if (!user) { await fakeVerify(d.password); throw generic; }
    if (!(await verifyPassword(d.password, user.password_hash))) throw generic;
    if (!known) accountLimit.reset(d.email);
    if (user.status !== 'active') throw new HttpError(403, 'This account has been suspended. Please contact support.');
    startSession(req, res, user.id);
    return meView(user);
  });

  // Forgotten password: a code goes to the account's email (or its verified phone if only text messages are set up).
  app.post('/api/auth/forgot', async (req) => {
    otpLimit(req);
    const { email } = validate({ email: r.email() }, await req.json());
    if (!canSend('email') && !canSend('phone')) throw badRequest('We can’t send codes right now. Please contact us to reset your password.');
    const via = canSend('email') ? 'email' : 'phone';
    const user = get("SELECT * FROM users WHERE email = ? AND status = 'active'", email);
    // The same answer whether or not the account exists.
    const sent = user && (via === 'email' || user.phone_verified) ? await sendResetCode(via, via === 'email' ? user.email : user.phone, user.email, req.ip) : null;
    return { sent: true, via, dev_code: sent?.dev_code };
  });

  app.post('/api/auth/reset', async (req, res) => {
    otpLimit(req);
    const body = await req.json();
    const d = validate({ email: r.email(), password: r.password('New password') }, body);
    checkResetCode(d.email, body.otp);
    const user = get("SELECT * FROM users WHERE email = ? AND status = 'active'", d.email);
    if (!user) throw badRequest('That code is not correct.', { otp: 'That code is not correct.' });
    run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(d.password), user.id);
    endAllSessions(user.id);
    accountLimit.reset(d.email);
    startSession(req, res, user.id);
    audit(user.id, 'account.password_reset', 'user', user.id);
    return meView(user);
  });

  app.post('/api/auth/logout', (req, res) => { endSession(req, res); return { ok: true }; });

  app.get('/api/auth/me', (req) => meView(req.user));

  app.post('/api/auth/password', requireAuth, async (req, res) => {
    const d = validate({ current: (v) => { if (!v) throw new Error('Enter your current password.'); return v; }, next: r.password('New password') }, await req.json());
    const user = get('SELECT * FROM users WHERE id = ?', req.user.id);
    if (!(await verifyPassword(d.current, user.password_hash))) throw badRequest('Your current password is incorrect.', { current: 'Incorrect password.' });
    run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(d.next), req.user.id);
    endAllSessions(req.user.id);
    startSession(req, res, req.user.id);
    return { ok: true };
  });

  app.post('/api/auth/profile', requireAuth, async (req) => {
    const d = validate({ name: r.str('Name', { min: 2, max: 80 }), phone: r.phone() }, await req.json());
    // A new number has not been verified yet.
    const same = keyFor('phone', d.phone) === keyFor('phone', req.user.phone || '');
    run('UPDATE users SET name = ?, phone = ?, phone_verified = CASE WHEN ? THEN phone_verified ELSE 0 END WHERE id = ?', d.name, d.phone, same ? 1 : 0, req.user.id);
    return meView(get('SELECT * FROM users WHERE id = ?', req.user.id));
  });
}
