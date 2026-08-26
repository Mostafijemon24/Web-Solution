import { Suspense } from "react";
import { AuthScreen } from "@/components/auth/AuthScreen";

export default function VerifyPage() {
  return (
    <Suspense>
      <AuthScreen initialMode="verify" />
    </Suspense>
  );
}
