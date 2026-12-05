// Разбор 18: общие куски рекламы для админки — окна «Остановить»/«Вернуть» с выбором дней, ссылка на категорию,
// блок «Реклама» в карточке товара и магазина (что идёт, что запланировано, история, ручной вес).
import { html } from '../html.js';
import * as ADS from '../seller-ads.js';
import { I, rub, modalTpl, tip, reasonField } from './ui.js';

// Разбор 22: конкретные причины с пунктом правил — продавец сразу видит, что исправить
// Разбор 25: по порядку пунктов правил (2.1, 2.2 … 5.1), просьба продавца — последней
const STOP_PRESETS = ['Описание не соответствует товару (п. 2.1 Правил для продавцов)', 'Товар стоит не в своей категории (п. 2.2 Правил для продавцов)', 'Цена или условия вводят в заблуждение (п. 2.3 Правил для продавцов)', 'Картинка нарушает правила (п. 2.4 Правил для продавцов)', 'Контакты или ссылки на сторонние сайты (п. 4.1 Правил для продавцов)', 'Много жалоб покупателей на товар (п. 5.1 Правил для продавцов)', 'Реклама остановлена по вашей просьбе'];
export const ddmm = (k) => k.split('-').reverse().slice(0, 2).join('.');
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const wd = (k) => WD[new Date(`${k}T12:00:00Z`).getUTCDay()];
// Категория — ссылка на витрину (новая вкладка), чтобы посмотреть, как стоит товар
export const catA = (x) => (x.cslug ? html`<a href="/c/${x.cslug}" target="_blank" rel="noopener" data-no-spa data-tip="Открыть категорию на сайте">${x.cat}</a>` : x.cat || '—');
const ST = { running: ['Идёт сегодня', 'green'], paid: ['Запланирован', 'blue'], done: ['Прошёл', 'gray'], stopped: ['Остановлен', 'orange'] };
export const dayPill = (st) => html`<span class="ad-st ad-st-${st}">${(ST[st] || ['—'])[0]}</span>`;

// Окно с выбором дней. kind: 'stop' (идущий сегодня + запланированные) или 'resume' (остановленные).
export function daysModal(kind, x, name, backTo) {
  const today = ADS.dayKey();
  const days = [...ADS.adminDaysOf(x.product_id, x.ctx, kind === 'stop' ? ['paid', 'running'] : ['stopped']).reduce((m, d) => { const o = m.get(d.day); if (o) o.bid += d.bid; else m.set(d.day, { ...d }); return m; }, new Map()).values()]; // несколько ставок на один день — одной строкой
  if (!days.length) return '';
  const bal = kind === 'resume' ? ADS.storeBalance(x.store_id) : null;
  const sum = days.reduce((n, d) => n + d.bid, 0);
  const hasToday = days.some((d) => d.day === today);
  const row = (d) => { const isT = d.day === today; const note = kind === 'stop' ? (isT ? 'уже списано — вернём продавцу' : 'ещё не списано — просто отменится') : isT ? 'спишем с баланса продавца, реклама сразу пойдёт' : 'встанет в очередь, спишется в 00:00 этого дня';
    return html`<label class="ad-dp-row ${isT ? 'is-today' : ''}"><input type="checkbox" name="days" value="${d.day}" checked><span><b>${isT ? 'Сегодня' : wd(d.day)}, ${ddmm(d.day)}</b><small>${note}</small></span><em>${rub(d.bid)}</em></label>`; };
  const inner = html`<p class="ad-dp-what"><b>${x.title || 'Товар'}</b> · ${x.store || ''} · ${x.cat || ''}</p>
    <div class="ad-dp-q"><span class="sz-muted">Какие дни ${kind === 'stop' ? 'остановить' : 'вернуть'}:</span><button type="button" data-dp="all">Все (${days.length})</button>${hasToday ? html`<button type="button" data-dp="today">Только сегодня</button><button type="button" data-dp="future">Кроме сегодня</button>` : ''}<button type="button" data-dp="none">Снять все</button></div>
    <div class="ad-dp" data-dp-list>${days.map(row)}</div>
    <p class="ad-dp-sum" data-dp-sum data-sym="${rub(0).replace(/[\d\s,.]/g, '')}">Выбрано дней: <b data-dp-n>${days.length}</b> на <b data-dp-s>${rub(sum)}</b></p>
    <p class="sz-muted ad-dp-note">${kind === 'stop' ? 'Выбранные дни уйдут во вкладку «Остановленные», оттуда их можно вернуть. Продавец увидит причину.' : html`На балансе продавца сейчас ${rub(bal)}. Если на сегодняшний день не хватит денег, он не вернётся, остальные дни вернутся.`}</p>
    <input type="hidden" name="product" value="${x.product_id}"><input type="hidden" name="ctx" value="${x.ctx}"><input type="hidden" name="back" value="${backTo}">
    ${kind === 'stop' ? reasonField('', STOP_PRESETS, 'Остановлено поддержкой. Подробности — в чате с поддержкой.', { split: true }) : ''}`;
  return modalTpl(name, kind === 'stop' ? 'Остановить рекламу' : 'Вернуть рекламу', inner, kind === 'stop' ? '/admin/ads/stop' : '/admin/ads/resume', kind === 'stop' ? 'Остановить выбранные дни' : 'Вернуть выбранные дни', kind === 'stop' ? 'sz-btn-ink ad-btn-danger' : 'sz-btn-ink');
}

// Блок «Реклама» в карточке товара (productId) или магазина (storeId)
export function adsCard({ productId, storeId, backTo, boost = null, csrf = '' }) {
  const today = ADS.dayKey();
  const rows = ADS.adminHistory({ productId, storeId });
  const fut = rows.filter((d) => d.day >= today && ['paid', 'running'].includes(d.status));
  const stopped = rows.filter((d) => d.day >= today && d.status === 'stopped');
  const past = rows.filter((d) => d.day < today && d.status === 'done');
  const spent30 = past.filter((d) => d.day >= ADS.addDays(today, -30)).reduce((n, d) => n + d.bid - (d.refunded || 0), 0);
  const todayBid = fut.filter((d) => d.day === today).reduce((n, d) => n + d.bid, 0);
  const planned = fut.filter((d) => d.day > today); const last = planned.length ? planned.map((d) => d.day).sort().pop() : null;
  const lines = [...new Map(fut.concat(stopped).map((d) => [`${d.product_id}|${d.ctx}`, d])).values()].map((g) => {
    const mine = (st) => rows.filter((d) => d.product_id === g.product_id && d.ctx === g.ctx && d.day >= today && st.includes(d.status));
    const run = mine(['running']); const plan = mine(['paid']).filter((d) => d.day > today); const stp = mine(['stopped']);
    return { ...g, run: run.reduce((n, d) => n + d.bid, 0), plan, planSum: plan.reduce((n, d) => n + d.bid, 0), stp };
  }).sort((x, y) => y.run - x.run || y.planSum - x.planSum);
  // разбор 20: дни — группами: заголовок дня (дата, сколько ставок, сумма), под ним ставки этого дня
  const t = (d) => html`<div class="sz-tr">${storeId ? html`<a href="/admin/products/s/${d.product_id}#ads">${d.title || 'Товар'}</a>` : ''}<span>${catA(d)}</span><span>${dayPill(d.status)}</span><span class="ad-c">${d.place || '—'}</span><b>${rub(d.bid)}</b></div>`;
  const byDay = (list) => { const m = new Map(); list.forEach((d) => { if (!m.has(d.day)) m.set(d.day, []); m.get(d.day).push(d); }); return [...m.entries()].map(([day, ds]) => html`<div class="ad-dayh ${day === today ? 'is-today' : ''}"><b>${day === today ? 'Сегодня' : day === ADS.addDays(today, 1) ? 'Завтра' : wd(day)}, ${ddmm(day)}</b><span>${ds.length} ${ds.length === 1 ? 'ставка' : ds.length < 5 ? 'ставки' : 'ставок'}</span><b>${rub(ds.reduce((n, d) => n + d.bid, 0))}</b></div>${ds.map(t)}`); };
  const head = html`<div class="sz-tr sz-th">${storeId ? html`<span>Товар</span>` : ''}<span>Где</span><span>Статус</span><span class="ad-c">Место</span><span>Ставка</span></div>`;
  const cls = `sz-table ad-tbl ad-t-acard ${storeId ? 'is-store' : ''}`;
  return html`<section class="sz-card ad-acard" id="ads"><div class="ad-sec-h"><h2 class="sz-h2">Реклама</h2><a class="sz-btn sz-btn-ghost" href="/admin/ads?tab=now&st=all">Вся реклама площадки ${I.chevR || ''}</a></div>
    <div class="ad-acard-k"><span><small>Сегодня</small><b>${todayBid ? rub(todayBid) : '—'}</b></span><span><small>Запланировано вперёд</small><b>${planned.length ? `${new Set(planned.map((d) => d.day)).size} дн. · ${rub(planned.reduce((n, d) => n + d.bid, 0))}` : '—'}</b>${last ? html`<em>до ${ddmm(last)}</em>` : ''}</span><span><small>Потрачено за 30 дней</small><b>${rub(Math.round(spent30))}</b></span><span><small>Остановлено поддержкой</small><b>${stopped.length ? `${stopped.length} дн.` : '—'}</b></span></div>
    ${lines.length ? html`<div class="sz-table ad-tbl ad-t-alines ${storeId ? 'is-store' : ''}"><div class="sz-tr sz-th">${storeId ? html`<span>Товар</span>` : ''}<span>Где</span><span>Сегодня</span><span>Запланировано вперёд</span><span>Остановлено</span><span></span></div>
      ${lines.map((g, i) => html`<div class="sz-tr">${storeId ? html`<a href="/admin/products/s/${g.product_id}#ads">${g.title || 'Товар'}</a>` : ''}<span>${catA(g)}</span><b>${g.run ? rub(g.run) : html`<span class="sz-muted">не идёт</span>`}</b>
        <span>${g.plan.length ? html`${g.plan.length} дн. до ${ddmm(g.plan.map((d) => d.day).sort().pop())}<small class="ad-sub">${rub(g.planSum)}</small>` : html`<span class="sz-muted">ничего</span>`}</span><span>${g.stp.length ? `${g.stp.length} дн.` : html`<span class="sz-muted">—</span>`}</span>
        <span class="ad-act ad-act2">${g.run || g.plan.length ? html`<button type="button" class="sz-btn sz-btn-ghost ad-danger" data-modal-open="cs-${i}">Остановить…</button>${daysModal('stop', { ...g, store: '' }, `cs-${i}`, backTo)}` : ''}${g.stp.length ? html`<button type="button" class="sz-btn sz-btn-line" data-modal-open="cr-${i}">Вернуть…</button>${daysModal('resume', { ...g, store: '' }, `cr-${i}`, backTo)}` : ''}</span></div>`)}</div>`
      : html`<p class="sz-muted">Сейчас реклама не идёт и ничего не запланировано.</p>`}
    ${fut.length || stopped.length ? html`<details class="ad-acard-past"><summary>Все дни вперёд (${fut.length + stopped.length})</summary><div class="${cls}">${head}${byDay(fut.concat(stopped).sort((a, b) => a.day.localeCompare(b.day) || b.bid - a.bid).slice(0, 300))}</div></details>` : ''}
    ${past.length ? html`<details class="ad-acard-past"><summary>История за 60 дней (${past.length})</summary><div class="${cls}">${head}${byDay(past.slice(0, 300))}</div></details>` : ''}
    ${productId ? html`<form method="post" action="/admin/ads/boost" class="ad-boost">${csrf}<input type="hidden" name="product" value="${productId}"><input type="hidden" name="back" value="${backTo}">
      <div><b>Ручной вес ${tip('Добавочные очки к весу товара в рекламе: 1 ₽ ставки = 1 очко. Работает в категории товара, родительской категории и на главной. 0 — убрать.')}</b><small class="sz-muted">${boost ? `Сейчас +${boost.points} очков${boost.until ? ` до ${ddmm(boost.until)}` : ', без срока'}${boost.reason ? ` · ${boost.reason}` : ''}` : 'Не задан'}</small></div>
      <input name="points" inputmode="decimal" value="${boost?.points || ''}" placeholder="Очков, например 500" aria-label="Очков"><input type="date" name="until" value="${boost?.until || ''}" data-datecal aria-label="До даты"><input name="reason" maxlength="200" placeholder="Причина (необязательно)" aria-label="Причина"><button class="sz-btn sz-btn-line">Сохранить</button></form>` : ''}
  </section>`;
}
