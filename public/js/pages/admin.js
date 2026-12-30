// Administrator console: overview, bakery verification, accounts, requests, orders, disputes, reviews, settings, cities.
import { render, h, state, GET, POST, PUT, $, $$, go, imgUrl, money, stars, demoBadge, fmtDate, fmtTime, fmtDateTime, ago, submitting, val, checked, toast, dialog, statusBadge, STATUS_LABEL, PAY_LABEL } from '../core.js';
import { options, tabs, imgs } from '../ui.js';
import { zoom } from './public.js';

const VEHICLE = { scooter: '🛵 Scooter', car: '🚗 Car' };
const SECTIONS = [['', 'Overview'], ['bakeries', 'Bakeries'], ['requests', 'Requests'], ['orders', 'Orders'], ['deliveries', 'Deliveries'], ['payments', 'Payments'], ['disputes', 'Disputes'], ['users', 'Accounts'], ['reviews', 'Reviews'], ['settings', 'Settings'], ['cities', 'Cities']];
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const BK_STATUS = { pending: ['pending_booking', 'Pending'], approved: ['confirmed', 'Approved'], rejected: ['cancelled', 'Rejected'], suspended: ['cancelled', 'Suspended'] };
const bkBadge = (s) => statusBadge(BK_STATUS[s]?.[0] || s, BK_STATUS[s]?.[1] || s);
const bars = (series, cls) => { const max = Math.max(1, ...series.map((x) => x.n)); return h`<div class="bars ${cls}" role="img" aria-label="Last 14 days: ${series.map((x) => x.n).join(', ')}">${series.map((x) => h`<i style="height:${Math.max(3, (x.n / max) * 100)}%" title="${fmtDate(x.day)}: ${x.n}"></i>`)}</div><div class="bar-label"><span>${fmtDate(series[0].day).replace(/^\w+, /, '')}</span><span>Today</span></div>`; };
/** On a phone the details open below the list, so scroll to them. */
const reveal = (el) => { if (el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
const isOn = (v) => v === true || v === 'true' || v === 1 || v === '1';

const shell = (section, body) => h`<section class="page">
  <div class="page-head"><h1>Admin</h1><span class="meta">Signed in as ${state.me.email}</span></div>
  ${tabs(SECTIONS.map(([k, l]) => [k ? `#/admin/${k}` : '#/admin', l]), section ? `#/admin/${section}` : '#/admin')}${body}</section>`;

const load = {
  async '' () {
    const o = await GET('/api/admin/overview');
    const attention = [
      o.bakeries.pending && h`<a class="note-box" href="#/admin/bakeries?status=pending" style="display:block;text-decoration:none"><b>${o.bakeries.pending}</b> bakery registration${o.bakeries.pending === 1 ? '' : 's'} awaiting verification</a>`,
      o.riders_needed && h`<a class="note-box" href="#/admin/deliveries" style="display:block;text-decoration:none"><b>${o.riders_needed}</b> order${o.riders_needed === 1 ? ' needs' : 's need'} a rider</a>`,
      o.refunds_due && h`<a class="note-box" href="#/admin/payments" style="display:block;text-decoration:none"><b>${o.refunds_due}</b> refund${o.refunds_due === 1 ? '' : 's'} to send</a>`,
      o.payouts_due && h`<a class="note-box" href="#/admin/payments" style="display:block;text-decoration:none"><b>${o.payouts_due}</b> bakery payment${o.payouts_due === 1 ? '' : 's'} to send</a>`,
      o.open_reports && h`<a class="note-box" href="#/admin/disputes" style="display:block;text-decoration:none"><b>${o.open_reports}</b> open report${o.open_reports === 1 ? '' : 's'} or dispute${o.open_reports === 1 ? '' : 's'}</a>`,
      o.requests.unmatched && h`<a class="note-box info" href="#/admin/requests" style="display:block;text-decoration:none"><b>${o.requests.unmatched}</b> request${o.requests.unmatched === 1 ? ' has' : 's have'} no matching bakery. These are gaps to recruit for.</a>`,
    ].filter(Boolean);
    return { html: shell('', h`
      ${attention.length ? h`<div class="stack" style="margin-bottom:1rem">${attention}</div>` : ''}
      <div class="kpis"><div class="kpi"><b>${o.users.customers}</b><span>Customers</span></div><div class="kpi"><b>${o.bakeries.approved}</b><span>Verified bakeries</span></div><div class="kpi"><b>${o.requests.total}</b><span>Requests (${o.requests.last7} this week)</span></div><div class="kpi"><b>${o.quotes.total}</b><span>Quotations</span></div></div>
      <div class="kpis" style="margin-top:.75rem"><div class="kpi"><b>${pct(o.quotes.quote_rate)}</b><span>Matched requests that got a quote</span></div><div class="kpi"><b>${o.quotes.avg_per_quoted_request ? o.quotes.avg_per_quoted_request.toFixed(1) : '—'}</b><span>Quotes per quoted request</span></div><div class="kpi"><b>${o.orders.booked}</b><span>Orders booked (${pct(o.orders.conversion)} of requests)</span></div><div class="kpi"><b>${money(o.orders.gmv)}</b><span>Booked order value</span></div></div>
      <div class="grid g3" style="margin-top:1rem"><div class="card"><h3>Requests, 14 days</h3>${bars(o.series.requests, '')}</div><div class="card"><h3>Quotations, 14 days</h3>${bars(o.series.quotes, 'q')}</div><div class="card"><h3>Orders booked, 14 days</h3>${bars(o.series.orders, 'o')}</div></div>
      <div class="grid g2" style="margin-top:1rem">
        <div class="card"><h3>By city</h3>${o.by_city.length ? h`<table class="data"><tbody>${o.by_city.map((c) => h`<tr><td>${c.name}</td><td class="right">${c.requests} request${c.requests === 1 ? '' : 's'}</td></tr>`)}</tbody></table>` : h`<p class="muted">No cities yet.</p>`}</div>
        <div class="card"><h3>Busiest areas</h3>${o.top_areas.length ? h`<table class="data"><thead><tr><th>Area</th><th class="right">Requests</th><th class="right">No bakery match</th></tr></thead><tbody>${o.top_areas.map((a) => h`<tr><td>${a.name}</td><td class="right">${a.requests}</td><td class="right">${a.unmatched || 0}</td></tr>`)}</tbody></table>` : h`<p class="muted">Nothing yet.</p>`}</div></div>
      <div class="grid g2" style="margin-top:1rem"><div class="card"><h3>Bakeries</h3><dl class="kv"><dt>Approved</dt><dd>${o.bakeries.approved}</dd><dt>Pending</dt><dd>${o.bakeries.pending}</dd><dt>Suspended</dt><dd>${o.bakeries.suspended}</dd><dt>Rejected</dt><dd>${o.bakeries.rejected}</dd></dl></div>
        <div class="card"><h3>Orders</h3><dl class="kv"><dt>Completed</dt><dd>${o.orders.completed}</dd><dt>Cancelled after booking</dt><dd>${o.orders.cancelled}</dd><dt>Platform commission earned</dt><dd>${money(o.orders.commission)}</dd></dl></div></div>`) };
  },

  async bakeries({ query }) {
    const qs = new URLSearchParams(); if (query.status) qs.set('status', query.status); if (query.q) qs.set('q', query.q);
    const list = await GET('/api/admin/bakeries?' + qs);
    return { html: shell('bakeries', h`
      <form class="filters" id="flt" role="search"><label class="sr" for="st">Status</label><select id="st" name="status">${options([['', 'All statuses'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['suspended', 'Suspended']], query.status || '')}</select>
        <label class="sr" for="q">Search</label><input id="q" type="text" name="q" placeholder="Name, owner or email" value="${query.q || ''}"><button class="btn dark sm" type="submit">Filter</button></form>
      <div class="two-col"><div>${list.length ? h`<div class="tbl-wrap"><table class="data"><thead><tr><th>Bakery</th><th>Status</th><th>Docs</th><th>Photos</th><th>Registered</th><th></th></tr></thead><tbody>${list.map((b) => h`<tr><td><b>${b.name}</b> ${demoBadge(b.is_demo)}<br><small class="muted">${b.owner_name} · ${b.type === 'home' ? 'Home' : 'Shop'} · ${b.city}</small></td><td>${bkBadge(b.status)}${b.promoted_until && b.promoted_until > new Date().toISOString() ? h` <span class="badge promo">Promoted</span>` : ''}</td><td>${b.documents}</td><td>${b.portfolio}</td><td class="nowrap">${fmtDate(b.created_at)}</td><td><button class="btn sm" data-open="${b.id}">Review</button></td></tr>`)}</tbody></table></div>` : h`<div class="empty"><p>No bakeries match.</p></div>`}</div>
      <aside id="detail" class="card" aria-live="polite"><p class="muted">Select a bakery to review its details, documents and photos.</p></aside></div>`),
    setup: (app) => {
      app.addEventListener('click', zoom);
      $('#flt', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; go(`#/admin/bakeries?status=${encodeURIComponent(val(f, 'status'))}&q=${encodeURIComponent(val(f, 'q'))}`); });
      const open = async (id) => {
        const b = await GET(`/api/admin/bakeries/${id}`); const s = b.stats;
        $('#detail', app).innerHTML = h`<h2>${b.name} ${bkBadge(b.status)}</h2>${b.status_reason ? h`<p class="small muted">Reason on file: ${b.status_reason}</p>` : ''}
          <dl class="kv"><dt>Owner</dt><dd>${b.owner_name}</dd><dt>Email</dt><dd>${b.email}</dd><dt>Phone</dt><dd>${b.phone}</dd><dt>Type</dt><dd>${b.type === 'home' ? 'Home baker' : 'Bakery shop'}</dd><dt>City</dt><dd>${b.city}</dd><dt>Address</dt><dd>${b.address}</dd><dt>Serves</dt><dd>${b.areas.join(', ') || '—'}</dd><dt>Makes</dt><dd>${b.categories.join(', ')}</dd><dt>Licence no.</dt><dd>${b.license_no || 'Not provided'}</dd><dt>Reviews</dt><dd>${s.review_count ? `${s.avg_rating} (${s.review_count})` : 'None'}</dd><dt>Completed orders</dt><dd>${s.completed_orders}</dd></dl>
          ${b.description ? h`<p class="small" style="margin-top:.6rem">${b.description}</p>` : ''}
          <h3 style="margin-top:1rem">Documents</h3>${b.documents.length ? h`<ul>${b.documents.map((d) => h`<li><a href="${imgUrl(d.file_id)}" target="_blank" rel="noopener">${d.label}</a></li>`)}</ul>` : h`<p class="muted small">None uploaded.</p>`}
          <h3>Portfolio</h3>${b.images.length ? h`<div class="gallery">${b.images.map((i) => h`<img src="${imgUrl(i.file_id)}" alt="${i.caption || 'Portfolio photo'}" data-zoom loading="lazy">`)}</div>` : h`<p class="muted small">No photos.</p>`}
          <div class="row" style="margin-top:1rem">${b.status === 'pending' || b.status === 'rejected' ? h`<button class="btn primary sm" data-act="approve">Approve</button>` : ''}${b.status === 'pending' ? h`<button class="btn danger sm" data-act="reject">Reject</button>` : ''}${b.status === 'approved' ? h`<button class="btn danger sm" data-act="suspend">Suspend</button><button class="btn ghost sm" data-act="promote">Promote…</button>` : ''}${b.status === 'suspended' ? h`<button class="btn primary sm" data-act="reinstate">Reinstate</button>` : ''}</div>`.s;
        $('#detail', app).dataset.id = id; $('#detail', app).dataset.status = b.status; reveal($('#detail', app));
      };
      app.addEventListener('click', async (e) => {
        const o = e.target.closest('[data-open]'); if (o) return open(o.dataset.open);
        const a = e.target.closest('[data-act]'); if (!a) return;
        const id = $('#detail', app).dataset.id; const act = a.dataset.act;
        try {
          if (act === 'promote') {
            const days = await dialog({ title: 'Promote this bakery', body: 'Promoted bakeries are listed first and always labelled “Promoted”. Enter 0 to remove promotion.', confirm: 'Save', input: { label: 'Number of days', required: true, min: 1, placeholder: '30' } });
            if (days === null) return; const n = Number(days); if (!Number.isInteger(n) || n < 0 || n > 365) return toast('Enter a whole number of days between 0 and 365.', 'error');
            await POST(`/api/admin/bakeries/${id}/promote`, { days: n }); toast('Promotion updated.'); return render();
          }
          let reason = null;
          if (act === 'reject' || act === 'suspend') { reason = await dialog({ title: act === 'reject' ? 'Reject this registration' : 'Suspend this bakery', body: 'The bakery will see this reason.', confirm: act === 'reject' ? 'Reject' : 'Suspend', danger: true, input: { label: 'Reason', required: true, min: 5, error: 'Please give a reason (at least 5 characters).' } }); if (!reason) return; }
          else if (!await dialog({ title: act === 'approve' ? 'Approve this bakery?' : 'Reinstate this bakery?', body: 'It will start receiving matching requests straight away.', confirm: act === 'approve' ? 'Approve' : 'Reinstate' })) return;
          const r = await POST(`/api/admin/bakeries/${id}/status`, { action: act, reason });
          toast(r.requests_sent ? `Done. ${r.requests_sent} open request${r.requests_sent === 1 ? '' : 's'} sent to them.` : 'Done.'); render();
        } catch (er) { toast(er.message, 'error'); }
      });
    } };
  },

  async requests() {
    const list = await GET('/api/admin/requests');
    return { html: shell('requests', list.length ? h`<div class="two-col"><div class="tbl-wrap"><table class="data"><thead><tr><th>Request</th><th>Customer</th><th>Matched</th><th>Quotes</th><th>Status</th><th></th></tr></thead><tbody>${list.map((r) => h`<tr><td><b>${r.cake_type} · ${r.flavor}</b> ${demoBadge(r.is_demo)}<br><small class="muted">${r.area} · for ${fmtDate(r.delivery_date)}${r.budget ? ` · budget ${money(r.budget)}` : ''}</small></td><td>${r.customer_name}<br><small class="muted">${r.customer_email}</small></td><td>${r.matched}</td><td>${r.quotes}</td><td>${statusBadge(r.status)}</td><td><button class="btn sm" data-open="${r.id}">View</button></td></tr>`)}</tbody></table></div>
      <aside id="detail" class="card"><p class="muted">Select a request to see who received it and what they quoted.</p></aside></div>` : h`<div class="empty"><p>No requests yet.</p></div>`),
    setup: (app) => {
      app.addEventListener('click', zoom);
      app.addEventListener('click', async (e) => {
        const o = e.target.closest('[data-open]'); if (!o) return;
        try {
          const d = await GET(`/api/admin/requests/${o.dataset.open}`); const r = d.request;
          $('#detail', app).innerHTML = h`<h2>${r.cake_type} · ${r.flavor}</h2><p class="meta">${r.area} · ${fmtDate(r.delivery_date)} · requested by ${r.customer_name}</p>${r.images.length ? imgs(r.images, 'refs') : ''}${r.design_notes ? h`<p class="small">${r.design_notes}</p>` : ''}
            <h3 style="margin-top:1rem">Sent to ${d.recipients.length} bakeries</h3>${d.recipients.length ? h`<ul class="small">${d.recipients.map((x) => h`<li>${x.name}: ${x.status}${x.decline_reason ? ` (${x.decline_reason})` : ''}</li>`)}</ul>` : h`<p class="muted small">No bakery matched this request.</p>`}
            <h3>Quotations</h3>${d.quotes.length ? h`<table class="data"><tbody>${d.quotes.map((q) => h`<tr><td>${q.bakery_name}</td><td>${money(q.total)}</td><td>${statusBadge(q.status === 'submitted' ? 'open' : q.status, q.status.replace('_', ' '))}</td></tr>`)}</tbody></table>` : h`<p class="muted small">None yet.</p>`}`.s; reveal($('#detail', app));
        } catch (er) { toast(er.message, 'error'); }
      });
    } };
  },

  async orders({ query }) {
    const list = await GET('/api/admin/orders' + (query.status ? `?status=${encodeURIComponent(query.status)}` : ''));
    return { html: shell('orders', h`<form class="filters" id="flt"><label class="sr" for="st">Status</label><select id="st" name="status">${options([['', 'All orders'], ...['pending_booking', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'completed', 'cancelled'].map((s) => [s, STATUS_LABEL[s]])], query.status || '')}</select><button class="btn dark sm" type="submit">Filter</button></form>
      ${list.length ? h`<div class="tbl-wrap"><table class="data"><thead><tr><th>#</th><th>Customer</th><th>Bakery</th><th>For</th><th>Total</th><th>Payment</th><th>Status</th><th></th></tr></thead><tbody>${list.map((o) => h`<tr><td>${o.id}</td><td>${o.customer_name}</td><td>${o.bakery_name} ${demoBadge(o.is_demo)}</td><td class="nowrap">${fmtDate(o.delivery_date)}</td><td>${money(o.total)}</td><td>${PAY_LABEL[o.payment_status] || o.payment_status}</td><td>${statusBadge(o.status)}</td><td><a href="#/orders/${o.id}">Open</a></td></tr>`)}</tbody></table></div>` : h`<div class="empty"><p>No orders.</p></div>`}`),
    setup: (app) => $('#flt', app).addEventListener('submit', (e) => { e.preventDefault(); go(`#/admin/orders?status=${encodeURIComponent(val(e.target, 'status'))}`); }) };
  },

  async deliveries() {
    const list = await GET('/api/admin/deliveries');
    const who = (o) => o.rider_name ? o.rider_name
      : o.rider_error ? h`<span class="badge bad">Needs you</span>` : o.automatic ? h`<span class="badge">Automatic</span>` : h`<span class="badge warn">Not booked</span>`;
    return { html: shell('deliveries', h`<p class="muted">Orders that need to reach a customer, soonest first. Small cakes go by scooter, bigger ones by car. Open an order to add the rider or change the vehicle. One driver can take several orders: add the same name and phone to each.${list.some((o) => o.automatic) ? ' Scooters marked “Automatic” are booked by themselves.' : ''}</p>
      ${list.length ? h`<div class="tbl-wrap"><table class="data"><thead><tr><th>Needed</th><th>Vehicle</th><th>From</th><th>To</th><th>Status</th><th>Rider</th><th></th></tr></thead><tbody>${list.map((o) => h`<tr><td class="nowrap">${fmtDate(o.delivery_date)}<br><small class="muted">${fmtTime(o.delivery_time)}</small></td><td class="nowrap">${VEHICLE[o.vehicle] || '—'}</td><td>${o.bakery_name}<br><small class="muted">${o.bakery_address}</small></td><td>${o.area}</td><td>${statusBadge(o.status)} ${demoBadge(o.is_demo)}</td><td>${who(o)}${o.cost ? h`<br><small class="muted">${money(o.cost)}</small>` : ''}</td><td><a href="#/orders/${o.id}">${o.rider_name || (o.automatic && !o.rider_error) ? 'Open' : 'Book rider'}</a></td></tr>`)}</tbody></table></div>` : h`<div class="empty"><h2>No deliveries</h2><p>Confirmed delivery orders appear here.</p></div>`}`) };
  },

  async payments() {
    const d = await GET('/api/admin/payments');
    return { html: shell('payments', h`${d.enabled ? '' : h`<p class="note-box">Online payment is off. Customers pay when they get the cake until the Razorpay keys are added.</p>`}
      <h2>Refunds to send</h2>${d.refunds.length ? h`<div class="tbl-wrap"><table class="data"><thead><tr><th>Order</th><th>Customer</th><th>Amount</th><th>Why</th><th></th></tr></thead><tbody>${d.refunds.map((p) => h`<tr><td><a href="#/orders/${p.order_id}">#${p.order_id}</a></td><td>${p.customer_name}</td><td>${money(p.amount)}</td><td>${p.cancel_reason || 'Paid twice'}${p.cancelled_by ? h`<br><small class="muted">Cancelled by ${p.cancelled_by}</small>` : ''}</td><td><button class="btn primary sm" data-refund="${p.id}" data-amt="${money(p.amount)}" data-who="${p.customer_name}">Refund</button></td></tr>`)}</tbody></table></div>` : h`<div class="empty"><p>No refunds to send.</p></div>`}
      <h2 style="margin-top:1.6rem">Bakeries to pay</h2><p class="muted small">Send the money from your UPI or bank app first, then mark it here. This page doesn’t move money to bakeries.</p>
      ${d.payouts.length ? h`<div class="tbl-wrap"><table class="data"><thead><tr><th>Order</th><th>Bakery</th><th>UPI ID</th><th>Amount</th><th></th></tr></thead><tbody>${d.payouts.map((p) => h`<tr><td><a href="#/orders/${p.order_id}">#${p.order_id}</a>${p.has_report ? h`<br><span class="badge warn">Open report</span>` : ''}</td><td>${p.bakery_name}<br><small class="muted">${p.phone}</small></td><td>${p.upi_id || h`<span class="muted">Not added</span>`}</td><td>${money(p.amount)}</td><td><button class="btn dark sm" data-payout="${p.order_id}" data-amt="${money(p.amount)}" data-who="${p.bakery_name}">Mark as paid</button></td></tr>`)}</tbody></table></div>` : h`<div class="empty"><p>No bakeries to pay. Paid orders appear here once they’re completed.</p></div>`}
      ${d.paid.length ? h`<h2 style="margin-top:1.6rem">Paid to bakeries</h2><div class="tbl-wrap"><table class="data"><thead><tr><th>Date</th><th>Order</th><th>Bakery</th><th>Amount</th><th>Reference</th></tr></thead><tbody>${d.paid.map((p) => h`<tr><td class="nowrap">${fmtDate(p.payout_at)}</td><td><a href="#/orders/${p.order_id}">#${p.order_id}</a></td><td>${p.bakery_name}</td><td>${money(p.amount)}</td><td>${p.reference || ''}</td></tr>`)}</tbody></table></div>` : ''}`),
    setup: (app) => app.addEventListener('click', async (e) => {
      const rf = e.target.closest('[data-refund]'); const po = e.target.closest('[data-payout]');
      try {
        if (rf && await dialog({ title: `Refund ${rf.dataset.amt}?`, body: `Razorpay will send it back to ${rf.dataset.who}. This can’t be undone.`, confirm: 'Send refund' })) { rf.disabled = true; await POST(`/api/admin/payments/${rf.dataset.refund}/refund`); toast('Refund sent.'); render(); }
        if (po) {
          const ref = await dialog({ title: `Paid ${po.dataset.who} ${po.dataset.amt}?`, body: 'Only mark this after you’ve sent the money.', confirm: 'Yes, I’ve paid them', input: { label: 'UPI or bank reference (optional)' } });
          if (ref !== null) { await POST(`/api/admin/orders/${po.dataset.payout}/payout`, { reference: ref || null }); toast('Marked as paid. The bakery has been told.'); render(); }
        }
      } catch (er) { if (rf) rf.disabled = false; toast(er.message, 'error'); }
    }) };
  },

  async disputes({ query }) {
    const status = query.status ?? 'active';
    const list = await GET(`/api/admin/reports?status=${encodeURIComponent(status)}`);
    const TYPE = { issue: 'Issue', dispute: 'Dispute', cancellation: 'Cancellation' };
    return { html: shell('disputes', h`<form class="filters" id="flt"><label class="sr" for="st">Show</label><select id="st" name="status">${options([['active', 'Needs attention'], ['', 'Everything'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed']], status)}</select><button class="btn dark sm" type="submit">Filter</button></form>
      ${list.length ? h`<div class="stack">${list.map((r) => h`<article class="card flat"><div class="row between"><div><span class="badge ${r.type === 'dispute' ? 'warn' : ''}">${TYPE[r.type] || r.type}</span> <b>${r.subject}</b></div><span class="meta">${ago(r.created_at)}</span></div>
        <p style="margin:.6rem 0">${r.description}</p><p class="meta" style="margin:0">From ${r.reporter_name} (${r.reporter_role}) · ${r.reporter_email}${r.order_id ? h` · <a href="#/orders/${r.order_id}">Order #${r.order_id}</a>` : ''}</p>
        ${r.resolution ? h`<div class="note-box info" style="margin-top:.6rem"><b>Resolution:</b> ${r.resolution}</div>` : ''}
        <form class="row rep" data-id="${r.id}" style="margin-top:.8rem;align-items:flex-start"><label class="sr" for="s${r.id}">Status</label><select id="s${r.id}" name="status" style="width:auto">${options([['open', 'Open'], ['investigating', 'Investigating'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed']], r.status)}</select><label class="sr" for="n${r.id}">Resolution note</label><input id="n${r.id}" name="resolution" type="text" maxlength="1000" placeholder="Resolution note (required to resolve or dismiss)" value="${r.resolution || ''}" style="flex:1;min-width:200px"><button class="btn dark sm" type="submit">Update</button></form></article>`)}</div>` : h`<div class="empty"><h2>All clear</h2><p>No reports in this view.</p></div>`}`),
    setup: (app) => {
      $('#flt', app).addEventListener('submit', (e) => { e.preventDefault(); go(`#/admin/disputes?status=${encodeURIComponent(val(e.target, 'status'))}`); });
      app.addEventListener('submit', (e) => { const f = e.target.closest('form.rep'); if (!f) return; e.preventDefault(); submitting(f, async () => { await POST(`/api/admin/reports/${f.dataset.id}`, { status: val(f, 'status'), resolution: val(f, 'resolution') || null }); toast('Report updated.'); render(); }); });
    } };
  },

  async users({ query }) {
    const qs = new URLSearchParams(); if (query.role) qs.set('role', query.role); if (query.q) qs.set('q', query.q);
    const list = await GET('/api/admin/users?' + qs);
    return { html: shell('users', h`<form class="filters" id="flt" role="search"><label class="sr" for="rl">Role</label><select id="rl" name="role">${options([['', 'All roles'], ['customer', 'Customers'], ['bakery', 'Bakeries'], ['admin', 'Admins']], query.role || '')}</select><label class="sr" for="q">Search</label><input id="q" type="text" name="q" placeholder="Name or email" value="${query.q || ''}"><button class="btn dark sm" type="submit">Filter</button></form>
      <div class="tbl-wrap"><table class="data"><thead><tr><th>Name</th><th>Role</th><th>Contact</th><th>Joined</th><th>Last sign-in</th><th>Status</th><th></th></tr></thead><tbody>${list.map((u) => h`<tr><td>${u.name} ${demoBadge(u.is_demo)}</td><td>${u.role}</td><td>${u.email}<br><small class="muted">${u.phone || ''}</small></td><td class="nowrap">${fmtDate(u.created_at)}</td><td class="nowrap">${u.last_login_at ? ago(u.last_login_at) : '—'}</td><td>${u.status === 'active' ? h`<span class="badge good">Active</span>` : h`<span class="badge bad">Suspended</span>`}</td><td>${u.role === 'admin' || u.id === state.me.id ? '' : u.email.endsWith('@deleted.invalid') ? h`<span class="muted small">Data deleted</span>` : h`<button class="btn ghost sm" data-u="${u.id}" data-to="${u.status === 'active' ? 'suspended' : 'active'}" data-name="${u.name}">${u.status === 'active' ? 'Suspend' : 'Reactivate'}</button> <button class="btn ghost sm" data-del="${u.id}" data-name="${u.name}">Delete data</button>`}</td></tr>`)}</tbody></table></div>
      ${list.length >= 200 ? h`<p class="small muted">Showing the 200 most recent. Use search to narrow down.</p>` : ''}`),
    setup: (app) => {
      $('#flt', app).addEventListener('submit', (e) => { e.preventDefault(); go(`#/admin/users?role=${encodeURIComponent(val(e.target, 'role'))}&q=${encodeURIComponent(val(e.target, 'q'))}`); });
      app.addEventListener('click', async (e) => {
        const del = e.target.closest('[data-del]');
        if (del) {
          const typed = await dialog({ title: `Delete ${del.dataset.name}’s data?`, body: 'Their name, contact details, addresses, photos and messages are removed for good, and they can’t sign in again. Past orders keep only dates, items and amounts. This can’t be undone.', confirm: 'Delete for good', danger: true, input: { label: 'Type DELETE to confirm' } });
          if (typed === null) return;
          if (typed !== 'DELETE') return toast('Nothing was deleted. Type DELETE in capital letters to confirm.', 'error');
          try { await POST(`/api/admin/users/${del.dataset.del}/delete-data`); toast('Their data was deleted.'); render(); } catch (er) { toast(er.message, 'error'); }
          return;
        }
        const b = e.target.closest('[data-u]'); if (!b) return;
        const sus = b.dataset.to === 'suspended';
        if (!await dialog({ title: `${sus ? 'Suspend' : 'Reactivate'} ${b.dataset.name}?`, body: sus ? 'They will be signed out and can’t sign in again until reactivated.' : 'They will be able to sign in again.', confirm: sus ? 'Suspend' : 'Reactivate', danger: sus })) return;
        try { await POST(`/api/admin/users/${b.dataset.u}/status`, { status: b.dataset.to }); toast('Account updated.'); render(); } catch (er) { toast(er.message, 'error'); }
      });
    } };
  },

  async reviews() {
    const list = await GET('/api/admin/reviews');
    return { html: shell('reviews', list.length ? h`<p class="muted small">Reviews are written by customers after a completed order. You can hide a review that breaks the rules, but you can’t edit or add reviews.</p><div class="stack">${list.map((r) => h`<article class="card flat" ${r.hidden ? 'style="opacity:.65"' : ''}><div class="row between"><div><b>${r.bakery_name}</b> ${stars(r.rating)} ${demoBadge(r.is_demo)} ${r.hidden ? h`<span class="badge bad">Hidden</span>` : ''}</div><span class="meta">${fmtDate(r.created_at)}</span></div>${r.title ? h`<p style="margin:.4rem 0 0"><b>${r.title}</b></p>` : ''}${r.body ? h`<p style="margin:.2rem 0 .4rem">${r.body}</p>` : ''}<div class="row between"><span class="meta">by ${r.customer_name}</span><button class="btn ghost sm" data-hide="${r.id}" data-to="${r.hidden ? 0 : 1}">${r.hidden ? 'Show again' : 'Hide'}</button></div></article>`)}</div>` : h`<div class="empty"><p>No reviews yet.</p></div>`),
    setup: (app) => app.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-hide]'); if (!b) return;
      try { await POST(`/api/admin/reviews/${b.dataset.hide}/hide`, { hidden: b.dataset.to === '1' }); toast('Updated.'); render(); } catch (er) { toast(er.message, 'error'); }
    }) };
  },

  async settings() {
    const [{ settings: s, plans, note }, audit] = await Promise.all([GET('/api/admin/settings'), GET('/api/admin/audit')]);
    const toggle = (name, title, help) => h`<label class="checkline"><input type="checkbox" name="${name}" ${isOn(s[name]) ? 'checked' : ''}><span><b>${title}</b><br><small class="muted">${help}</small></span></label>`;
    const numF = (name, label, min, max, step = 1) => h`<label class="field"><span>${label}</span><input type="number" name="${name}" value="${s[name]}" min="${min}" max="${max}" step="${step}" inputmode="decimal"></label>`;
    const planRow = (p) => h`<form class="card flat plan" data-id="${p.id}"><div class="two three"><label class="field"><span>Plan name</span><input type="text" name="name" value="${p.name}" maxlength="50" required></label><label class="field"><span>₹ per month</span><input type="number" name="price_monthly" value="${p.price_monthly}" min="0" max="100000"></label><label class="checkline" style="align-self:end"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}><span>Offered</span></label></div><label class="field"><span>What’s included</span><input type="text" name="perks" value="${p.perks || ''}" maxlength="400"></label><button class="btn dark sm" type="submit">Save plan</button></form>`;
    return { html: shell('settings', h`<div class="two-col"><div class="stack">
      <form id="sf" class="card" novalidate><h2>Business model</h2><p class="form-alert" hidden role="alert"></p>
        <p class="note-box">${note}</p><div style="height:.8rem"></div>
        ${toggle('pilot_free', 'Free pilot', 'While on, bakeries register and quote for free and no commission is ever charged.')}
        ${toggle('commission_enabled', 'Commission on completed orders', 'Takes effect only when the free pilot is off. Charged on the cake price of completed orders, never on requests or quotes.')}
        ${numF('commission_percent', 'Commission (%)', 0, 40, 0.5)}
        ${toggle('subscriptions_enabled', 'Optional bakery subscriptions', 'Lets bakeries choose a paid plan (managed below).')}
        ${toggle('promoted_enabled', 'Promoted listings', 'Promoted bakeries are listed first and always labelled “Promoted”.')}
        <h2 style="margin-top:1.4rem">Marketplace rules</h2>
        <div class="two">${numF('quote_window_hours', 'Quote window (hours)', 1, 168)}${numF('min_lead_hours', 'Earliest delivery (hours from now)', 1, 168)}${numF('max_bakeries_per_request', 'Bakeries per request', 1, 100)}${numF('booking_hold_minutes', 'Booking hold (minutes)', 10, 1440)}${numF('rider_lead_hours', 'Book riders (hours before)', 2, 24)}${numF('auto_complete_hours', 'Auto-complete after delivery (hours)', 1, 240)}</div>
        <h2 style="margin-top:1.4rem">Delivery charge</h2><p class="muted small">Added when the customer books, from the distance between the bakery’s pincode and theirs. If we can’t work out the distance, only the first amount is charged. Pickup is free.</p>
        <h3>🛵 By scooter</h3>
        <div class="two">${numF('scooter_max_kg', 'Cakes up to (kg)', 0.5, 20, 0.5)}${numF('scooter_max_pieces', 'Cupcakes, brownies… up to (pieces)', 1, 1000)}${numF('delivery_fee', 'Charge for a short trip (₹)', 0, 5000)}${numF('delivery_base_km', 'Short trip means up to (km)', 0, 200)}${numF('delivery_per_km', 'Then, for each extra km (₹)', 0, 500, 0.5)}</div>
        <p class="note-box" id="fee-example" style="margin-bottom:1rem"></p>
        <h3>🚗 By car</h3><p class="muted small">Heavier cakes, all tiered cakes and bigger orders.</p>
        <div class="two">${numF('car_fee', 'Charge for a short trip (₹)', 0, 10000)}${numF('car_base_km', 'Short trip means up to (km)', 0, 200)}${numF('car_per_km', 'Then, for each extra km (₹)', 0, 500, 0.5)}${numF('delivery_max_km', 'Farthest we deliver (km)', 1, 500)}</div>
        <p class="note-box" id="car-example" style="margin-bottom:1rem"></p>
        <button class="btn primary" type="submit">Save settings</button></form>
      ${state.config.demo_mode ? h`<div class="card"><h2>Demonstration data</h2><p class="muted small">Sample bakeries, quotations and reviews are labelled “Demo”. Remove them before going live.</p><button class="btn danger sm" id="clear-demo">Delete all demo data</button></div>` : ''}
      </div><div class="stack"><div class="card"><h2>Subscription plans</h2><p class="muted small">Plans take effect only when subscriptions are switched on.</p><div class="stack">${plans.map(planRow)}</div>
        <form id="np" class="card flat" style="margin-top:1rem"><h3>Add a plan</h3><div class="two"><label class="field"><span>Name</span><input type="text" name="name" maxlength="50" required></label><label class="field"><span>₹ per month</span><input type="number" name="price_monthly" min="0" value="0"></label></div><label class="field"><span>What’s included</span><input type="text" name="perks" maxlength="400"></label><button class="btn dark sm" type="submit">Add plan</button></form></div>
        <div class="card"><h2>Recent admin activity</h2>${audit.length ? h`<table class="data"><tbody>${audit.slice(0, 15).map((a) => h`<tr><td class="nowrap">${ago(a.created_at)}</td><td>${a.actor || 'system'}</td><td>${a.action}${a.target_id ? ` #${a.target_id}` : ''}</td></tr>`)}</tbody></table>` : h`<p class="muted small">Nothing yet.</p>`}</div></div></div>`),
    setup: (app) => {
      const f = $('#sf', app);
      const example = () => [['#fee-example', 'delivery'], ['#car-example', 'car']].forEach(([id, k]) => {
        const [fee, near, perKm] = ['fee', 'base_km', 'per_km'].map((n) => Number(val(f, `${k}_${n}`)));
        $(id, app).textContent = `Example: ${[5, 10, 20].map((km) => `${km} km = ${money(Math.round(fee + Math.max(0, km - near) * perKm))}`).join(', ')}.`;
      });
      f.addEventListener('input', example); example();
      f.addEventListener('submit', (e) => { e.preventDefault(); submitting(f, async () => {
        const body = {}; for (const n of ['pilot_free', 'commission_enabled', 'subscriptions_enabled', 'promoted_enabled']) body[n] = checked(f, n);
        for (const n of ['commission_percent', 'quote_window_hours', 'min_lead_hours', 'max_bakeries_per_request', 'booking_hold_minutes', 'delivery_fee', 'delivery_base_km', 'delivery_per_km', 'car_fee', 'car_base_km', 'car_per_km', 'scooter_max_kg', 'scooter_max_pieces', 'delivery_max_km', 'rider_lead_hours', 'auto_complete_hours']) body[n] = Number(val(f, n));
        await PUT('/api/admin/settings', body); toast('Settings saved.'); }); });
      app.addEventListener('submit', (e) => {
        const p = e.target.closest('form.plan'); const np = e.target.closest('#np');
        const f2 = p || np; if (!f2) return; e.preventDefault();
        submitting(f2, async () => {
          const body = { name: val(f2, 'name'), price_monthly: Number(val(f2, 'price_monthly') || 0), perks: val(f2, 'perks') || null, active: p ? checked(f2, 'active') : true };
          if (p) await PUT(`/api/admin/plans/${p.dataset.id}`, body); else await POST('/api/admin/plans', body);
          toast(p ? 'Plan saved.' : 'Plan added.'); if (!p) render();
        });
      });
      $('#clear-demo', app)?.addEventListener('click', async () => {
        if (!await dialog({ title: 'Delete all demo data?', body: 'Removes every sample bakery, request, quotation and review. Real data is untouched.', confirm: 'Delete demo data', danger: true })) return;
        try { await POST('/api/admin/demo/clear'); toast('Demo data deleted.'); } catch (er) { toast(er.message, 'error'); }
      });
    } };
  },

  async cities() {
    const cities = await GET('/api/admin/cities');
    return { html: shell('cities', h`<p class="muted">Each city has its own areas. Requests are matched to bakeries by area, so adding a city and its areas is all it takes to expand.</p>
      <div class="grid g2">${cities.map((c) => h`<div class="card"><div class="row between"><h2 style="margin:0">${c.name}${c.state ? h`<small class="meta" style="font-family:var(--f-body)">, ${c.state}</small>` : ''}</h2><button class="btn ghost sm" data-city="${c.id}" data-to="${c.active ? 0 : 1}">${c.active ? 'Active (turn off)' : 'Off (turn on)'}</button></div>
        ${c.areas.length > 20 ? h`<input type="search" class="chip-search" placeholder="Search ${c.areas.length} areas" aria-label="Search areas in ${c.name}" data-area-search="${c.id}" style="margin-top:.8rem">` : ''}
        <div class="pill-list area-pills" id="areas-${c.id}" style="margin:.8rem 0">${c.areas.length ? c.areas.map((a) => h`<span class="badge" ${a.active ? '' : 'style="opacity:.5;text-decoration:line-through"'}>${a.name} <button type="button" class="link" data-area="${a.id}" data-to="${a.active ? 0 : 1}" aria-label="${a.active ? 'Turn off' : 'Turn on'} ${a.name}" style="text-decoration:none">${a.active ? '×' : '+'}</button></span>`) : h`<span class="muted small">No areas yet.</span>`}</div>
        <form class="aa" data-city="${c.id}"><label class="field"><span>Add areas</span><input type="text" name="names" placeholder="Separate with commas" required></label><button class="btn dark sm" type="submit">Add areas</button></form></div>`)}
        <form id="nc" class="card"><h2>Open a new city</h2><div class="two"><label class="field"><span>City</span><input type="text" name="name" maxlength="60" required></label><label class="field"><span>State (optional)</span><input type="text" name="state" maxlength="60"></label></div><button class="btn primary" type="submit">Add city</button></form></div>`),
    setup: (app) => {
      const again = () => render();
      app.addEventListener('input', (e) => {
        const id = e.target.dataset.areaSearch; if (!id) return;
        const t = e.target.value.trim().toLowerCase();
        $$('.badge', $(`#areas-${id}`, app)).forEach((b) => { b.hidden = !b.textContent.toLowerCase().includes(t); });
      });
      app.addEventListener('click', async (e) => {
        const c = e.target.closest('button[data-city]'); const a = e.target.closest('button[data-area]');
        try {
          if (c) { await PUT(`/api/admin/cities/${c.dataset.city}`, { active: c.dataset.to === '1' }); again(); }
          if (a) { await PUT(`/api/admin/areas/${a.dataset.area}`, { active: a.dataset.to === '1' }); again(); }
        } catch (er) { toast(er.message, 'error'); }
      });
      app.addEventListener('submit', (e) => {
        const aa = e.target.closest('form.aa'); const nc = e.target.closest('#nc');
        if (aa) { e.preventDefault(); submitting(aa, async () => { const names = val(aa, 'names').split(/[,\n]/).map((x) => x.trim()).filter(Boolean); const r = await POST(`/api/admin/cities/${aa.dataset.city}/areas`, { names }); toast(`${r.added} area${r.added === 1 ? '' : 's'} added.`); again(); }); }
        if (nc) { e.preventDefault(); submitting(nc, async () => { await POST('/api/admin/cities', { name: val(nc, 'name'), state: val(nc, 'state') || null }); toast('City added. Turn it on when you’re ready to open it.'); again(); }); }
      });
    } };
  },
};

export function registerAdmin(route) {
  route('/admin', (ctx) => load[''](ctx), { roles: ['admin'], title: 'Admin overview' });
  route('/admin/:section', (ctx) => {
    const fn = load[ctx.params.section];
    if (!fn) return { html: h`<section class="page narrow"><div class="empty"><h1>Page not found</h1><p><a class="btn" href="#/admin">Back to admin</a></p></div></section>` };
    return fn(ctx);
  }, { roles: ['admin'], title: 'Admin' });
}
