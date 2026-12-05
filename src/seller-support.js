// Чат продавца с поддержкой площадки: продавец пишет из раздела «Чаты», поддержка отвечает из /admin/sellers.
import { db, now } from './db.js';
import { config } from './config.js';
import { saveChatImage, CHAT_IMAGES_MAX } from './buyer.js';

db.exec(`CREATE TABLE IF NOT EXISTS store_support (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id TEXT NOT NULL, sender TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
  images TEXT, created_at INTEGER NOT NULL, read_at INTEGER)`);
db.exec('CREATE INDEX IF NOT EXISTS store_support_store ON store_support (store_id, id)');

const WELCOME = `Здравствуйте! Это поддержка ${config.brand}. Выберите тему внизу или просто напишите: номер заказа и что произошло. Так мы быстрее разберёмся и поможем.`;
const row = (m) => ({ id: m.id, sender: m.sender === 'support' ? 'support' : 'seller', body: m.body, created_at: m.created_at, kind: null, images: m.images ? JSON.parse(m.images) : [] });

export function supportThread(store, after = 0) {
  if (!db.prepare('SELECT 1 FROM store_support WHERE store_id = ? LIMIT 1').get(store.id)) {
    db.prepare("INSERT INTO store_support (store_id, sender, body, created_at) VALUES (?, 'support', ?, ?)").run(store.id, WELCOME, now());
  }
  db.prepare("UPDATE store_support SET read_at = ? WHERE store_id = ? AND sender = 'support' AND read_at IS NULL").run(now(), store.id);
  const messages = db.prepare('SELECT * FROM store_support WHERE store_id = ? AND id > ? ORDER BY id').all(store.id, Number(after) || 0).map(row);
  // «Прочитано поддержкой» — всё, что продавец написал до последнего ответа поддержки
  const lastSupport = db.prepare("SELECT MAX(id) AS id FROM store_support WHERE store_id = ? AND sender = 'support'").get(store.id).id || 0;
  return { messages, readUpTo: lastSupport };
}
export const supportUnread = (store) => db.prepare("SELECT COUNT(*) AS n FROM store_support WHERE store_id = ? AND sender = 'support' AND read_at IS NULL").get(store.id).n;
export const supportLast = (store) => db.prepare('SELECT * FROM store_support WHERE store_id = ? ORDER BY id DESC LIMIT 1').get(store.id) || null;

export function supportSend(store, rawBody, images = []) {
  const body = String(rawBody || '').replace(/\r\n/g, '\n').trim();
  const imgs = Array.isArray(images) ? images : [];
  if (imgs.length > CHAT_IMAGES_MAX) return { ok: false, error: 'too_many_images' };
  if (!body && !imgs.length) return { ok: false, error: 'empty' };
  if (body.length > 2000) return { ok: false, error: 'too_long' };
  const saved = imgs.map((u) => saveChatImage(u));
  if (saved.some((x) => !x)) return { ok: false, error: 'bad_image' };
  const id = Number(db.prepare("INSERT INTO store_support (store_id, sender, body, images, created_at) VALUES (?, 'seller', ?, ?, ?)").run(store.id, body, saved.length ? JSON.stringify(saved) : null, now()).lastInsertRowid);
  return { ok: true, id };
}

// Для админки: последние переписки и ответ от имени поддержки
export const supportThreads = () => db.prepare(`SELECT s.id AS store_id, s.name, MAX(m.id) AS last_id,
    SUM(CASE WHEN m.sender = 'seller' AND m.id > COALESCE((SELECT MAX(id) FROM store_support x WHERE x.store_id = s.id AND x.sender = 'support'), 0) THEN 1 ELSE 0 END) AS waiting
  FROM store_support m JOIN stores s ON s.id = m.store_id GROUP BY s.id ORDER BY waiting DESC, last_id DESC LIMIT 50`).all()
  .map((t) => ({ ...t, messages: db.prepare('SELECT * FROM store_support WHERE store_id = ? ORDER BY id DESC LIMIT 6').all(t.store_id).reverse().map(row) }));
export function supportReply(storeId, rawBody, images = []) {
  const body = String(rawBody || '').trim().slice(0, 2000);
  if ((!body && !images.length) || !db.prepare('SELECT 1 FROM stores WHERE id = ?').get(String(storeId))) return { ok: false };
  db.prepare("INSERT INTO store_support (store_id, sender, body, images, created_at) VALUES (?, 'support', ?, ?, ?)").run(String(storeId), body, images.length ? JSON.stringify(images) : null, now());
  return { ok: true };
}
