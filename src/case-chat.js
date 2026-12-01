// Спор: личная переписка покупателя или продавца с поддержкой (другая сторона её не видит).
// Данные — src/admin/core.js (case_msgs). Показ в кабинетах: AC.sideMsgs(orderId, 'buyer' | 'seller').
import express from 'express';
import { db } from './db.js';
import * as AC from './admin/core.js';
import * as S from './seller.js';

export const caseChat = express.Router();
const form = express.urlencoded({ extended: false, limit: '20kb' });
const done = (req, res, ok, url) => (req.accepts(['html', 'json']) === 'json' ? res.status(ok ? 200 : 400).json({ ok }) : res.redirect(url));
const hasCase = (orderId) => Boolean(db.prepare('SELECT 1 FROM order_disputes WHERE order_id = ?').get(orderId));

caseChat.post('/account/orders/:id/support-msg', form, (req, res) => {
  const o = req.user && db.prepare('SELECT id FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!o || !hasCase(o.id)) return res.status(404).json({ ok: false });
  done(req, res, Boolean(AC.sideSay(o.id, 'buyer', 'buyer', req.body.body)), `/account/orders/${o.id}`);
});
caseChat.post('/seller/orders/:id/support-msg', form, (req, res) => {
  const st = req.user && S.storeOf(req.user.id);
  const o = st && db.prepare('SELECT id FROM orders WHERE id = ? AND store_id = ?').get(req.params.id, st.id);
  if (!o || !hasCase(o.id)) return res.status(404).json({ ok: false });
  done(req, res, Boolean(AC.sideSay(o.id, 'seller', 'seller', req.body.body)), `/seller/orders/${o.id}`);
});
