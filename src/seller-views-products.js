// Товары продавца: список (ТЗ 5.4–5.10) и редактор в 3 шага (5.11–5.16).
import { html, raw } from './html.js';
import { DELIVERY, MANUAL_MODE, PSTATUS, MOD_STATUS, MOD_REASONS, PARAM_TYPES, FEE_PCT, feeFor, DEFAULT_INSTRUCTION, KEYS_PER_UPLOAD, missing, net, priceFor, variantKey } from './seller.js';
import { setting } from './settings.js';
import { I, rub, fmtDT, fmtD, pill, thumb, flash, tip, copyId, qs, pager, sortTh, shell, pageHead, empty, rubR } from './seller-ui.js';

const PTONE = { active: 'orange', paused: 'gray', draft: 'gray', archived: 'gray' }; // тоны нейтральные: orange = серый фон, gray = только текст
const stPill = (p) => pill(MOD_STATUS[p.mod_status] || { label: PSTATUS[p.status], tone: PTONE[p.status] });
const stockCell = (p) => (p.left === null ? html`<span class="sz-inf" title="Без ограничений">∞</span>` : p.left > 0 ? String(p.left) : html`<span class="sz-out">Нет в наличии</span>`);
const priceCell = (p) => html`${p.from !== p.price || p.params.some((x) => x.variants.length > 1) ? html`<small>от</small> ` : ''}${rub(p.from)}`;

function rowMenu(p) {
  const act = (a, label, icon, confirm = '') => html`<form method="post" action="/seller/products/${p.id}/action" ${confirm ? raw(`data-confirm="${confirm}"`) : ''}><input type="hidden" name="action" value="${a}"><button type="submit">${icon}${label}</button></form>`;
  return html`<details class="sz-menu" data-menu><summary class="sz-ibtn" aria-label="Действия">${I.dots}</summary><div class="sz-menu-pop">
    <a href="/seller/products/${p.id}/edit">${I.gear}Редактировать</a>
    <a href="/p/${p.slug}?preview=1" target="_blank" rel="noopener" data-no-spa>${I.eye}Предпросмотр</a>
    ${p.status === 'active' ? html`<a href="/p/${p.slug}" target="_blank" rel="noopener" data-no-spa>${I.ext}Товар на сайте</a>` : ''}
    ${act('duplicate', 'Дублировать', I.copy)}
    ${p.status === 'active' ? act('pause', 'Приостановить', I.clock) : ''}
    ${p.status === 'paused' ? act('resume', 'Возобновить', I.bolt) : ''}
    ${p.status === 'archived' ? act('restore', 'Вернуть в черновики', I.back) : act('archive', 'В архив', I.box, `Перенести «${p.title}» в архив? Покупатели перестанут его видеть.`)}
    ${act('delete', 'Удалить', I.trash, `Удалить «${p.title}»? Это нельзя отменить.`)}
  </div></details>`;
}

export function productsPage({ user, store, data, params, counts, cats, flash: f }) {
  const base = '/seller/products';
  const P = { ...params, page: '' };
  const tabs = [['active', 'В продаже'], ['paused', 'Приостановлено'], ['draft', 'Черновики'], ['archived', 'Архив']];
  const view = params.view === 'cards' ? 'cards' : 'table';
  const filtered = params.q || params.type || params.cat || params.pmin || params.pmax || params.stock;
  const catName = Object.fromEntries(cats.map((c) => [c.id, c.label || c.name]));
  const emptyText = { active: 'В продаже пока ничего нет. Опубликуйте товар из черновиков или создайте новый.', paused: 'Приостановленных товаров нет.', draft: 'У вас пока нет черновиков. Начните создавать товар — черновик сохранится автоматически.', archived: 'Архив пуст.' };
  const titleLink = (p) => html`<a class="sz-plink" href="/seller/products/${p.id}/edit">${p.title}</a>`;
  const pvBtn = (p) => html`<a class="sz-ibtn" href="/p/${p.slug}?preview=1" target="_blank" rel="noopener" data-no-spa aria-label="Предпросмотр" data-tip="Предпросмотр">${I.eye}</a>`;
  const row = (p) => html`<div class="sz-tr ${p.status === 'draft' ? 'is-draft' : ''}" data-row>
      <span class="sz-cb"><input type="checkbox" name="ids" value="${p.id}" form="bulk" data-pick aria-label="Выбрать"></span>
      <span class="sz-prod"><a href="/seller/products/${p.id}/edit" aria-label="Редактировать">${thumb(p.image)}</a><span><b>${titleLink(p)}</b><small>${p.status === 'draft' ? html`<i class="sz-draft-tag">Черновик</i>` : ''}${catName[p.category_id] || 'Без категории'}</small></span></span>
      <span data-label="Выдача">${DELIVERY[p.delivery_type]}${p.delivery_type === 'manual' ? html`<small>${p.manual_mode === 'full_manual' ? 'Полностью ручная' : 'Автоподтверждение'}</small>` : ''}</span>
      <span class="sz-num" data-label="Цена">${priceCell(p)}</span>
      <span class="sz-num" data-label="Продажи">${p.sales}</span>
      <span class="sz-num" data-label="Остаток">${stockCell(p)}</span>
      <span data-label="Статус">${stPill(p)}</span>
      <span data-label="ID товара">${copyId(p.id)}</span>
      <span class="sz-dates" data-label="Создан" data-tip="Изменён ${fmtD(p.updated_at)}">${fmtD(p.created_at)}</span>
      <span class="sz-acts">${pvBtn(p)}${rowMenu(p)}</span>
    </div>`;
  const card = (p) => html`<div class="sz-pcard ${p.status === 'draft' ? 'is-draft' : ''}" data-row>
      <span class="sz-cb"><input type="checkbox" name="ids" value="${p.id}" form="bulk" data-pick aria-label="Выбрать"></span>
      <a class="sz-pcard-img" href="/seller/products/${p.id}/edit">${thumb(p.image, 'sz-thumb sz-thumb-lg')}</a>
      <div class="sz-pcard-main"><b>${titleLink(p)}</b>
        <small>${DELIVERY[p.delivery_type]} · ${catName[p.category_id] || 'Без категории'} · обновлён ${fmtD(p.updated_at)}</small>
        <div class="sz-pcard-meta"><span>${priceCell(p)}</span><span>Продажи: ${p.sales}</span><span>Остаток: ${stockCell(p)}</span>${copyId(p.id)}</div></div>
      ${stPill(p)}${rowMenu(p)}
    </div>`;
  return shell({
    user, store, counts, title: 'Товары', active: 'products',
    body: html`
      ${pageHead('Товары', html`<a class="sz-btn sz-btn-main" href="/seller/products/new">${I.plus} Создать товар</a>`)}
      ${flash(f)}
      <form class="sz-filters" method="get" action="${base}" data-filters>
        <input type="hidden" name="tab" value="${data.tab}"><input type="hidden" name="view" value="${params.view || ''}">
        <input type="hidden" name="sort" value="${params.sort || ''}"><input type="hidden" name="dir" value="${params.dir || ''}">
        <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${params.q || ''}" placeholder="Название или ID" data-debounce aria-label="Поиск по названию или ID"></label>
        <select name="type" data-autosubmit aria-label="Тип выдачи"><option value="">Любая выдача</option>${Object.entries(DELIVERY).map(([k, t]) => html`<option value="${k}" ${params.type === k ? 'selected' : ''}>${t}</option>`)}</select>
        <select name="cat" data-autosubmit aria-label="Категория"><option value="">Все категории</option>${cats.map((c) => html`<option value="${c.id}" ${params.cat === c.id ? 'selected' : ''}>${c.label || c.name}</option>`)}</select>
        <span class="sz-range"><input name="pmin" value="${params.pmin || ''}" inputmode="decimal" placeholder="Цена от" data-debounce aria-label="Цена от"><i>—</i><input name="pmax" value="${params.pmax || ''}" inputmode="decimal" placeholder="до" data-debounce aria-label="Цена до"></span>
        <details class="sz-dd sz-dd-r"><summary class="sz-btn sz-btn-line ${params.stock ? 'is-on' : ''}">${I.filter}Остаток</summary>
          <div class="sz-dd-pop sz-stockf"><b>Остаток</b>
            ${[['', 'Любой'], ['in', 'Есть в наличии'], ['out', 'Нет в наличии'], ['inf', 'Без лимита ∞'], ['lt', 'Меньше'], ['gt', 'Больше'], ['eq', 'Ровно']].map(([k, t]) => html`<label class="sz-rad"><input type="radio" name="stock" value="${k}" ${(params.stock || '') === k ? 'checked' : ''}><span>${t}</span></label>`)}
            <input class="sz-stockv" name="sv" value="${params.sv || ''}" inputmode="numeric" placeholder="Сколько штук" aria-label="Сколько штук">
            <button class="sz-btn sz-btn-ink" type="submit">Применить</button></div></details>
      </form>
      <div class="sz-bar">
        <div class="sz-tabbox"><nav class="sz-tabs">${tabs.map(([k, t]) => html`<a href="${qs(base, P, { tab: k })}" class="${data.tab === k ? 'is-on' : ''}">${t}<i>${data.counts[k]}</i></a>`)}</nav>
          <span class="sz-tabbox-n">Найдено: ${data.total}${filtered ? html` · <a href="${qs(base, { tab: data.tab, view: params.view })}">сбросить фильтры</a>` : ''}</span></div>
        <div class="sz-seg sz-seg-ico" role="group" aria-label="Вид списка"><a href="${qs(base, P, { view: '' })}" class="${view === 'table' ? 'is-on' : ''}" title="Таблица" aria-label="Таблица">${I.menu}</a><a href="${qs(base, P, { view: 'cards' })}" class="${view === 'cards' ? 'is-on' : ''}" title="Карточки" aria-label="Карточки">${I.dash}</a></div>
      </div>
      <form id="bulk" method="post" action="/seller/products/bulk" data-bulk class="sz-bulk sz-bulk-float" hidden>
        <b data-bulk-n>Выбрано: 0</b>
        <button type="button" class="sz-bulk-x" data-bulk-clear aria-label="Снять выбор" title="Снять выбор">×</button>
        <i class="sz-bulk-sep" aria-hidden="true"></i>
        ${data.tab === 'active' ? html`<button class="sz-btn sz-btn-line" name="action" value="pause">Приостановить</button>` : ''}
        ${data.tab === 'paused' ? html`<button class="sz-btn sz-btn-line" name="action" value="resume">Возобновить</button>` : ''}
        ${data.tab === 'archived' ? html`<button class="sz-btn sz-btn-line" name="action" value="restore">В черновики</button>` : html`<button class="sz-btn sz-btn-line" name="action" value="archive">В архив</button>`}
        <button class="sz-btn sz-btn-line sz-danger" name="action" value="delete" data-confirm="Удалить выбранные товары? Товары с заказами будут пропущены.">Удалить</button>
      </form>
      ${data.list.length ? (view === 'table' ? html`<div class="sz-card sz-table sz-t-prod">
          <div class="sz-tr sz-th"><span class="sz-cb"><input type="checkbox" data-pick-all aria-label="Выбрать все"></span>${sortTh(base, P, 'title', 'Товар')}<span>Выдача</span>
            ${sortTh(base, P, 'price', 'Цена', 'sz-num')}${sortTh(base, P, 'sales', 'Продажи', 'sz-num')}${sortTh(base, P, 'stock', 'Остаток', 'sz-num')}<span>Статус</span><span>ID товара</span>${sortTh(base, P, 'created', 'Создан')}<span></span></div>
          ${data.list.map(row)}</div>`
        : html`<div class="sz-pcards"><label class="sz-chk sz-pick-all"><input type="checkbox" data-pick-all><span>Выбрать все на странице</span></label>${data.list.map(card)}</div>`)
        : filtered ? empty(I.search, 'Ничего не найдено', 'Попробуйте изменить условия поиска.', html`<a class="sz-btn sz-btn-ink" href="${qs(base, { tab: data.tab })}">Сбросить фильтры</a>`)
          : empty(I.box, emptyText[data.tab], '', data.tab === 'archived' || data.tab === 'paused' ? '' : html`<a class="sz-btn sz-btn-ink" href="/seller/products/new">${I.plus} Создать товар</a>`)}
      ${pager(base, P, data)}`,
  });
}

// ---------- Редактор товара ----------
const LOCALES = [['ru', 'RU'], ['en', 'EN'], ['de', 'DE']];
const locTabs = (name) => html`<div class="sz-loc" role="tablist" aria-label="Язык">${LOCALES.map(([k, l], i) => html`<button type="button" role="tab" data-loc="${name}:${k}" class="${i ? '' : 'is-on'}" ${i ? raw('disabled title="Другие языки появятся позже"') : ''}>${l}${k === 'ru' ? html`<i>*</i>` : ''}</button>`)}</div>`;

export function editorPage({ user, store, p, counts, cats, flash: f }) {
  const isNew = !p.id;
  const type = p.delivery_type || 'auto';
  const sp = (p.params || []).find((x) => x.split);
  const m = isNew ? ['название', 'категория', 'описание', 'цена от 10 ₽'] : missing(p);
  const buyerPrice = isNew ? 0 : priceFor(p);
  const loc = (l, k) => p.i18n?.[l]?.[k] || '';
  const variantKeys = sp ? sp.variants.map((v) => [variantKey(sp, v), v.name]) : [];
  const catName = cats.find((c) => c.id === p.category_id)?.label;
  // Выбор категории (Arthur 02.12): поиск игры или сервиса → все типы товара кнопками; комиссию берём у типа
  const isLeaf = (c) => !cats.some((x) => x.parent_id === c.id);
  const kids = (id) => cats.filter((x) => x.parent_id === id);
  const games = cats.filter((c) => c.depth === 1 || (c.depth === 0 && isLeaf(c))).map((g) => ({ id: g.id, n: g.name, s: g.parent?.name || '',
    t: (isLeaf(g) ? [g] : kids(g.id)).map((x) => [x.id, x.name]) }));
  const curLeaf = cats.find((c) => c.id === p.category_id);
  const curGame = curLeaf ? (curLeaf.depth === 2 ? curLeaf.parent : curLeaf) : null;
  const fee = feeFor(store, p.category_id);
  return shell({
    user, store, counts, title: isNew ? 'Новый товар' : 'Редактирование товара', active: 'products',
    body: html`
      <nav class="sz-crumbs" aria-label="Навигация"><a href="/seller/products">${I.chevL} Все товары</a></nav>
      ${flash(f)}
      <form method="post" action="${isNew ? '/seller/products/new' : `/seller/products/${p.id}/edit`}" class="sz-editor" data-editor data-stock-free="${p.stock?.free || 0}" data-fee="${fee}" data-status="${p.status}" data-id="${p.id || ''}" novalidate>
        <div class="sz-ed-main">
          ${p.mod_status === 'blocked' ? html`<div class="sz-mod is-blocked">${I.info}<div><b>Товар снят с продажи модератором</b><p>Причина: ${MOD_REASONS[p.mod_reason] || 'нарушение правил'}${p.mod_note ? html`. ${p.mod_note}` : ''}</p><small>Исправьте товар и сохраните — он уйдёт на проверку и вернётся в продажу после одобрения.</small></div></div>`
            : p.mod_status === 'review' ? html`<div class="sz-mod">${I.info}<div><b>Товар на проверке</b><p>Вы исправили товар. Модератор проверит его, обычно в течение дня, и он снова появится в продаже.</p></div></div>` : ''}
          <nav class="sz-steps sz-prog" role="tablist" data-max="${isNew ? 0 : 2}">${['Основное', 'Цена и параметры', 'Выдача'].map((t, i, a) => html`<button type="button" role="tab" class="${i ? '' : 'is-on'}" data-step-btn="${i}"><span class="sz-pb"><span class="sz-pn">${raw(`<em>${i + 1}</em>`)}${I.check}</span><b>${t}</b></span>${i < a.length - 1 ? raw('<i class="sz-pl"></i>') : ''}</button>`)}</nav>

          <section class="sz-card sz-step" data-step="0">
            <div class="sz-field"><span>Категория</span>
              <div class="sz-cat2" data-cat2 data-cat-tree="${JSON.stringify(games)}">
                <button type="button" class="sz-cat-btn" data-cat2-open aria-expanded="false" aria-haspopup="dialog"><span data-cat2-label class="${curGame ? '' : 'is-ph'}">${curGame ? `${curGame.parent?.name ? `${curGame.parent.name} › ` : ''}${curGame.name}` : 'Выберите игру или сервис'}</span>${I.chevD}</button>
                <div class="sz-cat2-pop" data-cat2-pop hidden>
                  <label class="sz-pay-in sz-cat2-in">${I.search}<input type="search" data-cat2-q placeholder="Поиск по всем разделам" autocomplete="off" aria-label="Поиск игры или сервиса"></label>
                  <div class="sz-cat2-cols"><div class="sz-cat2-secs" data-cat2-secs></div><div class="sz-cat2-list" data-cat2-list></div></div>
                </div>
                <select name="category_id" data-watch="category" data-native hidden tabindex="-1" aria-hidden="true">
                <option value="">Выберите категорию</option>${cats.filter((c) => isLeaf(c) || c.id === p.category_id).map((c) => html`<option value="${c.id}" data-fee="${feeFor(store, c.id)}" ${p.category_id === c.id ? 'selected' : ''}>${c.label || c.name}</option>`)}</select></div></div>
            <div class="sz-field" data-cat2-types-wrap ${curGame ? '' : 'hidden'}><span>Тип товара</span>
              <div class="sz-cat2-pills" data-cat2-types>${curGame ? (isLeaf(curGame) ? [curGame] : kids(curGame.id)).map((x) => html`<button type="button" class="sz-cat2-pill ${x.id === p.category_id ? 'is-on' : ''}" data-cat2-id="${x.id}" aria-pressed="${x.id === p.category_id}">${x.name}</button>`) : ''}</div>
              <span class="sz-cat2-fee" data-fee-box ${p.category_id ? '' : 'hidden'}>Комиссия площадки в этой категории: <b><span data-fee-pct>${fee}</span>%</b></span></div>
            ${locTabs('text')}
            ${LOCALES.map(([l], i) => html`<div data-loc-pane="text:${l}" ${i ? 'hidden' : ''}>
              <label class="sz-field"><span>Название${l === 'ru' ? '' : html` <em>${l.toUpperCase()}, по желанию</em>`}</span>
                <input name="${l === 'ru' ? 'title' : `title_${l}`}" value="${l === 'ru' ? (isNew ? '' : p.title) : loc(l, 'title')}" maxlength="100" placeholder="GTA VI ключ PlayStation 5, Турция" ${l === 'ru' ? raw('data-watch="title" data-title') : ''} data-count="55" data-soft></label>
              <label class="sz-field"><span>Описание${l === 'ru' ? '' : html` <em>${l.toUpperCase()}, по желанию</em>`}</span>
                <textarea name="${l === 'ru' ? 'description' : `description_${l}`}" rows="9" maxlength="3000" placeholder="Что получает покупатель, для какой платформы и региона, как быстро" ${l === 'ru' ? raw('data-watch="description"') : ''} data-contacts data-count="3000">${l === 'ru' ? p.description || '' : loc(l, 'description')}</textarea></label>
              <div class="sz-warn" data-contacts-warn hidden>${I.info}<span>Похоже, в описании есть контакты (телефон, почта или Telegram). Их нельзя публиковать: общение — только в чате заказа.</span></div>
            </div>`)}
            <input type="hidden" name="hint_title" value="${p.hint_title || ''}"><input type="hidden" name="hint_text" value="${p.hint_text || ''}">
            <div class="sz-field"><span>Обложка <em>рекомендуем 720×720, JPG или WebP</em></span>
              <span class="sz-img-wrap"><label class="sz-img" data-img>${p.image ? html`<img src="${p.image}" alt="">` : html`${I.img}<small>Загрузить</small>`}
                <input type="file" accept="image/png,image/jpeg,image/webp" data-img-input aria-label="Загрузить обложку"></label>
                <button type="button" class="sz-img-del" data-img-del aria-label="Удалить обложку" title="Удалить обложку" ${p.image ? '' : 'hidden'}>×</button></span>
              <input type="hidden" name="image_data" data-img-data></div>
            <div class="sz-field"><span>Тип выдачи</span>
              <div class="sz-choice">
                <label><input type="radio" name="delivery_type" value="auto" ${type === 'auto' ? 'checked' : ''} data-type><span><b>${I.bolt} Автоматическая</b><small>Покупатель сразу получает товар из содержимого, которое вы загрузили.</small></span></label>
                <label><input type="radio" name="delivery_type" value="link" ${type === 'link' ? 'checked' : ''} data-type><span><b>${I.link || I.bolt} По ссылке</b><small>Покупатель сразу получает вашу ссылку: на файл, приглашение, страницу активации.</small></span></label>
                <label><input type="radio" name="delivery_type" value="manual" ${type === 'manual' ? 'checked' : ''} data-type><span><b>${I.user} Ручная</b><small>Вы выполняете заказ через чат с покупателем, обычно в течение 24 часов.</small></span></label>
              </div></div>
            <label class="sz-field" data-only="link" ${type === 'link' ? '' : 'hidden'}><span>Ссылка для покупателя ${tip('Её увидит только покупатель на странице заказа сразу после оплаты. Только https://')}</span>
              <input name="link_url" value="${p.link_url || ''}" inputmode="url" placeholder="https://example.com/activate?code={code}" maxlength="500" autocomplete="off">
              <small class="sz-link-help">Если ваш сервис выдаёт товар по коду, вставьте в ссылку <code>{code}</code>. В момент оплаты создаётся уникальный код платежа (как на Digiseller), и мы подставим его, например <code>…?code=7KQ2-M9XA-4TPE</code>. Угадать чужой код по номеру заказа нельзя. Этот же код вы увидите в заказе.</small></label>
          </section>

          <section class="sz-card sz-step" data-step="1" hidden>
            ${(() => {
              const psp = Number(setting('finance_psp_fee_pct')) || 0; const sh = Math.max(0, Math.min(100, p.pay_seller_pct == null ? 50 : Number(p.pay_seller_pct) || 0)) / 100; // по умолчанию поровну (разбор 10)
              const pct = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
              const pspS = buyerPrice * psp / 100 * sh; const feeAmt = buyerPrice * fee / 100;
              return html`<div class="sz-pay" data-pay data-psp="${psp}">
              <div class="sz-pay-l">
                <div class="sz-field"><span>Цена товара</span>
                  <label class="sz-pay-in" data-price-in><input name="price" value="${p.price || ''}" inputmode="decimal" placeholder="0" data-watch="price" aria-label="Цена товара"><i>₽</i></label>
                  <div class="sz-pay-in sz-pay-ro" data-price-calc hidden><b></b>${tip('Цену считает калькулятор в параметрах ниже: количество × цена за единицу. Чтобы её изменить, откройте этот параметр.')}</div></div>
                <div class="sz-field sz-pay-split"><span>Комиссию платёжной системы ${pct(psp)}% оплачивает</span>
                  <div class="sz-pay-row">
                    <label class="sz-pay-sm"><input data-pay-s value="${pct(psp * sh)}" inputmode="decimal" aria-label="Доля продавца, %"><i>%</i></label>
                    <input type="range" class="sz-pay-range" name="pay_seller_pct" min="0" max="100" step="any" value="${Math.round(sh * 10000) / 100}" data-pay-range aria-label="Сколько комиссии платёжной системы платит продавец">
                    <label class="sz-pay-sm"><input data-pay-b value="${pct(psp * (1 - sh))}" inputmode="decimal" aria-label="Доля покупателя, %"><i>%</i></label></div>
                  <div class="sz-pay-who"><span><i class="is-s"></i>продавец</span><span>покупатель<i class="is-b"></i></span></div></div>
              </div>
              <div class="sz-pay-sum"><b class="sz-pay-h">Кто сколько платит</b>
                <div class="sz-pay-r"><span>Цена товара</span><span data-pv-buyer>${rubR(buyerPrice)}</span></div>
                <div class="sz-pay-r"><span>Комиссия RESET <small><span data-fee-pct>${fee}</span>%</small></span><span data-pv-fee>−${rubR(feeAmt)}</span></div>
                <div class="sz-pay-r"><span><i class="is-s"></i>Платёжная система, доля продавца</span><span data-pv-psp>${pspS > 0.004 ? '−' : ''}${rubR(pspS)}</span></div>
                <div class="sz-pay-r is-tot"><span>Продавец получит</span><span data-pv-net>${rubR(buyerPrice - feeAmt - pspS)}</span></div>
                <div class="sz-pay-r is-mute"><span><i class="is-b"></i>Покупатель заплатит</span><span data-pv-pay>${rubR(buyerPrice + buyerPrice * psp / 100 * (1 - sh))}</span></div>
              </div></div>`;
            })()}
            <input type="hidden" name="discount_pct" value="${p.discount_pct > 0 && p.discount_until > Date.now() ? p.discount_pct : ''}"><input type="hidden" name="discount_until" value="${p.discount_until > Date.now() ? new Date(p.discount_until + 3 * 3600000).toISOString().slice(0, 16) : ''}">
            <div class="sz-field" data-only="manual link" ${type === 'manual' || type === 'link' ? '' : 'hidden'}><span>Количество</span>
              <div class="sz-seg"><label><input type="radio" name="stock_mode" value="unlimited" ${p.stock_mode !== 'limited' ? 'checked' : ''}><span>Без ограничений ∞</span></label><label><input type="radio" name="stock_mode" value="limited" ${p.stock_mode === 'limited' ? 'checked' : ''}><span>Ограничено</span></label></div>
              <input name="stock_limit" value="${p.stock_limit ?? ''}" inputmode="numeric" placeholder="Сколько штук можно продать" class="sz-w200"></div>
            <div class="sz-field" data-only="auto" ${type === 'auto' ? '' : 'hidden'}><span>Количество</span>
              <div class="sz-ro">Сколько строк (ключей, кодов) загрузите на шаге «Выдача», столько и продадим. Сейчас доступно <b>${p.stock?.free || 0}</b>, продано ${p.stock?.sold || 0}.</div></div>
            <label class="sz-chk" data-low-stock ${type === 'auto' || p.stock_mode === 'limited' ? '' : 'hidden'}><input type="checkbox" name="low_stock_on" value="1" ${p.low_stock_on !== 0 ? 'checked' : ''}><span>Уведомить, когда останется меньше</span><input name="low_stock_n" value="${p.low_stock_n || 10}" inputmode="numeric" class="sz-w80" aria-label="Порог"><span>шт.</span></label>

            <div class="sz-field"><span>Параметры ${tip('Варианты товара (издание, срок, регион) и поля, которые заполняет покупатель. Порядок здесь = порядок на странице товара.')}</span>
              <div class="sz-params" data-params-list></div>
              <input type="hidden" name="params_json" value="${JSON.stringify(p.params || [])}" data-params-json>
              <button type="button" class="sz-btn sz-btn-line" data-param-add>${I.plus} Добавить параметр</button></div>

          </section>

          <section class="sz-card sz-step" data-step="2" hidden>
            ${locTabs('ins')}
            ${LOCALES.map(([l], i) => html`<label class="sz-field" data-loc-pane="ins:${l}" ${i ? 'hidden' : ''}><span>Инструкция покупателю${l === 'ru' ? '' : html` <em>${l.toUpperCase()}</em>`}</span>
              <small class="sz-muted">Что покупателю делать с товаром, по шагам: как активировать ключ, что прислать в чат. Срок выдачи и кнопку «Помощь с товаром» сайт показывает сам. Если оставить поле пустым, покупатель увидит пример, который сейчас написан в поле серым.</small>
              <textarea name="${l === 'ru' ? 'instruction' : `instruction_${l}`}" rows="5" maxlength="1000" data-count="1000" ${l === 'ru' ? raw(`data-default-auto="${DEFAULT_INSTRUCTION.auto}" data-default-manual="${DEFAULT_INSTRUCTION.manual}" placeholder="${DEFAULT_INSTRUCTION[type]}" data-ins`) : ''}>${l === 'ru' ? p.instruction || '' : loc(l, 'instruction')}</textarea></label>`)}

            <div data-only="auto" ${type === 'auto' ? '' : 'hidden'}>
              <div class="sz-card-h">${I.key} Склад ${!isNew ? html`<span class="sz-kstat">Загружено ${p.stock.total} · Доступно <b>${p.stock.free}</b> · Продано ${p.stock.sold}</span>` : ''}</div>
              ${sp ? html`<div class="sz-vstock">${sp.variants.map((v) => { const s = p.byVariant?.[variantKey(sp, v)] || { free: 0 }; return html`<span class="${s.free ? '' : 'is-out'}">${v.name}: <b>${s.free}</b>${s.free ? '' : ' — нет в наличии'}</span>`; })}</div>` : ''}
              <label class="sz-field"><span>Добавить строки</span><small class="sz-muted">Одна строка = один товар (ключ, логин:пароль, ссылка). Повторы пропустим. До ${KEYS_PER_UPLOAD} строк за раз.</small>
                <textarea name="keys" rows="5" placeholder="XXXX-XXXX-XXXX&#10;YYYY-YYYY-YYYY" spellcheck="false" class="sz-mono" data-keys-input></textarea></label>
              <div class="sz-keys-file"><label class="sz-btn sz-btn-line">${I.clip} Загрузить из файла<input type="file" accept=".txt,.csv,text/plain,text/csv" hidden data-keys-file></label><small class="sz-muted">.txt — строка = товар; .csv — берём первый столбец</small><small class="sz-keys-n" data-keys-count></small></div>
              ${sp ? html`<label class="sz-field sz-inline"><span>Для варианта «${sp.name}»</span><select name="keys_variant"><option value="">Любой вариант</option>${variantKeys.map(([k, n]) => html`<option value="${k}">${n}</option>`)}</select></label>` : ''}
              ${p.freeKeys?.length ? html`<details class="sz-klist"><summary>Строки в наличии (${p.stock.free}) ${I.chevD}</summary>
                <div class="sz-klist-acts"><a href="/seller/products/${p.id}/stock.txt" data-no-spa download>Скачать .txt</a>
                  <button type="button" data-api="/seller/products/${p.id}/stock/clear" data-confirm="Удалить все непроданные строки склада?" class="sz-danger">Очистить склад</button></div>
                <ul>${p.freeKeys.map((k) => html`<li data-key-row><code>${k.value.length > 8 ? `${k.value.slice(0, 4)}••••${k.value.slice(-4)}` : '••••'}</code>${k.variant ? html`<small>${variantKeys.find(([x]) => x === k.variant)?.[1] || ''}</small>` : ''}
                  <button type="button" class="sz-ibtn" data-key-del="/seller/products/${p.id}/stock/${k.id}/delete" aria-label="Удалить строку">${I.x}</button></li>`)}</ul></details>` : ''}
            </div>

            <div class="sz-field" data-only="manual" ${type === 'manual' ? '' : 'hidden'}><span>Режим подтверждения доставки</span>
              <div class="sz-choice">
                <label><input type="radio" name="manual_mode" value="automatic_manual" ${p.manual_mode !== 'full_manual' ? 'checked' : ''}><span><b>${MANUAL_MODE.automatic_manual}</b><small>Через 24 часа после оплаты система сама отметит заказ доставленным. Кнопки «Доставлено» у вас не будет. Подходит, если вы всегда успеваете в срок.</small></span></label>
                <label><input type="radio" name="manual_mode" value="full_manual" ${p.manual_mode === 'full_manual' ? 'checked' : ''}><span><b>${MANUAL_MODE.full_manual}</b><small>Вы сами нажимаете «Доставлено» в чате заказа, когда всё готово.</small></span></label>
              </div>
              <small class="sz-muted">У покупателя нет кнопки «Получил»: он не подтверждает заказ. Деньги приходят на баланс через 48 часов после доставки, если покупатель не открыл спор. Режим фиксируется в заказе в момент оплаты.</small>
              ${sp ? html`<small class="sz-muted">Инструкции для каждого варианта «${sp.name}» задаются в окне параметра (шаг 2).</small>` : ''}</div>
          </section>
          <div class="sz-step-foot"><button type="button" class="sz-btn sz-btn-ghost" data-step-prev hidden>${I.chevL} Назад</button><button type="button" class="sz-btn sz-btn-ink" data-step-next>Дальше ${I.chevR}</button></div>
        </div>

        <aside class="sz-ed-side">
          <div class="sz-card sz-ed-panel">
            <div class="sz-ed-cap">Карточка товара</div>
            <div class="sz-ed-st">${isNew ? pill({ label: 'Новый', tone: 'gray' }) : stPill(p)}<small class="sz-muted" data-saved>${isNew ? 'Ещё не сохранён' : `Последнее сохранение: ${fmtDT(p.updated_at)}`}</small></div>
            <div class="sz-ed-pv"><div class="sz-pv-img" data-pv-img>${p.image ? html`<img src="${p.image}" alt="">` : I.img}</div><div><b data-pv-title>${isNew ? 'Название товара' : p.title}</b><span data-pv-price>${rubR(buyerPrice)}</span><small>${catName || ''}</small></div></div>
            <ul class="sz-need" data-need>${[['title', 'Название'], ['category', 'Категория'], ['description', 'Описание'], ['price', 'Цена от 10 ₽']].map(([k, t]) => html`<li data-need-item="${k}" class="${m.some((x) => x.startsWith(t.toLowerCase().split(' ')[0])) ? '' : 'is-ok'}">${I.check}${t}</li>`)}</ul>
            <button class="sz-btn sz-btn-main sz-wide" type="submit" name="action" value="publish" data-publish>${p.mod_status === 'blocked' ? 'Отправить на проверку' : p.mod_status === 'review' ? 'Сохранить' : p.status === 'active' ? 'Сохранить и оставить в продаже' : 'Опубликовать'}</button>
            ${p.status === 'active' || p.mod_status ? '' : html`<button class="sz-btn sz-btn-ink sz-wide" type="submit" name="action" value="save">Сохранить изменения</button>`}
            <div class="sz-ed-row">
              ${!isNew && p.status === 'active' ? html`<a class="sz-btn sz-btn-ghost" href="/p/${p.slug}" target="_blank" rel="noopener" data-no-spa>${I.ext} На сайте</a>` : ''}
            </div>
            ${!isNew && p.status !== 'draft' ? html`<button class="sz-btn sz-btn-ghost sz-wide" type="submit" name="action" value="draft" data-confirm="Перенести товар в черновики? Он пропадёт с сайта, пока вы не опубликуете его снова.">В черновик</button>` : ''}
          </div>
        </aside>
      </form>
      <template data-param-tpl>
        <form class="sz-form sz-pform" data-param-form>
          <h2 class="sz-h2" data-pf-title>Добавление параметра</h2>
          <div class="sz-row2"><label class="sz-field"><span>Тип</span><select name="type">${Object.entries(PARAM_TYPES).map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select></label>
            <label class="sz-field"><span>Название</span><input name="name" maxlength="60" placeholder="Например, Издание" required></label></div>
          <div class="sz-pf-flags">
            <label class="sz-chk"><input type="checkbox" name="required"><span>Обязательный</span></label>
            <label class="sz-chk" data-pf-choice><input type="checkbox" name="hide_price"><span>Скрыть цену варианта</span></label>
            <label class="sz-chk" data-pf-split><input type="checkbox" name="split"><span>Раздельное содержимое ${tip('Для каждого варианта свой склад (автовыдача) или своя инструкция (ручная выдача).')}</span></label>
          </div>
          <div class="sz-pf-qty" data-pf-qty hidden>
            <p class="sz-muted">Покупатель вписывает, сколько заплатит или сколько получит, а второе поле сайт считает сам. Цена = количество × цена за единицу. Быстрые суммы округлим до шага.</p>
            <div class="sz-row2"><label class="sz-field"><span>Что получает покупатель</span><input name="q_unit" maxlength="30" placeholder="Например, подписчиков или млн $"></label>
              <label class="sz-field"><span>Цена за 1 единицу, ₽</span><input name="q_rate" inputmode="decimal" placeholder="0,9"></label></div>
            <div class="sz-row3"><label class="sz-field"><span>Минимум</span><input name="q_min" inputmode="decimal" placeholder="100"></label>
              <label class="sz-field"><span>Максимум</span><input name="q_max" inputmode="decimal" placeholder="100000"></label>
              <label class="sz-field"><span>Шаг</span><input name="q_step" inputmode="decimal" placeholder="1"></label></div>
            <label class="sz-field"><span>Быстрые суммы, ₽ <em>через запятую, до 6</em></span><input name="q_presets" placeholder="200, 500, 1000"></label>
          </div>
          <label class="sz-field" data-pf-text><span>Подсказка в поле</span><input name="placeholder" maxlength="120" placeholder="Например, логин PSN"></label>
          <div class="sz-field" data-pf-choice><span>Варианты</span>
            <div class="sz-pf-vars" data-pf-vars></div>
            <button type="button" class="sz-btn sz-btn-line" data-pf-var-add>${I.plus} Вариант</button></div>
          <div class="sz-pf-pv"><span class="sz-pf-pv-h">${I.eye} Так увидит покупатель</span><div data-pf-pv></div></div>
          <p class="sz-err" data-pf-err hidden></p>
          <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-ghost" data-modal-close>Отмена</button><button type="submit" class="sz-btn sz-btn-main">Сохранить параметр</button></div>
        </form>
      </template>`,
  });
}
