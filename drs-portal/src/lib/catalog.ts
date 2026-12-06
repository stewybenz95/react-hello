/**
 * Product catalog + pricing. Single source of truth shared by the order form
 * (live estimate), the order email, and the bot (authoritative invoice).
 *
 * PRICES ARE PLACEHOLDERS — edit them to match your price sheet.
 */

/** Printable film width for every gang sheet. */
export const SHEET_WIDTH_IN = 22;
/** Strip reserved across the top of every sheet for the printed shipping label. */
export const LABEL_BAND_IN = 1;
/** Safe margin around the sheet edges. */
export const EDGE_MARGIN_IN = 0.25;
/** Recommended gap between pieces (used by auto-pack). */
export const PIECE_GAP_IN = 0.25;
/** Builder grid snap. */
export const GRID_SNAP_IN = 0.25;
/** Minimum effective resolution before we warn the customer. */
export const MIN_DPI_WARN = 150;
/** PDF page-size ceiling is 200in, so this is our longest single sheet. */
export const MAX_SHEET_LENGTH_IN = 180;

export type SheetSize = { id: string; label: string; widthIn: number; lengthIn: number; priceCents: number };

export const SHEET_SIZES: SheetSize[] = [
  { id: "22x24", label: '22" × 24" (2 ft)', widthIn: 22, lengthIn: 24, priceCents: 1500 },
  { id: "22x36", label: '22" × 36" (3 ft)', widthIn: 22, lengthIn: 36, priceCents: 2100 },
  { id: "22x48", label: '22" × 48" (4 ft)', widthIn: 22, lengthIn: 48, priceCents: 2700 },
  { id: "22x60", label: '22" × 60" (5 ft)', widthIn: 22, lengthIn: 60, priceCents: 3300 },
  { id: "22x84", label: '22" × 84" (7 ft)', widthIn: 22, lengthIn: 84, priceCents: 4400 },
  { id: "22x120", label: '22" × 120" (10 ft)', widthIn: 22, lengthIn: 120, priceCents: 6000 },
  { id: "22x180", label: '22" × 180" (15 ft)', widthIn: 22, lengthIn: 180, priceCents: 8500 },
];

export type Material = { id: string; label: string; multiplier: number; description: string };

export const MATERIALS: Material[] = [
  { id: "dtf_standard", label: "DTF Transfer — Standard", multiplier: 1, description: "Cotton, poly, blends. Hot or cold peel." },
  { id: "dtf_glitter", label: "DTF Transfer — Glitter", multiplier: 1.35, description: "Glitter finish layer." },
  { id: "dtf_glow", label: "DTF Transfer — Glow in the Dark", multiplier: 1.5, description: "Glow powder finish." },
  { id: "uv_dtf", label: "UV DTF Sticker Film", multiplier: 1.25, description: "Hard surfaces: tumblers, glass, metal." },
];

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB — matches the storage bucket limit
export const MIN_FILE_BYTES = 100; // anything smaller is certainly broken
export const MAX_FILES_PER_ORDER = 30;
export const MAX_PIXELS = 150_000_000; // ~12k × 12k — keeps server memory sane

export function getSheet(id: string | null | undefined): SheetSize | undefined {
  return SHEET_SIZES.find((s) => s.id === id);
}
export function getMaterial(id: string | null | undefined): Material | undefined {
  return MATERIALS.find((m) => m.id === id);
}
/** Smallest catalog sheet that can hold `lengthIn` of film. */
export function smallestSheetFor(lengthIn: number): SheetSize | undefined {
  return SHEET_SIZES.find((s) => s.lengthIn >= lengthIn - 1e-6);
}

export type EstimateLine = { description: string; quantity: number; unitCents: number; totalCents: number };
export type Estimate = { currency: "USD"; lines: EstimateLine[]; subtotalCents: number };

/**
 * Price a set of sheets. `sheetIds` is one entry per distinct sheet in the set;
 * `copies` multiplies the whole set (the order-level quantity).
 */
export function priceSheets(sheetIds: string[], materialId: string, copies: number): Estimate {
  const mat = getMaterial(materialId) ?? MATERIALS[0];
  const counts = new Map<string, number>();
  for (const id of sheetIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const lines: EstimateLine[] = [];
  for (const [id, n] of counts) {
    const sheet = getSheet(id);
    if (!sheet) continue;
    const unit = Math.round(sheet.priceCents * mat.multiplier);
    const qty = n * copies;
    lines.push({ description: `${sheet.label} gang sheet — ${mat.label}`, quantity: qty, unitCents: unit, totalCents: unit * qty });
  }
  return { currency: "USD", lines, subtotalCents: lines.reduce((a, l) => a + l.totalCents, 0) };
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}
