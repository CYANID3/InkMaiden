// Обновление программы: проверка последнего выпуска на GitHub, сообщение и установка в один щелчок.
// Проверка - при запуске (не чаще раза в 12 часов, можно выключить в «Настройках») и по кнопке в «Настройках».
import { call, on, openUrl } from './api.js';
import { $, h, icon, toast, dialog, size } from './ui.js';

const PAGE = 'https://github.com/CYANID3/InkMaiden/releases';
let last = null; // последний ответ проверки

/** проверить; silent - без сообщений, если обновления нет или нет связи */
export async function check(ctx, { silent = false } = {}) {
  let r;
  try { r = await call('update_check'); }
  catch (e) { if (!silent) toast(String(e)); return null; }
  last = r;
  try { await ctx.set('updateLast', Date.now()); } catch { /* не важно */ }
  badge(ctx, r.newer && (!silent || ctx.config.updateSkip !== r.latest) ? r : null);
  if (!silent) { if (r.newer) open(ctx, r); else toast(`Установлена последняя версия - ${r.current}`); }
  return r;
}

/** при запуске: тихо, если включено и давно не проверяли */
export function auto(ctx) {
  if (!ctx.behavior('updateCheck')) return;
  if (Date.now() - (ctx.config.updateLast || 0) < 12 * 3600e3) return;
  setTimeout(() => check(ctx, { silent: true }), 4000); // после запуска, чтобы не мешать открытию окна
}

/** кнопка «Обновление» в верхней панели, пока есть что ставить */
function badge(ctx, r) {
  const bar = $('.top-right'); if (!bar) return;
  let b = $('#upd', bar);
  if (!r) { if (b) b.remove(); return; }
  if (!b) { b = h('button', { class: 'upd', id: 'upd', type: 'button' }); bar.prepend(b); }
  b.title = `Доступна версия ${r.latest}: что нового и обновить`;
  b.replaceChildren(h('span', { html: icon('upload') }), h('b', {}, `Обновить до ${r.latest}`));
  b.onclick = () => open(ctx, r);
}

// текст выпуска - простым текстом: без разметки, картинок и ссылок в скобках
const plain = md => String(md || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/^#+\s*/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\n{3,}/g, '\n\n').trim();

/** окно: что нового, «Обновить» / «Позже» / «Пропустить эту версию» */
export function open(ctx, r = last) {
  if (!r) return;
  dialog(close => {
    const body = h('div', { class: 'upd-body' });
    const foot = h('div', { class: 'dlg-foot' });
    const page = () => openUrl(r.page || PAGE).catch(e => toast(String(e)));
    const idle = () => foot.replaceChildren(
      h('button', { class: 'btn quiet', onclick: async () => { await ctx.set('updateSkip', r.latest); badge(ctx, null); close(); } }, 'Пропустить эту версию'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn', onclick: () => close() }, 'Позже'),
      r.asset ? h('button', { class: 'btn primary', onclick: install }, h('span', { html: icon('upload') }), 'Обновить')
        : h('button', { class: 'btn primary', onclick: page }, 'Открыть страницу выпусков'));
    async function install() {
      const bar = h('div', { class: 'upd-bar' }, h('i')), txt = h('small', { class: 'hint' }, 'Скачиваю…');
      body.replaceChildren(h('p', {}, `Скачиваю версию ${r.latest}. Потом программа перезапустится.`), bar, txt);
      foot.replaceChildren(h('span', { class: 'grow' }), h('button', { class: 'btn', disabled: true }, 'Обновляю…'));
      const off = await on('update://progress', p => {
        const k = p.total ? p.done / p.total : 0; bar.firstChild.style.width = `${(k * 100).toFixed(1)}%`;
        txt.textContent = p.total ? `${size(p.done)} из ${size(p.total)}` : size(p.done);
        if (p.total && p.done >= p.total) txt.textContent = 'Перезапускаю…';
      });
      try { await call('update_install', { asset: r.asset }); }
      catch (e) {
        if (typeof off === 'function') off();
        body.replaceChildren(h('p', { class: 'upd-err' }, String(e)), h('p', { class: 'hint' }, 'Прежняя версия осталась на месте и работает как раньше.'));
        foot.replaceChildren(h('button', { class: 'btn quiet', onclick: page }, 'Страница выпусков'), h('span', { class: 'grow' }), h('button', { class: 'btn', onclick: () => close() }, 'Закрыть'));
      }
    }
    const notes = plain(r.notes);
    body.append(
      h('p', {}, `Сейчас у вас ${r.current}. ${r.asset ? 'Настройки и работы останутся как есть.' : 'Скачать эту версию можно на странице выпусков.'}`),
      notes ? h('div', { class: 'upd-notes' }, h('b', {}, 'Что нового'), h('div', {}, notes)) : null);
    idle();
    return h('div', { class: 'dlg upd-dlg' }, h('h2', {}, `Доступна версия ${r.latest}`), body, foot);
  });
}
