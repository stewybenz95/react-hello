import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Entry point for "New order". If the customer has an unfinished draft we take
 * them straight back to it (abandoned-cart recovery); ?new=1 forces a fresh one.
 */
export default async function NewOrder({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { supabase, user } = await requireUser("/order");
  const sp = await searchParams;
  if (!sp.new) {
    const { data: draft } = await supabase
      .from("orders")
      .select("id")
      .eq("status", "draft")
      .order("last_activity_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (draft) redirect(`/order/${(draft as { id: string }).id}?resumed=1`);
  }
  const { data, error } = await supabase
    .from("orders")
    .insert({ user_id: user.id, status: "draft", material: "dtf_standard", sheet_size: "22x24" } as never)
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not start an order: ${error?.message}`);
  redirect(`/order/${(data as { id: string }).id}`);
}
