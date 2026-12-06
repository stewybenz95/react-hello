"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EDGE_MARGIN_IN,
  GRID_SNAP_IN,
  LABEL_BAND_IN,
  MIN_DPI_WARN,
  PIECE_GAP_IN,
  SHEET_SIZES,
  SHEET_WIDTH_IN,
  getSheet,
  smallestSheetFor,
} from "@/lib/catalog";
import { checkLayout, countByFile, overlaps, packPieces, usedLength, utilization, PackError } from "@/lib/layout";
import type { Placement } from "@/lib/order-schema";
import { aspect, type UIFile } from "./types";

const snap = (v: number) => Math.round(v / GRID_SNAP_IN) * GRID_SNAP_IN;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const newId = () => crypto.randomUUID().slice(0, 8);

function clampTo(p: Placement, lengthIn: number): Placement {
  return {
    ...p,
    x_in: r3(Math.min(Math.max(0, p.x_in), Math.max(0, SHEET_WIDTH_IN - p.width_in))),
    y_in: r3(Math.min(Math.max(LABEL_BAND_IN, p.y_in), Math.max(LABEL_BAND_IN, lengthIn - p.height_in))),
  };
}

/** First gap (scanning rows top→bottom) where a w×h piece fits without touching others. */
export function findFreeSpot(placements: Placement[], w: number, h: number, lengthIn: number) {
  const step = 0.5;
  for (let y = LABEL_BAND_IN + EDGE_MARGIN_IN; y + h <= lengthIn - EDGE_MARGIN_IN + 1e-6; y += step)
    for (let x = EDGE_MARGIN_IN; x + w <= SHEET_WIDTH_IN - EDGE_MARGIN_IN + 1e-6; x += step) {
      const r = { x_in: x - PIECE_GAP_IN / 2, y_in: y - PIECE_GAP_IN / 2, width_in: w + PIECE_GAP_IN, height_in: h + PIECE_GAP_IN };
      if (!placements.some((p) => overlaps(r, p))) return { x_in: x, y_in: y };
    }
  return null;
}

function defaultWidth(f: UIFile) {
  const natural = f.widthIn ?? 4;
  return Math.max(0.5, Math.min(snap(natural) || natural, SHEET_WIDTH_IN - 2 * EDGE_MARGIN_IN));
}

export function GangBuilder({
  files,
  sheetSize,
  onSheetSize,
  placements,
  onChange,
}: {
  files: UIFile[];
  sheetSize: string;
  onSheetSize: (id: string) => void;
  placements: Placement[];
  onChange: (p: Placement[]) => void;
}) {
  const sheet = getSheet(sheetSize) ?? SHEET_SIZES[0];
  const L = sheet.lengthIn;
  const byId = useMemo(() => new Map(files.filter((f) => f.id).map((f) => [f.id!, f])), [files]);
  const [selected, setSelected] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [copies, setCopies] = useState(1);

  // Responsive scale: pixels per inch.
  const box = useRef<HTMLDivElement>(null);
  const [ppi, setPpi] = useState(28);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setPpi(Math.max(10, e.contentRect.width / SHEET_WIDTH_IN)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const issues = useMemo(() => checkLayout(placements, L), [placements, L]);
  const bad = useMemo(() => new Set(issues.map((i) => i.placementId)), [issues]);
  const counts = useMemo(() => countByFile(placements), [placements]);
  const used = usedLength(placements);
  const fitSheet = smallestSheetFor(used + EDGE_MARGIN_IN);
  const sel = placements.find((p) => p.id === selected) ?? null;

  const addPiece = useCallback(
    (fileId: string, at?: { x_in: number; y_in: number }, n = 1) => {
      const f = byId.get(fileId);
      if (!f) return;
      const w = defaultWidth(f);
      const h = r3(w * aspect(f));
      let next = [...placements];
      let placed = 0;
      for (let i = 0; i < n; i++) {
        const spot = i === 0 && at ? at : findFreeSpot(next, w, h, L);
        if (!spot) break;
        next = [...next, clampTo({ id: newId(), file_id: fileId, x_in: snap(spot.x_in), y_in: snap(spot.y_in), width_in: w, height_in: h, rotation: 0 }, L)];
        placed++;
      }
      setMsg(placed < n ? `Only ${placed} of ${n} fit — pick a longer sheet or make pieces smaller.` : null);
      if (placed) onChange(next);
    },
    [byId, placements, L, onChange],
  );

  const update = (id: string, fn: (p: Placement) => Placement) => onChange(placements.map((p) => (p.id === id ? clampTo(fn(p), L) : p)));
  const remove = (id: string) => {
    onChange(placements.filter((p) => p.id !== id));
    setSelected(null);
  };
  const duplicate = (p: Placement, n: number) => {
    let next = [...placements];
    let placed = 0;
    for (let i = 0; i < n; i++) {
      const spot = findFreeSpot(next, p.width_in, p.height_in, L);
      if (!spot) break;
      next = [...next, { ...p, id: newId(), ...spot }];
      placed++;
    }
    setMsg(placed < n ? `Only ${placed} of ${n} copies fit on this sheet.` : null);
    onChange(next);
  };

  const autoArrange = () => {
    try {
      const pieces = placements.map((p) => ({
        file_id: p.file_id,
        width_in: p.rotation === 90 ? p.height_in : p.width_in,
        height_in: p.rotation === 90 ? p.width_in : p.height_in,
        quantity: 1,
      }));
      const packed = packPieces(pieces, { maxLengthIn: L });
      if (packed.length > 1) {
        const total = packPieces(pieces);
        setMsg(`These pieces don't fit on ${sheet.label}. Try ${getSheet(total[0].sheetId)?.label ?? "a longer sheet"}.`);
        return;
      }
      onChange(packed[0]?.placements.map((p) => ({ ...p, id: newId() })) ?? []);
      setMsg("Arranged to minimise film.");
    } catch (e) {
      setMsg(e instanceof PackError ? e.message : "Couldn't auto-arrange.");
    }
  };

  // Drag a placed piece.
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent, p: Placement) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { id: p.id, sx: e.clientX, sy: e.clientY, ox: p.x_in, oy: p.y_in };
    setSelected(p.id);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const x = snap(d.ox + (e.clientX - d.sx) / ppi);
    const y = snap(d.oy + (e.clientY - d.sy) / ppi);
    update(d.id, (p) => ({ ...p, x_in: x, y_in: y }));
  };
  const onPointerUp = () => (drag.current = null);

  // Keyboard nudging for the selected piece.
  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d) {
        e.preventDefault();
        update(sel.id, (p) => ({ ...p, x_in: p.x_in + d[0] * GRID_SNAP_IN, y_in: p.y_in + d[1] * GRID_SNAP_IN }));
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        remove(sel.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const effDpi = (p: Placement) => {
    const f = byId.get(p.file_id);
    if (!f?.widthPx) return null;
    const printedW = p.rotation === 90 ? p.height_in : p.width_in;
    return Math.round(f.widthPx / printedW);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="sheet">Sheet size</label>
            <select id="sheet" className="input" value={sheet.id} onChange={(e) => onSheetSize(e.target.value)}>
              {SHEET_SIZES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </div>
          <button type="button" className="btn-secondary" onClick={autoArrange} disabled={!placements.length}>Auto-arrange</button>
          <button type="button" className="btn-ghost" onClick={() => { onChange([]); setSelected(null); }} disabled={!placements.length}>
            Clear sheet
          </button>
        </div>
        {msg && <p className="alert-warn">{msg}</p>}

        <div ref={box} className="max-h-[75vh] overflow-y-auto rounded-lg border border-zinc-300 bg-zinc-100">
          <div
            className="checker relative touch-none select-none"
            style={{
              height: L * ppi,
              backgroundImage: `linear-gradient(to right, rgba(0,0,0,.07) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,.07) 1px, transparent 1px)`,
              backgroundSize: `${ppi}px ${ppi}px`,
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerDown={() => setSelected(null)}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("text/sdtf-file")) e.preventDefault();
            }}
            onDrop={(e) => {
              const id = e.dataTransfer.getData("text/sdtf-file");
              if (!id) return;
              e.preventDefault();
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              addPiece(id, { x_in: (e.clientX - rect.left) / ppi, y_in: (e.clientY - rect.top) / ppi });
            }}
          >
            <div
              className="absolute inset-x-0 top-0 flex items-center justify-center border-b border-dashed border-zinc-400 bg-zinc-200/80 text-[10px] font-semibold uppercase tracking-wide text-zinc-500"
              style={{ height: LABEL_BAND_IN * ppi }}
            >
              Shipping label strip (reserved)
            </div>
            {Array.from({ length: Math.floor(L / 6) }, (_, i) => (i + 1) * 6).map((inch) => (
              <div key={inch} className="pointer-events-none absolute left-1 text-[10px] text-zinc-500" style={{ top: inch * ppi - 12 }}>
                {inch}&quot;
              </div>
            ))}
            {placements.map((p) => {
              const f = byId.get(p.file_id);
              const isSel = p.id === selected;
              return (
                <div
                  key={p.id}
                  onPointerDown={(e) => onPointerDown(e, p)}
                  className={`absolute cursor-move overflow-hidden ${
                    bad.has(p.id) ? "outline-2 outline-red-500" : isSel ? "outline-2 outline-brand" : "outline-1 outline-sky-400/60"
                  } outline`}
                  style={{ left: p.x_in * ppi, top: p.y_in * ppi, width: p.width_in * ppi, height: p.height_in * ppi }}
                  title={f?.name}
                >
                  {f?.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={f.thumb}
                      alt=""
                      draggable={false}
                      className="pointer-events-none absolute left-1/2 top-1/2 max-w-none object-fill"
                      style={{
                        width: (p.rotation === 90 ? p.height_in : p.width_in) * ppi,
                        height: (p.rotation === 90 ? p.width_in : p.height_in) * ppi,
                        transform: `translate(-50%,-50%) rotate(${p.rotation === 90 ? -90 : 0}deg)`,
                      }}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center bg-sky-100 text-[10px]">{f?.name ?? "missing file"}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <p className="text-xs text-zinc-500">
          Drag designs from the right onto the sheet. Drag to move · arrow keys nudge ¼&quot; · Delete removes. Grid = 1&quot;.
        </p>
      </div>

      <aside className="space-y-4">
        <div className="card p-4">
          <h3 className="mb-2 text-sm font-semibold">Your designs</h3>
          {files.length === 0 && <p className="text-xs text-zinc-500">Upload art above to start building.</p>}
          <ul className="space-y-2">
            {files.map((f) => (
              <li
                key={f.key}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/sdtf-file", f.id!)}
                className="flex cursor-grab items-center gap-2 rounded border border-zinc-200 p-2 text-xs hover:border-brand"
              >
                <div className="checker flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {f.thumb && <img src={f.thumb} alt="" className="max-h-full max-w-full" draggable={false} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{f.name}</div>
                  <div className="text-zinc-500">On sheet: {counts.get(f.id!) ?? 0}</div>
                </div>
                <button type="button" className="btn-secondary btn-sm" onClick={() => addPiece(f.id!)}>Add</button>
              </li>
            ))}
          </ul>
        </div>

        {sel && (
          <div className="card space-y-2 p-4 text-sm">
            <h3 className="font-semibold">Selected piece</h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label text-xs">Width (in)</label>
                <input
                  type="number"
                  className="input"
                  min={0.5}
                  max={SHEET_WIDTH_IN}
                  step={0.25}
                  value={sel.width_in}
                  onChange={(e) => {
                    const w = Number(e.target.value);
                    if (!(w > 0)) return;
                    update(sel.id, (p) => ({ ...p, width_in: r3(w), height_in: r3((w * p.height_in) / p.width_in) }));
                  }}
                />
              </div>
              <div>
                <label className="label text-xs">Height (in)</label>
                <input className="input bg-zinc-50" readOnly value={sel.height_in} />
              </div>
            </div>
            {(() => {
              const d = effDpi(sel);
              return d && d < MIN_DPI_WARN ? (
                <p className="alert-warn text-xs">At this size the art is only ~{d} DPI and may print blurry. Make it smaller or upload higher-res art.</p>
              ) : null;
            })()}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => update(sel.id, (p) => ({ ...p, rotation: p.rotation === 90 ? 0 : 90, width_in: p.height_in, height_in: p.width_in }))}
              >
                Rotate 90°
              </button>
              <button type="button" className="btn-ghost btn-sm text-red-700" onClick={() => remove(sel.id)}>Delete</button>
            </div>
            <div className="flex items-end gap-2">
              <div>
                <label className="label text-xs">Add copies</label>
                <input type="number" className="input w-20" min={1} max={200} value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} />
              </div>
              <button type="button" className="btn-secondary btn-sm mb-1" onClick={() => duplicate(sel, copies)}>Duplicate</button>
            </div>
          </div>
        )}

        <div className="card space-y-1 p-4 text-sm">
          <h3 className="mb-1 font-semibold">Sheet summary</h3>
          <p>Total pieces: <b>{placements.length}</b></p>
          {[...counts].map(([id, n]) => (
            <p key={id} className="truncate text-xs text-zinc-600">{byId.get(id)?.name ?? "?"}: <b>{n}</b></p>
          ))}
          <p>Film used: <b>{placements.length ? `${used.toFixed(1)}"` : "—"}</b> of {L}&quot;</p>
          <p>Coverage: <b>{Math.round(utilization(placements, L) * 100)}%</b></p>
          {fitSheet && placements.length > 0 && fitSheet.lengthIn < L && !issues.length && (
            <p className="alert-ok mt-2 text-xs">
              Your layout fits on a smaller sheet.{" "}
              <button type="button" className="font-semibold underline" onClick={() => onSheetSize(fitSheet.id)}>
                Switch to {fitSheet.label}
              </button>
            </p>
          )}
          {issues.length > 0 && (
            <p className="alert-error mt-2 text-xs">{[...new Set(issues.map((i) => i.message))].join(" · ")} — fix the red pieces before submitting.</p>
          )}
        </div>
      </aside>
    </div>
  );
}
