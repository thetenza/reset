// Экран «Реклама» кабинета продавца (/seller/ads)
import { html, raw } from './html.js';
import { I, rub, pill, thumb, flash, shell, pageHead, empty } from './seller-ui.js';
import { AD, DAY_STATUS, addDays } from './seller-ads.js';
import { lineChart } from './seller-views.js';

const dd = (k) => (k ? k.split('-').reverse().slice(0, 2).join('.') : '');
const json = (v) => raw(JSON.stringify(v).replace(/'/g, '&#39;'));

export function adsPage({ user, store, counts, list, products, hints, daily, balance, start, flash: f }) {
  const active = list.filter((c) => c.status === 'active');
  const planned = list.filter((c) => ['scheduled', 'active'].includes(c.status)).reduce((n, c) => n + c.reserved, 0);
  const spent14 = daily.reduce((n, x) => n + x.spent, 0); const views14 = daily.reduce((n, x) => n + x.views, 0);
  const chart = (title, body, foot) => html`<section class="sz-card ch-card"><div class="ch-head"><b>${title}</b></div><div class="ch-body">${body}</div><div class="ch-foot">${foot}</div></section>`;
  const row = (c) => {
    const canEdit = ['scheduled', 'active'].includes(c.status);
    const futureDays = c.days.filter((d) => d.status === 'paid' && d.day > addDays(start, -1)).length;
    return html`<div class="sz-tr">
      <span class="sz-prod">${thumb(c.image)}<span><b>${c.title || 'Товар удалён'}</b><small>${c.days.length} дн. · ${dd(c.from)}–${dd(c.to)}</small></span></span>
      <span class="sz-num" data-label="Ставка за день"><b>${rub(c.bid)}</b></span>
      <span data-label="Место сегодня">${c.place ? html`<b>${c.place <= AD.places ? `${c.place} место` : 'Не в топе'}</b>${c.place > AD.places ? html`<small class="sz-muted">ставка ниже ${AD.places} места</small>` : ''}` : html`<span class="sz-muted">${c.status === 'scheduled' ? `с ${dd(c.from)}` : '—'}</span>`}</span>
      <span class="sz-num" data-label="Потрачено">${rub(c.spent)}${c.reserved ? html`<small class="sz-muted">ещё ${rub(c.reserved)} оплачено вперёд</small>` : ''}</span>
      <span class="sz-num" data-label="Просмотры">${c.views}</span>
      <span data-label="Статус">${pill(c.statusInfo)}${c.problems.length ? html`<small class="sz-ad-warn" data-tip="${c.problems.map((d) => `${dd(d.day)}: ${d.reason}`).join('; ')}">${c.problems.length} дн. не запущено, деньги вернулись</small>` : ''}</span>
      <span class="sz-acts">${canEdit && c.reserved ? html`<button type="button" class="sz-btn sz-btn-ghost" data-modal-open="raise-${c.id}">Поднять ставку</button>` : ''}${canEdit ? html`<form method="post" action="/seller/ads/${c.id}/stop" data-confirm="Остановить рекламу? Деньги за дни, которые ещё не начались, вернутся на баланс. Сегодняшний день докрутится."><button class="sz-btn sz-btn-ghost" type="submit">Остановить</button></form>` : ''}</span>
      ${canEdit && c.reserved ? html`<template data-modal-tpl="raise-${c.id}">
        <form class="sz-form sz-adform" method="post" action="/seller/ads/${c.id}/raise" data-raise data-cur="${c.bid}" data-days="${futureDays}" data-hint='${json(hints[c.category_id || ''] || [])}'>
          <h2 class="sz-h2">Поднять ставку</h2>
          <p class="sz-muted">${c.title}. Сейчас ${rub(c.bid)} в день. Новая ставка начнёт работать с завтрашнего дня, доплата спишется с баланса.</p>
          <div class="sz-adp-list" data-ad-places></div>
          <label class="sz-field"><span>Новая ставка за день</span><span class="sz-money"><input name="bid" inputmode="numeric" value="${c.bid + 10}" required data-ad-bid><i>₽</i></span><small class="sz-ad-res" data-ad-res></small></label>
          <div class="sz-refund-sum"><span data-ad-sumline></span><b data-ad-total></b></div>
          <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn sz-btn-ink" type="submit">Поднять ставку</button></div>
        </form>
      </template>` : ''}
    </div>`;
  };
  return shell({
    user, store, counts, title: 'Реклама', active: 'ads',
    body: html`
      ${pageHead('Реклама', products.length ? html`<button type="button" class="sz-btn sz-btn-main" data-modal-open="ad">${I.plus} Продвигать товар</button>` : '')}
      ${flash(f)}
      <div class="ch-grid2">
        ${chart('Расход на рекламу', lineChart(daily, [{ key: 'spent', label: 'Расход', color: 'c0', fill: true, unit: ' ₽' }], 'day'),
          html`За 14 дней: <b>${rub(spent14)}</b>${planned ? html` · оплачено вперёд <b>${rub(planned)}</b>` : ''}`)}
        ${chart('Просмотры товаров в рекламе', lineChart(daily, [{ key: 'views', label: 'Просмотры', color: 'c2', fill: true }], 'day'),
          html`За 14 дней: <b>${views14}</b> · сейчас в топе: <b>${active.length}</b> ${active.length === 1 ? 'товар' : 'товаров'}`)}
      </div>
      ${list.length ? html`<div class="sz-card sz-table sz-t-ads">
          <div class="sz-tr sz-th"><span>Товар</span><span class="sz-num">Ставка за день</span><span>Место сегодня</span><span class="sz-num">Потрачено</span><span class="sz-num">Просмотры</span><span>Статус</span><span></span></div>
          ${list.map(row)}
        </div>` : empty(I.bolt, 'Рекламы пока нет', 'Поднимите товар в топ его категории: выберите товар, место и сколько дней показывать.', products.length ? html`<button type="button" class="sz-btn sz-btn-ink" data-modal-open="ad">${I.plus} Продвигать товар</button>` : html`<a class="sz-btn sz-btn-ink" href="/seller/products">Сначала опубликуйте товар</a>`)}
      <template data-modal-tpl="ad">
        <form class="sz-form sz-adform" method="post" action="/seller/ads" data-ad-form data-hints='${json(hints)}' data-min="${AD.minBid}">
          <h2 class="sz-h2">Поднять товар в топ категории</h2>
          <p class="sz-muted">Наверху категории ${AD.places} места. Место получает тот, кто платит больше за день.</p>
          <label class="sz-field"><span>Товар</span><select name="product" data-ad-product>${products.map((p) => html`<option value="${p.id}" data-cat="${p.category_id || ''}">${p.title}</option>`)}</select></label>
          <div class="sz-field"><span>Выберите место</span><div class="sz-adp-list" data-ad-places></div></div>
          <label class="sz-field"><span>Ваша ставка за день</span><span class="sz-money"><input name="bid" inputmode="numeric" value="${AD.minBid}" required data-ad-bid><i>₽</i></span><small class="sz-ad-res" data-ad-res></small></label>
          <div class="sz-field"><span>Сколько дней</span><div class="sz-seg sz-ad-days" data-ad-dayseg>${[1, 3, 7, 14, 30].map((n) => html`<button type="button" data-days="${n}" class="${n === 7 ? 'is-on' : ''}">${n} ${n === 1 ? 'день' : n < 5 ? 'дня' : 'дней'}</button>`)}</div><input type="hidden" name="days" value="7" data-ad-days></div>
          <label class="sz-field sz-ad-start"><span>Начать с</span><input name="start" type="date" value="${start}" min="${start}" required></label>
          <div class="sz-refund-sum"><span data-ad-sumline></span><b data-ad-total></b></div>
          <ul class="sz-ad-rules">
            <li>Деньги спишутся с баланса сейчас. Доступно ${rub(balance)}.</li>
            <li>Если кто-то поставит больше, он встанет выше. Ставку можно поднять в любой момент.</li>
            <li>Если товар закончится или будет снят, деньги за этот день вернутся.</li>
          </ul>
          <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn sz-btn-ink" type="submit">Оплатить</button></div>
        </form>
      </template>`,
  });
}
export { DAY_STATUS };
