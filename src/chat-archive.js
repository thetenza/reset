// Архив фото из чатов: в базе — только адреса, файлы — на диске. Старые фото закрытых заказов
// переезжают в архив (Cloudflare R2, если заданы ключи, иначе папка uploads/archive), в чате вместо
// картинки — кнопка «Показать скриншот», фото подгружается только по нажатию.
//   CHAT_ARCHIVE_DAYS (30)  — через сколько дней после завершения заказа фото уходят в архив
//   CHAT_DELETE_DAYS  (365) — через сколько дней после завершения фото удаляются совсем (0 — никогда)
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET — Cloudflare R2 (S3-совместимое хранилище)
// Адреса: /u/<файл> — обычное фото, /u/a/<файл> — в архиве, /u/x/<файл> — удалено по сроку.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, now } from './db.js';
import { uploadsDir } from './seller.js';

const DAY = 86_400_000;
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);
export const ARCHIVE_DAYS = num(process.env.CHAT_ARCHIVE_DAYS, 30);
export const DELETE_DAYS = num(process.env.CHAT_DELETE_DAYS, 365);
const localDir = path.join(uploadsDir, 'archive');
const FILE_RE = /^[a-f0-9]{24}\.(jpg|png|webp)$/;
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// ---------- Cloudflare R2 (S3 API, подпись AWS SigV4 без сторонних библиотек) ----------
const r2 = process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET
  ? { host: `${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, key: process.env.R2_ACCESS_KEY_ID, secret: process.env.R2_SECRET_ACCESS_KEY, bucket: process.env.R2_BUCKET } : null;
export const storage = r2 ? 'r2' : 'local';
const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
async function r2req(method, name, body = null, type = '') {
  const t = new Date().toISOString().replace(/[-:]|\.\d{3}/g, ''); const day = t.slice(0, 8);
  const uri = `/${r2.bucket}/archive/${name}`; const hash = sha(body || '');
  const headers = { host: r2.host, 'x-amz-content-sha256': hash, 'x-amz-date': t, ...(type ? { 'content-type': type } : {}) };
  const names = Object.keys(headers).sort();
  const canon = [method, uri, '', ...names.map((h) => `${h}:${headers[h]}`), '', names.join(';'), hash].join('\n');
  const scope = `${day}/auto/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', t, scope, sha(canon)].join('\n');
  const kSign = ['auto', 's3', 'aws4_request'].reduce((k, d) => hmac(k, d), hmac(`AWS4${r2.secret}`, day));
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${r2.key}/${scope}, SignedHeaders=${names.join(';')}, Signature=${crypto.createHmac('sha256', kSign).update(toSign).digest('hex')}`;
  delete headers.host;
  const res = await fetch(`https://${r2.host}${uri}`, { method, headers, body: body || undefined });
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) throw new Error(`R2 ${method} ${res.status}`);
  return res;
}

// ---------- Хранилище архива ----------
async function put(name, buf) {
  if (r2) return r2req('PUT', name, buf, TYPES[name.split('.').pop()]);
  fs.mkdirSync(localDir, { recursive: true });
  fs.writeFileSync(path.join(localDir, name), buf);
}
async function drop(name) {
  if (r2) return r2req('DELETE', name);
  fs.rmSync(path.join(localDir, name), { force: true });
}
// Отдать фото из архива (маршрут /u/a/:file)
export async function serveArchived(name, res) {
  if (!FILE_RE.test(name)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=86400').type(TYPES[name.split('.').pop()]);
  if (r2) {
    try { const r = await r2req('GET', name); return res.send(Buffer.from(await r.arrayBuffer())); } catch { return res.status(404).end(); }
  }
  const f = path.join(localDir, name);
  if (!fs.existsSync(f)) return res.status(404).end();
  res.sendFile(f);
}

// ---------- Политика: какие заказы закрыты и как давно ----------
// Заказ закрыт: завершён или возвращён. В споре и открытые — не трогаем, фото нужны для разбора.
const closedSince = (o) => {
  if (!['completed', 'refunded'].includes(o.status)) return null;
  const t = Date.parse(o.completed_at || '') || o.updated_at || o.created_at;
  return Number.isFinite(t) ? t : null;
};
const rewrite = (list, from, to) => list.map((u) => (u.startsWith(from) ? to + u.slice(from.length) : u));

let running = false;
export async function runArchive({ at = now(), limit = 500 } = {}) {
  if (running) return { skipped: true };
  running = true;
  const out = { archived: 0, deleted: 0, bytes: 0, errors: 0 };
  try {
    const rows = db.prepare(`SELECT m.id, m.images, o.status, o.completed_at, o.updated_at, o.created_at FROM order_messages m JOIN orders o ON o.id = m.order_id
      WHERE m.images IS NOT NULL AND m.images != '[]' AND (m.images LIKE '%"/u/%' ) ORDER BY m.id LIMIT 5000`).all();
    for (const r of rows) {
      if (out.archived + out.deleted >= limit) break;
      const since = closedSince(r);
      if (!since) continue;
      let list; try { list = JSON.parse(r.images); } catch { continue; }
      const age = at - since;
      let next = list;
      if (DELETE_DAYS > 0 && age >= DELETE_DAYS * DAY) {
        for (const u of list) {
          const name = u.split('/').pop();
          if (!FILE_RE.test(name) || u.startsWith('/u/x/')) continue;
          try { if (u.startsWith('/u/a/')) await drop(name); else fs.rmSync(path.join(uploadsDir, name), { force: true }); out.deleted++; } catch { out.errors++; }
        }
        next = list.map((u) => `/u/x/${u.split('/').pop()}`);
      } else if (age >= ARCHIVE_DAYS * DAY) {
        next = [];
        for (const u of list) {
          const name = u.split('/').pop();
          if (!u.startsWith('/u/') || u.startsWith('/u/a/') || u.startsWith('/u/x/') || !FILE_RE.test(name)) { next.push(u); continue; }
          const f = path.join(uploadsDir, name);
          try {
            if (fs.existsSync(f)) { const buf = fs.readFileSync(f); await put(name, buf); fs.rmSync(f, { force: true }); out.bytes += buf.length; }
            next.push(`/u/a/${name}`); out.archived++;
          } catch { out.errors++; next.push(u); }
        }
      }
      if (JSON.stringify(next) !== r.images) db.prepare('UPDATE order_messages SET images = ? WHERE id = ?').run(JSON.stringify(next), r.id);
    }
  } finally { running = false; }
  if (out.archived || out.deleted || out.errors) console.log(`[архив фото] в архив: ${out.archived} (${Math.round(out.bytes / 1024)} КБ), удалено: ${out.deleted}, ошибок: ${out.errors}, хранилище: ${storage}`);
  return out;
}

// Сколько места занимают фото (для админки «Нагрузка сервера»)
export function photoStats() {
  const size = (dir) => { try { return fs.readdirSync(dir).filter((f) => FILE_RE.test(f)).reduce((n, f) => { try { return n + fs.statSync(path.join(dir, f)).size; } catch { return n; } }, 0); } catch { return 0; } };
  const count = (like) => db.prepare(`SELECT COUNT(*) AS n FROM order_messages WHERE images LIKE ?`).get(like).n;
  return { storage, archiveDays: ARCHIVE_DAYS, deleteDays: DELETE_DAYS, uploadsBytes: size(uploadsDir), localArchiveBytes: r2 ? null : size(localDir),
    messagesWithPhotos: count('%"/u/%'), messagesArchived: count('%"/u/a/%'), messagesDeleted: count('%"/u/x/%') };
}

// Раз в 6 часов; первый проход — через минуту после старта
setTimeout(() => runArchive().catch((e) => console.error('[архив фото]', e.message)), 60_000).unref();
setInterval(() => runArchive().catch((e) => console.error('[архив фото]', e.message)), 6 * 3_600_000).unref();
