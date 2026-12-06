import Link from "next/link";
import { AuthCard, AuthForm } from "../AuthForm";
import { signUp } from "../actions";

export default function SignUp() {
  return (
    <AuthCard title="Create your account">
      <AuthForm
        action={signUp}
        submit="Create account"
        fields={[
          { name: "full_name", label: "Your name", autoComplete: "name" },
          { name: "email", label: "Email", type: "email", autoComplete: "email" },
          { name: "password", label: "Password (8+ characters)", type: "password", autoComplete: "new-password" },
        ]}
      />
      <p className="mt-4 text-sm">
        Already have an account? <Link className="text-brand hover:underline" href="/login">Sign in</Link>
      </p>
    </AuthCard>
  );
}
