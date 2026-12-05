const bcrypt = require('bcryptjs');
const { pool } = require('../db');

const PRODUCTS = [
  ['Copper Water Bottle 1L', 'Hand-finished pure copper bottle. Leak-proof lid.', 'Kitchen', 899, 40, 10],
  ['Cast Iron Tawa 12"', 'Pre-seasoned, naturally non-stick, lasts decades.', 'Kitchen', 1299, 18, 8],
  ['Steel Masala Dabba', '7-compartment spice box with a spoon.', 'Kitchen', 649, 6, 10],
  ['Handmade Serving Bowl Set', 'Set of 4 glazed ceramic bowls for everyday dining.', 'Kitchen', 749, 32, 8],
  ['Wooden Spice Box', 'Traditional sheesham wooden spice box with 9 compartments.', 'Kitchen', 899, 14, 5],
  ['Cotton Kitchen Towels', 'Pack of 3 absorbent, striped cotton towels.', 'Kitchen', 399, 55, 15],
  ['Handloom Cotton Kurta', 'Breathable block-print cotton, regular fit.', 'Apparel', 1499, 25, 8],
  ['Khadi Gamcha Towel', 'Soft, quick-drying handwoven towel.', 'Apparel', 249, 60, 15],
  ['Block Print Cotton Saree', 'Soft cotton saree with traditional hand-block print.', 'Apparel', 1899, 12, 4],
  ['Cotton Chikankari Shirt', 'Lightweight embroidered shirt for daily wear.', 'Apparel', 1199, 20, 6],
  ['Canvas Tote Bag', 'Durable printed tote bag with an inner pocket.', 'Accessories', 599, 45, 10],
  ['Handwoven Sling Bag', 'Compact jute sling bag with a secure zipper.', 'Accessories', 799, 17, 5],
  ['A5 Recycled Notebook', '200 pages, dotted, stitched binding.', 'Stationery', 199, 120, 25],
  ['Fountain Pen Set', 'Smooth nib with 6 ink cartridges.', 'Stationery', 499, 9, 10],
  ['Handmade Desk Diary', 'Hardbound diary with recycled paper pages.', 'Stationery', 349, 38, 10],
  ['Colour Pencil Set', 'Set of 24 vibrant pencils in a reusable tin.', 'Stationery', 299, 80, 20],
  ['Terracotta Planter', 'Medium glazed planter with drainage hole.', 'Home', 349, 30, 10],
  ['Brass Diya Pair', 'Traditional brass diyas, polished finish.', 'Home', 449, 3, 10],
  ['Jute Floor Mat', 'Natural jute, 60 x 90 cm.', 'Home', 799, 22, 8],
  ['Macrame Hanging Planter', 'Hand-knotted cotton hanger for small pots.', 'Home', 649, 21, 7],
  ['Carved Wooden Wall Clock', 'Silent wall clock with a handcrafted wooden frame.', 'Home', 1299, 11, 4],
  ['Roasted Makhana 200g', 'Lightly salted fox nuts, crunchy and fresh.', 'Snacks', 179, 150, 30],
  ['Kutchi Khakhra Combo', 'Pack of 4 assorted flavours, 400g.', 'Snacks', 299, 70, 20],
  ['Dry Fruit Laddu Box', 'Traditional laddus with nuts and dates, 250g.', 'Snacks', 499, 28, 8],
  ['Masala Peanut 250g', 'Crunchy peanuts coated in a spicy gram-flour blend.', 'Snacks', 199, 95, 25],
];

(async () => {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const pass = process.env.ADMIN_PASSWORD || '';
  if (!email || pass.length < 12) throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters in .env first.');
  const hash = await bcrypt.hash(pass, 12);
  await pool.query(
    `INSERT INTO users (full_name, email, password_hash, role) VALUES ('Store Admin', $1, $2, 'admin')
     ON CONFLICT (lower(email)) DO UPDATE SET role = 'admin', password_hash = EXCLUDED.password_hash`, [email, hash]);
  console.log(`Admin account ready: ${email}`);

  const customerEmail = (process.env.DEMO_CUSTOMER_EMAIL || 'demo@haat.store').trim().toLowerCase();
  const customerPassword = process.env.DEMO_CUSTOMER_PASSWORD || 'DemoShop123';
  if (customerPassword.length < 8) throw new Error('DEMO_CUSTOMER_PASSWORD must be at least 8 characters.');
  const customerHash = await bcrypt.hash(customerPassword, 12);
  const { rows: [customer] } = await pool.query(
    `INSERT INTO users (full_name, email, password_hash, phone, role)
     VALUES ('Asha Patel', $1, $2, '+91 98765 43210', 'customer')
     ON CONFLICT (lower(email)) DO UPDATE SET full_name = EXCLUDED.full_name,
       password_hash = EXCLUDED.password_hash, phone = EXCLUDED.phone, role = 'customer'
     RETURNING user_id`,
    [customerEmail, customerHash]);
  await pool.query(
    `INSERT INTO addresses (user_id, street_address, city, state, postal_code, is_default)
     SELECT $1, '24, Lakeview Residency, Karelibaug', 'Vadodara', 'Gujarat', '390018', TRUE
     WHERE NOT EXISTS (SELECT 1 FROM addresses WHERE user_id = $1::int)`,
    [customer.user_id]);
  console.log(`Demo customer ready: ${customerEmail}`);

  let addedProducts = 0;
  for (const p of PRODUCTS) {
    const { rowCount } = await pool.query(
      `INSERT INTO products (name, description, category, price, stock_quantity, low_stock_threshold)
       SELECT $1,$2,$3,$4,$5,$6
       WHERE NOT EXISTS (SELECT 1 FROM products WHERE lower(name) = lower($1::varchar))`,
      p);
    addedProducts += rowCount;
  }

  const { rowCount: distributorAdded } = await pool.query(
    `INSERT INTO distributors (company_name, contact_person, email, phone)
     SELECT 'Sundaram Wholesale Traders', 'R. Sundaram', 'orders@sundaram.example', '+91 98000 00000'
     WHERE NOT EXISTS (SELECT 1 FROM distributors WHERE lower(company_name) = lower('Sundaram Wholesale Traders'))`);

  if (addedProducts > 0) {
    console.log(`Added ${addedProducts} realistic sample products.`);
  } else {
    console.log('All realistic sample products already exist.');
  }
  if (distributorAdded > 0) {
    console.log('Added the sample distributor.');
  }
})().catch((e) => { console.error('Seed failed:', e.message); process.exitCode = 1; }).finally(() => pool.end());
