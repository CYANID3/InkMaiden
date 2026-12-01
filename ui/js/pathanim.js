// Путь файла одной картинкой: «Скачанное» → обработка → «Готовое» → читалка.
// Видно главное: оригинал остаётся на месте, готовая копия - тоже, на читалку уходит ещё одна копия.
// Варианты: books - книга получает обложку и имя; manga - том сжимается; inplace - книги лежат на самой читалке:
// готовая встаёт на место исходной, исходная уходит в «Бэкапы».
// Номера 1-2-3 у папок - те же, что у столбцов в «Настройки → Папки» (обработка - не папка, без номера).
// Движение: три круга по 12 с и остановка на итоговой картинке; кнопка в углу - пауза / смотреть снова
// (WCAG 2.2.2: движение дольше 5 с можно остановить). При «уменьшить движение» в Windows - сразу итог, шаги списком.
import { h, icon } from './ui.js';

const STEPS = {
  books: [
    'Программа берёт копию книги - оригинал остаётся в «Скачанном»',
    'Добавляет обложку и понятное имя',
    'Готовая книга ложится в «Готовое» и хранится там',
    'Копия готовой книги уходит на читалку',
    'Итог: оригинал, готовая книга и книга на читалке - каждая на своём месте'],
  manga: [
    'Программа берёт копию тома - оригинал остаётся в «Скачанном»',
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
const LOOPS = 3, T = 12000, END = 0.9; // круги, длина круга (как --pa-t), где остановиться: итоговая картинка
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * kind: books | manga | inplace
 * names: { src, ready, reader } - подписи под остановками (папки), необязательно
 */
export function pathAnim(kind = 'books', names = {}) {
  const k = STEPS[kind] ? kind : 'books', manga = k === 'manga', inplace = k === 'inplace';
  const cover = () => h('i', { class: 'pa-cv' }, h('b', {}, manga ? 'Том 1' : 'Солярис'), h('small', {}, manga ? '' : 'Станислав Лем'));
  const item = (cls, withCover, label) => h('span', { class: `pa-item ${cls}${manga ? ' manga' : ''}`, 'aria-hidden': 'true' }, label || (manga ? 'CBZ' : 'FB2'), withCover ? cover() : null);
  const station = (cls, ic, n, title, sub) => [h('span', { class: `pa-tile ${cls}`, 'aria-hidden': 'true', html: ic ? icon(ic) : '' }),
    h('span', { class: `pa-cap ${cls}` }, h('b', {}, n ? h('i', { class: 'pa-n' }, String(n)) : null, title), h('small', {}, sub))];
  const fig = h('figure', { class: `pathanim pa-${k}`, role: 'img', 'aria-label': STEPS[k].join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, STEPS[k].map((t, i) => h('span', { class: `pa-step s${i + 1}` }, i < 4 ? h('i', {}) : h('i', { class: 'ok', html: icon('check') }), t))),
    h('div', { class: 'pa-stage' },
      h('span', { class: 'pa-road', 'aria-hidden': 'true' }),
      inplace ? h('span', { class: 'pa-back', 'aria-hidden': 'true' }) : null,
      ...station('st1', inplace ? 'readers' : 'inbox', 1, 'Скачанное', names.src || (inplace ? 'на самой читалке' : 'оригинал не меняется')),
      ...station('st2 bench', 'wand', 0, 'Обработка', '«Сохранить в папку»'),
      ...station('st3', 'folder', 2, 'Готовое', names.ready || 'копия на компьютере'),
      ...(inplace ? station('st4 bak', 'folder', 0, 'Бэкапы', 'исходная - на компьютере') : station('st4 reader', 'readers', 3, 'На читалке', names.reader || 'папка на читалке')),
      h('span', { class: 'pa-tag', 'aria-hidden': 'true' }, manga ? 'легче на 58 %' : inplace ? '+ обложка' : '+ обложка и имя'),
      item('orig', false), item('a', true), item('b', true)));
  if (reduced()) return fig;
  // пауза / смотреть снова; после LOOPS кругов - стоп на итоге
  let timer = 0;
  const anims = () => fig.getAnimations({ subtree: true });
  const btn = h('button', { class: 'pa-ctl', type: 'button' });
  const draw = paused => { btn.replaceChildren(h('span', { html: icon(paused ? 'play' : 'pause') }), paused ? 'Смотреть снова' : 'Пауза');
    btn.setAttribute('aria-label', paused ? 'Показать анимацию снова' : 'Остановить анимацию'); fig.classList.toggle('paused', paused); };
  const stop = () => { clearTimeout(timer); draw(true); anims().forEach(a => { try { a.pause(); a.currentTime = END * T; } catch (e) {} }); };
  const play = () => { draw(false); anims().forEach(a => { try { a.currentTime = 0; a.play(); } catch (e) {} }); clearTimeout(timer); timer = setTimeout(stop, (LOOPS - 1 + END) * T); };
  btn.addEventListener('click', () => fig.classList.contains('paused') ? play() : stop());
  fig.append(btn); draw(false);
  // круги считаются с момента, когда картинку видно (вкладка «Папки» могла открыться не сразу)
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); requestAnimationFrame(play); } });
  requestAnimationFrame(() => fig.isConnected ? io.observe(fig) : setTimeout(() => io.observe(fig), 100));
  return fig;
}

/**
 * Несколько вариантов пути с переключателем над картинкой: [{ id, label, kind, names }].
 * value - выбранный id; onPick(id) - запомнить выбор (необязательно).
 */
export function pathAnimSwitch(variants, value, onPick) {
  let cur = variants.find(v => v.id === value) || variants[0];
  const slot = h('div', { class: 'pa-slot' });
  const seg = h('div', { class: 'seg pa-seg', role: 'tablist', 'aria-label': 'Чей путь показать' });
  const draw = () => {
    seg.replaceChildren(...variants.map(v => h('button', { role: 'tab', 'aria-selected': v === cur ? 'true' : 'false', 'aria-pressed': v === cur ? 'true' : 'false',
      onclick: () => { if (v === cur) return; cur = v; onPick && onPick(v.id); draw(); } }, v.label)));
    const f = pathAnim(cur.kind, cur.names); f.classList.add('im-in'); slot.replaceChildren(f);
  };
  draw();
  return h('div', { class: 'pa-switch' }, variants.length > 1 ? seg : null, slot);
}
