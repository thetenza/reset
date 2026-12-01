// Админка: журнал операций (двойная запись), холды по заказам, счета площадки и сверка (14.17.16–14.17.18, 14.17.35).
import { html } from '../html.js';
import * as M from '../money.js';
import * as S from '../seller.js';
import { db } from '../db.js';
import { adminV2, send, params, paginate, dateRange, dateInputs, resetLink } from './index.js';
import { pageHead, I, rub, fmtDT, pill, empty, pager, qs, tabs, tip, leftTime } from './ui.js';

const P_KEYS = ['tab', 'q', 'kind', 'store', 'state', 'from', 'to', 'page', 'size'];
const acc = (k) => M.ACCOUNTS[k]?.label || k;
const short = (k) => M.ACCOUNTS[k]?.short || acc(k);
const demoNote = html`<div class="mn-demo">${I.info}<span><b>Деньги пока демо.</b> Платёжки ещё нет, поэтому оплата проходит сразу. Проводки, холды и заморозка уже настоящие: когда подключим шлюз, он будет только подтверждать оплату и выплаты.</span></div>`;

// Строки проводки: «со счёта → на счёт, сумма»
function lines(entries = []) {
  const out = [];
  for (let i = 0; i + 1 < entries.length; i += 2) out.push({ from: entries[i].account, to: entries[i + 1].account, sum: entries[i].dr });
  return out;
}
const sign = (kind) => (['payment', 'topup'].includes(kind) ? '+' : ['refund', 'refund_sent', 'payout_paid', 'ad_charge'].includes(kind) ? '−' : '');

function opsTab(P, base) {
  const [a, b] = dateRange(P);
  const list = M.transactions({ from: a, to: b === Infinity ? 8.64e15 : b, kind: P.kind, store: P.store, q: P.q, limit: 3000 });
  const d = paginate(list, P, [50, 100, 200]);
  const en = M.entriesOf(d.list.map((x) => x.id));
  const stores = db.prepare('SELECT id, name FROM stores ORDER BY name').all();
  const filtered = ['q', 'kind', 'store', 'from', 'to'].some((k) => P[k]);
  return html`
    <form class="sz-filters" method="get" action="${base}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Номер заказа, магазин или комментарий" data-debounce aria-label="Поиск"></label>
      <select name="kind" data-autosubmit aria-label="Операция"><option value="">Все операции</option>${Object.entries(M.KINDS).map(([k, t]) => html`<option value="${k}" ${P.kind === k ? 'selected' : ''}>${t}</option>`)}</select>
      <select name="store" data-autosubmit aria-label="Магазин"><option value="">Все магазины</option>${stores.map((s) => html`<option value="${s.id}" ${P.store === s.id ? 'selected' : ''}>${s.name}</option>`)}</select>
      ${dateInputs(P)}${resetLink(base, filtered)}
    </form>
    ${d.list.length ? html`<div class="sz-card sz-table mn-t-ops"><div class="sz-tr sz-th"><span>Когда</span><span>Операция</span><span>Магазин и заказ</span><span>Откуда → куда</span><span class="sz-num">Сумма</span></div>
      ${d.list.map((x) => html`<div class="sz-tr">
        <span>${fmtDT(x.created_at)}<small class="sz-muted mn-id">#${x.id}</small></span>
        <span><b class="mn-kind mn-k-${x.kind}">${M.KINDS[x.kind] || x.kind}</b>${x.memo ? html`<small class="sz-muted ad-block">${x.memo}</small>` : ''}</span>
        <span>${x.store_id ? html`<a href="/admin/sellers/${x.store_id}">${x.store_name || 'Магазин'}</a>` : '—'}${x.order_id ? html`<small class="ad-block"><a href="/admin/orders/${x.order_id}">№ ${x.no}</a></small>` : ''}</span>
        <span class="mn-lines">${lines(en[x.id]).map((l) => html`<span class="mn-line"><i>${short(l.from)}</i><em>→</em><i>${short(l.to)}</i><b>${rub(l.sum)}</b></span>`)}</span>
        <b class="sz-num">${sign(x.kind)}${rub(x.amount)}</b></div>`)}</div>${pager(base, { ...P, page: '' }, d, [50, 100, 200])}`
    : empty(I.wallet, filtered ? 'Ничего не нашли' : 'Операций пока нет', 'Операции появятся после первой покупки у продавца.')}`;
}

function holdsTab(P, base) {
  const all = M.holds({ store: P.store, q: P.q, limit: 3000 });
  const sum = Object.fromEntries(Object.keys(M.HOLD_STATE).map((k) => [k, all.filter((h) => h.state === k)]));
  const list = M.HOLD_STATE[P.state] ? sum[P.state] : all;
  const d = paginate(list, P, [50, 100, 200]); const t = Date.now();
  const stores = db.prepare('SELECT id, name FROM stores ORDER BY name').all();
  const total = (arr) => rub(Math.round(arr.reduce((s, h) => s + Math.max(0, h.amount), 0) * 100) / 100);
  return html`
    <div class="mn-hold-cards">${Object.entries(M.HOLD_STATE).map(([k, s]) => html`<a href="${qs(base, { ...P, state: P.state === k ? '' : k, page: '' })}" class="sz-card mn-hc mn-hc-${s.tone} ${P.state === k ? 'is-on' : ''}">
      <small>${s.label}</small><b>${total(sum[k])}</b><span>${sum[k].length} ${sum[k].length === 1 ? 'заказ' : 'заказов'} · ${s.hint}</span></a>`)}</div>
    <form class="sz-filters" method="get" action="${base}"><input type="hidden" name="tab" value="holds"><input type="hidden" name="state" value="${P.state}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Номер заказа, товар, магазин или почта" data-debounce aria-label="Поиск"></label>
      <select name="store" data-autosubmit aria-label="Магазин"><option value="">Все магазины</option>${stores.map((s) => html`<option value="${s.id}" ${P.store === s.id ? 'selected' : ''}>${s.name}</option>`)}</select>
      ${resetLink(`${base}?tab=holds`, P.q || P.store || P.state)}
    </form>
    ${d.list.length ? html`<div class="sz-card sz-table mn-t-holds"><div class="sz-tr sz-th"><span>Заказ</span><span>Магазин</span><span class="sz-num">Продавцу ${tip('Сумма заказа минус комиссия и возвраты')}</span><span>Состояние</span><span>Когда освободится</span></div>
      ${d.list.map((h) => html`<div class="sz-tr">
        <span class="sz-ord-n"><a href="/admin/orders/${h.order_id}"><b>№ ${h.no}</b></a><small class="mn-title">${h.title}</small></span>
        <span><a href="/admin/sellers/${h.store_id}">${h.store_name || '—'}</a><small class="sz-muted ad-block">${h.email || ''}</small></span>
        <span class="sz-num"><b>${rub(Math.max(0, h.amount))}</b><small class="sz-muted ad-block">из ${rub(h.total)}${h.feePct != null ? ` · ${h.feePct}%` : ''}</small></span>
        <span>${pill(M.HOLD_STATE[h.state])}${h.state === 'frozen' ? html`<small class="sz-muted ad-block">${h.dkind === 'refund' ? 'Запрос возврата' : 'Спор'} с ${fmtDT(h.disputed_at)}</small>` : h.refund_amount != null ? html`<small class="sz-muted ad-block">Возврат ${rub(h.refund_amount)}</small>` : ''}</span>
        <span>${h.state === 'hold' ? html`<b>${fmtDT(h.releaseAt)}</b><small class="sz-muted ad-block">через ${leftTime(h.releaseAt - t)}</small>`
          : h.state === 'waiting' ? html`<span class="sz-muted">48 ч после выдачи</span>`
          : h.state === 'frozen' ? html`<span class="sz-muted">После решения спора${h.releaseAt ? html`<small class="ad-block">исходный срок ${fmtDT(h.releaseAt)}</small>` : ''}</span>`
          : h.state === 'released' ? html`<span class="sz-muted">Зачислено ${fmtDT(h.changed_at)}</span>` : html`<span class="sz-muted">—</span>`}</span></div>`)}</div>${pager(base, { ...P, page: '' }, d, [50, 100, 200])}`
    : empty(I.clock, 'Холдов нет', P.state || P.q ? 'Попробуйте снять фильтр.' : 'Деньги продавцов по заказам появятся здесь после покупок.')}`;
}

function accountsTab() {
  const b = M.balances(); const tt = M.totals();
  const ok = Math.abs((tt.dr || 0) - (tt.cr || 0)) < 0.01;
  const rec = M.reconcile(S.balance);
  const bad = rec.flatMap((r) => r.rows.filter((x) => !x.ok).map((x) => ({ ...x, store: r.store })));
  const debts = rec.map((r) => ({ store: r.store, debt: M.debtOf(r.store.id) })).filter((x) => x.debt > 0);
  return html`
    <div class="mn-check ${ok ? 'is-ok' : 'is-bad'}">${ok ? I.check : I.info}<span><b>${ok ? 'Журнал сходится' : 'Журнал не сходится'}</b> · дебет ${rub(tt.dr || 0)}, кредит ${rub(tt.cr || 0)}, операций ${tt.n}</span></div>
    <div class="sz-card sz-table mn-t-acc"><div class="sz-tr sz-th"><span>Счёт</span><span>Что это</span><span class="sz-num">Пришло</span><span class="sz-num">Ушло</span><span class="sz-num">Итого</span></div>
      ${Object.entries(M.ACCOUNTS).map(([k, a]) => { const inn = a.outside && k === 'buyer_in' ? b[k].dr : b[k].cr; const out = a.outside && k === 'buyer_in' ? b[k].cr : b[k].dr; const left = Math.round(((inn || 0) - (out || 0)) * 100) / 100;
        return html`<div class="sz-tr"><span><b>${a.label}</b>${a.outside ? html`<small class="sz-muted ad-block">вне площадки</small>` : ''}</span><span class="sz-muted">${a.hint}</span>
        <span class="sz-num">${rub(inn || 0)}</span><span class="sz-num">${rub(out || 0)}</span><b class="sz-num ${left < 0 ? 'ad-neg' : ''}">${rub(left)}</b></div>`; })}</div>
    <h2 class="sz-h2 mn-h2">Сверка с балансами продавцов ${tip('Сравниваем журнал с тем, что видит продавец в «Финансах». Расхождение — повод проверить заказ.')}</h2>
    ${bad.length ? html`<div class="sz-card sz-table mn-t-rec"><div class="sz-tr sz-th"><span>Магазин</span><span>Счёт</span><span class="sz-num">В журнале</span><span class="sz-num">У продавца</span></div>
      ${bad.map((x) => html`<div class="sz-tr"><a href="/admin/sellers/${x.store.id}">${x.store.name}</a><span>${acc(x.k)}</span><span class="sz-num">${rub(x.ledger)}</span><b class="sz-num ad-neg">${rub(x.work)}</b></div>`)}</div>`
      : html`<div class="mn-check is-ok">${I.check}<span><b>Расхождений нет</b> · проверено магазинов: ${rec.length}</span></div>`}
    ${debts.length ? html`<h2 class="sz-h2 mn-h2">Долги продавцов</h2><div class="sz-card sz-table mn-t-rec">${debts.map((x) => html`<div class="sz-tr"><a href="/admin/sellers/${x.store.id}">${x.store.name}</a><span>Баланс ушёл в минус после возвратов</span><span></span><b class="sz-num ad-neg">${rub(x.debt)}</b></div>`)}</div>` : ''}`;
}

adminV2.get('/ledger', (req, res) => {
  M.fresh();
  const P = params(req.query, P_KEYS); const base = '/admin/ledger';
  const tab = ['holds', 'accounts'].includes(P.tab) ? P.tab : '';
  const hs = M.holdSummary();
  send(req, res, { title: 'Журнал операций', active: 'ledger', body: html`
    ${pageHead('Журнал операций', '', 'Каждое движение денег: откуда и куда. Здесь же холды по заказам и остатки на счетах площадки.')}
    ${demoNote}
    ${tabs(base, [['', 'Операции'], ['holds', 'Холды', hs.frozen.n || hs.hold.n], ['accounts', 'Счета и сверка']], tab)}
    ${tab === 'holds' ? holdsTab(P, base) : tab === 'accounts' ? accountsTab() : opsTab(P, base)}` });
});
