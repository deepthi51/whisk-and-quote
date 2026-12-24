import { bindEmailCheck, otpHtml, bindOtp, otpValues } from '../ui.js';
import { heroStory } from '../hero-story.js';
import { h, raw, state, GET, POST, $, $$, go, mount, imgUrl, money, stars, demoBadge, fmtDate, ago, submitting, val, checked, homeFor, updateNav, toast, cap, esc } from '../core.js';


function bakeryCard(b) {
  const imgs = b.images || [];
  const pics = imgs.length >= 3 ? h`<div class="pics">${imgs.slice(0, 3).map((i) => h`<img src="${imgUrl(i.file_id)}" alt="" loading="lazy">`)}</div>`
    : imgs.length ? h`<div class="pics one"><img src="${imgUrl(imgs[0].file_id)}" alt="" loading="lazy"></div>`
      : h`<div class="pics one"><div class="none">No photos yet</div></div>`;
  const s = b.stats;
  return h`<a class="card bk" href="#/bakeries/${b.id}">${pics}<div class="body">
    <div class="row between"><h3>${b.name}</h3><span class="row" style="gap:.3rem">${b.promoted ? h`<span class="badge promo">Promoted</span>` : ''}${demoBadge(b.is_demo)}</span></div>
    <div class="meta">${b.type === 'home' ? 'Home baker' : 'Bakery shop'} · ${b.city}</div>
    <div class="row" style="margin:.4rem 0">${s.review_count ? h`${stars(s.avg_rating)} <span class="meta">${s.avg_rating} (${s.review_count} review${s.review_count === 1 ? '' : 's'})</span>` : h`<span class="badge">New on the platform</span>`}</div>
    <div class="tags">${(b.categories || []).slice(0, 3).map((c) => h`<span class="badge">${c}</span>`)}</div>
    ${b.price_from_per_kg ? h`<p class="meta" style="margin:.6rem 0 0">Cakes from about ${money(b.price_from_per_kg)}/kg (guide only; final price is in the quotation)</p>` : ''}
  </div></a>`;
}

export function registerPublic(route) {
  route('/', async () => {
    const role = state.me?.role;
    const [cta, ctaText] = role === 'bakery' ? ['#/bakery/dashboard', 'Open your dashboard'] : role === 'admin' ? ['#/admin', 'Open admin'] : ['#/request/new', 'Get cake quotes'];
    return { html: h`
    <section class="hero"><div class="hero-in">
      <div>
        <h1>Show us the cake. Bakeries send the quotes.</h1>
        <p class="lead">Upload one photo of the cake, cupcakes or brownies you imagine. Local bakeries and home bakers who can make it reply with a price, so you compare and book without chasing anyone on WhatsApp.</p>
        <div class="cta"><a class="btn primary" href="${cta}">${ctaText}</a>
        ${role ? '' : h`<a class="btn" href="#/bakery/register">I bake cakes</a>`}</div>
        <p class="small muted">Free for customers. Your phone number and address stay hidden until you book.</p>
      </div>
      ${raw(heroStory)}
      </div></section>
    <section class="page"><div class="section"><h2>How it works</h2>
      <ol class="steps">
        <li><h3>Upload a photo</h3><p>Add a picture and a few details: flavour, size, date, area and budget.</p></li>
        <li><h3>We pick the right bakeries</h3><p>Only bakeries that serve your area, make that kind of cake and are free that day get your request.</p></li>
        <li><h3>Compare quotations</h3><p>See the final price, delivery charge, total, preparation time and ratings side by side.</p></li>
        <li><h3>Book the one you like</h3><p>Accept a quotation and confirm your details. Then track your order.</p></li>
      </ol></div>
      <div class="section"><div class="grid g2">
        <div class="card"><h3>For customers</h3><p>No more messaging ten bakeries. Bakeries tell you honestly whether they can match your design, and what it will cost.</p><a class="btn sm" href="#/request/new">Start a request</a></div>
        <div class="card tint"><h3>For bakeries and home bakers</h3><p>Receive requests that fit what you make, the areas you serve and the days you’re free. Quote only the ones you want. Free during the pilot.</p><a class="btn sm dark" href="#/bakery/register">Register your bakery</a></div>
      </div></div>
      <div class="section" id="featured"></div></section>`,
    setup: async () => {
      try {
        const list = (await GET('/api/bakeries')).slice(0, 3);
        if (list.length) $('#featured').innerHTML = h`<div class="page-head"><h2>Bakeries on the platform</h2><a href="#/bakeries">See all</a></div><div class="grid g3">${list.map(bakeryCard)}</div>`.s;
      } catch { /* optional */ }
    } };
  }, { title: 'Custom cakes, quoted by local bakeries' });

  route('/bakeries', async ({ query }) => {
    const qs = new URLSearchParams();
    if (query.q) qs.set('q', query.q);
    if (query.category) qs.set('category', query.category);
    const list = await GET('/api/bakeries?' + qs);
    return { html: h`<section class="page"><div class="page-head"><h1>Bakeries</h1></div>
      <form id="filter" class="row" style="margin-bottom:1.2rem" role="search"><label class="sr" for="q">Search bakeries</label><input id="q" type="text" name="q" placeholder="Search by name" value="${query.q || ''}" style="max-width:280px">
        <label class="sr" for="cat">Category</label><select id="cat" name="category" style="max-width:220px"><option value="">Cakes &amp; all bakes</option>${state.config.categories.map((c) => h`<option ${query.category === c ? 'selected' : ''}>${c}</option>`)}</select>
        <button class="btn dark sm" type="submit">Search</button></form>
      ${list.length ? h`<div class="grid g3">${list.map(bakeryCard)}</div>` : h`<div class="empty"><h2>No bakeries match yet</h2><p>Bakeries appear here once they've registered and been verified. Know a baker? Invite them to join.</p><a class="btn" href="#/bakery/register">Register a bakery</a></div>`}</section>`,
    setup: (app) => $('#filter', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; go(`#/bakeries?q=${encodeURIComponent(val(f, 'q'))}&category=${encodeURIComponent(val(f, 'category'))}`); }) };
  }, { title: 'Bakeries' });

  route('/bakeries/:id', async ({ params }) => {
    const b = await GET(`/api/bakeries/${params.id}`);
    const s = b.stats;
    const days = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
    const rb = b.rating_breakdown; const total = s.review_count || 1;
    return { html: h`<section class="page">
      <p><a href="#/bakeries">← All bakeries</a></p>
      <div class="page-head"><div><h1>${b.name}</h1><div class="row"><span class="badge good">Verified</span>${b.promoted ? h`<span class="badge promo">Promoted</span>` : ''}${demoBadge(b.is_demo)}<span class="meta">${b.type === 'home' ? 'Home baker' : 'Bakery shop'} · ${b.city}</span></div></div>
        ${!state.me || state.me.role === 'customer' ? h`<a class="btn primary" href="#/request/new">Get quotes</a>` : ''}</div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));align-items:start">
        <div class="stack">
          <div class="card"><h2>About</h2><p>${b.description || 'This bakery hasn’t added a description yet.'}</p>
            <dl class="kv"><dt>Makes</dt><dd>${b.categories.join(', ') || '—'}</dd><dt>Flavours</dt><dd>${b.flavors.join(', ') || '—'}</dd>
              <dt>Egg options</dt><dd>${[b.offers_egg && 'With egg', b.offers_eggless && 'Eggless'].filter(Boolean).join(' and ')}</dd>
              <dt>Smallest cake</dt><dd>${b.min_weight_kg} kg${b.min_order_amount ? `, minimum order ${money(b.min_order_amount)}` : ''}</dd>
              <dt>Notice needed</dt><dd>${b.lead_time_hours} hours</dd>
              <dt>Fulfilment</dt><dd>${[b.offers_delivery && 'Delivery', b.offers_pickup && 'Pickup'].filter(Boolean).join(' and ')}</dd>
              <dt>Serves</dt><dd>${b.areas.join(', ')}</dd>${b.address ? h`<dt>Shop address</dt><dd>${b.address}</dd>` : ''}</dl>
            ${b.price_from_per_kg ? h`<p class="note-box info" style="margin-top:1rem">Cakes usually start around ${money(b.price_from_per_kg)} per kg. ${b.pricing_notes || ''} Your final price is in the quotation you receive.</p>` : ''}
            ${b.delivery_notes ? h`<p class="small muted">${b.delivery_notes}</p>` : ''}</div>
          <div class="card"><h2>Opening hours</h2><dl class="kv">${Object.entries(days).map(([k, l]) => h`<dt>${l}</dt><dd>${b.hours[k]?.closed ? 'Closed' : `${b.hours[k]?.open || '09:00'} – ${b.hours[k]?.close || '20:00'}`}</dd>`)}</dl></div>
        </div>
        <div class="stack">
          <div class="card"><h2>Ratings</h2>${s.review_count ? h`<div class="row"><b style="font:700 2rem var(--f-display)">${s.avg_rating}</b>${stars(s.avg_rating, 'lg')}<span class="meta">${s.review_count} review${s.review_count === 1 ? '' : 's'}</span></div>
              ${[5, 4, 3, 2, 1].map((n) => h`<div class="rate-row"><span>${n} ★</span><span class="rate-bar"><i style="width:${(rb[n] / total) * 100}%"></i></span><span>${rb[n]}</span></div>`)}
              <p class="small muted" style="margin-top:.6rem">${s.completed_orders} order${s.completed_orders === 1 ? '' : 's'} completed through this platform.</p>`
    : h`<p class="muted">No reviews yet. Ratings appear after customers complete orders.</p>`}<a href="#/bakeries/${b.id}/reviews">Read reviews</a></div>
          <div class="card"><h2>Cake gallery</h2>${b.images.length ? h`<div class="gallery">${b.images.map((i) => h`<img src="${imgUrl(i.file_id)}" alt="${i.caption || 'Cake by ' + b.name}" loading="lazy" data-zoom>`)}</div>` : h`<p class="muted">No photos yet.</p>`}</div>
        </div></div></section>`, setup: (app) => app.addEventListener('click', zoom) };
  }, { title: 'Bakery profile' });

  route('/bakeries/:id/reviews', async ({ params }) => {
    const d = await GET(`/api/bakeries/${params.id}/reviews`);
    return { html: h`<section class="page mid"><p><a href="#/bakeries/${d.bakery.id}">← ${d.bakery.name}</a></p><h1>Reviews for ${d.bakery.name}</h1>
      ${d.stats.review_count ? h`<div class="row" style="margin-bottom:1rem">${stars(d.stats.avg_rating, 'lg')}<b>${d.stats.avg_rating}</b><span class="meta">from ${d.stats.review_count} review${d.stats.review_count === 1 ? '' : 's'}${d.stats.avg_design ? ` · design match ${d.stats.avg_design}` : ''}${d.stats.avg_punctuality ? ` · punctuality ${d.stats.avg_punctuality}` : ''}</span></div>` : ''}
      ${d.reviews.length ? h`<div class="stack">${d.reviews.map((r) => h`<article class="card flat"><div class="row between"><div>${stars(r.rating)} <b>${r.title || ''}</b></div><span class="meta">${demoBadge(r.is_demo)} ${fmtDate(r.created_at)}</span></div>
          ${r.body ? h`<p>${r.body}</p>` : ''}<p class="meta" style="margin:0">${r.reviewer}, verified order</p>
          ${r.reply ? h`<div class="note-box" style="margin-top:.7rem"><b>Reply from the bakery</b><br>${r.reply}</div>` : ''}</article>`)}</div>`
    : h`<div class="empty"><h2>No reviews yet</h2><p>Only customers who completed an order can leave a review.</p></div>`}</section>` };
  }, { title: 'Reviews' });

  // ---- Auth ----
  route('/login', ({ query }) => {
    if (state.me) return go(homeFor(state.me.role));
    const forRequest = query.next?.startsWith('#/request/new');
    return { html: h`<section class="page narrow"><h1>${forRequest ? 'Sign in to get quotes' : 'Sign in'}</h1>
      ${forRequest ? h`<div class="note-box action" style="margin-bottom:1rem"><span><b>First time here?</b> Create a free account so bakeries can reply to you.</span><a class="btn primary sm" href="${withNext('#/register', query.next)}">Create free account</a></div>` : ''}
      <form id="f" class="card" novalidate><p class="form-alert" hidden role="alert"></p>
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
        <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn primary block" type="submit">Sign in</button>
        ${state.config.can_reset ? h`<p class="center" style="margin:1rem auto 0"><a href="#/forgot">Forgot your password?</a></p>` : ''}</form>
      <p class="center" style="margin-top:1rem">New here? <a href="${withNext('#/register', query.next)}">Create a customer account</a> or <a href="#/bakery/register">register your bakery</a>.</p>
      ${state.config.demo_mode ? h`<div class="note-box"><b>Demo accounts</b> (password <code>DemoPass123</code>)<br>Customer: demo-customer@demo.invalid<br>Bakery: demo-sugar-loft@demo.invalid</div>` : ''}</section>`,
    setup: (app) => $('#f', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.target;
      submitting(f, async () => { const r = await POST('/api/auth/login', { email: val(f, 'email'), password: f.elements.password.value }); await afterAuth(r, query.next); }); }) };
  }, { title: 'Sign in' });

  route('/register', ({ query }) => {
    if (state.me) return go(homeFor(state.me.role));
    return { html: h`<section class="page narrow"><h1>Create your account</h1><p class="muted">Free for customers. We only share your contact details with the bakery you book.</p>
      <form id="f" class="card" novalidate><p class="form-alert" hidden role="alert"></p>
        <label class="field"><span>Your name</span><input type="text" name="name" autocomplete="name" required></label>
        <div class="two"><label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
        <label class="field"><span>Mobile number</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required></label></div>
        ${otpHtml()}
        <label class="field"><span>Password</span><input name="password" type="password" autocomplete="new-password" required minlength="8"><small class="hint">At least 8 characters, with a letter and a number.</small></label>
        <label class="checkline" data-field="accept_terms"><input type="checkbox" name="accept_terms"><span>I agree to the terms of use and understand that bakeries set their own prices and availability.</span></label>
        <button class="btn primary block" type="submit">Create account</button></form>
      <p class="center" style="margin-top:1rem">Already registered? <a href="${withNext('#/login', query.next)}">Sign in</a></p></section>`,
    setup: (app) => { bindOtp(app); bindEmailCheck(app); $('#f', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.target;
      submitting(f, async () => { const r = await POST('/api/auth/register', { ...otpValues(f), name: val(f, 'name'), email: val(f, 'email'), phone: val(f, 'phone'), password: f.elements.password.value, accept_terms: checked(f, 'accept_terms') }); await afterAuth(r, query.next); }); }); } };
  }, { title: 'Create account' });

  // ---- Forgotten password: ask for a code, then set a new password ----
  route('/forgot', () => {
    if (state.me) return go('#/account');
    return { html: h`<section class="page narrow"><p><a href="#/login">← Sign in</a></p><h1>Forgot your password?</h1>
      <form id="ask" class="card" novalidate><p class="form-alert" hidden role="alert"></p>
        <p class="muted">Enter the email you signed up with. We’ll send you a code to set a new password.</p>
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
        <button class="btn primary block" type="submit">Send code</button></form>
      <form id="set" class="card" novalidate hidden><p class="form-alert" hidden role="alert"></p>
        <p id="sent" role="status"></p>
        <label class="field"><span>6-digit code</span><input name="otp" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required></label>
        <label class="field"><span>New password</span><input name="password" type="password" autocomplete="new-password" required minlength="8"><small class="hint">At least 8 characters, with a letter and a number.</small></label>
        <button class="btn primary block" type="submit">Set new password</button>
        <p class="center small" style="margin:1rem auto 0"><button type="button" class="link" id="again">Use a different email or send a new code</button></p></form></section>`,
    setup: (app) => {
      const ask = $('#ask', app); const set = $('#set', app); let email = '';
      const show = (second) => { ask.hidden = second; set.hidden = !second; };
      ask.addEventListener('submit', (e) => { e.preventDefault(); submitting(ask, async () => {
        const r = await POST('/api/auth/forgot', { email: val(ask, 'email') });
        email = val(ask, 'email'); show(true);
        $('#sent', app).textContent = r.dev_code ? `Test mode: nothing was sent. Your code is ${r.dev_code}.`
          : `If ${email} has an account, we’ve sent a code ${r.via === 'phone' ? 'to its mobile number' : 'to that address'}. It’s valid for 5 minutes.${r.via === 'phone' ? '' : ' Check your spam folder too.'}`;
        set.elements.otp.focus();
      }); });
      $('#again', app).addEventListener('click', () => { show(false); ask.elements.email.focus(); });
      set.addEventListener('submit', (e) => { e.preventDefault(); submitting(set, async () => {
        await afterAuth(await POST('/api/auth/reset', { email, otp: val(set, 'otp'), password: set.elements.password.value }));
      }); });
    } };
  }, { title: 'Forgot password' });

  // ---- Your account ----
  route('/account', () => {
    const me = state.me;
    return { html: h`<section class="page narrow"><h1>Your account</h1><p class="muted">Signed in as ${me.email}</p>
      ${me.role === 'bakery' ? h`<div class="card"><h2>Your details</h2><p style="margin:0">Your name, phone number and bakery details are in your <a href="#/bakery/dashboard?tab=profile">bakery profile</a>.</p></div>`
    : h`<form id="who" class="card" novalidate><h2>Your details</h2><p class="form-alert" hidden role="alert"></p>
        <label class="field"><span>Your name</span><input type="text" name="name" value="${me.name}" autocomplete="name" maxlength="80" required></label>
        <label class="field"><span>Mobile number</span><input type="tel" name="phone" value="${me.phone || ''}" inputmode="tel" autocomplete="tel" required></label>
        <button class="btn primary" type="submit">Save</button></form>`}
      <form id="pw" class="card" novalidate style="margin-top:1rem"><h2>Change password</h2><p class="form-alert" hidden role="alert"></p>
        <label class="field"><span>Current password</span><input type="password" name="current" autocomplete="current-password" required></label>
        <label class="field"><span>New password</span><input type="password" name="next" autocomplete="new-password" required minlength="8"><small class="hint">At least 8 characters, with a letter and a number. This signs you out on your other devices.</small></label>
        <button class="btn primary" type="submit">Change password</button></form></section>`,
    setup: (app) => {
      const who = $('#who', app); const pw = $('#pw', app);
      who?.addEventListener('submit', (e) => { e.preventDefault(); submitting(who, async () => {
        state.me = (await POST('/api/auth/profile', { name: val(who, 'name'), phone: val(who, 'phone') })).user; updateNav(); toast('Saved.'); go('#/account'); }); });
      pw.addEventListener('submit', (e) => { e.preventDefault(); submitting(pw, async () => {
        await POST('/api/auth/password', { current: pw.elements.current.value, next: pw.elements.next.value }); toast('Password changed.'); go('#/account'); }); });
    } };
  }, { roles: ['customer', 'bakery', 'admin'], title: 'Your account' });
}

const withNext = (hash, next) => (next ? `${hash}?next=${encodeURIComponent(next)}` : hash);

async function afterAuth(r, next) {
  state.me = r.user; state.bakery = r.bakery || null;
  updateNav();
  toast(`Welcome, ${r.user.name.split(' ')[0]}.`);
  const allowed = next?.startsWith('#/') && (r.user.role === 'customer' || !next.startsWith('#/request'));
  go(allowed ? next : homeFor(r.user.role));
}

export function zoom(e) {
  const img = e.target.closest('img[data-zoom]');
  if (!img) return;
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.innerHTML = `<img src="${esc(img.src)}" alt="${esc(img.alt)}">`;
  box.addEventListener('click', () => box.remove());
  document.addEventListener('keydown', function k(ev) { if (ev.key === 'Escape') { box.remove(); document.removeEventListener('keydown', k); } });
  document.body.appendChild(box);
}
export { bakeryCard };
