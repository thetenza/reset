// Ограничение частоты запросов (L14): простое окно в памяти процесса.
// Ключ — IP клиента (правое значение X-Forwarded-For, его дописывает прокси хостинга) или пользователь.
const buckets = new Map();
export const clientIp = (req) => {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff.at(-1) || req.socket?.remoteAddress || 'unknown';
};
export function hit(key, windowMs, max) {
  const t = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset <= t) { b = { n: 0, reset: t + windowMs }; buckets.set(key, b); }
  b.n += 1;
  return b.n <= max ? 0 : Math.ceil((b.reset - t) / 1000);
}
// limit('auth-req', 10 * 60_000, 10) → middleware; by: 'ip' | 'user'
export const limit = (name, windowMs, max, by = 'ip') => (req, res, next) => {
  const who = by === 'user' && req.user ? `u:${req.user.id}` : `ip:${clientIp(req)}`;
  const wait = hit(`${name}|${who}`, windowMs, max);
  if (!wait) return next();
  res.set('Retry-After', String(wait));
  const wantsJson = req.path.startsWith('/api/') || req.path.includes('/api/') || req.is('application/json');
  if (wantsJson) return res.status(429).json({ ok: false, error: 'rate_limited', retryAfter: wait });
  return res.status(429).type('text/plain; charset=utf-8').send(`Слишком много запросов. Попробуйте через ${Math.ceil(wait / 60)} мин.`);
};
setInterval(() => { const t = Date.now(); for (const [k, b] of buckets) if (b.reset <= t) buckets.delete(k); }, 60_000).unref();
