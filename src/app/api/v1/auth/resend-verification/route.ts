import { NextRequest } from "next/server";
import { z } from "zod";
import { resendVerification } from "@/lib/auth-service";
import { errorResponse, json } from "@/lib/http";

export async function POST(req: NextRequest) {
  try {
    const body = z.object({ email: z.string().email() }).parse(await req.json());
    await resendVerification(body.email);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
