import Link from "next/link";
import { AuthCard, AuthForm } from "../AuthForm";
import { requestReset } from "../actions";

export default function Forgot() {
  return (
    <AuthCard title="Reset your password">
      <p className="mb-4 text-sm text-zinc-600">Enter your account email and we&apos;ll send you a reset link.</p>
      <AuthForm action={requestReset} submit="Send reset link" fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }]} />
      <p className="mt-4 text-sm"><Link className="text-brand hover:underline" href="/login">Back to sign in</Link></p>
    </AuthCard>
  );
}
