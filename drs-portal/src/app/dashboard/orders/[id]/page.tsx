import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { StatusBadge } from "@/components/StatusBadge";
import { formatCents, getMaterial, getSheet } from "@/lib/catalog";
import type { EventRow, FileRow, OrderRow, OrderStatus } from "@/lib/types";
import { STATUS_LABEL } from "@/lib/types";

export const dynamic = "force-dynamic";

const STEPS: OrderStatus[] = ["submitted", "invoiced", "printed", "shipped"];
const CUSTOMER_EVENTS = new Set(["submitted", "bot_completed", "status_printed", "status_shipped", "status_cancelled"]);

export default async function OrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser(`/dashboard/orders/${id}`);
  const { data } = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const o = data as OrderRow;
  if (o.status === "draft") redirect(`/order/${o.id}`);
  const [{ data: files }, { data: events }] = await Promise.all([
    supabase.from("order_files").select("*").eq("order_id", id).eq("status", "valid"),
    supabase.from("order_events").select("*").eq("order_id", id).order("created_at"),
  ]);
  const at = STEPS.indexOf(o.status);
  const s = o.shipping;

  return (
    <div className="space-y-6">
      <Link href="/dashboard" className="text-sm text-brand hover:underline">← My orders</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-bold">{o.order_number}</h1>
        <StatusBadge status={o.status} />
      </div>

      {o.status !== "cancelled" && (
        <ol className="grid grid-cols-4 gap-2 text-center text-xs">
          {STEPS.map((st, i) => (
            <li key={st} className={`rounded-md py-2 font-semibold ${i <= at ? "bg-brand text-white" : "bg-zinc-100 text-zinc-500"}`}>
              {STATUS_LABEL[st]}
            </li>
          ))}
        </ol>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-1 text-sm">
          <h2 className="mb-2 font-semibold">Order</h2>
          <p><b>Build:</b> {o.gang_mode === "builder" ? "I built the gang sheet" : "DRS Customs gangs it"}</p>
          {o.sheet_size && <p><b>Sheet:</b> {getSheet(o.sheet_size)?.label}</p>}
          <p><b>Material:</b> {getMaterial(o.material)?.label}</p>
          <p><b>Quantity:</b> {o.quantity}</p>
          <p>
            <b>Total:</b>{" "}
            {o.invoice_total_cents != null
              ? `${formatCents(o.invoice_total_cents)} (invoiced)`
              : o.estimate
                ? `~${formatCents(o.estimate.subtotalCents)} estimate — invoice coming by email`
                : "—"}
          </p>
          {o.tracking_number && <p><b>Tracking:</b> <span className="font-mono">{o.tracking_number}</span></p>}
          {o.special_instructions && <p className="whitespace-pre-wrap"><b>Notes:</b> {o.special_instructions}</p>}
        </div>
        <div className="card text-sm">
          <h2 className="mb-2 font-semibold">Shipping to</h2>
          {s && (
            <address className="not-italic">
              {s.name}<br />
              {s.company && <>{s.company}<br /></>}
              {s.line1}<br />
              {s.line2 && <>{s.line2}<br /></>}
              {s.city}, {s.state} {s.postal_code}<br />
              {s.country}
            </address>
          )}
        </div>
      </div>

      <div className="card text-sm">
        <h2 className="mb-2 font-semibold">Artwork</h2>
        <ul className="list-inside list-disc">
          {((files ?? []) as FileRow[]).map((f) => (
            <li key={f.id}>{f.file_name}</li>
          ))}
        </ul>
      </div>

      <div className="card text-sm">
        <h2 className="mb-2 font-semibold">History</h2>
        <ul className="space-y-1">
          {((events ?? []) as EventRow[])
            .filter((e) => CUSTOMER_EVENTS.has(e.type))
            .map((e) => (
              <li key={e.id} className="flex gap-3">
                <span className="w-44 shrink-0 text-zinc-500">{new Date(e.created_at).toLocaleString()}</span>
                <span>
                  {e.type === "bot_completed" ? "Invoice emailed to you" : e.message}
                </span>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}
