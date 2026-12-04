// Тема и цвет оформления ставятся до отрисовки, чтобы не было вспышки.
// Разбор 23: у витрины (с кабинетом покупателя), кабинета продавца и админки — своя тема. Светлая на сайте не переключает тёмную в кабинете.
(function () {
  try {
    var p = location.pathname, k = /^\/seller(\/|$)/.test(p) ? 'reset:theme-seller' : /^\/admin(\/|$)/.test(p) ? 'reset:theme-admin' : 'reset:theme';
    window.RESET_THEME_KEY = k;
    var t = localStorage.getItem(k); if (t == null && k !== 'reset:theme') t = localStorage.getItem('reset:theme');
    if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
  } catch (e) {}
})();
