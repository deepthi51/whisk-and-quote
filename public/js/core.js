// Core helpers: safe templating, API client, state, router, toasts, formatting.

// ---- Safe HTML templating: interpolated values are escaped unless wrapped by h`` themselves ----
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const raw = (s) => new Raw(s);
export function h(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => {
    out += (Array.isArray(v) ? v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('') : v instanceof Raw ? v.s : v === false || v == null ? '' : esc(v)) + strings[i + 1];
  });
  return new Raw(out);
}

// ---- State ----
export const state = { config: null, me: null, bakery: null };
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---- API ----
export class ApiError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields || {}; }
}
export async function api(method, url, body) {
  const opts = { method, headers: { 'X-Requested-With': 'wq', Accept: 'application/json' }, credentials: 'same-origin' };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, opts); } catch { throw new ApiError(0, 'You appear to be offline. Check your connection and try again.'); }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    if (res.status === 401 && state.me) { state.me = null; updateNav(); }
    throw new ApiError(res.status, data?.error || 'Something went wrong. Please try again.', data?.fields);
  }
  return data;
}
export const GET = (u) => api('GET', u);
export const POST = (u, b = {}) => api('POST', u, b);
export const PUT = (u, b = {}) => api('PUT', u, b);
export const DEL = (u) => api('DELETE', u);

// ---- Formatting ----
export const money = (n) => (n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN'));
const dFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDate = (d) => (d ? dFmt.format(new Date(d.length === 10 ? d + 'T00:00:00' : d)) : '');
export function fmtTime(t) {
  if (!t) return '';
  const [hh, mm] = t.split(':').map(Number);
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
}
export const fmtDateTime = (iso) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export function timeLeft(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m} min left`;
  const hrs = Math.floor(m / 60);
  return hrs < 48 ? `${hrs} h left` : `${Math.floor(hrs / 24)} days left`;
}
export const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return fmtDate(iso);
};
export const imgUrl = (id) => `/api/files/${id}`;
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const STATUS_LABEL = {
  pending_booking: 'Awaiting booking', confirmed: 'Confirmed', preparing: 'Being prepared', ready: 'Ready',
  out_for_delivery: 'Out for delivery', delivered: 'Delivered', completed: 'Completed', cancelled: 'Cancelled',
  open: 'Collecting quotes', booking: 'Booking in progress', booked: 'Booked', expired: 'Closed',
};
export const PAY_LABEL = { unpaid: 'Not paid', paid: 'Paid', refund_due: 'Refund due', refunded: 'Refunded' };
export const statusBadge = (s, label) => h`<span class="badge st-${s}">${label || STATUS_LABEL[s] || s}</span>`;
export const stars = (n, size = '') => h`<span class="stars ${size}" role="img" aria-label="${n} out of 5 stars">${[1, 2, 3, 4, 5].map((i) => h`<span class="${i <= Math.round(n) ? 'on' : ''}" aria-hidden="true">★</span>`)}</span>`;
export const demoBadge = (x) => (x ? h`<span class="badge demo" title="Sample data shown in demonstration mode">Demo</span>` : '');
/** "Birthday cake", "Custom cake" or, for other bakes, just "Brownies". */
export const typeName = (type) => (isItem(type) || /cake/i.test(type) ? type : type === 'Other' ? 'Custom cake' : `${type} cake`);
export const areaText = (r) => `${r.area}${r.city ? ', ' + r.city : ''}`;
/** True for baked goods ordered in pieces (brownies, cookies…), as opposed to a cake. */
export const isItem = (type) => (state.config?.items || []).includes(type);
/** "Red velvet, 1.5 kg (15 servings)" for cakes; "Brownies, 12 pieces" for other bakes. */
export const quoteSize = (q, type) => (isItem(type)
  ? `${q.confirmed_flavor}, ${q.confirmed_servings || '?'} pieces`
  : `${q.confirmed_flavor}, ${q.confirmed_weight_kg} kg${q.confirmed_servings ? ` (${q.confirmed_servings} servings)` : ''}`);
export function sizeText(r) {
  const parts = [];
  if (isItem(r.cake_type)) return r.servings ? `${r.servings} pieces` : '';
  if (r.weight_kg) parts.push(`${r.weight_kg} kg`);
  if (r.servings) parts.push(`${r.servings} servings`);
  return parts.join(' · ');
}

// ---- Toasts & dialogs ----
export function toast(msg, kind = 'ok') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 4000);
}
export function dialog({ title, body, confirm = 'Confirm', cancel = 'Cancel', danger = false, input = null }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-back';
    wrap.innerHTML = h`<div class="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-t">
      <h2 id="dlg-t">${title}</h2>${body ? h`<p>${body}</p>` : ''}
      ${input ? h`<label class="field"><span>${input.label}</span><textarea id="dlg-in" rows="3" maxlength="400" placeholder="${input.placeholder || ''}"></textarea></label><p class="err" id="dlg-err" hidden></p>` : ''}
      <div class="row end"><button class="btn ghost" data-r="0">${cancel}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${confirm}</button></div></div>`.s;
    document.body.appendChild(wrap);
    const first = $('#dlg-in', wrap) || $('[data-r="1"]', wrap);
    first.focus();
    const close = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (e.target === wrap) return close(null);
      if (!b) return;
      if (b.dataset.r === '0') return close(null);
      if (input) {
        const v = $('#dlg-in', wrap).value.trim();
        if (input.required && v.length < (input.min || 1)) { const er = $('#dlg-err', wrap); er.textContent = input.error || 'Please fill this in.'; er.hidden = false; return; }
        return close(v);
      }
      close(true);
    });
  });
}

// ---- Forms ----
export function showErrors(form, err) {
  $$('.field-error', form).forEach((n) => n.remove());
  $$('[aria-invalid]', form).forEach((n) => n.removeAttribute('aria-invalid'));
  const top = $('.form-alert', form);
  if (top) { top.hidden = true; }
  if (!(err instanceof ApiError)) { toast('Something went wrong. Please try again.', 'error'); console.error(err); return; }
  let placed = false;
  for (const [name, msg] of Object.entries(err.fields || {})) {
    let input = form.elements[name] || $(`[name="${name}"]`, form) || $(`[data-field="${name}"]`, form);
    if (input && typeof input.closest !== 'function') input = input[0]; // radio group
    if (!input) continue;
    const holder = (input.closest?.('.field') || input.closest?.('[data-field]') || input.parentElement);
    const fold = holder.closest('details'); if (fold) fold.open = true; // don't hide the problem in a closed section
    const p = document.createElement('p');
    p.className = 'field-error';
    p.textContent = msg;
    holder.appendChild(p);
    if (input.setAttribute) input.setAttribute('aria-invalid', 'true');
    if (!placed) { (input.focus && input.focus({ preventScroll: true })); holder.scrollIntoView({ block: 'center', behavior: 'smooth' }); placed = true; }
  }
  if (top) { top.textContent = err.message; top.hidden = false; if (!placed) top.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  else if (!placed) toast(err.message, 'error');
}
export async function submitting(form, fn) {
  const btn = $('button[type=submit]', form);
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'Please wait…'; }
  try { return await fn(); } catch (e) { showErrors(form, e); return undefined; } finally { if (btn) { btn.disabled = false; btn.textContent = label; } }
}
export const val = (form, name) => (form.elements[name]?.value ?? '').trim();
export const checked = (form, name) => !!form.elements[name]?.checked;
export const multi = (form, name) => $$(`[name="${name}"]:checked`, form).map((i) => i.value);

/** Downscale large phone photos in the browser so uploads are fast on mobile networks. */
export async function compressImage(file, maxDim = 1600, quality = 0.85) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}

// ---- Router ----
const routes = [];
export function route(pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-z]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ re, keys, handler, opts });
}
export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
let renderToken = 0;
let cleanup = null;

export function mount(html, setup) {
  // Fresh #app element each time so listeners from the previous page never pile up.
  const old = $('#app');
  const app = old.cloneNode(false);
  old.replaceWith(app);
  app.innerHTML = html.toString();
  app.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  if (setup) setup(app);
  // On a phone the row of tabs is wider than the screen: bring the current one into view.
  const tab = $('.tabs [aria-current=page]', app);
  if (tab) { const bar = tab.parentElement; bar.scrollLeft = tab.offsetLeft - bar.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2; }
}

export async function render() {
  const token = ++renderToken;
  if (cleanup) { cleanup(); cleanup = null; }
  markActiveNav();
  const [pathPart, qs] = (location.hash.slice(1) || '/').split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  for (const r of routes) {
    const m = r.re.exec(pathPart);
    if (!m) continue;
    const params = {};
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    if (r.opts.roles) {
      if (!state.me) return go(`#/login?next=${encodeURIComponent(location.hash)}`);
      if (!r.opts.roles.includes(state.me.role)) { mount(h`<section class="page narrow"><h1>That page isn't for your account</h1><p>You're signed in as a ${state.me.role}. <a href="#/">Go to your home page</a>.</p></section>`); return; }
    }
    document.title = `${r.opts.title || 'Custom cakes'} · ${state.config?.brand || 'Whisk and Quote'}`;
    $('#app').setAttribute('aria-busy', 'true');
    try {
      const out = await r.handler({ params, query, isStale: () => token !== renderToken, onLeave: (fn) => { cleanup = fn; } });
      if (token !== renderToken) return;
      if (out) mount(out.html, out.setup);
    } catch (e) {
      if (token !== renderToken) return;
      if (e instanceof ApiError && e.status === 401) return go(`#/login?next=${encodeURIComponent(location.hash)}`);
      mount(h`<section class="page narrow"><div class="empty"><h1>${e instanceof ApiError && e.status === 404 ? 'We couldn’t find that' : 'This page didn’t load'}</h1><p>${e.message}</p><p><a class="btn" href="#/">Back to home</a></p></div></section>`);
    } finally { $('#app').removeAttribute('aria-busy'); }
    return;
  }
  mount(h`<section class="page narrow"><div class="empty"><h1>Page not found</h1><p><a class="btn" href="#/">Back to home</a></p></div></section>`);
}

// ---- Navigation & notifications ----
export function homeFor(role) {
  return role === 'bakery' ? '#/bakery/dashboard' : role === 'admin' ? '#/admin' : '#/dashboard';
}
// Highlights the menu link for the page being shown. Pages inside a section (a bakery's profile, a request,
// an order) highlight that section's link too.
const NAV_SECTIONS = {
  '#/dashboard': ['#/dashboard', '#/requests/', '#/orders/', '#/checkout/'],
  '#/bakeries': ['#/bakeries'],
  '#/reviews': ['#/reviews'],
  '#/request/new': ['#/request/new'],
  '#/bakery/dashboard': ['#/bakery/dashboard', '#/bakery/requests/', '#/orders/'],
  '#/bakery/register': ['#/bakery/register'],
  '#/admin': ['#/admin'],
  '#/login': ['#/login', '#/register', '#/forgot'],
};
export function markActiveNav() {
  const here = (location.hash || '#/').split('?')[0];
  document.querySelectorAll('#nav-links a, .foot a').forEach((a) => {
    const href = a.getAttribute('href') || '';
    const on = (NAV_SECTIONS[href] || [href]).some((p) => (p.endsWith('/') ? here.startsWith(p) : here === p || here.startsWith(p + '/')));
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}
export function updateNav() {
  const me = state.me;
  const nav = $('#nav-links');
  const links = !me
    ? h`<a href="#/bakeries">Bakeries</a><a href="#/bakery/register">Sell your cakes</a><a href="#/login" class="btn ghost sm">Sign in</a><a href="#/request/new" class="btn primary sm">Get quotes</a>`
    : me.role === 'customer'
      ? h`<a href="#/request/new" class="btn primary sm">New request</a><a href="#/dashboard">My cakes</a><a href="#/bakeries">Bakeries</a><a href="#/reviews">Reviews</a>`
      : me.role === 'bakery'
        ? h`<a href="#/bakery/dashboard">Dashboard</a><a href="#/reviews">Reviews</a>`
        : h`<a href="#/admin">Admin</a>`;
  nav.innerHTML = h`<span class="links">${links}</span>`.s + (me ? h`<span class="acct"><button class="bell" id="bell" aria-label="Notifications"><span aria-hidden="true">🔔</span><span class="dot" id="bell-n" hidden></span></button><a class="who" href="#/account" aria-label="Your account"><i aria-hidden="true">👤</i><span>${me.name.split(' ')[0]}</span></a><button class="btn ghost sm" id="logout">Sign out</button></span>`.s : '');
  $('#logout')?.addEventListener('click', async () => { await POST('/api/auth/logout'); state.me = null; state.bakery = null; updateNav(); go('#/'); toast('You’re signed out.'); });
  $('#bell')?.addEventListener('click', toggleNotifications);
  markActiveNav();
  pollNotifications();
}
let pollTimer;
async function pollNotifications() {
  clearTimeout(pollTimer);
  if (!state.me) return;
  try {
    const n = await GET('/api/notifications');
    const dot = $('#bell-n');
    if (dot) { dot.hidden = !n.unread; dot.textContent = n.unread > 9 ? '9+' : n.unread; }
    state.notes = n;
  } catch { /* ignore */ }
  pollTimer = setTimeout(pollNotifications, 30000);
}
async function toggleNotifications() {
  let panel = $('#notes');
  if (panel) { panel.remove(); return; }
  await pollNotifications();
  const n = state.notes || { items: [] };
  panel = document.createElement('div');
  panel.id = 'notes';
  panel.className = 'notes';
  panel.innerHTML = h`<div class="notes-head"><strong>Notifications</strong><button class="link" id="read-all">Mark all read</button></div>
    ${n.items.length ? n.items.map((i) => h`<a class="note ${i.is_read ? '' : 'unread'}" href="${i.link || '#/'}" data-id="${i.id}"><b>${i.title}</b>${i.body ? h`<span>${i.body}</span>` : ''}<time>${ago(i.created_at)}</time></a>`) : h`<p class="muted pad">Nothing yet. We'll tell you when a bakery responds or an order changes.</p>`}`.s;
  panel.style.top = `${$('.top').getBoundingClientRect().bottom + 4}px`;
  document.body.appendChild(panel);
  const close = () => { panel.remove(); document.removeEventListener('click', outside, true); };
  const outside = (e) => { if (!panel.contains(e.target) && !e.target.closest('#bell')) close(); };
  setTimeout(() => document.addEventListener('click', outside, true));
  $('#read-all', panel).addEventListener('click', async () => { await POST('/api/notifications/read', {}); close(); pollNotifications(); });
  panel.addEventListener('click', async (e) => { const a = e.target.closest('a.note'); if (a) { await POST('/api/notifications/read', { ids: [Number(a.dataset.id)] }); close(); pollNotifications(); } });
}
export const refreshNotifications = pollNotifications;
