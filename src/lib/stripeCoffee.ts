import { SITE_URL } from "@/lib/site";

/** Default tip: one coffee. Override with STRIPE_COFFEE_AMOUNT_CENTS. */
export const DEFAULT_COFFEE_AMOUNT_CENTS = 500;

/** Allowed tip sizes so the client cannot invent arbitrary charges. */
export const COFFEE_AMOUNT_OPTIONS_CENTS = [300, 500, 1000] as const;

export type CoffeeAmountCents = (typeof COFFEE_AMOUNT_OPTIONS_CENTS)[number];

export function coffeeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function coffeeCurrency(): string {
  const raw = (process.env.STRIPE_COFFEE_CURRENCY ?? "usd").trim().toLowerCase();
  return /^[a-z]{3}$/.test(raw) ? raw : "usd";
}

export function defaultCoffeeAmountCents(): number {
  const raw = Number(process.env.STRIPE_COFFEE_AMOUNT_CENTS ?? DEFAULT_COFFEE_AMOUNT_CENTS);
  if (!Number.isFinite(raw) || raw < 50) return DEFAULT_COFFEE_AMOUNT_CENTS;
  return Math.round(raw);
}

export function resolveCoffeeAmountCents(requested?: number | null): number {
  const fallback = defaultCoffeeAmountCents();
  if (requested == null || !Number.isFinite(requested)) return fallback;
  const cents = Math.round(requested);
  if ((COFFEE_AMOUNT_OPTIONS_CENTS as readonly number[]).includes(cents)) return cents;
  if (cents === fallback) return cents;
  return fallback;
}

export function coffeeReturnUrls(origin?: string | null): { success: string; cancel: string } {
  const base = (origin?.trim() || SITE_URL).replace(/\/$/, "");
  return {
    success: `${base}/?coffee=thanks&session_id={CHECKOUT_SESSION_ID}`,
    cancel: `${base}/?coffee=cancel`,
  };
}
