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
      rate_limited: 'Слишком много запросов кода. Попробуйте через час.',
      no_code: 'Сначала запросите код.',
      expired: 'Срок действия кода истёк. Запросите новый.',
      too_many_attempts: 'Слишком много неверных попыток. Запросите новый код.',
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
      modal.hidden = false; document.documentElement.classList.add('modal-open');
      requestAnimationFrame(() => modal.classList.add('is-in'));
      show(''); step(email && !stepCode.hidden ? 'code' : 'choose');
    };
    const close = () => {
      modal.classList.remove('is-in'); document.documentElement.classList.remove('modal-open');
      setTimeout(() => { modal.hidden = true; }, 220); lastFocus?.focus?.();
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
    const counter = () => {
      $$('[data-fav-count]').forEach((el) => { el.innerHTML = favs.length ? `<span class="acct-badge">${favs.length > 99 ? '99+' : favs.length}</span>` : ''; });
      const t = $('[data-fav-total]'); if (t) t.textContent = $$('[data-fav-grid] .pcard:not(.is-gone)').length || '';
    };
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-fav]'); if (!b) return;
      const slug = b.dataset.fav; const on = !favs.includes(slug);
      favs = on ? [slug, ...favs] : favs.filter((x) => x !== slug); sync();
      const card = b.closest('[data-fav-grid] .pcard');
      if (card && !on) { card.classList.add('is-gone'); setTimeout(() => { card.remove(); counter(); if (!$('[data-fav-grid] .pcard')) { $('[data-fav-empty]').hidden = false; $('.acc-tools')?.remove(); } }, 260); }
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
    const label = $('[data-stars-label]', rv);
    const words = ['', 'Плохо', 'Так себе', 'Нормально', 'Хорошо', 'Отлично'];
    // Выбранная оценка — по клику (сплошные звёзды). Наведение — только подсказка и не меняет выбор.
    const paint = (sel, hover = 0) => {
      stars.forEach((s, i) => { s.classList.toggle('on', i < sel); s.classList.toggle('pre', hover > 0 && i < hover); s.classList.toggle('dim', hover > 0 && i >= hover && i < sel); });
      label.textContent = hover && hover !== sel ? `${words[hover]} — нажмите, чтобы выбрать` : words[sel];
      label.classList.toggle('is-hint', Boolean(hover && hover !== sel));
    };
    stars.forEach((s) => {
      s.addEventListener('click', () => { form.rating.value = s.dataset.star; paint(+s.dataset.star); s.classList.add('pop'); setTimeout(() => s.classList.remove('pop'), 250); });
      s.addEventListener('mouseenter', () => paint(+form.rating.value, +s.dataset.star));
    });
    box.addEventListener('mouseleave', () => paint(+form.rating.value));
    const close = () => { rv.classList.remove('is-in'); document.documentElement.classList.remove('modal-open'); setTimeout(() => { rv.hidden = true; }, 220); };
    $$('[data-review-close]', rv).forEach((b) => b.addEventListener('click', close));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !rv.hidden) close(); });
    $$('[data-quick-review]').forEach((box) => {
      const btns = $$('button', box);
      btns.forEach((b, i) => {
        b.addEventListener('mouseenter', () => btns.forEach((x, j) => x.classList.toggle('on', j <= i)));
        b.addEventListener('click', () => {
          form.action = `/account/orders/${box.dataset.order}/review`;
          form.back.value = box.dataset.back; form.rating.value = b.dataset.star; paint(+b.dataset.star);
          $('[data-review-title]', rv).textContent = box.dataset.title;
          rv.hidden = false; document.documentElement.classList.add('modal-open');
          requestAnimationFrame(() => rv.classList.add('is-in')); form.text.focus();
        });
      });
      box.addEventListener('mouseleave', () => btns.forEach((x) => x.classList.remove('on')));
    });
  }

  // ---------- Выдача товара: скрыть/показать и копировать ----------
  $$('[data-secret]').forEach((box) => {
    box.classList.add('is-hidden');
    $('[data-secret-toggle]', box).addEventListener('click', () => box.classList.toggle('is-hidden'));
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.classList.add('is-done'); setTimeout(() => b.classList.remove('is-done'), 1400); } catch {}
  });
})();

// ---------- Сообщения: отправка без перезагрузки, новые сообщения, «печатает», галочки ----------
(() => {
  const chat = document.querySelector('[data-chat]');
  const search = document.querySelector('[data-dlg-search]');
  if (search) search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    document.querySelectorAll('.dlg').forEach((d) => { d.hidden = q && !d.dataset.dlgText.includes(q); });
  });
  if (!chat) return;
  const id = chat.dataset.chat;
  const body = chat.querySelector('[data-chat-body]');
  const typing = chat.querySelector('[data-typing]');
  const form = chat.querySelector('[data-chat-form]');
  const ta = form.body;
  let readUpTo = Number(chat.dataset.read) || 0;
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
      el.className = `msg ${m.sender === 'buyer' ? 'msg-me' : 'msg-them'} is-new`;
      el.innerHTML = `<div class="msg-b">${esc(m.body)}<span class="msg-t">${time(m.created_at)}${m.sender === 'buyer' ? tick : ''}</span></div>`;
    }
    el.dataset.mid = m.id;
    body.insertBefore(el, typing);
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
      const r = await fetch(`/api/messages/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: text }) });
      const j = await r.json();
      if (j.ok) { add(j.message); toBottom(true); } else { ta.value = text; }
    } catch { ta.value = text; }
  });

  const poll = async () => {
    try {
      const r = await fetch(`/api/messages/${id}?after=${lastId()}`);
      const j = await r.json();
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
})();

// «Помощь с товаром»: кнопка поддержки загорается через 5 секунд — сначала прочитать текст
(() => {
  document.querySelectorAll('[data-read-first]').forEach((btn) => {
    const label = btn.textContent;
    const box = btn.closest('details');
    let started = false;
    btn.addEventListener('click', (e) => { if (btn.classList.contains('is-wait')) e.preventDefault(); });
    const start = () => {
      if (started) return; started = true;
      let left = Number(btn.dataset.readFirst) || 5;
      const tick = () => {
        if (left <= 0) { btn.classList.remove('is-wait'); btn.removeAttribute('aria-disabled'); btn.textContent = label; return; }
        btn.textContent = `Прочитайте текст · ${left}`; left -= 1; setTimeout(tick, 1000);
      };
      tick();
    };
    if (box) box.addEventListener('toggle', () => { if (box.open) start(); }); else start();
  });
})();
