// Общий просмотр фото поверх страницы (разбор 30). Подключать на любой странице: <script src="/static/lightbox.js" defer></script> + /static/lightbox.css.
// Открывает картинки-ссылки в чатах (a > img внутри .msg, .case-m, .msg-imgs, .sc-imgs, .case-imgs или любого [data-lightbox]).
// Кнопки: отдалить, приблизить, повернуть, скачать, закрыть; стрелки — листать фото этой переписки. Колесо — масштаб, перетаскивание — сдвиг, двойной клик — 2×/1×.
// Ctrl/⌘ + клик по-прежнему открывает фото в новой вкладке.
(() => {
  if (window.resetLightbox) return;
  const AREA = '.msg, .case-m, .msg-imgs, .sc-imgs, .case-imgs, .sup-imgs, [data-lightbox]';
  const GROUP = '[data-chat-body], .case-list, .sc-body, .od-chat, [data-lightbox-group], [data-lightbox]';
  const ICO = {
    out: '<path d="M5 12h14"/>', in: '<path d="M12 5v14M5 12h14"/>',
    rot: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    prev: '<path d="m15 5-7 7 7 7"/>', next: '<path d="m9 5 7 7-7 7"/>',
  };
  const svg = (p) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  let el; let list = []; let i = 0; let z = 1; let r = 0; let tx = 0; let ty = 0; let lastFocus = null;
  const img = () => el.querySelector('.lbx-img');
  const apply = () => { const m = img(); m.style.setProperty('transform', `translate(${tx}px, ${ty}px) scale(${z}) rotate(${r}deg)`); el.querySelector('[data-lbx-z]').textContent = `${Math.round(z * 100)}%`; el.classList.toggle('is-zoomed', z > 1); };
  const zoom = (k) => { z = Math.min(5, Math.max(1, Math.round(z * k * 100) / 100)); if (z === 1) { tx = 0; ty = 0; } apply(); };
  const show = (n) => {
    i = (n + list.length) % list.length; z = 1; r = 0; tx = 0; ty = 0;
    const m = img(); m.classList.add('is-loading'); m.onload = () => m.classList.remove('is-loading'); m.src = list[i]; apply();
    const many = list.length > 1; el.querySelectorAll('.lbx-nav').forEach((b) => { b.hidden = !many; });
    el.querySelector('[data-lbx-n]').textContent = many ? `${i + 1} / ${list.length}` : '';
    const a = el.querySelector('[data-lbx-dl]'); a.href = list[i]; a.setAttribute('download', (list[i].split('/').pop() || 'photo').split('?')[0]);
  };
  const close = () => { if (!el || el.hidden) return; el.classList.remove('is-open'); document.documentElement.classList.remove('lbx-lock'); setTimeout(() => { el.hidden = true; img().removeAttribute('src'); }, 180); lastFocus?.focus?.(); };
  const build = () => {
    el = document.createElement('div'); el.className = 'lbx'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Просмотр фото');
    el.innerHTML = `<div class="lbx-stage" data-lbx-stage><img class="lbx-img" alt="Фото" draggable="false"></div>
      <button type="button" class="lbx-btn lbx-nav lbx-prev" data-lbx-prev aria-label="Предыдущее фото">${svg(ICO.prev)}</button>
      <button type="button" class="lbx-btn lbx-nav lbx-next" data-lbx-next aria-label="Следующее фото">${svg(ICO.next)}</button>
      <div class="lbx-bar">
        <span class="lbx-n" data-lbx-n></span>
        <button type="button" class="lbx-btn" data-lbx-out aria-label="Отдалить" title="Отдалить">${svg(ICO.out)}</button>
        <span class="lbx-z" data-lbx-z>100%</span>
        <button type="button" class="lbx-btn" data-lbx-in aria-label="Приблизить" title="Приблизить">${svg(ICO.in)}</button>
        <button type="button" class="lbx-btn" data-lbx-rot aria-label="Повернуть" title="Повернуть">${svg(ICO.rot)}</button>
        <a class="lbx-btn" data-lbx-dl aria-label="Скачать" title="Скачать" href="#">${svg(ICO.dl)}</a>
        <button type="button" class="lbx-btn" data-lbx-x aria-label="Закрыть" title="Закрыть (Esc)">${svg(ICO.x)}</button>
      </div>`;
    document.body.append(el);
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-lbx-x]')) return close();
      if (e.target.closest('[data-lbx-in]')) return zoom(1.5);
      if (e.target.closest('[data-lbx-out]')) return zoom(1 / 1.5);
      if (e.target.closest('[data-lbx-rot]')) { r = (r + 90) % 360; return apply(); }
      if (e.target.closest('[data-lbx-prev]')) return show(i - 1);
      if (e.target.closest('[data-lbx-next]')) return show(i + 1);
      if (e.target.closest('[data-lbx-dl]')) return;
      if (e.target === el || e.target.matches('[data-lbx-stage]')) close(); // клик мимо фото — закрыть
    });
    el.addEventListener('dblclick', (e) => { if (!e.target.closest('.lbx-img')) return; if (z > 1) { z = 1; tx = 0; ty = 0; apply(); } else zoom(2); });
    el.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
    let drag = null;
    el.addEventListener('pointerdown', (e) => { if (z <= 1 || !e.target.closest('.lbx-img')) return; drag = { x: e.clientX - tx, y: e.clientY - ty }; el.classList.add('is-drag'); e.target.setPointerCapture?.(e.pointerId); });
    el.addEventListener('pointermove', (e) => { if (!drag) return; tx = e.clientX - drag.x; ty = e.clientY - drag.y; apply(); });
    const up = () => { drag = null; el.classList.remove('is-drag'); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    document.addEventListener('keydown', (e) => {
      if (!el || el.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowLeft') show(i - 1); else if (e.key === 'ArrowRight') show(i + 1);
      else if (e.key === '+' || e.key === '=') zoom(1.5); else if (e.key === '-') zoom(1 / 1.5);
    }, true);
  };
  const open = (urls, start = 0) => {
    if (!el) build(); list = urls; lastFocus = document.activeElement;
    el.hidden = false; document.documentElement.classList.add('lbx-lock'); show(start);
    requestAnimationFrame(() => el.classList.add('is-open')); el.querySelector('[data-lbx-x]').focus({ preventScroll: true });
  };
  window.resetLightbox = { open, close };
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const a = e.target.closest?.('a[href]'); if (!a || !a.querySelector('img') || !a.closest(AREA)) return;
    e.preventDefault(); e.stopPropagation();
    const g = a.closest(GROUP) || a.parentElement;
    const links = [...g.querySelectorAll('a[href]')].filter((x) => x.querySelector('img') && x.closest(AREA));
    const urls = links.map((x) => x.href); open(urls, Math.max(0, links.indexOf(a)));
  }, true);
})();
