// Быстрый просмотр товара (разбор 11–12): клик по предложению открывает окно по центру — своё, не боковая панель.
// Кнопка «Купить» и клик с Ctrl/Cmd ведут на страницу товара как раньше; на телефоне — обычный переход.
(() => {
  const wide = () => window.matchMedia('(min-width: 901px)').matches;
  let box = null; let last = null;
  const close = () => { if (!box) return; box.classList.remove('is-in'); document.documentElement.classList.remove('qv-lock'); setTimeout(() => { box.hidden = true; }, 200); last?.focus({ preventScroll: true }); };
  const make = () => {
    box = document.createElement('div'); box.className = 'qv'; box.hidden = true;
    box.innerHTML = '<div class="qv-bg" data-qv-close></div><aside class="qv-panel" role="dialog" aria-modal="true" aria-label="Быстрый просмотр товара"><button type="button" class="qv-x" data-qv-close aria-label="Закрыть"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><div class="qv-body" data-qv-body></div></aside>';
    document.body.append(box);
    box.addEventListener('click', (e) => { if (e.target.closest('[data-qv-close]')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box && !box.hidden) close(); });
  };
  const open = async (href) => {
    if (!box) make();
    const body = box.querySelector('[data-qv-body]');
    body.innerHTML = '<div class="qv-load"></div>';
    box.hidden = false; document.documentElement.classList.add('qv-lock');
    requestAnimationFrame(() => box.classList.add('is-in'));
    box.querySelector('.qv-x').focus({ preventScroll: true });
    try {
      const doc = new DOMParser().parseFromString(await (await fetch(href, { credentials: 'same-origin' })).text(), 'text/html');
      const pick = (s) => doc.querySelector(s);
      const img = pick('.gallery-main img');
      const meta = pick('.pp-meta');
      const about = pick('.pp-about-body');
      const price = pick('.pp-price-row');
      body.innerHTML = '';
      const slug = href.split('/p/')[1]?.split(/[?#]/)[0] || '';
      const heart = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5c-2.2 4.6-9.2 9-9.2 9z"/></svg>';
      if (meta) meta.querySelector('.pp-fav')?.remove();
      body.innerHTML = `<div class="qv-grid">
        <div class="qv-buybox">${img ? `<img class="qv-img" src="${img.getAttribute('src')}" alt="">` : ''}
          ${price ? `<div class="qv-price">${price.innerHTML}</div>` : ''}
          <a class="btn qv-buy" href="${href}">Купить</a>
          <button type="button" class="pp-fav qv-fav" data-fav="${slug}" aria-pressed="false">${heart}<span>В избранное</span></button>
        </div>
        <div class="qv-info"><h2 class="qv-h">${pick('h1')?.textContent || ''}</h2>
          ${meta ? `<div class="pp-meta qv-meta">${meta.innerHTML}</div>` : ''}
          ${about ? `<div class="qv-about">${about.innerHTML}</div>` : ''}
          <a class="qv-more" href="${href}">Открыть страницу товара →</a></div></div>`;
      document.dispatchEvent(new Event('reset:cards')); // подсветить «В избранное»
    } catch { location.href = href; }
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('.of-link'); if (!a || !wide() || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault(); last = a; open(a.getAttribute('href'));
  });
})();
