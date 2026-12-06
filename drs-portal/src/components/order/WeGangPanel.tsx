"use client";
import { SHEET_SIZES, SHEET_WIDTH_IN, EDGE_MARGIN_IN } from "@/lib/catalog";
import type { WeGangItem } from "@/lib/order-schema";
import { aspect, type UIFile } from "./types";

const MAX_W = SHEET_WIDTH_IN - 2 * EDGE_MARGIN_IN;

export function defaultItem(f: UIFile): WeGangItem {
  const w = Math.min(Math.round((f.widthIn ?? 4) * 4) / 4 || 4, MAX_W);
  return { file_id: f.id!, quantity: 1, width_in: w };
}

export function WeGangPanel({
  files,
  items,
  onItems,
  confirmed,
  onConfirmed,
  sheetSize,
  onSheetSize,
  sheetsNeeded,
  estimateError,
}: {
  files: UIFile[];
  items: WeGangItem[];
  onItems: (i: WeGangItem[]) => void;
  confirmed: boolean;
  onConfirmed: (b: boolean) => void;
  sheetSize: string | null;
  onSheetSize: (s: string | null) => void;
  sheetsNeeded: string[];
  estimateError?: string;
}) {
  const set = (fileId: string, p: Partial<WeGangItem>) => onItems(items.map((i) => (i.file_id === fileId ? { ...i, ...p } : i)));
  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-600">
        Tell us how many of each design you want and how wide to print it. We&apos;ll lay everything out on the most
        efficient sheet(s) for you.
      </p>
      {files.length === 0 ? (
        <p className="text-sm text-zinc-500">Upload art above first.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-zinc-500">
              <tr>
                <th className="py-1">Design</th>
                <th className="py-1">Quantity</th>
                <th className="py-1">Print width (in)</th>
                <th className="py-1">Height</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => {
                const it = items.find((i) => i.file_id === f.id) ?? defaultItem(f);
                return (
                  <tr key={f.key} className="border-t border-zinc-100">
                    <td className="py-2">
                      <div className="flex items-center gap-2">
                        <div className="checker flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {f.thumb && <img src={f.thumb} alt="" className="max-h-full max-w-full" />}
                        </div>
                        <span className="max-w-[180px] truncate">{f.name}</span>
                      </div>
                    </td>
                    <td className="py-2">
                      <input
                        type="number"
                        className="input w-24"
                        min={1}
                        max={1000}
                        value={it.quantity}
                        onChange={(e) => set(f.id!, { quantity: Math.max(1, Math.min(1000, Math.floor(Number(e.target.value) || 1))) })}
                      />
                    </td>
                    <td className="py-2">
                      <input
                        type="number"
                        className="input w-24"
                        min={0.5}
                        max={MAX_W}
                        step={0.25}
                        value={it.width_in}
                        onChange={(e) => {
                          const w = Number(e.target.value);
                          if (w > 0) set(f.id!, { width_in: Math.min(w, MAX_W) });
                        }}
                      />
                    </td>
                    <td className="py-2 text-zinc-600">{(it.width_in * aspect(f)).toFixed(2)}&quot;</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="label" htmlFor="pref-sheet">Sheet size</label>
          <select
            id="pref-sheet"
            className="input"
            value={sheetSize ?? ""}
            onChange={(e) => onSheetSize(e.target.value || null)}
          >
            <option value="">Let DRS Customs choose (cheapest fit)</option>
            {SHEET_SIZES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </div>
        {sheetsNeeded.length > 0 && (
          <p className="pb-2 text-sm text-zinc-600">
            Estimated: <b>{sheetsNeeded.length}</b> sheet{sheetsNeeded.length > 1 ? "s" : ""} ({sheetsNeeded.join(", ")})
          </p>
        )}
      </div>
      {estimateError && <p className="alert-error">{estimateError}</p>}

      <label className="flex items-start gap-3 rounded-lg border-2 border-brand/40 bg-rose-50 p-4">
        <input type="checkbox" className="mt-1 h-5 w-5 accent-[var(--color-brand)]" checked={confirmed} onChange={(e) => onConfirmed(e.target.checked)} />
        <span>
          <b>DRS Customs will gang this for me.</b>
          <span className="block text-sm text-zinc-600">
            I&apos;m sending art only. DRS Customs will arrange it on the gang sheet using the quantities and sizes above.
          </span>
        </span>
      </label>
    </div>
  );
}
