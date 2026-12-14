// Мелкие помощники интерфейса InkMaiden: создание элементов, размеры по-русски, уведомления, окна.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// разметка из строк (значки SVG) разбирается один раз, дальше - копия готового (в длинных списках их сотни)
const TPL = new Map();
function fromHtml(el, v) {
  let t = TPL.get(v);
  if (!t) { t = document.createElement('template'); t.innerHTML = v; if (TPL.size < 400 && v.length < 4000) TPL.set(v, t); }
  el.append(t.content.cloneNode(true));
}
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') fromHtml(el, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    else el.setAttribute(k, v === true ? (k.startsWith('aria-') ? 'true' : '') : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}

// заменить содержимое, пропуская пустые части (null/false)
// при перерисовке страницы списки и панели остаются прокрученными там же, где были
const SCROLLERS = '.blist, .ready-list, .inspector, .split > .side, .sbody, .snav, .up-list, .page-body';
export const fill = (el, ...kids) => {
  const page = el.classList && el.classList.contains('page');
  const keep = page ? [...el.querySelectorAll(SCROLLERS)].map(x => [x.className, x.scrollTop]) : null;
  el.replaceChildren(...kids.flat().filter(c => c != null && c !== false));
  if (keep && keep.some(([, t]) => t)) { const now = [...el.querySelectorAll(SCROLLERS)];
    keep.forEach(([c, t], i) => { const x = now[i]; if (t && x && x.className.split(' ')[0] === c.split(' ')[0]) x.scrollTop = t; }); }
};
export const inch = x => `${String(Math.round(x * 10) / 10).replace('.', ',')}″`;

export function size(b) {
  // число и единица - через неразрывный пробел: «5 МБ» не разрывается переносом строки
  b = Math.max(0, b || 0); if (!b) return '0\u00a0Б'; const K = 1024, M = K * K, G = M * K;
  const s = b >= G ? (b / G).toFixed(1) + '\u00a0ГБ' : b >= 10 * M ? Math.round(b / M) + '\u00a0МБ' : b >= M ? (b / M).toFixed(1) + '\u00a0МБ' : Math.max(1, Math.round(b / K)) + '\u00a0КБ';
  return s.replace('.', ',');
}
export const plural = (n, a, b, c) => { const m = n % 10, d = n % 100; return m === 1 && d !== 11 ? a : m >= 2 && m <= 4 && (d < 12 || d > 14) ? b : c; };
export const pct = (a, b) => { const p = Math.round(100 * (1 - b / Math.max(1, a))); return p >= 0 ? `−${p} %` : `+${-p} %`; };

let tt = 0;
/* ---------- Мэйди - помощница InkMaiden. Позы: sit, hug, read, ask, sleep, cheer, peek, usb (ui/img/maidy/*.webp).
   Появляется только на пустых и «ждущих» экранах; движение - mz-bob / mz-busy / mz-breathe / mz-pop, выключается
   системной настройкой «уменьшить движение». */
export const maidy = (pose, cls = '', style = null) => h('div', { class: 'maidy ' + cls, style, 'aria-hidden': 'true' },
  h('img', { src: `img/maidy/${pose}.webp`, alt: '', draggable: 'false' }));
/** пустое место с Мэйди: картинка слева, заголовок, пояснение и кнопки справа */
export const mzEmpty = (pose, title, text, buttons = [], cls = '') => h('div', { class: 'mz-empty ' + cls },
  maidy(pose, pose === 'sleep' ? 'mz-breathe' : 'mz-bob'),
  h('div', { class: 'mz-text' }, h('b', {}, title), text ? h('p', {}, text) : null, buttons.filter(Boolean).length ? h('div', { class: 'mz-btns' }, ...buttons.filter(Boolean)) : null));
// настроение короткого сообщения → лицо Мэйди рядом
function mood(text) {
  const t = String(text).toLowerCase();
  if (/ошибк|не удалось|не получилось|не открыл|не найден|нет такой|не читается|неверн|не хватит|error/.test(t)) return 'ask';
  if (/отключ|подождите|позже|остановлено|ничего не|нечего/.test(t)) return 'sleep';
  if (/готово|сохранено|записано|скопировано|возвращен|добавлено|убрано|объединено|узнал|перенесено|^готов/.test(t)) return 'cheer';
  return 'hug';
}
/** короткое сообщение внизу; act = { label: 'Отменить', run } - кнопка для действия, которое можно отменить.
    Пока курсор над сообщением с кнопкой, оно не пропадает. */
export function toast(text, ms = 4200, act = null) {
  const t = $('#toast'); const m = mood(text);
  const hide = () => t.classList.remove('show', 'has-act');
  const btn = act ? h('button', { class: 't-act', type: 'button', onclick: () => { clearTimeout(tt); hide(); try { act.run(); } catch (e) { console.error(e); } } }, act.label) : null;
  t.replaceChildren(h('span', { class: 'mz-face', 'aria-hidden': 'true' }, h('img', { src: `img/maidy/${m}.webp`, alt: '' })), h('span', { class: 'mz-msg' }, text), ...(btn ? [btn] : []));
  t.classList.toggle('has-act', !!act); t.classList.add('show');
  const arm = () => { clearTimeout(tt); tt = setTimeout(hide, act ? Math.max(ms, 6000) : ms); };
  t.onmouseenter = act ? () => clearTimeout(tt) : null; t.onmouseleave = act ? arm : null;
  arm();
}
/** кнопка «идёт работа»: кружок вместо значка, текст-глагол, повторно не нажать. Возвращает «вернуть как было». */
export function working(btn, text) {
  if (!btn) return () => {};
  const keep = [...btn.childNodes], was = btn.disabled;
  btn.classList.add('working'); btn.setAttribute('aria-busy', 'true');
  if (text) { const ic = keep.find(n => n.nodeType === 1 && (n.tagName === 'SVG' || n.querySelector?.('svg'))); btn.replaceChildren(...(ic ? [ic] : []), text); }
  return () => { if (!btn.isConnected) return; btn.classList.remove('working'); btn.removeAttribute('aria-busy'); btn.replaceChildren(...keep); btn.disabled = was; };
}

/** «Защита от дураков» у поля ввода: check(значение) -> null или «что не так - что сделать».
 *  Поле оборачивается в .field, при ошибке - красная рамка и подсказка под полем (с иконкой), кнопка ok выключается.
 *  Возвращает обёртку; box.check() - проверить сейчас (true - всё в порядке). */
export function guard(inp, check, { hint = '', ok = null, el = null } = {}) {
  const note = h('small', { 'aria-live': 'polite' }, hint);
  const box = h('div', { class: 'field' }, el || inp, note);
  const run = () => { const m = check(inp.value.trim());
    box.classList.toggle('invalid', !!m); inp.setAttribute('aria-invalid', m ? 'true' : 'false');
    if (m) { note.innerHTML = icon('alert'); note.append(m); } else note.textContent = hint;
    if (ok) ok.disabled = !!m; return !m; };
  inp.addEventListener('input', run); box.check = run;
  return box;
}
/** имя файла или папки для Windows и читалки */
export const nameProblem = (v, what = 'название') => !v ? `Пусто - введите ${what}.`
  : /[\\/:*?"<>|]/.test(v) ? 'Нельзя знаки \\ / : * ? " < > | - уберите их.'
  : /[. ]$/.test(v) ? 'Не ставьте точку или пробел в конце - Windows такое имя не примет.' : null;
/** версия прошивки: U743K3.6.10.2433, 6.10.2433 (пусто - можно) */
export const firmwareProblem = v => !v || /^(U[0-9A-Z]{3,8}\.)?\d+(\.\d+){1,3}$/i.test(v) ? null : 'Похоже не на версию. Посмотрите на читалке: Настройки → Об устройстве → Программное обеспечение, например U743K3.6.10.2433.';
/** путь на читалке: Books/Новое */
export const readerPathProblem = v => !v ? null : /^[a-z]:|^[\\/]/i.test(v) ? 'Нужен путь от корня читалки, без буквы диска, например Books/Новое.'
  : /[:*?"<>|]/.test(v) ? 'Нельзя знаки : * ? " < > | - уберите их.' : /(^|[\\/])\.\.([\\/]|$)/.test(v) ? 'Нельзя «..» - укажите папку прямо.' : null;

export function dialog(build) {
  const d = h('dialog'); document.body.append(d);
  return new Promise(res => {
    // 1.19.38: окно уходит так же плавно, как появилось (раньше исчезало рывком); ответ - сразу, без ожидания анимации
    let gone = false;
    const close = v => { if (gone) return; gone = true; res(v);
      const end = () => { d.close(); d.remove(); };
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return end();
      d.classList.add('closing'); d.addEventListener('animationend', end, { once: true }); setTimeout(end, 260); };
    const body = build(close); d.append(body);
    // 1.21.2: крестик закрытия сверху справа - у всех окон, кроме соглашения (его нужно принять или закрыть программу)
    if (body && body.classList && body.classList.contains('dlg') && !body.classList.contains('agree-dlg') && !body.classList.contains('no-x'))
      d.append(h('button', { class: 'dlg-x', type: 'button', title: 'Закрыть (Esc)', 'aria-label': 'Закрыть', onclick: () => close(null), html: icon('close') }));
    d.addEventListener('cancel', e => { e.preventDefault(); close(null); }); d.showModal();
  });
}

export const icon = name => {
  const p = {
    page: '<rect x="4.5" y="3" width="15" height="18" rx="2.5"/><path d="M4.5 11h15M12 3v8M10.5 11 9 21"/>',
    comics: '<rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/>',
    books: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
    readers: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><rect x="8.5" y="5.5" width="7" height="10" rx=".8"/><path d="M11 18.5h2"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.6"/><path d="M12 16.8v.2"/>',
    wand: '<path d="M4 20L14.5 9.5"/><path d="M13 8l3 3"/><path d="M17 3v3M15.5 4.5h3M20 9v2M19 10h2M10 3v2M9 4h2"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    wallpaper: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9.5" r="1.8"/><path d="M4 18l5.5-5.5 3.5 3.5 2.5-2.5L20 18"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    // 1.21.3: штекер USB с кабелем (прежний трезубец походил на якорь)
    usb: '<rect x="8" y="2.5" width="8" height="6" rx="1"/><path d="M10.5 5.2h.01M13.5 5.2h.01"/><path d="M6.5 8.5h11v4.5a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3z"/><path d="M12 16v5.5"/>',
    upload: '<path d="M12 3.5v10.5M7.5 9.5L12 14l4.5-4.5"/><path d="M4 13.5v4A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-4"/>',
    plug: '<rect x="3" y="2.5" width="10" height="14" rx="2"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3.5" opacity=".55"/><path d="M8 16.5v1.8c0 1.5 1 2.7 2.6 2.7h5c1.6 0 2.4-1 2.4-2.6V14"/><rect x="16" y="9.5" width="4" height="4.5" rx="1"/><path d="M17.3 9.5V7.5h1.4v2"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    compare: '<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/>',
    // «На читалку»: стрелка внутрь читалки
    apply: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M12 7v7M9 11.5l3 3 3-3"/><path d="M10.5 18.5h3"/>',
    // «Рабочий стол»: сетка значков
    grid: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    pause: '<path d="M9 6v12M15 6v12" stroke-width="2.2"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    // «Безопасно извлечь»: треугольник над чертой, как на клавише извлечения
    eject: '<path d="M12 5.5l6.5 7.5h-13z"/><path d="M5.5 17.5h13"/>',
    replay: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
    inbox: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9.5 13.5 12 16l2.5-2.5"/>',
    ready: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="m9 13 2 2 4-4"/>',
    map: '<path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5 9 4z"/><path d="M9 4v13M15 6.5v13"/>',
    arrow: '<path d="M5 12h13M13 6l6 6-6 6"/>',
    filter: '<path d="M4 5h16l-6 8v5l-4 2v-7z"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" stroke-width="2.2"/>',
    italic: '<path d="M10 5h8M6 19h8M14 5l-4 14" stroke-width="2"/>',
    // буквы «Аа»: раздел «Шрифты»
    type: '<path d="M1.5 19 7 5l5.5 14"/><path d="M3.6 14h6.8"/><circle cx="17.6" cy="15.85" r="3.25"/><path d="M20.85 12.6V19"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4"/><path d="M12 17v.2"/>',
    pc: '<rect x="3" y="4.5" width="18" height="12" rx="1.8"/><path d="M8.5 20h7M12 16.5V20"/>',
    // 1.22: замок («Не трогать») и две книги одна на другой («Повторы»)
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    dups: '<rect x="8" y="3" width="12" height="15" rx="2"/><path d="M5 7v12a2 2 0 0 0 2 2h9"/>',
    trash: '<path d="M4 7h16"/><path d="M9.5 7V4.8h5V7"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
    left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  }[name] || '';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
};

export const date = sec => sec ? new Date(sec * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
export const dateTime = sec => sec ? new Date(sec * 1000).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
/** сколько длится: «меньше минуты», «12 мин», «2 ч 05 мин», «3 дн 4 ч» */
export function span(sec) {
  const s = Math.max(0, Math.floor(sec)); if (s < 60) return 'меньше минуты';
  const m = Math.floor(s / 60) % 60, hh = Math.floor(s / 3600) % 24, d = Math.floor(s / 86400);
  return d ? `${d} дн ${hh} ч` : hh ? `${hh} ч ${String(m).padStart(2, '0')} мин` : `${m} мин`;
}
/** элемент, текст которого сам обновляется раз в 30 с: live(t => `подключена ${span(t)}`, since) */
export function live(fmt, since) {
  const el = h('span', { class: 'live' }); el._fmt = () => fmt(Date.now() / 1000 - since); el.textContent = el._fmt(); return el;
}
setInterval(() => document.querySelectorAll('.live').forEach(el => { if (el._fmt) el.textContent = el._fmt(); }), 30000);

/* ---------------------------------------------------------------- единая индикация долгих операций */

/**
 * Строка прогресса: этап, проценты, полоса. value - 0…1, или < 0 / null - «идёт, сколько осталось неизвестно».
 * progress({ stage: 'Читаю книги', value: .4, detail: '200 из 500' })
 */
export function progress({ stage, value = -1, detail = '', compact = false } = {}) {
  const known = value != null && value >= 0;
  return h('div', { class: 'op' + (compact ? ' compact' : ''), role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'op-line' }, h('span', { class: 'op-spin', 'aria-hidden': 'true' }), h('b', {}, stage || 'Загрузка'),
      detail ? h('small', {}, detail) : null, known ? h('span', { class: 'op-pct' }, `${Math.floor(value * 100)} %`) : null),
    h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': known ? Math.round(value * 100) : null },
      h('i', { class: known ? '' : 'indet', style: { width: known ? `${Math.max(1, value * 100)}%` : '30%' } })));
}

/** заглушка «Загрузка» там, где результата ещё нет */
/** заглушка списка, пока идёт поиск файлов: серые строки вместо пустого места (без анимации при «меньше движения») */
export const skelRows = (n = 6) => h('div', { class: 'skel-list', 'aria-hidden': 'true' }, Array.from({ length: n }, () => h('div', { class: 'skel' }, h('i', { class: 'sq' }), h('i', { class: 'cv' }), h('div', { class: 'two' }, h('i'), h('i')), h('i'))));
export const loading = (text = 'Загрузка', detail, pose) => h('div', { class: 'loading-box' + (pose ? ' with-maidy' : '') }, pose ? maidy(pose, 'mz-breathe') : h('span', { class: 'op-spin', 'aria-hidden': 'true' }), h('b', {}, text), detail ? h('small', {}, detail) : null);

/**
 * Заблокировать часть окна на время операции: размыть, выключить, поверх - что происходит.
 * busy(el, 'Сохраняю книги…') - включить; busy(el, null) - снять.
 */
/**
 * Кнопка с выпадающим меню: вместо ряда редких кнопок - одна.
 * items: [{ label, hint, onClick } | { sep: 'Заголовок' } | элемент] ; opts: { cls, icon, title, align }
 */
export function menuButton(label, items, opts = {}) {
  const menu = h('div', { class: 'hist-menu' + (opts.align === 'left' ? ' left' : '') + (opts.up ? ' up' : ''), hidden: true, role: 'menu' });
  const btn = h('button', { class: 'btn ' + (opts.cls || ''), 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: opts.title || null,
    onclick: e => { e.stopPropagation(); toggle(e.detail === 0); } }, opts.icon ? h('span', { html: icon(opts.icon) }) : null, label ? h('span', { class: 'lbl' }, label) : null, h('span', { class: 'caret', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10l5 5 5-5"/></svg>' }));
  // меню открывается поверх всего окна (не обрезается краем списка) и само выбирает сторону: вниз или вверх
  // 1.19.38: меню и появляется, и уходит коротким затуханием (раньше - мгновенно в обе стороны)
  const close = () => { if (menu.hidden || menu.classList.contains('leaving')) return; btn.setAttribute('aria-expanded', 'false');
    removeEventListener('scroll', onScroll, true); removeEventListener('resize', close);
    const end = () => { menu.classList.remove('leaving'); menu.hidden = true; menu.remove(); wrap.append(menu); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return end();
    menu.classList.add('leaving'); setTimeout(end, 120); };
  const onScroll = e => { if (!menu.contains(e.target)) close(); };
  const place = () => {
    const r = btn.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, gap = 6, pad = 8;
    const w = Math.min(opts.width || (label ? 400 : 340), vw - pad * 2);
    Object.assign(menu.style, { position: 'fixed', width: `${w}px`, right: 'auto', bottom: 'auto', maxHeight: '' });
    const below = vh - r.bottom - gap - pad, above = r.top - gap - pad, hNeed = Math.min(menu.scrollHeight, 420);
    const up = opts.up ? above > 120 || above > below : hNeed > below && above > below;
    const room = Math.max(120, Math.min(420, up ? above : below));
    menu.style.maxHeight = `${room}px`;
    const left = opts.align === 'left' ? r.left : r.right - w;
    menu.style.left = `${Math.max(pad, Math.min(left, vw - w - pad))}px`;
    menu.style.top = up ? `${Math.max(pad, r.top - gap - Math.min(menu.scrollHeight, room))}px` : `${r.bottom + gap}px`;
  };
  const toggle = async kb => {
    if (!menu.hidden) return close();
    // пункты могут собираться не сразу (например, список копий с диска)
    const list = await (typeof items === 'function' ? items() : items);
    fill(menu, list.filter(Boolean).map(it => it instanceof Node ? it : it.sep != null ? h('div', { class: 'sep' }, it.sep)
      : h('button', { role: it.checked != null ? 'menuitemradio' : 'menuitem', 'aria-checked': it.checked != null ? String(!!it.checked) : null, title: it.title || null, disabled: !!it.disabled,
          class: (it.depth ? `lvl lvl-${Math.min(it.depth, 4)}` : '') || null, style: it.depth ? { paddingLeft: `${12 + 16 * Math.min(it.depth, 4)}px` } : null,
          onclick: () => { close(); it.onClick(); } }, it.side != null ? h('span', { class: 'mi-row' }, h('span', { class: 'mi-l' }, it.label), h('span', { class: 'mi-side' }, it.side)) : it.label, it.hint ? h('small', {}, it.hint) : null)));
    (btn.closest('dialog') || document.body).append(menu); menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); place();
    menu.classList.add('opening'); menu.addEventListener('animationend', () => menu.classList.remove('opening'), { once: true });
    // с клавиатуры - фокус на первый пункт; мышью - без рамки
    const f = menu.querySelector('button[aria-checked="true"]') || menu.querySelector('button'); if (f && kb) f.focus({ preventScroll: true });
    const cur = menu.querySelector('button[aria-checked="true"]'); if (cur) cur.scrollIntoView({ block: 'nearest' });
    setTimeout(() => { addEventListener('click', close, { once: true }); addEventListener('scroll', onScroll, { capture: true, passive: true }); addEventListener('resize', close); });
  };
  menu.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); btn.focus(); } });
  const wrap = h('div', { class: 'hist' }, btn, menu);
  return wrap;
}

/** выпадающий список в стиле меню (вместо системного <select>): уровни вложенности, отметка выбранного, те же отступы и состояния.
 * options: [{ value, label, hint, depth, sep }]. Значение - в data-value у обёртки; onChange(value). */
export function selectMenu({ value, options, onChange, label, title, cls = '', id = null, disabled = false, width = null, align = 'left', icon: ic = null }) {
  const cur = options.find(o => o.sep == null && String(o.value) === String(value)) || options.find(o => o.sep == null);
  const w = menuButton(cur ? (cur.short != null ? cur.short : cur.label) : '-', () => options.map(o => o.sep != null ? { sep: o.sep }
      : { label: o.label, hint: o.hint, side: o.side, depth: o.depth, checked: String(o.value) === String(cur && cur.value), disabled: o.disabled, onClick: () => onChange(o.value) }),
    { cls: 'select-btn ' + cls, title: title || label || null, align, width: width || 320, icon: ic });
  w.classList.add('select-menu'); if (id) w.id = id; w.dataset.value = cur ? String(cur.value) : '';
  const b = w.querySelector('button'); if (label) b.setAttribute('aria-label', label); if (disabled) b.disabled = true;
  return w;
}
/** мягкая блокировка: без размытия и подписи - элемент виден (например, ход сохранения), но нажать ничего нельзя */
export function lock(el, on = true) {
  if (!el) return el;
  el.classList.toggle('is-locked', !!on);
  if (el.tagName === 'BUTTON') el.disabled = !!on;
  if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert');
  return el;
}
// «5 из 10» в тексте - доля для полосы хода, иначе null
const prog = t => { const m = /(\d+)\s+из\s+(\d+)/.exec(String(t)); return m && +m[2] ? Math.min(1, +m[1] / +m[2]) : null; };
export function busy(el, text) {
  if (!el) return el;
  el.classList.toggle('is-busy', !!text);
  if (text) el.setAttribute('inert', ''); else el.removeAttribute('inert');
  el.setAttribute('aria-busy', text ? 'true' : 'false');
  if (text) el.dataset.busy = text; else delete el.dataset.busy;
  // по центру блока - Мэйди «несёт» стопку (как при записи на читалку) и что сейчас делается.
  // Блок перестраивается при каждом шаге - фаза движения берётся от часов, чтобы Мэйди не дёргалась
  const old = el.querySelector(':scope > .busy-ov'); if (old) old.remove();
  if (text) {
    const ph = -(performance.now() % 1100), ph2 = -(performance.now() % 1400);
    const m = maidy('hug', 'mz-busy'); m.querySelector('img').style.animationDelay = `${ph}ms`;
    el.append(h('div', { class: 'busy-ov', 'aria-hidden': 'true' }, h('div', { class: 'busy-card' }, m,
      h('div', {}, h('b', {}, text), prog(text) != null
        ? h('span', { class: 'busy-bar' }, h('i', { style: { width: `${Math.max(3, prog(text) * 100)}%` } }))
        : h('span', { class: 'busy-dots', style: { '--ph': `${ph2}ms` } }, h('i'), h('i'), h('i'))))));
  }
  return el;
}
