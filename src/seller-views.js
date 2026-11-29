// Экраны кабинета продавца. Общая шапка сайта + левое меню кабинета; переходы без перезагрузки (public/seller.js).
import { html, raw, formatPrice } from './html.js';
import { layout, productCard } from './views.js';
import { config } from './config.js';
import { DELIVERY, PSTATUS, OSTATUS, FEE_PCT, HOLD_MS, PAYOUT_MIN, PAYOUT_METHODS, PAYOUT_STATUS, DEFAULT_INSTRUCTION, DEFAULT_AUTO_MESSAGE, missing, net, asResolved } from './seller.js';

const ico = (d, size = 18) => raw(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
const I = {
  dash: ico('<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>'),
  box: ico('<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
  bag: ico('<path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'),
  chat: ico('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  wallet: ico('<path d="M3 7a2 2 0 0 1 2-2h13v4"/><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M16 13.5h2"/>'),
  store: ico('<path d="M4 9l1.5-5h13L20 9M4 9h16M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5 11v9h14v-9M10 20v-5h4v5"/>'),
  plus: ico('<path d="M12 5v14M5 12h14"/>'),
  search: ico('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  back: ico('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  ext: ico('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 16),
  key: ico('<circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2"/>'),
  x: ico('<path d="M6 6l12 12M18 6L6 18"/>', 16),
  img: ico('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>', 22),
  send: ico('<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>', 20),
  clock: ico('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  check: ico('<path d="M5 12l5 5L20 7"/>'),
  user: ico('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', 16),
  chevD: ico('<path d="M6 9l6 6 6-6"/>', 16),
};
const rub = (n) => formatPrice(n ?? 0, 'RUB').replace(',00', '');
const fmtDT = (t) => { const d = typeof t === 'number' ? t : Date.parse(t); return d ? new Date(d).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }) : ''; };
const timeShort = (ms) => {
  if (!ms) return '';
  const d = new Date(ms); const same = d.toDateString() === new Date().toDateString();
  return d.toLocaleString('ru-RU', { ...(same ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }), timeZone: 'Europe/Moscow' });
};
const pill = (info) => html`<span class="st st-${info.tone}">${info.label}</span>`;
const thumb = (src, cls = 'sl-thumb') => html`<span class="${cls}">${src ? html`<img src="${src}" alt="" loading="lazy">` : I.box}</span>`;
const flash = (f) => (f ? html`<div class="notice ${f.ok ? 'notice-ok' : 'notice-warn'}" role="status">${f.text}</div>` : '');
const leftTime = (ms) => { const h = Math.max(0, Math.ceil(ms / 3_600_000)); return h >= 1 ? `${h} ч` : 'меньше часа'; };

// ---------- Каркас ----------
function shell({ user, categories, store, title, active, body, counts = {} }) {
  const item = (key, href, icon, label, n) => html`<a href="${href}" class="sl-link ${active === key ? 'is-on' : ''}" ${active === key ? raw('aria-current="page"') : ''}>${icon}<span>${label}</span>${n ? html`<span class="sl-n">${n}</span>` : ''}</a>`;
  return layout({
    title, user, categories, noindex: true, quicknav: false, styles: ['/static/seller.css'], scripts: ['/static/seller.js'],
    body: html`<div class="wrap sl" data-sl>
      <aside class="sl-side glass">
        <a class="sl-store" href="/seller"><span class="sl-ava">${store.name.slice(0, 1).toUpperCase()}</span><span><b>${store.name}</b><small>Кабинет продавца</small></span></a>
        <nav class="sl-nav" aria-label="Кабинет продавца">
          ${item('dashboard', '/seller', I.dash, 'Обзор', 0)}
          ${item('products', '/seller/products', I.box, 'Товары', 0)}
          ${item('orders', '/seller/orders', I.bag, 'Заказы', counts.toDeliver)}
          ${item('chats', '/seller/chats', I.chat, 'Чаты', counts.unread)}
          ${item('finance', '/seller/finance', I.wallet, 'Финансы', 0)}
          ${item('settings', '/seller/settings', I.store, 'Магазин', 0)}
        </nav>
        <div class="sl-side-foot">
          <a href="/store/${store.slug}" target="_blank" rel="noopener">${I.ext}<span>Магазин на сайте</span></a>
          <a href="/account/purchases" data-no-spa>${I.user}<span>Мои покупки</span></a>
        </div>
      </aside>
      <section class="sl-main" data-sl-main>${body}</section>
    </div>`,
  });
}

// ---------- «Стать продавцом» ----------
export function becomeSellerPage({ user, categories, error, form = {} }) {
  const steps = [['Магазин', 'Название и пара слов о том, что продаёте.'], ['Товары', 'Добавьте товар и загрузите ключи для автовыдачи.'], ['Деньги', `Через 48 ч после выдачи — на балансе. Вывод от ${PAYOUT_MIN} ₽.`]];
  return layout({
    title: 'Стать продавцом', user, categories, noindex: true, styles: ['/static/seller.css'], scripts: ['/static/seller.js'],
    body: html`<div class="wrap sl-apply">
      <div class="sl-apply-card glass">
        <span class="sl-apply-ico">${I.store}</span>
        <h1>Продавайте на ${config.brand}</h1>
        <p class="muted">Ключи, пополнения, подписки и игровые услуги. Покупатели уже приходят за GTA VI, Steam и PlayStation.</p>
        <ol class="sl-steps">${steps.map(([t, d], i) => html`<li><span>${i + 1}</span><div><b>${t}</b><small>${d}</small></div></li>`)}</ol>
        ${user ? html`<form method="post" action="/seller/apply" class="sl-form" data-no-spa>
            ${error ? html`<div class="notice notice-warn" role="alert">${error}</div>` : ''}
            <label class="sl-field"><span>Название магазина</span><input name="name" required minlength="3" maxlength="40" value="${form.name || ''}" placeholder="Например, Vice Keys" autocomplete="off"></label>
            <label class="sl-field"><span>Что продаёте <em>по желанию</em></span><textarea name="about" rows="2" maxlength="500" placeholder="Ключи GTA VI для PlayStation и Xbox">${form.about || ''}</textarea></label>
            <label class="sl-check"><input type="checkbox" name="agree" value="1" required ${form.agree ? 'checked' : ''}><span>Согласен с <a href="/docs/rules" target="_blank">правилами площадки</a></span></label>
            <button class="acc-btn acc-btn-wide" type="submit">Открыть магазин</button>
          </form>`
          : html`<button type="button" class="acc-btn acc-btn-wide" data-auth-open data-next="/sell">Войти и открыть магазин</button>`}
      </div>
    </div>`,
  });
}

// ---------- Обзор ----------
function spark(days) {
  const max = Math.max(1, ...days.map((d) => d.sum));
  const w = 280; const h = 70; const step = w / (days.length - 1);
  const pts = days.map((d, i) => `${(i * step).toFixed(1)},${(h - (d.sum / max) * (h - 8) - 4).toFixed(1)}`).join(' ');
  return raw(`<svg class="sl-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="0,${h} ${pts} ${w},${h}" class="sl-spark-fill"/><polyline points="${pts}" class="sl-spark-line"/></svg>`);
}
export function dashboardPage({ user, categories, store, d, counts }) {
  const attention = [
    d.toDeliver ? ['/seller/orders?status=paid', I.bag, `Ждут выдачи: ${d.toDeliver}`, 'Выдайте товар, покупатель ждёт'] : null,
    d.unread ? ['/seller/chats', I.chat, `Новые сообщения: ${d.unread}`, 'Ответьте покупателям'] : null,
    d.empty ? ['/seller/products', I.key, `Закончились ключи: ${d.empty}`, 'Пополните склад, иначе товар не купить'] : null,
  ].filter(Boolean);
  return shell({
    user, categories, store, counts, title: 'Кабинет продавца', active: 'dashboard',
    body: html`
      <div class="sl-head"><h1 class="sl-h1">Обзор</h1><a class="acc-btn" href="/seller/products/new">${I.plus} Добавить товар</a></div>
      <div class="sl-stats">
        <div class="sl-stat glass"><small>Продажи за 30 дней</small><b>${rub(d.gmv)}</b><span>${d.sales} шт.</span>${spark(d.days)}</div>
        <div class="sl-stat glass"><small>Доступно к выводу</small><b>${rub(d.balance.available)}</b><a href="/seller/finance">Финансы</a></div>
        <div class="sl-stat glass"><small>Ожидают зачисления</small><b>${rub(d.balance.pending)}</b><span>${d.balance.nextAt ? `ближайшее через ${leftTime(d.balance.nextAt - Date.now())}` : 'через 48 ч после выдачи'}</span></div>
      </div>
      ${attention.length ? html`<div class="sl-card glass"><div class="sl-sub">Требует внимания</div>
        <div class="sl-attn">${attention.map(([href, icon, t, s]) => html`<a href="${href}">${icon}<span><b>${t}</b><small>${s}</small></span></a>`)}</div></div>` : ''}
      ${!d.productsTotal ? html`<div class="sl-card glass sl-empty">${I.box}<b>Добавьте первый товар</b><p class="muted">Название, цена, инструкция и ключи — займёт пару минут.</p><a class="acc-btn acc-btn-ink" href="/seller/products/new">Добавить товар</a></div>`
        : html`<div class="sl-card glass"><div class="sl-sub">Последние заказы <a href="/seller/orders">Все</a></div>
          ${d.recent.length ? orderRows(d.recent) : html`<p class="muted small">Заказов пока нет. Они появятся здесь сразу после оплаты.</p>`}</div>`}`,
  });
}

// ---------- Товары ----------
export function productsPage({ user, categories, store, data, filters, counts, flash: f }) {
  const tabs = [['', 'Все', data.counts.all], ['active', 'В продаже', data.counts.active], ['draft', 'Черновики', data.counts.draft], ['paused', 'Приостановлены', data.counts.paused], ['archived', 'Архив', data.counts.archived]];
  const qs = (st) => { const p = new URLSearchParams(); if (st) p.set('status', st); if (filters.q) p.set('q', filters.q); const s = p.toString(); return s ? `?${s}` : ''; };
  const stock = (p) => (p.delivery_type === 'manual' ? '∞' : p.stock.free ? String(p.stock.free) : html`<span class="sl-out">Нет в наличии</span>`);
  return shell({
    user, categories, store, counts, title: 'Товары', active: 'products',
    body: html`
      <div class="sl-head"><h1 class="sl-h1">Товары</h1><a class="acc-btn" href="/seller/products/new">${I.plus} Добавить товар</a></div>
      ${flash(f)}
      <div class="sl-toolbar">
        <nav class="sl-tabs">${tabs.map(([k, t, n]) => html`<a href="/seller/products${qs(k)}" class="${filters.status === k ? 'is-on' : ''}">${t}${n ? html` <i>${n}</i>` : ''}</a>`)}</nav>
        <form class="acc-search sl-search" action="/seller/products" method="get">${I.search}<input type="search" name="q" value="${filters.q}" placeholder="Поиск по названию или ID" aria-label="Поиск товаров">${filters.status ? html`<input type="hidden" name="status" value="${filters.status}">` : ''}</form>
      </div>
      ${data.list.length ? html`<div class="sl-card glass sl-table">
        <div class="sl-tr sl-th"><span>Товар</span><span>Цена</span><span>Остаток</span><span>Продажи</span><span>Статус</span><span></span></div>
        ${data.list.map((p) => html`<div class="sl-tr">
          <a class="sl-prod" href="/seller/products/${p.id}/edit">${thumb(p.image)}<span><b>${p.title}</b><small>${DELIVERY[p.delivery_type]}${p.variants.length ? ` · ${p.variants.length} вар.` : ''}</small></span></a>
          <span class="sl-num" data-label="Цена">${p.variants.length ? 'от ' : ''}${rub(p.price + Math.min(0, ...p.variants.map((v) => v.delta)))}</span>
          <span class="sl-num" data-label="Остаток">${stock(p)}</span>
          <span class="sl-num" data-label="Продажи">${p.sales}</span>
          <span data-label="Статус">${pill({ label: PSTATUS[p.status], tone: { active: 'green', draft: 'gray', paused: 'blue', archived: 'gray' }[p.status] })}</span>
          <span class="sl-acts">
            ${p.status === 'active' ? html`<a class="sl-icon" href="/p/${p.slug}" target="_blank" rel="noopener" title="Товар на сайте" aria-label="Товар на сайте">${I.ext}</a>` : ''}
            <form method="post" action="/seller/products/${p.id}/status">${p.status === 'active'
              ? html`<input type="hidden" name="status" value="paused"><button class="sl-mini" type="submit">Пауза</button>`
              : p.status === 'archived' ? html`<input type="hidden" name="status" value="draft"><button class="sl-mini" type="submit">Вернуть</button>`
              : html`<input type="hidden" name="status" value="active"><button class="sl-mini" type="submit">В продажу</button>`}</form>
          </span>
        </div>`)}
      </div>` : html`<div class="sl-card glass sl-empty">${I.box}<b>${filters.q || filters.status ? 'Ничего не нашлось' : 'Товаров пока нет'}</b>
        <p class="muted">${filters.q || filters.status ? 'Попробуйте другой запрос или вкладку.' : 'Добавьте товар — он появится на сайте после публикации.'}</p></div>`}`,
  });
}

// Редактор товара: 3 шага на одной странице, переключение без перезагрузки
export function editorPage({ user, categories, store, p, counts, flash: f, cats }) {
  const isNew = !p.id;
  const v = p;
  const type = v.delivery_type || 'auto';
  const variants = v.variants?.length ? v.variants : [];
  const fields = v.fields || [];
  const m = missing({ title: v.title, category_id: v.category_id, description: v.description, price: v.price, instruction: v.instruction, variants });
  const varRow = (x = { name: '', delta: '' }) => html`<div class="sl-row" data-row>
      <input name="v_name" value="${x.name}" placeholder="Например, Deluxe" maxlength="60" aria-label="Название варианта">
      <label class="sl-delta"><span>±</span><input name="v_delta" value="${x.delta === '' ? '' : x.delta}" inputmode="decimal" placeholder="0" aria-label="Доплата к цене, ₽"><span>₽</span></label>
      <button type="button" class="sl-icon" data-row-del aria-label="Удалить">${I.x}</button></div>`;
  const fieldRow = (x = { label: '', required: true }, i = 0) => html`<div class="sl-row" data-row>
      <input name="f_label" value="${x.label}" placeholder="Например, Логин PSN" maxlength="60" aria-label="Что спросить у покупателя">
      <label class="sl-req"><select name="f_req" aria-label="Обязательность"><option value="1" ${x.required ? 'selected' : ''}>Обязательно</option><option value="0" ${x.required ? '' : 'selected'}>По желанию</option></select></label>
      <button type="button" class="sl-icon" data-row-del aria-label="Удалить">${I.x}</button></div>`;
  return shell({
    user, categories, store, counts, title: isNew ? 'Новый товар' : v.title, active: 'products',
    body: html`
      <a class="acc-back" href="/seller/products">${I.back} Товары</a>
      <div class="sl-head"><h1 class="sl-h1">${isNew ? 'Новый товар' : v.title}</h1>${!isNew ? pill({ label: PSTATUS[v.status], tone: v.status === 'active' ? 'green' : 'gray' }) : ''}</div>
      ${flash(f)}
      <form method="post" action="${isNew ? '/seller/products/new' : `/seller/products/${v.id}/edit`}" class="sl-editor" data-editor data-fee="${FEE_PCT}">
        <div class="sl-ed-main">
          <nav class="sl-steps-nav" role="tablist">
            ${['Основное', 'Цена и варианты', 'Выдача'].map((t, i) => html`<button type="button" role="tab" class="${i ? '' : 'is-on'}" data-step-btn="${i}"><span>${i + 1}</span>${t}</button>`)}
          </nav>

          <section class="sl-card glass sl-step" data-step="0">
            <div class="sl-img-row">
              <label class="sl-img" data-img>${v.image ? html`<img src="${v.image}" alt="">` : html`${I.img}<small>Обложка</small>`}
                <input type="file" accept="image/png,image/jpeg,image/webp" data-img-input aria-label="Загрузить обложку"></label>
              <input type="hidden" name="image_data" data-img-data>
              <div class="sl-grow">
                <label class="sl-field"><span>Название</span><input name="title" value="${v.title || ''}" maxlength="100" placeholder="GTA VI ключ PlayStation 5, Турция" data-watch="title" required></label>
                <label class="sl-field"><span>Раздел</span><select name="category_id" data-watch="category">
                  <option value="">Выберите раздел</option>${cats.map((c) => html`<option value="${c.id}" ${v.category_id === c.id ? 'selected' : ''}>${c.name}</option>`)}</select></label>
              </div>
            </div>
            <label class="sl-field"><span>Описание</span><textarea name="description" rows="6" maxlength="5000" placeholder="Что получает покупатель, для какой платформы и региона, как быстро" data-watch="description">${v.description || ''}</textarea></label>
            <div class="sl-field"><span>Как выдаётся товар</span>
              <div class="sl-seg">
                <label><input type="radio" name="delivery_type" value="auto" ${type === 'auto' ? 'checked' : ''} data-type><span><b>Автовыдача</b><small>Ключ со склада приходит сразу после оплаты</small></span></label>
                <label><input type="radio" name="delivery_type" value="manual" ${type === 'manual' ? 'checked' : ''} data-type><span><b>Вручную</b><small>Вы выполняете заказ и отправляете результат</small></span></label>
              </div></div>
          </section>

          <section class="sl-card glass sl-step" data-step="1" hidden>
            <label class="sl-field sl-price"><span>Цена</span><span class="sl-money"><input name="price" value="${v.price || ''}" inputmode="decimal" placeholder="0" data-watch="price"><i>₽</i></span></label>
            <div class="sl-field"><span>Варианты <em>по желанию</em></span><small class="muted">Например, издания Standard и Deluxe. Цена варианта = цена + доплата.</small>
              <div class="sl-rows" data-rows="var">${variants.map((x) => varRow(x))}</div>
              <template data-tpl="var">${varRow()}</template>
              <button type="button" class="sl-add" data-row-add="var">${I.plus} Вариант</button></div>
            <div class="sl-field"><span>Что спросить у покупателя <em>по желанию</em></span><small class="muted">Например, логин аккаунта для пополнения. Покупатель заполнит перед оплатой.</small>
              <div class="sl-rows" data-rows="field">${fields.map((x, i) => fieldRow(x, i))}</div>
              <template data-tpl="field">${fieldRow()}</template>
              <button type="button" class="sl-add" data-row-add="field">${I.plus} Поле</button></div>
          </section>

          <section class="sl-card glass sl-step" data-step="2" hidden>
            <label class="sl-field"><span>Инструкция покупателю</span><small class="muted">Покажем на странице заказа рядом с товаром: где ключ и как активировать.</small>
              <textarea name="instruction" rows="4" maxlength="5000" data-watch="instruction" data-default-auto="${DEFAULT_INSTRUCTION.auto}" data-default-manual="${DEFAULT_INSTRUCTION.manual}">${v.instruction ?? (isNew ? DEFAULT_INSTRUCTION[type] : '')}</textarea></label>
            <label class="sl-field"><span>Сообщение в чат после покупки <em>по желанию</em></span><small class="muted">Придёт покупателю от вашего имени сразу после оплаты.</small>
              <textarea name="auto_message" rows="3" maxlength="2000">${v.auto_message ?? (isNew ? DEFAULT_AUTO_MESSAGE : '')}</textarea></label>
            <div class="sl-keys" data-keys ${type === 'auto' ? '' : 'hidden'}>
              <div class="sl-sub">${I.key} Склад ключей ${!isNew ? html`<span class="sl-kstat">Загружено ${v.stock.total} · Доступно <b>${v.stock.free}</b> · Продано ${v.stock.sold}</span>` : ''}</div>
              <label class="sl-field"><span>Добавить ключи</span><small class="muted">По одному в строке. Повторы пропустим. Каждый ключ продаётся один раз.</small>
                <textarea name="keys" rows="4" placeholder="XXXX-XXXX-XXXX&#10;YYYY-YYYY-YYYY" spellcheck="false" class="sl-mono"></textarea></label>
              ${variants.length ? html`<label class="sl-field sl-inline"><span>Для варианта</span><select name="keys_variant"><option value="">Для любого</option>${variants.map((x) => html`<option>${x.name}</option>`)}</select></label>` : ''}
              ${v.freeKeys?.length ? html`<details class="sl-klist"><summary>Ключи в наличии (${v.stock.free}) ${I.chevD}</summary>
                <ul>${v.freeKeys.map((k) => html`<li data-key-row><code>${k.value.length > 8 ? `${k.value.slice(0, 4)}••••${k.value.slice(-4)}` : '••••'}</code>${k.variant ? html`<small>${k.variant}</small>` : ''}
                  <button type="button" class="sl-icon" data-key-del="/seller/products/${v.id}/stock/${k.id}/delete" aria-label="Удалить ключ">${I.x}</button></li>`)}</ul></details>` : ''}
            </div>
          </section>
          <div class="sl-step-foot"><button type="button" class="acc-btn acc-btn-ghost" data-step-prev hidden>Назад</button><button type="button" class="acc-btn acc-btn-ghost" data-step-next>Дальше</button></div>
        </div>

        <aside class="sl-ed-side">
          <div class="sl-card glass sl-preview">
            <div class="sl-pv-img" data-pv-img>${v.image ? html`<img src="${v.image}" alt="">` : I.img}</div>
            <div class="sl-pv-price" data-pv-price>${rub(v.price || 0)}</div>
            <div class="sl-pv-title" data-pv-title>${v.title || 'Название товара'}</div>
            <dl class="sl-money-rows"><div><dt>Цена для покупателя</dt><dd data-pv-buyer>${rub(v.price || 0)}</dd></div>
              <div><dt>Ваша выручка <small>(комиссия ${FEE_PCT}%)</small></dt><dd data-pv-net>${rub(net(v.price || 0))}</dd></div></dl>
          </div>
          <div class="sl-card glass sl-publish">
            <ul class="sl-need" data-need>${[['title', 'Название'], ['category', 'Раздел'], ['description', 'Описание'], ['price', 'Цена от 10 ₽'], ['instruction', 'Инструкция']].map(([k, t]) => html`<li data-need-item="${k}" class="${m.some((x) => x.startsWith(t.toLowerCase().split(' ')[0])) ? '' : 'is-ok'}">${I.check}${t}</li>`)}</ul>
            <button class="acc-btn acc-btn-wide" type="submit" name="action" value="publish" data-publish>${v.status === 'active' ? 'Сохранить' : 'Опубликовать'}</button>
            ${v.status !== 'active' ? html`<button class="acc-btn acc-btn-wide acc-btn-ink" type="submit" name="action" value="draft">Сохранить черновик</button>` : ''}
            ${!isNew && v.status === 'active' ? html`<a class="sl-link-ext" href="/p/${v.slug}" target="_blank" rel="noopener">${I.ext} Товар на сайте</a>` : ''}
          </div>
        </aside>
      </form>
      ${!isNew ? html`<div class="sl-danger">${v.status !== 'archived' ? html`<form method="post" action="/seller/products/${v.id}/status"><input type="hidden" name="status" value="archived"><button class="sl-mini" type="submit">Перенести в архив</button></form>` : ''}</div>` : ''}`,
  });
}

// ---------- Заказы ----------
function orderRows(list) {
  return html`<div class="sl-olist">${list.map((o) => html`<a class="sl-orow" href="/seller/orders/${o.id}">
    ${thumb(o.image)}<span class="sl-grow"><b>${o.title}</b><small>№ ${o.number} · ${o.buyer}${o.variant ? ` · ${o.variant}` : ''}</small></span>
    <span class="sl-orow-r"><b>${rub(o.amount)}</b><small>${fmtDT(o.created)}</small></span>${pill(o.statusInfo)}</a>`)}</div>`;
}
export function ordersPage({ user, categories, store, data, filters, counts }) {
  const tabs = [['', 'Все', data.counts.all], ['paid', 'Ждут выдачи', data.counts.paid], ['delivered', 'Выданы', data.counts.delivered], ['completed', 'Завершены', data.counts.completed]];
  const qs = (st) => { const p = new URLSearchParams(); if (st) p.set('status', st); if (filters.q) p.set('q', filters.q); const s = p.toString(); return s ? `?${s}` : ''; };
  return shell({
    user, categories, store, counts, title: 'Заказы', active: 'orders',
    body: html`
      <div class="sl-head"><h1 class="sl-h1">Заказы</h1></div>
      <div class="sl-toolbar">
        <nav class="sl-tabs">${tabs.map(([k, t, n]) => html`<a href="/seller/orders${qs(k)}" class="${filters.status === k ? 'is-on' : ''}">${t}${n ? html` <i>${n}</i>` : ''}</a>`)}</nav>
        <form class="acc-search sl-search" action="/seller/orders" method="get">${I.search}<input type="search" name="q" value="${filters.q}" placeholder="Номер, товар или покупатель" aria-label="Поиск заказов">${filters.status ? html`<input type="hidden" name="status" value="${filters.status}">` : ''}</form>
      </div>
      ${data.list.length ? html`<div class="sl-card glass">${orderRows(data.list)}</div>`
        : html`<div class="sl-card glass sl-empty">${I.bag}<b>${filters.q || filters.status ? 'Ничего не нашлось' : 'Заказов пока нет'}</b><p class="muted">Новые заказы появятся здесь сразу после оплаты.</p></div>`}`,
  });
}

function orderDetails(o, { compact = false } = {}) {
  const left = o.deliveredAt ? Date.parse(o.deliveredAt) + HOLD_MS - Date.now() : 0;
  const money = o.status === 'paid' ? 'Зачислим после выдачи и 48 ч проверки'
    : o.status === 'delivered' ? `Ожидает зачисления, ещё ${leftTime(left)}` : o.status === 'completed' ? 'Зачислено на баланс' : '';
  return html`<dl class="sl-dl">
      <div><dt>Покупатель</dt><dd>${o.buyer}</dd></div>
      ${o.variant ? html`<div><dt>Вариант</dt><dd>${o.variant}</dd></div>` : ''}
      ${Object.entries(o.fields).map(([k, val]) => html`<div><dt>${k}</dt><dd class="sl-copyable">${val}</dd></div>`)}
      <div><dt>Сумма</dt><dd>${rub(o.amount)}</dd></div>
      <div><dt>Ваша выручка</dt><dd><b>${rub(o.net)}</b></dd></div>
      ${money ? html`<div><dt>Деньги</dt><dd>${money}</dd></div>` : ''}
      <div><dt>Оплачен</dt><dd>${fmtDT(o.paidAt)}</dd></div>
      ${o.deliveredAt ? html`<div><dt>Выдан</dt><dd>${fmtDT(o.deliveredAt)}</dd></div>` : ''}
      ${!compact && o.delivery ? html`<div><dt>Выдано</dt><dd><code class="sl-code">${o.delivery.value}</code></dd></div>` : ''}
    </dl>`;
}
const deliverForm = (o) => html`<form method="post" action="/seller/orders/${o.id}/deliver" class="sl-deliver">
    <label class="sl-field"><span>Выдать товар</span><textarea name="value" rows="3" maxlength="5000" required placeholder="Ключ, данные для входа или что сделано"></textarea></label>
    <button class="acc-btn acc-btn-wide" type="submit">Выдать покупателю</button></form>`;

export function orderPage({ user, categories, store, o, counts, flash: f }) {
  return shell({
    user, categories, store, counts, title: `Заказ № ${o.number}`, active: 'orders',
    body: html`
      <a class="acc-back" href="/seller/orders">${I.back} Заказы</a>
      <div class="sl-head"><h1 class="sl-h1">Заказ № ${o.number}</h1>${pill(o.statusInfo)}</div>
      ${flash(f)}
      <div class="sl-ograd">
        <div class="sl-card glass">
          <div class="sl-oprod">${thumb(o.image, 'sl-thumb sl-thumb-lg')}<span><b>${o.title}</b><small>${o.deliveryType === 'auto' ? 'Автовыдача' : 'Выдача вручную'}</small></span></div>
          ${orderDetails(o)}
        </div>
        <div class="sl-ocol">
          ${o.status === 'paid' ? html`<div class="sl-card glass">${deliverForm(o)}</div>` : ''}
          <a class="acc-btn acc-btn-wide ${o.status === 'paid' ? 'acc-btn-ghost' : 'acc-btn-ink'}" href="/seller/chats/${o.id}">${I.chat} Чат с покупателем</a>
        </div>
      </div>`,
  });
}

// ---------- Чаты: те же сообщения, что видит покупатель; пузыри и вид — как в кабинете покупателя ----------
const bubble = (m, readUpTo) => (m.sender === 'system'
  ? html`<div class="msg-sys" data-mid="${m.id}">${m.body}</div>`
  : html`<div class="msg ${m.sender === 'seller' ? 'msg-me' : 'msg-them'}" data-mid="${m.id}"><div class="msg-b">${m.body}<span class="msg-t">${timeShort(m.created_at)}${m.sender === 'seller' ? html`<span class="tick ${m.id <= readUpTo ? 'is-read' : ''}">${raw('<svg viewBox="0 0 18 12" width="18" height="12"><path class="t1" d="M1 6.5l3.2 3.2L11 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path class="t2" d="M7.6 9.2l.5.5L15 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>')}</span>` : ''}</span></div></div>`);

export function chatsPage({ user, categories, store, dialogs, active, counts }) {
  const o = active?.order;
  const list = html`<aside class="dlg-list">
    <label class="acc-search dlg-search">${I.search}<input type="search" placeholder="Поиск по чатам" data-dlg-search aria-label="Поиск по чатам"></label>
    <div class="dlg-items">${dialogs.length ? dialogs.map((d) => html`<a class="dlg ${o && o.id === d.id ? 'is-on' : ''} ${d.unread ? 'is-unread' : ''}" href="/seller/chats/${d.id}" data-dlg-text="${`${d.title} ${d.buyer} ${d.number}`.toLowerCase()}">
        ${thumb(d.image, 'dlg-img')}
        <span class="dlg-main"><span class="dlg-top"><b>${d.buyer}</b><time>${timeShort(d.last?.created_at || d.created)}</time></span>
          <span class="dlg-title">${d.title}</span>
          <span class="dlg-last">${d.last ? html`${d.last.sender === 'seller' ? 'Вы: ' : ''}${d.last.body}` : 'Нет сообщений'}</span></span>
        ${d.unread ? html`<span class="acct-badge">${d.unread}</span>` : ''}
      </a>`) : html`<p class="muted small dlg-none">Здесь появятся чаты с покупателями по каждому заказу.</p>`}</div>
  </aside>`;
  const conv = o ? html`<section class="conv" data-sl-chat="${o.id}" data-read="${active.readUpTo}">
      <header class="conv-head">
        <a class="conv-back" href="/seller/chats" aria-label="Все чаты">${I.back}</a>
        ${thumb(o.image, 'dlg-img')}
        <div class="conv-info"><b>${o.buyer}</b><span>${o.title} · ${rub(o.amount)}</span></div>
        ${pill(o.statusInfo)}
      </header>
      <div class="conv-body" data-chat-body>
        ${active.messages.length ? active.messages.map((m) => bubble(m, active.readUpTo)) : html`<div class="conv-empty" data-chat-empty>Сообщений пока нет.</div>`}
      </div>
      <details class="sl-odet">
        <summary>Детали заказа № ${o.number} ${I.chevD}</summary>
        ${orderDetails(o, { compact: true })}
        ${o.status === 'paid' ? deliverForm(o) : ''}
        <a class="sl-link-ext" href="/seller/orders/${o.id}">Открыть заказ</a>
      </details>
      <form class="conv-form" data-chat-form>
        <textarea name="body" rows="1" maxlength="2000" placeholder="Сообщение покупателю" aria-label="Сообщение" required></textarea>
        <button type="submit" class="conv-send" aria-label="Отправить">${I.send}</button>
      </form>
    </section>`
    : html`<section class="conv conv-placeholder"><div class="conv-empty">${I.chat}<b>Выберите чат</b><span>Слева — переписки по каждому заказу.</span></div></section>`;
  return shell({
    user, categories, store, counts, title: 'Чаты', active: 'chats',
    body: html`<h1 class="sl-h1 msg-h1">Чаты</h1><div class="chat glass ${o ? 'has-active' : ''}">${list}${conv}</div>`,
  });
}

// ---------- Финансы ----------
const LEDGER_KIND = { sale: 'Продажа', payout: 'Вывод', payout_return: 'Возврат заявки' };
export function financePage({ user, categories, store, b, ledger, payouts, counts, flash: f, form = {} }) {
  const now = Date.now();
  return shell({
    user, categories, store, counts, title: 'Финансы', active: 'finance',
    body: html`
      <div class="sl-head"><h1 class="sl-h1">Финансы</h1></div>
      ${flash(f)}
      <div class="sl-stats">
        <div class="sl-stat glass"><small>Доступно к выводу</small><b>${rub(b.available)}</b><span>Вывод от ${PAYOUT_MIN} ₽</span></div>
        <div class="sl-stat glass"><small>Ожидают зачисления</small><b>${rub(b.pending)}</b><span>${b.nextAt ? `ближайшее через ${leftTime(b.nextAt - now)}` : '48 ч после выдачи заказа'}</span></div>
        <div class="sl-stat glass"><small>Выведено</small><b>${rub(b.withdrawn)}</b><span>${b.inPayout ? `в обработке ${rub(b.inPayout)}` : 'за всё время'}</span></div>
      </div>
      <div class="sl-fgrid">
        <form class="sl-card glass sl-payout" method="post" action="/seller/finance/payout">
          <div class="sl-sub">Заявка на вывод</div>
          <label class="sl-field"><span>Сумма</span><span class="sl-money"><input name="amount" inputmode="decimal" value="${form.amount || ''}" placeholder="${PAYOUT_MIN}"><i>₽</i></span></label>
          <label class="sl-field"><span>Куда</span><select name="method">${Object.entries(PAYOUT_METHODS).map(([k, t]) => html`<option value="${k}" ${form.method === k ? 'selected' : ''}>${t}</option>`)}</select></label>
          <label class="sl-field"><span>Реквизиты</span><input name="details" maxlength="120" value="${form.details || ''}" placeholder="Номер карты, телефон или кошелёк" autocomplete="off"></label>
          <button class="acc-btn acc-btn-wide" type="submit" ${b.available >= PAYOUT_MIN ? '' : 'disabled'}>Вывести</button>
          <p class="small muted">Выплаты проверяем вручную, обычно в течение суток.</p>
        </form>
        <div class="sl-card glass">
          <div class="sl-sub">Операции</div>
          ${ledger.length ? html`<div class="sl-ledger">${ledger.map((e) => html`<div class="sl-lrow">
              <span><b>${LEDGER_KIND[e.kind]}</b><small>${e.note || ''}${e.order_id ? html` · <a href="/seller/orders/${e.order_id}">заказ</a>` : ''}</small></span>
              <span class="sl-lsum ${e.amount < 0 ? 'is-neg' : ''}"><b>${e.amount > 0 ? '+' : '−'}${rub(Math.abs(e.amount))}</b><small>${e.kind === 'sale' && e.available_at > now ? `зачислим через ${leftTime(e.available_at - now)}` : fmtDT(e.created_at)}</small></span></div>`)}</div>`
            : html`<p class="muted small">Операций пока нет. После первой продажи здесь появится начисление.</p>`}
          ${payouts.length ? html`<div class="sl-sub sl-sub-mt">Заявки на вывод</div><div class="sl-ledger">${payouts.map((p) => html`<div class="sl-lrow">
              <span><b>${rub(p.amount)}</b><small>${PAYOUT_METHODS[p.method]} · ${fmtDT(p.created_at)}${p.admin_note ? ` · ${p.admin_note}` : ''}</small></span>${pill(PAYOUT_STATUS[p.status])}</div>`)}</div>` : ''}
        </div>
      </div>`,
  });
}

// ---------- Магазин ----------
export function settingsPage({ user, categories, store, counts, flash: f }) {
  return shell({
    user, categories, store, counts, title: 'Магазин', active: 'settings',
    body: html`
      <div class="sl-head"><h1 class="sl-h1">Магазин</h1><a class="acc-btn acc-btn-ghost" href="/store/${store.slug}" target="_blank" rel="noopener">${I.ext} Открыть на сайте</a></div>
      ${flash(f)}
      <form class="sl-card glass sl-narrow" method="post" action="/seller/settings">
        <label class="sl-field"><span>Название</span><input name="name" value="${store.name}" maxlength="40" required></label>
        <label class="sl-field"><span>О магазине <em>по желанию</em></span><textarea name="about" rows="3" maxlength="500">${store.about || ''}</textarea></label>
        <div class="sl-field"><span>Адрес магазина</span><code class="sl-code">/store/${store.slug}</code></div>
        <button class="acc-btn" type="submit">Сохранить</button>
      </form>`,
  });
}

// ---------- Публичная страница магазина ----------
export function storePage({ user, categories, store, list, faved = false }) {
  return layout({
    title: store.name, user, categories, styles: ['/static/seller.css'],
    body: html`<div class="wrap sl-public">
      <div class="sl-pub-head glass"><span class="sl-ava sl-ava-lg">${store.name.slice(0, 1).toUpperCase()}</span>
        <div><h1>${store.name}</h1>${store.about ? html`<p class="muted">${store.about}</p>` : ''}<small class="muted">На ${config.brand} с ${new Date(store.created_at).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</small></div>
        ${user ? html`<button type="button" class="store-fav ${faved ? 'is-on' : ''}" data-store-fav="${store.id}" aria-pressed="${faved ? 'true' : 'false'}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="currentColor"/></svg><span>${faved ? 'В избранном' : 'В избранное'}</span></button>`
          : html`<a class="store-fav" href="/login?next=${encodeURIComponent(`/store/${store.slug}`)}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="currentColor"/></svg><span>В избранное</span></a>`}</div>
      ${list.length ? html`<div class="grid">${list.map((p) => productCard(asResolved(p)))}</div>` : html`<p class="muted">Товары скоро появятся.</p>`}
    </div>`,
  });
}
