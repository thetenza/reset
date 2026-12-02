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

function planTab({ plan, templates, balance, nav = '' }) {
  const { dates, today, rows } = plan;
  const prev = addDays(plan.start, -14) > today ? addDays(plan.start, -14) : null;
  const next = addDays(plan.start, 14) <= addDays(today, AD.daysAhead) ? addDays(plan.start, 14) : null;
  if (!rows.length) return html`${nav}${empty(I.bolt, 'Нет товаров для рекламы', plan.noCat ? 'У товаров не указана категория. Укажите её в редакторе товара.' : 'Добавьте товар, и его можно будет продвигать.', html`<a class="sz-btn sz-btn-ink" href="/seller/products/new">${I.plus} Добавить товар</a>`)}`;
  // Таблица по дням (решение Arthur 01.12, 6-й разбор): строка — товар, столбец — день, в клетку вписываешь ставку. Работает со следующих суток.
  const fill = (r) => html`<details class="rk-rfill" data-rfill><summary class="sz-btn sz-btn-ghost rk-rfill-btn">Заполнить ${I.chevD}</summary>
    <div class="rk-rfill-pop">
      <button type="button" class="rk-rfill-x" data-rfill-x aria-label="Закрыть" data-tip="Закрыть">${I.x}</button>
      <label class="sz-field"><span>Ставка за день</span><span class="sz-money"><input inputmode="numeric" placeholder="от ${AD.minBid}" data-rfill-bid aria-label="Ставка за день"><i>₽</i></span></label>
      <div class="sz-field"><span>Сколько дней, с завтра</span><span class="sz-seg rk-rfill-days">${[1, 3, 7, 14].map((n, k) => html`<label><input type="radio" name="rd-${r.product}-${r.ctx}" value="${n}" ${k === 2 ? 'checked' : ''}><span>${n}</span></label>`)}</span></div>
      <p class="rk-rfill-note">«Вписать» ставит ставку на выбранное число дней с завтра. «Очистить строку» убирает ставки на все будущие дни этого товара.</p>
      <div class="rk-rfill-acts"><button type="button" class="sz-btn sz-btn-ghost" data-rfill-clear>Очистить строку</button><button type="button" class="sz-btn sz-btn-ink" data-rfill-go>Вписать</button></div>
    </div></details>`;
  return html`<div class="rk-plan" data-ad-plan data-min="${AD.minBid}" data-max="${AD.maxBid}" data-balance="${balance}" data-step="${AD.stepSmall}" data-step-big="${AD.stepLarge}">
    <div class="rk-top">${nav}
      <div class="rk-tools2">
        <label class="sz-search rk-search">${I.search}<input type="search" placeholder="Найти товар" data-ad-search aria-label="Поиск товара"></label>
        <span class="sz-seg rk-show" role="group" aria-label="Какие товары показать">${[['', 'Все'], ['bid', 'Со ставками'], ['nobid', 'Без ставок']].map(([k, l], i) => html`<button type="button" data-ad-show="${k}" class="${i ? '' : 'is-on'}">${l}</button>`)}</span>
      </div>
    </div>
    ${templates.some((t) => t.products.length) ? html`<div class="rk-tpls"><span class="sz-muted">Шаблоны:</span>${templates.filter((t) => t.products.length).map((t) => html`<button type="button" class="sz-btn sz-btn-ghost rk-tpl-go" data-tpl-apply data-bid="${t.bid_l3 || t.bid_l2}" data-days="${t.days}" data-products="${t.products.join(',')}" data-tip="${rub(t.bid_l3 || t.bid_l2)} в день на ${t.days} дн. с завтра, товаров: ${t.products.length}">Вписать «${t.name}» <small>${t.products.length} тов.</small></button>`)}<a class="rk-tpl-edit" href="/seller/ads?tab=templates">Настроить</a></div>` : ''}
    <div class="rk-tools-row rk-tools3">
      <span class="sz-muted rk-count" data-ad-count>Товаров: ${rows.length}</span>
      <span class="rk-nav">${prev ? html`<a class="sz-btn sz-btn-ghost" href="/seller/ads?from=${prev}">${I.chevL} Раньше</a>` : ''}${next ? html`<a class="sz-btn sz-btn-ghost" href="/seller/ads?from=${next}">Следующие 14 дней ${I.chevR}</a>` : ''}</span>
    </div>
    <div class="rk-legend"><span><i class="rk-lg rk-lg-paid"></i>Оплачено</span><span><i class="rk-lg rk-lg-new"></i>Новая или изменённая ставка — оплатится при сохранении</span><span><i class="rk-lg rk-lg-del"></i>Будет снято — деньги вернутся на баланс</span></div>
    <div class="sz-card rk-grid-wrap">
      <table class="rk-grid">
        <thead><tr>
          <th class="rk-c-prod">Товар</th>
          ${dates.map((d) => html`<th class="${d === today ? 'is-today' : ''}"><b>${d === today ? 'Сегодня' : dd(d)}</b><small>${d === today ? 'уже идёт' : wd(d)}</small></th>`)}
        </tr></thead>
        <tbody>${rows.map((r) => html`<tr data-row data-p="${r.product}" data-ctx="${r.ctx}" data-title="${r.title.toLowerCase()}" id="p-${r.product}">
          <td class="rk-c-prod"><div class="rk-pcell"><div class="rk-prod">${thumb(r.image)}<span><b>${r.title}</b><small>${r.where}</small>${r.issue ? html`<small class="rk-issue">${r.issue}</small>` : ''}</span></div>${r.issue ? '' : fill(r)}</div></td>
          ${dates.map((d) => {
            const c = r.cells[d];
            if (d === today) return html`<td class="is-today ${c ? `is-${c.status}` : ''}">${c ? html`<span class="rk-today" data-tip="${DAY_STATUS[c.status] || ''}">${rub(c.bid)}</span>` : html`<span class="rk-none">—</span>`}</td>`;
            const v = c && c.status === 'paid' ? c.bid : '';
            return html`<td class="${v ? 'is-paid' : ''} ${c && c.status === 'refunded' ? 'is-refunded' : ''}"><input class="rk-cell" inputmode="numeric" placeholder="—" value="${v}" data-day="${d}" data-orig="${v}" aria-label="${r.title}, ${dd(d)}" ${r.issue && !v ? raw('disabled') : ''}></td>`;
          })}
        </tr>`)}<tr class="rk-none-row" data-ad-none hidden><td colspan="${dates.length + 1}">Ничего не найдено. Измените поиск или фильтр.</td></tr></tbody>
      </table>
    </div>
    <div class="rk-foot sz-card" data-ad-foot>
      <div class="rk-foot-l"><span data-ad-changed>Изменений нет</span><small class="sz-muted">Ставка — за товар на сутки, от ${rub(AD.minBid)}. Чем больше ставка, тем выше товар. Чужие ставки не видны.</small><small class="rk-err" data-ad-err hidden></small></div>
      <div class="rk-foot-r"><span class="rk-sum"><small data-ad-sumlabel>К оплате</small><b data-ad-sum>0 ₽</b></span>
        <button type="button" class="sz-btn sz-btn-ghost" data-ad-reset disabled>Сбросить</button>
        <button type="button" class="sz-btn sz-btn-ghost" data-modal-open="topup" data-ad-topup hidden>Пополнить</button>
        <button type="button" class="sz-btn sz-btn-main" data-ad-save disabled>Сохранить и оплатить</button></div>
    </div>
    <div class="rk-how">
      <span><i>1</i>Найдите товар</span><span><i>2</i>Впишите ставку в клетку нужного дня</span><span><i>3</i>Нажмите «Сохранить и оплатить»</span>
      <small class="sz-muted">Реклама начнётся со следующих суток, в 00:00 МСК.</small>
    </div>
    <p class="sz-muted rk-help">Если товар закончится к 00:00, день не начнётся и деньги вернутся. Если закончится днём, вернём за часы без показа. Снизить или убрать ставку можно до начала дня, разница вернётся на баланс.</p>
    <details class="rk-rule"><summary>Как ставка в подкатегории помогает в категории выше</summary>
      <p>Ставка в подкатегории (например, «Ключи GTA VI») добавляет товару немного веса в категории выше («GTA»). Первая ставка магазина добавляет 10% от своей суммы, вторая 5%, третья 2,5%, и каждая следующая вдвое меньше.</p>
      <p>Пример. Продавец А ставит 100 ₽ прямо в «GTA», его вес там 100 ₽. Продавец Б ставит 100 ₽ в «Ключи GTA VI» и 20 ₽ в «GTA». Его вес в «GTA»: 20 ₽ + 10 ₽ (10% от 100) = 30 ₽. А стоит выше Б, но Б выше тех, кто поставил в «GTA» меньше 30 ₽.</p>
    </details>
  </div>`;
}

function listTab({ list }) {
  if (!list.length) return empty(I.bolt, 'Рекламы пока нет', 'Откройте вкладку «Ставки по дням» и впишите ставку у товара на нужный день.', html`<a class="sz-btn sz-btn-ink" href="/seller/ads">Поставить ставки</a>`);
  const day = (x) => (x ? html`<b>${rub(x.bid)}</b>` : html`<span class="sz-muted">—</span>`);
  return html`<div class="sz-card sz-table sz-t-ads2">
    <div class="sz-tr sz-th"><span>Товар</span><span>Где</span><span>Место сегодня ${tip('Ваше место среди рекламы в этой категории сегодня. Определяется в 00:00 МСК по ставкам.')}</span><span class="sz-num">Сегодня</span><span class="sz-num">Завтра</span><span class="sz-num">Послезавтра</span><span class="sz-num">Потрачено ${tip('Сколько уже ушло на прошедшие дни и сегодняшний день')}</span><span class="sz-num">Оплачено вперёд ${tip('Оплачено за будущие дни. Можно отменить до их начала, деньги вернутся на баланс')}</span><span>Статус</span><span></span></div>
    ${list.map((c) => html`<div class="sz-tr">
      <span class="sz-prod">${thumb(c.image)}<span><b>${c.title || 'Товар удалён'}</b><small>${dd(c.first)}–${dd(c.last)}${c.futureDays ? ` · оплачено вперёд ${c.futureDays} дн.` : ''}</small>${c.issue ? html`<small class="rk-issue">${c.issue}</small>` : ''}</span></span>
      <span data-label="Где"><i class="rk-ctx rk-ctx-${c.ctx}">${CTX[c.ctx]}</i><small>${c.where}</small></span>
      <span data-label="Место сегодня">${c.running ? (c.place ? html`<b class="rk-place">${c.place} место</b>` : html`<span class="sz-muted">не показывается</span>`) : html`<span class="sz-muted">—</span>`}</span>
      <span class="sz-num" data-label="Сегодня">${day(c.today)}</span>
      <span class="sz-num" data-label="Завтра">${day(c.t1)}</span>
      <span class="sz-num" data-label="Послезавтра">${day(c.t2)}</span>
      <span class="sz-num" data-label="Потрачено">${rub(c.spent)}</span>
      <span class="sz-num" data-label="Оплачено вперёд">${c.reserved ? html`${rub(c.reserved)}<small class="sz-muted">${c.futureDays} дн.</small>` : html`<span class="sz-muted">—</span>`}</span>
      <span data-label="Статус">${pill(c.status)}${c.problems.length ? html`<small class="sz-ad-warn" data-tip="${c.problems.map((d) => `${dd(d.day)}: ${d.reason}`).join('; ')}">${c.problems.length} дн. не запущено, деньги вернулись</small>` : ''}</span>
      <span class="sz-acts"><a class="sz-btn sz-btn-ghost" href="/seller/ads?focus=${c.product_id}#p-${c.product_id}">Изменить</a>${c.futureDays ? html`<form method="post" action="/seller/ads/cancel" data-confirm="Отменить будущие дни? Деньги за них (${rub(c.reserved)}) вернутся на баланс. Сегодняшний день, если идёт, продолжится."><input type="hidden" name="product" value="${c.product_id}"><input type="hidden" name="ctx" value="${c.ctx}"><button class="sz-btn sz-btn-ghost" type="submit">Отменить дни</button></form>` : ''}</span>
    </div>`)}
  </div>`;
}

function marketTab({ tree, mcat, market }) {
  if (!tree.length) return empty(I.bolt, 'Пока нечего показать', 'Здесь появятся категории, где продаются ваши товары.');
  const max = Math.max(1, ...market.map((m) => m.weight));
  return html`<div class="rk-mk">
    <div class="rk-mk-top">
      <form method="get" action="/seller/ads" class="rk-mk-pick"><input type="hidden" name="tab" value="market">
        <span class="sz-muted">Категория</span><select name="cat" data-autosubmit aria-label="Категория">${tree.map((c) => html`<option value="${c.id}" ${mcat?.id === c.id ? 'selected' : ''}>${c.depth ? '— ' : ''}${c.label}</option>`)}</select></form>
      <p class="sz-muted rk-mk-note">Места на сегодня определились в 00:00 МСК по ставкам. Места на завтра станут известны только в 00:00: чужие ставки до начала дня не видны никому.</p>
    </div>
    ${market.length ? html`<div class="sz-card rk-mk-list">
      <div class="rk-mk-row rk-mk-h"><span>Место</span><span>Товар</span><span>Вес за день ${tip('Ставка прямо в этой категории плюс доп. вес из подкатегорий. Чем больше вес, тем выше место.')}</span><span class="sz-num">Доп. вес из подкатегорий</span></div>
      ${market.map((m) => html`<div class="rk-mk-row ${m.mine ? 'is-mine' : ''}"><span class="rk-mk-place">${m.place}</span>
        <span class="rk-mk-who">${m.mine ? html`<b>${m.title}</b><small>Ваш товар</small>` : html`<span class="sz-muted">Товар другого продавца</span>`}</span>
        <span class="rk-mk-w"><i style="width:${Math.max(4, Math.round(m.weight / max * 100))}%"></i><b>${rub(m.weight)}</b></span>
        <span class="sz-num">${m.cascade ? rub(m.cascade) : html`<span class="sz-muted">—</span>`}</span></div>`)}
    </div>` : empty(I.chart || I.bolt, 'Сегодня здесь нет рекламы', 'Поставьте ставку на завтра — и завтра ваш товар будет на первом месте, если никто не поставит больше.')}
  </div>`;
}

function templatesTab({ templates, products = [] }) {
  const form = (t = {}) => html`<form class="sz-form" method="post" action="/seller/ads/templates">
    <h2 class="sz-h2">${t.id ? 'Изменить шаблон' : 'Новый шаблон ставок'}</h2>
    ${t.id ? html`<input type="hidden" name="id" value="${t.id}">` : ''}
    <label class="sz-field"><span>Название</span><input name="name" maxlength="60" value="${t.name || ''}" placeholder="Например, «Главный товар»" required></label>
    <div class="sz-row2"><label class="sz-field"><span>Ставка за день</span><span class="sz-money"><input name="bid_l3" inputmode="numeric" value="${t.bid_l3 || t.bid_l2 || ''}" placeholder="от ${AD.minBid}" required><i>₽</i></span></label>
      <label class="sz-field"><span>Сколько дней</span><input name="days" inputmode="numeric" value="${t.days || 7}" required></label></div>
    <input type="hidden" name="bid_l2" value="">
    <div class="sz-field"><span>Товары шаблона</span>
      <input type="search" class="rk-tpl-find" placeholder="Найти товар" data-tpl-find aria-label="Найти товар">
      <div class="rk-tpl-prods" data-tpl-prods>${products.map((p) => html`<label class="rk-tpl-p" data-title="${p.title.toLowerCase()}"><input type="checkbox" name="products" value="${p.product}" ${(t.products || []).includes(p.product) ? 'checked' : ''}>${thumb(p.image)}<span>${p.title}</span></label>`)}</div>
      <div class="rk-tpl-all"><button type="button" class="sz-link" data-tpl-all="1">Выбрать все</button><button type="button" class="sz-link" data-tpl-all="">Снять все</button></div></div>
    <p class="sz-muted">Шаблон ничего не списывает. Во вкладке «Ставки по дням» нажмите «Вписать» — ставка впишется сразу всем товарам шаблона с завтрашнего дня. Останется проверить и оплатить.</p>
    <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn sz-btn-main" type="submit">Сохранить</button></div>
  </form>`;
  return html`${templates.length ? html`<div class="rk-tpl-top"><span class="sz-muted">Шаблон — ставка и число дней для группы товаров. Вписывается всем товарам группы одной кнопкой.</span><button type="button" class="sz-btn sz-btn-ink" data-modal-open="tpl-new">${I.plus} Новый шаблон</button></div><div class="sz-card sz-table sz-t-tpl">
      <div class="sz-tr sz-th"><span>Шаблон</span><span class="sz-num">Ставка за день</span><span class="sz-num">Дней</span><span></span></div>
      ${templates.map((t) => html`<div class="sz-tr"><span><b>${t.name}</b><small class="sz-muted">${t.products.length ? `Товаров: ${t.products.length}` : 'Товары не выбраны'}</small></span><span class="sz-num" data-label="Ставка за день">${rub(t.bid_l3 || t.bid_l2)}</span><span class="sz-num" data-label="Дней">${t.days}</span>
        <span class="sz-acts"><button type="button" class="sz-btn sz-btn-ghost" data-modal-open="tpl-${t.id}">Редактировать</button>
          <form method="post" action="/seller/ads/templates/${t.id}/duplicate"><button class="sz-btn sz-btn-ghost" type="submit">Дублировать</button></form>
          <form method="post" action="/seller/ads/templates/${t.id}/delete" data-confirm="Удалить шаблон «${t.name}»? Уже поставленные ставки не изменятся."><button class="sz-btn sz-btn-ghost" type="submit">Удалить</button></form></span>
        <template data-modal-tpl="tpl-${t.id}">${form(t)}</template></div>`)}
    </div>` : empty(I.bolt, 'У вас нет шаблонов', 'Шаблон — ставка и число дней для группы товаров. Например, «Второстепенные: 30 ₽ на 7 дней» для 50 товаров сразу.', html`<button type="button" class="sz-btn sz-btn-ink" data-modal-open="tpl-new">${I.plus} Создать шаблон</button>`)}
    <template data-modal-tpl="tpl-new">${form()}</template>`;
}

export function adsPage({ user, store, counts, tab, plan, list, summary, daily, templates, tree, mcat, market, balance, canTopup, flash: f }) {
  const tabs = [['plan', 'Ставки по дням'], ['list', 'Мои рекламы'], ['market', 'Места в категориях'], ['templates', 'Шаблоны']];
  const status = summary.bad ? { t: `${summary.bad} ${summary.bad === 1 ? 'товар не запустится' : 'тов. не запустятся'}`, s: 'Нет в наличии или снят. Исправьте товар до 00:00, иначе деньги вернутся.', tone: 'warn' }
    : summary.tomorrowCount ? { t: 'Готово к запуску', s: `${summary.tomorrowCount} ${summary.tomorrowCount === 1 ? 'товар' : 'тов.'} завтра в рекламе`, tone: 'ok' } : { t: 'На завтра ставок нет', s: 'Впишите ставки во вкладке «Ставки по дням»', tone: '' };
  const card = (h, v, sub, extra = '', cls = '') => html`<div class="sz-card sz-kpi ${cls}"><div class="sz-kpi-h">${h}</div><b class="sz-kpi-v">${v}</b><span class="sz-delta">${sub}</span>${extra}</div>`;
  const spent14 = daily.reduce((n, x) => n + x.spent, 0); const views14 = daily.reduce((n, x) => n + x.views, 0);
  const chart = (title, body, foot) => html`<section class="sz-card ch-card"><div class="ch-head"><b>${title}</b></div><div class="ch-body">${body}</div><div class="ch-foot">${foot}</div></section>`;
  const adNav = html`<nav class="sz-seg rk-tabs" aria-label="Разделы рекламы">${tabs.map(([k, t]) => html`<a href="/seller/ads${k === 'plan' ? '' : `?tab=${k}`}" class="${tab === k ? 'is-on' : ''}">${t}</a>`)}</nav>`;
  return shell({
    user, store, counts, title: 'Реклама', active: 'ads', wide: true,
    body: html`
      ${pageHead('Реклама', html`<span class="rk-timer" data-tip="Новые ставки работают со следующих рекламных суток">${I.clock || ''} До новых суток: <b>${hm(summary.msLeft)}</b></span>`)}
      ${flash(f)}
      <div class="sz-kpis rk-kpis">
        ${card(html`Баланс магазина${tip('Общий баланс магазина: сюда приходят деньги с продаж и пополнения. Реклама оплачивается из него.')}`, rub(balance), 'Общий: продажи и реклама', html`<button type="button" class="sz-btn sz-btn-main sz-kpi-btn" data-modal-open="topup">Пополнить</button>`)}
        ${card(html`Запланировано на завтра${tip('Сумма ставок на рекламные дни, которые начнутся в 00:00 МСК')}`, rub(summary.tomorrow), summary.active ? `Сегодня в рекламе: ${summary.active} тов.` : 'Сегодня рекламы нет')}
        ${card(html`Статус запуска на завтра${tip('Сможет ли реклама на завтра запуститься без ваших действий')}`, status.t, status.s, '', `rk-st-${status.tone}`)}
      </div>
      ${tab === 'plan' ? '' : adNav}
      ${tab === 'plan' ? planTab({ plan, templates, balance, nav: adNav }) : tab === 'list' ? listTab({ list }) : tab === 'market' ? marketTab({ tree, mcat, market }) : templatesTab({ templates, products: [...new Map(plan.rows.map((r) => [r.product, r])).values()] })}
      ${topupModal('/seller/ads', canTopup)}`,
  });
}

// Блок «Реклама» в админке продавцов (12.14): настройки, список реклам, ручная остановка
export function adminAdsBlock({ settings, list, msg }) {
  return html`<h1 id="ads">Реклама${qtip('Продвижение товаров продавцов. Закрытый аукцион: продавцы ставят ставку за товар на день, места определяются в 00:00 МСК по сумме ставок. Деньги списываются сразу, при сбоях — возврат.')}</h1>
    ${msg ? html`<p class="muted">${msg}</p>` : ''}
    <form method="post" action="/admin/sellers/ads/settings" class="sl-aform">
      <label>Реклама${qtip('Выключено — новые ставки не принимаются, уже оплаченные дни не показываются и возвращаются.')} <select name="enabled"><option value="1" ${settings.enabled ? 'selected' : ''}>Включена</option><option value="0" ${settings.enabled ? '' : 'selected'}>Выключена</option></select></label>
      <label>Каскад${qtip('Какая часть ставки в подкатегории добавляется товару в категории. 0.1 = 10%: ставка 100 ₽ в «Ключи GTA VI» даёт товару ещё 10 ₽ веса в «GTA»; у следующих ставок магазина — 5%, 2,5%…')} <input name="k" value="${settings.k}" size="4"> (0.2 = 20%)</label>
      <label>Мин. ставка${qtip('Меньше этой суммы за товар на день поставить нельзя.')} <input name="minBid" value="${settings.minBid}" size="5"> ₽</label>
      <label>Мест на главной${qtip('Сколько рекламных товаров может попасть на главную: берутся с наибольшей суммой ставок по всем категориям.')} <input name="homeSlots" value="${settings.homeSlots}" size="5"></label>
      <button>Сохранить</button>
    </form>
    ${list.length ? html`<table class="sl-atable"><tr><th>Товар</th><th>Магазин</th><th>Где</th><th>Сегодня</th><th>Оплачено вперёд</th><th>До</th><th></th></tr>
      ${list.map((r) => html`<tr><td>${r.title || r.product_id}</td><td>${r.store}</td><td>${r.ctx === 'l3' ? 'Подкатегория' : 'Категория'}: ${r.cat || '—'}</td><td>${rub(r.today_bid)}</td><td>${rub(r.reserved)}</td><td>${dd(r.last)}</td>
        <td><form method="post" action="/admin/sellers/ads/stop" class="sl-aform"><input type="hidden" name="product" value="${r.product_id}"><input type="hidden" name="ctx" value="${r.ctx}"><input name="reason" placeholder="Причина" maxlength="200" required><button>Остановить и вернуть деньги</button></form></td></tr>`)}
    </table>` : html`<p class="muted">Активной рекламы нет.</p>`}`;
}
