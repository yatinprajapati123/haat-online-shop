const config = require('./config');
const { pool } = require('./db');
const { createApp } = require('./app');
const { expireStalePayments } = require('./services/payments');

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`Haat running at http://localhost:${config.port}  (${config.isProd ? 'production' : 'development'}, payments: ${config.paymentMode})`);
});

const timer = setInterval(() => expireStalePayments().catch((e) => console.error('[expiry job]', e.message)), 60 * 1000);

function shutdown() {
  clearInterval(timer);
  server.close(() => pool.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
