import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_NAME: z.string().default("Web Solution"),
  APP_URL: z.string().default("http://localhost:3000"),
  SESSION_SECRET: z.string().min(16),
  ENCRYPTION_KEY: z.string().min(16),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().optional().default(""),
  SMTP_HOST: z.string().optional().default(""),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASS: z.string().optional().default(""),
  SMTP_FROM: z.string().default("Web Solution <noreply@localhost>"),
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
  MONITOR_INTERVAL_SECONDS: z.coerce.number().default(60),
  MONITOR_REQUEST_TIMEOUT_MS: z.coerce.number().default(15000),
  WORKER_CONCURRENCY: z.coerce.number().default(4),
  BF_THRESHOLD_SHORT: z.coerce.number().default(10),
  BF_WINDOW_SHORT_MINUTES: z.coerce.number().default(5),
  BF_THRESHOLD_MEDIUM: z.coerce.number().default(50),
  BF_WINDOW_MEDIUM_MINUTES: z.coerce.number().default(10),
  BF_THRESHOLD_LONG: z.coerce.number().default(100),
  BF_WINDOW_LONG_MINUTES: z.coerce.number().default(30),
  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_UPLOAD_MB: z.coerce.number().default(5),
  BILLING_PROVIDER: z.enum(["none", "stripe"]).default("none"),
  STRIPE_SECRET_KEY: z.string().optional().default(""),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(""),
  AGENT_TOKEN_TTL_DAYS: z.coerce.number().default(365),
  PAGESPEED_API_KEY: z.string().optional().default(""),
  CLOUDFLARE_API_TOKEN: z.string().optional().default(""),
  HOSTINGER_API_TOKEN: z.string().optional().default(""),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function isProd() {
  return env().NODE_ENV === "production";
}

export function emailConfigured() {
  return Boolean(env().SMTP_HOST);
}
