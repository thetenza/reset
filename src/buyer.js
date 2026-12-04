// Кабинет покупателя (MVP 2, блок 2): избранное, покупки, страница заказа, отзыв, профиль.
import { formatHtml } from './fmt.js';
import { db, now, newId, tx, orderNo } from './db.js';
import { config } from './config.js';
import { setting } from './settings.js';
import * as catalog from './catalog.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { uploadsDir } from './seller.js';

const SLUG = /^[a-z0-9-]{1,64}$/;
const FAV_LIMIT = 500;

// ---------- Избранное (2.12) ----------
export const favoriteSlugs = (userId) =>
  db.prepare('SELECT product_slug FROM favorites WHERE user_id = ? ORDER BY created_at DESC').all(userId).map((r) => r.product_slug);

// Товар можно добавить, только если он существует и не скрыт (недоступное не переносим, 2.12.1 п.5)
const productExists = (slug) => {
  const f = catalog.getRowBySlug(slug);
  if (f.row && f.row.visibility !== 'hidden') return true;
  // Разбор 14: товары магазинов продавцов тоже можно добавить в избранное
  return Boolean(db.prepare("SELECT 1 FROM store_products WHERE slug = ? AND status = 'active'").get(slug));
};

export function setFavorite(userId, slug, on) {
  if (!SLUG.test(String(slug))) return { ok: false, error: 'bad_slug' };
  if (on) {
    if (!productExists(slug)) return { ok: false, error: 'not_found' };
    const n = db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').get(userId).n;
    if (n >= FAV_LIMIT) return { ok: false, error: 'limit' };
    db.prepare('INSERT OR IGNORE INTO favorites (user_id, product_slug, created_at) VALUES (?,?,?)').run(userId, slug, now());
  } else {
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND product_slug = ?').run(userId, slug);
  }
  return { ok: true, favorites: favoriteSlugs(userId) };
}

// 2.12.1: мёрдж гостевого избранного при входе — объединение без дублей
export function mergeFavorites(userId, slugs) {
  const list = (Array.isArray(slugs) ? slugs : []).map(String).filter((s) => SLUG.test(s)).slice(0, 100);
  tx(() => {
    const ins = db.prepare('INSERT OR IGNORE INTO favorites (user_id, product_slug, created_at) VALUES (?,?,?)');
    list.forEach((s, i) => { if (productExists(s)) ins.run(userId, s, now() - i); });
  });
  return { ok: true, favorites: favoriteSlugs(userId) };
}

// ---------- 2.12.3: избранные магазины ----------
db.exec(`CREATE TABLE IF NOT EXISTS favorite_stores (
  user_id TEXT NOT NULL, store_id TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, store_id))`);
export const FAV_STORES_LIMIT = 100;
export const isFavStore = (userId, storeId) => Boolean(db.prepare('SELECT 1 FROM favorite_stores WHERE user_id = ? AND store_id = ?').get(userId, storeId));
export function toggleFavStore(userId, storeId, on) {
  const store = db.prepare("SELECT id FROM stores WHERE id = ? AND status = 'active'").get(String(storeId || ''));
  if (on) {
    if (!store) return { ok: false, error: 'not_found' };
    if (db.prepare('SELECT COUNT(*) AS n FROM favorite_stores WHERE user_id = ?').get(userId).n >= FAV_STORES_LIMIT) return { ok: false, error: 'limit' };
    db.prepare('INSERT OR IGNORE INTO favorite_stores (user_id, store_id, created_at) VALUES (?,?,?)').run(userId, store.id, now());
  } else {
    db.prepare('DELETE FROM favorite_stores WHERE user_id = ? AND store_id = ?').run(userId, String(storeId || ''));
  }
  return { ok: true, on: Boolean(on) };
}
// Только активные магазины; заблокированный пропадает из списка, но запись остаётся
export const favStores = (userId) => db.prepare(`SELECT s.id, s.name, s.slug, s.about,
    (SELECT COUNT(*) FROM store_products p WHERE p.store_id = s.id AND p.status = 'active') AS products
  FROM favorite_stores f JOIN stores s ON s.id = f.store_id AND s.status = 'active'
  WHERE f.user_id = ? ORDER BY f.created_at DESC`).all(userId);

// ---------- 2.16: аватар (загрузка и удаление) ----------
// Картинка приходит уже обрезанной в браузере (квадрат 256 px, jpeg), храним как фото товаров
const dropUpload = (url) => {
  const m = /^\/u\/([0-9a-f]{24}\.(?:jpg|png|webp))$/.exec(String(url || ''));
  if (m) fs.rm(path.join(uploadsDir, m[1]), { force: true }, () => {});
};
export function setAvatar(userId, dataUrl) {
  const old = db.prepare('SELECT avatar FROM users WHERE id = ?').get(userId)?.avatar;
  if (!dataUrl) {
    db.prepare('UPDATE users SET avatar = NULL WHERE id = ?').run(userId);
    dropUpload(old);
    return { ok: true, avatar: null };
  }
  const url = saveChatImage(dataUrl, 300_000);
  if (!url) return { ok: false, error: 'Не получилось загрузить фото. Подойдёт JPG, PNG или WebP.' };
  db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(url, userId);
  dropUpload(old);
  return { ok: true, avatar: url };
}

// ---------- 2.16: удаление аккаунта ----------
// Заказы остаются (учёт и споры), личные данные стираются, все входы завершаются.
// Нельзя удалить, пока есть незавершённые заказы или свой магазин.
const OPEN_STATUSES = ['paid', 'delivered', 'dispute'];
export function deletionBlockers(userId) {
  const open = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status IN (${OPEN_STATUSES.map(() => '?').join(',')})`).get(userId, ...OPEN_STATUSES).n;
  const store = db.prepare('SELECT 1 FROM stores WHERE owner_user_id = ?').get(userId);
  return { openOrders: open, hasStore: Boolean(store) };
}
export function deleteAccount(userId, { confirm } = {}) {
  if (String(confirm || '').trim().toUpperCase() !== 'УДАЛИТЬ') return { ok: false, error: 'Чтобы удалить аккаунт, введите слово УДАЛИТЬ.' };
  const b = deletionBlockers(userId);
  if (b.hasStore) return { ok: false, error: 'У вас есть магазин. Сначала закройте его через поддержку.' };
  if (b.openOrders) return { ok: false, error: 'Есть незавершённые заказы. Дождитесь их завершения и попробуйте снова.' };
  const old = db.prepare('SELECT avatar FROM users WHERE id = ?').get(userId)?.avatar;
  tx(() => {
    db.prepare(`UPDATE users SET email = ?, nickname = NULL, name = NULL, birthdate = NULL, gender = NULL, phone = NULL,
      avatar = NULL, marketing_opt_in = 0, deleted_at = ? WHERE id = ?`).run(`deleted-${userId}@deleted.invalid`, now(), userId);
    db.prepare('DELETE FROM favorites WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM favorite_stores WHERE user_id = ?').run(userId);
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now(), userId);
  });
  dropUpload(old);
  return { ok: true };
}

// ---------- Профиль (2.16) ----------
export const getProfile = (userId) => db.prepare('SELECT id, email, nickname, name, birthdate, gender, phone, marketing_opt_in, created_at FROM users WHERE id = ?').get(userId);

export function updateProfile(userId, body) {
  const clean = (v, max) => { const s = String(v ?? '').trim().slice(0, max); return s || null; };
  const nickname = clean(body.nickname, 32);
  if (nickname && !/^[\p{L}\p{N}_.\- ]{2,32}$/u.test(nickname)) return { ok: false, error: 'Ник: от 2 до 32 символов — буквы, цифры, точка, дефис, подчёркивание.' };
  // Дата вводится с клавиатуры как ДД.ММ.ГГГГ (решение 30.11), старый формат ГГГГ-ММ-ДД тоже принимаем
  let birthdate = clean(body.birthdate, 10);
  const dm = birthdate && /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(birthdate);
  if (dm) birthdate = `${dm[3]}-${dm[2]}-${dm[1]}`;
  if (birthdate && (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate) || Number.isNaN(Date.parse(birthdate)))) return { ok: false, error: 'Проверьте дату рождения: ДД.ММ.ГГГГ, например 06.09.2002.' };
  if (birthdate && (birthdate > new Date().toISOString().slice(0, 10) || birthdate < '1900-01-01' || new Date(`${birthdate}T00:00:00Z`).toISOString().slice(0, 10) !== birthdate)) return { ok: false, error: 'Проверьте дату рождения: ДД.ММ.ГГГГ, например 06.09.2002.' };
  // Телефон в профиле больше не спрашиваем (решение Arthur 30.11), старое значение не трогаем.
  // Пол: «не указан» только у нового профиля; выбранный пол убрать нельзя, можно сменить на другой.
  const cur = db.prepare('SELECT gender FROM users WHERE id = ?').get(userId) || {};
  const gender = ['male', 'female'].includes(body.gender) ? body.gender : cur.gender || null;
  db.prepare('UPDATE users SET nickname = ?, name = ?, birthdate = ?, gender = ? WHERE id = ?')
    .run(nickname, clean(body.name, 60), birthdate, gender, userId);
  return { ok: true };
}

export function updateNotifications(userId, body) {
  db.prepare('UPDATE users SET marketing_opt_in = ? WHERE id = ?').run(body.marketing ? 1 : 0, userId);
  return { ok: true };
}

// ---------- Покупки (2.10) и заказ (2.11) ----------
// Статус заказа (не путать со статусом платежа и состоянием денег — K.4)
export const STATUS = {
  paid: { label: 'Оплачен', tone: 'blue' },
  delivered: { label: 'Доставлен', tone: 'orange' },
  completed: { label: 'Завершён', tone: 'green' },
  dispute: { label: 'В споре', tone: 'red' },
  refunding: { label: 'В процессе возврата', tone: 'red' },
  refunded: { label: 'Возврат', tone: 'gray' },
};

const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

function toView(o) {
  const raw = parse(o.raw, {}) || {};
  const slug = o.slug || raw.slug || null;
  const demo = slug ? catalog.getRowBySlug(slug) : {};
  const row = demo.row || null;
  const images = o.images ? parse(o.images, []) : row?.images || raw.images || [];
  return {
    id: o.id,
    number: o.source === 'digiseller' ? o.external_id : orderNo(o.id),
    source: o.source,
    slug,
    title: o.title || row?.title || raw.title || (o.external_product_id ? `Товар Digiseller ${o.external_product_id}` : 'Товар'),
    image: images[0] || null,
    // разбор 25: у примеров заказов продавец тот же, что на странице товара (раньше в чате был GiftHub, а на товаре Pixel Store)
    store: (o.source === 'demo' && row?.demo_seller?.name) || raw.store || o.store_name || config.brand,
    storeId: o.store_id || null,
    // у демо-заказов магазин записан только названием — находим его, чтобы работала кнопка «В магазин продавца»
    storeSlug: o.store_slug || raw.store_slug || (raw.store && !(o.source === 'demo' && row?.demo_seller) ? db.prepare("SELECT slug FROM stores WHERE name = ? AND status = 'active'").get(raw.store)?.slug : null) || null,
    variant: raw.variant || null,
    amount: o.amount,
    currency: o.currency || 'RUB',
    status: o.status,
    fresh: o.linked_via !== 'demo', // настоящий заказ (не пример): «Чат с продавцом» мигает, пока на него не наведут
    statusInfo: STATUS[o.status] || { label: o.status, tone: 'gray' },
    paidAt: o.paid_at,
    deliveredAt: o.delivered_at,
    completedAt: o.completed_at,
    delivery: raw.delivery || null,
    instruction: raw.instruction || o.instruction || row?.instruction || null,
    snapshot: raw.snapshot || null,
    fields: raw.fields || null,            // что покупатель указал при покупке
    review: o.rating ? { rating: o.rating, text: o.review_text, at: o.review_at, editUntil: o.review_at + reviewEditMs(), canEdit: now() < o.review_at + reviewEditMs(),
      canRaise: now() >= o.review_at + reviewEditMs() && !o.review_final && o.rating < 5 } : null,
    description: raw.snapshot?.description || o.description || row?.description || row?.short || null,
  };
}

const ORDER_SQL = `SELECT o.*, p.slug, p.title, p.images, p.instruction, p.description, r.rating, r.text AS review_text, r.created_at AS review_at, r.final AS review_final, st.slug AS store_slug, st.name AS store_name FROM orders o
  LEFT JOIN products p ON p.id = o.product_id LEFT JOIN order_reviews r ON r.order_id = o.id
  LEFT JOIN stores st ON st.id = o.store_id AND st.status = 'active'`;

export function purchases(userId, { q = '', status = '', sort = 'new', from = '', to = '', store = '' } = {}) {
  const unread = db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender = 'seller' AND read_at IS NULL");
  let list = db.prepare(`${ORDER_SQL} WHERE o.user_id = ? ORDER BY o.created_at DESC`).all(userId).map((o) => ({ ...toView(o), unread: unread.get(o.id).n }));
  // 2.10.3: диапазон дат (по дате оплаты, московское время) и магазин
  const day = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00+03:00`) : null);
  const f = day(from); const t = day(to);
  if (f) list = list.filter((o) => Date.parse(o.paidAt) >= f);
  if (t) list = list.filter((o) => Date.parse(o.paidAt) < t + 86_400_000);
  if (store) list = list.filter((o) => o.store === store);
  const needle = q.trim().toLowerCase();
  if (needle) list = list.filter((o) => [o.title, o.store, o.number].some((x) => String(x || '').toLowerCase().includes(needle)));
  if (STATUS[status]) list = list.filter((o) => o.status === status);
  if (sort === 'old') list.reverse();
  if (sort === 'price_desc') list.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  if (sort === 'price_asc') list.sort((a, b) => (a.amount ?? 0) - (b.amount ?? 0));
  return list;
}

// Магазины, где покупатель уже покупал — для фильтра (2.10.3)
export const purchaseStores = (userId) => [...new Set(db.prepare(`${ORDER_SQL} WHERE o.user_id = ?`).all(userId).map((o) => toView(o).store))].sort();

// «Ожидают оценки»: завершённые заказы без отзыва
export const awaitingReview = (userId) =>
  db.prepare(`${ORDER_SQL} WHERE o.user_id = ? AND o.status = 'completed' AND r.order_id IS NULL ORDER BY o.created_at DESC LIMIT 12`).all(userId).map(toView);

// 2.2: ресурсная страница — проверка владельца на сервере. Нет заказа → 404, чужой → 403.
export function orderFor(userId, id) {
  const o = db.prepare(`${ORDER_SQL} WHERE o.id = ?`).get(String(id || ''));
  if (!o) return { error: 404 };
  if (o.user_id !== userId) return { error: 403 };
  return { order: toView(o) };
}

// Срок правки отзыва — из настроек админки (по умолчанию 7 дней)
export const reviewEditMs = () => Number(setting('buyer_review_edit_days')) * 86_400_000;
// Удалить свой отзыв (Arthur 01.12): например, после конфликта покупатель не хочет держать плохую оценку
export function deleteReview(userId, orderId) {
  const r = db.prepare('SELECT user_id FROM order_reviews WHERE order_id = ?').get(String(orderId || ''));
  if (!r) return { ok: false, error: 'not_found' };
  if (r.user_id !== userId) return { ok: false, error: 'forbidden' };
  db.prepare('DELETE FROM order_reviews WHERE order_id = ?').run(String(orderId));
  return { ok: true };
}

export function leaveReview(userId, orderId, rating, text) {
  const r = Number(rating);
  if (!(r >= 1 && r <= 5 && Number.isInteger(r))) return { ok: false, error: 'bad_rating' };
  const o = db.prepare('SELECT user_id, status FROM orders WHERE id = ?').get(String(orderId || ''));
  if (!o) return { ok: false, error: 'not_found' };
  if (o.user_id !== userId) return { ok: false, error: 'forbidden' };
  // Оценить можно сразу после оплаты (решение Arthur 29.11), но не во время спора и не после возврата
  if (!['paid', 'delivered', 'completed'].includes(o.status)) return { ok: false, error: 'not_allowed' };
  const body = String(text || '').trim().slice(0, 500) || null; // отзыв до 500 знаков, как и ответ продавца (разбор 9)
  const had = db.prepare('SELECT created_at, rating, final FROM order_reviews WHERE order_id = ?').get(String(orderId));
  if (had) {
    // 7 дней после первой оценки отзыв можно менять как угодно. Потом — один раз и только повысить оценку,
    // это изменение последнее (решение Arthur 30.11)
    if (now() < had.created_at + reviewEditMs()) {
      db.prepare('UPDATE order_reviews SET rating = ?, text = ? WHERE order_id = ?').run(r, body, String(orderId));
      return { ok: true, edited: true };
    }
    if (had.final || had.rating >= 5) return { ok: false, error: 'edit_expired' };
    if (r <= had.rating) return { ok: false, error: 'only_up' };
    db.prepare('UPDATE order_reviews SET rating = ?, text = ?, final = 1 WHERE order_id = ?').run(r, body, String(orderId));
    return { ok: true, edited: true };
  }
  db.prepare('INSERT INTO order_reviews (order_id, user_id, rating, text, created_at) VALUES (?,?,?,?,?)').run(String(orderId), userId, r, body, now());
  return { ok: true };
}

export const counts = (userId) => ({
  favorites: db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').get(userId).n,
  purchases: db.prepare('SELECT COUNT(*) AS n FROM orders WHERE user_id = ?').get(userId).n,
  messages: unreadTotal(userId),
});

// ---------- Пример покупок для предпросмотра ----------
// Только в демо-режиме (Digiseller не подключён, не боевой сервер): новому покупателю добавляются
// 4 примера заказа в разных статусах, чтобы было видно, как выглядит кабинет.
// DEMO: описания как у настоящих продавцов (для показа «Описания товара» в заказе)
const XBOX_DESC = `📦 Что вы получаете
Код подписки Xbox Game Pass Ultimate на 1 месяц. Код приходит сразу после оплаты в блок «Ваш товар».

✅ Что входит в Ultimate
• Сотни игр для Xbox и ПК, новинки Xbox Game Studios в день выхода
• Онлайн-мультиплеер на консоли
• Облачный гейминг: играйте на телефоне, планшете и в браузере
• EA Play: игры и пробные версии от Electronic Arts

🌍 Регион и аккаунт
• Работает на аккаунтах любого региона, кроме РФ и Беларуси — для них нужен аккаунт другой страны
• Подходит для нового аккаунта и для продления текущей подписки
• Если у вас активен Game Pass Core или PC Game Pass, оставшиеся дни пересчитаются в Ultimate по курсу Microsoft

⚠️ Важно
• Код активируется один раз. Перед вводом проверьте, в какой аккаунт вы вошли
• Не покупайте, если на аккаунте уже накоплено 36 месяцев подписки — это предел Microsoft
• Нужен VPN? Нет, код вводится без VPN на сайте xbox.com/redeem

💬 Вопросы — пишите в чат заказа, отвечаем с 10:00 до 23:00 по Москве.`;
const CLAUDE_DESC = `📦 Что вы получаете
Готовый аккаунт Claude Pro с оплаченной подпиской на 1 месяц. Логин и пароль — в блоке «Ваш товар».

✅ Что даёт Pro
• В 5 раз больше сообщений, чем в бесплатной версии
• Доступ к новым моделям и проектам
• Загрузка больших файлов и длинные диалоги

🔐 Безопасность
• Почта аккаунта ваша навсегда: после входа смените пароль и резервную почту
• Мы не заходим в аккаунт после продажи

⚠️ Важно
• Подписка не продлевается автоматически
• Не входите с 5+ устройств в первые сутки — сервис может попросить подтверждение

💬 Если не получается войти — напишите в чат, поможем в течение 15 минут.`;
export function seedDemoOrders(userId) {
  if (!config.demo) return;
  // Если есть настоящие заказы — примеры не добавляем; недостающие примеры досыпаются по одному
  // Покупки в предпросмотре (демо-оплата, магазины продавцов) — тоже тестовые: примеры не прячем (разбор 22)
  if (db.prepare("SELECT 1 FROM orders WHERE user_id = ? AND source NOT IN ('demo', 'store') LIMIT 1").get(userId)) return;
  const day = 86_400_000;
  const iso = (ms) => new Date(ms).toISOString();
  const t = now();
  const items = [
    { slug: 'demo-1', amount: 7990, status: 'delivered', paid: t - 5 * 3_600_000, delivered: t - 5 * 3_600_000 + 60_000, variant: 'Standard',
      delivery: { kind: 'key', value: 'GTA6-7K2Q-PS5T-X9ME' },
      instruction: 'PlayStation Store → «Активировать код» → введите ключ. Игра появится в библиотеке.' },
    { slug: 'demo-9', amount: 2390, status: 'completed', paid: t - 4 * day, delivered: t - 4 * day + 120_000, completed: t - 2 * day,
      delivery: { kind: 'text', value: 'Продавец отметил заказ выполненным. Проверьте аккаунт ChatGPT — если что-то не так, напишите продавцу в чат.' } },
    { slug: 'demo-10', amount: 490, status: 'completed', paid: t - 12 * day, delivered: t - 12 * day + 60_000, completed: t - 10 * day,
      delivery: { kind: 'key', value: 'SPFY-3M8N-QW2R-LK7P' },
      instruction: 'spotify.com/redeem → войдите в аккаунт → введите код.' },
    { slug: 'demo-7', amount: 1990, status: 'paid', paid: t - 40 * 60_000 },
    { slug: 'demo-15', description: CLAUDE_DESC, amount: 2490, status: 'delivered', paid: t - 3 * 3_600_000, delivered: t - 3 * 3_600_000 + 90_000, store: 'ViceKeys',
      delivery: { kind: 'account', value: 'Логин: neo.player.2291@outlook.com\nПароль: Rk7#pW2qLm9!zT\nРезервная почта: backup.neo2291@gmail.com\nКод 2FA: 4821 7730 1956\nСтрана: Турция\nГод регистрации: 2023' },
      instruction: 'Войдите на claude.ai с этими данными.\nСразу смените пароль и резервную почту на свои.\nКод 2FA одноразовый — после входа включите свой.' },
    { slug: 'demo-14', description: XBOX_DESC, amount: 890, status: 'delivered', paid: t - 7 * 3_600_000, delivered: t - 7 * 3_600_000 + 60_000, store: 'GiftHub',
      delivery: { kind: 'key', value: 'XGPU-8H2K-M4QZ-7RTV-PL3N' }, instruction: "1. Откройте сайт xbox.com/redeem или приложение Xbox на консоли.\n2. Войдите в аккаунт Microsoft, на который нужна подписка.\n3. Нажмите «Ввести код» и вставьте ключ из блока «Ваш товар».\n4. Подтвердите активацию — подписка появится в разделе «Подписки».\n5. Если у вас уже есть Game Pass Core или PC, оставшиеся дни пересчитаются автоматически.\n6. Перезапустите консоль, чтобы обновился список игр.\n7. Игры из каталога ставятся из раздела «Game Pass» → «Библиотека».\n8. Облачный гейминг доступен в браузере на xbox.com/play.\n9. Регион аккаунта менять не нужно, ключ глобальный.\n10. Если появилась ошибка «Код уже использован», напишите продавцу сюда в чат.\n11. Если ошибка «Код недействителен в вашем регионе», пришлите скриншот — разберёмся.\n12. Не активируйте ключ через VPN других стран.\n13. Автопродление можно отключить в настройках аккаунта Microsoft.\n14. Срок подписки начинается с момента активации, а не покупки.\n15. После активации оставьте, пожалуйста, отзыв — это помогает другим покупателям." },
    { slug: 'demo-16', amount: 190, status: 'paid', paid: t - 2 * 3_600_000, store: 'GiftHub' },
    { slug: 'demo-11', amount: 1000, status: 'completed', paid: t - 1 * day, delivered: t - 1 * day + 30_000, completed: t - 1 * day + 3 * 3_600_000, store: 'GiftHub',
      delivery: { kind: 'key', value: 'STM-4QW9-ZX2C-88KL' }, instruction: 'Steam → «Активировать продукт» → введите код.' },
    { slug: 'demo-12', amount: 390, status: 'completed', paid: t - 2 * day, delivered: t - 2 * day + 30_000, completed: t - 2 * day + 3_600_000, store: 'GiftHub',
      delivery: { kind: 'key', value: 'RBX-7731-2290-4451' }, instruction: 'roblox.com/redeem → введите код.' },
    { slug: 'demo-17', amount: 1590, status: 'completed', paid: t - 3 * day, delivered: t - 3 * day + 600_000, completed: t - 2 * day, store: 'ViceKeys',
      delivery: { kind: 'account', value: 'Логин: blockfan_77@mail.com\nПароль: Mc!8822qwe' }, instruction: 'Войдите в лаунчер Minecraft и смените пароль.' },
    { slug: 'demo-18', amount: 290, status: 'completed', paid: t - 5 * day, delivered: t - 5 * day + 900_000, completed: t - 4 * day, store: 'GiftHub',
      delivery: { kind: 'text', value: 'Продавец отметил заказ выполненным. Проверьте аккаунт Brawl Stars — если что-то не так, напишите продавцу в чат.' } },
    { slug: 'demo-20', amount: 990, status: 'completed', paid: t - 7 * day, delivered: t - 7 * day + 60_000, completed: t - 6 * day, store: 'GiftHub',
      delivery: { kind: 'key', value: 'PSN-9XK2-T4L8-Q1MZ' }, instruction: 'PlayStation Store → «Активировать код».' },
    { slug: 'demo-19', amount: 390, status: 'completed', paid: t - 9 * day, delivered: t - 9 * day + 600_000, completed: t - 8 * day, store: 'GiftHub',
      delivery: { kind: 'text', value: 'Продавец отметил заказ выполненным. Проверьте аккаунт Clash Royale — если что-то не так, напишите продавцу в чат.' } },
    { slug: 'demo-13', amount: 990, status: 'completed', paid: t - 14 * day, delivered: t - 14 * day + 60_000, completed: t - 13 * day, store: 'GiftHub',
      delivery: { kind: 'key', value: 'XQ7M-2KLP-99RT-4ZWN' }, instruction: 'App Store → аватар → «Погасить подарочную карту».' },
    // разбор 10: выдача по ссылке — на странице заказа карточка «Получить товар»
    { slug: 'demo-10', amount: 490, status: 'delivered', paid: t - 2 * 3600_000, delivered: t - 2 * 3600_000 + 5000, store: 'GiftHub',
      delivery: { kind: 'link', value: 'https://www.spotify.com/redeem/?code=DEMO-RESET-PREMIUM' }, instruction: 'Откройте ссылку, войдите в Spotify и нажмите «Активировать». Premium подключится сразу.' },
  ];
  const fresh = !db.prepare("SELECT 1 FROM orders WHERE user_id = ? AND source = 'demo' LIMIT 1").get(userId);
  // DEMO (убрать перед запуском, см. docs/spec/LAUNCH-TODO.md): новому аккаунту сразу 3 товара в избранном
  if (fresh) { const ins = db.prepare('INSERT OR IGNORE INTO favorites (user_id, product_slug, created_at) VALUES (?,?,?)'); const ls = db.prepare("SELECT slug FROM store_products WHERE title LIKE 'GTA Online: прокачка аккаунта%' AND status = 'active' LIMIT 1").get()?.slug; [ls, 'demo-1', 'demo-15', 'demo-14', 'demo-6'].filter(Boolean).forEach((sl, i) => { if (productExists(sl)) ins.run(userId, sl, t - i); }); }
  const has = db.prepare("SELECT 1 FROM orders WHERE source = 'demo' AND external_id = ?");
  tx(() => items.forEach((it, i) => {
    if (has.get(`${userId}:${i}`)) return;
    const row = catalog.getRowBySlug(it.slug).row;
    if (!row) return;
    const raw = { slug: it.slug, title: row.title, store: it.store || config.brand, variant: it.variant || null, delivery: it.delivery || null, instruction: it.instruction || null,
      snapshot: { title: row.title, price: it.amount, description: it.description || row.description } };
    db.prepare(`INSERT INTO orders (id, source, external_id, product_id, external_product_id, variant, amount, currency, status, refunded, paid_at,
      delivered_at, completed_at, user_id, linked_via, raw, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(newId('ord'), 'demo', `${userId}:${i}`, null, it.slug, null, it.amount, 'RUB', it.status, 0, iso(it.paid),
        it.delivered ? iso(it.delivered) : null, it.completed ? iso(it.completed) : null, userId, 'demo', JSON.stringify(raw), it.paid, t);
  }));
}

// ---------- Сообщения (2.11.3): переписка по заказу, все диалоги в одном месте ----------
export const MSG_MAX = 2000;
const typingUntil = new Map(); // order_id → время, до которого продавец «печатает» (демо)

export function dialogs(userId) {
  const rows = db.prepare(`${ORDER_SQL} WHERE o.user_id = ? ORDER BY o.created_at DESC`).all(userId).map(toView);
  const last = db.prepare("SELECT sender, body, created_at, kind FROM order_messages WHERE order_id = ? AND COALESCE(kind, '') NOT IN ('dispute_open', 'dispute_close') ORDER BY sender = 'system', id DESC LIMIT 1"); // в превью — последнее живое сообщение
  const unread = db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender != 'buyer' AND read_at IS NULL AND COALESCE(kind, '') NOT IN ('dispute_open', 'dispute_close')");
  return rows.map((o) => ({ ...o, last: last.get(o.id) || null, unread: unread.get(o.id).n }))
    .sort((a, b) => (b.last?.created_at ?? Date.parse(b.paidAt) ?? 0) - (a.last?.created_at ?? Date.parse(a.paidAt) ?? 0));
}

export const orderUnread = (orderId) => db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender != 'buyer' AND read_at IS NULL AND COALESCE(kind, '') NOT IN ('dispute_open', 'dispute_close')").get(orderId).n;
export const unreadTotal = (userId) => db.prepare(`SELECT COUNT(*) AS n FROM order_messages m JOIN orders o ON o.id = m.order_id
  WHERE o.user_id = ? AND m.sender != 'buyer' AND m.read_at IS NULL AND COALESCE(m.kind, '') NOT IN ('dispute_open', 'dispute_close')`).get(userId).n;

// Сообщения диалога; входящие отмечаются прочитанными. Проверка владельца — как у страницы заказа.
export function thread(userId, orderId, afterId = 0) {
  const r = orderFor(userId, orderId);
  if (r.error) return r;
  db.prepare("UPDATE order_messages SET read_at = ? WHERE order_id = ? AND sender != 'buyer' AND read_at IS NULL").run(now(), r.order.id);
  const messages = db.prepare(`SELECT ${MSG_COLS} FROM order_messages WHERE order_id = ? AND id > ? AND COALESCE(kind, '') NOT IN ('dispute_open', 'dispute_close') ORDER BY id`).all(r.order.id, Number(afterId) || 0).map(msgView);
  const readUpTo = db.prepare("SELECT MAX(id) AS id FROM order_messages WHERE order_id = ? AND sender = 'buyer' AND read_at IS NOT NULL").get(r.order.id).id || 0;
  // Разбор 21: подсказка «Детали заказа / Показать инструкцию» мигает только на первых 3 заказах покупателя (примеры-демо не считаем)
  // Разбор 28: демо-заказы (примеры для показа) тоже подсказывают — иначе эффект не увидеть
  const own = db.prepare("SELECT created_at, COALESCE(linked_via, '') AS via FROM orders WHERE id = ?").get(r.order.id);
  const rank = own ? (own.via === 'demo' ? 1 : db.prepare("SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND COALESCE(linked_via, '') != 'demo' AND created_at <= ?").get(userId, own.created_at).n) : 99;
  return { order: r.order, messages, readUpTo, typing: (typingUntil.get(r.order.id) || 0) > now(), hint: rank >= 1 && rank <= 3 };
}

const DEMO_REPLIES = [
  'Здравствуйте! Сейчас посмотрю ваш заказ.',
  'Принял, проверяю. Обычно это занимает пару минут.',
  'Всё готово, проверьте, пожалуйста. Если что-то не так — пишите сюда.',
  'Спасибо, что выбрали нас! Будем рады отзыву после проверки товара.',
];

// 2.11.3: текст и до 4 фото в одном сообщении; ответ и ответ цитатой
{
  const cols = db.prepare('PRAGMA table_info(order_messages)').all().map((c) => c.name);
  if (!cols.includes('images')) db.exec('ALTER TABLE order_messages ADD COLUMN images TEXT');
  if (!cols.includes('reply_to')) db.exec('ALTER TABLE order_messages ADD COLUMN reply_to INTEGER');
  if (!cols.includes('quote')) db.exec('ALTER TABLE order_messages ADD COLUMN quote TEXT');
}
const MSG_COLS = 'id, sender, body, created_at, read_at, images, reply_to, quote, kind';
const msgView = (m) => ({ ...m, images: m.images ? parse(m.images, []) : [], ...(m.kind === 'auto' && m.body ? { html: `<span class="fm">${formatHtml(m.body)}</span>` } : {}) }); // 7.12.9: автосообщения с форматированием
export const CHAT_IMAGES_MAX = 4;
// Фото приходит уже уменьшенным в браузере (data URL jpeg/webp/png, до ~1,5 МБ); хранится рядом с картинками товаров
export function saveChatImage(dataUrl, maxBytes = 1_500_000) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > maxBytes) return null;
  const name = `${crypto.randomBytes(12).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(uploadsDir, name), buf);
  return `/u/${name}`;
}
export function sendMessage(userId, orderId, rawBody, extra = {}) {
  const body = String(rawBody || '').replace(/\r\n/g, '\n').trim();
  const imgs = Array.isArray(extra.images) ? extra.images.slice(0, CHAT_IMAGES_MAX + 1) : [];
  if (imgs.length > CHAT_IMAGES_MAX) return { ok: false, error: 'too_many_images' };
  if (!body && !imgs.length) return { ok: false, error: 'empty' };
  if (db.prepare('SELECT limited_at FROM users WHERE id = ?').get(userId)?.limited_at) return { ok: false, error: 'limited' };
  if (body.length > MSG_MAX) return { ok: false, error: 'too_long' };
  const r = orderFor(userId, orderId);
  if (r.error) return { ok: false, error: r.error === 403 ? 'forbidden' : 'not_found' };
  const saved = imgs.map((u) => saveChatImage(u));
  if (saved.some((x) => !x)) return { ok: false, error: 'bad_image' };
  // Ответ — только на сообщение этого же заказа; цитата — до 300 символов
  const replyTo = Number(extra.replyTo) || null;
  const target = replyTo ? db.prepare('SELECT id FROM order_messages WHERE id = ? AND order_id = ?').get(replyTo, r.order.id) : null;
  const quote = target ? String(extra.quote || '').trim().slice(0, 300) || null : null;
  const id = Number(db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, images, reply_to, quote) VALUES (?, 'buyer', ?, ?, ?, ?, ?)")
    .run(r.order.id, body, now(), saved.length ? JSON.stringify(saved) : null, target ? target.id : null, quote).lastInsertRowid);
  // Предпросмотр: продавца ещё нет — «магазин» читает и отвечает сам, чтобы было видно, как работает чат
  // У заказов из магазинов продавцов отвечает настоящий продавец (кабинет продавца)
  if (config.demo && r.order.source !== 'store') {
    const oid = r.order.id;
    setTimeout(() => {
      db.prepare("UPDATE order_messages SET read_at = ? WHERE order_id = ? AND sender = 'buyer' AND read_at IS NULL").run(now(), oid);
      typingUntil.set(oid, now() + 2500);
    }, 1200);
    setTimeout(() => {
      const n = db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender = 'seller'").get(oid).n;
      db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at) VALUES (?, 'seller', ?, ?)").run(oid, DEMO_REPLIES[n % DEMO_REPLIES.length], now());
      typingUntil.delete(oid);
    }, 3700);
  }
  return { ok: true, message: msgView(db.prepare(`SELECT ${MSG_COLS} FROM order_messages WHERE id = ?`).get(id)) };
}

// Пример переписки для предпросмотра
export function seedDemoMessages(userId) {
  if (!config.demo) return;
  const orders = db.prepare("SELECT id, status, paid_at FROM orders WHERE user_id = ? AND source = 'demo' ORDER BY created_at DESC").all(userId);
  if (!orders.length) return;
  const ins = db.prepare('INSERT INTO order_messages (order_id, sender, body, created_at, read_at) VALUES (?,?,?,?,?)');
  const any = db.prepare('SELECT 1 FROM order_messages WHERE order_id = ? LIMIT 1');
  tx(() => orders.forEach((o) => {
    if (any.get(o.id)) return;
    const t = Date.parse(o.paid_at);
    const done = o.status !== 'paid';
    ins.run(o.id, 'system', 'Заказ оплачен.', t + 1000, t + 1000);
    if (done) {
      ins.run(o.id, 'seller', 'Здравствуйте! Спасибо за покупку. Товар выдан: ключ и инструкция — ниже, в «Деталях заказа».', t + 60_000, o.status === 'completed' ? t + 120_000 : null);
      // пример автосообщения с кодом: нажатие копирует код (проверка «Скопировано»)
      db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, read_at, kind) VALUES (?, 'seller', ?, ?, ?, 'auto')")
        .run(o.id, 'Промокод на скидку 5% на следующую покупку: {{RESET5}}', t + 61_000, o.status === 'completed' ? t + 120_000 : null);
      if (o.status === 'completed') {
        ins.run(o.id, 'buyer', 'Всё пришло, спасибо!', t + 300_000, t + 360_000);
        ins.run(o.id, 'seller', 'Рады помочь! Будем благодарны за отзыв.', t + 400_000, t + 500_000);
      }
    } else {
      ins.run(o.id, 'seller', 'Здравствуйте! Заказ принял, выполню в течение часа. Напишите, если появятся вопросы.', t + 120_000, null);
    }
  }));
}

// ---------- Повторить покупку (2.10.4): только тот же товар, магазин и вариант; без замен ----------
// Возвращает данные для экрана «Повторная покупка». Оплату создаёт обычный /api/checkout.
export async function repeatInfo(userId, orderId, seller) {
  const r = orderFor(userId, orderId);
  if (r.error) return r;
  const o = r.order;
  const base = { order: o, ok: false, reason: null, price: null, options: {}, slug: o.slug, available: false };
  if (!STATUS[o.status]) return { ...base, reason: 'not_completed' }; // Разбор 26: любой оплаченный заказ, не только завершённый
  if (o.source === 'store') {
    const raw = parse(db.prepare('SELECT raw FROM orders WHERE id = ?').get(o.id).raw, {});
    const p = seller.publicProduct(raw.slug);
    if (!p || p.status !== 'active' || p.store?.status !== 'active') return { ...base, reason: 'gone' };
    const snap = raw.snapshot || {};
    if (snap.delivery_type && snap.delivery_type !== p.delivery_type) return { ...base, reason: 'changed' };
    const rep = seller.repeatOptions(p, raw); // варианты по снимку заказа (параметры товара продавца)
    if (!rep) return { ...base, reason: 'changed' };
    const { options, price } = rep;
    const available = seller.isAvailable(p);
    return { ...base, ok: true, slug: p.slug, price, options, available, deliveryType: p.delivery_type, image: p.image || o.image };
  }
  // Товары витрины (Digiseller): цена и наличие — из источника
  const found = o.slug ? catalog.getRowBySlug(o.slug) : {};
  if (!found.row) return { ...base, reason: 'gone' };
  const p = await catalog.resolveProduct(found.row);
  if (p.state === 'hidden') return { ...base, reason: 'gone' };
  const price = p.live ? p.live.price : null;
  return { ...base, ok: true, price, available: p.state === 'available', image: p.images?.[0] || o.image };
}

// ---------- Спор и запрос возврата (2.11.5): по матрице статусов ----------
db.exec(`CREATE TABLE IF NOT EXISTS order_disputes (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('dispute','refund')),
  reason TEXT NOT NULL,
  text TEXT,
  prev_status TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  ticket_id TEXT,
  created_at INTEGER NOT NULL
)`);
// разбор 19: когда спор закрыт — от этого считаются сутки, пока ещё можно писать поддержке; потом окно только для чтения
try { db.exec('ALTER TABLE order_disputes ADD COLUMN closed_at INTEGER'); } catch {}
db.exec(`CREATE TRIGGER IF NOT EXISTS disp_closed_at AFTER UPDATE OF status ON order_disputes
  WHEN OLD.status = 'open' AND NEW.status <> 'open' AND NEW.closed_at IS NULL
  BEGIN UPDATE order_disputes SET closed_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE order_id = NEW.order_id; END`);
// продавец сам вернул деньги — спор решён в пользу покупателя
db.exec(`CREATE TRIGGER IF NOT EXISTS disp_refunded AFTER UPDATE OF status ON orders
  WHEN NEW.status = 'refunded'
  BEGIN UPDATE order_disputes SET status = 'buyer' WHERE order_id = NEW.id AND status = 'open'; END`);
export const DISPUTE_REASONS = { not_received: 'Товар не пришёл', not_working: 'Не работает', mismatch: 'Не соответствует описанию', other: 'Другое' };
const H = 3_600_000; // сроки — из настроек админки
const H24 = () => Number(setting('buyer_refund_after_hours')) * H; const DISPUTE_MS = () => (Number(setting('buyer_dispute_days')) || 30) * 24 * H;
// Какие действия доступны покупателю прямо сейчас
// Спор: личная переписка покупателя с поддержкой (продавец её не видит). Таблица case_msgs — src/admin/core.js
export const caseMsgs = (orderId, side) => { try { return db.prepare('SELECT sender, body, created_at, images FROM case_msgs WHERE order_id = ? AND side = ? ORDER BY id').all(orderId, side); } catch { return []; } };
// Разбор 25 (решение Arthur): заказ выполняется в течение суток, 48 ч — холд на проверку. Спор открывают по выданному
// или завершённому заказу в течение 30 дней после выдачи. Открыть можно один раз и один раз открыть снова после закрытия.
try { db.exec('ALTER TABLE order_disputes ADD COLUMN opens INTEGER NOT NULL DEFAULT 1'); } catch {}
export const disputeDays = () => Number(setting('buyer_dispute_days')) || 30; const DISPUTE_MAX_OPENS = 2;
export function helpActions(o) {
  const d = db.prepare('SELECT * FROM order_disputes WHERE order_id = ?').get(o.id);
  const t = now();
  const base = o.deliveredAt ? Date.parse(o.deliveredAt) : (o.paidAt ? Date.parse(o.paidAt) : 0);
  const inWindow = ['delivered', 'completed'].includes(o.status) && (!base || t - base < DISPUTE_MS());
  const late = ['delivered', 'completed'].includes(o.status) && !inWindow;
  if (d) {
    const usedUp = (d.opens || 1) >= DISPUTE_MAX_OPENS;
    return { dispute: d, support: caseMsgs(o.id, 'buyer'), canDispute: d.status === 'closed' && inWindow && !usedUp, canClose: d.status === 'open', late, usedUp: d.status !== 'open' && usedUp, days: disputeDays() };
  }
  const paidAt = o.paidAt ? Date.parse(o.paidAt) : 0;
  return {
    canDispute: inWindow, late, days: disputeDays(),
    canRefund: o.status === 'paid' && paidAt && t - paidAt >= H24(),
    slaLeft: o.status === 'paid' && paidAt ? Math.max(0, H24() - (t - paidAt)) : 0,
  };
}
export function openDispute(userId, orderId, { kind, reason, text }) {
  const r = orderFor(userId, orderId);
  if (r.error) return { ok: false, error: r.error };
  const o = r.order; const a = helpActions(o);
  if (a.dispute && !(kind === 'dispute' && a.canDispute)) return { ok: false, error: 'exists' };
  if (!DISPUTE_REASONS[reason]) return { ok: false, error: 'reason' };
  if (reason === 'other' && String(text || '').trim().length < 10) return { ok: false, error: 'text' }; // «Другое» — только с описанием
  if (kind === 'dispute' ? !a.canDispute : kind === 'refund' ? !a.canRefund : true) return { ok: false, error: 'not_allowed' };
  const body = String(text || '').trim().slice(0, 2000) || null;
  const t = now();
  tx(() => {
    if (a.dispute) db.prepare("UPDATE order_disputes SET kind = ?, reason = ?, text = ?, prev_status = ?, status = 'open', closed_at = NULL, closed_by = NULL, opens = opens + 1, created_at = ? WHERE order_id = ?").run(kind, reason, body, o.status, t, o.id);
    else db.prepare('INSERT INTO order_disputes (order_id, user_id, kind, reason, text, prev_status, created_at) VALUES (?,?,?,?,?,?,?)').run(o.id, userId, kind, reason, body, o.status, t);
    db.prepare("UPDATE orders SET status = 'dispute', updated_at = ? WHERE id = ?").run(t, o.id);
    // разбор 22: короткая служебная строка; покупатель её не видит (kind = 'dispute_open'), видят продавец и поддержка
    db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, kind) VALUES (?, 'system', ?, ?, 'dispute_open')")
      .run(o.id, kind === 'dispute' ? `Покупатель открыл спор: ${DISPUTE_REASONS[reason] || 'другое'}` : 'Покупатель запросил возврат', t); // разбор 24: с причиной; время — в «Истории заказа»
  });
  return { ok: true, order: o, text: `${kind === 'dispute' ? 'Спор' : 'Запрос возврата'} по заказу № ${o.number}: ${DISPUTE_REASONS[reason]}${body ? `\n\n${body}` : ''}` };
}
// разбор 20: покупатель сам закрывает спор («вопрос решён») — деньги продавца размораживаются, заказ возвращается в прежний статус
try { db.exec('ALTER TABLE order_disputes ADD COLUMN closed_by TEXT'); } catch {}
export function closeDisputeByBuyer(userId, orderId) {
  const r = orderFor(userId, orderId); if (r.error) return { ok: false, error: r.error };
  const o = r.order; const d = db.prepare('SELECT * FROM order_disputes WHERE order_id = ?').get(o.id);
  if (!d || d.status !== 'open') return { ok: false, error: 'not_open' };
  const prev = ['delivered', 'completed', 'paid'].includes(d.prev_status) ? d.prev_status : 'delivered'; const t = now();
  tx(() => {
    db.prepare("UPDATE order_disputes SET status = 'closed', closed_by = 'buyer', closed_at = ? WHERE order_id = ?").run(t, o.id);
    db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status IN ('dispute','refunding')").run(prev, t, o.id);
    // разбор 26: как и строку об открытии, покупатель её не видит; у себя он видит «Спор открыт / закрыт» со временем в «Помощь с товаром»
    db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, kind) VALUES (?, 'system', ?, ?, 'dispute_close')").run(o.id, 'Покупатель закрыл спор: вопрос решён.', t);
  });
  return { ok: true, order: o };
}
export const setDisputeTicket = (orderId, ticketId) => db.prepare('UPDATE order_disputes SET ticket_id = ? WHERE order_id = ?').run(ticketId, orderId);

// DEMO (убрать перед запуском, см. docs/spec/LAUNCH-TODO.md): пока нет Digiseller, покупка товара витрины
// сразу создаёт оплаченный заказ — чтобы можно было пройти путь покупки. После оплаты ведём в чат с продавцом.
const DEMO_INSTANT = new Set(['Ключ', 'Код', 'Карта']);
const demoCode = () => Array.from({ length: 4 }, () => crypto.randomBytes(2).toString('hex').toUpperCase()).join('-');
export function demoCheckout(user, slug, options = {}, shownPrice) {
  if (!config.demo) return null;
  if (!user) return { status: 'error', code: 'auth', message: 'Войдите, чтобы купить: вход по почте занимает полминуты.' };
  const found = catalog.getRowBySlug(slug);
  const row = found.row;
  if (!row) return { status: 'error', code: 'not_found', message: 'Товар не найден.' };
  if (!(Number(shownPrice) > 0)) return { status: 'error', message: 'Не удалось проверить цену. Обновите страницу.' };
  const price = Math.round(Number(shownPrice) * 100) / 100;
  const instant = DEMO_INSTANT.has(row.kind);
  const t = now(); const iso = new Date(t).toISOString(); const id = newId('ord');
  const store = row.demo_seller?.name || config.brand;
  const variant = null;
  const raw = { slug: row.slug, title: row.title, store, variant, demoBuy: true,
    delivery: instant ? { kind: 'key', value: demoCode() } : null,
    instruction: instant ? 'Откройте магазин платформы → «Активировать код» → введите код из блока выше.' : null,
    snapshot: { title: row.title, price, description: row.description } };
  tx(() => {
    db.prepare(`INSERT INTO orders (id, source, external_id, product_id, external_product_id, variant, amount, currency, status, refunded, paid_at,
      delivered_at, completed_at, user_id, linked_via, raw, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, 'demo', `${user.id}:buy:${id}`, null, row.slug, null, price, 'RUB', instant ? 'delivered' : 'paid', 0, iso,
        instant ? iso : null, null, user.id, 'checkout', JSON.stringify(raw), t, t);
    const ins = db.prepare('INSERT INTO order_messages (order_id, sender, body, created_at, read_at) VALUES (?,?,?,?,?)');
    ins.run(id, 'system', 'Заказ оплачен.', t, t);
    ins.run(id, 'seller', instant
      ? 'Здравствуйте! Спасибо за покупку. Код уже выдан: он и инструкция — в «Деталях заказа» ниже.'
      : 'Здравствуйте! Заказ принял, выполню в течение часа. Напишите, если появятся вопросы.', t + 1, null);
  });
  return { status: 'redirect', payUrl: `/account/messages/${id}?new=1` };
}
