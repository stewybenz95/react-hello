import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { MAX_FILE_BYTES, MAX_FILES_PER_ORDER, MIN_FILE_BYTES } from "@/lib/catalog";

const Init = z.object({
  order_id: z.string().uuid(),
  file_name: z.string().min(1).max(200),
  size: z.number().int(),
  mime: z.string().max(100),
});

/**
 * Step 1 of an upload: reserve a storage path + a "pending" row.
 * The browser then uploads straight to Supabase Storage (no 4.5 MB Vercel body
 * limit), and calls /api/files/:id/finalize to have the file inspected.
 */
export async function POST(req: NextRequest) {
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const parsed = Init.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid upload request" }, { status: 400 });
  const { order_id, file_name, size } = parsed.data;

  const ext = file_name.split(".").pop()?.toLowerCase();
  if (ext !== "png" && ext !== "pdf") return NextResponse.json({ error: "Only PNG and PDF files are accepted." }, { status: 400 });
  if (size > MAX_FILE_BYTES) return NextResponse.json({ error: "File is larger than 50 MB." }, { status: 400 });
  if (size < MIN_FILE_BYTES) return NextResponse.json({ error: "File is empty." }, { status: 400 });

  const { data: order } = await supabase.from("orders").select("id,status").eq("id", order_id).maybeSingle();
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if ((order as { status: string }).status !== "draft")
    return NextResponse.json({ error: "This order was already submitted." }, { status: 409 });
  const { count } = await supabase
    .from("order_files")
    .select("id", { count: "exact", head: true })
    .eq("order_id", order_id)
    .neq("status", "rejected");
  if ((count ?? 0) >= MAX_FILES_PER_ORDER)
    return NextResponse.json({ error: `Max ${MAX_FILES_PER_ORDER} files per order.` }, { status: 400 });

  const id = randomUUID();
  const path = `${user.id}/${order_id}/${id}.${ext}`;
  const safeName = file_name.replace(/[^\w.\- ()]/g, "_");
  const { error } = await adminClient()
    .from("order_files")
    .insert({
      id,
      order_id,
      user_id: user.id,
      storage_path: path,
      file_name: safeName,
      mime_type: ext === "png" ? "image/png" : "application/pdf",
      kind: ext,
      size_bytes: size,
      status: "pending",
    } as never);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await supabase.from("orders").update({ last_activity_at: new Date().toISOString() } as never).eq("id", order_id);
  return NextResponse.json({ id, path });
}
