import { NextRequest } from "next/server";
import { z } from "zod";
import { resetPassword } from "@/lib/auth-service";
import { errorResponse, json } from "@/lib/http";

export async function POST(req: NextRequest) {
  try {
    const body = z.object({ token: z.string().min(10), password: z.string().min(8) }).parse(await req.json());
    await resetPassword(body.token, body.password);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
