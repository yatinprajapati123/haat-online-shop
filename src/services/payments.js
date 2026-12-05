const { query, tx } = require('../db');
const { HttpError } = require('../lib/errors');
const { toCents } = require('../lib/money');
const { sendReceipt } = require('./mailer');

/**
 * Applies a (signature-verified) gateway event. Everything happens in ONE transaction with row
 * locks, so two webhooks or two buyers can never oversell stock or confirm an order twice.
 * Returns a short status string; throws HttpError for events that must be rejected.
 */
async function processPaymentEvent(ev) {
  let confirmedOrderId = null;

  const result = await tx(async (c) => {
    const { rows: [pay] } = await c.query(
      `SELECT p.payment_id, p.payment_status, p.expires_at, o.order_id, o.user_id, o.order_status, o.total_amount
         FROM payments p JOIN orders o ON o.order_id = p.order_id
        WHERE p.order_id = $1
          FOR UPDATE OF p, o`, [ev.order_id]);
    if (!pay) throw new HttpError(404, 'Unknown order');
    if (pay.payment_status === 'paid') return 'duplicate_ignored';

    if (ev.event === 'payment.failed') {
      await c.query(`UPDATE payments SET payment_status = 'failed', webhook_verified = TRUE WHERE payment_id = $1`, [pay.payment_id]);
      return 'marked_failed';
    }

    if (pay.payment_status !== 'initiated') {
      throw new HttpError(409, 'This payment is no longer payable');
    }
    if (new Date(pay.expires_at) <= new Date()) {
      await c.query(`UPDATE payments SET payment_status = 'expired' WHERE payment_id = $1`, [pay.payment_id]);
      throw new HttpError(410, 'This payment QR has expired');
    }

    if (toCents(ev.amount) !== toCents(pay.total_amount)) {
      console.warn(`[payments] amount mismatch on order ${pay.order_id}: got ${ev.amount}, expected ${pay.total_amount}`);
      throw new HttpError(422, 'Amount does not match the order total');
    }

    await c.query(
      `UPDATE payments SET payment_status = 'paid', webhook_verified = TRUE, gateway_txn_id = $2, paid_at = now()
        WHERE payment_id = $1`, [pay.payment_id, ev.txn_id]);

    if (pay.order_status !== 'pending') {
      await c.query(`UPDATE orders SET note = $2 WHERE order_id = $1`,
        [pay.order_id, `Payment received after the order was ${pay.order_status} - refund required`]);
      return 'late_payment_refund_required';
    }

    // Lock the product rows in a fixed order (prevents deadlocks) and re-check stock.
    const { rows: lines } = await c.query(
      `SELECT oi.product_id, oi.quantity, p.stock_quantity
         FROM order_items oi JOIN products p ON p.product_id = oi.product_id
        WHERE oi.order_id = $1 ORDER BY oi.product_id FOR UPDATE OF p`, [pay.order_id]);

    if (lines.some((l) => l.stock_quantity < l.quantity)) {
      await c.query(`UPDATE orders SET order_status = 'cancelled', note = 'Item went out of stock before payment cleared - refund required' WHERE order_id = $1`, [pay.order_id]);
      return 'out_of_stock_refund_required';
    }

    await c.query(
      `UPDATE products p SET stock_quantity = p.stock_quantity - oi.quantity
         FROM order_items oi WHERE oi.product_id = p.product_id AND oi.order_id = $1`, [pay.order_id]);
    await c.query(`UPDATE orders SET order_status = 'confirmed' WHERE order_id = $1`, [pay.order_id]);
    await c.query(
      `DELETE FROM cart_items WHERE user_id = $1
          AND product_id IN (SELECT product_id FROM order_items WHERE order_id = $2)`, [pay.user_id, pay.order_id]);
    confirmedOrderId = pay.order_id;
    return 'confirmed';
  });

  if (confirmedOrderId) sendReceipt(confirmedOrderId).catch((e) => console.error('[receipt]', e.message));
  return result;
}

/** Background job: expire unpaid QR sessions, then cancel orders that were never paid for 24h. */
async function expireStalePayments() {
  await query(`UPDATE payments SET payment_status = 'expired' WHERE payment_status = 'initiated' AND expires_at < now()`);
  await query(
    `UPDATE orders o SET order_status = 'cancelled', note = 'Not paid in time'
       FROM payments p
      WHERE p.order_id = o.order_id AND o.order_status = 'pending'
        AND p.payment_status IN ('expired','failed') AND o.created_at < now() - interval '24 hours'`);
}

module.exports = { processPaymentEvent, expireStalePayments };
