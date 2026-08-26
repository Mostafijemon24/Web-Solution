import { SecurityView } from "@/components/views/OpsViews";
import { Suspense } from "react";
export default function Page() {
  return (
    <Suspense>
      <SecurityView />
    </Suspense>
  );
}
