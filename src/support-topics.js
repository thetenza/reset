// Темы обращений в поддержку (разбор 13): кнопки «С чем помочь» в чате поддержки покупателя и продавца.
// Каждая тема: название, текст, который подставится в поле ввода, и кто отвечает (сотрудник или «любой»).
// Список правится в админке: Поддержка → Темы обращений. Хранится в site_content (ключ support_topics).
import { db } from './db.js';

export const DEFAULT_TOPICS = {
  seller: [
    { id: 's-order', label: 'Вопрос по заказу', text: 'Вопрос по заказу № ' },
    { id: 's-dispute', label: 'Спор с покупателем', text: 'Спор по заказу № ' },
    { id: 's-goods', label: 'Товары и проверка', text: 'Вопрос по товару: ' },
    { id: 's-ads', label: 'Реклама', text: 'Вопрос по рекламе: ' },
    { id: 's-review', label: 'Вопрос по отзыву', text: 'Вопрос по отзыву к заказу № ' },
    { id: 's-blocked', label: 'Магазин ограничен', text: 'Мой магазин ограничен. Что произошло: ' },
    { id: 's-category', label: 'Предложить категорию', text: 'Предлагаю добавить категорию: ' },
    { id: 's-other', label: 'Другой вопрос', text: '' },
  ],
  buyer: [
    { id: 'b-order', label: 'Вопрос по заказу', text: 'Вопрос по заказу № ' },
    { id: 'b-pay', label: 'Оплата', text: 'Вопрос по оплате заказа № ' },
    { id: 'b-refund', label: 'Возврат денег', text: 'Возврат по заказу № ' },
    { id: 'b-review', label: 'Отзыв', text: 'Вопрос по отзыву к заказу № ' },
    { id: 'b-account', label: 'Аккаунт и вход', text: 'Проблема со входом: ' },
    { id: 'b-other', label: 'Другой вопрос', text: '' },
  ],
};

function stored() {
  try { const r = db.prepare("SELECT value FROM site_content WHERE key = 'support_topics'").get(); return r ? JSON.parse(r.value) : null; } catch { return null; }
}

// Все темы раздела (для админки — вместе со скрытыми)
export function allTopics(who) {
  const s = stored(); const list = Array.isArray(s?.[who]) ? s[who] : DEFAULT_TOPICS[who] || [];
  return list.map((t) => ({ id: t.id, label: t.label, text: t.text || '', staff: t.staff || '', hidden: !!t.hidden }));
}
// Темы, которые видит человек в чате поддержки: who = 'seller' | 'buyer'
export const supportTopics = (who) => allTopics(who).filter((t) => !t.hidden);
// Кто отвечает на тему (email сотрудника или '' — любой свободный)
export const topicStaff = (who, id) => allTopics(who).find((t) => t.id === id)?.staff || '';
