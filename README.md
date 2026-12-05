# Haat - online shop (Node.js + PostgreSQL)

A complete shop built from your design documents: storefront, cart, address book, **dynamic UPI QR checkout with signed webhook**, order history, an **admin panel** (dashboard, products, orders, distributors, purchase orders) and automatic **low-stock alerts**.

Stack: Node.js 18+ (Express), PostgreSQL 13+ (3NF, 10 tables incl. the session store), plain JavaScript front end (no build step).

## Run it in VS Code (about 5 minutes)

1. **Install** Node.js 18+ and either PostgreSQL or Docker.
2. Open this folder in VS Code (`File > Open Folder`), then open a terminal (`Ctrl+\``).
3. Start a database (pick one):
   - Docker: `docker compose up -d`
   - Existing PostgreSQL: create a database and user, then use their URL in `.env`.
4. Create your settings file and edit the secrets:
   ```bash
   cp .env.example .env        # Windows PowerShell: copy .env.example .env
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # run twice: SESSION_SECRET and WEBHOOK_SECRET
   ```
   Also set `UPI_VPA` (your UPI ID), `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters).
5. Install, create tables, add sample data, start:
   ```bash
   npm install
   npm run setup      # creates tables, admin/demo accounts and realistic sample products
   npm run dev        # http://localhost:3000
   ```
6. Press `F5` in VS Code to run with the debugger instead (uses `.vscode/launch.json`).

Sign in with your `ADMIN_EMAIL` to see the **Admin** link. The seeded demo shopper is `demo@haat.store` / `DemoShop123`. Register another account to test customer flows, or remove the demo credentials before production.

## Try the full purchase flow

1. Register, add products to the cart, open **Cart > Checkout**, add an address, press **Pay with UPI QR**.
2. A dynamic QR (`upi://pay?...&am=<total>&tr=ORD<id>`) appears with a 10-minute countdown.
3. In `PAYMENT_MODE=sandbox` click **Simulate successful payment**. It runs the same code path as the real webhook: order confirmed, stock reduced, cart cleared, receipt printed in the terminal.
4. In Admin, products at or below their threshold appear under **Low stock**. Click **Reorder**, create a purchase order, mark it sent, then received, and stock goes up.

## Connecting your real UPI gateway

Set `PAYMENT_MODE=live` (this also removes the simulate route; the server refuses to start in production with sandbox on). Point your gateway's webhook at `POST /api/webhooks/payment`.

The endpoint expects header `X-Signature = hex(HMAC-SHA256(rawBody, WEBHOOK_SECRET))` and body:
```json
{ "event": "payment.paid", "order_id": 5001, "txn_id": "UPI409812349876", "amount": "998.00" }
```
Razorpay, Cashfree and PhonePe each use their own payload and signature header. Adapt only `src/routes/webhook.js` (translate their payload into the shape above, verify with their documented scheme); the order logic in `src/services/payments.js` stays the same.

## How the design maps to the code

| Your design | Where |
|---|---|
| 9+1 table 3NF schema, indexes | `src/sql/schema.sql` |
| Atomic stock deduction with `SELECT ... FOR UPDATE` | `processPaymentEvent` in `src/services/payments.js` |
| `unit_price` frozen per order line | `createOrder` in `src/services/orders.js` |
| QR expiry and retry | `payments.expires_at`, background job in `src/server.js`, `retryPayment` |
| Low-stock alert, POs, restock on receive | `src/routes/admin.js` |
| RBAC | `src/middleware/auth.js`, applied to all `/api/admin/*` |

## Security controls included

- bcrypt (cost 12) password hashing, passwords capped at 72 chars (bcrypt limit), timing-equalised login
- Server-side sessions in PostgreSQL; cookie is `HttpOnly`, `SameSite=Strict`, `Secure` in production; session id rotated on login and password change
- CSRF: per-session token header on every POST/PUT/DELETE plus Origin check
- Helmet headers and a strict Content-Security-Policy (no inline scripts, `script-src 'self'`)
- Rate limits: global, stricter on login/register/password, checkout and webhook
- 100% parameterised SQL; sort columns are whitelisted; LIKE wildcards escaped
- Input validation with zod on every route; mass-assignment impossible (role can never be set by clients)
- Webhook: raw-body HMAC-SHA256, constant-time compare, amount check, idempotent via row lock + unique `gateway_txn_id`
- Prices and totals are always taken from the database, never from the browser
- Front end builds DOM with text nodes only (no `innerHTML`), so product names/addresses cannot inject script
- Late or duplicate payments are handled safely (flagged "refund required" instead of silently lost)

## Before going live

- Serve over HTTPS (Nginx/Cloudflare), set `NODE_ENV=production`, `TRUST_PROXY=true`, `PAYMENT_MODE=live`, `DB_SSL=true` if your DB needs it.
- Enable encrypted daily backups plus WAL archiving on PostgreSQL (see section 5 of your blueprint).
- Replace the console receipt in `src/services/mailer.js` with real email (e.g. nodemailer).
- Rotate the admin password after first login.

## Tests

`npm test` runs unit tests for signatures, UPI links, money maths and input validation.

## Deploy to Render with GitHub

1. Push this repository to GitHub.
2. In Render, choose **New > Blueprint** and select the GitHub repository.
3. Render reads `render.yaml`, creates the PostgreSQL database and web service, and prompts for `UPI_VPA`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
4. Set the live UPI webhook URL to `https://YOUR-SERVICE.onrender.com/api/webhooks/payment`.
5. Configure the gateway to send `X-Signature: hex(HMAC-SHA256(rawBody, WEBHOOK_SECRET))` and an approved signed payload.
6. `Dockerfile` runs migrations and seed on every container start, and `/healthz` is used for Render health checks.

## Project layout

```
src/        server (app.js, server.js, routes/, services/, middleware/, lib/, sql/schema.sql, scripts/)
public/     front end (index.html, css/, js/ with one file per area)
tests/      unit tests
```
