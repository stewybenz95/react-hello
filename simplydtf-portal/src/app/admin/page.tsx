import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { BotBadge, StatusBadge } from "@/components/StatusBadge";
import { formatCents } from "@/lib/catalog";
import type { OrderRow, OrderStatus } from "@/lib/types";
import { STATUS_LABEL } from "@/lib/types";

export const dynamic = "force-dynamic";

const FILTERS: (OrderStatus | "all" | "attention")[] = ["attention", "all", "submitted", "invoiced", "printed", "shipped", "cancelled"];

export default async function Admin({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const filter = (sp.status ?? "all") as (typeof FILTERS)[number];
  const db = adminClient();
  let query = db.from("orders").select("*").neq("status", "draft").order("submitted_at", { ascending: false }).limit(300);
  if (filter === "attention") query = query.in("bot_status", ["failed", "email_failed"]);
  else if (filter !== "all") query = query.eq("status", filter);
  if (sp.q) {
    const q = sp.q.replace(/[^\w\s-]/g, "");
    query = query.or(`order_number.ilike.*${q}*,shipping->>name.ilike.*${q}*`);
  }
  const { data } = await query;
  const orders = (data ?? []) as OrderRow[];

  const { count: attention } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .in("bot_status", ["failed", "email_failed"]);
  const { count: drafts } = await db.from("orders").select("id", { count: "exact", head: true }).eq("status", "draft");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">All orders</h1>
          <p className="text-sm text-zinc-500">{drafts ?? 0} customer drafts in progress (not shown)</p>
        </div>
        <form className="flex gap-2">
          <input type="hidden" name="status" value={filter} />
          <input name="q" defaultValue={sp.q} className="input w-64" placeholder="Search order # or name" />
          <button className="btn-secondary">Search</button>
        </form>
      </div>
      {(attention ?? 0) > 0 && (
        <Link href="/admin?status=attention" className="alert-error block">
          ⚠ {attention} order(s) need attention — the email or bot failed. Click to review and re-trigger.
        </Link>
      )}
      <div className="flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/admin?status=${f}`}
            className={`btn-sm rounded-full ${filter === f ? "btn-primary" : "btn-secondary"}`}
          >
            {f === "all" ? "All" : f === "attention" ? "Needs attention" : STATUS_LABEL[f]}
          </Link>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-3 py-2">Order</th>
              <th className="px-3 py-2">Submitted</th>
              <th className="px-3 py-2">Customer</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Total</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Bot</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="border-t border-zinc-100 hover:bg-zinc-50">
                <td className="px-3 py-2 font-mono">
                  <Link className="text-brand hover:underline" href={`/admin/orders/${o.id}`}>{o.order_number}</Link>
                </td>
                <td className="px-3 py-2">{o.submitted_at && new Date(o.submitted_at).toLocaleString()}</td>
                <td className="px-3 py-2">{o.shipping?.name}<div className="text-xs text-zinc-500">{o.shipping?.city}, {o.shipping?.state}</div></td>
                <td className="px-3 py-2">{o.gang_mode === "builder" ? `Built · ${o.sheet_size}` : "We gang"} × {o.quantity}</td>
                <td className="px-3 py-2">
                  {o.invoice_total_cents != null ? formatCents(o.invoice_total_cents) : o.estimate ? `~${formatCents(o.estimate.subtotalCents)}` : "—"}
                </td>
                <td className="px-3 py-2"><StatusBadge status={o.status} /></td>
                <td className="px-3 py-2"><BotBadge status={o.bot_status} /></td>
              </tr>
            ))}
            {!orders.length && (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-zinc-500">No orders.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
