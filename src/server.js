import { startFx, fxInfo } from './fx.js';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db, now, newId, seedProducts } from './db.js';
import * as auth from './auth.js';
import * as catalog from './catalog.js';
import * as ds from './digiseller.js';
import * as views from './views.js';
import { createTicket } from './support.js';
import { linkByUniqueCode, handleNotification } from './orders.js';
import { admin } from './admin.js';
import { adminV2 } from './admin/index.js';
import './admin/ops.js';
import './admin/support.js';
import './admin/platform.js';
import './admin/load.js';
import './admin/alerts.js';
import './admin/bugs.js';
import './admin/topics.js';
import { caseChat } from './case-chat.js';
import './admin/ledger.js';
import * as money from './money.js';
import { buyerPayments } from './money-views.js';
import * as AC from './admin/core.js';
import { setting } from './settings.js';
import * as buyer from './buyer.js';
import * as seller from './seller.js';
import * as ADS from './seller-ads.js';
import { sellerRoutes } from './seller-routes.js';
import { ensureDemoMarket } from './seller-demo.js';
import { ensureAdminDemo } from './admin/demo.js';
import { storeCtx } from './settings.js';
import { startScheduler } from './sync.js';
import { formatPrice } from './html.js';
import { limit, clientIp } from './ratelimit.js';
import { saveBug } from './bugs.js';

seedProducts();
money.initFees(); // товары 3%, услуги 10% — до демо-магазинов
catalog.setExtraProducts(seller.allPublicResolved);
ensureDemoMarket(); ensureAdminDemo(); // DEMO: магазины, товары, отзывы и переписка на предпросмотре // товары продавцов — в каталоге, поиске и подкатегориях
try { money.sync(); } catch (e) { console.error('[money]', e.message); }

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

// Счётчик нагрузки для админки («Нагрузка сервера»)
app.use(AC.meter);

// Сброс кэша стилей и скриптов после каждого деплоя: /static/x.css → /static/x.css?v=<запуск>.
// Без этого браузер до суток держит старый admin.css и показывает старую вёрстку.
const ASSET_V = Date.now().toString(36);
app.use((req, res, next) => {
  const send = res.send.bind(res);
  res.send = (body) => send(typeof body === 'string' && body.includes('/static/') ? body.replace(/(\/static\/[\w.-]+\.(?:css|js))(["'])/g, `$1?v=${ASSET_V}$2`) : body);
  next();
});

// ---------- Базовая защита ----------
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self'; script-src 'self'; form-action 'self' https://www.oplata.info https://oplata.info; frame-ancestors 'none'",
  });
  next();
});

const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));

app.use((req, res, next) => {
  req.cookies = cookies(req);
  req.user = auth.getSessionUser(req.cookies[auth.SESSION_COOKIE]);
  // Предпросмотр: база стёрлась при обновлении — входим снова по подписанной cookie «запомнить меня»
  if (!req.user && req.cookies[auth.REMEMBER_COOKIE]) {
    const u = auth.userFromRemember(req.cookies[auth.REMEMBER_COOKIE]);
    if (u) {
      const token = auth.createSession(u.id, req.headers['user-agent']);
      setSessionCookie(res, token);
      buyer.seedDemoOrders(u.id);
      req.user = auth.getSessionUser(token);
    } else res.clearCookie(auth.REMEMBER_COOKIE, { path: '/' });
  }
  // Вошёл раньше, чем появилась «запомнить меня» — выдаём её сейчас, чтобы не выкидывало после обновления сайта
  if (req.user && !req.cookies[auth.REMEMBER_COOKIE] && req.method === 'GET') setRememberCookie(res, req.user.email);
  if (req.user) { req.user.isAdmin = AC.isAdminEmail(req.user.email); AC.trackLogin(req); }
  if (req.user) { req.user.favs = buyer.favoriteSlugs(req.user.id); req.user.counts = buyer.counts(req.user.id); req.user.store = seller.storeOf(req.user.id); }
  req.cats = catalog.listCategories().map((c) => ({ ...c, subs: catalog.subcategories(c.id) })); // подкатегории — в меню «Каталог»
  next();
});

// Блокировка по IP (12.22): заблокированный IP видит только страницу-объяснение. Команду не блокируем
app.use((req, res, next) => {
  if (req.user?.isAdmin || req.path.startsWith('/static') || !AC.ipBlocked(clientIp(req))) return next();
  res.status(403).send(String(views.messagePage({ user: null, categories: req.cats, title: 'Доступ ограничен', text: 'Доступ с этого адреса ограничен. Если это ошибка, напишите в поддержку.' })));
});

// Пункты кабинетов, выключенные в админке («Настройки → Кабинеты»): адрес ведёт на главную кабинета
const CAB_OFF = [['/seller/chats', 'cab_seller_chats', '/seller'], ['/seller/ads', 'cab_seller_ads', '/seller'], ['/seller/finance', 'cab_seller_finance', '/seller'],
  ['/account/messages', 'cab_buyer_messages', '/account/purchases'], ['/account/favorites', 'cab_buyer_favorites', '/account/purchases']];
app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  const off = CAB_OFF.find(([p, k]) => (req.path === p || req.path.startsWith(`${p}/`)) && !setting(k));
  return off ? res.redirect(off[2]) : next();
});

// Техработы (12.24): сайт закрыт для всех, кроме команды. Вход и админка работают.
app.use((req, res, next) => {
  if (!setting('maintenance_enabled') || req.user?.isAdmin) return next();
  if (/^\/(static|admin|login|logout|api\/auth|u\/|healthz)/.test(req.path)) return next();
  res.status(503).set('Retry-After', '600').send(String(views.messagePage({ user: req.user, categories: req.cats, title: 'Технические работы', text: String(setting('maintenance_text') || 'Скоро вернёмся.') })));
});

// CSRF: POST-запросы принимаются только со своего origin (кроме серверного уведомления Digiseller)
const ownOrigin = new URL(config.baseUrl).origin;
app.use((req, res, next) => {
  if (req.method !== 'POST' || req.path.startsWith('/api/digiseller/')) return next();
  const origin = req.headers.origin || (req.headers.referer ? new URL(req.headers.referer).origin : null);
  if (origin && origin !== ownOrigin && !(origin.startsWith('http://localhost') && !config.isProd)) {
    return res.status(403).json({ error: 'bad_origin' });
  }
  next();
});

// Служебная проверка: работает ли «запомнить меня» (без личных данных)
app.get('/healthz', (req, res) => res.json({ ok: true, remember: auth.rememberEnabled(), fx: fxInfo() }));

app.use('/static', express.static(path.join(config.root, 'public'), { maxAge: config.isProd ? '1d' : 0 }));

function setSessionCookie(res, token) {
  res.cookie(auth.SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.baseUrl.startsWith('https://'), path: '/', maxAge: config.auth.sessionIdleDays * 86_400_000 });
}
const setRememberCookie = (res, email) => {
  const v = auth.makeRemember(email);
  if (v) res.cookie(auth.REMEMBER_COOKIE, v, { httpOnly: true, sameSite: 'lax', secure: config.baseUrl.startsWith('https://'), path: '/', maxAge: auth.rememberMaxAge });
};

// Главная: если баннеры, плитки или главные товары изменены в админке — берём оттуда
const readJson = (file, fallback) => { const ov = AC.content(file.replace(/\.json$/, '')); if (Array.isArray(ov)) return ov; try { return JSON.parse(fs.readFileSync(path.join(config.root, 'config', file), 'utf8')); } catch { return fallback; } };

// ---------- Витрина ----------
app.get('/', async (req, res) => {
  const cat = typeof req.query.cat === 'string' ? catalog.getCategoryBySlug(req.query.cat) : null;
  const sort = ['popular', 'price_asc', 'price_desc'].includes(req.query.sort) ? req.query.sort : 'popular';
  let featured = cat ? (await catalog.categoryProducts(cat, { sort })).list.slice(0, 18) : await catalog.featured(18);
  if (!cat && sort !== 'popular') featured = [...featured].sort((a, b) => ((a.live?.price ?? 1e9) - (b.live?.price ?? 1e9)) * (sort === 'price_asc' ? 1 : -1));
  const spot = await catalog.spotlight(readJson('spotlight.json', []), setting('public_home_topup') === false ? 5 : 3);
  // Разбор 13: «Главные товары» выключены — первые места «Чаще покупают» получают товары с самыми большими ставками
  if (!cat && sort === 'popular' && setting('public_home_spot') === false) {
    const ads = ADS.promotedHome(3).map((id) => db.prepare('SELECT slug FROM store_products WHERE id = ?').get(id)?.slug)
      .map((slug) => slug && seller.publicProduct(slug)).filter((sp) => sp && sp.status === 'active').map((sp) => seller.asResolved(sp));
    const top = new Set(ads.map((p) => p.row.slug));
    featured = [...ads, ...featured.filter((p) => !top.has(p.row.slug))].slice(0, 18);
  }
  res.send(String(views.homePage({ user: req.user, categories: req.cats, featured, spot, demo: catalog.isDemoStorefront(), catFilter: cat?.slug || '', sort,
    feedMore: (await feedList(cat)).length > featured.length, banners: readJson('banners.json', []).slice(0, 6),
    tiles: readJson('tiles.json', []), topup: readJson('topup.json', []).filter((t) => !t.hidden) })));
});

// «Чаще покупают» — лента с догрузкой при прокрутке (решение Arthur 01.12: вместо отзывов и вопросов внизу главной)
const FEED_PAGE = 18;
async function feedList(cat) {
  if (cat) return (await catalog.categoryProducts(cat)).list;
  const top = await catalog.featured(FEED_PAGE);
  const seen = new Set(top.map((p) => p.row.slug));
  return [...top, ...(await catalog.categoryProducts(null)).list.filter((p) => !seen.has(p.row.slug))];
}
app.get('/api/feed', async (req, res) => {
  const cat = typeof req.query.cat === 'string' && req.query.cat ? catalog.getCategoryBySlug(req.query.cat) : null;
  const offset = Math.max(0, Math.min(10_000, Number(req.query.offset) || 0));
  const list = await feedList(cat);
  const page = list.slice(offset, offset + FEED_PAGE);
  res.set('Cache-Control', 'no-store').json({ html: page.map((p) => String(views.productCard(p))).join(''), next: offset + page.length < list.length ? offset + page.length : null });
});

app.get('/demo/tile/:key.svg', (req, res) => {
  const svg = config.demo ? views.demoTile(req.params.key) : null;
  if (!svg) return res.status(404).end();
  res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
});

app.get('/favorites', async (req, res) => {
  if (req.user) return res.redirect('/account/favorites');
  // Избранное гостя хранится в браузере, а смотреть его — после входа (перенесётся в аккаунт)
  if (!req.query.s) return res.send(String(views.authGatePage({ user: null, next: '/account/favorites', categories: req.cats })));
  const slugs = typeof req.query.s === 'string' ? req.query.s.split(',').filter((x) => /^[a-z0-9-]{1,64}$/.test(x)).slice(0, 60) : null;
  const all = slugs ? (await catalog.categoryProducts(null, { withOut: true })).list.filter((p) => slugs.includes(p.row.slug)) : [];
  res.send(String(views.favoritesPage({ user: req.user, categories: req.cats, list: all, loaded: Boolean(slugs) })));
});

const notFound = (req, res, title = 'Страница не найдена', text = 'Такой страницы нет. Посмотрите товары на главной.') =>
  res.status(404).send(String(views.messagePage({ user: req.user, categories: req.cats, title, text })));

// Каталог: все разделы плитками и все товары
app.get('/catalog', async (req, res) => {
  const sort = catalog.SORTS[req.query.sort] ? req.query.sort : 'popular';
  const { list } = await catalog.categoryProducts(null, { sort });
  res.send(String(views.catalogPage({ user: req.user, categories: req.cats, list, sort })));
});
// Лидер-блок (до 3 товаров по адресам) и подписи для строк «Все предложения»
const pickLeaders = (cat, all) => String(cat?.leaders || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 3)
  .map((slug) => all.find((p) => p.row.slug === slug)).filter(Boolean);
const statCache = () => { const m = new Map(); return (p) => (p.store?.id ? (m.has(p.store.id) ? m.get(p.store.id) : (m.set(p.store.id, seller.storeStats(p.store.id)), m.get(p.store.id))) : null); };

app.get('/c/:slug', async (req, res) => {
  const cat = catalog.getCategoryBySlug(req.params.slug);
  if (!cat || cat.visibility !== 'visible') return notFound(req, res, 'Раздел не найден');
  const filters = {};
  for (const [k, v] of Object.entries(req.query)) if (k.startsWith('f_') && typeof v === 'string' && v.length < 100) filters[k.slice(2)] = v;
  const sort = catalog.SORTS[req.query.sort] ? req.query.sort : 'popular';
  const pick = typeof req.query.pick === 'string' ? req.query.pick.slice(0, 60) : '';
  // Страница игры: сама игра или её тип товара (подкатегория)
  const parentCat = cat.parent_id ? catalog.getCategoryById(cat.parent_id) : null;
  const game = cat.layout === 'game' ? cat : parentCat?.layout === 'game' ? parentCat : null;
  if (game) {
    // разбор 10: платформы — кнопками, только если игра продаётся на нескольких платформах
    const gameAll = (await catalog.categoryProducts(game)).list;
    const platforms = [...new Set(gameAll.map((p) => p.row.attrs?.['Платформа']).filter(Boolean))].sort();
    const platform = platforms.length > 1 && platforms.includes(req.query.platform) ? req.query.platform : '';
    const onPlat = (p) => !platform || p.row.attrs?.['Платформа'] === platform;
    const list = (await catalog.categoryProducts(cat, { sort })).list.filter(onPlat);
    const gsubs = catalog.subcategories(game.id);
    const names = new Map(gsubs.map((c) => [c.id, c.name]));
    const kindOf = (p) => names.get(p.row.category_id) || p.row.kind || '';
    const statOf = statCache();
    // Лидер-блок свой у игры, у каждого типа товара и платформы: оплаченное продвижение → лидер из админки → самый продаваемый
    const popular = [...list].sort((a, b) => (b.sales ?? -1) - (a.sales ?? -1));
    // Разбор 13: одно место. Среди рекламы текущего типа — случайно по весу ставок; без рекламы — лидер админки, потом самый продаваемый
    const slugOf = (id) => db.prepare('SELECT slug FROM store_products WHERE id = ?').get(id)?.slug;
    const inList = new Set(list.map((p) => p.row.slug));
    const adId = ADS.leaderPick(cat.id, (id) => inList.has(slugOf(id)));
    const order = [adId && list.find((p) => p.row.slug === slugOf(adId)), ...pickLeaders(cat, list), ...popular].filter(Boolean);
    const top = order.slice(0, 1);
    return res.send(String(views.gamePage({ user: req.user, categories: req.cats, game, cat, subs: gsubs, list, best: top[0] || null, side: top.slice(1), sort, statOf, kindOf, platforms, platform })));
  }
  const { list, facets } = await catalog.categoryProducts(cat, { attrs: filters, sort, q: pick });
  // Продвижение: оплаченные товары продавцов — первыми, без метки (ТЗ 9.5.7, решение Arthur 30.11)
  if (!Object.keys(filters).length && !pick) {
    const ads = ADS.promoted(cat.id).map((id) => db.prepare('SELECT slug FROM store_products WHERE id = ?').get(id)?.slug)
      .map((slug) => slug && seller.publicProduct(slug)).filter((sp) => sp && sp.status === 'active')
      .map((sp) => { const p = seller.asResolved(sp); p.ad = true; return p; });
    const adSlugs = new Set(ads.map((p) => p.row.slug));
    for (let i = list.length - 1; i >= 0; i--) if (adSlugs.has(list[i].row.slug)) list.splice(i, 1);
    list.unshift(...ads);
  }
  // разбор 10: «Быстрый выбор» убран — он собирал несуществующие сочетания (игра на ПК с платформой Xbox)
  const all = Object.keys(filters).length || pick ? (await catalog.categoryProducts(cat)).list : list;
  const pickAll = pick ? (await catalog.categoryProducts(cat, { attrs: filters, sort })).list : list;
  const parent = cat.parent_id ? catalog.getCategoryById(cat.parent_id) : null;
  const subs = catalog.subcategories(parent ? parent.id : cat.id);
  // Плитки раздела: свои подкатегории и категории, которые показаны «ещё и здесь» (одна игра — в нескольких разделах)
  const tiles = parent ? [] : [...subs, ...db.prepare("SELECT * FROM categories WHERE visibility = 'visible' AND also_in IS NOT NULL").all().filter((c) => c.id !== cat.id && c.also_in.split('\n').includes(cat.slug))];
  const leaders = pickLeaders(cat, all);
  res.send(String(views.categoryPage({ user: req.user, categories: req.cats, cat, list, facets, filters, sort, subs, parent, pick, all: pickAll, tiles, leaders, demo: catalog.isDemoStorefront() })));
});

// Поиск (разбор 8, решение Arthur): ведёт только в раздел или узкую подкатегорию, не на конкретный товар —
// покупатель выбирает среди всех продавцов раздела. Один подходящий раздел — сразу открываем его.
async function searchCats(q, cats) {
  const low = q.toLowerCase().trim(); if (low.length < 2) return [];
  const flat = cats.flatMap((c) => [{ ...c, parent: null }, ...(c.subs || []).map((x) => ({ ...x, parent: c }))]);
  const byId = new Map(flat.map((c) => [c.id, c]));
  const hits = new Map();
  for (const p of await catalog.search(q)) { const c = byId.get(p.row.category_id); if (c) hits.set(c.id, (hits.get(c.id) || 0) + 1); }
  const named = flat.filter((c) => `${c.name} ${c.aliases || ''}`.toLowerCase().includes(low));
  const out = new Map();
  for (const c of named) out.set(c.id, { ...c, count: hits.get(c.id) || 0, named: true });
  [...hits.entries()].sort((a, b) => b[1] - a[1]).forEach(([id, n]) => { if (!out.has(id)) out.set(id, { ...byId.get(id), count: n }); });
  // раздел-родитель и его подкатегория совпали по названию — оставляем узкую подкатегорию, если она одна
  const list = [...out.values()];
  const subsHit = list.filter((c) => c.parent);
  return subsHit.length === 1 && list.every((c) => c === subsHit[0] || c.id === subsHit[0].parent.id) ? subsHit : list;
}
app.get('/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
  let cats = await searchCats(q, req.cats); let fixed = null;
  if (!cats.length && q.trim().length >= 3) { fixed = await fixQuery(q.trim(), req.cats); if (fixed) cats = await searchCats(fixed, req.cats); }
  if (cats.length === 1 && req.query.all !== '1') return res.redirect(302, `/c/${cats[0].slug}`);
  // разбор 9: несколько разделов («Steam») → общая страница со всеми товарами и кнопками-подкатегориями
  const sort = catalog.SORTS[req.query.sort] ? req.query.sort : 'popular';
  const seen = new Set(); const list = []; const names = new Map();
  for (const c of cats) for (const p of (await catalog.categoryProducts(c, { sort })).list) {
    if (!names.has(p.row.category_id)) names.set(p.row.category_id, c.id === p.row.category_id ? c.name : (req.cats.flatMap((x) => [x, ...(x.subs || [])]).find((x) => x.id === p.row.category_id)?.name || c.name));
    if (!seen.has(p.row.slug)) { seen.add(p.row.slug); list.push(p); }
  }
  if (sort === 'popular' || sort === 'sales') list.sort((a, b) => (b.sales || 0) - (a.sales || 0));
  const statOf = statCache();
  res.send(String(views.searchPage({ user: req.user, categories: req.cats, q, cats, fixed, list, sort, statOf, kindOf: (p) => names.get(p.row.category_id) || '' })));
});

// Опечатки в поиске («clayde» → «claude»): ищем ближайшее слово из названий разделов и товаров (расстояние Левенштейна)
const lev = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return d[b.length]; };
async function fixQuery(q, cats) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const dict = new Set();
  for (const c of cats) `${c.name} ${c.aliases || ''}`.toLowerCase().split(/[\s,]+/).forEach((w) => w.length > 2 && dict.add(w));
  for (const p of (await catalog.categoryProducts(null)).list) p.title.toLowerCase().split(/[^\p{L}\p{N}+]+/u).forEach((w) => w.length > 2 && dict.add(w));
  let changed = false;
  const out = words.map((w) => {
    if (w.length < 3 || dict.has(w)) return w;
    let best = null; let bd = w.length >= 6 ? 2 : 1;
    for (const d of dict) { if (Math.abs(d.length - w.length) > bd) continue; const x = lev(w, d); if (x <= bd && (!best || x < bd)) { best = d; bd = x; } }
    if (best) { changed = true; return best; } return w;
  });
  return changed ? out.join(' ') : null;
}

// Подсказки для поиска в шапке: категории и товары по текущему каталогу
app.get('/api/suggest', async (req, res) => {
  let q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.json({ categories: [], products: [] });
  let cats = await searchCats(q, req.cats); let fixed = null;
  if (!cats.length) { fixed = await fixQuery(q, req.cats); if (fixed) cats = await searchCats(fixed, req.cats); }
  const categories = cats.slice(0, 6).map((c) => ({ name: c.name, slug: c.slug, theme: c.theme || c.parent?.theme, parent: c.parent?.name || null, count: c.count }));
  res.set('Cache-Control', 'no-store').json({ categories, products: [], fixed });
});

app.get('/demo/cover/:n.svg', (req, res) => {
  const n = Number(req.params.n);
  if (!config.demo || !(n >= 1 && n <= 8)) return res.status(404).end();
  res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(views.demoCover(n));
});

// демо (разбор 8): у товара продавца меньше 20 отзывов — добавляем демо-отзывы, чтобы страница выглядела рабочей
const withDemoReviews = (list, slug, kind) => (config.demo && list.length < 20 ? [...list, ...catalog.demoReviews(slug, kind, list.length)] : list);
app.get('/p/:slug', async (req, res) => {
  const found = catalog.getRowBySlug(req.params.slug);
  if (found.redirectTo) return res.redirect(301, `/p/${found.redirectTo}`);
  if (!found.row) {
    // товар продавца (кабинет продавца) — та же страница товара
    const sp = seller.publicProduct(req.params.slug);
    if (!sp || (sp.status !== 'active' && sp.store.owner_user_id !== req.user?.id)) return notFound(req, res, 'Товар не найден');
    if (sp.status === 'active' && sp.store.owner_user_id !== req.user?.id) seller.trackView(sp.id);
    const p = seller.asResolved(sp);
    if (p.state === 'hidden') p.state = 'unavailable'; // владелец видит свой черновик
    p.storeStats = seller.storeStats(sp.store_id);
    const cat = sp.category_id ? catalog.getCategoryById(sp.category_id) : null;
    if (cat?.parent_id) cat.parent = catalog.getCategoryById(cat.parent_id);
    return res.send(String(views.productPage({ p, cat, categories: req.cats, reviews: withDemoReviews(seller.productReviews(sp.id, 300), sp.slug, sp.type === 'manual' ? 'Активация' : 'Ключ'), user: req.user, preview: req.query.preview === '1' && sp.store.owner_user_id === req.user?.id ? sp.id : null })));
  }
  const p = await catalog.resolveProduct(found.row);
  if (p.state === 'hidden') return notFound(req, res, 'Товар недоступен', 'Этот товар сейчас скрыт владельцем магазина.');
  const cat = found.row.category_id ? catalog.getCategoryById(found.row.category_id) : null;
  if (cat?.parent_id) cat.parent = catalog.getCategoryById(cat.parent_id);
  res.send(String(views.productPage({ p, cat, categories: req.cats, reviews: found.demo ? catalog.demoReviews(found.row.slug, found.row.kind) : catalog.productReviews(found.row.id), user: req.user })));
});

// ---------- Переход к оплате (S.4.2) ----------
app.post('/api/checkout', limit('checkout', 60_000, 20), express.json({ limit: '20kb' }), async (req, res) => {
  const { slug, options = {}, shownPrice, idempotencyKey } = req.body || {};
  if (typeof slug !== 'string' || typeof idempotencyKey !== 'string' || idempotencyKey.length < 16 || idempotencyKey.length > 100 || typeof options !== 'object') {
    return res.status(400).json({ status: 'error', code: 'bad_request' });
  }
  if (!catalog.getRowBySlug(slug).row && seller.publicProduct(slug)) return res.json(seller.checkout(req.user, slug, options, shownPrice));
  // DEMO: без Digiseller покупка сразу создаёт оплаченный заказ (убрать перед запуском)
  if (config.demo || slug.startsWith('demo-')) return res.json(buyer.demoCheckout(req.user, slug, options, shownPrice) || { status: 'error', message: 'Покупка временно недоступна.' });

  // Повторный запрос с тем же ключом не создаёт новую подготовку оплаты
  const prev = db.prepare('SELECT * FROM checkout_attempts WHERE idempotency_key = ?').get(idempotencyKey);
  if (prev?.status === 'ready') return res.json({ status: 'redirect', payUrl: prev.pay_url });

  const found = catalog.getRowBySlug(slug);
  if (!found.row) return res.status(404).json({ status: 'error', code: 'not_found' });
  // Старая вкладка не обходит проверку: всегда свежие данные из источника
  const p = await catalog.resolveProduct(found.row, { fresh: true });
  if (p.state === 'hidden') return res.json({ status: 'hidden', message: 'Товар скрыт владельцем.' });
  if (p.state === 'error') return res.json({ status: 'error', code: 'price_unavailable', message: 'Не удалось проверить актуальную цену и наличие. Попробуйте позже.' });
  if (p.state === 'unavailable') return res.json({ status: 'unavailable', message: 'Товар закончился или временно недоступен.' });

  const chosen = Object.fromEntries(Object.entries(options).map(([k, v]) => [String(k), Array.isArray(v) ? v.map(String) : String(v)]));
  const errors = ds.validateOptions(p.live, chosen);
  if (Object.keys(errors).length) return res.json({ status: 'invalid', errors });

  const price = ds.computePrice(p.live, chosen);
  if (typeof shownPrice !== 'number' || Math.abs(price - shownPrice) > 0.009) {
    return res.json({ status: 'price_changed', price, currency: p.live.currency, formatted: formatPrice(price, p.live.currency),
      message: `Цена изменилась: теперь ${formatPrice(price, p.live.currency)}. Подтвердите, чтобы продолжить.` });
  }

  const attemptId = prev?.id || newId('chk');
  const save = (status, extra = {}) => db.prepare(`INSERT INTO checkout_attempts (id, idempotency_key, product_id, user_id, options, price, currency, id_po, pay_url, status, error, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(idempotency_key) DO UPDATE SET status=excluded.status, id_po=excluded.id_po, pay_url=excluded.pay_url, error=excluded.error, price=excluded.price`)
    .run(attemptId, idempotencyKey, found.row.id, req.user?.id ?? null, JSON.stringify(chosen), price, p.live.currency,
      extra.idPo ?? null, extra.payUrl ?? null, status, extra.error ?? null, now());
  try {
    const { idPo, payUrl } = await ds.preparePayment(p.live, chosen, req.ip);
    save('ready', { idPo, payUrl });
    res.json({ status: 'redirect', payUrl });
  } catch (e) {
    save('prepare_failed', { error: e.message });
    res.json({ status: 'error', code: 'payment_prepare_failed', message: 'Не удалось подготовить оплату. Выбранные параметры сохранены — попробуйте ещё раз.' });
  }
});

app.get('/order/return', (req, res) => res.send(String(views.returnPage({ user: req.user, categories: req.cats }))));

// Уведомление Digiseller о продаже (настроить URL в кабинете продавца). Данные перепроверяются через API.
const notify = async (req, res) => {
  try {
    const r = await handleNotification({ ...req.query, ...(req.body || {}) });
    res.status(r.ok ? 200 : 400).send(r.ok ? 'OK' : r.error);
  } catch (e) {
    console.error('[notify]', e.message);
    res.status(503).send('retry'); // Digiseller повторит; дубля не будет (уникальная пара source+external_id)
  }
};
app.get('/api/digiseller/notify', notify);
app.post('/api/digiseller/notify', express.urlencoded({ extended: false }), express.json(), notify);

// ---------- Вход (S.3) ----------
const safeNext = (v, d = '/account') => (typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v.slice(0, 300) : d);
// Отдельной страницы входа больше нет: вход — в модалке (2.4). Старый адрес открывает ту же модалку.
app.get('/login', (req, res) => {
  const next = safeNext(req.query.next);
  if (req.user) return res.redirect(next);
  res.send(String(views.authGatePage({ user: null, next, categories: req.cats })));
});

// Разбор 10: «Сообщить об ошибке» — из любого кабинета и с сайта (заявки смотрит админка)
app.post('/api/bug', limit('bug', 10 * 60_000, 10), express.json({ limit: '12mb' }), (req, res) => res.json(saveBug(req.user, req.body || {}, req.get('user-agent'))));

app.post('/api/auth/request', limit('auth-req', 10 * 60_000, 10), express.json({ limit: '2kb' }), async (req, res) => {
  res.json(await auth.requestCode(req.body?.email));
});

app.post('/api/auth/verify', limit('auth-verify', 10 * 60_000, 30), express.json({ limit: '2kb' }), (req, res) => {
  const r = auth.verifyCode(req.body?.email, req.body?.code);
  if (!r.ok) return res.json(r);
  setSessionCookie(res, auth.createSession(r.user.id, req.headers['user-agent']));
  setRememberCookie(res, r.user.email);
  buyer.seedDemoOrders(r.user.id);
  buyer.seedDemoMessages(r.user.id);
  // 2.12.1: гостевое избранное переносится в аккаунт без дублей
  if (Array.isArray(req.body?.favorites)) buyer.mergeFavorites(r.user.id, req.body.favorites);
  res.json({ ok: true });
});

app.post('/logout', (req, res) => {
  auth.revokeSession(req.cookies[auth.SESSION_COOKIE]);
  res.clearCookie(auth.SESSION_COOKIE, { path: '/' }); res.clearCookie(auth.REMEMBER_COOKIE, { path: '/' });
  res.redirect('/');
});

// ---------- Аккаунт ----------
const linkMessages = {
  bad_format: 'Код выглядит неверно. Проверьте и введите ещё раз.',
  not_found: 'Покупка с таким кодом не найдена.',
  foreign_product: `Этот код относится к товару не из магазина ${config.brand}.`,
  linked_elsewhere: 'Эта покупка уже привязана к другому аккаунту. Если это ошибка — напишите в поддержку.',
  unavailable: 'Не удалось проверить код: Digiseller временно недоступен. Попробуйте позже.',
};

// Страницы кабинета: гостю контент не показываем — открывается модалка входа (2.4.1)
const buyerOnly = (req, res, next) => {
  if (req.user) return next();
  res.status(401).send(String(views.authGatePage({ user: null, next: req.originalUrl, categories: req.cats })));
};
const str = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');

app.get('/account', buyerOnly, (req, res) => res.redirect('/account/purchases'));

app.get('/account/purchases', buyerOnly, (req, res) => {
  buyer.seedDemoOrders(req.user.id);
  // Без фильтров по статусу и дате (решение Arthur 30.11): поиск, магазин, сортировка
  const filters = { q: str(req.query.q), status: '', sort: str(req.query.sort, 20) || 'new', from: '', to: '', store: str(req.query.store, 80) };
  const f = req.query.linked ? { ok: true, text: 'Покупка привязана к аккаунту.' }
    : req.query.error ? { ok: false, text: linkMessages[req.query.error] || 'Ошибка.' } : null;
  res.send(String(views.purchasesPage({ user: req.user, categories: req.cats, list: buyer.purchases(req.user.id, filters),
    awaiting: buyer.awaitingReview(req.user.id), stores: buyer.purchaseStores(req.user.id), filters, flash: f, total: req.user.counts.purchases, digi: !config.demo })));
});

// разбор 27: короткое уведомление после спора — без «ответа на почту», поддержка отвечает в окне на странице
const disputeNotice = (k) => ({ dispute: 'Спор открыт. Поддержка ответит в окне «Поддержка по спору»', refund: 'Запрос на возврат отправлен. Поддержка ответит в окне «Поддержка по спору»', closed: 'Спор закрыт.' }[k] || '');
app.get('/account/orders/:id', buyerOnly, (req, res) => {
  const r = buyer.orderFor(req.user.id, req.params.id);
  if (r.error === 404) return notFound(req, res, 'Заказ не найден', 'Такого заказа нет. Все ваши заказы — в разделе «Покупки».');
  if (r.error === 403) return res.status(403).send(String(views.messagePage({ user: req.user, categories: req.cats, title: 'Нет доступа', text: 'Этот заказ оформлен с другого аккаунта.' })));
  const notice = disputeNotice(req.query.dispute);
  r.order.unread = buyer.orderUnread(r.order.id);
  res.send(String(views.orderPage({ user: req.user, categories: req.cats, o: r.order, reviewed: req.query.reviewed === '1', help: buyer.helpActions(r.order), notice })));
  seller.caseRead(r.order.id, 'buyer');
});

// 2.10.4: Повторить покупку
app.get('/account/orders/:id/repeat', buyerOnly, async (req, res) => {
  const r = await buyer.repeatInfo(req.user.id, req.params.id, seller);
  if (r.error === 404) return notFound(req, res, 'Заказ не найден');
  if (r.error === 403) return res.status(403).send(String(views.messagePage({ user: req.user, categories: req.cats, title: 'Нет доступа', text: 'Этот заказ оформлен с другого аккаунта.' })));
  // Разбор 28: «Купить снова» сразу открывает страницу товара с параметрами прошлого заказа
  if (r.ok && r.slug) { const o = r.options && Object.keys(r.options).length ? `?rep=${encodeURIComponent(JSON.stringify(r.options))}` : ''; return res.redirect(`/p/${encodeURIComponent(r.slug)}${o}`); }
  res.send(String(views.repeatPage({ user: req.user, categories: req.cats, r })));
});

// 2.11.5: спор / запрос возврата — создаёт обращение в поддержку и замораживает деньги
// Адреса, куда отправляются формы, при прямом заходе/обновлении/после входа ведут на страницу заказа (а не «Cannot GET»)
app.get(['/account/orders/:id/dispute', '/account/orders/:id/review'], (req, res) => res.redirect(`/account/orders/${encodeURIComponent(req.params.id)}`));
app.get(['/account/settings/:any', '/account/sessions/:any', '/account/delete', '/logout-all'], (req, res) => res.redirect('/account/settings'));

app.post('/account/orders/:id/dispute', buyerOnly, limit('dispute', 60 * 60_000, 10, 'user'), express.urlencoded({ extended: false, limit: '10kb' }), async (req, res) => {
  const kind = req.body.kind === 'refund' ? 'refund' : 'dispute';
  const r = buyer.openDispute(req.user.id, req.params.id, { kind, reason: req.body.reason, text: req.body.text });
  const back = `/account/orders/${encodeURIComponent(req.params.id)}`;
  if (!r.ok) return res.redirect(back);
  seller.onDispute(r.order.id);
  try {
    const t = await createTicket({ userId: req.user.id, email: req.user.email, orderId: r.order.id, message: r.text });
    if (t.id) buyer.setDisputeTicket(r.order.id, t.id);
  } catch { /* обращение сохранено в базе, доставка повторится из админки */ }
  res.redirect(`/account/messages/${encodeURIComponent(req.params.id)}?dispute=${kind}#order-details`); // разбор 27: в сообщения, к деталям заказа под чатом
});
// разбор 20: покупатель сам закрывает спор, если вопрос решили до поддержки
app.post('/account/orders/:id/dispute/close', buyerOnly, express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
  const r = buyer.closeDisputeByBuyer(req.user.id, req.params.id);
  const sid = r.ok ? db.prepare('SELECT store_id FROM orders WHERE id = ?').get(req.params.id)?.store_id : null;
  if (sid) { try { seller.event(sid, 'dispute', 'Покупатель закрыл спор', 'Вопрос решён, деньги придут на баланс в обычный срок', req.params.id); } catch {} }
  res.redirect(`/account/messages/${encodeURIComponent(req.params.id)}${r.ok ? '?dispute=closed' : ''}#order-details`);
});

app.post('/account/orders/:id/review/delete', buyerOnly, (req, res) => {
  const r = buyer.deleteReview(req.user.id, req.params.id);
  if (req.get('x-requested-with') === 'fetch') return res.status(r.ok ? 200 : 400).json(r);
  res.redirect(`/account/orders/${encodeURIComponent(req.params.id)}`);
});
app.post('/account/orders/:id/review', buyerOnly, express.urlencoded({ extended: false, limit: '10kb' }), (req, res) => {
  const r = buyer.leaveReview(req.user.id, req.params.id, req.body.rating, req.body.text);
  if (r.ok && !r.edited) seller.onReview(req.params.id);
  const back = safeNext(req.body.back, `/account/orders/${encodeURIComponent(req.params.id)}`);
  res.redirect(r.ok ? `${back}${back.includes('?') ? '&' : '?'}reviewed=1` : back);
});

app.get('/account/payments', buyerOnly, (req, res) => res.send(String(views.accountPaymentsPage({ user: req.user, categories: req.cats, body: buyerPayments(req.user) }))));
app.get('/account/favorites', buyerOnly, async (req, res) => {
  const slugs = req.user.favs;
  const all = slugs.length ? (await catalog.categoryProducts(null, { withOut: true })).list : [];
  const list = slugs.map((s) => all.find((p) => p.row.slug === s)).filter(Boolean);
  res.send(String(views.accountFavoritesPage({ user: req.user, categories: req.cats, list })));
});

app.get('/account/settings', buyerOnly, (req, res) => {
  res.send(String(views.settingsPage({ user: req.user, categories: req.cats, profile: buyer.getProfile(req.user.id),
    sessions: auth.listSessions(req.user.id), saved: str(req.query.saved, 20), error: str(req.query.error, 200), blockers: buyer.deletionBlockers(req.user.id) })));
});

app.post('/account/settings/profile', buyerOnly, express.urlencoded({ extended: false, limit: '10kb' }), (req, res) => {
  const r = buyer.updateProfile(req.user.id, req.body);
  res.redirect(r.ok ? '/account/settings?saved=profile' : `/account/settings?error=${encodeURIComponent(r.error)}`);
});

app.post('/account/settings/avatar', buyerOnly, express.json({ limit: '600kb' }), (req, res) => {
  res.json(buyer.setAvatar(req.user.id, req.body?.remove ? null : req.body?.image));
});

app.post('/account/delete', buyerOnly, express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
  const r = buyer.deleteAccount(req.user.id, { confirm: req.body.confirm });
  if (!r.ok) return res.redirect(`/account/settings?error=${encodeURIComponent(r.error)}#delete`);
  res.clearCookie(auth.SESSION_COOKIE, { path: '/' }); res.clearCookie(auth.REMEMBER_COOKIE, { path: '/' });
  res.send(String(views.messagePage({ user: null, categories: req.cats, title: 'Аккаунт удалён', text: 'Личные данные стёрты, все входы завершены. Спасибо, что были с нами.' })));
});

app.post('/account/settings/notifications', buyerOnly, express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
  buyer.updateNotifications(req.user.id, req.body);
  if (req.get('x-requested-with') === 'fetch') return res.json({ ok: true });
  res.redirect('/account/settings?saved=notify#notify');
});

app.post('/account/sessions/revoke', buyerOnly, express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
  auth.revokeSessionById(req.user.id, req.body.sid);
  res.redirect('/account/settings?saved=sessions#security');
});

app.post('/account/sessions/revoke-others', buyerOnly, (req, res) => {
  auth.revokeAllSessions(req.user.id, req.user.sid);
  res.redirect('/account/settings?saved=sessions#security');
});

app.post('/logout-all', buyerOnly, (req, res) => {
  auth.revokeAllSessions(req.user.id);
  res.clearCookie(auth.SESSION_COOKIE, { path: '/' }); res.clearCookie(auth.REMEMBER_COOKIE, { path: '/' });
  res.redirect('/');
});

// Сообщения (2.11.3): все переписки по заказам в одном месте, как в мессенджере
app.get('/account/messages', buyerOnly, (req, res) => {
  buyer.seedDemoOrders(req.user.id);
  buyer.seedDemoMessages(req.user.id);
  res.send(String(views.messagesPage({ user: req.user, categories: req.cats, dialogs: buyer.dialogs(req.user.id) })));
});
app.get('/account/messages/:id', buyerOnly, (req, res) => {
  const t = buyer.thread(req.user.id, req.params.id);
  if (t.error === 404) return notFound(req, res, 'Диалог не найден', 'Такого заказа нет. Все переписки — в разделе «Сообщения».');
  if (t.error === 403) return res.status(403).send(String(views.messagePage({ user: req.user, categories: req.cats, title: 'Нет доступа', text: 'Этот заказ оформлен с другого аккаунта.' })));
  req.user.counts = buyer.counts(req.user.id); // прочитанные уже не считаются
  t.help = buyer.helpActions(t.order);
  if (t.help.dispute) seller.caseRead(t.order.id, 'buyer');
  res.send(String(views.messagesPage({ user: req.user, categories: req.cats, dialogs: buyer.dialogs(req.user.id), active: t, notice: disputeNotice(req.query.dispute) })));
});
app.get('/api/messages/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ ok: false });
  const t = buyer.thread(req.user.id, req.params.id, req.query.after);
  if (t.error) return res.status(t.error).json({ ok: false });
  res.json({ ok: true, messages: t.messages, readUpTo: t.readUpTo, typing: t.typing, unread: buyer.unreadTotal(req.user.id) });
});
app.post('/api/messages/:id', limit('msg', 60_000, 30, 'user'), express.json({ limit: '8mb' }), (req, res) => {
  if (!req.user) return res.status(401).json({ ok: false, error: 'auth' });
  const b = req.body || {};
  const sent = buyer.sendMessage(req.user.id, req.params.id, b.body, { images: b.images, replyTo: b.replyTo, quote: b.quote });
  if (sent.ok) seller.onBuyerMessage(req.params.id);
  res.json(sent);
});

// «Стать продавцом», кабинет продавца, страница магазина, раздел «Продавцы» в админке
app.use(caseChat);
// Разбор 11: в кабинете продавца настройки учитывают ограничения конкретного магазина из админки
app.use((req, res, next) => (req.user?.store?.id && /^\/(seller|api\/seller)/.test(req.path) ? storeCtx.run(req.user.store.id, next) : next()));
app.use(sellerRoutes);

// Избранное (2.12): без перезагрузки страницы
app.post('/api/favorites', express.json({ limit: '4kb' }), (req, res) => {
  if (!req.user) return res.status(401).json({ ok: false, error: 'auth' });
  res.json(buyer.setFavorite(req.user.id, req.body?.slug, Boolean(req.body?.on)));
});
app.post('/api/favorite-stores', express.json({ limit: '2kb' }), (req, res) => {
  if (!req.user) return res.status(401).json({ ok: false, error: 'auth' });
  res.json(buyer.toggleFavStore(req.user.id, req.body?.storeId, Boolean(req.body?.on)));
});
app.post('/api/favorites/merge', express.json({ limit: '8kb' }), (req, res) => {
  if (!req.user) return res.status(401).json({ ok: false, error: 'auth' });
  res.json(buyer.mergeFavorites(req.user.id, req.body?.favorites));
});

app.post('/account/link', express.urlencoded({ extended: false }), async (req, res) => {
  if (!req.user) return res.redirect('/login?next=/account/purchases');
  if (config.demo) return res.redirect('/account/purchases?error=unavailable');
  const r = await linkByUniqueCode(req.user, req.body.code);
  res.redirect(r.ok ? '/account/purchases?linked=1' : `/account/purchases?error=${r.error}`);
});

// ---------- Поддержка (S.6) ----------
app.get('/support', async (req, res) => {
  const products = (await catalog.categoryProducts(null)).list.filter((p) => !p.demo);
  const order = req.user && typeof req.query.order === 'string'
    ? db.prepare('SELECT id FROM orders WHERE id = ? AND user_id = ?').get(req.query.order, req.user.id)?.id : null;
  const form = req.query.topic === 'seller' ? { message: 'Хочу стать продавцом на RESET.\nЧто продаю: \nГде продаю сейчас (ссылки): \n' } : {};
  res.send(String(views.supportPage({ user: req.user, categories: req.cats, products, selected: req.query.product, orderId: order, form })));
});

app.post('/support', limit('support', 60 * 60_000, 10), express.urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
  const products = (await catalog.categoryProducts(null)).list.filter((p) => !p.demo);
  const form = { email: req.user ? req.user.email : auth.normalizeEmail(req.body.email), message: String(req.body.message || '').trim().slice(0, 5000) };
  const selected = String(req.body.product || '');
  if (!auth.isEmail(form.email) || form.message.length < 5) {
    return res.status(400).send(String(views.supportPage({ user: req.user, categories: req.cats, products, selected, result: { ok: false, error: 'validation' }, form })));
  }
  const productId = catalog.getRowBySlug(selected).row?.id ?? null;
  const orderId = req.user && req.body.order
    ? db.prepare('SELECT id FROM orders WHERE id = ? AND user_id = ?').get(String(req.body.order), req.user.id)?.id : null;
  const topic = SUPPORT_TOPICS[req.body.topic];
  const result = await createTicket({ userId: req.user?.id, email: form.email, productId, orderId, message: topic ? `[${topic}] ${form.message}` : form.message });
  res.status(result.ok ? 200 : 502).send(String(views.supportPage({ user: req.user, categories: req.cats, products, selected, result, form })));
});

// Компактный виджет поддержки (круглая кнопка справа внизу): тема, заказ, сообщение
const SUPPORT_TOPICS = { order: 'Заказ', payment: 'Оплата', account: 'Аккаунт и вход', seller: 'Стать продавцом', other: 'Другое' };
app.get('/api/support/orders', (req, res) => {
  if (!req.user) return res.json({ orders: [] });
  res.json({ orders: buyer.purchases(req.user.id).slice(0, 20).map((o) => ({ id: o.id, number: o.number, title: o.title })) });
});
app.post('/api/support', limit('support', 60 * 60_000, 10), express.json({ limit: '20kb' }), async (req, res) => {
  const b = req.body || {};
  const email = req.user ? req.user.email : auth.normalizeEmail(b.email);
  const text = String(b.message || '').trim().slice(0, 5000);
  if (!auth.isEmail(email)) return res.status(400).json({ error: 'email' });
  if (text.length < 5) return res.status(400).json({ error: 'short' });
  const topic = SUPPORT_TOPICS[b.topic] || SUPPORT_TOPICS.other;
  const orderId = req.user && b.order
    ? db.prepare('SELECT id FROM orders WHERE id = ? AND user_id = ?').get(String(b.order), req.user.id)?.id : null;
  const r = await createTicket({ userId: req.user?.id, email, productId: null, orderId, message: `[${topic}] ${text}` });
  res.status(r.ok ? 200 : 502).json(r.ok ? { ok: true, id: r.id, email } : { error: 'send' });
});

// ---------- Публичные документы ----------
const docs = { rules: 'Правила площадки', 'seller-rules': 'Правила для продавцов', offer: 'Публичная оферта', privacy: 'Политика конфиденциальности' };
app.get('/docs/:name', (req, res) => {
  const title = docs[req.params.name];
  if (!title) return res.status(404).send('Не найдено');
  const file = path.join(config.root, 'config', 'pages', `${req.params.name}.html`);
  res.send(String(views.docPage({ user: req.user, categories: req.cats, title, content: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null })));
});

app.use('/admin', adminV2, admin);

app.get('/robots.txt', (req, res) => res.type('text/plain').send(config.demo ? 'User-agent: *\nDisallow: /\n'
  : `User-agent: *\nDisallow: /admin\nDisallow: /account\nDisallow: /api/\nSitemap: ${config.baseUrl}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => {
  const urls = ['/', ...catalog.listCategories().map((c) => `/c/${c.slug}`), ...catalog.listProductRows().filter((r) => r.visibility === 'visible').map((r) => `/p/${r.slug}`)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${config.baseUrl}${u}</loc></url>`).join('')}</urlset>`);
});

// Любой неизвестный адрес — обычная страница «Не найдено» в дизайне сайта
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ ok: false, error: 'not_found' });
  notFound(req, res);
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send('Внутренняя ошибка');
});

startFx();
app.listen(config.port, () => {
  console.log(`${config.brand} shop: ${config.baseUrl} (port ${config.port})${config.demo ? ' — ДЕМО-РЕЖИМ (Digiseller не подключён)' : ''}`);
  startScheduler();
});
