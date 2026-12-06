"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function DiscardDraftButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn-ghost btn-sm"
      disabled={busy}
      onClick={async () => {
        if (!confirm("Discard this draft and its uploaded files?")) return;
        setBusy(true);
        await fetch(`/api/orders/${id}`, { method: "DELETE" });
        router.refresh();
      }}
    >
      Discard
    </button>
  );
}
