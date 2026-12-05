// Админка: товары, категории, заказы, финансы, реклама.
import express from 'express';
import { saveChatImage, DISPUTE_REASONS } from '../buyer.js';
import { db, now, orderNo, newId, tx } from '../db.js';
import { html, raw } from '../html.js';
import * as S from '../seller.js';
import * as ADS from '../seller-ads.js';
import { daysModal, catA, dayPill, ddmm, adsCard } from './ads-ui.js';
import { lineChart } from '../seller-views.js';
import { categoryTree, listProductRows } from '../catalog.js';
import * as AC from './core.js';
import { FEES, setting, saveSetting } from '../settings.js';
import { adminV2, form, json, send, back, str, paginate, params, dateRange, dateInputs, resetLink, prodRow, prodState, PST, device, auditList, storeSections, dashRange, periodPick } from './index.js';
import { pageHead, A, I, rub, fmtDT, timeShort, pill, copyId, empty, pager, qs, sortTh, tabs, kv, modalTpl, reasonField, staffChip, tip, thumb, toggle, bars, toCur, curSym, curSwitch, pagerTop } from './ui.js';
const shortCur = (v) => { const n = toCur(v); return n >= 10000 ? `${Math.round(n / 1000)}к` : n >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10).replace('.', ','); };

const cats = () => db.prepare('SELECT * FROM categories ORDER BY sort, name').all();
const catName = (all, id) => { const c = all.find((x) => x.id === id); if (!c) return 'без категории'; const p = all.find((x) => x.id === c.parent_id); return p ? `${p.name} / ${c.name}` : c.name; };
const catOptions = (all, cur, none = 'Все категории') => html`<option value="">${none}</option>${all.filter((c) => !c.parent_id).map((c) => html`<option value="${c.id}" ${cur === c.id ? 'selected' : ''}>${c.name}</option>${all.filter((x) => x.parent_id === c.id).map((x) => html`<option value="${x.id}" ${cur === x.id ? 'selected' : ''}>— ${x.name}</option>`)}`)}`;

// ---------- Товары (12.9) ----------
const PROD_P = ['tab', 'q', 'status', 'store', 'cat', 'pmin', 'pmax', 'from', 'to', 'sort', 'dir', 'page', 'size'];
adminV2.get('/products', (req, res) => {
  const P = params(req.query, PROD_P); const base = '/admin/products'; const all = cats();
  if (P.tab === 'reset') {
    const rows = listProductRows();
    return send(req, res, { title: 'Товары', active: 'products', body: html`
      ${pageHead('Товары', html`${curSwitch(req)}<a class="sz-btn sz-btn-main" href="/admin/products/new">${I.plus} Товар RESET</a>`)}
      ${tabs(base, [['', 'Товары продавцов'], ['reset', 'Товары RESET (Digiseller)', rows.length]], 'reset')}
      ${rows.length ? html`<div class="sz-card sz-table ad-t-prods">${rows.map((r) => html`<div class="sz-tr sz-click" data-href="/admin/products/${r.id}"><a class="sz-prod" href="/admin/products/${r.id}">${thumb(r.images?.[0])}<span><b>${r.title || r.slug}</b><small>/p/${r.slug} · Digiseller ${r.digiseller_id ?? '—'}</small></span></a>
        <span>${catName(all, r.category_id)}</span><span>${r.featured ? 'на главной' : ''}</span><span>${pill(r.visibility === 'visible' ? { label: 'Показан', tone: 'green' } : { label: 'Скрыт', tone: 'gray' })}</span></div>`)}</div>`
        : empty(I.box, 'Своих товаров пока нет', 'Это товары RESET, которые продаются через Digiseller.')}
      <form method="post" action="/admin/sync" class="ad-inline"><button class="sz-btn sz-btn-line">Обновить отзывы и продажи из Digiseller</button></form>` });
  }
  const [a, b] = dateRange(P);
  let list = db.prepare(`SELECT p.*, s.name AS store_name, s.id AS sid FROM store_products p JOIN stores s ON s.id = p.store_id ORDER BY p.updated_at DESC LIMIT 5000`).all()
    .filter((p) => p.created_at >= a && p.created_at <= b);
  list.forEach((p) => { p.cat = catName(all, p.category_id); });
  const catCount = list;
  const cnt = { all: list.length, active: list.filter((p) => p.status === 'active' && !p.mod_status).length, blocked: list.filter((p) => p.mod_status === 'blocked').length, review: list.filter((p) => p.mod_status === 'review').length };
  if (P.status === 'blocked' || P.status === 'review') list = list.filter((p) => p.mod_status === P.status);
  else if (PST[P.status]) list = list.filter((p) => p.status === P.status && !p.mod_status);
  if (P.store) list = list.filter((p) => p.sid === P.store);
  if (P.cat) { const kids = all.filter((c) => c.parent_id === P.cat).map((c) => c.id); list = list.filter((p) => p.category_id === P.cat || kids.includes(p.category_id)); }
  if (P.pmin) list = list.filter((p) => p.price >= Number(P.pmin)); if (P.pmax) list = list.filter((p) => p.price <= Number(P.pmax));
  const q = P.q.toLowerCase();
  if (q) list = list.filter((p) => `${p.title} ${p.id} ${p.slug} ${p.store_name}`.toLowerCase().includes(q));
  if (P.sort === 'price') list.sort((x, y) => (P.dir === 'asc' ? x.price - y.price : y.price - x.price));
  else if (P.sort === 'date' && P.dir === 'asc') list.reverse();
  const d = paginate(list, P); const Q = { ...P, page: '' };
  const stores = db.prepare('SELECT id, name FROM stores ORDER BY name').all();
  const filtered = ['q', 'status', 'store', 'cat', 'pmin', 'pmax', 'from', 'to'].some((k) => P[k]);
  send(req, res, { title: 'Товары', active: 'products', body: html`
    ${pageHead('Товары', curSwitch(req))}
    ${tabs(base, [['', 'Товары продавцов', cnt.all], ['reset', 'Товары RESET (Digiseller)']], '')}
    <form class="sz-filters" method="get" action="${base}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Название товара, ID, адрес или магазин" data-debounce aria-label="Поиск"></label>
      <select name="status" data-autosubmit aria-label="Статус"><option value="">Любой статус</option>${[['active', 'В продаже'], ['paused', 'Пауза'], ['draft', 'Черновик'], ['archived', 'Архив'], ['review', 'На проверке'], ['blocked', 'Снят модератором']].map(([k, t]) => html`<option value="${k}" ${P.status === k ? 'selected' : ''}>${t}</option>`)}</select>
      <select name="cat" data-autosubmit aria-label="Категория">${catOptions(all, P.cat)}</select>
      <select name="store" data-autosubmit aria-label="Магазин"><option value="">Все магазины</option>${stores.map((s) => html`<option value="${s.id}" ${P.store === s.id ? 'selected' : ''}>${s.name}</option>`)}</select>
      <span class="ad-range" data-tip="Цена от и до"><input name="pmin" value="${P.pmin}" inputmode="decimal" placeholder="Цена от" data-debounce aria-label="Цена от"><span>—</span><input name="pmax" value="${P.pmax}" inputmode="decimal" placeholder="до" data-debounce aria-label="Цена до"></span>
      ${dateInputs(P)}<input type="hidden" name="sort" value="${P.sort}"><input type="hidden" name="dir" value="${P.dir}">${resetLink(base, filtered)}
    </form>
    <div class="ad-chips ad-chips-lg"><a class="ad-chip-f ${!P.cat ? 'is-on' : ''}" href="${qs(base, { ...Q, cat: '' })}">Все категории <i class="is-mute">${cnt.all}</i></a>${all.filter((c) => !c.parent_id).map((c) => { const ids = [c.id, ...all.filter((k) => k.parent_id === c.id).map((k) => k.id)]; const n = catCount.filter((p) => ids.includes(p.category_id)).length; return n ? html`<a class="ad-chip-f ${P.cat === c.id ? 'is-on' : ''}" href="${qs(base, { ...Q, cat: c.id })}">${c.name} <i class="is-mute">${n}</i></a>` : ''; })}</div>
    <div class="sz-bar"><span class="sz-muted">В продаже ${cnt.active} · на проверке ${cnt.review} · снято ${cnt.blocked}</span><span class="sz-muted">Найдено: ${d.total}</span></div>
    ${d.list.length ? html`<div class="sz-card sz-table ad-t-prods"><div class="sz-tr sz-th"><span>Товар</span>${sortTh(base, Q, 'price', 'Цена', 'sz-num')}${sortTh(base, Q, 'date', 'Изменён')}<span>Статус</span></div>${d.list.map(prodRow)}</div>${pager(base, Q, d, [20, 50, 100])}`
      : empty(I.box, filtered ? 'Ничего не нашли' : 'Товаров продавцов пока нет', filtered ? 'Измените фильтры.' : '')}` });
});

adminV2.get('/products/s/:id', (req, res) => {
  const p = db.prepare('SELECT p.*, s.name AS store_name FROM store_products p JOIN stores s ON s.id = p.store_id WHERE p.id = ?').get(req.params.id);
  if (!p) return res.status(404).send('Не найдено');
  const all = cats(); const base = `/admin/products/s/${p.id}`;
  const stock = db.prepare('SELECT COUNT(*) AS n FROM store_stock WHERE product_id = ? AND sold_at IS NULL').get(p.id).n;
  const sold = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM orders WHERE store_product_id = ? AND paid_at IS NOT NULL").get(p.id);
  const prices = db.prepare('SELECT * FROM store_price_history WHERE product_id = ? ORDER BY id DESC LIMIT 20').all(p.id);
  const hits = AC.findWords(`${p.title} ${p.description || ''} ${p.instruction || ''}`);
  const log = db.prepare("SELECT * FROM admin_audit WHERE target_type = 'product' AND target_id = ? ORDER BY created_at DESC, id DESC LIMIT 30").all(p.id);
  send(req, res, { title: p.title, active: 'products', body: html`
    ${req.query.back === 'mod' ? html`<a class="ad-back" href="/admin/moderation">${I.back} Модерация</a>` : html`<a class="ad-back" href="/admin/products">${I.back} Товары</a>`}
    <div class="ad-hero sz-card">${thumb(p.image, 'sz-thumb ad-thumb-lg')}
      <div class="ad-hero-t"><h1 class="sz-h1">${p.title}</h1><div class="ad-hero-m">${pill(prodState(p))}${copyId(p.id)}<a href="/admin/sellers/${p.store_id}">${I.store} ${p.store_name}</a><a href="/p/${p.slug}" target="_blank" rel="noopener" data-no-spa>${I.ext} На сайте</a></div>
        ${p.mod_status === 'blocked' ? html`<p class="ad-warn">Снят: ${S.MOD_REASONS[p.mod_reason] || p.mod_reason}${p.mod_note ? `. ${p.mod_note}` : ''}</p>` : ''}</div>
      <div class="ad-hero-acts">${curSwitch(req)}${p.mod_status === 'blocked' ? html`<form method="post" action="${base}/approve"><button class="sz-btn sz-btn-ink">Вернуть в продажу</button></form>` : html`<button type="button" class="sz-btn sz-btn-line ad-danger" data-modal-open="reject">Снять с продажи</button>`}</div>
    </div>
    <div class="ad-cols2">
      <section class="sz-card">${kv([['Цена', rub(p.price)], ['Категория', catName(all, p.category_id)], ['Выдача', S.DELIVERY[p.delivery_type]], ['Ключей на складе', p.delivery_type === 'auto' ? stock : '—'], ['Продано', `${sold.n} шт. на ${rub(sold.s)}`], ['Создан', fmtDT(p.created_at)], ['Изменён', fmtDT(p.updated_at)]])}
        ${hits.length ? html`<p class="ad-warn">Запрещённые слова: ${hits.map((w) => w.word).join(', ')}</p>` : ''}
        <form method="post" action="${base}/category" class="ad-row-form"><select name="cat" aria-label="Категория">${catOptions(all, p.category_id, 'Без категории')}</select><input name="reason" placeholder="Причина (необязательно)" maxlength="200"><button class="sz-btn sz-btn-line">Сменить категорию</button></form></section>
      <section class="sz-card"><h2 class="sz-h2">Описание</h2><div class="ad-text">${p.description || '—'}</div>${p.instruction ? html`<h2 class="sz-h2">Инструкция покупателю</h2><div class="ad-text">${p.instruction}</div>` : ''}</section>
    </div>
    <div class="ad-cols2">
      <section class="sz-card"><h2 class="sz-h2">История проверок</h2>${(() => { const h = AC.modHistory(p.id); return h.length ? html`<ul class="ad-list">${h.map((x) => html`<li><span>${fmtDT(x.created_at)} · ${x.actor === 'auto' ? 'автопроверка' : x.actor}</span><b>${{ block: 'Снят', approve: 'Одобрен', auto: 'Одобрен автоматически' }[x.action] || x.action}${x.reason ? `: ${S.MOD_REASONS[x.reason] || x.reason}` : ''}${x.note ? ` — ${x.note}` : ''}</b></li>`)}</ul>` : html`<p class="sz-muted">Товар ещё не проверяли.</p>`; })()}</section>
      <section class="sz-card"><h2 class="sz-h2">История цены</h2>${prices.length ? html`<ul class="ad-list">${prices.map((x) => html`<li><span>${fmtDT(x.changed_at)}</span><b>${x.old_price != null ? `${rub(x.old_price)} → ` : ''}${rub(x.new_price)}</b></li>`)}</ul>` : html`<p class="sz-muted">Цена не менялась.</p>`}</section>
      <section><h2 class="sz-h2">Действия команды</h2>${auditList(log)}</section>
    </div>
    ${adsCard({ productId: p.id, backTo: `${base}#ads`, boost: ADS.boostOf(p.id) })}
    ${modalTpl('reject', 'Снять товар с продажи', html`<label class="sz-field"><span>Причина для продавца</span><select name="why">${Object.entries(S.MOD_REASONS).map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select></label>
      <label class="sz-field"><span>Комментарий продавцу (необязательно)</span><textarea name="reason" rows="3" maxlength="300" placeholder="Что исправить, чтобы товар вернулся"></textarea></label>${req.query.back === 'mod' ? html`<input type="hidden" name="ret" value="/admin/moderation">` : ''}`, `${base}/reject`, 'Снять с продажи')}` });
});
adminV2.post('/products/s/:id/:act', form, (req, res, next) => {
  if (!['approve', 'reject', 'category'].includes(req.params.act)) return next();
  const p = db.prepare('SELECT * FROM store_products WHERE id = ?').get(req.params.id);
  const ret = req.body.ret && String(req.body.ret).startsWith('/admin/') ? String(req.body.ret) : `/admin/products/s/${req.params.id}`;
  if (!p) return res.redirect('/admin/products');
  const reason = str(req.body.reason, 300);
  if (req.params.act === 'approve') {
    S.moderate(p.id, 'approve');
    db.prepare('UPDATE store_products SET mod_checked_at = ?, mod_auto_at = NULL WHERE id = ?').run(now(), p.id);
    AC.modLog(p, 'approve', null, reason, req.user.email);
    AC.audit(req, p.mod_status === 'blocked' ? 'Вернул товар в продажу' : 'Одобрил товар', { area: 'moderation', type: 'product', id: p.id, label: p.title, reason });
    return back(res, ret, 'approved');
  }
  // Разбор 11.40: комментарий необязателен — продавец увидит выбранную причину
  if (req.params.act === 'reject') {
    S.moderate(p.id, 'block', req.body.why, reason);
    db.prepare('UPDATE store_products SET mod_checked_at = ?, mod_auto_at = NULL WHERE id = ?').run(now(), p.id);
    AC.modLog(p, 'block', req.body.why, reason, req.user.email);
    AC.audit(req, 'Снял товар с продажи', { area: 'moderation', type: 'product', id: p.id, label: p.title, reason: `${S.MOD_REASONS[req.body.why] || ''}. ${reason}` });
    return back(res, ret, 'rejected');
  }
  const cat = req.body.cat ? db.prepare('SELECT * FROM categories WHERE id = ?').get(req.body.cat) : null;
  db.prepare('UPDATE store_products SET category_id = ? WHERE id = ?').run(cat?.id || null, p.id);
  // Разбор 11.41: в журнале — названия категорий «было → стало», а не внутренние номера
  const catPath = (id) => { const c = id ? db.prepare('SELECT c.name, p.name AS parent FROM categories c LEFT JOIN categories p ON p.id = c.parent_id WHERE c.id = ?').get(id) : null; return c ? (c.parent ? `${c.parent} → ${c.name}` : c.name) : 'Без категории'; };
  AC.audit(req, 'Сменил категорию товара', { area: 'products', type: 'product', id: p.id, label: p.title, reason, before: catPath(p.category_id), after: catPath(cat?.id) });
  back(res, ret, 'saved');
});

// ---------- Категории (12.10): колонки как в проводнике, справа — карточка ----------
const catCounts = () => {
  const m = {};
  for (const r of db.prepare('SELECT category_id AS c, COUNT(*) AS n FROM store_products GROUP BY category_id').all()) m[r.c] = (m[r.c] || 0) + r.n;
  for (const r of db.prepare('SELECT category_id AS c, COUNT(*) AS n FROM products GROUP BY category_id').all()) m[r.c] = (m[r.c] || 0) + r.n;
  return m;
};
adminV2.get('/categories', (req, res) => {
  const all = cats(); const n = catCounts(); const kids = (id) => all.filter((c) => (c.parent_id || null) === id);
  const sel = all.find((c) => c.id === req.query.c) || null;
  const path = []; for (let c = sel; c; c = all.find((x) => x.id === c.parent_id)) path.unshift(c);
  const isNew = typeof req.query.new === 'string'; const newParent = isNew ? all.find((c) => c.id === req.query.new) || null : null;
  const q = str(req.query.q, 60).toLowerCase();
  const found = q ? all.filter((c) => `${c.name} ${c.slug} ${c.aliases || ''}`.toLowerCase().includes(q)) : [];
  const col = (parent, items, level) => html`<section class="ad-col"><div class="ad-col-h"><span class="ad-col-ht"><small>${level === 1 ? 'Уровень 1 · главные разделы' : `Уровень ${level} · подкатегории в`}</small><b>${parent ? `«${parent.name}»` : 'Разделы каталога'}</b></span><span class="sz-muted">${items.length}</span>
      <button type="button" class="sz-ibtn" data-modal-open="newcat-${parent ? parent.id : 'root'}" data-tip="${parent ? `Добавить подкатегорию в «${parent.name}»` : 'Добавить главный раздел'}" aria-label="Добавить">${I.plus}</button></div>
    <div class="ad-col-list">${items.length ? items.map((c) => html`<a class="ad-col-i ${path.some((p) => p.id === c.id) ? 'is-on' : ''} ${c.visibility === 'hidden' ? 'is-off' : ''}" href="/admin/categories?c=${c.id}">
      <span class="ad-col-n">${c.name}${kids(c.id).length ? html`<small class="sz-muted">${kids(c.id).length} подкат.</small>` : ''}</span>${c.visibility === 'hidden' ? html`<span class="ad-chip">скрыта</span>` : ''}<span class="sz-muted" data-tip="Товаров">${n[c.id] || 0}</span>${kids(c.id).length ? I.chevR : html`<i class="ad-col-sp"></i>`}</a>`)
      : html`<p class="sz-muted ad-col-empty">Подкатегорий нет. Нажмите «+» сверху, чтобы добавить.</p>`}</div></section>
    ${newCatTpl(parent)}`;
  // Окно «Новая категория»: название и адрес, остальное — после создания в карточке справа. Закрывается крестиком, Esc и кликом мимо.
  function newCatTpl(parent) { return modalTpl(`newcat-${parent ? parent.id : 'root'}`, parent ? `Новая подкатегория в «${parent.name}»` : 'Новый главный раздел', html`<input type="hidden" name="parent" value="${parent?.id || ''}">
      <label class="sz-field"><span>Название</span><input name="name" required maxlength="60" placeholder="${parent ? 'Например: Ключи Steam' : 'Например: Игры на ПК'}" data-slug-src></label>
      <label class="sz-field"><span>Адрес страницы ${tip('Заполняется сам из названия. Латиница, цифры и дефис: reset…/c/адрес.')}</span><input name="slug" required pattern="[a-z0-9][a-z0-9-]{1,60}" maxlength="61" placeholder="steam-keys" data-slug-dst></label>
      <label class="ad-tgl-row"><span><b>Сразу показывать на сайте</b><small>Выключите, если хотите сначала заполнить категорию.</small></span>${toggle('visible', true)}</label>`, '/admin/categories/new', 'Создать', 'sz-btn-ink'); }
  const c = isNew ? { name: '', slug: '', short: '', visibility: 'visible', theme: 'default', fee_pct: null, parent_id: newParent?.id || null } : sel;
  const children = sel ? kids(sel.id) : [];
  const editor = c ? html`<form class="sz-card ad-cat-ed" method="post" action="${isNew ? '/admin/categories/new' : `/admin/categories/${c.id}`}">
      <div class="ad-cat-ed-h"><span><small class="sz-muted ad-block">${isNew ? (newParent ? `Подкатегория в «${newParent.name}»` : 'Главный раздел каталога') : path.length > 1 ? `Подкатегория в «${path.slice(0, -1).map((x) => x.name).join(' › ')}»` : 'Главный раздел каталога'}</small><h2 class="sz-h2">${isNew ? 'Новая категория' : c.name}</h2></span>${!isNew ? html`<a href="/c/${c.slug}" target="_blank" rel="noopener" data-no-spa class="sz-muted">${I.ext} /c/${c.slug}</a>` : ''}</div>
      <input type="hidden" name="parent" value="${c.parent_id || ''}">
      <div class="sz-row2"><label class="sz-field"><span>Название</span><input name="name" value="${c.name}" required maxlength="60" placeholder="${newParent || c.parent_id ? 'Например: Ключи Steam' : 'Например: Игры'}"></label>
        <label class="sz-field"><span>Адрес ${tip('Латиница, цифры и дефис. Страница будет reset…/c/адрес.')}</span><input name="slug" value="${c.slug}" required pattern="[a-z0-9][a-z0-9-]{1,60}" maxlength="61" placeholder="${newParent || c.parent_id ? 'steam-keys' : 'games'}"></label></div>
      <label class="sz-field"><span>Коротко о категории ${tip('Одна строка. Видна в меню «Каталог» под названием и в описании страницы для поиска Google/Яндекс. Пример для GTA: «Ключи GTA VI, деньги и прокачка GTA Online».')}</span><input name="short" value="${c.short || ''}" maxlength="140" placeholder="Например: Ключи активации для Steam, мгновенная выдача"></label>
      <div class="sz-field"><span>Комиссия ${tip('Сколько площадка берёт с продаж в этой категории. Сетка 02.12: ключи и пополнения 2%, подписки и скины 4%, живой буст 5%, аккаунты и услуги 10%. «Как у родителя» — берётся у категории выше.')}</span>
        <div class="ad-fees"><label class="ad-fee"><input type="radio" name="fee" value="" ${c.fee_pct == null ? 'checked' : ''}><span>${c.parent_id ? 'Как у родителя' : 'По умолчанию'}</span></label>${FEES.map((f) => html`<label class="ad-fee"><input type="radio" name="fee" value="${f}" ${c.fee_pct === f ? 'checked' : ''}><span>${f}%</span></label>`)}</div></div>
      <label class="sz-field"><span>Другие названия для поиска ${tip('Через запятую: гта, gta5, гта 6. Покупатель найдёт категорию по любому из них.')}</span><input name="aliases" value="${c.aliases || ''}" maxlength="400" placeholder="гта, gta 6, вайс сити"></label>
      <div class="sz-row2"><label class="sz-field"><span>Фильтр по параметру товара ${tip('Пример: у товаров GTA есть параметр «Платформа» (PS5, Xbox, PC). Впишите «Платформа» — над товарами появятся кнопки PS5 · Xbox · PC, и покупатель отфильтрует одним нажатием. Пусто — без этих кнопок.')}</span><input name="chip_attr" value="${c.chip_attr || ''}" maxlength="40" placeholder="Например: Платформа"></label>
        <div class="sz-field"><span>Фон страницы ${tip('«GTA (закат)» — особый тёмно-оранжевый фон, только для раздела GTA. Остальным — обычный.')}</span><div class="sz-seg">${[['default', 'Обычное'], ['vice', 'GTA (закат)']].map(([k, t]) => html`<label class="ad-seg-i"><input type="radio" name="theme" value="${k}" ${c.theme === k ? 'checked' : ''}><span>${t}</span></label>`)}</div></div></div>
      <label class="sz-field"><span>Кнопки-подборки над товарами ${tip('Свои кнопки поиска внутри категории, по одной в строке. Пример для GTA: строка «Deluxe» — кнопка «Deluxe» покажет товары со словом Deluxe; строка «Для PS5 = playstation 5» — кнопка «Для PS5» ищет «playstation 5». Подкатегории показываются кнопками сами, их сюда писать не нужно.')}</span><textarea name="chips" rows="3" maxlength="1500" placeholder="${'Standard\nDeluxe\nPS5 = playstation 5'}">${c.chips || ''}</textarea></label>
      <details class="cp-help ad-seo" ${c.layout || c.cover || c.about || c.cross_sell || c.leaders || c.also_in ? 'open' : ''}><summary>Вид страницы: игра или раздел, обложка, лидеры</summary>
        <div class="sz-field"><span>Вид ${tip('«Страница игры» — как у GGSEL: обложка, описание, типы товара кнопками и список «Все предложения». Подкатегории такой категории — это типы товара (Ключи, Деньги, Прокачка). «Раздел» — плитки подкатегорий и сетка товаров.')}</span><div class="sz-seg">${[['', 'Раздел'], ['game', 'Страница игры']].map(([k, t]) => html`<label class="ad-seg-i"><input type="radio" name="layout" value="${k}" ${(c.layout || '') === k ? 'checked' : ''}><span>${t}</span></label>`)}</div></div>
        <div class="sz-field"><span>Обложка ${tip('Плитка в разделе и большая картинка на странице игры. JPG, PNG или WebP до 8 МБ, лучше квадрат от 600×600. Сайт сам уменьшит.')}</span>
          <div class="ad-img is-cover" data-img><img src="${c.cover || ''}" alt="" ${c.cover ? '' : 'hidden'}><input type="hidden" name="cover" value="${c.cover || ''}">
            <label class="ad-img-up">${A.upload}<span>${c.cover ? 'Заменить картинку' : 'Загрузить картинку'}</span><input type="file" accept="image/png,image/jpeg,image/webp" data-img-file></label></div>
          <small class="sz-muted">JPG, PNG или WebP до 8 МБ, квадрат от 600×600</small></div>
        <label class="sz-field"><span>Описание игры ${tip('Показывается под обложкой, свёрнуто до двух строк с «Подробнее».')}</span><textarea name="about" rows="3" maxlength="3000">${c.about || ''}</textarea></label>
        <label class="sz-field"><span>Подсказка «что ещё нужно» ${tip('Одна строка: «Текст | ссылка | Кнопка». Например: «Без аккаунта не поиграть | /c/gta-accounts | Купить».')}</span><input name="cross_sell" value="${c.cross_sell || ''}" maxlength="200" placeholder="Без ключа не поиграть | /c/gta-keys | Купить"></label>
        <label class="sz-field"><span>Лидеры (до 3 товаров) ${tip('Адреса товаров по строке (то, что после /p/). Они показываются крупно над списком.')}</span><textarea name="leaders" rows="2" maxlength="400">${c.leaders || ''}</textarea></label>
        <label class="sz-field"><span>Показывать ещё в разделах ${tip('Адреса других разделов по строке: жанры, платформы. Категория появится там плиткой, но адрес и хлебные крошки останутся свои.')}</span><textarea name="also_in" rows="2" maxlength="400" placeholder="${'fighting\nplaystation'}">${c.also_in || ''}</textarea></label>
      </details>
      <details class="cp-help ad-seo"><summary>SEO: заголовок и описание для поиска</summary>
        <label class="sz-field"><span>Заголовок страницы</span><input name="seo_title" value="${c.seo_title || ''}" maxlength="90"></label>
        <label class="sz-field"><span>Описание</span><textarea name="seo_desc" rows="2" maxlength="300">${c.seo_desc || ''}</textarea></label></details>
      <label class="ad-tgl-row"><span><b>Показывать на сайте</b><small>Скрытая категория и её товары не видны покупателям. Ничего не удаляется: включите снова — всё вернётся.</small></span>${toggle('visible', c.visibility !== 'hidden')}</label>
      <div class="sz-form-foot">${!isNew ? html`<span class="ad-acts ad-move"><small class="sz-muted">Место в меню:</small><button class="sz-btn sz-btn-ghost" formaction="/admin/categories/${c.id}/move?dir=up" data-tip="Поднять категорию выше в списке на сайте">${A.up} Выше</button><button class="sz-btn sz-btn-ghost ad-flip-i" formaction="/admin/categories/${c.id}/move?dir=down" data-tip="Опустить ниже в списке на сайте">${A.up} Ниже</button></span>` : ''}
        ${isNew ? html`<a class="sz-btn sz-btn-ghost" href="/admin/categories${newParent ? `?c=${newParent.id}` : ''}">Отмена</a>` : ''}<button class="sz-btn sz-btn-main">${isNew ? 'Создать' : 'Сохранить'}</button></div>
    </form>
    ${!isNew ? html`<div class="sz-card ad-cat-more">
      <div class="ad-cat-stat"><span><b>${n[c.id] || 0}</b> товаров</span><span><b>${children.length}</b> подкатегорий</span>${path.length >= 3 ? html`<button type="button" class="sz-btn sz-btn-line" data-modal-open="newcat-${c.id}">${I.plus} Подкатегория</button>` : ''}</div>
      ${path.length >= 3 && children.length ? html`<div class="ad-found">${children.map((x) => html`<a href="/admin/categories?c=${x.id}">${x.name}</a>`)}</div>` : ''}${path.length >= 3 ? newCatTpl(c) : ''}
      ${n[c.id] ? html`<form method="post" action="/admin/categories/${c.id}/products" class="ad-row-form"><select name="to" aria-label="Куда перенести">${catOptions(all.filter((x) => x.id !== c.id), '', 'Перенести товары в…')}</select><button class="sz-btn sz-btn-line">Перенести</button></form>` : ''}
      ${!n[c.id] && !children.length ? html`<form method="post" action="/admin/categories/${c.id}/delete" data-confirm="Удалить категорию «${c.name}»?"><button class="sz-btn sz-btn-ghost ad-danger">${I.trash} Удалить категорию</button></form>` : html`<p class="sz-muted">Удалить можно пустую категорию без подкатегорий.</p>`}
    </div>` : ''}` : html`<div class="sz-card ad-cat-hint">${A.tree}<b>Выберите категорию слева</b><p>Нажмите на категорию, чтобы увидеть её подкатегории и настройки. «+» над колонкой добавляет новую.</p></div>`;
  send(req, res, { title: 'Категории', active: 'categories', body: html`
    ${pageHead('Категории', html`<a class="sz-btn sz-btn-line" href="/admin/categories/export" data-no-spa download>${A.download} Скачать</a><button type="button" class="sz-btn sz-btn-line" data-import="/admin/categories/import">${A.upload} Загрузить из файла</button><button type="button" class="sz-btn sz-btn-main" data-modal-open="newcat-root">${I.plus} Раздел</button>`)}
    <form class="sz-filters" method="get" action="/admin/categories"><label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${q}" placeholder="Найти категорию по названию или другому названию" data-debounce aria-label="Поиск"></label></form>
    ${q ? html`<div class="sz-card ad-found">${found.length ? found.map((x) => html`<a href="/admin/categories?c=${x.id}">${catName(all, x.id)}</a>`) : html`<span class="sz-muted">Ничего не нашли</span>`}</div>` : ''}
    <div class="ad-cats">
      <div class="ad-cols">${col(null, kids(null), 1)}${path[0] || newParent ? col(path[0] || newParent, kids((path[0] || newParent).id), 2) : ''}${path[1] ? col(path[1], kids(path[1].id), 3) : ''}</div>
      <div class="ad-cat-side">${editor}</div>
    </div>` });
});
// Вид страницы категории: игра/раздел, обложка, описание, кросс-продажа, лидеры, где ещё показывать
function catView(id, b) {
  const lines = (x, n) => String(x ?? '').split('\n').map((l) => l.trim().slice(0, 80)).filter((l) => /^[a-z0-9-]{2,80}$/.test(l)).slice(0, n).join('\n') || null;
  const raw = String(b.cover || ''); const cover = raw.startsWith('data:image/') ? saveChatImage(raw, 5_000_000) : str(raw, 300);
  const okCover = cover && /^(\/[\w./-]+|https:\/\/[^\s"'<>]+)$/.test(cover) ? cover : null;
  db.prepare('UPDATE categories SET layout = ?, cover = ?, about = ?, cross_sell = ?, leaders = ?, also_in = ? WHERE id = ?')
    .run(b.layout === 'game' ? 'game' : null, okCover, str(b.about, 3000) || null, str(b.cross_sell, 200) || null, lines(b.leaders, 3), lines(b.also_in, 10), id);
}
function readCat(b) {
  const fee = b.fee === '' || b.fee == null ? null : Number(b.fee);
  return { name: str(b.name, 60), slug: str(b.slug, 61).toLowerCase(), short: str(b.short, 140) || null, fee_pct: FEES.includes(fee) ? fee : null, aliases: str(b.aliases, 400) || null,
    chip_attr: str(b.chip_attr, 40) || null, chips: String(b.chips ?? '').split('\n').map((l) => l.trim().slice(0, 80)).filter(Boolean).slice(0, 30).join('\n') || null, theme: b.theme === 'vice' ? 'vice' : 'default', seo_title: str(b.seo_title, 90) || null, seo_desc: str(b.seo_desc, 300) || null, visibility: b.visible ? 'visible' : 'hidden' };
}
const catErr = (v, id) => (!v.name ? 'Укажите название.' : !/^[a-z0-9][a-z0-9-]{1,60}$/.test(v.slug) ? 'Адрес — латиница, цифры и дефис, от 2 символов.'
  : db.prepare('SELECT 1 FROM categories WHERE slug = ? AND id != ?').get(v.slug, id || '') ? 'Такой адрес уже занят.' : null);
const catForm = express.urlencoded({ extended: false, limit: '16mb' });
adminV2.post('/categories/new', catForm, (req, res) => {
  const v = readCat(req.body); const parent = req.body.parent ? db.prepare('SELECT * FROM categories WHERE id = ?').get(req.body.parent) : null;
  const e = catErr(v); if (e) return back(res, `/admin/categories?new=${parent?.id || ''}`, null, e);
  const id = newId('cat'); const sort = (db.prepare('SELECT MAX(sort) AS m FROM categories WHERE parent_id IS ?').get(parent?.id || null).m || 0) + 1;
  db.prepare('INSERT INTO categories (id, slug, name, short, theme, chip_attr, chips, sort, visibility, parent_id, fee_pct, aliases, seo_title, seo_desc, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, v.slug, v.name, v.short, v.theme, v.chip_attr, v.chips, sort, v.visibility, parent?.id || null, v.fee_pct, v.aliases, v.seo_title, v.seo_desc, now());
  catView(id, req.body);
  AC.audit(req, 'Создал категорию', { area: 'categories', type: 'category', id, label: v.name, after: v });
  back(res, `/admin/categories?c=${id}`, 'added');
});
adminV2.post('/categories/:id', catForm, (req, res, next) => {
  if (req.params.id === 'import') return next();
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id); if (!c) return res.redirect('/admin/categories');
  const v = readCat(req.body); const e = catErr(v, c.id); if (e) return back(res, `/admin/categories?c=${c.id}`, null, e);
  db.prepare('UPDATE categories SET name = ?, slug = ?, short = ?, theme = ?, chip_attr = ?, chips = ?, visibility = ?, fee_pct = ?, aliases = ?, seo_title = ?, seo_desc = ? WHERE id = ?')
    .run(v.name, v.slug, v.short, v.theme, v.chip_attr, v.chips, v.visibility, v.fee_pct, v.aliases, v.seo_title, v.seo_desc, c.id);
  catView(c.id, req.body);
  const changed = Object.fromEntries(Object.keys(v).filter((k) => String(v[k] ?? '') !== String(c[k] ?? '')).map((k) => [k, v[k]]));
  if (Object.keys(changed).length) AC.audit(req, 'Изменил категорию', { area: 'categories', type: 'category', id: c.id, label: v.name, before: Object.fromEntries(Object.keys(changed).map((k) => [k, c[k]])), after: changed });
  back(res, `/admin/categories?c=${c.id}`, 'saved');
});
adminV2.post('/categories/:id/move', form, (req, res) => {
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id); if (!c) return res.redirect('/admin/categories');
  const sib = db.prepare('SELECT id, sort FROM categories WHERE parent_id IS ? ORDER BY sort, name').all(c.parent_id || null);
  const i = sib.findIndex((x) => x.id === c.id); const j = req.query.dir === 'up' ? i - 1 : i + 1;
  if (j >= 0 && j < sib.length) { [sib[i], sib[j]] = [sib[j], sib[i]]; tx(() => sib.forEach((x, k) => db.prepare('UPDATE categories SET sort = ? WHERE id = ?').run(k + 1, x.id))); }
  res.redirect(`/admin/categories?c=${c.id}`);
});
adminV2.post('/categories/:id/products', form, (req, res) => {
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id); const to = db.prepare('SELECT * FROM categories WHERE id = ?').get(String(req.body.to || ''));
  if (!c || !to) return back(res, `/admin/categories?c=${req.params.id}`, null, 'Выберите, куда перенести.');
  const n1 = db.prepare('UPDATE store_products SET category_id = ? WHERE category_id = ?').run(to.id, c.id).changes; const n2 = db.prepare('UPDATE products SET category_id = ? WHERE category_id = ?').run(to.id, c.id).changes;
  AC.audit(req, `Перенёс ${n1 + n2} товаров в «${to.name}»`, { area: 'categories', type: 'category', id: c.id, label: c.name });
  back(res, `/admin/categories?c=${to.id}`, 'moved');
});
adminV2.post('/categories/:id/delete', form, (req, res) => {
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id); if (!c) return res.redirect('/admin/categories');
  const busy = catCounts()[c.id] || db.prepare('SELECT 1 FROM categories WHERE parent_id = ?').get(c.id);
  if (busy) return back(res, `/admin/categories?c=${c.id}`, null, 'В категории есть товары или подкатегории.');
  db.prepare('DELETE FROM categories WHERE id = ?').run(c.id);
  AC.audit(req, 'Удалил категорию', { area: 'categories', type: 'category', id: c.id, label: c.name, before: c });
  back(res, `/admin/categories${c.parent_id ? `?c=${c.parent_id}` : ''}`, 'deleted');
});
// Импорт и экспорт категорий (12.11): JSON, сначала предпросмотр, потом применить. Ничего не удаляет.
const CAT_FIELDS = ['slug', 'name', 'short', 'theme', 'chip_attr', 'chips', 'sort', 'visibility', 'fee_pct', 'aliases', 'seo_title', 'seo_desc'];
adminV2.get('/categories/export', (req, res) => {
  const all = cats();
  const items = all.map((c) => ({ ...Object.fromEntries(CAT_FIELDS.map((k) => [k, c[k] ?? null])), parent: all.find((p) => p.id === c.parent_id)?.slug || null }));
  res.set('Content-Disposition', `attachment; filename="reset-categories-${new Date().toISOString().slice(0, 10)}.json"`).json({ type: 'reset-categories', version: 1, items });
});
adminV2.get('/categories/new', (req, res) => res.redirect('/admin/categories?new='));
adminV2.get('/categories/:id', (req, res) => res.redirect(`/admin/categories?c=${encodeURIComponent(req.params.id)}`));
adminV2.get('/tickets/:id', (req, res) => res.redirect(`/admin/support?open=ticket:${encodeURIComponent(req.params.id)}`));
adminV2.post('/categories/import', json, (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : null;
  if (req.body?.type !== 'reset-categories' || !items) return res.json({ ok: false, error: 'Это не файл категорий RESET. Скачайте пример кнопкой «Скачать».' });
  const all = cats(); const bySlug = new Map(all.map((c) => [c.slug, c])); const fileSlugs = new Set(items.map((x) => x.slug));
  const plan = []; const errors = [];
  items.slice(0, 2000).forEach((x, i) => {
    const v = { ...readCat({ ...x, fee: x.fee_pct ?? '', visible: x.visibility !== 'hidden' ? '1' : '' }), sort: Number(x.sort) || 0 };
    if (!v.name || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(v.slug)) return errors.push(`Строка ${i + 1}: нет названия или неверный адрес`);
    if (x.parent && !bySlug.has(x.parent) && !fileSlugs.has(x.parent)) return errors.push(`«${v.name}»: нет родителя ${x.parent}`);
    const cur = bySlug.get(v.slug);
    const diff = cur ? CAT_FIELDS.filter((k) => String(v[k] ?? '') !== String(cur[k] ?? '')) : [];
    plan.push({ v, parent: x.parent || null, cur, diff, kind: !cur ? 'new' : diff.length || (bySlug.get(x.parent)?.id || null) !== (cur.parent_id || null) ? 'change' : 'same' });
  });
  const sum = { new: plan.filter((p) => p.kind === 'new').length, change: plan.filter((p) => p.kind === 'change').length, same: plan.filter((p) => p.kind === 'same').length };
  if (req.query.apply !== '1' || errors.length) return res.json({ ok: !errors.length, preview: true, sum, errors: errors.slice(0, 20), items: plan.filter((p) => p.kind !== 'same').slice(0, 50).map((p) => ({ kind: p.kind, name: p.v.name, slug: p.v.slug, diff: p.diff })) });
  tx(() => {
    for (const p of plan.filter((x) => x.kind === 'new')) db.prepare('INSERT INTO categories (id, slug, name, short, theme, chip_attr, chips, sort, visibility, fee_pct, aliases, seo_title, seo_desc, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(newId('cat'), p.v.slug, p.v.name, p.v.short, p.v.theme, p.v.chip_attr, p.v.chips, p.v.sort, p.v.visibility, p.v.fee_pct, p.v.aliases, p.v.seo_title, p.v.seo_desc, now());
    for (const p of plan.filter((x) => x.kind === 'change')) db.prepare('UPDATE categories SET name = ?, short = ?, theme = ?, chip_attr = ?, chips = ?, sort = ?, visibility = ?, fee_pct = ?, aliases = ?, seo_title = ?, seo_desc = ? WHERE slug = ?')
      .run(p.v.name, p.v.short, p.v.theme, p.v.chip_attr, p.v.chips, p.v.sort, p.v.visibility, p.v.fee_pct, p.v.aliases, p.v.seo_title, p.v.seo_desc, p.v.slug);
    for (const p of plan) { const par = p.parent ? db.prepare('SELECT id FROM categories WHERE slug = ?').get(p.parent) : null; db.prepare('UPDATE categories SET parent_id = ? WHERE slug = ?').run(par?.id || null, p.v.slug); }
  });
  AC.audit(req, `Загрузил категории из файла: новых ${sum.new}, изменено ${sum.change}`, { area: 'categories', type: 'import' });
  res.json({ ok: true, sum });
});

// ---------- Заказы (12.12) ----------
const ORD_P = ['q', 'status', 'sec', 'cat', 'store', 'from', 'to', 'amin', 'amax', 'sort', 'dir', 'page', 'size'];
export const OST = { ...S.OSTATUS, pending: { label: 'Не оплачен', tone: 'gray' } };
adminV2.get('/orders', (req, res) => {
  const P = params(req.query, ORD_P); const base = '/admin/orders'; const [a, b] = dateRange(P);
  let list = db.prepare(`SELECT o.*, s.name AS store_name, u.email FROM orders o LEFT JOIN stores s ON s.id = o.store_id LEFT JOIN users u ON u.id = o.user_id
    WHERE o.created_at >= ? AND o.created_at <= ? ORDER BY o.created_at DESC LIMIT 20000`).all(a, Number.isFinite(b) ? b : 8.64e15);
  list.forEach((o) => { o.no = orderNo(o.id); const r = JSON.parse(o.raw || '{}') || {}; o.title = r.title || 'Товар'; o.image = r.images?.[0] || null; o.cat = r.snapshot?.category_id || null; });
  // Разбор 11: сначала сузить раздел (и категорию) — тогда в списке магазинов только продавцы этого раздела
  const all = cats(); const sections = all.filter((c) => !c.parent_id); const secs = storeSections();
  const under = (id, root) => { for (let x = all.find((c) => c.id === id); x; x = all.find((c) => c.id === x.parent_id)) if (x.id === root) return true; return false; };
  if (P.sec) list = list.filter((o) => o.cat && under(o.cat, P.sec));
  if (P.cat) list = list.filter((o) => o.cat && under(o.cat, P.cat));
  const counts = Object.fromEntries(['paid', 'delivered', 'completed', 'dispute', 'refunding', 'refunded'].map((k) => [k, list.filter((o) => o.status === k).length]));
  if (OST[P.status]) list = list.filter((o) => o.status === P.status);
  if (P.store) list = list.filter((o) => o.store_id === P.store);
  if (P.amin) list = list.filter((o) => o.amount >= Number(P.amin)); if (P.amax) list = list.filter((o) => o.amount <= Number(P.amax));
  const q = P.q.toLowerCase().replace(/^№\s*/, '');
  if (q) list = list.filter((o) => `${o.no} ${o.id} ${o.email || ''} ${o.store_name || ''} ${o.title}`.toLowerCase().includes(q));
  if (P.sort === 'amount') list.sort((x, y) => (P.dir === 'asc' ? x.amount - y.amount : y.amount - x.amount)); else if (P.sort === 'date' && P.dir === 'asc') list.reverse();
  const d = paginate(list, P); const Q = { ...P, page: '' };
  const stores = db.prepare('SELECT s.id, s.name, u.email, u.nickname FROM stores s JOIN users u ON u.id = s.owner_user_id ORDER BY s.name').all().filter((s) => !P.sec || (secs[s.id] || []).includes(P.sec));
  const subcats = P.sec ? all.filter((c) => c.parent_id === P.sec) : [];
  const filtered = ['q', 'sec', 'cat', 'store', 'from', 'to', 'amin', 'amax'].some((k) => P[k]);
  const st = [['', 'Все', null], ['paid', 'Оплачен', counts.paid], ['delivered', 'Доставлен', counts.delivered], ['completed', 'Завершён', counts.completed], ['dispute', 'Спор', counts.dispute], ['refunded', 'Возврат', counts.refunded]];
  send(req, res, { title: 'Заказы', active: 'orders', body: html`
    ${pageHead('Заказы', curSwitch(req))}
    <form class="sz-filters" method="get" action="${base}"><input type="hidden" name="status" value="${P.status}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Номер заказа, почта покупателя, магазин, товар" data-debounce aria-label="Поиск"></label>
      <select name="sec" data-autosubmit aria-label="Раздел"><option value="">Все разделы</option>${sections.map((c) => html`<option value="${c.id}" ${P.sec === c.id ? 'selected' : ''}>${c.name}</option>`)}</select>
      ${subcats.length ? html`<select name="cat" data-autosubmit data-search aria-label="Категория"><option value="">Все категории раздела</option>${subcats.map((c) => html`<option value="${c.id}" ${P.cat === c.id ? 'selected' : ''}>${c.name}</option>`)}</select>` : ''}
      <select name="store" data-autosubmit data-search aria-label="Магазин"><option value="">${P.sec ? `Все магазины раздела (${stores.length})` : `Все магазины (${stores.length})`}</option>${stores.map((s) => html`<option value="${s.id}" data-q="${s.email} ${s.nickname || ''}" ${P.store === s.id ? 'selected' : ''}>${s.name}</option>`)}</select>
      <span class="ad-range" data-tip="Сумма от и до"><input name="amin" value="${P.amin}" inputmode="decimal" placeholder="Сумма от" data-debounce aria-label="Сумма от"><span>—</span><input name="amax" value="${P.amax}" inputmode="decimal" placeholder="до" data-debounce aria-label="Сумма до"></span>
      ${dateInputs(P)}<input type="hidden" name="sort" value="${P.sort}"><input type="hidden" name="dir" value="${P.dir}">${resetLink(base, filtered)}
    </form>
    <div class="sz-bar"><nav class="sz-tabs ad-tabbar">${st.map(([k, t, n]) => html`<a href="${qs(base, Q, { status: k })}" class="${P.status === k ? 'is-on' : ''}">${t}${n != null ? html`<i>${n}</i>` : ''}</a>`)}</nav><span class="sz-muted">Найдено: ${d.total} на ${rub(list.reduce((s, o) => s + (o.amount || 0), 0))}</span></div>
    ${d.list.length ? html`<div class="sz-card sz-table ad-t-orders"><div class="sz-tr sz-th">${sortTh(base, Q, 'date', 'Заказ')}<span>Товар</span><span>Покупатель</span><span>Магазин</span>${sortTh(base, Q, 'amount', 'Сумма', 'sz-num')}<span>Статус</span></div>
      ${d.list.map((o) => html`<div class="sz-tr sz-click" data-href="/admin/orders/${o.id}"><span class="sz-ord-n"><b>№ ${o.no}</b><small>${fmtDT(o.created_at)}</small></span>
        <a class="sz-prod" href="/admin/orders/${o.id}">${thumb(o.image)}<span><b>${o.title}</b>${o.variant ? html`<small>${o.variant}</small>` : ''}</span></a>
        <span data-label="Покупатель">${o.user_id ? html`<a href="/admin/users/${o.user_id}" title="${o.email}">${o.email}</a>` : '—'}</span>
        <span data-label="Магазин">${o.store_id ? html`<a href="/admin/sellers/${o.store_id}">${o.store_name}</a>` : html`<span class="sz-muted">RESET</span>`}</span>
        <span class="sz-num" data-label="Сумма"><b>${rub(o.amount)}</b>${o.refund_amount ? html`<small class="ad-neg">−${rub(o.refund_amount)}</small>` : ''}</span><span data-label="Статус">${pill(OST[o.status] || { label: o.status, tone: 'gray' })}</span></div>`)}</div>${pager(base, Q, d, [20, 50, 100])}`
      : empty(I.bag, filtered || P.status ? 'Ничего не нашли' : 'Заказов пока нет', filtered ? 'Измените фильтры.' : '')}` });
});

export const msgWho = { buyer: 'Покупатель', seller: 'Продавец', system: 'Система', support: 'Поддержка' };
// Чат: в общем чате покупатель слева, продавец и поддержка справа. В личной колонке спора (side) клиент слева, поддержка справа
// Разбор 28: как в чатах сайта — время в углу сообщения, дата разделителем посередине при смене дня
const MSK = 'Europe/Moscow';
const dayKey = (t) => new Date(t).toLocaleDateString('ru-RU', { timeZone: MSK });
const dayLabel = (t) => { const k = dayKey(t); const now = Date.now(); if (k === dayKey(now)) return 'Сегодня'; if (k === dayKey(now - 86_400_000)) return 'Вчера'; const d = new Date(t); return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: MSK, ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }); };
const hhmm = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: MSK });
export const chatHtml = (msgs, { side = null, legend = true, duo = false, empty = 'Сообщений нет.' } = {}) => { let last = ''; return html`<div class="ad-chat ${side ? 'is-side' : ''} ${duo ? 'is-duo' : ''}" data-ad-scroll data-lightbox>${legend ? html`<div class="ad-legend"><i class="c-blue">Слева покупатель</i><span><i class="c-orange">Справа продавец</i> · <i class="c-violet">поддержка</i></span></div>` : ''}${msgs.length ? msgs.map((m) => {
  const who = m.kind === 'support' ? 'support' : m.sender;
  const name = who === 'support' && m.actor ? `Поддержка · ${AC.staffOf(m.actor).nick}` : msgWho[who] || who;
  const k = dayKey(m.created_at); const sep = k !== last ? html`<div class="ad-day"><span>${dayLabel(m.created_at)}</span></div>` : ''; last = k;
  const imgs = m.images ? (() => { try { return JSON.parse(m.images || '[]'); } catch { return []; } })() : [];
  return html`${sep}<div class="ad-msg is-${who}"><div class="ad-msg-h"><b>${name}</b></div>${m.body && String(m.body).trim() && m.body !== 'Поддержка:' ? html`<p>${who === 'support' ? String(m.body).replace(/^Поддержка:\s*(.)/, (_, c) => c.toUpperCase()) : m.body}</p>` : ''}${m.deleted_body ? html`<p class="ad-msg-del" data-tip="Удалено автором, видно только поддержке">${m.deleted_body}</p>` : ''}
    ${imgs.length ? html`<div class="ad-msg-imgs">${imgs.map((src) => html`<a href="${src}" target="_blank" rel="noopener" data-no-spa><img class="ad-msg-img" src="${src}" alt="Фото"></a>`)}</div>` : ''}<time class="ad-msg-t" title="${fmtDT(m.created_at)}">${m.note ? `${m.note} · ` : ''}${hhmm(m.created_at)}</time></div>`;
}) : html`<p class="sz-muted ad-chat-empty">${empty}</p>`}</div>`; };
export function orderMoney(o) {
  const v = S.orderView(o);
  return kv([['Оплачено покупателем', html`<b>${rub(o.amount)}</b>`], ['Комиссия площадки', rub(v.fee)], ['Продавцу', rub(v.net)], o.refund_amount ? ['Возвращено покупателю', html`<b class="ad-neg">${rub(o.refund_amount)}</b>${o.refund_sent_at ? ' · отправлено' : ' · нужно отправить'}`] : null]);
}
adminV2.get('/orders/:id', (req, res) => {
  const o = db.prepare('SELECT o.*, s.name AS store_name, u.email FROM orders o LEFT JOIN stores s ON s.id = o.store_id LEFT JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(req.params.id);
  if (!o) return res.status(404).send('Не найдено');
  const v = S.orderView(o); const base = `/admin/orders/${o.id}`;
  const msgs = db.prepare('SELECT * FROM order_messages WHERE order_id = ? ORDER BY id').all(o.id);
  const dsp = db.prepare('SELECT * FROM order_disputes WHERE order_id = ?').get(o.id);
  const nts = AC.notes(`order:${o.id}`);
  const canRefund = o.store_id && o.refund_amount == null && ['paid', 'delivered', 'completed', 'dispute'].includes(o.status);
  const canDispute = o.store_id && o.user_id && o.refund_amount == null && ['paid', 'delivered', 'completed'].includes(o.status) && !(dsp && dsp.status === 'open');
  send(req, res, { title: `Заказ № ${v.number}`, active: 'orders', body: html`
    <a class="ad-back" href="/admin/orders">${I.back} Заказы</a>
    <div class="ad-hero sz-card">${thumb(v.image, 'sz-thumb ad-thumb-lg')}
      <div class="ad-hero-t"><h1 class="sz-h1">Заказ № ${v.number}</h1><div class="ad-hero-m">${pill(OST[o.status] || { label: o.status, tone: 'gray' })}${copyId(o.id)}<span>${v.title}${v.variant ? ` · ${v.variant}` : ''}</span></div></div>
      <div class="ad-hero-acts">${curSwitch(req)}${dsp && dsp.status === 'open' ? html`<a class="sz-btn sz-btn-ink" href="/admin/support?open=dispute:${o.id}">${A.scale} Решить спор</a>` : ''}
        ${canDispute ? html`<button type="button" class="sz-btn sz-btn-line" data-modal-open="mkdisp">${A.scale} Открыть спор</button>` : ''}
        ${canRefund ? html`<button type="button" class="sz-btn sz-btn-line" data-modal-open="refund">${I.refund} Вернуть деньги покупателю</button>` : ''}</div>
    </div>
    <div class="ad-order">
      <section class="sz-card ad-order-chat"><div class="sz-card-h"><h2 class="sz-h2">Переписка покупателя и продавца</h2><span class="sz-muted">${msgs.length}</span></div>${chatHtml(msgs)}
        ${o.store_id ? html`<form method="post" action="${base}/say" class="ad-say"><textarea name="body" rows="1" maxlength="2000" placeholder="Написать в чат заказа от поддержки — увидят обе стороны" required data-grow></textarea><button class="sz-btn sz-btn-ink">${I.send}</button></form>` : ''}</section>
      <aside class="ad-order-side">
        <section class="sz-card"><h2 class="sz-h2">Деньги</h2>${orderMoney(o)}</section>
        <section class="sz-card"><h2 class="sz-h2">Участники</h2>${kv([['Покупатель', o.user_id ? html`<a href="/admin/users/${o.user_id}">${o.email}</a>` : '—'], ['Магазин', o.store_id ? html`<a href="/admin/sellers/${o.store_id}">${o.store_name}</a>` : 'RESET (Digiseller)'], ['Выдача', v.deliveryType === 'manual' ? 'Ручная' : 'Автоматическая']])}</section>
        <section class="sz-card"><h2 class="sz-h2">Как шёл заказ</h2><ul class="ad-steps">${[['Создан', o.created_at], ['Оплачен', o.paid_at], ['Доставлен', o.delivered_at], ['Завершён', o.completed_at], dsp ? [dsp.kind === 'dispute' ? 'Открыт спор' : 'Запрошен возврат', dsp.created_at] : null, o.refund_sent_at ? ['Деньги отправлены покупателю', o.refund_sent_at] : null].filter(Boolean)
          .map(([t, at]) => html`<li class="${at ? 'is-done' : ''}"><i></i><span>${t}</span><time>${at ? fmtDT(at) : '—'}</time></li>`)}</ul></section>
        ${v.delivery ? html`<section class="sz-card"><h2 class="sz-h2">Что выдано покупателю</h2><pre class="ad-pre">${v.delivery.value}</pre></section>` : ''}
        <section class="sz-card"><h2 class="sz-h2">Заметки команды ${tip('Видят только сотрудники. Покупатель и продавец не видят.')}</h2>
          ${nts.map((n) => html`<div class="ad-note">${staffChip(n.actor)}<time>${fmtDT(n.created_at)}</time><p>${n.body}</p></div>`)}
          <form method="post" action="${base}/note" class="ad-say"><textarea name="body" rows="1" maxlength="2000" placeholder="Служебная заметка" required data-grow></textarea><button class="sz-btn sz-btn-line">${I.plus}</button></form></section>
      </aside>
    </div>
    ${canRefund ? refundModal(o, base) : ''}
    ${canDispute ? modalTpl('mkdisp', 'Открыть спор по заказу', html`<p class="sz-muted">Обычно спор открывает покупатель сам. Открывайте вручную, если покупатель написал в поддержку, а не в спор, или вы сами заметили проблему. Деньги продавца заморозятся до решения. Продавец увидит в чате заказа строку «По заказу открыт спор», покупатель её не видит.</p>
      <label class="sz-field"><span>Причина</span><select name="why">${Object.entries(DISPUTE_REASONS).map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select></label>
      <label class="sz-field"><span>Что случилось <small class="sz-muted">— необязательно, видит только поддержка</small></span><textarea name="text" rows="3" maxlength="1000" data-grow placeholder="Например: покупатель написал на почту, что ключ не активируется"></textarea></label>`, `${base}/dispute`, 'Открыть спор') : ''}` });
});
// Разбор 20: поддержка сама открывает спор по заказу (от имени покупателя)
adminV2.post('/orders/:id/dispute', form, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id); const base = `/admin/orders/${req.params.id}`;
  if (!o || !o.store_id || !o.user_id) return back(res, base, null, 'По этому заказу спор открыть нельзя.');
  if (o.refund_amount != null || !['paid', 'delivered', 'completed'].includes(o.status)) return back(res, base, null, 'Спор можно открыть только по оплаченному заказу без возврата.');
  const d = db.prepare('SELECT * FROM order_disputes WHERE order_id = ?').get(o.id);
  if (d && d.status === 'open') return res.redirect(`/admin/support?type=dispute&open=dispute:${o.id}`);
  const why = DISPUTE_REASONS[req.body.why] ? req.body.why : 'other'; const text = str(req.body.text, 1000) || null; const t = now();
  tx(() => {
    if (d) db.prepare("UPDATE order_disputes SET kind = 'dispute', reason = ?, text = ?, prev_status = ?, status = 'open', closed_at = NULL, created_at = ? WHERE order_id = ?").run(why, text, o.status, t + 1, o.id);
    else db.prepare("INSERT INTO order_disputes (order_id, user_id, kind, reason, text, prev_status, created_at) VALUES (?,?,'dispute',?,?,?,?)").run(o.id, o.user_id, why, text, o.status, t + 1); // +1 мс: сразу в «Ждут ответа»
    db.prepare("UPDATE orders SET status = 'dispute', updated_at = ? WHERE id = ?").run(t, o.id);
    db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, kind) VALUES (?, 'system', 'По заказу открыт спор', ?, 'dispute_open')").run(o.id, t);
  });
  S.event(o.store_id, 'dispute', `Поддержка открыла спор по заказу № ${orderNo(o.id)}`, DISPUTE_REASONS[why], o.id);
  AC.setCase(`dispute:${o.id}`, { done_at: null, outcome: null, assignee: req.user.email });
  AC.audit(req, 'Открыл спор по заказу', { area: 'disputes', type: 'order', id: o.id, label: `№ ${orderNo(o.id)}`, reason: DISPUTE_REASONS[why] });
  res.redirect(`/admin/support?type=dispute&open=dispute:${o.id}`);
});
// Разбор 11.31–11.33: сумма или процент (от 1 ₽ до суммы заказа), кто сколько теряет, куда уходит комментарий, комиссия платёжки
export const refundModal = (o, base, tplName = 'refund') => {
  const fpct = (() => { try { return JSON.parse(o.raw || '{}')?.snapshot?.fee_pct ?? 0; } catch { return 0; } })();
  const psp = Number(setting('finance_psp_fee_pct')) || 0; const total = Number(o.amount);
  return html`<template data-modal-tpl="${tplName}"><form method="post" action="${base}/refund" class="ad-mform" data-refund data-total="${total}" data-fee="${fpct}" data-psp="${psp}">
  <h2 class="sz-h2">Вернуть деньги покупателю</h2>
  <div class="ad-refund-kind"><label><input type="radio" name="kind" value="full" checked data-refund-kind><span><b>Всю сумму</b><small>${rub(total)}</small></span></label>${setting('finance_partial_refund') ? html`<label><input type="radio" name="kind" value="part" data-refund-kind><span><b>Часть</b><small>сумма или процент</small></span></label>` : ''}</div>
  <div class="ad-refund-amt" data-refund-amt hidden><label class="sz-field"><span>Сумма, ₽</span><input name="amount" inputmode="decimal" data-ref-sum placeholder="от 1 до ${total}"></label><span class="ad-refund-or">или</span>
    <label class="sz-field"><span>Процент</span><input inputmode="decimal" data-ref-pct placeholder="от 1 до 100"></label>
    <div class="ad-chips">${[10, 25, 50, 75].map((p) => html`<button type="button" class="ad-chip-f" data-ref-quick="${p}">${p}%</button>`)}</div>
    <small class="sz-muted ad-block">Можно от 1 ₽ до ${rub(total)}. У продавца в кабинете то же ограничение.</small></div>
  <div class="ad-ref-sum" data-ref-out><div><span>Покупатель получит</span><b data-o="buyer">${rub(total)}</b></div><div><span>Спишется с продавца</span><b data-o="seller">${rub(Math.round(total * (100 - fpct)) / 100)}</b></div>
    <div><span>Комиссия площадки ${fpct}% вернётся покупателю</span><b data-o="fee">${rub(Math.round(total * fpct) / 100)}</b></div>
    <div><span>Платёжная система ${String(psp).replace(".", ",")}% ${tip('Сколько платёжка взяла при оплате. При возврате она обычно эту комиссию не отдаёт — это расход площадки. Ставка меняется в Настройки → Финансы.')}</span><b data-o="psp">≈ ${rub(Math.round(total * psp) / 100)}</b></div></div>
  <label class="sz-field"><span>Комментарий</span><div class="ad-fills">${['Ключ оказался активирован, замены нет', 'Товар не выдан вовремя', 'Товар не соответствует описанию', 'Продавец согласился на возврат'].map((t) => html`<button type="button" class="ad-fill" data-fill="${t}" data-fill-one>${t}</button>`)}</div><textarea name="reason" rows="2" maxlength="300" data-fill-to data-def="Поддержка проверила заказ и вернула деньги покупателю." placeholder="Если оставить пустым: «Поддержка проверила заказ и вернула деньги покупателю.»"></textarea><small class="sz-muted">Уйдёт в чат заказа: его увидят покупатель и продавец. Ещё он сохранится в журнале действий.</small></label>
  <p class="sz-muted ad-small">После этого отправьте деньги покупателю через платёжную систему и отметьте это в разделе <a href="/admin/refunds">«Возвраты»</a>.</p>
  <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn sz-btn-ink">Вернуть деньги</button></div></form></template>`;
};
export function doRefund(req, orderId) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!o) return { ok: false, error: 'Заказ не найден.' };
  const reason = str(req.body.reason, 300);
  if (!o.store_id) { // товар самой RESET (оплата через Digiseller): отмечаем возврат, деньги возвращаются в кабинете Digiseller
    if (o.refund_amount != null) return { ok: false, error: 'Возврат по заказу уже оформлен.' };
    db.prepare("UPDATE orders SET status = 'refunded', refund_amount = amount, updated_at = ? WHERE id = ?").run(now(), o.id);
    db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at) VALUES (?, 'system', ?, ?)").run(o.id, `Поддержка оформила возврат ${o.amount} ₽.`, now());
    AC.audit(req, `Оформил возврат ${o.amount} ₽ (заказ RESET, вернуть в Digiseller)`, { area: 'refunds', type: 'order', id: o.id, label: `№ ${orderNo(o.id)}`, reason, before: { status: o.status }, after: { refund: o.amount } });
    return { ok: true };
  }
  const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(o.store_id);
  const r = S.sellerRefund(store, o.id, `Решение поддержки${reason ? `: ${reason}` : ''}`, req.body.kind === 'part' && setting('finance_partial_refund') ? String(req.body.amount || '') : '');
  if (!r.ok) return r;
  const after = db.prepare('SELECT refund_amount FROM orders WHERE id = ?').get(o.id).refund_amount;
  AC.audit(req, `Вернул покупателю ${after} ₽`, { area: 'refunds', type: 'order', id: o.id, label: `№ ${orderNo(o.id)}`, reason, before: { status: o.status }, after: { refund: after } });
  return { ok: true };
}
adminV2.post('/orders/:id/refund', form, (req, res) => { const r = doRefund(req, req.params.id); back(res, `/admin/orders/${req.params.id}`, r.ok && 'refund', r.error); });
export function supportSay(req, orderId, body, images = []) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId); const t = str(body, 2000);
  if (!o || (!t && !images.length)) return false;
  db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, kind, images) VALUES (?, 'system', ?, ?, 'support', ?)").run(o.id, t ? `Поддержка: ${t}` : 'Поддержка:', now(), images.length ? JSON.stringify(images) : null);
  if (o.store_id) S.event(o.store_id, 'support', 'Поддержка написала в чат заказа', (t || 'Фото').slice(0, 140), o.id);
  return true;
}
adminV2.post('/orders/:id/say', form, (req, res) => { supportSay(req, req.params.id, req.body.body); back(res, `/admin/orders/${req.params.id}`, 'sent'); });
adminV2.post('/orders/:id/note', form, (req, res) => { if (str(req.body.body)) AC.addNote(`order:${req.params.id}`, req.user.email, req.body.body); back(res, `/admin/orders/${req.params.id}`, 'note'); });

// ---------- Финансы (12.13) ----------
const FIN_P = ['tab', 'q', 'type', 'store', 'from', 'to', 'amin', 'amax', 'page', 'size'];
const FTYPE = { sale: 'Продажа (продавцу)', payout: 'Вывод продавцу', payout_return: 'Вывод отклонён', refund: 'Возврат покупателю', ad: 'Оплата рекламы', ad_refund: 'Возврат за рекламу', topup: 'Пополнение баланса' };
// Подсказки перед выплатой: открытые споры, новые реквизиты, свежий магазин
function payChecks(p) {
  const disputes = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND status = 'dispute'").get(p.store_id).n;
  const usedBefore = db.prepare("SELECT 1 FROM store_payouts WHERE store_id = ? AND details = ? AND status = 'paid' AND id <> ?").get(p.store_id, p.details, p.id);
  const st = db.prepare('SELECT created_at FROM stores WHERE id = ?').get(p.store_id);
  const young = st && Date.now() - st.created_at < 7 * 86_400_000;
  const chips = [disputes ? ['bad', `Открытых споров: ${disputes}`] : ['ok', 'Споров нет'], usedBefore ? ['ok', 'Счёт уже получал выплаты'] : ['warn', 'Новый счёт, проверьте'], young ? ['warn', 'Магазину меньше недели'] : null].filter(Boolean);
  return html`<span class="ad-pchk">${chips.map(([k, t]) => html`<i class="is-${k}">${t}</i>`)}</span>`;
}
adminV2.get('/finance', (req, res) => {
  const P = params(req.query, FIN_P); const base = '/admin/finance';
  if (P.tab === 'payouts') {
    const all = S.allPayouts(); const ST = { pending: 'Ждут выплаты', paid: 'Выплачены', rejected: 'Отклонены', all: 'Все' };
    const st = ST[P.type] ? P.type : 'pending'; const cnt = (k) => (k === 'all' ? all.length : all.filter((p) => p.status === k).length);
    const q = P.q.toLowerCase(); let pays = st === 'all' ? all : all.filter((p) => p.status === st);
    if (q) pays = pays.filter((p) => `${p.store_name} ${p.details} ${orderNo(p.id)}`.toLowerCase().includes(q));
    const feePct = Number(setting('finance_payout_fee_pct')) || 0; const net = (p) => Math.round(p.amount * (100 - feePct)) / 100;
    const waitSum = all.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amount, 0);
    const payModal = (p) => modalTpl(`paid-${p.id}`, `Выплатить ${p.store_name}`, html`<div class="ad-paysteps">
        <p class="ad-h3">1. Переведите деньги</p>
        <div class="ad-payreq"><span>Способ</span><b>${S.PAYOUT_METHODS[p.method]}</b>
          <span>Реквизиты</span><b class="sz-mono">${p.details} <button type="button" class="sz-btn sz-btn-line ad-btn-xs" data-copy="${p.details}">Копировать</button></b>
          <span>Сумма к переводу</span><b>${rub(net(p))} <button type="button" class="sz-btn sz-btn-line ad-btn-xs" data-copy="${String(net(p))}">Копировать</button></b>
          ${feePct ? html`<span>Комиссия за вывод</span><b>${feePct}% · ${rub(p.amount - net(p))} (заявка ${rub(p.amount)})</b>` : ''}</div>
        ${payChecks(p)}
        <p class="ad-h3">2. Отметьте, что перевели</p>
        <label class="sz-field"><span>Комментарий для продавца (необязательно)</span><input name="note" maxlength="200" placeholder="Например: перевод № 4821, Тинькофф"></label>
        <input type="hidden" name="action" value="paid"></div>`, `/admin/finance/payouts/${p.id}`, 'Я перевёл, отметить выплаченной');
    return send(req, res, { title: 'Финансы', active: 'finance', body: html`${pageHead('Финансы', curSwitch(req))}
      ${tabs(base, [['', 'Операции'], ['payouts', 'Заявки на вывод', cnt('pending')]], 'payouts')}
      <div class="ad-stats ad-stats-3">${[['Ждут выплаты', rub(waitSum), `${cnt('pending')} заявок`], ['Выплачено за 30 дней', rub(all.filter((p) => p.status === 'paid' && p.processed_at > Date.now() - 30 * 86_400_000).reduce((s, p) => s + p.amount, 0)), ''], ['Комиссия за вывод', `${feePct}%`, feePct ? 'удерживается из суммы' : 'перевод за счёт площадки']].map(([t, v, s2]) => html`<div class="sz-card ad-kpi"><small>${t}</small><b>${v}</b>${s2 ? html`<span>${s2}</span>` : ''}</div>`)}</div>
      <form class="sz-filters" method="get" action="${base}"><input type="hidden" name="tab" value="payouts">
        <div class="sz-seg">${Object.entries(ST).map(([k, t]) => html`<a class="${st === k ? 'is-on' : ''}" href="${base}?tab=payouts&type=${k}">${t} ${cnt(k)}</a>`)}</div><input type="hidden" name="type" value="${st}">
        <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Магазин, реквизиты или № заявки" data-debounce aria-label="Поиск"></label></form>
      ${pays.length ? html`<div class="sz-card sz-table ad-t-pay"><div class="sz-tr sz-th"><span>Заявка</span><span>Магазин</span><span class="sz-num">Сумма</span><span>Куда перевести</span><span>Статус</span><span></span></div>
        ${pays.map((p) => html`<div class="sz-tr"><span>${fmtDT(p.created_at)}<small class="sz-muted ad-block">№ ${orderNo(p.id)}</small></span><a href="/admin/sellers/${p.store_id}">${p.store_name}</a><b class="sz-num">${rub(p.amount)}</b>
        <span>${S.PAYOUT_METHODS[p.method]}<br><span class="sz-mono">${p.details}</span>${p.status === 'pending' ? payChecks(p) : ''}</span><span>${pill(S.PAYOUT_STATUS[p.status])}${p.processed_at ? html`<small class="sz-muted ad-block">${fmtDT(p.processed_at)}</small>` : ''}${p.admin_note ? html`<small class="sz-muted ad-block">${p.admin_note}</small>` : ''}</span>
        <span class="sz-acts">${p.status === 'pending' ? html`<button type="button" class="sz-btn sz-btn-main" data-modal-open="paid-${p.id}">Выплатить</button><button type="button" class="sz-btn sz-btn-ghost" data-modal-open="rej-${p.id}">Отклонить</button>
          ${payModal(p)}
          ${modalTpl(`rej-${p.id}`, 'Отклонить заявку', html`<p class="sz-muted">${rub(p.amount)} вернутся на баланс продавца.</p><label class="sz-field"><span>Причина для продавца</span><input name="note" maxlength="200" required></label><input type="hidden" name="action" value="reject">`, `/admin/finance/payouts/${p.id}`, 'Отклонить')}` : ''}</span></div>`)}</div>`
        : empty(I.wallet, q ? 'Ничего не нашли' : st === 'pending' ? 'Все заявки выплачены' : 'Заявок нет', '')}
      <details class="sz-card ad-howto"><summary class="sz-h2">Как работает выплата</summary>
        <p class="ad-p">Сайт сам деньги не переводит. Продавец создаёт заявку, сумма сразу снимается с его баланса. Вы переводите деньги сами (карта, СБП или кабинет платёжки) по реквизитам из окна «Выплатить» и жмёте «Я перевёл». Продавец видит статус «Выполнен».</p>
        <p class="sz-muted ad-small">Подсказки в строке: открытые споры, новый счёт, молодой магазин. Если что-то подозрительно, нажмите «Отклонить» и напишите причину: сумма вернётся на баланс продавца. Комиссия за вывод настраивается в <a href="/admin/settings?g=finance">Настройки → Финансы</a>.</p></details>` });
  }
  const [a, b] = dateRange(P); const B = Number.isFinite(b) ? b : 8.64e15;
  let rows = [
    ...db.prepare('SELECT l.store_id, l.kind, l.amount, l.order_id, l.note, l.created_at FROM store_ledger l WHERE l.created_at >= ? AND l.created_at <= ?').all(a, B),
    ...db.prepare("SELECT store_id, 'refund' AS kind, amount, order_id, note, created_at FROM store_refunds WHERE created_at >= ? AND created_at <= ?").all(a, B),
    ...db.prepare('SELECT store_id, kind, amount, NULL AS order_id, note, created_at FROM store_ad_money WHERE created_at >= ? AND created_at <= ?').all(a, B),
  ];
  const names = Object.fromEntries(db.prepare('SELECT id, name FROM stores').all().map((s) => [s.id, s.name]));
  rows.forEach((r) => { r.store = names[r.store_id] || '—'; r.no = r.order_id ? orderNo(r.order_id) : ''; });
  if (FTYPE[P.type]) rows = rows.filter((r) => r.kind === P.type);
  if (P.store) rows = rows.filter((r) => r.store_id === P.store);
  if (P.amin) rows = rows.filter((r) => Math.abs(r.amount) >= Number(P.amin)); if (P.amax) rows = rows.filter((r) => Math.abs(r.amount) <= Number(P.amax));
  const q = P.q.toLowerCase().replace(/^№\s*/, '');
  if (q) rows = rows.filter((r) => `${r.no} ${r.order_id || ''} ${r.store} ${r.note || ''}`.toLowerCase().includes(q));
  rows.sort((x, y) => y.created_at - x.created_at);
  const ord = db.prepare('SELECT COALESCE(SUM(amount),0) AS s, COALESCE(SUM(refund_amount),0) AS r, COUNT(*) AS n FROM orders WHERE paid_at IS NOT NULL AND created_at >= ? AND created_at <= ?').get(a, B);
  const toSellers = db.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM store_ledger WHERE kind = 'sale' AND created_at >= ? AND created_at <= ?").get(a, B).s;
  const storeOrd = db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM orders WHERE paid_at IS NOT NULL AND store_id IS NOT NULL AND created_at >= ? AND created_at <= ?').get(a, B).s;
  const paid = db.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM store_payouts WHERE status = 'paid' AND processed_at >= ? AND processed_at <= ?").get(a, B).s;
  const d = paginate(rows, P, [50, 100, 200]); const Q = { ...P, page: '' };
  const stores = db.prepare('SELECT id, name FROM stores ORDER BY name').all(); const filtered = ['q', 'type', 'store', 'from', 'to', 'amin', 'amax'].some((k) => P[k]);
  send(req, res, { title: 'Финансы', active: 'finance', body: html`${pageHead('Финансы', curSwitch(req))}
    ${tabs(base, [['', 'Операции'], ['payouts', 'Заявки на вывод', db.prepare("SELECT COUNT(*) AS n FROM store_payouts WHERE status = 'pending'").get().n]], '')}
    <div class="ad-stats ad-stats-5">${[['Оборот', rub(ord.s), `${ord.n} заказов`], ['Комиссия площадки', rub(Math.round((storeOrd - toSellers) * 100) / 100), 'с продаж продавцов'], ['Продавцам', rub(toSellers), 'после комиссии'], ['Возвраты', rub(ord.r), ''], ['Выплачено продавцам', rub(paid), '']].map(([t, v, s]) => html`<div class="sz-card ad-kpi"><small>${t}</small><b>${v}</b>${s ? html`<span>${s}</span>` : ''}</div>`)}</div>
    <form class="sz-filters" method="get" action="${base}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Номер заказа, магазин или комментарий" data-debounce aria-label="Поиск"></label>
      <select name="type" data-autosubmit aria-label="Тип"><option value="">Все операции</option>${Object.entries(FTYPE).map(([k, t]) => html`<option value="${k}" ${P.type === k ? 'selected' : ''}>${t}</option>`)}</select>
      <select name="store" data-autosubmit data-search aria-label="Магазин"><option value="">Все магазины (${stores.length})</option>${stores.map((s) => html`<option value="${s.id}" ${P.store === s.id ? 'selected' : ''}>${s.name}</option>`)}</select>
      <span class="ad-range" data-tip="Сумма от и до"><input name="amin" value="${P.amin}" inputmode="decimal" placeholder="Сумма от" data-debounce aria-label="Сумма от"><span>—</span><input name="amax" value="${P.amax}" inputmode="decimal" placeholder="до" data-debounce aria-label="Сумма до"></span>
      ${dateInputs(P)}${resetLink(base, filtered)}
    </form>
    ${d.list.length ? html`<div class="sz-card sz-table ad-t-ledger"><div class="sz-tr sz-th"><span>Когда</span><span>Операция</span><span>Магазин и заказ</span><span class="sz-num">Сумма</span></div>
      ${d.list.map((r) => html`<div class="sz-tr"><span>${fmtDT(r.created_at)}</span><span>${FTYPE[r.kind] || r.kind}<small class="sz-muted ad-block">${r.note || ''}</small></span>
        <span><a href="/admin/sellers/${r.store_id}">${r.store}</a>${r.order_id ? html` · <a href="/admin/orders/${r.order_id}">№ ${r.no}</a>` : ''}</span><b class="sz-num ${r.amount < 0 ? 'ad-neg' : ''}">${r.amount > 0 ? '+' : ''}${rub(r.amount)}</b></div>`)}</div>${pager(base, Q, d, [50, 100, 200])}`
      : empty(I.wallet, filtered ? 'Ничего не нашли' : 'Операций пока нет', '')}` });
});
adminV2.post('/finance/payouts/:id', form, (req, res) => {
  const p = db.prepare('SELECT p.*, s.name FROM store_payouts p JOIN stores s ON s.id = p.store_id WHERE p.id = ?').get(req.params.id);
  if (!p) return res.redirect('/admin/finance?tab=payouts');
  const act = req.body.action === 'paid' ? 'paid' : 'reject';
  S.processPayout(p.id, act, req.body.note);
  AC.audit(req, act === 'paid' ? `Выплатил продавцу ${p.amount} ₽` : `Отклонил вывод ${p.amount} ₽`, { area: 'finance', type: 'store', id: p.store_id, label: p.name, reason: str(req.body.note) || null });
  back(res, '/admin/finance?tab=payouts', 'saved');
});

// ---------- Реклама (12.14) ----------
// Разбор 11.19–11.23: сводка как дашборд (период, график, расходы по товарам/магазинам/дням как на GGSEL),
// «Сейчас в рекламе» с поиском и фильтрами, режимы — тумблерами прямо здесь, вес каскада скрыт.
const ADS_P = ['tab', 'period', 'from', 'to', 'g', 'q', 'store', 'page', 'size', 'day', 'span', 'where', 'top', 'st', 'sort', 'step', 'ct'];
const adDay = (t) => new Date(t + 3 * 3_600_000).toISOString().slice(0, 10);
const HR = 3_600_000; const DY = 24 * HR;
// Разбор 18: шаг графика дохода. Реклама оплачивается за сутки и отрабатывает каждый час показа,
// поэтому по часам показываем отработанную часть: ставка дня ÷ 24 за каждый прошедший час.
const STEPS = { h: ['По часам', HR], h3: ['По 3 часа', 3 * HR], h6: ['По 6 часов', 6 * HR], d: ['По дням', DY], w: ['По неделям', 7 * DY], m: ['По месяцам', 0] };
const stepsFor = (days) => Object.keys(STEPS).filter((k) => { const n = k === 'm' ? days / 30 : (days * DY) / STEPS[k][1]; return n >= 2 && n <= 400 && !(k === 'm' && days < 60) && !(k === 'w' && days < 14); });
const stepDefault = (days) => (days <= 2 ? 'h' : days <= 8 ? 'h3' : days <= 45 ? 'd' : 'w');
adminV2.get('/ads', (req, res) => {
  const P = params(req.query, ADS_P); const base = '/admin/ads'; const s = ADS.AD;
  const tab = ['sum', 'now', 'stop', 'set'].includes(P.tab) ? P.tab : '';
  const link = (patch) => qs(base, { ...P, page: '', ...patch });
  const list = ADS.adminList();
  const nRun = list.filter((x) => x.today_bid > 0).length;
  const head = html`${pageHead('Реклама', html`${curSwitch(req)}<form method="post" action="/admin/ads/toggle" class="ad-qtgl" data-tip="Выключите, чтобы остановить показы и приём новых ставок"><input type="hidden" name="key" value="enabled"><input type="hidden" name="back" value="${link({})}"><input type="hidden" name="on" value="0"><span>Реклама ${s.enabled ? 'включена' : 'выключена'}</span>${toggle('on', s.enabled, 'data-autosubmit')}</form>`, 'Закрытый аукцион на день: места по убыванию ставки, день начинается в 00:00 по Москве.')}
    ${tabs(base, [['', 'Ставки по дням'], ['sum', 'Сводка и топ магазинов'], ['now', 'Сейчас в рекламе', nRun], ['stop', 'Остановленные', ADS.adminStopped().length], ['set', 'Режимы и настройки']], tab)}`;
  const stores = db.prepare('SELECT DISTINCT s.id, s.name FROM ad_days d JOIN stores s ON s.id = d.store_id ORDER BY s.name').all();
  const storeSel = (list2 = stores) => html`<select name="store" data-autosubmit data-search aria-label="Магазин"><option value="">Все магазины (${list2.length})</option>${list2.map((x) => html`<option value="${x.id}" ${P.store === x.id ? 'selected' : ''}>${x.name}</option>`)}</select>`;
  const qIn = (ph = 'Товар или магазин') => html`<label class="sz-search-in ad-qs">${I.search}<input type="search" name="q" value="${P.q}" placeholder="${ph}" data-debounce aria-label="Поиск"></label>`;
  const catName = (id) => { const c = db.prepare('SELECT name, parent_id FROM categories WHERE id = ?').get(id); if (!c) return '—'; const pn = c.parent_id ? db.prepare('SELECT name FROM categories WHERE id = ?').get(c.parent_id)?.name : null; return pn ? `${pn} › ${c.name}` : c.name; };
  const catsOf = (items) => [...new Set(items.map((x) => x.category_id).filter(Boolean))].map((id) => ({ id, name: catName(id) })).sort((a2, b2) => a2.name.localeCompare(b2.name, 'ru'));
  const catSel = (cats, cur, all) => html`<select name="where" data-autosubmit data-search aria-label="Категория"><option value="">${all}</option>${cats.map((c) => html`<option value="${c.id}" ${cur === c.id ? 'selected' : ''}>${c.name}</option>`)}</select>`;
  const hid = (k) => (P[k] ? html`<input type="hidden" name="${k}" value="${P[k]}">` : '');
  // «Сбросить» с подписью, что именно сбросится; остальные настройки вкладки остаются
  const reset = (url, what, on) => (on ? html`<a class="ad-reset" href="${url}" data-tip="Сбросит: ${what}. Остальное на вкладке останется как есть">${I.x}Сбросить ${what}</a>` : '');
  if (tab === 'now') {
    const q = P.q.toLowerCase(); let rows = list;
    const cats = catsOf(list); const where = cats.some((c) => c.id === P.where) ? P.where : '';
    const st = ['plan', 'all'].includes(P.st) ? P.st : 'run';
    if (q) rows = rows.filter((x) => `${x.title} ${x.store} ${x.cat}`.toLowerCase().includes(q));
    if (P.store) rows = rows.filter((x) => x.store_id === P.store);
    if (where) rows = rows.filter((x) => x.category_id === where);
    const cnt = { run: rows.filter((x) => x.today_bid > 0).length, plan: rows.filter((x) => !x.today_bid && x.reserved > 0).length, all: rows.length };
    if (st === 'run') rows = rows.filter((x) => x.today_bid > 0); else if (st === 'plan') rows = rows.filter((x) => !x.today_bid && x.reserved > 0);
    if (P.sort === 'plan') rows = [...rows].sort((x, y) => y.reserved - x.reserved); else if (P.sort === 'long') rows = [...rows].sort((x, y) => y.plan_days - x.plan_days);
    const d = paginate(rows, P, [50, 100, 200]); const on = P.q || P.store || where;
    const sumT = rows.reduce((n, x) => n + x.today_bid, 0); const sumP = rows.reduce((n, x) => n + x.reserved, 0);
    return send(req, res, { title: 'Реклама', active: 'ads', body: html`${head}
      <form class="sz-filters ad-f" method="get" action="${base}"><input type="hidden" name="tab" value="now">${hid('st')}
        <div class="sz-seg">${[['', `Идут сегодня`, cnt.run], ['plan', 'Только запланированы', cnt.plan], ['all', 'Все', cnt.all]].map(([k, t2, n]) => html`<a href="${link({ st: k })}" class="${(st === 'run' ? '' : st) === k ? 'is-on' : ''}">${t2} <small>${n}</small></a>`)}</div>
        ${qIn('Товар, магазин или категория')}${storeSel()}${catSel(cats, where, 'Все категории')}
        <select name="sort" data-autosubmit aria-label="Сортировка"><option value="">По ставке сегодня</option><option value="plan" ${P.sort === 'plan' ? 'selected' : ''}>По сумме вперёд</option><option value="long" ${P.sort === 'long' ? 'selected' : ''}>По числу дней вперёд</option></select>
        ${reset(link({ q: '', store: '', where: '' }), 'поиск, магазин и категорию', on)}${pagerTop((x) => link(x), {}, d)}</form>
      <p class="sz-muted ad-p">${rows.length} ${rows.length === 1 ? 'ставка' : 'ставок'} (товар × категория) · сегодня ${rub(Math.round(sumT))} · запланировано вперёд ${rub(Math.round(sumP))}</p>
      ${d.list.length ? html`<div class="sz-card sz-table ad-tbl ad-t-ads"><div class="sz-tr sz-th"><span>Товар</span><span>Магазин</span><span>Где</span><span>Сегодня</span><span>Запланировано вперёд ${tip('Сколько дней после сегодняшнего уже запланировано, до какой даты и на какую сумму. Деньги спишутся в 00:00 каждого дня.')}</span><span></span></div>
        ${d.list.map((x, i) => html`<div class="sz-tr"><a href="/admin/products/s/${x.product_id}#ads">${x.title || 'Товар удалён'}</a><a href="/admin/sellers/${x.store_id}?tab=ads">${x.store}</a><span>${catA(x)}</span>
          <b>${x.today_bid ? rub(x.today_bid) : html`<span class="sz-muted">не идёт</span>`}</b><span>${x.plan_days ? html`<b>${x.plan_days} дн.</b> до ${ddmm(x.last)}<small class="ad-sub">${rub(x.reserved)}</small>` : html`<span class="sz-muted">ничего</span>`}</span>
          <span class="ad-act"><button type="button" class="sz-btn sz-btn-ghost ad-danger" data-modal-open="stop-${i}">Остановить…</button>${daysModal('stop', x, `stop-${i}`, link({}))}</span></div>`)}</div>${pager(base, { ...P, page: '' }, d, [50, 100, 200])}`
        : empty(I.ads, on ? 'Ничего не нашли' : 'Здесь пусто', on ? 'Измените поиск или сбросьте фильтры.' : st === 'run' ? 'Сегодня реклама ни у кого не идёт. Посмотрите «Только запланированы».' : 'Продавцы ставят ставки в своём кабинете, раздел «Реклама».')}` });
  }
  if (tab === 'stop') {
    const rows = ADS.adminStopped();
    return send(req, res, { title: 'Реклама', active: 'ads', body: html`${head}
      <p class="sz-muted ad-p">Дни рекламы, которые остановила поддержка. «Вернуть…» откроет окно: можно вернуть все дни или только нужные. То, что продавец отменил сам, сюда не попадает.</p>
      ${rows.length ? html`<div class="sz-card sz-table ad-tbl ad-t-ads"><div class="sz-tr sz-th"><span>Товар</span><span>Магазин</span><span>Где</span><span>Сумма ставок</span><span>Остановлено ${tip('Какие дни остановлены и почему. Причину видит продавец.')}</span><span></span></div>
        ${rows.map((x, i) => html`<div class="sz-tr"><a href="/admin/products/s/${x.product_id}#ads">${x.title || 'Товар удалён'}</a><a href="/admin/sellers/${x.store_id}?tab=ads">${x.store || '—'}</a><span>${catA(x)}</span>
          <b>${rub(x.sum)}</b><span><b>${x.days} дн.</b> ${x.first === x.last ? ddmm(x.first) : `${ddmm(x.first)}–${ddmm(x.last)}`}<small class="ad-sub ad-clip" data-tip="${x.reason || 'Остановлено поддержкой'}">${x.reason || 'Остановлено поддержкой'}</small></span>
          <span class="ad-act"><button type="button" class="sz-btn sz-btn-line" data-modal-open="res-${i}">Вернуть…</button>${daysModal('resume', x, `res-${i}`, `${base}?tab=stop`)}</span></div>`)}</div>`
        : empty(I.ads, 'Остановленной рекламы нет', 'Здесь появится то, что поддержка остановит во вкладке «Сейчас в рекламе».')}` });
  }
  if (tab === '') {
    const today = ADS.dayKey(); const day = /^\d{4}-\d{2}-\d{2}$/.test(P.day) ? P.day : today; const span = P.span === '7' ? 7 : 1;
    const keys = Array.from({ length: span }, (_, i) => ADS.addDays(day, i - span + 1));
    const all = keys.flatMap((k) => ADS.adminDay(k).map((x) => ({ ...x, day: k })));
    const cats = catsOf(all);
    const where = cats.some((c) => c.id === P.where) ? P.where : '';
    const src = where ? all.filter((x) => x.category_id === where) : all;
    const m = new Map();
    for (const x of src) { const o = m.get(x.product_id) || { ...x, bid: 0, n: 0, places: new Map(), days: new Set(), st: new Set() }; o.bid += x.bid; o.n += 1; if (x.cat) o.places.set(x.cat, x); o.days.add(x.day); o.st.add(x.status); m.set(x.product_id, o); }
    const rows = [...m.values()].sort((a2, b2) => b2.bid - a2.bid || String(a2.title).localeCompare(String(b2.title)));
    rows.forEach((x, i) => { x.place = i + 1; });
    const sum = rows.reduce((a2, x) => a2 + x.bid, 0); const nS = new Set(rows.map((x) => x.store_id)).size;
    const stOf = (o) => (o.st.has('running') ? 'running' : o.st.has('paid') ? 'paid' : 'done');
    const dLink = (patch) => link({ tab: '', day: '', span: '', where: P.where, top: P.top, q: P.q, store: P.store, ...patch });
    const label = (k) => (k === today ? 'сегодня' : k === ADS.addDays(today, -1) ? 'вчера' : k === ADS.addDays(today, 1) ? 'завтра' : ddmm(k));
    const TOPS = [['20', 'Топ-20'], ['30', 'Топ-30'], ['50', 'Топ-50'], ['100', 'Топ-100'], ['all', 'Все']]; const topN = TOPS.some(([k]) => k === P.top) ? P.top : '20';
    const q = P.q.toLowerCase(); let shown = rows;
    if (q) shown = shown.filter((x) => `${x.title} ${x.store}`.toLowerCase().includes(q));
    if (P.store) shown = shown.filter((x) => x.store_id === P.store);
    const filtered = !!(q || P.store);
    if (!filtered && topN !== 'all') shown = shown.slice(0, Number(topN));
    const top = rows.slice(0, topN === 'all' ? Math.min(rows.length, 150) : Number(topN)); const many = top.length > 30;
    const chart = bars(top.map((x, i) => ({ v: x.bid, label: !many || i === 0 || (i + 1) % (top.length > 60 ? 10 : 5) === 0 ? String(i + 1) : '', tip: `${i + 1} место. ${x.title || ''} (${x.store || ''}) — ${rub(x.bid)}`, hot: i < 3 })), { fmt: (v) => (many ? '' : shortCur(v)), cls: 'is-color' });
    const d = paginate(shown, P, [50, 100, 200]);
    const dayStores = [...new Map(rows.map((x) => [x.store_id, x.store])).entries()].map(([id, name]) => ({ id, name })).sort((a2, b2) => String(a2.name).localeCompare(String(b2.name), 'ru'));
    return send(req, res, { title: 'Реклама', active: 'ads', body: html`${head}
      <form class="sz-filters ad-f" method="get" action="${base}">${hid('where')}${hid('top')}${hid('q')}${hid('store')}
        <div class="sz-seg">${[['Вчера', ADS.addDays(today, -1)], ['Сегодня', today], ['Завтра', ADS.addDays(today, 1)]].map(([t, k]) => html`<a href="${dLink({ day: k === today ? '' : k })}" class="${span === 1 && day === k ? 'is-on' : ''}">${t}</a>`)}<a href="${dLink({ day: P.day, span: '7' })}" class="${span === 7 ? 'is-on' : ''}">7 дней</a></div>
        <span class="ad-day-nav"><a class="sz-ibtn" href="${dLink({ day: ADS.addDays(day, -span), span: P.span })}" aria-label="Раньше">‹</a><input type="date" name="day" value="${day}" data-datecal data-autosubmit aria-label="Любая дата"><a class="sz-ibtn" href="${dLink({ day: ADS.addDays(day, span), span: P.span })}" aria-label="Позже">›</a></span>
        ${span === 7 ? html`<input type="hidden" name="span" value="7">` : ''}</form>
      <div class="ad-stats ad-stats-4">
        <div class="sz-card ad-kpi"><small>Сумма ставок</small><b>${rub(Math.round(sum))}</b><span>${rows.length} ${rows.length === 1 ? 'товар' : 'товаров'}</span></div>
        <div class="sz-card ad-kpi"><small>Средняя ставка ${tip('Сумма ставок, делённая на число ставок (товар × категория × день).')}</small><b>${rub(src.length ? Math.round(sum / src.length) : 0)}</b><span>${src.length} ставок</span></div>
        <div class="sz-card ad-kpi"><small>Магазинов платили</small><b>${nS}</b><span>${span === 7 ? 'за 7 дней' : label(day)}</span></div>
        <div class="sz-card ad-kpi"><small>Ставка на 1-м месте</small><b>${rows[0] ? rub(Math.round(rows[0].bid)) : '—'}</b><span>${rows[2] ? `на 3-м — ${rub(Math.round(rows[2].bid))}` : ''}</span></div></div>
      <form class="sz-filters ad-f" method="get" action="${base}">${hid('day')}${hid('span')}${hid('top')}
        <div class="sz-seg">${TOPS.map(([k, t]) => html`<a href="${link({ top: k === '20' ? '' : k })}" class="${topN === k ? 'is-on' : ''}">${t}</a>`)}</div>
        ${catSel(cats, where, 'Главный листинг — все ставки товара')}
        ${qIn()}${storeSel(dayStores)}${reset(dLink({ q: '', store: '', where: '' }), 'поиск, магазин и категорию', P.q || P.store || where)}</form>
      <p class="sz-muted ad-p">${span === 7 ? `7 дней: ${ddmm(keys[0])}–${ddmm(keys[6])}` : `День ${label(day)}${day > today ? ' — ставки запланированы, деньги спишутся в 00:00' : day === today ? ' — идёт сейчас' : ''}`}. ${where ? 'Места в выбранной категории: больше ставка — выше место.' : 'Главный листинг: у товара складываются ставки во всех категориях, больше сумма — выше на главной.'}${filtered ? ` Найдено ${shown.length} из ${rows.length}, места — как в общем списке.` : topN !== 'all' && rows.length > shown.length ? ` Показаны первые ${shown.length} из ${rows.length}.` : ''}</p>
      ${top.length ? html`<section class="sz-card ch-card ad-ch-c"><div class="ch-head"><b>Ставки по местам</b><span class="sz-muted">${topN === 'all' && rows.length > top.length ? `первые ${top.length} из ${rows.length}` : `места 1–${top.length}`}${many ? ', сумма — при наведении' : ''}, оранжевым — топ-3</span></div><div class="ch-body">${chart}</div></section>` : ''}
      ${d.list.length ? html`<div class="sz-card sz-table ad-tbl ad-t-day ${where ? 'is-cat' : ''}"><div class="sz-tr sz-th"><span class="ad-c">Место</span><span>Товар</span><span>Магазин</span>${where ? '' : html`<span>${span === 7 ? 'Где стояли ставки' : 'Где стоит ставка'}</span>`}<span>${span === 7 ? 'Дней' : 'Статус'}</span><span>${span === 7 ? 'За 7 дней' : 'Ставка'}</span></div>
        ${d.list.map((x) => html`<div class="sz-tr ${x.place <= 3 ? 'is-top' : ''}"><b class="ad-c">${x.place}</b><a href="/admin/products/s/${x.product_id}#ads">${x.title || 'Товар удалён'}</a><a href="/admin/sellers/${x.store_id}?tab=ads">${x.store || '—'}</a>
          ${where ? '' : html`<span class="ad-ell">${[...x.places.values()].map((c, j) => html`${j ? ', ' : ''}${catA(c)}`)}</span>`}${span === 7 ? html`<span>${x.days.size}</span>` : html`<span>${dayPill(stOf(x))}</span>`}<b>${rub(x.bid)}</b></div>`)}</div>${shown.length > 50 ? pager(base, { ...P, page: '' }, d, [50, 100, 200]) : ''}`
        : empty(I.ads, filtered ? 'Ничего не нашли' : 'Ставок на этот день нет', filtered ? 'Измените поиск или сбросьте фильтры.' : day > today ? 'Продавцы ещё не запланировали рекламу на эту дату.' : 'Выберите другой день или категорию.')}` });
  }
  if (tab === 'set') {
    const weights = setting('cab_seller_ads_weights');
    const tg = (key, on, title, hint, kind = 'ad') => html`<form method="post" action="/admin/ads/toggle" class="ad-tgl-row"><input type="hidden" name="key" value="${key}"><input type="hidden" name="kind" value="${kind}"><input type="hidden" name="back" value="/admin/ads?tab=set"><input type="hidden" name="on" value="0">
      <span><b>${title}</b><small>${hint}</small></span>${toggle('on', on, 'data-autosubmit')}</form>`;
    const boosts = db.prepare('SELECT b.*, p.title, s.name AS store FROM ad_boost b LEFT JOIN store_products p ON p.id = b.product_id LEFT JOIN stores s ON s.id = p.store_id ORDER BY b.created_at DESC').all();
    return send(req, res, { title: 'Реклама', active: 'ads', body: html`${head}
      <section class="sz-card ad-modes"><h2 class="sz-h2">Режимы</h2>
        ${tg('enabled', s.enabled, 'Реклама', 'Главный выключатель: показы, новые ставки и списания.')}
        <div class="ad-tgl-row is-fixed"><span><b>Аукцион на день</b><small>Продавец бронирует ставку на дни вперёд. В 00:00 по Москве ставка списывается с баланса, места фиксируются: больше ставка — выше место.</small></span><span class="ad-badge is-on">Всегда</span></div>
        ${tg('cascade', s.cascade, 'Каскад из подкатегории', 'Ставка в подкатегории немного поднимает товар и в родительской категории.')}
        ${tg('home', s.home, 'Реклама на главной', 'Товары с самой большой суммой ставок за день попадают наверх главной страницы.')}
        ${tg('rotation', s.rotation, 'Ротация при равных ставках', `Товары с одинаковой ставкой меняются местами каждые ${s.rotationMin} минут. Выключено: порядок постоянный.`)}
        <div class="ad-tgl-row is-fixed"><span><b>Ставки скрыты</b><small>Продавец видит только свою ставку и место. Чужие суммы не видны.</small></span><span class="ad-badge is-on">Всегда</span></div>
        ${tg('cab_seller_ads_weights', weights, 'Показывать продавцам вес', 'В «Местах в категориях» продавец видит вес из подкатегорий. Выключено: только место и ставка.', 'setting')}
      </section>
      <section class="sz-card"><h2 class="sz-h2">Ручной вес товаров ${tip('Добавочные очки, которые админка дала товару. Задаётся в карточке товара, блок «Реклама».')}</h2>
        ${boosts.length ? html`<div class="sz-table ad-tbl ad-t-boost"><div class="sz-tr sz-th"><span>Товар</span><span>Магазин</span><span>Очков</span><span>До</span><span>Причина</span></div>${boosts.map((b) => html`<div class="sz-tr"><a href="/admin/products/s/${b.product_id}#ads">${b.title || 'Товар'}</a><span>${b.store || '—'}</span><b>+${b.points}</b><span>${b.until ? ddmm(b.until) : 'без срока'}</span><span class="sz-muted">${b.reason || '—'}</span></div>`)}</div>`
          : html`<p class="sz-muted">Пока ни у одного товара нет ручного веса. Добавить: карточка товара → «Реклама» → «Ручной вес».</p>`}</section>
      <form class="sz-card ad-form ad-ads-set" method="post" action="/admin/ads/settings"><h2 class="sz-h2">Числа</h2>
        <div class="sz-row2">
          <label class="sz-field"><span>Минимальная ставка за день, ₽</span><input name="minBid" value="${s.minBid}" inputmode="numeric"></label>
          <label class="sz-field"><span>Лимит главного листинга ${tip('Сколько товаров показывает главная, если листать вниз до конца. Выше стоят товары, которые принесли площадке больше денег (реклама и комиссия).')}</span><input name="homeSlots" value="${s.homeSlots}" inputmode="numeric"></label>
        </div>
        <details class="ad-hidden-set"><summary>Скрытые настройки</summary>
          <label class="sz-field"><span>Доля каскада ${tip('Какую часть ставки в подкатегории товар получает в родительской категории. 0,1 = 10% от самой большой ставки магазина, следующая ставка даёт вдвое меньше (5%, 2,5%…).')}</span><input name="k" value="${String(s.k).replace('.', ',')}" inputmode="decimal"></label></details>
        <label class="sz-field"><span>Причина изменения</span><input name="reason" maxlength="200" placeholder="Необязательно"></label>
        <div class="sz-form-foot"><button class="sz-btn sz-btn-main">Сохранить</button></div></form>` });
  }
  // Сводка
  const r = dashRange({ period: P.period || 'd30', from: P.from, to: P.to });
  const d1 = adDay(r.a); const d2 = adDay(r.b - 1); const p1 = adDay(r.prevA); const p2 = adDay(r.prevB - 1);
  const SQL = `FROM ad_days d LEFT JOIN stores s ON s.id = d.store_id LEFT JOIN store_products p ON p.id = d.product_id LEFT JOIN categories c ON c.id = d.category_id
    WHERE d.day >= ? AND d.day <= ? AND d.status IN ('running','done')`;
  let rows = db.prepare(`SELECT d.day, d.product_id, d.store_id, d.ctx, d.place, d.bid - COALESCE(d.refunded, 0) AS spent, s.name AS store, p.title, c.name AS cat, c.slug AS cslug ${SQL}`).all(d1, d2);
  const prev = db.prepare(`SELECT COALESCE(SUM(d.bid - COALESCE(d.refunded,0)),0) AS s ${SQL}`).get(p1, p2).s;
  const q = P.q.toLowerCase();
  if (q) rows = rows.filter((x) => `${x.title} ${x.store} ${x.cat}`.toLowerCase().includes(q));
  if (P.store) rows = rows.filter((x) => x.store_id === P.store);
  const total = rows.reduce((a, x) => a + x.spent, 0); const nP = new Set(rows.map((x) => x.product_id)).size; const nS = new Set(rows.map((x) => x.store_id)).size;
  const days = Math.max(1, Math.round((r.b - r.a) / DY));
  const steps = stepsFor(days); const step = steps.includes(P.step) ? P.step : steps.includes(stepDefault(days)) ? stepDefault(days) : steps[0] || 'd';
  const ct = P.ct === 'line' ? 'line' : 'bar';
  // корзины графика
  const bk = [];
  if (step === 'm') { let t = new Date(r.a + 3 * HR); while (t.getTime() - 3 * HR < r.b) { const e = Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1) - 3 * HR; bk.push({ a: Math.max(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1) - 3 * HR, r.a), b: Math.min(e, r.b), v: 0 }); t = new Date(e + 3 * HR); } }
  else { const w = STEPS[step][1]; for (let t = r.a; t < r.b; t += w) bk.push({ a: t, b: Math.min(t + w, r.b), v: 0 }); }
  const idx = (t) => { if (step !== 'm') return Math.floor((t - r.a) / STEPS[step][1]); return bk.findIndex((x) => t >= x.a && t < x.b); };
  const nowT = Date.now();
  for (const x of rows) {
    const t0 = Date.parse(`${x.day}T00:00:00+03:00`);
    if (STEPS[step][1] && STEPS[step][1] < DY) { const per = x.spent / 24; for (let h = 0; h < 24; h += 1) { const t = t0 + h * HR; if (t >= nowT || t < r.a || t >= r.b) continue; const i = idx(t); if (bk[i]) bk[i].v += per; } }
    else { const i = idx(Math.max(t0, r.a)); if (bk[i]) bk[i].v += x.spent; }
  }
  const sub = STEPS[step][1] && STEPS[step][1] < DY;
  const dt = (t) => new Date(t + 3 * HR); const hh = (t) => `${String(dt(t).getUTCHours()).padStart(2, '0')}:00`; const dm = (t) => ddmm(dt(t).toISOString().slice(0, 10));
  const MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const bLabel = (x) => (step === 'm' ? `${MON[dt(x.a).getUTCMonth()]} ${String(dt(x.a).getUTCFullYear()).slice(2)}` : sub ? (days <= 2 ? hh(x.a) : `${dm(x.a)} ${hh(x.a)}`) : dm(x.a));
  const bTip = (x) => (step === 'm' ? bLabel(x) : sub ? `${dm(x.a)}, ${hh(x.a)}–${hh(x.b)}` : step === 'w' ? `${dm(x.a)}–${dm(x.b - 1)}` : dm(x.a));
  const every = Math.max(1, Math.ceil(bk.length / (sub && days > 2 ? 7 : 14)));
  const chartBars = bars(bk.map((x, i) => ({ v: Math.round(x.v), label: sub && days > 2 ? (dt(x.a).getUTCHours() === 0 ? dm(x.a) : '') : i % every ? '' : bLabel(x), sep: sub && days > 2 && i > 0 && dt(x.a).getUTCHours() === 0, tip: `${bTip(x)}: ${rub(Math.round(x.v))}` })), { fmt: (v) => (bk.length > 31 ? '' : shortCur(v)), cls: 'is-color' });
  const chartLine = lineChart(bk.map((x) => ({ t: x.a, v: toCur(Math.round(x.v)) })), [{ key: 'v', label: 'Доход', color: 'c2', fill: true, unit: ` ${curSym()}` }], sub ? (days > 2 ? 'dh' : 'hour') : step === 'm' ? 'month' : 'day');
  const G = { store: 'Топ магазинов', product: 'Топ товаров', day: 'По дням' }; const g = G[P.g] ? P.g : 'store';
  const grp = (key) => { const m = new Map(); for (const x of rows) { const k = key(x); const o = m.get(k) || { ...x, spent: 0, days: new Set(), places: [], prods: new Set(), n: 0 }; o.spent += x.spent; o.days.add(x.day); o.prods.add(x.product_id); if (x.place) o.places.push(x.place); o.n += 1; m.set(k, o); } return [...m.values()].sort((a, b) => b.spent - a.spent); };
  const avgPl = (o) => (o.places.length ? (o.places.reduce((a, b) => a + b, 0) / o.places.length).toFixed(1).replace('.0', '').replace('.', ',') : '—');
  const bestPl = (o) => (o.places.length ? Math.min(...o.places) : '—');
  const data = g === 'day' ? [...rows].sort((a, b) => b.day.localeCompare(a.day) || b.spent - a.spent) : grp(g === 'product' ? (x) => x.product_id : (x) => x.store_id);
  const pg = paginate(data, P, [50, 100, 200]);
  const delta = prev > total * 0.1 ? Math.round(((total - prev) / prev) * 100) : null;
  return send(req, res, { title: 'Реклама', active: 'ads', body: html`${head}
    <form class="sz-filters ad-dash-f" method="get" action="${base}"><input type="hidden" name="tab" value="sum">${periodPick(r, (patch) => link({ ...patch, step: '' }), { tab: 'sum', g: P.g, q: P.q, store: P.store }, ['today', 'yday', 'd7', 'd30', 'm3', 'm6', 'y1'])}</form>
    <div class="ad-stats ad-stats-4">
      <div class="sz-card ad-kpi"><small>Доход от рекламы ${tip('Сколько продавцы заплатили за показы за период (с учётом возвратов за часы без показа).')}</small><b>${rub(Math.round(total))}</b>${delta != null ? html`<span class="${delta >= 0 ? 'ad-up' : 'ad-down'}">${delta >= 0 ? '+' : ''}${delta}% к прошлому периоду</span>` : ''}</div>
      <div class="sz-card ad-kpi"><small>Товаров рекламировалось</small><b>${nP}</b><span>за ${r.label}</span></div>
      <div class="sz-card ad-kpi"><small>Магазинов платили</small><b>${nS}</b><span>за ${r.label}</span></div>
      <div class="sz-card ad-kpi"><small>Средняя ставка за день</small><b>${rub(rows.length ? Math.round(total / rows.length) : 0)}</b><span>завтра запланировано ${rub(db.prepare("SELECT COALESCE(SUM(bid),0) AS s FROM ad_days WHERE day = ? AND status = 'paid'").get(ADS.addDays(ADS.dayKey(), 1)).s)}</span></div></div>
    ${total ? html`<section class="sz-card ch-card ad-ch-c ad-ch-inc"><div class="ch-head"><b>Доход от рекламы</b>
        <div class="ad-ch-tools"><div class="sz-seg sz-seg-sm">${steps.map((k) => html`<a href="${link({ step: k })}" class="${step === k ? 'is-on' : ''}">${STEPS[k][0]}</a>`)}</div>
        <div class="sz-seg sz-seg-sm ch-kind" role="group" aria-label="Вид графика"><a href="${link({ ct: 'line' })}" class="${ct === 'line' ? 'is-on' : ''}" aria-label="Линия" data-tip="Линия">${raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 6-6 4 4 8-8"/></svg>')}</a><a href="${link({ ct: '' })}" class="${ct === 'bar' ? 'is-on' : ''}" aria-label="Столбики" data-tip="Столбики">${raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 20v-8M12 20V6M18 20v-11"/></svg>')}</a></div></div></div>
      <div class="ch-body">${ct === 'line' ? chartLine : chartBars}</div>${sub ? html`<p class="sz-muted ad-ch-note">Реклама оплачивается за сутки, поэтому по часам показана отработанная часть: ставка дня ÷ 24 за каждый прошедший час.</p>` : ''}</section>`
      : html`<div class="sz-card ad-nodata">${I.ads}<span><b>Дохода от рекламы за ${r.label} нет</b><small>Продавцы не ставили рекламу в этот период. Выберите период побольше.</small></span></div>`}
    <h2 class="sz-h2 ad-h2">Кто сколько вложил в рекламу</h2>
    <p class="sz-muted ad-p">${g === 'store' ? `Топ магазинов — сколько каждый магазин заплатил за рекламу за ${r.label} (период выбирается выше). Нажмите на магазин — увидите его расходы по дням.` : g === 'product' ? `Топ товаров — сколько заплачено за рекламу каждого товара за ${r.label}: сколько дней он рекламировался, лучшее и среднее место, средняя ставка за день и всего списано.` : `По дням — каждая оплаченная ставка отдельно: день, товар, категория, занятое место и сколько списано.`}</p>
    <form class="sz-filters ad-f" method="get" action="${base}"><input type="hidden" name="tab" value="sum">${['period', 'from', 'to', 'step', 'ct'].map((k) => hid(k))}
      <div class="sz-seg">${Object.entries(G).map(([k, t]) => html`<a href="${link({ g: k })}" class="${g === k ? 'is-on' : ''}">${t}</a>`)}</div><input type="hidden" name="g" value="${g}">
      ${qIn('Товар, магазин или категория')}${storeSel()}${reset(link({ q: '', store: '' }), 'поиск и магазин', P.q || P.store)}${pagerTop((x) => link(x), {}, pg)}</form>
    ${pg.list.length ? html`${g === 'day' ? html`<div class="sz-card sz-table ad-tbl ad-t-adsp"><div class="sz-tr sz-th"><span>День</span><span>Товар</span><span>Магазин</span><span>Где</span><span class="ad-c">Место</span><span>Списано</span></div>
        ${pg.list.map((x) => html`<div class="sz-tr"><span>${ddmm(x.day)}</span><a href="/admin/products/s/${x.product_id}#ads">${x.title || 'Товар удалён'}</a><a href="/admin/sellers/${x.store_id}?tab=ads">${x.store || '—'}</a><span>${catA(x)}</span><span class="ad-c">${x.place || '—'}</span><b>${rub(x.spent)}</b></div>`)}</div>`
      : g === 'store' ? html`<div class="sz-card sz-table ad-tbl ad-t-adss"><div class="sz-tr sz-th"><span class="ad-c">№</span><span>Магазин</span><span>Товаров в рекламе</span><span>Дней с рекламой</span><span>Средняя ставка</span><span>Списано</span></div>
        ${pg.list.map((x, i) => html`<div class="sz-tr ${pg.page === 1 && i < 3 ? 'is-top' : ''}"><b class="ad-c">${(pg.page - 1) * pg.size + i + 1}</b><a href="${link({ store: x.store_id, g: 'day' })}" data-tip="Расходы магазина по дням">${x.store || '—'}</a><span>${x.prods.size}</span><span>${x.days.size}</span><span>${rub(Math.round(x.spent / x.n))}</span><b>${rub(Math.round(x.spent))}</b></div>`)}</div>`
      : html`<div class="sz-card sz-table ad-tbl ad-t-adsg"><div class="sz-tr sz-th"><span class="ad-c">№</span><span>Товар</span><span>Магазин</span><span>Дней</span><span>Место ${tip('Лучшее место за период · среднее место. Среднее считается по всем категориям, где стояла ставка.')}</span><span>Средняя ставка</span><span>Списано</span></div>
        ${pg.list.map((x, i) => html`<div class="sz-tr ${pg.page === 1 && i < 3 ? 'is-top' : ''}"><b class="ad-c">${(pg.page - 1) * pg.size + i + 1}</b><a href="/admin/products/s/${x.product_id}#ads">${x.title || 'Товар удалён'}</a><a href="/admin/sellers/${x.store_id}?tab=ads">${x.store || '—'}</a>
          <span>${x.days.size}</span><span>${bestPl(x)}-е <small class="ad-sub">в среднем ${avgPl(x)}</small></span><span>${rub(Math.round(x.spent / x.n))}</span><b>${rub(Math.round(x.spent))}</b></div>`)}</div>`}${pager(base, { ...P, page: '' }, pg, [50, 100, 200])}`
      : empty(I.ads, 'За этот период рекламы не было', 'Выберите другой период или снимите фильтр.')}` });
});
adminV2.post('/ads/toggle', form, (req, res) => {
  const key = str(req.body.key); const on = req.body.on === '1' || (Array.isArray(req.body.on) && req.body.on.includes('1'));
  const backTo = /^\/admin\/ads/.test(str(req.body.back)) ? str(req.body.back) : '/admin/ads?tab=set';
  let r;
  if (req.body.kind === 'setting' && key === 'cab_seller_ads_weights') { saveSetting(key, on ? '1' : '0', req.user?.email); r = { ok: true }; }
  else { const was = ADS.AD[key]; r = ADS.setAd(key, on); if (r.ok) AC.audit(req, `Реклама: ${on ? 'включил' : 'выключил'} «${{ enabled: 'Реклама', cascade: 'Каскад', home: 'Реклама на главной', rotation: 'Ротация' }[key]}»`, { area: 'ads', type: 'settings', before: { [key]: was }, after: { [key]: on ? 1 : 0 } }); }
  back(res, backTo, r.ok && 'saved', r.error);
});
adminV2.post('/ads/settings', form, (req, res) => {
  const before = { ...ADS.AD }; const r = ADS.saveSettings(req.body);
  if (r.ok) AC.audit(req, 'Изменил настройки рекламы', { area: 'ads', type: 'settings', reason: str(req.body.reason) || null, before: { k: before.k, minBid: before.minBid, homeSlots: before.homeSlots, enabled: before.enabled }, after: { k: ADS.AD.k, minBid: ADS.AD.minBid, homeSlots: ADS.AD.homeSlots, enabled: ADS.AD.enabled } });
  back(res, '/admin/ads?tab=set', r.ok && 'saved', r.error);
});
const adBack = (b, def) => (/^\/admin\//.test(str(b, 400)) ? str(b, 400) : def);
const dayList = (v) => [].concat(v ?? []).map(String).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
const titleOf = (id) => db.prepare('SELECT title FROM store_products WHERE id = ?').get(str(id))?.title;
adminV2.post('/ads/resume', form, (req, res) => {
  const backTo = adBack(req.body.back, '/admin/ads?tab=stop'); const days = dayList(req.body.days);
  if (!days.length) return back(res, backTo, null, 'Отметьте хотя бы один день.');
  const r = ADS.adminResume(req.body.product, req.body.ctx, days);
  if (r.ok) AC.audit(req, `Вернул рекламу (${r.count} дн.: ${days.map(ddmm).join(', ')})`, { area: 'ads', type: 'product', id: str(req.body.product), label: titleOf(req.body.product) });
  back(res, backTo, r.ok && 'resumed', r.error || (r.skipped ? 'Сегодняшний день не вернули: у продавца не хватает денег на балансе. Остальные дни вернули.' : null));
});
adminV2.post('/ads/stop', form, (req, res) => {
  const backTo = adBack(req.body.back, '/admin/ads?tab=now'); const days = dayList(req.body.days);
  if (!days.length) return back(res, backTo, null, 'Отметьте хотя бы один день.');
  // Разбор 27: причина из списка + свой комментарий — одним текстом, как одно сообщение продавцу
  const pre = str(req.body.preset, 200).replace(/[.\s]+$/, ''); const note = str(req.body.reason, 300);
  const reason = (pre && note ? `${pre}. ${note}` : pre || note || 'Остановлено поддержкой. Подробности — в чате с поддержкой.').slice(0, 300);
  const r = ADS.adminStop(req.body.product, req.body.ctx, reason, days);
  const sp = r.ok ? db.prepare('SELECT store_id, title FROM store_products WHERE id = ?').get(str(req.body.product)) : null;
  if (sp?.store_id) S.event(sp.store_id, 'support', 'Реклама остановлена поддержкой', `«${sp.title}», ${r.count} дн.: ${reason}`);
  if (r.ok) AC.audit(req, `Остановил рекламу (${r.count} дн.: ${days.map(ddmm).join(', ')})`, { area: 'ads', type: 'product', id: str(req.body.product), label: titleOf(req.body.product), reason: reason || null });
  back(res, backTo, r.ok && 'stopped', r.error);
});
// Разбор 18: ручной вес товара (добавочные очки к весу в рекламе)
adminV2.post('/ads/boost', form, (req, res) => {
  const pid = str(req.body.product); const backTo = adBack(req.body.back, `/admin/products/s/${pid}#ads`);
  const before = ADS.boostOf(pid);
  const r = ADS.setBoost(pid, String(req.body.points || '0').replace(',', '.'), str(req.body.until), str(req.body.reason, 200), req.user.email);
  if (r.ok) AC.audit(req, r.off ? 'Убрал ручной вес товара' : 'Задал ручной вес товара', { area: 'ads', type: 'product', id: pid, label: titleOf(pid), reason: str(req.body.reason, 200) || null, before: before ? before.points : 0, after: ADS.boostOf(pid)?.points || 0 });
  back(res, backTo, r.ok && 'boost', r.error);
});
