// 1.23: «Сделать EPUB» - окно настроек перед работой и окно итога. Сама работа - в books.js (книга за книгой,
// как «Подготовить»), команда books_to_epub. Оригинал не меняется: копия ложится в папку «Для другой читалки»
// (или рядом с книгой), своя прежняя копия заменяется, чужой файл с тем же именем не трогается.
import { call, openPath } from './api.js';
import { h, dialog, icon, size, plural, selectMenu, toast } from './ui.js';

/** какие форматы переводятся в EPUB (it.fmt из Rust) */
export const EPUB_FROM = ['fb2', 'fb2.zip', 'txt'];
export const canEpub = it => !it.error && EPUB_FROM.includes(it.fmt);

/** семейства шрифтов на компьютере (набор и свои), у которых есть файлы TTF/OTF */
async function fontFamilies() {
  try {
    const r = await call('fonts_list', { device: null });
    return (r.families || []).filter(f => f.group === 'set' || f.group === 'my')
      .map(f => ({ id: f.id, fam: f.fam, files: (f.files || []).filter(x => x.to && /\.(ttf|otf)$/i.test(x.to)).map(x => ({ path: x.path, style: x.style })) }))
      .filter(f => f.files.length);
  } catch { return []; }
}

/**
 * Окно перед работой. list - книги (уже только те, что переводятся), skipped - сколько выбранных пропущено (уже EPUB и т. п.),
 * dir - папка копий, opts - прошлый выбор { where: 'dir'|'beside', font: id|'', cover: bool }. Ответ - новый выбор или null.
 */
export async function epubAsk({ list, skipped = 0, dir, opts, title: tl }) {
  const fams = await fontFamilies();
  const o = Object.assign({ where: 'dir', font: '', cover: true }, opts || {});
  if (o.font && !fams.some(f => f.id === o.font)) o.font = '';
  return dialog(close => {
    const box = h('div', { class: 'dlg epub-dlg' });
    const seg = (key, items) => h('div', { class: 'seg', role: 'group' }, items.map(([v, t]) =>
      h('button', { type: 'button', 'aria-pressed': String(o[key] === v), onclick: () => { o[key] = v; draw(); } }, t)));
    const row = (t, sub, ctl) => h('div', { class: 'epub-row' }, h('div', {}, h('b', {}, t), h('small', {}, sub)), ctl);
    const draw = () => box.replaceChildren(
      h('h2', {}, list.length === 1 ? 'Сделать EPUB' : `Сделать EPUB - ${list.length} ${plural(list.length, 'книга', 'книги', 'книг')}`),
      h('p', { class: 'hint', style: { margin: '-4px 0 0' } }, 'Ваши файлы не меняются - программа сделает их копии в EPUB. Главы, сноски, картинки, обложка, автор и серия переносятся.'),
      h('div', { class: 'epub-list' }, list.slice(0, 6).map(it => h('div', {}, h('span', { html: icon('books') }), h('span', { class: 'grow' }, tl(it)), h('small', {}, `${String(it.fmt).toUpperCase()} → EPUB`))),
        list.length > 6 ? h('small', { class: 'hint' }, `и ещё ${list.length - 6}`) : null,
        skipped ? h('small', { class: 'hint' }, `${skipped} ${plural(skipped, 'книгу пропущу', 'книги пропущу', 'книг пропущу')}: уже EPUB или формат не переводится`) : null),
      row('Куда положить', o.where === 'dir' ? `${dir} - отдельная папка, чтобы в библиотеке не было двух копий` : 'В ту же папку, где лежит книга. В «Книгах» она появится рядом с оригиналом.',
        seg('where', [['dir', 'Отдельная папка'], ['beside', 'Рядом с книгой']])),
      row('Шрифт в книге', o.font ? 'Встрою все начертания. Книга выглядит одинаково там, где читалка показывает шрифты книги. Файл больше на 0,5-1,5 МБ.' : 'Без своего шрифта - читалка покажет тем, что выбрано в её меню.',
        selectMenu({ value: o.font, label: 'Шрифт в книге', width: 190, options: [{ value: '', label: 'Не встраивать' }, ...fams.map(f => ({ value: f.id, label: f.fam }))], onChange: v => { o.font = v; draw(); } })),
      row('Обложка', o.cover ? 'Своя из книги, а если её нет - нарисую, как при подготовке.' : 'Только своя из книги - рисовать не буду.', seg('cover', [[true, 'Да'], [false, 'Нет']])),
      h('div', { class: 'dlg-foot' }, h('span', { class: 'grow' }), h('button', { class: 'btn', onclick: () => close(null) }, 'Отмена'),
        h('button', { class: 'btn primary', autofocus: true, onclick: () => { const f = fams.find(x => x.id === o.font); close(Object.assign({}, o, { fontFam: f ? f.fam : '', fontFiles: f ? f.files : [] })); } },
          h('span', { html: icon('books') }), list.length === 1 ? 'Сделать EPUB' : `Сделать EPUB (${list.length})`)));
    draw();
    return box;
  });
}

/** итог: что получилось у каждой книги; «проверьте» - где программа угадывала (главы TXT) или что-то пропустила */
export function epubDone(res, { stopped, dir }) {
  const ok = res.filter(r => r.ok), bad = res.filter(r => !r.ok);
  const line = r => [r.chapters ? `${r.chapters} ${plural(r.chapters, 'глава', 'главы', 'глав')}` : null, r.notes ? `${r.notes} ${plural(r.notes, 'сноска', 'сноски', 'сносок')}` : null,
    r.images ? `${r.images} ${plural(r.images, 'картинка', 'картинки', 'картинок')}` : null, r.cover ? 'обложка' : 'без обложки', size(r.bytes), r.replaced ? 'заменила прежнюю копию' : null].filter(Boolean).join(' · ');
  return dialog(close => h('div', { class: 'dlg epub-dlg' },
    h('h2', {}, ok.length ? `Готово: ${ok.length} EPUB` : 'EPUB не получился'),
    stopped ? h('p', { class: 'hint', style: { margin: '-4px 0 0' } }, 'Остановлено - остальные книги не тронуты.') : null,
    h('div', { class: 'epub-res' }, res.map(r => h('div', { class: 'epub-ri' },
      h('div', {}, h('b', {}, r.ok ? r.name : r.title), h('small', {}, r.ok ? [line(r), ...(r.warnings || [])].join(' · ') : r.error)),
      h('span', { class: 'chip ' + (!r.ok ? 'err' : (r.warnings || []).length ? 'warn' : 'new') }, !r.ok ? 'не вышло' : (r.warnings || []).length ? 'проверьте' : 'готово')))),
    bad.length ? h('p', { class: 'hint', style: { margin: 0 } }, 'Книги, которые не получились, остались как были. Чаще всего файл повреждён - скачайте книгу заново.') : null,
    h('div', { class: 'dlg-foot' },
      ok.length ? h('button', { class: 'btn quiet', onclick: () => openPath(dir || ok[0].path.replace(/[\\/][^\\/]+$/, '')).catch(e => toast(String(e))) }, h('span', { html: icon('folder') }), 'Открыть папку') : null,
      h('span', { class: 'grow' }), h('button', { class: 'btn primary', autofocus: true, onclick: () => close() }, 'Понятно'))));
}
