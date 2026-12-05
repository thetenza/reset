// Админка RESET (ТЗ блок 12): роутер, доступ, счётчики меню, дашборд, пользователи, продавцы.
import express from 'express';
import { db, now, orderNo, tx } from '../db.js';
import { html } from '../html.js';
import * as S from '../seller.js';
import { lineChart as S_line, pieChart as S_pie, calPicker } from '../seller-views.js';
import { messagePage } from '../views.js';
import { banEmail } from '../auth.js';
import * as SETTINGS from '../settings.js';
import * as AC from './core.js';
import { adsCard } from './ads-ui.js';
import { curStore } from '../seller-ui.js';
import { curSwitch, shell, pageHead, A, I, rub, fmtDT, fmtD, pill, copyId, empty, qs, pager, sortTh, tabs, kv, modalTpl, reasonField, staffChip, flash, tip, thumb, bars, dropdownLinks } from './ui.js';

export const adminV2 = express.Router();
export const form = express.urlencoded({ extended: false, limit: '200kb' });
// Разбор 28: ответы поддержки с фото (до 5 шт., уже уменьшенные в браузере)
export const formBig = express.urlencoded({ extended: false, limit: '12mb' });
export const json = express.json({ limit: '12mb' });

adminV2.use((req, res, next) => {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (!req.user.isAdmin) return res.status(403).send(String(messagePage({ user: req.user, categories: req.cats, title: 'Нет доступа к админке', text: `Вы вошли как ${req.user.email}. Админка открывается только почтам из настройки ADMIN_EMAILS и сотрудникам из раздела «Команда». Проверьте, что почта в Render совпадает с этой.` })));
  // Разбор 18: валюта админки (₽ / $ / €) — все суммы пересчитываются на экране, хранятся как раньше
  const cur = ['RUB', 'USD', 'EUR'].includes(req.cookies?.ad_cur) ? req.cookies.ad_cur : 'RUB';
  curStore.run({ cur, bal: cur }, next);
});
adminV2.get('/cur', (req, res) => {
  const c = ['RUB', 'USD', 'EUR'].includes(req.query.c) ? req.query.c : 'RUB';
  res.cookie('ad_cur', c, { maxAge: 365 * 86400_000, sameSite: 'lax', httpOnly: true, secure: req.secure });
  const b = String(req.query.back || ''); res.redirect(/^\/admin(\/|\?|$)/.test(b) ? b : '/admin');
});

// ---------- Общие помощники для всех разделов ----------
export const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
export function menuCounts() {
  const n = (sql, ...a) => db.prepare(sql).get(...a).n || 0;
  const supportWaiting = n(`SELECT COUNT(*) AS n FROM tickets t WHERE t.status = 'new' AND NOT EXISTS (SELECT 1 FROM admin_cases c WHERE c.ref = 'ticket:' || t.id AND c.done_at IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM order_disputes d WHERE d.ticket_id = t.id)`)
    + n(`SELECT COUNT(*) AS n FROM (SELECT store_id, MAX(id) AS last FROM store_support GROUP BY store_id) x JOIN store_support m ON m.id = x.last WHERE m.sender = 'seller'`);
  return {
    bugs: SETTINGS.setting('admin_bug_badge') === false ? 0 : n("SELECT COUNT(*) AS n FROM bug_reports WHERE status = 'new'"),
    support: supportWaiting,
    disputes: n("SELECT COUNT(*) AS n FROM order_disputes WHERE status = 'open'"),
    load: (() => { try { return n('SELECT COUNT(*) AS n FROM load_alerts WHERE created_at > ?', Date.now() - 3_600_000); } catch { return 0; } })(),
    refunds: n('SELECT COUNT(*) AS n FROM orders WHERE refund_amount IS NOT NULL AND refund_sent_at IS NULL AND store_id IS NOT NULL'),
    moderation: n(`SELECT COUNT(*) AS n FROM store_products WHERE status IN ('active','paused') AND (mod_status = 'review' OR (mod_status IS NULL AND (mod_checked_at IS NULL OR updated_at > mod_checked_at)))`),
    finance: n("SELECT COUNT(*) AS n FROM store_payouts WHERE status = 'pending'"),
  };
}
export const send = (req, res, opts) => res.send(String(shell(req, { ...opts, counts: menuCounts(), body: html`${flash(flashOf(req))}${opts.body}` })));
const FLASH = { saved: 'Сохранено', blocked: 'Заблокировано', unblocked: 'Разблокировано', sessions: 'Все сессии завершены', refund: 'Возврат оформлен', sent: 'Отправлено',
  done: 'Отмечено как решённое', reopened: 'Обращение снова открыто', approved: 'Товар одобрен', rejected: 'Товар снят с продажи', hidden: 'Скрыто', shown: 'Возвращено',
  deleted: 'Удалено', added: 'Добавлено', imported: 'Импорт выполнен', stopped: 'Реклама остановлена', note: 'Заметка сохранена', moved: 'Товары перенесены', resumed: 'Реклама возвращена', reopenedDispute: 'Спор снова открыт', disputeOpened: 'Спор открыт', boost: 'Ручной вес сохранён' };
export const flashOf = (req) => (req.query.err ? { ok: false, text: str(req.query.err, 300) } : FLASH[req.query.ok] ? { ok: true, text: FLASH[req.query.ok] } : null);
export const back = (res, url, ok, err) => { const u = new URL(url, 'http://x'); if (err) u.searchParams.set('err', err); else if (ok) u.searchParams.set('ok', ok); res.redirect(u.pathname + u.search + u.hash); };
export function paginate(list, q, sizes = [20, 50, 100]) {
  const size = sizes.includes(Number(q.size)) ? Number(q.size) : sizes[0];
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(pages, Math.max(1, Number(q.page) || 1));
  return { list: list.slice((page - 1) * size, page * size), total: list.length, page, pages, size };
}
export const params = (q, keys) => Object.fromEntries(keys.map((k) => [k, typeof q[k] === 'string' ? q[k].slice(0, 120) : '']));
// Даты фильтра «с … по …» в МСК
export function dateRange(q) {
  const a = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? Date.parse(`${q.from}T00:00:00+03:00`) : 0;
  const b = /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? Date.parse(`${q.to}T23:59:59.999+03:00`) : Infinity;
  return [a, b];
}
export const dateInputs = (P) => html`<span class="ad-dates" data-tip="Период: с … по … (по Москве)"><input type="date" name="from" value="${P.from}" data-autosubmit aria-label="С даты"><span>—</span><input type="date" name="to" value="${P.to}" data-autosubmit aria-label="По дату"></span>`;
export const resetLink = (base, filtered) => (filtered ? html`<a class="ad-reset" href="${base}" data-tip="Сбросить фильтры">${I.x}Сбросить</a>` : '');
export const userLabel = (u) => (u ? u.nickname || u.name || u.email : '—');
export const storeState = (s) => (s.closed_at ? 'closed' : s.status === 'blocked' ? 'blocked' : s.limited_at ? 'limited' : 'active');
export const STORE_ST = { active: { label: 'Работает', tone: 'green' }, limited: { label: 'Продажи ограничены', tone: 'orange' }, blocked: { label: 'Заблокирован', tone: 'red' }, closed: { label: 'Закрыт', tone: 'gray' } };
export const feeOf = (store, cat) => (store?.fee_pct != null ? store.fee_pct : cat?.fee_pct != null ? cat.fee_pct : null);

// ---------- Дашборд (12.6): периоды как у продавца, сравнение с прошлым периодом ----------
const MSK = 3 * 3_600_000;
const dayStart = (t) => Math.floor((t + MSK) / 86_400_000) * 86_400_000 - MSK;
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const DPER = { today: 'Сегодня', yday: 'Вчера', d7: '7 дней', d30: '30 дней', m3: '3 месяца', m6: '6 месяцев', y1: 'Год' };
export function dashRange(q) {
  const t = now(); const today = dayStart(t);
  if (/^\d{4}-\d{2}$/.test(q.month || '')) {
    const [y, m] = q.month.split('-').map(Number);
    const a = Date.UTC(y, m - 1, 1) - MSK; const b = Date.UTC(y, m, 1) - MSK;
    return { a, b, prevA: Date.UTC(y, m - 2, 1) - MSK, prevB: a, gran: 'day', month: q.month, label: `${MONTHS[m - 1]} ${y}` };
  }
  // «По дате»: свой период с … по …
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) {
    const a = Date.parse(`${q.from}T00:00:00+03:00`);
    const b = Math.min(t + 1, /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? Date.parse(`${q.to}T23:59:59.999+03:00`) + 1 : t + 1);
    if (b > a) { const days = (b - a) / 86_400_000; return { a, b, prevA: a - (b - a), prevB: a, gran: days <= 2 ? 'hour' : days <= 62 ? 'day' : days <= 200 ? 'week' : 'month', key: 'range', label: 'выбранный период' }; }
  }
  const key = DPER[q.period] ? q.period : 'd30';
  if (key === 'today') return { a: today, b: t + 1, prevA: today - 86_400_000, prevB: today, gran: 'hour', key, label: 'сегодня' };
  if (key === 'yday') return { a: today - 86_400_000, b: today, prevA: today - 2 * 86_400_000, prevB: today - 86_400_000, gran: 'hour', key, label: 'вчера' };
  const days = { d7: 7, d30: 30, m3: 91, m6: 182, y1: 365 }[key];
  const a = today - (days - 1) * 86_400_000; const len = t + 1 - a;
  return { a, b: t + 1, prevA: a - len, prevB: a, gran: days <= 31 ? 'day' : days <= 182 ? 'week' : 'month', key, label: DPER[key].toLowerCase() };
}
// Разбор 11: единый выбор периода (Сегодня … Год + «По дате») для любых страниц и графиков.
// link(patch) строит ссылку с сохранением остальных фильтров; hidden — поля, которые надо передать в форме «По дате».
export const periodPick = (r, link, hidden = {}, keys = Object.keys(DPER)) => html`<div class="sz-seg">${keys.map((k) => html`<a href="${link({ period: k, from: '', to: '' })}" class="${r.key === k ? 'is-on' : ''}">${DPER[k]}</a>`)}</div>
  ${calPicker(link({ period: '', from: '', to: '', page: '' }), {}, { ...r, from: r.key === 'range' ? new Date(r.a + MSK).toISOString().slice(0, 10) : '' })}`;
function buckets(r) {
  const out = []; const step = { hour: 3_600_000, day: 86_400_000, week: 7 * 86_400_000 }[r.gran];
  if (step) { for (let d = r.a; d < r.b; d += step) out.push([d, Math.min(d + step, r.b)]); return out; }
  let d = new Date(r.a + MSK);
  while (d.getTime() - MSK < r.b) { const e = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - MSK; out.push([Math.max(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - MSK, r.a), Math.min(e, r.b)]); d = new Date(e + MSK); }
  return out;
}
const parseJ = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };
let catMap = null; let catMapAt = 0;
const cmap = () => { if (!catMap || Date.now() - catMapAt > 60_000) { catMap = Object.fromEntries(db.prepare('SELECT id, name, parent_id FROM categories').all().map((x) => [x.id, x])); catMapAt = Date.now(); } return catMap; };
// Раздел 1-го уровня, к которому относится категория
export const topSec = (id) => { const m = cmap(); let x = m[id]; while (x?.parent_id && m[x.parent_id]) x = m[x.parent_id]; return x?.id || ''; };
function periodData(a, b, sec = '') {
  let orders = db.prepare('SELECT * FROM orders WHERE created_at >= ? AND created_at < ? AND paid_at IS NOT NULL').all(a, b);
  if (sec) orders = orders.filter((o) => o.store_id && topSec(parseJ(o.raw).snapshot?.category_id) === sec);
  const fee = (o) => (o.store_id && !['refunded', 'canceled'].includes(o.status) ? S.orderView(o).fee || 0 : 0);
  const gmv = orders.reduce((t, o) => t + (o.amount || 0), 0); const refunds = orders.reduce((t, o) => t + (o.refund_amount || 0), 0);
  return { orders, gmv, refunds, fee: orders.reduce((t, o) => t + fee(o), 0), feeOf: fee,
    users: db.prepare('SELECT created_at FROM users WHERE created_at >= ? AND created_at < ?').all(a, b),
    stores: db.prepare('SELECT created_at FROM stores WHERE created_at >= ? AND created_at < ?').all(a, b),
    disputes: orders.filter((o) => ['dispute', 'refunding', 'refunded'].includes(o.status)).length };
}
const r2 = (n) => Math.round(n * 100) / 100;
const pctCh = (x, y) => (y === 0 ? (x === 0 ? 0 : null) : r2(((x - y) / y) * 100));
const deltaEl = (v, inverse = false) => (v == null ? html`<span class="sz-delta">— к прошлому периоду</span>` : html`<span class="sz-delta ${v === 0 ? '' : (v > 0) !== inverse ? 'is-up' : 'is-down'}">${v > 0 ? '+' : ''}${v}% к прошлому периоду</span>`);
adminV2.get('/', (req, res) => {
  const r = dashRange(req.query);
  const sec = typeof req.query.sec === 'string' && /^[\w-]{1,40}$/.test(req.query.sec) ? req.query.sec : '';
  const cur = periodData(r.a, r.b, sec); const prev = periodData(r.prevA, r.prevB, sec);
  const sections = db.prepare('SELECT id, name FROM categories WHERE parent_id IS NULL ORDER BY sort, name').all();
  const keep = { period: r.key !== 'range' && !r.month ? r.key : '', month: r.month || '', from: r.key === 'range' ? req.query.from : '', to: r.key === 'range' ? req.query.to : '', sec, top: req.query.top || '' };
  const link = (p) => qs('/admin', { ...keep, ...p });
  const c = menuCounts();
  const avg = (d) => (d.orders.length ? d.gmv / d.orders.length : 0);
  const kpis = [
    ['Оборот', rub(cur.gmv), pctCh(cur.gmv, prev.gmv), 'Сумма оплаченных заказов за период, до возвратов.', '/admin/orders'],
    ['Комиссия площадки', rub(r2(cur.fee)), pctCh(cur.fee, prev.fee), 'Наш заработок: сумма заказа минус доля продавца. Возвраты и отмены не считаются.', '/admin/finance'],
    ['Заказы', String(cur.orders.length), pctCh(cur.orders.length, prev.orders.length), 'Сколько заказов оплатили за период.', '/admin/orders'],
    ['Средний чек', rub(r2(avg(cur))), pctCh(avg(cur), avg(prev)), 'Оборот ÷ число заказов.', '/admin/orders'],
    ['Возвраты', rub(cur.refunds), pctCh(cur.refunds, prev.refunds), 'Сколько денег вернули покупателям по заказам этого периода.', '/admin/refunds', true],
    ['Споры', String(cur.disputes), pctCh(cur.disputes, prev.disputes), 'Заказы периода, по которым открыли спор или вернули деньги.', '/admin/support?type=dispute', true],
    ['Новые пользователи', String(cur.users.length), pctCh(cur.users.length, prev.users.length), 'Сколько людей зарегистрировалось.', '/admin/users'],
    ['Новые магазины', String(cur.stores.length), pctCh(cur.stores.length, prev.stores.length), 'Сколько продавцов открыли магазин.', '/admin/sellers'],
  ];
  const series = buckets(r).map(([a, b]) => {
    const o = cur.orders.filter((x) => x.created_at >= a && x.created_at < b);
    return { t: a, gmv: r2(o.reduce((t, x) => t + x.amount, 0)), fee: r2(o.reduce((t, x) => t + cur.feeOf(x), 0)), orders: o.length,
      refunds: o.filter((x) => x.refund_amount > 0).length, users: cur.users.filter((x) => x.created_at >= a && x.created_at < b).length,
      stores: cur.stores.filter((x) => x.created_at >= a && x.created_at < b).length };
  });
  // Оборот по разделам каталога (по снимку товара в заказе)
  const top = (id) => cmap()[topSec(id)]?.name || 'Без раздела';
  const byCat = {}; cur.orders.forEach((o) => { const k = o.store_id ? top(parseJ(o.raw).snapshot?.category_id) : 'RESET (Digiseller)'; byCat[k] = (byCat[k] || 0) + o.amount; });
  const pieRows = Object.entries(byCat).sort((x, y) => y[1] - x[1]);
  const pie = pieRows.slice(0, 5).map(([label, value]) => ({ label, value: r2(value) }));
  const restV = pieRows.slice(5).reduce((t, x) => t + x[1], 0); if (restV) pie.push({ label: 'Остальные', value: r2(restV) });
  // Активность по часам суток: когда покупают
  const hours = Array(24).fill(0); cur.orders.forEach((o) => { hours[new Date(o.created_at + MSK).getUTCHours()] += 1; });
  const hMax = Math.max(1, ...hours);
  const peak = hours.indexOf(Math.max(...hours));
  const attn = [
    ['Споры ждут решения', c.disputes, '/admin/support?type=dispute', A.scale],
    ['Обращения ждут ответа', c.support, '/admin/support', A.head],
    ['Возвраты: отправить деньги покупателю', c.refunds, '/admin/refunds', I.refund],
    ['Товары на ручной проверке', c.moderation, '/admin/moderation', A.shield],
    ['Заявки на вывод', c.finance, '/admin/finance?tab=payouts', I.wallet],
  ];
  const last = db.prepare('SELECT * FROM admin_audit ORDER BY created_at DESC, id DESC LIMIT 10').all();
  const TOPS = { gmv: ['оборот', 'Сумма оплаченных заказов магазина за период'], fee: ['комиссия', 'Сколько заработала площадка на комиссии с этого магазина'], n: ['заказы', 'Число оплаченных заказов'] };
  const topBy = TOPS[req.query.top] ? req.query.top : 'gmv';
  const agg = (keyOf, labelOf) => { const m = new Map(); cur.orders.filter((o) => o.store_id).forEach((o) => { const k = keyOf(o); if (!k) return; const x = m.get(k) || { id: k, title: labelOf(o), n: 0, gmv: 0, fee: 0 }; x.n += 1; x.gmv += o.amount || 0; x.fee += cur.feeOf(o); m.set(k, x); }); return [...m.values()].sort((x, y) => y[topBy] - x[topBy]).slice(0, 5); };
  const storeNames = Object.fromEntries(db.prepare('SELECT id, name FROM stores').all().map((x) => [x.id, x.name]));
  const topS = agg((o) => o.store_id, (o) => storeNames[o.store_id] || 'Магазин');
  const topP = agg((o) => o.store_product_id || parseJ(o.raw).snapshot?.title, (o) => parseJ(o.raw).snapshot?.title || 'Товар').map((x) => ({ ...x, href: /^sp_/.test(x.id) ? `/admin/products/s/${x.id}` : `/admin/orders?q=${encodeURIComponent(x.title)}` }));
  const topVal = (x) => (topBy === 'n' ? `${x.n} зак.` : rub(r2(x[topBy])));
  const topSub = (x) => (topBy === 'n' ? rub(r2(x.gmv)) : `${x.n} зак.`);
  const monthKey = r.month || (() => { const d = new Date(Date.now() + MSK); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; })();
  const [my, mm] = monthKey.split('-').map(Number);
  const shift = (k) => { const d = new Date(Date.UTC(my, mm - 1 + k, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
  const total = (k) => series.reduce((t, x) => t + (x[k] || 0), 0);
  const chart = (key, title, body, foot) => html`<section class="sz-card ch-card" data-chart="${key}"><div class="ch-head"><b>${title}</b><button type="button" class="sz-ibtn" data-chart-expand aria-label="Развернуть">${I.expand || ''}${I.shrink || ''}</button></div><div class="ch-body">${body}</div>${foot ? html`<div class="ch-foot">${foot}</div>` : ''}</section>`;
  send(req, res, { title: 'Дашборд', active: 'dash', body: html`
    ${pageHead('Дашборд', curSwitch(req), `Сегодня, ${new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}`)}
    <form class="sz-filters ad-dash-f" method="get" action="/admin">
      <div class="sz-seg">${Object.entries(DPER).map(([k, t]) => html`<a href="${link({ period: k, month: '', from: '', to: '' })}" class="${r.key === k ? 'is-on' : ''}">${t}</a>`)}</div>
      <details class="ad-period ${r.key === 'range' ? 'is-on' : ''}"><summary>${I.cal || ''}${r.key === 'range' ? `${fmtD(r.a)} — ${fmtD(r.b - 1)}` : 'По дате'}${I.chevD}</summary>
        <div class="ad-period-pop"><label>С <input type="date" name="from" value="${keep.from}" required></label><label>по <input type="date" name="to" value="${keep.to}"></label>
          <input type="hidden" name="sec" value="${sec}"><button class="sz-btn sz-btn-ink">Показать</button></div></details>
      <div class="sz-month ${r.month ? 'is-on' : ''}" title="История по месяцам">
        <a class="sz-ibtn" href="${link({ month: shift(-1), period: '', from: '', to: '' })}" aria-label="Предыдущий месяц">${I.chevL}</a>
        <a class="sz-month-t" href="${link({ month: monthKey, period: '', from: '', to: '' })}">${MONTHS[mm - 1]} ${my}</a>
        <a class="sz-ibtn" href="${link({ month: shift(1), period: '', from: '', to: '' })}" aria-label="Следующий месяц">${I.chevR}</a>
      </div>
      <div class="ad-dash-sec">${dropdownLinks('Все разделы', sections.map((x) => [x.id, x.name]), sec, (v) => link({ sec: v }))}</div>
    </form>
    <div class="ad-stats ad-stats-4">${kpis.map(([t, v, d, hint, href, inv]) => html`<a class="sz-card ad-kpi" href="${href}"><small>${t}${tip(hint)}</small><b>${v}</b>${deltaEl(d, inv)}</a>`)}</div>
    <div class="ad-dash">
      <section class="sz-card ad-attn"><h2 class="sz-h2">Нужно внимание</h2>
        ${attn.map(([t, n, href, ic]) => html`<a class="ad-attn-row ${n ? 'is-hot' : ''}" href="${href}">${ic}<span>${t}</span><b>${n}</b>${I.chevR}</a>`)}
      </section>
      ${chart('gmv', 'Оборот и комиссия', S_line(series, [{ key: 'gmv', label: 'Оборот', color: 'c0', fill: true, unit: ' ₽' }, { key: 'fee', label: 'Комиссия', color: 'c1', unit: ' ₽' }], r.gran),
        html`<span class="ch-key"><i class="ch-b-c0"></i>Оборот ${rub(r2(total('gmv')))}</span><span class="ch-key"><i class="ch-b-c1"></i>Комиссия ${rub(r2(total('fee')))}</span>`)}
      ${chart('orders', 'Заказы и возвраты', S_line(series, [{ key: 'orders', label: 'Заказы', color: 'c0', fill: true }, { key: 'refunds', label: 'С возвратом', color: 'c1' }], r.gran),
        html`<span class="ch-key"><i class="ch-b-c0"></i>Заказы ${total('orders')}</span><span class="ch-key"><i class="ch-b-c1"></i>С возвратом ${total('refunds')}</span>`)}
      ${chart('users', 'Новые пользователи и магазины', S_line(series, [{ key: 'users', label: 'Пользователи', color: 'c2', fill: true }, { key: 'stores', label: 'Магазины', color: 'c0' }], r.gran),
        html`<span class="ch-key"><i class="ch-b-c2"></i>Пользователи ${total('users')}</span><span class="ch-key"><i class="ch-b-c0"></i>Магазины ${total('stores')}</span>`)}
      ${chart('cats', 'Оборот по разделам', S_pie(pie), 'Доля каждого раздела каталога в обороте за период')}
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Когда покупают</h2><span class="sz-muted">${cur.orders.length ? `${r.label}, пик ${String(peak).padStart(2, '0')}:00–${String((peak + 1) % 24).padStart(2, '0')}:00 по Москве` : 'по Москве'}</span></div>
        ${bars(hours.map((v, h) => ({ v, label: String(h), hot: h === peak && v, tip: `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00 — ${v} зак.` })))}
        <p class="sz-muted ad-small">Сколько заказов оплатили в каждый час суток за ${r.label}. Число над столбиком — заказы, внизу — час.</p></section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Лучшие продавцы ${tip(`Места по признаку «${TOPS[topBy][0]}»: ${TOPS[topBy][1].toLowerCase()}. Переключите, чтобы увидеть, кто больше продаёт или кто больше приносит площадке.`)}</h2>
          <div class="sz-seg sz-seg-sm">${Object.entries(TOPS).map(([k, [t]]) => html`<a href="${link({ top: k })}" class="${topBy === k ? 'is-on' : ''}">${t[0].toUpperCase() + t.slice(1)}</a>`)}</div><a class="sz-muted" href="/admin/sellers?sort=turnover&dir=desc">Все</a></div>
        ${topS.length ? html`<ol class="ad-rank">${topS.map((x, i) => html`<li><i>${i + 1}</i><a class="ad-clip" href="/admin/sellers/${x.id}">${x.title}</a><small>${topSub(x)}</small><b>${topVal(x)}</b></li>`)}</ol>` : html`<p class="sz-muted">Продаж за период нет.</p>`}</section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Лучшие товары ${tip(`Тот же признак, что у продавцов: ${TOPS[topBy][0]}.`)}</h2><a class="sz-muted" href="/admin/products">Все</a></div>
        ${topP.length ? html`<ol class="ad-rank">${topP.map((x, i) => html`<li><i>${i + 1}</i><a class="ad-clip" href="${x.href}" title="${x.title}">${x.title}</a><small>${topSub(x)}</small><b>${topVal(x)}</b></li>`)}</ol>` : html`<p class="sz-muted">Продаж за период нет.</p>`}</section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Последние действия команды</h2><a class="sz-muted" href="/admin/audit">Журнал</a></div>
        ${last.length ? html`<ul class="ad-feed">${last.map((a) => html`<li>${staffChip(a.actor)}<span class="ad-clip" title="${a.action}${a.target_label ? ` · ${a.target_label}` : ''}">${a.action}${a.target_label ? html` · <b>${a.target_label}</b>` : ''}</span><time>${fmtDT(a.created_at)}</time></li>`)}</ul>` : html`<p class="sz-muted">Пока пусто. Здесь появится, кто и что менял.</p>`}</section>
    </div>
    <div class="ch-tip" data-ch-tip hidden></div>` });
});

// ---------- Пользователи (12.7) ----------
const USER_P = ['q', 'status', 'role', 'from', 'to', 'sort', 'dir', 'page', 'size'];
adminV2.get('/users', (req, res) => {
  const P = params(req.query, USER_P); const base = '/admin/users';
  const [a, b] = dateRange(P);
  let list = db.prepare(`SELECT u.*, s.id AS store_id, s.name AS store_name,
      (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.paid_at IS NOT NULL) AS orders_n,
      (SELECT MAX(last_seen_at) FROM sessions x WHERE x.user_id = u.id) AS seen
    FROM users u LEFT JOIN stores s ON s.owner_user_id = u.id WHERE u.deleted_at IS NULL ORDER BY u.created_at DESC LIMIT 5000`).all()
    .filter((u) => u.created_at >= a && u.created_at <= b);
  const counts = { all: list.length, blocked: list.filter((u) => u.blocked_at).length, seller: list.filter((u) => u.store_id).length };
  if (P.status === 'blocked') list = list.filter((u) => u.blocked_at); else if (P.status === 'active') list = list.filter((u) => !u.blocked_at);
  if (P.role === 'seller') list = list.filter((u) => u.store_id); else if (P.role === 'buyer') list = list.filter((u) => !u.store_id);
  const s = P.q.toLowerCase();
  if (s) {
    const byIp = new Set(db.prepare('SELECT DISTINCT user_id FROM user_logins WHERE ip = ?').all(P.q).map((x) => x.user_id));
    list = list.filter((u) => byIp.has(u.id) || `${u.email} ${u.id} ${u.nickname || ''} ${u.name || ''} ${u.store_name || ''}`.toLowerCase().includes(s));
  }
  if (P.sort === 'orders') list.sort((x, y) => (P.dir === 'asc' ? x.orders_n - y.orders_n : y.orders_n - x.orders_n));
  else if (P.sort === 'date' && P.dir === 'asc') list.reverse();
  const d = paginate(list, P);
  const filtered = Boolean(P.q || P.status || P.role || P.from || P.to);
  const Q = { ...P, page: '' };
  send(req, res, { title: 'Пользователи', active: 'users', body: html`
    ${pageHead('Пользователи', html`${curSwitch(req)}<a class="sz-btn sz-btn-line" href="/admin/ips">${A.lock} Заблокированные IP · ${AC.blockedIps().length}</a>`, `Всего ${counts.all}, продавцов ${counts.seller}, заблокировано ${counts.blocked}`)}
    <form class="sz-filters" method="get" action="${base}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Почта, ник, ID или IP" data-debounce aria-label="Поиск"></label>
      <select name="role" data-autosubmit aria-label="Кто"><option value="">Покупатели и продавцы</option><option value="buyer" ${P.role === 'buyer' ? 'selected' : ''}>Только покупатели</option><option value="seller" ${P.role === 'seller' ? 'selected' : ''}>Только продавцы</option></select>
      <select name="status" data-autosubmit aria-label="Статус"><option value="">Любой статус</option><option value="active" ${P.status === 'active' ? 'selected' : ''}>Активные</option><option value="blocked" ${P.status === 'blocked' ? 'selected' : ''}>Заблокированные</option></select>
      ${dateInputs(P)}
      <input type="hidden" name="sort" value="${P.sort}"><input type="hidden" name="dir" value="${P.dir}">
      ${resetLink(base, filtered)}
    </form>
    ${d.list.length ? html`<div class="sz-card sz-table ad-t-users">
      <div class="sz-tr sz-th"><span>Пользователь</span>${sortTh(base, Q, 'date', 'Регистрация')}${sortTh(base, Q, 'orders', 'Покупок', 'sz-num')}<span>Магазин</span><span>Был на сайте</span><span>Статус</span></div>
      ${d.list.map((u) => html`<div class="sz-tr sz-click" data-href="/admin/users/${u.id}">
        <a class="ad-user" href="/admin/users/${u.id}"><span class="sz-ava">${(u.nickname || u.email).slice(0, 1).toUpperCase()}</span><span><b>${u.email}</b><small>${u.nickname || u.name || '—'}</small></span></a>
        <span data-label="Регистрация">${fmtD(u.created_at)}</span>
        <span class="sz-num" data-label="Покупок">${u.orders_n}</span>
        <span data-label="Магазин">${u.store_id ? html`<a href="/admin/sellers/${u.store_id}">${u.store_name}</a>` : html`<span class="sz-muted">—</span>`}</span>
        <span data-label="Был на сайте">${u.seen ? fmtDT(u.seen) : '—'}</span>
        <span data-label="Статус">${pill(userSt(u))}</span>
      </div>`)}</div>${pager(base, Q, d, [20, 50, 100])}`
    : empty(A.users, filtered ? 'Никого не нашли' : 'Пользователей пока нет', filtered ? 'Измените поиск или даты.' : '')}` });
});

function userCard(id) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(String(id));
  if (!u) return null;
  const store = db.prepare('SELECT * FROM stores WHERE owner_user_id = ?').get(u.id);
  const sessions = db.prepare('SELECT * FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 20').all(u.id);
  const logins = db.prepare('SELECT * FROM user_logins WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(u.id);
  const sellerLog = db.prepare('SELECT * FROM seller_access_log WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(u.id);
  const ips = [...new Set([...logins.map((l) => l.ip), ...sellerLog.map((l) => l.ip)].filter(Boolean))];
  const linked = ips.length ? db.prepare(`SELECT DISTINCT x.user_id, x.ip, u2.email, u2.blocked_at FROM (SELECT user_id, ip FROM user_logins UNION SELECT user_id, ip FROM seller_access_log) x
    JOIN users u2 ON u2.id = x.user_id WHERE x.ip IN (SELECT value FROM json_each(?)) AND x.user_id != ? LIMIT 50`).all(JSON.stringify(ips), u.id) : [];
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(u.id);
  return { u, store, sessions, logins, sellerLog, linked, orders };
}
export const device = (ua) => { const s = String(ua || ''); const os = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iOS' : /Mac OS/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : 'Устройство';
  const br = /Edg\//.test(s) ? 'Edge' : /YaBrowser/.test(s) ? 'Яндекс' : /OPR\//.test(s) ? 'Opera' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : ''; return `${os}${br ? ` · ${br}` : ''}`; };
export const orderRow = (o, extra = '') => html`<div class="sz-tr sz-click" data-href="/admin/orders/${o.id}"><a href="/admin/orders/${o.id}"><b>№ ${orderNo(o.id)}</b></a><span>${fmtDT(o.created_at)}</span>
  <span class="sz-num"><b>${rub(o.amount)}</b></span><span>${pill(S.OSTATUS[o.status] || { label: o.status, tone: 'gray' })}</span>${extra}</div>`;

adminV2.get('/users/:id', (req, res) => {
  const c = userCard(req.params.id);
  if (!c) return res.status(404).send('Не найдено');
  const { u } = c; const tab = ['orders', 'devices', 'linked', 'log'].includes(req.query.tab) ? req.query.tab : 'orders';
  const base = `/admin/users/${u.id}`;
  const log = db.prepare("SELECT * FROM admin_audit WHERE target_type = 'user' AND target_id = ? ORDER BY created_at DESC, id DESC LIMIT 50").all(u.id);
  const active = c.sessions.filter((s) => !s.revoked_at && s.expires_at > now());
  const body = tab === 'orders' ? (c.orders.length ? html`<div class="sz-card sz-table ad-t-mini"><div class="sz-tr sz-th"><span>Заказ</span><span>Дата</span><span class="sz-num">Сумма</span><span>Статус</span></div>${c.orders.map((o) => orderRow(o))}</div>` : empty(I.bag, 'Покупок нет', ''))
    : tab === 'devices' ? html`<div class="ad-cols2">
        <section class="sz-card"><h2 class="sz-h2">Устройства сейчас ${active.length}</h2>${active.length ? html`<ul class="ad-list">${active.map((s) => html`<li><b>${device(s.user_agent)}</b><span class="sz-muted">вход ${fmtDT(s.created_at)}, был ${fmtDT(s.last_seen_at)}</span></li>`)}</ul>` : html`<p class="sz-muted">Нет активных входов.</p>`}</section>
        <section class="sz-card"><h2 class="sz-h2">Входы: IP и устройство</h2>${c.logins.length || c.sellerLog.length ? html`<div class="sz-table ad-t-log">${[...c.logins.map((l) => ({ t: l.created_at, ip: l.ip, ua: l.user_agent, ev: 'Вход на сайт' })), ...c.sellerLog.map((l) => ({ t: l.created_at, ip: l.ip, ua: l.user_agent, ev: { apply: 'Открыл магазин', enter: 'Кабинет продавца', apply_failed: 'Заявка с ошибкой' }[l.event] || l.event }))]
          .sort((x, y) => y.t - x.t).slice(0, 60).map((l) => html`<div class="sz-tr"><span>${fmtDT(l.t)}</span><span>${l.ev}</span><a href="/admin/users?q=${encodeURIComponent(l.ip || '')}" class="sz-mono" data-tip="Все аккаунты с этим IP">${l.ip || '—'}</a><span class="sz-muted">${device(l.ua)}</span></div>`)}</div>` : html`<p class="sz-muted">Записей пока нет.</p>`}</section></div>`
      : tab === 'linked' ? (c.linked.length ? html`<div class="sz-card sz-table ad-t-mini">${c.linked.map((l) => html`<div class="sz-tr sz-click" data-href="/admin/users/${l.user_id}"><a href="/admin/users/${l.user_id}">${l.email}</a><span class="sz-mono">${l.ip}</span><span>${l.blocked_at ? pill({ label: 'Заблокирован', tone: 'red' }) : ''}</span></div>`)}</div>`
        : empty(A.users, 'Связанных аккаунтов нет', 'С тех же IP никто больше не входил.'))
        : auditList(log);
  send(req, res, { title: u.email, active: 'users', body: html`
    <a class="ad-back" href="/admin/users">${I.back} Пользователи</a>
    <div class="ad-hero sz-card">
      <span class="sz-ava ad-ava-lg">${(u.nickname || u.email).slice(0, 1).toUpperCase()}</span>
      <div class="ad-hero-t"><h1 class="sz-h1">${u.email}</h1><div class="ad-hero-m"><span class="ad-hm"><small>Статус</small>${pill(userSt(u))}</span><span class="ad-hm"><small>ID пользователя</small>${copyId(u.id, u.id)}</span><span class="ad-hm"><small>На сайте</small><span>с ${fmtD(u.created_at)}</span></span>
        ${c.store ? html`<a href="/admin/sellers/${c.store.id}">${I.store} ${c.store.name}</a>` : ''}</div>
        ${u.blocked_at ? html`<p class="ad-warn">Заблокирован ${fmtDT(u.blocked_at)}${u.blocked_reason ? `: ${u.blocked_reason}` : ''}</p>` : ''}
        ${u.limited_at && !u.blocked_at ? html`<p class="ad-warn">${u.buyer_blocked_at ? 'Заблокирован как покупатель' : 'Покупки и чаты запрещены'} с ${fmtDT(u.limited_at)}${u.limit_reason ? `. ${u.limit_reason}` : ''}</p>` : ''}</div>
      <div class="ad-hero-acts">${curSwitch(req)}
        <button type="button" class="sz-btn ${u.blocked_at || u.limited_at ? 'sz-btn-ink' : 'sz-btn-line'}" data-modal-open="uact">${A.shield} Ограничения и блокировка</button>
      </div>
    </div>
    ${kv([['Ник', u.nickname], ['Имя', u.name], ['Покупок', c.orders.filter((o) => o.paid_at).length], ['Потратил', rub(c.orders.filter((o) => o.paid_at).reduce((a, o) => a + (o.amount || 0) - (o.refund_amount || 0), 0))], ['Последний IP', c.logins[0]?.ip]])}
    ${tabs(base, [['orders', 'Покупки', c.orders.length], ['devices', 'Входы и устройства'], ['linked', 'Связанные аккаунты', c.linked.length], ['log', 'Журнал']], tab)}
    ${body}
    ${modalTpl('uact', 'Что сделать с аккаунтом', html`${ownsStore(u) ? html`<p class="ad-act-note">${I.store}<span>Магазин этими действиями не блокируется.</span><a href="/admin/sellers/${db.prepare('SELECT id FROM stores WHERE owner_user_id = ?').get(u.id)?.id}">Магазин →</a></p>` : ''}
      <div class="ad-acts-list ad-acts-2">${USER_ACTS.filter((x) => x.show(u)).map((x, i) => html`<label class="ad-act ${x.danger ? 'is-danger' : ''}"><input type="radio" name="act" value="${x.k}" ${i === 0 ? 'checked' : ''} required><span><b>${x.t}</b><small>${typeof x.d === 'function' ? x.d(u) : x.d}</small></span></label>`)}</div>${reasonField()}`, `${base}/do`, 'Применить')}` });
});
adminV2.get('/ips', (req, res) => {
  const list = AC.blockedIps();
  send(req, res, { title: 'Заблокированные IP', active: 'users', body: html`<a class="ad-back" href="/admin/users">${I.back} Пользователи</a>
    ${pageHead('Заблокированные IP', '', 'С этих адресов сайт не открывается (кроме сотрудников). Блокировка ставится в карточке пользователя: «Ограничения и блокировка» → «Заблокировать вместе с IP», или здесь вручную.')}
    <form class="sz-card ad-row-form ad-ipform" method="post" action="/admin/ips/add"><input name="ip" placeholder="IP-адрес, например 185.12.34.56" required maxlength="64" aria-label="IP"><input name="reason" placeholder="Причина" maxlength="300" aria-label="Причина"><button class="sz-btn sz-btn-main">Заблокировать IP</button></form>
    ${list.length ? html`<div class="sz-card sz-table ad-t-mini">${list.map((x) => html`<div class="sz-tr"><span class="sz-mono">${x.ip}</span><span>${x.reason || '—'}${x.user_id ? html` · <a href="/admin/users/${x.user_id}">пользователь</a>` : ''}</span><span>${fmtDT(x.created_at)}</span>
      <form method="post" action="/admin/ips/del" data-confirm="Разблокировать ${x.ip}?"><input type="hidden" name="ip" value="${x.ip}"><button class="sz-btn sz-btn-ghost">Разблокировать</button></form></div>`)}</div>` : empty(A.lock, 'Заблокированных IP нет', '')}` });
});
adminV2.post('/ips/:act', form, (req, res, next) => {
  const ip = str(req.body.ip, 64);
  if (req.params.act === 'add') {
    const reason = str(req.body.reason, 300);
    if (!/^[0-9a-fA-F:.]{3,64}$/.test(ip) || !reason) return back(res, '/admin/ips', null, 'Нужен IP-адрес и причина.');
    db.prepare('INSERT OR IGNORE INTO blocked_ips (ip, reason, actor, created_at) VALUES (?,?,?,?)').run(ip, reason, req.user.email, now());
    AC.audit(req, 'Заблокировал IP', { area: 'users', type: 'ip', label: ip, reason });
    return back(res, '/admin/ips', 'added');
  }
  if (req.params.act !== 'del') return next();
  db.prepare('DELETE FROM blocked_ips WHERE ip = ?').run(ip);
  AC.audit(req, 'Разблокировал IP', { area: 'users', type: 'ip', label: ip });
  back(res, '/admin/ips', 'deleted');
});
// Что можно сделать с аккаунтом: от мягкого к жёсткому. show — когда пункт имеет смысл
export const userSt = (u) => (u.deleted_by_admin_at ? { label: 'Удалён', tone: 'gray' } : u.blocked_at ? { label: 'Заблокирован', tone: 'red' } : u.buyer_blocked_at ? { label: 'Заблокирован как покупатель', tone: 'red' }
  : u.limited_at ? { label: 'Покупки и чаты запрещены', tone: 'orange' } : { label: 'Активен', tone: 'green' });
const ownsStore = (u) => Boolean(db.prepare('SELECT 1 FROM stores WHERE owner_user_id = ? AND closed_at IS NULL').get(u.id));
// Аккаунт покупателя и магазин живут по разным правилам: блокировка покупателя магазин не трогает (решение Arthur 01.12)
const USER_ACTS = [
  { k: 'limit', t: 'Запретить покупки и чаты', d: 'Входит и смотрит, но не покупает и не пишет.', show: (u) => !u.limited_at && !u.blocked_at },
  { k: 'unlimit', t: 'Снять запрет', d: 'Снова может покупать и писать.', show: (u) => u.limited_at && !u.blocked_at && !u.buyer_blocked_at },
  { k: 'sessions', t: 'Выйти на всех устройствах', d: 'Войдёт заново по коду. При подозрении на взлом.', show: (u) => !u.blocked_at },
  { k: 'block', t: 'Заблокировать покупателя', d: (u) => (ownsStore(u) ? 'Покупки и чаты закрыты. Кабинет продавца работает.' : 'Вход закрыт. Можно вернуть.'), danger: true, show: (u) => !u.blocked_at && !u.buyer_blocked_at },
  { k: 'unblock', t: 'Разблокировать', d: 'Снова входит и покупает. Его IP тоже откроются.', show: (u) => (u.blocked_at || u.buyer_blocked_at) && !u.deleted_by_admin_at },
  { k: 'ip_only', t: 'Заблокировать его IP', d: 'Сайт не откроется с адресов, откуда он входил. Аккаунт не трогаем.', danger: true, show: (u) => !u.deleted_by_admin_at },
  { k: 'block_ip', t: 'Блокировка + IP', d: 'Для мошенников: блокировка и все его IP.', danger: true, show: (u) => !u.deleted_by_admin_at && !u.blocked_at },
  { k: 'delete', t: 'Удалить аккаунт', d: 'Данные стираются, почта навсегда в чёрном списке. Заказы остаются для учёта.', danger: true, show: (u) => !u.deleted_by_admin_at },
];
adminV2.post('/users/:id/do', form, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  const base = `/admin/users/${req.params.id}`;
  if (!u) return res.redirect('/admin/users');
  const act = USER_ACTS.find((x) => x.k === req.body.act && x.show(u)); const reason = str(req.body.reason, 500);
  if (!act) return back(res, base, null, 'Выберите действие.');
  if (u.id === req.user.id && act.k !== 'sessions') return back(res, base, null, 'Со своим аккаунтом так нельзя.');
  if (AC.isAdminEmail(u.email) && ['block', 'block_ip', 'ip_only', 'delete', 'limit'].includes(act.k)) return back(res, base, null, 'Это сотрудник. Сначала уберите его из «Команды».');
  const t = now(); const endSessions = () => db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(t, u.id);
  const ips = () => db.prepare("SELECT DISTINCT ip FROM user_logins WHERE user_id = ? AND ip IS NOT NULL AND ip <> '' AND ip <> 'unknown'").all(u.id).map((r) => r.ip);
  const owner = ownsStore(u);
  tx(() => {
    const blockAcc = () => {
      if (owner) db.prepare('UPDATE users SET buyer_blocked_at = ?, limited_at = COALESCE(limited_at, ?), limit_reason = ? WHERE id = ?').run(t, t, reason, u.id);
      else { db.prepare('UPDATE users SET blocked_at = COALESCE(blocked_at, ?), blocked_reason = ? WHERE id = ?').run(t, reason, u.id); endSessions(); }
    };
    if (act.k === 'limit') db.prepare('UPDATE users SET limited_at = ?, limit_reason = ? WHERE id = ?').run(t, reason, u.id);
    if (act.k === 'unlimit') db.prepare('UPDATE users SET limited_at = NULL, limit_reason = NULL WHERE id = ?').run(u.id);
    if (act.k === 'sessions') endSessions();
    if (['block', 'block_ip'].includes(act.k)) blockAcc();
    if (['ip_only', 'block_ip'].includes(act.k)) for (const ip of ips()) db.prepare('INSERT OR IGNORE INTO blocked_ips (ip, reason, actor, user_id, created_at) VALUES (?,?,?,?,?)').run(ip, reason, req.user.email, u.id, t);
    if (act.k === 'unblock') {
      db.prepare('UPDATE users SET blocked_at = NULL, blocked_reason = NULL, buyer_blocked_at = NULL, limited_at = NULL, limit_reason = NULL WHERE id = ?').run(u.id);
      db.prepare('DELETE FROM blocked_ips WHERE user_id = ?').run(u.id);
    }
    if (act.k === 'delete') {
      banEmail(u.email, reason);
      db.prepare('UPDATE users SET blocked_at = COALESCE(blocked_at, ?), blocked_reason = ?, email = ?, nickname = NULL, name = NULL, avatar = NULL, deleted_by_admin_at = ? WHERE id = ?').run(t, reason, `deleted-${u.id}@deleted.reset`, t, u.id);
      endSessions();
      db.prepare('UPDATE stores SET closed_at = COALESCE(closed_at, ?), block_reason = ? WHERE owner_user_id = ?').run(t, `Аккаунт владельца удалён: ${reason}`, u.id);
    }
  });
  AC.audit(req, { limit: 'Ограничил пользователя', unlimit: 'Снял ограничение', sessions: 'Завершил все входы пользователя', block: owner ? 'Заблокировал покупателя (магазин работает)' : 'Заблокировал пользователя', block_ip: 'Заблокировал пользователя и его IP', ip_only: 'Заблокировал IP пользователя', unblock: 'Разблокировал пользователя', delete: 'Удалил аккаунт' }[act.k],
    { area: 'users', type: 'user', id: u.id, label: u.email, reason, after: ['block_ip', 'ip_only'].includes(act.k) ? { ips: ips() } : null });
  back(res, base, 'saved');
});

// Разбор 11.53: ссылка «Открыть» на то, что изменили (товар, магазин, заказ, категория, настройка…)
export function auditHref(a) {
  const id = encodeURIComponent(a.target_id || '');
  if (!a.target_id && !['settings'].includes(a.target_type)) return '';
  return ({ product: `/admin/products/s/${id}`, store: `/admin/sellers/${id}`, user: `/admin/users/${id}`, order: `/admin/orders/${id}`, category: `/admin/categories?c=${id}`,
    setting: `/admin/settings?area=tz&q=${id}`, settings: a.area === 'ads' ? '/admin/ads?tab=set' : '/admin/settings', template: '/admin/templates', staff: '/admin/team', word: '/admin/moderation?tab=words',
    case: `/admin/support?c=${id}`, content: '/admin/content', ip: `/admin/users?q=${id}` })[a.target_type] || '';
}
const short1 = (s) => { try { const v = JSON.parse(s); return typeof v === 'object' && v ? null : String(v); } catch { return s; } };
export function auditList(rows) {
  if (!rows.length) return empty(A.log, 'Действий пока не было', '');
  return html`<div class="sz-card ad-audit">${rows.map((a) => { const href = auditHref(a); const b1 = a.before != null ? short1(a.before) : null; const a1 = a.after != null ? short1(a.after) : null;
    return html`<details class="ad-audit-row"><summary>${staffChip(a.actor)}<span class="ad-audit-t">${a.action}${a.target_label ? html` · <b>${a.target_label}</b>` : ''}${b1 != null && a1 != null && (b1 + a1).length < 120 ? html`<small class="ad-audit-ba">${b1 || '—'} → ${a1 || '—'}</small>` : ''}${a.reason ? html`<small>«${a.reason}»</small>` : ''}</span>${href ? html`<a class="sz-btn sz-btn-line ad-btn-xs" href="${href}" data-tip="Перейти к тому, что изменили">Открыть</a>` : html`<span></span>`}<time>${fmtDT(a.created_at)}</time></summary>
    ${a.before || a.after ? html`<div class="ad-diff">${a.before ? html`<div><small>Было</small><pre>${pretty(a.before)}</pre></div>` : ''}${a.after ? html`<div><small>Стало</small><pre>${pretty(a.after)}</pre></div>` : ''}</div>` : ''}
    <p class="sz-muted ad-audit-ip">IP ${a.ip || '—'} · ${a.actor}</p></details>`; })}</div>`;
}
const pretty = (s) => { try { const v = JSON.parse(s); return typeof v === 'object' && v ? JSON.stringify(v, null, 2) : String(v); } catch { return s; } };

// ---------- Продавцы и магазины (12.8) ----------
const SELL_P = ['q', 'status', 'sec', 'from', 'to', 'sort', 'dir', 'page', 'size'];
function storesList() {
  return db.prepare(`SELECT s.*, u.email, u.id AS user_id, u.nickname, u.blocked_at AS user_blocked,
      (SELECT COUNT(*) FROM store_products p WHERE p.store_id = s.id AND p.status = 'active') AS products_n,
      (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id AND o.paid_at IS NOT NULL) AS orders_n,
      (SELECT COALESCE(SUM(amount),0) FROM orders o WHERE o.store_id = s.id AND o.paid_at IS NOT NULL) AS turnover,
      (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id AND o.status = 'dispute') AS disputes_n
    FROM stores s JOIN users u ON u.id = s.owner_user_id ORDER BY s.created_at DESC`).all();
}
// Раздел магазина: где больше всего его товаров и заказов (для фильтра «сузить по разделу»)
let secCache = null; let secAt = 0;
export function storeSections() {
  if (secCache && Date.now() - secAt < 60_000) return secCache;
  const cnt = {}; const add = (sid, cat, w) => { const sec = topSec(cat); if (!sec) return; (cnt[sid] ||= {}); cnt[sid][sec] = (cnt[sid][sec] || 0) + w; };
  db.prepare('SELECT store_id, category_id FROM store_products').all().forEach((p) => add(p.store_id, p.category_id, 5));
  db.prepare('SELECT store_id, raw FROM orders WHERE store_id IS NOT NULL ORDER BY created_at DESC LIMIT 20000').all().forEach((o) => add(o.store_id, parseJ(o.raw).snapshot?.category_id, 1));
  secCache = Object.fromEntries(Object.entries(cnt).map(([sid, m]) => [sid, Object.entries(m).sort((x, y) => y[1] - x[1]).map((x) => x[0])]));
  secAt = Date.now(); return secCache;
}
// Функции кабинета продавца, которые можно выключить отдельным магазинам (как в «Настройки → Кабинеты»)
export const CAB_KEYS = () => Object.values(SETTINGS.REGISTRY).filter((r) => r.key.startsWith('cab_seller_'));
const BULK = [['limit', 'Ограничить продажи'], ['active', 'Вернуть в работу']];
adminV2.get('/sellers', (req, res) => {
  const P = params(req.query, SELL_P); const base = '/admin/sellers'; const [a, b] = dateRange(P);
  const secs = storeSections(); const sections = db.prepare('SELECT id, name FROM categories WHERE parent_id IS NULL ORDER BY sort, name').all();
  let list = storesList().filter((s) => s.created_at >= a && s.created_at <= b);
  if (STORE_ST[P.status]) list = list.filter((s) => storeState(s) === P.status);
  if (P.status === 'disputes') list = list.filter((s) => s.disputes_n);
  if (P.status === 'custom') list = list.filter((s) => CAB_KEYS().some((k) => SETTINGS.storeOverride(s.id, k.key) !== undefined));
  if (P.sec) list = list.filter((s) => (secs[s.id] || []).includes(P.sec));
  const q = P.q.toLowerCase();
  if (q) list = list.filter((s) => `${s.name} ${s.slug} ${s.email} ${s.nickname || ''} ${s.id}`.toLowerCase().includes(q));
  const key = { turnover: 'turnover', orders: 'orders_n', products: 'products_n' }[P.sort];
  if (key) list.sort((x, y) => (P.dir === 'asc' ? x[key] - y[key] : y[key] - x[key]));
  const d = paginate(list, P); const Q = { ...P, page: '' };
  const filtered = Boolean(P.q || P.status || P.from || P.to || P.sec);
  const secName = Object.fromEntries(sections.map((x) => [x.id, x.name]));
  send(req, res, { title: 'Продавцы', active: 'sellers', body: html`
    ${pageHead('Продавцы', curSwitch(req), `Всего ${list.length}. Отметьте магазины галочкой, чтобы изменить их сразу.`)}
    <form class="sz-filters" method="get" action="${base}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Магазин, почта или ник владельца, ID" data-debounce aria-label="Поиск"></label>
      <select name="sec" data-autosubmit aria-label="Раздел"><option value="">Все разделы</option>${sections.map((x) => html`<option value="${x.id}" ${P.sec === x.id ? 'selected' : ''}>${x.name}</option>`)}</select>
      <select name="status" data-autosubmit aria-label="Статус"><option value="">Все статусы</option>${[['active', 'Работают'], ['limited', 'Продажи ограничены'], ['blocked', 'Заблокированы'], ['closed', 'Закрыты'], ['disputes', 'Есть открытые споры'], ['custom', 'Свои настройки кабинета']].map(([v, t]) => html`<option value="${v}" ${P.status === v ? 'selected' : ''}>${t}</option>`)}</select>
      ${dateInputs(P)}<input type="hidden" name="sort" value="${P.sort}"><input type="hidden" name="dir" value="${P.dir}">${resetLink(base, filtered)}
    </form>
    ${d.list.length ? html`<form method="post" action="${base}/bulk" data-ab>
      <div class="ad-bulk" data-ab-bar hidden><b data-ab-n>0</b><span>выбрано</span>
        <select name="act" aria-label="Что сделать" required><option value="">Что сделать…</option>
          ${BULK.map(([k, t]) => html`<option value="${k}">${t}</option>`)}
          ${CAB_KEYS().map((r) => html`<option value="off:${r.key}">Выключить: ${r.group ? `${r.group.replace('Продавец: ', '')} → ` : ''}${r.label}</option><option value="on:${r.key}">Включить: ${r.group ? `${r.group.replace('Продавец: ', '')} → ` : ''}${r.label}</option><option value="def:${r.key}">Как у всех: ${r.label}</option>`)}
        </select>
        <input name="reason" maxlength="300" placeholder="Причина, необязательно (видно в журнале)" aria-label="Причина">
        <button class="sz-btn sz-btn-ink">Применить</button><button type="button" class="sz-btn sz-btn-ghost" data-ab-clear>Снять выбор</button>
      </div>
      <div class="sz-card sz-table ad-t-sellers">
      <div class="sz-tr sz-th"><label class="ad-chk" data-tip="Выбрать все на странице"><input type="checkbox" data-ab-all><i></i></label><span>Магазин</span><span>Владелец</span><span>Раздел</span>${sortTh(base, Q, 'products', 'Товаров', 'sz-num')}${sortTh(base, Q, 'orders', 'Заказов', 'sz-num')}${sortTh(base, Q, 'turnover', 'Оборот', 'sz-num')}<span>Статус</span></div>
      ${d.list.map((s) => html`<div class="sz-tr sz-click" data-href="/admin/sellers/${s.id}">
        <label class="ad-chk"><input type="checkbox" name="ids" value="${s.id}" data-ab-one><i></i></label>
        <a class="ad-user" href="/admin/sellers/${s.id}"><span class="sz-ava">${s.name.slice(0, 1).toUpperCase()}</span><span><b>${s.name}</b><small>с ${fmtD(s.created_at)}</small></span></a>
        <a data-label="Владелец" class="ad-clip" href="/admin/users/${s.user_id}">${s.nickname || s.email}</a>
        <span data-label="Раздел" class="ad-clip">${secName[(secs[s.id] || [])[0]] || html`<span class="sz-muted">—</span>`}</span>
        <span class="sz-num" data-label="Товаров">${s.products_n}</span><span class="sz-num" data-label="Заказов">${s.orders_n}</span><span class="sz-num" data-label="Оборот"><b>${rub(s.turnover)}</b></span>
        <span data-label="Статус">${pill(STORE_ST[storeState(s)])}${s.disputes_n ? html` <span class="sz-n" data-tip="Открытые споры">${s.disputes_n}</span>` : ''}</span>
      </div>`)}</div></form>${pager(base, Q, d, [20, 50, 100])}`
    : empty(I.store, filtered ? 'Никого не нашли' : 'Продавцов пока нет', filtered ? 'Измените поиск.' : 'Продавцом становятся из аккаунта покупателя: кнопка «Стать продавцом».')}` });
});
adminV2.post('/sellers/bulk', form, (req, res) => {
  const ids = [].concat(req.body.ids || []).map(String).slice(0, 500); const act = str(req.body.act, 80); const reason = str(req.body.reason, 300);
  if (!ids.length) return back(res, '/admin/sellers', null, 'Отметьте магазины галочкой.');
  const [mode, key] = act.split(':'); let n = 0;
  for (const id of ids) {
    const s = db.prepare('SELECT * FROM stores WHERE id = ?').get(id); if (!s) continue;
    if (act === 'limit' && storeState(s) === 'active') { db.prepare('UPDATE stores SET limited_at = ?, limit_reason = ?, block_reason = ? WHERE id = ?').run(now(), reason, reason, s.id); AC.audit(req, 'Ограничил продажи магазина', { area: 'sellers', type: 'store', id: s.id, label: s.name, reason, before: 'Работает', after: 'Продажи ограничены' }); n += 1; }
    else if (act === 'active' && storeState(s) !== 'active' && storeState(s) !== 'closed') { db.prepare("UPDATE stores SET status = 'active', limited_at = NULL, block_reason = NULL WHERE id = ?").run(s.id); AC.audit(req, 'Вернул магазин в работу', { area: 'sellers', type: 'store', id: s.id, label: s.name, reason, before: STORE_ST[storeState(s)].label, after: 'Работает' }); n += 1; }
    else if (['on', 'off', 'def'].includes(mode) && SETTINGS.REGISTRY[key] && key.startsWith('cab_seller_')) {
      const before = SETTINGS.storeOverride(s.id, key); const v = mode === 'def' ? null : mode === 'on';
      SETTINGS.setStoreOverride(s.id, key, v, req.user.email);
      AC.audit(req, `Кабинет продавца: ${SETTINGS.REGISTRY[key].label}`, { area: 'sellers', type: 'store', id: s.id, label: s.name, reason, before: before === undefined ? 'как у всех' : before ? 'включено' : 'выключено', after: v === null ? 'как у всех' : v ? 'включено' : 'выключено' }); n += 1;
    }
  }
  back(res, '/admin/sellers', n ? 'saved' : null, n ? null : 'Ничего не изменилось: действие не подходит выбранным магазинам.');
});

adminV2.get('/sellers/:id', (req, res) => {
  const s = storesList().find((x) => x.id === req.params.id);
  if (!s) return res.status(404).send('Не найдено');
  const tab = ['store', 'cabinet', 'products', 'orders', 'money', 'ads', 'log'].includes(req.query.tab) ? req.query.tab : 'user';
  const base = `/admin/sellers/${s.id}`;
  const bal = S.balance(s);
  const owner = userCard(s.user_id); const { u } = owner;
  let body;
  if (tab === 'user') {
    // Пользователь — аккаунт покупателя, из которого открыт магазин (правила аккаунта и магазина раздельные)
    const st = userSt(u);
    body = html`<div class="ad-cols2"><section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Аккаунт пользователя</h2><a class="sz-muted" href="/admin/users/${u.id}">Открыть полностью</a></div>
        ${kv([['Почта', html`<a href="/admin/users/${u.id}">${u.email}</a>`], ['Ник', u.nickname], ['Регистрация', fmtDT(u.created_at)],
          ['Состояние', html`${pill(st)} ${tip('«Активен» — аккаунт не заблокирован и не удалён: можно входить и покупать. Блокировка аккаунта не закрывает магазин и наоборот.')}`],
          ['Покупок', owner.orders.length], ['Последний вход', owner.logins[0] ? fmtDT(owner.logins[0].last_at || owner.logins[0].created_at) : '—']])}</section>
      <section class="sz-card"><h2 class="sz-h2">Входы в кабинет продавца ${tip('IP и устройство при заявке и входах. Помогает при спорах и взломах.')}</h2>${owner.sellerLog.length ? html`<div class="sz-table ad-t-log">${owner.sellerLog.slice(0, 30).map((l) => html`<div class="sz-tr"><span>${fmtDT(l.created_at)}</span><span>${{ apply: 'Открыл магазин', enter: 'Вход', apply_failed: 'Заявка с ошибкой' }[l.event] || l.event}</span><a class="sz-mono" href="/admin/users?q=${encodeURIComponent(l.ip || '')}">${l.ip}</a><span class="sz-muted">${device(l.user_agent)}</span></div>`)}</div>` : html`<p class="sz-muted">Записей нет.</p>`}
        ${owner.linked.length ? html`<p class="ad-warn">С тех же IP входили ещё ${owner.linked.length} акк. <a href="/admin/users/${u.id}?tab=linked">Посмотреть</a></p>` : ''}</section></div>`;
  } else if (tab === 'store') {
    body = html`<div class="ad-cols2"><section class="sz-card"><h2 class="sz-h2">Магазин</h2>${kv([['Название', s.name], ['Адрес', html`<a href="/store/${s.slug}" target="_blank" rel="noopener" data-no-spa>/store/${s.slug}</a>`], ['Открыт', fmtDT(s.created_at)], ['О магазине', s.about], ['Статус', pill(STORE_ST[storeState(s)])], s.block_reason ? ['Причина', s.block_reason] : null])}</section>
      <section class="sz-card"><h2 class="sz-h2">Комиссия ${tip('Комиссия зависит от типа товара (решение 02.12): ключи и пополнения 2%, подписки и скины 4%, живой буст 5%, аккаунты и услуги 10%. Отдельной комиссии у магазина нет.')}</h2>
        <p class="sz-muted">Берётся по категории товара. Сетка — в разделе <a href="/admin/categories">Категории</a>.</p></section></div>`;
  } else if (tab === 'cabinet') {
    const rows = CAB_KEYS();
    body = html`<section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Что видит продавец в кабинете ${tip('Отдельно для этого магазина. «Как у всех» — значение из «Настройки → Кабинеты». Массово для многих магазинов — галочками в списке продавцов.')}</h2></div>
      <form method="post" action="${base}/cabinet" class="ad-cab">
        ${[...new Set(rows.map((r) => r.group))].map((g) => html`<h3 class="ad-h3">${g}</h3>${rows.filter((r) => r.group === g).map((r) => { const o = SETTINGS.storeOverride(s.id, r.key); const all = SETTINGS.setting(r.key); return html`<div class="ad-cab-row"><span><b>${r.label}</b>${r.hint ? html`<small>${r.hint}</small>` : ''}</span>
          <div class="sz-seg sz-seg-sm">${[['', `Как у всех (${all ? 'вкл.' : 'выкл.'})`], ['1', 'Включено'], ['0', 'Выключено']].map(([v, t]) => html`<label><input type="radio" name="${r.key}" value="${v}" ${(o === undefined ? '' : o ? '1' : '0') === v ? 'checked' : ''}><span>${t}</span></label>`)}</div></div>`; })}`)}
        <div class="sz-form-foot"><input name="reason" maxlength="300" placeholder="Причина, необязательно (видно в журнале)" aria-label="Причина"><button class="sz-btn sz-btn-ink">Сохранить</button></div>
      </form></section>`;
  } else if (tab === 'products') {
    const ps = db.prepare('SELECT p.*, c.name AS cat FROM store_products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.store_id = ? ORDER BY p.updated_at DESC LIMIT 300').all(s.id);
    body = ps.length ? html`<div class="sz-card sz-table ad-t-prods">${ps.map((p) => prodRow(p))}</div>` : empty(I.box, 'Товаров нет', '');
  } else if (tab === 'orders') {
    const os = db.prepare('SELECT * FROM orders WHERE store_id = ? ORDER BY created_at DESC LIMIT 100').all(s.id);
    body = os.length ? html`<div class="sz-card sz-table ad-t-mini"><div class="sz-tr sz-th"><span>Заказ</span><span>Дата</span><span class="sz-num">Сумма</span><span>Статус</span></div>${os.map((o) => orderRow(o))}</div><a class="sz-btn sz-btn-line" href="/admin/orders?store=${s.id}">Все заказы магазина</a>` : empty(I.bag, 'Заказов нет', '');
  } else if (tab === 'money') {
    const led = S.ledger(s, {}).slice(0, 100);
    const pays = db.prepare('SELECT * FROM store_payouts WHERE store_id = ? ORDER BY created_at DESC LIMIT 20').all(s.id);
    body = html`<div class="ad-stats ad-stats-4">${[['Баланс', bal.available], ['Ждёт зачисления', bal.pending], ['Заморожено спорами', bal.frozen], ['Выведено', bal.withdrawn]].map(([t, v]) => html`<div class="sz-card ad-kpi"><small>${t}</small><b>${rub(v)}</b></div>`)}</div>
      ${pays.length ? html`<h3 class="ad-h3">Выводы</h3><div class="sz-card sz-table ad-t-mini">${pays.map((p) => html`<div class="sz-tr"><span>${fmtDT(p.created_at)}</span><span>${p.details}</span><b class="sz-num">${rub(p.amount)}</b><span>${pill({ pending: { label: 'Ждёт выплаты', tone: 'orange' }, paid: { label: 'Выплачено', tone: 'green' }, rejected: { label: 'Отклонено', tone: 'red' } }[p.status])}</span></div>`)}</div>` : ''}
      <h3 class="ad-h3">Операции</h3>
      ${led.length ? html`<div class="sz-card sz-table ad-t-ledger">${led.map((e) => html`<div class="sz-tr"><span>${fmtDT(e.created_at)}</span><span>${S.LEDGER_KIND[e.type] || e.type}</span><span class="sz-muted">${e.note || ''}${e.order_id ? html` · <a href="/admin/orders/${e.order_id}">№ ${orderNo(e.order_id)}</a>` : ''}</span><b class="sz-num ${e.amount < 0 ? 'ad-neg' : ''}">${e.amount > 0 ? '+' : ''}${rub(e.amount)}</b></div>`)}</div>` : empty(I.wallet, 'Операций нет', '')}`;
  } else if (tab === 'ads') {
    body = adsCard({ storeId: s.id, backTo: `${base}?tab=ads` });
  } else body = auditList(db.prepare("SELECT * FROM admin_audit WHERE (target_type = 'store' AND target_id = ?) OR (target_type = 'user' AND target_id = ?) ORDER BY created_at DESC, id DESC LIMIT 50").all(s.id, s.user_id));
  const custom = CAB_KEYS().filter((k) => SETTINGS.storeOverride(s.id, k.key) !== undefined).length;
  send(req, res, { title: s.name, active: 'sellers', body: html`
    <a class="ad-back" href="/admin/sellers">${I.back} Продавцы</a>
    <div class="ad-hero sz-card">
      <span class="sz-ava ad-ava-lg">${s.name.slice(0, 1).toUpperCase()}</span>
      <div class="ad-hero-t"><h1 class="sz-h1">${s.name}</h1><div class="ad-hero-m"><span class="ad-hm" data-tip="${{ active: 'Магазин открыт, товары продаются', limited: 'Покупать можно не всё: продажи ограничены поддержкой', blocked: 'Магазин закрыт поддержкой, товары не продаются', closed: 'Продавец закрыл магазин сам' }[storeState(s)] || ''}"><small>Статус</small>${pill(STORE_ST[storeState(s)])}</span><span class="ad-hm"><small>ID магазина</small>${copyId(s.id, s.id)}</span><span class="ad-hm"><small>Владелец (ник)</small><a href="/admin/users/${s.user_id}" data-tip="Открыть аккаунт владельца: ${s.email}">${A.users} ${u.nickname || s.email}</a></span><span class="ad-hm"><small>Поддержка</small><a href="/admin/support?type=seller&amp;open=seller:${s.id}" data-tip="Вся переписка магазина с поддержкой, с самого начала">${I.chat || A.head} Чат с продавцом</a></span></div>${storeState(s) !== 'active' && s.block_reason ? html`<p class="ad-warn">${s.block_reason}</p>` : ''}</div>
      <div class="ad-hero-acts">${curSwitch(req)}<button type="button" class="sz-btn ${storeState(s) === 'active' ? 'sz-btn-line' : 'sz-btn-ink'}" data-modal-open="sact">${A.shield} Ограничения и блокировка</button></div>
    </div>
    <div class="ad-stats ad-stats-5">${[['Товаров в продаже', s.products_n], ['Заказов', s.orders_n], ['Оборот', rub(s.turnover)], ['Баланс', rub(bal.available)], ['Открытых споров', s.disputes_n]].map(([t, v]) => html`<div class="sz-card ad-kpi"><small>${t}</small><b>${v}</b></div>`)}</div>
    ${tabs(base, [['user', 'Пользователь'], ['store', 'Магазин'], ['cabinet', 'Кабинет', custom || null], ['products', 'Товары', s.products_n], ['orders', 'Заказы', s.orders_n], ['money', 'Финансы'], ['ads', 'Реклама'], ['log', 'Журнал']], tab)}
    ${body}
    ${modalTpl('sact', 'Что сделать с магазином', html`<p class="ad-act-note">${I.user}<span>Аккаунт владельца как покупателя не меняется.</span><a href="/admin/users/${s.owner_user_id}">Владелец →</a></p><div class="ad-acts-list ad-acts-2">${STORE_ACTS.filter((x) => x.show(s)).map((x, i) => html`<label class="ad-act ${x.danger ? 'is-danger' : ''}"><input type="radio" name="act" value="${x.k}" ${i === 0 ? 'checked' : ''} required><span><b>${x.t}</b><small>${x.d}</small></span></label>`)}</div>
      <p class="sz-muted ad-small">Заблокировать сам аккаунт владельца, его IP или удалить аккаунт — в <a href="/admin/users/${s.user_id}">карточке пользователя</a>.</p>${reasonField()}`, `${base}/do`, 'Применить')}` });
});
adminV2.post('/sellers/:id/cabinet', form, (req, res) => {
  const s = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.params.id); const base = `/admin/sellers/${req.params.id}?tab=cabinet`;
  if (!s) return res.redirect('/admin/sellers');
  const reason = str(req.body.reason, 300);
  for (const r of CAB_KEYS()) {
    if (!(r.key in req.body)) continue;
    const v = req.body[r.key] === '' ? null : req.body[r.key] === '1'; const before = SETTINGS.storeOverride(s.id, r.key);
    if ((before === undefined ? null : before) === v) continue;
    SETTINGS.setStoreOverride(s.id, r.key, v, req.user.email);
    AC.audit(req, `Кабинет продавца: ${r.label}`, { area: 'sellers', type: 'store', id: s.id, label: s.name, reason, before: before === undefined ? 'как у всех' : before ? 'включено' : 'выключено', after: v === null ? 'как у всех' : v ? 'включено' : 'выключено' });
  }
  back(res, base, 'saved');
});
const STORE_ACTS = [
  { k: 'limit', t: 'Ограничить продажи', d: 'Товары видны, купить нельзя. Кабинет открыт, заказы доделывает.', show: (s) => storeState(s) === 'active' },
  { k: 'block', t: 'Заблокировать магазин', d: 'Товары скрыты, кабинет закрыт. Баланс сохраняется. Можно вернуть.', danger: true, show: (s) => ['active', 'limited'].includes(storeState(s)) },
  { k: 'close', t: 'Закрыть магазин навсегда', d: 'Для мошенников или по просьбе продавца. Вернуть только вручную.', danger: true, show: (s) => storeState(s) !== 'closed' },
  { k: 'active', t: 'Вернуть в работу', d: 'Снять все ограничения: товары снова продаются.', show: (s) => storeState(s) !== 'active' },
];
adminV2.post('/sellers/:id/do', form, (req, res) => {
  const s = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.params.id); const base = `/admin/sellers/${req.params.id}`;
  if (!s) return res.redirect('/admin/sellers');
  const act = STORE_ACTS.find((x) => x.k === req.body.act && x.show(s)); const reason = str(req.body.reason, 500);
  if (!act) return back(res, base, null, 'Выберите действие.');
  const st = { limit: 'limited', block: 'blocked', close: 'closed', active: 'active' }[act.k]; const t = now();
  db.prepare('UPDATE stores SET status = ?, limited_at = ?, closed_at = ?, block_reason = ? WHERE id = ?')
    .run(st === 'blocked' || st === 'closed' ? 'blocked' : 'active', st === 'limited' ? t : null, st === 'closed' ? t : null, st === 'active' ? null : reason, s.id);
  S.event(s.id, 'support', { limited: 'Продажи магазина ограничены', blocked: 'Магазин заблокирован', closed: 'Магазин закрыт площадкой', active: 'Ограничения сняты' }[st], reason);
  AC.audit(req, { limit: 'Ограничил продажи магазина', block: 'Заблокировал магазин', close: 'Закрыл магазин', active: 'Вернул магазин в работу' }[act.k], { area: 'sellers', type: 'store', id: s.id, label: s.name, reason, before: storeState(s), after: st });
  back(res, base, 'saved');
});

export const PST = { active: { label: 'В продаже', tone: 'green' }, paused: { label: 'Пауза', tone: 'gray' }, draft: { label: 'Черновик', tone: 'gray' }, archived: { label: 'Архив', tone: 'gray' } };
export const prodState = (p) => (p.mod_status === 'blocked' ? { label: 'Снят модератором', tone: 'red' } : p.mod_status === 'review' ? { label: 'На проверке', tone: 'blue' } : PST[p.status] || { label: p.status, tone: 'gray' });
export const prodRow = (p) => html`<div class="sz-tr sz-click" data-href="/admin/products/s/${p.id}">
  <a class="sz-prod" href="/admin/products/s/${p.id}">${thumb(p.image)}<span><b>${p.title}</b><small>${p.store_name ? `${p.store_name} · ` : ''}${p.cat || 'без категории'}</small></span></a>
  <span class="sz-num" data-label="Цена"><b>${rub(p.price)}</b></span><span data-label="Изменён">${fmtDT(p.updated_at)}</span><span data-label="Статус">${pill(prodState(p))}</span></div>`;
