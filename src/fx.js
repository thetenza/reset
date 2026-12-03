// Курс доллара ЦБ РФ: подтягивается автоматически раз в час, хранится последний полученный.
// Если ЦБ недоступен — работаем по последнему сохранённому курсу (запасной 80 только до первой загрузки).
import { db } from './db.js';

db.exec('CREATE TABLE IF NOT EXISTS fx_rates (code TEXT PRIMARY KEY, rate REAL NOT NULL, at INTEGER NOT NULL, src TEXT)');
const FALLBACK = 80;
const URL_CBR = 'https://www.cbr-xml-daily.ru/daily_json.js';
let cur = db.prepare("SELECT rate, at FROM fx_rates WHERE code = 'USD'").get() || null;

// источники по очереди: ЦБ (зеркало JSON), ЦБ (XML), открытый курс — если ЦБ не отвечает с сервера
const SOURCES = [
  ['cbr', URL_CBR, async (r) => { const j = await r.json(); return Number(j?.Valute?.USD?.Value) / (Number(j?.Valute?.USD?.Nominal) || 1); }],
  ['cbr-xml', 'https://www.cbr.ru/scripts/XML_daily.asp', async (r) => { const t = await r.text(); const m = t.match(/<CharCode>USD<\/CharCode>[\s\S]*?<Nominal>(\d+)<\/Nominal>[\s\S]*?<Value>([\d,]+)<\/Value>/); return m ? Number(m[2].replace(',', '.')) / Number(m[1]) : NaN; }],
  ['er-api', 'https://open.er-api.com/v6/latest/USD', async (r) => { const j = await r.json(); return Number(j?.rates?.RUB); }],
];
export let fxError = '';
export async function refreshFx() {
  const errs = [];
  for (const [src, url, parse] of SOURCES) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; reset-fx)' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const v = await parse(r);
      if (!(v > 1 && v < 1000)) throw new Error('bad rate');
      cur = { rate: Math.round(v * 10000) / 10000, at: Date.now() };
      db.prepare('INSERT INTO fx_rates (code, rate, at, src) VALUES (\'USD\', ?, ?, ?) ON CONFLICT(code) DO UPDATE SET rate = excluded.rate, at = excluded.at, src = excluded.src').run(cur.rate, cur.at, src);
      fxError = ''; return cur;
    } catch (e) { errs.push(`${src}: ${e.message}`); }
  }
  fxError = errs.join('; ');
  if (!process.env.NODE_TEST_CONTEXT) console.warn('[fx] курс не обновился:', fxError);
  return cur;
}

// рублей за 1 $
export const usdRate = () => cur?.rate || FALLBACK;
export const fxInfo = () => ({ rate: usdRate(), at: cur?.at || 0, live: Boolean(cur), error: fxError });

export function startFx() {
  refreshFx();
  const t = setInterval(refreshFx, 60 * 60 * 1000); t.unref?.();
}
