import { h, money, fmtDate, pill, toast } from '../dom.js';
import { api } from '../api.js';
import { state, setCartCount } from '../store.js';
import { go, render } from '../router.js';
import { productImage } from './shop.js';
import { addressForm } from './account.js';

/* ---------------- Cart ---------------- */
export async function cart() {
  const data = await api('/cart');
  setCartCount(data.count);
  if (!data.items.length) {
    return h('div', { class: 'pad' }, h('h1', null, 'Your cart is empty'), h('a', { class: 'btn primary', href: '#/shop' }, 'Start shopping'));
  }
  const change = async (fn) => { try { await fn(); await render(true); } catch (e) { toast(e.message, 'error'); } };
  const rows = data.items.map((i) => {
    const max = Math.max(1, Math.min(20, i.stock_quantity));
    const sel = h('select', { 'aria-label': `Quantity for ${i.name}`, onchange: (e) => change(() => api('/cart/' + i.product_id, { method: 'PUT', body: { quantity: Number(e.target.value) } })) },
      Array.from({ length: max }, (_, k) => h('option', { value: k + 1, selected: k + 1 === i.quantity }, k + 1)));
    return h('tr', null,
      h('td', null, h('a', { href: '#/product/' + i.product_id }, i.name), i.stock_quantity < i.quantity ? h('div', { class: 'badge bad' }, `Only ${i.stock_quantity} in stock`) : null),
      h('td', { class: 'num' }, money(i.price)), h('td', null, sel),
      h('td', { class: 'num' }, money(Number(i.price) * i.quantity)),
      h('td', null, h('button', { class: 'btn sm danger', onclick: () => change(() => api('/cart/' + i.product_id, { method: 'DELETE' })) }, 'Remove')));
  });
  return h('div', null, h('h1', null, `Your cart (${data.count})`),
    h('div', { class: 'scroll' }, h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, ['Item', 'Price', 'Qty', 'Subtotal', ''].map((t, n) => h('th', { class: n === 1 || n === 3 ? 'num' : '' }, t)))),
      h('tbody', null, rows))),
    h('div', { class: 'totalrow' }, h('span', null, 'Total'), h('span', null, money(data.total))),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: '#/shop' }, 'Keep shopping'), h('a', { class: 'btn primary', href: '#/checkout' }, 'Checkout')));
}

/* ---------------- Checkout ---------------- */
export async function checkout() {
  const [c, { addresses }] = await Promise.all([api('/cart'), api('/addresses')]);
  if (!c.items.length) return h('div', { class: 'pad' }, h('h1', null, 'Your cart is empty'), h('a', { class: 'btn primary', href: '#/shop' }, 'Start shopping'));
  const err = h('div', { class: 'form-error', hidden: true, role: 'alert' });
  const pay = h('button', { class: 'btn gold', disabled: addresses.length === 0 }, 'Pay with UPI QR');
  const choices = addresses.map((a, n) => h('label', { class: 'addr' },
    h('input', { type: 'radio', name: 'address', value: a.address_id, checked: a.is_default || (n === 0 && !addresses.some((x) => x.is_default)) }),
    h('div', null, h('strong', null, a.street_address), h('br'), `${a.city}, ${a.state} ${a.postal_code}`)));
  const wrap = h('div', null, choices);
  pay.addEventListener('click', async () => {
    const picked = wrap.querySelector('input[name=address]:checked');
    if (!picked) { err.textContent = 'Choose a delivery address'; err.hidden = false; return; }
    pay.disabled = true; err.hidden = true;
    try { const { order_id } = await api('/orders', { method: 'POST', body: { address_id: Number(picked.value) } }); go('/pay/' + order_id); }
    catch (e) { err.textContent = e.message; err.hidden = false; pay.disabled = false; }
  });
  return h('div', null, h('h1', null, 'Checkout'),
    h('div', { class: 'cols' },
      h('div', { class: 'stack' },
        h('section', { class: 'panel' }, h('h2', null, 'Delivery address'), addresses.length ? wrap : h('p', { class: 'muted' }, 'Add an address to continue.')),
        h('section', { class: 'panel' }, h('h3', null, 'Add a new address'), addressForm(() => render(true)))),
      h('aside', { class: 'panel' }, h('h2', null, 'Order summary'),
        c.items.map((i) => h('div', { class: 'row between' }, h('span', null, `${i.quantity} \u00D7 ${i.name}`), h('span', null, money(Number(i.price) * i.quantity)))),
        h('div', { class: 'totalrow' }, h('span', null, 'Total'), h('span', null, money(c.total))),
        err, h('div', { class: 'actions' }, pay), h('p', { class: 'hint' }, 'Stock is confirmed again at the moment your payment clears.'))));
}

/* ---------------- Pay by QR ---------------- */
export async function pay({ params }) {
  const orderId = params[0];
  let order = (await api('/orders/' + orderId)).order;
  if (order.order_status !== 'pending') { go('/order/' + orderId); return h('div'); }

  const view = h('div', { class: 'panel narrow qrbox' });
  const timer = h('div', { class: 'timer', 'aria-live': 'off' });
  let tick; let poll;

  const remaining = () => Math.max(0, Math.floor((new Date(order.payment.expires_at) - Date.now()) / 1000));
  const act = async (fn) => { try { await fn(); order = (await api('/orders/' + orderId)).order; draw(); } catch (e) { toast(e.message, 'error'); } };

  function draw() {
    if (order.order_status !== 'pending' || order.payment.status === 'paid') { go('/order/' + orderId); return; }
    const live = order.payment.qr && remaining() > 0;
    const kids = [h('h1', null, live ? 'Scan to pay' : 'Payment window ended'), h('div', { class: 'price' }, money(order.total_amount)), h('p', { class: 'muted small' }, `Order #${order.order_id}`)];
    if (live) {
      kids.push(h('img', { src: order.payment.qr, alt: `UPI QR code for ${money(order.total_amount)}` }), timer,
        h('p', { class: 'muted small' }, 'Open any UPI app, scan this code and approve the payment. This page updates by itself.'));
      if (/^upi:\/\/pay\?/.test(order.payment.upi_uri || '')) kids.push(h('a', { class: 'btn', href: order.payment.upi_uri }, 'Open in UPI app (phone)'));
      if (state.sandbox) {
        kids.push(h('div', { class: 'panel' }, h('p', { class: 'small' }, 'Sandbox mode: no real money moves. This button plays the part of your bank\u2019s payment webhook.'),
          h('button', { class: 'btn gold', onclick: () => act(() => api(`/orders/${orderId}/simulate-payment`, { method: 'POST' })) }, 'Simulate successful payment')));
      }
    } else {
      kids.push(h('p', null, 'This QR code has expired. Nothing was charged.'),
        h('button', { class: 'btn primary', onclick: () => act(() => api(`/orders/${orderId}/retry-payment`, { method: 'POST' })) }, 'Get a new QR code'));
    }
    kids.push(h('div', { class: 'actions' }, h('button', { class: 'btn danger sm', onclick: async () => {
      if (!confirm('Cancel this order?')) return;
      try { await api(`/orders/${orderId}/cancel`, { method: 'POST' }); go('/orders'); } catch (e) { toast(e.message, 'error'); }
    } }, 'Cancel order')));
    view.replaceChildren(...kids);
    update();
  }
  function update() { const s = remaining(); timer.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; if (s === 0 && order.payment.qr) { order.payment.qr = null; draw(); } }

  draw();
  tick = setInterval(update, 1000);
  poll = setInterval(async () => {
    try {
      const fresh = (await api('/orders/' + orderId)).order;
      const changed = fresh.order_status !== order.order_status || fresh.payment.status !== order.payment.status;
      order = fresh;
      if (changed) draw();
    } catch (_) { /* transient; try again next tick */ }
  }, 3000);
  return { node: view, cleanup: () => { clearInterval(tick); clearInterval(poll); } };
}

/* ---------------- Order confirmation / detail ---------------- */
export async function orderDetail({ params }) {
  const { order: o } = await api('/orders/' + params[0]);
  const headline = { confirmed: 'Thank you! Your order is confirmed.', shipped: 'Your order is on its way.', delivered: 'Your order was delivered.', pending: 'Your order is waiting for payment.', cancelled: 'This order was cancelled.' }[o.order_status];
  return h('div', { class: 'stack' },
    h('h1', null, headline),
    h('div', { class: 'row' }, h('strong', null, `Order #${o.order_id}`), pill(o.order_status), o.payment.status ? pill('payment ' + o.payment.status) : null, h('span', { class: 'muted small' }, fmtDate(o.created_at))),
    o.note ? h('div', { class: 'form-error' }, o.note) : null,
    o.order_status === 'pending' ? h('a', { class: 'btn gold', href: '#/pay/' + o.order_id }, 'Pay now') : null,
    h('div', { class: 'cols' },
      h('section', { class: 'panel' }, h('h2', null, 'Items'),
        o.items.map((i) => h('div', { class: 'row between' }, h('span', null, `${i.quantity} \u00D7 ${i.name}`), h('span', null, money(Number(i.unit_price) * i.quantity)))),
        h('div', { class: 'totalrow' }, h('span', null, 'Total'), h('span', null, money(o.total_amount)))),
      h('section', { class: 'panel' }, h('h2', null, 'Delivery'), h('p', null, o.address.street_address, h('br'), `${o.address.city}, ${o.address.state} ${o.address.postal_code}`),
        o.payment.txn_id ? h('p', { class: 'small muted' }, `UPI reference: ${o.payment.txn_id}`) : null,
        o.payment.paid_at ? h('p', { class: 'small muted' }, `Paid ${fmtDate(o.payment.paid_at)}`) : null)),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/orders' }, 'My orders'), h('a', { class: 'btn primary', href: '#/shop' }, 'Continue shopping')));
}

export async function orders() {
  const { orders: list } = await api('/orders');
  if (!list.length) return h('div', { class: 'pad' }, h('h1', null, 'No orders yet'), h('a', { class: 'btn primary', href: '#/shop' }, 'Browse the shop'));
  return h('div', null, h('h1', null, 'My orders'),
    h('div', { class: 'scroll' }, h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, ['Order', 'Date', 'Items', 'Total', 'Status', ''].map((t) => h('th', null, t)))),
      h('tbody', null, list.map((o) => h('tr', null,
        h('td', null, '#' + o.order_id), h('td', null, fmtDate(o.created_at)), h('td', null, o.item_count), h('td', { class: 'num' }, money(o.total_amount)),
        h('td', null, pill(o.order_status)),
        h('td', null, h('a', { class: 'btn sm', href: (o.order_status === 'pending' ? '#/pay/' : '#/order/') + o.order_id }, o.order_status === 'pending' ? 'Pay' : 'View'))))))));
}
