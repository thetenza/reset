// Разбор 10: «Сообщить об ошибке» — одно окно для сайта, кабинетов и админки. Открывается любой кнопкой [data-bug-open].
// Адрес страницы подставляется сам; скриншот — файлом или вставкой из буфера (Ctrl+V), сжимаем до 1600 px.
(() => {
  const ICO = {
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    img: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  };
  let box = null; let shot = null;
  const shrink = (file) => new Promise((ok) => {
    const img = new Image(); const fr = new FileReader();
    img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.85)); };
    img.onerror = () => ok(null); fr.onload = () => { img.src = fr.result; }; fr.readAsDataURL(file);
  });
  const setShot = async (file) => {
    if (!file || !/^image\//.test(file.type)) return;
    shot = await shrink(file); const pv = box.querySelector('[data-bug-pv]');
    pv.hidden = !shot; pv.querySelector('img').src = shot || '';
  };
  const build = () => {
    box = document.createElement('div'); box.className = 'hw bug-w'; box.hidden = true;
    box.innerHTML = `<div class="hw-backdrop" data-bug-close></div>
      <div class="hw-box" role="dialog" aria-modal="true" aria-labelledby="bug-t">
        <div class="hw-top"><button type="button" class="hw-ico" data-bug-close aria-label="Закрыть">${ICO.x}</button></div>
        <form class="hw-step bug-f" data-bug-form data-no-spa method="post" action="/api/bug">
          <h2 id="bug-t">Сообщить об ошибке</h2>
          <p class="hw-sub">Опишите, что сломалось или выглядит не так. Адрес этой страницы мы приложим сами.</p>
          <div class="bug-where"><span>Страница</span><b data-bug-url></b></div>
          <textarea name="body" rows="5" maxlength="3000" required placeholder="Например: нажимаю «Сохранить», а ставка не сохраняется"></textarea>
          <div class="bug-pv" data-bug-pv hidden><img alt="Скриншот"><button type="button" class="hw-ico" data-bug-unshot aria-label="Убрать скриншот">${ICO.x}</button></div>
          <label class="bug-file">${ICO.img}<span>Приложить скриншот</span><small>или вставьте Ctrl+V</small><input type="file" accept="image/*" data-bug-file hidden></label>
          <p class="bug-err" data-bug-err hidden></p>
          <button type="submit" class="bug-send">Отправить</button>
        </form>
        <div class="hw-step bug-ok" data-bug-ok hidden><h2>Спасибо!</h2><p class="hw-sub">Заявка у команды RESET. Исправим как можно скорее.</p><button type="button" class="bug-send" data-bug-close>Готово</button></div>
      </div>`;
    document.body.append(box);
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-bug-close]')) close();
      if (e.target.closest('[data-bug-unshot]')) { shot = null; box.querySelector('[data-bug-pv]').hidden = true; }
    });
    box.querySelector('[data-bug-file]').addEventListener('change', (e) => { setShot(e.target.files[0]); e.target.value = ''; });
    box.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type)); if (f) { e.preventDefault(); setShot(f); } });
    box.querySelector('[data-bug-form]').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target; const err = box.querySelector('[data-bug-err]'); const btn = f.querySelector('.bug-send');
      btn.disabled = true; err.hidden = true;
      const r = await fetch('/api/bug', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ url: location.href, body: f.body.value, image: shot, viewport: `${innerWidth}×${innerHeight}` }) }).then((x) => x.json()).catch(() => null);
      btn.disabled = false;
      if (!r?.ok) { err.textContent = r?.error || 'Не получилось отправить. Попробуйте ещё раз через минуту.'; err.hidden = false; return; }
      f.hidden = true; box.querySelector('[data-bug-ok]').hidden = false;
    });
  };
  const open = () => {
    if (!box) build();
    shot = null; const f = box.querySelector('[data-bug-form]'); f.reset(); f.hidden = false; box.querySelector('[data-bug-ok]').hidden = true;
    box.querySelector('[data-bug-pv]').hidden = true; box.querySelector('[data-bug-err]').hidden = true;
    box.querySelector('[data-bug-url]').textContent = location.pathname + location.search;
    box.hidden = false; requestAnimationFrame(() => box.classList.add('is-in')); setTimeout(() => f.body.focus(), 50);
  };
  const close = () => { box.classList.remove('is-in'); setTimeout(() => { box.hidden = true; }, 180); };
  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-bug-open]'); if (!b) return; e.preventDefault(); b.closest('details')?.removeAttribute('open'); open(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box && !box.hidden) close(); });
})();
