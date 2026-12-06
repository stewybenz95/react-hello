import "server-only";
import { Resend } from "resend";
import { env } from "../env";

export type { Attachment, Mail } from "./html";
import type { Mail } from "./html";
export { esc, layoutHtml } from "./html";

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
