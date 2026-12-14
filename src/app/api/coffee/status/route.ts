import { NextResponse } from "next/server";
import { auth } from "@/auth";
import {
  COFFEE_AMOUNT_OPTIONS_CENTS,
  coffeeConfigured,
  coffeeCurrency,
  defaultCoffeeAmountCents,
} from "@/lib/stripeCoffee";
import { hasAccountTipped } from "@/lib/supporters";

export const runtime = "nodejs";

/** Public probe so the HUD knows if Stripe is wired and whether the signed-in account already tipped. */
export async function GET() {
  const configured = coffeeConfigured();
  const session = await auth().catch(() => null);
  const hasTipped = session?.user?.id ? await hasAccountTipped(session.user.id) : false;
  return NextResponse.json({
    configured,
    hasTipped,
    currency: coffeeCurrency(),
    defaultAmountCents: defaultCoffeeAmountCents(),
    amountOptionsCents: configured ? COFFEE_AMOUNT_OPTIONS_CENTS : [],
  });
}
