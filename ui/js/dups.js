// 1.22: окно «Повторы» - на читалке и в библиотеке на компьютере.
// Группы по книгам; программа сама отмечает лишнее (кроме «похоже» - там решает человек); файлы из «Не трогать» под замком.
// Убрать: с читалки - копия в «Бэкапы», на компьютере - в корзину.
import { call } from './api.js';
import { h, dialog, icon, size, plural, toast } from './ui.js';

const KIND = { same: ['точная копия', 'Одинаковые файлы под разными именами'], format: ['другой формат', 'Та же книга в разных форматах'], similar: ['похоже - проверьте сами', 'Те же автор и название, но файлы разные: может быть другое издание или перевод'] };
const FILT = [['all', 'Все'], ['same', 'Точные копии'], ['format', 'Другой формат'], ['similar', 'Похоже']];

/** где лежит лишнее после «Убрать» - одной строкой для подписи и подтверждения */
const whereTo = reader => reader ? 'копия - в «Бэкапы» на компьютере, с читалки файл убирается' : 'в корзину Windows - оттуда можно вернуть';

/**
 * opts: { title, reader: bool, load: () => Promise<Report>, remove: rels => Promise<{removed, failed}|number>, onDone }
 * Report: { groups: [{ kind, title, author, items: [{rel, size, format, cover, progress, kept}], keep, extra: [i] }], extra, bytes }
 */
export async function dupsDialog(opts) {
  let R = null, err = null, f = 'all', busyRm = false;
  let marks = new Map(); // группа → Set индексов «убрать»
  const load = async () => {
    try { R = await opts.load(); err = null; marks = new Map(R.groups.map((g, gi) => [gi, new Set(g.extra)])); } catch (e) { err = String(e); }
  };
  await load();
  return dialog(close => {
    const box = h('div', { class: 'dlg dups-dlg' });
    const picked = () => { const out = []; if (!R) return out; R.groups.forEach((g, gi) => (marks.get(gi) || new Set()).forEach(i => out.push(g.items[i]))); return out; };
    const draw = () => {
      if (err) return box.replaceChildren(h('h2', {}, opts.title), h('p', { class: 'err' }, err), h('div', { class: 'dlg-foot' }, h('span', { class: 'grow' }), h('button', { class: 'btn', onclick: () => close() }, 'Закрыть')));
      const G = R.groups.map((g, gi) => [g, gi]).filter(([g]) => f === 'all' || g.kind === f);
      const P = picked(), bytes = P.reduce((a, x) => a + (x.size || 0), 0);
      const cnt = k => R.groups.filter(g => k === 'all' || g.kind === k).length;
      // полная перерисовка: место в списке и фокус сохраняем, иначе список прыгает к началу (сменили отбор - тогда с начала)
      const old = box.querySelector('.dups-list'), top = old && box.dataset.f === f ? old.scrollTop : 0;
      const fa = document.activeElement && box.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
      box.dataset.f = f;
      const dl = box.closest('dialog'), dst = dl ? dl.scrollTop : 0;
      box.replaceChildren(...[
        h('h2', {}, opts.title),
        R.groups.length ? h('p', { class: 'hint', style: { margin: '-4px 0 0' } }, `${R.groups.length} ${plural(R.groups.length, 'книга', 'книги', 'книг')} в нескольких копиях · отмечено лишнее: ${P.length} ${plural(P.length, 'файл', 'файла', 'файлов')}, ${size(bytes)}`) : null,
        R.groups.length ? h('div', { class: 'dups-flt', role: 'group', 'aria-label': 'Какие повторы показать' }, FILT.filter(([k]) => k === 'all' || cnt(k)).map(([k, t]) =>
          h('button', { type: 'button', class: 'pill' + (f === k ? ' on' : ''), 'aria-pressed': String(f === k), onclick: () => { f = k; draw(); } }, `${t} ${cnt(k)}`))) : null,
        R.groups.length ? h('div', { class: 'dups-list' }, G.map(([g, gi]) => group(g, gi))) :
          h('div', { class: 'dups-empty' }, h('span', { html: icon('check') }), h('b', {}, 'Повторов нет'), h('small', {}, 'Каждая книга - в одном экземпляре.')),
        h('div', { class: 'dlg-foot' },
          h('small', { class: 'hint grow', style: { margin: 0 } }, P.length ? `Лишнее: ${whereTo(opts.reader)}.` : ''),
          h('button', { class: 'btn', onclick: () => close() }, 'Закрыть'),
          R.groups.length ? h('button', { class: 'btn primary', disabled: !P.length || busyRm, onclick: rm }, h('span', { html: icon('trash') }),
            busyRm ? 'Убираю…' : `Убрать лишние (${P.length} ${plural(P.length, 'файл', 'файла', 'файлов')}, ${size(bytes)})`) : null)].filter(x => x != null));
      const nl = box.querySelector('.dups-list'); if (nl && top) nl.scrollTop = top;
      if (dl && dst) dl.scrollTop = dst;
      if (fa) { const el = [...box.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === fa); if (el) el.focus({ preventScroll: true }); }
    };
    const group = (g, gi) => {
      const m = marks.get(gi);
      return h('section', { class: 'dups-g' },
        h('div', { class: 'dups-gh' }, h('b', {}, [g.author, g.title].filter(Boolean).join(' - ') || g.items[0].rel), h('span', { class: 'chip dups-k ' + g.kind, title: KIND[g.kind][1] }, KIND[g.kind][0]),
          h('small', { class: 'grow' }, `${g.items.length} ${plural(g.items.length, 'файл', 'файла', 'файлов')}`)),
        g.items.map((x, i) => {
          const on = m.has(i), keep = !on && !x.kept && i === g.keep && g.kind !== 'similar';
          return h('label', { class: 'dups-f' + (on ? ' on' : '') + (keep ? ' keep' : '') + (x.kept ? ' lock' : ''), title: x.kept ? 'Папка «Не трогать» - программа этот файл не убирает' : '' },
            h('input', { type: 'checkbox', checked: on, disabled: x.kept, 'aria-label': `Убрать ${x.rel}`, onchange: e => { e.target.checked ? m.add(i) : m.delete(i); draw(); } }),
            h('span', { class: 'dups-ic', html: icon(/^(cbz|cbr|rar|zip|cb7|7z)$/.test(x.format) ? 'comics' : 'books') }),
            h('span', { class: 'dups-n' }, h('b', {}, x.rel), h('small', {}, [String(x.format || '').toUpperCase(), size(x.size), x.cover ? 'с обложкой' : null, x.progress != null ? (x.progress >= 100 ? 'прочитана' : `читается, ${x.progress} %`) : null, x.kept ? 'папка «Не трогать»' : null].filter(Boolean).join(' · '))),
            x.kept ? h("span", { class: "chip mute" }, h("span", { html: icon("lock") }), "не трогаю")
              : on ? h('span', { class: 'chip warn' }, 'лишняя')
              : keep ? h("span", { class: "chip new" }, "оставить")
              : g.kind !== 'similar' ? h('button', { type: 'button', class: 'btn quiet sm', title: 'Оставить эту, остальные отметить лишними', onclick: e => { e.preventDefault(); m.clear(); g.items.forEach((y, j) => { if (j !== i && !y.kept) m.add(j); }); g.keep = i; draw(); } }, 'Оставить эту') : h('span'));
        }));
    };
    const rm = async () => {
      const P = picked(); if (!P.length) return;
      const ok = await dialog(c2 => h('div', { class: 'dlg' }, h('h2', {}, `Убрать ${P.length} ${plural(P.length, 'файл', 'файла', 'файлов')}?`),
        h('p', {}, opts.reader ? 'Сначала копия каждого файла ляжет в «Бэкапы» на компьютере, потом файл уберётся с читалки. Книги, которые вы оставляете, и место чтения в них не меняются.' : 'Файлы уйдут в корзину Windows - оттуда их можно вернуть.'),
        h('div', { class: 'dlg-foot' }, h('span', { class: 'grow' }), h('button', { class: 'btn', onclick: () => c2(false) }, 'Отмена'), h('button', { class: 'btn primary', autofocus: true, onclick: () => c2(true) }, 'Убрать'))));
      if (!ok) return;
      busyRm = true; draw();
      try {
        const r = await opts.remove(P.map(x => x.rel));
        const n = typeof r === 'number' ? r : r.removed, bad = (r && r.failed) || [];
        toast(bad.length ? `Убрано ${n}, не получилось ${bad.length}: ${bad[0].error}` : `Убрано ${n} ${plural(n, 'файл', 'файла', 'файлов')}${opts.reader ? ' - копии в «Бэкапах»' : ' - они в корзине'}`);
        await load(); opts.onDone && opts.onDone();
      } catch (e) { toast(String(e)); }
      busyRm = false; draw();
    };
    draw();
    return box;
  });
}
