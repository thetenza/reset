// Кабинет покупателя: меню аккаунта, вход по коду в модалке, избранное в аккаунте, отзывы, выдача товара.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const authed = Boolean(document.body.dataset.auth);
  const post = async (url, body) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.json();
  };
  const localFavs = () => { try { return JSON.parse(localStorage.getItem('reset:fav') || '[]'); } catch { return []; } };

  // ---------- Меню аккаунта: наведение (CSS) + тап на сенсорных экранах ----------
  const acct = $('[data-acct]');
  if (acct) {
    const btn = acct.querySelector('.hb-login');
    const touch = matchMedia('(hover: none)').matches;
    btn.addEventListener('click', (e) => {
      if (touch && !acct.classList.contains('is-open')) { e.preventDefault(); e.stopImmediatePropagation(); acct.classList.add('is-open'); }
    }, true);
    document.addEventListener('click', (e) => { if (!acct.contains(e.target)) acct.classList.remove('is-open'); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') acct.classList.remove('is-open'); });
    const gc = $('[data-guest-fav-count]', acct);
    const guestCount = () => { const n = localFavs().length; gc.textContent = n; gc.hidden = !n; };
    if (gc) { guestCount(); acct.addEventListener('mouseenter', guestCount); acct.addEventListener('touchstart', guestCount, { passive: true }); }
  }

  // ---------- «Оформление» в меню: подпись текущей темы ----------
  const themeLabel = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    $$('[data-theme-label]').forEach((el) => { el.textContent = dark ? 'Тёмное' : 'Светлое'; });
  };
  themeLabel();
  new MutationObserver(themeLabel).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ---------- Модалка входа (способ → email → код) ----------
  const modal = $('[data-auth-modal]');
  if (modal) {
    const stepChoose = $('[data-auth-step="choose"]', modal);
    const stepEmail = $('[data-auth-step="email"]', modal);
    const stepCode = $('[data-auth-step="code"]', modal);
    const fEmail = $('[data-auth-email]', modal);
    const fCode = $('[data-auth-code]', modal);
    const cells = $$('[data-otp] input', modal);
    const msg = $('[data-auth-msg]', modal);
    const resend = $('[data-auth-resend]', modal);
    let email = ''; let timer = null; let next = null; let lastFocus = null;

    const errors = {
      invalid_email: 'Проверьте адрес почты.',
      send_failed: 'Не удалось отправить письмо. Попробуйте ещё раз чуть позже.',
      rate_limited: 'Слишком много запросов. Попробуйте немного позже.',
      locked: 'Слишком много неверных кодов. Вход по этой почте временно закрыт на 15 минут.',
      no_code: 'Сначала запросите код.',
      expired: 'Срок действия кода истёк. Запросите новый.',
      too_many_attempts: 'Слишком много неверных попыток. Запросите новый код.',
      blocked: 'Аккаунт заблокирован. Напишите в поддержку.',
    };
    const show = (text, kind = 'warn') => { msg.hidden = !text; msg.className = `auth-msg auth-msg-${kind}`; msg.textContent = text || ''; };
    const busy = (form, on) => { const b = form.querySelector('.auth-btn'); b.disabled = on; b.classList.toggle('is-busy', on); };
    const step = (name) => {
      [stepChoose, stepEmail, stepCode].forEach((x) => {
        const on = x.dataset.authStep === name;
        x.hidden = !on;
        if (on) { x.classList.remove('is-in'); requestAnimationFrame(() => x.classList.add('is-in')); }
      });
      (name === 'email' ? fEmail.email : name === 'code' ? cells[0] : $('.auth-way', stepChoose)).focus();
    };
    $$('[data-auth-go]', modal).forEach((b) => b.addEventListener('click', () => { show(''); step(b.dataset.authGo); }));

    const open = (nextUrl) => {
      next = nextUrl || null; lastFocus = document.activeElement;
      acct?.classList.remove('is-open');
      clearTimeout(modal._hideT); modal.hidden = false; document.documentElement.classList.add('modal-open');
      requestAnimationFrame(() => modal.classList.add('is-in'));
      show(''); step(email && !stepCode.hidden ? 'code' : 'choose');
    };
    const close = () => {
      modal.classList.remove('is-in'); document.documentElement.classList.remove('modal-open');
      modal._hideT = setTimeout(() => { modal.hidden = true; }, 220); lastFocus?.focus?.();
    };
    window.resetAuth = { open };

    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-auth-open]');
      if (!t) return;
      e.preventDefault(); open(t.dataset.next);
    });
    $$('[data-auth-close]', modal).forEach((b) => b.addEventListener('click', close));
    document.addEventListener('keydown', (e) => {
      if (modal.hidden) return;
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') { // фокус не уходит из окна
        const f = $$('input:not([type=hidden]):not([disabled]), button:not([disabled]), a[href]', modal).filter((x) => x.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
      }
    });

    const countdown = (sec) => {
      clearInterval(timer); resend.disabled = true; let left = sec;
      const tick = () => {
        if (left <= 0) { clearInterval(timer); resend.disabled = false; resend.textContent = 'Выслать код ещё раз'; return; }
        resend.textContent = `Выслать ещё раз через 0:${String(left).padStart(2, '0')}`; left -= 1;
      };
      tick(); timer = setInterval(tick, 1000);
    };

    const toCode = (j) => {
      $('[data-auth-sent]', modal).textContent = email;
      cells.forEach((c) => { c.value = ''; c.classList.remove('is-err'); });
      step('code');
      if (j.devCode) show(`Почта ещё не подключена, поэтому код показываем здесь: ${j.devCode}`, 'info');
    };

    const request = async (form) => {
      show(''); if (form) busy(form, true);
      try {
        const j = await post('/api/auth/request', { email });
        if (j.ok) { toCode(j); countdown(j.resendAfter || 60); }
        else if (j.error === 'cooldown') { if (stepCode.hidden) toCode(j); countdown(j.retryAfter); show(`Код уже отправлен. Повторно — через ${j.retryAfter} с.`, 'info'); }
        else show(errors[j.error] || 'Что-то пошло не так. Попробуйте ещё раз.');
      } catch { show('Нет связи. Проверьте интернет и попробуйте снова.'); }
      if (form) busy(form, false);
    };

    fEmail.addEventListener('submit', (e) => {
      e.preventDefault();
      email = fEmail.email.value.trim();
      if (!email || !fEmail.email.checkValidity()) { show(errors.invalid_email); fEmail.email.focus(); return; }
      request(fEmail);
    });
    resend.addEventListener('click', () => request());
    $('[data-auth-change]', modal).addEventListener('click', () => { show(''); step('email'); fEmail.email.select(); });

    // Ячейки кода: ввод по одной цифре, вставка целиком, автоотправка
    const code = () => cells.map((c) => c.value).join('');
    const fill = (digits, from = 0) => {
      digits.split('').forEach((d, i) => { if (cells[from + i]) cells[from + i].value = d; });
      const last = Math.min(from + digits.length, cells.length - 1); cells[last].focus();
      if (code().length === cells.length) fCode.requestSubmit();
    };
    cells.forEach((c, i) => {
      c.addEventListener('input', () => {
        const d = c.value.replace(/\D/g, ''); c.value = '';
        cells.forEach((x) => x.classList.remove('is-err'));
        if (d) fill(d, i);
      });
      c.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !c.value && i > 0) { cells[i - 1].value = ''; cells[i - 1].focus(); e.preventDefault(); }
        if (e.key === 'ArrowLeft' && i > 0) cells[i - 1].focus();
        if (e.key === 'ArrowRight' && i < cells.length - 1) cells[i + 1].focus();
      });
      c.addEventListener('paste', (e) => {
        const d = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, cells.length);
        if (d) { e.preventDefault(); cells.forEach((x) => { x.value = ''; }); fill(d, 0); }
      });
      c.addEventListener('focus', () => c.select());
    });

    fCode.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (code().length !== cells.length) { show('Введите все 6 цифр.'); return; }
      busy(fCode, true);
      try {
        const favorites = localFavs();
        const j = await post('/api/auth/verify', { email, code: code(), favorites });
        if (j.ok) {
          try { localStorage.removeItem('reset:fav'); } catch {} // перенесено в аккаунт
          show('Готово! Входим…', 'ok');
          location.href = next || location.pathname + location.search;
          return;
        }
        cells.forEach((c) => c.classList.add('is-err'));
        show(j.error === 'wrong_code' ? `Неверный код. Осталось попыток: ${j.attemptsLeft}.` : errors[j.error] || 'Не получилось войти. Попробуйте ещё раз.');
        cells.forEach((c) => { c.value = ''; }); cells[0].focus();
      } catch { show('Нет связи. Проверьте интернет и попробуйте снова.'); }
      busy(fCode, false);
    });

    const auto = $('[data-auth-autoopen]');
    if (auto) open(auto.dataset.next);
  }

  // ---------- Избранное в аккаунте ----------
  if (authed) {
    let favs = [];
    try { favs = JSON.parse($('#buyer-data')?.textContent || '{}').favs || []; } catch {}
    const sync = () => $$('[data-fav]').forEach((b) => { const on = favs.includes(b.dataset.fav); b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); });
    document.addEventListener('reset:cards', sync); // карточки, догруженные в ленту
    const counter = () => {
      $$('[data-fav-count]').forEach((el) => { el.innerHTML = favs.length ? `<span class="acct-badge">${favs.length > 99 ? '99+' : favs.length}</span>` : ''; });
      const t = $('[data-fav-total]'); if (t) t.textContent = $$('[data-fav-grid] .pcard:not(.is-gone)').length || '';
    };
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-fav]'); if (!b) return;
      const slug = b.dataset.fav; const on = !favs.includes(slug);
      favs = on ? [slug, ...favs] : favs.filter((x) => x !== slug); sync();
      const card = b.closest('[data-fav-grid] .pcard');
      // Убранная карточка остаётся бледной до обновления страницы: можно сразу вернуть, если нажали случайно
      if (card) card.classList.toggle('is-gone', !on);
      counter();
      try {
        const j = await post('/api/favorites', { slug, on });
        if (j.ok) { favs = j.favorites; sync(); counter(); }
      } catch { /* при ошибке сети состояние вернётся при следующей загрузке */ }
    });
    sync();

    const search = $('[data-fav-search]');
    if (search) search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase(); let shown = 0;
      $$('[data-fav-grid] .pcard').forEach((c) => { const ok = !q || c.querySelector('.pcard-title').textContent.toLowerCase().includes(q); c.hidden = !ok; if (ok) shown += 1; });
      $('[data-fav-none]').hidden = shown > 0;
    });
  }

  // ---------- Отзыв в модалке ----------
  const rv = $('[data-review-modal]');
  if (rv) {
    const form = $('[data-review-form]', rv);
    const stars = $$('[data-stars] button', rv);
    const box = $('[data-stars]', rv);
    // Выбранная оценка — по клику. Наведение только подсвечивает и не меняет выбор. Подписей к звёздам нет намеренно.
    const paint = (sel, hover = 0) => {
      stars.forEach((s, i) => { s.classList.toggle('on', i < sel); s.classList.toggle('pre', hover > 0 && i < hover); s.classList.toggle('dim', hover > 0 && i >= hover && i < sel); });
    };
    stars.forEach((s) => {
      s.addEventListener('click', () => { form.rating.value = s.dataset.star; paint(+s.dataset.star); s.classList.add('pop'); setTimeout(() => s.classList.remove('pop'), 250); });
      s.addEventListener('mouseenter', () => paint(+form.rating.value, +s.dataset.star));
    });
    box.addEventListener('mouseleave', () => paint(+form.rating.value));
    const close = () => { rv.classList.remove('is-in'); document.documentElement.classList.remove('modal-open'); rv._hideT = setTimeout(() => { rv.hidden = true; }, 220); };
    $$('[data-review-close]', rv).forEach((b) => b.addEventListener('click', close));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !rv.hidden) close(); });
  }

  // ---------- Быстрая оценка без окна: клик по звезде раскрывает комментарий и «Отправить» прямо под звёздами ----------
  // При наведении: до курсора — ярко, уже выбранные дальше курсора — бледно (видно, что было)
  const paintQuick = (box, n, ghost = 0) => $$('button', box).forEach((x, j) => { x.classList.toggle('on', j < n); x.classList.toggle('ghost', j >= n && j < ghost); });
  document.addEventListener('mouseover', (e) => {
    const b = e.target.closest('[data-quick-review] button'); if (!b) return;
    paintQuick(b.parentElement, Number(b.dataset.star), Number(b.parentElement.dataset.sel) || 0);
  });
  document.addEventListener('mouseout', (e) => {
    const box = e.target.closest('[data-quick-review]'); if (!box || box.contains(e.relatedTarget)) return;
    paintQuick(box, Number(box.dataset.sel) || 0);
  });
  // Форма комментария: в карточке «Ожидают оценки» — на всю ширину карточки, иначе — сразу под звёздами
  const formOf = (box) => (box.closest('.rate-card') || box.parentElement).querySelector(`[data-rv-inline][data-for="${box.dataset.order}"]`);
  // Отмена: новая оценка — пустые звёзды; правка своего отзыва — как было
  const resetQuick = (box) => { if (box.dataset.init) box.dataset.sel = box.dataset.init; else delete box.dataset.sel; paintQuick(box, Number(box.dataset.sel) || 0); const f = formOf(box); if (f) f.remove(); };
  document.addEventListener('click', (e) => {
    const cancel = e.target.closest('[data-rv-cancel]');
    if (cancel) { const f = cancel.closest('[data-rv-inline]'); const box = document.querySelector(`[data-quick-review][data-order="${f.dataset.for}"]`); if (box) resetQuick(box); else f.remove(); return; }
    const b = e.target.closest('[data-quick-review] button'); if (!b) return;
    const box = b.parentElement;
    if (box.dataset.min && Number(b.dataset.star) <= Number(box.dataset.min)) return; // после 7 дней — только повысить
    // Повторный клик по той же звезде — вернуть как было
    if (box.dataset.sel === b.dataset.star && formOf(box)) { resetQuick(box); return; }
    if (box.dataset.sel === b.dataset.star && !box.dataset.init) { resetQuick(box); return; }
    box.dataset.sel = b.dataset.star; paintQuick(box, Number(b.dataset.star));
    let f = formOf(box);
    if (!f) {
      f = document.createElement('form');
      f.method = 'post'; f.className = 'rv-inline'; f.setAttribute('data-rv-inline', ''); f.dataset.for = box.dataset.order;
      f.action = `/account/orders/${box.dataset.order}/review`;
      f.innerHTML = `<input type="hidden" name="rating"><input type="hidden" name="back" value="${box.dataset.back}">
        <label class="rv-inline-cap" for="rv-${box.dataset.order}">Комментарий <span>(необязательно)</span></label>
        <textarea id="rv-${box.dataset.order}" name="text" rows="2" maxlength="500" placeholder="Всё пришло и работает, рекомендую продавца!"></textarea>
        <div class="rv-inline-row"><button type="button" class="rv-inline-cancel" data-rv-cancel>Отмена</button><button type="submit" class="rv-inline-send">Отправить</button></div>`;
      if (box.dataset.text) f.text.value = box.dataset.text;
      if (box.dataset.init) f.querySelector('.rv-inline-send').textContent = 'Сохранить';
      const card = box.closest('.rate-card');
      if (card) card.append(f); else box.after(f);
      const ta = f.text;
      ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`; ta.classList.toggle('is-scroll', ta.scrollHeight > 140); });
      requestAnimationFrame(() => f.classList.add('is-in'));
    }
    f.rating.value = b.dataset.star;
  });

  // Удалить отзыв: первое нажатие спрашивает «Точно удалить?», второе удаляет
  document.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-rv-del]'); if (!d) return;
    if (!d.classList.contains('is-sure')) { d.classList.add('is-sure'); d.textContent = 'Точно удалить?'; return; }
    const id = d.dataset.order; d.disabled = true;
    try {
      const r = await fetch(`/account/orders/${id}/review/delete`, { method: 'POST', headers: { 'X-Requested-With': 'fetch' } });
      if (!r.ok) throw new Error();
      const box = document.querySelector(`[data-quick-review][data-order="${id}"]`);
      if (box) { delete box.dataset.init; delete box.dataset.sel; delete box.dataset.text; delete box.dataset.min; paintQuick(box, 0); }
      // разбор 8: звёзды выходят из строки с «Удалить», иначе новая форма отзыва сжималась внутри этой строки
      const row = box?.closest('.rv-stars-row'); if (row) row.replaceWith(box);
      document.querySelector(`[data-rv-inline][data-for="${id}"]`)?.remove(); document.querySelector(`[data-rv-text="${id}"]`)?.remove(); d.remove();
      const h = document.querySelector('.od-rate .rate-box-h b'); if (h) h.textContent = 'Как вам заказ?';
      window.resetToast('Отзыв удалён');
    } catch { d.disabled = false; window.resetToast('Не получилось удалить отзыв', true); }
  });
  // Отзыв отправляется без перезагрузки: звёзды остаются, форма закрывается, внизу маленькое «Отзыв сохранён»
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-rv-inline]'); if (!f) return;
    e.preventDefault();
    const btn = f.querySelector('.rv-inline-send'); btn.disabled = true;
    try {
      const r = await fetch(f.action, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(new FormData(f)) });
      if (!r.ok || !r.url.includes('reviewed=1')) throw new Error();
      const box = document.querySelector(`[data-quick-review][data-order="${f.dataset.for}"]`);
      if (box) { box.dataset.init = f.rating.value; box.dataset.sel = f.rating.value; box.dataset.text = f.text.value; paintQuick(box, Number(f.rating.value)); }
      f.remove(); window.resetToast('Отзыв сохранён');
      // «Ожидают оценки»: оценённый заказ уходит из полосы (решение Arthur, разбор 7)
      const card = box?.closest('[data-rate-card]');
      if (card) { card.classList.add('is-out'); setTimeout(() => { card.remove(); const st = document.querySelector('.rate-strip'); if (!st) return; const left = st.querySelectorAll('[data-rate-card]:not([hidden])').length; const n = st.querySelector('[data-rate-count]'); if (n) n.textContent = left || ''; st.hidden = !left; }, 200); }
      // Страница заказа: справа от звёзд появляется маленькое полупрозрачное «Удалить»
      else if (box && !document.querySelector(`[data-rv-del][data-order="${box.dataset.order}"]`)) {
        const row = document.createElement('div'); row.className = 'rv-stars-row'; box.before(row); row.append(box);
        row.insertAdjacentHTML('beforeend', `<button type="button" class="rv-del-chip" data-rv-del data-order="${box.dataset.order}">Удалить</button>`);
        const h = box.closest('.rate-box')?.querySelector('.rate-box-h b'); if (h) h.textContent = 'Ваша оценка';
      }
    } catch { btn.disabled = false; window.resetToast('Не получилось сохранить отзыв. Попробуйте ещё раз', true); }
  });

  // Поле данных: клик (двойной, тройной) в любом месте поля выделяет само значение, а не подпись «Пароль»
  document.addEventListener('mousedown', (e) => {
    const row = e.target.closest('.goods-row'); if (!row || e.target.closest('small, code, button')) return;
    e.preventDefault();
    const code = row.querySelector('code'); const r = document.createRange(); r.selectNodeContents(code);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  });

  // ---------- Выдача товара: скрыть/показать и копировать ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-secret-toggle]');
    if (t) { const on = t.closest('[data-secret]').classList.toggle('is-shown'); const l = t.querySelector('[data-secret-label]'); if (l) l.textContent = on ? 'Скрыть' : 'Показать'; }
    const more = e.target.closest('[data-instr-more]');
    if (more) { const open = more.closest('[data-instr]').classList.toggle('is-open'); more.textContent = open ? 'Свернуть' : 'Показать полностью'; }
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    // разбор 21: у кода в сообщении одно «Скопировано» — сама плашка на секунду становится зелёной с галочкой
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      if (!b.classList.contains('fm-copy')) { window.copyTip?.(b); b.classList.add('is-done'); setTimeout(() => b.classList.remove('is-done'), 1400); return; }
      // Разбор 25: код не меняется, над ним на секунду маленькая подсказка «✓ Скопировано» (CSS, .fm-copy.is-done::after)
      b.classList.remove('is-done'); void b.offsetWidth; b.classList.add('is-done'); clearTimeout(b._t);
      b._t = setTimeout(() => b.classList.remove('is-done'), 1400);
    } catch {}
  });
})();

// ---------- Сообщения: диалоги открываются без перезагрузки (как в Telegram), отправка, новые сообщения, «печатает», галочки ----------
(() => {
  const wrap = document.querySelector('.chat');
  const search = document.querySelector('[data-dlg-search]');
  if (search) search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0; document.querySelectorAll('.dlg').forEach((d) => { d.hidden = q && !d.dataset.dlgText.includes(q); if (!d.hidden) shown += 1; });
    // Разбор 23: пустой результат поиска — короткая надпись вместо пустой колонки
    const items = document.querySelector('.dlg-items'); let none = document.querySelector('.dlg-none');
    if (!none && items) { none = document.createElement('p'); none.className = 'dlg-none'; none.textContent = 'Ничего не найдено'; items.append(none); }
    if (none) none.hidden = shown > 0 || !q;
  });
  if (!wrap) return;
  let gen = 0; // при смене диалога старый опрос останавливается
  const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const time = (ms) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
  const tick = '<span class="tick"><svg viewBox="0 0 18 12" width="18" height="12"><path class="t1" d="M1 6.5l3.2 3.2L11 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path class="t2" d="M7.6 9.2l.5.5L15 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

  const start = () => {
    const chat = wrap.querySelector('[data-chat]');
    const my = ++gen;
    if (!chat) return;
    const id = chat.dataset.chat;
    const body = chat.querySelector('[data-chat-body]');
    const typing = chat.querySelector('[data-typing]');
    const form = chat.querySelector('[data-chat-form]');
    const ta = form.body;
    let readUpTo = Number(chat.dataset.read) || 0;
    const lastId = () => Math.max(0, ...[...body.querySelectorAll('[data-mid]')].map((x) => Number(x.dataset.mid)));
    const toBottom = (smooth) => body.scrollTo({ top: body.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    const add = (m) => {
      if (body.querySelector(`[data-mid="${m.id}"]`)) return;
      const empty = body.querySelector('[data-chat-empty]'); if (empty) empty.outerHTML = '';
      const el = document.createElement('div');
      if (m.sender === 'system') { el.className = 'msg-sys'; el.textContent = m.body; }
      else {
        el.className = `msg ${m.sender === 'buyer' ? 'msg-me' : 'msg-them'} is-new`;
        const q = m.reply_to ? `<button type="button" class="msg-q" data-goto="${m.reply_to}">${esc(m.quote || 'Сообщение')}</button>` : '';
        const im = m.images?.length ? `<span class="msg-imgs n${Math.min(m.images.length, 4)}">${m.images.map((u) => (u.startsWith('/u/a/') ? `<button type="button" class="ph-arch" data-arch-src="${esc(u)}"><span>Показать скриншот</span></button>` : `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Фото"></a>`)).join('')}</span>` : '';
        el.innerHTML = `<div class="msg-b">${q}${im}${m.body ? `<span class="msg-text">${m.html || esc(m.body)}</span>` : ''}<span class="msg-t">${time(m.created_at)}${m.sender === 'buyer' ? tick : ''}</span></div>`;
      }
      el.dataset.mid = m.id;
      body.insertBefore(el, typing);
    };
    const paintRead = () => body.querySelectorAll('.msg-me').forEach((el) => el.querySelector('.tick')?.classList.toggle('is-read', Number(el.dataset.mid) <= readUpTo));
    toBottom(false);
    // Поле растёт вместе с текстом до 180 px, дальше — тонкая прокрутка внутри
    const grow = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 270)}px`; ta.classList.toggle('is-scroll', ta.scrollHeight > 270); };
    const errBox = chat.querySelector('[data-chat-err]');
    const showErr = (t) => { if (!errBox) return; errBox.textContent = t; errBox.hidden = !t; };
    const ERR = { limited: 'Аккаунт ограничен: писать сообщения сейчас нельзя. Напишите в поддержку.', empty: 'Напишите сообщение или прикрепите фото.', too_long: 'Сообщение слишком длинное: до 2000 символов.', too_many_images: 'Можно прикрепить до 4 фото.', bad_image: 'Не получилось загрузить фото. Попробуйте другое.', auth: 'Сессия закончилась — войдите снова.' };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    // Фото: до 4, уменьшаем в браузере до 1600 px (jpeg), показываем превью с крестиком
    const filesBox = chat.querySelector('[data-files]');
    const attach = chat.querySelector('[data-attach]');
    let files = [];
    const paintFiles = () => {
      filesBox.hidden = !files.length;
      filesBox.innerHTML = files.map((u, i) => `<span class="conv-file"><img src="${u}" alt=""><button type="button" data-file-del="${i}" aria-label="Убрать фото">×</button></span>`).join('');
    };
    const shrink = (file) => new Promise((ok, fail) => {
      // CSP разрешает картинки только data: — читаем файл через FileReader, а не blob-ссылку
      const rd = new FileReader();
      rd.onload = () => {
        const img = new Image();
        img.onload = () => {
          const k = Math.min(1, 1280 / Math.max(img.width, img.height)); // 1280 px хватает, чтобы читать скриншоты
          const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          const w = c.toDataURL('image/webp', 0.8); ok(w.startsWith('data:image/webp') ? w : c.toDataURL('image/jpeg', 0.8));
        };
        img.onerror = fail; img.src = rd.result;
      };
      rd.onerror = fail; rd.readAsDataURL(file);
    });
    attach.addEventListener('change', async () => {
      for (const f of [...attach.files]) { if (files.length >= 4) break; try { files.push(await shrink(f)); } catch {} }
      attach.value = ''; paintFiles(); ta.focus();
    });
    filesBox.addEventListener('click', (e) => { const b = e.target.closest('[data-file-del]'); if (b) { files.splice(Number(b.dataset.fileDel), 1); paintFiles(); } });
    // Ответ и ответ цитатой
    const replyBox = chat.querySelector('[data-reply]');
    let reply = null;
    chat.setReply = (mid, quote) => {
      reply = { replyTo: mid, quote };
      replyBox.querySelector('[data-reply-text]').textContent = quote; replyBox.hidden = false; ta.focus();
    };
    replyBox.querySelector('[data-reply-cancel]').addEventListener('click', () => { reply = null; replyBox.hidden = true; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = ta.value.trim(); if (!text && !files.length) return;
      const payload = { body: text, images: files, ...(reply || {}) };
      ta.value = ''; grow(); const keepFiles = files; files = []; paintFiles(); reply = null; replyBox.hidden = true;
      try {
        const r = await fetch(`/api/messages/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const j = await r.json().catch(() => ({ ok: false, error: r.status === 413 ? 'too_many_images' : '' }));
        if (j.ok) { showErr(''); add(j.message); toBottom(true); } else { ta.value = text; grow(); files = keepFiles; paintFiles(); showErr(ERR[j.error] || 'Сообщение не отправилось. Попробуйте ещё раз.'); }
      } catch { ta.value = text; grow(); files = keepFiles; paintFiles(); showErr('Нет связи. Сообщение не отправилось, попробуйте ещё раз.'); }
    });
    const poll = async () => {
      if (my !== gen) return;
      try {
        const r = await fetch(`/api/messages/${id}?after=${lastId()}`);
        const j = await r.json();
        if (my !== gen) return;
        if (j.ok) {
          const near = body.scrollHeight - body.scrollTop - body.clientHeight < 120;
          j.messages.forEach(add);
          readUpTo = j.readUpTo; paintRead();
          typing.hidden = !j.typing;
          if (j.messages.length || j.typing) { if (near) toBottom(true); }
          document.querySelectorAll('[data-msg-count]').forEach((el) => { el.innerHTML = j.unread ? `<span class="acct-badge">${j.unread}</span>` : ''; });
        }
      } catch {}
      setTimeout(poll, document.hidden ? 8000 : 2500);
    };
    setTimeout(poll, 2500);
  };

  // Открыть диалог внутри раздела: подменяем только правую часть, страница не перезагружается
  const open = async (href, push) => {
    const conv = wrap.querySelector('.conv');
    conv.classList.add('is-loading');
    try {
      const r = await fetch(href, { headers: { Accept: 'text/html' } });
      if (!r.ok || r.redirected) throw new Error('nav');
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      const next = doc.querySelector('.chat .conv');
      if (!next) throw new Error('nav');
      conv.replaceWith(next);
      // Детали заказа под перепиской — свои у каждого диалога
      document.querySelector('.msg-details')?.remove();
      const nextDet = doc.querySelector('.msg-details'); if (nextDet) wrap.after(nextDet);
      window.dispatchEvent(new Event('reset:dialog'));
      // Мастер «Помощь с товаром» — свой у каждого заказа
      document.querySelector('[data-hw]')?.remove();
      const nextHw = doc.querySelector('[data-hw]'); if (nextHw) document.body.append(nextHw);
      wrap.classList.toggle('has-active', Boolean(next.dataset.chat));
      wrap.querySelectorAll('.dlg').forEach((d) => {
        const on = d.getAttribute('href') === href;
        d.classList.toggle('is-on', on);
        if (on) { d.classList.toggle('is-unread', false); const n = d.querySelector('.acct-badge'); if (n) n.outerHTML = ''; }
      });
      if (push) history.pushState({ dlg: href }, '', href);
      document.title = doc.title;
      start();
    } catch { location.href = href; }
  };
  wrap.addEventListener('click', (e) => {
    const a = e.target.closest('a.dlg, a.conv-back');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    if (a.getAttribute('href') !== location.pathname) open(a.getAttribute('href'), true);
  });
  // ПКМ по сообщению: «Скопировать», «Ответить», «Ответить цитатой» (если выделен фрагмент этого сообщения)
  const menu = document.createElement('div');
  menu.className = 'ctx'; menu.hidden = true; menu.setAttribute('role', 'menu');
  document.body.append(menu);
  const hideMenu = () => { menu.hidden = true; };
  let ctxMsg = null; let ctxSel = '';
  wrap.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('.conv-body .msg-b'); if (!b) return;
    e.preventDefault();
    ctxMsg = b.closest('[data-mid]');
    const sel = window.getSelection(); ctxSel = sel && !sel.isCollapsed && b.contains(sel.anchorNode) ? sel.toString().trim() : '';
    menu.innerHTML = `<button type="button" data-ctx="copy">Скопировать</button><button type="button" data-ctx="reply">Ответить</button>${ctxSel ? '<button type="button" data-ctx="quote">Ответить цитатой</button>' : ''}`;
    menu.hidden = false;
    const x = Math.min(e.clientX, window.innerWidth - menu.offsetWidth - 8); const y = Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 8);
    menu.style.left = `${x}px`; menu.style.top = `${y}px`;
  });
  const textOf = (m) => m.querySelector('.msg-text')?.textContent.trim() || (m.querySelector('.msg-imgs') ? 'Фото' : '');
  menu.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-ctx]'); if (!a || !ctxMsg) return;
    const chat = wrap.querySelector('[data-chat]');
    if (a.dataset.ctx === 'copy') { try { await navigator.clipboard.writeText(ctxSel || textOf(ctxMsg)); window.copyTip?.(ctxMsg); } catch {} }
    if (a.dataset.ctx === 'reply') chat?.setReply(Number(ctxMsg.dataset.mid), textOf(ctxMsg).slice(0, 120));
    if (a.dataset.ctx === 'quote') chat?.setReply(Number(ctxMsg.dataset.mid), ctxSel.slice(0, 300));
    hideMenu();
  });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) hideMenu(); });
  document.addEventListener('scroll', hideMenu, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideMenu(); });
  const flash = (el) => { el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash'); };
  const toast = (t) => window.resetToast(t);
  wrap.addEventListener('click', (e) => {
    const q = e.target.closest('[data-goto]');
    if (q) {
      const m = wrap.querySelector(`.conv-body [data-mid="${q.dataset.goto}"]`); const body = wrap.querySelector('.conv-body');
      if (m && body) { body.scrollTo({ top: m.offsetTop - body.clientHeight / 3, behavior: 'smooth' }); flash(m.querySelector('.msg-b') || m); }
      return;
    }
    if (e.target.closest('[data-show-instr]')) {
      // «Показать инструкцию» — к инструкции в деталях заказа под чатом, раскрыть и подсветить
      const box = document.querySelector('.msg-details [data-instr]') || document.querySelector('.msg-details .cp-goods');
      if (box) {
        if (box.matches('[data-instr]') && !box.classList.contains('is-open')) box.querySelector('[data-instr-toggle]')?.click();
        detSeen();
        // ждём, пока инструкция раскроется, и прокручиваем один раз — к началу блока
        requestAnimationFrame(() => { const nav = document.querySelector('.acc-link.is-on'); const off = nav ? nav.getBoundingClientRect().top : 90; const y = box.getBoundingClientRect().top + window.scrollY - off; window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' }); setTimeout(() => { box.classList.remove('is-hl'); void box.offsetWidth; box.classList.add('is-hl'); }, 500); });
      }
    }
  });
  window.addEventListener('popstate', () => { if (location.pathname.startsWith('/account/messages')) open(location.pathname, false); });
  start();
})();

// Настройки: тумблер «Скидки и акции» сохраняется сразу, без перезагрузки
(() => {
  // Дата рождения с клавиатуры: точки ставятся сами (06092002 → 06.09.2002)
  document.addEventListener('input', (e) => {
    const t = e.target; if (!t.matches?.('[data-date-mask]')) return;
    const d = t.value.replace(/\D/g, '').slice(0, 8);
    t.value = [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('.');
  });
  document.querySelectorAll('[data-live-switch]').forEach((sw) => {
    sw.addEventListener('change', async () => {
      const f = sw.form;
      try {
        const r = await fetch(f.action, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'fetch' }, body: new URLSearchParams(new FormData(f)) });
        if (!r.ok) throw new Error();
      } catch { sw.checked = !sw.checked; window.resetToast('Не сохранилось. Попробуйте ещё раз', true); }
    });
  });
})();

// Свой выпадающий список (тема, заказ): кнопка + список, значение в скрытом поле
(() => {
  const close = (dd) => { const l = dd.querySelector('.sdd-list'); l.hidden = true; dd.classList.remove('is-open'); dd.querySelector('.sdd-btn').setAttribute('aria-expanded', 'false'); };
  const pick = (dd, li) => {
    dd.querySelector('input').value = li.dataset.v;
    dd.querySelector('[data-dd-label]').textContent = li.textContent;
    dd.querySelectorAll('li').forEach((x) => x.setAttribute('aria-selected', x === li ? 'true' : 'false'));
    dd.dispatchEvent(new CustomEvent('dd-change', { bubbles: true, detail: li.dataset.v }));
  };
  window.resetDd = { pick };
  // Сортировка покупок: выбор сразу применяет
  document.addEventListener('dd-change', (e) => { const w = e.target.closest('[data-dd-submit]'); if (w) w.closest('form').submit(); });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.sdd-btn');
    document.querySelectorAll('[data-dd].is-open').forEach((dd) => { if (!dd.contains(e.target)) close(dd); });
    if (btn && btn.closest('[data-dd]')) { const dd = btn.closest('[data-dd]'); const l = dd.querySelector('.sdd-list'); const on = l.hidden; l.hidden = !on; dd.classList.toggle('is-open', on); btn.setAttribute('aria-expanded', String(on)); return; }
    const li = e.target.closest('[data-dd] li'); if (li) { const dd = li.closest('[data-dd]'); pick(dd, li); close(dd); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('[data-dd].is-open').forEach(close); });
})();

// Поддержка: круглая кнопка справа внизу → компактное окно обращения. Отправка без перезагрузки
(() => {
  const sup = document.querySelector('[data-sup]');
  const forms = document.querySelectorAll('[data-sup-form]');
  let ordersLoaded = null;
  const loadOrders = (f) => {
    const box = f.querySelector('[data-sup-orders]'); if (!box) return Promise.resolve();
    const dd = box.querySelector('[data-dd-orders]');
    ordersLoaded = ordersLoaded || fetch('/api/support/orders').then((r) => r.json()).catch(() => ({ orders: [] }));
    return ordersLoaded.then((j) => {
      if (dd.dataset.filled) return;
      dd.dataset.filled = '1';
      const ul = dd.querySelector('ul');
      j.orders.forEach((o) => { const li = document.createElement('li'); li.setAttribute('role', 'option'); li.dataset.v = o.id; li.textContent = `№ ${o.number} · ${o.title}`; ul.append(li); });
      const pre = dd.dataset.preset && ul.querySelector(`li[data-v="${CSS.escape(dd.dataset.preset)}"]`);
      if (pre) window.resetDd.pick(dd, pre);
      if (!j.orders.length) box.hidden = true;
    });
  };
  const topicOf = (f) => f.querySelector('input[name="topic"]')?.value;
  const syncOrders = (f) => { const box = f.querySelector('[data-sup-orders]'); if (!box) return; const on = topicOf(f) === 'order'; if (on) loadOrders(f).then(() => { if (box.querySelector('li + li')) box.hidden = false; }); else box.hidden = true; };
  forms.forEach((f) => {
    f.addEventListener('dd-change', () => syncOrders(f));
    if (!sup || !sup.contains(f)) syncOrders(f);
    const err = f.querySelector('[data-sup-err]');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(f));
      if ((data.message || '').trim().length < 5) { err.textContent = 'Напишите хотя бы пару слов.'; err.hidden = false; return; }
      const btn = f.querySelector('.sup-send'); btn.disabled = true; err.hidden = true;
      try {
        const r = await fetch('/api/support', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error);
        const done = f.parentElement.querySelector('[data-sup-done]') || null;
        if (done) { f.hidden = true; done.hidden = false; const t = done.querySelector('[data-sup-done-text]'); if (t) t.textContent = `Номер ${j.id}. Ответ придёт на ${j.email}.`; f.reset(); f.message.value = ''; }
        else f.submit();
      } catch (x) {
        err.textContent = x.message === 'email' ? 'Проверьте почту.' : x.message === 'short' ? 'Напишите хотя бы пару слов.' : 'Не получилось отправить. Попробуйте ещё раз через минуту.';
        err.hidden = false;
      }
      btn.disabled = false;
    });
  });
  if (!sup) return;
  const f = sup.querySelector('[data-sup-form]');
  const open = (orderId) => {
    clearTimeout(sup._hideT); sup.hidden = false; requestAnimationFrame(() => sup.classList.add('is-in'));
    const dd = f.querySelector('[data-dd-orders]');
    if (orderId && dd) {
      const topic = f.querySelector('[data-dd]'); const li = topic.querySelector('li[data-v="order"]'); if (li) window.resetDd.pick(topic, li);
      dd.dataset.preset = orderId;
      loadOrders(f).then(() => { const pre = dd.querySelector(`li[data-v="${CSS.escape(orderId)}"]`); if (pre) window.resetDd.pick(dd, pre); });
    }
    syncOrders(f);
    setTimeout(() => f.message?.focus(), 60);
  };
  const close = () => { sup.classList.remove('is-in'); sup._hideT = setTimeout(() => { sup.hidden = true; }, 180); };
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-sup-open]');
    if (o) { e.preventDefault(); if (sup.classList.contains('is-in') && !o.dataset.order) { if (Date.now() - (sup._openedAt || 0) > 400) close(); } else { sup._openedAt = Date.now(); open(o.dataset.order); } return; } // двойной клик не закрывает только что открытое окно
    if (e.target.closest('[data-sup-close]')) close();
    if (e.target.closest('[data-sup-again]')) { sup.querySelector('[data-sup-done]').hidden = true; f.hidden = false; f.message.focus(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sup.hidden) close(); });
})();

// Мастер «Помощь с товаром»: список ситуаций → экран с подсказкой → чат, спор или поддержка
(() => {
  let hw = null;
  const show = (key) => {
    const back = hw.querySelector('[data-hw-back]');
    hw.querySelectorAll('[data-hw-step]').forEach((s) => { s.hidden = s.dataset.hwStep !== key; });
    back.hidden = key === 'menu';
  };
  const open = () => { show('menu'); clearTimeout(hw._hideT); hw.hidden = false; document.documentElement.classList.add('modal-open'); requestAnimationFrame(() => hw.classList.add('is-in')); };
  const close = () => { hw.classList.remove('is-in'); document.documentElement.classList.remove('modal-open'); hw._hideT = setTimeout(() => { hw.hidden = true; }, 180); };
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-hw-open]')) { hw = document.querySelector('[data-hw]'); if (hw) open(); return; }
    if (!hw || hw.hidden) return;
    const form = hw.querySelector('[data-hw-form]');
    const go = e.target.closest('[data-hw-go]');
    if (go) {
      const k = go.dataset.hwGo;
      if ((k === 'dispute' || k === 'refund') && form) {
        form.kind.value = k;
        hw.querySelector('[data-hw-form-title]').textContent = k === 'refund' ? 'Запросить возврат' : 'Открыть спор';
        // Разбор 25: причина обязательна — заранее выбрана, только если человек пришёл с экрана конкретной проблемы
        form.querySelectorAll('input[name="reason"]').forEach((x) => { x.checked = x.value === (go.dataset.reason || (k === 'refund' ? 'not_received' : '')); });
        resetConfirm(form); show('dispute'); return;
      }
      show(k); return;
    }
    if (e.target.closest('[data-hw-back]')) { show('menu'); return; }
    const chat = e.target.closest('[data-hw-chat]');
    if (chat) {
      const ta = document.querySelector('[data-chat-form] textarea');
      if (ta) { e.preventDefault(); close(); setTimeout(() => ta.focus(), 200); }
      return;
    }
    if (e.target.closest('[data-hw-desc]')) {
      close(); const d = document.querySelector('[data-desc]');
      if (d) setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
      return;
    }
    if (e.target.closest('[data-hw-close]')) close();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && hw && !hw.hidden) close(); });
  // Разбор 25: спор и возврат — сначала проверка причины, потом подтверждение «Да, открыть спор»
  const err = (f, msg) => { const el = f.querySelector('[data-hw-err]'); el.textContent = msg; el.hidden = !msg; };
  function resetConfirm(f) { f.dataset.sure = ''; f.querySelector('[data-hw-confirm]').hidden = true; f.querySelector('[data-hw-submit]').hidden = false; err(f, ''); f.querySelectorAll('.help-reasons, [data-hw-text]').forEach((x) => { x.inert = false; }); }
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-hw-form]'); if (!f) return;
    if (f.dataset.sure === '1') { f.querySelector('[data-hw-confirm-yes]').disabled = true; return; } // подтверждено — отправляем
    e.preventDefault();
    const reason = f.querySelector('input[name="reason"]:checked'); const text = f.text.value.trim();
    if (!reason) { err(f, 'Выберите причину'); return; }
    if (reason.value === 'other' && text.length < 10) { err(f, 'Опишите, что случилось: хотя бы пару слов'); f.text.focus(); return; }
    err(f, ''); const refund = f.kind.value === 'refund';
    f.querySelector('[data-hw-confirm-title]').textContent = refund ? 'Запросить возврат?' : 'Открыть спор?';
    f.querySelector('[data-hw-confirm-text]').textContent = `Причина: ${reason.closest('label').textContent.trim()}${text ? ` — «${text.length > 80 ? `${text.slice(0, 80)}…` : text}»` : ''}. Деньги не уйдут продавцу, пока поддержка не примет решение.`;
    f.querySelector('[data-hw-confirm-yes]').textContent = refund ? 'Да, запросить возврат' : 'Да, открыть спор';
    f.querySelector('[data-hw-submit]').hidden = true; f.querySelector('[data-hw-confirm]').hidden = false; f.dataset.sure = '1';
    f.querySelectorAll('.help-reasons, [data-hw-text]').forEach((x) => { x.inert = true; });
  });
  document.addEventListener('click', (e) => {
    const no = e.target.closest('[data-hw-confirm-no]'); if (no) { resetConfirm(no.closest('[data-hw-form]')); return; }
    const ask = e.target.closest('[data-close-ask]'); if (ask) { ask.hidden = true; ask.closest('form').querySelector('[data-close-confirm]').hidden = false; return; }
    const cn = e.target.closest('[data-close-no]'); if (cn) { const f = cn.closest('form'); f.querySelector('[data-close-confirm]').hidden = true; f.querySelector('[data-close-ask]').hidden = false; }
  });
  document.addEventListener('change', (e) => { const f = e.target.closest('[data-hw-form]'); if (f && e.target.name === 'reason') { err(f, ''); f.text.placeholder = e.target.value === 'other' ? 'Опишите, что случилось (обязательно)' : 'Коротко опишите, что не так'; } });
})();

// Длинная инструкция раскрывается на месте; «Детали заказа» в шапке чата — плавная прокрутка вниз
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-instr-toggle]');
  if (t) {
    const box = t.closest('[data-instr]'); const open = box.classList.toggle('is-open');
    t.setAttribute('aria-expanded', String(open)); t.querySelector('span').textContent = open ? 'Свернуть' : 'Развернуть';
    if (!open) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  const d = e.target.closest('[data-scroll-details]');
  if (d) { const el = document.getElementById('order-details'); if (el) { e.preventDefault(); detSeen(); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
});

// Маленькое уведомление снизу по центру — одно на весь сайт
window.resetToast = (text, warn = false, closable = false) => {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const n = document.createElement('div'); n.className = `toast${warn ? ' is-warn' : ''}`; n.setAttribute('role', 'status');
  n.innerHTML = warn ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5h.01"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  n.append(document.createTextNode(text)); document.body.append(n);
  // Разбор 14: подсказка с крестиком держится 10 секунд
  const ms = closable ? 10000 : warn ? 4200 : 2200;
  if (closable) { const x = document.createElement('button'); x.type = 'button'; x.className = 'toast-x'; x.setAttribute('aria-label', 'Закрыть'); x.textContent = '×'; x.onclick = () => n.remove(); n.append(x); }
  setTimeout(() => n.classList.add('is-out'), ms); setTimeout(() => n.remove(), ms + 400);
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-toast-x]'); if (b) window.resetToast(b.dataset.toastX, true, true); });

// «Сообщения»: чат по высоте экрана, чтобы поле ввода было видно сразу, а снизу выглядывала полоска «ниже детали заказа».
// Кнопка «Детали заказа» мигает, пока покупатель её не заметит (наведение или клик) — потом в этом диалоге больше никогда.
const detKey = () => { const m = location.pathname.match(/^\/account\/messages\/([^/]+)/); return m ? `reset:det-seen:${m[1]}` : null; };
const detIsSeen = () => { try { return localStorage.getItem(detKey()) === '1'; } catch { return true; } };
function detSeen() {
  const k = detKey(); if (!k) return;
  try { localStorage.setItem(k, '1'); } catch {}
  document.querySelectorAll('.conv-order.is-blink, .msg-instr.is-blink').forEach((b) => b.classList.remove('is-blink'));
  document.querySelectorAll('.conv-order-tip').forEach((t) => t.remove());
}
function msgFit() {
  const chat = document.querySelector('.acc-msgs .msg-chat'); if (!chat) return;
  // У body бывает zoom (крупный шрифт сайта): координаты экрана делим на него
  const z = parseFloat(getComputedStyle(document.body).zoom) || 1;
  const top = chat.getBoundingClientRect().top + window.scrollY;
  // чат до низа экрана; что под ним есть «Детали заказа», подсказывает мигающая кнопка с подсказкой
  chat.style.setProperty('--chat-h', `${Math.max(440, (window.innerHeight - top) / z - 16)}px`);
}
function msgHints() {
  msgFit();
  const k = detKey(); const btn = document.querySelector('.conv-order');
  if (!k || !btn) return;
  // Разбор 21: только на первых 3 заказах; через 2,5 с (успеть прочитать приветствие) мигают «Детали заказа» и «Показать инструкцию»,
  // пока покупатель не нажмёт одну из них; подсказка «Ваш товар… под чатом» появляется вместе с миганием
  if (btn.dataset.hint !== '1' || detIsSeen()) return;
  // Разбор 29: мигают по очереди, а не вместе. 3 с тишина → 3 с «Детали заказа» → ещё 5 с ждём;
  // если на «Детали заказа» так и не навели — 3 с «Показать инструкцию»; потом круг повторяется.
  // Нажатие на любую из кнопок (или прокрутка к деталям) гасит подсказку в этом заказе навсегда.
  if (msgHints.active === k) return;
  msgHints.active = k; clearTimeout(msgHints.t1); clearTimeout(msgHints.t2);
  const alive = () => detKey() === k && !detIsSeen();
  const blink = (sel, ms) => {
    document.querySelectorAll(sel).forEach((x) => x.classList.add('is-blink'));
    setTimeout(() => document.querySelectorAll(sel).forEach((x) => x.classList.remove('is-blink')), ms);
  };
  const tip = (b) => {
    if (msgHints.tipGone === k || b.querySelector('.conv-order-tip')) return;
    b.insertAdjacentHTML('beforeend', '<span class="conv-order-tip" role="status">Ваш товар, инструкция и оценка — под чатом<b>Нажмите для быстрого спуска</b></span>');
    const hideTip = () => { msgHints.tipGone = k; document.querySelectorAll('.conv-order-tip').forEach((t) => { t.classList.add('is-out'); setTimeout(() => t.remove(), 250); }); };
    b.addEventListener('mousemove', hideTip, { once: true });
    clearTimeout(msgHints.tipT); msgHints.tipT = setTimeout(hideTip, 30000);
  };
  let hovered = false;
  const cycle = () => {
    if (!alive()) { msgHints.active = null; return; }
    hovered = false;
    const b = document.querySelector('.conv-order');
    if (b) { b.addEventListener('mouseenter', () => { hovered = true; }, { once: true }); tip(b); }
    blink('.conv-order', 4400); // две полные волны: вторая гаснет сама, без обрыва
    msgHints.t2 = setTimeout(() => {
      if (!alive()) { msgHints.active = null; return; }
      if (!hovered) blink('.conv-body .msg-instr', 4400);
      msgHints.t1 = setTimeout(cycle, 9000);
    }, 9400);
  };
  msgHints.t1 = setTimeout(cycle, 3000);
}
window.addEventListener('resize', msgFit);
window.addEventListener('reset:dialog', msgHints);
window.addEventListener('scroll', () => { const el = document.getElementById('order-details'); if (el && el.getBoundingClientRect().top < window.innerHeight * 0.5) detSeen(); }, { passive: true });
function msgInit() {
  msgHints();
  // Детали заказа подставляются при переключении диалога без перезагрузки — пересчитать высоту чата и подсказки
  const host = document.querySelector('.acc-msgs .msg-chat')?.parentElement;
  if (host) new MutationObserver(() => { clearTimeout(msgInit.t); msgInit.t = setTimeout(msgHints, 30); }).observe(host, { childList: true });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', msgInit); else msgInit();

// «Купить снова» (разбор 27): переносим параметры прошлого заказа на страницу товара, оплата — как обычно
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-rep-open]'); if (!a) return;
  try { const o = JSON.parse(a.dataset.options || '{}'); if (Object.keys(o).length) sessionStorage.setItem(`reset:opts:${a.dataset.slug}`, JSON.stringify(o)); } catch {}
});

// 2.12.3: магазин в избранное (страница магазина и вкладка «Магазины»)
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-store-fav]'); if (!b || b.disabled) return;
  const on = b.getAttribute('aria-pressed') !== 'true';
  b.disabled = true;
  try {
    const r = await fetch('/api/favorite-stores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storeId: b.dataset.storeFav, on }) });
    const j = await r.json();
    if (j.ok) {
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('is-on', on);
      const label = b.querySelector('span'); if (label) label.textContent = on ? 'В избранном' : 'В избранное';
      const row = b.closest('[data-fav-store-row]'); if (row && !on) row.classList.add('is-gone');
    }
  } catch {}
  b.disabled = false;
});

// 2.16: аватар — обрезаем по центру в квадрат 256 px и сохраняем без перезагрузки
(() => {
  const box = document.querySelector('[data-ava-box]'); if (!box) return;
  const input = box.querySelector('[data-ava-input]'); const del = box.querySelector('[data-ava-del]'); const err = box.querySelector('[data-ava-err]');
  const upLabel = input.closest('label');
  const AVA_NONE = '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><circle cx="12" cy="9.6" r="3.9" fill="#fff"/><path d="M4.6 21.2c1.2-3.9 4.1-5.9 7.4-5.9s6.2 2 7.4 5.9" fill="#fff"/></svg>';
  const paint = (url) => {
    document.querySelectorAll('[data-ava]').forEach((a) => {
      a.classList.toggle('ava-img', Boolean(url));
      a.classList.toggle('ava-none', !url);
      a.innerHTML = url ? `<img src="${url}" alt="">` : AVA_NONE;
    });
    del.hidden = !url; upLabel.lastChild.textContent = url ? 'Заменить' : 'Загрузить';
  };
  const fail = (t) => { err.textContent = t; err.hidden = false; };
  const send = async (payload) => {
    err.hidden = true;
    try {
      const r = await fetch('/account/settings/avatar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const j = await r.json(); if (j.ok) paint(j.avatar); else fail(j.error || 'Не получилось.');
    } catch { fail('Нет связи. Попробуйте ещё раз.'); }
  };
  input.addEventListener('change', () => {
    const f = input.files[0]; input.value = ''; if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return fail('Подойдёт JPG, PNG или WebP.');
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => crop(img);
      img.onerror = () => fail('Не удалось открыть картинку.');
      img.src = fr.result;
    };
    fr.readAsDataURL(f);
  });
  del.addEventListener('click', () => send({ remove: true }));
  // Окно обрезки: двигать картинку мышью или пальцем, приближать ползунком или колёсиком
  function crop(img) {
    const V = 260; const base = V / Math.min(img.width, img.height);
    let k = 1; let x = 0; let y = 0;
    const d = document.createElement('div'); d.className = 'ava-crop';
    d.innerHTML = `<div class="ava-crop-box" role="dialog" aria-modal="true" aria-label="Фото профиля"><b>Фото профиля</b>
      <div class="ava-crop-view"></div>
      <input class="ava-crop-zoom" type="range" min="1" max="3" step="0.01" value="1" aria-label="Масштаб">
      <div class="ava-crop-row"><button type="button" class="acc-btn acc-btn-ghost" data-x>Отмена</button><button type="button" class="acc-btn" data-ok>Сохранить</button></div></div>`;
    const view = d.querySelector('.ava-crop-view'); const zoom = d.querySelector('.ava-crop-zoom'); view.append(img);
    const s = () => base * k;
    const clamp = () => { x = Math.min(0, Math.max(V - img.width * s(), x)); y = Math.min(0, Math.max(V - img.height * s(), y)); };
    const draw = () => { clamp(); img.style.transform = `translate(${x}px, ${y}px) scale(${s()})`; };
    const setK = (nk) => { const c = V / 2; const old = s(); k = Math.min(3, Math.max(1, nk)); x = c - (c - x) * s() / old; y = c - (c - y) * s() / old; zoom.value = k; draw(); };
    x = (V - img.width * base) / 2; y = (V - img.height * base) / 2; draw();
    let drag = null;
    view.addEventListener('pointerdown', (e) => { drag = { px: e.clientX, py: e.clientY, x, y }; view.setPointerCapture(e.pointerId); });
    view.addEventListener('pointermove', (e) => { if (!drag) return; x = drag.x + e.clientX - drag.px; y = drag.y + e.clientY - drag.py; draw(); });
    view.addEventListener('pointerup', () => { drag = null; });
    view.addEventListener('wheel', (e) => { e.preventDefault(); setK(k - e.deltaY * 0.002); }, { passive: false });
    zoom.addEventListener('input', () => setK(Number(zoom.value)));
    const close = () => { d.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc);
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-x]')) close(); });
    d.querySelector('[data-ok]').addEventListener('click', () => {
      const c = document.createElement('canvas'); c.width = c.height = 256; const r = 256 / V;
      c.getContext('2d').drawImage(img, x * r, y * r, img.width * s() * r, img.height * s() * r);
      close(); send({ image: c.toDataURL('image/jpeg', 0.86) });
    });
    document.body.append(d); d.querySelector('[data-ok]').focus();
  }
})();

// 2.16: удаление аккаунта — кнопка активна, только когда введено «УДАЛИТЬ»
document.addEventListener('input', (e) => {
  const i = e.target.closest('[data-del-confirm]'); if (!i) return;
  const go = i.form.querySelector('[data-del-go]'); if (go) go.disabled = i.value.trim().toUpperCase() !== 'УДАЛИТЬ';
});

// «Сообщения»: блок занимает всё окно от заголовка до низа экрана, подвал — сразу под ним
(() => {
  const chat = document.querySelector('.chat'); if (!chat || chat.closest('.acc-msgs')) return; // у «Сообщений» своя высота (msgFit)
  const fit = () => { if (window.innerWidth <= 760) { chat.style.removeProperty('--chat-h'); return; } const r = chat.getBoundingClientRect(); const z = (r.height / chat.offsetHeight) || 1; /* на сайте есть масштаб (zoom) */ chat.style.setProperty('--chat-h', `${Math.max(380, (window.innerHeight - (r.top + window.scrollY) - 14) / z)}px`); };
  fit(); window.addEventListener('resize', fit);
})();

// «Ожидают оценки»: крестик скрывает карточку; скрытые запоминаются в этом браузере
(() => {
  const KEY = 'reset-rate-hidden';
  let hidden = [];
  try { hidden = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch {}
  const strip = document.querySelector('.rate-strip'); if (!strip) return;
  const sync = () => {
    const left = [...strip.querySelectorAll('[data-rate-card]')].filter((c) => !c.hidden).length;
    const n = strip.querySelector('[data-rate-count]'); if (n) n.textContent = left || '';
    strip.hidden = !left;
  };
  strip.querySelectorAll('[data-rate-card]').forEach((c) => { if (hidden.includes(c.dataset.rateCard)) c.hidden = true; });
  sync();
  strip.addEventListener('click', (e) => {
    const x = e.target.closest('[data-rate-hide]'); if (!x) return;
    const card = x.closest('[data-rate-card]');
    card.classList.add('is-out');
    setTimeout(() => { card.hidden = true; sync(); }, 200);
    hidden = [...new Set([...hidden, card.dataset.rateCard])].slice(-200);
    try { localStorage.setItem(KEY, JSON.stringify(hidden)); } catch {}
  });
})();

// 7.12.9.8: скрытый текст в автосообщении продавца открывается нажатием (при новом открытии чата снова скрыт)
document.addEventListener('click', (e) => { const s = e.target.closest('.fm-spoiler'); if (s) s.classList.toggle('is-open'); });
document.addEventListener('keydown', (e) => { const s = e.target.closest?.('.fm-spoiler'); if (s && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); s.classList.toggle('is-open'); } });

// Спор: сообщение поддержке без перезагрузки (блок «Поддержка по спору»).
// Разбор 31: фото скрепкой и Ctrl+V (до 4), как у продавца; не больше 3 сообщений подряд (разбор 30)
const casePics = new WeakMap();
const shrinkPic = (f) => new Promise((ok) => { const r = new FileReader(); r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1280 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); const w = c.toDataURL('image/webp', 0.8); ok(w.startsWith('data:image/webp') ? w : c.toDataURL('image/jpeg', 0.8)); }; img.onerror = () => ok(r.result); img.src = r.result; }; r.readAsDataURL(f); });
const drawCasePics = (box) => {
  const wrap = box.querySelector('[data-case-pics]'); if (!wrap) return; const pics = casePics.get(box) || [];
  wrap.hidden = !pics.length; wrap.textContent = '';
  pics.forEach((u, i) => { const sp = document.createElement('span'); sp.className = 'case-pic'; const im = document.createElement('img'); im.src = u; im.alt = ''; const x = document.createElement('button'); x.type = 'button'; x.dataset.caseUnpic = String(i); x.setAttribute('aria-label', 'Убрать фото'); x.textContent = '×'; sp.append(im, x); wrap.append(sp); });
};
const addCasePics = async (box, files) => {
  const pics = casePics.get(box) || [];
  if (pics.length >= 4) { window.resetToast?.('Можно прикрепить до 4 фото', true); return; }
  for (const f of files.slice(0, 4 - pics.length)) { if (f.size > 15e6) { window.resetToast?.('Фото больше 15 МБ', true); continue; } pics.push(await shrinkPic(f)); }
  casePics.set(box, pics); drawCasePics(box);
};
document.addEventListener('change', async (e) => {
  const inp = e.target.closest?.('[data-case-file]'); if (!inp || !inp.closest('.od-side, .msg-details, .od')) return;
  await addCasePics(inp.closest('[data-case]'), [...inp.files]); inp.value = '';
});
document.addEventListener('paste', async (e) => {
  const ta = e.target.closest?.('[data-case-form] textarea'); if (!ta || ta.disabled) return;
  const files = [...(e.clipboardData?.files || [])].filter((x) => /^image\//.test(x.type)); if (!files.length) return;
  e.preventDefault(); await addCasePics(ta.closest('[data-case]'), files);
});
document.addEventListener('click', (e) => {
  const x = e.target.closest?.('[data-case-unpic]'); if (!x) return;
  const box = x.closest('[data-case]'); const pics = casePics.get(box) || []; pics.splice(Number(x.dataset.caseUnpic), 1); casePics.set(box, pics); drawCasePics(box);
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest?.('[data-case-form]'); if (!f) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const box = f.closest('[data-case]'); const pics = (casePics.get(box) || []).slice();
  const ta = f.querySelector('textarea'); const text = ta.value.trim(); if ((!text && !pics.length) || ta.disabled) return;
  const btn = f.querySelector('button[type=submit], .case-send'); btn.disabled = true;
  try {
    const r = await fetch(f.action, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ body: text, images: pics }), credentials: 'same-origin' }).then((x) => x.json());
    if (r.ok) {
      const list = box.querySelector('[data-case-list]');
      list.querySelector('.case-empty')?.remove();
      const m = document.createElement('div'); m.className = 'case-m is-me';
      if (r.images?.length) { const g = document.createElement('span'); g.className = `msg-imgs case-imgs n${Math.min(r.images.length, 4)}`; r.images.forEach((u) => { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('data-img-open', ''); const im = document.createElement('img'); im.src = u; im.alt = 'Фото'; a.append(im); g.append(a); }); m.append(g); }
      if (text) m.append(text);
      const t = document.createElement('time'); t.textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); m.append(t);
      list.prepend(m); list.scrollTop = list.scrollHeight; ta.value = ''; casePics.set(box, []); drawCasePics(box);
      let run = 0; for (const x of list.querySelectorAll('.case-m')) { if (!x.classList.contains('is-me')) break; run++; }
      if (run >= 3) { ta.disabled = true; ta.placeholder = 'Дождитесь ответа поддержки'; }
    } else if (r.error === 'limit') { ta.disabled = true; ta.value = ''; ta.placeholder = 'Дождитесь ответа поддержки'; }
    else window.resetToast?.(r.error === 'bad_image' ? 'Фото не подошло: нужен JPG, PNG, WebP или GIF' : 'Не отправилось. Попробуйте ещё раз', true);
  } catch { window.resetToast?.('Не отправилось. Попробуйте ещё раз', true); } finally { btn.disabled = false; }
}, true);
document.addEventListener('keydown', (e) => { const ta = e.target.closest?.('[data-case-form] textarea'); if (ta && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ta.form.requestSubmit(); } });

// Фото из архива чата: подгружаем только по нажатию «Показать скриншот»
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-arch-src]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const a = document.createElement('a'); a.href = b.dataset.archSrc; a.target = '_blank'; a.rel = 'noopener'; a.className = 'ph-open';
  const img = document.createElement('img'); img.alt = 'Фото'; img.src = b.dataset.archSrc;
  img.onerror = () => { b.querySelector('span').textContent = 'Не удалось загрузить'; a.replaceWith(b); };
  a.append(img); b.replaceWith(a);
}, true);

// Уведомления «Спасибо! Отзыв сохранён» и т. п.: исчезают через 4 секунды и не возвращаются после обновления страницы
(() => {
  const n = document.querySelectorAll('[data-autohide]'); if (!n.length) return;
  n.forEach((el) => window.resetToast(el.textContent.trim().replace(/\.$/, ''), el.classList.contains('notice-warn')));
  try { const u = new URL(location.href); ['reviewed', 'saved', 'notice', 'ok', 'error', 'linked'].forEach((k) => u.searchParams.delete(k)); history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash); } catch {}
  n.forEach((el) => el.remove());
})();

// «Сообщения»: кнопка поддержки не висит поверх чата — появляется, когда внизу экрана уже детали заказа
(() => {
  const fab = () => document.querySelector('.sup-fab');
  const upd = () => {
    const f = fab(); if (!f) return;
    const chat = document.querySelector('.acc-msgs .msg-chat');
    f.classList.toggle('is-away', Boolean(chat) && chat.getBoundingClientRect().bottom > window.innerHeight - 90);
    // у подвала не налезает на ссылки: останавливается над ним, рядом с деталями заказа
    const foot = chat && document.querySelector('.footer, footer');
    const z = parseFloat(getComputedStyle(document.body).zoom) || 1;
    const over = foot ? (window.innerHeight - foot.getBoundingClientRect().top) / z : 0;
    f.style.bottom = over > 0 ? `${over + 16}px` : '';
  };
  addEventListener('scroll', upd, { passive: true }); addEventListener('resize', upd); addEventListener('reset:dialog', upd); upd();
})();

// «Покупки»: маленькая «Купить снова» внутри строки заказа (сама строка — ссылка на заказ)
document.addEventListener('click', (e) => {
  const b = e.target.closest('.o-repeat[data-href]'); if (!b) return;
  e.preventDefault(); e.stopPropagation(); location.href = b.dataset.href;
}, true);
document.addEventListener('keydown', (e) => {
  const b = e.target.closest?.('.o-repeat[data-href]'); if (!b || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault(); location.href = b.dataset.href;
});

// Настройки: дата рождения «18 дек. 2000». Барабан: день, месяц, год — крутятся колёсиком, пальцем или стрелками (решение Arthur 01.12)
(() => {
  const box = document.querySelector('[data-bday]'); if (!box) return;
  const val = box.querySelector('[data-bday-val]'); const btn = box.querySelector('[data-bday-btn]'); const pop = box.querySelector('[data-bday-pop]'); const lbl = box.querySelector('[data-bday-label]');
  const MF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const now = new Date(); const maxY = now.getFullYear(); const H = 36;
  const YEARS = []; for (let k = 1930; k <= maxY; k += 1) YEARS.push(k);
  const fmt = (y, m, d) => new Date(Date.UTC(y, m, d, 12)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/\s?г\.$/, '');
  const cur = () => { const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val.value); return r ? [Number(r[1]), Number(r[2]) - 1, Number(r[3])] : null; };
  let sel = { d: 1, m: 0, y: 2000 };
  const daysIn = () => new Date(sel.y, sel.m + 1, 0).getDate();
  const col = (key, items, idx, label) => `<div class="bd-col" data-bd-col="${key}" tabindex="0" role="listbox" aria-label="${label}"><div class="bd-pad"></div>${items.map((t, k) => `<div class="bd-it${k === idx ? ' is-on' : ''}" data-i="${k}">${t}</div>`).join('')}<div class="bd-pad"></div></div>`;
  const draw = () => {
    pop.innerHTML = `<div class="bd-drum"><div class="bd-band"></div>${col('d', Array.from({ length: 31 }, (_, k) => k + 1), sel.d - 1, 'День')}${col('m', MF, sel.m, 'Месяц')}${col('y', YEARS, YEARS.indexOf(sel.y), 'Год')}</div>
      <div class="bd-foot"><button type="button" class="acc-btn acc-btn-ghost" data-bd-cancel>Отмена</button><button type="button" class="acc-btn" data-bd-ok>Готово</button></div>`;
    pop.querySelectorAll('[data-bd-col]').forEach((c) => {
      const on = c.querySelector('.is-on'); c.scrollTop = on ? Number(on.dataset.i) * H : 0;
      let t; c.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => settle(c), 90); paint(c); });
      c.addEventListener('click', (e) => { const it = e.target.closest('.bd-it'); if (it) c.scrollTo({ top: Number(it.dataset.i) * H, behavior: 'smooth' }); });
      c.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); c.scrollBy({ top: e.key === 'ArrowDown' ? H : -H, behavior: 'smooth' }); } });
      // Один щелчок колёсика — ровно на один пункт (год, месяц, день), разбор 7
      let lock = 0;
      c.addEventListener('wheel', (e) => {
        e.preventDefault(); const now2 = Date.now(); if (Math.abs(e.deltaY) < 1 || now2 - lock < 90) return; lock = now2;
        const i = Math.round(c.scrollTop / H) + (e.deltaY > 0 ? 1 : -1); c.scrollTo({ top: Math.max(0, i) * H, behavior: 'smooth' });
      }, { passive: false });
    });
    dim();
  };
  const paint = (c) => { const i = Math.round(c.scrollTop / H); c.querySelectorAll('.bd-it').forEach((x) => x.classList.toggle('is-on', Number(x.dataset.i) === i)); };
  // дни, которых нет в выбранном месяце (31 февраля), и будущие даты — серые, барабан к ним не встаёт
  const dim = () => { const n = daysIn(); pop.querySelectorAll('[data-bd-col="d"] .bd-it').forEach((x) => x.classList.toggle('is-off', Number(x.dataset.i) + 1 > n)); };
  const settle = (c) => {
    let i = Math.round(c.scrollTop / H); const k = c.dataset.bdCol;
    if (k === 'd') { i = Math.min(i, daysIn() - 1); sel.d = i + 1; }
    if (k === 'm') sel.m = i;
    if (k === 'y') sel.y = YEARS[Math.min(i, YEARS.length - 1)];
    if (c.scrollTop !== i * H) c.scrollTo({ top: i * H, behavior: 'smooth' });
    if (k !== 'd') { dim(); if (sel.d > daysIn()) { sel.d = daysIn(); const dc = pop.querySelector('[data-bd-col="d"]'); dc.scrollTo({ top: (sel.d - 1) * H, behavior: 'smooth' }); } }
  };
  const open = (on) => {
    pop.hidden = !on; btn.setAttribute('aria-expanded', String(on)); box.classList.toggle('is-open', on);
    if (on) { const c = cur(); sel = c ? { y: c[0], m: c[1], d: c[2] } : { y: 2000, m: 0, d: 1 }; draw(); }
  };
  btn.addEventListener('click', () => open(pop.hidden));
  pop.addEventListener('click', (e) => {
    if (e.target.closest('[data-bd-cancel]')) { open(false); btn.focus(); return; }
    if (!e.target.closest('[data-bd-ok]')) return;
    pop.querySelectorAll('[data-bd-col]').forEach((c) => settle(c));
    let d = new Date(sel.y, sel.m, sel.d); if (d > now) d = now;
    const y = d.getFullYear(); const m = d.getMonth(); const dd = d.getDate();
    val.value = `${y}-${String(m + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    lbl.textContent = fmt(y, m, dd); lbl.classList.remove('is-ph'); open(false); btn.focus();
    val.dispatchEvent(new Event('change', { bubbles: true }));
  });
  document.addEventListener('click', (e) => { if (!pop.hidden && !e.composedPath().includes(box)) open(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { open(false); btn.focus(); } });
})();

// Удаление аккаунта: сначала «Точно удалить?», потом условия и поле «УДАЛИТЬ»
document.addEventListener('click', (e) => {
  const y = e.target.closest('[data-del-yes]'); const n = e.target.closest('[data-del-no]');
  if (!y && !n) return;
  const d = e.target.closest('details');
  if (n) { d.open = false; return; }
  d.querySelector('[data-del-ask]').hidden = true; d.querySelector('[data-del-body]').hidden = false;
});
document.addEventListener('toggle', (e) => {
  const d = e.target; if (!d.matches?.('.set-del') || d.open) return;
  const a = d.querySelector('[data-del-ask]'); if (a) { a.hidden = false; d.querySelector('[data-del-body]').hidden = true; }
}, true);

// Разбор 30/32: окно «Поддержка по спору» — отступ от шапки сверху и до края экрана снизу одинаковый (G).
// Высоту и место считаем по факту (шапка и масштаб у всех разные). Пока страница догружается (фото в чате выше
// меняют высоту), окно держим на месте — до первой прокрутки пользователем. «Вопрос решён» — сразу за краем экрана.
(() => {
  const box = document.getElementById('dispute-case'); if (!box) return;
  const head = document.querySelector('header'); const G = 20;
  const z = () => parseFloat(getComputedStyle(document.body).zoom) || 1;
  const hb = () => (head ? head.getBoundingClientRect().height : 0);
  const wide = () => window.matchMedia('(min-width: 981px)').matches;
  const close = box.parentElement?.querySelector(':scope > .case-close');
  const fit = () => {
    if (!wide()) { box.style.height = ''; box.style.scrollMarginTop = ''; if (close) close.style.marginTop = ''; return; }
    const k = z(); const gapCss = parseFloat(getComputedStyle(box.parentElement).rowGap) || 0;
    box.style.height = `${Math.max(420, (window.innerHeight - hb() - 2 * G) / k)}px`;
    box.style.scrollMarginTop = `${(hb() + G) / k}px`;
    if (close && box.nextElementSibling === close) close.style.marginTop = `${Math.max(0, G / k - gapCss)}px`;
  };
  const align = () => { if (wide()) window.scrollBy(0, box.getBoundingClientRect().top - (hb() + G)); };
  fit(); window.addEventListener('resize', fit);
  if (location.hash !== '#dispute-case') return;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  let hold = true; const stop = () => { hold = false; ro.disconnect(); };
  const ro = new ResizeObserver(() => { if (hold) align(); });
  ro.observe(document.body); align();
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((t) => window.addEventListener(t, stop, { once: true, passive: true }));
  setTimeout(stop, 4000);
})();
