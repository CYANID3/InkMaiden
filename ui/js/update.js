// Обновление программы: проверка последнего выпуска на GitHub, сообщение и установка в один щелчок.
// Проверка - при запуске (не чаще раза в 12 часов, можно выключить в «Настройках») и по кнопке в «Настройках».
import { call, on, openUrl } from './api.js';
import { $, h, icon, toast, dialog, size, maidy } from './ui.js';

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

// текст выпуска - без картинок, HTML и ссылок: абзацы, списки и подзаголовки (кроме общего «Главное…»)
const inline = t => t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();
function notesView(md) {
  const out = []; let ul = null, para = [];
  // «Как поставить…» - для страницы выпуска, в программе это не нужно
  const flush = () => { const t = para.join(' '); if (t && !/^как поставить/i.test(t)) out.push(h('p', {}, t)); para = []; };
  const text = String(md || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '') // HTML: картинки, комментарии
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(), li = l.match(/^[-*•]\s+(.*)/), hd = l.match(/^#+\s*(.*)/);
    if (li) { flush(); if (!ul) out.push(ul = h('ul')); ul.append(h('li', {}, inline(li[1]))); continue; }
    ul = null;
    if (!l) { flush(); continue; }
    if (hd) { flush(); if (!/^главное/i.test(hd[1])) out.push(h('h4', {}, inline(hd[1]))); continue; }
    para.push(inline(l));
  }
  flush();
  return out.filter(e => e.textContent.trim());
}

// версии: 1.19.22 < 1.19.23
const ver = v => String(v || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
const newerThan = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

/** после обновления: окно Мэйди «Готово, теперь версия X» - один раз */
export async function greet(ctx) {
  const cur = ctx.info.version, prev = ctx.config.lastVersion;
  const just = await call('update_done').catch(() => false);
  if (prev !== cur) await ctx.set('lastVersion', cur).catch(() => {});
  if (!just && !(prev && newerThan(cur, prev))) return;
  const page = () => openUrl(`${PAGE}/tag/${cur}`).catch(e => toast(String(e)));
  // как приветствие при первом запуске: страница под верхней панелью, без затемнения; закрывается кнопкой или Esc
  const host = $('#main').parentNode; if (!host || $('.welcome-page', host)) return;
  const row = (title, sub) => h('li', { class: 'wl-step ok' }, h('span', { class: 'wl-n', 'aria-hidden': 'true', html: icon('check') }),
    h('div', { class: 'wl-t' }, h('b', {}, title), sub ? h('small', {}, sub) : null));
  const d = ctx.cur && ctx.cur();
  const el = h('section', { class: 'welcome-page upd-page', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'ud-title' });
  const close = () => { document.removeEventListener('keydown', esc); el.remove(); document.body.classList.remove('welcoming'); };
  const esc = e => { if (e.key === 'Escape') close(); };
  el.append(h('div', { class: 'wl-card' },
    h('div', { class: 'wl-main' },
      h('h1', { id: 'ud-title' }, 'Готово, я обновилась!'),
      h('p', { class: 'wl-lead' }, `Теперь у вас версия ${cur}. Можно пользоваться как раньше.`),
      h('ol', { class: 'wl-steps' }, [row('Настройки на месте', 'папки, тема и выбранные читалки'),
          row('Книги, манга и готовое на месте', 'ничего не нужно сохранять заново'),
          row(d ? `${d.name} - ${d.connected ? 'подключена' : 'подключится, когда вставите кабель'}` : 'Читалка', d ? null : 'подключите кабелем, когда понадобится')]),
      h('div', { class: 'wl-foot' },
        h('button', { class: 'btn primary wl-go', onclick: close }, 'Продолжить'),
        h('button', { class: 'btn quiet', onclick: page }, 'Что нового'))),
    h('div', { class: 'wl-art', 'aria-hidden': 'true' }, maidy('cheer', 'mz-breathe mz-pop'))));
  host.append(el); document.addEventListener('keydown', esc);
  document.body.classList.add('welcoming'); // как у приветствия: верхняя панель неактивна, пока экран открыт
  setTimeout(() => { const b = $('.wl-go', el); if (b) b.focus({ preventScroll: true, focusVisible: false }); }, 50);
}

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
      r.asset ? h('button', { class: 'btn primary', autofocus: true, onclick: install }, h('span', { html: icon('upload') }), 'Обновить')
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
    const notes = notesView(r.notes);
    body.append(
      h('p', {}, `Сейчас у вас ${r.current}. ${r.asset ? 'Настройки и работы останутся как есть.' : 'Скачать эту версию можно на странице выпусков.'}`),
      notes.length ? h('div', { class: 'upd-notes' }, h('b', {}, 'Что нового'), h('div', {}, ...notes)) : null);
    idle();
    return h('div', { class: 'dlg upd-dlg' }, h('h2', {}, `Доступна версия ${r.latest}`), body, foot);
  });
}
