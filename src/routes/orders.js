const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { query } = require('../db');
const ah = require('../lib/ah');
const { HttpError } = require('../lib/errors');
const { schemas, parse, id } = require('../lib/validators');
const { requireAuth } = require('../middleware/auth');
const { createOrder, getOrderDetail, retryPayment, cancelOwnOrder } = require('../services/orders');
const { processPaymentEvent } = require('../services/payments');

router.use(requireAuth);

const checkoutLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many checkout attempts. Please try again later.' } });

router.get('/', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT o.order_id, o.total_amount, o.order_status, o.created_at, p.payment_status,
            (SELECT COALESCE(SUM(quantity),0)::int FROM order_items WHERE order_id = o.order_id) AS item_count
       FROM orders o LEFT JOIN payments p ON p.order_id = o.order_id
      WHERE o.user_id = $1 ORDER BY o.created_at DESC, o.order_id DESC LIMIT 100`, [req.user.user_id]);
  res.json({ orders: rows });
}));

router.post('/', checkoutLimiter, ah(async (req, res) => {
  const d = parse(schemas.checkout, req.body);
  const orderId = await createOrder(req.user.user_id, d.address_id);
  res.status(201).json({ order_id: orderId });
}));

router.get('/:id', ah(async (req, res) => {
  res.json({ order: await getOrderDetail(id(req.params.id), req.user.user_id) });
}));

router.post('/:id/retry-payment', checkoutLimiter, ah(async (req, res) => {
  await retryPayment(id(req.params.id), req.user.user_id);
  res.json({ order: await getOrderDetail(id(req.params.id), req.user.user_id) });
}));

router.post('/:id/cancel', ah(async (req, res) => {
  await cancelOwnOrder(id(req.params.id), req.user.user_id);
  res.json({ ok: true });
}));

// DEVELOPMENT ONLY. Plays the role of the UPI gateway: builds a signed payment event and feeds it
// through exactly the same code path as the real webhook. Does not exist when PAYMENT_MODE=live.
if (config.paymentMode === 'sandbox') {
  router.post('/:id/simulate-payment', ah(async (req, res) => {
    const orderId = id(req.params.id);
    const { rows: [o] } = await query(
      `SELECT o.total_amount, o.order_status, p.payment_status, p.expires_at
         FROM orders o JOIN payments p ON p.order_id = o.order_id
        WHERE o.order_id = $1 AND o.user_id = $2`,
      [orderId, req.user.user_id]);
    if (!o) throw new HttpError(404, 'Order not found');
    if (o.order_status !== 'pending') throw new HttpError(409, 'This order can no longer be paid');
    if (o.payment_status !== 'initiated') throw new HttpError(409, 'This payment is no longer payable');
    if (new Date(o.expires_at) <= new Date()) throw new HttpError(410, 'This payment QR has expired');
    const body = Buffer.from(JSON.stringify({ event: 'payment.paid', order_id: orderId, txn_id: `SANDBOX${Date.now()}${orderId}`, amount: o.total_amount }));
    const result = await processPaymentEvent(JSON.parse(body.toString()));
    res.json({ result });
  }));
}

module.exports = router;
