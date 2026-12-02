// Виджет «Пополнение сервисов» (разбор 10, по образцу GGSEL): у каждой вкладки свои поля.
// kind: amount — сумма с быстрыми кнопками + регион/валюта + логин; nominal — номинал карты + регион;
// options — несколько списков (платформа, регион, издание). Цена в кнопке «Купить за …» пересчитывается сразу.
(() => {
  const box = document.querySelector('[data-topup]');
  if (!box) return;
  const tabs = JSON.parse(document.getElementById('topup-data').textContent);
  const form = box.querySelector('[data-topup-form]');
  const fields = box.querySelector('[data-fields]');
  const btn = box.querySelector('[data-buy]');
  const note = box.querySelector('[data-note]');
  const sym = { RUB: '₽', KZT: '₸', USD: '$', TRY: '₺', INR: '₹', EUR: '€', STAR: '★' };
  const flagSvg = {
    RUB: '<svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice"><rect width="3" height="2" fill="#fff"/><rect y=".667" width="3" height=".667" fill="#1c57d6"/><rect y="1.333" width="3" height=".667" fill="#e0322b"/></svg>',
    KZT: '<svg viewBox="0 0 30 20" preserveAspectRatio="xMidYMid slice"><rect width="30" height="20" fill="#00afca"/><circle cx="15" cy="9.5" r="4" fill="#fec50c"/><path d="M8.5 15.5c2 1.6 4.2 2.2 6.5 2.2s4.5-.6 6.5-2.2" fill="none" stroke="#fec50c" stroke-width="1.2"/></svg>',
    USD: '<svg viewBox="0 0 19 10" preserveAspectRatio="xMidYMid slice"><rect width="19" height="10" fill="#b22234"/><path d="M0 1.15h19M0 2.7h19M0 4.23h19M0 5.77h19M0 7.3h19M0 8.85h19" stroke="#fff" stroke-width=".77"/><rect width="7.6" height="5.4" fill="#3c3b6e"/><g fill="#fff"><circle cx="1.3" cy="1.1" r=".35"/><circle cx="3.1" cy="1.1" r=".35"/><circle cx="4.9" cy="1.1" r=".35"/><circle cx="6.7" cy="1.1" r=".35"/><circle cx="2.2" cy="2.4" r=".35"/><circle cx="4" cy="2.4" r=".35"/><circle cx="5.8" cy="2.4" r=".35"/><circle cx="1.3" cy="3.7" r=".35"/><circle cx="3.1" cy="3.7" r=".35"/><circle cx="4.9" cy="3.7" r=".35"/><circle cx="6.7" cy="3.7" r=".35"/></g></svg>',
    TRY: '<svg viewBox="0 0 30 20" preserveAspectRatio="xMidYMid slice"><rect width="30" height="20" fill="#e30a17"/><circle cx="11.5" cy="10" r="5" fill="#fff"/><circle cx="12.75" cy="10" r="4" fill="#e30a17"/><path d="M16.2 10l4.1-1.33-2.53 3.49V7.84l2.53 3.49z" fill="#fff"/></svg>',
    INR: '<svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice"><rect width="3" height="2" fill="#fff"/><rect width="3" height=".667" fill="#ff9933"/><rect y="1.333" width="3" height=".667" fill="#138808"/><circle cx="1.5" cy="1" r=".2" fill="none" stroke="#000080" stroke-width=".05"/></svg>',
    EUR: '<svg viewBox="0 0 30 20" preserveAspectRatio="xMidYMid slice"><rect width="30" height="20" fill="#003399"/><g fill="#ffcc00"><circle cx="15" cy="4" r=".9"/><circle cx="18" cy="4.8" r=".9"/><circle cx="20.2" cy="7" r=".9"/><circle cx="21" cy="10" r=".9"/><circle cx="20.2" cy="13" r=".9"/><circle cx="18" cy="15.2" r=".9"/><circle cx="15" cy="16" r=".9"/><circle cx="12" cy="15.2" r=".9"/><circle cx="9.8" cy="13" r=".9"/><circle cx="9" cy="10" r=".9"/><circle cx="9.8" cy="7" r=".9"/><circle cx="12" cy="4.8" r=".9"/></g></svg>',
  };  const byCode = { RU: 'RUB', KZ: 'KZT', US: 'USD', TR: 'TRY', IN: 'INR', EU: 'EUR' };
  const flagOf = (code) => flagSvg[byCode[code] || code] || '';
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n);
  const chev = '<svg class="cdd-chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const check = '<svg class="cdd-check" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  let t = tabs[0]; let st = {};
  // Свой выпадающий список: подпись сверху, флаги, галочка у выбранного
  const dd = (key, label, items, cls = '') => `<div class="tp2-input tp3-dd cdd ${cls}" data-cdd="${key}">
      <button type="button" class="cdd-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}">${label ? `<small class="tp3-cap">${esc(label)}</small>` : ''}<span class="tp3-val" data-cdd-label></span>${chev}</button>
      <div class="cdd-pop" role="listbox" aria-label="${esc(label)}" hidden><div class="cdd-list">${items.map((it, i) => `<button type="button" role="option" class="cdd-opt" data-i="${i}">${it.flag ? `<span class="flag">${flagOf(it.flag)}</span>` : ''}<span class="cdd-txt">${esc(it.text)}</span>${check}</button>`).join('')}</div></div></div>`;
  const lim = () => { const r = t.regions?.[st.reg] || {}; return { min: r.min ?? t.min, max: r.max ?? t.max }; };
  const chipsOf = () => t.regions?.[st.reg]?.chips || t.chips || [];
  // Быстрые номиналы: популярные из chips региона (или все), клик выбирает номинал без пересчёта валют
  const nomChips = () => { const r = t.regions[st.reg]; return r.nominals.map(([v], i) => [v, i]).filter(([v]) => !r.chips || r.chips.includes(v)).slice(0, 4); };
  const regItems = () => t.regions.map((r) => ({ text: r.label, flag: r.code }));
  const nomItems = () => t.regions[st.reg].nominals.map(([v]) => ({ text: `${fmt(v)} ${sym[t.regions[st.reg].cur] || ''}` }));

  const build = () => {
    let h = '';
    if (t.kind === 'nominal' && st.nom < 0) st.nom = nomChips()[0]?.[1] ?? 0;
    if (t.kind === 'amount') {
      h = `<div class="tp3-row"><label class="tp2-input tp3-amt"><small class="tp3-cap">${esc(t.amountLabel || 'Сумма')}</small><input type="text" inputmode="numeric" name="amount" autocomplete="off" value="${st.amount}" aria-label="${esc(t.amountLabel || 'Сумма')}"></label>
        ${t.regions.length > 1 ? dd('reg', '', regItems(), 'tp3-cur') : ''}</div>
        <div class="tp-chips tp2-chips" data-chips>${chipsOf().map((v) => `<button type="button" data-v="${v}">${fmt(v)} ${t.unit || sym[t.regions[st.reg].cur] || ''}</button>`).join('')}</div>
        <div class="tp2-input tp3-login"><input type="text" name="login" autocomplete="off" placeholder="${esc(t.loginLabel)}" aria-label="${esc(t.loginLabel)}">${t.loginHelp ? `<span class="tp3-help" tabindex="0">${esc(t.loginLink || 'Где взять?')}<span class="tp3-tip" role="tooltip">${esc(t.loginHelp)}</span></span>` : ''}</div>`;
    } else if (t.kind === 'nominal') {
      h = `<div class="tp3-row">${dd('nom', 'Номинал', nomItems(), 'tp3-grow')}${t.regions.length > 1 ? dd('reg', 'Регион', regItems(), 'tp3-cur') : ''}</div>
        <div class="tp-chips tp2-chips tp3-nom-chips" data-nchips>${nomChips().map(([v, i]) => `<button type="button" data-i="${i}">${fmt(v)} ${sym[t.regions[st.reg].cur] || ''}</button>`).join('')}</div>`;
    } else {
      h = `<div class="tp3-row tp3-row3">${t.fields.map((f, i) => dd(`f${i}`, f.label, f.options)).join('')}</div>`;
    }
    fields.innerHTML = h;
    if (t.kind === 'options' && t.note) note.innerHTML = `${esc(t.note)}${t.noteLink ? ` · <a href="${esc(t.noteLink)}">${esc(t.noteLinkText || 'Подробнее')}</a>` : ''}`;
    else note.textContent = '';
    wire();
    sync();
  };
  const label = (key) => {
    if (key === 'reg') return t.regions[st.reg].label;
    if (key === 'nom') return nomItems()[st.nom].text;
    const f = t.fields[Number(key.slice(1))]; return f.options[st[key] || 0].text;
  };
  const sel = (key) => (key === 'reg' ? st.reg : key === 'nom' ? st.nom : st[key] || 0);
  const price = () => {
    if (t.kind === 'amount') { const a = Number(String(st.amount).replace(/[^\d]/g, '')) || 0; return { a, rub: Math.round(a * t.regions[st.reg].rate) }; }
    if (t.kind === 'nominal') return { rub: t.regions[st.reg].nominals[st.nom][1] };
    return { rub: t.base + t.fields.reduce((n, f, i) => n + (f.options[st[`f${i}`] || 0].add || 0), 0) };
  };
  const sync = () => {
    fields.querySelectorAll('[data-cdd]').forEach((d) => {
      const k = d.dataset.cdd; const i = sel(k);
      const it = d.querySelectorAll('.cdd-opt')[i];
      const flag = it?.querySelector('.flag');
      d.querySelector('[data-cdd-label]').innerHTML = `${flag ? flag.outerHTML : ''}${esc(label(k))}`;
      d.querySelectorAll('.cdd-opt').forEach((o, j) => { o.classList.toggle('is-on', j === i); o.setAttribute('aria-selected', j === i); });
    });
    const { a, rub } = price();
    btn.textContent = rub ? `Купить за ${fmt(rub)} ₽` : 'Купить';
    const chips = fields.querySelector('[data-chips]');
    if (chips) chips.querySelectorAll('button').forEach((c) => c.classList.toggle('is-on', Number(c.dataset.v) === a));
    fields.querySelectorAll('[data-nchips] button').forEach((c) => c.classList.toggle('is-on', Number(c.dataset.i) === st.nom));
    if (t.kind === 'amount') note.textContent = a && (a < lim().min || a > lim().max) ? `От ${fmt(lim().min)} до ${fmt(lim().max)} ${t.unit || sym[t.regions[st.reg].cur] || ''}` : '';
  };
  let openDd = null;
  const close = () => { if (!openDd) return; const p = openDd.querySelector('.cdd-pop'); p.classList.remove('is-in'); p.hidden = true; openDd.classList.remove('is-open'); box.classList.remove('cdd-up'); openDd.querySelector('.cdd-btn').setAttribute('aria-expanded', 'false'); openDd = null; };
  const wire = () => {
    fields.querySelectorAll('[data-cdd]').forEach((d) => {
      const b = d.querySelector('.cdd-btn'); const p = d.querySelector('.cdd-pop');
      b.addEventListener('click', () => { const was = openDd === d; close(); if (was) return; openDd = d; d.classList.add('is-open'); box.classList.add('cdd-up'); b.setAttribute('aria-expanded', 'true'); p.hidden = false; requestAnimationFrame(() => p.classList.add('is-in')); (p.querySelector('.is-on') || p.querySelector('.cdd-opt'))?.focus({ preventScroll: true }); });
      p.addEventListener('click', (e) => {
        const o = e.target.closest('.cdd-opt'); if (!o) return;
        const k = d.dataset.cdd; const i = Number(o.dataset.i);
        if (k === 'reg') { st.reg = i; st.nom = -1; const c = chipsOf(); if (t.kind === 'amount' && c.length) st.amount = String(c[c.length - 1]); } else if (k === 'nom') st.nom = i; else st[k] = i;
        close(); b.focus({ preventScroll: true });
        if (k === 'reg') build(); else sync();
      });
      d.addEventListener('keydown', (e) => {
        if (p.hidden) return;
        const opts = [...p.querySelectorAll('.cdd-opt')]; const i = opts.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); close(); b.focus(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); opts[(i + 1) % opts.length].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
        else if (e.key === 'Tab') close();
      });
    });
    const amt = form.querySelector('[name=amount]');
    if (amt) amt.addEventListener('input', () => { st.amount = amt.value.replace(/[^\d]/g, ''); if (amt.value !== st.amount) amt.value = st.amount; sync(); });
    const chips = fields.querySelector('[data-chips]');
    if (chips) chips.addEventListener('click', (e) => { const c = e.target.closest('button'); if (c) { st.amount = c.dataset.v; amt.value = st.amount; sync(); } });
    fields.querySelector('[data-nchips]')?.addEventListener('click', (e) => { const c = e.target.closest('button'); if (c) { st.nom = Number(c.dataset.i); sync(); } });
  };
  document.addEventListener('pointerdown', (e) => { if (openDd && !openDd.contains(e.target)) close(); });

  const select = (i) => {
    close(); t = tabs[i];
    st = { reg: 0, nom: -1, amount: String(t.chips?.[2] ?? t.chips?.[0] ?? '') };
    if (t.brand) box.dataset.brand = t.brand;
    box.dataset.kind = t.kind;
    box.querySelectorAll('.ttab').forEach((b, j) => { b.classList.toggle('is-on', i === j); b.setAttribute('aria-selected', i === j); });
    build();
  };
  box.querySelectorAll('.ttab').forEach((b) => b.addEventListener('click', () => select(Number(b.dataset.tab))));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { a } = price();
    if (t.kind === 'amount' && (!a || a < lim().min || a > lim().max)) { form.querySelector('[name=amount]')?.focus(); sync(); return; }
    if (!t.slug) { note.textContent = `Пополнение ${t.name} скоро появится на сайте`; return; }
    const q = new URLSearchParams();
    if (t.kind === 'amount') { q.set('amount', a); q.set('currency', t.regions[st.reg].cur); q.set('login', form.querySelector('[name=login]')?.value.trim() || ''); }
    else if (t.kind === 'nominal') { q.set('nominal', t.regions[st.reg].nominals[st.nom][0]); q.set('currency', t.regions[st.reg].cur); }
    else t.fields.forEach((f, i) => q.set(f.label, f.options[st[`f${i}`] || 0].text));
    location.href = `/p/${t.slug}?${q}`;
  });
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
  select(0);
  alignBuy();
})();
