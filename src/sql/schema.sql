-- Haat schema (PostgreSQL 13+, 3NF). Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS users (
  user_id       SERIAL PRIMARY KEY,
  full_name     VARCHAR(100) NOT NULL,
  email         VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  phone         VARCHAR(20),
  role          TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email ON users (lower(email));

CREATE TABLE IF NOT EXISTS addresses (
  address_id     SERIAL PRIMARY KEY,
  user_id        INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  street_address TEXT NOT NULL,
  city           VARCHAR(100) NOT NULL,
  state          VARCHAR(100) NOT NULL,
  postal_code    VARCHAR(20) NOT NULL,
  is_default     BOOLEAN NOT NULL DEFAULT FALSE,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE   -- soft delete keeps past orders intact
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_addresses_one_default ON addresses (user_id) WHERE is_default;

CREATE TABLE IF NOT EXISTS products (
  product_id          SERIAL PRIMARY KEY,
  name                VARCHAR(150) NOT NULL,
  description         TEXT,
  category            VARCHAR(100),
  price               NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  stock_quantity      INT NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  low_stock_threshold INT NOT NULL DEFAULT 10 CHECK (low_stock_threshold >= 0),
  image_url           VARCHAR(255),
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_products_cat_active ON products (category, is_active, price);
CREATE INDEX IF NOT EXISTS idx_products_low_stock ON products (stock_quantity, low_stock_threshold);

CREATE TABLE IF NOT EXISTS cart_items (
  cart_item_id SERIAL PRIMARY KEY,
  user_id      INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  product_id   INT NOT NULL REFERENCES products(product_id),
  quantity     INT NOT NULL CHECK (quantity > 0),
  UNIQUE (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS orders (
  order_id     SERIAL PRIMARY KEY,
  user_id      INT NOT NULL REFERENCES users(user_id),
  address_id   INT NOT NULL REFERENCES addresses(address_id),
  total_amount NUMERIC(10,2) NOT NULL CHECK (total_amount >= 0),
  order_status TEXT NOT NULL DEFAULT 'pending'
               CHECK (order_status IN ('pending','confirmed','shipped','delivered','cancelled')),
  note         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  order_item_id SERIAL PRIMARY KEY,
  order_id      INT NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  product_id    INT NOT NULL REFERENCES products(product_id),
  quantity      INT NOT NULL CHECK (quantity > 0),
  unit_price    NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0)  -- price frozen at purchase time
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);

CREATE TABLE IF NOT EXISTS payments (
  payment_id       SERIAL PRIMARY KEY,
  order_id         INT NOT NULL UNIQUE REFERENCES orders(order_id) ON DELETE CASCADE,
  upi_qr_string    TEXT NOT NULL,
  gateway_txn_id   VARCHAR(150) UNIQUE,            -- unique => webhook replays are idempotent
  payment_status   TEXT NOT NULL DEFAULT 'initiated'
                   CHECK (payment_status IN ('initiated','paid','failed','expired')),
  webhook_verified BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at       TIMESTAMPTZ NOT NULL,
  paid_at          TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payments_status_exp ON payments (payment_status, expires_at);

CREATE TABLE IF NOT EXISTS distributors (
  distributor_id SERIAL PRIMARY KEY,
  company_name   VARCHAR(150) NOT NULL,
  contact_person VARCHAR(100),
  email          VARCHAR(150),
  phone          VARCHAR(20),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  po_id                SERIAL PRIMARY KEY,
  distributor_id       INT NOT NULL REFERENCES distributors(distributor_id),
  created_by_admin_id  INT NOT NULL REFERENCES users(user_id),
  status               TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','received','cancelled')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at          TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  po_id            INT NOT NULL REFERENCES purchase_orders(po_id) ON DELETE CASCADE,
  product_id       INT NOT NULL REFERENCES products(product_id),
  quantity_ordered INT NOT NULL CHECK (quantity_ordered > 0),
  unit_cost        NUMERIC(10,2) NOT NULL CHECK (unit_cost >= 0),
  PRIMARY KEY (po_id, product_id)
);

-- Server-side session store (connect-pg-simple)
CREATE TABLE IF NOT EXISTS session (
  sid    VARCHAR NOT NULL PRIMARY KEY,
  sess   JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_expire ON session (expire);
