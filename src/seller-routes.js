// Маршруты кабинета продавца, публичной страницы магазина и раздела «Продавцы» в админке.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { html } from './html.js';
import { layout, authGatePage, messagePage } from './views.js';
import { listCategories } from './catalog.js';
import * as S from './seller.js';
import * as V from './seller-views.js';
import { isFavStore } from './buyer.js';

export const sellerRoutes = express.Router();
const form = express.urlencoded({ extended: false, limit: '20kb' });
const bigForm = express.urlencoded({ extended: false, limit: '2mb' }); // редактор товара: с обложкой
const str = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
const gate = (req, res) => res.status(401).send(String(authGatePage({ user: null, next: req.originalUrl, categories: req.cats })));
const forbidden = (req, res, text) => res.status(403).send(String(messagePage({ user: req.user, categories: req.cats, title: 'Нет доступа', text })));
const notFound = (req, res, text) => res.status(404).send(String(messagePage({ user: req.user, categories: req.cats, title: 'Не найдено', text })));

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
  res.send(String(V.storePage({ user: req.user, categories: req.cats, store, list: S.storeProductsPublic(store.id), faved: req.user ? isFavStore(req.user.id, store.id) : false })));
});

// ---------- Кабинет ----------
const seller = express.Router();
sellerRoutes.use('/seller', seller);
seller.use((req, res, next) => {
  if (!req.user) return gate(req, res);
  if (!req.user.store) return res.redirect('/sell');
  if (req.user.store.status !== 'active') return forbidden(req, res, 'Магазин заблокирован. Напишите в поддержку.');
  req.store = req.user.store;
  S.logAccess(req, 'enter', req.store.id);
  S.autoComplete();
  req.counts = { toDeliver: S.orders(req.store).counts.paid, unread: S.unreadTotal(req.store) };
  next();
});
const base = (req) => ({ user: req.user, categories: req.cats, store: req.store, counts: req.counts });

seller.get(['/', '/dashboard'], (req, res) => res.send(String(V.dashboardPage({ ...base(req), d: S.dashboard(req.store) }))));

// Товары
const FLASH = {
  saved: { ok: true, text: 'Сохранено.' },
  published: { ok: true, text: 'Товар опубликован и виден на сайте.' },
  status: { ok: true, text: 'Статус товара изменён.' },
};
seller.get('/products', (req, res) => {
  const filters = { status: str(req.query.status, 20), q: str(req.query.q) };
  const err = str(req.query.error, 300);
  res.send(String(V.productsPage({ ...base(req), data: S.products(req.store.id, filters), filters,
    flash: err ? { ok: false, text: err } : FLASH[str(req.query.ok, 20)] || null })));
});
const cats = () => listCategories();
seller.get('/products/new', (req, res) => res.send(String(V.editorPage({ ...base(req), cats: cats(), p: { variants: [], fields: [], status: 'draft' } }))));

function afterSave(res, r) {
  const q = new URLSearchParams();
  if (r.published) q.set('ok', 'published'); else if (r.missing.length) q.set('need', r.missing.join(', ')); else q.set('ok', 'saved');
  if (r.imageError) q.set('img', '0');
  res.redirect(`/seller/products/${r.id}/edit?${q}`);
}
seller.post('/products/new', bigForm, (req, res) => afterSave(res, S.saveProduct(req.store, null, req.body)));

seller.get('/products/:id/edit', (req, res) => {
  const r = S.productFor(req.store, req.params.id);
  if (r.error === 404) return notFound(req, res, 'Такого товара нет.');
  if (r.error === 403) return forbidden(req, res, 'Этот товар принадлежит другому магазину.');
  const need = str(req.query.need, 300);
  const msgs = [];
  if (need) msgs.push(`Сохранено как черновик. Чтобы опубликовать, заполните: ${need}.`);
  if (req.query.img === '0') msgs.push('Картинка не подошла: нужен JPG, PNG или WebP.');
  const f = msgs.length ? { ok: false, text: msgs.join(' ') } : FLASH[str(req.query.ok, 20)] || null;
  res.send(String(V.editorPage({ ...base(req), cats: cats(), p: r.product, flash: f })));
});
seller.post('/products/:id/edit', bigForm, (req, res) => {
  const r = S.saveProduct(req.store, req.params.id, req.body);
  if (r.error === 404) return notFound(req, res, 'Такого товара нет.');
  if (r.error === 403) return forbidden(req, res, 'Этот товар принадлежит другому магазину.');
  afterSave(res, r);
});
seller.post('/products/:id/status', form, (req, res) => {
  const r = S.setProductStatus(req.store, req.params.id, str(req.body.status, 20));
  if (r.error === 404) return notFound(req, res, 'Такого товара нет.');
  if (r.error === 403) return forbidden(req, res, 'Этот товар принадлежит другому магазину.');
  const back = r.ok ? '/seller/products?ok=status' : `/seller/products?error=${encodeURIComponent(r.error)}`;
  res.redirect(back);
});
seller.post('/products/:id/stock/:sid/delete', (req, res) => res.json(S.removeStock(req.store, req.params.id, req.params.sid)));

// Заказы
seller.get('/orders', (req, res) => {
  const filters = { status: str(req.query.status, 20), q: str(req.query.q) };
  res.send(String(V.ordersPage({ ...base(req), data: S.orders(req.store, filters), filters })));
});
seller.get('/orders/:id', (req, res) => {
  const r = S.orderFor(req.store, req.params.id);
  if (r.error === 404) return notFound(req, res, 'Такого заказа нет.');
  if (r.error === 403) return forbidden(req, res, 'Этот заказ из другого магазина.');
  const err = str(req.query.error, 300);
  res.send(String(V.orderPage({ ...base(req), o: r.order, flash: err ? { ok: false, text: err } : req.query.ok ? { ok: true, text: 'Товар выдан покупателю.' } : null })));
});
seller.post('/orders/:id/deliver', form, (req, res) => {
  const r = S.deliver(req.store, req.params.id, req.body.value);
  if (r.error === 404) return notFound(req, res, 'Такого заказа нет.');
  if (r.error === 403) return forbidden(req, res, 'Этот заказ из другого магазина.');
  const back = str(req.get('referer') || '', 300).includes('/seller/chats/') ? `/seller/chats/${req.params.id}` : `/seller/orders/${req.params.id}`;
  res.redirect(r.ok ? `${back}?ok=1` : `${back}?error=${encodeURIComponent(r.error)}`);
});

// Чаты
seller.get('/chats', (req, res) => res.send(String(V.chatsPage({ ...base(req), dialogs: S.dialogs(req.store) }))));
seller.get('/chats/:id', (req, res) => {
  const t = S.thread(req.store, req.params.id);
  if (t.error === 404) return notFound(req, res, 'Такого чата нет.');
  if (t.error === 403) return forbidden(req, res, 'Этот заказ из другого магазина.');
  req.counts.unread = S.unreadTotal(req.store);
  res.send(String(V.chatsPage({ ...base(req), dialogs: S.dialogs(req.store), active: t })));
});
sellerRoutes.get('/api/seller/messages/:id', (req, res) => {
  if (!req.user?.store) return res.status(401).json({ ok: false });
  const t = S.thread(req.user.store, req.params.id, req.query.after);
  if (t.error) return res.status(t.error).json({ ok: false });
  res.json({ ok: true, messages: t.messages, readUpTo: t.readUpTo, unread: S.unreadTotal(req.user.store) });
});
sellerRoutes.post('/api/seller/messages/:id', express.json({ limit: '16kb' }), (req, res) => {
  if (!req.user?.store) return res.status(401).json({ ok: false, error: 'auth' });
  res.json(S.reply(req.user.store, req.params.id, req.body?.body));
});

// Финансы
seller.get('/finance', (req, res) => {
  const err = str(req.query.error, 300);
  res.send(String(V.financePage({ ...base(req), b: S.balance(req.store), ledger: S.ledger(req.store), payouts: S.payouts(req.store),
    flash: err ? { ok: false, text: err } : req.query.ok ? { ok: true, text: 'Заявка на вывод отправлена. Обычно выплачиваем в течение суток.' } : null })));
});
seller.post('/finance/payout', form, (req, res) => {
  const r = S.requestPayout(req.store, req.body);
  res.redirect(r.ok ? '/seller/finance?ok=1' : `/seller/finance?error=${encodeURIComponent(r.error)}`);
});

// Магазин
seller.get('/settings', (req, res) => {
  const err = str(req.query.error, 300);
  res.send(String(V.settingsPage({ ...base(req), flash: err ? { ok: false, text: err } : req.query.ok ? { ok: true, text: 'Сохранено.' } : null })));
});
seller.post('/settings', form, (req, res) => {
  const r = S.updateStore(req.store, req.body);
  res.redirect(r.ok ? '/seller/settings?ok=1' : `/seller/settings?error=${encodeURIComponent(r.error)}`);
});

// ---------- Админка: продавцы, выводы, журнал входов ----------
const rub = (n) => `${new Intl.NumberFormat('ru-RU').format(n)} ₽`;
const dt = (t) => new Date(t).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
sellerRoutes.use('/admin/sellers', (req, res, next) => {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (!req.user.isAdmin) return res.status(403).send('Нет доступа');
  next();
});
sellerRoutes.get('/admin/sellers', (req, res) => {
  const pays = S.allPayouts(); const stores = S.allStores(); const log = S.accessLog(100);
  res.send(String(layout({ title: 'Админка: продавцы', user: req.user, categories: req.cats, noindex: true, styles: ['/static/seller.css'],
    body: html`<div class="wrap page admin sl-admin">
      <nav class="toolbar"><a class="tool" href="/admin">Обзор</a><a class="tool" href="/admin/sellers">Продавцы</a></nav>
      <h1>Заявки на вывод</h1>
      ${pays.length ? html`<table class="sl-atable"><tr><th>Дата</th><th>Магазин</th><th>Сумма</th><th>Куда</th><th>Статус</th><th></th></tr>
        ${pays.map((p) => html`<tr><td>${dt(p.created_at)}</td><td>${p.store_name}<br><small>${p.email}</small></td><td><b>${rub(p.amount)}</b></td>
          <td>${S.PAYOUT_METHODS[p.method]}<br><code>${p.details}</code></td><td>${S.PAYOUT_STATUS[p.status].label}${p.admin_note ? html`<br><small>${p.admin_note}</small>` : ''}</td>
          <td>${p.status === 'pending' ? html`<form method="post" action="/admin/sellers/payouts/${p.id}" class="sl-aform">
            <input name="note" placeholder="Комментарий" maxlength="200"><button name="action" value="paid">Выплачено</button><button name="action" value="reject">Отклонить</button></form>` : ''}</td></tr>`)}
      </table>` : html`<p class="muted">Заявок нет.</p>`}
      <h1>Магазины</h1>
      ${stores.length ? html`<table class="sl-atable"><tr><th>Магазин</th><th>Владелец</th><th>Товаров в продаже</th><th>Заказов</th><th>Открыт</th></tr>
        ${stores.map((s) => html`<tr><td><a href="/store/${s.slug}">${s.name}</a></td><td>${s.email}</td><td>${s.active_products}</td><td>${s.orders_count}</td><td>${dt(s.created_at)}</td></tr>`)}</table>` : html`<p class="muted">Магазинов пока нет.</p>`}
      <h1>Журнал: заявки и входы продавцов</h1>
      ${log.length ? html`<table class="sl-atable"><tr><th>Время</th><th>Аккаунт</th><th>Событие</th><th>IP</th><th>Устройство</th></tr>
        ${log.map((l) => html`<tr><td>${dt(l.created_at)}</td><td>${l.email}${l.store_name ? html`<br><small>${l.store_name}</small>` : ''}</td>
          <td>${{ apply: 'Открыл магазин', apply_failed: 'Заявка с ошибкой', enter: 'Вход в кабинет' }[l.event] || l.event}</td><td><code>${l.ip}</code></td><td><small>${l.user_agent}</small></td></tr>`)}</table>` : html`<p class="muted">Записей нет.</p>`}
    </div>` })));
});
sellerRoutes.post('/admin/sellers/payouts/:id', form, (req, res) => {
  S.processPayout(req.params.id, req.body.action === 'paid' ? 'paid' : 'reject', req.body.note);
  res.redirect('/admin/sellers');
});
