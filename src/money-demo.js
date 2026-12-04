// DEMO: деньги в демо-магазине — спор с перепиской, спор в пользу продавца, частичный возврат, вывод.
// Нужен, чтобы на предпросмотре были видны холды, заморозка и журнал операций. Убрать перед запуском (docs/spec/LAUNCH-TODO.md).
import { db, now } from './db.js';
import { config } from './config.js';
import * as S from './seller.js';
import * as buyer from './buyer.js';
import * as M from './money.js';

const H = 3_600_000;
const say = (orderId, sender, body, at) => db.prepare('INSERT INTO order_messages (order_id, sender, body, created_at) VALUES (?,?,?,?)').run(orderId, sender, body, at);
// Переписка «как в жизни»: сообщения с интервалами, отсчёт от start
const talk = (orderId, start, lines) => lines.forEach(([who, text, min], i) => say(orderId, who, text, start + (min ?? (i + 1) * 4) * 60_000));
const buy = (u, slug, sel) => {
  const first = S.checkout(u, slug, sel);
  const r = first.status === 'price_changed' ? S.checkout(u, slug, sel, first.price) : first;
  return r.orderId || (r.payUrl ? r.payUrl.split('?')[0].split('/').pop() : null); // разбор 19: ссылка оплаты теперь /account/messages/ID?new=1
};
const back = (orderId, hours) => {
  const t = now() - hours * H; const iso = new Date(t).toISOString();
  db.prepare('UPDATE orders SET paid_at = ?, created_at = ?, delivered_at = CASE WHEN delivered_at IS NULL THEN NULL ELSE ? END WHERE id = ?').run(iso, t, iso, orderId);
  db.prepare("UPDATE store_ledger SET created_at = ?, available_at = CASE WHEN available_at > 8e15 THEN available_at ELSE ? END WHERE order_id = ? AND kind = 'sale'").run(t, t + S.HOLD_MS, orderId);
  return t;
};

export function demoMoney(store, { b1, b2, P1, P3, id, o2 }) {
  if (!config.demo || !store) return;
  M.sync();
  // 1. Открытый спор: ключ «уже использован» — покупатель, продавец, снова покупатель
  if (o2) {
    const t0 = db.prepare('SELECT created_at FROM order_disputes WHERE order_id = ?').get(o2)?.created_at || now();
    db.prepare("UPDATE order_disputes SET text = ? WHERE order_id = ? AND (text IS NULL OR text = '')").run('При активации в PS Store пишет «Этот код уже использован». Купил 20 минут назад, никому не передавал.', o2);
    talk(o2, t0 - 30 * 60_000, [
      ['buyer', 'Здравствуйте. Ввожу ключ в PS Store, пишет «Этот код уже использован». Что делать?', 0],
      ['seller', 'Добрый день! Проверьте, пожалуйста, что аккаунт турецкий и вы вводите код в разделе «Активировать код», а не в поиске.', 6],
      ['buyer', 'Аккаунт турецкий, ввожу именно там. Скрин могу прислать.', 9],
      ['seller', 'Пришлите скрин ошибки и время активации, проверю ключ у поставщика.', 12],
      ['buyer', 'Отправил скрин в спор. Время 14:32 по Москве.', 40],
      ['seller', 'Поставщик проверяет, ответ обычно в течение 2–3 часов. Деньги заморожены до решения, никуда не денутся.', 52],
    ]);
  }
  // 2. Спор закрыт в пользу продавца: деньги разморожены и вернулись в холд с исходным сроком
  const o5 = buy(b1, P1.slug, { [id(P1, 'Издание')]: 'std' });
  if (o5) {
    const t = back(o5, 20);
    if (buyer.openDispute(b1.id, o5, { kind: 'dispute', reason: 'not_received', text: 'Ключ не пришёл на почту.' }).ok) {
      S.onDispute(o5);
      db.prepare('UPDATE order_disputes SET created_at = ? WHERE order_id = ?').run(t + 30 * 60_000, o5);
      talk(o5, t + 25 * 60_000, [
        ['buyer', 'Оплатил, а ключ на почту не пришёл', 0],
        ['seller', 'Ключ выдаётся не на почту, а на странице заказа, в блоке «Ваш товар». Посмотрите, пожалуйста.', 7],
        ['buyer', 'Нашёл, спасибо! Не туда смотрел. Активировал, всё работает', 15],
      ]);
      M.sync(); // заморозка
      db.prepare("UPDATE order_disputes SET status = 'seller' WHERE order_id = ?").run(o5);
      db.prepare("UPDATE orders SET status = 'delivered', updated_at = ? WHERE id = ?").run(now(), o5);
      say(o5, 'system', 'Поддержка закрыла спор в пользу продавца: товар выдан, покупатель подтвердил активацию. Деньги разморожены и придут продавцу в исходный срок.', t + 2 * H);
      S.event(store.id, 'dispute', 'Спор закрыт в вашу пользу', 'Товар выдан, покупатель подтвердил активацию.', o5);
      M.sync(); // разморозка
    }
  }
  // 3. Частичный возврат по услуге: продавец смог зачислить только часть суммы
  try {
    const o6 = buy(b2, P3.slug, { [id(P3, 'Сколько денег')]: '300', [id(P3, 'Логин Rockstar')]: 'night_owl_rs' });
    if (o6) {
      const t = back(o6, 6);
      talk(o6, t + 5 * 60_000, [
        ['buyer', 'Здравствуйте, логин night_owl_rs, жду 300 млн', 0],
        ['seller', 'Принял, начинаю. Займёт около часа.', 3],
        ['seller', 'Зачислил 200 млн. На остальные 100 млн Rockstar поставил ограничение на сутки, лучше не рисковать аккаунтом. Верну деньги за 100 млн.', 70],
        ['buyer', 'Хорошо, давайте так', 78],
      ]);
      S.confirmDelivered(store, o6);
      const total = db.prepare('SELECT amount FROM orders WHERE id = ?').get(o6).amount;
      S.sellerRefund(store, o6, 'Зачислено 200 млн из 300, за остаток возврат', String(Math.round(total / 3)));
      M.sync();
      S.completeRefund(o6);
    }
  } catch (e) { console.error('[demo-money] возврат:', e.message); }
  // 4. Вывод: заявка и выплата
  try {
    const b = S.balance(store);
    // разбор 24: два выведенных счёта для примера — карта «Антон (**** 5566)» и кошелёк «Bybit (T9yD…uWwb)»
    const pay = (body, note) => {
      const r = S.requestPayout(store, body); M.sync();
      const p = r.ok ? db.prepare("SELECT id FROM store_payouts WHERE store_id = ? AND status = 'pending' ORDER BY created_at DESC").get(store.id) : null;
      if (p) S.processPayout(p.id, 'paid', note);
    };
    if (b.available >= 2000) {
      pay({ method: 'usdt', title: 'Bybit', amount: String(Math.floor(b.available / 4)), details: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb' }, 'Отправлено на кошелёк Bybit (T9yD…uWwb)');
      M.sync();
      pay({ method: 'card', title: 'Антон', amount: String(Math.floor(S.balance(store).available / 3)), details: '2200701234565566' }, 'Отправлено на карту Антон (**** 5566)');
    }
  } catch (e) { console.error('[demo-money] вывод:', e.message); }
  M.sync();
}
