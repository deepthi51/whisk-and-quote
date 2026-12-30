import dotenv from 'dotenv';
dotenv.config();
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createApp, rateLimit } from './lib/app.js';
import { get, run, now, setting } from './db.js';
import { loadSession, hashPassword } from './auth.js';
import { paymentsConfigured, paymentsStartupReport } from './payments.js';
import { courierConfigured, courierStartupReport } from './courier.js';
import { startJobs } from './jobs.js';
import { otpStartupReport } from './otp.js';
import { emailCheckMode } from './emailcheck.js';
import { whatsappStartupReport } from './whatsapp.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import customerRoutes from './routes/customer.js';
import bakeryRoutes from './routes/bakery.js';
import orderRoutes from './routes/orders.js';
import adminRoutes from './routes/admin.js';
import { privacyPage } from './privacy.js';
import whatsappRoutes from './routes/whatsapp.js';
import { verifyPassword, endAllSessions } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const razor = paymentsConfigured();
const csp = [
  "default-src 'self'",
  `script-src 'self'${razor ? ' https://checkout.razorpay.com' : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  `img-src 'self' data: blob:${courierConfigured() ? ' https://tile.openstreetmap.org' : ''}` /* the tracking map */,
  `connect-src 'self'${razor ? ' https://lumberjack.razorpay.com https://api.razorpay.com' : ''}`,
  razor ? "frame-src https://api.razorpay.com https://checkout.razorpay.com" : "frame-src 'none'",
  "object-src 'none'", "base-uri 'self'", `form-action 'self'${razor ? ' https://api.razorpay.com' : ''}`, "frame-ancestors 'none'",
].join('; ');

const app = createApp({
  publicDir: path.resolve(__dirname, '..', 'public'),
  csp,
  secureCookies: process.env.COOKIE_SECURE === 'true',
  paymentPopups: razor,
});

const apiLimit = rateLimit({ windowMs: 60_000, max: 600 });
app.use((req) => { apiLimit(req); });
app.use(loadSession);

authRoutes(app);
publicRoutes(app);
customerRoutes(app);
bakeryRoutes(app);
orderRoutes(app);
adminRoutes(app);
whatsappRoutes(app);
app.page('/privacy', privacyPage);

// Remembers (as a hash) which ADMIN_PASSWORD was last applied. A restart then only touches the admin's password when the
// variable itself has changed, so a password changed on the site lasts, and changing the variable still works as a reset.
const APPLIED = 'admin_password_applied';
const rememberApplied = (hash) => run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', APPLIED, hash);

async function ensureAdmin() {
  const existing = get("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
  if (existing) {
    if (process.env.ADMIN_PASSWORD) {
      const mail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
      // Someone may already have signed up as a customer or bakery with the new address. Keep the old one, don't crash.
      if (mail && get('SELECT 1 FROM users WHERE email = ? AND id != ?', mail, existing.id)) console.error(`  WARNING: ADMIN_EMAIL was not changed: ${mail} already belongs to another account on this site.`);
      else if (mail) run('UPDATE users SET email = ? WHERE id = ?', mail, existing.id);
      const applied = setting(APPLIED);
      if (applied && await verifyPassword(process.env.ADMIN_PASSWORD, applied)) return;
      const hash = await hashPassword(process.env.ADMIN_PASSWORD);
      run('UPDATE users SET password_hash = ? WHERE id = ?', hash, existing.id);
      rememberApplied(hash);
      endAllSessions(existing.id);
      console.log('  Administrator password updated from ADMIN_PASSWORD.');
    }
    return;
  }
  const email = (process.env.ADMIN_EMAIL || 'admin@whiskandquote.local').trim().toLowerCase();
  const generated = !process.env.ADMIN_PASSWORD;
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url') + '7a';
  const hash = await hashPassword(password);
  run("INSERT INTO users(role, name, email, phone, password_hash, created_at) VALUES ('admin','Administrator',?,NULL,?,?)",
    email, hash, now());
  if (!generated) rememberApplied(hash);
  console.log('\n  First run: administrator account created');
  console.log(`    email:    ${email}`);
  console.log(generated ? `    password: ${password}   (generated: shown once, change it after signing in)\n` : '    password: (from ADMIN_PASSWORD)\n');
}

export async function start() {
  await ensureAdmin();
  if (process.env.DEMO_MODE === 'true') {
    const { seedDemoData, DEMO_PASSWORD } = await import('./demo.js');
    if (await seedDemoData()) {
      console.log('  DEMO MODE: sample bakeries and reviews created (all labelled "Demo").');
      console.log(`    demo customer: demo-customer@demo.invalid / ${DEMO_PASSWORD}`);
      console.log(`    demo bakery:   demo-sugar-loft@demo.invalid / ${DEMO_PASSWORD}\n`);
    }
  }
  startJobs();
  for (const l of otpStartupReport()) console.log('  ' + l);
  console.log(`  Email address checking: ${emailCheckMode()}`);
  console.log('  ' + whatsappStartupReport());
  console.log('  ' + paymentsStartupReport());
  console.log('  ' + courierStartupReport());
  if (process.env.NODE_ENV === 'production' && process.env.DEMO_MODE === 'true') console.log('  WARNING: DEMO_MODE is on in production. Sample data is visible to everyone.');
  await app.listen(PORT, HOST);
  console.log(`Whisk & Quote listening on http://localhost:${app.server.address().port}  ${process.env.DEMO_MODE === 'true' ? '[DEMO MODE]' : ''}`);
  return app.server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((e) => { console.error(e); process.exit(1); });
}
