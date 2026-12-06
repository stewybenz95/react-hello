import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

/** Remove an uploaded file from a draft. */
export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const { data } = await supabase.from("order_files").select("id,storage_path,order_id,orders(status)").eq("id", id).maybeSingle();
  const row = data as { storage_path: string; orders: { status: string } | null } | null;
  if (!row) return NextResponse.json({ ok: true });
  if (row.orders?.status !== "draft") return NextResponse.json({ error: "Order already submitted" }, { status: 409 });
  const db = adminClient();
  await db.storage.from("artwork").remove([row.storage_path]);
  await db.from("order_files").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}
