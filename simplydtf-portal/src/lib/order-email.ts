/** Renders the structured order email (pure — shared by the server and the demo). */
import { formatCents } from "./catalog";
import { esc, layoutHtml, type Mail } from "./email/html";
import { ATTACHMENT_PREFIX, encodeOrderBlock, type OrderEmail } from "./order-schema";

export function renderOrderEmail(o: OrderEmail, to: string): Mail {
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
    to,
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
