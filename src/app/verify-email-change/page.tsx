import { redirect } from "next/navigation";
import { confirmEmailChange } from "@/lib/auth-service";

export default async function VerifyEmailChangePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token) redirect("/login");
  try {
    await confirmEmailChange(token);
  } catch {
    redirect("/login?error=email-change");
  }
  redirect("/account?email=updated");
}
