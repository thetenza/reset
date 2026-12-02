// Разбор 12: тип товара, платформа и сортировка меняются без перезагрузки страницы —
// загружаем новую страницу в фоне и подменяем только содержимое [data-soft-root].
(() => {
  const root = () => document.querySelector('[data-soft-root]');
  if (!root()) return;
  let busy = null;
  const swap = async (url, push) => {
    const r = root(); if (!r) { location.href = url; return; }
    busy?.abort(); busy = new AbortController();
    r.classList.add('is-loading');
    try {
      const res = await fetch(url, { signal: busy.signal, credentials: 'same-origin' });
      if (!res.ok) throw new Error(res.status);
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      const next = doc.querySelector('[data-soft-root]'); if (!next) throw new Error('no root');
      const y = window.scrollY;
      r.replaceWith(next);
      document.title = doc.title;
      if (push) history.pushState({ soft: 1 }, '', url);
      window.scrollTo(0, y);
      document.dispatchEvent(new Event('reset:cards'));
    } catch (e) { if (e.name !== 'AbortError') location.href = url; }
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-soft]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    a.closest('details')?.removeAttribute('open');
    swap(new URL(a.getAttribute('href'), location.href).href, true);
  });
  window.addEventListener('popstate', () => swap(location.href, false));
})();
