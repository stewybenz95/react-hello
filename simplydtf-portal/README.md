# Simply DTF — DTF gang sheet order portal

Next.js 16 (App Router) · Supabase (auth, Postgres, storage) · Resend (email) · Vercel (hosting + cron).

**No payment processing anywhere.** Submitting an order locks it, assigns an
order number, and fires one structured email. A bot reads that email, builds
the gang sheet PDF (with the shipping address printed on it), emails it to you,
and emails the invoice to the customer.

```
Customer ──► Order form ──► [submit] ──► sdtf-order/v1 email ──► Bot
                                                         │        ├─► gang sheet PDF ──► you
                                                         │        └─► invoice ─────────► customer
Admin ◄── all orders, mark printed/shipped, re-run bot ◄─┘
```

## What's in it

| # | Brief item | Where |
|---|---|---|
| 1 | Email/password accounts, password reset, dashboard of past orders + status | `src/app/(auth)`, `src/app/auth/confirm`, `src/app/dashboard` |
| 2 | Drag-and-drop multi-file PNG/PDF upload, thumbnails, size + corruption checks | `src/components/order/UploadZone.tsx`, `src/lib/client-files.ts`, `src/lib/artwork.ts` |
| 3 | Path A gang sheet builder (auto quantities/size) · Path B "you gang it" checkbox | `src/components/order/GangBuilder.tsx`, `WeGangPanel.tsx`, `src/lib/layout.ts` |
| 4 | Quantity, size, material, special instructions, shipping address + save for later | `src/components/order/OrderForm.tsx`, `ShippingFields.tsx` |
| 5 | Submit = no charge, fires structured email (order #, customer, art links, gang choice) | `src/app/api/orders/[id]/submit`, `src/lib/orders.ts` |
| 6 | Bot: parse email → gang sheet w/ shipping label → email you → invoice to customer | `src/lib/bot/*`, `src/app/api/bot/inbound` |
| 7 | Admin: all orders, mark printed/shipped, re-trigger bot | `src/app/admin`, `src/app/api/admin` |
| ★ | Email contract both sides share | `docs/ORDER_EMAIL_SCHEMA.md`, `src/lib/order-schema.ts` |

### Bad files — handled in two layers
1. **In the browser, instantly:** extension, 50 MB cap, empty files, magic bytes (catches a JPG renamed `.png`), PNG end-marker + full decode, PDF end-marker + pdf.js render (catches truncated, damaged and password-protected PDFs). Each problem gets a plain-English message on that file's card; good files in the same batch carry on.
2. **On the server, after upload, before the file is accepted:** every PNG chunk CRC is verified, then the file is embedded with *the same pdf-lib code the bot uses* — so if it passes, the bot can print it. Rejected files are deleted from storage immediately. Warnings (low DPI, no transparency, multi-page PDF) are shown but don't block. The builder also warns when you scale art past ~150 effective DPI.

### Abandoned carts — handled gracefully
- Drafts autosave to the database (debounced) **and** to the browser, with a "✓ Draft saved" indicator, offline retry, and a leave-page warning during uploads.
- Coming back to **New order** reopens the unfinished draft automatically ("Welcome back… start fresh instead"). The dashboard lists drafts with Resume / Discard.
- A daily cron (`/api/cron/abandoned-drafts`) sends **one** "your order is saved" reminder after 24 h idle, deletes empty drafts after 2 days and stale drafts after 30 days, and removes half-finished uploads — so storage doesn't fill up with orphaned art.
- Double-clicking Submit is safe (atomic draft → submitted). If the order email fails to send, the order is still recorded, you get an alert, and admin can re-send.

## Setup

### 1. Supabase
1. Create a project. In **SQL editor**, run `supabase/migrations/0001_init.sql` (tables, RLS, storage buckets + policies, order-number sequence).
2. **Authentication → URL configuration:** Site URL = your domain; add `https://YOUR-DOMAIN/auth/confirm` (and `http://localhost:3000/auth/confirm`) to Redirect URLs.
3. **Authentication → Email:** keep "Confirm email" on. Configure custom SMTP (you can use Resend's SMTP) so auth emails come from your domain.
4. Copy the project URL, anon key and service-role key.

### 2. Resend
Verify your sending domain, create an API key. `EMAIL_FROM` must use that domain.

### 3. Environment
Copy `.env.example` → `.env.local` and fill it in. Key ones:

| Var | Meaning |
|---|---|
| `ORDER_INBOX_EMAIL` | Where structured order emails go (the bot's inbox — your Simply DTF address) |
| `ADMIN_NOTIFY_EMAIL` | Where gang sheets and failure alerts go (you) |
| `ADMIN_EMAILS` | Comma-separated emails with admin access (or set `profiles.is_admin = true`) |
| `BOT_MODE` | `inline` (default): the built-in bot processes the email right after sending. `external`: only send; your inbound-email webhook calls the bot |
| `BOT_SECRET` | Long random string. Signs art links and protects `/api/bot/inbound` |
| `CRON_SECRET` | Vercel sends it to the cron route |

### 4. Run locally
```bash
cd simplydtf-portal
npm install
npm run dev          # http://localhost:3000
npm test             # unit tests: file checks, packer, email round-trip, PDF render, invoice
```
Without `RESEND_API_KEY`, emails are printed to the terminal instead of sent. `/dev/builder` is a dev-only playground for the builder and upload checks (no Supabase needed).

### 5. Deploy to Vercel
Import the repo, set **Root Directory = `simplydtf-portal`**, add the env vars, deploy. `vercel.json` registers the daily cron. Sign up with an `ADMIN_EMAILS` address to get the Admin tab.

### Bot modes
- **Inline (simplest):** `BOT_MODE=inline`. After the order email is sent, the app runs the bot on exactly that payload. You still receive the order email for your records.
- **External / true email-driven:** `BOT_MODE=external`. Point an inbound-email service (Postmark Inbound, SendGrid Inbound Parse via a JSON relay, Cloudflare Email Workers, etc.) for `ORDER_INBOX_EMAIL` at
  `POST https://YOUR-DOMAIN/api/bot/inbound?secret=BOT_SECRET`.
  It accepts Postmark's JSON, a generic `{subject,text,html,attachments}` shape, the raw text body, or the `sdtf-order/v1` JSON directly. Add `&sync=1` to wait for the result (handy for testing).
- A bot written in another language only needs `docs/sdtf-order-v1.schema.json` and the marker format in `docs/ORDER_EMAIL_SCHEMA.md`.

## Things to set before launch
- **Prices and materials** are placeholders in `src/lib/catalog.ts` (sheet sizes 22×24 → 22×180, material multipliers).
- **Payment instructions** on the invoice: `INVOICE_PAYMENT_INSTRUCTIONS`.
- Sheets max out at 180" because PDF pages can't exceed 200"; longer orders spill onto multiple sheets automatically.
- Shipping/tax aren't calculated — the invoice says they'll be confirmed separately.
