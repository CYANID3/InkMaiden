// «На читалку»: единственное место, откуда что-либо записывается на читалку. Общий для всех разделов список,
// свой у каждой читалки, хранится в Config.json (ключ «queue»; раздел в коде по-прежнему называется uploads).
// Пункт - файл или папка на компьютере и папка на читалке (путь от корня), или действие с читалкой:
//   sleep - поставить иконку сна из «Моих работ», sleep-restore - вернуть иконку из копии или стандартную,
//   diag - поставить модуль диагностики, diag-remove - убрать его,
//   desktop - изменения рабочего стола (plan), desktop-restore - рабочий стол из копии или заводской (stamp),
//   fonts-remove - убрать шрифт с читалки (work - семейство, files - имена файлов в system/fonts; копия - на компьютер).
// Разделы готовят данные и добавляют их сюда одной кнопкой «На читалку»; переносит и применяет - только этот раздел.
import { h, icon, toast, working, dialog, maidy } from './ui.js';

export const ACTIONS = new Set(['sleep', 'sleep-restore', 'diag', 'diag-remove', 'desktop', 'desktop-restore', 'fonts-remove']);
const subs = new Set();
const all = ctx => Object.assign({}, ctx.config.queue);
export const list = (ctx, id = (ctx.cur() || {}).id) => (all(ctx)[id] || []);
export const onChange = f => { subs.add(f); return () => subs.delete(f); };
const save = async (ctx, id, items) => { const q = all(ctx); q[id] = items; await ctx.set('queue', q); subs.forEach(f => { try { f(); } catch (e) { console.error(e); } }); };

/** «На читалку» без единой читалки: объяснить и ничего не добавлять (готовое остаётся в «Готовом» без читалки) */
async function needReader() {
  await dialog(close => h('div', { class: 'dlg' }, h('div', { class: 'mz-head' }, maidy('usb', 'mz-bob'), h('div', {},
    h('h2', {}, 'Сначала подключите читалку'),
    h('p', { style: { margin: 0 } }, 'Соедините PocketBook с компьютером кабелем USB и выберите на ней «Связь с ПК» - я её узнаю, и запись на читалку заработает. Всё подготовленное останется на месте.'))),
    h('div', { class: 'dlg-foot' }, h('button', { class: 'btn primary', onclick: () => close() }, 'Понятно'))));
  return false;
}
/** добавить: [{ src, dst, kind, label, … }] - повторы (тот же исходник в ту же папку, то же действие) не дублируются */
export async function add(ctx, items, { quiet = false } = {}) {
  const d = ctx.cur(); if (!d) { await needReader(); return 0; }
  const cur = list(ctx, d.id);
  const key = x => ACTIONS.has(x.kind) ? `${x.kind}|${x.work || x.stamp || ''}` : `${String(x.src).toLowerCase()}|${String(x.dst).toLowerCase()}`;
  // одно действие одного вида с иконкой сна: новое заменяет прежнее (поставится то, что выбрано последним)
  const one = new Set(items.filter(x => x.kind === 'sleep' || x.kind === 'sleep-restore').length ? ['sleep', 'sleep-restore'] : []);
  const diag = new Set(items.filter(x => x.kind === 'diag' || x.kind === 'diag-remove').length ? ['diag', 'diag-remove'] : []);
  // рабочий стол: последние изменения или возврат заменяют прежние (в плане - все правки сразу)
  const desk = new Set(items.filter(x => x.kind === 'desktop' || x.kind === 'desktop-restore').length ? ['desktop', 'desktop-restore'] : []);
  // тот же файл уже ждёт, а теперь его просят перезаписать нарочно - пометить имеющийся пункт
  const forced = new Set(items.filter(x => x.force).map(key));
  const kept = cur.filter(x => !one.has(x.kind) && !diag.has(x.kind) && !desk.has(x.kind)).map(x => forced.has(key(x)) && !x.force ? { ...x, force: true } : x);
  const have = new Set(kept.map(key));
  const fresh = items.filter(x => (x.src || ACTIONS.has(x.kind)) && !have.has(key(x))).map(x => ({ ...x, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, added: Date.now() / 1000 | 0 }));
  const changed = fresh.length || kept.length !== cur.length || kept.some((x, i) => x !== cur[i]);
  if (changed) await save(ctx, d.id, [...kept, ...fresh]);
  if (!quiet) toast(fresh.length ? `Добавлено в очередь на читалку: ${fresh.length}` : 'Это уже есть в очереди на читалку');
  return fresh.length;
}
export const remove = (ctx, ids) => save(ctx, ctx.cur().id, list(ctx).filter(x => !ids.includes(x.id)));
export const updateMany = (ctx, ids, patch) => save(ctx, ctx.cur().id, list(ctx).map(x => ids.includes(x.id) ? { ...x, ...patch } : x));
/** вернуть список как был (для «Отменить») */
export const restore = (ctx, items) => save(ctx, ctx.cur().id, items);
export const clear = ctx => save(ctx, ctx.cur().id, []);

/** 1.19.41 (Этап 4, решение 3.4): добавить в очередь и остаться в разделе. Сообщение внизу говорит, сколько
    добавлено, и даёт «Открыть» - страницу «На читалку»; число на кнопке вверху справа растёт. */
let told = 0;
export async function addAndGo(ctx, items) {
  if (!ctx.cur()) return needReader();
  const n = await add(ctx, items, { quiet: true }); told = Date.now();
  tellAdded(ctx, n);
}
function tellAdded(ctx, n) {
  toast(n ? `Добавлено в очередь на читалку: ${n}` : 'Это уже есть в очереди на читалку', 6000, { label: 'Открыть', run: () => ctx.show('uploads') });
}

/** запись на читалку закончилась: разделы сверяют «на читалке» сразу, а не через 15-30 с */
const writtenSubs = new Set();
export const onWritten = fn => { writtenSubs.add(fn); return () => writtenSubs.delete(fn); };
export const written = () => writtenSubs.forEach(f => { try { f(); } catch (e) { console.error(e); } });

/**
 * Главная кнопка раздела - одна и та же везде, справа в нижней панели: «На читалку» (добавить в очередь на читалку и перейти).
 * prepare() добавляет готовое этого раздела в список (вернуть false - остаться в разделе); без prepare - просто переход.
 * Число на кнопке - сколько пунктов уже ждёт.
 */
export function applyButton(ctx, prepare, { title, label } = {}) {
  const n = h('i', { class: 'n' });
  let was = null;
  // 1.19.38: кнопка, которую перерисовка раздела убрала со страницы, сама отписывается при следующем изменении
  // очереди (раньше «Книги», «Комиксы», «Рабочий стол» и «Страница читалки» копили подписки при каждой перерисовке)
  let shown = false;
  const draw = () => { if (btn && btn.isConnected) shown = true; else if (shown) { off(); return; }
    const k = ctx.cur() ? list(ctx).length : 0; n.textContent = k || ''; n.hidden = !k;
    if (was != null && k > was) { n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump'); } was = k; };
  const btn = h('button', { class: 'btn apply', title: title || (prepare ? 'Добавить готовое в очередь на читалку. Записать - на странице «На читалку» вверху справа' : 'Открыть «На читалку» - всё, что ждёт записи'),
    onclick: async () => { if (!ctx.cur()) return needReader(); if (!prepare) return ctx.show('uploads');
      btn.disabled = true; const back = working(btn, 'Готовлю…'), was = list(ctx).length, t0 = Date.now();
      try { if ((await prepare()) === false) return; const k = list(ctx).length - was; if (told < t0) tellAdded(ctx, Math.max(0, k)); }
      catch (e) { toast(String(e.message || e)); } finally { back(); btn.disabled = false; } } },
    // без prepare кнопка только переходит в очередь на читалку - так и подписана, чтобы не путать с «На читалку» (добавить и перейти)
    h('span', { html: icon('apply') }), label || (prepare ? 'В очередь на читалку' : 'Открыть «На читалку»'), n);
  let off = () => {}; draw(); off = onChange(draw); btn._off = off;
  return btn;
}

/** скорость прошлых загрузок (байт/с) - для оценки времени; по умолчанию ~8 МБ/с (USB 2.0 на флеш-память читалки) */
export const speed = ctx => ctx.config.uploadSpeed || 8 * 1024 * 1024;
export async function learnSpeed(ctx, bytes, secs) {
  if (bytes < 2 * 1024 * 1024 || secs < 1) return;
  const v = bytes / secs, old = ctx.config.uploadSpeed;
  await ctx.set('uploadSpeed', old ? Math.round(old * 0.6 + v * 0.4) : Math.round(v));
}
