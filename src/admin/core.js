// Админка: общие таблицы, сотрудники, журнал действий, состояние обращений.
import { db, now } from '../db.js';
import { config } from '../config.js';
import { setting } from '../settings.js';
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
addCol('stores', 'fee_pct', 'REAL');
addCol('stores', 'block_reason', 'TEXT');
addCol('categories', 'fee_pct', 'REAL');
addCol('categories', 'aliases', 'TEXT');
addCol('categories', 'seo_title', 'TEXT');
addCol('categories', 'seo_desc', 'TEXT');
addCol('order_reviews', 'hidden_at', 'INTEGER');
addCol('order_reviews', 'hidden_reason', 'TEXT');
addCol('store_products', 'mod_checked_at', 'INTEGER');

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

// ---------- Сотрудники ----------
export const COLORS = { orange: 'Оранжевый', violet: 'Фиолетовый', blue: 'Синий', sky: 'Голубой', teal: 'Бирюзовый', green: 'Зелёный', yellow: 'Жёлтый', pink: 'Розовый', red: 'Красный', graphite: 'Графит' };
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
      before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), String(req.ip || '').slice(0, 64), now());
}

// ---------- Входы пользователей (IP и устройство) ----------
export function trackLogin(req) {
  if (!req.user?.sid) return;
  const ip = String(req.ip || '').slice(0, 64); const sess = String(req.user.sid).slice(0, 16);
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
export function findWords(text) {
  const t = String(text || '').toLowerCase();
  if (!t || !setting('moderation_forbidden_words')) return [];
  return words().filter((w) => t.includes(w.word.toLowerCase()));
}

// ---------- Обращения: отметка «решено», ответственный ----------
export const caseOf = (ref) => db.prepare('SELECT * FROM admin_cases WHERE ref = ?').get(ref) || null;
export function setCase(ref, patch) {
  const c = caseOf(ref) || { ref, done_at: null, assignee: null, outcome: null };
  const n = { ...c, ...patch };
  db.prepare('INSERT INTO admin_cases (ref, done_at, assignee, outcome, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET done_at = excluded.done_at, assignee = excluded.assignee, outcome = excluded.outcome, updated_at = excluded.updated_at')
    .run(ref, n.done_at, n.assignee, n.outcome, now());
}
export const notes = (ref) => db.prepare('SELECT * FROM admin_notes WHERE ref = ? ORDER BY id').all(ref);
export const addNote = (ref, actor, body) => db.prepare('INSERT INTO admin_notes (ref, actor, body, created_at) VALUES (?,?,?,?)').run(ref, actor, String(body).trim().slice(0, 2000), now());
export const templates = () => db.prepare('SELECT * FROM reply_templates ORDER BY sort, id').all();
