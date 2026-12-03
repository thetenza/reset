import { usdRate } from './fx.js';
// Экраны кабинета продавца: «Стать продавцом», дашборд (блок 4), финансы (блок 8), настройки (3.11, 7.12, 7.15), публичный магазин.
// Товары — seller-views-products.js, заказы и чаты — seller-views-orders.js.
import { formatted, plainText, formatHtml } from './fmt.js';
import { setting } from './settings.js';
import { orderNo } from './db.js';
import { html, raw } from './html.js';
import { layout, productCard } from './views.js';
import { config } from './config.js';
import { FEE_PCT, HOLD_MS, PAYOUT_MIN, PAYOUT_MAX, maskDetails, PAYOUT_METHODS, PAYOUT_STATUS, LEDGER_KIND, TRIGGERS, TIME_RULES, WEEKDAYS, NOTIFY, NOTIFY_FMT, DPERIODS, asResolved } from './seller.js';
import { topupModal } from './seller-views-ads.js';
import { holdsBlock, holdSums } from './money-views.js';
import { I, rub, rubR, rubB, toCur, curSym, curNow, balNow, fmtDT, fmtD, leftTime, pill, flash, tip, qs, shell, pageHead, empty, periodSelect, pager } from './seller-ui.js';

export * from './seller-views-products.js';
export * from './seller-views-orders.js';

// ---------- «Стать продавцом» (только из своего аккаунта) ----------
export function becomeSellerPage({ user, categories, error, form = {} }) {
  const steps = [['Магазин', 'Название и пара слов о том, что продаёте.'], ['Товары', 'Добавьте товар и загрузите ключи для автовыдачи.'], ['Деньги', `Через 48 ч после выдачи — на балансе. Вывод от ${PAYOUT_MIN} ₽.`]];
  return layout({
    title: 'Стать продавцом', user, categories, noindex: true, styles: ['/static/seller.css'],
    body: html`<div class="wrap sl-apply">
      <div class="sl-apply-card glass">
        <span class="sl-apply-ico">${I.store}</span>
        <h1>Продавайте на ${config.brand}</h1>
        <p class="muted">Ключи, пополнения, подписки и игровые услуги. Покупатели уже приходят за GTA VI, Steam и PlayStation.</p>
        <ol class="sl-steps">${steps.map(([t, d], i) => html`<li><span>${i + 1}</span><div><b>${t}</b><small>${d}</small></div></li>`)}</ol>
        ${user ? html`<form method="post" action="/seller/apply" class="sl-form">
            ${error ? html`<div class="notice notice-warn" role="alert">${error}</div>` : ''}
            <label class="sl-field"><span>Название магазина</span><input name="name" required minlength="3" maxlength="40" value="${form.name || ''}" placeholder="Например, Vice Keys" autocomplete="off"></label>
            <label class="sl-field"><span>Что продаёте <em>по желанию</em></span><textarea name="about" rows="2" maxlength="500" placeholder="Ключи GTA VI для PlayStation и Xbox">${form.about || ''}</textarea></label>
            <label class="sl-check"><input type="checkbox" name="agree" value="1" required ${form.agree ? 'checked' : ''}><span>Согласен с <a href="/docs/rules" target="_blank">правилами площадки</a></span></label>
            <button class="acc-btn acc-btn-wide" type="submit">Открыть магазин</button>
          </form>`
          : html`<button type="button" class="acc-btn acc-btn-wide" data-auth-open data-next="/sell">Войти и открыть магазин</button>`}
      </div>
    </div>`,
  });
}

// ---------- Дашборд (блок 4) ----------
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MSK = 3 * 3_600_000;
const nfmt = (n) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);
const short = (n) => (n >= 1e6 ? `${nfmt(Math.round(n / 1e5) / 10)} млн` : n >= 1e4 ? `${nfmt(Math.round(n / 100) / 10)} тыс` : nfmt(Math.round(n)));
function xLabel(t, gran) {
  const d = new Date(t + MSK);
  if (gran === 'hour') return `${String(d.getUTCHours()).padStart(2, '0')}:00`;
  if (gran === 'dh') return `${d.getUTCDate()}.${String(d.getUTCMonth() + 1).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:00`;
  if (gran === 'min') return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  if (gran === 'month') return MONTHS[d.getUTCMonth()].slice(0, 3);
  return `${d.getUTCDate()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
const niceMax = (v) => { if (v <= 0) return 4; const p = 10 ** Math.floor(Math.log10(v)); const m = [1, 2, 2.5, 5, 10].find((x) => x * p >= v); return m * p; };

// Линейный график с осями, сеткой и подсказкой (данные — в data-атрибутах, подсказку рисует seller.js)
export function lineChart(series, lines, gran, unit = '') {
  const W = 640; const H = 240; const L = 48; const R = 14; const T = 12; const B = 40; // разбор 10: даты ниже нулевой линии, не налезают на ось
  const max = niceMax(Math.max(0, ...series.flatMap((s) => lines.map((l) => s[l.key] ?? 0))));
  const n = series.length; const step = n > 1 ? (W - L - R) / (n - 1) : 0;
  const x = (i) => L + (n > 1 ? i * step : (W - L - R) / 2);
  const y = (v) => T + (H - T - B) * (1 - (v ?? 0) / max);
  const every = Math.max(1, Math.ceil(n / 7));
  const grid = [0, 1, 2, 3, 4].map((k) => { const v = (max / 4) * k; return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="ch-grid"/><text x="${L - 8}" y="${y(v) + 4}" class="ch-ax" text-anchor="end">${short(v)}</text>`; }).join('');
  const xs = series.map((s, i) => (i % every === 0 || i === n - 1 ? `<text x="${x(i)}" y="${H - 6}" class="ch-ax" text-anchor="${n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle'}">${xLabel(s.t, gran)}</text>` : '')).join('');
  const paths = lines.map((l) => {
    const pts = series.map((s, i) => `${x(i).toFixed(1)},${y(s[l.key]).toFixed(1)}`).join(' ');
    return `${l.fill ? `<polygon points="${x(0)},${y(0)} ${pts} ${x(n - 1)},${y(0)}" class="ch-fill ch-f-${l.color}"/>` : ''}<polyline points="${pts}" class="ch-line ch-s-${l.color}"/>`;
  }).join('');
  // разбор 18: тот же график столбиками (переключатель «Линия / Столбики» в шапке карточки)
  const bw = Math.max(2, Math.min(28, (n > 1 ? step : 60) * 0.7)); const one = bw / lines.length;
  const bars = `<g class="ch-bars">${series.map((s, i) => lines.map((l, k) => { const v = s[l.key] ?? 0; const yy = y(v); return `<rect x="${(x(i) - bw / 2 + k * one).toFixed(1)}" y="${yy.toFixed(1)}" width="${Math.max(1, one - 1).toFixed(1)}" height="${Math.max(0, y(0) - yy).toFixed(1)}" rx="2" class="ch-bar ch-b-${l.color}"/>`; }).join('')).join('')}</g>`;
  const cols = series.map((s, i) => `<rect x="${x(i) - Math.max(step, 8) / 2}" y="${T}" width="${Math.max(step, 8)}" height="${H - T - B}" class="ch-hit" data-x="${x(i)}" data-label="${xLabel(s.t, gran)}" data-vals="${lines.map((l) => `${l.color}~${l.label}: ${s[l.key] == null ? '—' : nfmt(s[l.key])}${l.unit ?? unit}`).join('|')}"/>`).join('');
  return raw(`<svg class="ch" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">${grid}${xs}<g class="ch-lines">${paths}</g>${bars}<line class="ch-cursor" x1="0" x2="0" y1="${T}" y2="${H - B}"/>${cols}</svg>`);
}
export function pieChart(pie) {
  const total = pie.reduce((s, p) => s + p.value, 0);
  if (!total) return html`<div class="ch-empty">Нет продаж за период</div>`;
  const C = 2 * Math.PI * 40; let off = 0;
  const arcs = pie.map((p, i) => { const len = (p.value / total) * C; const a = `<circle r="40" cx="60" cy="60" fill="none" class="ch-s-p${i}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)" data-arc="${String(p.label).replace(/["<>&]/g, '')}" data-pct="${Math.round(p.value / total * 100)}%"></circle>`; off += len; return a; }).join('');
  return html`<div class="ch-pie">${raw(`<svg viewBox="0 0 120 120" width="150" height="150">${arcs}</svg>`)}
    <ul class="ch-legend">${pie.map((p, i) => html`<li><i class="ch-b-p${i}"></i><span>${p.label}</span><b>${Math.round(p.value / total * 100)}%</b></li>`)}</ul></div>`;
}

const TIPS = {
  gmv: 'Сумма оплаченных заказов за период до вычета комиссии. Возвраты не учитываются.',
  sales: 'Сколько заказов оплатили за период.',
  views: 'Сколько раз открывали страницы ваших товаров. Ваши собственные просмотры не считаются.',
  cr: 'Продажи ÷ просмотры × 100%. Показывает, какая доля посетителей купила.',
};
function delta(v, inverse = false) {
  if (v === null || v === undefined) return html`<span class="sz-delta">— к прошлому периоду</span>`;
  const up = v > 0; const cls = v === 0 ? '' : (up !== inverse ? 'is-up' : 'is-down');
  return html`<span class="sz-delta ${cls}">${v > 0 ? '+' : ''}${nfmt(v)}% к прошлому периоду</span>`;
}

// Разбор 18: календарь периода — кнопка с датами, по клику два месяца, выбор «с — по» кликами (public/seller.js, data-cal)
const dkey = (ms) => new Date(ms + MSK).toISOString().slice(0, 10);
const dlabel = (k) => { const [y, m, d] = k.split('-').map(Number); return `${d} ${['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][m - 1]} ${y}`; };
export function calPicker(base, keep, r) {
  const from = r.from || dkey(r.a); const to = r.to || dkey(Math.min(r.b, Date.now()) - 1);
  return html`<details class="sz-cal ${r.from || r.month ? 'is-on' : ''}" data-cal data-from="${from}" data-to="${to}" data-base="${qs(base, keep)}">
    <summary class="sz-btn sz-btn-line">${raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>')}<span>${from === to ? dlabel(from) : `${dlabel(from)} — ${dlabel(to)}`}</span></summary>
    <div class="sz-cal-pop" data-cal-pop></div>
  </details>`;
}
export function dashboardPage({ user, store, d, counts, q }) {
  const r = d.range;
  const params = { period: r.key || '', month: r.month || '', products: d.selected };
  const monthKey = r.month || (() => { const t = new Date(Date.now() + MSK); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; })();
  const [my, mm] = monthKey.split('-').map(Number);
  const shift = (k) => { const t = new Date(Date.UTC(my, mm - 1 + k, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };
  const att = [
    ['/seller/orders?status=paid', I.bag, 'Новые оплаченные заказы', d.attention.toDeliver],
    ['/seller/orders?status=dispute', I.info, 'Открытые споры', d.attention.disputes],
    ['/seller/chats?unread=1', I.chat, 'Чаты с новыми сообщениями', d.attention.unread],
    ['/seller/products?stock=out', I.key, 'Товары без остатка', d.attention.empty],
  ];
  // Аналитика (просмотры, конверсия, графики) включается в админке. Пока выключена — внизу серым и по нулям (решение Arthur 01.12)
  const on = setting('cab_seller_analytics') === true;
  const cards = [
    ['gmv', 'Сумма продаж', rub(d.cur.gmv)], ['sales', 'Продажи', `${nfmt(d.cur.sales)} шт.`],
    ...(on ? [['views', 'Просмотры', nfmt(d.cur.views)], ['cr', 'Конверсия', d.cur.cr === null ? '–' : `${nfmt(d.cur.cr)}%`]] : []),
  ];
  const series = on ? d.series.map((x) => ({ ...x, gmv: toCur(x.gmv) })) : d.series.map((x) => ({ t: x.t, gmv: 0, views: 0, checkouts: 0, orders: 0, cr: 0 }));
  const sel = new Set(d.selected);
  const chart = (key, title, body, foot) => (setting(`cab_seller_chart_${key}`) === false ? '' : html`<section class="sz-card ch-card" data-chart="${key}">
    <div class="ch-head"><b>${title}</b>${html`${on ? html`<button type="button" class="sz-ibtn" data-chart-expand aria-label="Развернуть">${I.expand}${I.shrink}</button>` : ''}`}</div>
    <div class="ch-body">${body}</div>${foot ? html`<div class="ch-foot">${foot}</div>` : ''}</section>`);
  const total = (k) => series.reduce((s, x) => s + (x[k] || 0), 0);
  return shell({
    user, store, counts, title: 'Дашборд', active: 'dashboard',
    body: html`
      ${pageHead('Дашборд')}
      <form class="sz-filters" method="get" action="/seller">
        <div class="sz-seg">${Object.entries(DPERIODS).map(([k, t]) => html`<a href="${qs('/seller', { products: d.selected }, { period: k })}" class="${!r.month && !r.from && r.key === k ? 'is-on' : ''}">${t}</a>`)}</div>
        <details class="sz-dd" data-dd>
          <summary class="sz-btn sz-btn-line">${I.box}${d.selected.length ? `Товары: ${d.selected.length}` : 'Все товары'}${I.chevD}</summary>
          <div class="sz-dd-pop">
            <label class="sz-search-in">${I.search}<input type="search" placeholder="Поиск товара" data-dd-search aria-label="Поиск товара"></label>
            <div class="sz-dd-list">${d.products.length ? d.products.map((p) => html`<label class="sz-chk" data-dd-item="${p.title.toLowerCase()}"><input type="checkbox" name="products" value="${p.id}" ${sel.has(p.id) ? 'checked' : ''}><span>${p.title}</span></label>`) : html`<p class="sz-muted sz-pad">Товаров пока нет</p>`}</div>
            ${r.from ? html`<input type="hidden" name="from" value="${r.from}"><input type="hidden" name="to" value="${r.to}">` : r.month ? html`<input type="hidden" name="month" value="${r.month}">` : html`<input type="hidden" name="period" value="${r.key}">`}
            <div class="sz-dd-foot"><a class="sz-btn sz-btn-ghost" href="${qs('/seller', { period: r.key, month: r.month })}">Все товары</a><button class="sz-btn sz-btn-ink" type="submit">Применить</button></div>
          </div>
        </details>
        ${calPicker('/seller', { products: d.selected }, r)}
        <a class="sz-btn sz-btn-ghost" href="/seller">Сбросить</a>
      </form>
      <div class="sz-dtop">
  ${setting('cab_seller_kpis') ? html`<div class="sz-kpis">${cards.map(([k, t, v]) => html`<div class="sz-card sz-kpi"><div class="sz-kpi-h">${t}${tip(TIPS[k])}</div><b class="sz-kpi-v" data-fit>${v}</b>${delta(d.change[k])}</div>`)}${on ? '' : [['Просмотры', '0'], ['Конверсия', '0%']].map(([t, v]) => html`<div class="sz-card sz-kpi sz-off" aria-hidden="true"><div class="sz-kpi-h">${t}</div><b class="sz-kpi-v">${v}</b><span class="sz-muted">пока не настроено</span></div>`)}</div>` : ''}
        ${setting('cab_seller_attn') ? html`<section class="sz-card sz-attn2" aria-label="Требует внимания"><div class="sz-card-h">Требует внимания</div>
          ${att.map(([href, icon, t, n]) => html`<a href="${href}" class="${n ? 'is-hot' : ''}">${icon}<span>${t}</span><b>${n}</b>${I.chevR}</a>`)}</section>` : ''}
      </div>
      <div class="sz-off-h ch-top"><b>Графики</b>${on ? '' : html`<span>пока не настроены, включим позже</span>`}${html`<span class="sz-seg ch-kind" role="group" aria-label="Вид графика"><button type="button" data-ch-kind="line" class="is-on" aria-label="Линия" data-tip="Линия">${raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 6-6 4 4 8-8"/></svg>')}</button><button type="button" data-ch-kind="bar" aria-label="Столбики" data-tip="Столбики">${raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 20v-8M12 20V6M18 20v-11"/></svg>')}</button></span>`}</div>
      <div class="ch-grid2 ${on ? '' : 'sz-off sz-off3'}" data-charts ${on ? '' : raw('aria-hidden="true"')}>
        ${chart('gmv', 'Сумма продаж', lineChart(series, [{ key: 'gmv', label: 'Сумма', color: 'c0', fill: true, unit: ` ${curSym()}` }], r.gran), html`Итого за период: <b>${on ? rub(d.cur.gmv) : rub(0)}</b>`)}
        ${chart('orders', 'Заказы', lineChart(series, [{ key: 'views', label: 'Просмотры', color: 'c0' }, { key: 'checkouts', label: 'Переходы на оплату', color: 'c1' }, { key: 'orders', label: 'Заказы', color: 'c2' }], r.gran),
          html`<span class="ch-key"><i class="ch-b-c0"></i>Просмотры ${nfmt(total('views'))}</span><span class="ch-key"><i class="ch-b-c1"></i>Переходы на оплату ${nfmt(total('checkouts'))}</span><span class="ch-key"><i class="ch-b-c2"></i>Заказы ${nfmt(total('orders'))}</span>`)}
        ${chart('cr', 'Конверсия', lineChart(series, [{ key: 'cr', label: 'Конверсия', color: 'c0', fill: true, unit: '%' }], r.gran), html`Доля просмотров, которые закончились покупкой. За период: <b>${!on ? '0%' : d.cur.cr === null ? '–' : `${nfmt(d.cur.cr)}%`}</b>`)}
        ${on ? chart('pie', 'Топ товаров по продажам', pieChart(d.pie), html`Доля каждого товара в выручке`) : ''}
      </div>
      <div class="ch-tip" data-ch-tip hidden></div>`,
  });
}

// ---------- Финансы (блок 8) ----------
const FTIPS = {
  available: 'Деньги, которые можно вывести прямо сейчас.',
  pending: `Деньги за выданные заказы. Через ${HOLD_MS / 3_600_000}\u00a0ч после выдачи они переходят в\u00a0баланс, если покупатель не\u00a0открыл спор.`,
  frozen: 'Деньги по заказам, где открыт спор, пока он не решён.',
  withdrawn: 'Сумма выполненных выплат за всё время.',
};
export function financePage({ user, store, b, ledger, payouts, accounts = [], canTopup, counts, flash: f, params }) {
  const mode = ['payouts', 'holds'].includes(params.mode) ? params.mode : 'ops';
  const now = Date.now();
  // разбор 18: карточки кликабельные — ведут к своим операциям
  const card = (k, t, v, sub, action = '', href = '') => (href
    ? html`<a class="sz-card sz-kpi sz-kpi-link" href="${href}"><div class="sz-kpi-h">${t}${tip(FTIPS[k])}<span class="sz-kpi-go">${I.chevR}</span></div><b class="sz-kpi-v" data-fit>${rub(v)}</b><span class="sz-delta">${sub}</span></a>`
    : html`<div class="sz-card sz-kpi ${k === 'available' ? 'sz-kpi-link sz-kpi-has-cover' : ''}">${k === 'available' ? html`<a class="sz-kpi-cover" href="/seller/finance?mode=ops" aria-label="Баланс: все операции"></a>` : ''}<div class="sz-kpi-h">${t}${tip(FTIPS[k])}</div><b class="sz-kpi-v" data-fit>${rub(v)}</b><span class="sz-delta">${sub}</span>${action}</div>`);
  const hs = holdSums(store);
  const can = b.available >= PAYOUT_MIN && !b.inPayout;
  // страницы и «сколько показывать» (решение Arthur 01.12)
  // разбор 18: одна пагинация на все разделы — внизу справа (pager из seller-ui)
  const size = [10, 20, 50, 100].includes(Number(params.size)) ? Number(params.size) : 20;
  const all = mode === 'payouts' ? payouts : ledger;
  const pages = Math.max(1, Math.ceil(all.length / size)); const page = Math.min(pages, Math.max(1, Number(params.page) || 1));
  const cut = (list) => list.slice((page - 1) * size, page * size);
  const pq = { mode, period: params.period, type: params.type, pstatus: params.pstatus, size: size === 20 ? '' : size };
  const pagerEl = pager('/seller/finance', pq, { total: all.length, pages, page, size });
  return shell({
    user, store, counts, title: 'Финансы', active: 'finance',
    body: html`
      ${pageHead('Финансы')}
      ${flash(f)}
      <div class="sz-kpis">
        ${card('available', 'Баланс', b.available, b.inPayout ? `В обработке вывод ${rub(b.inPayout)}` : 'Доступно сейчас',
          html`<span class="sz-kpi-btn sz-kpi-btns"><button type="button" class="sz-btn sz-btn-ghost" data-modal-open="topup">Пополнить</button><button type="button" class="sz-btn sz-btn-main" data-modal-open="payout" ${can ? '' : 'disabled'}>Вывести</button></span>`)}
        ${card('pending', 'Ожидает зачисления', b.pending, `Перейдут в баланс через ${HOLD_MS / 3_600_000} ч`, '', '/seller/finance?mode=holds&st=pending')}
        ${card('frozen', 'Заморожено', b.frozen, 'Заказы в споре, ждут решения', '', '/seller/finance?mode=holds&st=frozen')}
        ${card('withdrawn', 'Выведено', b.withdrawn, 'За всё время', '', '/seller/finance?mode=payouts&pstatus=paid')}
      </div>
      <form class="sz-filters" method="get" action="/seller/finance">
        <div class="sz-seg">${[['ops', 'Операции'], ['holds', 'Холды'], ['payouts', 'Выводы']].map(([k, t]) => html`<a href="${qs('/seller/finance', { period: params.period }, { mode: k })}" class="${mode === k ? 'is-on' : ''}">${t}</a>`)}</div>
        <input type="hidden" name="mode" value="${mode}">
        ${mode === 'holds' ? '' : periodSelect(params)}
        ${mode === 'ops' ? html`<select name="type" data-autosubmit aria-label="Тип операции"><option value="">Все операции</option>${Object.entries(LEDGER_KIND).map(([k, t]) => html`<option value="${k}" ${params.type === k ? 'selected' : ''}>${t}</option>`)}</select>`
          : mode === 'holds' ? '' : html`<select name="pstatus" data-autosubmit aria-label="Статус"><option value="">Все статусы</option>${Object.entries(PAYOUT_STATUS).map(([k, s]) => html`<option value="${k}" ${params.pstatus === k ? 'selected' : ''}>${s.label}</option>`)}</select>`}
        ${params.period || params.type || params.pstatus ? html`<a class="sz-btn sz-btn-ghost" href="/seller/finance?mode=${mode}">Сбросить</a>` : ''}
      </form>
      ${mode === 'holds' ? holdsBlock(store, params) : mode === 'ops' ? (ledger.length ? html`<div class="sz-card sz-table sz-t-fin">
          <div class="sz-tr sz-th"><span>Дата</span><span>Операция</span><span>Заказ или заявка</span><span class="sz-r">Сумма</span></div>
          ${cut(ledger).map((e) => html`<div class="sz-tr">
            <span data-label="Дата">${fmtDT(e.created_at)}</span>
            <span data-label="Операция"><b>${LEDGER_KIND[e.type]}</b>${e.type === 'sale_pending' ? html`<small>${e.available_at > 8e15 ? 'Зачислим через 48 ч после выдачи' : `Зачислим через ${leftTime(e.available_at - now)}`}</small>` : e.note ? html`<small>${e.note}</small>` : ''}</span>
            <span data-label="Заказ">${e.order_id ? html`<a href="/seller/orders?q=${e.order_id}">№ ${orderNo(e.order_id)}</a>` : e.payout_id ? html`<a href="/seller/finance?mode=payouts" data-tip="Заявка на вывод">Заявка № ${orderNo(e.payout_id)}</a>` : '—'}</span>
            <span class="sz-r sz-sum ${e.amount < 0 ? 'is-neg' : e.amount > 0 ? 'is-pos' : ''}" data-label="Сумма">${e.amount > 0 ? '+' : e.amount < 0 ? '−' : ''}${rub(Math.abs(e.amount))}</span></div>`)}
        </div>${pagerEl}` : empty(I.wallet, 'Операций пока нет', 'После первой продажи здесь появится начисление.'))
      : (payouts.length ? html`<div class="sz-card sz-table sz-t-pay">
          <div class="sz-tr sz-th"><span>Дата</span><span>Способ</span><span>Реквизиты</span><span>Статус</span><span class="sz-r">Сумма</span></div>
          ${cut(payouts).map((p) => html`<div class="sz-tr"><span data-label="Дата">${fmtDT(p.created_at)}<small>Заявка № ${orderNo(p.id)}</small></span><span data-label="Способ">${PAYOUT_METHODS[p.method]}</span>
            <span data-label="Реквизиты"><code>${p.details.replace(/.(?=.{4})/g, '•')}</code></span><span data-label="Статус">${pill(PAYOUT_STATUS[p.status])}${p.admin_note ? html`<small>${p.admin_note}</small>` : ''}</span>
            <span class="sz-r sz-sum" data-label="Сумма">${rub(p.amount)}</span></div>`)}
        </div>${pagerEl}` : empty(I.wallet, 'Выводов пока нет', `Когда на балансе будет от ${rub(PAYOUT_MIN)}, нажмите «Вывести».`))}
      <template data-modal-tpl="payout">
        <form class="sz-form sz-wd" method="post" action="/seller/finance/payout" data-wd>
          <h2 class="sz-h2">Вывод средств</h2>
          <div class="sz-wd-avail"><span>Доступно для вывода</span><b>${rubB(b.available)}</b></div>
          <div class="sz-field"><span>Куда вывести</span>
            <div class="sz-wd-ways" role="radiogroup" aria-label="Способ вывода">${Object.entries(PAYOUT_METHODS).filter(([k]) => k !== 'sbp').map(([k, t], i) => html`<label class="sz-wd-way"><input type="radio" name="method" value="${k}" data-wd-method ${i === 0 ? 'checked' : ''}><span>${raw(WD_ICO[k] || '')}<b>${WD_SHORT[k] || t}${k === 'usdt' ? html` <i class="sz-wd-net">(TRC20)</i>` : ''}</b></span></label>`)}</div></div>
          <div class="sz-field"><span data-wd-acclbl>Карта</span>
            <div class="sz-wd-accrow ${accounts.length ? '' : 'no-acc'}" data-wd-accrow>
            <details class="sz-wd-dd" data-wd-dd>
              <summary><span data-wd-current>${accounts.length ? 'Выберите счёт' : 'Добавьте счёт'}</span><button type="button" class="sz-wd-unsel" data-wd-unsel aria-label="Снять выбор" data-tip="Снять выбор, ввести новый">${I.x}</button>${I.down || ''}</summary>
              <div class="sz-wd-list">
                ${accounts.map((a, i) => html`<div class="sz-wd-acc" data-method="${a.method}"><label><input type="radio" name="account" value="${a.id}" ${i === 0 ? 'checked' : ''} data-wd-label="${PAYOUT_METHODS[a.method]} · ${maskDetails(a.details)}"><span><b>${maskDetails(a.details)}</b><small>${PAYOUT_METHODS[a.method]}</small></span></label>
                  <button type="submit" class="sz-wd-x" formaction="/seller/finance/accounts/${a.id}/delete" formnovalidate data-confirm="Удалить счёт ${maskDetails(a.details)}? Чтобы выводить на него снова, его придётся добавить заново." aria-label="Удалить счёт" data-tip="Удалить счёт">${I.trash}</button></div>`)}
                <label class="sz-wd-add"><input type="radio" name="account" value="new" ${accounts.length ? '' : 'checked'} data-wd-label="Новый счёт">${I.plus} Добавить новый счёт</label>
              </div>
            </details>
            <label class="sz-wd-new" data-wd-new><span class="visually-hidden">Реквизиты</span><input name="details" maxlength="60" placeholder="Номер карты" autocomplete="off" spellcheck="false" data-wd-details></label>
            </div>
          </div>
          <div class="sz-field" data-wd-box data-avail="${Math.floor(b.available)}" data-min="${PAYOUT_MIN}" data-max="${PAYOUT_MAX}"><span class="sz-wd-lbl">Сумма</span>
            <input type="hidden" name="amount" value="" data-wd-amount>
            <div class="sz-wd-two">
              <label class="sz-wd-f"><small>Спишется с баланса</small><span class="sz-money sz-wd-sum"><input inputmode="decimal" placeholder="0" value="" autocomplete="off" data-wd-pay aria-label="Спишется с баланса, долларов"><i>$</i></span></label>
              <span class="sz-wd-sw" aria-hidden="true">${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h15l-4-4M20 16H5l4 4"/></svg>')}</span>
              <label class="sz-wd-f"><small data-wd-getlbl>Придёт на карту</small><span class="sz-money sz-wd-sum"><input inputmode="decimal" placeholder="0" value="" autocomplete="off" data-wd-get aria-label="Придёт на счёт"><i data-wd-unit>₽</i></span></label>
            </div>
            <small class="sz-wd-hint"><span data-wd-limits>От ${rubR(PAYOUT_MIN)} до ${rubR(PAYOUT_MAX)} на карту за одну заявку</span></small></div>
          <div class="sz-wd-calc" data-wd-fee="${Number(setting('finance_payout_fee_pct')) || 0}" data-rate="${usdRate()}">
            <div><span>Спишется с баланса <small class="sz-wd-incl">включая комиссию</small></span><b data-wd-out>0,00 $</b></div>
            <div class="sz-wd-minor"><span>Комиссия за вывод</span><b data-wd-feev>${Number(setting('finance_payout_fee_pct')) ? `${String(setting('finance_payout_fee_pct')).replace('.', ',')}%` : 'Без комиссии'}</b></div>
            <div class="sz-wd-minor" data-wd-fx><span>Курс ЦБ</span><b data-wd-fxv></b></div>
            <div class="sz-wd-total"><span data-wd-totlbl>Придёт на карту</span><b data-wd-total>0 ₽</b></div>
          </div>
          <p class="sz-muted sz-wd-note">Проверяем вручную, обычно в течение суток. Новый счёт сохранится.</p>
          <div class="sz-form-foot sz-foot-2"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отменить</button><button class="sz-btn sz-btn-main" type="submit">Вывести</button></div>
        </form>
      </template>
      ${topupModal('/seller/finance', canTopup)}`,
  });
}

// Окно вывода (разбор 7): способы — плитками с иконками
const WD_SHORT = { card: 'Карта РФ', sbp: 'СБП', usdt: 'USDT' }; // разбор 03.12: вывода на СБП нет, сеть USDT — серым
const wdIco = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const WD_ICO = { card: wdIco('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18M7 15h3"/>'), sbp: wdIco('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/>'), usdt: wdIco('<circle cx="12" cy="12" r="9"/><path d="M8 8h8M12 8v9M8.5 11.5c1 .6 2.2.9 3.5.9s2.5-.3 3.5-.9"/>') };
const uaName = (ua = '') => { const u = String(ua); const os = /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'macOS' : /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iOS' : /Linux/.test(u) ? 'Linux' : 'Устройство'; const br = /Edg\//.test(u) ? 'Edge' : /YaBrowser/.test(u) ? 'Яндекс Браузер' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'браузер'; return `${br}, ${os}`; };
const whenText = (m) => {
  const d = m.delay_mode === 'now' || !m.delay_value ? 'сразу' : `через ${m.delay_value} ${DELAY_LABEL[m.delay_mode]}`;
  const days = (x) => { const d = String(x || ''); if (d === '1234567') return 'каждый день'; if (d === '12345') return 'пн–пт'; return d.split('').map((n) => WEEKDAYS[n - 1]).join(', '); };
  const hrs = `${m.work_from}–${m.work_to}, ${days(m.work_days)}`;
  const r = { night: ', только ночью', offhours: ', в нерабочее время', in: `, только в мои часы (${hrs})`, out: `, только когда я не работаю (не ${hrs})` }[m.time_rule] || '';
  return `${TRIGGERS[m.trigger]} → ${d}${r}`;
};
// ---------- Настройки (3.11): Кабинет · Магазин · Автосообщения · Скрипты ----------
const DELAY_LABEL = { now: 'Сразу', sec: 'сек', min: 'мин', hour: 'ч' };
const PLACEHOLDERS = [['{buyer_nick}', 'имя покупателя'], ['{order_id}', 'номер заказа'], ['{product_title}', 'название товара'], ['{store_name}', 'ваш магазин']];
// 7.12.9: кнопки форматирования автосообщения (разметка — в src/fmt.js)
const FMT_TOOLS = [['b', 'Ж', 'Жирный: **текст**'], ['i', 'К', 'Курсив: *текст*'], ['u', 'Ч', 'Подчёркнутый: __текст__'], ['s', 'З', 'Зачёркнутый: ~~текст~~'],
  ['mono', '</>', 'Моноширинный: `текст`'], ['copy', '⧉', 'Копируемый фрагмент: {{ключ}} — покупатель копирует одним нажатием'], ['spoiler', '▒', 'Скрытый текст: ||пароль|| — виден после нажатия'],
  ['link', '🔗', 'Ссылка: выделите текст и нажмите'], ['ul', '•', 'Список'], ['ol', '1.', 'Нумерованный список']];
export function settingsPage({ user, store, counts, flash: f, tab, automsgs, scripts, productList, edit, fresh = false, sessions = [], sid = '', notify = {} }) {
  const tabs = [['cabinet', 'Кабинет'], ['store', 'Магазин'], ['automsgs', 'Автосообщения'], ['scripts', 'Скрипты']];
  const t = tabs.some(([k]) => k === tab) ? tab : 'cabinet';
  let body;
  if (t === 'cabinet') {
    // Две колонки (решение Arthur 30.11): слева профиль, тема, безопасность; справа уведомления
    const off = notify.all === 0;
    body = html`<div class="sz-cab">
      <div class="sz-cab-col">
        <form class="sz-card sz-form" method="post" action="/seller/settings/profile">
          <div class="sz-card-h">Профиль</div>
          <div class="sz-cab-grid">
            <label class="sz-field"><span>Почта</span><input value="${user.email}" readonly></label>
            <div class="sz-field"><span>Роль</span><div class="sz-ro">Владелец магазина</div></div>
            <label class="sz-field"><span>Имя</span><input name="name" value="${user.name || ''}" maxlength="60" placeholder="Как к вам обращаться"></label>
            <div class="sz-field sz-cab-save"><span>&nbsp;</span><button class="sz-btn sz-btn-main" type="submit">Сохранить</button></div>
          </div>
        </form>
        <div class="sz-card sz-cab-theme">
          <div class="sz-card-h">Тема</div>
          <div class="sz-seg" data-theme-seg>${[['system', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([k, l]) => html`<button type="button" data-theme-set="${k}">${l}</button>`)}</div>
        </div>
        <div class="sz-card sz-form">
          <div class="sz-card-h">Безопасность</div>
          <p class="sz-muted">Вход — по одноразовому коду на почту ${user.email}. Ниже — где сейчас открыт ваш аккаунт.</p>
          <ul class="sz-sess">${sessions.map((x) => html`<li><span>${I.user}<span><b>${uaName(x.user_agent)}</b><small>${x.token_hash === sid ? 'Это устройство' : `Был активен ${fmtDT(x.last_seen_at || x.created_at)}`}</small></span></span>
            ${x.token_hash === sid ? html`<span class="sz-sess-me"><i class="sz-sess-cur">Сейчас</i><form method="post" action="/logout" data-no-spa><button class="sz-btn sz-btn-ghost" type="submit">Выйти</button></form></span>` : html`<form method="post" action="/seller/settings/sessions/revoke"><input type="hidden" name="sid" value="${x.token_hash}"><button class="sz-btn sz-btn-ghost" type="submit">Выйти</button></form>`}</li>`)}</ul>
          <div class="sz-form-foot sz-sess-foot">
            ${sessions.length > 1 ? html`<form method="post" action="/seller/settings/sessions/others"><button class="sz-btn sz-btn-line" type="submit">Завершить другие сеансы</button></form>` : ''}
            <form method="post" action="/seller/settings/sessions/all" data-no-spa data-confirm="Выйти со всех устройств, включая это? Чтобы войти снова, понадобится код с почты."><button class="sz-btn sz-btn-ghost sz-danger" type="submit">Выйти со всех устройств</button></form>
          </div>
        </div>
      </div>
      <form class="sz-card sz-form sz-cab-col ${off ? 'is-off' : ''}" id="notify" method="post" action="/seller/settings/notify">
        <div class="sz-card-h">Уведомления</div>
        <div class="sz-nlist sz-nmain">
          <label class="sz-nrow"><span class="sz-evt-i">${I.bell}</span><span>Все уведомления<small class="sz-muted">Ответы поддержки придут в любом случае</small></span><input type="checkbox" class="sz-tgl" name="n_all" value="1" ${off ? '' : 'checked'} data-notify data-notify-all></label>
          <label class="sz-nrow"><span class="sz-evt-i sz-evt-num"><i>3</i></span><span>Счётчики в меню<small class="sz-muted">Цифры у вкладок «Заказы» и «Чаты»</small></span><input type="checkbox" class="sz-tgl" name="n_badges" value="1" ${notify.badges !== 0 ? 'checked' : ''} data-notify></label>
        </div>
        <div class="sz-nrest">
          <div class="sz-card-h sz-nfmt-h">О чём сообщать <span class="sz-muted">в колокольчике</span></div>
          <div class="sz-nlist">${Object.entries(NOTIFY).map(([k, l]) => html`<label class="sz-nrow"><span class="sz-evt-i sz-evt-c-${k}">${I[{ order: 'bag', dispute: 'info', refund: 'refund', review: 'star', stock: 'box', support: 'chat', finance: 'wallet', credit: 'wallet' }[k]]}</span><span>${l}</span><input type="checkbox" class="sz-tgl" name="n_${k}" value="1" ${notify[k] ? 'checked' : ''} data-notify></label>`)}</div>
          <div class="sz-card-h sz-nfmt-h">Как сообщать</div>
          <div class="sz-nlist">${Object.entries(NOTIFY_FMT).map(([k, l]) => html`<label class="sz-nrow"><span class="sz-evt-i">${I[k === 'push' ? 'bell' : 'ads']}</span><span>${l}<small class="sz-muted">${k === 'push' ? 'Карточка над колокольчиком, пока кабинет открыт' : 'Сигнал при новом заказе или сообщении'}</small></span><input type="checkbox" class="sz-tgl" name="n_${k}" value="1" ${notify[k] ? 'checked' : ''} data-notify></label>`)}</div>
        </div>
      </form>
    </div>`;
  } else if (t === 'store') {
    body = html`<form class="sz-card sz-form sz-narrow" method="post" action="/seller/settings/store">
        <div class="sz-card-h">Основное</div>
        <label class="sz-field"><span>Название магазина</span><input name="name" value="${store.name}" maxlength="40" required></label>
        <label class="sz-field"><span>Короткое описание магазина <em>до 120 символов, видно на странице магазина</em></span><textarea name="about" rows="3" maxlength="120" data-count="120" placeholder="Например: ключи GTA VI и пополнение Steam за 5 минут">${store.about || ''}</textarea></label>
        <div class="sz-field"><span>Логотип <em>квадрат, JPG, PNG или WebP</em></span>
          <div class="sz-logo" data-logo>
            <span class="sz-logo-img" data-logo-img>${store.logo ? html`<img src="${store.logo}" alt="">` : store.name.slice(0, 1).toUpperCase()}</span>
            <label class="sz-btn sz-btn-ghost">Загрузить<input type="file" accept="image/png,image/jpeg,image/webp" data-logo-input hidden></label>
            <button type="button" class="sz-logo-del" data-logo-del ${store.logo ? '' : 'hidden'}>Убрать</button>
            <small class="sz-muted">Покупатели видят логотип на странице вашего магазина, рядом с описанием</small>
          </div></div>
        <div class="sz-field"><span>Адрес магазина</span><div class="sz-ro"><a href="/store/${store.slug}" target="_blank" rel="noopener" data-no-spa>/store/${store.slug}</a></div></div>
        <div class="sz-form-foot"><button class="sz-btn sz-btn-ink" type="submit">Сохранить</button></div>
      </form>`;
  } else if (t === 'automsgs') {
    const a = edit || { trigger: '', delay_mode: 'now', delay_value: 0, enabled: 1, products: null, time_rule: 'any', work_from: '10:00', work_to: '19:00', work_days: '12345' };
    const rule = TIME_RULES[a.time_rule] ? a.time_rule : 'any';
    const step = (n, title, inner, hint = '') => html`<div class="am-step" data-am-step="${n}"><div class="am-step-h"><i>${n}</i><b>${title}</b>${hint ? html`<small>${hint}</small>` : ''}</div>${inner}</div>`;
    const open = Boolean(edit || fresh); // форма видна только при создании или изменении
    // Время работы: выбор из списка по 30 минут вместо поля time
    const HALF = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
    const timeSel = (name, val, label) => html`<select name="${name}" class="am-time" aria-label="${label}">${HALF.map((t) => html`<option value="${t}" ${t === val ? 'selected' : ''}>${t}</option>`)}</select>`;
    body = html`<div class="sz-split am-split ${open ? 'is-open' : 'is-closed'}">
      <div class="sz-card am-list">
        <div class="am-list-h"><div><b>Ваши автосообщения</b><small class="sz-muted">Уходят в чат заказа от вашего имени, покупатель видит метку «Автосообщение»</small></div>
          <a class="sz-btn sz-btn-main" href="/seller/settings?tab=automsgs&new=1">${I.plus} Новое автосообщение</a></div>
        ${automsgs.length || fresh ? html`<div class="sz-list" data-am-list>${automsgs.map((m) => html`<div class="sz-li ${m.enabled ? '' : 'is-off'} ${edit?.id === m.id ? 'is-cur' : ''}">
            <a class="sz-grow am-li-main" href="/seller/settings?tab=automsgs&edit=${m.id}"><b>${m.name}</b><small>${whenText(m)} · ${m.products ? `товаров: ${m.products.length}` : 'все товары'}</small><p class="sz-clip">${plainText(m.body)}</p></a>
            <div class="sz-li-acts">
              <form method="post" action="/seller/settings/automsgs/${m.id}/toggle"><button class="sz-switch ${m.enabled ? 'is-on' : ''}" type="submit" role="switch" aria-checked="${m.enabled ? 'true' : 'false'}" aria-label="${m.enabled ? 'Выключить автосообщение' : 'Включить автосообщение'}" data-tip="${m.enabled ? 'Включено — нажмите, чтобы выключить' : 'Выключено — нажмите, чтобы включить'}"><i></i></button></form>
              <a class="sz-ibtn" href="/seller/settings?tab=automsgs&edit=${m.id}" aria-label="Изменить" data-tip="Изменить">${I.gear}</a>
              <form method="post" action="/seller/settings/automsgs/${m.id}/duplicate"><button class="sz-ibtn" type="submit" aria-label="Дублировать" data-tip="Сделать копию (выключенной) и открыть её">${I.copy}</button></form>
              <form method="post" action="/seller/settings/automsgs/${m.id}/delete" data-confirm="Удалить автосообщение «${m.name}»?"><button class="sz-ibtn" type="submit" aria-label="Удалить" data-tip="Удалить">${I.trash}</button></form>
            </div></div>`)}${fresh ? html`<div class="sz-li is-cur am-li-new"><div class="sz-grow am-li-main"><b data-am-new-name>Новое автосообщение</b><small>Черновик · ещё не сохранено</small></div></div>` : ''}</div>` : html`<p class="sz-muted">Пока нет ни одного. Нажмите «Новое автосообщение».</p>`}
      </div>
      ${open ? html`<form class="sz-card sz-form am-form" method="post" action="/seller/settings/automsgs${edit ? `/${edit.id}` : ''}" novalidate data-am-form data-am-key="${edit ? edit.id : 'new'}">
        <div class="sz-card-h am-form-h"><span>${edit ? html`Изменить «${edit.name}»` : 'Новое автосообщение'}</span><a class="sz-ibtn am-x" href="/seller/settings?tab=automsgs" aria-label="Закрыть" data-tip="Закрыть">${I.x}</a></div>
        ${step(1, 'Название', html`<input name="name" value="${a.name || ''}" maxlength="80" required placeholder="Например, Спасибо за покупку" aria-label="Название">`, 'видите только вы')}
        ${step(2, 'Когда отправить', html`<div class="am-opts">${Object.entries(TRIGGERS).map(([k, l]) => html`<label class="am-opt"><input type="radio" name="trigger" value="${k}" ${a.trigger === k ? 'checked' : ''} required><span>${l}</span></label>`)}</div>
          <div class="am-delay"><div class="sz-seg">${[['now', 'Сразу'], ['min', 'Через минуты'], ['hour', 'Через часы']].map(([k, l]) => html`<label><input type="radio" name="delay_mode" value="${k}" ${(a.delay_mode === 'sec' ? 'min' : a.delay_mode) === k ? 'checked' : ''}><span>${l}</span></label>`)}</div>
            <input name="delay_value" inputmode="numeric" value="${a.delay_value || ''}" placeholder="Сколько" class="am-num" aria-label="Через сколько"></div>`)}
        ${step(3, 'В какое время', html`<div class="sz-seg am-rule">${Object.entries(TIME_RULES).map(([k, l]) => html`<label><input type="radio" name="time_rule" value="${k}" ${rule === k ? 'checked' : ''}><span>${l}</span></label>`)}</div>
          <div class="am-hours"><div class="am-hours-row"><span>Мои часы работы</span><span class="am-tw">с ${timeSel('work_from', a.work_from || '10:00', 'С')}</span><span class="am-tw">до ${timeSel('work_to', a.work_to || '19:00', 'До')}</span></div>
            <div class="am-days">${WEEKDAYS.map((d, i) => html`<label><input type="checkbox" name="work_days" value="${i + 1}" ${String(a.work_days || '12345').includes(String(i + 1)) ? 'checked' : ''}><span>${d}</span></label>`)}</div>
            <small class="sz-muted">Время московское. Можно через полночь, например 22:00 — 06:00. Пример: «Только когда я не работаю» + текст «Заказ увидим утром, с 10:00».</small></div>`)}
        ${step(4, 'Для каких товаров', html`<div class="sz-seg am-scope"><label><input type="radio" name="scope" value="all" ${a.products ? '' : 'checked'}><span>Все товары</span></label><label><input type="radio" name="scope" value="some" ${a.products ? 'checked' : ''}><span>Выбранные</span></label></div>
          <div class="sz-chk-list am-prods">${productList.map((p) => html`<label class="sz-chk ${p.status === 'draft' ? 'is-draft' : ''}"><input type="checkbox" name="products" value="${p.id}" ${a.products?.includes(p.id) ? 'checked' : ''} data-am-prod><span>${p.title}</span>${p.status === 'draft' ? html`<i class="sz-draft-tag">Черновик</i>` : p.status === 'paused' ? html`<i class="sz-draft-tag">Приостановлен</i>` : ''}</label>`)}</div>`)}
        ${step(5, 'Текст', html`<div class="am-fmt" role="toolbar" aria-label="Форматирование">${FMT_TOOLS.map(([k, label, tip]) => html`<button type="button" class="am-fmt-b am-fmt-${k}" data-fmt="${k}" data-tip="${tip}" aria-label="${tip}">${label}</button>`)}</div>
          <textarea name="body" rows="6" maxlength="3000" required data-count="3000" aria-label="Текст" data-fmt-area>${a.body || ''}</textarea>
          <div class="am-preview"><span class="am-preview-h">Так увидит покупатель</span><div class="msg msg-them"><div class="msg-b"><span class="sc-auto-tag">Автосообщение</span><span data-fmt-preview>${formatted(a.body || '')}</span></div></div></div>
          <small class="sz-muted">Подстановки: ${PLACEHOLDERS.map(([k, l]) => html`<button type="button" class="sz-chip" data-insert="${k}" title="${l}">${k}</button> `)}</small>`)}
        <label class="sz-chk" data-tip="Выключенное автосообщение сохранится, но отправляться не будет"><input type="checkbox" name="enabled" value="1" ${a.enabled ? 'checked' : ''}><span>Включено</span></label>
        <div class="am-draft-note" data-am-restored hidden>Восстановили несохранённые изменения. <button type="button" data-am-discard>Отменить их</button></div>
        <div class="sz-form-foot"><a class="sz-btn sz-btn-ghost" href="/seller/settings?tab=automsgs" data-am-cancel>Отмена</a><button class="sz-btn sz-btn-main" type="submit">${edit ? 'Сохранить' : 'Создать'}</button></div>
      </form>` : ''}</div>`;
  } else {
    const s = edit || {};
    const cats = [...new Set(scripts.map((x) => x.category))];
    body = html`<div class="sz-split">
      <div class="sz-card">
        <div class="sz-card-h">Скрипты <span class="sz-muted">Готовые ответы в чате. Первые девять — по Ctrl+Shift+1…9</span></div>
        ${scripts.length ? cats.map((c) => html`<div class="sz-list-h">${c}</div><div class="sz-list">${scripts.filter((x) => x.category === c).map((x) => html`<div class="sz-li">
            <div class="sz-grow"><b>${scripts.indexOf(x) < 9 ? html`<kbd>Ctrl+Shift+${scripts.indexOf(x) + 1}</kbd> ` : ''}${x.title}</b><p class="sz-clip">${x.body}</p></div>
            <div class="sz-li-acts"><a class="sz-ibtn" href="/seller/settings?tab=scripts&edit=${x.id}" aria-label="Изменить" data-tip="Изменить">${I.gear}</a>
              <form method="post" action="/seller/settings/scripts/${x.id}/delete" data-confirm="Удалить скрипт «${x.title}»?"><button class="sz-ibtn" type="submit" aria-label="Удалить">${I.trash}</button></form></div></div>`)}</div>`)
          : html`<p class="sz-muted">Скриптов пока нет.</p>`}
      </div>
      <form class="sz-card sz-form" method="post" action="/seller/settings/scripts${edit ? `/${edit.id}` : ''}">
        <div class="sz-card-h">${edit ? 'Изменить скрипт' : 'Новый скрипт'}</div>
        <label class="sz-field"><span>Категория</span><input name="category" value="${s.category || 'Общие'}" maxlength="40" list="sc-cats"><datalist id="sc-cats">${cats.map((c) => html`<option value="${c}">`)}</datalist></label>
        <label class="sz-field"><span>Название</span><input name="title" value="${s.title || ''}" maxlength="60" required placeholder="Например, Где ключ"></label>
        <label class="sz-field"><span>Текст</span><textarea name="body" rows="5" maxlength="2000" required data-count="2000">${s.body || ''}</textarea>
          <small class="sz-muted">Подстановки: ${PLACEHOLDERS.map(([k, l]) => html`<button type="button" class="sz-chip" data-insert="${k}" title="${l}">${k}</button> `)}</small></label>
        <div class="sz-form-foot">${edit ? html`<a class="sz-btn sz-btn-ghost" href="/seller/settings?tab=scripts">Отмена</a>` : ''}<button class="sz-btn sz-btn-main" type="submit">${edit ? 'Сохранить' : 'Добавить'}</button></div>
      </form></div>`;
  }
  return shell({
    user, store, counts, title: 'Настройки', active: 'settings',
    body: html`${pageHead('Настройки')}
      <nav class="sz-tabs">${tabs.map(([k, l]) => html`<a href="/seller/settings?tab=${k}" class="${t === k ? 'is-on' : ''}">${l}</a>`)}</nav>
      ${flash(f)}${body}`,
  });
}

// ---------- Публичная страница магазина ----------
export function storePage({ user, categories, store, list }) {
  return layout({
    title: store.name, user, categories, styles: ['/static/seller.css'],
    body: html`<div class="wrap sl-public">
      <div class="sl-pub-head glass"><span class="sl-ava sl-ava-lg">${store.logo ? html`<img src="${store.logo}" alt="">` : store.name.slice(0, 1).toUpperCase()}</span>
        <div><h1>${store.name}</h1>${store.about ? html`<p class="muted">${store.about}</p>` : ''}<small class="muted">На ${config.brand} с ${new Date(store.created_at).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</small></div></div>
      ${list.length ? html`<div class="pgrid">${list.map((p) => productCard(asResolved(p)))}</div>` : html`<p class="muted">Товары скоро появятся.</p>`}
    </div>`,
  });
}
export { fmtD };
