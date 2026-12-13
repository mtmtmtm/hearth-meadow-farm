/** Client helper: open Stripe Checkout for a meadow tip. */
export async function startBuyMeACoffee(amountCents?: number): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/coffee/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(amountCents != null ? { amountCents } : {}),
    });
    const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !data.url) {
      return { ok: false, error: data.error ?? "Could not start checkout." };
    }
    window.location.assign(data.url);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not start checkout." };
  }
}
