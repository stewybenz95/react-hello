/**
 * Browser-only test version of the Simply DTF order flow.
 * Uses the real builder, upload checks, email contract, gang-sheet renderer
 * and invoice template. The server parts (Supabase, Resend) are simulated:
 * nothing is uploaded, emailed or charged.
 * Build: npm run demo  →  demo/dist/
 */
import { Buffer } from "buffer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { GangBuilder } from "@/components/order/GangBuilder";
import { WeGangPanel, defaultItem } from "@/components/order/WeGangPanel";
import { ShippingFields } from "@/components/order/ShippingFields";
import { UploadZone } from "@/components/order/UploadZone";
import type { UIFile } from "@/components/order/types";
import { MATERIALS, formatCents, getMaterial, getSheet, LABEL_BAND_IN, MIN_FILE_BYTES } from "@/lib/catalog";
import { checkFileLocally, loadPdfJs, setPdfWorkerSrc } from "@/lib/client-files";
import { parsePng } from "@/lib/artwork";
import { estimateOrder } from "@/lib/estimate";
import { checkLayout, packPieces } from "@/lib/layout";
import { AddressSchema, OrderEmailSchema, type OrderEmail, type Placement, type ShippingAddress, type WeGangItem } from "@/lib/order-schema";
import { renderOrderEmail } from "@/lib/order-email";
import { planSheets, invoiceFor } from "@/lib/bot/plan";
import { renderGangSheets } from "@/lib/bot/gangsheet";
import { renderInvoiceEmail } from "@/lib/bot/invoice";
import type { Mail } from "@/lib/email/html";

(globalThis as unknown as { Buffer: typeof Buffer }).Buffer ??= Buffer;
setPdfWorkerSrc(new URL("pdf.worker.min.mjs", document.baseURI).href);

const SITE = "https://orders.yourdomain.com";
const INBOX = "orders@yourdomain.com";
const CUSTOMER = { id: crypto.randomUUID(), email: "jane@example.com", name: "Jane Rivera" };

// ── sample artwork drawn on a canvas, then fed through the real checks ──
async function sampleFile(name: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): Promise<File> {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), "image/png"));
  return new File([blob], name, { type: "image/png" });
}
function samples() {
  return Promise.all([
    sampleFile("shop-logo.png", 1200, 900, (c) => {
      c.fillStyle = "#e11d48";
      c.beginPath();
      c.roundRect(40, 40, 1120, 820, 120);
      c.fill();
      c.fillStyle = "#fff";
      c.font = "bold 230px Arial";
      c.textAlign = "center";
      c.fillText("SIMPLY", 600, 420);
      c.fillText("DTF", 600, 680);
    }),
    sampleFile("back-print.png", 3000, 3600, (c) => {
      c.fillStyle = "#1d4ed8";
      c.beginPath();
      c.arc(1500, 1500, 1350, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#facc15";
      c.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i * 4 * Math.PI) / 5 - Math.PI / 2;
        c[i ? "lineTo" : "moveTo"](1500 + 900 * Math.cos(a), 1500 + 900 * Math.sin(a));
      }
      c.fill();
      c.fillStyle = "#111";
      c.font = "bold 360px Arial";
      c.textAlign = "center";
      c.fillText("TEAM 2026", 1500, 3450);
    }),
    sampleFile("pocket-icon.png", 450, 450, (c) => {
      c.fillStyle = "#16a34a";
      c.beginPath();
      c.arc(225, 225, 210, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#fff";
      c.font = "bold 200px Arial";
      c.textAlign = "center";
      c.fillText("S", 225, 295);
    }),
  ]);
}

// ── simulated upload pipeline (real checks, fake storage) ──
function useDemoUploads(bytes: React.MutableRefObject<Map<string, Uint8Array>>) {
  const [files, setFiles] = useState<UIFile[]>([]);
  const patch = useCallback((key: string, p: Partial<UIFile>) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, ...p } : f))), []);

  const run = useCallback(
    async (key: string, file: File) => {
      patch(key, { phase: "checking", error: undefined });
      const local = await checkFileLocally(file);
      if (!local.ok) return patch(key, { phase: "rejected", error: local.reason });
      patch(key, { kind: local.kind, thumb: local.thumb, phase: "uploading", progress: 0 });
      for (let p = 20; p <= 100; p += 20) {
        await new Promise((r) => setTimeout(r, 70));
        patch(key, { progress: p });
      }
      patch(key, { phase: "inspecting" });
      const buf = new Uint8Array(await file.arrayBuffer());
      const warnings: string[] = [];
      let info: Partial<UIFile> = {};
      try {
        if (local.kind === "png") {
          const m = parsePng(buf); // verifies every chunk checksum, like the server does
          const dpi = m.dpi && m.dpi >= 30 ? m.dpi : null;
          if (!dpi) warnings.push(`No DPI in file — sized at 300 DPI (${(m.width / 300).toFixed(2)}" wide).`);
          else if (dpi < 150) warnings.push(`Low resolution (${dpi} DPI) — may print blurry.`);
          if (m.colorType !== 6 && m.colorType !== 4) warnings.push("No transparency channel — the background will print as a solid block.");
          info = { widthPx: m.width, heightPx: m.height, dpi, widthIn: +(m.width / (dpi ?? 300)).toFixed(2), heightIn: +(m.height / (dpi ?? 300)).toFixed(2) };
        } else {
          info = { widthIn: +(local.widthIn ?? 4).toFixed(2), heightIn: +(local.heightIn ?? 4).toFixed(2) };
        }
      } catch (e) {
        return patch(key, { phase: "rejected", error: `This PNG is damaged and can't be printed: ${(e as Error).message}.` });
      }
      const id = crypto.randomUUID();
      bytes.current.set(id, buf);
      patch(key, { ...info, id, phase: "valid", warnings, file: undefined });
    },
    [patch, bytes],
  );

  const add = useCallback(
    (list: FileList | File[]) => {
      const fresh = Array.from(list).map<UIFile>((file) => ({ key: crypto.randomUUID(), name: file.name, size: file.size, phase: "checking", progress: 0, warnings: [], file }));
      setFiles((fs) => [...fs, ...fresh]);
      return Promise.all(fresh.map((f) => run(f.key, f.file!)));
    },
    [run],
  );
  const remove = useCallback((key: string) => setFiles((fs) => fs.filter((f) => f.key !== key)), []);
  const retry = useCallback((key: string) => {
    const f = files.find((x) => x.key === key);
    if (f?.file) void run(key, f.file);
  }, [files, run]);
  return { files, add, remove, retry, busy: files.some((f) => ["checking", "uploading", "inspecting"].includes(f.phase)) };
}

type Result = { payload: OrderEmail; orderMail: Mail; pdf: Uint8Array; sheets: number; invoiceMail: Mail; invoiceTotal: number };

function App() {
  const bytes = useRef(new Map<string, Uint8Array>());
  const up = useDemoUploads(bytes);
  const valid = useMemo(() => up.files.filter((f) => f.phase === "valid" && f.id), [up.files]);

  const [mode, setMode] = useState<"builder" | "we_gang">("builder");
  const [sheetSize, setSheetSize] = useState<string | null>("22x24");
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [itemsState, setItems] = useState<WeGangItem[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [material, setMaterial] = useState("dtf_standard");
  const [quantity, setQuantity] = useState(2);
  const [notes, setNotes] = useState("Hot peel please. Need these by Friday.");
  const [shipping, setShipping] = useState<Partial<ShippingAddress>>({
    name: "Jane Rivera", company: "Rivera Tees", line1: "123 Main St", line2: "Suite 4", city: "Austin", state: "TX", postal_code: "78701", country: "US", phone: "512-555-0142",
  });
  const [saveAddr, setSaveAddr] = useState(true);
  const [label, setLabel] = useState("Shop");
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Load sample art and open with a half-built sheet.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    samples().then((fs) => up.add(fs));
  }, [up]);
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || valid.length < 3) return;
    placed.current = true;
    const [logo, back, pocket] = valid;
    const piece = (f: UIFile, w: number, q: number) => ({ file_id: f.id!, width_in: w, height_in: +(w * (f.heightPx! / f.widthPx!)).toFixed(3), quantity: q });
    const [s] = packPieces([piece(back, 10, 1), piece(logo, 4, 4), piece(pocket, 1.5, 6)], { maxLengthIn: 24 });
    setPlacements(s.placements.map((p) => ({ ...p, id: crypto.randomUUID().slice(0, 8) })));
  }, [valid]);

  const items = useMemo(() => valid.map((f) => itemsState.find((i) => i.file_id === f.id) ?? defaultItem(f)), [valid, itemsState]);
  const live = useMemo(() => placements.filter((p) => valid.some((f) => f.id === p.file_id)), [placements, valid]);
  const filesShape = valid.map((f) => ({ id: f.id!, width_px: f.widthPx ?? null, height_px: f.heightPx ?? null, width_in: f.widthIn ?? null, height_in: f.heightIn ?? null }));
  const est = estimateOrder({ gang_mode: mode, sheet_size: sheetSize, material, quantity, items, files: filesShape });

  const sheet = getSheet(sheetSize ?? "22x24");
  const issues = mode === "builder" && sheet ? checkLayout(live, sheet.lengthIn) : [];
  const addr = AddressSchema.safeParse(shipping);
  const checks: [boolean, string][] = [
    [valid.length > 0 && !up.busy, up.busy ? "Wait for uploads to finish" : "At least one good art file"],
    ...(mode === "builder"
      ? ([[live.length > 0, "Place designs on the sheet"], [issues.length === 0, "No overlapping / off-sheet pieces"]] as [boolean, string][])
      : ([[confirmed, 'Tick "Simply DTF will gang this for me"'], [!est.error, est.error ?? "Sizes fit on a sheet"]] as [boolean, string][])),
    [addr.success, addr.success ? "Shipping address" : `Shipping address: ${addr.error.issues[0]?.message}`],
  ];
  const ready = checks.every(([ok]) => ok);

  const submit = async () => {
    setErr(null);
    try {
      setWorking("Locking order and building the email…");
      const used = new Set(mode === "builder" ? live.map((p) => p.file_id) : items.map((i) => i.file_id));
      const d = new Date();
      const yymmdd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
      const mat = getMaterial(material)!;
      const payload = OrderEmailSchema.parse({
        schema: "sdtf-order/v1",
        order_number: `SDTF-${yymmdd}-0${1000 + Math.floor(Math.random() * 9000)}`,
        order_id: crypto.randomUUID(),
        submitted_at: d.toISOString(),
        customer: { ...CUSTOMER, phone: shipping.phone ?? null, company: shipping.company ?? null },
        shipping: addr.data,
        order: {
          gang_mode: mode,
          sheet: sheet && (mode === "builder" || sheetSize) ? { id: sheet.id, width_in: sheet.widthIn, length_in: sheet.lengthIn } : null,
          material: { id: mat.id, label: mat.label },
          quantity,
          special_instructions: notes.trim() || null,
          we_gang_confirmed: mode === "we_gang",
          label_band_in: LABEL_BAND_IN,
        },
        files: valid.filter((f) => used.has(f.id!)).map((f) => ({
          id: f.id!, file_name: f.name, kind: f.kind!, mime_type: f.kind === "png" ? "image/png" : "application/pdf", size_bytes: f.size,
          width_px: f.widthPx ?? null, height_px: f.heightPx ?? null, dpi: f.dpi ?? null, width_in: f.widthIn ?? null, height_in: f.heightIn ?? null,
          page_count: f.kind === "pdf" ? 1 : null, url: `${SITE}/api/files/${f.id}/download?sig=demo`,
        })),
        layout: mode === "builder" ? { placements: live } : null,
        items: mode === "we_gang" ? items : null,
        estimate: est.estimate,
        links: { admin_order_url: `${SITE}/admin/orders/demo` },
      });
      const orderMail = renderOrderEmail(payload, INBOX);
      setWorking("Bot: reading the email and laying out the gang sheet…");
      await new Promise((r) => setTimeout(r, 50));
      const sheets = planSheets(payload);
      const pdf = await renderGangSheets(payload, sheets, bytes.current);
      const inv = invoiceFor(payload, sheets);
      const invoiceMail = renderInvoiceEmail(payload, inv, "Pay by Zelle or card at pickup. Reference your order number.", SITE);
      setResult({ payload, orderMail, pdf, sheets: sheets.length, invoiceMail, invoiceTotal: inv.subtotalCents });
      window.scrollTo({ top: 0 });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setWorking(null);
    }
  };

  return (
    <div>
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <span className="text-lg font-black tracking-tight">Simply <span className="text-brand">DTF</span></span>
          <span className="text-sm text-zinc-500">Signed in as {CUSTOMER.email} (demo account)</span>
        </div>
      </header>
      <div className="border-b border-amber-200 bg-amber-50">
        <p className="mx-auto max-w-6xl px-4 py-2 text-sm text-amber-900">
          <b>Test version.</b> Everything runs in your browser — nothing is uploaded, emailed or charged. Sample art is pre-loaded; drop in your own PNG or PDF too.
        </p>
      </div>
      <main className="mx-auto max-w-6xl px-4 py-8">
        {result ? (
          <Results r={result} onBack={() => setResult(null)} />
        ) : (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold">New order</h1>
            <Section n={1} title="Upload your artwork">
              <UploadZone files={up.files} onAdd={(l) => void up.add(l)} onRemove={up.remove} onRetry={up.retry} />
              <p className="mt-2 text-xs text-zinc-500">Try a bad file: a JPG renamed to .png, an empty file, or a half-downloaded PNG — each gets a clear message.</p>
            </Section>
            <Section n={2} title="How should we build your gang sheet?">
              <div className="grid gap-3 sm:grid-cols-2">
                <PathCard active={mode === "builder"} onClick={() => { setMode("builder"); setSheetSize(getSheet(sheetSize) ? sheetSize : "22x24"); }} title="I'll build it" desc="Drag your designs onto a 22″ sheet. Quantities and sheet size are calculated as you go." />
                <PathCard active={mode === "we_gang"} onClick={() => { if (mode !== "we_gang") { setMode("we_gang"); setSheetSize(null); } }} title="Simply DTF gangs it for me" desc="Just upload art and tell us quantities and sizes. We'll lay it out efficiently." />
              </div>
              <div className="mt-5">
                {mode === "builder" ? (
                  <GangBuilder files={valid} sheetSize={sheetSize ?? "22x24"} onSheetSize={setSheetSize} placements={live} onChange={setPlacements} />
                ) : (
                  <WeGangPanel files={valid} items={items} onItems={setItems} confirmed={confirmed} onConfirmed={setConfirmed} sheetSize={sheetSize} onSheetSize={setSheetSize} sheetsNeeded={est.sheetIds} estimateError={est.error} />
                )}
              </div>
            </Section>
            <Section n={3} title="Order details">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <span className="label">Material</span>
                  {MATERIALS.length === 1 ? (
              <p className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm">
                <b>{MATERIALS[0].label}</b> <span className="text-zinc-500">· {MATERIALS[0].description}</span>
              </p>
            ) : (
            <div className="grid gap-2 sm:grid-cols-2">                    {MATERIALS.map((m) => (
                      <label key={m.id} className={`flex cursor-pointer gap-2 rounded-md border p-3 text-sm ${material === m.id ? "border-brand bg-rose-50" : "border-zinc-200 bg-white"}`}>
                        <input type="radio" name="material" checked={material === m.id} onChange={() => setMaterial(m.id)} />
                        <span><b>{m.label}</b><span className="block text-xs text-zinc-500">{m.description}</span></span>
                      </label>
                    ))}
                  </div>
            )}
                </div>
                <div>
                  <label className="label" htmlFor="qty">{mode === "we_gang" ? "Number of sets" : "Copies of this sheet"}</label>
                  <input id="qty" type="number" min={1} max={500} className="input" value={quantity} onChange={(e) => setQuantity(Math.max(1, Math.min(500, Math.floor(Number(e.target.value) || 1))))} />
                </div>
                <div>
                  <span className="label">Size</span>
                  <p className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm">
                    {mode === "builder" ? sheet?.label : est.sheetIds.length ? `${est.sheetIds.length} sheet(s): ${est.sheetIds.join(", ")}` : "Calculated from your designs"}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="notes">Special instructions</label>
                  <textarea id="notes" className="input min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
              </div>
            </Section>
            <Section n={4} title="Shipping address">
              <ShippingFields value={shipping} onChange={setShipping} saved={[]} save={saveAddr} onSave={setSaveAddr} label={label} onLabel={setLabel} />
            </Section>
            <Section n={5} title="Review & submit">
              <div className="grid gap-4 md:grid-cols-2">
                <ul className="space-y-1 text-sm">
                  {checks.map(([ok, l]) => <li key={l} className={ok ? "text-emerald-700" : "text-zinc-500"}>{ok ? "✓" : "○"} {l}</li>)}
                </ul>
                <div className="rounded-md bg-zinc-50 p-3 text-sm">
                  <div className="mb-1 font-semibold">Estimate</div>
                  {est.estimate.lines.map((l) => (
                    <div key={l.description} className="flex justify-between gap-2"><span>{l.description} × {l.quantity}</span><span>{formatCents(l.totalCents)}</span></div>
                  ))}
                  <div className="mt-1 flex justify-between border-t border-zinc-200 pt-1 font-semibold"><span>Estimated total</span><span>{formatCents(est.estimate.subtotalCents)}</span></div>
                  <p className="mt-2 text-xs text-zinc-500">Sample prices. You won&apos;t be charged now — we email a final invoice.</p>
                </div>
              </div>
              {err && <p className="alert-error mt-4">{err}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button className="btn-primary px-6 py-3 text-base" disabled={!ready || !!working} onClick={submit}>{working ?? "Submit order — no payment now"}</button>
              </div>
            </Section>
          </div>
        )}
      </main>
    </div>
  );
}

function Results({ r, onBack }: { r: Result; onBack: () => void }) {
  const [tab, setTab] = useState<"email" | "sheet" | "invoice">("sheet");
  const tabs: [typeof tab, string][] = [["sheet", `Gang sheet (${r.sheets} page${r.sheets > 1 ? "s" : ""})`], ["email", "Order email to Simply DTF"], ["invoice", "Invoice to customer"]];
  return (
    <div className="space-y-5">
      <p className="alert-ok">
        Order <b className="font-mono">{r.payload.order_number}</b> received! Nothing was charged. Below is everything the system produced — in the real app these are emailed automatically.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {tabs.map(([k, l]) => (
            <button key={k} className={`btn-sm rounded-full ${tab === k ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        <button className="btn-secondary" onClick={onBack}>← Back to the order form</button>
      </div>
      {tab === "sheet" && <SheetPreview pdf={r.pdf} />}
      {tab === "email" && (
        <div className="card space-y-3 text-sm">
          <div><b>To:</b> {String(r.orderMail.to)} &nbsp; <b>Reply-to:</b> {r.orderMail.replyTo}</div>
          <div><b>Subject:</b> {r.orderMail.subject}</div>
          <div><b>Attachment:</b> {r.orderMail.attachments?.map((a) => `${a.filename} (${a.content.length.toLocaleString()} bytes)`).join(", ")}</div>
          <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded bg-zinc-50 p-3 text-xs">{r.orderMail.text}</pre>
        </div>
      )}
      {tab === "invoice" && (
        <div className="card text-sm">
          <div className="mb-3"><b>To:</b> {String(r.invoiceMail.to)} &nbsp; <b>Subject:</b> {r.invoiceMail.subject} &nbsp; <b>Total:</b> {formatCents(r.invoiceTotal)}</div>
          <div className="mail overflow-x-auto rounded border border-zinc-200" dangerouslySetInnerHTML={{ __html: r.invoiceMail.html }} />
        </div>
      )}
    </div>
  );
}

function SheetPreview({ pdf }: { pdf: Uint8Array }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState("Rendering…");
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pdfjs = await loadPdfJs();
        const doc = await pdfjs.getDocument({ data: pdf.slice() }).promise;
        const el = box.current!;
        el.innerHTML = "";
        for (let i = 1; i <= doc.numPages && !cancelled; i++) {
          const page = await doc.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const scale = Math.min(2, ((el.clientWidth || 700) * (window.devicePixelRatio || 1)) / base.width);
          const vp = page.getViewport({ scale });
          const cv = document.createElement("canvas");
          cv.width = vp.width;
          cv.height = vp.height;
          cv.className = "w-full h-auto border border-zinc-300 bg-white shadow-sm";
          await page.render({ canvas: cv, viewport: vp }).promise;
          el.appendChild(cv);
        }
        if (!cancelled) setState("");
      } catch (e) {
        setState(`Couldn't render preview: ${(e as Error).message}`);
      }
    })();
    return () => { cancelled = true; };
  }, [pdf]);
  return (
    <div className="card space-y-3">
      <p className="text-sm text-zinc-600">
        Print-ready PDF, 22&quot; wide. The strip across the top carries the ship-to address, order number, sheet count, print quantity and material. In the real app this is emailed to you.
      </p>
      {state && <p className="text-sm text-zinc-500">{state}</p>}
      <div ref={box} className="checker mx-auto max-w-3xl space-y-4 p-3" />
    </div>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="card">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand text-sm text-white">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
function PathCard({ active, onClick, title, desc }: { active: boolean; onClick: () => void; title: string; desc: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={`rounded-lg border-2 p-4 text-left transition ${active ? "border-brand bg-rose-50" : "border-zinc-200 bg-white hover:border-zinc-300"}`}>
      <div className="font-bold">{title}</div>
      <div className="mt-1 text-sm text-zinc-600">{desc}</div>
    </button>
  );
}

void MIN_FILE_BYTES;
createRoot(document.getElementById("root")!).render(<App />);
