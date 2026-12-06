import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { inspectArtwork } from "@/lib/artwork";
import type { FileRow } from "@/lib/types";

export const maxDuration = 60;

/** Step 2 of an upload: download what actually landed in storage and inspect it. */
export async function POST(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const { data } = await supabase.from("order_files").select("*").eq("id", id).maybeSingle();
  const row = data as FileRow | null;
  if (!row) return NextResponse.json({ error: "File not found" }, { status: 404 });
  if (row.status !== "pending") return NextResponse.json({ file: row });

  const db = adminClient();
  const reject = async (reason: string) => {
    await db.storage.from("artwork").remove([row.storage_path]);
    const { data: upd } = await db
      .from("order_files")
      .update({ status: "rejected", reject_reason: reason } as never)
      .eq("id", id)
      .select("*")
      .single();
    return NextResponse.json({ file: upd });
  };

  const dl = await db.storage.from("artwork").download(row.storage_path);
  if (dl.error || !dl.data) return reject("Upload didn't complete. Please try again.");
  const bytes = new Uint8Array(await dl.data.arrayBuffer());
  const result = await inspectArtwork(bytes, row.file_name);
  if (!result.ok) return reject(result.reason);

  const i = result.info;
  const { data: upd } = await db
    .from("order_files")
    .update({
      status: "valid",
      kind: i.kind,
      mime_type: i.mime,
      size_bytes: bytes.length,
      width_px: i.widthPx,
      height_px: i.heightPx,
      dpi: i.dpi,
      width_in: i.widthIn,
      height_in: i.heightIn,
      page_count: i.pageCount,
      warnings: i.warnings,
    } as never)
    .eq("id", id)
    .select("*")
    .single();
  return NextResponse.json({ file: upd });
}
