import { NextResponse, type NextRequest } from "next/server";
import { adminFromRequest } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminFromRequest())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const db = adminClient();
  const { data } = await db.from("orders").select("gang_sheet_path").eq("id", id).maybeSingle();
  const path = (data as { gang_sheet_path: string | null } | null)?.gang_sheet_path;
  if (!path) return NextResponse.json({ error: "No gang sheet yet" }, { status: 404 });
  const { data: signed, error } = await db.storage.from("gang-sheets").createSignedUrl(path, 600, { download: path });
  if (error || !signed) return NextResponse.json({ error: "Could not sign URL" }, { status: 500 });
  return NextResponse.redirect(signed.signedUrl);
}
