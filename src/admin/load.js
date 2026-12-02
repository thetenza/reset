// Админка: «Нагрузка сервера» — сколько людей на сайте, как быстро отвечает, хватает ли памяти и диска, когда пик,
// и что вообще хранится на сайте (люди, магазины, товары, переписка, фото, база).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db } from '../db.js';
import { html } from '../html.js';
import { config } from '../config.js';
import { uploadsDir } from '../seller.js';
import { lineChart } from '../seller-views.js';
import * as AC from './core.js';
import { adminV2, send, params, dateInputs } from './index.js';
import { pageHead, tip, qs, bars as UIbars } from './ui.js';
import { alertsSection } from './alerts.js';

const MSK = 3 * 3_600_000; const DAY = 86_400_000; const HOUR = 3_600_000;
const MEM_LIMIT = Number(process.env.MEM_LIMIT_MB || 512); // Render free — 512 МБ
const mb = (b) => Math.round(b / 1048576);
const nf = (n) => new Intl.NumberFormat('ru-RU').format(Math.round(n || 0));
const sizeTxt = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} ГБ` : b >= 1048576 ? `${Math.round(b / 1048576 * 10) / 10} МБ` : `${Math.round((b || 0) / 1024)} КБ`);
const upTxt = (s) => { const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); return d ? `${d} д ${h} ч` : h ? `${h} ч ${m} мин` : `${m} мин`; };
const zone = (v, warn, crit) => (v >= crit ? 2 : v >= warn ? 1 : 0);
const ZONE = [{ t: 'Спокойно', tone: 'green' }, { t: 'Пора готовиться', tone: 'orange' }, { t: 'Критично', tone: 'red' }];
const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const PERIODS = { d1: ['24 часа', 1], d7: ['7 дней', 7], d30: ['30 дней', 30], d90: ['3 месяца', 91], d182: ['6 месяцев', 182], d365: ['Год', 365] };
// Разбор 11.56–11.57: у каждого графика свой период, плюс прошлые отрезки — неделя назад и прошлый Новый год
const PAST = { w1: 'Неделя назад', m1: 'Месяц назад', ny: 'Прошлый Новый год' };
function rangeOf(k, now, fallback) {
  if (PERIODS[k]) return [now - PERIODS[k][1] * DAY, now + 1, PERIODS[k][0].toLowerCase()];
  if (k === 'w1') return [now - 14 * DAY, now - 7 * DAY, 'неделю назад'];
  if (k === 'm1') return [now - 60 * DAY, now - 30 * DAY, 'месяц назад'];
  if (k === 'ny') { const d = new Date(now + MSK); const yy = d.getUTCFullYear() - 1; const a2 = Date.UTC(yy, 11, 25) - MSK; return [a2, Math.min(now + 1, a2 + 15 * DAY), `Новый год ${yy}/${String(yy + 1).slice(2)} (25.12–08.01)`]; }
  return fallback;
}
const one = (sql, ...a) => { try { return db.prepare(sql).get(...a)?.n || 0; } catch { return 0; } };

function files(dir) {
  let n = 0; let size = 0;
  try { for (const f of fs.readdirSync(dir)) { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) { n += 1; size += st.size; } } } catch { /* папки нет */ }
  return { n, size };
}
function dbInfo() {
  let file = 0; let free = null; let total = null;
  try { file = fs.statSync(config.dbPath).size; for (const ext of ['-wal', '-shm']) { try { file += fs.statSync(config.dbPath + ext).size; } catch { /* нет файла */ } } } catch { /* база в памяти */ }
  try { const st = fs.statfsSync(path.dirname(config.dbPath)); free = st.bavail * st.bsize; total = st.blocks * st.bsize; } catch { /* нет statfs */ }
  return { file, free, total };
}
// Разбор 11.59: фото и файлы по местам — товары, чаты, споры, поддержка, логотипы, аватары, категории, главная, ошибки.
// Файлы лежат в одной папке, поэтому смотрим, где в базе на них ссылки (/u/имя), и считаем их размер.
const FILE_SRC = [
  ['Фото товаров', 'SELECT image AS v FROM store_products WHERE image LIKE ?'],
  ['Фото в чатах заказов', 'SELECT images AS v FROM order_messages WHERE images LIKE ?'],
  ['Фото в спорах', 'SELECT images AS v FROM case_msgs WHERE images LIKE ?'],
  ['Фото в поддержке продавцов', 'SELECT images AS v FROM store_support WHERE images LIKE ?'],
  ['Логотипы магазинов', 'SELECT logo AS v FROM stores WHERE logo LIKE ?'],
  ['Аватары', 'SELECT avatar AS v FROM users WHERE avatar LIKE ?'],
  ['Обложки категорий', 'SELECT cover AS v FROM categories WHERE cover LIKE ?'],
  ['Баннеры и плитки главной', 'SELECT value AS v FROM site_content WHERE value LIKE ?'],
  ['Скриншоты ошибок', 'SELECT image AS v FROM bug_reports WHERE image LIKE ?'],
];
function filesByPlace() {
  const seen = new Set(); const out = [];
  for (const [label, sql] of FILE_SRC) {
    let n = 0; let size = 0;
    try { for (const r of db.prepare(sql).all('%/u/%')) for (const m of String(r.v).matchAll(/\/u\/([\w.-]+)/g)) { if (seen.has(m[1])) continue; seen.add(m[1]); n += 1; try { size += fs.statSync(path.join(uploadsDir, m[1])).size; } catch { /* файл в архиве */ } } } catch { /* таблицы нет */ }
    out.push([label, n ? `${nf(n)} · ${sizeTxt(size)}` : '0']);
  }
  const arch = files(path.join(uploadsDir, 'archive'));
  if (arch.n) out.push(['Старые фото чатов в архиве', `${nf(arch.n)} · ${sizeTxt(arch.size)}`]);
  return out;
}
// Что хранится на сайте: группы показателей
function inventory(a, b) {
  const t = Date.now(); const up = files(uploadsDir);
  return [
    ['Люди', [['Пользователей всего', one('SELECT COUNT(*) AS n FROM users WHERE deleted_by_admin_at IS NULL')], ['Новых за период', one('SELECT COUNT(*) AS n FROM users WHERE created_at >= ? AND created_at < ?', a, b)],
      ['Входили за период', one('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE last_seen_at >= ? AND last_seen_at < ?', a, b)], ['Открытых сессий', one('SELECT COUNT(*) AS n FROM sessions WHERE revoked_at IS NULL AND expires_at > ?', t)],
      ['Заблокировано', one('SELECT COUNT(*) AS n FROM users WHERE blocked_at IS NOT NULL OR buyer_blocked_at IS NOT NULL')], ['Заблокированных IP', one('SELECT COUNT(*) AS n FROM blocked_ips')]]],
    ['Магазины', [['Всего', one('SELECT COUNT(*) AS n FROM stores')], ['Работают', one("SELECT COUNT(*) AS n FROM stores WHERE status = 'active' AND limited_at IS NULL AND closed_at IS NULL")],
      ['Ограничены или заблокированы', one("SELECT COUNT(*) AS n FROM stores WHERE status <> 'active' OR limited_at IS NOT NULL OR closed_at IS NOT NULL")], ['Новых за период', one('SELECT COUNT(*) AS n FROM stores WHERE created_at >= ? AND created_at < ?', a, b)]]],
    ['Товары', [['Всего', one('SELECT COUNT(*) AS n FROM store_products')], ['В продаже', one("SELECT COUNT(*) AS n FROM store_products WHERE status = 'active' AND COALESCE(mod_status, '') <> 'blocked'")],
      ['На проверке', one("SELECT COUNT(*) AS n FROM store_products WHERE mod_status = 'review'")], ['Ключей на складе', one('SELECT COUNT(*) AS n FROM store_stock WHERE sold_at IS NULL')]]],
    ['Заказы', [['Всего', one('SELECT COUNT(*) AS n FROM orders')], ['Оплачено за период', one('SELECT COUNT(*) AS n FROM orders WHERE paid_at IS NOT NULL AND created_at >= ? AND created_at < ?', a, b)],
      ['Открытых споров', one("SELECT COUNT(*) AS n FROM order_disputes WHERE status = 'open'")], ['Отзывов', one('SELECT COUNT(*) AS n FROM order_reviews')]]],
    ['Переписка', [['Диалогов по заказам', one('SELECT COUNT(DISTINCT order_id) AS n FROM order_messages')], ['Сообщений в чатах заказов', one('SELECT COUNT(*) AS n FROM order_messages')],
      ['Сообщений поддержки', one('SELECT COUNT(*) AS n FROM store_support') + one('SELECT COUNT(*) AS n FROM ticket_replies') + one('SELECT COUNT(*) AS n FROM case_msgs') + one('SELECT COUNT(*) AS n FROM tickets')],
      ['Сообщений за период', one('SELECT COUNT(*) AS n FROM order_messages WHERE created_at >= ? AND created_at < ?', a, b)]]],
    ['Фото и файлы', [['Всего файлов', up.n], ['Занимают места', sizeTxt(up.size)], ...filesByPlace(), ['Средний размер фото', up.n ? sizeTxt(up.size / up.n) : '—']]],
  ];
}

// DEMO: история нагрузки за 30 дней, чтобы на предпросмотре были видны графики (см. LAUNCH-TODO). Настоящие часы не трогает
function demoHistory() {
  if (!config.demo || one('SELECT COUNT(*) AS n FROM load_hours') >= 48) return;
  const ins = db.prepare('INSERT OR IGNORE INTO load_hours (hour, requests, errors, ms_sum, ms_max, peak_rpm, mem_mb, users) VALUES (?,?,?,?,?,?,?,?)');
  const h0 = Math.floor(Date.now() / HOUR) * HOUR;
  for (let i = 30 * 24; i > 2; i -= 1) {
    const h = h0 - i * HOUR; const dt = new Date(h + MSK); const hr = dt.getUTCHours(); const wd = dt.getUTCDay();
    const curve = [2, 1, 1, 1, 1, 2, 4, 7, 10, 12, 14, 15, 16, 17, 18, 20, 24, 30, 38, 44, 46, 40, 26, 10][hr];
    const k = (wd === 0 || wd === 6 ? 1.35 : 1) * (1 + ((h / HOUR) % 7) / 20) * (1 + (30 * 24 - i) / 1500);
    const users = Math.round(curve * k); const req = users * 28 + ((h / HOUR) % 13);
    ins.run(h, req, (h / HOUR) % 97 === 0 ? 2 : 0, req * (60 + curve), 300 + curve * 6, Math.round(req / 40), 90 + curve, users);
  }
}
adminV2.get('/load', (req, res) => {
  demoHistory();
  const P = params(req.query, ['p', 'from', 'to']); const base = '/admin/load';
  const now = Date.now();
  const custom = /^\d{4}-\d{2}-\d{2}$/.test(P.from) || /^\d{4}-\d{2}-\d{2}$/.test(P.to);
  const key = PERIODS[P.p] ? P.p : 'd7';
  const a = custom && P.from ? Date.parse(`${P.from}T00:00:00+03:00`) : now - PERIODS[key][1] * DAY;
  const b = custom && P.to ? Date.parse(`${P.to}T00:00:00+03:00`) + DAY : now + 1;
  // Сейчас
  const { rows, online } = AC.loadNow(60);
  const last5 = rows.slice(-5); const nReq = last5.reduce((t, x) => t + x.n, 0);
  const rpm = Math.round(nReq / 5); const peakRpm = Math.max(0, ...rows.map((x) => x.n));
  const avgMs = nReq ? Math.round(last5.reduce((t, x) => t + x.ms, 0) / nReq) : 0;
  const errH = rows.reduce((t, x) => t + x.err, 0);
  const rss = mb(process.memoryUsage().rss); const memPct = Math.round((rss / MEM_LIMIT) * 100);
  const cores = os.cpus().length || 1; const cpu = Math.round((os.loadavg()[0] / cores) * 100);
  const d = dbInfo(); const diskPct = d.total ? Math.round(((d.total - d.free) / d.total) * 100) : 0;
  const zones = { mem: zone(memPct, 70, 90), cpu: zone(cpu, 70, 90), ms: zone(avgMs, 400, 1500), err: zone(errH, 5, 30), disk: zone(diskPct, 75, 90) };
  const worst = Math.max(...Object.values(zones));
  const verdict = [['Всё спокойно', 'Серверу хватает запаса. Ничего делать не нужно.'],
    ['Скоро пора расширять', 'Один из показателей подходит к пределу (отмечен оранжевым). Если так держится несколько дней подряд в часы пик, переходим на тариф мощнее.'],
    ['Критическая зона', 'Сайт может тормозить или падать. Нужно поднять тариф сервера сегодня. Красным отмечено, чего не хватает.']][worst];
  // За период: по дням и по часам суток
  const hours = AC.loadHours(Math.floor(a / HOUR) * HOUR).filter((h) => h.hour < b);
  const days = new Map();
  hours.forEach((h) => { const k = Math.floor((h.hour + MSK) / DAY) * DAY - MSK; const x = days.get(k) || { t: k, req: 0, users: 0, err: 0, ms: 0, mem: 0 }; x.req += h.requests; x.users = Math.max(x.users, h.users); x.err += h.errors; x.ms += h.ms_sum; x.mem = Math.max(x.mem, h.mem_mb); days.set(k, x); });
  const daySeries = []; for (let t = Math.floor((a + MSK) / DAY) * DAY - MSK; t < b; t += DAY) { const x = days.get(t) || { t, req: 0, users: 0, err: 0, ms: 0, mem: 0 }; daySeries.push({ ...x, ms: x.req ? Math.round(x.ms / x.req) : 0 }); }
  const byHour = Array.from({ length: 24 }, () => ({ req: 0, users: 0, n: 0 }));
  const byWd = Array.from({ length: 7 }, () => ({ req: 0, n: new Set() }));
  hours.forEach((h) => { const dt = new Date(h.hour + MSK); const k = dt.getUTCHours(); byHour[k].req += h.requests; byHour[k].users = Math.max(byHour[k].users, h.users); byHour[k].n += 1; const w = dt.getUTCDay(); byWd[w].req += h.requests; byWd[w].n.add(Math.floor((h.hour + MSK) / DAY)); });
  const hAvg = byHour.map((x) => (x.n ? Math.round(x.req / x.n) : 0)); const hMax = Math.max(1, ...hAvg); const peak = hAvg.indexOf(Math.max(...hAvg));
  const wOrder = [1, 2, 3, 4, 5, 6, 0]; const wAvg = wOrder.map((w) => (byWd[w].n.size ? Math.round(byWd[w].req / byWd[w].n.size) : 0)); const wMax = Math.max(1, ...wAvg); const wPeak = wAvg.indexOf(Math.max(...wAvg));
  const peakDay = daySeries.reduce((m, x) => (x.users > (m?.users || 0) ? x : m), null);
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  // Свой период у графика: выпадающий список в шапке (параметр c_<имя>), по умолчанию — общий период страницы
  const own = (name) => { const k = req.query[`c_${name}`]; return PERIODS[k] || PAST[k] ? k : ''; };
  const pickFor = (name) => { const cur = own(name); const href = (k) => qs(base, { ...L, ...Object.fromEntries(Object.keys(req.query).filter((x) => x.startsWith('c_')).map((x) => [x, req.query[x]])), [`c_${name}`]: k });
    return html`<select data-go class="ad-ch-per" aria-label="Период графика"><option value="${href('')}">Как у страницы</option>${Object.entries(PERIODS).map(([k, [t]]) => html`<option value="${href(k)}" ${cur === k ? 'selected' : ''}>${t}</option>`)}<optgroup label="Прошлое">${Object.entries(PAST).map(([k, t]) => html`<option value="${href(k)}" ${cur === k ? 'selected' : ''}>${t}</option>`)}</optgroup></select>`; };
  const statFor = (name) => {
    const [ca, cb, lbl] = own(name) ? rangeOf(own(name), now) : [a, b, custom ? 'выбранный период' : PERIODS[key][0].toLowerCase()];
    const hs = AC.loadHours(Math.floor(ca / HOUR) * HOUR).filter((h) => h.hour < cb);
    const bh = Array.from({ length: 24 }, () => ({ req: 0, users: 0, n: 0 })); const bw = Array.from({ length: 7 }, () => ({ req: 0, n: new Set() }));
    hs.forEach((h) => { const dt = new Date(h.hour + MSK); const k = dt.getUTCHours(); bh[k].req += h.requests; bh[k].users = Math.max(bh[k].users, h.users); bh[k].n += 1; const w = dt.getUTCDay(); bw[w].req += h.requests; bw[w].n.add(Math.floor((h.hour + MSK) / DAY)); });
    const dm = new Map(); hs.forEach((h) => { const k = Math.floor((h.hour + MSK) / DAY) * DAY - MSK; const x = dm.get(k) || { t: k, req: 0, users: 0, err: 0, ms: 0, mem: 0 }; x.req += h.requests; x.users = Math.max(x.users, h.users); x.err += h.errors; x.ms += h.ms_sum; x.mem = Math.max(x.mem, h.mem_mb); dm.set(k, x); });
    const ds = []; for (let t = Math.floor((ca + MSK) / DAY) * DAY - MSK; t < cb; t += DAY) { const x = dm.get(t) || { t, req: 0, users: 0, err: 0, ms: 0, mem: 0 }; ds.push({ ...x, ms: x.req ? Math.round(x.ms / x.req) : 0 }); }
    return { bh, bw, ds, lbl, n: hs.length };
  };
  const bars = (vals, max, labels, tips, hot) => html`<div class="ad-chart ad-chart-${vals.length}">${vals.map((v, i) => html`<div class="ad-chart-c ${i === hot && v ? 'is-today' : ''}" data-tip="${tips[i]}"><i class="h-${v ? Math.max(1, Math.round((v / max) * 20)) * 5 : 0}"></i><small>${labels[i]}</small></div>`)}</div>`;
  const card = (title, value, sub, z, hint) => html`<div class="sz-card ad-load-k ${z != null ? `is-z${z}` : ''}"><div class="ad-load-t">${title}${hint ? tip(hint) : ''}${z != null ? html`<em class="ad-zone t-${ZONE[z].tone}">${ZONE[z].t}</em>` : ''}</div><b>${value}</b><span>${sub}</span></div>`;
  const inv = inventory(a, b);
  const L = { p: custom ? '' : key, from: P.from, to: P.to };
  send(req, res, { title: 'Нагрузка сервера', active: 'load', body: html`
    ${pageHead('Нагрузка сервера', '', 'Сейчас — живые цифры с последнего запуска сервера. Ниже — история за выбранный период и всё, что хранится на сайте.')}
    <section class="sz-card ad-verdict is-z${worst}"><b>${verdict[0]}</b><p>${verdict[1]}</p></section>
    <h2 class="sz-h2 ad-h2">Сейчас</h2>
    <div class="ad-stats ad-stats-4">
      ${card('Людей на сайте', nf(online), 'активны за 5 минут', null, 'Уникальные посетители (по аккаунту или IP), которые открывали страницы в последние 5 минут.')}
      ${card('Запросов в минуту', nf(rpm), `пик за час: ${nf(peakRpm)}`, null, 'Сколько раз браузеры обращались к серверу за минуту (страницы, поиск, чаты). Картинки и стили не считаем.')}
      ${card('Скорость ответа', `${nf(avgMs)} мс`, 'в среднем за 5 минут', zones.ms, 'Сколько сервер думает над одной страницей. До 400 мс — быстро, больше 1,5 с — люди замечают тормоза.')}
      ${card('Ошибки сервера', nf(errH), 'за последний час', zones.err, 'Ответы с ошибкой 500: у человека не открылась страница. В норме 0.')}
      ${card('Память', `${rss} из ${MEM_LIMIT} МБ`, `${memPct}% занято`, zones.mem, 'Оперативная память. Если кончится, сервер перезапустится и все потеряют связь на минуту.')}
      ${card('Процессор', `${cpu}%`, `${cores} ${cores === 1 ? 'ядро' : cores < 5 ? 'ядра' : 'ядер'}`, zones.cpu, 'Средняя загрузка процессора за минуту. Долго выше 70% — сайт начнёт отвечать медленнее.')}
      ${card('Диск', d.total ? `${diskPct}%` : '—', d.total ? `свободно ${sizeTxt(d.free)}` : 'нет данных', d.total ? zones.disk : null, 'Место на диске сервера: база, фото, журналы.')}
      ${card('База данных', sizeTxt(d.file), `сервер работает ${upTxt(process.uptime())}`, null, 'Размер файла базы. Сервер перезапускается при каждом обновлении сайта.')}
    </div>
    <section class="sz-card ch-card ad-load-live"><div class="ch-head"><b>Последний час, по минутам</b></div><div class="ch-body">${lineChart(rows.map((x) => ({ t: x.t, req: x.n, ms: x.avg })), [{ key: 'req', label: 'Запросов', color: 'c0', fill: true }, { key: 'ms', label: 'Ответ', color: 'c1', unit: ' мс' }], 'min')}</div>
      <div class="ch-foot"><span class="ch-key"><i class="ch-b-c0"></i>Запросов в минуту</span><span class="ch-key"><i class="ch-b-c1"></i>Скорость ответа, мс</span></div></section>

    <div class="ad-h2-row"><h2 class="sz-h2 ad-h2">История и пики</h2>
      <form class="sz-filters" method="get" action="${base}">
        <div class="sz-seg">${Object.entries(PERIODS).map(([k, [t]]) => html`<a href="${qs(base, { p: k })}" class="${!custom && key === k ? 'is-on' : ''}">${t}</a>`)}</div>
        ${dateInputs(P)}${custom ? html`<a class="sz-btn sz-btn-ghost" href="${base}">Сбросить</a>` : ''}</form></div>
    ${hours.length ? (() => { const su = statFor('u'); const sr = statFor('r'); const sm = statFor('m'); const se = statFor('e'); const sp = statFor('p'); const sw = statFor('w');
      const pd = su.ds.reduce((m, x) => (x.users > (m?.users || 0) ? x : m), null);
      const hAv = sp.bh.map((x) => (x.n ? Math.round(x.req / x.n) : 0)); const pk = hAv.indexOf(Math.max(...hAv));
      const wAv = wOrder.map((w) => (sw.bw[w].n.size ? Math.round(sw.bw[w].req / sw.bw[w].n.size) : 0)); const wPk = wAv.indexOf(Math.max(...wAv));
      const head = (t, name, s) => html`<div class="ch-head"><b>${t}</b><span class="ad-ch-r"><small class="sz-muted">${s.lbl}</small>${pickFor(name)}</span></div>`;
      const fmtK = (v) => (v >= 10000 ? `${Math.round(v / 1000)}к` : v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')}к` : nf(v));
      return html`<div class="ad-dash">
      <section class="sz-card ch-card">${head('Люди на сайте по дням', 'u', su)}<div class="ch-body">${lineChart(su.ds, [{ key: 'users', label: 'Людей в пиковый час', color: 'c0', fill: true }], 'day')}</div>
        <div class="ch-foot">${pd?.users ? html`Самый загруженный день: <b>${new Date(pd.t + MSK).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</b>, до ${nf(pd.users)} человек в час` : 'Данных за этот период нет'}</div></section>
      <section class="sz-card ch-card">${head('Запросы по дням', 'r', sr)}<div class="ch-body">${lineChart(sr.ds, [{ key: 'req', label: 'Запросов', color: 'c2', fill: true }], 'day')}</div>
        <div class="ch-foot">Всего за период: <b>${nf(sr.ds.reduce((t, x) => t + x.req, 0))}</b></div></section>
      <section class="sz-card ch-card">${head('Скорость ответа по дням', 'e', se)}<div class="ch-body">${lineChart(se.ds, [{ key: 'ms', label: 'Средний ответ', color: 'c1', unit: ' мс' }], 'day')}</div>
        <div class="ch-foot">Ошибок сервера за период: <b>${nf(se.ds.reduce((t, x) => t + x.err, 0))}</b></div></section>
      <section class="sz-card ch-card">${head('Память по дням', 'm', sm)}<div class="ch-body">${lineChart(sm.ds, [{ key: 'mem', label: 'Пик памяти', color: 'c0', unit: ' МБ' }], 'day')}</div>
        <div class="ch-foot">Предел тарифа: <b>${MEM_LIMIT} МБ</b>. Выше 70% (${Math.round(MEM_LIMIT * 0.7)} МБ) — пора расширять</div></section>
      <section class="sz-card ch-card">${head('Часы пик', 'p', sp)}<div class="ch-body">
        ${UIbars(hAv.map((v, h) => ({ v, label: h % 3 === 0 ? hh(h) : '', tip: `${hh(h)}–${hh((h + 1) % 24)}: в среднем ${nf(v)} запросов в час, до ${nf(sp.bh[h].users)} человек`, hot: h === pk && v })), { fmt: fmtK })}</div>
        <div class="ch-foot">${sp.n ? html`Пик: <b>${hh(pk)}–${hh((pk + 1) % 24)}</b> по Москве. В это время не выкладываем обновления и не делаем импорт.` : 'Данных за этот период нет'}</div></section>
      <section class="sz-card ch-card">${head('Дни недели', 'w', sw)}<div class="ch-body">
        ${UIbars(wAv.map((v, i) => ({ v, label: WD[wOrder[i]], tip: `${WD[wOrder[i]]}: в среднем ${nf(v)} запросов за день (${sw.lbl})`, hot: i === wPk && v })), { fmt: fmtK })}</div>
        <div class="ch-foot">${sw.n ? html`Среднее за один день недели ${sw.lbl}. Больше всего: <b>${WD[wOrder[wPk]]}</b>` : 'Данных за этот период нет'}</div></section>
    </div>`; })() : html`<section class="sz-card"><p class="sz-muted">За этот период данных нет. История копится по часам с момента запуска сервера.</p></section>`}

    <h2 class="sz-h2 ad-h2">Что хранится на сайте</h2>
    <div class="ad-inv">${inv.map(([title, list]) => html`<section class="sz-card"><h3 class="ad-inv-h">${title}</h3><ul class="ad-kvlist">${list.map(([t, v]) => html`<li><span>${t}</span><b>${typeof v === 'number' ? nf(v) : v}</b></li>`)}</ul></section>`)}</div>

    ${alertsSection()}
    <section class="sz-card ad-howto"><h2 class="sz-h2">Когда пора обновлять сервер</h2>
      <ul class="ad-howto-l">
        <li><b>Память выше 70%</b> несколько дней подряд в часы пик → тариф с памятью вдвое больше.</li>
        <li><b>Ответ дольше 400 мс</b> или процессор выше 70% → больше ядер или второй сервер.</li>
        <li><b>Ошибки сервера</b> больше 5 в час → сразу пишем разработчику, это не про тариф.</li>
        <li><b>Диск занят на 75%</b> → увеличить диск или вынести фото в отдельное хранилище.</li>
      </ul>
      <p class="sz-muted ad-note">Сейчас сайт на бесплатном Render: 512 МБ памяти и доля одного ядра, это примерно 20–50 человек одновременно. База стирается при каждом обновлении сайта, поэтому до запуска переезжаем на постоянный сервер.</p></section>
    <div class="ch-tip" data-ch-tip hidden></div>` });
});
