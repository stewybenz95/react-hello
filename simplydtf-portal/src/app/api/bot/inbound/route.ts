import { after, NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/sign";
import { processInboundEmail } from "@/lib/bot/process";
import { OrderEmailSchema, type InboundEmail } from "@/lib/order-schema";

export const maxDuration = 300;

/**
 * Inbound-email webhook for the bot. Point your inbound-email provider here:
 *   POST /api/bot/inbound?secret=BOT_SECRET     (or header x-bot-secret)
 *
 * Accepts any of these JSON shapes:
 *  - Postmark inbound:     { Subject, TextBody, HtmlBody, Attachments:[{Name,ContentType,Content}] }
 *  - Generic / SendGrid-ish: { subject, text, html, attachments:[{filename,contentType,content}] }
 *  - The sdtf-order/v1 payload itself (for testing or custom forwarders)
 * Also accepts text/plain (the raw email body).
 */
export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-bot-secret") ?? req.nextUrl.searchParams.get("secret") ?? "";
  if (!secret || !safeEqual(secret, env.botSecret())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const ct = req.headers.get("content-type") ?? "";
  let email: InboundEmail;
  if (ct.includes("application/json")) {
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    if (b.schema === "sdtf-order/v1") {
      const parsed = OrderEmailSchema.safeParse(b);
      if (!parsed.success) return NextResponse.json({ error: "Invalid sdtf-order/v1 payload", issues: parsed.error.issues }, { status: 422 });
      email = { text: `-----BEGIN SDTF-ORDER v1-----\n${JSON.stringify(parsed.data)}\n-----END SDTF-ORDER v1-----` };
    } else {
      const atts = (b.Attachments ?? b.attachments ?? []) as Record<string, string>[];
      email = {
        subject: (b.Subject ?? b.subject) as string | undefined,
        text: (b.TextBody ?? b.text ?? b.plain) as string | undefined,
        html: (b.HtmlBody ?? b.html) as string | undefined,
        attachments: atts.map((a) => ({
          filename: a.Name ?? a.filename ?? a.name ?? "",
          contentType: a.ContentType ?? a.contentType ?? a.type,
          content: a.Content ?? a.content ?? "",
        })),
      };
    }
  } else {
    email = { text: await req.text() };
  }

  const sync = req.nextUrl.searchParams.get("sync") === "1";
  if (sync) {
    const r = await processInboundEmail(email, { actor: "bot(inbound)" });
    return NextResponse.json(r, { status: r.ok ? 200 : 422 });
  }
  // Acknowledge fast so the email provider doesn't retry; failures are recorded on the order + emailed to admin.
  after(() => processInboundEmail(email, { actor: "bot(inbound)" }).then(() => undefined));
  return NextResponse.json({ accepted: true }, { status: 202 });
}
