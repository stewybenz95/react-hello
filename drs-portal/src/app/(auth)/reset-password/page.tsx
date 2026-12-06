import { AuthCard, AuthForm } from "../AuthForm";
import { updatePassword } from "../actions";

export default function Reset() {
  return (
    <AuthCard title="Choose a new password">
      <AuthForm
        action={updatePassword}
        submit="Update password"
        fields={[
          { name: "password", label: "New password", type: "password", autoComplete: "new-password" },
          { name: "confirm", label: "Confirm new password", type: "password", autoComplete: "new-password" },
        ]}
      />
    </AuthCard>
  );
}
