const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { query } = require('../db');
const ah = require('../lib/ah');
const { HttpError } = require('../lib/errors');
const { schemas, parse } = require('../lib/validators');
const { requireAuth } = require('../middleware/auth');

const BCRYPT_COST = 12;
// Used so a login for an unknown email takes as long as one for a real account (no user enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer-password', BCRYPT_COST);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

const call = (obj, fn, ...args) => new Promise((resolve, reject) => obj[fn](...args, (e) => (e ? reject(e) : resolve())));

// New session id on every login/registration prevents session fixation.
async function startSession(req, user) {
  await call(req.session, 'regenerate');
  req.session.userId = user.user_id;
  req.session.csrf = crypto.randomBytes(32).toString('hex');
  await call(req.session, 'save');
}

const publicUser = (u) => ({ user_id: u.user_id, full_name: u.full_name, email: u.email, phone: u.phone, role: u.role });

router.post('/register', authLimiter, ah(async (req, res) => {
  const d = parse(schemas.register, req.body);
  const hash = await bcrypt.hash(d.password, BCRYPT_COST);
  const { rows: [u] } = await query(
    `INSERT INTO users (full_name, email, password_hash, phone) VALUES ($1, $2, $3, $4)
     RETURNING user_id, full_name, email, phone, role`, [d.full_name, d.email, hash, d.phone || null]);
  await startSession(req, u);
  res.status(201).json({ user: publicUser(u), cartCount: 0, csrfToken: req.session.csrf });
}));

router.post('/login', authLimiter, ah(async (req, res) => {
  const d = parse(schemas.login, req.body);
  const { rows: [u] } = await query('SELECT user_id, full_name, email, phone, role, password_hash FROM users WHERE email = $1', [d.email]);
  const ok = await bcrypt.compare(d.password, u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) throw new HttpError(401, 'Incorrect email or password');
  await startSession(req, u);
  const { rows: [{ n }] } = await query('SELECT COALESCE(SUM(quantity),0)::int AS n FROM cart_items WHERE user_id = $1', [u.user_id]);
  res.json({ user: publicUser(u), cartCount: n, csrfToken: req.session.csrf });
}));

router.post('/logout', ah(async (req, res) => {
  await call(req.session, 'destroy').catch(() => {});
  res.clearCookie('sid', { httpOnly: true, sameSite: 'strict', secure: config.isProd });
  res.json({ ok: true });
}));

router.get('/me', ah(async (req, res) => {
  const base = { sandbox: config.paymentMode === 'sandbox' };
  if (!req.session.userId) return res.json({ ...base, user: null, cartCount: 0 });
  const { rows: [u] } = await query('SELECT user_id, full_name, email, phone, role FROM users WHERE user_id = $1', [req.session.userId]);
  if (!u) return res.json({ ...base, user: null, cartCount: 0 });
  const { rows: [{ n }] } = await query('SELECT COALESCE(SUM(quantity),0)::int AS n FROM cart_items WHERE user_id = $1', [u.user_id]);
  res.json({ ...base, user: publicUser(u), cartCount: n });
}));

router.put('/profile', requireAuth, ah(async (req, res) => {
  const d = parse(schemas.profile, req.body);
  const { rows: [u] } = await query(
    'UPDATE users SET full_name = $2, phone = $3 WHERE user_id = $1 RETURNING user_id, full_name, email, phone, role',
    [req.user.user_id, d.full_name, d.phone || null]);
  res.json({ user: publicUser(u) });
}));

router.put('/password', requireAuth, authLimiter, ah(async (req, res) => {
  const d = parse(schemas.password, req.body);
  const { rows: [u] } = await query('SELECT password_hash FROM users WHERE user_id = $1', [req.user.user_id]);
  if (!(await bcrypt.compare(d.current_password, u.password_hash))) throw new HttpError(400, 'Current password is incorrect');
  const hash = await bcrypt.hash(d.new_password, BCRYPT_COST);
  await query('UPDATE users SET password_hash = $2 WHERE user_id = $1', [req.user.user_id, hash]);
  await startSession(req, req.user); // rotate the session after a credential change
  res.json({ ok: true, csrfToken: req.session.csrf });
}));

module.exports = router;
