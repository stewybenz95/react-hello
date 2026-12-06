"use client";
import { useMemo, useState } from "react";
import { GangBuilder } from "@/components/order/GangBuilder";
import { WeGangPanel } from "@/components/order/WeGangPanel";
import { UploadZone, useUploads } from "@/components/order/UploadZone";
import type { UIFile } from "@/components/order/types";
import type { Placement, WeGangItem } from "@/lib/order-schema";
import { estimateOrder } from "@/lib/estimate";

function swatch(color: string, w: number, h: number, text: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" rx="20" fill="${color}"/><text x="50%" y="55%" font-size="${h / 4}" text-anchor="middle" fill="white" font-family="Arial">${text}</text></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

const FILES: UIFile[] = [
  { key: "a", id: "11111111-1111-4111-8111-111111111111", name: "logo-front.png", size: 1, kind: "png", phase: "valid", progress: 100, warnings: [], thumb: swatch("#e11d48", 1200, 900, "LOGO"), widthPx: 1200, heightPx: 900, widthIn: 4, heightIn: 3, dpi: 300 },
  { key: "b", id: "22222222-2222-4222-8222-222222222222", name: "back-print.pdf", size: 1, kind: "pdf", phase: "valid", progress: 100, warnings: [], thumb: swatch("#2563eb", 1000, 1200, "BACK"), widthIn: 10, heightIn: 12 },
  { key: "c", id: "33333333-3333-4333-8333-333333333333", name: "pocket.png", size: 1, kind: "png", phase: "valid", progress: 100, warnings: [], thumb: swatch("#16a34a", 300, 300, "P"), widthPx: 300, heightPx: 300, widthIn: 1, heightIn: 1, dpi: 300 },
];

export function BuilderPreview() {
  const [sheet, setSheet] = useState("22x24");
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [items, setItems] = useState<WeGangItem[]>(FILES.map((f) => ({ file_id: f.id!, quantity: 5, width_in: f.widthIn! })));
  const [ok, setOk] = useState(false);
  const [pref, setPref] = useState<string | null>(null);
  const est = useMemo(
    () => estimateOrder({ gang_mode: "we_gang", sheet_size: pref, material: "dtf_standard", quantity: 1, items, files: FILES.map((f) => ({ id: f.id!, width_px: f.widthPx ?? null, height_px: f.heightPx ?? null, width_in: f.widthIn ?? null, height_in: f.heightIn ?? null })) }),
    [items, pref],
  );
  const up = useUploads({ orderId: "00000000-0000-4000-8000-000000000000", initial: [], supabaseUrl: "", anonKey: "" });
  return (
    <div className="space-y-8">
      <section className="card" data-testid="upload">
        <h2 className="mb-3 text-lg font-bold">Upload checks (dev preview — uploads fail without a session)</h2>
        <UploadZone files={up.files} onAdd={up.add} onRemove={up.remove} onRetry={up.retry} />
      </section>
      <section className="card" data-testid="builder">
        <h2 className="mb-3 text-lg font-bold">Path A — builder (dev preview)</h2>
        <GangBuilder files={FILES} sheetSize={sheet} onSheetSize={setSheet} placements={placements} onChange={setPlacements} />
        <pre data-testid="placements" className="mt-3 max-h-40 overflow-auto text-xs">{JSON.stringify(placements)}</pre>
      </section>
      <section className="card">
        <h2 className="mb-3 text-lg font-bold">Path B — we gang it (dev preview)</h2>
        <WeGangPanel files={FILES} items={items} onItems={setItems} confirmed={ok} onConfirmed={setOk} sheetSize={pref} onSheetSize={setPref} sheetsNeeded={est.sheetIds} estimateError={est.error} />
      </section>
    </div>
  );
}
