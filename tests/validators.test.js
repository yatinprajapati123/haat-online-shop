const test = require('node:test');
const assert = require('node:assert/strict');
const { schemas, parse, id } = require('../src/lib/validators');

test('validators: registration rules', () => {
  const ok = parse(schemas.register, { full_name: 'Asha Patel', email: ' ASHA@Example.com ', password: 'abcdefg1' });
  assert.equal(ok.email, 'asha@example.com');
  assert.throws(() => parse(schemas.register, { full_name: 'A', email: 'x', password: 'short' }));
  assert.throws(() => parse(schemas.register, { full_name: 'Asha', email: 'a@b.co', password: 'nonumbers' }));
});
test('validators: role cannot be injected via registration', () => {
  const ok = parse(schemas.register, { full_name: 'Eve Evil', email: 'e@e.co', password: 'abcdefg1', role: 'admin' });
  assert.equal(ok.role, undefined);
});
test('validators: PIN, image url and ids', () => {
  assert.throws(() => parse(schemas.address, { street_address: '12 MG Road', city: 'Vadodara', state: 'Gujarat', postal_code: '12' }));
  assert.equal(parse(schemas.address, { street_address: '12 MG Road', city: 'Vadodara', state: 'Gujarat', postal_code: '390001' }).is_default, false);
  assert.throws(() => parse(schemas.product, { name: 'Pen', category: 'Stationery', price: 10, stock_quantity: 1, low_stock_threshold: 1, image_url: 'javascript:alert(1)' }));
  assert.throws(() => parse(schemas.product, { name: 'Pen', category: 'Stationery', price: -5, stock_quantity: 1, low_stock_threshold: 1 }));
  assert.equal(id('42'), 42);
  assert.throws(() => id('1; DROP TABLE users'));
  assert.throws(() => id('-1'));
});
test('validators: webhook payload shape', () => {
  assert.ok(parse(schemas.webhook, { event: 'payment.paid', order_id: 7, txn_id: 'UTR1', amount: '998.00' }));
  assert.throws(() => parse(schemas.webhook, { event: 'payment.refunded', order_id: 7, txn_id: 'x', amount: '1' }));
});
