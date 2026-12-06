# Order email contract — `sdtf-order/v1`

The order email is the **only** thing the storefront and the bot share. The
storefront writes it; the bot reads it. Both sides import the same zod schema,
so they can't drift apart:

| What | Where |
|---|---|
| Source of truth (zod + TypeScript types) | `src/lib/order-schema.ts` |
| JSON Schema (for any non-TS bot) | `docs/sdtf-order-v1.schema.json` — regenerate with `npm run schema` |
| Writer | `buildOrderEmail()` / `renderOrderEmail()` in `src/lib/orders.ts` |
| Reader | `extractOrderFromEmail()` in `src/lib/order-schema.ts` |

## How the payload travels

Every order email carries the same JSON **three times**, so the bot can still
read it if a mail client or forwarder mangles one copy:

1. **Attachment** `sdtf-order-<ORDER_NUMBER>.json` (preferred — byte-exact)
2. **Text body** between these exact marker lines:
   ```
   -----BEGIN SDTF-ORDER v1-----
   { ...json... }
   -----END SDTF-ORDER v1-----
   ```
3. **HTML body** — the same block inside a `<pre>` (entities are decoded, `> ` quote prefixes from forwards are stripped)

The bot tries them in that order and uses the first one that passes validation.
If none do, it emails you a `[SDTF ALERT]` explaining exactly which field failed.

Subject line (for humans and mail filters):
`[SDTF-ORDER] SDTF-261206-01001 — Customer-built sheet — 22x24 × 2`

## Conventions

- **Units:** inches for every length; integer **cents** (USD) for money.
- **Coordinates:** origin at the sheet's **top-left**; `x` to the right, `y` downward.
- **Label strip:** the top `order.label_band_in` inches (1") of every sheet are reserved for
  the shipping label the bot prints. No placement may start above it.
- **Rotation:** `0` or `90` (counter-clockwise). `width_in`/`height_in` are the piece's
  footprint on the sheet *after* rotation.
- **Versioning:** adding optional fields keeps `sdtf-order/v1`. Renaming/removing a field or
  changing its meaning bumps to `sdtf-order/v2` (new markers, new attachment name).

## Fields

| Field | Type | Notes |
|---|---|---|
| `schema` | `"sdtf-order/v1"` | Always present. Reject anything else. |
| `order_number` | string | `SDTF-YYMMDD-NNNNN`. Human-facing; also the invoice number. |
| `order_id` | uuid | Database id. Use it for idempotency. |
| `submitted_at` | ISO-8601 | |
| `customer` | object | `id`, `email` (invoice goes here), `name`, `phone`, `company` |
| `shipping` | object | `name`, `company?`, `line1`, `line2?`, `city`, `state`, `postal_code`, `country`, `phone?` — printed on the sheet |
| `order.gang_mode` | `"builder"` \| `"we_gang"` | **The gang choice.** Builder = Path A, we_gang = Path B |
| `order.sheet` | object \| null | `{id, width_in, length_in}`. Required for builder. For we_gang: the customer's preferred size, or `null` = "Simply DTF picks the cheapest fit" |
| `order.material` | object | `{id, label}` — ids in `src/lib/catalog.ts` |
| `order.quantity` | int 1–500 | Copies of the whole sheet (builder) or of the whole set (we_gang) |
| `order.special_instructions` | string \| null | Free text, max 4000 chars |
| `order.we_gang_confirmed` | boolean | Customer ticked "Simply DTF will gang this for me". Always `true` for we_gang |
| `order.label_band_in` | number | Reserved label strip height (1) |
| `files[]` | array | Only files actually used by the order |
| `files[].url` | url | **Permanent** HMAC-signed link → redirects to a 10-minute download URL |
| `files[].kind` | `"png"` \| `"pdf"` | PDFs: only page 1 is used |
| `files[].width_in/height_in` | number | Natural print size (embedded DPI, or 300 if none) |
| `files[].width_px/height_px/dpi` | number \| null | PNG only |
| `layout` | object \| null | **builder only.** `{ placements: [{id, file_id, x_in, y_in, width_in, height_in, rotation}] }` |
| `items` | array \| null | **we_gang only.** `[{file_id, quantity, width_in}]` — height follows the art's aspect ratio |
| `estimate` | object | What the customer saw: `{currency, lines[{description, quantity, unitCents, totalCents}], subtotalCents}`. The bot re-prices; this is informational |
| `links.admin_order_url` | url | Deep link to the admin page |

Cross-field rules (enforced by the schema):
- builder ⇒ `layout` and `order.sheet` present; every `placement.file_id` is in `files`
- we_gang ⇒ `items` non-empty, `we_gang_confirmed = true`; every `item.file_id` is in `files`

## Example (builder)

```json
{
  "schema": "sdtf-order/v1",
  "order_number": "SDTF-261206-01001",
  "order_id": "33333333-3333-4333-8333-333333333333",
  "submitted_at": "2026-12-06T15:04:05.000Z",
  "customer": { "id": "44444444-4444-4444-8444-444444444444", "email": "jane@example.com", "name": "Jane Customer", "phone": "512-555-0100", "company": "Jane's Tees" },
  "shipping": { "name": "Jane Customer", "company": "Jane's Tees", "line1": "123 Main St", "line2": "Suite 4", "city": "Austin", "state": "TX", "postal_code": "78701", "country": "US", "phone": "512-555-0100" },
  "order": {
    "gang_mode": "builder",
    "sheet": { "id": "22x24", "width_in": 22, "length_in": 24 },
    "material": { "id": "dtf_standard", "label": "DTF Transfer — Standard" },
    "quantity": 2,
    "special_instructions": "Hot peel please",
    "we_gang_confirmed": false,
    "label_band_in": 1
  },
  "files": [
    { "id": "11111111-1111-4111-8111-111111111111", "file_name": "logo.png", "kind": "png", "mime_type": "image/png", "size_bytes": 482113, "width_px": 1200, "height_px": 900, "dpi": 300, "width_in": 4, "height_in": 3, "page_count": null, "url": "https://orders.yourdomain.com/api/files/11111111-1111-4111-8111-111111111111/download?sig=…" }
  ],
  "layout": { "placements": [
    { "id": "a1", "file_id": "11111111-1111-4111-8111-111111111111", "x_in": 0.25, "y_in": 1.25, "width_in": 4, "height_in": 3, "rotation": 0 },
    { "id": "a2", "file_id": "11111111-1111-4111-8111-111111111111", "x_in": 4.5, "y_in": 1.25, "width_in": 3, "height_in": 4, "rotation": 90 }
  ] },
  "items": null,
  "estimate": { "currency": "USD", "lines": [{ "description": "22\" × 24\" (2 ft) gang sheet — DTF Transfer — Standard", "quantity": 2, "unitCents": 1500, "totalCents": 3000 }], "subtotalCents": 3000 },
  "links": { "admin_order_url": "https://orders.yourdomain.com/admin/orders/33333333-3333-4333-8333-333333333333" }
}
```

For **we_gang** the differences are: `"gang_mode": "we_gang"`, `"we_gang_confirmed": true`,
`"sheet": null` (or a preferred size), `"layout": null`, and
`"items": [{ "file_id": "1111…", "quantity": 30, "width_in": 4 }]`.

## What the bot does with it

1. Validate (above). Unknown order / already completed → no-op (idempotent; admin "Re-run bot" forces).
2. Plan sheets — builder: the customer's layout as-is (re-checked for overlaps); we_gang: auto-packed with the skyline packer, spilling onto extra sheets if needed.
3. Download each `files[].url`, render one PDF page per sheet, 22" wide, with the **ship-to address, order number, sheet n/N, print qty and material printed in the label strip**.
4. Store `gang-sheets/<ORDER_NUMBER>.pdf`, email it to `ADMIN_NOTIFY_EMAIL` (attached if < 30 MB, otherwise linked from admin).
5. Price from `src/lib/catalog.ts` and email the invoice to `customer.email`. Order → `invoiced`.
6. Any failure → order `bot_status = failed` + the reason, plus a `[SDTF ALERT]` email to you. Fix, then hit **Re-run bot** in admin.
