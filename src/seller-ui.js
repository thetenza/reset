// Общие части кабинета продавца: отдельная зона со своим каркасом (ТЗ 3.6–3.11).
import { usdRate } from './fx.js';
// Левое меню во всю высоту у края экрана, шапка: баланс, уведомления, тема, меню аккаунта. Без каталога и поиска витрины.
import { AsyncLocalStorage } from 'node:async_hooks';
import { html, raw, formatPrice } from './html.js';
import { setting } from './settings.js';
import { logo } from './views.js';
import { config } from './config.js';
import { RESET_PATH } from './logo.js';

export const ico = (d, size = 18) => raw(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
export const I = {
  dash: ico('<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>'),
  box: ico('<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
  ads: ico('<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>'),
  // разбор 20: в уведомлениях заказ — тележка (сумка походила на корзину для мусора), звезда по центру
  cart: ico('<circle cx="9" cy="20" r="1.3"/><circle cx="17.5" cy="20" r="1.3"/><path d="M2.5 3.5h2.6l2.3 11.2a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.5-1.1L20.6 8H6.2"/>'),
  starC: ico('<path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>'),
  bag: ico('<path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'),
  chat: ico('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  flag: ico('<path d="M9 7.5V6a3 3 0 0 1 6 0v1.5"/><rect x="7" y="7.5" width="10" height="12" rx="5"/><path d="M12 11v8.5M7 12H4M20 12h-3M7.5 16.5 5 18.5M16.5 16.5l2.5 2M7.5 9.5 5 7.5M16.5 9.5 19 7.5"/>'), // разбор 03.12: снова жук (bug = жук)
  shield: ico('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'),
  wallet: ico('<path d="M3 7a2 2 0 0 1 2-2h13v4"/><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M16 13.5h2"/>'),
  store: ico('<path d="M4 9l1.5-5h13L20 9M4 9h16M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5 11v9h14v-9M10 20v-5h4v5"/>'),
  plus: ico('<path d="M12 5v14M5 12h14"/>'),
  search: ico('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>', 16),
  back: ico('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  refund: ico('<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M20.5 3.5V8H16"/><path d="M10.5 16V8.5h2.6a2.1 2.1 0 0 1 0 4.2H9M9 14.5h4"/>'),
  ext: ico('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 16),
  key: ico('<circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2"/>'),
  x: ico('<path d="M6 6l12 12M18 6L6 18"/>', 16),
  img: ico('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>', 22),
  send: raw('<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round" d="M3.5 20.2 21 12 3.5 3.8l.02 6.38L15 12 3.52 13.82z"/></svg>'), // тот же самолётик, что у покупателя
  clock: ico('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 16),
  check: ico('<path d="M5 12l5 5L20 7"/>', 16),
  user: ico('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', 16),
  chevD: ico('<path d="M6 9l6 6 6-6"/>', 16),
  chevL: ico('<path d="M15 6l-6 6 6 6"/>', 16),
  chevR: ico('<path d="M9 6l6 6-6 6"/>', 16),
  bell: ico('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>'),
  menu: ico('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  side: ico('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>'),
  dots: ico('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>', 18),
  copy: ico('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>', 14),
  eye: ico('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 16),
  trash: ico('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 16),
  grip: ico('<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>', 16),
  gear: ico('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', 16),
  out: ico('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', 16),
  heart: ico('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>', 16),
  msg: ico('<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>', 16),
  clip: ico('<path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>'),
  quick: ico('<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12.5h5"/>'),
  bolt: ico('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', 16),
  tag: ico('<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>', 16),
  expand: ico('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>', 16),
  shrink: ico('<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>', 16),
  filter: ico('<path d="M3 5h18l-7 9v6l-4-2v-4z"/>', 16),
  down: ico('<path d="M12 5v14M5 12l7 7 7-7"/>', 16),
  star: ico('<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z"/>', 14),
  info: ico('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>', 14),
  // разбор 19: весы — споры, два пузыря — сообщения (в уведомлениях)
  scales: ico('<circle cx="12" cy="3.6" r="1.5"/><path d="M12 5.1V20M8 20h8M5 7l7-1.5L19 7"/><path d="M5 7 2.5 13a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0z"/>'),
  bubbles: ico('<path d="M4.5 3.5h9a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H8.5l-3 2.5v-2.5h-1a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2z"/><path d="M15.5 8.5h4a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2h-1v2.5l-3-2.5h-5a2 2 0 0 1-2-2v-1"/>'),
};

// Валюта кабинета продавца: по умолчанию рубли, выбор ₽ $ € в «Настройках» → «Отображение сумм» (решение Arthur 01.12, 6-й разбор).
// Деньги хранятся в рублях; на экране пересчитываем по курсу. Курс пока фиксированный — до подключения платёжки.
export const curStore = new AsyncLocalStorage();
export const CURS = { USD: { sym: '$', get rate() { return 1 / usdRate(); } }, RUB: { sym: '₽', rate: 1 }, EUR: { sym: '€', rate: 1 / 92 } };
export const curNow = () => (CURS[curStore.getStore()?.cur] ? curStore.getStore().cur : 'RUB');
export const curSym = () => CURS[curNow()].sym;
export const toCur = (n) => Math.round((n ?? 0) * CURS[curNow()].rate * 100) / 100;
export const rub = (n) => formatPrice(toCur(n), curNow()).replace(',00', '');
export const balNow = () => (CURS[curStore.getStore()?.bal] ? curStore.getStore().bal : 'RUB');
export const rubB = (n) => formatPrice(Math.round((n ?? 0) * CURS[balNow()].rate * 100) / 100, balNow()).replace(',00', '');
// цены, которые продавец вводит в рублях (редактор товара): без пересчёта
export const rubR = (n) => formatPrice(n ?? 0, 'RUB').replace(',00', '');
const TZ = { timeZone: 'Europe/Moscow' };
export const fmtDT = (t) => { const d = typeof t === 'number' ? t : Date.parse(t); return d ? new Date(d).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...TZ }) : '—'; };
export const fmtD = (t) => { const d = typeof t === 'number' ? t : Date.parse(t); return d ? new Date(d).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', ...TZ }) : '—'; };
export const timeShort = (ms) => {
  if (!ms) return '';
  const d = new Date(ms); const same = d.toLocaleDateString('ru-RU', TZ) === new Date().toLocaleDateString('ru-RU', TZ);
  return d.toLocaleString('ru-RU', { ...(same ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }), ...TZ });
};
export const leftTime = (ms) => { const h = Math.max(0, Math.ceil(ms / 3_600_000)); return h >= 1 ? `${h} ч` : 'меньше часа'; };
export const pill = (info) => html`<span class="st st-${info.tone}">${info.label}</span>`;
export const thumb = (src, cls = 'sz-thumb') => html`<span class="${cls}">${src ? html`<img src="${src}" alt="" loading="lazy">` : I.box}</span>`;
export const flash = (f) => (!f ? '' : f.ok ? html`<span hidden data-toast-msg="${f.text}" data-toast-ok="1"></span>` : html`<div class="sz-flash is-warn" role="status">${f.text}</div>`);
export const tip = (text) => html`<button type="button" class="sz-tip" data-tip="${text}" aria-label="${text}">?</button>`;
export const shortId = (id) => String(id || '').replace(/^[a-z]+_/, '').slice(0, 8).toUpperCase();
export const copyId = (id, label = shortId(id)) => html`<button type="button" class="sz-id" data-copy="${id}" data-tip="Скопировать">${label}${I.copy}</button>`;
export const qs = (base, params, patch = {}) => {
  const p = new URLSearchParams();
  Object.entries({ ...params, ...patch }).forEach(([k, v]) => { [].concat(v ?? []).forEach((x) => { if (x !== '' && x !== null && x !== undefined) p.append(k, x); }); });
  const s = p.toString();
  return s ? `${base}?${s}` : base;
};

// Пагинация: «‹ 1 2 3 ›» + выбор размера страницы
export function pager(base, params, data, sizes = [10, 20, 50, 100]) {
  if (data.total <= Math.min(...sizes)) return '';
  const pages = [];
  for (let i = 1; i <= data.pages; i++) if (i === 1 || i === data.pages || Math.abs(i - data.page) <= 1) pages.push(i); else if (pages[pages.length - 1] !== '…') pages.push('…');
  return html`<div class="sz-pager">
    <a class="sz-pg ${data.page <= 1 ? 'is-off' : ''}" href="${qs(base, params, { page: data.page - 1 })}" aria-label="Назад">${I.chevL}</a>
    ${pages.map((n) => (n === '…' ? html`<span class="sz-pg-gap">…</span>` : html`<a class="sz-pg ${n === data.page ? 'is-on' : ''}" href="${qs(base, params, { page: n })}">${n}</a>`))}
    <a class="sz-pg ${data.page >= data.pages ? 'is-off' : ''}" href="${qs(base, params, { page: data.page + 1 })}" aria-label="Вперёд">${I.chevR}</a>
    <form class="sz-pg-size" method="get" action="${base}">${Object.entries(params).filter(([k, v]) => k !== 'size' && k !== 'page' && v).map(([k, v]) => [].concat(v).map((x) => html`<input type="hidden" name="${k}" value="${x}">`))}
      <select name="size" data-autosubmit aria-label="Строк на странице">${sizes.map((s) => html`<option value="${s}" ${data.size === s ? 'selected' : ''}>${s} на странице</option>`)}</select></form>
  </div>`;
}

// Заголовок колонки с сортировкой в 3 клика: по возрастанию → по убыванию → по умолчанию
const SORT_WORDS = { title: ['от А до Я', 'от Я до А'], price: ['сначала дешёвые', 'сначала дорогие'], amount: ['сначала дешёвые', 'сначала дорогие'], sales: ['сначала меньше продаж', 'сначала больше продаж'], stock: ['сначала меньше остаток', 'сначала больше остаток'], created: ['сначала старые', 'сначала новые'], date: ['сначала старые', 'сначала новые'], number: ['сначала старые', 'сначала новые'], review: ['сначала низкие оценки', 'сначала высокие оценки'] };
export function sortTh(base, params, key, label, cls = '') {
  const on = params.sort === key;
  const next = !on ? { sort: key, dir: 'asc' } : params.dir === 'asc' ? { sort: key, dir: 'desc' } : { sort: '', dir: '' };
  const [up, down] = SORT_WORDS[key] || ['по возрастанию', 'по убыванию'];
  const hint = !on ? `Сортировка: ${up}` : params.dir === 'asc' ? `Сортировка: ${down}` : 'Убрать сортировку';
  return html`<a class="sz-sort ${cls} ${on ? `is-${params.dir}` : ''}" href="${qs(base, params, { ...next, page: '' })}" data-tip="${hint}">${label}<i aria-hidden="true"></i></a>`;
}

export const PERIOD_LABEL = { all: 'За всё время', today: 'Сегодня', yesterday: 'Вчера', d7: '7 дней', d30: '30 дней', m6: '6 месяцев', y1: 'Год' };
export function periodSelect(params, name = 'period') {
  return html`<select name="${name}" data-autosubmit aria-label="Период">${Object.entries(PERIOD_LABEL).map(([k, t]) => html`<option value="${k}" ${(params[name] || 'all') === k ? 'selected' : ''}>${t}</option>`)}</select>`;
}

// ---------- Каркас зоны продавца ----------
const NAV = [
  ['dashboard', '/seller', 'dash', 'Дашборд'],
  ['products', '/seller/products', 'box', 'Товары'],
  ['orders', '/seller/orders', 'bag', 'Заказы'],
  ['chats', '/seller/chats', 'chat', 'Чаты'],
  ['ads', '/seller/ads', 'ads', 'Реклама'],
  ['finance', '/seller/finance', 'wallet', 'Финансы'],
];
const NAV_OFF = { chats: 'cab_seller_chats', ads: 'cab_seller_ads', finance: 'cab_seller_finance' };
export function shell({ user, store, title, active, body, counts = {}, wide = false, bare = false }) {
  const n = { orders: counts.toDeliver, chats: counts.unread };
  const nick = user.name || user.nickname || user.email.split('@')[0];
  return html`<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${title} — ${config.brand} Seller</title>
<script src="/static/theme.js"></script>
<script src="/static/seller-head.js"></script>
<link rel="stylesheet" href="/static/styles.css">
<link rel="stylesheet" href="/static/seller.css">
<link rel="stylesheet" href="/static/money.css">
<link rel="stylesheet" href="/static/lightbox.css">
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
</head>
<body class="sz-body ${setting('ui_load_bar') ? '' : 'no-loadbar'}">
<div class="sz" data-sl data-title="${title} — ${config.brand} Seller">
  <aside class="sz-side" data-side aria-label="Меню кабинета продавца"><span class="sz-rz" data-rz="menu" aria-hidden="true"></span>
    <div class="sz-side-top">
      <a class="sz-logo" href="/seller" aria-label="Кабинет продавца">${logo('sz-logo-svg')}${raw(`<svg class="sz-mark" viewBox="0 0 1111 1282" aria-hidden="true"><path fill="currentColor" d="${RESET_PATH}"/></svg>`)}<span class="sz-logo-tag">Seller</span></a>
      <button type="button" class="sz-ibtn sz-collapse" data-side-toggle aria-label="Свернуть меню" title="Свернуть меню">${I.side}</button>
    </div>
    ${setting('cab_seller_finance') ? html`<a class="sz-bal" href="/seller/finance" title="Баланс">${I.wallet}<span class="sz-bal-t"><small>Баланс</small><b>${rubB(counts.available || 0)}</b></span></a>` : ''}
    <nav class="sz-nav">
      ${NAV.filter(([key]) => !NAV_OFF[key] || setting(NAV_OFF[key])).map(([key, href, icon, label]) => html`<a href="${href}" class="sz-link ${active === key ? 'is-on' : ''}" ${active === key ? raw('aria-current="page"') : ''} title="${label}">
        ${I[icon]}<span class="sz-link-t">${label}</span>${n[key] ? html`<span class="sz-n">${n[key]}</span>` : ''}</a>`)}
      <button type="button" class="sz-link sz-link-bug" data-bug-open title="Сообщить об ошибке">${I.flag}<span class="sz-link-t">Сообщить об ошибке</span></button>
    </nav>
    <div class="sz-side-foot">
      <div class="sz-foot-row">
        <div class="sz-pop-wrap" data-pop>
          <button type="button" class="sz-ibtn" data-pop-btn data-bell aria-label="Уведомления" title="Уведомления" aria-expanded="false">${I.bell}${counts.events ? html`<span class="sz-dot" data-bell-dot>${counts.events > 99 ? '99+' : counts.events}</span>` : ''}</button>
          <div class="sz-pop sz-bell" data-bell-list><div class="sz-pop-h">Уведомления <a href="/seller/chats/notifications">Все</a></div><div data-bell-items><p class="sz-muted sz-pad">Загружаем…</p></div></div>
        </div>
        <button type="button" class="eclipse" data-sz-theme role="switch" aria-label="Тёмная тема" title="Светлая / тёмная тема"><span class="ec-track"><span class="ec-sun"></span><span class="ec-moon"></span></span></button>
      </div>
      <div class="sz-pop-wrap sz-acc" data-pop>
        <button type="button" class="sz-acc-btn" data-pop-btn aria-label="Меню аккаунта" aria-expanded="false"><span class="sz-ava">${store.logo ? html`<img src="${store.logo}" alt="">` : store.name.slice(0, 1).toUpperCase()}</span><span class="sz-acc-t"><b>${store.name}</b><small>${nick}</small></span>${I.chevD}</button>
        <div class="sz-pop sz-acc-pop">
          <div class="sz-acc-head"><span class="sz-ava">${store.logo ? html`<img src="${store.logo}" alt="">` : store.name.slice(0, 1).toUpperCase()}</span><span><b>${store.name}</b><small>Магазин (Владелец)</small></span></div>
          <a href="/seller/settings">${I.gear}Настройки кабинета</a>
          <a href="/seller/settings?tab=store">${I.store}Настройки магазина</a>
          <i class="sz-acc-sep"></i>
          <a href="/store/${store.slug}" target="_blank" rel="noopener" data-no-spa>${I.ext}Магазин на сайте</a>
          <a href="/" data-no-spa>${I.ext}На площадку</a>
          <a href="/account/purchases" data-no-spa>${I.bag}Мои покупки</a>
          ${user?.isAdmin ? html`<a href="/admin" data-no-spa>${I.shield}Админка</a>` : ''}
          <form method="post" action="/logout" data-no-spa><button type="submit">${I.out}Выйти</button></form>
        </div>
      </div>
    </div>
  </aside>
  <div class="sz-scrim" data-side-close></div>
  <div class="sz-body-col">
    <header class="sz-top">
      <button type="button" class="sz-ibtn sz-burger" data-side-open aria-label="Меню">${I.menu}</button>
      <div class="sz-top-title">${title}</div>
    </header>
    <main class="sz-main ${wide ? 'is-wide' : ''} ${bare ? 'is-bare' : ''}" id="main">${body}</main>
  </div>
  <div class="sz-toast" data-toast role="status" aria-live="polite" hidden></div>
</div>
<div class="sz-modal" data-modal hidden><div class="sz-modal-card" role="dialog" aria-modal="true"><button type="button" class="sz-ibtn sz-modal-x" data-modal-close aria-label="Закрыть">${I.x}</button><div data-modal-body></div></div></div>
<svg class="sz-defs" width="0" height="0" aria-hidden="true"><defs><linearGradient id="szPanGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffa24c"/><stop offset=".55" stop-color="#ff6a13"/><stop offset="1" stop-color="#e5484d"/></linearGradient></defs></svg>
<script src="/static/copytip.js" defer></script>
<script src="/static/seller.js" defer></script>
<script src="/static/seller-select.js" defer></script>
<script src="/static/lightbox.js" defer></script>
<script src="/static/bug.js" defer></script>
</body>
</html>`;
}

export const pageHead = (title, right = '', sub = '') => html`<div class="sz-head"><div><h1 class="sz-h1">${title}</h1>${sub ? html`<p class="sz-sub">${sub}</p>` : ''}</div>${right ? html`<div class="sz-head-r">${right}</div>` : ''}</div>`;
export const empty = (icon, title, text, action = '') => html`<div class="sz-card sz-empty">${icon}<b>${title}</b>${text ? html`<p>${text}</p>` : ''}${action}</div>`;
