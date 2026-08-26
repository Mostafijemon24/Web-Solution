import { NextRequest } from "next/server";
import { registerSchema, registerUser } from "@/lib/auth-service";
import { errorResponse, json, HttpError } from "@/lib/http";
import { clientMeta } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    const ip = clientMeta(req).ip;
    const rl = rateLimit(`register:${ip}`, 8, 60 * 60 * 1000);
    if (!rl.ok) throw new HttpError(429, "Too many accounts created from this network.");
    const body = registerSchema.parse(await req.json());
    const result = await registerUser(body, clientMeta(req));
    return json(result, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
