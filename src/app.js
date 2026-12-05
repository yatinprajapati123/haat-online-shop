const path = require('path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');
const PgStore = require('connect-pg-simple')(session);
const rateLimit = require('express-rate-limit');
const config = require('./config');
const { pool, query } = require('./db');
const ah = require('./lib/ah');
const { csrfProtect, issueToken } = require('./middleware/csrf');
const { notFound, errorHandler } = require('./middleware/errors');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'https:'],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        'base-uri': ["'self'"],
        'form-action': ["'self'"],
        'upgrade-insecure-requests': config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));

  app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: config.isProd ? '1h' : 0, index: 'index.html' }));

  app.get('/healthz', ah(async (req, res) => { await query('SELECT 1'); res.json({ ok: true }); }));

  // Payment gateway webhook: raw body (for signature check), no cookies/sessions/CSRF.
  app.post('/api/webhooks/payment',
    rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }),
    express.raw({ type: '*/*', limit: '20kb' }),
    require('./routes/webhook'));

  app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' } }));
  app.use('/api', express.json({ limit: '50kb' }));
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.use(session({
    store: new PgStore({ pool, tableName: 'session' }),
    name: 'sid',
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: config.isProd, sameSite: 'strict', maxAge: 7 * 24 * 60 * 60 * 1000 },
  }));

  app.get('/api/csrf', (req, res) => res.json({ csrfToken: issueToken(req) }));
  app.use('/api', csrfProtect);

  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/products', require('./routes/catalog'));
  app.use('/api/cart', require('./routes/cart'));
  app.use('/api/addresses', require('./routes/addresses'));
  app.use('/api/orders', require('./routes/orders'));
  app.use('/api/admin', require('./routes/admin'));

  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
