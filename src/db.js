import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_verified_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_codes_email ON auth_codes(email, created_at);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- S.4.3 / S.7.2: собственный идентификатор RESET + связь с Digiseller.
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  digiseller_id INTEGER,
  digiseller_seller_id TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'hidden' CHECK (visibility IN ('visible','hidden')),
  title TEXT,
  short TEXT,
  description TEXT,
  limitations TEXT,
  delivery TEXT,
  instruction TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  variant_map TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- S.7.1: таблица постоянных переходов при смене адреса
CREATE TABLE IF NOT EXISTS slug_redirects (
  old_slug TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS product_cache (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  data TEXT,
  error TEXT,
  fetched_at INTEGER NOT NULL
);

-- Попытки перехода к оплате. Это НЕ покупки (S.4.3).
CREATE TABLE IF NOT EXISTS checkout_attempts (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  product_id TEXT NOT NULL REFERENCES products(id),
  user_id TEXT,
  options TEXT NOT NULL,
  price REAL,
  currency TEXT,
  id_po TEXT,
  pay_url TEXT,
  status TEXT NOT NULL,
  error TEXT,
  created_at INTEGER NOT NULL
);

-- Подтверждённые сервером заказы. Пара (source, external_id) уникальна (S.7.3).
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  product_id TEXT REFERENCES products(id),
  external_product_id TEXT,
  variant TEXT,
  amount REAL,
  currency TEXT,
  status TEXT NOT NULL,
  refunded INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT,
  user_id TEXT REFERENCES users(id),
  linked_via TEXT,
  raw TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (source, external_id)
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  product_id TEXT REFERENCES products(id),
  rating_type TEXT NOT NULL,       -- исходная шкала источника: good / bad
  text TEXT,
  review_date TEXT,
  author_public TEXT,
  seller_reply TEXT,
  deleted_at INTEGER,
  updated_at INTEGER NOT NULL,
  UNIQUE (source, external_id)
);

-- S.5.2: агрегаты хранятся с охватом и датой отсечения, без создания покупок.
CREATE TABLE IF NOT EXISTS stats_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES products(id),
  source TEXT NOT NULL,
  metric TEXT NOT NULL,            -- sales_count | reviews_good | reviews_bad ...
  value INTEGER NOT NULL,
  coverage TEXT NOT NULL,          -- например 'digiseller:all_time:product'
  cutoff_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  ok INTEGER NOT NULL,
  details TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  email TEXT NOT NULL,
  product_id TEXT REFERENCES products(id),
  order_id TEXT REFERENCES orders(id),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  delivered_at INTEGER,
  delivery_error TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ticket_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id TEXT NOT NULL REFERENCES tickets(id),
  body TEXT NOT NULL,
  sent_at INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL
);
`);

export const now = () => Date.now();
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
// Номер заказа для людей: только цифры, 9 знаков, всегда одинаковый для одного id
export const orderNo = (id) => { let h = 2166136261; for (const c of String(id)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return String(100000000 + (h % 900000000)); };
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- Каталог: категории + доп. поля товаров ----------
db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short TEXT,
  theme TEXT NOT NULL DEFAULT 'default',   -- default | vice (палитра GTA)
  banner_image TEXT,
  chip_attr TEXT,                           -- характеристика для быстрых фильтров (напр. «Платформа»)
  sort INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'visible' CHECK (visibility IN ('visible','hidden')),
  created_at INTEGER NOT NULL
);
`);
function addColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumn('products', 'category_id', 'TEXT REFERENCES categories(id)');
addColumn('products', 'kind', 'TEXT');                 // «Ключ», «Активация», «Пополнение»…
addColumn('products', 'badge', 'TEXT');                // короткая плашка на карточке
addColumn('products', 'attrs', "TEXT NOT NULL DEFAULT '{}'"); // {"Платформа":"PlayStation","Регион":"Турция"}
addColumn('products', 'featured', 'INTEGER NOT NULL DEFAULT 0'); // показывать на главной
addColumn('categories', 'parent_id', 'TEXT');           // подкатегория (L3) → категория (L2); пусто — верхний уровень
addColumn('categories', 'chips', 'TEXT');
// Вид страницы категории (решение Arthur 01.12, по образцу GGSEL): 'game' — страница игры с типами товара и «Все предложения», иначе — раздел с плитками
addColumn('categories', 'layout', 'TEXT');
addColumn('categories', 'cover', 'TEXT');                // картинка раздела/игры (плитка в разделе, обложка на странице игры)
addColumn('categories', 'about', 'TEXT');                // описание игры, свёрнуто под «Подробнее»
addColumn('categories', 'cross_sell', 'TEXT');           // подсказка-кросс-продажа: «Текст | /ссылка | Кнопка»
addColumn('categories', 'leaders', 'TEXT');              // лидер-блок: адреса товаров (до 3), по строке
addColumn('categories', 'also_in', 'TEXT');              // где ещё показывать категорию: адреса других разделов (жанры, платформы), по строке               // 1.7.2.1: чипы-подборки, по строке: «Название» или «Название = запрос»

// Дерево каталога (Arthur 02.12): раздел → игра/сервис → тип товара; комиссия — у типа товара.
// Один раз: если раздела «Игры на телефон» ещё нет. Старые разделы сохраняют id и адреса (GTA, Игры, Пополнение, Подписки).
function seedCatalogTree(tree) {
  if (!tree?.sections?.length || db.prepare("SELECT 1 FROM categories WHERE id = 'sec_mobile'").get()) return;
  addColumn('categories', 'fee_pct', 'REAL');
  const has = (id) => db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id);
  const slugTaken = (slug) => db.prepare('SELECT 1 FROM categories WHERE slug = ?').get(slug);
  const free = (slug) => { let s = slug || 'cat'; for (let i = 2; slugTaken(s); i++) s = `${slug}-${i}`; return s; };
  const ins = db.prepare('INSERT INTO categories (id, slug, name, theme, sort, visibility, parent_id, layout, also_in, short, fee_pct, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const fees = { keys: 2, dlc: 2, activation: 2, currency: 2, items: 2, pass: 2, topup: 2, cards: 2, api: 2, license: 2, gifts: 2, skins: 4, subs: 4, coach: 5, accounts: 10, rent: 10, offline: 10, shared: 10, gtamoney: 10, boost: 10, smm: 10, services: 10 };
  tx(() => {
    tree.sections.forEach((sec, i) => {
      if (has(sec.id)) db.prepare('UPDATE categories SET name = ?, parent_id = NULL, sort = ? WHERE id = ?').run(sec.name, i, sec.id);
      else ins.run(sec.id, free(sec.slug), sec.name, 'default', i, 'visible', null, null, null, null, null, now());
    });
    // GTA — игра внутри «Игр на ПК», Подписки — внутри «Пополнения и подписок»
    if (has('cat_gta')) db.prepare("UPDATE categories SET parent_id = 'cat_games', layout = 'game', also_in = 'console', sort = 0 WHERE id = 'cat_gta'").run();
    if (has('cat_subs')) db.prepare("UPDATE categories SET parent_id = 'cat_topup', sort = 999 WHERE id = 'cat_subs'").run();
    const typeFee = { 'gta-keys': 2, 'gta-money': 10, 'gta-boost': 10, 'games-steam': 2, 'games-ps': 2, 'topup-steam': 2, 'topup-psn': 2 };
    for (const [slug, f] of Object.entries(typeFee)) db.prepare('UPDATE categories SET fee_pct = COALESCE(fee_pct, ?) WHERE slug = ?').run(f, slug);
    for (const sec of tree.sections) {
      sec.items.forEach((it, i) => {
        if (it.name === 'GTA' && has('cat_gta')) { // у GTA уже есть ключи, деньги и прокачка — добавляем остальные типы
          it.types.filter((t) => !['keys', 'gtamoney', 'boost'].includes(t)).forEach((t, k) => { if (!has(`cat_gta__${t}`)) ins.run(`cat_gta__${t}`, free(`gta-${t}`), tree.types[t]?.name || t, 'vice', 3 + k, 'visible', 'cat_gta', null, null, null, fees[t] ?? null, now()); });
          return;
        }
        const gid = `g_${it.slug.replace(/-/g, '_')}`.slice(0, 60); if (has(gid)) return;
        const gslug = free(it.slug);
        ins.run(gid, gslug, it.name, 'default', i + 1, 'visible', sec.id, 'game', it.also?.length ? it.also.join('\n') : null, it.note || null, null, now());
        it.types.forEach((t, k) => ins.run(`${gid}__${t}`.slice(0, 80), free(`${gslug}-${t}`), tree.types[t]?.name || t, 'default', k, 'visible', gid, null, null, null, fees[t] ?? null, now()));
      });
    }
  });
}

// Разбор 12 (решение Arthur): у GTA пять типов — ключи, прокачка (вместе с деньгами), аккаунты, аренда, карты пополнения.
// Для старых баз: деньги переносим в прокачку, лишние типы прячем (товары из них — в ближайший тип).
function gtaFiveTypes() {
  const has = (id) => db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id);
  if (!has('sub_gta_boost')) return;
  tx(() => {
    db.prepare("UPDATE categories SET name = 'Прокачка и деньги' WHERE id = 'sub_gta_boost' AND name = 'Прокачка аккаунта'").run();
    const move = [['sub_gta_money', 'sub_gta_boost'], ['cat_gta__gtamoney', 'sub_gta_boost'], ['cat_gta__dlc', 'sub_gta_keys'], ['cat_gta__activation', 'sub_gta_boost'], ['cat_gta__offline', 'cat_gta__accounts']];
    for (const [from, to] of move) {
      if (!has(from)) continue;
      if (has(to)) db.prepare('UPDATE products SET category_id = ? WHERE category_id = ?').run(to, from);
      if (has(to)) try { db.prepare('UPDATE store_products SET category_id = ? WHERE category_id = ?').run(to, from); } catch {}
      db.prepare("UPDATE categories SET visibility = 'hidden' WHERE id = ?").run(from);
    }
  });
}

// Разбор 11 (решение Arthur): «Пополнение и подписки» → «Пополнение»; подписки (Spotify, Netflix…) — в новом разделе «Сервисы».
// Один раз и безопасно: если раздел уже есть, ничего не трогаем — дальше разделы правят в админке.
function splitServices(tree) {
  const svc = tree?.sections?.find((x) => x.id === 'sec_services');
  if (!svc || !db.prepare("SELECT 1 FROM categories WHERE id = 'cat_topup'").get() || db.prepare("SELECT 1 FROM categories WHERE id = 'sec_services'").get()) return;
  tx(() => {
    db.prepare("UPDATE categories SET name = 'Пополнение' WHERE id = 'cat_topup' AND name = 'Пополнение и подписки'").run();
    const sort = db.prepare("SELECT sort FROM categories WHERE id = 'cat_topup'").get().sort;
    db.prepare('UPDATE categories SET sort = sort + 1 WHERE parent_id IS NULL AND sort > ?').run(sort);
    const slug = db.prepare("SELECT 1 FROM categories WHERE slug = 'services'").get() ? 'services-subs' : 'services';
    db.prepare("INSERT INTO categories (id, slug, name, theme, sort, visibility, parent_id, created_at) VALUES ('sec_services', ?, 'Сервисы', 'default', ?, 'visible', NULL, ?)").run(slug, sort + 1, now());
    const mv = db.prepare("UPDATE categories SET parent_id = 'sec_services' WHERE id = ? AND parent_id = 'cat_topup'");
    for (const it of svc.items) mv.run(`g_${it.slug.replace(/-/g, '_')}`.slice(0, 60));
    mv.run('cat_subs');
  });
}

// Первичное наполнение категорий и товаров из config/*.json (только если таблицы пусты).
export function seedProducts() {
  const readCfg = (name) => { try { return JSON.parse(fs.readFileSync(path.join(config.root, 'config', name), 'utf8')); } catch { return []; } };
  if (db.prepare('SELECT COUNT(*) AS n FROM categories').get().n === 0) {
    const ins = db.prepare('INSERT INTO categories (id, slug, name, short, theme, banner_image, chip_attr, sort, visibility, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
    tx(() => readCfg('categories.json').forEach((c, i) => ins.run(c.id || newId('cat'), c.slug, c.name, c.short ?? null, c.theme ?? 'default',
      c.banner_image ?? null, c.chip_attr ?? null, c.sort ?? i, c.visibility ?? 'visible', now())));
  }
  // Демо и предпросмотр: подкатегории, чтобы было видно рекламу в подкатегории и каскад в категорию
  if (config.demo && !db.prepare('SELECT 1 FROM categories WHERE parent_id IS NOT NULL LIMIT 1').get()) {
    const ins = db.prepare('INSERT OR IGNORE INTO categories (id, slug, name, short, theme, sort, visibility, parent_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
    const subs = [['cat_gta', 'gta-keys', 'Ключи GTA VI', 'vice'], ['cat_gta', 'gta-boost', 'Прокачка и деньги', 'vice'],
      ['cat_games', 'games-steam', 'Ключи Steam', 'default'], ['cat_games', 'games-ps', 'Игры PlayStation', 'default'],
      ['cat_topup', 'topup-steam', 'Пополнение Steam', 'default'], ['cat_topup', 'topup-psn', 'Пополнение PSN', 'default']];
    tx(() => subs.forEach(([parent, slug, name, theme], i) => { if (db.prepare('SELECT 1 FROM categories WHERE id = ?').get(parent)) ins.run(`sub_${slug.replace(/-/g, '_')}`, slug, name, null, theme, i, 'visible', parent, now()); }));
  }
  // Демо: чипы-подборки для разделов без подкатегорий (1.7.2.1, режим B)
  if (config.demo) {
    const set = db.prepare("UPDATE categories SET chips = ? WHERE slug = ? AND (chips IS NULL OR chips = '')");
    set.run('ChatGPT\nClaude\nSpotify\nGame Pass = Game Pass\nНа ваш аккаунт = на ваш аккаунт\n1 месяц\n3 месяца', 'subscriptions');
    set.run('PS5\nXbox\nPC\nТурция\nАргентина\nDeluxe = Deluxe', 'gta-keys');
    // Страница игры GTA (как у GGSEL) и плитки разделов; GTA и Пополнение PSN показываются ещё и в «Играх»
    const view = db.prepare('UPDATE categories SET layout = COALESCE(layout, ?), cover = COALESCE(cover, ?), about = COALESCE(about, ?), cross_sell = COALESCE(cross_sell, ?), also_in = COALESCE(also_in, ?) WHERE slug = ?');
    view.run('game', '/static/img/tiles/gta.webp', 'Grand Theft Auto VI возвращает серию в Вайс-Сити. Здесь всё для игры в одном месте: ключи для PlayStation, Xbox и PC, деньги для GTA Online и прокачка аккаунта. Выберите тип товара — ниже появятся все предложения продавцов, от самых популярных.', null, 'games', 'gta');
    view.run(null, '/static/img/tiles/gta.webp', null, 'Хотите сразу прокачанный аккаунт? | /c/gta-boost | Смотреть', null, 'gta-keys');
    view.run(null, '/static/img/tiles/gta.webp', null, null, null, 'gta-boost');
    view.run(null, '/static/img/tiles/steam.webp', null, null, null, 'games-steam');
    view.run(null, '/static/img/tiles/ps.webp', null, null, null, 'games-ps');
    view.run(null, '/static/img/tiles/steam.webp', null, null, null, 'topup-steam');
    view.run(null, '/static/img/tiles/ps.webp', null, null, 'games', 'topup-psn');
    view.run(null, '/static/img/tiles/gta.webp', null, null, null, 'gta');
    view.run(null, '/static/img/tiles/xbox.webp', null, null, null, 'games');
    view.run(null, '/static/img/tiles/steam.webp', null, null, null, 'topup');
    view.run(null, '/static/img/tiles/gpt.webp', null, null, null, 'subscriptions');
  }
  seedCatalogTree(readCfg('catalog-tree.json'));
  splitServices(readCfg('catalog-tree.json'));
  gtaFiveTypes();
  if (db.prepare('SELECT COUNT(*) AS n FROM products').get().n > 0) return;
  const list = readCfg('products.json');
  const ins = db.prepare(`INSERT INTO products
    (id, slug, digiseller_id, digiseller_seller_id, sort, visibility, title, short, description, limitations, delivery, instruction, images, variant_map,
     category_id, kind, badge, attrs, featured, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  tx(() => list.forEach((p, i) => ins.run(
    p.id || newId('rst'), p.slug, p.digiseller_id ?? null, p.digiseller_seller_id ?? null,
    p.sort ?? i, p.visibility ?? 'hidden', p.title ?? null, p.short ?? null, p.description ?? null,
    p.limitations ?? null, p.delivery ?? null, p.instruction ?? null,
    JSON.stringify(p.images ?? []), JSON.stringify(p.variant_map ?? {}),
    p.category_id ?? null, p.kind ?? null, p.badge ?? null, JSON.stringify(p.attrs ?? {}), p.featured ? 1 : 0, now(), now(),
  )));
}

// ---------- Кабинет покупателя (MVP 2, блок 2) ----------
addColumn('users', 'nickname', 'TEXT');
addColumn('users', 'avatar', 'TEXT');
addColumn('users', 'deleted_at', 'INTEGER');
addColumn('users', 'blocked_at', 'INTEGER');           // блокировка из админки: все сессии завершены, вход закрыт
addColumn('users', 'limited_at', 'INTEGER');           // ограничение из админки: нельзя покупать и писать, вход открыт
addColumn('users', 'limit_reason', 'TEXT');
addColumn('users', 'name', 'TEXT');
addColumn('users', 'birthdate', 'TEXT');
addColumn('users', 'gender', 'TEXT');                      // male | female | null
addColumn('users', 'phone', 'TEXT');
addColumn('users', 'marketing_opt_in', 'INTEGER NOT NULL DEFAULT 0');
addColumn('orders', 'delivered_at', 'TEXT');
addColumn('orders', 'completed_at', 'TEXT');
db.exec(`
-- 2.12: избранное покупателя (товары). Без дублей: пара (user_id, product_slug) уникальна.
CREATE TABLE IF NOT EXISTS favorites (
  user_id TEXT NOT NULL REFERENCES users(id),
  product_slug TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, product_slug)
);
-- 2.11.4: отзыв на покупку (per_item: один отзыв на заказ из одной позиции)
CREATE TABLE IF NOT EXISTS order_reviews (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  text TEXT,
  created_at INTEGER NOT NULL
);
`);
addColumn('order_reviews', 'final', 'INTEGER NOT NULL DEFAULT 0'); // после 7 дней: одно повышение оценки, дальше менять нельзя (решение 30.11)

// 2.11.3: чат по заказу (покупатель ↔ продавец). read_at — когда прочитал получатель.
db.exec(`
CREATE TABLE IF NOT EXISTS order_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id),
  sender TEXT NOT NULL CHECK (sender IN ('buyer','seller','system')),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS order_messages_order ON order_messages(order_id, id);
`);
