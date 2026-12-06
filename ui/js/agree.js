// 1.21: соглашение при первом запуске (и один раз после обновления): всё - на свой страх и риск, что проверено и что нет.
// Ответ хранится в настройках: agreed = AGREE (при изменении текста номер растёт - спросим снова).
import { call } from './api.js';
import { h, dialog, maidy } from './ui.js';

export const AGREE = 1;
export const AGREE_LINES = [
  ['Что делает программа', 'InkMaiden записывает на читалку книги, мангу, заставки, иконку сна и шрифты, меняет рабочий стол и может разложить файлы на читалке по папкам.'],
  ['На свой страх и риск', 'Всё это вы делаете на свой страх и риск. Перед заменой программа сохраняет копии на компьютере («Бэкапы»), но полной гарантии нет: держите копии важных книг и заметок.'],
  ['Что проверено', 'Автор проверил программу на своих читалках PocketBook с обычной (заводской) оболочкой - там всё работает.'],
  ['Что не гарантируется', 'Работа со сторонними оболочками (например, KOReader) не гарантируется. Новые модели PocketBook Verta автор ещё не изучил - с ними тоже возможны ошибки.'],
  ['Как есть', 'Программа бесплатная и даётся «как есть». Если что-то пошло не так - напишите автору на GitHub и опишите, что случилось.'],
];
/** текст соглашения - один для окна при запуске и для «Настройки» */
export const agreeText = () => h('div', { class: 'agree-list' }, AGREE_LINES.map(([t, s]) => h('div', { class: 'agree-i' }, h('b', {}, t), h('p', {}, s))));

/** показать, пока не согласятся; «Закрыть программу» - выйти. true - согласие получено (или было раньше) */
export async function agree(ctx) {
  if ((ctx.config || {}).agreed >= AGREE) return true;
  for (;;) {
    const r = await dialog(close => {
      const cb = h('input', { type: 'checkbox', autofocus: true });
      const ok = h('button', { class: 'btn primary', disabled: true, onclick: () => close('yes') }, 'Согласен, продолжить');
      cb.onchange = () => { ok.disabled = !cb.checked; };
      return h('div', { class: 'dlg agree-dlg' },
        h('div', { class: 'mz-head' }, maidy('ask', 'mz-bob'), h('div', {}, h('h2', {}, 'Прежде чем начать'),
          h('p', { class: 'hint', style: { margin: 0 } }, 'Прочитайте, пожалуйста, - это займёт минуту.'))),
        agreeText(),
        h('label', { class: 'check agree-cb' }, cb, 'Я прочитал(а) и согласен(на) работать с программой на этих условиях'),
        h('div', { class: 'dlg-foot' }, h('button', { class: 'btn quiet', onclick: () => close('exit') }, 'Закрыть программу'), ok));
    });
    if (r === 'yes') { await ctx.set('agreed', AGREE).catch(() => {}); return true; }
    if (r === 'exit') { await call('app_exit').catch(() => {}); return false; }
  }
}
