// Админка: рабочее место поддержки (одна очередь: покупатели, продавцы, споры), возвраты, шаблоны ответов.
import { db, now, orderNo, newId } from '../db.js';
import { html, raw } from '../html.js';
import * as S from '../seller.js';
import * as SUP from '../seller-support.js';
import { replyToTicket } from '../support.js';
import { DISPUTE_REASONS, saveChatImage } from '../buyer.js';
import { setting } from '../settings.js';
import { config } from '../config.js';
import * as AC from './core.js';
import { adminV2, form, formBig, send, back, str, params, paginate, dateRange, dateInputs, resetLink, device } from './index.js';
import { chatHtml, orderMoney, refundModal, doRefund, supportSay, OST } from './ops.js';
import { curSwitch, pageHead, A, I, rub, fmtDT, pill, copyId, empty, pager, qs, tabs, kv, modalTpl, reasonField, staffChip, tip, thumb, timeShort, toggle } from './ui.js';

const TYPE = { buyer: { label: 'Покупатель', tone: 'blue' }, seller: { label: 'Продавец', tone: 'orange' }, dispute: { label: 'Спор', tone: 'red' }, refund: { label: 'Возврат', tone: 'red' }, chat: { label: 'Переписка', tone: 'gray' } };
const TPL_KIND = { all: 'для всех', buyer: 'покупателю', seller: 'продавцу', dispute: 'спор' };
const KIND_TPL = { buyer: ['all', 'buyer'], seller: ['all', 'seller'], dispute: ['all', 'dispute', 'buyer'], refund: ['all', 'dispute', 'buyer'], chat: ['all', 'dispute', 'buyer', 'seller'] };

// Все обращения одной очередью. state: us — ждут нашего ответа, client — ждём клиента, done — решены
function cases() {
  const out = [];
  const caseMap = Object.fromEntries(db.prepare('SELECT * FROM admin_cases').all().map((c) => [c.ref, c]));
  const disputeTickets = new Set(db.prepare('SELECT ticket_id FROM order_disputes WHERE ticket_id IS NOT NULL').all().map((x) => x.ticket_id));
  for (const t of db.prepare('SELECT t.*, (SELECT MAX(created_at) FROM ticket_replies r WHERE r.ticket_id = t.id) AS replied FROM tickets t ORDER BY created_at DESC LIMIT 1000').all()) {
    if (disputeTickets.has(t.id)) continue;
    const ref = `ticket:${t.id}`; const c = caseMap[ref];
    const topic = /^\[([^\]]{1,60})\]/.exec(t.message)?.[1] || 'Вопрос';
    out.push({ ref, type: 'buyer', name: t.email, sub: topic, preview: t.message.replace(/^\[[^\]]*\]\s*/, ''), lastIn: t.created_at, lastOut: t.replied || 0, last: Math.max(t.created_at, t.replied || 0), c, userId: t.user_id, orderId: t.order_id });
  }
  for (const s of db.prepare(`SELECT st.id, st.name, MAX(CASE WHEN m.sender = 'seller' THEN m.created_at END) AS lin, MAX(CASE WHEN m.sender = 'support' THEN m.created_at END) AS lout,
      (SELECT body FROM store_support x WHERE x.store_id = st.id ORDER BY id DESC LIMIT 1) AS preview FROM store_support m JOIN stores st ON st.id = m.store_id GROUP BY st.id`).all()) {
    if (!s.lin) continue;
    const ref = `seller:${s.id}`;
    out.push({ ref, type: 'seller', name: s.name, sub: 'Чат продавца', preview: s.preview, lastIn: s.lin, lastOut: s.lout || 0, last: Math.max(s.lin, s.lout || 0), c: caseMap[ref], storeId: s.id });
  }
  for (const d of db.prepare(`SELECT d.*, o.store_id, o.amount, st.name AS store_name, u.email,
      MAX(COALESCE((SELECT MAX(created_at) FROM order_messages m WHERE m.order_id = d.order_id AND m.sender IN ('buyer','seller')), 0),
        COALESCE((SELECT MAX(created_at) FROM case_msgs c WHERE c.order_id = d.order_id AND c.sender != 'support'), 0)) AS lin,
      MAX(COALESCE((SELECT MAX(created_at) FROM order_messages m WHERE m.order_id = d.order_id AND m.kind = 'support'), 0),
        COALESCE((SELECT MAX(created_at) FROM case_msgs c WHERE c.order_id = d.order_id AND c.sender = 'support'), 0)) AS lout,
      (SELECT body FROM order_messages m WHERE m.order_id = d.order_id AND m.sender != 'system' ORDER BY id DESC LIMIT 1) AS preview
    FROM order_disputes d JOIN orders o ON o.id = d.order_id LEFT JOIN stores st ON st.id = o.store_id LEFT JOIN users u ON u.id = d.user_id ORDER BY d.created_at DESC LIMIT 1000`).all()) {
    const ref = `dispute:${d.order_id}`; const lin = Math.max(d.created_at, d.lin || 0);
    out.push({ ref, type: d.kind === 'refund' ? 'refund' : 'dispute', name: `№ ${orderNo(d.order_id)} · ${d.store_name || 'RESET'}`, sub: DISPUTE_REASONS[d.reason] || d.reason, preview: d.preview || d.text || DISPUTE_REASONS[d.reason],
      lastIn: lin, lastOut: d.lout || 0, last: Math.max(lin, d.lout || 0), c: caseMap[ref], orderId: d.order_id, dispute: d, closed: d.status !== 'open' });
  }
  for (const x of out) {
    const doneAt = x.c?.done_at || 0;
    x.state = x.closed || (doneAt && doneAt >= x.lastIn) ? 'done' : x.lastOut >= x.lastIn ? 'client' : 'us';
    x.wait = x.state === 'us' ? now() - Math.max(x.lastIn, x.lastOut && x.lastOut < x.lastIn ? x.lastIn : x.lastIn) : 0;
    x.assignee = x.c?.assignee || null; x.folder = x.c?.folder || null;
  }
  return out;
}
// разбор 22: в чью пользу решён спор — коротко, для списка и карточки спора
const VERDICT = { buyer: ['В пользу покупателя', 'v-buyer'], seller: ['В пользу продавца', 'v-seller'], closed: ['Закрыт без возврата', 'v-closed'] };
const verdictOf = (x) => (x.dispute && x.dispute.status !== 'open' ? VERDICT[x.dispute.status] || ['Закрыт', 'v-closed'] : null);
const waitText = (ms) => { const m = Math.floor(ms / 60_000); return m < 60 ? `${m} мин` : m < 1440 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${Math.floor(m / 1440)} дн`; };

function thread(x) {
  if (x.type === 'buyer') {
    const t = db.prepare('SELECT * FROM tickets WHERE id = ?').get(x.ref.slice(7));
    const reps = db.prepare('SELECT * FROM ticket_replies WHERE ticket_id = ? ORDER BY id').all(t.id);
    return [{ sender: 'buyer', body: t.message.replace(/^\[[^\]]*\]\s*/, ''), created_at: t.created_at }, ...reps.map((r) => ({ sender: 'system', kind: 'support', body: r.body, images: r.images, created_at: r.created_at, note: r.sent_at ? 'Отправлено на почту' : r.error ? 'Письмо не ушло — почта не настроена' : '' }))];
  }
  if (x.type === 'seller') return db.prepare('SELECT * FROM store_support WHERE store_id = ? ORDER BY id').all(x.storeId).map((m) => ({ sender: m.sender === 'support' ? 'system' : 'seller', kind: m.sender === 'support' ? 'support' : null, body: m.body, images: m.images, created_at: m.created_at }));
  return db.prepare('SELECT * FROM order_messages WHERE order_id = ? ORDER BY id').all(x.orderId);
}


// DEMO: показательная переписка по спору, чтобы было видно, как работает разделённый диалог (только предпросмотр, см. LAUNCH-TODO)
function demoDispute(orderId) {
  if (!config.demo || db.prepare('SELECT 1 FROM case_msgs WHERE order_id = ?').get(orderId)) return;
  const d = db.prepare('SELECT * FROM order_disputes WHERE order_id = ?').get(orderId);
  if (!d || d.status !== 'open' || db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender != 'system'").get(orderId).n > 2) return;
  const t0 = d.created_at - 50 * 60_000; const at = (min) => t0 + min * 60_000;
  const chat = [['buyer', 'Здравствуйте. Ввёл ключ в PS Store, пишет «Этот код уже использован».', 0], ['seller', 'Добрый день! По нашей базе ключ выдан только вам. Аккаунт точно турецкий?', 6],
    ['buyer', 'Да, турецкий. Другие ключи на нём активировал без проблем. Ошибка та же.', 11], ['seller', 'Странно. Могу проверить у поставщика, но это займёт время.', 19],
    ['buyer', 'Ждать не хочу, открываю спор. Нужен либо рабочий ключ, либо деньги назад.', 48]];
  const ins = db.prepare('INSERT INTO order_messages (order_id, sender, body, created_at) VALUES (?,?,?,?)');
  for (const [who, body, m] of chat) ins.run(orderId, who, body, at(m));
  if (!d.text) db.prepare('UPDATE order_disputes SET text = ? WHERE order_id = ?').run('Ключ не активируется: «Этот код уже использован». Продавец ключ не заменил.', orderId);
  AC.sideSay(orderId, 'buyer', 'support', 'Здравствуйте! Я разбираюсь с вашим спором. Пришлите, пожалуйста, скриншот ошибки целиком, чтобы было видно дату и время активации.', null, at(60));
  AC.sideSay(orderId, 'buyer', 'buyer', 'Скрин отправил в общий чат. Активировал вчера около 21:00 по Москве, сразу после покупки.', null, at(72));
  AC.sideSay(orderId, 'buyer', 'buyer', 'Сколько ждать решения?', null, at(95));
  AC.sideSay(orderId, 'seller', 'support', 'Добрый день. Покупатель пишет, что ключ уже был активирован до него. Откуда ключ и мог ли он попасть к кому-то ещё?', null, at(61));
  AC.sideSay(orderId, 'seller', 'seller', 'Ключи из одной партии от поставщика, 20 штук, остальные рабочие. Покупателю выдавал только этот.', null, at(80));
  AC.sideSay(orderId, 'seller', 'seller', 'Если подтвердится, готов заменить ключ, чтобы не делать возврат.', null, at(82));
}

// Поле ответа с шаблонами («/» или кнопка)
const composer = (ref, ret, tpls, action, ph, extra = '', quick = []) => html`<form class="ad-ws-comp ${quick.length ? 'has-quick' : ''}" method="post" action="${action}" data-ws-comp>${quick.length ? html`<div class="ad-quick">${quick.map(([t, body]) => html`<button type="button" class="ad-fill" data-fill="${body}">${t}</button>`)}</div>` : ''}
  <input type="hidden" name="ref" value="${ref}"><input type="hidden" name="ret" value="${ret}">${extra}
  <div class="ad-tpl-pop" data-tpl-pop hidden>${tpls.map((t) => html`<button type="button" class="ad-tpl-i" data-tpl="${t.body}" data-tpl-k="${t.title.toLowerCase()}"><b>${t.title} <small class="ad-tpl-kind">${TPL_KIND[t.kind] || ''}</small></b><span>${t.body}</span></button>`)}<a class="ad-tpl-all" href="/admin/templates">Изменить шаблоны</a></div>
  <button type="button" class="sz-ibtn" data-tpl-btn data-tip="Шаблоны ответов (или «/» в поле)" aria-label="Шаблоны">${A.tpl}</button>
  <button type="button" class="sz-ibtn" data-imgs-btn data-tip="Фото (или вставьте Ctrl+V)" aria-label="Прикрепить фото">${I.clip}</button><input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden data-imgs-file><input type="hidden" name="images" value="" data-imgs-val><div class="ad-imgs-prev" data-imgs-prev hidden></div>
  <textarea name="body" rows="1" maxlength="2000" data-grow data-fill-to ${setting('support_slash_templates') ? 'data-slash' : ''} placeholder="${ph}"></textarea>
  <button class="sz-btn sz-btn-main ad-send" aria-label="Отправить" data-tip="Отправить (Ctrl+Enter)">${I.send}</button></form>`;

const QUICK = {
  buyer: [['Скриншот ошибки', 'Пришлите, пожалуйста, скриншот ошибки целиком, чтобы было видно дату и время.'], ['Видео активации', 'Если можно, запишите короткое видео: как вводите ключ и какая ошибка появляется.'], ['Срок решения', 'Спасибо! Разбираемся, ответим в течение 24 часов. Деньги за заказ пока заморожены и никуда не денутся.']],
  seller: [['Откуда товар', 'Добрый день. Откуда этот товар и выдавался ли он кому-то ещё? Пришлите подтверждение от поставщика, если есть.'], ['Предложить замену', 'Можете заменить товар покупателю? Если да, отправьте новый в чат заказа, и мы закроем спор.'], ['Срок ответа', 'Пожалуйста, ответьте в течение 24 часов. Без ответа спор решим по имеющимся данным.']],
};
// Спор: две колонки — личная переписка с покупателем и с продавцом; вкладка «Общий чат заказа» — что видят обе стороны
function disputeCenter(req, x, base, L, tpls, open) {
  const d = x.dispute; const ref = x.ref; const peek = x.type === 'chat'; const view = (peek ? req.query.view !== 'split' : req.query.view === 'common') ? 'common' : 'split';
  const ret = qs(base, { ...L, open: ref });
  const who = { buyer: x.dispute.email || 'Покупатель', seller: x.dispute.store_name || 'Продавец' };
  const col = (side) => {
    const ms = AC.sideMsgs(x.orderId, side);
    const waits = ms.length && ms[ms.length - 1].sender !== 'support';
    const list = ms.map((m) => (m.sender === 'support' ? { sender: 'system', kind: 'support', body: m.body, created_at: m.created_at, actor: m.actor, images: m.images } : { sender: side, body: m.body, created_at: m.created_at, images: m.images }));
    return html`<div class="ad-side-col t-${side}">
      <div class="ad-side-h"><span class="ad-q-ava t-${side}">${side === 'buyer' ? I.user : I.store}</span><span><b>${AC.SIDES[side]}</b><small>${who[side]}</small></span>
        ${waits ? html`<em class="ad-side-wait">ждёт ответа</em>` : ''}</div>
      ${chatHtml(list, { side, legend: false, empty: side === 'buyer' ? 'Напишите покупателю: что нужно для проверки.' : 'Спросите продавца, что он выдал и откуда товар.' })}
      ${open ? composer(ref, peek ? qs(base, { ...L, open: ref, view: 'split' }) : ret, tpls, '/admin/support/side', side === 'buyer' ? (peek ? 'Покупателю на почту (продавец не видит)' : 'Покупателю (продавец не видит)') : (peek ? 'Продавцу в его чат с поддержкой' : 'Продавцу (покупатель не видит)'), html`<input type="hidden" name="side" value="${side}">`, QUICK[side]) : ''}
    </div>`;
  };
  const common = db.prepare('SELECT * FROM order_messages WHERE order_id = ? ORDER BY created_at, id').all(x.orderId);
  // разбор 25: в счётчике только сообщения людей; «Заказ завершён» и другие статусы — не сообщения
  const nMsg = common.filter((m) => m.sender !== 'system' || m.kind === 'support').length;
  const retC = qs(base, { ...L, open: ref, view: peek ? '' : 'common' }); const retS = qs(base, { ...L, open: ref, view: peek ? 'split' : '' });
  return html`${peek ? html`<div class="ad-claim"><div class="ad-claim-r"><span class="ad-claim-l">Переписка по заказу</span><small>Спора нет. Вы видите то же, что покупатель и продавец, и можете написать им.</small></div></div>` : html`<div class="ad-claim"><div class="ad-claim-r"><span class="ad-claim-l">Причина спора</span><b>${DISPUTE_REASONS[d.reason] || d.reason}</b><small>открыт ${fmtDT(d.created_at)} · деньги продавца заморожены до решения</small></div>
    ${d.text ? html`<div class="ad-claim-r"><span class="ad-claim-l">Покупатель написал</span><q>${d.text}</q></div>` : ''}</div>`}
    <nav class="ad-view-sw"><a href="${retS}" data-view-sw="split" class="${view === 'split' ? 'is-on' : ''}">Раздельно: покупатель и продавец</a><a href="${retC}" data-view-sw="common" class="${view === 'common' ? 'is-on' : ''}" data-tip="Только сообщения, без статусов заказа">Общий чат заказа <i>${nMsg}</i></a></nav>
    <div class="ad-split" data-view="split" ${view === 'split' ? '' : raw('hidden')}>${col('buyer')}${col('seller')}</div>
    <div class="ad-common" data-view="common" ${view === 'common' ? '' : raw('hidden')}>${chatHtml(common)}${open ? composer(ref, retC, tpls, '/admin/support/reply', 'В общий чат заказа — увидят обе стороны') : ''}</div>
    ${!open ? html`<div class="ad-ws-closed">${I.check} ${x.c?.outcome || 'Спор закрыт'}</div>` : ''}`;
}

const SP = ['type', 'state', 'q', 'open', 'mine', 'view', 'f'];
adminV2.get('/support', (req, res) => {
  const P = params(req.query, SP); const base = '/admin/support';
  const all = cases(); const sla = Number(setting('support_sla_minutes')) * 60_000;
  const byType = (x) => !P.type || (P.type === 'dispute' ? ['dispute', 'refund'].includes(x.type) : x.type === P.type);
  const FL = AC.folders(); const byFolderOf = (x, id) => (id ? x.folder === id : !x.folder || !FL.some((f) => f.id === x.folder)); const fid = Number(P.f) || 0; const fOn = FL.find((f) => f.id === fid) || null;
  // Обращение в своём разделе видно только в этом разделе (и в поиске), в «Все/Покупатели/…» его нет
  const byFolder = (x) => byFolderOf(x, fOn?.id);
  const scoped = all.filter(fOn ? byFolder : (x) => byType(x) && byFolder(x)).filter((x) => !P.mine || x.assignee === req.user.email);
  const n = { us: scoped.filter((x) => x.state === 'us').length, client: scoped.filter((x) => x.state === 'client').length, done: scoped.filter((x) => x.state === 'done').length };
  const state = ['us', 'client', 'done'].includes(P.state) ? P.state : 'us';
  let list = scoped.filter((x) => x.state === state);
  const q = P.q.toLowerCase().replace(/^№\s*/, '');
  if (q) list = all.filter((x) => !P.mine || x.assignee === req.user.email).filter((x) => `${x.name} ${x.sub} ${x.preview || ''} ${x.ref}`.toLowerCase().includes(q));
  list.sort((a, b) => (state === 'us' ? a.lastIn - b.lastIn : b.last - a.last));
  const cur = all.find((x) => x.ref === P.open) || chatCase(P.open) || null;
  const L = { ...P, open: '' };
  const tc = (k) => all.filter((x) => (k ? (k === 'dispute' ? ['dispute', 'refund'].includes(x.type) : x.type === k) : true) && byFolderOf(x, null) && x.state === 'us').length;
  const fc = (id) => all.filter((x) => x.folder === id && x.state === 'us').length;
  const item = (x) => html`<a class="ad-q-i ${cur?.ref === x.ref ? 'is-on' : ''} ${x.state === 'us' && x.wait > sla ? 'is-late' : ''}" href="${qs(base, L, { open: x.ref })}">
    <span class="ad-q-ava t-${x.type}">${x.type === 'seller' ? I.store : x.type === 'buyer' ? I.user : A.scale}</span>
    <span class="ad-q-t"><span class="ad-q-r1"><b>${x.name}</b><time>${timeShort(x.last)}</time></span>
      <span class="ad-q-r2"><span class="ad-q-sub">${TYPE[x.type].label} · ${x.sub}</span>${verdictOf(x) ? html`<span class="ad-vpill ${verdictOf(x)[1]}">${verdictOf(x)[0]}</span>` : ''}${x.state === 'us' ? html`<span class="ad-q-wait" data-tip="Ждёт ответа">${waitText(x.wait)}</span>` : ''}</span>
      <span class="ad-q-p">${x.assignee ? html`<i class="ad-dot c-${AC.staffOf(x.assignee).color}" data-tip="${AC.staffOf(x.assignee).nick}"></i>` : ''}${(x.preview || '').slice(0, 90)}</span></span></a>`;
  const center = cur ? caseView(req, cur, base, L) : html`<div class="ad-ws-empty"><div class="ad-ws-empty-in">${A.head}<b>Выберите обращение слева</b><p>Сверху — те, кто ждёт дольше всех. Ответили клиенту — обращение уходит во «Ждём клиента». Клиент написал снова — возвращается наверх.</p>
      ${html`<button type="button" class="sz-btn sz-btn-line ad-ws-new" data-modal-open="peekchat">${I.search} Посмотреть переписку по заказу</button>
      ${modalTpl('peekchat', 'Переписка по заказу', html`<p class="sz-muted">Откроется общий чат покупателя и продавца по заказу. Можно написать в него или лично каждой стороне. Если по заказу есть спор, откроется спор.</p>
        <label class="sz-field"><span>Номер заказа</span><input name="no" required inputmode="numeric" maxlength="20" placeholder="Например: 223106182" autocomplete="off"></label>`, '/admin/support/chat/find', 'Открыть переписку')}
      <button type="button" class="sz-btn sz-btn-line ad-ws-new" data-modal-open="newdisp">${A.scale} Открыть спор самостоятельно</button>
      ${modalTpl('newdisp', 'Открыть спор по заказу', html`<p class="sz-muted">Обычно спор открывает покупатель. Откройте сами, если покупатель написал в поддержку, а не в спор, или вы заметили проблему. Деньги продавца заморозятся до решения. Продавец увидит в чате заказа строку «По заказу открыт спор», покупатель её не видит.</p>
        <label class="sz-field"><span>Номер заказа</span><input name="no" required inputmode="numeric" maxlength="20" placeholder="Например: 223106182" autocomplete="off"></label>
        <label class="sz-field"><span>Причина</span><select name="why">${Object.entries(DISPUTE_REASONS).map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select></label>
        <label class="sz-field"><span>Что случилось <small class="sz-muted">— необязательно, видит только поддержка</small></span><textarea name="text" rows="3" maxlength="1000" data-grow placeholder="Например: покупатель написал на почту, что ключ не активируется"></textarea></label>`, '/admin/support/dispute/new', 'Открыть спор')}`}</div></div>`;
  send(req, res, { title: P.type === 'dispute' ? 'Споры' : 'Обращения', active: P.type === 'dispute' ? 'disputes' : 'support', bare: true, body: html`
    <div class="ad-ws ${cur ? 'has-open' : ''} ${cur && ['dispute', 'refund'].includes(cur.type) ? 'is-dispute' : ''}">
      <aside class="ad-ws-q">
<div class="ad-ws-top"><form class="ad-ws-search" method="get" action="${base}"><input type="hidden" name="type" value="${P.type}"><input type="hidden" name="mine" value="${P.mine}"><input type="hidden" name="state" value="${P.state}">
          <label class="sz-search-in">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Почта, № заказа, текст" data-debounce aria-label="Поиск обращений"></label></form>
        <a href="${qs(base, { ...L, mine: P.mine ? '' : '1' })}" class="ad-mine ${P.mine ? 'is-on' : ''}" role="checkbox" aria-checked="${P.mine ? 'true' : 'false'}" data-tip="Фильтр: показать только обращения, которые взяли вы (или решили сами)"><i>${I.check}</i>Мои</a></div>
        <nav class="ad-chips">${[['', 'Все'], ['buyer', 'Покупатели'], ['seller', 'Продавцы'], ['dispute', 'Споры']].map(([k, t]) => html`<a href="${qs(base, { ...L, type: k, f: '' })}" class="ad-chip-f ${!fOn && P.type === k ? 'is-on' : ''}">${t}${tc(k) ? html`<i>${tc(k)}</i>` : ''}</a>`)}
          ${FL.map((f) => html`<a href="${qs(base, { ...L, type: '', f: String(f.id) })}" class="ad-chip-f is-folder ${fOn?.id === f.id ? 'is-on' : ''}" data-tip="Свой раздел">${A.folder}${f.name}${fc(f.id) ? html`<i>${fc(f.id)}</i>` : ''}</a>`)}
          <button type="button" class="ad-chip-f ad-chip-add" data-modal-open="folders" data-tip="Свои разделы: создать, переименовать, удалить" aria-label="Свои разделы">${I.plus}</button></nav>
        ${modalTpl('folders', 'Свои разделы', html`<p class="sz-muted">Например «Ждут проверки отзыва». Обращение переносят в раздел кнопкой «Раздел» в его шапке. Оно пропадает из общих списков и живёт в разделе, пока его не вернут.</p>
          ${FL.length ? html`<div class="ad-fold-list">${FL.map((f) => html`<div class="ad-fold-row"><input name="name_${f.id}" value="${f.name}" maxlength="40" aria-label="Название раздела"><button class="sz-btn sz-btn-ghost ad-danger" name="del" value="${f.id}" formnovalidate data-confirm="Удалить раздел «${f.name}»? Обращения из него вернутся в общие списки.">Удалить</button></div>`)}</div>` : ''}
          <label class="sz-field"><span>Новый раздел</span><input name="name" maxlength="40" placeholder="Например: Ждут проверки отзыва" autocomplete="off"></label>
          <input type="hidden" name="ret" value="${qs(base, L)}">`, '/admin/support/folders', 'Сохранить')}
        <nav class="ad-ws-tabs">${[['us', 'Ждут ответа', n.us], ['client', 'Ждём клиента', n.client], ['done', 'Решённые', n.done]].map(([k, t, c]) => html`<a href="${qs(base, { ...L, state: k })}" class="${state === k ? 'is-on' : ''}">${t} <i>${c}</i></a>`)}</nav>
        <div class="ad-q">${list.length ? list.slice(0, 200).map(item) : html`<p class="sz-muted ad-q-empty">${q ? 'Ничего не нашли' : state === 'us' ? 'Все ответы отправлены 🎉' : 'Пусто'}</p>`}</div>
      </aside>
      ${center}
      <span class="sz-rz" data-rz="list" aria-hidden="true"></span><span class="sz-rz" data-rz="side" aria-hidden="true"></span>
    </div>` });
});

function caseView(req, x, base, L) {
  if (['dispute', 'refund'].includes(x.type)) demoDispute(x.orderId);
  const msgs = thread(x); const ref = x.ref; const me = req.user.email;
  // разбор 28: в любом чате доступны все шаблоны; подходящие этому чату — сверху
  const rel = KIND_TPL[x.type] || []; const tpls = AC.templates().map((t, i) => ({ ...t, i })).sort((a, b) => (rel.includes(b.kind) - rel.includes(a.kind)) || a.i - b.i);
  const nts = AC.notes(ref);
  let ctx = ''; let steps = []; let head = '';
  if (x.type === 'buyer') {
    const t = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ref.slice(7));
    const u = t.user_id ? db.prepare('SELECT * FROM users WHERE id = ?').get(t.user_id) : null;
    const o = t.order_id ? db.prepare('SELECT * FROM orders WHERE id = ?').get(t.order_id) : null;
    head = html`<a href="${u ? `/admin/users/${u.id}` : `mailto:${t.email}`}">${t.email}</a>`;
    ctx = html`<section class="ad-ws-box"><h3>Клиент</h3>${kv([['Почта', t.email], ['Аккаунт', u ? html`<a href="/admin/users/${u.id}">открыть</a>` : 'без аккаунта'], ['Покупок', u ? db.prepare('SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND paid_at IS NOT NULL').get(u.id).n : '—'],
      o ? ['Заказ', html`<a href="/admin/orders/${o.id}">№ ${orderNo(o.id)}</a> · ${pill(OST[o.status] || { label: o.status, tone: 'gray' })}`] : null])}<p class="sz-muted ad-small">Ответ уходит письмом на почту клиента.</p></section>`;
    steps = [['Прочитайте вопрос', 'Тема и текст слева.', true], ['Ответьте клиенту', 'Можно шаблоном: наберите «/» в поле ответа.', x.lastOut > 0], ['Нажмите «Решено»', 'Если клиент напишет снова, обращение вернётся в очередь.', x.state === 'done']];
  } else if (x.type === 'seller') {
    const s = db.prepare('SELECT s.*, u.email FROM stores s JOIN users u ON u.id = s.owner_user_id WHERE s.id = ?').get(x.storeId);
    head = html`<a href="/admin/sellers/${s.id}">${s.email}</a>`;
    ctx = html`<section class="ad-ws-box"><h3>Продавец</h3>${kv([['Магазин', html`<a href="/admin/sellers/${s.id}">${s.name}</a>`], ['Владелец', s.email], ['Баланс', rub(S.balance(s).available)], ['Открытых споров', db.prepare("SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND status = 'dispute'").get(s.id).n]])}<p class="sz-muted ad-small">Ответ придёт продавцу в «Чаты → Поддержка».</p></section>`;
    steps = !msgs.length ? [['Напишите продавцу', 'Сообщение придёт ему в «Чаты → Поддержка». Вся переписка с магазином хранится здесь.', false]] : [['Прочитайте вопрос', '', true], ['Ответьте продавцу', 'Шаблоны — через «/».', x.lastOut >= x.lastIn], ['Нажмите «Решено»', '', x.state === 'done']];
  } else {
    const d = x.dispute; const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(x.orderId); const v = S.orderView(o);
    const asked = (side) => AC.sideMsgs(o.id, side).some((m) => m.sender === 'support');
    const outcome = x.type === 'chat' ? null : x.c?.outcome || (d.status !== 'open' ? 'Спор закрыт' : null);
    head = html`<a href="/admin/orders/${o.id}">Заказ № ${v.number}</a> · ${rub(o.amount)}`;
    const bs = db.prepare(`SELECT COUNT(*) AS orders, SUM(CASE WHEN status IN ('dispute','refunding','refunded') THEN 1 ELSE 0 END) AS disp FROM orders WHERE user_id = ? AND paid_at IS NOT NULL`).get(o.user_id) || {};
    const bWon = db.prepare("SELECT COUNT(*) AS n FROM order_disputes WHERE user_id = ? AND status = 'buyer'").get(o.user_id).n;
    const ss = o.store_id ? db.prepare(`SELECT COUNT(*) AS orders, SUM(CASE WHEN status IN ('dispute','refunding','refunded') THEN 1 ELSE 0 END) AS disp FROM orders WHERE store_id = ? AND paid_at IS NOT NULL`).get(o.store_id) : {};
    const sLost = o.store_id ? db.prepare("SELECT COUNT(*) AS n FROM order_disputes d JOIN orders o ON o.id = d.order_id WHERE o.store_id = ? AND d.status = 'buyer'").get(o.store_id).n : 0;
    const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
    const hist = db.prepare("SELECT * FROM admin_audit WHERE target_id = ? ORDER BY created_at DESC, id DESC LIMIT 8").all(o.id);
    const given = html`<section class="ad-ws-box ad-given"><h3>Что выдано покупателю</h3>${v.delivery ? html`<div class="ad-given-v"><pre class="ad-pre">${v.delivery.value}</pre><button type="button" class="sz-btn sz-btn-line ad-btn-xs" data-copy="${v.delivery.value}">Копировать</button></div>
      <small class="sz-muted">${o.delivered_at ? `Выдано ${fmtDT(o.delivered_at)}` : ''}${v.deliveryType ? ` · ${{ auto: 'автовыдача', manual: 'вручную', link: 'по ссылке' }[v.deliveryType] || ''}` : ''}</small>` : html`<p class="sz-muted">Товар ещё не выдан.</p>`}</section>`;
    ctx = html`${given}<section class="ad-ws-box"><h3>Стороны ${tip('Помогает решить быстрее: часто ли покупатель спорит и часто ли у продавца проблемы.')}</h3>
        <div class="ad-sides2"><a href="/admin/users/${o.user_id}"><small>Покупатель</small><b>${bs.orders || 0} заказов</b><span>споров ${bs.disp || 0} (${pct(bs.disp || 0, bs.orders)}), выиграл ${bWon}</span></a>
          ${o.store_id ? html`<a href="/admin/sellers/${o.store_id}"><small>Продавец</small><b>${ss.orders || 0} продаж</b><span>споров ${ss.disp || 0} (${pct(ss.disp || 0, ss.orders)}), проиграл ${sLost}</span></a>` : ''}</div></section>
      <section class="ad-ws-box"><h3>Заказ</h3><div class="ad-ws-prod">${thumb(v.image)}<span><b>${v.title}</b><small>${v.variant || ''}</small></span></div>${orderMoney(o)}
        ${kv([['Покупатель', html`<a href="/admin/users/${o.user_id}">${x.dispute.email || '—'}</a>`], ['Магазин', html`<a href="/admin/sellers/${o.store_id}">${x.dispute.store_name}</a>`], ['Доставлен', o.delivered_at ? fmtDT(o.delivered_at) : 'нет']])}
</section>
      ${hist.length ? html`<section class="ad-ws-box"><h3>Действия команды по заказу</h3><ul class="ad-feed ad-feed-s">${hist.map((h) => html`<li>${staffChip(h.actor)}<span class="ad-clip">${h.action}</span><time>${fmtDT(h.created_at)}</time></li>`)}</ul></section>` : ''}`;
    steps = [['Прочитайте и ответьте покупателю', 'Левая колонка. Продавец этого не видит.', asked('buyer')],
      ['Спросите продавца', 'Правая колонка. Покупатель этого не видит.', asked('seller')],
      ['Проверьте, что выдано', 'Блок «Что выдано» справа и вкладка «Общий чат заказа».', asked('seller') && asked('buyer')],
      ['Примите решение', outcome || 'Кнопки ниже.', d.status !== 'open']];
  }
  const done = x.state === 'done'; const isDispute = ['dispute', 'refund', 'chat'].includes(x.type); const peek = x.type === 'chat';
  if (peek) steps = [['Прочитайте общий чат заказа', 'Его видят покупатель и продавец.', true], ['Напишите, если нужно', 'В общий чат — увидят оба. На вкладке «Раздельно» — лично покупателю (на почту) или продавцу (в его чат с поддержкой).', false]];
  const open = isDispute && x.dispute.status === 'open';
  const assignee = x.assignee ? AC.staffOf(x.assignee) : null;
  return html`<section class="ad-ws-chat">
      <header class="ad-ws-h"><a class="sz-ibtn ad-ws-back" href="${qs(base, L)}" aria-label="К списку">${I.chevL}</a>
        <div class="ad-ws-ht"><b>${x.name}</b><span>${pill(TYPE[x.type])} ${head}</span></div>
        <div class="ad-ws-acts">
          ${AC.folders().length ? html`<form method="post" action="/admin/support/folder" class="ad-fold-mv"><input type="hidden" name="ref" value="${ref}"><input type="hidden" name="ret" value="${qs(base, { ...L, open: ref })}">
            <label class="ad-fold-sel ${x.folder ? 'is-on' : ''}" data-tip="Перенести в свой раздел">${A.folder}<select name="folder" data-autosubmit aria-label="Раздел"><option value="">${x.folder ? 'Вернуть в общие' : 'Раздел'}</option>${AC.folders().map((f) => html`<option value="${f.id}" ${x.folder === f.id ? 'selected' : ''}>${f.name}</option>`)}</select></label></form>` : ''}
          <form method="post" action="/admin/support/assign"><input type="hidden" name="ref" value="${ref}"><input type="hidden" name="ret" value="${qs(base, { ...L, open: ref })}">
            ${assignee ? html`<button class="ad-who c-${assignee.color}" name="to" value="${x.assignee === me ? '' : me}" data-tip="${x.assignee === me ? 'Отпустить' : 'Взять себе'}"><i></i>${assignee.nick}</button>` : html`<button class="sz-btn sz-btn-ghost" name="to" value="${me}">Взять себе</button>`}</form>
          ${!isDispute ? html`<form method="post" action="/admin/support/done"><input type="hidden" name="ref" value="${ref}"><input type="hidden" name="ret" value="${qs(base, { ...L, open: ref })}">
            ${done ? html`<button class="sz-btn sz-btn-line" name="v" value="0">Открыть снова</button>` : html`<button class="sz-btn sz-btn-ink" name="v" value="1">${I.check} Решено</button>`}</form>` : ''}
        </div></header>
      ${isDispute ? disputeCenter(req, x, base, L, tpls, open) : html`${chatHtml(msgs, { legend: false, duo: true })}
      ${composer(ref, qs(base, { ...L, open: ref }), tpls, '/admin/support/reply', x.type === 'buyer' ? 'Ответ на почту клиента, «/» — шаблоны' : 'Ответ продавцу. «/» — шаблоны')}`}
    </section>
    <aside class="ad-ws-side">
      ${isDispute && !open ? html`<section class="ad-ws-box ad-vbox ${verdictOf(x)[1]}"><small>Спор решён</small><b>${verdictOf(x)[0]}</b>${x.c?.outcome ? html`<p>${x.c.outcome.replace(/^Решено в пользу (покупателя|продавца):?\s*/, '').replace(/^Закрыт без возврата:?\s*/, '') || ''}</p>` : x.dispute.status === 'closed' ? html`<p>Покупатель сам закрыл спор: вопрос решён.</p>` : ''}${x.c?.assignee ? html`<span class="ad-vwho">${staffChip(x.c.assignee)}${x.dispute.closed_at ? html`<time>${fmtDT(x.dispute.closed_at)}</time>` : ''}</span>` : x.dispute.closed_at ? html`<time>${fmtDT(x.dispute.closed_at)}</time>` : ''}</section>` : ''}
      <section class="ad-ws-box"><h3>Что делать</h3><ol class="ad-todo">${steps.map(([t, s, ok], i) => html`<li class="${ok ? 'is-done' : steps.findIndex((z) => !z[2]) === i ? 'is-now' : ''}"><i>${ok ? I.check : i + 1}</i><span><b>${t}</b>${s ? html`<small>${s}</small>` : ''}</span></li>`)}</ol>
        ${peek ? '' : open ? html`<div class="ad-decide"><button type="button" class="sz-btn sz-btn-ink" data-modal-open="win-buyer">В пользу покупателя</button><button type="button" class="sz-btn sz-btn-line" data-modal-open="win-seller">В пользу продавца</button><button type="button" class="sz-btn sz-btn-ghost ad-decide-close" data-modal-open="win-close">Закрыть спор без возврата</button></div>
          ${refundModal(db.prepare('SELECT * FROM orders WHERE id = ?').get(x.orderId), `/admin/support/dispute/${x.orderId}`, 'win-buyer')}
          ${modalTpl('win-seller', 'Закрыть спор в пользу продавца', html`<p class="sz-muted">Деньги продавца разморозятся, заказ вернётся в прежний статус. Покупатель и продавец увидят решение в чате.</p>${reasonField('Почему (увидят обе стороны)', ['Товар выдан верно, он рабочий', 'Покупатель не прислал доказательств', 'Покупатель не отвечал больше суток', 'Проблема на стороне покупателя'], 'Поддержка проверила заказ: товар выдан верно, нарушений со стороны продавца нет.')}`, `/admin/support/dispute/${x.orderId}/seller`, 'Закрыть спор')}
          ${modalTpl('win-close', 'Закрыть спор без возврата', html`<p class="sz-muted">Для случаев, когда спор уже не нужен: стороны договорились сами или покупатель открыл его по ошибке. Деньги не возвращаются, у продавца они разморозятся, заказ вернётся в прежний статус.</p>
            <div class="ad-close-why">${['Решили сами, без поддержки', 'Покупатель открыл спор по ошибке', 'Покупатель сам попросил закрыть'].map((t, i) => html`<label class="sz-radio"><input type="radio" name="why" value="${t}" ${i ? '' : 'checked'}><span>${t}</span></label>`)}</div>
            <label class="sz-field"><span>Комментарий (необязательно, увидят обе стороны)</span><textarea name="reason" rows="2" maxlength="300" data-grow></textarea></label>`, `/admin/support/dispute/${x.orderId}/close`, 'Закрыть спор')}` : ''}${isDispute && !open ? (x.dispute.status === 'buyer' ? html`<p class="sz-muted ad-small ad-reopen-n">Решено возвратом денег покупателю, поэтому отменить решение нельзя: деньги уже ушли. Если нужно разобраться ещё раз, напишите сторонам в чат — спор останется в «Решённых».</p>`
          : html`<button type="button" class="sz-btn sz-btn-ink ad-reopen" data-modal-open="reopen">${A.undo || I.back} Отменить решение и открыть спор снова</button>
          ${modalTpl('reopen', 'Открыть спор снова', html`<p class="sz-muted">Решение «${x.c?.outcome || 'Спор закрыт'}» отменится. Деньги продавца снова заморозятся, заказ вернётся в статус «Спор», а спор — в «Ждут ответа». Обе стороны увидят это в чате заказа.</p>${reasonField('', ['Нашлись новые обстоятельства', 'Решение приняли по ошибке', 'Покупатель прислал доказательства'], 'Нужно разобраться ещё раз.')}`, `/admin/support/dispute/${x.orderId}/reopen`, 'Открыть спор снова')}`) : ''}</section>
      ${ctx}
      <section class="ad-ws-box"><h3>Заметки команды ${tip('Видят только сотрудники.')}</h3>
        ${nts.map((nn) => html`<div class="ad-note">${staffChip(nn.actor)}<time>${fmtDT(nn.created_at)}${nn.edited_at ? ' · изменено' : ''}</time><p>${nn.body}</p>
          ${nn.actor === me || AC.isOwner?.(me) ? html`<details class="ad-note-ed"><summary>Изменить</summary><form method="post" action="/admin/support/note/${nn.id}" class="ad-say"><input type="hidden" name="ret" value="${qs(base, { ...L, open: ref })}"><textarea name="body" rows="2" maxlength="2000" required data-grow>${nn.body}</textarea><button class="sz-btn sz-btn-line" name="act" value="save">Сохранить</button><button class="sz-btn sz-btn-ghost ad-danger" name="act" value="del" formnovalidate data-confirm="Удалить заметку?">Удалить</button></form></details>` : ''}</div>`)}
        <form method="post" action="/admin/support/note" class="ad-say"><input type="hidden" name="ref" value="${ref}"><input type="hidden" name="ret" value="${qs(base, { ...L, open: ref })}"><textarea name="body" rows="1" maxlength="2000" required data-grow placeholder="Заметка для коллег"></textarea><button class="sz-btn sz-btn-line">${I.plus}</button></form></section>
    </aside>`;
}

// Разбор 28: фото в ответе поддержки — data:-картинки из браузера, сохраняем как в чатах сайта
const takeImages = (req) => { let a = []; try { a = JSON.parse(String(req.body.images || '[]')); } catch {} return (Array.isArray(a) ? a : []).slice(0, 5).map((u) => saveChatImage(u, 3_000_000)).filter(Boolean); };
const retOf = (req) => (String(req.body.ret || '').startsWith('/admin/') ? String(req.body.ret) : '/admin/support');
// Разбор 25: «Посмотреть переписку по № заказа» — заказ без спора открывается как спор, но без решения: общий чат и личные сообщения сторонам
function chatCase(ref) {
  if (String(ref || '').startsWith('seller:')) { // разбор 27: переписка с магазином открывается и из карточки продавца, даже если он ещё не писал
    const st = db.prepare('SELECT id, name FROM stores WHERE id = ?').get(ref.slice(7)); if (!st) return null;
    const c = db.prepare('SELECT * FROM admin_cases WHERE ref = ?').get(ref);
    return { ref, type: 'seller', name: st.name, sub: 'Чат продавца', storeId: st.id, c, assignee: c?.assignee || null, state: 'client', lastIn: 0, lastOut: 0, last: 0 };
  }
  const id = String(ref || '').startsWith('chat:') ? ref.slice(5) : null; if (!id) return null;
  const o = db.prepare('SELECT o.*, st.name AS store_name, u.email FROM orders o LEFT JOIN stores st ON st.id = o.store_id LEFT JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(id); if (!o) return null;
  const c = db.prepare('SELECT * FROM admin_cases WHERE ref = ?').get(ref);
  return { ref, type: 'chat', name: `№ ${orderNo(o.id)} · ${o.store_name || 'RESET'}`, sub: 'Переписка по заказу', orderId: o.id, storeId: o.store_id, c, assignee: c?.assignee || null, state: 'us', lastIn: 0, lastOut: 0,
    dispute: { order_id: o.id, email: o.email, store_name: o.store_name || 'RESET', status: 'open', reason: null, created_at: o.created_at } };
}
const findCase = (ref) => cases().find((x) => x.ref === ref) || chatCase(ref);
adminV2.post('/support/reply', formBig, async (req, res) => {
  const x = findCase(str(req.body.ref, 80)); const body = str(req.body.body, 2000); const ret = retOf(req); const imgs = takeImages(req);
  if (!x || (!body && !imgs.length)) return back(res, ret, null, 'Напишите текст ответа или добавьте фото.');
  if (x.type === 'buyer') await replyToTicket(x.ref.slice(7), body, imgs).catch(() => false);
  else if (x.type === 'seller') { SUP.supportReply(x.storeId, body, imgs); S.event(x.storeId, 'support', 'Ответ поддержки', (body || 'Фото').slice(0, 140)); }
  else supportSay(req, x.orderId, body, imgs);
  if (!x.assignee) AC.setCase(x.ref, { assignee: req.user.email });
  back(res, ret, 'sent');
});
adminV2.post('/support/side', formBig, (req, res) => {
  const x = findCase(str(req.body.ref, 80)); const body = str(req.body.body, 2000); const side = req.body.side === 'seller' ? 'seller' : 'buyer'; const ret = retOf(req); const imgs = takeImages(req);
  if (!x?.orderId || (!body && !imgs.length)) return back(res, ret, null, 'Напишите текст ответа или добавьте фото.');
  AC.sideSay(x.orderId, side, 'support', body, req.user.email, now(), imgs);
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(x.orderId);
  if (x.type === 'chat' && o) { // спора нет — личное сообщение уходит туда, где сторона его увидит
    const no = orderNo(o.id);
    if (side === 'seller' && o.store_id) { SUP.supportReply(o.store_id, `По заказу № ${no}: ${body}`, imgs); S.event(o.store_id, 'support', 'Ответ поддержки', (body || 'Фото').slice(0, 140)); }
    if (side === 'buyer') {
      const u = o.user_id ? db.prepare('SELECT email FROM users WHERE id = ?').get(o.user_id) : null;
      if (u?.email) { const tid = newId('tkt'); db.prepare("INSERT INTO tickets (id, user_id, email, order_id, message, status, created_at) VALUES (?,?,?,?,?,'answered',?)").run(tid, o.user_id, u.email, o.id, `[Поддержка написала] По заказу № ${no}`, now()); replyToTicket(tid, body, imgs).catch(() => false); }
    }
    if (!x.assignee) AC.setCase(x.ref, { assignee: req.user.email });
    return back(res, ret, 'sent');
  }
  if (side === 'seller' && o?.store_id) S.event(o.store_id, 'support', `Поддержка по спору № ${orderNo(o.id)}`, (body || 'Фото').slice(0, 140), o.id);
  if (!x.assignee) AC.setCase(x.ref, { assignee: req.user.email });
  back(res, ret, 'sent');
});
adminV2.post('/support/done', form, (req, res) => {
  const x = findCase(str(req.body.ref, 80)); const ret = retOf(req);
  if (!x) return res.redirect(ret);
  const on = req.body.v === '1';
  AC.setCase(x.ref, { done_at: on ? now() : null, ...(on && !x.assignee ? { assignee: req.user.email } : {}) });
  AC.audit(req, on ? 'Закрыл обращение' : 'Открыл обращение снова', { area: 'support', type: 'case', id: x.ref, label: x.name });
  back(res, on ? ret.replace(/([?&])open=[^&]*/, '$1') : ret, on ? 'done' : 'reopened');
});
adminV2.post('/support/folders', form, (req, res) => {
  const del = Number(req.body.del) || 0;
  if (del) { AC.delFolder(del); AC.audit(req, 'Удалил раздел обращений', { area: 'support', type: 'folder', id: String(del) }); return back(res, retOf(req).replace(/([?&])f=[^&]*/, '$1'), 'saved'); }
  for (const f of AC.folders()) { const nm = str(req.body[`name_${f.id}`], 40); if (nm && nm !== f.name) AC.renameFolder(f.id, nm); }
  const name = str(req.body.name, 40);
  if (name) { AC.addFolder(name); AC.audit(req, 'Создал раздел обращений', { area: 'support', type: 'folder', label: name }); }
  back(res, retOf(req), 'saved');
});
adminV2.post('/support/folder', form, (req, res) => {
  const ref = str(req.body.ref, 80); const id = Number(req.body.folder) || null;
  const f = id ? AC.folders().find((x) => x.id === id) : null;
  AC.setCase(ref, { folder: f ? f.id : null });
  res.redirect(retOf(req));
});
adminV2.post('/support/assign', form, (req, res) => {
  const ref = str(req.body.ref, 80); const to = str(req.body.to, 120) || null;
  AC.setCase(ref, { assignee: to && AC.isAdminEmail(to) ? to : null });
  res.redirect(retOf(req));
});
adminV2.post('/support/note/:id', form, (req, res) => {
  const n = db.prepare('SELECT * FROM admin_notes WHERE id = ?').get(Number(req.params.id)); const ret = retOf(req);
  if (!n) return back(res, ret, null, 'Заметка не найдена.');
  if (n.actor !== req.user.email && !(AC.isOwner?.(req.user.email))) return back(res, ret, null, 'Менять можно только свои заметки.');
  if (req.body.act === 'del') { db.prepare('DELETE FROM admin_notes WHERE id = ?').run(n.id); return back(res, ret, 'deleted'); }
  const body = str(req.body.body, 2000); if (!body) return back(res, ret, null, 'Пустая заметка.');
  db.prepare('UPDATE admin_notes SET body = ?, edited_at = ? WHERE id = ?').run(body, Date.now(), n.id);
  back(res, ret, 'saved');
});
adminV2.post('/support/note', form, (req, res) => { if (str(req.body.body)) AC.addNote(str(req.body.ref, 80), req.user.email, req.body.body); back(res, retOf(req), 'note'); });

// Решение спора (12.15): в пользу покупателя — возврат (полный или частичный), в пользу продавца — закрыть и разморозить
adminV2.post('/support/dispute/:id/refund', form, (req, res) => {
  const ret = `/admin/support?type=dispute&open=dispute:${req.params.id}`;
  const r = doRefund(req, req.params.id);
  if (!r.ok) return back(res, ret, null, r.error);
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  db.prepare("UPDATE order_disputes SET status = 'buyer' WHERE order_id = ?").run(o.id);
  AC.setCase(`dispute:${o.id}`, { done_at: now(), outcome: `Решено в пользу покупателя: возврат ${o.refund_amount} ₽`, ...(findCase(`dispute:${o.id}`)?.assignee ? {} : { assignee: req.user.email }) });
  back(res, ret, 'refund');
});
// Разбор 14: «Закрыть спор без возврата» — решили миром или открыт по ошибке: без победителя, деньги продавца размораживаются
const closeDispute = (neutral) => (req, res) => {
  const ret = `/admin/support?type=dispute&open=dispute:${req.params.id}`;
  const d = db.prepare('SELECT * FROM order_disputes WHERE order_id = ?').get(req.params.id);
  const reason = neutral ? [str(req.body.why, 80), str(req.body.reason, 300)].filter(Boolean).join('. ') : str(req.body.reason, 300) || 'Поддержка проверила заказ: товар выдан верно, нарушений со стороны продавца нет.';
  if (!d || d.status !== 'open') return back(res, ret, null, 'Спор уже закрыт.');
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(d.order_id);
  const prev = ['delivered', 'completed', 'paid'].includes(d.prev_status) ? d.prev_status : 'delivered';
  db.prepare('UPDATE order_disputes SET status = ? WHERE order_id = ?').run(neutral ? 'closed' : 'seller', d.order_id);
  db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?').run(prev, now(), d.order_id, 'dispute');
  db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, kind) VALUES (?, 'system', ?, ?, 'support')").run(d.order_id, neutral ? `Поддержка: спор закрыт без возврата. ${reason}` : `Поддержка: спор закрыт в пользу продавца. ${reason}`, now());
  if (o.store_id) S.event(o.store_id, 'dispute', neutral ? 'Спор закрыт без возврата' : 'Спор закрыт в вашу пользу', reason, o.id);
  AC.setCase(`dispute:${d.order_id}`, { ...(findCase(`dispute:${d.order_id}`)?.assignee ? {} : { assignee: req.user.email }), done_at: now(), outcome: neutral ? `Закрыт без возврата${reason ? `: ${reason}` : ''}` : `Решено в пользу продавца${reason ? `: ${reason}` : ''}` });
  AC.audit(req, neutral ? 'Закрыл спор без возврата' : 'Закрыл спор в пользу продавца', { area: 'disputes', type: 'order', id: d.order_id, label: `№ ${orderNo(d.order_id)}`, reason });
  back(res, ret, 'done');
};
adminV2.post('/support/dispute/:id/seller', form, closeDispute(false));
adminV2.post('/support/dispute/:id/close', form, closeDispute(true));
// Разбор 22: открыть спор из раздела «Споры» по номеру заказа — дальше то же, что кнопка в карточке заказа
adminV2.post('/support/chat/find', form, (req, res) => {
  const no = String(req.body.no || '').replace(/\D/g, '').slice(0, 20);
  const o = no ? db.prepare('SELECT id FROM orders').all().find((x) => String(orderNo(x.id)) === no) : null;
  if (!o) return back(res, '/admin/support', null, `Заказ № ${no || '—'} не найден. Проверьте номер.`);
  const d = db.prepare('SELECT 1 FROM order_disputes WHERE order_id = ?').get(o.id);
  res.redirect(d ? `/admin/support?type=dispute&open=dispute:${o.id}&view=common` : `/admin/support?open=chat:${o.id}`);
});
adminV2.post('/support/dispute/new', form, (req, res) => {
  const no = String(req.body.no || '').replace(/\D/g, '').slice(0, 20);
  const o = no ? db.prepare('SELECT id FROM orders').all().find((x) => String(orderNo(x.id)) === no) : null;
  if (!o) return back(res, '/admin/support?type=dispute', null, `Заказ № ${no || '—'} не найден. Проверьте номер.`);
  res.redirect(307, `/admin/orders/${o.id}/dispute`); // 307 — тот же POST с теми же полями
});
// Разбор 20: отменить своё решение — спор снова открыт (кроме возврата денег: их уже не вернуть назад)
adminV2.post('/support/dispute/:id/reopen', form, (req, res) => {
  const ret = `/admin/support?type=dispute&open=dispute:${req.params.id}`;
  const d = db.prepare('SELECT * FROM order_disputes WHERE order_id = ?').get(req.params.id);
  if (!d) return back(res, ret, null, 'Спор не найден.');
  if (d.status === 'open') return back(res, ret, null, 'Спор и так открыт.');
  if (d.status === 'buyer') return back(res, ret, null, 'По этому спору уже вернули деньги покупателю — отменить нельзя.');
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(d.order_id);
  if (!o || ['refunding', 'refunded'].includes(o.status)) return back(res, ret, null, 'По заказу уже оформлен возврат — открыть спор снова нельзя.');
  const reason = str(req.body.reason, 300) || 'Нужно разобраться ещё раз.';
  const t = now();
  db.prepare("UPDATE order_disputes SET status = 'open', closed_at = NULL, prev_status = ?, created_at = ? WHERE order_id = ?").run(o.status === 'dispute' ? d.prev_status : o.status, t + 1, d.order_id); // +1 мс: спор снова в «Ждут ответа»
  db.prepare("UPDATE orders SET status = 'dispute', updated_at = ? WHERE id = ?").run(t, d.order_id);
  db.prepare("INSERT INTO order_messages (order_id, sender, body, created_at, kind) VALUES (?, 'system', ?, ?, 'support')").run(d.order_id, `Поддержка открыла спор снова: ${reason}`, t);
  if (o.store_id) S.event(o.store_id, 'dispute', 'Спор открыт снова', reason, o.id);
  AC.setCase(`dispute:${d.order_id}`, { done_at: null, outcome: null, assignee: req.user.email });
  AC.audit(req, 'Отменил решение и открыл спор снова', { area: 'disputes', type: 'order', id: d.order_id, label: `№ ${orderNo(d.order_id)}`, reason });
  back(res, ret, 'reopenedDispute');
});

// ---------- Возвраты: кому и сколько вернули, отправлены ли деньги ----------
adminV2.get('/refunds', (req, res) => {
  const P = params(req.query, ['tab', 'q', 'from', 'to', 'store', 'kind', 'who', 'amin', 'amax', 'page', 'size']); const base = '/admin/refunds'; const [a, b] = dateRange(P);
  const tab = P.tab === 'sent' ? 'sent' : 'todo';
  let list = db.prepare(`SELECT o.*, s.name AS store_name, u.email, (SELECT note FROM store_refunds r WHERE r.order_id = o.id ORDER BY id DESC LIMIT 1) AS note,
      (SELECT created_at FROM store_refunds r WHERE r.order_id = o.id ORDER BY id DESC LIMIT 1) AS refunded_at
    FROM orders o LEFT JOIN stores s ON s.id = o.store_id LEFT JOIN users u ON u.id = o.user_id WHERE o.refund_amount IS NOT NULL ORDER BY refunded_at DESC`).all()
    .filter((o) => (o.refunded_at || o.updated_at) >= a && (o.refunded_at || o.updated_at) <= b);
  // Разбор 11.35: фильтры — магазин, полный/частичный, кто оформил, сумма
  const whoOf = (o) => (/^Решение поддержки/.test(o.note || '') || !o.store_id ? 'support' : 'seller');
  if (P.store) list = list.filter((o) => o.store_id === P.store);
  if (P.kind === 'full') list = list.filter((o) => o.refund_amount >= o.amount); if (P.kind === 'part') list = list.filter((o) => o.refund_amount < o.amount);
  if (P.who) list = list.filter((o) => whoOf(o) === P.who);
  if (P.amin) list = list.filter((o) => o.refund_amount >= Number(P.amin)); if (P.amax) list = list.filter((o) => o.refund_amount <= Number(P.amax));
  const rstores = db.prepare('SELECT DISTINCT s.id, s.name FROM orders o JOIN stores s ON s.id = o.store_id WHERE o.refund_amount IS NOT NULL ORDER BY s.name').all();
  const n = { todo: list.filter((o) => !o.refund_sent_at).length, sent: list.filter((o) => o.refund_sent_at).length };
  list = list.filter((o) => (tab === 'sent' ? o.refund_sent_at : !o.refund_sent_at));
  const q = P.q.toLowerCase().replace(/^№\s*/, '');
  if (q) list = list.filter((o) => `${orderNo(o.id)} ${o.email} ${o.store_name}`.toLowerCase().includes(q));
  const d = paginate(list, P); const Q = { ...P, page: '' };
  send(req, res, { title: 'Возвраты', active: 'refunds', body: html`${pageHead('Возвраты', curSwitch(req), 'Здесь все заказы, по которым покупателю вернули деньги. Сумма уже списана с продавца. Переведите деньги покупателю через платёжную систему и нажмите «Отправил».')}
    ${tabs(base, [['', 'Нужно отправить покупателю', n.todo], ['sent', 'Отправлены', n.sent]], tab === 'sent' ? 'sent' : '')}
    <form class="sz-filters" method="get" action="${base}"><input type="hidden" name="tab" value="${P.tab}"><label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Номер заказа, почта покупателя, магазин" data-debounce aria-label="Поиск"></label>
      <select name="store" data-autosubmit data-search aria-label="Магазин"><option value="">Все магазины (${rstores.length})</option>${rstores.map((x) => html`<option value="${x.id}" ${P.store === x.id ? 'selected' : ''}>${x.name}</option>`)}</select>
      <select name="kind" data-autosubmit aria-label="Какой возврат"><option value="">Полный и частичный</option><option value="full" ${P.kind === 'full' ? 'selected' : ''}>Только полный</option><option value="part" ${P.kind === 'part' ? 'selected' : ''}>Только частичный</option></select>
      <select name="who" data-autosubmit aria-label="Кто оформил"><option value="">Кто оформил: все</option><option value="seller" ${P.who === 'seller' ? 'selected' : ''}>Продавец сам</option><option value="support" ${P.who === 'support' ? 'selected' : ''}>Поддержка (спор)</option></select>
      <span class="ad-range" data-tip="Сумма от и до"><input name="amin" value="${P.amin}" inputmode="decimal" placeholder="Сумма от" data-debounce aria-label="Сумма от"><span>—</span><input name="amax" value="${P.amax}" inputmode="decimal" placeholder="до" data-debounce aria-label="Сумма до"></span>
      ${dateInputs(P)}${resetLink(`${base}${P.tab ? `?tab=${P.tab}` : ''}`, Boolean(P.q || P.from || P.to || P.store || P.kind || P.who || P.amin || P.amax))}</form>
    ${d.list.length ? html`<div class="sz-card sz-table ad-t-refunds"><div class="sz-tr sz-th"><span>Заказ</span><span>Кому вернуть</span><span class="sz-num">Сумма</span><span>С кого списано</span><span>Почему</span><span></span></div>
      ${d.list.map((o) => html`<div class="sz-tr"><span class="sz-ord-n"><a href="/admin/orders/${o.id}"><b>№ ${orderNo(o.id)}</b></a><small>${fmtDT(o.refunded_at || o.updated_at)}</small></span>
        <a href="/admin/users/${o.user_id}">${o.email || '—'}</a><span class="sz-num"><b>${rub(o.refund_amount)}</b>${o.refund_amount < o.amount ? html`<small class="sz-muted">из ${rub(o.amount)}</small>` : ''}</span>
        ${o.store_id ? html`<a href="/admin/sellers/${o.store_id}">${o.store_name}</a>` : html`<span>RESET <small class="sz-muted">через Digiseller</small></span>`}<span class="ad-clip"><small class="ad-block sz-muted">${whoOf(o) === 'support' ? 'Поддержка' : 'Продавец'}</small>${(o.note || '—').replace(/^Решение поддержки:\s*/, '')}</span>
        <span class="sz-acts">${o.refund_sent_at ? html`<span class="sz-muted">отправлено ${fmtDT(o.refund_sent_at)}</span>` : html`<form method="post" action="/admin/refunds/${o.id}/sent" data-confirm="Деньги ${rub(o.refund_amount)} отправлены покупателю ${o.email || ''}?"><button class="sz-btn sz-btn-ink">${I.check} Отправил</button></form>`}</span></div>`)}</div>${pager(base, Q, d)}`
      : empty(I.refund, tab === 'sent' ? 'Пока ничего не отправляли' : 'Все возвраты отправлены', tab === 'sent' ? '' : 'Новые появятся, когда вы или продавец вернёте деньги по заказу.')}` });
});
adminV2.post('/refunds/:id/sent', form, (req, res) => {
  const r = S.completeRefund(req.params.id);
  if (r.ok) { const o = db.prepare('SELECT refund_amount FROM orders WHERE id = ?').get(req.params.id); AC.audit(req, `Отправил покупателю ${o.refund_amount} ₽`, { area: 'refunds', type: 'order', id: req.params.id, label: `№ ${orderNo(req.params.id)}` }); }
  back(res, '/admin/refunds', r.ok && 'sent', r.error);
});

// ---------- Шаблоны ответов ----------
const TKIND = { all: 'Всем', buyer: 'Покупателю', seller: 'Продавцу', dispute: 'Спор' };
// Разбор 11.36: как у продавца — тумблер вкл/выкл, разделы (кому), поиск, редактирование в окне
adminV2.get('/templates', (req, res) => {
  const P = params(req.query, ['k', 'q']); const base = '/admin/templates';
  const all = AC.templates(true); const cnt = (k) => all.filter((t) => !k || t.kind === k).length;
  let list = P.k ? all.filter((t) => t.kind === P.k) : all;
  const q = P.q.toLowerCase(); if (q) list = list.filter((t) => `${t.title} ${t.body}`.toLowerCase().includes(q));
  const formBody = (t) => html`<label class="sz-field"><span>Название</span><input name="title" value="${t?.title || ''}" placeholder="Например: Нужен номер заказа" required maxlength="60"></label>
    <label class="sz-field"><span>Кому</span><select name="kind">${Object.entries(TKIND).map(([k, v]) => html`<option value="${k}" ${(t?.kind || 'all') === k ? 'selected' : ''}>${v}</option>`)}</select></label>
    <label class="sz-field"><span>Текст ответа</span><textarea name="body" rows="5" maxlength="2000" required>${t?.body || ''}</textarea></label>`;
  send(req, res, { title: 'Шаблоны ответов', active: 'templates', body: html`${pageHead('Шаблоны ответов', html`<button type="button" class="sz-btn sz-btn-main" data-modal-open="tpl-new">${I.plus} Новый шаблон</button>`, 'В поле ответа наберите «/» и начните писать название — шаблон подставится. Выключенные шаблоны в «/» не показываются.')}
    ${modalTpl('tpl-new', 'Новый шаблон', formBody(null), '/admin/templates/new', 'Добавить')}
    <div class="sz-filters"><nav class="sz-seg">${[['', 'Все'], ...Object.entries(TKIND)].map(([k, t]) => html`<a href="${qs(base, { ...P, k })}" class="${P.k === k ? 'is-on' : ''}">${t} ${cnt(k)}</a>`)}</nav>
      <form method="get" action="${base}" class="sz-grow"><input type="hidden" name="k" value="${P.k}"><label class="sz-search-in">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Поиск по названию и тексту" data-debounce aria-label="Поиск"></label></form></div>
    ${list.length ? html`<div class="sz-card ad-tlist">${list.map((t) => html`<div class="ad-trow ${t.enabled ? '' : 'is-off'}">
        <form method="post" action="/admin/templates/${t.id}/on"><input type="hidden" name="on" value="0">${toggle('on', t.enabled, `data-autosubmit aria-label="Включить шаблон «${t.title}»"`)}</form>
        <span class="ad-trow-t"><b>/${t.title}</b><span class="ad-tag">${TKIND[t.kind] || 'Всем'}</span><small>${t.body}</small></span>
        <span class="sz-acts"><button type="button" class="sz-btn sz-btn-line" data-modal-open="tpl-${t.id}">Изменить</button></span>
        ${modalTpl(`tpl-${t.id}`, 'Шаблон ответа', html`${formBody(t)}<button class="sz-btn sz-btn-ghost ad-danger" formaction="/admin/templates/${t.id}/delete" formnovalidate data-confirm="Удалить шаблон «${t.title}»?">${I.trash} Удалить шаблон</button>`, `/admin/templates/${t.id}`, 'Сохранить')}</div>`)}</div>`
      : empty(A.tpl, q ? 'Ничего не нашли' : 'Шаблонов нет', 'Нажмите «Новый шаблон».')}` });
});
adminV2.post('/templates/:id/on', form, (req, res) => {
  const on = [].concat(req.body.on || []).includes('1');
  db.prepare('UPDATE reply_templates SET enabled = ? WHERE id = ?').run(on ? 1 : 0, Number(req.params.id));
  back(res, '/admin/templates', 'saved');
});
adminV2.post('/templates/:id', form, (req, res) => {
  const v = { title: str(req.body.title, 60), body: str(req.body.body, 2000), kind: TKIND[req.body.kind] ? req.body.kind : 'all' };
  if (!v.title || !v.body) return back(res, '/admin/templates', null, 'Заполните название и текст.');
  if (req.params.id === 'new') db.prepare('INSERT INTO reply_templates (title, body, kind, sort, created_at) VALUES (?,?,?,?,?)').run(v.title, v.body, v.kind, 0, now());
  else db.prepare('UPDATE reply_templates SET title = ?, body = ?, kind = ? WHERE id = ?').run(v.title, v.body, v.kind, Number(req.params.id));
  AC.audit(req, req.params.id === 'new' ? 'Добавил шаблон ответа' : 'Изменил шаблон ответа', { area: 'support', type: 'template', id: req.params.id, label: v.title });
  back(res, '/admin/templates', req.params.id === 'new' ? 'added' : 'saved');
});
adminV2.post('/templates/:id/delete', form, (req, res) => {
  const t = db.prepare('SELECT * FROM reply_templates WHERE id = ?').get(Number(req.params.id));
  if (t) { db.prepare('DELETE FROM reply_templates WHERE id = ?').run(t.id); AC.audit(req, 'Удалил шаблон ответа', { area: 'support', type: 'template', id: t.id, label: t.title, before: t }); }
  back(res, '/admin/templates', 'deleted');
});
