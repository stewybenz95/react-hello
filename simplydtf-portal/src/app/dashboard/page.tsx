import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { StatusBadge } from "@/components/StatusBadge";
import { formatCents, getSheet } from "@/lib/catalog";
import type { OrderRow } from "@/lib/types";
import { DiscardDraftButton } from "./DiscardDraftButton";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ reset?: string; submitted?: string }> }) {
  const { supabase, user } = await requireUser("/dashboard");
  const sp = await searchParams;
  const { data } = await supabase
    .from("orders")
    .select("*, order_files(count)")
    .order("created_at", { ascending: false })
    .limit(200);
  const rows = (data ?? []) as (OrderRow & { order_files: { count: number }[] })[];
  const drafts = rows.filter((o) => o.status === "draft");
  const orders = rows.filter((o) => o.status !== "draft");

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">My orders</h1>
          <p className="text-sm text-zinc-500">{user.email}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/dashboard/addresses" className="btn-secondary">Saved addresses</Link>
          <Link href="/order" className="btn-primary">New order</Link>
        </div>
      </div>
      {sp.reset && <p className="alert-ok">Your password was updated.</p>}
      {sp.submitted && (
        <p className="alert-ok">
          Order <b>{sp.submitted}</b> received! Nothing has been charged — your invoice will arrive by email shortly.
        </p>
      )}

      {drafts.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Unfinished orders</h2>
          <p className="mb-3 text-sm text-zinc-500">We save your progress automatically. Pick up where you left off.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {drafts.map((d) => (
              <div key={d.id} className="card flex items-center justify-between gap-3 py-3">
                <div className="text-sm">
                  <div className="font-medium">
                    Draft · {d.order_files[0]?.count ?? 0} file(s)
                    {d.gang_mode && ` · ${d.gang_mode === "builder" ? "building sheet" : "we gang it"}`}
                  </div>
                  <div className="text-zinc-500">Last edited {new Date(d.last_activity_at).toLocaleString()}</div>
                </div>
                <div className="flex gap-2">
                  <Link href={`/order/${d.id}`} className="btn-primary btn-sm">Resume</Link>
                  <DiscardDraftButton id={d.id} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-semibold">Past orders</h2>
        {orders.length === 0 ? (
          <div className="card text-center text-sm text-zinc-500">
            No orders yet. <Link href="/order" className="text-brand hover:underline">Start your first one</Link>.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-left text-xs uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-2">Order</th>
                  <th className="px-4 py-2">Submitted</th>
                  <th className="px-4 py-2">Details</th>
                  <th className="px-4 py-2">Total</th>
                  <th className="px-4 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-t border-zinc-100 hover:bg-zinc-50">
                    <td className="px-4 py-2 font-mono">
                      <Link href={`/dashboard/orders/${o.id}`} className="text-brand hover:underline">{o.order_number}</Link>
                    </td>
                    <td className="px-4 py-2">{o.submitted_at ? new Date(o.submitted_at).toLocaleDateString() : "—"}</td>
                    <td className="px-4 py-2 text-zinc-600">
                      {o.gang_mode === "builder" ? getSheet(o.sheet_size)?.label ?? o.sheet_size : "Ganged by Simply DTF"} × {o.quantity}
                    </td>
                    <td className="px-4 py-2">
                      {o.invoice_total_cents != null
                        ? formatCents(o.invoice_total_cents)
                        : o.estimate
                          ? `~${formatCents(o.estimate.subtotalCents)}`
                          : "—"}
                    </td>
                    <td className="px-4 py-2"><StatusBadge status={o.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
