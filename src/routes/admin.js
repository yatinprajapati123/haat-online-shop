const router = require('express').Router();
const { query, tx } = require('../db');
const ah = require('../lib/ah');
const { HttpError } = require('../lib/errors');
const { schemas, parse, id } = require('../lib/validators');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { getOrderDetail } = require('../services/orders');

// Every /api/admin/* request is checked on the server against the role stored in the database.
router.use(requireAuth, requireAdmin);

/* ---------- Dashboard ---------- */
router.get('/dashboard', ah(async (req, res) => {
  const [sales, byStatus, daily, low, counts] = await Promise.all([
    query(`SELECT COALESCE(SUM(total_amount),0) AS total FROM orders WHERE order_status IN ('confirmed','shipped','delivered')`),
    query(`SELECT order_status, count(*)::int AS count FROM orders GROUP BY order_status`),
    query(`SELECT d::date AS day, COALESCE(SUM(o.total_amount),0) AS sales, count(o.order_id)::int AS orders
             FROM generate_series((current_date - 6)::timestamp, current_date::timestamp, interval '1 day') d
             LEFT JOIN orders o ON o.created_at::date = d::date AND o.order_status IN ('confirmed','shipped','delivered')
            GROUP BY d ORDER BY d`),
    query(`SELECT product_id, name, stock_quantity, low_stock_threshold FROM products
            WHERE is_active AND stock_quantity <= low_stock_threshold ORDER BY stock_quantity, name LIMIT 50`),
    query(`SELECT (SELECT count(*)::int FROM users WHERE role = 'customer') AS customers,
                  (SELECT count(*)::int FROM products WHERE is_active) AS products`),
  ]);
  res.json({
    total_sales: sales.rows[0].total,
    orders_by_status: Object.fromEntries(byStatus.rows.map((r) => [r.order_status, r.count])),
    daily: daily.rows, low_stock: low.rows, customers: counts.rows[0].customers, products: counts.rows[0].products,
  });
}));

/* ---------- Products ---------- */
const PCOLS = 'product_id, name, description, category, price, stock_quantity, low_stock_threshold, image_url, is_active';

router.get('/products', ah(async (req, res) => {
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? '%' + req.query.q.trim().slice(0, 100).replace(/[\\%_]/g, '\\$&') + '%' : null;
  const { rows } = await query(`SELECT ${PCOLS} FROM products WHERE ($1::text IS NULL OR name ILIKE $1 OR category ILIKE $1) ORDER BY product_id DESC LIMIT 500`, [q]);
  res.json({ products: rows });
}));

router.post('/products', ah(async (req, res) => {
  const d = parse(schemas.product, req.body);
  const { rows: [p] } = await query(
    `INSERT INTO products (name, description, category, price, stock_quantity, low_stock_threshold, image_url, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${PCOLS}`,
    [d.name, d.description || null, d.category, d.price, d.stock_quantity, d.low_stock_threshold, d.image_url || null, d.is_active]);
  res.status(201).json({ product: p });
}));

router.put('/products/:id', ah(async (req, res) => {
  const d = parse(schemas.product, req.body);
  const { rows: [p] } = await query(
    `UPDATE products SET name=$2, description=$3, category=$4, price=$5, stock_quantity=$6, low_stock_threshold=$7, image_url=$8, is_active=$9
      WHERE product_id = $1 RETURNING ${PCOLS}`,
    [id(req.params.id), d.name, d.description || null, d.category, d.price, d.stock_quantity, d.low_stock_threshold, d.image_url || null, d.is_active]);
  if (!p) throw new HttpError(404, 'Product not found');
  res.json({ product: p });
}));

// Soft delete so historical orders and purchase orders keep working.
router.delete('/products/:id', ah(async (req, res) => {
  const { rowCount } = await query('UPDATE products SET is_active = FALSE WHERE product_id = $1', [id(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Product not found');
  res.json({ ok: true });
}));

/* ---------- Orders ---------- */
const ORDER_STATUSES = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];
const TRANSITIONS = { pending: ['cancelled'], confirmed: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], cancelled: [] };

router.get('/orders', ah(async (req, res) => {
  const status = ORDER_STATUSES.includes(req.query.status) ? req.query.status : null;
  const { rows } = await query(
    `SELECT o.order_id, o.total_amount, o.order_status, o.created_at, o.note, u.full_name AS customer, p.payment_status
       FROM orders o JOIN users u ON u.user_id = o.user_id LEFT JOIN payments p ON p.order_id = o.order_id
      WHERE ($1::text IS NULL OR o.order_status = $1) ORDER BY o.created_at DESC, o.order_id DESC LIMIT 200`, [status]);
  res.json({ orders: rows });
}));

router.get('/orders/:id', ah(async (req, res) => {
  const order = await getOrderDetail(id(req.params.id), null);
  delete order.payment.qr; delete order.payment.upi_uri;
  res.json({ order });
}));

router.put('/orders/:id/status', ah(async (req, res) => {
  const { status } = parse(schemas.status, req.body);
  const orderId = id(req.params.id);
  await tx(async (c) => {
    const { rows: [o] } = await c.query('SELECT order_status FROM orders WHERE order_id = $1 FOR UPDATE', [orderId]);
    if (!o) throw new HttpError(404, 'Order not found');
    if (!(TRANSITIONS[o.order_status] || []).includes(status)) throw new HttpError(409, `Cannot move an order from ${o.order_status} to ${status}`);
    if (o.order_status === 'confirmed' && status === 'cancelled') {
      // Stock was deducted at payment time, so put it back. Lock products in a stable order.
      await c.query(`SELECT 1 FROM products WHERE product_id IN (SELECT product_id FROM order_items WHERE order_id = $1) ORDER BY product_id FOR UPDATE`, [orderId]);
      await c.query(`UPDATE products p SET stock_quantity = p.stock_quantity + oi.quantity FROM order_items oi WHERE oi.product_id = p.product_id AND oi.order_id = $1`, [orderId]);
      await c.query(`UPDATE orders SET order_status = 'cancelled', note = 'Cancelled by admin - refund required' WHERE order_id = $1`, [orderId]);
    } else if (status === 'cancelled') {
      await c.query(`UPDATE orders SET order_status = 'cancelled', note = 'Cancelled by admin' WHERE order_id = $1`, [orderId]);
      await c.query(`UPDATE payments SET payment_status = 'expired' WHERE order_id = $1 AND payment_status = 'initiated'`, [orderId]);
    } else {
      await c.query('UPDATE orders SET order_status = $2 WHERE order_id = $1', [orderId, status]);
    }
  });
  res.json({ ok: true });
}));

/* ---------- Distributors ---------- */
const DCOLS = 'distributor_id, company_name, contact_person, email, phone';

router.get('/distributors', ah(async (req, res) => {
  const { rows } = await query(`SELECT ${DCOLS} FROM distributors ORDER BY company_name`);
  res.json({ distributors: rows });
}));
router.post('/distributors', ah(async (req, res) => {
  const d = parse(schemas.distributor, req.body);
  const { rows: [r] } = await query(`INSERT INTO distributors (company_name, contact_person, email, phone) VALUES ($1,$2,$3,$4) RETURNING ${DCOLS}`,
    [d.company_name, d.contact_person || null, d.email || null, d.phone || null]);
  res.status(201).json({ distributor: r });
}));
router.put('/distributors/:id', ah(async (req, res) => {
  const d = parse(schemas.distributor, req.body);
  const { rows: [r] } = await query(`UPDATE distributors SET company_name=$2, contact_person=$3, email=$4, phone=$5 WHERE distributor_id=$1 RETURNING ${DCOLS}`,
    [id(req.params.id), d.company_name, d.contact_person || null, d.email || null, d.phone || null]);
  if (!r) throw new HttpError(404, 'Distributor not found');
  res.json({ distributor: r });
}));
router.delete('/distributors/:id', ah(async (req, res) => {
  const { rowCount } = await query('DELETE FROM distributors WHERE distributor_id = $1', [id(req.params.id)]); // FK blocks it if POs exist
  if (!rowCount) throw new HttpError(404, 'Distributor not found');
  res.json({ ok: true });
}));

/* ---------- Purchase orders ---------- */
const PO_TRANSITIONS = { draft: ['sent', 'cancelled'], sent: ['received', 'cancelled'], received: [], cancelled: [] };

router.get('/purchase-orders', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT po.po_id, po.status, po.created_at, po.received_at, d.company_name, u.full_name AS created_by,
            COALESCE(json_agg(json_build_object('product_id', i.product_id, 'name', p.name, 'quantity_ordered', i.quantity_ordered, 'unit_cost', i.unit_cost) ORDER BY i.product_id)
                     FILTER (WHERE i.product_id IS NOT NULL), '[]') AS items
       FROM purchase_orders po
       JOIN distributors d ON d.distributor_id = po.distributor_id
       JOIN users u ON u.user_id = po.created_by_admin_id
       LEFT JOIN purchase_order_items i ON i.po_id = po.po_id
       LEFT JOIN products p ON p.product_id = i.product_id
      GROUP BY po.po_id, d.company_name, u.full_name ORDER BY po.created_at DESC, po.po_id DESC LIMIT 200`);
  res.json({ purchase_orders: rows });
}));

router.post('/purchase-orders', ah(async (req, res) => {
  const d = parse(schemas.purchaseOrder, req.body);
  const uniq = new Set(d.items.map((i) => i.product_id));
  if (uniq.size !== d.items.length) throw new HttpError(400, 'Each product can appear only once per purchase order');
  const poId = await tx(async (c) => {
    const { rows: [po] } = await c.query('INSERT INTO purchase_orders (distributor_id, created_by_admin_id) VALUES ($1,$2) RETURNING po_id', [d.distributor_id, req.user.user_id]);
    await c.query(
      `INSERT INTO purchase_order_items (po_id, product_id, quantity_ordered, unit_cost)
       SELECT $1, t.product_id, t.qty, t.cost FROM unnest($2::int[], $3::int[], $4::numeric[]) AS t(product_id, qty, cost)`,
      [po.po_id, d.items.map((i) => i.product_id), d.items.map((i) => i.quantity_ordered), d.items.map((i) => i.unit_cost)]);
    return po.po_id;
  });
  res.status(201).json({ po_id: poId });
}));

router.put('/purchase-orders/:id/status', ah(async (req, res) => {
  const { status } = parse(schemas.status, req.body);
  const poId = id(req.params.id);
  await tx(async (c) => {
    const { rows: [po] } = await c.query('SELECT status FROM purchase_orders WHERE po_id = $1 FOR UPDATE', [poId]);
    if (!po) throw new HttpError(404, 'Purchase order not found');
    if (!(PO_TRANSITIONS[po.status] || []).includes(status)) throw new HttpError(409, `Cannot move a purchase order from ${po.status} to ${status}`);
    if (status === 'received') {
      await c.query(`SELECT 1 FROM products WHERE product_id IN (SELECT product_id FROM purchase_order_items WHERE po_id = $1) ORDER BY product_id FOR UPDATE`, [poId]);
      await c.query(`UPDATE products p SET stock_quantity = p.stock_quantity + i.quantity_ordered FROM purchase_order_items i WHERE i.product_id = p.product_id AND i.po_id = $1`, [poId]);
      await c.query('UPDATE purchase_orders SET status = $2, received_at = now() WHERE po_id = $1', [poId, status]);
    } else {
      await c.query('UPDATE purchase_orders SET status = $2 WHERE po_id = $1', [poId, status]);
    }
  });
  res.json({ ok: true });
}));

module.exports = router;
