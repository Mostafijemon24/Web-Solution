import { redirect } from "next/navigation";
import { getTenant, getSessionUser } from "@/lib/auth";
import { AppShell } from "@/components/layout/AppShell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (!session.user.emailVerifiedAt) redirect("/verify-email");
  const tenant = await getTenant();
  if (!tenant) redirect("/onboarding");
  return <AppShell>{children}</AppShell>;
}
