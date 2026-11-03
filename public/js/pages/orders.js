// Booking & checkout, order tracking, reviews and ratings, issue reporting.
import { ApiError, h, state, GET, POST, $, $$, go, imgUrl, money, stars, demoBadge, fmtDate, fmtTime, fmtDateTime, ago, submitting, val, toast, dialog, statusBadge, STATUS_LABEL, sizeText } from '../core.js';
import { chips, imgs } from '../ui.js';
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
    s.onload = res; s.onerror = () => rej(new Error('Could not load the payment window. Check your connection or pay at delivery/pickup.'));
    document.head.appendChild(s);
  });
}

const stepLabel = (s, ful) => ({ confirmed: 'Order confirmed', preparing: 'Being prepared', ready: ful === 'pickup' ? 'Ready for pickup' : 'Ready', out_for_delivery: 'Out for delivery', delivered: ful === 'pickup' ? 'Handed over' : 'Delivered', completed: 'Completed' }[s]);
const NEXT_LABEL = (o) => ({ confirmed: 'Start preparing', preparing: 'Mark as ready', ready: o.fulfilment === 'pickup' ? 'Mark as handed over' : 'Mark out for delivery', out_for_delivery: 'Mark as delivered' }[o.status]);

export function registerOrders(route) {
  // ---------- Booking & checkout ----------
  route('/checkout/:id', async ({ params, onLeave }) => {
    const d = await GET(`/api/orders/${params.id}`);
    const o = d.order;
    if (o.status !== 'pending_booking') return go(`#/orders/${o.id}`);
    const q = d.quote; const r = d.request; const b = d.bakery;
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
        <label class="field" id="addr" data-field="delivery_address"><span>Delivery address</span><textarea name="delivery_address" maxlength="300" style="min-height:84px" autocomplete="street-address">${r.delivery_address || ''}</textarea><small class="hint">Shared only with ${b.name}, now that you’re booking.</small></label>
        <label class="field"><span>Note for the bakery (optional)</span><textarea name="customer_note" maxlength="500" style="min-height:70px" placeholder="Name on the cake, gate code, best time to call…"></textarea></label>
        <fieldset class="field" data-field="payment_method"><legend>Payment</legend>
          <label class="checkline"><input type="radio" name="payment_method" value="pay_later" checked><span><b>Pay the bakery at delivery or pickup</b><br><small class="muted">No payment is taken on this site.</small></span></label>
          ${state.config.payments_enabled ? h`<label class="checkline"><input type="radio" name="payment_method" value="online"><span><b>Pay online now</b><br><small class="muted">Secure payment through our payment partner.</small></span></label>` : ''}</fieldset>
        <div class="sticky-sum"><div><span class="muted small">Total payable</span><br><b id="tot">${money(o.total)}</b></div><button class="btn primary" type="submit">Confirm booking</button></div>
        <p class="row" style="margin-top:.8rem"><button class="btn ghost sm" type="button" id="release">Cancel and release this quotation</button></p>
      </form>
      <aside class="stack"><div class="card"><h3>${b.name} ${demoBadge(b.is_demo)}</h3>
        <dl class="kv"><dt>Cake</dt><dd>${q.confirmed_flavor}, ${q.confirmed_weight_kg} kg</dd><dt>For</dt><dd>${fmtDate(o.delivery_date)} at ${fmtTime(o.delivery_time)}</dd><dt>Design</dt><dd>${q.feasibility === 'yes' ? 'Can make as shown' : 'With changes'}</dd></dl>
        ${q.design_note ? h`<p class="small"><b>Design note:</b> ${q.design_note}</p>` : ''}
        <table class="breakdown" style="margin-top:.8rem">${q.breakdown.map((l) => h`<tr><td>${l.label}</td><td>${money(l.amount)}</td></tr>`)}<tr id="drow"><td>Delivery</td><td id="dch">${money(q.delivery_charge)}</td></tr><tr class="sum"><td>Total payable</td><td id="tot2">${money(o.total)}</td></tr></table>
        <p class="small muted">Booking confirms your order with the bakery. You can still cancel from the order page while it’s being prepared.</p></div></aside></div></section>`,
    setup: (app) => {
      const f = $('#f', app);
      const sync = () => {
        const del = val(f, 'fulfilment') === 'delivery';
        $('#addr', app).hidden = !del; $('#drow', app).hidden = !del;
        const t = money(q.cake_price + (del ? q.delivery_charge : 0)); $('#tot', app).textContent = t; $('#tot2', app).textContent = t;
      };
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
          const res = await POST(`/api/orders/${o.id}/confirm`, { fulfilment: val(f, 'fulfilment'), contact_name: val(f, 'contact_name'), contact_phone: val(f, 'contact_phone'), delivery_address: val(f, 'delivery_address') || null, customer_note: val(f, 'customer_note') || null, payment_method: val(f, 'payment_method') });
          if (res.requires_payment) {
            await loadRazorpay();
            const p = await POST(`/api/orders/${o.id}/pay/create`);
            await new Promise((resolve) => {
              new window.Razorpay({ key: p.key, order_id: p.gateway_order_id, amount: p.amount, currency: p.currency, name: state.config.brand, description: `Cake from ${b.name}`,
                prefill: { name: val(f, 'contact_name'), contact: val(f, 'contact_phone'), email: state.me.email },
                handler: async (resp) => { try { await POST(`/api/orders/${o.id}/pay/verify`, { payment_id: resp.razorpay_payment_id, signature: resp.razorpay_signature }); toast('Payment received. Order confirmed!'); go(`#/orders/${o.id}`); } catch (er) { toast(er.message, 'error'); } resolve(); },
                modal: { ondismiss: () => { toast('Payment not completed. You can try again, or pay at delivery/pickup.', 'error'); resolve(); } } }).open();
            });
            return;
          }
          toast('Booking confirmed!'); go(`#/orders/${o.id}`);
        });
      });
    } };
  }, { roles: ['customer'], title: 'Booking' });

  // ---------- Order tracking ----------
  route('/orders/:id', async ({ params }) => {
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
    const back = role === 'bakery' ? h`<a href="#/bakery/dashboard?tab=orders">← Orders</a>` : role === 'admin' ? h`<a href="#/admin/orders">← All orders</a>` : h`<a href="#/dashboard">← My cakes</a>`;
    return { html: h`<section class="page">
      <p>${back}</p>
      <div class="page-head"><div><h1>${role === 'bakery' ? `${r.cake_type} · ${q.confirmed_flavor}` : d.bakery.name}</h1><div class="status-line">${statusBadge(o.status)}${demoBadge(o.is_demo)}<span class="meta">Order #${o.id} · ${fmtDate(o.delivery_date)} at ${fmtTime(o.delivery_time)} · ${FUL[o.fulfilment] || ''}</span></div></div>
        <div class="row">${role === 'bakery' && NEXT_LABEL(o) ? h`<button class="btn primary" id="advance">${NEXT_LABEL(o)}</button>` : ''}${role === 'customer' && o.status === 'delivered' ? h`<button class="btn primary" id="received">I received my cake</button>` : ''}</div></div>
      ${role === 'customer' && o.status === 'delivered' ? h`<div class="note-box" style="margin-bottom:1rem">Your cake was marked ${o.fulfilment === 'pickup' ? 'handed over' : 'delivered'}. Please confirm you have it. If you don’t, it’s completed automatically after a day.</div>` : ''}
      <div class="two-col"><div class="stack">
        <div class="card"><h2>Progress</h2>${timeline}</div>
        ${d.review ? h`<div class="card"><h2>${role === 'customer' ? 'Your review' : 'Customer review'}</h2><div>${stars(d.review.rating)} <b>${d.review.title || ''}</b></div>${d.review.body ? h`<p>${d.review.body}</p>` : ''}${d.review.reply ? h`<div class="note-box"><b>Bakery reply</b><br>${d.review.reply}</div>` : ''}</div>` : ''}
        ${d.can_review ? h`<div class="card"><h2>How was ${d.bakery.name}?</h2><p class="muted small">Your review helps other customers choose, and helps the bakery.</p>${reviewFormHtml(o.id)}</div>` : ''}
      </div>
      <aside class="stack">
        <div class="card"><h3>Order</h3>${r.images.length ? imgs(r.images.slice(0, 3), 'refs') : ''}
          <dl class="kv" style="margin-top:.8rem"><dt>Cake</dt><dd>${q.confirmed_flavor}, ${q.confirmed_weight_kg} kg${q.confirmed_servings ? ` (${q.confirmed_servings} servings)` : ''}</dd>${r.shape ? h`<dt>Shape</dt><dd>${r.shape}</dd>` : ''}<dt>Design</dt><dd>${q.feasibility === 'yes' ? 'As shown' : 'With changes'}</dd></dl>
          ${q.design_note ? h`<p class="small"><b>Design note:</b> ${q.design_note}</p>` : ''}${r.design_notes ? h`<p class="small"><b>Requested:</b> ${r.design_notes}</p>` : ''}
          <table class="breakdown" style="margin-top:.8rem">${q.breakdown.map((l) => h`<tr><td>${l.label}</td><td>${money(l.amount)}</td></tr>`)}${o.delivery_charge ? h`<tr><td>Delivery</td><td>${money(o.delivery_charge)}</td></tr>` : ''}<tr class="sum"><td>Total</td><td>${money(o.total)}</td></tr></table>
          <p class="small muted">${o.payment_method === 'online' ? (o.payment_status === 'paid' ? 'Paid online.' : 'Online payment pending.') : 'Pay the bakery at delivery or pickup.'}${o.payment_status === 'refund_due' ? ' A refund is due and our team will arrange it.' : ''}</p></div>
        ${role === 'customer' && d.bakery.contact ? h`<div class="card"><h3>Contact ${d.bakery.name}</h3><dl class="kv"><dt>Phone</dt><dd><a href="tel:${d.bakery.contact.phone}">${d.bakery.contact.phone}</a></dd>${d.bakery.contact.address ? h`<dt>${o.fulfilment === 'pickup' ? 'Pickup from' : 'Bakery'}</dt><dd>${d.bakery.contact.address}</dd>` : ''}</dl></div>` : ''}
        ${d.customer ? h`<div class="card"><h3>Customer details</h3><dl class="kv"><dt>Name</dt><dd>${d.customer.name}</dd><dt>Phone</dt><dd><a href="tel:${d.customer.phone}">${d.customer.phone}</a></dd>${d.customer.address ? h`<dt>Deliver to</dt><dd>${d.customer.address}</dd>` : ''}</dl>${d.customer.note ? h`<p class="small"><b>Note:</b> ${d.customer.note}</p>` : ''}<p class="small muted">Use these details only for this order.</p></div>` : ''}
        ${role !== 'admin' && o.status !== 'pending_booking' ? h`<div class="card flat"><h3>Need help?</h3><div class="row">${canCancel ? h`<button class="btn ghost sm" id="cancel">Cancel order</button>` : ''}<button class="btn ghost sm" id="issue">Report a problem</button>${o.status !== 'cancelled' ? h`<button class="btn ghost sm" id="dispute">Open a dispute</button>` : ''}</div>
          <p class="small muted" style="margin-top:.6rem">Cancelling or disputing with ${other} is reviewed by our team.</p></div>` : ''}
      </aside></div></section>`,
    setup: (app) => {
      app.addEventListener('click', zoom);
      const reload = () => go(`#/orders/${params.id}`);
      bindReviewForms(app, reload);
      $('#advance', app)?.addEventListener('click', async () => {
        const note = await dialog({ title: NEXT_LABEL(o), body: `${role === 'bakery' ? 'The customer is notified straight away.' : ''}`, confirm: 'Update status', input: { label: 'Note for the customer (optional)', placeholder: 'e.g. Rider is on the way' } });
        if (note === null) return;
        try { await POST(`/api/orders/${o.id}/status`, { note: note || null }); toast('Status updated.'); reload(); } catch (er) { toast(er.message, 'error'); }
      });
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
