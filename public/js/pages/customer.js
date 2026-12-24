import { h, raw, state, GET, POST, $, $$, go, imgUrl, money, stars, demoBadge, fmtDate, fmtTime, fmtDateTime, timeLeft, ago, submitting, val, statusBadge, toast, dialog, sizeText, isItem, typeName, quoteSize, STATUS_LABEL, showErrors, api } from '../core.js';
import { chips, options, uploaderHtml, initUploader, imgs, areaPickerHtml, bindAreaPicker } from '../ui.js';
import { zoom } from './public.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const EGG = { egg: 'With egg', eggless: 'Eggless', either: 'Egg or eggless' };
const FUL = { delivery: 'Delivery', pickup: 'Pickup', either: 'Delivery or pickup' };

/** Weight we can compare against a quotation (same rule the server uses: ~10 servings per kg). */
const wantedWeight = (r) => (isItem(r.cake_type) ? null : r.weight_kg ?? (r.servings ? r.servings / 10 : null));
const ITEM_ICON = { Cupcakes: '🧁', Brownies: '🍫', Cookies: '🍪', Pastries: '🥐', Donuts: '🍩', 'Jar cakes & desserts': '🍮', 'Dessert box / hamper': '🎁', 'Breads & buns': '🍞' };

export function registerCustomer(route) {
  // ---------- Upload a custom cake request ----------
  route('/request/new', () => {
    const cfg = state.config;
    const cities = cfg.cities;
    const minDate = localDate(new Date(Date.now() + cfg.min_lead_hours * 3600_000));
    const maxDate = localDate(new Date(Date.now() + 180 * 86400_000));
    if (!cities.length) return { html: h`<section class="page narrow"><div class="empty"><h1>We’re not live anywhere yet</h1><p>No city has been opened for requests. Please check back soon.</p></div></section>` };
    const city = cities[0];
    const items = cfg.items || [];
    const cakeTypes = cfg.categories.filter((c) => !items.includes(c));
    const secHead = (n, title, sub) => h`<div class="sec-h"><span class="sec-n" aria-hidden="true">${n}</span><div><h2>${title}</h2>${sub ? h`<p class="muted small">${sub}</p>` : ''}</div></div>`;
    return { html: h`<section class="page narrow req-form">
      <h1>Get quotes from bakeries</h1>
      <p class="lead-sm">Cakes, cupcakes, brownies and more. Just 3 quick steps, and bakeries near you send their best price.</p>
      <ul class="trust" aria-label="Good to know"><li>✓ Free to use</li><li>✓ No phone calls</li><li>✓ No address needed to get prices</li></ul>
      <nav class="stepper" aria-label="Form sections">
        <a href="#sec-photo" data-step="photo"><i>1</i>Photo</a><a href="#sec-cake" data-step="cake"><i>2</i>What &amp; how much</a><a href="#sec-when" data-step="when"><i>3</i>When &amp; where</a>
      </nav>
      <form id="f" novalidate>
        <p class="form-alert" hidden role="alert"></p>
        <div class="card" id="sec-photo">
          ${secHead(1, 'Show us what you want', 'A photo or screenshot is all bakeries need to see the design.')}
          ${uploaderHtml('img', { label: 'Reference photo(s) of what you want', field: 'images', cta: 'Add a photo', hint: 'Up to 5 photos. Screenshots from Instagram or Pinterest work well.' })}
        </div>
        <div class="card" id="sec-cake">
          ${secHead(2, 'What would you like, and how much?')}
          <fieldset class="field" data-field="cake_type"><legend class="sr">Choose what you want</legend>
            <div class="kinds">${[['cake', '🎂', 'Cake'], ...items.map((it) => [it, ITEM_ICON[it] || '🍰', it])].map(([v, icon, label]) => h`<label class="kind"><input type="radio" name="kind" value="${v}" ${v === 'cake' ? 'checked' : ''}><span><i aria-hidden="true">${icon}</i>${label}</span></label>`)}</div>
          </fieldset>
          <fieldset class="field" data-field="weight_kg" id="size-wrap"><legend>How big a cake?</legend>
            <div class="quick" role="group" aria-label="Pick a size">${[['0.5', '½ kg · 4–5 people'], ['1', '1 kg · 8–10'], ['1.5', '1½ kg · 12–15'], ['2', '2 kg · 18–20'], ['3', '3 kg · 25–30']].map(([kg, l]) => h`<button type="button" class="qpick" data-kg="${kg}">${l}</button>`)}</div>
            <label class="field" style="margin:.6rem 0 0"><span class="sub">Or type the weight (kg)</span><input type="number" name="weight_kg" min="0.25" max="50" step="0.25" inputmode="decimal" placeholder="e.g. 2"></label>
          </fieldset>
          <fieldset class="field" data-field="pieces" id="pcs-wrap" hidden><legend>How many pieces?</legend>
            <div class="quick" role="group" aria-label="Pick a quantity">${[6, 12, 24, 50].map((n) => h`<button type="button" class="qpick" data-pcs="${n}">${n} pieces</button>`)}</div>
            <label class="field" style="margin:.6rem 0 0"><span class="sub">Or type a number</span><input type="number" name="pieces" min="1" max="1000" inputmode="numeric" placeholder="e.g. 12"></label>
          </fieldset>
        </div>
        <div class="card" id="sec-when">
          ${secHead(3, 'When and where do you need it?')}
          <div class="two">
            <label class="field"><span>Date needed</span><input type="date" name="delivery_date" min="${minDate}" max="${maxDate}" required><small class="hint">At least ${cfg.min_lead_hours} hours from now.</small></label>
            <label class="field"><span>Time needed</span><input type="time" name="delivery_time" value="17:00" required></label>
          </div>
          ${areaPickerHtml(city.id)}
          <label class="field" ${cities.length > 1 ? '' : 'hidden'}><span>City</span><select name="city_id" required>${options(cities.map((c) => [c.id, c.name]), city.id)}</select></label>
        </div>
        <details class="card more" id="sec-extra">
          <summary><span><b>Add more details</b> <em class="opt">optional</em></span><small class="muted">Flavour, egg or eggless, message on the cake, budget…</small></summary>
          <div class="more-body">
            <div class="two">
              <label class="field" id="occ-wrap"><span>Occasion</span><select name="cake_type">${options(cakeTypes, 'Birthday')}</select></label>
              <label class="field"><span>Flavour</span><input type="text" name="flavor" list="flavors" placeholder="e.g. Chocolate truffle" autocomplete="off"><datalist id="flavors">${cfg.flavors.map((fl) => h`<option value="${fl}">`)}</datalist></label>
            </div>
            <fieldset class="field" data-field="egg_pref"><legend>Egg or eggless?</legend>${chips('egg_pref', [['either', 'Either is fine'], ['egg', 'With egg'], ['eggless', 'Eggless']], ['either'], { radio: true })}</fieldset>
            <label class="field" id="shape-wrap"><span>Shape</span><select name="shape">${options(cfg.shapes, '', 'No preference')}</select></label>
            <fieldset class="field" data-field="fulfilment"><legend>Delivery or pickup?</legend>${chips('fulfilment', [['either', 'Either is fine'], ['delivery', '🛵 Deliver to me'], ['pickup', '🏪 I’ll pick it up']], ['either'], { radio: true })}</fieldset>
            <label class="field"><span>Design details</span><textarea name="design_notes" maxlength="1500" placeholder="Colours, theme, message on the cake, toppers, packaging…"></textarea></label>
            <label class="field"><span>Your budget (₹)</span><input type="number" name="budget" min="100" step="50" inputmode="numeric" placeholder="e.g. 2500"><small class="hint">A guide for bakeries, not a limit.</small></label>
            <label class="field"><span>Anything else?</span><textarea name="notes" maxlength="1500" placeholder="Allergies, surprise timing…"></textarea></label>
          </div>
        </details>
        <p class="small private" style="margin:1rem 0 0">🔒 You’ll give your address and phone number only when you book a bakery.</p>
        <div class="sticky-sum send-bar"><span class="small"><b id="done-count">0 of 3</b> <span class="muted">steps done · free, no obligation</span></span><button class="btn primary" type="submit">Send to bakeries</button></div>
      </form></section>`,
    setup: (app) => {
      const f = $('#f', app);
      const up = initUploader(app, 'img', { max: 5, onChange: () => progress() });
      const picker = bindAreaPicker(app, { onChange: () => progress() });
      f.elements.city_id.addEventListener('change', () => { picker.setCity(f.elements.city_id.value); progress(); });
      // Cake vs other bakes: cakes are sized in kg, other items in pieces.
      const kind = () => val(f, 'kind') || 'cake';
      const swapKind = () => {
        const cake = kind() === 'cake';
        $('#occ-wrap', app).hidden = !cake; $('#size-wrap', app).hidden = !cake; $('#shape-wrap', app).hidden = !cake;
        $('#pcs-wrap', app).hidden = cake;
        progress();
      };
      $$('[name=kind]', f).forEach((r) => r.addEventListener('change', swapKind));
      // Quick picks fill the number boxes.
      const quick = (attr, input) => {
        const mark = () => $$(`.qpick[data-${attr}]`, f).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset[attr]) === Number(input.value))));
        $$(`.qpick[data-${attr}]`, f).forEach((b) => b.addEventListener('click', () => { input.value = b.dataset[attr]; mark(); progress(); }));
        input.addEventListener('input', mark);
      };
      quick('kg', f.elements.weight_kg); quick('pcs', f.elements.pieces);
      // Tick off each step in the step bar as it is filled in.
      const done = {
        photo: () => up.files().length > 0,
        cake: () => (kind() === 'cake' ? val(f, 'weight_kg') !== '' : val(f, 'pieces') !== ''),
        when: () => val(f, 'delivery_date') !== '' && (val(f, 'area_id') !== '' || val(f, 'area_name') !== ''),
      };
      function progress() {
        let n = 0;
        for (const [k, fn] of Object.entries(done)) { const ok = fn(); if (ok) n++; $(`.stepper [data-step=${k}]`, app)?.classList.toggle('done', ok); }
        $('#done-count', app).textContent = `${n} of 3`;
      }
      f.addEventListener('input', progress); f.addEventListener('change', progress);
      // Highlight the step on screen, and scroll to a step when its tab is tapped.
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) $$('.stepper a', app).forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${e.target.id}`)); }), { rootMargin: '-40% 0px -55% 0px' });
        ['sec-photo', 'sec-cake', 'sec-when'].forEach((id) => io.observe($(`#${id}`, app)));
      }
      $$('.stepper a', app).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); $(a.getAttribute('href'), app).scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        submitting(f, async () => {
          const num = (n) => (val(f, n) === '' ? null : Number(val(f, n)));
          const cake = kind() === 'cake';
          const data = {
            cake_type: cake ? val(f, 'cake_type') : kind(), flavor: val(f, 'flavor').trim() || null,
            servings: cake ? null : num('pieces'), weight_kg: cake ? num('weight_kg') : null,
            shape: cake ? val(f, 'shape') || null : null, design_notes: val(f, 'design_notes') || null, egg_pref: val(f, 'egg_pref') || 'either',
            fulfilment: val(f, 'fulfilment') || 'either', delivery_date: val(f, 'delivery_date'), delivery_time: val(f, 'delivery_time') || '17:00',
            city_id: num('city_id'), area_id: num('area_id'), area_name: val(f, 'area_name') || null, delivery_address: null,
            budget: num('budget'), notes: val(f, 'notes') || null,
          };
          const fd = new FormData();
          fd.append('data', JSON.stringify(data));
          up.files().forEach((file) => fd.append('images', file, file.name));
          const r = await api('POST', '/api/requests', fd);
          go(`#/requests/${r.id}/sent?matched=${r.matched}`);
        });
      });
    } };
  }, { roles: ['customer'], title: 'New request' });

  // ---------- Request submission confirmation ----------
  route('/requests/:id/sent', async ({ params, query }) => {
    const d = await GET(`/api/requests/${params.id}`);
    const n = d.counts.matched;
    const r = d.request;
    return { html: h`<section class="page narrow">
      <div class="card center" style="padding:2rem 1.2rem">
        <div style="font-size:2.6rem" aria-hidden="true">🎂</div>
        <h1 style="font-size:1.9rem">${n ? 'Your request is on its way' : 'Request saved'}</h1>
        ${n ? h`<p style="margin-inline:auto">We sent it to <b>${n} ${n === 1 ? 'bakery' : 'bakeries'}</b> that serve ${r.area}, make what you asked for and are free on ${fmtDate(r.delivery_date)}. Each one decides on its own whether to quote.</p>
          <p class="muted" style="margin-inline:auto">Quotations usually start arriving within a few hours. We’ll notify you for each one, and you can compare them side by side. Quotes stay open until ${fmtDateTime(r.quotes_close_at)}.</p>`
    : h`<p style="margin-inline:auto">No registered bakery matches this request yet (area, what you want made, date, egg preference or size). Your request stays open, and we’ll send it to bakeries that join or become available.</p>
          <p class="muted" style="margin-inline:auto">You can also try again later from the request page, or change your date or area with a new request.</p>`}
        <div class="row" style="justify-content:center;margin-top:1rem"><a class="btn primary" href="#/requests/${r.id}">View my request</a><a class="btn" href="#/dashboard">My cakes</a></div>
      </div>
      <div class="card flat" style="margin-top:1rem"><h3>What happens next</h3><ol class="muted"><li>Bakeries review your photo and details, and send a price.</li><li>You compare quotations: price, delivery, preparation time, ratings.</li><li>You accept one and confirm your booking. Only then does that bakery get your name and phone number.</li></ol></div></section>` };
  }, { roles: ['customer'], title: 'Request sent' });

  // ---------- Customer dashboard ----------
  route('/dashboard', async () => {
    const [reqs, orders] = await Promise.all([GET('/api/requests'), GET('/api/orders')]);
    const live = orders.filter((o) => !['completed', 'cancelled'].includes(o.status) && o.status !== 'pending_booking');
    const pending = orders.filter((o) => o.status === 'pending_booking');
    const reqRow = (r) => h`<a class="card req" href="#/requests/${r.id}">${r.images[0] ? h`<img src="${imgUrl(r.images[0])}" alt="" loading="lazy">` : h`<div class="ph" aria-hidden="true">🎂</div>`}
      <div><div class="row between"><h3>${typeName(r.cake_type)} · ${r.flavor}</h3>${r.order && r.order.status !== r.status ? statusBadge(r.order.status) : statusBadge(r.status)}</div>
        <div class="meta">${sizeText(r)}${sizeText(r) ? ' · ' : ''}${fmtDate(r.delivery_date)} · ${r.area}</div>
        <div class="row" style="margin-top:.4rem">${demoBadge(r.is_demo)}${r.status === 'open' ? h`<span class="badge ${r.quotes ? 'good' : ''}">${r.quotes ? `${r.quotes} price${r.quotes === 1 ? '' : 's'} received` : r.matched ? `Waiting for prices from ${r.matched} ${r.matched === 1 ? 'bakery' : 'bakeries'}` : 'No bakery yet, still looking'}</span>${r.best_total ? h`<span class="meta">Lowest ${money(r.best_total)}</span>` : ''}` : ''}</div>
        <span class="go">${r.status === 'open' && r.quotes ? 'Compare prices →' : 'View details →'}</span></div></a>`;
    const history = orders.filter((o) => ['completed', 'cancelled'].includes(o.status));
    const first = (state.me?.name || '').trim().split(/\s+/)[0];
    const welcome = h`<div class="welcome">
        <div class="welcome-art" aria-hidden="true">🎂</div>
        <h2>Let’s get your first quote</h2>
        <p>Cakes, cupcakes, brownies, cookies and more. It takes about a minute.</p>
        <ol class="mini-steps">
          <li><b>Upload a photo</b><span>of the cake or bake you like</span></li>
          <li><b>Bakeries send prices</b><span>usually within a few hours</span></li>
          <li><b>Compare and book</b><span>pick the one you like best</span></li>
        </ol>
        <a class="btn primary big" href="#/request/new">Get my first quote</a>
        <p class="small muted" style="margin:.8rem auto 0">Free to use. Your phone number stays private until you book.</p>
      </div>`;
    const count = (n) => h`<span class="count-pill">${n}</span>`;
    return { html: h`<section class="page mid cust-dash">
      <div class="page-head"><div><h1>${first ? `Hi ${first} 👋` : 'My cakes'}</h1><p class="muted" style="margin:0">${reqs.length ? 'Here’s how your cake requests are going.' : 'Welcome to Whisk and Quote.'}</p></div>${reqs.length ? h`<a class="btn primary" href="#/request/new">+ New cake request</a>` : ''}</div>
      ${pending.map((o) => h`<div class="note-box action" style="margin-bottom:1rem"><div><b>Finish your booking with ${o.bakery_name}.</b> Your price is on hold until ${fmtDateTime(o.hold_expires_at)}.</div><a class="btn primary sm" href="#/checkout/${o.id}">Continue booking</a></div>`)}
      ${live.length ? h`<h2 class="sec-title">Orders in progress ${count(live.length)}</h2><div class="stack">${live.map((o) => h`<a class="card req" href="#/orders/${o.id}" style="grid-template-columns:1fr"><div class="row between"><h3>${o.bakery_name}</h3>${statusBadge(o.status)}</div><div class="meta">${fmtDate(o.delivery_date)} at ${fmtTime(o.delivery_time)} · ${money(o.total)} · ${o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'} ${demoBadge(o.is_demo)}</div><span class="go">Track order →</span></a>`)}</div>` : ''}
      ${reqs.length ? h`<h2 class="sec-title">My requests ${count(reqs.length)}</h2><div class="stack">${reqs.map(reqRow)}</div>` : welcome}
      ${history.length ? h`<h2 class="sec-title">Order history ${count(history.length)}</h2><div class="tbl-wrap"><table class="data"><thead><tr><th>Date</th><th>Bakery</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${history.map((o) => h`<tr><td>${fmtDate(o.delivery_date)}</td><td>${o.bakery_name}</td><td>${money(o.total)}</td><td>${statusBadge(o.status)}</td><td><a href="#/orders/${o.id}">${o.status === 'completed' && !o.reviewed ? 'Rate' : 'View'}</a></td></tr>`)}</tbody></table></div>` : ''}
    </section>` };
  }, { roles: ['customer'], title: 'My cakes' });

  // ---------- Quotation comparison ----------
  route('/requests/:id', async ({ params, onLeave }) => {
    let d = await GET(`/api/requests/${params.id}`);
    let view = 'cards'; let sort = 'price';
    const sig = (x) => JSON.stringify([x.quotes.map((q) => [q.id, q.status, q.updated_at]), x.messages.length, x.request.status, x.order?.status, x.counts]);

    const ordered = () => {
      const live = d.quotes.filter((q) => q.status !== 'expired');
      const dead = d.quotes.filter((q) => q.status === 'expired');
      const key = { price: (q) => q.total, rating: (q) => -(q.bakery.stats.avg_rating || 0), prep: (q) => q.prep_hours }[sort];
      return [...live].sort((a, b) => key(a) - key(b) || a.total - b.total).concat(dead);
    };
    const flags = () => {
      const live = d.quotes.filter((q) => q.status === 'submitted' || q.status === 'accepted');
      const f = {};
      if (live.length < 2) return f;
      const lo = Math.min(...live.map((q) => q.total)); const fast = Math.min(...live.map((q) => q.prep_hours));
      const rated = live.filter((q) => q.bakery.stats.review_count);
      const top = rated.length ? Math.max(...rated.map((q) => q.bakery.stats.avg_rating)) : null;
      for (const q of live) f[q.id] = [q.total === lo && 'Lowest price', top != null && q.bakery.stats.review_count && q.bakery.stats.avg_rating === top && 'Top rated', q.prep_hours === fast && live.filter((x) => x.prep_hours === fast).length < live.length && 'Fastest'].filter(Boolean);
      return f;
    };
    const expired = (q) => q.status === 'expired' || new Date(q.valid_until) < new Date();
    const canAccept = (q) => d.request.status === 'open' && q.status === 'submitted' && !expired(q);

    const sizeCheck = (q) => {
      const r = d.request; const w = wantedWeight(r);
      const flavorOk = r.flavor === 'Any flavour' || q.confirmed_flavor.toLowerCase() === r.flavor.toLowerCase();
      const sizeOk = isItem(r.cake_type) ? !r.servings || q.confirmed_servings === r.servings : w == null || Math.abs(q.confirmed_weight_kg - w) < 0.01;
      return h`${quoteSize(q, r.cake_type)}
        ${flavorOk && sizeOk ? h`<br><small class="muted">Matches your request</small>` : h`<br><small class="mismatch">You asked for ${r.flavor}${isItem(r.cake_type) ? (r.servings ? `, ${r.servings} pieces` : '') : w != null ? `, ${w} kg` : ''}</small>`}`;
    };
    const feas = (q) => (q.feasibility === 'yes' ? h`<span class="badge good">Can make this design</span>` : h`<span class="badge warn">With changes</span>`);
    const fulfil = (q) => [q.offers_delivery && 'Delivery', q.offers_pickup && 'Pickup'].filter(Boolean).join(' & ');
    const rating = (b) => (b.stats.review_count ? h`${stars(b.stats.avg_rating)} <span class="meta">${b.stats.avg_rating} (${b.stats.review_count})</span>` : h`<span class="badge">New, no reviews yet</span>`);
    const bakeryHead = (b) => h`<a href="#/bakeries/${b.id}"><b>${b.name}</b></a> ${b.promoted ? h`<span class="badge promo">Promoted</span>` : ''} ${demoBadge(b.is_demo)}<div class="meta">${b.type === 'home' ? 'Home baker' : 'Bakery shop'} · ${b.city}</div>`;

    const card = (q, fl) => h`<article class="card quote ${(fl[q.id] || []).includes('Lowest price') && d.quotes.length > 1 ? 'best' : ''}" aria-label="Quotation from ${q.bakery.name}">
      <div class="head"><div>${bakeryHead(q.bakery)}<div style="margin-top:.3rem">${rating(q.bakery)}</div>
        <div class="tags" style="margin-top:.4rem">${(fl[q.id] || []).map((t) => h`<span class="badge promo">${t}</span>`)}</div></div>
        <div class="price"><span class="badge final">Final quotation</span><div class="big">${money(q.total)}</div><small>${money(q.cake_price)} cake${q.delivery_charge ? ` + ${money(q.delivery_charge)} delivery` : ''}</small></div></div>
      <dl class="facts"><div><dt>${isItem(d.request.cake_type) ? 'Order' : 'Cake'}</dt><dd>${sizeCheck(q)}</dd></div><div><dt>Your design</dt><dd>${feas(q)}</dd></div><div><dt>Preparation</dt><dd>${q.prep_hours} hours</dd></div>
        <div><dt>Fulfilment</dt><dd>${fulfil(q)}</dd></div>${q.status === 'accepted' ? '' : h`<div><dt>Valid for</dt><dd>${expired(q) ? 'Expired' : timeLeft(q.valid_until)}<br><small class="muted">until ${fmtDateTime(q.valid_until)}</small></dd></div>`}</dl>
      ${q.design_note ? h`<p class="note-box info" style="margin:0"><b>About your design:</b> ${q.design_note}</p>` : ''}
      <details><summary>Price breakdown</summary><table class="breakdown" style="margin-top:.5rem">${q.breakdown.map((l) => h`<tr><td>${l.label}</td><td>${money(l.amount)}</td></tr>`)}${q.delivery_charge ? h`<tr><td>Delivery</td><td>${money(q.delivery_charge)}</td></tr>` : ''}<tr class="sum"><td>Total payable</td><td>${money(q.total)}</td></tr></table></details>
      ${q.notes ? h`<p class="small" style="margin:0"><b>Note from bakery:</b> ${q.notes}</p>` : ''}
      <div class="row between">${q.status === 'accepted' ? h`<span class="badge good">You accepted this quotation</span>` : q.status === 'expired' || expired(q) ? h`<span class="badge bad">Expired</span>` : ''}
        ${canAccept(q) ? h`<button class="btn primary" data-accept="${q.id}" data-name="${q.bakery.name}">Accept this quotation</button>` : ''}</div>
    </article>`;

    const table = (list) => h`<div class="tbl-wrap"><table class="cmp"><thead><tr><th scope="col"><span class="sr">Detail</span></th>${list.map((q) => h`<th scope="col">${q.bakery.name}</th>`)}</tr></thead><tbody>
      <tr><th scope="row">Status</th>${list.map((q) => h`<td><span class="badge final">Final quotation</span></td>`)}</tr>
      <tr><th scope="row">Cake price</th>${list.map((q) => h`<td>${money(q.cake_price)}</td>`)}</tr>
      <tr><th scope="row">Delivery</th>${list.map((q) => h`<td>${q.delivery_charge ? money(q.delivery_charge) : 'None'}</td>`)}</tr>
      <tr><th scope="row">Total payable</th>${list.map((q) => h`<td><b style="font-size:1.05rem">${money(q.total)}</b></td>`)}</tr>
      <tr><th scope="row">Size &amp; flavour</th>${list.map((q) => h`<td>${sizeCheck(q)}</td>`)}</tr>
      <tr><th scope="row">Your design</th>${list.map((q) => h`<td>${feas(q)}${q.design_note ? h`<br><small>${q.design_note}</small>` : ''}</td>`)}</tr>
      <tr><th scope="row">Preparation</th>${list.map((q) => h`<td>${q.prep_hours} hours</td>`)}</tr>
      <tr><th scope="row">Fulfilment</th>${list.map((q) => h`<td>${fulfil(q)}</td>`)}</tr>
      <tr><th scope="row">Rating</th>${list.map((q) => h`<td>${rating(q.bakery)}<br><a href="#/bakeries/${q.bakery.id}/reviews" class="small">Read reviews</a></td>`)}</tr>
      <tr><th scope="row">Valid</th>${list.map((q) => h`<td>${expired(q) ? 'Expired' : timeLeft(q.valid_until)}</td>`)}</tr>
      <tr><th scope="row"><span class="sr">Action</span></th>${list.map((q) => h`<td>${canAccept(q) ? h`<button class="btn primary sm" data-accept="${q.id}" data-name="${q.bakery.name}">Accept</button>` : q.status === 'accepted' ? h`<span class="badge good">Accepted</span>` : ''}</td>`)}</tr>
    </tbody></table></div>`;

    const threads = () => {
      const by = new Map();
      d.messages.forEach((m) => { if (!by.has(m.bakery_id)) by.set(m.bakery_id, { name: m.bakery_name, list: [] }); by.get(m.bakery_id).list.push(m); });
      if (!by.size) return '';
      return h`<div class="section"><h2>Questions from bakeries</h2><div class="stack">${[...by.entries()].map(([bid, t]) => h`<div class="card flat"><b>${t.name}</b><div class="msgs" style="margin:.6rem 0">${t.list.map((m) => h`<div class="msg ${m.sender_role === 'customer' ? 'me' : ''}">${m.body}<small>${m.sender_role === 'customer' ? 'You' : t.name} · ${ago(m.created_at)}</small></div>`)}</div>
        ${['open', 'booking'].includes(d.request.status) ? h`<form class="row" data-reply="${bid}" style="flex-wrap:nowrap"><label class="sr" for="rp${bid}">Reply to ${t.name}</label><input id="rp${bid}" type="text" name="body" maxlength="800" placeholder="Type your reply…" required><button class="btn dark sm" type="submit">Send</button></form>` : ''}</div>`)}</div></div>`;
    };

    const page = () => {
      const r = d.request; const list = ordered(); const fl = flags();
      const live = list.filter((q) => q.status !== 'expired');
      const o = d.order;
      return h`<section class="page">
        <p><a href="#/dashboard">← My cakes</a></p>
        <div class="page-head"><div><h1>${typeName(r.cake_type)} · ${r.flavor}</h1><div class="status-line">${statusBadge(r.status)}${demoBadge(r.is_demo)}<span class="meta">${sizeText(r)}${sizeText(r) ? ' · ' : ''}${fmtDate(r.delivery_date)} at ${fmtTime(r.delivery_time)} · ${r.area}, ${r.city}</span></div></div>
          ${['open', 'booking'].includes(r.status) && !(o && o.status !== 'pending_booking') ? h`<button class="btn ghost sm" id="cancel-req">Cancel request</button>` : ''}</div>
        ${o && o.status === 'pending_booking' ? h`<div class="note-box" style="margin-bottom:1rem"><b>Your booking isn’t finished yet.</b> The quotation is held for you until ${fmtDateTime(o.hold_expires_at)}. <a href="#/checkout/${o.id}">Continue booking</a></div>` : ''}
        ${o && o.status !== 'pending_booking' ? h`<div class="note-box" style="margin-bottom:1rem;background:var(--ok-t);border-color:#B7DFC3;color:var(--ok)"><b>Order ${STATUS_LABEL[o.status]?.toLowerCase() || o.status}.</b> <a href="#/orders/${o.id}">Track your order</a></div>` : ''}
        <div class="two-col">
          <div>
            <div class="row between" style="margin-bottom:.8rem"><h2 style="margin:0">Quotations <span class="meta" style="font-family:var(--f-body);font-size:.95rem">${d.counts.quoted} from ${d.counts.matched} ${d.counts.matched === 1 ? 'bakery' : 'bakeries'}${d.counts.declined ? ` · ${d.counts.declined} declined` : ''}</span></h2>
              ${live.length > 1 ? h`<div class="row"><div class="seg" role="group" aria-label="View"><button data-view="cards" aria-pressed="${view === 'cards'}">Cards</button><button data-view="table" aria-pressed="${view === 'table'}">Compare table</button></div>
                <label class="sr" for="sort">Sort by</label><select id="sort" style="width:auto;min-height:38px"><option value="price" ${sort === 'price' ? 'selected' : ''}>Lowest total</option><option value="rating" ${sort === 'rating' ? 'selected' : ''}>Highest rated</option><option value="prep" ${sort === 'prep' ? 'selected' : ''}>Fastest</option></select></div>` : ''}</div>
            ${live.length ? (view === 'table' && live.length > 1 ? table(live) : h`<div class="stack">${list.map((q) => card(q, fl))}</div>`)
    : r.status !== 'open' ? h`<div class="empty"><h3>${r.status === 'cancelled' ? 'You cancelled this request' : 'This request has closed'}</h3><p>${r.status === 'cancelled' ? 'Bakeries can no longer send prices for it.' : 'No prices are available any more. A different date or budget may help.'}</p><a class="btn sm" href="#/request/new">Make a new request</a></div>`
      : h`<div class="empty"><h3>${d.counts.matched ? 'Waiting for quotations' : 'No matching bakeries yet'}</h3><p>${d.counts.matched ? `Your request reached ${d.counts.matched} ${d.counts.matched === 1 ? 'bakery' : 'bakeries'}. We’ll notify you as soon as one replies. Price isn’t everything, so wait for a few and compare ratings and timing too.` : `No bakery that delivers to ${d.request.area} can make this for your date yet. Your request stays open and we’ll send it to any bakery that starts to fit. You can also try another date or area with a new request.`}</p><button class="btn sm" id="rematch">Check for new bakeries</button></div>`}
            ${live.length ? h`<p class="small muted" style="margin-top:.8rem">Prices marked <span class="badge final">Final quotation</span> are confirmed by the bakery and can be accepted. A quotation becomes an order only after you accept it and complete your booking.</p>` : ''}
            ${d.awaiting.length && r.status === 'open' ? h`<div class="section"><h2>Still to respond <span class="meta" style="font-family:var(--f-body);font-size:.95rem">${d.awaiting.length}</span></h2>
              <div class="stack">${d.awaiting.map((a) => h`<div class="card flat"><div class="row between"><div>${bakeryHead(a.bakery)}</div><div class="right"><span class="badge est">Estimate only</span>${a.estimate ? h`<div><b>about ${money(a.estimate)}</b></div><small class="muted">from their starting price per kg. Not a quotation, can’t be accepted.</small>` : h`<div class="small muted">No price guide published</div>`}</div></div></div>`)}</div></div>` : ''}
            ${threads()}
          </div>
          <aside class="stack"><div class="card"><h3>Your request</h3><div id="refs">${r.images.length ? imgs(r.images, 'refs') : ''}</div>
            <dl class="kv" style="margin-top:.8rem"><dt>Egg</dt><dd>${EGG[r.egg_pref]}</dd><dt>Fulfilment</dt><dd>${FUL[r.fulfilment]}</dd>${r.shape ? h`<dt>Shape</dt><dd>${r.shape}</dd>` : ''}${r.budget ? h`<dt>Budget</dt><dd>${money(r.budget)}</dd>` : ''}<dt>Quotes close</dt><dd>${fmtDateTime(r.quotes_close_at)}</dd></dl>
            ${r.design_notes ? h`<p class="small"><b>Design:</b> ${r.design_notes}</p>` : ''}${r.notes ? h`<p class="small"><b>Notes:</b> ${r.notes}</p>` : ''}
            ${r.delivery_address ? h`<p class="small muted"><b>Address (private):</b> ${r.delivery_address}</p>` : ''}</div></aside>
        </div></section>`;
    };

    return { html: page(), setup: (app) => {
      app.addEventListener('click', zoom);
      const redraw = () => { app.innerHTML = page().s; };
      app.addEventListener('click', async (e) => {
        const t = e.target.closest('button'); if (!t) return;
        if (t.dataset.view) { view = t.dataset.view; redraw(); }
        if (t.dataset.accept) {
          const ok = await dialog({ title: `Accept ${t.dataset.name}’s quotation?`, body: 'We’ll hold it for you while you confirm your contact and delivery details. Nothing is final until you complete the booking.', confirm: 'Accept and continue' });
          if (!ok) return;
          try { const r = await POST(`/api/quotations/${t.dataset.accept}/accept`); go(`#/checkout/${r.order_id}`); } catch (er) { toast(er.message, 'error'); d = await GET(`/api/requests/${params.id}`); redraw(); }
        }
        if (t.id === 'cancel-req') {
          const ok = await dialog({ title: 'Cancel this request?', body: 'Bakeries that have quoted will be told it was cancelled.', confirm: 'Cancel request', cancel: 'Keep it', danger: true });
          if (ok) { try { await POST(`/api/requests/${params.id}/cancel`); toast('Request cancelled.'); go('#/dashboard'); } catch (er) { toast(er.message, 'error'); } }
        }
        if (t.id === 'rematch') { try { const r = await POST(`/api/requests/${params.id}/rematch`); toast(r.added ? `Sent to ${r.added} more ${r.added === 1 ? 'bakery' : 'bakeries'}.` : 'No new matching bakeries yet.'); d = await GET(`/api/requests/${params.id}`); redraw(); } catch (er) { toast(er.message, 'error'); } }
      });
      app.addEventListener('change', (e) => { if (e.target.id === 'sort') { sort = e.target.value; redraw(); } });
      app.addEventListener('submit', async (e) => {
        const f = e.target.closest('form[data-reply]'); if (!f) return; e.preventDefault();
        submitting(f, async () => { await POST(`/api/requests/${params.id}/messages`, { bakery_id: Number(f.dataset.reply), body: val(f, 'body') }); d = await GET(`/api/requests/${params.id}`); redraw(); toast('Reply sent.'); });
      });
      const timer = setInterval(async () => {
        if (document.hidden || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && document.activeElement.value) return;
        try { const next = await GET(`/api/requests/${params.id}`); if (sig(next) !== sig(d)) { const fresh = next.quotes.length > d.quotes.length; d = next; redraw(); if (fresh) toast('A new quotation just arrived.'); } } catch { /* offline: try again next tick */ }
      }, 25000);
      onLeave(() => clearInterval(timer));
    } };
  }, { roles: ['customer'], title: 'Compare quotations' });
}
