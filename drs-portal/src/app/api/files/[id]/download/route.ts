import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { getUser } from "@/lib/supabase/server";
import { isAdminUser } from "@/lib/auth";
import { verifyFileSig } from "@/lib/sign";

/**
 * Art file link. Works with the permanent HMAC `sig` from the order email
 * (for the bot / you), or for the signed-in owner / an admin (thumbnails).
 * Redirects to a 10-minute Supabase signed URL.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = adminClient();
  const { data } = await db.from("order_files").select("storage_path,user_id,file_name").eq("id", id).maybeSingle();
  const row = data as { storage_path: string; user_id: string; file_name: string } | null;
  if (!row) return NextResponse.json({ error: "File not found" }, { status: 404 });

  let allowed = verifyFileSig(id, req.nextUrl.searchParams.get("sig"));
  if (!allowed) {
    const { user } = await getUser();
    allowed = !!user && (user.id === row.user_id || (await isAdminUser(user)));
  }
  if (!allowed) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const download = req.nextUrl.searchParams.get("dl") === "1" ? row.file_name : undefined;
  const { data: signed, error } = await db.storage.from("artwork").createSignedUrl(row.storage_path, 600, { download });
  if (error || !signed) return NextResponse.json({ error: "Could not create link" }, { status: 500 });
  return NextResponse.redirect(signed.signedUrl, { status: 302 });
}
