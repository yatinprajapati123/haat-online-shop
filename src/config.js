require('dotenv').config();

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function required(name) {
  const v = env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}

const config = {
  isProd,
  port: Number(env.PORT || 3000),
  databaseUrl: required('DATABASE_URL'),
  dbSsl: env.DB_SSL === 'true',
  sessionSecret: required('SESSION_SECRET'),
  webhookSecret: required('WEBHOOK_SECRET'),
  upiVpa: env.UPI_VPA || 'yourshop@upi',
  upiPayeeName: env.UPI_PAYEE_NAME || 'Haat',
  qrTtlMinutes: Math.min(Math.max(Number(env.QR_TTL_MINUTES || 10), 1), 60),
  paymentMode: env.PAYMENT_MODE === 'live' ? 'live' : 'sandbox',
  trustProxy: env.TRUST_PROXY === 'true',
};

if (config.sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');
if (config.webhookSecret.length < 16) throw new Error('WEBHOOK_SECRET must be at least 16 characters.');
if (isProd && config.paymentMode === 'sandbox') {
  throw new Error('PAYMENT_MODE=sandbox is not allowed when NODE_ENV=production. Set PAYMENT_MODE=live.');
}

module.exports = config;
