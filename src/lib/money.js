// Money is handled in integer paise (cents) to avoid floating-point drift.
const toCents = (value) => Math.round(Number(value) * 100);
const fromCents = (cents) => (cents / 100).toFixed(2);
module.exports = { toCents, fromCents };
