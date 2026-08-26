import { Suspense } from "react";
import { AuthScreen } from "@/components/auth/AuthScreen";

export default function ResetPage() {
  return (
    <Suspense>
      <AuthScreen initialMode="reset" />
    </Suspense>
  );
}
