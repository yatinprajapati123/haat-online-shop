const bcrypt = require('bcryptjs');
const { pool } = require('../db');

const PRODUCTS = [
  ['Copper Water Bottle 1L', 'Hand-finished pure copper bottle. Leak-proof lid.', 'Kitchen', 899, 40, 10],
  ['Cast Iron Tawa 12"', 'Pre-seasoned, naturally non-stick, lasts decades.', 'Kitchen', 1299, 18, 8],
  ['Steel Masala Dabba', '7-compartment spice box with a spoon.', 'Kitchen', 649, 6, 10],
  ['Handloom Cotton Kurta', 'Breathable block-print cotton, regular fit.', 'Apparel', 1499, 25, 8],
  ['Khadi Gamcha Towel', 'Soft, quick-drying handwoven towel.', 'Apparel', 249, 60, 15],
  ['A5 Recycled Notebook', '200 pages, dotted, stitched binding.', 'Stationery', 199, 120, 25],
  ['Fountain Pen Set', 'Smooth nib with 6 ink cartridges.', 'Stationery', 499, 9, 10],
  ['Terracotta Planter', 'Medium glazed planter with drainage hole.', 'Home', 349, 30, 10],
  ['Brass Diya Pair', 'Traditional brass diyas, polished finish.', 'Home', 449, 3, 10],
  ['Jute Floor Mat', 'Natural jute, 60 x 90 cm.', 'Home', 799, 22, 8],
  ['Roasted Makhana 200g', 'Lightly salted fox nuts, crunchy and fresh.', 'Snacks', 179, 150, 30],
  ['Kutchi Khakhra Combo', 'Pack of 4 assorted flavours, 400g.', 'Snacks', 299, 70, 20],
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

  const { rows: [{ n }] } = await pool.query('SELECT count(*)::int AS n FROM products');
  if (n === 0) {
    for (const p of PRODUCTS) {
      await pool.query('INSERT INTO products (name, description, category, price, stock_quantity, low_stock_threshold) VALUES ($1,$2,$3,$4,$5,$6)', p);
    }
    await pool.query(`INSERT INTO distributors (company_name, contact_person, email, phone) VALUES ('Sundaram Wholesale Traders', 'R. Sundaram', 'orders@sundaram.example', '+91 98000 00000')`);
    console.log(`Added ${PRODUCTS.length} sample products and 1 distributor.`);
  } else {
    console.log('Products already exist - skipped sample data.');
  }
})().catch((e) => { console.error('Seed failed:', e.message); process.exitCode = 1; }).finally(() => pool.end());
