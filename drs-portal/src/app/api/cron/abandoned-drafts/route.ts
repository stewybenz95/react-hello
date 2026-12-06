import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/sign";
import { esc, layoutHtml, sendMail } from "@/lib/email/send";

export const maxDuration = 300;

const HOUR = 3600_000;
const REMIND_AFTER = 24 * HOUR; // one friendly nudge after a day idle
const DELETE_AFTER = 30 * 24 * HOUR; // drafts with art are kept 30 days
const EMPTY_DELETE_AFTER = 2 * 24 * HOUR; // empty drafts go after 2 days
const PENDING_UPLOAD_AFTER = 6 * HOUR; // uploads that never finished

/**
 * Daily abandoned-cart housekeeping (Vercel Cron, see vercel.json):
 *  1. remove half-finished uploads (tab closed mid-upload)
 *  2. remind customers once about drafts that have art in them
 *  3. delete stale drafts + their files so storage doesn't grow forever
 */
export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? "";
  const secret = env.cronSecret();
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = adminClient();
  const now = Date.now();
  const iso = (ms: number) => new Date(now - ms).toISOString();
  const out = { pending_removed: 0, reminded: 0, drafts_deleted: 0 };

  // 1. stale pending uploads
  const { data: pend } = await db.from("order_files").select("id,storage_path").eq("status", "pending").lt("created_at", iso(PENDING_UPLOAD_AFTER));
  const pending = (pend ?? []) as { id: string; storage_path: string }[];
  if (pending.length) {
    await db.storage.from("artwork").remove(pending.map((p) => p.storage_path));
    await db.from("order_files").delete().in("id", pending.map((p) => p.id));
    out.pending_removed = pending.length;
  }
  // rejected files never have storage objects (deleted on reject) — just drop old rows
  await db.from("order_files").delete().eq("status", "rejected").lt("created_at", iso(DELETE_AFTER));

  // 2 + 3. drafts
  const { data: dr } = await db
    .from("orders")
    .select("id,user_id,last_activity_at,reminder_sent_at,order_files(id,storage_path,status)")
    .eq("status", "draft")
    .lt("last_activity_at", iso(REMIND_AFTER))
    .limit(500);
  type D = { id: string; user_id: string; last_activity_at: string; reminder_sent_at: string | null; order_files: { id: string; storage_path: string; status: string }[] };
  for (const d of (dr ?? []) as D[]) {
    const idle = now - Date.parse(d.last_activity_at);
    const valid = d.order_files.filter((f) => f.status === "valid");
    if ((valid.length === 0 && idle > EMPTY_DELETE_AFTER) || idle > DELETE_AFTER) {
      if (d.order_files.length) await db.storage.from("artwork").remove(d.order_files.map((f) => f.storage_path));
      await db.from("orders").delete().eq("id", d.id);
      out.drafts_deleted++;
      continue;
    }
    if (valid.length && !d.reminder_sent_at) {
      const { data: p } = await db.from("profiles").select("email,full_name").eq("id", d.user_id).maybeSingle();
      const prof = p as { email: string; full_name: string | null } | null;
      if (!prof?.email) continue;
      const link = `${env.siteUrl()}/order/${d.id}`;
      try {
        await sendMail({
          to: prof.email,
          subject: "Your DRS Customs order is saved — pick up where you left off",
          text: `Hi ${prof.full_name ?? "there"},\n\nYou started an order with ${valid.length} design(s) but didn't submit it. Everything is saved:\n${link}\n\nWe'll keep it for 30 days.`,
          html: layoutHtml(
            "Your order is waiting",
            `<p>Hi ${esc(prof.full_name ?? "there")}, you started an order with ${valid.length} design(s) but didn't submit it. Everything is saved.</p><p><a href="${esc(link)}" style="display:inline-block;background:#e11d48;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Resume my order</a></p><p style="font-size:12px;color:#71717a">We keep unfinished orders for 30 days.</p>`,
          ),
        });
        await db.from("orders").update({ reminder_sent_at: new Date().toISOString() } as never).eq("id", d.id);
        out.reminded++;
      } catch {
        // try again tomorrow
      }
    }
  }
  return NextResponse.json({ ok: true, ...out });
}
