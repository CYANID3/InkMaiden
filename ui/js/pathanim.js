// Путь файла одной картинкой, анимацией по кругу: откуда берётся → что с ним делает программа → «Готовое» → читалка.
// Видно главное: оригинал остаётся на месте, готовая копия - тоже, на читалку уходит ещё одна копия.
// Варианты: books - книга получает обложку и имя; manga - том сжимается; inplace - книги лежат на самой читалке:
// готовая встаёт на место исходной, исходная уходит в «Бэкапы».
// При «уменьшить движение» в Windows - сразу итоговая картинка, подписи шагов - списком.
import { h, icon } from './ui.js';

const STEPS = {
  books: [
    'Программа берёт копию книги - оригинал остаётся в вашей папке',
    'Добавляет обложку и понятное имя',
    'Готовая книга ложится в «Готовое» и хранится там',
    'Копия готовой книги уходит на читалку',
    'Итог: оригинал, готовая книга и книга на читалке - каждая на своём месте'],
  manga: [
    'Программа берёт копию тома - оригинал остаётся в вашей папке',
    'Сжимает страницы под экран читалки - том становится легче',
    'Готовый том ложится в «Готовое» и хранится там',
    'Копия готового тома уходит на читалку',
    'Итог: оригинал, готовый том и том на читалке - каждый на своём месте'],
  inplace: [
    'Книга лежит на самой читалке - программа берёт её копию',
    'Добавляет обложку',
    'Готовая книга ложится в «Готовое» на компьютере',
    'Готовая встаёт на место исходной, исходная - в «Бэкапы» на компьютере',
    'Итог: на читалке одна книга - готовая, без второй копии'],
};

/**
 * kind: books | manga | inplace
 * names: { src, ready, reader } - подписи под остановками (папки), необязательно
 */
export function pathAnim(kind = 'books', names = {}) {
  const k = STEPS[kind] ? kind : 'books', manga = k === 'manga';
  const cover = () => h('i', { class: 'pa-cv' }, h('b', {}, manga ? 'Том 1' : 'Солярис'), h('small', {}, manga ? '' : 'Станислав Лем'));
  const item = (cls, withCover, label) => h('span', { class: `pa-item ${cls}${manga ? ' manga' : ''}`, 'aria-hidden': 'true' }, label || (manga ? 'CBZ' : 'FB2'), withCover ? cover() : null);
  const station = (cls, ic, title, sub) => [h('span', { class: `pa-tile ${cls}`, 'aria-hidden': 'true', html: ic ? icon(ic) : '' }),
    h('span', { class: `pa-cap ${cls}` }, h('b', {}, title), h('small', {}, sub))];
  const inplace = k === 'inplace';
  return h('figure', { class: `pathanim pa-${k}`, role: 'img', 'aria-label': STEPS[k].join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, STEPS[k].map((t, i) => h('span', { class: `pa-step s${i + 1}` }, i < 4 ? h('i', {}, String(i + 1)) : h('i', { class: 'ok', html: icon('check') }), t))),
    h('div', { class: 'pa-stage' },
      h('span', { class: 'pa-road', 'aria-hidden': 'true' }),
      inplace ? h('span', { class: 'pa-back', 'aria-hidden': 'true' }) : null,
      ...station('st1', inplace ? 'readers' : 'inbox', inplace ? 'На читалке' : 'Ваша папка', names.src || (inplace ? 'исходная книга' : 'оригинал не меняется')),
      ...station('st2 bench', 'wand', 'Обработка', '«Сохранить в папку»'),
      ...station('st3', 'folder', 'Готовое', names.ready || 'копия на компьютере'),
      inplace ? station('st4 bak', 'folder', 'Бэкапы', 'исходная - на компьютере') : station('st4 reader', 'readers', 'На читалке', names.reader || '«На читалку»'),
      h('span', { class: 'pa-tag t1', 'aria-hidden': 'true' }, manga ? '−58 %' : '+ обложка'),
      manga ? h('span', { class: 'pa-tag t2', 'aria-hidden': 'true' }, '120 МБ → 50 МБ') : inplace ? null : h('span', { class: 'pa-tag t2', 'aria-hidden': 'true' }, '+ имя «Автор — Название»'),
      item('orig', false),
      item('a', true),
      item('b', true)));
}
