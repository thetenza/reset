// «✓ Скопировано»: крошечная плашка на месте подсказки над кнопкой, сама исчезает (решение Arthur 01.12)
window.copyTip = (el) => {
  document.querySelectorAll('.sz-hint.is-on, .q-hint.is-on').forEach((t) => t.classList.remove('is-on'));
  document.querySelectorAll('.copy-tip').forEach((t) => t.remove());
  const t = document.createElement('div'); t.className = 'copy-tip'; t.setAttribute('role', 'status');
  t.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>Скопировано';
  document.body.append(t);
  const r = (el || document.body).getBoundingClientRect(); const w = t.offsetWidth; const h = t.offsetHeight;
  const z = parseFloat(getComputedStyle(document.body).zoom) || 1;
  let x = (r.left + r.width / 2) - w / 2; x = Math.max(8, Math.min(innerWidth / z - w - 8, x));
  let y = r.top - h - 8; if (y < 8) y = r.bottom + 8;
  t.style.left = `${x}px`; t.style.top = `${y}px`;
  setTimeout(() => t.classList.add('is-out'), 1100); setTimeout(() => t.remove(), 1500);
};
