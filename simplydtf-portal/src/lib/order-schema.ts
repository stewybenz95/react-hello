/**
 * sdtf-order/v1 — the contract between the storefront and the bot.
 *
 * The storefront builds an `OrderEmail` and sends it to ORDER_INBOX_EMAIL.
 * The bot parses it back out of the email (see `extractOrderFromEmail`) and
 * validates it with `OrderEmailSchema` before doing anything.
 *
 * Human-readable docs: docs/ORDER_EMAIL_SCHEMA.md
 * JSON Schema export:  docs/sdtf-order-v1.schema.json  (npm run schema)
 *
 * Rules:
 *  - All lengths are inches. Coordinates are measured from the TOP-LEFT corner
 *    of the sheet, x to the right, y downward.
 *  - The top LABEL_BAND_IN inches of every sheet are reserved for the shipping
 *    label the bot prints; no placement may start above `label_band_in`.
 *  - Money is integer cents (USD).
 *  - Additive changes keep "sdtf-order/v1". Breaking changes bump to v2.
 */
import { z } from "zod";

export const SCHEMA_ID = "sdtf-order/v1" as const;
export const BLOCK_BEGIN = "-----BEGIN SDTF-ORDER v1-----";
export const BLOCK_END = "-----END SDTF-ORDER v1-----";
export const ATTACHMENT_PREFIX = "sdtf-order-";

export const AddressSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  company: z.string().trim().max(120).optional().nullable(),
  line1: z.string().trim().min(1, "Street address is required").max(200),
  line2: z.string().trim().max(200).optional().nullable(),
  city: z.string().trim().min(1, "City is required").max(100),
  state: z.string().trim().min(1, "State is required").max(100),
  postal_code: z.string().trim().min(3, "ZIP / postal code is required").max(20),
  country: z.string().trim().min(2).max(56).default("US"),
  phone: z.string().trim().max(40).optional().nullable(),
});
export type ShippingAddress = z.infer<typeof AddressSchema>;

export const PlacementSchema = z.object({
  /** Stable id of this placed copy (builder-generated). */
  id: z.string().min(1),
  file_id: z.string().uuid(),
  x_in: z.number().min(0),
  y_in: z.number().min(0),
  /** Footprint on the sheet AFTER rotation. */
  width_in: z.number().positive(),
  height_in: z.number().positive(),
  rotation: z.union([z.literal(0), z.literal(90)]).default(0),
});
export type Placement = z.infer<typeof PlacementSchema>;

export const WeGangItemSchema = z.object({
  file_id: z.string().uuid(),
  /** How many copies of this design. */
  quantity: z.number().int().min(1).max(1000),
  /** Target print width; height follows the art's aspect ratio. */
  width_in: z.number().positive().max(21.5),
});
export type WeGangItem = z.infer<typeof WeGangItemSchema>;

export const FileRefSchema = z.object({
  id: z.string().uuid(),
  file_name: z.string(),
  kind: z.enum(["png", "pdf"]),
  mime_type: z.string(),
  size_bytes: z.number().int().nonnegative(),
  width_px: z.number().int().nullable(),
  height_px: z.number().int().nullable(),
  dpi: z.number().nullable(),
  /** Natural print size of the art at its embedded DPI (300 if none). */
  width_in: z.number().nullable(),
  height_in: z.number().nullable(),
  page_count: z.number().int().nullable(),
  /** Permanent signed link; redirects to a short-lived download URL. */
  url: z.string().url(),
});
export type FileRef = z.infer<typeof FileRefSchema>;

export const EstimateSchema = z.object({
  currency: z.literal("USD"),
  lines: z.array(
    z.object({
      description: z.string(),
      quantity: z.number().int(),
      unitCents: z.number().int(),
      totalCents: z.number().int(),
    }),
  ),
  subtotalCents: z.number().int(),
});

export const OrderEmailSchema = z
  .object({
    schema: z.literal(SCHEMA_ID),
    order_number: z.string().regex(/^SDTF-\d{6}-\d{5,}$/),
    order_id: z.string().uuid(),
    submitted_at: z.string().datetime(),
    customer: z.object({
      id: z.string().uuid(),
      email: z.string().email(),
      name: z.string().nullable(),
      phone: z.string().nullable(),
      company: z.string().nullable(),
    }),
    shipping: AddressSchema,
    order: z.object({
      /** "builder" = customer laid out the sheet; "we_gang" = Simply DTF lays it out. */
      gang_mode: z.enum(["builder", "we_gang"]),
      /** Required for builder. For we_gang, the customer's preference or null = "you pick". */
      sheet: z
        .object({ id: z.string(), width_in: z.number(), length_in: z.number() })
        .nullable(),
      material: z.object({ id: z.string(), label: z.string() }),
      /** Copies of the whole sheet (builder) or of the whole set (we_gang). */
      quantity: z.number().int().min(1).max(500),
      special_instructions: z.string().max(4000).nullable(),
      /** Customer ticked "Simply DTF will gang this for me". Always true for we_gang. */
      we_gang_confirmed: z.boolean(),
      label_band_in: z.number().nonnegative(),
    }),
    files: z.array(FileRefSchema).min(1),
    /** Present iff gang_mode = "builder". */
    layout: z.object({ placements: z.array(PlacementSchema).min(1) }).nullable(),
    /** Present iff gang_mode = "we_gang". */
    items: z.array(WeGangItemSchema).nullable(),
    /** Estimate shown to the customer at submit. The bot re-prices authoritatively. */
    estimate: EstimateSchema,
    links: z.object({ admin_order_url: z.string().url() }),
  })
  .superRefine((o, ctx) => {
    const ids = new Set(o.files.map((f) => f.id));
    if (o.order.gang_mode === "builder") {
      if (!o.layout) ctx.addIssue({ code: "custom", message: "builder orders need layout", path: ["layout"] });
      if (!o.order.sheet) ctx.addIssue({ code: "custom", message: "builder orders need a sheet", path: ["order", "sheet"] });
      o.layout?.placements.forEach((p, i) => {
        if (!ids.has(p.file_id))
          ctx.addIssue({ code: "custom", message: `unknown file ${p.file_id}`, path: ["layout", "placements", i] });
      });
    } else {
      if (!o.items?.length) ctx.addIssue({ code: "custom", message: "we_gang orders need items", path: ["items"] });
      if (!o.order.we_gang_confirmed)
        ctx.addIssue({ code: "custom", message: "we_gang must be confirmed", path: ["order", "we_gang_confirmed"] });
      o.items?.forEach((it, i) => {
        if (!ids.has(it.file_id))
          ctx.addIssue({ code: "custom", message: `unknown file ${it.file_id}`, path: ["items", i] });
      });
    }
  });
export type OrderEmail = z.infer<typeof OrderEmailSchema>;

/** Wrap the payload in the text block the bot looks for. */
export function encodeOrderBlock(o: OrderEmail): string {
  return `${BLOCK_BEGIN}\n${JSON.stringify(o, null, 2)}\n${BLOCK_END}`;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** Find and parse the order block inside arbitrary text (plain or HTML). */
export function findOrderBlock(text: string): unknown | null {
  const start = text.indexOf(BLOCK_BEGIN);
  const end = text.indexOf(BLOCK_END, start + 1);
  if (start < 0 || end < 0) return null;
  let body = text.slice(start + BLOCK_BEGIN.length, end);
  if (/<[a-z/][^>]*>/i.test(body)) body = decodeEntities(body.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""));
  // Some mail clients quote forwarded mail with "> " prefixes.
  body = body
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(>\s?)+/, ""))
    .join("\n")
    .trim();
  return JSON.parse(body);
}

export type InboundAttachment = { filename: string; contentType?: string; content: string /* base64 */ };
export type InboundEmail = { subject?: string; text?: string; html?: string; attachments?: InboundAttachment[] };

export class OrderParseError extends Error {}

/**
 * Pull the order out of an email. Priority: JSON attachment → text block → HTML block.
 * Throws OrderParseError with a human-readable reason if nothing valid is found.
 */
export function extractOrderFromEmail(email: InboundEmail): OrderEmail {
  const candidates: { source: string; value: () => unknown }[] = [];
  for (const a of email.attachments ?? []) {
    if (a.filename?.startsWith(ATTACHMENT_PREFIX) && a.filename.endsWith(".json")) {
      candidates.push({
        source: `attachment ${a.filename}`,
        value: () => JSON.parse(Buffer.from(a.content, "base64").toString("utf8")),
      });
    }
  }
  if (email.text) candidates.push({ source: "text body", value: () => findOrderBlock(email.text!) });
  if (email.html) candidates.push({ source: "html body", value: () => findOrderBlock(email.html!) });

  const problems: string[] = [];
  for (const c of candidates) {
    let raw: unknown;
    try {
      raw = c.value();
    } catch (e) {
      problems.push(`${c.source}: invalid JSON (${(e as Error).message})`);
      continue;
    }
    if (raw == null) continue;
    const parsed = OrderEmailSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    problems.push(
      `${c.source}: ${parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join(".") || "(root)"} ${i.message}`)
        .join("; ")}`,
    );
  }
  throw new OrderParseError(
    problems.length ? `No valid sdtf-order/v1 payload. ${problems.join(" | ")}` : "No sdtf-order/v1 payload found in email.",
  );
}
