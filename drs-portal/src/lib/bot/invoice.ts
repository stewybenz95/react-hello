import { formatCents, type Estimate } from "../catalog";
import { esc, layoutHtml, type Mail } from "../email/send";
import type { OrderEmail } from "../order-schema";

export function renderInvoiceEmail(o: OrderEmail, inv: Estimate, paymentInstructions: string, siteUrl: string): Mail {
  const rows = inv.lines
    .map(
      (l) =>
        `<tr><td style="padding:6px 0">${esc(l.description)}</td><td align="right">${l.quantity}</td><td align="right">${formatCents(
          l.unitCents,
        )}</td><td align="right">${formatCents(l.totalCents)}</td></tr>`,
    )
    .join("");
  const s = o.shipping;
  const addr = [s.name, s.company, s.line1, s.line2, `${s.city}, ${s.state} ${s.postal_code}`, s.country].filter(Boolean) as string[];
  const html = layoutHtml(
    `Invoice for order ${o.order_number}`,
    `<p>Hi ${esc(o.customer.name ?? "there")}, thanks for your order! Here's your invoice.</p>
<table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-collapse:collapse">
<tr style="border-bottom:1px solid #e4e4e7"><th align="left">Item</th><th align="right">Qty</th><th align="right">Unit</th><th align="right">Total</th></tr>
${rows}
<tr style="border-top:1px solid #e4e4e7"><td colspan="3" align="right" style="padding-top:8px"><b>Total due</b></td><td align="right" style="padding-top:8px"><b>${formatCents(
      inv.subtotalCents,
    )}</b></td></tr></table>
<p style="font-size:12px;color:#71717a">Shipping and tax, if any, will be confirmed separately.</p>
<h3 style="font-size:15px">How to pay</h3><p>${esc(paymentInstructions)}</p>
<h3 style="font-size:15px">Shipping to</h3><p>${addr.map(esc).join("<br>")}</p>
<p><a href="${esc(siteUrl)}/dashboard/orders/${esc(o.order_id)}">View your order status</a></p>`,
  );
  const text = [
    `Invoice for order ${o.order_number}`,
    ``,
    ...inv.lines.map((l) => `${l.description}  x${l.quantity}  ${formatCents(l.unitCents)}  = ${formatCents(l.totalCents)}`),
    ``,
    `TOTAL DUE: ${formatCents(inv.subtotalCents)}`,
    ``,
    `How to pay: ${paymentInstructions}`,
    ``,
    `Shipping to:`,
    ...addr,
    ``,
    `Order status: ${siteUrl}/dashboard/orders/${o.order_id}`,
  ].join("\n");
  return { to: o.customer.email, subject: `Invoice ${o.order_number} — DRS Customs`, html, text };
}
