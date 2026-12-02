// Связь окна с программой на Rust. Внутри InkMaiden - команды Tauri; в обычном браузере - проверочные данные (dev/mock.js),
// чтобы интерфейс можно было открыть и проверить без сборки.
const T = window.__TAURI__;
let mock = null;
async function getMock() { if (!mock) mock = await import('../../dev/mock.js'); return mock; }


export async function call(cmd, args = {}) {
  const w = WRITES.has(cmd); if (w) writing(1);
  try {
    if (T) return await T.core.invoke(cmd, args);
    return await (await getMock()).call(cmd, args);
  } catch (e) { throw human(e); }
  finally { if (w) writing(-1); }
}

/* Защита от закрытия посреди записи: пока идёт запись на читалку или в папки, программа знает об этом,
 * и крестик спрашивает «Остановить и закрыть?». Отметка снимается через 1,5 с тишины - книги и тома
 * пишутся по одной, и между ними окно не должно «забывать», что работа идёт. */
const WRITES = new Set(['queue_run', 'books_process', 'comics_run', 'desktop_apply', 'desktop_restore', 'desktop_icon_save',
  'sleep_install', 'sleep_restore', 'works_save', 'apps_import', 'backups_restore_book', 'copy_files', 'ready_remove', 'diag_install', 'diag_remove', 'update_install']);
let inFlight = 0, busyOn = false, offT = 0;
function writing(d) {
  inFlight += d; clearTimeout(offT);
  if (inFlight > 0 && !busyOn) { busyOn = true; if (T) T.core.invoke('app_busy', { on: true }).catch(() => {}); }
  if (inFlight === 0 && busyOn) offT = setTimeout(() => { busyOn = false; if (T) T.core.invoke('app_busy', { on: false }).catch(() => {}); }, 1500);
}
export const isWriting = () => busyOn;

/* Ошибки системы - человеческими словами: что случилось и что делать. Подробности (код Windows) - только в консоль.
 * Своё начало сообщения («Не удалось записать книгу.pdf») остаётся, меняется только системная часть. */
const RULES = [
  [/\(os error 5\)|access is denied|отказано в доступе/i, 'Нет доступа к файлу или папке. Закройте программы, которые могут его использовать, или выберите другую папку.'],
  [/\(os error 32\)|being used by another process|занят другим процессом/i, 'Файл занят другой программой. Закройте её и попробуйте ещё раз.'],
  [/\(os error (112|39)\)|not enough space|no space left|недостаточно места/i, 'Не хватает места на диске. Освободите место и попробуйте ещё раз.'],
  [/\(os error (21|31|433|1117|1167)\)|device is not ready|device does not recognize|устройство не готово|устройство не подключено/i, 'Читалка не отвечает. Проверьте кабель и подключите её снова.'],
  [/\(os error (2|3)\)|cannot find the (file|path)|не удается найти указанный (файл|путь)|no such file or directory/i, 'Файл или папка не найдены: возможно, их переместили, или читалку отключили.'],
  [/\(os error 123\)|filename, directory name, or volume label syntax|синтаксическая ошибка в имени файла/i, 'В имени файла есть недопустимые знаки.'],
  [/\(os error 145\)|directory is not empty|папка не пуста/i, 'Папка не пустая.'],
];
function human(e) {
  const msg = String(e && e.message || e || '');
  for (const [re, text] of RULES) {
    if (!re.test(msg)) continue;
    console.warn('[InkMaiden] ошибка системы:', msg);
    // начало до системной части (до последнего «:»), если оно своё - по-русски
    const m = msg.match(/^(.*?[а-яё][^:]*):\s/i), lead = m && !re.test(m[1]) ? m[1].replace(/[.\s]+$/, '') : '';
    // тем же видом, что пришло (у Tauri - строка): иначе в сообщениях появилось бы «Error: …»
    const out = lead ? `${lead}. ${text}` : text;
    return e instanceof Error ? new Error(out) : out;
  }
  return e;
}

/** открыть страницу в браузере (страница выпусков на GitHub) */
export async function openUrl(url) {
  if (T) return T.core.invoke('plugin:opener|open_url', { url });
  window.open(url, '_blank');
}

export async function on(event, cb) {
  if (T) return T.event.listen(event, e => cb(e.payload));
  return (await getMock()).on(event, cb);
}

export async function pickFolder(title, defaultPath) {
  if (T) return T.core.invoke('plugin:dialog|open', { options: { directory: true, title, defaultPath: defaultPath || undefined } });
  return (await getMock()).pickFolder();
}

/** выбрать файлы (несколько) */
export async function pickFiles(title, defaultPath) {
  if (T) { const r = await T.core.invoke('plugin:dialog|open', { options: { multiple: true, title, defaultPath: defaultPath || undefined } }); return r ? (Array.isArray(r) ? r : [r]) : []; }
  return window.__mockFiles || ['C:\\Загрузки\\Пикник на обочине.fb2', 'C:\\Загрузки\\Аудио\\Глава 1.mp3'];
}

export async function openPath(path) {
  if (T) return T.core.invoke('open_folder', { path });
}

// перетаскивание папки в окно
export function onDrop(cb, hover) {
  if (T) {
    T.event.listen('tauri://drag-enter', () => hover(true));
    T.event.listen('tauri://drag-leave', () => hover(false));
    T.event.listen('tauri://drag-drop', e => { hover(false); const p = e.payload && e.payload.paths; if (p && p.length) cb(p); });
  } else {
    addEventListener('dragover', e => { e.preventDefault(); hover(true); });
    addEventListener('dragleave', () => hover(false));
    addEventListener('drop', e => { e.preventDefault(); hover(false); cb([window.__mockDrop || 'C:\\Комиксы\\Пример']); });
  }
}
