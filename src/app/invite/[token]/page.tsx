import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { acceptInvitation } from "@/lib/auth-service";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await getSessionUser();
  if (!session) redirect(`/login?invite=${encodeURIComponent(token)}`);
  try {
    await acceptInvitation(token, session.user.id);
  } catch {
    redirect("/dashboard?invite=error");
  }
  redirect("/team?invite=accepted");
}
