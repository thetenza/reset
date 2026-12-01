// Виджет «Пополнение сервисов»: вкладки, быстрые суммы, ориентировочная цена, переход к товару.
(() => {
  const box = document.querySelector('[data-topup]');
  if (!box) return;
  const tabsCfg = JSON.parse(document.getElementById('topup-data').textContent);
  const form = box.querySelector('[data-topup-form]');
  const amount = form.amount, login = form.login, cur = form.currency;
  const chips = box.querySelector('[data-chips]');
  const btn = box.querySelector('[data-buy]');
  const note = box.querySelector('[data-note]');
  const sym = { RUB: '₽', KZT: '₸', USD: '$', TRY: '₺', INR: '₹', EUR: '€' };
  let t = tabsCfg[0];

  const num = () => Number(String(amount.value).replace(/[^\d]/g, '')) || 0;
  const fmt = (n) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n);
  const render = () => {
    const a = num();
    const out = a && (a < t.min || a > t.max);
    if (!t.slug) {
      btn.textContent = a ? `Купить за ${fmt(Math.round(a * t.rate))} ${sym[cur.value] || cur.value}` : 'Купить';
      note.textContent = '';
    } else {
      btn.textContent = a ? `Купить за ${fmt(Math.round(a * t.rate))} ${sym[cur.value] || cur.value}` : 'Купить';
      note.textContent = out ? `Сумма от ${fmt(t.min)} до ${fmt(t.max)} ${sym[cur.value] || cur.value}` : 'Точная цена — на следующем шаге, до оплаты';
    }
    chips.querySelectorAll('button').forEach((c) => c.classList.toggle('is-on', Number(c.dataset.v) === a));
  };
  // Свой выпадающий список валюты (вместо системного): флаги, заголовок «Регион …», галочка у выбранной
  const flagSvg = {
    RUB: '<svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice"><rect width="3" height="2" fill="#fff"/><rect y=".667" width="3" height=".667" fill="#1c57d6"/><rect y="1.333" width="3" height=".667" fill="#e0322b"/></svg>',
    KZT: '<svg viewBox="0 0 30 20" preserveAspectRatio="xMidYMid slice"><rect width="30" height="20" fill="#00afca"/><circle cx="15" cy="9.5" r="4" fill="#fec50c"/><path d="M8.5 15.5c2 1.6 4.2 2.2 6.5 2.2s4.5-.6 6.5-2.2" fill="none" stroke="#fec50c" stroke-width="1.2"/></svg>',
    USD: '<svg viewBox="0 0 19 10" preserveAspectRatio="xMidYMid slice"><rect width="19" height="10" fill="#b22234"/><path d="M0 1.15h19M0 2.7h19M0 4.23h19M0 5.77h19M0 7.3h19M0 8.85h19" stroke="#fff" stroke-width=".77"/><rect width="7.6" height="5.4" fill="#3c3b6e"/><g fill="#fff"><circle cx="1.3" cy="1.1" r=".35"/><circle cx="3.1" cy="1.1" r=".35"/><circle cx="4.9" cy="1.1" r=".35"/><circle cx="6.7" cy="1.1" r=".35"/><circle cx="2.2" cy="2.4" r=".35"/><circle cx="4" cy="2.4" r=".35"/><circle cx="5.8" cy="2.4" r=".35"/><circle cx="1.3" cy="3.7" r=".35"/><circle cx="3.1" cy="3.7" r=".35"/><circle cx="4.9" cy="3.7" r=".35"/><circle cx="6.7" cy="3.7" r=".35"/></g></svg>',
    TRY: '<svg viewBox="0 0 30 20" preserveAspectRatio="xMidYMid slice"><rect width="30" height="20" fill="#e30a17"/><circle cx="11.5" cy="10" r="5" fill="#fff"/><circle cx="12.75" cy="10" r="4" fill="#e30a17"/><path d="M16.2 10l4.1-1.33-2.53 3.49V7.84l2.53 3.49z" fill="#fff"/></svg>',
    INR: '<svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice"><rect width="3" height="2" fill="#fff"/><rect width="3" height=".667" fill="#ff9933"/><rect y="1.333" width="3" height=".667" fill="#138808"/><circle cx="1.5" cy="1" r=".2" fill="none" stroke="#000080" stroke-width=".05"/></svg>',
    EUR: '<svg viewBox="0 0 30 20" preserveAspectRatio="xMidYMid slice"><rect width="30" height="20" fill="#003399"/><g fill="#ffcc00"><circle cx="15" cy="4" r=".9"/><circle cx="18" cy="4.8" r=".9"/><circle cx="20.2" cy="7" r=".9"/><circle cx="21" cy="10" r=".9"/><circle cx="20.2" cy="13" r=".9"/><circle cx="18" cy="15.2" r=".9"/><circle cx="15" cy="16" r=".9"/><circle cx="12" cy="15.2" r=".9"/><circle cx="9.8" cy="13" r=".9"/><circle cx="9" cy="10" r=".9"/><circle cx="9.8" cy="7" r=".9"/><circle cx="12" cy="4.8" r=".9"/></g></svg>',
  };
  const country = { RUB: 'RU', KZT: 'KZ', USD: 'US', TRY: 'TR', INR: 'IN', EUR: 'EU' };
  const cdd = box.querySelector('[data-cdd]');
  const cBtn = cdd.querySelector('.cdd-btn'), cPop = cdd.querySelector('.cdd-pop'), cList = cdd.querySelector('[data-cdd-list]');
  const curLabel = (c) => `${c}${sym[c] ? `, ${sym[c]}` : ''}`;
  const check = '<svg class="cdd-check" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const markCur = () => {
    cdd.querySelector('[data-cdd-label]').textContent = curLabel(cur.value);
    cList.querySelectorAll('.cdd-opt').forEach((o) => { const on = o.dataset.v === cur.value; o.classList.toggle('is-on', on); o.setAttribute('aria-selected', on); });
  };
  const buildCur = () => {
    cdd.querySelector('[data-cdd-cap]').textContent = `Регион ${t.balanceName || t.short || t.name}`;
    cList.innerHTML = t.currencies.map((c) => `<button type="button" role="option" class="cdd-opt" data-v="${c}" title="${country[c] || c}"><span class="flag">${flagSvg[c] || ''}</span><span class="cdd-txt">${curLabel(c)}</span>${check}</button>`).join('');
    markCur();
  };
  const openCur = (on) => {
    cdd.classList.toggle('is-open', on);
    box.classList.toggle('cdd-up', on);
    cBtn.setAttribute('aria-expanded', on);
    if (on) { cPop.hidden = false; requestAnimationFrame(() => cPop.classList.add('is-in')); (cList.querySelector('.is-on') || cList.firstElementChild)?.focus({ preventScroll: true }); }
    else { cPop.classList.remove('is-in'); cPop.hidden = true; }
  };
  cBtn.addEventListener('click', () => openCur(cPop.hidden));
  cList.addEventListener('click', (e) => {
    const o = e.target.closest('.cdd-opt'); if (!o) return;
    cur.value = o.dataset.v; markCur(); render(); openCur(false); cBtn.focus({ preventScroll: true });
  });
  cdd.addEventListener('keydown', (e) => {
    if (cPop.hidden) { if (e.key === 'ArrowDown') { e.preventDefault(); openCur(true); } return; }
    const opts = [...cList.querySelectorAll('.cdd-opt')], i = opts.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); openCur(false); cBtn.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); opts[(i + 1) % opts.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
    else if (e.key === 'Tab') openCur(false);
  });
  document.addEventListener('pointerdown', (e) => { if (!cPop.hidden && !cdd.contains(e.target)) openCur(false); });

  const select = (i) => {
    if (!cPop.hidden) openCur(false);
    t = tabsCfg[i];
    if (t.brand) box.dataset.brand = t.brand;
    box.querySelectorAll('.ttab').forEach((b, j) => { b.classList.toggle('is-on', i === j); b.setAttribute('aria-selected', i === j); });
    chips.innerHTML = '';
    for (const v of t.chips) { const c = document.createElement('button'); c.type = 'button'; c.dataset.v = v; c.textContent = `${fmt(v)} ${sym[t.currencies[0]] || ''}`; chips.append(c); }
    cur.innerHTML = t.currencies.map((c) => `<option value="${c}">${c}${sym[c] ? `, ${sym[c]}` : ''}</option>`).join('');
    buildCur();
    box.querySelector('[data-login-label]').textContent = t.loginLabel;
    const ll = box.querySelector('[data-login-label-vis]'); if (ll) ll.textContent = t.loginLabel;
    const tn = box.querySelector('[data-tab-name]'); if (tn) tn.textContent = t.balanceName || t.short || t.name;
    login.placeholder = t.loginLabel;
    box.querySelectorAll('[data-login-help]').forEach((a) => { a.title = t.loginHelp; });
    amount.value = t.chips[1] ?? t.chips[0];
    render();
  };
  box.querySelectorAll('.ttab').forEach((b) => b.addEventListener('click', () => select(Number(b.dataset.tab))));
  chips.addEventListener('click', (e) => { const c = e.target.closest('button'); if (c) { amount.value = c.dataset.v; render(); } });
  amount.addEventListener('input', render);
  cur.addEventListener('change', render);
  box.querySelectorAll('[data-login-help]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault())); // подсказка — только всплывающая (title), без текста под кнопкой
  // Нижний край «Купить за …» — на одной линии с нижним краем кнопки «Купить» у карточки слева (только когда они рядом)
  const buyBtn = box.querySelector('[data-buy]');
  const alignBuy = () => {
    buyBtn.style.marginBottom = ''; buyBtn.style.position = 'relative'; buyBtn.style.top = '';
    const left = [...document.querySelectorAll('.spot-buy')].filter((b) => b.getBoundingClientRect().right < box.getBoundingClientRect().left).pop();
    if (!left) return;
    // у body бывает zoom (крупный шрифт): разницу на экране переводим в пиксели CSS
    const z = parseFloat(getComputedStyle(document.body).zoom) || 1;
    const d = (buyBtn.getBoundingClientRect().bottom - left.getBoundingClientRect().bottom) / z;
    if (Math.abs(d) > 0.5 && Math.abs(d) < 120) buyBtn.style.top = `${-d}px`;
  };
  alignBuy(); addEventListener('resize', alignBuy); addEventListener('load', alignBuy); document.fonts?.ready.then(alignBuy);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!t.slug) { note.textContent = `Пополнение ${t.name} скоро появится в ${document.title.split('—')[0].trim()}`; return; }
    const a = num();
    if (!a || a < t.min || a > t.max) { amount.focus(); render(); return; }
    location.href = `/p/${t.slug}?amount=${a}&currency=${encodeURIComponent(cur.value)}&login=${encodeURIComponent(login.value.trim())}`;
  });
  select(0);
})();
