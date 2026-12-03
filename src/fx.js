// Курс доллара ЦБ РФ: подтягивается автоматически раз в час, хранится последний полученный.
// Если ЦБ недоступен — работаем по последнему сохранённому курсу (запасной 80 только до первой загрузки).
import { db } from './db.js';

db.exec('CREATE TABLE IF NOT EXISTS fx_rates (code TEXT PRIMARY KEY, rate REAL NOT NULL, at INTEGER NOT NULL, src TEXT)');
const FALLBACK = 80;
const URL_CBR = 'https://www.cbr-xml-daily.ru/daily_json.js';
let cur = db.prepare("SELECT rate, at FROM fx_rates WHERE code = 'USD'").get() || null;

export async function refreshFx() {
  try {
    const r = await fetch(URL_CBR, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const v = Number(j?.Valute?.USD?.Value) / (Number(j?.Valute?.USD?.Nominal) || 1);
    if (!(v > 1 && v < 1000)) throw new Error('bad rate');
    cur = { rate: Math.round(v * 10000) / 10000, at: Date.now() };
    db.prepare("INSERT INTO fx_rates (code, rate, at, src) VALUES ('USD', ?, ?, 'cbr') ON CONFLICT(code) DO UPDATE SET rate = excluded.rate, at = excluded.at, src = excluded.src").run(cur.rate, cur.at);
  } catch (e) { if (!process.env.NODE_TEST_CONTEXT) console.warn('[fx] курс ЦБ не обновился:', e.message); }
  return cur;
}

// рублей за 1 $
export const usdRate = () => cur?.rate || FALLBACK;
export const fxInfo = () => ({ rate: usdRate(), at: cur?.at || 0, live: Boolean(cur) });

export function startFx() {
  refreshFx();
  const t = setInterval(refreshFx, 60 * 60 * 1000); t.unref?.();
}
