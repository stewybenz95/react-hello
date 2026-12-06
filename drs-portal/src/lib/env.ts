/** Server-side env access with clear errors. Never import from client components. */
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return v;
}

export const env = {
  supabaseUrl: () => req("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => req("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  serviceRoleKey: () => req("SUPABASE_SERVICE_ROLE_KEY"),
  siteUrl: () => (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, ""),
  resendKey: () => process.env.RESEND_API_KEY || "",
  emailFrom: () => process.env.EMAIL_FROM || "DRS Customs <onboarding@resend.dev>",
  orderInbox: () => req("ORDER_INBOX_EMAIL"),
  adminNotify: () => process.env.ADMIN_NOTIFY_EMAIL || process.env.ORDER_INBOX_EMAIL || "",
  adminEmails: () =>
    (process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  botMode: () => (process.env.BOT_MODE === "external" ? "external" : "inline") as "inline" | "external",
  botSecret: () => req("BOT_SECRET"),
  cronSecret: () => process.env.CRON_SECRET || "",
  paymentInstructions: () =>
    process.env.INVOICE_PAYMENT_INSTRUCTIONS ||
    "We'll follow up with payment options. Please reference your order number.",
};
