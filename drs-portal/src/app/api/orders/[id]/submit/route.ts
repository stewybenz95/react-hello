import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { estimateOrder } from "@/lib/estimate";
import { buildOrderEmail, logEvent, sendOrderEmail, submitProblems } from "@/lib/orders";
import { AddressSchema } from "@/lib/order-schema";
import { processOrder } from "@/lib/bot/process";
import type { FileRow, OrderRow } from "@/lib/types";

export const maxDuration = 300;

const Body = z.object({ save_address: z.boolean().default(false), address_label: z.string().max(60).optional() });

/**
 * Submit = NO PAYMENT. Locks the draft, assigns an order number, and fires the
 * structured order email. The built-in bot (BOT_MODE=inline) then runs after
 * the response is sent.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const body = Body.parse(await req.json().catch(() => ({})));

  const { data: cur } = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
  const order = cur as OrderRow | null;
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (order.status !== "draft") {
    // Double-click / retry: report the existing submission rather than erroring.
    return NextResponse.json({ ok: true, order_number: order.order_number, already: true });
  }
  const { data: fileRows } = await supabase.from("order_files").select("*").eq("order_id", id);
  const files = (fileRows ?? []) as FileRow[];
  const problems = submitProblems(order, files, order.we_gang_confirmed);
  if (problems.length) return NextResponse.json({ error: "Please fix the following:", problems }, { status: 400 });

  const db = adminClient();
  const { data: num, error: numErr } = await db.rpc("next_order_number");
  if (numErr || !num) return NextResponse.json({ error: "Couldn't create an order number. Try again." }, { status: 500 });
  const valid = files.filter((f) => f.status === "valid");
  const { estimate } = estimateOrder({ ...order, files: valid });

  // Atomic draft → submitted (the status filter makes double-submits a no-op).
  const { data: locked } = await db
    .from("orders")
    .update({
      status: "submitted",
      order_number: num as string,
      submitted_at: new Date().toISOString(),
      estimate,
      shipping: AddressSchema.parse(order.shipping),
    } as never)
    .eq("id", id)
    .eq("status", "draft")
    .select("order_number")
    .maybeSingle();
  if (!locked) {
    const { data: again } = await db.from("orders").select("order_number").eq("id", id).maybeSingle();
    return NextResponse.json({ ok: true, order_number: (again as { order_number: string } | null)?.order_number, already: true });
  }
  const orderNumber = (locked as { order_number: string }).order_number;
  await logEvent(id, "submitted", "Order received — no payment taken", { estimate }, user.email ?? "customer");

  // Unused uploads: drop them so storage doesn't fill with abandoned art.
  const used = new Set(
    order.gang_mode === "builder" ? (order.layout?.placements ?? []).map((p) => p.file_id) : (order.items ?? []).map((i) => i.file_id),
  );
  const unused = files.filter((f) => !used.has(f.id));
  if (unused.length) {
    await db.storage.from("artwork").remove(unused.map((f) => f.storage_path));
    await db.from("order_files").delete().in("id", unused.map((f) => f.id));
  }

  if (body.save_address && order.shipping) {
    const a = AddressSchema.parse(order.shipping);
    const { data: existing } = await supabase
      .from("addresses")
      .select("id")
      .eq("line1", a.line1)
      .eq("postal_code", a.postal_code)
      .eq("name", a.name)
      .maybeSingle();
    if (!existing) await supabase.from("addresses").insert({ ...a, user_id: user.id, label: body.address_label || null } as never);
  }

  const sent = await sendOrderEmail(id, "submit");
  if (sent.ok && env.botMode() === "inline") {
    after(async () => {
      const fresh = await db.from("orders").select("*").eq("id", id).single();
      const { data: f2 } = await db.from("order_files").select("*").eq("order_id", id);
      const payload = await buildOrderEmail(fresh.data as unknown as OrderRow, (f2 ?? []) as FileRow[]);
      await processOrder(payload, { actor: "bot(inline)" });
    });
  }
  // The order is safely recorded even if the email failed — admin is alerted and can re-trigger.
  return NextResponse.json({ ok: true, order_number: orderNumber, email_ok: sent.ok });
}
