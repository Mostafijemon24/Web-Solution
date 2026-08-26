import { NextRequest } from "next/server";
import { z } from "zod";
import { requestPasswordReset, resetPassword, resendVerification, verifyEmail } from "@/lib/auth-service";
import { errorResponse, json, HttpError } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { clientMeta } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const ip = clientMeta(req).ip;
    const rl = rateLimit(`forgot:${ip}`, 5, 15 * 60 * 1000);
    if (!rl.ok) throw new HttpError(429, "Too many reset requests.");
    const body = z.object({ email: z.string().email() }).parse(await req.json());
    await requestPasswordReset(body.email);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
