import { formatted, plainText } from './fmt.js';
import fs from 'node:fs';
import path from 'node:path';
import { html, raw, paragraphs, formatPrice } from './html.js';
import { config } from './config.js';
import { LOGO2 } from './logo.js';
import { wavesSvg } from './waves.js';
import { scenes } from './scenes.js';
import { SORTS } from './catalog.js';
import { setting } from './settings.js';

const S = config.support;

// ---------- Иконки и знак ----------
const mark = (cls = 'mark') => raw(`<svg class="${cls}" viewBox="0 0 ${LOGO2.markW || 417} ${LOGO2.h}" aria-hidden="true"><path class="lg1" fill="#ff6a13" fill-rule="evenodd" d="${LOGO2.orange}"/><path class="lg2" fill="#ffa36b" d="${LOGO2.light}"/></svg>`);
// Полный логотип: знак — фирменный оранжевый, надпись — цвет текста (белая в тёмной теме)
// Полный логотип: знак R + надпись. Буквы надписи разнесены (G — отступ от знака, LS — межбуквенный интервал)
const LOGO_WORD = (() => {
  const G = 46, LS = 26;
  return { G, LS, w: LOGO2.w + G + LS * 4, paths: LOGO2.letters.map((d, i) => `<path transform="translate(${G + LS * i} 0)" fill="currentColor" fill-rule="evenodd" d="${d}"/>`).join('') };
})();
export const logo = (cls = 'logo-svg') => raw(`<svg class="${cls}" viewBox="-28 -46 ${LOGO_WORD.w + 34} ${LOGO2.h + 88}" role="img" aria-label="${config.brand}"><g transform="translate(206.5 200.5) scale(1.1) translate(-206.5 -214.5)"><path class="lg1" fill="#ff6a13" fill-rule="evenodd" d="${LOGO2.orange}"/><path class="lg2" fill="#ffa36b" d="${LOGO2.light}"/></g>${LOGO_WORD.paths}</svg>`);
const svgIcon = (d, size = 20) => raw(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
const icon = {
  arrow: svgIcon('<path d="M5 12h14M13 6l6 6-6 6"/>', 16),
  chevL: svgIcon('<path d="M15 6l-6 6 6 6"/>', 20),
  chevR: svgIcon('<path d="M9 6l6 6-6 6"/>', 20),
  chevD: svgIcon('<path d="M6 9l6 6 6-6"/>', 16),
  chat: svgIcon('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>', 18),
  help: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.2M12 17h.01"/>', 18),
  user: svgIcon('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', 18),
  box: svgIcon('<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>', 18),
  grid: svgIcon('<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>', 18),
  search: svgIcon('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>', 18),
  heart: svgIcon('<path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5c-2.2 4.6-9.2 9-9.2 9z"/>', 18),
  sun: svgIcon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', 18),
  moon: svgIcon('<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>', 18),
  shield: svgIcon('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>', 22),
  lock: svgIcon('<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 20),
  sort: svgIcon('<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>', 18),
  filter: svgIcon('<path d="M4 6h16M7 12h10M10 18h4"/>', 18),
  bag: svgIcon('<path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>', 18),
  gear: svgIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', 18),
  logout: svgIcon('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', 18),
  copy: svgIcon('<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>', 16),
  eye: svgIcon('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 16),
  key: svgIcon('<circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2"/>', 18),
  device: svgIcon('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', 18),
  phone: svgIcon('<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>', 18),
  bell: svgIcon('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>', 18),
  admin: svgIcon('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>', 18),
  close: svgIcon('<path d="M6 6l12 12M18 6L6 18"/>', 18),
  back: svgIcon('<path d="M19 12H5M11 6l-6 6 6 6"/>', 18),
};
// Значки для плашек и вкладок (простые, без чужих логотипов)
const glyphs = {
  gem: '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M9 3l3 18 3-18"/>',
  gamepad: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3M15.5 12h.01M18 13.5h.01"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>',
  cube: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M16 13.5h2"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8c-1.5-3-5-3-5-1s3 1 5 1zm0 0c1.5-3 5-3 5-1s-3 1-5 1z"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/>',
  apple: '<path d="M16 3c-1 0-2.5.8-3 2 1.2.1 2.6-.7 3-2zM12 7c-1-.6-2-1-3-1-3 0-5 2.5-5 6 0 4 3 9 5 9 1 0 1.5-.5 3-.5s2 .5 3 .5c2 0 4-4 4.5-6-2-1-3-2.6-3-4.5 0-1.6.9-2.9 2-3.6C17.6 6.4 16.4 6 15 6c-1 0-2 .4-3 1z"/>',
};
// Флаги для выбора языка
const flags = {
  ru: '<svg preserveAspectRatio="xMidYMid slice" viewBox="0 0 3 2"><rect width="3" height="2" fill="#fff"/><rect y=".667" width="3" height=".667" fill="#1c57d6"/><rect y="1.333" width="3" height=".667" fill="#e0322b"/></svg>',
  en: '<svg preserveAspectRatio="xMidYMid slice" viewBox="0 0 60 30"><clipPath id="uk"><path d="M0 0v30h60V0z"/></clipPath><g clip-path="url(#uk)"><path d="M0 0v30h60V0z" fill="#012169"/><path d="M0 0l60 30m0-30L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0l60 30m0-30L0 30" stroke="#C8102E" stroke-width="3"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/></g></svg>',
  es: '<svg preserveAspectRatio="xMidYMid slice" viewBox="0 0 3 2"><rect width="3" height="2" fill="#c60b1e"/><rect y=".5" width="3" height="1" fill="#ffc400"/></svg>',
  de: '<svg preserveAspectRatio="xMidYMid slice" viewBox="0 0 3 2"><rect width="3" height=".667" fill="#000"/><rect y=".667" width="3" height=".667" fill="#dd0000"/><rect y="1.333" width="3" height=".667" fill="#ffce00"/></svg>',
  pt: '<svg preserveAspectRatio="xMidYMid slice" viewBox="0 0 3 2"><rect width="3" height="2" fill="#da291c"/><rect width="1.2" height="2" fill="#046a38"/><circle cx="1.2" cy="1" r=".32" fill="#ffe900"/></svg>',
};
const langs = [['ru', 'Русский'], ['en', 'English'], ['es', 'Español'], ['de', 'Deutsch'], ['pt', 'Português']];
const glyph = (name, size = 22) => svgIcon(glyphs[name] || glyphs.bolt, size);
// Значки сервисов во вкладках пополнения: настоящие логотипы (Simple Icons, CC0), все в квадрате 24×24 и одного размера
const brandIco = {
  steam: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z"/></svg>',
  ps: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M8.984 2.596v17.547l3.915 1.261V6.688c0-.69.304-1.151.794-.991.636.18.76.814.76 1.505v5.875c2.441 1.193 4.362-.002 4.362-3.152 0-3.237-1.126-4.675-4.438-5.827-1.307-.448-3.728-1.186-5.39-1.502zm4.656 16.241l6.296-2.275c.715-.258.826-.625.246-.818-.586-.192-1.637-.139-2.357.123l-4.205 1.5V14.98l.24-.085s1.201-.42 2.913-.615c1.696-.18 3.785.03 5.437.661 1.848.601 2.04 1.472 1.576 2.072-.465.6-1.622 1.036-1.622 1.036l-8.544 3.107V18.86zM1.807 18.6c-1.9-.545-2.214-1.668-1.352-2.32.801-.586 2.16-1.052 2.16-1.052l5.615-2.013v2.313L4.205 17c-.705.271-.825.632-.239.826.586.195 1.637.15 2.343-.12L8.247 17v2.074c-.12.03-.256.044-.39.073-1.939.331-3.996.196-6.038-.479z"/></svg>',
  gta: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M1.5 4h4.6l3.4 11.2L12.9 4h4.6l-5.6 16H7.1zM18.4 4H22.5v16h-4.1z"/></svg>',
  xbox: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M4.102 21.033C6.211 22.881 8.977 24 12 24c3.026 0 5.789-1.119 7.902-2.967 1.877-1.912-4.316-8.709-7.902-11.417-3.582 2.708-9.779 9.505-7.898 11.417zm11.16-14.406c2.5 2.961 7.484 10.313 6.076 12.912C23.002 17.48 24 14.861 24 12.004c0-3.34-1.365-6.362-3.57-8.536 0 0-.027-.022-.082-.042-.063-.022-.152-.045-.281-.045-.592 0-1.985.434-4.805 3.246zM3.654 3.426c-.057.02-.082.041-.086.042C1.365 5.642 0 8.664 0 12.004c0 2.854.998 5.473 2.661 7.533-1.401-2.605 3.579-9.951 6.08-12.91-2.82-2.813-4.216-3.245-4.806-3.245-.131 0-.223.021-.281.046v-.002zM12 3.551S9.055 1.828 6.755 1.746c-.903-.033-1.454.295-1.521.339C7.379.646 9.659 0 11.984 0H12c2.334 0 4.605.646 6.766 2.085-.068-.046-.615-.372-1.52-.339C14.946 1.828 12 3.545 12 3.545v.006z"/></svg>',
  tg: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>',
  apple: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>',
};

const salesLabel = (n) => (n == null ? null : n < 100 ? 'Меньше 100 продаж' : `${new Intl.NumberFormat('ru-RU').format(n)} ${plural(n, 'продажа', 'продажи', 'продаж')}`);
const salesShort = (n) => (n == null ? null : n < 100 ? '<100 продаж' : `${new Intl.NumberFormat('ru-RU').format(n)} ${plural(n, 'продажа', 'продажи', 'продаж')}`);
const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };

// ---------- Каркас ----------
// Популярное в поиске — те же плитки, что на главной (config/tiles.json)
function popularTiles() {
  try { return JSON.parse(fs.readFileSync(path.join(config.root, 'config', 'tiles.json'), 'utf8')).slice(0, 8); } catch { return []; }
}

// Значок «?» с подсказкой (покупатель, админка). У продавца — tip() из seller-ui.js
export const qtip = (text) => html`<button type="button" class="q-tip" data-tip="${text}" aria-label="${text}">?</button>`;

// Плашки категорий под шапкой: иконки (решение Arthur 30.11 — растянуть до профиля, в нашем стиле)
const svg = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const QN_ICO = {
  gta: '<b class="qn-vi">VI</b>',
  games: svg('<path d="M6 11h4M8 9v4"/><circle cx="15.5" cy="12" r=".6" fill="currentColor"/><circle cx="17.5" cy="10" r=".6" fill="currentColor"/><path d="M7 6h10a4 4 0 0 1 4 4l-.6 6a2.6 2.6 0 0 1-4.6 1.4L14.5 16h-5l-1.3 1.4A2.6 2.6 0 0 1 3.6 16L3 10a4 4 0 0 1 4-4z"/>'),
  topup: svg('<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M12 13v3M10.5 14.5h3"/>'),
  services: svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
  subscriptions: svg('<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v4h-4"/><path d="M9.5 12.5l2 2 3.5-4"/>'),
  mobile: svg('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  console: svg('<path d="M6 9h12a3 3 0 0 1 3 3v2.5a3.5 3.5 0 0 1-6.2 2.2L14 15.5h-4l-.8 1.2A3.5 3.5 0 0 1 3 14.5V12a3 3 0 0 1 3-3z"/><path d="M7.5 12.5h3M9 11v3"/><circle cx="16" cy="12.5" r=".7" fill="currentColor"/>'),
  ai: svg('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>'),
  software: svg('<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 8.5h18M8.5 13l-2 2 2 2M15.5 13l2 2-2 2"/>'),
  social: svg('<circle cx="9" cy="9" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="10" r="2.3"/><path d="M15.5 14.6A4.5 4.5 0 0 1 21 19"/>'),
};
// Каталог (разборы 20–21): вид A — разделы слева, справа популярные игры плитками и список остальных; «Все N категорий» — кнопкой справа сверху и ссылкой справа снизу
const cvIco = (x, i, big) => (x.cover ? html`<img class="cv-img${big ? ' cv-img-l' : ''}" src="${x.cover}" alt="" loading="lazy">` : html`<span class="cv-img cv-l${i % 8}${big ? ' cv-img-l' : ''}" aria-hidden="true">${x.name.replace(/[^A-Za-zА-Яа-яЁё0-9]/g, '').slice(0, 1)}</span>`);
function catalogPop(categories) {
  const cats = categories.filter((c) => c.subs?.length);
  return html`<div class="catalog-pop cv" data-cv data-view="a">
    <div class="cva">
      <nav class="cva-secs" aria-label="Разделы"><span class="cva-cap">Разделы</span>${cats.map((c, i) => html`<a class="cva-sec${i ? '' : ' is-on'}" href="/c/${c.slug}" data-cv-tab="${i}"><span class="cva-ico">${raw(QN_ICO[c.slug] || '')}</span><span class="cva-name">${c.name}</span><small>${c.subs.length}</small></a>`)}</nav>
      <div class="cva-panes">${cats.map((c, i) => html`<section class="cva-pane" data-cv-pane="${i}"${i ? raw(' hidden') : ''}>
        <div class="cva-hrow"><b class="cva-h">${c.name}</b><a class="cva-all" href="/c/${c.slug}">Все ${c.subs.length} ${plural(c.subs.length, 'категория', 'категории', 'категорий')} ${icon.chevR}</a></div>
        <div class="cva-pop">${c.subs.slice(0, 7).map((x, k) => html`<a class="cva-tile" href="/c/${x.slug}">${cvIco(x, k, true)}<span>${x.name}</span></a>`)}</div>
        ${c.subs.length > 7 ? html`<div class="cva-list">${c.subs.slice(7, 22).map((x, k) => html`<a class="cv-lnk" href="/c/${x.slug}">${cvIco(x, k + 7)}<span>${x.name}</span></a>`)}</div>` : ''}
        ${c.subs.length > 22 ? html`<div class="cva-foot"><a class="cva-rest" href="/c/${c.slug}">Ещё ${c.subs.length - 22} ${plural(c.subs.length - 22, 'категория', 'категории', 'категорий')}${icon.chevR}</a></div>` : ''}
      </section>`)}</div>
    </div>
  </div>`;
}
// Поиск: закреплённые админом подсказки (1.6.3.2), строка «Название = /ссылка» или просто «Название» (тогда — поиск)
function searchPinned() {
  return String(setting('public_search_pinned') || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3).map((l) => {
    const [label, href] = l.split('=').map((x) => x.trim());
    return { label: label.slice(0, 40), href: /^\/[\w\-/?=&%.]*$/.test(href || '') ? href : `/search?q=${encodeURIComponent(label)}` };
  }).filter((t) => t.label);
}
// Плашки под шапкой: разделы и их популярные подкатегории по очереди, до 10 штук (компактно, как у маркетплейсов)
function quickItems(categories, max = 10) {
  const out = categories.map((c) => ({ ...c, top: c.slug }));
  // Разделы (Arthur 02.12) и ещё одна плашка — GTA VI, под неё запуск (разбор 13: «ещё одна категория влезет»)
  if (out.length >= 6) { const gta = categories.flatMap((c) => c.subs || []).find((x) => x.slug === 'gta'); return gta ? [{ ...gta, name: 'GTA VI', top: 'gta' }, ...out] : out; }
  const queues = categories.map((c) => (c.subs || []).map((x) => ({ ...x, top: c.slug, theme: x.theme || c.theme })));
  for (let round = 0; out.length < max && queues.some((q) => q.length); round++) for (const q of queues) if (q.length && out.length < max) out.push(q.shift());
  return out;
}
const QN_GO = svg('<path d="M9 6l6 6-6 6"/>');
export function layout({ title, description, user, body, scripts = [], styles = [], noindex = false, categories = [], q = '', theme = '', home = false, quicknav = true, support = true }) {
  return html`<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title ? `${title} — ${config.brand}` : `${config.brand} — игры, подписки и сервисы`}</title>
${description ? html`<meta name="description" content="${description}">` : ''}
${noindex || config.demo ? raw('<meta name="robots" content="noindex">') : ''}
<script src="/static/theme.js"></script>
<link rel="stylesheet" href="/static/styles.css">
<link rel="stylesheet" href="/static/lightbox.css">
${styles.map((h) => html`<link rel="stylesheet" href="${h}">`)}
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
</head>
<body${user ? raw(' data-auth="1"') : ''}>
${user ? raw(`<script type="application/json" id="buyer-data">${JSON.stringify({ favs: user.favs || [] }).replace(/</g, '\\u003c')}</script>`) : ''}
<header class="site-header">
  <div class="wrap header-row">
    <a class="logo" href="/" aria-label="${config.brand} — на главную">${logo()}</a>
    <details class="catalog-menu">
      <summary class="btn btn-catalog"><span class="cat-ico-wrap" aria-hidden="true"><span class="ci-grid">${icon.grid}</span><span class="ci-close">${svgIcon('<path d="M6 6l12 12M18 6L6 18"/>', 18)}</span></span><span class="cat-label">Каталог</span></summary>
      ${catalogPop(categories)}
    </details>
    <form class="search" action="/search" method="get" role="search">
      ${icon.search}<input type="search" name="q" value="${q}" placeholder="Найти игру, подписку или сервис" aria-label="Поиск товаров" minlength="2" maxlength="80" autocomplete="off" spellcheck="false" data-sugg-input aria-controls="sugg" aria-expanded="false">
      <div class="sugg" id="sugg" data-sugg hidden>
        <div data-sugg-popular>
          ${searchPinned().length ? html`<div class="sugg-h">Сейчас ищут</div>${searchPinned().map((t) => html`<a class="sugg-row sugg-pin" href="${t.href}"><span class="sugg-img sugg-ico">${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg>')}</span><span>${t.label}</span></a>`)}` : ''}
          <div data-sugg-history></div>
          <div class="sugg-h">Популярное</div>
          ${popularTiles().map((t) => html`<a class="sugg-row" href="${t.href}"><span class="sugg-img">${t.image ? html`<img src="${t.image}" alt="" loading="lazy">` : t.glyph}</span><span>${t.name}</span></a>`)}
        </div>
        <div data-sugg-live hidden></div>
      </div>
    </form>
    <div class="head-right">
      <details class="region2" data-region>
        <summary class="region2-btn" aria-label="Язык и валюта">${svgIcon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/>', 16)}<span class="flag" data-region-flag hidden>${raw(flags.ru)}</span><span data-region-label>RU · ₽</span></summary>
        <div class="region2-pop">
          <div class="r2-title">Язык</div>
          <div class="r2-list">${langs.map(([k, v], i) => (i ? html`<button type="button" class="r2-opt is-soon" disabled aria-disabled="true" title="Скоро"><span class="flag">${raw(flags[k])}</span>${v}</button>`
            : html`<button type="button" class="r2-opt is-on" data-lang="${k}"><span class="flag">${raw(flags[k])}</span>${v}</button>`))}</div>
          <div class="r2-title">Валюта</div>
          <div class="r2-list r2-cur">${[['RUB', '₽', 'Рубль'], ['USD', '$', 'Доллар'], ['EUR', '€', 'Евро']].map(([k, sy, n], i) => (i ? html`<button type="button" class="r2-opt is-soon" disabled aria-disabled="true" title="Скоро"><b>${sy}</b>${k}<em class="r2-soon">скоро</em></button>`
            : html`<button type="button" class="r2-opt is-on" data-cur="${k}" data-sym="${sy}"><b>${sy}</b>${k}</button>`))}</div>
        </div>
      </details>
      <button type="button" class="eclipse" data-theme-toggle role="switch" aria-label="Тёмная тема" title="Светлая / тёмная тема"><span class="ec-track"><span class="ec-sun"></span><span class="ec-moon"></span></span></button>
      ${accountMenu(user)}
    </div>
  </div>
</header>
  ${!home && quicknav && categories.length ? html`<nav class="wrap quicknav quicknav-out" aria-label="Категории">
    ${quickItems(categories).map((c) => html`<a href="/c/${c.slug}" class="qn qn-${c.theme} qn-s-${c.top}" title="${c.short || c.name}"><span class="qn-ico">${raw(QN_ICO[c.slug] || `<b>${c.name.slice(0, 1)}</b>`)}</span><span class="qn-txt"><b>${c.name}</b></span></a>`)}
  </nav>` : ''}
<main id="main" class="${theme ? `theme-${theme}` : ''}">${body}</main>
<footer class="site-footer">
    <div class="wrap footer-grid">
    <div class="footer-brand"><a class="logo" href="/">${logo()}</a><p class="muted small">Маркетплейс цифровых товаров: игры, пополнение, подписки и сервисы. Деньги хранятся у нас, пока вы не получите товар.</p></div>
    <nav class="footer-col" aria-label="Покупателям"><b>Покупателям</b>
      <a href="${categories[0] ? `/c/${categories[0].slug}` : '/'}">Каталог</a>
      <a href="/docs/rules#deal">Как проходит сделка</a>
      <a class="ft-rule" href="/docs/rules">Правила площадки</a></nav>
    <nav class="footer-col" aria-label="Продавцам"><b>Продавцам</b>
      <a href="/sell">Стать продавцом</a>
      <a class="ft-rule" href="/docs/seller-rules">Правила для продавцов</a></nav>
    <nav class="footer-col" aria-label="Связь"><b>Связь</b>
      ${support ? html`<button type="button" class="footer-link" data-sup-open>Написать в поддержку</button>` : html`<a href="/support">Написать в поддержку</a>`}
      <button type="button" class="footer-link foot-bug" data-bug-open>Сообщить об ошибке</button>
      ${S.email ? html`<a href="mailto:${S.email}">${S.email}</a>` : ''}</nav>
  </div>
  <div class="wrap footer-bottom muted small">
    <span>© ${new Date().getFullYear()} ${config.brand}</span>
    <span class="ft-legal-a"><a href="/docs/offer">Оферта</a> · <a href="/docs/privacy">Конфиденциальность</a></span>
  </div>
</footer>
${user ? '' : authModal()}
${reviewModal()}
${support ? supportWidget(user, support !== 'menu') : ''}
${['/static/copytip.js', '/static/site.js', '/static/buyer.js', '/static/tips.js', '/static/bug.js', '/static/lightbox.js', ...scripts].map((s) => html`<script src="${s}" defer></script>`)}
</body>
</html>`;
}

// ---------- Карточка товара ----------
export function productCard(p) {
  const img = p.images[0];
  const href = `/p/${p.row.slug}`;
  const sold = salesLabel(p.sales);
  return html`<article class="pcard reveal ${p.state !== 'available' ? 'pcard-off' : ''}">
    <a class="pcard-media" href="${href}" tabindex="-1" aria-hidden="true">
      ${img ? html`<img src="${img}" alt="" loading="lazy">` : html`<span class="media-placeholder">${mark()}</span>`}
      ${p.row.badge ? html`<span class="pbadge">${p.row.badge}</span>` : ''}
      ${p.state === 'unavailable' ? html`<span class="pbadge pbadge-muted">Нет в наличии</span>` : ''}
      ${p.live?.discount ? html`<span class="pdisc">−${p.live.discount}%</span>` : ''}
    </a>
    <button type="button" class="fav" data-fav="${p.row.slug}" aria-label="В избранное" aria-pressed="false">${icon.heart}</button>
    <div class="pcard-body">
      ${p.state === 'error' ? html`<div class="pcard-price pcard-price-err">Цена уточняется</div>`
        : p.live ? html`<div class="pcard-price">${formatPrice(p.live.price, p.live.currency).replace(',00', '')}${p.live.discount ? html` <s class="pcard-old">${formatPrice(p.live.fullPrice, p.live.currency).replace(',00', '')}</s>` : ''}</div>` : ''}
      <a class="pcard-title" href="${href}">${p.title}</a>
      <div class="pcard-sales">${sold ? salesShort(p.sales) : p.row.kind || ''}</div>
      <a class="btn btn-buy" href="${href}">${p.state === 'available' ? 'Купить' : p.state === 'unavailable' ? 'Недоступен' : 'Подробнее'}</a>
    </div>
  </article>`;
}

const grid = (products, empty = 'Товары скоро появятся.') => products.length
  ? html`<div class="pgrid">${products.map(productCard)}</div>`
  : html`<div class="empty"><div class="empty-ico">${mark()}</div><p>${empty}</p></div>`;

// Баннер раздела в палитре GTA (сцена рисуется кодом; можно заменить своей картинкой в админке)
function viceBanner(cat, { big = false, title, sub, cta } = {}) {
  return html`<a class="vbanner ${big ? 'vbanner-big' : ''}" href="/c/${cat.slug}">
    <span class="vbanner-bg">${cat.banner_image ? html`<img src="${cat.banner_image}" alt="">` : raw(scenes[1])}</span>
    <span class="vbanner-text">
      <span class="vb-eyebrow">${sub || 'Раздел'}</span>
      <span class="vb-title">${title || cat.name}</span>
      ${cta ? html`<span class="btn btn-vice">${cta} ${icon.arrow}</span>` : ''}
    </span>
  </a>`;
}

const heroScene = (name) => name === 'waves'
  ? wavesSvg({ w: 1600, h: 600, lines: 70, colors: ['#ff8a2a', '#ffb36b', '#ffffff', '#ff6a13'], opacity: 0.55, bg: '#141312', seed: 9, cls: 'scene' })
  : scenes[name === 'night' ? 0 : name === 'pier' ? 2 : 1];

// ---------- Главная (вариант 2) ----------
function spotCard(p, big = false) {
  const href = `/p/${p.row.slug}`;
  const img = p.images[0];
  const price = p.live ? formatPrice(p.live.price, p.live.currency).replace(',00', '') : null;
  const sold = salesLabel(p.sales);
  if (big) return html`<article class="spot spot-big">
    <a class="spot-media" href="${href}" tabindex="-1" aria-hidden="true">${img ? html`<img src="${img}" alt="" loading="lazy">` : html`<span class="media-placeholder">${mark()}</span>`}</a>
    <div class="spot-over">
      <div class="spot-info">
        ${price ? html`<div class="spot-price">${price}</div>` : html`<div class="spot-price">Цена уточняется</div>`}
        <a class="spot-title" href="${href}">${p.title}</a>
        ${p.sales != null ? html`<div class="spot-sub">${salesShort(p.sales)}</div>` : ''}
      </div>
      <a class="btn-buy spot-buy spot-buy-big" href="${href}">Купить</a>
    </div>
  </article>`;
  return html`<article class="spot">
    <a class="spot-media" href="${href}" tabindex="-1" aria-hidden="true">${img ? html`<img src="${img}" alt="" loading="lazy">` : html`<span class="media-placeholder">${mark()}</span>`}</a>
    <div class="spot-body">
      <div class="spot-info">
        ${price ? html`<div class="spot-price">${price}</div>` : html`<div class="spot-price pcard-price-err">Цена уточняется</div>`}
        <a class="spot-title" href="${href}">${p.title}</a>
        ${p.sales != null ? html`<div class="spot-sub">${salesShort(p.sales)}</div>` : ''}
      </div>
      <a class="btn-buy spot-buy" href="${href}">Купить</a>
    </div>
  </article>`;
}

// Ряд под плитками: «Главные товары» (топ-3) слева и «Пополнение» справа. Тот же код рисует предпросмотр в админке.
export const showcaseBlock = (spot, topup) => (spot.length || topup.length ? html`<section class="wrap showcase ${spot.length && topup.length ? '' : 'showcase-one'}">
  <div class="glow glow-a" aria-hidden="true"></div><div class="glow glow-b" aria-hidden="true"></div>
  ${spot.length ? html`<div class="glass glass-orange spot-box" aria-label="Главные товары">
    ${spotCard(spot[0], true)}
    <div class="spot-col ${spot.length > 3 ? 'spot-col4' : ''}">${spot.slice(1, 5).map((p) => spotCard(p))}</div>
  </div>` : ''}

  ${topupBlock(topup)}
</section>` : '');

// Блок «Пополнение сервисов» (главная и предпросмотр в админке)
export const topupBlock = (topup) => (topup.length ? html`<div class="glass topup2" data-topup data-brand="${topup[0].brand}" aria-label="Пополнение сервисов">
    <div class="tp2-head">${glyph('wallet', 20)}<b>Пополнение сервисов</b></div>
    <div class="tp2-tabs" role="tablist">
      ${topup.map((t, i) => html`<button type="button" role="tab" class="ttab ttab-${t.brand} ${i === 0 ? 'is-on' : ''}" aria-selected="${i === 0}" data-tab="${i}"><span class="ttab-ico ${t.icon ? 'has-img' : ''}">${t.icon ? html`<img src="${t.icon}" alt="" loading="lazy">` : raw(brandIco[t.brand] || '')}</span><span class="ttab-txt"><b>${t.short || t.name}</b></span></button>`)}
    </div>
    <form class="tp2-body tp3" data-topup-form novalidate>
      <div class="tp3-fields" data-fields></div>
      <button type="submit" class="tp2-btn" data-buy>Купить</button>
      <span class="tp-note small muted" data-note></span>
    </form>
    <script type="application/json" id="topup-data">${raw(JSON.stringify(topup).replace(/</g, '\\u003c'))}</script>
  </div>` : '');

export function homePage({ user, categories, featured, feedMore = false, demo, banners = [], tiles = [], topup = [], spot = [], catFilter = '', sort = 'popular' }) {
  // Разбор 11.51: блоки главной включаются и выключаются в админке (Настройки → Витрина → Главная страница)
  banners = banners.filter((b) => !b.hidden); // разбор 11.47: скрытый в админке баннер не показываем
  if (setting('public_home_banners') === false) banners = [];
  if (setting('public_home_tiles') === false) tiles = [];
  if (setting('public_home_spot') === false) spot = [];
  if (setting('public_home_topup') === false) topup = [];
  return layout({
    user, categories, home: true, support: 'menu', // на главной кнопка поддержки закрывала пополнение; поддержка — в меню профиля
    description: `${config.brand} — игры, подписки, пополнение и сервисы с защищённой сделкой.`,
    scripts: ['/static/hero.js', '/static/topup.js'],
    body: html`
${banners.length ? html`<section class="wrap hero" data-hero aria-roledescription="карусель" aria-label="Анонсы">
  <div class="hero-stage">
  ${banners.map((bn, i) => html`<a class="hslide ${i === 0 ? 'is-active' : ''}" href="${bn.href}" ${i ? raw('aria-hidden="true" tabindex="-1"') : ''}>
    <span class="hslide-bg">${bn.image ? html`<img src="${bn.image}" alt="${bn.alt || ''}" draggable="false" ${i ? 'loading="lazy"' : ''}>` : raw(heroScene(bn.scene))}</span>
    ${bn.title ? html`<span class="hslide-text">
      ${bn.eyebrow ? html`<span class="hs-eyebrow ${bn.font ? `f-${bn.font}` : ''}">${bn.eyebrow}</span>` : ''}
      <span class="hs-title">${bn.title}</span>
      ${bn.text ? html`<span class="hs-sub">${bn.text}</span>` : ''}
      ${bn.cta ? html`<span class="btn-glass">${bn.cta}</span>` : ''}
    </span>` : ''}
  </a>`)}
  ${banners.length > 1 ? html`
    <button type="button" class="hero-arrow hero-prev" data-prev aria-label="Предыдущий баннер">${icon.chevL}</button>
    <button type="button" class="hero-arrow hero-next" data-next aria-label="Следующий баннер">${icon.chevR}</button>
    <div class="hero-dots" role="tablist">${banners.map((bn, i) => html`<button type="button" role="tab" class="hdot ${i === 0 ? 'is-active' : ''}" data-go="${i}" aria-label="Баннер ${i + 1}" aria-selected="${i === 0}"></button>`)}</div>` : ''}
  </div>
</section>` : ''}

${tiles.length ? html`<section class="wrap tiles" aria-label="Популярные игры и сервисы">
  ${tiles.slice(0, 8).map((t) => html`<a class="tile tile-${t.style}" href="${t.href}">
    ${t.image ? html`<img src="${t.image}" alt="" loading="lazy">` : html`<span class="tile-glyph" aria-hidden="true">${t.glyph}</span>`}
    <span class="tile-name">${t.name}</span></a>`)}
</section>` : ''}

${showcaseBlock(spot, topup)}

<section class="wrap section" id="popular">
  <div class="section-head">
    <h2>Чаще покупают</h2>
    <details class="dd"><summary class="sdd-btn">${catFilter ? (categories.find((c) => c.slug === catFilter)?.name || 'Все категории') : 'Все категории'} ${icon.chevD}</summary>
      <div class="dd-pop dd-right"><a href="/#popular" class="${!catFilter ? 'is-on' : ''}">Все категории</a>${categories.map((c) => html`<a href="/?cat=${c.slug}#popular" class="${catFilter === c.slug ? 'is-on' : ''}">${c.name}</a>`)}</div></details>
  </div>
  ${grid(featured, 'Скоро здесь появятся товары.')}
  ${feedMore && sort === 'popular' ? html`<div class="feed-more" data-feed="${catFilter}" data-offset="${featured.length}"><span class="feed-spin" aria-hidden="true"></span><span class="sr-only">Загружаем ещё товары</span></div>` : ''}
</section>

`,
  });
}

// Нейтральная обложка демо-товара без картинки
// Демо-обложки товаров (до своих картинок продавцов): крупное название, подпись-плашка, «24/7»; квадрат 600×600
const coverSvg = (lines, sub, c1, c2, ink = '#fff', tag = '24/7 · АВТОВЫДАЧА') => {
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const size = Math.max(...lines.map((l) => l.length)) > 9 ? 74 : 96;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<radialGradient id="h" cx="80%" cy="85%" r="60%"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
<rect width="600" height="600" fill="url(#g)"/><rect width="600" height="600" fill="url(#h)"/>
<circle cx="500" cy="500" r="170" fill="none" stroke="${ink}" stroke-opacity=".14" stroke-width="40"/><circle cx="500" cy="500" r="80" fill="${ink}" fill-opacity=".12"/>
<rect x="40" y="40" rx="16" width="${tag.length * 13 + 36}" height="44" fill="#000" fill-opacity=".28"/><text x="58" y="70" font-family="Arial, sans-serif" font-weight="700" font-size="20" fill="#fff" letter-spacing="1">${esc(tag)}</text>
${lines.map((l, i) => `<text x="40" y="${200 + i * (size + 6)}" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="${size}" fill="${ink}" letter-spacing="-1">${esc(l)}</text>`).join('')}
<rect x="40" y="${222 + lines.length * (size + 6) - size}" rx="14" width="${sub.length * 17 + 40}" height="52" fill="${ink}"/><text x="60" y="${256 + lines.length * (size + 6) - size}" font-family="Arial, sans-serif" font-weight="800" font-size="26" fill="${c2}">${esc(sub)}</text>
</svg>`;
};
export function demoTile(key) {
  const t = { apple: [['APPLE', 'GIFT CARD'], 'ЛЮБОЙ НОМИНАЛ', '#e9ecf5', '#6f78a8', '#1d2140'], telegram: [['TELEGRAM', 'STARS'], 'НА ВАШ АККАУНТ', '#5ec8ff', '#1f6fd6'],
    minecraft: [['MINECRAFT'], 'JAVA + BEDROCK', '#7fcf5a', '#2f5a22'], brawl: [['BRAWL', 'STARS'], 'АЛМАЗЫ', '#ffd23f', '#7a2ad9', '#2a0d55'],
    clash: [['CLASH', 'ROYALE'], 'ГЕМЫ', '#5aa9ff', '#24307a'] }[key];
  return t ? coverSvg(t[0], t[1], t[2], t[3], t[4] || '#fff') : null;
}

// ---------- Категория (раздел в стиле маркетплейса) ----------
// 1.7.2.1: чипы-подборки — по строке «Название» или «Название = запрос» (задаются в админке у категории)
const chipsOf = (cat) => String(cat.chips || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 30)
  .map((l) => { const [label, q] = l.split('=').map((x) => x.trim()); return { label: label.slice(0, 30), q: (q || label).slice(0, 60) }; }).filter((c) => c.label);
const CHIPS_LIMIT = 7;
function pickChips(cat, pick, all) {
  const chips = chipsOf(cat);
  if (!chips.length) return '';
  const n = (q) => all.filter((p) => `${p.title} ${p.row.kind || ''} ${Object.values(p.row.attrs || {}).join(' ')}`.toLowerCase().includes(q.toLowerCase())).length;
  const chip = (c, i) => html`<a class="chip pick ${pick === c.q ? 'is-on' : ''} ${i >= CHIPS_LIMIT ? 'pick-more' : ''}" href="?pick=${encodeURIComponent(c.q)}" data-pick="${c.q}">${c.label}<small>${n(c.q)}</small></a>`;
  return html`<nav class="chips picks" aria-label="Быстрые подборки" data-picks>
    <a class="chip pick ${!pick ? 'is-on' : ''}" href="?" data-pick="">Все<small>${all.length}</small></a>
    ${chips.map(chip)}
    ${chips.length > CHIPS_LIMIT ? html`<button type="button" class="chip pick pick-toggle" data-picks-more aria-expanded="false">Ещё ${chips.length - CHIPS_LIMIT}</button>` : ''}
  </nav>`;
}

export function categoryPage({ user, categories, cat, list, facets, filters, sort, demo, subs = [], parent = null, pick = '', all = null, tiles = [], leaders = [] }) {
  const chipAttr = cat.chip_attr && facets[cat.chip_attr] ? cat.chip_attr : null;
  const qs = (patch) => {
    const p = new URLSearchParams();
    const next = { ...filters, ...patch };
    for (const [k, v] of Object.entries(next)) if (v && k !== 'sort') p.set(`f_${k}`, v);
    const so = patch.sort ?? sort; if (so && so !== 'popular') p.set('sort', so);
    const s = p.toString(); return s ? `?${s}` : '';
  };
  const themed = cat.theme === 'vice';
  return layout({
    user, categories, theme: cat.theme, title: `Купить ${cat.name}`, description: cat.short || undefined,
    body: html`
<div class="wrap cat-page">
  <nav class="crumbs small" aria-label="Навигация"><a href="/">Главная</a> › ${parent ? html`<a href="/c/${parent.slug}">${parent.name}</a>` : html`<a href="/c/${cat.slug}">Каталог</a>`} › <span>${cat.name}</span></nav>
  <h1 class="cat-h1">Купить ${cat.name} <span class="count">${list.length}</span></h1>
  ${themed ? viceBanner(cat, { title: cat.name, sub: cat.short || 'Раздел' }) : ''}

  ${!parent ? sectionTiles(tiles) : ''}
  ${leaders.length ? leaderBlock(leaders, () => '', () => null) : ''}
  ${subs.length && parent ? html`<nav class="chips cat-subs" aria-label="Подкатегории">${(parent ? [{ slug: parent.slug, name: 'Все' }, ...subs] : [{ slug: cat.slug, name: 'Все' }, ...subs]).map((c) => html`<a class="chip ${c.slug === cat.slug ? 'is-on' : ''}" href="/c/${c.slug}">${c.name}</a>`)}</nav>` : ''}
  ${pickChips(cat, pick, all || list)}
  ${chipAttr ? html`<div class="chips" role="list">
    <a role="listitem" class="chip ${!filters[chipAttr] ? 'is-on' : ''}" href="${qs({ [chipAttr]: '' })}">Все</a>
    ${facets[chipAttr].map((v) => html`<a role="listitem" class="chip ${filters[chipAttr] === v ? 'is-on' : ''}" href="${qs({ [chipAttr]: v })}"><span class="chip-ico">${v.slice(0, 2)}</span>${v}</a>`)}
  </div>` : ''}


  <form class="toolbar" method="get">
    ${Object.entries(filters).filter(([, v]) => v).map(([k, v]) => html`<input type="hidden" name="f_${k}" value="${v}">`)}
    <label class="tool">${icon.sort}<select name="sort" data-autosubmit aria-label="Сортировка">${Object.entries(SORTS).map(([k, v]) => html`<option value="${k}" ${k === sort ? 'selected' : ''}>${v}</option>`)}</select></label>
    ${Object.entries(parent ? facets : {}).filter(([k]) => k !== chipAttr).map(([k, vals]) => html`<label class="tool">${icon.filter}<select name="f_${k}" data-autosubmit aria-label="${k}"><option value="">${k}: все</option>${vals.map((v) => html`<option ${filters[k] === v ? 'selected' : ''}>${v}</option>`)}</select></label>`)}
    ${Object.values(filters).some(Boolean) ? html`<a class="tool tool-reset" href="/c/${cat.slug}">Сбросить</a>` : ''}
    <noscript><button class="btn btn-small" type="submit">Применить</button></noscript>
  </form>
  ${grid(list, Object.values(filters).some(Boolean) ? 'По этим фильтрам ничего не нашлось.' : 'В этом разделе скоро появятся товары.')}
</div>`,
  });
}

// ---------- Страница игры (как у GGSEL, решение Arthur 01.12) ----------
// Обложка и описание игры, «Тип товара» — подкатегории кнопками, подсказка «что ещё нужно», лидеры и «Все предложения» строками.
const crossOf = (c) => { const [text, href, btn] = String(c?.cross_sell || '').split('|').map((x) => x.trim()); return text && /^(\/|https:\/\/)/.test(href || '') ? { text, href, btn: btn || 'Купить' } : null; };
const priceOf = (p) => (p.live ? html`${p.live.discount ? html`<s class="pcard-old">${formatPrice(p.live.fullPrice, p.live.currency).replace(/,00(?=\s)/, '')}</s> ` : ''}${formatPrice(p.live.price, p.live.currency).replace(/,00(?=\s)/, '')}` : '');
// Продавец и его оценка для строки/лидера: у товаров магазинов — из магазина, у демо-товаров каталога — демо-продавец
const sellerOf = (p, st) => { const d = p.row?.demo_seller; return { name: p.store?.name || d?.name || 'RESET', rating: st?.rating || d?.rating || null, reviews: st?.reviews ?? d?.reviews ?? 0 }; };
const sellerLine = (p, st) => {
  const s = sellerOf(p, st); const num = (n) => new Intl.NumberFormat('ru-RU').format(n);
  return html`${p.sales ? html`${salesShort(p.sales)} ` : ''}от <b class="of-store">${s.name}</b>${s.rating ? html` <span class="of-star">★ ${String(s.rating).replace('.', ',')}</span> <span class="muted">(${num(s.reviews)})</span>` : ''}`;
};
// Разбор 17: числа как у GGSEL — в карточках покупки до 10 000 полностью («2 200»), дальше коротко («274,6K»); в списках всегда полностью
const compactNum = (n) => (n >= 10000 ? `${String(Math.floor(n / 100) / 10).replace('.', ',')}K` : new Intl.NumberFormat('ru-RU').format(n));
const bestLine = (p, st) => {
  const s = sellerOf(p, st);
  const sold = p.sales == null ? '' : p.sales < 100 ? '<100 продаж' : `${compactNum(p.sales)} ${p.sales >= 10000 ? 'продаж' : plural(p.sales, 'продажа', 'продажи', 'продаж')}`;
  return html`<span class="g7-who"><b class="of-store">${s.name}</b>${s.rating ? html`<span class="g7-rate"> <span class="of-star">★ ${String(s.rating).replace('.', ',')}</span> <span class="muted">(${compactNum(s.reviews)})</span></span>` : ''}</span>${sold ? html`<span class="g7-sold">${sold}</span>` : ''}`;
};
function offerRow(p, kind, st) {
  const old = p.live?.discount ? formatPrice(p.live.fullPrice, p.live.currency).replace(/,00(?=\s)/, '') : '';
  return html`<li class="of-row of-row2"><a class="of-link" href="/p/${p.row.slug}" aria-label="${p.title}"></a>
    <span class="of-main">${kind ? html`<span class="of-kind">${kind}</span>` : ''}<b class="of-title">${p.title}</b>
      <small class="of-meta">${sellerLine(p, st)}</small></span>
    <span class="of-prices">${old ? html`<s>${old}</s>` : ''}<b class="of-price">${p.live ? formatPrice(p.live.price, p.live.currency).replace(/,00(?=\s)/, '') : ''}</b></span>
    <a class="btn of-buy" href="/p/${p.row.slug}">${p.state === 'available' ? 'Купить' : 'Смотреть'}</a></li>`;
}
// Карточки «Тип товара» (разбор 8): название, цена «от», одна короткая подсказка и действие
function typeNote(name) {
  const n = name.toLowerCase();
  if (/ключ/.test(n)) return { note: 'Активация в магазине платформы', btn: 'Купить ключ' };
  if (/деньг|валют|shark/.test(n)) return { note: 'Без игры деньги не зачислить', btn: 'Купить' };
  if (/прокач|буст|уров/.test(n)) return { note: 'Аккаунт сразу с прогрессом', btn: 'Смотреть' };
  if (/аккаунт/.test(n)) return { note: 'Готовый аккаунт с доступом', btn: 'Смотреть' };
  if (/пополн/.test(n)) return { note: 'Зачисление по логину', btn: 'Пополнить' };
  if (/подпис/.test(n)) return { note: 'На ваш аккаунт', btn: 'Подключить' };
  return { note: '', btn: 'Смотреть' };
}
function minPrice(list, catId) {
  const ps = list.filter((p) => p.row.category_id === catId && p.live).map((p) => p.live.price);
  return ps.length ? formatPrice(Math.min(...ps), list.find((p) => p.live)?.live.currency || 'RUB').replace(/,00(?=\s)/, '') : '';
}
function leaderBlock(leaders, kindOf, statOf) {
  if (!leaders.length) return '';
  return html`<section class="ld" aria-label="Лидеры раздела">${leaders.map((p) => html`<a class="ld-card" href="/p/${p.row.slug}">
    ${p.images[0] ? html`<img src="${p.images[0]}" alt="" loading="lazy">` : html`<span class="ld-ph">${mark()}</span>`}
    <span class="ld-txt"><small>${kindOf(p) || 'Лидер раздела'}</small><b>${p.title}</b>
      <small class="of-meta">${statOf(p)?.rating ? html`<span class="of-star">★ ${String(statOf(p).rating).replace('.', ',')}</span> · ` : ''}${p.sales ? salesShort(p.sales) : p.store?.name || ''}</small>
      <span class="ld-price">${priceOf(p)}</span></span></a>`)}</section>`;
}
// Сортировка — свой выпадающий список (как «Все категории» на главной), без системного select
const sortMenu = (sort, extra = {}) => {
  const q = (k) => { const p = new URLSearchParams(Object.entries(extra).filter(([, v]) => v)); if (k !== 'popular') p.set('sort', k); const x = p.toString(); return x ? `?${x}` : '?'; };
  return html`<details class="dd sortdd"><summary class="sdd-btn">${icon.sort}<span>${SORTS[sort] || SORTS.popular}</span>${icon.chevD}</summary>
    <div class="dd-pop dd-right">${Object.entries(SORTS).map(([k, v]) => html`<a href="${q(k)}" class="${k === sort ? 'is-on' : ''}" data-soft>${v}</a>`)}</div></details>`;
};
export function gamePage({ user, categories, game, cat, subs, list, best = null, side = [], sort, statOf = () => null, kindOf = () => '', platforms = [], platform = '' }) {
  const isType = cat.id !== game.id;
  const cross = crossOf(cat) || (isType ? null : crossOf(game));
  const low = (t) => t.slice(0, 1).toLowerCase() + t.slice(1);
  const title = !isType ? `Купить ${game.name}` : cat.name.toLowerCase().includes(game.name.toLowerCase()) ? `Купить ${low(cat.name)}` : `Купить ${low(cat.name)} ${game.name}`;
  const plat = (x) => (x ? `?platform=${encodeURIComponent(x)}` : '');
  // Разбор 11: кнопки «Все» нет — ничего не выбрано = все предложения; повторное нажатие снимает выбор
  return layout({
    user, categories, title, description: game.short || undefined, scripts: ['/static/product.js', '/static/softnav.js'],
    body: html`
<div class="wrap gp g5" data-soft-root>
  <nav class="crumbs small" aria-label="Навигация"><a href="/">Главная</a> › <a href="/catalog">Каталог</a> › ${isType ? html`<a href="/c/${game.slug}">${game.name}</a> › <span>${cat.name}</span>` : html`<span>${game.name}</span>`}</nav>
  <div class="g6">
    <div class="g6-left">
      <div class="g5-frame">
        <div class="gp-cover g7-cover">
          ${game.cover ? html`<img src="${game.cover}" alt="${game.name}">` : html`<span class="media-placeholder big">${mark()}</span>`}
          ${game.about ? html`<div class="g7-cap"><p title="${game.about}">${game.about}</p></div>` : ''}
        </div>
        <div class="g5-main">
          <h1>${title}</h1>
          ${platforms.length > 1 ? html`<div class="g5-cap">Платформа</div><nav class="gp-chips" aria-label="Платформа">${platforms.map((x) => html`<a class="gp-chip ${x === platform ? 'is-on' : ''}" href="/c/${cat.slug}${x === platform ? '' : plat(x)}" data-soft>${x}</a>`)}</nav>` : ''}
          ${subs.length ? html`<div class="g5-cap">Тип товара</div><nav class="gp-chips" aria-label="Тип товара">${subs.map((c) => html`<a class="gp-chip ${c.id === cat.id ? 'is-on' : ''}" href="/c/${c.id === cat.id ? game.slug : c.slug}${plat(platform)}" data-soft ${c.id === cat.id ? raw('aria-current="page"') : ''}>${c.name}</a>`)}</nav>` : ''}
          ${cross ? html`<a class="g5-cross" href="${cross.href}">${game.cover ? html`<img src="${game.cover}" alt="">` : ''}<span>${cross.text}</span><b>${cross.btn}</b></a>` : ''}
        </div>
      </div>
      <section class="gp-offers">
        <div class="gp-offers-h"><h2>Все предложения <span class="muted">${list.length}</span></h2>${sortMenu(sort, { platform })}</div>
        ${list.length ? html`<ul class="of-list">${list.map((p) => offerRow(p, kindOf(p), statOf(p)))}</ul>` : html`<p class="muted">Предложений пока нет. Загляните позже или посмотрите другие типы товара.</p>`}
      </section>
    </div>
    <aside class="g6-side">
      ${best ? html`<a class="g7-best lb-lav bo-c" href="/p/${best.row.slug}" aria-label="Лучшее предложение: ${best.title}">
        <span class="g7-best-img">${best.images[0] ? html`<img class="g7-bg" src="${best.images[0]}" alt="" aria-hidden="true"><img class="g7-fg" src="${best.images[0]}" alt="" loading="lazy">` : html`<span class="media-placeholder">${mark()}</span>`}<span class="g7-badge">★ Лучшее предложение</span></span>
        <span class="g7-best-in">
          <span class="g7-best-tm">
          <span class="g7-best-t">${best.title}</span>
          <small class="of-meta g7-meta">${bestLine(best, statOf(best))}</small>
          </span>
          <span class="g7-best-row"><span class="of-prices g7-prices"><b class="of-price">${formatPrice(best.live.price, best.live.currency).replace(/,00(?=\s)/, '')}</b>${best.live?.discount ? html`<s>${formatPrice(best.live.fullPrice, best.live.currency).replace(/,00(?=\s)/, '')}</s>` : ''}</span><span class="g7-best-btn">Купить</span></span>
        </span></a>` : ''}
      ${safeCard()}
    </aside>
  </div>
</div>`,
  });
}
export function catalogPage({ user, categories, list, sort }) {
  return layout({ user, categories, title: 'Каталог', body: html`
<div class="wrap cat-page">
  <nav class="crumbs small" aria-label="Навигация"><a href="/">Главная</a> › <span>Каталог</span></nav>
  <h1 class="cat-h1">Все товары <span class="count">${list.length}</span></h1>
  ${sectionTiles(categories)}
  <form class="toolbar" method="get"><label class="tool">${icon.sort}<select name="sort" data-autosubmit aria-label="Сортировка">${Object.entries(SORTS).map(([k, v]) => html`<option value="${k}" ${k === sort ? 'selected' : ''}>${v}</option>`)}</select></label></form>
  ${grid(list)}
</div>` });
}
// Плитки подкатегорий в разделе (и категорий, которые админ «показал ещё» в этом разделе)
function sectionTiles(tiles) {
  if (!tiles.length) return '';
  return html`<nav class="sx-tiles" aria-label="Разделы">${tiles.map((c) => html`<a class="sx-tile ${c.cover ? '' : 'sx-tile-plain'}" href="/c/${c.slug}">${c.cover ? html`<img src="${c.cover}" alt="" loading="lazy">` : ''}<b>${c.name}</b></a>`)}</nav>`;
}

export function favoritesPage({ user, categories, list, loaded }) {
  return layout({
    user, categories, title: 'Избранное', noindex: true, scripts: ['/static/favorites.js'],
    body: html`<div class="wrap cat-page" data-fav-page data-loaded="${loaded ? '1' : '0'}">
      <h1 class="cat-h1">Избранное ${loaded ? html`<span class="count">${list.length}</span>` : ''}</h1>
      ${loaded ? grid(list, 'Здесь появятся товары, которые вы отметите сердечком.') : html`<p class="muted">Загружаем…</p>`}
    </div>`,
  });
}

export function searchPage({ user, categories, q, cats = [], fixed = null, list = [], sort = 'popular' }) {
  const word = (fixed || q).trim(); const head = word.slice(0, 1).toUpperCase() + word.slice(1);
  return layout({
    user, categories, q, title: q ? head : 'Поиск', noindex: true,
    body: html`<div class="wrap cat-page sr-hub">
      ${cats.length ? html`<h1 class="cat-h1">${head} <span class="count">${list.length}</span></h1>
        ${fixed ? html`<p class="muted search-fix">По запросу «${q}» ничего нет, показываем «${fixed}».</p>` : ''}
        <nav class="gp-chips sr-chips" aria-label="Разделы"><span class="gp-chip is-on">Все</span>${cats.map((c) => html`<a class="gp-chip" href="/c/${c.slug}">${c.name}</a>`)}</nav>
        <form class="toolbar" method="get"><input type="hidden" name="q" value="${q}"><input type="hidden" name="all" value="1"><label class="tool">${icon.sort}<select name="sort" data-autosubmit aria-label="Сортировка">${Object.entries(SORTS).map(([k, t]) => html`<option value="${k}" ${k === sort ? 'selected' : ''}>${t}</option>`)}</select></label></form>
        ${grid(list, 'Предложений пока нет.')}`
        : html`<h1 class="cat-h1">Поиск</h1><p class="muted">${q && q.length >= 2 ? 'Ничего не нашлось. Попробуйте другое название — например, GTA или Steam.' : 'Введите название — от 2 символов.'}</p>`}
    </div>`,
  });
}

// ---------- Страница товара ----------
// разбор 9: коротко и без «откройте спор» — не подталкиваем к спору, сначала покупатель пишет продавцу
const SAFE_ITEMS = ['Деньги получит продавец, только когда товар у вас', 'Если что-то не так, продавец поможет в чате заказа'];
// Карточка под лидером, как у GGSEL: коротко, без слова «спор»
const safeCard = () => html`<div class="gp-safe-card">${icon.shield}<div><b>Все сделки на ${config.brand} защищены</b><span>Деньги хранятся у нас, пока вы не получите товар. Если он не соответствует описанию, деньги вернутся.</span></div></div>`;
const safeBox = (cls) => html`<details class="pp-safe ${cls}">
  <summary>${icon.shield}<span>Защита покупателя</span>${raw('<svg class="pp-safe-arr" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>')}</summary>
  <ul>${SAFE_ITEMS.map((t) => html`<li>${raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>')}<span>${t}</span></li>`)}</ul>
</details>`;
// Отзыв (разбор 10, как у GGSEL): анонимно — значок вместо имени, дата «сегодня / вчера / 30 ноября 2026», звёзды, текст
const MONTHS_G = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const revDate = (d) => {
  const t = new Date(d); if (Number.isNaN(+t)) return '';
  const msk = (x) => new Date(+x + 3 * 3600e3); const a = msk(t); const n = msk(new Date());
  const day = (x) => Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
  const diff = Math.round((day(n) - day(a)) / 864e5);
  return diff === 0 ? 'сегодня' : diff === 1 ? 'вчера' : `${a.getUTCDate()} ${MONTHS_G[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
};
const revAva = raw('<span class="rv-ava" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5.5 19c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/></svg></span>');
const starReview = (r) => html`<li class="review rv">${revAva}<div class="rv-body">
    <span class="rv-date">${revDate(r.review_date)}</span>
    <span class="rv-stars" aria-label="Оценка ${r.rating} из 5">${[1, 2, 3, 4, 5].map((i) => html`<span class="${i <= r.rating ? 'on' : ''}">★</span>`)}</span>
    ${r.text ? html`<p>${r.text}</p>` : ''}
    ${r.reply ? html`<p class="rv-reply"><b>Ответ продавца</b>${r.reply}</p>` : ''}
  </div></li>`;
// Отзыв из Digiseller (без звёзд, только «хорошо/плохо») — в том же виде, без имени
const ddReview = (r) => starReview({ rating: r.rating_type === 'good' ? 5 : 2, review_date: r.review_date, text: r.text, reply: r.seller_reply });

// Подсказка продавца на странице товара — пока выключена (решение Arthur 01.12): её не видит никто
const HINT_ON = false;
// Быстрые суммы калькулятора: сразу округляем до шага, чтобы «500 ₽» не превращалось в 450 после нажатия
const calcPresets = (o) => [...new Set(o.presets.map((x) => {
  const q = Math.min(o.max, Math.max(o.min, Math.round(x / o.rate / (o.step || 1)) * (o.step || 1)));
  return Math.round(q * o.rate * 100) / 100;
}))];
export function productPage({ p, cat, categories, reviews, user, preview = null }) {
  const live = p.live;
  const states = {
    unavailable: html`<div class="notice notice-muted" role="status"><b>Товар закончился или временно недоступен.</b> Покупка сейчас невозможна. <a href="/support?product=${p.row.slug}">Спросить в поддержке</a></div>`,
    error: html`<div class="notice notice-warn" role="alert"><b>Не удалось получить актуальную цену и наличие.</b> Покупка временно недоступна — попробуйте обновить страницу позже.</div>`,
  };
  const optionField = (o) => {
    const name = `opt_${o.id}`;
    const req = o.required ? raw(' <span class="req" aria-hidden="true">*</span>') : raw(' <span class="opt-note">необязательно</span>');
    const err = html`<span class="field-error" data-error-for="${o.id}" hidden></span>`;
    const mod = (v) => (v.modify ? `${v.modify > 0 ? '+' : '−'}${v.modifyType === '%' ? `${Math.abs(v.modify)}%` : formatPrice(Math.abs(v.modify), live.currency).replace(/,00/, '')}` : '');
    if (o.type === 'qty') {
      return html`<fieldset class="field pp-calc" data-calc data-rate="${o.rate}" data-min="${o.min}" data-max="${o.max}" data-step="${o.step}">
        <legend class="label">${o.label}${req}</legend>
        <div class="pp-calc-row">
          <label class="pp-calc-in"><small>Заплачу, ₽</small><input inputmode="decimal" autocomplete="off" data-calc-pay aria-label="Заплачу, рублей"></label>
          <button type="button" class="pp-calc-swap" data-calc-swap aria-label="Поменять местами">${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg>')}</button>
          <label class="pp-calc-in"><small>Получу, ${o.unit}</small><input inputmode="decimal" autocomplete="off" data-calc-get aria-label="Получу, ${o.unit}"></label>
        </div>
        <input type="hidden" name="${name}" data-opt="${o.id}" value="${o.min}">
        ${o.presets?.length ? html`<div class="pp-chips">${calcPresets(o).map((x) => html`<button type="button" data-calc-preset="${x}">${formatPrice(x, live.currency).replace(/,00/, '')}</button>`)}</div>` : ''}
        <span class="hint">От ${o.min} до ${o.max} ${o.unit}${o.step !== 1 ? `, шаг ${o.step}` : ''}</span>${err}</fieldset>`;
    }
    if (o.type === 'text') {
      return html`<label class="field pp-text"><span class="label">${o.label}${req}</span>
        <input type="text" name="${name}" data-opt="${o.id}" ${o.required ? raw('required aria-required="true"') : ''} maxlength="500" autocomplete="off" placeholder="${o.comment || (o.required ? 'Обязательное поле' : '')}">
        ${err}</label>`;
    }
    // Варианты — кнопками (как у GGSEL), «Выбор из списка» тоже кнопками, если вариантов не слишком много
    if (o.type === 'radio' || o.type === 'checkbox' || (o.type === 'select' && o.variants.length <= 24)) {
      const t = o.type === 'checkbox' ? 'checkbox' : 'radio';
      return html`<fieldset class="field pp-pick" ${o.required ? raw('data-required="1"') : ''}><legend class="label">${o.label}${req}</legend>
        <div class="seg ${o.variants.length > 6 ? 'seg-list' : ''}">${o.variants.map((v) => html`<label class="choice ${t === 'checkbox' ? 'choice-check' : ''}"><input type="${t}" name="${name}" value="${v.id}" data-opt="${o.id}" data-modify="${v.modify}" data-modify-type="${v.modifyType || ''}" ${v.isDefault ? 'checked' : ''}>
          <span>${v.text}${v.modify ? html` <small class="choice-mod">${mod(v)}</small>` : ''}</span></label>`)}</div>
        ${o.comment ? html`<span class="hint">${o.comment}</span>` : ''}${err}</fieldset>`;
    }
    return html`<label class="field pp-text"><span class="label">${o.label}${req}</span>
      <select name="${name}" data-opt="${o.id}" ${o.required ? 'required' : ''}>
        <option value="">Выберите</option>
        ${o.variants.map((v) => html`<option value="${v.id}" data-modify="${v.modify}" data-modify-type="${v.modifyType || ''}" ${v.isDefault ? 'selected' : ''}>${v.text}${v.modify ? ` (${mod(v)})` : ''}</option>`)}
      </select>${o.comment ? html`<span class="hint">${o.comment}</span>` : ''}${err}</label>`;
  };

  const canBuy = p.state === 'available' && !preview;
  // Описание целиком одним блоком (без вкладок), длинное — со свёрткой «Читать полностью»
  const about = [['Получение', p.row.delivery], ['Условия', p.row.limitations], ['Инструкция', p.row.instruction || live?.addInfo]].filter(([, t]) => t);
  const REV_PAGE = 15;
  const sold = salesLabel(p.sales);
  const own = Boolean(p.store?.slug);
  const avg = reviews.length ? Math.round(reviews.reduce((n, r) => n + (Number(r.rating) || 0), 0) / reviews.length * 10) / 10 : 0;
  const attrs = Object.entries(p.row.attrs || {}).filter(([k]) => k !== 'Продавец');

  return layout({
    title: p.title, description: p.row.short || undefined, user, categories,
    scripts: ['/static/product.js'],
    body: html`
<div class="wrap product pp">
  ${preview ? html`<div class="pp-preview" role="status"><b>Предпросмотр</b><span>Так товар увидят покупатели. Купить отсюда нельзя.</span><a href="/seller/products/${preview}/edit">Вернуться к редактированию</a></div>` : ''}
  <nav class="crumbs small" aria-label="Навигация"><a href="/">Главная</a> › ${cat?.parent ? html`<a href="/c/${cat.parent.slug}">${cat.parent.name}</a> › ` : ''}${cat ? html`<a href="/c/${cat.slug}">${cat.name}</a> › ` : ''}<span>${p.title}</span></nav>
  <div class="pp-grid">
    <div class="pp-cover">
      <div class="gallery-main">${p.images.length ? html`<img src="${p.images[0]}" alt="${p.title}" data-gallery-main>` : html`<span class="media-placeholder big">${mark()}</span>`}
        ${p.row.badge ? html`<span class="pbadge">${p.row.badge}</span>` : ''}</div>
      ${p.images.length > 1 ? html`<div class="thumbs">${p.images.map((src, i) => html`<button type="button" class="thumb ${i ? '' : 'is-on'}" data-thumb="${src}" aria-label="Изображение ${i + 1}"><img src="${src}" alt="" loading="lazy"></button>`)}</div>` : ''}
    </div>

    <div class="pp-main">
      <h1>${p.title}</h1>
      <div class="pp-meta">
        ${avg ? html`<span class="pp-rate">★ ${String(avg).replace('.', ',')}</span>` : ''}
        ${sold ? html`<span>${sold}</span>` : ''}
        ${reviews.length ? html`<a href="#reviews">${reviews.length} ${plural(reviews.length, 'отзыв', 'отзыва', 'отзывов')}</a>` : ''}
        ${attrs.map(([k, v]) => html`<span><span class="muted">${k}:</span> ${v}</span>`)}
      </div>
      ${p.row.short ? html`<p class="lead-sm">${p.row.short}</p>` : ''}
      ${states[p.state] || ''}
      ${live ? html`<form id="buy-form" class="buy-form pp-form" data-slug="${p.row.slug}" data-base-price="${live.fullPrice ?? live.price}" data-discount="${live.discount || 0}" data-currency="${live.currency}" novalidate>
        ${live.options.map(optionField)}
      </form>` : ''}
      ${HINT_ON && p.row.hint_title && p.row.hint_text ? html`<button type="button" class="pp-hint" data-hint-open>${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01"/></svg>')}<span>${p.row.hint_title}</span>${raw('<svg class="pp-hint-go" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>')}</button>
      <dialog class="pp-hint-dlg" data-hint aria-labelledby="pp-hint-h"><div class="pp-hint-in">
        <div class="pp-hint-top"><h2 id="pp-hint-h">${p.row.hint_title}</h2><button type="button" class="pp-hint-x" data-hint-close aria-label="Закрыть">${raw('<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>')}</button></div>
        <div class="pp-hint-body">${formatted(p.row.hint_text)}</div>
        <button type="button" class="btn btn-ghost pp-hint-ok" data-hint-close>Понятно</button>
      </div></dialog>` : ''}
    </div>

    <div class="pp-wide">
      ${p.description || about.length ? html`<section class="pp-about" data-about>
        <h2>Описание</h2>
        <div class="pp-about-body" data-about-body>
          ${p.description ? formatted(p.description) : ''}
          ${about.map(([h, t]) => html`<h3>${h}</h3>${formatted(t)}`)}
        </div>
        <button type="button" class="pp-about-more" data-about-more hidden><span>Читать полностью</span>${raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>')}</button>
      </section>` : ''}
      <section class="pblock pp-reviews" id="reviews">
      <h2 class="pp-h2">Отзывы${reviews.length ? html` <span class="muted">${reviews.length}</span>` : ''}</h2>
      ${reviews.length ? html`<ul class="reviews" data-reviews data-page="${REV_PAGE}">${reviews.map((r, i) => html`${raw(String(own || r.rating ? starReview(r) : ddReview(r)).replace(/^<li class="/, i >= REV_PAGE ? '<li hidden class="' : '<li class="'))}`)}</ul>
        ${reviews.length > REV_PAGE ? html`<button type="button" class="btn btn-ghost pp-rev-more" data-reviews-more>Показать ещё</button>` : ''}` : html`<p class="muted">Отзывов пока нет.</p>`}
    </section>
    </div>

    <aside class="pp-buy" aria-label="Покупка">
      <div class="pp-buy-card fav-b">
        ${live ? html`<div class="pp-price-row"><div class="pp-price" data-price-out>${formatPrice(live.price, live.currency).replace(/,00(?=\s)/, '')}</div>${live.discount ? html`<s class="pp-old" data-old-out>${formatPrice(live.fullPrice, live.currency).replace(/,00(?=\s)/, '')}</s>` : ''}</div>
        ${live.discount ? html`<div class="pp-disc"><span class="pp-disc-pct">−${live.discount}%</span><span>Скидка ещё <b data-disc-left="${live.discountUntil}">${(() => { const m = Math.max(0, Math.round((live.discountUntil - Date.now()) / 60000)); return m >= 1440 ? `${Math.floor(m / 1440)} д ${Math.floor(m % 1440 / 60)} ч` : `${Math.floor(m / 60)} ч ${m % 60} мин`; })()}</b></span></div>` : ''}` : ''}
        ${(() => { const sv = sellerOf(p, p.storeStats); const num = (n) => new Intl.NumberFormat('ru-RU', { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);
          return html`<div class="pp-store">${own ? html`<a class="pp-store-n" href="/store/${p.store.slug}">${sv.name}</a>` : html`<b class="pp-store-n">${sv.name}</b>`}${sv.rating ? html`<span class="pp-store-r">★ ${String(sv.rating).replace('.', ',')} <span class="muted">(${compactNum(sv.reviews)})</span></span>` : ''}${p.sales ? html`<span class="pp-store-s">${compactNum(p.sales)} ${p.sales >= 10000 ? 'продаж' : plural(p.sales, 'продажа', 'продажи', 'продаж')}</span>` : ''}</div>`; })()}
        ${live ? html`<div id="buy-message" class="buy-message" role="status" aria-live="polite" hidden></div>
        <div class="pp-buy-actions"><button type="submit" form="buy-form" class="btn btn-wide pp-buy-btn" id="buy-btn" data-short ${canBuy ? '' : 'disabled'}>${canBuy ? 'Купить' : p.state === 'unavailable' ? 'Нет в наличии' : 'Недоступно'}</button>
        ${preview ? '' : html`<button type="button" class="pp-fav" data-fav="${p.row.slug}" aria-pressed="false" title="В избранное">${icon.heart}<span>В избранное</span></button>`}</div>` : ''}
      ${safeBox('')}
      </div>
    </aside>
  </div>

</div>`,
  });
}

// Вход и кабинет покупателя — ниже, в разделе «Кабинет покупателя».

export function returnPage({ user, categories }) {
  return layout({
    title: 'Проверка оплаты', user, categories, noindex: true,
    body: html`
<div class="wrap narrow page">
  <h1>Проверяем оплату</h1>
  <div class="notice notice-muted" role="status">Возврат на сайт сам по себе не подтверждает оплату. Не оплачивайте повторно, пока результат не известен.</div>
  <ul>
    <li>Если оплата прошла, Digiseller показал страницу с товаром и отправил письмо на указанный email.</li>
    <li>Чтобы видеть покупку в аккаунте ${config.brand}, ${user ? html`<a href="/account/purchases">привяжите её уникальным кодом</a>` : html`<a href="/login?next=/account/purchases">войдите</a> и привяжите её уникальным кодом`}.</li>
    <li>Если списание было, а товара нет — <a href="/support">напишите в поддержку</a>, указав email и время оплаты.</li>
  </ul>
  <a class="btn" href="/">На главную</a>
</div>`,
  });
}

// Поддержка: одна компактная форма — в виджете (круглая кнопка справа внизу) и на странице /support
const SUP_TOPICS = [['order', 'Заказ'], ['payment', 'Оплата'], ['account', 'Аккаунт и вход'], ['seller', 'Стать продавцом'], ['other', 'Другое']];
function dropdown(name, items, value, label) {
  const cur = items.find(([k]) => k === value) || items[0];
  return html`<div class="sdd" data-dd>
    <input type="hidden" name="${name}" value="${cur[0]}">
    <button type="button" class="sdd-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${label}"><span data-dd-label>${cur[1]}</span>${icon.chevD}</button>
    <ul class="sdd-list" role="listbox" hidden>${items.map(([k, v]) => html`<li role="option" data-v="${k}" aria-selected="${k === cur[0] ? 'true' : 'false'}">${v}</li>`)}</ul>
  </div>`;
}
function supportForm({ user, form = {}, topic = 'order', orderId = '', inline = false }) {
  return html`<form method="post" action="/support" class="sup-form" data-sup-form>
    ${user ? '' : html`<label class="sup-field"><span>Почта для ответа</span><input type="email" name="email" required value="${form.email || ''}" autocomplete="email" placeholder="you@mail.ru"></label>`}
    <div class="sup-field"><span>Тема</span>${dropdown('topic', SUP_TOPICS, topic, 'Тема обращения')}</div>
    ${user ? html`<div class="sup-field" data-sup-orders ${inline ? '' : raw('hidden')}><span>Заказ</span>
      <div class="sdd" data-dd data-dd-orders data-preset="${orderId}"><input type="hidden" name="order" value="${orderId}">
        <button type="button" class="sdd-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Заказ"><span data-dd-label>${orderId ? 'Заказ выбран' : 'Без заказа'}</span>${icon.chevD}</button>
        <ul class="sdd-list" role="listbox" hidden><li role="option" data-v="" aria-selected="true">Без заказа</li></ul></div></div>` : ''}
    <label class="sup-field"><span>Сообщение</span><textarea name="message" rows="${inline ? 5 : 4}" required minlength="5" maxlength="5000" placeholder="Опишите вопрос в двух-трёх предложениях">${form.message || ''}</textarea></label>
    <p class="sup-hint">Не присылайте пароли и ключи — поддержке они не нужны.</p>
    <p class="sup-err" data-sup-err role="alert" hidden></p>
    <button class="sup-send" type="submit">Отправить</button>
  </form>`;
}
function supportWidget(user, fab = true) {
  return html`${fab ? html`<button type="button" class="sup-fab" data-sup-open aria-label="Написать в поддержку" title="Поддержка">${raw('<svg class="sup-fab-ico" viewBox="0 0 48 48" width="52" height="52" aria-hidden="true"><path class="sup-fab-bg" fill="#ff6a13" d="M25 4C36.6 4 46 12.9 46 24S36.6 44 25 44c-3.3 0-6.4-.7-9.2-2L5.5 45.2c-.9.3-1.7-.6-1.4-1.5l3-9.2C5 31.4 4 27.8 4 24 4 12.9 13.4 4 25 4z"/><g transform="translate(14.6 13.4) scale(.88)"><path class="sup-fab-in" d="M12 2.5c5.3 0 9.5 3.9 9.5 8.8s-4.2 8.8-9.5 8.8c-1.2 0-2.4-.2-3.5-.6L4 21.3l1.2-4A8.4 8.4 0 0 1 2.5 11.3C2.5 6.4 6.7 2.5 12 2.5Z"/><path class="sup-fab-q" d="M9.6 9.2a2.5 2.5 0 0 1 4.8.9c0 1.6-2.4 2-2.4 3.4" fill="none" stroke-width="2.1" stroke-linecap="round"/><circle class="sup-fab-qd" cx="12" cy="16.2" r="1.2"/></g></svg>')}</button>` : ''}
  <div class="sup" data-sup hidden>
    <div class="sup-box" role="dialog" aria-modal="false" aria-labelledby="sup-t">
      <div class="sup-head"><span class="sup-ava">${mark()}</span><div><b id="sup-t">Поддержка ${config.brand}</b><small>Отвечает человек${S.hours ? html`, ${S.hours}` : ''}. Ответ придёт на почту</small></div>
        <button type="button" class="sup-x" data-sup-close aria-label="Закрыть">${icon.close}</button></div>
      ${supportForm({ user })}
      <div class="sup-done" data-sup-done hidden><span class="sup-ok">${svgIcon('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 26)}</span><b>Обращение отправлено</b><p data-sup-done-text>Ответ придёт на почту.</p><button type="button" class="sup-again" data-sup-again>Написать ещё</button></div>
    </div>
  </div>`;
}

export function supportPage({ user, products, selected, orderId, result, form = {}, categories }) {
  return layout({
    title: 'Поддержка', user, categories, support: false,
    body: html`
<div class="wrap sup-page">
  <div class="sup-card glass">
    <div class="sup-head"><span class="sup-ava">${mark()}</span><div><h1>Поддержка</h1><small>Отвечает человек${S.hours ? html`, ${S.hours}` : ''}. Ответ придёт на почту</small></div></div>
    ${result?.ok ? html`<div class="sup-done"><span class="sup-ok">${svgIcon('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 26)}</span><b>Обращение отправлено</b><p>Номер ${result.id}. Ответ придёт на ${form.email}.</p><a class="sup-again" href="/support">Написать ещё</a></div>` : ''}
    ${result && !result.ok ? html`<p class="sup-err" role="alert">${result.error === 'validation' ? 'Проверьте почту и текст сообщения.' : 'Не получилось отправить. Попробуйте ещё раз через минуту.'}</p>` : ''}
    ${!result?.ok ? supportForm({ user, form, topic: form.message?.startsWith('Хочу стать продавцом') ? 'seller' : 'order', orderId: orderId || '', inline: true }) : ''}
    ${S.email || S.publicTelegram ? html`<p class="sup-direct" id="contacts">Напрямую: ${S.email ? html`<a href="mailto:${S.email}">${S.email}</a>` : ''}${S.email && S.publicTelegram ? ' · ' : ''}${S.publicTelegram ? html`<a href="https://t.me/${S.publicTelegram.replace(/^@/, '')}" rel="noopener">${S.publicTelegram}</a>` : ''}</p>` : ''}
  </div>
</div>`,
  });
}

export function docPage({ user, title, content, categories }) {
  return layout({ title, user, categories, body: html`<div class="wrap narrow page doc"><h1>${title}</h1>${content ? raw(content) : html`<p class="muted">Документ будет опубликован владельцем магазина.</p>`}</div>` });
}

export function messagePage({ user, title, text, categories = [] }) {
  return layout({ title, user, categories, noindex: true, body: html`<div class="wrap narrow page"><div class="empty"><div class="empty-ico">${mark()}</div><h1>${title}</h1><p>${text}</p><a class="btn" href="/">На главную</a></div></div>` });
}

// Обложка демо-товара (квадрат, вырезка из сцены)
export function demoCover(n) {
  const sub = ['КЛЮЧ PS5', 'НА ВАШ PS5', 'XBOX SERIES', 'XBOX · БЫСТРО', 'DELUXE PS5', 'ПРЕДЗАКАЗ PC', 'ПОПОЛНЕНИЕ PSN', 'SHARK CARD'][(n - 1) % 8];
  const pal = [['#ff4fb4', '#5b1c8c'], ['#ff9a5a', '#a2245e'], ['#7ad7ff', '#3a2d8f'], ['#ffd36b', '#c2335d'], ['#f06bff', '#2c1a6b'], ['#ffb36b', '#7a2a2a'], ['#8f7bff', '#241a55'], ['#5ff0c0', '#1f5b6e']][(n - 1) % 8];
  return coverSvg(['GTA VI'], sub, pal[0], pal[1], '#fff', n === 6 ? 'ПРЕДЗАКАЗ' : '24/7 · АВТОВЫДАЧА');
}

// =====================================================================
// ---------- Кабинет покупателя (MVP 2, блок 2) ----------
// =====================================================================
const displayName = (u) => u.nickname || String(u.email || '').split('@')[0];
const AVA_NONE = '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><circle cx="12" cy="9.6" r="3.9" fill="#fff"/><path d="M4.6 21.2c1.2-3.9 4.1-5.9 7.4-5.9s6.2 2 7.4 5.9" fill="#fff"/></svg>';
const avatar = (u, cls = '') => (u?.avatar
  ? html`<span class="ava ava-img ${cls}" aria-hidden="true" data-ava><img src="${u.avatar}" alt=""></span>`
  : html`<span class="ava ava-none ${cls}" aria-hidden="true" data-ava>${raw(AVA_NONE)}</span>`);
const badge = (n) => (n > 0 ? html`<span class="acct-badge">${n > 99 ? '99+' : n}</span>` : '');
const fmtDT = (d) => {
  const t = typeof d === 'number' ? d : Date.parse(d);
  if (!t || Number.isNaN(t)) return '';
  return new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
};
const fmtD = (d) => { const t = Date.parse(d); return t ? new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Europe/Moscow' }) : ''; };
const price = (n, c = 'RUB') => (n == null ? '' : formatPrice(n, c).replace(',00', ''));

// 3D-иконки для плиток меню (свои, глянцевые)
const ico3d = {
  orders: raw(`<svg viewBox="0 0 96 96" aria-hidden="true"><defs>
    <linearGradient id="o3a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb26b"/><stop offset=".55" stop-color="#ff6a13"/><stop offset="1" stop-color="#c2410c"/></linearGradient>
    <linearGradient id="o3b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9a5a"/><stop offset="1" stop-color="#9a3412"/></linearGradient>
    <linearGradient id="o3c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd7b0"/><stop offset="1" stop-color="#ff8a3d"/></linearGradient>
    <linearGradient id="o3g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <ellipse cx="50" cy="86" rx="30" ry="5" fill="#000" opacity=".12"/>
    <path d="M48 14l34 14v38L48 82 14 66V28z" fill="url(#o3a)"/>
    <path d="M48 42v40L14 66V28z" fill="url(#o3b)"/>
    <path d="M48 14l34 14-34 14-34-14z" fill="url(#o3c)"/>
    <path d="M31 21l34 14v12l-8 3V38L23 24z" fill="#fff" opacity=".55"/>
    <path d="M18 31l26 11v8L18 39z" fill="url(#o3g)" opacity=".5"/></svg>`),
  heart: raw(`<svg viewBox="0 0 96 96" aria-hidden="true"><defs>
    <radialGradient id="h3a" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#ffc2e6"/><stop offset=".45" stop-color="#ff4fa3"/><stop offset="1" stop-color="#c0167a"/></radialGradient>
    <radialGradient id="h3b" cx=".3" cy=".25" r=".35"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="48" cy="87" rx="28" ry="5" fill="#000" opacity=".12"/>
    <path d="M48 82S12 60 12 35c0-11 8.5-20 19-20 7.5 0 13.5 4 17 10 3.5-6 9.5-10 17-10 10.5 0 19 9 19 20 0 25-36 47-36 47z" fill="url(#h3a)"/>
    <ellipse cx="32" cy="32" rx="12" ry="9" fill="url(#h3b)" transform="rotate(-25 32 32)"/>
    <path d="M70 50c-3 7-10 14-18 20" stroke="#fff" stroke-opacity=".35" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`),
};
ico3d.chat = raw(`<svg viewBox="0 0 96 96" aria-hidden="true"><defs>
    <linearGradient id="c3a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c9a4ff"/><stop offset=".5" stop-color="#8b5cf6"/><stop offset="1" stop-color="#5b21b6"/></linearGradient>
    <radialGradient id="c3b" cx=".3" cy=".25" r=".4"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="48" cy="87" rx="28" ry="5" fill="#000" opacity=".12"/>
    <path d="M48 14c20 0 36 13 36 30S68 74 48 74c-4 0-8-.5-11.5-1.5L20 82l4-14C16 62 12 54 12 44c0-17 16-30 36-30z" fill="url(#c3a)"/>
    <ellipse cx="34" cy="30" rx="14" ry="8" fill="url(#c3b)" transform="rotate(-18 34 30)"/>
    <circle cx="34" cy="45" r="5" fill="#fff"/><circle cx="48" cy="45" r="5" fill="#fff"/><circle cx="62" cy="45" r="5" fill="#fff"/></svg>`);
const icoStore = svgIcon('<path d="M4 9l1.5-5h13L20 9M4 9h16M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5 11v9h14v-9M10 20v-5h4v5"/>', 20);
const icoPalette = svgIcon('<path d="M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 21 9.8C21 6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7.2" r="1.2"/><circle cx="14.5" cy="7.2" r="1.2"/>', 20);
const icoPeople = svgIcon('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>', 20);
const icoSupport = svgIcon('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.6-2.4 2-2.4 3.5"/><path d="M12 17h.01"/>', 20);
// 2.3: меню аккаунта в шапке. Desktop — при наведении, touch — по тапу (buyer.js).
function accountMenu(user) {
  const c = user?.counts || {};
  const row = (href, ico, label, cls = '') => html`<a class="am-row ${cls}" href="${href}" role="menuitem">${ico}<span>${label}</span><span class="am-chev">${icon.chevR}</span></a>`;
  // Счётчик — в одной строке с названием («Избранное 3»), серым
  const tile = (href, label, ico, n, extra = '') => user
    ? html`<a class="am-tile" href="${href}" ${raw(extra)}><i>${ico}</i><span class="am-tile-label">${label}${n}</span></a>`
    // Гость: плитка выглядит закрытой (серая, замок), по нажатию — вход, после входа откроется раздел
    : html`<button type="button" class="am-tile is-locked" data-auth-open data-next="${href}" aria-label="${label}: нужен вход"><i>${ico}</i><span class="am-tile-label">${label}<span class="am-lock">${icon.lock}</span></span></button>`;
  return html`<div class="acct" data-acct>
    ${user ? html`<a href="/account/purchases" class="hb hb-login acct-btn" aria-haspopup="true">${avatar(user, 'ava-sm')}<span>Профиль</span>${c.messages ? html`<span class="hb-dot" aria-label="Есть непрочитанные сообщения"></span>` : ''}</a>`
      : html`<a href="/login" class="hb hb-login" data-auth-open aria-haspopup="true">${icon.user}<span>Войти</span></a>`}
    <div class="acct-pop" role="menu">
      ${user ? html`<a class="am-head" href="/account/settings">${avatar(user)}<span><b>${displayName(user)}</b><small>${user.email}</small></span></a>`
        : html`<div class="am-head am-head-guest"><span class="am-ava">${mark()}</span><span><b>Профиль</b><small>Вход по коду из письма</small></span></div>
          <button type="button" class="am-login" data-auth-open>Войти</button>`}
      <div class="am-tiles">
        ${tile('/account/purchases', 'Заказы', ico3d.orders, '')}
        ${!setting('cab_buyer_messages') ? '' : tile('/account/messages', 'Сообщения', ico3d.chat, user ? html`<span data-msg-count>${badge(c.messages)}</span>` : '')}
        ${!setting('cab_buyer_favorites') ? '' : tile('/account/favorites', 'Избранное', ico3d.heart, user ? html`<span data-fav-count>${badge(c.favorites)}</span>` : '')}
      </div>
      <nav class="am-list">
        ${row('/support', icoSupport, 'Поддержка')}
        ${user ? row('/account/settings', icon.gear, 'Настройки') : ''}
        <button type="button" class="am-row" role="menuitem" data-bug-open>${raw('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7.5V6a3 3 0 0 1 6 0v1.5"/><rect x="7" y="7.5" width="10" height="12" rx="5"/><path d="M12 11v8.5M7 12H4M20 12h-3M7.5 16.5 5 18.5M16.5 16.5l2.5 2M7.5 9.5 5 7.5M16.5 9.5 19 7.5"/></svg>')}<span>Сообщить об ошибке</span></button>
        ${user?.isAdmin ? row('/admin', icon.admin, 'Админка') : ''}
        ${user?.store ? row('/seller', icoStore, 'Кабинет продавца', 'am-sell') : row('/sell', icoStore, 'Стать продавцом', 'am-sell')}
      </nav>
      ${user ? html`<form method="post" action="/logout" class="am-out"><button type="submit" class="am-row" role="menuitem">${icon.logout}<span>Выйти</span></button></form>` : ''}
    </div>
  </div>`;
}

const socialBtn = {
  yandex: ['Яндекс ID', '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="12" fill="#fc3f1d"/><path d="M13.3 18.5h2.1V5.5h-3c-3 0-4.6 1.6-4.6 3.9 0 1.9.9 3 2.5 4.2l-2.8 4.9h2.3l3.1-5.3-1.1-.7c-1.3-.9-1.9-1.6-1.9-3.1 0-1.3.9-2.2 2.6-2.2h.9z" fill="#fff"/></svg>'],
  telegram: ['Telegram', '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="12" fill="#2aabee"/><path d="M5.5 11.8l11-4.3c.5-.2 1 .1.8.9l-1.9 8.8c-.1.6-.5.8-1 .5l-2.8-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-2.9 5.2-4.7c.2-.2 0-.3-.3-.1l-6.4 4-2.8-.9c-.6-.2-.6-.6.1-.9z" fill="#fff"/></svg>'],
  google: ['Google', '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z" fill="#4285f4"/><path d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" fill="#34a853"/><path d="M6.4 14a6 6 0 0 1 0-3.9V7.5H3.1a10 10 0 0 0 0 9z" fill="#fbbc05"/><path d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6z" fill="#ea4335"/></svg>'],
  vk: ['VK ID', '<svg viewBox="0 0 24 24" width="22" height="22"><rect width="24" height="24" rx="7" fill="#0077ff"/><path d="M12.8 16.6c-4.5 0-7.1-3.1-7.2-8.2h2.3c.1 3.8 1.7 5.3 3 5.7V8.4h2.1v3.2c1.3-.1 2.6-1.6 3.1-3.2h2.1a6.2 6.2 0 0 1-2.9 4.1 6.5 6.5 0 0 1 3.4 4.1h-2.3c-.5-1.6-1.8-2.8-3.4-3v3z" fill="#fff"/></svg>'],
};

// 2.4: модалка входа. Шаг «Войти через» → Email → код.
function authModal() {
  const socials = config.socialLogin;
  return html`<div class="auth-modal" data-auth-modal hidden>
  <div class="auth-backdrop" data-auth-close></div>
  <div class="auth-box" role="dialog" aria-modal="true" aria-labelledby="auth-title">
    <button type="button" class="auth-x" data-auth-close aria-label="Закрыть">${icon.close}</button>
    <section data-auth-step="choose">
      <h2 id="auth-title" class="auth-h">Войти через</h2>
      <div class="auth-ways">
        ${socials.map((k) => html`<a class="auth-way" href="/auth/${k}">${raw(socialBtn[k][1])}<span>${socialBtn[k][0]}</span></a>`)}
        ${socials.length ? html`<div class="auth-or"><span>или</span></div>` : ''}
        <button type="button" class="auth-way" data-auth-go="email">${svgIcon('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3.5 7l8.5 6 8.5-6"/>', 22)}<span>Email</span></button>
      </div>
  <p class="auth-terms">Продолжая вход или регистрацию, вы даёте согласие на обработку персональных данных в соответствии с <a href="/docs/privacy" target="_blank">Политикой конфиденциальности</a>, а также принимаете условия <a href="/docs/offer" target="_blank">Публичной оферты</a> и <a href="/docs/rules" target="_blank">Правила</a>.</p>
    </section>
    <section data-auth-step="email" hidden>
      <button type="button" class="auth-back" data-auth-go="choose">${icon.back} Назад</button>
      <h2 class="auth-h">Вход по почте</h2>
      <p class="auth-sub">Пришлём одноразовый код — без паролей. Нет аккаунта — создадим автоматически.</p>
      <form data-auth-email novalidate>
        <label class="auth-field"><span class="visually-hidden">Email</span>
          <input type="email" name="email" placeholder="Электронная почта" autocomplete="email" inputmode="email" required maxlength="254"></label>
        <button class="auth-btn" type="submit"><span>Получить код</span></button>
      </form>
    </section>
    <section data-auth-step="code" hidden>
      <button type="button" class="auth-back" data-auth-change>${icon.back} Изменить почту</button>
      <h2 class="auth-h">Введите код</h2>
      <p class="auth-sub">Отправили 6 цифр на <b data-auth-sent></b></p>
      <form data-auth-code novalidate>
        <div class="otp" data-otp>${[0, 1, 2, 3, 4, 5].map((i) => html`<input type="text" inputmode="numeric" maxlength="1" autocomplete="${i ? 'off' : 'one-time-code'}" aria-label="Цифра ${i + 1}">`)}</div>
        <button class="auth-btn" type="submit"><span>Войти</span></button>
        <button type="button" class="auth-resend" data-auth-resend disabled>Выслать ещё раз</button>
      </form>
    </section>
    <div class="auth-msg" data-auth-msg role="alert" hidden></div>

  </div>
</div>`;
}

// Отзыв в модалке (2.10.1): звёзды + текст
function reviewModal() {
  return html`<div class="auth-modal" data-review-modal hidden>
  <div class="auth-backdrop" data-review-close></div>
  <form class="auth-box rv-box" method="post" data-review-form role="dialog" aria-modal="true" aria-labelledby="rv-title">
    <button type="button" class="auth-x" data-review-close aria-label="Закрыть">${icon.close}</button>
    <h2 id="rv-title">Оцените покупку</h2>
    <p class="auth-sub" data-review-title></p>
    <div class="stars stars-lg" data-stars>${[1, 2, 3, 4, 5].map((n) => html`<button type="button" data-star="${n}" aria-label="${n} из 5">${glyph('star', 30)}</button>`)}</div>
    <input type="hidden" name="rating" value="5">
    <input type="hidden" name="back" value="">
    <label class="auth-field rv-field"><span class="rv-cap">Комментарий <em>необязательно</em></span><textarea name="text" rows="3" maxlength="500" placeholder="Всё пришло и работает, рекомендую продавца"></textarea></label>
    <button class="auth-btn rv-send" type="submit"><span>Отправить оценку</span></button>
  </form>
</div>`;
}

// Общий каркас кабинета: слева меню, справа содержимое
function accountShell({ user, categories, title, active, body, scripts = [], support = true, rail = false, styles }) {
  const c = user.counts || {};
  const item = (key, href, ico, label, n) => html`<a href="${href}" title="${label}" class="acc-link ${active === key ? 'is-on' : ''}" ${active === key ? raw('aria-current="page"') : ''}>${ico}<span>${label}</span>${n ? html`<span class="acc-n">${n}</span>` : ''}</a>`;
  return layout({
    title, user, categories, noindex: true, scripts, quicknav: false, support, ...(styles ? { styles } : {}),
    body: html`<div class="wrap acc ${rail ? 'acc-rail' : ''} ${active === 'messages' ? 'acc-msgs' : ''}">
      <div class="acc-glow" aria-hidden="true"></div>
      <aside class="acc-side glass">
        <a class="acc-user" href="/account/settings">${avatar(user, 'ava-lg')}<span><b>${displayName(user)}</b><small>${user.email}</small></span></a>
        <nav class="acc-nav" aria-label="Кабинет">
          ${item('purchases', '/account/purchases', icon.bag, 'Покупки', 0)}
          ${setting('cab_buyer_messages') ? item('messages', '/account/messages', icon.chat, 'Сообщения', c.messages) : ''}
          ${setting('cab_buyer_favorites') ? item('favorites', '/account/favorites', icon.heart, 'Избранное', 0) : ''}
          ${item('settings', '/account/settings', icon.gear, 'Настройки', 0)}
          ${user.isAdmin ? item('admin', '/admin', icon.admin, 'Админка', 0) : ''}
        </nav>
      </aside>
      <section class="acc-main">${body}</section>
    </div>`,
  });
}

// Страница-«ворота»: гостю кабинет не показываем, сразу открываем вход (2.4.1)
export function authGatePage({ user, next, categories }) {
  return layout({
    title: 'Вход', user, categories, noindex: true,
    body: html`<div class="wrap acc-gate" data-auth-autoopen data-next="${next}">
      <div class="acc-glow" aria-hidden="true"></div>
      <div class="gate-card glass">
        <div class="auth-logo">${mark()}</div>
        <h1>Личный кабинет</h1>
        <p class="muted">Покупки, избранное и настройки — после входа. Это займёт полминуты: только почта и код.</p>
        <button type="button" class="auth-btn" data-auth-open data-next="${next}"><span>Войти</span></button>
      </div>
    </div>`,
  });
}

const statusPill = (o) => html`<span class="st st-${o.statusInfo.tone}">${o.statusInfo.label}</span>`;
const thumb = (o, cls = 'o-img') => html`<span class="${cls}">${o.image ? html`<img src="${o.image}" alt="" loading="lazy">` : mark()}</span>`;
const starsView = (n) => html`<span class="stars stars-view" aria-label="${n} из 5">${[1, 2, 3, 4, 5].map((i) => html`<i class="${i <= n ? 'on' : ''}">${glyph('star', 16)}</i>`)}</span>`;

// Оценка заказа без окна: звёзды, по клику ниже раскрывается комментарий (необязательно) и кнопка «Отправить»
const quickStars = (o, back, size = 24, init = null) => html`<div class="stars stars-quick" data-quick-review data-order="${o.id}" data-back="${back}" ${init ? raw(`data-init="${init.rating}" data-sel="${init.rating}"`) : ''} ${init?.min ? raw(`data-min="${init.min}"`) : ''} ${init?.text ? html`data-text="${init.text}"` : ''}>${[1, 2, 3, 4, 5].map((n) => html`<button type="button" data-star="${n}" class="${init && n <= init.rating ? 'on' : ''}" aria-label="Оценить на ${n}">${glyph('star', size)}</button>`)}</div>`;
// Оценить можно сразу после оплаты (решение Arthur 29.11)
const canRate = (o) => ['paid', 'delivered', 'completed'].includes(o.status) || Boolean(o.review);
const fmtDay = (ms) => new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' });
// Свой отзыв можно поправить 7 дней (звёзды и текст), потом он закрыт — решение 30.11
function rateBox(o, back) {
  if (!canRate(o)) return '';
  const r = o.review;
  if (r && r.canEdit) return html`<div class="rate-box">
    <div class="rate-box-h"><b>Ваша оценка</b></div>
    <div class="rv-stars-row">${quickStars(o, back, 30, r)}<button type="button" class="rv-del-chip" data-rv-del data-order="${o.id}">Удалить</button></div>${r.text ? html`<p class="rv-text" data-rv-text="${o.id}">${r.text}</p>` : ''}
  </div>`;
  if (r && r.canRaise) return html`<div class="rate-box">
    <div class="rate-box-h"><b>Ваша оценка</b><small>Можно один раз повысить оценку, если продавец исправил ситуацию. Это изменение будет последним.</small></div>
    ${quickStars(o, back, 30, { ...r, min: r.rating })}${r.text ? html`<p class="rv-text" data-rv-text="${o.id}">${r.text}</p>` : ''}
  </div>`;
  if (r) return html`<div class="rate-box">
    <div class="rate-box-h"><b>Ваша оценка</b><small class="rv-locked">${icon.lock} Отзыв больше не меняется</small></div>
    ${starsView(r.rating)}${r.text ? html`<p class="rv-text">${r.text}</p>` : ''}
  </div>`;
  return html`<div class="rate-box rate-box-ask">
    <div class="rate-box-h"><b>Как вам заказ?</b></div>${quickStars(o, back, 30)}
  </div>`;
}


// 2.10: Покупки
export function purchasesPage({ user, categories, list, awaiting, filters, flash, total, digi, stores = [] }) {
  return accountShell({
    user, categories, title: 'Покупки', active: 'purchases',
    body: html`
      <h1 class="acc-h1">Покупки ${total ? html`<span class="count">${total}</span>` : ''}</h1>
      ${flash ? html`<div class="notice ${flash.ok ? 'notice-ok' : 'notice-warn'}" role="status" data-autohide>${flash.text}</div>` : ''}
      ${awaiting.length ? html`<div class="rate-strip">
        <div class="acc-sub">Ожидают оценки <span class="count" data-rate-count>${awaiting.length}</span></div>
        <div class="rate-row">${awaiting.map((o) => html`<div class="rate-card glass" data-rate-card="${o.id}">
          <button type="button" class="rate-x" data-rate-hide aria-label="Скрыть карточку" title="Скрыть">${icon.close}</button>
          <div class="rate-top">${thumb(o, 'rate-img')}
            <div class="rate-body"><a class="rate-title" href="/account/orders/${o.id}">${o.title}</a><div class="rate-meta">${o.store} · ${fmtD(o.paidAt)}</div></div></div>
          <div class="rate-foot"><span class="rate-cap">Оцените заказ</span>${quickStars(o, '/account/purchases')}</div>
        </div>`)}</div>
      </div>` : ''}
      ${total ? html`<form class="acc-tools" method="get" action="/account/purchases">
        <label class="acc-search">${icon.search}<input type="search" name="q" value="${filters.q}" placeholder="Товар, магазин или номер заказа" maxlength="80"></label>
        ${stores.length > 1 ? html`<div class="acc-sort" data-dd-submit>${dropdown('store', [['', 'Все магазины'], ...stores.map((n) => [n, n])], filters.store || '', 'Магазин')}</div>` : ''}
        <div class="acc-sort" data-dd-submit>${dropdown('sort', [['new', 'Сначала новые'], ['old', 'Сначала старые'], ['price_asc', 'Сначала дешевле'], ['price_desc', 'Сначала дороже']], filters.sort || 'new', 'Сортировка')}</div>
      </form>` : ''}
      ${list.length ? html`<div class="olist olist-big">${list.map((o) => html`<a class="orow orow-big glass" href="/account/orders/${o.id}">
          ${thumb(o)}
          <span class="o-main"><span class="o-date">Заказ от ${o.paidAt ? fmtD(o.paidAt) : ''} · № ${o.number}</span>
            <span class="o-title">${o.title}</span>
            <span class="o-meta">Продавец: ${o.store}</span></span>
          <span class="o-side"><span class="o-price">${price(o.amount, o.currency)}</span>
            <span class="o-det">Детали заказа ${o.unread ? html`<span class="acct-badge o-unread" aria-label="Непрочитанных сообщений: ${o.unread}">${o.unread}</span>` : ''}${icon.chevR}</span></span>
        </a>`)}</div>`
        : html`<div class="acc-empty glass"><div class="empty-ico">${mark()}</div>
          ${total ? html`<b>Ничего не нашлось</b><p class="muted">Попробуйте изменить поиск или фильтр.</p><a class="acc-btn acc-btn-ghost" href="/account/purchases">Сбросить</a>`
            : html`<b>Здесь появятся ваши покупки</b><p class="muted">После оплаты заказ сразу окажется в этом разделе — с выдачей товара и статусом.</p><a class="acc-btn acc-btn-ink" href="/">Перейти к товарам</a>`}</div>`}
      ${digi ? html`<details class="acc-card glass acc-link-buy">
        <summary>Купили на Digiseller до входа? Привяжите покупку ${icon.chevD}</summary>
        <p class="small muted">Введите уникальный код, который Digiseller показал после оплаты (он также есть в письме о покупке).</p>
        <form method="post" action="/account/link" class="acc-inline">
          <input type="text" name="code" placeholder="Уникальный код" required maxlength="32" autocomplete="off" aria-label="Уникальный код">
          <button class="acc-btn acc-btn-ink" type="submit">Привязать</button>
        </form>
      </details>` : ''}`,
  });
}

const PROTECT = {
  paid: ['blue', 'Деньги зарезервированы', 'Продавец должен выполнить заказ в течение 24 часов. Деньги не уйдут продавцу, пока заказ не будет выполнен.'],
  delivered: ['orange', 'Заказ доставлен. Средства защищены', 'У вас есть 48 часов, чтобы проверить товар. Если что-то не так, откройте «Помощь с товаром».'],
  completed: ['green', 'Заказ завершён', 'Сделка закрыта, деньги переданы продавцу. Если возник вопрос — поддержка на связи.'],
  dispute: ['red', 'Средства временно заморожены', 'Идёт разбор спора. Деньги не уйдут продавцу до решения поддержки.'],
  refunding: ['red', 'Оформляется возврат', 'Деньги вернутся тем же способом, которым вы платили.'],
  refunded: ['gray', 'Деньги возвращены', 'Возврат по заказу выполнен.'],
};
// 2.11.1: тексты карточки защиты сделки по статусам
function protection(o) {
  const [tone, head, text] = PROTECT[o.status] || PROTECT.paid;
  return html`<div class="protect protect-${tone}"><span class="protect-ico">${icon.shield}</span><div><b>${head}</b><p>${text}</p></div></div>`;
}

// Выданный товар + инструкция: каждая строка данных — отдельное поле с копированием; «Показать всё» снимает размытие.
// Строки вида «Логин: …» делятся на подпись и значение. Длинная инструкция сворачивается.
const goodsRows = (value) => String(value || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
  const m = /^([^:]{1,32}):\s*(.+)$/.exec(l);
  return m && !/^https?$/i.test(m[1]) ? { label: m[1], value: m[2] } : { label: '', value: l };
});
function instructionBlock(text) {
  if (!text) return '';
  const lines = String(text).split(/\r?\n/).length;
  const long = lines > 6 || String(text).length > 420;
  // Длинная инструкция раскрывается на месте одной кнопкой (вариант B ТЗ 2.11.8, решение Arthur 30.11)
  return html`<section class="cp-sec cp-instr ${long ? 'is-long' : ''}" data-instr>
    <div class="cp-row"><span class="cp-cap">${svgIcon('<rect x="5" y="3.5" width="14" height="18" rx="2.5"/><path d="M9 3.5h6v2.5H9z"/><path d="m8.5 11 1.3 1.3 2.2-2.3M8.5 16.5l1.3 1.3 2.2-2.3M14 11.5h2M14 17h2"/>', 18)} Инструкция</span></div>
    <div class="goods-how-text" data-instr-text>${text}</div>
    ${long ? html`<button type="button" class="goods-more" data-instr-toggle aria-expanded="false"><span>Развернуть</span>${icon.chevD}</button>` : ''}
  </section>`;
}
const instrModal = () => '';
// Текст при ручной выдаче — нейтральный: не обещаем, что продавец уже выполняет заказ (решение 30.11)
const WAIT_TEXT = 'Когда продавец выполнит заказ, он напишет вам в чате.';
// «Ваш товар»: заголовок и кнопки «Показать/Скрыть», «Всё» в одной строке; каждая строка данных — с копированием
function goods(o) {
  const delivered = ['delivered', 'completed', 'dispute'].includes(o.status);
  const cap = html`<span class="cp-cap">${icon.key} Ваш товар</span>`;
  if (o.source === 'digiseller') return html`<section class="cp-sec cp-goods"><div class="cp-row">${cap}</div><p class="muted small">Товар выдан на странице Digiseller сразу после оплаты и продублирован в письме от Digiseller.</p></section>`;
  if (!delivered || !o.delivery) return html`<section class="cp-sec cp-goods"><div class="cp-row">${cap}</div><p class="muted small">${WAIT_TEXT}</p></section>`;
  if (o.delivery.kind === 'text') return html`<section class="cp-sec cp-goods"><div class="cp-row">${cap}</div><p class="goods-note">${o.delivery.value}</p></section>`;
  // Выдача по ссылке (разбор 10, по образцу GGSEL): карточка «Заказ» с одной кнопкой «Получить товар»
  if (o.delivery.kind === 'link' && /^https:\/\//i.test(o.delivery.value)) return html`<section class="cp-sec od-get">
      <h2 class="od-get-h">Заказ</h2>
      <p>Ваш товар — ссылка ниже. Она открыта только вам.</p>
      <div class="od-link"><a class="od-link-url" href="${o.delivery.value}" target="_blank" rel="noopener nofollow">${o.delivery.value}</a>
        <button type="button" class="acc-btn acc-btn-ghost od-get-copy" data-copy="${o.delivery.value}">${icon.copy}<span>Скопировать</span></button>
        <a class="acc-btn od-get-btn" href="${o.delivery.value}" target="_blank" rel="noopener nofollow">Перейти ${svgIcon('<path d="M7 17 17 7M8 7h9v9"/>', 16)}</a></div></section>`;
  const rows = goodsRows(o.delivery.value);
  return html`<section class="cp-sec cp-goods goods" data-secret>
      <div class="cp-row">${cap}<span class="goods-tools">
        <button type="button" class="goods-tool" data-secret-toggle>${icon.eye}<span data-secret-label>Показать</span></button>
        ${rows.length > 1 ? html`<button type="button" class="goods-tool" data-copy="${o.delivery.value}" title="Скопировать всё">${icon.copy}<span>Всё</span></button>` : ''}
      </span></div>
      ${rows.map((r) => html`<div class="goods-row">
        <span class="goods-val">${r.label ? html`<small>${r.label}</small>` : ''}<code>${r.value}</code></span>
        <button type="button" class="sec-btn" data-copy="${r.value}" aria-label="Скопировать${r.label ? ` ${r.label.toLowerCase()}` : ''}" title="Скопировать">${icon.copy}</button>
      </div>`)}
      <p class="small muted goods-warn">Не передавайте данные третьим лицам.</p>
    </section>`;
}
// Описание товара — внизу деталей, свёрнуто (текст из снимка заказа, если продавец потом поменял карточку)
function descBlock(o) {
  if (!o.description) return '';
  return html`<section class="cp-sec cp-desc ord-desc" data-desc>
    <div class="cp-row"><span class="cp-cap">${svgIcon('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>', 18)} Описание товара</span></div>
    <div class="cp-desc-text">${o.description}</div>
  </section>`;
}

// Безопасная сделка: шаги заказа + понятный текст про деньги и сроки (своими словами, решение Arthur 30.11)
const H = 3_600_000;
const msOf = (v) => (typeof v === 'number' ? v : Date.parse(v));
function dealBlock(o) {
  const steps = [['Оплачен', o.paidAt], ['Товар выдан', o.deliveredAt], ['Сделка закрыта', o.completedAt]];
  const bad = ['dispute', 'refunding', 'refunded'].includes(o.status);
  const at = o.status === 'completed' ? 3 : o.deliveredAt ? 2 : 1;
  const text = {
    paid: html`Продавец выдаёт товар <b>в течение 24 часов</b> после оплаты${o.paidAt ? html`, крайний срок — <b>${fmtDT(msOf(o.paidAt) + 24 * H)}</b>` : ''}. Обычно быстрее. Ваши деньги хранятся у RESET: продавец получит их, только когда выдаст товар и вы его проверите.`,
    delivered: html`Проверьте товар. На это есть <b>48 часов</b>${o.deliveredAt ? html`, до <b>${fmtDT(msOf(o.deliveredAt) + 48 * H)}</b>` : ''}. Если всё работает, ничего делать не нужно: сделка закроется сама. Если что-то не так, нажмите «Помощь с товаром». До этого времени продавец денег не получит.`,
    completed: html`Сделка закрыта, продавец получил оплату. Если появится вопрос по товару, напишите продавцу в чат.`,
    dispute: html`Идёт спор. Деньги заморожены: продавец их не получит, пока поддержка не примет решение.`,
    refunding: html`Оформляем возврат. Деньги вернутся тем же способом, которым вы платили.`,
    refunded: html`Деньги возвращены.`,
  }[o.status] || '';
  return html`<section class="cp-sec deal ${bad ? 'deal-bad' : ''}">
    <div class="deal-h">${icon.shield}<b>Безопасная сделка</b></div>
    ${bad ? '' : html`<ol class="deal-steps">${steps.map(([t, ts], i) => html`<li class="${i < at ? 'is-done' : ''} ${i === at - 1 ? 'is-now' : ''}"><i></i><span>${t}</span>${ts ? html`<small>${fmtDT(ts)}</small>` : ''}</li>`)}</ol>`}
    <p class="deal-text">${text}</p>
  </section>`;
}

// Содержимое заказа. Главное — «Ваш товар» и инструкция (слева, крупно); справа — оценка, сделка, помощь.
// Используется и на странице заказа, и в «Сообщениях» под перепиской (решение Arthur 30.11).
// Спор: личная переписка стороны с поддержкой (решение Arthur 01.12) — у покупателя и у продавца одинаковый блок
const caseImgs = (m) => { try { const a = m.images ? JSON.parse(m.images) : []; return a.length ? html`<span class="msg-imgs case-imgs n${Math.min(a.length, 4)}">${a.map((u) => chatPhoto(u, html`<a href="${u}" target="_blank" rel="noopener" data-img-open><img src="${u}" alt="Фото" loading="lazy"></a>`))}</span>` : ''; } catch { return ''; } };
export function caseBox(action, msgs, me, note, { attach = false, fold = false, lock = null, open = true } = {}) {
  const head = html`<b>Поддержка по спору</b><small>${svgIcon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 13)} ${note}</small>`;
  // кабинет продавца (разбор 8): окно сворачивается как блок спора, «Выровнять» ставит его вровень с чатом покупателя
  if (fold) return html`<details class="case-box case-fold ${lock ? 'is-closed' : ''}" data-case ${open ? raw('open') : ''}>
    <summary class="case-h"><span class="case-h-t">${head}</span>${msgs.some((m) => m.sender !== me && !m.read_at) ? html`<span class="case-new" data-tip="Новое сообщение от поддержки" aria-label="Новое сообщение от поддержки"></span>` : ''}<button type="button" class="case-align" data-case-align data-tip="Выровнять с чатом покупателя" aria-label="Выровнять с чатом покупателя">${raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v6M9 6l3 3 3-3M12 21v-6M9 18l3-3 3 3M4 12h16"/></svg>')}</button><span class="case-chev" aria-hidden="true">${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>')}</span></summary>
    ${caseBody(action, msgs, me, attach, lock)}
    <span class="case-edge" data-case-edge data-tip="Потяните, чтобы изменить высоту" aria-hidden="true"></span>
  </details>`;
  return html`<section class="case-box" data-case${me === 'buyer' ? raw(' id="dispute-case"') : ''}>
    <div class="case-h">${head}</div>
    ${caseBody(action, msgs, me, attach)}
  </section>`;
}
// Разбор 30: покупатель пишет поддержке не больше 3 сообщений подряд (сервер — src/case-chat.js)
const CASE_RUN = 3;
const buyerRun = (msgs) => { let n = 0; for (let i = msgs.length - 1; i >= 0 && msgs[i].sender === 'buyer'; i--) n++; return n; };
// Разбор 31: у продавца в «Поддержке по спору» как в чате с покупателем — дата полосой посередине, у сообщения только время.
// Список column-reverse: идём от новых к старым, полоса дня встаёт после самого раннего сообщения этого дня (на экране — над ним).
const caseDayLabel = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' });
const caseTime = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
function caseMsgs(msgs, me) {
  const rev = [...msgs].reverse(); const seller = me !== 'buyer';
  return rev.map((m, i) => {
    const bub = html`<div class="case-m ${m.sender === me ? 'is-me' : ''}">${m.sender === me ? '' : html`<i>Поддержка RESET</i>`}${caseImgs(m)}${m.body}<time>${seller ? caseTime(m.created_at) : timeShort(m.created_at)}</time></div>`;
    if (!seller) return bub;
    const d = caseDayLabel(m.created_at); const next = rev[i + 1];
    return next && caseDayLabel(next.created_at) === d ? bub : html`${bub}<div class="case-day" data-day="${d}"><span>${d}</span></div>`;
  });
}
function caseBody(action, msgs, me, attach, lock = null) {
  return html`
    <div class="case-list" data-case-list>${lock && !lock.ro ? html`<div class="case-sys"><span>Спор закрыт. Написать поддержке можно ещё в течение 24 часов</span></div>` : ''}${msgs.length ? caseMsgs(msgs, me)
      : me === 'buyer' ? html`<div class="case-empty case-hint"><span>Подряд можно отправить до 3 сообщений. Дальше дождитесь ответа поддержки</span></div>` : html`<p class="case-empty">Поддержка напишет сюда, если понадобятся подробности. Можете сами объяснить, что случилось.</p>`}</div>
    ${lock?.ro ? html`<div class="case-ro">${svgIcon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 15)}<span><b>Только для чтения</b><small>Спор закрыт, переписка сохранена</small></span></div>` : html`
    <div class="case-pics" data-case-pics hidden></div>
    <form class="case-form" method="post" action="${action}" data-case-form>${attach ? html`<label class="case-clip" data-tip="Прикрепить фото" aria-label="Прикрепить фото">${raw('<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/></svg>')}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-case-file></label>` : ''}<textarea name="body" rows="${me === 'buyer' ? 3 : 1}" maxlength="2000" required placeholder="${me === 'buyer' && buyerRun(msgs) >= CASE_RUN ? 'Дождитесь ответа поддержки' : me === 'buyer' && !msgs.length ? 'Опишите, что случилось, поддержка ответит здесь' : 'Написать поддержке'}" aria-label="Сообщение поддержке"${me === 'buyer' && buyerRun(msgs) >= CASE_RUN ? raw(' disabled data-case-full') : ''}></textarea><button type="submit" class="case-send" aria-label="Отправить">${raw('<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round" d="M3.5 20.2 21 12 3.5 3.8l.02 6.38L15 12 3.52 13.82z"/></svg>')}</button></form>`}`;
}
// Статус заказа одной строкой (вместо блока «Безопасная сделка», решение Arthur 01.12): коротко и без цветных рамок
function statusLine(o) {
  const hint = {
    paid: 'Продавец выдаст товар в течение 24 часов',
    delivered: 'У вас есть 48 часов, чтобы проверить заказ',
    completed: 'Всё готово. Если появится вопрос, напишите продавцу в чат',
    dispute: 'Идёт спор, деньги заморожены до решения',
    refunding: 'Оформляем возврат',
    refunded: 'Деньги возвращены',
  }[o.status] || '';
  return html`<section class="od-prod-st"><span class="od-st-l">Статус</span><b>${o.statusInfo.label}</b>${hint ? html`<small>${hint}</small>` : ''}</section>`;
}
// Итог заказа справа (для выдачи по ссылке, как у GGSEL): оплата, номер и дата (цена уже в строке товара сверху)
const orderSum = (o) => html`<section class="cp-sec od-sum"><span class="od-sum-paid">Оплата получена</span>
  <small>Заказ № ${o.number}${o.paidAt ? ` от ${new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }).format(new Date(o.paidAt))}` : ''}</small>
  <p>Если есть вопросы, напишите продавцу в чат заказа.</p></section>`;
function orderDetails(o, help = {}, back = '', { chatLink = true, repeat = true } = {}) {
  const d = help.dispute;
  return html`<div class="od">
    <div class="od-top2">
        <section class="od-prod">${thumb(o, 'od-img')}<div class="od-prod-main">${o.slug ? html`<a class="od-title-link" href="/p/${o.slug}" title="Открыть страницу товара">${o.title}</a>` : html`<b>${o.title}</b>`}<small>${o.storeSlug ? html`<a href="/store/${o.storeSlug}">${o.store}</a>` : o.store}${o.variant ? ` · ${o.variant}` : ''}${chatLink ? '' : ` · Заказ № ${o.number}`}</small></div><span class="od-prod-r"><span class="od-price">${price(o.amount, o.currency)}</span>${repeat && o.slug ? html`<a class="od-repeat" href="/account/orders/${o.id}/repeat">Купить снова</a>` : ''}</span></section>
        ${statusLine(o)}
    </div>
    <div class="od-grid">
      <div class="od-main">
        ${goods(o)}
        ${instructionBlock(o.instruction)}
        ${descBlock(o)}
      </div>
      <div class="od-side">
        ${d ? caseBox(`/account/orders/${o.id}/support-msg`, help.support || [], 'buyer', 'Продавец эту переписку не видит', { attach: true }) : ''}
        ${help.canClose ? html`<form class="case-close" method="post" action="/account/orders/${o.id}/dispute/close" data-case-close><button type="button" class="hw-btn" data-close-ask>Вопрос решён — закрыть спор</button>
          <div class="case-close-ask" data-close-confirm hidden><b>Закрыть спор?</b><p>Закрывайте, если продавец решил проблему.</p><div class="hw-actions"><button type="button" class="hw-btn" data-close-no>Отмена</button><button type="submit" class="hw-btn hw-btn-ink">Да, закрыть</button></div></div></form>` : ''}
        ${o.delivery?.kind === 'link' ? orderSum(o) : ''}
        ${canRate(o) ? html`<section class="cp-sec od-rate">${rateBox(o, back)}</section>` : ''}
        <button type="button" class="cp-sec od-help" data-hw-open>${icon.help}<span><b>Помощь с товаром</b><small>Не пришёл, не работает, вопрос по заказу</small></span>${d?.status === 'open' ? html`<em class="cp-help-tag">${d.kind === 'dispute' ? 'Спор открыт' : 'Возврат'}</em>` : ''}${icon.chevR}</button>
        ${chatLink ? html`<a class="acc-btn acc-btn-wide acc-btn-ghost od-chat" href="/account/messages/${o.id}" data-beacon="${o.unread ? '1' : null}" data-fresh="${o.fresh ? '1' : null}">${icon.chat} Чат с продавцом${o.unread ? html`<span class="acct-badge od-chat-n" aria-label="Непрочитанных: ${o.unread}">${o.unread}</span>` : ''}</a>` : ''}
        ${o.storeSlug ? html`<a class="acc-btn acc-btn-wide acc-btn-ghost od-chat od-store" href="${o.storeSlug ? `/store/${o.storeSlug}` : '/catalog'}">${svgIcon('<path d="M3 9.5 4.5 4h15L21 9.5"/><path d="M4 10v10h16V10"/><path d="M3 9.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M10 20v-5h4v5"/>', 16)} Перейти в магазин продавца</a>` : ''}
      </div>
    </div>
  </div>`;
}

// 2.11.5: «Помощь с товаром» — поддержка, спор, запрос возврата (по статусу заказа)
const REASONS = { not_received: 'Товар не пришёл', not_working: 'Не работает', mismatch: 'Не соответствует описанию', other: 'Другое' };
// Мастер «Помощь с товаром» (30.11): список ситуаций → короткий экран с подсказкой и действием.
// Сначала — продавцу в чат, если не помог — спор или поддержка. Деньги не уходят продавцу, пока идёт разбор.
function helpWizard(o, h = {}, inChat = false) {
  const d = h.dispute;
  const chatBtn = html`<a class="hw-btn hw-btn-ink" href="/account/messages/${o.id}" data-hw-chat>${icon.chat} Написать продавцу</a>`;
  const silent = html`<button type="button" class="hw-link" data-hw-go="silent">Продавец не ответил или не решил проблему</button>`;
  const supBtn = (cls = 'hw-btn') => html`<button type="button" class="${cls}" data-sup-open data-order="${o.id}" data-hw-close>Написать в поддержку</button>`;
  const disputeBtn = (reason) => (h.canDispute ? html`<button type="button" class="hw-btn" data-hw-go="dispute" data-reason="${reason}">Открыть спор</button>` : '');
  const step = (key, title, body) => html`<section class="hw-step" data-hw-step="${key}" hidden><h2>${title}</h2>${body}</section>`;
  const sits = [
    ['not_received', 'Товар не пришёл'], ['not_working', 'Товар не работает'], ['mismatch', 'Не соответствует описанию'],
    ['silent', 'Продавец не отвечает или не решил проблему'], ['support', 'Связаться с поддержкой'], ['other', 'Другой вопрос'],
  ];
  // Разбор 24: спор виден прямо в списке. Если открыть его пока нельзя — экран объясняет, когда можно и что делать сейчас
  const disputeItem = d?.status === 'open' ? '' : html`<button type="button" class="hw-item hw-item-dispute" data-hw-go="${h.canDispute ? 'dispute' : 'dispute_info'}"><span>${icon.shield || ''}Открыть спор</span>${icon.chevR}</button>`;
  const modal = html`<div class="hw" data-hw hidden>
  <div class="hw-backdrop" data-hw-close></div>
  <div class="hw-box" role="dialog" aria-modal="true" aria-label="Помощь с товаром">
    <div class="hw-top"><button type="button" class="hw-ico" data-hw-back aria-label="Назад" hidden>${icon.back}</button><button type="button" class="hw-ico" data-hw-close aria-label="Закрыть">${icon.close}</button></div>
    <section class="hw-step" data-hw-step="menu">
      <h2>Помощь с товаром</h2>
      ${d ? html`<div class="hw-state"><b>${d.status === 'open' ? (d.kind === 'dispute' ? 'Спор открыт' : 'Запрос на возврат отправлен') : 'Спор закрыт'} <time>${dateTimeMsk(d.status === 'open' ? d.created_at : (d.closed_at || d.created_at))}</time></b><p>Причина: ${REASONS[d.reason] || d.reason}${d.text ? html` — «${d.text.length > 140 ? `${d.text.slice(0, 140)}…` : d.text}»` : ''}. ${d.status === 'open' ? 'Поддержка разберётся и ответит в окне «Поддержка по спору» на странице заказа. Пока идёт разбор, деньги не уходят продавцу.' : ''}</p></div>` : html`<p class="hw-sub">Что случилось?</p>`}
      <div class="hw-list">${sits.map(([k, v]) => html`<button type="button" class="hw-item" data-hw-go="${k}"><span>${v}</span>${icon.chevR}</button>`)}${disputeItem}</div>
    </section>
    ${step('not_received', 'Товар не пришёл', html`
      <p>${o.status === 'paid' ? 'Продавец выдаёт товар вручную. Напишите ему в чат и уточните срок.' : 'Проверьте блок «Ваш товар» — данные и инструкция лежат там. Если их нет, напишите продавцу в чат.'}</p>
      <p class="hw-note">Деньги не уйдут продавцу, пока заказ не выполнен.</p>
      <div class="hw-actions">${inChat ? '' : chatBtn}${h.canRefund ? html`<button type="button" class="hw-btn" data-hw-go="refund">Запросить возврат</button>` : ''}</div>
      ${inChat ? html`<button type="button" class="hw-btn hw-btn-ink hw-wide" data-hw-chat>${icon.chat} Написать продавцу</button>` : ''}
      ${silent}`)}
    ${step('not_working', 'Товар не работает', html`
      <p>Напишите продавцу, что именно не работает, и приложите скриншот. Продавец поможет разобраться или заменит товар.</p>
      <button type="button" class="hw-btn hw-btn-ink hw-wide" data-hw-chat>${icon.chat} Написать продавцу</button>
      ${h.canDispute ? html`<button type="button" class="hw-btn hw-wide" data-hw-go="dispute" data-reason="not_working">Открыть спор</button>` : ''}
      ${silent}`)}
    ${step('mismatch', 'Не соответствует описанию', html`
      <p>Напишите продавцу: процитируйте описание товара и покажите скриншотом, что получили на деле. Так продавцу проще заменить товар или вернуть деньги.</p>
      <div class="hw-actions"><button type="button" class="hw-btn" data-hw-desc>Открыть описание</button><button type="button" class="hw-btn hw-btn-ink" data-hw-chat>${icon.chat} Написать продавцу</button></div>
      ${h.canDispute ? html`<button type="button" class="hw-btn hw-wide" data-hw-go="dispute" data-reason="mismatch">Открыть спор</button>` : ''}
      ${silent}`)}
    ${step('silent', 'Продавец не отвечает или не решил проблему', html`
      <p>${h.canDispute ? 'Откройте спор: поддержка проверит переписку и заказ и примет решение. Пока идёт разбор, деньги не уходят продавцу.' : 'Напишите в поддержку: мы проверим переписку и заказ. Пока идёт разбор, деньги не уходят продавцу.'}</p>
      <div class="hw-actions">${disputeBtn('not_working')}${supBtn(h.canDispute ? 'hw-btn' : 'hw-btn hw-btn-ink')}</div>`)}
    ${step('dispute_info', 'Открыть спор', html`
      <p>${h.usedUp ? 'По этому заказу спор открыть нельзя. Если проблема осталась, напишите в поддержку — мы проверим заказ.'
        : h.late ? 'Срок для спора по этому заказу прошёл. Если проблема осталась, напишите в поддержку — мы проверим заказ.'
        : o.status === 'paid' ? 'Продавец выполняет заказ в течение суток. Спор можно открыть, когда товар выдан.'
        : 'Сейчас по заказу нельзя открыть спор. Напишите в поддержку — мы проверим заказ.'}</p>
      <p class="hw-note">${o.status === 'paid' ? 'Пока заказ не выполнен, деньги не уходят продавцу. Если продавец не выдал товар за сутки, можно запросить возврат.' : ''}</p>
      <div class="hw-actions">${h.canRefund ? html`<button type="button" class="hw-btn" data-hw-go="refund">Запросить возврат</button>` : ''}${supBtn(h.canRefund ? 'hw-btn' : 'hw-btn hw-btn-ink')}</div>`)}
    ${step('support', 'Связаться с поддержкой', html`
      <p>Пишите в поддержку, если:</p>
      <ul class="hw-ul"><li>продавец не отвечает;</li><li>продавец ответил, но не решил проблему;</li><li>вопрос про оплату или работу сайта.</li></ul>
      ${supBtn('hw-btn hw-btn-ink hw-wide')}`)}
    ${step('other', 'Другой вопрос', html`
      <p>Вопрос про товар или активацию — продавцу в чат, он ответит быстрее. Вопрос про оплату или сайт — в поддержку.</p>
      <div class="hw-actions"><button type="button" class="hw-btn hw-btn-ink" data-hw-chat>${icon.chat} Продавцу</button>${supBtn()}</div>`)}
    ${h.canDispute || h.canRefund ? html`<section class="hw-step" data-hw-step="dispute" hidden>
      <h2 data-hw-form-title>Открыть спор</h2>
      <form class="hw-form" method="post" action="/account/orders/${o.id}/dispute" data-hw-form>
        <input type="hidden" name="kind" value="dispute">
        <p class="hw-label">Причина <span>обязательно</span></p>
        <div class="help-reasons" role="radiogroup" aria-label="Причина">${Object.entries(REASONS).map(([k, v]) => html`<label><input type="radio" name="reason" value="${k}"><span>${v}</span></label>`)}</div>
        <textarea name="text" rows="3" maxlength="2000" placeholder="Коротко опишите, что не так" data-hw-text></textarea>
        <p class="hw-err" data-hw-err role="alert" hidden></p>
        <p class="hw-note">Пока идёт разбор, деньги не уходят продавцу. Поддержка ответит на странице заказа.</p>
        <button class="hw-btn hw-btn-ink hw-wide" type="submit" data-hw-submit>Продолжить</button>
        <div class="hw-confirm" data-hw-confirm hidden>
          <b data-hw-confirm-title>Открыть спор?</b>
          <p data-hw-confirm-text></p>
          <div class="hw-actions"><button type="button" class="hw-btn" data-hw-confirm-no>Изменить</button><button type="submit" class="hw-btn hw-btn-ink" data-hw-confirm-yes>Да, открыть спор</button></div>
        </div>
      </form>
    </section>` : ''}
  </div>
</div>`;
  const button = html`<section class="cp-sec cp-helpbar">
    <button type="button" class="cp-help-open" data-hw-open>${icon.help}<span>Помощь с товаром</span>${d?.status === 'open' ? html`<em class="cp-help-tag">${d.kind === 'dispute' ? 'Спор открыт' : 'Возврат'}</em>` : ''}${icon.chevR}</button>
    <button type="button" class="cp-help-open cp-help-sup" data-sup-open data-order="${o.id}">${icoSupport}<span>Поддержка</span>${icon.chevR}</button>
  </section>`;
  return { button, modal };
}

// 2.11: Страница заказа
export function orderPage({ user, categories, o, reviewed, help = {}, notice = '' }) {
  const hw = helpWizard(o, help);
  return accountShell({
    user, categories, title: `Заказ № ${o.number}`, active: 'purchases',
    body: html`
      <a class="acc-back" href="/account/purchases">${icon.back} Покупки</a>
      <div class="ord-head"><h1 class="acc-h1">Заказ № ${o.number}</h1>${statusPill(o)}</div>
      ${reviewed ? html`<div class="notice notice-ok" role="status" data-autohide>Спасибо! Отзыв сохранён.</div>` : ''}
      ${notice ? html`<div class="notice notice-ok" role="status" data-autohide>${notice}</div>` : ''}
      ${orderDetails(o, help, `/account/orders/${o.id}`)}${hw.modal}`,
  });
}

// 2.10.4: экран «Повторная покупка» — без замен и альтернатив, с проверкой цены
export function repeatPage({ user, categories, r }) {
  const o = r.order;
  const msg = { not_completed: 'Этот заказ нельзя повторить.', gone: 'Этот товар больше не продаётся.', changed: 'Условия товара изменились. Проверьте актуальное предложение.' }[r.reason];
  // Разбор 27: только то, что нужно для решения, — товар, продавец, вариант и актуальная цена.
  // «Перейти к оформлению» открывает обычную страницу товара (свежее описание) с выбранными в прошлый раз параметрами.
  const img = r.image || o.image;
  return accountShell({
    user, categories, title: 'Повторная покупка', active: 'purchases',
    body: html`
      <a class="acc-back" href="/account/orders/${o.id}">${icon.back} Заказ № ${o.number}</a>
      <div class="rep glass rep2">
        <h1 class="acc-h1">Купить снова</h1>
        <div class="rep2-card">
          <span class="rep2-img">${img ? html`<img src="${img}" alt="" loading="lazy">` : mark()}</span>
          <div class="rep2-main">
            <b class="rep2-title">${o.title}</b>
            <small class="rep2-sub">${o.store}${o.variant ? ` · ${o.variant}` : ''}</small>
            ${r.ok ? html`<span class="rep2-price">${r.price != null ? price(r.price, o.currency) : 'Цена уточняется'}</span>` : ''}
            ${r.ok && !r.available ? html`<span class="rep2-off">Сейчас нет в наличии</span>` : ''}
          </div>
        </div>
        ${msg ? html`<div class="notice notice-warn">${msg}</div>` : ''}
        <div class="rep-actions">
          ${r.ok && r.available ? html`<a class="acc-btn rep2-go" href="/p/${r.slug}" data-rep-open data-slug="${r.slug}" data-options="${JSON.stringify(r.options || {})}">Перейти к оформлению</a>`
            : o.slug && r.reason !== 'gone' ? html`<a class="acc-btn" href="/p/${o.slug}">Открыть товар</a>` : ''}
          <a class="acc-btn acc-btn-ghost" href="/account/orders/${o.id}">Отмена</a>
        </div>
      </div>`,
  });
}

// 2.12: Избранное (товары). Купить — прямо с карточки. Вкладку «Магазины» пока не показываем (решение Arthur 29.11).
// Платежи и возвраты покупателя (журнал операций, src/money-views.js)
export function accountPaymentsPage({ user, categories, body }) {
  return accountShell({ user, categories, title: 'Платежи', active: 'payments', styles: ['/static/money.css'],
    body: html`<h1 class="acc-h1">Платежи и возвраты</h1>${body}` });
}

export function accountFavoritesPage({ user, categories, list }) {
  return accountShell({
    user, categories, title: 'Избранное', active: 'favorites',
    body: html`
      <h1 class="acc-h1">Избранное <span class="count" data-fav-total>${list.length || ''}</span></h1>
      ${list.length ? html`
        <div class="acc-tools"><label class="acc-search">${icon.search}<input type="search" placeholder="Поиск по избранному" data-fav-search maxlength="80" aria-label="Поиск по избранному"></label></div>
        <div class="pgrid acc-favs" data-fav-grid>${list.map(productCard)}</div>
        <div class="acc-empty glass" data-fav-none hidden><b>Ничего не нашлось</b><p class="muted">Попробуйте другое название.</p></div>` : ''}
      <div class="acc-empty glass" data-fav-empty ${list.length ? raw('hidden') : ''}><div class="empty-ico">${mark()}</div>
        <b>Пока пусто</b><p class="muted">Нажимайте на сердечко у товаров — они появятся здесь, и купить их можно будет в один клик.</p>
        <a class="acc-btn acc-btn-ink" href="/">Перейти к товарам</a></div>`,
  });
}

const deviceName = (ua = '') => {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /YaBrowser/.test(ua) ? 'Яндекс Браузер' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Браузер';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return { label: os ? `${b} · ${os}` : b, mobile: /Android|iPhone|iPad|Mobile/.test(ua) };
};

// 2.16: Настройки — профиль, уведомления, безопасность
export function settingsPage({ user, categories, profile, sessions, saved, error, blockers = {} }) {
  const savedText = { profile: 'Профиль сохранён.', notify: 'Настройки уведомлений сохранены.', sessions: 'Готово: сессия завершена.' }[saved];
  return accountShell({
    user, categories, title: 'Настройки', active: 'settings',
    body: html`
      <h1 class="acc-h1">Настройки</h1>
      ${savedText ? html`<div class="notice notice-ok" role="status" data-autohide>${savedText}</div>` : ''}
      ${error ? html`<div class="notice notice-warn" role="alert" data-autohide>${error}</div>` : ''}

      <form class="acc-card glass set-sec set-profile" method="post" action="/account/settings/profile" id="profile">
        <div class="acc-sub">${icon.user} Профиль</div>
        <div class="set-prof">
          <div class="set-ava set-ava-side" data-ava-box data-letter="${displayName(user).slice(0, 1).toUpperCase()}">
            ${avatar(user, 'ava-xl')}
            <div class="set-ava-btns"><label class="acc-btn acc-btn-ghost set-ava-up"><input type="file" accept="image/jpeg,image/png,image/webp" data-ava-input hidden>${user.avatar ? 'Заменить фото' : 'Загрузить фото'}</label>
              <button type="button" class="help-link" data-ava-del ${user.avatar ? '' : raw('hidden')}>Удалить</button></div>
            <small class="muted">JPG, PNG или WebP</small>
            <small class="set-ava-err" data-ava-err hidden></small>
          </div>
          <div class="set-grid">
            <label class="set-field"><span>Никнейм</span><input type="text" name="nickname" value="${profile.nickname || ''}" maxlength="32" placeholder="${displayName(user)}"></label>
            <label class="set-field"><span>Имя</span><input type="text" name="name" value="${profile.name || ''}" maxlength="60" autocomplete="given-name"></label>
            <div class="set-field set-bday" data-bday><span id="bday-l">Дата рождения</span>
              <input type="hidden" name="birthdate" value="${profile.birthdate || ''}" data-bday-val>
              <button type="button" class="set-date" data-bday-btn aria-haspopup="dialog" aria-expanded="false" aria-labelledby="bday-l"><span data-bday-label class="${profile.birthdate ? '' : 'is-ph'}">${profile.birthdate ? new Date(`${profile.birthdate}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/\s?г\.$/, '') : 'Выберите дату'}</span>${svgIcon('<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>', 18)}</button>
              <div class="bday-pop" data-bday-pop role="dialog" aria-label="Дата рождения" hidden></div></div>
            <label class="set-field set-wide"><span>Электронная почта ${qtip('Почта, с которой вы входите. На неё приходят коды входа и письма о заказах.')}</span><input type="email" value="${profile.email}" readonly aria-readonly="true" title="${profile.email}"></label>
            <fieldset class="set-field set-gender"><legend>Пол</legend><div class="gseg gseg-auto">
              ${[['male', 'Мужской'], ['female', 'Женский']].map(([k, v]) => html`<label><input type="radio" name="gender" value="${k}" ${profile.gender === k ? 'checked' : ''}><span>${v}</span></label>`)}
            </div></fieldset>
            <button class="acc-btn set-save" type="submit">Сохранить</button>
          </div>
        </div>
      </form>
      <div class="set-cols"><div class="set-col">
      <form class="acc-card glass set-sec" method="post" action="/account/settings/notifications" id="notify">
        <div class="acc-sub">${icon.bell} Уведомления</div>
        <label class="switch-row"><span><b>Скидки и акции</b><small>Иногда присылать письма о распродажах и новинках</small></span>
          <input type="checkbox" name="marketing" value="1" ${profile.marketing_opt_in ? 'checked' : ''} data-live-switch class="switch"></label>
        <p class="small muted set-note">Письма о заказах и ответы поддержки приходят всегда. <span class="set-saved" data-live-saved hidden>Сохранено</span></p>
      </form>
      <div class="acc-card glass set-sec set-delcard">
        <div class="acc-sub">${icon.lock} Аккаунт</div>
        <p class="small muted">Удаление стирает имя, почту, фото и избранное. Заказы остаются у продавцов без ваших данных.</p>
        <details class="set-del" id="delete" ${error && /удал|УДАЛИТЬ|заказ|магазин/i.test(error) ? raw('open') : ''}>
          <summary>Удалить аккаунт</summary>
          ${error && /удал|УДАЛИТЬ|заказ|магазин/i.test(error) ? '' : html`<div class="set-del-ask" data-del-ask><p class="small"><b>Точно удалить аккаунт?</b> Это нельзя отменить.</p><div class="set-del-btns"><button type="button" class="acc-btn acc-btn-ghost" data-del-no>Нет, оставить</button><button type="button" class="acc-btn acc-btn-danger" data-del-yes>Да, продолжить</button></div></div>`}
          <div class="set-del-body" data-del-body ${error && /удал|УДАЛИТЬ|заказ|магазин/i.test(error) ? '' : raw('hidden')}>
          ${blockers.hasStore ? html`<p class="small">У вас есть магазин. Сначала закройте его через поддержку.</p>`
            : blockers.openOrders ? html`<p class="small">Есть незавершённые заказы (${blockers.openOrders}). Удалить аккаунт можно, когда они завершатся.</p>`
            : html`<form method="post" action="/account/delete" class="set-del-form">
              <p class="small muted">Имя, почта, фото и избранное будут стёрты, все входы завершатся. История заказов останется у продавцов без ваших данных. Отменить нельзя.</p>
              <label class="set-field"><span>Введите УДАЛИТЬ</span><input type="text" name="confirm" autocomplete="off" required pattern="[Уу][Дд][Аа][Лл][Ии][Тт][Ьь]" data-del-confirm></label>
              <button class="acc-btn acc-btn-danger" type="submit" data-del-go disabled>Удалить навсегда</button>
            </form>`}
          </div>
        </details>
      </div>
      </div><div class="set-col">

      <div class="acc-card glass set-sec" id="security">
        <div class="acc-sub">${icon.shield} Безопасность</div>
        <p class="small muted">Активные входы. Одновременно можно быть в аккаунте максимум на 3 устройствах — при входе с четвёртого самая старая сессия завершится.</p>
        <div class="sess-list">${sessions.map((s) => { const d = deviceName(s.user_agent); const me = s.token_hash === user.sid; return html`<div class="sess">
          <span class="sess-ico">${d.mobile ? icon.phone : icon.device}</span>
          <span class="sess-main"><b>${d.label}</b>${me ? html` <span class="st st-green">Это устройство</span>` : ''}<small>Вход ${fmtDT(s.created_at)} · активность ${fmtDT(s.last_seen_at)}</small></span>
          ${me ? '' : html`<form method="post" action="/account/sessions/revoke"><input type="hidden" name="sid" value="${s.token_hash}"><button class="acc-btn acc-btn-ghost" type="submit">Завершить</button></form>`}
        </div>`; })}</div>
        <div class="set-actions">
          ${sessions.length > 1 ? html`<form method="post" action="/account/sessions/revoke-others"><button class="acc-btn acc-btn-ghost sess-btn" type="submit">Завершить другие сеансы</button></form>` : ''}
          <form method="post" action="/logout-all"><button class="acc-btn acc-btn-danger sess-btn" type="submit">Выйти со всех устройств</button></form>
        </div>
      </div>
      </div></div>`,
  });
}

// Разбор 26: дата и время спора у покупателя («4 дек., 18:31», по Москве)
const dateTimeMsk = (ms) => (ms ? new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }).replace(' в ', ', ') : '');
// ---------- Сообщения (2.11.3): слева диалоги по заказам, справа переписка ----------
const timeShort = (ms) => {
  if (!ms) return '';
  const d = new Date(ms); const today = new Date();
  const opts = d.toDateString() === today.toDateString() ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' };
  return d.toLocaleString('ru-RU', { ...opts, timeZone: 'Europe/Moscow' });
};
const ticks = (m, readUpTo) => (m.sender !== 'buyer' ? '' : html`<span class="tick ${m.id <= readUpTo ? 'is-read' : ''}" aria-label="${m.id <= readUpTo ? 'Прочитано' : 'Отправлено'}">${raw('<svg viewBox="0 0 18 12" width="18" height="12"><path class="t1" d="M1 6.5l3.2 3.2L11 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path class="t2" d="M7.6 9.2l.5.5L15 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>')}</span>`);
// Пузырь: цитата (клик — к исходному сообщению), фото, текст; в первом сообщении продавца — «Показать инструкцию» (2.11.8)
const bubble = (m, readUpTo, opt = {}) => (m.sender === 'system'
  ? html`<div class="msg-sys" data-mid="${m.id}">${m.body}</div>`
  : html`<div class="msg ${m.sender === 'buyer' ? 'msg-me' : 'msg-them'}" data-mid="${m.id}"><div class="msg-b">${m.reply_to ? html`<button type="button" class="msg-q" data-goto="${m.reply_to}">${m.quote || 'Сообщение'}</button>` : ''}${m.images?.length ? html`<span class="msg-imgs n${Math.min(m.images.length, 4)}">${m.images.map((u) => chatPhoto(u, html`<a href="${u}" target="_blank" rel="noopener" data-img-open><img src="${u}" alt="Фото" loading="lazy"></a>`))}</span>` : ''}${m.body ? html`<span class="msg-text">${m.kind === 'auto' ? formatted(m.body) : m.body}</span>` : ''}<span class="msg-t">${timeShort(m.created_at)}${ticks(m, readUpTo)}</span></div>${opt.instr ? html`<button type="button" class="msg-instr" data-show-instr>${icon.key} Показать инструкцию</button>` : ''}</div>`);

// Фото в чате: из архива — по кнопке (подгружается только по нажатию), удалённое по сроку — подпись
const PH_ICO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="11" r="2"/><path d="m21 16-5-5-8 8"/></svg>';
export const chatPhoto = (u, live) => (String(u).startsWith('/u/a/') ? html`<button type="button" class="ph-arch" data-arch-src="${u}">${raw(PH_ICO)}<span>Показать скриншот</span></button>`
  : String(u).startsWith('/u/x/') ? html`<span class="ph-arch ph-gone">${raw(PH_ICO)}<span>Скриншот удалён по сроку хранения</span></span>` : live);

export function messagesPage({ user, categories, dialogs = [], active, orderMode = false, notice = '', reviewed = false }) {
  const o = active?.order;
  const hw = o ? helpWizard(o, active.help, true) : null;
  const firstSeller = active?.messages.find((m) => m.sender === 'seller')?.id;
  const list = html`<aside class="dlg-list">
    <label class="acc-search dlg-search">${icon.search}<input type="search" placeholder="Поиск" data-dlg-search aria-label="Поиск по диалогам"></label>
    <div class="dlg-items">${dialogs.length ? dialogs.map((d) => html`<a class="dlg ${o && o.id === d.id ? 'is-on' : ''} ${d.unread ? 'is-unread' : ''}" href="/account/messages/${d.id}" data-dlg-text="${`${d.title} ${d.store} ${d.number}`.toLowerCase()}">
        ${thumb(d, 'dlg-img')}
        <span class="dlg-main"><span class="dlg-top"><b>${d.store}</b><time>${timeShort(d.last?.created_at)}</time></span>
          <span class="dlg-title">${d.title}</span>
          <span class="dlg-last">${d.last ? html`${d.last.sender === 'buyer' ? 'Вы: ' : ''}${d.last.kind === 'auto' ? plainText(d.last.body) : d.last.body}` : 'Нет сообщений — напишите продавцу'}</span></span>
        ${d.unread ? html`<span class="acct-badge">${d.unread}</span>` : ''}
      </a>`) : html`<p class="muted small dlg-none">Здесь появятся переписки с продавцами по вашим заказам.</p>`}</div>
  </aside>`;
  const conv = o ? html`<section class="conv" data-chat="${o.id}" data-read="${active.readUpTo}">
      <header class="conv-head">
        <a class="conv-back" href="/account/messages" aria-label="Все диалоги">${icon.back}</a>
        ${thumb(o, 'dlg-img')}
        <div class="conv-info">${o.storeSlug ? html`<a class="conv-store" href="/store/${o.storeSlug}"><b>${o.store}</b></a>` : html`<b>${o.store}</b>`}<span>${o.title} · ${price(o.amount, o.currency)}</span></div>
        <a class="acc-btn acc-btn-ghost conv-order" href="#order-details" data-scroll-details aria-label="Детали заказа"${active?.hint ? raw(' data-hint="1"') : ''}>${icon.key} <span>Детали заказа</span></a>
      </header>
      <div class="conv-body" data-chat-body>
        ${active.messages.length ? active.messages.map((m) => bubble(m, active.readUpTo, { instr: o.instruction && m.id === firstSeller })) : html`<div class="conv-empty" data-chat-empty>Напишите продавцу — вопрос по заказу, активации или выдаче. Переписка сохранится здесь.</div>`}
        <div class="typing" data-typing hidden><span></span><span></span><span></span></div>
      </div>
      <div class="conv-reply" data-reply hidden><span class="conv-reply-bar"></span><span class="conv-reply-text"><b>Ответ</b><span data-reply-text></span></span><button type="button" class="cp-x" data-reply-cancel aria-label="Отменить ответ">${icon.close}</button></div>
      <div class="conv-files" data-files hidden></div>
      <form class="conv-form" data-chat-form>
        <label class="conv-attach" title="Прикрепить фото (до 4)"><input type="file" accept="image/jpeg,image/png,image/webp" multiple data-attach hidden>${svgIcon('<path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>', 20)}<span class="visually-hidden">Прикрепить фото</span></label>
        <textarea name="body" rows="1" maxlength="2000" placeholder="Введите сообщение" aria-label="Сообщение"></textarea>
        <button type="submit" class="conv-send" aria-label="Отправить">${raw('<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round" d="M3.5 20.2 21 12 3.5 3.8l.02 6.38L15 12 3.52 13.82z"/></svg>')}</button>
      </form>
      <p class="conv-err" data-chat-err role="alert" hidden></p>
    </section>`
    : html`<section class="conv conv-placeholder"><div class="conv-empty">${ico3d.chat}<b>Выберите диалог</b><span>Слева — переписки по каждому заказу. Новые сообщения отмечены счётчиком.</span></div></section>`;
  const details = o ? html`<section class="msg-details" id="order-details" aria-label="Детали заказа">
      <h2 class="msg-details-h">Детали заказа</h2>
      ${notice ? html`<div class="notice notice-ok" role="status" data-autohide>${notice}</div>` : ''}
      ${orderDetails(o, active.help, `/account/messages/${o.id}`, { chatLink: false })}
    </section>` : '';
  return accountShell({
    user, categories, title: 'Сообщения', active: 'messages',
    body: html`<h1 class="visually-hidden">Сообщения</h1><div class="chat glass msg-chat ${o ? 'has-active' : ''}">${list}${conv}</div>${details}${o ? hw.modal : ''}`,
  });
}

// «Стать продавцом» — заявка через поддержку, пока нет кабинета продавца
export function sellPage({ user, categories }) {
  const steps = [['Заявка', 'Расскажите, что продаёте: игры, пополнения, подписки, услуги.'], ['Проверка', 'Мы свяжемся с вами и откроем магазин на RESET.'], ['Продажи', 'Товары появятся в каталоге, деньги — на балансе после выполнения заказа.']];
  return layout({
    title: 'Стать продавцом', user, categories,
    body: html`<div class="wrap sell">
      <div class="acc-glow" aria-hidden="true"></div>
      <div class="sell-card glass">
        <div class="auth-logo">${icoStore}</div>
        <h1>Продавайте на ${config.brand}</h1>
        <p class="muted">Площадка для цифровых товаров: ключи, пополнения, подписки и игровые услуги. Покупатели уже приходят за GTA VI, Steam, PlayStation и другими разделами.</p>
        <ol class="sell-steps">${steps.map(([t, d], i) => html`<li><span>${i + 1}</span><div><b>${t}</b><small>${d}</small></div></li>`)}</ol>
        <a class="acc-btn acc-btn-wide" href="/support?topic=seller">Оставить заявку</a>
      </div>
    </div>`,
  });
}
