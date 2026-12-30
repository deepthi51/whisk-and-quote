// Deleting someone's personal data when they ask for it (see the privacy page). Finished orders stay as plain numbers and
// dates, because the business needs them, but nothing in them says who the person was.
import crypto from 'node:crypto';
import { all, get, run, now, tx, audit } from './db.js';
import { conflict } from './lib/app.js';
import { hashPassword, endAllSessions } from './auth.js';
import { deleteFile } from './files.js';
import { keyFor, resetKey } from './otp.js';
import { PAYOUT_DUE } from './orders.js';

export async function eraseUser(user, adminId) {
  const bakery = get('SELECT * FROM bakeries WHERE user_id = ?', user.id);
  const mine = bakery ? 'o.bakery_id = ?' : 'o.customer_id = ?';
  const id = bakery ? bakery.id : user.id;
  if (get(`SELECT 1 FROM orders o WHERE ${mine} AND o.status NOT IN ('completed','cancelled')`, id)) throw conflict('This person still has an order in progress. Finish or cancel it first.');
  if (get(`SELECT 1 FROM payments p JOIN orders o ON o.id = p.order_id WHERE ${mine} AND p.status = 'refund_due'`, id)) throw conflict('A refund is still due on one of their orders. Settle it first.');
  if (bakery && get(`SELECT 1 FROM orders o WHERE ${mine} AND ${PAYOUT_DUE}`, id)) throw conflict('This bakery is still owed money. Record the payment first.');

  const password = await hashPassword(crypto.randomBytes(24).toString('base64url')); // nobody can sign in again
  const files = all(`SELECT id FROM files WHERE owner_user_id = ?
                     UNION SELECT p.file_id FROM order_photos p JOIN orders o ON o.id = p.order_id WHERE ${mine}`, user.id, id);
  tx(() => {
    const email = `deleted-${user.id}@deleted.invalid`;
    run('DELETE FROM otp_codes WHERE phone IN (?,?,?)', keyFor('email', user.email), resetKey(user.email), keyFor('phone', user.phone || '-'));
    run("UPDATE users SET name = 'Deleted account', email = ?, phone = NULL, phone_verified = 0, email_verified = 0, password_hash = ?, status = 'suspended' WHERE id = ?", email, password, user.id);
    endAllSessions(user.id);
    run('DELETE FROM known_devices WHERE user_id = ?', user.id);
    run('DELETE FROM notifications WHERE user_id = ?', user.id);
    run("UPDATE reports SET subject = 'Deleted', description = 'Deleted at the person’s request.' WHERE reporter_id = ?", user.id);
    run(`UPDATE deliveries SET from_lat = NULL, from_lng = NULL, to_lat = NULL, to_lng = NULL, lat = NULL, lng = NULL
          WHERE order_id IN (SELECT o.id FROM orders o WHERE ${mine})`, id);
    // Names in notifications that other people received
    for (const name of new Set([user.name, bakery?.name].filter(Boolean))) run('UPDATE notifications SET title = REPLACE(title, ?, ?), body = REPLACE(body, ?, ?) WHERE instr(title, ?) OR instr(body, ?)', name, '(deleted)', name, '(deleted)', name, name);
    if (bakery) {
      run(`UPDATE bakeries SET name = 'Deleted bakery', owner_name = 'Deleted', phone = '', email = ?, address = '', pincode = NULL, description = NULL,
             pricing_notes = NULL, delivery_notes = NULL, license_no = NULL, upi_id = NULL, status = 'suspended', status_reason = NULL, accepting_requests = 0 WHERE id = ?`, email, id);
      run("UPDATE quotations SET status = 'withdrawn', updated_at = ? WHERE bakery_id = ? AND status = 'submitted'", now(), id);
      run('UPDATE quotations SET design_note = NULL, notes = NULL WHERE bakery_id = ?', id);
      run('DELETE FROM request_messages WHERE bakery_id = ? AND sender_role = ?', id, 'bakery');
      run('DELETE FROM wa_messages WHERE bakery_id = ?', id);
      run('UPDATE reviews SET reply = NULL, replied_at = NULL WHERE bakery_id = ?', id);
    } else {
      run("UPDATE cake_requests SET status = 'cancelled' WHERE customer_id = ? AND status IN ('open','booking')", id);
      run('UPDATE cake_requests SET design_notes = NULL, notes = NULL, delivery_address = NULL WHERE customer_id = ?', id);
      run("DELETE FROM request_messages WHERE sender_role = 'customer' AND request_id IN (SELECT id FROM cake_requests WHERE customer_id = ?)", id);
      run('UPDATE orders SET contact_name = NULL, contact_phone = NULL, delivery_address = NULL, customer_note = NULL, delivery_quote = NULL, cancel_reason = NULL WHERE customer_id = ?', id);
      run('UPDATE reviews SET title = NULL, body = NULL WHERE customer_id = ?', id);
    }
    audit(adminId, 'user.delete_data', 'user', user.id);
  });
  for (const f of files) deleteFile(f.id);
}
