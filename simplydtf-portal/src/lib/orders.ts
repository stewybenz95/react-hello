import "server-only";
import { LABEL_BAND_IN, formatCents, getMaterial, getSheet, MATERIALS } from "./catalog";
import { env } from "./env";
import { esc, layoutHtml, sendMail, type Mail } from "./email/send";
import { estimateOrder } from "./estimate";
import { checkLayout } from "./layout";
import {
  ATTACHMENT_PREFIX,
  AddressSchema,
  encodeOrderBlock,
  OrderEmailSchema,
  type OrderEmail,
} from "./order-schema";
import { fileDownloadUrl } from "./sign";
import { adminClient } from "./supabase/admin";
import type { FileRow, OrderRow } from "./types";

export async function logEvent(orderId: string, type: string, message: string, data?: unknown, actor = "system") {
  await adminClient()
    .from("order_events")
    .insert({ order_id: orderId, type, message, data: data ?? null, actor } as never);
}

/** Everything that must be true before a draft may be submitted. Human-readable. */
export function submitProblems(order: OrderRow, files: FileRow[], weGangConfirmed: boolean): string[] {
  const p: string[] = [];
  const valid = files.filter((f) => f.status === "valid");
  if (files.some((f) => f.status === "pending")) p.push("Some files are still uploading — wait for them to finish.");
  if (!valid.length) p.push("Upload at least one PNG or PDF.");
  if (!order.gang_mode) p.push("Choose how you want your sheet built.");
  if (!getMaterial(order.material)) p.push("Choose a material.");
  if (!order.quantity || order.quantity < 1) p.push("Quantity must be at least 1.");
  const addr = AddressSchema.safeParse(order.shipping ?? {});
  if (!addr.success) p.push(`Shipping address: ${addr.error.issues[0]?.message ?? "incomplete"}.`);
  const validIds = new Set(valid.map((f) => f.id));

  if (order.gang_mode === "builder") {
    const sheet = getSheet(order.sheet_size);
    const placements = order.layout?.placements ?? [];
    if (!sheet) p.push("Choose a sheet size.");
    if (!placements.length) p.push("Drag at least one design onto the sheet.");
    if (placements.some((x) => !validIds.has(x.file_id))) p.push("The sheet uses a file that was removed or rejected.");
    if (sheet) {
      const issues = checkLayout(placements, sheet.lengthIn);
      if (issues.length) p.push(`Fix the sheet layout: ${[...new Set(issues.map((i) => i.message))].join(", ")}.`);
    }
  } else if (order.gang_mode === "we_gang") {
    if (!weGangConfirmed) p.push('Tick "Simply DTF will gang this for me".');
    const items = order.items ?? [];
    if (!items.length) p.push("Set a quantity and size for each design.");
    if (items.some((x) => !validIds.has(x.file_id))) p.push("An item refers to a file that was removed or rejected.");
    const { error } = estimateOrder({ ...order, files: valid });
    if (error) p.push(error);
  }
  return p;
}

export async function loadOrder(orderId: string) {
  const db = adminClient();
  const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (!order) return null;
  const { data: files } = await db.from("order_files").select("*").eq("order_id", orderId).order("created_at");
  return { order: order as OrderRow, files: (files ?? []) as FileRow[] };
}

export async function buildOrderEmail(order: OrderRow, files: FileRow[]): Promise<OrderEmail> {
  const { data: profile } = await adminClient().from("profiles").select("*").eq("id", order.user_id).maybeSingle();
  const prof = (profile ?? {}) as { email?: string; full_name?: string; phone?: string; company?: string };
  if (!prof.email) {
    const { data: au } = await adminClient().auth.admin.getUserById(order.user_id);
    prof.email = au.user?.email ?? "";
  }
  const valid = files.filter((f) => f.status === "valid");
  const usedIds = new Set(
    order.gang_mode === "builder"
      ? (order.layout?.placements ?? []).map((p) => p.file_id)
      : (order.items ?? []).map((i) => i.file_id),
  );
  const sheet = getSheet(order.sheet_size);
  const material = getMaterial(order.material) ?? MATERIALS[0];
  const { estimate } = estimateOrder({ ...order, files: valid });

  const payload: OrderEmail = {
    schema: "sdtf-order/v1",
    order_number: order.order_number!,
    order_id: order.id,
    submitted_at: new Date(order.submitted_at ?? Date.now()).toISOString(),
    customer: {
      id: order.user_id,
      email: prof.email ?? "",
      name: prof.full_name || order.shipping?.name || null,
      phone: prof.phone || order.shipping?.phone || null,
      company: prof.company || order.shipping?.company || null,
    },
    shipping: AddressSchema.parse(order.shipping),
    order: {
      gang_mode: order.gang_mode!,
      sheet: sheet ? { id: sheet.id, width_in: sheet.widthIn, length_in: sheet.lengthIn } : null,
      material: { id: material.id, label: material.label },
      quantity: order.quantity,
      special_instructions: order.special_instructions?.trim() || null,
      we_gang_confirmed: order.gang_mode === "we_gang",
      label_band_in: LABEL_BAND_IN,
    },
    files: valid
      .filter((f) => usedIds.has(f.id))
      .map((f) => ({
        id: f.id,
        file_name: f.file_name,
        kind: f.kind,
        mime_type: f.mime_type,
        size_bytes: Number(f.size_bytes),
        width_px: f.width_px,
        height_px: f.height_px,
        dpi: f.dpi == null ? null : Number(f.dpi),
        width_in: f.width_in == null ? null : Number(f.width_in),
        height_in: f.height_in == null ? null : Number(f.height_in),
        page_count: f.page_count,
        url: fileDownloadUrl(f.id),
      })),
    layout: order.gang_mode === "builder" ? { placements: order.layout?.placements ?? [] } : null,
    items: order.gang_mode === "we_gang" ? order.items ?? [] : null,
    estimate,
    links: { admin_order_url: `${env.siteUrl()}/admin/orders/${order.id}` },
  };
  // Never send something the bot would reject.
  return OrderEmailSchema.parse(payload);
}

export function renderOrderEmail(o: OrderEmail): Mail {
  const mode = o.order.gang_mode === "builder" ? "Customer-built sheet" : "Simply DTF to gang";
  const sheet = o.order.sheet ? `${o.order.sheet.width_in}x${o.order.sheet.length_in}` : "auto";
  const subject = `[SDTF-ORDER] ${o.order_number} — ${mode} — ${sheet} × ${o.order.quantity}`;
  const s = o.shipping;
  const addrLines = [s.name, s.company, s.line1, s.line2, `${s.city}, ${s.state} ${s.postal_code}`, s.country, s.phone].filter(
    Boolean,
  ) as string[];
  const fileLines = o.files.map((f) => {
    const n =
      o.order.gang_mode === "builder"
        ? o.layout!.placements.filter((p) => p.file_id === f.id).length
        : o.items!.find((i) => i.file_id === f.id)?.quantity ?? 0;
    const size = o.order.gang_mode === "we_gang" ? ` @ ${o.items!.find((i) => i.file_id === f.id)?.width_in}" wide` : "";
    return { f, line: `${f.file_name} — ${n} pcs${size} — ${f.url}` };
  });

  const text = [
    `NEW ORDER ${o.order_number}`,
    ``,
    `Gang choice: ${o.order.gang_mode === "builder" ? "Customer built the gang sheet (Path A)" : "Customer asked Simply DTF to gang it (Path B)"}`,
    `Sheet: ${sheet}   Material: ${o.order.material.label}   Quantity: ${o.order.quantity}`,
    `Estimate: ${formatCents(o.estimate.subtotalCents)}`,
    ``,
    `CUSTOMER: ${o.customer.name ?? ""} <${o.customer.email}> ${o.customer.phone ?? ""}`,
    `SHIP TO:`,
    ...addrLines.map((l) => `  ${l}`),
    ``,
    `SPECIAL INSTRUCTIONS: ${o.order.special_instructions ?? "(none)"}`,
    ``,
    `ART FILES:`,
    ...fileLines.map((x) => `  - ${x.line}`),
    ``,
    `Admin: ${o.links.admin_order_url}`,
    ``,
    `Machine-readable payload (do not edit):`,
    encodeOrderBlock(o),
  ].join("\n");

  const html = layoutHtml(
    `New order ${o.order_number}`,
    `<p><b>Gang choice:</b> ${esc(o.order.gang_mode === "builder" ? "Customer built the gang sheet (Path A)" : "Customer asked Simply DTF to gang it (Path B)")}<br>
<b>Sheet:</b> ${esc(sheet)} &nbsp; <b>Material:</b> ${esc(o.order.material.label)} &nbsp; <b>Qty:</b> ${o.order.quantity}<br>
<b>Estimate:</b> ${formatCents(o.estimate.subtotalCents)}</p>
<p><b>Customer:</b> ${esc(o.customer.name)} &lt;${esc(o.customer.email)}&gt; ${esc(o.customer.phone)}</p>
<p><b>Ship to:</b><br>${addrLines.map(esc).join("<br>")}</p>
<p><b>Special instructions:</b><br>${esc(o.order.special_instructions ?? "(none)")}</p>
<p><b>Art files:</b></p><ul>${fileLines.map((x) => `<li><a href="${esc(x.f.url)}">${esc(x.f.file_name)}</a> — ${esc(x.line.split(" — ").slice(1, -1).join(" — "))}</li>`).join("")}</ul>
<p><a href="${esc(o.links.admin_order_url)}">Open in admin</a></p>
<pre style="font-size:11px;white-space:pre-wrap;background:#f4f4f5;padding:8px">${esc(encodeOrderBlock(o))}</pre>`,
  );

  return {
    to: env.orderInbox(),
    subject,
    text,
    html,
    replyTo: o.customer.email || undefined,
    attachments: [
      {
        filename: `${ATTACHMENT_PREFIX}${o.order_number}.json`,
        content: Buffer.from(JSON.stringify(o, null, 2)),
        contentType: "application/json",
      },
    ],
  };
}

/**
 * Build + send the structured order email for a submitted order and record the
 * outcome. Never throws: an email failure leaves the order submitted with
 * bot_status=email_failed so the admin can re-trigger.
 */
export async function sendOrderEmail(orderId: string, actor = "system"): Promise<{ ok: boolean; mail?: Mail; error?: string }> {
  const db = adminClient();
  const loaded = await loadOrder(orderId);
  if (!loaded?.order.order_number) return { ok: false, error: "Order not submitted" };
  try {
    const payload = await buildOrderEmail(loaded.order, loaded.files);
    const mail = renderOrderEmail(payload);
    const { id } = await sendMail(mail);
    await db.from("orders").update({ bot_status: "email_sent", bot_error: null } as never).eq("id", orderId);
    await logEvent(orderId, "order_email_sent", `Order email sent to ${mail.to}`, { email_id: id }, actor);
    return { ok: true, mail };
  } catch (e) {
    const msg = (e as Error).message;
    await db.from("orders").update({ bot_status: "email_failed", bot_error: msg } as never).eq("id", orderId);
    await logEvent(orderId, "order_email_failed", msg, null, actor);
    await alertAdmin(`Order email failed for ${loaded.order.order_number}`, msg, orderId).catch(() => {});
    return { ok: false, error: msg };
  }
}

export async function alertAdmin(subject: string, detail: string, orderId?: string) {
  const to = env.adminNotify();
  if (!to) return;
  const link = orderId ? `${env.siteUrl()}/admin/orders/${orderId}` : env.siteUrl() + "/admin";
  await sendMail({
    to,
    subject: `[SDTF ALERT] ${subject}`,
    text: `${detail}\n\n${link}`,
    html: layoutHtml(subject, `<p>${esc(detail)}</p><p><a href="${esc(link)}">Open in admin</a></p>`),
  });
}
