// Админка: настройки с историей, комиссия магазина/категории, блокировка, сотрудники и журнал.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reset-admin-'));
Object.assign(process.env, { DB_PATH: path.join(tmp, 'db.sqlite'), DIGISELLER_SELLER_ID: '', ADMIN_EMAILS: 'boss@x.ru', AUTH_CODE_TTL_SEC: '600', AUTH_RESEND_COOLDOWN_SEC: '60', AUTH_MAX_CODE_ATTEMPTS: '5' });

const { db } = await import('../src/db.js');
const ST = await import('../src/settings.js');
const AC = await import('../src/admin/core.js');
const S = await import('../src/seller.js');
const auth = await import('../src/auth.js');

test('настройка: проверка значения, история, откат', () => {
  assert.equal(ST.saveSetting('finance_payout_fee_pct', '50', 'boss@x.ru').ok, false); // больше предела
  assert.equal(ST.saveSetting('finance_payout_fee_pct', '3', 'boss@x.ru').ok, true);
  assert.equal(ST.setting('finance_payout_fee_pct'), 3);
  assert.equal(ST.saveSetting('nope_key', '1', 'boss@x.ru').ok, false);
  assert.equal(ST.settingsHistory(5)[0].key, 'finance_payout_fee_pct');
});

test('комиссия: магазин важнее категории, категория важнее общей', () => {
  db.prepare("INSERT INTO users (id, email, created_at) VALUES ('usr_s', 's@x.ru', 0)").run();
  const store = S.createStore('usr_s', { name: 'Тест Шоп', agree: 1 }).store;
  db.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at) VALUES ('cat_t', 'tst', 'Тест', 0)").run();
  assert.equal(S.feeFor(store, 'cat_t'), S.FEE_PCT); // общая комиссия по умолчанию (настройка убрана, разбор 11.50)
  db.prepare("UPDATE categories SET fee_pct = 3 WHERE id = 'cat_t'").run();
  assert.equal(S.feeFor(store, 'cat_t'), 3);
  assert.equal(S.feeFor({ ...store, fee_pct: 0 }, 'cat_t'), 0);
});

test('блокировка: сессия заблокированного не работает', () => {
  db.prepare("INSERT INTO users (id, email, created_at) VALUES ('usr_b', 'b@x.ru', 0)").run();
  const s = auth.createSession('usr_b', 'ua'); const tok = typeof s === 'string' ? s : s.token;
  assert.ok(auth.getSessionUser(tok));
  db.prepare("UPDATE users SET blocked_at = 1 WHERE id = 'usr_b'").run();
  assert.equal(auth.getSessionUser(tok), null);
});

test('сотрудники: владелец из настроек, ник и цвет, журнал с автором', () => {
  assert.equal(AC.isAdminEmail('boss@x.ru'), true);
  assert.equal(AC.isAdminEmail('stranger@x.ru'), false);
  assert.equal(AC.saveStaff('boss@x.ru', { email: 'Help@x.ru', nick: 'Аня', color: 'violet' }).ok, true);
  assert.equal(AC.isAdminEmail('help@x.ru'), true);
  assert.equal(AC.staffOf('help@x.ru').color, 'violet');
  AC.audit({ user: { email: 'help@x.ru' }, ip: '1.1.1.1', headers: {} }, 'Проверка', { area: 'test', reason: 'тест' });
  assert.equal(db.prepare("SELECT actor FROM admin_audit WHERE action = 'Проверка'").get().actor, 'help@x.ru');
  AC.removeStaff('help@x.ru');
  assert.equal(AC.isAdminEmail('help@x.ru'), false);
});

test('модерация: контакты находятся, своё и обычный текст — нет', () => {
  const hit = AC.findContacts('Пишите в телеграм @keys_seller или +7 999 123-45-67, сайт https://evil.ru');
  assert.ok(hit.some((h) => h.label === 'Telegram-ник'));
  assert.ok(hit.some((h) => h.label === 'телефон'));
  assert.ok(hit.some((h) => h.label === 'ссылка на другой сайт'));
  assert.equal(AC.findContacts('Ключ для PS5, регион Турция. Активация за 5 минут.').length, 0);
});
