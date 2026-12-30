// One staff page for every service: the server describes the table, the page draws it.
import { $, el, api, attempt, onForm, toast, num } from './core.js';

const root = $('.staff');
const when = at => new Date(at).toLocaleString('ar-IQ-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
const table = (columns, rows) => el('div', { class: 'sheet' }, el('table', {},
  el('thead', {}, el('tr', {}, columns.map(c => el('th', { scope: 'col' }, c)))), el('tbody', {}, rows)));

async function login() {
  const { staff, demo } = await api('/staff/session');
  if (staff) return board();
  const form = el('form', { class: 'login' },
    el('h1', {}, 'دخول الموظف'),
    demo
      ? el('p', {}, 'هذه نسخة تجريبية مفتوحة. ادخل وجرّب عمل الموظف على بيانات افتراضية.')
      : el('label', { class: 'field' }, el('span', {}, 'مفتاح الدخول'), el('input', { name: 'key', type: 'password', required: true, autocomplete: 'current-password' })),
    el('button', { class: 'btn' }, demo ? 'ادخل كموظف تجريبي' : 'ادخل'),
    el('a', { href: '/' }, 'العودة إلى الموقع'));
  onForm(form, async data => { await api('/staff/login', data); await board(); });
  root.replaceChildren(form);
}

async function board() {
  const [data, log] = await Promise.all([api('/staff/board'), api('/staff/audit')]);
  const run = action => async event => {
    event.target.disabled = true;
    await attempt(async () => { await api(action.path, action.body ?? {}); toast('تم: ' + action.label); });
    await attempt(board);
  };
  const forms = (data.forms ?? []).map(f => {
    const form = el('form', { class: 'staff-form' }, f.fields.map(x => el('label', { class: 'field' }, el('span', {}, x.label),
      x.options
        ? el('select', { name: x.name }, x.options.map(([value, label]) => el('option', { value }, label)))
        : el('input', { name: x.name, type: x.type ?? 'text', required: true }))),
    el('button', { class: 'btn' }, f.submit));
    onForm(form, async values => { await api(f.path, values); toast('تم: ' + f.submit); await board(); });
    return [el('h2', {}, f.title), form];
  });
  root.replaceChildren(
    el('div', { class: 'staff-top' }, el('h1', {}, document.title.split('|')[0]),
      el('div', {}, el('a', { href: '/' }, 'الموقع'), ' \u00a0 ',
        el('button', { class: 'btn', onclick: () => attempt(async () => { await api('/staff/logout', {}); await login(); }) }, 'خروج'))),
    el('div', { class: 'stats' }, data.stats.map(s => el('div', {}, el('b', {}, typeof s.value === 'number' ? num(s.value) : s.value), s.label))),
    ...forms.flat(),
    el('h2', {}, 'المعاملات'),
    data.rows.length
      ? table([...data.columns, ''], data.rows.map(r => el('tr', { class: r.tone }, r.cells.map(c => el('td', {}, el('bdi', {}, String(c)))),
        el('td', {}, (r.actions ?? []).map(a => el('button', { onclick: run(a) }, a.label))))))
      : el('p', {}, 'لا توجد معاملات الآن. ستظهر هنا فور وصولها.'),
    el('h2', {}, 'سجل التدقيق'),
    el('p', { class: 'chain' }, log.intact ? 'السلسلة سليمة: لم يُعدّل أو يُحذف أي سجل.' : 'تحذير: السلسلة مكسورة، يوجد سجل معدّل أو محذوف.'),
    log.entries.length
      ? table(['الرقم', 'الوقت', 'الإجراء', 'المرجع', 'البصمة'], log.entries.slice(0, 20).map(e => el('tr', {}, [e.id, when(e.at), e.action, e.ref, e.hash].map(v => el('td', {}, String(v))))))
      : el('p', {}, 'لم يُنفّذ أي إجراء بعد.'));
}
attempt(login);
