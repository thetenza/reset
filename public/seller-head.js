// Кабинет продавца: свёрнутое меню ставится до отрисовки, без вспышки.
try { if (localStorage.getItem('reset:side') === 'mini') document.documentElement.dataset.side = 'mini'; } catch (e) {}
