const { query } = require('../db');
const { HttpError } = require('../lib/errors');

async function requireAuth(req, res, next) {
  try {
    if (!req.session || !req.session.userId) throw new HttpError(401, 'Please sign in to continue');
    const { rows } = await query('SELECT user_id, full_name, email, phone, role FROM users WHERE user_id = $1', [req.session.userId]);
    if (!rows[0]) {
      req.session.destroy(() => {});
      throw new HttpError(401, 'Please sign in to continue');
    }
    req.user = rows[0];
    next();
  } catch (err) { next(err); }
}

// Role is re-read from the database on every request, never trusted from the client or a stale session.
function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  next(new HttpError(403, 'Admin access required'));
}

module.exports = { requireAuth, requireAdmin };
