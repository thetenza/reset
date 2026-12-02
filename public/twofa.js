// Страница /2fa: код двухфакторной защиты (TOTP, как в Google Authenticator) считается прямо в браузере.
// Ключ берётся из поля или из адреса после «#» — эта часть адреса не уходит на сервер. Ничего не сохраняем.
(() => {
  const box = document.querySelector('[data-2fa]'); if (!box) return;
  const input = box.querySelector('[data-2fa-key]'); const out = box.querySelector('[data-2fa-code]');
  const bar = box.querySelector('[data-2fa-bar]'); const left = box.querySelector('[data-2fa-left]'); const msg = box.querySelector('[data-2fa-msg]');
  const clean = (s) => String(s || '').toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  const b32 = (s) => {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; const out2 = [];
    for (const ch of s) { const v = A.indexOf(ch); if (v < 0) return null; bits += v.toString(2).padStart(5, '0'); }
    for (let i = 0; i + 8 <= bits.length; i += 8) out2.push(parseInt(bits.slice(i, i + 8), 2));
    return new Uint8Array(out2);
  };
  let key = null; let lastStep = -1; let lastKey = '';
  const code = async (raw, step) => {
    if (!key || lastKey !== raw) { const bytes = b32(raw); if (!bytes || bytes.length < 10) return null; key = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']); lastKey = raw; }
    const msg8 = new ArrayBuffer(8); const dv = new DataView(msg8); dv.setUint32(0, Math.floor(step / 2 ** 32)); dv.setUint32(4, step >>> 0);
    const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg8)); const o = h[h.length - 1] & 15;
    const n = ((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1e6;
    return String(n).padStart(6, '0');
  };
  const show = (c) => { out.textContent = c ? `${c.slice(0, 3)} ${c.slice(3)}` : '— — —  — — —'; out.dataset.code = c || ''; box.classList.toggle('has-code', Boolean(c)); };
  const tick = async () => {
    const t = Date.now() / 1000; const step = Math.floor(t / 30); const rest = 30 - (t % 30);
    bar.style.width = `${(rest / 30) * 100}%`; left.textContent = Math.ceil(rest);
    box.classList.toggle('is-late', rest < 6);
    const raw = clean(input.value);
    if (!raw) { show(''); msg.textContent = ''; lastStep = -1; return; }
    if (step === lastStep && raw === lastKey) return;
    const c = await code(raw, step).catch(() => null);
    if (!c) { show(''); msg.textContent = 'Ключ не похож на ключ 2FA: нужны латинские буквы A–Z и цифры 2–7.'; lastStep = -1; return; }
    msg.textContent = ''; lastStep = step; show(c);
  };
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash) input.value = clean(fromHash);
  input.addEventListener('input', () => { lastStep = -1; const v = clean(input.value); history.replaceState(null, '', v ? `#${v}` : location.pathname); tick(); });
  out.addEventListener('click', () => {
    const c = out.dataset.code; if (!c) return;
    navigator.clipboard?.writeText(c).then(() => { box.classList.add('is-copied'); msg.textContent = 'Код скопирован'; setTimeout(() => { box.classList.remove('is-copied'); msg.textContent = ''; }, 1400); });
  });
  tick(); setInterval(tick, 250);
})();
