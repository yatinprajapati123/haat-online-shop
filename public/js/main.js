import { h } from './dom.js';
import { api, setCsrf } from './api.js';
import { state, setSession, onChange } from './store.js';
import { route, go, render } from './router.js';
import { home, shop, product } from './pages/shop.js';
import { login, register, profile } from './pages/account.js';
import { cart, checkout, pay, orderDetail, orders } from './pages/cart.js';
import * as admin from './pages/admin.js';

route('/', home);
route('/shop', shop);
route('/product/:id', product);
route('/login', login);
route('/register', register);
route('/cart', cart, { auth: true });
route('/checkout', checkout, { auth: true });
route('/pay/:id', pay, { auth: true });
route('/order/:id', orderDetail, { auth: true });
route('/orders', orders, { auth: true });
route('/profile', profile, { auth: true });
route('/admin', () => { go('/admin/dashboard'); return h('div'); }, { admin: true });
route('/admin/dashboard', admin.dashboard, { admin: true });
route('/admin/products', admin.products, { admin: true });
route('/admin/orders', admin.orders, { admin: true });
route('/admin/distributors', admin.distributors, { admin: true });
route('/admin/purchase-orders', admin.purchaseOrders, { admin: true });

function renderHeader() {
  const here = location.hash.slice(1).split('?')[0] || '/';
  const cur = (p) => (here === p || (p !== '/' && here.startsWith(p)) ? 'page' : null);
  const search = h('form', { class: 'search', role: 'search', onsubmit: (e) => { e.preventDefault(); const q = search.q.value.trim(); go('/shop' + (q ? '?q=' + encodeURIComponent(q) : '')); } },
    h('input', { name: 'q', type: 'search', placeholder: 'Search products', 'aria-label': 'Search products', maxlength: 100 }), h('button', { type: 'submit' }, 'Search'));
  const nav = h('nav', { 'aria-label': 'Main' },
    h('a', { href: '#/shop', 'aria-current': cur('/shop') }, 'Shop'),
    state.user ? [
      state.user.role === 'admin' ? h('a', { href: '#/admin/dashboard', 'aria-current': cur('/admin') }, 'Admin') : null,
      h('a', { href: '#/orders', 'aria-current': cur('/orders') }, 'My orders'),
      h('a', { href: '#/profile', 'aria-current': cur('/profile') }, state.user.full_name.split(' ')[0]),
      h('button', { onclick: logout }, 'Sign out'),
    ] : [h('a', { href: '#/login', 'aria-current': cur('/login') }, 'Sign in'), h('a', { href: '#/register' }, 'Register')],
    h('a', { class: 'cartlink', href: '#/cart', 'aria-label': `Cart, ${state.cartCount} items` }, 'Cart', h('b', null, state.cartCount)));
  document.getElementById('top').replaceChildren(h('div', { class: 'bar' }, h('a', { class: 'logo', href: '#/' }, 'haat', h('b', null, '.')), search, nav));
}

async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch (_) { /* session may already be gone */ }
  setCsrf(null);
  setSession({ user: null, cartCount: 0 });
  go('/');
}

onChange(renderHeader);
window.addEventListener('hashchange', renderHeader);

(async function start() {
  try { setSession(await api('/auth/me')); } catch (_) { setSession({ user: null, cartCount: 0 }); }
  renderHeader();
  render();
})();
