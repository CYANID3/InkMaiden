// 1.21.1: «Что изменилось» после обновления - по шагам, каждый с анимацией; в конце - просьба проверить настройки.
// Пока настройки не открыты, на значке настроек горит точка (config.checkSettings = версия).
import { h, icon, dialog, maidy } from './ui.js';
import { filesAnim, tidyAnim, writeAnim, sendAnim } from './pathanim.js';

/** что показать после обновления на эту версию; нет записи - только короткое «Готово, я обновилась» */
const NEWS = {
  '1.21': [
    ['Папки теперь по-русски', 'Я сама переложила всё в четыре папки: «Библиотека», «Читалки», «Бэкапы» и «Служебное». Ничего не потерялось, а старое «Готовое» лежит в «Бэкапы\\Старое готовое».', filesAnim],
    ['Книги на читалке - в любых папках', 'Теперь я вижу книги и мангу во всех папках читалки. Если они разбросаны, предложу разложить их по «Книги», «Манга» и «Комиксы» - сначала покажу, как было и как станет.', tidyAnim],
    ['Запись: сначала проверка', 'Кнопка на странице «На читалку» называется «Проверить и записать». После проверки она становится «Записать на читалку» - и записывает только новое.', writeAnim],
    ['Всё собирается в одном месте', 'Книги, манга, заставки, иконка сна, шрифты и рабочий стол - всё ждёт на странице «На читалку» и уходит одной записью.', sendAnim],
  ],
};
export const newsFor = v => NEWS[String(v || '').split('.').slice(0, 2).join('.')] || null;

/** окно по шагам; open() - открыть настройки. Последний шаг - «Проверьте настройки» */
export function showNews(ctx, version, openSettings) {
  const list = newsFor(version); if (!list) return Promise.resolve();
  let i = 0;
  return dialog(close => {
    const box = h('div', { class: 'dlg gd-hint news-dlg' });
    const total = list.length + 1;
    const dots = () => h('div', { class: 'news-dots', 'aria-hidden': 'true' }, Array.from({ length: total }, (_, k) => h('i', { class: k === i ? 'on' : k < i ? 'done' : '' })));
    const draw = () => {
      const last = i === list.length;
      box.replaceChildren(...[
        h('div', { class: 'news-top' }, h('small', { class: 'hint' }, `Что изменилось в ${version} · ${i + 1} из ${total}`), dots()),
        last ? h('div', { class: 'mz-head news-last' }, maidy('ask', 'mz-bob'), h('div', {}, h('h2', {}, 'Пожалуйста, проверьте настройки'),
            h('p', { style: { margin: '6px 0 0' } }, 'Папки программы переехали. Загляните в «Настройки» → «Папки»: там должны быть ваши папки, а библиотека - в «Библиотека». Если что-то указано не так - поправьте там же.'),
            h('p', { class: 'hint', style: { margin: '8px 0 0' } }, 'Пока вы не откроете настройки, на их значке вверху справа будет гореть точка.')))
          : [h('h2', {}, list[i][0]), h('p', { class: 'news-text' }, list[i][1]), list[i][2]()],
        h('div', { class: 'dlg-foot' },
          i > 0 ? h('button', { class: 'btn quiet', onclick: () => { i--; draw(); } }, 'Назад') : h('button', { class: 'btn quiet', onclick: () => { i = list.length; draw(); } }, 'Пропустить'),
          h('span', { class: 'grow' }),
          last ? [h('button', { class: 'btn', onclick: () => close() }, 'Позже'),
              h('button', { class: 'btn primary', autofocus: true, onclick: () => { close(); openSettings(); } }, h('span', { html: icon('settings') }), 'Открыть настройки')]
            : h('button', { class: 'btn primary', autofocus: true, onclick: () => { i++; draw(); } }, 'Дальше'))].flat());
      const b = box.querySelector('.btn.primary'); if (b) setTimeout(() => b.focus({ preventScroll: true }), 30);
    };
    draw();
    return box;
  });
}
