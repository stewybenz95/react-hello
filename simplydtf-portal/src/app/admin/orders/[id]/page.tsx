import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { BotBadge, StatusBadge } from "@/components/StatusBadge";
import { formatCents, getMaterial, getSheet } from "@/lib/catalog";
import { countByFile } from "@/lib/layout";
import type { EventRow, FileRow, OrderRow } from "@/lib/types";
import { AdminActions } from "./AdminActions";

export const dynamic = "force-dynamic";

export default async function AdminOrder({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const db = adminClient();
  const { data } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const o = data as OrderRow;
  const [{ data: files }, { data: events }, { data: profile }] = await Promise.all([
    db.from("order_files").select("*").eq("order_id", id).order("created_at"),
    db.from("order_events").select("*").eq("order_id", id).order("created_at", { ascending: false }),
    db.from("profiles").select("email,full_name,phone,company").eq("id", o.user_id).maybeSingle(),
  ]);
  const p = (profile ?? {}) as { email?: string; full_name?: string; phone?: string; company?: string };
  const counts = countByFile(o.layout?.placements ?? []);
  const s = o.shipping;

  return (
    <div className="space-y-5">
      <Link href="/admin" className="text-sm text-brand hover:underline">← All orders</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-bold">{o.order_number ?? "Draft"}</h1>
        <StatusBadge status={o.status} />
        <BotBadge status={o.bot_status} />
      </div>
      {o.bot_error && <p className="alert-error"><b>Last error:</b> {o.bot_error}</p>}

      <AdminActions order={o} />

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card space-y-1 text-sm">
          <h2 className="mb-1 font-semibold">Customer</h2>
          <p>{p.full_name}</p>
          <p><a className="text-brand hover:underline" href={`mailto:${p.email}`}>{p.email}</a></p>
          {p.phone && <p>{p.phone}</p>}
          {p.company && <p>{p.company}</p>}
        </div>
        <div className="card text-sm">
          <h2 className="mb-1 font-semibold">Ship to</h2>
          {s && (
            <address className="not-italic">
              {s.name}<br />{s.company && <>{s.company}<br /></>}{s.line1}<br />{s.line2 && <>{s.line2}<br /></>}
              {s.city}, {s.state} {s.postal_code}<br />{s.country}{s.phone && <><br />{s.phone}</>}
            </address>
          )}
        </div>
        <div className="card space-y-1 text-sm">
          <h2 className="mb-1 font-semibold">Order</h2>
          <p><b>Gang choice:</b> {o.gang_mode === "builder" ? "Customer built sheet" : "Simply DTF gangs it"}</p>
          <p><b>Sheet:</b> {o.sheet_size ? getSheet(o.sheet_size)?.label : "Simply DTF chooses"}</p>
          <p><b>Material:</b> {getMaterial(o.material)?.label}</p>
          <p><b>Qty:</b> {o.quantity}</p>
          <p><b>Estimate:</b> {o.estimate ? formatCents(o.estimate.subtotalCents) : "—"}</p>
          <p><b>Invoiced:</b> {o.invoice_total_cents != null ? formatCents(o.invoice_total_cents) : "—"}</p>
          {o.tracking_number && <p><b>Tracking:</b> {o.tracking_number}</p>}
          <p><b>Bot attempts:</b> {o.bot_attempts}</p>
        </div>
      </div>

      {o.special_instructions && (
        <div className="card text-sm"><h2 className="mb-1 font-semibold">Special instructions</h2><p className="whitespace-pre-wrap">{o.special_instructions}</p></div>
      )}

      <div className="card text-sm">
        <h2 className="mb-2 font-semibold">Art files</h2>
        <table className="w-full">
          <thead className="text-left text-xs uppercase text-zinc-500">
            <tr><th>File</th><th>Natural size</th><th>Pieces</th><th>Checks</th><th /></tr>
          </thead>
          <tbody>
            {((files ?? []) as FileRow[]).map((f) => {
              const item = o.items?.find((i) => i.file_id === f.id);
              return (
                <tr key={f.id} className="border-t border-zinc-100 align-top">
                  <td className="py-1">{f.file_name}<div className="text-xs text-zinc-500">{f.kind.toUpperCase()} · {(Number(f.size_bytes) / 1048576).toFixed(1)} MB</div></td>
                  <td className="py-1">{f.width_in}&quot; × {f.height_in}&quot;{f.dpi ? ` @ ${f.dpi} DPI` : ""}</td>
                  <td className="py-1">{o.gang_mode === "builder" ? counts.get(f.id) ?? 0 : item ? `${item.quantity} @ ${item.width_in}" wide` : "—"}</td>
                  <td className="py-1 text-xs">{f.status}{f.warnings?.map((w) => <div key={w} className="text-amber-700">⚠ {w}</div>)}</td>
                  <td className="py-1"><a className="text-brand hover:underline" href={`/api/files/${f.id}/download?dl=1`}>Download</a></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card text-sm">
        <h2 className="mb-2 font-semibold">Activity</h2>
        <ul className="space-y-1">
          {((events ?? []) as EventRow[]).map((e) => (
            <li key={e.id} className="flex gap-3">
              <span className="w-44 shrink-0 text-zinc-500">{new Date(e.created_at).toLocaleString()}</span>
              <span className="w-40 shrink-0 font-mono text-xs">{e.type}</span>
              <span className="flex-1">{e.message} <span className="text-xs text-zinc-400">({e.actor})</span></span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
