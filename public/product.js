// Страница товара: расчёт цены, сохранение параметров, переход к оплате с подтверждением изменений.
(() => {
  const form = document.getElementById('buy-form');
  if (!form) return;
  const slug = form.dataset.slug;
  const base = Number(form.dataset.basePrice);
  const disc = Number(form.dataset.discount) || 0; // скидка продавца, %: считаем полную цену и вычитаем процент
  const oldOut = document.querySelector('[data-old-out]');
  const currency = form.dataset.currency;
  const msg = document.getElementById('buy-message');
  const btn = document.getElementById('buy-btn');
  const storeKey = `reset:opts:${slug}`;
  const fmt = (n) => new Intl.NumberFormat('ru-RU', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);

  let confirmedPrice = null; // цена, которую пользователь подтвердил после изменения
  // Кнопка вида «Купить за 1 490 ₽»: префикс + цена
  const short = btn.hasAttribute('data-short'); const out = document.querySelector('[data-price-out]');
  const basePrefix = short ? 'Купить' : (btn.firstChild?.textContent || 'Купить за').trim();
  const setBtn = (prefix, text) => {
    const t = text ?? fmt(confirmedPrice ?? price());
    if (short) { btn.textContent = prefix.replace(/ за$/, ''); if (out) out.textContent = t; return; }
    btn.textContent = `${prefix} `;
    const s = document.createElement('span'); s.id = 'total-price'; s.textContent = t; btn.append(s);
  };
  // Калькулятор «плачу ↔ получу»
  const calc = form.querySelector('[data-calc]');
  const C = calc && { rate: Number(calc.dataset.rate), min: Number(calc.dataset.min), max: Number(calc.dataset.max), step: Number(calc.dataset.step) || 1,
    pay: calc.querySelector('[data-calc-pay]'), get: calc.querySelector('[data-calc-get]'), hid: calc.querySelector('[data-opt]') };
  const num = (v) => Number(String(v).replace(/\s/g, '').replace(',', '.'));
  const r2 = (n) => Math.round(n * 100) / 100;
  const snap = (q) => Math.min(C.max, Math.max(C.min, Math.round(q / C.step) * C.step));
  const qty = () => (C ? Number(C.hid.value) || C.min : 0);
  const fromQty = (q, skip) => { C.hid.value = String(r2(q)); if (skip !== 'get') C.get.value = String(r2(q)); if (skip !== 'pay') C.pay.value = String(r2(q * C.rate)); };
  let idemKey = null;
  let idemFor = null;

  const read = () => {
    const out = {};
    form.querySelectorAll('[data-opt]').forEach((el) => {
      const id = el.dataset.opt;
      if (el.type === 'radio') { if (el.checked) out[id] = el.value; }
      else if (el.type === 'checkbox') { if (el.checked) (out[id] ||= []).push(el.value); }
      else if (el.value !== '') out[id] = el.value;
    });
    return out;
  };

  const price = () => {
    const base0 = C ? r2(qty() * C.rate) : base;
    let p = base0;
    form.querySelectorAll('[data-opt]').forEach((el) => {
      const src = el.tagName === 'SELECT' ? el.selectedOptions[0] : el;
      if (!src || (el.type === 'radio' || el.type === 'checkbox') && !el.checked) return;
      const m = Number(src.dataset.modify || 0);
      p += src.dataset.modifyType === '%' ? (base0 * m) / 100 : m;
    });
    if (oldOut) oldOut.textContent = fmt(Math.round(p * 100) / 100);
    return disc ? Math.round(p * (100 - disc)) / 100 : Math.round(p * 100) / 100;
  };

  const show = (text, kind = '') => { msg.hidden = !text; msg.className = `buy-message notice ${kind}`; msg.textContent = text || ''; };

  const update = () => {
    setBtn(confirmedPrice !== null ? 'Продолжить за' : basePrefix);
    try { sessionStorage.setItem(storeKey, JSON.stringify(read())); } catch {}
  };

  // «Купить снова» (разбор 28): параметры прошлого заказа приходят в ?rep=… — подставляем и убираем из адреса
  try {
    const rep = new URLSearchParams(location.search).get('rep');
    if (rep) { sessionStorage.setItem(storeKey, JSON.stringify(JSON.parse(rep))); const u = new URL(location.href); u.searchParams.delete('rep'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }
  } catch {}
  // Восстановление ранее выбранных параметров
  try {
    const saved = JSON.parse(sessionStorage.getItem(storeKey) || 'null');
    if (saved) form.querySelectorAll('[data-opt]').forEach((el) => {
      const v = saved[el.dataset.opt];
      if (v === undefined) return;
      if (el.type === 'radio') el.checked = el.value === v;
      else if (el.type === 'checkbox') el.checked = Array.isArray(v) && v.includes(el.value);
      else el.value = v;
    });
  } catch {}

  // Предзаполнение из виджета пополнения: ?amount=1000&login=name
  try {
    const q = new URLSearchParams(location.search);
    const amt = q.get('amount'), login = q.get('login');
    form.querySelectorAll('.field').forEach((f) => {
      const label = (f.querySelector('.label')?.textContent || '').toLowerCase();
      const inputs = [...f.querySelectorAll('[data-opt]')];
      if (login && /логин|login|email|почт|username|apple id|аккаунт/.test(label)) inputs.forEach((el) => { if (el.type === 'text') el.value = login; });
      if (amt && /сумм|amount|номинал|количеств|пополн/.test(label)) inputs.forEach((el) => {
        if (el.type === 'text') el.value = amt;
        else if (el.tagName === 'SELECT') { const o = [...el.options].find((x) => x.textContent.replace(/\s/g, '').includes(amt)); if (o) el.value = o.value; }
        else if (el.type === 'radio' && el.nextElementSibling?.textContent.replace(/\s/g, '').includes(amt)) el.checked = true;
      });
    });
  } catch {}

  if (C) {
    fromQty(qty());
    C.pay.addEventListener('input', () => { const v = num(C.pay.value); if (v > 0) fromQty(Math.min(C.max, Math.max(C.min, Math.floor(v / C.rate / C.step) * C.step)), 'pay'); });
    C.get.addEventListener('input', () => { const v = num(C.get.value); if (v > 0) fromQty(Math.min(C.max, Math.max(C.min, v)), 'get'); });
    [C.pay, C.get].forEach((el) => el.addEventListener('blur', () => fromQty(snap(qty()))));
    calc.addEventListener('click', (e) => {
      const pr = e.target.closest('[data-calc-preset]'); if (pr) { fromQty(snap(Number(pr.dataset.calcPreset) / C.rate)); form.dispatchEvent(new Event('input')); }
      if (e.target.closest('[data-calc-swap]')) calc.classList.toggle('is-swapped');
    });
  }
  form.addEventListener('input', (e) => {
    const f = e.target.closest('.field'); if (f?.classList.contains('is-invalid')) { f.classList.remove('is-invalid'); const er = f.querySelector('[data-error-for]'); if (er) er.hidden = true; }
    confirmedPrice = null; show(''); update();
  });
  update();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    form.querySelectorAll('[data-error-for]').forEach((el) => { el.hidden = true; });
    // Обязательные поля: подсвечиваем и ставим курсор в первое незаполненное
    const empty = [...form.querySelectorAll('.field')].filter((f) => {
      const els = [...f.querySelectorAll('[data-opt]')];
      if (!els.length || !(f.dataset.required === '1' || els.some((el) => el.required))) return false;
      return !els.some((el) => (el.type === 'radio' || el.type === 'checkbox' ? el.checked : el.value.trim() !== ''));
    });
    empty.forEach((f) => {
      f.classList.add('is-invalid');
      const er = f.querySelector('[data-error-for]'); if (er) { er.textContent = f.querySelector('input[type=checkbox]') ? 'Отметьте, чтобы продолжить' : f.dataset.required === '1' ? 'Выберите вариант' : 'Заполните поле'; er.hidden = false; }
    });
    if (empty.length) {
      const first = empty[0].querySelector('input:not([type=hidden]), select');
      empty[0].scrollIntoView({ block: 'center', behavior: 'smooth' }); first?.focus({ preventScroll: true });
      show('Заполните обязательные поля.', 'notice-warn'); return;
    }
    const options = read();
    const shownPrice = confirmedPrice ?? price();
    const sig = JSON.stringify([options, shownPrice]);
    if (idemFor !== sig) { idemKey = crypto.randomUUID(); idemFor = sig; }

    btn.disabled = true;
    btn.textContent = 'Проверяем цену и наличие…';
    show('');
    try {
      const r = await fetch('/api/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, options, shownPrice, idempotencyKey: idemKey }),
      });
      const j = await r.json();
      if (j.status === 'redirect') { btn.textContent = 'Переходим к оплате…'; location.href = j.payUrl; return; }
      if (j.status === 'price_changed') {
        confirmedPrice = j.price;
        show(j.message, 'notice-warn');
        setBtn('Продолжить за', j.formatted);
      } else if (j.status === 'invalid') {
        for (const [id, text] of Object.entries(j.errors)) {
          const el = form.querySelector(`[data-error-for="${CSS.escape(id)}"]`);
          if (el) { el.textContent = text; el.hidden = false; el.closest('.field')?.classList.add('is-invalid'); }
        }
        show('Заполните обязательные параметры.', 'notice-warn');
        update();
      } else {
        if (j.code === 'auth' && window.resetAuth) window.resetAuth.open(location.pathname + location.search);
        show(j.message || 'Не удалось продолжить. Попробуйте позже.', 'notice-warn');
        update();
        if (j.status === 'unavailable' || j.status === 'hidden') { btn.textContent = 'Недоступно'; return; }
      }
    } catch {
      show('Нет связи с сервером. Параметры сохранены — попробуйте ещё раз.', 'notice-warn');
      update();
    }
    btn.disabled = false;
  });
})();

// Описание: длинное — свёрнуто, «Читать полностью»; подсказка продавца в окне; отзывы по 15
(() => {
  const about = document.querySelector('[data-about]');
  const body = about?.querySelector('[data-about-body]');
  const more = about?.querySelector('[data-about-more]');
  // разбор 8: описание длиннее ~10 строк сворачивается, «Читать полностью» раскрывает и сворачивает
  if (body && more && body.scrollHeight > 300) {
    about.classList.add('is-clamped'); more.hidden = false;
    more.addEventListener('click', () => {
      const open = about.classList.toggle('is-open');
      more.firstElementChild.textContent = open ? 'Свернуть' : 'Читать полностью';
      if (!open) about.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  }
  const dlg = document.querySelector('[data-hint]');
  if (dlg) {
    document.querySelector('[data-hint-open]')?.addEventListener('click', () => dlg.showModal());
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-hint-close]')) dlg.close(); });
  }
  const list = document.querySelector('[data-reviews]');
  const btn = document.querySelector('[data-reviews-more]');
  if (list && btn) btn.addEventListener('click', () => {
    const hidden = [...list.querySelectorAll(':scope > li[hidden]')];
    hidden.slice(0, Number(list.dataset.page) || 15).forEach((li) => { li.hidden = false; });
    if (hidden.length <= (Number(list.dataset.page) || 15)) btn.remove();
  });
  // скрытый текст и «копировать» в описании
  document.addEventListener('click', (e) => {
    const sp = e.target.closest('.pp-about .fm-spoiler, .pp-hint-dlg .fm-spoiler'); if (sp) sp.classList.toggle('is-open');
    const cp = e.target.closest('.pp-about .fm-copy, .pp-hint-dlg .fm-copy'); if (cp) navigator.clipboard?.writeText(cp.dataset.copy).then(() => { cp.classList.add('is-done'); setTimeout(() => cp.classList.remove('is-done'), 1200); });
  });
})();

// Страница игры: описание под обложкой раскрывается по «Подробнее»
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-gp-more]'); if (!b) return;
  const box = b.closest('[data-gp-about]'); const open = box.classList.toggle('is-open');
  b.firstChild.textContent = open ? 'Свернуть ' : 'Подробнее ';
});

// Скидка: обратный отсчёт до конца; когда время выйдет — перезагружаем страницу с обычной ценой
(() => {
  const el = document.querySelector('[data-disc-left]'); if (!el) return;
  const end = Number(el.dataset.discLeft);
  const tick = () => {
    const s = Math.max(0, Math.floor((end - Date.now()) / 1000));
    if (!s) { setTimeout(() => location.reload(), 1500); el.textContent = '0 мин'; return; }
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    el.textContent = d ? `${d} д ${h} ч` : h ? `${h} ч ${m} мин` : `${m} мин ${String(sec).padStart(2, '0')} с`;
    setTimeout(tick, d || h ? 30000 : 1000);
  };
  tick();
})();
