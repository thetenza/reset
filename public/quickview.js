// Быстрый просмотр товара (разбор 11): клик по предложению в списке открывает панель справа.
// Кнопка «Купить» и клик с Ctrl/Cmd ведут на страницу товара как раньше; на телефоне — обычный переход.
(() => {
  const wide = () => window.matchMedia('(min-width: 901px)').matches;
  let box = null; let last = null;
  const close = () => { if (!box) return; box.classList.remove('is-in'); document.documentElement.classList.remove('qv-lock'); setTimeout(() => { box.hidden = true; }, 200); last?.focus({ preventScroll: true }); };
  const make = () => {
    box = document.createElement('div'); box.className = 'qv'; box.hidden = true;
    box.innerHTML = '<div class="qv-bg" data-qv-close></div><aside class="qv-panel" role="dialog" aria-modal="true" aria-label="Быстрый просмотр"><button type="button" class="qv-x" data-qv-close aria-label="Закрыть"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><div class="qv-body" data-qv-body></div></aside>';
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
      const add = (h) => body.insertAdjacentHTML('beforeend', h);
      add(`<div class="qv-top">${img ? `<img class="qv-img" src="${img.getAttribute('src')}" alt="">` : ''}<div><h2 class="qv-h">${pick('h1')?.textContent || ''}</h2>${price ? `<div class="qv-price">${price.innerHTML}</div>` : ''}</div></div>`);
      if (meta) add(`<div class="pp-meta qv-meta">${meta.innerHTML}</div>`);
      add(`<div class="qv-act"><a class="btn qv-buy" href="${href}">Купить</a><a class="btn btn-ghost qv-more" href="${href}">Открыть товар</a></div>`);
      if (about) add(`<section class="qv-about"><h3>Описание</h3><div>${about.innerHTML}</div></section>`);
      document.dispatchEvent(new Event('reset:cards')); // подсветить «В избранное»
    } catch { location.href = href; }
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('.of-link'); if (!a || !wide() || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault(); last = a; open(a.getAttribute('href'));
  });
})();
