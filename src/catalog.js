// Витрина: собственные данные RESET (категории, тексты, порядок, видимость) + живые данные Digiseller.
import { db, now } from './db.js';
import { config } from './config.js';
import * as ds from './digiseller.js';

const parseRow = (r) => r && {
  ...r,
  images: JSON.parse(r.images || '[]'),
  variant_map: JSON.parse(r.variant_map || '{}'),
  attrs: JSON.parse(r.attrs || '{}'),
  featured: Boolean(r.featured),
};

// ---------- Категории ----------
// Верхний уровень (для шапки, каталога, главной). Подкатегории — через subcategories() и categoryTree().
export const listCategories = ({ includeHidden = false } = {}) =>
  db.prepare(`SELECT * FROM categories WHERE parent_id IS NULL ${includeHidden ? '' : "AND visibility = 'visible'"} ORDER BY sort, created_at`).all();
export const subcategories = (parentId, { includeHidden = false } = {}) =>
  db.prepare(`SELECT * FROM categories WHERE parent_id = ? ${includeHidden ? '' : "AND visibility = 'visible'"} ORDER BY sort, created_at`).all(parentId);
// Плоское дерево: категория, затем её подкатегории; у подкатегории label «Категория / Подкатегория»
export function categoryTree({ includeHidden = false } = {}) {
  return listCategories({ includeHidden }).flatMap((c) => [{ ...c, label: c.name, depth: 0 },
    ...subcategories(c.id, { includeHidden }).flatMap((s) => [{ ...s, label: `${c.name} / ${s.name}`, depth: 1, parent: c },
      ...subcategories(s.id, { includeHidden }).map((t) => ({ ...t, label: `${s.name} / ${t.name}`, depth: 2, parent: s }))])]);
}
export const getCategoryBySlug = (slug) => db.prepare('SELECT * FROM categories WHERE slug = ?').get(slug);
export const getCategoryById = (id) => db.prepare('SELECT * FROM categories WHERE id = ?').get(id);

// ---------- Товары ----------
export const listProductRows = () => db.prepare('SELECT * FROM products ORDER BY sort, created_at').all().map(parseRow);
export const getRowById = (id) => parseRow(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
export function getRowBySlug(slug) {
  const row = db.prepare('SELECT * FROM products WHERE slug = ?').get(slug);
  if (row) return { row: parseRow(row) };
  const redir = db.prepare('SELECT product_id FROM slug_redirects WHERE old_slug = ?').get(slug);
  if (redir) return { redirectTo: getRowById(redir.product_id)?.slug };
  if (config.demo) { const d = DEMO.find((x) => x.row.slug === slug); if (d) return { row: d.row, demo: true }; }
  return {};
}

// ---------- Демо-витрина ----------
// Показывается ТОЛЬКО пока Digiseller не подключён и нет ни одного опубликованного товара. Всё помечено «Демо».
// Описание демо-товара: что получит покупатель, как получить и что важно знать
const DEMO_HOW = {
  Ключ: ['Ключ активации придёт на страницу заказа сразу после оплаты.', 'Откройте магазин платформы, выберите «Активировать код» и введите ключ.', 'Проверьте регион аккаунта до покупки: ключ другого региона не активируется.'],
  Код: ['Код придёт на страницу заказа сразу после оплаты.', 'Введите код в магазине платформы в разделе «Активировать код».', 'Код одноразовый: не показывайте его другим.'],
  Подписка: ['Подписку подключим на ваш аккаунт, обычно за 10–30 минут.', 'После оплаты напишите в чат заказа данные, которые попросит продавец.', 'Покупки, сохранения и настройки аккаунта остаются у вас.'],
  Пополнение: ['Деньги зачислим на ваш аккаунт по логину, обычно за несколько минут.', 'Укажите логин при покупке, пароль не нужен.', 'Проверьте логин перед оплатой: зачисление на чужой аккаунт отменить нельзя.'],
  Валюта: ['Валюту зачислим на ваш аккаунт, обычно за 10–30 минут.', 'После оплаты продавец напишет в чат заказа, что нужно для зачисления.', 'Зачисляем безопасным способом, без риска блокировки.'],
  Карта: ['Код подарочной карты придёт на страницу заказа сразу после оплаты.', 'Активируйте карту в настройках аккаунта, раздел «Подарочные карты».', 'Карта работает только в своём регионе.'],
};
const demoDesc = (title, kind, attrs) => {
  const [get, how, note] = DEMO_HOW[kind] || DEMO_HOW.Ключ;
  const facts = Object.entries(attrs || {}).map(([k, v]) => `• ${k}: ${v}`).join('\n');
  return `${title}\n\n${get}${facts ? `\n\nЧто вы получаете\n${facts}` : ''}\n\nКак получить\n1. Выберите параметры и оплатите заказ.\n2. ${how}\n3. Если что-то пошло не так, напишите продавцу в чат заказа — ответим в течение часа.\n\nВажно\n${note}`;
};
const DEMO_SELLERS = [['PlayKeys', 4.9, 1240], ['GameHub', 4.8, 610], ['Pixel Store', 4.9, 2215], ['KeyMarket', 4.7, 388]];
const demoItem = (n, title, price, available, attrs, kind, badge, sales, options = [], extra = {}) => ({
  row: {
    demo_seller: (([name, rating, reviews]) => ({ name, rating, reviews }))(DEMO_SELLERS[n % DEMO_SELLERS.length]),
    id: `demo_${n}`, slug: `demo-${n}`, title, short: null, description: demoDesc(title, kind, attrs),
    limitations: null, delivery: null, instruction: null, images: [`/demo/cover/${n}.svg`], attrs, kind, badge,
    category_id: 'cat_gta', featured: n >= 9, visibility: 'visible', digiseller_id: null, ...extra,
  },
  live: available === 'error' ? null : { externalId: `demo-${n}`, name: title, price, currency: 'RUB', available, info: '', addInfo: '', images: [], options, stats: { sales } },
  error: available === 'error' ? 'Демо: ошибка получения цены' : null,
});
const ED = [{ id: '1', label: 'Издание', type: 'radio', required: true, comment: null, variants: [
  { id: '11', text: 'Standard', modify: 0, modifyType: null, isDefault: true },
  { id: '12', text: 'Deluxe', modify: 1500, modifyType: null, isDefault: false }] }];
const DEMO = [
  demoItem(1, 'Grand Theft Auto VI ключ PlayStation', 7990, true, { Платформа: 'PlayStation', Регион: 'Турция', Издание: 'Standard' }, 'Ключ', 'Хит', 1240, ED, { images: ['/static/img/tiles/gta.webp'] }),
  demoItem(2, 'GTA VI · активация на ваш аккаунт PS5', 7925, true, { Платформа: 'PlayStation', Регион: 'Индия', Издание: 'Standard' }, 'Активация', null, 860),
  demoItem(3, 'GTA VI · Xbox Series X|S, выбор издания', 7299, true, { Платформа: 'Xbox', Регион: 'Глобальный', Издание: 'Standard' }, 'Активация', 'Новинка', 3175, ED),
  demoItem(4, 'GTA VI · Xbox, быстрая доставка', 7290, true, { Платформа: 'Xbox', Регион: 'Турция', Издание: 'Standard' }, 'Активация', null, 1215),
  demoItem(5, 'GTA VI · Deluxe Edition PS5', 9890, true, { Платформа: 'PlayStation', Регион: 'Турция', Издание: 'Deluxe' }, 'Ключ', null, 410),
  demoItem(6, 'GTA VI · предзаказ PC', 6990, false, { Платформа: 'PC', Регион: 'Глобальный', Издание: 'Standard' }, 'Ключ', 'Предзаказ', null),
  demoItem(7, 'пополнение PSN для GTA', 1990, true, { Платформа: 'PlayStation', Регион: 'Турция' }, 'Пополнение', null, 2210),
  demoItem(8, 'GTA Online · Shark Card', 990, 'error', { Платформа: 'PC' }, 'Код', null, null),
  // Витрина главной: разные разделы (картинки — ваши мини-баннеры или нейтральные заглушки)
  demoItem(9, 'ChatGPT Plus подписка на месяц', 2390, true, { Срок: '1 месяц' }, 'Подписка', null, 64, [], { short: 'Подписка на 1 месяц', category_id: 'cat_subs', images: ['/static/img/tiles/gpt.webp'], featured: true }),
  demoItem(10, 'Spotify Premium подписка на месяц', 490, true, { Срок: '1 месяц' }, 'Подписка', null, 380, [], { short: 'Подписка на 1 месяц', category_id: 'cat_subs', images: ['/static/img/tiles/spotify.webp'], featured: true }),
  demoItem(11, 'Пополнение Steam на любую сумму', 100, true, { Платформа: 'Steam' }, 'Пополнение', null, 1240, [], { short: 'Ключ пополнения баланса', category_id: 'sub_topup_steam', images: ['/static/img/tiles/steam.webp'], featured: true }),
  demoItem(12, 'Robux для Roblox подарочная карта', 390, true, {}, 'Валюта', null, 2100, [], { short: 'Подарочная карта', category_id: 'cat_games', images: ['/static/img/tiles/roblox.webp'], featured: true }),
  demoItem(13, 'Apple Gift Card подарочная карта', 990, true, {}, 'Карта', null, 40, [], { short: 'Подарочная карта', category_id: 'cat_topup', images: ['/demo/tile/apple.svg'], featured: true }),
  demoItem(14, 'Xbox Game Pass Ultimate 1 месяц', 890, true, { Срок: '1 месяц' }, 'Подписка', null, 240, [], { short: 'Подписка на 1 месяц', category_id: 'cat_subs', images: ['/static/img/tiles/xbox.webp'], featured: true }),
  demoItem(15, 'Claude Pro подписка на месяц', 2490, true, { Срок: '1 месяц' }, 'Подписка', null, 55, [], { short: 'Подписка на 1 месяц', category_id: 'cat_subs', images: ['/static/img/tiles/claude.webp'], featured: true }),
  demoItem(16, 'Telegram Stars на ваш аккаунт', 190, true, {}, 'Пополнение', null, 860, [], { short: 'Звёзды в Telegram', category_id: 'cat_topup', images: ['/demo/tile/telegram.svg'], featured: true }),
  demoItem(17, 'Minecraft Java & Bedrock для ПК', 1590, true, { Платформа: 'PC' }, 'Ключ', null, 680, [], { short: 'Java & Bedrock Edition', category_id: 'cat_games', images: ['/demo/tile/minecraft.svg'], featured: true }),
  demoItem(18, 'Алмазы Brawl Stars на аккаунт', 290, true, {}, 'Валюта', null, 420, [], { short: 'Пополнение аккаунта', category_id: 'cat_games', images: ['/demo/tile/brawl.svg'], featured: true }),
  demoItem(19, 'Гемы Clash Royale на аккаунт', 390, true, {}, 'Валюта', null, 310, [], { short: 'Пополнение аккаунта', category_id: 'cat_games', images: ['/demo/tile/clash.svg'], featured: true }),
  demoItem(20, 'Карта пополнения PlayStation', 990, true, { Платформа: 'PlayStation' }, 'Пополнение', null, 90, [], { short: 'Подарочная карта PSN', category_id: 'sub_topup_psn', images: ['/static/img/tiles/ps.webp'], featured: true }),
  // разбор 10: понятный товар с множеством кнопок выбора — видно, как меняется цена от варианта
  demoItem(21, 'PlayStation Plus — подписка на ваш аккаунт', 990, true, { Платформа: 'PlayStation' }, 'Подписка', 'Выбор', 1530, [
    { id: '211', label: 'Уровень подписки', type: 'radio', required: true, comment: 'Extra и Deluxe — с каталогом игр', variants: [
      { id: '2111', text: 'Essential', modify: 0, modifyType: null, isDefault: true },
      { id: '2112', text: 'Extra', modify: 700, modifyType: null, isDefault: false },
      { id: '2113', text: 'Deluxe', modify: 1100, modifyType: null, isDefault: false }] },
    { id: '212', label: 'Срок', type: 'radio', required: true, comment: null, variants: [
      { id: '2121', text: '1 месяц', modify: 0, modifyType: null, isDefault: true },
      { id: '2122', text: '3 месяца', modify: 1490, modifyType: null, isDefault: false },
      { id: '2123', text: '12 месяцев', modify: 5490, modifyType: null, isDefault: false }] },
    { id: '213', label: 'Регион аккаунта', type: 'radio', required: true, comment: 'Посмотрите в настройках PlayStation: «Учётная запись» → «Страна»', variants: [
      { id: '2131', text: 'Турция', modify: 0, modifyType: null, isDefault: true },
      { id: '2132', text: 'Индия', modify: 150, modifyType: null, isDefault: false },
      { id: '2133', text: 'Украина', modify: 250, modifyType: null, isDefault: false },
      { id: '2134', text: 'Польша', modify: 900, modifyType: null, isDefault: false }] },
    { id: '214', label: 'Куда подключить', type: 'radio', required: true, comment: null, variants: [
      { id: '2141', text: 'На мой аккаунт', modify: 0, modifyType: null, isDefault: true },
      { id: '2142', text: 'Новый аккаунт под ключ', modify: 390, modifyType: null, isDefault: false }] },
    { id: '215', label: 'Дополнительно', type: 'checkbox', required: false, comment: null, variants: [
      { id: '2151', text: 'Подключить вне очереди', modify: 150, modifyType: null, isDefault: false },
      { id: '2152', text: 'Помощь с настройкой PS5', modify: 0, modifyType: null, isDefault: false }] },
    { id: '216', label: 'Почта аккаунта PSN', type: 'text', required: true, comment: 'example@mail.ru', variants: [] },
  ], { short: 'Essential, Extra или Deluxe на 1–12 месяцев', category_id: 'cat_subs', images: ['/static/img/tiles/ps.webp'], featured: true }),
];
// Демо-отзывы (разбор 8): 20–30 на товар, чтобы страница выглядела рабочей. Одинаковые при каждом открытии.
const REV_NAMES = ['Артём', 'Дмитрий К.', 'nikita_ps', 'Ольга', 'Максим', 'Vlad', 'Егор Л.', 'Ирина', 'kirill2008', 'Сергей', 'Аня', 'Тимур', 'Roman_G', 'Павел', 'Денис', 'Lena', 'Илья', 'Мария С.', 'Алексей', 'zhenya', 'Глеб', 'Катя', 'Rustam', 'Вадим', 'Олег', 'Даня', 'Света', 'Mike', 'Андрей', 'Юля'];
const REV_TEXT = {
  Ключ: ['Ключ пришёл сразу после оплаты, активировал без проблем', 'Всё честно, регион совпал, игра уже качается', 'Быстро и дешевле, чем в магазине. Спасибо!', 'Сначала не понял, куда вводить, продавец подсказал за пару минут', 'Ключ рабочий, беру тут уже второй раз', 'Активировал через сайт, всё ок', 'Норм, но пришлось подождать минут 10', 'Брал на подарок брату, всё пришло', 'Отличный продавец, рекомендую', 'Цена супер, ключ живой'],
  Код: ['Код пришёл моментально, всё работает', 'Ввёл код, баланс пополнился', 'Без проблем, спасибо', 'Код одноразовый, сработал с первого раза'],
  Подписка: ['Подключили минут за 15, всё работает', 'Продавец на связи, помог с входом', 'Уже второй месяц беру здесь, всё стабильно', 'Подписка активна, спасибо!', 'Сделали быстро, даже не пришлось ждать', 'Норм, но ответили не сразу, через полчаса', 'Всё как в описании'],
  Пополнение: ['Деньги пришли на аккаунт за пару минут', 'Указал логин, зачислили быстро', 'Пополняю тут каждый месяц, ни разу не подвели', 'Курс хороший, зачисление быстрое', 'Всё пришло, спасибо', 'Сначала перепутал логин, продавец помог исправить', 'Быстро и без лишних вопросов'],
  Валюта: ['Зачислили быстро, аккаунт в порядке', 'Всё пришло, бана нет', 'Продавец вежливый, всё сделал за 20 минут', 'Беру уже не первый раз', 'Норм, рекомендую'],
  Карта: ['Карта активировалась сразу', 'Код рабочий, баланс пополнен', 'Всё быстро, спасибо', 'Брал для другого региона, всё подошло'],
  Активация: ['Активировали на мой аккаунт за 20 минут, всё работает', 'Продавец всё объяснил, игра в библиотеке', 'Немного переживал за аккаунт, но всё ок', 'Быстро, чётко, рекомендую', 'Сделали даже раньше, чем обещали'],
};
const REV_BAD = ['Ждал дольше, чем написано, но в итоге всё пришло', 'Первый ключ не подошёл, заменили без вопросов'];
const REV_REPLY = ['Спасибо за отзыв! Заходите ещё', 'Рады, что всё получилось 🙌', 'Спасибо! Извините за ожидание, был большой поток заказов'];
export function demoReviews(slug, kind = 'Ключ', from = 0) {
  let h = 0; for (const ch of String(slug)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => { h = (h * 1103515245 + 12345) >>> 0; return h / 4294967296; };
  const pool = REV_TEXT[kind] || REV_TEXT.Ключ;
  const n = 20 + Math.floor(rnd() * 11) - from; const out = []; let t = Date.now() - 3600e3 * 5;
  for (let i = 0; i < n; i += 1) {
    t -= Math.floor(3600e3 * (6 + rnd() * 40));
    const bad = rnd() < 0.08; const rating = bad ? 3 + Math.floor(rnd() * 2) : rnd() < 0.85 ? 5 : 4;
    const empty = !bad && rnd() < 0.15;
    out.push({ rating, author: REV_NAMES[Math.floor(rnd() * REV_NAMES.length)], review_date: new Date(t).toISOString(), text: empty ? '' : bad ? REV_BAD[Math.floor(rnd() * REV_BAD.length)] : pool[Math.floor(rnd() * pool.length)], reply: bad || rnd() < 0.2 ? REV_REPLY[bad ? 2 : Math.floor(rnd() * 2)] : null });
  }
  return out;
}
// Три главных товара для блока на главной (в демо). Реальные задаются в config/spotlight.json по адресам товаров.
export const DEMO_SPOTLIGHT = ['demo-1', 'demo-9', 'demo-10', 'demo-15', 'demo-14'];
const demoActive = () => config.demo && !db.prepare("SELECT 1 FROM products WHERE visibility = 'visible' LIMIT 1").get();

// ---------- Живые данные с кешем ----------
async function loadLive(row, { fresh = false } = {}) {
  if (!row.digiseller_id) throw new ds.DigisellerError('Товар не связан с Digiseller');
  if (config.demo) throw new ds.DigisellerError('Оплата временно недоступна. Попробуйте позже.');
  const cached = db.prepare('SELECT * FROM product_cache WHERE product_id = ?').get(row.id);
  if (!fresh && cached && cached.data && now() - cached.fetched_at < config.digiseller.cacheTtlSec * 1000) {
    return JSON.parse(cached.data);
  }
  try {
    const live = await ds.fetchProduct(row.digiseller_id);
    db.prepare(`INSERT INTO product_cache (product_id, data, error, fetched_at) VALUES (?,?,NULL,?)
      ON CONFLICT(product_id) DO UPDATE SET data=excluded.data, error=NULL, fetched_at=excluded.fetched_at`)
      .run(row.id, JSON.stringify(live), now());
    return live;
  } catch (e) {
    db.prepare(`INSERT INTO product_cache (product_id, data, error, fetched_at) VALUES (?,NULL,?,?)
      ON CONFLICT(product_id) DO UPDATE SET error=excluded.error, fetched_at=excluded.fetched_at`)
      .run(row.id, e.message, cached?.fetched_at ?? 0);
    throw e;
  }
}

function sales(rowId, live) {
  if (live?.stats?.sales != null) return live.stats.sales;
  return latestStat(rowId, 'sales_count')?.value ?? null;
}

// S.2.3: состояния товара — available | unavailable | hidden | error
export async function resolveProduct(row, opts = {}) {
  const base = { row, title: row.title || null, images: row.images.length ? row.images : [] };
  if (row.id.startsWith('demo_')) {
    const d = DEMO.find((x) => x.row.id === row.id);
    if (!d.live) return { ...base, state: 'error', error: d.error, title: row.title, description: row.description, sales: null, demo: true };
    return { ...base, live: d.live, state: d.live.available ? 'available' : 'unavailable', title: row.title, description: row.description, sales: d.live.stats.sales, demo: true };
  }
  if (row.visibility === 'hidden' && !opts.includeHidden) return { ...base, state: 'hidden' };
  try {
    const live = await loadLive(row, opts);
    return {
      ...base, live,
      state: live.available === false ? 'unavailable' : 'available',
      title: row.title || live.name || 'Без названия',
      images: base.images.length ? base.images : live.images,
      description: row.description || live.info || '',
      sales: sales(row.id, live),
    };
  } catch (e) {
    return { ...base, state: 'error', error: e.message, title: row.title || 'Товар', description: row.description || '', sales: sales(row.id) };
  }
}

// Товары продавцов (кабинет продавца): подключаются из server.js, чтобы не было циклического импорта
let extraProducts = () => [];
export const setExtraProducts = (fn) => { extraProducts = fn; };
const safeExtra = () => { try { return extraProducts(); } catch (e) { console.error('[catalog] товары продавцов:', e.message); return []; } };

// Разбор 10 (решение Arthur): товар без наличия или без актуальной цены нигде в листингах не показываем.
// withOut — только для избранного, чтобы отмеченный товар не пропадал из списка.
const sellable = (p) => p.state === 'available' && Boolean(p.live);
async function visibleResolved({ withOut = false } = {}) {
  const rows = demoActive() ? DEMO.map((d) => d.row) : listProductRows().filter((r) => r.visibility === 'visible');
  const all = [...await Promise.all(rows.map((r) => resolveProduct(r))), ...safeExtra()];
  return withOut ? all : all.filter(sellable);
}

export const isDemoStorefront = () => demoActive();

export async function featured(limit = 12) {
  const all = (await visibleResolved()).filter((p) => !p.store);
  const f = all.filter((p) => p.row.featured);
  return (f.length ? f : all).slice(0, limit);
}

export async function categoryCounts() {
  const all = await visibleResolved();
  const m = {};
  for (const p of all) if (p.row.category_id) m[p.row.category_id] = (m[p.row.category_id] || 0) + 1;
  return m;
}

const minPrice = (p) => (p.live ? p.live.price : Infinity);
const sorters = {
  popular: (a, b) => (b.sales ?? -1) - (a.sales ?? -1),
  price_asc: (a, b) => minPrice(a) - minPrice(b),
  price_desc: (a, b) => (b.live?.price ?? -1) - (a.live?.price ?? -1),
  sales: (a, b) => (b.sales ?? -1) - (a.sales ?? -1),
};
// Разбор 14: «По умолчанию» — свой порядок площадки (реклама и лидеры первыми), «Больше продаж» — только по числу продаж
export const SORTS = { popular: 'По умолчанию', sales: 'Больше продаж', price_asc: 'Сначала дешевле', price_desc: 'Сначала дороже' };

// Товары категории с фильтрами по характеристикам, цене и сортировкой.
export async function categoryProducts(category, { attrs = {}, sort = 'popular', priceMax = null, q = '', withOut = false } = {}) {
  // Категория показывает и товары своих подкатегорий
  // Раздел → игра → тип товара: берём всех потомков (до 3 уровней)
  const ids = category ? new Set([category.id, ...subcategories(category.id).flatMap((c) => [c.id, ...subcategories(c.id).map((x) => x.id)])]) : null;
  let list = (await visibleResolved({ withOut })).filter((p) => !ids || ids.has(p.row.category_id));
  const facets = {};
  for (const p of list) for (const [k, v] of Object.entries(p.row.attrs || {})) if (k !== 'Продавец') (facets[k] ||= new Set()).add(v);
  for (const [k, v] of Object.entries(attrs)) if (v) list = list.filter((p) => p.row.attrs?.[k] === v);
  if (priceMax) list = list.filter((p) => p.live && p.live.price <= priceMax);
  if (q) { const s = q.toLowerCase(); list = list.filter((p) => `${p.title} ${p.row.kind || ''} ${Object.values(p.row.attrs || {}).join(' ')}`.toLowerCase().includes(s)); }
  // недоступные и ошибочные — в конец, чтобы не мешали выбору
  const rank = (p) => (p.state === 'available' ? 0 : p.state === 'unavailable' ? 1 : 2);
  list.sort((a, b) => rank(a) - rank(b) || (sorters[sort] || sorters.popular)(a, b));
  return { list, facets: Object.fromEntries(Object.entries(facets).map(([k, s]) => [k, [...s].sort()])) };
}

export async function search(q) {
  if (!q || q.trim().length < 2) return [];
  return (await categoryProducts(null, { q: q.trim() })).list;
}

export function productReviews(productId, limit = 20) {
  return db.prepare(`SELECT * FROM reviews WHERE product_id = ? AND deleted_at IS NULL
    ORDER BY review_date DESC LIMIT ?`).all(productId, limit);
}

export function allReviews(limit = 6) {
  return db.prepare(`SELECT r.*, p.slug, p.title AS product_title FROM reviews r JOIN products p ON p.id = r.product_id
    WHERE r.deleted_at IS NULL AND p.visibility = 'visible' AND r.text IS NOT NULL AND r.text != ''
    ORDER BY r.review_date DESC LIMIT ?`).all(limit);
}

export function latestStat(productId, metric) {
  return db.prepare(`SELECT * FROM stats_snapshots WHERE product_id = ? AND metric = ?
    ORDER BY cutoff_at DESC LIMIT 1`).get(productId, metric);
}

// Блок «главные товары» на главной: config/spotlight.json — массив адресов товаров (slug)
// n = 3, а если «Пополнение» на главной выключено — 5 (разбор 13: блок растягивается на всю ширину)
export async function spotlight(slugs = [], n = 3) {
  const all = await visibleResolved();
  const want = demoActive() ? DEMO_SPOTLIGHT : slugs;
  return want.map((sl) => all.find((p) => p.row.slug === sl)).filter(Boolean).slice(0, n);
}
