import { usdRate } from './fx.js';
// Экран «Реклама» кабинета продавца (/seller/ads), ТЗ блок 9:
// вверху сводка (баланс, запланировано на завтра, статус запуска, таймер до 00:00 МСК);
// вкладки: «Ставки» (таблица товары × дни), «Мои рекламы», «Ставки в категориях», «Шаблоны ставок».
import { html, raw } from './html.js';
import { setting } from './settings.js';
import { qtip } from './views.js';
import { I, rub, rubR, pill, thumb, flash, shell, pageHead, empty, tip, toCur, curSym } from './seller-ui.js';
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
    <label class="sz-field sz-big-field"><span class="sz-topup-lbl">Сумма к оплате, в рублях</span><span class="sz-money sz-money-lg"><input name="amount" inputmode="decimal" placeholder="0" maxlength="7" required data-topup-amount autocomplete="off"><i>₽</i></span>
      <small class="sz-muted">Вы платите в рублях, на баланс приходят доллары по курсу ЦБ. Минимум ${rubR(TOPUP.min)}</small></label>
    ${canTopup ? '' : html`<p class="sz-muted sz-topup-note">Оплата картой подключается. Пока пополнить нельзя.</p>`}
    <div class="sz-topup-total" data-rate="${usdRate()}"><span>Зачислится на баланс, в долларах</span><b data-topup-total>0,00 $</b></div>
    <div class="sz-form-foot sz-foot-2"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отменить</button><button class="sz-btn sz-btn-main" type="submit" ${canTopup ? '' : 'disabled'}>Пополнить</button></div>
  </form>
</template>`;

// разбор 19: минимальная ставка в $ — округляем вверх, как при проверке (иначе в тексте 0,12 $, а принимается от 0,13 $)
const minBidU = () => `${(Math.floor(AD.minBid / usdRate() * 100) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
function planTab({ plan, templates, balance, nav = '' }) {
  const { dates, today, rows } = plan;
  const prev = addDays(plan.start, -14) > today ? addDays(plan.start, -14) : null;
  const next = addDays(plan.start, 14) <= addDays(today, AD.daysAhead) ? addDays(plan.start, 14) : null;
  if (!rows.length) return html`${nav}${empty(I.bolt, 'Нет товаров для рекламы', plan.noCat ? 'У товаров не указана категория. Укажите её в редакторе товара.' : 'Добавьте товар, и его можно будет продвигать.', html`<a class="sz-btn sz-btn-ink" href="/seller/products/new">${I.plus} Добавить товар</a>`)}`;
  // Таблица по дням (решение Arthur 01.12, 6-й разбор): строка — товар, столбец — день, в клетку вписываешь ставку. Работает со следующих суток.
  const fill = (r) => html`<details class="rk-rfill" data-rfill><summary class="sz-btn sz-btn-ghost rk-rfill-btn">Заполнить ${I.chevD}</summary>
    <div class="rk-rfill-pop">
      <button type="button" class="rk-rfill-x" data-rfill-x aria-label="Закрыть" data-tip="Закрыть">${I.x}</button>
      <label class="sz-field"><span>Ставка за день</span><span class="sz-money"><input inputmode="numeric" placeholder="от ${minBidU()}" data-rfill-bid aria-label="Ставка за день"><i>₽</i></span></label>
      <div class="sz-field"><span>Сколько дней, с завтра</span><span class="sz-seg rk-rfill-days">${[1, 3, 7, 14].map((n, k) => html`<label><input type="radio" name="rd-${r.product}-${r.ctx}" value="${n}" ${k === 2 ? 'checked' : ''}><span>${n}</span></label>`)}</span></div>
      <p class="rk-rfill-note">«Очистить строку» убирает ставки на все будущие дни товара.</p>
      <div class="rk-rfill-acts"><button type="button" class="sz-btn sz-btn-ghost" data-rfill-clear>Очистить строку</button><button type="button" class="sz-btn sz-btn-ink" data-rfill-go>Вписать</button></div>
    </div></details>`;
  return html`<div class="rk-plan" data-ad-plan data-rate="${usdRate()}" data-min="${AD.minBid}" data-max="${AD.maxBid}" data-balance="${balance}" data-step="${AD.stepSmall}" data-step-big="${AD.stepLarge}">
    <div class="rk-top">${nav}
      <div class="rk-tools2">
        <label class="sz-search rk-search">${I.search}<input type="search" placeholder="Найти товар" data-ad-search aria-label="Поиск товара"></label>
        <span class="sz-seg rk-show" role="group" aria-label="Какие товары показать">${[['', 'Все'], ['bid', 'Со ставками'], ['nobid', 'Без ставок']].map(([k, l], i) => html`<button type="button" data-ad-show="${k}" class="${i ? '' : 'is-on'}">${l}</button>`)}</span>
      </div>
    </div>
    <div class="rk-bar">
      ${templates.some((t) => t.products.length) ? html`<div class="rk-tpls"><span class="sz-muted">Шаблоны</span>${templates.filter((t) => t.products.length).map((t) => html`<button type="button" class="sz-btn sz-btn-ghost rk-tpl-go" data-tpl-apply data-bid="${t.bid_l3 || t.bid_l2}" data-days="${t.days}" data-products="${t.products.join(',')}" data-tip="${rub(t.bid_l3 || t.bid_l2)} в день на ${t.days} дн. с завтра, товаров: ${t.products.length}">${t.name}</button>`)}</div>` : html`<span></span>`}
      <span class="rk-unit-sw" hidden><span class="sz-muted">Вводить ставки в</span><span class="sz-seg" role="group" aria-label="Валюта ввода ставок"><button type="button" data-ad-unit="usd" class="is-on">$</button><button type="button" data-ad-unit="rub">₽</button></span></span>
      <span class="rk-nav" data-ad-count-wrap><span class="sz-muted rk-count" data-ad-count hidden>Товаров: ${rows.length}</span>${prev ? html`<a class="sz-btn sz-btn-ghost" href="/seller/ads?from=${prev}">${I.chevL} Раньше</a>` : ''}${next ? html`<a class="sz-btn sz-btn-ghost" href="/seller/ads?from=${next}">Следующие 14 дней ${I.chevR}</a>` : ''}</span>
    </div>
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
      <div class="rk-foot-l"><span data-ad-changed>Изменений нет</span><small class="rk-err" data-ad-err hidden></small></div>
      <div class="rk-foot-r"><span class="rk-sum"><small data-ad-sumlabel>Запланировано в день</small><b data-ad-sum>0 ₽</b></span>
        <button type="button" class="sz-btn sz-btn-ghost" data-ad-reset disabled>Сбросить</button>
        <button type="button" class="sz-btn sz-btn-main" data-ad-save disabled>Сохранить</button></div>
    </div>
    <details class="rk-rule"><summary>Как это работает</summary>
      <ol class="rk-steps"><li>Впишите ставку в клетку дня или нажмите «Заполнить» у товара.</li><li>Нажмите «Сохранить» — показ запланируется, деньги сейчас не спишутся.</li><li>Каждый день в 00:00 МСК с баланса спишется ставка за этот день, и реклама начнётся.</li></ol>
      <div class="rk-legend"><span><i class="rk-lg rk-lg-paid"></i>Запланировано</span><span><i class="rk-lg rk-lg-new"></i>Новая ставка, ещё не сохранена</span><span><i class="rk-lg rk-lg-del"></i>Вы стёрли ставку — после сохранения запланированный показ отменится</span></div>
      <p>Если в 00:00 денег на балансе не хватит или товар закончится, день не начнётся и ничего не спишется. Если товар закончится днём, за часы без показа деньги вернутся. Запланированный показ можно отменить или изменить до начала дня.</p>
      <p>Ставка — за товар на сутки, от ${minBidU()}. Чем больше ставка, тем выше товар. Чужие ставки не видны.</p>
      <p><b>Ставка в подкатегории помогает и в категории выше.</b> Например, товар стоит в подкатегории «Ключи», а она входит в категорию «Игры». Ставка в «Ключах» поднимает товар в «Ключах» на полную сумму, а в «Играх» добавляет 10% от ставки. Если у магазина таких ставок несколько, вторая добавляет 5%, третья 2,5%, и дальше каждая вдвое меньше.</p>
      <p><b>Пример</b>: категория «Игры», в ней подкатегория «Ключи».</p>
      <ol class="rk-steps"><li>Продавец 1 ставит 1,00 $ прямо в «Игры».</li><li>Продавец 2 ставит 1,00 $ в «Ключи». В «Играх» его товар получает коэффициент ×1,10: засчитывается 10% этой ставки.</li><li>Ещё Продавец 2 ставит 0,20 $ прямо в «Игры». Вместе с коэффициентом это слабее, чем 1,00 $ Продавца 1.</li><li>Итог в «Играх»: Продавец 1 выше, Продавец 2 ниже. В «Ключах» Продавец 2 первый.</li></ol>
    </details>
  </div>`;
}

function listTab({ list }) {
  if (!list.length) return empty(I.bolt, 'Рекламы пока нет', 'Откройте вкладку «Ставки по дням» и впишите ставку у товара на нужный день.', html`<a class="sz-btn sz-btn-ink" href="/seller/ads">Поставить ставки</a>`);
  const day = (x) => (x ? html`<b>${rub(x.bid)}</b>` : html`<span class="sz-muted">—</span>`);
  const st = (c) => html`<span class="rk-st rk-st-${c.running ? 'on' : c.futureDays ? 'plan' : 'off'}">${c.status.label}</span>`;
  const kind = (c) => (c.running ? 'on' : c.futureDays ? 'plan' : 'off');
  // разбор 10: сводка с поиском и фильтром по статусу (без перезагрузки)
  return html`<div class="rk-flt" data-rk-flt>
    <label class="sz-search-in">${I.search}<input type="search" placeholder="Поиск по товару" data-rk-find aria-label="Поиск по товару"></label>
    <div class="sz-seg sz-seg-sm">${[['', 'Все'], ['on', 'Идёт'], ['plan', 'Запланировано'], ['off', 'Завершено']].map(([k, t]) => html`<button type="button" class="${k ? '' : 'is-on'}" data-rk-st="${k}">${t}<i>${k ? list.filter((c) => kind(c) === k).length : list.length}</i></button>`)}</div>
  </div>
  <div class="sz-card rk-list">
    <table class="rk-lt">
      <thead><tr><th>Товар</th><th class="c">Место</th><th class="n">Сегодня</th><th class="n">Завтра</th><th class="n">Потрачено</th><th class="n">Запланировано</th><th>Статус</th><th></th></tr></thead>
      <tbody>${list.map((c) => html`<tr data-rk-row="${kind(c)}" data-title="${(c.title || '').toLowerCase()}">
        <td><div class="rk-lt-p">${thumb(c.image)}<span><b>${c.title || 'Товар удалён'}</b><small>${c.where} · ${dd(c.first)}–${dd(c.last)}</small>${c.issue ? html`<small class="rk-issue">${c.issue}</small>` : ''}${c.problems.length ? html`<small class="rk-issue" data-tip="${c.problems.map((d) => `${dd(d.day)}: ${d.reason}`).join('; ')}">${c.problems.length} дн. не запущено</small>` : ''}</span></div></td>
        <td class="c">${c.running ? (c.place ? html`<b>${c.place}</b>` : html`<span class="sz-muted">не показывается</span>`) : html`<span class="sz-muted">—</span>`}</td>
        <td class="n">${day(c.today)}</td><td class="n">${day(c.t1)}</td>
        <td class="n">${rub(c.spent)}</td>
        <td class="n">${c.reserved ? html`${rub(c.reserved)}<small class="sz-muted">${c.futureDays} дн.</small>` : html`<span class="sz-muted">—</span>`}</td>
        <td>${st(c)}</td>
        <td class="acts"><a class="sz-btn sz-btn-ghost" href="/seller/ads?focus=${c.product_id}#p-${c.product_id}">Изменить</a>${c.futureDays ? html`<form method="post" action="/seller/ads/cancel" data-confirm="Отменить запланированные дни (${c.futureDays} дн.)? Сегодняшний день, если идёт, продолжится."><input type="hidden" name="product" value="${c.product_id}"><input type="hidden" name="ctx" value="${c.ctx}"><button class="sz-btn sz-btn-ghost" type="submit">Отменить план</button></form>` : ''}</td>
      </tr>`)}</tbody>
    </table>
    <p class="sz-muted sz-pad" data-rk-none hidden>Ничего не найдено.</p>
  </div>`;
}

function marketTab({ tree, mcat, market }) {
  const showW = setting('cab_seller_ads_weights') === true; // разбор 10: вес продавцу показываем только по флагу в админке
  if (!tree.length) return empty(I.bolt, 'Пока нечего показать', 'Здесь появятся категории, где продаются ваши товары.');
  const mine = market.some((m) => m.mine);
  return html`<div class="rk-mk">
    <div class="rk-mk-top">
      <form method="get" action="/seller/ads" class="rk-mk-pick"><input type="hidden" name="tab" value="market">
        <span class="sz-muted">Категория</span><select name="cat" data-autosubmit aria-label="Категория">${tree.map((c) => html`<option value="${c.id}" ${mcat?.id === c.id ? 'selected' : ''}>${c.depth ? '— ' : ''}${c.label}</option>`)}</select></form>
      <p class="sz-muted rk-mk-note">Места на сегодня. Они определились в 00:00 МСК, места на завтра станут известны в следующие 00:00.</p>
    </div>
    ${market.length && !mine ? html`<p class="rk-mk-none">Вашего товара здесь сегодня нет: на сегодня у него нет ставки в этой категории.</p>` : ''}
    ${market.length ? html`<div class="sz-card rk-list"><table class="rk-lt">
      <thead><tr><th class="c">Место</th><th>Товар</th>${showW ? html`<th class="n">Коэффициент из подкатегорий ${tip('Ставки товара в подкатегориях этой категории: первая даёт ×1,10, вторая ещё +5% (×1,15), дальше вдвое меньше')}</th><th class="n">Индекс веса ${tip('Вес товара относительно первого места: у первого места 100. Рубли и чужие ставки не видны')}</th>` : ''}</tr></thead>
      <tbody>${market.map((m) => html`<tr class="${m.mine ? 'is-mine' : ''}"><td class="c"><b>${m.place}</b></td>
        <td>${m.mine ? html`<b>${m.title}</b> <span class="rk-mine">Ваш</span>` : html`<span class="sz-muted">Товар другого продавца</span>`}</td>
        ${showW ? html`<td class="n">${m.coef > 1.0001 ? `×${String(m.coef).replace('.', ',')}` : html`<span class="sz-muted">—</span>`}</td>
        <td class="n"><b>${m.index}</b></td>` : ''}</tr>`)}</tbody>
    </table></div>` : empty(I.chart || I.bolt, 'Сегодня здесь нет рекламы', 'Поставьте ставку на завтра — и завтра ваш товар будет на первом месте, если никто не поставит больше.')}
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
      <div class="rk-tpl-box"><table class="rk-lt rk-tpl-t">
        <thead><tr><th class="ck"><input type="checkbox" data-tpl-all aria-label="Выбрать все"></th><th>Товар</th><th>Категория</th></tr></thead>
        <tbody>${products.map((p) => html`<tr class="rk-tpl-p" data-title="${p.title.toLowerCase()}"><td class="ck"><input type="checkbox" name="products" value="${p.product}" ${(t.products || []).includes(p.product) ? 'checked' : ''} aria-label="${p.title}"></td><td>${p.title}</td><td class="sz-muted">${p.where}</td></tr>`)}</tbody>
      </table></div></div>
    <p class="sz-muted">Шаблон ничего не списывает. Во вкладке «Ставки по дням» нажмите «Вписать» — ставка впишется сразу всем товарам шаблона с завтрашнего дня. Останется проверить и нажать «Сохранить».</p>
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

const round2 = (n) => Math.round(n * 100) / 100;
const wt = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
export function adsPage({ user, store, counts, tab, plan, list, summary, daily, templates, tree, mcat, market, balance, canTopup, flash: f }) {
  const tabs = [['plan', 'Ставки по дням'], ['list', 'Мои рекламы'], ['market', 'Места в категориях'], ['templates', 'Шаблоны']];
  const short = round2(summary.tomorrow - balance);
  const status = short > 0 ? { t: `Не хватает ${rub(short)}`, s: 'Пополните баланс до 00:00, иначе часть рекламы не начнётся.', tone: 'warn' } : summary.bad ? { t: `${summary.bad} ${summary.bad === 1 ? 'товар не запустится' : 'тов. не запустятся'}`, s: 'Нет в наличии или снят. Исправьте товар до 00:00, иначе день не начнётся.', tone: 'warn' }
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
        ${card('Баланс', rub(balance), 'Реклама списывается с него в 00:00', html`<button type="button" class="sz-btn sz-btn-main sz-kpi-btn" data-modal-open="topup">Пополнить</button>`)}
        ${card(html`Спишется в 00:00${tip('Ставки на завтра. Спишутся с баланса в 00:00 МСК, перед стартом дня')}`, rub(summary.tomorrow), summary.active ? `Сегодня в рекламе: ${summary.active} тов.` : 'Сегодня рекламы нет')}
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
