import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "../env";

let cached: ReturnType<typeof createClient> | null = null;

/** Service-role client. Bypasses RLS — only use after authorising the caller. */
export function adminClient() {
  if (!cached) {
    cached = createClient(env.supabaseUrl(), env.serviceRoleKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cached;
}
