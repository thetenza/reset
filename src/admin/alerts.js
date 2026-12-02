// Экстренный маячок: раз в минуту сравнивает нагрузку с порогами (Настройки → Маячок) и пишет в Telegram.
// Токен бота и чат хранятся в базе (не в репозитории). Можно задать и переменными TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID на сервере.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db } from '../db.js';
import { html } from '../html.js';
import { config } from '../config.js';
import { setting } from '../settings.js';
import * as AC from './core.js';
import { adminV2, form, back, str, send, params, paginate } from './index.js';
import { fmtDT, tip, pageHead, I, qs, pager } from './ui.js';
import { ctl } from './platform.js';
import { REGISTRY } from '../settings.js';

db.exec(`CREATE TABLE IF NOT EXISTS load_alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, metric TEXT NOT NULL, value REAL, lim REAL, sent INTEGER NOT NULL DEFAULT 0, note TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS alert_cfg (key TEXT PRIMARY KEY, value TEXT);`);

const MEM_LIMIT = Number(process.env.MEM_LIMIT_MB || 512);
const HOUR = 3_600_000;
const cfg = (k) => db.prepare('SELECT value FROM alert_cfg WHERE key = ?').get(k)?.value || null;
const setCfg = (k, v) => (v == null ? db.prepare('DELETE FROM alert_cfg WHERE key = ?').run(k) : db.prepare('INSERT INTO alert_cfg (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v)));
const token = () => cfg('tg_token') || process.env.TELEGRAM_BOT_TOKEN || null;
const chat = () => cfg('tg_chat') || process.env.TELEGRAM_CHAT_ID || null;

export const METRICS = {
  mem: ['Память', 'alert_mem_pct', '%'],
  cpu: ['Процессор', 'alert_cpu_pct', '%'],
  ms: ['Скорость ответа', 'alert_ms', ' мс'],
  err: ['Ошибки сервера за час', 'alert_err_hour', ''],
  disk: ['Диск', 'alert_disk_pct', '%'],
  online: ['Людей на сайте', 'alert_online', ''],
};

export function snapshot() {
  const { rows, online } = AC.loadNow(60);
  const last5 = rows.slice(-5); const n5 = last5.reduce((t, x) => t + x.n, 0);
  let disk = 0;
  try { const st = fs.statfsSync(path.dirname(config.dbPath)); disk = Math.round(((st.blocks - st.bavail) / st.blocks) * 100); } catch { /* нет statfs */ }
  return {
    mem: Math.round((process.memoryUsage().rss / 1048576 / MEM_LIMIT) * 100),
    cpu: Math.round((os.loadavg()[0] / (os.cpus().length || 1)) * 100),
    ms: n5 ? Math.round(last5.reduce((t, x) => t + x.ms, 0) / n5) : 0,
    err: rows.reduce((t, x) => t + x.err, 0),
    disk,
    online,
  };
}

async function tg(text) {
  const t = token(); const c = chat();
  if (!t || !c) return { ok: false, error: 'Telegram не подключён' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${t}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: c, text, disable_web_page_preview: true }), signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => ({}));
    return j.ok ? { ok: true } : { ok: false, error: j.description || `Telegram ответил ${r.status}` };
  } catch (e) { return { ok: false, error: `Нет связи с Telegram: ${e.message}` }; }
}

// Проверка раз в минуту. Один показатель — не чаще раза в час.
export async function checkAlerts(now = Date.now()) {
  if (!setting('alert_enabled')) return [];
  const s = snapshot(); const fired = [];
  for (const [k, [label, key, unit]] of Object.entries(METRICS)) {
    const lim = Number(setting(key)); if (!lim) continue;
    if (s[k] <= lim) continue;
    const last = db.prepare('SELECT created_at FROM load_alerts WHERE metric = ? ORDER BY id DESC LIMIT 1').get(k);
    if (last && last.created_at > now - HOUR) continue;
    fired.push(`${label}: ${s[k]}${unit} (порог ${lim}${unit})`);
    db.prepare('INSERT INTO load_alerts (metric, value, lim, created_at) VALUES (?,?,?,?)').run(k, s[k], lim, now);
  }
  if (!fired.length) return fired;
  const r = await tg(`🚨 ${config.brand}: нагрузка у предела\n\n${fired.join('\n')}\n\nПодробно: ${config.baseUrl || ''}/admin/load`);
  db.prepare('UPDATE load_alerts SET sent = ?, note = ? WHERE created_at = ?').run(r.ok ? 1 : 0, r.ok ? null : r.error, now);
  return fired;
}
if (process.env.NODE_ENV !== 'test') setInterval(() => { checkAlerts().catch(() => {}); }, 60_000).unref();

export const recentAlerts = (ms = HOUR) => { try { return db.prepare('SELECT COUNT(*) AS n FROM load_alerts WHERE created_at > ?').get(Date.now() - ms).n; } catch { return 0; } };

// Блок на странице «Нагрузка сервера»
export function alertsSection() {
  const lim = Math.max(1, Number(setting('admin_beacon_feed')) || 5);
  const list = db.prepare('SELECT * FROM load_alerts ORDER BY created_at DESC, id DESC LIMIT ?').all(lim);
  const total = db.prepare('SELECT COUNT(*) AS n FROM load_alerts').get().n;
  const linked = Boolean(token() && chat());
  const keys = ['alert_enabled', ...Object.values(METRICS).map((m) => m[1])];
  return html`<section class="sz-card ad-alerts" id="alerts">
    <div class="sz-card-h"><h2 class="sz-h2">Экстренный маячок ${tip('Раз в минуту сравнивает нагрузку с порогами. Если показатель выше, присылает сообщение в Telegram. По одному показателю — не чаще раза в час.')}</h2>
      <span class="ad-zone t-${linked && setting('alert_enabled') ? 'green' : 'orange'}">${!setting('alert_enabled') ? 'Выключен' : linked ? 'Следит' : 'Telegram не подключён'}</span></div>
    <div class="ad-alerts-g">
      <div class="ad-sets ad-sets-in">${keys.map((k) => { const r = REGISTRY[k]; return html`<div class="ad-set"><span class="ad-set-t"><b>${r.label}</b></span><span class="ad-set-c">${ctl(k, r, setting(k))}</span></div>`; })}</div>
      <div class="ad-alerts-r">
        <h3 class="ad-inv-h">Куда присылать</h3>
        ${linked ? html`<p class="ad-tg-ok">Сообщения приходят в Telegram${cfg('tg_name') ? html`: <b>${cfg('tg_name')}</b>` : ''}.</p>
          <div class="ad-row-btns"><form method="post" action="/admin/load/alerts/test"><button class="sz-btn sz-btn-line">Прислать проверку</button></form>
          <form method="post" action="/admin/load/alerts/unlink" data-confirm="Отключить Telegram? Маячок перестанет присылать сообщения."><button class="sz-btn sz-btn-ghost">Отключить</button></form></div>`
        : html`<ol class="ad-steps-s">
            <li>В Telegram откройте <b>@BotFather</b>, отправьте <code>/newbot</code> и придумайте имя. Он пришлёт токен.</li>
            <li>Вставьте токен сюда и сохраните.</li>
            <li>Откройте своего бота, нажмите «Старт», затем «Найти мой чат».</li></ol>
          <form method="post" action="/admin/load/alerts/token" class="ad-tg-f"><input name="token" placeholder="${token() ? 'Токен сохранён. Вставьте новый, чтобы заменить' : '123456789:AAH… токен бота'}" autocomplete="off" aria-label="Токен бота"><button class="sz-btn sz-btn-ink">Сохранить</button></form>
          ${token() ? html`<form method="post" action="/admin/load/alerts/link"><button class="sz-btn sz-btn-line">Найти мой чат</button></form>` : ''}`}
        <h3 class="ad-inv-h">Последние срабатывания</h3>
        ${list.length ? html`<ul class="ad-kvlist ad-feed">${list.map((a, i) => html`<li class="f-${Math.min(4, Math.floor((i * 5) / lim))}"><span>${METRICS[a.metric]?.[0] || a.metric}: ${a.value}${METRICS[a.metric]?.[2] || ''} при пороге ${a.lim}${METRICS[a.metric]?.[2] || ''}${a.note ? html` <small class="sz-muted">(${a.note})</small>` : ''}</span><b>${fmtDT(a.created_at)}</b></li>`)}</ul>
          ${total > list.length ? html`<a class="sz-btn sz-btn-line ad-btn-xs" href="/admin/load/alerts">Показать все (${total})</a>` : ''}`
          : html`<p class="sz-muted">Пока не срабатывал.</p>`}
      </div></div></section>`;
}

// Разбор 11.60: журнал всех срабатываний маячка
adminV2.get('/load/alerts', (req, res) => {
  const P = params(req.query, ['m', 'page', 'size']); const base = '/admin/load/alerts';
  let list = db.prepare('SELECT * FROM load_alerts ORDER BY created_at DESC, id DESC LIMIT 5000').all();
  if (METRICS[P.m]) list = list.filter((a) => a.metric === P.m);
  const d = paginate(list, P, [50, 100]);
  send(req, res, { title: 'Журнал маячка', active: 'load', body: html`${pageHead('Журнал маячка', html`<a class="sz-btn sz-btn-line" href="/admin/load#alerts">${I.chevL} Нагрузка сервера</a>`, 'Каждое срабатывание: что превысило порог, когда, и ушло ли сообщение в Telegram.')}
    <nav class="ad-chips ad-chips-lg"><a class="ad-chip-f ${!P.m ? 'is-on' : ''}" href="${base}">Все</a>${Object.entries(METRICS).map(([k, [t]]) => html`<a class="ad-chip-f ${P.m === k ? 'is-on' : ''}" href="${qs(base, { m: k })}">${t}</a>`)}</nav>
    ${d.list.length ? html`<div class="sz-card sz-table ad-t-alerts"><div class="sz-tr sz-th"><span>Когда</span><span>Что</span><span class="sz-num">Было</span><span class="sz-num">Порог</span><span>Telegram</span></div>
      ${d.list.map((a) => html`<div class="sz-tr"><span>${fmtDT(a.created_at)}</span><span>${METRICS[a.metric]?.[0] || a.metric}${a.note ? html`<small class="sz-muted ad-block">${a.note}</small>` : ''}</span><b class="sz-num">${a.value}${METRICS[a.metric]?.[2] || ''}</b><span class="sz-num">${a.lim}${METRICS[a.metric]?.[2] || ''}</span><span>${a.sent ? 'Отправлено' : html`<span class="sz-muted">Не отправлено</span>`}</span></div>`)}</div>${pager(base, { ...P, page: '' }, d, [50, 100])}`
      : html`<section class="sz-card"><p class="sz-muted">Срабатываний нет.</p></section>`}` });
});
adminV2.post('/load/alerts/token', form, (req, res) => {
  const t = str(req.body.token, 120).trim();
  if (!/^\d{5,}:[\w-]{20,}$/.test(t)) return back(res, '/admin/load#alerts', null, 'Это не похоже на токен. Он выглядит так: 123456789:AAH…');
  setCfg('tg_token', t); AC.audit(req, 'Подключил бота маячка', { area: 'settings' });
  back(res, '/admin/load#alerts', 'saved');
});
adminV2.post('/load/alerts/link', form, async (req, res) => {
  const t = token(); if (!t) return back(res, '/admin/load#alerts', null, 'Сначала сохраните токен бота');
  try {
    const j = await (await fetch(`https://api.telegram.org/bot${t}/getUpdates`, { signal: AbortSignal.timeout(8000) })).json();
    const m = (j.result || []).map((u) => u.message || u.my_chat_member).filter(Boolean).pop();
    if (!m) return back(res, '/admin/load#alerts', null, 'Бот пока не получил сообщений. Откройте его в Telegram и нажмите «Старт».');
    setCfg('tg_chat', m.chat.id); setCfg('tg_name', m.chat.username ? `@${m.chat.username}` : m.chat.first_name || m.chat.title || '');
    await tg('✅ Маячок подключён. Сюда придут сообщения, если сайту станет тяжело.');
    AC.audit(req, 'Подключил Telegram маячка', { area: 'settings' });
    back(res, '/admin/load#alerts', 'saved');
  } catch (e) { back(res, '/admin/load#alerts', null, `Нет связи с Telegram: ${e.message}`); }
});
adminV2.post('/load/alerts/test', form, async (req, res) => {
  const s = snapshot();
  const r = await tg(`Проверка маячка ${config.brand}. Сейчас: память ${s.mem}%, процессор ${s.cpu}%, ответ ${s.ms} мс, людей ${s.online}.`);
  back(res, '/admin/load#alerts', r.ok && 'saved', r.error);
});
adminV2.post('/load/alerts/unlink', form, (req, res) => {
  ['tg_token', 'tg_chat', 'tg_name'].forEach((k) => setCfg(k, null));
  AC.audit(req, 'Отключил Telegram маячка', { area: 'settings' });
  back(res, '/admin/load#alerts', 'saved');
});
