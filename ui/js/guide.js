// «Как пользоваться» - руководство внутри программы, на весь экран как обычный раздел: слева главы,
// справа текст, анимация пути файла и крупные снимки нужной части экрана (щелчок - во весь экран).
// Порядок в каждой главе один: вступление → анимация (если есть) → снимки → шаги → подсказка.
// Цифры на снимках совпадают с номерами шагов. Открывается из приветствия, значком «?» вверху и из «Настройки» → «Как пользоваться»;
// закрывается кнопкой «Закрыть» (она всегда на виду) или Esc - и возвращает туда, где человек был.
import { h, icon, maidy, dialog } from './ui.js';
import { pathAnim, sendAnim, deskAnim, devAnim } from './pathanim.js';

const shot = (name, alt) => h('button', { class: 'gd-shot', type: 'button', title: 'Открыть крупнее', onclick: () => zoom(name, alt) },
  h('img', { src: `img/guide/${name}.jpg`, alt, loading: 'lazy', decoding: 'async' }), h('span', { class: 'gd-zoom', html: icon('search') }));
const steps = (list, start = 1) => h('ol', { class: 'gd-steps', start, style: { counterReset: `gd ${start - 1}` } }, list.map(t => h('li', {}, t)));
const tip = (t, ic = 'info') => h('p', { class: 'gd-tip' }, h('span', { html: icon(ic) }), h('span', {}, t));
const lead = t => h('p', { class: 'gd-lead' }, t);

/** снимок во весь экран; щелчок или Esc - назад */
function zoom(name, alt) {
  const el = h('div', { class: 'gd-lightbox', role: 'dialog', 'aria-label': alt, onclick: () => close() }, h('img', { src: `img/guide/${name}.jpg`, alt }), h('span', {}, 'Щёлкните, чтобы закрыть'));
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const close = () => { document.removeEventListener('keydown', key, true); el.remove(); };
  document.addEventListener('keydown', key, true);
  document.querySelector('.guide-page').append(el);
}

/** главы: [id, заголовок, () => содержимое] */
const CHAPTERS = [
  ['start', 'С чего начать', () => [
    lead('Программа готовит книги, мангу, обои и иконку сна для вашей PocketBook и записывает их на читалку. Ваши файлы при этом не меняются.'),
    shot('start-top', 'Верх окна: читалка и папка с книгами'),
    steps(['Подключите читалку кабелем - она появится справа вверху.', 'Выберите папку, куда вы скачиваете книги.']),
    shot('start-bottom', 'Низ окна: «Сохранить в папку» и «На читалку»'),
    steps(['Нажмите «Сохранить в папку» - программа добавит обложки и названия.', 'Нажмите «На читалку» - откроется «Отправка». Там нажмите «Проверить и записать».'], 3),
    tip('В конце нажмите «Безопасно извлечь» и перезагрузите читалку - так она увидит новые книги.', 'readers')]],
  ['paths', 'Откуда и куда', () => [
    lead('У каждого файла три места. Программа всегда работает с копией - оригинал остаётся там, где был.'),
    pathAnim('books'),
    steps(['Ваша папка - куда вы скачиваете книги. Её программа только читает.',
      'Готовое - папка на компьютере. Сюда «Сохранить в папку» кладёт книги с обложками. Они хранятся здесь, даже когда читалка не подключена.',
      'На читалке - папка на самой читалке. Сюда «Отправка» записывает копию готового.']),
    tip('Поменять папки можно в «Настройки» → «Папки»: там они стоят в том же порядке - откуда, готовое, на читалке.', 'folder')]],
  ['books', 'Книги и обложки', () => [
    lead('Книги получают обложку, понятное имя «Автор — Название» и правильные данные - их видно в библиотеке читалки.'),
    pathAnim('books'),
    shot('books', 'Раздел «Книги»: список и выбранная книга справа'),
    steps(['Щёлкните книгу в списке - справа появятся её данные.', 'Справа - обложка. Её вид выбирается под ней.', '«Открыть книгу» - поправить название, автора, серию или текст.']),
    tip('Готово? «Сохранить в папку» внизу - и книги лягут в «Готовое».', 'check')]],
  ['inplace', 'Книги с самой читалки', () => [
    lead('Если книги лежат прямо на читалке - например, приходят туда из Dropbox, - готовая книга встаёт на место исходной. Второй копии не будет.'),
    pathAnim('inplace'),
    steps(['Выберите папку на читалке как обычную папку с книгами - программа сама это заметит.',
      'Над списком появится плашка: там можно оставить имена как есть или сделать «Автор — Название».',
      '«На читалку» заменит книги на месте. Исходные сохранятся на компьютере, в «Бэкапах».']),
    tip('Оставьте имена как есть - тогда заметки, закладки и место чтения сохранятся.', 'check')]],
  ['manga', 'Манга и комиксы', () => [
    lead('Страницы подгоняются под экран вашей читалки - тома становятся в 2-3 раза легче, а читать их так же удобно.'),
    pathAnim('manga'),
    shot('comics', 'Раздел «Комиксы»: серия и насколько сжимать'),
    steps(['Выберите папку с мангой или комиксами.', 'Справа - выбранный том или серия: манга это или комикс и куда ляжет на читалке.', '«Насколько сжимать» - выберите режим: у каждого видно, сколько будет весить том. Ниже - «Сравнить режимы» и сколько места освободится.', '«Сохранить в папку» - готовые тома лягут в «Готовое».'])]],
  ['wall', 'Обои', () => [
    lead('Своя картинка на экран выключенной читалки - точно по размеру экрана.'),
    pathAnim('wall'),
    shot('wallpapers', 'Раздел «Обои»: картинка в рамке экрана и масштаб'),
    steps(['Перетащите картинку в окно и подвиньте её мышью.', 'Масштаб и поворот - справа. Рамка показывает, что попадёт на экран.']),
    tip('«Сохранить» внизу - и дальше «На читалку», как с книгами.', 'check')]],
  ['sleep', 'Иконка сна', () => [
    lead('Картинка, которую читалка показывает, когда засыпает. Лучше всего подходят чёрные рисунки на белом фоне.'),
    pathAnim('sleep'),
    shot('sleep', 'Раздел «Иконка сна»: читалка с иконкой и настройки справа'),
    steps(['«Выбрать картинку» - или перетащите её в окно. Однотонный фон программа уберёт сама.',
      'Вертикальный и горизонтальный экран настраиваются отдельно - переключатель внизу.',
      '«Место» - куда на экране поставить иконку.']),
    tip('«Сохранить», затем «На читалку». Чтобы читалка показала новую иконку, перезагрузите её.', 'moon')]],
  ['desk', 'Рабочий стол', () => [
    lead('Какие приложения видны в разделе «Приложения» на читалке: спрятать лишние, вернуть, поставить свои. Пока вы не записали изменения, читалка не меняется.'),
    deskAnim(),
    steps(['Выключите переключатель - значок спрячется. Само приложение не удаляется, вернуть можно тем же переключателем.',
      '«Установить» добавляет своё приложение (файл .app) - у него тоже появится значок.',
      '«На читалку» внизу - изменения попадут в «Отправку». Запишите их и перезагрузите читалку.']),
    tip('Библиотеку и Настройки спрятать нельзя. «Вернуть» вверху возвращает прежний или заводской рабочий стол.', 'grid')]],
  ['reader', 'Страница читалки', () => [
    lead('Щелчок по читалке справа вверху открывает её страницу: память, библиотека и настройки самой читалки.'),
    devAnim(),
    steps(['Подключите читалку кабелем и выберите на ней «Связь с ПК» - программа её узнает сама.',
      'Память: что сколько места занимает. «На читалке сейчас» - книги, что читаются, и настройки.',
      'Перед тем как вынуть кабель, нажмите «Безопасно извлечь».']),
    tip('Процессор, прошивка и другое техническое - под «Подробнее».', 'readers')]],
  ['upload', 'Запись на читалку', () => [
    lead('Кнопка «На читалку» в любом разделе складывает готовое в «Отправку». Всё ждёт здесь, а перед записью программа показывает, что новое, что уже есть и что заменится.'),
    sendAnim(),
    shot('uploads', 'Раздел «Отправка»: сводка и список'),
    steps(['Сверху - сколько это весит и хватит ли места на читалке.', 'Список - что и в какую папку запишется.']),
    shot('uploads-bottom', 'Низ окна: «Проверить и записать»'),
    steps(['«Проверить и записать» - покажу, что запишется. То, что уже есть, повторно не копируется.'], 3),
    tip('После записи - «Безопасно извлечь» и перезагрузите читалку.', 'readers')]],
  ['faq', 'Частые вопросы', () => [
    h('dl', { class: 'gd-faq' },
      h('dt', {}, 'Мои файлы не испортятся?'), h('dd', {}, 'Нет. Программа берёт копию, а свои файлы вы найдёте там же, где оставили.'),
      h('dt', {}, 'Почему на читалке две одинаковые книги?'), h('dd', {}, 'Так бывало, если книги лежат на самой читалке, а готовые записались в другую папку. Сейчас программа это замечает и заменяет книги на месте.'),
      h('dt', {}, 'Сохранятся ли заметки и закладки?'), h('dd', {}, 'Да, если книга остаётся под тем же именем и в той же папке. Читалка помнит их по месту файла.'),
      h('dt', {}, 'Где копии заменённых книг?'), h('dd', {}, 'На компьютере, в «Бэкапах» читалки. Открыть: «Настройки» → ваша читалка → «Открыть «Бэкапы»».'),
      h('dt', {}, 'Читалка не видит новые книги'), h('dd', {}, 'Нажмите «Безопасно извлечь» и перезагрузите читалку - она перечитает библиотеку.'),
      h('dt', {}, 'Как обновить программу?'), h('dd', {}, 'Когда выйдет новая версия, вверху появится кнопка «Обновить». Настройки и работы останутся.'))]],
];

/** открыть руководство (chapter - id главы) */
// «Как пользоваться» ведёт себя как раздел: щелчок по любому разделу сверху его закрывает,
// а пока он открыт - подсвечен значок «?», а не раздел под ним
let closeNow = null;
export const close = () => { if (closeNow) closeNow(true); };
/** значок «?» сверху: открыть руководство или, если открыто, вернуться в раздел */
export const toggle = ctx => { if (closeNow) closeNow(); else open(ctx); };
export function open(ctx, chapter = 'start') {
  const host = document.querySelector('#main') ? document.querySelector('#main').parentNode : document.body;
  if (closeNow) closeNow();
  const old = document.querySelector('.guide-page'); if (old) old.remove();
  let cur = Math.max(0, CHAPTERS.findIndex(c => c[0] === chapter));
  const el = h('section', { class: 'guide-page', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Как пользоваться' });
  // закрытие - коротким растворением (при «уменьшить движение» - сразу)
  const marked = [...document.querySelectorAll('.nav-item[aria-current], #cur[aria-current]')];
  marked.forEach(x => x.removeAttribute('aria-current'));
  const qBtn = document.querySelector('.nav-item[data-id="guide"]'); if (qBtn) qBtn.setAttribute('aria-current', 'page');
  const close = (keepNav) => { if (closeNow !== close) return; closeNow = null; document.removeEventListener('keydown', key); ro.disconnect();
    if (qBtn) qBtn.removeAttribute('aria-current'); if (keepNav !== true) marked.forEach(x => x.isConnected && x.setAttribute('aria-current', 'page'));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.remove(); return; }
    el.classList.add('closing'); setTimeout(() => el.remove(), 160); };
  const key = e => { if (e.key === 'Escape') close(); };
  const go = i => { cur = i; draw(); };
  // шапка и список глав строятся один раз: при смене главы меняется только текст справа,
  // а подсветка текущей главы плавно переезжает (.gd-pill)
  const pill = h('span', { class: 'gd-pill', 'aria-hidden': 'true' });
  const btns = CHAPTERS.map(([, t], i) => h('button', { onclick: () => go(i) }, h('i', {}, String(i + 1)), t));
  const nav = h('nav', { class: 'gd-nav', 'aria-label': 'Главы' }, pill, btns);
  const body = h('article', { class: 'gd-body' });
  const movePill = () => { const b = btns[cur]; if (!b || !b.offsetHeight) return;
    Object.assign(pill.style, { transform: `translate(${b.offsetLeft}px, ${b.offsetTop}px)`, width: `${b.offsetWidth}px`, height: `${b.offsetHeight}px` }); };
  el.append(
    h('header', { class: 'gd-head' }, maidy('read', 'gd-mz'),
      h('div', {}, h('h1', {}, 'Как пользоваться'), h('p', {}, 'Коротко и с картинками: откуда берутся файлы, куда сохраняются и как попадают на читалку.')),
      h('button', { class: 'btn gd-close', title: 'Закрыть (Esc)', onclick: close }, h('span', { html: '×' }), 'Закрыть')),
    h('div', { class: 'gd-wrap' }, nav, body));
  const draw = () => {
    const [, title, chapter] = CHAPTERS[cur], prev = CHAPTERS[cur - 1], next = CHAPTERS[cur + 1];
    btns.forEach((b, i) => { if (i === cur) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
    movePill();
    body.replaceChildren(
          h('div', { class: 'gd-inner' },
            h('h2', {}, h('span', {}, `${cur + 1}`), title), ...chapter(ctx),
            h('div', { class: 'gd-foot' },
              prev ? h('button', { class: 'btn', onclick: () => go(cur - 1) }, `← ${prev[1]}`) : h('span'),
              next ? h('button', { class: 'btn primary', onclick: () => go(cur + 1) }, `Дальше: ${next[1]} →`)
                : h('button', { class: 'btn primary', onclick: close }, 'Понятно, закрыть'))));
    body.scrollTop = 0;
  };
  const ro = new ResizeObserver(() => { pill.classList.add('still'); movePill(); requestAnimationFrame(() => pill.classList.remove('still')); }); ro.observe(nav);
  closeNow = close;
  draw(); host.append(el); document.addEventListener('keydown', key);
  pill.classList.add('still'); movePill(); requestAnimationFrame(() => pill.classList.remove('still'));
}

/** подсказка прямо в разделе: тот же путь файла анимацией и пара строк; «Подробнее» - глава руководства */
const HINT = {
  books: ['Как книга попадает на читалку', ['Программа берёт копию книги - ваш файл не меняется.', '«Сохранить в папку» добавляет обложку и имя и кладёт книгу в «Готовое».', '«На читалку» записывает копию готовой книги на читалку.'], 'books'],
  inplace: ['Книги лежат на самой читалке', ['Программа берёт копию книги с читалки и добавляет обложку.', 'Готовая книга хранится в «Готовом» на компьютере.', '«На читалку» ставит её на место исходной, исходная - в «Бэкапы».'], 'inplace'],
  manga: ['Как том попадает на читалку', ['Программа берёт копию тома - ваш файл не меняется.', '«Сохранить» сжимает страницы под экран читалки и кладёт том в «Готовое».', '«На читалку» записывает копию готового тома на читалку.'], 'manga'],
};
export function hint(ctx, kind = 'books', names = {}, more = null) {
  const [title, lines, chapter] = HINT[kind] || HINT.books;
  return dialog(close => h('div', { class: 'dlg gd-hint' },
    h('h2', {}, title), pathAnim(kind, names), steps(lines),
    h('div', { class: 'dlg-foot' },
      h('button', { class: 'btn quiet', onclick: () => { close(); open(ctx, chapter); } }, 'Подробнее в «Как пользоваться»'),
      more ? h('button', { class: 'btn quiet', onclick: () => { close(); more(); } }, 'Что во что превращается') : null,
      h('span', { class: 'grow' }),
      h('button', { class: 'btn primary', autofocus: true, onclick: () => close() }, 'Понятно'))));
}

/** «?» раздела без своей анимации пути (обои, иконка сна, читалка, папки): заголовок, картинка (если есть), пара строк, «Подробнее» */
export function about(ctx, { title, lines = [], chapter = null, art = null, more = null }) {
  return dialog(close => h('div', { class: 'dlg gd-hint' },
    h('h2', {}, title), art, lines.length ? steps(lines) : null, more,
    h('div', { class: 'dlg-foot' },
      chapter ? h('button', { class: 'btn quiet', onclick: () => { close(); open(ctx, chapter); } }, 'Подробнее в «Как пользоваться»') : null,
      h('span', { class: 'grow' }),
      h('button', { class: 'btn primary', autofocus: true, onclick: () => close() }, 'Понятно'))));
}
