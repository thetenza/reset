// Экраны денег для продавца и покупателя: холды по заказам и журнал платежей (данные — src/money.js).
import { html } from './html.js';
import * as M from './money.js';
import { I, rub, fmtDT, leftTime, pill, empty, tip, qs, pager } from './seller-ui.js';

// Продавец → Финансы → «Холды»: где деньги по каждому заказу и когда придут на баланс
const holdList = (store) => { M.fresh(); return M.holds({ store: store.id, limit: 300 }).filter((h) => h.state !== 'released' || Date.now() - h.changed_at < 14 * 864e5); };
const hsum = (list, k) => Math.round(list.filter((h) => h.state === k).reduce((s, h) => s + Math.max(0, h.amount), 0) * 100) / 100;
// разбор 18: суммы по состояниям для карточек «Финансов»
export function holdSums(store) { const l = holdList(store); return { waiting: hsum(l, 'waiting'), hold: hsum(l, 'hold'), frozen: hsum(l, 'frozen') }; }
// разбор 18: что значит каждое состояние — коротко, видно сразу
const HOLD_HELP = [
  ['waiting', 'Ждёт выдачи', 'Заказ оплачен, но товар ещё не выдан. Выдайте товар, и начнётся проверка.'],
  ['hold', 'На проверке 48 ч', 'Товар выдан. 48 часов покупатель может открыть спор. Если спора нет, деньги придут на баланс.'],
  ['frozen', 'Заморожено', 'Покупатель открыл спор. Деньги ждут решения поддержки: в вашу пользу — придут на баланс, в пользу покупателя — вернутся ему.'],
  ['released', 'Зачислено', 'Деньги на балансе, их можно вывести или потратить на рекламу.'],
  ['refunded', 'Возвращено', 'Деньги вернули покупателю: вы оформили возврат или поддержка решила спор в его пользу.'],
];
export function holdsBlock(store, params = {}) {
  const all = holdList(store);
  const t = Date.now();
  const st = ['pending', 'waiting', 'hold', 'frozen', 'released', 'refunded'].includes(params.st) ? params.st : '';
  const list = all.filter((h) => !st || (st === 'pending' ? ['waiting', 'hold'].includes(h.state) : h.state === st));
  const base = { mode: 'holds' };
  const chip = (k, text) => html`<a class="mn-chip ${k ? `mn-chip-${M.HOLD_STATE[k]?.tone || 'orange'}` : ''} ${st === k || (st === 'pending' && ['waiting', 'hold'].includes(k)) ? 'is-on' : ''}" href="${qs('/seller/finance', base, { st: k })}">${k ? html`<i></i>` : ''}${text}${k ? html`<b>${rub(k === 'pending' ? hsum(all, 'waiting') + hsum(all, 'hold') : hsum(all, k))}</b>` : html`<b>${all.length}</b>`}</a>`;
  if (!all.length) return empty(I.clock, 'Холдов нет', 'После продажи деньги сначала ждут выдачи, потом 48 ч проверки, и только потом приходят на баланс.');
  const size = [10, 20, 50, 100].includes(Number(params.size)) ? Number(params.size) : 20;
  const pages = Math.max(1, Math.ceil(list.length / size)); const page = Math.min(pages, Math.max(1, Number(params.page) || 1));
  return html`
    <div class="mn-chips">${chip('', 'Все')}${chip('waiting', 'Ждут выдачи')}${chip('hold', 'На проверке 48 ч')}${chip('frozen', 'Заморожено')}${chip('released', 'Зачислено')}${chip('refunded', 'Возвращено')}</div>
    <details class="mn-help"><summary>Что значат состояния</summary><dl>${HOLD_HELP.map(([k, a, b]) => html`<div><dt><span class="mn-chip mn-chip-${M.HOLD_STATE[k].tone}"><i></i>${a}</span></dt><dd>${b}</dd></div>`)}</dl></details>
    ${list.length ? html`<div class="sz-card sz-table mn-t-sh">
      <div class="sz-tr sz-th"><span>Заказ</span><span class="sz-r">Вам</span><span>Состояние</span><span>На баланс</span></div>
      ${list.slice((page - 1) * size, page * size).map((h) => html`<div class="sz-tr">
        <span data-label="Заказ"><a href="/seller/chats/${h.order_id}"><b>№ ${h.no}</b></a><small class="mn-title">${h.title}</small></span>
        <span class="sz-r sz-sum" data-label="Вам">${rub(Math.max(0, h.amount))}<small class="sz-muted rk-block">из ${rub(h.total)}</small>${h.feePct != null ? html`<small class="sz-muted rk-block">комиссия ${h.feePct}%</small>` : ''}</span>
        <span data-label="Состояние">${pill(M.HOLD_STATE[h.state])}${h.refund_amount != null ? html`<small class="sz-muted rk-block">Возврат ${rub(h.refund_amount)}</small>` : ''}</span>
        <span data-label="На баланс">${h.state === 'hold' ? html`<b>через ${leftTime(h.releaseAt - t)}</b><small class="sz-muted rk-block">${fmtDT(h.releaseAt)}</small>`
          : h.state === 'waiting' ? html`<span class="sz-muted">Через 48 ч после выдачи</span>`
          : h.state === 'frozen' ? html`<span class="sz-muted">После решения спора</span>`
          : h.state === 'released' ? html`<span class="sz-muted">Пришли ${fmtDT(h.changed_at)}</span>` : html`<span class="sz-muted">Возвращены покупателю</span>`}</span></div>`)}
    </div>${pager('/seller/finance', { ...base, st, size: size === 20 ? '' : size }, { total: list.length, pages, page, size })}` : empty(I.clock, 'Здесь пусто', 'Заказов в этом состоянии нет.')}`;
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
