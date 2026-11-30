// Экран «Реклама» кабинета продавца (/seller/ads)
import { html, raw } from './html.js';
import { I, rub, pill, thumb, flash, shell, pageHead, empty } from './seller-ui.js';
import { AD, DAY_STATUS } from './seller-ads.js';

const dd = (k) => (k ? k.split('-').reverse().slice(0, 2).join('.') : '');

export function adsPage({ user, store, counts, list, products, hints, balance, start, flash: f }) {
  const active = list.filter((c) => c.status === 'active');
  const planned = list.filter((c) => ['scheduled', 'active'].includes(c.status)).reduce((n, c) => n + c.reserved, 0);
  const spent = list.reduce((n, c) => n + c.spent, 0);
  const card = (label, value, sub) => html`<div class="sz-card sz-kpi"><div class="sz-kpi-h">${label}</div><b class="sz-kpi-v">${value}</b><span class="sz-delta">${sub}</span></div>`;
  const row = (c) => html`<div class="sz-tr">
      <span class="sz-prod">${thumb(c.image)}<span><b>${c.title || 'Товар удалён'}</b><small>${c.days.length} дн. · ${dd(c.from)}–${dd(c.to)}</small></span></span>
      <span class="sz-num" data-label="Ставка за день"><b>${rub(c.bid)}</b></span>
      <span data-label="Место сегодня">${c.place ? html`<b>${c.place}</b> <span class="sz-muted">из ${c.inAuction}</span>${c.place <= AD.places ? '' : html`<small class="sz-muted">вне топ-${AD.places}</small>`}` : html`<span class="sz-muted">—</span>`}</span>
      <span class="sz-num" data-label="Потрачено">${rub(c.spent)}${c.reserved ? html`<small class="sz-muted">ещё ${rub(c.reserved)} в резерве</small>` : ''}</span>
      <span class="sz-num" data-label="Просмотры">${c.views}</span>
      <span data-label="Статус">${pill(c.statusInfo)}${c.problems.length ? html`<small class="sz-ad-warn" data-tip="${c.problems.map((d) => `${dd(d.day)}: ${d.reason}`).join('; ')}">${c.problems.length} дн. не запущено</small>` : ''}</span>
      <span class="sz-acts">${['scheduled', 'active'].includes(c.status) ? html`<form method="post" action="/seller/ads/${c.id}/stop" data-confirm="Остановить рекламу? Деньги за дни, которые ещё не начались, вернутся на баланс. Сегодняшний день докрутится."><button class="sz-btn sz-btn-ghost" type="submit">Остановить</button></form>` : ''}</span>
    </div>`;
  return shell({
    user, store, counts, title: 'Реклама', active: 'ads',
    body: html`
      ${pageHead('Реклама', products.length ? html`<button type="button" class="sz-btn sz-btn-main" data-modal-open="ad">${I.plus} Продвигать товар</button>` : '')}
      ${flash(f)}
      <div class="sz-kpis sz-ad-kpis">
        ${card('Крутится сейчас', active.length, active.length ? 'товаров наверху категорий' : 'нет активной рекламы')}
        ${card('В резерве', rub(planned), 'оплачено за будущие дни')}
        ${card('Потрачено', rub(spent), 'за всё время')}
        ${card('Доступно на балансе', rub(balance), 'реклама оплачивается с баланса')}
      </div>
      <div class="sz-ad-how">${I.info}<span>Ставка — цена одного рекламного дня (00:00–24:00 по Москве). Чем выше ставка, тем выше товар в своей категории: наверх попадают ${AD.places} лучших. Ставки начинают работать со следующего дня. Если в начале дня товар снят или закончился, день не запустится и деньги вернутся.</span></div>
      ${list.length ? html`<div class="sz-card sz-table sz-t-ads">
          <div class="sz-tr sz-th"><span>Товар</span><span class="sz-num">Ставка за день</span><span>Место сегодня</span><span class="sz-num">Потрачено</span><span class="sz-num">Просмотры</span><span>Статус</span><span></span></div>
          ${list.map(row)}
        </div>` : empty(I.bolt, 'Рекламы пока нет', 'Поднимите товар наверх его категории: выберите товар, ставку за день и сколько дней показывать.', products.length ? html`<button type="button" class="sz-btn sz-btn-ink" data-modal-open="ad">${I.plus} Продвигать товар</button>` : html`<a class="sz-btn sz-btn-ink" href="/seller/products">Сначала опубликуйте товар</a>`)}
      <template data-modal-tpl="ad">
        <form class="sz-form sz-adform" method="post" action="/seller/ads" data-ad-form data-hints='${raw(JSON.stringify(hints).replace(/'/g, '&#39;'))}'>
          <h2 class="sz-h2">Продвигать товар</h2>
          <label class="sz-field"><span>Товар</span><select name="product" data-ad-product>${products.map((p) => html`<option value="${p.id}" data-cat="${p.category_id || ''}">${p.title}</option>`)}</select></label>
          <div class="sz-ad-places" data-ad-places></div>
          <div class="sz-row2">
            <label class="sz-field"><span>Ставка за день</span><span class="sz-money"><input name="bid" inputmode="numeric" value="${AD.minBid * 5}" required data-ad-bid><i>₽</i></span><small class="sz-muted">От ${AD.minBid} ₽</small></label>
            <label class="sz-field"><span>Сколько дней</span><input name="days" type="number" min="1" max="${AD.maxDays}" value="7" required data-ad-days><small class="sz-muted">До ${AD.maxDays} дней</small></label>
          </div>
          <label class="sz-field"><span>Начать с</span><input name="start" type="date" value="${start}" min="${start}" required></label>
          <div class="sz-refund-sum"><span>Спишем с баланса сейчас</span><b data-ad-total></b></div>
          <p class="sz-muted sz-refund-note">Доступно ${rub(balance)}. Деньги за дни, которые не запустились или вы остановили заранее, вернутся на баланс.</p>
          <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn sz-btn-ink" type="submit">Оплатить и запустить</button></div>
        </form>
      </template>`,
  });
}
export { DAY_STATUS };
