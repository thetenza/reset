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
import { topupBlock, showcaseBlock } from '../views.js';
import * as catalog from '../catalog.js';
import { adminV2, form, json, send, back, str, params, paginate, dateRange, dateInputs, resetLink, auditList, prodState } from './index.js';
import { pageHead, A, I, rub, fmtDT, pill, empty, pager, qs, tabs, modalTpl, reasonField, staffChip, tip, thumb, toggle, curSwitch } from './ui.js';

const big = express.urlencoded({ extended: false, limit: '16mb' });

// ---------- Модерация (12.16): всё на одной странице, вкладки не уводят в другие разделы ----------
const candidates = () => db.prepare(`SELECT p.*, s.name AS store_name, s.created_at AS store_created, c.name AS cat FROM store_products p JOIN stores s ON s.id = p.store_id LEFT JOIN categories c ON c.id = p.category_id
  WHERE p.status IN ('active','paused') AND (p.mod_status = 'review' OR (p.mod_status IS NULL AND (p.mod_checked_at IS NULL OR p.updated_at > p.mod_checked_at)))
  ORDER BY (p.mod_status = 'review') DESC, p.updated_at ASC LIMIT 500`).all();
// Почему товар нужно смотреть человеку. Пусто — товар чистый, его одобряет автопроверка
export function whyManual(p) {
  const out = []; const hits = AC.findWords(`${p.title} ${p.description || ''} ${p.instruction || ''}`);
  const words = hits.filter((h) => !h.contact); const contacts = hits.filter((h) => h.contact);
  if (words.length) out.push(`Запрещённые слова: ${words.map((w) => w.word).join(', ')}`);
  if (contacts.length) out.push(`Контакты: ${contacts.map((w) => `${w.label} «${w.word}»`).join(', ')}`);
  if (p.mod_status === 'review') out.push('Продавец исправил товар после снятия — проверьте исправление');
  const past = db.prepare("SELECT COUNT(*) AS n FROM mod_history WHERE product_id = ? AND action = 'block'").get(p.id).n;
  if (past && p.mod_status !== 'review') out.push(`Этот товар уже снимали: ${past} раз`);
  const strikes = AC.storeStrikes(p.store_id);
  if (strikes) out.push(`У продавца были нарушения: ${strikes}`);
  const days = Number(setting('moderation_new_seller_days')) || 0;
  if (days && p.store_created && now() - p.store_created < days * 86_400_000) out.push(`Новый продавец: магазину меньше ${days} дн.`);
  if (!setting('moderation_auto')) out.push('Автопроверка выключена в настройках');
  return { reasons: out, hits };
}
const queue = () => {
  const list = [];
  for (const p of candidates()) {
    const w = whyManual(p);
    if (!w.reasons.length) { // чистый товар — одобряем сами и пишем в историю
      db.prepare('UPDATE store_products SET mod_checked_at = ?, mod_auto_at = ? WHERE id = ?').run(now(), now(), p.id);
      AC.modLog(p, 'auto', null, null, 'auto');
    } else list.push({ ...p, ...w });
  }
  return list.slice(0, 200);
};
const FIX_TPL = ['Уберите контакты (Telegram, телефон, ссылки) из описания — общение только в чате заказа.', 'Название не совпадает с товаром. Напишите, что именно покупатель получит.', 'Добавьте инструкцию: как активировать или получить товар.', 'Уберите чужие логотипы и картинки, на которые у вас нет прав.', 'Переместите товар в подходящую категорию.', 'Цена или регион указаны неверно. Проверьте и исправьте.'];
const STEP = { block: 'Снят', approve: 'Одобрен', auto: 'Одобрен автоматически' };
const mark = (text, hits) => { if (!hits.length || !text) return text || ''; const re = new RegExp(`(${hits.map((w) => w.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi'); return String(text).split(re).map((p, i) => (i % 2 ? html`<mark>${p}</mark>` : p)); };
// Категория полным путём для выпадающего списка с поиском (раздел → игра → тип)
const catPathOpts = (cur) => {
  const all = db.prepare('SELECT id, name, parent_id FROM categories').all(); const by = new Map(all.map((c) => [c.id, c]));
  const path = (c) => { const out = []; let x = c; for (let i = 0; x && i < 5; i += 1) { out.unshift(x.name); x = by.get(x.parent_id); } return out.join(' → '); };
  return all.map((c) => [c.id, path(c)]).sort((a, b) => a[1].localeCompare(b[1], 'ru')).map(([id, t]) => html`<option value="${id}" ${cur === id ? 'selected' : ''}>${t}</option>`);
};
adminV2.get('/moderation', (req, res) => {
  const tab = ['reviews', 'words', 'blocked', 'auto', 'stores'].includes(req.query.tab) ? req.query.tab : '';
  const base = '/admin/moderation'; const q = queue(); const words = AC.words();
  const blocked = db.prepare("SELECT p.*, s.name AS store_name FROM store_products p JOIN stores s ON s.id = p.store_id WHERE p.mod_status = 'blocked' ORDER BY p.mod_at DESC LIMIT 200").all();
  const reviews = db.prepare(`SELECT r.*, o.store_id, o.raw, s.name AS store_name, u.email FROM order_reviews r JOIN orders o ON o.id = r.order_id LEFT JOIN stores s ON s.id = o.store_id LEFT JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 300`).all();
  const checkRev = setting('moderation_reviews');
  // Разбор 11.37: проверяем не только товары — названия и описания магазинов тоже
  const storeHits = db.prepare('SELECT s.id, s.name, s.about, s.created_at, u.email FROM stores s JOIN users u ON u.id = s.owner_user_id').all()
    .map((x) => ({ ...x, hits: AC.findWords(`${x.name} ${x.about || ''}`) })).filter((x) => x.hits.length);
  reviews.forEach((r) => { r.hits = checkRev ? AC.findWords(r.text) : []; r.flag = checkRev && (r.hits.length || r.rating <= 2); r.title = (JSON.parse(r.raw || '{}') || {}).title || 'Товар'; });
  reviews.sort((a, b) => (b.flag && !b.hidden_at) - (a.flag && !a.hidden_at) || b.created_at - a.created_at);
  let body;
  if (!tab) {
    body = q.length ? html`<p class="sz-muted ad-p">Сюда попадают только товары, которые автопроверка не пропустила. Остальные одобряются сами (вкладка «Одобрено автоматически»).</p><div class="ad-mod">${q.map((p) => { const hits = p.hits; const hist = AC.modHistory(p.id).filter((h) => h.action === 'block'); return html`<article class="sz-card ad-mod-c ${hits.length ? 'is-flag' : ''}">
      <a href="/admin/products/s/${p.id}?back=mod">${thumb(p.image, 'sz-thumb ad-thumb-lg ad-thumb-xl')}</a>
      <div class="ad-mod-t"><div class="ad-mod-h"><a href="/admin/products/s/${p.id}?back=mod"><b>${mark(p.title, hits)}</b></a>${pill(p.mod_status === 'review' ? { label: 'Исправлен, ждёт проверки', tone: 'blue' } : p.mod_checked_at ? { label: 'Изменён', tone: 'orange' } : { label: 'Новый', tone: 'green' })}</div>
        <p class="ad-mod-m"><span class="ad-tag">${p.cat || 'Без категории'}</span><span>${p.store_name}</span><b>${rub(p.price)}</b><span class="sz-muted">${fmtDT(p.updated_at)}</span></p>
        <div class="ad-why"><b>Почему на ручной проверке</b><ul>${p.reasons.map((r) => html`<li>${r}</li>`)}</ul></div>
        ${hist.length ? html`<div class="ad-why is-past"><b>Прошлые снятия</b><ul>${hist.slice(0, 3).map((h) => html`<li>${fmtDT(h.created_at)} · ${S.MOD_REASONS[h.reason] || h.reason || ''}${h.note ? html`: <i>${h.note}</i>` : ''}</li>`)}</ul></div>` : ''}
        <p class="ad-mod-d">${mark((p.description || '').slice(0, 400), hits)}</p>
        <form method="post" action="/admin/products/s/${p.id}/category" class="ad-row-form ad-mod-cat"><input type="hidden" name="ret" value="${base}"><select name="cat" data-search aria-label="Категория"><option value="">Без категории</option>${catPathOpts(p.category_id)}</select><button class="sz-btn sz-btn-line" data-tip="Перенести товар в выбранную категорию">Перенести</button></form></div>
      <div class="ad-mod-a"><form method="post" action="/admin/products/s/${p.id}/approve" data-confirm="Одобрить «${p.title}»? Товар останется в продаже."><input type="hidden" name="ret" value="${base}"><button class="sz-btn sz-btn-line">${I.check} Всё в порядке</button></form>
        <button type="button" class="sz-btn sz-btn-line ad-danger" data-modal-open="rj-${p.id}">Снять с продажи</button><a class="sz-btn sz-btn-ghost" href="/p/${p.slug}" target="_blank" rel="noopener" data-no-spa>${I.ext} Открыть на сайте</a></div>
      ${modalTpl(`rj-${p.id}`, 'Снять товар с продажи', html`<input type="hidden" name="ret" value="${base}"><p class="sz-muted">Товар пропадёт с сайта. Продавец увидит причину и что исправить; после исправления товар вернётся сюда.</p>
        <label class="sz-field"><span>Причина</span><select name="why">${Object.entries(S.MOD_REASONS).map(([k, t]) => html`<option value="${k}" ${(hits.some((h) => h.contact) ? k === 'contacts' : hits.length && k === 'forbidden') ? 'selected' : ''}>${t}</option>`)}</select></label>
        <div class="ad-fills"><small class="sz-muted">Быстрые ответы — нажмите, чтобы добавить:</small>${FIX_TPL.map((t) => html`<button type="button" class="ad-fill" data-fill="${t}">${t}</button>`)}</div>
        <label class="sz-field"><span>Что исправить (необязательно)</span><textarea name="reason" rows="3" maxlength="300" data-fill-to placeholder="Если пусто, продавец увидит только причину"></textarea></label>`, `/admin/products/s/${p.id}/reject`, 'Снять с продажи')}</article>`; })}</div>`
      : empty(A.shield, 'Ручная проверка пуста', 'Новые чистые товары одобряются автоматически. Здесь появятся товары с запрещёнными словами, контактами, от новых продавцов и продавцов с нарушениями.');
  } else if (tab === 'auto') {
    const auto = db.prepare("SELECT p.*, s.name AS store_name FROM store_products p JOIN stores s ON s.id = p.store_id WHERE p.mod_auto_at IS NOT NULL ORDER BY p.mod_auto_at DESC LIMIT 100").all();
    body = auto.length ? html`<p class="sz-muted ad-p">Эти товары автопроверка пропустила сама: нет запрещённых слов и контактов, у продавца нет нарушений. Если что-то не так, откройте товар и снимите его.</p><div class="sz-card sz-table ad-t-prods">${auto.map((p) => html`<div class="sz-tr sz-click" data-href="/admin/products/s/${p.id}"><a class="sz-prod" href="/admin/products/s/${p.id}">${thumb(p.image)}<span><b>${p.title}</b><small>${p.store_name}</small></span></a>
      <span class="sz-num">${rub(p.price)}</span><span>${fmtDT(p.mod_auto_at)}</span><span>${pill(prodState(p))}</span></div>`)}</div>` : empty(A.shield, 'Пока ничего', 'Здесь будут товары, одобренные автоматически.');
  } else if (tab === 'blocked') {
    body = blocked.length ? html`<div class="sz-card sz-table ad-t-prods">${blocked.map((p) => html`<div class="sz-tr sz-click" data-href="/admin/products/s/${p.id}"><a class="sz-prod" href="/admin/products/s/${p.id}">${thumb(p.image)}<span><b>${p.title}</b><small>${p.store_name}</small></span></a>
      <span class="sz-muted">${S.MOD_REASONS[p.mod_reason] || ''}${p.mod_note ? `: ${p.mod_note}` : ''}</span><span>${fmtDT(p.mod_at)}</span><span>${pill(prodState(p))}</span></div>`)}</div>` : empty(A.shield, 'Снятых товаров нет', '');
  } else if (tab === 'stores') {
    body = storeHits.length ? html`<p class="sz-muted ad-p">Магазины, в названии или описании которых нашлись запрещённые слова или контакты. Откройте магазин и ограничьте его, если это нарушение.</p>
      <div class="sz-card sz-table ad-t-stmod"><div class="sz-tr sz-th"><span>Магазин</span><span>Что нашли</span><span>Владелец</span><span></span></div>
      ${storeHits.map((x) => html`<div class="sz-tr"><span><b>${mark(x.name, x.hits)}</b><small class="sz-muted ad-block">${mark(String(x.about || '').slice(0, 160), x.hits)}</small></span><span>${x.hits.map((h) => h.word).join(', ')}</span><span>${x.email}</span><a class="sz-btn sz-btn-line" href="/admin/sellers/${x.id}">Открыть</a></div>`)}</div>`
      : empty(A.shield, 'Нарушений в магазинах нет', 'Проверяем название и описание каждого магазина по списку запрещённых слов.');
  } else if (tab === 'reviews') {
    const rf = req.query.f === 'all' ? 'all' : 'check'; const need = reviews.filter((r) => r.flag && !r.hidden_at && !r.mod_ok_at);
    const shown = rf === 'all' ? reviews : need;
    body = html`<div class="sz-filters"><nav class="sz-seg"><a href="${base}?tab=reviews" class="${rf === 'check' ? 'is-on' : ''}">Нужно проверить ${need.length}</a><a href="${base}?tab=reviews&f=all" class="${rf === 'all' ? 'is-on' : ''}">Все отзывы ${reviews.length}</a></nav>
      <span class="sz-muted ad-small">На проверку попадают отзывы с запрещёнными словами, контактами или оценкой 1–2. Остальные публикуются сами.</span></div>
    ${shown.length ? html`<div class="ad-revs">${shown.map((r) => html`<article class="sz-card ad-rev ${r.hidden_at ? 'is-hidden' : r.flag ? 'is-flag' : ''}">
      <div class="ad-rev-h"><span class="ad-stars">${[1, 2, 3, 4, 5].map((n) => html`<i class="${n <= r.rating ? 'is-on' : ''}">★</i>`)}</span><b>${r.title}</b><span class="sz-muted">${r.store_name || 'RESET'} · ${r.email || ''} · ${fmtDT(r.created_at)}</span>${r.hidden_at ? pill({ label: 'Скрыт', tone: 'gray' }) : ''}</div>
      ${r.text ? html`<p>${mark(r.text, r.hits)}</p>` : html`<p class="sz-muted">Без текста</p>`}
      ${r.seller_reply ? html`<p class="ad-rev-reply"><small>Ответ продавца</small>${r.seller_reply}</p>` : ''}
      ${r.hidden_at ? html`<p class="sz-muted ad-small">Скрыт: ${r.hidden_reason}</p>` : ''}
      <div class="ad-rev-a"><a class="sz-btn sz-btn-ghost" href="/admin/orders/${r.order_id}">Заказ</a><button type="button" class="sz-btn sz-btn-ghost" data-modal-open="re-${r.order_id}">${I.edit || ''} Изменить</button>${modalTpl(`re-${r.order_id}`, 'Изменить отзыв', html`<p class="sz-muted">Правка сразу появится на сайте. Покупатель и продавец не получат уведомления, в журнале действий останется «было → стало».</p>
        <div class="ad-rate-pick" role="radiogroup" aria-label="Оценка">${[5, 4, 3, 2, 1].map((n) => html`<label><input type="radio" name="rating" value="${n}" ${n === r.rating ? 'checked' : ''}><span>${n} ★</span></label>`)}</div>
        <label class="sz-field"><span>Текст отзыва</span><textarea name="text" rows="4" maxlength="2000">${r.text || ''}</textarea></label>
        <label class="sz-field"><span>Ответ продавца</span><textarea name="reply" rows="3" maxlength="2000">${r.seller_reply || ''}</textarea></label>
        ${reasonField('Например: убрали мат по просьбе покупателя')}`, `/admin/moderation/review/${r.order_id}/edit`, 'Сохранить')}${r.flag && !r.hidden_at && !r.mod_ok_at ? html`<form method="post" action="/admin/moderation/review/${r.order_id}/ok"><button class="sz-btn sz-btn-line">${I.check} Всё в порядке</button></form>` : ''}${r.hidden_at ? html`<form method="post" action="/admin/moderation/review/${r.order_id}/show"><button class="sz-btn sz-btn-line">Вернуть отзыв</button></form>`
        : html`<button type="button" class="sz-btn sz-btn-line ad-danger" data-modal-open="rh-${r.order_id}">Скрыть</button>${modalTpl(`rh-${r.order_id}`, 'Скрыть отзыв', html`<p class="sz-muted">Отзыв не будет показан на сайте. Автор и продавец увидят причину.</p>${reasonField('Например: оскорбления, реклама, контакты')}`, `/admin/moderation/review/${r.order_id}/hide`, 'Скрыть')}`}</div></article>`)}</div>`
      : empty(I.star, rf === 'check' ? 'Проверять нечего' : 'Отзывов пока нет', rf === 'check' ? 'Все отзывы прошли автопроверку.' : '')}`;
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
    ${tabs(base, [['', 'Ручная проверка', q.length], ['auto', 'Одобрено автоматически'], ['blocked', 'Снятые товары', blocked.length], ['reviews', 'Отзывы', reviews.filter((r) => r.flag && !r.hidden_at && !r.mod_ok_at).length], ['stores', 'Магазины', storeHits.length], ['words', 'Запрещённые слова', words.length]], tab)}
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
try { db.exec('ALTER TABLE order_reviews ADD COLUMN mod_ok_at INTEGER'); } catch { /* уже есть */ }
adminV2.post('/moderation/review/:id/:act', form, (req, res, next) => {
  if (!['hide', 'show', 'ok', 'edit'].includes(req.params.act)) return next();
  const r = db.prepare('SELECT * FROM order_reviews WHERE order_id = ?').get(req.params.id); const ret = '/admin/moderation?tab=reviews';
  if (!r) return res.redirect(ret);
  if (req.params.act === 'ok') { // Разбор 11.44: отзыв проверен — остаётся на сайте и уходит из очереди
    db.prepare('UPDATE order_reviews SET mod_ok_at = ? WHERE order_id = ?').run(now(), r.order_id);
    AC.audit(req, 'Одобрил отзыв', { area: 'moderation', type: 'order', id: r.order_id, label: `${r.rating}★ ${String(r.text || '').slice(0, 40)}` });
    return back(res, ret, 'approved');
  }
  const reason = str(req.body.reason, 300);
  if (req.params.act === 'edit') { // Разбор 18: ручная правка отзыва админом (оценка, текст, ответ продавца)
    const rating = Math.min(5, Math.max(1, Number(req.body.rating) || r.rating)); const text = str(req.body.text, 2000) || null; const reply = str(req.body.reply, 2000) || null;
    db.prepare('UPDATE order_reviews SET rating = ?, text = ?, seller_reply = ? WHERE order_id = ?').run(rating, text, reply, r.order_id);
    AC.audit(req, 'Изменил отзыв', { area: 'moderation', type: 'order', id: r.order_id, label: `${rating}★`, reason: reason || null, before: { оценка: r.rating, текст: r.text, ответ: r.seller_reply }, after: { оценка: rating, текст: text, ответ: reply } });
    return back(res, req.body.back && /^\/admin\//.test(req.body.back) ? req.body.back : ret, 'saved');
  }
  if (req.params.act === 'hide') {
    db.prepare('UPDATE order_reviews SET hidden_at = ?, hidden_reason = ? WHERE order_id = ?').run(now(), reason, r.order_id);
    db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, kind) VALUES (?, 'system', ?, ?, 'support')").run(r.order_id, `Поддержка скрыла отзыв${reason ? `: ${reason}` : ''}`, now());
  } else db.prepare('UPDATE order_reviews SET hidden_at = NULL, hidden_reason = NULL WHERE order_id = ?').run(r.order_id);
  AC.audit(req, req.params.act === 'hide' ? 'Скрыл отзыв' : 'Вернул отзыв', { area: 'moderation', type: 'order', id: r.order_id, label: `${r.rating}★ ${String(r.text || '').slice(0, 40)}`, reason: reason || null });
  back(res, ret, req.params.act === 'hide' ? 'hidden' : 'shown');
});

// ---------- Главная страница: баннеры, плитки, главные товары (1.8.3) ----------
const readCfg = (file, d) => { try { return JSON.parse(fs.readFileSync(path.join(config.root, 'config', file), 'utf8')); } catch { return d; } };
export const homeContent = (key) => AC.content(key) ?? readCfg(`${key}.json`, []);
const EYEBROW_FONTS = { '': 'Заглавные, мелко', plain: 'Обычные буквы', big: 'Крупно, как заголовок', light: 'Тонкий, без заглавных' };
const SCENES = { sunset: 'Закат', night: 'Ночь', waves: 'Волны', pier: 'Пирс' };
adminV2.get('/content', async (req, res) => {
  const banners = homeContent('banners'); const tiles = homeContent('tiles'); const topup = homeContent('topup');
  const changed = (k) => Boolean(AC.content(k));
  const img = (name, src, cls) => html`<div class="ad-img ${cls}" data-img><img src="${src || ''}" alt="" ${src ? '' : 'hidden'}><input type="hidden" name="${name}" value="${src || ''}">
    <label class="ad-img-up">${A.upload}<span>Заменить картинку</span><input type="file" accept="image/png,image/jpeg,image/webp" data-img-file></label><label class="ad-img-all" aria-label="Заменить картинку"><input type="file" accept="image/png,image/jpeg,image/webp" data-img-file></label></div>`;
  const banner = (b, i) => html`<div class="sz-card ad-ban" data-ban>
    <div class="ad-ban-n"><span class="ad-drag" data-tip="Перетащите мышкой, чтобы поменять порядок">⠿</span><b>Баннер ${i + 1}</b>
      <label class="ad-ban-show"><select name="b_show" aria-label="Показывать баннер"><option value="1">Показывать</option><option value="0" ${b.hidden ? 'selected' : ''}>Скрыт</option></select></label><span class="ad-acts"><button type="button" class="sz-ibtn" data-ban-move="-1" data-tip="Выше">${A.up}</button><button type="button" class="sz-ibtn ad-flip" data-ban-move="1" data-tip="Ниже">${A.up}</button><button type="button" class="sz-ibtn ad-danger" data-ban-del data-tip="Убрать баннер">${I.trash}</button></span></div>
    ${img('b_image', b.image, 'is-ban')}
    <div class="sz-row3"><label class="sz-field"><span>Надпись сверху</span><input name="b_eyebrow" value="${b.eyebrow || ''}" maxlength="60"></label>
      <label class="sz-field"><span>Шрифт надписи</span><select name="b_font">${Object.entries(EYEBROW_FONTS).map(([k, t]) => html`<option value="${k}" ${(b.font || '') === k ? 'selected' : ''}>${t}</option>`)}</select></label><label class="sz-field"><span>Заголовок</span><input name="b_title" value="${b.title || ''}" maxlength="80"></label></div>
    <label class="sz-field"><span>Текст под заголовком</span><input name="b_text" value="${b.text || ''}" maxlength="140"></label>
    <div class="sz-row3"><label class="sz-field"><span>Кнопка</span><input name="b_cta" value="${b.cta || ''}" maxlength="30"></label><label class="sz-field"><span>Ссылка</span><input name="b_href" value="${b.href || ''}" maxlength="200" placeholder="/c/gta"></label>
      <label class="sz-field"><span>Фон без картинки</span><select name="b_scene">${Object.entries(SCENES).map(([k, t]) => html`<option value="${k}" ${b.scene === k ? 'selected' : ''}>${t}</option>`)}</select></label></div></div>`;
  send(req, res, { title: 'Главная страница', active: 'content', body: html`
    ${pageHead('Главная страница', html`<a class="sz-btn sz-btn-line" href="/" target="_blank" rel="noopener" data-no-spa>${I.ext} Открыть главную</a>`, 'Меняйте баннеры и плитки здесь — сайт обновится сразу, без программиста.')}
    <nav class="ad-anchors"><a href="#ban">Баннеры ${banners.length}</a><a href="#tiles">Плитки ${tiles.length}</a><a href="#topup">Главные товары и пополнение</a></nav>
    <p class="sz-muted ad-p">Порядок на сайте: баннеры → плитки → главные товары и пополнение → лента «Чаще покупают» (собирается сама по продажам). Места в «Главных товарах» достаются продавцам на аукционе рекламы (раздел <a href="/admin/ads">Реклама</a>).</p>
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
    ${topupEditor(topup, req.query.tt)}` });
});
// Предпросмотр ряда «Главные товары + Пополнение» ровно как на сайте: та же вёрстка и стили, в рамке на странице админки
adminV2.get('/content/preview', async (req, res) => {
  // Разбор 13: выключенный блок всё равно виден в админке (чтобы настроить заранее), поверх — полоса «Выключен»
  const spot = await catalog.spotlight(homeContent('spotlight')); const topup = homeContent('topup').filter((x) => !x.hidden);
  const band = '<div class="ad-off-band">Выключен — на сайте не показывается</div>';
  let body = String(showcaseBlock(spot, topup));
  if (setting('public_home_spot') === false) body = body.replace('class="glass glass-orange spot-box"', 'class="glass glass-orange spot-box is-off"').replace(/(class="glass glass-orange spot-box is-off"[^>]*>)/, `$1${band}`);
  if (setting('public_home_topup') === false) body = body.replace('class="glass topup2"', 'class="glass topup2 is-off"').replace(/(class="glass topup2 is-off"[^>]*>)/, `$1${band}`);
  res.set('X-Frame-Options', 'SAMEORIGIN').set('Content-Security-Policy', "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self'; script-src 'self'; frame-ancestors 'self'");
  res.send(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/static/theme.js"></script><link rel="stylesheet" href="/static/styles.css"><link rel="stylesheet" href="/static/admin-prev.css"><base target="_blank"><script src="/static/admin-prev.js"></script></head><body class="ad-prev"><main id="main">${body}</main>${topup.length ? '<script src="/static/topup.js" defer></script>' : ''}</body></html>`);
});
const bigParse = express.urlencoded({ extended: true, limit: '16mb' });
// Разбор 11.48: редактор пополнения как на GGSEL — вкладки слева (вкл/выкл, порядок), справа всё о вкладке:
// тип (своя сумма / номиналы / варианты), регионы с валютой и курсом, быстрые суммы, мин/макс, номиналы, поля логина.
const TKINDS = { amount: 'Своя сумма (как Steam)', nominal: 'Номиналы (карты PSN, Xbox)', options: 'Варианты с ценой (ключи)' };
const CURS = { RUB: '₽ рубль', USD: '$ доллар', EUR: '€ евро', KZT: '₸ тенге', TRY: '₺ лира', INR: '₹ рупия', UAH: '₴ гривна', BYN: 'Br бел. рубль', GBP: '£ фунт', PLN: 'zł злотый', BRL: 'R$ реал', AED: 'AED дирхам' };
const numsOf = (v) => String(v || '').split(/[,; ]+/).map((x) => Number(String(x).replace(',', '.'))).filter((n) => n > 0);
function topupEditor(topup, ttRaw) {
  const ti = Math.min(Math.max(0, Number(ttRaw) || 0), Math.max(0, topup.length - 1)); const t = topup[ti] || {};
  const regRow = (r = {}) => html`<div class="ad-reg" data-reg>
    <input name="r_code" value="${r.code || ''}" maxlength="6" placeholder="RU" aria-label="Код региона">
    <select name="r_cur" aria-label="Валюта">${Object.entries(CURS).map(([k, v]) => html`<option value="${k}" ${(r.cur || 'RUB') === k ? 'selected' : ''}>${v}</option>`)}</select>
    <input name="r_label" value="${r.label || ''}" maxlength="20" placeholder="RU, ₽" aria-label="Подпись на кнопке">
    ${t.kind === 'nominal' ? html`<textarea name="r_nom" rows="2" data-grow placeholder="250 = 446" aria-label="Номиналы: номинал = цена в рублях">${(r.nominals || []).map(([a, b]) => `${a} = ${b}`).join('\n')}</textarea>`
      : html`<input name="r_rate" value="${r.rate ?? ''}" inputmode="decimal" placeholder="1" aria-label="Курс: сколько рублей за 1 единицу"><input name="r_chips" value="${(r.chips || []).join(', ')}" placeholder="как у вкладки" aria-label="Быстрые суммы"><input name="r_min" value="${r.min ?? ''}" inputmode="numeric" placeholder="мин" aria-label="Минимум"><input name="r_max" value="${r.max ?? ''}" inputmode="numeric" placeholder="макс" aria-label="Максимум">`}
    <button type="button" class="sz-ibtn ad-danger" data-reg-del aria-label="Убрать регион" data-tip="Убрать регион">${I.x}</button></div>`;
  const head = html`<div class="ad-reg ad-reg-h"><span>Код</span><span>Валюта</span><span>Подпись</span>${t.kind === 'nominal' ? html`<span>Номиналы: «номинал = цена ₽», по строке</span>` : html`<span>Курс, ₽ за 1 ${tip('Сколько рублей платит покупатель за 1 единицу валюты региона. Для рублей — 1 или чуть больше (наценка).')}</span><span>Быстрые суммы</span><span>Мин</span><span>Макс</span>`}<span></span></div>`;
  const spotOn = setting('public_home_spot') !== false; const topOn = setting('public_home_topup') !== false;
  const flag = (key, on, title, text) => html`<form method="post" action="/admin/content/flag" class="sz-card ad-sc-flag ${on ? '' : 'is-off'}"><input type="hidden" name="key" value="${key}"><input type="hidden" name="on" value="0">
    ${toggle('on', on, `data-autosubmit aria-label="Показывать блок «${title}»"`)}<div><b>${title}</b><small>${on ? text : 'Выключен: на сайте блока нет. Ниже он показан, чтобы его можно было настроить заранее.'}</small></div></form>`;
  const KIND_HELP = { amount: ['Своя сумма', 'Покупатель сам вводит сумму. Как Steam.'], nominal: ['Номиналы', 'Готовые суммы карт: 250, 500, 1000. Как PSN и Xbox.'], options: ['Варианты', 'Кнопки на выбор: платформа, издание. Как ключи GTA.'] };
  const ICONS = { steam: 'Steam', ps: 'PlayStation', xbox: 'Xbox', gta: 'GTA', tg: 'Telegram', apple: 'Apple' };
  return html`<section id="topup" class="ad-sec">
    <div class="ad-sec-h"><h2 class="sz-h2">Главные товары и пополнение</h2></div>
    <div class="ad-sc-flags">${flag('public_home_spot', spotOn, 'Главные товары (топ-3)', html`Три места продавцов из аукциона рекламы. Кто сейчас на них и ставки — в разделе <a href="/admin/ads">Реклама</a>. Клик по товару откроет его на сайте.`)}
      ${flag('public_home_topup', topOn, 'Пополнение сервисов', 'Вкладки, цены и регионы настраиваются ниже.')}</div>
    <div class="ad-sc-frame"><iframe src="/admin/content/preview" title="Так блок выглядит на сайте" loading="lazy" data-sc-frame></iframe></div>
    <div class="ad-sec-h ad-tu-h"><h3 class="sz-h3">Вкладки пополнения ${tip('Слева вкладки: тумблер включает, стрелки меняют порядок. Справа — настройки выбранной вкладки по шагам.')}</h3>
      <span class="ad-acts"><form method="post" action="/admin/content/topup/new"><button class="sz-btn sz-btn-line">${I.plus} Вкладка</button></form>${AC.content('topup') ? html`<form method="post" action="/admin/content/topup/reset" data-confirm="Вернуть пополнение как было изначально?"><button class="sz-btn sz-btn-ghost">Вернуть исходные</button></form>` : ''}</span></div>
    <div class="ad-tu">
      <nav class="sz-card ad-tu-tabs">${topup.map((x, i) => html`<div class="ad-tu-t ${i === ti ? 'is-on' : ''} ${x.hidden ? 'is-off' : ''}">
        <form method="post" action="/admin/content/topup/${i}/on"><input type="hidden" name="on" value="0">${toggle('on', !x.hidden, `data-autosubmit aria-label="Показывать «${x.name}»"`)}</form>
        <a href="/admin/content?tt=${i}#topup"><b>${x.name}</b><small>${KIND_HELP[x.kind]?.[0] || ''}${x.regions && x.kind !== 'options' ? ` · ${x.regions.length} рег.` : ''}</small></a>
        <form method="post" action="/admin/content/topup/${i}/move" class="ad-tu-mv"><button class="sz-ibtn" name="d" value="-1" ${i ? '' : 'disabled'} aria-label="Выше">${A.up}</button><button class="sz-ibtn ad-flip" name="d" value="1" ${i < topup.length - 1 ? '' : 'disabled'} aria-label="Ниже">${A.up}</button></form></div>`)}</nav>
      ${topup.length ? html`<form class="sz-card ad-form ad-tu-ed" method="post" action="/admin/content/topup/${ti}" data-tu-form>
        <div class="ad-tu-step"><h4><i>1</i>Вкладка</h4>
          <div class="ad-tu-row"><div class="ad-tu-ico" data-img>${t.icon ? html`<img src="${t.icon}" alt="">` : html`<img src="" alt="" hidden><span class="ad-tu-ico-b">${ICONS[t.brand] || ''}</span>`}<input type="hidden" name="icon" value="${t.icon || ''}">
              <label class="ad-img-all" aria-label="Загрузить свой значок"><input type="file" accept="image/png,image/jpeg,image/webp" data-img-file></label></div>
            <label class="sz-field"><span>Название</span><input name="name" value="${t.name || ''}" maxlength="30" required></label>
            <label class="sz-field"><span>Коротко, для телефона</span><input name="short" value="${t.short || ''}" maxlength="16" placeholder="${t.name || ''}"></label>
            <label class="sz-field"><span>Значок</span><select name="brand">${Object.entries(ICONS).map(([k, v]) => html`<option value="${k}" ${t.brand === k ? 'selected' : ''}>${v}</option>`)}</select></label></div>
          <small class="sz-muted">Свой значок: нажмите на квадрат слева и выберите картинку (квадратная, от 64 × 64). ${t.icon ? html`<button class="ad-linkbtn" name="icon_reset" value="1">Вернуть стандартный</button>` : ''}</small></div>
        <div class="ad-tu-step"><h4><i>2</i>Что выбирает покупатель</h4>
          <div class="ad-tu-kinds">${Object.entries(KIND_HELP).map(([k, [n, h]]) => html`<label class="ad-tu-kind ${t.kind === k ? 'is-on' : ''}"><input type="radio" name="kind" value="${k}" ${t.kind === k ? 'checked' : ''} data-autosubmit><b>${n}</b><small>${h}</small></label>`)}</div></div>
        <div class="ad-tu-step"><h4><i>3</i>${t.kind === 'options' ? 'Цена и кнопки выбора' : 'Суммы и регионы'}</h4>
        ${t.kind === 'options' ? html`<label class="sz-field ad-w-s"><span>Цена без доплат, ₽</span><input name="base" value="${t.base ?? ''}" inputmode="numeric"></label>
          <p class="sz-muted ad-tu-hint">Каждая колонка — ряд кнопок на сайте. Сверху название ряда, ниже по строке на кнопку: «Название = доплата в ₽». Флаг страны — код в конце: «Турция = 0 TR».</p>
          <div class="ad-tu-fields">${[0, 1, 2, 3].map((k) => { const f = (t.fields || [])[k] || {}; return html`<div><input name="f_label" value="${f.label || ''}" maxlength="24" placeholder="${k ? 'Ещё ряд (необязательно)' : 'Например: Платформа'}"><textarea name="f_opts" rows="4" data-grow placeholder="PlayStation = 0">${(f.options || []).map((o) => `${o.text} = ${o.add || 0}${o.flag ? ` ${o.flag}` : ''}`).join('\n')}</textarea></div>`; })}</div>`
          : html`${t.kind === 'amount' ? html`<div class="sz-row3"><label class="sz-field"><span>Быстрые суммы, ₽</span><input name="chips" value="${(t.chips || []).join(', ')}" placeholder="200, 500, 1000"></label>
            <label class="sz-field"><span>Не меньше, ₽</span><input name="min" value="${t.min ?? ''}" inputmode="numeric"></label><label class="sz-field"><span>Не больше, ₽</span><input name="max" value="${t.max ?? ''}" inputmode="numeric"></label></div>`
            : html`<label class="sz-field ad-w-s"><span>Как называется баланс</span><input name="balanceName" value="${t.balanceName || ''}" maxlength="20" placeholder="PS"></label>`}
          <p class="sz-muted ad-tu-hint">${t.kind === 'nominal' ? 'Регион — это кнопка «RU, ₽» на сайте. Номиналы — по строке: «номинал = цена в рублях», например «250 = 446».' : 'Регион — это кнопка «RU, ₽» на сайте. Курс — сколько рублей покупатель платит за 1 единицу валюты региона. Пустые суммы и пределы берутся из полей выше.'}</p>
          <div class="ad-regs" data-regs>${head}${(t.regions || []).map((r) => regRow(r))}</div>
          <template data-reg-tpl>${regRow({})}</template><button type="button" class="sz-btn sz-btn-line ad-btn-xs ad-self-start" data-reg-add>${I.plus} Регион</button>
          ${t.kind === 'amount' ? html`<div class="sz-row3"><label class="sz-field"><span>Поле для логина</span><input name="loginLabel" value="${t.loginLabel || ''}" maxlength="40" placeholder="Логин Steam"></label>
            <label class="sz-field"><span>Подсказка про логин</span><input name="loginHelp" value="${t.loginHelp || ''}" maxlength="200"></label><label class="sz-field"><span>Ссылка-подсказка</span><input name="loginLink" value="${t.loginLink || ''}" maxlength="40" placeholder="Как узнать логин?"></label></div>` : ''}`}</div>
        <div class="ad-tu-step"><h4><i>4</i>Строка под кнопкой «Купить» <small class="sz-muted">необязательно</small></h4>
          <div class="sz-row3"><label class="sz-field"><span>Текст</span><input name="note" value="${t.note || ''}" maxlength="120"></label><label class="sz-field"><span>Куда ведёт ссылка</span><input name="noteLink" value="${t.noteLink || ''}" maxlength="200" placeholder="/c/gta"></label><label class="sz-field"><span>Текст ссылки</span><input name="noteLinkText" value="${t.noteLinkText || ''}" maxlength="40"></label></div></div>
        <div class="sz-form-foot"><button class="sz-btn sz-btn-ghost ad-danger" formaction="/admin/content/topup/${ti}/delete" formnovalidate data-confirm="Удалить вкладку «${t.name}»?">${I.trash} Удалить вкладку</button><button class="sz-btn sz-btn-main">Сохранить</button></div></form>` : ''}
    </div>
  </section>`;
}
adminV2.post('/content/flag', form, (req, res) => {
  const key = ['public_home_spot', 'public_home_topup'].includes(req.body.key) ? req.body.key : null; if (!key) return res.redirect('/admin/content#topup');
  const on = [].concat(req.body.on || []).includes('1'); const r = saveSetting(key, on, req.user.email);
  if (r.ok && !r.same) AC.audit(req, 'Изменил настройку', { area: 'settings', type: 'setting', id: key, label: REGISTRY[key]?.label || key, before: r.before, after: r.after });
  res.redirect('/admin/content#topup');
});
const saveTopup = (req, list, what) => { AC.saveContent('topup', list, req.user.email); AC.audit(req, `Пополнение: ${what}`, { area: 'content', type: 'content', label: 'Пополнение', after: list.map((x) => `${x.name}${x.hidden ? ' (скрыт)' : ''}`) }); };
adminV2.post('/content/topup/new', form, (req, res) => {
  const list = [...homeContent('topup'), { name: 'Новая вкладка', short: 'Новая', brand: 'steam', kind: 'amount', chips: [200, 500, 1000], min: 100, max: 50000, regions: [{ code: 'RU', cur: 'RUB', label: 'RU, ₽', rate: 1 }], hidden: true }];
  saveTopup(req, list, 'добавил вкладку'); res.redirect(`/admin/content?tt=${list.length - 1}#topup`);
});
adminV2.post('/content/topup/:i/:act', form, (req, res, next) => {
  const list = [...homeContent('topup')]; const i = Number(req.params.i); if (!list[i]) return res.redirect('/admin/content#topup');
  if (req.params.act === 'on') { list[i] = { ...list[i], hidden: ![].concat(req.body.on || []).includes('1') }; saveTopup(req, list, `${list[i].hidden ? 'скрыл' : 'показал'} «${list[i].name}»`); return res.redirect(`/admin/content?tt=${i}#topup`); }
  if (req.params.act === 'move') { const j = i + (Number(req.body.d) < 0 ? -1 : 1); if (list[j]) [list[i], list[j]] = [list[j], list[i]]; saveTopup(req, list, 'поменял порядок'); return res.redirect(`/admin/content?tt=${list[j] ? j : i}#topup`); }
  if (req.params.act === 'delete') { const [x] = list.splice(i, 1); saveTopup(req, list, `удалил «${x.name}»`); return res.redirect('/admin/content#topup'); }
  return next();
});
adminV2.post('/content/topup/:i', bigParse, (req, res, next) => {
  if (!/^\d+$/.test(req.params.i)) return next();
  const list = [...homeContent('topup')]; const i = Number(req.params.i); const t0 = list[i]; if (!t0) return res.redirect('/admin/content#topup');
  const b = req.body; const kind = TKINDS[b.kind] ? b.kind : t0.kind;
  const t = { ...t0, brand: ['steam', 'ps', 'xbox', 'gta', 'tg', 'apple'].includes(b.brand) ? b.brand : t0.brand, icon: b.icon_reset ? null : (imgVal(b.icon) || t0.icon || null), name: str(b.name, 30) || t0.name, short: str(b.short, 16) || null, kind, note: str(b.note, 120) || null, noteLink: /^\/[\w\-/?=&%.]*$/.test(str(b.noteLink)) ? str(b.noteLink) : null, noteLinkText: str(b.noteLinkText, 40) || null };
  if (kind !== t0.kind) { list[i] = { ...t, regions: t0.regions || [{ code: 'RU', cur: 'RUB', label: 'RU, ₽', rate: 1 }], fields: t0.fields || [] }; saveTopup(req, list, `сменил тип «${t.name}»`); return res.redirect(`/admin/content?tt=${i}#topup`); }
  if (kind === 'options') {
    t.base = Number(b.base) || t0.base || 0;
    t.fields = arr(b.f_label).map((label, k) => ({ label: str(label, 24), options: String(arr(b.f_opts)[k] || '').split('\n').map((l) => { const m = /^(.+?)\s*=\s*(-?\d+(?:[.,]\d+)?)\s*([A-Z]{2})?\s*$/.exec(l.trim()); return m ? { text: m[1].trim().slice(0, 30), add: Number(m[2].replace(',', '.')), ...(m[3] ? { flag: m[3] } : {}) } : null; }).filter(Boolean) })).filter((f) => f.label && f.options.length);
  } else {
    const codes = arr(b.r_code);
    t.regions = codes.map((code, k) => {
      const r = { code: str(code, 6).toUpperCase(), cur: CURS[arr(b.r_cur)[k]] ? arr(b.r_cur)[k] : 'RUB', label: str(arr(b.r_label)[k], 20) };
      if (kind === 'nominal') r.nominals = String(arr(b.r_nom)[k] || '').split('\n').map((l) => l.split('=').map((x) => Number(String(x).trim().replace(',', '.')))).filter(([a, c]) => a > 0 && c > 0);
      else { r.rate = Number(String(arr(b.r_rate)[k] || '').replace(',', '.')) || 1; const ch = numsOf(arr(b.r_chips)[k]); if (ch.length) r.chips = ch.slice(0, 6); const mn = Number(arr(b.r_min)[k]); const mx = Number(arr(b.r_max)[k]); if (mn > 0) r.min = mn; if (mx > 0) r.max = mx; }
      return r;
    }).filter((r) => r.code && r.label);
    if (kind === 'amount') { const ch = numsOf(b.chips); if (ch.length) t.chips = ch.slice(0, 6); t.min = Number(b.min) || t0.min; t.max = Number(b.max) || t0.max; t.loginLabel = str(b.loginLabel, 40) || null; t.loginHelp = str(b.loginHelp, 200) || null; t.loginLink = str(b.loginLink, 40) || null; }
    else t.balanceName = str(b.balanceName, 20) || null;
  }
  list[i] = t; saveTopup(req, list, `изменил «${t.name}»`);
  back(res, `/admin/content?tt=${i}#topup`, 'saved');
});
const arr = (v) => [].concat(v ?? []).map((x) => String(x));
const imgVal = (v) => { const s = String(v || ''); if (s.startsWith('data:image/')) return saveChatImage(s, 5_000_000); return /^(\/|https:\/\/)[^\s"'<>]{1,400}$/.test(s) ? s : null; };
adminV2.post('/content/:key/reset', form, (req, res) => {
  if (!['banners', 'tiles', 'topup'].includes(req.params.key)) return res.redirect('/admin/content');
  AC.resetContent(req.params.key); AC.audit(req, 'Вернул исходный блок главной', { area: 'content', type: 'content', label: req.params.key });
  back(res, `/admin/content#${req.params.key === 'banners' ? 'ban' : req.params.key}`, 'saved');
});
adminV2.post('/content/banners', bigParse, (req, res) => {
  const b = req.body; const n = arr(b.b_title).length; const list = [];
  for (let i = 0; i < Math.min(n, 6); i++) {
    const item = { scene: SCENES[arr(b.b_scene)[i]] ? arr(b.b_scene)[i] : 'night', eyebrow: str(arr(b.b_eyebrow)[i], 60) || null, title: str(arr(b.b_title)[i], 80), text: str(arr(b.b_text)[i], 140) || null,
      cta: str(arr(b.b_cta)[i], 30) || null, href: str(arr(b.b_href)[i], 200) || '/', image: imgVal(arr(b.b_image)[i]), alt: '',
      font: EYEBROW_FONTS[arr(b.b_font)[i]] && arr(b.b_font)[i] ? arr(b.b_font)[i] : null, hidden: arr(b.b_show)[i] === '0' };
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

// ---------- Настройки и флаги (12.18–12.19, 12.25) ----------
// Понятные разделы для 2944 флагов ТЗ и человеческое описание каждого
const GROUPS = { public: ['Витрина и главная', 'Что видят покупатели на сайте'], search: ['Поиск', 'Поиск, подсказки, похожие слова'], category: ['Категории', 'Дерево, фильтры, SEO категорий'],
  product: ['Товары', 'Карточка товара и публикация'], buyer: ['Кабинет покупателя', 'Покупки, отзывы, споры, профиль'], seller: ['Кабинет продавца', 'Товары, заказы, чаты, финансы продавца'],
  ads: ['Реклама', 'Аукцион, места, поднятие'], finance: ['Деньги и выплаты', 'Баланс, удержание, вывод, возвраты'], support: ['Поддержка', 'Обращения, споры, шаблоны, нормативы'],
  moderation: ['Модерация', 'Проверка товаров, отзывов, стоп-слова'], security: ['Безопасность', 'Входы, сессии, блокировки, защита'], notification: ['Уведомления', 'Письма и уведомления'],
  admin: ['Админка и команда', 'Права, 2FA, действия сотрудников'], audit: ['Журналы', 'Журнал действий и аудит'], maintenance: ['Техработы и восстановление', 'Закрытие сайта, резервные копии'],
  platform: ['Площадка в целом', 'Общие правила, аккаунты, сигналы риска'], geo: ['Языки и страны', 'Регионы, языки, часовой пояс'], localization: ['Языки и страны', 'Регионы, языки, часовой пояс'] };
const KIND = { 'Доступность': 'Включает или выключает', 'Режим': 'Выбирает режим', 'Дней': 'Срок в днях', 'Минут': 'Срок в минутах', 'Часов': 'Срок в часах', 'Обязательно': 'Делает обязательным', 'Лимит': 'Ограничение', 'Процент': 'Процент', 'Количество': 'Количество' };
// Разбор 11.52: поиск понимает начало слова и синонимы («рекл» → реклама, ads; «вывод» → выплата, payout)
const ALIAS = { рекл: 'ads реклам аукцион', вывод: 'payout выплат вывод', выплат: 'payout вывод', отзыв: 'review отзыв', спор: 'dispute спор', возврат: 'refund возврат',
  бан: 'block блок бан', блок: 'block бан блок', комис: 'fee комисс', комм: 'fee комисс', поиск: 'search поиск', главн: 'home главн баннер плитк', баннер: 'banner баннер', плитк: 'tile плитк',
  чат: 'chat чат сообщен', почт: 'mail email почт письм', письм: 'mail email письм', вход: 'auth login вход сесс', модер: 'moderation модер провер', безопас: 'security безопас',
  '2fa': '2fa двухфактор второй шаг', товар: 'product товар', заказ: 'order заказ', категор: 'category категор', пополн: 'topup пополн', маяч: 'alert маяч', нагруз: 'alert нагруз',
  техработ: 'maintenance техработ', кабинет: 'cab кабинет меню', меню: 'cab меню пункт', тем: 'theme тем', цвет: 'color цвет', фото: 'photo image фото картин', файл: 'file upload файл' };
export function searchWords(q) {
  return String(q || '').toLowerCase().trim().split(/\s+/).filter(Boolean).map((w) => {
    const alt = new Set([w, w.length > 5 ? w.slice(0, -2) : w]);
    for (const [k, v] of Object.entries(ALIAS)) if (w.length >= 3 && (w.startsWith(k) || k.startsWith(w))) v.split(' ').forEach((x) => alt.add(x));
    return [...alt];
  });
}
export const matchWords = (hay, words) => { const h = hay.toLowerCase(); return words.every((alts) => alts.some((a) => h.includes(a))); };
export function humanFlag(f) {
  const parts = f.label.split(' · ').slice(1).filter((x) => !/^[a-z_]+$/.test(x)); const last = f.label.split(' · ').at(-1);
  const what = (KIND[last] ? parts.slice(0, -1) : parts).join(' → ');
  const kind = KIND[last] || (f.type === 'boolean' ? 'Включает или выключает' : 'Значение');
  return { kind, what: what || f.title };
}
const BLOCKS = { 1: 'Витрина', 2: 'Покупатель', 3: 'Продавец: оболочка', 4: 'Продавец: дашборд', 5: 'Продавец: товары', 6: 'Продавец: заказы', 7: 'Продавец: чаты', 8: 'Продавец: финансы', 9: 'Реклама', 10: 'Журналы продавца',
  11: 'Поддержка', 12: 'Админка', 13: 'Безопасность', 14: 'Архитектура', 15: 'Сценарии' };
// Разбор 11.49: закреплённые подсказки без «= /c/…» — слово и выбор категории из списка
const pinnedCtl = (key, v) => {
  const cats = db.prepare(`SELECT c.name, c.slug, p.name AS parent FROM categories c LEFT JOIN categories p ON p.id = c.parent_id
    WHERE (c.parent_id IS NULL OR p.parent_id IS NULL) ORDER BY COALESCE(p.sort, c.sort), c.parent_id IS NOT NULL, c.sort, c.name`).all();
  const rows = String(v || '').split('\n').map((l) => l.split('=').map((x) => x.trim())).filter((x) => x[0]);
  while (rows.length < 3) rows.push(['', '']);
  return html`<div class="ad-pinned" data-pinned="${key}">${rows.slice(0, 3).map(([label, href], i) => html`<div class="ad-pin-row"><span class="ad-pin-n">${i + 1}</span>
    <input data-pin-l value="${label || ''}" maxlength="40" placeholder="${i ? 'Пусто' : 'Например: GTA 6'}" aria-label="Подсказка ${i + 1}">
    <select data-pin-h data-search aria-label="Куда ведёт"><option value="">Искать это слово по сайту</option>${cats.map((c) => html`<option value="/c/${c.slug}" ${href === `/c/${c.slug}` ? 'selected' : ''} data-q="${c.slug}">${c.parent ? `${c.parent} → ${c.name}` : c.name}</option>`)}</select></div>`)}</div>`;
};
export const ctl = (key, r, v) => {
  const t = r.type;
  if (t === 'pinned') return pinnedCtl(key, v);
  if (t === 'bool' || t === 'boolean') return toggle('v', v === true, `data-set="${key}" aria-label="${r.label || key}"`);
  if (t === 'fee') return html`<select data-set="${key}" aria-label="${r.label}">${FEES.map((f) => html`<option value="${f}" ${v === f ? 'selected' : ''}>${f}%</option>`)}</select>`;
  if (t === 'enum') return html`<select data-set="${key}" aria-label="${r.label}">${Object.entries(r.options).map(([k, l]) => html`<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`)}</select>`;
  if (t === 'text' && key.endsWith('_text')) return html`<textarea data-set="${key}" rows="2" maxlength="500" aria-label="${r.label}">${v ?? ''}</textarea>`;
  return html`<span class="ad-num"><input data-set="${key}" value="${v ?? ''}" inputmode="${t === 'string' || t === 'text' ? 'text' : 'decimal'}" aria-label="${r.label || key}">${r.unit ? html`<small>${r.unit}</small>` : ''}</span>`;
};
adminV2.get('/settings', (req, res) => {
  const area = AREAS[req.query.area] ? req.query.area : req.query.area === 'tz' ? 'tz' : req.query.area === 'history' ? 'history' : 'admin'; // разбор 28: «Админка» (общие, для вашего экрана) — первой
  const base = '/admin/settings';
  let body;
  if (area === 'tz') {
    const P = params(req.query, ['q', 'g', 't', 'changed', 'page', 'size']);
    const all = tzFlags(); const gName = (g) => (GROUPS[g] || [g])[0];
    const gCount = {}; all.forEach((f) => { const n = gName(f.group); gCount[n] = (gCount[n] || 0) + 1; });
    let list = all;
    const q = P.q.toLowerCase().trim();
    // поиск: каждое слово должно встретиться в названии, описании, ключе или номере пункта
    const ws = searchWords(q);
    if (q) list = list.filter((f) => matchWords(`${f.key} ${f.label} ${f.title} ${f.sec} ${gName(f.group)} ${f.group}`, ws));
    if (P.g) list = list.filter((f) => gName(f.group) === P.g);
    const titles = {}; list.forEach((f) => { if (f.title) titles[f.title] = (titles[f.title] || 0) + 1; });
    if (P.t) list = list.filter((f) => f.title === P.t);
    if (P.changed) list = list.filter((f) => isChanged(f.key));
    const curated = q ? Object.values(REGISTRY).filter((r) => matchWords(`${r.key} ${r.label} ${r.hint} ${r.group || ''} ${AREAS[r.area]}`, ws)) : [];
    const d = paginate(list, { ...P, size: P.size || '50' }, [50, 100]); let lastT = '';
    const Q = { ...P, area: 'tz', page: '' };
    body = html`<p class="sz-muted ad-p">Полный список флагов из ТЗ по разделам. Значения сохраняются сразу. На сайт уже влияют настройки с отметкой «Работает» в разделах слева, остальные подключаем вместе с функциями. Поиск понимает начало слова: «рекл», «вывод», «2fa».</p>
      <form class="sz-filters" method="get" action="${base}"><input type="hidden" name="area" value="tz"><input type="hidden" name="g" value="${P.g}">
        <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Что ищете? Например: реклама режим, вывод, 2FA, отзыв" data-debounce="600" aria-label="Поиск флагов"></label>
        ${Object.keys(titles).length > 1 ? html`<select name="t" data-autosubmit aria-label="Подраздел"><option value="">Все подразделы · ${Object.keys(titles).length}</option>${Object.entries(titles).sort((a, b) => b[1] - a[1]).slice(0, 300).map(([t, n]) => html`<option value="${t}" ${P.t === t ? 'selected' : ''}>${t} · ${n}</option>`)}</select>` : ''}
        <select name="changed" data-autosubmit aria-label="Изменённые"><option value="">Все</option><option value="1" ${P.changed ? 'selected' : ''}>Только изменённые</option></select>${resetLink(`${base}?area=tz`, Boolean(P.q || P.g || P.t || P.changed))}</form>
      <div class="ad-chips ad-chips-lg"><a class="ad-chip-f ${!P.g ? 'is-on' : ''}" href="${qs(base, { ...Q, g: '', t: '' })}">Все <i>${all.length}</i></a>${[...new Set(Object.values(GROUPS).map((x) => x[0]))].filter((n) => gCount[n]).map((n) => html`<a class="ad-chip-f ${P.g === n ? 'is-on' : ''}" href="${qs(base, { ...Q, g: n, t: '' })}" data-tip="${Object.values(GROUPS).find((x) => x[0] === n)[1]}">${n} <i class="is-mute">${gCount[n]}</i></a>`)}</div>
      ${curated.length ? html`<h2 class="sz-h2">Основные настройки</h2><div class="sz-card ad-sets">${curated.map((r) => html`<div class="ad-set"><span class="ad-set-t"><b>${r.label}</b>${r.hint ? html`<small>${r.hint}</small>` : ''}<small><a href="${base}?area=${r.area}">${AREAS[r.area]}</a></small></span><span class="ad-set-b">${r.wired ? html`<span class="ad-badge is-on">Работает</span>` : html`<span class="ad-badge">Заготовка</span>`}</span><span class="ad-set-c">${ctl(r.key, r, setting(r.key))}</span></div>`)}</div><h2 class="sz-h2 ad-h2">В полном списке · ${list.length}</h2>` : ''}
      ${d.list.length ? html`<div class="sz-card ad-flags">${d.list.map((f) => { const head = f.title !== lastT ? html`<div class="ad-flag-sec"><b>${f.title}</b><small class="sz-muted">${gName(f.group)}${f.sec ? ` · пункт ТЗ ${f.sec}` : ''}</small></div>` : ''; lastT = f.title; const v = setting(f.key); const h = humanFlag(f);
        return html`${head}<div class="ad-flag"><span><span class="ad-flag-l"><b>${h.kind}:</b> ${h.what}</span><code>${f.key}</code></span>
          <span class="ad-flag-d">${f.def == null ? html`<small class="sz-muted">значение не задано</small>` : html`<small class="sz-muted">по умолчанию: ${f.def === true ? 'включено' : f.def === false ? 'выключено' : String(f.def)}</small>`}</span>${ctl(f.key, { ...f, label: f.label }, v)}</div>`; })}</div>
      ${pager(`${base}`, Q, d, [50, 100])}` : empty(I.search, 'Ничего не нашлось', 'Попробуйте другое слово: например «вывод», «отзыв», «реклама».')}`;
  } else if (area === 'history') {
    const h = settingsHistory(200);
    body = h.length ? html`<div class="sz-card sz-table ad-t-hist">${h.map((x) => { const r = REGISTRY[x.key] || tzFlag(x.key); return html`<div class="sz-tr"><span>${fmtDT(x.created_at)}</span>${staffChip(x.actor || '')}<span><b>${r?.label || x.key}</b><code class="ad-block">${x.key}</code></span>
      <span class="sz-mono">${x.before} → ${x.after}</span><form method="post" action="${base}/rollback/${x.id}" data-confirm="Вернуть «${r?.label || x.key}» к значению ${x.before}?"><button class="sz-btn sz-btn-ghost" data-tip="Вернуть прежнее значение">Вернуть</button></form></div>`; })}</div>`
      : empty(A.sliders, 'Настройки ещё не меняли', '');
  } else {
    const rows = Object.values(REGISTRY).filter((r) => r.area === area); let lastG = '';
    body = html`${area === 'cabinets' ? html`<p class="sz-muted ad-p">Что видят продавцы и покупатели в своих кабинетах. Выключенный пункт пропадает из меню, а его адрес ведёт на главную кабинета. Меняется сразу.</p>` : ''}
      ${area === 'alerts' ? html`<p class="sz-muted ad-p">Пороги экстренного маячка. Куда приходят сообщения и последние срабатывания — на странице <a href="/admin/load#alerts">«Нагрузка сервера»</a>.</p>` : ''}
      <div class="sz-card ad-sets">${rows.map((r) => { const gh = r.group && r.group !== lastG ? html`<div class="ad-set-g">${r.group}</div>` : ''; lastG = r.group || lastG; return html`${gh}<div class="ad-set"><span class="ad-set-t"><b>${r.label}</b>${r.hint ? html`<small>${r.hint}</small>` : ''}</span>
      <span class="ad-set-b">${r.wired ? html`<span class="ad-badge is-on" data-tip="Уже влияет на сайт">Работает</span>` : html`<span class="ad-badge" data-tip="Значение сохранится, подключим вместе с функцией">Заготовка</span>`}${isChanged(r.key) ? html`<span class="ad-badge is-ch" data-tip="По умолчанию: ${String(r.def)}">изменено</span>` : ''}</span>
      <span class="ad-set-c">${ctl(r.key, r, setting(r.key))}</span></div>`; })}</div>
      ${area === 'maintenance' ? html`<p class="sz-muted ad-p">Когда сайт закрыт, вы как сотрудник всё равно видите сайт и админку.</p>` : ''}
      ${area === 'seller' ? html`<p class="sz-muted ad-p">Комиссия зависит от типа товара и задаётся у категории (раздел <a href="/admin/categories">«Категории»</a>). Реклама настраивается в разделе <a href="/admin/ads">«Реклама»</a>.</p>` : ''}`;
  }
  if (area === 'admin') body = html`<div class="sz-card ad-sets ad-set-cur"><div class="ad-flag-sec"><b>Для вашего экрана</b><small class="sz-muted">Видите только вы, в этом браузере</small></div><div class="ad-set"><span class="ad-set-t"><b>Валюта сумм в админке</b><small>Только для вашего экрана: в чём показывать суммы на всех страницах админки. Внутри системы деньги не пересчитываются. Тот же переключатель есть в шапке каждой страницы с деньгами.</small></span><span class="ad-set-c">${curSwitch(req)}</span></div><div class="ad-set"><span class="ad-set-t"><b>Вид интерфейса</b><small>Только для вашего экрана: ширина меню, списка обращений и правой панели, свёрнутое меню. Кнопка возвращает всё как было по умолчанию. Тему не трогает.</small></span><span class="ad-set-c"><button type="button" class="sz-btn sz-btn-line" data-ui-reset>Вернуть по умолчанию</button></span></div></div>${body}`;
  const nav = [...Object.entries(AREAS), ['tz', 'Все флаги (полный список)'], ['history', 'История изменений']];
  const search = html`<form class="ad-set-search" method="get" action="${base}"><input type="hidden" name="area" value="tz"><label class="sz-search-in">${I.search}<input type="search" name="q" placeholder="Поиск по всем настройкам" aria-label="Поиск по всем настройкам"></label></form>`;
  send(req, res, { title: 'Настройки и флаги', active: 'settings', body: html`
    ${pageHead('Настройки и флаги', html`<a class="sz-btn sz-btn-line" href="${base}/export" data-no-spa download>${A.download} Скачать мои настройки</a><button type="button" class="sz-btn sz-btn-line" data-import="${base}/import">${A.upload} Загрузить из файла</button>`)}
    <div class="ad-set-wrap"><nav class="ad-vtabs">${search}${nav.map(([k, t]) => html`<a href="${base}?area=${k}" class="${area === k ? 'is-on' : ''}">${t}${k === 'tz' ? html`<i>${tzFlags().length}</i>` : AREAS[k] ? html`<i>${Object.values(REGISTRY).filter((r) => r.area === k).length}</i>` : ''}</a>`)}</nav>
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
  let list = db.prepare('SELECT * FROM admin_audit WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC, id DESC LIMIT 5000').all(a, Number.isFinite(b) ? b : 8.64e15);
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
  // Разбор 11.55: палитра свёрнута — видно текущий цвет, остальные по кнопке «Сменить цвет»
  const swatches = (cur) => html`<details class="ad-sw-wrap"><summary><span class="ad-sw-i c-${cur}"><i></i></span><span>${AC.COLORS[cur] || 'Цвет'}</span><small>Сменить цвет</small></summary>
    <div class="ad-sw">${Object.entries(AC.COLORS).map(([k, t]) => html`<label class="ad-sw-i c-${k}" data-tip="${t}"><input type="radio" name="color" value="${k}" ${cur === k ? 'checked' : ''}><i></i></label>`)}</div></details>`;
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
