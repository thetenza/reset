// S.3: вход по email и одноразовому коду. Без пароля и анкеты.
import crypto from 'node:crypto';
import { db, now, newId, sha256, tx } from './db.js';
import { config } from './config.js';
import { sendMail, mailConfigured } from './mail.js';

const A = config.auth;
const DAY = 86_400_000;
export const SESSION_COOKIE = 'reset_sid';

export const normalizeEmail = (e) => String(e || '').trim().toLowerCase();
// Почты удалённых админом аккаунтов: храним только отпечаток, чтобы с них нельзя было зарегистрироваться снова
db.exec('CREATE TABLE IF NOT EXISTS banned_emails (hash TEXT PRIMARY KEY, reason TEXT, created_at INTEGER NOT NULL)');
export const emailBanned = (email) => Boolean(db.prepare('SELECT 1 FROM banned_emails WHERE hash = ?').get(sha256(`ban:${normalizeEmail(email)}`)));
export const banEmail = (email, reason = null) => db.prepare('INSERT OR IGNORE INTO banned_emails (hash, reason, created_at) VALUES (?,?,?)').run(sha256(`ban:${normalizeEmail(email)}`), reason, now());
export const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;

// 2.18.1: после 3 кодов, исчерпанных неверными попытками за 15 минут, вход по этому email блокируется на 15 минут
const LOCK_MS = 15 * 60_000; const LOCK_CODES = 3;
export function lockedFor(email) {
  const rows = db.prepare('SELECT created_at FROM auth_codes WHERE email = ? AND attempts >= ? AND created_at > ? ORDER BY created_at DESC').all(email, A.maxAttempts, now() - LOCK_MS);
  if (rows.length < LOCK_CODES) return 0;
  return Math.max(0, Math.ceil((rows[0].created_at + LOCK_MS - now()) / 1000));
}
export async function requestCode(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!isEmail(email)) return { ok: false, error: 'invalid_email' };
  const locked = lockedFor(email);
  if (locked) return { ok: false, error: 'locked', retryAfter: locked };
  const last = db.prepare('SELECT created_at FROM auth_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1').get(email);
  const wait = last ? Math.ceil((last.created_at + A.resendCooldownSec * 1000 - now()) / 1000) : 0;
  if (wait > 0) return { ok: false, error: 'cooldown', retryAfter: wait };
  // Лимит отправок кода в час на один email (2.18.1 buyer_otp_rate_limit_per_hour)
  const lastHour = db.prepare('SELECT COUNT(*) AS n FROM auth_codes WHERE email = ? AND created_at > ?').get(email, now() - 3_600_000).n;
  if (lastHour >= A.codesPerHour) return { ok: false, error: 'rate_limited' };

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const id = tx(() => {
    db.prepare('UPDATE auth_codes SET consumed_at = ? WHERE email = ? AND consumed_at IS NULL').run(now(), email);
    return db.prepare('INSERT INTO auth_codes (email, code_hash, expires_at, created_at) VALUES (?,?,?,?)')
      .run(email, sha256(`${email}:${code}`), now() + A.codeTtlSec * 1000, now()).lastInsertRowid;
  });
  try {
    await sendMail({
      to: email,
      subject: `Код входа ${config.brand}: ${code}`,
      text: `Ваш код для входа в ${config.brand}: ${code}\n\nКод действует ${Math.round(A.codeTtlSec / 60)} мин. Если вы не запрашивали вход — просто проигнорируйте письмо.`,
    });
  } catch (e) {
    console.error('[auth] send failed', e.message);
    db.prepare('DELETE FROM auth_codes WHERE id = ?').run(id); // не блокируем повторную отправку
    return { ok: false, error: 'send_failed' };
  }
  // Пока почта не подключена (предпросмотр/локально), код показываем прямо в окне входа. На боевом сервере — никогда.
  const devCode = !config.isProd && !mailConfigured() ? code : undefined;
  return { ok: true, resendAfter: A.resendCooldownSec, devCode };
}

export function verifyCode(rawEmail, rawCode) {
  const email = normalizeEmail(rawEmail);
  const code = String(rawCode || '').replace(/\D/g, '');
  const row = db.prepare('SELECT * FROM auth_codes WHERE email = ? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1').get(email);
  if (!row) return { ok: false, error: 'no_code' };
  if (row.expires_at < now()) return { ok: false, error: 'expired' };
  if (row.attempts >= A.maxAttempts) return { ok: false, error: lockedFor(email) ? 'locked' : 'too_many_attempts', retryAfter: lockedFor(email) || undefined };
  const good = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha256(`${email}:${code}`)));
  if (!good) {
    db.prepare('UPDATE auth_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    const left = A.maxAttempts - row.attempts - 1;
    return { ok: false, error: left > 0 ? 'wrong_code' : 'too_many_attempts', attemptsLeft: Math.max(0, left) };
  }
  return tx(() => {
    db.prepare('UPDATE auth_codes SET consumed_at = ? WHERE id = ?').run(now(), row.id);
    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (user?.blocked_at || (!user && emailBanned(email))) return { ok: false, error: 'blocked' };
    if (!user) { // первый вход — создаём запись
      const id = newId('usr');
      db.prepare('INSERT INTO users (id, email, email_verified_at, created_at) VALUES (?,?,?,?)').run(id, email, now(), now());
      user = { id, email };
    }
    return { ok: true, user };
  });
}

export function createSession(userId, userAgent) {
  const token = crypto.randomBytes(32).toString('base64url');
  tx(() => {
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, user_agent) VALUES (?,?,?,?,?,?)')
      .run(sha256(token), userId, now(), now(), now() + A.sessionIdleDays * DAY, String(userAgent || '').slice(0, 200));
    // Максимум три активные сессии: при четвёртой отзывается самая старая по времени создания (K.1 terminate_oldest).
    const active = db.prepare(`SELECT token_hash FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
      ORDER BY created_at DESC, rowid DESC`).all(userId, now());
    for (const s of active.slice(A.maxSessions)) db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?').run(now(), s.token_hash);
  });
  return token;
}

export function getSessionUser(token) {
  if (!token) return null;
  const h = sha256(token);
  const s = db.prepare(`SELECT s.*, u.email, u.nickname, u.avatar FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.revoked_at IS NULL AND u.deleted_at IS NULL AND u.blocked_at IS NULL AND s.expires_at > ?`).get(h, now());
  if (!s) return null;
  // Продление по активности (не чаще раза в час, чтобы не писать на каждый запрос)
  if (now() - s.last_seen_at > 3_600_000) {
    db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?').run(now(), now() + A.sessionIdleDays * DAY, h);
  }
  return { id: s.user_id, email: s.email, nickname: s.nickname || null, avatar: s.avatar || null, sid: h, isAdmin: config.adminEmails.includes(s.email) };
}

export function revokeSession(token) {
  if (token) db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?').run(now(), sha256(token));
}

// 2.5 / 2.16: список активных сессий и завершение (всё на сервере)
export const listSessions = (userId) => db.prepare(`SELECT token_hash, created_at, last_seen_at, user_agent FROM sessions
  WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC`).all(userId, now());

export function revokeSessionById(userId, tokenHash) {
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL').run(now(), String(tokenHash || ''), userId);
}

export function revokeAllSessions(userId, exceptHash = null) {
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND token_hash IS NOT ?').run(now(), userId, exceptHash);
}

// ---------- «Запомнить меня» на предпросмотре ----------
// На бесплатном Render база стирается при каждом обновлении сайта и после простоя, вместе с сессиями.
// Подписанная cookie (почта + срок, HMAC) позволяет войти снова без кода. Работает только на предпросмотре
// и только если задан ключ; на боевом сервере база постоянная, и этого не нужно.
export const REMEMBER_COOKIE = 'reset_rm';
const REMEMBER_DAYS = 30;
export const rememberEnabled = () => Boolean(config.isPreview && config.sessionSecret);
const sign = (data) => crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');
export function makeRemember(email) {
  if (!rememberEnabled()) return null;
  const data = Buffer.from(`${normalizeEmail(email)}|${now() + REMEMBER_DAYS * DAY}`).toString('base64url');
  return `${data}.${sign(data)}`;
}
export const rememberMaxAge = REMEMBER_DAYS * DAY;
export function userFromRemember(token) {
  if (!rememberEnabled() || !token) return null;
  const [data, mac] = String(token).split('.');
  if (!data || !mac) return null;
  const good = Buffer.from(sign(data)); const got = Buffer.from(mac);
  if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return null;
  const [email, exp] = Buffer.from(data, 'base64url').toString().split('|');
  if (!isEmail(email) || !(Number(exp) > now())) return null;
  let user = db.prepare('SELECT id, deleted_at, blocked_at FROM users WHERE email = ?').get(email);
  if (user?.deleted_at || user?.blocked_at || (!user && emailBanned(email))) return null;
  if (!user) {
    const id = newId('usr');
    db.prepare('INSERT INTO users (id, email, email_verified_at, created_at) VALUES (?,?,?,?)').run(id, email, now(), now());
    user = { id };
  }
  return { id: user.id, email };
}
