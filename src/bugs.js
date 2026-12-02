// Разбор 10: «Сообщить об ошибке» — заявки из всех кабинетов и с сайта. Где (адрес страницы), что не так, скриншот.
// Список выводит админка (раздел «Поддержка»), каждую заявку можно скачать текстом и переслать разработчику.
import { db, now, newId } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS bug_reports (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  user_id TEXT,
  email TEXT,
  area TEXT NOT NULL DEFAULT 'site',   -- site | buyer | seller | admin
  url TEXT NOT NULL,
  body TEXT NOT NULL,
  image TEXT,                          -- скриншот: data:image/jpeg;base64,… (сжат в браузере до 1600 px) или NULL
  ua TEXT,
  viewport TEXT,
  status TEXT NOT NULL DEFAULT 'new'   -- new | done
)`);
db.exec('CREATE INDEX IF NOT EXISTS bug_reports_status ON bug_reports (status, created_at)');

const AREAS = ['site', 'buyer', 'seller', 'admin'];
export const AREA_LABEL = { site: 'Сайт', buyer: 'Кабинет покупателя', seller: 'Кабинет продавца', admin: 'Админка' };
const areaOf = (url) => { const p = String(url || ''); try { const u = new URL(p, 'http://x'); return u.pathname.startsWith('/seller') ? 'seller' : u.pathname.startsWith('/admin') ? 'admin' : u.pathname.startsWith('/account') ? 'buyer' : 'site'; } catch { return 'site'; } };

export function saveBug(user, b = {}, ua = '') {
  const body = String(b.body || '').trim().slice(0, 3000);
  const url = String(b.url || '').slice(0, 1000);
  if (body.length < 3) return { ok: false, error: 'Опишите, что не так.' };
  let image = typeof b.image === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.image) ? b.image : null;
  if (image && image.length > 3_000_000) image = null;
  const area = AREAS.includes(b.area) ? b.area : areaOf(url);
  const id = newId('bug');
  db.prepare('INSERT INTO bug_reports (id, created_at, user_id, email, area, url, body, image, ua, viewport) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, now(), user?.id || null, user?.email || null, area, url, body, image, String(ua || '').slice(0, 300), String(b.viewport || '').slice(0, 40));
  return { ok: true, id };
}

// Для админки: список без картинок (картинка — отдельно, bugImage)
export function listBugs({ status = '', limit = 100 } = {}) {
  const where = status ? 'WHERE status = ?' : '';
  return db.prepare(`SELECT id, created_at, user_id, email, area, url, body, ua, viewport, status, image IS NOT NULL AS has_image FROM bug_reports ${where} ORDER BY created_at DESC LIMIT ?`)
    .all(...(status ? [status] : []), Math.min(500, Number(limit) || 100));
}
export const bugImage = (id) => db.prepare('SELECT image FROM bug_reports WHERE id = ?').get(id)?.image || null;
export const countNewBugs = () => db.prepare("SELECT COUNT(*) AS n FROM bug_reports WHERE status = 'new'").get().n;
export function setBugStatus(id, status) {
  if (!['new', 'done'].includes(status)) return { ok: false };
  return { ok: db.prepare('UPDATE bug_reports SET status = ? WHERE id = ?').run(status, id).changes > 0 };
}
// Готовый текст заявки, чтобы переслать разработчику одним сообщением
export function bugText(id) {
  const r = db.prepare('SELECT * FROM bug_reports WHERE id = ?').get(id); if (!r) return null;
  const d = new Date(r.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
  return [`Ошибка на сайте RESET (${AREA_LABEL[r.area] || r.area})`, `Когда: ${d} МСК`, `Где: ${r.url}`, `Кто: ${r.email || 'гость'}`, `Экран: ${r.viewport || '—'}`, `Браузер: ${r.ua || '—'}`, '', 'Что не так:', r.body, '', r.image ? 'Скриншот приложен отдельным файлом.' : 'Без скриншота.'].join('\n');
}
