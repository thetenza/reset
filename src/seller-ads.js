// Реклама продавца (блок 9, v1): аукцион за рекламный день по категории товара.
// Ставка — за один день 00:00–24:00 МСК. Новые ставки — только со следующего дня.
// Деньги: при оформлении сумма за все дни резервируется с баланса; если товар не может
// крутиться в начале дня (снят, нет в наличии) — день не запускается и деньги возвращаются.
// Остановка продавцом возвращает оплату за ещё не начавшиеся дни.
import { db, now, newId } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS ad_campaigns (
  id TEXT PRIMARY KEY, store_id TEXT NOT NULL, product_id TEXT NOT NULL, category_id TEXT,
  bid REAL NOT NULL, status TEXT NOT NULL DEFAULT 'scheduled', created_at INTEGER NOT NULL, stopped_at INTEGER)`);
db.exec(`CREATE TABLE IF NOT EXISTS ad_days (
  id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id TEXT NOT NULL, store_id TEXT NOT NULL, product_id TEXT NOT NULL,
  category_id TEXT, day TEXT NOT NULL, bid REAL NOT NULL, status TEXT NOT NULL DEFAULT 'paid', reason TEXT)`);
db.exec('CREATE INDEX IF NOT EXISTS ad_days_day ON ad_days (day, category_id)');
db.exec('CREATE INDEX IF NOT EXISTS ad_days_camp ON ad_days (campaign_id)');
// Движение денег по рекламе (минус — оплата, плюс — возврат). Учитывается в балансе продавца.
db.exec(`CREATE TABLE IF NOT EXISTS store_ad_money (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id TEXT NOT NULL, campaign_id TEXT, amount REAL NOT NULL, kind TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL)`);

export const AD = { minBid: 10, maxBid: 100000, maxDays: 30, places: 3 };
const MSK = 3 * 3_600_000;
export const dayKey = (t = Date.now()) => new Date(t + MSK).toISOString().slice(0, 10);
export const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const round2 = (n) => Math.round(n * 100) / 100;

export const CAMPAIGN_STATUS = {
  scheduled: { label: 'Запланирована', tone: 'blue' }, active: { label: 'Активна', tone: 'green' },
  finished: { label: 'Завершена', tone: 'gray' }, stopped: { label: 'Остановлена', tone: 'gray' },
};
export const DAY_STATUS = { paid: 'Оплачен', running: 'Запущен', done: 'Завершён', refunded: 'Не запущен, деньги возвращены', cancelled: 'Отменён, деньги возвращены' };

const productOk = (pid) => {
  const p = db.prepare('SELECT status, delivery_type, stock_limit FROM store_products WHERE id = ?').get(pid);
  if (!p || p.status !== 'active') return 'Товар снят с продажи';
  if (p.delivery_type === 'auto') {
    const n = db.prepare("SELECT COUNT(*) AS n FROM store_stock WHERE product_id = ? AND sold_at IS NULL").get(pid)?.n;
    if (!n) return 'Товар закончился на складе';
  }
  return null;
};
const money = (storeId, campaignId, amount, kind, note) => db.prepare('INSERT INTO store_ad_money (store_id, campaign_id, amount, kind, note, created_at) VALUES (?,?,?,?,?,?)').run(storeId, campaignId, round2(amount), kind, note, now());

// Смена рекламного дня: запускаем сегодняшние дни, закрываем прошедшие. Вызывается при каждом обращении к рекламе и раз в минуту.
let lastTick = '';
export function tick() {
  const today = dayKey();
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE ad_days SET status = 'done' WHERE day < ? AND status = 'running'").run(today);
    for (const d of db.prepare("SELECT * FROM ad_days WHERE day <= ? AND status = 'paid'").all(today)) {
      const why = d.day < today ? 'День прошёл без запуска' : productOk(d.product_id);
      if (why) {
        db.prepare("UPDATE ad_days SET status = 'refunded', reason = ? WHERE id = ?").run(why, d.id);
        money(d.store_id, d.campaign_id, d.bid, 'ad_refund', `Возврат за ${d.day.split("-").reverse().join(".")}: ${why.toLowerCase()}`);
      } else db.prepare("UPDATE ad_days SET status = 'running' WHERE id = ?").run(d.id);
    }
    for (const c of db.prepare("SELECT id FROM ad_campaigns WHERE status IN ('scheduled','active')").all()) {
      const left = db.prepare("SELECT COUNT(*) AS n FROM ad_days WHERE campaign_id = ? AND status IN ('paid','running')").get(c.id).n;
      const run = db.prepare("SELECT COUNT(*) AS n FROM ad_days WHERE campaign_id = ? AND status = 'running'").get(c.id).n;
      db.prepare('UPDATE ad_campaigns SET status = ? WHERE id = ?').run(!left ? 'finished' : run ? 'active' : 'scheduled', c.id);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  lastTick = today;
}
setInterval(() => { try { tick(); } catch (e) { console.error('[ads] tick:', e.message); } }, 60_000).unref?.();

// Аукцион дня по категории: выше ставка — выше место; при равной ставке раньше оформленная.
export function ranking(categoryId, day = dayKey()) {
  return db.prepare(`SELECT d.bid, d.status, d.product_id, d.store_id, d.campaign_id, p.title FROM ad_days d JOIN store_products p ON p.id = d.product_id
    WHERE d.day = ? AND COALESCE(d.category_id, '') = COALESCE(?, '') AND d.status IN ('paid','running') ORDER BY d.bid DESC, d.id ASC`).all(day, categoryId || null);
}
// Товары, которые поднимаются наверх категории сегодня (места 1…AD.places). Для витрины, когда товары продавцов попадут в каталог.
export const promoted = (categoryId) => { if (lastTick !== dayKey()) tick(); return ranking(categoryId).filter((r) => r.status !== 'paid').slice(0, AD.places).map((r) => r.product_id); };
// Каскад: на главной и в общих подборках — лучшие ставки дня по всем категориям.
export const promotedAll = (limit = 6) => { if (lastTick !== dayKey()) tick(); return db.prepare("SELECT product_id FROM ad_days WHERE day = ? AND status = 'running' ORDER BY bid DESC, id ASC LIMIT ?").all(dayKey(), limit).map((r) => r.product_id); };

// Ставки завтрашнего дня по категории — подсказка «какое место получите»: ставка и чей товар
export function placesHint(categoryId, storeId = null) {
  const r = ranking(categoryId, addDays(dayKey(), 1));
  return Array.from({ length: AD.places }, (_, i) => (r[i] ? { bid: r[i].bid, mine: r[i].store_id === storeId } : null));
}

// «Перебить ставку»: поднять ставку на все будущие оплаченные дни, доплатив разницу с баланса
export function raise(store, id, bidRaw, available) {
  const c = db.prepare('SELECT * FROM ad_campaigns WHERE id = ? AND store_id = ?').get(String(id), store.id);
  if (!c || !['scheduled', 'active'].includes(c.status)) return { ok: false, error: 'Эту рекламу уже нельзя изменить.' };
  const bid = Math.round(Number(String(bidRaw || '').replace(',', '.')));
  const future = db.prepare("SELECT * FROM ad_days WHERE campaign_id = ? AND status = 'paid' AND day > ?").all(c.id, dayKey());
  if (!future.length) return { ok: false, error: 'Будущих дней нет — сегодняшний день уже идёт.' };
  const cur = Math.max(...future.map((d) => d.bid));
  if (!(bid > cur) || bid > AD.maxBid) return { ok: false, error: `Новая ставка должна быть больше ${cur} ₽.` };
  const extra = future.reduce((n, d) => n + (bid - d.bid), 0);
  if (extra > available) return { ok: false, error: `Нужно доплатить ${extra} ₽, а на балансе ${available} ₽.` };
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE ad_days SET bid = ? WHERE campaign_id = ? AND status = 'paid' AND day > ?").run(bid, c.id, dayKey());
    db.prepare('UPDATE ad_campaigns SET bid = ? WHERE id = ?').run(bid, c.id);
    money(store.id, c.id, -extra, 'ad', `Ставка поднята до ${bid} ₽: доплата за ${future.length} дн.`);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { ok: true };
}

// График: расход и просмотры рекламируемых товаров по дням (последние n дней)
export function daily(store, n = 14) {
  const today = dayKey();
  return Array.from({ length: n }, (_, i) => addDays(today, i - n + 1)).map((day) => {
    const rows = db.prepare("SELECT product_id, bid FROM ad_days WHERE store_id = ? AND day = ? AND status IN ('running','done')").all(store.id, day);
    const t = Date.parse(`${day}T00:00:00Z`) - MSK;
    const views = rows.reduce((v, r) => v + (db.prepare('SELECT views FROM store_product_stats WHERE product_id = ? AND day = ?').get(r.product_id, t)?.views || 0), 0);
    return { t, spent: rows.reduce((x, r) => x + r.bid, 0), views };
  });
}

export function create(store, body, available) {
  if (lastTick !== dayKey()) tick();
  const p = db.prepare('SELECT * FROM store_products WHERE id = ? AND store_id = ?').get(String(body.product || ''), store.id);
  if (!p) return { ok: false, error: 'Выберите товар.' };
  const why = productOk(p.id); if (why) return { ok: false, error: `Нельзя запустить: ${why.toLowerCase()}.` };
  const bid = Math.round(Number(String(body.bid || '').replace(',', '.')));
  if (!(bid >= AD.minBid) || bid > AD.maxBid) return { ok: false, error: `Ставка — от ${AD.minBid} ₽ за день.` };
  const days = Math.round(Number(body.days));
  if (!(days >= 1) || days > AD.maxDays) return { ok: false, error: `Срок — от 1 до ${AD.maxDays} дней.` };
  const first = addDays(dayKey(), 1);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(String(body.start || '')) && body.start >= first && body.start <= addDays(first, 60) ? body.start : first;
  const busy = db.prepare("SELECT day FROM ad_days WHERE product_id = ? AND day >= ? AND day < ? AND status IN ('paid','running') LIMIT 1").get(p.id, start, addDays(start, days));
  if (busy) return { ok: false, error: `Этот товар уже продвигается ${busy.day.split('-').reverse().join('.')}. Выберите другие дни.` };
  const total = bid * days;
  if (total > available) return { ok: false, error: `На балансе ${available} ₽, а нужно ${total} ₽. Уменьшите ставку или срок.` };
  const id = newId('adc');
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO ad_campaigns (id, store_id, product_id, category_id, bid, status, created_at) VALUES (?,?,?,?,?,?,?)').run(id, store.id, p.id, p.category_id || null, bid, 'scheduled', now());
    for (let i = 0; i < days; i += 1) db.prepare('INSERT INTO ad_days (campaign_id, store_id, product_id, category_id, day, bid) VALUES (?,?,?,?,?,?)').run(id, store.id, p.id, p.category_id || null, addDays(start, i), bid);
    money(store.id, id, -total, 'ad', `Реклама «${p.title.slice(0, 60)}»: ${days} дн. × ${bid} ₽`);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { ok: true, id };
}

export function stop(store, id) {
  const c = db.prepare('SELECT * FROM ad_campaigns WHERE id = ? AND store_id = ?').get(String(id), store.id);
  if (!c || !['scheduled', 'active'].includes(c.status)) return { ok: false, error: 'Эту рекламу уже нельзя остановить.' };
  const future = db.prepare("SELECT * FROM ad_days WHERE campaign_id = ? AND status = 'paid' AND day > ?").all(c.id, dayKey());
  db.exec('BEGIN');
  try {
    for (const d of future) db.prepare("UPDATE ad_days SET status = 'cancelled' WHERE id = ?").run(d.id);
    const back = future.reduce((n, d) => n + d.bid, 0);
    if (back) money(store.id, c.id, back, 'ad_refund', `Возврат за ${future.length} дн. — реклама остановлена`);
    db.prepare("UPDATE ad_campaigns SET status = 'stopped', stopped_at = ? WHERE id = ?").run(now(), c.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { ok: true };
}

export function list(store) {
  if (lastTick !== dayKey()) tick();
  const today = dayKey();
  return db.prepare('SELECT c.*, p.title, p.image, p.slug FROM ad_campaigns c LEFT JOIN store_products p ON p.id = c.product_id WHERE c.store_id = ? ORDER BY c.created_at DESC LIMIT 200').all(store.id).map((c) => {
    const days = db.prepare('SELECT * FROM ad_days WHERE campaign_id = ? ORDER BY day').all(c.id);
    const spent = days.filter((d) => ['running', 'done'].includes(d.status)).reduce((n, d) => n + d.bid, 0);
    const reserved = days.filter((d) => d.status === 'paid').reduce((n, d) => n + d.bid, 0);
    const todayRow = days.find((d) => d.day === today && d.status === 'running');
    const r = todayRow ? ranking(c.category_id, today) : [];
    const place = todayRow ? r.findIndex((x) => x.campaign_id === c.id) + 1 : 0;
    const views = days.length ? db.prepare('SELECT SUM(views) AS v FROM store_product_stats WHERE product_id = ? AND day >= ? AND day <= ?').get(c.product_id, Date.parse(`${days[0].day}T00:00:00Z`) - MSK, Date.parse(`${days.at(-1).day}T00:00:00Z`) - MSK)?.v || 0 : 0;
    return { ...c, days, from: days[0]?.day, to: days.at(-1)?.day, spent, reserved, place, inAuction: r.length, views, statusInfo: CAMPAIGN_STATUS[c.status] || CAMPAIGN_STATUS.finished, problems: days.filter((d) => d.status === 'refunded') };
  });
}

export const moneySum = (storeId) => db.prepare('SELECT SUM(amount) AS s FROM store_ad_money WHERE store_id = ?').get(storeId).s || 0;
export const moneyRows = (storeId, a, b) => db.prepare('SELECT * FROM store_ad_money WHERE store_id = ? AND created_at >= ? AND created_at < ? ORDER BY id DESC LIMIT 300').all(storeId, a, b);
