// Кабинет продавца: переходы и формы без перезагрузки страницы, редактор товара, чат с покупателем.
(() => {
  let gen = 0; // номер «экрана»: таймеры старого экрана останавливаются после перехода

  // ---------- Переходы без перезагрузки ----------
  const swap = async (res, push) => {
    const text = await res.text();
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const next = doc.querySelector('[data-sl]');
    const cur = document.querySelector('[data-sl]');
    if (!next || !cur) { location.href = res.url; return; }
    cur.replaceWith(next);
    document.title = doc.title;
    if (push) history.pushState({ sl: 1 }, '', res.url);
    else if (res.url !== location.href) history.replaceState({ sl: 1 }, '', res.url);
    if (!next.querySelector('[data-sl-chat]')) window.scrollTo({ top: 0 });
    init();
  };
  const go = async (url, push = true) => {
    document.documentElement.classList.add('sl-loading');
    try { const r = await fetch(url, { credentials: 'same-origin' }); await swap(r, push && r.url !== location.href); }
    catch { location.href = url; }
    document.documentElement.classList.remove('sl-loading');
  };
  const spaLink = (a) => a && a.href && a.origin === location.origin && a.pathname.startsWith('/seller') && !a.target && !a.hasAttribute('data-no-spa') && !a.hasAttribute('download');

  document.addEventListener('click', (e) => {
    if (!document.querySelector('[data-sl]') || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a');
    if (!spaLink(a)) return;
    e.preventDefault();
    go(a.href);
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target;
    if (!f.closest('[data-sl]') || f.hasAttribute('data-no-spa') || f.hasAttribute('data-chat-form') || e.defaultPrevented) return;
    e.preventDefault();
    const btn = e.submitter;
    const data = new URLSearchParams(new FormData(f, btn));
    const method = (f.getAttribute('method') || 'get').toLowerCase();
    const action = f.getAttribute('action') || location.pathname;
    if (btn) btn.disabled = true;
    document.documentElement.classList.add('sl-loading');
    try {
      if (method === 'get') { await go(`${action}?${data}`); return; }
      const r = await fetch(action, { method: 'POST', body: data, credentials: 'same-origin' });
      await swap(r, r.url !== location.href);
    } catch { f.submit(); }
    finally { document.documentElement.classList.remove('sl-loading'); if (btn && btn.isConnected) btn.disabled = false; }
  });
  window.addEventListener('popstate', () => { if (document.querySelector('[data-sl]') && location.pathname.startsWith('/seller')) go(location.href, false); });

  // ---------- Редактор товара ----------
  const rub = (n) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n)} ₽`;
  function editor(root) {
    const form = root.querySelector('[data-editor]');
    if (!form) return;
    const fee = Number(form.dataset.fee) || 0;
    const steps = [...form.querySelectorAll('[data-step]')];
    const btns = [...form.querySelectorAll('[data-step-btn]')];
    const prev = form.querySelector('[data-step-prev]'); const nextB = form.querySelector('[data-step-next]');
    let step = 0;
    const show = (i) => {
      step = Math.max(0, Math.min(steps.length - 1, i));
      steps.forEach((s, k) => { s.hidden = k !== step; });
      btns.forEach((b, k) => { b.classList.toggle('is-on', k === step); b.setAttribute('aria-selected', String(k === step)); });
      prev.hidden = step === 0; nextB.hidden = step === steps.length - 1;
    };
    btns.forEach((b) => b.addEventListener('click', () => show(Number(b.dataset.stepBtn))));
    prev.addEventListener('click', () => show(step - 1));
    nextB.addEventListener('click', () => show(step + 1));
    // если сервер вернул «заполните», открываем шаг, где не хватает
    const need = root.querySelector('.notice-warn');
    if (need && /инструкц/.test(need.textContent) && !/названи|раздел|описани/.test(need.textContent)) show(/цена/.test(need.textContent) ? 1 : 2);

    // строки вариантов и полей
    form.addEventListener('click', (e) => {
      const add = e.target.closest('[data-row-add]');
      if (add) {
        const k = add.dataset.rowAdd;
        const box = form.querySelector(`[data-rows="${k}"]`);
        if (box.children.length >= (k === 'var' ? 20 : 5)) return;
        box.append(form.querySelector(`[data-tpl="${k}"]`).content.cloneNode(true));
        box.lastElementChild.querySelector('input')?.focus();
      }
      const del = e.target.closest('[data-row-del]');
      if (del) { del.closest('[data-row]').remove(); update(); }
    });

    // тип выдачи: склад ключей только у автовыдачи; инструкция по умолчанию меняется, если её не трогали
    const keys = form.querySelector('[data-keys]');
    const instr = form.querySelector('[name="instruction"]');
    form.querySelectorAll('[data-type]').forEach((r) => r.addEventListener('change', () => {
      keys.hidden = r.value !== 'auto';
      const defs = [instr.dataset.defaultAuto, instr.dataset.defaultManual];
      if (!instr.value.trim() || defs.includes(instr.value.trim())) instr.value = r.value === 'auto' ? defs[0] : defs[1];
      update();
    }));

    // обложка: уменьшаем в браузере до 720 px
    const imgIn = form.querySelector('[data-img-input]');
    imgIn?.addEventListener('change', () => {
      const file = imgIn.files[0]; if (!file) return;
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, 720 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/webp', 0.86);
        const data = url.startsWith('data:image/webp') ? url : c.toDataURL('image/jpeg', 0.88);
        form.querySelector('[data-img-data]').value = data;
        [form.querySelector('[data-img]'), root.querySelector('[data-pv-img]')].forEach((box) => {
          box.querySelector('svg')?.remove(); box.querySelector('small')?.remove();
          let im = box.querySelector('img'); if (!im) { im = document.createElement('img'); im.alt = ''; box.prepend(im); }
          im.src = data;
        });
        URL.revokeObjectURL(img.src);
      };
      img.src = URL.createObjectURL(file);
    });

    // живой предпросмотр и список «что заполнить»
    const val = (n) => (form.querySelector(`[name="${n}"]`)?.value || '').trim();
    const update = () => {
      const price = Number(val('price').replace(',', '.').replace(/\s/g, '')) || 0;
      const deltas = [...form.querySelectorAll('[data-rows="var"] [data-row]')].filter((r) => r.querySelector('[name="v_name"]').value.trim())
        .map((r) => Number(r.querySelector('[name="v_delta"]').value.replace(',', '.')) || 0);
      const min = price + Math.min(0, ...deltas);
      root.querySelector('[data-pv-title]').textContent = val('title') || 'Название товара';
      root.querySelector('[data-pv-price]').textContent = `${deltas.length ? 'от ' : ''}${rub(min)}`;
      root.querySelector('[data-pv-buyer]').textContent = rub(min);
      root.querySelector('[data-pv-net]').textContent = rub(Math.round(min * (100 - fee)) / 100);
      const ok = { title: val('title').length >= 3, category: !!val('category_id'), description: !!val('description'), price: price >= 10 && min >= 10, instruction: !!val('instruction') };
      Object.entries(ok).forEach(([k, v]) => root.querySelector(`[data-need-item="${k}"]`)?.classList.toggle('is-ok', v));
    };
    form.addEventListener('input', update);
    update();

    // удаление ключа из склада
    root.querySelectorAll('[data-key-del]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { const r = await fetch(b.dataset.keyDel, { method: 'POST', credentials: 'same-origin' }); if ((await r.json()).ok) b.closest('[data-key-row]').remove(); } catch { b.disabled = false; }
    }));
  }

  // ---------- Чат с покупателем ----------
  function chat(root, my) {
    const search = root.querySelector('[data-dlg-search]');
    search?.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      root.querySelectorAll('.dlg').forEach((d) => { d.hidden = q && !d.dataset.dlgText.includes(q); });
    });
    const box = root.querySelector('[data-sl-chat]');
    if (!box) return;
    const id = box.dataset.slChat;
    const body = box.querySelector('[data-chat-body]');
    const form = box.querySelector('[data-chat-form]');
    const ta = form.body;
    let readUpTo = Number(box.dataset.read) || 0;
    const lastId = () => Math.max(0, ...[...body.querySelectorAll('[data-mid]')].map((x) => Number(x.dataset.mid)));
    const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const time = (ms) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
    const tick = '<span class="tick"><svg viewBox="0 0 18 12" width="18" height="12"><path class="t1" d="M1 6.5l3.2 3.2L11 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path class="t2" d="M7.6 9.2l.5.5L15 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
    const toBottom = (smooth) => body.scrollTo({ top: body.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    const add = (m) => {
      if (body.querySelector(`[data-mid="${m.id}"]`)) return;
      body.querySelector('[data-chat-empty]')?.remove();
      const el = document.createElement('div');
      if (m.sender === 'system') { el.className = 'msg-sys'; el.textContent = m.body; }
      else {
        el.className = `msg ${m.sender === 'seller' ? 'msg-me' : 'msg-them'} is-new`;
        el.innerHTML = `<div class="msg-b">${esc(m.body)}<span class="msg-t">${time(m.created_at)}${m.sender === 'seller' ? tick : ''}</span></div>`;
      }
      el.dataset.mid = m.id;
      body.append(el);
    };
    const paintRead = () => body.querySelectorAll('.msg-me').forEach((el) => el.querySelector('.tick')?.classList.toggle('is-read', Number(el.dataset.mid) <= readUpTo));
    toBottom(false);
    const grow = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`; };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = ta.value.trim(); if (!text) return;
      ta.value = ''; grow();
      try {
        const r = await fetch(`/api/seller/messages/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: text }) });
        const j = await r.json();
        if (j.ok) { add(j.message); toBottom(true); } else ta.value = text;
      } catch { ta.value = text; }
    });
    const poll = async () => {
      if (my !== gen) return;
      try {
        const r = await fetch(`/api/seller/messages/${id}?after=${lastId()}`);
        const j = await r.json();
        if (j.ok && my === gen) {
          const near = body.scrollHeight - body.scrollTop - body.clientHeight < 120;
          j.messages.forEach(add);
          readUpTo = j.readUpTo; paintRead();
          if (j.messages.length && near) toBottom(true);
        }
      } catch {}
      if (my === gen) setTimeout(poll, document.hidden ? 8000 : 2500);
    };
    setTimeout(poll, 2500);
  }

  function init() {
    gen += 1;
    const root = document.querySelector('[data-sl]');
    if (!root) return;
    editor(root);
    chat(root, gen);
  }
  init();
})();
