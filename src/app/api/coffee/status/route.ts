import { NextResponse } from "next/server";
import {
  COFFEE_AMOUNT_OPTIONS_CENTS,
  coffeeConfigured,
  coffeeCurrency,
  defaultCoffeeAmountCents,
} from "@/lib/stripeCoffee";

export const runtime = "nodejs";

/** Public probe so the HUD can show Buy Me a Coffee only when Stripe is wired. */
export async function GET() {
  const configured = coffeeConfigured();
  return NextResponse.json({
    configured,
    currency: coffeeCurrency(),
    defaultAmountCents: defaultCoffeeAmountCents(),
    amountOptionsCents: configured ? COFFEE_AMOUNT_OPTIONS_CENTS : [],
  });
}
