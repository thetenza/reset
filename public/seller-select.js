// Свои выпадающие списки в стиле кабинета вместо системных <select>.
// Настоящий <select> остаётся в форме (скрыт): значение, отправка и события change работают как раньше.
(() => {
  const chev = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const tick = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let open = null;
  const close = () => { if (!open) return; open.classList.remove('is-open'); open.querySelector('.sz-sel-btn').setAttribute('aria-expanded', 'false'); open = null; };
  const label = (sel) => sel.options[sel.selectedIndex]?.text || '';
  function refresh(w) { const sel = w.querySelector('select'); const t = w.querySelector('.sz-sel-t'); const l = label(sel); if (t.textContent !== l) t.textContent = l; if (w.classList.contains('is-disabled') !== sel.disabled) w.classList.toggle('is-disabled', sel.disabled); }
  function build(sel) {
    if (sel.closest('.sz-sel') || sel.multiple || sel.hasAttribute('data-native')) return;
    const w = document.createElement('div'); w.className = 'sz-sel';
    if (sel.name) w.dataset.name = sel.name;
    sel.parentNode.insertBefore(w, sel); w.appendChild(sel);
    sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
    w.insertAdjacentHTML('beforeend', `<button type="button" class="sz-sel-btn" aria-haspopup="listbox" aria-expanded="false" ${sel.getAttribute('aria-label') ? `aria-label="${esc(sel.getAttribute('aria-label'))}"` : ''}><span class="sz-sel-t"></span>${chev}</button><div class="sz-sel-pop" role="listbox"></div>`);
    refresh(w);
    sel.addEventListener('change', () => refresh(w));
  }
  function show(w) {
    const sel = w.querySelector('select'); if (sel.disabled) return;
    const pop = w.querySelector('.sz-sel-pop');
    // Длинный список (больше 12 пунктов или data-search) — с поиском сверху (разбор 11: «1000 магазинов листать»)
    const many = sel.options.length > 12 || sel.hasAttribute('data-search');
    pop.innerHTML = (many ? `<input type="search" class="sz-sel-q" placeholder="Поиск" aria-label="Поиск в списке" autocomplete="off">` : '') + [...sel.options].map((o, i) => `<button type="button" role="option" data-i="${i}" data-q="${esc((o.text + ' ' + (o.dataset.q || '')).toLowerCase())}" aria-selected="${o.selected}" ${o.disabled ? 'disabled' : ''}><span>${esc(o.text)}</span>${o.selected ? tick : ''}</button>`).join('');
    if (many) { const q = pop.querySelector('.sz-sel-q'); q.addEventListener('input', () => { const v = q.value.trim().toLowerCase(); pop.querySelectorAll('[data-i]').forEach((b) => { b.hidden = Boolean(v) && !b.dataset.q.includes(v); }); }); setTimeout(() => q.focus(), 0); }
    close(); w.classList.add('is-open'); open = w; w.querySelector('.sz-sel-btn').setAttribute('aria-expanded', 'true');
    const r = w.getBoundingClientRect(); w.classList.toggle('is-up', innerHeight - r.bottom < 260 && r.top > 260);
    pop.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.sz-sel-btn');
    if (btn) { const w = btn.closest('.sz-sel'); refresh(w); if (open === w) close(); else show(w); return; }
    const opt = e.target.closest('.sz-sel-pop [data-i]');
    if (opt) {
      const w = opt.closest('.sz-sel'); const sel = w.querySelector('select');
      sel.selectedIndex = Number(opt.dataset.i); refresh(w); close();
      sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
      w.querySelector('.sz-sel-btn').focus(); return;
    }
    if (open && !e.target.closest('.sz-sel')) close();
    if (e.target.closest('.sz-sel-q')) return;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) { const w = open; close(); w.querySelector('.sz-sel-btn').focus(); }
    if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault(); const items = [...open.querySelectorAll('.sz-sel-pop [data-i]:not([disabled])')];
      const i = items.indexOf(document.activeElement); const n = items[e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1)]; n?.focus();
    }
  });
  const scan = (root = document) => root.querySelectorAll('.sz select, [data-modal] select').forEach(build);
  let t = 0;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { scan(); document.querySelectorAll('.sz-sel').forEach(refresh); }, 30); }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => scan()); else scan();
})();

// Подсказки при наведении для [data-tip] (вместо системных title)
(() => {
  let tip = null; let cur = null;
  const hide = () => { cur = null; tip?.classList.remove('is-on'); };
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.('[data-tip], .sz [data-copy]'); if (!el || el === cur) { if (!el) hide(); return; }
    cur = el;
    if (!tip) { tip = document.createElement('div'); tip.className = 'sz-hint'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    tip.textContent = el.dataset.tip || 'Скопировать';
    const r = el.getBoundingClientRect(); const w = tip.offsetWidth; const h = tip.offsetHeight;
    let x = r.left + r.width / 2 - w / 2; x = Math.max(8, Math.min(innerWidth - w - 8, x));
    let y = r.top - h - 8; if (y < 8) y = r.bottom + 8;
    tip.style.left = `${x}px`; tip.style.top = `${y}px`; tip.classList.add('is-on');
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.sz-tip')) hide(); }); addEventListener('scroll', hide, true);
  // «Показать полностью» для длинных текстов и глазик у скрытых данных
  document.addEventListener('click', (e) => {
    const eye = e.target.closest('[data-reveal]');
    if (eye) { const sec = eye.parentElement.querySelector('[data-sec]'); const on = sec.textContent.startsWith('•'); sec.textContent = on ? sec.dataset.sec : '••••••••'; eye.classList.toggle('is-on', on); eye.dataset.tip = on ? 'Скрыть' : 'Показать'; return; }
    const b = e.target.closest('[data-clamp]'); if (!b) return;
    const box = b.parentElement; const open = box.classList.toggle('is-open'); b.textContent = open ? 'Свернуть' : 'Показать полностью';
  });
})();


// Ширина меню и колонок чата: перетаскивание за край, запоминается в браузере
(() => {
  const KEYS = { menu: ['--sz-side-user', 236, 320, 'reset:w-menu'], list: ['--sc-list-w', 230, 460, 'reset:w-list'], side: ['--sc-side-w', 260, 480, 'reset:w-side'] };
  const root = document.documentElement;
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  // заказ в споре (разбор 8): ширина деталей заказа своя, остальные заказы не трогает
  KEYS.sided = ['--sc-side-w-d', 260, 480, 'reset:w-side-d']; // лимит ширины как у обычных заказов (разбор 9)
  if (window.RESET_ADMIN) { // админка: свои ключи, колонки «Обращений» (список и правая панель)
    KEYS.menu = ['--sz-side-user', 236, 320, 'reset:adm-w-menu']; KEYS.list = ['--ad-list-w', 260, 480, 'reset:adm-w-list']; KEYS.side = ['--ad-side-w', 260, 480, 'reset:adm-w-side']; delete KEYS.sided;
  }
  const which = (h) => (h.dataset.rz === 'side' && KEYS.sided && h.closest('.sc.is-disp') ? 'sided' : h.dataset.rz);
  Object.values(KEYS).forEach(([v, , , k]) => { const x = get(k); if (x) root.style.setProperty(v, `${x}px`); });
  document.addEventListener('pointerdown', (e) => {
    const h = e.target.closest?.('[data-rz]'); if (!h) return;
    const [v, min, max, k] = KEYS[which(h)];
    const box = h.dataset.rz === 'menu' ? null : h.closest('.sc, .ad-ws').getBoundingClientRect();
    e.preventDefault(); h.setPointerCapture(e.pointerId); h.classList.add('is-drag'); document.body.classList.add('sz-resizing');
    let w = 0;
    const move = (ev) => {
      w = h.dataset.rz === 'menu' ? ev.clientX - 8 : h.dataset.rz === 'list' ? ev.clientX - box.left : box.right - ev.clientX;
      w = Math.round(Math.max(min, Math.min(max, w))); root.style.setProperty(v, `${w}px`);
    };
    const up = () => { h.classList.remove('is-drag'); document.body.classList.remove('sz-resizing'); h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); if (w) set(k, w); };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up);
  });
  document.addEventListener('dblclick', (e) => { const h = e.target.closest?.('[data-rz]'); if (!h) return; const [v, , , k] = KEYS[which(h)]; root.style.removeProperty(v); set(k, ''); });
})();


// Крестик в поиске; клик по любому месту поля данных копирует значение
document.addEventListener('click', (e) => {
  const c = e.target.closest?.('.sz-clear');
  if (c) { const i = c.parentNode.querySelector('input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); if (i.name && i.form && i.form.method === 'get') i.form.requestSubmit(); return; }
  const row = e.target.closest?.('.sc-fields > div');
  if (row && !e.target.closest('button, a') && e.detail === 1) row.querySelector('.sc-copy')?.click();
});


// Окно возврата: «Всю сумму» / «Часть»
document.addEventListener('change', (e) => {
  const r = e.target.closest?.('.sz-refund input[name=rk]'); if (!r) return;
  const f = r.form; const amt = f.querySelector('input[name=amount]'); const full = r.value === 'full';
  f.classList.toggle('is-part', !full);
  if (full) amt.value = amt.dataset.max; else { amt.value = ''; amt.focus(); }
});


// Окно «Продвигать товар» и «Поднять ставку»: места аукциона, выбор места, итог
(() => {
  const rub = (n) => `${Number(n).toLocaleString('ru-RU')} ₽`;
  const placeFor = (h, bid) => { const i = h.findIndex((x) => !x || bid > x.bid); return i + 1; };
  const paint = (f) => {
    const raise = f.hasAttribute('data-raise');
    const h = raise ? JSON.parse(f.dataset.hint || '[]') : (JSON.parse(f.dataset.hints || '{}')[f.querySelector('[data-ad-product]')?.selectedOptions[0]?.dataset.cat || ''] || []);
    const min = Number(f.dataset.min || 10);
    const bidIn = f.querySelector('[data-ad-bid]'); const bid = Math.round(Number(bidIn.value.replace(',', '.')) || 0);
    const days = raise ? Number(f.dataset.days) : Math.round(Number(f.querySelector('[data-ad-days]').value) || 0);
    const place = bid ? placeFor(h, bid) : 0;
    const box = f.querySelector('[data-ad-places]');
    box.innerHTML = h.map((x, i) => {
      const price = x ? x.bid + 1 : min;
      const now = !x ? 'Свободно' : x.mine ? `Ваш товар · ${rub(x.bid)}` : `Занято · ${rub(x.bid)}`;
      const act = x && x.mine ? 'Сейчас здесь ваш товар' : `${x ? 'Перебить' : 'Занять'} за ${rub(price)} в день`;
      return `<button type="button" class="sz-adp ${place === i + 1 ? 'is-on' : ''}" data-price="${x && x.mine ? x.bid : price}"><b>${i + 1} место</b><span>${now}</span><em>${act}</em></button>`;
    }).join('');
    const res = f.querySelector('[data-ad-res]');
    res.textContent = !bid ? '' : place ? `С этой ставкой товар будет на ${place} месте` : `С этой ставкой товар не попадёт в топ-${h.length}. Поставьте больше.`;
    res.classList.toggle('is-bad', Boolean(bid) && !place);
    if (raise) {
      const cur = Number(f.dataset.cur); const extra = Math.max(0, (bid - cur) * days);
      f.querySelector('[data-ad-sumline]').textContent = `Доплата: ${rub(Math.max(0, bid - cur))} × ${days} дн.`;
      f.querySelector('[data-ad-total]').textContent = rub(extra);
    } else {
      f.querySelector('[data-ad-sumline]').textContent = `${place ? `${place} место` : 'Вне топа'} · ${rub(bid)} × ${days} дн.`;
      f.querySelector('[data-ad-total]').textContent = rub(bid * days);
    }
  };
  const find = (e) => e.target.closest?.('[data-ad-form], [data-raise]');
  document.addEventListener('input', (e) => { const f = find(e); if (f) paint(f); });
  document.addEventListener('change', (e) => { const f = find(e); if (f) paint(f); });
  document.addEventListener('click', (e) => {
    const f = find(e); if (!f) return;
    const p = e.target.closest('.sz-adp'); if (p) { f.querySelector('[data-ad-bid]').value = p.dataset.price; paint(f); return; }
    const d = e.target.closest('[data-ad-dayseg] [data-days]');
    if (d) { f.querySelectorAll('[data-ad-dayseg] [data-days]').forEach((b) => b.classList.toggle('is-on', b === d)); f.querySelector('[data-ad-days]').value = d.dataset.days; paint(f); }
  });
  new MutationObserver(() => { document.querySelectorAll('[data-ad-form]:not([data-painted]), [data-raise]:not([data-painted])').forEach((f) => { f.dataset.painted = '1'; paint(f); }); }).observe(document.body, { childList: true, subtree: true });
})();

// Живые уведомления (3.12.1): карточка в углу, звук, счётчики в меню и на колокольчике
(() => {
  if (!document.querySelector('.sz-side') || window.RESET_ADMIN) return; // разбор 25: в админке уведомлений кабинета продавца нет — это отдельный ресурс
  let cur = null; let box = null; let ctx = null;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const beep = window.szBeep = () => {
    try {
      ctx ||= new (window.AudioContext || window.webkitAudioContext)();
      const t = ctx.currentTime;
      // разбор 17: мягкий «стеклянный» звук — две тихие ноты с плавным затуханием (было резкое пищание)
      [[659.25, 0], [987.77, 0.11]].forEach(([f, d]) => {
        const o = ctx.createOscillator(); const g = ctx.createGain(); const lp = ctx.createBiquadFilter();
        o.type = 'sine'; o.frequency.setValueAtTime(f, t + d); lp.type = 'lowpass'; lp.frequency.value = 2400;
        g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.045, t + d + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.55);
        o.connect(lp).connect(g).connect(ctx.destination); o.start(t + d); o.stop(t + d + 0.6);
      });
    } catch {}
  };
  // Компактное уведомление: выезжает над колокольчиком в меню и плавно исчезает. Одновременно одно, остальные — счётчиком «ещё N».
  // разбор 19: ровно по ширине пунктов меню — одинаковые отступы слева и справа
  const place = () => {
    if (!box) return; const l = document.querySelector('.sz-side .sz-link');
    const wide = innerWidth > 860 && document.documentElement.dataset.side !== 'mini' && l;
    if (!wide) { ['left', 'width', 'bottom'].forEach((k) => box.style.removeProperty(k)); return; }
    const r = l.getBoundingClientRect(); box.style.setProperty('left', `${Math.round(r.left)}px`, 'important'); box.style.setProperty('width', `${Math.round(r.width)}px`, 'important');
    // разбор 22: от низа уведомления до линии над колокольчиком — ровно 9 px (≈2,25 мм), как и сверху от пунктов меню
    const ft = document.querySelector('.sz-side .sz-side-foot'); if (ft) box.style.setProperty('bottom', `${Math.round(innerHeight - ft.getBoundingClientRect().top + 9)}px`, 'important');
  };
  addEventListener('resize', place);
  const push = window.szPush = (it, more = 0) => {
    if (!box) { box = document.createElement('div'); box.className = 'sz-pushes'; box.setAttribute('aria-live', 'polite'); document.body.append(box); }
    const prev = box.querySelector('.sz-push:not(.is-out)'); if (prev) more += 1 + (Number(prev.dataset.more) || 0);
    const n = document.createElement('a'); n.className = 'sz-push'; n.href = it.link || '/seller/chats/notifications'; /* разбор 21: клик ведёт к самому заказу/чату/выводу, а не в список */ n.dataset.more = more; n.style.setProperty('--d', '6000ms');
    // разбор 8: коротко — «Сообщение · № 878…», ниже одна строка текста с многоточием; один вид для всех уведомлений
    const LBL = { chat: 'Сообщение', order: 'Новый заказ', review: 'Отзыв', dispute: 'Спор', refund: 'Возврат', credit: 'Деньги', stock: 'Склад', product: 'Товар' }; // разбор 20: деньги/вывод — заголовок из события («Вывод отправлен»)
    const ICO = { chat: '<path d="M4.5 3.5h9a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H8.5l-3 2.5v-2.5h-1a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2z"/><path d="M15.5 8.5h4a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2h-1v2.5l-3-2.5h-5a2 2 0 0 1-2-2v-1"/>', support: '<path d="M4.5 3.5h9a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H8.5l-3 2.5v-2.5h-1a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2z"/><path d="M15.5 8.5h4a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2h-1v2.5l-3-2.5h-5a2 2 0 0 1-2-2v-1"/>', finance: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><rect x="3" y="9" width="18" height="11" rx="2"/><path d="M16 14.5h.01"/>', credit: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><rect x="3" y="9" width="18" height="11" rx="2"/><path d="M16 14.5h.01"/>', refund: '<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M20.5 4v4h-4"/>', stock: '<circle cx="8" cy="15" r="4"/><path d="M10.8 12.2 20 3M17 6l3 3"/>', order: '<circle cx="9" cy="20" r="1.3"/><circle cx="17.5" cy="20" r="1.3"/><path d="M2.5 3.5h2.6l2.3 11.2a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.5-1.1L20.6 8H6.2"/>', review: '<path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>', dispute: '<circle cx="12" cy="3.6" r="1.5"/><path d="M12 5.1V20M8 20h8M5 7l7-1.5L19 7"/><path d="M5 7 2.5 13a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0z"/>' };
    const label = LBL[it.kind] || it.title; const no = it.no ? `№ ${it.no}` : '';
    const line = it.kind === 'chat' || LBL[it.kind] === undefined ? it.text : (it.text || it.title);
    n.dataset.kind = it.kind || '';
    n.innerHTML = `<span class="sz-push-i"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICO[it.kind] || '<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16h.01"/>'}</svg></span><span class="sz-push-m"><span class="sz-push-h"><b>${esc(label)}</b>${no ? `<span class="sz-push-no">· ${esc(no)}</span>` : ''}${more ? `<em>+${more}</em>` : ''}</span>${line ? `<span class="sz-push-t">${esc(line.replace(/\s+/g, ' ').slice(0, 140))}</span>` : ''}</span><button type="button" class="sz-push-x" aria-label="Закрыть">×</button><i class="sz-push-bar"></i>`;
    const ring = () => { const b = document.querySelector('[data-bell]'); if (!b) return; b.classList.remove('is-ring'); void b.offsetWidth; b.classList.add('is-ring'); setTimeout(() => b.classList.remove('is-ring'), 650); };
    const out = () => { if (n.classList.contains('is-out')) return; n.classList.add('is-out'); setTimeout(() => n.remove(), 560); }; // разбор 20: мягко растворяется // сворачивается обратно в колокольчик
    ring();
    n.querySelector('.sz-push-x').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); out(); });
    n.querySelector('.sz-push-bar').addEventListener('animationend', out);
    n.addEventListener('click', () => setTimeout(out, 50));
    box.prepend(n); while (box.children.length > 1) box.lastElementChild.remove();
    place();
  };
  const badge = (sel, v) => {
    const a = document.querySelector(sel); if (!a) return;
    // разбор 30: метка в меню («Заказы», «Чаты») исчезает плавно, а не пропадает рывком
    let s = a.querySelector('.sz-n:not(.is-gone)'); if (!v) { if (s) { s.classList.add('is-fading', 'is-gone'); setTimeout(() => s.remove(), 220); } return; }
    if (!s) { s = document.createElement('span'); s.className = 'sz-n'; a.append(s); } s.textContent = v;
  };
  const dot = (v) => {
    const b = document.querySelector('[data-bell]'); if (!b) return; let d = b.querySelector('[data-bell-dot]');
    if (!v) { d?.remove(); return; } if (!d) { d = document.createElement('span'); d.className = 'sz-dot'; d.dataset.bellDot = ''; b.append(d); } d.textContent = v > 99 ? '99+' : v;
  };
  async function tick() {
    if (document.hidden) return;
    try {
      const r = await fetch(`/seller/api/live${cur ? `?ev=${cur.ev}&msg=${cur.msg}` : ''}`, { credentials: 'same-origin' }).then((x) => x.json());
      if (!r?.ok) return;
      const open = document.querySelector('[data-sl-chat]')?.dataset.slChat;
      const items = cur ? r.items.filter((it) => !(it.kind === 'chat' && it.order === open)) : [];
      cur = { ev: r.ev, msg: r.msg };
      if (items.length) { if (r.push) push(items[items.length - 1], items.length - 1); if (r.sound) beep(); }
      badge('.sz-link[href="/seller/orders"]', r.counts.orders); badge('.sz-link[href="/seller/chats"]', r.counts.chats);
      if (!document.querySelector('[data-pop].is-open [data-bell-list]')) dot(r.counts.events);
    } catch {}
  }
  tick(); setInterval(tick, 12000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
})();
