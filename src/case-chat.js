// Спор: личная переписка покупателя или продавца с поддержкой (другая сторона её не видит).
// Данные — src/admin/core.js (case_msgs). Показ в кабинетах: AC.sideMsgs(orderId, 'buyer' | 'seller').
import express from 'express';
import { db } from './db.js';
import * as AC from './admin/core.js';
import * as S from './seller.js';
import { saveChatImage } from './buyer.js';

export const caseChat = express.Router();
const form = express.urlencoded({ extended: false, limit: '20kb' });
const done = (req, res, ok, url) => (req.accepts(['html', 'json']) === 'json' ? res.status(ok ? 200 : 400).json({ ok }) : res.redirect(url));
// разбор 19: спор закрыт больше суток назад — окно поддержки только для чтения
const caseLocked = (orderId) => { const d = db.prepare('SELECT d.status, d.closed_at, o.status AS ost, o.updated_at FROM order_disputes d JOIN orders o ON o.id = d.order_id WHERE d.order_id = ?').get(orderId);
  if (!d || (d.status === 'open' && ['dispute', 'refunding'].includes(d.ost))) return false;
  const at = d.closed_at || Date.parse(d.updated_at) || Number(d.updated_at) || 0; return Date.now() - at > S.CASE_WRITE_MS; };
const hasCase = (orderId) => Boolean(db.prepare('SELECT 1 FROM order_disputes WHERE order_id = ?').get(orderId));

const json0 = express.json({ limit: '8mb' });
caseChat.post('/account/orders/:id/support-msg', form, json0, (req, res) => {
  const o = req.user && db.prepare('SELECT id FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o || !hasCase(o.id)) return res.status(404).json({ ok: false });
  if (caseLocked(o.id)) return res.status(403).json({ ok: false, error: 'locked' });
  // разбор 30: не больше 3 сообщений подряд, пока поддержка не ответит
  const last = db.prepare("SELECT sender FROM case_msgs WHERE order_id = ? AND side = 'buyer' ORDER BY id DESC LIMIT 3").all(o.id);
  if (last.length >= 3 && last.every((m) => m.sender === 'buyer')) return res.status(429).json({ ok: false, error: 'limit' });
  // разбор 31: фото и скриншоты (до 4), как у продавца
  const raw = Array.isArray(req.body.images) ? req.body.images.slice(0, 4) : [];
  const imgs = raw.map((u) => saveChatImage(u)); if (imgs.some((x) => !x)) return res.status(400).json({ ok: false, error: 'bad_image' });
  const id = AC.sideSay(o.id, 'buyer', 'buyer', req.body.body, null, Date.now(), imgs);
  if (req.is('application/json')) return res.status(id ? 200 : 400).json({ ok: Boolean(id), images: imgs });
  done(req, res, Boolean(id), `/account/orders/${o.id}`);
});
const json = express.json({ limit: '8mb' });
caseChat.post('/seller/orders/:id/support-msg', form, json, (req, res) => {
  const st = req.user && S.storeOf(req.user.id);
  const o = st && db.prepare('SELECT id FROM orders WHERE id = ? AND store_id = ?').get(req.params.id, st.id);
  if (!o || !hasCase(o.id)) return res.status(404).json({ ok: false });
  if (caseLocked(o.id)) return res.status(403).json({ ok: false, error: 'locked' });
  // фото и скриншоты (до 4), как в основном чате
  const raw = Array.isArray(req.body.images) ? req.body.images.slice(0, 4) : [];
  const imgs = raw.map((u) => saveChatImage(u)); if (imgs.some((x) => !x)) return res.status(400).json({ ok: false, error: 'bad_image' });
  const id = AC.sideSay(o.id, 'seller', 'seller', req.body.body, null, Date.now(), imgs);
  if (req.is('application/json')) return res.status(id ? 200 : 400).json({ ok: Boolean(id), images: imgs });
  done(req, res, Boolean(id), `/seller/orders/${o.id}`);
});
