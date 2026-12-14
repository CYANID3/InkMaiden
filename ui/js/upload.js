// Общее для «Книг» и «Комиксов»: цепочка «Скачанное → Готовое → На читалке», списки, «Готовое - …», «На читалку».
import { call, pickFolder, pickFiles, openPath } from './api.js';
import { h, fill, icon, toast, lock, busy, menuButton, selectMenu, dialog, size, plural, maidy, mzEmpty } from './ui.js';
import * as Q from './queue.js';
import { tidyAnim } from './pathanim.js';

/**
 * Без читалки «Сохранить в папку» готовит под выбранную модель (размер экрана - для обложек и сжатия).
 * Модель не выбрана - спросить; force - показать выбор и при выбранной. true - можно сохранять.
 */
export async function modelReady(ctx, force = false) {
  const d = ctx.work();
  if (!d || !d.local || (d.modelChosen && !force)) return true;
  const models = [...ctx.info.models].sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.name).localeCompare(String(b.name), 'ru'));
  let pickCode = d.code;
  const opts = models.map(m => ({ value: m.code, label: m.name, hint: `${m.inches}″, ${m.width}×${m.height}${m.color ? ', цветной' : ''}`, short: `${m.name} - ${m.inches}″, ${m.width}×${m.height}${m.color ? ', цветной' : ''}` }));
  const slot = h('div', {});
  const draw = () => fill(slot, selectMenu({ id: 'local-model', value: pickCode, label: 'Модель читалки', options: opts, width: 420, cls: 'wide', onChange: v => { pickCode = v; draw(); } }));
  draw(); const sel = slot;
  const code = await dialog(close => h('div', { class: 'dlg' }, h('div', { class: 'mz-head' }, maidy('ask', 'mz-bob'), h('div', {},
    h('h2', {}, 'Под какую читалку готовить?'),
    h('p', { style: { margin: 0 } }, 'Читалка ещё не подключалась. Подключите её - я узнаю модель сама. Или выберите модель: подготовлю под её экран сейчас.'))),
    h('label', { class: 'field', style: { display: 'grid', gap: '6px', marginTop: '14px' } }, h('span', { class: 'hint', style: { margin: 0 } }, 'Модель'), sel),
    h('p', { class: 'hint', style: { margin: '8px 0 0' } }, 'Готовое ляжет в отдельную папку «Без читалки». При первом подключении предложу перенести его к читалке.'),
    h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', onclick: () => close(null) }, 'Подожду подключения'),
      h('button', { class: 'btn primary', onclick: () => close(pickCode) }, 'Готовить под эту модель'))));
  if (!code) return false;
  await ctx.set('local', Object.assign({}, ctx.config.local, { model: code }));
  await ctx.refreshDevices();
  return true;
}

/**
 * Верх раздела «Книги» / «Комиксы»: «Компьютер / Читалка», папка и инструменты (см. spaceBar).
 * opts: { kind (недавние папки), title (окно выбора), src: { path, count, fresh, tip }, ready: { path, count, wait },
 *   reader: { where, count }, view, onView(id), onPick(path), onMap(), scope, settings, locked, progress }
 */
/* ---------- 1.20: библиотека в папке программы. Всё, что лежит в InkMaiden\Books (Manga, Comics), видно в разделе и
   правится прямо там; оригинал при первой правке - в «Бэкапы\Библиотека». Файлы сюда копируются, ваши остаются на месте. */
export const LIB = { books: ['Книги', 'книги', ['fb2', 'fb2.zip', 'epub', 'fb3', 'txt', 'pdf', 'djvu', 'mobi', 'azw3', 'rtf', 'doc', 'docx', 'chm']],
  manga: ['Манга', 'мангу', ['cbz', 'cbr', 'cb7', 'zip', 'rar', '7z', 'pdf']], comics: ['Комиксы', 'комиксы', ['cbz', 'cbr', 'cb7', 'zip', 'rar', '7z', 'pdf']] };
// 1.21: Библиотека\Книги, Манга, Комиксы - пути даёт программа (app_info.lib)
export const libPath = (ctx, k) => { const own = ((ctx.config || {}).library || {})[k]; if (own && String(own).trim()) return own; if (ctx.info.lib && ctx.info.lib[k]) return ctx.info.lib[k]; const r = ctx.info.root, s = r.includes('\\') ? '\\' : '/'; return `${r}${s}Библиотека${s}${LIB[k][0]}`; };
export const libShort = (ctx, k) => `Библиотека\\${LIB[k][0]}`;
/** скопировать файлы или папки в библиотеку; inner - содержимое папки прямо в корень библиотеки */
export async function libAdd(ctx, k, paths, inner = false) {
  const r = await call('library_add', { paths, dst: libPath(ctx, k), exts: LIB[k][2], inner });
  const fail = (r.failed || []).length;
  toast(r.copied ? `Добавлено в библиотеку: ${r.copied} ${plural(r.copied, 'файл', 'файла', 'файлов')}, ${size(r.bytes)}${r.same ? ` (${r.same} уже были)` : ''}${fail ? `. Не скопировались: ${fail}` : ''}`
    : r.same ? `Эти файлы уже есть в библиотеке: ${r.same}` : r.inside ? 'Эта папка уже лежит в библиотеке - её файлы и так видны в списке (нажмите «Обновить»)'
    : fail ? `Не скопировались: ${fail}` : `В выбранном нет подходящих файлов (${LIB[k][2].slice(0, 6).join(', ').toUpperCase()}…)`);
  return r;
}
/** «+ Добавить»: файлы или папка - копией в библиотеку */
export function libAddMenu(ctx, k, after, o = {}) {
  return menuButton('Добавить', () => [
    { label: `Выбрать ${LIB[k][1]}…`, hint: 'отдельные файлы', onClick: async () => { const p = await pickFiles(`Добавить ${LIB[k][1]}`); if (p && p.length) { await libAdd(ctx, k, p); after(); } } },
    { label: 'Выбрать папку…', hint: 'вместе с вложенными папками', onClick: async () => { const p = await pickFolder(`Добавить ${LIB[k][1]}: папка`); if (p) { await libAdd(ctx, k, [p]); after(); } } },
  ], { icon: 'plus', cls: o.cls || '', title: `Скопировать ${LIB[k][1]} в библиотеку программы. Ваши файлы остаются на месте` });
}

/* ---------- 1.21: «Читалка» - всё, что лежит на ней (в любых папках, кроме системных), а не одна папка «Books» */
/** загрузить список с читалки один раз на подключение: S.rd = { at, files } ; after() - перерисовать */
export function readerLoad(ctx, S, k, after) {
  const d = ctx.work(); if (!d || !d.connected) { S.rd = null; return null; }
  const keep = (d.paths && d.paths.keep) || [];
  const at = `${d.connected}|${d.seen || ''}|${keep.join('|')}`;
  if (S.rd && S.rd.at === at) return S.rd;
  S.rd = { at, files: null };
  call('reader_files', { root: d.connected, exts: LIB[k][2], keep }).then(f => { if (S.rd && S.rd.at === at) { S.rd.files = f; after(); } })
    .catch(e => { if (S.rd && S.rd.at === at) { S.rd.files = []; S.rd.err = String(e); after(); } });
  return S.rd;
}
/** 1.21: порядок на читалке - предложить, когда файлы разбросаны; показать «было / станет» и спросить */
export function tidyBar(ctx, S, after) {
  const d = ctx.work(); if (!d || !d.connected) return null;
  const at = `${d.connected}|${d.seen || ''}|${((d.paths && d.paths.keep) || []).join('|')}`;
  if (!S.tidy || S.tidy.at !== at) { S.tidy = { at, plan: null }; call('reader_tidy_plan', { id: d.id }).then(p => { if (S.tidy.at === at) { S.tidy.plan = p; after(); } }).catch(() => {}); return null; }
  const p = S.tidy.plan; if (!p || !p.moves.length) return null;
  return h('div', { class: 'fresh-bar tidy-bar' }, h('span', { html: icon('folder') }),
    h('div', {}, h('b', {}, `На читалке ${p.moves.length} ${plural(p.moves.length, 'файл лежит', 'файла лежат', 'файлов лежат')} не на своих местах`),
      h('small', {}, 'Можно разложить: книги - в «Книги», манга - в «Манга», комиксы - в «Комиксы». Сначала покажу, как было и как станет.')),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn icon-only', title: 'Как это работает', 'aria-label': 'Как это работает', onclick: () => dialog(close => h('div', { class: 'dlg gd-hint' }, h('h2', {}, 'Как программа раскладывает файлы на читалке'), tidyAnim(),
      h('div', { class: 'dlg-foot' }, h('span', { class: 'grow' }), h('button', { class: 'btn primary', autofocus: true, onclick: () => close() }, 'Понятно')))) }, h('span', { html: icon('help') })),
    h('button', { class: 'btn', onclick: () => tidyFlow(ctx, () => { S.tidy = null; S.rd = null; after(true); }) }, 'Навести порядок…'));
}
/** 1.22: папки «Не трогать» этой читалки - сохранить (раскладка, копирование и повторы их обходят) */
export async function setKeep(ctx, d, list) {
  const keep = [...new Set(list.map(x => String(x).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')).filter(Boolean))];
  await call('device_update', { id: d.id, paths: { ...d.paths, keep } });
  await ctx.refreshDevices();
}
/** «Навести порядок»: было / станет, что куда; у каждой папки, откуда что-то переедет, - «Не трогать эту папку» */
export async function tidyFlow(ctx, after) {
  let d = ctx.work(); if (!d || !d.connected) return toast('Читалка не подключена.');
  let p = await call('reader_tidy_plan', { id: d.id }).catch(e => { toast(String(e)); return null; });
  if (!p) return;
  const col = (title, rows, cls) => h('div', { class: 'tidy-col ' + cls }, h('b', {}, title),
    h('ul', {}, rows.map(([dir, n]) => h('li', {}, h('span', { html: icon('folder') }), h('code', {}, dir), h('small', {}, String(n))))));
  const ok = await dialog(close => {
    const box = h('div', { class: 'dlg dlg-wide tidy-dlg' });
    const draw = () => {
      const keep = (d.paths && d.paths.keep) || [];
      // откуда переезжает: верхняя папка → сколько файлов и куда
      const src = new Map();
      for (const m of p.moves) { const top = m.from.includes('/') ? m.from.split('/')[0] : ''; const x = src.get(top) || { n: 0, to: new Set() }; x.n++; x.to.add(m.to.split('/')[0]); src.set(top, x); }
      const dl = box.closest('dialog'), st = dl ? dl.scrollTop : 0; // перерисовка не должна возвращать окно к началу
      box.replaceChildren(...[
        h('h2', {}, `Порядок на «${d.name}»`),
        h('p', { class: 'hint', style: { margin: 0 } }, p.moves.length ? `Перенесу ${p.moves.length} ${plural(p.moves.length, 'файл', 'файла', 'файлов')} внутри читалки, ничего не удаляя. Программа поправит и базу библиотеки читалки, чтобы место чтения и закладки остались.` : 'Переносить нечего - всё на своих местах.'),
        h('div', { class: 'tidy-cols' }, col('Было', p.before, 'was'), h('span', { class: 'tidy-arrow', html: icon('arrow') }), col('Станет', p.after, 'will')),
        src.size ? h('div', { class: 'tidy-src' }, h('b', {}, 'Откуда переедет'), h('small', { class: 'hint', style: { margin: 0 } }, 'Если папка нужна другому приложению (например, polkio), нажмите «Не трогать эту папку» - программа её больше не тронет.'),
          [...src].map(([top, x]) => h('div', { class: 'tidy-srow' }, h('span', { html: icon('folder') }), h('span', { class: 'grow' }, h('b', {}, top ? top + '/' : 'корень читалки'), h('small', {}, ` · ${x.n} ${plural(x.n, 'файл', 'файла', 'файлов')} → «${[...x.to].join('», «')}»`)),
            top ? h('button', { class: 'btn quiet sm', onclick: async e => { e.currentTarget.disabled = true; try { await setKeep(ctx, d, [...keep, top]); d = ctx.work(); p = await call('reader_tidy_plan', { id: d.id }); toast(`«${top}» - не трогаю`); draw(); } catch (err) { toast(String(err)); draw(); } } }, h('span', { html: icon('lock') }), 'Не трогать эту папку') : null))) : null,
        keep.length ? h('p', { class: 'hint', style: { margin: 0 } }, h('span', { html: icon('lock'), class: 'tidy-lock' }), ` Не трогаю: ${keep.join(', ')}. Изменить - на странице читалки, «Порядок на читалке».`) : null,
        p.clash.length ? h('p', { class: 'hint' }, `Останутся на месте (в новом месте уже есть файл с тем же именем): ${p.clash.length}.`) : null,
        p.moves.length ? h('details', { class: 'fine' }, h('summary', {}, `Что куда (${p.moves.length})`),
          h('ul', { class: 'tidy-moves' }, p.moves.slice(0, 400).map(m => h('li', {}, h('code', {}, m.from), ' → ', h('code', {}, m.to))))) : null,
        h('p', { class: 'hint', style: { margin: 0 } }, 'Перед этим закройте книгу на читалке. После - «Безопасно извлечь» и подождите, пока читалка обновит библиотеку.'),
        h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', onclick: () => close(false) }, 'Не сейчас'),
          h('button', { class: 'btn primary', disabled: !p.moves.length, onclick: () => close(true) }, `Разложить по папкам (${p.moves.length})`))].filter(x => x != null));
      if (dl && st) dl.scrollTop = st;
    };
    draw();
    return box;
  });
  if (!ok) { after(false); return; }
  try {
    const r = await call('reader_tidy_apply', { id: d.id, moves: p.moves });
    toast(`Разложено: ${r.moved}${r.db ? `, в базе читалки поправлено ${r.db}` : ''}${r.failed.length ? `. Не перенеслись: ${r.failed.length}` : ''}`);
    await ctx.refreshDevices(); after(true);
  } catch (e) { toast(String(e)); }
}
/** вид «Читалка»: по папкам читалки; у каждого файла - есть ли он в библиотеке; копировать в библиотеку */
export function readerView(ctx, S, k, { libNames, after, word }) {
  const rd = readerLoad(ctx, S, k, after);
  if (!rd || !rd.files) return h('p', { class: 'hint', style: { padding: '16px' } }, 'Смотрю, что лежит на читалке…');
  if (!rd.files.length) return h('p', { class: 'hint', style: { padding: '16px' } }, `На читалке не нашлось ${word[2]} - ни в одной папке.`);
  const groups = new Map();
  for (const f of rd.files) { const dir = String(f.rel).split('/').slice(0, -1).join('/') || 'корень читалки'; if (!groups.has(dir)) groups.set(dir, []); groups.get(dir).push(f); }
  const only = rd.files.filter(f => !f.kept && !libNames.has(String(f.rel).split('/').pop().toLowerCase()));
  const copy = async list => { await libAdd(ctx, k, list.map(f => f.path)); after(true); };
  return [
    tidyBar(ctx, S, after),
    h('div', { class: 'fresh-bar' }, h('span', { html: icon('readers') }),
      h('div', {}, h('b', {}, `На читалке: ${rd.files.length} ${plural(rd.files.length, ...word)} в ${groups.size} ${plural(groups.size, 'папке', 'папках', 'папках')}`),
        h('small', {}, only.length ? `${only.length} - только на читалке, в библиотеке их нет` : 'Всё, что на читалке, есть и в библиотеке')),
      h('span', { class: 'grow' }),
      only.length ? h('button', { class: 'btn', onclick: e => { e.currentTarget.disabled = true; copy(only); } }, h('span', { html: icon('plus') }), `Скопировать в библиотеку (${only.length})`) : null),
    ...[...groups].map(([dir, list]) => [
      rowEl({ cls: 'folder rd-dir', cover: h('span', { class: 'ic', html: icon(list.every(f => f.kept) ? 'lock' : 'folder') }), title: dir, sub: `${list.length} ${plural(list.length, ...word)} на читалке${list.every(f => f.kept) ? ' · папка «Не трогать»' : ''}` }),
      ...list.map(f => { const name = String(f.rel).split('/').pop(), inLib = libNames.has(name.toLowerCase());
        if (f.kept) return rowEl({ cls: 'rd-file kept', cover: h('span', { class: 'ic', html: icon(k === 'books' ? 'books' : 'comics') }), title: name, sub: size(f.size),
          tags: [st2('kept', 'Папка «Не трогать»: программа этот файл не переносит и не копирует')] });
        return rowEl({ cls: 'rd-file', cover: h('span', { class: 'ic', html: icon(k === 'books' ? 'books' : 'comics') }), title: name, sub: size(f.size),
          tags: [st2(inLib ? 'reader' : 'need', inLib ? 'Этот файл есть и в библиотеке программы' : 'Его нет в библиотеке - можно скопировать', inLib ? 'Есть в библиотеке' : 'Только на читалке')],
          menu: () => [inLib ? null : { label: 'Скопировать в библиотеку', onClick: () => copy([f]) }].filter(Boolean) }); })])].flat();
}

/** пустая библиотека: две понятные кнопки (файлы / папка) с подписью, что будет; перетащить сюда; открыть в проводнике */
export const libEmpty = (ctx, k, after, title, text) => {
  const what = LIB[k][1], kind = k === 'books' ? 'books' : 'comics';
  const tile = (ic, main, sub, cls, run) => h('button', { class: `btn lib-add ${cls}`, onclick: run },
    h('span', { class: 'lib-add-ic', html: icon(ic) }), h('span', { class: 'lib-add-t' }, h('b', {}, main), h('small', {}, sub)));
  return h('section', { class: 'drop with-maidy lib-empty' }, maidy('hug', 'mz-bob'),
    h('div', { class: 'mz-text' }, h('h2', {}, title), h('p', {}, text),
      h('div', { class: 'lib-add-row' },
        tile('page', `Выбрать ${what}`, 'отдельные файлы', 'primary', async () => { const p = await pickFiles(`Добавить ${what}`); if (p && p.length) { await libAdd(ctx, k, p); after(); } }),
        tile('folder', 'Выбрать папку', 'вместе с вложенными папками', '', async () => { const p = await pickFolder(`Добавить ${what}: папка`); if (p) { await libAdd(ctx, k, [p]); after(); } })),
      h('p', { class: 'hint lib-add-note' }, 'Файлы копируются в библиотеку, ваши оригиналы остаются на месте. Библиотека: ', h('code', {}, libShort(ctx, k))),
      h('button', { class: 'btn quiet', onclick: () => openPath(libPath(ctx, k)).catch(e => toast(String(e))) }, h('span', { html: icon('folder') }), 'Открыть библиотеку в проводнике')));
};
/** в прежней папке лежат файлы - один раз предложить скопировать их в библиотеку (S.libFrom, S.libAsked, S.libCount) */
export function libImportBar(ctx, k, S, save, after) {
  if (!S.libFrom || S.libAsked) return null;
  if (S.libCount == null) { S.libCount = -1; call('library_count', { path: S.libFrom, exts: LIB[k][2] }).then(r => { S.libCount = r.count; after(true); }).catch(() => { S.libCount = 0; }); return null; }
  if (S.libCount <= 0) return null;
  const done = () => { S.libAsked = true; save(); after(true); };
  return h('div', { class: 'fresh-bar lib-import' }, h('span', { html: icon('folder') }),
    h('div', {}, h('b', {}, `В прежней папке «${S.libFrom.split(/[\\/]/).filter(Boolean).pop()}» - ${S.libCount} ${plural(S.libCount, 'файл', 'файла', 'файлов')}`),
      h('small', {}, `Теперь всё живёт в ${libShort(ctx, k)}. Скопировать их туда? Ваши файлы останутся на месте.`)),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn quiet', onclick: done }, 'Не надо'),
    h('button', { class: 'btn', onclick: async e => { e.currentTarget.disabled = true; await libAdd(ctx, k, [S.libFrom], true); S.libAsked = true; save(); after(); } }, h('span', { html: icon('plus') }), 'Скопировать'));
}

export function flowBar(ctx, o) {
  const d = ctx.work(), short = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || p;
  const choose = async () => { const p = await pickFolder(o.title, o.src.path || ctx.srcFor(o.kind) || undefined); if (p) o.onPick(p); };
  const folderMenu = menuButton('Папка', () => {
    const list = ctx.history(o.kind).filter(p => p !== o.src.path), saved = ctx.savedPaths(), src = ctx.srcFor(o.kind);
    return [
      o.src.path ? { label: 'Обновить', hint: 'перечитать папку - найти новые файлы', onClick: () => o.onPick(o.src.path) } : null,
      o.src.path ? { label: 'Открыть в проводнике', onClick: () => openPath(o.src.path).catch(e => toast(String(e))) } : null,
      { label: 'Другая папка…', onClick: choose },
      ...(o.extraMenu ? o.extraMenu() : []),
      src && src !== o.src.path ? [{ sep: 'Основная' }, { label: short(src), hint: src, title: src, onClick: () => o.onPick(src) }] : null,
      saved.length ? [{ sep: 'Мои папки' }, ...saved.map(x => ({ label: x.name, hint: x.path, title: x.path, onClick: () => o.onPick(x.path) }))] : null,
      list.length ? [{ sep: 'Недавние' }, ...list.slice(0, 8).map(p => ({ label: short(p), hint: p, title: p, onClick: () => o.onPick(p) }))] : null,
    ].flat().filter(Boolean);
  }, { icon: 'folder', cls: 'icon-only', title: 'Папка с вашими файлами: обновить, открыть в проводнике, выбрать другую, добавить ещё' });
  // 1.20: библиотека - своё меню папки: обновить, открыть, добавить (другой папки нет - всё живёт здесь)
  const libMenu = o.lib ? menuButton('', () => [
    { label: 'Обновить', hint: 'перечитать библиотеку - найти новые файлы', onClick: () => o.onPick(o.src.path) },
    { label: 'Открыть в проводнике', hint: 'можно докидывать файлы прямо туда', onClick: () => openPath(o.src.path).catch(e => toast(String(e))) },
    ...(o.extraMenu ? o.extraMenu() : []),
  ], { icon: 'folder', cls: 'icon-only', title: 'Библиотека: обновить, открыть в проводнике' }) : null;
  // 1.19.47: старой цепочки из трёх шагов больше нет - и «Книги», и «Комиксы» на «Компьютер / Читалка»
  return spaceBar(ctx, o, libMenu || folderMenu, settingsButton);
}

/**
 * 1.19.42 (Этап 5, решение 1.1): вместо трёх шагов «Скачанное → Готовое → На читалке» - два места:
 * «Компьютер» (ваши файлы со статусами: готово, в очереди, на читалке) и «Читалка» (что уже на ней).
 * Папка «Готовое» - кнопка справа (там же список готовых файлов). o.spaces = { pcNote, word: ['книга','книги','книг'] }.
 */
function spaceBar(ctx, o, folderMenu, settingsButton) {
  const d = ctx.work(), sp = o.src, rp = o.ready, dp = o.reader, w = o.spaces.word || ['файл', 'файла', 'файлов'];
  const go = id => () => { if (o.view !== id) o.onView(id); };
  const pc = sp.count != null ? `${sp.count} ${plural(sp.count, ...w)}${o.spaces.pcNote ? ' · ' + o.spaces.pcNote : ''}` : 'папка не выбрана';
  const reader = d.local
    ? h('button', { type: 'button', 'aria-pressed': 'false', title: 'Читалка ещё не подключалась. Щёлкните, чтобы выбрать модель, под которую готовить', onclick: () => modelReady(ctx, true).then(ok => ok && o.onView(o.view)) },
        h('span', { html: icon('readers') }), h('span', {}, h('b', {}, 'Читалка'), h('small', {}, d.modelChosen ? 'не подключалась' : 'модель не выбрана')))
    : h('button', { type: 'button', 'aria-pressed': String(o.view === 'reader'), disabled: !d.connected, onclick: go('reader'),
        title: d.connected ? `Что уже лежит на читалке (${d.name} › ${dp.where})` : 'Подключите читалку кабелем - покажу, что уже на ней' },
        h('span', { html: icon('readers') }), h('span', {}, h('b', {}, 'Читалка'), h('small', {}, d.connected ? (dp.count != null ? `${dp.count} ${plural(dp.count, ...w)} · ${dp.where}` : dp.where) : `${d.name} не подключена`)));
  const short = p => String(p || '').split(/[\\/]/).filter(Boolean).slice(-2).join('\\');
  return h('section', { class: 'flow spaces' },
    o.progress != null ? h('div', { class: 'progress src-prog', role: 'progressbar', 'aria-valuenow': Math.round(Math.max(0, o.progress) * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 },
      h('i', { class: o.progress < 0 ? 'indet' : '', style: { width: o.progress < 0 ? '30%' : `${Math.max(2, o.progress * 100)}%` } })) : null,
    h('div', { class: 'space', role: 'group', 'aria-label': 'Где файлы' },
      h('button', { type: 'button', 'aria-pressed': String(o.view === 'src'), onclick: go('src'), title: sp.tip || (o.lib ? `Библиотека программы: ${sp.path}. Всё, что здесь лежит, видно в списке и правится прямо здесь` : `Ваши файлы на компьютере: ${sp.path}. Программа их не меняет.`) },
        h('span', { html: icon('pc') }), h('span', {}, h('b', {}, o.lib ? 'Библиотека' : 'Компьютер'), h('small', {}, pc))),
      reader),
    o.lib ? lock(h('span', { class: 'space-where lib', title: `Библиотека программы: ${sp.path}` }, h('span', { class: 'lib-lbl' }, 'Папка'), h('code', {}, o.lib.short), folderMenu), !!o.locked)
      : lock(h('span', { class: 'space-where', title: sp.path ? `Папка с вашими файлами: ${sp.path}` : null }, h('code', {}, sp.path ? short(sp.path) : 'не выбрана'), folderMenu), !!o.locked),
    o.lib && o.lib.add ? lock(o.lib.add, !!o.locked) : null,
    h('span', { class: 'grow' }),
    lock(h('div', { class: 'flow-tools' }, o.scope || null,
      o.lib ? null : h('button', { type: 'button', class: 'btn quiet ready-btn', 'aria-pressed': String(o.view === 'ready'), onclick: () => o.onView(o.view === 'ready' ? 'src' : 'ready'),
        title: `Папка «Готовое»: подготовленные копии для читалки (${rp.path}). Отсюда файлы уходят на читалку` },
        h('span', { html: icon('ready') }), 'Готовое', h('span', { class: 'n' }, String(rp.count || 0))),
      o.onHelp ? h('button', { class: 'btn icon-only flow-help', title: 'Как это работает: откуда берётся файл, куда попадает и что с ним делает программа', 'aria-label': 'Как это работает', onclick: () => o.onHelp(o.onMap) }, h('span', { html: icon('help') })) : null,
      o.settings ? settingsButton(o.settings) : null), !!o.locked));
}

/* ---------- «Настройки ▾»: все настройки раздела в одной панели, пояснение у каждой. Открытая панель переживает
   перерисовку раздела (переключили - панель на месте), закрывается щелчком мимо или Esc */
let openSettings = null;
const closeSettings = () => { openSettings = null; document.querySelectorAll('.opts-pop:not([hidden])').forEach(p => {
    // 1.19.38: панель настроек уходит тем же затуханием, каким появляется
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { p.hidden = true; return; }
    p.classList.add('leaving'); setTimeout(() => { p.classList.remove('leaving'); p.hidden = true; }, 120); }); document.querySelectorAll('.opts-btn').forEach(b => b.setAttribute('aria-expanded', 'false')); };
addEventListener('pointerdown', e => { if (openSettings && !e.target.closest('.opts-wrap') && !e.target.closest('dialog')) closeSettings(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && openSettings && !document.querySelector('dialog[open]')) closeSettings(); });
/** opts: { key, summary, groups: [[заголовок, [строки]]] } */
function settingsButton({ key, summary, groups }) {
  const open = openSettings === key;
  const pop = h('div', { class: 'opts-pop', role: 'dialog', 'aria-label': 'Настройки', hidden: !open },
    ...groups.filter(g => g && g[1].filter(Boolean).length).flatMap(([title, rows]) => [title ? h('h4', {}, title) : null, ...rows.filter(Boolean)]));
  const btn = h('button', { class: 'btn opts-btn', 'aria-haspopup': 'dialog', 'aria-expanded': String(open), 'aria-label': 'Настройки', title: summary ? `Настройки раздела. Сейчас: ${summary}` : 'Настройки раздела - с пояснениями',
    onclick: () => { const was = openSettings === key; closeSettings(); if (!was) { openSettings = key; pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); pop.classList.add('opening'); pop.addEventListener('animationend', () => pop.classList.remove('opening'), { once: true }); } } },
    h('span', { html: icon('settings') }), h('span', { class: 'ob' }, 'Настройки', summary ? h('small', {}, summary) : null),
    h('span', { class: 'caret', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10l5 5 5-5"/></svg>' }));
  return h('div', { class: 'opts-wrap' }, btn, pop);
}

/** «На читалку» второстепенной (контурной), пока главное - «Сохранить в папку»; el - кнопка или её обёртка lock() */
export const soft = (el, on) => { const b = el.matches && el.matches('.btn') ? el : el.querySelector('.btn.apply'); if (b) b.classList.toggle('soft', !!on); return el; };

/** строка «Готовое - в папке …» с кнопкой открыть */
export function outLine(path, label = 'Папка с готовым') {
  return h('div', { class: 'where' },
    h('button', { class: 'btn quiet', title: `Открыть в проводнике: ${path}`, onclick: () => openPath(path).catch(e => toast(String(e))) }, h('span', { html: icon('folder') }), label));
}

/** пустой раздел: перетащить папку, выбрать или сразу открыть папку-источник из настроек */
// с Мэйди (pose) - картинка слева, текст и кнопки справа
export const drop = (title, text, onChoose, src, onOpen, pose = 'hug') => h('section', { class: 'drop' + (pose ? ' with-maidy' : '') },
  pose ? maidy(pose, 'mz-bob') : h('span', { html: icon('folder') }),
  h('div', { class: 'mz-text' }, h('h2', {}, title), h('p', {}, text),
    h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
      src && onOpen ? h('button', { class: 'btn primary', title: src, onclick: () => onOpen(src) }, `Открыть «${src.split(/[\\/]/).filter(Boolean).pop()}»`) : null,
      h('button', { class: 'btn' + (src && onOpen ? '' : ' primary'), onclick: onChoose }, 'Выбрать папку'))));

/**
 * «На читалку» для «Книг» и «Комиксов»: готовое из папки на компьютере → в очередь на читалку и туда же переход.
 * Пока в папке готового пусто - окно: сначала сохранить (кнопкой раздела), иначе переносить нечего.
 * opts: { label, onSave - «Сохранить в папку» этого раздела, saveLabel }
 */
/**
 * 1.20: одна кнопка «В очередь на читалку» - всегда справа внизу раздела. Под надписью - что именно уйдёт:
 * отмеченные (если отмечены) или все подготовленные, которых ещё нет на читалке и в очереди.
 * plan() → { sel: [..] | null, files: [готовые файлы] , n, bytes, word: ['книга','книги','книг'] }; send(plan) - добавить
 */
/** надпись кнопки очереди - одна на всю программу: «В очередь на читалку» и под ней что уйдёт */
export const qLabel = sub => h('span', { class: 'qb-t' }, h('b', {}, 'В очередь на читалку'), h('small', {}, sub));
/** любая кнопка «В очередь на читалку» - одного вида (оливковая, значок, две строки); пусто - подсказка, а не серая кнопка */
export function qBtn(sub, run, title) {
  return h('button', { class: 'btn apply qbtn-big', title: title || `В очередь на читалку: ${sub}`, onclick: run }, h('span', { html: icon('apply') }), qLabel(sub));
}
export function queueButton(ctx, { plan, send, word, sub: subOf }) {
  const p = plan(), w = word || ['файл', 'файла', 'файлов'];
  const sub = subOf ? subOf(p) : p.sel ? `отмеченные: ${p.n} ${plural(p.n, ...w)} · ${size(p.bytes)}`
    : p.n ? `готовые: ${p.n} ${plural(p.n, ...w)} · ${size(p.bytes)}` : 'готового пока нет';
  const b = Q.applyButton(ctx, async () => {
    const q = plan();
    if (!q.sel && !q.n) { toast('Готового пока нет: отметьте файлы или нажмите «Подготовить»'); return false; }
    await send(q);
  }, { title: `Добавить в очередь на читалку: ${sub}. Записать - на странице «На читалку» вверху справа`,
    label: qLabel(sub) });
  b.classList.add('qbtn-big');
  return b;
}

export function toQueue(ctx, kind, opts = {}) {
  if (typeof opts === 'string') opts = { label: opts };
  // у «Комиксов» готовое лежит в двух папках (Manga и Comics) - opts.kinds
  const d = ctx.work(), kinds = opts.kinds || [kind], dir = d.dirs[kinds[0]];
  return Q.applyButton(ctx, async () => {
    const has = await Promise.all(kinds.map(k => call('dir_has_files', { path: d.dirs[k] }).catch(() => true)));
    if (!has.some(Boolean)) {
      const go = await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, 'Сначала сохраните в папку'),
        h('p', { style: { margin: 0 } }, `На читалку переносится уже готовое - из папки ${dir.split(/[\\/]/).slice(-2).join('\\')}. Сейчас она пустая: нажмите «${opts.saveLabel || 'Сохранить в папку'}», а потом «В очередь на читалку».`),
        h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', onclick: () => close('open') }, 'Всё равно открыть «На читалку»'),
          opts.onSave ? h('button', { class: 'btn primary', onclick: () => close('save') }, opts.saveLabel || 'Сохранить в папку') : h('button', { class: 'btn primary', onclick: () => close(false) }, 'Понятно'))));
      if (go === 'save' && opts.onSave) opts.onSave();
      return go === 'open';
    }
    // читалка подключена и готовое сверено - отправляем только то, чего на ней нет; иначе - папку целиком
    // (при проверке в очереди на читалку одинаковые файлы всё равно пропустятся)
    // свои пункты раздела (книги лежат на самой читалке - каждая встаёт на место исходной)
    const own = opts.items ? opts.items() : null;
    if (own) { if (!own.length) { toast('Готового пока нет'); return; } await Q.add(ctx, own, { quiet: true }); return; }
    const miss = opts.missing ? opts.missing() : null;
    if (miss && !miss.length) { toast('Всё готовое уже на читалке'); return; }
    await Q.add(ctx, miss ? miss.map(f => { const r = String(f.rel).replace(/\\/g, '/'), dr = r.split('/').slice(0, -1).join('/'), k = f.kind || kind;
      return { src: f.path, dst: [d.readerDirs[k], dr].filter(Boolean).join('/'), kind: k, label: r.split('/').pop() }; })
      : kinds.filter((k, i) => has[i]).map(k => ({ src: d.dirs[k], dst: d.readerDirs[k], kind: k, label: opts.label || `Готовое: ${d.dirs[k].split(/[\\/]/).filter(Boolean).pop()}` })), { quiet: true });
  }, { title: `Добавить готовое из ${kinds.map(k => d.dirs[k]).join(' и ')} и открыть «На читалку»` });
}

/* ---------------------------------------------------------------- «Исходные» и «Готовое»
 * Список раздела показывает либо исходную папку (куда вы скачиваете), либо папку готового (что уйдёт на читалку).
 * После сохранения раздел сам переключается на «Готовое». Новые исходные файлы, ещё не сохранённые, видны и там:
 * полоса «Новых: N» с кнопкой «Сохранить новые».
 * S: { view: 'src'|'ready', done: Set индексов сохранённых, ready: [{ rel, path, size, mtime }] }
 */
/** короткая дата: «сегодня 14:05», «вчера», «21 нояб.» */
export function shortDate(sec) {
  if (!sec) return '';
  const d = new Date(sec * 1000), now = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 864e5);
  if (diff === 0) return `сегодня в ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  if (diff === 1) return 'вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
/**
 * Одна метка состояния файла - одинаковая в «Книгах», «Комиксах» и «Готово для читалки».
 * s: { saving, err, savedNow, note, edited, ready (файл в готовом: { mtime, onReader }), queued, connected, fresh }
 */
/**
 * 1.19.42 (Этап 5): статус по словарю - значок + текст (дизайн-система, решение 2.6). Пока - в «Книгах».
 * s - то же, что у stateChip, плюс broken (файл не читается).
 */
const ST2 = { kept: ['lock', 'Не трогать'], dup: ['dups', 'Повтор'], busy: ['refresh', 'Готовлю…'], err: ['alert', 'Ошибка'], broken: ['alert', 'Не открылась'], edit: ['edit', 'Есть правки'], need: ['wand', 'Требует обработки'],
  ready: ['check', 'Готово к передаче'], queue: ['clock', 'В очереди'], reader: ['readers', 'На читалке'] };
export function stateKey(s) {
  if (s.broken) return 'broken';
  if (s.saving) return 'busy';
  if (s.err) return 'err';
  if (s.edited) return 'edit';
  const r = s.ready;
  if (s.queued) return 'queue';
  if (r && r.onReader === 'same') return 'reader';
  if (r || s.savedNow) return 'ready';
  return 'need';
}
export function st2(key, title, text0) {
  const [ic, text1] = ST2[key], text = text0 || text1;
  return h('span', { class: 'st2 ' + ({ edit: 'need', broken: 'err' }[key] || key), title }, h('span', { html: icon(ic) }), text);
}
export function stateChip2(s, need, words = {}) {
  const k = stateKey(s), r = s.ready, when = r && r.mtime ? ` ${shortDate(r.mtime)}` : '';
  const tip = { broken: s.broken, busy: 'Готовлю копию для читалки', err: s.err, edit: 'Вы что-то изменили - нажмите «Подготовить», чтобы правки попали в готовую книгу',
    need: need ? `Нажмите «Подготовить»: ${need}. Ваш файл не меняется` : 'Нажмите «Подготовить» - копия ляжет в «Готовое». Ваш файл не меняется',
    ready: [`Подготовлено${when}: копия в «Готовом»`, r && r.onReader === 'diff' ? 'на читалке другая версия - заменится при записи' : null, s.note].filter(Boolean).join('. '),
    queue: 'Ждёт записи на странице «На читалку» (вверху справа)', reader: `Подготовлено${when} и уже лежит на читалке` }[k];
  return st2(k, tip, words[k]);
}
/** та же папка на подключённой читалке (для сверки «уже на читалке») или null */
export function readerPath(ctx, kind) {
  const d = ctx.work(); if (!d || !d.connected) return null;
  return `${d.connected.replace(/[\\/]+$/, '')}\\${String(d.readerDirs[kind] || '').replace(/\//g, '\\')}`;
}
/** полоса о новых, ещё не сохранённых файлах - над списком «Готовое» */
export function freshBar(n, word, { onShow, onSave, busy, verb }) {
  if (!n) return null;
  const prep = verb === 'Подготовить';
  return h('div', { class: 'fresh-bar' }, h('span', { html: icon('plus') }),
    h('div', {}, h('b', {}, prep ? `Ещё не подготовлено: ${n}` : `Новых в «Скачанном»: ${n}`), h('small', {}, prep ? `${plural(n, word[0], word[1], word[2])} на компьютере ещё без копии в «Готовом»` : `${plural(n, word[0], word[1], word[2])} ещё не ${n === 1 ? 'сохранён' : 'сохранены'} в готовое`)),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn quiet', onclick: onShow }, 'Показать'),
    h('button', { class: 'btn primary', disabled: !!busy, onclick: onSave }, prep ? 'Подготовить' : 'Сохранить новые'));
}
/**
 * «Готовое для читалки»: что лежит в папке готового и что из этого уже на читалке.
 * Сверху - сводка (сколько готово, сколько уже на читалке, сколько ещё нет) и одна кнопка: отправить недостающее;
 * ниже - фильтр и файлы со статусом. Двойного щелчка нет: «Показать в папке» и «На читалку» - в меню «⋯» у файла.
 * opts: { ctx, kind, dir (папка готового), scope, icon, thumb(f) → элемент обложки или null, rerender }
 */
export function readyView(S, opts) {
  const RL = listLimit(S, 'ready' + (opts.kind || ''), [S.readyFilter, S.readyQ, opts.scope, opts.tree ? 't' : opts.group ? 'g' : 'f'].join('|'));
  const { ctx, kind, dir, scope } = opts, d = ctx.work();
  const nrm = x => String(x || '').replace(/\\/g, '/');
  const all = S.ready.filter(f => !scope || inScope(nrm(f.rel).split('/').slice(0, -1).join('/'), scope));
  const short = dir.split(/[\\/]/).filter(Boolean).slice(-2).join('\\');
  if (opts.only === 'on' && !all.some(f => f.onReader === 'same')) return d.connected
    ? mzEmpty('peek', 'На читалке пока пусто', all.length ? `${all.length} ${plural(all.length, 'файл готов', 'файла готовы', 'файлов готовы')} и ждут. Нажмите «В очередь на читалку» - перенесу только то, чего там ещё нет.` : `Сначала «${opts.verb || 'Сохранить в папку'}», потом «В очередь на читалку» - после записи файлы появятся здесь.`)
    : mzEmpty('usb', 'Читалка не подключена', 'Подключите её кабелем и выберите на читалке «Связь с ПК» - покажу, что из готового уже на ней.');
  if (!all.length) return h('div', { class: 'ready-empty' }, h('span', { html: icon('folder') }),
    h('b', {}, 'Готового пока нет'),
    h('p', {}, `Нажмите «${opts.verb || 'Сохранить в папку'}» - обработанные файлы появятся здесь (папка ${short}). Отсюда они уходят на читалку.`));
  // где каждый файл: на читалке / ждёт в очереди на читалку / ещё нет
  const dirs = (opts.dirs || [dir]).map(x => nrm(x).toLowerCase());
  const q = Q.list(ctx), dirQueued = q.some(x => dirs.includes(nrm(x.src).toLowerCase()));
  const queued = new Set(q.map(x => nrm(x.src).toLowerCase()));
  // opts.inPlace - готовое заменит исходные на самой читалке: сверка с папкой книг на читалке тут ни при чём
  const where = f => opts.inPlace ? (dirQueued || queued.has(nrm(f.path).toLowerCase()) ? 'wait' : 'unknown') : f.onReader === 'same' ? 'on' : (dirQueued || queued.has(nrm(f.path).toLowerCase())) ? 'wait' : f.onReader == null ? 'unknown' : 'off';
  const st = all.map(f => [f, where(f)]);
  const n = k => st.filter(([, w]) => w === k).length;
  // opts.skip(f) - готовое, которое не отправлять (например, старая копия после смены вида серии)
  const missing = st.filter(([f, w]) => w === 'off' && !(opts.skip && opts.skip(f))).map(([f]) => f);
  const total = all.reduce((a, f) => a + (f.size || 0), 0), missBytes = missing.reduce((a, f) => a + (f.size || 0), 0);
  const F = opts.only || S.readyFilter || 'all';
  const shown = st.filter(([, w]) => F === 'all' || (F === 'off' ? w === 'off' || w === 'unknown' : F === w));
  const item = opts.item || (f => { const dirRel = nrm(f.rel).split('/').slice(0, -1).join('/'), k = f.kind || kind;
    return { src: f.path, dst: [d.readerDirs[k], dirRel].filter(Boolean).join('/'), kind: k, label: nrm(f.rel).split('/').pop() }; });
  const send = list => Q.addAndGo(ctx, list.map(item));
  // выбор: щелчок по строке; действия с выбранным - в полосе над списком
  const sel = S.readySel = S.readySel || new Set();
  for (const p of [...sel]) if (!all.some(f => f.path === p)) sel.delete(p);
  const picked = all.filter(f => sel.has(f.path));
  const toggle = f => { sel.has(f.path) ? sel.delete(f.path) : sel.add(f.path); opts.rerender(); };
  const remove = async list => {
    const ok = await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, list.length === 1 ? `Убрать «${nrm(list[0].rel).split('/').pop()}» из готового?` : `Убрать из готового: ${list.length}?`),
      h('p', { style: { margin: 0 } }, 'Файлы уйдут в корзину Windows - их можно вернуть оттуда. Ваши файлы не трогаются, на читалке ничего не меняется. Убранное снова станет «новым» - его можно сохранить заново.'),
      h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', onclick: () => close(false) }, 'Отмена'), h('button', { class: 'btn primary', onclick: () => close(true) }, 'Убрать в корзину'))));
    if (!ok) return;
    try { const n = await call('ready_remove', { paths: list.map(f => f.path) }); toast(`Убрано в корзину: ${n}`); list.forEach(f => sel.delete(f.path)); if (opts.onRemoved) opts.onRemoved(); }
    catch (e) { toast(String(e)); }
  };
  const QQ = (S.readyQ || '').trim().toLowerCase();
  const found = QQ ? shown.filter(([f]) => `${nrm(f.rel)} ${(opts.title && opts.title(f)) || ''} ${(opts.sub && opts.sub(f)) || ''}`.toLowerCase().includes(QQ)) : shown;
  const multi = sel.size > 0, pick = opts.onPick;
  const fileRow = (f, w, deep) => { const parts = nrm(f.rel).split('/'), name = parts.pop();
      return rowEl({ multi, checked: sel.has(f.path), picked: pick && opts.cur === f.path, cls: w + (opts.group ? ' vol' : '') + (deep ? ' deep' : ''), tip: f.rel,
        cover: (opts.thumb && opts.thumb(f)) || h('span', { class: 'ic', html: icon(opts.icon || 'books') }),
        title: (opts.title && opts.title(f)) || name,
        sub: [(opts.sub && opts.sub(f)) || parts.join(' / '), size(f.size)].filter(Boolean).join(' · '),
        tags: [opts.fmt ? h('span', { class: 'chip mute' }, (name.match(/\.(fb2\.zip|[a-z0-9]+)$/i) || ['', ''])[1].toUpperCase()) : null,
          (opts.chip || stateChip2)({ ready: f, queued: w === 'wait', connected: !!d.connected })],
        menu: [
          opts.onOpen ? { label: 'Открыть книгу', onClick: () => opts.onOpen(f) } : null,
          opts.onEdit ? { label: 'Изменить', hint: 'обложку, название, текст - у исходной книги', onClick: () => opts.onEdit(f) } : null,
          { label: 'Показать в папке', hint: 'откроется проводник с этим файлом', onClick: () => openPath(f.path).catch(e => toast(String(e))) },
          w !== 'on' && w !== 'wait' ? { label: 'В очередь на читалку', hint: 'только этот файл', onClick: () => send([f]) } : null,
          ...(opts.extraMenu ? opts.extraMenu(f) : []),
          { label: 'Убрать из готового…', hint: 'в корзину Windows', onClick: () => remove([f]) },
        ].filter(Boolean),
        onToggle: () => toggle(f), onClick: pick ? () => pick(f) : null, onOpen: opts.onOpen ? () => opts.onOpen(f) : null }); };
  // серии (комиксы): те же строки серий и папок томов, что в «Скачанном»
  const opened = S.readyOpen = S.readyOpen || new Set();
  const groupedRows = () => {
    const gs = new Map();
    for (const [f, w] of found) { const gi = opts.group(f); let g = gs.get(gi.key); if (!g) gs.set(gi.key, g = Object.assign({ files: [] }, gi)); g.files.push([f, w, gi.sub || '']); }
    const head = (g, list, key, title, cls, sub) => { const fs = list.map(x => x[0]), on = list.filter(x => x[1] === 'on').length, isOpen = opened.has(key) || !!QQ;
      const allSel = fs.every(f => sel.has(f.path)), bytes = fs.reduce((a, f) => a + (f.size || 0), 0);
      return rowEl({ multi, checked: allSel, cls: 'series' + (cls ? ' ' + cls : '') + (isOpen ? ' open' : ''), tip: g.tip || title,
        cover: treeTwisty(isOpen, () => { opened.has(key) ? opened.delete(key) : opened.add(key); opts.rerender(); }),
        title, sub: [sub, size(bytes)].filter(Boolean).join(' · '),
        tags: [cls ? null : (opts.groupTags ? opts.groupTags(g) : null), groupChip(list.length, on, list.filter(x => x[1] === 'wait').length, !!d.connected)],
        menu: [list.some(x => x[1] === 'off') ? { label: 'В очередь на читалку', hint: 'чего там ещё нет', onClick: () => send(list.filter(x => x[1] === 'off').map(x => x[0])) } : null,
          { label: 'Показать в папке', onClick: () => openPath(fs[0].path).catch(e => toast(String(e))) },
          { label: 'Убрать из готового…', hint: 'в корзину Windows', onClick: () => remove(fs) }].filter(Boolean),
        onToggle: () => { if (allSel) fs.forEach(f => sel.delete(f.path)); else fs.forEach(f => sel.add(f.path)); opts.rerender(); },
        onClick: () => { opened.has(key) ? opened.delete(key) : opened.add(key); opts.rerender(); },
        onOpen: () => { opened.has(key) ? opened.delete(key) : opened.add(key); opts.rerender(); } }); };
    const rows = []; let n = 0;
    for (const g of gs.values()) {
      if (n > 2000) break;
      rows.push(head(g, g.files, g.key, g.title, '', `${g.files.length} ${plural(g.files.length, 'файл', 'файла', 'файлов')}`));
      if (!(opened.has(g.key) || QQ)) continue;
      const subs = new Map(); g.files.forEach(x => { (subs.get(x[2]) || subs.set(x[2], []).get(x[2])).push(x); });
      if (subs.size > 1) for (const [sd, list] of subs) { const k = g.key + '#' + sd;
        rows.push(head(g, list, k, sd || 'в папке серии', 'sub', `${list.length} ${plural(list.length, 'файл', 'файла', 'файлов')}`));
        if (opened.has(k) || QQ) { rows.push(...list.map(x => fileRow(x[0], x[1], true))); n += list.length; } }
      else { rows.push(...g.files.map(x => fileRow(x[0], x[1]))); n += g.files.length; }
    }
    return rows;
  };
  // папки (комиксы): та же структура папок, что в «Скачанном»
  const shut = S.readyShut = S.readyShut || new Set();
  const treedRows = () => {
    const t = buildTree(found.map(x => ({ data: x, path: opts.tree(x[0]) })));
    const top = t.kids.size;
    const isOpen = (k, depth) => !!QQ || opened.has(k.key) || (depth === 0 && top <= 2 && !shut.has(k.key));
    const flip = (k, depth) => { if (isOpen(k, depth)) { opened.delete(k.key); shut.add(k.key); } else { opened.add(k.key); shut.delete(k.key); } opts.rerender(); };
    const rows = treeRows(t, { isOpen, limit: RL.n,
      leafRow: x => fileRow(x[0], x[1]),
      folderRow: (k, depth, open) => { const fs = k.all.map(x => x[0]), on = k.all.filter(x => x[1] === 'on').length, wait = k.all.filter(x => x[1] === 'wait').length;
        const allSel = fs.every(f => sel.has(f.path)), bytes = fs.reduce((a, f) => a + (f.size || 0), 0), dirs = k.kids.size;
        return rowEl({ multi, checked: allSel, cls: 'series folder' + (open ? ' open' : ''), tip: k.parts.join(' / '),
          cover: treeTwisty(open, () => flip(k, depth)), title: k.name,
          sub: [dirs ? `${dirs} ${plural(dirs, 'папка', 'папки', 'папок')}` : null, `${fs.length} ${plural(fs.length, 'файл', 'файла', 'файлов')}`, size(bytes)].filter(Boolean).join(' · '),
          tags: [opts.folderTags ? opts.folderTags(fs) : null, groupChip(fs.length, on, wait, !!d.connected)],
          menu: [k.all.some(x => x[1] === 'off') ? { label: 'В очередь на читалку', hint: 'чего там ещё нет', onClick: () => send(k.all.filter(x => x[1] === 'off').map(x => x[0])) } : null,
            { label: 'Показать в папке', onClick: () => openPath(fs[0].path.replace(/[\\/][^\\/]*$/, '')).catch(e => toast(String(e))) },
            { label: 'Убрать из готового…', hint: `${fs.length} в корзину Windows`, onClick: () => remove(fs) }].filter(Boolean),
          onToggle: () => { if (allSel) fs.forEach(f => sel.delete(f.path)); else fs.forEach(f => sel.add(f.path)); opts.rerender(); },
          onClick: () => flip(k, depth), onOpen: () => flip(k, depth) }); } });
    return rows.cut ? [...rows, moreRows(() => { RL.n += LIST_STEP * 2; opts.rerender(); })] : rows;
  };
  return h('div', { class: 'ready', title: `Папка ${short}: сюда «Подготовить» кладёт обработанное, отсюда оно уходит на читалку.` },
    // строка над списком - та же, что в «Ваших файлах»: фильтр, поиск, «Выбрать несколько»
    listTools({ key: 'ready',
      filters: d.connected && !opts.only && !opts.inPlace ? [['all', `Все ${all.length}`], n('off') || F === 'off' ? ['off', `Не на читалке ${n('off')}`] : null, n('on') || F === 'on' ? ['on', `На читалке ${n('on')}`] : null, n('wait') ? ['wait', `В очереди ${n('wait')}`] : null].filter(Boolean) : null,
      value: F, onFilter: id => { S.readyFilter = id; opts.rerender(); },
      note: d.connected ? null : h('small', { class: 'hint', style: { margin: 0 }, title: 'Подключите читалку - покажу, что уже на ней' }, 'читалка не подключена'),
      q: S.readyQ || '', onQ: v => { S.readyQ = v; opts.rerender(); },
      all: { keys: () => found.map(([f]) => f.path), sel, onChange: () => opts.rerender() } }),
    // чего нет на читалке - одной строкой над списком, с кнопкой отправить всё недостающее
    !picked.length && missing.length && !opts.only ? h('div', { class: 'fresh-bar miss-bar' }, h('span', { html: icon('apply') }),
      h('div', {}, h('b', {}, `Ещё не на читалке: ${missing.length}`), h('small', {}, `${size(missBytes)} - остальное (${all.length - missing.length}) там уже есть`)),
      h('span', { class: 'grow' }), h('button', { class: 'btn apply', onclick: () => send(missing) }, h('span', { html: icon('apply') }), 'Отправить недостающие')) : null,
    picked.length ? selBar({ count: picked.length, bytes: picked.reduce((a, f) => a + (f.size || 0), 0), onClear: () => { sel.clear(); opts.rerender(); },
      actions: [h('button', { class: 'btn quiet', onclick: () => remove(picked) }, 'Убрать из готового…'),
        h('button', { class: 'btn apply', onclick: () => send(picked) }, h('span', { html: icon('apply') }), `В очередь на читалку (${picked.length})`)] }) : null,
    h('div', { class: 'ready-list' }, found.length ? (opts.tree ? treedRows() : opts.group ? groupedRows() : [...found.slice(0, RL.n).map(([f, w]) => fileRow(f, w)),
        found.length > RL.n ? moreRows(() => { RL.n += LIST_STEP * 2; opts.rerender(); }) : null])
      : QQ ? mzEmpty('ask', `По «${S.readyQ.trim()}» ничего нет`, 'Поиск идёт по имени файла, названию и автору.', [h('button', { class: 'btn', onclick: () => { S.readyQ = ''; opts.rerender(); } }, 'Очистить поиск')])
      : h('p', { class: 'empty-note', style: { padding: '20px' } }, F === 'off' ? 'Всё готовое уже на читалке.' : 'Здесь пусто.')));
}

/* ---------------------------------------------------------------- общие части списков («Ваши файлы» и «Готово для читалки») */
/** строка над списком: фильтр слева; справа - поиск и «Выбрать несколько» */
export function listTools({ key, filters, value, onFilter, note, extra, q, onQ, all }) {
  let t;
  // флажок «выбрать все» стоит над колонкой флажков строк: пусто / часть / все показанные
  let selAll = null;
  if (all) {
    const keys = all.keys(), n = keys.filter(k => all.sel.has(k)).length;
    const box = h('input', { type: 'checkbox', checked: n > 0 && n === keys.length, 'aria-label': n ? 'Снять выбор' : 'Выбрать все',
      onchange: () => { if (n) all.sel.clear(); else keys.forEach(k => all.sel.add(k)); all.onChange(); } });
    box.indeterminate = n > 0 && n < keys.length;
    selAll = h('label', { class: 'sel-all', title: n ? 'Снять выбор' : 'Выбрать все показанные - или отмечайте строки по одной (флажок слева у строки, Ctrl+щелчок)' }, box, h('span', { class: 'box', html: CHECK }));
  }
  return h('div', { class: 'list-tools' },
    selAll,
    filters && filters.length > 1 ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Показать' }, filters.map(([id, label]) => h('button', { 'aria-pressed': value === id, onclick: () => onFilter(id) }, label))) : null,
    note || null,
    h('span', { class: 'grow' }),
    extra || null,
    onQ ? h('label', { class: 'search' }, h('span', { html: icon('search') }), h('input', { type: 'search', placeholder: 'Поиск', 'aria-label': 'Поиск', value: q || '', 'data-k': key,
      oninput: e => { const v = e.target.value; clearTimeout(t); t = setTimeout(() => { onQ(v); const i = document.querySelector(`.list-tools input[data-k="${key}"]`); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 200); } })) : null);
}
/** полоса «Выбрано: N» с действиями */
export function selBar({ count, bytes, onClear, actions }) {
  return h('div', { class: 'ready-sel' }, h('b', {}, `Выбрано: ${count}`), bytes ? h('span', {}, size(bytes)) : null,
    h('button', { class: 'link', onclick: onClear }, 'снять выбор'), h('span', { class: 'grow' }), ...actions);
}
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
/** стрелка «развернуть» у строки серии или папки томов */
export const treeTwisty = (open, onToggle) => h('button', { class: 'tw', type: 'button', title: open ? 'Свернуть' : 'Развернуть', 'aria-expanded': String(open), html: icon('right'),
  onclick: e => { e.stopPropagation(); onToggle(); }, ondblclick: e => e.stopPropagation() });
/** дерево папок: leaves [{ data, path: ['Манга', 'BERSERK', 'Том 1'] }] → узлы { key, name, parts, kids: Map, leaves: [], all: [] } */
export function buildTree(leaves) {
  const root = { key: 'f:', name: '', parts: [], kids: new Map(), leaves: [], all: [] };
  for (const lf of leaves) {
    let n = root; n.all.push(lf.data);
    for (const part of lf.path) {
      const id = part.toLowerCase(); let k = n.kids.get(id);
      if (!k) n.kids.set(id, k = { key: `${n.key}/${id}`, name: part, parts: [...n.parts, part], kids: new Map(), leaves: [], all: [] });
      k.all.push(lf.data); n = k;
    }
    n.leaves.push(lf.data);
  }
  return root;
}
const byName = (a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true, sensitivity: 'base' });
/** строки дерева: сначала папки (свернуть/развернуть), потом файлы; отступ - по глубине (флажки строк остаются в одной колонке) */
export function treeRows(node, { isOpen, folderRow, leafRow, limit = 3000 }) {
  const out = []; let n = 0;
  const ind = (el, depth) => { if (depth) { el.classList.add('tr-ind'); el.style.setProperty('--ind', `${depth * 24}px`); } return el; };
  const walk = (nd, depth) => {
    for (const k of [...nd.kids.values()].sort(byName)) {
      if (n++ > limit) return;
      const open = isOpen(k, depth); out.push(ind(folderRow(k, depth, open), depth));
      if (open) walk(k, depth + 1);
    }
    for (const lf of nd.leaves) { if (n++ > limit) return; out.push(ind(leafRow(lf, depth), depth)); }
  };
  walk(node, 0);
  out.cut = n > limit; // показана часть: дальше - следующей порцией при прокрутке
  return out;
}

/* ---------------------------------------------------------------- длинные списки - порциями */
/** Строки рисуются порциями: сначала столько, сколько видно (с запасом), следующие - когда до конца списка
 *  остаётся меньше экрана. Так список из сотен книг или томов открывается и переключается сразу. */
/** где лежит: три шага с точкой и состоянием справа; путь - во всплывающей подсказке (и только если место есть) */
export function trail(rows) {
  return h('ol', { class: 'trail' }, rows.map(r => h('li', { class: r.done ? 'ok' : r.off ? 'off' : '', title: r.path || null },
    h('i', { 'aria-hidden': 'true' }), h('span', {}, r.label), h('em', {}, r.state))));
}
export const LIST_STEP = 150;
export function moreRows(onMore) {
  const el = h('div', { class: 'more-rows', 'aria-hidden': 'true' });
  requestAnimationFrame(() => {
    const root = el.closest('.blist') || null; if (!el.isConnected) return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); onMore(); } }, { root, rootMargin: '0px 0px 900px 0px' });
    io.observe(el);
  });
  return el;
}
/** сколько строк рисовать: своё число для каждого вида списка - при смене вида, отбора или поиска снова с начала */
export function listLimit(S, slot, key) {
  S._lim = S._lim || {};
  const st = S._lim[slot];
  if (!st || st.key !== key) S._lim[slot] = { key, n: LIST_STEP };
  return S._lim[slot];
}
/** метка серии в «Готовом»: сколько на читалке */
function groupChip(n, on, wait, conn) {
  return conn ? (on === n ? h('span', { class: 'chip st ok', title: 'Все файлы уже на читалке' }, 'на читалке')
      : wait ? h('span', { class: 'chip st wait' }, `${wait} в очереди на читалку`) : h('span', { class: 'chip st done', title: `На читалке ${on} из ${n}` }, on ? `на читалке ${on} из ${n}` : 'не на читалке'))
    : h('span', { class: 'chip st done' }, 'готово');
}
/** строка списка: кружок (в режиме выбора), обложка, название, подпись, метки, «⋯». Щелчок - выбрать/посмотреть, двойной - открыть */
export function rowEl({ multi, checked, picked, cls, tip, cover, title, sub, tags, menu, onToggle, onClick, onOpen }) {
  return h('div', { class: 'ready-row' + (cls ? ' ' + cls : '') + (multi ? ' multi' : '') + (checked ? ' sel' : '') + (picked ? ' picked' : ''), role: 'option',
      'aria-selected': String(multi ? !!checked : !!picked), tabindex: 0, title: tip || null,
      onclick: e => { if (e.target.closest('.hist')) return; if (onToggle && (multi || e.ctrlKey || e.metaKey)) onToggle(); else if (onClick) onClick(); },
      ondblclick: e => { if (!multi && onOpen && !e.target.closest('.hist, .rck')) onOpen(); },
      onkeydown: e => { if (e.key === ' ' && onToggle) { e.preventDefault(); onToggle(); } else if (e.key === 'Enter') { if (multi) onToggle(); else if (onOpen) onOpen(); } } },
    // флажок строки: виден при наведении и когда что-то выбрано; место под него есть всегда - строки не прыгают
    onToggle ? h('span', { class: 'rck', role: 'checkbox', 'aria-checked': String(!!checked), 'aria-label': 'Отметить', html: CHECK,
      onclick: e => { e.stopPropagation(); onToggle(); }, ondblclick: e => e.stopPropagation() }) : h('span', { class: 'rck none' }),
    cover,
    h('div', { class: 'nm' }, h('b', {}, title), sub ? h('small', {}, sub) : null),
    h('div', { class: 'tags' }, ...(tags || []).filter(Boolean)),
    menu && menu.length ? menuButton('', menu, { cls: 'quiet icon-only', icon: 'more', title: 'Ещё' }) : h('span'));
}


/* ---------- подпапки: работать с одной, не трогая всю папку */
const norm = d => String(d || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
/** входит ли папка элемента в выбранную (сама или вложенная); пустая - всё */
export const inScope = (dir, scope) => { const d = norm(dir), s = norm(scope); return !s || d === s || d.startsWith(s + '/'); };
/** список подпапок с числом файлов (вместе с вложенными): [{ dir, name, depth, count }] */
function subdirs(dirs) {
  const n = new Map();
  for (const d of dirs) { const parts = norm(d).split('/').filter(Boolean); for (let i = 1; i <= parts.length; i++) { const k = parts.slice(0, i).join('/'); n.set(k, (n.get(k) || 0) + 1); } }
  return [...n.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru')).map(([dir, count]) => ({ dir, count, depth: dir.split('/').length - 1, name: dir.split('/').pop() }));
}
/** выбор «с чем работаем»: вся папка или одна подпапка (со вложенными) */
export function scopeSelect(dirs, scope, onPick, total) {
  const list = subdirs(dirs);
  if (!list.length) return null;
  // значок; пока выбрана одна подпапка - рядом её имя (видно, что показана не вся папка)
  const cur = list.find(x => x.dir === norm(scope));
  return h('div', { class: 'scope' + (cur ? ' on' : '') },
    selectMenu({ value: norm(scope), label: 'Какую папку показать', icon: 'filter', width: 360, align: 'right', onChange: onPick, cls: cur ? '' : 'icon-only',
      title: cur ? `Показана только подпапка «${cur.name}» (${cur.count}). Щёлкните, чтобы выбрать другую или всю папку` : `Показать только одну подпапку. Сейчас - вся папка (${total})`,
      options: [{ value: '', label: 'Вся папка', side: String(total), short: '' }, { sep: 'Только одна папка' },
        ...list.map(x => ({ value: x.dir, label: x.name, side: String(x.count), depth: x.depth, short: x.name }))] }));
}
