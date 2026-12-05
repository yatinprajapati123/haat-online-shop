import { h, money, toast } from '../dom.js';
import { api } from '../api.js';
import { state, setCartCount } from '../store.js';
import { go } from '../router.js';

const hashCode = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

export function productImage(p) {
  if (p.image_url) return h('img', { class: 'thumb', src: p.image_url, alt: p.name, loading: 'lazy', referrerpolicy: 'no-referrer' });
  return h('div', { class: 'ph ph-' + (hashCode(p.category || p.name) % 6), 'aria-hidden': 'true' }, h('span', null, p.name.trim()[0] || '?'));
}

export async function addToCart(productId, quantity = 1) {
  if (!state.user) { go('/login?next=' + encodeURIComponent(location.hash.slice(1) || '/')); return; }
  try {
    const cart = await api('/cart', { method: 'POST', body: { product_id: productId, quantity } });
    setCartCount(cart.count);
    toast('Added to cart');
  } catch (e) { toast(e.message, 'error'); }
}

function stockBadge(p) {
  if (p.stock_quantity === 0) return h('span', { class: 'badge bad' }, 'Out of stock');
  if (p.stock_quantity <= 5) return h('span', { class: 'badge warn' }, `Only ${p.stock_quantity} left`);
  return null;
}

function card(p) {
  return h('article', { class: 'card' },
    h('a', { href: '#/product/' + p.product_id, tabindex: '-1', 'aria-hidden': 'true' }, productImage(p)),
    h('div', { class: 'body' },
      h('h3', null, h('a', { href: '#/product/' + p.product_id }, p.name)),
      h('span', { class: 'muted small' }, p.category || ''),
      stockBadge(p),
      h('div', { class: 'foot' },
        h('span', { class: 'price' }, money(p.price)),
        h('button', { class: 'btn sm primary', disabled: p.stock_quantity === 0, onclick: () => addToCart(p.product_id) }, 'Add to cart'))));
}

const grid = (products) => h('div', { class: 'grid' }, products.map(card));

function scanArt() {
  // Decorative QR-like motif; purely visual.
  const rows = ['111010111', '101011101', '111010111', '000101000', '110011011', '001110100', '111001010', '101110111', '111011001'];
  return h('div', { class: 'scan', 'aria-hidden': 'true' }, rows.flatMap((r, y) => [...r].map((c, x) => h('i', { class: c === '0' ? 'o' : (x + y) % 7 === 0 ? 'g' : '' }))));
}

export async function home() {
  const [{ products }, { categories }] = await Promise.all([api('/products?sort=newest'), api('/products/categories')]);
  return h('div', null,
    h('section', { class: 'hero' },
      h('div', null,
        h('h1', null, 'Everyday goods. Pay with one scan.'),
        h('p', null, 'Fill your cart, scan the UPI code with any app, and your order is confirmed the moment the payment lands.'),
        h('a', { class: 'btn primary', href: '#/shop' }, 'Browse the shop')),
      scanArt()),
    h('div', { class: 'chips' }, categories.map((c) => h('a', { class: 'chip', href: '#/shop?category=' + encodeURIComponent(c.category) }, `${c.category} (${c.count})`))),
    h('h2', null, 'New on the shelf'),
    products.length ? grid(products.slice(0, 8)) : h('p', { class: 'muted' }, 'No products yet.'));
}

function shopLink(q, over) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...q, ...over })) if (v) p.set(k, v);
  const s = p.toString();
  return '#/shop' + (s ? '?' + s : '');
}

export async function shop({ query }) {
  const qs = new URLSearchParams();
  for (const k of ['q', 'category', 'sort', 'page']) if (query[k]) qs.set(k, query[k]);
  const [data, { categories }] = await Promise.all([api('/products?' + qs), api('/products/categories')]);
  const q = { q: query.q, category: query.category, sort: query.sort };
  const sort = h('select', { 'aria-label': 'Sort products', onchange: (e) => go(shopLink(q, { sort: e.target.value, page: '' }).slice(1)) },
    [['newest', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['name', 'Name']]
      .map(([v, l]) => h('option', { value: v, selected: (query.sort || 'newest') === v }, l)));
  sort.style.width = 'auto';
  return h('div', null,
    h('div', { class: 'row between' },
      h('h1', null, query.q ? `Results for \u201C${query.q}\u201D` : query.category || 'Shop'), sort),
    h('div', { class: 'chips' },
      h('a', { class: 'chip', href: shopLink({ q: query.q, sort: query.sort }, {}), 'aria-current': query.category ? null : 'true' }, 'All'),
      categories.map((c) => h('a', { class: 'chip', href: shopLink(q, { category: c.category, page: '' }), 'aria-current': query.category === c.category ? 'true' : null }, c.category))),
    data.products.length ? grid(data.products) : h('p', { class: 'muted pad' }, 'Nothing matched. Try a different search or category.'),
    data.pages > 1 ? h('nav', { class: 'pager', 'aria-label': 'Pagination' },
      h('a', { class: 'btn sm', href: shopLink(q, { page: data.page - 1 }), hidden: data.page <= 1 }, 'Previous'),
      h('span', { class: 'muted' }, `Page ${data.page} of ${data.pages}`),
      h('a', { class: 'btn sm', href: shopLink(q, { page: data.page + 1 }), hidden: data.page >= data.pages }, 'Next')) : null);
}

export async function product({ params }) {
  const { product: p } = await api('/products/' + params[0]);
  const max = Math.min(10, p.stock_quantity);
  const qty = h('select', { 'aria-label': 'Quantity' }, Array.from({ length: max }, (_, i) => h('option', { value: i + 1 }, i + 1)));
  qty.style.width = '5rem';
  return h('div', { class: 'cols' },
    h('div', { class: 'detail-img' }, productImage(p)),
    h('div', { class: 'stack' },
      h('a', { href: '#/shop?category=' + encodeURIComponent(p.category || '') }, p.category || 'Shop'),
      h('h1', null, p.name),
      h('div', { class: 'price' }, money(p.price)),
      stockBadge(p),
      h('p', { class: 'desc' }, p.description || ''),
      p.stock_quantity > 0
        ? h('div', { class: 'row' }, qty, h('button', { class: 'btn primary', onclick: () => addToCart(p.product_id, Number(qty.value)) }, 'Add to cart'))
        : h('p', { class: 'muted' }, 'This item is currently unavailable.')));
}
