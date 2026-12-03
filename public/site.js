// Общие мелочи: появление при прокрутке, автоприменение фильтров, вкладки, галерея, закрытие меню каталога.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const items = document.querySelectorAll('.reveal');
  if (!reduce && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('js-reveal');
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -5% 0px' });
    items.forEach((el, i) => { el.style.transitionDelay = `${(i % 6) * 50}ms`; io.observe(el); });
  }

  document.querySelectorAll('[data-autosubmit]').forEach((el) => el.addEventListener('change', () => el.form.submit()));

  document.querySelectorAll('[data-tabs]').forEach((box) => {
    const tabs = [...box.querySelectorAll('[data-tab]')];
    tabs.forEach((t) => t.addEventListener('click', () => {
      tabs.forEach((x) => { const on = x === t; x.classList.toggle('is-on', on); x.setAttribute('aria-selected', on); document.getElementById(`panel-${x.dataset.tab}`).hidden = !on; });
    }));
  });

  const main = document.querySelector('[data-gallery-main]');
  document.querySelectorAll('[data-thumb]').forEach((b) => b.addEventListener('click', () => {
    if (main) main.src = b.dataset.thumb;
    document.querySelectorAll('[data-thumb]').forEach((x) => x.classList.toggle('is-on', x === b));
  }));

  const menu = document.querySelector('.catalog-menu');
  if (menu) document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.removeAttribute('open'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu) menu.removeAttribute('open'); });
})();
document.querySelectorAll('[data-confirm]').forEach((b) => b.addEventListener('click', (e) => { if (!confirm('Точно удалить? Это нельзя отменить.')) e.preventDefault(); }));

// Переключатель темы: светлая ↔ тёмная (по умолчанию — как в системе)
(() => {
  const root = document.documentElement;
  const current = () => root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.addEventListener('click', () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('reset:theme', next); } catch {}
  }));
})();

// Избранное гостя: хранится в браузере (после входа — в аккаунте, см. buyer.js)
(() => {
  if (document.body.dataset.auth) return;
  const KEY = 'reset:fav';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
  const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
  const sync = () => { const f = read(); document.querySelectorAll('[data-fav]').forEach((b) => { const on = f.includes(b.dataset.fav); b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); }); };
  document.addEventListener('reset:cards', sync); // карточки, догруженные в ленту
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fav]'); if (!b) return;
    const f = read(); const i = f.indexOf(b.dataset.fav);
    i >= 0 ? f.splice(i, 1) : f.push(b.dataset.fav); write(f.slice(-60)); sync();
  });
  sync();
})();

// Язык и валюта — один блок (пока только визуально, выбор запоминается)
(() => {
  const box = document.querySelector('[data-region]');
  if (!box) return;
  const flag = box.querySelector('[data-region-flag]'), label = box.querySelector('[data-region-label]');
  const st = { lang: 'ru', cur: 'RUB', sym: '₽' };
  // Пока доступны только RU и рубли (решение 30.11): прежний выбор из браузера не применяем
  const render = () => {
    box.querySelectorAll('[data-lang]').forEach((b) => { const on = b.dataset.lang === st.lang; b.classList.toggle('is-on', on); if (on) flag.innerHTML = b.querySelector('.flag').innerHTML; });
    box.querySelectorAll('[data-cur]').forEach((b) => b.classList.toggle('is-on', b.dataset.cur === st.cur));
    label.textContent = `${st.lang.toUpperCase()} · ${st.sym}`;
    try { localStorage.setItem('reset:region', JSON.stringify(st)); } catch {}
  };
  box.addEventListener('click', (e) => {
    const l = e.target.closest('[data-lang]'), c = e.target.closest('[data-cur]');
    if (l) st.lang = l.dataset.lang;
    if (c) { st.cur = c.dataset.cur; st.sym = c.dataset.sym; }
    if (l || c) render();
  });
  document.addEventListener('click', (e) => { if (!box.contains(e.target)) box.removeAttribute('open'); });
  render();
})();
document.addEventListener('click', (e) => document.querySelectorAll('details.dd[open]').forEach((d) => { if (!d.contains(e.target)) d.removeAttribute('open'); }));

// Вся карточка товара кликабельна (кроме сердечка)
document.addEventListener('click', (e) => {
  const card = e.target.closest('.pcard, .spot');
  if (!card || e.target.closest('.fav, a, button')) return;
  const link = card.querySelector('.pcard-title, .spot-title');
  if (!link) return;
  if (e.ctrlKey || e.metaKey || e.button === 1) window.open(link.href, '_blank'); else location.href = link.href;
});

// Шапка: класс при прокрутке
(() => {
  const h = document.querySelector('.site-header');
  if (!h) return;
  const on = () => h.classList.toggle('is-scrolled', scrollY > 4);
  addEventListener('scroll', on, { passive: true }); on();
})();

// Поиск в шапке: при фокусе — популярные категории, при вводе — подсказки по каталогу
(() => {
  const input = document.querySelector('[data-sugg-input]');
  const box = document.querySelector('[data-sugg]');
  if (!input || !box) return;
  const popular = box.querySelector('[data-sugg-popular]');
  const live = box.querySelector('[data-sugg-live]');
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (n, cur) => { try { return new Intl.NumberFormat('ru-RU', { style: 'currency', currency: cur || 'RUB', maximumFractionDigits: 0 }).format(n); } catch { return `${n} ₽`; } };
  const show = (on) => { box.hidden = !on; input.setAttribute('aria-expanded', String(on)); input.form.classList.toggle('has-sugg', on); };
  let timer = 0; let seq = 0;
  // История поиска на этом устройстве: что искали и как часто; выше — частые и недавние
  const HK = 'reset:search';
  const hist = () => { try { return JSON.parse(localStorage.getItem(HK) || '[]'); } catch { return []; } };
  const saveHist = (list) => { try { localStorage.setItem(HK, JSON.stringify(list.slice(0, 30))); } catch {} };
  const remember = (q) => {
    q = String(q || '').trim().slice(0, 60); if (q.length < 2) return;
    const list = hist(); const i = list.findIndex((x) => x.q.toLowerCase() === q.toLowerCase());
    const item = i >= 0 ? list.splice(i, 1)[0] : { q, n: 0 }; item.n += 1; item.t = Date.now(); item.q = q;
    list.unshift(item); saveHist(list);
  };
  const score = (x) => x.n * 3 + 10 / (1 + (Date.now() - x.t) / 86_400_000);
  const ranked = (prefix = '') => hist().filter((x) => !prefix || x.q.toLowerCase().includes(prefix.toLowerCase())).sort((a, b) => score(b) - score(a)).slice(0, prefix ? 3 : 5);
  const H_ICO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const histRow = (x) => `<div class="sugg-hrow"><a class="sugg-row" href="/search?q=${encodeURIComponent(x.q)}" data-hq="${esc(x.q)}"><span class="sugg-img sugg-ico">${H_ICO}</span><span>${esc(x.q)}</span></a><button type="button" class="sugg-del" data-hdel="${esc(x.q)}" aria-label="Убрать из истории">×</button></div>`;
  const histBox = box.querySelector('[data-sugg-history]');
  const drawHist = () => { if (!histBox) return; const r = ranked(); histBox.innerHTML = r.length ? `<div class="sugg-h">Вы искали</div>${r.map(histRow).join('')}` : ''; };
  input.form.addEventListener('submit', () => remember(input.value));
  box.addEventListener('click', (e) => {
    const del = e.target.closest('[data-hdel]');
    if (del) { e.preventDefault(); saveHist(hist().filter((x) => x.q !== del.dataset.hdel)); drawHist(); render(); input.focus(); return; }
    const a = e.target.closest('a'); if (!a) return;
    remember(a.dataset.hq || (input.value.trim().length >= 2 ? input.value : a.querySelector('span:not(.sugg-img):not(.cat-ico)')?.textContent));
  });
  const render = async () => {
    const q = input.value.trim();
    if (q.length < 2) { drawHist(); popular.hidden = false; live.hidden = true; return; }
    const my = ++seq;
    try {
      const j = await (await fetch(`/api/suggest?q=${encodeURIComponent(q)}`)).json();
      if (my !== seq) return;
      const rows = [
        ...(j.fixed ? [`<a class="sugg-row sugg-fix" href="/search?q=${encodeURIComponent(j.fixed)}"><span class="sugg-img sugg-ico"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span><span>Возможно, вы искали: <b>${esc(j.fixed)}</b></span></a>`] : []),
        ...ranked(q).map(histRow),
        ...j.categories.map((c) => `<a class="sugg-row" href="/c/${esc(c.slug)}"><span class="cat-ico cat-ico-${esc(c.theme || '')}">${esc(c.name.slice(0, 1))}</span><span>${esc(c.name)}${c.parent ? ` <i class="sugg-par">· ${esc(c.parent)}</i>` : ''}</span><small>${c.count ? `${c.count} ${c.count % 10 === 1 && c.count % 100 !== 11 ? 'предложение' : [2, 3, 4].includes(c.count % 10) && ![12, 13, 14].includes(c.count % 100) ? 'предложения' : 'предложений'}` : 'Раздел'}</small></a>`),
        ...j.products.map((p) => `<a class="sugg-row" href="/p/${esc(p.slug)}"><span class="sugg-img">${p.image ? `<img src="${esc(p.image)}" alt="">` : ''}</span><span>${esc(p.title)}</span>${p.price != null ? `<small>${money(p.price, p.currency)}</small>` : ''}</a>`),
      ];
      live.innerHTML = rows.length
        ? `${rows.join('')}${j.categories.length > 1 ? `<a class="sugg-all" href="/search?q=${encodeURIComponent(q)}">Все разделы по запросу «${esc(q)}»</a>` : ''}`
        : `<div class="sugg-none">Ничего не нашлось. Попробуйте другое название — например, GTA или Steam.</div>`;
      popular.hidden = true; live.hidden = false;
    } catch { /* без сети просто не показываем подсказки */ }
  };
  input.addEventListener('focus', () => { show(true); render(); });
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 160); });
  document.addEventListener('pointerdown', (e) => { if (!input.form.contains(e.target)) show(false); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { show(false); input.blur(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...box.querySelectorAll('a')].filter((a) => a.offsetParent);
    if (items.length) { e.preventDefault(); (e.key === 'ArrowDown' ? items[0] : items[items.length - 1]).focus(); }
  });
  box.addEventListener('keydown', (e) => {
    const items = [...box.querySelectorAll('a')].filter((a) => a.offsetParent);
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); (items[i + 1] || input).focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (items[i - 1] || input).focus(); }
    if (e.key === 'Escape') { show(false); input.focus(); }
  });
})();

// 1.7.2.1: чипы-подборки — фильтр без перезагрузки (если на странице все товары раздела), «Ещё» раскрывает остальные
(() => {
  const nav = document.querySelector('[data-picks]');
  if (!nav) return;
  const full = !new URLSearchParams(location.search).get('pick');
  const cards = [...document.querySelectorAll('.pgrid .pcard')];
  const more = nav.querySelector('[data-picks-more]');
  if (more) more.addEventListener('click', () => { const on = nav.classList.toggle('is-open'); more.setAttribute('aria-expanded', String(on)); });
  if (!full) return;
  nav.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-pick]');
    if (!a || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const q = a.dataset.pick.toLowerCase();
    nav.querySelectorAll('a[data-pick]').forEach((x) => x.classList.toggle('is-on', x === a));
    cards.forEach((c) => { c.hidden = Boolean(q) && !c.textContent.toLowerCase().includes(q); });
    const u = new URL(location.href); if (q) u.searchParams.set('pick', a.dataset.pick); else u.searchParams.delete('pick');
    history.replaceState(null, '', u);
  });
})();

// Главная: «Чаще покупают» догружается при прокрутке (как лента на крупных площадках)
(() => {
  const more = document.querySelector('[data-feed]');
  if (!more || !('IntersectionObserver' in window)) return;
  const grid = more.previousElementSibling;
  let busy = false;
  const io = new IntersectionObserver(async (en) => {
    if (!en.some((e) => e.isIntersecting) || busy) return;
    busy = true;
    try {
      const r = await fetch(`/api/feed?cat=${encodeURIComponent(more.dataset.feed)}&offset=${more.dataset.offset}`).then((x) => x.json());
      grid.insertAdjacentHTML('beforeend', r.html);
      grid.querySelectorAll('.reveal').forEach((c) => c.classList.add('in'));
      if (r.next == null) { io.disconnect(); more.remove(); } else more.dataset.offset = r.next;
      document.dispatchEvent(new CustomEvent('reset:cards'));
    } catch { io.disconnect(); more.remove(); } finally { busy = false; }
  }, { rootMargin: '600px 0px' });
  io.observe(more);
})();

// Разбор 19: сердце «В избранное» — короткая анимация: при добавлении сердце мягко «прыгает», при снятии слегка сжимается (разбор 20: без колец и искр)
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-fav]'); if (!b) return;
  requestAnimationFrame(() => {
    const on = b.classList.contains('is-on');
    b.classList.remove('fav-anim-on', 'fav-anim-off'); void b.offsetWidth;
    b.classList.add(on ? 'fav-anim-on' : 'fav-anim-off');
    setTimeout(() => b.classList.remove('fav-anim-on', 'fav-anim-off'), 650);
  });
});

// Разбор 20: «маячок» — кнопка мягко пульсирует, пока на неё не наведут или не нажмут
// (после оплаты: «Детали заказа» в чате; «Чат с продавцом» в заказе, если есть непрочитанное)
(() => {
  const url = new URL(location.href);
  if (url.searchParams.get('new') === '1') {
    document.querySelectorAll('.conv-order').forEach((el) => { el.dataset.beacon = '1'; });
    const oid = (location.pathname.match(/\/account\/messages\/([\w-]+)/) || [])[1];
    if (oid) try { localStorage.setItem(`reset:chatBeacon:${oid}`, '1'); } catch { /* приватный режим */ }
    url.searchParams.delete('new'); history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }
  // в заказе «Чат с продавцом» мигает после оплаты, пока на него не наведут
  document.querySelectorAll('.od-chat').forEach((el) => {
    const k = `reset:chatBeacon:${el.getAttribute('href').split('/').pop()}`;
    try { if (localStorage.getItem(k)) { el.dataset.beacon = '1'; el.dataset.beaconKey = k; } } catch { /* нет хранилища */ }
  });
  document.querySelectorAll('[data-beacon="1"]').forEach((el) => {
    el.classList.add('beacon');
    const off = () => { el.classList.remove('beacon'); el.dataset.beacon = ''; try { if (el.dataset.beaconKey) localStorage.removeItem(el.dataset.beaconKey); } catch { /* нет хранилища */ } };
    ['mouseenter', 'focus', 'click', 'touchstart'].forEach((ev) => el.addEventListener(ev, off, { once: true, passive: true }));
  });
})();

// Разбор 20: каталог — два вида (A и C) и кнопка «Вид» для сравнения; выбор помнит браузер
(() => {
  const pop = document.querySelector('[data-cv]'); if (!pop) return;
  const set = (v) => {
    pop.dataset.view = v;
    pop.querySelectorAll('[data-cv-set]').forEach((b) => b.classList.toggle('is-on', b.dataset.cvSet === v));
  };
  let v = 'a'; try { v = localStorage.getItem('reset:catView') || 'a'; } catch { /* нет хранилища */ }
  set(v === 'c' ? 'c' : 'a');
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cv-set]'); if (!b) return;
    e.preventDefault(); set(b.dataset.cvSet);
    try { localStorage.setItem('reset:catView', b.dataset.cvSet); } catch { /* нет хранилища */ }
  });
  const tab = (root, i) => {
    root.querySelectorAll('[data-cv-tab]').forEach((t) => t.classList.toggle('is-on', t.dataset.cvTab === i));
    root.querySelectorAll('[data-cv-pane]').forEach((p) => { p.hidden = p.dataset.cvPane !== i; });
  };
  const A = pop.querySelector('.cva'); const C = pop.querySelector('.cvc');
  // A: раздел открывается наведением (клик ведёт в раздел); на тач-экране первый тап только открывает
  A.querySelectorAll('[data-cv-tab]').forEach((t) => {
    t.addEventListener('mouseenter', () => tab(A, t.dataset.cvTab));
    t.addEventListener('click', (e) => { if (!t.classList.contains('is-on')) { e.preventDefault(); tab(A, t.dataset.cvTab); } });
  });
  // C: разделы кнопками и поиск по всем играм и сервисам каталога
  const q = C.querySelector('[data-cv-q]'); const res = C.querySelector('[data-cv-res]'); const chips = C.querySelector('.cvc-chips');
  let cur = '0';
  C.querySelectorAll('.cvc-chip').forEach((t) => t.addEventListener('click', () => { cur = t.dataset.cvTab; q.value = ''; search(); tab(C, cur); }));
  const search = () => {
    const s = q.value.trim().toLowerCase();
    if (!s) { res.hidden = true; chips.hidden = false; tab(C, cur); return; }
    chips.hidden = true; C.querySelectorAll('.cvc-pane').forEach((p) => { p.hidden = true; });
    const seen = new Set();
    const hits = [...C.querySelectorAll('[data-cv-name]')].filter((a) => a.dataset.cvName.includes(s) && !seen.has(a.getAttribute('href')) && seen.add(a.getAttribute('href'))).slice(0, 18);
    res.replaceChildren(...hits.map((a) => a.cloneNode(true)));
    const all = document.createElement('a'); all.className = 'cv-all'; all.href = `/search?q=${encodeURIComponent(q.value.trim())}`; all.textContent = `Искать «${q.value.trim()}» по всем товарам →`;
    if (!hits.length) { const p = document.createElement('p'); p.className = 'cv-none'; p.textContent = 'В каталоге такого нет.'; res.append(p); }
    res.classList.toggle('cvc-list', hits.length > 0); res.append(all); res.hidden = false;
  };
  q.addEventListener('input', search);
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const f = res.querySelector('a'); if (f) location.href = f.href; } });
})();
