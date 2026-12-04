// Кабинет продавца: свёрнутое меню ставится до отрисовки, без вспышки.
// Админка хранит свёрнутость меню и ширины отдельно от кабинета продавца (разбор 25).
window.RESET_ADMIN = location.pathname.startsWith('/admin'); window.RESET_SIDE_KEY = window.RESET_ADMIN ? 'reset:side-admin' : 'reset:side';
try { if (localStorage.getItem(window.RESET_SIDE_KEY) === 'mini') document.documentElement.dataset.side = 'mini'; } catch (e) {}
