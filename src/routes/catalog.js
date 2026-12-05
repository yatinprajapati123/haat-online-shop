const router = require('express').Router();
const { query } = require('../db');
const ah = require('../lib/ah');
const { HttpError } = require('../lib/errors');
const { id } = require('../lib/validators');

const SORTS = {
  newest: 'created_at DESC, product_id DESC',
  price_asc: 'price ASC, product_id',
  price_desc: 'price DESC, product_id',
  name: 'name ASC, product_id',
};
const COLS = 'product_id, name, description, category, price, stock_quantity, image_url';

router.get('/categories', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT category, count(*)::int AS count FROM products WHERE is_active AND category IS NOT NULL GROUP BY category ORDER BY category`);
  res.json({ categories: rows });
}));

router.get('/', ah(async (req, res) => {
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 10000);
  const limit = 12;
  const category = typeof req.query.category === 'string' && req.query.category ? req.query.category.slice(0, 100) : null;
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? '%' + req.query.q.trim().slice(0, 100).replace(/[\\%_]/g, '\\$&') + '%' : null;
  const order = SORTS[req.query.sort] || SORTS.newest; // whitelist: never interpolate user input
  const { rows } = await query(
    `SELECT ${COLS}, count(*) OVER()::int AS total FROM products
      WHERE is_active AND ($1::text IS NULL OR category = $1)
        AND ($2::text IS NULL OR name ILIKE $2 OR description ILIKE $2)
      ORDER BY ${order} LIMIT $3 OFFSET $4`, [category, q, limit, (page - 1) * limit]);
  const total = rows[0] ? rows[0].total : 0;
  res.json({ products: rows.map(({ total: _t, ...p }) => p), page, pages: Math.max(1, Math.ceil(total / limit)), total });
}));

router.get('/:id', ah(async (req, res) => {
  const { rows: [p] } = await query(`SELECT ${COLS} FROM products WHERE product_id = $1 AND is_active`, [id(req.params.id)]);
  if (!p) throw new HttpError(404, 'Product not found');
  res.json({ product: p });
}));

module.exports = router;
