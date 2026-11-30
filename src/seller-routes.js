// Маршруты кабинета продавца, публичной страницы магазина и раздела «Продавцы» в админке.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { html } from './html.js';
import { layout, authGatePage, messagePage, qtip } from './views.js';
import { categoryTree } from './catalog.js';
import * as auth from './auth.js';
import * as S from './seller.js';
import * as SUP from './seller-support.js';
import { ensureDemoStore } from './seller-demo.js';
import * as V from './seller-views.js';
import * as ADS from './seller-ads.js';
import { limit } from './ratelimit.js';
import { orderNo } from './db.js';
import { adsPage, adminAdsBlock } from './seller-views-ads.js';
import { config } from './config.js';

export const sellerRoutes = express.Router();
const form = express.urlencoded({ extended: false, limit: '64kb' });
const bigForm = express.urlencoded({ extended: false, limit: '2mb' }); // редактор товара: с обложкой и складом
const str = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
const gate = (req, res) => res.status(401).send(String(authGatePage({ user: null, next: req.originalUrl, categories: req.cats })));
const forbidden = (req, res, text) => res.status(403).send(String(messagePage({ user: req.user, categories: req.cats, title: 'Нет доступа', text })));
const notFound = (req, res, text) => res.status(404).send(String(messagePage({ user: req.user, categories: req.cats, title: 'Не найдено', text })));
const wantsJson = (req) => String(req.get('accept') || '').includes('application/json');
const pick = (q, keys) => Object.fromEntries(keys.map((k) => [k, Array.isArray(q[k]) ? q[k].map((x) => str(x, 80)) : str(q[k], 80)]));
const withFlash = (url, key, text) => `${url}${url.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(text)}`;
const back = (req, fallback) => { const r = str(req.get('referer') || '', 500); try { const u = new URL(r); return u.pathname.startsWith('/seller') ? u.pathname + u.search.replace(/[?&](ok|err)=[^&]*/g, '').replace(/^&/, '?') : fallback; } catch { return fallback; } };
const FLASH = {
  saved: 'Изменения сохранены.', modreview: 'Сохранено и отправлено на проверку. После одобрения товар вернётся в продажу.', published: 'Товар опубликован и виден на сайте.', draft: 'Товар перенесён в черновики.', duplicated: 'Товар продублирован в черновики. Склад, статистика и история цен не копируются.',
  status: 'Статус товара изменён.', deleted: 'Товар удалён.', refund: 'Возврат оформлен. Поддержка вернёт деньги покупателю.', delivered: 'Доставка подтверждена. Деньги поступят на баланс через 48 часов.', data: 'Данные заказа сохранены — покупатель видит их на странице заказа.',
  adplan: 'Ставки сохранены. Места определятся в 00:00 МСК.', adtpl: 'Шаблон сохранён.', adtpldel: 'Шаблон удалён.', topup: 'Баланс пополнен.', adset: 'Настройки рекламы сохранены.', adadm: 'Реклама остановлена, деньги вернулись продавцу.',
  ad: 'Реклама оплачена. Товар поднимется наверх категории со следующего дня.', adraise: 'Ставка поднята. Новая ставка действует со следующего дня.', adstop: 'Будущие дни отменены. Деньги вернулись на баланс.',
  reply: 'Ответ на отзыв опубликован.', replyedit: 'Ответ на отзыв изменён.', revdel: 'Отзыв удалён.', tag: 'Тег создан и добавлен покупателю.', accdel: 'Счёт удалён.', payout: 'Заявка на вывод отправлена. Обычно выплачиваем в течение суток.',
};
const flashOf = (req) => (req.query.err ? { ok: false, text: str(req.query.err, 300) } : FLASH[str(req.query.ok, 20)] ? { ok: true, text: FLASH[str(req.query.ok, 20)] } : null);

// ---------- Картинки товаров ----------
sellerRoutes.get('/u/:file', (req, res) => {
  if (!/^[a-f0-9]{24}\.(jpg|png|webp)$/.test(req.params.file)) return res.status(404).end();
  const f = path.join(S.uploadsDir, req.params.file);
  if (!fs.existsSync(f)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=31536000, immutable').sendFile(f);
});

// ---------- «Стать продавцом»: только из своего аккаунта ----------
sellerRoutes.get('/sell', (req, res) => {
  if (req.user?.store) return res.redirect('/seller');
  if (req.user && ensureDemoStore(req.user)) return res.redirect('/seller'); // DEMO: на предпросмотре сразу в кабинет
  res.send(String(V.becomeSellerPage({ user: req.user, categories: req.cats })));
});
sellerRoutes.post('/seller/apply', form, (req, res) => {
  if (!req.user) return gate(req, res);
  const r = S.createStore(req.user.id, req.body);
  S.logAccess(req, r.ok ? 'apply' : 'apply_failed', r.store?.id);
  if (!r.ok) return res.status(400).send(String(V.becomeSellerPage({ user: req.user, categories: req.cats, error: r.error, form: req.body })));
  res.redirect('/seller');
});

// ---------- Публичная страница магазина ----------
sellerRoutes.get('/store/:slug', (req, res) => {
  const store = S.storeBySlug(req.params.slug);
  if (!store) return notFound(req, res, 'Такого магазина нет.');
  res.send(String(V.storePage({ user: req.user, categories: req.cats, store, list: S.storeProductsPublic(store.id) })));
});

// ---------- Кабинет ----------
const seller = express.Router();
sellerRoutes.use('/seller', seller);
seller.use((req, res, next) => {
  if (!req.user) return gate(req, res);
  if (!req.user.store) req.user.store = ensureDemoStore(req.user); // DEMO: база предпросмотра стирается при деплое
  if (!req.user.store) return res.redirect('/sell');
  if (req.user.store.status !== 'active') return forbidden(req, res, 'Магазин заблокирован. Напишите в поддержку.');
  req.store = req.user.store;
  S.logAccess(req, 'enter', req.store.id);
  S.autoComplete();
  next();
});
const base = (req) => ({
  user: req.user, store: req.store,
  counts: (() => { const pr = S.notifyPrefs(req.store); const badges = pr.badges !== 0 && pr.all !== 0; // счётчики в меню можно выключить
    return { toDeliver: badges ? S.newOrders(req.store) : 0, unread: badges ? S.unreadTotal(req.store) : 0, available: S.balance(req.store).available, events: S.unreadEvents(req.store) }; })(),
});
const cats = () => categoryTree();
const send = (res, page) => res.send(String(page));

seller.get(['/', '/dashboard'], (req, res) => {
  const q = pick(req.query, ['period', 'month', 'products']);
  send(res, V.dashboardPage({ ...base(req), d: S.dashboard(req.store, q), q }));
});

// ---------- Товары ----------
const PKEYS = ['tab', 'type', 'q', 'cat', 'pmin', 'pmax', 'stock', 'sv', 'sort', 'dir', 'page', 'size', 'view'];
seller.get('/products', (req, res) => {
  const params = pick(req.query, PKEYS);
  send(res, V.productsPage({ ...base(req), data: S.products(req.store.id, params), params, cats: cats(), flash: flashOf(req) }));
});
seller.get('/products/new', (req, res) => send(res, V.editorPage({ ...base(req), cats: cats(), p: { params: [], i18n: {}, status: 'draft', low_stock_on: 1, low_stock_n: 10 } })));

function afterSave(req, res, r) {
  if (wantsJson(req)) return res.json(r.ok ? { ok: true, id: r.id, status: r.status, savedAt: r.savedAt, url: `/seller/products/${r.id}/edit` } : { ok: false });
  if (!r.ok) return r.error === 403 ? forbidden(req, res, 'Этот товар принадлежит другому магазину.') : notFound(req, res, 'Такого товара нет.');
  const url = `/seller/products/${r.id}/edit`;
  const notes = [];
  if (r.missing.length) notes.push(`Сохранено как черновик. Чтобы опубликовать, заполните: ${r.missing.join(', ')}.`);
  if (r.imageError) notes.push(r.imageError);
  if (notes.length) return res.redirect(withFlash(url, 'err', notes.join(' ')));
  res.redirect(withFlash(url, 'ok', r.review ? 'modreview' : r.published ? 'published' : r.status === 'draft' && req.body.action === 'draft' ? 'draft' : 'saved'));
}
seller.post('/products/new', bigForm, (req, res) => afterSave(req, res, S.saveProduct(req.store, null, req.body, req.user.id)));
seller.get('/products/:id/edit', (req, res) => {
  const r = S.productFor(req.store, req.params.id);
  if (r.error === 404) return notFound(req, res, 'Такого товара нет.');
  if (r.error === 403) return forbidden(req, res, 'Этот товар принадлежит другому магазину.');
  send(res, V.editorPage({ ...base(req), cats: cats(), p: r.product, flash: flashOf(req) }));
});
seller.post('/products/:id/edit', bigForm, (req, res) => afterSave(req, res, S.saveProduct(req.store, req.params.id, req.body, req.user.id)));
seller.post('/products/:id/action', form, (req, res) => {
  const action = str(req.body.action, 20);
  const r = S.productAction(req.store, req.params.id, action, req.user.id);
  const to = back(req, '/seller/products');
  if (r.result === 'error') return res.redirect(withFlash(to, 'err', `Не получилось: ${r.reason}.`));
  if (r.result === 'skip') return res.redirect(withFlash(to, 'err', `«${r.title}»: ${r.reason}.`));
  if (action === 'duplicate') return res.redirect(withFlash(`/seller/products/${r.id}/edit`, 'ok', 'duplicated'));
  if (action === 'delete') return res.redirect(withFlash(to.includes('/edit') ? '/seller/products' : to, 'ok', 'deleted'));
  res.redirect(withFlash(to, 'ok', 'status'));
});
seller.post('/products/bulk', form, (req, res) => res.json(S.bulk(req.store, req.body.ids, str(req.body.action, 20), req.user.id)));
seller.post('/products/:id/stock/:sid/delete', (req, res) => res.json(S.removeStock(req.store, req.params.id, req.params.sid)));
seller.post('/products/:id/stock/clear', (req, res) => res.json(S.clearStock(req.store, req.params.id)));
seller.get('/products/:id/stock.txt', (req, res) => {
  const t = S.stockExport(req.store, req.params.id);
  if (t === null) return res.status(404).end();
  res.set('Content-Disposition', 'attachment; filename="stock.txt"').type('text/plain; charset=utf-8').send(t);
});

// ---------- Заказы ----------
const OKEYS = ['period', 'from', 'to', 'product', 'status', 'review', 'type', 'unread', 'q', 'buyer', 'sort', 'dir', 'page', 'size', 'view'];
seller.get('/orders', (req, res) => {
  S.markOrdersSeen(req.store);
  const params = pick(req.query, OKEYS);
  const view = params.view ? S.orderFor(req.store, params.view).order || null : null;
  send(res, V.ordersPage({ ...base(req), data: S.orders(req.store, params), params, productList: S.productOptions(req.store.id), view }));
});
seller.get('/orders/:id', (req, res) => res.redirect(`/seller/chats/${encodeURIComponent(req.params.id)}`));
const orderAct = (fn, ok) => (req, res) => {
  const r = fn(req);
  if (r.error === 404) return notFound(req, res, 'Такого заказа нет.');
  if (r.error === 403) return forbidden(req, res, 'Этот заказ из другого магазина.');
  const to = `/seller/chats/${encodeURIComponent(req.params.id)}`;
  res.redirect(r.ok ? withFlash(to, 'ok', ok) : withFlash(to, 'err', r.error || 'Не получилось.'));
};
seller.post('/orders/:id/delivered', form, orderAct((req) => S.confirmDelivered(req.store, req.params.id), 'delivered'));
seller.post('/orders/:id/data', form, orderAct((req) => S.setDeliveryData(req.store, req.params.id, req.body.value), 'data'));
seller.post('/orders/:id/reply', form, (req, res) => { const r = S.replyReview(req.store, req.params.id, req.body.text); return orderAct(() => r, r.edited ? 'replyedit' : 'reply')(req, res); });
seller.post('/orders/:id/review/delete', form, orderAct((req) => S.deleteReview(req.store, req.params.id), 'revdel'));
const REFUND_WHY = { mistake: 'Ошибка в товаре или описании', out: 'Не могу выполнить заказ', buyer: 'По просьбе покупателя', other: '' };
seller.post('/orders/:id/refund', form, orderAct((req) => S.sellerRefund(req.store, req.params.id, [REFUND_WHY[req.body.why] || '', String(req.body.reason || '').trim()].filter(Boolean).join('. '), String(req.body.amount ?? '').trim()), 'refund'));

// ---------- Чаты ----------
const CKEYS = ['unread', 'status', 'tag', 'tagged', 'period', 'sort'];
const chatBase = (req) => {
  const params = pick(req.query, CKEYS);
  return { ...base(req), params, dialogs: S.dialogs(req.store, params), tags: S.tags(req.store), scripts: S.scripts(req.store), eventsUnread: S.unreadEvents(req.store), supportInfo: { unread: SUP.supportUnread(req.store), last: SUP.supportLast(req.store) } };
};
seller.get('/chats', (req, res) => send(res, V.chatsPage(chatBase(req))));
seller.get('/chats/notifications', (req, res) => {
  const b = chatBase(req);
  const kind = ['order', 'dispute', 'refund', 'review', 'stock', 'finance', 'support'].includes(req.query.kind) ? req.query.kind : '';
  const events = S.events(req.store, 100, kind);
  S.readAllEvents(req.store);
  send(res, V.chatsPage({ ...b, events, eventsKind: kind, eventsUnread: 0, counts: { ...b.counts, events: 0 } }));
});
seller.get('/chats/support', (req, res) => {
  const support = SUP.supportThread(req.store);
  const b = chatBase(req);
  send(res, V.chatsPage({ ...b, support, supportInfo: { ...b.supportInfo, unread: 0 } }));
});
seller.get('/api/support', (req, res) => {
  const t = SUP.supportThread(req.store, req.query.after);
  res.json({ ok: true, html: String(html`${V.bubbles(t.messages, t.readUpTo, str(req.query.day, 40))}`), last: t.messages.at(-1)?.id || 0, readUpTo: t.readUpTo });
});
seller.post('/api/support', limit('ssup', 60_000, 20, 'user'), express.json({ limit: '8mb' }), (req, res) => res.json(SUP.supportSend(req.store, req.body?.body, req.body?.images)));
seller.get('/chats/:id', (req, res) => {
  const t = S.thread(req.store, req.params.id);
  if (t.error === 404) return notFound(req, res, 'Такого чата нет.');
  if (t.error === 403) return forbidden(req, res, 'Этот заказ из другого магазина.');
  S.markOrdersSeen(req.store, req.params.id);
  const b = chatBase(req);
  const f = flashOf(req);
  send(res, V.chatsPage({ ...b, active: t, buyerTags: S.buyerTagIds(req.store, t.order.buyerId), history: S.buyerOrders(req.store, t.order.buyerId, 6), flash: f }));
});
seller.post('/chats/:id/tags', form, (req, res) => {
  const r = S.orderFor(req.store, req.params.id);
  if (r.error) return notFound(req, res, 'Такого чата нет.');
  const t = S.createTag(req.store, req.body.name, str(req.body.color, 12));
  if (t.ok) S.toggleTag(req.store, r.order.buyerId, t.id);
  res.redirect(`/seller/chats/${encodeURIComponent(req.params.id)}`);
});
seller.post('/chats/:id/tags/:tid', (req, res) => {
  const r = S.orderFor(req.store, req.params.id);
  if (r.error) return res.status(404).json({ ok: false });
  res.json(S.toggleTag(req.store, r.order.buyerId, req.params.tid));
});
seller.get('/api/live', (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ ok: true, ...S.live(req.store, req.query.ev, req.query.msg) }); });
seller.get('/api/events', (req, res) => {
  const list = S.events(req.store, 12);
  S.readAllEvents(req.store);
  res.json({ ok: true, html: String(html`${V.eventItems(list)}`) });
});
seller.get('/api/messages/:id', (req, res) => {
  const t = S.thread(req.store, req.params.id, req.query.after);
  if (t.error) return res.status(t.error).json({ ok: false });
  const prevDay = str(req.query.day, 40);
  res.json({ ok: true, html: String(html`${V.bubbles(t.messages, t.readUpTo, prevDay)}`), last: t.messages.at(-1)?.id || 0, readUpTo: t.readUpTo, unread: S.unreadTotal(req.store) });
});
seller.post('/api/messages/:id/edit', express.json({ limit: '16kb' }), (req, res) => res.json(S.editMessage(req.store, req.params.id, req.body?.mid, req.body?.body)));
seller.post('/api/messages/:id/delete', express.json({ limit: '2kb' }), (req, res) => res.json(S.deleteMessage(req.store, req.params.id, req.body?.mid)));
seller.post('/api/messages/:id', limit('smsg', 60_000, 40, 'user'), express.json({ limit: '8mb' }), (req, res) => {
  const r = S.reply(req.store, req.params.id, req.body?.body, req.body?.images, { replyTo: req.body?.replyTo, quote: req.body?.quote });
  if (!r.ok) return res.json(r);
  res.json({ ok: true, id: r.message.id });
});

// ---------- Финансы ----------
// ---------- Реклама (блок 9): закрытый аукцион, каскад, таблица ставок, шаблоны ----------
const ADS_TABS = ['plan', 'list', 'market', 'templates'];
seller.get('/ads', (req, res) => {
  const tab = ADS_TABS.includes(req.query.tab) ? req.query.tab : 'plan';
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? String(req.query.from) : null;
  const tree = categoryTree();
  const mcat = tree.find((c) => c.id === req.query.cat) || tree[0] || null;
  send(res, adsPage({ ...base(req), tab, plan: ADS.plan(req.store, 14, from), list: ADS.list(req.store), summary: ADS.summary(req.store), daily: ADS.daily(req.store),
    templates: ADS.templates(req.store), tree, mcat, market: tab === 'market' && mcat ? ADS.market(mcat.id, req.store.id) : [], balance: S.balance(req.store).available,
    canTopup: config.demo || config.isPreview, flash: flashOf(req) }));
});
seller.post('/ads/plan', express.json({ limit: '512kb' }), (req, res) => {
  res.json(ADS.savePlan(req.store, req.body?.changes, S.balance(req.store).available));
});
seller.post('/ads/cancel', form, (req, res) => {
  const r = ADS.cancelFuture(req.store, req.body.product, req.body.ctx);
  res.redirect(r.ok ? '/seller/ads?tab=list&ok=adstop' : withFlash('/seller/ads?tab=list', 'err', r.error));
});
seller.post('/ads/templates', form, (req, res) => {
  const r = ADS.saveTemplate(req.store, req.body, req.body.id || null);
  res.redirect(r.ok ? '/seller/ads?tab=templates&ok=adtpl' : withFlash('/seller/ads?tab=templates', 'err', r.error));
});
seller.post('/ads/templates/:id/delete', (req, res) => { ADS.deleteTemplate(req.store, req.params.id); res.redirect('/seller/ads?tab=templates&ok=adtpldel'); });
seller.post('/ads/templates/:id/duplicate', (req, res) => {
  const r = ADS.duplicateTemplate(req.store, req.params.id);
  res.redirect(r.ok ? '/seller/ads?tab=templates&ok=adtpl' : withFlash('/seller/ads?tab=templates', 'err', r.error));
});
// Пополнение баланса (8.12): на предпросмотре зачисляется сразу, в бою — после подключения оплаты
seller.post('/finance/topup', form, (req, res) => {
  const back = ['/seller/ads', '/seller/finance'].includes(String(req.body.back || '').split('?')[0]) ? String(req.body.back) : '/seller/finance';
  const r = ADS.topup(req.store, req.body.amount, config.demo || config.isPreview);
  const sep = back.includes('?') ? '&' : '?';
  res.redirect(r.ok ? `${back}${sep}ok=topup` : withFlash(back, 'err', r.error));
});
seller.get('/finance', (req, res) => {
  const params = pick(req.query, ['mode', 'period', 'type', 'pstatus']);
  send(res, V.financePage({ ...base(req), b: S.balance(req.store), ledger: S.ledger(req.store, params), payouts: S.payouts(req.store, params), accounts: S.payoutAccounts(req.store), canTopup: config.demo || config.isPreview, params, flash: flashOf(req) }));
});
seller.get('/finance/export.csv', (req, res) => {
  const params = pick(req.query, ['period', 'type']);
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const d = (t) => new Date(t + 3 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
  const rows = S.ledger(req.store, params).map((e) => [d(e.created_at), S.LEDGER_KIND[e.type] || e.type, e.order_id || '', String(e.amount).replace('.', ','), e.note || ''].map(q).join(';'));
  res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="reset-operations.csv"');
  res.send('\ufeff' + ['Дата (МСК)', 'Операция', 'Заказ', 'Сумма, ₽', 'Комментарий'].map(q).join(';') + '\n' + rows.join('\n'));
});
seller.post('/finance/accounts/:id/delete', form, (req, res) => {
  S.deletePayoutAccount(req.store, req.params.id);
  res.redirect('/seller/finance?ok=accdel&open=payout');
});
seller.post('/finance/payout', form, (req, res) => {
  const r = S.requestPayout(req.store, req.body);
  res.redirect(r.ok ? '/seller/finance?mode=payouts&ok=payout' : withFlash('/seller/finance', 'err', r.error));
});

// ---------- Настройки ----------
seller.post('/settings/sessions/revoke', form, (req, res) => { auth.revokeSessionById(req.user.id, str(req.body.sid, 100)); res.redirect('/seller/settings?ok=saved'); });
seller.post('/settings/notify', form, (req, res) => { S.setNotify(req.store, req.body); res.redirect('/seller/settings?ok=saved'); });
seller.post('/settings/sessions/all', form, (req, res) => { auth.revokeAllSessions(req.user.id); res.clearCookie(auth.SESSION_COOKIE, { path: '/' }); res.clearCookie(auth.REMEMBER_COOKIE, { path: '/' }); res.redirect('/'); });
seller.post('/settings/sessions/others', form, (req, res) => { auth.revokeAllSessions(req.user.id, req.user.sid); res.redirect('/seller/settings?ok=saved'); });
seller.get('/settings', (req, res) => {
  const tab = str(req.query.tab, 20) || 'cabinet';
  const id = Number(req.query.edit) || 0;
  const automsgs = S.automsgs(req.store); const scripts = S.scripts(req.store);
  const edit = id ? (tab === 'automsgs' ? automsgs : tab === 'scripts' ? scripts : []).find((x) => x.id === id) || null : null;
  send(res, V.settingsPage({ ...base(req), tab, automsgs, scripts, productList: S.productOptions(req.store.id), edit, flash: flashOf(req), notify: S.notifyPrefs(req.store), sessions: auth.listSessions(req.user.id), sid: req.user.sid }));
});
// После сохранения автосообщения форма остаётся на нём же (раньше открывалась пустая — казалось, что выбор сбросился)
const saved = (res, tab, r) => res.redirect(r.ok === false ? withFlash(`/seller/settings?tab=${tab}`, 'err', r.error || 'Не получилось.') : `/seller/settings?tab=${tab}${r.id ? `&edit=${r.id}` : ''}&ok=saved`);
seller.post('/settings/profile', form, (req, res) => saved(res, 'cabinet', S.updateSellerProfile(req.user.id, req.body)));
seller.post('/settings/store', form, (req, res) => saved(res, 'store', S.updateStore(req.store, req.body)));
seller.post('/settings/automsgs', form, (req, res) => saved(res, 'automsgs', S.saveAutomsg(req.store, null, req.body)));
seller.post('/settings/automsgs/:id', form, (req, res) => saved(res, 'automsgs', S.saveAutomsg(req.store, req.params.id, req.body)));
seller.post('/settings/automsgs/:id/:act', form, (req, res) => saved(res, 'automsgs', S.automsgAction(req.store, req.params.id, req.params.act)));
seller.post('/settings/scripts', form, (req, res) => saved(res, 'scripts', S.saveScript(req.store, null, req.body)));
seller.post('/settings/scripts/:id', form, (req, res) => saved(res, 'scripts', S.saveScript(req.store, req.params.id, req.body)));
seller.post('/settings/scripts/:id/delete', form, (req, res) => { S.deleteScript(req.store, req.params.id); saved(res, 'scripts', {}); });

// ---------- Админка: продавцы, выводы, журнал входов ----------
const rub = (n) => `${new Intl.NumberFormat('ru-RU').format(n)} ₽`;
const dt = (t) => new Date(t).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
sellerRoutes.use('/admin/sellers', (req, res, next) => {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (!req.user.isAdmin) return res.status(403).send('Нет доступа');
  next();
});
sellerRoutes.get('/admin/sellers', (req, res) => {
  const pays = S.allPayouts(); const stores = S.allStores(); const mod = S.moderationQueue(); const rq = S.refundQueue(); const rf = String(req.query.rf || '').slice(0, 120); const log = S.accessLog(100); const sup = SUP.supportThreads();
  res.send(String(layout({ title: 'Админка: продавцы', user: req.user, categories: req.cats, noindex: true, styles: ['/static/seller.css'],
    body: html`<div class="wrap page admin sl-admin">
      <nav class="toolbar"><a class="tool" href="/admin">Обзор</a><a class="tool" href="/admin/sellers">Продавцы</a><a class="tool" href="#ads">Реклама</a></nav>
      <h1>Заявки на вывод${qtip('Продавцы просят вывести доступный баланс. Переведите деньги на указанные реквизиты и нажмите «Выплачено». «Отклонить» вернёт сумму на баланс продавца.')}</h1>
      ${pays.length ? html`<table class="sl-atable"><tr><th>Дата</th><th>Магазин</th><th>Сумма</th><th>Куда</th><th>Статус</th><th></th></tr>
        ${pays.map((p) => html`<tr><td>${dt(p.created_at)}</td><td>${p.store_name}<br><small>${p.email}</small></td><td><b>${rub(p.amount)}</b></td>
          <td>${S.PAYOUT_METHODS[p.method]}<br><code>${p.details}</code></td><td>${S.PAYOUT_STATUS[p.status].label}${p.admin_note ? html`<br><small>${p.admin_note}</small>` : ''}</td>
          <td>${p.status === 'pending' ? html`<form method="post" action="/admin/sellers/payouts/${p.id}" class="sl-aform">
            <input name="note" placeholder="Комментарий" maxlength="200"><button name="action" value="paid">Выплачено</button><button name="action" value="reject">Отклонить</button></form>` : ''}</td></tr>`)}
      </table>` : html`<p class="muted">Заявок нет.</p>`}
      <h1 id="refunds">Возвраты покупателям${qtip('Заказы, по которым продавец или поддержка оформили возврат. Отправьте деньги покупателю через платёжную систему и отметьте «Отправлено».')}</h1>
      ${rf ? html`<p><b>${rf}</b></p>` : ''}
      ${rq.length ? html`<table class="sl-atable"><tr><th>Заказ</th><th>Магазин</th><th>Отправить покупателю</th><th></th></tr>
        ${rq.map((o) => html`<tr><td>№ ${orderNo(o.id)}<br><small>${dt(o.created_at)}</small></td><td>${o.store_name}</td><td><b>${rub(o.refund_amount ?? o.amount)}</b>${o.refund_amount != null && o.refund_amount < o.amount ? html`<br><small>из ${rub(o.amount)}</small>` : ''}</td>
          <td><form method="post" action="/admin/sellers/refund/${o.id}/done" class="sl-aform"><button>Отправлено покупателю</button></form></td></tr>`)}
      </table>` : html`<p class="muted">Все возвраты отправлены покупателям.</p>`}
      <form method="post" action="/admin/sellers/refund" class="sl-aform"><input name="order" placeholder="Номер заказа" required maxlength="40"><input name="note" placeholder="Причина (видят продавец и покупатель)" maxlength="200"><button>Полный возврат</button></form>
      <h1 id="moderation">Модерация товаров${qtip('Товары продавцов. Жалобы и подозрительные товары можно снять с продажи с причиной — продавец увидит её в кабинете.')}</h1>
      ${mod.length ? html`<table class="sl-atable"><tr><th>Товар</th><th>Магазин</th><th>Статус</th><th></th></tr>
        ${mod.map((p) => html`<tr><td><a href="/p/${p.slug}" target="_blank" rel="noopener">${p.title}</a></td><td>${p.store_name}</td>
          <td>${p.mod_status ? S.MOD_STATUS[p.mod_status].label : (S.PSTATUS[p.status] || p.status)}${p.mod_reason ? html`<br><small>${S.MOD_REASONS[p.mod_reason]}${p.mod_note ? `: ${p.mod_note}` : ''}</small>` : ''}</td>
          <td><form method="post" action="/admin/sellers/moderate/${p.id}" class="sl-aform">${p.mod_status ? html`<button name="action" value="approve">Одобрить</button>` : ''}
            <select name="reason">${Object.entries(S.MOD_REASONS).map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select><input name="note" placeholder="Комментарий продавцу" maxlength="300"><button name="action" value="block">Снять с продажи</button></form></td></tr>`)}
      </table>` : html`<p class="muted">Товаров продавцов пока нет.</p>`}
      ${adminAdsBlock({ settings: ADS.AD, list: ADS.adminList(), msg: req.query.ok ? 'Сохранено.' : req.query.err ? String(req.query.err).slice(0, 200) : '' })}
      <h1 id="chatset">Чаты${qtip('Общие правила чатов с покупателями для всех магазинов.')}</h1>
      <form method="post" action="/admin/sellers/chat/settings" class="sl-aform"><label><input type="checkbox" name="edit" value="1" ${S.CHAT.edit ? 'checked' : ''}> Продавцы могут изменять и удалять свои сообщения</label><button>Сохранить</button></form>
      <h1>Чаты продавцов с поддержкой${qtip('Вопросы продавцов в поддержку. Сверху — те, кто ждёт ответа.')}</h1>
      ${sup.length ? sup.map((t) => html`<div class="sl-asup ${t.waiting ? 'is-wait' : ''}"><b>${t.name}</b>${t.waiting ? html` <small>ждёт ответа: ${t.waiting}</small>` : ''}
        ${t.messages.map((m) => html`<p class="${m.sender}"><small>${dt(m.created_at)} · ${m.sender === 'support' ? 'Поддержка' : 'Продавец'}</small>${m.body}${m.images.length ? ` [фото: ${m.images.length}]` : ''}</p>`)}
        <form method="post" action="/admin/sellers/support/${t.store_id}" class="sl-aform"><input name="body" placeholder="Ответ от поддержки" maxlength="2000" required><button>Ответить</button></form></div>`) : html`<p class="muted">Переписок нет.</p>`}
      <h1>Магазины</h1>
      ${stores.length ? html`<table class="sl-atable"><tr><th>Магазин</th><th>Владелец</th><th>Товаров в продаже</th><th>Заказов</th><th>Открыт</th></tr>
        ${stores.map((s) => html`<tr><td><a href="/store/${s.slug}">${s.name}</a></td><td>${s.email}</td><td>${s.active_products}</td><td>${s.orders_count}</td><td>${dt(s.created_at)}</td></tr>`)}</table>` : html`<p class="muted">Магазинов пока нет.</p>`}
      <h1>Журнал: заявки и входы продавцов${qtip('Кто и с какого IP и устройства открывал магазин и входил в кабинет. Помогает при спорах и взломах.')}</h1>
      ${log.length ? html`<table class="sl-atable"><tr><th>Время</th><th>Аккаунт</th><th>Событие</th><th>IP</th><th>Устройство</th></tr>
        ${log.map((l) => html`<tr><td>${dt(l.created_at)}</td><td>${l.email}${l.store_name ? html`<br><small>${l.store_name}</small>` : ''}</td>
          <td>${{ apply: 'Открыл магазин', apply_failed: 'Заявка с ошибкой', enter: 'Вход в кабинет' }[l.event] || l.event}</td><td><code>${l.ip}</code></td><td><small>${l.user_agent}</small></td></tr>`)}</table>` : html`<p class="muted">Записей нет.</p>`}
    </div>` })));
});
sellerRoutes.post('/admin/sellers/support/:id', form, (req, res) => { if (SUP.supportReply(req.params.id, req.body.body).ok) S.event(req.params.id, 'support', 'Ответ поддержки', String(req.body.body || '').slice(0, 140), null); res.redirect('/admin/sellers'); });
sellerRoutes.post('/admin/sellers/refund/:id/done', form, (req, res) => { S.completeRefund(req.params.id); res.redirect('/admin/sellers#refunds'); });
sellerRoutes.post('/admin/sellers/refund', form, (req, res) => { const r = S.adminRefund(req.body.order, req.body.note); res.redirect(`/admin/sellers?rf=${encodeURIComponent(r.ok ? 'Возврат выполнен.' : r.error)}#refunds`); });
sellerRoutes.post('/admin/sellers/moderate/:id', form, (req, res) => { S.moderate(req.params.id, req.body.action, req.body.reason, req.body.note); res.redirect('/admin/sellers#moderation'); });
sellerRoutes.post('/admin/sellers/chat/settings', form, (req, res) => { S.saveChatSettings(req.body); res.redirect('/admin/sellers#chatset'); });
sellerRoutes.post('/admin/sellers/ads/settings', form, (req, res) => { const r = ADS.saveSettings(req.body); res.redirect(r.ok ? '/admin/sellers?ok=adset#ads' : `/admin/sellers?err=${encodeURIComponent(r.error)}#ads`); });
sellerRoutes.post('/admin/sellers/ads/stop', form, (req, res) => { const r = ADS.adminStop(req.body.product, req.body.ctx, req.body.reason); res.redirect(r.ok ? '/admin/sellers?ok=adadm#ads' : `/admin/sellers?err=${encodeURIComponent(r.error)}#ads`); });
sellerRoutes.post('/admin/sellers/payouts/:id', form, (req, res) => {
  S.processPayout(req.params.id, req.body.action === 'paid' ? 'paid' : 'reject', req.body.note);
  res.redirect('/admin/sellers');
});
