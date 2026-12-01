// Экран «Реклама» кабинета продавца (/seller/ads), ТЗ блок 9:
// вверху сводка (баланс, запланировано на завтра, статус запуска, таймер до 00:00 МСК);
// вкладки: «Ставки» (таблица товары × дни), «Мои рекламы», «Ставки в категориях», «Шаблоны ставок».
import { html, raw } from './html.js';
import { qtip } from './views.js';
import { I, rub, pill, thumb, flash, shell, pageHead, empty, tip, toCur, curSym } from './seller-ui.js';
import { AD, DAY_STATUS, addDays, TOPUP } from './seller-ads.js';
import { lineChart } from './seller-views.js';

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const dd = (k) => (k ? k.split('-').reverse().slice(0, 2).join('.') : '');
const wd = (k) => WD[new Date(`${k}T00:00:00Z`).getUTCDay()];
const hm = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)); return `${Math.floor(m / 60)} ч ${String(m % 60).padStart(2, '0')} мин`; };
const CTX = { l3: 'Подкатегория', l2: 'Категория' };

// Окно пополнения баланса (как на GGSEL): сумма, минимум, итог, «Отменить» / «Пополнить»
export const topupModal = (back, canTopup) => html`<template data-modal-tpl="topup">
  <form class="sz-form sz-topup" method="post" action="/seller/finance/topup" data-topup>
    <h2 class="sz-h2">Пополнение баланса</h2>
    <input type="hidden" name="back" value="${back}">
    <label class="sz-field sz-big-field"><span class="visually-hidden">Сумма пополнения</span><span class="sz-money sz-money-lg"><input name="amount" inputmode="decimal" placeholder="Сумма пополнения" required data-topup-amount autocomplete="off"><i>₽</i></span>
      <small class="sz-muted">Мин. сумма пополнения — ${rub(TOPUP.min)}</small></label>
    ${canTopup ? html`<p class="sz-muted sz-topup-note">Предпросмотр: деньги зачислятся сразу, без оплаты.</p>` : html`<p class="sz-muted sz-topup-note">Оплата картой подключается. Пока пополнить нельзя.</p>`}
    <div class="sz-topup-total"><span>Итого к пополнению</span><b data-topup-total>0 ₽</b></div>
    <div class="sz-form-foot sz-foot-2"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отменить</button><button class="sz-btn sz-btn-main" type="submit" ${canTopup ? '' : 'disabled'}>Пополнить</button></div>
  </form>
</template>`;

function planTab({ plan, templates, tree, balance }) {
  const { dates, today, rows } = plan;
  const future = dates.filter((d) => d !== today);
  const prev = addDays(plan.start, -14) > today ? addDays(plan.start, -14) : null;
  const next = addDays(plan.start, 14) <= addDays(today, AD.daysAhead) ? addDays(plan.start, 14) : null;
  const cats = [...new Map(rows.map((r) => [r.cat, r.where.split(' / ')[0]])).entries()];
  if (!rows.length) return empty(I.bolt, 'Нет товаров для рекламы', plan.noCat ? 'У товаров не указана категория. Укажите её в редакторе товара.' : 'Добавьте товар, и его можно будет продвигать.', html`<a class="sz-btn sz-btn-ink" href="/seller/products/new">${I.plus} Добавить товар</a>`);
  return html`<div class="ad-plan" data-ad-plan data-min="${AD.minBid}" data-max="${AD.maxBid}" data-balance="${balance}" data-step="${AD.stepSmall}" data-step-big="${AD.stepLarge}">
    <div class="ad-tools sz-card">
      <div class="ad-tools-row">
        <label class="sz-search ad-search">${I.search}<input type="search" placeholder="Товар" data-ad-search aria-label="Поиск товара"></label>
        <select data-ad-cat aria-label="Категория"><option value="">Все категории</option>${tree.filter((c) => !c.depth && cats.some(([, n]) => n === c.name)).map((c) => html`<option value="${c.name}">${c.name}</option>`)}</select>
        <span class="ad-sel" data-ad-selinfo>Выберите товары галочкой</span>
        <span class="ad-nav">${prev ? html`<a class="sz-btn sz-btn-ghost" href="/seller/ads?from=${prev}">← Раньше</a>` : ''}${next ? html`<a class="sz-btn sz-btn-ghost" href="/seller/ads?from=${next}">Ещё даты →</a>` : ''}</span>
      </div>
      <div class="ad-tools-row ad-fill">
        <span class="ad-fill-l">Заполнить выбранные:</span>
        <span class="sz-money ad-fill-bid"><input inputmode="numeric" placeholder="Ставка" data-fill-bid aria-label="Ставка за день"><i>₽</i></span>
        <span class="ad-fill-d">с <select data-fill-from aria-label="С даты">${future.map((d) => html`<option value="${d}">${dd(d)} ${wd(d)}</option>`)}</select>
          по <select data-fill-to aria-label="По дату">${future.map((d, i) => html`<option value="${d}" ${i === Math.min(6, future.length - 1) ? 'selected' : ''}>${dd(d)} ${wd(d)}</option>`)}</select></span>
        <span class="sz-seg ad-quick">${[[1, 'Завтра'], [3, '3 дня'], [7, '7 дней'], [14, '14 дней']].map(([n, t]) => html`<button type="button" data-fill-days="${n}">${t}</button>`)}</span>
        <span class="ad-fill-ctx sz-seg">${[['all', 'Везде'], ['l3', 'Подкатегория'], ['l2', 'Категория']].map(([k, t], i) => html`<label><input type="radio" name="fillctx" value="${k}" ${i === 0 ? 'checked' : ''}><span>${t}</span></label>`)}</span>
        <button type="button" class="sz-btn sz-btn-ink" data-fill-go>Заполнить</button>
        <button type="button" class="sz-btn sz-btn-ghost" data-fill-clear>Очистить</button>
        ${templates.length ? html`<span class="ad-tpl"><select data-tpl aria-label="Шаблон ставок"><option value="">Шаблон…</option>${templates.map((t) => html`<option value="${t.id}" data-l3="${t.bid_l3}" data-l2="${t.bid_l2}" data-days="${t.days}">${t.name}</option>`)}</select><button type="button" class="sz-btn sz-btn-ghost" data-tpl-go>Применить</button></span>` : html`<a class="sz-link ad-tpl-link" href="/seller/ads?tab=templates">Шаблоны ставок</a>`}
      </div>
    </div>
    <div class="sz-card ad-grid-wrap">
      <table class="ad-grid">
        <thead><tr>
          <th class="ad-c-chk"><input type="checkbox" data-ad-all aria-label="Выбрать все"></th>
          <th class="ad-c-prod">Товар и где продвигается</th>
          ${dates.map((d) => html`<th class="${d === today ? 'is-today' : ''}"><b>${d === today ? 'Сегодня' : dd(d)}</b><small>${d === today ? 'идёт' : wd(d)}</small></th>`)}
        </tr></thead>
        <tbody>${rows.map((r) => html`<tr data-row data-p="${r.product}" data-ctx="${r.ctx}" data-cat-name="${r.where.split(' / ')[0]}" data-title="${r.title.toLowerCase()}">
          <td class="ad-c-chk"><input type="checkbox" data-ad-chk aria-label="Выбрать ${r.title}"></td>
          <td class="ad-c-prod"><span class="ad-prod">${thumb(r.image)}<span><b>${r.title}</b><small><i class="ad-ctx ad-ctx-${r.ctx}">${CTX[r.ctx]}</i> ${r.where}</small>${r.issue ? html`<small class="ad-issue">${r.issue}</small>` : ''}</span></span></td>
          ${dates.map((d) => {
            const c = r.cells[d];
            if (d === today) return html`<td class="is-today ${c ? `is-${c.status}` : ''}">${c ? html`<span class="ad-today" data-tip="${DAY_STATUS[c.status] || ''}">${rub(c.bid)}</span>` : html`<span class="ad-none">—</span>`}</td>`;
            const v = c && c.status === 'paid' ? c.bid : '';
            return html`<td class="${v ? 'is-paid' : ''} ${c && c.status === 'refunded' ? 'is-refunded' : ''}"><input class="ad-cell" inputmode="numeric" value="${v}" data-day="${d}" data-orig="${v}" aria-label="${r.title}, ${CTX[r.ctx].toLowerCase()}, ${dd(d)}" ${r.issue && !v ? raw('disabled') : ''}></td>`;
          })}
        </tr>`)}</tbody>
      </table>
    </div>
    <div class="ad-foot sz-card" data-ad-foot>
      <div class="ad-foot-l"><span data-ad-changed>Изменений нет</span><small class="sz-muted">Ставки — за товар на день, от ${rub(AD.minBid)}. Места определятся в 00:00 МСК: выше тот, чья ставка больше. Чужие ставки не видны.</small><small class="ad-err" data-ad-err hidden></small></div>
      <div class="ad-foot-r"><span class="ad-sum"><small data-ad-sumlabel>К оплате</small><b data-ad-sum>0 ₽</b></span>
        <button type="button" class="sz-btn sz-btn-ghost" data-ad-reset disabled>Сбросить</button>
        <button type="button" class="sz-btn sz-btn-ghost" data-modal-open="topup" data-ad-topup hidden>Пополнить</button>
        <button type="button" class="sz-btn sz-btn-main" data-ad-save disabled>Сохранить и оплатить</button></div>
    </div>
    <p class="sz-muted ad-help">Реклама в подкатегории добавляет товару вес и в категории: ${Math.round(AD.k * 100)}% от ставки (каскад). Если товар закончится в 00:00, день не начнётся и деньги вернутся. Если закончится в течение дня — вернём за часы без показа. Снизить или отменить ставку можно до начала дня, разница вернётся на баланс.</p>
  </div>`;
}

function listTab({ list }) {
  if (!list.length) return empty(I.bolt, 'Рекламы пока нет', 'Откройте вкладку «Ставки», отметьте товары и впишите ставки на нужные дни.', html`<a class="sz-btn sz-btn-ink" href="/seller/ads">Поставить ставки</a>`);
  const day = (x) => (x ? html`<b>${rub(x.bid)}</b>` : html`<span class="sz-muted">—</span>`);
  return html`<div class="sz-card sz-table sz-t-ads2">
    <div class="sz-tr sz-th"><span>Товар</span><span>Где</span><span>Место сегодня ${tip('Ваше место среди рекламы в этой категории сегодня. Определяется в 00:00 МСК по ставкам.')}</span><span class="sz-num">Сегодня</span><span class="sz-num">Завтра</span><span class="sz-num">Послезавтра</span><span class="sz-num">Потрачено</span><span>Статус</span><span></span></div>
    ${list.map((c) => html`<div class="sz-tr">
      <span class="sz-prod">${thumb(c.image)}<span><b>${c.title || 'Товар удалён'}</b><small>${dd(c.first)}–${dd(c.last)}${c.futureDays ? ` · оплачено вперёд ${c.futureDays} дн.` : ''}</small>${c.issue ? html`<small class="ad-issue">${c.issue}</small>` : ''}</span></span>
      <span data-label="Где"><i class="ad-ctx ad-ctx-${c.ctx}">${CTX[c.ctx]}</i><small>${c.where}</small></span>
      <span data-label="Место сегодня">${c.running ? (c.place ? html`<b class="ad-place">${c.place} место</b>` : html`<span class="sz-muted">не показывается</span>`) : html`<span class="sz-muted">—</span>`}</span>
      <span class="sz-num" data-label="Сегодня">${day(c.today)}</span>
      <span class="sz-num" data-label="Завтра">${day(c.t1)}</span>
      <span class="sz-num" data-label="Послезавтра">${day(c.t2)}</span>
      <span class="sz-num" data-label="Потрачено">${rub(c.spent)}${c.reserved ? html`<small class="sz-muted">ещё ${rub(c.reserved)} вперёд</small>` : ''}</span>
      <span data-label="Статус">${pill(c.status)}${c.problems.length ? html`<small class="sz-ad-warn" data-tip="${c.problems.map((d) => `${dd(d.day)}: ${d.reason}`).join('; ')}">${c.problems.length} дн. не запущено, деньги вернулись</small>` : ''}</span>
      <span class="sz-acts"><a class="sz-btn sz-btn-ghost" href="/seller/ads#p-${c.product_id}">Изменить</a>${c.futureDays ? html`<form method="post" action="/seller/ads/cancel" data-confirm="Отменить будущие дни? Деньги за них (${rub(c.reserved)}) вернутся на баланс. Сегодняшний день, если идёт, продолжится."><input type="hidden" name="product" value="${c.product_id}"><input type="hidden" name="ctx" value="${c.ctx}"><button class="sz-btn sz-btn-ghost" type="submit">Отменить дни</button></form>` : ''}</span>
    </div>`)}
  </div>`;
}

function marketTab({ tree, mcat, market }) {
  return html`<form class="sz-filters" method="get" action="/seller/ads"><input type="hidden" name="tab" value="market">
      <select name="cat" data-autosubmit aria-label="Категория">${tree.map((c) => html`<option value="${c.id}" ${mcat?.id === c.id ? 'selected' : ''}>${c.depth ? '— ' : ''}${c.label}</option>`)}</select>
      <span class="sz-muted ad-mk-note">Ставки за сегодня — места уже определены в 00:00. Ставки на завтра закрыты до начала дня.</span></form>
    ${market.length ? html`<div class="sz-card sz-table sz-t-mk">
      <div class="sz-tr sz-th"><span>Место</span><span>Продавец</span><span class="sz-num">Сумма в день ${tip('Ставка в этой категории плюс каскад из подкатегорий')}</span><span class="sz-num">Из них каскад</span></div>
      ${market.map((m) => html`<div class="sz-tr ${m.mine ? 'is-mine' : ''}"><span><b>${m.place}</b></span><span>${m.mine ? html`<b>Ваш товар</b>` : 'Продавец'}</span><span class="sz-num"><b>${rub(m.weight)}</b></span><span class="sz-num">${m.cascade ? rub(m.cascade) : '—'}</span></div>`)}
    </div>` : empty(I.chart || I.bolt, 'Сегодня здесь нет рекламы', 'Поставьте ставку на завтра — и завтра ваш товар будет на первом месте, если никто не поставит больше.')}`;
}

function templatesTab({ templates }) {
  const form = (t = {}) => html`<form class="sz-form" method="post" action="/seller/ads/templates">
    <h2 class="sz-h2">${t.id ? 'Изменить шаблон' : 'Новый шаблон ставок'}</h2>
    ${t.id ? html`<input type="hidden" name="id" value="${t.id}">` : ''}
    <label class="sz-field"><span>Название</span><input name="name" maxlength="60" value="${t.name || ''}" placeholder="Например, «Второстепенные — 2-3 место»" required></label>
    <div class="sz-row2"><label class="sz-field"><span>Ставка в подкатегории, ₽/день</span><span class="sz-money"><input name="bid_l3" inputmode="numeric" value="${t.bid_l3 || ''}" placeholder="пусто — не ставить"><i>₽</i></span></label>
      <label class="sz-field"><span>Ставка в категории, ₽/день</span><span class="sz-money"><input name="bid_l2" inputmode="numeric" value="${t.bid_l2 || ''}" placeholder="пусто — не ставить"><i>₽</i></span></label></div>
    <label class="sz-field"><span>На сколько дней</span><input name="days" inputmode="numeric" value="${t.days || 7}" required></label>
    <p class="sz-muted">Шаблон ничего не списывает. Во вкладке «Ставки» отметьте товары, выберите шаблон и нажмите «Применить» — ставки впишутся в таблицу с выбранной даты. Оплата — кнопкой «Сохранить и оплатить».</p>
    <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn sz-btn-main" type="submit">Сохранить</button></div>
  </form>`;
  return html`${templates.length ? html`<div class="sz-card sz-table sz-t-tpl">
      <div class="sz-tr sz-th"><span>Шаблон</span><span class="sz-num">В подкатегории</span><span class="sz-num">В категории</span><span class="sz-num">Дней</span><span></span></div>
      ${templates.map((t) => html`<div class="sz-tr"><span><b>${t.name}</b></span><span class="sz-num" data-label="В подкатегории">${t.bid_l3 ? rub(t.bid_l3) : '—'}</span><span class="sz-num" data-label="В категории">${t.bid_l2 ? rub(t.bid_l2) : '—'}</span><span class="sz-num" data-label="Дней">${t.days}</span>
        <span class="sz-acts"><a class="sz-btn sz-btn-ghost" href="/seller/ads?tpl=${t.id}">Применить</a><button type="button" class="sz-btn sz-btn-ghost" data-modal-open="tpl-${t.id}">Редактировать</button>
          <form method="post" action="/seller/ads/templates/${t.id}/duplicate"><button class="sz-btn sz-btn-ghost" type="submit">Дублировать</button></form>
          <form method="post" action="/seller/ads/templates/${t.id}/delete" data-confirm="Удалить шаблон «${t.name}»? Уже поставленные ставки не изменятся."><button class="sz-btn sz-btn-ghost" type="submit">Удалить</button></form></span>
        <template data-modal-tpl="tpl-${t.id}">${form(t)}</template></div>`)}
    </div>` : empty(I.bolt, 'У вас нет шаблонов', 'Шаблон — это готовые ставки на несколько дней. Например, для второстепенных товаров — небольшая ставка, для главных — побольше.', html`<button type="button" class="sz-btn sz-btn-ink" data-modal-open="tpl-new">${I.plus} Создать шаблон</button>`)}
    <template data-modal-tpl="tpl-new">${form()}</template>`;
}

export function adsPage({ user, store, counts, tab, plan, list, summary, daily, templates, tree, mcat, market, balance, canTopup, flash: f }) {
  const tabs = [['plan', 'Ставки'], ['list', 'Мои рекламы'], ['market', 'Ставки в категориях'], ['templates', 'Шаблоны ставок']];
  const status = summary.bad ? { t: `${summary.bad} ${summary.bad === 1 ? 'товар не запустится' : 'тов. не запустятся'}`, s: 'Нет в наличии или снят. Исправьте товар до 00:00, иначе деньги вернутся.', tone: 'warn' }
    : summary.tomorrowCount ? { t: 'Готово к запуску', s: `${summary.tomorrowCount} ${summary.tomorrowCount === 1 ? 'товар' : 'тов.'} завтра в рекламе`, tone: 'ok' } : { t: 'На завтра ставок нет', s: 'Поставьте ставки во вкладке «Ставки»', tone: '' };
  const card = (h, v, sub, extra = '', cls = '') => html`<div class="sz-card sz-kpi ${cls}"><div class="sz-kpi-h">${h}</div><b class="sz-kpi-v">${v}</b><span class="sz-delta">${sub}</span>${extra}</div>`;
  const spent14 = daily.reduce((n, x) => n + x.spent, 0); const views14 = daily.reduce((n, x) => n + x.views, 0);
  const chart = (title, body, foot) => html`<section class="sz-card ch-card"><div class="ch-head"><b>${title}</b></div><div class="ch-body">${body}</div><div class="ch-foot">${foot}</div></section>`;
  return shell({
    user, store, counts, title: 'Реклама', active: 'ads', wide: true,
    body: html`
      ${pageHead('Реклама', html`<span class="ad-timer" data-tip="Новые ставки работают со следующих рекламных суток">${I.clock || ''} До новых суток: <b>${hm(summary.msLeft)}</b></span>`)}
      ${flash(f)}
      <div class="sz-kpis ad-kpis">
        ${card('Баланс', rub(balance), 'Реклама оплачивается с баланса', html`<button type="button" class="sz-btn sz-btn-main sz-kpi-btn" data-modal-open="topup">Пополнить</button>`)}
        ${card(html`Запланировано на завтра${tip('Сумма ставок на рекламные дни, которые начнутся в 00:00 МСК')}`, rub(summary.tomorrow), summary.active ? `Сегодня в рекламе: ${summary.active} тов.` : 'Сегодня рекламы нет')}
        ${card(html`Статус запуска на завтра${tip('Сможет ли реклама на завтра запуститься без ваших действий')}`, status.t, status.s, '', `ad-st-${status.tone}`)}
      </div>
      <nav class="sz-seg ad-tabs" aria-label="Разделы рекламы">${tabs.map(([k, t]) => html`<a href="/seller/ads${k === 'plan' ? '' : `?tab=${k}`}" class="${tab === k ? 'is-on' : ''}">${t}</a>`)}</nav>
      ${tab === 'plan' ? planTab({ plan, templates, tree, balance }) : tab === 'list' ? html`${listTab({ list })}
        <div class="ch-grid2">
          ${chart('Расход на рекламу', lineChart(daily.map((x) => ({ ...x, spent: toCur(x.spent) })), [{ key: 'spent', label: 'Расход', color: 'c0', fill: true, unit: ` ${curSym()}` }], 'day'), html`За 14 дней: <b>${rub(spent14)}</b>`)}
          ${chart('Просмотры товаров в рекламе', lineChart(daily, [{ key: 'views', label: 'Просмотры', color: 'c2', fill: true }], 'day'), html`За 14 дней: <b>${views14}</b>`)}
        </div>` : tab === 'market' ? marketTab({ tree, mcat, market }) : templatesTab({ templates })}
      ${topupModal('/seller/ads', canTopup)}`,
  });
}

// Блок «Реклама» в админке продавцов (12.14): настройки, список реклам, ручная остановка
export function adminAdsBlock({ settings, list, msg }) {
  return html`<h1 id="ads">Реклама${qtip('Продвижение товаров продавцов. Закрытый аукцион: продавцы ставят ставку за товар на день, места определяются в 00:00 МСК по сумме ставок. Деньги списываются сразу, при сбоях — возврат.')}</h1>
    ${msg ? html`<p class="muted">${msg}</p>` : ''}
    <form method="post" action="/admin/sellers/ads/settings" class="sl-aform">
      <label>Реклама${qtip('Выключено — новые ставки не принимаются, уже оплаченные дни не показываются и возвращаются.')} <select name="enabled"><option value="1" ${settings.enabled ? 'selected' : ''}>Включена</option><option value="0" ${settings.enabled ? '' : 'selected'}>Выключена</option></select></label>
      <label>Каскад${qtip('Какая часть ставки в подкатегории добавляется товару в категории. 0.2 = 20%: ставка 100 ₽ в «Ключи GTA VI» даёт товару ещё 20 ₽ веса в «GTA».')} <input name="k" value="${settings.k}" size="4"> (0.2 = 20%)</label>
      <label>Мин. ставка${qtip('Меньше этой суммы за товар на день поставить нельзя.')} <input name="minBid" value="${settings.minBid}" size="5"> ₽</label>
      <label>Мест на главной${qtip('Сколько рекламных товаров может попасть на главную: берутся с наибольшей суммой ставок по всем категориям.')} <input name="homeSlots" value="${settings.homeSlots}" size="5"></label>
      <button>Сохранить</button>
    </form>
    ${list.length ? html`<table class="sl-atable"><tr><th>Товар</th><th>Магазин</th><th>Где</th><th>Сегодня</th><th>Оплачено вперёд</th><th>До</th><th></th></tr>
      ${list.map((r) => html`<tr><td>${r.title || r.product_id}</td><td>${r.store}</td><td>${r.ctx === 'l3' ? 'Подкатегория' : 'Категория'}: ${r.cat || '—'}</td><td>${rub(r.today_bid)}</td><td>${rub(r.reserved)}</td><td>${dd(r.last)}</td>
        <td><form method="post" action="/admin/sellers/ads/stop" class="sl-aform"><input type="hidden" name="product" value="${r.product_id}"><input type="hidden" name="ctx" value="${r.ctx}"><input name="reason" placeholder="Причина" maxlength="200" required><button>Остановить и вернуть деньги</button></form></td></tr>`)}
    </table>` : html`<p class="muted">Активной рекламы нет.</p>`}`;
}
