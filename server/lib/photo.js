// Removes hidden details (GPS position, camera, editing history) from uploaded photos without re-encoding them, so the
// picture itself is untouched. Phones record where a photo was taken, which for a home baker is their home address.
// Throws when the file's structure can't be followed: a photo we can't clean is not stored.

const bad = () => { throw new Error('Unreadable image'); };

/** The Exif orientation (2-8), or 1 when absent. Without it, phone photos would show up sideways. */
function orientation(exif) {
  const t = exif.subarray(6); // after "Exif\0\0"
  if (t.length < 8) return 1;
  const le = t.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (o + 2 > t.length ? 0 : le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const ifd = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
  for (let i = 0; i < u16(ifd); i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) break;
    if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 2 && v <= 8 ? v : 1; }
  }
  return 1;
}

/** An Exif block holding nothing but the orientation. */
const orientationOnly = (v) => Buffer.from([0xff, 0xe1, 0, 34, ...Buffer.from('Exif\0\0MM\0*'), 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, 0, 0, 0, 0]);

function jpeg(b) {
  const out = [b.subarray(0, 2)];
  let turned = 1;
  let p = 2;
  while (p < b.length) {
    if (b[p] !== 0xff) bad();
    while (b[p + 1] === 0xff) p++; // padding
    const m = b[p + 1];
    if (m === 0xd9) break; // end of the picture; anything after it (e.g. a motion-photo video) is dropped
    if (p + 4 > b.length) bad();
    const end = p + 2 + b.readUInt16BE(p + 2);
    if (end < p + 4 || end > b.length) bad();
    const seg = b.subarray(p, end);
    const holds = (s) => seg.toString('latin1', 4, 4 + s.length) === s;
    if (m === 0xe1 && holds('Exif\0\0') && turned === 1) turned = orientation(seg.subarray(4));
    // Of the application blocks, keep only those needed to draw the picture: JFIF, colour profile, Adobe colour transform.
    const app = m >= 0xe0 && m <= 0xef;
    if (app ? m === 0xe0 && holds('JFIF\0') || m === 0xe2 && holds('ICC_PROFILE\0') || m === 0xee && holds('Adobe') : m !== 0xfe) out.push(seg);
    p = end;
    if (m === 0xda) { // picture data runs until the next real marker
      while (p < b.length && !(b[p] === 0xff && b[p + 1] !== 0x00 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7))) p++;
      out.push(b.subarray(end, p));
    }
  }
  if (turned !== 1) out.splice(1, 0, orientationOnly(turned));
  return Buffer.concat([...out, Buffer.from([0xff, 0xd9])]);
}

const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
function png(b) {
  const out = [b.subarray(0, 8)];
  for (let p = 8; ;) {
    if (p + 12 > b.length) bad();
    const end = p + 12 + b.readUInt32BE(p);
    if (end > b.length) bad();
    const type = b.toString('latin1', p + 4, p + 8);
    if (!PNG_DROP.has(type)) out.push(b.subarray(p, end));
    if (type === 'IEND') return Buffer.concat(out);
    p = end;
  }
}

const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);
function webp(b) {
  const out = [Buffer.from(b.subarray(0, 12))];
  const stop = Math.min(b.length, 8 + b.readUInt32LE(4));
  for (let p = 12; p + 8 <= stop;) {
    const size = b.readUInt32LE(p + 4);
    if (p + 8 + size > stop) bad();
    const type = b.toString('latin1', p, p + 4);
    if (WEBP_KEEP.has(type)) {
      const chunk = Buffer.alloc(8 + size + (size % 2)); // chunks are padded to an even length
      b.copy(chunk, 0, p, p + 8 + size);
      if (type === 'VP8X') chunk[8] &= ~0x0c; // no longer has Exif or XMP
      out.push(chunk);
    }
    p += 8 + size + (size % 2);
  }
  if (out.length === 1) bad();
  const all = Buffer.concat(out);
  all.writeUInt32LE(all.length - 8, 4);
  return all;
}

export const stripMetadata = (buf, ext) => ({ jpg: jpeg, png, webp })[ext](buf);
