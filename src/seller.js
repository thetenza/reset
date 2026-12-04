// Кабинет продавца (MVP 2, блоки 3–8 в объёме запуска): магазин, товары с параметрами и складом,
// заказы (AUTO / MANUAL automatic_manual и full_manual), чаты с тегами, скриптами и автосообщениями,
// баланс с удержанием 48 ч и заявки на вывод. Оплата пока не подключена: на предпросмотре покупка проходит сразу.
import fs from 'node:fs';
import { saveChatImage, CHAT_IMAGES_MAX } from './buyer.js';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, now, newId, tx, orderNo } from './db.js';
import { config } from './config.js';
import { setting } from './settings.js';
import { clientIp } from './ratelimit.js';
import { moneySum as adMoney, moneyRows as adRows, setBalanceFn } from './seller-ads.js';

export const FEE_PCT = Number(process.env.SELLER_FEE_PCT ?? 3);  // комиссия по умолчанию, % (товары 3%, услуги 10% — у категории)
export const HOLD_MS = 48 * 3_600_000;                             // удержание после доставки
export const SLA_MS = 24 * 3_600_000;                              // срок ручной выдачи
export const PAYOUT_MIN = 1000;
export const PAYOUT_MAX = 100000;
export const CASE_WRITE_MS = 24 * 3_600_000; // разбор 19: после закрытия спора сутки можно писать поддержке
export const KEYS_PER_UPLOAD = 2000;
const NEVER = 8.64e15;                                             // «ещё не доставлен» для удержания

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
  variants TEXT NOT NULL DEFAULT '[]',
  fields TEXT NOT NULL DEFAULT '[]',
  instruction TEXT,
  auto_message TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','archived')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS store_products_store ON store_products(store_id, status);
CREATE TABLE IF NOT EXISTS store_stock (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES store_products(id),
  variant TEXT,                              -- null = общий склад; иначе «paramId:variantId» (раздельное содержимое)
  value TEXT NOT NULL,
  order_id TEXT,
  created_at INTEGER NOT NULL,
  sold_at INTEGER
);
CREATE INDEX IF NOT EXISTS store_stock_free ON store_stock(product_id, sold_at);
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
-- 5.13.1.1: неизменяемая история цен
CREATE TABLE IF NOT EXISTS store_price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL,
  scope TEXT NOT NULL,                       -- base | default_configuration
  old_price REAL,
  new_price REAL NOT NULL,
  source TEXT NOT NULL,                      -- ui | bulk | system
  actor_id TEXT,
  changed_at INTEGER NOT NULL
);
-- 4.4.3: просмотры и переходы на оплату по дням (для дашборда)
CREATE TABLE IF NOT EXISTS store_product_stats (
  product_id TEXT NOT NULL,
  day INTEGER NOT NULL,                      -- начало суток по МСК, мс
  views INTEGER NOT NULL DEFAULT 0,
  checkouts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, day)
);
-- 7.8: теги-«тихие заметки» на покупателя (видны только продавцу)
CREATE TABLE IF NOT EXISTS store_tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'gray',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS store_buyer_tags (
  store_id TEXT NOT NULL,
  buyer_id TEXT NOT NULL,
  tag_id INTEGER NOT NULL,
  PRIMARY KEY (store_id, buyer_id, tag_id)
);
-- 7.12: автосообщения и очередь отправки с задержкой
CREATE TABLE IF NOT EXISTS store_automsgs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT NOT NULL,
  name TEXT NOT NULL,
  products TEXT,                             -- null = все товары, иначе JSON-массив id
  trigger TEXT NOT NULL,
  body TEXT NOT NULL,
  delay_mode TEXT NOT NULL DEFAULT 'now',    -- now | sec | min | hour
  delay_value INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS store_automsg_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  automsg_id INTEGER NOT NULL,
  order_id TEXT NOT NULL,
  send_at INTEGER NOT NULL,
  sent_at INTEGER,
  UNIQUE (automsg_id, order_id)
);
-- 7.15: скрипты (шаблоны ответов) по категориям
CREATE TABLE IF NOT EXISTS store_scripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Общие',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
-- 3.12: уведомления продавца (колокольчик и псевдо-чат «Уведомления»)
CREATE TABLE IF NOT EXISTS store_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT,
  order_id TEXT,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS store_events_store ON store_events(store_id, id);
`);
const addCol = (t, c, def) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
addCol('orders', 'store_id', 'TEXT');
addCol('orders', 'seller_seen_at', 'INTEGER');
addCol('orders', 'seller_opened_at', 'INTEGER'); // продавец открыл сам заказ: до этого в списке у заказа точка «новый»
addCol('orders', 'refund_amount', 'REAL');
addCol('orders', 'store_product_id', 'TEXT');
db.exec('CREATE INDEX IF NOT EXISTS orders_store ON orders(store_id, created_at)');
// разбор 20: без этих индексов «Пользователи» в админке открывались 3 секунды (счёт покупок по каждому пользователю)
db.exec('CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, paid_at)');
db.exec('CREATE INDEX IF NOT EXISTS orders_status ON orders(status)');
db.exec('CREATE INDEX IF NOT EXISTS orders_paid ON orders(paid_at)');
addCol('store_products', 'params', "TEXT NOT NULL DEFAULT '[]'");
addCol('store_products', 'i18n', "TEXT NOT NULL DEFAULT '{}'");
addCol('store_products', 'manual_mode', "TEXT NOT NULL DEFAULT 'automatic_manual'");
addCol('store_products', 'stock_mode', "TEXT NOT NULL DEFAULT 'unlimited'");
addCol('store_products', 'stock_limit', 'INTEGER');
addCol('store_products', 'low_stock_on', 'INTEGER NOT NULL DEFAULT 1');
addCol('store_products', 'low_stock_n', 'INTEGER NOT NULL DEFAULT 10');
addCol('store_products', 'pay_seller_pct', 'REAL NOT NULL DEFAULT 50'); // доля комиссии платёжной системы на продавце, 0–100% (остальное платит покупатель)
addCol('store_automsgs', 'time_rule', "TEXT NOT NULL DEFAULT 'any'"); // any | in (в указанные часы) | out (вне указанных часов); старые night/offhours
addCol('store_automsgs', 'work_from', "TEXT NOT NULL DEFAULT '10:00'"); // часы задаёт сам продавец (решение 30.11)
addCol('store_automsgs', 'work_to', "TEXT NOT NULL DEFAULT '19:00'");
addCol('store_automsgs', 'work_days', "TEXT NOT NULL DEFAULT '12345'"); // 1 = пн … 7 = вс
addCol('stores', 'notify', 'TEXT');
addCol('stores', 'limited_at', 'INTEGER'); // админка: продажи ограничены (товары видны, купить нельзя)
addCol('stores', 'closed_at', 'INTEGER');  // админка: магазин закрыт навсегда (status = blocked)
addCol('stores', 'logo', 'TEXT');           // логотип магазина (3.15): путь /uploads/…
addCol('store_products', 'link_url', 'TEXT'); // тип выдачи LINK (5.14): ссылка, которую покупатель получает после оплаты
addCol('store_products', 'hint_title', 'TEXT'); // подсказка-окно на странице товара («Как оформить…»)
addCol('store_products', 'hint_text', 'TEXT');
// Скидка продавца с таймером (решение Arthur 01.12): процент и время окончания; после окончания цена сама возвращается
addCol('store_products', 'discount_pct', 'INTEGER NOT NULL DEFAULT 0');
addCol('store_products', 'discount_until', 'INTEGER');
addCol('order_messages', 'kind', 'TEXT');           // 'auto' — автосообщение продавца
addCol('order_messages', 'images', 'TEXT');         // фото покупателя (кабинет покупателя)
addCol('order_messages', 'reply_to', 'INTEGER');
addCol('order_messages', 'quote', 'TEXT');
addCol('order_messages', 'deleted_body', 'TEXT');
addCol('order_messages', 'edited_at', 'INTEGER');
addCol('order_messages', 'edit_history', 'TEXT');  // прежние версии текста — для поддержки   // удалённое продавцом: текст виден только поддержке
addCol('order_reviews', 'seller_reply', 'TEXT');
addCol('order_reviews', 'seller_reply_at', 'INTEGER');
addCol('order_reviews', 'seller_reply_edits', 'INTEGER NOT NULL DEFAULT 0');
addCol('users', 'name', 'TEXT');

const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const clean = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => round2(Number(String(v ?? '').replace(',', '.').replace(/\s/g, '')) || 0);
export const net = (amount, pct = FEE_PCT) => round2(amount * (1 - pct / 100));
// Комиссия продажи (12.10): своя у магазина → у категории → у родительской категории → по умолчанию из настроек
// Уникальный код оплаты: свой для каждого заказа, из секрета сервера — подобрать соседний нельзя
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function payCode(orderId) {
  const h = crypto.createHmac('sha256', config.sessionSecret || 'reset-local').update(`pay:${orderId}`).digest();
  const c = [...h.subarray(0, 12)].map((b) => CODE_ABC[b % 32]).join('');
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`;
}
export function feeFor(store, categoryId) {
  if (store?.fee_pct != null) return store.fee_pct;
  const c = categoryId ? db.prepare('SELECT fee_pct, parent_id FROM categories WHERE id = ?').get(categoryId) : null;
  if (c?.fee_pct != null) return c.fee_pct;
  const parent = c?.parent_id ? db.prepare('SELECT fee_pct FROM categories WHERE id = ?').get(c.parent_id) : null;
  if (parent?.fee_pct != null) return parent.fee_pct;
  return FEE_PCT; // общая настройка seller_fee_pct убрана (разбор 11.50): комиссия задаётся у категории
}
const MSK = 3 * 3_600_000;
export const dayStart = (t) => Math.floor((t + MSK) / 86_400_000) * 86_400_000 - MSK;

export const DELIVERY = { auto: 'Автоматическая', manual: 'Ручная', link: 'По ссылке' };
export const MANUAL_MODE = { automatic_manual: 'Автоподтверждение доставки', full_manual: 'Полностью ручная доставка' };
// Модерация (5.17, мягкий режим): товар продаётся сразу, модератор может снять его с причиной
addCol('store_products', 'mod_status', 'TEXT');   // blocked — снят модератором; review — исправлен, ждёт проверки
addCol('store_products', 'mod_reason', 'TEXT');
addCol('store_products', 'mod_note', 'TEXT');
addCol('store_products', 'mod_at', 'INTEGER');
// разбор 22: у каждой причины — пункт «Правил для продавцов» (src/rules.js), продавец видит номер и понимает, что исправить
export const MOD_RULE = { forbidden: '3.1', contacts: '4.1', mismatch: '2.1', category: '2.2', price: '2.3', image: '2.4', drugs: '3.1', weapons: '3.2', docs: '3.3', fraud: '4.2', stolen: '3.4', cheats: '3.5', malware: '3.6', copyright: '3.7', violence: '3.8', duplicate: '2.5' };
const MOD_BASE = { forbidden: 'Товар запрещён правилами площадки', contacts: 'Контакты или ссылки на сторонние сайты', mismatch: 'Описание не соответствует товару',
  category: 'Неверная категория', price: 'Цена или условия вводят в заблуждение', image: 'Картинка нарушает правила',
  drugs: 'Наркотики и запрещённые вещества', weapons: 'Оружие и опасные предметы', docs: 'Документы и подделки', fraud: 'Мошенничество, обман покупателей', stolen: 'Краденые аккаунты, ключи или карты',
  cheats: 'Читы и программы для взлома', malware: 'Вирусы, стилеры, фишинг', copyright: 'Нарушение авторских прав', violence: 'Сцены насилия или материалы 18+', duplicate: 'Дубликат товара', other: 'Другое' };
const ruleKey = (k) => (MOD_RULE[k] || '9.9').split('.').map((n) => n.padStart(3, '0')).join('.');
export const MOD_REASONS = Object.fromEntries(Object.entries(MOD_BASE).sort(([a], [b]) => ruleKey(a).localeCompare(ruleKey(b))).map(([k, t]) => [k, MOD_RULE[k] ? `${t} (п. ${MOD_RULE[k]} Правил для продавцов)` : t]));
export const MOD_STATUS = { blocked: { label: 'Отклонён', tone: 'red' }, review: { label: 'На проверке', tone: 'blue' } };
export function moderate(productId, action, reason, note) {
  const p = db.prepare('SELECT * FROM store_products WHERE id = ?').get(String(productId || ''));
  if (!p) return { ok: false };
  if (action === 'block') {
    const why = MOD_REASONS[reason] ? reason : 'other';
    db.prepare("UPDATE store_products SET mod_status = 'blocked', mod_reason = ?, mod_note = ?, mod_at = ?, status = CASE WHEN status = 'active' THEN 'paused' ELSE status END WHERE id = ?")
      .run(why, clean(note, 300) || null, now(), p.id);
    event(p.store_id, 'product', 'Товар снят модератором', `«${p.title}»: ${MOD_REASONS[why]}${note ? `. ${clean(note, 140)}` : ''}`);
  } else if (action === 'approve') {
    db.prepare("UPDATE store_products SET mod_status = NULL, mod_reason = NULL, mod_note = NULL, mod_at = ?, status = CASE WHEN mod_status = 'review' AND status = 'paused' THEN 'active' ELSE status END WHERE id = ?").run(now(), p.id);
    if (p.mod_status) event(p.store_id, 'product', 'Товар прошёл проверку', `«${p.title}» снова в продаже`);
  }
  return { ok: true };
}
export const moderationQueue = () => db.prepare(`SELECT p.id, p.title, p.slug, p.status, p.mod_status, p.mod_reason, p.mod_note, p.updated_at, s.name AS store_name
  FROM store_products p JOIN stores s ON s.id = p.store_id WHERE p.status IN ('active','paused') OR p.mod_status IS NOT NULL ORDER BY (p.mod_status = 'review') DESC, p.updated_at DESC LIMIT 60`).all();
// Возвраты (30.11, Arthur): деньги сразу списываются с баланса продавца и уходят покупателю, без заморозки
db.exec(`CREATE TABLE IF NOT EXISTS store_refunds (id INTEGER PRIMARY KEY AUTOINCREMENT, store_id TEXT NOT NULL, order_id TEXT NOT NULL, amount REAL NOT NULL, note TEXT, created_at INTEGER NOT NULL)`);
addCol('orders', 'refund_sent_at', 'INTEGER');
addCol('store_refunds', 'from_pending', 'INTEGER NOT NULL DEFAULT 0'); // 1 — списано из ещё не зачисленной выручки
const refundSum = (storeId) => db.prepare('SELECT SUM(amount) AS s FROM store_refunds WHERE store_id = ? AND from_pending = 0').get(storeId).s || 0;
const refundRows = (storeId, a, b) => db.prepare('SELECT * FROM store_refunds WHERE store_id = ? AND created_at >= ? AND created_at < ? ORDER BY id DESC LIMIT 300').all(storeId, a, b);
export const PSTATUS = { active: 'В продаже', paused: 'Приостановлено', draft: 'Черновик', archived: 'Архив' };
export const PARAM_TYPES = { select: 'Выпадающий список', radio: 'Радиокнопки', checkbox: 'Чекбоксы', input: 'Текстовое поле', textarea: 'Многострочное поле', number: 'Число', qty: 'Калькулятор: плачу ↔ получу' };
// Пример инструкции — шаги, что покупателю делать с товаром. Срок выдачи и «Помощь с товаром» RESET показывает сам
export const DEFAULT_INSTRUCTION = {
  auto: '1. Скопируйте ключ из блока «Ваш товар».\n2. Откройте магазин платформы и найдите «Активировать код».\n3. Вставьте ключ и подтвердите.\nКлюч не подошёл? Напишите в чат заказа.',
  link: '1. Откройте ссылку из блока «Ваш товар».\n2. Следуйте шагам на открывшейся странице.\n3. Если ссылка не открывается, напишите продавцу в чат заказа.',
  manual: '1. Напишите в чат заказа данные, которые нужны для выполнения (например, логин).\n2. Не меняйте пароль и не заходите в аккаунт, пока продавец работает.\n3. Когда продавец напишет «Готово», проверьте результат.',
};
export const TAG_COLORS = { gray: '#8a8f98', blue: '#2f6fe0', sky: '#2bb3e6', teal: '#14a39a', green: '#1f9d55', lime: '#7cb518', yellow: '#e0b100', orange: '#ff6a13', red: '#e03a3a', pink: '#e64a9a', violet: '#7c5cff', graphite: '#2b2b30' };
export const TRIGGERS = { new_order: 'Пришёл новый заказ', first_message: 'Покупатель написал впервые', delivered: 'Заказ доставлен', review: 'Оставлен отзыв' };

// ---------- Магазин ----------
// Отпуск сам выключается после даты окончания
export const storeOf = (userId) => { if (!userId) return null; return db.prepare('SELECT * FROM stores WHERE owner_user_id = ?').get(userId) || null; };
export const storeBySlug = (slug) => db.prepare("SELECT * FROM stores WHERE slug = ? AND status = 'active'").get(String(slug || '')) || null;
const storeById = (id) => db.prepare('SELECT * FROM stores WHERE id = ?').get(id);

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
const NAME_ERR = 'Название: от 3 до 40 символов — буквы, цифры, пробел, точка, дефис.';
export function createStore(userId, body) {
  if (storeOf(userId)) return { ok: true, store: storeOf(userId) };
  const name = clean(body.name, 40);
  if (!NAME_RE.test(name)) return { ok: false, error: NAME_ERR };
  if (db.prepare('SELECT 1 FROM stores WHERE lower(name) = lower(?)').get(name)) return { ok: false, error: 'Магазин с таким названием уже есть. Попробуйте другое.' };
  if (!body.agree) return { ok: false, error: 'Нужно согласиться с правилами площадки.' };
  const id = newId('str');
  tx(() => {
    db.prepare('INSERT INTO stores (id, owner_user_id, name, slug, about, created_at) VALUES (?,?,?,?,?,?)')
      .run(id, userId, name, uniqueSlug('stores', translit(name) || 'shop'), clean(body.about, 500) || null, now());
    // стартовые автосообщение и скрипты, чтобы было с чего начать
    db.prepare("INSERT INTO store_automsgs (store_id, name, products, trigger, body, delay_mode, delay_value, enabled, sort, created_at) VALUES (?, 'Спасибо за покупку', NULL, 'new_order', ?, 'now', 0, 1, 0, ?)")
      .run(id, 'Спасибо за покупку! Товар и инструкция — на странице заказа, в блоке «Ваш товар». Если что-то не получится, напишите сюда.', now());
    const sc = db.prepare('INSERT INTO store_scripts (store_id, category, title, body, sort, created_at) VALUES (?,?,?,?,?,?)');
    sc.run(id, 'Общие', 'Приветствие', 'Здравствуйте, {buyer_nick}! Спасибо за заказ {order_id}. Сейчас всё проверю.', 0, now());
    sc.run(id, 'Общие', 'Где ключ', 'Ключ находится на странице заказа в блоке «Ваш товар». Нажмите на значок глаза, чтобы его увидеть.', 1, now());
    sc.run(id, 'Общие', 'Готово', 'Всё готово, проверьте, пожалуйста. Будем рады отзыву!', 2, now());
  });
  return { ok: true, store: storeOf(userId) };
}

// Логотип магазина (3.15): квадрат до 256 px, сжимается в браузере; null — убрать
export function setStoreLogo(store, dataUrl) {
  if (!dataUrl) { db.prepare('UPDATE stores SET logo = NULL WHERE id = ?').run(store.id); return { ok: true, logo: null }; }
  const file = saveImage(dataUrl);
  if (!file) return { ok: false, error: 'Нужна картинка JPG, PNG или WebP до 1,5 МБ.' };
  db.prepare('UPDATE stores SET logo = ? WHERE id = ?').run(file, store.id);
  return { ok: true, logo: file };
}
export function updateStore(store, body) {
  const name = clean(body.name, 40);
  if (!NAME_RE.test(name)) return { ok: false, error: NAME_ERR };
  if (db.prepare('SELECT 1 FROM stores WHERE lower(name) = lower(?) AND id != ?').get(name, store.id)) return { ok: false, error: 'Магазин с таким названием уже есть.' };
  db.prepare('UPDATE stores SET name = ?, about = ? WHERE id = ?').run(name, clean(body.about, 120) || null, store.id);
  return { ok: true };
}
export function updateSellerProfile(userId, body) {
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(clean(body.name, 60) || null, userId);
  return { ok: true };
}

// ---------- Уведомления ----------
export const NOTIFY = { order: 'Новые заказы', dispute: 'Споры', refund: 'Возвраты', review: 'Отзывы', stock: 'Остатки товаров', support: 'Ответы поддержки', finance: 'Выводы средств', credit: 'Зачисления на баланс' };
const NOTIFY_DEF = { order: 1, dispute: 1, refund: 1, review: 1, stock: 1, support: 1, finance: 1, credit: 0, push: 1, sound: 1, all: 1, badges: 1 };
// all — общий выключатель (ответы поддержки приходят всё равно); badges — счётчики на вкладках «Заказы» и «Чаты» в меню (решение 30.11)
export const NOTIFY_MAIN = { all: 'Уведомления', badges: 'Счётчики на вкладках «Заказы» и «Чаты»' };
export const NOTIFY_FMT = { push: 'Всплывающие уведомления', sound: 'Звук' };
export const notifyPrefs = (store) => ({ ...NOTIFY_DEF, ...parse(store?.notify, {}) });
export function setNotify(store, body) {
  const prefs = Object.fromEntries([...Object.keys(NOTIFY), ...Object.keys(NOTIFY_FMT), ...Object.keys(NOTIFY_MAIN)].map((k) => [k, body[`n_${k}`] ? 1 : 0]));
  db.prepare('UPDATE stores SET notify = ? WHERE id = ?').run(JSON.stringify(prefs), store.id);
  return { ok: true };
}
export function event(storeId, kind, title, text = null, orderId = null) {
  const key = kind === 'product' ? 'stock' : kind;
  const st = db.prepare('SELECT notify FROM stores WHERE id = ?').get(storeId);
  const pr = notifyPrefs(st);
  if (pr[key] === 0 || (pr.all === 0 && key !== 'support')) return;
  db.prepare('INSERT INTO store_events (store_id, kind, title, text, order_id, created_at) VALUES (?,?,?,?,?,?)').run(storeId, kind, title, text, orderId, now());
}
export const events = (store, limit = 50, kind = '') => (kind ? db.prepare('SELECT * FROM store_events WHERE store_id = ? AND kind IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT ?').all(store.id, JSON.stringify(kind === 'stock' ? ['stock', 'product'] : kind === 'finance' ? ['finance', 'credit'] : [kind]), limit)
  : db.prepare('SELECT * FROM store_events WHERE store_id = ? ORDER BY id DESC LIMIT ?').all(store.id, limit));
// Живые уведомления (3.12.1): новые события и сообщения покупателей после курсоров
// Тестовые уведомления только на предпросмотре (Render), чтобы проверять вид и анимацию. Перед запуском — LAUNCH-TODO.
const testAt = new Map();
const TEST_PUSH = [['order', 'Новый заказ', 'GTA VI ключ PlayStation 5, Турция · 4 990 ₽'], ['chat', 'Сообщение', 'Здравствуйте! Ключ пришёл, спасибо'], ['finance', 'Вывод отправлен', '5 000 ₽ отправлены на карту Антон (**** 5566)'], ['review', 'Новый отзыв', '5 ★ «Всё быстро, рекомендую»'], ['dispute', 'Спор', 'Покупатель открыл спор по заказу'], ['stock', 'Склад', 'Ключей осталось меньше 10']];
function testPush(store) {
  if (!(config.isPreview || config.demo)) return;
  const t = testAt.get(store.id) || 0; if (Date.now() - t < 30_000) return;
  // разбор 27: у тестового уведомления тоже есть настоящий заказ магазина — клик ведёт в его чат, как у боевых
  if (t) { const [k, title, text] = TEST_PUSH[Math.floor(Math.random() * TEST_PUSH.length)];
    const oid = ['order', 'chat', 'dispute', 'review'].includes(k) ? db.prepare("SELECT id FROM orders WHERE store_id = ? AND status IN ('paid','delivered','completed','dispute') ORDER BY RANDOM() LIMIT 1").get(store.id)?.id || null : null;
    event(store.id, k, title, text, oid); }
  testAt.set(store.id, Date.now());
}
// разбор 21: уведомление без заказа ведёт туда, о чём оно (вывод — в выводы, склад — в товары)
const EV_LINK = { finance: '/seller/finance?mode=payouts', credit: '/seller/finance', stock: '/seller/products', product: '/seller/products' };
export function live(store, evAfter, msgAfter) {
  testPush(store); // разбор 03.12: на предпросмотре — тестовое уведомление раз в 30 с
  const maxEv = db.prepare('SELECT MAX(id) AS id FROM store_events WHERE store_id = ?').get(store.id).id || 0;
  const maxMsg = db.prepare("SELECT MAX(m.id) AS id FROM order_messages m JOIN orders o ON o.id = m.order_id WHERE o.store_id = ? AND m.sender = 'buyer'").get(store.id).id || 0;
  const fresh = evAfter != null && msgAfter != null;
  const ev = fresh ? db.prepare('SELECT id, kind, title, text, order_id, created_at FROM store_events WHERE store_id = ? AND id > ? ORDER BY id LIMIT 5').all(store.id, Number(evAfter) || 0) : [];
  const msgs = fresh ? db.prepare(`SELECT m.id, m.order_id, m.body, m.images, m.created_at FROM order_messages m JOIN orders o ON o.id = m.order_id
    WHERE o.store_id = ? AND m.sender = 'buyer' AND m.id > ? ORDER BY m.id LIMIT 5`).all(store.id, Number(msgAfter) || 0) : [];
  const prefs = notifyPrefs(store);
  const on = prefs.all !== 0; const badges = on && prefs.badges !== 0;
  return { ev: maxEv, msg: maxMsg, push: on ? prefs.push : 0, sound: on ? prefs.sound : 0,
    items: [...ev.map((e) => ({ kind: e.kind, title: e.title, text: e.text || '', no: e.order_id ? orderNo(e.order_id) : null, link: e.order_id ? `/seller/chats/${e.order_id}` : EV_LINK[e.kind] || '/seller/chats/notifications', at: e.created_at })),
      ...msgs.map((m) => ({ kind: 'chat', order: m.order_id, title: 'Сообщение', no: orderNo(m.order_id), text: m.body || (m.images ? 'Фото' : ''), link: `/seller/chats/${m.order_id}`, at: m.created_at }))],
    counts: { orders: badges ? newOrders(store) : 0, chats: badges ? unreadTotal(store) : 0, events: unreadEvents(store) } };
}
export const unreadEvents = (store) => db.prepare('SELECT COUNT(*) AS n FROM store_events WHERE store_id = ? AND read_at IS NULL').get(store.id).n;
export const readAllEvents = (store) => db.prepare('UPDATE store_events SET read_at = ? WHERE store_id = ? AND read_at IS NULL').run(now(), store.id);

// ---------- Картинки товаров ----------
export const uploadsDir = path.join(path.dirname(config.dbPath), 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
function saveImage(dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 1_500_000) return null;
  const name = `${crypto.randomBytes(12).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(uploadsDir, name), buf);
  return `/u/${name}`;
}

// ---------- Параметры и цена (5.13) ----------
const PID = () => crypto.randomBytes(4).toString('hex');
const okId = (v) => typeof v === 'string' && /^[a-z0-9]{1,12}$/i.test(v);
// Старые товары: варианты и поля → параметры
function legacyParams(r) {
  const out = [];
  const v = parse(r.variants, []); const f = parse(r.fields, []);
  if (v.length) out.push({ id: 'v', type: 'radio', name: 'Вариант', required: true, split: true, variants: v.map((x, i) => ({ id: String(i), name: x.name, default: i === 0, sign: x.delta < 0 ? '-' : '+', mode: 'sum', value: Math.abs(x.delta) })) });
  f.forEach((x, i) => out.push({ id: `f${i}`, type: 'input', name: x.label, required: x.required, variants: [] }));
  return out;
}
export function cleanParams(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list.slice(0, 20).map((p) => {
    const type = PARAM_TYPES[p?.type] ? p.type : 'radio';
    const choice = ['select', 'radio', 'checkbox'].includes(type);
    let variants = choice ? (Array.isArray(p.variants) ? p.variants : []).slice(0, 50).map((v) => ({
      id: okId(v?.id) ? v.id : PID(), name: clean(v?.name, 80), default: Boolean(v?.default),
      sign: v?.sign === '-' ? '-' : '+', mode: v?.mode === 'pct' ? 'pct' : 'sum', value: Math.abs(num(v?.value)),
      instruction: clean(v?.instruction, 5000) || null,
    })).filter((v) => v.name) : [];
    if (choice && type !== 'checkbox' && variants.length && variants.filter((v) => v.default).length !== 1) {
      const first = variants.findIndex((v) => v.default); variants = variants.map((v, i) => ({ ...v, default: i === (first < 0 ? 0 : first) }));
    }
    if (type === 'qty') {
      const rate = Math.round(Math.abs(num(p?.rate)) * 10000) / 10000; const step = Math.abs(num(p?.step)) || 1;
      const min = Math.max(step, Math.abs(num(p?.min)) || step); const max = Math.max(min, Math.abs(num(p?.max)) || min * 1000);
      const presets = [].concat(p?.presets ?? []).map((x) => Math.round(Math.abs(num(x)))).filter((x) => x > 0).slice(0, 6);
      return { id: okId(p?.id) ? p.id : PID(), type, name: clean(p?.name, 60) || 'Количество', required: true, hide_price: false, split: false, placeholder: null, variants: [],
        unit: clean(p?.unit, 30) || 'шт.', rate, min, max, step, presets };
    }
    return { id: okId(p?.id) ? p.id : PID(), type, name: clean(p?.name, 60), required: Boolean(p?.required), hide_price: Boolean(p?.hide_price),
      split: Boolean(p?.split) && (type === 'radio' || type === 'select'), placeholder: choice ? null : clean(p?.placeholder, 120) || null, variants };
  }).filter((p) => p.name && (!['select', 'radio', 'checkbox'].includes(p.type) || p.variants.length) && (p.type !== 'qty' || p.rate > 0))
    .filter((p, i, a) => p.type !== 'qty' || a.findIndex((x) => x.type === 'qty') === i);
}
const delta = (base, v) => (v.sign === '-' ? -1 : 1) * (v.mode === 'pct' ? base * v.value / 100 : v.value);
// selection: { paramId: variantId | [variantIds] | text }
export const calcParam = (p) => (p.params || []).find((x) => x.type === 'qty') || null;
const baseFor = (p, selection) => { const c = calcParam(p); if (!c) return p.price; const q = selection && Number(selection[c.id]) > 0 ? Number(selection[c.id]) : c.min; return round2(q * c.rate); };
// Действующая скидка, %: 0, если не задана или время вышло
export const discountOf = (p, at = Date.now()) => (p.discount_pct > 0 && p.discount_until > at ? p.discount_pct : 0);
const applyDiscount = (p, sum) => { const d = discountOf(p); return d ? round2(sum * (100 - d) / 100) : sum; };
export function priceFor(p, selection = null) { return applyDiscount(p, fullPriceFor(p, selection)); }
export function fullPriceFor(p, selection = null) {
  const base = baseFor(p, selection);
  let sum = base;
  for (const prm of p.params) {
    if (!['select', 'radio', 'checkbox'].includes(prm.type)) continue;
    const chosen = selection ? [].concat(selection[prm.id] ?? []) : prm.variants.filter((v) => v.default).map((v) => v.id);
    prm.variants.filter((v) => chosen.includes(v.id)).forEach((v) => { sum += delta(base, v); });
  }
  return round2(sum);
}
export const minPrice = (p) => {
  let sum = baseFor(p, null);
  for (const prm of p.params) {
    if (!['select', 'radio', 'checkbox'].includes(prm.type)) continue;
    const ds = prm.variants.map((v) => delta(p.price, v));
    if (prm.type === 'checkbox') sum += ds.filter((d) => d < 0).reduce((a, b) => a + b, 0);
    else if (ds.length) sum += Math.min(...ds);
  }
  return applyDiscount(p, round2(sum));
};
const splitParam = (p) => p.params.find((x) => x.split);
export const variantKey = (prm, v) => `${prm.id}:${v.id}`;

// ---------- Товары ----------
const toProduct = (r) => {
  if (!r) return r;
  const params = parse(r.params, []);
  return { ...r, delivery_type: r.link_url && r.delivery_type === 'auto' ? 'link' : r.delivery_type, params: params.length ? params : legacyParams(r), i18n: parse(r.i18n, {}) };
};

export function stockStats(productId, variant) {
  const r = variant === undefined
    ? db.prepare('SELECT COUNT(*) AS total, SUM(sold_at IS NULL) AS free FROM store_stock WHERE product_id = ?').get(productId)
    : db.prepare('SELECT COUNT(*) AS total, SUM(sold_at IS NULL) AS free FROM store_stock WHERE product_id = ? AND variant IS ?').get(productId, variant);
  const total = r.total || 0; const free = r.free || 0;
  return { total, free, sold: total - free };
}
const salesCount = (productId) => db.prepare("SELECT COUNT(*) AS n FROM orders WHERE store_product_id = ? AND status NOT IN ('refunded')").get(productId).n;
// Остаток для списка и фильтров: число, null = безлимит
export function stockLeft(p, stock = stockStats(p.id)) {
  if (p.delivery_type === 'auto') return stock.free;
  return p.stock_mode === 'limited' ? Math.max(0, p.stock_limit ?? 0) : null;
}

const SORTS = { price: 'price', sales: 'sales', stock: 'stock', created: 'created_at', title: 'title' };
// Категории, в которых у магазина есть товары: фильтр в списке показывает только их.
export const storeCategoryIds = (storeId) => new Set(db.prepare('SELECT DISTINCT category_id AS c FROM store_products WHERE store_id = ? AND category_id IS NOT NULL').all(storeId).map((r) => r.c));

export function products(storeId, q = {}) {
  const all = db.prepare('SELECT * FROM store_products WHERE store_id = ?').all(storeId).map(toProduct).map((p) => {
    const stock = stockStats(p.id);
    return { ...p, stock, left: stockLeft(p, stock), sales: salesCount(p.id), from: minPrice(p) };
  });
  const counts = { active: 0, paused: 0, draft: 0, archived: 0 };
  all.forEach((p) => { counts[p.status] += 1; });
  const tab = PSTATUS[q.tab] ? q.tab : 'active';
  let list = all.filter((p) => p.status === tab);
  if (q.type) list = list.filter((p) => p.delivery_type === q.type);
  if (q.cat) list = list.filter((p) => p.category_id === q.cat);
  const s = String(q.q || '').trim().toLowerCase();
  if (s) list = list.filter((p) => p.title.toLowerCase().includes(s) || p.id.toLowerCase().startsWith(s) || p.id.slice(3).toLowerCase().startsWith(s));
  if (q.pmin) list = list.filter((p) => p.from >= Number(q.pmin));
  if (q.pmax) list = list.filter((p) => p.from <= Number(q.pmax));
  const n = Number(q.sv);
  const st = {
    in: (p) => p.left === null || p.left > 0, out: (p) => p.left === 0, inf: (p) => p.left === null,
    eq: (p) => p.left !== null && p.left === n, gt: (p) => p.left === null || p.left > n, ge: (p) => p.left === null || p.left >= n,
    lt: (p) => p.left !== null && p.left < n, le: (p) => p.left !== null && p.left <= n,
  }[q.stock];
  if (st && (!['eq', 'gt', 'ge', 'lt', 'le'].includes(q.stock) || q.sv !== '')) list = list.filter(st);
  const key = SORTS[q.sort];
  if (key) {
    const dir = q.dir === 'desc' ? -1 : 1;
    const val = (p) => (key === 'stock' ? (p.left === null ? Infinity : p.left) : key === 'price' ? p.from : p[key]);
    list.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * dir);
  } else list.sort((a, b) => b.created_at - a.created_at);
  const size = [10, 20, 50, 100].includes(Number(q.size)) ? Number(q.size) : (q.view === 'cards' ? 10 : 20);
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(pages, Math.max(1, Number(q.page) || 1));
  return { list: list.slice((page - 1) * size, page * size), total: list.length, counts, page, pages, size, tab };
}
export const productOptions = (storeId) => db.prepare("SELECT id, title, status, category_id FROM store_products WHERE store_id = ? AND status != 'archived' ORDER BY status = 'draft', title").all(storeId);

export function productFor(store, id) {
  const p = toProduct(db.prepare('SELECT * FROM store_products WHERE id = ?').get(String(id || '')));
  if (!p) return { error: 404 };
  if (p.store_id !== store.id) return { error: 403 };
  const free = db.prepare('SELECT id, variant, value, created_at FROM store_stock WHERE product_id = ? AND sold_at IS NULL ORDER BY id DESC LIMIT 300').all(p.id);
  const sp = splitParam(p);
  const byVariant = sp ? Object.fromEntries(sp.variants.map((v) => [variantKey(sp, v), stockStats(p.id, variantKey(sp, v))])) : {};
  const history = db.prepare('SELECT * FROM store_price_history WHERE product_id = ? ORDER BY id DESC LIMIT 20').all(p.id);
  return { product: { ...p, stock: stockStats(p.id), byVariant, sales: salesCount(p.id), freeKeys: free, history, from: minPrice(p) } };
}

const CONTACT_RE = /(\+?\d[\d\s()-]{8,}\d)|([\w.+-]+@[\w-]+\.[\w.]+)|(t\.me\/|telegram\.me\/|wa\.me\/)/i;
export function missing(p) {
  const m = [];
  if (!p.title || p.title.length < 3) m.push('название');
  if (!p.category_id) m.push('категория');
  if (!p.description) m.push('описание');
  if (!(p.price >= 10)) m.push('цена от 10 ₽');
  if (p.description && CONTACT_RE.test(p.description)) m.push('описание без контактов (телефон, почта, Telegram)');
  if (p.params?.length && priceFor(p) < 10) m.push('цена базовой конфигурации от 10 ₽');
  const sp = p.params && splitParam(p);
  if (sp && p.delivery_type === 'manual' && sp.variants.some((v) => !v.instruction)) m.push('инструкция для каждого варианта');
  if (p.delivery_type === 'link' && !p.link_url) m.push('ссылка для выдачи (https://…)');
  return m;
}

function readForm(body) {
  const i18n = {};
  for (const l of ['en', 'de']) {
    const t = clean(body[`title_${l}`], 100); const d = clean(body[`description_${l}`], 3000); const ins = clean(body[`instruction_${l}`], 1000);
    if (t || d || ins) i18n[l] = { title: t, description: d, instruction: ins };
  }
  return {
    title: clean(body.title, 100),
    category_id: clean(body.category_id, 40) || null,
    description: clean(body.description, 3000),
    hint_title: clean(body.hint_title, 60), hint_text: clean(body.hint_text, 5000), // подсказка-окно на странице товара
    discount_pct: Math.max(0, Math.min(90, Math.round(num(body.discount_pct)))),
    discount_until: (() => { const v = String(body.discount_until || ''); if (/^\d{12,14}$/.test(v)) return Number(v); const t = Date.parse(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) ? `${v}:00+03:00` : v); return Number.isFinite(t) ? t : null; })(), // время по Москве из поля datetime-local
    delivery_type: ['manual', 'link'].includes(body.delivery_type) ? body.delivery_type : 'auto',
    link_url: /^https:\/\/[^\s"'<>]{4,500}$/i.test(clean(body.link_url, 500)) ? clean(body.link_url, 500) : '', // 5.14 LINK: только https
    manual_mode: body.manual_mode === 'full_manual' ? 'full_manual' : 'automatic_manual',
    price: num(body.price),
    params: cleanParams(parse(body.params_json, [])),
    ...(() => { const c = cleanParams(parse(body.params_json, [])).find((x) => x.type === 'qty'); return c ? { price: round2(c.min * c.rate) } : {}; })(),
    stock_mode: body.stock_mode === 'limited' ? 'limited' : 'unlimited',
    stock_limit: Math.max(0, Math.floor(num(body.stock_limit))),
    low_stock_on: body.low_stock_on ? 1 : 0,
    low_stock_n: Math.max(1, Math.min(100000, Math.floor(num(body.low_stock_n)) || 10)),
    pay_seller_pct: Math.max(0, Math.min(100, Math.round(num(body.pay_seller_pct) * 100) / 100 || 0)),
    instruction: clean(body.instruction, 1000),
    i18n,
  };
}

function priceHistory(pid, oldP, newP, actor, source = 'ui') {
  const t = now();
  if (oldP && oldP.price !== newP.price) db.prepare("INSERT INTO store_price_history (product_id, scope, old_price, new_price, source, actor_id, changed_at) VALUES (?, 'base', ?, ?, ?, ?, ?)").run(pid, oldP.price, newP.price, source, actor, t);
  const oldD = oldP ? priceFor(oldP) : null; const newD = priceFor(newP);
  if (!oldP || oldD !== newD) db.prepare("INSERT INTO store_price_history (product_id, scope, old_price, new_price, source, actor_id, changed_at) VALUES (?, 'default_configuration', ?, ?, ?, ?, ?)").run(pid, oldD, newD, source, actor, t);
}

// action: publish | save | draft | autosave
export function saveProduct(store, id, body, actor) {
  const f = readForm(body);
  let existing = null;
  if (id) {
    const r = productFor(store, id);
    if (r.error) return { ok: false, error: r.error };
    existing = r.product;
  }
  const clearImg = body.image_data === 'clear'; // продавец нажал × у обложки
  const image = body.image_data && !clearImg ? saveImage(body.image_data) : null;
  const imageError = body.image_data && !clearImg && !image ? 'Картинка не подошла: нужен JPG, PNG или WebP до 1,5 МБ.' : null;
  const m = missing(f);
  const action = ['publish', 'save', 'draft', 'autosave'].includes(body.action) ? body.action : 'save';
  let status = existing?.status ?? 'draft';
  if (action === 'draft') status = 'draft';
  if (action === 'publish' && !m.length) status = 'active';
  if (status === 'active' && m.length) status = 'draft'; // неполный товар не может продаваться
  const fixed = existing?.mod_status === 'blocked' && action !== 'autosave' && action !== 'draft';
  if (existing?.mod_status && status === 'active') status = 'paused'; // снятый товар вернётся в продажу после проверки
  // LINK хранится как auto + link_url (в старой схеме CHECK разрешает только auto/manual)
  const vals = [f.title || 'Новый товар', f.category_id, f.description || null, f.delivery_type === 'link' ? 'auto' : f.delivery_type, f.price, JSON.stringify(f.params), f.instruction || null, status, now(),
    f.manual_mode, f.stock_mode, f.stock_limit, f.low_stock_on, f.low_stock_n, JSON.stringify(f.i18n)];
  let pid = existing?.id;
  tx(() => {
    if (existing) {
      db.prepare(`UPDATE store_products SET title=?, category_id=?, description=?, delivery_type=?, price=?, params=?, instruction=?, status=?, updated_at=?,
        manual_mode=?, stock_mode=?, stock_limit=?, low_stock_on=?, low_stock_n=?, i18n=? ${image ? ', image = ?' : clearImg ? ', image = NULL' : ''} WHERE id = ?`).run(...vals, ...(image ? [image] : []), existing.id);
    } else {
      pid = newId('sp');
      db.prepare(`INSERT INTO store_products (title, category_id, description, delivery_type, price, params, instruction, status, updated_at, manual_mode, stock_mode, stock_limit,
        low_stock_on, low_stock_n, i18n, id, store_id, slug, image, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(...vals, pid, store.id, uniqueSlug('store_products', `s-${translit(f.title) || 'tovar'}`), image, now());
    }
    db.prepare('UPDATE store_products SET pay_seller_pct = ? WHERE id = ?').run(f.pay_seller_pct, pid);
    priceHistory(pid, existing, f, actor);
    if (fixed) db.prepare("UPDATE store_products SET mod_status = 'review', mod_at = ? WHERE id = ?").run(now(), pid);
  });
  db.prepare('UPDATE store_products SET discount_pct = ?, discount_until = ? WHERE id = ?').run(f.discount_pct && f.discount_until ? f.discount_pct : 0, f.discount_pct && f.discount_until ? f.discount_until : null, pid);
  db.prepare('UPDATE store_products SET link_url = ?, hint_title = ?, hint_text = ? WHERE id = ?').run(f.delivery_type === 'link' ? f.link_url || null : null, f.hint_title && f.hint_text ? f.hint_title : null, f.hint_title && f.hint_text ? f.hint_text : null, pid);
  if (body.keys && f.delivery_type === 'auto') addStock(store, pid, body.keys, body.keys_variant);
  return { ok: true, id: pid, status, published: action === 'publish' && !m.length && status === 'active', review: fixed || existing?.mod_status === 'review', missing: action === 'publish' ? m : [], imageError, savedAt: now() };
}

// Действия над товаром (5.9) и массовые (5.10): ответ с причиной пропуска
const STATUS_ACTIONS = { pause: 'paused', resume: 'active', archive: 'archived', draft: 'draft', restore: 'draft' };
function applyAction(store, id, action, actor) {
  const r = productFor(store, id);
  if (r.error) return { result: 'error', reason: r.error === 404 ? 'товар не найден' : 'нет прав' };
  const p = r.product;
  if (action === 'delete') {
    if (p.sales) return { result: 'skip', reason: 'есть заказы — перенесите в архив', title: p.title };
    tx(() => { db.prepare('DELETE FROM store_stock WHERE product_id = ?').run(p.id); db.prepare('DELETE FROM store_products WHERE id = ?').run(p.id); });
    return { result: 'ok', title: p.title };
  }
  if (action === 'duplicate') {
    const nid = newId('sp');
    db.prepare(`INSERT INTO store_products (id, store_id, slug, title, category_id, description, image, delivery_type, price, variants, fields, instruction, status, created_at, updated_at,
      params, i18n, manual_mode, stock_mode, stock_limit, low_stock_on, low_stock_n) VALUES (?,?,?,?,?,?,?,?,?,'[]','[]',?, 'draft',?,?,?,?,?,?,?,?,?)`)
      .run(nid, store.id, uniqueSlug('store_products', `${p.slug}-copy`), `${p.title} (копия)`.slice(0, 100), p.category_id, p.description, p.image, p.delivery_type, p.price,
        p.instruction, now(), now(), JSON.stringify(p.params), JSON.stringify(p.i18n), p.manual_mode, p.stock_mode, p.stock_limit, p.low_stock_on, p.low_stock_n);
    return { result: 'ok', id: nid, title: p.title };
  }
  const to = STATUS_ACTIONS[action];
  if (!to) return { result: 'error', reason: 'неизвестное действие' };
  if (p.status === to) return { result: 'skip', reason: 'уже в нужном статусе', title: p.title };
  if (action === 'resume' && p.status !== 'paused') return { result: 'skip', reason: 'возобновить можно только приостановленный', title: p.title };
  if (to === 'active' && p.mod_status) return { result: 'skip', reason: p.mod_status === 'review' ? 'на проверке у модератора' : 'снят модератором — исправьте и сохраните', title: p.title };
  if (to === 'active') { const m = missing(p); if (m.length) return { result: 'skip', reason: `не заполнено: ${m.join(', ')}`, title: p.title }; }
  db.prepare('UPDATE store_products SET status = ?, updated_at = ? WHERE id = ?').run(to, now(), p.id);
  return { result: 'ok', title: p.title };
}
export function productAction(store, id, action, actor) { return applyAction(store, id, action, actor); }
export function bulk(store, ids, action, actor) {
  const rep = { ok: 0, skip: [], err: [] };
  (Array.isArray(ids) ? ids : [ids]).filter(Boolean).slice(0, 500).forEach((id) => {
    const r = applyAction(store, String(id), action, actor);
    if (r.result === 'ok') rep.ok += 1; else (r.result === 'skip' ? rep.skip : rep.err).push({ id, title: r.title || id, reason: r.reason });
  });
  return rep;
}
export function publishProduct(store, id) {
  const r = applyAction(store, id, 'resume_any');
  return r;
}

export function addStock(store, id, text, variant) {
  const r = productFor(store, id);
  if (r.error) return { ok: false, error: r.error };
  const sp = splitParam(r.product);
  const v = sp && sp.variants.some((x) => variantKey(sp, x) === variant) ? variant : null;
  const lines = [...new Set(String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.slice(0, 1000)))];
  if (!lines.length) return { ok: false, error: 'Добавьте хотя бы одну строку — по одной в строке.' };
  if (lines.length > KEYS_PER_UPLOAD) return { ok: false, error: `За раз можно загрузить до ${KEYS_PER_UPLOAD} строк.` };
  const has = new Set(db.prepare('SELECT value FROM store_stock WHERE product_id = ?').all(r.product.id).map((x) => x.value));
  const fresh = lines.filter((l) => !has.has(l));
  const wasEmpty = r.product.stock.free === 0;
  tx(() => { const ins = db.prepare('INSERT INTO store_stock (product_id, variant, value, created_at) VALUES (?,?,?,?)'); fresh.forEach((l) => ins.run(r.product.id, v, l, now())); });
  if (wasEmpty && fresh.length && r.product.status === 'active') event(store.id, 'product', `Товар снова в продаже: ${r.product.title}`, 'Склад пополнен — покупатели снова могут купить товар.');
  return { ok: true, added: fresh.length, skipped: lines.length - fresh.length };
}
export function removeStock(store, id, stockId) {
  const r = productFor(store, id);
  if (r.error) return { ok: false };
  db.prepare('DELETE FROM store_stock WHERE id = ? AND product_id = ? AND sold_at IS NULL').run(Number(stockId) || 0, r.product.id);
  return { ok: true };
}
export function clearStock(store, id, variant) {
  const r = productFor(store, id);
  if (r.error) return { ok: false };
  if (variant) db.prepare('DELETE FROM store_stock WHERE product_id = ? AND variant = ? AND sold_at IS NULL').run(r.product.id, variant);
  else db.prepare('DELETE FROM store_stock WHERE product_id = ? AND sold_at IS NULL').run(r.product.id);
  return { ok: true };
}
export function stockExport(store, id) {
  const r = productFor(store, id);
  if (r.error) return null;
  return db.prepare('SELECT value FROM store_stock WHERE product_id = ? AND sold_at IS NULL ORDER BY id').all(r.product.id).map((x) => x.value).join('\n');
}

// ---------- Товар на сайте и покупка ----------
export function publicProduct(slug) {
  const p = toProduct(db.prepare('SELECT * FROM store_products WHERE slug = ?').get(String(slug || '')));
  if (!p) return null;
  const store = storeById(p.store_id);
  const stock = stockStats(p.id);
  return { ...p, store, stock, left: stockLeft(p, stock), sales: salesCount(p.id) };
}
// Отзывы о товаре продавца для страницы товара (скрытые модератором не показываем)
export const productReviews = (productId, limit = 20) => db.prepare(`SELECT r.rating, r.text, r.created_at, r.seller_reply, u.nickname, u.email
  FROM order_reviews r JOIN orders o ON o.id = r.order_id LEFT JOIN users u ON u.id = r.user_id
  WHERE o.store_product_id = ? AND r.hidden_at IS NULL ORDER BY r.created_at DESC LIMIT ?`).all(productId, limit)
  .map((r) => ({ rating: r.rating, text: r.text, review_date: new Date(r.created_at).toISOString(), reply: r.seller_reply, author: r.nickname || `${String(r.email || 'Покупатель').split('@')[0].slice(0, 2)}***` }));
// Блок продавца на странице товара (1.11): рейтинг, отзывы, продажи, сколько на площадке
export function storeStats(storeId) {
  const r = db.prepare(`SELECT COUNT(*) AS n, AVG(r.rating) AS avg FROM order_reviews r JOIN orders o ON o.id = r.order_id WHERE o.store_id = ? AND r.hidden_at IS NULL`).get(storeId);
  const sales = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND status NOT IN ('refunded')").get(storeId).n;
  const st = db.prepare('SELECT created_at FROM stores WHERE id = ?').get(storeId);
  return { reviews: r.n, rating: r.avg ? Math.round(r.avg * 10) / 10 : null, sales, since: st?.created_at || null,
    products: db.prepare("SELECT COUNT(*) AS n FROM store_products WHERE store_id = ? AND status = 'active'").get(storeId).n };
}
// Все товары продавцов в продаже — для каталога, поиска и подкатегорий витрины
export const allPublicResolved = () => db.prepare(`SELECT p.slug FROM store_products p JOIN stores s ON s.id = p.store_id
  WHERE p.status = 'active' AND p.mod_status IS NULL AND s.status = 'active' ORDER BY p.updated_at DESC`).all()
  .map((r) => publicProduct(r.slug)).filter(Boolean).map(asResolved).filter((p) => p.state !== 'hidden');
export const storeProductsPublic = (storeId) => db.prepare("SELECT slug FROM store_products WHERE store_id = ? AND status = 'active' ORDER BY updated_at DESC").all(storeId).map((r) => publicProduct(r.slug));

const variantFree = (p, key) => db.prepare('SELECT COUNT(*) AS n FROM store_stock WHERE product_id = ? AND sold_at IS NULL AND (variant IS NULL OR variant = ?)').get(p.id, key).n;
export const isAvailable = (p) => p.status === 'active' && p.store?.status === 'active' && !p.store?.limited_at && (p.left === null || p.left > 0);

// Вид товара для общей страницы товара (те же поля, что у товаров витрины)
export function asResolved(p) {
  const sp = splitParam(p);
  const options = p.params.map((prm) => {
    if (prm.type === 'qty') return { id: prm.id, label: prm.name, type: 'qty', required: true, comment: null, variants: [], unit: prm.unit, rate: prm.rate, min: prm.min, max: prm.max, step: prm.step, presets: prm.presets };
    if (prm.type === 'input' || prm.type === 'textarea' || prm.type === 'number') return { id: prm.id, label: prm.name, type: 'text', required: prm.required, comment: prm.placeholder || (prm.type === 'number' ? 'Только число' : null), variants: [] };
    return { id: prm.id, label: prm.name, type: prm.type, required: prm.required || prm.type !== 'checkbox', comment: null,
      variants: prm.variants.map((v) => {
        const out = sp === prm && p.delivery_type === 'auto' && variantFree(p, variantKey(prm, v)) === 0;
        return { id: v.id, text: `${v.name}${out ? ' — нет в наличии' : ''}`, modify: prm.hide_price ? 0 : (v.sign === '-' ? -v.value : v.value), modifyType: v.mode === 'pct' ? '%' : null, isDefault: v.default };
      }) };
  });
  return {
    row: { id: p.id, slug: p.slug, title: p.title, short: null, description: p.description, limitations: null,
      delivery: p.delivery_type === 'auto' ? 'Автоматическая выдача: товар придёт сразу после оплаты.' : p.delivery_type === 'link' ? 'Сразу после оплаты на странице заказа появится ссылка на товар.' : 'Продавец выполнит заказ вручную, обычно в течение 24 часов.',
      instruction: null, hint_title: p.hint_title || null, hint_text: p.hint_text || null, images: p.image ? [p.image] : [], attrs: { Продавец: p.store?.name || '' }, kind: p.delivery_type === 'auto' ? 'Автовыдача' : 'Выдача продавцом',
      badge: null, category_id: p.category_id, visibility: p.status === 'active' ? 'visible' : 'hidden', created_at: p.created_at },
    live: { price: discountOf(p) ? round2(p.price * (100 - discountOf(p)) / 100) : p.price, fullPrice: p.price, discount: discountOf(p), discountUntil: discountOf(p) ? p.discount_until : null, currency: 'RUB', available: isAvailable(p), options, addInfo: '', images: [], stats: { sales: p.sales } },
    state: p.status !== 'active' ? 'hidden' : isAvailable(p) ? 'available' : 'unavailable',
    title: p.title, images: p.image ? [p.image] : [], description: p.description, sales: p.sales < 1 ? null : p.sales, store: p.store,
  };
}

export function trackView(productId) {
  db.prepare('INSERT INTO store_product_stats (product_id, day, views) VALUES (?, ?, 1) ON CONFLICT(product_id, day) DO UPDATE SET views = views + 1').run(productId, dayStart(now()));
}
const trackCheckout = (productId) => db.prepare('INSERT INTO store_product_stats (product_id, day, checkouts) VALUES (?, ?, 1) ON CONFLICT(product_id, day) DO UPDATE SET checkouts = checkouts + 1').run(productId, dayStart(now()));

const message = (orderId, sender, body, t = now(), kind = null) => db.prepare('INSERT INTO order_messages (order_id, sender, body, created_at, kind) VALUES (?,?,?,?,?)').run(orderId, sender, body, t, kind);

export function checkout(user, slug, options = {}, shownPrice) {
  if (!user) return { status: 'error', code: 'auth', message: 'Войдите, чтобы купить: вход по почте занимает полминуты.' };
  if (db.prepare('SELECT limited_at FROM users WHERE id = ?').get(user.id)?.limited_at) return { status: 'error', message: 'Покупки в аккаунте ограничены. Напишите в поддержку.' };
  const pre = publicProduct(slug);
  if (pre) trackCheckout(pre.id);
  if (!config.demo) return { status: 'error', message: 'Оплата товаров продавцов откроется в ближайшее время.' };
  const res = tx(() => {
    const p = publicProduct(slug);
    if (!p || p.status !== 'active') return { status: 'hidden', message: 'Товар снят с продажи.' };
    if (p.store.owner_user_id === user.id) return { status: 'error', message: 'Это ваш товар — купить его у себя нельзя. Проверьте покупку с другой почты.' };
    const selection = {}; const errors = {}; const chosen = []; const fields = {};
    for (const prm of p.params) {
      const raw = options[prm.id];
      if (prm.type === 'qty') {
        const q = Number(String(raw ?? '').replace(',', '.'));
        const steps = q / prm.step;
        if (!(q > 0)) { errors[prm.id] = 'Укажите количество'; continue; }
        if (q < prm.min || q > prm.max) { errors[prm.id] = `От ${prm.min} до ${prm.max} ${prm.unit}`; continue; }
        if (Math.abs(steps - Math.round(steps)) > 1e-6) { errors[prm.id] = `Шаг — ${prm.step} ${prm.unit}`; continue; }
        selection[prm.id] = q;
        chosen.push({ param: prm.name, value: `${q} ${prm.unit}`, delta: 0, qty: q });
        continue;
      }
      if (prm.type === 'input' || prm.type === 'textarea' || prm.type === 'number') {
        const val = clean(raw, 500);
        if (prm.required && !val) errors[prm.id] = 'Заполните поле';
        else if (val && prm.type === 'number' && !/^\d+([.,]\d+)?$/.test(val)) errors[prm.id] = 'Введите число';
        if (val) fields[prm.name] = val;
        continue;
      }
      const ids = [].concat(raw ?? []).map(String).filter((id) => prm.variants.some((v) => v.id === id));
      if (prm.type !== 'checkbox' && ids.length !== 1) { errors[prm.id] = 'Выберите вариант'; continue; }
      if (prm.type === 'checkbox' && prm.required && !ids.length) { errors[prm.id] = 'Выберите хотя бы один'; continue; }
      selection[prm.id] = prm.type === 'checkbox' ? ids : ids[0];
      prm.variants.filter((v) => ids.includes(v.id)).forEach((v) => chosen.push({ param: prm.name, value: v.name, delta: 0, _v: v }));
    }
    if (Object.keys(errors).length) return { status: 'invalid', errors };
    const B = baseFor(p, selection);
    chosen.forEach((c) => { if (c._v) { c.delta = round2(delta(B, c._v)); delete c._v; } });
    const price = priceFor(p, selection);
    if (typeof shownPrice !== 'number' || Math.abs(price - shownPrice) > 0.009) {
      return { status: 'price_changed', price, currency: 'RUB', formatted: `${price} ₽`, message: `Цена изменилась: теперь ${price} ₽. Подтвердите, чтобы продолжить.` };
    }
    const sp = splitParam(p);
    const vKey = sp ? variantKey(sp, sp.variants.find((v) => v.id === selection[sp.id])) : null;
    const instruction = (sp && p.delivery_type === 'manual' && sp.variants.find((v) => v.id === selection[sp.id])?.instruction) || p.instruction || DEFAULT_INSTRUCTION[p.delivery_type];
    let key = null;
    if (p.delivery_type === 'auto') {
      key = vKey ? db.prepare('SELECT id, value FROM store_stock WHERE product_id = ? AND sold_at IS NULL AND (variant = ? OR variant IS NULL) ORDER BY (variant IS NULL), id LIMIT 1').get(p.id, vKey)
        : db.prepare('SELECT id, value FROM store_stock WHERE product_id = ? AND sold_at IS NULL ORDER BY id LIMIT 1').get(p.id);
      if (!key) return { status: 'unavailable', message: 'Этот вариант закончился. Выберите другой или загляните позже.' };
    } else if (p.delivery_type === 'link' && !p.link_url) {
      return { status: 'unavailable', message: 'Продавец ещё не добавил ссылку. Загляните позже.' };
    } else if (p.stock_mode === 'limited') {
      if ((p.stock_limit ?? 0) < 1) return { status: 'unavailable', message: 'Товар закончился. Загляните позже.' };
      db.prepare('UPDATE store_products SET stock_limit = stock_limit - 1 WHERE id = ?').run(p.id);
    }
    if (p.delivery_type === 'link') key = { id: null, value: p.link_url, kind: 'link' }; // LINK: ссылка выдаётся сразу, склада нет
    const t = now(); const iso = new Date(t).toISOString();
    const id = newId('ord'); const fee = feeFor(p.store, p.category_id);
    // LINK-шаблон: {code} — уникальный код этой оплаты, угадать его по номеру заказа нельзя. Старые {order_id}/{deal_id} тоже заменяем кодом
    if (key?.kind === 'link') key = { ...key, value: key.value.replace(/\{(code|order_id|deal_id)\}/gi, payCode(id)) };
    const variant = chosen.map((c) => c.value).join(', ') || null;
    const raw = { slug: p.slug, title: p.title, images: p.image ? [p.image] : [], store: p.store.name, store_slug: p.store.slug, variant, options: chosen, fields,
      instruction, delivery: key ? { kind: key.kind || 'key', value: key.value } : null,
      snapshot: { title: p.title, price, description: p.description, instruction, delivery_type: p.delivery_type, manual_mode: p.delivery_type === 'manual' ? p.manual_mode : null,
        category_id: p.category_id, options: chosen, images: p.image ? [p.image] : [], fee_pct: fee, variant_key: vKey } };
    db.prepare(`INSERT INTO orders (id, source, external_id, product_id, external_product_id, variant, amount, currency, status, refunded, paid_at, delivered_at, completed_at,
      user_id, linked_via, raw, created_at, updated_at, store_id, store_product_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, 'store', id, null, p.slug, variant, price, 'RUB', key ? 'delivered' : 'paid', 0, iso, key ? iso : null, null, user.id, 'checkout', JSON.stringify(raw), t, t, p.store.id, p.id);
    db.prepare("INSERT INTO store_ledger (store_id, kind, amount, order_id, note, available_at, created_at) VALUES (?, 'sale', ?, ?, ?, ?, ?)")
      .run(p.store.id, net(price, fee), id, `Продажа, комиссия ${fee}%`, key ? t + HOLD_MS : NEVER, t);
    message(id, 'system', 'Заказ оплачен', t);
    if (key) {
      if (key.id) db.prepare('UPDATE store_stock SET sold_at = ?, order_id = ? WHERE id = ?').run(t, id, key.id);
      message(id, 'system', key.kind === 'link' ? 'Ссылка выдана — она на странице заказа' : 'Автовыдача выполнена — товар на странице заказа', t + 1);
    }
    event(p.store.id, 'order', `Новый заказ: ${p.title}`, `${Number(price).toLocaleString("ru-RU")} ₽${variant ? ` · ${variant}` : ''}`, id);
    const left = p.delivery_type === 'auto' ? p.stock.free - 1 : p.stock_mode === 'limited' ? (p.stock_limit ?? 1) - 1 : null;
    if (left !== null && p.low_stock_on && left < p.low_stock_n) event(p.store.id, 'stock', left ? `Заканчивается: ${p.title}` : `Нет в наличии: ${p.title}`, `Осталось ${left} шт.`);
    return { status: 'redirect', payUrl: `/account/messages/${id}?new=1`, orderId: id, storeId: p.store.id, productId: p.id, delivered: Boolean(key) };
  });
  if (res.orderId) {
    fireTrigger(res.storeId, res.productId, res.orderId, 'new_order');
    if (res.delivered) fireTrigger(res.storeId, res.productId, res.orderId, 'delivered');
  }
  const { orderId, storeId, productId, delivered, ...out } = res;
  return out;
}

// ---------- Автосообщения (7.12) ----------
const DELAY = { now: 0, sec: 1000, min: 60_000, hour: 3_600_000 };
export const TIME_RULES = { any: 'В любое время', in: 'Только в мои часы', out: 'Только когда я не работаю' };
export const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const mskNow = () => { const d = new Date(Date.now() + 3 * 3_600_000); return { h: d.getUTCHours(), m: d.getUTCMinutes(), wd: d.getUTCDay() || 7 }; };
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
// Попадает ли «сейчас» (МСК) в рабочие часы продавца; интервал может переходить через полночь (22:00–06:00)
export function inWork(a, at = mskNow()) {
  const f = toMin(a.work_from); const t = toMin(a.work_to); const cur = at.h * 60 + at.m;
  if (f == null || t == null) return true;
  const overnight = f > t;
  const day = overnight && cur < t ? (at.wd === 1 ? 7 : at.wd - 1) : at.wd; // ночная часть — к рабочему дню, который начался вчера
  if (!String(a.work_days || '').includes(String(day))) return false;
  return overnight ? cur >= f || cur < t : cur >= f && cur < t;
}
const timeOk = (a) => {
  const { h, wd } = mskNow();
  if (a.time_rule === 'night') return h >= 23 || h < 8; // старые правила
  if (a.time_rule === 'offhours') return wd >= 6 || h < 10 || h >= 19;
  if (a.time_rule === 'in') return inWork(a);
  if (a.time_rule === 'out') return !inWork(a);
  return true;
};
function fireTrigger(storeId, productId, orderId, trigger) {
  const list = db.prepare('SELECT * FROM store_automsgs WHERE store_id = ? AND trigger = ? AND enabled = 1 ORDER BY sort, id').all(storeId, trigger);
  const ins = db.prepare('INSERT OR IGNORE INTO store_automsg_queue (automsg_id, order_id, send_at) VALUES (?,?,?)');
  list.forEach((a, i) => {
    const prods = parse(a.products, null);
    if (prods && !prods.includes(productId)) return;
    if (!timeOk(a)) return;
    ins.run(a.id, orderId, now() + (DELAY[a.delay_mode] || 0) * (a.delay_value || 0) + i);
  });
  sendDue();
}
export function sendDue() {
  const due = db.prepare('SELECT q.id, q.order_id, a.body FROM store_automsg_queue q JOIN store_automsgs a ON a.id = q.automsg_id WHERE q.sent_at IS NULL AND q.send_at <= ? AND a.enabled = 1 ORDER BY q.send_at LIMIT 100').all(now());
  due.forEach((d) => { message(d.order_id, 'seller', d.body, now(), 'auto'); db.prepare('UPDATE store_automsg_queue SET sent_at = ? WHERE id = ?').run(now(), d.id); });
}
const orderStore = (orderId) => db.prepare("SELECT store_id, store_product_id FROM orders WHERE id = ? AND source = 'store'").get(String(orderId || ''));
// Хуки из кабинета покупателя
export function onBuyerMessage(orderId) {
  const o = orderStore(orderId); if (!o) return;
  const n = db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender = 'buyer'").get(orderId).n;
  if (n === 1) fireTrigger(o.store_id, o.store_product_id, orderId, 'first_message');
}
export function onReview(orderId) {
  const o = orderStore(orderId); if (!o) return;
  const r = db.prepare('SELECT rating FROM order_reviews WHERE order_id = ?').get(orderId);
  event(o.store_id, 'review', `Новый отзыв: ${r?.rating || 0} ★`, null, orderId);
  fireTrigger(o.store_id, o.store_product_id, orderId, 'review');
}

export function onDispute(orderId) {
  const o = orderStore(orderId); if (!o) return;
  const dk = db.prepare('SELECT kind FROM order_disputes WHERE order_id = ?').get(orderId)?.kind;
  if (dk === 'refund') { event(o.store_id, 'refund', 'Покупатель запросил возврат', 'Заказ не выдан за 24 часа. Выдайте товар или оформите возврат.', orderId); return; }
  event(o.store_id, 'dispute', 'Покупатель открыл спор', 'Деньги по заказу заморожены до решения поддержки. Ответьте покупателю в чате.', orderId);
}

// «Повторить покупку» (кабинет покупателя): те же варианты по снимку заказа; null — товар изменился
export function repeatOptions(p, raw) {
  const options = {}; const sel = {};
  for (const prm of p.params) {
    if (prm.type === 'qty') {
      const q = (raw.options || []).find((x) => x.param === prm.name)?.qty;
      if (!q) return null; options[prm.id] = q; sel[prm.id] = q; continue;
    }
    if (prm.type === 'input' || prm.type === 'textarea' || prm.type === 'number') {
      const v = raw.fields?.[prm.name];
      if (v) options[prm.id] = v; else if (prm.required) return null;
      continue;
    }
    const picked = (raw.options || []).filter((x) => x.param === prm.name).map((x) => prm.variants.find((v) => v.name === x.value));
    if (picked.some((v) => !v)) return null;
    const ids = picked.map((v) => v.id);
    if (prm.type !== 'checkbox' && ids.length !== 1) return null;
    options[prm.id] = prm.type === 'checkbox' ? ids : ids[0];
    sel[prm.id] = options[prm.id];
  }
  return { options, price: priceFor(p, sel) };
}

export const automsgs = (store) => db.prepare('SELECT * FROM store_automsgs WHERE store_id = ? ORDER BY sort, id').all(store.id).map((a) => ({ ...a, products: parse(a.products, null) }));
export function saveAutomsg(store, id, body) {
  const name = clean(body.name, 80); const text = clean(body.body, 3000);
  const trigger = TRIGGERS[body.trigger] ? body.trigger : null;
  if (!name || !text || !trigger) return { ok: false, error: 'Заполните название, триггер и текст.' };
  const mode = DELAY[body.delay_mode] !== undefined ? body.delay_mode : 'now';
  const value = mode === 'now' ? 0 : Math.floor(num(body.delay_value));
  if (mode !== 'now' && !(value > 0)) return { ok: false, error: 'Задержка — целое положительное число.' };
  const ids = [].concat(body.products ?? []).map(String);
  // Отмеченные товары = «Выбранные», даже если переключатель не тронули (иначе выбор терялся при сохранении)
  const some = body.scope === 'some' || (body.scope !== 'all' && ids.length > 0);
  const picked = ids.filter((x) => db.prepare('SELECT 1 FROM store_products WHERE id = ? AND store_id = ?').get(x, store.id));
  if (some && !picked.length) return { ok: false, error: 'Отметьте хотя бы один товар или выберите «Все товары».' };
  const prods = some ? JSON.stringify(picked) : null;
  const enabled = body.enabled ? 1 : 0;
  const rule = TIME_RULES[body.time_rule] ? body.time_rule : 'any';
  const hhmm = (v, def) => { const m = toMin(v); return m == null || m >= 24 * 60 ? def : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const from = hhmm(body.work_from, '10:00'); const to = hhmm(body.work_to, '19:00');
  const days = [...new Set([].concat(body.work_days ?? []).map(String).filter((d) => /^[1-7]$/.test(d)))].sort().join('');
  if (rule !== 'any' && !days) return { ok: false, error: 'Выберите рабочие дни.' };
  if (rule !== 'any' && from === to) return { ok: false, error: 'Начало и конец рабочего дня совпадают.' };
  if (id) {
    const a = db.prepare('SELECT * FROM store_automsgs WHERE id = ? AND store_id = ?').get(Number(id), store.id);
    if (!a) return { ok: false, error: 'Автосообщение не найдено.' };
    db.prepare('UPDATE store_automsgs SET name=?, products=?, trigger=?, body=?, delay_mode=?, delay_value=?, enabled=?, time_rule=?, work_from=?, work_to=?, work_days=? WHERE id = ?').run(name, prods, trigger, text, mode, value, enabled, rule, from, to, days || '12345', a.id);
    return { ok: true, id: a.id };
  }
  const sort = db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM store_automsgs WHERE store_id = ?').get(store.id).s;
  const r = db.prepare('INSERT INTO store_automsgs (store_id, name, products, trigger, body, delay_mode, delay_value, enabled, sort, created_at, time_rule, work_from, work_to, work_days) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(store.id, name, prods, trigger, text, mode, value, enabled, sort, now(), rule, from, to, days || '12345');
  return { ok: true, id: Number(r.lastInsertRowid) };
  return { ok: true };
}
export function automsgAction(store, id, action) {
  const a = db.prepare('SELECT * FROM store_automsgs WHERE id = ? AND store_id = ?').get(Number(id), store.id);
  if (!a) return { ok: false };
  if (action === 'toggle') db.prepare('UPDATE store_automsgs SET enabled = 1 - enabled WHERE id = ?').run(a.id);
  if (action === 'delete') db.prepare('DELETE FROM store_automsgs WHERE id = ?').run(a.id);
  if (action === 'duplicate') {
    const r = db.prepare('INSERT INTO store_automsgs (store_id, name, products, trigger, body, delay_mode, delay_value, enabled, sort, created_at, time_rule, work_from, work_to, work_days) VALUES (?,?,?,?,?,?,?,0,?,?,?,?,?,?)')
      .run(store.id, `${a.name} (копия)`.slice(0, 80), a.products, a.trigger, a.body, a.delay_mode, a.delay_value, a.sort + 1, now(), a.time_rule, a.work_from, a.work_to, a.work_days);
    return { ok: true, id: Number(r.lastInsertRowid) }; // сразу открываем копию на редактирование
  }
  return { ok: true };
}

// ---------- Скрипты (7.15) ----------
export const scripts = (store) => db.prepare('SELECT * FROM store_scripts WHERE store_id = ? ORDER BY category, sort, id').all(store.id);
export function saveScript(store, id, body) {
  const title = clean(body.title, 60); const text = clean(body.body, 2000); const category = clean(body.category, 40) || 'Общие';
  if (!title || !text) return { ok: false, error: 'Заполните название и текст скрипта.' };
  if (id) db.prepare('UPDATE store_scripts SET title = ?, body = ?, category = ? WHERE id = ? AND store_id = ?').run(title, text, category, Number(id), store.id);
  else db.prepare('INSERT INTO store_scripts (store_id, category, title, body, sort, created_at) VALUES (?,?,?,?,(SELECT COALESCE(MAX(sort), -1) + 1 FROM store_scripts WHERE store_id = ?),?)').run(store.id, category, title, text, store.id, now());
  return { ok: true };
}
export const deleteScript = (store, id) => db.prepare('DELETE FROM store_scripts WHERE id = ? AND store_id = ?').run(Number(id), store.id);

// ---------- Заказы продавца (блок 6) ----------
export const OSTATUS = {
  paid: { label: 'Оплачен', tone: 'blue' },
  delivered: { label: 'Доставлен', tone: 'orange' },
  completed: { label: 'Завершён', tone: 'green' },
  dispute: { label: 'В споре', tone: 'red' },
  refunding: { label: 'В процессе возврата', tone: 'red' },
  refunded: { label: 'Возврат', tone: 'gray' },
};

function setDelivered(o, t, source) {
  db.prepare("UPDATE orders SET status = 'delivered', delivered_at = ?, updated_at = ? WHERE id = ? AND status = 'paid'").run(new Date(t).toISOString(), now(), o.id);
  db.prepare("UPDATE store_ledger SET available_at = ? WHERE order_id = ? AND kind = 'sale'").run(t + HOLD_MS, o.id);
  const raw = parse(o.raw, {}); raw.delivery_source = source;
  db.prepare('UPDATE orders SET raw = ? WHERE id = ?').run(JSON.stringify(raw), o.id);
}
// Таймеры (5.14.3, K.5): automatic_manual → «Доставлен» через 24 ч после оплаты; через 48 ч после доставки → «Завершён»
export function autoComplete() {
  const t = now();
  const due = db.prepare("SELECT * FROM orders WHERE source = 'store' AND status = 'paid' AND paid_at <= ?").all(new Date(t - SLA_MS).toISOString());
  due.forEach((o) => {
    const raw = parse(o.raw, {});
    if (raw.snapshot?.delivery_type !== 'manual' || raw.snapshot?.manual_mode === 'full_manual') return;
    const at = Date.parse(o.paid_at) + SLA_MS;
    setDelivered(o, at, 'system_auto_delivered');
    message(o.id, 'system', 'Заказ автоматически отмечен как доставленный', at);
    fireTrigger(o.store_id, o.store_product_id, o.id, 'delivered');
  });
  const done = db.prepare("SELECT id, store_id FROM orders WHERE source = 'store' AND status = 'delivered' AND delivered_at <= ?").all(new Date(t - HOLD_MS).toISOString());
  done.forEach((o) => {
    db.prepare("UPDATE orders SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?").run(new Date().toISOString(), t, o.id);
    message(o.id, 'system', 'Заказ завершён', t);
    event(o.store_id, 'credit', 'Деньги зачислены на баланс', null, o.id);
  });
  sendDue();
}
setInterval(() => { try { autoComplete(); } catch {} }, 15_000).unref();

const buyerName = (u, id) => u?.nickname || u?.name || `ID ${String(id || '').slice(4, 12)}`;
const maskEmail = (e) => { const [a, d] = String(e || '').split('@'); return d ? `${a.slice(0, 1)}***@${d}` : ''; };
// разбор 21: продавец посмотрел закрытый спор — зелёные весы в списке чатов гаснут
try { db.exec('ALTER TABLE order_disputes ADD COLUMN seller_seen_at INTEGER'); } catch {}
export const dispSeen = (orderId) => { try { db.prepare("UPDATE order_disputes SET seller_seen_at = ? WHERE order_id = ? AND status <> 'open'").run(Date.now(), orderId); } catch {} };
export const caseRead = (orderId, side) => { try { db.prepare("UPDATE case_msgs SET read_at = ? WHERE order_id = ? AND side = ? AND sender = 'support' AND read_at IS NULL").run(now(), orderId, side); } catch {} };
export function orderView(o) {
  const raw = parse(o.raw, {}) || {};
  const u = db.prepare('SELECT email, nickname, name FROM users WHERE id = ?').get(o.user_id);
  const rv = db.prepare('SELECT rating, text, created_at, seller_reply, seller_reply_edits FROM order_reviews WHERE order_id = ?').get(o.id);
  const deliveredT = o.delivered_at ? Date.parse(o.delivered_at) : null;
  const snap = raw.snapshot || {};
  return {
    id: o.id, number: orderNo(o.id), title: raw.title || 'Товар', image: raw.images?.[0] || null, slug: raw.slug,
    variant: raw.variant, options: raw.options || [], fields: raw.fields || {}, delivery: raw.delivery, deliverySource: raw.delivery_source || null,
    amount: o.amount, feePct: snap.fee_pct ?? FEE_PCT, fee: round2(o.amount - net(o.amount, snap.fee_pct ?? FEE_PCT)), net: net(o.amount, snap.fee_pct ?? FEE_PCT), status: o.status,
    statusInfo: OSTATUS[o.status] || { label: o.status, tone: 'gray' }, paidAt: o.paid_at, deliveredAt: o.delivered_at, completedAt: o.completed_at,
    isNew: !o.seller_opened_at, buyerId: o.user_id, buyer: buyerName(u, o.user_id), buyerEmail: maskEmail(u?.email), productId: o.store_product_id, refundAmount: o.refund_amount ?? null,
    dispute: (() => { const d = db.prepare('SELECT kind, reason, text, status, closed_at, closed_by, created_at FROM order_disputes WHERE order_id = ?').get(o.id); if (!d) return null;
      // разбор 19: спор закрыт — метка «Спор закрыт», статус «Заказ завершён», сутки ещё можно писать поддержке
      const closed = d.status !== 'open' || !['dispute', 'refunding'].includes(o.status);
      const closedAt = closed ? (d.closed_at || Date.parse(o.updated_at) || Number(o.updated_at) || Date.now()) : null;
      return { ...d, closed, closedAt, writeUntil: closed ? closedAt + CASE_WRITE_MS : null, outcome: !closed ? '' : d.status === 'seller' ? 'Спор закрыт в вашу пользу' : d.status === 'buyer' || o.status === 'refunded' ? 'Спор закрыт в пользу покупателя' : d.status === 'closed' && d.closed_by === 'buyer' ? 'Покупатель закрыл спор сам' : 'Спор закрыт без возврата' }; })(),
    caseMsgs: (() => { try { return db.prepare("SELECT sender, body, images, created_at, read_at FROM case_msgs WHERE order_id = ? AND side = 'seller' ORDER BY id").all(o.id); } catch { return []; } })(), // спор: переписка с поддержкой, покупатель не видит
    deliveryType: snap.delivery_type || 'auto', manualMode: snap.manual_mode || null, created: o.created_at,
    slaDue: o.paid_at ? Date.parse(o.paid_at) + SLA_MS : null, releaseAt: deliveredT ? deliveredT + HOLD_MS : null,
    review: rv || null, instruction: raw.instruction || snap.instruction || null,
  };
}

const PERIODS = { all: null, today: 'today', yesterday: 'yesterday', d7: 7, d30: 30, m6: 182, y1: 365, d90: 90, d180: 180 };
export function periodRange(key, from, to) {
  const t = now(); const today = dayStart(t);
  if (key === 'custom' && from && to) { const a = Date.parse(`${from}T00:00:00+03:00`); const b = Date.parse(`${to}T23:59:59+03:00`); if (a && b) return [a, b + 1]; }
  if (key === 'today') return [today, t + 1];
  if (key === 'yesterday') return [today - 86_400_000, today];
  const d = PERIODS[key];
  if (typeof d === 'number') return [today - (d - 1) * 86_400_000, t + 1];
  return [0, t + 1];
}

export function orders(store, q = {}) {
  autoComplete();
  const [a, b] = periodRange(q.period || 'all', q.from, q.to);
  let list = db.prepare('SELECT * FROM orders WHERE store_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT 2000').all(store.id, a, b).map(orderView);
  const unread = db.prepare("SELECT order_id, COUNT(*) AS n FROM order_messages m WHERE sender = 'buyer' AND read_at IS NULL AND id > COALESCE((SELECT MAX(s2.id) FROM order_messages s2 WHERE s2.order_id = m.order_id AND s2.sender = 'seller'), 0) AND order_id IN (SELECT id FROM orders WHERE store_id = ?) GROUP BY order_id").all(store.id);
  const um = Object.fromEntries(unread.map((x) => [x.order_id, x.n]));
  list.forEach((o) => { o.unread = um[o.id] || 0; });
  const counts = { all: list.length };
  Object.keys(OSTATUS).forEach((k) => { counts[k] = list.filter((o) => o.status === k).length; });
  if (q.product) list = list.filter((o) => o.productId === q.product);
  if (OSTATUS[q.status]) list = list.filter((o) => o.status === q.status);
  if (q.review === 'none') list = list.filter((o) => !o.review);
  else if (/^[1-5]$/.test(q.review || '')) list = list.filter((o) => o.review?.rating === Number(q.review));
  if (q.type === 'auto' || q.type === 'manual') list = list.filter((o) => o.deliveryType === q.type);
  if (q.unread === '1') list = list.filter((o) => o.unread);
  if (q.unread === '0') list = list.filter((o) => !o.unread);
  if (q.buyer) list = list.filter((o) => o.buyerId === q.buyer);
  const s = String(q.q || '').trim().toLowerCase();
  if (s) list = list.filter((o) => `${o.number} ${o.id} ${o.productId} ${o.title} ${o.buyer} ${o.buyerId}`.toLowerCase().includes(s));
  if (q.sort === 'amount') list.sort((x, y) => (q.dir === 'asc' ? x.amount - y.amount : y.amount - x.amount));
  else if (q.sort === 'review') list.sort((x, y) => { const rx = x.review?.rating ?? -1; const ry = y.review?.rating ?? -1; if (rx < 0 || ry < 0) return ry - rx; return q.dir === 'asc' ? rx - ry : ry - rx; });
  else if (q.dir === 'asc') list.reverse();
  const size = [10, 20, 50, 100].includes(Number(q.size)) ? Number(q.size) : 20;
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(pages, Math.max(1, Number(q.page) || 1));
  return { list: list.slice((page - 1) * size, page * size), total: list.length, counts, page, pages, size };
}

export function orderFor(store, id) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(String(id || ''));
  if (!o || o.source !== 'store') return { error: 404 };
  if (o.store_id !== store.id) return { error: 403 };
  return { order: orderView(o) };
}
export const buyerOrders = (store, buyerId, limit = 5) => db.prepare('SELECT * FROM orders WHERE store_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?').all(store.id, buyerId, limit).map(orderView);

// full_manual: «Доставлено» → «Подтвердить» (идемпотентно)
export function confirmDelivered(store, id) {
  return tx(() => {
    const r = orderFor(store, id);
    if (r.error) return { ok: false, error: r.error };
    if (r.order.deliveryType !== 'manual' || r.order.manualMode !== 'full_manual') return { ok: false, error: 'Для этого заказа доставку отмечает система.' };
    if (r.order.status !== 'paid') return { ok: true, already: true };
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order.id);
    setDelivered(o, now(), 'seller_confirmed');
    message(o.id, 'system', 'Продавец подтвердил доставку');
    fireTrigger(store.id, o.store_product_id, o.id, 'delivered');
    return { ok: true };
  });
}
// Возврат по инициативе продавца: заказ уходит «В процессе возврата», деньги заморожены, поддержка проводит возврат
export function sellerRefund(store, id, reason, amountRaw = '') {
  return tx(() => {
    const r = orderFor(store, id);
    if (r.error) return { ok: false, error: r.error };
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order.id);
    if (o.refund_amount != null || !['paid', 'delivered', 'completed', 'dispute'].includes(o.status)) return { ok: false, error: 'По этому заказу возврат уже оформлен.' };
    const total = Number(o.amount); const fpct = (parse(o.raw, {})?.snapshot?.fee_pct) ?? FEE_PCT;
    const amt = amountRaw === '' ? total : Math.round(Number(String(amountRaw).replace(',', '.').replace(/\s/g, '')) * 100) / 100;
    if (!(amt > 0) || amt > total) return { ok: false, error: `Сумма возврата — от 1 до ${total} ₽.` };
    const full = amt >= total;
    const status = full ? 'refunded' : o.status === 'dispute' ? 'completed' : o.status;
    db.prepare('UPDATE orders SET status = ?, refunded = ?, refund_amount = ?, updated_at = ? WHERE id = ?').run(status, full ? 1 : 0, amt, now(), o.id);
    // Выручка ещё не зачислена (ждёт 48 ч, спор или ручная выдача) — уменьшаем её; уже на балансе — списываем с баланса
    const sale = db.prepare("SELECT * FROM store_ledger WHERE order_id = ? AND kind = 'sale'").get(o.id);
    const pendingSale = sale && sale.available_at > now();
    if (pendingSale) db.prepare('UPDATE store_ledger SET amount = ? WHERE id = ?').run(round2(Math.max(0, sale.amount - net(amt, fpct))), sale.id);
    db.prepare('INSERT INTO store_refunds (store_id, order_id, amount, note, created_at, from_pending) VALUES (?,?,?,?,?,?)')
      .run(store.id, o.id, -net(amt, fpct), `${full ? 'Возврат' : 'Частичный возврат'} ${amt} ₽ покупателю${pendingSale ? ' — из суммы к зачислению' : ''}`, now(), pendingSale ? 1 : 0);
    const why = clean(reason, 300);
    const part = full ? `возврат ${amt} ₽` : `частичный возврат ${amt} ₽ из ${total} ₽`;
    message(o.id, 'system', `Продавец оформил ${part}${why ? `: ${why}` : ''}. Деньги вернутся покупателю тем же способом, которым он платил`);
    event(store.id, 'refund', `Оформлен ${part}`, why || null, o.id);
    return { ok: true };
  });
}
// L13: поддержка отмечает, что деньги отправлены покупателю через платёжную систему
export function completeRefund(orderId) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(String(orderId || ''));
  if (!o || o.refund_amount == null || o.refund_sent_at) return { ok: false, error: 'Заказ не ждёт возврата.' };
  db.prepare('UPDATE orders SET refund_sent_at = ? WHERE id = ?').run(now(), o.id);
  message(o.id, 'system', `Поддержка отправила покупателю ${o.refund_amount} ₽`);
  return { ok: true };
}
// L13: полный возврат вручную из админки (страховка вместо споров)
export function adminRefund(orderNoOrId, note) {
  const q = String(orderNoOrId || '').trim();
  const o = db.prepare('SELECT id, store_id FROM orders WHERE store_id IS NOT NULL AND id = ?').get(q)
    || db.prepare('SELECT id, store_id FROM orders WHERE store_id IS NOT NULL ORDER BY created_at DESC LIMIT 2000').all().find((x) => orderNo(x.id) === q.replace(/\D/g, ''));
  if (!o) return { ok: false, error: 'Заказ не найден.' };
  const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(o.store_id);
  const r = sellerRefund(store, o.id, `Возврат оформлен поддержкой${note ? `: ${clean(note, 200)}` : ''}`);
  if (!r.ok) return r;
  return completeRefund(o.id);
}
export const refundQueue = () => db.prepare(`SELECT o.id, o.amount, o.refund_amount, o.updated_at, o.created_at, s.name AS store_name FROM orders o JOIN stores s ON s.id = o.store_id
  WHERE o.refund_amount IS NOT NULL AND o.refund_sent_at IS NULL ORDER BY o.updated_at DESC LIMIT 100`).all();
// Данные для покупателя (ключ, логин) — показываются в блоке «Ваш товар», статус не меняют
export function setDeliveryData(store, id, text) {
  const value = clean(text, 5000);
  if (!value) return { ok: false, error: 'Напишите, что получает покупатель.' };
  const r = orderFor(store, id);
  if (r.error) return { ok: false, error: r.error };
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order.id);
  const raw = parse(o.raw, {}); raw.delivery = { kind: /\s/.test(value) || value.length > 80 ? 'text' : 'key', value };
  db.prepare('UPDATE orders SET raw = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(raw), now(), o.id);
  message(o.id, 'system', 'Продавец добавил данные заказа — они на странице заказа');
  return { ok: true };
}
export function replyReview(store, id, text) {
  const r = orderFor(store, id);
  if (r.error || !r.order.review) return { ok: false };
  const t = clean(text, 500); // как и отзыв покупателя (разбор 9)
  if (!t) return { ok: false, error: 'Напишите ответ.' };
  const had = Boolean(r.order.review.seller_reply);
  if (had && r.order.review.seller_reply_edits >= REPLY_EDITS) return { ok: false, error: 'Ответ уже изменён. Больше изменить нельзя.' };
  db.prepare('UPDATE order_reviews SET seller_reply = ?, seller_reply_at = ?, seller_reply_edits = seller_reply_edits + ? WHERE order_id = ?').run(t, now(), had ? 1 : 0, r.order.id);
  return { ok: true, edited: had };
}
export const REPLY_EDITS = 1;
// 6.13.2: отзыв можно удалить, если по заказу оформлен возврат всей суммы
export const canDeleteReview = (o) => Boolean(o.review) && ['refunding', 'refunded'].includes(o.status) && Number(o.refundAmount) >= Number(o.amount) - 0.001;
export function deleteReview(store, id) {
  const r = orderFor(store, id);
  if (r.error) return { ok: false, error: r.error };
  if (!canDeleteReview(r.order)) return { ok: false, error: 'Удалить отзыв можно только после возврата всей суммы.' };
  db.prepare('DELETE FROM order_reviews WHERE order_id = ?').run(r.order.id);
  message(r.order.id, 'system', 'Отзыв удалён продавцом после полного возврата средств');
  return { ok: true };
}

// ---------- Теги (7.8) ----------
export const tags = (store) => db.prepare('SELECT * FROM store_tags WHERE store_id = ? ORDER BY id').all(store.id);
export const buyerTagIds = (store, buyerId) => db.prepare('SELECT tag_id FROM store_buyer_tags WHERE store_id = ? AND buyer_id = ?').all(store.id, buyerId).map((x) => x.tag_id);
export function createTag(store, name, color) {
  const n = clean(name, 24); if (!n) return { ok: false };
  const id = Number(db.prepare('INSERT INTO store_tags (store_id, name, color, created_at) VALUES (?,?,?,?)').run(store.id, n, TAG_COLORS[color] ? color : 'gray', now()).lastInsertRowid);
  return { ok: true, id };
}
export function toggleTag(store, buyerId, tagId) {
  if (!db.prepare('SELECT 1 FROM store_tags WHERE id = ? AND store_id = ?').get(Number(tagId), store.id)) return { ok: false };
  if (!db.prepare('SELECT 1 FROM orders WHERE store_id = ? AND user_id = ?').get(store.id, buyerId)) return { ok: false };
  const has = db.prepare('SELECT 1 FROM store_buyer_tags WHERE store_id = ? AND buyer_id = ? AND tag_id = ?').get(store.id, buyerId, Number(tagId));
  if (has) db.prepare('DELETE FROM store_buyer_tags WHERE store_id = ? AND buyer_id = ? AND tag_id = ?').run(store.id, buyerId, Number(tagId));
  else db.prepare('INSERT INTO store_buyer_tags (store_id, buyer_id, tag_id) VALUES (?,?,?)').run(store.id, buyerId, Number(tagId));
  return { ok: true, on: !has };
}

// ---------- Чаты (блок 7) ----------
export function dialogs(store, q = {}) {
  const rows = db.prepare('SELECT * FROM orders WHERE store_id = ? ORDER BY created_at DESC LIMIT 500').all(store.id).map(orderView);
  const last = db.prepare("SELECT sender, body, created_at, kind FROM order_messages WHERE order_id = ? ORDER BY sender = 'system', id DESC LIMIT 1");
  const unread = db.prepare("SELECT COUNT(*) AS n FROM order_messages m WHERE order_id = ? AND sender = 'buyer' AND read_at IS NULL AND id > COALESCE((SELECT MAX(s2.id) FROM order_messages s2 WHERE s2.order_id = m.order_id AND s2.sender = 'seller'), 0)");
  const tagMap = {};
  db.prepare('SELECT bt.buyer_id, t.* FROM store_buyer_tags bt JOIN store_tags t ON t.id = bt.tag_id WHERE bt.store_id = ?').all(store.id).forEach((t) => { (tagMap[t.buyer_id] ||= []).push(t); });
  const disp = db.prepare("SELECT 1 FROM order_disputes WHERE order_id = ? AND kind <> 'refund' AND status = 'open'");
  const dispClosed = db.prepare("SELECT 1 FROM order_disputes WHERE order_id = ? AND kind <> 'refund' AND status <> 'open' AND (seller_seen_at IS NULL OR seller_seen_at < COALESCE(closed_at, 0))");
  // разбор 9: маячок, если поддержка написала в спор, а продавец ещё не открыл
  const caseNew = (id) => { try { return db.prepare("SELECT COUNT(*) AS n FROM case_msgs WHERE order_id = ? AND side = 'seller' AND sender = 'support' AND read_at IS NULL").get(id).n; } catch { return 0; } };
  let list = rows.map((o) => ({ ...o, last: last.get(o.id) || null, unread: unread.get(o.id).n, tags: tagMap[o.buyerId] || [], caseNew: caseNew(o.id), dispClosed: Boolean(dispClosed.get(o.id)), inDispute: o.status === 'dispute' || (['paid', 'delivered'].includes(o.status) && Boolean(disp.get(o.id))) }));
  if (q.unread) list = list.filter((d) => d.unread);
  if (OSTATUS[q.status]) list = list.filter((d) => d.status === q.status);
  if (q.tag) list = list.filter((d) => d.tags.some((t) => String(t.id) === String(q.tag)));
  if (q.tagged === 'yes') list = list.filter((d) => d.tags.length);
  if (q.tagged === 'no') list = list.filter((d) => !d.tags.length);
  if (q.period && q.period !== 'all') { const [a, b] = periodRange(q.period); list = list.filter((d) => { const t = d.last?.created_at ?? d.created; return t >= a && t < b; }); }
  const key = (d) => d.last?.created_at ?? d.created;
  list.sort((x, y) => (q.sort === 'old' ? key(x) - key(y) : key(y) - key(x)));
  return list;
}
// Изменение и удаление своих сообщений — настройка seller_chat_edit в админке, по умолчанию выкл. (решение Arthur 30.11)
export const chatEdit = () => !!setting('seller_chat_edit');
// 7.11.1: продавец удаляет своё сообщение, пока покупатель его не прочитал. Поддержка видит удалённый текст.
export function deleteMessage(store, orderId, mid) {
  if (!chatEdit()) return { ok: false, error: 'off' };
  const r = orderFor(store, orderId);
  if (r.error) return { ok: false, error: 'not_found' };
  const m = db.prepare("SELECT * FROM order_messages WHERE id = ? AND order_id = ? AND sender = 'seller'").get(Number(mid) || 0, r.order.id);
  if (!m || m.kind === 'deleted') return { ok: false, error: 'not_found' };
  if (m.read_at) return { ok: false, error: 'read' };
  db.prepare("UPDATE order_messages SET deleted_body = ?, body = 'Сообщение удалено', kind = 'deleted', images = NULL, quote = NULL, reply_to = NULL WHERE id = ?")
    .run(JSON.stringify({ body: m.body, images: parse(m.images, []) }), m.id);
  return { ok: true };
}
// 7.11.3 (режим 2): своё сообщение можно изменить в течение часа после отправки
export const EDIT_MS = 3_600_000;
export function editMessage(store, orderId, mid, rawBody) {
  if (!chatEdit()) return { ok: false, error: 'off' };
  const r = orderFor(store, orderId);
  if (r.error) return { ok: false, error: 'not_found' };
  const body = String(rawBody || '').replace(/\r\n/g, '\n').trim();
  if (!body) return { ok: false, error: 'empty' };
  if (body.length > 2000) return { ok: false, error: 'too_long' };
  const m = db.prepare("SELECT * FROM order_messages WHERE id = ? AND order_id = ? AND sender = 'seller'").get(Number(mid) || 0, r.order.id);
  if (!m || m.kind === 'deleted' || m.kind === 'auto') return { ok: false, error: 'not_found' };
  if (now() - m.created_at > EDIT_MS) return { ok: false, error: 'late' };
  if (m.body === body) return { ok: true };
  const hist = parse(m.edit_history, []); hist.push({ body: m.body, at: m.edited_at || m.created_at });
  db.prepare('UPDATE order_messages SET body = ?, edited_at = ?, edit_history = ? WHERE id = ?').run(body, now(), JSON.stringify(hist), m.id);
  return { ok: true };
}
export const unreadTotal = (store) => (store ? db.prepare(`SELECT COUNT(DISTINCT m.order_id) AS n FROM order_messages m JOIN orders o ON o.id = m.order_id
  WHERE o.store_id = ? AND m.sender = 'buyer' AND m.read_at IS NULL AND m.id > COALESCE((SELECT MAX(s2.id) FROM order_messages s2 WHERE s2.order_id = m.order_id AND s2.sender = 'seller'), 0)`).get(store.id).n : 0);

export function thread(store, orderId, afterId = 0, { markRead = true } = {}) {
  const r = orderFor(store, orderId);
  if (r.error) return r;
  if (markRead) db.prepare("UPDATE order_messages SET read_at = ? WHERE order_id = ? AND sender = 'buyer' AND read_at IS NULL").run(now(), r.order.id);
  const messages = db.prepare('SELECT id, sender, body, created_at, kind, images, quote, reply_to, read_at, edited_at FROM order_messages WHERE order_id = ? AND id > ? ORDER BY id').all(r.order.id, Number(afterId) || 0)
    .map((m) => ({ ...m, images: parse(m.images, []) }));
  const readUpTo = db.prepare("SELECT MAX(id) AS id FROM order_messages WHERE order_id = ? AND sender = 'seller' AND read_at IS NOT NULL").get(r.order.id).id || 0;
  return { order: r.order, messages, readUpTo };
}
export function reply(store, orderId, rawBody, images = [], opts = {}) {
  const body = String(rawBody || '').replace(/\r\n/g, '\n').trim();
  const imgs = Array.isArray(images) ? images : [];
  if (imgs.length > CHAT_IMAGES_MAX) return { ok: false, error: 'too_many_images' };
  if (!body && !imgs.length) return { ok: false, error: 'empty' };
  if (body.length > 2000) return { ok: false, error: 'too_long' };
  const r = orderFor(store, orderId);
  if (r.error) return { ok: false, error: r.error === 403 ? 'forbidden' : 'not_found' };
  const saved = imgs.map((u) => saveChatImage(u));
  if (saved.some((x) => !x)) return { ok: false, error: 'bad_image' };
  const id = Number(message(r.order.id, 'seller', body).lastInsertRowid);
  if (saved.length) db.prepare('UPDATE order_messages SET images = ? WHERE id = ?').run(JSON.stringify(saved), id);
  const to = Number(opts.replyTo) || 0;
  if (to && db.prepare("SELECT 1 FROM order_messages WHERE id = ? AND order_id = ? AND sender != 'system'").get(to, r.order.id)) {
    db.prepare('UPDATE order_messages SET reply_to = ?, quote = ? WHERE id = ?').run(to, String(opts.quote || '').slice(0, 300) || 'Сообщение', id);
  }
  return { ok: true, message: db.prepare('SELECT id, sender, body, created_at, kind FROM order_messages WHERE id = ?').get(id) };
}

// ---------- Финансы (блок 8) ----------
export function balance(store) {
  const t = now();
  const q = (sql, ...a) => db.prepare(sql).get(store.id, ...a).s || 0;
  // Деньги по заказам в споре или на возврате заморожены до решения поддержки
  const FROZEN = "(SELECT status FROM orders o WHERE o.id = l.order_id) IN ('dispute','refunding')";
  const frozen = q(`SELECT SUM(amount) AS s FROM store_ledger l WHERE store_id = ? AND kind = 'sale' AND ${FROZEN}`);
  const pending = q(`SELECT SUM(amount) AS s FROM store_ledger l WHERE store_id = ? AND kind = 'sale' AND available_at > ? AND NOT ${FROZEN}`, t);
  const available = q(`SELECT SUM(amount) AS s FROM store_ledger l WHERE store_id = ? AND available_at <= ? AND NOT (kind = 'sale' AND ${FROZEN})`, t);
  const withdrawn = q("SELECT SUM(amount) AS s FROM store_payouts WHERE store_id = ? AND status = 'paid'");
  const inPayout = q("SELECT SUM(amount) AS s FROM store_payouts WHERE store_id = ? AND status = 'pending'");
  const nextAt = db.prepare("SELECT MIN(available_at) AS t FROM store_ledger WHERE store_id = ? AND kind = 'sale' AND available_at > ? AND available_at < ?").get(store.id, t, NEVER).t;
  return { pending: round2(pending), available: round2(available + adMoney(store.id) + refundSum(store.id)), frozen: round2(frozen), withdrawn: round2(withdrawn), inPayout: round2(inPayout), nextAt };
}
export const LEDGER_KIND = { sale_pending: 'Средства ожидают зачисления', sale: 'Средства поступили в баланс', payout: 'Вывод средств', payout_return: 'Возврат заявки на вывод', refund: 'Возврат покупателю', ad: 'Оплата рекламы', ad_refund: 'Возврат за рекламу', topup: 'Пополнение баланса' };
export function ledger(store, q = {}) {
  const [a, b] = periodRange(q.period || 'all', q.from, q.to);
  const t = now();
  let list = db.prepare('SELECT * FROM store_ledger WHERE store_id = ? AND created_at >= ? AND created_at < ? ORDER BY id DESC LIMIT 500').all(store.id, a, b)
    .map((e) => ({ ...e, type: e.kind === 'sale' ? (e.available_at > t ? 'sale_pending' : 'sale') : e.kind }))
    .concat(adRows(store.id, a, b).map((e) => ({ ...e, type: e.kind, available_at: e.created_at })))
    .concat(refundRows(store.id, a, b).map((e) => ({ ...e, type: 'refund', available_at: e.created_at }))).sort((x, y) => y.created_at - x.created_at);
  if (LEDGER_KIND[q.type]) list = list.filter((e) => e.type === q.type);
  return list;
}
export function payouts(store, q = {}) {
  const [a, b] = periodRange(q.period || 'all', q.from, q.to);
  let list = db.prepare('SELECT * FROM store_payouts WHERE store_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT 200').all(store.id, a, b);
  if (PAYOUT_STATUS[q.pstatus]) list = list.filter((p) => p.status === q.pstatus);
  return list;
}
export const PAYOUT_METHODS = { card: 'Банковская карта РФ', sbp: 'СБП по номеру телефона', usdt: 'USDT (TRC20)' };
export const PAYOUT_STATUS = { pending: { label: 'В обработке', tone: 'blue' }, paid: { label: 'Выполнен', tone: 'green' }, rejected: { label: 'Отклонён', tone: 'gray' } };

// Сохранённые счета для вывода (как на GGSEL): выбрать из списка, удалить ×, добавить новый
db.exec(`CREATE TABLE IF NOT EXISTS store_payout_accounts (
  id TEXT PRIMARY KEY, store_id TEXT NOT NULL, method TEXT NOT NULL, details TEXT NOT NULL, created_at INTEGER NOT NULL)`);
export const payoutAccounts = (store) => db.prepare('SELECT * FROM store_payout_accounts WHERE store_id = ? ORDER BY created_at DESC').all(store.id);
// разбор 22: у счёта может быть название («Антон», «Сбер») — в списке «Антон •••• 1234»
try { db.exec('ALTER TABLE store_payout_accounts ADD COLUMN title TEXT'); } catch {}
// разбор 23: «Антон (•••• 5566)», «Bybit (T9yD…uWwb)»; без названия — просто «•••• 5566»
try { db.exec('ALTER TABLE store_payouts ADD COLUMN title TEXT'); } catch {}
export const accLabel = (a) => (a.title ? `${a.title} (${maskDetails(a.details, a.method)})` : maskDetails(a.details, a.method));
export function addPayoutAccount(store, body) {
  const method = PAYOUT_METHODS[body?.method] ? body.method : null;
  if (!method) return { ok: false, error: 'Выберите способ вывода.' };
  const details = clean(body.details, 120).replace(/[\s-]/g, '');
  if (!DETAILS_RE[method].test(details)) return { ok: false, error: DETAILS_ERR[method] };
  const title = clean(body.title, 30);
  const ex = db.prepare('SELECT * FROM store_payout_accounts WHERE store_id = ? AND method = ? AND details = ?').get(store.id, method, details);
  if (ex) { if (title && title !== ex.title) db.prepare('UPDATE store_payout_accounts SET title = ? WHERE id = ?').run(title, ex.id); const a = { ...ex, title: title || ex.title }; return { ok: true, account: { id: a.id, method, label: accLabel(a), kind: PAYOUT_METHODS[method] }, existed: true }; }
  if (db.prepare('SELECT COUNT(*) AS n FROM store_payout_accounts WHERE store_id = ?').get(store.id).n >= 20) return { ok: false, error: 'Можно сохранить до 20 счетов. Удалите ненужный.' };
  const a = { id: newId('acc'), store_id: store.id, method, details, title: title || null, created_at: now() };
  db.prepare('INSERT INTO store_payout_accounts (id, store_id, method, details, title, created_at) VALUES (?,?,?,?,?,?)').run(a.id, a.store_id, a.method, a.details, a.title, a.created_at);
  return { ok: true, account: { id: a.id, method, label: accLabel(a), kind: PAYOUT_METHODS[method] } };
}
// разбор 23: карта и телефон — «•••• 1234», кошелёк — первые 4 и последние 4 («T9yD…uWwb»), как пишут биржи
export const maskDetails = (d, method) => { const v = String(d || '').replace(/\s/g, ''); return (method === 'usdt' || /^T\w{20,}$/.test(v)) && v.length > 10 ? `${v.slice(0, 4)}…${v.slice(-4)}` : `**** ${v.slice(-4)}`; }; // разбор 24: Arthur — «Антон (**** 5566)», четыре звёздочки
export function deletePayoutAccount(store, id) {
  return db.prepare('DELETE FROM store_payout_accounts WHERE id = ? AND store_id = ?').run(String(id || ''), store.id).changes > 0;
}
const DETAILS_RE = { card: /^\d{16,19}$/, sbp: /^\+?\d{10,12}$/, usdt: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ };
const DETAILS_ERR = { card: 'Номер карты — 16–19 цифр.', sbp: 'Телефон для СБП — например, +79001234567.', usdt: 'Адрес TRC20 начинается с T и состоит из 34 латинских букв и цифр. Скопируйте его из кошелька или биржи.' };

export function requestPayout(store, body) {
  const amount = num(body.amount);
  let method = PAYOUT_METHODS[body.method] ? body.method : null;
  if (!method) return { ok: false, error: 'Выберите способ вывода.' };
  let details = '';
  const acc = body.account && body.account !== 'new' ? db.prepare('SELECT * FROM store_payout_accounts WHERE id = ? AND store_id = ?').get(String(body.account), store.id) : null;
  let title = clean(body.title, 30) || null;
  if (acc) { method = acc.method; details = acc.details; title = acc.title || null; } else {
    details = clean(body.details, 120).replace(/[\s-]/g, '');
    if (!details) return { ok: false, error: 'Выберите счёт для вывода или добавьте новый.' };
    if (!DETAILS_RE[method].test(details)) return { ok: false, error: DETAILS_ERR[method] };
  }
  if (!(amount >= PAYOUT_MIN)) return { ok: false, error: `Минимальная сумма вывода — ${PAYOUT_MIN} ₽.` };
  if (amount > PAYOUT_MAX * (1 + (Number(setting('finance_payout_fee_pct')) || 0) / 100) + 1) return { ok: false, error: `Максимальная сумма за один вывод — ${PAYOUT_MAX} ₽ на карту.` };
  return tx(() => {
    const b = balance(store);
    if (amount > b.available + 0.001) return { ok: false, error: `На балансе доступно ${b.available} ₽.` };
    if (db.prepare("SELECT 1 FROM store_payouts WHERE store_id = ? AND status = 'pending'").get(store.id)) return { ok: false, error: 'Предыдущая заявка ещё в обработке. Дождитесь её, и можно будет создать новую.' };
    const id = newId('pay'); const t = now();
    if (!acc && !db.prepare('SELECT 1 FROM store_payout_accounts WHERE store_id = ? AND method = ? AND details = ?').get(store.id, method, details)) {
      db.prepare('INSERT INTO store_payout_accounts (id, store_id, method, details, title, created_at) VALUES (?,?,?,?,?,?)').run(newId('acc'), store.id, method, details, title, t);
    }
    db.prepare('INSERT INTO store_payouts (id, store_id, amount, method, details, title, created_at) VALUES (?,?,?,?,?,?,?)').run(id, store.id, amount, method, details, title, t);
    db.prepare("INSERT INTO store_ledger (store_id, kind, amount, payout_id, note, available_at, created_at) VALUES (?, 'payout', ?, ?, ?, ?, ?)")
      .run(store.id, -amount, id, PAYOUT_METHODS[method], t, t);
    return { ok: true };
  });
}

export const allPayouts = () => db.prepare(`SELECT p.*, s.name AS store_name, u.email FROM store_payouts p JOIN stores s ON s.id = p.store_id
  JOIN users u ON u.id = s.owner_user_id ORDER BY (p.status = 'pending') DESC, p.created_at DESC LIMIT 200`).all();
export function processPayout(id, action, note) {
  return tx(() => {
    const p = db.prepare('SELECT * FROM store_payouts WHERE id = ?').get(String(id || ''));
    if (!p || p.status !== 'pending') return { ok: false };
    const t = now();
    if (action === 'paid') {
      db.prepare("UPDATE store_payouts SET status = 'paid', processed_at = ?, admin_note = ? WHERE id = ?").run(t, clean(note, 200) || null, p.id);
      event(p.store_id, 'finance', `Вывод отправлен: ${p.amount} ₽`);
    } else {
      db.prepare("UPDATE store_payouts SET status = 'rejected', processed_at = ?, admin_note = ? WHERE id = ?").run(t, clean(note, 200) || null, p.id);
      db.prepare("INSERT INTO store_ledger (store_id, kind, amount, payout_id, note, available_at, created_at) VALUES (?, 'payout_return', ?, ?, ?, ?, ?)")
        .run(p.store_id, p.amount, p.id, 'Заявка отклонена, деньги вернулись на баланс', t, t);
      event(p.store_id, 'finance', `Заявка на вывод отклонена: ${p.amount} ₽`, clean(note, 200) || null);
    }
    return { ok: true };
  });
}

// ---------- Дашборд (блок 4) ----------
const DPERIODS = { today: 'Сегодня', d7: '7 дней', d30: '30 дней', m3: '3 месяца', m6: '6 месяцев', y1: 'Год' };
export { DPERIODS };
function dashRange(q) {
  const t = now(); const today = dayStart(t);
  if (/^\d{4}-\d{2}$/.test(q.month || '')) {
    const [y, m] = q.month.split('-').map(Number);
    const a = Date.UTC(y, m - 1, 1) - MSK; const b = Date.UTC(y, m, 1) - MSK;
    return { a, b, prevA: Date.UTC(y, m - 2, 1) - MSK, prevB: a, gran: 'day', month: q.month };
  }
  // разбор 18: свой период из календаря (from–to, даты по Москве)
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '') && /^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) {
    let a = Date.parse(`${q.from}T00:00:00Z`) - MSK; let b = Date.parse(`${q.to}T00:00:00Z`) - MSK + 86_400_000;
    if (b < a) [a, b] = [b - 86_400_000, a + 86_400_000];
    b = Math.min(b, t + 1); const days = Math.max(1, Math.round((b - a) / 86_400_000)); const len = b - a;
    return { a, b, prevA: a - len, prevB: a, gran: days <= 1 ? 'hour' : days <= 31 ? 'day' : days <= 182 ? 'week' : 'month', from: q.from, to: q.to };
  }
  const key = DPERIODS[q.period] ? q.period : 'd30';
  const days = { d7: 7, d30: 30, m3: 91, m6: 182, y1: 365 }[key];
  if (key === 'today') return { a: today, b: t + 1, prevA: today - 86_400_000, prevB: today, gran: 'hour', key };
  const a = today - (days - 1) * 86_400_000; const len = t + 1 - a;
  return { a, b: t + 1, prevA: a - len, prevB: a, gran: days <= 31 ? 'day' : days <= 182 ? 'week' : 'month', key };
}
function buckets(r) {
  const out = [];
  if (r.gran === 'hour') { for (let h = r.a; h < r.b; h += 3_600_000) out.push([h, h + 3_600_000]); return out; }
  if (r.gran === 'day') { for (let d = r.a; d < r.b; d += 86_400_000) out.push([d, d + 86_400_000]); return out; }
  if (r.gran === 'week') { for (let d = r.a; d < r.b; d += 7 * 86_400_000) out.push([d, Math.min(d + 7 * 86_400_000, r.b)]); return out; }
  let d = new Date(r.a + MSK);
  while (d.getTime() - MSK < r.b) {
    const s = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - MSK; const e = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - MSK;
    out.push([Math.max(s, r.a), Math.min(e, r.b)]); d = new Date(e + MSK);
  }
  return out;
}
export function dashboard(store, q = {}) {
  autoComplete();
  const r = dashRange(q);
  const pids = [].concat(q.products ?? []).filter(Boolean).map(String);
  const allP = productOptions(store.id);
  const pf = pids.length ? `AND store_product_id IN (${pids.map(() => '?').join(',')})` : '';
  const sf = pids.length ? `AND product_id IN (${pids.map(() => '?').join(',')})` : '';
  const ord = (a, b) => db.prepare(`SELECT created_at, amount, store_product_id FROM orders WHERE store_id = ? AND created_at >= ? AND created_at < ? AND status != 'refunded' ${pf}`).all(store.id, a, b, ...pids);
  const stat = (a, b) => db.prepare(`SELECT day, SUM(views) AS v, SUM(checkouts) AS c FROM store_product_stats WHERE product_id IN (SELECT id FROM store_products WHERE store_id = ?) ${sf}
    AND day >= ? AND day < ? GROUP BY day`).all(store.id, ...pids, dayStart(a), b);
  const sum = (rows, k) => rows.reduce((s, x) => s + (x[k] || 0), 0);
  const cur = ord(r.a, r.b); const prev = ord(r.prevA, r.prevB);
  const cs = stat(r.a, r.b); const ps = stat(r.prevA, r.prevB);
  const m = (o, s) => { const views = sum(s, 'v'); const n = o.length; return { gmv: round2(sum(o, 'amount')), sales: n, views, checkouts: sum(s, 'c'), cr: views ? round2(n / views * 100) : null }; };
  const c = m(cur, cs); const p = m(prev, ps);
  const pct = (x, y) => (x == null || y == null ? null : y === 0 ? (x === 0 ? 0 : null) : round2((x - y) / y * 100));
  const series = buckets(r).map(([a, b]) => {
    const o = cur.filter((x) => x.created_at >= a && x.created_at < b);
    const s = cs.filter((x) => x.day >= dayStart(a) && x.day < b);
    const views = sum(s, 'v');
    return { t: a, gmv: round2(sum(o, 'amount')), orders: o.length, checkouts: sum(s, 'c'), views, cr: views ? round2(o.length / views * 100) : null };
  });
  const byP = {};
  cur.forEach((x) => { byP[x.store_product_id] = (byP[x.store_product_id] || 0) + x.amount; });
  const titles = Object.fromEntries(allP.map((x) => [x.id, x.title]));
  const top = Object.entries(byP).sort((x, y) => y[1] - x[1]);
  const pie = top.slice(0, 5).map(([id, v]) => ({ label: titles[id] || 'Товар', value: round2(v), orders: cur.filter((x) => x.store_product_id === id).length }));
  const rest = top.slice(5).reduce((s, x) => s + x[1], 0);
  if (rest) pie.push({ label: 'Остальные', value: round2(rest), orders: 0 });
  const toDeliver = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND status = 'paid'").get(store.id).n;
  const disputes = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND status = 'dispute'").get(store.id).n;
  const empty = db.prepare(`SELECT COUNT(*) AS n FROM store_products p WHERE p.store_id = ? AND p.status = 'active' AND ((p.delivery_type = 'auto' AND p.link_url IS NULL
    AND NOT EXISTS (SELECT 1 FROM store_stock k WHERE k.product_id = p.id AND k.sold_at IS NULL)) OR (p.delivery_type = 'manual' AND p.stock_mode = 'limited' AND COALESCE(p.stock_limit, 0) <= 0))`).get(store.id).n;
  return { range: r, cur: c, change: { gmv: pct(c.gmv, p.gmv), sales: pct(c.sales, p.sales), views: pct(c.views, p.views), cr: pct(c.cr, p.cr) },
    series, pie, products: allP, selected: pids, attention: { toDeliver, disputes, unread: unreadTotal(store), empty }, balance: balance(store) };
}

// ---------- Журнал доступа продавца (заявка и входы в кабинет): IP, устройство, время ----------
db.exec(`
CREATE TABLE IF NOT EXISTS seller_access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  store_id TEXT,
  event TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  session TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS seller_access_user ON seller_access_log(user_id, created_at);
`);
export function logAccess(req, event, storeId = null) {
  if (!setting('security_seller_ip_log')) return;
  const ip = String(clientIp(req) || '').slice(0, 64);
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const sess = String(req.user?.sid || '').slice(0, 16);
  if (event === 'enter' && db.prepare('SELECT 1 FROM seller_access_log WHERE user_id = ? AND event = ? AND session = ? AND ip = ? AND created_at > ?')
    .get(req.user.id, event, sess, ip, now() - 6 * 3_600_000)) return;
  db.prepare('INSERT INTO seller_access_log (user_id, store_id, event, ip, user_agent, session, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(req.user.id, storeId, event, ip, ua, sess, now());
}
export const accessLog = (limit = 200) => db.prepare(`SELECT l.*, u.email, s.name AS store_name FROM seller_access_log l JOIN users u ON u.id = l.user_id
  LEFT JOIN stores s ON s.id = l.store_id ORDER BY l.id DESC LIMIT ?`).all(limit);
export const allStores = () => db.prepare(`SELECT s.*, u.email, (SELECT COUNT(*) FROM store_products p WHERE p.store_id = s.id AND p.status = 'active') AS active_products,
  (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id) AS orders_count FROM stores s JOIN users u ON u.id = s.owner_user_id ORDER BY s.created_at DESC`).all();

// Новые заказы: значок в меню «Заказы» гаснет, когда продавец открыл список заказов или чат заказа
const SEEN_ST = "('paid','delivered','completed','dispute','refunding','refunded')";
export const newOrders = (store) => db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND seller_seen_at IS NULL AND status IN ${SEEN_ST}`).get(store.id).n;
export function markOrdersSeen(store, orderId = null) {
  if (orderId) db.prepare('UPDATE orders SET seller_seen_at = COALESCE(seller_seen_at, ?), seller_opened_at = COALESCE(seller_opened_at, ?) WHERE id = ? AND store_id = ?').run(Date.now(), Date.now(), orderId, store.id);
  else db.prepare(`UPDATE orders SET seller_seen_at = ? WHERE store_id = ? AND seller_seen_at IS NULL AND status IN ${SEEN_ST}`).run(Date.now(), store.id);
}
// Реклама списывает ставку в 00:00 только если хватает баланса (разбор 9)
setBalanceFn((storeId) => balance({ id: storeId }).available);
