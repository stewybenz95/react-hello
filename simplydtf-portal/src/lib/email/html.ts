/** Pure email helpers (safe to use in the browser). */
export type Attachment = { filename: string; content: Buffer; contentType?: string };
export type Mail = { to: string | string[]; subject: string; html: string; text: string; attachments?: Attachment[]; replyTo?: string };

export function esc(s: string | null | undefined): string {
  return (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function layoutHtml(title: string, body: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;padding:24px">
<tr><td><h1 style="font-size:20px;margin:0 0 16px">${esc(title)}</h1>${body}
<p style="margin-top:32px;font-size:12px;color:#71717a">Simply DTF</p></td></tr></table></td></tr></table></body></html>`;
}
