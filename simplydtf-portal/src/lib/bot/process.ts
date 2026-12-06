import "server-only";
import { env } from "../env";
import { esc, layoutHtml, sendMail } from "../email/send";
import { alertAdmin, logEvent } from "../orders";
import { extractOrderFromEmail, type InboundEmail, type OrderEmail } from "../order-schema";
import { verifyFileSig } from "../sign";
import { adminClient } from "../supabase/admin";
import type { OrderRow } from "../types";
import { renderGangSheets } from "./gangsheet";
import { renderInvoiceEmail } from "./invoice";
import { invoiceFor, planSheets } from "./plan";

const MAX_ATTACH_BYTES = 30 * 1024 * 1024;

/**
 * Download an art file from its link in the email. Links to this site are
 * resolved straight from storage (no HTTP round trip); anything else is fetched.
 */
async function fetchArt(url: string): Promise<Uint8Array> {
  const u = new URL(url);
  const site = new URL(env.siteUrl());
  const m = u.pathname.match(/^\/api\/files\/([0-9a-f-]{36})\/download$/);
  if (m && u.host === site.host) {
    if (!verifyFileSig(m[1], u.searchParams.get("sig"))) throw new Error("Art link signature is invalid");
    const db = adminClient();
    const { data: row } = await db.from("order_files").select("storage_path").eq("id", m[1]).maybeSingle();
    if (!row) throw new Error(`Art file ${m[1]} no longer exists`);
    const { data, error } = await db.storage.from("artwork").download((row as { storage_path: string }).storage_path);
    if (error || !data) throw new Error(`Could not download art: ${error?.message}`);
    return new Uint8Array(await data.arrayBuffer());
  }
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`Could not download art (${res.status}) from ${u.host}`);
  return new Uint8Array(await res.arrayBuffer());
}

export type BotResult = { ok: true; orderNumber: string; skipped?: boolean } | { ok: false; error: string; orderNumber?: string };

/** Entry point for raw inbound email. */
export async function processInboundEmail(email: InboundEmail, opts: { force?: boolean; actor?: string } = {}): Promise<BotResult> {
  let order: OrderEmail;
  try {
    order = extractOrderFromEmail(email);
  } catch (e) {
    const msg = (e as Error).message;
    await alertAdmin("Bot could not parse an order email", `${msg}\n\nSubject: ${email.subject ?? "(none)"}`).catch(() => {});
    return { ok: false, error: msg };
  }
  return processOrder(order, opts);
}

/**
 * Parse → plan sheets → render PDF → store → email gang sheet to admin →
 * email invoice to customer → mark invoiced. Idempotent unless `force`.
 */
export async function processOrder(o: OrderEmail, opts: { force?: boolean; actor?: string } = {}): Promise<BotResult> {
  const db = adminClient();
  const actor = opts.actor ?? "bot";
  const { data: row } = await db.from("orders").select("*").eq("id", o.order_id).maybeSingle();
  const existing = row as OrderRow | null;
  if (!existing || existing.order_number !== o.order_number)
    return { ok: false, error: `Order ${o.order_number} not found`, orderNumber: o.order_number };
  if (existing.bot_status === "completed" && !opts.force) return { ok: true, orderNumber: o.order_number, skipped: true };
  if (existing.bot_status === "processing" && !opts.force && Date.now() - Date.parse(existing.updated_at) < 5 * 60_000)
    return { ok: true, orderNumber: o.order_number, skipped: true };

  await db
    .from("orders")
    .update({ bot_status: "processing", bot_error: null, bot_attempts: existing.bot_attempts + 1 } as never)
    .eq("id", o.order_id);
  await logEvent(o.order_id, "bot_started", `Bot attempt ${existing.bot_attempts + 1}`, null, actor);

  let stage = "planning sheets";
  try {
    const sheets = planSheets(o);

    stage = "downloading art";
    const art = new Map<string, Uint8Array>();
    for (const f of o.files) art.set(f.id, await fetchArt(f.url));

    stage = "rendering gang sheet";
    const pdf = Buffer.from(await renderGangSheets(o, sheets, art));

    stage = "storing gang sheet";
    const path = `${o.order_number}.pdf`;
    const up = await db.storage.from("gang-sheets").upload(path, pdf, { contentType: "application/pdf", upsert: true });
    if (up.error) throw new Error(up.error.message);

    stage = "emailing gang sheet";
    const invoice = invoiceFor(o, sheets);
    const adminUrl = o.links.admin_order_url;
    const sheetSummary = sheets.map((s, i) => `Sheet ${i + 1}: 22x${s.lengthIn}, ${s.placements.length} pcs`).join("\n");
    let attachNote = "Gang sheet PDF attached.";
    const attachments = [];
    if (pdf.length <= MAX_ATTACH_BYTES) attachments.push({ filename: path, content: pdf, contentType: "application/pdf" });
    else attachNote = `Gang sheet is ${(pdf.length / 1048576).toFixed(1)} MB — too big to attach. Download it from the admin page.`;
    const to = env.adminNotify();
    if (to) {
      await sendMail({
        to,
        subject: `[GANG SHEET] ${o.order_number} — ${sheets.length} sheet(s) × ${o.order.quantity}`,
        text: `${attachNote}\n\n${sheetSummary}\nMaterial: ${o.order.material.label}\nShip to: ${o.shipping.name}, ${o.shipping.city} ${o.shipping.state}\nNotes: ${o.order.special_instructions ?? "(none)"}\n\n${adminUrl}`,
        html: layoutHtml(
          `Gang sheet ready: ${o.order_number}`,
          `<p>${esc(attachNote)}</p><pre>${esc(sheetSummary)}</pre><p><b>Material:</b> ${esc(o.order.material.label)} &nbsp; <b>Print qty:</b> ${o.order.quantity}</p><p><b>Notes:</b> ${esc(o.order.special_instructions ?? "(none)")}</p><p><a href="${esc(adminUrl)}">Open in admin</a></p>`,
        ),
        attachments,
      });
    }

    stage = "emailing invoice";
    await sendMail(renderInvoiceEmail(o, invoice, env.paymentInstructions(), env.siteUrl()));

    stage = "saving";
    await db
      .from("orders")
      .update({
        bot_status: "completed",
        bot_error: null,
        gang_sheet_path: path,
        invoice_total_cents: invoice.subtotalCents,
        invoiced_at: new Date().toISOString(),
        // never move an order backwards (e.g. a forced re-run after printing)
        ...(existing.status === "submitted" ? { status: "invoiced" } : {}),
      } as never)
      .eq("id", o.order_id);
    await logEvent(
      o.order_id,
      "bot_completed",
      `Gang sheet generated (${sheets.length} sheet(s)); invoice ${invoice.subtotalCents / 100} USD emailed to customer`,
      { sheets: sheets.map((s) => ({ sheetId: s.sheetId, pieces: s.placements.length })), invoice },
      actor,
    );
    return { ok: true, orderNumber: o.order_number };
  } catch (e) {
    const msg = `Failed while ${stage}: ${(e as Error).message}`;
    await db.from("orders").update({ bot_status: "failed", bot_error: msg } as never).eq("id", o.order_id);
    await logEvent(o.order_id, "bot_failed", msg, null, actor);
    await alertAdmin(`Bot failed on ${o.order_number}`, `${msg}\n\nUse "Re-run bot" on the admin page once fixed.`, o.order_id).catch(
      () => {},
    );
    return { ok: false, error: msg, orderNumber: o.order_number };
  }
}
