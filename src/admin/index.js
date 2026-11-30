// Админка RESET (ТЗ блок 12): роутер, доступ, счётчики меню, дашборд, пользователи, продавцы.
import express from 'express';
import { db, now, orderNo, tx } from '../db.js';
import { html } from '../html.js';
import * as S from '../seller.js';
import { messagePage } from '../views.js';
import * as AC from './core.js';
import { shell, pageHead, A, I, rub, fmtDT, fmtD, pill, copyId, empty, qs, pager, sortTh, tabs, kv, modalTpl, reasonField, staffChip, flash, tip, thumb } from './ui.js';

export const adminV2 = express.Router();
export const form = express.urlencoded({ extended: false, limit: '200kb' });
export const json = express.json({ limit: '12mb' });

adminV2.use((req, res, next) => {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (!req.user.isAdmin) return res.status(403).send(String(messagePage({ user: req.user, categories: req.cats, title: 'Нет доступа к админке', text: `Вы вошли как ${req.user.email}. Админка открывается только почтам из настройки ADMIN_EMAILS и сотрудникам из раздела «Команда». Проверьте, что почта в Render совпадает с этой.` })));
  next();
});

// ---------- Общие помощники для всех разделов ----------
export const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
export function menuCounts() {
  const n = (sql, ...a) => db.prepare(sql).get(...a).n || 0;
  const supportWaiting = n(`SELECT COUNT(*) AS n FROM tickets t WHERE t.status = 'new' AND NOT EXISTS (SELECT 1 FROM admin_cases c WHERE c.ref = 'ticket:' || t.id AND c.done_at IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM order_disputes d WHERE d.ticket_id = t.id)`)
    + n(`SELECT COUNT(*) AS n FROM (SELECT store_id, MAX(id) AS last FROM store_support GROUP BY store_id) x JOIN store_support m ON m.id = x.last WHERE m.sender = 'seller'`);
  return {
    support: supportWaiting,
    disputes: n("SELECT COUNT(*) AS n FROM order_disputes WHERE status = 'open'"),
    refunds: n('SELECT COUNT(*) AS n FROM orders WHERE refund_amount IS NOT NULL AND refund_sent_at IS NULL AND store_id IS NOT NULL'),
    moderation: n(`SELECT COUNT(*) AS n FROM store_products WHERE status IN ('active','paused') AND (mod_status = 'review' OR (mod_status IS NULL AND (mod_checked_at IS NULL OR updated_at > mod_checked_at)))`),
    finance: n("SELECT COUNT(*) AS n FROM store_payouts WHERE status = 'pending'"),
  };
}
export const send = (req, res, opts) => res.send(String(shell(req, { ...opts, counts: menuCounts(), body: html`${flash(flashOf(req))}${opts.body}` })));
const FLASH = { saved: 'Сохранено', blocked: 'Заблокировано', unblocked: 'Разблокировано', sessions: 'Все сессии завершены', refund: 'Возврат оформлен', sent: 'Отправлено',
  done: 'Отмечено как решённое', reopened: 'Обращение снова открыто', approved: 'Товар одобрен', rejected: 'Товар снят с продажи', hidden: 'Скрыто', shown: 'Возвращено',
  deleted: 'Удалено', added: 'Добавлено', imported: 'Импорт выполнен', stopped: 'Реклама остановлена', note: 'Заметка сохранена', moved: 'Товары перенесены' };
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

// ---------- Дашборд (12.6) ----------
const MSK = 3 * 3_600_000;
const dayStart = (t) => Math.floor((t + MSK) / 86_400_000) * 86_400_000 - MSK;
adminV2.get('/', (req, res) => {
  const t = now(); const today = dayStart(t); const d7 = today - 6 * 86_400_000; const d30 = today - 29 * 86_400_000;
  const sum = (a) => db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s, COALESCE(SUM(refund_amount),0) AS r FROM orders WHERE created_at >= ? AND paid_at IS NOT NULL").get(a);
  const [st, s7, s30] = [sum(today), sum(d7), sum(d30)];
  // комиссия площадки = сумма заказа − доля продавца по снимку ставки на момент покупки (возвраты не считаем)
  const fee = (a) => Math.round(db.prepare("SELECT * FROM orders WHERE created_at >= ? AND store_id IS NOT NULL AND paid_at IS NOT NULL AND status NOT IN ('refunded', 'canceled')").all(a).reduce((t, o) => t + (S.orderView(o).fee || 0), 0) * 100) / 100;
  const users = (a) => db.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?').get(a).n;
  const c = menuCounts();
  // 14 дней: заказы по дням
  const days = Array.from({ length: 14 }, (_, i) => today - (13 - i) * 86_400_000);
  const perDay = days.map((d) => db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM orders WHERE created_at >= ? AND created_at < ? AND paid_at IS NOT NULL').get(d, d + 86_400_000));
  const newU = days.map((d) => db.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at >= ? AND created_at < ?').get(d, d + 86_400_000).n);
  const dl = (d) => new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Europe/Moscow' });
  const dn = (d) => new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', timeZone: 'Europe/Moscow' });
  // столбики на HTML: у каждого дня подпись снизу и подсказка при наведении
  const bars = (vals, fmt) => { const mx = Math.max(1, ...vals); return html`<div class="ad-chart">${vals.map((v, i) => html`<div class="ad-chart-c ${i === 13 ? 'is-today' : ''}" data-tip="${dl(days[i])}: ${fmt(v, i)}"><span class="ad-chart-v">${v ? fmt(v, i, true) : ''}</span><i class="h-${v ? Math.max(1, Math.round((v / mx) * 20)) * 5 : 0}"></i><small>${dn(days[i])}</small></div>`)}</div>`; };
  const short = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}м` : n >= 1e3 ? `${Math.round(n / 100) / 10}к` : String(Math.round(n)));
  const chart = bars(perDay.map((x) => x.s), (v, i, sh) => (sh ? short(v) : `${rub(v)}, ${perDay[i].n} зак.`));
  const chartN = bars(perDay.map((x) => x.n), (v, i, sh) => (sh ? String(v) : `${v} заказов`));
  const chartU = bars(newU, (v, i, sh) => (sh ? String(v) : `${v} новых`));
  const kpi = (label, v, sub, href) => html`<a class="sz-card ad-kpi" href="${href}"><small>${label}</small><b>${v}</b>${sub ? html`<span>${sub}</span>` : ''}</a>`;
  const attn = [
    ['Споры ждут решения', c.disputes, '/admin/support?type=dispute', A.scale],
    ['Обращения ждут ответа', c.support, '/admin/support', A.head],
    ['Возвраты: отправить деньги покупателю', c.refunds, '/admin/refunds', I.refund],
    ['Товары на проверке', c.moderation, '/admin/moderation', A.shield],
    ['Заявки на вывод', c.finance, '/admin/finance?tab=payouts', I.wallet],
  ];
  const last = db.prepare('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 10').all();
  const top = db.prepare(`SELECT s.id, s.name, COUNT(o.id) AS n, COALESCE(SUM(o.amount),0) AS s FROM stores s JOIN orders o ON o.store_id = s.id AND o.created_at >= ? AND o.paid_at IS NOT NULL GROUP BY s.id ORDER BY s DESC LIMIT 5`).all(d30);
  send(req, res, { title: 'Дашборд', active: 'dash', body: html`
    ${pageHead('Дашборд', '', `Сегодня, ${new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}`)}
    <div class="ad-stats">
      ${kpi('Заказы сегодня', st.n, `${s7.n} за 7 дней`, '/admin/orders')}
      ${kpi('Оборот сегодня', rub(st.s), `${rub(s7.s)} за 7 дней`, '/admin/finance')}
      ${kpi('Комиссия площадки, 30 дней', rub(fee(d30)), `сегодня ${rub(fee(today))}`, '/admin/finance')}
      ${kpi('Возвраты, 30 дней', rub(s30.r), s30.s ? `${Math.round((s30.r / s30.s) * 1000) / 10}% оборота` : '', '/admin/refunds')}
      ${kpi('Новые пользователи', users(today), `${users(d7)} за 7 дней`, '/admin/users')}
    </div>
    <div class="ad-dash">
      <section class="sz-card ad-attn"><h2 class="sz-h2">Нужно внимание</h2>
        ${attn.map(([t, n, href, ic]) => html`<a class="ad-attn-row ${n ? 'is-hot' : ''}" href="${href}">${ic}<span>${t}</span><b>${n}</b>${I.chevR}</a>`)}
      </section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Оборот за 14 дней</h2><span class="sz-muted">${rub(perDay.reduce((a, x) => a + x.s, 0))}</span></div>${chart}</section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Заказы по дням</h2><span class="sz-muted">${perDay.reduce((a, x) => a + x.n, 0)} за 14 дней</span></div>${chartN}</section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Новые пользователи</h2><span class="sz-muted">${newU.reduce((a, x) => a + x, 0)} за 14 дней</span></div>${chartU}</section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Лучшие продавцы, 30 дней</h2><a class="sz-muted" href="/admin/sellers?sort=turnover&dir=desc">Все</a></div>
        ${top.length ? html`<ol class="ad-top">${top.map((x) => html`<li><a href="/admin/sellers/${x.id}">${x.name}</a><span class="sz-muted">${x.n} зак.</span><b>${rub(x.s)}</b></li>`)}</ol>` : html`<p class="sz-muted">Продаж за 30 дней пока нет.</p>`}</section>
      <section class="sz-card"><div class="sz-card-h"><h2 class="sz-h2">Последние действия команды</h2><a class="sz-muted" href="/admin/audit">Журнал</a></div>
        ${last.length ? html`<ul class="ad-feed">${last.map((a) => html`<li>${staffChip(a.actor)}<span class="ad-clip" title="${a.action}${a.target_label ? ` · ${a.target_label}` : ''}">${a.action}${a.target_label ? html` · <b>${a.target_label}</b>` : ''}</span><time>${fmtDT(a.created_at)}</time></li>`)}</ul>` : html`<p class="sz-muted">Пока пусто. Здесь появится, кто и что менял.</p>`}</section>
    </div>` });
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
    ${pageHead('Пользователи', html`<a class="sz-btn sz-btn-line" href="/admin/ips">${A.lock} Заблокированные IP · ${AC.blockedIps().length}</a>`, `Всего ${counts.all}, продавцов ${counts.seller}, заблокировано ${counts.blocked}`)}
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
        <span data-label="Статус">${pill(u.deleted_by_admin_at ? { label: 'Удалён', tone: 'gray' } : u.blocked_at ? { label: 'Заблокирован', tone: 'red' } : u.limited_at ? { label: 'Ограничен', tone: 'orange' } : { label: 'Активен', tone: 'green' })}</span>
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
  const log = db.prepare("SELECT * FROM admin_audit WHERE target_type = 'user' AND target_id = ? ORDER BY id DESC LIMIT 50").all(u.id);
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
      <div class="ad-hero-t"><h1 class="sz-h1">${u.email}</h1><div class="ad-hero-m">${pill(u.deleted_by_admin_at ? { label: 'Удалён', tone: 'gray' } : u.blocked_at ? { label: 'Заблокирован', tone: 'red' } : u.limited_at ? { label: 'Ограничен', tone: 'orange' } : { label: 'Активен', tone: 'green' })}${copyId(u.id)}<span class="sz-muted">с ${fmtD(u.created_at)}</span>
        ${c.store ? html`<a href="/admin/sellers/${c.store.id}">${I.store} ${c.store.name}</a>` : ''}</div>
        ${u.blocked_at ? html`<p class="ad-warn">Заблокирован ${fmtDT(u.blocked_at)}${u.blocked_reason ? `: ${u.blocked_reason}` : ''}</p>` : ''}
        ${u.limited_at && !u.blocked_at ? html`<p class="ad-warn">Ограничен ${fmtDT(u.limited_at)}: не может покупать и писать${u.limit_reason ? `. ${u.limit_reason}` : ''}</p>` : ''}</div>
      <div class="ad-hero-acts">
        <button type="button" class="sz-btn ${u.blocked_at || u.limited_at ? 'sz-btn-ink' : 'sz-btn-line'}" data-modal-open="uact">${A.shield} Ограничения и блокировка</button>
      </div>
    </div>
    ${kv([['Ник', u.nickname], ['Имя', u.name], ['Покупок', c.orders.filter((o) => o.paid_at).length], ['Потратил', rub(c.orders.filter((o) => o.paid_at).reduce((a, o) => a + (o.amount || 0) - (o.refund_amount || 0), 0))], ['Последний IP', c.logins[0]?.ip]])}
    ${tabs(base, [['orders', 'Покупки', c.orders.length], ['devices', 'Входы и устройства'], ['linked', 'Связанные аккаунты', c.linked.length], ['log', 'Журнал']], tab)}
    ${body}
    ${modalTpl('uact', 'Что сделать с аккаунтом', html`<div class="ad-acts-list">${USER_ACTS.filter((x) => x.show(u)).map((x, i) => html`<label class="ad-act ${x.danger ? 'is-danger' : ''}"><input type="radio" name="act" value="${x.k}" ${i === 0 ? 'checked' : ''} required><span><b>${x.t}</b><small>${x.d}</small></span></label>`)}</div>${reasonField()}`, `${base}/do`, 'Применить')}` });
});
adminV2.get('/ips', (req, res) => {
  const list = AC.blockedIps();
  send(req, res, { title: 'Заблокированные IP', active: 'users', body: html`<a class="ad-back" href="/admin/users">${I.back} Пользователи</a>
    ${pageHead('Заблокированные IP', '', 'С этих адресов сайт не открывается (кроме сотрудников). Блокировка ставится в карточке пользователя: «Ограничения и блокировка» → «Заблокировать вместе с IP», или здесь вручную.')}
    <form class="sz-card ad-row-form ad-ipform" method="post" action="/admin/ips/add"><input name="ip" placeholder="IP-адрес, например 185.12.34.56" required maxlength="64" aria-label="IP"><input name="reason" placeholder="Причина" required maxlength="300" aria-label="Причина"><button class="sz-btn sz-btn-main">Заблокировать IP</button></form>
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
const USER_ACTS = [
  { k: 'limit', t: 'Ограничить', d: 'Входить может, но не может покупать и писать в чаты. Магазин продолжает работать.', show: (u) => !u.limited_at && !u.blocked_at },
  { k: 'unlimit', t: 'Снять ограничение', d: 'Снова может покупать и писать.', show: (u) => u.limited_at && !u.blocked_at },
  { k: 'sessions', t: 'Завершить все входы', d: 'Выйдет на всех устройствах, войдёт заново по коду. Например, при подозрении на взлом.', show: (u) => !u.blocked_at },
  { k: 'block', t: 'Заблокировать', d: 'Входы завершатся, войти нельзя. Магазин тоже заблокируется. Можно вернуть.', danger: true, show: (u) => !u.blocked_at },
  { k: 'block_ip', t: 'Заблокировать вместе с IP', d: 'Как блокировка, плюс все IP, с которых он входил, не смогут открыть сайт. Для мошенников и ботов.', danger: true, show: (u) => !u.deleted_by_admin_at },
  { k: 'unblock', t: 'Разблокировать', d: 'Снова может входить. IP тоже разблокируются.', show: (u) => u.blocked_at && !u.deleted_by_admin_at },
  { k: 'delete', t: 'Удалить аккаунт', d: 'Почта и личные данные стираются, вход закрыт навсегда. Заказы остаются для учёта. Вернуть нельзя.', danger: true, show: (u) => !u.deleted_by_admin_at },
];
adminV2.post('/users/:id/do', form, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  const base = `/admin/users/${req.params.id}`;
  if (!u) return res.redirect('/admin/users');
  const act = USER_ACTS.find((x) => x.k === req.body.act && x.show(u)); const reason = str(req.body.reason, 500);
  if (!act) return back(res, base, null, 'Выберите действие.');
  if (!reason) return back(res, base, null, 'Укажите причину.');
  if (u.id === req.user.id && act.k !== 'sessions') return back(res, base, null, 'Со своим аккаунтом так нельзя.');
  if (AC.isAdminEmail(u.email) && ['block', 'block_ip', 'delete', 'limit'].includes(act.k)) return back(res, base, null, 'Это сотрудник. Сначала уберите его из «Команды».');
  const t = now(); const endSessions = () => db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(t, u.id);
  const ips = () => db.prepare("SELECT DISTINCT ip FROM user_logins WHERE user_id = ? AND ip IS NOT NULL AND ip <> '' AND ip <> 'unknown'").all(u.id).map((r) => r.ip);
  tx(() => {
    if (act.k === 'limit') db.prepare('UPDATE users SET limited_at = ?, limit_reason = ? WHERE id = ?').run(t, reason, u.id);
    if (act.k === 'unlimit') db.prepare('UPDATE users SET limited_at = NULL, limit_reason = NULL WHERE id = ?').run(u.id);
    if (act.k === 'sessions') endSessions();
    if (['block', 'block_ip', 'delete'].includes(act.k)) {
      db.prepare('UPDATE users SET blocked_at = COALESCE(blocked_at, ?), blocked_reason = ? WHERE id = ?').run(t, reason, u.id); endSessions();
      db.prepare("UPDATE stores SET status = 'blocked', block_reason = ? WHERE owner_user_id = ? AND status <> 'closed'").run(`Аккаунт владельца заблокирован: ${reason}`, u.id);
    }
    if (act.k === 'block_ip') for (const ip of ips()) db.prepare('INSERT OR IGNORE INTO blocked_ips (ip, reason, actor, user_id, created_at) VALUES (?,?,?,?,?)').run(ip, reason, req.user.email, u.id, t);
    if (act.k === 'unblock') {
      db.prepare('UPDATE users SET blocked_at = NULL, blocked_reason = NULL WHERE id = ?').run(u.id);
      db.prepare('DELETE FROM blocked_ips WHERE user_id = ?').run(u.id);
    }
    if (act.k === 'delete') db.prepare('UPDATE users SET email = ?, nickname = NULL, name = NULL, avatar = NULL, deleted_by_admin_at = ? WHERE id = ?').run(`deleted-${u.id}@deleted.reset`, t, u.id);
  });
  AC.audit(req, { limit: 'Ограничил пользователя', unlimit: 'Снял ограничение', sessions: 'Завершил все входы пользователя', block: 'Заблокировал пользователя', block_ip: 'Заблокировал пользователя и его IP', unblock: 'Разблокировал пользователя', delete: 'Удалил аккаунт' }[act.k],
    { area: 'users', type: 'user', id: u.id, label: u.email, reason, after: act.k === 'block_ip' ? { ips: ips() } : null });
  back(res, base, 'saved');
});

export function auditList(rows) {
  if (!rows.length) return empty(A.log, 'Действий пока не было', '');
  return html`<div class="sz-card ad-audit">${rows.map((a) => html`<details class="ad-audit-row"><summary>${staffChip(a.actor)}<span class="ad-audit-t">${a.action}${a.target_label ? html` · <b>${a.target_label}</b>` : ''}${a.reason ? html`<small>«${a.reason}»</small>` : ''}</span><time>${fmtDT(a.created_at)}</time></summary>
    ${a.before || a.after ? html`<div class="ad-diff">${a.before ? html`<div><small>Было</small><pre>${pretty(a.before)}</pre></div>` : ''}${a.after ? html`<div><small>Стало</small><pre>${pretty(a.after)}</pre></div>` : ''}</div>` : ''}
    <p class="sz-muted ad-audit-ip">IP ${a.ip || '—'} · ${a.actor}</p></details>`)}</div>`;
}
const pretty = (s) => { try { const v = JSON.parse(s); return typeof v === 'object' && v ? JSON.stringify(v, null, 2) : String(v); } catch { return s; } };

// ---------- Продавцы и магазины (12.8) ----------
const SELL_P = ['q', 'status', 'from', 'to', 'sort', 'dir', 'page', 'size'];
function storesList() {
  return db.prepare(`SELECT s.*, u.email, u.id AS user_id, u.blocked_at AS user_blocked,
      (SELECT COUNT(*) FROM store_products p WHERE p.store_id = s.id AND p.status = 'active') AS products_n,
      (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id AND o.paid_at IS NOT NULL) AS orders_n,
      (SELECT COALESCE(SUM(amount),0) FROM orders o WHERE o.store_id = s.id AND o.paid_at IS NOT NULL) AS turnover,
      (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id AND o.status = 'dispute') AS disputes_n
    FROM stores s JOIN users u ON u.id = s.owner_user_id ORDER BY s.created_at DESC`).all();
}
adminV2.get('/sellers', (req, res) => {
  const P = params(req.query, SELL_P); const base = '/admin/sellers'; const [a, b] = dateRange(P);
  let list = storesList().filter((s) => s.created_at >= a && s.created_at <= b);
  if (STORE_ST[P.status]) list = list.filter((s) => storeState(s) === P.status);
  if (P.status === 'disputes') list = list.filter((s) => s.disputes_n);
  const q = P.q.toLowerCase();
  if (q) list = list.filter((s) => `${s.name} ${s.slug} ${s.email} ${s.id}`.toLowerCase().includes(q));
  const key = { turnover: 'turnover', orders: 'orders_n', products: 'products_n' }[P.sort];
  if (key) list.sort((x, y) => (P.dir === 'asc' ? x[key] - y[key] : y[key] - x[key]));
  const d = paginate(list, P); const Q = { ...P, page: '' };
  const filtered = Boolean(P.q || P.status || P.from || P.to);
  send(req, res, { title: 'Продавцы', active: 'sellers', body: html`
    ${pageHead('Продавцы', '', 'Каждый продавец — это аккаунт покупателя и его магазин. Откройте строку, чтобы увидеть обе части.')}
    <form class="sz-filters" method="get" action="${base}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Магазин, почта владельца или ID" data-debounce aria-label="Поиск"></label>
      <select name="status" data-autosubmit aria-label="Статус"><option value="">Все магазины</option><option value="active" ${P.status === 'active' ? 'selected' : ''}>Работают</option><option value="blocked" ${P.status === 'blocked' ? 'selected' : ''}>Заблокированы</option><option value="disputes" ${P.status === 'disputes' ? 'selected' : ''}>Есть открытые споры</option></select>
      ${dateInputs(P)}<input type="hidden" name="sort" value="${P.sort}"><input type="hidden" name="dir" value="${P.dir}">${resetLink(base, filtered)}
    </form>
    ${d.list.length ? html`<div class="sz-card sz-table ad-t-sellers">
      <div class="sz-tr sz-th"><span>Магазин</span><span>Владелец</span>${sortTh(base, Q, 'products', 'Товаров', 'sz-num')}${sortTh(base, Q, 'orders', 'Заказов', 'sz-num')}${sortTh(base, Q, 'turnover', 'Оборот', 'sz-num')}<span>Комиссия</span><span>Статус</span></div>
      ${d.list.map((s) => html`<div class="sz-tr sz-click" data-href="/admin/sellers/${s.id}">
        <a class="ad-user" href="/admin/sellers/${s.id}"><span class="sz-ava">${s.name.slice(0, 1).toUpperCase()}</span><span><b>${s.name}</b><small>с ${fmtD(s.created_at)}</small></span></a>
        <a data-label="Владелец" href="/admin/users/${s.user_id}">${s.email}</a>
        <span class="sz-num" data-label="Товаров">${s.products_n}</span><span class="sz-num" data-label="Заказов">${s.orders_n}</span><span class="sz-num" data-label="Оборот"><b>${rub(s.turnover)}</b></span>
        <span data-label="Комиссия">${s.fee_pct != null ? `${s.fee_pct}%` : html`<span class="sz-muted">по категории</span>`}</span>
        <span data-label="Статус">${pill(STORE_ST[storeState(s)])}${s.disputes_n ? html` <span class="sz-n" data-tip="Открытые споры">${s.disputes_n}</span>` : ''}</span>
      </div>`)}</div>${pager(base, Q, d, [20, 50, 100])}`
    : empty(I.store, filtered ? 'Никого не нашли' : 'Продавцов пока нет', filtered ? 'Измените поиск.' : 'Продавцом становятся из аккаунта покупателя: кнопка «Стать продавцом».')}` });
});

adminV2.get('/sellers/:id', (req, res) => {
  const s = storesList().find((x) => x.id === req.params.id);
  if (!s) return res.status(404).send('Не найдено');
  const tab = ['owner', 'products', 'orders', 'money', 'log'].includes(req.query.tab) ? req.query.tab : 'store';
  const base = `/admin/sellers/${s.id}`;
  const bal = S.balance(s);
  const owner = userCard(s.user_id);
  let body;
  if (tab === 'store') {
    body = html`<div class="ad-cols2">
      <form class="sz-card ad-form" method="post" action="${base}/fee"><h2 class="sz-h2">Комиссия магазина ${tip('Если задана, берётся вместо комиссии категории. Шкала: 0, 1, 3, 5, 7, 8, 10, 15, 20%.')}</h2>
        <div class="ad-fees">${html`<label class="ad-fee"><input type="radio" name="fee" value="" ${s.fee_pct == null ? 'checked' : ''}><span>По категории</span></label>`}${[0, 1, 3, 5, 7, 8, 10, 15, 20].map((f) => html`<label class="ad-fee"><input type="radio" name="fee" value="${f}" ${s.fee_pct === f ? 'checked' : ''}><span>${f}%</span></label>`)}</div>
        <label class="sz-field"><span>Причина</span><input name="reason" maxlength="300" required placeholder="Например: крупный партнёр, договорились о 5%"></label>
        <div class="sz-form-foot"><button class="sz-btn sz-btn-ink">Сохранить комиссию</button></div></form>
      <section class="sz-card"><h2 class="sz-h2">Магазин</h2>${kv([['Название', s.name], ['Адрес', html`<a href="/store/${s.slug}" target="_blank" rel="noopener" data-no-spa>/store/${s.slug}</a>`], ['Открыт', fmtDT(s.created_at)], ['О магазине', s.about], ['Статус', pill(STORE_ST[storeState(s)])], s.block_reason ? ['Причина блокировки', s.block_reason] : null])}</section>
    </div>`;
  } else if (tab === 'owner') {
    const { u } = owner;
    body = html`<div class="ad-cols2"><section class="sz-card"><h2 class="sz-h2">Аккаунт продавца</h2>${kv([['Почта', html`<a href="/admin/users/${u.id}">${u.email}</a>`], ['Ник', u.nickname], ['Регистрация', fmtDT(u.created_at)], ['Аккаунт', pill(u.blocked_at ? { label: 'Заблокирован', tone: 'red' } : { label: 'Активен', tone: 'green' })], ['Покупок как покупатель', owner.orders.length]])}
        <a class="sz-btn sz-btn-line" href="/admin/users/${u.id}">Открыть карточку пользователя</a></section>
      <section class="sz-card"><h2 class="sz-h2">Входы в кабинет продавца ${tip('IP и устройство при заявке и входах. Помогает при спорах и взломах.')}</h2>${owner.sellerLog.length ? html`<div class="sz-table ad-t-log">${owner.sellerLog.slice(0, 30).map((l) => html`<div class="sz-tr"><span>${fmtDT(l.created_at)}</span><span>${{ apply: 'Открыл магазин', enter: 'Вход', apply_failed: 'Заявка с ошибкой' }[l.event] || l.event}</span><a class="sz-mono" href="/admin/users?q=${encodeURIComponent(l.ip || '')}">${l.ip}</a><span class="sz-muted">${device(l.user_agent)}</span></div>`)}</div>` : html`<p class="sz-muted">Записей нет.</p>`}
        ${owner.linked.length ? html`<p class="ad-warn">С тех же IP входили ещё ${owner.linked.length} акк. <a href="/admin/users/${u.id}?tab=linked">Посмотреть</a></p>` : ''}</section></div>`;
  } else if (tab === 'products') {
    const ps = db.prepare('SELECT p.*, c.name AS cat FROM store_products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.store_id = ? ORDER BY p.updated_at DESC LIMIT 300').all(s.id);
    body = ps.length ? html`<div class="sz-card sz-table ad-t-prods">${ps.map((p) => prodRow(p))}</div>` : empty(I.box, 'Товаров нет', '');
  } else if (tab === 'orders') {
    const os = db.prepare('SELECT * FROM orders WHERE store_id = ? ORDER BY created_at DESC LIMIT 100').all(s.id);
    body = os.length ? html`<div class="sz-card sz-table ad-t-mini"><div class="sz-tr sz-th"><span>Заказ</span><span>Дата</span><span class="sz-num">Сумма</span><span>Статус</span></div>${os.map((o) => orderRow(o))}</div>` : empty(I.bag, 'Заказов нет', '');
  } else if (tab === 'money') {
    const led = S.ledger(s, {}).slice(0, 100);
    body = html`<div class="ad-stats ad-stats-4">${[['Доступно', bal.available], ['Ждёт зачисления', bal.pending], ['Заморожено спорами', bal.frozen], ['Выведено', bal.withdrawn]].map(([t, v]) => html`<div class="sz-card ad-kpi"><small>${t}</small><b>${rub(v)}</b></div>`)}</div>
      ${led.length ? html`<div class="sz-card sz-table ad-t-ledger">${led.map((e) => html`<div class="sz-tr"><span>${fmtDT(e.created_at)}</span><span>${S.LEDGER_KIND[e.type] || e.type}</span><span class="sz-muted">${e.note || ''}${e.order_id ? html` · <a href="/admin/orders/${e.order_id}">№ ${orderNo(e.order_id)}</a>` : ''}</span><b class="sz-num ${e.amount < 0 ? 'ad-neg' : ''}">${e.amount > 0 ? '+' : ''}${rub(e.amount)}</b></div>`)}</div>` : empty(I.wallet, 'Операций нет', '')}`;
  } else body = auditList(db.prepare("SELECT * FROM admin_audit WHERE (target_type = 'store' AND target_id = ?) OR (target_type = 'user' AND target_id = ?) ORDER BY id DESC LIMIT 50").all(s.id, s.user_id));
  send(req, res, { title: s.name, active: 'sellers', body: html`
    <a class="ad-back" href="/admin/sellers">${I.back} Продавцы</a>
    <div class="ad-hero sz-card">
      <span class="sz-ava ad-ava-lg">${s.name.slice(0, 1).toUpperCase()}</span>
      <div class="ad-hero-t"><h1 class="sz-h1">${s.name}</h1><div class="ad-hero-m">${pill(STORE_ST[storeState(s)])}${copyId(s.id)}<a href="/admin/users/${s.user_id}">${A.users} ${s.email}</a></div>${storeState(s) !== 'active' && s.block_reason ? html`<p class="ad-warn">${s.block_reason}</p>` : ''}</div>
      <div class="ad-hero-acts"><button type="button" class="sz-btn ${storeState(s) === 'active' ? 'sz-btn-line' : 'sz-btn-ink'}" data-modal-open="sact">${A.shield} Ограничения и блокировка</button></div>
    </div>
    <div class="ad-stats ad-stats-5">${[['Товаров в продаже', s.products_n], ['Заказов', s.orders_n], ['Оборот', rub(s.turnover)], ['Баланс', rub(bal.available)], ['Открытых споров', s.disputes_n]].map(([t, v]) => html`<div class="sz-card ad-kpi"><small>${t}</small><b>${v}</b></div>`)}</div>
    ${tabs(base, [['store', 'Магазин'], ['owner', 'Продавец'], ['products', 'Товары', s.products_n], ['orders', 'Заказы', s.orders_n], ['money', 'Деньги'], ['log', 'Журнал']], tab)}
    ${body}
    ${modalTpl('sact', 'Что сделать с магазином', html`<div class="ad-acts-list">${STORE_ACTS.filter((x) => x.show(s)).map((x, i) => html`<label class="ad-act ${x.danger ? 'is-danger' : ''}"><input type="radio" name="act" value="${x.k}" ${i === 0 ? 'checked' : ''} required><span><b>${x.t}</b><small>${x.d}</small></span></label>`)}</div>
      <p class="sz-muted ad-small">Заблокировать сам аккаунт владельца, его IP или удалить аккаунт — в <a href="/admin/users/${s.user_id}">карточке пользователя</a>.</p>${reasonField()}`, `${base}/do`, 'Применить')}` });
});
adminV2.post('/sellers/:id/:act', form, (req, res, next) => {
  if (req.params.act !== 'fee') return next();
  const s = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.params.id);
  const base = `/admin/sellers/${req.params.id}`;
  if (!s) return res.redirect('/admin/sellers');
  const reason = str(req.body.reason, 500);
  if (!reason) return back(res, base, null, 'Укажите причину.');
  if (req.params.act === 'fee') {
    const v = req.body.fee === '' || req.body.fee == null ? null : Number(req.body.fee);
    if (v !== null && ![0, 1, 3, 5, 7, 8, 10, 15, 20].includes(v)) return back(res, base, null, 'Комиссия — только из шкалы.');
    db.prepare('UPDATE stores SET fee_pct = ? WHERE id = ?').run(v, s.id);
    AC.audit(req, 'Изменил комиссию магазина', { area: 'sellers', type: 'store', id: s.id, label: s.name, reason, before: s.fee_pct, after: v });
    return back(res, base, 'saved');
  }
});
const STORE_ACTS = [
  { k: 'limit', t: 'Ограничить продажи', d: 'Товары видны, но купить нельзя. Кабинет открыт: продавец доделывает заказы и отвечает в чатах.', show: (s) => storeState(s) === 'active' },
  { k: 'block', t: 'Заблокировать магазин', d: 'Товары пропадают с сайта, кабинет продавца закрыт. Деньги на балансе остаются. Можно вернуть.', danger: true, show: (s) => ['active', 'limited'].includes(storeState(s)) },
  { k: 'close', t: 'Закрыть магазин навсегда', d: 'Для мошенников и закрытия по просьбе продавца. Товары скрыты, кабинет закрыт. Вернуть можно только вручную.', danger: true, show: (s) => storeState(s) !== 'closed' },
  { k: 'active', t: 'Вернуть в работу', d: 'Снять все ограничения: товары снова продаются.', show: (s) => storeState(s) !== 'active' },
];
adminV2.post('/sellers/:id/do', form, (req, res) => {
  const s = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.params.id); const base = `/admin/sellers/${req.params.id}`;
  if (!s) return res.redirect('/admin/sellers');
  const act = STORE_ACTS.find((x) => x.k === req.body.act && x.show(s)); const reason = str(req.body.reason, 500);
  if (!act) return back(res, base, null, 'Выберите действие.');
  if (!reason) return back(res, base, null, 'Укажите причину.');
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
