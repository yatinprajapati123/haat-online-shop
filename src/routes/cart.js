const router = require('express').Router();
const { query } = require('../db');
const ah = require('../lib/ah');
const { HttpError } = require('../lib/errors');
const { schemas, parse, id } = require('../lib/validators');
const { requireAuth } = require('../middleware/auth');
const { toCents, fromCents } = require('../lib/money');

router.use(requireAuth);

async function loadCart(userId) {
  const { rows } = await query(
    `SELECT ci.product_id, ci.quantity, p.name, p.price, p.image_url, p.category, p.stock_quantity
       FROM cart_items ci JOIN products p ON p.product_id = ci.product_id
      WHERE ci.user_id = $1 AND p.is_active ORDER BY ci.cart_item_id`, [userId]);
  const total = rows.reduce((s, i) => s + toCents(i.price) * i.quantity, 0);
  return { items: rows, total: fromCents(total), count: rows.reduce((s, i) => s + i.quantity, 0) };
}

router.get('/', ah(async (req, res) => res.json(await loadCart(req.user.user_id))));

// Quantity is always clamped to live stock inside the SQL statement itself.
router.post('/', ah(async (req, res) => {
  const d = parse(schemas.cartAdd, req.body);
  const { rows } = await query(
    `INSERT INTO cart_items (user_id, product_id, quantity)
     SELECT $1, p.product_id, LEAST($3::int, p.stock_quantity) FROM products p
      WHERE p.product_id = $2 AND p.is_active AND p.stock_quantity > 0
     ON CONFLICT (user_id, product_id)
     DO UPDATE SET quantity = LEAST(cart_items.quantity + $3::int, (SELECT stock_quantity FROM products WHERE product_id = $2))
     RETURNING quantity`, [req.user.user_id, d.product_id, d.quantity]);
  if (!rows[0]) throw new HttpError(409, 'This product is out of stock');
  res.status(201).json(await loadCart(req.user.user_id));
}));

router.put('/:productId', ah(async (req, res) => {
  const d = parse(schemas.cartSet, req.body);
  const { rowCount } = await query(
    `UPDATE cart_items SET quantity = GREATEST(1, LEAST($3::int, (SELECT stock_quantity FROM products WHERE product_id = $2)))
      WHERE user_id = $1 AND product_id = $2`, [req.user.user_id, id(req.params.productId), d.quantity]);
  if (!rowCount) throw new HttpError(404, 'Item not in cart');
  res.json(await loadCart(req.user.user_id));
}));

router.delete('/:productId', ah(async (req, res) => {
  await query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2', [req.user.user_id, id(req.params.productId)]);
  res.json(await loadCart(req.user.user_id));
}));

module.exports = router;
