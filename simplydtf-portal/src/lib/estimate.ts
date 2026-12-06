/** Shared estimate logic: the form shows it live; the bot recomputes it for the invoice. */
import { getSheet, MAX_SHEET_LENGTH_IN, priceSheets, type Estimate } from "./catalog";
import { heightForWidth, packPieces } from "./layout";
import type { WeGangItem } from "./order-schema";

type FileDims = { id: string; width_px: number | null; height_px: number | null; width_in: number | null; height_in: number | null };

export function natDims(f: FileDims): [number | null, number | null] {
  return [f.width_px ?? f.width_in, f.height_px ?? f.height_in];
}

export function weGangPieces(items: WeGangItem[], files: FileDims[]) {
  return items.map((it) => {
    const f = files.find((x) => x.id === it.file_id);
    const [w, h] = f ? natDims(f) : [null, null];
    return { file_id: it.file_id, width_in: it.width_in, height_in: heightForWidth(it.width_in, w, h), quantity: it.quantity };
  });
}

export function estimateOrder(o: {
  gang_mode: "builder" | "we_gang" | null;
  sheet_size: string | null;
  material: string | null;
  quantity: number;
  items: WeGangItem[] | null;
  files: FileDims[];
}): { estimate: Estimate; sheetIds: string[]; error?: string } {
  const material = o.material ?? "dtf_standard";
  const qty = Math.max(1, o.quantity || 1);
  if (o.gang_mode === "builder") {
    const s = getSheet(o.sheet_size);
    return { estimate: priceSheets(s ? [s.id] : [], material, qty), sheetIds: s ? [s.id] : [] };
  }
  if (o.gang_mode === "we_gang" && o.items?.length) {
    try {
      // Optional preferred sheet size: pack into sheets of exactly that length.
      const pref = getSheet(o.sheet_size);
      const sheets = packPieces(weGangPieces(o.items, o.files), { maxLengthIn: pref?.lengthIn ?? MAX_SHEET_LENGTH_IN });
      const ids = sheets.map((s) => pref?.id ?? s.sheetId);
      return { estimate: priceSheets(ids, material, qty), sheetIds: ids };
    } catch (e) {
      return { estimate: priceSheets([], material, qty), sheetIds: [], error: (e as Error).message };
    }
  }
  return { estimate: priceSheets([], material, qty), sheetIds: [] };
}
