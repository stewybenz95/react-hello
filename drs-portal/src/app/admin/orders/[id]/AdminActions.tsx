"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { OrderRow } from "@/lib/types";

export function AdminActions({ order }: { order: OrderRow }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tracking, setTracking] = useState(order.tracking_number ?? "");
  const [notify, setNotify] = useState(true);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action);
    setMsg(null);
    const r = await fetch(`/api/admin/orders/${order.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : { error: "Network error" };
    setBusy(null);
    setMsg({ ok: !!r?.ok, text: j.message ?? j.error ?? (r?.ok ? "Done" : "Failed") });
    router.refresh();
  };

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={!!busy} onClick={() => act("rerun_bot")}>
          {busy === "rerun_bot" ? "Running bot…" : "Re-run bot (regenerate sheet + invoice)"}
        </button>
        <button className="btn-secondary" disabled={!!busy} onClick={() => act("resend_email")}>
          {busy === "resend_email" ? "Sending…" : "Re-send order email"}
        </button>
        {order.gang_sheet_path && (
          <a className="btn-secondary" href={`/api/admin/orders/${order.id}/gang-sheet`}>Download gang sheet PDF</a>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-2 border-t border-zinc-100 pt-4">
        <button className="btn-primary" disabled={!!busy || order.status === "printed" || order.status === "shipped"} onClick={() => act("mark_printed")}>
          Mark printed
        </button>
        <div>
          <label className="label text-xs" htmlFor="tracking">Tracking # (optional)</label>
          <input id="tracking" className="input w-56" value={tracking} onChange={(e) => setTracking(e.target.value)} />
        </div>
        <label className="mb-2 flex items-center gap-1 text-xs">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email customer
        </label>
        <button className="btn-primary" disabled={!!busy || order.status === "shipped"} onClick={() => act("mark_shipped", { tracking_number: tracking, notify })}>
          Mark shipped
        </button>
        <button
          className="btn-ghost ml-auto text-red-700"
          disabled={!!busy || order.status === "cancelled"}
          onClick={() => confirm("Cancel this order?") && act("cancel")}
        >
          Cancel order
        </button>
      </div>
      {msg && <p className={msg.ok ? "alert-ok" : "alert-error"}>{msg.text}</p>}
      <p className="text-xs text-zinc-500">
        “Re-run bot” rebuilds the gang sheet from the stored order and re-sends it to you and the invoice to the customer.
        “Re-send order email” fires the structured email to the bot inbox again (use this if you run an external bot).
      </p>
    </div>
  );
}
