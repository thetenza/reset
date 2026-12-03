// Разбор 18: свой календарь вместо системного (тот листал годы колесом и выглядел по-разному в браузерах).
// input[type=date][data-datecal] — одна дата: кнопка с датой, по клику окошко с месяцем, быстрый выбор месяца и года.
// [data-cal-range] с полями name=from и name=to — период: первый клик «с», второй «по».
// Значение остаётся в самом поле (yyyy-mm-dd), поэтому формы и data-autosubmit работают как раньше.
(() => {
  const MON = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const MONg = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const pad = (n) => String(n).padStart(2, '0');
  const key = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const parse = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v.split('-').map(Number) : null);
  const todayKey = () => { const t = new Date(); return key(t.getFullYear(), t.getMonth(), t.getDate()); };
  const human = (v) => { const p = parse(v); return p ? `${p[2]} ${MONg[p[1] - 1]} ${p[0]}` : ''; };
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ico = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';

  // Сетка месяца. opts: { sel: [from, to] | [one], onPick(k), hover }
  function month(box, view, opts) {
    box.textContent = '';
    const head = el('div', 'cal-h');
    const prev = el('button', 'cal-nav', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', 'Предыдущий месяц');
    const next = el('button', 'cal-nav', '›'); next.type = 'button'; next.setAttribute('aria-label', 'Следующий месяц');
    const ms = el('select', 'cal-sel'); ms.setAttribute('aria-label', 'Месяц'); ms.setAttribute('data-native', ''); MON.forEach((n, i) => { const o = el('option', '', n); o.value = i; if (i === view.m) o.selected = true; ms.append(o); });
    const ys = el('select', 'cal-sel'); ys.setAttribute('aria-label', 'Год'); ys.setAttribute('data-native', ''); const ty = new Date().getFullYear(); for (let y = ty - 5; y <= ty + 2; y += 1) { const o = el('option', '', y); o.value = y; if (y === view.y) o.selected = true; ys.append(o); }
    head.append(prev, ms, ys, next); box.append(head);
    const go = (dy, dm) => { const d = new Date(view.y, view.m + dm, 1); view.y = d.getFullYear(); view.m = d.getMonth(); month(box, view, opts); };
    prev.onclick = (e) => { e.preventDefault(); go(0, -1); }; next.onclick = (e) => { e.preventDefault(); go(0, 1); };
    ms.onchange = () => { view.m = Number(ms.value); month(box, view, opts); }; ys.onchange = () => { view.y = Number(ys.value); month(box, view, opts); };
    const g = el('div', 'cal-g'); WD.forEach((w) => g.append(el('span', 'cal-wd', w)));
    const first = (new Date(view.y, view.m, 1).getDay() + 6) % 7; const n = new Date(view.y, view.m + 1, 0).getDate();
    for (let i = 0; i < first; i += 1) g.append(el('span', 'cal-e'));
    const [a, b] = opts.sel(); const t = todayKey();
    for (let d = 1; d <= n; d += 1) {
      const k = key(view.y, view.m, d); const btn = el('button', 'cal-d', d); btn.type = 'button'; btn.dataset.k = k;
      if (k === t) btn.classList.add('is-today');
      if (k === a || k === b) btn.classList.add('is-sel');
      if (a && b && k > a && k < b) btn.classList.add('is-in');
      if (opts.max && k > opts.max) btn.disabled = true;
      btn.onclick = (e) => { e.preventDefault(); opts.onPick(k); };
      g.append(btn);
    }
    box.append(g);
    if (opts.foot) box.append(opts.foot());
  }

  function single(inp) {
    if (inp.dataset.calOn) return; inp.dataset.calOn = '1';
    const wrap = el('span', 'cal-wrap'); inp.before(wrap); wrap.append(inp); inp.type = 'hidden';
    const btn = el('button', 'cal-btn'); btn.type = 'button'; btn.innerHTML = ico; const lab = el('span', '', human(inp.value) || inp.getAttribute('placeholder') || 'Выбрать дату'); btn.append(lab);
    btn.setAttribute('aria-label', inp.getAttribute('aria-label') || 'Дата'); wrap.append(btn);
    const pop = el('div', 'cal-pop'); pop.hidden = true; wrap.append(pop);
    const p0 = parse(inp.value) || parse(todayKey()); const view = { y: p0[0], m: p0[1] - 1 };
    const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    const set = (k) => { inp.value = k; lab.textContent = human(k) || 'Выбрать дату'; close(); inp.dispatchEvent(new Event('change', { bubbles: true })); };
    const foot = () => { const f = el('div', 'cal-f'); const t = el('button', 'cal-l', 'Сегодня'); t.type = 'button'; t.onclick = (e) => { e.preventDefault(); set(todayKey()); }; f.append(t);
      if (!inp.required && inp.value) { const c = el('button', 'cal-l', 'Очистить'); c.type = 'button'; c.onclick = (e) => { e.preventDefault(); set(''); }; f.append(c); } return f; };
    btn.onclick = (e) => { e.preventDefault(); if (!pop.hidden) return close(); const p = parse(inp.value); if (p) { view.y = p[0]; view.m = p[1] - 1; } month(pop, view, { sel: () => [inp.value], onPick: set, foot }); pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); };
    document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }

  function range(box) {
    if (box.dataset.calOn) return; box.dataset.calOn = '1';
    const from = box.querySelector('input[name=from]'); const to = box.querySelector('input[name=to]'); if (!from || !to) return;
    [from, to].forEach((i) => { const l = i.closest('label'); i.type = 'hidden'; i.removeAttribute('required'); if (l) { l.before(i); l.remove(); } });
    const info = el('div', 'cal-ri'); const cal = el('div', 'cal-inline'); box.prepend(info, cal);
    const p0 = parse(from.value) || parse(todayKey()); const view = { y: p0[0], m: p0[1] - 1 };
    let step = from.value && !to.value ? 1 : 0;
    const draw = () => { info.textContent = from.value ? `${human(from.value)}${to.value && to.value !== from.value ? ` — ${human(to.value)}` : step ? ' — выберите конец' : ''}` : 'Выберите начало периода'; month(cal, view, { sel: () => [from.value, to.value], onPick: pick, max: todayKey() }); };
    const pick = (k) => { if (!step) { from.value = k; to.value = ''; step = 1; } else { if (k < from.value) { to.value = from.value; from.value = k; } else to.value = k; step = 0; } draw(); };
    box.closest('form')?.addEventListener('submit', (e) => { if (!from.value) { e.preventDefault(); info.textContent = 'Сначала выберите дату начала'; } else if (!to.value) to.value = from.value; });
    draw();
  }

  // в админке — все поля дат; на других страницах — только с data-datecal
  const scan = (root = document) => { if (!root.querySelectorAll) return; root.querySelectorAll('[data-cal-range]').forEach(range); root.querySelectorAll('input[type=date][data-datecal], .ad input[type=date]').forEach((i) => { if (!i.closest('[data-cal-range]')) single(i); }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => scan()); else scan();
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) scan(n.parentNode || n); }))).observe(document.documentElement, { childList: true, subtree: true });
})();
