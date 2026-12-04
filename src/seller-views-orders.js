// Заказы продавца (блок 6) и чаты (блок 7): список с фильтрами и быстрым просмотром, чат в 3 колонки с тегами, скриптами и уведомлениями.
import { formatted, plainText } from './fmt.js';
import { caseBox, chatPhoto } from './views.js';
import { html, raw } from './html.js';
import { config } from './config.js';
import { payCode, OSTATUS, TAG_COLORS, FEE_PCT, SLA_MS, HOLD_MS, canDeleteReview, REPLY_EDITS, chatEdit } from './seller.js';
import { supportTopics } from './support-topics.js';
import { RESET_PATH, LOGO2 } from './logo.js';
import { I, rub, fmtDT, timeShort, leftTime, pill, thumb, flash, copyId, qs, pager, sortTh, shell, pageHead, empty, periodSelect } from './seller-ui.js';

const stars = (n) => html`<span class="sz-rate" aria-label="${n} из 5">${n} ${I.star}</span>`;
const typeLabel = (o) => (o.deliveryType === 'auto' ? 'Автовыдача' : o.manualMode === 'full_manual' ? 'Ручная' : 'Ручная, автоподтверждение');

// Таймеры заказа: срок ручной выдачи и зачисление денег
function timers(o) {
  const now = Date.now(); const out = [];
  if (o.status === 'paid' && o.deliveryType === 'manual') {
    out.push(o.manualMode === 'full_manual'
      ? (o.slaDue > now ? null : ['Выдача', 'Срок 24 ч прошёл — выдайте и нажмите «Доставлено»'])
      : ['Автоподтверждение', `Заказ отметится доставленным через ${leftTime(o.slaDue - now)}`]);
  }
  const i = out.indexOf(null); if (i >= 0) out.splice(i, 1);
  if (o.status === 'delivered' && o.releaseAt) out.push(['Зачисление', `Деньги поступят на баланс через ${leftTime(o.releaseAt - now)}`]);
  if (o.status === 'completed') out.push(['Деньги', 'Зачислены на баланс']);
  return out;
}

function orderInfo(o, { full = true, withTimers = true } = {}) {
  return html`<dl class="sz-dl">
    <div><dt>Заказ</dt><dd>${copyId(o.id, `№ ${o.number}`)}</dd></div>
    <div><dt>Статус</dt><dd>${pill(o.statusInfo)}</dd></div>
    <div><dt>Товар</dt><dd>${o.slug ? html`<a href="/p/${o.slug}" target="_blank" rel="noopener" data-no-spa>${o.title}</a>` : o.title}</dd></div>
    ${o.options.map((x) => html`<div><dt>${x.param}</dt><dd>${x.value}</dd></div>`)}
    ${Object.entries(o.fields).map(([k, v]) => html`<div><dt>${k}</dt><dd><button type="button" class="sz-id" data-copy="${v}">${v}${I.copy}</button></dd></div>`)}
    <div><dt>Выдача</dt><dd>${typeLabel(o)}</dd></div>
    <div><dt>Уникальный код платежа</dt><dd><button type="button" class="sz-id" data-copy="${payCode(o.id)}" data-tip="Создаётся при оплате, свой для каждого платежа. Подставляется в ссылку выдачи вместо {code}">${payCode(o.id)}${I.copy}</button></dd></div>
    <div><dt>Сумма</dt><dd>${rub(o.amount)}</dd></div>
    <div><dt>Комиссия ${o.feePct ?? FEE_PCT}%</dt><dd>−${rub(o.fee)}</dd></div>
    <div><dt>Ваша выручка</dt><dd><b>${rub(o.net)}</b></dd></div>
    <div><dt>Оплачен</dt><dd>${fmtDT(o.paidAt)}</dd></div>
    ${o.deliveredAt ? html`<div><dt>Доставлен</dt><dd>${fmtDT(o.deliveredAt)}${o.deliverySource === 'system_auto_delivered' ? html`<small>автоматически</small>` : ''}</dd></div>` : ''}
    ${o.completedAt ? html`<div><dt>Завершён</dt><dd>${fmtDT(o.completedAt)}</dd></div>` : ''}
    ${full && o.delivery ? html`<div><dt>Выдано</dt><dd><code class="sz-code">${o.delivery.value}</code></dd></div>` : ''}
  </dl>
  ${withTimers ? timerList(o) : ''}`;
}
const timerList = (o) => timers(o).map(([t, v]) => html`<div class="sz-timer">${I.clock}<span><b>${t}.</b> ${v}</span></div>`);

// Иконка спора (разбор 7, дополнение): Arthur выбирает между «два пузыря» и «весы» — пока на двух заказах разные
const DISP_ICO = {
  chat: raw('<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#24252b" d="M4.5 3h10A2.5 2.5 0 0 1 17 5.5v5a2.5 2.5 0 0 1-2.5 2.5H8l-3 2.6V13h-.5A2.5 2.5 0 0 1 2 10.5v-5A2.5 2.5 0 0 1 4.5 3z"/><path fill="#c9cbd1" d="M5 6.2h7.5v1.3H5zM5 8.7h5v1.3H5z"/><path fill="#ff6a1a" d="M10.5 9.5h9A2.5 2.5 0 0 1 22 12v4.5a2.5 2.5 0 0 1-2.5 2.5H19v2.4L16.2 19h-5.7A2.5 2.5 0 0 1 8 16.5V12a2.5 2.5 0 0 1 2.5-2.5z"/><path fill="#fff" d="M11 12.6h8v1.3h-8zM11 15.1h6v1.3h-6z"/></svg>'),
  scales: raw('<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" class="sz-scales"><path d="M12 6.2V19" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M4.2 6.9 12 5.6l7.8 1.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><circle cx="12" cy="4.2" r="2" fill="currentColor"/><path d="M8.2 20.2h7.6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M4.4 7.4 2.1 12.6M4.4 7.4l2.3 5.2M19.6 7.4l-2.3 5.2M19.6 7.4l2.3 5.2" stroke="currentColor" stroke-width="1" opacity=".55"/><path d="M1.4 12.6h6a3 3 0 0 1-6 0Z" class="sz-pan"/><path d="M16.6 12.6h6a3 3 0 0 1-6 0Z" class="sz-pan"/></svg>'),
};
// разбор 19: спор закрыт — метка «Спор закрыт», блок свёрнут, внутри та же переписка с поддержкой (сутки можно писать, потом только чтение)
function closedDispute(o) {
  const d = o.dispute; const ro = Date.now() > d.writeUntil;
  const lost = d.status === 'buyer';
  return html`<details class="sc-dispute is-closed ${lost ? 'is-lost' : ''}" data-keep="dispute-closed"><summary>${lost ? I.refund : I.check}<b>${d.outcome}</b>${I.chevD}</summary>
    ${ro ? html`<small>Переписка с поддержкой сохранена. Даты — в «Истории заказа».</small>` : ''}
    ${caseBox(`/seller/orders/${o.id}/support-msg`, o.caseMsgs || [], 'seller', 'Покупатель эту переписку не видит', { attach: true, fold: true, lock: { ro, at: d.closedAt, until: d.writeUntil }, open: !ro })}
  </details>`;
}
const dispIco = (kind, cls = '') => html`<span class="sz-disp sz-disp-${kind} ${cls}" data-tip="Заказ в споре" aria-label="Заказ в споре">${DISP_ICO[kind]}</span>`;

// ---------- Заказы ----------
// Имя покупателя в списке чатов: ник, если есть, иначе скрытая почта
const who = (d) => (d.buyer && !d.buyer.startsWith('ID ') ? d.buyer : d.buyerEmail || d.buyer);
export function ordersPage({ user, store, data, params, counts, productList, view }) {
  const base = '/seller/orders';
  const P = { ...params, page: '' };
  const filtered = ['product', 'status', 'review', 'type', 'unread', 'q', 'buyer'].some((k) => params[k]) || (params.period && params.period !== 'all');
  const tabs = [['', 'Все', data.counts.all], ['paid', 'Оплачен', data.counts.paid], ['delivered', 'Доставлен', data.counts.delivered], ['completed', 'Завершён', data.counts.completed], ['dispute', 'В споре', data.counts.dispute]];
  const row = (o) => html`<div class="sz-tr sz-click ${view?.id === o.id ? 'is-sel' : ''}" data-href="/seller/chats/${o.id}">
      <span data-label="Заказ" class="sz-ord-n"><b>${o.isNew ? html`<i class="sz-new-dot" data-tip="Новый заказ: вы его ещё не открывали"></i>` : ''}№ ${o.number}</b><small>${fmtDT(o.created)}</small></span>
      <span class="sz-prod-cell"><a class="sz-prod" href="/seller/chats/${o.id}">${thumb(o.image)}<span><b>${o.title}</b>${o.variant ? html`<small>${o.variant}</small>` : ''}</span></a><a class="sz-qv-btn" href="${qs(base, params, { view: o.id })}" data-tip="Быстрый просмотр" aria-label="Быстрый просмотр">${I.eye}</a></span>
      <span data-label="Покупатель" class="sz-buyer-c"><a class="sz-buyer" href="${qs(base, P, { buyer: o.buyerId, view: '' })}" data-tip="Показать все заказы покупателя">${o.buyerEmail || o.buyer}</a>${o.unread ? html`<a class="sz-unr" href="/seller/chats/${o.id}" data-tip="Непрочитанные сообщения: ${o.unread}" aria-label="Непрочитанные сообщения: ${o.unread}">${o.unread}</a>` : ''}</span>
      <span class="sz-num" data-label="Оплата"><b>${rub(o.amount)}</b></span>
      <span class="sz-num sz-muted" data-label="Комиссия" data-tip="Комиссия площадки ${o.feePct}%">−${rub(o.fee)}</span>
      <span class="sz-num" data-label="К зачислению" data-tip="Оплата минус комиссия: столько придёт на баланс">${rub(o.net)}</span>
      <span data-label="Выдача" class="sz-muted">${o.deliveryType === 'auto' ? 'Авто' : o.deliveryType === 'link' ? 'Ссылка' : 'Ручная'}</span>
      <span data-label="Статус">${pill(o.statusInfo)}</span>
      <span data-label="Отзыв">${o.review ? stars(o.review.rating) : html`<span class="sz-muted">—</span>`}</span>
    </div>`;
  return shell({
    user, store, counts, title: 'Заказы', active: 'orders',
    body: html`
      ${pageHead('Заказы')}
      <form class="sz-filters" method="get" action="${base}">
        <input type="hidden" name="status" value="${params.status || ''}"><input type="hidden" name="sort" value="${params.sort || ''}"><input type="hidden" name="dir" value="${params.dir || ''}">
        <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${params.q || ''}" placeholder="Номер заказа, ID товара, покупатель" data-debounce aria-label="Поиск заказов"></label>
        ${periodSelect(params)}
        <select name="product" data-autosubmit aria-label="Товар"><option value="">Все товары</option>${productList.map((p) => html`<option value="${p.id}" ${params.product === p.id ? 'selected' : ''}>${p.title}</option>`)}</select>
        <details class="sz-dd sz-dd-r"><summary class="sz-btn sz-btn-line ${['review', 'type', 'unread'].some((k) => params[k]) ? 'is-on' : ''}">${I.filter} Ещё фильтры</summary>
          <div class="sz-dd-pop sz-adv">
            <select name="review" data-autosubmit aria-label="Отзыв"><option value="">Любой отзыв</option><option value="none" ${params.review === 'none' ? 'selected' : ''}>Без отзыва</option>${[5, 4, 3, 2, 1].map((n) => html`<option value="${n}" ${params.review === String(n) ? 'selected' : ''}>${'★'.repeat(n)}</option>`)}</select>
            <select name="type" data-autosubmit aria-label="Тип выдачи"><option value="">Любая выдача</option><option value="auto" ${params.type === 'auto' ? 'selected' : ''}>Автоматическая</option><option value="manual" ${params.type === 'manual' ? 'selected' : ''}>Ручная</option></select>
            <select name="unread" data-autosubmit aria-label="Сообщения"><option value="">Все сообщения</option><option value="1" ${params.unread === '1' ? 'selected' : ''}>Есть непрочитанные</option><option value="0" ${params.unread === '0' ? 'selected' : ''}>Всё прочитано</option></select>
          </div></details>
        ${params.buyer ? html`<a class="sz-chip" href="${qs(base, P, { buyer: '' })}" data-tip="Убрать фильтр">Покупатель: ${data.list[0]?.buyerEmail || data.list[0]?.buyer || '—'} ${I.x}</a>` : ''}
        ${filtered ? html`<a class="sz-btn sz-btn-ghost" href="${base}">Сбросить</a>` : ''}
        <input type="hidden" name="buyer" value="${params.buyer || ''}">
      </form>
      <div class="sz-bar"><nav class="sz-tabs">${tabs.map(([k, t, n]) => html`<a href="${qs(base, P, { status: k, view: '' })}" class="${(params.status || '') === k ? 'is-on' : ''}">${t}<i>${n}</i></a>`)}</nav><span class="sz-muted">Результат: ${data.total}</span></div>
      <div class="sz-olay ${view ? 'has-view' : ''}">
        ${data.list.length ? html`<div class="sz-card sz-table sz-t-ord">
            <div class="sz-tr sz-th">${sortTh(base, P, 'date', 'Заказ')}<span>Товар</span><span>Покупатель</span>${sortTh(base, P, 'amount', 'Оплата', 'sz-num')}<span class="sz-num">Комиссия</span><span class="sz-num">К зачислению</span><span>Выдача</span><span>Статус</span>${sortTh(base, P, 'review', 'Отзыв')}</div>
            ${data.list.map(row)}</div>`
          : filtered ? empty(I.search, 'Ничего не найдено', 'Измените фильтры или период.', html`<a class="sz-btn sz-btn-ink" href="${base}">Сбросить фильтры</a>`)
            : empty(I.bag, 'Заказов пока нет', 'Новые заказы появятся здесь сразу после оплаты.')}
        ${view ? html`<aside class="sz-card sz-qv">
            <div class="sz-qv-h"><b>Заказ № ${view.number}</b><a class="sz-ibtn" href="${qs(base, params, { view: '' })}" aria-label="Закрыть" data-tip="Закрыть">${I.x}</a></div>
            <section class="sc-box sc-ord"><div class="sc-ord-top"><span class="sz-muted">${view.buyerEmail || view.buyer}</span>${pill(view.statusInfo)}</div>
              <div class="sc-prod">${thumb(view.image, 'sc-prod-img')}<div><a href="/seller/chats/${view.id}">${view.title}</a><span>${rub(view.amount)}</span></div></div></section>
            ${contentBox(view)}
            ${view.review ? html`<section class="sc-box sc-rev"><div class="sc-rev-h"><span class="sc-stars">${[1, 2, 3, 4, 5].map((n) => html`<i class="${n <= view.review.rating ? 'is-on' : ''}">★</i>`)}</span></div>${view.review.text ? html`<p class="sc-rev-t">${view.review.text}</p>` : ''}</section>` : ''}
            ${historyBox(view)}
            <a class="sz-btn sz-btn-ink sz-wide" href="/seller/chats/${view.id}">${I.chat} Открыть чат</a>
          </aside>` : ''}
      </div>
      ${pager(base, P, data)}`,
  });
}

// ---------- Чаты ----------
const tick = (read) => html`<span class="tick ${read ? 'is-read' : ''}">${raw('<svg viewBox="0 0 18 12" width="18" height="12"><path class="t1" d="M1 6.5l3.2 3.2L11 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path class="t2" d="M7.6 9.2l.5.5L15 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>')}</span>`;
const dayLabel = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' });
export function bubbles(messages, readUpTo, prevDay = '', instrId = 0) {
  let day = prevDay;
  return messages.filter((m) => m.sender !== 'system').map((m) => {
    const d = dayLabel(m.created_at); const sep = d !== day ? html`<div class="sc-day" data-day="${d}"><span>${d}</span></div>` : ''; day = d;
    const me = m.sender === 'seller';
    const ce = chatEdit();
    return html`${sep}<div class="msg ${me ? 'msg-me' : 'msg-them'} ${m.kind === 'deleted' ? 'is-del' : ''}" data-mid="${m.id}" ${ce && me && !m.read_at && m.kind !== 'deleted' ? raw('data-del') : ''} ${ce && me && !m.kind ? raw(`data-edit="${m.created_at}"`) : ''}><div class="msg-b">${m.kind === 'auto' ? html`<span class="sc-auto-tag" data-tip="Отправлено автоматически по вашим настройкам">Автосообщение</span>` : ''}${m.quote ? (m.reply_to ? html`<button type="button" class="sc-quote" data-goto="${m.reply_to}">${m.quote}</button>` : html`<span class="sc-quote">${m.quote}</span>`) : ''}${m.images?.length ? html`<span class="sc-imgs">${m.images.map((src) => chatPhoto(src, html`<a href="${src}" target="_blank" rel="noopener" data-no-spa><img src="${src}" alt="Фото" loading="lazy"></a>`))}</span>` : ''}${m.kind === 'auto' ? formatted(m.body) : m.body}<span class="msg-t">${m.edited_at && m.kind !== 'deleted' ? html`<span class="sc-edited" data-tip="Изменено: ${fmtDT(m.edited_at)}">изменено</span>` : ''}${timeShort(m.created_at)}${me ? tick(m.id <= readUpTo) : ''}</span></div>${instrId && m.id === instrId ? html`<span class="sc-instr-echo" data-tip="Эту кнопку видит покупатель">${I.key || ''} Показать инструкцию</span>` : ''}</div>`;
  });
}
const sysEvents = (messages) => messages.filter((m) => m.sender === 'system');
const RULE = html`<div class="sc-rule">${I.info}<span>Общайтесь только в этом чате. Контакты, ссылки и оплата вне площадки запрещены.</span></div>`;
// Поле ввода: одно для чатов с покупателями и с поддержкой
const composer = (scripts) => html`
      <button type="button" class="sc-down" data-chat-down hidden aria-label="Вниз">${I.down}<span class="sz-n" data-down-n hidden></span></button>
      <div class="sc-scripts" data-scripts hidden>
        <div class="sc-scripts-h"><b>Быстрые ответы</b><small>Ctrl+Shift+1…9</small><a href="/seller/settings?tab=scripts">Настроить</a></div>
        ${scripts.length ? scripts.map((s, i) => html`<button type="button" data-script="${s.body}"><b>${s.title}</b>${i < 9 ? html`<kbd>Ctrl+Shift+${i + 1}</kbd>` : ''}<small>${s.body}</small></button>`) : html`<p class="sz-muted sz-pad">Быстрых ответов пока нет.</p>`}
      </div>
      <form class="sc-form" data-chat-form>
        <div class="sc-attach" data-attach-list hidden></div>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-attach-input>
        <div class="sc-replybar" data-replybar hidden><span><b>Ответ</b><span data-reply-text></span></span><button type="button" class="sz-ibtn" data-reply-x aria-label="Не отвечать">×</button></div>
        <div class="sc-form-in">
          <button type="button" class="sz-ibtn" data-attach-btn aria-label="Прикрепить фото" data-tip="Прикрепить фото">${I.clip}</button>
          <textarea name="body" rows="1" maxlength="2000" placeholder="Сообщение… «/» — быстрые ответы" aria-label="Сообщение"></textarea>
          <button type="submit" class="sc-send" aria-label="Отправить">${I.send}</button>
        </div>
      </form>`;

const EVT_ICON = { chat: 'bubbles', order: 'cart', dispute: 'scales', refund: 'refund', review: 'starC', stock: 'key', finance: 'wallet', credit: 'wallet', product: 'box', support: 'bubbles' };
const EVT_GROUP = { order: 'Продажи', dispute: 'Споры', refund: 'Возвраты', review: 'Отзывы', stock: 'Остатки товаров', product: 'Остатки товаров', finance: 'Финансы', credit: 'Финансы', support: 'Поддержка' };
const evtLink = (e) => (e.order_id ? `/seller/chats/${e.order_id}` : e.kind === 'finance' || e.kind === 'credit' ? '/seller/finance' : e.kind === 'stock' || e.kind === 'product' ? '/seller/products' : '/seller/chats/notifications');
export function eventItems(list, { grouped = false } = {}) {
  if (!list.length) return html`<p class="sz-muted sz-pad">Уведомлений пока нет.</p>`;
  const item = (e) => html`<a class="sz-evt sz-evt-${e.kind} ${e.read_at ? '' : 'is-new'}" href="${evtLink(e)}">
      <span class="sz-evt-i">${I[EVT_ICON[e.kind] || 'bell']}</span><span><b>${String(e.title).replace(/(★+)$/, (m) => `${m.length} ★`)}</b>${e.text ? html`<small>${e.text}</small>` : ''}<time>${fmtDT(e.created_at)}</time></span></a>`;
  if (!grouped) return list.map(item);
  const groups = {};
  list.forEach((e) => { const g = EVT_GROUP[e.kind] || 'Прочее'; (groups[g] ||= []).push(e); });
  return Object.entries(groups).map(([g, items]) => html`<section class="sz-evt-g"><h3>${g}<i>${items.length}</i></h3>${items.map(item)}</section>`);
}

// Общие блоки деталей заказа (чат и быстрый просмотр в «Заказах»)
const sign = (n) => (n < 0 ? `−${rub(-n)}` : `+${rub(n)}`);
function contentBox(o) {
  const deltas = o.options.reduce((n, x) => n + (Number(x.delta) || 0), 0);
  const baseP = Math.round((o.amount - deltas) * 100) / 100;
  const fields = [...Object.entries(o.fields), ...(o.delivery?.value ? [['Выдано', o.delivery.value]] : [])];
  return html`
      <section class="sc-box"><div class="sc-box-h sc-box-h-no">Содержимое заказа ${copyId(o.number, `№ ${o.number}`)}</div>
        <dl class="sc-kv sc-price">
          <div><dt>Цена товара</dt><dd>${rub(baseP)}</dd></div>
          ${o.options.map((x) => html`<div><dt>${x.param}: <b>${x.value}</b></dt><dd class="sc-dlt">${Number(x.delta) ? sign(Number(x.delta)) : x.qty ? '' : `+${rub(0)}`}</dd></div>`)}
          <div class="sc-total"><dt>Оплачено</dt><dd>${rub(o.amount)}</dd></div>
        </dl>
        ${fields.length ? html`<dl class="sc-kv sc-fields">${fields.map(([k, v]) => html`<div><dt>${k}</dt><dd><button type="button" class="sc-val" data-copy="${v}" data-tip="Скопировать"><span>${v}</span>${I.copy}</button></dd></div>`)}</dl>` : ''}
      </section>
`;
}
function historyBox(o, events = []) {
  return html`
      <details class="sc-acc"><summary>${I.clock} История заказа ${I.chevD}</summary>
        <dl class="sz-dl sc-audit">
          <div><dt>Номер</dt><dd>${copyId(o.id, `№ ${o.number}`)}</dd></div>
          <div><dt>Выдача</dt><dd>${typeLabel(o)}</dd></div>
          <div><dt>Оплачен</dt><dd>${fmtDT(o.paidAt)}</dd></div>
          ${o.deliveredAt ? html`<div><dt>Доставлен</dt><dd>${fmtDT(o.deliveredAt)}${o.deliverySource === 'system_auto_delivered' ? html`<small>автоматически</small>` : ''}</dd></div>` : ''}
          ${o.dispute ? html`<div><dt>Спор открыт</dt><dd>${fmtDT(o.dispute.created_at)}</dd></div>` : ''}
          ${o.dispute?.closed ? html`<div><dt>Спор закрыт</dt><dd>${fmtDT(o.dispute.closedAt)}<small>${o.dispute.outcome}</small></dd></div>` : ''}
          ${o.completedAt ? html`<div><dt>Завершён</dt><dd>${fmtDT(o.completedAt)}</dd></div>` : ''}
          <div><dt>Комиссия ${o.feePct ?? FEE_PCT}%</dt><dd>−${rub(o.fee)}</dd></div>
          <div><dt>Ваша выручка</dt><dd><b>${rub(o.net)}</b></dd></div>
        </dl>
        ${events.length ? html`<ol class="sc-tl">${events.map((m) => html`<li><span>${m.body}</span><time>${fmtDT(m.created_at)}</time></li>`)}</ol>` : ''}
      </details>
`;
}
// разбор 03.12: темы обращений — из админки (support-topics.js), у частых тем второй уровень, как в больших площадках
// разбор 03.12: значок поддержки — облачко с хвостиком и вопросом, как на сайте; в кабинете чёрно-белый
// разбор 15: в чатах продавца у поддержки — знак R из логотипа
// разбор 19: знак поддержки — тот же R, что в логотипе сайта (с «ногой»), только в фиолетовых тонах
const SUP_R = raw(`<svg viewBox="0 0 ${LOGO2.markW || 417} ${LOGO2.h}" aria-hidden="true"><path class="lg1" fill-rule="evenodd" d="${LOGO2.orange}"/><path class="lg2" d="${LOGO2.light}"/></svg>`);
const TOPIC_SUB = {
  's-order': ['Покупатель не отвечает', 'Покупатель просит возврат', 'Срок автоподтверждения заказа'],
  's-dispute': ['Покупатель открыл спор', 'Нужна помощь с решением'],
  's-goods': ['Товар не проходит проверку', 'Выдача и склад ключей', 'Товар не в той категории'],
  's-review': ['Несправедливый отзыв', 'Отзыв с оскорблениями'],
  's-ads': ['Ставки и места в категориях', 'Списания за рекламу'],
};
const TOPIC_ICO = { 's-order': 'bag', 's-dispute': 'info', 's-goods': 'box', 's-ads': 'bolt', 's-review': 'star', 's-blocked': 'store', 's-category': 'plus', 's-other': 'chat' };
export function chatsPage({ user, store, dialogs, active, counts, params, tags, scripts, buyerTags = [], history = [], events = null, eventsKind = '', eventsUnread = 0, support = null, supportInfo = { unread: 0, last: null }, flash: f = null }) {
  // разбор 10: иконка спора — весы на аватарке, там же маячок «поддержка написала»
  const o = active?.order;
  const base = '/seller/chats';
  const filtered = ['unread', 'status'].some((k) => params[k]) || (params.period && params.period !== 'all');
  const tagMap = Object.fromEntries(tags.map((t) => [t.id, t]));
  const list = html`<aside class="sc-list">
    <form class="sc-filters" method="get" action="${base}${o ? `/${o.id}` : events ? '/notifications' : support ? '/support' : ''}">
      <label class="sz-search-in">${I.search}<input type="search" placeholder="Поиск по чатам" data-dlg-search aria-label="Поиск по чатам"></label>
      <div class="sc-frow">
        <div class="sz-seg sz-seg-sm"><a href="${qs(base, { ...params, unread: '' })}" class="${params.unread ? '' : 'is-on'}">Все</a><a href="${qs(base, { ...params, unread: '1' })}" class="${params.unread ? 'is-on' : ''}">Непрочитанные</a></div>
        <details class="sz-dd sz-dd-r"><summary class="sz-ibtn ${filtered ? 'is-on' : ''}" aria-label="Фильтры">${I.filter}</summary>
          <div class="sz-dd-pop sz-adv">
            <input type="hidden" name="unread" value="${params.unread || ''}">
            <label class="sz-field"><span>Статус заказа</span><select name="status"><option value="">Любой</option>${Object.entries(OSTATUS).map(([k, s]) => html`<option value="${k}" ${params.status === k ? 'selected' : ''}>${s.label}</option>`)}</select></label>
            <label class="sz-field"><span>Период</span>${periodSelect(params)}</label>
            <label class="sz-field"><span>Сортировка</span><select name="sort"><option value="">Сначала новые</option><option value="old" ${params.sort === 'old' ? 'selected' : ''}>Сначала старые</option></select></label>
            <div class="sz-form-foot"><a class="sz-btn sz-btn-ghost" href="${base}">Сбросить</a><button class="sz-btn sz-btn-ink" type="submit">Применить</button></div>
          </div></details>
      </div>
    </form>
    <div class="sc-items">
      <a class="sc-dlg sc-pin ${support ? 'is-on' : ''} ${supportInfo.unread ? 'is-unread' : ''}" href="${base}/support"><span class="sc-ava sc-ava-sys sc-ava-r">${SUP_R}</span>
        <span class="sc-dlg-m"><span class="sc-dlg-top"><b>Поддержка ${config.brand}</b>${supportInfo.last ? html`<time>${timeShort(supportInfo.last.created_at)}</time>` : ''}</span>
          <span class="sc-last-row"><span class="sc-last">${supportInfo.last ? html`${supportInfo.last.sender === 'seller' ? 'Вы: ' : ''}${supportInfo.last.body || 'Фото'}` : 'Заказы, споры, товары, реклама'}</span>${supportInfo.unread ? html`<span class="sz-n">${supportInfo.unread}</span>` : ''}</span></span></a>
      ${dialogs.length ? dialogs.map((d) => html`<a class="sc-dlg ${o && o.id === d.id ? 'is-on' : ''} ${d.unread ? 'is-unread' : ''}" href="${base}/${d.id}" data-dlg-text="${`${d.title} ${d.buyer} ${d.buyerEmail || ''} ${d.number}`.toLowerCase()}">
          <span class="sc-ava-box"><span class="sc-ava">${who(d).slice(0, 1).toUpperCase()}</span>${d.inDispute || d.caseNew || d.dispClosed ? html`<span class="sc-ava-disp ${d.caseNew ? 'has-new' : ''} ${!d.inDispute && d.dispClosed ? 'is-closed' : ''}" data-tip="${!d.inDispute && d.dispClosed ? (d.caseNew ? 'Спор закрыт · поддержка написала' : 'Спор закрыт') : d.caseNew ? 'Заказ в споре · поддержка написала' : 'Заказ в споре'}" aria-label="${!d.inDispute && d.dispClosed ? 'Спор закрыт' : 'Заказ в споре'}">${DISP_ICO.scales}</span>` : ''}</span>
          <span class="sc-dlg-m"><span class="sc-dlg-top"><b>${who(d)}</b><time>${timeShort(d.last?.created_at || d.created)}</time></span>
            <span class="sc-last-row"><span class="sc-last">${d.last ? html`${d.last.sender === 'seller' ? 'Вы: ' : ''}${(d.last.kind === 'auto' ? plainText(d.last.body) : d.last.body) || 'Фото'}` : `Заказ № ${d.number}`}</span>${d.unread ? html`<span class="sz-n">${d.unread}</span>` : ''}</span></span>
        </a>`) : html`<p class="sz-muted sz-pad">${filtered ? 'По фильтрам ничего нет.' : 'Здесь появятся чаты с покупателями — по одному на заказ.'}</p>`}
    </div>
  </aside>`;

  let center; let side = '';
  if (events) {
    center = html`<section class="sc-conv"><header class="sc-head"><a class="sz-ibtn sc-back" href="${base}" aria-label="Все чаты">${I.back}</a><span class="sc-ava sc-ava-sys">${I.bell}</span><div class="sc-head-t"><b>Уведомления</b><span>Только чтение</span></div></header>
      <nav class="sz-evt-f">${[['', 'Все'], ['order', 'Продажи'], ['dispute', 'Споры'], ['refund', 'Возвраты'], ['review', 'Отзывы'], ['stock', 'Товары'], ['finance', 'Финансы'], ['support', 'Поддержка']].map(([k, l]) => html`<a href="${base}/notifications${k ? `?kind=${k}` : ''}" class="${eventsKind === k ? 'is-on' : ''}">${l}</a>`)}<a class="sz-evt-set" href="/seller/settings#notify" data-tip="Какие уведомления показывать">${I.gear}</a></nav>
      <div class="sc-body sc-events">${eventItems(events, { grouped: !eventsKind })}</div></section>`;
  } else if (support) {
    center = html`<section class="sc-conv" data-sl-chat="support" data-api="/seller/api/support" data-read="${support.readUpTo}" data-ph="${JSON.stringify({ store_name: store.name })}">
      <header class="sc-head">
        <a class="sz-ibtn sc-back" href="${base}" aria-label="Все чаты">${I.back}</a>
        <span class="sc-ava sc-ava-sys sc-ava-r">${SUP_R}</span>
        <div class="sc-head-t"><b>Поддержка ${config.brand}</b><span>Служба поддержки площадки</span></div>
        <button type="button" class="sz-ibtn" data-chat-find aria-label="Поиск в чате">${I.search}</button>
      </header>
      <div class="sc-find" data-find-bar hidden><input type="search" placeholder="Найти в переписке" data-find-input aria-label="Найти в переписке"><span data-find-n></span><button type="button" class="sz-ibtn" data-find-prev aria-label="Предыдущее">${I.chevL}</button><button type="button" class="sz-ibtn" data-find-next aria-label="Следующее">${I.chevR}</button></div>
      <div class="sc-body" data-chat-body>${bubbles(support.messages, support.readUpTo)}</div>
      <div class="sc-topics" data-topics aria-label="Тема обращения">
        <div class="sc-tp-h"><span data-tp-title>Выберите тему, так обращение попадёт к нужному сотруднику</span><button type="button" class="sc-tp-back" data-tp-back hidden>${I.chevL}Все темы</button></div>
        <div class="sc-tp-grid" data-tp-grid>${supportTopics('seller').map((t) => html`<button type="button" class="sc-tp" data-tp="${t.label}" data-tp-id="${t.id}" data-text="${t.text}" data-sub="${JSON.stringify(TOPIC_SUB[t.id] || [])}">${I[TOPIC_ICO[t.id] || 'chat']}<span>${t.label}</span></button>`)}</div>
        <div class="sc-tp-sub" data-tp-sub hidden></div>
      </div>
      ${composer(scripts)}
    </section>`;
    // разбор 21:54: чат поддержки — справа карточка «О поддержке», темы и полезные ссылки (полноценный бот — MVP 3)
    side = html`<aside class="sc-side sc-sup" data-sc-panel aria-label="О поддержке">
      <div class="sc-side-h"><b>О поддержке</b></div>
      <div class="sc-sup-top">
        <section class="sc-sup-card"><h3>С чем поможем</h3>
          <ul class="sc-sup-list">
            <li><b>Заказы и споры</b><span>Покупатель не отвечает, просит возврат, открыл спор</span></li>
            <li><b>Товары</b><span>Модерация, категория, выдача ключей</span></li>
            <li><b>Отзывы</b><span>Несправедливый отзыв или оскорбления</span></li>
            <li><b>Реклама</b><span>Ставки, места в категориях, списания</span></li>
          </ul>
          <p class="sc-sup-tip">Укажите номер заказа и опишите, что произошло. Так мы быстрее разберёмся и поможем.</p>
        </section>
      </div>
      <section class="sc-sup-card"><h3>Полезное</h3>
        <a class="sc-sup-link" href="/docs/rules" target="_blank" rel="noopener" data-no-spa>Правила площадки ${I.ext}</a>
        <a class="sc-sup-link" href="/docs/seller-rules" target="_blank" rel="noopener" data-no-spa>Правила для продавцов ${I.ext}</a>
        <button type="button" class="sc-sup-link" data-bug-open>Сообщить об ошибке ${I.flag}</button>
      </section>
    </aside>`;
  } else if (o) {
    const placeholders = { buyer_nick: o.buyer, order_id: `№ ${o.number}`, product_title: o.title, store_name: store.name };
    center = html`<section class="sc-conv" data-sl-chat="${o.id}" data-api="/seller/api/messages/${o.id}" data-read="${active.readUpTo}" data-ph="${JSON.stringify(placeholders)}">
      <header class="sc-head">
        <a class="sz-ibtn sc-back" href="${base}" aria-label="Все чаты">${I.back}</a>
        ${thumb(o.image, 'sc-ava')}
        <div class="sc-head-t"><b>${o.buyerEmail || o.buyer}</b><span>${o.title}</span></div>
        <button type="button" class="sz-ibtn" data-chat-find aria-label="Поиск в чате">${I.search}</button>
        <button type="button" class="sz-btn sz-btn-line sc-side-btn" data-sc-side aria-label="Детали заказа">${I.info}<span>Детали заказа</span></button>
      </header>
      <div class="sc-find" data-find-bar hidden><input type="search" placeholder="Найти в переписке" data-find-input aria-label="Найти в переписке"><span data-find-n></span><button type="button" class="sz-ibtn" data-find-prev aria-label="Предыдущее">${I.chevL}</button><button type="button" class="sz-ibtn" data-find-next aria-label="Следующее">${I.chevR}</button></div>
      <div class="sc-body" data-chat-body>${RULE}${bubbles(active.messages, active.readUpTo, '', o?.instruction ? active.messages.find((m) => m.sender === 'seller')?.id : 0)}</div>
      ${composer(scripts)}
    </section>`;
    const manual = o.deliveryType === 'manual';
    const done = ['delivered', 'completed'].includes(o.status) || Boolean(o.deliveredAt); // и в споре/возврате остаётся видно, что заказ доставлен
    const sw = (on, attrs = '') => html`<span class="sc-sw ${on ? 'is-on' : ''}" ${raw(attrs)}><span class="sc-sw-k"></span><span class="sc-sw-t">Доставлено</span></span>`;
    const deliveredCtl = done ? html`<span class="sc-swrap" title="${manual ? 'Заказ отмечен доставленным' : 'Товар выдан автоматически сразу после оплаты'}">${sw(true)}</span>`
      : manual && o.status === 'paid' && o.manualMode === 'full_manual' ? html`<form method="post" action="/seller/orders/${o.id}/delivered" class="sc-swrap" data-confirm="Подтвердить, что заказ выполнен? После этого начнётся отсчёт 48 часов до зачисления денег."><button type="submit" class="sc-sw" role="switch" aria-checked="false" title="Отметить заказ доставленным"><span class="sc-sw-k"></span><span class="sc-sw-t">Доставлено</span></button></form>`
      : manual && o.status === 'paid' ? html`<span class="sc-swrap is-off" title="Режим автоподтверждения: заказ отметится доставленным сам через 24 часа после оплаты">${sw(false)}</span>` : '';
    const sla = o.status === 'paid' && manual ? timers(o).filter(([t]) => t !== 'Зачисление' && t !== 'Деньги') : [];
    const longIns = (o.instruction || '').length > 140;
    const events = sysEvents(active.messages);
    side = html`<aside class="sc-side" data-sc-panel aria-label="Детали заказа">
      <div class="sc-side-h"><b>Детали заказа</b><span class="sc-side-acts"><details class="sz-menu" data-menu><summary class="sz-ibtn" aria-label="Действия с заказом" data-tip="Действия с заказом">${I.dots}</summary><div class="sz-menu-pop sc-acts-pop">
        ${['paid', 'delivered', 'completed', 'dispute'].includes(o.status) && o.refundAmount == null ? html`<button type="button" data-modal-open="refund">${I.refund}Возврат средств</button>` : ''}
        <button type="button" data-sc-reset>${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>')}Вид по умолчанию</button></div></details>
        ${['paid', 'delivered', 'completed', 'dispute'].includes(o.status) && o.refundAmount == null ? html`<template data-modal-tpl="refund"><form class="sz-form sz-refund" method="post" action="/seller/orders/${o.id}/refund">
          <h2 class="sz-h2">Возврат средств</h2>
          <div class="sz-refund-sum"><span>Заказ № ${o.number}</span><b>${rub(o.amount)}</b></div>
          <div class="sz-refund-kind sz-seg" role="radiogroup" aria-label="Сколько вернуть"><label><input type="radio" name="rk" value="full" checked data-refund-full><span>Всю сумму</span></label><label><input type="radio" name="rk" value="part"><span>Часть</span></label></div>
          <label class="sz-field sz-refund-amt"><span>Сумма возврата</span><span class="sz-money"><input name="amount" inputmode="decimal" value="${o.amount}" data-max="${o.amount}" aria-label="Сумма возврата"><i>₽</i></span><small class="sz-muted">Не больше ${rub(o.amount)}</small></label>
          <label class="sz-field"><span>Причина</span><select name="why"><option value="mistake">Ошибка в товаре или описании</option><option value="out">Не могу выполнить заказ</option><option value="buyer">По просьбе покупателя</option><option value="other">Другое</option></select></label>
          <label class="sz-field"><span>Комментарий для покупателя</span><textarea name="reason" rows="3" maxlength="300" placeholder="Необязательно"></textarea></label>
          <p class="sz-muted sz-refund-note">Сумма сразу спишется с вашего баланса и вернётся покупателю тем же способом, которым он платил. Отменить возврат нельзя.</p>
          <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn sz-btn-ink" type="submit">Оформить возврат</button></div>
        </form></template>` : ''}<button type="button" class="sz-ibtn" data-sc-side aria-label="Закрыть детали заказа" data-tip="Закрыть">${I.x}</button></span></div>
      <section class="sc-box sc-ord">
        <div class="sc-ord-top">${deliveredCtl || html`<span></span>`}${pill(o.dispute?.closed ? { label: 'Заказ завершён', tone: 'green' } : o.dispute && ['paid', 'delivered'].includes(o.status) ? { label: 'В споре', tone: 'red' } : o.statusInfo)}</div>
        <div class="sc-prod">${thumb(o.image, 'sc-prod-img')}<div><a href="${o.slug ? `/p/${o.slug}` : '#'}" target="_blank" rel="noopener" data-no-spa>${o.title}</a><span>${rub(o.amount)}</span></div></div>
        ${sla.map(([t, v]) => html`<div class="sc-sla">${I.clock}<span>${v}</span></div>`)}
        ${o.dispute?.closed ? closedDispute(o) : o.dispute ? html`<details class="sc-dispute ${o.dispute.kind === 'refund' ? 'is-refund' : ''}" data-keep="dispute"><summary>${o.dispute.kind === 'refund' ? I.info : dispIco('scales')}<b>${o.dispute.kind === 'refund' ? 'Покупатель просит вернуть деньги' : 'Покупатель открыл спор'}</b>${I.chevD}</summary><small>${o.status === 'dispute' ? 'Напишите покупателю в чате и узнайте, что случилось. Помогите решить вопрос или оформите возврат в меню «…». Если не договоритесь, подключится поддержка.' : `Спор открыт ${fmtDT(o.dispute.created_at)}`}</small></details>` : ''}
        ${o.dispute && !o.dispute.closed ? caseBox(`/seller/orders/${o.id}/support-msg`, o.caseMsgs || [], 'seller', 'Покупатель эту переписку не видит', { attach: true, fold: true }) : ''}
        ${o.refundAmount != null ? html`<div class="sc-sla">${I.refund}<span>Оформлен возврат ${rub(o.refundAmount)}${o.refundAmount < o.amount ? ` из ${rub(o.amount)}` : ''}</span></div>` : ''}
      </section>
      ${o.review ? html`<section class="sc-box sc-rev sc-rev-top">
          <div class="sc-rev-h"><span class="sc-rev-cap">Отзыв покупателя</span><span class="sc-stars" aria-label="Оценка ${o.review.rating} из 5">${[1, 2, 3, 4, 5].map((n) => html`<i class="${n <= o.review.rating ? 'is-on' : ''}">★</i>`)}</span></div>
          ${o.review.text ? html`<div class="sc-rev-txt" data-rev-clamp><p class="sc-rev-t">${o.review.text}</p><button type="button" class="sc-rev-more" data-rev-more hidden>Показать полностью</button></div>` : html`<p class="sc-rev-t sz-muted">Без текста</p>`}
          ${o.review.seller_reply ? html`<div class="sc-reply"><small>Ваш ответ${o.review.seller_reply_edits ? ' · изменён' : ''}</small><p>${o.review.seller_reply}</p></div>` : ''}
          <div class="sc-rev-f"><time>${fmtDT(o.review.created_at)}</time>${!o.review.seller_reply ? html`<button type="button" class="sc-rev-btn" data-modal-open="reply">Ответить</button>` : o.review.seller_reply_edits < REPLY_EDITS ? html`<button type="button" class="sc-rev-btn" data-modal-open="reply">Изменить ответ</button>` : ''}</div>
          ${!o.review.seller_reply || o.review.seller_reply_edits < REPLY_EDITS ? html`<template data-modal-tpl="reply"><form class="sz-form sc-reply-form" method="post" action="/seller/orders/${o.id}/reply">
            <h2 class="sz-h2">${o.review.seller_reply ? 'Изменить ответ' : 'Ответ на отзыв'}</h2>
            <div class="sc-rq"><div class="sc-rq-h"><span class="sc-stars" aria-label="Оценка ${o.review.rating} из 5">${[1, 2, 3, 4, 5].map((n) => html`<i class="${n <= o.review.rating ? 'is-on' : ''}">★</i>`)}</span><small>Отзыв покупателя · ${fmtDT(o.review.created_at)}</small></div>
              ${o.review.text ? html`<div class="sc-rev-txt" data-rev-clamp><p class="sc-rev-t">${o.review.text}</p><button type="button" class="sc-rev-more" data-rev-more hidden>Показать полностью</button></div>` : html`<p class="sz-muted">Покупатель поставил оценку без текста</p>`}</div>
            <label class="sz-field"><span>Ответ увидят все покупатели</span><textarea name="text" rows="5" maxlength="500" data-count="500" required placeholder="Спасибо за отзыв!">${o.review.seller_reply || ''}</textarea></label>
            <p class="sz-muted">${o.review.seller_reply ? 'Это последнее изменение: после него ответ поменять уже нельзя.' : 'Если ошибётесь в ответе, исправить его можно будет всего 1 раз.'}</p>
            <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button class="sz-btn sz-btn-ink" type="submit">Сохранить</button></div>
          </form></template>` : ''}
          ${canDeleteReview(o) ? html`<form method="post" action="/seller/orders/${o.id}/review/delete" class="sc-rev-del" data-confirm="Удалить отзыв? Он пропадёт со страницы товара. Вернуть нельзя."><button type="submit" class="sz-link">Удалить отзыв</button><small class="sz-muted">по заказу возвращена вся сумма</small></form>` : ''}</section>` : ''}
      <details class="sc-acc" data-keep="buyer-orders"><summary>${I.bag} Заказы покупателя <i class="sc-acc-n" data-tip="Сколько всего заказов у этого покупателя в вашем магазине">всего ${history.length || 1}</i> ${I.chevD}</summary>
        <div class="sc-hist">${(history.length ? history : [o]).map((h) => html`<a href="${base}/${h.id}" class="${h.id === o.id ? 'is-on' : ''}"><span><b>${h.title}</b><small>${fmtDT(h.paidAt || h.created)}</small></span>${pill(h.statusInfo)}</a>`)}</div></details>
      ${contentBox(o)}
      ${o.instruction ? html`<details class="sc-acc"><summary>${I.msg} Инструкция покупателю ${I.chevD}</summary><div class="sc-clamp ${longIns ? 'is-long' : ''}"><p class="sc-ins">${o.instruction}</p>${longIns ? html`<button type="button" class="sc-more" data-clamp>Показать полностью</button>` : ''}</div></details>` : ''}
      ${historyBox(o, events)}
    </aside>`;
  } else {
    center = html`<section class="sc-conv sc-placeholder"><div class="sc-empty">${I.chat}<b>Выберите чат</b><span>Слева — переписки по каждому заказу. Уведомления — в колокольчике сверху.</span></div></section>`;
  }
  return shell({
    user, store, counts, title: 'Чаты', active: 'chats', bare: true,
    body: html`<div class="sc ${o || events || support ? 'has-active' : ''} ${o || support ? 'has-side' : ''} ${o?.dispute ? 'is-disp' : ''}" data-sc>${list}${center}${side}<span class="sz-rz" data-rz="list" aria-hidden="true"></span><span class="sz-rz" data-rz="side" aria-hidden="true"></span></div>${f ? html`<span hidden data-toast-msg="${f.text}" data-toast-ok="${f.ok ? '1' : ''}"></span>` : ''}`,
  });
}
