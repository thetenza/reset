// Кабинет покупателя: избранное без дублей, проверка владельца заказа, лимит сессий.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reset-buyer-'));
Object.assign(process.env, { DB_PATH: path.join(tmp, 'db.sqlite'), DIGISELLER_SELLER_ID: '', AUTH_CODE_TTL_SEC: '600', AUTH_RESEND_COOLDOWN_SEC: '60', AUTH_MAX_CODE_ATTEMPTS: '5' });

const { db, seedProducts } = await import('../src/db.js');
seedProducts();
const auth = await import('../src/auth.js');
const buyer = await import('../src/buyer.js');
const user = (email) => { const id = `usr_${email}`; db.prepare('INSERT INTO users (id, email, created_at) VALUES (?,?,0)').run(id, email); return id; };

test('избранное: мёрдж гостевого списка без дублей, несуществующее не переносится', () => {
  const u = user('fav@x.ru');
  buyer.setFavorite(u, 'demo-1', true);
  const r = buyer.mergeFavorites(u, ['demo-1', 'demo-9', 'nope-404', '../bad']);
  assert.deepEqual([...r.favorites].sort(), ['demo-1', 'demo-9']);
  assert.deepEqual(buyer.setFavorite(u, 'demo-1', false).favorites, ['demo-9']);
});

test('заказ: чужой → 403, нет → 404, свой открывается', () => {
  const a = user('a@x.ru'); const b = user('b@x.ru');
  buyer.seedDemoOrders(a);
  const own = buyer.purchases(a);
  assert.equal(own.length, 4);
  assert.ok(buyer.orderFor(a, own[0].id).order);
  assert.equal(buyer.orderFor(b, own[0].id).error, 403);
  assert.equal(buyer.orderFor(a, 'ord_missing').error, 404);
  const done = own.find((o) => o.status === 'completed');
  assert.equal(buyer.leaveReview(b, done.id, 5).ok, false);
  assert.equal(buyer.leaveReview(a, done.id, 5, 'ok').ok, true);
  assert.equal(buyer.awaitingReview(a).length, 1);
});

test('сессии: максимум 3, четвёртая завершает самую старую; «выйти везде»', () => {
  const u = user('s@x.ru');
  const t = [1, 2, 3, 4].map(() => auth.createSession(u, 'ua'));
  assert.equal(auth.getSessionUser(t[0]), null);
  assert.ok(auth.getSessionUser(t[3]));
  assert.equal(auth.listSessions(u).length, 3);
  auth.revokeAllSessions(u);
  assert.equal(auth.listSessions(u).length, 0);
});
