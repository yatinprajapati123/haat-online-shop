const crypto = require('crypto');
const { HttpError } = require('../lib/errors');

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function issueToken(req) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(32).toString('hex');
  return req.session.csrf;
}

// Synchronizer-token CSRF defence + Origin check, applied to every state-changing /api route.
function csrfProtect(req, res, next) {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin) {
    let host = null;
    try { host = new URL(origin).host; } catch (_) { /* invalid */ }
    if (host !== req.get('host')) return next(new HttpError(403, 'Cross-origin request blocked'));
  }
  const sent = req.get('x-csrf-token');
  const expected = req.session && req.session.csrf;
  if (!sent || !expected || !safeEqual(sent, expected)) {
    const err = new HttpError(403, 'Security token missing or expired. Please retry.');
    err.code = 'CSRF';
    return next(err);
  }
  next();
}

module.exports = { csrfProtect, issueToken };
