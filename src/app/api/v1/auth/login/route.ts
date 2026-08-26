import { NextRequest } from "next/server";
import { z } from "zod";
import { loginUser, registerUser } from "@/lib/auth-service";
import { errorResponse, json, HttpError } from "@/lib/http";
import { clientMeta } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    const ip = clientMeta(req).ip;
    const rl = rateLimit(`login:${ip}`, 10, 10 * 60 * 1000);
    if (!rl.ok) throw new HttpError(429, "Too many sign-in attempts. Try again shortly.");
    const body = loginSchema.parse(await req.json());
    const result = await loginUser(body, clientMeta(req));
    return json(result);
  } catch (err) {
    return errorResponse(err);
  }
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  remember: z.boolean().optional(),
  totp: z.string().optional(),
});
