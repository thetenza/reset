// Предпросмотр блока главной в админке: ссылки открываются в новой вкладке, «Купить» в пополнении ничего не покупает
document.addEventListener('submit', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (a) { e.preventDefault(); e.stopImmediatePropagation(); window.open(a.href, '_blank', 'noopener'); return; }
  if (e.target.closest('[data-buy], button[type=submit]')) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
