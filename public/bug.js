// «Сообщить об ошибке» — одно окно для сайта, кабинетов и админки. Открывается любой кнопкой [data-bug-open].
// Разбор 10 (14:44): адрес страницы сам не подставляем — человек вставляет ссылку, если хочет. Скриншотов до 5:
// файлами или вставкой из буфера (Ctrl+V), каждый сжимаем до 1600 px.
(() => {
  const MAX = 5;
  const ICO = {
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    img: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  };
  let box = null; let shots = [];
  const shrink = (file) => new Promise((ok) => {
    const img = new Image(); const fr = new FileReader();
    img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.85)); };
    img.onerror = () => ok(null); fr.onload = () => { img.src = fr.result; }; fr.readAsDataURL(file);
  });
  const draw = () => {
    const pv = box.querySelector('[data-bug-pv]');
    pv.hidden = !shots.length;
    pv.innerHTML = shots.map((u, i) => `<span class="bug-pic"><img src="${u}" alt="Скриншот ${i + 1}"><button type="button" class="hw-ico" data-bug-unshot="${i}" aria-label="Убрать скриншот">${ICO.x}</button></span>`).join('');
    const add = box.querySelector('[data-bug-add]'); add.hidden = shots.length >= MAX;
    box.querySelector('[data-bug-n]').textContent = shots.length ? `${shots.length} из ${MAX}` : `до ${MAX} штук, или вставьте Ctrl+V`;
  };
  const addFiles = async (files) => {
    for (const f of [...files].filter((x) => /^image\//.test(x.type))) {
      if (shots.length >= MAX) break;
      const u = await shrink(f); if (u) shots.push(u);
    }
    draw();
  };
  const build = () => {
    box = document.createElement('div'); box.className = 'hw bug-w'; box.hidden = true;
    box.innerHTML = `<div class="hw-backdrop" data-bug-close></div>
      <div class="hw-box" role="dialog" aria-modal="true" aria-labelledby="bug-t">
        <div class="hw-top"><button type="button" class="hw-ico" data-bug-close aria-label="Закрыть">${ICO.x}</button></div>
        <form class="hw-step bug-f" data-bug-form data-no-spa method="post" action="/api/bug">
          <h2 id="bug-t">Сообщить об ошибке</h2>
          <p class="hw-sub">Опишите, что сломалось или выглядит не так. Чем подробнее, тем быстрее исправим.</p>
          <label class="bug-lbl"><span>Что случилось</span>
            <textarea name="body" rows="5" maxlength="3000" required placeholder="Например: нажимаю «Сохранить», а ставка не сохраняется"></textarea></label>
          <label class="bug-lbl"><span>Ссылка на страницу <i>необязательно</i></span>
            <input name="page" maxlength="500" placeholder="Скопируйте адрес из строки браузера"></label>
          <div class="bug-lbl"><span>Скриншоты <i data-bug-n></i></span>
            <div class="bug-pv" data-bug-pv hidden></div>
            <label class="bug-file" data-bug-add>${ICO.img}<span>Приложить скриншот</span><input type="file" accept="image/*" multiple data-bug-file hidden></label></div>
          <p class="bug-err" data-bug-err hidden></p>
          <button type="submit" class="bug-send">Отправить</button>
        </form>
        <div class="hw-step bug-ok" data-bug-ok hidden><h2>Спасибо!</h2><p class="hw-sub">Заявка у команды RESET. Исправим как можно скорее.</p><button type="button" class="bug-send" data-bug-close>Готово</button></div>
      </div>`;
    document.body.append(box);
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-bug-close]')) close();
      const un = e.target.closest('[data-bug-unshot]'); if (un) { shots.splice(Number(un.dataset.bugUnshot), 1); draw(); }
    });
    box.querySelector('[data-bug-file]').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
    box.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].filter((x) => /^image\//.test(x.type)); if (f.length) { e.preventDefault(); addFiles(f); } });
    box.querySelector('[data-bug-form]').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target; const err = box.querySelector('[data-bug-err]'); const btn = f.querySelector('.bug-send');
      btn.disabled = true; err.hidden = true;
      const r = await fetch('/api/bug', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ url: f.page.value.trim(), area: /^\/seller/.test(location.pathname) ? 'seller' : /^\/admin/.test(location.pathname) ? 'admin' : /^\/account/.test(location.pathname) ? 'buyer' : 'site', body: f.body.value, images: shots, viewport: `${innerWidth}×${innerHeight}` }) }).then((x) => x.json()).catch(() => null);
      btn.disabled = false;
      if (!r?.ok) { err.textContent = r?.error || 'Не получилось отправить. Попробуйте ещё раз через минуту.'; err.hidden = false; return; }
      f.hidden = true; box.querySelector('[data-bug-ok]').hidden = false;
    });
  };
  const open = () => {
    if (!box) build();
    shots = []; const f = box.querySelector('[data-bug-form]'); f.reset(); f.hidden = false; box.querySelector('[data-bug-ok]').hidden = true;
    box.querySelector('[data-bug-err]').hidden = true; draw();
    clearTimeout(box._hideT); box.hidden = false; requestAnimationFrame(() => box.classList.add('is-in')); setTimeout(() => f.body.focus(), 50);
  };
  const close = () => { box.classList.remove('is-in'); box._hideT = setTimeout(() => { box.hidden = true; }, 180); };
  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-bug-open]'); if (!b) return; e.preventDefault(); b.closest('details')?.removeAttribute('open'); open(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box && !box.hidden) close(); });
})();
