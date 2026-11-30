// DEMO: магазин с товарами, заказами и перепиской для проверки кабинета продавца на предпросмотре.
// Работает только при config.demo (нет Digiseller и не боевой сервер). Убрать перед запуском: docs/spec/LAUNCH-TODO.md.
import { db, now, newId } from './db.js';
import { config } from './config.js';
import * as S from './seller.js';
import * as buyer from './buyer.js';
import { listCategories } from './catalog.js';

const demoUser = (email, nickname) => {
  let u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!u) {
    db.prepare('INSERT INTO users (id, email, email_verified_at, created_at) VALUES (?,?,?,?)').run(newId('usr'), email, now(), now());
    u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  }
  if (nickname) db.prepare('UPDATE users SET nickname = ? WHERE id = ? AND nickname IS NULL').run(nickname, u.id);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
};
// Покупка в два шага: первый вызов возвращает итоговую цену, второй оформляет заказ
const buy = (u, slug, sel) => {
  const first = S.checkout(u, slug, sel);
  const r = first.status === 'price_changed' ? S.checkout(u, slug, sel, first.price) : first;
  return r.payUrl ? r.payUrl.split('/').pop() : null;
};

export function ensureDemoStore(user) {
  if (!config.demo || !user) return null;
  const have = S.storeOf(user.id);
  if (have) return have;
  const nick = (user.nickname || user.email.split('@')[0]).replace(/[^\p{L}\p{N} _.\-]/gu, '').slice(0, 20) || 'Demo';
  let r = S.createStore(user.id, { name: `${nick} Shop`, about: 'Демо-магазин для проверки кабинета', agree: '1' });
  if (!r.ok) r = S.createStore(user.id, { name: `Shop ${user.id.slice(-6)}`, agree: '1' });
  if (!r.ok) return null;
  const store = r.store;
  try {
    const cat = listCategories()[0]?.id;
    const sub = (slug) => (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)?.id) || cat; // подкатегории для каскада рекламы
    const p1 = S.saveProduct(store, null, { title: 'GTA VI ключ PlayStation 5, Турция', category_id: sub('gta-keys'), description: 'Ключ активации для PS5, регион Турция. Активация в PS Store.', delivery_type: 'auto', price: '4990',
      params_json: JSON.stringify([{ type: 'radio', name: 'Издание', required: true, split: true, variants: [{ id: 'std', name: 'Standard', default: true, value: 0 }, { id: 'dlx', name: 'Deluxe', value: 1500 }] }]),
      instruction: 'Откройте PS Store → Активировать код.', action: 'publish', keys: 'DEMO-AAAA-1111\nDEMO-BBBB-2222\nDEMO-CCCC-3333\nDEMO-DDDD-4444', keys_variant: '' }, user.id);
    const p2 = S.saveProduct(store, null, { title: 'GTA Online: прокачка аккаунта', category_id: sub('gta-boost'), description: 'Валюта, уровень и недвижимость на ваш аккаунт за 1–3 часа.', delivery_type: 'manual', manual_mode: 'full_manual', price: '1500', stock_mode: 'unlimited',
      params_json: JSON.stringify([
        { type: 'select', name: 'Валюта', required: true, variants: [{ id: 'm50', name: '50 млн', default: true, value: 0 }, { id: 'm100', name: '100 млн', value: 900 }] },
        { type: 'select', name: 'Уровень', required: true, variants: [{ id: 'l100', name: '100', default: true, value: 0 }, { id: 'l200', name: '200', value: 600 }] },
        { type: 'checkbox', name: 'Недвижимость', required: false, variants: [{ id: 'villa', name: 'Особняк', value: 700 }, { id: 'office', name: 'Офис', value: 400 }] },
        { type: 'input', name: 'Логин Rockstar', required: true }, { type: 'input', name: 'Пароль', required: true }]),
      action: 'publish' }, user.id);
    S.saveProduct(store, null, { title: 'Черновик без цены', action: 'draft' }, user.id);
    const p3 = S.saveProduct(store, null, { title: 'GTA Online: деньги на аккаунт', category_id: sub('gta-money'), description: 'Введите сумму или количество — второе посчитается само. Зачисление за 1–2 часа.', delivery_type: 'manual', manual_mode: 'full_manual', price: '10', stock_mode: 'unlimited',
      params_json: JSON.stringify([{ type: 'qty', name: 'Сколько денег', unit: 'млн $', rate: 15, min: 10, max: 5000, step: 10, presets: [500, 1000, 3000] }, { type: 'input', name: 'Логин Rockstar', required: true }]), action: 'publish' }, user.id);
    const b1 = demoUser('demo-buyer1@reset.local', 'ViceFan'); const b2 = demoUser('demo-buyer2@reset.local', null);
    const P1 = S.publicProduct(S.productFor(store, p1.id).product.slug); const P2 = S.publicProduct(S.productFor(store, p2.id).product.slug);
    const id = (P, name) => P.params.find((x) => x.label === name || x.name === name)?.id;
    const o1 = buy(b1, P1.slug, { [id(P1, 'Издание')]: 'std' });
    const o2 = buy(b2, P1.slug, { [id(P1, 'Издание')]: 'dlx' });
    const o3 = buy(b1, P2.slug, { [id(P2, 'Валюта')]: 'm100', [id(P2, 'Уровень')]: 'l200', [id(P2, 'Недвижимость')]: ['villa'], [id(P2, 'Логин Rockstar')]: 'vicefan_rs', [id(P2, 'Пароль')]: 'Qwerty-2026' });
    if (o1) {
      buyer.sendMessage(b1.id, o1, 'Здравствуйте! Ключ подошёл, спасибо'); S.onBuyerMessage(o1);
      const past = Date.now() - 50 * 3600_000;
      db.prepare('UPDATE orders SET delivered_at = ?, paid_at = ?, created_at = ? WHERE id = ?').run(new Date(past).toISOString(), new Date(past).toISOString(), past, o1);
      db.prepare('UPDATE store_ledger SET available_at = ? WHERE order_id = ?').run(Date.now() - 3600_000, o1);
      S.autoComplete();
      if (buyer.leaveReview(b1.id, o1, 5, 'Всё быстро, ключ рабочий').ok) S.onReview(o1);
    }
    try {
      const P3 = S.publicProduct(S.productFor(store, p3.id).product.slug);
      const o4 = buy(b2, P3.slug, { [id(P3, 'Сколько денег')]: '200', [id(P3, 'Логин Rockstar')]: 'rs_player' });
      if (o4) S.confirmDelivered(store, o4);
      if (o2 && buyer.openDispute(b2.id, o2, { kind: 'dispute', reason: 'not_working', text: '' }).ok) S.onDispute(o2);
    } catch (e) { console.error('[demo] третий товар/спор:', e.message); }
    if (o3) { buyer.sendMessage(b1.id, o3, 'Добрый день! Данные от аккаунта указал, жду прокачку'); S.onBuyerMessage(o3); }
    S.sendDue();
  } catch (e) { console.error('[demo] магазин создан без части данных:', e.message); }
  return S.storeOf(user.id);
}
