import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { auth } from "@/auth";
import { coffeeConfigured } from "@/lib/stripeCoffee";
import { markAccountTipped } from "@/lib/supporters";

export const runtime = "nodejs";

/**
 * Verifies a completed Stripe Checkout session after redirect (`?coffee=thanks&session_id=...`)
 * and permanently marks the signed-in Google account as having tipped.
 */
export async function POST(req: NextRequest) {
  if (!coffeeConfigured()) {
    return NextResponse.json({ ok: false, error: "Stripe is not configured." }, { status: 503 });
  }

  let sessionId = "";
  try {
    const body = (await req.json()) as { sessionId?: string };
    sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
  } catch {
    sessionId = "";
  }

  if (!sessionId || !sessionId.startsWith("cs_")) {
    return NextResponse.json({ ok: false, error: "Missing or invalid checkout session id." }, { status: 400 });
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!.trim());

  try {
    const checkout = await stripe.checkout.sessions.retrieve(sessionId);
    const paid = checkout.payment_status === "paid" || checkout.status === "complete";
    const isCoffee = checkout.metadata?.kind === "buy_me_a_coffee";
    if (!paid || !isCoffee) {
      return NextResponse.json({ ok: true, tipped: false });
    }

    const authSession = await auth();
    const userId = authSession?.user?.id || checkout.metadata?.user_id || checkout.client_reference_id || "";
    const amountCents =
      typeof checkout.amount_total === "number"
        ? checkout.amount_total
        : Number(checkout.metadata?.amount_cents) || undefined;

    if (userId) {
      await markAccountTipped(userId, {
        sessionId: checkout.id,
        amountCents,
      });
    }

    return NextResponse.json({
      ok: true,
      tipped: true,
      accountRecorded: Boolean(userId),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not verify checkout session.";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
