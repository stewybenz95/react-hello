import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { adminFromRequest } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { buildOrderEmail, loadOrder, logEvent, sendOrderEmail } from "@/lib/orders";
import { processOrder } from "@/lib/bot/process";
import { esc, layoutHtml, sendMail } from "@/lib/email/send";
import { env } from "@/lib/env";

export const maxDuration = 300;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rerun_bot") }),
  z.object({ action: z.literal("resend_email") }),
  z.object({ action: z.literal("mark_printed") }),
  z.object({ action: z.literal("mark_shipped"), tracking_number: z.string().max(100).optional(), notify: z.boolean().default(true) }),
  z.object({ action: z.literal("cancel") }),
]);

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminFromRequest();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  const body = parsed.data;
  const loaded = await loadOrder(id);
  if (!loaded) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  const { order, files } = loaded;
  if (order.status === "draft") return NextResponse.json({ error: "Order hasn't been submitted" }, { status: 409 });
  const db = adminClient();
  const actor = admin.email ?? "admin";
  const now = new Date().toISOString();

  switch (body.action) {
    case "rerun_bot": {
      let payload;
      try {
        payload = await buildOrderEmail(order, files);
      } catch (e) {
        return NextResponse.json({ error: `Order data is invalid: ${(e as Error).message}` }, { status: 400 });
      }
      await logEvent(id, "bot_retriggered", "Bot re-run requested", null, actor);
      const r = await processOrder(payload, { force: true, actor: `bot(retrigger by ${actor})` });
      return r.ok
        ? NextResponse.json({ ok: true, message: "Bot finished: gang sheet sent to you, invoice sent to customer." })
        : NextResponse.json({ error: r.error }, { status: 500 });
    }
    case "resend_email": {
      const r = await sendOrderEmail(id, actor);
      return r.ok
        ? NextResponse.json({ ok: true, message: `Order email re-sent to ${env.orderInbox()}.` })
        : NextResponse.json({ error: r.error }, { status: 500 });
    }
    case "mark_printed": {
      await db.from("orders").update({ status: "printed", printed_at: now } as never).eq("id", id);
      await logEvent(id, "status_printed", "Order printed", null, actor);
      return NextResponse.json({ ok: true, message: "Marked printed." });
    }
    case "mark_shipped": {
      const tracking = body.tracking_number?.trim() || null;
      await db
        .from("orders")
        .update({ status: "shipped", shipped_at: now, tracking_number: tracking, printed_at: order.printed_at ?? now } as never)
        .eq("id", id);
      await logEvent(id, "status_shipped", tracking ? `Shipped — tracking ${tracking}` : "Shipped", null, actor);
      if (body.notify) {
        const { data: prof } = await db.from("profiles").select("email,full_name").eq("id", order.user_id).maybeSingle();
        const p = prof as { email: string; full_name: string | null } | null;
        if (p?.email) {
          const link = `${env.siteUrl()}/dashboard/orders/${id}`;
          await sendMail({
            to: p.email,
            subject: `Your order ${order.order_number} has shipped`,
            text: `Good news — order ${order.order_number} is on its way.${tracking ? `\nTracking: ${tracking}` : ""}\n\n${link}`,
            html: layoutHtml(
              `Order ${order.order_number} shipped`,
              `<p>Hi ${esc(p.full_name ?? "there")}, your order is on its way!</p>${tracking ? `<p><b>Tracking:</b> ${esc(tracking)}</p>` : ""}<p><a href="${esc(link)}">View your order</a></p>`,
            ),
          }).catch(async (e) => logEvent(id, "notify_failed", (e as Error).message, null, actor));
        }
      }
      return NextResponse.json({ ok: true, message: "Marked shipped." });
    }
    case "cancel": {
      await db.from("orders").update({ status: "cancelled" } as never).eq("id", id);
      await logEvent(id, "status_cancelled", "Order cancelled", null, actor);
      return NextResponse.json({ ok: true, message: "Order cancelled." });
    }
  }
}
