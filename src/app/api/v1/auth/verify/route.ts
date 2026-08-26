import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyEmail } from "@/lib/auth-service";
import { errorResponse, json } from "@/lib/http";
import { createSession, ensureActiveOrganizationCookie } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseUa } from "@/lib/ua";
import { clientMeta } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = z.object({ token: z.string().min(10) }).parse(await req.json());
    const { email } = await verifyEmail(body.token);
    const user = await prisma.user.findUnique({ where: { email } });
    if (user) {
      const meta = clientMeta(req);
      await createSession(user.id, { ...meta, ...parseUa(meta.userAgent) });
      await ensureActiveOrganizationCookie(user.id);
    }
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
