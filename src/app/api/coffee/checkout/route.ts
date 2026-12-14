import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { auth } from "@/auth";
import {
  coffeeConfigured,
  coffeeCurrency,
  coffeeReturnUrls,
  resolveCoffeeAmountCents,
} from "@/lib/stripeCoffee";

export const runtime = "nodejs";

type CheckoutBody = {
  amountCents?: number;
};

export async function POST(req: NextRequest) {
  if (!coffeeConfigured()) {
    return NextResponse.json(
      { error: "Stripe is not configured. Add STRIPE_SECRET_KEY to the environment." },
      { status: 503 }
    );
  }

  let body: CheckoutBody = {};
  try {
    body = (await req.json()) as CheckoutBody;
  } catch {
    body = {};
  }

  const amountCents = resolveCoffeeAmountCents(body.amountCents);
  const currency = coffeeCurrency();
  const origin = req.headers.get("origin") ?? req.nextUrl.origin;
  const { success, cancel } = coffeeReturnUrls(origin);

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!.trim());
  const authSession = await auth().catch(() => null);
  const userId = authSession?.user?.id ?? undefined;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      submit_type: "donate",
      billing_address_collection: "auto",
      // Tip flow: skip Stripe Managed Payments product-tax requirements.
      managed_payments: { enabled: false },
      ...(userId ? { client_reference_id: userId } : {}),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency,
            unit_amount: amountCents,
            product_data: {
              name: "Buy me a coffee",
              description: "A tip for Hearth Meadow Farm — thank you for keeping the meadow growing.",
            },
          },
        },
      ],
      success_url: success,
      cancel_url: cancel,
      metadata: {
        kind: "buy_me_a_coffee",
        amount_cents: String(amountCents),
        ...(userId ? { user_id: userId } : {}),
      },
    });

    if (!session.url) {
      return NextResponse.json({ error: "Stripe did not return a checkout URL." }, { status: 502 });
    }

    return NextResponse.json({
      url: session.url,
      sessionId: session.id,
      amountCents,
      currency,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Checkout failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
