import { Suspense } from "react";
import { AuthScreen } from "@/components/auth/AuthScreen";

export default function ForgotPage() {
  return (
    <Suspense>
      <AuthScreen initialMode="forgot" />
    </Suspense>
  );
}
