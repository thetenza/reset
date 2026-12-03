// Тема и цвет оформления ставятся до отрисовки, чтобы не было вспышки.
(function () {
  try {
    var t = localStorage.getItem('reset:theme'); if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
    { const a = localStorage.getItem('reset:accent'); if (a === 'duo' || a === 'violet') document.documentElement.dataset.accent = a; }
  } catch (e) {}
})();
