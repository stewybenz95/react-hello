import "server-only";
import { Resend } from "resend";
import { env } from "../env";

export type Attachment = { filename: string; content: Buffer; contentType?: string };
export type Mail = { to: string | string[]; subject: string; html: string; text: string; attachments?: Attachment[]; replyTo?: string };

/**
 * Send an email via Resend. Without RESEND_API_KEY (local dev) it logs the
 * email instead of failing, so the whole flow is testable offline.
 * Throws on delivery failure — callers decide how to degrade.
 */
export async function sendMail(mail: Mail): Promise<{ id: string }> {
  const key = env.resendKey();
  if (!key) {
    console.info(
      `\n[email:dev] to=${mail.to} subject="${mail.subject}" attachments=${(mail.attachments ?? [])
        .map((a) => `${a.filename}(${a.content.length}b)`)
        .join(",")}\n${mail.text.slice(0, 4000)}\n`,
    );
    return { id: `dev-${Date.now()}` };
  }
  const resend = new Resend(key);
  const { data, error } = await resend.emails.send({
    from: env.emailFrom(),
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    replyTo: mail.replyTo,
    attachments: mail.attachments?.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })),
  });
  if (error || !data) throw new Error(`Email send failed: ${error?.message ?? "unknown error"}`);
  return { id: data.id };
}

export function esc(s: string | null | undefined): string {
  return (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function layoutHtml(title: string, body: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;padding:24px">
<tr><td><h1 style="font-size:20px;margin:0 0 16px">${esc(title)}</h1>${body}
<p style="margin-top:32px;font-size:12px;color:#71717a">DRS Customs</p></td></tr></table></td></tr></table></body></html>`;
}
