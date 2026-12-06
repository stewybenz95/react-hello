import Link from "next/link";
import { getUser } from "@/lib/supabase/server";
import { isAdminUser } from "@/lib/auth";

export async function Header() {
  let user = null;
  let admin = false;
  try {
    user = (await getUser()).user;
    admin = await isAdminUser(user);
  } catch {
    // env not configured yet — render signed-out header
  }
  return (
    <header className="border-b border-zinc-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/" className="text-lg font-black tracking-tight">
          DRS <span className="text-brand">Customs</span>
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          {user ? (
            <>
              <Link className="btn-ghost" href="/order">New order</Link>
              <Link className="btn-ghost" href="/dashboard">My orders</Link>
              {admin && <Link className="btn-ghost" href="/admin">Admin</Link>}
              <form action="/auth/signout" method="post">
                <button className="btn-ghost">Sign out</button>
              </form>
            </>
          ) : (
            <>
              <Link className="btn-ghost" href="/login">Sign in</Link>
              <Link className="btn-primary" href="/signup">Create account</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
