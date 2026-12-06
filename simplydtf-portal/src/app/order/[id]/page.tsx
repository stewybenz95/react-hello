import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import type { AddressRow, FileRow, OrderRow } from "@/lib/types";
import { OrderForm } from "@/components/order/OrderForm";

export const dynamic = "force-dynamic";

export default async function EditOrder({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ resumed?: string }>;
}) {
  const { id } = await params;
  const { resumed } = await searchParams;
  const { supabase, user } = await requireUser(`/order/${id}`);
  const { data } = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const order = data as OrderRow;
  if (order.status !== "draft") redirect(`/dashboard/orders/${id}`);
  const [{ data: files }, { data: addresses }, { data: profile }] = await Promise.all([
    supabase.from("order_files").select("*").eq("order_id", id).neq("status", "rejected").order("created_at"),
    supabase.from("addresses").select("*").order("is_default", { ascending: false }),
    supabase.from("profiles").select("full_name,phone,company").eq("id", user.id).maybeSingle(),
  ]);
  return (
    <OrderForm
      order={order}
      files={(files ?? []) as FileRow[]}
      addresses={(addresses ?? []) as AddressRow[]}
      profile={(profile ?? {}) as { full_name?: string; phone?: string; company?: string }}
      resumed={Boolean(resumed)}
      supabaseUrl={process.env.NEXT_PUBLIC_SUPABASE_URL!}
      anonKey={process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!}
    />
  );
}
