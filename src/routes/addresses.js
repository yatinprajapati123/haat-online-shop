const router = require('express').Router();
const { query, tx } = require('../db');
const ah = require('../lib/ah');
const { HttpError } = require('../lib/errors');
const { schemas, parse, id } = require('../lib/validators');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);
const COLS = 'address_id, street_address, city, state, postal_code, is_default';

router.get('/', ah(async (req, res) => {
  const { rows } = await query(`SELECT ${COLS} FROM addresses WHERE user_id = $1 AND is_active ORDER BY is_default DESC, address_id`, [req.user.user_id]);
  res.json({ addresses: rows });
}));

router.post('/', ah(async (req, res) => {
  const d = parse(schemas.address, req.body);
  const uid = req.user.user_id;
  const address = await tx(async (c) => {
    const { rows: [{ n }] } = await c.query('SELECT count(*)::int AS n FROM addresses WHERE user_id = $1 AND is_active', [uid]);
    if (n >= 10) throw new HttpError(400, 'You can save up to 10 addresses');
    const makeDefault = d.is_default || n === 0;
    if (makeDefault) await c.query('UPDATE addresses SET is_default = FALSE WHERE user_id = $1', [uid]);
    const { rows: [a] } = await c.query(
      `INSERT INTO addresses (user_id, street_address, city, state, postal_code, is_default) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLS}`,
      [uid, d.street_address, d.city, d.state, d.postal_code, makeDefault]);
    return a;
  });
  res.status(201).json({ address });
}));

router.put('/:id/default', ah(async (req, res) => {
  const aid = id(req.params.id);
  await tx(async (c) => {
    const { rows: [a] } = await c.query('SELECT 1 FROM addresses WHERE address_id = $1 AND user_id = $2 AND is_active FOR UPDATE', [aid, req.user.user_id]);
    if (!a) throw new HttpError(404, 'Address not found');
    await c.query('UPDATE addresses SET is_default = FALSE WHERE user_id = $1', [req.user.user_id]);
    await c.query('UPDATE addresses SET is_default = TRUE WHERE address_id = $1', [aid]);
  });
  res.json({ ok: true });
}));

// Soft delete: past orders keep pointing at the address they shipped to.
router.delete('/:id', ah(async (req, res) => {
  const { rowCount } = await query(
    'UPDATE addresses SET is_active = FALSE, is_default = FALSE WHERE address_id = $1 AND user_id = $2 AND is_active', [id(req.params.id), req.user.user_id]);
  if (!rowCount) throw new HttpError(404, 'Address not found');
  res.json({ ok: true });
}));

module.exports = router;
