import { h, field, collect, showError, toast } from '../dom.js';
import { api, setCsrf } from '../api.js';
import { setSession, state } from '../store.js';
import { go, render } from '../router.js';

function authForm({ title, fields, submitLabel, path, footer }) {
  const err = h('div', { class: 'form-error', hidden: true, role: 'alert' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, submitLabel);
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true; err.hidden = true;
      try {
        const d = await api(path, { method: 'POST', body: collect(form, fields) });
        setCsrf(d.csrfToken);
        setSession(d);
        const next = new URLSearchParams(location.hash.split('?')[1] || '').get('next');
        go(next && next.startsWith('/') ? next : '/');
      } catch (ex) { showError(err, ex); btn.disabled = false; }
    },
  }, err, fields.map((f) => field(f.label, f.name, f)), btn);
  return h('div', { class: 'panel narrow' }, h('h1', null, title), form, h('p', { class: 'small muted' }, footer));
}

export function login() {
  return authForm({
    title: 'Sign in', path: '/auth/login', submitLabel: 'Sign in',
    fields: [{ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email' },
      { label: 'Password', name: 'password', type: 'password', required: true, autocomplete: 'current-password' }],
    footer: h('span', null, 'New here? ', h('a', { href: '#/register' }, 'Create an account')),
  });
}

export function register() {
  return authForm({
    title: 'Create account', path: '/auth/register', submitLabel: 'Create account',
    fields: [{ label: 'Full name', name: 'full_name', required: true, autocomplete: 'name' },
      { label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email' },
      { label: 'Phone (optional)', name: 'phone', type: 'tel', autocomplete: 'tel' },
      { label: 'Password', name: 'password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 8 characters with a letter and a number.' }],
    footer: h('span', null, 'Already registered? ', h('a', { href: '#/login' }, 'Sign in')),
  });
}

export const ADDRESS_FIELDS = [
  { label: 'Street address', name: 'street_address', required: true, autocomplete: 'street-address' },
  { label: 'City', name: 'city', required: true, autocomplete: 'address-level2' },
  { label: 'State', name: 'state', required: true, autocomplete: 'address-level1' },
  { label: 'PIN code', name: 'postal_code', required: true, autocomplete: 'postal-code', maxlength: 6 },
];

export function addressForm(onSaved) {
  const err = h('div', { class: 'form-error', hidden: true, role: 'alert' });
  const fields = [...ADDRESS_FIELDS, { label: 'Make this my default address', name: 'is_default', type: 'checkbox' }];
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); err.hidden = true;
      try { const { address } = await api('/addresses', { method: 'POST', body: collect(form, fields) }); toast('Address saved'); onSaved(address); }
      catch (ex) { showError(err, ex); }
    },
  }, err, fields.map((f) => field(f.label, f.name, f)), h('button', { class: 'btn primary', type: 'submit' }, 'Save address'));
  return form;
}

export async function profile({ }) {
  const { addresses } = await api('/addresses');
  const u = state.user;
  const profErr = h('div', { class: 'form-error', hidden: true, role: 'alert' });
  const pf = [{ label: 'Full name', name: 'full_name', value: u.full_name, required: true }, { label: 'Phone', name: 'phone', type: 'tel', value: u.phone || '' }];
  const profForm = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); profErr.hidden = true;
      try { const d = await api('/auth/profile', { method: 'PUT', body: collect(profForm, pf) }); setSession({ user: d.user, cartCount: state.cartCount }); toast('Profile updated'); }
      catch (ex) { showError(profErr, ex); }
    },
  }, profErr, h('p', { class: 'muted small' }, u.email), pf.map((f) => field(f.label, f.name, f)), h('button', { class: 'btn primary', type: 'submit' }, 'Save profile'));

  const pwErr = h('div', { class: 'form-error', hidden: true, role: 'alert' });
  const pw = [{ label: 'Current password', name: 'current_password', type: 'password', required: true, autocomplete: 'current-password' },
    { label: 'New password', name: 'new_password', type: 'password', required: true, autocomplete: 'new-password' }];
  const pwForm = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); pwErr.hidden = true;
      try { const d = await api('/auth/password', { method: 'PUT', body: collect(pwForm, pw) }); setCsrf(d.csrfToken); pwForm.reset(); toast('Password changed'); }
      catch (ex) { showError(pwErr, ex); }
    },
  }, pwErr, pw.map((f) => field(f.label, f.name, f)), h('button', { class: 'btn', type: 'submit' }, 'Change password'));

  const list = h('div', null, addresses.length ? addresses.map((a) => h('div', { class: 'addr' },
    h('div', { style: null }, h('strong', null, a.street_address), h('br'), `${a.city}, ${a.state} ${a.postal_code}`, a.is_default ? h('span', { class: 'badge good' }, ' default') : null),
    h('div', { class: 'row' },
      a.is_default ? null : h('button', { class: 'btn sm', onclick: async () => { await api(`/addresses/${a.address_id}/default`, { method: 'PUT' }); render(true); } }, 'Make default'),
      h('button', { class: 'btn sm danger', onclick: async () => { if (!confirm('Remove this address?')) return; await api('/addresses/' + a.address_id, { method: 'DELETE' }); render(true); } }, 'Remove')))) : h('p', { class: 'muted' }, 'No saved addresses yet.'));

  return h('div', null, h('h1', null, 'Your account'),
    h('div', { class: 'cols' },
      h('div', { class: 'stack' }, h('section', { class: 'panel' }, h('h2', null, 'Profile'), profForm), h('section', { class: 'panel' }, h('h2', null, 'Password'), pwForm)),
      h('div', { class: 'stack' }, h('section', { class: 'panel' }, h('h2', null, 'Addresses'), list), h('section', { class: 'panel' }, h('h3', null, 'Add an address'), addressForm(() => render(true))))));
}
