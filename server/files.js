import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { get, run, now, UPLOAD_DIR } from './db.js';
import { badRequest } from './lib/app.js';
import { stripMetadata } from './lib/photo.js';

/** Identify uploads by their magic bytes. The client-declared type and filename are never trusted. */
export function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg', image: true };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png', image: true };
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp', image: true };
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf', image: false };
  return null;
}

export function saveUpload(file, { kind, ownerId, isPublic = false, allowPdf = false }) {
  const type = sniff(file.buffer);
  if (!type || (!type.image && !allowPdf)) {
    throw badRequest(allowPdf
      ? `"${file.filename}" is not a supported file. Please upload a JPG, PNG, WebP or PDF.`
      : `"${file.filename}" is not a supported image. Please upload a JPG, PNG or WebP photo.`);
  }
  let data = file.buffer;
  if (type.image) {
    try { data = stripMetadata(data, type.ext); } catch { throw badRequest(`"${file.filename}" looks damaged. Please choose another photo.`); }
  }
  const stored = crypto.randomBytes(18).toString('hex') + '.' + type.ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), data, { mode: 0o600 });
  const { id } = run(
    `INSERT INTO files(owner_user_id, kind, stored_name, original_name, mime, size, is_public, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    ownerId, kind, stored, file.filename.slice(0, 120), type.mime, data.length, isPublic, now());
  return id;
}

export function deleteFile(fileId) {
  const f = get('SELECT stored_name FROM files WHERE id = ?', fileId);
  if (!f) return;
  run('DELETE FROM files WHERE id = ?', fileId);
  fs.rmSync(path.join(UPLOAD_DIR, f.stored_name), { force: true });
}

/**
 * Who may view a file?
 *  - portfolio images: anyone (they are the bakery's public gallery)
 *  - reference images: the customer who owns the request, admins, and bakeries the request was sent to
 *  - photos of the finished cake: the bakery that took them, that order's customer, and admins
 *  - licence documents: the owning bakery and admins
 */
export function canViewFile(file, user) {
  if (file.is_public) return true;
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (file.owner_user_id === user.id) return true;
  if (file.kind === 'reference' && user.role === 'bakery') {
    return !!get(
      `SELECT 1 FROM request_images ri
         JOIN request_recipients rr ON rr.request_id = ri.request_id
         JOIN bakeries b ON b.id = rr.bakery_id
        WHERE ri.file_id = ? AND b.user_id = ? AND rr.status != 'declined'`, file.id, user.id);
  }
  return !!get('SELECT 1 FROM order_photos p JOIN orders o ON o.id = p.order_id WHERE p.file_id = ? AND o.customer_id = ?', file.id, user.id);
}
