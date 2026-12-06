"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { AddressRow } from "@/lib/types";

export function AddressManager({ initial }: { initial: AddressRow[] }) {
  const [rows, setRows] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  if (!rows.length)
    return <p className="card text-sm text-zinc-500">No saved addresses. Tick “Save this address” when placing an order.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {err && <p className="alert-error sm:col-span-2">{err}</p>}
      {rows.map((a) => (
        <div key={a.id} className="card flex justify-between gap-3 text-sm">
          <address className="not-italic">
            {a.label && <div className="font-semibold">{a.label}</div>}
            {a.name}<br />
            {a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />
            {a.city}, {a.state} {a.postal_code} {a.country}
          </address>
          <button
            className="btn-ghost btn-sm self-start"
            onClick={async () => {
              const { error } = await createClient().from("addresses").delete().eq("id", a.id);
              if (error) setErr(error.message);
              else setRows((r) => r.filter((x) => x.id !== a.id));
            }}
          >
            Delete
          </button>
        </div>
      ))}
    </div>
  );
}
