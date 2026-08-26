import { WebsitesView } from "@/components/views/WebsitesView";
import { Suspense } from "react";
export default function Page() {
  return (
    <Suspense>
      <WebsitesView />
    </Suspense>
  );
}
