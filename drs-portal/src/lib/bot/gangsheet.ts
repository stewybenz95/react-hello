/**
 * Renders print-ready gang sheets (one PDF page per sheet) with the shipping
 * label printed in the reserved strip at the top of every sheet.
 */
import { PDFDocument, PDFImage, StandardFonts, degrees, rgb, type PDFEmbeddedPage } from "pdf-lib";
import { EDGE_MARGIN_IN, LABEL_BAND_IN, SHEET_WIDTH_IN } from "../catalog";
import type { OrderEmail, Placement } from "../order-schema";

const PT = 72;

export type SheetPlan = { sheetId: string; lengthIn: number; placements: Placement[] };

/** Standard PDF fonts only encode WinAnsi; strip anything else rather than crash. */
export function pdfSafe(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e]/g, "")
    .trim();
}

export function shippingLines(o: OrderEmail): string[] {
  const s = o.shipping;
  return [
    s.name,
    s.company ?? "",
    [s.line1, s.line2].filter(Boolean).join(", "),
    `${s.city}, ${s.state} ${s.postal_code}  ${s.country}`,
    s.phone ? `Tel ${s.phone}` : "",
  ]
    .map(pdfSafe)
    .filter(Boolean);
}

export async function renderGangSheets(
  o: OrderEmail,
  sheets: SheetPlan[],
  art: Map<string, Uint8Array>,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${o.order_number} gang sheet`);
  doc.setProducer("DRS Customs order bot");
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  // Embed each file once, reuse across placements/pages.
  const embedded = new Map<string, PDFImage | PDFEmbeddedPage>();
  for (const f of o.files) {
    const bytes = art.get(f.id);
    if (!bytes) throw new Error(`Art file ${f.file_name} was not downloaded`);
    if (f.kind === "png") embedded.set(f.id, await doc.embedPng(bytes));
    else {
      const src = await PDFDocument.load(bytes);
      embedded.set(f.id, await doc.embedPage(src.getPage(0)));
    }
  }

  const W = SHEET_WIDTH_IN * PT;
  const ship = shippingLines(o);
  sheets.forEach((sheet, idx) => {
    const H = sheet.lengthIn * PT;
    const page = doc.addPage([W, H]);

    // ── Label strip ──────────────────────────────────────────
    const band = LABEL_BAND_IN * PT;
    const left = EDGE_MARGIN_IN * PT;
    const topY = H - EDGE_MARGIN_IN * PT;
    page.drawText(`SHIP TO: ${ship[0] ?? ""}`, { x: left, y: topY - 11, size: 11, font: bold });
    page.drawText(ship.slice(1).join("  |  "), { x: left, y: topY - 25, size: 9, font: regular, maxWidth: W * 0.62 });
    const info = [
      `ORDER ${o.order_number}`,
      `Sheet ${idx + 1}/${sheets.length}  ${SHEET_WIDTH_IN}x${sheet.lengthIn}  PRINT QTY x${o.order.quantity}`,
      pdfSafe(o.order.material.label),
    ];
    info.forEach((t, i) => {
      const size = i === 0 ? 11 : 9;
      const f = i === 0 ? bold : regular;
      page.drawText(t, { x: W - left - f.widthOfTextAtSize(t, size), y: topY - 11 - i * 13, size, font: f });
    });
    page.drawLine({
      start: { x: 0, y: H - band },
      end: { x: W, y: H - band },
      thickness: 0.5,
      color: rgb(0.4, 0.4, 0.4),
      dashArray: [6, 4],
    });

    // ── Art ──────────────────────────────────────────────────
    for (const p of sheet.placements) {
      const e = embedded.get(p.file_id);
      if (!e) throw new Error(`Placement references unknown file ${p.file_id}`);
      const X = p.x_in * PT;
      const Y = H - (p.y_in + p.height_in) * PT; // bottom edge in PDF space
      const w = p.width_in * PT;
      const h = p.height_in * PT;
      // Rotated 90° CCW about (x,y): draw with original dims, anchor at the right edge.
      const opts =
        p.rotation === 90
          ? { x: X + w, y: Y, width: h, height: w, rotate: degrees(90) }
          : { x: X, y: Y, width: w, height: h };
      if (e instanceof PDFImage) page.drawImage(e, opts);
      else page.drawPage(e, opts);
    }
  });

  return doc.save();
}
