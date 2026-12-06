/** Turn a parsed order into concrete sheets + an authoritative invoice. Pure. */
import { getSheet, MAX_SHEET_LENGTH_IN, priceSheets, type Estimate } from "../catalog";
import { checkLayout, packPieces } from "../layout";
import { weGangPieces } from "../estimate";
import type { OrderEmail } from "../order-schema";
import type { SheetPlan } from "./gangsheet";

export function planSheets(o: OrderEmail): SheetPlan[] {
  if (o.order.gang_mode === "builder") {
    const sheet = getSheet(o.order.sheet!.id);
    const lengthIn = sheet?.lengthIn ?? o.order.sheet!.length_in;
    const issues = checkLayout(o.layout!.placements, lengthIn);
    if (issues.length) throw new Error(`Layout invalid: ${issues.map((i) => `${i.placementId} ${i.message}`).join("; ")}`);
    return [{ sheetId: sheet?.id ?? o.order.sheet!.id, lengthIn, placements: o.layout!.placements }];
  }
  const pref = o.order.sheet ? getSheet(o.order.sheet.id) : undefined;
  const packed = packPieces(weGangPieces(o.items!, o.files), {
    maxLengthIn: pref?.lengthIn ?? MAX_SHEET_LENGTH_IN,
  });
  return packed.map((s) => {
    const sheet = pref ?? getSheet(s.sheetId)!;
    return { sheetId: sheet.id, lengthIn: sheet.lengthIn, placements: s.placements };
  });
}

export function invoiceFor(o: OrderEmail, sheets: SheetPlan[]): Estimate {
  return priceSheets(
    sheets.map((s) => s.sheetId),
    o.order.material.id,
    o.order.quantity,
  );
}
