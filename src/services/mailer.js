const { query } = require('../db');

// Receipt "email". It logs to the console so the project runs with zero setup.
// To send real emails, install nodemailer and send `text` to `to` inside this function.
async function sendReceipt(orderId) {
  const { rows } = await query(
    `SELECT o.order_id, o.total_amount, u.email, u.full_name FROM orders o JOIN users u ON u.user_id = o.user_id WHERE o.order_id = $1`, [orderId]);
  if (!rows[0]) return;
  const { rows: items } = await query(
    `SELECT p.name, oi.quantity, oi.unit_price FROM order_items oi JOIN products p ON p.product_id = oi.product_id WHERE oi.order_id = $1`, [orderId]);
  const text = [`Hi ${rows[0].full_name}, thank you for your order #${orderId}.`,
    ...items.map((i) => `  ${i.quantity} x ${i.name} @ Rs ${i.unit_price}`),
    `Total paid: Rs ${rows[0].total_amount}`].join('\n');
  console.log(`[receipt] To: ${rows[0].email}\n${text}\n`);
}

module.exports = { sendReceipt };
