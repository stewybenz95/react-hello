import { describe, expect, it, vi } from "vitest";
import { deflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";

vi.mock("server-only", () => ({}));

import { inspectArtwork, parsePng } from "./artwork";
import { checkLayout, packPieces, countByFile } from "./layout";
import { estimateOrder } from "./estimate";
import { encodeOrderBlock, extractOrderFromEmail, OrderEmailSchema, type OrderEmail } from "./order-schema";
import { planSheets, invoiceFor } from "./bot/plan";
import { renderGangSheets } from "./bot/gangsheet";
import { renderInvoiceEmail } from "./bot/invoice";

// ── tiny PNG encoder for fixtures ───────────────────────────
function crc(buf: Buffer) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function makePng(w: number, h: number, dpi?: number) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h, 0x80);
  for (let y = 0; y < h; y++) raw[y * (w * 4 + 1)] = 0;
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr)];
  if (dpi) {
    const p = Buffer.alloc(9);
    const ppm = Math.round(dpi / 0.0254);
    p.writeUInt32BE(ppm, 0);
    p.writeUInt32BE(ppm, 4);
    p[8] = 1;
    parts.push(chunk("pHYs", p));
  }
  parts.push(chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)));
  return new Uint8Array(Buffer.concat(parts));
}

describe("artwork inspection", () => {
  it("accepts a good PNG and reads DPI/size", async () => {
    const r = await inspectArtwork(makePng(600, 300, 300), "logo.png");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.info.widthIn).toBe(2);
      expect(r.info.heightIn).toBe(1);
      expect(r.info.dpi).toBe(300);
    }
  });
  it("rejects a truncated PNG", async () => {
    const png = makePng(600, 300, 300);
    const r = await inspectArtwork(png.subarray(0, png.length - 20), "logo.png");
    expect(r.ok).toBe(false);
  });
  it("rejects a corrupted PNG byte", async () => {
    const png = makePng(600, 300, 300);
    png[60] ^= 0xff;
    expect(() => parsePng(png)).toThrow();
    expect((await inspectArtwork(png, "x.png")).ok).toBe(false);
  });
  it("rejects a renamed JPG", async () => {
    const fake = new Uint8Array(4096);
    fake.set([0xff, 0xd8, 0xff, 0xe0]);
    const r = await inspectArtwork(fake, "art.png");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/isn't actually a PNG/);
  });
  it("accepts a PDF and warns about extra pages", async () => {
    const d = await PDFDocument.create();
    d.addPage([720, 360]).drawRectangle({ x: 10, y: 10, width: 100, height: 100 });
    d.addPage([720, 360]).drawRectangle({ x: 10, y: 10, width: 100, height: 100 });
    const r = await inspectArtwork(await d.save(), "a.pdf");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.info.widthIn).toBe(10);
      expect(r.info.warnings[0]).toMatch(/only page 1/);
    }
  });
  it("rejects a blank PDF page", async () => {
    const d = await PDFDocument.create();
    d.addPage([720, 360]);
    const r = await inspectArtwork(await d.save(), "blank.pdf");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/blank/);
  });
  it("rejects a truncated PDF", async () => {
    const d = await PDFDocument.create();
    d.addPage([720, 360]).drawRectangle({ x: 10, y: 10, width: 100, height: 100 });
    const b = await d.save();
    expect((await inspectArtwork(b.subarray(0, b.length - 200), "a.pdf")).ok).toBe(false);
  });
  it("warns about low DPI and missing transparency handled", async () => {
    const r = await inspectArtwork(makePng(400, 400, 72), "low.png");
    expect(r.ok && r.info.warnings.some((w) => /Low resolution/.test(w))).toBe(true);
  });
});

describe("layout", () => {
  it("flags overlap, label-strip and out of bounds", () => {
    const base = { file_id: "00000000-0000-4000-8000-000000000001", rotation: 0 as const };
    const issues = checkLayout(
      [
        { ...base, id: "a", x_in: 1, y_in: 2, width_in: 5, height_in: 5 },
        { ...base, id: "b", x_in: 3, y_in: 3, width_in: 5, height_in: 5 },
        { ...base, id: "c", x_in: 10, y_in: 0.2, width_in: 2, height_in: 2 },
        { ...base, id: "d", x_in: 20, y_in: 10, width_in: 5, height_in: 2 },
      ],
      24,
    );
    expect(issues.map((i) => i.kind).sort()).toEqual(["label_band", "out_of_bounds", "overlap"]);
  });
  it("packs without overlaps, below the label strip, and spills to new sheets", () => {
    const sheets = packPieces([{ file_id: "f", width_in: 10, height_in: 10, quantity: 40 }], { maxLengthIn: 60 });
    expect(sheets.length).toBeGreaterThan(1);
    for (const s of sheets) {
      expect(checkLayout(s.placements, 60)).toEqual([]);
    }
    expect(sheets.reduce((a, s) => a + s.placements.length, 0)).toBe(40);
  });
  it("rotates wide art to fit", () => {
    const [s] = packPieces([{ file_id: "f", width_in: 30, height_in: 8, quantity: 1 }]);
    expect(s.placements[0].rotation).toBe(90);
    expect(s.placements[0].width_in).toBe(8);
  });
  it("rejects art bigger than a sheet", () => {
    expect(() => packPieces([{ file_id: "f", width_in: 30, height_in: 30, quantity: 1 }])).toThrow();
  });
});

// ── end-to-end: payload → email → parse → plan → PDF → invoice ──
const F1 = "11111111-1111-4111-8111-111111111111";
const F2 = "22222222-2222-4222-8222-222222222222";
function payload(mode: "builder" | "we_gang"): OrderEmail {
  return OrderEmailSchema.parse({
    schema: "sdtf-order/v1",
    order_number: "SDTF-261206-01001",
    order_id: "33333333-3333-4333-8333-333333333333",
    submitted_at: new Date().toISOString(),
    customer: { id: "44444444-4444-4444-8444-444444444444", email: "c@example.com", name: "Cee", phone: null, company: null },
    shipping: { name: "José Ñúñez", line1: "1 Main St", city: "Austin", state: "TX", postal_code: "78701", country: "US" },
    order: {
      gang_mode: mode,
      sheet: mode === "builder" ? { id: "22x24", width_in: 22, length_in: 24 } : null,
      material: { id: "dtf_standard", label: "DTF Transfer — Standard" },
      quantity: 2,
      special_instructions: "Hot peel",
      we_gang_confirmed: mode === "we_gang",
      label_band_in: 1,
    },
    files: [
      { id: F1, file_name: "a.png", kind: "png", mime_type: "image/png", size_bytes: 1, width_px: 600, height_px: 300, dpi: 300, width_in: 2, height_in: 1, page_count: null, url: "https://example.com/a" },
      { id: F2, file_name: "b.pdf", kind: "pdf", mime_type: "application/pdf", size_bytes: 1, width_px: null, height_px: null, dpi: null, width_in: 10, height_in: 5, page_count: 1, url: "https://example.com/b" },
    ],
    layout:
      mode === "builder"
        ? {
            placements: [
              { id: "p1", file_id: F1, x_in: 0.5, y_in: 1.5, width_in: 4, height_in: 2, rotation: 0 },
              { id: "p2", file_id: F2, x_in: 5, y_in: 1.5, width_in: 5, height_in: 10, rotation: 90 },
            ],
          }
        : null,
    items: mode === "we_gang" ? [{ file_id: F1, quantity: 30, width_in: 4 }, { file_id: F2, quantity: 3, width_in: 10 }] : null,
    estimate: { currency: "USD", lines: [], subtotalCents: 0 },
    links: { admin_order_url: "https://example.com/admin/orders/x" },
  });
}

describe("order email round trip", () => {
  it("parses from text block, quoted forward, html and attachment", () => {
    const o = payload("builder");
    const block = encodeOrderBlock(o);
    expect(extractOrderFromEmail({ text: `hello\n${block}\nbye` }).order_number).toBe(o.order_number);
    expect(extractOrderFromEmail({ text: block.split("\n").map((l) => "> " + l).join("\n") }).order_id).toBe(o.order_id);
    const html = `<pre>${block.replace(/"/g, "&quot;").replace(/\n/g, "<br>")}</pre>`;
    expect(extractOrderFromEmail({ html }).order_id).toBe(o.order_id);
    const att = { filename: `sdtf-order-${o.order_number}.json`, content: Buffer.from(JSON.stringify(o)).toString("base64") };
    expect(extractOrderFromEmail({ attachments: [att] }).order_id).toBe(o.order_id);
  });
  it("gives a useful error for a bad payload", () => {
    const o = { ...payload("builder"), layout: null };
    expect(() => extractOrderFromEmail({ text: encodeOrderBlock(o as OrderEmail) })).toThrow(/builder orders need layout/);
    expect(() => extractOrderFromEmail({ text: "no order here" })).toThrow(/No sdtf-order/);
  });
  it("builder: renders a PDF and invoices sheet × qty", async () => {
    const o = payload("builder");
    const sheets = planSheets(o);
    const d = await PDFDocument.create();
    d.addPage([720, 360]).drawRectangle({ x: 10, y: 10, width: 100, height: 100 });
    const art = new Map([[F1, makePng(600, 300, 300)], [F2, await d.save()]]);
    const pdf = await renderGangSheets(o, sheets, art);
    const loaded = await PDFDocument.load(pdf);
    expect(loaded.getPageCount()).toBe(1);
    expect(loaded.getPage(0).getSize()).toEqual({ width: 22 * 72, height: 24 * 72 });
    const inv = invoiceFor(o, sheets);
    expect(inv.subtotalCents).toBe(1500 * 2);
    const mail = renderInvoiceEmail(o, inv, "Pay by Zelle", "https://x.test");
    expect(mail.to).toBe("c@example.com");
    expect(mail.text).toContain("$30.00");
  });
  it("we_gang: packs, renders and prices", async () => {
    const o = payload("we_gang");
    const sheets = planSheets(o);
    for (const s of sheets) expect(checkLayout(s.placements, s.lengthIn)).toEqual([]);
    const placed = sheets.flatMap((s) => s.placements);
    expect(countByFile(placed).get(F1)).toBe(30);
    expect(countByFile(placed).get(F2)).toBe(3);
    const d = await PDFDocument.create();
    d.addPage([720, 360]).drawRectangle({ x: 10, y: 10, width: 100, height: 100 });
    const pdf = await renderGangSheets(o, sheets, new Map([[F1, makePng(600, 300, 300)], [F2, await d.save()]]));
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(sheets.length);
    const est = estimateOrder({
      gang_mode: "we_gang",
      sheet_size: null,
      material: "dtf_standard",
      quantity: 2,
      items: o.items,
      files: o.files,
    });
    expect(est.estimate.subtotalCents).toBe(invoiceFor(o, sheets).subtotalCents);
  });
});

describe("skyline packer", () => {
  it("tucks small pieces beside a tall one", () => {
    const [s] = packPieces([
      { file_id: "big", width_in: 10, height_in: 12, quantity: 1 },
      { file_id: "small", width_in: 4, height_in: 3, quantity: 6 },
    ]);
    // all 6 smalls fit in the 11" column next to the big piece, so film ≈ big piece height
    expect(s.usedLengthIn).toBeLessThan(15);
    expect(checkLayout(s.placements, 24)).toEqual([]);
  });
  it("random stress: never overlaps or leaves the sheet", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let t = 0; t < 30; t++) {
      const pieces = Array.from({ length: 1 + Math.floor(rnd() * 6) }, (_, i) => ({
        file_id: `f${i}`,
        width_in: 0.5 + rnd() * 20,
        height_in: 0.5 + rnd() * 15,
        quantity: 1 + Math.floor(rnd() * 8),
      }));
      const sheets = packPieces(pieces, { maxLengthIn: 60 });
      for (const sh of sheets) {
        expect(checkLayout(sh.placements, 60)).toEqual([]);
        for (const p of sh.placements) expect(p.x_in + p.width_in).toBeLessThanOrEqual(22 - 0.25 + 1e-6);
      }
      const total = pieces.reduce((a, p) => a + p.quantity, 0);
      expect(sheets.reduce((a, s) => a + s.placements.length, 0)).toBe(total);
    }
  });
});

describe("docs", () => {
  it("the example in ORDER_EMAIL_SCHEMA.md is valid sdtf-order/v1", async () => {
    const { readFileSync } = await import("node:fs");
    const md = readFileSync(new URL("../../docs/ORDER_EMAIL_SCHEMA.md", import.meta.url), "utf8");
    const json = md.split("## Example (builder)")[1].split("```json")[1].split("```")[0];
    const r = OrderEmailSchema.safeParse(JSON.parse(json));
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
  });
});
