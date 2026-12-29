// Shared UI pieces: chips, photo uploader, opening-hours editor, area picker, tabs.
import { h, $, $$, state, compressImage, toast, esc, POST } from './core.js';

export const chips = (name, list, selected = [], { radio = false } = {}) => h`<div class="chips">${list.map((v) => {
  const [val, label] = Array.isArray(v) ? v : [v, v];
  return h`<label class="chip"><input type="${radio ? 'radio' : 'checkbox'}" name="${name}" value="${val}" ${selected.includes(val) ? 'checked' : ''}><span>${label}</span></label>`;
})}</div>`;

export const options = (list, selected, blank) => h`${blank ? h`<option value="">${blank}</option>` : ''}${list.map((v) => {
  const [val, label] = Array.isArray(v) ? v : [v, v];
  return h`<option value="${val}" ${String(selected) === String(val) ? 'selected' : ''}>${label}</option>`;
})}`;

export function tabs(items, active) {
  return h`<nav class="tabs" aria-label="Section">${items.map(([href, label, count]) => h`<a href="${href}" aria-current="${href === active ? 'page' : 'false'}">${label}${count ? h`<span class="count">${count}</span>` : ''}</a>`)}</nav>`;
}

// ---- Photo / file uploader ----
export function uploaderHtml(id, { label = 'Photos', hint = '', multiple = true, accept = 'image/*', field = id, cta = 'Tap to add photos' } = {}) {
  return h`<div class="field" data-field="${field}"><span id="${id}-l">${label}</span>
    <label class="drop" id="${id}-drop"><input type="file" id="${id}-in" accept="${accept}" ${multiple ? 'multiple' : ''} aria-labelledby="${id}-l">
      <b>${cta}</b><br><small class="muted">${hint || 'Choose from your gallery, or take a photo with your camera. Drag and drop works on a computer.'}</small></label>
    <div class="thumbs" id="${id}-thumbs"></div></div>`;
}

export function initUploader(root, id, { max = 5, onChange } = {}) {
  const files = [];
  const input = $(`#${id}-in`, root); const drop = $(`#${id}-drop`, root); const thumbs = $(`#${id}-thumbs`, root);
  const urls = new Map();
  const draw = () => {
    thumbs.innerHTML = '';
    files.forEach((f, i) => {
      const t = document.createElement('div'); t.className = 'thumb';
      if (f.type.startsWith('image/')) {
        if (!urls.has(f)) urls.set(f, URL.createObjectURL(f));
        const im = document.createElement('img'); im.src = urls.get(f); im.alt = `Selected photo ${i + 1}`; t.appendChild(im);
      } else { t.style.cssText = 'display:grid;place-items:center;padding:.4rem;font-size:.75rem;text-align:center;word-break:break-all'; t.textContent = f.name; }
      const b = document.createElement('button'); b.type = 'button'; b.textContent = '×'; b.setAttribute('aria-label', `Remove ${f.name}`);
      b.addEventListener('click', () => { files.splice(i, 1); if (urls.has(f)) { URL.revokeObjectURL(urls.get(f)); urls.delete(f); } draw(); onChange?.(files); });
      t.appendChild(b); thumbs.appendChild(t);
    });
  };
  const add = async (list) => {
    for (const f of list) {
      if (files.length >= max) { toast(`You can add up to ${max} files here.`, 'error'); break; }
      if (f.size > 12 * 1024 * 1024 && !f.type.startsWith('image/')) { toast(`${f.name} is too large (max 12 MB).`, 'error'); continue; }
      files.push(f.type.startsWith('image/') ? await compressImage(f) : f);
    }
    draw(); onChange?.(files);
  };
  input.addEventListener('change', async () => { await add([...input.files]); input.value = ''; });
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => add([...e.dataTransfer.files]));
  return { files: () => files, clear: () => { files.length = 0; draw(); } };
}

// ---- Opening hours ----
export const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
export function hoursHtml(hours = {}) {
  return h`<div class="hours">${DAYS.map(([k, l]) => {
    const d = hours[k] || { closed: false, open: '09:00', close: '20:00' };
    return h`<div class="hrow"><b>${l}</b><label class="checkline"><input type="checkbox" name="hc_${k}" ${d.closed ? 'checked' : ''}><span>Closed</span></label>
      <label class="sr" for="ho_${k}">${l} opens</label><input type="time" id="ho_${k}" name="ho_${k}" value="${d.open || '09:00'}">
      <label class="sr" for="hx_${k}">${l} closes</label><input type="time" id="hx_${k}" name="hx_${k}" value="${d.close || '20:00'}"></div>`;
  })}</div>`;
}
export function readHours(form) {
  return Object.fromEntries(DAYS.map(([k]) => [k, { closed: form.elements[`hc_${k}`].checked, open: form.elements[`ho_${k}`].value, close: form.elements[`hx_${k}`].value }]));
}

// ---- City + area picker ----
export const cityList = () => state.config.cities;
export function areaChips(cityId, selected = []) {
  const city = cityList().find((c) => c.id === Number(cityId));
  if (!city) return h`<p class="muted small">Choose a city first.</p>`;
  return chips('area_ids', city.areas.map((a) => [String(a.id), a.name]), selected.map(String));
}
export function bindCityAreas(root) {
  const sel = $('[name=city_id]', root); const box = $('#area-box', root); const all = $('[name=serves_all_city]', root);
  if (!sel || !box) return;
  const sync = () => { box.hidden = !!all?.checked; };
  sel.addEventListener('change', () => { box.querySelector('.chips-holder').innerHTML = areaChips(sel.value).s; });
  all?.addEventListener('change', sync); sync();
  bindChipFilter(root);
}

// ---- Misc ----
export const csvList = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
export const statusNote = (b) => {
  if (!b) return '';
  if (b.status === 'pending') return h`<div class="note-box" role="status"><b>Your registration is being reviewed.</b> You can finish your profile and add photos now. Requests and quotations unlock once our team verifies your bakery.</div>`;
  if (b.status === 'rejected') return h`<div class="form-alert" role="status"><b>Registration not approved.</b> ${b.status_reason || ''} You can update your profile and write to support to be reviewed again.</div>`;
  if (b.status === 'suspended') return h`<div class="form-alert" role="status"><b>Your bakery is suspended.</b> ${b.status_reason || ''}</div>`;
  return '';
};
export const imgs = (ids, cls = 'refs', alt = 'Customer reference photo') => h`<div class="${cls}">${ids.map((id) => h`<img src="/api/files/${id}" alt="${alt}" loading="lazy" data-zoom>`)}</div>`;
export { esc };

// ---- Verification by code: the person chooses to verify their phone OR their email ----
export const otpHtml = () => {
  const c = state.config; if (!c.otp_phone && !c.otp_email) return '';
  const both = c.otp_phone && c.otp_email; const first = c.otp_phone ? 'phone' : 'email';
  return h`<fieldset class="field" data-field="otp"><legend>Verify your account</legend>
    ${both ? h`<p class="hint" style="margin:0 0 .4rem">Choose where we should send your code.</p>${chips('verify_via', [['phone', 'Text message to my phone'], ['email', 'Email me a code']], ['phone'], { radio: true })}` : h`<input type="hidden" name="verify_via" value="${first}">`}
    <div class="row" style="margin-top:.6rem"><button type="button" class="btn dark sm" id="otp-send" style="flex:none">Send code</button><span class="small muted" id="otp-timer" aria-live="off"></span></div>
    <div class="otp-boxes" id="otp-boxes" role="group" aria-label="6-digit verification code">${[0, 1, 2, 3, 4, 5].map((i) => h`<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" data-i="${i}" ${i === 0 ? 'autocomplete="one-time-code"' : 'autocomplete="off"'} aria-label="Digit ${i + 1} of 6">`)}</div>
    <input type="hidden" name="otp" value="">
    <small class="hint" id="otp-msg" role="status"></small></fieldset>`;
};
export const otpValues = (f) => ({ otp: f.elements.otp?.value.trim() || '', verify_via: (f.querySelector('[name=verify_via]:checked') || f.querySelector('[name=verify_via]'))?.value || 'phone' });

export function bindOtp(root) {
  const btn = $('#otp-send', root); if (!btn) return;
  const msg = $('#otp-msg', root); const timerEl = $('#otp-timer', root); const hidden = $('[name=otp]', root);
  const boxes = $$('#otp-boxes input', root); let timer; let checking = 0;
  const via = () => ($('[name=verify_via]:checked', root) || $('[name=verify_via]', root)).value;
  const label = () => (via() === 'email' ? 'email address' : 'phone number');
  const say = (text, kind = '') => { msg.textContent = text; msg.style.color = kind === 'bad' ? 'var(--bad)' : kind === 'ok' ? 'var(--ok)' : ''; };
  const mark = (state2) => boxes.forEach((b) => { b.classList.toggle('bad', state2 === 'bad'); b.classList.toggle('ok', state2 === 'ok'); });
  const value = () => boxes.map((b) => b.value).join('');
  const clear = () => { boxes.forEach((b) => { b.value = ''; }); hidden.value = ''; mark(''); };
  const hint = () => { say(`Fill in your ${label()} above, then tap Send code.`); };

  // Real-time feedback as soon as 6 digits are in.
  const verifyNow = async () => {
    const code = value(); hidden.value = code; mark('');
    if (code.length < 6) return;
    const kind = via(); const input = $(`[name=${kind === 'email' ? 'email' : 'phone'}]`, root); const id = ++checking;
    say('Checking the code…');
    try {
      await POST('/api/auth/otp/check', { ...(kind === 'phone' ? { phone: input.value.trim() } : { email: input.value.trim() }), otp: code });
      if (id !== checking) return; mark('ok'); say(`Code verified. Now finish creating your account.`, 'ok');
    } catch (e) { if (id !== checking) return; mark('bad'); say(e.message, 'bad'); setTimeout(() => { if (id === checking) { boxes.forEach((x) => { x.value = ''; }); hidden.value = ''; boxes[0].focus(); } }, 900); }
  };
  boxes.forEach((b, i) => {
    b.addEventListener('input', () => {
      const digits = b.value.replace(/\D/g, ''); b.value = digits.slice(-1);
      if (digits.length > 1) { digits.slice(0, 6 - i).split('').forEach((d, k) => { boxes[i + k].value = d; }); boxes[Math.min(i + digits.length, 5)].focus(); }
      else { for (let k = i + 1; k < 6; k++) boxes[k].value = ''; if (b.value && i < 5) boxes[i + 1].focus(); }
      verifyNow();
    });
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !b.value && i > 0) { boxes[i - 1].focus(); boxes[i - 1].value = ''; verifyNow(); }
      else if (e.key === 'ArrowLeft' && i > 0) boxes[i - 1].focus();
      else if (e.key === 'ArrowRight' && i < 5) boxes[i + 1].focus();
    });
    b.addEventListener('paste', (e) => {
      const d = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6); if (!d) return; e.preventDefault();
      boxes.forEach((x, k) => { x.value = d[k] || ''; }); boxes[Math.min(d.length, 5)].focus(); verifyNow();
    });
    b.addEventListener('focus', () => b.select());
  });

  hint();
  const reset = () => { hint(); clear(); clearInterval(timer); timerEl.textContent = ''; btn.disabled = false; btn.textContent = 'Send code'; };
  $$('[name=verify_via]', root).forEach((r) => r.addEventListener('change', reset));
  const cooldown = (n) => { clearInterval(timer); btn.disabled = true; const tick = () => { if (n <= 0) { clearInterval(timer); timerEl.textContent = ''; btn.disabled = false; btn.textContent = 'Resend code'; return; } btn.textContent = 'Code sent'; timerEl.textContent = `Resend available in ${n--}s`; }; tick(); timer = setInterval(tick, 1000); };
  btn.addEventListener('click', async () => {
    const kind = via(); const input = $(`[name=${kind === 'email' ? 'email' : 'phone'}]`, root); const v = input.value.trim();
    const valid = kind === 'phone' ? /^(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$|^\+?\d{10,14}$/.test(v.replace(/[()]/g, '')) : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
    if (!valid) { say(`Enter a valid ${label()} first.`, 'bad'); input.focus(); return; }
    btn.disabled = true; clear();
    try {
      const r = await POST('/api/auth/otp/send', kind === 'phone' ? { phone: v } : { email: v });
      say(r.dev_code ? `Test mode: nothing was sent. Your code is ${r.dev_code}.`
        : r.mode === 'console' ? 'Sending isn’t set up on this server yet. Ask the site owner for the code.'
          : kind === 'phone' ? `We sent an SMS to ${v}. The code is valid for 5 minutes.` : `We emailed a code to ${v}. It’s valid for 5 minutes. Check your spam folder too.`);
      cooldown(Number(state.config.otp_cooldown) || 60); boxes[0].focus();
    } catch (e) { say(e.message, 'bad'); btn.disabled = false; }
  });
}

// ---- Live email check: tells people straight away when an address looks mistyped, throwaway or non-existent ----
export function bindEmailCheck(root) {
  const input = $('[name=email]', root); if (!input || !state.config.email_check) return;
  const note = document.createElement('small'); note.className = 'hint'; note.setAttribute('role', 'status'); input.insertAdjacentElement('afterend', note);
  let last = '';
  const run = async () => {
    const v = input.value.trim().toLowerCase();
    if (!v || v === last || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return;
    last = v; note.style.color = ''; note.textContent = 'Checking this email address…'; input.removeAttribute('aria-invalid');
    try {
      const r = await POST('/api/auth/check-email', { email: v });
      if (input.value.trim().toLowerCase() !== v) return;
      if (r.ok) { note.style.color = 'var(--ok)'; note.textContent = 'This email address looks good.'; }
      else {
        note.style.color = 'var(--bad)'; note.textContent = r.message; input.setAttribute('aria-invalid', 'true');
        if (r.suggestion) { const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.style.marginLeft = '.4rem'; b.textContent = 'Use ' + r.suggestion; b.addEventListener('click', () => { input.value = r.suggestion; last = ''; run(); }); note.appendChild(b); }
      }
    } catch { note.textContent = ''; }
  };
  input.addEventListener('blur', run); input.addEventListener('input', () => { last = ''; note.textContent = ''; input.removeAttribute('aria-invalid'); });
}

// ---- Searchable area box: type to filter the list; an area that isn't listed can be typed in ----
export function areaPickerHtml(cityId) {
  return h`<div class="field combo" data-field="area_id"><span id="area-l">Your nearest area</span>
    <div class="combo-box"><input type="text" id="area-q" placeholder="Type your area or the nearest one, e.g. Kondapur" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="area-list" aria-labelledby="area-l" data-city="${cityId}">
    <input type="hidden" name="area_id" value=""><input type="hidden" name="area_name" value="">
    <ul id="area-list" class="combo-list" role="listbox" hidden></ul></div>
    <small class="hint" id="area-hint">Choose your area, or the nearest one on the list, so we ask bakeries close to you.</small></div>`;
}
export function bindAreaPicker(root, { onChange } = {}) {
  const q = $('#area-q', root); const list = $('#area-list', root); const hint = $('#area-hint', root);
  const idIn = $('[name=area_id]', root); const nameIn = $('[name=area_name]', root);
  if (!q) return null;
  const areas = () => (state.config.cities.find((c) => c.id === Number(q.dataset.city))?.areas || []);
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  let opts = []; let active = -1;
  const setHint = () => {
    hint.textContent = nameIn.value ? `“${nameIn.value}” isn’t on our list yet, so we’ll ask bakeries across the city.` : 'Choose your area, or the nearest one on the list, so we ask bakeries close to you.';
    hint.classList.toggle('private', !!nameIn.value);
  };
  const close = () => { list.hidden = true; q.setAttribute('aria-expanded', 'false'); active = -1; };
  const choose = (o) => {
    if (!o) return;
    if (o.id) { idIn.value = o.id; nameIn.value = ''; } else { idIn.value = ''; nameIn.value = o.name; }
    q.value = o.name;
    close(); setHint(); onChange?.();
  };
  const draw = () => {
    const t = norm(q.value);
    const hits = t ? areas().filter((a) => norm(a.name).includes(t)).sort((a, b) => norm(a.name).indexOf(t) - norm(b.name).indexOf(t)) : areas();
    opts = hits.slice(0, t ? 8 : 60).map((a) => ({ id: a.id, name: a.name }));
    const typed = q.value.trim();
    if (typed.length >= 2 && !areas().some((a) => norm(a.name) === t)) opts.push({ id: null, name: typed, typed: true });
    list.innerHTML = opts.length
      ? opts.map((o, i) => h`<li role="option" id="area-o${i}" data-i="${i}" class="${o.typed ? 'typed' : ''}" aria-selected="${i === active}">${o.typed ? h`<b>＋ Use “${o.name}”</b><small>My area isn’t on the list and nothing nearby is</small>` : o.name}</li>`).join('')
      : h`<li class="none">Type your area name</li>`.s;
    list.hidden = false; q.setAttribute('aria-expanded', 'true');
  };
  q.addEventListener('focus', draw);
  q.addEventListener('input', () => { idIn.value = ''; nameIn.value = ''; active = -1; draw(); setHint(); onChange?.(); });
  q.addEventListener('keydown', (e) => {
    if (list.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) draw();
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(opts.length - 1, active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); }
    else if (e.key === 'Enter') { if (!list.hidden && opts.length) { e.preventDefault(); choose(opts[Math.max(0, active)]); } return; }
    else if (e.key === 'Escape') { close(); return; } else return;
    $$('li', list).forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    q.setAttribute('aria-activedescendant', `area-o${active}`);
    $(`#area-o${active}`, list)?.scrollIntoView({ block: 'nearest' });
  });
  // pointerdown fires before the text box loses focus, so the tap is not lost.
  list.addEventListener('pointerdown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); choose(opts[Number(li.dataset.i)]); } });
  q.addEventListener('blur', () => setTimeout(() => {
    if (!idIn.value && !nameIn.value && q.value.trim()) {
      // Exact name: use it. Nothing similar on the list: treat it as a new area. Otherwise ask them to pick.
      const t = norm(q.value);
      const exact = areas().find((a) => norm(a.name) === t);
      const similar = areas().some((a) => norm(a.name).includes(t));
      if (exact) choose({ id: exact.id, name: exact.name });
      else if (!similar && q.value.trim().length >= 2) choose({ id: null, name: q.value.trim() });
      else hint.textContent = 'Pick your area from the list, or tap “Use …” if it isn’t there.';
    }
    close();
  }, 120));
  return { setCity: (id) => { q.dataset.city = id; q.value = ''; idIn.value = ''; nameIn.value = ''; setHint(); } };
}

// ---- Filter box for long lists of chips (bakery service areas). Ticked chips always stay visible. ----
export function bindChipFilter(root) {
  $$('[data-chip-filter]', root).forEach((inp) => {
    inp.addEventListener('input', () => {
      const box = $(inp.dataset.chipFilter, root);
      const t = inp.value.trim().toLowerCase();
      $$('.chip', box).forEach((c) => { c.hidden = !!t && !c.textContent.toLowerCase().includes(t) && !c.querySelector('input:checked'); });
    });
  });
}
