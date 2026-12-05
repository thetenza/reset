// Реклама продавца (ТЗ блок 9; решения Arthur 30.11): ЗАКРЫТЫЙ аукцион на рекламный день + каскад.
// • Ставка — за товар, за один рекламный день 00:00–24:00 МСК, в подкатегории (L3) или категории (L2) товара.
//   Новые ставки и изменения — только на будущие дни (9.8.2.2). Чужие ставки на будущие дни не видны.
// • Места = вес по убыванию. Вес в категории = ставка в категории + доп. вес из подкатегорий: ставки магазина по убыванию × 10%, 5%, 2,5%… (разбор 9, k=0.1).
//   Вес в подкатегории = ставка в подкатегории. Главная (L0) — по сумме ставок товара за день (режим summed).
// • Равный вес — ротация каждые 20 минут (9.8.2.8).
// • Деньги: при оплате сумма резервируется (списывается с баланса). День не стартовал (товар недоступен в 00:00) —
//   полный возврат. Товар пропал посреди дня по системной причине (закончился, снят модерацией) — при закрытии дня
//   возвращаем часть за часы, когда он не мог показываться; начатый час считается полным (9.13.3).
//   Продавец сам снял товар — за текущий день не возвращаем (9.13.4). Отмена будущих дней — полный возврат (9.13.5).
// • В 00:00 у каждого дня фиксируется снимок: место, вес, коэффициент каскада (15.19.22).
import { db, now, newId } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS ad_days (
  id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id TEXT, store_id TEXT NOT NULL, product_id TEXT NOT NULL,
  category_id TEXT, day TEXT NOT NULL, bid REAL NOT NULL, status TEXT NOT NULL DEFAULT 'paid', reason TEXT)`);
const addCol = (t, c, d) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`); };
addCol('ad_days', 'ctx', "TEXT NOT NULL DEFAULT 'l2'");   // l3 — подкатегория, l2 — категория
addCol('ad_days', 'hours', 'TEXT');                        // 24 символа: 1 — показывался, 0 — системная причина, s — снял продавец
addCol('ad_days', 'place', 'INTEGER');                     // снимок места на старте дня
addCol('ad_days', 'weight', 'REAL');
addCol('ad_days', 'k', 'REAL');
addCol('ad_days', 'refunded', 'REAL');
db.exec('CREATE INDEX IF NOT EXISTS ad_days_day ON ad_days (day, category_id)');
db.exec('CREATE INDEX IF NOT EXISTS ad_days_prod ON ad_days (product_id, ctx, day)');
// Разбор 18: ручной вес от админки («в админке я король») — добавочные очки к весу товара, по желанию до даты
db.exec('CREATE TABLE IF NOT EXISTS ad_boost (product_id TEXT PRIMARY KEY, points REAL NOT NULL, until TEXT, reason TEXT, actor TEXT, created_at INTEGER NOT NULL)');
export const boostOf = (pid) => db.prepare('SELECT * FROM ad_boost WHERE product_id = ?').get(String(pid)) || null;
export function setBoost(pid, points, until, reason, actor) {
  const v = Math.round(Number(points) * 100) / 100;
  if (!v) { db.prepare('DELETE FROM ad_boost WHERE product_id = ?').run(String(pid)); return { ok: true, off: true }; }
  if (!Number.isFinite(v) || v < 0 || v > 1e7) return { ok: false, error: 'Вес — число от 0 до 10 000 000.' };
  db.prepare('INSERT INTO ad_boost (product_id, points, until, reason, actor, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET points = excluded.points, until = excluded.until, reason = excluded.reason, actor = excluded.actor, created_at = excluded.created_at')
    .run(String(pid), v, /^\d{4}-\d{2}-\d{2}$/.test(until || '') ? until : null, reason || null, actor || null, Date.now());
  return { ok: true };
}
const boostsFor = (catId, day) => db.prepare(`SELECT b.product_id, b.points, p.store_id, p.category_id, c.parent_id FROM ad_boost b JOIN store_products p ON p.id = b.product_id LEFT JOIN categories c ON c.id = p.category_id
  WHERE (b.until IS NULL OR b.until >= ?) AND (? IS NULL OR p.category_id = ? OR c.parent_id = ?)`).all(day, catId ?? null, catId ?? null, catId ?? null);
// Движение денег по рекламе и пополнения баланса (минус — оплата, плюс — возврат/пополнение). Входит в баланс продавца.
db.exec(`CREATE TABLE IF NOT EXISTS store_ad_money (
  id INTEGER PRIMARY KEY AUTOINCREMENT, store_id TEXT NOT NULL, campaign_id TEXT, amount REAL NOT NULL, kind TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL)`);
// Шаблоны ставок (9.10.5.6): название, ставка в подкатегории, ставка в категории, сколько дней. Сами ничего не списывают.
db.exec(`CREATE TABLE IF NOT EXISTS ad_templates (
  id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, bid_l3 REAL NOT NULL DEFAULT 0, bid_l2 REAL NOT NULL DEFAULT 0,
  days INTEGER NOT NULL DEFAULT 7, created_at INTEGER NOT NULL)`);
addCol('ad_templates', 'products', 'TEXT'); // разбор 9: шаблон назначается группе товаров (JSON со списком id)
// Настройки рекламы платформы (админка 12.14)
db.exec('CREATE TABLE IF NOT EXISTS ad_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

const DEF = { minBid: 10, maxBid: 100000, k: 0.1, homeSlots: 500, enabled: 1, cascade: 1, home: 1, rotation: 1 }; // разбор 11: тумблеры режимов в админке
export const AD = { ...DEF, daysAhead: 60, rotationMin: 20, stepSmall: 10, stepLarge: 100 };
const loadSettings = () => { for (const r of db.prepare('SELECT * FROM ad_settings').all()) if (r.key in DEF) AD[r.key] = Number(r.value); };
loadSettings();
export function setAd(key, on) {
  if (!['enabled', 'cascade', 'home', 'rotation'].includes(key)) return { ok: false, error: 'Нет такой настройки.' };
  db.prepare('INSERT INTO ad_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, on ? '1' : '0');
  loadSettings(); return { ok: true };
}
export function saveSettings(b) {
  const v = {
    k: Math.min(1, Math.max(0, Number(String(b.k ?? AD.k).replace(',', '.')))),
    minBid: Math.max(1, Math.round(Number(b.minBid ?? AD.minBid))),
    homeSlots: Math.max(0, Math.round(Number(b.homeSlots ?? AD.homeSlots))),
    enabled: b.enabled == null ? AD.enabled : b.enabled === '0' || b.enabled === 0 ? 0 : 1,
  };
  if ([v.k, v.minBid, v.homeSlots].some((x) => !Number.isFinite(x))) return { ok: false, error: 'Проверьте числа.' };
  for (const [k, x] of Object.entries(v)) db.prepare('INSERT INTO ad_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(x));
  loadSettings();
  return { ok: true };
}

const MSK = 3 * 3_600_000;
export const dayKey = (t = Date.now()) => new Date(t + MSK).toISOString().slice(0, 10);
export const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const mskHour = (t = Date.now()) => new Date(t + MSK).getUTCHours();
export const msToNextDay = (t = Date.now()) => Date.parse(`${addDays(dayKey(t), 1)}T00:00:00Z`) - MSK - t;
const round2 = (n) => Math.round(n * 100) / 100;
const ddmm = (k) => k.split('-').reverse().slice(0, 2).join('.');

// Разбор 9 (Arthur 02.12): ставка — бронь. Деньги списываются каждый день в 00:00 МСК перед стартом дня; отмена брони — без возвратов.
export const DAY_STATUS = { paid: 'Запланирован', running: 'Идёт', done: 'Завершён', refunded: 'Не запущен', cancelled: 'Отменён', stopped: 'Остановлен поддержкой' };
let balanceOf = () => Infinity;
export const setBalanceFn = (f) => { balanceOf = f; };

// ---------- Категории: подкатегория (L3) → категория (L2) ----------
const catRow = (id) => (id ? db.prepare('SELECT id, name, parent_id FROM categories WHERE id = ?').get(id) : null);
const parentOf = (id) => catRow(id)?.parent_id || null;
// Где можно продвигать товар: в своей подкатегории и в её категории, либо только в категории (9.7.3)
export function contexts(categoryId) {
  const c = catRow(categoryId);
  if (!c) return [];
  if (c.parent_id) { const p = catRow(c.parent_id); return [{ ctx: 'l3', cat: c.id, name: c.name, full: `${p?.name || ''} / ${c.name}` }, { ctx: 'l2', cat: c.parent_id, name: p?.name || '', full: p?.name || '' }]; }
  return [{ ctx: 'l2', cat: c.id, name: c.name, full: c.name }];
}

// ---------- Доступность товара ----------
// null — может показываться; иначе { why, sys }: sys=true — системная причина (возврат за часы), false — снял продавец
function availability(pid) {
  const p = db.prepare('SELECT p.status, p.mod_status, p.delivery_type, p.link_url, s.status AS store_status FROM store_products p JOIN stores s ON s.id = p.store_id WHERE p.id = ?').get(pid);
  if (!p) return { why: 'Товар удалён', sys: false };
  if (p.store_status !== 'active') return { why: 'Магазин ограничен', sys: true };
  if (p.mod_status === 'blocked') return { why: 'Товар снят модерацией', sys: true };
  if (p.mod_status === 'review') return { why: 'Товар на проверке — рекламу можно поставить после проверки', sys: true }; // разбор 22
  if (p.status !== 'active') return { why: 'Товар снят с продажи', sys: false };
  if (p.delivery_type === 'auto' && !p.link_url && !db.prepare('SELECT 1 FROM store_stock WHERE product_id = ? AND sold_at IS NULL LIMIT 1').get(pid)) return { why: 'Товар закончился на складе', sys: true };
  return null;
}
export const productIssue = (pid) => availability(pid)?.why || null;

const money = (storeId, amount, kind, note) => db.prepare('INSERT INTO store_ad_money (store_id, campaign_id, amount, kind, note, created_at) VALUES (?,?,?,?,?,?)').run(storeId, null, round2(amount), kind, note, now());
const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

// ---------- Ранжирование ----------
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
// Вес товаров в контексте категории catId на день: прямые ставки + каскад из подкатегорий (только для L2)
function weights(catId, day, statuses = ['running']) {
  const rows = db.prepare(`SELECT d.product_id, d.store_id, d.bid, d.ctx, d.category_id, c.parent_id FROM ad_days d LEFT JOIN categories c ON c.id = d.category_id
    WHERE d.day = ? AND d.status IN (${statuses.map(() => '?').join(',')}) AND (d.category_id = ? OR (d.ctx = 'l3' AND c.parent_id = ?))`).all(day, ...statuses, catId, catId);
  const m = new Map();
  const get = (r) => { const w = m.get(r.product_id) || { product_id: r.product_id, store_id: r.store_id, direct: 0, cascade: 0 }; m.set(r.product_id, w); return w; };
  for (const r of rows) if (r.category_id === catId) get(r).direct += r.bid;
  // Ставка в подкатегории даёт в родительской категории небольшой доп. вес (k < 1). Разбор 9: у одного магазина
  // доп. вес убывает — самая большая ставка ×k, следующая ×k/2, потом ×k/4… Так ставка в подкатегории никогда
  // не обгонит такую же ставку прямо в категории, а много мелких ставок не «зальют» родительскую категорию.
  const byStore = new Map();
  for (const r of rows) if (r.category_id !== catId) byStore.set(r.store_id, [...(byStore.get(r.store_id) || []), r]);
  for (const list of byStore.values()) list.sort((a, b) => b.bid - a.bid).forEach((r, i) => { if (!AD.cascade) return; const w = get(r); w.cascade += r.bid * AD.k / 2 ** i; w.coef = (w.coef || 0) + AD.k / 2 ** i; });
  for (const b of boostsFor(catId, day)) { const w = get(b); w.boost = b.points; }
  return [...m.values()].map((w) => ({ ...w, weight: round2(w.direct + w.cascade + (w.boost || 0)) }));
}
const sortRank = (list, t = Date.now()) => {
  const slot = AD.rotation ? Math.floor(t / (AD.rotationMin * 60_000)) : 0;
  return list.sort((a, b) => b.weight - a.weight || hash(`${a.product_id}:${slot}`) - hash(`${b.product_id}:${slot}`));
};
// Рейтинг категории на сегодня (только товары, которые сейчас могут показываться)
export function ranking(catId, day = dayKey()) {
  if (!AD.enabled || !catId) return [];
  return sortRank(weights(catId, day).filter((w) => !availability(w.product_id)));
}
// Товары продавцов, поднятые в категории сегодня — по месту
export const promoted = (catId) => { ensureTick(); return ranking(catId).map((r) => r.product_id); };
// Главная (L0): сумма ставок товара за день по всем контекстам, top-N (9.8.2.6, summed)
export function promotedHome(limit = AD.homeSlots) {
  ensureTick();
  if (!AD.enabled || !AD.home) return [];
  const rows = db.prepare("SELECT product_id, SUM(bid) AS weight FROM ad_days WHERE day = ? AND status = 'running' GROUP BY product_id").all(dayKey());
  for (const b of boostsFor(null, dayKey())) { const r = rows.find((x) => x.product_id === b.product_id); if (r) r.weight += b.points; else rows.push({ product_id: b.product_id, weight: b.points }); }
  return sortRank(rows.filter((r) => !availability(r.product_id))).slice(0, limit).map((r) => r.product_id);
}
// «Ставки в категориях» (9.10.4.7): уже зафиксированный сегодняшний рейтинг, без имён продавцов
export function market(catId, storeId) {
  const r = ranking(catId);
  const title = (id) => db.prepare('SELECT title FROM store_products WHERE id = ?').get(id)?.title || 'Ваш товар';
  // разбор 10: вес продавцу — без рублей: коэффициент из подкатегорий (×1,10…) и индекс, где лидер = 100
  const top = r[0]?.weight || 1;
  return r.map((x, i) => ({ place: i + 1, weight: x.weight, index: Math.max(1, Math.round(x.weight / top * 100)), coef: Math.round((1 + (x.coef || 0)) * 1000) / 1000, cascade: round2(x.cascade), mine: x.store_id === storeId, title: x.store_id === storeId ? title(x.product_id) : null }));
}
// Категории, где есть товары магазина, и их родители — только их показываем в «Местах в категориях» (разбор 9)
export function storeCats(storeId) {
  const ids = new Set();
  for (const r of db.prepare('SELECT DISTINCT category_id FROM store_products WHERE store_id = ? AND category_id IS NOT NULL').all(storeId)) {
    ids.add(r.category_id); const p = parentOf(r.category_id); if (p) ids.add(p);
  }
  return ids;
}

// ---------- Смена рекламных суток и почасовая отметка ----------
let lastTick = ''; let lastHour = -1;
function markHour() {
  const h = mskHour(); const today = dayKey();
  for (const d of db.prepare("SELECT id, product_id, hours FROM ad_days WHERE day = ? AND status = 'running'").all(today)) {
    const a = availability(d.product_id);
    const hrs = (d.hours || '').padEnd(24, '.').split('');
    const v = !a ? '1' : a.sys ? '0' : 's';
    if (hrs[h] !== '1') hrs[h] = v; // начатый час, когда товар показывался, считается полным
    db.prepare('UPDATE ad_days SET hours = ? WHERE id = ?').run(hrs.join(''), d.id);
  }
  lastHour = h;
}
export function tick() {
  const today = dayKey();
  tx(() => {
    // Закрываем прошедшие дни: возврат за часы, когда товар не мог показываться по системной причине
    for (const d of db.prepare("SELECT * FROM ad_days WHERE day < ? AND status = 'running'").all(today)) {
      const off = (d.hours || '').split('').filter((c) => c === '0').length;
      const back = off ? round2((d.bid * off) / 24) : 0;
      db.prepare("UPDATE ad_days SET status = 'done', refunded = ? WHERE id = ?").run(back || null, d.id);
      if (back) money(d.store_id, back, 'ad_refund', `Перерасчёт за ${ddmm(d.day)}: товар не показывался ${off} ч`);
    }
    // Старт дня: списываем ставку за сегодня с баланса. Товар недоступен или денег не хватает — день не начинается, ничего не списано.
    for (const d of db.prepare("SELECT * FROM ad_days WHERE day <= ? AND status = 'paid' ORDER BY store_id, bid DESC").all(today)) {
      const why = d.day < today ? 'День прошёл без запуска' : productIssue(d.product_id) || (balanceOf(d.store_id) + 0.001 < d.bid ? 'Не хватило денег на балансе' : null);
      if (why) { db.prepare("UPDATE ad_days SET status = 'refunded', reason = ? WHERE id = ?").run(why, d.id); continue; }
      const t = db.prepare('SELECT title FROM store_products WHERE id = ?').get(d.product_id)?.title || 'товар';
      money(d.store_id, -d.bid, 'ad', `Реклама за ${ddmm(d.day)}: ${t}`);
      db.prepare("UPDATE ad_days SET status = 'running', k = ? WHERE id = ?").run(AD.k, d.id);
    }
    // Снимок мест на старте дня
    if (lastTick !== today) {
      const cats = db.prepare("SELECT DISTINCT d.category_id AS id, c.parent_id FROM ad_days d LEFT JOIN categories c ON c.id = d.category_id WHERE d.day = ? AND d.status = 'running'").all(today);
      const set = new Set(cats.flatMap((c) => [c.id, c.parent_id]).filter(Boolean));
      for (const cat of set) ranking(cat, today).forEach((r, i) => db.prepare("UPDATE ad_days SET place = ?, weight = ? WHERE day = ? AND product_id = ? AND category_id = ? AND status = 'running'").run(i + 1, r.weight, today, r.product_id, cat));
    }
  });
  lastTick = today;
  markHour();
}
const ensureTick = () => { if (lastTick !== dayKey() || lastHour !== mskHour()) tick(); };
setInterval(() => { try { tick(); } catch (e) { console.error('[ads] tick:', e.message); } }, 60_000).unref?.();

// ---------- Таблица ставок продавца ----------
const parseBid = (v) => { const s = String(v ?? '').trim().replace(',', '.'); if (!s) return 0; const n = Number(s); return Number.isFinite(n) ? Math.round(n) : NaN; };
// Строки: товар × контекст; ячейки: день → { bid, status }
export function plan(store, days = 14, from = null) {
  ensureTick();
  const today = dayKey();
  const start = from && from > today && from <= addDays(today, AD.daysAhead) ? from : addDays(today, 1);
  const dates = [today, ...Array.from({ length: days }, (_, i) => addDays(start, i)).filter((d) => d <= addDays(today, AD.daysAhead))];
  const prods = db.prepare("SELECT id, title, image, category_id, status FROM store_products WHERE store_id = ? AND status != 'archived' ORDER BY status = 'active' DESC, title").all(store.id);
  const cells = db.prepare(`SELECT product_id, ctx, day, bid, status, place FROM ad_days WHERE store_id = ? AND day >= ? AND day <= ? AND status IN ('paid','running','done','refunded')`).all(store.id, today, dates.at(-1));
  const key = (p, c, d) => `${p}|${c}|${d}`;
  const map = new Map(cells.map((c) => [key(c.product_id, c.ctx, c.day), c]));
  const rows = [];
  for (const p of prods) {
    const issue = productIssue(p.id);
    // одна строка на товар: ставка в его подкатегории (она же добавляет вес в категории); старые ставки «в категории» показываем, только если они есть
    for (const [i, c] of contexts(p.category_id).entries()) {
      if (i > 0 && !dates.some((d) => map.get(key(p.id, c.ctx, d)))) continue;
      rows.push({ product: p.id, title: p.title, image: p.image, ctx: c.ctx, cat: c.cat, where: c.full, parent: c.ctx === 'l3' ? c.full.split(' / ')[0] : '', issue,
        cells: Object.fromEntries(dates.map((d) => { const x = map.get(key(p.id, c.ctx, d)); return [d, x ? { bid: x.bid, status: x.status } : null]; })) });
    }
  }
  return { today, start, dates, rows, noCat: prods.filter((p) => !contexts(p.category_id).length).length };
}

// Сохранить изменения таблицы: [{ product, ctx, day, bid }]. bid=0 — снять бронь. Деньги не двигаются: списание — в 00:00 каждого дня.
export function savePlan(store, changes, available) {
  ensureTick();
  if (!AD.enabled) return { ok: false, error: 'Реклама временно выключена.' };
  if (!Array.isArray(changes) || !changes.length) return { ok: false, error: 'Нет изменений.' };
  if (changes.length > 5000) return { ok: false, error: 'Слишком много изменений за раз.' };
  const today = dayKey(); const last = addDays(today, AD.daysAhead);
  const ops = []; const errors = [];
  for (const c of changes) {
    const p = db.prepare('SELECT id, title, category_id FROM store_products WHERE id = ? AND store_id = ?').get(String(c.product || ''), store.id);
    if (!p) { errors.push('Товар не найден.'); continue; }
    const ctx = contexts(p.category_id).find((x) => x.ctx === c.ctx);
    if (!ctx) { errors.push(`«${p.title}»: не удалось определить категорию для рекламы. Проверьте категорию товара.`); continue; }
    const day = String(c.day || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day <= today || day > last) { errors.push(`${day ? ddmm(day) : 'День'}: ставку можно поставить только на будущие дни, с завтрашнего.`); continue; }
    const bid = parseBid(c.bid);
    // разбор 20: ставки вводят в $, минимум 0,12 $ — по курсу это чуть меньше 10 ₽, принимаем с запасом
    if (Number.isNaN(bid) || (bid && (bid < AD.minBid * 0.9 || bid > AD.maxBid))) { errors.push(`Минимальная ставка — ${AD.minBid} ₽ за товар на день.`); continue; }
    const cur = db.prepare("SELECT * FROM ad_days WHERE product_id = ? AND ctx = ? AND day = ? AND status = 'paid'").get(p.id, c.ctx, day);
    if (!cur && !bid) continue;
    if (bid && productIssue(p.id) && !cur) { errors.push(`«${p.title}»: ${productIssue(p.id).toLowerCase()}. Сначала исправьте товар.`); continue; }
    if (cur && cur.bid === bid) continue;
    ops.push({ p, ctx, day, bid, cur, diff: bid - (cur?.bid || 0) });
  }
  if (errors.length) return { ok: false, error: [...new Set(errors)].slice(0, 3).join(' ') };
  if (!ops.length) return { ok: false, error: 'Нет изменений.' };
  const extra = round2(ops.reduce((n, o) => n + o.diff, 0));
  tx(() => {
    for (const o of ops) {
      if (!o.cur) db.prepare("INSERT INTO ad_days (campaign_id, store_id, product_id, category_id, ctx, day, bid) VALUES ('',?,?,?,?,?,?)").run(store.id, o.p.id, o.ctx.cat, o.ctx.ctx, o.day, o.bid);
      else if (!o.bid) db.prepare("UPDATE ad_days SET status = 'cancelled', reason = 'Отменён продавцом' WHERE id = ?").run(o.cur.id);
      else db.prepare('UPDATE ad_days SET bid = ?, category_id = ? WHERE id = ?').run(o.bid, o.ctx.cat, o.cur.id);
    }
  });
  return { ok: true, extra, count: ops.length };
}

// Снять бронь со всех будущих дней строки (товар × контекст)
export function cancelFuture(store, productId, ctx) {
  const days = db.prepare("SELECT * FROM ad_days WHERE store_id = ? AND product_id = ? AND ctx = ? AND status = 'paid' AND day > ?").all(store.id, String(productId), String(ctx), dayKey());
  if (!days.length) return { ok: false, error: 'Запланированных дней нет.' };
  return savePlan(store, days.map((d) => ({ product: d.product_id, ctx: d.ctx, day: d.day, bid: 0 })), Infinity);
}

// ---------- Список «Мои рекламы»: строка = товар × контекст ----------
export function list(store) {
  ensureTick();
  const today = dayKey(); const t1 = addDays(today, 1); const t2 = addDays(today, 2);
  const rows = db.prepare(`SELECT d.product_id, d.ctx, d.category_id, p.title, p.image, p.slug, MIN(d.day) AS first, MAX(d.day) AS last FROM ad_days d LEFT JOIN store_products p ON p.id = d.product_id
    WHERE d.store_id = ? GROUP BY d.product_id, d.ctx ORDER BY MAX(d.day) DESC LIMIT 300`).all(store.id);
  return rows.map((r) => {
    const days = db.prepare('SELECT day, bid, status, reason, place, refunded FROM ad_days WHERE store_id = ? AND product_id = ? AND ctx = ? ORDER BY day').all(store.id, r.product_id, r.ctx);
    const at = (d) => days.find((x) => x.day === d && ['paid', 'running', 'done'].includes(x.status));
    const running = at(today)?.status === 'running';
    const future = days.filter((d) => d.status === 'paid' && d.day > today);
    let place = 0;
    if (running) { const rk = ranking(r.category_id); place = rk.findIndex((x) => x.product_id === r.product_id) + 1; }
    const status = running ? { label: 'Активна', tone: 'green' } : future.length ? { label: 'Запланирована', tone: 'blue' } : { label: 'Завершена', tone: 'gray' };
    const spent = days.filter((d) => ['running', 'done'].includes(d.status)).reduce((n, d) => n + d.bid - (d.refunded || 0), 0);
    return { ...r, where: contexts(db.prepare('SELECT category_id FROM store_products WHERE id = ?').get(r.product_id)?.category_id).find((c) => c.ctx === r.ctx)?.full || '—',
      today: at(today), t1: at(t1), t2: at(t2), place, running, status, futureDays: future.length, reserved: future.reduce((n, d) => n + d.bid, 0), spent: round2(spent),
      problems: days.filter((d) => d.status === 'refunded').slice(-5), issue: productIssue(r.product_id) };
  });
}

// Сводка вверху: запланировано на завтра и статус запуска
export function summary(store) {
  ensureTick();
  const t1 = addDays(dayKey(), 1);
  const rows = db.prepare("SELECT product_id, bid FROM ad_days WHERE store_id = ? AND day = ? AND status = 'paid'").all(store.id, t1);
  const bad = [...new Set(rows.filter((r) => productIssue(r.product_id)).map((r) => r.product_id))];
  const active = db.prepare("SELECT COUNT(DISTINCT product_id) AS n FROM ad_days WHERE store_id = ? AND day = ? AND status = 'running'").get(store.id, dayKey()).n;
  return { tomorrow: round2(rows.reduce((n, r) => n + r.bid, 0)), tomorrowCount: new Set(rows.map((r) => r.product_id)).size, bad: bad.length, active, msLeft: msToNextDay() };
}

// График: расход и просмотры рекламируемых товаров по дням (последние n дней)
export function daily(store, n = 14) {
  const today = dayKey();
  return Array.from({ length: n }, (_, i) => addDays(today, i - n + 1)).map((day) => {
    const rows = db.prepare("SELECT product_id, bid, refunded FROM ad_days WHERE store_id = ? AND day = ? AND status IN ('running','done')").all(store.id, day);
    const t = Date.parse(`${day}T00:00:00Z`) - MSK;
    const ids = [...new Set(rows.map((r) => r.product_id))];
    const views = ids.reduce((v, id) => v + (db.prepare('SELECT views FROM store_product_stats WHERE product_id = ? AND day = ?').get(id, t)?.views || 0), 0);
    return { t, spent: round2(rows.reduce((x, r) => x + r.bid - (r.refunded || 0), 0)), views };
  });
}

// ---------- Шаблоны ставок ----------
export const templates = (store) => db.prepare('SELECT * FROM ad_templates WHERE store_id = ? ORDER BY created_at').all(store.id)
  .map((t) => ({ ...t, products: (() => { try { return JSON.parse(t.products || '[]'); } catch { return []; } })() }));
export function saveTemplate(store, b, id = null) {
  const name = String(b.name || '').trim().slice(0, 60);
  const l3 = parseBid(b.bid_l3); const l2 = parseBid(b.bid_l2); const days = Math.round(Number(b.days));
  if (!name) return { ok: false, error: 'Назовите шаблон.' };
  if ([l3, l2].some((x) => Number.isNaN(x) || (x && (x < AD.minBid || x > AD.maxBid)))) return { ok: false, error: `Ставка — от ${AD.minBid} ₽ или пусто.` };
  if (!l3 && !l2) return { ok: false, error: 'Укажите хотя бы одну ставку.' };
  if (!(days >= 1 && days <= AD.daysAhead)) return { ok: false, error: `Дней — от 1 до ${AD.daysAhead}.` };
  const own = new Set(db.prepare('SELECT id FROM store_products WHERE store_id = ?').all(store.id).map((r) => r.id));
  const prods = JSON.stringify([...new Set([].concat(b.products ?? []).map(String))].filter((x) => own.has(x)).slice(0, 1000));
  if (id) {
    const r = db.prepare('UPDATE ad_templates SET name = ?, bid_l3 = ?, bid_l2 = ?, days = ?, products = ? WHERE id = ? AND store_id = ?').run(name, l3, l2, days, prods, String(id), store.id);
    return r.changes ? { ok: true } : { ok: false, error: 'Шаблон не найден.' };
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM ad_templates WHERE store_id = ?').get(store.id).n >= 50) return { ok: false, error: 'Не больше 50 шаблонов.' };
  db.prepare('INSERT INTO ad_templates (id, store_id, name, bid_l3, bid_l2, days, products, created_at) VALUES (?,?,?,?,?,?,?,?)').run(newId('adt'), store.id, name, l3, l2, days, prods, now());
  return { ok: true };
}
export const deleteTemplate = (store, id) => db.prepare('DELETE FROM ad_templates WHERE id = ? AND store_id = ?').run(String(id), store.id).changes > 0;
export function duplicateTemplate(store, id) {
  const t = db.prepare('SELECT * FROM ad_templates WHERE id = ? AND store_id = ?').get(String(id), store.id);
  return t ? saveTemplate(store, { ...t, name: `${t.name} (копия)`.slice(0, 60) }) : { ok: false, error: 'Шаблон не найден.' };
}

// ---------- Пополнение баланса (8.10, 8.12) ----------
export const TOPUP = { min: 100, max: 500000 };
export function topup(store, amountRaw, allowed) {
  const amount = Math.round(Number(String(amountRaw || '').replace(',', '.').replace(/\s/g, '')) * 100) / 100;
  if (!(amount >= TOPUP.min) || amount > TOPUP.max) return { ok: false, error: `Сумма пополнения — от ${TOPUP.min} до ${TOPUP.max.toLocaleString('ru-RU')} ₽.` };
  if (!allowed) return { ok: false, error: 'Оплата пополнения подключается. Скоро можно будет пополнить картой.' };
  money(store.id, amount, 'topup', 'Пополнение баланса');
  return { ok: true, amount };
}

// ---------- Админка ----------
export function adminList() {
  ensureTick();
  const today = dayKey();
  return db.prepare(`SELECT d.product_id, d.ctx, d.category_id, d.store_id, s.name AS store, p.title, c.name AS cat, c.slug AS cslug, c.parent_id,
      SUM(CASE WHEN d.day = ? AND d.status = 'running' THEN d.bid ELSE 0 END) AS today_bid,
      SUM(CASE WHEN d.day > ? AND d.status = 'paid' THEN d.bid ELSE 0 END) AS reserved, SUM(CASE WHEN d.status = 'paid' THEN 1 ELSE 0 END) AS plan_days, MAX(d.day) AS last
    FROM ad_days d LEFT JOIN stores s ON s.id = d.store_id LEFT JOIN store_products p ON p.id = d.product_id LEFT JOIN categories c ON c.id = d.category_id
    WHERE d.day >= ? AND d.status IN ('paid','running') GROUP BY d.product_id, d.ctx ORDER BY (today_bid > 0) DESC, today_bid DESC, reserved DESC`).all(today, today, today);
}
// Ручная остановка поддержкой (разбор 16). Будущие дни ещё не оплачены (деньги списываются в 00:00), поэтому просто
// снимаются; сегодняшний день уже списан — за него возврат. Остановленное попадает в «Остановленные» (status 'stopped'),
// откуда его можно вернуть. Отмена самим продавцом — status 'cancelled', в админке не показывается.
export function adminStop(productId, ctx, reason, only = null) {
  const today = dayKey();
  let days = db.prepare("SELECT * FROM ad_days WHERE product_id = ? AND ctx = ? AND ((status = 'paid' AND day >= ?) OR (status = 'running' AND day = ?))").all(String(productId), String(ctx), today, today);
  if (only) days = days.filter((d) => only.includes(d.day));
  if (!days.length) return { ok: false, error: 'Нечего останавливать.' };
  const why = String(reason || '').trim().slice(0, 300) || 'Остановлено поддержкой';
  tx(() => {
    for (const d of days) {
      db.prepare("UPDATE ad_days SET status = 'stopped', reason = ? WHERE id = ?").run(why, d.id);
      if (d.status === 'running') money(d.store_id, d.bid, 'ad_refund', `Возврат за ${ddmm(d.day)}: ${why}`);
    }
  });
  return { ok: true, count: days.length };
}
// «Остановленные»: строки товар × место, у которых остались остановленные сегодняшние или будущие дни
export function adminStopped() {
  return db.prepare(`SELECT d.product_id, d.ctx, d.category_id, d.store_id, s.name AS store, p.title, c.name AS cat, c.slug AS cslug, MIN(d.day) AS first, MAX(d.day) AS last,
      COUNT(*) AS days, SUM(d.bid) AS sum, MAX(d.reason) AS reason
    FROM ad_days d LEFT JOIN stores s ON s.id = d.store_id LEFT JOIN store_products p ON p.id = d.product_id LEFT JOIN categories c ON c.id = d.category_id
    WHERE d.status = 'stopped' AND d.day >= ? GROUP BY d.product_id, d.ctx ORDER BY first, store`).all(dayKey());
}
// Вернуть остановленное: будущие дни снова «Запланирован»; сегодняшний день — снова идёт, если на балансе хватает денег
export function adminResume(productId, ctx, only = null) {
  const today = dayKey();
  let days = db.prepare("SELECT * FROM ad_days WHERE product_id = ? AND ctx = ? AND status = 'stopped' AND day >= ?").all(String(productId), String(ctx), today);
  if (only) days = days.filter((d) => only.includes(d.day));
  if (!days.length) return { ok: false, error: 'Нечего возвращать.' };
  let skipped = 0;
  tx(() => {
    for (const d of days) {
      if (d.day > today) { db.prepare("UPDATE ad_days SET status = 'paid', reason = NULL WHERE id = ?").run(d.id); continue; }
      if (balanceOf(d.store_id) + 0.001 < d.bid) { skipped += 1; continue; }
      money(d.store_id, -d.bid, 'ad', `Реклама за ${ddmm(d.day)}: возобновлена поддержкой`);
      db.prepare("UPDATE ad_days SET status = 'running', reason = NULL WHERE id = ?").run(d.id);
    }
  });
  return { ok: true, count: days.length - skipped, skipped };
}
// Дни рекламы товара (и места) для окон «Остановить»/«Вернуть» и карточек товара/магазина в админке
export function adminDaysOf(productId, ctx = null, statuses = ['paid', 'running']) {
  return db.prepare(`SELECT d.*, c.name AS cat, c.slug AS cslug FROM ad_days d LEFT JOIN categories c ON c.id = d.category_id WHERE d.product_id = ? ${ctx ? 'AND d.ctx = ?' : ''} AND d.day >= ? AND d.status IN (${statuses.map(() => '?').join(',')}) ORDER BY d.day, d.ctx`)
    .all(...[String(productId), ...(ctx ? [String(ctx)] : []), dayKey(), ...statuses]);
}
// История рекламы товара или магазина для карточек в админке (последние 60 дней + будущее)
export function adminHistory({ productId, storeId }) {
  const from = addDays(dayKey(), -60);
  return db.prepare(`SELECT d.*, p.title, c.name AS cat, c.slug AS cslug FROM ad_days d LEFT JOIN store_products p ON p.id = d.product_id LEFT JOIN categories c ON c.id = d.category_id
    WHERE ${productId ? 'd.product_id = ?' : 'd.store_id = ?'} AND d.day >= ? AND d.status IN ('paid','running','done','stopped') ORDER BY d.day DESC, d.bid DESC`).all(String(productId || storeId), from);
}
// Ставки на день для админки: все товары с местами (сегодня — идёт, будущее — запланировано, прошлое — как было)
export function adminDay(day) {
  return db.prepare(`SELECT d.product_id, d.ctx, d.category_id, d.store_id, d.bid, d.status, d.place, d.refunded, s.name AS store, p.title, c.name AS cat, c.slug AS cslug, c.parent_id
    FROM ad_days d LEFT JOIN stores s ON s.id = d.store_id LEFT JOIN store_products p ON p.id = d.product_id LEFT JOIN categories c ON c.id = d.category_id
    WHERE d.day = ? AND d.status IN ('paid','running','done')`).all(String(day));
}

export const moneySum = (storeId) => db.prepare('SELECT SUM(amount) AS s FROM store_ad_money WHERE store_id = ?').get(storeId).s || 0;
export const moneyRows = (storeId, a, b) => db.prepare('SELECT * FROM store_ad_money WHERE store_id = ? AND created_at >= ? AND created_at < ? ORDER BY id DESC LIMIT 300').all(storeId, a, b);

// Разбор 13 (Arthur): «Лучшее предложение» меняется при каждом открытии страницы — шанс товара пропорционален его весу
// (ставка 100 против 10 — в 10 раз чаще; 100 против 99 — почти поровну). allowed — только товары текущего типа/платформы.
export function leaderPick(catId, allowed = () => true, rnd = Math.random) {
  const r = ranking(catId).filter((x) => x.weight > 0 && allowed(x.product_id));
  const total = r.reduce((n, x) => n + x.weight, 0);
  if (!total) return null;
  let t = rnd() * total;
  for (const x of r) { t -= x.weight; if (t <= 0) return x.product_id; }
  return r[r.length - 1].product_id;
}
export const storeBalance = (id) => balanceOf(id);
