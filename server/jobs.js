// Background housekeeping. Runs every minute; each task is idempotent and also safe to run on demand.
import { all, run, now, settingNum } from './db.js';
import { releaseHold, completeOrder } from './orders.js';
import { checkPayments } from './payments.js';
import { runDeliveries } from './courier.js';
import { distributeOpen } from './matching.js';
import { notify, hoursFromNow } from './util.js';

export function sweep() {
  // 1. Bookings the customer never finished: release the reserved quotation.
  for (const o of all("SELECT * FROM orders WHERE status = 'pending_booking' AND hold_expires_at < ?", now())) {
    releaseHold(o, 'system', 'Booking was not completed in time.');
    notify(o.customer_id, 'hold_expired', 'Your booking window ended', 'The quotation was released. You can choose it again if it is still valid.', `#/requests/${o.request_id}`);
  }
  // 2. Quotations past their validity.
  run("UPDATE quotations SET status = 'expired', updated_at = ? WHERE status = 'submitted' AND valid_until < ?", now(), now());
  // 3. Requests whose quote window closed with nothing left to choose from.
  for (const r of all(
    `SELECT id, customer_id FROM cake_requests WHERE status = 'open' AND quotes_close_at < ?
        AND NOT EXISTS (SELECT 1 FROM quotations q WHERE q.request_id = cake_requests.id AND q.status = 'submitted')`, now())) {
    run("UPDATE cake_requests SET status = 'expired' WHERE id = ?", r.id);
    notify(r.customer_id, 'request_expired', 'Your cake request has closed',
      'No quotations are available any more. You can post a new request with a different date, area or budget.', `#/requests/${r.id}`);
  }
  // Requests still open: offer them to bakeries that joined or changed their settings since.
  distributeOpen();
  // 4. Delivered orders complete on their own if the customer does not confirm.
  const hrs = settingNum('auto_complete_hours') || 24;
  for (const o of all("SELECT * FROM orders WHERE status = 'delivered' AND delivered_at < ?", hoursFromNow(-hrs))) completeOrder(o, 'system');
  // 5. Old sessions.
  run('DELETE FROM sessions WHERE expires_at < ?', now());
}

export function startJobs() {
  sweep();
  // Payments first, so a booking that was just paid for isn't released.
  let busy = false; // a slow run must finish before the next one starts
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await checkPayments(); sweep(); await runDeliveries(); } catch (e) { console.error('[jobs]', e); } finally { busy = false; }
  }, Number(process.env.JOBS_INTERVAL_MS) || 60_000).unref();
}
