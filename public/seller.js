// Кабинет продавца: переходы без перезагрузки, меню, окна, массовые действия, редактор товара, графики, чат.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  // Смена темы без плавных переходов: иначе иконки меню на долю секунды «мигают» старым цветом.
  // плавная смена темы, как на сайте: все цвета меняются одновременно за 0,35 с
  // разбор 10: тема переключается как на витрине — мгновенно, анимируется только сам переключатель (без перекраски всех элементов)
  // Смена темы как на сайте: все цвета плавно переходят за 0,2 с (на сайте body: transition .2s), потом переходы снимаются
  const TKEY = () => window.RESET_THEME_KEY || 'reset:theme'; // разбор 23: своя тема у кабинета и у админки
  let themeT; const noFlash = () => { root.classList.add('sz-theme-fade'); clearTimeout(themeT); themeT = setTimeout(() => root.classList.remove('sz-theme-fade'), 320); };
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rub = (n) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Math.round(n * 100) / 100)} ₽`;
  let leaveHooks = []; let timers = [];

  // ---------- Тосты, окна, подтверждения ----------
  // Всплывашка справа снизу: полоска времени, пауза при наведении, крестик
  function toast(text, ok = true, ms = 3500) {
    const t = $('[data-toast]'); if (!t) return;
    t.innerHTML = `<span class="sz-toast-t">${esc(text)}</span><button type="button" class="sz-toast-x" aria-label="Закрыть"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><i class="sz-toast-bar"></i>`;
    t.className = `sz-toast ${ok ? '' : 'is-warn'}`; t.style.setProperty('--d', `${ms}ms`); t.hidden = false;
    const out = () => { t.classList.add('is-out'); setTimeout(() => { if (t.classList.contains('is-out')) t.hidden = true; }, 260); };
    t.querySelector('.sz-toast-x').onclick = out;
    t.onanimationend = (e) => { if (e.target.classList.contains('sz-toast-bar')) out(); };
  }
  const modal = $('[data-modal]'); const mbody = $('[data-modal-body]');
  let onClose = null;
  function openModal(content, { wide = false, close = null } = {}) {
    mbody.innerHTML = ''; if (typeof content === 'string') mbody.innerHTML = content; else mbody.append(content);
    modal.querySelector('.sz-modal-card').classList.toggle('is-wide', wide);
    modal.hidden = false; document.body.classList.add('sz-noscroll'); onClose = close;
    setTimeout(() => { const f = mbody.querySelector('input:not([type=hidden]):not([readonly]), select, textarea, button'); if (f) f.focus(); }, 30);
  }
  function closeModal() { if (modal.hidden) return; modal.hidden = true; document.body.classList.remove('sz-noscroll'); const c = onClose; onClose = null; if (c) c(); }
  function confirmBox(text) {
    return new Promise((resolve) => {
      let done = false;
      openModal(`<div class="sz-confirm"><p>${esc(text)}</p><div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-c="0">Отмена</button><button type="button" class="sz-btn sz-btn-ink" data-c="1">Подтвердить</button></div></div>`,
        { close: () => { if (!done) resolve(false); } });
      $$('[data-c]', mbody).forEach((b) => b.addEventListener('click', () => { done = true; resolve(b.dataset.c === '1'); closeModal(); }));
    });
  }
  // разбор 19: закрываем по клику на фон, только если и нажали на фоне (выделение текста, отпущенное снаружи, не закрывает)
  let downOnBg = false; modal.addEventListener('pointerdown', (e) => { downOnBg = e.target === modal; });
  modal.addEventListener('click', (e) => { if ((e.target === modal && downOnBg) || e.target.closest('[data-modal-close]')) closeModal(); downOnBg = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closePops(); } });

  // Окно «Когда отправить» (автосообщения)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-when]'); if (!btn) return;
    const form = btn.closest('form'); const tpl = $('[data-when-tpl]'); if (!tpl) return;
    openModal(tpl.content.cloneNode(true));
    const f = $('[data-when-form]', mbody); const el = (n) => form.elements[n];
    const pick = (n, v) => { const r = f.querySelector(`[name=${n}][value="${v}"]`) || f.querySelector(`[name=${n}]`); r.checked = true; };
    const mode0 = el('delay_mode').value === 'sec' ? 'min' : el('delay_mode').value;
    pick('w_trigger', el('trigger').value); pick('w_mode', mode0); pick('w_rule', el('time_rule').value);
    f.w_value.value = Number(el('delay_value').value) || '';
    const sync = () => { f.w_value.hidden = f.querySelector('[name=w_mode]:checked').value === 'now'; };
    f.addEventListener('change', sync); sync();
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const mode = f.querySelector('[name=w_mode]:checked').value; const n = Math.floor(Number(f.w_value.value));
      if (mode !== 'now' && !(n > 0)) { const er = $('[data-when-err]', f); er.textContent = 'Укажите задержку целым числом больше нуля.'; er.hidden = false; return; }
      el('trigger').value = f.querySelector('[name=w_trigger]:checked').value; el('delay_mode').value = mode; el('delay_value').value = mode === 'now' ? 0 : n;
      el('time_rule').value = f.querySelector('[name=w_rule]:checked').value;
      const tl = f.querySelector('[name=w_trigger]:checked').nextElementSibling.textContent;
      const d = mode === 'now' ? 'сразу' : `через ${n} ${mode === 'min' ? 'мин' : 'ч'}`;
      const r = { night: ', только ночью', offhours: ', в нерабочее время' }[el('time_rule').value] || '';
      $('[data-when-text]', form).textContent = `${tl} → ${d}${r}`;
      closeModal();
    });
  });
  // 7.12.9: разметка автосообщения — обернуть выделение; списки — по строкам; предпросмотр с сервера
  const FMT_WRAP = { b: ['**', '**'], i: ['*', '*'], u: ['__', '__'], s: ['~~', '~~'], mono: ['`', '`'], copy: ['{{', '}}'], spoiler: ['||', '||'] };
  function applyFmt(ta, kind) {
    const a = ta.selectionStart, b = ta.selectionEnd, v = ta.value, sel = v.slice(a, b);
    let rep, from, to;
    if (FMT_WRAP[kind]) { const [l, r] = FMT_WRAP[kind]; const txt = sel || 'текст'; rep = l + txt + r; from = a + l.length; to = from + txt.length; }
    else if (kind === 'link') { const txt = sel || 'текст ссылки'; rep = `[${txt}](https://)`; from = a + txt.length + 3; to = from + 8; }
    else { const lines = (sel || 'пункт').split('\n'); rep = lines.map((l, i) => (kind === 'ol' ? `${i + 1}. ` : '- ') + l.replace(/^\s*([-•]|\d+[.)])\s+/, '')).join('\n'); if (a > 0 && v[a - 1] !== '\n') rep = `\n${rep}`; from = a; to = a + rep.length; }
    ta.setRangeText(rep, a, b, 'end'); ta.focus(); ta.setSelectionRange(from, to);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
  let fmtT = 0;
  function fmtPreview(ta) {
    clearTimeout(fmtT);
    fmtT = setTimeout(async () => { const out = ta.closest('form')?.querySelector('[data-fmt-preview]'); if (!out) return; const r = await api('/seller/api/fmt-preview', { text: ta.value }).catch(() => null); if (r) out.innerHTML = `<span class="fm">${r.html}</span>`; }, 250);
  }
  document.addEventListener('input', (e) => { if (e.target.matches?.('[data-fmt-area]')) fmtPreview(e.target); });
  async function api(url, body, method = 'POST') {
    const r = await fetch(url, { method, headers: { Accept: 'application/json', ...(body && !(body instanceof URLSearchParams) ? { 'Content-Type': 'application/json' } : {}) }, body: body ? (body instanceof URLSearchParams ? body : JSON.stringify(body)) : undefined, credentials: 'same-origin' });
    return r.json();
  }

  // ---------- Переходы без перезагрузки ----------
  const inZone = (u) => u.origin === location.origin && u.pathname.startsWith(document.querySelector('[data-sl]')?.dataset.zone || '/seller');
  // разбор 21: «вкладки подсвечиваются, но не нажимаются» — переход ждал зависший запрос (автосохранение, заранее скачанный чат, долгий ответ сервера).
  // Теперь у каждого шага есть предел ожидания, а при долгом ответе страница просто открывается обычным переходом.
  const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
  async function leave() { for (const h of leaveHooks) { try { await within(Promise.resolve().then(h), 1500); } catch {} } }
  let loadSeq = 0; let curCtl = null;
  // разбор 15: чат открывается сразу — страницу диалога качаем заранее, при наведении, и держим 15 секунд
  const pres = new Map();
  const prefetch = (u) => { const k = new URL(u, location.href).href; const c = pres.get(k); if (c && Date.now() - c.t < 15000) return; const p = fetch(k, { credentials: 'same-origin', headers: { 'X-Prefetch': '1' } }).then(async (x) => ({ url: x.url, text: await x.text(), pre: true })); p.catch(() => pres.delete(k)); pres.set(k, { p, t: Date.now() }); };
  const takePre = (u) => { const k = new URL(u, location.href).href; const c = pres.get(k); pres.delete(k); return c && Date.now() - c.t < 15000 ? c.p.catch(() => null) : null; };
  document.addEventListener('pointerover', (e) => { const a = e.target.closest?.('a.sc-dlg[href]'); if (a && !a.classList.contains('is-on')) prefetch(a.href); });
  async function load(url, { push = true, method = 'GET', body = null } = {}) {
    const my = ++loadSeq;
    await leave();
    root.classList.add('sz-loading');
    curCtl?.abort(); const ctl = new AbortController(); curCtl = ctl; const slow = setTimeout(() => ctl.abort(), 12000); // новый клик отменяет прошлую загрузку — серверу меньше работы
    try {
      const pre = method === 'GET' && !body ? takePre(url) : null;
      const r = (pre && await within(pre, 3000)) || await fetch(url, { method, body, signal: ctl.signal, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {} }).then(async (x) => ({ url: x.url, text: await x.text() }));
      if (my !== loadSeq) return; // пока грузилось, нажали другую вкладку — показываем её, а не эту
      const text = r.text;
      // открыли заранее загруженный чат — теперь отмечаем его прочитанным на сервере (в фоне)
      if (r.pre) fetch(url, { credentials: 'same-origin' }).catch(() => {});
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const next = doc.querySelector('[data-sl]');
      const finalUrl = new URL(r.url);
      if (!next || !inZone(finalUrl)) { location.href = r.url; return; }
      const samePath = finalUrl.pathname === location.pathname;
      const y = window.scrollY;
      swap(next);
      document.title = next.dataset.title || doc.title;
      if (push) history.pushState({}, '', finalUrl.pathname + finalUrl.search);
      else if (method !== 'GET') history.replaceState({}, '', finalUrl.pathname + finalUrl.search);
      window.scrollTo(0, samePath ? y : 0);
    } catch { if (my === loadSeq) { if (method === 'GET') location.href = url; else toast('Сервер не ответил. Проверьте и повторите', false); } } finally { clearTimeout(slow); if (my === loadSeq) { root.classList.remove('sz-loading'); document.querySelectorAll('.sz-link.is-going').forEach((x) => x.classList.remove('is-going')); } }
  }
  function swap(next) {
    timers.forEach(clearInterval); timers = []; leaveHooks = [];
    closeModal(); document.body.classList.remove('side-open');
    // смена диалога: список чатов остаётся на той же прокрутке, меняются только переписка и детали
    const keep = [...document.querySelectorAll('.sc-list, .sc-list *')].filter((el) => el.scrollTop > 0).map((el) => [el.className, el.scrollTop]);
    // разбор 30: метка в меню («Заказы», «Чаты»), которой на новой странице уже нет, не пропадает рывком — тает за 0,2 с
    const oldN = {}; $$('.sz-side .sz-link[href] > .sz-n').forEach((x) => { oldN[x.parentElement.getAttribute('href')] = x.textContent; });
    $('[data-sl]').replaceWith(next);
    Object.entries(oldN).forEach(([h, v]) => { const l = next.querySelector(`.sz-side .sz-link[href="${h}"]`); if (!l || l.querySelector('.sz-n')) return; const g = document.createElement('span'); g.className = 'sz-n is-fading'; g.textContent = v; l.append(g); void g.offsetWidth; g.classList.add('is-gone'); setTimeout(() => g.remove(), 240); });
    keep.forEach(([c, t]) => { const el = [...document.querySelectorAll('.sc-list, .sc-list *')].find((x) => x.className === c); if (el) el.scrollTop = t; });
    init();
  }
  window.addEventListener('popstate', () => load(location.href, { push: false }));

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a || a.target || a.hasAttribute('download') || a.closest('[data-no-spa]') || a.hasAttribute('data-no-spa')) return;
    const u = new URL(a.href, location.href);
    if (!inZone(u) || (u.hash && u.pathname === location.pathname && u.search === location.search)) return;
    e.preventDefault();
    document.querySelectorAll('.sz-link.is-going').forEach((x) => x.classList.remove('is-going')); if (a.matches('.sz-link')) a.classList.add('is-going');
    root.classList.add('sz-loading');
    if (a.matches('.sc-dlg')) {
      document.querySelectorAll('.sc-dlg.is-on').forEach((x) => x.classList.remove('is-on')); a.classList.add('is-on');
      // сразу показываем, к кому переключились; переписка и детали догружаются с колечком
      const sc = document.querySelector('.sc'); const head = sc?.querySelector('.sc-head-t');
      if (head) { head.querySelector('b').textContent = a.querySelector('.sc-dlg-top b')?.textContent || ''; const sub = head.querySelector('span'); if (sub) sub.textContent = ''; }
      const ava = sc?.querySelector('.sc-head > .sc-ava, .sc-head > .thumb, .sc-head > img'); const src = a.querySelector('.sc-ava'); if (ava && src) ava.replaceWith(src.cloneNode(true));
      sc?.classList.add('sc-switching');
    }
    load(u.href);
  });
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (form.hasAttribute('data-no-spa') || form.hasAttribute('data-chat-form') || form.hasAttribute('data-param-form')) return;
    const action = new URL(form.getAttribute('action') || location.href, location.href);
    if (!inZone(action)) return;
    e.preventDefault();
    // Автосообщение (разбор 7): вместо прыжка наверх — понятная ошибка у кнопки «Создать», что не заполнено
    if (form.hasAttribute('data-am-form')) {
      const miss = [];
      const nm = form.querySelector('[name="name"]'); const bd = form.querySelector('[name="body"]');
      if (nm && !nm.value.trim()) miss.push(['название', nm]);
      if (form.querySelector('[name="trigger"]') && !form.querySelector('[name="trigger"]:checked')) miss.push(['когда отправить', form.querySelector('[name="trigger"]')]);
      if (bd && !bd.value.trim()) miss.push(['текст сообщения', bd]);
      $$('.is-miss', form).forEach((x) => x.classList.remove('is-miss'));
      let err = $('[data-am-err]', form);
      if (miss.length) {
        miss.forEach(([, el]) => (el.closest('.am-step, label, .am-opts') || el).classList.add('is-miss'));
        if (!err) { err = document.createElement('p'); err.className = 'am-err'; err.setAttribute('data-am-err', ''); err.setAttribute('role', 'alert'); (e.submitter || form.querySelector('[type=submit]'))?.closest('div')?.before(err); }
        err.textContent = `Заполните: ${miss.map(([t]) => t).join(', ')}.`;
        return;
      }
      err?.remove();
    }
    const sub = e.submitter;
    const conf = sub?.dataset.confirm || form.dataset.confirm;
    if (conf && !(await confirmBox(conf))) return;
    const data = new URLSearchParams(new FormData(form, sub && sub.name ? sub : undefined));
    if (form.hasAttribute('data-bulk')) return bulkSubmit(form, data);
    if ((form.getAttribute('method') || 'get').toLowerCase() === 'get') {
      const clean = new URLSearchParams([...data].filter(([, v]) => v !== ''));
      action.search = clean.toString(); return load(action.href);
    }
    if (form.hasAttribute('data-editor')) editorBeforeSubmit(form, data);
    load(action.href, { method: 'POST', body: data, push: true });
  });

  // ---------- Меню слева, всплывающие окна шапки ----------
  const closePops = (except) => $$('[data-pop].is-open').forEach((p) => { if (p !== except) { p.classList.remove('is-open'); $('[data-pop-btn]', p)?.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-side-toggle]')) { const mini = root.dataset.side !== 'mini'; if (mini) root.dataset.side = 'mini'; else delete root.dataset.side; store.set(window.RESET_SIDE_KEY || 'reset:side', mini ? 'mini' : 'full'); return; }
    if (t.closest('[data-side-open]')) { document.body.classList.add('side-open'); return; }
    if (t.closest('[data-side-close]')) { document.body.classList.remove('side-open'); return; }
    const pb = t.closest('[data-pop-btn]');
    if (pb) {
      const pop = pb.closest('[data-pop]'); const open = !pop.classList.contains('is-open');
      closePops(pop); pop.classList.toggle('is-open', open); pb.setAttribute('aria-expanded', String(open));
      if (open && pb.hasAttribute('data-bell')) {
        const r = await api('/seller/api/events', null, 'GET').catch(() => null);
        if (r?.ok) { $('[data-bell-items]').innerHTML = r.html; $('[data-bell-dot]')?.remove(); }
      }
      return;
    }
    if (!t.closest('[data-pop]')) closePops();
    if (!t.closest('details[data-menu], details.sz-dd')) $$('details[data-menu][open], details.sz-dd[open]').forEach((d) => d.removeAttribute('open'));
    if (t.closest('[data-sz-theme]')) { const cur = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); const n = cur === 'dark' ? 'light' : 'dark'; const apply = () => { root.dataset.theme = n; store.set(TKEY(), n); syncSegs(); }; if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply); else { noFlash(); apply(); } return; } // разбор 20/23: в админке и в кабинете тема меняется одним мягким наплывом всей страницы (View Transition), без перекраски по элементам
    const ts = t.closest('[data-theme-set]');
    if (ts) { const v = ts.dataset.themeSet; noFlash(); if (v === 'system') { delete root.dataset.theme; try { localStorage.removeItem(TKEY()); } catch {} } else { root.dataset.theme = v; store.set(TKEY(), v); } syncSegs(); return; }
    const ss = t.closest('[data-side-set]');
    if (ss) { if (ss.dataset.sideSet === 'mini') root.dataset.side = 'mini'; else delete root.dataset.side; store.set(window.RESET_SIDE_KEY || 'reset:side', ss.dataset.sideSet); syncSegs(); return; }
    const spl = t.closest('.fm-spoiler'); // 7.12.9.8: скрытый текст открывается нажатием
    if (spl) { spl.classList.toggle('is-open'); return; }
    const cp = t.closest('[data-copy]');
    if (cp) { e.preventDefault(); const v = cp.dataset.copy; const fb = () => { const t = document.createElement('textarea'); t.value = v; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); if (ok) copied(cp); else toast('Не удалось скопировать', false); }; if (navigator.clipboard) navigator.clipboard.writeText(v).then(() => copied(cp), fb); else fb(); return; }
    const rm = t.closest('[data-rev-more]');
    if (rm) { const w = rm.closest('[data-rev-clamp]'); w.classList.remove('is-long'); rm.hidden = true; return; }
    const mo = t.closest('[data-modal-open]');
    if (mo) { const tpl = $(`[data-modal-tpl="${mo.dataset.modalOpen}"]`); if (tpl) { openModal(tpl.content.cloneNode(true)); $$('[data-modal-body] [data-count]').forEach(counter); $$('[data-modal-body] [data-rev-clamp]').forEach((w) => { const p = w.querySelector('p'); const lh = parseFloat(getComputedStyle(p).lineHeight) || 20; if (p.scrollHeight > lh * 2 + 4) { w.classList.add('is-long'); w.querySelector('[data-rev-more]').hidden = false; } }); } return; }
    const kd = t.closest('[data-key-del]');
    if (kd) { const r = await api(kd.dataset.keyDel).catch(() => null); if (r?.ok) { kd.closest('[data-key-row]').remove(); toast('Строка удалена'); } return; }
    const tg = t.closest('[data-tag-toggle]');
    if (tg) { const r = await api(tg.dataset.api).catch(() => null); if (r?.ok) { tg.classList.toggle('is-on', r.on); tg.setAttribute('aria-pressed', String(r.on)); } return; }
    const ap = t.closest('button[data-api], a[data-api]'); // разбор 22: раньше срабатывал на любой клик внутри чата (у окна чата тоже есть data-api) и показывал «Не получилось»
    if (ap) { if (ap.dataset.confirm && !(await confirmBox(ap.dataset.confirm))) return; const r = await api(ap.dataset.api).catch(() => null); if (r?.ok) load(location.href, { push: false }); else toast('Не получилось', false); return; }
    const fb = t.closest('[data-fmt]'); // 7.12.9: форматирование выделенного текста автосообщения
    if (fb) { const ta = fb.closest('form')?.querySelector('[data-fmt-area]'); if (ta) { applyFmt(ta, fb.dataset.fmt); fmtPreview(ta); } return; }
    const ins = t.closest('[data-insert]');
    if (ins) { const ta = ins.closest('form')?.querySelector('textarea'); if (ta) insertAt(ta, ins.dataset.insert); return; }
    const row = t.closest('.sz-click[data-href]');
    if (row && !t.closest('a, button, input, label, summary')) { load(row.dataset.href); return; }
    if (t.closest('[data-chart-expand]')) { const c = t.closest('[data-chart]'); if (c.classList.contains('is-expanded')) { c.classList.add('is-closing'); setTimeout(() => { c.classList.remove('is-expanded', 'is-closing'); c.previousElementSibling?.classList.contains('ch-ghost') && c.previousElementSibling.remove(); document.body.classList.remove('sz-noscroll'); }, 140); } else { const g = c.cloneNode(true); g.classList.add('ch-ghost'); g.removeAttribute('data-chart'); g.setAttribute('aria-hidden', 'true'); g.inert = true; c.before(g); c.classList.add('is-expanded'); document.body.classList.add('sz-noscroll'); } return; }
    const dm = t.closest('[data-dash-mode] [data-mode]');
    if (dm) { store.set('reset:dash', dm.dataset.mode); syncDash(); return; }
    const lc = t.closest('[data-loc]');
    if (lc) { const [g, l] = lc.dataset.loc.split(':'); const f = lc.closest('form, section'); $$(`[data-loc^="${g}:"]`, f).forEach((b) => b.classList.toggle('is-on', b === lc)); $$(`[data-loc-pane^="${g}:"]`, f).forEach((p) => { p.hidden = p.dataset.locPane !== `${g}:${l}`; }); return; }
    if (t.closest('[data-bulk-clear]')) { $$('[data-pick], [data-pick-all]').forEach((c) => { c.checked = false; }); syncBulk(); }
  });
  document.addEventListener('toggle', (e) => { const d = e.target; if (d.matches?.('details[data-keep]')) store.set(`reset:acc:${d.dataset.keep}`, d.open ? '1' : '0'); }, true);
  document.addEventListener('toggle', (e) => { if (e.target.matches?.('details[data-menu]') && e.target.open) { const r = e.target.getBoundingClientRect(); const pop = e.target.querySelector('.sz-menu-pop'); e.target.classList.toggle('is-up', innerHeight - r.bottom < (pop?.offsetHeight || 300) + 16 && r.top > innerHeight - r.bottom); } }, true);
  document.addEventListener('toggle', (e) => { if (e.target.matches?.('details[data-menu], details.sz-dd') && e.target.open) $$('details[data-menu][open], details.sz-dd[open]').forEach((d) => { if (d !== e.target) d.removeAttribute('open'); }); }, true);
  // Подтверждение для обычных кнопок-ссылок и форм без перехвата
  function insertAt(ta, text) { const s = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, s) + text + ta.value.slice(ta.selectionEnd ?? s); ta.focus(); ta.selectionStart = ta.selectionEnd = s + text.length; ta.dispatchEvent(new Event('input', { bubbles: true })); }
  function syncSegs() {
    const th = root.dataset.theme || 'system';
    $$('[data-theme-set]').forEach((b) => b.classList.toggle('is-on', b.dataset.themeSet === th));
    const sd = root.dataset.side === 'mini' ? 'mini' : 'full';
    $$('[data-side-set]').forEach((b) => b.classList.toggle('is-on', b.dataset.sideSet === sd));
  }

  // ---------- Фильтры: автоприменение и поиск с задержкой ----------
  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-notify]')) { const f = e.target.form; if (e.target.matches('[data-notify-all]')) f.classList.toggle('is-off', !e.target.checked); fetch(f.action, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(new FormData(f)) }).then((r) => { toast(r.ok ? 'Настройки уведомлений сохранены' : 'Не получилось сохранить', r.ok); /* разбор 25: включил — сразу видно и слышно, что работает */ const el = e.target; if (r.ok && el.checked && el.name === 'n_push') window.szPush?.({ kind: 'order', title: 'Новый заказ', text: 'Так будут выглядеть уведомления', link: '/seller/orders' }); if (r.ok && el.checked && el.name === 'n_sound') { try { window.szBeep?.(); } catch {} } }).catch(() => toast('Нет связи с сервером', false)); return; }
    if (e.target.matches('[data-autosubmit]')) e.target.form?.requestSubmit();
    if (e.target.matches('[data-pick], [data-pick-all]')) {
      if (e.target.matches('[data-pick-all]')) $$('[data-pick]').forEach((c) => { c.checked = e.target.checked; });
      syncBulk();
    }
  });
  let deb;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('[data-debounce]')) { clearTimeout(deb); deb = setTimeout(() => t.form?.requestSubmit(), 500); }
    if (t.matches('[data-dd-search]')) { const q = t.value.trim().toLowerCase(); $$('[data-dd-item]', t.closest('.sz-dd')).forEach((i) => { i.hidden = q && !i.dataset.ddItem.includes(q); }); }
    if (t.matches('[data-dlg-search]')) { const q = t.value.trim().toLowerCase(); $$('[data-dlg-text]').forEach((d) => { d.hidden = q && !d.dataset.dlgText.includes(q); }); }
    if (t.matches('[data-count]')) counter(t);
  });
  function counter(t) {
    let c = t.parentElement.querySelector('.sz-count');
    if (!c) { c = document.createElement('small'); c.className = 'sz-count'; t.insertAdjacentElement('afterend', c); }
    const max = Number(t.dataset.count); const n = t.value.length;
    c.textContent = `${n}/${max}`; c.classList.toggle('is-over', n > max);
    if (t.hasAttribute('data-soft')) c.title = n > max ? 'Длинные названия обрезаются в каталоге. Рекомендуем до 55 символов.' : '';
  }

  // ---------- Массовые действия (5.10) ----------
  function syncBulk() {
    const bar = $('[data-bulk]'); if (!bar) return;
    const n = $$('[data-pick]:checked').length;
    bar.hidden = !n; $('[data-bulk-n]', bar).textContent = `Выбрано: ${n}`;
    $$('[data-pick]').forEach((c) => c.closest('[data-row]')?.classList.toggle('is-sel', c.checked));
  }
  async function bulkSubmit(form, data) {
    const r = await api(form.getAttribute('action'), data).catch(() => null);
    if (!r) return toast('Не получилось выполнить действие', false);
    const list = (title, items) => (items.length ? `<div class="sz-res-h">${title}: ${items.length}</div><ul class="sz-res">${items.map((x) => `<li><b>${esc(x.title)}</b> — ${esc(x.reason)}</li>`).join('')}</ul>` : '');
    openModal(`<h2 class="sz-h2">Результат операции</h2><p class="sz-res-ok">Успешно: <b>${r.ok}</b></p>${list('Пропущено', r.skip)}${list('Ошибки', r.err)}<div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ink" data-modal-close>Готово</button></div>`,
      { close: () => load(location.href, { push: false }) });
  }

  // ---------- Дашборд: режим, подсказки графиков, длинные числа ----------
  function syncDash() {
    const mode = 'compact';
    $$('[data-dash-mode] [data-mode]').forEach((b) => b.classList.toggle('is-on', b.dataset.mode === mode));
    $('[data-charts]')?.classList.toggle('is-full', mode === 'full');
  }
  function fit() { $$('[data-fit]').forEach((el) => { el.style.fontSize = ''; let s = parseFloat(getComputedStyle(el).fontSize); while (el.scrollWidth > el.clientWidth && s > 14) { s -= 1; el.style.fontSize = `${s}px`; } }); }
  // Подписи осей не растягиваются вместе с графиком
  function fixAxes(svg) {
    const vb = svg.viewBox.baseVal; const r = svg.getBoundingClientRect(); if (!vb?.width || !r.width) return;
    const sx = r.width / vb.width; const sy = r.height / vb.height;
    svg.querySelectorAll('.ch-ax').forEach((t) => { const x = +t.getAttribute('x'); const y = +t.getAttribute('y'); t.setAttribute('transform', `translate(${x} ${y}) scale(${1 / sx} ${1 / sy}) translate(${-x} ${-y})`); });
  }
  const axRO = 'ResizeObserver' in window ? new ResizeObserver((es) => es.forEach((e) => fixAxes(e.target))) : null;
  function charts() {
    const tipEl = $('[data-ch-tip]'); if (!tipEl) return;
    const place = (e) => {
      tipEl.hidden = false; tipEl.style.left = '0px'; tipEl.style.top = '0px';
      const w = tipEl.offsetWidth; const h = tipEl.offsetHeight;
      let x = e.clientX + 14; if (x + w > innerWidth - 8) x = e.clientX - w - 14;
      let y = e.clientY + 14; if (y + h > innerHeight - 8) y = e.clientY - h - 14;
      tipEl.style.left = `${Math.max(8, x)}px`; tipEl.style.top = `${Math.max(8, y)}px`;
    };
    $$('svg.ch').forEach((svg) => {
      fixAxes(svg); axRO?.observe(svg);
      const cur = svg.querySelector('.ch-cursor');
      svg.addEventListener('pointermove', (e) => {
        const hit = e.target.closest('.ch-hit'); if (!hit) return;
        cur.classList.add('is-on'); cur.setAttribute('x1', hit.dataset.x); cur.setAttribute('x2', hit.dataset.x);
        tipEl.innerHTML = `<b>${esc(hit.dataset.label)}</b>${hit.dataset.vals.split('|').map((v) => { const [c, t] = v.includes('~') ? v.split('~') : ['', v]; return `<span>${c ? `<i class="ch-b-${esc(c)}"></i>` : ''}${esc(t)}</span>`; }).join('')}`;
        place(e);
      });
      svg.addEventListener('pointerleave', () => { tipEl.hidden = true; cur.classList.remove('is-on'); });
    });
    $$('.ch-pie svg').forEach((svg) => {
      svg.addEventListener('pointermove', (e) => {
        const arc = e.target.closest('[data-arc]'); if (!arc) { tipEl.hidden = true; return; }
        tipEl.innerHTML = `<b>${esc(arc.dataset.pct)}</b><span>${esc(arc.dataset.arc)}</span>`; place(e);
      });
      svg.addEventListener('pointerleave', () => { tipEl.hidden = true; });
    });
  }


  // ---------- Автосообщения: шаги по порядку и черновик, который не теряется при переключении ----------
  function amInit() {
    const form = $('[data-am-form]');
    const ls = { get: (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
    const NEW = 'reset:am:new';
    // Черновик нового автосообщения виден в списке, даже если ушли смотреть другое
    const list = $('[data-am-list]') || $('.am-list .sz-list');
    const nd = ls.get(NEW);
    if (list && nd && !$('.am-li-new', list) && !(form && form.dataset.amKey === 'new')) {
      list.insertAdjacentHTML('beforeend', `<a class="sz-li am-li-new" href="/seller/settings?tab=automsgs&new=1"><span class="sz-grow am-li-main"><b>${esc(nd.name || 'Новое автосообщение')}</b><small>Черновик · ещё не сохранено</small></span></a>`);
    }
    if (!form) return;
    const key = `reset:am:${form.dataset.amKey}`;
    const read = () => { const d = {}; new FormData(form).forEach((v, k) => { (d[k] ||= []).push(String(v)); }); return d; };
    const apply = (d) => {
      [...form.elements].forEach((el) => {
        if (!el.name || !(el.name in d) && el.type !== 'checkbox') return;
        const vals = d[el.name] || [];
        if (el.type === 'radio' || el.type === 'checkbox') el.checked = vals.includes(el.value);
        else if (vals.length) el.value = vals[0];
      });
    };
    const steps = $$('[data-am-step]', form);
    const lock = () => {
      const named = form.elements.name.value.trim().length > 0;
      steps.forEach((st) => { const n = Number(st.dataset.amStep); const off = n >= 2 && !named; /* название вписано — открыты все шаги (решение Arthur 01.12) */ st.classList.toggle('is-locked', off); st.inert = off; });
      const nn = $('[data-am-new-name]'); if (nn) nn.textContent = form.elements.name.value.trim() || 'Новое автосообщение';
    };
    const start = JSON.stringify(read());
    const saved = ls.get(key);
    if (saved && JSON.stringify(saved) !== start) { apply(saved); const r = $('[data-am-restored]', form); if (r) r.hidden = false; form.dispatchEvent(new Event('input', { bubbles: true })); }
    let t = 0;
    const keep = () => { clearTimeout(t); t = setTimeout(() => { const d = read(); if (JSON.stringify(d) === start) ls.del(key); else ls.set(key, d); }, 250); };
    form.addEventListener('input', () => { lock(); keep(); });
    form.addEventListener('change', () => { lock(); keep(); });
    form.addEventListener('submit', () => { clearTimeout(t); ls.del(key); });
    $('[data-am-cancel]', form)?.addEventListener('click', () => { clearTimeout(t); ls.del(key); });
    $('[data-am-discard]', form)?.addEventListener('click', () => { clearTimeout(t); ls.del(key); location.reload(); });
    lock();
    requestAnimationFrame(() => form.classList.add('is-in'));
  }

  // ---------- Редактор товара (5.11–5.16) ----------
  const CONTACT = /(\+?\d[\d\s()-]{8,}\d)|([\w.+-]+@[\w-]+\.[\w.]+)|(t\.me\/|telegram\.me\/|wa\.me\/)/i;
  const TYPES = { select: 'Выпадающий список', radio: 'Радиокнопки', checkbox: 'Чекбоксы', input: 'Текстовое поле', textarea: 'Многострочное поле', number: 'Число', qty: 'Калькулятор: плачу ↔ получу' };
  const isChoice = (t) => ['select', 'radio', 'checkbox'].includes(t);
  const pid = () => Math.random().toString(36).slice(2, 10);
  let ed = null;
  function editorBeforeSubmit(form, data) { if (ed) { data.set('params_json', JSON.stringify(ed.params)); ed.dirty = false; } }
  function initEditor() {
    const form = $('[data-editor]'); if (!form) { ed = null; return; }
    let fee = Number(form.dataset.fee) || 0;
    // Комиссия зависит от категории (3% товары, 10% услуги — настраивается в админке)
    const catSel = form.elements.category_id;
    catSel?.addEventListener('change', () => {
      const f = catSel.selectedOptions[0]?.dataset.fee; if (f === undefined) { const fb = $('[data-fee-box]', form); if (fb) fb.hidden = true; return; }
      fee = Number(f); form.dataset.fee = f;
      $$('[data-fee-pct]', form).forEach((x) => { x.textContent = f; });
      const fb = $('[data-fee-box]', form); if (fb) fb.hidden = !catSel.value;
      form.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // Категория (02.12): кнопка → окно «разделы слева, игры и сервисы справа» + поиск → все типы товара кнопками → комиссия типа
    const c2 = $('[data-cat2]', form);
    if (c2 && catSel) {
      const tree = JSON.parse(c2.dataset.catTree || '[]');
      const btn = $('[data-cat2-open]', c2); const lbl = $('[data-cat2-label]', c2); const pop = $('[data-cat2-pop]', c2);
      const q = $('[data-cat2-q]', c2); const secsEl = $('[data-cat2-secs]', c2); const list = $('[data-cat2-list]', c2);
      const wrap = $('[data-cat2-types-wrap]', form); const pills = $('[data-cat2-types]', form);
      const secs = [...new Set(tree.map((g) => g.s || 'Другое'))];
      let game = tree.find((g) => g.t.some(([id]) => id === catSel.value)) || null;
      let sec = game ? (game.s || 'Другое') : secs[0];
      const norm = (x) => String(x).toLowerCase().replace(/ё/g, 'е');
      const gBtn = (g, i, withSec) => `<button type="button" data-cat2-g="${i}" class="${game === g ? 'is-on' : ''}"><span>${esc(g.n)}</span>${withSec ? `<small>${esc(g.s)}</small>` : ''}</button>`;
      let shown = [];
      const render = () => {
        const term = norm(q.value.trim());
        secsEl.hidden = !!term;
        secsEl.innerHTML = secs.map((s) => `<button type="button" data-cat2-sec="${esc(s)}" class="${s === sec ? 'is-on' : ''}">${esc(s)}<small>${tree.filter((g) => (g.s || 'Другое') === s).length}</small></button>`).join('');
        if (term) {
          const starts = []; const has = [];
          tree.forEach((g) => { const n = norm(g.n); if (n.startsWith(term)) starts.push(g); else if (n.includes(term)) has.push(g); });
          shown = starts.concat(has);
          list.innerHTML = shown.map((g, i) => gBtn(g, i, true)).join('') || '<p class="sz-cat-empty">Ничего не нашли. Напишите в поддержку, добавим</p>';
        } else {
          shown = tree.filter((g) => (g.s || 'Другое') === sec);
          list.innerHTML = shown.map((g, i) => gBtn(g, i, false)).join('');
        }
        list.scrollTop = 0;
      };
      const open = (on) => {
        pop.hidden = !on; c2.classList.toggle('is-open', on); btn.setAttribute('aria-expanded', String(on));
        if (on) { q.value = ''; sec = game ? (game.s || 'Другое') : sec; render(); $('.is-on', list)?.scrollIntoView({ block: 'nearest' }); }
      };
      const setCat = (id) => {
        catSel.value = id; catSel.dispatchEvent(new Event('change', { bubbles: true }));
        $$('[data-cat2-id]', pills).forEach((b) => { const on = b.dataset.cat2Id === id; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
      };
      const choose = (g) => {
        game = g; lbl.textContent = `${g.s ? `${g.s} › ` : ''}${g.n}`; lbl.classList.remove('is-ph'); open(false); btn.focus();
        pills.innerHTML = g.t.map(([id, n]) => `<button type="button" class="sz-cat2-pill" data-cat2-id="${id}" aria-pressed="false">${esc(n)}</button>`).join('');
        wrap.hidden = false;
        if (g.t.length === 1) setCat(g.t[0][0]); else setCat('');
      };
      btn.addEventListener('click', () => open(pop.hidden));
      q.addEventListener('input', render);
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (q.value.trim() && shown[0]) choose(shown[0]); } });
      secsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-cat2-sec]'); if (b) { sec = b.dataset.cat2Sec; render(); } });
      list.addEventListener('click', (e) => { const b = e.target.closest('[data-cat2-g]'); if (b) choose(shown[Number(b.dataset.cat2G)]); });
      pills.addEventListener('click', (e) => { const b = e.target.closest('[data-cat2-id]'); if (b) setCat(b.dataset.cat2Id); });
      document.addEventListener('click', (e) => { if (!pop.hidden && !e.composedPath().includes(c2)) open(false); });
      c2.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { open(false); btn.focus(); } });
    }
    // Цена: комиссия RESET + комиссия платёжной системы, которую продавец делит с покупателем (ползунок = доля продавца, 0–100%)
    const pay = $('[data-pay]', form); const range = $('[data-pay-range]', form); const inS = $('[data-pay-s]', form); const inB = $('[data-pay-b]', form);
    const psp = Number(pay?.dataset.psp) || 0;
    const pctTxt = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
    const setTx = (sel, v) => { const el = $(sel, form); if (el) el.textContent = v; };
    function paySync(bp) {
      if (!pay) { setTx('[data-pv-buyer]', rub(bp)); setTx('[data-pv-net]', rub(bp * (1 - fee / 100))); return; }
      const sh = (Number(range.value) || 0) / 100;
      range.style.setProperty('--p', `${sh * 100}%`);
      if (document.activeElement !== inS) inS.value = pctTxt(psp * sh);
      if (document.activeElement !== inB) inB.value = pctTxt(psp * (1 - sh));
      const f = bp * fee / 100; const ps = bp * psp / 100 * sh; const pb = bp * psp / 100 * (1 - sh);
      setTx('[data-pv-buyer]', rub(bp)); const neg = (n) => (n > 0.004 ? `−${rub(n)}` : rub(0));
      setTx('[data-pv-fee]', neg(f)); setTx('[data-pv-psp]', neg(ps));
      setTx('[data-pv-net]', rub(bp - f - ps)); setTx('[data-pv-pay]', rub(bp + pb));
    }
    const fromSmall = (el, seller) => el?.addEventListener('input', () => {
      const v = Math.max(0, Math.min(psp, Number(String(el.value).replace(',', '.')) || 0));
      range.value = String(psp ? Math.round((seller ? v : psp - v) / psp * 10000) / 100 : 0);
    });
    fromSmall(inS, true); fromSmall(inB, false);
    [inS, inB].forEach((el) => el?.addEventListener('blur', () => form.dispatchEvent(new Event('input', { bubbles: true }))));
    const hidden = $('[data-params-json]', form);
    ed = { form, params: JSON.parse(hidden.value || '[]'), dirty: false, status: form.dataset.status };
    const val = (n) => form.elements[n]?.value ?? '';
    const type = () => form.querySelector('[name=delivery_type]:checked')?.value || 'auto';
    const delta = (base, v) => (v.sign === '-' ? -1 : 1) * (v.mode === 'pct' ? base * (Number(v.value) || 0) / 100 : Number(v.value) || 0);
    const calc = () => ed.params.find((p) => p.type === 'qty');
    const buyerPrice = () => { const c = calc(); const b = c ? Math.round(c.min * c.rate * 100) / 100 : Number(String(val('price')).replace(',', '.')) || 0; let s = b; ed.params.forEach((p) => { if (isChoice(p.type)) p.variants.filter((v) => v.default).forEach((v) => { s += delta(b, v); }); }); return Math.round(s * 100) / 100; };
    // Шаги
    const steps = $$('[data-step]', form); const btns = $$('[data-step-btn]', form); let cur = 0; let max = Number($('[data-max]', form)?.dataset.max) || 0;
    // Галочка у шага — только когда шаг правда заполнен
    let stepOk = [false, false, false];
    const paint = () => btns.forEach((b, k) => { b.classList.toggle('is-on', k === cur); b.classList.toggle('is-done', stepOk[k]); b.classList.toggle('is-line', stepOk[k]); });
    let edReady = false; const seen = new Set([0]); // шаг «Выдача» отмечаем готовым только после того, как продавец его открыл
    const go = (i) => { cur = Math.max(0, Math.min(steps.length - 1, i)); seen.add(cur); if (edReady) sync(); steps.forEach((s, k) => { s.hidden = k !== cur; }); paint(); $('[data-step-prev]', form).hidden = cur === 0; $('[data-step-next]', form).hidden = cur === steps.length - 1; };
    btns.forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.stepBtn))));
    $('[data-step-prev]', form).addEventListener('click', () => go(cur - 1));
    $('[data-step-next]', form).addEventListener('click', () => go(cur + 1));
    go(0);
    // Живые поля
    const sync = () => {
      const title = val('title').trim();
      const pvt = $('[data-pv-title]', form); if (pvt) pvt.textContent = title || 'Название товара';
      const bp = buyerPrice();
      $('[data-pv-price]', form).textContent = rub(bp); paySync(bp);
      const desc = val('description');
      const contacts = $$('[data-contacts]', form).some((t) => CONTACT.test(t.value));
      $$('[data-contacts-warn]', form).forEach((w) => { w.hidden = !CONTACT.test(w.previousElementSibling?.querySelector('textarea')?.value || ''); });
      const c = calc(); const pin = form.elements.price;
      // есть калькулятор (плачу ↔ получу) — цену задаёт он: показываем это вместо поля, чтобы не казалось, что поле сломано
      const pIn = $('[data-price-in]', form); const pCalc = $('[data-price-calc]', form);
      if (c) { pin.value = String(Math.round(c.min * c.rate * 100) / 100); if (pIn) pIn.hidden = true; if (pCalc) { pCalc.hidden = false; pCalc.querySelector('b').textContent = `${String(c.rate).replace('.', ',')} ₽ за 1 ${c.unit || 'ед.'}`; } }
      else { if (pIn) pIn.hidden = false; if (pCalc) pCalc.hidden = true; }
      const low = $('[data-low-stock]', form); if (low) low.hidden = !(type() === 'auto' || form.querySelector('[name=stock_mode]:checked')?.value === 'limited');
      const need = { title: title.length >= 3, category: Boolean(val('category_id')), description: Boolean(desc.trim()) && !contacts, price: (Number(String(val('price')).replace(',', '.')) || 0) >= 10 && bp >= 10 };
      Object.entries(need).forEach(([k, ok]) => $(`[data-need-item="${k}"]`, form)?.classList.toggle('is-ok', ok));
      const pub = $('[data-publish]', form); const all = Object.values(need).every(Boolean);
      pub.disabled = !all; pub.title = all ? '' : 'Заполните обязательные поля';
      const t = type();
      $$('[data-only]', form).forEach((el) => { el.hidden = !el.dataset.only.split(' ').includes(t); });
      const ins = $('[data-ins]', form); if (ins) ins.placeholder = ins.dataset[t === 'auto' ? 'defaultAuto' : 'defaultManual'];
      const kc = $('[data-keys-count]', form); const ki = $('[data-keys-input]', form);
      const kn = ki ? ki.value.split('\n').filter((l) => l.trim()).length : 0;
      if (kc) kc.textContent = kn ? `Строк к загрузке: ${kn}` : '';
      const lim = form.querySelector('[name=stock_mode]:checked')?.value === 'limited';
      if (form.elements.stock_limit) form.elements.stock_limit.hidden = !lim;
      stepOk = [need.title && need.category && need.description, need.price,
        Boolean(form.dataset.id || seen.has(2)) && (t === 'auto' ? (Number(form.dataset.stockFree) || 0) + kn > 0 : (t !== 'link' || /^https:\/\/\S{4,}/i.test(val('link_url'))) && (!lim || (Number(val('stock_limit')) || 0) > 0))];
      paint();
    };
    edReady = true;
    const kf = $('[data-keys-file]', form);
    if (kf) kf.addEventListener('change', async () => {
      const file = kf.files[0]; kf.value = ''; if (!file) return;
      if (file.size > 2_000_000) { toast('Файл больше 2 МБ — разделите его', false); return; }
      const text = await file.text(); const csv = /\.csv$/i.test(file.name);
      let lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (csv) lines = lines.map((l) => l.split(/[;,\t]/)[0].replace(/^"|"$/g, '').trim()).filter(Boolean);
      if (lines.length && /^(key|keys|code|ключ|ключи|код|login)$/i.test(lines[0])) lines.shift();
      const ki = $('[data-keys-input]', form);
      ki.value = [ki.value.trim(), ...lines].filter(Boolean).join('\n');
      ki.dispatchEvent(new Event('input', { bubbles: true }));
      toast(`Добавлено строк из файла: ${lines.length}`, true);
    });
    form.addEventListener('input', () => { ed.dirty = true; sync(); schedule(); });
    form.addEventListener('change', () => { ed.dirty = true; sync(); schedule(); });
    $$('[data-count]', form).forEach(counter);
    // Обложка: кадрирование квадратом, как аватарка в Telegram (двигать мышью или пальцем, масштаб ползунком или колёсиком), потом 720×720
    const imgIn = $('[data-img-input]', form); const imgDel = $('[data-img-del]', form);
    const setCover = (url) => {
      const box = $('[data-img]', form); box.querySelector('img, svg, small')?.remove();
      if (url) { box.insertAdjacentHTML('afterbegin', `<img src="${url}" alt="">`); $('[data-pv-img]', form).innerHTML = `<img src="${url}" alt="">`; }
      else { box.insertAdjacentHTML('afterbegin', '<small>Загрузить</small>'); $('[data-pv-img]', form).innerHTML = ''; }
      if (imgDel) imgDel.hidden = !url; ed.dirty = true; schedule();
    };
    imgDel?.addEventListener('click', () => { $('[data-img-data]', form).value = 'clear'; setCover(''); });
    const cropOpen = (img) => {
      const dlg = document.createElement('dialog'); dlg.className = 'sz-crop';
      dlg.innerHTML = `<div class="sz-crop-h">Обложка<button type="button" class="sz-ibtn" data-c-x aria-label="Закрыть">×</button></div>
        <div class="sz-crop-stage" data-c-stage></div>
        <label class="sz-crop-zoom"><span aria-hidden="true">−</span><input type="range" min="1" max="4" step="0.01" value="1" data-c-z aria-label="Масштаб"><span aria-hidden="true">+</span></label>
        <div class="sz-crop-f"><button type="button" class="sz-btn sz-btn-ghost" data-c-x>Отмена</button><button type="button" class="sz-btn sz-btn-ink" data-c-ok>Готово</button></div>`;
      document.body.append(dlg); dlg.showModal();
      const stage = $('[data-c-stage]', dlg); const S = stage.clientWidth; stage.append(img);
      const base = Math.max(S / img.width, S / img.height); let z = 1; let x = 0; let y = 0;
      const clamp = () => { const k = base * z; x = Math.min(0, Math.max(S - img.width * k, x)); y = Math.min(0, Math.max(S - img.height * k, y)); };
      const draw = () => { clamp(); img.style.transform = `translate(${x}px, ${y}px) scale(${base * z})`; };
      x = (S - img.width * base) / 2; y = (S - img.height * base) / 2; draw();
      const zoomTo = (nz, cx = S / 2, cy = S / 2) => { nz = Math.min(4, Math.max(1, nz)); const r = nz / z; x = cx - (cx - x) * r; y = cy - (cy - y) * r; z = nz; $('[data-c-z]', dlg).value = z; draw(); };
      $('[data-c-z]', dlg).addEventListener('input', (e) => zoomTo(Number(e.target.value)));
      stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoomTo(z * (e.deltaY < 0 ? 1.08 : 0.93), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
      let drag = null;
      stage.addEventListener('pointerdown', (e) => { drag = { px: e.clientX, py: e.clientY, x, y }; stage.setPointerCapture(e.pointerId); });
      stage.addEventListener('pointermove', (e) => { if (!drag) return; x = drag.x + e.clientX - drag.px; y = drag.y + e.clientY - drag.py; draw(); });
      stage.addEventListener('pointerup', () => { drag = null; });
      const close = () => { dlg.close(); dlg.remove(); };
      dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
      $$('[data-c-x]', dlg).forEach((b) => b.addEventListener('click', close));
      $('[data-c-ok]', dlg).addEventListener('click', () => {
        const k = base * z; const c = document.createElement('canvas'); c.width = 720; c.height = 720;
        c.getContext('2d').drawImage(img, -x / k, -y / k, S / k, S / k, 0, 0, 720, 720);
        let url = c.toDataURL('image/webp', 0.85); if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.85);
        $('[data-img-data]', form).value = url; setCover(url); close();
      });
    };
    imgIn?.addEventListener('change', () => {
      const f = imgIn.files[0]; imgIn.value = ''; if (!f) return;
      const img = new Image(); img.alt = ''; img.draggable = false;
      img.onload = () => cropOpen(img);
      img.onerror = () => toast('Не получилось открыть картинку: нужен JPG, PNG или WebP', false);
      img.src = URL.createObjectURL(f);
    });
    // Параметры
    const listEl = $('[data-params-list]', form);
    const summary = (p) => (p.type === 'qty' ? `${p.rate} ₽ за 1 ${esc(p.unit)} · от ${p.min} до ${p.max}` : isChoice(p.type) ? p.variants.map((v) => `${esc(v.name)}${v.default ? '*' : ''}${Number(v.value) ? ` (${v.sign}${v.value}${v.mode === 'pct' ? '%' : ' ₽'})` : ''}`).join(', ') : esc(p.placeholder || 'Покупатель вводит текст'));
    const render = () => {
      hidden.value = JSON.stringify(ed.params);
      listEl.innerHTML = ed.params.length ? ed.params.map((p, i) => `<div class="sz-param" draggable="true" data-i="${i}">
          <span class="sz-grip" aria-hidden="true">⋮⋮</span>
          <button type="button" class="sz-param-main" data-p-edit="${i}"><b>${esc(p.name)}${p.required ? ' <i>обязательный</i>' : ''}${p.split ? ' <i>раздельное содержимое</i>' : ''}</b><small>${TYPES[p.type]} · ${summary(p)}</small></button>
          <button type="button" class="sz-ibtn" data-p-del="${i}" aria-label="Удалить параметр">✕</button></div>`).join('')
        : '<p class="sz-muted">Параметров нет. Добавьте, если у товара есть варианты (издание, срок, регион) или нужно спросить данные у покупателя.</p>';
      sync();
    };
    listEl.addEventListener('click', async (e) => {
      const d = e.target.closest('[data-p-del]');
      if (d) { if (await confirmBox(`Удалить параметр «${ed.params[d.dataset.pDel].name}»?`)) { ed.params.splice(Number(d.dataset.pDel), 1); ed.dirty = true; render(); schedule(); } return; }
      const ed2 = e.target.closest('[data-p-edit]'); if (ed2) paramModal(Number(ed2.dataset.pEdit));
    });
    let drag = null;
    listEl.addEventListener('dragstart', (e) => { drag = e.target.closest('[data-i]'); drag?.classList.add('is-drag'); });
    listEl.addEventListener('dragover', (e) => { e.preventDefault(); const over = e.target.closest('[data-i]'); if (drag && over && over !== drag) { const r = over.getBoundingClientRect(); over[e.clientY > r.top + r.height / 2 ? 'after' : 'before'](drag); } });
    listEl.addEventListener('dragend', () => { if (!drag) return; drag.classList.remove('is-drag'); const order = $$('[data-i]', listEl).map((x) => ed.params[Number(x.dataset.i)]); ed.params = order; drag = null; ed.dirty = true; render(); schedule(); });
    $('[data-param-add]', form).addEventListener('click', () => paramModal(-1));
    function paramModal(i) {
      const p = i >= 0 ? JSON.parse(JSON.stringify(ed.params[i])) : { id: pid(), type: 'radio', name: '', required: true, hide_price: false, split: false, placeholder: '', variants: [{ id: pid(), name: '', default: true, sign: '+', mode: 'sum', value: 0 }] };
      const frag = $('[data-param-tpl]').content.cloneNode(true);
      openModal(frag, { wide: true });
      const f = $('[data-param-form]', mbody);
      if (i >= 0) $('[data-pf-title]', f).textContent = 'Изменение параметра';
      f.type.value = p.type; f.elements.name.value = p.name;
      f.q_unit.value = p.unit || ''; f.q_rate.value = p.rate || ''; f.q_min.value = p.min || ''; f.q_max.value = p.max || ''; f.q_step.value = p.step || ''; f.q_presets.value = (p.presets || []).join(', '); f.required.checked = p.required; f.hide_price.checked = p.hide_price; f.split.checked = p.split; f.placeholder.value = p.placeholder || '';
      const vars = $('[data-pf-vars]', f);
      const vrow = (v) => `<div class="sz-pf-var" data-v="${v.id}">
          <input name="v_name" value="${esc(v.name)}" maxlength="80" placeholder="Название варианта" aria-label="Название варианта">
          <label class="sz-chk" title="По умолчанию"><input type="${f.type.value === 'checkbox' ? 'checkbox' : 'radio'}" name="v_def" ${v.default ? 'checked' : ''}><span>По умолч.</span></label>
          <select name="v_sign" aria-label="Знак"><option value="+" ${v.sign !== '-' ? 'selected' : ''}>+</option><option value="-" ${v.sign === '-' ? 'selected' : ''}>−</option></select>
          <input name="v_value" value="${Number(v.value) || ''}" inputmode="decimal" placeholder="0" aria-label="Надбавка">
          <select name="v_mode" aria-label="Сумма или процент"><option value="sum" ${v.mode !== 'pct' ? 'selected' : ''}>₽</option><option value="pct" ${v.mode === 'pct' ? 'selected' : ''}>%</option></select>
          <button type="button" class="sz-ibtn" data-v-del aria-label="Удалить вариант">✕</button>
          <textarea name="v_ins" rows="2" maxlength="5000" placeholder="Инструкция для этого варианта (ручная выдача)" data-v-ins>${esc(v.instruction || '')}</textarea></div>`;
      const readVars = () => $$('[data-v]', vars).map((r) => ({ id: r.dataset.v, name: r.querySelector('[name=v_name]').value.trim(), default: r.querySelector('[name=v_def]').checked, sign: r.querySelector('[name=v_sign]').value, mode: r.querySelector('[name=v_mode]').value, value: Math.abs(Number(String(r.querySelector('[name=v_value]').value).replace(',', '.')) || 0), instruction: r.querySelector('[name=v_ins]').value.trim() || null }));
      const draw = (list) => { vars.innerHTML = list.map(vrow).join(''); toggle(); };
      const toggle = () => {
        const t = f.type.value; const ch = isChoice(t);
        $$('[data-pf-choice]', f).forEach((x) => { x.hidden = !ch; }); $('[data-pf-text]', f).hidden = ch || t === 'qty'; $('[data-pf-qty]', f).hidden = t !== 'qty'; f.required.closest('label').hidden = t === 'qty';
        $('[data-pf-split]', f).hidden = !(t === 'radio' || t === 'select'); if (!(t === 'radio' || t === 'select')) f.split.checked = false;
        $$('[data-v-ins]', f).forEach((x) => { x.hidden = !(f.split.checked && type() === 'manual'); });
        drawPv();
      };
      const pv = $('[data-pf-pv]', f);
      const drawPv = () => {
        const t = f.type.value; const nm = esc(f.elements.name.value.trim() || 'Название параметра'); const req = f.required.checked ? '<i>*</i>' : '';
        const vs = readVars().filter((v) => v.name);
        const pr = (v) => (f.hide_price.checked || !v.value ? '' : ` <small>${v.sign === '-' ? '−' : '+'}${v.value}${v.mode === 'pct' ? '%' : ' ₽'}</small>`);
        let body = '';
        if (t === 'radio') body = `<div class="pv-chips">${vs.map((v) => `<span class="${v.default ? 'is-on' : ''}">${esc(v.name)}${pr(v)}</span>`).join('') || '<em>Добавьте варианты</em>'}</div>`;
        else if (t === 'checkbox') body = `<div class="pv-checks">${vs.map((v) => `<span class="${v.default ? 'is-on' : ''}"><b></b>${esc(v.name)}${pr(v)}</span>`).join('') || '<em>Добавьте варианты</em>'}</div>`;
        else if (t === 'select') { const d = vs.find((v) => v.default) || vs[0]; body = `<div class="pv-select">${d ? `${esc(d.name)}${pr(d)}` : 'Добавьте варианты'}<span>▾</span></div>`; }
        else if (t === 'qty') {
          const n = (x) => Number(String(x).replace(',', '.')) || 0; const rate = n(f.q_rate.value); const mn = n(f.q_min.value) || 1; const unit = esc(f.q_unit.value.trim() || 'шт.');
          const pre = f.q_presets.value.split(',').map(n).filter((x) => x > 0).slice(0, 6);
          body = `<div class="pv-calc"><span><small>Заплачу, ₽</small>${rate ? Math.round(mn * rate * 100) / 100 : '—'}</span><i>⇄</i><span><small>Получу, ${unit}</small>${mn}</span></div>${pre.length ? `<div class="pv-chips">${pre.map((x) => `<span>${x} ₽</span>`).join('')}</div>` : ''}`;
        }
        else body = `<div class="pv-input ${t === 'textarea' ? 'is-area' : ''}">${esc(f.placeholder.value.trim() || (t === 'number' ? '0' : 'Ответ покупателя'))}</div>`;
        pv.innerHTML = `<b class="pv-name">${nm}:${req}</b>${body}`;
      };
      f.addEventListener('input', drawPv); f.addEventListener('change', drawPv);
      draw(p.variants.length ? p.variants : [{ id: pid(), name: '', default: true, sign: '+', mode: 'sum', value: 0 }]);
      f.type.addEventListener('change', () => draw(readVars()));
      f.split.addEventListener('change', toggle);
      $('[data-pf-var-add]', f).addEventListener('click', () => { vars.insertAdjacentHTML('beforeend', vrow({ id: pid(), name: '', default: false, sign: '+', mode: 'sum', value: 0 })); toggle(); vars.lastElementChild.querySelector('input').focus(); });
      vars.addEventListener('click', (e) => { const d = e.target.closest('[data-v-del]'); if (d && $$('[data-v]', vars).length > 1) d.closest('[data-v]').remove(); });
      vars.addEventListener('change', (e) => { if (e.target.name === 'v_def' && e.target.type === 'radio') $$('[name=v_def]', vars).forEach((x) => { if (x !== e.target) x.checked = false; }); });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const err = $('[data-pf-err]', f); const t = f.type.value;
        const qn = (x) => Number(String(x).replace(',', '.')) || 0;
        const out = { id: p.id, type: t, name: f.elements.name.value.trim(), required: t === 'qty' || f.required.checked, hide_price: f.hide_price.checked, split: f.split.checked, placeholder: isChoice(t) ? null : f.placeholder.value.trim() || null, variants: isChoice(t) ? readVars().filter((v) => v.name) : [] };
        if (t === 'qty') Object.assign(out, { unit: f.q_unit.value.trim() || 'шт.', rate: qn(f.q_rate.value), step: qn(f.q_step.value) || 1, min: qn(f.q_min.value) || qn(f.q_step.value) || 1, max: qn(f.q_max.value), presets: f.q_presets.value.split(',').map(qn).filter((x) => x > 0).slice(0, 6) });
        if (t === 'qty' && !(out.max >= out.min)) out.max = out.min * 1000;
        const bad = !out.name ? 'Укажите название параметра.' : t === 'qty' && !(out.rate > 0) ? 'Укажите цену за 1 единицу.' : t === 'qty' && ed.params.some((x, k) => x.type === 'qty' && k !== i) ? 'Калькулятор может быть только один.' : isChoice(t) && !out.variants.length ? 'Добавьте хотя бы один вариант.'
          : isChoice(t) && t !== 'checkbox' && out.variants.filter((v) => v.default).length !== 1 ? 'Отметьте ровно один вариант «По умолчанию».'
          : out.split && type() === 'manual' && out.variants.some((v) => !v.instruction) ? 'Для раздельного содержимого заполните инструкцию у каждого варианта.'
          : out.split && ed.params.some((x, k) => x.split && k !== i) ? 'Раздельное содержимое может быть только у одного параметра.' : '';
        if (bad) { err.textContent = bad; err.hidden = false; return; }
        if (i >= 0) ed.params[i] = out; else ed.params.push(out);
        ed.dirty = true; render(); schedule(); closeModal();
      });
    }
    render();
    // Автосохранение черновика: 10 с без действий и при уходе со страницы
    let to;
    const canAuto = () => ed && ed.status !== 'active' && ed.dirty;
    const payload = () => { const d = new URLSearchParams(new FormData(form)); d.set('params_json', JSON.stringify(ed.params)); d.set('action', 'autosave'); d.delete('keys'); return d; };
    async function autosave() {
      if (!canAuto()) return;
      ed.dirty = false;
      const r = await api(form.getAttribute('action'), payload()).catch(() => null);
      if (!r?.ok) { ed.dirty = true; return; }
      if (!form.dataset.id) { form.dataset.id = r.id; form.setAttribute('action', r.url); history.replaceState({}, '', r.url); }
      $('[data-img-data]', form).value = '';
      const s = $('[data-saved]', form); if (s) s.textContent = `Черновик сохранён в ${new Date(r.savedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
    }
    function schedule() { clearTimeout(to); if (ed.status !== 'active') to = setTimeout(autosave, 10000); }
    leaveHooks.push(() => { clearTimeout(to); return autosave(); });
    const beacon = () => { if (canAuto()) navigator.sendBeacon?.(form.getAttribute('action'), new Blob([payload().toString()], { type: 'application/x-www-form-urlencoded' })); };
    window.onpagehide = beacon;
    // Предпросмотр (5.15)
    $('[data-preview]', form)?.addEventListener('click', () => {
      const img = $('[data-pv-img] img', form)?.src;
      const opts = ed.params.map((p) => (isChoice(p.type)
        ? `<div class="sz-pv-opt"><b>${esc(p.name)}${p.required ? ' *' : ''}</b><div>${p.variants.map((v) => `<span class="${v.default ? 'is-on' : ''}">${esc(v.name)}${Number(v.value) && !p.hide_price ? ` (${v.sign}${v.value}${v.mode === 'pct' ? '%' : ' ₽'})` : ''}</span>`).join('')}</div></div>`
        : `<div class="sz-pv-opt"><b>${esc(p.name)}${p.required ? ' *' : ''}</b><input disabled placeholder="${esc(p.placeholder || '')}"></div>`)).join('');
      openModal(`<h2 class="sz-h2">Предпросмотр</h2><div class="sz-pv">
          <div class="sz-pv-media">${img ? `<img src="${img}" alt="">` : ''}</div>
          <div><h3>${esc(val('title') || 'Название товара')}</h3><div class="sz-pv-price">${rub(buyerPrice())}</div>${opts}
            <button type="button" class="sz-btn sz-btn-main sz-wide" data-pv-buy>Купить</button><p class="sz-muted" data-pv-note hidden>Это предпросмотр. Оплата недоступна.</p>
            <div class="sz-pv-desc">${esc(val('description')).replace(/\n/g, '<br>') || '<span class="sz-muted">Описание пока пустое</span>'}</div></div></div>
        <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ink" data-modal-close>Закрыть</button></div>`, { wide: true });
      $('[data-pv-buy]', mbody).addEventListener('click', () => { $('[data-pv-note]', mbody).hidden = false; });
    });
  }

  // ---------- Чат (блок 7) ----------
  function initChat() {
    const conv = $('[data-sl-chat]');
    const sc = $('[data-sc]');
    if (sc) { sc.classList.toggle('side-off', store.get('reset:sc-side') === 'off'); $$('[data-sc-side]').forEach((btn) => btn.addEventListener('click', () => { if (innerWidth <= 1100) { sc.classList.toggle('side-open-panel'); return; } const off = !sc.classList.contains('side-off'); sc.classList.toggle('side-off', off); store.set('reset:sc-side', off ? 'off' : 'on'); })); }
    if (!conv) return;
    const apiUrl = conv.dataset.api; const body = $('[data-chat-body]', conv); const formEl = $('[data-chat-form]', conv); const ta = formEl.elements.body;
    const ph = JSON.parse(conv.dataset.ph || '{}');
    const down = $('[data-chat-down]', conv); const downN = $('[data-down-n]', conv);
    let last = Math.max(0, ...$$('[data-mid]', body).map((m) => Number(m.dataset.mid))); let unseen = 0; let busy = false;
    const atBottom = () => body.scrollHeight - body.scrollTop - body.clientHeight < 60;
    const toBottom = () => { body.scrollTop = body.scrollHeight; unseen = 0; down.hidden = true; downN.hidden = true; };
    toBottom();
    body.addEventListener('scroll', () => { if (atBottom()) { unseen = 0; down.hidden = true; downN.hidden = true; } else down.hidden = false; });
    down.addEventListener('click', toBottom);
    const lastDay = () => { const d = $$('[data-day]', body).pop(); return d ? d.dataset.day : ''; };
    const setRead = (upTo) => $$('.msg-me[data-mid]', body).forEach((m) => { if (Number(m.dataset.mid) <= upTo) m.querySelector('.tick')?.classList.add('is-read'); });
    async function poll() {
      if (busy || document.hidden) return; busy = true;
      try {
        const r = await api(`${apiUrl}?after=${last}&day=${encodeURIComponent(lastDay())}`, null, 'GET');
        if (r.ok) {
          if (r.html) {
            const stick = atBottom(); $('[data-chat-empty]', body)?.remove();
            body.insertAdjacentHTML('beforeend', r.html);
            const fresh = $$('[data-mid]', body).filter((m) => Number(m.dataset.mid) > last);
            fresh.forEach((m) => m.classList.add('is-new'));
            last = Math.max(last, r.last);
            if (stick) toBottom(); else { unseen += fresh.filter((m) => m.classList.contains('msg-them')).length; if (unseen) { downN.textContent = unseen; downN.hidden = false; } }
          }
          setRead(r.readUpTo);
        }
      } catch {} finally { busy = false; }
    }
    timers.push(setInterval(poll, 2500));
    const grow = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 240)}px`; ta.classList.toggle('is-max', ta.scrollHeight > 240); };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); formEl.requestSubmit(); } });
    // Фото: скрепка, до 4 штук, до 1,5 МБ каждое
    let pics = [];
    const attList = $('[data-attach-list]', conv); const attIn = $('[data-attach-input]', conv);
    const drawPics = () => { attList.hidden = !pics.length; attList.innerHTML = pics.map((u, i) => `<span><img src="${u}" alt=""><button type="button" data-pic-x="${i}" aria-label="Убрать фото">×</button></span>`).join(''); };
    $('[data-attach-btn]', conv).addEventListener('click', () => attIn.click());
    // разбор 31: скриншот из буфера (Ctrl+V) прикрепляется так же, как скрепкой
    const addPics = async (files) => {
      for (const f of files) {
        if (pics.length >= 4) { toast('Не больше 4 фото в сообщении', false); break; }
        // уменьшаем в браузере до 1280 px (webp): скриншоты читаются, а места в 5–10 раз меньше
        pics.push(await new Promise((ok) => { const r = new FileReader(); r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1280 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); const w = c.toDataURL('image/webp', 0.8); ok(w.startsWith('data:image/webp') ? w : c.toDataURL('image/jpeg', 0.8)); }; img.onerror = () => ok(r.result); img.src = r.result; }; r.readAsDataURL(f); }));
      }
      drawPics(); ta.focus();
    };
    attIn.addEventListener('change', async () => { const fs = [...attIn.files]; attIn.value = ''; await addPics(fs); });
    ta.addEventListener('paste', (e) => {
      const fs = [...(e.clipboardData?.files || [])].filter((x) => /^image\//.test(x.type)); if (!fs.length) return;
      e.preventDefault(); addPics(fs);
    });
    attList.addEventListener('click', (e) => { const x = e.target.closest('[data-pic-x]'); if (x) { pics.splice(Number(x.dataset.picX), 1); drawPics(); } });
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = ta.value.trim(); const images = pics.slice(); if (!text && !images.length) return;
      ta.value = ''; grow(); pics = []; drawPics();
      if (editing) {
        const ed = editing; editing = null; rbar.hidden = true;
        const r = await api(`${apiUrl}/edit`, { mid: Number(ed.dataset.mid), body: text }).catch(() => null);
        if (!r?.ok) { toast(r?.error === 'late' ? 'Изменить можно в течение часа после отправки' : 'Не получилось изменить', false); return; }
        const b = ed.querySelector('.msg-b'); const keep = [...b.children].filter((x) => x.matches('.sc-quote, .sc-imgs, .msg-t'));
        b.textContent = text; keep.forEach((x) => (x.matches('.msg-t') ? b.append(x) : b.prepend(x)));
        const t = b.querySelector('.msg-t'); if (t && !t.querySelector('.sc-edited')) t.insertAdjacentHTML('afterbegin', '<span class="sc-edited" data-tip="Изменено только что">изменено</span>');
        return;
      }
      const rp = reply; reply = null; rbar.hidden = true;
      const r = await api(apiUrl, { body: text, images, ...(rp || {}) }).catch(() => null);
      if (!r?.ok) { ta.value = text; pics = images; drawPics(); toast(r?.error === 'too_long' ? 'Сообщение длиннее 2000 символов' : r?.error === 'bad_image' ? 'Фото не подошло: нужен JPG, PNG, WebP или GIF' : 'Не отправилось. Попробуйте ещё раз', false); return; }
      await poll(); toBottom();
    });
    // ПКМ по сообщению (7.11): скопировать, ответить, ответить цитатой, удалить (своё и ещё не прочитанное)
    const rbar = $('[data-replybar]', conv); let reply = null; let editing = null;
    const rbarSet = (label, text) => { $('b', rbar).textContent = label; $('[data-reply-text]', rbar).textContent = text; rbar.hidden = false; ta.focus(); };
    const setReply = (mid, quote) => { editing = null; reply = { replyTo: mid, quote }; rbarSet('Ответ', quote); };
    $('[data-reply-x]', rbar).addEventListener('click', () => { if (editing) { ta.value = ''; grow(); } reply = null; editing = null; rbar.hidden = true; });
    const canReply = apiUrl.includes('/messages/');
    let menu = $('.sz-ctx'); if (!menu) { menu = document.createElement('div'); menu.className = 'sz-ctx'; menu.hidden = true; menu.setAttribute('role', 'menu'); document.body.append(menu); }
    let ctxMsg = null; let ctxSel = '';
    const textOf = (m) => { const b = m.querySelector('.msg-b').cloneNode(true); b.querySelectorAll('.msg-t, .sc-quote, .sc-imgs').forEach((x) => x.remove()); return b.textContent.trim() || (m.querySelector('.sc-imgs') ? 'Фото' : ''); };
    body.addEventListener('contextmenu', (e) => {
      const b = e.target.closest('.msg-b'); if (!b || b.closest('.is-del')) return;
      e.preventDefault(); ctxMsg = b.closest('[data-mid]');
      const sel = getSelection(); ctxSel = sel && !sel.isCollapsed && b.contains(sel.anchorNode) ? sel.toString().trim() : '';
      const ci = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
      const IC = { reply: ci('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/>'), copy: ci('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>'), quote: ci('<path d="M7 7h4v4c0 3-2 5-4 6"/><path d="M14 7h4v4c0 3-2 5-4 6"/>'), edit: ci('<path d="M4 20h4L19 9l-4-4L4 16z"/>'), del: ci('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>') };
      // Разбор 7: сначала «Ответить», потом «Скопировать»; с иконками и компактнее
      menu.innerHTML = `${canReply ? `<button type="button" data-ctx="reply">${IC.reply}Ответить</button>` : ''}<button type="button" data-ctx="copy">${IC.copy}Скопировать</button>${canReply && ctxSel ? `<button type="button" data-ctx="quote">${IC.quote}Ответить цитатой</button>` : ''}${canReply && ctxMsg.dataset.edit && Date.now() - Number(ctxMsg.dataset.edit) < 3_600_000 ? `<button type="button" data-ctx="edit">${IC.edit}Изменить</button>` : ''}${canReply && ctxMsg.hasAttribute('data-del') ? `<button type="button" data-ctx="del" class="is-danger">${IC.del}Удалить</button>` : ''}`;
      menu.hidden = false;
      menu.style.left = `${Math.min(e.clientX, innerWidth - menu.offsetWidth - 8)}px`; menu.style.top = `${Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)}px`;
    });
    menu.onclick = async (e) => {
      const a = e.target.closest('[data-ctx]'); if (!a || !ctxMsg) return; menu.hidden = true;
      const k = a.dataset.ctx;
      if (k === 'copy') { try { await navigator.clipboard.writeText(ctxSel || textOf(ctxMsg)); window.copyTip(ctxMsg); } catch {} }
      if (k === 'reply') setReply(Number(ctxMsg.dataset.mid), textOf(ctxMsg).slice(0, 120));
      if (k === 'quote') setReply(Number(ctxMsg.dataset.mid), ctxSel.slice(0, 300));
      if (k === 'edit') { reply = null; editing = ctxMsg; const t = textOf(ctxMsg); rbarSet('Изменение сообщения', t.slice(0, 120)); ta.value = t; grow(); }
      if (k === 'del') {
        const r = await api(`${apiUrl}/delete`, { mid: Number(ctxMsg.dataset.mid) }).catch(() => null);
        if (r?.ok) { ctxMsg.classList.add('is-del'); ctxMsg.removeAttribute('data-del'); const b = ctxMsg.querySelector('.msg-b'); const t = b.querySelector('.msg-t'); b.textContent = 'Сообщение удалено'; if (t) b.append(t); }
        else toast(r?.error === 'read' ? 'Покупатель уже прочитал сообщение — удалить нельзя' : 'Не получилось удалить', false);
      }
    };
    const hideCtx = (e) => { if (!e || !menu.contains(e.target)) menu.hidden = true; };
    document.addEventListener('click', hideCtx); body.addEventListener('scroll', () => hideCtx());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.hidden = true; });
    body.addEventListener('click', (e) => {
      const q = e.target.closest('[data-goto]'); if (!q) return;
      const m = $(`[data-mid="${q.dataset.goto}"]`, body); if (!m) return;
      body.scrollTo({ top: m.offsetTop - body.clientHeight / 3, behavior: 'smooth' });
      const b = m.querySelector('.msg-b'); b.classList.remove('is-flash'); void b.offsetWidth; b.classList.add('is-flash');
    });
    // Скрипты: панель и Ctrl+Shift+1…9, подстановки {buyer_nick} и т. п.
    const panel = $('[data-scripts]', conv);
    const fill = (s) => s.replace(/\{(\w+)\}/g, (m, k) => ph[k] ?? m);
    // «/» в начале сообщения открывает быстрые ответы, дальше — фильтр по названию
    const slash = () => {
      const m = /^\/(.*)$/s.exec(ta.value); panel.hidden = !m;
      if (m) { const q = m[1].trim().toLowerCase(); $$('[data-script]', panel).forEach((b) => { b.hidden = Boolean(q) && !b.textContent.toLowerCase().includes(q); }); }
    };
    ta.addEventListener('input', slash);
    ta.addEventListener('keydown', (e) => {
      if (panel.hidden) return;
      if (e.key === 'Escape') { panel.hidden = true; return; }
      if (e.key === 'Enter' && !e.shiftKey) { const b = $$('[data-script]', panel).find((x) => !x.hidden); if (b) { e.preventDefault(); e.stopImmediatePropagation(); ta.value = fill(b.dataset.script); panel.hidden = true; grow(); } }
    }, true);
    panel.addEventListener('click', (e) => { const b = e.target.closest('[data-script]'); if (b) { if (ta.value.startsWith('/')) ta.value = ''; insertAt(ta, fill(b.dataset.script)); panel.hidden = true; grow(); ta.focus(); } });
    const onKey = (e) => {
      if (!document.body.contains(conv)) return document.removeEventListener('keydown', onKey);
      if (e.ctrlKey && e.shiftKey && /^Digit[1-9]$/.test(e.code)) { const b = $$('[data-script]', panel)[Number(e.code.slice(5)) - 1]; if (b) { e.preventDefault(); insertAt(ta, fill(b.dataset.script)); grow(); } }
    };
    document.addEventListener('keydown', onKey);
    // Поиск по переписке
    const bar = $('[data-find-bar]', conv); const fin = $('[data-find-input]', conv); let hits = []; let hi = 0;
    const show = () => { $$('.is-hit', body).forEach((x) => x.classList.remove('is-hit', 'is-cur')); hits.forEach((h) => h.classList.add('is-hit')); if (hits[hi]) { hits[hi].classList.add('is-cur'); hits[hi].scrollIntoView({ block: 'center' }); } $('[data-find-n]', conv).textContent = fin.value ? `${hits.length ? hi + 1 : 0} из ${hits.length}` : ''; };
    $('[data-chat-find]', conv).addEventListener('click', () => { bar.hidden = !bar.hidden; if (!bar.hidden) fin.focus(); else { fin.value = ''; hits = []; show(); } });
    fin.addEventListener('input', () => { const q = fin.value.trim().toLowerCase(); hits = q ? $$('.msg-b, .msg-sys', body).filter((m) => m.textContent.toLowerCase().includes(q)) : []; hi = hits.length - 1; show(); });
    $('[data-find-prev]', conv).addEventListener('click', () => { if (hits.length) { hi = (hi - 1 + hits.length) % hits.length; show(); } });
    $('[data-find-next]', conv).addEventListener('click', () => { if (hits.length) { hi = (hi + 1) % hits.length; show(); } });
  }


  // ---------- Окно вывода: счета по способу, «Добавить новый счёт» ----------
  const WD_PH = { card: '0000 0000 0000 0000', sbp: '+79001234567', usdt: 'TYourTRC20WalletAddressHere1234567' };
  const WD_RE = { card: /^\d{16}$/, usdt: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, sbp: /^\+?\d{10,12}$/ };
  // разбор 23: кириллица и лишние знаки в кошельке — сразу ошибка под полем
  const wdCheck = (f, final) => { const m = $('[data-wd-method]:checked', f)?.value; const d = $('[data-wd-details]', f); const er = $('[data-wd-derr]', f); const v = d.value.replace(/\s/g, ''); let msg = '';
    if (m === 'usdt' && /[^A-Za-z0-9]/.test(v)) msg = 'Адрес TRC20 начинается с T и состоит из 34 латинских букв и цифр. Скопируйте его из кошелька или биржи';
    else if (final && m === 'usdt' && !WD_RE.usdt.test(v)) msg = 'Адрес TRC20 начинается с T и состоит из 34 латинских букв и цифр. Скопируйте его из кошелька или биржи';
    else if (final && m === 'card' && !WD_RE.card.test(v)) msg = `Номер карты — 16 цифр (сейчас ${v.length}).`;
    if (er) { er.textContent = msg; er.hidden = !msg; } d.classList.toggle('is-err', Boolean(msg)); return !msg; };
  // разбор 22: у карты и у кошелька свои поля (карта не переносится в USDT); «Добавить новый счёт» открывает блок ниже — название + номер + «Сохранить счёт»
  const WD_NEWH = { card: 'Новая карта', usdt: 'Новый кошелёк USDT (TRC20)', sbp: 'Новый номер СБП' };
  function wdSync(f) {
    const m = ($('[data-wd-method]:checked', f) || $('[data-wd-method]', f)).value;
    const det = $('[data-wd-details]', f); const tl = $('[data-wd-title]', f);
    // разбор 23: при открытии и при смене «Карта / USDT» счёт не выбран и блок нового счёта закрыт — он открывается только кнопкой «Добавить новый счёт»
    const pm = f.dataset.m;
    if (pm && pm !== m) { $$('input[name="account"]', f).forEach((i) => { i.checked = false; }); det.value = ''; tl.value = ''; }
    f.dataset.m = m;
    $$('.sz-wd-acc', f).forEach((a) => { a.hidden = a.dataset.method !== m; if (a.hidden) $('input', a).checked = false; });
    const has = $$('.sz-wd-acc:not([hidden])', f).length; $('[data-wd-none]', f).hidden = Boolean(has);
    const cur = $('input[name="account"]:checked', f);
    const isNew = cur?.value === 'new';
    $('[data-wd-current]', f).textContent = isNew ? WD_NEWH[m] : cur ? cur.dataset.wdLabel : (has ? 'Выберите счёт' : 'Добавьте новый счёт');
    $('[data-wd-dd]', f).classList.toggle('has-sel', Boolean(cur) && !isNew);
    $('[data-wd-new]', f).hidden = !isNew; $('[data-wd-newh]', f).textContent = WD_NEWH[m] || 'Новый счёт';
    det.required = isNew; det.placeholder = WD_PH[m] || ''; det.maxLength = m === 'card' ? 19 : m === 'usdt' ? 40 : 20;
    const lbl = $('[data-wd-acclbl]', f); if (lbl) lbl.textContent = m === 'usdt' ? 'Кошелёк' : 'Карта';
  }
  // номер карты: 16 цифр, пробел через каждые 4
  document.addEventListener('input', (e) => {
    const d = e.target.closest?.('[data-wd-details]'); if (!d) return; const f = d.closest('[data-wd]');
    const m = $('[data-wd-method]:checked', f)?.value;
    if (m === 'card') { const end = d.selectionStart === d.value.length; const v = d.value.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 '); if (v !== d.value) { d.value = v; if (end) d.setSelectionRange(v.length, v.length); } }
    if (m === 'usdt') { const v = d.value.replace(/\s/g, '').slice(0, 34); if (v !== d.value) d.value = v; }
    wdCheck(f);
  });
  document.addEventListener('click', async (e) => {
    const ad = e.target.closest?.('[data-wd-add]');
    if (ad) { const f = ad.closest('[data-wd]'); setTimeout(() => { $('[data-wd-dd]', f).open = false; wdSync(f); $('[data-wd-title]', f).focus(); }, 0); return; }
    const sv = e.target.closest?.('[data-wd-save]');
    if (sv) {
      const f = sv.closest('[data-wd]'); const m = $('[data-wd-method]:checked', f).value; const det = $('[data-wd-details]', f); const tl = $('[data-wd-title]', f);
      if (!det.value.trim()) { det.focus(); toast(m === 'usdt' ? 'Впишите адрес кошелька' : 'Впишите номер карты', false); return; }
      if (!wdCheck(f, true)) { det.focus(); return; }
      sv.disabled = true; const r = await api('/seller/api/finance/accounts', { method: m, details: det.value, title: tl.value }).catch(() => null); sv.disabled = false;
      if (!r?.ok) { toast(r?.error || 'Сервер не ответил, попробуйте ещё раз', false); det.focus(); return; }
      const a = r.account; let row = $(`input[name="account"][value="${a.id}"]`, f)?.closest('.sz-wd-acc');
      if (!row) {
        row = document.createElement('div'); row.className = 'sz-wd-acc'; row.dataset.method = a.method;
        row.innerHTML = `<label><input type="radio" name="account" value="${a.id}"><span><b></b><small></small></span></label><button type="button" class="sz-wd-x" data-wd-del="${a.id}" aria-label="Удалить счёт" data-tip="Удалить счёт">${$('.sz-wd-x', f)?.innerHTML || '×'}</button>`;
        $('[data-wd-list]', f).prepend(row);
      }
      const inp = $('input', row); inp.dataset.wdLabel = a.label; $('b', row).textContent = a.label; $('small', row).textContent = a.kind; inp.checked = true;
      det.value = ''; tl.value = ''; if (f._vals) f._vals[m] = ['', '']; wdSync(f); toast(r.existed ? 'Такой счёт уже был — выбрали его' : 'Счёт сохранён');
      return;
    }
    // удаление — подтверждение прямо в строке (окно вывода не закрывается)
    const dl = e.target.closest?.('[data-wd-del]');
    if (dl) { e.preventDefault(); const row = dl.closest('.sz-wd-acc'); row.classList.add('is-ask');
      if (!$('.sz-wd-ask', row)) row.insertAdjacentHTML('beforeend', `<div class="sz-wd-ask"><span>Удалить ${esc($('b', row).textContent)}?</span><button type="button" class="sz-btn sz-btn-ghost" data-wd-delno>Отмена</button><button type="button" class="sz-btn sz-wd-delok" data-wd-delok="${dl.dataset.wdDel}">Удалить</button></div>`); return; }
    const no = e.target.closest?.('[data-wd-delno]'); if (no) { const row = no.closest('.sz-wd-acc'); row.classList.remove('is-ask'); $('.sz-wd-ask', row)?.remove(); return; }
    const ok = e.target.closest?.('[data-wd-delok]');
    if (ok) { const f = ok.closest('[data-wd]'); const row = ok.closest('.sz-wd-acc'); ok.disabled = true;
      const r = await api(`/seller/api/finance/accounts/${ok.dataset.wdDelok}/delete`).catch(() => null);
      if (!r?.ok) { ok.disabled = false; toast('Не удалось удалить счёт, попробуйте ещё раз', false); return; }
      row.remove(); wdSync(f); toast('Счёт удалён'); }
  });
  document.addEventListener('change', (e) => {
    const f = e.target.closest('[data-wd]'); if (!f) return;
    if (e.target.matches('[data-wd-method], input[name="account"]')) { wdSync(f); if (e.target.name === 'account') $('[data-wd-dd]', f).open = false; }
  });
  // сумма: «Всё» подставляет доступное (не больше лимита заявки), итог считается сразу
  // разбор 11.66: как у GGSEL — «Спишется с баланса», комиссия за вывод, «Зачислится на счёт»
  // разбор 15: два связанных поля — «спишется» и «придёт»; без копеек, комиссия округляется вверх (в пользу площадки)
  const wdNum = (el) => Math.floor(Number(String(el?.value || '').replace(/\s/g, '').replace(',', '.')) || 0);
  const wdFmt = (x) => (x ? x.toLocaleString('ru-RU') : '');
  const wdFee = (v, pct) => Math.ceil(v * pct / 100);
  // разбор 17 (как на GGSEL): баланс в $, на карту РФ приходят ₽, в USDT — $. Комиссия — ровно % от суммы, что придёт,
  // округление вверх в пользу площадки; рубли без копеек. Внутри баланс хранится в ₽ — на сервер уходит списание в ₽.
  const wdParse = (el) => Number(String(el?.value || '').replace(/\s/g, '').replace(',', '.')) || 0;
  const usdF = (x) => `${x.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
  const rubF = (x) => `${Math.round(x).toLocaleString('ru-RU')} ₽`;
  const wdTotal = (f, from = 'pay') => {
    const box = $('[data-wd-fee]', f); const pct = (Number(box?.dataset.wdFee) || 0) / 100; const rate = Number(box?.dataset.rate) || 80;
    const usd = $('[data-wd-method]:checked', f)?.value === 'usdt';
    const inPay = $('[data-wd-pay]', f); const inGet = $('[data-wd-get]', f); const hid = $('[data-wd-amount]', f);
    let get; let fee; let payRub; let payUsd;
    if (usd) {
      if (from === 'get') get = Math.floor(wdParse(inGet) * 100) / 100;
      else if (from === 'pay') get = Math.floor(wdParse(inPay) / (1 + pct) * 100) / 100;
      else get = Math.floor(wdParse(inGet) * 100) / 100;
      fee = Math.ceil(get * pct * 100) / 100; payUsd = Math.round((get + fee) * 100) / 100; payRub = Math.ceil(payUsd * rate);
    } else {
      if (from === 'get') get = Math.floor(wdParse(inGet));
      else if (from === 'pay') get = Math.floor(Math.floor(wdParse(inPay) * rate) / (1 + pct));
      else get = Math.floor(wdParse(inGet));
      fee = Math.ceil(get * pct); payRub = get + fee; payUsd = Math.ceil(payRub / rate * 100) / 100;
    }
    if (from !== 'pay' && inPay) inPay.value = payUsd ? String(payUsd.toFixed(2)).replace('.', ',') : '';
    if (from !== 'get' && inGet) inGet.value = get ? (usd ? String(get.toFixed(2)).replace('.', ',') : get.toLocaleString('ru-RU')) : '';
    if (hid) hid.value = payRub ? String(payRub) : '';
    const money = usd ? usdF : rubF;
    $('[data-wd-out]', f).textContent = usdF(payUsd);
    const feeUsd = usd ? fee : Math.max(0, Math.round((payUsd - get / rate) * 100) / 100);
    const fv = $('[data-wd-feev]', f); if (fv && pct) fv.textContent = `${String(pct * 100).replace('.', ',')}% · ${usdF(feeUsd)}`;
    $('[data-wd-total]', f).textContent = money(get);
    const fx = $('[data-wd-fx]', f); if (fx) { fx.hidden = false; $('[data-wd-fxv]', f).textContent = usd ? 'не нужен, вывод в $' : `1 $ = ${rate.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽`; }
    const un = $('[data-wd-unit]', f); if (un) un.textContent = usd ? '$' : '₽';
    const wb = $('[data-wd-box]', f); const lim = $('[data-wd-limits]', f);
    ['[data-wd-getlbl]', '[data-wd-totlbl]'].forEach((s) => { const l = $(s, f); if (l) l.textContent = usd ? 'Придёт в USDT' : 'Придёт на карту'; });
    // разбор 18: сумма не меньше минимума, не больше максимума и не больше баланса — иначе кнопка не отправит
    if (wb && lim) {
      const mn = +wb.dataset.min; const mx = +wb.dataset.max; const av = +wb.dataset.avail;
      // разбор 19: лимиты — по сумме, которая придёт (без комиссии), чтобы 100 000 ₽ на карту проходило
      const mnU = Math.ceil(mn / rate * 100) / 100; const mxU = Math.floor(mx / rate * 100) / 100;
      const base = usd ? `От ${usdF(mnU)} до ${usdF(mxU)} за одну заявку` : `От ${rubF(mn)} до ${rubF(mx)} на карту за одну заявку`;
      const gotR = usd ? get * rate : get;
      const err = !payRub ? '' : gotR > mx + 0.5 ? `За одну заявку — не больше ${usd ? usdF(mxU) : rubF(mx)}. Остальное выведите следующей заявкой` : payRub > av ? 'Не хватает баланса' : gotR < mn - 0.5 ? `Минимум ${usd ? usdF(mnU) : rubF(mn)}` : '';
      lim.textContent = err || base; lim.closest('.sz-wd-hint')?.classList.toggle('is-err', !!err);
      f.dataset.wdErr = err; [inPay, inGet].forEach((i) => i?.closest('.sz-money')?.classList.toggle('is-err', !!err));
    }
  };
  document.addEventListener('change', (e) => { const f = e.target.closest?.('[data-wd]'); if (f && e.target.matches('[data-wd-method]')) wdTotal(f, 'pay'); });
  document.addEventListener('input', (e) => { const f = e.target.closest?.('[data-wd]'); if (!f) return; if (e.target.matches('[data-wd-pay]')) wdTotal(f, 'pay'); else if (e.target.matches('[data-wd-get]')) wdTotal(f, 'get'); });
  document.addEventListener('submit', (e) => { const f = e.target.closest?.('[data-wd]'); if (!f || !$('[data-wd-pay]', f)) return;
    const acc = $('input[name="account"]:checked', f);
    if (!acc || (acc.value === 'new' && !wdCheck(f, true))) { e.preventDefault(); e.stopImmediatePropagation(); if (!acc) toast('Выберите счёт или добавьте новый', false); else $('[data-wd-details]', f).focus(); return; }
    wdTotal(f, 'get'); if (!$('[data-wd-amount]', f).value || f.dataset.wdErr) { e.preventDefault(); e.stopImmediatePropagation(); toast(f.dataset.wdErr || 'Впишите сумму вывода', false); } }, true);
  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-wd-all]'); if (!b) return; const f = b.closest('[data-wd]'); const i = $('[data-wd-amount]', f); i.value = i.dataset.max > 0 ? i.dataset.max : ''; wdTotal(f); i.focus(); });
  new MutationObserver(() => { $$('[data-wd]:not([data-wd-ok])').forEach((f) => { f.dataset.wdOk = '1'; wdSync(f); wdTotal(f, 'pay'); }); }).observe(document.body, { childList: true, subtree: true });

  // ---------- Реклама: таблица ставок товары × дни (/seller/ads) ----------
  const adRoot = () => $('[data-ad-plan]');
  // разбор 19: «4,83 $» и «5 ₽» тоже читаются — значки валют и пробелы убираем
  const adNum = (v) => { const n = Number(String(v).replace(/[^\d.,-]/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
  const adRows = () => $$('[data-row]', adRoot()).filter((r) => !r.hidden);
  // разбор 15: реклама в долларах; ставку можно вводить в $ или ₽, на сервер уходит ₽ по курсу ЦБ
  const adRate = () => +adRoot()?.dataset.rate || 80;
  // разбор 17: переключатель «$ / ₽» спрятан (идея на будущее) — ставки всегда в $
  const adUnit = () => 'usd';
  const toU = (r, u = adUnit(), up = false) => (u === 'usd' ? (up ? Math.ceil(r / adRate() * 100) : Math.round(r / adRate() * 100)) / 100 : r);
  const fromU = (v, u = adUnit()) => (u === 'usd' ? Math.round(v * adRate() * 100) / 100 : v);
  const fmtU = (v) => (v ? String(v).replace('.', ',') : '');
  const adMoney = (x, u = adUnit()) => (u === 'usd' ? `${new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x)} $` : rub(x));
  function adUnitApply(R, from) {
    const u = adUnit();
    $$('.rk-cell', R).forEach((c) => {
      const o = +c.dataset.orig || 0; const ou = toU(o, u); c.dataset.origU = ou || '';
      const v = c.value.trim() === '' ? 0 : adNum(c.value);
      if (from === undefined || Number.isNaN(v)) { if (from === undefined) c.value = fmtU(ou); return; }
      const asRub = from === u ? v : fromU(v, from); c.value = v === toU(o, from) ? fmtU(ou) : fmtU(toU(asRub, u));
    });
    $$('[data-ad-unit]', R).forEach((b) => b.classList.toggle('is-on', b.dataset.adUnit === u));
    adRecalc();
  }
  new MutationObserver(() => { const R = $('[data-ad-plan]:not([data-u-ok])'); if (R) { R.dataset.uOk = '1'; adUnitApply(R); } }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-ad-unit]'); const R = adRoot(); if (!b || !R) return; const from = adUnit(); try { localStorage.setItem('reset:ad-unit', b.dataset.adUnit); } catch {} adUnitApply(R, from); });
  function adRecalc() {
    const R = adRoot(); if (!R) return;
    const min = Math.floor(+R.dataset.min / adRate() * 100) / 100; let pay = 0; /* разбор 20: минимум 0,12 $ (10 ₽ по курсу, вниз) */ let back = 0; let n = 0; let bad = 0; let nNew = 0; let nDel = 0; const pNew = new Set(); const pDel = new Set();
    $$('.rk-cell', R).forEach((c) => {
      const o = c.dataset.origU === undefined ? (+c.dataset.orig || 0) : (+c.dataset.origU || 0); const v = c.value.trim() === '' ? 0 : adNum(c.value);
      const wrong = Number.isNaN(v) || (v > 0 && v < min);
      const del = !wrong && o > 0 && v === 0;
      c.classList.toggle('is-changed', !wrong && v !== o && !del); c.classList.toggle('is-del', del); c.classList.toggle('is-bad', wrong);
      c.placeholder = del ? String(o) : '0 $';
      if (wrong) { bad++; return; }
      if (v !== o) { n++; const pid = c.closest('tr').dataset.p; if (del) { nDel++; pDel.add(pid); } else { nNew++; pNew.add(pid); } if (v > o) pay += v - o; else back += o - v; }
    });
    const sum = pay - back; const bal = +R.dataset.balance;
    const form3 = (k, a, b, c) => `${k} ${k % 10 === 1 && k % 100 !== 11 ? a : [2, 3, 4].includes(k % 10) && ![12, 13, 14].includes(k % 100) ? b : c}`;
    const tov = (k) => form3(k, 'товар', 'товара', 'товаров'); const st = (k) => form3(k, 'ставка', 'ставки', 'ставок');
    const parts = [];
    if (nNew) parts.push(`Новые ставки: ${tov(pNew.size)}, ${st(nNew)}. Каждая спишется в 00:00 своего дня`);
    if (nDel) parts.push(`Отменяете план: ${tov(pDel.size)}, ${st(nDel)}`);
    $('[data-ad-changed]', R).textContent = n ? parts.join(' · ') : 'Изменений нет';
    $('[data-ad-sumlabel]', R).textContent = !n ? '' : sum < 0 ? 'Освободится' : 'Запланировано больше на'; $('[data-ad-sum]', R).hidden = !n;
    $('[data-ad-sum]', R).textContent = adMoney(Math.abs(sum));
    const err = $('[data-ad-err]', R); const low = false;
    err.hidden = !(bad || low); err.textContent = bad ? `Ставка — от ${adMoney(min)} за день. Исправьте ячейки, выделенные красным.` : low ? `Не хватает ${rub(sum - bal)}. Пополните баланс.` : '';
    
    $('[data-ad-save]', R).disabled = !n || bad > 0 || low; $('[data-ad-reset]', R).disabled = !n && !bad;
    $('[data-ad-foot]', R).classList.toggle('is-dirty', n > 0);
  }
  // «Заполнить» у строки: ставка на N дней с завтра (или шаблон)
  function adFillRow(tr, bid, days) {
    const cells = $$('.rk-cell', tr).filter((c) => !c.disabled);
    if (!bid) cells.forEach((c) => { c.value = ''; }); else cells.slice(0, days).forEach((c) => { c.value = fmtU(bid); });
    adRecalc(); if (bid && cells.length < days) toast(`В таблице видно ${cells.length} дн. Остальные — кнопкой «Следующие 14 дней»`, true);
  }
  function adFilter() {
    const R = adRoot(); if (!R) return; const q = $('[data-ad-search]', R).value.trim().toLowerCase();
    const show = $('[data-ad-show].is-on', R)?.dataset.adShow || '';
    let n = 0;
    $$('[data-row]', R).forEach((r) => {
      const has = $$('.rk-cell', r).some((c) => c.value.trim()) || Boolean($('.rk-today', r));
      r.hidden = Boolean((q && !r.dataset.title.includes(q)) || (show === 'bid' && !has) || (show === 'nobid' && has)); if (!r.hidden) n += 1;
    });
    const none = $('[data-ad-none]', R); if (none) none.hidden = n > 0;
    const cnt = $('[data-ad-count]', R); if (cnt) cnt.textContent = 'Товаров: ' + n;
    adRecalc();
  }
  document.addEventListener('input', (e) => {
    if (e.target.matches('[data-topup-amount]')) { const v = adNum(e.target.value); const tot = e.target.closest('form')?.querySelector('[data-topup-total]'); if (tot) { const rate = Number(tot.closest('[data-rate]')?.dataset.rate) || 80; const u = Number.isNaN(v) ? 0 : Math.floor(v / rate * 100) / 100; tot.textContent = `${u.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`; } }
    if (!adRoot()) return;
    if (e.target.matches('.rk-cell')) { const c = e.target; if (c.value.includes('.')) { const p = c.selectionStart; c.value = c.value.replace(/\./g, ','); c.setSelectionRange(p, p); } adRecalc(); } // разбор 20: точка сразу становится запятой
    if (e.target.matches('[data-ad-search]')) adFilter();
  });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-ad-show]'); if (!b || !adRoot()) return; $$('[data-ad-show]', adRoot()).forEach((x) => x.classList.toggle('is-on', x === b)); adFilter(); });
  document.addEventListener('change', (e) => {
    if (!adRoot()) return;
    if (e.target.matches('[data-rfill-tpl]')) { const o = e.target.selectedOptions[0]; const box = e.target.closest('.rk-rfill-pop')._box; if (o?.value) { $('[data-rfill-bid]', box._pop).value = fmtU(toU(+o.dataset.bid)); $$('input[type=radio]', box._pop).forEach((x) => { x.checked = +x.value === +o.dataset.days; }); box.dataset.days = o.dataset.days; } else delete box.dataset.days; }
    if (e.target.matches('.rk-rfill-pop input[type=radio]')) delete e.target.closest('.rk-rfill-pop')._box.dataset.days;
  });
  // окно «Заполнить» — поверх таблицы (таблица прокручивается и обрезала бы его); одно открытое за раз
  document.addEventListener('toggle', (e) => {
    const d = e.target; if (!d.matches?.('[data-rfill]') || !d.open) return;
    $$('[data-rfill][open]').forEach((x) => { if (x !== d) x.open = false; });
    const r = d.querySelector('summary').getBoundingClientRect(); const pop = d._pop || d.querySelector('.rk-rfill-pop');
    d._pop = pop; pop._box = d; document.body.append(pop); pop.hidden = false;
    const z = parseFloat(getComputedStyle(document.body).zoom) || 1; const h = pop.offsetHeight;
    let top = r.bottom + 6; if (top + h > innerHeight / z - 8) top = Math.max(8, r.top - h - 6);
    pop.style.left = `${r.left}px`; pop.style.top = `${top}px`; setTimeout(() => pop.querySelector('[data-rfill-bid]')?.focus(), 20);
  }, true);
  document.addEventListener('toggle', (e) => { const d = e.target; if (d.matches?.('[data-rfill]') && !d.open && d._pop) d._pop.hidden = true; }, true);
  // клик мимо окна и Esc закрывают его (разбор 8)
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('[data-rfill], .rk-rfill-pop')) $$('[data-rfill][open]').forEach((x) => { x.open = false; }); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('[data-rfill][open]').forEach((x) => { x.open = false; }); });
  document.addEventListener('keydown', (e) => {
    const c = e.target; if (!c.matches || !c.matches('.rk-cell')) return; const R = adRoot();
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); const step = toU(e.shiftKey ? +R.dataset.stepBig : +R.dataset.step) || 0.01; const v = adNum(c.value || 0) || 0; const mn = toU(+R.dataset.min, adUnit(), true);
      let nv = Math.max(0, Math.round((v + (e.key === 'ArrowUp' ? step : -step)) * 100) / 100); if (nv && nv < mn) nv = e.key === 'ArrowUp' ? mn : 0;
      c.value = fmtU(nv); adRecalc();
    } else if (e.key === 'Enter') {
      e.preventDefault(); const cells = $$('.rk-cell', c.closest('tr')); const nx = cells[cells.indexOf(c) + 1]; if (nx) nx.focus();
    }
  });
  document.addEventListener('click', async (e) => {
    const R = adRoot(); if (!R) return; const t = e.target.closest('button'); if (!t || !(R.contains(t) || t.closest('.rk-rfill-pop'))) return;
    const box = t.closest('.rk-rfill-pop')?._box;
    if (box && t.matches('[data-rfill-x]')) { box.open = false; return; }
    if (box && (t.matches('[data-rfill-go]') || t.matches('[data-rfill-clear]'))) {
      const tr = box.closest('tr'); const clear = t.matches('[data-rfill-clear]');
      const pop = box._pop; const b = clear ? 0 : adNum($('[data-rfill-bid]', pop).value);
      const mnU = toU(+R.dataset.min, adUnit(), true); if (!clear && (!b || b < mnU)) { toast(`Впишите ставку от ${adMoney(mnU)}`, false); return; }
      const days = +(box.dataset.days || $('input[type=radio]:checked', pop)?.value || 7);
      const paid = clear ? $$('.rk-cell', tr).filter((c) => +c.dataset.orig > 0 && !c.disabled) : [];
      adFillRow(tr, b, days); box.open = false;
      if (clear) toast(paid.length ? `Строка очищена. После «Сохранить» отменится план на ${paid.length} дн.` : 'Строка очищена', true);
      return;
    }
    if (t.matches('[data-tpl-apply]')) {
      const ids = new Set(t.dataset.products.split(',')); let n = 0;
      $$('tr[data-p]', R).forEach((tr) => { if (ids.has(tr.dataset.p) && $('.rk-cell:not([disabled])', tr)) { adFillRow(tr, toU(+t.dataset.bid), +t.dataset.days); n += 1; } });
      toast(n ? `Вписано товарам: ${n}. Проверьте и нажмите «Сохранить»` : 'Товары шаблона сейчас нельзя рекламировать', Boolean(n)); return;
    }
    if (t.matches('[data-ad-reset]')) { $$('.rk-cell', R).forEach((c) => { c.value = fmtU(+c.dataset.origU || 0); }); adRecalc(); return; }
    if (t.matches('[data-ad-save]')) {
      const changes = [];
      $$('.rk-cell', R).forEach((c) => { if (c.classList.contains('is-changed') || c.classList.contains('is-del')) { const tr = c.closest('tr'); changes.push({ product: tr.dataset.p, ctx: tr.dataset.ctx, day: c.dataset.day, bid: c.value.trim() === '' ? 0 : fromU(adNum(c.value)) }); } });
      if (!changes.length) return;
      // разбор 8: списание денег — только после подтверждения
      const sum = $('[data-ad-sum]', R)?.textContent || ''; const lbl = $('[data-ad-sumlabel]', R)?.textContent || 'К оплате';
      const onlyDel = !$$('.rk-cell.is-changed', R).length;
      if (!(await confirmBox(onlyDel ? 'Отменить выбранные запланированные дни? Деньги за них не спишутся.' : 'Сохранить ставки? Сейчас ничего не спишется: ставка за каждый день спишется с баланса в 00:00 МСК этого дня.'))) return;
      t.disabled = true; t.textContent = 'Сохраняем…';
      try {
        const r = await fetch('/seller/ads/plan', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ changes }) });
        const j = await r.json();
        if (j.ok) { const u = new URL(location.href); u.searchParams.delete('tpl'); u.searchParams.set('ok', 'adplan'); u.hash = ''; location.href = u.toString(); return; }
        toast(j.error || 'Не получилось сохранить', false); if (j.need) $('[data-ad-topup]', R).hidden = false;
      } catch { toast('Нет связи с сервером. Ставки не сохранены.', false); }
      t.disabled = false; t.textContent = 'Сохранить';
    }
  });
  function adInit() {
    if (new URLSearchParams(location.search).get('open') === 'payout') { const tp = $('[data-modal-tpl="payout"]'); if (tp) openModal(tp.content.cloneNode(true)); }
    document.querySelectorAll('body > .rk-rfill-pop').forEach((x) => x.remove()); // остались от прошлой страницы
    const R = adRoot(); if (!R) return;
    const m = location.hash.match(/^#p-(.+)$/); if (m) $$(`[data-p="${CSS.escape(decodeURIComponent(m[1]))}"]`, R).forEach((r, i) => { r.classList.add('is-sel'); if (!i) r.scrollIntoView({ block: 'center' }); });
    adRecalc();
  }

  function init() {
    $$('.sz-search-in input[type=search]').forEach((i) => { if (!i.parentNode.querySelector('.sz-clear')) i.insertAdjacentHTML('afterend', '<button type="button" class="sz-clear" aria-label="Очистить" data-tip="Очистить"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>'); });
    $$('details[data-keep]').forEach((d) => { if (!d.dataset.def) d.dataset.def = d.open ? '1' : '0'; if (store.get(`reset:acc:${d.dataset.keep}`) === '1') d.open = true; });
    syncSegs(); syncDash(); fit(); charts(); initEditor(); initChat(); syncBulk(); adInit(); amInit();
    // отзыв (ТЗ 7.7.4 п.5): до 2 строк — целиком, длиннее — 1 строка и «Показать полностью»
    $$('[data-rev-clamp]').forEach((w) => { const p = w.querySelector('p'); const lh = parseFloat(getComputedStyle(p).lineHeight) || 20; if (p.scrollHeight > lh * 2 + 4) { w.classList.add('is-long'); w.querySelector('[data-rev-more]').hidden = false; } });
    const tm = $('[data-toast-msg]'); if (tm) toast(tm.dataset.toastMsg, tm.dataset.toastOk === '1');
  }
  init();
  window.addEventListener('resize', fit);
  // Скопировано (разбор 7): без всплывающей плашки — иконка копирования на секунду меняется на галочку, поле слегка подсвечивается
  function copied(el) {
    const svg = el.querySelector('svg'); if (!svg) { window.copyTip?.(el); return; }
    if (!el._ico) el._ico = svg.outerHTML;
    svg.outerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="cp-ok"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
    el.classList.add('is-copied'); el.setAttribute('aria-label', 'Скопировано');
    clearTimeout(el._t); el._t = setTimeout(() => { el.classList.remove('is-copied'); el.querySelector('svg').outerHTML = el._ico; el.removeAttribute('aria-label'); }, 1200);
  }
  window.szToast = toast;
})();

const toast = (t, ok) => window.szToast?.(t, ok);
// Спор: сообщение поддержке без перезагрузки (блок «Поддержка по спору»), с фото как в основном чате (разбор 7)
const casePics = new WeakMap();
const shrinkPic = (f) => new Promise((ok) => { const r = new FileReader(); r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1280 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); const w = c.toDataURL('image/webp', 0.8); ok(w.startsWith('data:image/webp') ? w : c.toDataURL('image/jpeg', 0.8)); }; img.onerror = () => ok(r.result); img.src = r.result; }; r.readAsDataURL(f); });
const drawCasePics = (box) => {
  const wrap = box.querySelector('[data-case-pics]'); const pics = casePics.get(box) || [];
  wrap.hidden = !pics.length;
  wrap.innerHTML = pics.map((u, i) => `<span class="case-pic"><img src="${u}" alt=""><button type="button" data-case-unpic="${i}" aria-label="Убрать фото">×</button></span>`).join('');
};
document.addEventListener('change', async (e) => {
  const inp = e.target.closest?.('[data-case-file]'); if (!inp) return;
  const box = inp.closest('[data-case]'); const pics = casePics.get(box) || [];
  for (const f of [...inp.files].slice(0, 4 - pics.length)) { if (f.size > 15e6) { toast('Фото больше 15 МБ', false); continue; } pics.push(await shrinkPic(f)); }
  casePics.set(box, pics); inp.value = ''; drawCasePics(box);
});
// разбор 29: скриншот в «Поддержку по спору» можно вставить из буфера (Ctrl+V), как в чате — не только скрепкой
document.addEventListener('paste', async (e) => {
  const ta = e.target.closest?.('[data-case-form] textarea'); if (!ta) return;
  const files = [...(e.clipboardData?.files || [])].filter((x) => /^image\//.test(x.type)); if (!files.length) return;
  e.preventDefault(); const box = ta.closest('[data-case]'); const pics = casePics.get(box) || [];
  if (pics.length >= 4) { toast('Можно прикрепить до 4 фото', false); return; }
  for (const f of files.slice(0, 4 - pics.length)) { if (f.size > 15e6) { toast('Фото больше 15 МБ', false); continue; } pics.push(await shrinkPic(f)); }
  casePics.set(box, pics); drawCasePics(box);
});
document.addEventListener('click', (e) => {
  const x = e.target.closest?.('[data-case-unpic]'); if (!x) return;
  const box = x.closest('[data-case]'); const pics = casePics.get(box) || []; pics.splice(Number(x.dataset.caseUnpic), 1); casePics.set(box, pics); drawCasePics(box);
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest?.('[data-case-form]'); if (!f) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const box = f.closest('[data-case]'); const pics = (casePics.get(box) || []).slice();
  const ta = f.querySelector('textarea'); const text = ta.value.trim(); if (!text && !pics.length) return;
  const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
  try {
    const r = await fetch(f.action, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ body: text, images: pics }), credentials: 'same-origin' }).then((x) => x.json());
    if (r.ok) {
      const list = box.querySelector('[data-case-list]');
      list.querySelector('.case-empty')?.remove();
      const m = document.createElement('div'); m.className = 'case-m is-me';
      if (r.images?.length) { const g = document.createElement('span'); g.className = `msg-imgs case-imgs n${Math.min(r.images.length, 4)}`; r.images.forEach((u) => { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('data-img-open', ''); const im = document.createElement('img'); im.src = u; im.alt = 'Фото'; a.append(im); g.append(a); }); m.append(g); }
      if (text) m.append(text);
      const t = document.createElement('time'); t.textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }); m.append(t);
      const today = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' });
      if (list.querySelector('.case-day')?.dataset.day !== today) { const sep = document.createElement('div'); sep.className = 'case-day'; sep.dataset.day = today; const sp = document.createElement('span'); sp.textContent = today; sep.append(sp); list.prepend(sep); }
      list.prepend(m); list.scrollTop = list.scrollHeight; ta.value = ''; ta.style.height = ''; casePics.set(box, []); drawCasePics(box);
    } else toast(r.error === 'bad_image' ? 'Фото не подошло: нужен JPG, PNG, WebP или GIF' : 'Не отправилось. Попробуйте ещё раз', false);
  } catch { toast('Не отправилось. Попробуйте ещё раз', false); } finally { btn.disabled = false; }
}, true);
// поле поддержки растёт по тексту, как основное
document.addEventListener('input', (e) => { const ta = e.target.closest?.('[data-case-form] textarea'); if (!ta) return; ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`; ta.classList.toggle('is-max', ta.scrollHeight > 160); });
document.addEventListener('keydown', (e) => { const ta = e.target.closest?.('[data-case-form] textarea'); if (ta && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ta.form.requestSubmit(); } });

// Логотип магазина: уменьшаем до 256 px квадратом в браузере и сразу сохраняем
document.addEventListener('change', (e) => {
  const inp = e.target.closest?.('[data-logo-input]'); if (!inp || !inp.files[0]) return;
  const img = new Image();
  img.onload = async () => {
    const s = Math.min(img.width, img.height); const c = document.createElement('canvas'); c.width = c.height = 256;
    c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256);
    let url = c.toDataURL('image/webp', 0.9); if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.9);
    const r = await fetch('/seller/api/store-logo', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ data: url }), credentials: 'same-origin' }).then((x) => x.json()).catch(() => null);
    const box = inp.closest('[data-logo]');
    if (r?.ok) { box.querySelector('[data-logo-img]').innerHTML = `<img src="${r.logo}" alt="">`; box.querySelector('[data-logo-del]').hidden = false; document.querySelectorAll('.sz-ava').forEach((a) => { a.innerHTML = `<img src="${r.logo}" alt="">`; }); }
    inp.value = '';
  };
  const fr = new FileReader(); fr.onload = () => { img.src = fr.result; }; fr.readAsDataURL(inp.files[0]);
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-logo-del]'); if (!b) return;
  const r = await fetch('/seller/api/store-logo', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{}', credentials: 'same-origin' }).then((x) => x.json()).catch(() => null);
  if (r?.ok) { const box = b.closest('[data-logo]'); const letter = (document.querySelector('[name="name"]')?.value || 'S').slice(0, 1).toUpperCase(); box.querySelector('[data-logo-img]').textContent = letter; b.hidden = true; }
});

// Фото из архива чата: подгружаем только по нажатию «Показать скриншот»
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-arch-src]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const a = document.createElement('a'); a.href = b.dataset.archSrc; a.target = '_blank'; a.rel = 'noopener'; a.className = 'ph-open';
  const img = document.createElement('img'); img.alt = 'Фото'; img.src = b.dataset.archSrc;
  img.onerror = () => { b.querySelector('span').textContent = 'Не удалось загрузить'; a.replaceWith(b); };
  a.append(img); b.replaceWith(a);
}, true);

// Разбор 7: двойной клик по тексту сообщения или поля ввода выделяет строку, тройной — весь текст
document.addEventListener('click', (e) => {
  if (e.detail !== 2 && e.detail !== 3) return;
  const ta = e.target.closest?.('.sc-form textarea, .sc-form-in textarea, .case-form textarea');
  if (ta) {
    if (e.detail === 3) { ta.setSelectionRange(0, ta.value.length); return; }
    const p = ta.selectionStart; const v = ta.value; const a = v.lastIndexOf('\n', p - 1) + 1; let b = v.indexOf('\n', p); if (b < 0) b = v.length;
    ta.setSelectionRange(a, b); return;
  }
  const m = e.target.closest?.('.msg-b, .case-m'); if (!m) return;
  const sel = getSelection(); if (!sel) return;
  // разбор 10: подпись («Поддержка RESET», «Автосообщение», цитата) — отдельное поле: тройной клик выделяет только её,
  // а тройной клик по тексту не захватывает подпись
  const LBL = ':scope > i, :scope > .sc-auto-tag, :scope > .sc-quote, :scope > .sc-imgs, :scope > .case-imgs';
  const lbl = e.target.closest?.('.case-m > i, .sc-auto-tag, .sc-quote');
  if (e.detail === 3 && lbl) { const r = document.createRange(); r.selectNodeContents(lbl); sel.removeAllRanges(); sel.addRange(r); return; }
  if (e.detail === 3) {
    const r = document.createRange(); r.selectNodeContents(m);
    const t = m.querySelector(':scope > .msg-t, :scope > time'); if (t) r.setEndBefore(t);
    const heads = m.querySelectorAll(LBL); if (heads.length) r.setStartAfter(heads[heads.length - 1]);
    sel.removeAllRanges(); sel.addRange(r); return;
  }
  if (sel.modify) { sel.collapseToStart(); sel.modify('move', 'backward', 'lineboundary'); sel.modify('extend', 'forward', 'lineboundary'); }
});

// Поддержка по спору (разбор 8): сворачивается, высота тянется за нижнюю границу (не выше чата покупателя),
// «Выровнять» ставит окно вровень с чатом. Высота и свёрнутость запоминаются только для заказов в споре.
(() => {
  const OPEN = 'sz-case-open';
  // разбор 03.12: размер окна спора больше не запоминается (из-за этого растянутое окно переходило в другие диалоги и оставалось после перезагрузки)
  try { localStorage.removeItem('sz-case-h'); localStorage.removeItem('reset:w-side-d'); } catch {}
  // «Выровнять с чатом покупателя» слегка мигает в первых трёх спорах, пока на неё не наведут или не нажмут
  const HINT = 'reset:align-hint2'; // новый ключ: счётчик «первых 2 споров» начинается заново
  const hint = (box) => {
    const b = box.querySelector('[data-case-align]'); const id = box.closest('.sc')?.querySelector('.sc-conv')?.dataset.slChat; if (!b || !id || b.classList.contains('is-hint')) return;
    let st; try { st = JSON.parse(get(HINT) || '{}'); } catch { st = {}; } st.seen = st.seen || []; st.done = st.done || [];
    if (!st.seen.includes(id)) { if (st.seen.length >= 2) return; st.seen.push(id); set(HINT, JSON.stringify(st)); }
    if (st.done.includes(id)) return;
    b.classList.add('is-hint');
    const stop = () => { b.classList.remove('is-hint'); let s2; try { s2 = JSON.parse(get(HINT) || '{}'); } catch { s2 = {}; } s2.seen = s2.seen || st.seen; s2.done = [...new Set([...(s2.done || []), id])]; set(HINT, JSON.stringify(s2)); };
    b.addEventListener('mouseenter', stop, { once: true }); b.addEventListener('click', stop, { once: true });
  };
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const parts = (box) => { const side = box.closest('.sc-side'); const list = box.querySelector('[data-case-list]'); return { side, list }; };
  // сколько места по высоте у окна, чтобы оно совпало с чатом покупателя
  const room = (box) => { const { side } = parts(box); const head = side.querySelector('.sc-side-h'); return side.clientHeight - (head ? head.offsetHeight : 0) - 22; };
  const extra = (box) => { const { list } = parts(box); return box.getBoundingClientRect().height - list.getBoundingClientRect().height; };
  const setH = (box, boxH) => { const { list } = parts(box); const h = Math.round(Math.max(120, Math.min(room(box), boxH) - extra(box))); list.style.setProperty('--case-h', `${h}px`); return h; };
  // разбор 9: «Выровнять» — ещё и по ширине: детали заказа занимают половину места рядом с чатом, но не шире прежнего лимита 480
  const widen = (side) => {
    const sc = side.closest('.sc'); const conv = sc?.querySelector('.sc-conv'); if (!conv) return;
    const w = Math.round(Math.max(260, Math.min(480, (conv.getBoundingClientRect().width + side.getBoundingClientRect().width) / 2)));
    sc.style.setProperty('--sc-side-w-d', `${w}px`); sc.style.setProperty('--sc-side-w', `${w}px`); // разбор 03.12: только для этого диалога, не запоминаем
  };
  // разбор 10 (15:06): повторное нажатие «Выровнять» возвращает окно к размеру, который был до выравнивания
  const align = (box) => {
    const { side, list } = parts(box); const root = document.documentElement;
    if (box.dataset.aligned && box._prev) {
      const pv = box._prev; delete box.dataset.aligned; box._prev = null;
      const sc = side.closest('.sc'); sc?.classList.add('is-resetting'); setTimeout(() => sc?.classList.remove('is-resetting'), 400);
      sc?.style.removeProperty('--sc-side-w-d'); sc?.style.removeProperty('--sc-side-w');
      if (pv.h) list.style.setProperty('--case-h', pv.h); else list.style.removeProperty('--case-h');
      const b0 = box.querySelector('[data-case-align]'); if (b0) { b0.classList.remove('is-on'); if (b0.dataset.tip0) b0.dataset.tip = b0.dataset.tip0; } return;
    }
    box._prev = { h: list.style.getPropertyValue('--case-h') }; box.dataset.aligned = '1'; // разбор 21:54: запоминаем ту ширину, что была на экране
    const b1 = box.querySelector('[data-case-align]'); if (b1) { b1.classList.add('is-on'); b1.dataset.tip0 = b1.dataset.tip0 || b1.dataset.tip; b1.dataset.tip = 'Вернуть прежний размер'; }
    box.open = true; set(OPEN, '1'); widen(side);
    // разбор 26: в закрытом споре сверху видна вся строка «Спор закрыт в вашу пользу», а не её обрезанный низ
    const anc = box.closest('details.sc-dispute.is-closed') || box; const above = box.getBoundingClientRect().top - anc.getBoundingClientRect().top;
    setH(box, room(box) - above);
    const head = side.querySelector('.sc-side-h');
    const top = anc.getBoundingClientRect().top - side.getBoundingClientRect().top + side.scrollTop - (head ? head.offsetHeight : 0) - 10;
    side.scrollTo({ top, behavior: 'smooth' });
    // разбор 21:54: поле «Написать поддержке» на одной линии с полем чата покупателя
    setTimeout(() => {
      // разбор 03.12: линия над полем поддержки — вровень с верхней гранью поля чата покупателя
      const main = side.closest('.sc')?.querySelector('.sc-form-in'); const mini = box.querySelector('.case-form');
      if (!main || !mini) return; const d = Math.round(main.getBoundingClientRect().top - mini.getBoundingClientRect().top);
      if (Math.abs(d) > 1) { const cur = parseFloat(list.style.getPropertyValue('--case-h')) || list.getBoundingClientRect().height; list.style.setProperty('--case-h', `${Math.max(120, Math.round(cur + d))}px`); }
    }, 450);
  };
  const apply = () => {
    document.querySelectorAll('.sc-side details[data-case]').forEach((box) => {
      if (box.dataset.caseOk) return; box.dataset.caseOk = '1';
      if (get(OPEN) === '0') box.open = false;
      // разбор 17: мигание считаем, только когда окно спора раскрыто и кнопку видно
      if (box.open) hint(box);
      box.addEventListener('toggle', () => { set(OPEN, box.open ? '1' : '0'); if (box.open) hint(box); });
      box.querySelector('[data-case-align]')?.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); align(box); });
      const edge = box.querySelector('[data-case-edge]');
      edge?.addEventListener('pointerdown', (e) => {
        e.preventDefault(); edge.setPointerCapture(e.pointerId); edge.classList.add('is-drag'); document.body.classList.add('sz-resizing-y');
        const y0 = e.clientY; const b0 = box.getBoundingClientRect().height; let h = 0;
        const move = (ev) => { h = setH(box, b0 + ev.clientY - y0); };
        const up = () => { edge.classList.remove('is-drag'); document.body.classList.remove('sz-resizing-y'); edge.removeEventListener('pointermove', move); };
        edge.addEventListener('pointermove', move); edge.addEventListener('pointerup', up, { once: true });
      });
    });
  };
  // разбор 9: верхняя граница «Деталей заказа» — на одном уровне с шапкой чата покупателя
  const syncHead = () => { const h = document.querySelector('.sc-conv .sc-head'); const sh = document.querySelector('.sc-side-h'); if (h && sh) { sh.style.boxSizing = 'border-box'; sh.style.minHeight = `${h.getBoundingClientRect().height}px`; } };
  addEventListener('resize', syncHead);
  let q = 0; apply(); syncHead(); new MutationObserver(() => { if (!q) q = requestAnimationFrame(() => { q = 0; apply(); syncHead(); }); }).observe(document.body, { childList: true, subtree: true });
})();
// разбор 9: «Изменить» из «Моих реклам» — подсветить строку товара; шаблон — поиск и «выбрать все»
(() => {
  const go = () => { const id = new URLSearchParams(location.search).get('focus'); if (!id) return; const tr = document.getElementById(`p-${id}`); if (!tr) return;
    tr.classList.add('is-focus'); tr.scrollIntoView({ block: 'center' }); setTimeout(() => tr.classList.remove('is-focus'), 4000); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  document.addEventListener('input', (e) => { if (!e.target.matches?.('[data-tpl-find]')) return; const q = e.target.value.trim().toLowerCase();
    e.target.closest('.sz-field').querySelectorAll('.rk-tpl-p').forEach((l) => { l.hidden = Boolean(q) && !l.dataset.title.includes(q); }); });
  document.addEventListener('change', (e) => { const b = e.target; if (b.matches?.('[data-tpl-all]')) { b.closest('table').querySelectorAll('.rk-tpl-p:not([hidden]) input').forEach((i) => { i.checked = b.checked; }); return; }
    if (b.matches?.('.rk-tpl-p input')) { const t = b.closest('table'); const all = [...t.querySelectorAll('.rk-tpl-p input')]; const h = t.querySelector('[data-tpl-all]'); h.checked = all.every((i) => i.checked); h.indeterminate = !h.checked && all.some((i) => i.checked); } });
})();

// Чат: «Вид по умолчанию» — сбросить размеры и раскрытие блоков в деталях заказа (разбор 9)
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-sc-reset]')) return;
  try { Object.keys(localStorage).filter((k) => k === 'sz-case-h' || k === 'sz-case-open' || k.startsWith('reset:w-side') || k === 'reset:w-list' || k.startsWith('reset:acc:')).forEach((k) => localStorage.removeItem(k)); } catch {}
  // разбор 10: без перезагрузки — плавно возвращаем ширину, высоту окна поддержки и раскрытие блоков
  const sc = document.querySelector('.sc'); sc?.classList.add('is-resetting');
  const root = document.documentElement; root.style.removeProperty('--sc-side-w'); root.style.removeProperty('--sc-side-w-d'); root.style.removeProperty('--sc-list-w'); sc?.style.removeProperty('--sc-side-w'); sc?.style.removeProperty('--sc-side-w-d');
  document.querySelectorAll('.sc-side [data-case-list]').forEach((l) => l.style.removeProperty('--case-h'));
  document.querySelectorAll('.sc-side details[data-case]').forEach((d) => { d.open = true; delete d.dataset.aligned; d._prev = null; const b = d.querySelector('[data-case-align]'); if (b) { b.classList.remove('is-on'); if (b.dataset.tip0) b.dataset.tip = b.dataset.tip0; } });
  document.querySelectorAll('.sc-side details[data-keep]').forEach((d) => { if (d.dataset.def) d.open = d.dataset.def === '1'; });
  document.querySelector('.sc-side')?.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => sc?.classList.remove('is-resetting'), 400);
});

// Разбор 10: маячок «поддержка написала» гаснет, как только сообщение поддержки видно на экране (окно раскрыто)
(() => {
  const seen = (box) => {
    box.querySelectorAll('.case-new').forEach((d) => { d.classList.add('is-gone'); setTimeout(() => d.remove(), 250); });
    // гасим маячок только у того чата, чьё окно спора видно (а не у «активного» — при переключении он уже другой)
    const id = box.closest('.sc')?.querySelector('.sc-conv')?.dataset.slChat; if (!id || document.querySelector('.sc-switching')) return;
    document.querySelectorAll(`.sc-dlg[href$="/${CSS.escape(id)}"] .sc-ava-disp.has-new`).forEach((x) => { x.classList.remove('has-new'); x.dataset.tip = 'Заказ в споре'; });
  };
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return; const box = e.target.closest('details[data-case]');
    if (box?.open) { io.unobserve(e.target); seen(box); }
  }), { threshold: 0.6 }) : null;
  // разбор 18: маячок гаснет, только когда мышка зашла в фиолетовое окно поддержки по спору (окно раскрыто);
  // на телефоне мышки нет — там по-прежнему гаснет, когда сообщение видно на экране
  const touch = matchMedia('(hover: none)').matches;
  const hook = () => document.querySelectorAll('.sc-side details[data-case]').forEach((box) => {
    if (box.dataset.seenOk || !box.querySelector('.case-new')) return; box.dataset.seenOk = '1';
    if (!touch) { const on = () => { if (box.open && box.querySelector('.case-new')) seen(box); }; box.addEventListener('pointerenter', on); box.addEventListener('pointermove', on, { once: true }); return; }
    const m = box.querySelector('.case-m:not(.is-me)');
    if (m && io) io.observe(m); else if (box.open) seen(box);
    box.addEventListener('toggle', () => { if (box.open && m && io) { io.unobserve(m); io.observe(m); } });
  });
  let q = 0; hook(); new MutationObserver(() => { if (!q) q = requestAnimationFrame(() => { q = 0; hook(); }); }).observe(document.body, { childList: true, subtree: true });
})();

// Разбор 10: «Мои рекламы» — поиск по товару и фильтр по статусу без перезагрузки
(() => {
  const run = (box) => {
    const q = (box.querySelector('[data-rk-find]')?.value || '').trim().toLowerCase();
    const st = box.querySelector('[data-rk-st].is-on')?.dataset.rkSt || '';
    const card = box.nextElementSibling; let n = 0;
    const per = 20; const pg = box._pg || 1;
    card?.querySelectorAll('[data-rk-row]').forEach((tr) => { const ok = (!st || tr.dataset.rkRow === st) && (!q || tr.dataset.title.includes(q)); if (ok) n += 1; tr.hidden = !ok || n <= (pg - 1) * per || n > pg * per; });
    const none = card?.querySelector('[data-rk-none]'); if (none) none.hidden = n > 0;
    // разбор 18: страницы внизу справа
    let nav = card?.nextElementSibling; if (!nav?.matches?.('[data-rk-pages]')) { nav = document.createElement('div'); nav.className = 'sz-pager'; nav.dataset.rkPages = ''; card?.after(nav); }
    const pages = Math.ceil(n / per); nav.hidden = pages < 2;
    nav.innerHTML = pages < 2 ? '' : Array.from({ length: pages }, (_, i) => `<button type="button" class="sz-pg ${i + 1 === pg ? 'is-on' : ''}" data-rk-pg="${i + 1}">${i + 1}</button>`).join('');
    nav.onclick = (e) => { const b = e.target.closest('[data-rk-pg]'); if (!b) return; box._pg = +b.dataset.rkPg; run(box); card.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  };
  document.querySelectorAll('[data-rk-flt]').forEach(run);
  document.addEventListener('input', (e) => { const i = e.target.closest?.('[data-rk-find]'); if (i) { const bx = i.closest('[data-rk-flt]'); bx._pg = 1; run(bx); } });
  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-rk-st]'); if (!b) return; const box = b.closest('[data-rk-flt]'); box.querySelectorAll('[data-rk-st]').forEach((x) => x.classList.toggle('is-on', x === b)); box._pg = 1; run(box); });
})();

// разбор 03.12: чат поддержки — тема → подтема; в начало сообщения ставится путь «Тема › Подтема», его видит поддержка в админке
(() => {
  const fill = (wrap, path, text = '') => { const ta = wrap.closest('.sc-conv')?.querySelector('textarea[name="body"]'); if (!ta) return;
    const rest = ta.value.replace(/^Тема: [^\n]*\n?/, ''); ta.value = `Тема: ${path}\n${rest || text || ''}`; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.dispatchEvent(new Event('input', { bubbles: true })); };
  const back = (w) => { w.querySelector('[data-tp-grid]').hidden = false; w.querySelector('[data-tp-sub]').hidden = true; w.querySelector('[data-tp-back]').hidden = true; w.querySelector('[data-tp-title]').textContent = 'Выберите тему, так обращение попадёт к нужному сотруднику'; };
  document.addEventListener('click', (e) => {
    const w = e.target.closest?.('[data-topics]'); if (!w) return;
    if (e.target.closest('[data-tp-back]')) { back(w); return; }
    const s2 = e.target.closest('.sc-tp-s'); if (s2) { w.querySelectorAll('.sc-tp-s').forEach((x) => x.classList.toggle('is-on', x === s2)); fill(w, s2.dataset.path, s2.dataset.text); return; }
    const t = e.target.closest('[data-tp]'); if (!t) return;
    let sub = []; try { sub = JSON.parse(t.dataset.sub || '[]'); } catch {}
    if (!sub.length) { fill(w, t.dataset.tp, t.dataset.text); return; }
    const box = w.querySelector('[data-tp-sub]'); box.textContent = '';
    sub.forEach((x) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'sc-tp-s'; b.dataset.path = `${t.dataset.tp} › ${x}`; b.dataset.text = t.dataset.text || ''; const sp = document.createElement('span'); sp.textContent = x; b.append(sp); box.append(b); });
    w.querySelector('[data-tp-grid]').hidden = true; box.hidden = false; w.querySelector('[data-tp-back]').hidden = false; w.querySelector('[data-tp-title]').textContent = t.dataset.tp;
  });
  // разбор 22: ушёл в чат покупателя за номером заказа и вернулся — выбранная тема и начатый текст на месте
  const KEY = 'reset:sup-draft'; const get = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const put = (v) => { try { sessionStorage.setItem(KEY, JSON.stringify({ ...get(), ...v })); } catch {} };
  document.addEventListener('click', (e) => { const w = e.target.closest?.('[data-topics]'); if (!w) return;
    if (e.target.closest('[data-tp-back]')) put({ tp: '', path: '' }); else { const s2 = e.target.closest('.sc-tp-s'); const t = e.target.closest('[data-tp]'); if (s2) put({ path: s2.dataset.path }); else if (t) put({ tp: t.dataset.tp, path: '' }); } });
  document.addEventListener('input', (e) => { if (e.target.matches?.('[data-sl-chat="support"] textarea[name="body"]')) put({ text: e.target.value }); });
  document.addEventListener('submit', (e) => { if (e.target.closest?.('[data-sl-chat="support"]')) put({ tp: '', path: '', text: '' }); }, true);
  new MutationObserver(() => {
    const w = document.querySelector('[data-topics]:not([data-tp-ok])'); if (!w) return; w.dataset.tpOk = '1'; const d = get();
    const ta = w.closest('.sc-conv')?.querySelector('textarea[name="body"]'); if (ta && d.text && !ta.value) { ta.value = d.text; ta.dispatchEvent(new Event('input', { bubbles: true })); }
    if (d.tp) { const t = [...w.querySelectorAll('[data-tp]')].find((x) => x.dataset.tp === d.tp); if (t) { let sub = []; try { sub = JSON.parse(t.dataset.sub || '[]'); } catch {}
      if (sub.length) { t.click(); if (d.path) { w.querySelectorAll('.sc-tp-s').forEach((x) => x.classList.toggle('is-on', x.dataset.path === d.path)); put({ path: d.path }); } } } }
  }).observe(document.documentElement, { childList: true, subtree: true });
})();

// Разбор 18: графики дашборда — линия или столбики; выбор запоминается для каждого графика
(() => {
  const KEY = 'reset:ch-kind';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  // разбор 19: один общий переключатель для всех графиков
  const apply = () => { const k = load().all || 'line'; document.querySelectorAll('.ch-card[data-chart]').forEach((c) => c.classList.toggle('is-bars', k === 'bar')); document.querySelectorAll('[data-ch-kind]').forEach((b) => b.classList.toggle('is-on', b.dataset.chKind === k)); };
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-ch-kind]'); if (!b) return; try { localStorage.setItem(KEY, JSON.stringify({ all: b.dataset.chKind })); } catch {} apply(); });
  new MutationObserver(() => { if (document.querySelector('.ch-card[data-chart]:not([data-kind-ok])')) { document.querySelectorAll('.ch-card[data-chart]').forEach((c) => { c.dataset.kindOk = '1'; }); apply(); } }).observe(document.documentElement, { childList: true, subtree: true });
  apply();
})();

// Разбор 18: календарь периода (дашборд и др.) — два месяца, клик «с», клик «по», быстрые периоды, «Применить»
(() => {
  const M = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const W = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const k = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  const p = (s) => new Date(`${s}T00:00:00Z`);
  const todayK = () => k(new Date(Date.now() + 3 * 3600_000));
  function draw(cal) {
    const pop = cal.querySelector('[data-cal-pop]'); const st = cal._st; const today = todayK();
    const month = (y, m) => {
      const first = new Date(Date.UTC(y, m, 1)); const pad = (first.getUTCDay() + 6) % 7; const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      let cells = ''; for (let i = 0; i < pad; i += 1) cells += '<span></span>';
      for (let d = 1; d <= n; d += 1) {
        const key = k(new Date(Date.UTC(y, m, d))); const a = st.a; const b = st.b || st.a;
        const lo = a < b ? a : b; const hi = a < b ? b : a;
        const cls = [key === today ? 'is-today' : '', key > today ? 'is-future' : '', key >= lo && key <= hi ? 'is-in' : '', key === lo ? 'is-a' : '', key === hi ? 'is-b' : ''].join(' ');
        cells += `<button type="button" class="${cls}" data-d="${key}" ${key > today ? 'disabled' : ''}>${d}</button>`;
      }
      return `<div class="sz-cal-m"><b>${M[m]} ${y}</b><div class="sz-cal-w">${W.map((w) => `<i>${w}</i>`).join('')}</div><div class="sz-cal-g">${cells}</div></div>`;
    };
    const y = st.y; const m = st.m; const ny = m === 11 ? y + 1 : y; const nm = (m + 1) % 12;
    const preset = [['Сегодня', 0], ['7 дней', 6], ['30 дней', 29], ['3 месяца', 90], ['Год', 364]];
    pop.innerHTML = `<div class="sz-cal-top"><button type="button" class="sz-ibtn" data-cal-nav="-1" aria-label="Раньше"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button><span>${st.b ? 'Выберите начало, затем конец периода' : 'Теперь выберите конец периода'}</span><button type="button" class="sz-ibtn" data-cal-nav="1" aria-label="Позже"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button></div>
      <div class="sz-cal-ms">${month(y, m)}${month(ny, nm)}</div>
      <div class="sz-cal-foot"><div class="sz-cal-pre">${preset.map(([t, n]) => `<button type="button" data-cal-pre="${n}">${t}</button>`).join('')}</div><button type="button" class="sz-btn sz-btn-main" data-cal-go ${st.b ? '' : 'disabled'}>Применить</button></div>`;
  }
  document.addEventListener('toggle', (e) => {
    const cal = e.target; if (!cal.matches?.('[data-cal]') || !cal.open) return;
    const b = p(cal.dataset.to); const shown = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() - 1, 1));
    cal._st = { a: cal.dataset.from, b: cal.dataset.to, y: shown.getUTCFullYear(), m: shown.getUTCMonth() }; draw(cal);
  }, true);
  document.addEventListener('click', (e) => {
    const cal = e.target.closest('[data-cal]'); if (!cal) { document.querySelectorAll('[data-cal][open]').forEach((c) => { c.open = false; }); return; }
    const st = cal._st; if (!st) return;
    const d = e.target.closest('[data-d]'); const nav = e.target.closest('[data-cal-nav]'); const pre = e.target.closest('[data-cal-pre]'); const go = e.target.closest('[data-cal-go]');
    if (d) { if (!st.a || st.b) { st.a = d.dataset.d; st.b = null; } else { st.b = d.dataset.d; if (st.b < st.a) [st.a, st.b] = [st.b, st.a]; } draw(cal); }
    else if (nav) { const t = new Date(Date.UTC(st.y, st.m + Number(nav.dataset.calNav), 1)); st.y = t.getUTCFullYear(); st.m = t.getUTCMonth(); draw(cal); }
    else if (pre) { const t = p(todayK()); st.b = k(t); st.a = k(new Date(t.getTime() - Number(pre.dataset.calPre) * 86_400_000)); draw(cal); }
    else if (go && st.a && st.b) { const u = new URL(cal.dataset.base, location.href); ['period', 'month', 'from', 'to', 'page'].forEach((x) => u.searchParams.delete(x)); u.searchParams.set('from', st.a); u.searchParams.set('to', st.b); cal.open = false; const a = document.createElement('a'); a.href = u.pathname + u.search; document.body.append(a); a.click(); a.remove(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('[data-cal][open]').forEach((c) => { c.open = false; }); });
})();

// Разбор 22: в чате поддержки номер заказа (№ 271164603) копируется одним кликом
(() => {
  const RE = /№\s?(\d{6,12})/g;
  const wrap = (root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (/№\s?\d{6,12}/.test(n.nodeValue) && !n.parentElement.closest('[data-copy], textarea, a, button') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const list = []; while (w.nextNode()) list.push(w.currentNode);
    list.forEach((n) => { RE.lastIndex = 0; const frag = document.createDocumentFragment(); let last = 0; const s = n.nodeValue; let m;
      while ((m = RE.exec(s))) { frag.append(s.slice(last, m.index)); const b = document.createElement('span'); b.className = 'sc-ordno'; b.dataset.copy = m[1]; b.dataset.tip = 'Скопировать номер'; b.textContent = m[0]; frag.append(b); last = m.index + m[0].length; }
      frag.append(s.slice(last)); n.replaceWith(frag); });
  };
  const run = () => document.querySelectorAll('[data-sl-chat="support"] [data-chat-body], .case-list, .ad-chat') /* разбор 22: и в чатах админки */.forEach((b) => { RE.lastIndex = 0; wrap(b); });
  new MutationObserver(() => { clearTimeout(run.t); run.t = setTimeout(run, 60); }).observe(document.documentElement, { childList: true, subtree: true });
  run();
})();

// Разбор 22: поле ввода в «Поддержке по спору» растёт вверх — общая высота окна не меняется
document.addEventListener('input', (e) => {
  const ta = e.target.closest?.('.case-form textarea'); if (!ta) return; const box = ta.closest('.case-box, details.case-fold'); if (!box) return;
  const list = box.querySelector('.case-list'); const atEnd = list && list.scrollTop >= -2; // список перевёрнут: 0 — внизу
  // разбор 23: сколько поле выросло от одной строки — ровно на столько уменьшаем список, низ окна остаётся вровень с полем чата
  if (!ta._h0) { const h = ta.style.height; ta.style.height = ''; ta._h0 = ta.offsetHeight || 38; ta.style.height = h; }
  // разбор 23 (вставка): считаем сразу, в том же событии, и возвращаем прокрутку панели — иначе браузер успевает сдвинуть «Детали заказа» к курсору
  const side = box.closest('.sc-side'); const st = side ? (side._st ?? side.scrollTop) : 0;
  const fix = () => { box.style.setProperty('--ta-extra', `${Math.max(0, ta.offsetHeight - ta._h0)}px`); if (list && atEnd) list.scrollTop = 0; if (side && side.scrollTop !== st) side.scrollTop = st; };
  fix(); requestAnimationFrame(() => { fix(); if (side) side._st = null; });
});
document.addEventListener('beforeinput', (e) => { const ta = e.target.closest?.('.case-form textarea'); const side = ta?.closest('.sc-side'); if (side) side._st = side.scrollTop; });
document.addEventListener('submit', (e) => { const box = e.target.closest?.('.case-box, details.case-fold'); if (box) setTimeout(() => box.style.setProperty('--ta-extra', '0px'), 50); }, true);

// Разбор 24–26: индикаторы диалога (зелёные весы «спор решён», фиолетовая точка «поддержка написала», счётчик непрочитанных)
// гаснут один раз — при открытии чата: через секунду плавно тают за 0,6 с. Больше не возвращаются, даже если список пришёл
// из заранее загруженной страницы (она скачана при наведении, до того как сервер отметил чат прочитанным).
(() => {
  const KEY = 'reset:dlg-seen'; const TTL = 10 * 60_000;
  const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const save = (m) => { try { sessionStorage.setItem(KEY, JSON.stringify(m)); } catch {} };
  const sig = (a) => a.querySelector('time')?.textContent.trim() || ''; // время последнего сообщения: изменилось — значит, пришло новое
  const fade = (a) => {
    const z = a.querySelector('.sc-ava-disp.is-closed:not(.is-fading)');
    if (z) { z.classList.add('is-fading'); setTimeout(() => { z.classList.add('is-gone'); setTimeout(() => z.remove(), 650); }, 1000); }
    const d = a.querySelector('.sc-ava-disp.has-new:not(.is-dot-fading)');
    if (d) { d.classList.add('is-dot-fading'); setTimeout(() => d.classList.add('is-dot-gone'), 1000); setTimeout(() => d.classList.remove('has-new', 'is-dot-fading', 'is-dot-gone'), 1700); }
    const n = a.querySelector('.sc-last-row .sz-n:not(.is-fading)');
    if (n) { n.classList.add('is-fading'); setTimeout(() => { n.classList.add('is-gone'); a.classList.remove('is-unread'); menuDec(); setTimeout(() => n.remove(), 220); }, 250); } // разбор 29/30: цифра в диалоге и в меню «Чаты» тают одновременно, за 0,2 с // разбор 27: счётчик — быстро, как в Telegram
  };
  // разбор 28: цифра у «Чаты» в меню — это число диалогов с непрочитанными; прочитали диалог — минус один, в тот же момент
  const menuDec = () => { const m = document.querySelector('.sz-link[href="/seller/chats"] .sz-n:not(.is-gone)'); if (!m) return; const v = (parseInt(m.textContent, 10) || 0) - 1; if (v > 0) m.textContent = v; else { m.classList.add('is-fading'); void m.offsetWidth; m.classList.add('is-gone'); setTimeout(() => m.remove(), 220); } };
  const strip = (a) => { a.querySelector('.sc-ava-disp.is-closed')?.remove(); a.querySelector('.sc-ava-disp.has-new')?.classList.remove('has-new'); const c = a.querySelector('.sc-last-row .sz-n'); if (c) { c.remove(); menuDec(); } a.classList.remove('is-unread'); };
  const run = () => {
    const dl = document.querySelectorAll('a.sc-dlg[href]'); if (!dl.length) return;
    const m = load(); const t = Date.now(); let ch = false;
    dl.forEach((a) => {
      const h = a.getAttribute('href'); if (a.classList.contains('sc-pin')) return;
      if (a.classList.contains('is-on')) { if (a.dataset.seenDone) return; a.dataset.seenDone = '1'; const r = m[h]; if (r && r.s === sig(a) && t - r.t > 2500 && t - r.t < TTL) strip(a); else fade(a); m[h] = { t, s: sig(a) }; ch = true; return; }
      const r = m[h]; if (r && t - r.t < TTL && r.s === sig(a)) strip(a);
    });
    Object.keys(m).forEach((k) => { if (t - m[k].t > TTL) { delete m[k]; ch = true; } });
    if (ch) save(m);
  };
  new MutationObserver(run) /* сразу, до отрисовки — без мигания */.observe(document.documentElement, { childList: true, subtree: true });
  run();
})();
