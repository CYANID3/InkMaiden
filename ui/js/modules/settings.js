// «Настройки»: основное, папки, как сохраняются файлы, удобства, для опытных (данные и сброс), и по разделу на каждую сохранённую читалку
// (название, папки на компьютере и на читалке, профиль, «Сделать текущей», «Забыть»).
import * as UPD from '../update.js';
import { call, openPath, pickFolder } from '../api.js';
import { h, fill, toast, size, inch, date, icon, dialog, menuButton, plural, maidy, guard, readerPathProblem, firmwareProblem } from '../ui.js';
import { confirm } from './editor.js';
import { pathAnimSwitch } from '../pathanim.js';
import * as GUIDE from '../guide.js';
import { libPath } from '../upload.js';
import { agreeText } from '../agree.js';
import { showNews, newsFor } from '../news.js';

let C, root, tab = 'general', off, animKind = 'books';
// 1.21: третье - куда по умолчанию, от папки программы (<читалка> - папка читалки в «Читалки»)
const KINDS = [['books', 'Книги', 'Библиотека\\Книги'], ['comics', 'Комиксы', 'Библиотека\\Комиксы'], ['manga', 'Манга', 'Библиотека\\Манга'], ['wallpapers', 'Заставки', 'Читалки\\<читалка>\\Заставки'], ['sleep', 'Иконки сна', 'Читалки\\<читалка>\\Иконки сна'], ['other', 'Другое', 'Читалки\\<читалка>\\Прочее']];
const READER = { books: true, comics: true, manga: true, wallpapers: true, other: true };
const sep = () => (C.info.root.includes('\\') ? '\\' : '/');

export default {
  id: 'settings', title: 'Настройки', icon: 'settings',
  mount(main, ctx) {
    C = ctx; root = h('div', { class: 'page' }); main.append(root);
    off = ctx.onDevices(() => root.isConnected && render());
    render();
  },
  unmount() { off && off(); },
  /** открыть подраздел: general | paths | saving | comfort | data | dev:<id> */
  open(t) { tab = t; if (root && root.isConnected) render(); },
};

function render() {
  if ((tab.startsWith('dev:') && !C.device(tab.slice(4))) || tab === 'help') tab = 'general';
  const nav = (id, label, extra) => h('button', { 'aria-current': tab === id, onclick: () => { tab = id; render(); } }, extra || null, label);
  fill(root,
    h('header', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Настройки'), h('p', {}, 'Тема, папки и ваши читалки.'))),
    h('div', { class: 'settings' },
      h('nav', { class: 'snav', 'aria-label': 'Подразделы настроек' },
        nav('general', 'Основное'), nav('paths', 'Папки'), nav('saving', 'Как сохраняются файлы'), nav('comfort', 'Удобства'), nav('data', 'Для опытных'),
        h('button', { class: 'snav-guide', title: 'Открыть руководство с картинками', onclick: () => GUIDE.open(C) }, 'Как пользоваться', h('span', { class: 'go', html: icon('arrow') })),
        C.dev.devices.length ? h('div', { class: 'sep' }, 'Читалки') : null,
        C.dev.devices.map(d => nav(`dev:${d.id}`, C.dev.devices.filter(o => o.name === d.name).length > 1 ? `${d.name} · ${d.id}` : d.name, d.photo ? h('img', { src: d.photo, alt: '' }) : h('span', { html: icon('readers'), style: { width: '18px' } })))),
      h('div', { class: 'sbody' }, tab === 'paths' ? paths() : tab === 'saving' ? saving() : tab === 'comfort' ? comfort() : tab === 'data' ? data() : tab.startsWith('dev:') ? device(C.device(tab.slice(4))) : general())));
}

/* ---------------------------------------------------------------- общие */
function general() {
  const theme = C.config.theme || (() => { try { return localStorage.getItem('inkmaiden-theme'); } catch (e) { return null; } })() || 'light';
  const cur = C.cur();
  return [
    h('section', { class: 'panel' }, h('h2', {}, 'Текущая читалка'),
      cur ? h('p', { class: 'hint', style: { margin: 0 } }, `Сейчас: ${cur.name}. Программа готовит файлы под неё. Подключите другую - она выберется сама.`)
        : h('p', { class: 'hint', style: { margin: 0 } }, 'Читалок пока нет - подключите PocketBook по USB.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Тема'),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Тема' },
        [['light', 'Светлая'], ['dark', 'Тёмная'], ['auto', 'Как в Windows']].map(([v, t]) => h('button', { 'aria-pressed': theme === v, onclick: () => { C.setTheme(v); C.config.theme = v; render(); C.set('theme', v).catch(() => {}); } }, t)))),
    h('section', { class: 'panel' }, h('h2', {}, 'Обновления'),
      h('div', { class: 'upd-row' }, h('b', {}, `Версия ${C.info.version}`),
        h('button', { class: 'btn', onclick: async e => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Проверяю…'; await UPD.check(C); b.disabled = false; b.textContent = 'Проверить обновления'; } }, 'Проверить обновления')),
      toggle('updateCheck', 'Проверять при запуске', 'Если выйдет новая версия, вверху появится кнопка «Обновить».')),
    h('section', { class: 'panel' }, h('div', { class: 'mz-about' }, h('div', {},
      h('div', { class: 'brandline' }, h('img', { src: 'img/icon.png', alt: '' }), h('b', {}, 'InkMaiden')),
      h('p', { class: 'hint', style: { margin: '8px 0 0' } }, `Версия ${C.info.version} · знает ${C.info.models.length} ${plural(C.info.models.length, 'модель', 'модели', 'моделей')} PocketBook`),
      h('p', { style: { margin: '14px 0 0', maxWidth: '52ch' } }, 'Мэйди - помощница InkMaiden. Готовит книги, мангу и заставки под вашу читалку и следит, чтобы на неё не попало лишнее.'),
      h('div', { class: 'mz-btns' }, h('button', { class: 'btn', onclick: () => C.welcome && C.welcome() }, 'Показать приветствие'),
        newsFor(C.info.version) ? h('button', { class: 'btn', onclick: () => showNews(C, C.info.version, () => C.show('settings')) }, 'Что изменилось в этой версии') : null,
        h('button', { class: 'btn quiet', onclick: () => dialog(close => h('div', { class: 'dlg agree-dlg' }, h('h2', {}, 'Условия использования'), agreeText(), h('div', { class: 'dlg-foot' }, h('button', { class: 'btn primary', onclick: () => close() }, 'Понятно')))) }, 'Условия использования'))),
      maidy('sit', 'mz-breathe')))];
}

/** переключатель из behavior: подпись и пояснение под ней */
function toggle(key, label, hint) {
  return h('label', { class: 'check', style: { alignItems: 'flex-start' } },
    h('input', { type: 'checkbox', checked: C.behavior(key), onchange: async e => { await C.set('behavior', Object.assign({}, C.config.behavior, { [key]: e.target.checked })); } }),
    h('span', {}, label, h('small', { class: 'hint', style: { display: 'block', margin: 0 } }, hint)));
}

/* ---------------------------------------------------------------- как сохраняются файлы */
function saving() {
  return [
    h('section', { class: 'panel' }, h('h2', {}, 'Библиотека в папке программы'),
      h('p', { class: 'hint', style: { margin: 0, maxWidth: '64ch' } }, 'Книги, манга и комиксы лежат в папке программы: Библиотека\\Книги, Манга и Комиксы. Вы копируете туда файлы (перетаскиванием или «Добавить»), программа правит их прямо там, и на читалку уходят уже изменённые. Ваши файлы в других папках не трогаются. Самый первый оригинал каждого файла сохраняется в «Бэкапы\\Библиотека».'),
      h('div', { class: 'mz-btns' }, ['books', 'manga', 'comics'].map(k => h('button', { class: 'btn', onclick: () => openPath(libPath(C, k)).catch(e => toast(String(e))) }, h('span', { html: icon('folder') }), { books: 'Книги', manga: 'Манга', comics: 'Комиксы' }[k])),
        h('button', { class: 'btn quiet', onclick: () => openPath(`${C.info.root}${sep()}Бэкапы${sep()}Библиотека`).catch(() => toast('Папки ещё нет - она появится при первой правке.')) }, 'Бэкапы'))),
    h('section', { class: 'panel' }, h('h2', {}, 'Запасные копии'),
      toggle('backup', 'Сохранять прежнюю иконку сна', 'Перед заменой старая иконка копируется на компьютер - её можно вернуть.'),
      toggle('openFolderAfterSave', 'Открывать папку с готовым', 'После сохранения книг и комиксов открывать её в проводнике. Обычно не нужно - готовое и так видно в разделе.'))];
}

/* ---------------------------------------------------------------- удобства */
function comfort() {
  return [
    h('section', { class: 'panel' }, h('h2', {}, 'Удобства'),
      toggle('autoSave', 'Запоминать новые читалки', 'Подключили новую читалку - программа её запомнит и узнает в следующий раз.'),
      toggle('diagAutoRemove', 'Убирать проверку с читалки после отчёта', 'Когда отчёт о читалке получен, программа сама уберёт с неё свою проверку.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Подсказки'),
      h('div', { class: 'mz-btns' },
        h('button', { class: 'btn', onclick: () => GUIDE.open(C) }, 'Открыть руководство'),
        h('button', { class: 'btn', onclick: () => C.welcome && C.welcome() }, 'Показать приветствие')))];
}

/* ---------------------------------------------------------------- папки и история */
/**
 * Поле пути: ввести, выбрать папку, взять из «Моих путей» или недавних, сохранить под своим названием, открыть.
 * opts.reader - путь на читалке (без выбора папки на компьютере)
 */
function pathRow(value, placeholder, onSave, opts = {}) {
  // длинный путь: виден конец (сама папка), полный - в подсказке
  const end = () => { inp.title = inp.value || placeholder || ''; requestAnimationFrame(() => { if (document.activeElement !== inp) inp.scrollLeft = inp.scrollWidth; }); };
  // неверный путь не сохраняется: красная рамка и подсказка, что сделать
  const inp = h('input', { class: 'input', value: value || '', placeholder, 'aria-label': opts.label || placeholder, onchange: e => { if (box.check()) onSave(e.target.value.trim()); }, onblur: end });
  const check = opts.reader ? readerPathProblem
    : v => !v || /^([a-z]:[\\/]|\\\\)/i.test(v) ? null : 'Нужен полный путь, например D:\\Книги, - или выберите папку кнопкой справа.';
  let box;
  end(); setTimeout(end, 60);
  if (opts.reader) { box = guard(inp, check, { el: h('div', { class: 'prow reader' }, inp) }); return box; }
  const set = p => { inp.value = p; box.check(); onSave(p); };
  // одна кнопка-меню вместо трёх: выбрать на диске, открыть, мои пути, недавние, сохранить под названием
  const menu = menuButton('', () => {
    const saved = C.savedPaths(), recent = [...new Set(Object.values(C.config.history || {}).flat())].slice(0, 8);
    const short = p => p.split(/[\\/]/).filter(Boolean).pop() || p;
    return [
      { label: 'Выбрать на диске…', onClick: async () => { const p = await pickFolder(opts.label || 'Папка', inp.value || placeholder); if (p) set(p); } },
      { label: 'Открыть в проводнике', onClick: () => openPath(inp.value || placeholder).catch(() => toast('Папки ещё нет - она появится при первом сохранении.')) },
      inp.value ? { label: '★ Сохранить под названием…', onClick: () => saveNamed(inp.value, opts.device) } : null,
      saved.length ? { sep: 'Мои папки' } : null, ...saved.map(x => ({ label: x.name, hint: x.path, title: x.path, onClick: () => set(x.path) })),
      recent.length ? { sep: 'Недавние' } : null, ...recent.map(p => ({ label: short(p), hint: p, title: p, onClick: () => set(p) })),
    ];
  }, { icon: 'folder', title: 'Выбрать, открыть, мои пути', cls: 'icon-only' });
  box = guard(inp, check, { el: h('div', { class: 'prow' }, inp, menu) });
  return box;
}

/** сохранить путь под названием: общий (в Config.json) или для читалки (в её файле) */
async function saveNamed(path, deviceId, oldName) {
  const n = h('input', { class: 'input', name: 'n', value: oldName || path.split(/[\\/]/).filter(Boolean).pop() || '', placeholder: 'Например: Скачанное', autofocus: true });
  const nf = guard(n, v => v ? null : 'Пусто - введите название, по нему папку будет легко найти.');
  const name = await dialog(close => h('form', { class: 'dlg', onsubmit: e => { e.preventDefault(); if (nf.check()) close(n.value.trim()); } },
    h('h2', {}, oldName ? 'Новое название' : 'Сохранить путь'),
    h('p', { class: 'hint', style: { margin: 0 } }, path),
    nf,
    h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Отмена'), h('button', { class: 'btn primary' }, 'Сохранить'))));
  if (!name) return;
  if (deviceId) {
    const d = C.device(deviceId), list = (d.paths.saved || []).filter(x => x.name !== (oldName || name)).concat([{ name, path }]);
    await call('device_update', { id: d.id, paths: { ...d.paths, saved: list } }); await C.refreshDevices();
  } else {
    const p = C.config.paths || {}, list = (p.saved || []).filter(x => x.name !== (oldName || name)).concat([{ name, path }]);
    await C.set('paths', { ...p, saved: list });
  }
  toast(`Путь «${name}» сохранён`); render();
}
async function dropNamed(name, deviceId) {
  if (deviceId) { const d = C.device(deviceId); await call('device_update', { id: d.id, paths: { ...d.paths, saved: (d.paths.saved || []).filter(x => x.name !== name) } }); await C.refreshDevices(); }
  else { const p = C.config.paths || {}; await C.set('paths', { ...p, saved: (p.saved || []).filter(x => x.name !== name) }); }
  render();
}
/** список своих путей с «Открыть», «Переименовать», «Удалить» и «Добавить» */
function namedList(list, deviceId) {
  return h('div', { class: 'named' },
    list.length ? list.map(x => h('div', { class: 'named-row' }, h('span', { html: icon('folder') }), h('b', {}, x.name), h('small', { title: x.path }, x.path),
      h('button', { class: 'btn quiet', onclick: () => openPath(x.path).catch(() => toast('Папки нет')) }, 'Открыть'),
      h('button', { class: 'btn quiet', onclick: () => saveNamed(x.path, deviceId, x.name) }, 'Переименовать'),
      h('button', { class: 'btn quiet', 'aria-label': `Удалить «${x.name}»`, html: icon('close'), onclick: () => dropNamed(x.name, deviceId) })))
      : h('p', { class: 'hint', style: { margin: 0 } }, 'Пока нет. Сохраните любой путь кнопкой ★ в его поле или добавьте здесь.'),
    h('div', {}, h('button', { class: 'btn', onclick: async () => { const p = await pickFolder('Папка для «Моих путей»'); if (p) saveNamed(p, deviceId); } }, '+ Добавить путь')));
}
const setPath = async (k, v) => { await C.set('paths', Object.assign({}, C.config.paths, { [k]: v })); toast('Сохранено'); };
/** папка шрифтов на компьютере (общая для всех читалок): набор InkMaiden и свои шрифты */
const fontsDir = label => pathRow(((C.config.paths || {}).out || {}).fonts, (C.info.lib || {}).fonts || `${C.info.root}${sep()}Шрифты`, async v => {
  await setKindPath('out', 'fonts', v); toast('Сохранено. Свои шрифты из прежней папки не переносятся - при желании перенесите их вручную (папка «Мои»).'); }, { label });
/** 1.23: папка EPUB-копий («Сделать EPUB» в «Книгах»): по умолчанию «Библиотека\\Для другой читалки» */
const epubDir = label => pathRow(((C.config.paths || {}).out || {}).epub, (C.info.lib || {}).epub || 'Для другой читалки', v => setKindPath('out', 'epub', v), { label });
const setKindPath = async (group, k, v) => { const p = C.config.paths || {}; await C.set('paths', { ...p, [group]: { ...(p[group] || {}), [k]: v } }); await C.refreshDevices(); toast('Сохранено'); };

/* «Папки»: путь файла одной таблицей - откуда берётся, где лежит готовое, куда уходит на читалке.
 * Сверху - анимация этого пути с теми же папками. Редкие настройки (общие для всех читалок, мои, недавние) - под «Ещё». */
const winp = p => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const onReader = (p, d) => !!(p && d && d.connected) && (winp(p) === winp(d.connected) || winp(p).startsWith(winp(d.connected) + '\\'));
const short = p => { const a = String(p || '').split(/[\\/]/).filter(Boolean); return a.length > 2 ? '…\\' + a.slice(-2).join('\\') : a.join('\\'); };
function flowTable() {
  const d = C.cur(), s = sep();
  const setRoot = async (sec, v) => { await C.set(sec, { ...(C.config[sec] || {}), root: v }); toast('Сохранено - раздел откроет эту папку'); render(); };
  const dev = async patch => { try { await call('device_update', Object.assign({ id: d.id }, patch)); await C.refreshDevices(); toast('Сохранено'); } catch (e) { toast(String(e)); } };
  const setPc = (k, v) => dev({ paths: { ...d.paths, pc: { ...d.paths.pc, [k]: v } } });
  const setRd = (k, v) => dev({ paths: { ...d.paths, reader: { ...d.paths.reader, [k]: v.replace(/\\/g, '/') } } });
  const books = (C.config.books || {}).root, comics = (C.config.comics || {}).root;
  const head = (n, ic, t, sub) => h('div', { class: 'ft-h' }, h('span', { class: 'ft-n' }, n), h('span', { html: icon(ic) }), h('div', {}, h('b', {}, t), h('small', {}, sub)));
  const ready = k => d ? pathRow(d.paths.pc[k], d.dirs[k], v => setPc(k, v), { label: `Готовое: ${k}`, device: d.id }) : h('span', { class: 'hint ft-none' }, 'появится, когда подключите читалку');
  const rd = k => d ? pathRow(d.paths.reader[k], d.readerDirs[k] || '', v => setRd(k, v), { label: `На читалке: ${k}`, reader: true }) : h('span', { class: 'hint ft-none' }, '-');
  const inPlace = h('span', { class: 'chip warn ft-inplace', title: 'Книги лежат на самой читалке: готовая встанет на место исходной, без второй копии' }, 'заменю на месте');
  const row = (label, src, ...cells) => h('div', { class: 'ft-r' }, h('b', { class: 'ft-k' }, label), src, ...cells);
  const srcRow = (sec, val, title) => pathRow(val, `выберите папку ${title}`, v => setRoot(sec, v), { label: `Ваши файлы: ${title}` });
  const both = (a, b) => h('div', { class: 'ft-two' }, a, b);
  // 1.20: книги, манга и комиксы живут в библиотеке программы и правятся там же - отдельного «Готового» у них нет
  // 1.21: папку библиотеки можно поменять (своя папка для книг, манги, комиксов); пусто - папка программы
  const lib = k => pathRow(((C.config.library || {})[k]) || '', C.info.lib ? C.info.lib[k] : libPath(C, k), async v => {
    await C.set('library', Object.assign({}, C.config.library || {}, { [k]: v })); toast(v ? 'Папка библиотеки изменена - раздел откроет её' : 'Вернула папку по умолчанию'); C.libChanged = (C.libChanged || 0) + 1; }, { label: `Библиотека: ${k}` });
  const here = () => h('span', { class: 'hint ft-none' }, 'правятся прямо в библиотеке'); // каждый раз новый: один узел в двух строках «переезжал»
  const mangaOnReader = onReader(comics, d);
  // анимация пути - по «?» в заголовке, в окне (на самой странице - только таблица)
  const anim = () => pathAnimSwitch([
    { id: 'books', label: 'Книги', kind: onReader(books, d) ? 'inplace' : 'books', names: { src: books ? short(books) : null, ready: d ? short(d.dirs.books) : null, reader: d ? d.readerDirs.books : null } },
    { id: 'manga', label: 'Манга и комиксы', kind: 'manga', names: { src: comics ? short(comics) : null, ready: d ? short(d.dirs.manga) : null, reader: d ? d.readerDirs.manga : null } },
    { id: 'fonts', label: 'Шрифты', kind: 'fonts' },
  ], animKind, id => { animKind = id; });
  const help = () => GUIDE.about(C, { title: 'Откуда и куда идут файлы', art: anim(), lines: ['«Ваши файлы» - папка на компьютере, куда вы скачиваете. Программа её не меняет.', '«Готовое» - готовые копии на компьютере.', '«На читалке» - папка на самой читалке, куда пишет «Записать на читалку».'], chapter: 'paths' });
  const table = h('div', { class: 'ft-t' },
      h('div', { class: 'ft-r ft-hr' }, h('span'), head(1, 'pc', 'Библиотека', 'здесь файлы правятся'), head(2, 'folder', 'Готовое', 'заставки, шрифты, EPUB-копии'), head(3, 'readers', 'На читалке', 'папка на самой читалке')),
      row('Книги', lib('books'), here(), rd('books')),
      row('Манга и комиксы', both(lib('manga'), lib('comics')), here(), both(rd('manga'), rd('comics'))),
      row('Заставки', h('span', { class: 'hint ft-none' }, 'картинки выбираете в разделе «Заставки»'), ready('wallpapers'), rd('wallpapers')),
      // шрифты - одна папка на все читалки (набор и свои); на читалке - только system/fonts, другую прошивка не смотрит
      row('Шрифты', h('span', { class: 'hint ft-none' }, 'свои шрифты добавляете в разделе «Шрифты»'), fontsDir('Шрифты: папка на компьютере'),
        h('div', { class: 'prow reader' }, h('input', { class: 'input', value: 'system/fonts', readonly: true, 'aria-label': 'Шрифты: на читалке', title: 'Читалка берёт шрифты только из этой папки - поменять её нельзя' }))),
      // 1.23: EPUB-копии книг для другой читалки - своя папка; на PocketBook сами не уходят
      row('EPUB-копии', h('span', { class: 'hint ft-none' }, 'делаются в «Книгах» → «Сделать EPUB»'), epubDir('EPUB-копии: папка на компьютере'),
        h('span', { class: 'hint ft-none' }, 'для другой читалки - сюда программа их не отправляет'))
  );
  return h('section', { class: 'panel ft' },
    h('div', { class: 'ft-head' }, h('h2', {}, 'Откуда и куда'),
      h('button', { class: 'btn icon-only flow-help', title: 'Как это работает: анимация пути файла', 'aria-label': 'Как это работает', onclick: help }, h('span', { html: icon('help') }))),
    h('p', { class: 'hint', style: { margin: 0 } }, `${d ? `Для «${d.name}». ` : ''}Книги, манга и комиксы живут в библиотеке программы: вы копируете их туда, программа правит их прямо там, а на читалку уходят уже изменённые. Оригинал при первой правке сохраняется в «Бэкапы\\Библиотека».`),
    table,
    h('p', { class: 'hint', style: { margin: 0 } }, 'Пустое поле - папка по умолчанию, она видна бледным курсивом. Папку библиотеки лучше не менять без нужды: всё, что лежит в старой, останется там.'));
}

function paths() {
  const hist = C.config.history || {};
  const kinds = Object.entries(hist).filter(([, l]) => l && l.length);
  const names = { books: 'Книги', comics: 'Комиксы', manga: 'Манга' };
  return [flowTable(), h('details', { class: 'panel ft-more' }, h('summary', {}, 'Ещё: папки для всех читалок, мои и недавние папки'), h('div', { class: 'stack' },
    h('section', { class: 'panel' }, h('h2', {}, 'Папки для каждого вида файлов'),
      h('p', { class: 'hint', style: { margin: 0 } }, 'Для всех читалок. «Ваши файлы» - папка, куда вы скачиваете. «Куда сохранять готовое» - пусто: папка читалки рядом с программой. Для одной читалки можно задать свои - в её подразделе слева.'),
      h('div', { class: 'ptable' }, h('div', { class: 'ph' }, h('span'), h('span', {}, 'Ваши файлы'), h('span', {}, 'Готовое')),
        KINDS.map(([k, label, dir]) => h('div', { class: 'pr' }, h('b', {}, label),
          pathRow(((C.config.paths || {}).src || {})[k], C.source() || 'как общая папка', v => setKindPath('src', k, v), { label: `${label}: откуда` }),
          k === 'other' ? h('span', { class: 'hint', style: { margin: 0 } }, 'только в очереди на читалку') : pathRow(((C.config.paths || {}).out || {})[k], `${C.info.root}${sep()}${dir.replace(/\\/g, sep())}`, v => setKindPath('out', k, v), { label: `${label}: куда` }))),
        h('div', { class: 'pr' }, h('b', {}, 'Приложения'),
          pathRow(((C.config.paths || {}).src || {}).apps, `${C.info.root}${sep()}Служебное${sep()}Приложения`, v => setKindPath('src', 'apps', v), { label: 'Приложения: откуда' }),
          h('span', { class: 'hint', style: { margin: 0 } }, 'не нужно - ставятся как есть')),
        h('div', { class: 'pr' }, h('b', {}, 'Шрифты'),
          h('span', { class: 'hint', style: { margin: 0 } }, 'добавляются в разделе «Шрифты»'),
          fontsDir('Шрифты: куда')))),
    h('section', { class: 'panel' }, h('h2', {}, 'Общая папка для скачанного'),
      h('p', { class: 'hint', style: { margin: 0 } }, 'Если для вида файлов «Откуда» не задано - берётся она. Например, папка, куда вы скачиваете книги и комиксы.'),
      pathRow(C.source(), 'не задана', v => setPath('source', v), { label: 'Общая папка для скачанного' })),
    h('section', { class: 'panel' }, h('h2', {}, 'Мои папки'),
      h('p', { class: 'hint', style: { margin: 0 } }, 'Папки под своими названиями - их можно выбрать в любом поле и в разделах (кнопка «Другая папка»).'),
      namedList((C.config.paths || {}).saved || [])),
    h('section', { class: 'panel' }, h('h2', {}, 'Недавние папки'),
      kinds.length ? kinds.map(([k, list]) => h('div', {}, h('b', {}, names[k] || k), h('div', { class: 'tree', style: { marginTop: '6px' } }, list.join('\n'))))
        : h('p', { class: 'hint', style: { margin: 0 } }, 'Пока пусто.'),
      kinds.length ? h('div', {}, h('button', { class: 'btn', onclick: async () => { await C.forgetHistory(); render(); toast('История папок очищена'); } }, 'Очистить историю')) : null)))];
}

/* ---------------------------------------------------------------- данные и сброс */
function data() {
  return [
    h('section', { class: 'panel' }, h('h2', {}, 'Какие модели знает программа'),
      C.info.modelErrors && C.info.modelErrors.length ? h('p', { class: 'hint', style: { color: 'var(--err)', margin: 0 } }, C.info.modelErrors.join('; ')) : null,
      h('details', { class: 'fine' }, h('summary', {}, `Список: ${C.info.models.length}`),
        h('table', { class: 'models-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Модель'), h('th', {}, 'Код'), h('th', {}, 'Экран'), h('th', {}, 'Год'))),
          h('tbody', {}, C.info.models.map(m => h('tr', {}, h('td', {}, m.name), h('td', {}, m.code), h('td', {}, `${inch(m.inches)}, ${m.width}×${m.height}${m.color ? ', цвет' : ''}`), h('td', {}, m.year || ''))))))),
    h('section', { class: 'panel' }, h('h2', {}, 'Где лежат данные'), layoutBox()),
    h('section', { class: 'panel' }, h('h2', {}, 'Бэкапы'), backupsBox()),
    h('section', { class: 'panel' }, h('h2', {}, 'Сброс'),
      h('div', { class: 'grid3' },
        danger('Сбросить настройки', 'Тема, папки, история и настройки разделов вернутся к исходным. Читалки и готовые файлы останутся.', 'Сбросить', async () => {
          await call('config_reset'); clearLocal(); await reload(); toast('Настройки сброшены');
        }),
        danger('Забыть все читалки', 'Удалятся записи читалок (Служебное\\Читалки). Готовые файлы останутся; подключённая читалка сохранится снова.', 'Забыть все', async () => {
          await call('devices_forget_all'); await C.refreshDevices(); toast('Читалки забыты');
        }),
        danger('Удалить все файлы настроек', 'Config.json и записи читалок (папка Служебное) удаляются целиком - как при первом запуске. Готовые книги, комиксы и работы не трогаются.', 'Удалить', async () => {
          await call('config_delete_all'); clearLocal(); await reload(); toast('Файлы настроек удалены');
        })))];
}
/* 1.21: настоящая структура папки программы - с диска (layout_info), с размерами */
const ICON = { 'Библиотека': 'books', 'Книги': 'books', 'Манга': 'comics', 'Комиксы': 'comics', 'Шрифты': 'type', 'Читалки': 'readers', 'Бэкапы': 'refresh',
  'Служебное': 'settings', 'Заставки': 'wallpaper', 'Иконки сна': 'moon', 'Рабочий стол': 'grid', 'Config.json': 'settings' };
function layoutBox() {
  const box = h('div', { class: 'ftree' }, h('p', { class: 'hint' }, 'Смотрю папки…'));
  call('layout_info').then(L => {
    const devName = id => (C.dev.devices.find(d => d.id === id) || {}).name;
    // 1.21.1: папки сворачиваются (щелчок по строке); файлы внутри папки - одной свёрнутой строкой «Файлы: N»
    const row = n => h('div', { class: 'ftree-row' }, n.kids && n.kids.length ? h('span', { class: 'ftree-tw', html: icon('right'), 'aria-hidden': 'true' }) : h('span', { class: 'ftree-tw' }),
      h('span', { class: 'ftree-ic', html: icon(ICON[n.name] || (n.device ? 'readers' : n.dir ? 'folder' : 'inbox')) }),
      h('span', { class: 'ftree-name' }, n.name + (n.dir ? '\\' : '')),
      h('small', {}, [n.desc || (n.device ? `всё для «${devName(n.device) || n.device}»` : ''), n.dir ? `${n.files} ${plural(n.files, 'файл', 'файла', 'файлов')}, ${size(n.bytes)}` : size(n.bytes)].filter(Boolean).join(' · ')),
      n.dir ? h('button', { class: 'btn quiet sm', onclick: e => { e.preventDefault(); e.stopPropagation(); openPath(n.path).catch(() => toast('Папки ещё нет')); } }, 'Открыть') : h('span'));
    const kids = list => { const dirs = list.filter(k => k.dir), files = list.filter(k => !k.dir);
      return [...dirs.map(k => node(k)), files.length > 3
        ? h('details', { class: 'ftree-node ftree-files' }, h('summary', {}, h('div', { class: 'ftree-row' }, h('span', { class: 'ftree-tw', html: icon('right'), 'aria-hidden': 'true' }), h('span', { class: 'ftree-ic', html: icon('inbox') }),
            h('span', { class: 'ftree-name' }, `Файлы: ${files.length}`), h('small', {}, size(files.reduce((a, f) => a + (f.bytes || 0), 0))), h('span'))),
          h('div', { class: 'ftree-kids' }, files.map(k => node(k))))
        : files.map(k => node(k))].flat(); };
    const node = n => n.kids && n.kids.length
      ? h('details', { class: 'ftree-node' }, h('summary', {}, row(n)), h('div', { class: 'ftree-kids' }, kids(n.kids)))
      : h('div', { class: 'ftree-node' }, row(n));
    const allBtn = open => h('button', { class: 'btn quiet sm', onclick: () => box.querySelectorAll('details.ftree-node:not(.ftree-files)').forEach(d => { d.open = open; }) }, open ? 'Развернуть всё' : 'Свернуть всё');
    fill(box, h('div', { class: 'ftree-node root' }, h('div', { class: 'ftree-row' }, h('span', { class: 'ftree-ic', html: icon('folder') }), h('span', { class: 'ftree-tw' }), h('span', { class: 'ftree-name' }, 'Папка программы'), h('small', {}, L.root),
        h('button', { class: 'btn quiet sm', onclick: () => openPath(L.root) }, 'Открыть')),
      h('div', { class: 'ftree-kids' }, kids(L.items))),
      h('div', { class: 'ftree-tools' }, allBtn(true), allBtn(false)),
      L.extra && L.extra.length ? h('p', { class: 'hint' }, `Ещё в папке программы: ${L.extra.map(x => x.name).join(', ')} - это не папки программы, она их не трогает.`) : null,
      h('p', { class: 'hint', style: { margin: 0 } }, 'Ещё программа держит WebView2Loader.dll в %LOCALAPPDATA%\\InkMaiden\\runtime - его можно удалить, он появится снова.'));
  }).catch(e => fill(box, h('p', { class: 'hint' }, String(e))));
  return box;
}
/* 1.21: бэкапы - что занимает место; удалить выбранные или все (в корзину Windows) */
function backupsBox() {
  const box = h('div', {}, h('p', { class: 'hint' }, 'Считаю…'));
  const draw = () => call('layout_info').then(L => {
    const b = L.items.find(n => n.name === 'Бэкапы'), list = (b && b.kids) || [], sel = new Set();
    if (!list.length) { fill(box, h('p', { class: 'hint', style: { margin: 0 } }, 'Бэкапов нет.')); return; }
    const del = h('button', { class: 'btn danger', disabled: true, onclick: () => go([...sel]) }, 'Удалить выбранные');
    const go = async paths => { if (!paths.length) return;
      const n = list.filter(x => paths.includes(x.path)), bytes = n.reduce((a, x) => a + x.bytes, 0);
      if (!await confirm(`Удалить бэкапы: ${n.length}?`, `${n.map(x => x.name).join(', ')} - ${size(bytes)}. Они уйдут в корзину Windows - оттуда их ещё можно вернуть.`, 'Удалить')) return;
      try { await call('backups_delete', { paths }); toast(`Бэкапы - в корзине: ${size(bytes)}`); draw(); } catch (e) { toast(String(e)); } };
    fill(box,
      h('p', { class: 'hint', style: { margin: '0 0 8px' } }, `Копии на всякий случай: первые оригиналы файлов библиотеки, прежние версии файлов на читалке и старое «Готовое». Всего ${size(b.bytes)}.`),
      h('table', { class: 'fw-t bk-t' }, h('tbody', {}, list.map(x => h('tr', {},
        h('td', { style: { width: '32px' } }, h('input', { type: 'checkbox', class: 'cbx', 'aria-label': x.name, onchange: e => { e.target.checked ? sel.add(x.path) : sel.delete(x.path); del.disabled = !sel.size; } })),
        h('td', {}, h('b', {}, x.name), h('br'), h('small', { class: 'hint' }, x.desc || 'копии этой читалки: прежние версии файлов, иконка сна, рабочий стол')),
        h('td', { style: { textAlign: 'right', whiteSpace: 'nowrap' } }, `${x.files} ${plural(x.files, 'файл', 'файла', 'файлов')} · ${size(x.bytes)}`),
        h('td', { style: { width: '90px' } }, h('button', { class: 'btn quiet', onclick: () => openPath(x.path) }, 'Открыть')))))),
      h('div', { class: 'mz-btns' }, del, h('button', { class: 'btn danger', onclick: () => go(list.map(x => x.path)) }, `Удалить все (${size(b.bytes)})`)));
  }).catch(e => fill(box, h('p', { class: 'hint' }, String(e))));
  draw();
  return box;
}
function danger(title, text, yes, act) {
  return h('div', { class: 'spec', style: { display: 'grid', gap: '8px', alignContent: 'space-between' } }, h('b', {}, title), h('small', {}, text),
    h('div', {}, h('button', { class: 'btn danger', onclick: async () => { if (await confirm(`${title}?`, text, yes)) { try { await act(); } catch (e) { toast(String(e)); } } } }, yes)));
}
const clearLocal = () => { try { localStorage.removeItem('inkmaiden-theme'); localStorage.removeItem('inkmaiden-page'); } catch (e) {} };
async function reload() { await C.refresh(); C.setTheme('light'); await C.refreshDevices(); render(); }

/* ---------------------------------------------------------------- читалка */
// та же модель, записанная раньше - в неё и объединять (новая запись PB…-2 появляется после сброса)
function sameReader(d) {
  const box = h('section', { class: 'panel', hidden: true });
  call('device_orphans', { id: d.id }).catch(() => []).then(orph => {
    const tw = twins(d);
    if (!tw.length && !orph.length) return;
    box.hidden = false;
    fill(box, h('h2', {}, 'Это та же читалка?'),
      h('p', { class: 'hint', style: { margin: 0 } }, `После полного сброса или форматирования читалка теряет метку InkMaiden и записывается заново - сейчас как ${d.id}. Если у неё уже было прежнее имя, верните его: готовое из папки ${d.id} перейдёт в прежнюю папку (одноимённые файлы не трогаются), очередь на читалку тоже, заново ничего обрабатывать не нужно.`),
      h('div', { class: 'row-btns' },
        orph.map(o => h('button', { class: 'btn primary', onclick: async () => {
          if (!await confirm(`Вернуть имя ${o.id}?`, `«${d.name}» снова станет ${o.id} и получит папку ${o.id} (${o.files} ${plural(o.files, 'файл', 'файла', 'файлов')} готового). Запись ${d.id} исчезнет.`, 'Вернуть')) return;
          try { const r = await call('device_rename', { id: d.id, to: o.id }); await C.setCurrent(r.id); tab = `dev:${r.id}`; await C.refreshDevices();
            toast(`Готово: это снова ${r.id}${r.moved ? `, перенесено ${r.moved} ${plural(r.moved, 'файл', 'файла', 'файлов')}` : ''}${r.kept ? `, ${r.kept} одноимённых осталось в папке ${d.id}` : ''}`); render(); }
          catch (e) { toast(String(e)); }
        } }, `Вернуть имя ${o.id} (${o.files} ${plural(o.files, 'файл', 'файла', 'файлов')})`)),
        tw.map(o => h('button', { class: 'btn', onclick: async () => {
          if (!await confirm(`Объединить ${d.id} с ${o.id}?`, `${d.name} станет «${o.name}» (${o.id}): готовое из ${d.id} перейдёт в ${o.id}, запись ${d.id} удалится.`, 'Объединить')) return;
          try { const r = await call('device_merge', { from: d.id, into: o.id }); await C.setCurrent(o.id); tab = `dev:${o.id}`; await C.refreshDevices();
            toast(`Объединено: перенесено ${r.moved} ${plural(r.moved, 'файл', 'файла', 'файлов')}${r.kept ? `, ${r.kept} с теми же именами остались в папке ${d.id}` : ''}`); render(); }
          catch (e) { toast(String(e)); }
        } }, `Это «${o.name}» (${o.id})`))));
  });
  return box;
}
const twins = d => C.dev.devices.filter(o => o.id !== d.id && o.seen.code === d.seen.code && ((o.remembered || 0) < (d.remembered || 0) || (o.remembered === d.remembered && o.id < d.id)));
function device(d) {
  const s = sep(), isCur = C.config.current === d.id;
  const save = async patch => { try { await call('device_update', Object.assign({ id: d.id }, patch)); await C.refreshDevices(); toast('Сохранено'); } catch (e) { toast(String(e)); } };
  const setPc = (k, v) => save({ paths: { ...d.paths, pc: { ...d.paths.pc, [k]: v } } });
  const setSrc = (k, v) => save({ paths: { ...d.paths, src: { ...(d.paths.src || {}), [k]: v } } });
  const setRd = (k, v) => save({ paths: { ...d.paths, reader: { ...d.paths.reader, [k]: v.replace(/\\/g, '/') } } });
  const sc = d.reader.screen;
  return [
    h('section', { class: 'panel', style: { display: 'grid', gridTemplateColumns: '64px 1fr auto', gap: '14px', alignItems: 'center' } },
      d.photo ? h('img', { src: d.photo, alt: '', style: { width: '56px', height: '72px', objectFit: 'contain' } }) : h('span', { html: icon('readers') }),
      h('div', { style: { minWidth: 0 } },
        h('input', { class: 'input', value: d.name, 'aria-label': 'Название читалки', style: { fontWeight: 600, fontSize: '17px' }, onchange: e => save({ name: e.target.value }) }),
        h('small', { class: 'hint', style: { display: 'block', margin: '4px 0 0' } }, [d.model ? d.model.name : d.code, `файл Readers${s}${d.id}.json`, d.connected ? `подключена, ${d.connected}` : d.lastSeen ? `была ${date(d.lastSeen)}` : null].filter(Boolean).join(', '))),
      isCur ? h('span', { class: 'chip ok' }, 'текущая') : h('button', { class: 'btn primary', onclick: async () => { await C.setCurrent(d.id); render(); toast(`Текущая читалка - ${d.name}`); } }, 'Сделать текущей')),
    h('section', { class: 'panel' }, h('h2', {}, 'Папки этой читалки'),
      h('p', { class: 'hint', style: { margin: 0 } }, 'Пустое поле - берётся общая папка из «Папки». «На читалке» - папка на самой читалке, куда записываются файлы.'),
      h('div', { class: 'ptable three' }, h('div', { class: 'ph' }, h('span'), h('span', {}, 'Ваши файлы'), h('span', {}, 'Готовое'), h('span', {}, 'На читалке')),
        KINDS.map(([k, label]) => h('div', { class: 'pr' }, h('b', {}, label),
          pathRow((d.paths.src || {})[k], ((C.config.paths || {}).src || {})[k] || C.source() || 'как в общих', v => setSrc(k, v), { label: `${label}: откуда`, device: d.id }),
          k === 'other' ? h('span', { class: 'hint', style: { margin: 0 } }, 'только в очереди на читалку') : pathRow(d.paths.pc[k], d.dirs[k], v => setPc(k, v), { label: `${label}: куда`, device: d.id }),
          READER[k] && k !== 'sleep' ? pathRow(d.paths.reader[k], d.readerDirs[k] || '', v => setRd(k, v), { label: `${label}: на читалке`, reader: true }) : h('span', { class: 'hint', style: { margin: 0 } }, 'system/resources'))),
        // приложения: своя папка или Apps рядом с программой; на читалке - всегда applications (так требует прошивка)
        h('div', { class: 'pr' }, h('b', {}, 'Приложения'),
          pathRow((d.paths.src || {}).apps, ((C.config.paths || {}).src || {}).apps || 'Apps рядом с программой', v => setSrc('apps', v), { label: 'Приложения: откуда', device: d.id }),
          h('span', { class: 'hint', style: { margin: 0 } }, 'не нужно - ставятся как есть'),
          h('span', { class: 'hint', style: { margin: 0 }, title: 'Прошивка ищет приложения только там' }, 'applications')),
        // «Бэкапы»: прежние версии готовых книг и иконки сна - отдельно от готового и ваших файлов
        h('div', { class: 'pr' }, h('b', {}, 'Резервные копии'),
          h('span', { class: 'hint', style: { margin: 0 } }, 'прежние версии готовых книг и иконки сна'),
          h('div', {}, h('button', { class: 'btn quiet', onclick: () => call('backups_list', { device: d.id }).then(r => openPath(r.dir)).catch(e => toast(String(e))) }, h('span', { html: icon('folder') }), 'Открыть «Бэкапы»')),
          h('span', { class: 'hint', style: { margin: 0 } }, 'только на компьютере')))),
    h('section', { class: 'panel' }, h('h2', {}, 'Мои папки этой читалки'), namedList(d.paths.saved || [], d.id)),
    h('section', { class: 'panel' }, h('h2', {}, 'Модель и экран'),
      h('div', { class: 'grid3' },
        h('div', { class: 'spec' }, h('small', {}, 'Экран'), h('b', {}, `${inch(sc.inches)}, ${sc.width}×${sc.height}, ${sc.color ? 'цветной' : `${sc.gray_levels} оттенков серого`}`)),
        h('div', { class: 'spec' }, h('small', {}, 'Память'), h('b', {}, d.seen.total ? `${size(d.seen.free)} свободно из ${size(d.seen.total)}` : 'неизвестно')),
        h('div', { class: 'spec' }, h('small', {}, 'Проверка'), h('b', {}, d.verified ? 'подключалась к этому компьютеру' : 'не подключалась'))),
      h('div', { class: 'field' }, h('span', {}, 'Версия прошивки'),
        (() => { const f = h('input', { class: 'input', value: d.firmware || '', placeholder: 'по USB не видно - например, U743K3.6.10.2433', 'aria-label': 'Версия прошивки', onchange: e => { if (b.check()) save({ firmware: e.target.value.trim() }); } }), b = guard(f, firmwareProblem); return b; })(),
        h('small', {}, 'На читалке: Настройки → Об устройстве → Программное обеспечение.'))),
    // одна и та же читалка записана дважды или её прежняя папка осталась без записи (после сброса / «Забыть»)
    sameReader(d),
    h('section', { class: 'panel' }, h('h2', {}, 'Забыть читалку'),
      h('p', { class: 'hint', style: { margin: 0 } }, `Удалится файл Readers${s}${d.id}.json. Готовые файлы в папке ${d.id} останутся. Если читалка подключена, она сохранится снова.`),
      h('div', {}, h('button', { class: 'btn danger', onclick: async () => {
        if (!await confirm(`Забыть ${d.name}?`, 'Настройки этой читалки удалятся. Готовые файлы останутся.', 'Забыть')) return;
        try { await call('device_forget', { id: d.id }); tab = 'general'; await C.refreshDevices(); toast(`${d.name} забыта`); } catch (e) { toast(String(e)); }
      } }, 'Забыть'))),
  ];
}
