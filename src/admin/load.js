// Админка: «Нагрузка сервера» — сколько людей на сайте, как быстро отвечает, хватает ли памяти и диска, когда пик.
import fs from 'node:fs';
import os from 'node:os';
import { db } from '../db.js';
import { html } from '../html.js';
import { config } from '../config.js';
import { lineChart } from '../seller-views.js';
import * as AC from './core.js';
import { adminV2, send } from './index.js';
import { pageHead, I, tip } from './ui.js';

const MSK = 3 * 3_600_000;
const MEM_LIMIT = Number(process.env.MEM_LIMIT_MB || 512); // Render free — 512 МБ
const mb = (b) => Math.round(b / 1048576);
const nf = (n) => new Intl.NumberFormat('ru-RU').format(Math.round(n));
const sizeTxt = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} ГБ` : `${Math.max(0, Math.round(b / 1048576 * 10) / 10)} МБ`);
const upTxt = (s) => { const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); return d ? `${d} д ${h} ч` : h ? `${h} ч ${m} мин` : `${m} мин`; };
// Зона: 0 — спокойно, 1 — пора готовиться, 2 — критично
const zone = (v, warn, crit) => (v >= crit ? 2 : v >= warn ? 1 : 0);
const ZONE = [{ t: 'Спокойно', tone: 'green' }, { t: 'Пора готовиться', tone: 'orange' }, { t: 'Критично', tone: 'red' }];

function dbInfo() {
  let file = 0; let free = null; let total = null;
  try { file = fs.statSync(config.dbPath).size; for (const ext of ['-wal', '-shm']) { try { file += fs.statSync(config.dbPath + ext).size; } catch { /* нет файла */ } } } catch { /* база в памяти */ }
  try { const st = fs.statfsSync(config.dbPath.replace(/[^/]+$/, '') || '.'); free = st.bavail * st.bsize; total = st.blocks * st.bsize; } catch { /* нет statfs */ }
  const count = (t) => { try { return db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n; } catch { return 0; } };
  const bytes = (sql) => { try { return db.prepare(sql).get().b || 0; } catch { return 0; } };
  // Картинки пока лежат прямо в базе (data:URL) — считаем, сколько места они занимают
  const img = bytes("SELECT SUM(LENGTH(images)) AS b FROM store_products") + bytes("SELECT SUM(LENGTH(value)) AS b FROM site_content") + bytes("SELECT SUM(LENGTH(images)) AS b FROM order_messages");
  return { file, free, total, img, rows: [['Пользователи', count('users')], ['Магазины', count('stores')], ['Товары продавцов', count('store_products')], ['Ключи на складе', count('store_stock')], ['Заказы', count('orders')], ['Сообщения в чатах', count('order_messages')]] };
}

adminV2.get('/load', (req, res) => {
  const { rows, online } = AC.loadNow(60);
  const last5 = rows.slice(-5); const nReq = last5.reduce((t, x) => t + x.n, 0);
  const rpm = Math.round(nReq / 5); const peakRpm = Math.max(0, ...rows.map((x) => x.n));
  const msSum = last5.reduce((t, x) => t + x.ms, 0); const avgMs = nReq ? Math.round(msSum / nReq) : 0;
  const errH = rows.reduce((t, x) => t + x.err, 0);
  const mem = process.memoryUsage(); const rss = mb(mem.rss);
  const cores = os.cpus().length || 1; const cpu = Math.round((os.loadavg()[0] / cores) * 100);
  const d = dbInfo();
  const diskPct = d.total ? Math.round(((d.total - d.free) / d.total) * 100) : 0;
  const memPct = Math.round((rss / MEM_LIMIT) * 100);
  const zones = { mem: zone(memPct, 70, 90), cpu: zone(cpu, 70, 90), ms: zone(avgMs, 400, 1500), err: zone(errH, 5, 30), disk: zone(diskPct, 75, 90) };
  const worst = Math.max(...Object.values(zones));
  const verdict = [
    ['Всё спокойно', 'Серверу хватает запаса. Ничего делать не нужно.'],
    ['Скоро пора расширять', 'Один из показателей подходит к пределу (он отмечен оранжевым). Если так держится несколько дней подряд в часы пик — переходим на тариф мощнее.'],
    ['Критическая зона', 'Сайт может тормозить или падать. Нужно поднять тариф сервера сегодня. Красным отмечено, чего не хватает.'],
  ][worst];
  // 7 дней по часам: запросы и люди; и средний профиль по часам суток — когда пик
  const since = Date.now() - 7 * 86_400_000;
  const hours = AC.loadHours(Math.floor(since / 3_600_000) * 3_600_000);
  const byHour = Array.from({ length: 24 }, () => ({ req: 0, users: 0, days: 0 }));
  hours.forEach((h) => { const k = new Date(h.hour + MSK).getUTCHours(); byHour[k].req += h.requests; byHour[k].users = Math.max(byHour[k].users, h.users); byHour[k].days += 1; });
  const hAvg = byHour.map((x) => (x.days ? Math.round(x.req / x.days) : 0));
  const hMax = Math.max(1, ...hAvg); const peak = hAvg.indexOf(Math.max(...hAvg));
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  const card = (title, value, sub, z, hint) => html`<div class="sz-card ad-kpi ad-load-k ${z != null ? `is-z${z}` : ''}"><small>${title}${hint ? tip(hint) : ''}</small><b>${value}</b><span>${sub}</span>${z != null ? html`<em class="ad-zone t-${ZONE[z].tone}">${ZONE[z].t}</em>` : ''}</div>`;
  const minuteSeries = rows.map((x) => ({ t: x.t, req: x.n, ms: x.avg }));
  send(req, res, { title: 'Нагрузка сервера', active: 'load', body: html`
    ${pageHead('Нагрузка сервера', '', 'Обновите страницу, чтобы увидеть свежие цифры. Считаем с момента последнего запуска сервера.')}
    <section class="sz-card ad-verdict is-z${worst}"><b>${verdict[0]}</b><p>${verdict[1]}</p></section>
    <div class="ad-stats ad-stats-4">
      ${card('Людей на сайте сейчас', nf(online), 'были активны за 5 минут', null, 'Уникальные посетители (по аккаунту или IP), которые открывали страницы в последние 5 минут.')}
      ${card('Запросов в минуту', nf(rpm), `пик за час: ${nf(peakRpm)}`, null, 'Сколько раз браузеры обращались к серверу за минуту (страницы, поиск, чаты). Картинки и стили не считаем.')}
      ${card('Скорость ответа', `${nf(avgMs)} мс`, 'в среднем за 5 минут', zones.ms, 'Сколько сервер думает над одной страницей. До 400 мс — быстро, больше 1,5 с — люди замечают тормоза.')}
      ${card('Ошибки сервера', nf(errH), 'за последний час', zones.err, 'Ответы с ошибкой 500 — у человека не открылась страница. В норме 0.')}
      ${card('Память', `${rss} из ${MEM_LIMIT} МБ`, `${memPct}% занято`, zones.mem, 'Оперативная память сервера. Если кончится, сервер перезапустится и все потеряют связь на минуту.')}
      ${card('Процессор', `${cpu}%`, `${cores} ${cores === 1 ? 'ядро' : cores < 5 ? 'ядра' : 'ядер'}`, zones.cpu, 'Средняя загрузка процессора за минуту. Долго выше 70% — сайт начнёт отвечать медленнее.')}
      ${card('Диск', d.total ? `${diskPct}%` : '—', d.total ? `свободно ${sizeTxt(d.free)}` : 'нет данных', d.total ? zones.disk : null, 'Место на диске сервера: база, картинки, журналы.')}
      ${card('Без перезапуска', upTxt(process.uptime()), `Node ${process.version}`, null, 'Сколько сервер работает с последнего запуска или обновления сайта.')}
    </div>
    <div class="ad-dash">
      <section class="sz-card ch-card"><div class="ch-head"><b>Запросы за последний час</b></div><div class="ch-body">${lineChart(minuteSeries, [{ key: 'req', label: 'Запросов', color: 'c0', fill: true }, { key: 'ms', label: 'Ответ', color: 'c1', unit: ' мс' }], 'min')}</div>
        <div class="ch-foot"><span class="ch-key"><i class="ch-b-c0"></i>Запросов в минуту</span><span class="ch-key"><i class="ch-b-c1"></i>Скорость ответа, мс</span></div></section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Когда пик активности</h2><span class="sz-muted">${hours.length ? `пик ${hh(peak)}–${hh((peak + 1) % 24)}` : 'по Москве, за 7 дней'}</span></div>
        ${hours.length ? html`<div class="ad-chart ad-chart-24">${hAvg.map((v, h) => html`<div class="ad-chart-c ${h === peak && v ? 'is-today' : ''}" data-tip="${hh(h)}–${hh((h + 1) % 24)}: в среднем ${nf(v)} запросов, до ${nf(byHour[h].users)} человек"><i class="h-${v ? Math.max(1, Math.round((v / hMax) * 20)) * 5 : 0}"></i><small>${h % 3 === 0 ? h : ''}</small></div>`)}</div>
          <p class="sz-muted ad-note">В часы пик не выкладываем обновления сайта и не делаем тяжёлых операций (импорт, массовые правки).</p>`
        : html`<p class="sz-muted">Данные копятся по часам. Через несколько часов работы здесь появится график.</p>`}</section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">База данных</h2><span class="sz-muted">${sizeTxt(d.file)}</span></div>
        <ul class="ad-kvlist">${d.rows.map(([t, n]) => html`<li><span>${t}</span><b>${nf(n)}</b></li>`)}
          <li><span>Картинки внутри базы ${tip('Пока фото товаров и чатов хранятся в самой базе. На боевом сервере перенесём их в отдельное хранилище, тогда база останется маленькой.')}</span><b>${sizeTxt(d.img)}</b></li></ul></section>
      <section class="sz-card"><h2 class="sz-h2">Когда пора обновлять сервер</h2>
        <ul class="ad-howto-l">
          <li><b>Память выше 70%</b> несколько дней подряд в часы пик → тариф с памятью вдвое больше.</li>
          <li><b>Ответ дольше 400 мс</b> или процессор выше 70% → больше ядер или второй сервер.</li>
          <li><b>Ошибки сервера</b> больше 5 в час → сразу пишем разработчику, это не про тариф.</li>
          <li><b>Диск занят на 75%</b> → увеличить диск или вынести картинки в хранилище.</li>
        </ul>
        <p class="sz-muted ad-note">Сейчас сайт на бесплатном Render: 512 МБ памяти и доля одного ядра. Этого хватает примерно на 20–50 человек одновременно. База стирается при каждом обновлении сайта, поэтому до запуска переезжаем на постоянный сервер.</p></section>
    </div>
    <div class="ch-tip" data-ch-tip hidden></div>` });
});
