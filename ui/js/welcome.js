// Приветствие Мэйди - страница поверх раздела (под верхней панелью), а не окно-диалог.
// Показывается при первом запуске: рядом с программой не было Config.json (или он был повреждён - тогда старый отложен).
// Три шага настройки: папка с книгами, папка с мангой и комиксами, читалка (видно, подключена ли); тема - сразу здесь.
// «Начать работу» или «Пропустить» записывают Config.json (welcomed) - дальше программа открывается как обычно.
import { $, h, fill, icon, maidy, toast } from './ui.js';
import { pickFolder } from './api.js';
import * as GUIDE from './guide.js';

/** opts.done({ books, comics }) - выбранные папки; страница закрывается сама */
export function welcome(ctx, done) {
  const host = $('#main').parentNode;
  let el = $('.welcome-page', host);
  if (el) return;
  el = h('section', { class: 'welcome-page', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'wl-title' });
  host.append(el);
  // пока открыто приветствие, верхняя панель неактивна: её нажатия ничего бы не дали
  document.body.classList.add('welcoming');
  const pick = { books: (ctx.config.books || {}).root || '', comics: (ctx.config.comics || {}).root || '' };
  const short = p => String(p).split(/[\\/]/).filter(Boolean).slice(-2).join('\\');
  const off = ctx.onDevices(() => el.isConnected && draw());

  const close = async finish => {
    off();
    try { await ctx.set('welcomed', true); } catch (e) { toast('Не удалось записать настройки: ' + (e.message || e)); }
    el.remove(); document.body.classList.remove('welcoming');
    if (done) done(finish ? pick : {});
  };
  const choose = async kind => {
    const p = await pickFolder(kind === 'books' ? 'Папка с книгами' : 'Папка с мангой и комиксами', pick[kind] || ctx.srcFor(kind) || undefined);
    if (p) { pick[kind] = p; draw(); }
  };
  const step = (n, title, state, okState, action) => h('li', { class: 'wl-step' + (okState ? ' ok' : '') },
    h('span', { class: 'wl-n', 'aria-hidden': 'true', html: okState ? icon('check') : '' }, okState ? null : String(n)),
    h('div', { class: 'wl-t' }, h('b', {}, title), h('small', { title: state }, state)),
    action);
  const theme = () => { const t = ctx.config.theme || document.documentElement.dataset.theme || 'light';
    return h('div', { class: 'seg', role: 'group', 'aria-label': 'Тема' }, [['light', 'Светлая'], ['dark', 'Тёмная'], ['auto', 'Как в Windows']].map(([v, l]) =>
      h('button', { type: 'button', 'aria-pressed': t === v, onclick: () => { ctx.setTheme(v); ctx.config.theme = v; draw(); ctx.set('theme', v).catch(() => {}); } }, l))); };

  function draw() {
    const d = ctx.cur(), conn = d && d.connected;
    const any = pick.books || pick.comics;
    fill(el, h('div', { class: 'wl-card' },
      h('div', { class: 'wl-main' },
        h('h1', { id: 'wl-title' }, 'Привет! Я Мэйди.'),
        h('p', { class: 'wl-lead' }, 'Книги с обложками, манга без лишнего веса, свои заставки и иконка сна - всё для вашей PocketBook в одном месте.'),
        h('ol', { class: 'wl-steps' },
          step(1, 'Папка с книгами', pick.books ? short(pick.books) : 'куда вы скачиваете FB2, EPUB, TXT', !!pick.books,
            h('button', { class: 'btn' + (pick.books ? '' : ' primary'), onclick: () => choose('books') }, pick.books ? 'Другая…' : 'Выбрать')),
          step(2, 'Папка с мангой и комиксами', pick.comics ? short(pick.comics) : 'можно пропустить, если комиксов нет', !!pick.comics,
            h('button', { class: 'btn' + (pick.comics || !pick.books ? '' : ' primary'), onclick: () => choose('comics') }, pick.comics ? 'Другая…' : 'Выбрать')),
          step(3, 'Читалка', conn ? `${d.name} подключена - я её запомнила` : d ? `${d.name} - подключится, когда вставите кабель` : 'подключите кабелем и выберите на ней «Связь с ПК». Можно и позже', !!conn, null)),
        h('div', { class: 'wl-theme' }, h('span', {}, 'Тема'), theme()),
        h('div', { class: 'wl-foot' },
          h('button', { class: 'btn primary wl-go', onclick: () => close(true) }, any ? 'Начать работу' : 'Начать без папок'),
          h('button', { class: 'btn', onclick: () => GUIDE.open(ctx) }, h('span', { html: icon('help') }), 'Как пользоваться'),
          h('button', { class: 'btn quiet', onclick: () => close(false) }, 'Пропустить')),
        h('p', { class: 'wl-note' }, 'Книги и комиксы работают и без читалки. Приветствие можно открыть снова: «Настройки» → «О программе».')),
      h('div', { class: 'wl-art', 'aria-hidden': 'true' }, maidy('sit', 'mz-breathe mz-pop'))));
  }
  draw();
  setTimeout(() => { const b = $('.wl-step .btn', el); if (b) b.focus({ preventScroll: true }); }, 50);
}
