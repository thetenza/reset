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
  assert.equal(own.length, 15);
  assert.ok(buyer.orderFor(a, own[0].id).order);
  assert.equal(buyer.orderFor(b, own[0].id).error, 403);
  assert.equal(buyer.orderFor(a, 'ord_missing').error, 404);
  const done = own.find((o) => o.status === 'completed');
  assert.equal(buyer.leaveReview(b, done.id, 5).ok, false);
  assert.equal(buyer.leaveReview(a, done.id, 5, 'ok').ok, true);
  assert.equal(buyer.awaitingReview(a).length, 8);
  const disputed = own.find((o) => o.status === 'paid');
  assert.equal(buyer.leaveReview(a, disputed.id, 4).ok, true); // можно оценить сразу после оплаты
  // 7 дней отзыв меняется как угодно; потом один раз и только вверх, дальше закрыт (решение 30.11)
  const ed = buyer.leaveReview(a, done.id, 3, 'поменял');
  assert.equal(ed.ok, true); assert.equal(ed.edited, true);
  assert.equal(buyer.orderFor(a, done.id).order.review.rating, 3);
  assert.equal(buyer.orderFor(a, done.id).order.review.canEdit, true);
  db.prepare('UPDATE order_reviews SET created_at = ? WHERE order_id = ?').run(Date.now() - 8 * 86_400_000, done.id);
  assert.equal(buyer.orderFor(a, done.id).order.review.canRaise, true);
  assert.equal(buyer.leaveReview(a, done.id, 2).error, 'only_up');
  assert.equal(buyer.leaveReview(a, done.id, 4).ok, true);
  assert.equal(buyer.leaveReview(a, done.id, 5).error, 'edit_expired');
  assert.equal(buyer.orderFor(a, done.id).order.review.canEdit, false);
  assert.equal(buyer.orderFor(a, done.id).order.review.canRaise, false);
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

test('спор: по выданному и завершённому заказу, причина обязательна, чужой нельзя; деньги замораживаются', () => {
  const a = user('d@x.ru'); const b = user('d2@x.ru');
  buyer.seedDemoOrders(a);
  const list = buyer.purchases(a);
  const delivered = list.find((o) => o.status === 'delivered');
  const done = list.find((o) => o.status === 'completed');
  // разбор 25: завершённый заказ тоже можно оспорить (30 дней после выдачи); «Другое» — только с описанием
  assert.equal(buyer.openDispute(a, done.id, { kind: 'dispute', reason: 'other' }).error, 'text');
  assert.equal(buyer.openDispute(a, done.id, { kind: 'dispute', reason: 'not_working' }).ok, true);
  assert.equal(buyer.openDispute(b, delivered.id, { kind: 'dispute', reason: 'not_working' }).ok, false);
  assert.equal(buyer.openDispute(a, delivered.id, { kind: 'dispute', reason: 'bad' }).ok, false);
  assert.equal(buyer.openDispute(a, delivered.id, { kind: 'dispute', reason: 'not_working', text: 'ключ не активируется' }).ok, true);
  assert.equal(buyer.openDispute(a, delivered.id, { kind: 'dispute', reason: 'not_working' }).error, 'exists');
  assert.equal(buyer.orderFor(a, delivered.id).order.status, 'dispute');
  // оплачен меньше 24 часов назад — возврат ещё нельзя
  const paid = list.find((o) => o.status === 'paid');
  assert.equal(buyer.helpActions(paid).canRefund, false);
});

test('повторить покупку: любой оплаченный заказ, без замен', async () => {
  const a = user('r@x.ru');
  buyer.seedDemoOrders(a);
  const list = buyer.purchases(a);
  const fakeSeller = { publicProduct: () => null, isAvailable: () => false };
  const paid = list.find((o) => o.status === 'paid');
  assert.notEqual((await buyer.repeatInfo(a, paid.id, fakeSeller)).reason, 'not_completed'); // разбор 26: и не завершённый
  const done = list.find((o) => o.status === 'completed');
  const r = await buyer.repeatInfo(a, done.id, fakeSeller);
  assert.equal(r.ok, true);
  assert.equal(r.slug, done.slug);
  assert.equal((await buyer.repeatInfo(user('r2@x.ru'), done.id, fakeSeller)).error, 403);
});

test('чат: фото и ответ цитатой; ответ только на сообщение своего заказа', () => {
  const a = user('c@x.ru');
  buyer.seedDemoOrders(a);
  const [o1, o2] = buyer.purchases(a);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const m1 = buyer.sendMessage(a, o1.id, '', { images: [png] });
  assert.equal(m1.ok, true);
  assert.match(m1.message.images[0], /^\/u\/[a-f0-9]{24}\.png$/);
  assert.equal(buyer.sendMessage(a, o1.id, 'x', { images: [png, png, png, png, png] }).ok, false);
  assert.equal(buyer.sendMessage(a, o1.id, 'x', { images: ['data:text/html;base64,AAAA'] }).ok, false);
  const m2 = buyer.sendMessage(a, o1.id, 'ответ', { replyTo: m1.message.id, quote: 'Фото' });
  assert.equal(m2.message.reply_to, m1.message.id);
  const m3 = buyer.sendMessage(a, o2.id, 'чужой ответ', { replyTo: m1.message.id, quote: 'x' });
  assert.equal(m3.message.reply_to, null);
});

test('избранные магазины: добавить, без дублей, заблокированный скрыт, несуществующий не добавить', async () => {
  const seller = await import('../src/seller.js');
  const owner = user('fs-owner@x.ru');
  const st = seller.createStore(owner, { name: 'Тест Шоп', agree: true }).store;
  const u = user('fs-buyer@x.ru');
  assert.equal(buyer.toggleFavStore(u, st.id, true).ok, true);
  buyer.toggleFavStore(u, st.id, true);
  assert.equal(buyer.favStores(u).length, 1);
  assert.equal(buyer.isFavStore(u, st.id), true);
  assert.equal(buyer.toggleFavStore(u, 'str_nope', true).ok, false);
  db.prepare("UPDATE stores SET status = 'blocked' WHERE id = ?").run(st.id);
  assert.equal(buyer.favStores(u).length, 0);
  db.prepare("UPDATE stores SET status = 'active' WHERE id = ?").run(st.id);
  buyer.toggleFavStore(u, st.id, false);
  assert.equal(buyer.favStores(u).length, 0);
});

test('удаление аккаунта: нужно слово, мешают открытые заказы, стирает данные и сессии', () => {
  const u = user('del@x.ru');
  db.prepare("UPDATE users SET nickname = 'Ник', phone = '+79000000000' WHERE id = ?").run(u);
  buyer.setFavorite(u, 'demo-1', true);
  auth.createSession(u, 'ua');
  assert.equal(buyer.deleteAccount(u, { confirm: 'да' }).ok, false);
  db.prepare("INSERT INTO orders (id, user_id, source, external_id, status, amount, currency, created_at, updated_at) VALUES ('ord_del1', ?, 'store', 'del1', 'paid', 10, 'RUB', 0, 0)").run(u);
  assert.equal(buyer.deleteAccount(u, { confirm: 'удалить' }).ok, false);
  db.prepare("UPDATE orders SET status = 'completed' WHERE id = 'ord_del1'").run();
  assert.equal(buyer.deleteAccount(u, { confirm: 'удалить' }).ok, true);
  const row = db.prepare('SELECT email, nickname, phone, deleted_at FROM users WHERE id = ?').get(u);
  assert.ok(row.deleted_at && !row.nickname && !row.phone && row.email.endsWith('@deleted.invalid'));
  assert.equal(buyer.favoriteSlugs(u).length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL').get(u).n, 0);
  assert.equal(db.prepare("SELECT user_id FROM orders WHERE id = 'ord_del1'").get().user_id, u);
});
