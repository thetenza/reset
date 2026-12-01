// Финансовый журнал площадки (ТЗ 14.17.16–14.17.18): двойная запись, холды по заказам, заморозка в споре.
// Пока платёжки нет, деньги демо. Журнал строится из рабочих таблиц (orders, store_ledger, store_refunds,
// store_payouts, store_ad_money) и пишет каждую операцию один раз (ключ идемпотентности). Когда появится шлюз,
// оплату и выплаты подтверждает он, а проводки остаются те же.
import { db, now, tx, orderNo } from './db.js';

db.exec(`
CREATE TABLE IF NOT EXISTS ledger_tx (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,          -- ключ идемпотентности: одна операция — одна запись
  kind TEXT NOT NULL,
  corr TEXT,                         -- цепочка: заказ или заявка на вывод
  store_id TEXT, order_id TEXT, user_id TEXT,
  amount REAL NOT NULL,
  memo TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_tx_time ON ledger_tx(created_at);
CREATE INDEX IF NOT EXISTS ledger_tx_store ON ledger_tx(store_id, created_at);
CREATE INDEX IF NOT EXISTS ledger_tx_user ON ledger_tx(user_id, created_at);
CREATE INDEX IF NOT EXISTS ledger_tx_order ON ledger_tx(order_id);
CREATE TABLE IF NOT EXISTS ledger_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_id INTEGER NOT NULL REFERENCES ledger_tx(id),
  account TEXT NOT NULL,
  store_id TEXT,
  dr REAL NOT NULL DEFAULT 0,
  cr REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ledger_entries_tx ON ledger_entries(tx_id);
CREATE INDEX IF NOT EXISTS ledger_entries_acc ON ledger_entries(account, store_id);
-- Где сейчас лежат деньги продавца по заказу (холд)
CREATE TABLE IF NOT EXISTS ledger_holds (
  order_id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  bucket TEXT NOT NULL,              -- seller_pending | seller_frozen | seller_available
  amount REAL NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  changed_at INTEGER NOT NULL
);
`);

const r2 = (n) => Math.round(n * 100) / 100;
const NEVER = 8.64e15;
const parse = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };
const ts = (iso) => (iso ? Date.parse(iso) : null);
const PAY_M = { card: 'Карта', sbp: 'СБП', usdt: 'USDT' };

// План счетов (14.17.16), простыми словами
export const ACCOUNTS = {
  buyer_in: { label: 'Оплаты покупателей', short: 'Покупатель', hint: 'Сколько заплатили покупатели за вычетом отправленных им возвратов.', outside: true },
  seller_pending: { label: 'Продавцы · ждут зачисления', short: 'Продавец: ждёт', hint: 'Заказ не выдан или идёт холд 48 ч.', seller: true },
  seller_frozen: { label: 'Продавцы · заморожено', short: 'Продавец: заморожено', hint: 'Заказы в споре или на возврате.', seller: true },
  seller_available: { label: 'Продавцы · баланс', short: 'Продавец: баланс', hint: 'Можно вывести или потратить на рекламу.', seller: true },
  seller_payout: { label: 'Продавцы · на выводе', short: 'Продавец: вывод', hint: 'Заявка создана, ждёт выплаты.', seller: true },
  platform_fee: { label: 'Комиссия RESET', short: 'Комиссия RESET', hint: 'Доход площадки с продаж.' },
  platform_ads: { label: 'Доход от рекламы', short: 'Реклама RESET', hint: 'Списания за продвижение товаров.' },
  refunds: { label: 'Возвраты к отправке', short: 'Возвраты', hint: 'Оформленные возвраты, которые ещё не отправили покупателю.' },
  provider: { label: 'Платёжный шлюз', short: 'Шлюз', hint: 'Сколько ушло продавцам выплатами за вычетом пополнений.', outside: true },
};
export const KINDS = {
  payment: 'Оплата заказа', release: 'Холд закончился, зачислено', freeze: 'Заморожено: спор', unfreeze: 'Спор закрыт, разморожено',
  refund: 'Возврат покупателю', refund_sent: 'Возврат отправлен', payout_req: 'Заявка на вывод', payout_paid: 'Вывод выполнен',
  payout_back: 'Вывод отклонён', ad_charge: 'Оплата рекламы', ad_refund: 'Возврат за рекламу', topup: 'Пополнение баланса',
};

const insTx = db.prepare('INSERT OR IGNORE INTO ledger_tx (key, kind, corr, store_id, order_id, user_id, amount, memo, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
const insEn = db.prepare('INSERT INTO ledger_entries (tx_id, account, store_id, dr, cr) VALUES (?,?,?,?,?)');
const has = db.prepare('SELECT 1 FROM ledger_tx WHERE key = ?');
// Проводка: lines = [[со счёта, на счёт, сумма]]; у каждой строки дебет и кредит равны (14.17.17 п. 7)
function post(key, kind, m, lines) {
  lines = lines.filter((l) => r2(l[2]) > 0);
  if (!lines.length || has.get(key)) return false;
  const amount = r2(lines.reduce((s, l) => s + l[2], 0));
  const r = insTx.run(key, kind, m.corr ?? m.order_id ?? null, m.store_id ?? null, m.order_id ?? null, m.user_id ?? null, amount, m.memo ?? null, m.at ?? now());
  if (!r.changes) return false;
  const id = Number(r.lastInsertRowid);
  const sid = (acc) => (ACCOUNTS[acc]?.seller ? m.store_id : null);
  for (const [from, to, sum] of lines) { insEn.run(id, from, sid(from), r2(sum), 0); insEn.run(id, to, sid(to), 0, r2(sum)); }
  return true;
}

const holdOf = db.prepare('SELECT * FROM ledger_holds WHERE order_id = ?');
function move(o, h, to, kind, at, memo) {
  if (h.bucket === to) return;
  const seq = h.seq + 1;
  if (h.amount > 0) post(`move:${o.id}:${seq}`, kind, { store_id: o.store_id, order_id: o.id, user_id: o.user_id, at, memo }, [[h.bucket, to, h.amount]]);
  db.prepare('UPDATE ledger_holds SET bucket = ?, seq = ?, changed_at = ? WHERE order_id = ?').run(to, seq, at, o.id);
  Object.assign(h, { bucket: to, seq, changed_at: at });
}

// Решение Arthur (01.12): товары 3%, услуги (прокачка и т.п.) 10%. Один раз ставим 10% подкатегориям-услугам,
// дальше комиссию меняют в админке (Категории). Полную сетку по категориям Arthur пришлёт.
const SERVICE_SLUGS = ['gta-boost', 'gta-money']; // деньги GTA Online — тоже услуга (Arthur 01.12, 5-й разбор)
db.exec('CREATE TABLE IF NOT EXISTS ledger_marks (name TEXT PRIMARY KEY, at INTEGER NOT NULL)');
function marks() {
  if (db.prepare("SELECT 1 FROM ledger_marks WHERE name = 'fee_services_v1'").get()) return;
  const cols = db.prepare('PRAGMA table_info(categories)').all().map((c) => c.name);
  if (!cols.includes('fee_pct')) return;
  const n = db.prepare(`UPDATE categories SET fee_pct = 10 WHERE fee_pct IS NULL AND slug IN (${SERVICE_SLUGS.map(() => '?').join(',')})`).run(...SERVICE_SLUGS).changes;
  if (n || db.prepare('SELECT COUNT(*) AS n FROM categories').get().n) db.prepare("INSERT INTO ledger_marks (name, at) VALUES ('fee_services_v1', ?)").run(now());
}
// v2: «Деньги GTA Online» — услуга, 10% (там, где комиссию ещё не меняли в админке)
function marks2() {
  if (db.prepare("SELECT 1 FROM ledger_marks WHERE name = 'fee_services_v2'").get()) return;
  if (!db.prepare('PRAGMA table_info(categories)').all().some((c) => c.name === 'fee_pct')) return;
  db.prepare("UPDATE categories SET fee_pct = 10 WHERE fee_pct IS NULL AND slug = 'gta-money'").run();
  if (db.prepare('SELECT COUNT(*) AS n FROM categories').get().n) db.prepare("INSERT INTO ledger_marks (name, at) VALUES ('fee_services_v2', ?)").run(now());
}
try { marks(); marks2(); } catch {}
export const initFees = () => { try { marks(); marks2(); } catch {} };

// Сверка журнала с рабочими таблицами. Безопасно запускать сколько угодно раз.
export function sync() {
  const t = now();
  try { marks(); marks2(); } catch {}
  tx(() => {
    // 1. Оплаты: покупатель → продавец (ждёт) + комиссия площадки
    const fresh = db.prepare(`SELECT o.*, l.amount AS sale FROM orders o JOIN store_ledger l ON l.order_id = o.id AND l.kind = 'sale'
      WHERE o.store_id IS NOT NULL AND o.paid_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ledger_holds h WHERE h.order_id = o.id)`).all();
    for (const o of fresh) {
      const pct = parse(o.raw).snapshot?.fee_pct ?? 0;
      const net = r2(o.amount * (1 - pct / 100)); const fee = r2(o.amount - net);
      const at = ts(o.paid_at) || o.created_at;
      post(`pay:${o.id}`, 'payment', { store_id: o.store_id, order_id: o.id, user_id: o.user_id, at, memo: `Комиссия ${pct}%` },
        [['buyer_in', 'seller_pending', net], ['buyer_in', 'platform_fee', fee]]);
      db.prepare('INSERT OR IGNORE INTO ledger_holds (order_id, store_id, bucket, amount, seq, changed_at) VALUES (?,?,?,?,0,?)').run(o.id, o.store_id, 'seller_pending', net, at);
    }
    // 2. Возвраты: из суммы к зачислению (там, где она сейчас) или с баланса; комиссия возвращается тоже
    const refs = db.prepare(`SELECT r.*, o.user_id, o.refund_amount, o.amount AS total FROM store_refunds r JOIN orders o ON o.id = r.order_id
      WHERE NOT EXISTS (SELECT 1 FROM ledger_tx x WHERE x.key = 'refund:' || r.id)`).all();
    for (const r of refs) {
      const net = r2(-r.amount); const fee = r2(Math.max(0, (r.refund_amount ?? net) - net));
      const h = holdOf.get(r.order_id);
      const from = r.from_pending && h ? h.bucket : 'seller_available';
      post(`refund:${r.id}`, 'refund', { store_id: r.store_id, order_id: r.order_id, user_id: r.user_id, at: r.created_at, memo: r.note },
        [[from, 'refunds', net], ['platform_fee', 'refunds', fee]]);
      if (r.from_pending && h) db.prepare('UPDATE ledger_holds SET amount = ? WHERE order_id = ?').run(r2(Math.max(0, h.amount - net)), h.order_id);
    }
    const sent = db.prepare(`SELECT id, store_id, user_id, refund_amount, refund_sent_at FROM orders WHERE refund_sent_at IS NOT NULL AND store_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM ledger_tx x WHERE x.key = 'refsent:' || orders.id)`).all();
    for (const o of sent) post(`refsent:${o.id}`, 'refund_sent', { store_id: o.store_id, order_id: o.id, user_id: o.user_id, at: o.refund_sent_at, memo: 'Отправлено покупателю тем же способом оплаты' }, [['refunds', 'buyer_in', o.refund_amount]]);
    // 3. Холды: ждёт → заморожено (спор) → разморожено → зачислено по исходному сроку (K.6)
    const open = db.prepare(`SELECT h.*, o.status, o.user_id, l.available_at, d.created_at AS disputed_at FROM ledger_holds h JOIN orders o ON o.id = h.order_id
      LEFT JOIN store_ledger l ON l.order_id = h.order_id AND l.kind = 'sale' LEFT JOIN order_disputes d ON d.order_id = h.order_id
      WHERE h.bucket IN ('seller_pending','seller_frozen')`).all();
    for (const x of open) {
      const o = { id: x.order_id, store_id: x.store_id, user_id: x.user_id };
      const frozen = ['dispute', 'refunding'].includes(x.status);
      const due = x.available_at != null && x.available_at <= t;
      if (frozen) move(o, x, 'seller_frozen', 'freeze', x.disputed_at || t, 'До решения поддержки');
      else if (x.bucket === 'seller_frozen') move(o, x, due ? 'seller_available' : 'seller_pending', 'unfreeze', t, due ? 'Срок холда уже прошёл, деньги на балансе' : 'Холд продолжается по исходному сроку');
      else if (due) move(o, x, 'seller_available', 'release', Math.min(t, x.available_at), 'Холд 48 ч после выдачи закончился');
    }
    // 4. Выводы
    for (const p of db.prepare('SELECT * FROM store_payouts').all()) {
      const m = { store_id: p.store_id, corr: p.id, memo: `${PAY_M[p.method] || p.method} •${String(p.details || '').slice(-4)}` };
      post(`payreq:${p.id}`, 'payout_req', { ...m, at: p.created_at }, [['seller_available', 'seller_payout', p.amount]]);
      if (p.status === 'paid') post(`paypaid:${p.id}`, 'payout_paid', { ...m, at: p.processed_at || t }, [['seller_payout', 'provider', p.amount]]);
      if (p.status === 'rejected') post(`payback:${p.id}`, 'payout_back', { ...m, at: p.processed_at || t, memo: p.admin_note || 'Заявка отклонена' }, [['seller_payout', 'seller_available', p.amount]]);
    }
    // 5. Реклама и пополнения
    const ads = db.prepare("SELECT * FROM store_ad_money a WHERE NOT EXISTS (SELECT 1 FROM ledger_tx x WHERE x.key = 'ad:' || a.id)").all();
    for (const a of ads) {
      const m = { store_id: a.store_id, at: a.created_at, memo: a.note };
      if (a.kind === 'topup') post(`ad:${a.id}`, 'topup', m, [['provider', 'seller_available', a.amount]]);
      else if (a.amount < 0) post(`ad:${a.id}`, 'ad_charge', m, [['seller_available', 'platform_ads', -a.amount]]);
      else post(`ad:${a.id}`, 'ad_refund', m, [['platform_ads', 'seller_available', a.amount]]);
    }
  });
}
let last = 0;
export const fresh = () => { if (now() - last > 2000) { last = now(); try { sync(); } catch (e) { console.error('[money] sync:', e.message); } } };
setInterval(fresh, 15_000).unref();

// ---------- Чтение ----------
// Остатки по счетам: кредит − дебет
export function balances(storeId = null) {
  const rows = db.prepare(`SELECT account, ROUND(SUM(cr) - SUM(dr), 2) AS b, ROUND(SUM(dr), 2) AS dr, ROUND(SUM(cr), 2) AS cr FROM ledger_entries
    ${storeId ? 'WHERE store_id = ?' : ''} GROUP BY account`).all(...(storeId ? [storeId] : []));
  const out = Object.fromEntries(Object.keys(ACCOUNTS).map((k) => [k, { b: 0, dr: 0, cr: 0 }]));
  for (const r of rows) out[r.account] = r;
  return out;
}
export const totals = () => db.prepare('SELECT ROUND(SUM(dr), 2) AS dr, ROUND(SUM(cr), 2) AS cr, (SELECT COUNT(*) FROM ledger_tx) AS n FROM ledger_entries').get();
// Долг продавца (14.17.33): если возвраты и реклама увели баланс ниже нуля
export const debtOf = (storeId) => Math.max(0, -r2(balances(storeId).seller_available.b));

export function transactions({ from = 0, to = NEVER, kind = '', store = '', user = '', order = '', q = '', limit = 500 } = {}) {
  const w = ['t.created_at >= ?', 't.created_at <= ?']; const a = [from, to];
  if (KINDS[kind]) { w.push('t.kind = ?'); a.push(kind); }
  if (store) { w.push('t.store_id = ?'); a.push(store); }
  if (user) { w.push('t.user_id = ?'); a.push(user); }
  if (order) { w.push('t.order_id = ?'); a.push(order); }
  let list = db.prepare(`SELECT t.*, s.name AS store_name FROM ledger_tx t LEFT JOIN stores s ON s.id = t.store_id WHERE ${w.join(' AND ')} ORDER BY t.created_at DESC, t.id DESC LIMIT ?`).all(...a, limit);
  const qq = String(q || '').toLowerCase().replace(/^№\s*/, '').trim();
  list = list.map((x) => ({ ...x, no: x.order_id ? orderNo(x.order_id) : null }));
  if (qq) list = list.filter((x) => `${x.no || ''} ${x.store_name || ''} ${x.memo || ''} ${KINDS[x.kind]}`.toLowerCase().includes(qq));
  return list;
}
export function entriesOf(ids) {
  if (!ids.length) return {};
  const rows = db.prepare(`SELECT * FROM ledger_entries WHERE tx_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids);
  const out = {}; for (const e of rows) (out[e.tx_id] ||= []).push(e);
  return out;
}

// Холды: где деньги продавца по каждому заказу и когда освободятся
export const HOLD_STATE = {
  waiting: { label: 'Ждёт выдачи', tone: 'blue', hint: 'Холд начнётся, когда товар выдан' },
  hold: { label: 'Холд', tone: 'orange', hint: '48 ч после выдачи на проверку' },
  frozen: { label: 'Заморожено', tone: 'red', hint: 'Спор или возврат, ждём решения' },
  released: { label: 'Зачислено', tone: 'green', hint: 'На балансе продавца' },
  refunded: { label: 'Возвращено', tone: 'gray', hint: 'Деньги ушли покупателю' },
};
export function holds({ store = '', state = '', q = '', limit = 400 } = {}) {
  const rows = db.prepare(`SELECT h.*, o.amount AS total, o.status, o.paid_at, o.delivered_at, o.refund_amount, o.raw, o.user_id, l.available_at,
      s.name AS store_name, d.created_at AS disputed_at, d.kind AS dkind, d.status AS dstatus, u.email
    FROM ledger_holds h JOIN orders o ON o.id = h.order_id LEFT JOIN store_ledger l ON l.order_id = h.order_id AND l.kind = 'sale'
    LEFT JOIN stores s ON s.id = h.store_id LEFT JOIN order_disputes d ON d.order_id = h.order_id LEFT JOIN users u ON u.id = o.user_id
    ${store ? 'WHERE h.store_id = ?' : ''} ORDER BY COALESCE(o.paid_at, '') DESC LIMIT ?`).all(...(store ? [store, limit] : [limit]));
  let list = rows.map((h) => {
    const raw = parse(h.raw);
    const st = h.bucket === 'seller_frozen' ? 'frozen' : h.bucket === 'seller_available' ? (h.amount > 0 ? 'released' : 'refunded')
      : h.amount <= 0 ? 'refunded' : h.available_at >= NEVER || h.available_at == null ? 'waiting' : 'hold';
    return { ...h, state: st, no: orderNo(h.order_id), title: raw.title || 'Товар', feePct: raw.snapshot?.fee_pct ?? null,
      releaseAt: st === 'hold' ? h.available_at : st === 'frozen' && h.available_at < NEVER ? h.available_at : null };
  });
  if (HOLD_STATE[state]) list = list.filter((h) => h.state === state);
  const qq = String(q || '').toLowerCase().replace(/^№\s*/, '').trim();
  if (qq) list = list.filter((h) => `${h.no} ${h.title} ${h.store_name || ''} ${h.email || ''}`.toLowerCase().includes(qq));
  return list;
}
export function holdSummary(store = '') {
  const s = Object.fromEntries(Object.keys(HOLD_STATE).map((k) => [k, { n: 0, sum: 0 }]));
  for (const h of holds({ store, limit: 100000 })) { s[h.state].n += 1; s[h.state].sum = r2(s[h.state].sum + Math.max(0, h.amount)); }
  return s;
}

// Журнал покупателя: оплаты и возвраты по всем его заказам (и у продавцов, и у магазина RESET)
export function buyerOps(userId) {
  const out = [];
  const rows = db.prepare(`SELECT o.*, s.name AS store_name, d.status AS dstatus FROM orders o LEFT JOIN stores s ON s.id = o.store_id
    LEFT JOIN order_disputes d ON d.order_id = o.id WHERE o.user_id = ? AND o.paid_at IS NOT NULL ORDER BY o.paid_at DESC LIMIT 300`).all(userId);
  for (const o of rows) {
    const raw = parse(o.raw);
    const base = { order_id: o.id, no: orderNo(o.id), title: raw.title || 'Товар', store: o.store_name || raw.store || 'RESET' };
    const back = o.refund_amount ?? (o.refunded ? o.amount : null);
    if (back != null) {
      const at = db.prepare('SELECT created_at FROM store_refunds WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(o.id)?.created_at || Date.parse(o.updated_at) || o.updated_at;
      out.push({ ...base, kind: 'refund', sum: r2(back), created_at: at, sent: Boolean(o.refund_sent_at) || !o.store_id });
    }
    out.push({ ...base, kind: 'payment', sum: r2(-o.amount), created_at: ts(o.paid_at), frozen: o.status === 'dispute' });
  }
  return out.sort((x, y) => y.created_at - x.created_at);
}

// Сверка (14.17.35): баланс продавца в журнале против рабочих таблиц
export function reconcile(balanceOf) {
  return db.prepare('SELECT * FROM stores ORDER BY name').all().map((s) => {
    const b = balances(s.id); const w = balanceOf(s);
    const rows = [['seller_available', w.available], ['seller_pending', w.pending], ['seller_frozen', w.frozen], ['seller_payout', w.inPayout]];
    return { store: s, rows: rows.map(([k, v]) => ({ k, ledger: r2(b[k].b), work: r2(v), ok: Math.abs(r2(b[k].b) - r2(v)) < 0.02 })) };
  });
}
