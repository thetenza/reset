// Админка: «Сообщения об ошибках» (разбор 11.3) — заявки из всех кабинетов и с сайта: где, что не так, скриншот.
// Каждую можно скопировать одним текстом для разработчика и отметить «Решено».
import { html } from '../html.js';
import { db } from '../db.js';
import { listBugs, bugImages, setBugStatus, bugText, AREA_LABEL } from '../bugs.js';
import * as AC from './core.js';
import { adminV2, send, form, back, params, paginate } from './index.js';
import { pageHead, I, A, fmtDT, pill, empty, pager, qs, tabs } from './ui.js';

adminV2.get('/bugs', (req, res) => {
  const P = params(req.query, ['tab', 'area', 'q', 'page', 'size']); const base = '/admin/bugs';
  const st = ['done', 'all'].includes(P.tab) ? P.tab : '';
  const all = listBugs({ limit: 500 }); const cnt = (k) => all.filter((b) => (k === 'all' ? true : k === 'done' ? b.status === 'done' : b.status === 'new')).length;
  let list = all.filter((b) => (st === 'all' ? true : st === 'done' ? b.status === 'done' : b.status === 'new'));
  if (AREA_LABEL[P.area]) list = list.filter((b) => b.area === P.area);
  const q = P.q.toLowerCase(); if (q) list = list.filter((b) => `${b.body} ${b.url} ${b.email || ''}`.toLowerCase().includes(q));
  const d = paginate(list, P, [50, 100]);
  send(req, res, { title: 'Сообщения об ошибках', active: 'bugs', body: html`${pageHead('Сообщения об ошибках', '', 'Что люди прислали кнопкой «Сообщить об ошибке» на сайте и в кабинетах. «Скопировать» даёт готовый текст для разработчика.')}
    ${tabs(base, [['', 'Новые', cnt('new')], ['done', 'Решённые', cnt('done')], ['all', 'Все', cnt('all')]], st, { area: P.area })}
    <form class="sz-filters" method="get" action="${base}"><input type="hidden" name="tab" value="${st}">
      <label class="sz-search-in sz-grow">${I.search}<input type="search" name="q" value="${P.q}" placeholder="Текст, адрес страницы или почта" data-debounce aria-label="Поиск"></label>
      <select name="area" data-autosubmit aria-label="Где"><option value="">Везде</option>${Object.entries(AREA_LABEL).map(([k, t]) => html`<option value="${k}" ${P.area === k ? 'selected' : ''}>${t}</option>`)}</select></form>
    ${d.list.length ? html`<div class="ad-bugs">${d.list.map((b) => html`<article class="sz-card ad-bug ${b.status === 'done' ? 'is-done' : ''}" data-lightbox>
        ${b.image_count ? html`<a class="ad-bug-img" href="/admin/bugs/${b.id}/image" target="_blank" rel="noopener" data-no-spa><img src="/admin/bugs/${b.id}/image" alt="Скриншот" loading="lazy">${b.image_count > 1 ? html`<i class="ad-bug-n">+${b.image_count - 1}</i>` : ''}</a>` : html`<span class="ad-bug-img is-none">без скриншота</span>`}
        <div class="ad-bug-t"><div class="ad-bug-h">${pill({ label: AREA_LABEL[b.area] || b.area, tone: b.area === 'admin' ? 'gray' : 'blue' })}<span class="sz-muted">${fmtDT(b.created_at)} · ${b.user_id ? html`<a href="/admin/users/${b.user_id}">${b.email}</a>` : b.email || 'гость'} · ${b.viewport || ''}</span></div>
          <p class="ad-bug-b">${b.body}</p>${b.url ? html`<a class="ad-bug-u" href="${b.url}" target="_blank" rel="noopener" data-no-spa>${b.url}</a>` : html`<span class="ad-bug-u">ссылку не указали</span>`}
          ${b.image_count > 1 ? html`<div class="ad-bug-more">${Array.from({ length: b.image_count }, (_, i) => html`<a href="/admin/bugs/${b.id}/image?n=${i}" target="_blank" rel="noopener" data-no-spa><img src="/admin/bugs/${b.id}/image?n=${i}" alt="Скриншот ${i + 1}" loading="lazy"></a>`)}</div>` : ''}</div>
        <div class="ad-bug-a"><button type="button" class="sz-btn sz-btn-line" data-copy="${bugText(b.id) || ''}">Скопировать</button>
          <form method="post" action="/admin/bugs/${b.id}"><input type="hidden" name="ret" value="${qs(base, P)}">${b.status === 'new' ? html`<button class="sz-btn sz-btn-ink" name="s" value="done">${I.check} Решено</button>` : html`<button class="sz-btn sz-btn-ghost" name="s" value="new">Вернуть в новые</button>`}</form></div></article>`)}</div>${pager(base, { ...P, page: '' }, d, [50, 100])}`
      : empty(A.shield || I.info, q || P.area ? 'Ничего не нашли' : st === '' ? 'Новых сообщений нет' : 'Пусто', 'Кнопка «Сообщить об ошибке» есть на сайте и во всех кабинетах.')}` });
});
adminV2.get('/bugs/:id/image', (req, res) => {
  const n = Math.max(0, Math.min(4, Number(req.query.n) || 0));
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(bugImages(req.params.id)[n] || '');
  if (!m) return res.status(404).end();
  res.set('Content-Type', m[1]).set('Cache-Control', 'private, max-age=3600').send(Buffer.from(m[2], 'base64'));
});
adminV2.post('/bugs/:id', form, (req, res) => {
  const r = setBugStatus(req.params.id, req.body.s === 'new' ? 'new' : 'done');
  if (r.ok) AC.audit(req, req.body.s === 'new' ? 'Вернул сообщение об ошибке в новые' : 'Отметил ошибку решённой', { area: 'support', type: 'bug', id: req.params.id, label: String(db.prepare('SELECT body FROM bug_reports WHERE id = ?').get(req.params.id)?.body || '').slice(0, 60) });
  const ret = String(req.body.ret || ''); back(res, ret.startsWith('/admin/bugs') ? ret : '/admin/bugs', r.ok && 'saved');
});
