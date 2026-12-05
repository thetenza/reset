// Админка: общие таблицы, сотрудники, журнал действий, состояние обращений.
import { db, now } from '../db.js';
import { config } from '../config.js';
import { setting } from '../settings.js';
import { clientIp } from '../ratelimit.js';
import '../seller.js'; // сначала таблицы магазинов, потом наши колонки

db.exec(`
CREATE TABLE IF NOT EXISTS admin_staff (email TEXT PRIMARY KEY, nick TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'orange', added_by TEXT, created_at INTEGER NOT NULL, removed_at INTEGER);
CREATE TABLE IF NOT EXISTS admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, area TEXT, target_type TEXT, target_id TEXT, target_label TEXT,
  reason TEXT, before TEXT, after TEXT, ip TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS admin_audit_time ON admin_audit(created_at);
CREATE TABLE IF NOT EXISTS forbidden_words (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT NOT NULL UNIQUE, action TEXT NOT NULL DEFAULT 'review', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reply_templates (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'all', sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS site_content (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, actor TEXT);
CREATE TABLE IF NOT EXISTS admin_cases (ref TEXT PRIMARY KEY, done_at INTEGER, assignee TEXT, outcome TEXT, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS admin_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL, actor TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS admin_notes_ref ON admin_notes(ref, id);
CREATE TABLE IF NOT EXISTS user_logins (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, ip TEXT, user_agent TEXT, session TEXT, created_at INTEGER NOT NULL, last_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS user_logins_user ON user_logins(user_id, id);
CREATE INDEX IF NOT EXISTS user_logins_ip ON user_logins(ip);
`);
const addCol = (t, c, def) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
addCol('users', 'blocked_reason', 'TEXT');
addCol('admin_cases', 'folder', 'INTEGER');            // свой раздел в «Обращениях»
db.exec('CREATE TABLE IF NOT EXISTS support_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)');
addCol('stores', 'fee_pct', 'REAL');
addCol('stores', 'block_reason', 'TEXT');
addCol('categories', 'fee_pct', 'REAL');
addCol('categories', 'aliases', 'TEXT');
addCol('categories', 'seo_title', 'TEXT');
addCol('categories', 'seo_desc', 'TEXT');
addCol('order_reviews', 'hidden_at', 'INTEGER');
addCol('order_reviews', 'hidden_reason', 'TEXT');
addCol('store_products', 'mod_checked_at', 'INTEGER');
addCol('store_products', 'mod_auto_at', 'INTEGER');
addCol('stores', 'limit_reason', 'TEXT');
addCol('users', 'deleted_by_admin_at', 'INTEGER');
addCol('users', 'buyer_blocked_at', 'INTEGER');
db.exec(`CREATE TABLE IF NOT EXISTS mod_history (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id TEXT NOT NULL, store_id TEXT, action TEXT NOT NULL, reason TEXT, note TEXT, actor TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mod_history_p ON mod_history(product_id, id);
CREATE INDEX IF NOT EXISTS mod_history_s ON mod_history(store_id, id);
CREATE TABLE IF NOT EXISTS blocked_ips (ip TEXT PRIMARY KEY, reason TEXT, actor TEXT, user_id TEXT, created_at INTEGER NOT NULL);`);

// Стартовые шаблоны ответов и стоп-слова (только если пусто)
if (!db.prepare('SELECT 1 FROM reply_templates LIMIT 1').get()) {
  const ins = db.prepare('INSERT INTO reply_templates (title, body, kind, sort, created_at) VALUES (?,?,?,?,?)');
  [['Приветствие', 'Здравствуйте! Это поддержка RESET. Уже смотрю ваш вопрос.', 'all'],
    ['Нужен номер заказа', 'Подскажите, пожалуйста, номер заказа. Он есть в разделе «Покупки».', 'buyer'],
    ['Нужно фото или видео', 'Пришлите, пожалуйста, скриншот или видео ошибки. Так мы быстрее разберёмся.', 'buyer'],
    ['Спор: вопрос продавцу', 'Здравствуйте! Покупатель открыл спор по заказу. Опишите, пожалуйста, что и когда было выдано, и приложите доказательства.', 'dispute'],
    ['Спор: решение', 'Мы проверили переписку и выдачу. Решение по спору: ', 'dispute'],
    ['Возврат оформлен', 'Возврат оформлен. Деньги вернутся тем же способом, которым вы платили, обычно за 1–3 рабочих дня.', 'buyer'],
    ['Вопрос решён', 'Рады были помочь! Если появятся вопросы, пишите.', 'all'],
    ['Продавцу: выплаты', 'Выплаты пока делаем вручную. Заявка обрабатывается в течение суток.', 'seller'],
  ].forEach(([t, b, k], i) => ins.run(t, b, k, i, now()));
}
if (!db.prepare('SELECT 1 FROM forbidden_words LIMIT 1').get()) {
  const ins = db.prepare('INSERT OR IGNORE INTO forbidden_words (word, action, created_at) VALUES (?,?,?)');
  [['telegram', 'review'], ['t.me', 'review'], ['whatsapp', 'review'], ['discord.gg', 'review'], ['вне площадки', 'review'], ['кардинг', 'block'], ['взлом', 'review']].forEach(([w, a]) => ins.run(w, a, now()));
}
// Разбор 11.43: расширенный список — наркотики, документы, обнал, вредоносные программы (добавляется один раз).
// Слова из игр («оружие», «казино», «патроны» — скины и GTA) не берём, иначе будут ложные снятия.
if (!db.prepare("SELECT 1 FROM forbidden_words WHERE word = 'наркотик'").get()) {
  const ins = db.prepare('INSERT OR IGNORE INTO forbidden_words (word, action, created_at) VALUES (?,?,?)');
  const BLOCK = ['наркотик', 'закладк', 'мефедрон', 'амфетамин', 'кокаин', 'героин', 'марихуан', 'гашиш', 'экстази', 'спайс', 'альфа-pvp', 'психотроп', 'взрывчат', 'водительские права', 'обнал', 'дропы', 'отмыв', 'стиллер', 'стилер', 'малварь', 'троян', 'фишинг', 'ддос', 'ddos', 'ботнет', 'база данных клиентов', 'слив базы', 'детск порн'];
  const REVIEW = ['instagram.com', 'vk.com', 'vk.me', 'wa.me', '@gmail', '@mail.ru', 'перевод на карту', 'оплата напрямую', 'пишите в лс', 'краден', 'поддельн', 'фальшив', 'паспорт', 'боевое оружие', 'aimbot', 'wallhack', 'бан не будет', 'гарантия от бана'];
  BLOCK.forEach((w) => ins.run(w, 'block', now())); REVIEW.forEach((w) => ins.run(w, 'review', now()));
}

// ---------- Сотрудники ----------
export const COLORS = { orange: 'Оранжевый', violet: 'Фиолетовый', blue: 'Синий', sky: 'Голубой', teal: 'Бирюзовый', green: 'Зелёный', lime: 'Салатовый', yellow: 'Жёлтый', amber: 'Янтарный', pink: 'Розовый', magenta: 'Пурпурный', red: 'Красный', brown: 'Коричневый', indigo: 'Индиго', mint: 'Мятный', graphite: 'Графит' };
const COLOR_KEYS = Object.keys(COLORS);
const nickOf = (email) => String(email).split('@')[0].slice(0, 24);
export function staffList() {
  const env = config.adminEmails;
  for (const e of env) if (!db.prepare('SELECT 1 FROM admin_staff WHERE email = ?').get(e)) {
    const n = db.prepare('SELECT COUNT(*) AS n FROM admin_staff').get().n;
    db.prepare('INSERT INTO admin_staff (email, nick, color, created_at) VALUES (?,?,?,?)').run(e, nickOf(e), COLOR_KEYS[n % COLOR_KEYS.length], now());
  }
  return db.prepare('SELECT * FROM admin_staff WHERE removed_at IS NULL ORDER BY created_at').all().map((s) => ({ ...s, owner: env.includes(s.email) }));
}
export function staffOf(email) {
  const e = String(email || '').toLowerCase();
  let s = db.prepare('SELECT * FROM admin_staff WHERE email = ?').get(e);
  if (!s && isAdminEmail(e)) {
    const n = db.prepare('SELECT COUNT(*) AS n FROM admin_staff').get().n;
    db.prepare('INSERT OR IGNORE INTO admin_staff (email, nick, color, created_at) VALUES (?,?,?,?)').run(e, nickOf(e), COLOR_KEYS[n % COLOR_KEYS.length], now());
    s = db.prepare('SELECT * FROM admin_staff WHERE email = ?').get(e);
  }
  return s ? { ...s, owner: config.adminEmails.includes(e) } : { email: e, nick: nickOf(e), color: 'graphite' };
}
// DEMO: на предпросмотре без настроенных админов админка открыта любому вошедшему — чтобы владелец мог посмотреть
export const demoAdmin = () => config.isPreview && config.demo && !config.adminEmails.length;
export function isAdminEmail(email) {
  const e = String(email || '').toLowerCase();
  if (config.adminEmails.includes(e) || demoAdmin()) return true;
  return Boolean(db.prepare('SELECT 1 FROM admin_staff WHERE email = ? AND removed_at IS NULL').get(e));
}
export function saveStaff(actorEmail, { email, nick, color }) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return { ok: false, error: 'Проверьте почту.' };
  const n = String(nick || '').trim().slice(0, 24) || nickOf(e);
  const c = COLORS[color] ? color : 'orange';
  const had = db.prepare('SELECT * FROM admin_staff WHERE email = ?').get(e);
  if (had) db.prepare('UPDATE admin_staff SET nick = ?, color = ?, removed_at = NULL WHERE email = ?').run(n, c, e);
  else db.prepare('INSERT INTO admin_staff (email, nick, color, added_by, created_at) VALUES (?,?,?,?,?)').run(e, n, c, actorEmail, now());
  return { ok: true, created: !had, before: had || null };
}
export function removeStaff(email) {
  const e = String(email || '').toLowerCase();
  if (config.adminEmails.includes(e)) return { ok: false, error: 'Владельца убрать нельзя: он задан в настройках сервера.' };
  db.prepare('UPDATE admin_staff SET removed_at = ? WHERE email = ?').run(now(), e);
  return { ok: true };
}

// ---------- Журнал действий ----------
export function audit(req, action, { area = null, type = null, id = null, label = null, reason = null, before = null, after = null } = {}) {
  db.prepare(`INSERT INTO admin_audit (actor, action, area, target_type, target_id, target_label, reason, before, after, ip, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(req.user.email, action, area, type, id == null ? null : String(id), label, reason || null,
      before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), String(clientIp(req) || '').slice(0, 64), now());
}

// ---------- Входы пользователей (IP и устройство) ----------
export function trackLogin(req) {
  if (!req.user?.sid) return;
  const ip = String(clientIp(req) || '').slice(0, 64); const sess = String(req.user.sid).slice(0, 16);
  const last = db.prepare('SELECT id, ip, last_at FROM user_logins WHERE user_id = ? AND session = ? ORDER BY id DESC LIMIT 1').get(req.user.id, sess);
  if (last && last.ip === ip) { if (now() - last.last_at > 600_000) db.prepare('UPDATE user_logins SET last_at = ? WHERE id = ?').run(now(), last.id); return; }
  db.prepare('INSERT INTO user_logins (user_id, ip, user_agent, session, created_at, last_at) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, ip, String(req.headers['user-agent'] || '').slice(0, 300), sess, now(), now());
}

// ---------- Контент главной ----------
export const content = (key) => { const r = db.prepare('SELECT value FROM site_content WHERE key = ?').get(key); if (!r) return undefined; try { return JSON.parse(r.value); } catch { return undefined; } };
export function saveContent(key, value, actor) {
  db.prepare('INSERT INTO site_content (key, value, updated_at, actor) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, actor = excluded.actor')
    .run(key, JSON.stringify(value), now(), actor);
}
export const resetContent = (key) => db.prepare('DELETE FROM site_content WHERE key = ?').run(key);

// ---------- Стоп-слова ----------
export const words = () => db.prepare('SELECT * FROM forbidden_words ORDER BY word').all();
// Контакты: Telegram, WhatsApp, телефоны, почты, ссылки на другие сайты (своё — reset)
const CONTACTS = [
  [/(?:^|[\s(,:])@[a-z0-9_]{4,32}\b/gi, 'Telegram-ник'],
  [/\b(?:t\.me|telegram\.me|tg:\/\/)\S*/gi, 'ссылка Telegram'],
  [/\b(?:wa\.me|whatsapp|ватсап|вотсап|телеграм\w*|телега|тг канал)\S*/gi, 'мессенджер'],
  [/(?:\+7|\b8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}\b/g, 'телефон'],
  [/\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/gi, 'почта'],
  [/\b(?:https?:\/\/|www\.)(?!(?:[\w-]+\.)*reset)\S+/gi, 'ссылка на другой сайт'],
  [/\b(?:vk\.com|discord\.gg|discord\.com\/invite)\S*/gi, 'ссылка на соцсеть'],
];
export function findContacts(text) {
  if (!text || !setting('moderation_contacts')) return [];
  const out = [];
  for (const [re, label] of CONTACTS) for (const m of String(text).matchAll(re)) { const w = m[0].trim(); if (!out.some((x) => x.word === w)) out.push({ word: w, label, contact: true }); }
  return out.slice(0, 10);
}
export function findWords(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return [];
  const ws = setting('moderation_forbidden_words') ? words().filter((w) => t.includes(w.word.toLowerCase())) : [];
  return [...ws, ...findContacts(text)];
}
export const modLog = (p, action, reason, note, actor) => db.prepare('INSERT INTO mod_history (product_id, store_id, action, reason, note, actor, created_at) VALUES (?,?,?,?,?,?,?)').run(p.id, p.store_id, action, reason || null, note || null, actor || null, now());
export const modHistory = (productId) => db.prepare('SELECT * FROM mod_history WHERE product_id = ? ORDER BY id DESC LIMIT 20').all(productId);
export const storeStrikes = (storeId) => db.prepare("SELECT COUNT(*) AS n FROM mod_history WHERE store_id = ? AND action = 'block'").get(storeId).n;
// ---------- Блокировка IP ----------
export const ipBlocked = (ip) => Boolean(ip && setting('security_ip_block') && db.prepare('SELECT 1 FROM blocked_ips WHERE ip = ?').get(String(ip)));
export const blockedIps = () => db.prepare('SELECT * FROM blocked_ips ORDER BY created_at DESC').all();

// ---------- Обращения: отметка «решено», ответственный ----------
export const caseOf = (ref) => db.prepare('SELECT * FROM admin_cases WHERE ref = ?').get(ref) || null;
export function setCase(ref, patch) {
  const c = caseOf(ref) || { ref, done_at: null, assignee: null, outcome: null, folder: null };
  const n = { ...c, ...patch };
  db.prepare('INSERT INTO admin_cases (ref, done_at, assignee, outcome, folder, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET done_at = excluded.done_at, assignee = excluded.assignee, outcome = excluded.outcome, folder = excluded.folder, updated_at = excluded.updated_at')
    .run(ref, n.done_at, n.assignee, n.outcome, n.folder ?? null, now());
}
// Свои разделы обращений (например «Ждут проверки отзыва»)
export const folders = () => db.prepare('SELECT * FROM support_folders ORDER BY sort, id').all();
export const addFolder = (name) => db.prepare('INSERT INTO support_folders (name, sort, created_at) VALUES (?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM support_folders), ?)').run(name, now()).lastInsertRowid;
export const renameFolder = (id, name) => db.prepare('UPDATE support_folders SET name = ? WHERE id = ?').run(name, id);
export function delFolder(id) { db.prepare('UPDATE admin_cases SET folder = NULL WHERE folder = ?').run(id); db.prepare('DELETE FROM support_folders WHERE id = ?').run(id); }
try { db.exec('ALTER TABLE admin_notes ADD COLUMN edited_at INTEGER'); } catch { /* уже есть */ }
export const notes = (ref) => db.prepare('SELECT * FROM admin_notes WHERE ref = ? ORDER BY id').all(ref);
export const addNote = (ref, actor, body) => db.prepare('INSERT INTO admin_notes (ref, actor, body, created_at) VALUES (?,?,?,?)').run(ref, actor, String(body).trim().slice(0, 2000), now());
try { db.exec('ALTER TABLE reply_templates ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1'); } catch { /* уже есть */ }
export const templates = (all = false) => db.prepare(`SELECT * FROM reply_templates ${all ? '' : 'WHERE enabled = 1'} ORDER BY sort, id`).all();

// ---------- Нагрузка сервера: запросы по минутам (в памяти) и по часам (в базе) ----------
db.exec(`CREATE TABLE IF NOT EXISTS load_hours (hour INTEGER PRIMARY KEY, requests INTEGER NOT NULL, errors INTEGER NOT NULL, ms_sum INTEGER NOT NULL, ms_max INTEGER NOT NULL,
  peak_rpm INTEGER NOT NULL, mem_mb INTEGER NOT NULL, users INTEGER NOT NULL DEFAULT 0)`);
const MIN = 60_000; const HOUR = 3_600_000;
const minutes = new Map(); // начало минуты → { n, err, ms, max }
const visitors = new Map(); // ключ посетителя → время последнего запроса
let hourAcc = null;
function flushHour(h) {
  if (!hourAcc || hourAcc.hour === h) return;
  const a = hourAcc;
  db.prepare(`INSERT INTO load_hours (hour, requests, errors, ms_sum, ms_max, peak_rpm, mem_mb, users) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(hour) DO UPDATE SET requests = requests + excluded.requests, errors = errors + excluded.errors, ms_sum = ms_sum + excluded.ms_sum,
    ms_max = MAX(ms_max, excluded.ms_max), peak_rpm = MAX(peak_rpm, excluded.peak_rpm), mem_mb = MAX(mem_mb, excluded.mem_mb), users = MAX(users, excluded.users)`)
    .run(a.hour, a.n, a.err, a.ms, a.max, a.peak, a.mem, a.users.size);
  hourAcc = null;
}
export function meter(req, res, next) {
  if (req.path.startsWith('/static') || req.path === '/healthz') return next();
  const t0 = process.hrtime.bigint();
  res.on('finish', () => {
    const t = Date.now(); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const m = Math.floor(t / MIN) * MIN; const h = Math.floor(t / HOUR) * HOUR;
    const b = minutes.get(m) || { n: 0, err: 0, ms: 0, max: 0 };
    b.n += 1; b.ms += ms; b.max = Math.max(b.max, ms); if (res.statusCode >= 500) b.err += 1; minutes.set(m, b);
    const who = req.user?.id || clientIp(req) || 'x'; visitors.set(who, t);
    flushHour(h);
    if (!hourAcc) hourAcc = { hour: h, n: 0, err: 0, ms: 0, max: 0, peak: 0, mem: 0, users: new Set() };
    hourAcc.n += 1; hourAcc.ms += Math.round(ms); hourAcc.max = Math.max(hourAcc.max, Math.round(ms)); if (res.statusCode >= 500) hourAcc.err += 1;
    hourAcc.peak = Math.max(hourAcc.peak, b.n); hourAcc.users.add(who);
    hourAcc.mem = Math.max(hourAcc.mem, Math.round(process.memoryUsage().rss / 1048576));
    if (minutes.size > 1500) for (const k of minutes.keys()) { if (k < m - 1440 * MIN) minutes.delete(k); else break; }
    if (visitors.size > 50_000) for (const [k, v] of visitors) if (v < t - 15 * MIN) visitors.delete(k);
  });
  next();
}
// Сводка за последние N минут: запросы в минуту, ошибки, скорость ответа, люди на сайте сейчас (были активны 5 минут)
export function loadNow(span = 60) {
  const t = Date.now(); const cur = Math.floor(t / MIN) * MIN;
  const rows = Array.from({ length: span }, (_, i) => { const k = cur - (span - 1 - i) * MIN; const b = minutes.get(k) || { n: 0, err: 0, ms: 0, max: 0 }; return { t: k, ...b, avg: b.n ? Math.round(b.ms / b.n) : 0 }; });
  let online = 0; for (const v of visitors.values()) if (v > t - 5 * MIN) online += 1;
  return { rows, online };
}
export function loadHours(fromMs) {
  if (hourAcc) flushHour(-1);
  return db.prepare('SELECT * FROM load_hours WHERE hour >= ? ORDER BY hour').all(fromMs);
}

// ---------- Спор: отдельные каналы поддержки с покупателем и с продавцом (ТЗ 11.8.5) ----------
// Покупатель не видит переписку поддержки с продавцом и наоборот. Общий чат заказа остаётся как был.
db.exec(`CREATE TABLE IF NOT EXISTS case_msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, side TEXT NOT NULL, sender TEXT NOT NULL, actor TEXT, body TEXT NOT NULL,
  created_at INTEGER NOT NULL, read_at INTEGER);
CREATE INDEX IF NOT EXISTS case_msgs_o ON case_msgs(order_id, side, id);`);
try { db.exec('ALTER TABLE case_msgs ADD COLUMN images TEXT'); } catch {} // фото в переписке по спору (разбор 7)
export const SIDES = { buyer: 'Покупатель', seller: 'Продавец' };
export const sideMsgs = (orderId, side) => db.prepare('SELECT * FROM case_msgs WHERE order_id = ? AND side = ? ORDER BY id').all(orderId, side);
// sender: support | buyer | seller. Возвращает id сообщения или null
export function sideSay(orderId, side, sender, body, actor = null, at = now(), images = []) {
  const t = String(body || '').trim().slice(0, 2000);
  if ((!t && !images.length) || !SIDES[side] || !['support', side].includes(sender)) return null;
  return Number(db.prepare('INSERT INTO case_msgs (order_id, side, sender, actor, body, created_at, images) VALUES (?,?,?,?,?,?,?)').run(orderId, side, sender, actor, t, at, images.length ? JSON.stringify(images) : null).lastInsertRowid);
}
// Непрочитанные ответы поддержки для покупателя или продавца по заказу
export const sideUnread = (orderId, side) => db.prepare("SELECT COUNT(*) AS n FROM case_msgs WHERE order_id = ? AND side = ? AND sender = 'support' AND read_at IS NULL").get(orderId, side).n;
export const sideRead = (orderId, side) => db.prepare("UPDATE case_msgs SET read_at = ? WHERE order_id = ? AND side = ? AND sender = 'support' AND read_at IS NULL").run(now(), orderId, side);
// Владелец площадки (ADMIN_EMAILS) — может менять чужие заметки
export const isOwner = (email) => config.adminEmails.includes(String(email || '').toLowerCase()) || demoAdmin();
