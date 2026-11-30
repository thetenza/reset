// Подсказки «?» и [data-tip] на сайте, в кабинете покупателя и в админке (как в кабинете продавца)
(() => {
  let tip = null; let cur = null;
  const hide = () => { cur = null; tip?.classList.remove('is-on'); };
  const show = (el) => {
    cur = el;
    if (!tip) { tip = document.createElement('div'); tip.className = 'q-hint'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    tip.textContent = el.dataset.tip;
    const r = el.getBoundingClientRect(); const w = tip.offsetWidth; const h = tip.offsetHeight;
    let x = r.left + r.width / 2 - w / 2; x = Math.max(8, Math.min(innerWidth - w - 8, x));
    let y = r.top - h - 8; if (y < 8) y = r.bottom + 8;
    tip.style.left = `${x}px`; tip.style.top = `${y}px`; tip.classList.add('is-on');
  };
  document.addEventListener('pointerover', (e) => { const el = e.target.closest?.('[data-tip]'); if (!el) { hide(); return; } if (el !== cur) show(el); });
  document.addEventListener('focusin', (e) => { if (e.target.matches?.('.q-tip')) show(e.target); });
  document.addEventListener('focusout', hide);
  document.addEventListener('click', (e) => { const b = e.target.closest?.('.q-tip'); if (b) { e.preventDefault(); if (cur === b) hide(); else show(b); } });
  addEventListener('scroll', hide, true);
})();
