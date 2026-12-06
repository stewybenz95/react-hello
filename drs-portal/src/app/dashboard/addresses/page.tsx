import Link from "next/link";
import { requireUser } from "@/lib/auth";
import type { AddressRow } from "@/lib/types";
import { AddressManager } from "./AddressManager";

export const dynamic = "force-dynamic";

export default async function Addresses() {
  const { supabase } = await requireUser("/dashboard/addresses");
  const { data } = await supabase.from("addresses").select("*").order("created_at", { ascending: false });
  return (
    <div className="space-y-4">
      <Link href="/dashboard" className="text-sm text-brand hover:underline">← My orders</Link>
      <h1 className="text-2xl font-bold">Saved addresses</h1>
      <AddressManager initial={(data ?? []) as AddressRow[]} />
    </div>
  );
}
