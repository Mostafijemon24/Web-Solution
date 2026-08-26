import { env } from "../env";

export type BillingProvider = {
  name: string;
  createCheckout?: (opts: { organizationId: string; planKey: string }) => Promise<{ url: string }>;
  portal?: (opts: { organizationId: string }) => Promise<{ url: string }>;
  cancel?: (opts: { organizationId: string }) => Promise<void>;
};

const noneProvider: BillingProvider = {
  name: "none",
};

export function billingProvider(): BillingProvider {
  const kind = env().BILLING_PROVIDER;
  if (kind === "stripe") {
    return {
      name: "stripe",
      async createCheckout() {
        throw new Error("Stripe is configured but checkout is not connected yet. Set STRIPE_SECRET_KEY and complete provider wiring.");
      },
    };
  }
  return noneProvider;
}

export const PLAN_CATALOG = [
  { key: "free", name: "Free", priceCents: 0, websiteLimit: 1, memberLimit: 2, unit: "/mo", sites: "1 website" },
  { key: "starter", name: "Starter", priceCents: 1900, websiteLimit: 10, memberLimit: 5, unit: "/mo", sites: "10 websites" },
  { key: "professional", name: "Professional", priceCents: 3900, websiteLimit: 25, memberLimit: 10, unit: "/mo", sites: "25 websites" },
  { key: "agency", name: "Agency", priceCents: 7900, websiteLimit: 100, memberLimit: 20, unit: "/mo", sites: "100 websites" },
  { key: "enterprise", name: "Enterprise", priceCents: 0, websiteLimit: 9999, memberLimit: 9999, unit: "", sites: "Unlimited", custom: true },
] as const;
