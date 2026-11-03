// Tiny server-side validation library. Every API input passes through validate().
import { badRequest } from './app.js';

const isEmpty = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const fail = (msg) => { throw new Error(msg); };

export const rules = {
  str(label, { min = 1, max = 500, required = true, pattern, patternMsg, lower = false, multiline = false } = {}) {
    return (v) => {
      if (isEmpty(v)) return required ? fail(`${label} is required.`) : null;
      if (typeof v !== 'string') fail(`${label} must be text.`);
      let s = multiline ? v.replace(/\r\n/g, '\n').trim() : v.replace(/\s+/g, ' ').trim();
      // strip control characters
      // eslint-disable-next-line no-control-regex
      s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
      if (lower) s = s.toLowerCase();
      if (s.length < min) fail(`${label} must be at least ${min} characters.`);
      if (s.length > max) fail(`${label} must be at most ${max} characters.`);
      if (pattern && !pattern.test(s)) fail(patternMsg || `${label} looks invalid.`);
      return s;
    };
  },
  email(label = 'Email') {
    return rules.str(label, { max: 160, lower: true, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, patternMsg: 'Enter a valid email address.' });
  },
  phone(label = 'Phone number', { required = true } = {}) {
    return (v) => {
      if (isEmpty(v)) return required ? fail(`${label} is required.`) : null;
      const s = String(v).replace(/[\s\-()]/g, '');
      if (!/^\+?\d{10,14}$/.test(s)) fail(`${label} should be 10-14 digits (e.g. 98765 43210).`);
      return s;
    };
  },
  int(label, { min = -Infinity, max = Infinity, required = true } = {}) {
    return (v) => {
      if (isEmpty(v)) return required ? fail(`${label} is required.`) : null;
      const n = Number(v);
      if (!Number.isInteger(n)) fail(`${label} must be a whole number.`);
      if (n < min) fail(`${label} must be at least ${min}.`);
      if (n > max) fail(`${label} must be at most ${max}.`);
      return n;
    };
  },
  num(label, { min = -Infinity, max = Infinity, required = true } = {}) {
    return (v) => {
      if (isEmpty(v)) return required ? fail(`${label} is required.`) : null;
      const n = Number(v);
      if (!Number.isFinite(n)) fail(`${label} must be a number.`);
      if (n < min) fail(`${label} must be at least ${min}.`);
      if (n > max) fail(`${label} must be at most ${max}.`);
      return n;
    };
  },
  oneOf(label, list, { required = true } = {}) {
    return (v) => {
      if (isEmpty(v)) return required ? fail(`${label} is required.`) : null;
      if (!list.includes(v)) fail(`${label} has an invalid value.`);
      return v;
    };
  },
  bool({ required = false } = {}) {
    return (v) => {
      if (v === undefined || v === null || v === '') return required ? fail('This field is required.') : false;
      if (v === true || v === 'true' || v === 1 || v === '1' || v === 'on') return true;
      if (v === false || v === 'false' || v === 0 || v === '0' || v === 'off') return false;
      return fail('Invalid yes/no value.');
    };
  },
  date(label = 'Date', { required = true } = {}) {
    return (v) => {
      if (isEmpty(v)) return required ? fail(`${label} is required.`) : null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(`${label} must be a valid date.`);
      const d = new Date(v + 'T00:00:00Z');
      if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) fail(`${label} must be a valid date.`);
      return v;
    };
  },
  time(label = 'Time', { required = true } = {}) {
    return (v) => {
      if (isEmpty(v)) return required ? fail(`${label} is required.`) : null;
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail(`${label} must be a valid time (HH:MM).`);
      return v;
    };
  },
  list(label, item, { max = 50, min = 0 } = {}) {
    return (v) => {
      if (v === undefined || v === null) v = [];
      if (!Array.isArray(v)) fail(`${label} must be a list.`);
      if (v.length > max) fail(`${label} can have at most ${max} items.`);
      if (v.length < min) fail(`${label} needs at least ${min} item(s).`);
      return v.map((x) => item(x));
    };
  },
  password(label = 'Password') {
    return (v) => {
      if (typeof v !== 'string' || v.length < 8) fail(`${label} must be at least 8 characters.`);
      if (v.length > 200) fail(`${label} is too long.`);
      if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) fail(`${label} must include at least one letter and one number.`);
      return v;
    };
  },
};

export function validate(schema, data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw badRequest('Invalid request body.');
  const out = {};
  const fields = {};
  for (const [key, rule] of Object.entries(schema)) {
    try {
      const r = rule(data[key]);
      if (r !== undefined) out[key] = r;
    } catch (e) {
      fields[key] = e.message;
    }
  }
  const keys = Object.keys(fields);
  if (keys.length) throw badRequest(fields[keys[0]], fields);
  return out;
}
