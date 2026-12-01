// 7.12.9: форматирование автосообщений продавца. Храним обычный текст с простой разметкой,
// HTML собираем только здесь, из экранированного текста — пользовательский HTML не исполняется.
//   **жирный**  *курсив*  __подчёркнутый__  ~~зачёркнутый~~  `моноширинный`
//   ||скрытый текст||  {{копировать}}  [текст ссылки](https://…)  строки «- » и «1. » — списки
import { raw } from './html.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener nofollow ugc">${text}</a>`;

function inline(s) {
  const slots = [];
  const keep = (h) => `\u0000${slots.push(h) - 1}\u0000`;
  let t = esc(s);
  t = t.replace(/`([^`\n]{1,300})`/g, (_, x) => keep(`<code class="fm-mono">${x}</code>`));
  t = t.replace(/\{\{([^{}\n]{1,300})\}\}/g, (_, x) => keep(`<button type="button" class="fm-copy" data-copy="${x}" title="Скопировать">${x}</button>`));
  t = t.replace(/\[([^\]\n]{1,120})\]\((https?:\/\/[^\s)]{1,500})\)/g, (m, txt, url) => { const u = safeUrl(url.replace(/&amp;/g, '&')); return u ? keep(link(esc(u), txt)) : m; });
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s<]{3,500})/g, (m, pre, url) => { const u = safeUrl(url.replace(/&amp;/g, '&')); return u ? pre + keep(link(esc(u), url)) : m; });
  t = t.replace(/\|\|([^|\n]{1,500})\|\|/g, '<span class="fm-spoiler" role="button" tabindex="0" aria-label="Скрытый текст, нажмите, чтобы показать">$1</span>');
  t = t.replace(/\*\*([^*\n]{1,500})\*\*/g, '<b>$1</b>');
  t = t.replace(/__([^_\n]{1,500})__/g, '<u>$1</u>');
  t = t.replace(/~~([^~\n]{1,500})~~/g, '<s>$1</s>');
  t = t.replace(/(^|[^*\w])\*([^*\n]{1,500})\*(?!\w)/g, '$1<i>$2</i>');
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[Number(i)]);
}

export function formatHtml(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of lines) {
    const ul = line.match(/^\s*[-•]\s+(.*)$/); const ol = line.match(/^\s*\d{1,3}[.)]\s+(.*)$/);
    const kind = ul ? 'ul' : ol ? 'ol' : null;
    if (kind) { if (list !== kind) { close(); out.push(`<${kind} class="fm-list">`); list = kind; } out.push(`<li>${inline((ul || ol)[1])}</li>`); continue; }
    close();
    out.push(line.trim() ? `<span class="fm-line">${inline(line)}</span>` : '<span class="fm-gap"></span>');
  }
  close();
  return out.join('');
}
// Для шаблонов html``: уже безопасный HTML
export const formatted = (text) => raw(`<span class="fm">${formatHtml(text)}</span>`);
// Текст без разметки — для превью в списке диалогов и уведомлений
export const plainText = (text) => String(text || '').replace(/\|\|([^|]+)\|\|/g, '••••').replace(/\{\{([^}]+)\}\}/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|__|~~|`/g, '').replace(/(^|\s)\*([^*]+)\*/g, '$1$2');
