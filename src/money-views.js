// Экраны денег для продавца и покупателя: холды по заказам и журнал платежей (данные — src/money.js).
import { html } from './html.js';
import * as M from './money.js';
import { I, rub, fmtDT, leftTime, pill, empty, tip } from './seller-ui.js';

// Продавец → Финансы → «Холды»: где деньги по каждому заказу и когда придут на баланс
export function holdsBlock(store) {
  M.fresh();
  const list = M.holds({ store: store.id, limit: 300 }).filter((h) => h.state !== 'released' || Date.now() - h.changed_at < 14 * 864e5);
  const t = Date.now();
  const sum = (k) => list.filter((h) => h.state === k).reduce((s, h) => s + Math.max(0, h.amount), 0);
  const chip = (k, text) => html`<span class="mn-chip mn-chip-${M.HOLD_STATE[k].tone}"><i></i>${text}<b>${rub(Math.round(sum(k) * 100) / 100)}</b></span>`;
  if (!list.length) return empty(I.clock, 'Холдов нет', 'После продажи деньги сначала ждут выдачи, потом 48 ч проверки, и только потом приходят на баланс.');
  return html`
    <div class="mn-chips">${chip('waiting', 'Ждут выдачи')}${chip('hold', 'На проверке 48 ч')}${chip('frozen', 'Заморожено спором')}
      ${tip('Деньги по заказу приходят на баланс через 48 ч после выдачи, если покупатель не открыл спор. Спор замораживает деньги до решения поддержки; если спор закрыт в вашу пользу, деньги придут в исходный срок.')}</div>
    <div class="sz-card sz-table mn-t-sh">
      <div class="sz-tr sz-th"><span>Заказ</span><span class="sz-r">Вам</span><span>Состояние</span><span>На баланс</span></div>
      ${list.map((h) => html`<div class="sz-tr">
        <span data-label="Заказ"><a href="/seller/chats/${h.order_id}"><b>№ ${h.no}</b></a><small class="mn-title">${h.title}</small></span>
        <span class="sz-r sz-sum" data-label="Вам">${rub(Math.max(0, h.amount))}<small class="sz-muted rk-block">из ${rub(h.total)}</small>${h.feePct != null ? html`<small class="sz-muted rk-block">комиссия ${h.feePct}%</small>` : ''}</span>
        <span data-label="Состояние">${pill(M.HOLD_STATE[h.state])}${h.refund_amount != null ? html`<small class="sz-muted rk-block">Возврат ${rub(h.refund_amount)}</small>` : ''}</span>
        <span data-label="На баланс">${h.state === 'hold' ? html`<b>через ${leftTime(h.releaseAt - t)}</b><small class="sz-muted rk-block">${fmtDT(h.releaseAt)}</small>`
          : h.state === 'waiting' ? html`<span class="sz-muted">Через 48 ч после выдачи</span>`
          : h.state === 'frozen' ? html`<span class="sz-muted">После решения спора</span>`
          : h.state === 'released' ? html`<span class="sz-muted">Пришли ${fmtDT(h.changed_at)}</span>` : html`<span class="sz-muted">Возвращены покупателю</span>`}</span></div>`)}
    </div>`;
}

// Покупатель → «Платежи»: оплаты и возвраты
export function buyerPayments(user) {
  M.fresh();
  const list = M.buyerOps(user.id);
  if (!list.length) return html`<div class="acc-empty glass"><b>Платежей пока нет</b><p class="muted">Здесь будут оплаты заказов и возвраты денег.</p><a class="acc-btn acc-btn-ink" href="/">Перейти к товарам</a></div>`;
  const paid = list.filter((x) => x.kind === 'payment').reduce((s, x) => s - x.sum, 0);
  const back = list.filter((x) => x.kind === 'refund').reduce((s, x) => s + x.sum, 0);
  const label = (x) => (x.kind === 'payment' ? 'Оплата заказа' : x.kind === 'refund' ? 'Возврат оформлен' : 'Возврат отправлен');
  const note = (x) => (x.kind === 'payment' ? (x.frozen ? `${x.store} · идёт спор, деньги у площадки до решения` : x.store) : x.kind === 'refund' ? (x.sent ? 'Деньги отправлены' : 'Деньги придут тем же способом, которым вы платили, обычно за 1–5 дней') : 'Тем же способом, которым вы платили');
  return html`
    <div class="mn-pay-sum glass"><div><small>Оплачено</small><b>${rub(Math.round(paid * 100) / 100)}</b></div><div><small>Вернули</small><b>${rub(Math.round(back * 100) / 100)}</b></div></div>
    <div class="mn-pay mn-pt glass"><div class="mn-pt-h"><span>Дата</span><span>Операция</span><span>Заказ</span><span class="n">Сумма</span></div>
    ${list.map((x) => html`<a class="mn-pt-r" href="/account/orders/${x.order_id}">
      <span class="mn-pt-d">${fmtDT(x.created_at)}</span>
      <span class="mn-pay-t"><b>${label(x)}</b><small>${x.title}</small><small class="muted">${note(x)}</small></span>
      <span class="mn-pt-no">№ ${x.no}</span>
      <span class="n"><b class="${x.kind === 'payment' ? '' : 'is-plus'}">${x.kind === 'payment' ? '−' : '+'}${rub(Math.abs(x.sum))}</b></span></a>`)}</div>`;
}
