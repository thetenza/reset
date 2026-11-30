// Админка: модерация, главная страница, настройки и флаги, журнал действий, команда.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, now } from '../db.js';
import { html } from '../html.js';
import { config } from '../config.js';
import * as S from '../seller.js';
import { saveChatImage } from '../buyer.js';
import { REGISTRY, AREAS, FEES, setting, saveSetting, isChanged, tzFlags, tzFlag, settingsHistory, check } from '../settings.js';
import * as AC from './core.js';
import { adminV2, form, json, send, back, str, params, paginate, dateRange, dateInputs, resetLink, auditList, prodState } from './index.js';
import { pageHead, A, I, rub, fmtDT, pill, empty, pager, qs, tabs, modalTpl, reasonField, staffChip, tip, thumb, toggle } from './ui.js';

const big = express.urlencoded({ extended: false, limit: '16mb' });

// ---------- Модерация (12.16): всё на одной странице, вкладки не уводят в другие разделы ----------
const queue = () => db.prepare(`SELECT p.*, s.name AS store_name, c.name AS cat FROM store_products p JOIN stores s ON s.id = p.store_id LEFT JOIN categories c ON c.id = p.category_id
  WHERE p.status IN ('active','paused') AND (p.mod_status = 'review' OR (p.mod_status IS NULL AND (p.mod_checked_at IS NULL OR p.updated_at > p.mod_checked_at)))
  ORDER BY (p.mod_status = 'review') DESC, p.updated_at ASC LIMIT 200`).all();
const mark = (text, hits) => { if (!hits.length || !text) return text || ''; const re = new RegExp(`(${hits.map((w) => w.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi'); return String(text).split(re).map((p, i) => (i % 2 ? html`<mark>${p}</mark>` : p)); };
adminV2.get('/moderation', (req, res) => {
  const tab = ['reviews', 'words', 'blocked'].includes(req.query.tab) ? req.query.tab : '';
  const base = '/admin/moderation'; const q = queue(); const words = AC.words();
  const blocked = db.prepare("SELECT p.*, s.name AS store_name FROM store_products p JOIN stores s ON s.id = p.store_id WHERE p.mod_status = 'blocked' ORDER BY p.mod_at DESC LIMIT 200").all();
  const reviews = db.prepare(`SELECT r.*, o.store_id, o.raw, s.name AS store_name, u.email FROM order_reviews r JOIN orders o ON o.id = r.order_id LEFT JOIN stores s ON s.id = o.store_id LEFT JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 300`).all();
  const checkRev = setting('moderation_reviews');
  reviews.forEach((r) => { r.hits = checkRev ? AC.findWords(r.text) : []; r.flag = checkRev && (r.hits.length || r.rating <= 2); r.title = (JSON.parse(r.raw || '{}') || {}).title || 'Товар'; });
  reviews.sort((a, b) => (b.flag && !b.hidden_at) - (a.flag && !a.hidden_at) || b.created_at - a.created_at);
  let body;
  if (!tab) {
    body = q.length ? html`<div class="ad-mod">${q.map((p) => { const hits = AC.findWords(`${p.title} ${p.description || ''} ${p.instruction || ''}`); return html`<article class="sz-card ad-mod-c ${hits.length ? 'is-flag' : ''}">
      <a href="/admin/products/s/${p.id}">${thumb(p.image, 'sz-thumb ad-thumb-lg')}</a>
      <div class="ad-mod-t"><div class="ad-mod-h"><a href="/admin/products/s/${p.id}"><b>${mark(p.title, hits)}</b></a>${pill(p.mod_status === 'review' ? { label: 'Исправлен, ждёт проверки', tone: 'blue' } : p.mod_checked_at ? { label: 'Изменён', tone: 'orange' } : { label: 'Новый', tone: 'green' })}</div>
        <p class="sz-muted">${p.store_name} · ${p.cat || 'без категории'} · <b>${rub(p.price)}</b> · ${fmtDT(p.updated_at)}</p>
        ${hits.length ? html`<p class="ad-warn">Запрещённые слова: ${hits.map((w) => w.word).join(', ')}</p>` : ''}
        <p class="ad-mod-d">${mark((p.description || '').slice(0, 400), hits)}</p></div>
      <div class="ad-mod-a"><form method="post" action="/admin/products/s/${p.id}/approve"><input type="hidden" name="ret" value="${base}"><button class="sz-btn sz-btn-ink">${I.check} Одобрить</button></form>
        <button type="button" class="sz-btn sz-btn-line ad-danger" data-modal-open="rj-${p.id}">Снять с продажи</button><a class="sz-btn sz-btn-ghost" href="/p/${p.slug}" target="_blank" rel="noopener" data-no-spa>${I.ext}</a></div>
      ${modalTpl(`rj-${p.id}`, 'Снять товар с продажи', html`<input type="hidden" name="ret" value="${base}"><label class="sz-field"><span>Причина для продавца</span><select name="why">${Object.entries(S.MOD_REASONS).map(([k, t]) => html`<option value="${k}" ${hits.length && k === 'forbidden' ? 'selected' : ''}>${t}</option>`)}</select></label>
        <label class="sz-field"><span>Что исправить</span><textarea name="reason" rows="3" maxlength="300" required></textarea></label>`, `/admin/products/s/${p.id}/reject`, 'Снять с продажи')}</article>`; })}</div>`
      : empty(A.shield, 'Очередь пуста', 'Новые и изменённые товары продавцов появятся здесь. Товар продаётся сразу, вы проверяете после.');
  } else if (tab === 'blocked') {
    body = blocked.length ? html`<div class="sz-card sz-table ad-t-prods">${blocked.map((p) => html`<div class="sz-tr sz-click" data-href="/admin/products/s/${p.id}"><a class="sz-prod" href="/admin/products/s/${p.id}">${thumb(p.image)}<span><b>${p.title}</b><small>${p.store_name}</small></span></a>
      <span class="sz-muted">${S.MOD_REASONS[p.mod_reason] || ''}${p.mod_note ? `: ${p.mod_note}` : ''}</span><span>${fmtDT(p.mod_at)}</span><span>${pill(prodState(p))}</span></div>`)}</div>` : empty(A.shield, 'Снятых товаров нет', '');
  } else if (tab === 'reviews') {
    body = reviews.length ? html`<div class="ad-revs">${reviews.map((r) => html`<article class="sz-card ad-rev ${r.hidden_at ? 'is-hidden' : r.flag ? 'is-flag' : ''}">
      <div class="ad-rev-h"><span class="ad-stars">${[1, 2, 3, 4, 5].map((n) => html`<i class="${n <= r.rating ? 'is-on' : ''}">★</i>`)}</span><b>${r.title}</b><span class="sz-muted">${r.store_name || 'RESET'} · ${r.email || ''} · ${fmtDT(r.created_at)}</span>${r.hidden_at ? pill({ label: 'Скрыт', tone: 'gray' }) : ''}</div>
      ${r.text ? html`<p>${mark(r.text, r.hits)}</p>` : html`<p class="sz-muted">Без текста</p>`}
      ${r.seller_reply ? html`<p class="ad-rev-reply"><small>Ответ продавца</small>${r.seller_reply}</p>` : ''}
      ${r.hidden_at ? html`<p class="sz-muted ad-small">Скрыт: ${r.hidden_reason}</p>` : ''}
      <div class="ad-rev-a"><a class="sz-btn sz-btn-ghost" href="/admin/orders/${r.order_id}">Заказ</a>${r.hidden_at ? html`<form method="post" action="/admin/moderation/review/${r.order_id}/show"><button class="sz-btn sz-btn-line">Вернуть отзыв</button></form>`
        : html`<button type="button" class="sz-btn sz-btn-line ad-danger" data-modal-open="rh-${r.order_id}">Скрыть</button>${modalTpl(`rh-${r.order_id}`, 'Скрыть отзыв', html`<p class="sz-muted">Отзыв не будет показан на сайте. Автор и продавец увидят причину.</p>${reasonField('Например: оскорбления, реклама, контакты')}`, `/admin/moderation/review/${r.order_id}/hide`, 'Скрыть')}`}</div></article>`)}</div>`
      : empty(I.star, 'Отзывов пока нет', '');
  } else {
    body = html`<div class="ad-cols2">
      <section class="sz-card"><h2 class="sz-h2">Запрещённые слова ${words.length}</h2>
        <form method="post" action="/admin/moderation/words" class="ad-row-form"><input name="word" placeholder="Слово или фраза" maxlength="60" required aria-label="Слово"><select name="action" aria-label="Что делать"><option value="review">На проверку</option><option value="block">Сразу снять</option></select><button class="sz-btn sz-btn-ink">${I.plus} Добавить</button></form>
        <div class="ad-words">${words.map((w) => html`<form method="post" action="/admin/moderation/words/${w.id}/delete" class="ad-word ${w.action === 'block' ? 'is-block' : ''}"><span>${w.word}</span><small>${w.action === 'block' ? 'снять' : 'проверка'}</small><button class="ad-word-x" aria-label="Удалить ${w.word}" data-tip="Удалить">${I.x}</button></form>`)}</div></section>
      <section class="sz-card"><h2 class="sz-h2">Проверить текст</h2><p class="sz-muted">Вставьте описание товара или отзыв — подсветим запрещённые слова.</p>
        <form method="get" action="${base}"><input type="hidden" name="tab" value="words"><textarea name="t" rows="5" maxlength="3000">${str(req.query.t, 3000)}</textarea><div class="sz-form-foot"><button class="sz-btn sz-btn-line">Проверить</button></div></form>
        ${req.query.t ? (() => { const hits = AC.findWords(req.query.t); return hits.length ? html`<p class="ad-warn">Нашли: ${hits.map((w) => w.word).join(', ')}</p><p class="ad-text">${mark(str(req.query.t, 3000), hits)}</p>` : html`<p class="ad-ok">${I.check} Запрещённых слов нет</p>`; })() : ''}</section></div>`;
  }
  send(req, res, { title: 'Модерация', active: 'moderation', body: html`${pageHead('Модерация')}
    ${tabs(base, [['', 'Товары на проверке', q.length], ['blocked', 'Снятые товары', blocked.length], ['reviews', 'Отзывы', reviews.filter((r) => r.flag && !r.hidden_at).length], ['words', 'Запрещённые слова', words.length]], tab)}
    ${body}` });
});
adminV2.post('/moderation/words', form, (req, res) => {
  const w = str(req.body.word, 60).toLowerCase(); if (!w) return back(res, '/admin/moderation?tab=words', null, 'Напишите слово.');
  db.prepare('INSERT OR IGNORE INTO forbidden_words (word, action, created_at) VALUES (?,?,?)').run(w, req.body.action === 'block' ? 'block' : 'review', now());
  AC.audit(req, 'Добавил запрещённое слово', { area: 'moderation', type: 'word', label: w });
  back(res, '/admin/moderation?tab=words', 'added');
});
adminV2.post('/moderation/words/:id/delete', form, (req, res) => {
  const w = db.prepare('SELECT * FROM forbidden_words WHERE id = ?').get(Number(req.params.id));
  if (w) { db.prepare('DELETE FROM forbidden_words WHERE id = ?').run(w.id); AC.audit(req, 'Удалил запрещённое слово', { area: 'moderation', type: 'word', label: w.word }); }
  back(res, '/admin/moderation?tab=words', 'deleted');
});
adminV2.post('/moderation/review/:id/:act', form, (req, res, next) => {
  if (!['hide', 'show'].includes(req.params.act)) return next();
  const r = db.prepare('SELECT * FROM order_reviews WHERE order_id = ?').get(req.params.id); const ret = '/admin/moderation?tab=reviews';
  if (!r) return res.redirect(ret);
  const reason = str(req.body.reason, 300);
  if (req.params.act === 'hide') {
    if (!reason) return back(res, ret, null, 'Укажите причину.');
    db.prepare('UPDATE order_reviews SET hidden_at = ?, hidden_reason = ? WHERE order_id = ?').run(now(), reason, r.order_id);
    db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, kind) VALUES (?, 'system', ?, ?, 'support')").run(r.order_id, `Поддержка скрыла отзыв: ${reason}`, now());
  } else db.prepare('UPDATE order_reviews SET hidden_at = NULL, hidden_reason = NULL WHERE order_id = ?').run(r.order_id);
  AC.audit(req, req.params.act === 'hide' ? 'Скрыл отзыв' : 'Вернул отзыв', { area: 'moderation', type: 'order', id: r.order_id, label: `${r.rating}★ ${String(r.text || '').slice(0, 40)}`, reason: reason || null });
  back(res, ret, req.params.act === 'hide' ? 'hidden' : 'shown');
});

// ---------- Главная страница: баннеры, плитки, главные товары (1.8.3) ----------
const readCfg = (file, d) => { try { return JSON.parse(fs.readFileSync(path.join(config.root, 'config', file), 'utf8')); } catch { return d; } };
export const homeContent = (key) => AC.content(key) ?? readCfg(`${key}.json`, []);
const SCENES = { sunset: 'Закат', night: 'Ночь', waves: 'Волны', pier: 'Пирс' };
adminV2.get('/content', (req, res) => {
  const banners = homeContent('banners'); const tiles = homeContent('tiles'); const spot = homeContent('spotlight');
  const changed = (k) => Boolean(AC.content(k));
  const img = (name, src, cls) => html`<div class="ad-img ${cls}" data-img><img src="${src || ''}" alt="" ${src ? '' : 'hidden'}><input type="hidden" name="${name}" value="${src || ''}">
    <label class="ad-img-up">${A.upload}<span>Заменить картинку</span><input type="file" accept="image/png,image/jpeg,image/webp" data-img-file></label></div>`;
  const banner = (b, i) => html`<div class="sz-card ad-ban" data-ban>
    <div class="ad-ban-n"><b>Баннер ${i + 1}</b><span class="ad-acts"><button type="button" class="sz-ibtn" data-ban-move="-1" data-tip="Выше">${A.up}</button><button type="button" class="sz-ibtn ad-flip" data-ban-move="1" data-tip="Ниже">${A.up}</button><button type="button" class="sz-ibtn ad-danger" data-ban-del data-tip="Убрать баннер">${I.trash}</button></span></div>
    ${img('b_image', b.image, 'is-ban')}
    <div class="sz-row2"><label class="sz-field"><span>Надпись сверху</span><input name="b_eyebrow" value="${b.eyebrow || ''}" maxlength="60"></label><label class="sz-field"><span>Заголовок</span><input name="b_title" value="${b.title || ''}" maxlength="80"></label></div>
    <label class="sz-field"><span>Текст под заголовком</span><input name="b_text" value="${b.text || ''}" maxlength="140"></label>
    <div class="sz-row3"><label class="sz-field"><span>Кнопка</span><input name="b_cta" value="${b.cta || ''}" maxlength="30"></label><label class="sz-field"><span>Ссылка</span><input name="b_href" value="${b.href || ''}" maxlength="200" placeholder="/c/gta"></label>
      <label class="sz-field"><span>Фон без картинки</span><select name="b_scene">${Object.entries(SCENES).map(([k, t]) => html`<option value="${k}" ${b.scene === k ? 'selected' : ''}>${t}</option>`)}</select></label></div></div>`;
  send(req, res, { title: 'Главная страница', active: 'content', body: html`
    ${pageHead('Главная страница', html`<a class="sz-btn sz-btn-line" href="/" target="_blank" rel="noopener" data-no-spa>${I.ext} Открыть главную</a>`, 'Меняйте баннеры и плитки здесь — сайт обновится сразу, без программиста.')}
    <nav class="ad-anchors"><a href="#ban">Баннеры сверху ${banners.length}</a><a href="#tiles">Плитки под баннером ${tiles.length}</a><a href="#spot">Главные товары</a></nav>
    <div class="ad-home-map" aria-hidden="true"><span class="is-ban">Баннеры</span><span class="is-tiles">${tiles.map((t) => html`<i>${t.name}</i>`)}</span><span class="is-spot">Главные товары</span><span class="is-rest">Пополнение · Чаще покупают · Отзывы</span></div>
    <form id="ban" method="post" action="/admin/content/banners" class="ad-sec" data-ban-form>
      <div class="ad-sec-h"><h2 class="sz-h2">Баннеры сверху ${tip('Лента на главной, листается сама. Размер картинки 1710 × 360. До 6 баннеров.')}</h2>${changed('banners') ? html`<button class="sz-btn sz-btn-ghost" formaction="/admin/content/banners/reset" data-confirm="Вернуть баннеры как были изначально?">Вернуть исходные</button>` : ''}</div>
      <div class="ad-bans" data-bans>${banners.map(banner)}</div>
      <template data-ban-tpl>${banner({ scene: 'night' }, banners.length)}</template>
      <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-line" data-ban-add ${banners.length >= 6 ? 'disabled' : ''}>${I.plus} Баннер</button><button class="sz-btn sz-btn-main">Сохранить баннеры</button></div>
    </form>
    <form id="tiles" method="post" action="/admin/content/tiles" class="ad-sec">
      <div class="ad-sec-h"><h2 class="sz-h2">Плитки под баннером ${tip('8 мини-баннеров. Квадратная картинка, от 400 × 400.')}</h2>${changed('tiles') ? html`<button class="sz-btn sz-btn-ghost" formaction="/admin/content/tiles/reset" data-confirm="Вернуть плитки как были?">Вернуть исходные</button>` : ''}</div>
      <div class="ad-tiles">${Array.from({ length: 8 }, (_, i) => tiles[i] || {}).map((t, i) => html`<div class="sz-card ad-tile"><small class="sz-muted">${i + 1}</small>${img('t_image', t.image, 'is-tile')}
        <input name="t_name" value="${t.name || ''}" placeholder="Название" maxlength="30" aria-label="Название плитки ${i + 1}"><input name="t_href" value="${t.href || ''}" placeholder="Ссылка" maxlength="200" aria-label="Ссылка плитки ${i + 1}">
        <input type="hidden" name="t_style" value="${t.style || ''}"><input type="hidden" name="t_glyph" value="${t.glyph || ''}"></div>`)}</div>
      <div class="sz-form-foot"><button class="sz-btn sz-btn-main">Сохранить плитки</button></div>
    </form>
    <form id="spot" method="post" action="/admin/content/spotlight" class="ad-sec sz-card">
      <div class="ad-sec-h"><h2 class="sz-h2">Главные товары ${tip('Большой блок под плитками: один большой товар и два справа. Укажите адреса товаров (что после /p/ в ссылке).')}</h2>${changed('spotlight') ? html`<button class="sz-btn sz-btn-ghost" formaction="/admin/content/spotlight/reset">Вернуть исходные</button>` : ''}</div>
      <div class="sz-row3">${['Большой', 'Справа сверху', 'Справа снизу'].map((t, i) => html`<label class="sz-field"><span>${t}</span><input name="s_slug" value="${spot[i] || ''}" placeholder="адрес-товара" maxlength="80"></label>`)}</div>
      <div class="sz-form-foot"><button class="sz-btn sz-btn-main">Сохранить</button></div>
    </form>` });
});
const arr = (v) => [].concat(v ?? []).map((x) => String(x));
const imgVal = (v) => { const s = String(v || ''); if (s.startsWith('data:image/')) return saveChatImage(s, 5_000_000); return /^(\/|https:\/\/)[^\s"'<>]{1,400}$/.test(s) ? s : null; };
const bigParse = express.urlencoded({ extended: true, limit: '16mb' });
adminV2.post('/content/:key/reset', form, (req, res) => {
  if (!['banners', 'tiles', 'spotlight'].includes(req.params.key)) return res.redirect('/admin/content');
  AC.resetContent(req.params.key); AC.audit(req, 'Вернул исходный блок главной', { area: 'content', type: 'content', label: req.params.key });
  back(res, `/admin/content#${req.params.key === 'banners' ? 'ban' : req.params.key === 'tiles' ? 'tiles' : 'spot'}`, 'saved');
});
adminV2.post('/content/banners', bigParse, (req, res) => {
  const b = req.body; const n = arr(b.b_title).length; const list = [];
  for (let i = 0; i < Math.min(n, 6); i++) {
    const item = { scene: SCENES[arr(b.b_scene)[i]] ? arr(b.b_scene)[i] : 'night', eyebrow: str(arr(b.b_eyebrow)[i], 60) || null, title: str(arr(b.b_title)[i], 80), text: str(arr(b.b_text)[i], 140) || null,
      cta: str(arr(b.b_cta)[i], 30) || null, href: str(arr(b.b_href)[i], 200) || '/', image: imgVal(arr(b.b_image)[i]), alt: '' };
    if (item.title || item.image) list.push(item);
  }
  const before = homeContent('banners');
  AC.saveContent('banners', list, req.user.email);
  AC.audit(req, `Изменил баннеры главной (${list.length})`, { area: 'content', type: 'content', label: 'Баннеры', before: before.map((x) => x.title), after: list.map((x) => x.title) });
  back(res, '/admin/content#ban', 'saved');
});
adminV2.post('/content/tiles', bigParse, (req, res) => {
  const b = req.body; const list = [];
  for (let i = 0; i < 8; i++) { const name = str(arr(b.t_name)[i], 30); if (!name) continue; list.push({ name, href: str(arr(b.t_href)[i], 200) || '/', style: str(arr(b.t_style)[i], 20) || 'default', glyph: str(arr(b.t_glyph)[i], 4) || name.slice(0, 2).toUpperCase(), image: imgVal(arr(b.t_image)[i]) }); }
  AC.saveContent('tiles', list, req.user.email);
  AC.audit(req, `Изменил плитки главной (${list.length})`, { area: 'content', type: 'content', label: 'Плитки', after: list.map((x) => x.name) });
  back(res, '/admin/content#tiles', 'saved');
});
adminV2.post('/content/spotlight', form, (req, res) => {
  const list = arr(req.body.s_slug).map((s) => str(s, 80).replace(/^.*\/p\//, '')).filter(Boolean).slice(0, 3);
  AC.saveContent('spotlight', list, req.user.email);
  AC.audit(req, 'Изменил главные товары', { area: 'content', type: 'content', label: 'Главные товары', after: list });
  back(res, '/admin/content#spot', 'saved');
});

// ---------- Настройки и флаги (12.18–12.19, 12.25) ----------
const BLOCKS = { 1: 'Витрина', 2: 'Покупатель', 3: 'Продавец: оболочка', 4: 'Продавец: дашборд', 5: 'Продавец: товары', 6: 'Продавец: заказы', 7: 'Продавец: чаты', 8: 'Продавец: финансы', 9: 'Реклама', 10: 'Журналы продавца',
  11: 'Поддержка', 12: 'Админка', 13: 'Безопасность', 14: 'Архитектура', 15: 'Сценарии' };
const ctl = (key, r, v) => {
  const t = r.type;
  if (t === 'bool' || t === 'boolean') return toggle('v', v === true, `data-set="${key}" aria-label="${r.label || key}"`);
  if (t === 'fee') return html`<select data-set="${key}" aria-label="${r.label}">${FEES.map((f) => html`<option value="${f}" ${v === f ? 'selected' : ''}>${f}%</option>`)}</select>`;
  if (t === 'enum') return html`<select data-set="${key}" aria-label="${r.label}">${Object.entries(r.options).map(([k, l]) => html`<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`)}</select>`;
  if (t === 'text' && key.endsWith('_text')) return html`<textarea data-set="${key}" rows="2" maxlength="500" aria-label="${r.label}">${v ?? ''}</textarea>`;
  return html`<span class="ad-num"><input data-set="${key}" value="${v ?? ''}" inputmode="${t === 'string' || t === 'text' ? 'text' : 'decimal'}" aria-label="${r.label || key}">${r.unit ? html`<small>${r.unit}</small>` : ''}</span>`;
};
adminV2.get('/settings', (req, res) => {
  const area = AREAS[req.query.area] ? req.query.area : req.query.area === 'tz' ? 'tz' : req.query.area === 'history' ? 'history' : 'public';
  const base = '/admin/settings';
  let body;
  if (area === 'tz') {
    const P = params(req.query, ['q', 'block', 'changed', 'page', 'size']);
    let list = tzFlags();
    const counts = {}; list.forEach((f) => { const b = f.sec.split('.')[0] || '?'; counts[b] = (counts[b] || 0) + 1; });
    if (P.block) list = list.filter((f) => f.sec.split('.')[0] === P.block);
    if (P.changed) list = list.filter((f) => isChanged(f.key));
    const q = P.q.toLowerCase(); if (q) list = list.filter((f) => `${f.key} ${f.label} ${f.title} ${f.sec}`.toLowerCase().includes(q));
    const d = paginate(list, { ...P, size: P.size || '100' }, [100, 200]); let lastT = '';
    body = html`<p class="sz-muted ad-p">Все флаги и параметры из полного ТЗ (${tzFlags().length}). Пока это список: значения сохраняются, но на сайт влияют только настройки в разделах слева с отметкой «Работает».</p>
      <form class="sz-filters" method="get" action="${base}"><input type="hidden" name="area" value="tz">
        <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Слово, ключ или номер пункта ТЗ (например 9.8)" data-debounce aria-label="Поиск флагов"></label>
        <select name="block" data-autosubmit aria-label="Блок ТЗ"><option value="">Все блоки ТЗ</option>${Object.entries(BLOCKS).map(([k, t]) => html`<option value="${k}" ${P.block === k ? 'selected' : ''}>${k}. ${t} · ${counts[k] || 0}</option>`)}</select>
        <select name="changed" data-autosubmit aria-label="Изменённые"><option value="">Все</option><option value="1" ${P.changed ? 'selected' : ''}>Только изменённые</option></select>${resetLink(`${base}?area=tz`, Boolean(P.q || P.block || P.changed))}</form>
      <div class="sz-card ad-flags">${d.list.map((f) => { const head = f.title !== lastT ? html`<div class="ad-flag-sec"><b>${f.sec ? `${f.sec}. ` : ''}${f.title}</b></div>` : ''; lastT = f.title; const v = setting(f.key);
        return html`${head}<div class="ad-flag"><span><span class="ad-flag-l">${f.label.split(' · ').slice(1).join(' · ') || f.label}</span><code>${f.key}</code></span>
          <span class="ad-flag-d">${f.def == null ? html`<small class="sz-muted">в ТЗ без значения</small>` : html`<small class="sz-muted">по ТЗ: ${f.def === true ? 'вкл' : f.def === false ? 'выкл' : String(f.def)}</small>`}</span>${ctl(f.key, { ...f, label: f.label }, v)}</div>`; })}</div>
      ${pager(`${base}`, { ...P, area: 'tz', page: '' }, d, [100, 200])}`;
  } else if (area === 'history') {
    const h = settingsHistory(200);
    body = h.length ? html`<div class="sz-card sz-table ad-t-hist">${h.map((x) => { const r = REGISTRY[x.key] || tzFlag(x.key); return html`<div class="sz-tr"><span>${fmtDT(x.created_at)}</span>${staffChip(x.actor || '')}<span><b>${r?.label || x.key}</b><code class="ad-block">${x.key}</code></span>
      <span class="sz-mono">${x.before} → ${x.after}</span><form method="post" action="${base}/rollback/${x.id}" data-confirm="Вернуть «${r?.label || x.key}» к значению ${x.before}?"><button class="sz-btn sz-btn-ghost" data-tip="Вернуть прежнее значение">Вернуть</button></form></div>`; })}</div>`
      : empty(A.sliders, 'Настройки ещё не меняли', '');
  } else {
    const rows = Object.values(REGISTRY).filter((r) => r.area === area);
    body = html`<div class="sz-card ad-sets">${rows.map((r) => html`<div class="ad-set"><span class="ad-set-t"><b>${r.label}</b>${r.hint ? html`<small>${r.hint}</small>` : ''}</span>
      <span class="ad-set-b">${r.wired ? html`<span class="ad-badge is-on" data-tip="Уже влияет на сайт">Работает</span>` : html`<span class="ad-badge" data-tip="Значение сохранится, подключим вместе с функцией">Заготовка</span>`}${isChanged(r.key) ? html`<span class="ad-badge is-ch" data-tip="По умолчанию: ${String(r.def)}">изменено</span>` : ''}</span>
      <span class="ad-set-c">${ctl(r.key, r, setting(r.key))}</span></div>`)}</div>
      ${area === 'maintenance' ? html`<p class="sz-muted ad-p">Когда сайт закрыт, вы как сотрудник всё равно видите сайт и админку.</p>` : ''}
      ${area === 'seller' ? html`<p class="sz-muted ad-p">Свою комиссию можно задать категории (раздел «Категории») или магазину (карточка продавца). Реклама настраивается в разделе <a href="/admin/ads">«Реклама»</a>.</p>` : ''}`;
  }
  const nav = [...Object.entries(AREAS), ['tz', `Все флаги ТЗ`], ['history', 'История изменений']];
  send(req, res, { title: 'Настройки и флаги', active: 'settings', body: html`
    ${pageHead('Настройки и флаги', html`<a class="sz-btn sz-btn-line" href="${base}/export" data-no-spa download>${A.download} Скачать мои настройки</a><button type="button" class="sz-btn sz-btn-line" data-import="${base}/import">${A.upload} Загрузить из файла</button>`)}
    <div class="ad-set-wrap"><nav class="ad-vtabs">${nav.map(([k, t]) => html`<a href="${base}?area=${k}" class="${area === k ? 'is-on' : ''}">${t}${k === 'tz' ? html`<i>${tzFlags().length}</i>` : AREAS[k] ? html`<i>${Object.values(REGISTRY).filter((r) => r.area === k).length}</i>` : ''}</a>`)}</nav>
      <div class="ad-set-main">${body}</div></div>` });
});
adminV2.post('/settings/set', json, (req, res) => {
  const key = str(req.body?.key, 80); const r = saveSetting(key, req.body?.value, req.user.email, str(req.body?.reason, 300) || null);
  if (r.ok && !r.same) AC.audit(req, 'Изменил настройку', { area: 'settings', type: 'setting', id: key, label: REGISTRY[key]?.label || key, before: r.before, after: r.after });
  res.json(r.ok ? { ok: true } : { ok: false, error: r.error });
});
adminV2.post('/settings/rollback/:id', form, (req, res) => {
  const h = db.prepare('SELECT * FROM settings_history WHERE id = ?').get(Number(req.params.id));
  if (!h) return res.redirect('/admin/settings?area=history');
  const r = saveSetting(h.key, JSON.parse(h.before), req.user.email, 'Откат');
  if (r.ok) AC.audit(req, 'Вернул прежнее значение настройки', { area: 'settings', type: 'setting', id: h.key, label: REGISTRY[h.key]?.label || h.key, before: r.before, after: r.after });
  back(res, '/admin/settings?area=history', r.ok && 'saved', r.error);
});
adminV2.get('/settings/export', (req, res) => {
  const values = Object.fromEntries(db.prepare('SELECT key, value FROM platform_settings').all().map((r) => [r.key, JSON.parse(r.value)]));
  for (const k of Object.keys(REGISTRY)) if (!(k in values)) values[k] = setting(k);
  res.set('Content-Disposition', `attachment; filename="reset-settings-${new Date().toISOString().slice(0, 10)}.json"`).json({ type: 'reset-settings', version: 1, values });
});
adminV2.post('/settings/import', json, (req, res) => {
  const v = req.body?.values;
  if (req.body?.type !== 'reset-settings' || !v || typeof v !== 'object') return res.json({ ok: false, error: 'Это не файл настроек RESET. Скачайте пример кнопкой «Скачать мои настройки».' });
  const items = []; const errors = [];
  for (const [k, raw] of Object.entries(v).slice(0, 5000)) { const c = check(k, raw); if (!c.ok) { errors.push(c.error); continue; } const cur = setting(k); if (JSON.stringify(cur) !== JSON.stringify(c.value)) items.push({ key: k, name: REGISTRY[k]?.label || k, before: cur, after: c.value }); }
  if (req.query.apply !== '1') return res.json({ ok: true, preview: true, sum: { change: items.length, same: Object.keys(v).length - items.length - errors.length }, errors: errors.slice(0, 20), items: items.slice(0, 60).map((x) => ({ kind: 'change', name: x.name, slug: `${JSON.stringify(x.before)} → ${JSON.stringify(x.after)}`, diff: [] })) });
  for (const x of items) saveSetting(x.key, x.after, req.user.email, 'Загрузка из файла');
  AC.audit(req, `Загрузил настройки из файла: изменено ${items.length}`, { area: 'settings', type: 'import' });
  res.json({ ok: true, sum: { change: items.length } });
});

// ---------- Журнал действий (12.23) ----------
const AREA_NAMES = { users: 'Пользователи', sellers: 'Продавцы', products: 'Товары', categories: 'Категории', moderation: 'Модерация', refunds: 'Возвраты', disputes: 'Споры', support: 'Поддержка', finance: 'Финансы', ads: 'Реклама', content: 'Главная', settings: 'Настройки', team: 'Команда' };
adminV2.get('/audit', (req, res) => {
  const P = params(req.query, ['who', 'area', 'q', 'from', 'to', 'page', 'size']); const base = '/admin/audit'; const [a, b] = dateRange(P);
  let list = db.prepare('SELECT * FROM admin_audit WHERE created_at >= ? AND created_at <= ? ORDER BY id DESC LIMIT 5000').all(a, Number.isFinite(b) ? b : 8.64e15);
  if (P.who) list = list.filter((x) => x.actor === P.who); if (P.area) list = list.filter((x) => x.area === P.area);
  const q = P.q.toLowerCase(); if (q) list = list.filter((x) => `${x.action} ${x.target_label || ''} ${x.reason || ''} ${x.target_id || ''}`.toLowerCase().includes(q));
  const d = paginate(list, P, [50, 100]); const staff = AC.staffList();
  send(req, res, { title: 'Журнал действий', active: 'audit', body: html`${pageHead('Журнал действий', '', 'Кто из команды что сделал. У каждого сотрудника свой цвет — его можно поменять в разделе «Команда».')}
    <nav class="ad-chips ad-chips-lg"><a class="ad-chip-f ${!P.who ? 'is-on' : ''}" href="${qs(base, { ...P, who: '', page: '' })}">Все</a>${staff.map((s) => html`<a class="ad-chip-f ad-who c-${s.color} ${P.who === s.email ? 'is-on' : ''}" href="${qs(base, { ...P, who: s.email, page: '' })}"><i></i>${s.nick}</a>`)}</nav>
    <form class="sz-filters" method="get" action="${base}"><input type="hidden" name="who" value="${P.who}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Действие, объект или причина" data-debounce aria-label="Поиск"></label>
      <select name="area" data-autosubmit aria-label="Раздел"><option value="">Все разделы</option>${Object.entries(AREA_NAMES).map(([k, t]) => html`<option value="${k}" ${P.area === k ? 'selected' : ''}>${t}</option>`)}</select>
      ${dateInputs(P)}${resetLink(base, Boolean(P.who || P.area || P.q || P.from || P.to))}</form>
    ${auditList(d.list)}${pager(base, { ...P, page: '' }, d, [50, 100])}` });
});

// ---------- Команда: ник и цвет сотрудника для журнала ----------
adminV2.get('/team', (req, res) => {
  const staff = AC.staffList(); const me = AC.staffOf(req.user.email); const owner = config.adminEmails.includes(req.user.email) || AC.demoAdmin();
  const swatches = (cur) => html`<div class="ad-sw">${Object.entries(AC.COLORS).map(([k, t]) => html`<label class="ad-sw-i c-${k}" data-tip="${t}"><input type="radio" name="color" value="${k}" ${cur === k ? 'checked' : ''}><i></i></label>`)}</div>`;
  send(req, res, { title: 'Команда', active: 'team', body: html`${pageHead('Команда', '', 'Сотрудники, у которых есть доступ к админке. Ник и цвет видны в журнале действий и в обращениях.')}
    <div class="ad-team">${staff.map((s) => html`<form class="sz-card ad-mate" method="post" action="/admin/team/save"><input type="hidden" name="email" value="${s.email}">
      <div class="ad-mate-h"><span class="sz-ava ad-ava c-${s.color}">${s.nick.slice(0, 1).toUpperCase()}</span><span><b>${s.nick}</b><small>${s.email} · ${s.owner ? 'владелец' : 'сотрудник'}</small></span></div>
      ${owner || s.email === me.email ? html`<label class="sz-field"><span>Ник</span><input name="nick" value="${s.nick}" maxlength="24" required></label>${swatches(s.color)}
        <div class="sz-form-foot">${owner && !s.owner ? html`<button class="sz-btn sz-btn-ghost ad-danger" formaction="/admin/team/remove" data-confirm="Убрать доступ к админке у ${s.email}?">Убрать доступ</button>` : ''}<button class="sz-btn sz-btn-line">Сохранить</button></div>` : ''}</form>`)}</div>
    ${owner ? html`<form class="sz-card ad-form ad-mate-new" method="post" action="/admin/team/save"><h2 class="sz-h2">Добавить сотрудника</h2><p class="sz-muted">Человек входит на сайт по своей почте и коду, у него появляется пункт «Админка». Права пока у всех одинаковые.</p>
      <div class="sz-row2"><label class="sz-field"><span>Почта</span><input name="email" type="email" required maxlength="120"></label><label class="sz-field"><span>Ник</span><input name="nick" maxlength="24" placeholder="Например: Макс"></label></div>${swatches('violet')}
      <div class="sz-form-foot"><button class="sz-btn sz-btn-main">${I.plus} Добавить</button></div></form>` : ''}` });
});
adminV2.post('/team/save', form, (req, res) => {
  const owner = config.adminEmails.includes(req.user.email) || AC.demoAdmin();
  const email = str(req.body.email, 120).toLowerCase();
  if (!owner && email !== req.user.email) return back(res, '/admin/team', null, 'Менять можно только свой ник и цвет.');
  const r = AC.saveStaff(req.user.email, { email, nick: req.body.nick, color: req.body.color });
  if (r.ok) AC.audit(req, r.created ? 'Добавил сотрудника' : 'Изменил ник или цвет', { area: 'team', type: 'staff', id: email, label: str(req.body.nick, 24) || email });
  back(res, '/admin/team', r.ok && (r.created ? 'added' : 'saved'), r.error);
});
adminV2.post('/team/remove', form, (req, res) => {
  if (!(config.adminEmails.includes(req.user.email) || AC.demoAdmin())) return back(res, '/admin/team', null, 'Нет прав.');
  const r = AC.removeStaff(req.body.email);
  if (r.ok) AC.audit(req, 'Убрал доступ сотрудника', { area: 'team', type: 'staff', id: str(req.body.email), label: str(req.body.email) });
  back(res, '/admin/team', r.ok && 'deleted', r.error);
});
