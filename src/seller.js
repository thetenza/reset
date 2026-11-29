// Кабинет продавца (MVP 2, блоки 3–7 в объёме запуска): магазин, товары со складом ключей,
// заказы и чаты с покупателями, баланс с удержанием 48 ч и заявки на вывод.
// Оплата пока не подключена: на предпросмотре покупка проходит сразу (тестовая оплата).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, now, newId, tx } from './db.js';
import { config } from './config.js';

export const FEE_PCT = Number(process.env.SELLER_FEE_PCT ?? 10); // комиссия площадки, %
export const HOLD_MS = 48 * 3_600_000;                             // удержание после выдачи
export const PAYOUT_MIN = 1000;
export const KEYS_PER_UPLOAD = 2000;

db.exec(`
CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  about TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  created_at INTEGER NOT NULL
);
-- Товары продавцов (отдельно от витрины Digiseller, чтобы не трогать текущие товары)
CREATE TABLE IF NOT EXISTS store_products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category_id TEXT,
  description TEXT,
  image TEXT,
  delivery_type TEXT NOT NULL DEFAULT 'auto' CHECK (delivery_type IN ('auto','manual')),
  price REAL NOT NULL DEFAULT 0,
  variants TEXT NOT NULL DEFAULT '[]',      -- [{name, delta}]
  fields TEXT NOT NULL DEFAULT '[]',        -- поля для покупателя [{label, required}]
  instruction TEXT,                          -- инструкция покупателю после покупки
  auto_message TEXT,                         -- автосообщение в чат после покупки
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','archived')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS store_products_store ON store_products(store_id, status);
-- Склад для автовыдачи: одна строка = один ключ/товар. После оплаты строка становится проданной.
CREATE TABLE IF NOT EXISTS store_stock (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES store_products(id),
  variant TEXT,                              -- null = подходит для любого варианта
  value TEXT NOT NULL,
  order_id TEXT,
  created_at INTEGER NOT NULL,
  sold_at INTEGER
);
CREATE INDEX IF NOT EXISTS store_stock_free ON store_stock(product_id, sold_at);
-- Журнал операций баланса (без ручной правки): продажа (+, доступна после available_at), вывод (−), возврат вывода (+)
CREATE TABLE IF NOT EXISTS store_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT NOT NULL REFERENCES stores(id),
  kind TEXT NOT NULL CHECK (kind IN ('sale','payout','payout_return')),
  amount REAL NOT NULL,
  order_id TEXT,
  payout_id TEXT,
  note TEXT,
  available_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS store_ledger_store ON store_ledger(store_id, created_at);
CREATE TABLE IF NOT EXISTS store_payouts (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  amount REAL NOT NULL,
  method TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','rejected')),
  admin_note TEXT,
  created_at INTEGER NOT NULL,
  processed_at INTEGER
);
`);
{
  const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  if (!cols.includes('store_id')) db.exec('ALTER TABLE orders ADD COLUMN store_id TEXT');
  if (!cols.includes('store_product_id')) db.exec('ALTER TABLE orders ADD COLUMN store_product_id TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS orders_store ON orders(store_id, created_at)');
}

const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const clean = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const round2 = (n) => Math.round(n * 100) / 100;
export const net = (amount) => round2(amount * (1 - FEE_PCT / 100));

export const DELIVERY = { auto: 'Автовыдача', manual: 'Вручную' };
export const PSTATUS = { active: 'В продаже', draft: 'Черновик', paused: 'Приостановлен', archived: 'Архив' };
export const DEFAULT_INSTRUCTION = {
  auto: 'Ключ — в блоке «Ваш товар» выше. Скопируйте его и активируйте в магазине платформы: «Активировать код» или «Погасить код». Если ключ не подошёл, напишите в чат заказа.',
  manual: 'Продавец выполнит заказ и напишет в чат. Обычно это занимает до часа. Проверьте товар и подтвердите, что всё в порядке.',
};
export const DEFAULT_AUTO_MESSAGE = 'Спасибо за покупку! Ваш товар — в блоке «Ваш товар» на странице заказа, там же инструкция. Если что-то не получится, напишите сюда.';

// ---------- Магазин ----------
export const storeOf = (userId) => (userId ? db.prepare('SELECT * FROM stores WHERE owner_user_id = ?').get(userId) || null : null);
export const storeBySlug = (slug) => db.prepare("SELECT * FROM stores WHERE slug = ? AND status = 'active'").get(String(slug || '')) || null;

const translit = (s) => {
  const m = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya' };
  return String(s).toLowerCase().split('').map((c) => m[c] ?? c).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
};
function uniqueSlug(table, base) {
  const b = base || 'item';
  for (let i = 0; i < 50; i++) {
    const s = i ? `${b}-${crypto.randomBytes(2).toString('hex')}` : b;
    if (!db.prepare(`SELECT 1 FROM ${table} WHERE slug = ?`).get(s)) return s;
  }
  return `${b}-${Date.now().toString(36)}`;
}

const NAME_RE = /^[\p{L}\p{N} _.\-&!]{3,40}$/u;
export function createStore(userId, body) {
  if (storeOf(userId)) return { ok: true, store: storeOf(userId) };
  const name = clean(body.name, 40);
  if (!NAME_RE.test(name)) return { ok: false, error: 'Название: от 3 до 40 символов — буквы, цифры, пробел, точка, дефис.' };
  if (db.prepare('SELECT 1 FROM stores WHERE lower(name) = lower(?)').get(name)) return { ok: false, error: 'Магазин с таким названием уже есть. Попробуйте другое.' };
  if (!body.agree) return { ok: false, error: 'Нужно согласиться с правилами площадки.' };
  const id = newId('str');
  db.prepare('INSERT INTO stores (id, owner_user_id, name, slug, about, created_at) VALUES (?,?,?,?,?,?)')
    .run(id, userId, name, uniqueSlug('stores', translit(name) || 'shop'), clean(body.about, 500) || null, now());
  return { ok: true, store: storeOf(userId) };
}

export function updateStore(store, body) {
  const name = clean(body.name, 40);
  if (!NAME_RE.test(name)) return { ok: false, error: 'Название: от 3 до 40 символов — буквы, цифры, пробел, точка, дефис.' };
  if (db.prepare('SELECT 1 FROM stores WHERE lower(name) = lower(?) AND id != ?').get(name, store.id)) return { ok: false, error: 'Магазин с таким названием уже есть.' };
  db.prepare('UPDATE stores SET name = ?, about = ? WHERE id = ?').run(name, clean(body.about, 500) || null, store.id);
  return { ok: true };
}

// ---------- Картинки товаров ----------
export const uploadsDir = path.join(path.dirname(config.dbPath), 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
// Картинка приходит уже уменьшенной в браузере (data URL jpeg/webp/png, до ~1,5 МБ)
function saveImage(dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 1_500_000) return null;
  const name = `${crypto.randomBytes(12).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(uploadsDir, name), buf);
  return `/u/${name}`;
}

// ---------- Товары ----------
const toProduct = (r) => r && { ...r, variants: parse(r.variants, []), fields: parse(r.fields, []) };

export function stockStats(productId) {
  const r = db.prepare('SELECT COUNT(*) AS total, SUM(sold_at IS NULL) AS free FROM store_stock WHERE product_id = ?').get(productId);
  const total = r.total || 0; const free = r.free || 0;
  return { total, free, sold: total - free };
}
const salesCount = (productId) => db.prepare("SELECT COUNT(*) AS n FROM orders WHERE store_product_id = ? AND status NOT IN ('refunded')").get(productId).n;

export function products(storeId, { status = '', q = '' } = {}) {
  let list = db.prepare('SELECT * FROM store_products WHERE store_id = ? ORDER BY updated_at DESC').all(storeId).map(toProduct);
  const counts = { all: 0, active: 0, draft: 0, paused: 0, archived: 0 };
  list.forEach((p) => { counts[p.status] += 1; if (p.status !== 'archived') counts.all += 1; });
  list = PSTATUS[status] ? list.filter((p) => p.status === status) : list.filter((p) => p.status !== 'archived');
  const needle = q.trim().toLowerCase();
  if (needle) list = list.filter((p) => `${p.title} ${p.id}`.toLowerCase().includes(needle));
  return { list: list.map((p) => ({ ...p, stock: stockStats(p.id), sales: salesCount(p.id) })), counts };
}

export function productFor(store, id) {
  const p = toProduct(db.prepare('SELECT * FROM store_products WHERE id = ?').get(String(id || '')));
  if (!p) return { error: 404 };
  if (p.store_id !== store.id) return { error: 403 };
  const free = db.prepare('SELECT id, variant, value, created_at FROM store_stock WHERE product_id = ? AND sold_at IS NULL ORDER BY id DESC LIMIT 200').all(p.id);
  return { product: { ...p, stock: stockStats(p.id), sales: salesCount(p.id), freeKeys: free } };
}

// Разбор формы редактора. Варианты и поля приходят строками: v_name[]/v_delta[], f_label[]/f_req[]
const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
function readForm(body) {
  const names = arr(body.v_name); const deltas = arr(body.v_delta);
  const variants = names.map((n, i) => ({ name: clean(n, 60), delta: round2(Number(String(deltas[i] ?? '0').replace(',', '.')) || 0) })).filter((v) => v.name).slice(0, 20);
  const labels = arr(body.f_label); const reqs = arr(body.f_req);
  const fields = labels.map((l, i) => ({ label: clean(l, 60), required: reqs[i] === '1' })).filter((f) => f.label).slice(0, 5);
  return {
    title: clean(body.title, 100),
    category_id: clean(body.category_id, 40) || null,
    description: clean(body.description, 5000),
    delivery_type: body.delivery_type === 'manual' ? 'manual' : 'auto',
    price: round2(Number(String(body.price ?? '').replace(',', '.').replace(/\s/g, '')) || 0),
    variants, fields,
    instruction: clean(body.instruction, 5000),
    auto_message: clean(body.auto_message, 2000),
  };
}

// Что не заполнено для публикации (кнопка «Опубликовать» работает только при полном товаре)
export function missing(p) {
  const m = [];
  if (!p.title || p.title.length < 3) m.push('название');
  if (!p.category_id) m.push('раздел');
  if (!p.description) m.push('описание');
  if (!(p.price >= 10)) m.push('цена от 10 ₽');
  if (!p.instruction) m.push('инструкция покупателю');
  if (p.variants.some((v) => p.price + v.delta < 10)) m.push('цена варианта от 10 ₽');
  return m;
}

export function saveProduct(store, id, body) {
  const f = readForm(body);
  let existing = null;
  if (id) {
    const r = productFor(store, id);
    if (r.error) return { ok: false, error: r.error };
    existing = r.product;
  }
  const image = body.image_data ? saveImage(body.image_data) : null;
  const imageError = body.image_data && !image ? 'Картинка не подошла: нужен JPG, PNG или WebP до 1,5 МБ.' : null;
  const m = missing(f);
  const wantPublish = body.action === 'publish';
  // Неполный товар не может быть в продаже: сохраняется черновиком, данные не теряются
  const status = m.length ? (existing && existing.status !== 'active' ? existing.status : 'draft') : wantPublish ? 'active' : existing?.status ?? 'draft';
  const res = (pid) => {
    if (body.keys && f.delivery_type === 'auto') addStock(store, pid, body.keys, body.keys_variant);
    return { ok: true, id: pid, published: wantPublish && !m.length, missing: wantPublish ? m : [], imageError };
  };
  const vals = [f.title || 'Новый товар', f.category_id, f.description || null, f.delivery_type, f.price, JSON.stringify(f.variants), JSON.stringify(f.fields),
    f.instruction || null, f.auto_message || null, status, now()];
  if (existing) {
    db.prepare(`UPDATE store_products SET title=?, category_id=?, description=?, delivery_type=?, price=?, variants=?, fields=?, instruction=?, auto_message=?, status=?, updated_at=?
      ${image ? ', image = ?' : ''} WHERE id = ?`).run(...vals, ...(image ? [image] : []), existing.id);
    return res(existing.id);
  }
  const pid = newId('sp');
  db.prepare(`INSERT INTO store_products (title, category_id, description, delivery_type, price, variants, fields, instruction, auto_message, status, updated_at, id, store_id, slug, image, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...vals, pid, store.id, uniqueSlug('store_products', `s-${translit(f.title) || 'tovar'}`), image, now());
  return res(pid);
}

export function setProductStatus(store, id, status) {
  const r = productFor(store, id);
  if (r.error) return { ok: false, error: r.error };
  if (!['active', 'paused', 'archived', 'draft'].includes(status)) return { ok: false, error: 'bad_status' };
  if (status === 'active') { const m = missing(r.product); if (m.length) return { ok: false, error: `Заполните: ${m.join(', ')}.` }; }
  db.prepare('UPDATE store_products SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), r.product.id);
  return { ok: true };
}

// Загрузка ключей: по одному в строке, без пустых и без повторов внутри товара
export function addStock(store, id, text, variant) {
  const r = productFor(store, id);
  if (r.error) return { ok: false, error: r.error };
  const v = variant && r.product.variants.some((x) => x.name === variant) ? variant : null;
  const lines = [...new Set(String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.slice(0, 1000)))];
  if (!lines.length) return { ok: false, error: 'Добавьте хотя бы один ключ — по одному в строке.' };
  if (lines.length > KEYS_PER_UPLOAD) return { ok: false, error: `За раз можно загрузить до ${KEYS_PER_UPLOAD} строк.` };
  const has = new Set(db.prepare('SELECT value FROM store_stock WHERE product_id = ?').all(r.product.id).map((x) => x.value));
  const fresh = lines.filter((l) => !has.has(l));
  tx(() => { const ins = db.prepare('INSERT INTO store_stock (product_id, variant, value, created_at) VALUES (?,?,?,?)'); fresh.forEach((l) => ins.run(r.product.id, v, l, now())); });
  return { ok: true, added: fresh.length, skipped: lines.length - fresh.length };
}

export function removeStock(store, id, stockId) {
  const r = productFor(store, id);
  if (r.error) return { ok: false };
  db.prepare('DELETE FROM store_stock WHERE id = ? AND product_id = ? AND sold_at IS NULL').run(Number(stockId) || 0, r.product.id);
  return { ok: true };
}

// ---------- Товар на сайте и покупка ----------
export function publicProduct(slug) {
  const p = toProduct(db.prepare('SELECT * FROM store_products WHERE slug = ?').get(String(slug || '')));
  if (!p) return null;
  const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(p.store_id);
  return { ...p, store, stock: stockStats(p.id), sales: salesCount(p.id) };
}

export const storeProductsPublic = (storeId) => db.prepare("SELECT slug FROM store_products WHERE store_id = ? AND status = 'active' ORDER BY updated_at DESC").all(storeId).map((r) => publicProduct(r.slug));

const freeFor = (pid, variant) => db.prepare('SELECT COUNT(*) AS n FROM store_stock WHERE product_id = ? AND sold_at IS NULL AND (variant IS NULL OR variant = ?)').get(pid, variant ?? '').n;
export const isAvailable = (p) => p.status === 'active' && p.store?.status === 'active' && (p.delivery_type === 'manual' || p.stock.free > 0);

// Вид товара для общей страницы товара (те же поля, что у товаров витрины)
export function asResolved(p) {
  const options = [];
  if (p.variants.length) {
    options.push({ id: 'v', label: 'Вариант', type: 'radio', required: true, comment: null,
      variants: p.variants.map((v, i) => ({ id: String(i), text: v.name, modify: v.delta, modifyType: null, isDefault: i === 0 })) });
  }
  p.fields.forEach((f, i) => options.push({ id: `f${i}`, label: f.label, type: 'text', required: f.required, comment: null, variants: [] }));
  const base = p.price;
  return {
    row: { id: p.id, slug: p.slug, title: p.title, short: null, description: p.description, limitations: null, delivery: p.delivery_type === 'auto' ? 'Автовыдача: товар придёт сразу после оплаты.' : 'Продавец выдаст товар вручную, обычно в течение часа.',
      instruction: null, images: p.image ? [p.image] : [], attrs: { Продавец: p.store?.name || '' }, kind: p.delivery_type === 'auto' ? 'Автовыдача' : 'Выдача продавцом',
      badge: null, category_id: p.category_id, visibility: p.status === 'active' ? 'visible' : 'hidden', created_at: p.created_at },
    live: { price: base, currency: 'RUB', available: isAvailable(p), options, addInfo: '', images: [], stats: { sales: p.sales } },
    state: p.status !== 'active' ? 'hidden' : isAvailable(p) ? 'available' : 'unavailable',
    title: p.title, images: p.image ? [p.image] : [], description: p.description, sales: p.sales < 1 ? null : p.sales, store: p.store,
  };
}

const message = (orderId, sender, body, t = now()) => db.prepare('INSERT INTO order_messages (order_id, sender, body, created_at) VALUES (?,?,?,?)').run(orderId, sender, body, t);

// Покупка. Пока платёжка не подключена — только на предпросмотре: оплата считается прошедшей сразу.
export function checkout(user, slug, options = {}, shownPrice) {
  if (!user) return { status: 'error', message: 'Войдите, чтобы купить: вход по почте занимает полминуты.' };
  if (!config.demo) return { status: 'error', message: 'Оплата товаров продавцов откроется в ближайшее время.' };
  return tx(() => {
    const p = publicProduct(slug);
    if (!p || p.status !== 'active') return { status: 'hidden', message: 'Товар снят с продажи.' };
    if (p.store.owner_user_id === user.id) return { status: 'error', message: 'Это ваш товар — купить его у себя нельзя. Проверьте покупку с другой почты.' };
    let variant = null; let price = p.price;
    if (p.variants.length) {
      const v = p.variants[Number(options.v)];
      if (!v) return { status: 'invalid', errors: { v: 'Выберите вариант' } };
      variant = v.name; price = round2(p.price + v.delta);
    }
    const fields = {}; const errors = {};
    p.fields.forEach((f, i) => { const val = clean(options[`f${i}`], 500); if (f.required && !val) errors[`f${i}`] = 'Заполните поле'; if (val) fields[f.label] = val; });
    if (Object.keys(errors).length) return { status: 'invalid', errors };
    if (typeof shownPrice !== 'number' || Math.abs(price - shownPrice) > 0.009) {
      return { status: 'price_changed', price, currency: 'RUB', formatted: `${price} ₽`, message: `Цена изменилась: теперь ${price} ₽. Подтвердите, чтобы продолжить.` };
    }
    let key = null;
    if (p.delivery_type === 'auto') {
      key = db.prepare('SELECT id, value FROM store_stock WHERE product_id = ? AND sold_at IS NULL AND (variant IS NULL OR variant = ?) ORDER BY (variant IS NULL), id LIMIT 1').get(p.id, variant ?? '');
      if (!key) return { status: 'unavailable', message: 'Товар закончился. Загляните позже.' };
    }
    const t = now(); const iso = new Date(t).toISOString();
    const id = newId('ord');
    const raw = { slug: p.slug, title: p.title, images: p.image ? [p.image] : [], store: p.store.name, store_slug: p.store.slug, variant, fields,
      instruction: p.instruction, delivery: key ? { kind: 'key', value: key.value } : null,
      snapshot: { title: p.title, price, description: p.description, instruction: p.instruction, delivery_type: p.delivery_type, variant, fee_pct: FEE_PCT } };
    db.prepare(`INSERT INTO orders (id, source, external_id, product_id, external_product_id, variant, amount, currency, status, refunded, paid_at, delivered_at, completed_at,
      user_id, linked_via, raw, created_at, updated_at, store_id, store_product_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, 'store', id, null, p.slug, variant, price, 'RUB', key ? 'delivered' : 'paid', 0, iso, key ? iso : null, null, user.id, 'checkout', JSON.stringify(raw), t, t, p.store.id, p.id);
    if (key) {
      db.prepare('UPDATE store_stock SET sold_at = ?, order_id = ? WHERE id = ?').run(t, id, key.id);
      addSale(p.store.id, id, price, t);
    }
    message(id, 'system', key ? 'Заказ оплачен. Товар выдан автоматически — он на странице заказа.' : 'Заказ оплачен. Деньги зарезервированы, пока продавец не выполнит заказ.', t);
    if (p.auto_message) message(id, 'seller', p.auto_message, t + 1);
    return { status: 'redirect', payUrl: `/account/orders/${id}` };
  });
}

function addSale(storeId, orderId, amount, t) {
  if (db.prepare("SELECT 1 FROM store_ledger WHERE order_id = ? AND kind = 'sale'").get(orderId)) return; // без двойного начисления
  db.prepare("INSERT INTO store_ledger (store_id, kind, amount, order_id, note, available_at, created_at) VALUES (?, 'sale', ?, ?, ?, ?, ?)")
    .run(storeId, net(amount), orderId, `Продажа, комиссия ${FEE_PCT}%`, t + HOLD_MS, t);
}

// ---------- Заказы продавца ----------
export const OSTATUS = {
  paid: { label: 'Ждёт выдачи', tone: 'blue' },
  delivered: { label: 'Выдан', tone: 'orange' },
  completed: { label: 'Завершён', tone: 'green' },
  dispute: { label: 'Спор', tone: 'red' },
  refunded: { label: 'Возврат', tone: 'gray' },
};

// Через 48 ч после выдачи заказ завершается сам (если не было спора)
export function autoComplete() {
  const lim = new Date(now() - HOLD_MS).toISOString();
  db.prepare("UPDATE orders SET status = 'completed', completed_at = ?, updated_at = ? WHERE source = 'store' AND status = 'delivered' AND delivered_at <= ?")
    .run(new Date().toISOString(), now(), lim);
}

const buyerName = (u) => (u?.nickname || String(u?.email || 'Покупатель').split('@')[0]);
function orderView(o) {
  const raw = parse(o.raw, {}) || {};
  const u = db.prepare('SELECT email, nickname FROM users WHERE id = ?').get(o.user_id);
  return {
    id: o.id, number: o.id.slice(4).replace(/[-_]/g, '').slice(0, 8).toUpperCase(), title: raw.title || 'Товар', image: raw.images?.[0] || null,
    variant: raw.variant, fields: raw.fields || {}, delivery: raw.delivery, amount: o.amount, net: net(o.amount), status: o.status,
    statusInfo: OSTATUS[o.status] || { label: o.status, tone: 'gray' }, paidAt: o.paid_at, deliveredAt: o.delivered_at, completedAt: o.completed_at,
    buyer: buyerName(u), productId: o.store_product_id, deliveryType: raw.snapshot?.delivery_type || 'auto', created: o.created_at,
  };
}

export function orders(store, { status = '', q = '' } = {}) {
  autoComplete();
  let list = db.prepare('SELECT * FROM orders WHERE store_id = ? ORDER BY created_at DESC LIMIT 500').all(store.id).map(orderView);
  const counts = { all: list.length, paid: 0, delivered: 0, completed: 0 };
  list.forEach((o) => { if (counts[o.status] != null) counts[o.status] += 1; });
  if (OSTATUS[status]) list = list.filter((o) => o.status === status);
  const needle = q.trim().toLowerCase();
  if (needle) list = list.filter((o) => `${o.title} ${o.number} ${o.buyer}`.toLowerCase().includes(needle));
  return { list, counts };
}

export function orderFor(store, id) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(String(id || ''));
  if (!o || o.source !== 'store') return { error: 404 };
  if (o.store_id !== store.id) return { error: 403 };
  return { order: orderView(o) };
}

// Ручная выдача: текст или ключ уходит покупателю, заказ → «Выдан», деньги → «Ожидают зачисления»
export function deliver(store, id, text) {
  const value = clean(text, 5000);
  if (!value) return { ok: false, error: 'Напишите, что получает покупатель: ключ, данные или результат.' };
  return tx(() => {
    const r = orderFor(store, id);
    if (r.error) return { ok: false, error: r.error };
    if (r.order.status !== 'paid') return { ok: false, error: 'Заказ уже выдан.' };
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order.id);
    const raw = parse(o.raw, {}) || {};
    raw.delivery = { kind: /\s/.test(value) || value.length > 80 ? 'text' : 'key', value };
    const t = now();
    db.prepare("UPDATE orders SET status = 'delivered', delivered_at = ?, raw = ?, updated_at = ? WHERE id = ?").run(new Date(t).toISOString(), JSON.stringify(raw), t, o.id);
    addSale(store.id, o.id, o.amount, t);
    message(o.id, 'system', 'Продавец выдал товар — он на странице заказа. Проверьте и напишите, если что-то не так.', t);
    return { ok: true };
  });
}

// ---------- Чаты с покупателями (те же сообщения, что видит покупатель) ----------
export function dialogs(store) {
  const rows = db.prepare('SELECT * FROM orders WHERE store_id = ? ORDER BY created_at DESC LIMIT 300').all(store.id).map(orderView);
  const last = db.prepare('SELECT sender, body, created_at FROM order_messages WHERE order_id = ? ORDER BY id DESC LIMIT 1');
  const unread = db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender = 'buyer' AND read_at IS NULL");
  return rows.map((o) => ({ ...o, last: last.get(o.id) || null, unread: unread.get(o.id).n }))
    .sort((a, b) => (b.last?.created_at ?? b.created) - (a.last?.created_at ?? a.created));
}

export const unreadTotal = (store) => (store ? db.prepare(`SELECT COUNT(*) AS n FROM order_messages m JOIN orders o ON o.id = m.order_id
  WHERE o.store_id = ? AND m.sender = 'buyer' AND m.read_at IS NULL`).get(store.id).n : 0);

export function thread(store, orderId, afterId = 0) {
  const r = orderFor(store, orderId);
  if (r.error) return r;
  db.prepare("UPDATE order_messages SET read_at = ? WHERE order_id = ? AND sender = 'buyer' AND read_at IS NULL").run(now(), r.order.id);
  const messages = db.prepare('SELECT id, sender, body, created_at FROM order_messages WHERE order_id = ? AND id > ? ORDER BY id').all(r.order.id, Number(afterId) || 0);
  const readUpTo = db.prepare("SELECT MAX(id) AS id FROM order_messages WHERE order_id = ? AND sender = 'seller' AND read_at IS NOT NULL").get(r.order.id).id || 0;
  return { order: r.order, messages, readUpTo };
}

export function reply(store, orderId, rawBody) {
  const body = String(rawBody || '').replace(/\r\n/g, '\n').trim();
  if (!body) return { ok: false, error: 'empty' };
  if (body.length > 2000) return { ok: false, error: 'too_long' };
  const r = orderFor(store, orderId);
  if (r.error) return { ok: false, error: r.error === 403 ? 'forbidden' : 'not_found' };
  const id = Number(message(r.order.id, 'seller', body).lastInsertRowid);
  return { ok: true, message: db.prepare('SELECT id, sender, body, created_at FROM order_messages WHERE id = ?').get(id) };
}

// ---------- Финансы ----------
export function balance(store) {
  const t = now();
  const q = (sql, ...a) => db.prepare(sql).get(store.id, ...a).s || 0;
  const pending = q("SELECT SUM(amount) AS s FROM store_ledger WHERE store_id = ? AND kind = 'sale' AND available_at > ?", t);
  const available = q('SELECT SUM(amount) AS s FROM store_ledger WHERE store_id = ? AND available_at <= ?', t);
  const withdrawn = q("SELECT SUM(amount) AS s FROM store_payouts WHERE store_id = ? AND status = 'paid'");
  const inPayout = q("SELECT SUM(amount) AS s FROM store_payouts WHERE store_id = ? AND status = 'pending'");
  const nextAt = db.prepare("SELECT MIN(available_at) AS t FROM store_ledger WHERE store_id = ? AND kind = 'sale' AND available_at > ?").get(store.id, t).t;
  return { pending: round2(pending), available: round2(available), withdrawn: round2(withdrawn), inPayout: round2(inPayout), nextAt };
}

export const ledger = (store) => db.prepare('SELECT * FROM store_ledger WHERE store_id = ? ORDER BY id DESC LIMIT 100').all(store.id);
export const payouts = (store) => db.prepare('SELECT * FROM store_payouts WHERE store_id = ? ORDER BY created_at DESC LIMIT 50').all(store.id);
export const PAYOUT_METHODS = { card: 'Банковская карта РФ', sbp: 'СБП по номеру телефона', usdt: 'USDT (TRC-20)' };
export const PAYOUT_STATUS = { pending: { label: 'В обработке', tone: 'blue' }, paid: { label: 'Выплачено', tone: 'green' }, rejected: { label: 'Отклонено', tone: 'gray' } };

export function requestPayout(store, body) {
  const amount = round2(Number(String(body.amount ?? '').replace(',', '.').replace(/\s/g, '')) || 0);
  const method = PAYOUT_METHODS[body.method] ? body.method : null;
  const details = clean(body.details, 120);
  if (!method) return { ok: false, error: 'Выберите способ получения.' };
  if (details.length < 6) return { ok: false, error: 'Укажите реквизиты: номер карты, телефон или адрес кошелька.' };
  if (!(amount >= PAYOUT_MIN)) return { ok: false, error: `Минимальная сумма вывода — ${PAYOUT_MIN} ₽.` };
  return tx(() => {
    const b = balance(store);
    if (amount > b.available + 0.001) return { ok: false, error: `На балансе доступно ${b.available} ₽.` };
    if (db.prepare("SELECT 1 FROM store_payouts WHERE store_id = ? AND status = 'pending'").get(store.id)) return { ok: false, error: 'Предыдущая заявка ещё в обработке. Дождитесь её, и можно будет создать новую.' };
    const id = newId('pay'); const t = now();
    db.prepare('INSERT INTO store_payouts (id, store_id, amount, method, details, created_at) VALUES (?,?,?,?,?,?)').run(id, store.id, amount, method, details, t);
    db.prepare("INSERT INTO store_ledger (store_id, kind, amount, payout_id, note, available_at, created_at) VALUES (?, 'payout', ?, ?, ?, ?, ?)")
      .run(store.id, -amount, id, `Заявка на вывод: ${PAYOUT_METHODS[method]}`, t, t);
    return { ok: true };
  });
}

// Админка: выплата вручную или отклонение (деньги возвращаются на баланс)
export const allPayouts = () => db.prepare(`SELECT p.*, s.name AS store_name, u.email FROM store_payouts p JOIN stores s ON s.id = p.store_id
  JOIN users u ON u.id = s.owner_user_id ORDER BY (p.status = 'pending') DESC, p.created_at DESC LIMIT 200`).all();
export function processPayout(id, action, note) {
  return tx(() => {
    const p = db.prepare('SELECT * FROM store_payouts WHERE id = ?').get(String(id || ''));
    if (!p || p.status !== 'pending') return { ok: false };
    const t = now();
    if (action === 'paid') {
      db.prepare("UPDATE store_payouts SET status = 'paid', processed_at = ?, admin_note = ? WHERE id = ?").run(t, clean(note, 200) || null, p.id);
    } else {
      db.prepare("UPDATE store_payouts SET status = 'rejected', processed_at = ?, admin_note = ? WHERE id = ?").run(t, clean(note, 200) || null, p.id);
      db.prepare("INSERT INTO store_ledger (store_id, kind, amount, payout_id, note, available_at, created_at) VALUES (?, 'payout_return', ?, ?, ?, ?, ?)")
        .run(p.store_id, p.amount, p.id, 'Заявка отклонена, деньги вернулись на баланс', t, t);
    }
    return { ok: true };
  });
}

// ---------- Дашборд ----------
export function dashboard(store) {
  autoComplete();
  const since = now() - 30 * 86_400_000;
  const s = db.prepare("SELECT COUNT(*) AS n, SUM(amount) AS sum FROM orders WHERE store_id = ? AND created_at >= ? AND status != 'refunded'").get(store.id, since);
  const toDeliver = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND status = 'paid'").get(store.id).n;
  const empty = db.prepare(`SELECT COUNT(*) AS n FROM store_products p WHERE p.store_id = ? AND p.status = 'active' AND p.delivery_type = 'auto'
    AND NOT EXISTS (SELECT 1 FROM store_stock k WHERE k.product_id = p.id AND k.sold_at IS NULL)`).get(store.id).n;
  const productsTotal = db.prepare("SELECT COUNT(*) AS n FROM store_products WHERE store_id = ? AND status != 'archived'").get(store.id).n;
  // продажи по дням за 14 дней — для маленького графика
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now() - i * 86_400_000); d.setHours(0, 0, 0, 0);
    const from = d.getTime(); const to = from + 86_400_000;
    const r = db.prepare("SELECT SUM(amount) AS s FROM orders WHERE store_id = ? AND created_at >= ? AND created_at < ? AND status != 'refunded'").get(store.id, from, to);
    days.push({ t: from, sum: r.s || 0 });
  }
  return { sales: s.n || 0, gmv: round2(s.sum || 0), toDeliver, empty, unread: unreadTotal(store), productsTotal, days,
    recent: orders(store).list.slice(0, 5), balance: balance(store) };
}

// ---------- Журнал доступа продавца (заявка и входы в кабинет): IP, устройство, время ----------
db.exec(`
CREATE TABLE IF NOT EXISTS seller_access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  store_id TEXT,
  event TEXT NOT NULL,          -- apply | apply_failed | enter
  ip TEXT,
  user_agent TEXT,
  session TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS seller_access_user ON seller_access_log(user_id, created_at);
`);
export function logAccess(req, event, storeId = null) {
  const ip = String(req.ip || '').slice(0, 64);
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const sess = String(req.user?.sid || '').slice(0, 16);
  // вход в кабинет пишем один раз на сессию и IP за 6 часов, чтобы журнал не разрастался
  if (event === 'enter' && db.prepare('SELECT 1 FROM seller_access_log WHERE user_id = ? AND event = ? AND session = ? AND ip = ? AND created_at > ?')
    .get(req.user.id, event, sess, ip, now() - 6 * 3_600_000)) return;
  db.prepare('INSERT INTO seller_access_log (user_id, store_id, event, ip, user_agent, session, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(req.user.id, storeId, event, ip, ua, sess, now());
}
export const accessLog = (limit = 200) => db.prepare(`SELECT l.*, u.email, s.name AS store_name FROM seller_access_log l JOIN users u ON u.id = l.user_id
  LEFT JOIN stores s ON s.id = l.store_id ORDER BY l.id DESC LIMIT ?`).all(limit);
export const allStores = () => db.prepare(`SELECT s.*, u.email, (SELECT COUNT(*) FROM store_products p WHERE p.store_id = s.id AND p.status = 'active') AS active_products,
  (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id) AS orders_count FROM stores s JOIN users u ON u.id = s.owner_user_id ORDER BY s.created_at DESC`).all();
