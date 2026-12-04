// DEMO для админки (разбор 11): большая история за 13 месяцев, чтобы графики, фильтры и журналы выглядели как на живой площадке.
// Только при config.demo. Убрать перед запуском: docs/spec/LAUNCH-TODO.md.
import { db, newId, orderNo } from '../db.js';
import { config } from '../config.js';

const H = 3_600_000; const DAY = 24 * H; const MSK = 3 * H;
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

// Магазины-статисты по разделам каталога: имя, раздел, товары [название, цена, категория]
const SHOPS = [
  ['KeyForge', 'cat_games', [['Cyberpunk 2077 — ключ Steam', 1890, 'sub_games_steam'], ['Elden Ring — ключ Steam', 2390, 'sub_games_steam'], ['Baldur’s Gate 3 — ключ Steam', 2590, 'sub_games_steam']]],
  ['PixelKeys', 'cat_games', [['Hogwarts Legacy — ключ Steam', 1490, 'sub_games_steam'], ['Red Dead Redemption 2 — ключ Steam', 1290, 'sub_games_steam']]],
  ['SteamWay', 'cat_topup', [['Пополнение Steam, Россия', 1074, 'sub_topup_steam'], ['Пополнение Steam, Казахстан', 1150, 'sub_topup_steam']]],
  ['FastTopUp', 'cat_topup', [['Пополнение Steam 500 ₽', 540, 'sub_topup_steam'], ['Карта PSN 250 TL (Турция)', 446, 'sub_topup_psn']]],
  ['PSN Market', 'cat_topup', [['Карта PSN 500 TL (Турция)', 870, 'sub_topup_psn'], ['PS Plus Essential 12 мес. (Турция)', 3490, 'sub_topup_psn']]],
  ['NeuroShop', 'sec_ai', [['ChatGPT Plus, 1 месяц', 1990, null], ['Claude Pro, 1 месяц', 2190, null], ['Midjourney Basic, 1 месяц', 990, null]]],
  ['AI Access', 'sec_ai', [['ChatGPT Plus на ваш аккаунт', 2090, null], ['Perplexity Pro, 1 месяц', 1590, null]]],
  ['SubsHub', 'cat_topup', [['Spotify Premium, 12 месяцев', 3990, 'cat_subs'], ['YouTube Premium, 1 месяц', 299, 'cat_subs'], ['Discord Nitro, 1 месяц', 790, 'cat_subs']]],
  ['StarsTG', 'cat_topup', [['Telegram Stars, 100 ★', 189, null], ['Telegram Premium, 3 месяца', 1390, null]]],
  ['GTA Money Pro', 'cat_games', [['GTA Online: 100 млн $', 1490, 'sub_gta_boost'], ['GTA Online: 500 млн $', 5490, 'sub_gta_boost']]],
  ['LS Customs', 'cat_games', [['GTA Online: прокачка уровня до 120', 1990, 'sub_gta_boost'], ['GTA Online: все машины и бизнесы', 4490, 'sub_gta_boost']]],
  ['Rockstar Keys', 'cat_games', [['GTA VI — ключ PS5, Турция', 6490, 'sub_gta_keys'], ['GTA V Premium — ключ Rockstar', 890, 'sub_gta_keys']]],
  ['MobileGems', 'sec_mobile', [['Genshin Impact: 6480 кристаллов', 7490, null], ['PUBG Mobile: 660 UC', 890, null], ['Brawl Stars: 170 гемов', 990, null]]],
  ['UC Store', 'sec_mobile', [['PUBG Mobile: 1800 UC', 2190, null], ['Free Fire: 1060 алмазов', 790, null]]],
  ['ConsoleZone', 'sec_console', [['Xbox Game Pass Ultimate, 1 месяц', 1190, null], ['Nintendo eShop 20 $', 1990, null]]],
  ['SoftKey', 'sec_soft', [['Windows 11 Pro — ключ', 990, null], ['Office 2021 — ключ', 1490, null]]],
  ['VPN Lab', 'sec_soft', [['VPN на 12 месяцев', 1990, null], ['Антивирус на 1 год', 890, null]]],
  ['SMM Boost', 'sec_social', [['1000 подписчиков Instagram', 590, null], ['10 000 просмотров TikTok', 290, null]]],
  ['LikeFactory', 'sec_social', [['500 лайков ВКонтакте', 190, null], ['Подписчики Telegram, 1000', 690, null]]],
  ['Valorant Shop', 'cat_games', [['Valorant: 1000 VP', 890, null], ['Valorant: аккаунт с редкими скинами', 3490, null]]],
  ['CS Skins', 'cat_games', [['CS2: скин AK-47 Redline', 1890, null], ['CS2: Prime-статус', 1290, null]]],
  ['Dota Market', 'cat_games', [['Dota 2: аркана на выбор', 2990, null], ['Dota 2: калибровка рейтинга', 1990, null]]],
  ['WoW Gold', 'cat_games', [['World of Warcraft: 100 000 золота', 990, null]]],
  ['Fortnite Hub', 'sec_console', [['Fortnite: 1000 В-баксов', 690, null], ['Fortnite: боевой пропуск', 790, null]]],
  ['Apple Gift', 'cat_topup', [['Подарочная карта Apple 10 $', 1090, null], ['Apple ID: пополнение 2000 ₽', 2150, null]]],
  ['Xbox Cards', 'sec_console', [['Карта Xbox 25 $ (США)', 2650, null]]],
  ['Roblox Robux', 'sec_mobile', [['Roblox: 800 Robux', 890, null], ['Roblox Premium 1000', 1090, null]]],
  ['EpicDeals', 'cat_games', [['Fortnite: набор «Легенды»', 1590, null], ['Rocket League: ключ', 590, null]]],
  ['Minecraft Store', 'cat_games', [['Minecraft Java & Bedrock — ключ', 1990, null]]],
  ['ChatBot Pro', 'sec_ai', [['ChatGPT Team на 1 место', 2990, null], ['Gemini Advanced, 1 месяц', 1790, null]]],
  ['Netflix Club', 'cat_topup', [['Netflix Premium, 1 месяц', 690, 'cat_subs']]],
  ['GameBoost', 'cat_games', [['Буст рейтинга CS2 до 15 000', 3990, null], ['Буст Valorant до Diamond', 4990, null]]],
  ['TopKeys', 'cat_games', [['Starfield — ключ Steam', 2290, 'sub_games_steam'], ['Diablo IV — ключ Battle.net', 2790, null]]],
  ['PlayStation Deals', 'sec_console', [['GTA VI — ключ PS5, Индия', 5890, 'sub_gta_keys'], ['EA Sports FC 25 — PS5', 3290, 'sub_games_ps']]],
  ['TwitchUp', 'sec_social', [['Зрители на стрим, 100 на 2 часа', 990, null]]],
  ['KeyMaster', 'cat_games', [['The Witcher 3 GOTY — ключ', 490, 'sub_games_steam'], ['Hades II — ключ Steam', 990, 'sub_games_steam']]],
];
const NICKS = ['Kirill', 'nastya', 'Den4ik', 'Marat', 'Olesya', 'Vlad', 'Sasha', 'Timur', 'Egor', 'Polina', 'Artyom', 'Lena', 'Max', 'Dima', 'Kate', 'Ilya', 'Roma', 'Alina', 'Nikita', 'Vika', 'Gleb', 'Sonya', 'Mark', 'Dasha', 'Oleg'];

// Сезонность: вечерний пик, выходные выше, рост к концу года, всплеск на Новый год и в ноябре (распродажи)
const HOUR_W = [3, 2, 1, 1, 1, 1, 2, 3, 5, 6, 7, 8, 9, 9, 10, 11, 12, 14, 17, 20, 22, 20, 14, 7];
const HSUM = HOUR_W.reduce((a, b) => a + b, 0);
const pickHour = () => { let x = rnd() * HSUM; for (let h = 0; h < 24; h += 1) { x -= HOUR_W[h]; if (x <= 0) return h; } return 20; };
function dayWeight(t) {
  const d = new Date(t + MSK); const m = d.getUTCMonth(); const day = d.getUTCDate(); const wd = d.getUTCDay();
  let k = wd === 0 || wd === 6 ? 1.3 : wd === 5 ? 1.15 : 1;
  if ((m === 11 && day >= 20) || (m === 0 && day <= 8)) k *= 2.4; // новогодние подарки
  if (m === 10 && day >= 24) k *= 1.6; // ноябрьские распродажи
  if (m >= 5 && m <= 7) k *= 0.85; // летом спокойнее
  return k;
}

export function ensureAdminDemo() {
  if (!config.demo) return;
  if (db.prepare("SELECT 1 FROM site_content WHERE key = 'demo_admin_v1'").get()) { demoSellerSupport(); return; }
  const t0 = Date.now(); const start = t0 - 400 * DAY;
  const users = []; const insU = db.prepare('INSERT INTO users (id, email, email_verified_at, created_at, nickname) VALUES (?,?,?,?,?)');
  db.exec('BEGIN');
  try {
    // 1. Покупатели: ~2600 за 13 месяцев, с ростом к концу года
    for (let i = 0; i < 2600; i += 1) {
      const x = Math.pow(rnd(), 0.7); const at = Math.round(start + x * (t0 - start - 2 * H));
      const id = newId('usr'); const nick = `${pick(NICKS)}${int(1, 999)}`;
      users.push({ id, at, nick, i });
    }
    users.sort((a, b) => a.at - b.at); users.slice(0, 120).forEach((u) => { u.at = start - int(5, 60) * DAY; });
    users.forEach((u) => insU.run(u.id, `demo-u${u.i}@reset.local`, u.at, u.at, u.nick));
    // 2. Магазины-статисты с владельцами
    const insS = db.prepare('INSERT INTO stores (id, owner_user_id, name, slug, about, status, created_at, limited_at, limit_reason) VALUES (?,?,?,?,?,?,?,?,?)');
    const shops = SHOPS.map(([name, sec, goods], i) => {
      const owner = users[i * 3 + int(0, 2)];
      const id = newId('str'); const at = start + (i < 12 ? int(0, 20) : int(20, 300)) * DAY;
      const limited = i === 7 ? at + 90 * DAY : null;
      insS.run(id, owner.id, name, name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + i, null, i === 19 ? 'blocked' : 'active', Math.min(at, t0 - DAY), limited, limited ? 'Много споров за неделю' : null);
      return { id, name, sec, goods, at: Math.min(at, t0 - DAY), w: 0.4 + rnd() * 2.2 };
    });
    const catFee = Object.fromEntries(db.prepare('SELECT id, fee_pct FROM categories').all().map((c) => [c.id, c.fee_pct]));
    const hasCat = (id) => id && catFee[id] !== undefined;
    // Категория по названию товара: «ChatGPT Plus…» → категория «ChatGPT» внутри раздела
    const allCats = db.prepare('SELECT id, name, parent_id FROM categories').all().filter((c) => c.parent_id && c.name.length >= 3).sort((a, b) => b.name.length - a.name.length);
    const byTitle = new Map();
    const catOf = (title, cat, sec) => { if (hasCat(cat)) return cat; if (!byTitle.has(title)) { const t = title.toLowerCase(); byTitle.set(title, allCats.find((c) => t.includes(c.name.toLowerCase()))?.id || sec); } return byTitle.get(title); };
    // 3. Заказы: ~9000 за 13 месяцев (в среднем 20–25 в день, на Новый год — в 2–3 раза больше)
    const insO = db.prepare(`INSERT INTO orders (id, source, external_id, external_product_id, variant, amount, currency, status, refunded, paid_at, user_id, linked_via, raw, created_at, updated_at, delivered_at, completed_at, store_id, refund_amount, refund_sent_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const wsum = shops.reduce((a, s) => a + s.w, 0);
    const pickShop = (at) => { for (let k = 0; k < 6; k += 1) { let x = rnd() * wsum; for (const s of shops) { x -= s.w; if (x <= 0) { if (s.at < at) return s; break; } } } return shops[0]; };
    const insL = db.prepare("INSERT INTO store_ledger (store_id, kind, amount, order_id, payout_id, note, available_at, created_at) VALUES (?,?,?,?,?,?,?,?)");
    const insR = db.prepare('INSERT INTO store_refunds (store_id, order_id, amount, note, created_at, from_pending) VALUES (?,?,?,?,?,1)');
    let ui = 0;
    for (let d = start; d < t0 - DAY / 2; d += DAY) {
      const growth = 0.45 + ((d - start) / (t0 - start)) * 0.9;
      const n = Math.round(19 * growth * dayWeight(d) * (0.8 + rnd() * 0.4));
      while (ui < users.length - 1 && users[ui].at < d) ui += 1;
      for (let k = 0; k < n; k += 1) {
        const dayStart = Math.floor((d + MSK) / DAY) * DAY - MSK;
        const at = dayStart + pickHour() * H + int(0, 59) * 60_000 + int(0, 59) * 1000;
        if (at >= t0) continue;
        const s = pickShop(at); const [title, price, cat] = pick(s.goods);
        const catId = catOf(title, cat, s.sec);
        const fee = catId && catFee[catId] != null ? catFee[catId] : /буст|прокачк|подписчик|лайк|зрител|калибров|деньги|золот|млн \$/i.test(title) ? 10 : /аккаунт/i.test(title) ? 10 : 2;
        const amount = Math.round(price * (0.9 + rnd() * 0.25) / 10) * 10;
        const u = users[int(0, Math.max(1, ui))];
        const r = rnd(); const refunded = r < 0.018; const partial = !refunded && r < 0.026;
        const id = newId('ord'); const iso = new Date(at).toISOString();
        const raw = JSON.stringify({ title, store: s.name, demo_hist: 1, delivery: { kind: 'key', value: `DEMO-${id.slice(-8).toUpperCase()}` }, snapshot: { title, price: amount, category_id: catId, fee_pct: fee, delivery_type: 'auto' } });
        insO.run(id, 'store', id, `demo-${s.name}-${title}`.slice(0, 80), null, amount, 'RUB', refunded ? 'refunded' : 'completed', refunded ? 1 : 0, iso, u.id, 'checkout', raw,
          at, at + H, new Date(at + 60_000).toISOString(), new Date(at + 2 * DAY).toISOString(), s.id,
          refunded ? amount : partial ? Math.round(amount * 0.3) : null, refunded || partial ? Math.min(t0 - H, at + 2 * DAY) : null);
        // Деньги продавцу: та же запись, что при настоящей продаже (холд 48 ч), чтобы журнал и балансы сходились
        insL.run(s.id, 'sale', Math.round(amount * (100 - fee)) / 100, id, null, `Продажа № ${id.slice(-6)}`, at + 2 * DAY + H, at);
        if (refunded || partial) { const ra = refunded ? amount : Math.round(amount * 0.3); insR.run(s.id, id, -Math.round(ra * (100 - fee)) / 100, refunded ? 'Полный возврат покупателю' : `Частичный возврат ${ra} ₽ покупателю`, Math.min(t0 - 2 * H, at + 2 * DAY - H)); }
      }
    }
    // 4. Заявки на вывод: несколько ждут выплаты, остальные выплачены
    const insP = db.prepare('INSERT INTO store_payouts (id, store_id, amount, method, details, status, admin_note, created_at, processed_at) VALUES (?,?,?,?,?,?,?,?,?)');
    const METH = [['card', '2200 7004 1234 4411 (Т-Банк)'], ['sbp', '+7 916 482-12-40 (Сбер)'], ['usdt', 'TTNmQ7b9xKp2VhR4sLc8WzYnSB'], ['card', '2200 1529 8812 0937 (Альфа)']];
    shops.slice(0, 18).forEach((s, i) => {
      for (let k = 0; k < 4; k += 1) {
        const at = t0 - (k * 9 + int(1, 8)) * DAY; const [m, det] = pick(METH);
        const pid = newId('pay'); const sum = int(30, 400) * 100; const st = k === 0 && i < 6 ? 'pending' : k === 3 && i === 4 ? 'rejected' : 'paid';
        const cAt = st === 'pending' ? t0 - int(1, 20) * H : at; const pAt = st === 'pending' ? null : at + int(2, 20) * H;
        insP.run(pid, s.id, sum, m, det, st, st === 'rejected' ? 'Реквизиты не совпадают с владельцем' : null, cAt, pAt);
        insL.run(s.id, 'payout', -sum, null, pid, 'Вывод средств', cAt, cAt);
        if (st === 'rejected') insL.run(s.id, 'payout_return', sum, null, pid, 'Заявка отклонена', pAt, pAt);
      }
    });
    // 4б. История рекламы за 120 дней: товары демо-магазинов (магазин владельца не трогаем), ставки по дням
    const adProds = db.prepare(`SELECT p.id, p.store_id, p.category_id, c.parent_id FROM store_products p JOIN stores s ON s.id = p.store_id JOIN users u ON u.id = s.owner_user_id
      LEFT JOIN categories c ON c.id = p.category_id WHERE p.status = 'active' AND u.email LIKE '%@reset.local' AND p.category_id IS NOT NULL`).all();
    const insAd = db.prepare("INSERT INTO ad_days (campaign_id, store_id, product_id, category_id, ctx, day, bid, status, k, place, weight) VALUES ('',?,?,?,?,?,?,?,0.1,?,?)");
    const insM = db.prepare('INSERT INTO store_ad_money (store_id, campaign_id, amount, kind, note, created_at) VALUES (?,?,?,?,?,?)');
    const dk = (t) => new Date(t + MSK).toISOString().slice(0, 10);
    adProds.forEach((p, i) => {
      const base = [40, 120, 25, 300, 60, 15, 90, 200][i % 8];
      // Разбор 16: плюс сегодня (идёт) и 10 дней вперёд (запланировано) — чтобы в «Ставках по дням» было видно чужие ставки наперёд
      for (let k = 120; k >= -10; k -= 1) {
        if (rnd() > (k <= 0 ? 0.85 : 0.62)) continue;
        const st = k > 0 ? 'done' : k === 0 ? 'running' : 'paid';
        const dayT = t0 - k * DAY; const day = dk(dayT); const hol = /-12-(2[5-9]|3[01])|-01-0[1-8]/.test(day) ? 2.2 : 1;
        const bid = Math.max(10, Math.round(base * hol * (0.7 + rnd() * 0.6) / 5) * 5);
        insAd.run(p.store_id, p.id, p.category_id, 'l3', day, bid, st, st === 'paid' ? null : int(1, 6), bid);
        let spent = bid;
        if (p.parent_id && rnd() < 0.35) { const b2 = Math.round(bid * 0.6 / 5) * 5 || 10; insAd.run(p.store_id, p.id, p.parent_id, 'l2', day, b2, st, st === 'paid' ? null : int(1, 9), b2); spent += b2; }
        if (st === 'paid') continue; // будущие дни ещё не оплачены: деньги спишутся в 00:00
        const at = Math.floor((dayT + MSK) / DAY) * DAY - MSK - 2 * H;
        insM.run(p.store_id, null, spent, 'topup', 'Пополнение для рекламы', at);
        insM.run(p.store_id, null, -spent, 'ad', `Реклама на ${day.split('-').reverse().slice(0, 2).join('.')}`, at + 2 * H + 60_000);
      }
    });
    // 4в. Разбор 17: реклама в масштабе живой площадки — ~360 товаров у 36 магазинов, 80–100 тыс. ₽ ставок в день.
    // Товары на паузе (status 'paused'): на витрину не попадают, в рекламе на сайте не участвуют — только для таблиц админки.
    const insP2 = db.prepare("INSERT INTO store_products (id, store_id, slug, title, category_id, delivery_type, price, status, created_at, updated_at) VALUES (?,?,?,?,?,'auto',?,'paused',?,?)");
    const parentOf = Object.fromEntries(db.prepare('SELECT id, parent_id FROM categories').all().map((c) => [c.id, c.parent_id]));
    const VAR = ['', ', Турция', ', Казахстан', ' — быстрая выдача', ', Аргентина', ' (подарок)', ', Индия', ' — оптом'];
    const VAR2 = ['', ' — быстрая выдача', ' (подарок)', ' — оптом', ' — автовыдача 24/7', ' — с гарантией', ' — дешевле всех'];
    const big = [];
    shops.forEach((s, si) => s.goods.forEach(([title, price, cat], gi) => {
      const n = int(3, 7);
      for (let v = 0; v < n; v += 1) {
        const id = newId('sp'); const t = `${title}${(/[,(]/.test(title) ? VAR2 : VAR)[v]}`; const catId = catOf(title, cat, s.sec);
        insP2.run(id, s.id, `demo-ad-${si}-${gi}-${v}-${id.slice(-5)}`, t, hasCat(catId) ? catId : null, Math.round(price * (0.85 + rnd() * 0.3)), s.at, s.at);
        if (hasCat(catId)) big.push({ id, store_id: s.id, cat: catId, parent: parentOf[catId] || null, w: 15 + 1000 * Math.pow(rnd(), 3) * (0.6 + s.w / 2.6), on: 0.45 + rnd() * 0.5 });
      }
    }));
    const money = new Map();
    for (let k = 200; k >= -10; k -= 1) {
      const dayT = t0 - k * DAY; const day = dk(dayT); const st = k > 0 ? 'done' : k === 0 ? 'running' : 'paid';
      const hol = /-12-(2[5-9]|3[01])|-01-0[1-8]/.test(day) ? 2.2 : 1; const grow = 0.5 + 0.5 * (1 - Math.max(0, k) / 200);
      const rows = [];
      for (const p of big) {
        if (rnd() > p.on * (k < 0 ? 0.9 - (-k) * 0.05 : 1)) continue;
        const bid = Math.max(15, Math.round(p.w * hol * grow * (0.75 + rnd() * 0.5) / 5) * 5);
        rows.push({ p, cat: p.cat, ctx: 'l3', bid });
        if (p.parent && rnd() < 0.35) rows.push({ p, cat: p.parent, ctx: 'l2', bid: Math.max(10, Math.round(bid * 0.6 / 5) * 5) });
      }
      const byCat = new Map(); rows.forEach((r) => { const key = `${r.cat}|${r.ctx}`; if (!byCat.has(key)) byCat.set(key, []); byCat.get(key).push(r); });
      byCat.forEach((list) => list.sort((a, b) => b.bid - a.bid).forEach((r, i) => { r.place = i + 1; }));
      for (const r of rows) {
        insAd.run(r.p.store_id, r.p.id, r.cat, r.ctx, day, r.bid, st, st === 'paid' ? null : r.place, r.bid);
        if (st !== 'paid') { const key = `${r.p.store_id}|${day}`; money.set(key, (money.get(key) || 0) + r.bid); }
      }
    }
    money.forEach((sum, key) => {
      const [sid, day] = key.split('|'); const at = Date.parse(`${day}T00:00:00+03:00`) - 2 * H;
      insM.run(sid, null, sum, 'topup', 'Пополнение для рекламы', at);
      insM.run(sid, null, -sum, 'ad', `Реклама на ${day.split('-').reverse().slice(0, 2).join('.')}`, at + 2 * H + 60_000);
    });
    // 5. Команда: ещё трое сотрудников
    const insT = db.prepare('INSERT OR IGNORE INTO admin_staff (email, nick, color, added_by, created_at) VALUES (?,?,?,?,?)');
    const TEAM = [['support1@reset.local', 'Марина', 'violet'], ['moder@reset.local', 'Игорь', 'teal'], ['finance@reset.local', 'Ольга', 'blue']];
    TEAM.forEach(([e, n, c], i) => insT.run(e, n, c, 'demo', t0 - (60 - i * 15) * DAY));
    // 6. Журнал действий с «было → стало»
    const insA = db.prepare('INSERT INTO admin_audit (actor, action, area, target_type, target_id, target_label, reason, before, after, ip, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    const prods = db.prepare("SELECT p.id, p.title FROM store_products p WHERE p.status = 'active' LIMIT 30").all();
    const cats = db.prepare("SELECT id, name FROM categories WHERE parent_id IS NOT NULL LIMIT 40").all();
    const staff = TEAM.map((x) => x[0]);
    for (let i = 0; i < 90; i += 1) {
      const at = t0 - i * int(2, 9) * H; const who = pick(staff); const kind = i % 6;
      if (kind === 0 && prods.length) { const p = pick(prods); const [c1, c2] = [pick(cats), pick(cats)]; insA.run(who, 'Сменил категорию товара', 'products', 'product', p.id, p.title, 'Товар не в своей категории', JSON.stringify(c1?.name || ''), JSON.stringify(c2?.name || ''), '10.0.0.' + int(2, 40), at); }
      else if (kind === 1 && prods.length) { const p = pick(prods); insA.run(who, 'Одобрил товар после проверки', 'moderation', 'product', p.id, p.title, null, JSON.stringify('На проверке'), JSON.stringify('В продаже'), '10.0.0.7', at); }
      else if (kind === 2) { const s = pick(shops); insA.run('finance@reset.local', 'Отметил выплату продавцу', 'finance', 'store', s.id, s.name, null, JSON.stringify('Ждёт выплаты'), JSON.stringify('Выплачено'), '10.0.0.9', at); }
      else if (kind === 3) { const s = pick(shops); insA.run(who, 'Ограничил продажи магазина', 'sellers', 'store', s.id, s.name, 'Три спора за неделю', JSON.stringify('Работает'), JSON.stringify('Продажи ограничены'), '10.0.0.3', at); }
      else if (kind === 4) { insA.run(who, 'Изменил настройку', 'settings', 'setting', 'ads_min_bid', 'Минимальная ставка рекламы', null, JSON.stringify(10), JSON.stringify(15), '10.0.0.5', at); }
      else { const s = pick(shops); insA.run(who, 'Ответил в споре', 'support', 'store', s.id, s.name, null, null, null, '10.0.0.4', at); }
    }
    db.prepare("INSERT INTO site_content (key, value, updated_at, actor) VALUES ('demo_admin_v1', '1', ?, 'demo')").run(t0);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); console.error('[admin demo]', e.message); }
  demoLoadYear();
  demoSellerSupport();
}

// Обращения продавцов в поддержку (разбор 23): живые переписки с номерами заказов «№ …» — номер копируется кликом.
function demoSellerSupport() {
  if (db.prepare("SELECT 1 FROM site_content WHERE key = 'demo_seller_support_v1'").get()) return;
  const stores = db.prepare("SELECT s.id FROM stores s WHERE s.status = 'active' AND EXISTS (SELECT 1 FROM orders o WHERE o.store_id = s.id) ORDER BY s.created_at LIMIT 6").all();
  const t0 = Date.now(); const M = 60_000;
  const ins = db.prepare('INSERT INTO store_support (store_id, sender, body, created_at, read_at) VALUES (?,?,?,?,?)');
  const no = (sid, k) => { const o = db.prepare('SELECT id FROM orders WHERE store_id = ? ORDER BY paid_at DESC LIMIT 1 OFFSET ?').get(sid, k); return o ? orderNo(o.id) : String(100000000 + k * 7919); };
  // [минут назад, кто, текст]; {n0}, {n1} — номера заказов этого магазина
  const CHATS = [
    [[95, 'seller', 'Здравствуйте! Покупатель по заказу № {n0} открыл спор, пишет, что ключ не активируется. Я проверил, ключ рабочий, вот скрин активации на тестовом аккаунте. Что делать?'],
      [80, 'support', 'Здравствуйте! Видим спор по № {n0}. Приложите, пожалуйста, скрин из личного кабинета поставщика, где видно, что ключ ещё не был активирован.'],
      [42, 'seller', 'Скинул в чат заказа. И ещё по № {n1} покупатель не отвечает третий день, можно закрыть заказ?']],
    [[300, 'seller', 'Добрый день. Не пришли деньги за заказ № {n0}, прошло уже больше 48 часов.'],
      [270, 'support', 'Здравствуйте! По № {n0} покупатель открыл спор, поэтому деньги заморожены до решения. Как только спор закроется, они придут на баланс.'],
      [26, 'seller', 'Понял, спасибо. А по № {n1} спора нет, но деньги тоже висят.']],
    [[18, 'seller', 'Здравствуйте, товар по заказу № {n0} сняли с продажи, причина «Нет описания выдачи». Описание я добавил, когда вернут?']],
    [[1440, 'seller', 'Покупатель по № {n0} просит возврат, хотя аккаунт выдан и он уже сменил пароль. Можно отказать?'],
      [1400, 'support', 'Здравствуйте! Смена пароля подтверждает, что доступ получен. Если покупатель откроет спор, приложите скрин из чата, где он пишет, что сменил пароль. Возврат делать не нужно.'],
      [1390, 'seller', 'Спасибо, всё понятно!'],
      [1385, 'support', 'Обращайтесь. Хороших продаж!']],
    [[7, 'seller', 'Здравствуйте! Хочу поднять товар из заказа № {n0} в рекламе, но пишет «Товар на проверке». Сколько обычно ждать проверку?']],
  ];
  db.exec('BEGIN');
  try {
    CHATS.forEach((msgs, i) => {
      const sid = stores[i]?.id; if (!sid) return;
      const n0 = no(sid, 0); const n1 = no(sid, 1);
      for (const [ago, who, body] of msgs) ins.run(sid, who, body.replaceAll('{n0}', n0).replaceAll('{n1}', n1), t0 - ago * M, who === 'support' ? t0 - ago * M + M : null);
    });
    db.prepare("INSERT INTO site_content (key, value, updated_at, actor) VALUES ('demo_seller_support_v1', '1', ?, 'demo')").run(t0);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); console.error('[admin demo seller support]', e.message); }
}

// Нагрузка: почасовая история за 13 месяцев (для периодов «год» и прошлого Нового года)
export function demoLoadYear() {
  if (!config.demo) return;
  const have = db.prepare('SELECT MIN(hour) AS m FROM load_hours').get()?.m;
  const h0 = Math.floor(Date.now() / H) * H; const from = h0 - 400 * DAY;
  if (have && have <= from + DAY) return;
  const ins = db.prepare('INSERT OR IGNORE INTO load_hours (hour, requests, errors, ms_sum, ms_max, peak_rpm, mem_mb, users) VALUES (?,?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  for (let h = from; h < h0 - 2 * H; h += H) {
    const hr = new Date(h + MSK).getUTCHours(); const curve = HOUR_W[hr] * 2.1;
    const k = dayWeight(h) * (0.5 + ((h - from) / (h0 - from)) * 0.8) * (0.9 + rnd() * 0.2);
    const users = Math.round(curve * k); const req = users * 28 + int(0, 12);
    const ms = 60 + curve * 2 + (k > 2 ? 90 : 0);
    ins.run(h, req, rnd() < 0.01 ? int(1, 4) : 0, Math.round(req * ms), Math.round(300 + curve * 8 * k), Math.round(req / 38), Math.round(95 + curve * 2 * k), users);
  }
  // Срабатывания маячка: наплыв на Новый год, «Чёрная пятница», редкие ошибки и всплески памяти
  try {
    if (!db.prepare('SELECT COUNT(*) AS n FROM load_alerts').get().n) {
      const insA = db.prepare('INSERT INTO load_alerts (metric, value, lim, sent, note, created_at) VALUES (?,?,?,?,?,?)');
      const EV = [['online', 312, 300, 'наплыв в праздники'], ['ms', 1640, 1500, ''], ['mem', 88, 85, ''], ['err', 14, 10, 'после обновления сайта'], ['cpu', 91, 85, ''], ['online', 340, 300, 'распродажа'], ['disk', 86, 85, '']];
      for (let i = 0; i < 28; i += 1) { const e = EV[i % EV.length]; const at = h0 - int(2, 395) * DAY + int(10, 23) * H; insA.run(e[0], e[1] + int(-5, 12), e[2], 1, e[3] || null, at); }
    }
  } catch (e) { console.error('[admin demo] alerts', e.message); }
  // Сообщения об ошибках (разбор 11.3): новые и решённые, из всех кабинетов
  try {
    if (!db.prepare('SELECT COUNT(*) AS n FROM bug_reports').get().n) {
      const insB = db.prepare('INSERT INTO bug_reports (id, created_at, user_id, email, area, url, body, image, images, ua, viewport, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
      const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89+7dfwAJXQPlZ9n2zQAAAABJRU5ErkJggg==';
      const B = [
        ['seller', '/seller/products/new', 'При загрузке картинки больше 5 МБ кнопка «Сохранить» крутится и ничего не происходит. Пришлось обновлять страницу, черновик пропал.', 'seller.ok@mail.ru', 'new', 1],
        ['site', '', 'На телефоне фильтр «Цена» перекрывает первую карточку, не могу нажать на товар.', 'kirill.v@yandex.ru', 'new', 1],
        ['buyer', '/account/orders', 'Заказ оплатил через СБП, деньги списались, а в заказах он висит «Ожидает оплаты» уже 10 минут.', 'anna.p@gmail.com', 'new', 0],
        ['seller', '/seller/chat', 'Быстрые ответы через «/» не вставляются, если в сообщении уже есть текст.', 'gamestore@mail.ru', 'new', 0],
        ['admin', '/admin/ledger', 'В журнале денег при выборе периода «Год» долго грузится, секунд 8.', null, 'new', 0],
        ['site', '/', 'Баннер на главной в тёмной теме: текст почти не видно на светлой картинке.', null, 'done', 1],
        ['buyer', '/account/reviews', 'Не могу изменить отзыв: кнопка «Сохранить» серая, хотя прошло 3 дня.', 'max.k@mail.ru', 'done', 0],
        ['seller', '/seller/finance', 'В выгрузке CSV дата в формате 2026-11-03, Excel не понимает.', 'keys-shop@yandex.ru', 'done', 0],
      ];
      B.forEach((b, i) => insB.run(newId('bug'), Date.now() - (i * 7 + int(1, 6)) * 3_600_000, null, b[3], b[0], b[1], b[2], b[5] ? PX : null, b[5] ? JSON.stringify(Array(i ? 1 : 3).fill(PX)) : null, 'Mozilla/5.0', i % 3 ? '1920×1080' : '390×844', b[4]));
    }
  } catch (e) { console.error('[admin demo] bugs', e.message); }
  db.exec('COMMIT');
}
