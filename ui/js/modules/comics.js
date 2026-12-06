// Раздел «Комиксы» (и манга): папка → режим сжатия → сколько освободится → сохранить в папку читалки → загрузить на неё.
// Манга и комиксы - в одном списке, по сериям. Что серия - манга или комикс, видно по её папке («Манга», «Comics»…)
// или по отметке; готовое ложится в папку читалки Manga или Comics (PB743K3\Manga), оттуда - на читалку в Manga/Comics.
import { call, on, pickFolder, pickFiles, openPath } from '../api.js';
import { $, $$, h, fill, inch, size, plural, pct, toast, dialog, icon, busy, lock, menuButton, selectMenu, loading, mzEmpty, skelRows } from '../ui.js';

/** что не так в своём шаблоне названий - и что сделать (null - всё в порядке) */
export function templateProblem(t) {
  if (!t) return null;
  if (/[\\/:*?"<>|]/.test(t.replace(/\{\w+:\d+\}/g, ''))) return 'Нельзя знаки \\ / : * ? " < > | - уберите их.';
  let d = 0, b = 0; for (const c of t) { d += c === '{' ? 1 : c === '}' ? -1 : 0; b += c === '[' ? 1 : c === ']' ? -1 : 0; if (d < 0 || d > 1 || b < 0) break; }
  if (d) return 'Скобки { } не парные - у каждого поля должны быть обе, например {series}.';
  if (b) return 'Скобки [ ] не парные - закройте кусок, который пропадает.';
  const bad = [...t.matchAll(/\{([^}:]*)(?::\d+)?\}/g)].map(m => m[1]).filter(f => !['series', 'vol', 'ch', 'title', 'n', 'folder', 'name'].includes(f));
  if (bad.length) return `Нет поля {${bad[0]}} - есть {series} {vol} {ch} {title} {n} {folder} {name}.`;
  if (!/\{[a-z]+(:\d+)?\}/.test(t)) return 'Нет ни одного поля - тогда у всех файлов будет одно имя. Добавьте, например, {ch:3}.';
  return null;
}
import * as GUIDE from '../guide.js';
import { stateChip2, st2, trail as trailView, moreRows, listLimit, LIST_STEP, flowBar, modelReady, drop, toQueue, scopeSelect, inScope, freshBar, readyView, readerPath, listTools, selBar, rowEl, treeTwisty, buildTree, treeRows, soft, libPath, libAdd, libEmpty, LIB, queueButton, readerView } from '../upload.js';
import { whereDrawer } from '../where.js';
import { optRow, ctlRow } from '../help.js';
import * as Queue from '../queue.js';

const DEF = { root: '', extra: [], groupBy: 'dirs', scope: '', recurse: true, rename: true, template: '', myTemplates: [], tplByDir: {}, skipDone: true, mode: 'balanced', opt: null, defKind: 'manga', kinds: {}, libFrom: null, libAsked: false };
const KINDS = ['manga', 'comics'];
const KIND_NAME = { manga: 'Манга', comics: 'Комикс' };
let S, C, root, unsub = [];

function save() {
  const v = Object.fromEntries(Object.keys(DEF).map(k => [k, S[k]]));
  if (S.wsOld) v.ws = S.wsOld; // прежние папки «Манги» и «Комиксов» - не теряются
  C.set('comics', v).catch(() => {});
}
// профиль читалки: текущая или другая сохранённая (для сравнения в предпросмотре)
const localModel = () => { const d = (C.work && C.work()) || C.device('Local'), m = d && (C.info.models || []).find(x => x.code === d.code); return m ? m.name : ''; };
const rdName = rd => S.reader === 'Local' ? (localModel() || 'читалки') : rd.name;
const reader = id => { const d = C.device(id || S.reader); return d && d.reader; };
// шаблон названий для выбранной подпапки: свой (из tplByDir, у ближайшей папки) или общий
const nrm = d => String(d || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
function tplNow(dir = S.scope) {
  const m = S.tplByDir || {}, d = nrm(dir);
  const k = Object.keys(m).filter(x => d === nrm(x) || d.startsWith(nrm(x) + '/')).sort((a, b) => b.length - a.length)[0];
  return k != null ? m[k] : S.template;
}
const inScopeIdx = () => S.items.map((it, i) => [it, i]).filter(([it]) => inScope(it.rel, S.scope)).map(([, i]) => i);
function setScope(v) { S.scope = v; const ids = inScopeIdx(); if (!ids.includes(S.sel)) { S.sel = ids[0] ?? 0; S.picked = false; } save(); render(); }
// готовое - в папку читалки (Comics или Manga), оригиналы при замене на месте - в папку из настроек или «_backup»
// 1.20: библиотека - тома сжимаются прямо в InkMaiden\Manga и \Comics, оригиналы - в «Бэкапы\Библиотека»
const LIBK = k => k === 'comics' ? 'comics' : 'manga';
const libBak = k => { const r = C.info.root, s = r.includes('\\') ? '\\' : '/'; return `${r}${s}Бэкапы${s}Библиотека${s}${k === 'comics' ? 'Комиксы' : 'Манга'}`; };
const folders = (k = 'manga') => ({ out_dir: libPath(C, LIBK(k)), backup_dir: libBak(k) });
/** куда положить перетащенное: «комикс» в имени - в Comics, иначе в Manga */
const kindByName = p => /комикс|comic/i.test(String(p)) ? 'comics' : 'manga';

/* ---------- серии.
 * Серия - тома одной «папки серии» с одним названием. Папки томов и глав («Том 1», «Vol 02», «01») - часть серии,
 * а не отдельные серии: Берсерк/Том 1, Берсерк/Том 2 … - одна серия «Берсерк», внутри - по папкам томов.
 * Разные названия в одной папке не сливаются; источников может быть несколько («Манга» и «Комиксы»). */
const stem = n => String(n || '').replace(/\.[^.]+$/, '');
const lc = x => nrm(x).toLowerCase().replace(/\/+$/, '');
const rootOf = it => it.root || S.root;
const extraRoot = it => !!it.root && lc(it.root) !== lc(S.root);
const VOL_DIR = /^(?:(?:том|tom|vol(?:ume)?|v|т|книга|book|часть|part|глава|chapter|ch|выпуск|issue|сезон|season|арка|arc)[\s._#№-]*\d+(?:[\s._-].*)?|\d+(?:[\s._-].*)?)$/i;
/** папка серии: путь без хвостовых папок томов/глав */
const SERDIR = new Map();
const serDir = rel => { const c = SERDIR.get(rel); if (c != null) return c; if (SERDIR.size > 20000) SERDIR.clear(); const v = serDir0(rel); SERDIR.set(rel, v); return v; };
const serDir0 = rel => { const a = nrm(rel).split('/').filter(Boolean); while (a.length && VOL_DIR.test(a[a.length - 1].trim())) a.pop(); return a.join('/'); };
/** часть пути внутри папки серии («Том 1»), '' - тома лежат прямо в ней */
const subDir = rel => { const r = nrm(rel).replace(/^\/+|\/+$/g, ''), sd = serDir(r); return sd ? r.slice(sd.length).replace(/^\/+/, '') : r; };
const serName = it => String(it.series || leafOf(serDir(it.rel)) || stem(it.newName)).trim();
const serKey = it => `${extraRoot(it) ? lc(it.root) + '::' : ''}${serDir(it.rel).toLowerCase()}|${serName(it).toLowerCase()}`;
// так серии назывались до 0.19 (по полной папке) - для отметок «манга/комикс», сделанных раньше
const oldKey = it => `${nrm(it.rel).toLowerCase()}|${String(it.series || stem(it.newName)).toLowerCase()}`;
const serTitle = it => serName(it) || nrm(it.rel).split('/').pop() || stem(it.newName);
const leafOf = p => nrm(p).split('/').filter(Boolean).pop() || '';
// манга или комикс - по названию папок (вместе с папкой-источником); непонятно - как в настройках
function guessKind(rel, root) {
  const p = `${leafOf(root || S.root)}/${nrm(rel)}`.toLowerCase();
  if (/манг|manga|манхв|manhwa|маньхуа|manhua/.test(p)) return 'manga';
  if (/комикс|comic/.test(p)) return 'comics';
  return S.defKind === 'comics' ? 'comics' : 'manga';
}
const kindOfKey = (key, rel, root, old) => (S.kinds || {})[key] || (old && (S.kinds || {})[old]) || guessKind(rel, root);
// вид тома считается по регуляркам путей - запоминаем на том (до смены отметок манга/комикс): на сотнях томов
// его спрашивают тысячи раз за одну перерисовку
const KIND_C = new WeakMap();
const kindOf = it => { const c = KIND_C.get(it); if (c && c.v === S.kindsV && c.d === S.defKind) return c.k;
  const k = kindOfKey(serKey(it), it.rel, rootOf(it), oldKey(it)); KIND_C.set(it, { k, v: S.kindsV, d: S.defKind }); return k; };
/** серии в порядке томов: [{ key, title, rel, root, kind, idx, size, subs }] */
function seriesList() {
  if (S._ser && S._serOf === S.items && S._serK === S.kindsV) return S._ser;
  const m = new Map();
  S.items.forEach((it, i) => { const k = serKey(it); let g = m.get(k);
    if (!g) m.set(k, g = { key: k, title: serTitle(it), rel: serDir(it.rel), root: rootOf(it), kind: kindOf(it), idx: [], size: 0, subs: new Set() });
    g.idx.push(i); g.size += it.size || 0; g.subs.add(subDir(it.rel)); });
  S._serOf = S.items; S._serK = S.kindsV; return (S._ser = [...m.values()]);
}
/** выбор тома в просмотре: по сериям */
const volOptions = () => seriesList().flatMap(g => [{ sep: g.title }, ...g.idx.map(i => ({ value: i, label: S.items[i].newName, depth: g.subs.size > 1 ? 1 : 0, hint: g.subs.size > 1 ? subDir(S.items[i].rel) : null }))]);
const serIndex = () => { const l = seriesList(); if (S._serIdxOf !== l) { S._serIdxOf = l; S._serIdx = new Map(l.map(g => [g.key, g])); } return S._serIdx; };
function setKind(g, k) { setKinds([g], k, `Серия «${g.title}»`); }
/** манга или комикс - сразу для нескольких серий (папка целиком) */
function setKinds(gs, k, what) {
  const kinds = Object.assign({}, S.kinds); let had = 0;
  for (const g of gs) {
    if (g.kind === k) continue;
    const it0 = S.items[g.idx[0]], ok = it0 ? oldKey(it0) : null;
    if (ok) delete kinds[ok];
    if (k === guessKind(g.rel, g.root)) delete kinds[g.key]; else kinds[g.key] = k;
    const rels = new Set(g.idx.map(i => relOf(S.items[i])));
    had += S.ready.filter(f => f.kind === g.kind && rels.has(nrm(f.rel).toLowerCase())).length;
  }
  S.kinds = kinds; S.kindsV = (S.kindsV || 0) + 1; S.status = {}; save(); render(); refreshReady();
  if (had) toast(`${what} теперь ${k === 'manga' ? 'манга' : 'комикс'}. Сохраните заново; прежние готовые тома (${had}) можно убрать в «Готовом» - на читалку они не уйдут.`);
}
/** серии, у которых есть тома из списка */
const seriesOf = idx => { const set = new Set(idx); return seriesList().filter(g => g.idx.some(i => set.has(i))); };
/** несколько папок-источников - верхний уровень дерева: их названия («Манга», «Комиксы») */
// считается один раз на список томов (раньше - заново для каждого тома: на 640 томах перерисовка шла ~0,2 с)
const multiRoot = () => { if (S._mrOf !== S.items || S._mrRoot !== S.root) { S._mrOf = S.items; S._mrRoot = S.root; S._mr = new Set(S.items.map(it => lc(rootOf(it)))).size > 1; } return S._mr; };
const treePath = it => [...(multiRoot() ? [leafOf(rootOf(it))] : []), ...nrm(it.rel).split('/').filter(Boolean)];
/** «Готовое» по папкам: сверху - та же папка-источник, что у этого вида в «Скачанном» */
function readyTop(kind) {
  const key = `${kind}|${S.kindsV}|${S.defKind}`;
  if (S._rtOf !== S.items || S._rtReady !== S.ready) { S._rtOf = S.items; S._rtReady = S.ready; S._rt = new Map(); }
  if (!S._rt.has(key)) S._rt.set(key, readyTop0(kind));
  return S._rt.get(key);
}
function readyTop0(kind) {
  if (!multiRoot()) return KINDS.filter(k => S.ready.some(f => f.kind === k)).length > 1 ? [kind === 'manga' ? 'Манга' : 'Комиксы'] : [];
  const cnt = new Map(); S.items.forEach(it => { if (kindOf(it) === kind) { const r = leafOf(rootOf(it)); cnt.set(r, (cnt.get(r) || 0) + 1); } });
  const best = [...cnt].sort((a, b) => b[1] - a[1])[0];
  return [best ? best[0] : (kind === 'manga' ? 'Манга' : 'Комиксы')];
}

export default {
  id: 'comics', title: 'Комиксы', hint: 'манга и комиксы: сжать и навести порядок', icon: 'comics',
  // вернулись в раздел - обновить «Готовое» (могли сохранить или удалить файлы)
  show() {
    // папку поменяли в «Настройки» → «Папки» - открыть её
    if (S && !S.busy && (S.root !== libPath(C, 'manga') || (S.extra || [])[0] !== libPath(C, 'comics'))) {
      S.root = libPath(C, 'manga'); S.extra = [libPath(C, 'comics')]; save();
      Promise.all([S.root, S.extra[0]].map(d => call('library_add', { paths: [], dst: d, exts: [] }).catch(() => {}))).then(() => scan(S.root)); return; }
    // готовое на диске сверяем не чаще раза в 15 с: частые переходы между разделами не гоняют диск
    if (S && S.items.length && !S.busy && Date.now() - (S.readyCheckedAt || 0) > 15000) refreshReady();
  },
  async mount(main, ctx) {
    C = ctx;
    const cfg = ctx.config.comics || {};
    S = Object.assign(structuredClone(DEF), cfg, { reader: ctx.work().id, busy: false, view: 'src', done: new Set(), ready: [], items: [], total: 0, sel: 0, est: null, perItem: {},
      modeEst: null, status: {}, stale: false, staleModes: false, open: new Set(), kfilter: 'all', kindsV: 0 });
    S.kinds = Object.assign({}, cfg.kinds || {});
    S.wsOld = cfg.ws || null;
    // раньше «Манга» и «Комиксы» были двумя папками: берём ту, что была открыта; другая - в «Папка → Недавние»
    if (!cfg.root && cfg.ws) {
      const k = cfg.kind === 'comics' ? 'comics' : 'manga', o = k === 'manga' ? 'comics' : 'manga';
      const a = cfg.ws[k] || {}, b = cfg.ws[o] || {}, w = a.root ? a : b;
      S.root = w.root || ''; S.scope = w.scope || ''; S.mode = w.mode || 'balanced'; S.opt = w.opt || null;
      if (cfg.defKind == null) S.defKind = a.root ? k : o;
      if (a.root && b.root && a.root !== b.root) { await ctx.remember('comics', b.root).catch(() => {}); S.migrated = b.root; }
      save();
    }
    await call('comics_use', { kind: 'manga' }).catch(() => null);
    if (!S.opt || S.opt.reader !== S.reader) S.opt = await call('comics_mode_opt', { reader: S.reader, mode: S.mode === 'custom' ? 'balanced' : S.mode });
    // сменилась текущая читалка - пересчитать под неё; подключили/отключили - обновить кнопки
    S.code = ctx.work().code;
    root = h('div', { class: 'page' }); main.append(root);
    // готовое перечитывать, только если сменились читалка или папки - не на каждое обновление списка читалок
    const devKey = () => { const w = ctx.work(); return w ? `${w.id}|${w.connected || ''}|${JSON.stringify(w.dirs || {})}|${JSON.stringify(w.readerDirs || {})}` : ''; };
    let seen = devKey();
    unsub.push(ctx.onDevicesLive(root, async () => { if (!root || !root.isConnected) return; const w = ctx.work();
      if (w && (w.id !== S.reader || w.code !== S.code)) { S.code = w.code; seen = devKey(); await setReader(w.id); return; }
      const k = devKey(), again = k !== seen; seen = k; render(); if (again && S.items.length && !S.busy) refreshReady(); }));
    unsub.push(Queue.onChange(ctx.live(root, () => { if (root && root.isConnected) render(); })));
    unsub.push(Queue.onWritten(ctx.live(root, () => { S.readyCheckedAt = 0; if (root && root.isConnected && S.items.length && !S.busy) refreshReady(); })));
    unsub.push(await on('comics://estimate', onEstimate), await on('comics://progress', onProgress));
    // 1.20: всё живёт в библиотеке InkMaiden\Manga и \Comics; прежние папки - чтобы один раз предложить копирование
    const lm = libPath(C, 'manga'), lcm = libPath(C, 'comics');
    if (S.libFrom == null) S.libFrom = [S.root, ...(S.extra || [])].filter(x => x && lc(x) !== lc(lm) && lc(x) !== lc(lcm));
    S.root = lm; S.extra = [lcm]; save();
    await Promise.all([lm, lcm].map(d => call('library_add', { paths: [], dst: d, exts: [] }).catch(() => {})));
    render();
    scan(S.root, true);
  },
  // перетащили файлы или папки - копией в библиотеку (по имени: манга или комиксы)
  drop(paths) { if (root && root.isConnected && !S.busy) addPaths(paths); },
  // из приветствия: выбранную там папку - копией в библиотеку
  open(p) { if (S && !S.busy) addPaths([p], true); },
  hover(on_) { const d = root && $('.drop', root); if (d) d.classList.toggle('hot', on_) },
  unmount() { unsub.forEach(u => typeof u === 'function' && u()); unsub = []; call('job_cancel', { id: 'estimate' }); },
};

async function addPaths(paths, inner = false) {
  try { for (const k of ['manga', 'comics']) { const l = paths.filter(p => kindByName(p) === k); if (l.length) await libAdd(C, k, l, inner); } } catch (e) { toast(String(e)); }
  scan(S.root);
}
/** прежние папки с мангой и комиксами - один раз предложить скопировать их в библиотеку */
function importBar() {
  const from = (S.libFrom || []).filter(Boolean); if (!from.length || S.libAsked) return null;
  const done = () => { S.libAsked = true; save(); render(); };
  return h('div', { class: 'fresh-bar lib-import' }, h('span', { html: icon('folder') }),
    h('div', {}, h('b', {}, `Прежние папки: ${from.map(leafOf).join(', ')}`),
      h('small', {}, 'Теперь манга и комиксы живут в папке программы: Библиотека\\Манга и Комиксы. Скопировать туда? Ваши файлы останутся на месте.')),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn quiet', onclick: done }, 'Не надо'),
    h('button', { class: 'btn', onclick: async e => { e.currentTarget.disabled = true;
      for (const p of from) await libAdd(C, kindByName(p), [p], true).catch(err => toast(String(err)));
      S.libAsked = true; save(); scan(S.root); } }, h('span', { html: icon('plus') }), 'Скопировать'));
}
/** «+ Добавить»: мангу или комиксы, файлами или папкой */
function addMenu() {
  const one = (k, files) => async () => { const p = files ? await pickFiles(`Добавить ${LIB[k][1]}`) : await pickFolder(`Добавить ${LIB[k][1]}: папка`);
    const l = files ? (p || []) : p ? [p] : []; if (l.length) { await libAdd(C, k, l).catch(e => toast(String(e))); scan(S.root); } };
  return menuButton('Добавить', () => [{ sep: 'Манга' }, { label: 'Файлы…', onClick: one('manga', true) }, { label: 'Папку…', onClick: one('manga', false) },
    { sep: 'Комиксы' }, { label: 'Файлы…', onClick: one('comics', true) }, { label: 'Папку…', onClick: one('comics', false) }],
    { icon: 'plus', title: 'Скопировать мангу или комиксы в библиотеку программы. Ваши файлы остаются на месте' });
}

/* ================= отрисовка */
function render() {
  const keep = ['.blist', '.side'].map(sel => [sel, $(sel, root) ? $(sel, root).scrollTop : 0]);
  fill(root,
    flow(), importBar(),
    S.scanned && !S.items.length && S.busy !== 'scan' ? libEmpty(C, 'manga', () => scan(S.root), 'Библиотека пуста', 'Добавьте тома кнопкой ниже или перетащите их сюда. Подходят CBZ, CBR, ZIP, RAR и PDF. Если в имени файла или папки есть «комикс», он попадёт в «Комиксы».') : null,
    S.busy === 'scan' && !S.items.length ? busy(h('section', { class: 'panel scan-wait' }, skelRows(7)), 'Сканирование…') : null,
    // при сканировании - одна плашка на весь блок вместе с кнопками
    S.items.length ? busy(h('div', { class: 'stack busy-block' }, work(), S.busy === 'scan' ? actions() : null),
      S.busy === 'scan' ? 'Сканирование…' : null) : null,
    S.items.length && S.busy !== 'scan' ? actions() : null,
  );
  // прокрутку возвращаем, только если она была: запись scrollTop заставляет браузер сразу разложить весь список
  for (const [sel, top] of keep) { const el = top ? $(sel, root) : null; if (el) el.scrollTop = top; }
}

async function choose() { const p = await pickFolder('Папка с мангой и комиксами', C.srcFor('comics') || C.srcFor('manga') || undefined); if (p) scan(p); }

/** «Скачанное → Готовое → На читалке»; готовое манги и комиксов - в двух папках, на читалке - в Manga и Comics */
function flow() {
  const d = C.work(), conn = !!d.connected, checked = conn && S.ready.length && S.ready.every(f => f.onReader != null);
  const on = S.ready.filter(f => f.onReader === 'same').length;
  const t = tplNow();
  const tpl = h('button', { class: 'btn', disabled: !S.rename, title: `Как называть файлы${S.scope ? ` в «${S.scope}»` : ''}: ${tplHuman(t)}${t ? ` (${t})` : ''}`, onclick: templateDialog },
    (S.scope && S.tplByDir && S.tplByDir[S.scope] != null ? 'своё: ' : '') + (t ? tplHuman(t) : 'как в файле'), '…');
  const n = seriesList().length;
  const parent = p => String(p || '').split(/[\\/]/).slice(0, -1).join('\\');
  const readyN = S.items.length ? S.items.filter((_, i) => isSaved(i)).length : 0;
  return flowBar(C, { kind: 'comics', title: 'Папка с мангой и комиксами', view: S.view, spaces: { word: ['том', 'тома', 'томов'], pcNote: readyN ? `готово ${readyN}` : null }, heavy: S.items.length + (S.ready || []).length > 200, onView: v => { S.view = v; S.readyCur = null; render(); },
    src: { path: S.root, label: srcLabel(), count: S.items.length, fresh: S.ready.length ? freshIdx().length : 0,
      tip: S.items.length ? `${S.root}\n${n} ${plural(n, 'серия', 'серии', 'серий')}, ${S.items.length} ${plural(S.items.length, 'том', 'тома', 'томов')}, ${size(S.total)}${renamedCount() ? `, у ${renamedCount()} поменяется название` : ''}` : S.root },
    // обе папки готового рядом (обычно PB743K3\\Manga и PB743K3\\Comics) - показать короче
    ready: { path: parent(d.dirs.manga) === parent(d.dirs.comics) ? `${parent(d.dirs.manga)}\\${d.dirs.manga.split(/[\\/]/).pop()}, ${d.dirs.comics.split(/[\\/]/).pop()}` : `${d.dirs.manga} · ${d.dirs.comics}`,
      count: S.ready.length, wait: checked ? S.ready.length - on : 0 },
    reader: { where: 'все папки', count: conn && S.rd && S.rd.files ? S.rd.files.length : null },
    lib: { short: 'Библиотека\\Манга, Комиксы', add: addMenu() },
    onPick: () => scan(S.root), onMap: () => whereDrawer(C, 'comics'),
    onHelp: more => GUIDE.hint(C, 'manga', { reader: [d.readerDirs.manga, d.readerDirs.comics].filter(Boolean).join(', ') }, more),
    scope: S.items.length ? scopeSelect(S.items.map(x => x.rel), S.scope, setScope, S.items.length) : null,
    locked: !!S.busy || !!S.estimating, progress: S.busy === 'scan' ? -1 : null,
    settings: { key: 'comics', summary: [S.skipDone ? 'только новые' : 'все заново', S.rename ? (t ? tplHuman(t) : 'имена как в файле') : 'имена как есть'].join(', '), groups: [
      ['Подготовка', [optRow('skipDone', S.skipDone, v => { S.skipDone = v; save(); render(); }),
        optRow('recurse', S.recurse, v => { S.recurse = v; scan(S.root); })]],
      ['Манга или комиксы', [ctlRow('defKind', h('div', { class: 'seg' }, KINDS.map(k => h('button', { 'aria-pressed': S.defKind === k,
        onclick: () => { S.defKind = k; S.kindsV++; save(); render(); refreshReady(); } }, k === 'manga' ? 'Манга' : 'Комиксы'))))]],
      ['Названия файлов', [optRow('rename', S.rename, v => { S.rename = v; scan(S.root); }),
        ctlRow('names', tpl, { disabled: !S.rename })]]] } });
}
/** «Манга + Комиксы»: несколько папок-источников одной строкой */
function srcLabel() {
  const ex = (S.extra || []).filter(Boolean); if (!ex.length) return null;
  const par = p => nrm(p).split('/').slice(0, -1).join('/').toLowerCase();
  const tail = p => { const a = nrm(p).split('/').filter(Boolean); return (a.length > 2 ? '…\\' : '') + a.slice(-2).join('\\'); };
  return ex.every(x => par(x) === par(S.root)) ? `${tail(S.root)}${ex.map(x => ' + ' + leafOf(x)).join('')}` : [S.root, ...ex].map(leafOf).join(' + ');
}
/** меню «Папка»: ещё одна папка в тот же список и уже добавленные */
function extraMenu() {
  const ex = (S.extra || []).filter(Boolean);
  return [{ label: 'Добавить ещё папку…', hint: 'например, «Комиксы» рядом с «Мангой» - всё одним списком', onClick: addExtra },
    ex.length ? [{ sep: 'Ещё в списке' }, ...ex.map(x => ({ label: leafOf(x), hint: `${x} - убрать из списка (файлы не трогаются)`, title: x,
      onClick: () => { S.extra = ex.filter(y => y !== x); save(); scan(S.root); } }))] : null].flat().filter(Boolean);
}
async function addExtra() {
  const p = await pickFolder('Ещё папка с мангой или комиксами', S.root || undefined); if (!p) return;
  const l = lc(p), r = lc(S.root);
  if (l === r || (S.extra || []).some(x => lc(x) === l)) { toast('Эта папка уже в списке.'); return; }
  if (l.startsWith(r + '/')) { toast('Эта папка уже внутри основной - её тома и так в списке.'); return; }
  if (r.startsWith(l + '/')) { toast('Основная папка лежит внутри этой. Выберите её основной: «Папка → Другая папка…».'); return; }
  S.extra = [...(S.extra || []), p]; save(); scan(S.root);
}
const renamedCount = () => S.items.filter(i => i.newName !== i.name).length;

const quiet = el => { el.classList.add('quiet'); return el; };
function work() {
  const est = S.estimating && !S.busy;
  // во время поиска старый список остаётся, но размыт и недоступен; во время сохранения блокируются настройки
  // как у книг: список - слева и во всю высоту, справа - итог (сколько освободится) и режимы сжатия
  // при пересчёте размыты режимы и список (плашка «Пересчёт» - на списке), а итог с цифрами виден и растёт
  return h('div', { class: 'split' },
    est ? busy(listPanel(), `Пересчёт… ${S.est ? S.est.done : 0} из ${S.items.length}`)
      : !S.readyAt && S.view !== 'src' && !S.busy ? busy(listPanel(), 'Смотрю, что уже готово…') : lock(listPanel(), S.busy === 'run'),
    // справа сверху вниз: выбранный том → главное решение «Насколько сжимать» → итог (сколько освободится)
    h('div', { class: 'stack side' }, serCard(), S.busy === 'run' ? shelfPanel() : null,
      est ? quiet(busy(h('div', { class: 'stack' }, modePanel()), 'Пересчёт')) : busy(h('div', { class: 'stack' }, modePanel()), S.busy === 'run' ? 'Подготавливаю…' : null),
      S.busy === 'run' ? null : shelfPanel()));
}

function modePanel() {
  const est = S.modeEst && S.modeEst.modes;
  return h('section', { class: 'panel' },
    // «Сравнить режимы» - рядом с заголовком, видно сразу (решение 1.3)
    h('div', { class: 'cmp-head' }, h('h2', {}, 'Насколько сжимать'), h('button', { class: 'btn sm', title: 'Одна страница в каждом режиме - рядом', onclick: () => openCompare() }, h('span', { html: icon('compare') }), 'Сравнить')),
    h('p', { class: 'hint' }, S.staleModes ? 'Вес по режимам посчитается после «Пересчитать».' : est ? `Вес тома «${shortName(S.items[S.sel])}» в каждом режиме.` : 'Считаю вес выбранного тома…'),
    h('div', { class: 'modes', role: 'group', 'aria-label': 'Режим' }, C.info.modes.map(m =>
      h('button', { class: 'mode', 'data-mode': m.id, 'aria-pressed': S.opt.mode === m.id, onclick: () => setMode(m.id) },
        h('div', { class: 'mode-top' }, h('b', {}, m.name),
          h('span', { class: 'est' }, est && est[m.id] ? `${size(est[m.id].bytes)} · ${pct(S.modeEst.size, est[m.id].bytes)}` : ''), h('small', {}, m.note)),
        // подробности - только у выбранного режима: остальные компактной строкой
        S.opt.mode === m.id ? h('ul', {}, m.plus.map(t => h('li', { class: 'plus' }, t)), m.minus.map(t => h('li', { class: 'minus' }, t))) : null))),
    S.opt.mode === 'custom' ? h('p', { class: 'hint', style: { margin: '12px 0 0', color: 'var(--olive-strong)' } }, 'Своя настройка. Выберите режим, чтобы вернуться к готовому.') : null,
    fine());
}

function fine() {
  const o = S.opt, rd = reader();
  const set = (k, v) => { S.opt[k] = v; S.opt.mode = 'custom'; S.mode = 'custom'; root.querySelectorAll('.mode[data-mode]').forEach(b => b.setAttribute('aria-pressed', 'false')); later(changed); };
  const seg = (k, items) => h('div', { class: 'seg' }, items.map(([v, t]) => h('button', { 'aria-pressed': o[k] === v, onclick: e => { e.currentTarget.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === e.currentTarget))); set(k, v); } }, t)));
  const range = (k, min, max, unit = '') => h('div', { class: 'range' },
    h('input', { type: 'range', min, max, value: o[k], oninput: e => { e.target.nextSibling.value = e.target.value + unit }, onchange: e => set(k, +e.target.value) }),
    h('output', {}, o[k] + unit));
  const d = h('details', { class: 'fine', open: S.fineOpen },
    h('summary', {}, 'Тонкая настройка'),
    h('div', { class: 'fine-grid' },
      h('div', { class: 'field' }, h('span', {}, 'Высота страницы, px'), h('input', { class: 'input', type: 'number', min: 0, max: 8000, step: 100, value: o.max_height, onchange: e => set('max_height', +e.target.value || 0) }),
        h('small', {}, `Экран «${rdName(rd)}» - ${rd.screen.height} px. 0 - как в исходнике.`)),
      h('div', { class: 'field' }, h('span', {}, 'Качество JPEG'), range('quality', 30, 100), h('small', {}, '80–85 на e-ink неотличимо от оригинала.')),
      h('div', { class: 'field' }, h('span', {}, 'Чёрно-белые страницы'), seg('gray', [['off', 'Как есть'], ['auto', 'Серым'], ['all', 'Всё серым']])),
      h('div', { class: 'field' }, h('span', {}, 'Сохранять ч/б как'), seg('bw_format', [['auto', 'Что легче'], ['auto4', 'Ещё легче'], ['png16', 'PNG 16'], ['jpeg', 'JPEG']]),
        h('small', {}, '«Ещё легче» разрешает PNG в 4 оттенка - серые заливки станут ступеньками.')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.keep_color_pages, onchange: e => set('keep_color_pages', e.target.checked) }), 'Цветные вклейки в ч/б томе не трогать'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.crop, onchange: e => set('crop', e.target.checked) }), 'Обрезать пустые поля'),
      h('div', { class: 'field' }, h('span', {}, 'Белый фон, плотный чёрный'), seg('clean', [[0, 'Нет'], [1, 'Слабо'], [2, 'Средне'], [3, 'Сильно']])),
      h('div', { class: 'field' }, h('span', {}, 'Резкость'), seg('sharpen', [[0, 'Нет'], [1, 'Слабо'], [2, 'Средне'], [3, 'Сильно']])),
      rd.screen.color ? h('div', { class: 'field' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.color_fix, onchange: e => set('color_fix', e.target.checked) }), 'Сочнее цвета на цветном экране'),
        h('span', {}, 'Насыщенность'), range('sat', -50, 100, ' %')) : null,
      h('div', { class: 'field' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.squeeze, onchange: e => set('squeeze', e.target.checked) }), 'Пережимать страницы, которые и так подходят'),
        h('span', {}, 'если легче хотя бы на'), range('min_gain', 0, 50, ' %'))));
  d.addEventListener('toggle', () => S.fineOpen = d.open);
  return d;
}

function shelfPanel() {
  if (S.busy === 'run') {
    const n = S.runTotal || S.items.length, done = Object.values(S.status).filter(x => x.done).length;
    const inB = Object.values(S.status).reduce((a, x) => a + (x.in || 0), 0), outB = Object.values(S.status).reduce((a, x) => a + (x.out || 0), 0);
    return h('section', { class: 'panel shelf', 'aria-live': 'polite' },
      h('div', { class: 'saving' }, h('div', { class: 'big' }, `${done} из ${n}`),
        h('div', { class: 'cap' }, S.runMode === 'rename' ? 'переименовано' : inB ? `сохранено · освобождено ${size(inB - outB)}` : 'сохранено')),
      h('div', { class: 'progress' }, h('i', { style: { width: `${100 * done / n}%` } })),
      h('div', { class: 'shelf-actions' }, h('button', { class: 'btn', onclick: () => call('job_cancel', { id: 'run' }) }, 'Остановить')));
  }
  const e = S.est;
  const all = S.total, guess = e ? e.guess : null;
  // настройки изменились: прежняя цифра приглушена, одна главная кнопка - «Пересчитать»
  if (S.stale) return h('section', { class: 'panel shelf stale', 'aria-live': 'polite' },
    guess != null && all - guess > 0
      ? h('div', { class: 'saving' }, h('div', { class: 'big pending' }, `−${size(all - guess)}`), h('div', { class: 'cap' }, 'было при прежних настройках'))
      : h('div', { class: 'stale-head' }, h('b', {}, 'Сколько освободится места'), h('span', {}, 'Посчитаю для выбранного режима - это займёт пару минут.')),
    h('div', { class: 'shelf-actions' },
      h('button', { class: 'btn primary', onclick: recalc, title: 'Оценить все тома с выбранными настройками' }, h('span', { html: icon('refresh') }), guess != null ? 'Пересчитать' : 'Посчитать'),
      h('button', { class: 'btn quiet', onclick: () => openPreview() }, 'Посмотреть на читалке')));
  const done = e && e.done >= e.total;
  const free = guess != null ? Math.max(0, all - guess) : null;
  return h('section', { class: 'panel shelf', 'aria-live': 'polite' },
    h('div', { class: 'saving' },
      h('div', { class: 'big' + (done ? '' : ' pending') }, free != null ? (free > 0 ? `−${size(free)}` : '±0') : '…'),
      h('div', { class: 'cap' }, free == null ? 'Считаю, сколько освободится…' : done ? (free > 0 ? 'освободится на диске' : 'места не освободится - попробуйте режим посильнее') : `пока примерно - проверено ${e.done} из ${e.total}`)),
    h('div', { class: 'bars' },
      bar('Сейчас', all, all, ''),
      bar('Станет', guess == null ? 0 : guess, all, 'after')),
    !done && e ? h('div', { class: 'progress' }, h('i', { style: { width: `${100 * e.done / e.total}%` } })) : null,
    h('div', { class: 'shelf-actions' },
      h('button', { class: 'btn primary', onclick: () => openPreview() }, h('span', { html: icon('eye') }), 'Посмотреть на читалке'),
      h('span', { class: 'empty-note', style: { fontSize: 'var(--fs-s)' } }, done ? `Оценка по ${e.samples || 'нескольким'} страницам каждого тома. Файлы пока не менялись.` : '')));
}
function bar(label, v, max, cls) {
  return h('div', { class: 'bar ' + cls }, h('span', {}, label), h('div', { class: 'track' }, h('div', { class: 'fill', style: { width: `${max ? Math.max(1.5, 100 * v / max) : 0}%` } })), h('b', {}, v ? size(v) : '-'));
}

/* ---------- готовое по томам: сохранён ли том и что с ним на читалке */
const relOf = it => `${it.rel ? nrm(it.rel) + '/' : ''}${it.newName}`.toLowerCase();
function readyOf(i) {
  if (!S.done.has(i)) return null;
  if (S._rmapOf !== S.ready) { S._rmapOf = S.ready; S._rmap = new Map(S.ready.map(f => [`${f.kind}|${nrm(f.rel).toLowerCase()}`, f])); }
  return S._rmap.get(`${kindOf(S.items[i])}|${relOf(S.items[i])}`) || { mtime: 0, onReader: null };
}
const isSaved = i => S.done.has(i) || !!(S.status[i] && S.status[i].done && S.status[i].ok && (S.runMode === 'copies' || S.runMode === 'inplace'));
/** сводка серии: сколько готово, сколько на читалке, одна метка состояния */
function serState(g) {
  const n = g.idx.length, conn = !!C.work().connected;
  const saving = g.idx.some(i => S.status[i] && !S.status[i].done), err = g.idx.filter(i => S.status[i] && S.status[i].done && !S.status[i].ok);
  const saved = g.idx.filter(isSaved).length, onR = g.idx.filter(i => (readyOf(i) || {}).onReader === 'same').length;
  const qd = g.idx.filter(i => isQueued(readyOf(i))).length;
  // 1.19.43: статус серии по словарю (значок + текст)
  const st = saving ? st2('busy', 'Сжимаю тома для читалки')
    : err.length ? st2('err', S.status[err[0]].text)
    : saved < n ? st2('need', `Подготовлено ${saved} из ${n}. «Подготовить» сожмёт остальные, оригиналы - в «Бэкапы»`, saved ? `Требуют сжатия: ${n - saved}` : 'Требует сжатия')
    : conn && onR === n ? st2('reader', 'Все тома уже на читалке')
    : qd ? st2('queue', `В очереди на читалку: ${qd} из ${n}`, qd === n ? null : `В очереди: ${qd}`)
    : st2('ready', conn ? `Подготовлено, на читалке ${onR} из ${n}` : 'Все тома подготовлены - сжаты прямо в библиотеке');
  const prog = h('span', { class: 'sprog', title: `Готово ${saved} из ${n}${conn ? `, на читалке ${onR}` : ''}` },
    h('span', {}, conn ? `готово ${saved} · на читалке ${onR}` : `готово ${saved} из ${n}`),
    h('span', { class: 'bar' }, h('i', { style: { width: `${100 * onR / n}%` } }), h('u', { style: { width: `${100 * Math.max(0, saved - onR) / n}%` } })));
  return { st, prog, saved, onR, qd };
}
const twisty = (key, open) => treeTwisty(open, () => { open ? S.open.delete(key) : S.open.add(key); render(); });
function selectSeries(g) { select(g.idx.includes(S.sel) ? S.sel : g.idx[0]); }

function listPanel() {
  if (S.view !== 'src') {
    const nf = S.ready.length ? freshIdx().length : 0;
    // готовый файл → исходный том: по пути; вид не важен (серию могли переотметить, а копия осталась в прежней папке)
    if (S._byRelOf !== S.items) { S._byRelOf = S.items; S._byRel = new Map(S.items.map((it, i) => [relOf(it), i])); }
    const idxOf = f => S._byRel.get(nrm(f.rel).toLowerCase());
    return h('section', { class: 'panel list-panel' },
      S.view === 'ready' ? freshBar(nf, ['том', 'тома', 'томов'], { verb: 'Подготовить', busy: S.busy, onShow: () => { S.view = 'src'; render(); }, onSave: () => run('copies', { onlyNew: true }) }) : null,
      S.view === 'reader' ? h('div', { class: 'blist' }, readerView(C, S, 'manga', { word: ['том', 'тома', 'томов'], libNames: new Set(S.items.map(it => String(it.newName || it.name || '').toLowerCase()).concat(S.items.map(it => String(it.name || it.fileName || '').toLowerCase()))), after: again => again ? scan(S.root) : render() }))
      : h('div', { class: 'blist' }, readyView(S, { ctx: C, kind: 'manga', verb: 'Подготовить', chip: s => stateChip2(s, null, { need: 'Требует сжатия' }), dir: folders('manga').out_dir, dirs: KINDS.map(k => folders(k).out_dir), scope: S.scope, icon: 'comics', rerender: render, onRemoved: refreshReady, fmt: true,
        only: S.view === 'reader' ? 'on' : null, skip: stale,
        sub: f => stale(f) ? `старая копия: серия теперь ${f.kind === 'manga' ? 'комикс' : 'манга'}` : f.kind === 'manga' ? 'манга' : 'комикс',
        // по папкам - те же папки, что в «Скачанном»; по сериям - файл → его исходный том → та же серия
        tree: S.groupBy === 'series' ? null : f => [...readyTop(f.kind), ...nrm(f.rel).split('/').filter(Boolean).slice(0, -1)],
        folderTags: fs => { const ks = new Set(fs.map(f => f.kind)); return ks.size === 1 ? h('span', { class: 'kchip ' + fs[0].kind }, KIND_NAME[fs[0].kind]) : h('span', { class: 'kchip mixed' }, 'Манга и комиксы'); },
        group: S.groupBy !== 'series' ? null : f => { const i = idxOf(f), it = i != null ? S.items[i] : null, dir = nrm(f.rel).split('/').slice(0, -1).join('/');
          if (it) { const g = serIndex().get(serKey(it)); return { key: serKey(it), title: g ? g.title : serTitle(it), kind: g ? g.kind : f.kind, sub: subDir(it.rel), tip: it.rel }; }
          const sd = serDir(dir); return { key: `r:${f.kind}|${sd.toLowerCase()}`, title: leafOf(sd) || leafOf(dir) || 'Без папки', kind: f.kind, sub: subDir(dir), tip: dir }; },
        groupTags: g => h('span', { class: 'kchip ' + g.kind }, KIND_NAME[g.kind]),
        // щелчок - тот же том выбран в «Скачанном» (оценки справа), двойной - как будет на читалке
        cur: S.readyCur, onPick: f => { S.readyCur = f.path; const i = idxOf(f); if (i != null) select(i); else render(); },
        onOpen: f => { const i = idxOf(f); if (i != null) openPreview(i); else toast('Исходного тома на компьютере нет - показать нечего.'); } })));
  }
  const q = (S.q || '').trim().toLowerCase();
  const inSc = new Set(inScopeIdx());
  const all = seriesList().map(g => Object.assign({}, g, { idx: g.idx.filter(i => inSc.has(i)) })).filter(g => g.idx.length);
  const cnt = f => all.filter(f).length;
  const unsaved = g => g.idx.some(i => !isSaved(i));
  const conn0 = !!C.work().connected, onAll = g => conn0 && g.idx.every(i => (readyOf(i) || {}).onReader === 'same'), qAny = g => g.idx.some(i => isQueued(readyOf(i)));
  const FK = { all: () => true, manga: g => g.kind === 'manga', comics: g => g.kind === 'comics', wait: unsaved,
    ready: g => !unsaved(g) && !onAll(g) && !qAny(g), queue: g => !unsaved(g) && qAny(g) && !onAll(g), reader: onAll };
  if (!FK[S.kfilter]) S.kfilter = 'all';
  const filters = [['all', `Все ${all.length}`], ['manga', `Манга ${cnt(FK.manga)}`], ['comics', `Комиксы ${cnt(FK.comics)}`],
    ['wait', `Требуют сжатия ${cnt(unsaved)}`], ['ready', `Готовы ${cnt(FK.ready)}`], ['queue', `В очереди ${cnt(FK.queue)}`], ['reader', `На читалке ${cnt(FK.reader)}`]]
    .filter(f => f && (f[0] === 'all' || f[0] === S.kfilter || cnt(FK[f[0]])));
  const shown = all.filter(FK[S.kfilter]).map(g => {
    if (!q) return g;
    if (`${g.title} ${g.rel}`.toLowerCase().includes(q)) return g;
    const idx = g.idx.filter(i => `${S.items[i].newName} ${S.items[i].name}`.toLowerCase().includes(q));
    return idx.length ? Object.assign({}, g, { idx, hit: true }) : null;
  }).filter(Boolean);
  const vols = shown.flatMap(g => g.idx);
  const sel = S.srcSel = S.srcSel || new Set(), multi = sel.size > 0;
  const picked = inScopeIdx().filter(i => sel.has(i));
  const conn = !!C.work().connected;
  const volRow = (i, deep) => { const it = S.items[i], st = S.status[i], est = S.perItem[i];
    const state = stateChip2({ broken: it.error && !st ? it.error : null, saving: st && !st.done, err: st && st.done && !st.ok ? st.text : null, savedNow: st && st.done && st.ok,
      note: st && st.done && st.ok ? (st.out ? `теперь ${size(st.out)}` : st.text) : '', ready: readyOf(i), queued: isQueued(readyOf(i)), connected: conn },
      est != null ? `станет ≈ ${size(est)} вместо ${size(it.size)}` : null, { need: 'Требует сжатия' });
    return rowEl({ multi, checked: sel.has(i), picked: S.picked && i === S.sel && !S.selDir, cls: 'vol' + (deep === true ? ' deep' : deep === 'tree' ? ' in-tree' : ''), tip: it.rel ? `${it.rel}/${it.name}` : it.name,
      cover: volCover(i), title: it.newName,
      sub: [it.newName !== it.name ? `было: ${it.name}` : null, est != null ? `${size(it.size)} → ≈ ${size(est)}${S.stale ? ' (по прежним настройкам)' : ''}` : size(it.size)].filter(Boolean).join(' · '),
      tags: [h('span', { class: 'chip mute' }, it.kind), state],
      menu: [{ label: 'Как будет на читалке', onClick: () => openPreview(i) }, { label: 'Сравнить режимы', onClick: () => openCompare(i) },
        { label: 'Показать в папке', hint: 'ваш файл в проводнике', onClick: () => openPath(`${rootOf(it)}/${it.rel ? it.rel + '/' : ''}${it.name}`.replace(/\//g, '\\')).catch(e => toast(String(e))) },
        { label: 'Подготовить только этот', hint: 'сжать заново, даже если уже готов', onClick: () => run('copies', { list: [i] }) }],
      onToggle: () => { sel.has(i) ? sel.delete(i) : sel.add(i); render(); }, onClick: () => select(i), onOpen: () => openPreview(i) }); };
  const serRow = g => { const open = S.open.has(g.key) || !!g.hit, n = g.idx.length, ss = serState(g);
    const est = g.idx.every(i => S.perItem[i] != null) ? g.idx.reduce((a, i) => a + S.perItem[i], 0) : null;
    const allSel = g.idx.every(i => sel.has(i)), other = g.kind === 'manga' ? 'comics' : 'manga';
    return rowEl({ multi, checked: allSel, picked: S.picked && !!S.items[S.sel] && serKey(S.items[S.sel]) === g.key, cls: 'series' + (open ? ' open' : ''), tip: g.rel || g.title,
      cover: twisty(g.key, open), title: g.title,
      sub: [g.subs.size > 1 ? `${g.subs.size} ${plural(g.subs.size, 'папка', 'папки', 'папок')} · ${n} ${plural(n, 'файл', 'файла', 'файлов')}` : `${n} ${plural(n, 'том', 'тома', 'томов')}`, est != null ? `${size(g.size)} → ≈ ${size(est)}` : size(g.size), g.rel && g.rel.split('/').pop() !== g.title ? g.rel : null].filter(Boolean).join(' · '),
      tags: [h('span', { class: 'kchip ' + g.kind }, KIND_NAME[g.kind]), ss.prog, ss.st],
      menu: [{ label: `Это ${other === 'manga' ? 'манга' : 'комикс'}`, hint: `готовое уйдёт в ${C.work().readerDirs[other]}`, onClick: () => setKind(g, other) },
        { label: 'Подготовить серию', hint: `${n} ${plural(n, 'том', 'тома', 'томов')}: сжать в библиотеке`, onClick: () => run('copies', { list: g.idx }) },
        { label: 'В очередь на читалку', hint: 'подготовить и добавить в очередь', onClick: () => sendSel(g.idx) },
        { label: 'Как будет на читалке', onClick: () => openPreview(g.idx[0]) },
        { label: 'Показать в папке', onClick: () => openPath(`${g.root}/${g.rel}`.replace(/\//g, '\\')).catch(e => toast(String(e))) }],
      onToggle: () => { if (allSel) g.idx.forEach(i => sel.delete(i)); else g.idx.forEach(i => sel.add(i)); render(); },
      onClick: () => selectSeries(g), onOpen: () => { open ? S.open.delete(g.key) : S.open.add(g.key); render(); } }); };
  // папки томов внутри серии (Том 1, Том 2…) - свой уровень, если их больше одной
  const subRows = g => {
    const m = new Map(); g.idx.forEach(i => { const sd = subDir(S.items[i].rel); (m.get(sd) || m.set(sd, []).get(sd)).push(i); });
    if (m.size < 2) return g.idx.map(volRow);
    return [...m].flatMap(([sd, idx]) => { const k = `${g.key}#${sd}`, open = S.open.has(k) || !!g.hit, ss = serState({ idx }), allSel = idx.every(i => sel.has(i));
      const bytes = idx.reduce((a, i) => a + (S.items[i].size || 0), 0);
      return [rowEl({ multi, checked: allSel, cls: 'series sub' + (open ? ' open' : ''), tip: `${g.rel}/${sd}`,
        cover: twisty(k, open), title: sd || 'в папке серии', sub: `${idx.length} ${plural(idx.length, 'файл', 'файла', 'файлов')} · ${size(bytes)}`,
        tags: [ss.prog, ss.st],
        menu: [{ label: 'Подготовить эту папку', hint: `${idx.length}: сжать в библиотеке`, onClick: () => run('copies', { list: idx }) },
          { label: 'В очередь на читалку', onClick: () => sendSel(idx) },
          { label: 'Показать в папке', onClick: () => openPath(`${g.root}/${g.rel ? g.rel + '/' : ''}${sd}`.replace(/\//g, '\\')).catch(e => toast(String(e))) }],
        onToggle: () => { if (allSel) idx.forEach(i => sel.delete(i)); else idx.forEach(i => sel.add(i)); render(); },
        onClick: () => { open ? S.open.delete(k) : S.open.add(k); render(); }, onOpen: () => { open ? S.open.delete(k) : S.open.add(k); render(); } }),
        ...(open ? idx.map(i => volRow(i, true)) : [])]; });
  };
  // статус тома для отборов «по папкам»
  const VK = { ready: i => isSaved(i) && !isQueued(readyOf(i)) && !(conn && (readyOf(i) || {}).onReader === 'same'), queue: i => isSaved(i) && isQueued(readyOf(i)),
    reader: i => conn && (readyOf(i) || {}).onReader === 'same' };
  const RL = listLimit(S, 'src', [S.groupBy, S.kfilter, S.q, S.scope].join('|')), lim = RL.n;
  // по папкам: папки и подпапки как на диске, внутри - тома (манга и комиксы вместе)
  const dirs = S.groupBy !== 'series';
  const vis = dirs ? [...inSc].filter(i => { const it = S.items[i], k = kindOf(it);
    if (S.kfilter === 'manga' && k !== 'manga') return false;
    if (S.kfilter === 'comics' && k !== 'comics') return false;
    if (S.kfilter === 'wait' && isSaved(i)) return false;
    if (VK[S.kfilter] && !VK[S.kfilter](i)) return false;
    return !q || `${it.newName} ${it.name} ${rootOf(it) === S.root ? '' : leafOf(rootOf(it))} ${it.rel}`.toLowerCase().includes(q); }).sort((a, b) => a - b) : null;
  const dirFilters = dirs ? (() => { const n = f => [...inSc].filter(f).length;
    const m = n(i => kindOf(S.items[i]) === 'manga'), c = n(i => kindOf(S.items[i]) === 'comics'), w = n(i => !isSaved(i));
    // 1.19.43: отборы по статусу - как в «Книгах»
    const r = n(VK.ready), qn = n(VK.queue), on = n(VK.reader);
    return [['all', `Все ${inSc.size}`], m && c ? ['manga', `Манга ${m}`] : null, m && c ? ['comics', `Комиксы ${c}`] : null, w ? ['wait', `Требуют сжатия ${w}`] : null,
      r ? ['ready', `Готовы ${r}`] : null, qn ? ['queue', `В очереди ${qn}`] : null, on ? ['reader', `На читалке ${on}`] : null]
      .filter(f => f && (f[0] === 'all' || f[1] || f[0] === S.kfilter)); })() : null;
  const top = dirs ? buildTree(vis.map(i => ({ data: i, path: treePath(S.items[i]) }))) : null;
  const shut = S.shut = S.shut || new Set();
  const dirOpen = (k, depth) => !!q || S.open.has(k.key) || (depth === 0 && top.kids.size <= 2 && !shut.has(k.key));
  const flipDir = (k, depth) => { if (dirOpen(k, depth)) { S.open.delete(k.key); shut.add(k.key); } else { S.open.add(k.key); shut.delete(k.key); } render(); };
  const dirOf = k => { const it = S.items[k.all[0]], parts = multiRoot() ? k.parts.slice(1) : k.parts; return { root: rootOf(it), rel: parts.join('/') }; };
  if (dirs && S.selDir) { const find = (n, key) => { if (n.key === key) return n; for (const c of n.kids.values()) { const r = find(c, key); if (r) return r; } return null; };
    S.selDirNode = find(top, S.selDir); if (S.selDirNode) S.selDirNode = Object.assign({}, S.selDirNode, dirOf(S.selDirNode)); }
  const dirRow = (k, depth, open) => { const idx = k.all, ss = serState({ idx }), allSel = idx.every(i => sel.has(i)), nd = k.kids.size;
    const ks = new Set(idx.map(i => kindOf(S.items[i]))), kind = ks.size === 1 ? [...ks][0] : null, other = kind === 'manga' ? 'comics' : 'manga';
    const bytes = idx.reduce((a, i) => a + (S.items[i].size || 0), 0), est = idx.every(i => S.perItem[i] != null) ? idx.reduce((a, i) => a + S.perItem[i], 0) : null;
    const p = dirOf(k);
    return rowEl({ multi, checked: allSel, picked: S.selDir === k.key, cls: 'series folder' + (open ? ' open' : ''), tip: `${p.root}${p.rel ? '\\' + p.rel.replace(/\//g, '\\') : ''}`,
      cover: treeTwisty(open, () => flipDir(k, depth)), title: k.name,
      sub: [nd ? `${nd} ${plural(nd, 'папка', 'папки', 'папок')}` : null, `${idx.length} ${plural(idx.length, 'файл', 'файла', 'файлов')}`, est != null ? `${size(bytes)} → ≈ ${size(est)}` : size(bytes)].filter(Boolean).join(' · '),
      tags: [kind ? h('span', { class: 'kchip ' + kind }, KIND_NAME[kind]) : h('span', { class: 'kchip mixed' }, 'Манга и комиксы'), ss.prog, ss.st],
      menu: [kind ? { label: `Это ${other === 'manga' ? 'манга' : 'комиксы'}`, hint: `вся папка; готовое уйдёт в ${C.work().readerDirs[other]}`, onClick: () => setKinds(seriesOf(idx), other, `Папка «${k.name}»`) }
          : { label: 'Всё здесь - манга', onClick: () => setKinds(seriesOf(idx), 'manga', `Папка «${k.name}»`) },
        kind ? null : { label: 'Всё здесь - комиксы', onClick: () => setKinds(seriesOf(idx), 'comics', `Папка «${k.name}»`) },
        { label: 'Подготовить папку', hint: `${idx.length}: сжать в библиотеке`, onClick: () => run('copies', { list: idx }) },
        { label: 'В очередь на читалку', hint: 'подготовить и добавить в очередь', onClick: () => sendSel(idx) },
        { label: 'Показать в папке', onClick: () => openPath(`${p.root}/${p.rel}`.replace(/\//g, '\\')).catch(e => toast(String(e))) }].filter(Boolean),
      onToggle: () => { if (allSel) idx.forEach(i => sel.delete(i)); else idx.forEach(i => sel.add(i)); render(); },
      // папка выбрана - «Насколько сжимать» считает по её первому тому, а не по прежнему выбранному (1.19.43)
      onClick: () => { S.selDir = k.key; S.picked = true; if (k.all.length && !k.all.includes(S.sel)) { S.sel = k.all[0]; S.modeEst = null; render(); modeEstimates(); } else render(); }, onOpen: () => flipDir(k, depth) }); };
  // «Списком»: все тома подряд по названию, без папок
  const flatList = () => { if (!vis.length) return null; const l = [...vis].sort((a, b) => S.items[a].newName.localeCompare(S.items[b].newName, 'ru', { numeric: true }));
    return [...l.slice(0, lim).map(i => volRow(i, false)), l.length > lim ? moreRows(() => { RL.n += LIST_STEP * 2; render(); }) : null]; };
  const treeList = () => { if (S.groupBy === 'list') return flatList(); if (!vis.length) return null; const rows = treeRows(top, { isOpen: dirOpen, folderRow: dirRow, leafRow: i => volRow(i, 'tree'), limit: lim });
    return [...rows, rows.cut ? moreRows(() => { RL.n += LIST_STEP * 2; render(); }) : null]; };
  const treeEmpty = () => vis.length ? null
    : q ? mzEmpty('ask', `По «${(S.q || '').trim()}» ничего нет`, 'Поиск идёт по названиям томов и папок.', [h('button', { class: 'btn quiet', onclick: () => { S.q = ''; render(); } }, 'Очистить поиск')])
      : mzEmpty('ask', 'Под этот отбор томов нет', null, [h('button', { class: 'btn', onclick: () => { S.kfilter = 'all'; render(); } }, 'Показать все')]);
  const groupSeg = h('div', { class: 'seg group-by', role: 'group', 'aria-label': 'Как показывать' },
    [['dirs', 'По папкам'], ['series', 'По сериям'], ['list', 'Списком']].map(([id, label]) => h('button', { 'aria-pressed': (['series', 'list'].includes(S.groupBy) ? S.groupBy : 'dirs') === id,
      onclick: () => { if (S.groupBy !== id) { S.groupBy = id; S.selDir = null; save(); render(); } } }, label)));
  return h('section', { class: 'panel list-panel' },
    listTools({ key: 'csrc', filters: dirs ? dirFilters : filters, value: S.kfilter, onFilter: id => { S.kfilter = id; render(); }, extra: groupSeg,
      q: S.q || '', onQ: v => { S.q = v; render(); }, all: { keys: () => dirs ? vis : vols, sel, onChange: render } }),
    // в папке только один вид - подсказать, что вторую папку можно добавить в тот же список
    !picked.length && !S.scope && !(S.extra || []).length && !S.hideOneKind && all.length && (cnt(FK.manga) === 0 || cnt(FK.comics) === 0)
      ? h('div', { class: 'fresh-bar one-kind' }, h('span', { html: icon('folder') }),
        h('div', {}, h('b', {}, cnt(FK.manga) ? 'Здесь только манга' : 'Здесь только комиксы'),
          h('small', {}, `${cnt(FK.manga) ? 'Комиксы' : 'Манга'} лежат в другой папке? Добавьте её - будет один общий список.`)),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn quiet', onclick: () => { S.hideOneKind = true; render(); } }, 'Не надо'),
        h('button', { class: 'btn', disabled: !!S.busy, onclick: addExtra }, h('span', { html: icon('plus') }), 'Добавить папку')) : null,
    picked.length ? selBar({ count: picked.length, bytes: picked.reduce((a, i) => a + (S.items[i].size || 0), 0), onClear: () => { sel.clear(); render(); },
      actions: [h('button', { class: 'btn quiet', disabled: !!S.busy, title: 'Подготовить только выбранные (даже если уже готовы): тома сожмутся прямо в библиотеке в «Готовое»', onclick: () => run('copies', { list: picked }) }, h('span', { html: icon('wand') }), `Подготовить (${picked.length})`)] }) : null,
    h('div', { class: 'blist ready-list', role: 'listbox', 'aria-label': dirs ? 'Папки и тома' : 'Серии' }, dirs ? (treeList() || treeEmpty()) : shown.length
      ? shown.slice(0, lim).flatMap(g => [serRow(g), ...(S.open.has(g.key) || g.hit ? subRows(g) : [])])
      : q ? mzEmpty('ask', `По «${(S.q || '').trim()}» ничего нет`, 'Поиск идёт по названию серии, папке и именам томов.', [h('button', { class: 'btn quiet', onclick: () => { S.q = ''; render(); } }, 'Очистить поиск')])
        : mzEmpty('ask', 'Под этот отбор серий нет', null, [h('button', { class: 'btn', onclick: () => { S.kfilter = 'all'; render(); } }, 'Показать все')]),
      !dirs && shown.length > lim ? moreRows(() => { RL.n += LIST_STEP * 2; render(); }) : null));
}
/** 1.19.43: путь серии - Компьютер › Готово › В очереди › На читалке (сколько томов где) */
function pathOf(n, ss) {
  const conn = !!C.work().connected, at = ss.saved < n ? 0 : conn && ss.onR === n ? 3 : ss.qd ? 2 : 1;
  const part = k => k === n ? 'все' : `${k} из ${n}`;
  const steps = [['Компьютер', `${n}`], ['Готово', ss.saved ? part(ss.saved) : 'нет'], ['В очереди', ss.qd ? part(ss.qd) : 'нет'], ['На читалке', conn ? (ss.onR ? part(ss.onR) : 'нет') : 'не подключена']];
  return h('div', { class: 'pathline', 'aria-label': `Где сейчас: ${steps[at][0]}` }, steps.flatMap(([t, v], i) => [
    h('span', { class: i === at ? 'on' : i < at ? 'done' : '', title: `${t}: ${v}` }, t), i < 3 ? h('span', { html: icon('right'), 'aria-hidden': 'true' }) : null]).filter(Boolean));
}
/** одна главная кнопка - по тому, где тома сейчас */
function mainBtns(idx, todo, ss, n) {
  const b = !!S.busy, w = k => `${k} ${plural(k, 'том', 'тома', 'томов')}`;
  if (todo.length) return h('div', { class: 'insp-main' },
    h('button', { class: 'btn primary', disabled: b, onclick: () => run('copies', { list: todo }) }, h('span', { html: icon('wand') }), `Подготовить ${w(todo.length)}`));
  if (C.work().connected && ss.onR === n) return h('div', { class: 'insp-main' }, h('p', { class: 'hint', style: { margin: 0 } }, 'Все тома уже на читалке. Поменяли настройки - «Подготовить заново» в меню строки.'));
  if (ss.qd === n) return h('div', { class: 'insp-main' }, h('button', { class: 'btn', onclick: () => C.show('uploads') }, h('span', { html: icon('apply') }), 'Открыть «На читалку»'));
  return h('div', { class: 'insp-main' },
    h('p', { class: 'hint', style: { margin: 0 } }, 'Подготовлено. На читалку уйдёт по кнопке «В очередь на читалку» справа внизу.'),
    h('div', { class: 'row' }, h('button', { class: 'btn quiet', disabled: b, onclick: () => run('copies', { list: idx }) }, h('span', { html: icon('refresh') }), 'Подготовить заново')));
}
/** справа сверху: выбранная серия - манга или комикс, куда ляжет, быстрые действия */
/* обложки томов: первая страница, грузится, когда строка видна (по 2 сразу), и вставляется на место значка без перерисовки */
const COV = new Map(); let covQ = [], covN = 0;
const covKey = i => { const it = S.items[i]; return it ? `${S.root}|${it.rel || ''}|${it.name}` : ''; };
const covIO = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { covIO.unobserve(e.target); covAsk(+e.target.dataset.cv); } }, { rootMargin: '200px' }) : null;
function covAsk(i) { const k = covKey(i); if (!k || COV.has(k)) return; COV.set(k, null); covQ.push(i); covPump(); }
function covPump() {
  while (covN < 2 && covQ.length) { const i = covQ.shift(), k = covKey(i); covN++;
    call('comics_cover', { index: i }).then(u => { COV.set(k, u || ''); covPatch(i, u); }, () => COV.set(k, ''))
      .finally(() => { covN--; covPump(); }); }
}
function covPatch(i, url) { if (!url || !root) return;
  for (const el of root.querySelectorAll(`[data-cv="${i}"]`)) { el.removeAttribute('data-cv'); el.textContent = ''; el.classList.add('has'); el.append(h('img', { src: url, alt: '', decoding: 'async' })); } }
/** обложка тома: готовая - картинкой, иначе значок, а обложка подгрузится, когда её станет видно */
function volCover(i, cls = 'ic') {
  const url = COV.get(covKey(i));
  if (url) return h('span', { class: cls + ' cv has' }, h('img', { src: url, alt: '', decoding: 'async' }));
  const el = h('span', { class: cls + ' cv', html: icon('comics'), 'data-cv': String(i) });
  if (url == null && covIO) requestAnimationFrame(() => el.isConnected && el.dataset.cv && covIO.observe(el));
  return el;
}
/** ничего не выбрано - сводка по папке (как у книг): сколько томов где и одна кнопка для того, что требует сжатия */
function sumCard() {
  const idx = inScopeIdx(), n = idx.length, conn = !!C.work().connected, by = { need: 0, ready: 0, queue: 0, reader: 0, broken: 0 };
  if (!n) return null;
  for (const i of idx) { const it = S.items[i], r = readyOf(i);
    const k = it.error ? 'broken' : !isSaved(i) ? 'need' : isQueued(r) ? 'queue' : conn && r && r.onReader === 'same' ? 'reader' : 'ready'; by[k]++; }
  const COL = { need: 'var(--warn)', ready: 'var(--olive)', queue: 'var(--line-strong)', reader: 'var(--ok)', broken: 'var(--err)' };
  const NAME = { need: 'Требуют сжатия', ready: 'Готовы к передаче', queue: 'В очереди', reader: 'На читалке', broken: 'Не открываются' };
  const FIL = { need: 'wait', ready: 'ready', queue: 'queue', reader: 'reader' };
  const keys = Object.keys(NAME).filter(k => by[k]), todo = idx.filter(i => !S.items[i].error && !isSaved(i));
  return h('section', { class: 'panel sum-card' }, h('div', { class: 'insp-sum' },
    h('div', {}, h('div', { class: 'big' }, `${n} ${plural(n, 'том', 'тома', 'томов')}`), h('small', { class: 'hint' }, S.scope ? `в подпапке «${S.scope.split('/').pop()}»` : 'в библиотеке')),
    h('div', { class: 'sbar', 'aria-hidden': 'true' }, keys.map(k => h('i', { style: { width: `${100 * by[k] / n}%`, background: COL[k] } }))),
    h('div', { class: 'legend' }, keys.map(k => h('button', { type: 'button', title: FIL[k] ? 'Показать только их' : null, disabled: !FIL[k],
      onclick: () => { if (FIL[k]) { S.kfilter = FIL[k]; render(); } } }, h('i', { style: { background: COL[k] } }), NAME[k], h('b', {}, String(by[k]))))),
    todo.length ? h('button', { class: 'btn', disabled: !!S.busy, onclick: () => run('copies', { list: todo }) }, h('span', { html: icon('wand') }), `Подготовить всё, что требует сжатия (${todo.length})`) : null,
    h('p', { class: 'hint', style: { margin: 0 } }, 'Выберите серию или папку - здесь появится, манга это или комикс, куда ляжет готовое и где тома сейчас.')));
}
function serCard() {
  if (S.selDir && S.groupBy !== 'series' && S.view === 'src' && S.selDirNode) return dirCard(S.selDirNode);
  if (!S.picked && S.view === 'src') return sumCard();
  const it = S.items[S.sel]; if (!it) return null;
  const g = seriesList().find(x => x.key === serKey(it)); if (!g) return null;
  const d = C.work(), n = g.idx.length, ss = serState(g), k = g.kind;
  const rel = g.rel ? '\\' + g.rel.replace(/\//g, '\\') : '';
  const todo = g.idx.filter(i => !isSaved(i));
  return h('section', { class: 'panel ser-card' },
    // обложка серии - первая страница первого тома
    h('div', { class: 'ser-head' }, volCover(g.idx[0], 'ser-cov'), h('div', {}, h('h2', {}, g.title),
      h('p', { class: 'sub' }, `${n} ${plural(n, 'том', 'тома', 'томов')} · ${size(g.size)}`))),
    h('div', { class: 'krow' }, h('span', {}, 'Это'), lock(h('div', { class: 'seg', role: 'group', 'aria-label': 'Манга или комикс' }, KINDS.map(x =>
      h('button', { 'aria-pressed': k === x, title: `Готовое - в папку ${d.readerDirs[x]} на читалке`, onclick: () => { if (k !== x) setKind(g, x); } }, x === 'manga' ? 'Манга' : 'Комикс'))), !!S.busy)),
    pathOf(n, ss),
    mainBtns(g.idx, todo, ss, n));
}
/** справа сверху: выбранная папка - что внутри, манга или комикс (сразу для всей папки), куда ляжет */
function dirCard(k) {
  const d = C.work(), idx = k.all, n = idx.length, ss = serState({ idx });
  const ks = new Set(idx.map(i => kindOf(S.items[i]))), kind = ks.size === 1 ? [...ks][0] : null, nd = k.kids.size;
  const rel = k.rel ? '\\' + k.rel.replace(/\//g, '\\') : '';
  const todo = idx.filter(i => !isSaved(i)), bytes = idx.reduce((a, i) => a + (S.items[i].size || 0), 0);
  return h('section', { class: 'panel ser-card' },
    h('h2', {}, k.name),
    h('p', { class: 'sub' }, [nd ? `${nd} ${plural(nd, 'папка', 'папки', 'папок')}` : null, `${n} ${plural(n, 'файл', 'файла', 'файлов')}`, size(bytes)].filter(Boolean).join(' · ')),
    h('div', { class: 'krow' }, h('span', {}, kind ? 'Это' : 'Внутри и то и другое. Сделать всё'), lock(h('div', { class: 'seg', role: 'group', 'aria-label': 'Манга или комикс' }, KINDS.map(x =>
      h('button', { 'aria-pressed': kind === x, title: `Вся папка - готовое в ${d.readerDirs[x]} на читалке`, onclick: () => { if (kind !== x) setKinds(seriesOf(idx), x, `Папка «${k.name}»`); } }, x === 'manga' ? 'Манга' : 'Комиксы'))), !!S.busy)),
    pathOf(n, ss),
    mainBtns(idx, todo, ss, n));
}
/** выбранные тома → сохранить и сразу в очередь на читалку (каждый - в Manga или Comics) */
async function sendSel(list) {
  const todo = list.filter(i => !isSaved(i));
  if (todo.length) await run('copies', { list: todo });
  await refreshReady();
  const want = new Set(list.map(i => `${kindOf(S.items[i])}|${relOf(S.items[i])}`));
  const files = S.ready.filter(f => want.has(`${f.kind}|${nrm(f.rel).toLowerCase()}`));
  if (!files.length) return;
  const dirOf2 = r => nrm(r).split('/').slice(0, -1).join('/');
  await Queue.addAndGo(C, files.map(f => ({ src: f.path, dst: [C.work().readerDirs[f.kind], dirOf2(f.rel)].filter(Boolean).join('/'), kind: f.kind, label: nrm(f.rel).split('/').pop() })));
}

/** «Папка с готовым»: у манги и комиксов - своя */
const outMenu = () => menuButton('Папка библиотеки', KINDS.map(k => ({ label: k === 'manga' ? 'Манга' : 'Комиксы', hint: folders(k).out_dir, onClick: () => openPath(folders(k).out_dir).catch(() => toast('Папки ещё нет - она появится при первом сохранении.')) })), { cls: 'quiet', icon: 'folder', up: true });
// 1.20: одна кнопка справа внизу: отмеченные тома - или все подготовленные, которых нет на читалке и в очереди
function queuePlan() {
  const sel = S.srcSel && S.srcSel.size ? inScopeIdx().filter(i => S.srcSel.has(i) && !S.items[i].error) : null;
  if (sel && sel.length) return { sel, n: sel.length, bytes: sel.reduce((a, i) => a + (S.items[i].size || 0), 0) };
  const files = S.ready.filter(f => f.onReader !== 'same' && !isQueued(f) && !stale(f) && (!S.scope || inScope(String(f.rel).replace(/\\/g, '/').split('/').slice(0, -1).join('/'), S.scope)));
  return { sel: null, files, n: files.length, bytes: files.reduce((a, f) => a + (f.size || 0), 0) };
}
async function queueSend(q) {
  if (q.sel) { await sendSel(q.sel); if (S.srcSel) S.srcSel.clear(); render(); return; }
  const dirOf2 = r => nrm(r).split('/').slice(0, -1).join('/');
  await Queue.add(C, q.files.map(f => ({ src: f.path, dst: [C.work().readerDirs[f.kind], dirOf2(f.rel)].filter(Boolean).join('/'), kind: f.kind, label: nrm(f.rel).split('/').pop() })), { quiet: true });
}
const sendBtn = () => queueButton(C, { word: ['том', 'тома', 'томов'], plan: queuePlan, send: queueSend });
function actions() {
  const est = S.estimating && !S.busy;
  if (est) return h('div', { class: 'actions' },
    h('div', { class: 'where' }, outMenu()),
    h('div', { class: 'run-prog' }, h('small', {}, `пересчёт: ${S.est ? S.est.done : 0} из ${S.items.length}`),
      h('div', { class: 'progress' }, h('i', { style: { width: `${100 * (S.est ? S.est.done : 0) / Math.max(1, S.items.length)}%` } }))),
    h('button', { class: 'btn', title: 'Прервать оценку - её можно запустить снова кнопкой «Пересчитать»', onclick: () => call('job_cancel', { id: 'estimate' }) }, 'Остановить'),
    sendBtn());
  // главная кнопка - одна: пока есть несохранённые тома - «Сохранить в папку», потом - «На читалку»
  const saveFirst = !S.items.length || S.items.some((it, i) => !it.error && !isSaved(i));
  return h('div', { class: 'actions' },
    h('div', { class: 'where' }, outMenu()),
    // редкие действия - в меню, на виду только главное
    lock(menuButton('Ещё', [
      { label: 'Только переименовать', hint: 'файлы не пересобираются', onClick: () => run('rename') },
    ], { up: true }), !!S.busy),
    h('button', { class: 'btn', disabled: !!S.busy, onclick: () => run('copies'), title: S.scope ? `Только тома из подпапки ${S.scope}` : null }, h('span', { html: icon('wand') }), S.scope ? `Подготовить «${S.scope.split('/').pop()}»` : 'Подготовить'),
    lock(sendBtn(), !!S.busy));
}

const shortName = it => it ? (it.newName.length > 44 ? it.newName.slice(0, 43) + '…' : it.newName) : '';

/* ================= действия */
async function scan(path, quiet) {
  if (lc(path) !== lc(S.root)) S.extra = (S.extra || []).filter(x => lc(x) !== lc(path));
  S.root = path; S.busy = 'scan'; S.est = null; S.perItem = {}; S.status = {}; S.modeEst = null; render();
  try {
    // готовое манги и комиксов может лежать внутри выбранной папки - его не сканировать
    const r = await call('comics_scan', { args: { path, recurse: S.recurse, rename: S.rename, template: S.template, folders: folders('manga'), skip: [], by_dir: S.tplByDir || {}, extra: S.extra || [] } });
    S.items = r.items; S.total = r.total; S.sel = 0; S.picked = false; S.perItem = {}; S.stale = false; S.staleModes = false; S.modeEst = null; S.done = new Set(); save(); C.remember('comics', path);
  } catch (e) { if (!quiet) toast(String(e)); S.items = [] }
  S.busy = false; S.scanned = true; render();
  refreshReady();
  if (S.items.length) { modeEstimates(); estimateAll(); }
}
async function names() { const r = await call('comics_names', { template: S.template, rename: S.rename, by_dir: S.tplByDir || {} }); S.items = r.items; save(); render(); }
/* ---------- шаблоны названий (как в «Мастерской»): готовые + до 4 своих, пример на своём файле */
const TPL_MAP = { series: 'Серия', vol: 'Том', ch: 'Глава', title: 'Название', n: '№ по порядку', folder: 'Папка', name: 'Исходное имя', orig: 'Исходное имя' };
function tplHuman(t) {
  if (!t) return 'навести порядок в исходном';
  return [...new Set([...t.matchAll(/\{(\w+)(?::\d+)?\}/g)].map(m => TPL_MAP[m[1]] || m[1]))].join(' · ');
}
async function templateDialog() {
  const presets = C.info.templates.map(([t]) => t);
  // у подпапки - свой шаблон или «как у всей папки»
  const INH = '\u0000inherit', target = S.scope;
  let sel = target ? ((S.tplByDir || {})[target] ?? INH) : S.template, mine = (S.myTemplates || []).filter(t => t && !presets.includes(t)).slice(0, 4);
  if (sel && sel !== INH && !presets.includes(sel) && !mine.includes(sel)) mine = [sel, ...mine].slice(0, 4);
  const sample = async list => { try { return await call('comics_name_samples', { templates: list.map(t => t === INH ? S.template : t), dir: target || null }); } catch (e) { return null; } };
  const list = h('div', { class: 'tpl-list', role: 'radiogroup', 'aria-label': 'Шаблон' });
  const was = h('p', { class: 'hint', style: { margin: 0 } });
  const draw = async () => {
    const all = [...(target ? [{ t: INH, mine: false }] : []), ...presets.map(t => ({ t, mine: false })), ...mine.map(t => ({ t, mine: true }))];
    const smp = await sample(all.map(x => x.t));
    fill(was, smp ? ['было: ', h('b', {}, smp.orig)] : 'Пример появится, когда в папке будут тома.');
    fill(list, all.map((x, i) => h('div', { class: 'tpl-row' },
      h('button', { type: 'button', class: 'tpl', role: 'radio', 'aria-checked': x.t === sel, onclick: () => { sel = x.t; draw(); } },
        h('b', {}, smp ? smp.names[i] : '-'),
        h('small', {}, x.t === INH ? `как у всей папки: ${S.template ? tplHuman(S.template) : 'без шаблона'}` : x.t ? h('span', { title: x.t }, tplHuman(x.t)) : 'как в файле, только аккуратнее')),
      x.mine ? h('button', { type: 'button', class: 'icon-btn', title: 'Убрать шаблон', 'aria-label': 'Убрать шаблон', html: icon('close'),
        onclick: () => { mine = mine.filter(m => m !== x.t); if (sel === x.t) sel = ''; draw(); } }) : null)));
  };
  const inp = h('input', { class: 'input mono', placeholder: '{series} - {ch:3}', 'aria-label': 'Свой шаблон' });
  const newSmp = h('small', { class: 'hint', 'aria-live': 'polite' });
  const addBtn = h('button', { type: 'button', class: 'btn', onclick: () => add() }, 'Добавить');
  // 20.9: поля - кнопками: щелчок вставляет поле туда, где стоит курсор
  const putField = f => { const a = inp.selectionStart ?? inp.value.length, b = inp.selectionEnd ?? a;
    inp.value = inp.value.slice(0, a) + f + inp.value.slice(b); inp.focus(); inp.setSelectionRange(a + f.length, a + f.length); inp.dispatchEvent(new Event('input')); };
  const chips = h('div', { class: 'tpl-fields', role: 'group', 'aria-label': 'Вставить поле' },
    [['{series}', 'серия'], ['{vol}', 'том'], ['{ch:3}', 'глава'], ['{title}', 'название главы'], ['{n}', 'номер по порядку'], ['{folder}', 'папка']]
      .map(([f, t]) => h('button', { type: 'button', class: 'chip tpl-f', title: `Вставить ${f}`, onclick: () => putField(f) }, t)));
  const tplBox = h('div', { class: 'field' }, h('span', {}, 'Свой вариант'), chips, h('div', { class: 'row' }, inp, addBtn), newSmp);
  let tT = 0;
  // «защита от дураков»: ошибка в шаблоне видна сразу, с подсказкой, что исправить; «Добавить» до исправления не нажать
  const check = () => { const t = inp.value.trim(), bad = templateProblem(t);
    tplBox.classList.toggle('invalid', !!bad); inp.setAttribute('aria-invalid', bad ? 'true' : 'false'); addBtn.disabled = !!bad;
    if (bad) { clearTimeout(tT); newSmp.innerHTML = icon('alert'); newSmp.append(bad); }
    return bad; };
  inp.addEventListener('input', () => { clearTimeout(tT); if (check()) return; tT = setTimeout(async () => { const t = inp.value.trim(); const r = t ? await sample([t]) : null; if (!check()) fill(newSmp, r ? `станет: ${r.names[0]}` : ''); }, 200); });
  const add = () => { const t = inp.value.trim(); if (!t || check()) return; if (!presets.includes(t)) mine = [t, ...mine.filter(m => m !== t)].slice(0, 4); sel = t; inp.value = ''; fill(newSmp, ''); draw(); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  draw();
  const ok = await dialog(close => h('div', { class: 'dlg dlg-wide' }, h('h2', {}, target ? `Как называть файлы в «${target.split('/').pop()}»` : 'Как называть файлы'),
    target ? h('p', { class: 'hint', style: { margin: 0 } }, `Шаблон только для подпапки ${target} и вложенных в неё. Другие папки - по своим шаблонам или по общему. Пример - по тому из этой подпапки.`) : null,
    !target && Object.keys(S.tplByDir || {}).length ? h('p', { class: 'hint', style: { margin: 0 } }, `Свои шаблоны у подпапок: ${Object.keys(S.tplByDir).join(', ')}. Общий шаблон к ним не применяется.`) : null,
    was, list,
    tplBox,
    // как писать свой шаблон - свёрнуто, это нужно редко
    h('details', { class: 'fine' }, h('summary', {}, 'Как написать свой шаблон'), h('p', { class: 'hint', style: { margin: 0 } }, 'Поля: {series} серия · {vol} том · {ch} глава · {title} название главы · {n} номер по порядку · {folder} папка · {name} исправленное название. {ch:3} - номер с нулями (004). Кусок в [ … ] пропадает, если поле внутри пустое.')),
    h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => close(false) }, 'Отмена'), h('button', { class: 'btn primary', type: 'button', onclick: () => close(true) }, 'Готово'))));
  if (!ok) return;
  S.myTemplates = mine;
  if (target) { S.tplByDir = { ...(S.tplByDir || {}) }; if (sel === INH) delete S.tplByDir[target]; else S.tplByDir[target] = sel; }
  else S.template = sel;
  save(); names();
}
async function setReader(id) {
  S.reader = id;
  if (S.opt.mode === 'custom') S.opt.reader = id; else S.opt = await call('comics_mode_opt', { reader: id, mode: S.opt.mode });
  changed(true);
}
// выбор режима: карточка подсвечивается сразу, а перестройка страницы (на сотнях томов - заметная) - кадром позже;
// настройки режима для читалки запоминаются - второй раз без обращения к программе
async function setMode(m) {
  if (S.opt && S.opt.mode === m && S.mode === m) return;
  root.querySelectorAll('.mode[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  S.mode = m;
  const key = `${S.reader}|${m}`; S._modeOpt = S._modeOpt || {};
  const opt = S._modeOpt[key] || (S._modeOpt[key] = await call('comics_mode_opt', { reader: S.reader, mode: m }));
  if (S.mode !== m) return; // пока ждали, выбрали другой
  S.opt = { ...opt }; later(changed);
}
/** тяжёлая перерисовка после того, как браузер показал отклик на нажатие */
const later = fn => requestAnimationFrame(() => setTimeout(fn, 0));
function select(i) { const was = S.picked; S.picked = true; if (S.sel === i && !S.selDir) { if (!was) render(); return; } S.selDir = null; S.sel = i; S.modeEst = null; render(); modeEstimates(); }

// смена режима, настроек или читалки сама ничего не пересчитывает: оценка всех томов долгая и грузит процессор.
// Прежние цифры остаются приглушёнными, пересчёт - по кнопке «Пересчитать».
function changed(readerChanged) {
  save();
  if (S.est && S.est.done < S.est.total) call('job_cancel', { id: 'estimate' }).catch(() => {});
  S.stale = true; if (readerChanged) S.staleModes = true;
  render();
}
function recalc() {
  S.stale = false; S.est = null; S.perItem = {};
  if (S.staleModes) { S.staleModes = false; S.modeEst = null; modeEstimates(); }
  render(); estimateAll();
}

async function modeEstimates() {
  if (!S.items.length) return;
  const sel = S.sel, rd = S.reader;
  try { const r = await call('comics_mode_estimates', { args: { index: sel, reader: rd } }); if (sel === S.sel && rd === S.reader) { S.modeEst = r; render() } } catch (e) {}
}
async function estimateAll() {
  if (!S.items.length || S.busy === 'run') return;
  // пересчёт - как сканирование: всё ниже строки папки размыто, в нижней строке ход и «Остановить»
  S.est = { done: 0, total: S.items.length, guess: null }; S.estimating = true; render();
  try { const r = await call('comics_estimate_all', { opt: S.opt }); if (!r.cancelled) S.est = Object.assign(S.est, { done: S.items.length, guess: r.guess, samples: r.samples }); else S.stale = true; } catch (e) { S.stale = true; }
  S.estimating = false; if (root && root.isConnected) render();
}
function onEstimate(p) {
  if (!S.est) return;
  S.perItem[p.index] = p.bytes; S.est.done = p.done; S.est.total = p.total; S.est.guess = p.guess;
  // 1.19.38: во время пересчёта меняются только числа хода, раздел целиком - не чаще раза в 2 с
  // (раньше - 4 раза в секунду: все кнопки и переключатели создавались заново и «дёргались»)
  if (S.estimating && patchEst()) { if (performance.now() - lastFull > 2000) { lastFull = performance.now(); scheduleRender(); } return; }
  scheduleRender();
}
let lastFull = 0;
/** обновить на месте карточку «Пересчёт… N из M» и полосу хода внизу; false - их нет на экране */
function patchEst() {
  if (!root || !root.isConnected) return false;
  const done = S.est ? S.est.done : 0, n = S.items.length, k = Math.max(0, Math.min(1, done / Math.max(1, n)));
  let hit = false;
  root.querySelectorAll('.busy-card b').forEach(b => { if (!b.textContent.startsWith('Пересчёт…')) return; hit = true;
    b.textContent = `Пересчёт… ${done} из ${n}`; const bar = b.parentElement.querySelector('.busy-bar i'); if (bar) bar.style.width = `${Math.max(3, k * 100)}%`; });
  root.querySelectorAll('.run-prog').forEach(r => { const t = r.querySelector('small'), bar = r.querySelector('.progress i');
    if (t && t.textContent.startsWith('пересчёт')) { t.textContent = `пересчёт: ${done} из ${n}`; if (bar) bar.style.width = `${100 * k}%`; } });
  return hit;
}
// не чаще кадра; во время сохранения и пересчёта - не чаще раза в 250 мс (события идут после каждого тома)
let rT = 0, lT = 0, lastR = 0;
function scheduleRender() {
  if (rT || lT) return;
  const go = () => { rT = requestAnimationFrame(() => { rT = 0; lastR = performance.now(); if (root && root.isConnected) render(); }); };
  const wait = S.busy === 'run' || S.estimating ? 250 - (performance.now() - lastR) : 0;
  if (wait > 0) lT = setTimeout(() => { lT = 0; go(); }, wait); else go();
}

/** что уже сохранено и что лежит в папке готового (у манги и комиксов - свои папки) */
/** готовый том ждёт в очереди на читалку */
let qMemo = null;
function isQueued(r) {
  if (!r || !r.path) return false;
  const q = Queue.list(C); if (!qMemo || qMemo.of !== q) qMemo = { of: q, set: new Set(q.map(x => String(x.src || '').replace(/\//g, '\\').toLowerCase())) };
  return qMemo.set.has(String(r.path).replace(/\//g, '\\').toLowerCase());
}
async function refreshReady() {
  S.readyCheckedAt = Date.now();
  const items = S.items;
  const res = await Promise.all(KINDS.map(k => Promise.all([call('comics_done', { out: folders(k).out_dir }).catch(() => []),
    call('ready_list', { dir: folders(k).out_dir, exts: [], reader: readerPath(C, k), readerRoot: C.work().connected || null }).catch(() => [])])));
  if (items !== S.items) return; // пока считали, папку пересканировали
  const done = new Set(), ready = [];
  // том сохранён, если копия есть в папке его вида (манга - в Manga, комикс - в Comics)
  KINDS.forEach((k, j) => { const [dn, rl] = res[j]; dn.forEach(i => { if (S.items[i] && kindOf(S.items[i]) === k) done.add(i); }); rl.forEach(f => ready.push(Object.assign({}, f, { kind: k }))); });
  // ничего не изменилось (просто вернулись в раздел) - не перерисовывать весь список: на сотнях томов это заметная пауза
  const sigOf = (dn, rd) => `${[...dn].join(',')}|${rd.map(f => `${f.kind}/${f.rel}:${f.size}:${f.mtime}:${f.onReader || ''}`).join('|')}`;
  const first = !S.readyAt; S.readyAt = Date.now();
  if (!first && sigOf(done, ready) === sigOf(S.done, S.ready)) return;
  S.done = done; S.ready = ready;
  if (root && root.isConnected) render();
}
// готовое, которого нет на читалке (только если читалка подключена и сверка была)
const missingNow = () => C.work().connected && S.ready.length && S.ready.every(f => f.onReader != null) ? S.ready.filter(f => f.onReader !== 'same' && !stale(f) && (!S.scope || inScope(String(f.rel).replace(/\\/g, '/').split('/').slice(0, -1).join('/'), S.scope))) : null;
/** копия в папке другого вида: серию переотметили (манга ↔ комикс) - на читалку такую не отправлять */
function stale(f) {
  if (S._srcOf !== S.items || S._srcK !== S.kindsV) { S._srcOf = S.items; S._srcK = S.kindsV; S._src = new Map(S.items.map(it => [relOf(it), kindOf(it)])); }
  const k = S._src.get(nrm(f.rel).toLowerCase()); return !!k && k !== f.kind;
}
const freshIdx = () => inScopeIdx().filter(i => !S.done.has(i));

async function run(mode, { onlyNew = false, list = null } = {}) {
  // без читалки - под какую модель готовить; модель сменилась - пересчитать настройки страниц под неё
  if (mode !== 'rename') {
    if (!(await modelReady(C))) return;
    const w = C.work(); if (w.code !== S.code) { S.code = w.code; await setReader(w.id); }
  }
  // 1.20: «Подготовить» в библиотеке - сжать на месте (оригинал - в «Бэкапы\Библиотека», без вопроса)
  if (mode === 'copies') mode = 'inplace';
  else if (mode === 'inplace') {
    const ok = await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, 'Изменить файлы на месте?'),
      h('p', { style: { margin: 0 } }, `${S.items.length} ${plural(S.items.length, 'том', 'тома', 'томов')} будут заменены новыми. Оригиналы перенесутся в ${folders().backup_dir || 'папку «_backup» внутри папки с мангой и комиксами'}.`),
      h('div', { class: 'dlg-foot' }, h('button', { class: 'btn', onclick: () => close(false) }, 'Отмена'), h('button', { class: 'btn primary', onclick: () => close(true) }, 'Изменить'))));
    if (!ok) return;
  }
  call('job_cancel', { id: 'estimate' });
  const base = list || (onlyNew ? freshIdx() : S.scope ? inScopeIdx() : S.items.map((_, i) => i));
  S.busy = 'run'; S.runMode = mode; S.status = {}; S.runTotal = base.length; render();
  try {
    // копии: манга - в папку Manga, комиксы - в Comics; переименование и «на месте» - одним проходом
    const groups = mode === 'copies' ? KINDS.map(k => [k, base.filter(i => kindOf(S.items[i]) === k)]).filter(([, l]) => l.length) : [['manga', base]];
    const r = { ok: 0, fail: 0, skipped: 0, cancelled: false, out: folders(groups.length ? groups[0][0] : 'manga').out_dir };
    for (const [k, only] of groups) {
      const x = await call('comics_run', { args: { mode, opt: S.opt, folders: folders(k), only, skip_done: list ? false : S.skipDone } });
      r.ok += x.ok; r.fail += x.fail; r.skipped += x.skipped || 0; if (x.cancelled) { r.cancelled = true; break; }
    }
    const inB = Object.values(S.status).reduce((a, s) => a + (s.in || 0), 0), outB = Object.values(S.status).reduce((a, s) => a + (s.out || 0), 0);
    // сохранили - показать, что теперь в папке готового
    // 1.19.43: остаёмся на «Компьютере» - статусы видно в списке
    if (list && S.srcSel) { S.srcSel.clear(); S.srcMulti = false; }
    S.busy = false; render(); refreshReady();
    const msg = `${mode === 'rename' ? 'Переименовано' : 'Готово'}: ${r.ok}${r.skipped ? `, уже готовых пропущено: ${r.skipped}` : ''}${r.fail ? `, с ошибками: ${r.fail}` : ''}${r.cancelled ? ', остановлено' : ''}${mode !== 'rename' && inB ? ` · было ${size(inB)} → стало ${size(outB)}` : ''}`;
    toast(msg.replace(/^Готово:/, 'Подготовлено:'));
    if (mode === 'copies' && r.ok && C.behavior('openFolderAfterSave')) openPath(r.out).catch(() => {});
    if (mode !== 'copies') scan(S.root, true);
  } catch (e) { S.busy = false; render(); toast(String(e)) }
}
function onProgress(p) {
  S.status[p.index] = p.status === '…' ? { text: 'обрабатываю…' } : { done: true, ok: p.ok, text: p.ok ? (p.out_bytes && p.in_bytes ? `${p.status} · ${pct(p.in_bytes, p.out_bytes)}` : p.status) : p.status, in: p.in_bytes, out: p.out_bytes };
  scheduleRender();
}

/* ================= предпросмотр на читалке */
let P = null;
function openPreview(index = S.sel) {
  if (!S.items.length) return;
  P = { index, page: 2, others: false };
  const back = h('div', { class: 'sheet-back', onclick: closePreview });
  const sheet = h('section', { class: 'sheet', role: 'dialog', 'aria-label': 'Как будет на читалке' });
  document.body.append(back, sheet);
  P.back = back; P.sheet = sheet;
  requestAnimationFrame(() => { back.classList.add('open'); sheet.classList.add('open') });
  P.key = e => { if (e.key === 'Escape') closePreview(); if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1); if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1) };
  addEventListener('keydown', P.key);
  drawSheet();
  P.ro = new ResizeObserver(() => layoutStage()); P.ro.observe($('#stage', P.sheet));
  loadPage();
}
function closePreview() {
  if (!P) return; removeEventListener('keydown', P.key); P.ro.disconnect();
  P.back.classList.remove('open'); P.sheet.classList.remove('open');
  const b = P.back, s = P.sheet; setTimeout(() => { b.remove(); s.remove() }, 280); P = null;
}
function turn(d) { if (!P || !P.data) return; const n = P.page + d; if (n < 0 || n >= P.data.pages) return; P.page = n; loadPage() }

function drawSheet() {
  const rd = reader();
  const others = C.dev.devices.filter(d => d.id !== S.reader);
  fill(P.sheet, 
    h('header', { class: 'sheet-head' },
      // без читалки - название выбранной модели, а не «Без читалки»
      h('h2', {}, S.reader === 'Local' ? `Как будет на ${localModel() || 'читалке'}` : `Как будет на «${rd.name}»`),
      others.length ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: P.others, onchange: e => { P.others = e.target.checked; loadPage() } }), 'И на других читалках') : null,
      selectMenu({ value: P.index, label: 'Том', options: volOptions(), width: 420, cls: 'vol-pick', onChange: v => { P.index = +v; P.page = 2; drawSheet(); loadPage(); } }),
      h('div', { class: 'pager' },
        h('button', { class: 'btn', 'aria-label': 'Предыдущая страница', onclick: () => turn(-1), html: icon('left') }),
        h('span', { id: 'pg' }, '…'),
        h('button', { class: 'btn', 'aria-label': 'Следующая страница', onclick: () => turn(1), html: icon('right') })),
      h('button', { class: 'btn quiet', 'aria-label': 'Закрыть', onclick: closePreview, html: icon('close') })),
    h('div', { class: 'stage', id: 'stage' }, loading('Готовлю страницу…', '')),
    h('footer', { class: 'sheet-foot', id: 'foot' }, h('div', { class: 'sub-line' }, '…')));
}

async function loadPage() {
  // «Загрузка» - по центру поверх прежней страницы и только если ответ не мгновенный; одна, сколько бы ни листали
  const stage = $('#stage', P.sheet); stage.querySelectorAll('.loading-box').forEach(x => x.remove());
  const ld = loading('Готовлю страницу…', ''); ld.hidden = !!stage.querySelector('figure'); stage.append(ld);
  const slow = setTimeout(() => { ld.hidden = false; stage.classList.add('dim'); }, 150);
  const ids = P.others ? [S.reader, ...C.dev.devices.map(d => d.id).filter(x => x !== S.reader)] : [S.reader];
  const ask = { index: P.index, page: P.page, opt: S.opt, readers: ids };
  try {
    const d = await call('comics_preview', { args: ask });
    if (!P || P.index !== ask.index || P.page !== ask.page) return;
    clearTimeout(slow); stage.classList.remove('dim');
    P.data = d; drawStage(d, ids); drawFoot(d);
    call('comics_volume_estimate', { args: { index: P.index, opt: S.opt } }).then(v => { if (P && P.index === ask.index) { P.vol = v; drawFoot(P.data) } }).catch(() => {});
  } catch (e) { clearTimeout(slow); stage.classList.remove('dim'); ld.hidden = false; fill(ld, h('b', {}, 'Страница не открылась'), h('small', {}, String(e))); }
}

function drawStage(d, ids) {
  const stage = $('#stage', P.sheet);
  const figs = [h('figure', { 'data-kind': 'orig' }, h('img', { class: 'page-orig', src: d.orig.url, alt: 'Исходная страница', onclick: e => zoom(e.target.src) }),
    h('figcaption', { title: `${d.orig.w}×${d.orig.h} · ${d.orig.format.toUpperCase()}` }, h('b', {}, 'Сейчас'), h('br'), size(d.orig.bytes)))];
  for (const id of ids) {
    const r = reader(id); if (!r || !d.sims[id]) continue;
    const dev = h('div', { class: 'device', 'data-id': id, style: { '--body': r.body.color }, onclick: () => zoom(d.sims[id]) }, h('img', { src: d.sims[id], alt: `Страница на ${r.name}` }));
    figs.push(h('figure', { 'data-kind': 'device', 'data-id': id }, dev,
      h('figcaption', {}, h('b', {}, r.name), h('br'), `${inch(r.screen.inches)} · ${r.screen.color ? 'цветной экран' : `${r.screen.gray_levels} оттенков серого`}`)));
  }
  fill(stage, ...figs);
  $('#pg', P.sheet).textContent = `стр. ${d.page + 1} из ${d.pages}`;
  layoutStage();
}

// раскладка по настоящим размерам: корпуса в миллиметрах, все стоят на одной линии
function layoutStage() {
  if (!P || !P.data) return;
  const stage = $('#stage', P.sheet); const H = stage.clientHeight - 28 - 18 - 56; const W = stage.clientWidth - 56;
  const figs = $$('figure', stage); const devs = figs.filter(f => f.dataset.kind === 'device').map(f => reader(f.dataset.id));
  const maxMm = Math.max(...devs.map(r => r.body.height_mm), 1);
  const items = figs.map(f => {
    if (f.dataset.kind === 'orig') { const ar = P.data.orig.w / P.data.orig.h; const hh = (devs.length ? Math.min(...devs.map(r => r.body.height_mm)) / maxMm : 1) * H * 0.86; return { f, w: hh * ar, h: hh } }
    const r = reader(f.dataset.id); const hh = H * r.body.height_mm / maxMm; return { f, r, w: hh * r.body.width_mm / r.body.height_mm, h: hh };
  });
  const gap = 40; const tot = items.reduce((a, i) => a + i.w, 0) + gap * (items.length - 1);
  const k = Math.min(1, W / tot);
  for (const it of items) {
    const w = Math.round(it.w * k), hh = Math.round(it.h * k);
    if (!it.r) { const img = $('img', it.f); img.style.width = w + 'px'; img.style.height = hh + 'px'; continue }
    const dev = $('.device', it.f); const mm = w / it.r.body.width_mm;
    dev.style.width = w + 'px'; dev.style.height = hh + 'px'; dev.style.setProperty('--k', mm);
    const img = $('img', dev); const b = it.r.body;
    Object.assign(img.style, { left: ((b.width_mm - b.screen_width_mm) / 2 * mm) + 'px', top: (b.screen_top_mm * mm) + 'px', width: (b.screen_width_mm * mm) + 'px', height: (b.screen_height_mm * mm) + 'px' });
  }
  stage.style.gap = Math.round(gap * k) + 'px';
}

function drawFoot(d) {
  const r = d.result; const rd = reader();
  const fmt = r.kept ? 'без изменений' : r.gray ? 'чёрно-белая' : 'цветная';
  const tech = r.kept ? 'исходный файл' : r.ext === 'png' ? `PNG, ${r.levels} оттенков серого, ${r.w}×${r.h}` : `JPEG ${S.opt.quality}${r.gray ? ', серый' : ''}, ${r.w}×${r.h}`;
  const heavier = r.bytes > d.orig.bytes;
  const notes = [];
  if (r.why) notes.push(r.why.charAt(0).toUpperCase() + r.why.slice(1) + '.');
  if (rd.screen.height > S.opt.max_height && S.opt.max_height > 0) notes.push(`Страница меньше экрана «${rdName(rd)}» - на читалке она растянется и станет чуть мягче.`);
  if (r.levels === 4) notes.push('Мало оттенков серого - проверьте серые заливки. Щелчок по читалке - увидеть в настоящую величину.');
  if (S.opt.color_fix && d.kind === 'bw' && rd.screen.color) notes.push('«Сочнее цвета» меняет только цветные страницы.');
  const v = P.vol;
  fill($('#foot', P.sheet), 
    h('div', {},
      h('div', { class: 'result-line' + (heavier ? ' warn' : '') }, v ? `Весь том: ${size(v.size)} → ≈ ${size(v.bytes)} (${pct(v.size, v.bytes)})` : 'Весь том: считаю…'),
      h('div', { class: 'sub-line', title: tech }, `Эта страница: ${size(d.orig.bytes)} → ${size(r.bytes)} (${pct(d.orig.bytes, r.bytes)}) · ${fmt} · том ${d.kind === 'bw' ? 'чёрно-белый' : 'цветной'}`),
      v && v.count > 1 ? h('div', { class: 'sub-line' }, `Вся папка примерно: ${size(v.folderTotal)} → ≈ ${size(v.folderGuess)}`) : null),
    h('button', { class: 'btn', onclick: closePreview }, 'Готово'),
    notes.length ? h('ul', { class: 'notes' }, notes.map(n => h('li', {}, n))) : null);
}

function zoom(src) {
  const z = h('div', { class: 'zoom', onclick: () => z.remove(), title: 'Щелчок - закрыть' }, h('img', { src, alt: '' }));
  document.body.append(z);
}

/* ================= сравнение трёх режимов на одной странице */
const MODE_NAMES = { safe: 'Бережно', balanced: 'Сбалансированно', max: 'Максимум места' };
let Q = null;
function openCompare(index = S.sel) {
  if (!S.items.length) return;
  const back = h('div', { class: 'sheet-back', onclick: closeCompare });
  const sheet = h('section', { class: 'sheet cmp-sheet', role: 'dialog', 'aria-label': 'Сравнение режимов' });
  document.body.append(back, sheet);
  Q = { index, page: 2, view: 'sim', back, sheet, data: null };
  Q.key = e => { if (e.key === 'Escape') closeCompare(); if (e.key === 'ArrowRight') qturn(1); if (e.key === 'ArrowLeft') qturn(-1) };
  addEventListener('keydown', Q.key);
  requestAnimationFrame(() => { back.classList.add('open'); sheet.classList.add('open') });
  drawCompare(); loadCompare();
}
function closeCompare() {
  if (!Q) return; removeEventListener('keydown', Q.key);
  Q.back.classList.remove('open'); Q.sheet.classList.remove('open');
  const b = Q.back, s = Q.sheet; setTimeout(() => { b.remove(); s.remove() }, 280); Q = null;
}
function qturn(d) { if (!Q || !Q.data) return; const n = Q.page + d; if (n < 0 || n >= Q.data.pages) return; Q.page = n; loadCompare() }
async function loadCompare() {
  const ask = { index: Q.index, page: Q.page, reader: S.reader };
  // заглушка «Загрузка» - только если ответ не мгновенный (из кэша приходит сразу, тогда без мигания)
  Q.loading = true; Q.slow = false; clearTimeout(Q.slowT); Q.slowT = setTimeout(() => { if (Q && Q.loading) { Q.slow = true; drawCompare(); } }, 150);
  drawCompare();
  try { const d = await call('comics_compare', { args: ask }); if (Q && Q.index === ask.index && Q.page === ask.page) { Q.data = d; Q.page = d.page; Q.dataIndex = ask.index; } }
  catch (e) { toast(String(e)) }
  if (Q) { Q.loading = false; Q.slow = false; clearTimeout(Q.slowT); drawCompare(); }
}
function drawCompare() {
  const d = Q.data, rd = reader();
  const fig = (title, url, lines, mode) => h('figure', { class: 'cmp' + (mode && S.opt.mode === mode ? ' on' : '') },
    h('figcaption', {}, h('b', {}, title), mode && S.opt.mode === mode ? h('span', { class: 'chip' }, 'выбран') : null),
    h('div', { class: 'cmp-img', onclick: () => url && zoom(url) }, url ? h('img', { src: url, alt: title }) : null),
    h('div', { class: 'cmp-info' }, lines.filter(Boolean).map(l => h('div', {}, l))),
    mode ? h('button', { class: 'btn' + (S.opt.mode === mode ? '' : ' primary'), disabled: S.opt.mode === mode, onclick: async () => { await setMode(mode); if (Q) drawCompare(); } }, S.opt.mode === mode ? 'Этот режим выбран' : 'Выбрать этот') : h('div'));
  const fmt = r => r.kept ? 'как в исходнике' : r.ext === 'png' ? `PNG, ${r.levels} оттенков` : `${r.gray ? 'серый' : 'цветной'} JPEG ${r.quality || ''}`.trim();
  fill(Q.sheet,
    h('header', { class: 'sheet-head' },
      h('h2', {}, `Три режима на «${rd.name}»`),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Что показывать' },
        [['sim', 'Как на экране'], ['file', 'Сам файл']].map(([v, t]) => h('button', { 'aria-pressed': Q.view === v, onclick: () => { Q.view = v; drawCompare() } }, t))),
      selectMenu({ value: Q.index, label: 'Том', options: volOptions(), width: 420, cls: 'vol-pick', onChange: v => { Q.index = +v; Q.page = 2; drawCompare(); loadCompare(); } }),
      h('div', { class: 'pager' },
        h('button', { class: 'btn', 'aria-label': 'Предыдущая страница', onclick: () => qturn(-1), html: icon('left') }),
        h('span', {}, d ? `стр. ${d.page + 1} из ${d.pages}` : '…'),
        h('button', { class: 'btn', 'aria-label': 'Следующая страница', onclick: () => qturn(1), html: icon('right') })),
      h('button', { class: 'btn quiet', 'aria-label': 'Закрыть', onclick: closeCompare, html: icon('close') })),
    !d ? h('div', { class: 'cmp-grid cmp-empty' }, loading('Готовлю страницу…', 'сразу в трёх вариантах'))
    : busy(h('div', { class: 'cmp-grid' }, [
      fig('Оригинал', d.orig.url, [`${size(d.orig.bytes)}, ${String(d.orig.format).toUpperCase()}`, `${d.orig.w}×${d.orig.h}`]),
      ...['safe', 'balanced', 'max'].map(m => { const r = d.modes[m]; return fig(MODE_NAMES[m], Q.view === 'sim' ? r.sim : r.file,
        [h('b', {}, `${size(r.bytes)} · ${pct(d.orig.bytes, r.bytes)}`), `${fmt(r)}${r.kept ? '' : `, ${r.w}×${r.h}`}`, r.why ? r.why : null], m); })]),
      Q.slow ? `Загрузка: ${Q.index !== Q.dataIndex ? S.items[Q.index].newName : `стр. ${Q.page + 1}`}` : null),
    h('footer', { class: 'sheet-foot' },
      h('div', { class: 'sub-line' }, 'Щелчок по странице - в натуральную величину. «Как на экране» - с бумагой и контрастом e-ink этой читалки; «Сам файл» - что ляжет в архив.'),
      h('button', { class: 'btn', onclick: closeCompare }, 'Готово')));
}
