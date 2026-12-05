const QRCode = require('qrcode');
const config = require('../config');
const { query, tx } = require('../db');
const { HttpError } = require('../lib/errors');
const { toCents, fromCents } = require('../lib/money');
const { buildUpiUri } = require('../lib/upi');

const MAX_OPEN_UNPAID = 5;

async function createOrder(userId, addressId) {
  return tx(async (c) => {
    const { rows: [addr] } = await c.query(
      'SELECT address_id FROM addresses WHERE address_id = $1 AND user_id = $2 AND is_active', [addressId, userId]);
    if (!addr) throw new HttpError(400, 'Please choose a valid delivery address');

    const { rows: [{ open }] } = await c.query(
      `SELECT count(*)::int AS open FROM orders o JOIN payments p ON p.order_id = o.order_id
        WHERE o.user_id = $1 AND o.order_status = 'pending' AND p.payment_status = 'initiated'`, [userId]);
    if (open >= MAX_OPEN_UNPAID) throw new HttpError(429, 'You have several unpaid orders. Please pay or cancel them first.');

    const { rows: items } = await c.query(
      `SELECT ci.product_id, ci.quantity, p.price, p.name, p.stock_quantity
         FROM cart_items ci JOIN products p ON p.product_id = ci.product_id
        WHERE ci.user_id = $1 AND p.is_active
        ORDER BY ci.product_id FOR SHARE OF p`, [userId]);
    if (!items.length) throw new HttpError(400, 'Your cart is empty');
    for (const it of items) {
      if (it.stock_quantity < it.quantity) {
        throw new HttpError(409, it.stock_quantity === 0 ? `"${it.name}" is out of stock` : `Only ${it.stock_quantity} of "${it.name}" left in stock`);
      }
    }

    const total = items.reduce((s, i) => s + toCents(i.price) * i.quantity, 0);
    const { rows: [order] } = await c.query(
      'INSERT INTO orders (user_id, address_id, total_amount) VALUES ($1, $2, $3) RETURNING order_id', [userId, addressId, fromCents(total)]);

    await c.query(
      `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
       SELECT $1, t.product_id, t.quantity, t.price
         FROM unnest($2::int[], $3::int[], $4::numeric[]) AS t(product_id, quantity, price)`,
      [order.order_id, items.map((i) => i.product_id), items.map((i) => i.quantity), items.map((i) => i.price)]);

    const uri = buildUpiUri({ vpa: config.upiVpa, payeeName: config.upiPayeeName, amount: fromCents(total), orderId: order.order_id });
    await c.query(
      `INSERT INTO payments (order_id, upi_qr_string, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
      [order.order_id, uri, config.qrTtlMinutes]);
    return order.order_id;
  });
}

async function getOrderDetail(orderId, userId) {
  const params = [orderId];
  let ownerSql = '';
  if (userId != null) { params.push(userId); ownerSql = 'AND o.user_id = $2'; }
  const { rows: [order] } = await query(
    `SELECT o.order_id, o.user_id, o.total_amount, o.order_status, o.note, o.created_at,
            a.street_address, a.city, a.state, a.postal_code,
            u.full_name AS customer_name, u.email AS customer_email,
            p.payment_status, p.expires_at, p.paid_at, p.gateway_txn_id, p.upi_qr_string
       FROM orders o
       JOIN addresses a ON a.address_id = o.address_id
       JOIN users u ON u.user_id = o.user_id
       LEFT JOIN payments p ON p.order_id = o.order_id
      WHERE o.order_id = $1 ${ownerSql}`, params);
  if (!order) throw new HttpError(404, 'Order not found');

  const { rows: items } = await query(
    `SELECT oi.product_id, p.name, oi.quantity, oi.unit_price
       FROM order_items oi JOIN products p ON p.product_id = oi.product_id
      WHERE oi.order_id = $1 ORDER BY oi.order_item_id`, [orderId]);

  const payable = order.order_status === 'pending' && order.payment_status === 'initiated' && new Date(order.expires_at) > new Date();
  const qr = payable ? await QRCode.toDataURL(order.upi_qr_string, { margin: 1, width: 300, errorCorrectionLevel: 'M' }) : null;

  return {
    order_id: order.order_id, total_amount: order.total_amount, order_status: order.order_status,
    note: order.note, created_at: order.created_at,
    customer: { name: order.customer_name, email: order.customer_email },
    address: { street_address: order.street_address, city: order.city, state: order.state, postal_code: order.postal_code },
    payment: { status: order.payment_status, expires_at: order.expires_at, paid_at: order.paid_at, txn_id: order.gateway_txn_id, qr, upi_uri: payable ? order.upi_qr_string : null },
    items,
    sandbox: config.paymentMode === 'sandbox',
  };
}

async function retryPayment(orderId, userId) {
  return tx(async (c) => {
    const { rows: [row] } = await c.query(
      `SELECT o.order_status, o.total_amount, p.payment_status
         FROM orders o JOIN payments p ON p.order_id = o.order_id
        WHERE o.order_id = $1 AND o.user_id = $2 FOR UPDATE OF o, p`, [orderId, userId]);
    if (!row) throw new HttpError(404, 'Order not found');
    if (row.order_status !== 'pending') throw new HttpError(409, 'This order can no longer be paid');
    if (row.payment_status === 'paid') throw new HttpError(409, 'This order is already paid');

    const { rows: stock } = await c.query(
      `SELECT p.name, p.stock_quantity, oi.quantity FROM order_items oi JOIN products p ON p.product_id = oi.product_id WHERE oi.order_id = $1`, [orderId]);
    const short = stock.find((s) => s.stock_quantity < s.quantity);
    if (short) throw new HttpError(409, `"${short.name}" no longer has enough stock`);

    const uri = buildUpiUri({ vpa: config.upiVpa, payeeName: config.upiPayeeName, amount: row.total_amount, orderId });
    await c.query(
      `UPDATE payments SET payment_status = 'initiated', upi_qr_string = $2, expires_at = now() + make_interval(mins => $3) WHERE order_id = $1`,
      [orderId, uri, config.qrTtlMinutes]);
  });
}

async function cancelOwnOrder(orderId, userId) {
  return tx(async (c) => {
    const { rows: [row] } = await c.query(
      `SELECT o.order_status, p.payment_status FROM orders o JOIN payments p ON p.order_id = o.order_id
        WHERE o.order_id = $1 AND o.user_id = $2 FOR UPDATE OF o, p`, [orderId, userId]);
    if (!row) throw new HttpError(404, 'Order not found');
    if (row.order_status !== 'pending' || row.payment_status === 'paid') throw new HttpError(409, 'Only unpaid orders can be cancelled here');
    await c.query(`UPDATE orders SET order_status = 'cancelled', note = 'Cancelled by customer' WHERE order_id = $1`, [orderId]);
    await c.query(`UPDATE payments SET payment_status = 'expired' WHERE order_id = $1 AND payment_status = 'initiated'`, [orderId]);
  });
}

module.exports = { createOrder, getOrderDetail, retryPayment, cancelOwnOrder };
