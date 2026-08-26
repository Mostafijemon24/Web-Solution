import { redirect } from "next/navigation";
import { getSessionUser, getTenant } from "@/lib/auth";

export default async function HomePage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (!session.user.emailVerifiedAt) redirect("/verify-email");
  const tenant = await getTenant();
  if (!tenant) redirect("/onboarding");
  redirect("/dashboard");
}
