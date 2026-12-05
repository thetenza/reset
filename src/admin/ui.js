// Каркас админки: тот же стиль, что у кабинета продавца (seller.css + seller.js), своё меню по группам (ТЗ 12.2.2).
import { html, raw } from '../html.js';
import { logo } from '../views.js';
import { config } from '../config.js';
import { setting } from '../settings.js';
import { RESET_PATH } from '../logo.js';
import { I, ico, curNow } from '../seller-ui.js';
import { staffOf, COLORS } from './core.js';

export * from '../seller-ui.js';
export const A = {
  folder: ico('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  users: ico('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>'),
  tree: ico('<rect x="3" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="10" width="7" height="5" rx="1.5"/><rect x="14" y="17" width="7" height="4" rx="1.5"/><path d="M6.5 8v10.5H14M6.5 12.5H14"/>'),
  shield: ico('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
  scale: ico('<circle cx="12" cy="3.6" r="1.5"/><path d="M12 5.1V20M8 20h8M5 7l7-1.5L19 7"/><path d="M5 7 2.5 13a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0z"/>'), // разбор 22: весы как в кабинете продавца (шарик сверху)
  undo: ico('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  head: ico('<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="2.5" y="13" width="4" height="6" rx="1.5"/><rect x="17.5" y="13" width="4" height="6" rx="1.5"/><path d="M19.5 19a3 3 0 0 1-3 3H13"/>'),
  tpl: ico('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
  home: ico('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><rect x="9.5" y="14" width="5" height="6" rx="1"/>'),
  sliders: ico('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  log: ico('<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>'),
  team: ico('<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/><circle cx="4.5" cy="10" r="2"/><circle cx="19.5" cy="10" r="2"/>'),
  upload: ico('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>', 16),
  download: ico('<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>', 16),
  lock: ico('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 16),
  unlock: ico('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>', 16),
  up: ico('<path d="M6 15l6-6 6 6"/>', 16),
  edit: ico('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>', 16),
  globe: ico('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', 16),
  pulse: ico('<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>'),
  bug: ico('<rect x="7" y="8" width="10" height="12" rx="5"/><path d="M9 8a3 3 0 0 1 6 0M12 12v8M3 13h4M17 13h4M4 7l3 2M20 7l-3 2M4 19l3-2M20 19l-3-2"/>'),
  flag: ico('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>', 16),
};

// Меню: группы как в ТЗ 12.2.2, названия — как привычно Arthur
const NAV = [
  [null, [['dash', '/admin', 'dash', 'Дашборд']]],
  ['Операции', [['users', '/admin/users', 'users', 'Пользователи'], ['sellers', '/admin/sellers', 'store', 'Продавцы'], ['products', '/admin/products', 'box', 'Товары'],
    ['categories', '/admin/categories', 'tree', 'Категории'], ['orders', '/admin/orders', 'bag', 'Заказы'], ['finance', '/admin/finance', 'wallet', 'Финансы'], ['ledger', '/admin/ledger', 'log', 'Журнал операций'], ['ads', '/admin/ads', 'ads', 'Реклама']]],
  ['Поддержка', [['support', '/admin/support', 'head', 'Обращения'], ['disputes', '/admin/support?type=dispute', 'scale', 'Споры'], ['refunds', '/admin/refunds', 'refund', 'Возвраты'], ['templates', '/admin/templates', 'tpl', 'Шаблоны ответов'], ['topics', '/admin/support/topics', 'tree', 'Темы обращений'], ['bugs', '/admin/bugs', 'bug', 'Ошибки на сайте']]],
  ['Проверка', [['moderation', '/admin/moderation', 'shield', 'Модерация']]],
  ['Площадка', [['content', '/admin/content', 'home', 'Главная страница'], ['settings', '/admin/settings', 'sliders', 'Настройки и флаги'], ['audit', '/admin/audit', 'log', 'Журнал действий'], ['team', '/admin/team', 'team', 'Команда'], ['load', '/admin/load', 'pulse', 'Нагрузка сервера']]],
];
const icon = (k) => A[k] || I[k];

export const staffChip = (email) => { const s = staffOf(email); return html`<span class="ad-who c-${s.color}" title="${s.email}"><i></i>${s.nick}</span>`; };
export const colorDot = (c) => html`<i class="ad-dot c-${COLORS[c] ? c : 'graphite'}"></i>`;

export function shell(req, { title, active, body, counts = {}, bare = false, wide = true }) {
  const me = staffOf(req.user.email);
  return html`<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${title} — ${config.brand} Admin</title>
<script src="/static/theme.js"></script>
<script src="/static/seller-head.js"></script>
<link rel="stylesheet" href="/static/styles.css">
<link rel="stylesheet" href="/static/seller.css">
<link rel="stylesheet" href="/static/admin.css">
<link rel="stylesheet" href="/static/money.css">
<link rel="stylesheet" href="/static/lightbox.css">
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
</head>
<body class="sz-body ad-body ${setting('ui_load_bar') ? '' : 'no-loadbar'}">
<div class="sz ad" data-sl data-zone="/admin" data-title="${title} — ${config.brand} Admin">
  <aside class="sz-side" data-side aria-label="Меню админки"><span class="sz-rz" data-rz="menu" aria-hidden="true"></span>
    <div class="sz-side-top">
      <a class="sz-logo" href="/admin" aria-label="Админка">${logo('sz-logo-svg')}${raw(`<svg class="sz-mark" viewBox="0 0 1111 1282" aria-hidden="true"><path fill="currentColor" d="${RESET_PATH}"/></svg>`)}<span class="sz-logo-tag">Admin</span></a>
      <button type="button" class="sz-ibtn sz-collapse" data-side-toggle aria-label="Свернуть меню" title="Свернуть меню">${I.side}</button>
    </div>
    <nav class="sz-nav ad-menu">
      ${NAV.map(([group, items]) => html`${group ? html`<div class="ad-group">${group}</div>` : ''}
        ${items.map(([key, href, ic, label]) => html`<a href="${href}" class="sz-link ${active === key ? 'is-on' : ''}" ${active === key ? raw('aria-current="page"') : ''} title="${label}">
          ${icon(ic)}<span class="sz-link-t">${label}</span>${counts[key] ? html`<span class="sz-n">${counts[key] > 99 ? '99+' : counts[key]}</span>` : ''}</a>`)}`)}
    </nav>
    <div class="sz-side-foot">
      <div class="sz-foot-row">
        <a class="ad-site" href="/" target="_blank" rel="noopener" data-no-spa title="Открыть сайт RESET в новой вкладке">${A.globe}<span>На сайт</span></a>
        <button type="button" class="eclipse" data-sz-theme role="switch" aria-label="Тёмная тема" title="Светлая / тёмная тема"><span class="ec-track"><span class="ec-sun"></span><span class="ec-moon"></span></span></button>
      </div>
      <div class="sz-pop-wrap sz-acc" data-pop>
        <button type="button" class="sz-acc-btn" data-pop-btn aria-label="Меню аккаунта" aria-expanded="false"><span class="sz-ava ad-ava c-${me.color}">${me.nick.slice(0, 1).toUpperCase()}</span><span class="sz-acc-t"><b>${me.nick}</b><small>${me.owner ? 'Владелец' : 'Сотрудник'}</small></span>${I.chevD}</button>
        <div class="sz-pop sz-acc-pop">
          <div class="sz-acc-head"><span class="sz-ava ad-ava c-${me.color}">${me.nick.slice(0, 1).toUpperCase()}</span><span><b>${me.nick}</b><small>${req.user.email}</small></span></div>
          <a href="/" data-no-spa>${A.globe}На площадку</a>
          <a href="${req.user.store ? '/seller' : '/sell'}" data-no-spa>${I.store}${req.user.store ? 'Кабинет продавца' : 'Открыть магазин'}</a>
          <a href="/account/purchases" data-no-spa>${I.bag}Мои покупки</a>
          <a href="/admin" class="is-here">${A.shield}Админка</a>
          <hr>
          <a href="/admin/team?me=1">${A.team}Мой ник и цвет</a>
          <a href="/admin/settings?area=admin">${A.sliders}Настройки админки</a>
          <button type="button" data-bug-open>${A.bug}Сообщить об ошибке</button>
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
<script src="/static/copytip.js" defer></script>
<script src="/static/seller.js" defer></script>
<script src="/static/cal.js" defer></script>
<script src="/static/seller-select.js" defer></script>
<script src="/static/admin.js" defer></script>
<script src="/static/bug.js" defer></script>
<script src="/static/lightbox.js" defer></script>
</body>
</html>`;
}

// Вкладки внутри раздела — ссылки, без перехода в другой раздел
export const tabs = (base, list, cur, P = {}) => html`<nav class="sz-tabs ad-tabbar">${list.map(([k, t, n]) => html`<a href="${qsLocal(base, { ...P, tab: k })}" class="${cur === k ? 'is-on' : ''}">${t}${n != null ? html`<i>${n}</i>` : ''}</a>`)}</nav>`;
const qsLocal = (base, p) => { const s = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== '' && v != null)).toString(); return s ? `${base}?${s}` : base; };

// Поле с причиной для опасного действия (ТЗ 12.1.4): причина обязательна, подтверждение в окне
// Разбор 18: причина везде по желанию («в админке я король»)
// Разбор 20: причина необязательна; presets — быстрые ответы одним нажатием; def — что подставим, если поле пустое (когда причину видит продавец или покупатель)
// Разбор 27: split — причина-пресет отдельно (скрытое поле preset) + свой комментарий; продавец видит одним текстом «Причина. Комментарий»
export const reasonField = (ph = 'Причина (видно в журнале действий)', presets = [], def = '', { split = false } = {}) => (split ? html`<input type="hidden" name="preset" value="" data-fill-pre><div class="ad-fills"><small class="sz-muted">Причина — выберите одну:</small>${presets.map((t) => html`<button type="button" class="ad-fill" data-fill-pick="${t}">${t}</button>`)}</div><label class="sz-field"><span>Комментарий <small class="sz-muted">— необязательно</small></span><textarea name="reason" rows="3" maxlength="300" data-grow placeholder="Продавец увидит его сразу после причины. Например: конкретно третья картинка"></textarea></label>` : html`${presets.length ? html`<div class="ad-fills"><small class="sz-muted">Быстрые причины:</small>${presets.map((t) => html`<button type="button" class="ad-fill" data-fill="${t}" data-fill-one>${t}</button>`)}</div>` : ''}<label class="sz-field"><span>Причина <small class="sz-muted">— необязательно</small></span><textarea name="reason" rows="3" maxlength="500" data-grow data-fill-to ${def ? raw(`data-def="${def.replace(/"/g, '&quot;')}"`) : ''} placeholder="${def ? `Если оставить пустым: «${def}»` : ph}"></textarea></label>`);
export const modalTpl = (name, title, inner, action, btn = 'Подтвердить', btnCls = 'sz-btn-ink') => html`<template data-modal-tpl="${name}"><form method="post" action="${action}" class="ad-mform">
  <h2 class="sz-h2">${title}</h2>${inner}<div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn ${btnCls}">${btn}</button></div></form></template>`;
export const kv = (rows) => html`<dl class="ad-kv">${rows.filter(Boolean).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v ?? '—'}</dd></div>`)}</dl>`;
export const toggle = (name, on, attrs = '') => html`<input type="checkbox" class="sz-tgl" name="${name}" value="1" ${on ? 'checked' : ''} ${raw(attrs)}>`;

// Столбики (разбор 11): число над каждым столбиком по центру, ниже — линия оси и подписи времени под ней.
// items: [{ v, label, tip, hot }]; fmt — как писать число. Высота — классы h-0…h-100 (CSP не пускает инлайн-стили).
export const bars = (items, { fmt = (v) => v, cls = '' } = {}) => {
  const max = Math.max(1, ...items.map((x) => x.v || 0));
  const n = items.length;
  return html`<div class="ad-vb ${cls} n-${n} ${n > 60 ? 'is-dense' : n > 31 ? 'is-many' : ''}">
    <div class="ad-vb-plot">${items.map((x) => html`<div class="ad-vb-c ${x.hot ? 'is-hot' : ''} ${x.sep ? 'is-sep' : ''}" data-tip="${x.tip || ''}"><span>${x.v ? fmt(x.v) : ''}</span><i class="h-${x.v ? Math.max(1, Math.round((x.v / max) * 20)) * 5 : 0}"></i></div>`)}</div>
    <div class="ad-vb-x">${items.map((x) => html`<small>${x.label ?? ''}</small>`)}</div>
  </div>`;
};

// Выпадающий список-переход: выбор пункта сразу открывает ссылку (фильтры без кнопки «Применить»)
export const dropdownLinks = (all, items, cur, urlOf, label = all) => html`<select data-go data-search aria-label="${label}"><option value="${urlOf('')}">${all}</option>${items.map(([v, t, q]) => html`<option value="${urlOf(v)}" ${v === cur ? 'selected' : ''} ${q ? raw(`data-q="${String(q).replace(/"/g, '')}"`) : ''}>${t}</option>`)}</select>`;

// Разбор 19: переключатель валюты сумм — в шапке Финансов, Журнала, Рекламы и в Настройках (не в левом меню)
export const curSwitch = (req) => html`<div class="ad-cur" role="group" aria-label="Валюта сумм в админке"><small>Суммы в</small>${[['RUB', '₽'], ['USD', '$'], ['EUR', '€']].map(([c, sym]) => html`<a href="/admin/cur?c=${c}&back=${encodeURIComponent(req.originalUrl || '/admin')}" class="${curNow() === c ? 'is-on' : ''}" data-no-spa data-tip="Показывать суммы в ${sym}">${sym}</a>`)}</div>`;

// Разбор 20: компактная навигация по страницам справа в строке фильтров (видна всегда, даже когда всё на одной странице).
// Ставится ВНУТРЬ формы фильтров: выбор «по 50/100/200» отправляет форму со всеми фильтрами.
export const pagerTop = (base, params, d, sizes = [50, 100, 200]) => {
  const from = d.total ? (d.page - 1) * d.size + 1 : 0; const to = Math.min(d.total, d.page * d.size);
  const href = (p) => (typeof base === 'function' ? base({ page: p > 1 ? String(p) : '' }) : qsTop(base, { ...params, page: p > 1 ? String(p) : '' }));
  return html`<span class="ad-pgt"><select name="size" data-autosubmit aria-label="Строк на странице">${sizes.map((s) => html`<option value="${s}" ${d.size === s ? 'selected' : ''}>по ${s}</option>`)}</select>
    <a class="sz-pg ${d.page <= 1 ? 'is-off' : ''}" href="${href(d.page - 1)}" aria-label="Предыдущая страница">${I.chevL}</a><span class="ad-pgt-n">${from}–${to} из ${d.total}</span><a class="sz-pg ${d.page >= d.pages ? 'is-off' : ''}" href="${href(d.page + 1)}" aria-label="Следующая страница">${I.chevR}</a></span>`;
};
const qsTop = (base, p) => { const u = new URLSearchParams(); Object.entries(p).forEach(([k, v]) => { if (v != null && v !== '') u.set(k, String(v)); }); const s = u.toString(); return s ? `${base}?${s}` : base; };
