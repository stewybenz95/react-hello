"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MATERIALS, formatCents, getSheet } from "@/lib/catalog";
import { estimateOrder } from "@/lib/estimate";
import { checkLayout } from "@/lib/layout";
import { AddressSchema, type Placement, type ShippingAddress, type WeGangItem } from "@/lib/order-schema";
import type { AddressRow, FileRow, OrderRow } from "@/lib/types";
import { GangBuilder } from "./GangBuilder";
import { ShippingFields } from "./ShippingFields";
import { UploadZone, useUploads } from "./UploadZone";
import { WeGangPanel, defaultItem } from "./WeGangPanel";

type Draft = {
  gang_mode: "builder" | "we_gang" | null;
  sheet_size: string | null;
  material: string;
  quantity: number;
  special_instructions: string;
  shipping: Partial<ShippingAddress>;
  placements: Placement[];
  items: WeGangItem[];
  we_gang_confirmed: boolean;
};
type SaveState = "saved" | "dirty" | "saving" | "error";

const backupKey = (id: string) => `sdtf-draft-${id}`;

export function OrderForm(props: {
  order: OrderRow;
  files: FileRow[];
  addresses: AddressRow[];
  profile: { full_name?: string; phone?: string; company?: string };
  resumed: boolean;
  supabaseUrl: string;
  anonKey: string;
}) {
  const { order } = props;
  const router = useRouter();
  const uploads = useUploads({ orderId: order.id, initial: props.files, supabaseUrl: props.supabaseUrl, anonKey: props.anonKey });
  const validFiles = useMemo(() => uploads.files.filter((f) => f.phase === "valid" && f.id), [uploads.files]);

  const [draft, setDraft] = useState<Draft>(() => {
    const def = props.addresses.find((a) => a.is_default) ?? props.addresses[0];
    const fromServer: Draft = {
      gang_mode: order.gang_mode,
      sheet_size: order.sheet_size,
      material: order.material ?? "dtf_standard",
      quantity: order.quantity ?? 1,
      special_instructions: order.special_instructions ?? "",
      shipping:
        order.shipping ??
        (def
          ? { name: def.name, company: def.company, line1: def.line1, line2: def.line2, city: def.city, state: def.state, postal_code: def.postal_code, country: def.country, phone: def.phone }
          : { name: props.profile.full_name ?? "", phone: props.profile.phone ?? "", company: props.profile.company ?? "", country: "US" }),
      placements: order.layout?.placements ?? [],
      items: order.items ?? [],
      we_gang_confirmed: order.we_gang_confirmed ?? false,
    };
    return fromServer;
  });
  const [saveAddress, setSaveAddress] = useState(!props.addresses.length);
  const [addressLabel, setAddressLabel] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<{ error: string; problems?: string[] } | null>(null);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  // If the last session closed before autosave reached the server, restore the local copy.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(backupKey(order.id));
      if (!raw) return;
      const b = JSON.parse(raw) as { at: number; draft: Draft };
      if (b.at > Date.parse(order.last_activity_at) + 1000) setDraft((d) => ({ ...d, ...b.draft }));
    } catch {}
  }, [order.id, order.last_activity_at]);

  // Keep we-gang items in step with the valid files.
  const items = useMemo(
    () => validFiles.map((f) => draft.items.find((i) => i.file_id === f.id) ?? defaultItem(f)),
    [validFiles, draft.items],
  );
  const validIds = useMemo(() => new Set(validFiles.map((f) => f.id!)), [validFiles]);
  const placements = useMemo(() => draft.placements.filter((p) => validIds.has(p.file_id)), [draft.placements, validIds]);

  const serverFilesShape = validFiles.map((f) => ({
    id: f.id!,
    width_px: f.widthPx ?? null,
    height_px: f.heightPx ?? null,
    width_in: f.widthIn ?? null,
    height_in: f.heightIn ?? null,
  }));
  const est = estimateOrder({
    gang_mode: draft.gang_mode,
    sheet_size: draft.gang_mode === "builder" ? draft.sheet_size ?? "22x24" : draft.sheet_size,
    material: draft.material,
    quantity: draft.quantity,
    items,
    files: serverFilesShape,
  });

  // ── Autosave ──────────────────────────────────────────────
  const payload = useMemo(
    () => ({
      gang_mode: draft.gang_mode,
      sheet_size: draft.gang_mode === "builder" ? draft.sheet_size ?? "22x24" : draft.sheet_size,
      material: draft.material,
      quantity: draft.quantity,
      special_instructions: draft.special_instructions || null,
      shipping: draft.shipping,
      layout: { placements },
      items,
      we_gang_confirmed: draft.we_gang_confirmed,
    }),
    [draft, placements, items],
  );
  const latest = useRef(payload);
  latest.current = payload;
  const first = useRef(true);
  const inflight = useRef<Promise<boolean> | null>(null);

  const save = useCallback(async (): Promise<boolean> => {
    if (inflight.current) await inflight.current;
    const p = latest.current;
    setSaveState("saving");
    inflight.current = fetch(`/api/orders/${order.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(p),
    })
      .then(async (r) => {
        if (r.status === 409) {
          router.replace(`/dashboard/orders/${order.id}`);
          return false;
        }
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "save failed");
        setSaveState(latest.current === p ? "saved" : "dirty");
        return true;
      })
      .catch(() => {
        setSaveState("error");
        return false;
      })
      .finally(() => (inflight.current = null));
    return inflight.current;
  }, [order.id, router]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSaveState("dirty");
    try {
      localStorage.setItem(backupKey(order.id), JSON.stringify({ at: Date.now(), draft }));
    } catch {}
    const t = setTimeout(save, 800);
    return () => clearTimeout(t);
  }, [payload, save, order.id, draft]);

  // Retry failed saves when the connection comes back.
  useEffect(() => {
    const on = () => saveState === "error" && save();
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [saveState, save]);

  // Warn before leaving mid-upload or with unsaved edits.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (uploads.busy || saveState !== "saved") e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [uploads.busy, saveState]);

  // ── Pre-submit checklist (server re-checks everything) ─────
  const sheet = getSheet(draft.sheet_size ?? "22x24");
  const layoutIssues = draft.gang_mode === "builder" && sheet ? checkLayout(placements, sheet.lengthIn) : [];
  const addr = AddressSchema.safeParse(draft.shipping);
  const checks: [boolean, string][] = [
    [validFiles.length > 0 && !uploads.busy, uploads.busy ? "Wait for uploads to finish" : "At least one good art file"],
    [!!draft.gang_mode, "Choose how your sheet gets built"],
    ...(draft.gang_mode === "builder"
      ? ([
          [placements.length > 0, "Place designs on the sheet"],
          [layoutIssues.length === 0, "No overlapping / off-sheet pieces"],
        ] as [boolean, string][])
      : draft.gang_mode === "we_gang"
        ? ([
            [draft.we_gang_confirmed, 'Tick "Simply DTF will gang this for me"'],
            [!est.error, est.error ?? "Sizes fit on a sheet"],
          ] as [boolean, string][])
        : []),
    [addr.success, addr.success ? "Shipping address" : `Shipping address: ${addr.error.issues[0]?.message}`],
  ];
  const ready = checks.every(([ok]) => ok);

  const submit = async () => {
    setSubmitting(true);
    setSubmitErr(null);
    const saved = await save();
    if (!saved) {
      setSubmitting(false);
      setSubmitErr({ error: "Couldn't save your latest changes. Check your connection and try again." });
      return;
    }
    const r = await fetch(`/api/orders/${order.id}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ save_address: saveAddress, address_label: addressLabel || undefined }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : { error: "Network error — your order was NOT submitted. Try again." };
    if (r?.ok && j.ok) {
      try {
        localStorage.removeItem(backupKey(order.id));
      } catch {}
      router.push(`/dashboard?submitted=${encodeURIComponent(j.order_number)}`);
      return;
    }
    setSubmitting(false);
    setSubmitErr({ error: j.error ?? "Something went wrong.", problems: j.problems });
  };

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">New order</h1>
        <SaveIndicator state={saveState} onRetry={save} />
      </div>
      {props.resumed && (
        <p className="alert-ok">
          Welcome back — we restored your unfinished order. <Link href="/order?new=1" className="underline">Start a fresh order instead</Link>
        </p>
      )}

      <Section n={1} title="Upload your artwork">
        <UploadZone files={uploads.files} onAdd={uploads.add} onRemove={uploads.remove} onRetry={uploads.retry} />
      </Section>

      <Section n={2} title="How should we build your gang sheet?">
        <div className="grid gap-3 sm:grid-cols-2">
          <PathCard
            active={draft.gang_mode === "builder"}
            onClick={() => setDraft((d) => ({ ...d, gang_mode: "builder", sheet_size: getSheet(d.sheet_size) ? d.sheet_size : "22x24" }))}
            title="I'll build it"
            desc="Drag your designs onto a 22″ sheet. Quantities and sheet size are calculated as you go."
          />
          <PathCard
            active={draft.gang_mode === "we_gang"}
            onClick={() => setDraft((d) => (d.gang_mode === "we_gang" ? d : { ...d, gang_mode: "we_gang", sheet_size: null }))}
            title="Simply DTF gangs it for me"
            desc="Just upload art and tell us quantities and sizes. We'll lay it out efficiently."
          />
        </div>
        {draft.gang_mode === "builder" && (
          <div className="mt-5">
            <GangBuilder
              files={validFiles}
              sheetSize={draft.sheet_size ?? "22x24"}
              onSheetSize={(s) => set("sheet_size", s)}
              placements={placements}
              onChange={(p) => set("placements", p)}
            />
          </div>
        )}
        {draft.gang_mode === "we_gang" && (
          <div className="mt-5">
            <WeGangPanel
              files={validFiles}
              items={items}
              onItems={(i) => set("items", i)}
              confirmed={draft.we_gang_confirmed}
              onConfirmed={(b) => set("we_gang_confirmed", b)}
              sheetSize={draft.sheet_size}
              onSheetSize={(s) => set("sheet_size", s)}
              sheetsNeeded={est.sheetIds}
              estimateError={est.error}
            />
          </div>
        )}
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
            <div className="grid gap-2 sm:grid-cols-2">              {MATERIALS.map((m) => (
                <label
                  key={m.id}
                  className={`flex cursor-pointer gap-2 rounded-md border p-3 text-sm ${draft.material === m.id ? "border-brand bg-rose-50" : "border-zinc-200 bg-white"}`}
                >
                  <input type="radio" name="material" checked={draft.material === m.id} onChange={() => set("material", m.id)} />
                  <span>
                    <b>{m.label}</b>
                    <span className="block text-xs text-zinc-500">{m.description}</span>
                  </span>
                </label>
              ))}
            </div>
            )}
          </div>
          <div>
            <label className="label" htmlFor="qty">
              {draft.gang_mode === "we_gang" ? "Number of sets" : "Copies of this sheet"}
            </label>
            <input
              id="qty"
              type="number"
              min={1}
              max={500}
              className="input"
              value={draft.quantity}
              onChange={(e) => set("quantity", Math.max(1, Math.min(500, Math.floor(Number(e.target.value) || 1))))}
            />
            <p className="mt-1 text-xs text-zinc-500">
              {draft.gang_mode === "we_gang" ? "Each set = every design at the quantities above." : "We print the whole sheet this many times."}
            </p>
          </div>
          <div>
            <span className="label">Size</span>
            <p className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm">
              {draft.gang_mode === "builder"
                ? sheet?.label
                : draft.gang_mode === "we_gang"
                  ? est.sheetIds.length
                    ? `${est.sheetIds.length} sheet(s): ${est.sheetIds.join(", ")}`
                    : "Calculated from your designs"
                  : "Choose a build option above"}
            </p>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="notes">Special instructions</label>
            <textarea
              id="notes"
              className="input min-h-24"
              maxLength={4000}
              placeholder="Anything we should know? e.g. mirror for dark garments, rush deadline, color matching…"
              value={draft.special_instructions}
              onChange={(e) => set("special_instructions", e.target.value)}
            />
          </div>
        </div>
      </Section>

      <Section n={4} title="Shipping address">
        <ShippingFields
          value={draft.shipping}
          onChange={(a) => set("shipping", a)}
          saved={props.addresses}
          save={saveAddress}
          onSave={setSaveAddress}
          label={addressLabel}
          onLabel={setAddressLabel}
        />
      </Section>

      <Section n={5} title="Review & submit">
        <div className="grid gap-4 md:grid-cols-2">
          <ul className="space-y-1 text-sm">
            {checks.map(([ok, label]) => (
              <li key={label} className={ok ? "text-emerald-700" : "text-zinc-500"}>{ok ? "✓" : "○"} {label}</li>
            ))}
          </ul>
          <div className="rounded-md bg-zinc-50 p-3 text-sm">
            <div className="mb-1 font-semibold">Estimate</div>
            {est.estimate.lines.length ? (
              <>
                {est.estimate.lines.map((l) => (
                  <div key={l.description} className="flex justify-between gap-2">
                    <span>{l.description} × {l.quantity}</span>
                    <span>{formatCents(l.totalCents)}</span>
                  </div>
                ))}
                <div className="mt-1 flex justify-between border-t border-zinc-200 pt-1 font-semibold">
                  <span>Estimated total</span>
                  <span>{formatCents(est.estimate.subtotalCents)}</span>
                </div>
              </>
            ) : (
              <p className="text-zinc-500">Complete the steps above to see a price.</p>
            )}
            <p className="mt-2 text-xs text-zinc-500">
              You won&apos;t be charged now. We&apos;ll email you a final invoice after reviewing your order.
            </p>
          </div>
        </div>
        {submitErr && (
          <div className="alert-error mt-4" role="alert">
            {submitErr.error}
            {submitErr.problems && (
              <ul className="ml-5 list-disc">
                {submitErr.problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
            )}
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button className="btn-primary px-6 py-3 text-base" disabled={!ready || submitting} onClick={submit}>
            {submitting ? "Submitting…" : "Submit order — no payment now"}
          </button>
          <span className="text-xs text-zinc-500">Your progress is saved automatically. You can close this page and come back.</span>
        </div>
      </Section>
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
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-lg border-2 p-4 text-left transition ${active ? "border-brand bg-rose-50" : "border-zinc-200 bg-white hover:border-zinc-300"}`}
    >
      <div className="font-bold">{title}</div>
      <div className="mt-1 text-sm text-zinc-600">{desc}</div>
    </button>
  );
}

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "error")
    return (
      <span className="text-sm text-red-700">
        Couldn&apos;t save — <button className="underline" onClick={onRetry}>retry</button> (a copy is kept on this device)
      </span>
    );
  return (
    <span className="text-sm text-zinc-500">{state === "saved" ? "✓ Draft saved" : state === "saving" ? "Saving…" : "Unsaved changes"}</span>
  );
}
