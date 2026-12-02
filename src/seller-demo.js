// DEMO: магазин с товарами, заказами и перепиской для проверки кабинета продавца на предпросмотре.
// Работает только при config.demo (нет Digiseller и не боевой сервер). Убрать перед запуском: docs/spec/LAUNCH-TODO.md.
import { db, now, newId } from './db.js';
import { config } from './config.js';
import * as S from './seller.js';
import * as buyer from './buyer.js';
import { listCategories } from './catalog.js';
import { runArchive } from './chat-archive.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { demoMoney } from './money-demo.js';
import * as ADS from './seller-ads.js';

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
  db.prepare("UPDATE store_automsgs SET body = ? WHERE store_id = ? AND trigger = 'new_order'").run('**Спасибо за покупку!** 🎮\nКлюч и инструкция — в блоке «Ваш товар».\n1. Откройте PS Store → «Активировать код»\n2. Вставьте ключ: нажмите на него, чтобы скопировать\nПромокод на следующую покупку: {{RESET5}}\n*Если что-то не получится — напишите сюда.*', store.id);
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
    const p3 = S.saveProduct(store, null, { title: 'GTA Online: деньги на аккаунт', category_id: sub('gta-money'), description: 'Зачислим деньги GTA Online на ваш аккаунт Rockstar.\n\nМожно указать, сколько заплатить или сколько получить: впишите одно, а другое сайт посчитает. Например, 150 ₽ — это 10 млн $.\n\nОбычно зачисляем в течение 1–2 часов после оплаты.', delivery_type: 'manual', manual_mode: 'full_manual', price: '10', stock_mode: 'unlimited',
      params_json: JSON.stringify([{ type: 'qty', name: 'Сколько денег', unit: 'млн $', rate: 15, min: 10, max: 5000, step: 10, presets: [750, 1500, 3000] }, { type: 'input', name: 'Логин Rockstar', required: true }]), action: 'publish' }, user.id);
    const b1 = demoUser('demo-buyer1@reset.local', 'ViceFan'); const b2 = demoUser('demo-buyer2@reset.local', 'Lev_Play');
    const P1 = S.publicProduct(S.productFor(store, p1.id).product.slug); const P2 = S.publicProduct(S.productFor(store, p2.id).product.slug);
    const id = (P, name) => P.params.find((x) => x.label === name || x.name === name)?.id;
    const o1 = buy(b1, P1.slug, { [id(P1, 'Издание')]: 'std' });
    const o2 = buy(b2, P1.slug, { [id(P1, 'Издание')]: 'dlx' });
    const o3 = buy(b1, P2.slug, { [id(P2, 'Валюта')]: 'm100', [id(P2, 'Уровень')]: 'l200', [id(P2, 'Недвижимость')]: ['villa'], [id(P2, 'Логин Rockstar')]: 'vicefan_rs', [id(P2, 'Пароль')]: 'Qwerty-2026' });
    if (o1) {
      const past = Date.now() - 50 * 3600_000;
      S.sendDue();
      talk(store, o1, b1.id, past, [['b', 'Здравствуйте! А ключ точно турецкий? У меня аккаунт российский', 2], ['s', 'Добрый день! Да, Турция. На российский аккаунт не активируется — нужен турецкий. Создать его можно за пару минут, прислать инструкцию?', 5],
        ['b', 'Да, давайте', 1], ['s', '1) Выйдите из аккаунта на сайте PlayStation.\n2) «Создать аккаунт», страна — Турция.\n3) Зайдите с ним на консоли как второй пользователь и активируйте ключ.\nИграть можно с основного профиля.', 3],
        ['b', 'Получилось, игра качается. Спасибо!', 18], ['s', 'Отлично, приятной игры! Будем рады отзыву 🙂', 1]]);
      db.prepare('UPDATE orders SET delivered_at = ?, paid_at = ?, created_at = ? WHERE id = ?').run(new Date(past).toISOString(), new Date(past).toISOString(), past, o1);
      db.prepare('UPDATE store_ledger SET available_at = ? WHERE order_id = ?').run(Date.now() - 3600_000, o1);
      S.autoComplete();
      if (buyer.leaveReview(b1.id, o1, 5, 'Всё быстро, ключ рабочий').ok) S.onReview(o1);
    }
    try {
      const P3 = S.publicProduct(S.productFor(store, p3.id).product.slug);
      const o4 = buy(b2, P3.slug, { [id(P3, 'Сколько денег')]: '200', [id(P3, 'Логин Rockstar')]: 'rs_player' });
      if (o4) S.confirmDelivered(store, o4);
      if (o2) {
        backdate(o2, Date.now() - 5.2 * 3600_000);
        talk(store, o2, b2.id, Date.now() - 5 * 3600_000, [['b', 'Ключ не активируется, пишет «Код недействителен»', 3], ['s', 'Здравствуйте! Пришлите, пожалуйста, скриншот ошибки и в какой регион аккаунт', 12],
          ['b', 'Аккаунт турецкий, скрин ниже. Ввожу через PS Store на консоли', 4], ['s', 'Ключ проверил — он рабочий, у меня активировался бы. Попробуйте ввести через сайт PlayStation, а не с консоли', 20],
          ['b', 'Через сайт тоже ошибка. Хочу вернуть деньги', 35]]);
        if (buyer.openDispute(b2.id, o2, { kind: 'dispute', reason: 'not_working', text: 'Ключ не активируется ни на консоли, ни через сайт' }).ok) S.onDispute(o2);
        caseTalk(o2, [['buyer', 'support', 'Здравствуйте! Вижу спор по ключу GTA VI. Пришлите, пожалуйста, скриншот ошибки целиком и фото страницы аккаунта, где видна страна.', 10],
          ['buyer', 'buyer', 'Отправил скрин в чат заказа. Страна — Турция', 6], ['buyer', 'support', 'Спасибо. Проверяем ключ у продавца, ответим в течение часа. Деньги заморожены, продавец их не получит до решения.', 3],
          ['seller', 'support', 'Здравствуйте! Покупатель пишет, что ключ не активируется. Пришлите, пожалуйста, скриншот из вашего кабинета у поставщика, где видно, что ключ не был активирован раньше.', 12],
          ['seller', 'seller', 'Сейчас пришлю. Ключ из новой партии, раньше проблем не было', 8]], Date.now() - 3 * 3600_000);
      }
    } catch (e) { console.error('[demo] третий товар/спор:', e.message); }
    if (o3) {
      S.sendDue();
      talk(store, o3, b1.id, Date.now() - 40 * 60_000, [['b', 'Добрый день! Данные от аккаунта указал, жду прокачку', 2], ['b', 'Подскажите, сколько примерно по времени?', 6]]);
      S.onBuyerMessage(o3);
    }
    try { demoMoney(store, { b1, b2, P1, P3: S.publicProduct(S.productFor(store, p3.id).product.slug), id, o2 }); } catch (e) { console.error('[demo] деньги:', e.message); }
    try { demoAds(store, [p1.id, p2.id, p3.id]); } catch (e) { console.error('[demo] реклама:', e.message); }
    // Просмотры и переходы к оплате за 90 дней: просмотров всегда больше, чем переходов, переходов больше, чем заказов
    try {
      const up = db.prepare('INSERT INTO store_product_stats (product_id, day, views, checkouts) VALUES (?, ?, ?, ?) ON CONFLICT(product_id, day) DO UPDATE SET views = views + excluded.views, checkouts = checkouts + excluded.checkouts');
      [[p1.id, 46], [p2.id, 22], [p3.id, 30]].forEach(([pid, avg]) => {
        for (let d = 0; d < 90; d += 1) {
          const v = Math.max(3, Math.round(avg * (0.6 + Math.random() * 0.8) * (1 + (d < 30 ? 0.25 : 0))));
          up.run(pid, S.dayStart(Date.now() - d * 86_400_000), v, Math.round(v * (0.05 + Math.random() * 0.07)));
        }
      });
    } catch (e) { console.error('[demo] статистика:', e.message); }
    S.sendDue();
  } catch (e) { console.error('[demo] магазин создан без части данных:', e.message); }
  return S.storeOf(user.id);
}

// DEMO: «живая» площадка на предпросмотре — три магазина с товарами в подкатегориях, заказами, отзывами
// и перепиской из нескольких сообщений. Только при config.demo. Убрать перед запуском: docs/spec/LAUNCH-TODO.md.
const H = 3_600_000;
const code = (n) => Array.from({ length: n }, () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('')).join('-');
const keys = (count, parts = 3) => Array.from({ length: count }, () => code(parts)).join('\n');
// Переписка по заказу: [кто, текст, минут от начала]; время сообщений и заказа сдвигается в прошлое
function talk(store, orderId, buyerId, startMs, lines) {
  for (const [who, text] of lines) {
    if (who === 'b') buyer.sendMessage(buyerId, orderId, text);
    else S.reply(store, orderId, text);
  }
  const msgs = db.prepare('SELECT id FROM order_messages WHERE order_id = ? ORDER BY id').all(orderId);
  const mins = [0, ...lines.map((l) => l[2] ?? 3)];
  let t = startMs;
  msgs.forEach((m, i) => { t += (mins[Math.min(i, mins.length - 1)] || 1) * 60_000; db.prepare('UPDATE order_messages SET created_at = ?, read_at = COALESCE(read_at, ?) WHERE id = ?').run(t, t + 60_000, m.id); });
}
// Спор: личная переписка поддержки с покупателем и с продавцом (таблица case_msgs — src/admin/core.js)
function caseTalk(orderId, lines, startMs) {
  let t = startMs;
  try { for (const [side, sender, body, min] of lines) { t += (min || 2) * 60_000; db.prepare('INSERT INTO case_msgs (order_id, side, sender, actor, body, created_at) VALUES (?,?,?,?,?,?)').run(orderId, side, sender, sender === 'support' ? 'demo' : null, body, t); } } catch {}
}
// Демо-скриншот для чата: копия картинки сайта в папке загрузок
function demoShot() {
  try { const name = `${crypto.randomBytes(12).toString('hex')}.webp`; fs.copyFileSync(path.join(config.root, 'public/img/tiles/steam.webp'), path.join(S.uploadsDir, name)); return `/u/${name}`; } catch { return null; }
}
function backdate(orderId, ms) {
  if (!orderId) return;
  S.sendDue(); // автосообщение «Спасибо за покупку» — первым в переписке
  const iso = new Date(ms).toISOString();
  db.prepare('UPDATE orders SET created_at = ?, paid_at = ? WHERE id = ?').run(ms, iso, orderId);
  db.prepare('UPDATE orders SET delivered_at = ? WHERE id = ? AND delivered_at IS NOT NULL').run(new Date(ms + 60_000).toISOString(), orderId);
  db.prepare('UPDATE order_messages SET created_at = ?, read_at = COALESCE(read_at, ?) WHERE order_id = ?').run(ms + 60_000, ms + 120_000, orderId);
  try { db.prepare('UPDATE store_ledger SET created_at = ?, available_at = ? WHERE order_id = ?').run(ms, ms + 60_000 + S.HOLD_MS, orderId); } catch {}
}
// Ручная выдача: «Доставлено» — после последнего сообщения переписки
function deliver(store, orderId) {
  if (!orderId) return;
  S.confirmDelivered(store, orderId);
  const last = db.prepare("SELECT MAX(created_at) AS t FROM order_messages WHERE order_id = ? AND sender != 'system'").get(orderId).t || Date.now();
  const t = last + 60_000;
  db.prepare('UPDATE orders SET delivered_at = ? WHERE id = ?').run(new Date(t).toISOString(), orderId);
  db.prepare("UPDATE order_messages SET created_at = ? WHERE order_id = ? AND sender = 'system' AND created_at > ?").run(t, orderId, t);
  try { db.prepare('UPDATE store_ledger SET available_at = ? WHERE order_id = ?').run(t + S.HOLD_MS, orderId); } catch {}
}
function review(store, b, orderId, stars, text, replyText, atMs) {
  if (!orderId || !buyer.leaveReview(b.id, orderId, stars, text).ok) return;
  db.prepare('UPDATE order_reviews SET created_at = ? WHERE order_id = ?').run(atMs, orderId);
  if (replyText) S.replyReview(store, orderId, replyText);
}

// Автосообщения демо-магазинов — с форматированием (7.12.9), чтобы было видно, как это выглядит у покупателя
const AUTO = {
  ViceKeys: '**Спасибо за покупку!** 🎮\nКлюч уже в заказе, в блоке «Ваш товар».\n1. Включите VPN нужного региона\n2. Откройте [страницу активации](https://redeem.microsoft.com)\n3. Вставьте ключ и подтвердите\nСкидка 5% на следующую покупку: {{VICE5}}\n*Если ключ не активируется — напишите сюда, отвечаем за 10 минут.*',
  'LS Boost': '**Заказ принят** 💰\nНачнём в течение часа. Пока идёт работа, **не заходите в игру** — иначе прогресс может не сохраниться.\n- Двухэтапную защиту лучше отключить на время работы\n- Когда закончим, напишем сюда\nЗапасной контакт в Discord: ||lsboost_support||',
  GiftHub: '**Спасибо, что выбрали GiftHub!**\nРаботаем с 9:00 до 23:00 по Москве. Если заказ пришёл ночью, выполним утром.\nКод карты (если он есть) — в блоке «Ваш товар».',
};
export function ensureDemoMarket() {
  if (!config.demo) return;
  if (db.prepare("SELECT 1 FROM stores WHERE name = 'ViceKeys'").get()) return;
  const sub = (slug) => db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)?.id || null;
  const cat = (slug) => db.prepare('SELECT id FROM categories WHERE slug = ? AND parent_id IS NULL').get(slug)?.id || null;
  const mk = (email, nick, name, about, ageDays) => {
    const u = demoUser(email, nick);
    const r = S.createStore(u.id, { name, about, agree: '1' });
    if (!r.ok) return null;
    db.prepare('UPDATE stores SET created_at = ? WHERE id = ?').run(Date.now() - ageDays * 24 * H, r.store.id);
    if (AUTO[name]) db.prepare("UPDATE store_automsgs SET body = ? WHERE store_id = ? AND trigger = 'new_order'").run(AUTO[name], r.store.id);
    return { store: r.store, owner: u };
  };
  const product = (s, body, image) => {
    const r = S.saveProduct(s.store, null, { action: 'publish', ...body }, s.owner.id);
    if (!r.ok) return null;
    if (image) db.prepare('UPDATE store_products SET image = ? WHERE id = ?').run(image, r.id);
    db.prepare('UPDATE store_products SET created_at = ? WHERE id = ?').run(Date.now() - 20 * 24 * H, r.id);
    return S.publicProduct(S.productFor(s.store, r.id).product.slug);
  };
  const pid = (P, name) => P.params.find((x) => x.name === name || x.label === name)?.id;
  const B = {
    kir: demoUser('demo-kirill@reset.local', 'Kirill_M'), nas: demoUser('demo-nastya@reset.local', 'nastya.play'),
    den: demoUser('demo-den@reset.local', 'Den4ik'), mar: demoUser('demo-marat@reset.local', 'Marat'),
    ols: demoUser('demo-olesya@reset.local', 'Олеся'), vic: demoUser('demo-buyer1@reset.local', 'ViceFan'),
  };
  const ago = (h) => Date.now() - h * H;
  try {
    // 1. ViceKeys — ключи, автовыдача
    const vk = mk('demo-store-vk@reset.local', 'vicekeys', 'ViceKeys', 'Ключи для PlayStation, Xbox и Steam. Выдаём сразу после оплаты, помогаем с активацией.', 420);
    if (vk) {
      const ed = JSON.stringify([{ type: 'radio', name: 'Издание', required: true, split: true, variants: [{ id: 'std', name: 'Standard', default: true, value: 0 }, { id: 'dlx', name: 'Deluxe', value: 1700 }] }]);
      const k1 = product(vk, { title: 'GTA VI — ключ Xbox Series X|S, Аргентина', category_id: sub('gta-keys'), price: '6490', delivery_type: 'auto', params_json: ed,
        description: 'Цифровой ключ GTA VI для Xbox Series X|S. Регион Аргентина: активируется на любом аккаунте через VPN, играть можно без VPN.\n\nПосле оплаты ключ сразу появится в заказе.',
        instruction: '1. Включите VPN Аргентины на компьютере или телефоне.\n2. Откройте redeem.microsoft.com и войдите в свой аккаунт Xbox.\n3. Вставьте ключ из блока «Ваш товар» и подтвердите.\n4. Отключите VPN — игра появится в библиотеке консоли.',
        keys: keys(14) }, '/static/img/tiles/xbox.webp');
      const k2 = product(vk, { title: 'GTA VI Standard Edition — ключ PS5, Турция', category_id: sub('gta-keys'), price: '7490', delivery_type: 'auto', params_json: ed,
        description: 'Код для PlayStation Store турецкого региона. Нужен турецкий аккаунт PSN — если его нет, напишите в чат, поможем создать.',
        instruction: '1. Зайдите в PS Store под турецким аккаунтом.\n2. Откройте меню профиля → «Активировать код».\n3. Введите код из заказа.\n4. Скачайте игру из библиотеки.', keys: keys(9) }, '/static/img/tiles/ps.webp');
      const k3 = product(vk, { title: 'Red Dead Redemption 2 — ключ Steam, Россия и СНГ', category_id: sub('games-steam'), price: '1290', delivery_type: 'auto',
        description: 'Ключ активации Steam для России и СНГ. Полная версия игры, без ограничений по времени.', instruction: 'Steam → «Игры» → «Активировать через Steam» → вставьте ключ.', keys: keys(30) }, '/static/img/tiles/steam.webp');
      if (k1) {
        const o = buy(B.kir, k1.slug, { [pid(k1, 'Издание')]: 'std' }); backdate(o, ago(26 * 24));
        talk(vk.store, o, B.kir.id, ago(26 * 24), [['b', 'Добрый день! Ключ ввёл, пишет «код уже использован»', 4], ['s', 'Здравствуйте! VPN Аргентины был включён, когда вводили?', 2],
          ['b', 'Нет, без VPN', 1], ['s', 'Из-за этого Microsoft и не даёт активировать. Включите VPN, выйдите из аккаунта на сайте и зайдите снова — потом вставьте ключ ещё раз.', 3],
          ['b', 'Получилось! Игра в библиотеке', 9], ['s', 'Отлично, приятной игры! Будем рады отзыву 🙂', 1]]);
        review(vk.store, B.kir, o, 5, 'Сначала не активировался, продавец за пять минут объяснил, что не так с VPN. Всё работает.', 'Спасибо! Обращайтесь.', ago(26 * 24 - 1));
        const o2 = buy(B.nas, k1.slug, { [pid(k1, 'Издание')]: 'dlx' }); backdate(o2, ago(9 * 24));
        review(vk.store, B.nas, o2, 5, 'Ключ пришёл сразу, активировала по инструкции', null, ago(9 * 24 - 2));
        const o3 = buy(B.mar, k1.slug, { [pid(k1, 'Издание')]: 'std' }); backdate(o3, ago(3 * 24));
        review(vk.store, B.mar, o3, 4, 'Всё ок, но инструкцию про VPN лучше написать в описании крупнее', 'Учли, добавили в описание. Спасибо!', ago(3 * 24 - 1));
      }
      if (k2) {
        const o = buy(B.den, k2.slug, { [pid(k2, 'Издание')]: 'std' }); backdate(o, ago(14 * 24));
        talk(vk.store, o, B.den.id, ago(14 * 24), [['b', 'Здравствуйте, у меня аккаунт российский. Код подойдёт?', 2], ['s', 'Добрый день! Нет, код только для турецкого PS Store. Можно создать новый турецкий аккаунт за пару минут — прислать инструкцию?', 4],
          ['b', 'Да, пришлите', 1], ['s', '1) На сайте PlayStation выйдите из аккаунта.\n2) «Создать аккаунт», страна — Турция, адрес любой из Стамбула.\n3) Зайдите с ним на консоли как второй пользователь и активируйте код.\nИграть можно с основного профиля.', 3],
          ['b', 'Всё сделал, игра скачивается. Спасибо большое', 25]]);
        review(vk.store, B.den, o, 5, 'Помогли создать турецкий аккаунт, всё подробно', null, ago(14 * 24 - 3));
        const o2 = buy(B.ols, k2.slug, { [pid(k2, 'Издание')]: 'std' }); backdate(o2, ago(30));
      }
      if (k3) {
        for (const [b, h, st, t] of [[B.vic, 200, 5, 'Быстро и дёшево'], [B.mar, 120, 5, ''], [B.nas, 50, 4, 'Ключ рабочий']]) { const o = buy(b, k3.slug, {}); backdate(o, ago(h)); review(vk.store, b, o, st, t, null, ago(h - 1)); }
        // Старый заказ со скриншотом: через 30 дней после завершения фото уходит в архив (src/chat-archive.js)
        const old = buy(B.kir, k3.slug, {}); backdate(old, ago(45 * 24));
        const shot = demoShot();
        if (old && shot) {
          talk(vk.store, old, B.kir.id, ago(45 * 24), [['b', 'Steam пишет, что ключ уже активирован. Скрин ниже', 3], ['s', 'Проверил: ключ активирован на вашем же аккаунте пять минут назад. Загляните в библиотеку', 6], ['b', 'Точно, игра там. Спасибо!', 4]]);
          const m = db.prepare("SELECT id FROM order_messages WHERE order_id = ? AND sender = 'buyer' ORDER BY id LIMIT 1").get(old);
          if (m) db.prepare('UPDATE order_messages SET images = ? WHERE id = ?').run(JSON.stringify([shot]), m.id);
          db.prepare("UPDATE orders SET status = 'completed', completed_at = ? WHERE id = ?").run(new Date(ago(43 * 24)).toISOString(), old);
        }
      }
    }
    // 2. LS Boost — услуги (прокачка), ручная выдача
    const ls = mk('demo-store-ls@reset.local', 'lsboost', 'LS Boost', 'Прокачка GTA Online на ваш аккаунт: деньги, уровень, недвижимость. Работаем вручную, без читов.', 160);
    if (ls) {
      const b1 = product(ls, { title: 'GTA Online: 100 млн $ и 120 уровень на ваш аккаунт', category_id: sub('gta-boost'), price: '1490', delivery_type: 'manual', manual_mode: 'full_manual',
        description: 'Заходим на ваш аккаунт и прокачиваем вручную за 2–4 часа. Подходит для PS5, Xbox Series и PC.\n\nВо время работы не заходите в игру.',
        params_json: JSON.stringify([{ type: 'radio', name: 'Платформа', required: true, variants: [{ id: 'ps', name: 'PS5', default: true, value: 0 }, { id: 'xb', name: 'Xbox Series', value: 0 }, { id: 'pc', name: 'PC', value: 200 }] },
          { type: 'input', name: 'Логин Rockstar', required: true }, { type: 'input', name: 'Пароль', required: true }]) }, '/static/img/tiles/gta.webp');
      const b2 = product(ls, { title: 'GTA Online: деньги на аккаунт от 10 млн $', category_id: sub('gta-money'), delivery_type: 'manual', manual_mode: 'full_manual',
        description: 'Укажите сумму — посчитаем цену. Деньги зачисляем безопасным способом, без бана.',
        params_json: JSON.stringify([{ type: 'qty', name: 'Сколько денег', unit: 'млн $', rate: 12, min: 10, max: 3000, step: 10, presets: [100, 500, 1000] }, { type: 'input', name: 'Логин Rockstar', required: true }]) }, '/static/img/tiles/gta.webp');
      if (b1) {
        const o = buy(B.vic, b1.slug, { [pid(b1, 'Платформа')]: 'ps', [pid(b1, 'Логин Rockstar')]: 'vicefan_rs', [pid(b1, 'Пароль')]: '••••••' }); backdate(o, ago(6 * 24));
        talk(ls.store, o, B.vic.id, ago(6 * 24), [['b', 'Здравствуйте! Оплатил прокачку, аккаунт на PS5. Логин указал в заказе', 1],
          ['s', 'Добрый день! Вижу заказ. Двухэтапная защита на аккаунте включена?', 6], ['b', 'Да, код приходит на почту', 2],
          ['s', 'Тогда будьте на связи: когда начну, пришлю запрос, а вы скинете код сюда. Начну минут через 20.', 1], ['s', 'Начинаю. Пришёл код?', 22],
          ['b', '481 207', 1], ['s', 'Зашёл. Займёт около двух часов, в игру пока не заходите.', 2],
          ['s', 'Готово: 100 млн $ на счёте, уровень 120. Можно заходить. Пароль советую сменить.', 128], ['b', 'Всё на месте, спасибо! Быстро', 15]]);
        deliver(ls.store, o);
        review(ls.store, B.vic, o, 5, 'Сделали за 2 часа, всё на месте. Продавец всё время был на связи', 'Спасибо, что выбрали нас!', ago(6 * 24 - 4));
        const o2 = buy(B.den, b1.slug, { [pid(b1, 'Платформа')]: 'pc', [pid(b1, 'Логин Rockstar')]: 'den4ik_gta', [pid(b1, 'Пароль')]: '••••••' }); backdate(o2, ago(2));
        talk(ls.store, o2, B.den.id, ago(2), [['b', 'Привет, когда начнёте? Хочу вечером поиграть', 1], ['s', 'Здравствуйте! Через час освобожусь и начну, к 21:00 по Москве будет готово.', 7], ['b', 'Ок, жду', 2]]);
      }
      if (b2) {
        const o = buy(B.mar, b2.slug, { [pid(b2, 'Сколько денег')]: '500', [pid(b2, 'Логин Rockstar')]: 'marat_ls' }); backdate(o, ago(11 * 24));
        deliver(ls.store, o);
        review(ls.store, B.mar, o, 5, '500 миллионов за вечер, без проблем', null, ago(11 * 24 - 5));
      }
    }
    // 3. GiftHub — пополнения и подписки
    const gh = mk('demo-store-gh@reset.local', 'gifthub', 'GiftHub', 'Пополнение Steam и PSN, подписки Spotify и ChatGPT. Работаем каждый день с 9 до 23 по Москве.', 300);
    if (gh) {
      const g1 = product(gh, { title: 'Пополнение Steam, Россия — зачисление за 5 минут', category_id: sub('topup-steam'), delivery_type: 'manual', manual_mode: 'automatic_manual',
        description: 'Пополним ваш кошелёк Steam по логину. Комиссия уже в цене.',
        params_json: JSON.stringify([{ type: 'qty', name: 'Сумма пополнения', unit: '₽', rate: 1.08, min: 100, max: 30000, step: 50, presets: [500, 1000, 3000] }, { type: 'input', name: 'Логин Steam', required: true }]) }, '/static/img/tiles/steam.webp');
      const g2 = product(gh, { title: 'Карта PlayStation Store 20 $ (США)', category_id: sub('topup-psn'), price: '2190', delivery_type: 'auto', keys: keys(25, 3),
        description: 'Подарочная карта PSN на 20 долларов для американского аккаунта.', instruction: 'PS Store → меню профиля → «Активировать код» → введите код.' }, '/static/img/tiles/ps.webp');
      const g3 = product(gh, { title: 'Spotify Premium Individual — 3 месяца на ваш аккаунт', category_id: cat('subscriptions'), price: '1190', delivery_type: 'manual', manual_mode: 'full_manual',
        description: 'Подключим Premium на ваш аккаунт. Плейлисты и подписки сохранятся.', params_json: JSON.stringify([{ type: 'input', name: 'Почта аккаунта Spotify', required: true }]) }, '/static/img/tiles/spotify.webp');
      const g4 = product(gh, { title: 'ChatGPT Plus — 1 месяц на ваш аккаунт', category_id: cat('subscriptions'), price: '2290', delivery_type: 'manual', manual_mode: 'full_manual',
        description: 'Оплатим подписку Plus на ваш аккаунт OpenAI. Нужен доступ к аккаунту на 10 минут.', params_json: JSON.stringify([{ type: 'input', name: 'Почта аккаунта', required: true }]) }, '/static/img/tiles/gpt.webp');
      const g5 = product(gh, { title: 'Telegram Premium на 3 месяца — подарочная ссылка', category_id: cat('subscriptions'), price: '1390', delivery_type: 'link', link_url: 'https://t.me/giftcode/DEMO-RESET-3M',
        description: 'После оплаты на странице заказа появится подарочная ссылка. Откройте её в Telegram — Premium подключится на ваш аккаунт.' }, '/demo/tile/telegram.svg');
      // Тестовый товар со ВСЕМИ видами параметров, длинным описанием, подсказкой-окном и 24 отзывами — для проверки страницы товара
      const DESC = [
        '**PS Plus на ваш аккаунт PSN (Турция или Украина) — Основная, Экстра, Люкс и EA Play**',
        'Подписку оформляем на ваш собственный аккаунт. Покупки, трофеи и сохранения остаются у вас. Работаем каждый день с 9 до 23 по Москве.',
        '',
        '**Как быстро**',
        'Обычно 10–30 минут после того, как вы пришлёте данные в чат заказа. Ночью заказы ждут до 9 утра.',
        '',
        '**Что входит**',
        '- Тариф и срок — те, что вы выбрали выше',
        '- Регион аккаунта: Турция или Украина (другой регион не подойдёт)',
        '- Каталог игр — в тарифах Экстра и Люкс',
        '- EA Play — по желанию, отдельной галочкой',
        '',
        '**Как получить подписку**',
        '1. Выберите тариф и регион, укажите почту аккаунта и оплатите заказ',
        '2. Включите двухфакторную защиту и сохраните резервные коды (как это сделать — в кнопке «Как оформить подписку PS Plus?» выше)',
        '3. Пришлите в чат заказа пароль и два неиспользованных резервных кода',
        '4. Дождитесь сообщения «Готово» — подписка появится в профиле',
        '5. Смените пароль после выполнения заказа',
        '',
        '**Где взять резервные коды**',
        'Настройки → Пользователи и учётные записи → Безопасность → Двухэтапная аутентификация → Резервные коды. Коды одноразовые: присылайте только неиспользованные.',
        '',
        '**Продление**',
        'Новый срок добавляется к текущему, если тариф тот же. При смене тарифа (например, с Основной на Экстра) остаток пересчитает Sony.',
        '',
        '**Условия и гарантия**',
        '- Гарантия на весь оплаченный срок подписки',
        '- Аккаунты других регионов не подходят — проверьте регион до покупки',
        '- Если неверно указали почту или коды, напишите в чат: поправим без доплаты',
        '- Вопросы до покупки — в чат магазина, отвечаем в течение 15 минут',
        '',
        'Промокод на следующий заказ: {{PSPLUS5}} — скидка 5%. ||Секрет: по выходным отвечаем быстрее||',
      ].join('\n');
      const gT = product(gh, { title: 'ТЕСТ: все виды параметров — PS Plus на ваш аккаунт (Турция, Украина)', category_id: cat('subscriptions'), price: '990', delivery_type: 'manual', manual_mode: 'full_manual',
        description: DESC,
        hint_title: 'Как оформить подписку PS Plus?',
        hint_text: 'Подписку оформляет продавец: он входит в ваш аккаунт после того, как вы пришлёте данные.\n\n**До оплаты** включите двухфакторную защиту и сохраните резервные коды.\n\n**Продавцу понадобятся:**\n- почта аккаунта (логин)\n- пароль\n- два неиспользованных резервных кода\n\n**Как включить двухфакторную защиту на PS5**\n1. Настройки → Пользователи и учётные записи → Безопасность\n2. Двухэтапная аутентификация → Приложение-аутентификатор\n3. Отсканируйте QR-код в приложении и введите код из него\n4. Сохраните резервные коды — их показывают один раз\n\nПосле выполнения заказа пароль можно сменить.',
        params_json: JSON.stringify([
          { type: 'radio', name: 'Тариф и срок', required: true, variants: [
            { id: 'e1', name: 'Основная, 1 месяц', default: true, value: 0 }, { id: 'e3', name: 'Основная, 3 месяца', value: 900 }, { id: 'e12', name: 'Основная, 12 месяцев', value: 2900 },
            { id: 'x1', name: 'Экстра, 1 месяц', value: 450 }, { id: 'x3', name: 'Экстра, 3 месяца', value: 1600 }, { id: 'x12', name: 'Экстра, 12 месяцев', value: 4900 },
            { id: 'l1', name: 'Люкс, 1 месяц', value: 700 }, { id: 'l12', name: 'Люкс, 12 месяцев', value: 5900 }] },
          { type: 'select', name: 'Регион аккаунта', required: true, variants: [{ id: 'tr', name: 'Турция', default: true, value: 0 }, { id: 'ua', name: 'Украина', value: 5, mode: 'pct' }] },
          { type: 'checkbox', name: 'Дополнительно', required: false, variants: [{ id: 'ea1', name: 'EA Play, 1 месяц', value: 350 }, { id: 'ea12', name: 'EA Play, 12 месяцев', value: 1900 }, { id: 'acc', name: 'Новый аккаунт PSN с почтой', value: 250 }] },
          { type: 'input', name: 'Почта аккаунта PSN', required: true, placeholder: 'name@example.com' },
          { type: 'textarea', name: 'Комментарий продавцу', required: false, placeholder: 'Например: удобное время для активации' },
          { type: 'checkbox', name: 'Условия покупки', required: true, variants: [{ id: 'ok', name: 'Я прочитал описание и проверил регион аккаунта', value: 0 }] },
        ]) }, '/static/img/tiles/ps.webp');
      if (gT) {
        const who = [B.kir, B.nas, B.den, B.mar, B.ols, B.vic];
        const txt = ['Всё оформили за 15 минут, подписка на месте', 'Быстро и вежливо', 'Продлил Экстра на год, всё ок', '', 'Подсказали, где взять резервные коды', 'Третий раз беру, стабильно',
          'Долго ждал ночью, но утром сделали', 'Люкс на месяц, работает', '', 'Нормально', 'Отличный магазин', 'Сделали даже раньше, чем обещали'];
        for (let i = 0; i < 24; i++) {
          const b = who[i % who.length];
          const defs = Object.fromEntries(gT.params.filter((x) => x.type === 'radio' || x.type === 'select').map((x) => [x.id, (x.variants.find((v) => v.default) || x.variants[0]).id]));
          const o = buy(b, gT.slug, { ...defs, [pid(gT, 'Условия покупки')]: [gT.params.find((x) => x.name === 'Условия покупки').variants[0].id], [pid(gT, 'Почта аккаунта PSN')]: `${b.nickname || 'user'}@example.com` });
          backdate(o, ago(30 + i * 37)); deliver(gh.store, o);
          review(gh.store, b, o, i === 6 ? 3 : i % 5 === 3 ? 4 : 5, txt[i % txt.length], i === 6 ? 'Простите за ожидание: ночью заказы ждут до 9 утра, это написано в описании.' : null, ago(29 + i * 37));
        }
      }
      if (g5) { const o = buy(B.den, g5.slug, {}); backdate(o, ago(40)); review(gh.store, B.den, o, 5, 'Ссылка пришла сразу, всё активировалось', null, ago(39)); }
      if (g1) { const o = buy(B.ols, g1.slug, { [pid(g1, 'Сумма пополнения')]: '1000', [pid(g1, 'Логин Steam')]: 'olesya_k' }); backdate(o, ago(5 * 24)); deliver(gh.store, o); review(gh.store, B.ols, o, 5, 'Пришло за 3 минуты', null, ago(5 * 24 - 1)); }
      if (g2) { for (const [b, h] of [[B.kir, 300], [B.den, 90], [B.vic, 20]]) { const o = buy(b, g2.slug, {}); backdate(o, ago(h)); review(gh.store, b, o, 5, h === 90 ? 'Код рабочий, спасибо' : '', null, ago(h - 1)); } }
      if (g3) {
        const o = buy(B.nas, g3.slug, { [pid(g3, 'Почта аккаунта Spotify')]: 'nastya@example.com' }); backdate(o, ago(4 * 24));
        talk(gh.store, o, B.nas.id, ago(4 * 24), [['s', 'Здравствуйте! Для подключения нужно войти в ваш аккаунт. Пришлите, пожалуйста, пароль — после подключения смените его.', 3],
          ['b', 'А без пароля никак?', 5], ['s', 'Можно через семейную подписку, но тогда вас добавят в чужую семью, и при выходе из неё Premium пропадёт. Через ваш аккаунт надёжнее.', 2],
          ['b', 'Поняла, пароль: ••••••••', 4], ['s', 'Подключил, Premium активен до 1 марта. Пароль можно менять.', 11], ['b', 'Работает, спасибо!', 30]]);
        deliver(gh.store, o);
        review(gh.store, B.nas, o, 4, 'Подключили, но пришлось давать пароль', 'Спасибо за отзыв! Без входа в аккаунт Spotify подписку не подключить.', ago(4 * 24 - 2));
      }
      if (g4) { const o = buy(B.mar, g4.slug, { [pid(g4, 'Почта аккаунта')]: 'marat@example.com' }); backdate(o, ago(18 * 24)); deliver(gh.store, o); review(gh.store, B.mar, o, 5, 'Всё быстро', null, ago(18 * 24 - 1)); }
    }
    // Скидки с таймером на нескольких товарах — чтобы было видно, как это выглядит в каталоге и на странице товара
    const disc = db.prepare("UPDATE store_products SET discount_pct = ?, discount_until = ? WHERE title LIKE ? AND discount_pct = 0");
    disc.run(54, Date.now() + 13 * H + 40 * 60000, 'ТЕСТ: все виды параметров%');
    disc.run(20, Date.now() + 2 * 24 * H, 'GTA VI — ключ Xbox%');
    disc.run(15, Date.now() + 5 * H, 'Spotify Premium%');
    // Лидер-блок: 2 товара в GTA (решение Arthur 01.12 — заметнее остальных)
    const lead = db.prepare("SELECT p.slug FROM store_products p JOIN categories c ON c.id = p.category_id WHERE p.status = 'active' AND (c.slug = 'gta' OR c.parent_id = 'cat_gta') ORDER BY p.created_at LIMIT 2").all().map((r) => r.slug);
    if (lead.length) db.prepare("UPDATE categories SET leaders = ? WHERE slug = 'gta' AND leaders IS NULL").run(lead.join('\n'));
    S.autoComplete();
    runArchive().catch(() => {});
    // «Заказ завершён» — через 48 ч после доставки, а не в момент запуска сервера
    db.prepare(`UPDATE order_messages SET created_at = (SELECT CAST(strftime('%s', o.delivered_at) AS INTEGER) * 1000 + ? FROM orders o WHERE o.id = order_messages.order_id)
      WHERE sender = 'system' AND body = 'Заказ завершён' AND order_id IN (SELECT o.id FROM orders o JOIN stores s ON s.id = o.store_id WHERE s.name IN ('ViceKeys', 'LS Boost', 'GiftHub'))`).run(S.HOLD_MS);
  } catch (e) { console.error('[demo] площадка создана не полностью:', e.stack); }
}

// DEMO (разбор 8): реклама выглядит рабочей — баланс побольше, 2 шаблона, ставки на сегодня у вас и у других
// продавцов («Места в категориях») и план на неделю вперёд. Убрать перед запуском вместе с остальным демо.
function demoAds(store, [p1, p2, p3]) {
  ADS.topup(store, 9200, true);
  ADS.saveTemplate(store, { name: 'Главный товар', bid_l3: '150', days: '7' });
  ADS.saveTemplate(store, { name: 'Второстепенные товары', bid_l3: '30', days: '7' });
  const today = ADS.dayKey();
  const run = db.prepare("INSERT INTO ad_days (campaign_id, store_id, product_id, category_id, ctx, day, bid, status, k) VALUES ('',?,?,?,'l3',?,?,'running',?)");
  const pay = db.prepare('INSERT INTO store_ad_money (store_id, campaign_id, amount, kind, note, created_at) VALUES (?,?,?,?,?,?)');
  const cat = (pid) => db.prepare('SELECT category_id FROM store_products WHERE id = ?').get(pid)?.category_id;
  // сегодня: ваши два товара
  [[p1, 120], [p3, 40]].forEach(([pid, bid]) => { if (cat(pid)) { run.run(store.id, pid, cat(pid), today, bid, ADS.AD.k); pay.run(store.id, null, -bid, 'ad', 'Реклама на сегодня (демо)', now() - 6 * 3_600_000); } });
  // сегодня: товары других продавцов в тех же подкатегориях — без имён, только места и суммы
  const others = db.prepare("SELECT id, store_id, category_id FROM store_products WHERE store_id != ? AND status = 'active' AND category_id IN (?, ?, ?)").all(store.id, cat(p1), cat(p2), cat(p3));
  const bids = [260, 90, 75, 55, 35, 25, 15];
  others.forEach((o, i) => run.run(o.store_id, o.id, o.category_id, today, bids[i % bids.length], ADS.AD.k));
  // план вперёд: главный товар — 150 ₽ на 7 дней, второстепенные — 30 ₽ на 3 дня
  const ch = [];
  for (let d = 1; d <= 7; d += 1) ch.push({ product: p1, ctx: 'l3', day: ADS.addDays(today, d), bid: 150 });
  for (let d = 1; d <= 3; d += 1) { ch.push({ product: p3, ctx: 'l3', day: ADS.addDays(today, d), bid: 30 }); ch.push({ product: p2, ctx: 'l3', day: ADS.addDays(today, d), bid: 30 }); }
  ADS.savePlan(store, ch, 1e9);
}
