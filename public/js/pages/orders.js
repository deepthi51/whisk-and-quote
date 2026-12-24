// Booking & checkout, order tracking, reviews and ratings, issue reporting.
import { ApiError, h, state, GET, POST, api, $, $$, go, imgUrl, money, stars, demoBadge, fmtDate, fmtTime, fmtDateTime, ago, submitting, val, toast, dialog, statusBadge, isItem, typeName, quoteSize, STATUS_LABEL, sizeText } from '../core.js';
import { chips, imgs, uploaderHtml, initUploader } from '../ui.js';
import { zoom } from './public.js';

const FUL = { delivery: 'Delivery', pickup: 'Pickup' };

// ---- Star rating input (radios, keyboard accessible) ----
const starInput = (name, label, required = false) => h`<fieldset class="field" data-field="${name}"><legend>${label}${required ? '' : h` <small class="hint" style="display:inline">(optional)</small>`}</legend>
  <div class="star-input">${[5, 4, 3, 2, 1].map((n) => h`<input type="radio" name="${name}" id="${name}-${n}" value="${n}"><label for="${name}-${n}" title="${n} out of 5"><span class="sr">${n} star${n === 1 ? '' : 's'}</span><span aria-hidden="true">★</span></label>`)}</div></fieldset>`;

export function reviewFormHtml(orderId) {
  return h`<form class="review-form" data-order="${orderId}" novalidate><p class="form-alert" hidden role="alert"></p>
    ${starInput('rating', 'Overall rating', true)}
    <div class="two">${starInput('design_rating', 'Matched the design')}${starInput('punctuality_rating', 'On time')}</div>
    <label class="field"><span>Headline (optional)</span><input type="text" name="title" maxlength="80" placeholder="e.g. Exactly what I imagined"></label>
    <label class="field"><span>Your review (optional)</span><textarea name="body" maxlength="1500" placeholder="How was the cake, the taste and the service?"></textarea></label>
    <button class="btn primary" type="submit">Post review</button></form>`;
}
function bindReviewForms(root, onDone) {
  $$('.review-form', root).forEach((f) => f.addEventListener('submit', (e) => {
    e.preventDefault();
    submitting(f, async () => {
      const pick = (n) => { const c = f.querySelector(`[name="${n}"]:checked`); return c ? Number(c.value) : null; };
      const rating = pick('rating');
      if (!rating) throw new ApiError(400, 'Please choose a star rating.', { rating: 'Please choose a star rating.' });
      await POST(`/api/orders/${f.dataset.order}/review`, { rating, design_rating: pick('design_rating'), punctuality_rating: pick('punctuality_rating'), title: val(f, 'title') || null, body: val(f, 'body') || null });
      toast('Thank you. Your review is live.'); onDone();
    });
  }));
}

async function report(orderId, type) {
  const title = type === 'dispute' ? 'Open a dispute' : 'Report a problem';
  const d = await dialog({ title, body: type === 'dispute' ? 'Tell us what went wrong and what you’d like us to do. Our team will review both sides.' : 'Tell us what happened. Our team will look into it.', confirm: 'Send to our team', input: { label: 'What happened?', required: true, min: 10, error: 'Please give us at least a sentence (10 characters).', placeholder: 'Be as specific as you can.' } });
  if (!d) return false;
  try { await POST('/api/reports', { order_id: orderId, type, subject: `${type === 'dispute' ? 'Dispute' : 'Issue'} on order #${orderId}`, description: d }); toast('Sent. We’ll follow up in your notifications.'); return true; } catch (er) { toast(er.message, 'error'); return false; }
}

function loadRazorpay() {
  return new Promise((res, rej) => {
    if (window.Razorpay) return res();
    const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = res; s.onerror = () => rej(new ApiError(0, 'Could not load the payment window. Check your connection and try again.'));
    document.head.appendChild(s);
  });
}

let leaflet;
function loadMap() {
  leaflet ??= new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = '/vendor/leaflet/leaflet.js'; s.onload = () => res(window.L); s.onerror = rej; document.head.appendChild(s);
  });
  return leaflet;
}

/** Keeps the tracking card up to date. Reloads the page when the order moves on or a rider is assigned. Returns a stop function. */
function followDelivery(app, order, riderName, reload) {
  let stopped = false; let map; let rider;
  const box = $('#track', app);
  const tick = async () => {
    let t;
    try { t = await GET(`/api/orders/${order.id}/tracking`); } catch { return; }
    if (stopped) return;
    if (t.status !== order.status || t.rider !== riderName) { reload(); return; }
    if (!box) return;
    box.hidden = !t.label;
    $('#track-label', app).textContent = t.label || '';
    $('#track-at', app).textContent = t.position ? `Rider’s position ${ago(t.position.at)}` : t.label ? 'The map appears when the rider has the cake.' : '';
    if (!t.position) return;
    const L = await loadMap();
    if (stopped) return;
    const at = [t.position.lat, t.position.lng];
    if (map) { rider.setLatLng(at); if (!map.getBounds().contains(at)) map.panTo(at); return; }
    $('#map', app).hidden = false;
    map = L.map($('#map', app), { scrollWheelZoom: false });
    // The map server refuses requests that don't say which site they come from.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    const pin = (p, emoji, title) => L.marker(p, { title, icon: L.divIcon({ html: emoji, className: 'map-pin', iconSize: [36, 36] }) }).addTo(map);
    rider = pin(at, '🛵', 'Rider');
    if (t.home) { const home = [t.home.lat, t.home.lng]; pin(home, '🏠', 'Delivery address'); map.fitBounds([at, home], { padding: [40, 40], maxZoom: 16 }); } else map.setView(at, 15);
  };
  tick();
  const iv = setInterval(tick, 15000);
  return () => { stopped = true; clearInterval(iv); map?.remove(); };
}

const stepLabel = (s, ful) => ({ confirmed: 'Order confirmed', preparing: 'Being prepared', ready: ful === 'pickup' ? 'Ready for pickup' : 'Ready', out_for_delivery: 'Out for delivery', delivered: ful === 'pickup' ? 'Handed over' : 'Delivered', completed: 'Completed' }[s]);
const NEXT_LABEL = (o) => ({ confirmed: 'Start preparing', preparing: 'Mark as ready', ready: o.fulfilment === 'pickup' ? 'Mark as handed over' : 'Mark out for delivery', out_for_delivery: 'Mark as delivered' }[o.status]);

export function registerOrders(route) {
  // ---------- Booking & checkout ----------
  route('/checkout/:id', async ({ params, onLeave }) => {
    const d = await GET(`/api/orders/${params.id}`);
    const o = d.order;
    if (o.status !== 'pending_booking') return go(`#/orders/${o.id}`);
    const q = d.quote; const r = d.request; const b = d.bakery; const online = state.config.payments_enabled;
    const choices = [q.offers_delivery && ['delivery', 'Delivery'], q.offers_pickup && ['pickup', 'Pickup']].filter(Boolean);
    const initial = choices.some(([k]) => k === r.fulfilment) ? r.fulfilment : choices[0][0];
    return { html: h`<section class="page">
      <p><a href="#/requests/${o.request_id}">← Back to quotations</a></p>
      <h1>Confirm your booking</h1>
      <div class="note-box" role="timer" style="margin-bottom:1rem"><b>Your quotation is held for you.</b> Complete this step within <span class="timer" id="clock">…</span>, or it’s released and you can choose again.</div>
      <div class="two-col"><form id="f" class="card" novalidate><p class="form-alert" hidden role="alert"></p>
        <fieldset class="field" data-field="fulfilment"><legend>How would you like to receive it?</legend>${chips('fulfilment', choices, [initial], { radio: true })}</fieldset>
        <div class="two"><label class="field"><span>Contact name</span><input type="text" name="contact_name" value="${state.me.name}" maxlength="80" required autocomplete="name"></label>
          <label class="field"><span>Phone number</span><input type="tel" name="contact_phone" value="${state.me.phone || ''}" required inputmode="tel" autocomplete="tel"></label></div>
        <div id="addr"><label class="field" data-field="delivery_address"><span>Delivery address</span><textarea name="delivery_address" maxlength="300" style="min-height:84px" autocomplete="street-address">${r.delivery_address || ''}</textarea><small class="hint">Shared only with the rider who brings your cake.</small></label>
          <label class="field" data-field="delivery_pincode"><span>Pincode</span><input type="text" name="delivery_pincode" inputmode="numeric" maxlength="6" placeholder="e.g. 500072" autocomplete="postal-code" style="max-width:12rem"><small class="hint" id="dist" aria-live="polite">Enter it to see the delivery charge.</small></label></div>
        <label class="field"><span>Note for the bakery (optional)</span><textarea name="customer_note" maxlength="500" style="min-height:70px" placeholder="Name on the cake, gate code, best time to call…"></textarea></label>
        <fieldset class="field" data-field="payment_method"><legend>Payment</legend>
          <input type="hidden" name="payment_method" value="${online ? 'online' : 'pay_later'}">
          <p class="small" style="margin:0">${online ? 'Pay now by UPI, card or net banking. Razorpay handles the payment securely. Your booking is confirmed as soon as you pay.' : 'Pay when you get your cake. No payment is taken on this site.'}</p></fieldset>
        <div class="sticky-sum"><div><span class="muted small">Total payable</span><br><b id="tot">${money(q.cake_price)}</b></div><button class="btn primary" type="submit">${online ? 'Pay and confirm' : 'Confirm booking'}</button></div>
        <p class="row" style="margin-top:.8rem"><button class="btn ghost sm" type="button" id="release">Cancel and release this quotation</button></p>
      </form>
      <aside class="stack"><div class="card"><h3>${b.name} ${demoBadge(b.is_demo)}</h3>
        <dl class="kv"><dt>${isItem(r.cake_type) ? 'Order' : 'Cake'}</dt><dd>${quoteSize(q, r.cake_type)}</dd><dt>For</dt><dd>${fmtDate(o.delivery_date)} at ${fmtTime(o.delivery_time)}</dd><dt>Design</dt><dd>${q.feasibility === 'yes' ? 'Can make as shown' : 'With changes'}</dd></dl>
        ${q.design_note ? h`<p class="small"><b>Design note:</b> ${q.design_note}</p>` : ''}
        <table class="breakdown" style="margin-top:.8rem">${q.breakdown.map((l) => h`<tr><td>${l.label}</td><td>${money(l.amount)}</td></tr>`)}<tr id="drow"><td>Delivery</td><td id="dch"></td></tr><tr class="sum"><td>Total payable</td><td id="tot2">${money(q.cake_price)}</td></tr></table>
        <p class="small muted">Booking confirms your order with the bakery. You can still cancel from the order page while it’s being prepared.</p></div></aside></div></section>`,
    setup: (app) => {
      const f = $('#f', app); let charge = null; let asked = 0;
      const sync = () => {
        const del = val(f, 'fulfilment') === 'delivery';
        $('#addr', app).hidden = !del; $('#drow', app).hidden = !del;
        $('#dch', app).textContent = charge == null ? 'Enter your pincode' : money(charge);
        const t = money(q.cake_price + (del ? charge || 0 : 0)) + (del && charge == null ? ' + delivery' : ''); $('#tot', app).textContent = t; $('#tot2', app).textContent = t;
      };
      // The charge depends on the distance, so ask for it as soon as the pincode is complete.
      const pin = f.elements.delivery_pincode;
      const price = async () => {
        const code = pin.value.trim(); const note = $('#dist', app); charge = null; note.style.color = '';
        note.textContent = 'Enter it to see the delivery charge.'; sync();
        const address = val(f, 'delivery_address');
        const seq = ++asked;
        if (!/^\d{6}$/.test(code)) return;
        try {
          const c = await POST(`/api/orders/${o.id}/delivery-charge`, { pincode: code, address: address || null });
          if (seq !== asked) return;
          charge = c.charge; note.textContent = `Delivery: ${money(c.charge)}${c.km != null ? ` (${c.vehicle === 'car' ? 'by car, ' : ''}about ${Math.max(1, c.km)} km from the bakery)` : c.vehicle === 'car' ? ' (by car)' : ''}.`; sync();
        } catch (er) { if (seq === asked) { note.textContent = er.message; note.style.color = 'var(--bad)'; } }
      };
      pin.addEventListener('input', price);
      let wait; // a delivery company prices the exact address, so ask again when it changes
      if (state.config.live_delivery) f.elements.delivery_address.addEventListener('input', () => { charge = null; asked += 1; sync(); clearTimeout(wait); wait = setTimeout(price, 800); });
      // Most people type the pincode at the end of the address: use it.
      f.elements.delivery_address.addEventListener('input', (e) => { const m = /\b[1-9]\d{5}\b/.exec(e.target.value); if (m && !pin.value) { pin.value = m[0]; price(); } });
      $$('[name=fulfilment]', f).forEach((x) => x.addEventListener('change', sync)); sync();
      const tick = () => {
        const ms = new Date(o.hold_expires_at).getTime() - Date.now();
        const c = $('#clock', app);
        if (ms <= 0) { c.textContent = '0:00'; clearInterval(iv); toast('The booking window ended and the quotation was released.', 'error'); go(`#/requests/${o.request_id}`); return; }
        const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000); c.textContent = `${m}:${String(s).padStart(2, '0')}`;
      };
      const iv = setInterval(tick, 1000); tick(); onLeave(() => clearInterval(iv));
      $('#release', app).addEventListener('click', async () => {
        if (!await dialog({ title: 'Release this quotation?', body: 'You can accept it (or another) again while it is still valid.', confirm: 'Release', cancel: 'Keep booking' })) return;
        try { await POST(`/api/orders/${o.id}/cancel`, {}); toast('Quotation released.'); go(`#/requests/${o.request_id}`); } catch (er) { toast(er.message, 'error'); }
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        submitting(f, async () => {
          const del = val(f, 'fulfilment') === 'delivery';
          if (del && !/^\d{6}$/.test(val(f, 'delivery_pincode'))) throw new ApiError(400, 'Please enter the 6-digit pincode.', { delivery_pincode: 'Please enter the 6-digit pincode.' });
          if (del && charge == null) await price();
          if (del && charge == null) throw new ApiError(400, $('#dist', app).textContent);
          let res;
          try { res = await POST(`/api/orders/${o.id}/confirm`, { delivery_pincode: del ? val(f, 'delivery_pincode') : null, delivery_charge: del ? charge : 0, fulfilment: val(f, 'fulfilment'), contact_name: val(f, 'contact_name'), contact_phone: val(f, 'contact_phone'), delivery_address: val(f, 'delivery_address') || null, customer_note: val(f, 'customer_note') || null, payment_method: val(f, 'payment_method') }); } catch (er) { if (er.status === 409 && del) price(); throw er; }
          if (res.requires_payment) {
            await loadRazorpay();
            const p = await POST(`/api/orders/${o.id}/pay/create`);
            await new Promise((resolve) => {
              new window.Razorpay({ key: p.key, order_id: p.gateway_order_id, amount: p.amount, currency: p.currency, name: state.config.brand, description: `Cake from ${b.name}`,
                prefill: { name: val(f, 'contact_name'), contact: val(f, 'contact_phone'), email: state.me.email },
                handler: async (resp) => { try { const r2 = await POST(`/api/orders/${o.id}/pay/verify`, { gateway_order_id: resp.razorpay_order_id, payment_id: resp.razorpay_payment_id, signature: resp.razorpay_signature }); if (r2.confirmed) toast('Payment received. Order confirmed!'); else toast('We got your payment but couldn’t confirm the booking. We’ll refund you.', 'error'); go(`#/orders/${o.id}`); } catch (er) { toast(`${er.message} If you were charged, don’t pay again. We’ll check within a few minutes.`, 'error'); } resolve(); },
                modal: { ondismiss: () => { toast('Payment not completed. Your quotation is still held, so you can try again.', 'error'); resolve(); } } }).open();
            });
            return;
          }
          toast('Booking confirmed!'); go(`#/orders/${o.id}`);
        });
      });
    } };
  }, { roles: ['customer'], title: 'Booking' });

  // ---------- Order tracking ----------
  route('/orders/:id', async ({ params, onLeave }) => {
    const d = await GET(`/api/orders/${params.id}`);
    const o = d.order; const q = d.quote; const r = d.request; const role = state.me.role;
    if (o.status === 'pending_booking' && role === 'customer') return go(`#/checkout/${o.id}`);
    const flow = o.fulfilment === 'pickup' ? ['confirmed', 'preparing', 'ready', 'delivered', 'completed'] : ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'completed'];
    const evt = (s) => d.events.find((e) => e.status === s);
    const cur = flow.filter((s) => evt(s)).at(-1);
    const cancelled = o.status === 'cancelled';
    const canCancel = role === 'customer' ? ['confirmed', 'preparing'].includes(o.status) : role === 'bakery' ? ['confirmed', 'preparing', 'ready'].includes(o.status) : false;
    const other = role === 'bakery' ? 'the customer' : d.bakery.name;
    const timeline = h`<ol class="track" aria-label="Order progress">${flow.map((s) => { const e = evt(s); const cls = e ? (s === cur && !cancelled ? 'now' : 'done') : ''; return h`<li class="${cls}" ${s === cur && !cancelled ? 'aria-current="step"' : ''}>${stepLabel(s, o.fulfilment)}${e ? h`<time>${fmtDateTime(e.created_at)}${e.note && e.actor_role !== 'system' ? ` · ${e.note}` : ''}</time>` : ''}</li>`; })}
      ${cancelled ? h`<li class="now" style="color:var(--bad)">Cancelled<time>${o.cancel_reason || ''}${o.cancelled_by ? ` (by ${o.cancelled_by})` : ''}</time></li>` : ''}</ol>`;
    const delivery = o.fulfilment === 'delivery';
    // The bakery's part ends when the cake is ready. The delivery service moves the rest along, or the admin does.
    const canAdvance = !!NEXT_LABEL(o) && (delivery && o.status === 'ready' ? role === 'admin' && !!d.rider && !d.courier?.booked
      : o.status === 'out_for_delivery' ? role === 'admin' : role === 'bakery');
    const needsRider = delivery && !d.rider && ['confirmed', 'preparing', 'ready'].includes(o.status);
    const inDelivery = delivery && ['confirmed', 'preparing', 'ready', 'out_for_delivery'].includes(o.status);
    const cr = d.courier;
    const autoCard = role === 'admin' && inDelivery && cr?.on ? h`<div class="card"><h2>Automatic delivery</h2>
        ${cr.error && !cr.booked ? h`<p class="form-alert">${cr.error}</p>` : ''}
        <p>${cr.booked ? h`Booked with Borzo${cr.courier_order_id ? ` (#${cr.courier_order_id})` : ''}.${cr.cost ? ` Cost: ${money(cr.cost)}.` : ''}` : cr.manual ? 'Turned off for this order. Add a rider below, or book again.' : `A rider will be booked by itself, to collect at about ${fmtDateTime(d.collect_at)}.`}</p>
        <div class="row">${cr.booked ? h`<button class="btn ghost sm" type="button" data-courier="cancel">Cancel this rider</button>` : o.status !== 'out_for_delivery' ? h`<button class="btn sm" type="button" data-courier="book">Book a rider now</button>` : ''}</div></div>` : '';
    const trackCard = inDelivery && role !== 'bakery' ? h`<div class="card" id="track" hidden><h2 id="track-label"></h2><div id="map" hidden></div><p class="small muted" id="track-at" style="margin:.6rem 0 0"></p></div>` : '';
    const riderForm = role === 'admin' && delivery && !(cr?.on && (cr.booked || !cr.error && !cr.manual)) && ['confirmed', 'preparing', 'ready', 'out_for_delivery'].includes(o.status) ? h`<form class="card" id="rider" novalidate><p class="form-alert" hidden role="alert"></p>
        <h2>${d.rider ? 'Rider' : 'Book a rider'}</h2>
        <dl class="kv"><dt>Collect from</dt><dd>${d.bakery.name}, ${d.bakery.contact?.address || ''}<br><a href="tel:${d.bakery.contact?.phone}">${d.bakery.contact?.phone}</a></dd>
          <dt>Deliver to</dt><dd>${d.customer?.name}, ${d.customer?.address || ''}<br><a href="tel:${d.customer?.phone}">${d.customer?.phone}</a></dd><dt>Reach by</dt><dd>${fmtDate(o.delivery_date)} at ${fmtTime(o.delivery_time)}</dd></dl>
        <p class="muted small" style="margin:.8rem 0">Book the rider in your courier app, then fill this in. The bakery and the customer will see it.</p>
        <div class="two"><label class="field"><span>Rider’s name</span><input type="text" name="name" maxlength="80" value="${d.rider?.name || ''}" required></label>
          <label class="field"><span>Rider’s phone</span><input type="tel" name="phone" inputmode="tel" value="${d.rider?.phone || ''}" required></label></div>
        <label class="field"><span>Tracking link (optional)</span><input type="text" inputmode="url" name="link" maxlength="500" value="${d.rider?.link || ''}" placeholder="https://"></label>
        <button class="btn ${d.rider ? 'ghost' : 'primary'}" type="submit">Save rider</button></form>` : '';
    const vehicleCard = role === 'admin' && needsRider && !cr?.booked ? h`<div class="card flat"><h3>Vehicle</h3><p style="margin:0 0 .6rem">${d.vehicle === 'car' ? '🚗 This order goes by car.' : '🛵 This order goes by scooter.'}</p><button class="btn ghost sm" type="button" id="vehicle">Change to ${d.vehicle === 'car' ? 'scooter' : 'car'}</button><p class="small muted" style="margin:.6rem 0 0">The customer’s delivery charge stays the same.</p></div>` : '';
    const riderCard = role !== 'admin' && d.rider ? h`<div class="card"><h3>Rider</h3><dl class="kv"><dt>Name</dt><dd>${d.rider.name}</dd><dt>Phone</dt><dd><a href="tel:${d.rider.phone}">${d.rider.phone}</a></dd></dl>${d.rider.link && o.status === 'out_for_delivery' ? h`<p style="margin:.8rem 0 0"><a class="btn sm" href="${d.rider.link}" target="_blank" rel="noopener noreferrer">Track the rider</a></p>` : ''}</div>`
      : role === 'bakery' && needsRider ? h`<div class="card flat"><h3>Rider</h3><p class="small muted" style="margin:0">We send a rider to you. Please have the cake ready by <b>${fmtDateTime(d.collect_at)}</b>. You don’t need to do anything else.</p></div>` : '';
    // Photo of the finished cake: the customer can ask for it, and the bakery can add it without being asked.
    const thing = isItem(r.cake_type) ? 'order' : 'cake';
    const canAdd = role === 'bakery' && ['preparing', 'ready', 'out_for_delivery', 'delivered', 'completed'].includes(o.status) && d.photos.length < 4;
    const canAsk = role === 'customer' && !d.photos.length && ['ready', 'out_for_delivery'].includes(o.status);
    const photoCard = d.photos.length || canAdd || canAsk ? h`<div class="card" id="photo-card"><h2>Photo of the finished ${thing}</h2>
        ${d.photos.length ? imgs(d.photos, 'refs big', `The finished ${thing}`) : ''}
        ${canAsk ? (d.photo_asked ? h`<p style="margin:0">You asked for a photo. We’ll notify you when the bakery adds it.</p>` : h`<p class="muted">Would you like to see your ${thing} before it reaches you?</p><button class="btn" type="button" id="ask-photo">Ask for a photo</button>`) : ''}
        ${canAdd ? h`${d.photo_asked && !d.photos.length ? h`<div class="note-box" style="margin-bottom:.8rem"><b>The customer asked for a photo.</b></div>` : ''}
          <form id="photo-form" novalidate><p class="form-alert" hidden role="alert"></p>${uploaderHtml('fin', { label: d.photos.length ? 'Add another photo' : 'Add a photo', field: 'images', hint: 'Take it before the order leaves you. It also protects you if something is damaged on the way.' })}<button class="btn dark sm" type="submit">Send to the customer</button>
          <p class="small muted" style="margin:.6rem 0 0">Only this customer and our team can see it.</p></form>` : ''}</div>` : '';
    const online = o.payment_method === 'online';
    const payText = role === 'bakery'
      ? (d.payout?.paid_at ? `We paid you ${money(d.payout.amount)} on ${fmtDate(d.payout.paid_at)}.${d.payout.reference ? ` Reference: ${d.payout.reference}.` : ''}` : cancelled ? '' : online ? 'The customer has paid us. We send your money after the order is completed.' : 'The customer pays when they get the cake.')
      : online ? ({ paid: 'Paid online.', refund_due: 'Paid online. A refund is due and our team will send it.', refunded: 'Refunded.' }[o.payment_status] || 'Online payment pending.')
        : cancelled ? '' : 'Pay when you get your cake.';
    const back = role === 'bakery' ? h`<a href="#/bakery/dashboard?tab=orders">← Orders</a>` : role === 'admin' ? h`<a href="#/admin/orders">← All orders</a>` : h`<a href="#/dashboard">← My cakes</a>`;
    return { html: h`<section class="page">
      <p>${back}</p>
      <div class="page-head"><div><h1>${role === 'bakery' ? `${typeName(r.cake_type)} · ${q.confirmed_flavor}` : d.bakery.name}</h1><div class="status-line">${statusBadge(o.status)}${demoBadge(o.is_demo)}<span class="meta">Order #${o.id} · ${fmtDate(o.delivery_date)} at ${fmtTime(o.delivery_time)} · ${FUL[o.fulfilment] || ''}</span></div></div>
        <div class="row">${canAdvance ? h`<button class="btn primary" id="advance">${NEXT_LABEL(o)}</button>` : ''}${role === 'customer' && ['out_for_delivery', 'delivered'].includes(o.status) ? h`<button class="btn primary" id="received">I received my cake</button>` : ''}</div></div>
      ${role === 'customer' && o.status === 'delivered' ? h`<div class="note-box" style="margin-bottom:1rem">Your cake was marked ${o.fulfilment === 'pickup' ? 'handed over' : 'delivered'}. Please confirm you have it. If you don’t, it’s completed automatically after a day.</div>` : ''}
      <div class="two-col"><div class="stack">
        ${trackCard}${autoCard}${riderForm}
        ${d.photo_asked || d.photos.length ? photoCard : ''}
        <div class="card"><h2>Progress</h2>${timeline}</div>
        ${d.photo_asked || d.photos.length ? '' : photoCard}
        ${d.review ? h`<div class="card"><h2>${role === 'customer' ? 'Your review' : 'Customer review'}</h2><div>${stars(d.review.rating)} <b>${d.review.title || ''}</b></div>${d.review.body ? h`<p>${d.review.body}</p>` : ''}${d.review.reply ? h`<div class="note-box"><b>Bakery reply</b><br>${d.review.reply}</div>` : ''}</div>` : ''}
        ${d.can_review ? h`<div class="card"><h2>How was ${d.bakery.name}?</h2><p class="muted small">Your review helps other customers choose, and helps the bakery.</p>${reviewFormHtml(o.id)}</div>` : ''}
      </div>
      <aside class="stack">
        <div class="card"><h3>Order</h3>${r.images.length ? imgs(r.images.slice(0, 3), 'refs') : ''}
          <dl class="kv" style="margin-top:.8rem"><dt>${isItem(r.cake_type) ? r.cake_type : 'Cake'}</dt><dd>${quoteSize(q, r.cake_type)}</dd>${r.shape ? h`<dt>Shape</dt><dd>${r.shape}</dd>` : ''}<dt>Design</dt><dd>${q.feasibility === 'yes' ? 'As shown' : 'With changes'}</dd></dl>
          ${q.design_note ? h`<p class="small"><b>Design note:</b> ${q.design_note}</p>` : ''}${r.design_notes ? h`<p class="small"><b>Requested:</b> ${r.design_notes}</p>` : ''}
          <table class="breakdown" style="margin-top:.8rem">${q.breakdown.map((l) => h`<tr><td>${l.label}</td><td>${money(l.amount)}</td></tr>`)}${role !== 'bakery' && o.delivery_charge ? h`<tr><td>Delivery</td><td>${money(o.delivery_charge)}</td></tr>` : ''}${role === 'bakery' && o.commission_amount ? h`<tr><td>Commission</td><td>−${money(o.commission_amount)}</td></tr>` : ''}<tr class="sum"><td>${role === 'bakery' ? 'You get' : 'Total'}</td><td>${money(role === 'bakery' ? d.payout?.amount : o.total)}</td></tr></table>
          <p class="small muted">${payText}</p></div>
        ${vehicleCard}${riderCard}
        ${role !== 'bakery' && d.bakery.contact ? h`<div class="card"><h3>Contact ${d.bakery.name}</h3><dl class="kv"><dt>Phone</dt><dd><a href="tel:${d.bakery.contact.phone}">${d.bakery.contact.phone}</a></dd>${d.bakery.contact.address ? h`<dt>${o.fulfilment === 'pickup' ? 'Pickup from' : 'Bakery'}</dt><dd>${d.bakery.contact.address}</dd>` : ''}</dl></div>` : ''}
        ${d.customer ? h`<div class="card"><h3>Customer details</h3><dl class="kv"><dt>Name</dt><dd>${d.customer.name}</dd><dt>Phone</dt><dd><a href="tel:${d.customer.phone}">${d.customer.phone}</a></dd>${d.customer.address ? h`<dt>Deliver to</dt><dd>${d.customer.address}</dd>` : ''}</dl>${d.customer.note ? h`<p class="small"><b>Note:</b> ${d.customer.note}</p>` : ''}<p class="small muted">Use these details only for this order.</p></div>` : ''}
        ${role !== 'admin' && o.status !== 'pending_booking' ? h`<div class="card flat"><h3>Need help?</h3><div class="row">${canCancel ? h`<button class="btn ghost sm" id="cancel">Cancel order</button>` : ''}<button class="btn ghost sm" id="issue">Report a problem</button>${o.status !== 'cancelled' ? h`<button class="btn ghost sm" id="dispute">Open a dispute</button>` : ''}</div>
          <p class="small muted" style="margin-top:.6rem">Cancelling or disputing with ${other} is reviewed by our team.</p></div>` : ''}
      </aside></div></section>`,
    setup: (app) => {
      app.addEventListener('click', zoom);
      const reload = () => go(`#/orders/${params.id}`);
      bindReviewForms(app, reload);
      $('#advance', app)?.addEventListener('click', async () => {
        const note = await dialog({ title: NEXT_LABEL(o), body: `The customer is notified straight away.`, confirm: 'Update status', input: { label: 'Note for the customer (optional)', placeholder: 'e.g. Rider is on the way' } });
        if (note === null) return;
        try { await POST(`/api/orders/${o.id}/status`, { note: note || null }); toast('Status updated.'); reload(); } catch (er) { toast(er.message, 'error'); }
      });
      $('#ask-photo', app)?.addEventListener('click', async (e) => {
        e.target.disabled = true;
        try { await POST(`/api/orders/${o.id}/photo-request`); toast('We’ve asked the bakery for a photo.'); reload(); } catch (er) { toast(er.message, 'error'); e.target.disabled = false; }
      });
      const pf = $('#photo-form', app);
      if (pf) {
        const up = initUploader(app, 'fin', { max: 4 - d.photos.length });
        pf.addEventListener('submit', (e) => { e.preventDefault(); submitting(pf, async () => {
          if (!up.files().length) throw new ApiError(400, 'Please choose a photo.', { images: 'Please choose a photo.' });
          const fd = new FormData(); up.files().forEach((x) => fd.append('images', x, x.name || 'photo.jpg'));
          await api('POST', `/api/orders/${o.id}/photos`, fd); toast('Photo sent to the customer.'); reload();
        }); });
      }
      if (inDelivery) onLeave(followDelivery(app, o, d.rider?.name || null, reload));
      $('[data-courier]', app)?.addEventListener('click', async (e) => {
        const act = e.target.dataset.courier;
        if (!await dialog(act === 'cancel' ? { title: 'Cancel this rider?', body: 'Borzo may charge a cancellation fee. You will need to add a rider yourself or book again.', confirm: 'Cancel rider', cancel: 'Keep', danger: true } : { title: 'Book a rider now?', body: 'Borzo charges your account for this delivery.', confirm: 'Book rider' })) return;
        e.target.disabled = true;
        try { await POST(`/api/admin/orders/${o.id}/courier`, { action: act }); toast(act === 'cancel' ? 'Rider cancelled.' : 'Booked. Finding a rider.'); } catch (er) { toast(er.message, 'error'); }
        reload();
      });
      $('#vehicle', app)?.addEventListener('click', async () => { try { await POST(`/api/admin/orders/${o.id}/vehicle`, { vehicle: d.vehicle === 'car' ? 'scooter' : 'car' }); toast('Vehicle changed.'); } catch (er) { toast(er.message, 'error'); } reload(); });
      const rf = $('#rider', app);
      rf?.addEventListener('submit', (e) => { e.preventDefault(); submitting(rf, async () => { await POST(`/api/admin/orders/${o.id}/rider`, { name: val(rf, 'name'), phone: val(rf, 'phone'), link: val(rf, 'link') || null }); toast('Rider saved. The bakery has been told.'); reload(); }); });
      $('#received', app)?.addEventListener('click', async () => { try { await POST(`/api/orders/${o.id}/complete`); toast('Thanks for confirming!'); reload(); } catch (er) { toast(er.message, 'error'); } });
      $('#cancel', app)?.addEventListener('click', async () => {
        const reason = await dialog({ title: 'Cancel this order?', body: role === 'customer' ? 'The bakery will be told. If you paid online, our team will arrange your refund.' : 'The customer will be told, and you’ll be asked about it by our team.', confirm: 'Cancel order', cancel: 'Keep order', danger: true, input: { label: 'Why are you cancelling?', required: true, min: 5, error: 'Please give a reason (at least 5 characters).' } });
        if (!reason) return;
        try { await POST(`/api/orders/${o.id}/cancel`, { reason }); toast('Order cancelled.'); reload(); } catch (er) { toast(er.message, 'error'); }
      });
      $('#issue', app)?.addEventListener('click', () => report(o.id, 'issue'));
      $('#dispute', app)?.addEventListener('click', () => report(o.id, 'dispute'));
    } };
  }, { roles: ['customer', 'bakery', 'admin'], title: 'Order' });

  // ---------- Reviews & ratings ----------
  route('/reviews', async () => {
    const d = await GET('/api/reviews/mine');
    if (d.role === 'bakery') {
      const avg = d.received.length ? (d.received.reduce((s, x) => s + x.rating, 0) / d.received.length).toFixed(1) : null;
      return { html: h`<section class="page mid"><p><a href="#/bakery/dashboard">← Dashboard</a></p><div class="page-head"><h1>Your reviews</h1>${avg ? h`<div class="row">${stars(avg, 'lg')}<b>${avg}</b><span class="meta">${d.received.length} review${d.received.length === 1 ? '' : 's'}</span></div>` : ''}</div>
        ${d.received.length ? h`<div class="stack">${d.received.map((x) => h`<article class="card flat"><div class="row between"><div>${stars(x.rating)} <b>${x.title || ''}</b></div><span class="meta">${demoBadge(x.is_demo)} ${fmtDate(x.created_at)}</span></div>
          ${x.body ? h`<p>${x.body}</p>` : ''}<p class="meta" style="margin:0">${x.reviewer}${x.design_rating ? ` · design ${x.design_rating}/5` : ''}${x.punctuality_rating ? ` · punctuality ${x.punctuality_rating}/5` : ''}</p>
          ${x.reply ? h`<div class="note-box" style="margin-top:.7rem"><b>Your reply</b><br>${x.reply}</div>` : h`<form class="row reply" data-id="${x.id}" style="margin-top:.7rem;flex-wrap:nowrap"><label class="sr" for="rp${x.id}">Reply to this review</label><input id="rp${x.id}" type="text" name="reply" maxlength="800" placeholder="Reply publicly…" required><button class="btn dark sm" type="submit">Reply</button></form>`}</article>`)}</div>`
    : h`<div class="empty"><h2>No reviews yet</h2><p>Customers can review you after a completed order. Reviews are always real and never added by us.</p></div>`}</section>`,
      setup: (app) => app.addEventListener('submit', (e) => { const f = e.target.closest('form.reply'); if (!f) return; e.preventDefault(); submitting(f, async () => { await POST(`/api/reviews/${f.dataset.id}/reply`, { reply: val(f, 'reply') }); toast('Reply posted.'); go('#/reviews'); }); }) };
    }
    return { html: h`<section class="page mid"><h1>Reviews &amp; ratings</h1>
      ${d.pending.length ? h`<h2>Waiting for your review</h2><div class="stack">${d.pending.map((p) => h`<div class="card"><h3>${p.bakery_name} <span class="meta" style="font-family:var(--f-body)">· ${fmtDate(p.delivery_date)}</span></h3>${reviewFormHtml(p.order_id)}</div>`)}</div>` : ''}
      <h2 style="margin-top:1.6rem">Your reviews</h2>
      ${d.written.length ? h`<div class="stack">${d.written.map((x) => h`<article class="card flat"><div class="row between"><div><a href="#/bakeries/${x.bakery_id}"><b>${x.bakery_name}</b></a><br>${stars(x.rating)} <b>${x.title || ''}</b></div><span class="meta">${fmtDate(x.created_at)}</span></div>${x.body ? h`<p>${x.body}</p>` : ''}${x.hidden ? h`<p class="small muted">This review was hidden by our team.</p>` : ''}${x.reply ? h`<div class="note-box"><b>Reply from ${x.bakery_name}</b><br>${x.reply}</div>` : ''}</article>`)}</div>`
    : h`<div class="empty"><p>${d.pending.length ? '' : 'You haven’t reviewed an order yet. Once a cake is delivered, you can rate the bakery here.'}</p></div>`}</section>`,
    setup: (app) => bindReviewForms(app, () => go('#/reviews')) };
  }, { roles: ['customer', 'bakery'], title: 'Reviews' });
}
