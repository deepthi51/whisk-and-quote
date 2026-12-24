// Bakery side: registration, dashboard (requests, orders, earnings, profile, availability) and quoting.
import { ApiError, render, h, state, GET, POST, PUT, DEL, $, $$, go, api, imgUrl, money, demoBadge, fmtDate, fmtTime, fmtDateTime, timeLeft, ago, submitting, val, checked, multi, homeFor, updateNav, toast, dialog, statusBadge, sizeText, isItem, typeName, STATUS_LABEL } from '../core.js';
import { bindEmailCheck, otpHtml, bindOtp, otpValues, chips, options, tabs, uploaderHtml, initUploader, hoursHtml, readHours, areaChips, bindCityAreas, csvList, statusNote, imgs } from '../ui.js';
import { zoom } from './public.js';

const EGG = { egg: 'With egg', eggless: 'Eggless', either: 'Egg or eggless' };
const FUL = { delivery: 'Delivery', pickup: 'Pickup', either: 'Delivery or pickup' };
const num = (f, n) => (val(f, n) === '' ? null : Number(val(f, n)));
const wantedWeight = (r) => (isItem(r.cake_type) ? null : r.weight_kg ?? (r.servings ? r.servings / 10 : null));

/** Shared by registration and the profile tab. */
function profileFields(b = {}) {
  const cfg = state.config;
  const cityId = b.city_id ?? cfg.cities[0]?.id;
  const knownFlavors = (b.flavors || []).filter((f) => cfg.flavors.includes(f));
  const otherFlavors = (b.flavors || []).filter((f) => !cfg.flavors.includes(f)).join(', ');
  return h`
    <div class="two">
      <label class="field"><span>Bakery name</span><input type="text" name="name" value="${b.name || ''}" maxlength="80" required autocomplete="organization"></label>
      <label class="field"><span>Owner name</span><input type="text" name="owner_name" value="${b.owner_name || ''}" maxlength="80" required autocomplete="name"></label>
    </div>
    <div class="two">
      <label class="field"><span>Contact number</span><input type="tel" name="phone" value="${b.phone || ''}" inputmode="tel" required autocomplete="tel"><small class="hint">Shared with a customer only after they book you.</small></label>
      <fieldset class="field" data-field="type"><legend>Bakery type</legend>${chips('type', [['shop', 'Bakery shop'], ['home', 'Home baker']], [b.type || 'shop'], { radio: true })}</fieldset>
    </div>
    <div class="form-sec"><h2>Where you serve</h2><p class="muted small">We arrange the rider for every delivery and send them to your address.</p>
      <div class="two">
        <label class="field"><span>City</span><select name="city_id" required>${options(cfg.cities.map((c) => [c.id, c.name]), cityId)}</select></label>
        <label class="field"><span>Your address</span><textarea name="address" maxlength="300" style="min-height:76px" required>${b.address || ''}</textarea><small class="hint">Home addresses are never shown publicly. Shop addresses are.</small></label>
      </div>
      <label class="field" style="max-width:14rem"><span>Pincode</span><input type="text" name="pincode" value="${b.pincode || ''}" inputmode="numeric" maxlength="6" placeholder="e.g. 500072" autocomplete="postal-code" required><small class="hint">Used to work out the delivery charge.</small></label>
      <label class="checkline" data-field="serves_all_city"><input type="checkbox" name="serves_all_city" ${b.serves_all_city ? 'checked' : ''}><span>I can serve the whole city</span></label>
      <div class="field" id="area-box" data-field="area_ids"><span>Areas you take orders from</span><input type="search" class="chip-search" placeholder="Search areas, e.g. Kondapur" aria-label="Search areas" data-chip-filter="#area-box .chips-holder"><small class="hint" style="margin:-.2rem 0 .5rem">If no bakery in a customer’s area can take an order, we may ask you too. You can always decline.</small><div class="chips-holder area-chips">${areaChips(cityId, b.area_ids || [])}</div></div>
    </div>
    <div class="form-sec"><h2>What you make</h2>
      <fieldset class="field" data-field="categories"><legend>Cakes and other bakes</legend>${chips('categories', cfg.categories, b.categories || [])}</fieldset>
      <fieldset class="field" data-field="flavors"><legend>Flavours</legend><small class="hint" style="margin:-.2rem 0 .5rem">You still get requests for other flavours. Tick your best ones to be listed higher.</small>${chips('flavors', cfg.flavors, knownFlavors)}
        <input type="text" name="other_flavors" value="${otherFlavors}" placeholder="Other flavours, separated by commas" style="margin-top:.5rem" aria-label="Other flavours"></fieldset>
      <fieldset class="field" data-field="offers_egg"><legend>Egg options</legend>
        <label class="checkline"><input type="checkbox" name="offers_egg" ${b.offers_egg ?? true ? 'checked' : ''}><span>I make cakes with egg</span></label>
        <label class="checkline"><input type="checkbox" name="offers_eggless" ${b.offers_eggless ?? true ? 'checked' : ''}><span>I make eggless cakes</span></label></fieldset>
      <label class="field"><span>About your bakery</span><textarea name="description" maxlength="1000" placeholder="Your style, specialities, how long you’ve been baking…">${b.description || ''}</textarea></label>
    </div>
    <div class="form-sec"><h2>Pricing &amp; orders</h2>
      <div class="two three">
        <label class="field"><span>Smallest cake (kg)</span><input type="number" name="min_weight_kg" min="0.25" max="20" step="0.25" value="${b.min_weight_kg ?? 0.5}" inputmode="decimal"></label>
        <label class="field"><span>Minimum order (₹)</span><input type="number" name="min_order_amount" min="0" step="50" value="${b.min_order_amount ?? 0}" inputmode="numeric"></label>
        <label class="field"><span>Starts from (₹ per kg)</span><input type="number" name="price_from_per_kg" min="50" step="10" value="${b.price_from_per_kg ?? ''}" inputmode="numeric"><small class="hint">A guide shown to customers. Never a quotation.</small></label>
      </div>
      <label class="field"><span>Pricing notes</span><textarea name="pricing_notes" maxlength="600" placeholder="e.g. Fondant and sculpted cakes cost extra.">${b.pricing_notes || ''}</textarea></label>
      <div class="two">
        <label class="field"><span>Notice you need (hours)</span><input type="number" name="lead_time_hours" min="2" max="720" value="${b.lead_time_hours ?? 24}" inputmode="numeric"></label>
        <label class="field"><span>Most orders per day</span><input type="number" name="max_orders_per_day" min="1" max="100" value="${b.max_orders_per_day ?? 5}" inputmode="numeric"></label>
      </div>
      <label class="checkline" data-field="offers_pickup"><input type="checkbox" name="offers_pickup" ${b.offers_pickup ?? true ? 'checked' : ''}><span>Customers can also pick up from me</span></label>
      <label class="field"><span>Pickup notes (optional)</span><textarea name="delivery_notes" maxlength="400" placeholder="Timings, parking, how to find you…">${b.delivery_notes || ''}</textarea></label>
    </div>
    <div class="form-sec"><h2>Getting paid</h2>
      <label class="field"><span>Your UPI ID</span><input type="text" name="upi_id" value="${b.upi_id || ''}" maxlength="100" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="name@okaxis"><small class="hint">Customers pay on this website. After each order is completed, we send your money here. Please check it carefully.</small></label>
    </div>
    <div class="form-sec"><h2>Business hours</h2>${hoursHtml(b.hours || {})}</div>
    <div class="form-sec"><h2>Verification</h2>
      <label class="field"><span>FSSAI / licence number (if you have one)</span><input type="text" name="license_no" value="${b.license_no || ''}" maxlength="40"><small class="hint">You can upload licence documents after registering. Our team uses them to verify you.</small></label>
    </div>`;
}

function readProfile(f) {
  return {
    name: val(f, 'name'), owner_name: val(f, 'owner_name'), phone: val(f, 'phone'), type: val(f, 'type') || 'shop',
    city_id: num(f, 'city_id'), address: val(f, 'address'), pincode: val(f, 'pincode'), serves_all_city: checked(f, 'serves_all_city'),
    area_ids: multi(f, 'area_ids').map(Number), description: val(f, 'description') || null,
    categories: multi(f, 'categories'), flavors: [...multi(f, 'flavors'), ...csvList(val(f, 'other_flavors'))],
    offers_egg: checked(f, 'offers_egg'), offers_eggless: checked(f, 'offers_eggless'),
    min_weight_kg: num(f, 'min_weight_kg'), min_order_amount: num(f, 'min_order_amount'), price_from_per_kg: num(f, 'price_from_per_kg'),
    pricing_notes: val(f, 'pricing_notes') || null, lead_time_hours: num(f, 'lead_time_hours'), max_orders_per_day: num(f, 'max_orders_per_day'),
    offers_pickup: checked(f, 'offers_pickup'),
    delivery_notes: val(f, 'delivery_notes') || null, hours: readHours(f), license_no: val(f, 'license_no') || null, upi_id: val(f, 'upi_id') || null,
  };
}

const plural = (n) => `${n} open request${n === 1 ? '' : 's'}`;
/** Tells a bakery which open requests it isn't getting, and what to change. */
const MISSED = {
  area: (m) => `${plural(m.count)} in areas you haven’t ticked: ${m.details.join(', ')}.`,
  type: (m) => `${plural(m.count)} for things you haven’t ticked under “What you make”: ${m.details.join(', ')}.`,
  egg: (m) => `${plural(m.count)} for cakes with egg.`, eggless: (m) => `${plural(m.count)} for eggless cakes.`,
  fulfilment: (m) => `${plural(m.count)} for customers who want to pick up.`,
  notice: (m) => `${plural(m.count)} needed sooner than the notice you ask for.`,
  size: (m) => `${plural(m.count)} smaller than your smallest cake.`, budget: (m) => `${plural(m.count)} below your minimum order.`,
  full: (m) => `${plural(m.count)} on days when you already have your most orders per day.`,
  day_off: (m) => `${plural(m.count)} on dates you marked as unavailable.`, paused: (m) => `${plural(m.count)}, because you have paused new requests.`,
};
const missedHtml = (list) => (list.length ? h`<div class="card flat" style="margin-top:1.2rem"><h3>Requests you’re not getting</h3>
  <ul class="small" style="padding-left:1.2rem;margin:.4rem 0 .8rem">${list.map((m) => h`<li>${MISSED[m.reason](m)}</li>`)}</ul>
  <div class="row">${list.some((m) => !['paused', 'day_off'].includes(m.reason)) ? h`<a class="btn sm" href="#/bakery/dashboard?tab=profile">Change my profile</a>` : ''}${list.some((m) => ['paused', 'day_off'].includes(m.reason)) ? h`<a class="btn sm" href="#/bakery/dashboard?tab=availability">Change my availability</a>` : ''}</div>
  <p class="small muted" style="margin:.6rem 0 0">Once you save a change, open requests that fit appear here straight away.</p></div>` : '');

const CUSTOM = 'custom'; // "Another flavour…" in the quote form
const TABS = [['requests', 'Requests'], ['orders', 'Orders'], ['earnings', 'Earnings'], ['availability', 'Availability'], ['profile', 'Profile & photos']];

export function registerBakery(route) {
  // ---------- Bakery registration ----------
  route('/bakery/register', () => {
    if (state.me?.role === 'bakery') return go('#/bakery/dashboard');
    if (state.me) return { html: h`<section class="page narrow"><div class="empty"><h1>You’re signed in as a ${state.me.role}</h1><p>Sign out first to register a bakery with a new email address.</p></div></section>` };
    if (!state.config.cities.length) return { html: h`<section class="page narrow"><div class="empty"><h1>Registration isn’t open yet</h1><p>No city has been opened for bakeries. Please check back soon.</p></div></section>` };
    return { html: h`<section class="page narrow">
      <h1>Register your bakery</h1>
      <p class="muted">For bakery shops and home bakers. ${state.config.pilot_free ? 'Free during the pilot: no fees to register or quote.' : ''} You only receive requests that match your area, cake types and free dates, and you choose which ones to quote.</p>
      <form id="f" novalidate class="card"><p class="form-alert" hidden role="alert"></p>
        <h2>Your login</h2>
        <div class="two">
          <label class="field"><span>Email</span><input type="email" name="email" autocomplete="email" required></label>
          <label class="field"><span>Password</span><input type="password" name="password" autocomplete="new-password" minlength="8" required><small class="hint">At least 8 characters, with a letter and a number.</small></label>
        </div>
        <div class="form-sec"><h2>Your bakery</h2>${profileFields()}</div>
        ${otpHtml()}
        <label class="checkline" data-field="accept_terms"><input type="checkbox" name="accept_terms"><span>I agree to the partner terms. I will quote honestly and make the cakes I confirm.</span></label>
        <button class="btn primary block" type="submit">Submit for verification</button>
      </form>
      <p class="center" style="margin-top:1rem">Already registered? <a href="#/login">Sign in</a></p></section>`,
    setup: (app) => {
      const f = $('#f', app);
      bindCityAreas(app); bindOtp(app); bindEmailCheck(app);
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        submitting(f, async () => {
          const r = await POST('/api/auth/register-bakery', { ...readProfile(f), ...otpValues(f), email: val(f, 'email'), password: f.elements.password.value, accept_terms: checked(f, 'accept_terms') });
          state.me = r.user; state.bakery = r.bakery || null; updateNav();
          toast('Registration received. Add photos while we verify you.');
          go('#/bakery/dashboard?tab=profile');
        });
      });
    } };
  }, { title: 'Register your bakery' });

  // ---------- Dashboard ----------
  route('/bakery/dashboard', async ({ query, onLeave }) => {
    const tab = TABS.some(([k]) => k === query.tab) ? query.tab : 'requests';
    const me = await GET('/api/bakery/me');
    state.bakery = { ...(state.bakery || {}), id: me.id, name: me.name, status: me.status, status_reason: me.status_reason };
    const head = (extra = '') => h`<div class="page-head"><div><h1>${me.name}</h1><div class="status-line">${statusBadge(me.status === 'approved' ? 'confirmed' : me.status === 'pending' ? 'pending_booking' : 'cancelled', me.status === 'approved' ? 'Verified' : me.status === 'pending' ? 'Awaiting verification' : me.status)}${demoBadge(me.is_demo)}${me.status === 'approved' && !me.accepting_requests ? h`<span class="badge warn">Paused: not receiving requests</span>` : ''}</div></div>${extra}</div>
      ${statusNote(me)}${me.pincode ? '' : h`<p class="note-box" style="margin-bottom:1rem">Please add your pincode in <a href="#/bakery/dashboard?tab=profile">Profile &amp; photos</a>, so customers get the right delivery charge.</p>`}${tabs(TABS.map(([k, l, c]) => [`#/bakery/dashboard?tab=${k}`, l, c]), `#/bakery/dashboard?tab=${tab}`)}`;

    if (tab === 'requests') {
      const [list, missed] = await Promise.all([GET('/api/bakery/requests'), GET('/api/bakery/missed')]);
      const groups = [
        ['new', 'New requests', 'Waiting for your quotation.'], ['quoted', 'Quoted', 'Waiting for the customer to choose.'],
        ['booked', 'Booked', 'The customer chose you.'], ['closed', 'Closed', 'No longer open for quotes.'], ['declined', 'Declined', 'You passed on these.'],
      ];
      const row = (r) => h`<a class="card req" href="#/bakery/requests/${r.id}">${r.images[0] ? h`<img src="${imgUrl(r.images[0])}" alt="" loading="lazy">` : h`<div class="ph"></div>`}
        <div><div class="row between"><h3>${typeName(r.cake_type)} · ${r.flavor}</h3>${r.my_quote ? h`<b>${money(r.my_quote.cake_price)}</b>` : ''}</div>
          <div class="meta">${sizeText(r)}${sizeText(r) ? ' · ' : ''}${EGG[r.egg_pref]} · ${fmtDate(r.delivery_date)} at ${fmtTime(r.delivery_time)} · ${r.area}</div>
          <div class="row" style="margin-top:.4rem">${demoBadge(r.is_demo)}${r.outside_areas && r.bucket === 'new' ? h`<span class="badge warn">Outside your areas</span>` : ''}${r.budget ? h`<span class="badge">Budget ${money(r.budget)}</span>` : ''}<span class="meta">${r.bucket === 'new' ? `Quote by ${fmtDateTime(r.quotes_close_at)}` : `Received ${ago(r.received_at)}`}</span></div></div></a>`;
      return { html: h`<section class="page mid">${head()}
        ${list.length ? groups.map(([k, title, sub]) => { const items = list.filter((r) => r.bucket === k); return items.length ? h`<div class="section" style="padding-top:1rem"><h2>${title} <span class="meta" style="font-family:var(--f-body);font-size:.95rem">${items.length} · ${sub}</span></h2><div class="stack">${items.map(row)}</div></div>` : ''; })
    : h`<div class="empty"><h2>No requests yet</h2><p>${me.status === 'approved' ? 'Requests that match your areas, cake types and free dates will appear here. You’ll be notified when one arrives.' : 'Requests will appear here once your registration is verified.'}</p>${me.status === 'approved' ? '' : h`<a class="btn" href="#/bakery/dashboard?tab=profile">Complete your profile</a>`}</div>`}${missedHtml(missed)}</section>`,
      setup: () => {
        // New requests appear without reloading the page.
        const sig = (x) => JSON.stringify(x.map((r) => [r.id, r.bucket]));
        const timer = setInterval(async () => {
          if (document.hidden) return;
          try { const next = await GET('/api/bakery/requests'); if (sig(next) !== sig(list)) { if (next.length > list.length) toast('A new request just arrived.'); render(); } } catch { /* offline: try again next time */ }
        }, 15000);
        onLeave(() => clearInterval(timer));
      } };
    }

    if (tab === 'orders') {
      const orders = await GET('/api/orders');
      const active = orders.filter((o) => !['completed', 'cancelled'].includes(o.status));
      const past = orders.filter((o) => ['completed', 'cancelled'].includes(o.status));
      const rows = (list) => h`<div class="tbl-wrap"><table class="data"><thead><tr><th>Date</th><th>Cake</th><th>Customer</th><th>You get</th><th>Status</th><th></th></tr></thead><tbody>${list.map((o) => h`<tr><td class="nowrap">${fmtDate(o.delivery_date)}<br><small class="muted">${fmtTime(o.delivery_time)}</small></td><td>${typeName(o.cake_type)} · ${o.flavor}<br><small class="muted">${o.area} · ${o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'}</small></td><td>${o.contact_name || '—'}</td><td>${money(o.bakery_amount)}</td><td>${statusBadge(o.status)} ${demoBadge(o.is_demo)}</td><td><a href="#/orders/${o.id}">Open</a></td></tr>`)}</tbody></table></div>`;
      return { html: h`<section class="page mid">${head()}
        <h2>Upcoming &amp; in progress</h2>${active.length ? rows(active) : h`<div class="empty"><p>No active orders. Orders appear here once a customer accepts your quotation and completes their booking.</p></div>`}
        ${past.length ? h`<h2 style="margin-top:1.6rem">Past orders</h2>${rows(past)}` : ''}</section>` };
    }

    if (tab === 'earnings') {
      const s = await GET('/api/bakery/stats');
      const fn = s.funnel;
      return { html: h`<section class="page mid">${head()}
        <div class="kpis"><div class="kpi"><b>${fn.received}</b><span>Requests received</span></div><div class="kpi"><b>${fn.quoted}</b><span>Quotations sent</span></div><div class="kpi"><b>${fn.won}</b><span>Orders booked</span></div><div class="kpi"><b>${fn.quoted ? Math.round((fn.won / fn.quoted) * 100) + '%' : '—'}</b><span>Quotes that won</span></div></div>
        <div class="kpis" style="margin-top:.75rem"><div class="kpi"><b>${money(s.earnings.earned)}</b><span>Completed orders</span></div><div class="kpi"><b>${money(s.earnings.upcoming)}</b><span>Upcoming (${s.earnings.active} active)</span></div><div class="kpi"><b>${money(s.earnings.commission)}</b><span>Platform fees${state.config.pilot_free ? ' (free pilot)' : ''}</span></div><div class="kpi"><b>${money(s.earnings.net)}</b><span>Net after fees</span></div></div>
        <h2 style="margin-top:1.6rem">By month</h2>
        ${s.monthly.length ? h`<div class="tbl-wrap"><table class="data"><thead><tr><th>Month</th><th>Completed orders</th><th>Total</th></tr></thead><tbody>${s.monthly.map((m) => h`<tr><td>${new Date(m.month + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</td><td>${m.orders}</td><td>${money(m.total)}</td></tr>`)}</tbody></table></div>` : h`<div class="empty"><p>Nothing yet. Completed orders show here.</p></div>`}
        <p style="margin-top:1rem"><a href="#/reviews">See your reviews</a></p>
        <p class="small muted">These figures are calculated from your own orders on this platform. Delivery charges are not included, because they pay for the rider we arrange.</p></section>` };
    }

    if (tab === 'availability') {
      return { html: h`<section class="page narrow">${head()}
        <form id="av" class="card"><p class="form-alert" hidden role="alert"></p>
          <label class="checkline"><input type="checkbox" name="accepting_requests" ${me.accepting_requests ? 'checked' : ''}><span><b>I’m accepting new requests</b><br><small class="muted">Turn this off when you’re on a break. You won’t receive new requests, and existing orders are unaffected.</small></span></label>
          <div class="form-sec"><h2>Days you’re unavailable</h2><p class="muted small">You won’t receive requests for these dates. Orders already booked stay as they are.</p>
            <div class="row"><label class="sr" for="bo">Add a date</label><input type="date" id="bo" style="max-width:200px"><button class="btn sm" type="button" id="add-bo">Add date</button></div>
            <div class="pill-list" id="bo-list" style="margin-top:.8rem"></div></div>
          <button class="btn primary" type="submit" style="margin-top:1rem">Save availability</button></form>
        <p class="small muted" style="margin-top:1rem">You currently accept up to ${me.max_orders_per_day} orders a day. Change this under Profile &amp; photos.</p></section>`,
      setup: (app) => {
        const f = $('#av', app); let days = [...me.blackouts];
        const draw = () => { $('#bo-list', app).innerHTML = days.length ? days.map((d) => h`<span class="badge" style="padding:.4rem .4rem .4rem .7rem">${fmtDate(d)} <button type="button" class="link" data-rm="${d}" aria-label="Remove ${fmtDate(d)}" style="text-decoration:none;margin-left:.3rem">×</button></span>`.s).join('') : h`<span class="muted small">No blocked dates.</span>`; };
        draw();
        $('#add-bo', app).addEventListener('click', () => { const v = $('#bo', app).value; if (v && !days.includes(v)) { days.push(v); days.sort(); draw(); } $('#bo', app).value = ''; });
        $('#bo-list', app).addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { days = days.filter((d) => d !== b.dataset.rm); draw(); } });
        f.addEventListener('submit', (e) => { e.preventDefault(); submitting(f, async () => { await PUT('/api/bakery/availability', { accepting_requests: checked(f, 'accepting_requests'), blackouts: days }); toast('Availability saved.'); go('#/bakery/dashboard?tab=availability'); }); });
      } };
    }

    // profile & photos
    return { html: h`<section class="page mid">${head()}
      <div class="two-col"><div>
        <form id="pf" class="card" novalidate><p class="form-alert" hidden role="alert"></p>${profileFields(me)}<button class="btn primary" type="submit">Save profile</button></form>
      </div><aside class="stack">
        <div class="card"><h2>Cake photos</h2><p class="muted small">Customers see these on your public profile. Show your best work.</p>
          ${me.images.length ? h`<div class="gallery" style="margin-bottom:1rem">${me.images.map((i) => h`<div style="position:relative"><img src="${imgUrl(i.file_id)}" alt="${i.caption || 'Your cake photo'}" data-zoom loading="lazy"><button class="btn danger sm" type="button" data-del-img="${i.id}" style="position:absolute;right:4px;bottom:4px;min-height:30px;padding:.2rem .6rem">Remove</button></div>`)}</div>` : ''}
          <form id="pp">${uploaderHtml('pp', { label: 'Add photos', field: 'images', hint: 'Up to 6 at a time.' })}<button class="btn dark sm" type="submit">Upload photos</button></form>
          <p><a href="#/bakeries/${me.id}" class="small">View my public profile</a>${me.status === 'approved' ? '' : h`<span class="small muted"> (visible once verified)</span>`}</p></div>
        <div class="card"><h2>Verification documents</h2><p class="muted small">FSSAI certificate, shop licence or ID. Only our verification team can see these.</p>
          ${me.documents.length ? h`<ul class="stack" style="list-style:none;padding:0;margin:0 0 1rem">${me.documents.map((d) => h`<li class="row between"><a href="${imgUrl(d.file_id)}" target="_blank" rel="noopener">${d.label}</a><button class="btn ghost sm" type="button" data-del-doc="${d.id}">Remove</button></li>`)}</ul>` : ''}
          <form id="dd"><label class="field"><span>Document name</span><input type="text" name="label" maxlength="80" placeholder="e.g. FSSAI certificate"></label>
            ${uploaderHtml('dd', { label: 'File (photo or PDF)', field: 'documents', accept: 'image/*,application/pdf', multiple: false, cta: 'Tap to choose a file', hint: 'A photo or PDF.' })}<button class="btn dark sm" type="submit">Upload document</button></form></div>
      </aside></div></section>`,
    setup: (app) => {
      app.addEventListener('click', zoom);
      bindCityAreas(app);
      const pf = $('#pf', app);
      pf.addEventListener('submit', (e) => { e.preventDefault(); submitting(pf, async () => { await PUT('/api/bakery/me', readProfile(pf)); toast('Profile saved.'); go('#/bakery/dashboard?tab=profile'); }); });
      const up = initUploader(app, 'pp', { max: 6 });
      const pp = $('#pp', app);
      pp.addEventListener('submit', (e) => { e.preventDefault(); submitting(pp, async () => {
        if (!up.files().length) { toast('Choose at least one photo first.', 'error'); return; }
        const fd = new FormData(); up.files().forEach((x) => fd.append('images', x, x.name));
        await api('POST', '/api/bakery/portfolio', fd); toast('Photos added.'); go('#/bakery/dashboard?tab=profile'); }); });
      const ud = initUploader(app, 'dd', { max: 1 });
      const dd = $('#dd', app);
      dd.addEventListener('submit', (e) => { e.preventDefault(); submitting(dd, async () => {
        if (!ud.files().length) { toast('Choose a file first.', 'error'); return; }
        const fd = new FormData(); fd.append('label', val(dd, 'label')); ud.files().forEach((x) => fd.append('documents', x, x.name));
        await api('POST', '/api/bakery/documents', fd); toast('Document uploaded.'); go('#/bakery/dashboard?tab=profile'); }); });
      app.addEventListener('click', async (e) => {
        const di = e.target.closest('[data-del-img]'); const dc = e.target.closest('[data-del-doc]');
        if (di && await dialog({ title: 'Remove this photo?', confirm: 'Remove', danger: true })) { try { await DEL(`/api/bakery/portfolio/${di.dataset.delImg}`); go('#/bakery/dashboard?tab=profile'); } catch (er) { toast(er.message, 'error'); } }
        if (dc && await dialog({ title: 'Remove this document?', confirm: 'Remove', danger: true })) { try { await DEL(`/api/bakery/documents/${dc.dataset.delDoc}`); go('#/bakery/dashboard?tab=profile'); } catch (er) { toast(er.message, 'error'); } }
      });
    } };
  }, { roles: ['bakery'], title: 'Bakery dashboard' });

  // ---------- Request detail + quotation ----------
  route('/bakery/requests/:id', async ({ params }) => {
    const [d, me] = await Promise.all([GET(`/api/bakery/requests/${params.id}`), GET('/api/bakery/me')]);
    const r = d.request; const q = d.my_quote; const approved = me.status === 'approved';
    const open = (d.bucket === 'new' || d.bucket === 'quoted') && approved;
    const w = wantedWeight(r);
    const baseW = Math.max(w ?? d.defaults.min_weight_kg, d.defaults.min_weight_kg);
    const [main, ...extras] = q?.breakdown?.length ? q.breakdown : [{ label: isItem(r.cake_type) ? r.cake_type : 'Cake', amount: '' }];
    const line = (l) => h`<div class="line"><label class="sr">Item</label><input type="text" data-l="label" value="${l.label}" maxlength="60" placeholder="e.g. Fondant work"><label class="sr">Amount in rupees</label><input type="number" data-l="amount" value="${l.amount}" min="0" step="10" inputmode="numeric" placeholder="₹"><button class="btn ghost sm" type="button" data-rm-line aria-label="Remove line">×</button></div>`;
    const bucketMsg = {
      booked: h`<div class="note-box" style="background:var(--ok-t);border-color:#B7DFC3;color:var(--ok)"><b>The customer booked your quotation.</b> ${d.order ? h`<a href="#/orders/${d.order.id}">Open the order</a>` : ''}</div>`,
      closed: h`<div class="note-box">This request is closed. ${q?.status === 'not_selected' ? 'The customer chose another bakery.' : 'No more quotations can be sent.'}</div>`,
      declined: h`<div class="note-box">You declined this request${d.decline_reason ? `: ${d.decline_reason}` : ''}.</div>`,
    }[d.bucket];
    // Everything the customer already decided is filled in, so a baker normally types only the price.
    // For "Any flavour" we start with the baker's first flavour; the customer's flavour comes first otherwise.
    const anyFlavor = r.flavor === 'Any flavour';
    const own = d.defaults.flavors.filter((x) => x !== 'Other / custom');
    const flavor = q?.confirmed_flavor || (anyFlavor ? own[0] || '' : r.flavor);
    const flavors = [...new Set([flavor, ...own, ...state.config.flavors])].filter((x) => x && x !== 'Other / custom');
    const flavorField = h`<div class="field" data-field="confirmed_flavor"><span id="flavor-l">${anyFlavor ? 'Flavour you’ll make (the customer is happy with any)' : 'Flavour you’ll make'}</span><select id="flavor-pick" aria-labelledby="flavor-l" name="flavor_pick">${options([...flavors, [CUSTOM, 'Another flavour…']], flavor, 'Choose a flavour')}</select>
          <input type="text" name="confirmed_flavor" aria-label="Type the flavour" placeholder="Type the flavour" value="" maxlength="60" style="margin-top:.5rem" hidden></div>`;
    const pieces = q?.confirmed_servings ?? r.servings;
    const weight = q?.confirmed_weight_kg ?? baseW;
    // The baker's usual notice, or less when the order is already closer than that.
    const hoursLeft = (new Date(`${r.delivery_date}T${r.delivery_time}:00+05:30`) - Date.now()) / 3600_000;
    const usual = d.defaults.lead_time_hours;
    const prep = q?.prep_hours ?? (usual <= hoursLeft - 1 ? usual : Math.max(1, Math.floor(hoursLeft / 2)));
    const pickup = q ? q.offers_pickup : d.defaults.offers_pickup || r.fulfilment === 'pickup';
    const changed = !!q && (q.feasibility === 'with_changes' || extras.length > 0 || !!q.notes);
    return { html: h`<section class="page">
      <p><a href="#/bakery/dashboard">← Requests</a></p>
      <div class="page-head"><div><h1>${typeName(r.cake_type)} · ${r.flavor}</h1><div class="status-line">${demoBadge(r.is_demo)}<span class="meta">${sizeText(r)}${sizeText(r) ? ' · ' : ''}${fmtDate(r.delivery_date)} at ${fmtTime(r.delivery_time)} · ${r.area}, ${r.city}</span></div></div>
        ${q?.status === 'submitted' ? h`<span class="badge final">Quotation sent: ${money(q.cake_price)}</span>` : ''}</div>
      ${!approved ? statusNote(me) : ''}${bucketMsg || ''}
      <div class="two-col" style="margin-top:1rem"><div class="stack">
        <div class="card"><h2>The request</h2>${r.images.length ? imgs(r.images, 'refs big') : h`<p class="muted">No reference photo.</p>`}
          <dl class="kv" style="margin-top:1rem"><dt>Egg</dt><dd>${EGG[r.egg_pref]}</dd><dt>Fulfilment</dt><dd>${FUL[r.fulfilment]}</dd>${r.shape ? h`<dt>Shape</dt><dd>${r.shape}</dd>` : ''}<dt>Needed by</dt><dd>${fmtDate(r.delivery_date)} at ${fmtTime(r.delivery_time)}</dd>${r.budget ? h`<dt>Budget</dt><dd>${money(r.budget)}</dd>` : ''}<dt>Quotes close</dt><dd>${fmtDateTime(r.quotes_close_at)}</dd></dl>
          ${r.design_notes ? h`<p style="margin-top:.8rem"><b>Design:</b> ${r.design_notes}</p>` : ''}${r.notes ? h`<p><b>Notes:</b> ${r.notes}</p>` : ''}
          <p class="small muted">The customer’s name, phone number and address are shared only if they book you.</p></div>
        <div class="card"><h2>Questions</h2>
          ${d.messages.length ? h`<div class="msgs" style="margin-bottom:.8rem">${d.messages.map((m) => h`<div class="msg ${m.sender_role === 'bakery' ? 'me' : ''}">${m.body}<small>${m.sender_role === 'bakery' ? 'You' : 'Customer'} · ${ago(m.created_at)}</small></div>`)}</div>` : h`<p class="muted small">Unsure about the design or size? Ask the customer. You don’t need to quote first.</p>`}
          ${open || (approved && d.bucket !== 'declined' && r.status === 'open') ? h`<button class="btn sm" id="ask">Ask the customer a question</button>` : ''}</div>
      </div>
      <div>${open ? h`<form id="qf" class="card" novalidate><h2>${q ? 'Update your price' : 'Send your price'}</h2>
        <p class="form-alert" hidden role="alert"></p>
        <label class="field price-main" data-field="breakdown"><span>Your price for ${[sizeText(r), typeName(r.cake_type).toLowerCase()].filter(Boolean).join(', ')} (₹)</span><input type="number" id="price" min="1" step="1" inputmode="numeric" placeholder="e.g. 1200" value="${main.amount}" required><small class="hint">Only for the ${isItem(r.cake_type) ? 'order' : 'cake'}. We send the rider, and the customer pays for delivery separately.</small></label>
        ${anyFlavor ? flavorField : ''}
        <p class="small muted" id="promise"></p>
        <details class="quote-more" ${changed ? 'open' : ''}><summary>Change something or add a note (optional)</summary><div>
        <fieldset class="field" data-field="feasibility"><legend>Can you make this design?</legend>${chips('feasibility', [['yes', 'Yes, as shown'], ['with_changes', 'Yes, with changes']], [q?.feasibility || 'yes'], { radio: true })}</fieldset>
        <label class="field" id="dn-wrap" data-field="design_note"><span>What would you change?</span><textarea name="design_note" maxlength="600" style="min-height:70px">${q?.design_note || ''}</textarea></label>
        ${anyFlavor ? '' : flavorField}
        ${isItem(r.cake_type) ? h`<label class="field"><span>Number of pieces</span><input type="number" name="confirmed_servings" min="1" max="1000" value="${pieces ?? ''}" inputmode="numeric" required></label>`
    : h`<div class="two"><label class="field"><span>Weight (kg)</span><input type="number" name="confirmed_weight_kg" min="0.25" max="50" step="0.25" value="${weight}" inputmode="decimal" required></label>
          <label class="field"><span>Servings</span><input type="number" name="confirmed_servings" min="1" max="1000" value="${pieces ?? Math.round(baseW * 10)}" inputmode="numeric"></label></div>`}
        <label class="field"><span>Preparation time (hours)</span><input type="number" name="prep_hours" min="1" max="720" value="${prep}" inputmode="numeric" required></label>
        <div class="field"><span>Extra charges</span><div class="price-lines" id="lines">${extras.map(line)}</div><button class="btn ghost sm" type="button" id="add-line">+ Add a charge</button></div>
        <label class="checkline"><input type="checkbox" name="offers_pickup" ${pickup ? 'checked' : ''}><span>Customer can pick up${r.fulfilment === 'pickup' ? ' (the customer plans to pick up)' : ''}</span></label>
        <label class="field"><span>Price valid for</span><select name="validity_hours">${options([[6, '6 hours'], [12, '12 hours'], [24, '24 hours'], [48, '2 days'], [72, '3 days'], [168, '7 days']], 24)}</select><small class="hint">It ends sooner if needed, so you always get your full preparation time.</small></label>
        <label class="field"><span>Note to the customer</span><textarea name="notes" maxlength="800" style="min-height:70px">${q?.notes || ''}</textarea></label>
        </div></details>
        <div class="sticky-sum"><div><span class="muted small">Cake price</span><br><b id="tot">₹0</b></div><button class="btn primary" type="submit">${q?.status === 'submitted' ? 'Update price' : 'Send price'}</button></div>
        <div class="row" style="margin-top:.8rem">${q?.status === 'submitted' ? h`<button class="btn ghost sm" type="button" id="withdraw">Withdraw quotation</button>` : ''}${!q || q.status !== 'accepted' ? h`<button class="btn ghost sm" type="button" id="decline">Decline this request</button>` : ''}</div>
      </form>` : h`<div class="card"><h2>Your quotation</h2>${q ? h`<p><b>${money(q.cake_price)}</b> · ${q.status.replace('_', ' ')}</p>` : h`<p class="muted">You didn’t send a quotation for this request.</p>`}</div>`}</div></div></section>`,
    setup: (app) => {
      app.addEventListener('click', zoom);
      $('#ask', app)?.addEventListener('click', async () => {
        const t = await dialog({ title: 'Ask the customer', body: 'Keep it short. They’ll get a notification and can reply here.', confirm: 'Send question', input: { label: 'Your question', required: true, min: 3, error: 'Please type your question.' } });
        if (!t) return;
        try { await POST(`/api/bakery/requests/${params.id}/question`, { body: t }); toast('Question sent.'); go(`#/bakery/requests/${params.id}`); } catch (er) { toast(er.message, 'error'); }
      });
      const f = $('#qf', app); if (!f) return;
      const L = $('#lines', app);
      const read = () => $$('.line', L).map((x) => ({ label: $('[data-l=label]', x).value.trim(), amount: $('[data-l=amount]', x).value })).filter((x) => x.label || x.amount !== '');
      const price = $('#price', app);
      const chosenFlavor = () => (val(f, 'flavor_pick') === CUSTOM ? val(f, 'confirmed_flavor') : val(f, 'flavor_pick'));
      const total = () => {
        $('#tot', app).textContent = money(read().reduce((s, x) => s + (Number(x.amount) || 0), Number(price.value) || 0));
        const size = isItem(r.cake_type) ? `${val(f, 'confirmed_servings') || '?'} pieces` : `${val(f, 'confirmed_weight_kg') || '?'} kg`;
        $('#promise', app).textContent = `The customer will see: ${[chosenFlavor(), size, `${val(f, 'prep_hours') || '?'} hours to prepare`].filter(Boolean).join(', ')}${val(f, 'feasibility') === 'with_changes' ? ', with changes to the design' : ', made as they asked'}.`;
      };
      $('#flavor-pick', app).addEventListener('change', (e) => { const custom = f.elements.confirmed_flavor; custom.hidden = e.target.value !== CUSTOM; if (!custom.hidden) custom.focus(); });
      const dn = () => { $('#dn-wrap', app).style.display = val(f, 'feasibility') === 'with_changes' ? '' : 'none'; };
      f.addEventListener('input', total); f.addEventListener('change', () => { total(); dn(); }); total(); dn();
      $('#add-line', app).addEventListener('click', () => { if ($$('.line', L).length < 12) { L.insertAdjacentHTML('beforeend', line({ label: '', amount: '' }).s); $$('[data-l=label]', L).at(-1).focus(); } });
      L.addEventListener('click', (e) => { if (e.target.closest('[data-rm-line]')) { e.target.closest('.line').remove(); total(); } });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        submitting(f, async () => {
          if (!(Number(price.value) > 0)) { const m = 'Please enter your price.'; throw new ApiError(400, m, { breakdown: m }); }
          if (!chosenFlavor()) { const m = 'Please choose the flavour you’ll make.'; throw new ApiError(400, m, { confirmed_flavor: m }); }
          const extra = read().map((x) => ({ label: x.label, amount: x.amount === '' ? NaN : Number(x.amount) }));
          if (extra.some((x) => !x.label || Number.isNaN(x.amount))) { $('.quote-more', app).open = true; throw new ApiError(400, 'Each extra charge needs a name and an amount.'); }
          const breakdown = [{ label: main.label, amount: Number(price.value) }, ...extra];
          await POST(`/api/bakery/requests/${params.id}/quote`, {
            feasibility: val(f, 'feasibility'), design_note: val(f, 'design_note') || null, breakdown,
            confirmed_flavor: chosenFlavor(), confirmed_weight_kg: num(f, 'confirmed_weight_kg'),
            confirmed_servings: num(f, 'confirmed_servings'), prep_hours: num(f, 'prep_hours'),
            offers_pickup: checked(f, 'offers_pickup'), validity_hours: Number(val(f, 'validity_hours')), notes: val(f, 'notes') || null,
          });
          toast('Your price was sent to the customer.'); go(`#/bakery/requests/${params.id}`);
        });
      });
      $('#withdraw', app)?.addEventListener('click', async () => {
        if (!await dialog({ title: 'Withdraw your quotation?', body: 'The customer will no longer be able to accept it.', confirm: 'Withdraw', danger: true })) return;
        try { await POST(`/api/bakery/quotations/${q.id}/withdraw`); toast('Quotation withdrawn.'); go(`#/bakery/requests/${params.id}`); } catch (er) { toast(er.message, 'error'); }
      });
      $('#decline', app)?.addEventListener('click', async () => {
        const reason = await dialog({ title: 'Decline this request?', body: 'You won’t be asked again. A short reason helps us send you better matches.', confirm: 'Decline', danger: true, input: { label: 'Reason (optional)', placeholder: 'e.g. Too complex for that date' } });
        if (reason === null) return;
        try { await POST(`/api/bakery/requests/${params.id}/decline`, { reason: reason || null }); toast('Request declined.'); go('#/bakery/dashboard'); } catch (er) { toast(er.message, 'error'); }
      });
    } };
  }, { roles: ['bakery'], title: 'Quote a request' });
}
