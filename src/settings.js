// Настройки площадки (ТЗ 12.18–12.19, 12.25): значения из админки, по умолчанию — из списка ниже.
// wired: true — настройка уже работает на сайте; false — сохраняется, подключим вместе с функцией.
import fs from 'node:fs';
import path from 'node:path';
import { db, now } from './db.js';
import { config } from './config.js';
import { AsyncLocalStorage } from 'node:async_hooks';

db.exec(`CREATE TABLE IF NOT EXISTS platform_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, actor TEXT);
CREATE TABLE IF NOT EXISTS settings_history (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, before TEXT, after TEXT, actor TEXT, reason TEXT, created_at INTEGER NOT NULL);`);

export const AREAS = {
  public: 'Витрина', buyer: 'Покупатель', seller: 'Продавец', finance: 'Финансы', support: 'Поддержка', moderation: 'Модерация', security: 'Безопасность', maintenance: 'Техработы', cabinets: 'Кабинеты', alerts: 'Маячок', admin: 'Админка',
};

// [ключ, раздел, подпись, подсказка, тип, по умолчанию, доп. {min, max, unit, options, wired}]
const LIST = [
  ['maintenance_enabled', 'maintenance', 'Закрыть сайт на техработы', 'Покупатели и продавцы видят страницу «Идут технические работы». Админка работает.', 'bool', false, { wired: true }],
  ['maintenance_text', 'maintenance', 'Текст на странице техработ', 'Коротко: что происходит и когда вернёмся.', 'text', 'Идут технические работы. Скоро вернёмся.', { wired: true }],

  // Витрина по подразделам (разбор 11.51)
  ['public_home_banners', 'public', 'Баннеры', 'Большая лента баннеров наверху главной.', 'bool', true, { wired: true, group: 'Главная страница' }],
  ['public_banner_seconds', 'public', 'Смена баннера, сек', 'Через сколько секунд лента баннеров листается сама.', 'int', 6, { min: 3, max: 30, unit: 'сек', group: 'Главная страница' }],
  ['public_home_tiles', 'public', 'Мини-плитки под баннером', 'Плитки игр и сервисов. Сами плитки — в «Главная страница».', 'bool', true, { wired: true, group: 'Главная страница' }],
  ['public_home_spot', 'public', 'Главные товары', 'Блок из трёх больших карточек товаров.', 'bool', true, { wired: true, group: 'Главная страница' }],
  ['public_home_topup', 'public', 'Пополнение', 'Окно пополнения Steam и других сервисов.', 'bool', true, { wired: true, group: 'Главная страница' }],
  ['public_search_pinned', 'public', 'Закреплённые подсказки', 'Показываются первыми, когда человек нажимает на поиск. До 3 штук: слово и куда ведёт.', 'pinned', 'GTA 6 = /c/gta', { wired: true, group: 'Поиск' }],
  ['public_search_aliases', 'public', 'Похожие слова в поиске', 'Ищет «гта» как «GTA». Слова задаются у категории в поле «Другие названия».', 'bool', true, { group: 'Поиск' }],
  ['public_new_badge_days', 'public', 'Плашка «Новинка», дней', 'Сколько дней после публикации у товара висит «Новинка».', 'int', 14, { min: 0, max: 90, unit: 'дн', group: 'Товар' }],
  ['public_reviews_on_product', 'public', 'Отзывы на странице товара', 'Показывать блок отзывов под товаром.', 'bool', true, { group: 'Товар' }],

  ['buyer_review_edit_days', 'buyer', 'Сколько дней можно менять отзыв', 'После этого срока отзыв закрывается для правки.', 'int', 7, { min: 0, max: 60, unit: 'дн', wired: true }],
  ['buyer_dispute_days', 'buyer', 'Сколько дней после выдачи товара можно открыть спор', 'Спор открывают по выданному или завершённому заказу. Открыть можно один раз и ещё один раз снова после закрытия.', 'int', 30, { min: 1, max: 90, unit: 'дн', wired: true }],
  ['buyer_refund_after_hours', 'buyer', 'Через сколько часов без выдачи можно просить возврат', 'Если продавец не выдал товар за это время, у покупателя появляется «Запросить возврат».', 'int', 24, { min: 1, max: 720, unit: 'ч', wired: true }],
  ['buyer_chat_photos', 'buyer', 'Фото в чате заказа', 'Покупатель может прикреплять фото к сообщению.', 'bool', true, {}],
  ['buyer_favorites', 'buyer', 'Избранное', 'Сердечко на карточках и раздел «Избранное».', 'bool', true, {}],

  ['seller_signup_enabled', 'seller', 'Можно стать продавцом', 'Кнопка «Стать продавцом». Выключите, если временно не принимаете новых продавцов.', 'bool', true, { wired: true }],
  ['seller_hold_hours', 'seller', 'Удержание денег после доставки, ч', 'Через сколько часов выручка становится доступна к выводу.', 'int', 48, { min: 0, max: 720, unit: 'ч' }],
  ['seller_manual_sla_hours', 'seller', 'Срок ручной выдачи, ч', 'Сколько часов у продавца на выдачу товара вручную.', 'int', 24, { min: 1, max: 168, unit: 'ч' }],
  ['seller_max_products', 'seller', 'Максимум товаров у магазина', '0 — без ограничения.', 'int', 0, { min: 0, max: 100000 }],
  ['seller_chat_edit', 'seller', 'Продавец может изменять и удалять свои сообщения в чате', 'По умолчанию выключено: ответить и скопировать можно всегда.', 'bool', false, { wired: true }],
  ['seller_hints', 'seller', 'Подсказки «?» в кабинете продавца', 'Значки с пояснениями у полей и карточек.', 'bool', true, {}],

  ['finance_payout_min', 'finance', 'Минимальный вывод', 'Меньше этой суммы продавец вывести не может.', 'int', 1000, { min: 0, max: 1000000, unit: '₽' }],
  ['finance_payout_max', 'finance', 'Максимум за один вывод', '', 'int', 100000, { min: 0, max: 10000000, unit: '₽' }],
  ['finance_payout_fee_pct', 'finance', 'Комиссия за вывод, %', 'Удерживается из суммы вывода при переводе продавцу. 0 — перевод за счёт площадки. Показывается в окне «Выплатить».', 'num', 2, { min: 0, max: 10, unit: '%' }], // разбор 03.12: комиссия за вывод 2%
  ['finance_psp_fee_pct', 'finance', 'Комиссия платёжной системы, %', 'Сколько берёт платёжная система. Продавец в карточке товара решает, какую долю платит он, а какую покупатель.', 'num', 3.5, { min: 0, max: 20, unit: '%' }],
  ['finance_partial_refund', 'finance', 'Частичный возврат', 'Можно вернуть покупателю часть суммы, а не всю.', 'bool', true, { wired: true }],

  ['support_sla_minutes', 'support', 'Ответить клиенту за, мин', 'После этого времени обращение в очереди подсвечивается красным.', 'int', 30, { min: 5, max: 1440, unit: 'мин', wired: true }],
  ['support_slash_templates', 'support', 'Шаблоны через «/»', 'В поле ответа набираете «/» и выбираете готовый ответ.', 'bool', true, { wired: true }],
  ['support_widget', 'support', 'Кнопка поддержки на сайте', 'Круглая кнопка справа внизу.', 'bool', true, {}],

  ['moderation_auto', 'moderation', 'Автопроверка товаров', 'Чистые товары одобряются сами. Вручную — только с запрещёнными словами, контактами, у продавцов с прошлыми нарушениями, у новых продавцов и после исправления.', 'bool', true, { wired: true }],
  ['moderation_forbidden_words', 'moderation', 'Проверять запрещённые слова', 'Товар с такими словами попадает в ручную проверку.', 'bool', true, { wired: true }],
  ['moderation_contacts', 'moderation', 'Искать контакты в товарах и отзывах', 'Telegram (@ник, t.me), WhatsApp, телефоны, почты и ссылки на другие сайты — сразу в ручную проверку.', 'bool', true, { wired: true }],
  ['moderation_new_seller_days', 'moderation', 'Новый продавец: ручная проверка, дней', 'Сколько первых дней после открытия магазина его товары смотрит человек. 0 — не проверять отдельно.', 'int', 3, { min: 0, max: 60, unit: 'дн', wired: true }],
  ['moderation_mode', 'moderation', 'Когда товар появляется на сайте', 'Сразу — товар продаётся, а проверка идёт параллельно. После проверки — покупатели не видят товар до одобрения.', 'enum', 'soft', { options: { soft: 'Сразу, проверяем после', strict: 'Только после проверки' } }],
  ['moderation_reviews', 'moderation', 'Проверять отзывы', 'Отзывы с запрещёнными словами, контактами или оценкой 1–2 поднимаются наверх списка.', 'bool', true, { wired: true }],
  ['moderation_chat_contacts', 'moderation', 'Скрывать контакты в чате заказа', 'Telegram и телефоны в переписке заменяются на «***», чтобы сделку не уводили с площадки.', 'bool', false, {}],

  ['security_max_sessions', 'security', 'Сколько устройств может быть в аккаунте', 'При входе с нового устройства самое старое выходит.', 'int', 3, { min: 1, max: 10 }],
  ['security_seller_ip_log', 'security', 'Записывать IP и устройство продавцов', 'Журнал входов в кабинет продавца.', 'bool', true, { wired: true }],
  ['security_ip_block', 'security', 'Блокировка по IP', 'Заблокированные в админке IP не могут войти и зарегистрироваться.', 'bool', true, { wired: true }],
  ['security_block_ip_signup', 'security', 'Не пускать новые аккаунты с IP заблокированных', 'Если с IP заблокированного пользователя регистрируется новый аккаунт — не пускать.', 'bool', false, {}],
  ['security_code_attempts', 'security', 'Попыток ввода кода входа', 'После этого вход по почте блокируется на 15 минут.', 'int', 5, { min: 3, max: 10 }],
  ['security_new_device_mail', 'security', 'Письмо о входе с нового устройства', 'Покупатель и продавец получают письмо, если в аккаунт вошли с нового устройства.', 'bool', true, {}],
  ['security_payout_new_account_hours', 'security', 'Новый счёт для вывода: задержка, ч', 'Сколько часов нельзя выводить на только что добавленный счёт (защита при взломе).', 'int', 24, { min: 0, max: 168, unit: 'ч' }],

  // Кабинеты: что видят продавцы и покупатели (group — подзаголовок в админке)
  ['cab_seller_chats', 'cabinets', 'Пункт «Чаты»', 'Переписка с покупателями. Если выключить, продавцы не увидят чаты в меню.', 'bool', true, { wired: true, group: 'Продавец: меню' }],
  ['cab_seller_ads', 'cabinets', 'Пункт «Реклама»', 'Продвижение товаров за деньги.', 'bool', true, { wired: true, group: 'Продавец: меню' }],
  ['cab_seller_finance', 'cabinets', 'Пункт «Финансы»', 'Баланс, удержания и выводы. Плашка баланса в меню тоже скрывается.', 'bool', true, { wired: true, group: 'Продавец: меню' }],
  ['cab_seller_kpis', 'cabinets', 'Цифры сверху', 'Сумма продаж, заказы, средний чек и другие плитки.', 'bool', true, { wired: true, group: 'Продавец: дашборд' }],
  ['cab_seller_attn', 'cabinets', 'Блок «Требует внимания»', 'Заказы к выдаче, непрочитанные чаты, споры.', 'bool', true, { wired: true, group: 'Продавец: дашборд' }],
  ['cab_seller_analytics', 'cabinets', 'Аналитика продавца', 'Просмотры, конверсия и графики. Выключено: продавец видит только сумму и количество продаж, графики внизу серые и по нулям, с подписью «пока не настроены».', 'bool', false, { wired: true, group: 'Продавец: дашборд' }],
  ['cab_seller_chart_gmv', 'cabinets', 'График «Сумма продаж»', '', 'bool', true, { wired: true, group: 'Продавец: дашборд' }],
  ['cab_seller_chart_orders', 'cabinets', 'График «Заказы»', 'Просмотры, переходы на оплату и заказы.', 'bool', true, { wired: true, group: 'Продавец: дашборд' }],
  ['cab_seller_chart_cr', 'cabinets', 'График «Конверсия»', '', 'bool', true, { wired: true, group: 'Продавец: дашборд' }],
  ['cab_seller_chart_pie', 'cabinets', 'Круг «Топ товаров»', '', 'bool', true, { wired: true, group: 'Продавец: дашборд' }],
  ['cab_seller_ads_weights', 'cabinets', 'Реклама: показывать вес', 'В «Местах в категориях» продавец видит коэффициент из подкатегорий и индекс веса (лидер = 100). Выключено: только место и товар.', 'bool', false, { wired: true, group: 'Продавец: реклама' }],
  ['ui_load_bar', 'cabinets', 'Полоска загрузки при переходе', 'Тонкая оранжевая полоска сверху, пока открывается следующая страница в кабинете продавца и в админке. Выключено: полоски нет.', 'bool', true, { wired: true, group: 'Общее' }],
  ['cab_buyer_messages', 'cabinets', 'Пункт «Сообщения»', 'Чаты с продавцами. Чат внутри заказа остаётся.', 'bool', true, { wired: true, group: 'Покупатель: меню' }],
  ['cab_buyer_favorites', 'cabinets', 'Пункт «Избранное»', '', 'bool', true, { wired: true, group: 'Покупатель: меню' }],

  // Админка (разбор 11.63): настройки самой админки. Ник и цвет — у каждого свои, в «Команда»
  ['admin_bug_badge', 'admin', 'Счётчик новых сообщений об ошибках в меню', 'Цифра у пункта «Сообщения об ошибках», пока их никто не открыл.', 'bool', true, { wired: true }],
  ['admin_beacon_feed', 'admin', 'Срабатываний в окне маячка', 'Сколько последних срабатываний видно в окне. Остальные — в журнале срабатываний.', 'int', 5, { min: 1, max: 20, wired: true }],
  ['admin_reason_required', 'admin', 'Причина обязательна', 'Блокировка, возврат и снятие товара не сохранятся без причины.', 'bool', true, {}],
  ['admin_session_days', 'admin', 'Вход в админку живёт, дней', 'Через сколько дней без входа сотрудника попросят войти снова.', 'int', 7, { min: 1, max: 30, unit: 'дн' }],
  ['admin_2fa', 'admin', 'Второй шаг входа для сотрудников', 'Код из приложения при входе в админку.', 'bool', false, {}],

  // Экстренный маячок: пороги нагрузки и уведомление в Telegram (src/admin/alerts.js)
  ['alert_enabled', 'alerts', 'Маячок включён', 'Раз в минуту проверяет нагрузку. Если показатель выше порога, присылает сообщение в Telegram. Повтор по тому же показателю не чаще раза в час.', 'bool', true, { wired: true }],
  ['alert_mem_pct', 'alerts', 'Память выше, %', 'Сколько оперативной памяти занято. При 100% сервер перезапускается.', 'int', 80, { min: 30, max: 100, unit: '%', wired: true }],
  ['alert_cpu_pct', 'alerts', 'Процессор выше, %', 'Средняя загрузка за минуту.', 'int', 85, { min: 30, max: 100, unit: '%', wired: true }],
  ['alert_ms', 'alerts', 'Ответ дольше, мс', 'Средняя скорость ответа за 5 минут. Люди замечают тормоза после 1500 мс.', 'int', 1000, { min: 100, max: 10000, unit: 'мс', wired: true }],
  ['alert_err_hour', 'alerts', 'Ошибок сервера за час больше', 'Страница не открылась у человека. В норме 0.', 'int', 10, { min: 1, max: 1000, wired: true }],
  ['alert_disk_pct', 'alerts', 'Диск занят больше, %', '', 'int', 85, { min: 30, max: 100, unit: '%', wired: true }],
  ['alert_online', 'alerts', 'Людей на сайте больше', 'Сообщит о наплыве, например в день выхода GTA 6. 0 — не следить.', 'int', 0, { min: 0, max: 1000000, unit: 'чел.', wired: true }],
];

export const REGISTRY = Object.fromEntries(LIST.map(([key, area, label, hint, type, def, x]) => [key, { key, area, label, hint, type, def, ...x }]));
export const FEES = [0, 1, 2, 3, 4, 5, 7, 8, 10, 15, 20];

// Флаги из полного ТЗ (только ключи и номера пунктов, без текста ТЗ) — для раздела «Все флаги»
let tz = null; let tzMap = null;
export function tzFlags() {
  if (tz) return tz;
  try { tz = JSON.parse(fs.readFileSync(path.join(config.root, 'config', 'tz-flags.json'), 'utf8')); } catch { tz = []; }
  tzMap = new Map(tz.map((f) => [f.key, f]));
  return tz;
}
export const tzFlag = (key) => (tzFlags(), tzMap.get(key) || null);

const cache = new Map();
const load = () => { cache.clear(); for (const r of db.prepare('SELECT key, value FROM platform_settings').all()) { try { cache.set(r.key, JSON.parse(r.value)); } catch {} } };
load();
// Разбор 11: свои значения для отдельного магазина (функции кабинета продавца — включить/выключить точечно или массово).
// Кабинет продавца выполняется внутри storeCtx.run(storeId) — см. server.js, поэтому setting() сам видит магазин.
export const storeCtx = new AsyncLocalStorage();
db.exec('CREATE TABLE IF NOT EXISTS store_overrides (store_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, actor TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY (store_id, key))');
const ovr = new Map(); const loadOvr = () => { ovr.clear(); for (const r of db.prepare('SELECT store_id, key, value FROM store_overrides').all()) { try { ovr.set(`${r.store_id}|${r.key}`, JSON.parse(r.value)); } catch {} } }; loadOvr();
export const storeOverride = (storeId, key) => ovr.get(`${storeId}|${key}`);
export function setStoreOverride(storeId, key, value, actor) {
  if (value === undefined || value === null) db.prepare('DELETE FROM store_overrides WHERE store_id = ? AND key = ?').run(storeId, key);
  else db.prepare('INSERT INTO store_overrides (store_id, key, value, actor, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(store_id, key) DO UPDATE SET value = excluded.value, actor = excluded.actor, updated_at = excluded.updated_at').run(storeId, key, JSON.stringify(value), actor, now());
  loadOvr();
}
export function setting(key) {
  if (key.startsWith('cab_seller_')) { const sid = storeCtx.getStore(); if (sid) { const o = ovr.get(`${sid}|${key}`); if (o !== undefined) return o; } }
  if (cache.has(key)) return cache.get(key);
  if (REGISTRY[key]) return REGISTRY[key].def;
  const f = tzFlag(key);
  return f ? f.def : null;
}
export const isChanged = (key) => cache.has(key);

// Проверка значения по типу. Возвращает { ok, value } или { ok: false, error }
export function check(key, raw) {
  const r = REGISTRY[key] || (tzFlag(key) && { ...tzFlag(key), type: tzFlag(key).type === 'boolean' ? 'bool' : tzFlag(key).type === 'integer' ? 'int' : tzFlag(key).type === 'number' ? 'num' : 'text' });
  if (!r) return { ok: false, error: `Нет такой настройки: ${key}` };
  if (r.type === 'bool') return { ok: true, value: raw === true || raw === 'true' || raw === '1' || raw === 1 || raw === 'on' };
  if (r.type === 'int' || r.type === 'num' || r.type === 'fee') {
    const n = Number(String(raw ?? '').replace(',', '.').replace(/\s/g, ''));
    if (String(raw ?? '').trim() === '' || !Number.isFinite(n)) return { ok: false, error: `«${r.label || key}»: нужно число` };
    if (r.type === 'fee' && !FEES.includes(n)) return { ok: false, error: 'Комиссия — только из шкалы 0, 1, 2, 3, 4, 5, 7, 8, 10, 15, 20%' };
    if (r.type === 'int' && !Number.isInteger(n)) return { ok: false, error: `«${r.label || key}»: нужно целое число` };
    if ((r.min != null && n < r.min) || (r.max != null && n > r.max)) return { ok: false, error: `«${r.label || key}»: от ${r.min} до ${r.max}` };
    return { ok: true, value: n };
  }
  if (r.type === 'enum') return r.options[raw] ? { ok: true, value: raw } : { ok: false, error: `«${r.label}»: выберите вариант из списка` };
  return { ok: true, value: String(raw ?? '').trim().slice(0, 2000) };
}

export function saveSetting(key, raw, actor, reason = null) {
  const c = check(key, raw);
  if (!c.ok) return c;
  const before = setting(key);
  if (JSON.stringify(before) === JSON.stringify(c.value)) return { ok: true, same: true, before, after: c.value };
  db.prepare('INSERT INTO platform_settings (key, value, updated_at, actor) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, actor = excluded.actor')
    .run(key, JSON.stringify(c.value), now(), actor);
  db.prepare('INSERT INTO settings_history (key, before, after, actor, reason, created_at) VALUES (?,?,?,?,?,?)').run(key, JSON.stringify(before), JSON.stringify(c.value), actor, reason, now());
  cache.set(key, c.value);
  return { ok: true, before, after: c.value };
}
export const settingsHistory = (limit = 100) => db.prepare('SELECT * FROM settings_history ORDER BY id DESC LIMIT ?').all(limit);
export const allValues = () => Object.fromEntries([...Object.keys(REGISTRY), ...cache.keys()].map((k) => [k, setting(k)]));
