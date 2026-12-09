// Оболочка InkMaiden: разделы слева, текущая читалка, общие данные программы.
// Раздел = модуль с { id, title, hint, icon, mount(main, ctx), unmount?, drop?, hover?, full? }.
// Чтобы добавить раздел: создать js/modules/<имя>.js и вписать его в список ниже.
//
// Текущая читалка одна на все разделы. Подключённая выбирается сама; если не подключено ничего,
// а сохранённые есть - при запуске окно выбора; если читалок нет совсем - экран «Подключите читалку».
// Сменить текущую можно только в «Настройках».
import { call, on, onDrop } from './api.js';
import { $, $$, h, icon, fill, toast, dialog, date, dateTime, span, live, maidy, plural, selectMenu } from './ui.js';
import device from './modules/device.js';
import books from './modules/books.js';
import comics from './modules/comics.js';
import wallpapers from './modules/wallpapers.js';
import sleep from './modules/sleep.js';
import desktop from './modules/desktop.js';
import fonts from './modules/fonts.js';
import settings from './modules/settings.js';
import uploads from './modules/uploads.js';
import * as Q from './queue.js';
import { welcome } from './welcome.js';
import { agree } from './agree.js';
import { showNews, newsFrom } from './news.js';
import * as UPD from './update.js';
import * as GUIDE from './guide.js';
const OFF_BY_DEFAULT = new Set(['openFolderAfterSave']);

// «Моё устройство» открывается карточкой читалки над меню - отдельного пункта в меню нет
// меню: разделы, где готовят данные, - группой; ниже отдельно «На читалку» - единственный, откуда пишется на читалку
const MODULES = [device, books, comics, wallpapers, sleep, fonts, desktop, uploads];
const NAV = MODULES.filter(m => m.id !== 'device' && m.id !== 'uploads');
const FOOT = [settings];
const ALL = [...MODULES, ...FOOT];

// подписчик с ошибкой не должен ломать остальных
const notify = () => ctx.subs.forEach(f => { try { f(ctx.dev); } catch (e) { console.error(e); } });
// скрытые разделы не перестраиваются на каждое изменение читалок: отметка «устарело», а работа - когда раздел откроют
// (раньше смена темы или настройка папки заставляли все открывавшиеся разделы перечитывать диски и перерисовываться)
const PENDING = new Map(); // page-host → Set обработчиков (каждый - один раз)
const hostOf = el => el && el.closest ? el.closest('.page-host') : null;
const themeSubs = new Set();

const ctx = {
  info: null, dev: { devices: [], unknown: [] }, subs: new Set(),
  get config() { return ctx.info.config; },
  async refresh() { ctx.info = await call('app_info'); sanitize(ctx.info.config); return ctx.info; },
  async refreshDevices() {
    const had = !!ctx.cur();
    ctx.dev = await call('devices_state');
    claimAsk();
    pickCurrent();
    if (!had && ctx.cur() && current && current.id !== 'settings') { notify(); chip(); show(current.id); adoptAsk(); return ctx.dev; }
    notify();
    chip(); gate();
    return ctx.dev;
  },
  onDevices(f) { ctx.subs.add(f); return () => ctx.subs.delete(f); },
  /** как onDevices, но для раздела: пока он скрыт - только запомнить, выполнить при показе */
  onDevicesLive(root, f) { const sub = ctx.live(root, f); ctx.subs.add(sub); return () => ctx.subs.delete(sub); },
  /** обёртка обработчика раздела: пока раздел скрыт - отложить до показа (повторы схлопываются) */
  live(root, f) { return () => { const host = hostOf(root); if (host && host.hidden) { if (!PENDING.has(host)) PENDING.set(host, new Set()); PENDING.get(host).add(f); } else f(ctx.dev); }; },
  /** смена темы - только тем, кому она нужна (встроенные редакторы), без перестройки разделов */
  onTheme(f) { themeSubs.add(f); return () => themeSubs.delete(f); },
  /** текущая читалка (сохранённая) или null */
  cur() { return ctx.dev.devices.find(d => d.id === ctx.config.current) || null; },
  device: id => ctx.dev.devices.find(d => d.id === id) || (ctx.dev.local && ctx.dev.local.id === id ? ctx.dev.local : null),
  /** для «Книг» и «Комиксов»: текущая читалка, а пока ни одной нет - профиль «Без читалки» (папка Local рядом с программой) */
  work() { return ctx.cur() || ctx.dev.local; },
  async setCurrent(id) { await ctx.set('current', id); notify(); chip(); gate(); if (current && current.id !== 'settings') show(current.id); },
  async set(key, value) { ctx.config[key] = value; await call('config_set', { key, value }); },
  // по умолчанию всё включено, кроме перечисленного: папку после сохранения открывать не нужно - программа сама показывает «Готово для читалки»
  behavior: key => { const v = (ctx.config.behavior || {})[key]; return OFF_BY_DEFAULT.has(key) ? v === true : v !== false; },
  /** недавние папки: kind - «source», «books», «comics» … */
  history: kind => ((ctx.config.history || {})[kind] || []),
  async remember(kind, path) {
    if (!path) return;
    const all = Object.assign({}, ctx.config.history);
    all[kind] = [path, ...(all[kind] || []).filter(p => p.toLowerCase() !== path.toLowerCase())].slice(0, 12);
    await ctx.set('history', all);
  },
  async forgetHistory() { await ctx.set('history', {}); },
  /** общая папка-источник из настроек */
  source: () => ((ctx.config.paths || {}).source || ''),
  /** откуда брать исходники вида kind: у текущей читалки → общие по видам → общая папка-источник */
  srcFor: kind => { const d = ctx.cur(), p = ctx.config.paths || {}; return (d && d.paths.src && d.paths.src[kind]) || (p.src || {})[kind] || p.source || ''; },
  /** свои пути под названиями: общие и текущей читалки */
  savedPaths: () => [...((ctx.config.paths || {}).saved || []), ...(((ctx.cur() || {}).paths || {}).saved || []).map(x => ({ ...x, own: true }))],
  show: id => show(id),
  setTheme: t => setTheme(t),
  theme: () => document.documentElement.dataset.theme,
};
window.inkmaidenCtx = ctx; // для встроенных редакторов (заставки, иконка сна)

function setTheme(t) {
  try { localStorage.setItem('inkmaiden-theme', t); } catch (e) {}
  document.documentElement.dataset.theme = t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t;
  themeSubs.forEach(f => { try { f(ctx.theme()); } catch (e) { console.error(e); } });
}

/* ---------- читалка без метки, а такая модель уже сохранена: после сброса или форматирования метка пропадает.
   Спросить, это прежняя (папки, готовое и очередь остаются её) или другая такая же - вместо «новой» PB…-2 */
const claiming = new Set();
async function claimAsk() {
  for (const u of ctx.dev.unknown || []) {
    if (!u.candidates || !u.candidates.length || claiming.has(u.seen.root)) continue;
    claiming.add(u.seen.root);
    const one = u.candidates.length === 1 ? u.candidates[0] : null;
    let pick = one ? one.id : u.candidates[0].id;
    const ans = await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, `Подключена ${u.model || u.seen.label}`),
      h('p', { style: { margin: 0 } }, one ? `Это ваша «${one.name}»? На ней нет метки InkMaiden - так бывает после сброса настроек или форматирования памяти. Если это она, всё готовое, папки и очередь на читалку останутся её - заново ничего обрабатывать не нужно.`
        : 'На ней нет метки InkMaiden - так бывает после сброса настроек или форматирования. Если это одна из ваших, выберите её - папки, готовое и очередь на читалку останутся её.'),
      one ? null : (() => { const slot = h('div', { style: { marginTop: '12px' } }); const draw = () => fill(slot, selectMenu({ value: pick, label: 'Какая читалка', width: 380, cls: 'wide',
        options: u.candidates.map(c => ({ value: c.id, label: c.name, hint: c.id })), onChange: v => { pick = v; draw(); } })); draw(); return slot; })(),
      h('div', { class: 'dlg-foot' },
        h('button', { class: 'btn', onclick: () => close('new') }, 'Нет, другая читалка'),
        h('button', { class: 'btn primary', onclick: () => close('same') }, one ? `Да, это «${one.name}»` : 'Да, это она'))));
    if (!ans) { claiming.delete(u.seen.root); gate(); continue; } // закрыли окно - спросим снова (кнопка на экране и при подключении)
    try {
      const id = await call('device_claim', { root: u.seen.root, id: ans === 'same' ? pick : null });
      await ctx.setCurrent(id); toast(ans === 'same' ? 'Узнал: прежние папки и готовое на месте' : 'Сохранена как новая читалка');
    } catch (e) { toast(String(e)); claiming.delete(u.seen.root); }
    ctx.refreshDevices();
  }
}

/* ---------- выбор текущей читалки */
let chooserOpen = false, asked = false;
function pickCurrent() {
  // сначала ответ на «это прежняя читалка?» - выбор текущей подождёт
  if ((ctx.dev.unknown || []).some(u => u.candidates && u.candidates.length)) return;
  const devs = ctx.dev.devices, cur = ctx.cur();
  const connected = devs.filter(d => d.connected);
  // текущая подключена или подключённых нет - ничего не меняем (несколько подключённых: остаётся прежняя)
  if (cur && (cur.connected || !connected.length)) return;
  if (connected.length) {
    const next = connected[0];
    const was = cur;
    ctx.set('current', next.id).catch(() => {});
    if (was && asked) toast(`Текущая читалка - ${next.name}`);
    return;
  }
  if (!devs.length) { if (ctx.config.current) ctx.set('current', null).catch(() => {}); return; }
  // ничего не подключено, но читалки есть: один раз за запуск спросить, с какой работать (после первого просмотра дисков)
  if (ctx.dev.scanned && !asked && !chooserOpen) chooser();
}

async function chooser() {
  chooserOpen = true; asked = true;
  const devs = ctx.dev.devices;
  const id = await dialog(close => h('div', { class: 'dlg' },
    h('h2', {}, 'С какой читалкой работаем?'),
    h('p', { class: 'hint', style: { margin: 0 } }, 'Сейчас ни одна не подключена. Выберите сохранённую - все разделы будут готовить файлы под неё. Сменить её можно в «Настройках».'),
    h('div', { class: 'choices' }, devs.map(d => h('button', { onclick: () => close(d.id) },
      h('span', {}, d.photo ? h('img', { src: d.photo, alt: '' }) : h('span', { html: icon('readers') })),
      h('b', {}, d.name), d.id === ctx.config.current ? h('span', { class: 'chip' }, 'в прошлый раз') : h('span'),
      h('small', {}, [d.model && d.model.name, d.lastSeen ? `подключалась ${date(d.lastSeen)}` : null].filter(Boolean).join(', '))))),
    h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', onclick: () => close(ctx.config.current || devs[0].id) }, 'Как в прошлый раз'))));
  chooserOpen = false;
  if (id) await ctx.setCurrent(id);
}

/* ---------- текущая читалка в левой колонке */
// «в 22:06» сегодня, иначе «21 нояб.»
const short = t => { const x = new Date(t * 1000), n = new Date(); return x.toDateString() === n.toDateString() ? `в ${x.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : x.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }); };
function chip() {
  const el = $('#cur'); if (!el) return;
  const d = ctx.cur();
  if (!d) { fill(el, h('span', { class: 'plug', html: icon('plug') }), h('b', {}, 'Нет читалки'), h('small', {}, ctx.dev.scanned ? 'подключите по USB' : 'ищу…')); return; }
  el.classList.toggle('off', !d.connected); // отключённая - заметно: пунктир, бледное фото
  fill(el, h('span', {}, d.photo ? h('img', { src: d.photo, alt: '' }) : h('span', { html: icon('readers') })),
    h('b', { title: d.name }, d.name),
    // буква диска - только в подсказке: в карточке «на связи 7 мин»
    h('small', { title: d.connected ? `Подключена как диск ${d.connected.replace(/\\$/, '')}${d.since ? ' с ' + dateTime(d.since) : ''}` : d.lastOff ? `Отключена ${dateTime(d.lastOff)}` : '' }, h('i', { class: 'dot' + (d.connected ? ' on' : '') }),
      d.connected ? (d.since ? live(t => `на связи ${span(t)}`, d.since) : 'подключена')
        : h('em', {}, d.ejected ? 'извлечена' : d.lastOff || d.lastSeen ? `отключена ${short(d.lastOff || d.lastSeen)}` : 'не подключена')));
}

/* ---------- первое подключение: готовое «без читалки» - перенести к ней? (ничего не перезаписывается) */
let adoptAsked = false;
async function adoptAsk() {
  const d = ctx.cur(); if (!d || adoptAsked) return; adoptAsked = true;
  const r = await call('local_ready').catch(() => null);
  if (!r || !r.files) return;
  const same = r.modelChosen && r.model === d.code;
  const go = await dialog(close => h('div', { class: 'dlg mz-adopt' }, h('div', { class: 'mz-head' }, maidy('cheer', 'mz-pop'), h('div', {},
    h('h2', {}, `Нашла ${d.name}!`),
    h('p', { style: { margin: 0 } }, `Без читалки я подготовила ${r.files} ${plural(r.files, 'файл', 'файла', 'файлов')}. Перенести их в её «Готовое»? Файлы, которые там уже есть, не заменятся.`),
    same ? null : h('p', { class: 'hint', style: { margin: '8px 0 0' } }, 'Готовила под другую модель - обложки и сжатие лучше сделать заново: «Сохранить в папку».'))),
    h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', onclick: () => close(false) }, 'Оставить в «Без читалки»'),
      h('button', { class: 'btn primary', onclick: () => close(true) }, 'Перенести'))));
  if (!go) return;
  try { const x = await call('local_adopt', { id: d.id }); toast(`Перенесено ${x.moved}${x.kept ? `, уже было у читалки: ${x.kept}` : ''}`); notify(); }
  catch (e) { toast(String(e)); }
}

/* ---------- экран «Подключите читалку», если читалок нет совсем */
// Мэйди с кабелем USB вместо рисунка; пока диски не просмотрены - выглядывает («Ищу читалку»)
// без читалки работают «Книги», «Комиксы» и «Настройки»; остальным нужна читалка
const LOCAL_OK = new Set(['settings', 'books', 'comics']);
function gate() {
  const main = $('#main'); let g = $('.gate', main.parentNode);
  // «Подключите читалку» - только когда читалка не подключена и сохранённых нет; пока диски не просмотрены - «Ищу читалку»
  const need = !ctx.dev.devices.length && !(current && LOCAL_OK.has(current.id));
  if (!need) { if (g) g.remove(); return; }
  const unknown = ctx.dev.unknown[0];
  if (!ctx.dev.scanned) {
    if (!g) { g = h('div', { class: 'gate' }); main.parentNode.append(g); }
    fill(g, h('div', { class: 'box' }, maidy('peek', 'mz-bob'), h('h2', {}, 'Ищу читалку…'), h('p', {}, 'Смотрю подключённые диски - это пара секунд.')));
    return;
  }
  const text = unknown
    ? (unknown.candidates && unknown.candidates.length ? `На ${unknown.seen.root} ${unknown.model || unknown.seen.label} без метки InkMaiden - возможно, ваша прежняя после сброса. Ответьте, она это или другая, - тогда можно работать.`
      : unknown.known ? `Нашёл ${unknown.model || unknown.seen.label} на ${unknown.seen.root}. Сохранение выключено в «Настройках» - включите его, чтобы начать.`
      : `На ${unknown.seen.root} читалка ${unknown.seen.label}, но её модели нет в справочнике. Пока с ней работать нельзя.`)
    : 'Подключите PocketBook к компьютеру кабелем и выберите на читалке «Связь с ПК». Программа сама узнает модель, сохранит её и откроет все разделы.';
  if (!g) { g = h('div', { class: 'gate' }); main.parentNode.append(g); }
  fill(g, h('div', { class: 'box' }, maidy(unknown ? 'ask' : 'usb', 'mz-bob'), h('h2', {}, unknown ? 'Читалка подключена' : 'Подключите читалку'),
    unknown ? h('p', {}, text) : h('ol', { class: 'mz-steps' }, h('li', {}, h('i', {}, '1'), h('span', {}, 'Соедините PocketBook с компьютером кабелем USB.')),
      h('li', {}, h('i', {}, '2'), h('span', {}, 'На читалке выберите «Связь с ПК».')), h('li', {}, h('i', {}, '3'), h('span', {}, 'Подождите пару секунд - я узнаю модель, запомню её и открою все разделы.'))),
    unknown && unknown.candidates && unknown.candidates.length ? h('button', { class: 'btn primary', onclick: () => claimAsk() }, 'Ответить')
      : h('button', { class: 'btn quiet', onclick: () => show('settings') }, 'Открыть настройки')));
}

/* ---------- разделы */
let current = null;
// страницы не пересоздаются при переходе между разделами: найденные книги, оценки комиксов, открытый редактор обоев
// остаются как были. Заново строятся только «Настройки» и все страницы при смене текущей читалки.
const pages = new Map(); let pagesFor = null;
function dropPages() { for (const [id, el] of pages) { const m = ALL.find(x => x.id === id); try { m && m.unmount && m.unmount(); } catch (e) { console.error(e); } el.remove(); } pages.clear(); }
/** точка на значке настроек, пока после обновления их не открыли */
function attn() { const b = $('.nav-item[data-id="settings"]'); if (b) { b.classList.toggle('attn', !!ctx.config.checkSettings); if (ctx.config.checkSettings) b.title = 'Настройки: после обновления проверьте папки'; } }

function show(id) {
  GUIDE.close(); // руководство открыто как отдельный раздел - уходим из него
  const m = ALL.find(x => x.id === id) || MODULES[0];
  $$('.nav-item, #cur, #qbtn').forEach(b => b.removeAttribute('aria-current'));
  const navEl = m.id === 'device' ? $('#cur') : m.id === 'uploads' ? $('#qbtn') : $(`.nav-item[data-id="${m.id}"]`); if (navEl) navEl.setAttribute('aria-current', 'page');
  // 1.21.1: после обновления просили проверить настройки - открыли, точку убираем
  if (m.id === 'settings' && ctx.config.checkSettings) { ctx.set('checkSettings', null).catch(() => {}); attn(); }
  const main = $('#main');
  const cur = ctx.work() ? ctx.work().id : null;
  if (pagesFor !== cur) {
    // первое подключение: «Книги» и «Комиксы» без читалки остаются как есть (найденные книги, правки) - дальше работают с ней
    if (pagesFor === 'Local') { for (const [pid, el] of [...pages]) if (!LOCAL_OK.has(pid) || pid === 'settings') { const pm = ALL.find(x => x.id === pid); try { pm && pm.unmount && pm.unmount(); } catch (e) { console.error(e); } el.remove(); pages.delete(pid); } }
    else dropPages();
    pagesFor = cur;
  }
  // уходим со страницы: запомнить прокрутку и спрятать
  if (current && pages.has(current.id)) { const el = pages.get(current.id); el.dataset.scroll = main.scrollTop; el.hidden = true; if (current.hide) current.hide(); }
  if (current && current.id === 'settings' && pages.has('settings')) { if (current.unmount) current.unmount(); pages.get('settings').remove(); pages.delete('settings'); }
  main.classList.toggle('full', !!m.full);
  current = m; gate();
  let el = pages.get(m.id);
  if (el) { el.hidden = false; main.scrollTop = +el.dataset.scroll || 0;
    const p = PENDING.get(el); if (p) { PENDING.delete(el); p.forEach(f => { try { f(ctx.dev); } catch (e) { console.error(e); } }); }
    if (m.show) m.show(); }
  else if (m.id === 'settings' || ctx.cur() || (LOCAL_OK.has(m.id) && ctx.work())) {
    el = h('div', { class: 'page-host' }); main.append(el); pages.set(m.id, el); main.scrollTop = 0;
    m.mount(el, ctx);
  }
  try { localStorage.setItem('inkmaiden-page', m.id); } catch (e) {}
}
ctx.show = show;

/** настройки, которые правили руками или записали не до конца: чужой тип у раздела - как будто его нет (файл не трогается,
 * раздел перезапишется, только когда его поменяют в программе) */
function sanitize(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  for (const k of ['books', 'comics', 'desktop', 'paths', 'history', 'behavior', 'local', 'queue']) if (k in cfg && !isObj(cfg[k])) delete cfg[k];
  if ('uploadSpeed' in cfg && !(Number.isFinite(cfg.uploadSpeed) && cfg.uploadSpeed > 0)) delete cfg.uploadSpeed;
  if (cfg.queue) for (const k of Object.keys(cfg.queue)) { if (!Array.isArray(cfg.queue[k])) delete cfg.queue[k]; else cfg.queue[k] = cfg.queue[k].filter(x => x && typeof x === 'object' && typeof x.kind === 'string' && (typeof x.src === 'string' || Q.ACTIONS.has(x.kind))); }
  for (const k of ['current', 'theme']) if (k in cfg && cfg[k] != null && typeof cfg[k] !== 'string') delete cfg[k];
  const arr = (o, k) => { if (o && k in o && !Array.isArray(o[k])) delete o[k]; };
  arr(cfg.comics, 'extra'); arr(cfg.comics, 'myTemplates'); arr(cfg.paths, 'saved');
  if (cfg.comics && 'root' in cfg.comics && typeof cfg.comics.root !== 'string') delete cfg.comics.root;
  if (cfg.books && 'root' in cfg.books && typeof cfg.books.root !== 'string') delete cfg.books.root;
  if (cfg.history) for (const k of Object.keys(cfg.history)) if (!Array.isArray(cfg.history[k])) delete cfg.history[k];
}
/* 1.19.38: раздел картинок на экран выключенной читалки везде называется «Заставки» - выбор «Обои / Заставки»
 * убран (ключ wallLabel в Config.json остаётся и больше ни на что не влияет) */
async function start() {
  await ctx.refresh();
  $('#ver').textContent = `Версия ${ctx.info.version}`;
  const item = (m, cls = '') => h('button', { class: 'nav-item ' + cls, 'data-id': m.id, title: m.hint ? `${m.title}: ${m.hint}` : m.title, onclick: () => show(m.id) },
    h('span', { html: icon(m.icon) }), h('b', {}, m.title), m.hint ? h('small', {}, m.hint) : null);
  $('#nav').append(...NAV.map(m => item(m)));
  // «На читалку · N» - не раздел, а очередь записи: справа, рядом с читалкой (Этап 3, решение 1.2)
  $('#qbtn .qi').innerHTML = icon('apply'); $('#qbtn').addEventListener('click', () => show('uploads'));
  navPill(); fitNav(); snapIcons();
  // «?» - руководство «Как пользоваться» (поверх раздела, закрывается крестиком или Esc)
  $('#nav-foot').append(h('button', { class: 'nav-item', 'data-id': 'guide', title: 'Как пользоваться', onclick: () => GUIDE.toggle(ctx) }, h('span', { html: icon('help') }), h('b', {}, 'Как пользоваться')));
  FOOT.forEach(m => $('#nav-foot').append(item(m)));
  attn();
  // карточка читалки ведёт на «Моё устройство»; её настройки - только в «Настройках»
  $('#cur').addEventListener('click', () => show(ctx.cur() ? 'device' : 'settings'));
  let t = ctx.config.theme; if (!t) { try { t = localStorage.getItem('inkmaiden-theme'); } catch (e) {} }
  setTheme(t || 'light');
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (ctx.config.theme === 'auto') setTheme('auto'); });
  await ctx.refreshDevices();
  // сколько ждёт переноса на текущую читалку - значок у «Загрузок»
  // число выросло - значок коротко «подпрыгивает»: видно, что добавилось (подтверждение действия)
  let lastN = 0;
  const badge = () => { const b = $('#up-badge'); if (!b) return; const n = ctx.cur() ? Q.list(ctx).length : 0; b.hidden = !n; b.textContent = n;
    const q = $('#qbtn'); q.classList.toggle('off', !n);
    q.title = n ? `Запись на читалку: ждёт ${n} ${plural(n, 'пункт', 'пункта', 'пунктов')}` : 'Запись на читалку: пока ничего не ждёт';
    if (n > lastN) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); } lastN = n; };
  Q.onChange(badge); ctx.onDevices(badge); badge();
  onDrop(paths => current && current.drop && current.drop(paths), hot => current && current.hover && current.hover(hot));
  on('devices://changed', () => ctx.refreshDevices().catch(e => toast(String(e))));
  // крестик посреди записи: Rust не закрыл окно и спрашивает здесь
  let asking = false;
  on('app://close-ask', async () => {
    if (asking) return; asking = true;
    const stop = await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, 'Идёт запись'),
      h('p', { style: { margin: 0 } }, 'Файлы сейчас записываются на читалку или в папку. Если закрыть программу, запись остановится: уже записанное останется, остальное - нет.'),
      h('div', { class: 'dlg-foot' }, h('button', { class: 'btn primary', autofocus: true, onclick: () => close(false) }, 'Продолжить запись'),
        h('button', { class: 'btn danger-solid', onclick: () => close(true) }, 'Остановить и закрыть'))));
    asking = false;
    if (stop) call('app_exit').catch(() => {}); else call('app_close_keep').catch(() => {});
  });
  // иконка сна, ждавшая подключения в прежних версиях, - пунктом в очередь на читалку (сама больше ничего не ставится)
  const unpend = async () => { const d = ctx.cur(); if (!d || !d.sleep || !d.sleep.pending) return;
    await Q.add(ctx, [{ src: `${d.dirs.sleep}\\${d.sleep.pending}`, dst: 'system/resources', kind: 'sleep', work: d.sleep.pending, label: `Иконка сна «${d.sleep.pending}»` }], { quiet: true });
    await call('sleep_unpend', { device: d.id }).catch(() => {}); d.sleep.pending = null; };
  ctx.onDevices(() => { unpend().catch(() => {}); }); unpend().catch(() => {});
  let page = MODULES[0].id; try { page = localStorage.getItem('inkmaiden-page') || page; } catch (e) {}
  // первый запуск - под приветствием «Книги» (работают и без читалки); без читалки - тоже «Книги», а не экран подключения
  if (ctx.info.firstRun || (!ctx.dev.devices.length && !LOCAL_OK.has(page))) page = 'books';
  show(page);
  requestAnimationFrame(() => call('window_ready').catch(() => {})); // окно - после первой отрисовки
  // первый запуск - рядом с программой не было Config.json (или он был повреждён): приветствие Мэйди
  if (ctx.info.configBroken) toast(`Файл настроек был повреждён - начинаю с чистого листа. Старый сохранён: ${String(ctx.info.configBroken).split(/[\\/]/).pop()}`, 9000);
  // (или первая настройка не была закончена: приветствие не пройдено, а папок ещё нет)
  // 1.21: сначала соглашение (один раз), потом приветствие
  if (!(await agree(ctx))) return;
  const cfg = ctx.config, unfinished = !cfg.welcomed && !(cfg.books || {}).root && !(cfg.comics || {}).root && !(cfg.comics || {}).ws;
  if (ctx.info.firstRun || unfinished) ctx.welcome();
  // 1.21.1: обновились на версию с заметными переменами - «Что изменилось» по шагам и просьба проверить настройки
  const prevV = cfg.lastVersion;
  const NW = prevV ? newsFrom(prevV, ctx.info.version) : { list: [] };
  if (!ctx.info.firstRun && !unfinished && prevV && prevV !== ctx.info.version && NW.list.length) {
    call('update_done').catch(() => {});
    await ctx.set('lastVersion', ctx.info.version).catch(() => {});
    if (NW.settings) { await ctx.set('checkSettings', ctx.info.version).catch(() => {}); attn(); }
    showNews(ctx, ctx.info.version, () => show('settings'), prevV);
  } else if (!ctx.info.firstRun && !unfinished) UPD.greet(ctx).catch(() => {}); // только что обновились - карточка в углу
  else ctx.set('lastVersion', ctx.info.version).catch(() => {});
  UPD.auto(ctx); // новая версия на GitHub - кнопка «Обновить до …» в верхней панели
}
/* ---------- подсветка открытого раздела в верхнем меню - одна плашка, плавно переезжает к выбранному разделу.
   Для «На читалку», настроек, читалки и руководства (они не в ряду разделов) плашка гаснет на месте. */
/* Значки в верхней панели - точно по пикселям экрана. Ширина подписей дробная («Книги» - 41,3 px), и значок следующего
 * пункта встаёт между пикселями: тонкие линии размываются (особенно при масштабе Windows 125 %). Каждый значок сдвигается
 * на долю пикселя к ближайшему целому - с учётом масштаба экрана. Пересчёт - при изменении размеров и после загрузки шрифтов. */
/* 1.19.38: подписи разделов вверху - пока помещаются. Не помещаются - у неактивных остаются значки с подсказкой
 * (подпись видна у открытого раздела и у «На читалку»). Проверка по факту, а не по ширине окна: так работает при любом
 * числе разделов, длине имени читалки и масштабе Windows */
let resnap = null;
function fitNav() {
  const nav = $('#nav'); if (!nav) return;
  // сначала - плотнее отступы (подписи остаются), если и так не помещается - значки без подписей
  const over = () => nav.scrollWidth > nav.clientWidth + 1;
  const top = $('.top');
  // 1.19.40: третий шаг - у читалки вверху остаются фото и точка связи (имя - в подсказке), и только потом
  // разделы теряют подписи (решение 1.6)
  const check = () => { const was = nav.className + top.className; nav.classList.remove('tight', 'compact'); top.classList.remove('slim');
    if (over()) { nav.classList.add('tight'); if (over()) { top.classList.add('slim'); if (over()) nav.classList.add('compact'); } }
    if (was !== nav.className + top.className && resnap) resnap(); }; // значки сместились - выровнять по пикселям заново
  let q = 0; const later = () => { cancelAnimationFrame(q); q = requestAnimationFrame(check); };
  new ResizeObserver(later).observe($('.top')); addEventListener('resize', later);
  new MutationObserver(later).observe(nav, { subtree: true, childList: true, characterData: true, attributeFilter: ['aria-current', 'hidden'] });
  new MutationObserver(later).observe($('.top-right'), { subtree: true, childList: true, characterData: true, attributeFilter: ['hidden'] });
  document.fonts.ready.then(later); later();
}

function snapIcons() {
  const svgs = [...document.querySelectorAll('.top .nav-item svg, .top .qbtn svg')]; if (!svgs.length) return;
  const run = () => {
    const d = devicePixelRatio || 1;
    svgs.forEach(s => { s.style.transform = 'none'; });
    const boxes = svgs.map(s => s.getBoundingClientRect());
    svgs.forEach((s, i) => {
      const r = v => { const f = (v * d) % 1; return -(f > .5 ? f - 1 : f) / d; };
      // +1 px по вертикали - на глаз: у строчных букв подписи центр ниже середины строки
      const dx = r(boxes[i].x), dy = r(boxes[i].y + 1) + 1;
      s.style.transform = `translate(${dx.toFixed(3)}px, ${dy.toFixed(3)}px)`;
    });
  };
  let q = 0; const later = () => { cancelAnimationFrame(q); q = requestAnimationFrame(run); }; resnap = later;
  new ResizeObserver(later).observe($('.top'));
  addEventListener('resize', later); // и смена масштаба Windows (другой devicePixelRatio)
  // значок «На читалку» с числом, другая читалка справа - ширины меняются без изменения размера панели
  new MutationObserver(later).observe($('.top'), { subtree: true, childList: true, characterData: true, attributeFilter: ['hidden'] });
  document.fonts.ready.then(later); later();
}

function navPill() {
  const nav = $('#nav'); if (!nav || $('.nav-pill', nav)) return;
  const pill = h('span', { class: 'nav-pill', 'aria-hidden': 'true' }); nav.prepend(pill);
  let shown = false;
  const place = () => {
    const a = $('.nav-item[aria-current]', nav);
    if (!a) { pill.classList.remove('on'); return; }
    if (!shown) pill.classList.add('still');
    Object.assign(pill.style, { transform: `translate(${a.offsetLeft}px, ${a.offsetTop}px)`, width: `${a.offsetWidth}px`, height: `${a.offsetHeight}px` });
    pill.classList.add('on'); nav.classList.add('has-pill');
    if (!shown) { shown = true; requestAnimationFrame(() => requestAnimationFrame(() => pill.classList.remove('still'))); }
  };
  new MutationObserver(place).observe(nav, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  new ResizeObserver(() => { pill.classList.add('still'); place(); requestAnimationFrame(() => pill.classList.remove('still')); }).observe(nav);
  place();
}

/** приветствие; выбранные папки - сразу в разделы (книги открываются, если папка выбрана) */
ctx.welcome = () => welcome(ctx, async picked => {
  for (const kind of ['comics', 'books']) {
    const p = picked[kind]; if (!p) continue;
    const m = ALL.find(x => x.id === kind);
    if (pages.has(kind) && m.open) m.open(p);
    else await ctx.set(kind, Object.assign({}, ctx.config[kind], { root: p })).catch(() => {});
  }
  const to = picked.books ? 'books' : picked.comics ? 'comics' : null;
  if (to) show(to);
});
start().catch(e => { document.body.textContent = `Не удалось запустить InkMaiden: ${e}`; });

// правая кнопка мыши: вместо меню браузера («Назад», «Обновить», «Печать») - меню «⋯» той строки, где щёлкнули.
// В полях ввода остаётся обычное меню (вырезать, копировать, вставить).
addEventListener('contextmenu', e => {
  if (e.target.closest('input, textarea, [contenteditable]')) return;
  e.preventDefault();
  const row = e.target.closest('.ready-row, .part-row, .up-item, .dk-row, .wtile');
  const b = row && row.querySelector('.hist > .btn[aria-haspopup]');
  if (b && b.getAttribute('aria-expanded') !== 'true') b.click();
});
// клавиши браузера, которые в программе только мешают: F5 / Ctrl+R (перезагрузка - теряются правки и выбор),
// Ctrl+P (печать), Ctrl+F (поиск браузера), Ctrl+колесо и Ctrl +/- (масштаб окна), Ctrl+S, Ctrl+U, F7 (каретка)
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
  if (k === 'f5' || k === 'f7' || k === 'browserrefresh' || (c && ['r', 'p', 'f', 's', 'u', 'g', 'j', 'h', '+', '=', '-', '0'].includes(k) && !e.altKey)) {
    if (c && k === 'f' && e.target.closest && e.target.closest('input, textarea')) return;
    e.preventDefault();
  }
}, true);
addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
/* 1.19.38: выбранный сегмент «встаёт на место» только после щелчка по нему. Раньше анимация висела на состоянии
 * [aria-pressed="true"], и каждая перерисовка раздела запускала её у ВСЕХ нажатых сегментов на экране - они «дёргались».
 * Раздел после щелчка может перестроить кнопки - ищем новую кнопку с тем же текстом в группе с той же подписью. */
addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.seg button'); if (!b) return;
  const grp = b.closest('.seg'), label = grp && grp.getAttribute('aria-label'), text = b.textContent.trim();
  requestAnimationFrame(() => {
    const live = b.isConnected ? b : [...document.querySelectorAll('.seg' + (label ? `[aria-label="${CSS.escape(label)}"]` : '') + ' button')].find(x => x.textContent.trim() === text);
    if (!live || live.getAttribute('aria-pressed') !== 'true') return;
    live.classList.remove('press-anim'); void live.offsetWidth; live.classList.add('press-anim');
    live.addEventListener('animationend', () => live.classList.remove('press-anim'), { once: true });
  });
});
// двойной щелчок по строке открывает её - без выделения слов
addEventListener('mousedown', e => { if (e.detail > 1 && !e.target.closest('input, textarea, [contenteditable], .selectable')) e.preventDefault(); });
