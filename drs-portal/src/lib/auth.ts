import "server-only";
import { redirect } from "next/navigation";
import { getUser } from "./supabase/server";
import { adminClient } from "./supabase/admin";
import { env } from "./env";

export async function requireUser(next = "/dashboard") {
  const { supabase, user } = await getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return { supabase, user };
}

export async function isAdminUser(user: { id: string; email?: string | null } | null): Promise<boolean> {
  if (!user) return false;
  if (user.email && env.adminEmails().includes(user.email.toLowerCase())) return true;
  const { data } = await adminClient().from("profiles").select("is_admin").eq("id", user.id).maybeSingle();
  return Boolean((data as { is_admin?: boolean } | null)?.is_admin);
}

export async function requireAdmin() {
  const { supabase, user } = await requireUser("/admin");
  if (!(await isAdminUser(user))) redirect("/dashboard");
  return { supabase, user };
}

/** For route handlers: returns the user or null (no redirect). */
export async function adminFromRequest() {
  const { user } = await getUser();
  return user && (await isAdminUser(user)) ? user : null;
}
