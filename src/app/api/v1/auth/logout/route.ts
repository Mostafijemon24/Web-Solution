import { logoutCurrent } from "@/lib/auth-service";
import { errorResponse, json } from "@/lib/http";

export async function POST() {
  try {
    await logoutCurrent();
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
