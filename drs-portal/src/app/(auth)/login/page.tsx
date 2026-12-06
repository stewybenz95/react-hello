import Link from "next/link";
import { AuthCard, AuthForm } from "../AuthForm";
import { signIn } from "../actions";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <AuthCard title="Sign in">
      {error && <p className="alert-error mb-4">{error}</p>}
      <AuthForm
        action={signIn}
        submit="Sign in"
        hidden={{ next: next ?? "/dashboard" }}
        fields={[
          { name: "email", label: "Email", type: "email", autoComplete: "email" },
          { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
        ]}
      />
      <div className="mt-4 flex justify-between text-sm">
        <Link className="text-brand hover:underline" href="/forgot-password">Forgot password?</Link>
        <Link className="text-brand hover:underline" href="/signup">Create account</Link>
      </div>
    </AuthCard>
  );
}
