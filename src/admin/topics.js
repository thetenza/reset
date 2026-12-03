// Админка: «Темы обращений» (разбор 13). Кнопки «С чем помочь» в чате поддержки: для продавцов и для покупателей.
// У каждой темы — текст для поля ввода и ответственный сотрудник, чтобы вопрос сразу попадал к тому, кто в нём разбирается.
import { html } from '../html.js';
import { allTopics, DEFAULT_TOPICS } from '../support-topics.js';
import * as AC from './core.js';
import { adminV2, form, send, back, str } from './index.js';
import { pageHead, I } from './ui.js';

const WHO = { seller: 'Продавцам', buyer: 'Покупателям' };
const arr = (v) => [].concat(v ?? []).map((x) => String(x));

adminV2.get('/support/topics', (req, res) => {
  const staff = AC.staffList();
  const row = (t = {}) => html`<div class="ad-topic" data-reg>
    <input type="hidden" name="id" value="${t.id || ''}">
    <input name="label" value="${t.label || ''}" maxlength="40" placeholder="Название кнопки" aria-label="Название кнопки">
    <input name="text" value="${t.text || ''}" maxlength="120" placeholder="Текст в поле ввода (необязательно)" aria-label="Текст в поле ввода">
    <select name="staff" aria-label="Кто отвечает"><option value="">Любой сотрудник</option>${staff.map((s) => html`<option value="${s.email}" ${t.staff === s.email ? 'selected' : ''}>${s.nick || s.email}</option>`)}</select>
    <select name="show" aria-label="Показывать"><option value="1">Показывать</option><option value="0" ${t.hidden ? 'selected' : ''}>Скрыта</option></select>
    <button type="button" class="sz-ibtn ad-danger" data-reg-del data-tip="Убрать тему" aria-label="Убрать тему">${I.x}</button></div>`;
  const block = (who) => html`<form method="post" action="/admin/support/topics/${who}" class="sz-card ad-form ad-topics">
    <div class="ad-sec-h"><h2 class="sz-h2">${WHO[who]}</h2>${AC.content('support_topics')?.[who] ? html`<button class="sz-btn sz-btn-ghost" name="reset" value="1" data-confirm="Вернуть темы как были изначально?">Вернуть исходные</button>` : ''}</div>
    <div class="ad-topic ad-topic-h"><span>Кнопка</span><span>Подставится в поле ввода</span><span>Кто отвечает</span><span>Показ</span><span></span></div>
    <div class="ad-topic-list" data-regs>${allTopics(who).map(row)}</div>
    <template data-reg-tpl>${row({})}</template>
    <div class="sz-form-foot"><button type="button" class="sz-btn sz-btn-line" data-reg-add>${I.plus} Тема</button><button class="sz-btn sz-btn-main">Сохранить</button></div></form>`;
  send(req, res, { title: 'Темы обращений', active: 'topics', body: html`${pageHead('Темы обращений', '', 'Кнопки «С чем помочь» в чате поддержки. Человек выбирает тему, в поле ввода появляется заготовка, а обращение уходит сотруднику, который отвечает за эту тему.')}
    <div class="ad-topics-grid">${block('seller')}${block('buyer')}</div>` });
});

adminV2.post('/support/topics/:who', form, (req, res) => {
  const who = WHO[req.params.who] ? req.params.who : null; if (!who) return res.redirect('/admin/support/topics');
  const all = { ...(AC.content('support_topics') || {}) };
  if (req.body.reset) { delete all[who]; AC.saveContent('support_topics', all, req.user.email); AC.audit(req, `Темы обращений: вернул исходные (${WHO[who]})`, { area: 'support', type: 'content', label: 'Темы обращений' }); return back(res, '/admin/support/topics', 'saved'); }
  const b = req.body; const ids = arr(b.id); const used = new Set();
  const list = arr(b.label).map((label, i) => {
    let id = str(ids[i], 40) || `${who[0]}-${Date.now().toString(36)}${i}`; if (used.has(id)) id = `${id}-${i}`; used.add(id);
    return { id, label: str(label, 40), text: str(arr(b.text)[i], 120), staff: str(arr(b.staff)[i], 120), hidden: arr(b.show)[i] === '0' };
  }).filter((t) => t.label).slice(0, 20);
  if (!list.length) return back(res, '/admin/support/topics', null, 'Нужна хотя бы одна тема');
  all[who] = list; AC.saveContent('support_topics', all, req.user.email);
  AC.audit(req, `Темы обращений: изменил (${WHO[who]})`, { area: 'support', type: 'content', label: 'Темы обращений', after: list.map((t) => `${t.label}${t.hidden ? ' (скрыта)' : ''}`) });
  back(res, '/admin/support/topics', 'saved');
});

export { DEFAULT_TOPICS };
