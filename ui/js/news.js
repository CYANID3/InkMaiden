// 1.21.1: «Что изменилось» после обновления - по шагам, каждый с анимацией; в конце - просьба проверить настройки.
// Пока настройки не открыты, на значке настроек горит точка (config.checkSettings = версия).
import { h, icon, dialog, maidy } from './ui.js';
import { filesAnim, tidyAnim, writeAnim, sendAnim, dupsAnim, epubAnim } from './pathanim.js';

/** что показать после обновления на эту версию; нет записи - только короткое «Готово, я обновилась» */
const NEWS = {
  '1.23': [
    ['EPUB для другой читалки', 'Книгу в FB2 или TXT я теперь умею переводить в EPUB: «Книги» → книга → «Сделать EPUB». Главы, сноски, картинки и обложка переносятся, можно встроить шрифт. Копия ложится в папку «Для другой читалки», ваш файл не меняется.', epubAnim],
  ],
  '1.22': [
    ['Повторы книг', 'Я нахожу книги, которые лежат в нескольких копиях - на читалке и в библиотеке. Оставить предлагаю ту, что вы читаете; лишнее с читалки сначала копирую в «Бэкапы». На странице читалки - «Порядок на читалке», в «Книгах» - отбор «Повторы».', dupsAnim],
    ['Папки «Не трогать»', 'Если папка нужна другому приложению (например, polkio), отметьте её «Не трогать» - на странице читалки или в окне «Навести порядок». Я ничего не буду в ней переносить и убирать.', tidyAnim],
  ],
  '1.21': [
    ['Папки теперь по-русски', 'Я сама переложила всё в четыре папки: «Библиотека», «Читалки», «Бэкапы» и «Служебное». Ничего не потерялось, а старое «Готовое» лежит в «Бэкапы\\Старое готовое».', filesAnim],
    ['Книги на читалке - в любых папках', 'Теперь я вижу книги и мангу во всех папках читалки. Если они разбросаны, предложу разложить их по «Книги», «Манга» и «Комиксы» - сначала покажу, как было и как станет.', tidyAnim],
    ['Запись: сначала проверка', 'Кнопка на странице «На читалку» называется «Проверить и записать». После проверки она становится «Записать на читалку» - и записывает только новое.', writeAnim],
    ['Всё собирается в одном месте', 'Книги, манга, заставки, иконка сна, шрифты и рабочий стол - всё ждёт на странице «На читалку» и уходит одной записью.', sendAnim],
  ],
};
export const newsFor = v => NEWS[mm(v)] || null;
const mm = v => String(v || '').split('.').slice(0, 2).join('.');
const num = v => String(v || '').split('.').slice(0, 2).map(Number);
const newer = (a, b) => { const [x1, y1] = num(a), [x2, y2] = num(b); return x1 > x2 || (x1 === x2 && y1 > y2); };
/** 1.22: что показать при переходе prev → cur: шаги всех пропущенных версий (старые - первыми);
 *  settings - была ли среди них 1.21 (папки программы переехали - просим проверить настройки) */
export function newsFrom(prev, cur) {
  const vs = Object.keys(NEWS).filter(v => newer(v + '.0', prev) && !newer(v + '.0', cur)).sort((a, b) => newer(a + '.0', b + '.0') ? 1 : -1);
  return { list: vs.flatMap(v => NEWS[v]), settings: vs.includes('1.21') };
}

/** окно по шагам; open() - открыть настройки. Последний шаг - «Проверьте настройки» */
export function showNews(ctx, version, openSettings, prev) {
  const N = prev ? newsFrom(prev, version) : { list: newsFor(version) || [], settings: mm(version) === '1.21' };
  const list = N.list; if (!list.length) return Promise.resolve();
  let i = 0;
  return dialog(close => {
    const box = h('div', { class: 'dlg gd-hint news-dlg' });
    const total = list.length + (N.settings ? 1 : 0);
    const dots = () => h('div', { class: 'news-dots', 'aria-hidden': 'true' }, Array.from({ length: total }, (_, k) => h('i', { class: k === i ? 'on' : k < i ? 'done' : '' })));
    const draw = () => {
      const last = N.settings && i === list.length, end = i === total - 1;
      box.classList.toggle('short', last); // слайд «Проверьте настройки» без анимации - окно по содержимому
      box.replaceChildren(...[
        h('div', { class: 'news-top' }, h('small', { class: 'hint' }, `Что изменилось${prev ? '' : ` в ${version}`} · ${i + 1} из ${total}`), dots()),
        last ? h('div', { class: 'mz-head news-last' }, maidy('ask', 'mz-bob'), h('div', {}, h('h2', {}, 'Пожалуйста, проверьте настройки'),
            h('p', { style: { margin: '6px 0 0' } }, 'Папки программы переехали. Загляните в «Настройки» → «Папки»: там должны быть ваши папки, а библиотека - в «Библиотека». Если что-то указано не так - поправьте там же.'),
            h('p', { class: 'hint', style: { margin: '8px 0 0' } }, 'Пока вы не откроете настройки, на их значке вверху справа будет гореть точка.')))
          : [h('h2', {}, list[i][0]), h('p', { class: 'news-text' }, list[i][1]), list[i][2]()],
        h('div', { class: 'dlg-foot' },
          i > 0 ? h('button', { class: 'btn quiet', onclick: () => { i--; draw(); } }, 'Назад') : h('button', { class: 'btn quiet', onclick: () => { if (N.settings) { i = list.length; draw(); } else close(); } }, 'Пропустить'),
          h('span', { class: 'grow' }),
          last ? [h('button', { class: 'btn', onclick: () => close() }, 'Позже'),
              h('button', { class: 'btn primary', autofocus: true, onclick: () => { close(); openSettings(); } }, h('span', { html: icon('settings') }), 'Открыть настройки')]
            : end ? h('button', { class: 'btn primary', autofocus: true, onclick: () => close() }, 'Понятно')
            : h('button', { class: 'btn primary', autofocus: true, onclick: () => { i++; draw(); } }, 'Дальше'))].flat());
      const b = box.querySelector('.btn.primary'); if (b) setTimeout(() => b.focus({ preventScroll: true }), 30);
    };
    draw();
    return box;
  });
}
