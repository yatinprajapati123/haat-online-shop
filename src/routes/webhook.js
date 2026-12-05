const config = require('../config');
const ah = require('../lib/ah');
const { HttpError } = require('../lib/errors');
const { verify } = require('../lib/signature');
const { schemas, parse } = require('../lib/validators');
const { processPaymentEvent } = require('../services/payments');

/**
 * POST /api/webhooks/payment   (mounted with express.raw so the exact bytes can be verified)
 * Header  X-Signature: hex(HMAC-SHA256(rawBody, WEBHOOK_SECRET))
 * Body    {"event":"payment.paid","order_id":5001,"txn_id":"UPI409812349876","amount":"998.00"}
 * To use Razorpay / Cashfree / PhonePe, translate their payload and signature scheme here.
 */
module.exports = ah(async (req, res) => {
  const raw = req.body;
  if (!Buffer.isBuffer(raw) || raw.length === 0) throw new HttpError(400, 'Empty body');
  if (!verify(raw, req.get('x-signature'), config.webhookSecret)) throw new HttpError(401, 'Invalid signature');
  let payload;
  try { payload = JSON.parse(raw.toString('utf8')); } catch (_) { throw new HttpError(400, 'Invalid JSON'); }
  const result = await processPaymentEvent(parse(schemas.webhook, payload));
  res.json({ received: true, result });
});
