// Builds a standard UPI deep link (NPCI spec) that any UPI app can scan.
function buildUpiUri({ vpa, payeeName, amount, orderId }) {
  if (!/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(vpa)) throw new Error('Invalid UPI VPA in configuration');
  const params = [
    ['pa', vpa],
    ['pn', payeeName],
    ['am', amount],
    ['cu', 'INR'],
    ['tr', `ORD${orderId}`],
    ['tn', `Order ${orderId}`],
  ];
  return 'upi://pay?' + params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}
module.exports = { buildUpiUri };
