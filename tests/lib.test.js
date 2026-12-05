const test = require('node:test');
const assert = require('node:assert/strict');
const { sign, verify } = require('../src/lib/signature');
const { buildUpiUri } = require('../src/lib/upi');
const { toCents, fromCents } = require('../src/lib/money');

const SECRET = 'a-test-secret-value-1234';

test('signature: valid body verifies', () => {
  const body = Buffer.from('{"event":"payment.paid","order_id":1}');
  assert.equal(verify(body, sign(body, SECRET), SECRET), true);
});
test('signature: tampered body, wrong secret and junk are rejected', () => {
  const body = Buffer.from('{"amount":"10.00"}');
  const sig = sign(body, SECRET);
  assert.equal(verify(Buffer.from('{"amount":"1.00"}'), sig, SECRET), false);
  assert.equal(verify(body, sig, 'another-secret-value-9999'), false);
  assert.equal(verify(body, 'nothex', SECRET), false);
  assert.equal(verify(body, undefined, SECRET), false);
  assert.equal(verify(body, '', SECRET), false);
});
test('money: integer paise maths has no float drift', () => {
  assert.equal(toCents('499.00') * 2, 99800);
  assert.equal(fromCents(toCents('0.10') + toCents('0.20')), '0.30');
  assert.equal(fromCents(toCents('1299.99')), '1299.99');
});
test('upi: builds a scannable link and rejects bad VPA', () => {
  const uri = buildUpiUri({ vpa: 'shop@okaxis', payeeName: 'Haat Store', amount: '998.00', orderId: 5001 });
  assert.match(uri, /^upi:\/\/pay\?pa=shop%40okaxis&pn=Haat%20Store&am=998\.00&cu=INR&tr=ORD5001/);
  assert.throws(() => buildUpiUri({ vpa: 'bad vpa&x=1', payeeName: 'x', amount: '1.00', orderId: 1 }));
});
