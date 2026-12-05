const { z } = require('zod');
const { HttpError } = require('./errors');

const password = z.string().min(8, 'At least 8 characters').max(72, 'At most 72 characters')
  .regex(/[A-Za-z]/, 'Must contain a letter').regex(/[0-9]/, 'Must contain a number');
const email = z.string().trim().toLowerCase().email('Enter a valid email').max(150);
const phone = z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, 'Enter a valid phone number');
const money = z.coerce.number().min(0).max(10000000).transform((n) => n.toFixed(2));
const intId = z.coerce.number().int().min(1).max(2147483647);
const imageUrl = z.string().trim().max(255).refine((v) => v === '' || /^(https:\/\/|\/)[^\s"'<>]+$/.test(v), 'Must be an https:// URL or a /path');

const schemas = {
  register: z.object({ full_name: z.string().trim().min(2).max(100), email, password, phone: phone.optional().or(z.literal('')) }),
  login: z.object({ email, password: z.string().min(1).max(200) }),
  profile: z.object({ full_name: z.string().trim().min(2).max(100), phone: phone.optional().or(z.literal('')) }),
  password: z.object({ current_password: z.string().min(1).max(200), new_password: password }),
  address: z.object({
    street_address: z.string().trim().min(5).max(300),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    postal_code: z.string().trim().regex(/^[1-9][0-9]{5}$/, 'Enter a valid 6-digit PIN code'),
    is_default: z.boolean().optional().default(false),
  }),
  cartAdd: z.object({ product_id: intId, quantity: z.coerce.number().int().min(1).max(20).default(1) }),
  cartSet: z.object({ quantity: z.coerce.number().int().min(1).max(20) }),
  checkout: z.object({ address_id: intId }),
  product: z.object({
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(5000).optional().default(''),
    category: z.string().trim().min(2).max(100),
    price: money,
    stock_quantity: z.coerce.number().int().min(0).max(1000000),
    low_stock_threshold: z.coerce.number().int().min(0).max(1000000),
    image_url: imageUrl.optional().default(''),
    is_active: z.boolean().optional().default(true),
  }),
  distributor: z.object({
    company_name: z.string().trim().min(2).max(150),
    contact_person: z.string().trim().max(100).optional().default(''),
    email: z.union([email, z.literal('')]).optional().default(''),
    phone: z.union([phone, z.literal('')]).optional().default(''),
  }),
  purchaseOrder: z.object({
    distributor_id: intId,
    items: z.array(z.object({ product_id: intId, quantity_ordered: z.coerce.number().int().min(1).max(1000000), unit_cost: money })).min(1).max(100),
  }),
  status: z.object({ status: z.string().trim().min(1).max(20) }),
  webhook: z.object({
    event: z.enum(['payment.paid', 'payment.failed']),
    order_id: intId,
    txn_id: z.string().trim().min(1).max(150),
    amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  }),
};

function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    throw new HttpError(400, 'Please check your input', r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  }
  return r.data;
}

function id(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new HttpError(404, 'Not found');
  return n;
}

module.exports = { schemas, parse, id };
