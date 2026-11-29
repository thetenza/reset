// Кабинет покупателя (MVP 2, блок 2): избранное, покупки, страница заказа, отзыв, профиль.
import { db, now, newId, tx } from './db.js';
import { config } from './config.js';
import * as catalog from './catalog.js';

const SLUG = /^[a-z0-9-]{1,64}$/;
const FAV_LIMIT = 500;

// ---------- Избранное (2.12) ----------
export const favoriteSlugs = (userId) =>
  db.prepare('SELECT product_slug FROM favorites WHERE user_id = ? ORDER BY created_at DESC').all(userId).map((r) => r.product_slug);

// Товар можно добавить, только если он существует и не скрыт (недоступное не переносим, 2.12.1 п.5)
const productExists = (slug) => {
  const f = catalog.getRowBySlug(slug);
  return Boolean(f.row && f.row.visibility !== 'hidden');
};

export function setFavorite(userId, slug, on) {
  if (!SLUG.test(String(slug))) return { ok: false, error: 'bad_slug' };
  if (on) {
    if (!productExists(slug)) return { ok: false, error: 'not_found' };
    const n = db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').get(userId).n;
    if (n >= FAV_LIMIT) return { ok: false, error: 'limit' };
    db.prepare('INSERT OR IGNORE INTO favorites (user_id, product_slug, created_at) VALUES (?,?,?)').run(userId, slug, now());
  } else {
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND product_slug = ?').run(userId, slug);
  }
  return { ok: true, favorites: favoriteSlugs(userId) };
}

// 2.12.1: мёрдж гостевого избранного при входе — объединение без дублей
export function mergeFavorites(userId, slugs) {
  const list = (Array.isArray(slugs) ? slugs : []).map(String).filter((s) => SLUG.test(s)).slice(0, 100);
  tx(() => {
    const ins = db.prepare('INSERT OR IGNORE INTO favorites (user_id, product_slug, created_at) VALUES (?,?,?)');
    list.forEach((s, i) => { if (productExists(s)) ins.run(userId, s, now() - i); });
  });
  return { ok: true, favorites: favoriteSlugs(userId) };
}

// ---------- Профиль (2.16) ----------
export const getProfile = (userId) => db.prepare('SELECT id, email, nickname, name, birthdate, gender, phone, marketing_opt_in, created_at FROM users WHERE id = ?').get(userId);

export function updateProfile(userId, body) {
  const clean = (v, max) => { const s = String(v ?? '').trim().slice(0, max); return s || null; };
  const nickname = clean(body.nickname, 32);
  if (nickname && !/^[\p{L}\p{N}_.\- ]{2,32}$/u.test(nickname)) return { ok: false, error: 'Ник: от 2 до 32 символов — буквы, цифры, точка, дефис, подчёркивание.' };
  const birthdate = clean(body.birthdate, 10);
  if (birthdate && (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate) || Number.isNaN(Date.parse(birthdate)))) return { ok: false, error: 'Проверьте дату рождения.' };
  const phone = clean(body.phone, 20);
  if (phone && !/^\+?[\d\s()-]{7,20}$/.test(phone)) return { ok: false, error: 'Проверьте номер телефона.' };
  const gender = ['male', 'female'].includes(body.gender) ? body.gender : null;
  db.prepare('UPDATE users SET nickname = ?, name = ?, birthdate = ?, gender = ?, phone = ? WHERE id = ?')
    .run(nickname, clean(body.name, 60), birthdate, gender, phone, userId);
  return { ok: true };
}

export function updateNotifications(userId, body) {
  db.prepare('UPDATE users SET marketing_opt_in = ? WHERE id = ?').run(body.marketing ? 1 : 0, userId);
  return { ok: true };
}

// ---------- Покупки (2.10) и заказ (2.11) ----------
// Статус заказа (не путать со статусом платежа и состоянием денег — K.4)
export const STATUS = {
  paid: { label: 'Оплачен', tone: 'blue' },
  delivered: { label: 'Доставлен', tone: 'orange' },
  completed: { label: 'Завершён', tone: 'green' },
  dispute: { label: 'В споре', tone: 'red' },
  refunding: { label: 'В процессе возврата', tone: 'red' },
  refunded: { label: 'Возврат', tone: 'gray' },
};

const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

function toView(o) {
  const raw = parse(o.raw, {}) || {};
  const slug = o.slug || raw.slug || null;
  const demo = slug ? catalog.getRowBySlug(slug) : {};
  const row = demo.row || null;
  const images = o.images ? parse(o.images, []) : row?.images || raw.images || [];
  return {
    id: o.id,
    number: o.source === 'digiseller' ? o.external_id : o.id.slice(4).replace(/[-_]/g, '').slice(0, 8).toUpperCase(),
    source: o.source,
    slug,
    title: o.title || row?.title || raw.title || (o.external_product_id ? `Товар Digiseller ${o.external_product_id}` : 'Товар'),
    image: images[0] || null,
    store: raw.store || config.brand,
    variant: raw.variant || null,
    amount: o.amount,
    currency: o.currency || 'RUB',
    status: o.status,
    statusInfo: STATUS[o.status] || { label: o.status, tone: 'gray' },
    paidAt: o.paid_at,
    deliveredAt: o.delivered_at,
    completedAt: o.completed_at,
    delivery: raw.delivery || null,
    instruction: raw.instruction || o.instruction || row?.instruction || null,
    snapshot: raw.snapshot || null,
    fields: raw.fields || null,            // что покупатель указал при покупке
    review: o.rating ? { rating: o.rating, text: o.review_text } : null,
  };
}

const ORDER_SQL = `SELECT o.*, p.slug, p.title, p.images, p.instruction, r.rating, r.text AS review_text FROM orders o
  LEFT JOIN products p ON p.id = o.product_id LEFT JOIN order_reviews r ON r.order_id = o.id`;

export function purchases(userId, { q = '', status = '', sort = 'new' } = {}) {
  let list = db.prepare(`${ORDER_SQL} WHERE o.user_id = ? ORDER BY o.created_at DESC`).all(userId).map(toView);
  const needle = q.trim().toLowerCase();
  if (needle) list = list.filter((o) => [o.title, o.store, o.number].some((x) => String(x || '').toLowerCase().includes(needle)));
  if (STATUS[status]) list = list.filter((o) => o.status === status);
  if (sort === 'old') list.reverse();
  if (sort === 'price_desc') list.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  if (sort === 'price_asc') list.sort((a, b) => (a.amount ?? 0) - (b.amount ?? 0));
  return list;
}

// «Ожидают оценки»: завершённые заказы без отзыва
export const awaitingReview = (userId) =>
  db.prepare(`${ORDER_SQL} WHERE o.user_id = ? AND o.status = 'completed' AND r.order_id IS NULL ORDER BY o.created_at DESC LIMIT 12`).all(userId).map(toView);

// 2.2: ресурсная страница — проверка владельца на сервере. Нет заказа → 404, чужой → 403.
export function orderFor(userId, id) {
  const o = db.prepare(`${ORDER_SQL} WHERE o.id = ?`).get(String(id || ''));
  if (!o) return { error: 404 };
  if (o.user_id !== userId) return { error: 403 };
  return { order: toView(o) };
}

export function leaveReview(userId, orderId, rating, text) {
  const r = Number(rating);
  if (!(r >= 1 && r <= 5 && Number.isInteger(r))) return { ok: false, error: 'bad_rating' };
  const o = db.prepare('SELECT user_id, status FROM orders WHERE id = ?').get(String(orderId || ''));
  if (!o) return { ok: false, error: 'not_found' };
  if (o.user_id !== userId) return { ok: false, error: 'forbidden' };
  if (o.status !== 'completed') return { ok: false, error: 'not_completed' };
  db.prepare('INSERT OR IGNORE INTO order_reviews (order_id, user_id, rating, text, created_at) VALUES (?,?,?,?,?)')
    .run(String(orderId), userId, r, String(text || '').trim().slice(0, 2000) || null, now());
  return { ok: true };
}

export const counts = (userId) => ({
  favorites: db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').get(userId).n,
  purchases: db.prepare('SELECT COUNT(*) AS n FROM orders WHERE user_id = ?').get(userId).n,
  messages: unreadTotal(userId),
});

// ---------- Пример покупок для предпросмотра ----------
// Только в демо-режиме (Digiseller не подключён, не боевой сервер): новому покупателю добавляются
// 4 примера заказа в разных статусах, чтобы было видно, как выглядит кабинет.
export function seedDemoOrders(userId) {
  if (!config.demo) return;
  if (db.prepare('SELECT 1 FROM orders WHERE user_id = ? LIMIT 1').get(userId)) return;
  const day = 86_400_000;
  const iso = (ms) => new Date(ms).toISOString();
  const t = now();
  const items = [
    { slug: 'demo-1', amount: 7990, status: 'delivered', paid: t - 5 * 3_600_000, delivered: t - 5 * 3_600_000 + 60_000, variant: 'Standard',
      delivery: { kind: 'key', value: 'GTA6-7K2Q-PS5T-X9ME' },
      instruction: 'PlayStation Store → «Активировать код» → введите ключ. Игра появится в библиотеке.' },
    { slug: 'demo-9', amount: 2390, status: 'completed', paid: t - 4 * day, delivered: t - 4 * day + 120_000, completed: t - 2 * day,
      delivery: { kind: 'text', value: 'Подписка активирована на ваш аккаунт ChatGPT.' } },
    { slug: 'demo-10', amount: 490, status: 'completed', paid: t - 12 * day, delivered: t - 12 * day + 60_000, completed: t - 10 * day,
      delivery: { kind: 'key', value: 'SPFY-3M8N-QW2R-LK7P' },
      instruction: 'spotify.com/redeem → войдите в аккаунт → введите код.' },
    { slug: 'demo-7', amount: 1990, status: 'paid', paid: t - 40 * 60_000 },
  ];
  tx(() => items.forEach((it, i) => {
    const row = catalog.getRowBySlug(it.slug).row;
    if (!row) return;
    const raw = { slug: it.slug, title: row.title, store: config.brand, variant: it.variant || null, delivery: it.delivery || null, instruction: it.instruction || null,
      snapshot: { title: row.title, price: it.amount, description: row.description } };
    db.prepare(`INSERT INTO orders (id, source, external_id, product_id, external_product_id, variant, amount, currency, status, refunded, paid_at,
      delivered_at, completed_at, user_id, linked_via, raw, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(newId('ord'), 'demo', `${userId}:${i}`, null, it.slug, null, it.amount, 'RUB', it.status, 0, iso(it.paid),
        it.delivered ? iso(it.delivered) : null, it.completed ? iso(it.completed) : null, userId, 'demo', JSON.stringify(raw), it.paid, t);
  }));
}

// ---------- Сообщения (2.11.3): переписка по заказу, все диалоги в одном месте ----------
export const MSG_MAX = 2000;
const typingUntil = new Map(); // order_id → время, до которого продавец «печатает» (демо)

export function dialogs(userId) {
  const rows = db.prepare(`${ORDER_SQL} WHERE o.user_id = ? ORDER BY o.created_at DESC`).all(userId).map(toView);
  const last = db.prepare('SELECT sender, body, created_at FROM order_messages WHERE order_id = ? ORDER BY id DESC LIMIT 1');
  const unread = db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender != 'buyer' AND read_at IS NULL");
  return rows.map((o) => ({ ...o, last: last.get(o.id) || null, unread: unread.get(o.id).n }))
    .sort((a, b) => (b.last?.created_at ?? Date.parse(b.paidAt) ?? 0) - (a.last?.created_at ?? Date.parse(a.paidAt) ?? 0));
}

export const unreadTotal = (userId) => db.prepare(`SELECT COUNT(*) AS n FROM order_messages m JOIN orders o ON o.id = m.order_id
  WHERE o.user_id = ? AND m.sender != 'buyer' AND m.read_at IS NULL`).get(userId).n;

// Сообщения диалога; входящие отмечаются прочитанными. Проверка владельца — как у страницы заказа.
export function thread(userId, orderId, afterId = 0) {
  const r = orderFor(userId, orderId);
  if (r.error) return r;
  db.prepare("UPDATE order_messages SET read_at = ? WHERE order_id = ? AND sender != 'buyer' AND read_at IS NULL").run(now(), r.order.id);
  const messages = db.prepare('SELECT id, sender, body, created_at, read_at FROM order_messages WHERE order_id = ? AND id > ? ORDER BY id').all(r.order.id, Number(afterId) || 0);
  const readUpTo = db.prepare("SELECT MAX(id) AS id FROM order_messages WHERE order_id = ? AND sender = 'buyer' AND read_at IS NOT NULL").get(r.order.id).id || 0;
  return { order: r.order, messages, readUpTo, typing: (typingUntil.get(r.order.id) || 0) > now() };
}

const DEMO_REPLIES = [
  'Здравствуйте! Сейчас посмотрю ваш заказ.',
  'Принял, проверяю. Обычно это занимает пару минут.',
  'Всё готово, проверьте, пожалуйста. Если что-то не так — пишите сюда.',
  'Спасибо, что выбрали нас! Будем рады отзыву после проверки товара.',
];

export function sendMessage(userId, orderId, rawBody) {
  const body = String(rawBody || '').replace(/\r\n/g, '\n').trim();
  if (!body) return { ok: false, error: 'empty' };
  if (body.length > MSG_MAX) return { ok: false, error: 'too_long' };
  const r = orderFor(userId, orderId);
  if (r.error) return { ok: false, error: r.error === 403 ? 'forbidden' : 'not_found' };
  const id = Number(db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at) VALUES (?, 'buyer', ?, ?)").run(r.order.id, body, now()).lastInsertRowid);
  // Предпросмотр: продавца ещё нет — «магазин» читает и отвечает сам, чтобы было видно, как работает чат
  // У заказов из магазинов продавцов отвечает настоящий продавец (кабинет продавца)
  if (config.demo && r.order.source !== 'store') {
    const oid = r.order.id;
    setTimeout(() => {
      db.prepare("UPDATE order_messages SET read_at = ? WHERE order_id = ? AND sender = 'buyer' AND read_at IS NULL").run(now(), oid);
      typingUntil.set(oid, now() + 2500);
    }, 1200);
    setTimeout(() => {
      const n = db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender = 'seller'").get(oid).n;
      db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at) VALUES (?, 'seller', ?, ?)").run(oid, DEMO_REPLIES[n % DEMO_REPLIES.length], now());
      typingUntil.delete(oid);
    }, 3700);
  }
  return { ok: true, message: db.prepare('SELECT id, sender, body, created_at, read_at FROM order_messages WHERE id = ?').get(id) };
}

// Пример переписки для предпросмотра
export function seedDemoMessages(userId) {
  if (!config.demo) return;
  const orders = db.prepare("SELECT id, status, paid_at FROM orders WHERE user_id = ? AND source = 'demo' ORDER BY created_at DESC").all(userId);
  if (!orders.length || db.prepare('SELECT 1 FROM order_messages m JOIN orders o ON o.id = m.order_id WHERE o.user_id = ? LIMIT 1').get(userId)) return;
  const ins = db.prepare('INSERT INTO order_messages (order_id, sender, body, created_at, read_at) VALUES (?,?,?,?,?)');
  tx(() => orders.forEach((o) => {
    const t = Date.parse(o.paid_at);
    const done = o.status !== 'paid';
    ins.run(o.id, 'system', 'Заказ оплачен. Деньги зарезервированы, пока продавец не выполнит заказ.', t + 1000, t + 1000);
    if (done) {
      ins.run(o.id, 'seller', 'Здравствуйте! Спасибо за покупку. Товар выдан: ключ и инструкция — в «Деталях заказа» прямо под перепиской.', t + 60_000, o.status === 'completed' ? t + 120_000 : null);
      if (o.status === 'completed') {
        ins.run(o.id, 'buyer', 'Всё пришло, спасибо!', t + 300_000, t + 360_000);
        ins.run(o.id, 'seller', 'Рады помочь! Будем благодарны за отзыв.', t + 400_000, t + 500_000);
      }
    } else {
      ins.run(o.id, 'seller', 'Здравствуйте! Заказ принял, выполню в течение часа. Напишите, если появятся вопросы.', t + 120_000, null);
    }
  }));
}
