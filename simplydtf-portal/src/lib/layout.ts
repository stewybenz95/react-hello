/**
 * Gang-sheet geometry: layout checks for the builder (Path A) and the
 * auto-packer used for "we gang it" orders (Path B) and the builder's
 * "auto-arrange" button. Pure functions — shared by browser and bot.
 */
import {
  EDGE_MARGIN_IN,
  LABEL_BAND_IN,
  MAX_SHEET_LENGTH_IN,
  PIECE_GAP_IN,
  SHEET_WIDTH_IN,
  smallestSheetFor,
} from "./catalog";
import type { Placement } from "./order-schema";

const EPS = 1e-6;

export type Rect = { x_in: number; y_in: number; width_in: number; height_in: number };

export function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x_in < b.x_in + b.width_in - EPS &&
    b.x_in < a.x_in + a.width_in - EPS &&
    a.y_in < b.y_in + b.height_in - EPS &&
    b.y_in < a.y_in + a.height_in - EPS
  );
}

export type LayoutIssue = { placementId: string; kind: "out_of_bounds" | "label_band" | "overlap"; message: string };

/** Every problem that would block submitting a builder layout. */
export function checkLayout(placements: Placement[], sheetLengthIn: number): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  for (const p of placements) {
    if (p.x_in < -EPS || p.x_in + p.width_in > SHEET_WIDTH_IN + EPS || p.y_in + p.height_in > sheetLengthIn + EPS) {
      issues.push({ placementId: p.id, kind: "out_of_bounds", message: "Piece hangs off the sheet" });
    } else if (p.y_in < LABEL_BAND_IN - EPS) {
      issues.push({ placementId: p.id, kind: "label_band", message: "Piece covers the shipping-label strip" });
    }
  }
  for (let i = 0; i < placements.length; i++)
    for (let j = i + 1; j < placements.length; j++)
      if (overlaps(placements[i], placements[j]))
        issues.push({ placementId: placements[j].id, kind: "overlap", message: "Pieces overlap" });
  return issues;
}

/** Lowest film used by a layout (including the label strip). */
export function usedLength(placements: Rect[]): number {
  return placements.reduce((m, p) => Math.max(m, p.y_in + p.height_in), LABEL_BAND_IN);
}

/** Per-file copy counts for a builder layout — the "auto-calculated quantity". */
export function countByFile(placements: Placement[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of placements) m.set(p.file_id, (m.get(p.file_id) ?? 0) + 1);
  return m;
}

export function utilization(placements: Rect[], sheetLengthIn: number): number {
  const area = placements.reduce((a, p) => a + p.width_in * p.height_in, 0);
  const usable = SHEET_WIDTH_IN * Math.max(sheetLengthIn - LABEL_BAND_IN, EPS);
  return Math.min(1, area / usable);
}

export type PackPiece = { file_id: string; width_in: number; height_in: number; quantity: number };
export type PackedSheet = { placements: Placement[]; usedLengthIn: number; sheetId: string };
export class PackError extends Error {}

/**
 * Skyline bottom-left packer. Biggest pieces first; each piece goes wherever it
 * sits highest on the sheet (lowest y), so small pieces tuck in beside tall
 * ones. Respects edge margin, piece gap and the label strip. Rotates a piece
 * 90° only if that's the only way it fits the width. Opens extra sheets when
 * `maxLengthIn` is reached (earlier sheets are always tried first).
 */
export function packPieces(
  pieces: PackPiece[],
  opts: { maxLengthIn?: number; idPrefix?: string } = {},
): PackedSheet[] {
  const maxLen = opts.maxLengthIn ?? MAX_SHEET_LENGTH_IN;
  const usableW = SHEET_WIDTH_IN - 2 * EDGE_MARGIN_IN;
  const top = LABEL_BAND_IN + EDGE_MARGIN_IN;
  const bottom = maxLen - EDGE_MARGIN_IN;

  type Unit = { file_id: string; w: number; h: number; rot: 0 | 90 };
  const units: Unit[] = [];
  for (const p of pieces) {
    let w = p.width_in;
    let h = p.height_in;
    let rot: 0 | 90 = 0;
    if (w > usableW + EPS) {
      if (h <= usableW + EPS) {
        [w, h] = [h, w];
        rot = 90;
      } else throw new PackError(`A ${p.width_in}" × ${p.height_in}" piece is too large for a ${SHEET_WIDTH_IN}" sheet.`);
    }
    if (top + h > bottom + EPS)
      throw new PackError(`A ${p.width_in}" × ${p.height_in}" piece is longer than the longest sheet (${maxLen}").`);
    for (let i = 0; i < p.quantity; i++) units.push({ file_id: p.file_id, w, h, rot });
  }
  units.sort((a, b) => b.h * b.w - a.h * a.w || b.h - a.h);

  // Skyline in "gap-inflated" space: each piece occupies (w+gap) × (h+gap),
  // and the usable width is widened by one gap so the last piece can touch the margin.
  type Seg = { x: number; y: number; w: number };
  type Sheet = { sky: Seg[]; placements: Placement[] };
  const G = PIECE_GAP_IN;
  const W = usableW + G;
  const newSheet = (): Sheet => ({ sky: [{ x: 0, y: 0, w: W }], placements: [] });
  const sheets: Sheet[] = [newSheet()];

  const fit = (sky: Seg[], w: number, h: number) => {
    let best: { x: number; y: number } | null = null;
    for (let i = 0; i < sky.length; i++) {
      const x = sky[i].x;
      if (x + w > W + EPS) break;
      let y = 0;
      for (let j = i; j < sky.length && sky[j].x < x + w - EPS; j++) y = Math.max(y, sky[j].y);
      if (top + y + h - G > bottom + EPS) continue;
      if (!best || y < best.y - EPS) best = { x, y };
    }
    return best;
  };
  const place = (sky: Seg[], x: number, y: number, w: number, h: number): Seg[] => {
    const out: Seg[] = [];
    for (const s of sky) {
      const sEnd = s.x + s.w;
      if (sEnd <= x + EPS || s.x >= x + w - EPS) out.push(s);
      else {
        if (s.x < x - EPS) out.push({ x: s.x, y: s.y, w: x - s.x });
        if (sEnd > x + w + EPS) out.push({ x: x + w, y: s.y, w: sEnd - (x + w) });
      }
    }
    out.push({ x, y: y + h, w });
    out.sort((a, b) => a.x - b.x);
    const merged: Seg[] = [];
    for (const s of out) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last.y - s.y) < EPS && Math.abs(last.x + last.w - s.x) < EPS) last.w += s.w;
      else merged.push({ ...s });
    }
    return merged;
  };

  let n = 0;
  for (const u of units) {
    const w = u.w + G;
    const h = u.h + G;
    let target: Sheet | null = null;
    let pos: { x: number; y: number } | null = null;
    for (const sh of sheets) {
      pos = fit(sh.sky, w, h);
      if (pos) {
        target = sh;
        break;
      }
    }
    if (!target || !pos) {
      target = newSheet();
      sheets.push(target);
      pos = fit(target.sky, w, h)!;
    }
    target.sky = place(target.sky, pos.x, pos.y, w, h);
    target.placements.push({
      id: `${opts.idPrefix ?? "p"}${++n}`,
      file_id: u.file_id,
      x_in: round(EDGE_MARGIN_IN + pos.x),
      y_in: round(top + pos.y),
      width_in: round(u.w),
      height_in: round(u.h),
      rotation: u.rot,
    });
  }

  return sheets
    .filter((s) => s.placements.length)
    .map(({ placements }) => {
      const used = usedLength(placements) + EDGE_MARGIN_IN;
      const sheet = smallestSheetFor(used);
      if (!sheet) throw new PackError("Layout exceeds the longest sheet size.");
      return { placements, usedLengthIn: round(used), sheetId: sheet.id };
    });
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}

/** Height that keeps the art's aspect ratio at a given width. */
export function heightForWidth(widthIn: number, natW: number | null, natH: number | null): number {
  if (!natW || !natH) return widthIn;
  return round((widthIn * natH) / natW);
}
