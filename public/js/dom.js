// Safe DOM helpers. Text is always inserted as text nodes, never as HTML, so user data cannot inject script.
const PROPS = new Set(['value', 'checked', 'selected', 'disabled', 'hidden', 'required', 'multiple']);

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') { if (v) el.className = v; }
    else if (PROPS.has(k)) el[k] = v;
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : String(v));
  }
  add(el, kids);
  return el;
}

function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export const money = (v) => '\u20B9' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtDate = (v) => (v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
export const fmtDay = (v) => new Date(v).toLocaleDateString('en-IN', { weekday: 'short' });

export function toast(message, type = 'info') {
  const t = h('div', { class: 'toast' + (type === 'error' ? ' error' : ''), role: 'status' }, message);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 3800);
}

const STATUS_TONE = { pending: 'warn', initiated: 'warn', confirmed: '', shipped: '', delivered: 'good', paid: 'good', cancelled: 'bad', failed: 'bad', expired: 'bad', draft: 'warn', sent: '', received: 'good' };
export const pill = (s) => h('span', { class: 'badge ' + (STATUS_TONE[s] || '') }, s);

export function showError(box, err) {
  box.replaceChildren(err.message || 'Something went wrong');
  if (err.details && err.details.length) {
    box.append(h('ul', null, err.details.map((d) => h('li', null, (d.field ? d.field.replace(/_/g, ' ') + ': ' : '') + d.message))));
  }
  box.hidden = false;
}

export function field(label, name, opts = {}) {
  const { type = 'text', value = '', required = false, options, hint, autocomplete, step, min, max, maxlength } = opts;
  let input;
  if (type === 'textarea') input = h('textarea', { name, id: 'f-' + name, required, maxlength }, value);
  else if (type === 'select') {
    input = h('select', { name, id: 'f-' + name, required },
      options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label)));
  } else if (type === 'checkbox') {
    return h('label', { class: 'check' }, h('input', { type: 'checkbox', name, checked: !!value }), label);
  } else input = h('input', { type, name, id: 'f-' + name, value, required, autocomplete, step, min, max, maxlength });
  return h('label', { class: 'field' }, h('span', null, label), input, hint ? h('small', { class: 'hint' }, hint) : null);
}

export function collect(form, fields) {
  const out = {};
  for (const f of fields) {
    const el = form.elements[f.name];
    out[f.name] = f.type === 'checkbox' ? el.checked : el.value;
  }
  return out;
}

/** Modal form used by the admin screens. */
export function formDialog({ title, fields, values = {}, submitLabel = 'Save', onSubmit, wide = false }) {
  const err = h('div', { class: 'form-error', hidden: true, role: 'alert' });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, submitLabel);
  const dlg = h('dialog', { class: 'dlg' + (wide ? ' wide' : '') });
  const form = h('form', {
    novalidate: false,
    onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true; err.hidden = true;
      try { await onSubmit(collect(form, fields)); dlg.close(); } catch (ex) { showError(err, ex); } finally { submit.disabled = false; }
    },
  },
  h('h2', null, title), err,
  fields.map((f) => field(f.label, f.name, { ...f, value: values[f.name] ?? f.default ?? '' })),
  h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'), submit));
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
