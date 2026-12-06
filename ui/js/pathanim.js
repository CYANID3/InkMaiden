// Путь файла одной картинкой: «Ваша папка» → обработка в библиотеке → «Библиотека» → читалка (1.20).
// Видно главное: ваш файл остаётся на месте, в библиотеке программы книга правится, на читалку уходит изменённая.
// Варианты: books - книга получает обложку и имя; manga - том сжимается; inplace - книги лежат на самой читалке:
// готовая встаёт на место исходной, исходная уходит в «Бэкапы».
// Номера 1-2-3 у папок - те же, что у столбцов в «Настройки → Папки» (обработка - не папка, без номера).
// Движение: три круга по 12 с и остановка на итоговой картинке; кнопка в углу - пауза / смотреть снова
// (WCAG 2.2.2: движение дольше 5 с можно остановить). При «уменьшить движение» в Windows - сразу итог, шаги списком.
import { h, icon } from './ui.js';

const STEPS = {
  books: [
    'Книга копируется в библиотеку программы - перетаскиванием или «Добавить». Ваш файл остаётся на месте',
    '«Подготовить»: обложка и понятное имя - прямо в библиотеке. Первый оригинал - в «Бэкапы»',
    'Изменённая книга лежит в библиотеке (Библиотека\\Книги) - её видно в списке',
    '«В очередь на читалку» и «Записать на читалку»: на читалку уходит уже изменённая',
    'Итог: ваш файл, книга в библиотеке и книга на читалке'],
  manga: [
    'Том копируется в библиотеку программы - перетаскиванием или «Добавить». Ваш файл остаётся на месте',
    '«Подготовить»: страницы сжимаются под экран читалки - прямо в библиотеке. Первый оригинал - в «Бэкапы»',
    'Сжатый том лежит в библиотеке (Библиотека\\Манга) - его видно в списке',
    '«В очередь на читалку» и «Записать на читалку»: на читалку уходит уже сжатый',
    'Итог: ваш файл, том в библиотеке и том на читалке'],
  wall: [
    'Откройте картинку - любую, программа её не меняет',
    'Рамка - ровно экран читалки; цвета подгоняются под e-ink',
    'Готовые заставки ложатся в «Мои работы» на компьютере',
    '«В очередь на читалку» → «На читалку» - и заставка на читалке',
    'Итог: картинка точно по экрану, выбрать её можно в настройках читалки'],
  sleep: [
    'Выберите рисунок - лучше чёрный контур на белом',
    'Фон убирается, линии становятся чёткими',
    'Готовая иконка - в «Мои работы», прежняя сохранится на компьютере',
    '«В очередь на читалку» → «На читалку» → записать и перезагрузить читалку',
    'Итог: засыпая, читалка покажет вашу иконку'],
  fonts: [
    'Шрифт - из набора InkMaiden или ваш файл TTF или OTF',
    'Проверка: русские буквы, жирный и курсив, покажет ли читалка',
    'Шрифт хранится в программе - набор и ваши, под одним именем',
    '«В очередь на читалку» → «На читалку» - файлы ложатся в system/fonts',
    'Итог: шрифт в меню шрифтов читалки, рядом со встроенными'],
  inplace: [
    'Книга лежит на самой читалке - программа берёт её копию',
    'Добавляет обложку',
    'Готовая книга хранится на компьютере, в библиотеке программы',
    'Готовая встаёт на место исходной, исходная - в «Бэкапы» на компьютере',
    'Итог: на читалке одна книга - готовая, без второй копии'],
};
const LOOPS = 3, T = 12000, T_SEND = 14000, END = 0.9; // круги, длина круга (как --pa-t), где остановиться: итоговая картинка
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * kind: books | manga | inplace
 * names: { src, ready, reader } - подписи под остановками (папки), необязательно
 */

/* 1.21.2: экран читалки в конце анимации - видно, что файлы уже на ней (новый - выделен) */
function readerScreen(kind) {
  const row = (cls, a, b) => h('span', { class: 'rs-row ' + cls }, h('i', { class: 'rs-cv' }), h('span', {}, h('b', {}, a), h('small', {}, b)));
  if (kind === 'manga') return h('span', { class: 'rs rs-grid', 'aria-hidden': 'true' }, h('em', {}, 'Библиотека'), h('span', { class: 'rs-tiles' }, h('i', { class: 'new' }, 'Том 1'), h('i'), h('i'), h('i')));
  if (kind === 'fonts') return h('span', { class: 'rs', 'aria-hidden': 'true' }, h('em', {}, 'Шрифт'), h('span', { class: 'rs-opt new' }, h('b', {}, 'Аа'), 'Ваш', h('i', { html: icon('check') })), h('span', { class: 'rs-opt' }, h('b', {}, 'Аа'), 'Georgia'), h('span', { class: 'rs-opt' }, h('b', {}, 'Аа'), 'PT Serif'));
  if (kind === 'send') return h('span', { class: 'rs rs-send', 'aria-hidden': 'true' }, h('em', {}, 'Записано'),
    [['books', 'Книга'], ['comics', 'Том'], ['wallpaper', 'Заставка'], ['moon', 'Иконка сна'], ['type', 'Шрифт'], ['grid', 'Рабочий стол']].map(([ic, t], i) => h('span', { class: `rs-ok k${i + 1}` }, h('span', { html: icon(ic) }), t, h('i', { html: icon('check') }))));
  return h('span', { class: 'rs', 'aria-hidden': 'true' }, h('em', {}, 'Библиотека'), row('new', 'Солярис', 'С. Лем'), row('', '', ''), row('', '', ''));
}
/* 1.21.2: кнопки, которые нажимает пользователь, и курсор - чтобы было видно, что и где нажимать */
const PRESS = { books: 'Подготовить', manga: 'Подготовить', inplace: 'Подготовить', wall: 'Сохранить', sleep: 'Сохранить', fonts: 'Добавить шрифт' };
function presses(k) {
  return [h('span', { class: 'pa-btn p1', 'aria-hidden': 'true' }, h('span', { html: icon(k === 'fonts' ? 'plus' : 'wand') }), PRESS[k]),
    h('span', { class: 'pa-btn p2', 'aria-hidden': 'true' }, h('span', { html: icon('apply') }), 'В очередь на читалку'),
    h('span', { class: 'pa-btn p3', 'aria-hidden': 'true' }, h('span', { html: icon('apply') }), 'Проверить и записать'),
    h('span', { class: 'pa-cur', 'aria-hidden': 'true', html: '<svg viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L10 19z" fill="#fff" stroke="#1B1B1A" stroke-width="1.6" stroke-linejoin="round"/></svg>' })];
}
export function pathAnim(kind = 'books', names = {}) {
  const k = STEPS[kind] ? kind : 'books', manga = k === 'manga', inplace = k === 'inplace', wall = k === 'wall', sleep = k === 'sleep', fonts = k === 'fonts', art = wall || sleep || fonts;
  // обложка готовой книги; у обоев и иконки сна - обработанная картинка поверх исходной
  // обои и иконка сна: картинка внутри - в редакторе она меняет вид (кадр под экран, серый; у иконки - белый фон)
  const pic = () => h('span', { class: 'pa-ph' }, sleep ? h('span', { class: 'pa-art', html: icon('moon') }) : fonts ? h('span', { class: 'pa-aa' }, 'Аа') : null);
  const cover = () => art ? null : h('i', { class: 'pa-cv' }, h('b', {}, manga ? 'Том 1' : 'Солярис'), h('small', {}, manga ? '' : 'С. Лем'));
  const item = (cls, withCover, label) => h('span', { class: `pa-item ${cls}${manga ? ' manga' : ''}`, 'aria-hidden': 'true' }, art ? pic() : label || (manga ? 'CBZ' : 'FB2'), withCover && !art ? cover() : null);
  const station = (cls, ic, n, title, sub) => [h('span', { class: `pa-tile ${cls}`, 'aria-hidden': 'true', html: ic ? icon(ic) : '' }),
    h('span', { class: `pa-cap ${cls}` }, h('b', {}, n ? h('i', { class: 'pa-n' }, String(n)) : null, title), h('small', {}, sub))];
  const fig = h('figure', { class: `pathanim pa-${k}`, role: 'img', 'aria-label': STEPS[k].join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, STEPS[k].map((t, i) => h('span', { class: `pa-step s${i + 1}` }, h('span', { class: 'pa-tx' }, i < 4 ? h('i', {}) : h('i', { class: 'ok', html: icon('check') }), t)))),
    h('div', { class: 'pa-stage' },
      h('span', { class: 'pa-road', 'aria-hidden': 'true' }),
      inplace ? h('span', { class: 'pa-back', 'aria-hidden': 'true' }) : null,
      ...(fonts ? station('st1', 'type', 0, 'Шрифт', 'набор или ваш TTF / OTF') : art ? station('st1', 'image', 0, wall ? 'Картинка' : 'Рисунок', 'ваш файл не меняется')
        : station('st1', inplace ? 'readers' : 'pc', 1, inplace ? 'Читалка' : 'Ваша папка', names.src || (inplace ? 'книга на самой читалке' : 'файл остаётся как был'))),
      ...(fonts ? station('stb bench', 'check', 0, 'Проверка', 'покажет ли читалка') : station('stb bench', 'wand', 0, art ? 'Редактор' : 'Обработка', art ? 'раздел «' + (wall ? 'Заставки' : 'Иконка сна') + '»' : 'прямо в библиотеке')),
      ...(fonts ? station('st3', 'folder', 0, 'Шрифты', 'в программе') : art ? station('st3', 'folder', 0, 'Мои работы', 'на компьютере') : station('st3', 'folder', 2, 'Библиотека', names.ready || (inplace ? 'копия на компьютере' : manga ? 'Библиотека\\Манга' : 'Библиотека\\Книги'))),
      ...(inplace ? station('st4 bak', 'folder', 0, 'Бэкапы', 'исходная - на компьютере') : station('st4 reader', 'readers', art ? 0 : 3, 'На читалке', fonts ? 'system/fonts' : art ? (wall ? 'папка заставок' : 'экран сна') : names.reader || 'папка на читалке')),
      h('span', { class: 'pa-tag', 'aria-hidden': 'true' }, manga ? 'легче на 58 %' : inplace ? '+ обложка' : wall ? 'точно под экран' : sleep ? 'фон убран' : fonts ? 'проверен' : '+ обложка и имя'),
      item('orig', false), item('a', true), item('b', true),
      manga || fonts || k === 'books' ? readerScreen(k) : null,
      ...presses(k)));
  return reduced() ? fig : controls(fig, T);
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


/** «Пауза / Продолжить / Ещё раз» у картинки fig; T - длина круга (как --pa-t в CSS), мс */
function controls(fig, T) {
  // Кнопка: «Пауза» → «Продолжить»; после LOOPS кругов - «Ещё раз». Остановка и запуск - плавные:
  // скорость всех анимаций картинки мягко сходит к нулю (или растёт от нуля), а не обрывается.
  // Кольцо вокруг значка - ход круга, это такая же CSS-анимация и тормозит вместе с картинкой.
  const ring = h('span', { class: 'pa-ring', html: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="trk" cx="12" cy="12" r="10.5"/><circle class="prg" cx="12" cy="12" r="10.5" pathLength="100"/></svg>' });
  const ics = ['pause', 'play', 'replay'].map(n => h('span', { class: `pa-i i-${n}`, html: icon(n) }));
  const lbl = h('span', { class: 'pa-lbl' }, 'Пауза');
  const btn = h('button', { class: 'pa-ctl', type: 'button', 'aria-label': 'Остановить анимацию' }, h('span', { class: 'pa-ic' }, ring, ...ics), lbl);
  fig.append(btn);
  const anims = () => fig.getAnimations({ subtree: true }).filter(a => typeof CSSAnimation === 'undefined' || a instanceof CSSAnimation);
  const target = (LOOPS - 1 + END) * T, SLOW = 700; // где остановиться (мс от начала) и за сколько затормозить
  let state = 'play', rate = 1, raf = 0, timer = 0;
  const say = (text, aria) => { btn.setAttribute('aria-label', aria);
    if (lbl.textContent === text) return;
    lbl.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-5px)' }], { duration: 110, easing: 'ease-in' })
      .onfinish = () => { lbl.textContent = text; lbl.animate([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.22,1,.36,1)' }); }; };
  const setState = st => { state = st; fig.dataset.st = st;
    say(st === 'play' ? 'Пауза' : st === 'paused' ? 'Продолжить' : 'Ещё раз', st === 'play' ? 'Остановить анимацию' : st === 'paused' ? 'Продолжить анимацию' : 'Показать анимацию ещё раз'); };
  // плавно сменить скорость: ease-out (быстро в начале, мягко в конце); done - по окончании
  const ramp = (to, ms, done) => { cancelAnimationFrame(raf); const from = rate, t0 = performance.now();
    const step = now => { const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3); rate = from + (to - from) * e;
      anims().forEach(a => { a.playbackRate = rate; }); if (k < 1) raf = requestAnimationFrame(step); else if (done) done(); };
    raf = requestAnimationFrame(step); };
  const now = () => { const a = anims()[0]; return a ? +a.currentTime || 0 : 0; };
  // остановка на итоге: тормозить начинаем заранее - за время торможения при ease-out картинка проходит SLOW/4
  const arm = () => { clearTimeout(timer); const left = target - now() - SLOW / 4; timer = setTimeout(() => {
    ramp(0, SLOW, () => { anims().forEach(a => { a.pause(); a.playbackRate = 1; a.currentTime = target; }); rate = 0; setState('done'); }); setState('done'); }, Math.max(0, left)); };
  const pause = () => { clearTimeout(timer); setState('paused'); ramp(0, 420, () => { anims().forEach(a => { a.pause(); a.playbackRate = 1; }); rate = 0; }); };
  const resume = () => { setState('play'); anims().forEach(a => { a.playbackRate = rate || 0; a.play(); }); ramp(1, 480); arm(); };
  const again = () => { setState('play'); fig.classList.add('rewind');
    setTimeout(() => { anims().forEach(a => { a.pause(); a.currentTime = 0; a.playbackRate = 1; a.play(); }); rate = 1; fig.classList.remove('rewind'); arm(); }, 240); };
  btn.addEventListener('click', () => state === 'play' ? pause() : state === 'paused' ? resume() : again());
  fig.dataset.st = 'play';
  // круги считаются с момента, когда картинку видно (вкладка «Папки» могла открыться не сразу)
  anims().forEach(a => a.pause());
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); anims().forEach(a => { a.currentTime = 0; a.play(); }); arm(); } });
  requestAnimationFrame(() => io.observe(fig));
  return fig;
}

/* «На читалку»: из разных разделов всё собирается в одном месте, а оттуда одной записью - на читалку */
const SEND = [
  'Разделы готовят файлы, а «В очередь на читалку» собирает их в одном месте',
  'Всё ждёт здесь: видно, что новое, что уже есть и что заменится',
  '«Проверить и записать» - и всё уходит на читалку одной записью',
  'Итог: на читалке всё сразу, её можно безопасно извлечь'];
// 1.21: из каждого раздела летит свой пример: книга, том, заставка, иконка сна, шрифт, рабочий стол
const SOURCES = [['books', 'Книги', 'bk'], ['comics', 'Комиксы', 'mg'], ['wallpaper', 'Заставки', 'wp'], ['moon', 'Иконка сна', 'sl'], ['type', 'Шрифты', 'ft'], ['grid', 'Рабочий стол', 'dk']];
const SRC_Y = [14, 58, 102, 146, 190, 234];
export function sendAnim(names = {}) {
  const fig = h('figure', { class: 'pathanim pa-send', role: 'img', 'aria-label': SEND.join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, SEND.map((t, i) => h('span', { class: `pa-step s${i + 1}` }, h('span', { class: 'pa-tx' }, i < 3 ? h('i', {}) : h('i', { class: 'ok', html: icon('check') }), t)))),
    h('div', { class: 'pa-stage', 'aria-hidden': 'true' },
      h('span', { class: 'ps-road' }),
      // от каждого раздела - пунктир в очередь на читалку
      h('span', { class: 'ps-fan', html: '<svg viewBox="0 0 100 254" preserveAspectRatio="none">' + SRC_Y.map(y => `<path d="M0 ${y} C55 ${y} 45 100 100 100"/>`).join('') + '</svg>' }),
      SOURCES.map(([ic, t], i) => h('span', { class: `ps-src r${i + 1}` }, h('span', { html: icon(ic) }), t)),
      h('span', { class: 'pa-tile ps-hub', html: icon('apply') }),
      h('span', { class: 'ps-badge' }, [1, 2, 3, 4, 5, 6].map(n => h('i', { class: `n${n}` }, String(n)))),
      h('span', { class: 'pa-cap ps-hubcap' }, h('b', {}, 'На читалку'), h('small', {}, 'всё, что ждёт записи')),
      h('span', { class: 'pa-tile reader ps-rd', html: icon('readers') }),
      h('span', { class: 'pa-cap ps-rdcap' }, h('b', {}, 'На читалке'), h('small', {}, names.reader || 'Книги, Манга, заставки…')),
      SOURCES.filter(x => x[2]).map(([, , c], i) => h('span', { class: `ps-it ${c} f${i + 1}` })),
      readerScreen('send')));
  return reduced() ? fig : controls(fig, T_SEND);
}

/* «Рабочий стол»: что программа меняет в «Приложениях» читалки. Слева - список в программе,
   справа - экран «Приложения» на читалке; изменения попадают туда только после записи и перезагрузки. */
const DESK = [
  'Слева - приложения читалки, как в её разделе «Приложения»',
  'Выключили переключатель - значок спрячется. Само приложение не удаляется',
  'Включили - значок появится. Пока это черновик: читалка не меняется',
  '«В очередь на читалку» → «На читалку» → записать и перезагрузить читалку',
  'Итог: на читалке «Магазина» не видно, а «Калькулятор» появился'];
export function deskAnim() {
  const row = (cls, l, t, on = true) => h('span', { class: `pd-row ${cls}` }, h('i', {}, l), h('b', {}, t), h('span', { class: 'pd-tg' + (on ? ' on' : '') }, h('i', {})));
  const apps = [['Б', 'Библиотека'], ['Б', 'Браузер'], ['М', 'Магазин', 'gone'], ['С', 'Словарь'], ['Ч', 'Часы'], ['Г', 'Галерея'], ['Н', 'Настройки'], ['К', 'Калькулятор', 'new']];
  const fig = h('figure', { class: 'pathanim pa-desk', role: 'img', 'aria-label': DESK.join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, DESK.map((t, i) => h('span', { class: `pa-step s${i + 1}` }, h('span', { class: 'pa-tx' }, i < 4 ? h('i', {}) : h('i', { class: 'ok', html: icon('check') }), t)))),
    h('div', { class: 'pa-stage', 'aria-hidden': 'true' },
      h('span', { class: 'pd-road' }),
      h('span', { class: 'pd-panel' }, h('span', { class: 'pd-h' }, h('span', { html: icon('grid') }), 'Рабочий стол'),
        row('r1', 'Б', 'Браузер'), row('r2 shop', 'М', 'Магазин'), row('r5', 'С', 'Словарь'), row('r3 calc', 'К', 'Калькулятор', false), row('r4', 'Ч', 'Часы')),
      h('span', { class: 'pd-cap pd-pcap' }, h('b', {}, 'В программе'), h('small', {}, 'черновик - читалку пока не трогаем')),
      h('span', { class: 'pd-hub' }, h('span', { html: icon('apply') }), 'На читалку'),
      h('span', { class: 'pd-parcel' }),
      h('span', { class: 'pd-reader' }, h('span', { class: 'pd-screen' }, h('small', {}, 'Приложения'),
        h('span', { class: 'pd-grid' }, apps.map(([l, t, c]) => h('span', { class: 'pd-app' + (c ? ' ' + c : '') }, h('i', {}, l), h('small', {}, t)))),
        h('span', { class: 'pd-flash' }), h('span', { class: 'pd-boot' }, 'Перезагрузка…'))),
      // курсор показывает, что нажимают: выключить «Магазин», включить «Калькулятор», «На читалку»
      h('span', { class: 'pd-cursor', html: '<svg viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L10 19z" fill="#fff" stroke="#1B1B1A" stroke-width="1.6" stroke-linejoin="round"/></svg>' }),
      h('span', { class: 'pd-cap pd-rcap' }, h('b', {}, 'На читалке'), h('small', {}, 'после перезагрузки'))));
  return reduced() ? fig : controls(fig, T_SEND);
}

/* «Читалка»: подключили кабелем → программа прочитала память и библиотеку → «Безопасно извлечь» → можно вынуть кабель */
const DEV = [
  'Подключите читалку кабелем и выберите на ней «Связь с ПК»',
  'Программа читает память, библиотеку и настройки читалки',
  'Здесь видно, что занимает место и что читается сейчас',
  '«Безопасно извлечь» - и кабель можно вынуть',
  'Итог: всё о читалке на одной странице, файлы в сохранности'];
export function devAnim(name = 'PocketBook') {
  const fig = h('figure', { class: 'pathanim pa-dev', role: 'img', 'aria-label': DEV.join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, DEV.map((t, i) => h('span', { class: `pa-step s${i + 1}` }, h('span', { class: 'pa-tx' }, i < 4 ? h('i', {}) : h('i', { class: 'ok', html: icon('check') }), t)))),
    h('div', { class: 'pa-stage', 'aria-hidden': 'true' },
      h('span', { class: 'pv-cable' }, h('i')),
      h('span', { class: 'pv-pc' }, h('i')),
      h('span', { class: 'pa-cap pv-pccap' }, h('b', {}, 'Компьютер'), h('small', {}, 'InkMaiden')),
      h('span', { class: 'pa-tile reader pv-rd' }),
      // экран читалки: при подключении - «Связь с ПК», после извлечения - снова библиотека
      h('span', { class: 'rs pv-scr usb' }, h('span', { class: 'pv-usb', html: icon('usb') }), h('em', {}, 'Связь с ПК')),
      h('span', { class: 'rs pv-scr lib' }, h('em', {}, 'Библиотека'), h('span', { class: 'rs-row new' }, h('i', { class: 'rs-cv' }), h('span', {}, h('b', {}, 'Солярис'), h('small', {}, 'читается'))), h('span', { class: 'rs-row' }, h('i', { class: 'rs-cv' }), h('span')), h('span', { class: 'rs-row' }, h('i', { class: 'rs-cv' }), h('span'))),
      h('span', { class: 'pv-chip on' }, 'подключена'), h('span', { class: 'pv-chip off' }, 'можно вынуть кабель'),
      h('span', { class: 'pa-cap pv-rdcap' }, h('b', {}, name), h('small', {}, 'по USB')),
      h('span', { class: 'pv-card' },
        h('b', {}, 'Память'),
        h('span', { class: 'pv-bar' }, ['b1', 'b2', 'b3', 'b4'].map(c => h('i', { class: c }))),
        h('span', { class: 'pv-ln l1' }, h('i'), 'Книги · 1284'), h('span', { class: 'pv-ln l2' }, h('i'), 'Манга · 93'), h('span', { class: 'pv-ln l3' }, h('i'), 'Читается · 7'),
        h('span', { class: 'pv-ej' }, h('span', { html: icon('eject') }), 'Безопасно извлечь'))));
  return reduced() ? fig : controls(fig, T);
}

/* 1.21: «Где лежат файлы»: слева - папка программы на компьютере, справа - читалка. По очереди подсвечивается,
   что где лежит; в конце файлы на читалке раскладываются по папкам «Книги», «Манга», «Комиксы». */
const FILES = [
  'Библиотека - ваши книги, манга, комиксы и шрифты. Программа правит их прямо здесь',
  'Читалки - у каждой читалки своя папка: заставки, иконки сна, рабочий стол',
  'Бэкапы - копии всего, что программа заменила или убрала. Их можно удалить в настройках',
  'На читалке книги лежат по папкам «Книги», «Манга», «Комиксы» - программа предложит разложить их сама'];
export function filesAnim() {
  const row = (cls, ic, name, sub) => h('span', { class: `pf-row ${cls}` }, h('span', { class: 'pf-ic', html: icon(ic) }), h('b', {}, name), sub ? h('small', {}, sub) : null);
  const fig = h('figure', { class: 'pathanim pa-files', role: 'img', 'aria-label': FILES.join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, FILES.map((t, i) => h('span', { class: `pa-step s${i + 1}` }, h('span', { class: 'pa-tx' }, i < 3 ? h('i', {}) : h('i', { class: 'ok', html: icon('check') }), t)))),
    h('div', { class: 'pa-stage pf-stage', 'aria-hidden': 'true' },
      h('div', { class: 'pf-col pf-pc' }, h('span', { class: 'pf-head' }, h('span', { html: icon('pc') }), 'Компьютер: папка программы'),
        row('r1', 'folder', 'Библиотека', 'Книги · Манга · Комиксы · Шрифты'),
        row('r2', 'folder', 'Читалки', 'InkPad Color 3 · Verse'),
        row('r3', 'folder', 'Бэкапы', 'копии заменённого'),
        row('r4', 'settings', 'Служебное', 'настройки и кэш - трогать не нужно')),
      h('span', { class: 'pf-link' }),
      h('div', { class: 'pf-col pf-rd' }, h('span', { class: 'pf-head' }, h('span', { html: icon('readers') }), 'Читалка'),
        h('div', { class: 'pf-mess' }, ['Download', 'books', 'Манга', 'Новая папка'].map((t, i) => h('span', { class: `pf-chip c${i + 1}` }, t))),
        row('k1', 'books', 'Книги'), row('k2', 'comics', 'Манга'), row('k3', 'comics', 'Комиксы'))));
  return reduced() ? fig : controls(fig, T_SEND);
}

/* 1.21.2: «Разложить по папкам» на читалке. Слева - экран читалки, как было: книги и манга по разным папкам.
   Справа - как станет: «Книги», «Манга», «Комиксы». Сначала проступают «призраки» (предпросмотр - ничего не меняется),
   потом каждый файл перелетает в свою папку, база библиотеки читалки обновляется, пустые папки исчезают. */
const TIDY = [
  'На читалке книги и манга разбросаны по разным папкам',
  'Программа показывает, как было и как станет - пока ничего не меняется',
  '«Разложить по папкам»: файлы переезжают внутри читалки, ничего не удаляется',
  'База библиотеки читалки обновлена - место чтения и закладки остаются',
  'Итог: всё по местам, пустые папки убраны'];
export function tidyAnim() {
  // [значок, имя, папка было, папка станет, строка было, строка станет]
  const F = [['books', 'Солярис.fb2', 'Download', 0, 0, 0], ['books', 'Дюна.epub', 'books', 0, 1, 1], ['comics', 'Берсерк 01.cbz', 'Новая папка', 1, 2, 0], ['comics', 'Берсерк 02.cbz', 'Download', 1, 3, 1], ['comics', 'Хеллбой.cbz', 'Разное', 2, 4, 0]];
  const D = [['Книги', 'books'], ['Манга', 'comics'], ['Комиксы', 'comics']];
  const fig = h('figure', { class: 'pathanim pa-tidy', role: 'img', 'aria-label': TIDY.join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, TIDY.map((t, i) => h('span', { class: `pa-step s${i + 1}` }, h('span', { class: 'pa-tx' }, i < 4 ? h('i', {}) : h('i', { class: 'ok', html: icon('check') }), t)))),
    h('div', { class: 'pa-stage td-stage', 'aria-hidden': 'true' },
      h('div', { class: 'td-dev td-was' }, h('span', { class: 'td-head' }, h('span', { html: icon('readers') }), 'Было'),
        ['Download', 'books', 'Новая папка', 'Download', 'Разное'].map((d, i) => h('span', { class: `td-old o${i + 1}` }, h('span', { html: icon('folder') }), d + '/')),
        h('span', { class: 'td-empty' }, 'пустые папки убраны')),
      h('span', { class: 'td-arrow' }, h('span', { html: icon('arrow') }), h('small', {}, 'было → станет')),
      h('div', { class: 'td-dev td-now' }, h('span', { class: 'td-head' }, h('span', { html: icon('readers') }), 'Станет'),
        D.map(([d], k) => h('span', { class: `td-dir d${k + 1}` }, h('b', {}, h('span', { html: icon('folder') }), d + '/', h('i', { class: 'td-n' }, String(F.filter(f => f[3] === k).length)))))),
      F.map(([ic, n, , , , ], i) => h('span', { class: `td-ghost g${i + 1}` }, h('span', { html: icon(ic) }), n)),
      F.map(([ic, n], i) => h('span', { class: `td-f f${i + 1}` }, h('span', { html: icon(ic) }), n)),
      h('span', { class: 'td-db' }, h('span', { html: icon('check') }), 'база читалки обновлена'),
      h('span', { class: 'td-btn' }, 'Разложить по папкам'),
      h('span', { class: 'pa-cur td-cur', html: '<svg viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L10 19z" fill="#fff" stroke="#1B1B1A" stroke-width="1.6" stroke-linejoin="round"/></svg>' })));
  return reduced() ? fig : controls(fig, T_SEND);
}

/* 1.21.1: страница «На читалку»: «Проверить и записать» → видно, что новое и что уже есть → «Записать на читалку» → готово */
const WRITE = [
  'В очереди три книги. Нажмите «Проверить и записать»',
  'Программа сверяет с читалкой: что новое, что уже есть',
  'Кнопка стала «Записать на читалку» - записываю только новое',
  'Готово - можно безопасно извлечь читалку'];
export function writeAnim() {
  const R = [['Солярис.fb2', 'новое', 'n'], ['Дюна.epub', 'уже есть', 's'], ['Гиперион.epub', 'новое', 'n']];
  const fig = h('figure', { class: 'pathanim pa-write', role: 'img', 'aria-label': WRITE.join('. ') },
    h('div', { class: 'pa-steps', 'aria-hidden': 'true' }, WRITE.map((t, i) => h('span', { class: `pa-step s${i + 1}` }, h('span', { class: 'pa-tx' }, i < 3 ? h('i', {}) : h('i', { class: 'ok', html: icon('check') }), t)))),
    h('div', { class: 'pa-stage pw-stage', 'aria-hidden': 'true' },
      h('div', { class: 'pw-card' },
        R.map(([n, t, c], i) => h('div', { class: `pw-row r${i + 1}` }, h('span', { html: icon('books') }), h('b', {}, n), h('em', { class: `pw-tag ${c}` }, t))),
        h('div', { class: 'pw-bar' }, h('i')),
        h('div', { class: 'pw-foot' }, h('span', { class: 'pw-btn b1' }, h('span', { html: icon('apply') }), 'Проверить и записать (3)'),
          h('span', { class: 'pw-btn b2' }, h('span', { html: icon('apply') }), 'Записать на читалку (2)'),
          h('span', { class: 'pw-btn b3' }, h('span', { html: icon('check') }), 'Записано: 2'))),
      h('span', { class: 'pw-cursor', html: '<svg viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L10 19z" fill="#fff" stroke="#1B1B1A" stroke-width="1.6" stroke-linejoin="round"/></svg>' })));
  return reduced() ? fig : controls(fig, T_SEND);
}
