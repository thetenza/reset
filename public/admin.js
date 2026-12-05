// Админка RESET: поведение поверх seller.js (меню, модалки, переходы без перезагрузки уже там).
(() => {
  const $ = (s, r = document) => r.querySelector(s); const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function toast(text, ok = true) {
    const t = $('[data-toast]'); if (!t) return;
    t.innerHTML = `<span class="sz-toast-t">${esc(text)}</span><i class="sz-toast-bar"></i>`;
    t.className = `sz-toast ${ok ? '' : 'is-warn'}`; t.style.setProperty('--d', '2600ms'); t.hidden = false;
    t.onanimationend = (e) => { if (e.target.classList.contains('sz-toast-bar')) t.hidden = true; };
  }
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }).then((r) => r.json()).catch(() => ({ ok: false, error: 'Нет связи с сервером. Попробуйте ещё раз.' }));

  // ---- Настройки: сохраняются сразу ----
  const setTimers = new Map();
  function saveSet(el) {
    const value = el.type === 'checkbox' ? el.checked : el.value;
    post('/admin/settings/set', { key: el.dataset.set, value }).then((r) => {
      if (r.ok) { toast('Сохранено'); el.closest('.ad-set, .ad-flag')?.querySelector('.ad-badge:not(.is-on)')?.classList.add('is-ch'); }
      else { toast(r.error || 'Не сохранилось', false); if (el.type === 'checkbox') el.checked = !el.checked; }
    });
  }
  // Закреплённые подсказки: строки «слово = /c/раздел» собираются из полей, человек слэшей не видит
  function savePinned(box) {
    const value = [...box.querySelectorAll('.ad-pin-row')].map((r) => { const l = r.querySelector('[data-pin-l]').value.trim(); const h = r.querySelector('[data-pin-h]').value; return l ? (h ? `${l} = ${h}` : l) : ''; }).filter(Boolean).join('\n');
    post('/admin/settings/set', { key: box.dataset.pinned, value }).then((r) => toast(r.ok ? 'Сохранено' : r.error || 'Не сохранилось', r.ok));
  }
  const pinTimers = new Map();
  const pinLater = (el) => { const box = el.closest('[data-pinned]'); if (!box) return; clearTimeout(pinTimers.get(box)); pinTimers.set(box, setTimeout(() => savePinned(box), 700)); };
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.closest?.('[data-pinned]')) pinLater(el);
    if (el.matches('[data-set]')) { clearTimeout(setTimers.get(el)); saveSet(el); }
    if (el.matches('[data-refund-kind]')) setTimeout(() => refCalc(el.closest('[data-refund]')), 0);
    if (el.matches('[data-refund-kind]')) { const box = el.closest('form'); const amt = box && $('[data-refund-amt]', box); if (amt) { amt.hidden = el.value !== 'part'; const i = $('input', amt); if (i) { i.required = el.value === 'part'; if (!amt.hidden) i.focus(); } } }
    if (el.matches('[data-img-file]')) loadImg(el);
  });
  // Возврат: сумма ↔ процент и расчёт «кто сколько» (разбор 11.31)
  const rubF = (v) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Math.round(v * 100) / 100)} ₽`;
  function refCalc(f, from) {
    if (!f) return; const T = Number(f.dataset.total); const fee = Number(f.dataset.fee) || 0; const psp = Number(f.dataset.psp) || 0;
    const part = f.querySelector('[data-refund-kind][value="part"]')?.checked; const sum = f.querySelector('[data-ref-sum]'); const pct = f.querySelector('[data-ref-pct]');
    const num = (x) => Number(String(x.value).replace(',', '.').replace(/\s/g, ''));
    if (part && from === 'pct' && num(pct) > 0) sum.value = String(Math.min(T, Math.round(T * num(pct)) / 100)).replace('.', ',');
    if (part && from === 'sum' && num(sum) > 0) pct.value = String(Math.round((num(sum) / T) * 1000) / 10).replace('.', ',');
    const a = part ? Math.min(T, Math.max(0, num(sum) || 0)) : T;
    const o = (k, v) => { const b = f.querySelector(`[data-o="${k}"]`); if (b) b.textContent = v; };
    o('buyer', rubF(a)); o('seller', rubF(a * (100 - fee) / 100)); o('fee', rubF(a * fee / 100)); o('psp', `≈ ${rubF(a * psp / 100)}`);
  }
  // Предпросмотр блока главной в рамке: высота по содержимому, тема как в админке
  const hOf = (d) => Math.ceil(d.getElementById("main")?.getBoundingClientRect().bottom || 480) + 24;
  function fitFrame(f) { try { const d = f.contentDocument; if (!d?.body) return; const th = document.documentElement.dataset.theme; if (th) d.documentElement.dataset.theme = th; else delete d.documentElement.dataset.theme; f.style.height = `${hOf(d)}px`; if (!f.dataset.ro) { f.dataset.ro = '1'; new ResizeObserver(() => { f.style.height = `${hOf(d)}px`; }).observe(d.body); } } catch {} }
  document.addEventListener('load', (e) => { if (e.target.matches?.('[data-sc-frame]')) fitFrame(e.target); }, true);
  new MutationObserver(() => $$('[data-sc-frame]').forEach((f) => { if (f.contentDocument?.readyState === 'complete') fitFrame(f); })).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  document.addEventListener('click', (e) => { const q = e.target.closest?.('[data-ref-quick]'); if (!q) return; const f = q.closest('[data-refund]'); const pct = f.querySelector('[data-ref-pct]'); pct.value = q.dataset.refQuick; refCalc(f, 'pct'); });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.matches('[data-ref-sum]')) refCalc(el.closest('[data-refund]'), 'sum');
    if (el.matches('[data-ref-pct]')) refCalc(el.closest('[data-refund]'), 'pct');
    if (el.matches('[data-pin-l]')) pinLater(el);
    if (el.matches('[data-set]') && el.type !== 'checkbox' && el.tagName !== 'SELECT') { clearTimeout(setTimers.get(el)); setTimers.set(el, setTimeout(() => saveSet(el), 900)); }
    if (el.matches('[data-grow]')) grow(el);
    if (el.matches('[data-slash]')) slash(el);
  });

  // ---- Поле ввода растёт по тексту, чат прокручен вниз ----
  function grow(ta) { ta.style.height = 'auto'; if (!ta.value) return; ta.style.height = `${Math.min(ta.scrollHeight + 2, 260)}px`; }
  function settle() {
    const tp = $('[data-topup-prev] [data-topup]');
    if (tp && !tp.dataset.init) { tp.dataset.init = '1'; const sc = document.createElement('script'); sc.src = `/static/topup.js?t=${Date.now()}`; document.body.append(sc); }
    $$('[data-ad-scroll]').forEach((c) => { if (!c.dataset.done) { c.dataset.done = '1'; c.scrollTop = c.scrollHeight; } });
    $$('[data-grow]').forEach((t) => { if (t.value) grow(t); });
  }
  new MutationObserver(settle).observe(document.body, { childList: true, subtree: true });
  settle();

  // ---- Шаблоны ответов: кнопка и «/» ----
  const pop = (form) => form && $('[data-tpl-pop]', form);
  function showTpl(form, q = '') {
    const p = pop(form); if (!p) return;
    let first = null;
    $$('[data-tpl]', p).forEach((b) => { const hit = !q || b.dataset.tplK.includes(q) || b.dataset.tpl.toLowerCase().includes(q); b.hidden = !hit; b.classList.remove('is-on'); if (hit && !first) first = b; });
    first?.classList.add('is-on'); p.hidden = !first && !!q;
  }
  const hideTpl = (form) => { const p = pop(form); if (p) p.hidden = true; };
  function slash(ta) {
    const form = ta.closest('form'); const m = ta.value.match(/(?:^|\s)\/([^\s/]*)$/);
    if (m) showTpl(form, m[1].toLowerCase()); else hideTpl(form);
  }
  function useTpl(btn) {
    const form = btn.closest('form'); const ta = $('textarea', form); const text = btn.dataset.tpl;
    ta.value = /(?:^|\s)\/[^\s/]*$/.test(ta.value) ? ta.value.replace(/\/[^\s/]*$/, text) : (ta.value ? `${ta.value.trimEnd()}\n${text}` : text);
    hideTpl(form); grow(ta); ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length;
  }
  document.addEventListener('click', (e) => {
    const t = e.target;
    const tb = t.closest('[data-tpl-btn]');
    if (tb) { const f = tb.closest('form'); const p = pop(f); if (p.hidden) showTpl(f); else hideTpl(f); return; }
    const tp = t.closest('[data-tpl]'); if (tp) { useTpl(tp); return; }
    if (!t.closest('[data-tpl-pop]')) $$('[data-tpl-pop]').forEach((p) => { p.hidden = true; });
    const tt = t.closest('[data-topup-prev] .ttab, [data-topup-pick]');
    if (tt) { const names = ($('[data-topup-prev]')?.dataset.names || '').split('|'); pickTopup(tt.dataset.topupPick || names[Number(tt.dataset.tab)]); }
    const fl = t.closest('[data-fill]'); if (fl) { const ta = fl.closest('form')?.querySelector('[data-fill-to]'); if (ta) { ta.value = fl.hasAttribute('data-fill-one') || !ta.value ? fl.dataset.fill : `${ta.value.trimEnd()}\n${fl.dataset.fill}`; grow(ta); ta.focus(); fl.parentNode.querySelectorAll('[data-fill]').forEach((b) => b.classList.toggle('is-on', b === fl)); } return; }
    const imp = t.closest('[data-import]'); if (imp) { importFile(imp.dataset.import); return; }
    const ra = t.closest('[data-reg-add]'); if (ra) { const f = ra.closest('form'); const tpl = f.querySelector('[data-reg-tpl]'); f.querySelector('[data-regs]').append(tpl.content.cloneNode(true)); return; }
    const rd = t.closest('[data-reg-del]'); if (rd) { rd.closest('[data-reg]').remove(); return; }
    const ba = t.closest('[data-ban-add]'); if (ba) { banAdd(ba); return; }
    const bm = t.closest('[data-ban-move]'); if (bm) { banMove(bm); return; }
    const bd = t.closest('[data-ban-del]'); if (bd) { const f = bd.closest('form'); bd.closest('[data-ban]').remove(); banNumbers(f); }
  });
  document.addEventListener('keydown', (e) => {
    const ta = e.target;
    if (!(ta instanceof HTMLTextAreaElement)) return;
    const form = ta.closest('form'); const p = pop(form);
    if (p && !p.hidden) {
      const items = $$('[data-tpl]:not([hidden])', p); const i = items.findIndex((b) => b.classList.contains('is-on'));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[i]?.classList.remove('is-on'); const n = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]; n?.classList.add('is-on'); n?.scrollIntoView({ block: 'nearest' }); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && items[i]) { e.preventDefault(); useTpl(items[i]); return; }
      if (e.key === 'Escape') { e.preventDefault(); hideTpl(form); return; }
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && form) { e.preventDefault(); if (ta.value.trim()) form.requestSubmit(); }
  });

  // ---- Пополнение на главной: вкладка в предпросмотре открывает её настройки ----
  function pickTopup(name) {
    $$('[data-topup-card]').forEach((c) => c.classList.toggle('is-on', c.dataset.topupCard === name));
    $$('[data-topup-pick]').forEach((c) => c.classList.toggle('is-on', c.dataset.topupPick === name));
  }
  document.addEventListener('submit', (e) => { if (e.target.closest('[data-topup-prev]')) e.preventDefault(); }, true);
  // Быстрые суммы пополнения: чипы вместо списка через запятую
  const amtSync = (box) => { box.querySelector('input[type=hidden]').value = [...box.querySelectorAll('[data-amt]')].map((b) => b.dataset.amt).join(', '); };
  const amtAdd = (inp) => {
    const v = parseInt(inp.value.replace(/\D/g, ''), 10); inp.value = ''; if (!v) return;
    const box = inp.closest('[data-amts]'); if (box.querySelector(`[data-amt="${v}"]`)) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ad-amt'; b.dataset.amt = v; b.setAttribute('aria-label', `Убрать ${v} ₽`);
    b.append(`${v} ₽`); const i = document.createElement('i'); i.textContent = '×'; i.setAttribute('aria-hidden', 'true'); b.append(i);
    const after = [...box.querySelectorAll('[data-amt]')].find((x) => Number(x.dataset.amt) > v); box.insertBefore(b, after || inp); amtSync(box);
  };
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-amt]'); if (!b) return; const box = b.closest('[data-amts]'); b.remove(); amtSync(box); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-amt-add]')) { e.preventDefault(); amtAdd(e.target); } });
  document.addEventListener('focusout', (e) => { if (e.target.matches('[data-amt-add]') && e.target.value) amtAdd(e.target); });
  document.addEventListener('input', (e) => {
    const el = e.target; if (!el.matches('[data-topup-name]')) return;
    const card = el.closest('[data-topup-card]'); const names = ($('[data-topup-prev]')?.dataset.names || '').split('|');
    const i = names.indexOf(card.dataset.topupCard); const b = $$('[data-topup-prev] .ttab-txt b')[i]; if (b) b.textContent = el.value;
  });

  // ---- Загрузка из файла (категории, настройки): сначала показываем, что изменится ----
  function openModal(inner) {
    const m = $('[data-modal]'); const b = $('[data-modal-body]'); if (!m || !b) return;
    b.innerHTML = inner; m.hidden = false; document.body.classList.add('modal-open');
  }
  const closeModal = () => { const m = $('[data-modal]'); if (m) m.hidden = true; document.body.classList.remove('modal-open'); };
  function importFile(url) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      let data; try { data = JSON.parse(await f.text()); } catch { toast('Файл не читается. Нужен .json, скачанный отсюда же.', false); return; }
      const r = await post(url, data);
      if (!r.ok && !r.preview) { toast(r.error || 'Файл не подошёл', false); return; }
      const s = r.sum || {}; const KIND = { new: 'Новая', change: 'Изменится' };
      const rows = (r.items || []).map((x) => `<li><span>${esc(KIND[x.kind] || '')}</span><b>${esc(x.name)}</b> <small class="sz-muted">${esc(x.slug)}${x.diff?.length ? ` · ${esc(x.diff.join(', '))}` : ''}</small></li>`).join('');
      const errs = (r.errors || []).map((x) => `<li>${esc(x)}</li>`).join('');
      const nothing = !(s.new || s.change);
      openModal(`<h2 class="sz-h2">Что изменится</h2>
        <p class="sz-muted">${s.new != null ? `Новых: <b>${s.new}</b> · ` : ''}Изменится: <b>${s.change || 0}</b> · Без изменений: ${s.same || 0}</p>
        ${errs ? `<div class="ad-warn"><b>Ошибки в файле — исправьте и загрузите снова:</b><ul>${errs}</ul></div>` : ''}
        ${rows ? `<ul class="ad-list ad-imp">${rows}</ul>` : ''}
        <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-line" data-modal-close>Отмена</button>
        ${errs || nothing ? '' : '<button type="button" class="sz-btn sz-btn-main" data-imp-apply>Применить</button>'}</div>`);
      $('[data-imp-apply]')?.addEventListener('click', async (ev) => {
        ev.target.disabled = true;
        const a = await post(`${url}?apply=1`, data);
        if (a.ok) { closeModal(); location.href = `${location.pathname}${location.search}${location.search ? '&' : '?'}ok=imported`; } else { ev.target.disabled = false; toast(a.error || 'Не получилось', false); }
      });
    };
    inp.click();
  }

  // ---- Баннеры главной ----
  function banNumbers(form) {
    const list = $$('[data-ban]', form);
    list.forEach((b, i) => { const n = $('.ad-ban-n b', b); if (n) n.textContent = `Баннер ${i + 1}`; $$('[name]', b).forEach((el) => { el.name = el.name.replace(/^b\d+_/, `b${i}_`); }); });
    const add = $('[data-ban-add]', form); if (add) add.disabled = list.length >= 6;
  }
  function banAdd(btn) {
    const form = btn.closest('form'); const tpl = $('[data-ban-tpl]', form); const box = $('[data-bans]', form);
    if (!tpl || $$('[data-ban]', form).length >= 6) return;
    box.append(tpl.content.cloneNode(true)); banNumbers(form);
  }
  // Разбор 11.47: баннеры можно перетаскивать мышкой за ⠿
  let dragBan = null;
  document.addEventListener('mousedown', (e) => { const h = e.target.closest?.('.ad-drag'); const b = h?.closest('[data-ban]'); if (b) b.draggable = true; });
  document.addEventListener('dragstart', (e) => { const b = e.target.closest?.('[data-ban]'); if (b?.draggable) { dragBan = b; b.classList.add('is-drag'); } });
  document.addEventListener('dragover', (e) => { if (!dragBan) return; const over = e.target.closest?.('[data-ban]'); if (!over || over === dragBan || over.parentElement !== dragBan.parentElement) return; e.preventDefault(); const r = over.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) over.before(dragBan); else over.after(dragBan); });
  document.addEventListener('dragend', () => { if (!dragBan) return; dragBan.classList.remove('is-drag'); dragBan.draggable = false; banNumbers(dragBan.closest('form')); dragBan = null; });
  function banMove(btn) {
    const b = btn.closest('[data-ban]'); const f = b.closest('form'); const d = Number(btn.dataset.banMove);
    const sib = d < 0 ? b.previousElementSibling : b.nextElementSibling; if (!sib?.matches('[data-ban]')) return;
    if (d < 0) sib.before(b); else sib.after(b); banNumbers(f);
  }
  function loadImg(inp) {
    const f = inp.files[0]; const box = inp.closest('[data-img]'); if (!f || !box) return;
    if (f.size > 8 * 1024 * 1024) { toast('Картинка больше 8 МБ', false); return; }
    const img = new Image(); const url = URL.createObjectURL(f);
    img.onload = () => {
      const max = box.classList.contains('ad-tu-ico') ? 128 : box.classList.contains('is-tile') ? 512 : box.classList.contains('is-cover') ? 900 : 1920; const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      const data = c.toDataURL(f.type === 'image/png' ? 'image/png' : 'image/webp', .88);
      $('input[type=hidden]', box).value = data; const pv = $('img', box); pv.src = data; pv.hidden = false;
      toast('Картинка выбрана. Не забудьте «Сохранить».');
    };
    img.onerror = () => toast('Не удалось открыть картинку', false);
    img.src = url;
  }
})();

// Выпадающий список-переход (data-go): выбрал пункт — открылась ссылка
document.addEventListener('change', (e) => { const s = e.target.closest?.('select[data-go]'); if (s && s.value) location.href = s.value; });

// Массовые действия: галочки в строках, панель «выбрано N»
(() => {
  const upd = (f) => { const n = f.querySelectorAll('[data-ab-one]:checked').length; const bar = f.querySelector('[data-ab-bar]'); if (!bar) return; bar.hidden = !n; bar.querySelector('[data-ab-n]').textContent = n; const all = f.querySelector('[data-ab-all]'); if (all) all.checked = n && n === f.querySelectorAll('[data-ab-one]').length; };
  document.addEventListener('click', (e) => { if (e.target.closest('.ad-chk')) e.stopPropagation(); }, true);
  document.addEventListener('change', (e) => {
    const f = e.target.closest('form[data-ab]'); if (!f) return;
    if (e.target.matches('[data-ab-all]')) f.querySelectorAll('[data-ab-one]').forEach((c) => { c.checked = e.target.checked; });
    if (e.target.matches('[data-ab-all], [data-ab-one]')) upd(f);
  });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-ab-clear]'); if (!b) return; const f = b.closest('form'); f.querySelectorAll('[data-ab-one], [data-ab-all]').forEach((c) => { c.checked = false; }); upd(f); });
})();

// Адрес категории из названия: «Ключи Steam» → «klyuchi-steam» (пока адрес не трогали руками)
(() => {
  const T = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
  const slug = (v) => v.toLowerCase().split('').map((c) => (c in T ? T[c] : c)).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  document.addEventListener('input', (e) => {
    if (e.target.matches('[data-slug-dst]')) { e.target.dataset.touched = '1'; return; }
    if (!e.target.matches('[data-slug-src]')) return;
    const dst = e.target.form?.querySelector('[data-slug-dst]'); if (dst && !dst.dataset.touched) dst.value = slug(e.target.value);
  });
})();
// Разбор 18: окна «Остановить/Вернуть рекламу» — быстрый выбор дней и живой итог
(() => {
  const upd = (box) => {
    const list = box.querySelector('[data-dp-list]'); if (!list) return;
    const on = [...list.querySelectorAll('input[name=days]')].filter((i) => i.checked);
    const sum = on.reduce((n, i) => n + (parseFloat(i.closest('label').querySelector('em').textContent.replace(/[^\d,.-]/g, '').replace(',', '.')) || 0), 0);
    const n = box.querySelector('[data-dp-n]'); if (n) n.textContent = on.length;
    const s = box.querySelector('[data-dp-s]'); if (s) { const sym = (list.querySelector('em')?.textContent || '').replace(/[\d\s,.  -]/g, ''); s.textContent = `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(sum)} ${sym}`.trim(); }
    const btn = box.closest('form')?.querySelector('.sz-form-foot .sz-btn:last-child'); if (btn) btn.disabled = !on.length;
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dp]'); if (!b) return;
    const box = b.closest('form'); const rows = [...box.querySelectorAll('.ad-dp-row')];
    rows.forEach((r) => { const i = r.querySelector('input'); const t = r.classList.contains('is-today'); i.checked = b.dataset.dp === 'all' || (b.dataset.dp === 'today' && t) || (b.dataset.dp === 'future' && !t); });
    upd(box);
  });
  document.addEventListener('change', (e) => { if (e.target.matches('.ad-dp-row input')) upd(e.target.closest('form')); });
})();

// Разбор 20: графики растягиваются по ширине (preserveAspectRatio="none") — вместе с ними растягивались и цифры осей.
// Сжимаем каждую подпись обратно по горизонтали, чтобы цифры были обычной формы при любой ширине окна.
(() => {
  const fix = () => document.querySelectorAll('svg.ch').forEach((s) => {
    const vb = s.viewBox && s.viewBox.baseVal; const w = s.clientWidth; const h = s.clientHeight;
    if (!vb || !vb.width || !w || !h) return;
    const k = (h / vb.height) / (w / vb.width);
    s.querySelectorAll('text').forEach((t) => { const x = Number(t.getAttribute('x')) || 0; t.setAttribute('transform', `translate(${x} 0) scale(${k.toFixed(4)} 1) translate(${-x} 0)`); });
  });
  let t; const later = () => { clearTimeout(t); t = setTimeout(fix, 60); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fix); else fix();
  addEventListener('resize', later);
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
})();

// Разбор 20: пустая причина → подставляем причину по умолчанию (её видит продавец или покупатель)
document.addEventListener('submit', (e) => { e.target.querySelectorAll?.('[data-def]').forEach((f) => { if (!f.value.trim()) f.value = f.dataset.def; }); }, true);

// Разбор 25: «Вернуть по умолчанию» в Настройках — ширины и свёрнутое меню админки (только этот браузер, тема не трогается)
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-ui-reset]')) return;
  try { Object.keys(localStorage).filter((k) => k.startsWith('reset:adm-') || k === 'reset:side-admin').forEach((k) => localStorage.removeItem(k)); } catch {}
  const r = document.documentElement; ['--sz-side-user', '--ad-list-w', '--ad-side-w'].forEach((v) => r.style.removeProperty(v)); delete r.dataset.side;
  window.szToast?.('Интерфейс как по умолчанию', true);
});

// Разбор 25: вкладки спора «Раздельно» / «Общий чат заказа» — без перезагрузки (на медленном сервере раньше всё пропадало на пару секунд)
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('[data-view-sw]'); if (!a || e.ctrlKey || e.metaKey) return;
  const box = a.closest('.ad-ws-c, .ad-ws, main') || document; const v = a.dataset.viewSw;
  if (!box.querySelector(`[data-view="${v}"]`)) return;
  e.preventDefault(); e.stopPropagation();
  box.querySelectorAll('[data-view-sw]').forEach((x) => x.classList.toggle('is-on', x === a));
  box.querySelectorAll('[data-view]').forEach((x) => { x.hidden = x.dataset.view !== v; });
  box.querySelectorAll(`[data-view="${v}"] [data-ad-scroll]`).forEach((c) => { c.scrollTop = c.scrollHeight; });
  history.replaceState(history.state, '', a.href);
}, true);

// Разбор 27: причина-пресет выбирается отдельно от комментария (повторный клик снимает выбор)
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-fill-pick]'); if (!b) return;
  const f = b.closest('form'); const inp = f?.querySelector('[data-fill-pre]'); if (!inp) return;
  const on = !b.classList.contains('is-on');
  f.querySelectorAll('[data-fill-pick]').forEach((x) => x.classList.toggle('is-on', on && x === b));
  inp.value = on ? b.dataset.fillPick : '';
});

// Разбор 28: фото в ответах поддержки — скрепка, Ctrl+V и перетаскивание; до 5 фото, уменьшаем в браузере
(() => {
  const MAX = 5;
  const shrink = (file) => new Promise((ok) => {
    const r = new FileReader();
    r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); let u = c.toDataURL('image/webp', 0.85); if (!u.startsWith('data:image/webp')) u = c.toDataURL('image/jpeg', 0.85); ok(u); }; img.onerror = () => ok(null); img.src = r.result; };
    r.onerror = () => ok(null); r.readAsDataURL(file);
  });
  const state = (f) => { try { return JSON.parse(f.querySelector('[data-imgs-val]').value || '[]'); } catch { return []; } };
  const draw = (f, list) => {
    f.querySelector('[data-imgs-val]').value = list.length ? JSON.stringify(list) : '';
    const box = f.querySelector('[data-imgs-prev]'); box.hidden = !list.length;
    box.innerHTML = list.map((u, i) => `<span class="ad-imgs-i"><img src="${u}" alt=""><button type="button" data-imgs-del="${i}" aria-label="Убрать фото">×</button></span>`).join('');
  };
  const add = async (f, files) => {
    const imgs = [...files].filter((x) => /^image\/(png|jpe?g|webp)$/.test(x.type)); if (!imgs.length) return;
    const list = state(f); const room = MAX - list.length;
    if (room <= 0) { window.szToast?.(`Не больше ${MAX} фото`, false); return; }
    for (const x of imgs.slice(0, room)) { const u = await shrink(x); if (u) list.push(u); }
    if (imgs.length > room) window.szToast?.(`Добавили ${room}, не больше ${MAX} фото`, false);
    draw(f, list); f.querySelector('textarea')?.focus();
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-imgs-btn]'); if (b) { b.closest('form').querySelector('[data-imgs-file]').click(); return; }
    const d = e.target.closest?.('[data-imgs-del]'); if (d) { const f = d.closest('form'); const l = state(f); l.splice(+d.dataset.imgsDel, 1); draw(f, l); }
  });
  document.addEventListener('change', (e) => { if (e.target.matches?.('[data-imgs-file]')) { add(e.target.closest('form'), e.target.files); e.target.value = ''; } });
  document.addEventListener('paste', (e) => { const f = e.target.closest?.('form[data-ws-comp]'); if (!f) return; const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); add(f, files); } });
  document.addEventListener('dragover', (e) => { if (e.target.closest?.('form[data-ws-comp]')) e.preventDefault(); });
  document.addEventListener('drop', (e) => { const f = e.target.closest?.('form[data-ws-comp]'); if (!f || !e.dataTransfer?.files?.length) return; e.preventDefault(); add(f, e.dataTransfer.files); });
  // пустой ответ без фото не отправляем
  document.addEventListener('submit', (e) => { const f = e.target; if (!f.matches?.('form[data-ws-comp]')) return; const t = f.querySelector('textarea[name="body"]'); if (!t.value.trim() && !state(f).length) { e.preventDefault(); e.stopImmediatePropagation(); t.focus(); } }, true);
})();

// Разбор 28: картинки догружаются после прокрутки вниз — докручиваем, если были внизу
document.addEventListener('load', (e) => {
  if (e.target.tagName !== 'IMG') return;
  const c = e.target.closest('[data-ad-scroll]'); if (!c) return;
  if (c.scrollHeight - c.scrollTop - c.clientHeight < e.target.offsetHeight + 120) c.scrollTop = c.scrollHeight;
}, true);
