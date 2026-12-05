import { h, money, fmtDate, fmtDay, pill, toast, formDialog, showError, field } from '../dom.js';
import { api } from '../api.js';
import { render } from '../router.js';

const TABS = [['dashboard', 'Dashboard'], ['products', 'Products'], ['orders', 'Orders'], ['distributors', 'Distributors'], ['purchase-orders', 'Purchase orders']];

function shell(active, ...content) {
  return h('div', null,
    h('nav', { class: 'tabs', 'aria-label': 'Admin sections' }, TABS.map(([k, l]) => h('a', { href: '#/admin/' + k, 'aria-current': k === active ? 'page' : null }, l))),
    content);
}
const run = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); await render(true); } catch (e) { toast(e.message, 'error'); } };
const table = (heads, rows, numCols = []) => h('div', { class: 'scroll' }, h('table', { class: 'tbl' },
  h('thead', null, h('tr', null, heads.map((t, i) => h('th', { class: numCols.includes(i) ? 'num' : '' }, t)))), h('tbody', null, rows)));

/* ---------- Dashboard ---------- */
export async function dashboard() {
  const d = await api('/admin/dashboard');
  const max = Math.max(1, ...d.daily.map((x) => Number(x.sales)));
  const bars = h('div', { class: 'bars', role: 'img', 'aria-label': 'Sales over the last 7 days' }, d.daily.map((x) => {
    const bar = h('i'); bar.style.height = Math.round((Number(x.sales) / max) * 100) + '%';
    return h('div', { title: `${money(x.sales)} from ${x.orders} orders` }, bar, h('span', null, fmtDay(x.day)));
  }));
  const s = d.orders_by_status;
  return shell('dashboard',
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('b', null, money(d.total_sales)), h('span', null, 'Total sales (paid orders)')),
      h('div', { class: 'stat' }, h('b', null, (s.confirmed || 0) + (s.shipped || 0)), h('span', null, 'Orders to fulfil')),
      h('div', { class: 'stat' }, h('b', null, s.pending || 0), h('span', null, 'Awaiting payment')),
      h('div', { class: 'stat' }, h('b', null, d.customers), h('span', null, 'Customers')),
      h('div', { class: 'stat' }, h('b', null, d.low_stock.length), h('span', null, 'Low-stock products'))),
    h('div', { class: 'cols' },
      h('section', { class: 'panel' }, h('h2', null, 'Sales, last 7 days'), bars),
      h('section', { class: 'panel' }, h('h2', null, 'Low stock'),
        d.low_stock.length ? table(['Product', 'Left', ''], d.low_stock.map((p) => h('tr', null,
          h('td', null, p.name), h('td', null, h('span', { class: 'badge ' + (p.stock_quantity === 0 ? 'bad' : 'warn') }, `${p.stock_quantity} / ${p.low_stock_threshold}`)),
          h('td', null, h('a', { class: 'btn sm', href: '#/admin/purchase-orders?product=' + p.product_id }, 'Reorder'))))) : h('p', { class: 'muted' }, 'Everything is well stocked.'))));
}

/* ---------- Products ---------- */
const PRODUCT_FIELDS = [
  { label: 'Name', name: 'name', required: true, maxlength: 150 },
  { label: 'Category', name: 'category', required: true, maxlength: 100 },
  { label: 'Price (INR)', name: 'price', type: 'number', step: '0.01', min: '0', required: true },
  { label: 'Stock quantity', name: 'stock_quantity', type: 'number', step: '1', min: '0', required: true },
  { label: 'Low-stock alert at or below', name: 'low_stock_threshold', type: 'number', step: '1', min: '0', required: true, default: 10 },
  { label: 'Image URL (https:// or /path, optional)', name: 'image_url' },
  { label: 'Description', name: 'description', type: 'textarea', maxlength: 5000 },
  { label: 'Visible in shop', name: 'is_active', type: 'checkbox', default: true },
];

export async function products({ query }) {
  const { products: list } = await api('/admin/products' + (query.q ? '?q=' + encodeURIComponent(query.q) : ''));
  const edit = (p) => formDialog({
    title: p ? 'Edit product' : 'Add product', fields: PRODUCT_FIELDS, values: p || {},
    onSubmit: async (data) => { await api(p ? '/admin/products/' + p.product_id : '/admin/products', { method: p ? 'PUT' : 'POST', body: data }); toast('Saved'); await render(true); },
  });
  const search = h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); location.hash = '#/admin/products' + (search.q.value ? '?q=' + encodeURIComponent(search.q.value) : ''); } },
    h('input', { name: 'q', type: 'search', placeholder: 'Search products', value: query.q || '', 'aria-label': 'Search products' }), h('button', { class: 'btn' }, 'Search'));
  search.q.style.width = '16rem';
  return shell('products',
    h('div', { class: 'row between' }, search, h('button', { class: 'btn primary', onclick: () => edit(null) }, 'Add product')), h('p'),
    table(['Product', 'Category', 'Price', 'Stock', 'Status', ''], list.map((p) => h('tr', null,
      h('td', null, p.name), h('td', null, p.category), h('td', { class: 'num' }, money(p.price)),
      h('td', null, h('span', { class: 'badge ' + (p.stock_quantity === 0 ? 'bad' : p.stock_quantity <= p.low_stock_threshold ? 'warn' : 'good') }, p.stock_quantity)),
      h('td', null, h('span', { class: 'badge ' + (p.is_active ? 'good' : '') }, p.is_active ? 'visible' : 'hidden')),
      h('td', { class: 'row' },
        h('button', { class: 'btn sm', onclick: () => edit(p) }, 'Edit'),
        p.is_active ? h('button', { class: 'btn sm danger', onclick: () => confirm(`Hide "${p.name}" from the shop?`) && run(() => api('/admin/products/' + p.product_id, { method: 'DELETE' }), 'Hidden') }, 'Hide') : null))), [2]));
}

/* ---------- Orders ---------- */
const NEXT = { pending: [['cancelled', 'Cancel', true]], confirmed: [['shipped', 'Mark shipped'], ['cancelled', 'Cancel', true]], shipped: [['delivered', 'Mark delivered']], delivered: [], cancelled: [] };

export async function orders({ query }) {
  const { orders: list } = await api('/admin/orders' + (query.status ? '?status=' + encodeURIComponent(query.status) : ''));
  const filter = h('select', { 'aria-label': 'Filter by status', onchange: (e) => { location.hash = '#/admin/orders' + (e.target.value ? '?status=' + e.target.value : ''); } },
    [['', 'All orders'], ['pending', 'Pending'], ['confirmed', 'Confirmed'], ['shipped', 'Shipped'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled']]
      .map(([v, l]) => h('option', { value: v, selected: (query.status || '') === v }, l)));
  filter.style.width = 'auto';
  const view = async (id) => {
    const { order: o } = await api('/admin/orders/' + id);
    const dlg = h('dialog', { class: 'dlg' },
      h('h2', null, `Order #${o.order_id}`), h('p', null, pill(o.order_status), ' ', pill('payment ' + o.payment.status)),
      h('p', null, h('strong', null, o.customer.name), h('br'), o.customer.email, h('br'), `${o.address.street_address}, ${o.address.city}, ${o.address.state} ${o.address.postal_code}`),
      o.items.map((i) => h('div', { class: 'row between' }, h('span', null, `${i.quantity} \u00D7 ${i.name}`), h('span', null, money(Number(i.unit_price) * i.quantity)))),
      h('div', { class: 'totalrow' }, h('span', null, 'Total'), h('span', null, money(o.total_amount))),
      o.payment.txn_id ? h('p', { class: 'small muted' }, 'UPI ref: ' + o.payment.txn_id) : null,
      o.note ? h('div', { class: 'form-error' }, o.note) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Close')));
    dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  };
  return shell('orders', h('div', { class: 'row between' }, h('h2', null, 'Orders'), filter),
    table(['Order', 'Date', 'Customer', 'Total', 'Status', 'Payment', 'Actions'], list.map((o) => h('tr', null,
      h('td', null, h('a', { href: '#/admin/orders', onclick: (e) => { e.preventDefault(); view(o.order_id); } }, '#' + o.order_id)),
      h('td', null, fmtDate(o.created_at)), h('td', null, o.customer), h('td', { class: 'num' }, money(o.total_amount)),
      h('td', null, pill(o.order_status), o.note && o.note.includes('refund') ? h('div', { class: 'badge bad' }, 'refund needed') : null), h('td', null, o.payment_status ? pill(o.payment_status) : ''),
      h('td', { class: 'row' }, (NEXT[o.order_status] || []).map(([to, label, danger]) => h('button', { class: 'btn sm' + (danger ? ' danger' : ''),
        onclick: () => (!danger || confirm(`Cancel order #${o.order_id}?` + (o.order_status === 'confirmed' ? ' Stock will be restored and a refund is needed.' : ''))) && run(() => api(`/admin/orders/${o.order_id}/status`, { method: 'PUT', body: { status: to } }), 'Order updated') }, label))))), [3]));
}

/* ---------- Distributors ---------- */
const DIST_FIELDS = [
  { label: 'Company name', name: 'company_name', required: true }, { label: 'Contact person', name: 'contact_person' },
  { label: 'Email', name: 'email', type: 'email' }, { label: 'Phone', name: 'phone', type: 'tel' },
];

export async function distributors() {
  const { distributors: list } = await api('/admin/distributors');
  const edit = (d) => formDialog({ title: d ? 'Edit distributor' : 'Add distributor', fields: DIST_FIELDS, values: d || {},
    onSubmit: async (data) => { await api(d ? '/admin/distributors/' + d.distributor_id : '/admin/distributors', { method: d ? 'PUT' : 'POST', body: data }); toast('Saved'); await render(true); } });
  return shell('distributors', h('div', { class: 'row between' }, h('h2', null, 'Distributors'), h('button', { class: 'btn primary', onclick: () => edit(null) }, 'Add distributor')),
    list.length ? table(['Company', 'Contact', 'Email', 'Phone', ''], list.map((d) => h('tr', null,
      h('td', null, d.company_name), h('td', null, d.contact_person || ''), h('td', null, d.email || ''), h('td', null, d.phone || ''),
      h('td', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => edit(d) }, 'Edit'),
        h('button', { class: 'btn sm danger', onclick: () => confirm(`Delete ${d.company_name}?`) && run(() => api('/admin/distributors/' + d.distributor_id, { method: 'DELETE' }), 'Deleted') }, 'Delete'))))) : h('p', { class: 'muted' }, 'No distributors yet.'));
}

/* ---------- Purchase orders ---------- */
const PO_NEXT = { draft: [['sent', 'Mark sent'], ['cancelled', 'Cancel', true]], sent: [['received', 'Mark received (adds stock)'], ['cancelled', 'Cancel', true]], received: [], cancelled: [] };

export async function purchaseOrders({ query }) {
  const [{ purchase_orders: list }, { distributors: dists }, { products: prods }] = await Promise.all([api('/admin/purchase-orders'), api('/admin/distributors'), api('/admin/products')]);
  const active = prods.filter((p) => p.is_active);

  const openNew = () => {
    if (!dists.length) { toast('Add a distributor first', 'error'); return; }
    const err = h('div', { class: 'form-error', hidden: true, role: 'alert' });
    const lines = h('div', { class: 'polines' });
    const addLine = (productId) => {
      const prod = h('select', { 'aria-label': 'Product' }, active.map((p) => h('option', { value: p.product_id, selected: String(p.product_id) === String(productId) }, p.name)));
      const qty = h('input', { type: 'number', min: '1', step: '1', value: '20', placeholder: 'Qty', 'aria-label': 'Quantity', required: true });
      const cost = h('input', { type: 'number', min: '0', step: '0.01', placeholder: 'Unit cost', 'aria-label': 'Unit cost', required: true });
      const row = h('div', { class: 'row' }, prod, qty, cost, h('button', { type: 'button', class: 'btn sm danger', onclick: () => row.remove() }, 'Remove'));
      row.read = () => ({ product_id: prod.value, quantity_ordered: qty.value, unit_cost: cost.value });
      lines.append(row);
    };
    addLine(query.product);
    const dist = field('Distributor', 'distributor_id', { type: 'select', options: dists.map((d) => ({ value: d.distributor_id, label: d.company_name })) });
    const dlg = h('dialog', { class: 'dlg wide' }, h('form', {
      onsubmit: async (e) => {
        e.preventDefault(); err.hidden = true;
        try {
          await api('/admin/purchase-orders', { method: 'POST', body: { distributor_id: dist.querySelector('select').value, items: [...lines.children].map((r) => r.read()) } });
          dlg.close(); toast('Purchase order created'); location.hash = '#/admin/purchase-orders'; await render(true);
        } catch (ex) { showError(err, ex); }
      },
    }, h('h2', null, 'New purchase order'), err, dist, h('h3', null, 'Items'), lines,
    h('button', { type: 'button', class: 'btn sm', onclick: () => addLine() }, 'Add another product'),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, 'Create draft'))));
    dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  };
  if (query.product) setTimeout(openNew, 0);

  return shell('purchase-orders', h('div', { class: 'row between' }, h('h2', null, 'Purchase orders'), h('button', { class: 'btn primary', onclick: openNew }, 'New purchase order')),
    list.length ? list.map((po) => h('section', { class: 'panel' },
      h('div', { class: 'row between' }, h('strong', null, `PO #${po.po_id} \u2013 ${po.company_name}`), pill(po.status)),
      h('p', { class: 'small muted' }, `Raised by ${po.created_by} on ${fmtDate(po.created_at)}${po.received_at ? `, received ${fmtDate(po.received_at)}` : ''}`),
      table(['Product', 'Qty', 'Unit cost'], po.items.map((i) => h('tr', null, h('td', null, i.name), h('td', null, i.quantity_ordered), h('td', { class: 'num' }, money(i.unit_cost)))), [2]),
      h('div', { class: 'actions' }, (PO_NEXT[po.status] || []).map(([to, label, danger]) => h('button', { class: 'btn sm' + (danger ? ' danger' : ''),
        onclick: () => (!danger || confirm('Cancel this purchase order?')) && run(() => api(`/admin/purchase-orders/${po.po_id}/status`, { method: 'PUT', body: { status: to } }), 'Updated') }, label))))) : h('p', { class: 'muted' }, 'No purchase orders yet. Low-stock products on the dashboard have a Reorder button.'));
}
