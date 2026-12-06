// «Шрифты»: шрифты для чтения на читалке. Набор InkMaiden (встроен в программу), свои шрифты и те, что уже лежат
// на читалке (system/fonts). Свои файлы перед добавлением проверяются (fonts_add): формат, русские буквы, начертания,
// переменный ли шрифт. Записывает и убирает только «На читалку»: файлы - пункты kind 'fonts' (dst system/fonts, name -
// единое имя «Семейство-Начертание.ttf»), удаление - действие 'fonts-remove' (с копией на компьютер).
import { call, pickFiles, openPath } from '../api.js';
import { h, fill, icon, toast, dialog, plural, busy, mzEmpty } from '../ui.js';
import * as Q from '../queue.js';
import { rowEl, st2, queueButton } from '../upload.js';
import * as GUIDE from '../guide.js';
import { pathAnim } from '../pathanim.js';

let C, root, S, offs = [];
const DST = 'system/fonts';
const GROUP = { set: 'Из программы', my: 'Ваш шрифт', reader: 'Только на читалке' };
/** 1.21: простыми словами - какие начертания есть: «обычный, жирный, курсив» вместо «4 начертания» */
const kinds = f => { const s = new Set((sendFiles(f).length ? sendFiles(f) : f.files).map(x => x.style)); const b = s.has('Bold') || s.has('BoldItalic'), i = s.has('Italic') || s.has('BoldItalic');
  return b && i ? 'обычный, жирный и курсив' : b ? 'обычный и жирный' : i ? 'обычный и курсив' : 'только обычный'; };
const STYLE_RU = { Regular: 'обычный', Bold: 'жирный', Italic: 'курсив', BoldItalic: 'жирный курсив' };
const SAMPLE = [
  'Глава первая',
  'Дождь начался ещё до рассвета и к полудню превратил дорогу в мягкую серую ленту. Мэйди поставила чайник, открыла книгу на закладке и решила, что сегодня никуда не пойдёт.',
  '- Ещё одну главу, - сказала она себе, - и только потом за дела.',
  'Съешь же ещё этих мягких французских булок, да выпей чаю. 0123456789',
];
const mb = b => b >= 1024 * 1000 ? (b / 1048576).toFixed(1).replace('.', ',') + ' МБ' : Math.max(1, Math.round(b / 1024)) + ' КБ';
const total = f => f.files.reduce((a, x) => a + (x.size || 0), 0);
const sendFiles = f => f.files.filter(x => x.to);
const dirKey = () => String(((C.config.paths || {}).out || {}).fonts || '');

/* ---------------------------------------------------------------- шрифты для образца */
// каждый файл грузится один раз; семейство на экране - «IMF-n» со всеми загруженными начертаниями
const FACE = new Map(), CSSN = new Map(); let faceN = 0;
const cssName = f => { if (!CSSN.has(f.id)) CSSN.set(f.id, `IMF-${++faceN}`); return CSSN.get(f.id); };
function loadFile(f, file) {
  if (FACE.has(file.path)) return FACE.get(file.path);
  const st = file.style || 'Regular';
  const p = call('fonts_bytes', { path: file.path }).then(async buf => {
    const ff = new FontFace(cssName(f), buf, { weight: st.startsWith('Bold') ? '700' : '400', style: st.endsWith('Italic') ? 'italic' : 'normal' });
    await ff.load(); document.fonts.add(ff); return true;
  }).catch(() => false);
  FACE.set(file.path, p); return p;
}
/** образец в списке - только обычное начертание; в панели справа - все */
const loadRegular = f => { const r = f.files.find(x => x.to && x.path === f.preview) || f.files.find(x => x.to); return r ? loadFile(f, r) : Promise.resolve(false); };
const loadAll = f => Promise.all(sendFiles(f).map(x => loadFile(f, x)));

/* ---------------------------------------------------------------- состояние в очереди на читалку */
const queued = f => Q.list(C).filter(x => x.kind === 'fonts' && x.fam === f.fam);
const removing = f => Q.list(C).find(x => x.kind === 'fonts-remove' && x.work === f.fam);
function state(f) {
  if (removing(f)) return 'removing';
  if (queued(f).length) return 'queued';
  if (f.onReader === 'all') return 'reader';
  if (f.onReader === 'some') return 'some';
  return f.worst === 'bad' ? 'bad' : 'none';
}
const sendable = f => f.group !== 'reader' && f.worst !== 'bad' && ['none', 'some'].includes(state(f)) && sendFiles(f).length > 0;

export default {
  id: 'fonts', title: 'Шрифты', hint: 'шрифты для чтения', icon: 'type',
  async mount(main, ctx) {
    C = ctx; root = h('div', { class: 'page fonts-page' }); main.append(root);
    S = { data: null, loading: true, filter: 'all', q: '', sel: null, picked: false, checked: new Set(), size: 15, style: 'Regular', hot: false };
    const devKey = () => { const w = C.cur(); return w ? `${w.id}|${w.connected || ''}` : ''; }; let seen = devKey();
    offs.push(ctx.onDevicesLive(root, () => { if (!root.isConnected) return; const k = devKey(); if (k !== seen) { seen = k; load(); } else render(); }),
      Q.onChange(ctx.live(root, () => { if (root.isConnected) render(); })),
      // после записи - сразу перечитать, что на читалке (раньше «на читалке» появлялось через 30 с)
      Q.onWritten(ctx.live(root, () => { if (S) S.loadedAt = 0; if (root.isConnected) load(); })));
    render(); load();
  },
  // папку шрифтов могли сменить в «Настройках» - тогда перечитать сразу
  show() { if (!S || !S.loadedAt || Date.now() - S.loadedAt > 30000 || dirKey() !== S.dirKey) load(); },
  unmount() { offs.forEach(f => f && f()); offs = []; },
  // файлы шрифтов, перетащенные в окно
  drop(paths) { add(paths); },
  hover(hot) { if (S && S.hot !== hot) { S.hot = hot; root.classList.toggle('fp-hot', hot); } },
};

async function load() {
  S.loading = !S.data; if (!S.data) render();
  try {
    const d = C.cur();
    S.data = await call('fonts_list', { device: d && d.connected ? d.id : null });
    S.err = null; S.loadedAt = Date.now(); S.dirKey = dirKey();
  } catch (e) { S.err = String(e.message || e); }
  S.loading = false;
  const fams = (S.data && S.data.families) || [];
  if (!fams.some(f => f.id === S.sel)) { S.sel = (fams[0] || {}).id || null; S.picked = false; }
  for (const id of [...S.checked]) if (!fams.some(f => f.id === id && sendable(f))) S.checked.delete(id);
  render();
}

/* ---------------------------------------------------------------- добавить свои */
async function add(paths) {
  if (!paths) paths = await pickFiles('Файлы шрифтов (TTF или OTF)');
  if (!paths || !paths.length) return;
  let r;
  const box = root.querySelector('.split') || root;
  busy(box, 'Проверяю шрифты…');
  try { r = await call('fonts_add', { paths }); } catch (e) { toast(String(e.message || e)); return; } finally { busy(box, null); }
  await load();
  const added = r.added || [], bad = r.rejected || [];
  if (added.length) { S.filter = 'my'; S.sel = added[0].id; S.picked = true; S.style = 'Regular'; render(); }
  if (bad.length) {
    await dialog(close => h('div', { class: 'dlg' },
      h('h2', {}, added.length ? `Добавлено: ${added.length} ${plural(added.length, 'шрифт', 'шрифта', 'шрифтов')}, не подошло: ${bad.length}` : 'Эти файлы не подошли'),
      h('ul', { class: 'fp-rej' }, bad.map(x => h('li', {}, h('b', {}, x.file), h('small', {}, x.why)))),
      h('div', { class: 'dlg-foot' }, h('span', { class: 'grow' }), h('button', { class: 'btn primary', autofocus: true, onclick: () => close() }, 'Понятно'))));
  } else if (added.length) toast(added.length === 1 ? `«${added[0].fam}» ${added[0].merged ? 'дополнен' : 'добавлен'} - проверка справа` : `Добавлено ${added.length} ${plural(added.length, 'шрифт', 'шрифта', 'шрифтов')}`);
}

/* ---------------------------------------------------------------- на читалку и обратно */
function itemsOf(f) {
  return sendFiles(f).filter(x => !x.on || f.onReader === 'some').map(x => ({ src: x.path, dst: DST, name: x.to, kind: 'fonts', fam: f.fam, label: `${f.fam} - ${STYLE_RU[x.style] || x.style}` }));
}
async function toQueue(list) {
  const fams = list.filter(sendable); if (!fams.length) return false;
  const cancel = Q.list(C).filter(x => x.kind === 'fonts-remove' && fams.some(f => f.fam === x.work)).map(x => x.id);
  if (cancel.length) await Q.remove(C, cancel);
  const n = await Q.add(C, fams.flatMap(itemsOf), { quiet: true });
  toast(n ? `Добавлено в очередь на читалку: ${fams.length} ${plural(fams.length, 'шрифт', 'шрифта', 'шрифтов')}` : 'Это уже есть в очереди на читалку', 6000, { label: 'Открыть', run: () => C.show('uploads') });
  S.checked.clear(); render(); return true;
}
async function unqueue(f) {
  const ids = [...queued(f), removing(f)].filter(Boolean).map(x => x.id);
  if (ids.length) await Q.remove(C, ids);
  render();
}
async function removeFromReader(f) {
  const names = f.files.filter(x => x.on).map(x => x.to || x.name);
  if (!names.length) return;
  const ok = await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, `Убрать «${f.fam}» с читалки?`),
    h('p', { style: { margin: 0 } }, `Файлы шрифта уберутся из папки system/fonts на читалке (${names.length} ${plural(names.length, 'файл', 'файла', 'файлов')}) при записи из очереди на читалку. `
      + 'Копия сохранится на компьютере, в «Бэкапах». Книги, где он выбран, откроются встроенным шрифтом.'),
    h('div', { class: 'dlg-foot' }, h('span', { class: 'grow' }), h('button', { class: 'btn', autofocus: true, onclick: () => close(false) }, 'Отмена'),
      h('button', { class: 'btn danger-solid', onclick: () => close(true) }, 'Убрать с читалки'))));
  if (!ok) return;
  const cancel = queued(f).map(x => x.id); if (cancel.length) await Q.remove(C, cancel);
  await Q.add(C, [{ kind: 'fonts-remove', work: f.fam, files: names, label: `Шрифт «${f.fam}»: убрать с читалки` }], { quiet: true });
  toast(`«${f.fam}» уберётся с читалки при записи из очереди на читалку`); render();
}
async function deleteMine(f) {
  const ok = await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, `Удалить «${f.fam}» из программы?`),
    h('p', { style: { margin: 0 } }, 'Удалится копия шрифта в папке программы. Ваши исходные файлы не меняются. ' + (f.onReader !== 'none' ? 'На читалке шрифт останется - убрать его оттуда можно отдельно.' : '')),
    h('div', { class: 'dlg-foot' }, h('span', { class: 'grow' }), h('button', { class: 'btn', autofocus: true, onclick: () => close(false) }, 'Отмена'),
      h('button', { class: 'btn danger-solid', onclick: () => close(true) }, 'Удалить'))));
  if (!ok) return;
  try { await call('fonts_delete', { family: f.fam }); } catch (e) { toast(String(e.message || e)); return; }
  const ids = queued(f).map(x => x.id); if (ids.length) await Q.remove(C, ids);
  toast(`«${f.fam}» удалён из программы`); load();
}

/* ---------------------------------------------------------------- отрисовка */
const fams = () => (S.data && S.data.families) || [];
const FIL = { bad: f => f.worst !== 'ok' && f.group !== 'reader', queue: f => ['queued', 'removing'].includes(state(f)), onr: f => f.group !== 'reader' && ['reader', 'some'].includes(state(f)) };
const shown = () => fams().filter(f => (S.filter === 'all' ? f.group !== 'reader' : FIL[S.filter] ? FIL[S.filter](f) : f.group === S.filter)
  && (!S.q.trim() || f.fam.toLowerCase().includes(S.q.trim().toLowerCase())));
/** 1.19.44: статус шрифта по словарю (значок + текст); замечание проверки - отдельной меткой */
function chip(f) {
  const st = state(f), first = (f.checks || []).find(c => c.st === f.worst) || {};
  if (st === 'removing') return st2('queue', 'Уберётся с читалки при записи на странице «На читалку». Копия останется на компьютере', 'Уберётся с читалки');
  if (st === 'queued') return st2('queue', 'Ждёт записи на странице «На читалку» (вверху справа)');
  if (st === 'reader') return st2('reader', 'Этот шрифт уже есть в меню шрифтов читалки');
  if (st === 'some') return st2('need', 'На читалке есть не все файлы шрифта (например, нет жирного) - «В очередь на читалку» допишет недостающие', 'На читалке не весь');
  if (f.worst === 'bad') return st2('err', first.s || '', 'Читалка не покажет');
  if (f.group !== 'reader' && sendFiles(f).length) return st2('ready', 'Готов: можно сразу в очередь на читалку - подготавливать ничего не нужно');
  return null;
}
const note = f => { const first = (f.checks || []).find(c => c.st === f.worst) || {}; return f.worst === 'warn' ? h('span', { class: 'chip warn', title: first.s || '' }, String(first.t || '').toLowerCase()) : null; };
function row(f) {
  const multi = S.checked.size > 0, can = sendable(f);
  const cov = h('span', { class: 'cov fp-cov' }, 'Аа');
  loadRegular(f).then(ok => { if (ok) cov.style.fontFamily = `"${cssName(f)}", serif`; });
  const nStyles = sendFiles(f).length || f.files.length;
  const menu = [
    can ? { label: 'В очередь на читалку', onClick: () => toQueue([f]) } : null,
    state(f) === 'queued' || state(f) === 'removing' ? { label: 'Убрать из очереди на читалку', onClick: () => unqueue(f) } : null,
    f.files.some(x => x.on) && state(f) !== 'removing' ? { label: 'Убрать с читалки…', onClick: () => removeFromReader(f) } : null,
    f.group === 'my' ? { sep: '' } : null,
    f.group === 'my' ? { label: 'Удалить из программы…', onClick: () => deleteMine(f) } : null,
  ].filter(Boolean);
  return rowEl({ multi, checked: S.checked.has(f.id), picked: S.picked && S.sel === f.id, cover: cov, title: f.fam,
    sub: `${GROUP[f.group]} · ${kinds(f)} · ${mb(total(f))}`,
    tip: f.note, tags: [note(f), chip(f)], menu,
    onToggle: can ? () => { S.checked.has(f.id) ? S.checked.delete(f.id) : S.checked.add(f.id); render(); } : null,
    onClick: () => select(f.id), onOpen: () => fontWindow(f) });
}
/** 1.20: окно шрифта (двойной щелчок): образец своим текстом, все начертания, какие знаки есть и каких нет,
 *  что на читалке покажется квадратиками, как шрифт называется внутри файла */
async function fontWindow(f) {
  const files = f.files.filter(x => x.path), first = files.find(x => x.style === 'Regular') || files[0];
  await loadAll(f);
  const fam = `"${cssName(f)}", serif`;
  let text = 'Съешь же ещё этих мягких французских булок, да выпей чаю. Ңң Өө Үү 0123456789 «—» №§';
  const styles = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
  const have = new Set(f.files.map(x => x.style));
  const samples = h('div', { class: 'fw-samples' });
  const drawS = () => fill(samples, styles.map(st => h('div', { class: 'fw-s' + (have.has(st) ? '' : ' off') },
    h('small', {}, have.has(st) ? STYLE_RU[st] : `${STYLE_RU[st]} - нет, читалка нарисует сама`),
    h('p', { style: { fontFamily: fam, fontWeight: st.startsWith('Bold') ? 700 : 400, fontStyle: st.endsWith('Italic') ? 'italic' : 'normal' } }, text))));
  drawS();
  const inp = h('input', { class: 'input', value: text, 'aria-label': 'Свой текст для образца', placeholder: 'Свой текст для образца', oninput: e => { text = e.target.value || ' '; drawS(); } });
  const cov = h('div', { class: 'fw-cov' }, h('p', { class: 'hint' }, 'Смотрю, какие знаки есть в шрифте…'));
  call('fonts_coverage', { path: first.path }).then(r => {
    const g = r.groups;
    const bad = g.filter(x => x.important && x.missing.length);
    fill(cov,
      bad.length ? h('div', { class: 'notice err' }, h('span', { html: icon('alert') }), h('div', {}, h('b', {}, 'Часть знаков читалка покажет квадратиками'),
        h('p', {}, bad.map(x => `${x.name.toLowerCase()}: нет ${x.missing.length}`).join('; ') + '.')))
        : h('div', { class: 'notice ok' }, h('span', { html: icon('check') }), h('div', {}, h('b', {}, 'Для книг на русском всего хватает'), h('p', {}, 'Русские и латинские буквы, цифры и знаки препинания - все на месте.'))),
      h('table', { class: 'fw-t' }, h('thead', {}, h('tr', {}, h('th', {}, 'Знаки'), h('th', {}, 'Есть'), h('th', {}, 'Как на читалке'))),
        h('tbody', {}, g.map(x => h('tr', { class: x.missing.length ? (x.important ? 'bad' : 'warn') : 'ok' },
          h('td', {}, x.name), h('td', {}, x.missing.length ? `${x.total - x.missing.length} из ${x.total}` : `все ${x.total}`),
          h('td', {}, x.missing.length ? h('span', { class: 'fw-miss' }, 'нет, будут квадратиками: ' + [...x.missing].map(c => c === '\u0301' ? 'а́' : c).join(' ')) : h('span', { class: 'fw-ok' }, h('span', { html: icon('check') }), 'всё хорошо - покажет все')))))),
      h('table', { class: 'fw-t fw-names' }, h('tbody', {}, r.names.map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, v))),
        h('tr', {}, h('td', {}, 'Знаков в файле'), h('td', {}, String(r.glyphs))),
        r.axes.length ? h('tr', {}, h('td', {}, 'Переменный шрифт'), h('td', {}, `${r.axes.join(', ')} - читалка возьмёт только одну толщину`)) : null)));
  }).catch(e => fill(cov, h('p', { class: 'hint' }, `Не получилось прочитать шрифт: ${e}`)));
  await dialog(close => h('div', { class: 'dlg dlg-wide fw' },
    h('h2', { style: { fontFamily: fam } }, f.fam),
    h('p', { class: 'hint', style: { margin: 0 } }, `${GROUP[f.group]} · ${f.files.length} ${plural(f.files.length, 'файл', 'файла', 'файлов')} · ${mb(total(f))} · начертания: ${styles.filter(s => have.has(s)).map(s => STYLE_RU[s]).join(', ')}`),
    inp, samples,
    h('h3', {}, 'Что есть в шрифте'), cov,
    (f.checks || []).length ? h('details', { class: 'fine' }, h('summary', {}, 'Проверка для читалки'), h('ul', {}, f.checks.map(c => h('li', {}, c.t, c.s ? h('small', { class: 'hint' }, ' - ' + c.s) : null)))) : null,
    h('div', { class: 'dlg-foot' }, h('button', { class: 'btn primary', onclick: () => close() }, 'Закрыть'))));
}
function select(id) {
  S.picked = true; if (S.sel !== id) { S.sel = id; const f = fams().find(x => x.id === id); if (f && !sendFiles(f).some(x => x.style === S.style)) S.style = 'Regular'; }
  render();
}

function inspector() {
  const f = fams().find(x => x.id === S.sel);
  if (!f) return h('aside', { class: 'panel inspector fp-insp' }, h('p', { class: 'hint' }, 'Выберите шрифт слева.'));
  const st = state(f), has = new Set(sendFiles(f).map(x => x.style));
  const screen = h('div', { class: 'fp-screen', style: { fontSize: S.size + 'px' } }, SAMPLE.map((p, i) => h('p', { class: i === 0 ? 'h' : null }, p)));
  const face = has.has(S.style) ? S.style : 'Regular';
  screen.style.fontWeight = face.startsWith('Bold') ? '700' : '400'; screen.style.fontStyle = face.endsWith('Italic') ? 'italic' : 'normal';
  if (f.worst !== 'bad' || sendFiles(f).length) loadAll(f).then(() => { screen.style.fontFamily = `"${cssName(f)}", serif`; });
  // 1.21: «где сейчас» одной понятной строкой вместо цепочки шагов
  const whereT = st === 'reader' ? ['reader', 'Уже на читалке', 'Выберите его в настройках чтения на читалке: «Шрифт».']
    : st === 'removing' ? ['queue', 'Уберётся с читалки', 'Это произойдёт при записи на странице «На читалку».']
    : st === 'queued' ? ['queue', 'В очереди на читалку', 'Запишется на странице «На читалку» (вверху справа).']
    : st === 'some' ? ['need', 'На читалке не весь', 'Части файлов (например, жирного) на читалке нет - их можно дописать.']
    : f.worst === 'bad' ? ['alert', 'Читалка его не покажет', 'Причина ниже.']
    : ['pc', 'Пока только на компьютере', 'Нажмите «В очередь на читалку» справа внизу - и шрифт появится в меню читалки.'];
  const path = h('div', { class: 'fp-where' }, h('span', { class: 'fp-where-ic', html: icon(whereT[0] === 'need' ? 'info' : whereT[0]) }), h('span', {}, h('b', {}, whereT[1]), h('small', {}, whereT[2])));
  const main = st === 'queued' || st === 'removing' ? h('button', { class: 'btn grow', onclick: () => unqueue(f) }, h('span', { html: icon('undo') }), 'Убрать из очереди на читалку')
    : sendable(f) ? null
    : f.files.some(x => x.on) ? h('button', { class: 'btn danger grow', onclick: () => removeFromReader(f) }, h('span', { html: icon('trash') }), 'Убрать с читалки')
    : h('button', { class: 'btn grow', disabled: true, title: 'Читалка этот шрифт не покажет - причина ниже' }, h('span', { html: icon('apply') }), 'В очередь на читалку');
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Начертание' }, [['Regular', 'Обычный'], ['Bold', 'Жирный'], ['Italic', 'Курсив']].map(([k, t]) =>
    h('button', { 'aria-pressed': String(face === k), disabled: !has.has(k) && k !== 'Regular', title: !has.has(k) && k !== 'Regular' ? `У этого шрифта нет варианта «${t.toLowerCase()}»: читалка покажет обычный` : null,
      onclick: () => { S.style = k; render(); } }, t)));
  const size = h('input', { type: 'range', min: 12, max: 26, step: 1, value: S.size, 'aria-label': 'Размер шрифта' });
  const sizeN = h('b', {}, String(S.size));
  size.oninput = () => { S.size = +size.value; screen.style.fontSize = S.size + 'px'; sizeN.textContent = S.size; };
  return h('aside', { class: 'panel inspector fp-insp' },
    h('div', {}, h('h2', { style: { margin: 0 } }, f.fam), h('p', { class: 'hint', style: { margin: '2px 0 0' } }, f.note)),
    f.group === 'reader' ? null : path,
    h('p', { class: 'fp-kinds' }, 'Есть: ', h('b', {}, kinds(f)), '. ', h('span', { class: 'hint' }, f.group === 'set' ? 'Из набора программы, проверен на читалках.' : '')),
    st === 'removing' ? h('p', { class: 'hint', style: { margin: 0 } }, 'Уберётся с читалки при записи. Копия останется на компьютере, в «Бэкапах».') : null,
    S.data && !S.data.connected && st !== 'queued' ? h('p', { class: 'hint', style: { margin: 0 } }, 'Читалка не подключена - что на ней, покажу после подключения. В очередь добавить можно и сейчас.') : null,
    main ? h('div', { class: 'insp-btns' }, main) : null,
    h('section', { class: 'fp-prev' },
      h('div', { class: 'fp-prev-tools' }, seg, h('label', { class: 'fp-size', title: 'Размер шрифта на читалке' }, h('span', {}, 'Аа'), size, sizeN)),
      h('div', { class: 'fp-dev', 'aria-label': 'Так будет на экране читалки' }, screen, h('span', { class: 'fp-pg' }, '12 / 248')),
      h('p', { class: 'hint fp-note' }, f.worst === 'bad' ? 'Этот шрифт читалка не покажет - причина ниже.' : 'Примерно так текст будет выглядеть на экране читалки. Точно - только на самой читалке.')),
    h('section', {}, h('h4', { class: 'fp-h' }, 'Подойдёт ли читалке'),
      f.worst === 'ok' ? h('p', { class: 'fw-ok fp-allok' }, h('span', { html: icon('check') }), 'Всё хорошо - читалка покажет этот шрифт полностью') : null, h('ul', { class: 'fp-checks' }, (f.checks || []).map(c => h('li', { class: 'fp-c ' + c.st },
      h('span', { class: 'fp-ci', html: icon(c.st === 'ok' ? 'check' : c.st === 'warn' ? 'info' : 'close') }), h('span', {}, h('b', {}, c.t), c.s ? h('small', {}, c.s) : null))))),
    h('details', { class: 'fp-more' }, h('summary', {}, `Подробнее: файлы шрифта (${f.files.length}, ${mb(total(f))})`), h('ul', { class: 'fp-files' }, f.files.map(x => h('li', {},
      h('span', { class: 'fp-fn', title: x.path }, x.name),
      x.to && x.to !== x.name ? h('span', { class: 'fp-to', title: 'Так файл будет называться на читалке: одно семейство - одно имя' }, '→ ' + x.to) : h('span'),
      h('small', {}, x.on ? 'на читалке' : mb(x.size || 0)))))));
}

function render() {
  if (!root) return;
  const list = shown(), all = fams();
  const d = C.cur(), connected = !!(S.data && S.data.connected);
  const nReader = all.filter(f => f.onReader === 'all' || f.onReader === 'some' || f.group === 'reader').length;
  const n = [...S.checked].filter(id => { const f = all.find(x => x.id === id); return f && sendable(f); }).length;
  // 1.19.44: «Компьютер / Читалка» - как в «Книгах» и «Комиксах» (решение 7.1)
  const nPc = all.filter(f => f.group !== 'reader').length, onReader = S.filter === 'reader';
  const shortDir = p => String(p || '').split(/[\\/]/).filter(Boolean).slice(-2).join('\\');
  const flow = h('section', { class: 'flow spaces' },
    h('div', { class: 'space', role: 'group', 'aria-label': 'Где шрифты' },
      h('button', { type: 'button', 'aria-pressed': String(!onReader), title: 'Шрифты из программы и ваши - на компьютере', onclick: () => { if (onReader) { S.filter = 'all'; render(); } } },
        h('span', { html: icon('pc') }), h('span', {}, h('b', {}, 'Компьютер'), h('small', {}, `${nPc} ${plural(nPc, 'шрифт', 'шрифта', 'шрифтов')} для книг`))),
      h('button', { type: 'button', 'aria-pressed': String(onReader), disabled: !connected, title: connected ? 'Шрифты в меню читалки (system/fonts)' : 'Подключите читалку - покажу, какие шрифты на ней',
        onclick: () => { if (!onReader) { S.filter = 'reader'; render(); } } },
        h('span', { html: icon('readers') }), h('span', {}, h('b', {}, 'Читалка'), h('small', {}, connected ? `${nReader} ${plural(nReader, 'шрифт', 'шрифта', 'шрифтов')} в меню читалки` : `${d ? d.name : 'читалка'} не подключена`)))),
    h('span', { class: 'space-where', title: S.data ? `Папка со шрифтами: ${S.data.dir}` : null }, h('code', {}, S.data ? shortDir(S.data.dir) : '…')),
    h('span', { class: 'grow' }),
    h('div', { class: 'flow-tools' },
      h('button', { class: 'btn icon-only', title: 'Перечитать шрифты (и с читалки)', 'aria-label': 'Обновить', onclick: () => load() }, h('span', { html: icon('refresh') })),
      h('button', { class: 'btn icon-only flow-help', title: 'Как это работает', 'aria-label': 'Как это работает', onclick: help }, h('span', { html: icon('help') }))));
  const filterKey = S.filter === 'reader' ? 'reader' : S.filter;
  const view = S.filter === 'reader' ? all.filter(f => f.onReader !== 'none' || f.group === 'reader') : list;
  const empty = S.loading ? null
    : S.err ? mzEmpty('ask', 'Шрифты не открылись', S.err, [h('button', { class: 'btn', onclick: () => load() }, 'Ещё раз')])
    : S.filter === 'reader' && !connected ? mzEmpty('usb', 'Читалка не подключена', 'Подключите читалку кабелем - покажу, какие шрифты уже на ней.')
    : !view.length ? mzEmpty('ask', S.q.trim() ? `По «${S.q.trim()}» ничего нет` : 'Здесь пока пусто', S.filter === 'my' ? 'Добавьте свои шрифты: перетащите файлы TTF или OTF в окно или нажмите «Добавить шрифты».' : 'Покажите все шрифты - или выберите другой отбор над списком.',
      S.filter !== 'all' || S.q ? [h('button', { class: 'btn', onclick: () => { S.filter = 'all'; S.q = ''; render(); } }, 'Показать все')] : []) : null;
  const sendList = view.filter(sendable);
  const selAll = h('input', { type: 'checkbox', 'aria-label': 'Выбрать все' });
  selAll.checked = sendList.length > 0 && sendList.every(f => S.checked.has(f.id)); selAll.indeterminate = !selAll.checked && sendList.some(f => S.checked.has(f.id));
  selAll.onchange = () => { if (selAll.checked) sendList.forEach(f => S.checked.add(f.id)); else S.checked.clear(); render(); };
  const search = h('input', { type: 'search', placeholder: 'Поиск', 'aria-label': 'Поиск', value: S.q });
  search.oninput = () => { S.q = search.value; const pos = search.selectionStart; render(); const i = root.querySelector('.search input'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } };
  const cnt = k => all.filter(f => FIL[k] ? FIL[k](f) : f.group === k).length;
  const panel = h('section', { class: 'panel list-panel fp-list' },
    h('div', { class: 'list-tools' },
      h('label', { class: 'sel-all', title: 'Отметить все, которые можно отправить' }, selAll, h('span', { class: 'box', html: icon('check') })),
      onReader ? null : h('div', { class: 'seg', role: 'group', 'aria-label': 'Показать' }, [['all', 'Все'], ['set', 'Из программы'], ['my', 'Ваши'], ['queue', 'В очереди'], ['onr', 'На читалке'], ['bad', 'С замечаниями']]
        .filter(([k]) => k === 'all' || k === filterKey || cnt(k)).map(([k, t]) =>
        h('button', { 'aria-pressed': String(filterKey === k), onclick: () => { S.filter = k; render(); } }, k === 'all' ? `${t} ${nPc}` : `${t} ${cnt(k)}`))),
      h('span', { class: 'grow' }),
      h('label', { class: 'search' }, h('span', { html: icon('search') }), search)),
    h('div', { class: 'blist ready-list', role: 'listbox', 'aria-label': 'Шрифты' }, empty || view.map(row)),
    h('button', { class: 'fp-add', type: 'button', onclick: () => add() }, h('span', { html: icon('plus') }), h('b', {}, 'Добавить свои шрифты'),
      h('small', {}, 'перетащите файлы TTF или OTF в окно или нажмите - программа проверит каждый')));
  const stack = h('div', { class: 'stack busy-block' }, h('div', { class: 'split' }, panel, inspector()));
  if (S.applyBtn && S.applyBtn._off) S.applyBtn._off(); // прежняя кнопка больше не на экране - отписать
  // 1.20: одна кнопка справа внизу: отмеченные шрифты - или открытый справа
  const fsize = l => l.reduce((a, f) => a + sendFiles(f).reduce((b, x) => b + (x.size || 0), 0), 0);
  const qplan = () => { const sel = all.filter(f => S.checked.has(f.id) && sendable(f)); if (sel.length) return { sel, n: sel.length, bytes: fsize(sel) };
    const cur = fams().find(x => x.id === S.sel), files = cur && sendable(cur) ? [cur] : []; return { sel: null, files, n: files.length, bytes: fsize(files) }; };
  S.applyBtn = queueButton(C, { word: ['шрифт', 'шрифта', 'шрифтов'], plan: qplan, send: q => toQueue(q.sel || q.files),
    sub: p => p.sel ? `отмеченные: ${p.n} ${plural(p.n, 'шрифт', 'шрифта', 'шрифтов')}` : p.n ? `«${p.files[0].fam}» · ${(p.bytes / 1048576).toFixed(1).replace('.', ',')} МБ` : 'выберите шрифт слева' });
  const actions = h('div', { class: 'actions' },
    h('div', { class: 'where' }, h('button', { class: 'btn quiet', title: S.data ? `Открыть папку со шрифтами: ${S.data.dir}` : '', onclick: () => S.data && openPath(S.data.dir) }, h('span', { html: icon('folder') }), 'Папка шрифтов')),
    h('button', { class: 'btn', onclick: () => add() }, h('span', { html: icon('plus') }), 'Добавить шрифты…'),
    S.applyBtn);
  const st = root.querySelector('.blist') ? root.querySelector('.blist').scrollTop : 0;
  fill(root, flow, stack, actions);
  if (S.loading) busy(stack, 'Смотрю шрифты…');
  const bl = root.querySelector('.blist'); if (bl) bl.scrollTop = st;
}

function help() {
  GUIDE.about(C, { title: 'Как шрифты попадают на читалку', art: pathAnim('fonts'), chapter: 'fonts', lines: [
    'Шрифт меняет вид текста в книгах на читалке. В программе уже есть 6 шрифтов, проверенных на читалках. Можно добавить свои - файлы TTF или OTF.',
    'Выберите шрифт слева - справа будет видно, как с ним выглядит страница книги, и подойдёт ли он читалке.',
    'Нажмите «В очередь на читалку», затем запишите очередь (вверху справа, «На читалку»). На читалке откройте книгу → настройки чтения → «Шрифт» - он будет в списке. Если нет - перезагрузите читалку.',
    'Убрать шрифт с читалки - через меню «…» у шрифта. Копия сохранится на компьютере, в «Бэкапах».',
  ] });
}
