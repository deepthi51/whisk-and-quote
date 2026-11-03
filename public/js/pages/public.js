import { bindEmailCheck, otpHtml, bindOtp, otpValues } from '../ui.js';
import { h, raw, state, GET, POST, $, $$, go, mount, imgUrl, money, stars, demoBadge, fmtDate, ago, submitting, val, checked, homeFor, updateNav, toast, cap, esc } from '../core.js';

const heroCake = `<svg class="cake" viewBox="0 0 300 300" aria-hidden="true"><ellipse cx="150" cy="268" rx="124" ry="16" fill="#2A1A24" opacity=".14"/><rect x="40" y="170" width="220" height="90" rx="16" fill="#B5214F"/><rect x="62" y="104" width="176" height="76" rx="14" fill="#F6E7B0"/><rect x="90" y="52" width="120" height="62" rx="12" fill="#E4EEDB" stroke="#3F6B49" stroke-width="3"/>
<path d="M40 190q12 26 24 0t24 0 24 0 24 0 24 0 24 0 24 0 24 0 24 0" fill="#FFF" opacity=".9"/><circle cx="150" cy="40" r="11" fill="#B5214F"/><path d="M150 29c-1-10 7-16 15-16" stroke="#3F6B49" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="112" cy="140" r="6" fill="#B5214F"/><circle cx="150" cy="144" r="6" fill="#B5214F"/><circle cx="188" cy="140" r="6" fill="#B5214F"/></svg>`;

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
    const cta = state.me?.role === 'bakery' ? '#/bakery/dashboard' : '#/request/new';
    return { html: h`
    <section class="hero"><div class="hero-in">
      <div>
        <h1>Show us the cake. Bakeries send the quotes.</h1>
        <p class="lead">Upload one photo of the cake you imagine. Local bakeries and home bakers who can make it reply with a price, so you compare and book without chasing anyone on WhatsApp.</p>
        <div class="cta"><a class="btn primary" href="${cta}">${state.me?.role === 'bakery' ? 'Open your dashboard' : 'Get cake quotes'}</a>
        <a class="btn" href="#/bakery/register">I bake cakes</a></div>
        <p class="small muted">Free for customers. Your phone number and address stay hidden until you book.</p>
      </div>
      <div class="fan" aria-hidden="true">${raw(heroCake)}
        <div class="qcard"><b>Quote from a home baker</b><span class="p">Illustration</span><br><small>Prices here are an example of the layout, not real quotes</small></div>
        <div class="qcard"><b>Design can be made</b><span class="p">Price + delivery</span><br><small>Every quote shows the full total</small></div>
        <div class="qcard"><b>Ready in 24 h</b><span class="p">Valid for 24 h</span><br><small>Pick on price, rating or timing</small></div>
      </div></div></section>
    <section class="page"><div class="section"><h2>How it works</h2>
      <ol class="steps">
        <li><h3>Upload a photo</h3><p>Add a picture and a few details: flavour, size, date, area and budget.</p></li>
        <li><h3>We pick the right bakeries</h3><p>Only bakeries that serve your area, make that kind of cake and are free that day get your request.</p></li>
        <li><h3>Compare quotations</h3><p>See the final price, delivery charge, total, preparation time and ratings side by side.</p></li>
        <li><h3>Book the one you like</h3><p>Accept a quotation and confirm your details. Then track your order.</p></li>
      </ol></div>
      <div class="section"><div class="grid g2">
        <div class="card"><h3>For customers</h3><p>No more messaging ten bakeries. Bakeries tell you honestly whether they can match your design, and what it will cost.</p><a class="btn sm" href="#/request/new">Start a request</a></div>
        <div class="card tint"><h3>For bakeries and home bakers</h3><p>Receive requests that fit what you make, where you deliver and the days you’re free. Quote only the ones you want. Free during the pilot.</p><a class="btn sm dark" href="#/bakery/register">Register your bakery</a></div>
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
        <label class="sr" for="cat">Category</label><select id="cat" name="category" style="max-width:220px"><option value="">All cake types</option>${state.config.categories.map((c) => h`<option ${query.category === c ? 'selected' : ''}>${c}</option>`)}</select>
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
        <a class="btn primary" href="#/request/new">Request a quote</a></div>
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
    return { html: h`<section class="page narrow"><h1>Sign in</h1>
      <form id="f" class="card" novalidate><p class="form-alert" hidden role="alert"></p>
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
        <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn primary block" type="submit">Sign in</button></form>
      <p class="center" style="margin-top:1rem">New here? <a href="#/register">Create a customer account</a> or <a href="#/bakery/register">register your bakery</a>.</p>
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
      <p class="center" style="margin-top:1rem">Already registered? <a href="#/login">Sign in</a></p></section>`,
    setup: (app) => { bindOtp(app); bindEmailCheck(app); $('#f', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.target;
      submitting(f, async () => { const r = await POST('/api/auth/register', { ...otpValues(f), name: val(f, 'name'), email: val(f, 'email'), phone: val(f, 'phone'), password: f.elements.password.value, accept_terms: checked(f, 'accept_terms') }); await afterAuth(r, query.next); }); }); } };
  }, { title: 'Create account' });
}

async function afterAuth(r, next) {
  state.me = r.user; state.bakery = r.bakery || null;
  updateNav();
  toast(`Welcome, ${r.user.name.split(' ')[0]}.`);
  go(next && next.startsWith('#/') ? next : homeFor(r.user.role));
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
