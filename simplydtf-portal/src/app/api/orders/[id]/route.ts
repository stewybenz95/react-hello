import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { AddressSchema, PlacementSchema, WeGangItemSchema } from "@/lib/order-schema";
import { estimateOrder } from "@/lib/estimate";
import type { FileRow, OrderRow } from "@/lib/types";

const Patch = z.object({
  gang_mode: z.enum(["builder", "we_gang"]).nullable().optional(),
  sheet_size: z.string().max(20).nullable().optional(),
  material: z.string().max(40).nullable().optional(),
  quantity: z.number().int().min(1).max(500).optional(),
  special_instructions: z.string().max(4000).nullable().optional(),
  // drafts may hold a half-typed address
  shipping: AddressSchema.partial().nullable().optional(),
  layout: z.object({ placements: z.array(PlacementSchema).max(2000) }).nullable().optional(),
  items: z.array(WeGangItemSchema.extend({ width_in: z.number().positive().max(200) })).max(200).nullable().optional(),
  we_gang_confirmed: z.boolean().optional(),
});

/** Autosave a draft. RLS guarantees it's the caller's own draft. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const body = Patch.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? "Invalid data" }, { status: 400 });

  const { data: cur } = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
  const order = cur as OrderRow | null;
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (order.status !== "draft") return NextResponse.json({ error: "This order was already submitted." }, { status: 409 });

  const merged = { ...order, ...body.data } as OrderRow;
  const { data: files } = await supabase.from("order_files").select("*").eq("order_id", id).eq("status", "valid");
  const { estimate, error: estimateError } = estimateOrder({ ...merged, files: (files ?? []) as FileRow[] });

  const { error } = await supabase
    .from("orders")
    .update({ ...body.data, estimate, last_activity_at: new Date().toISOString() } as never)
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, estimate, estimateError });
}

/** Discard a draft and its uploaded files. */
export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const { data: order } = await supabase.from("orders").select("id,status").eq("id", id).maybeSingle();
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if ((order as { status: string }).status !== "draft")
    return NextResponse.json({ error: "Submitted orders can't be discarded." }, { status: 409 });
  const { data: files } = await supabase.from("order_files").select("storage_path").eq("order_id", id);
  const paths = ((files ?? []) as { storage_path: string }[]).map((f) => f.storage_path);
  if (paths.length) await adminClient().storage.from("artwork").remove(paths);
  await supabase.from("orders").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}
