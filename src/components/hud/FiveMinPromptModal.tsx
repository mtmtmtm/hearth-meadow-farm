"use client";

import { startBuyMeACoffee } from "@/lib/buyCoffee";
import { Coffee, Cloud, LogIn, X } from "lucide-react";
import { signIn } from "next-auth/react";
import { useEffect, useId, useState } from "react";

export interface FiveMinPromptModalProps {
  open: boolean;
  showLogin: boolean;
  showTip: boolean;
  currency?: string;
  amountOptionsCents?: number[];
  defaultAmountCents?: number;
  onDismiss: () => void;
}

function formatAmount(cents: number, currency: string): string {
  const code = currency.toUpperCase();
  const amount = cents / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(cents % 100 === 0 ? 0 : 2)}`;
  }
}

export function FiveMinPromptModal({
  open,
  showLogin,
  showTip,
  currency = "usd",
  amountOptionsCents = [300, 500, 1000],
  defaultAmountCents = 500,
  onDismiss,
}: FiveMinPromptModalProps) {
  const titleId = useId();
  const [authBusy, setAuthBusy] = useState(false);
  const [tipBusy, setTipBusy] = useState(false);
  const [selectedCents, setSelectedCents] = useState<number>(defaultAmountCents);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCents(defaultAmountCents);
  }, [defaultAmountCents]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onDismiss]);

  if (!open || (!showLogin && !showTip)) return null;

  const options = amountOptionsCents.length > 0 ? amountOptionsCents : [defaultAmountCents];

  const handleSignIn = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setError(null);
    try {
      await signIn("google", { callbackUrl: "/" });
    } catch {
      setError("Could not open Google sign-in. Please try again.");
      setAuthBusy(false);
    }
  };

  const handleTip = async () => {
    if (tipBusy) return;
    setTipBusy(true);
    setError(null);
    const result = await startBuyMeACoffee(selectedCents);
    if (!result.ok) {
      setError(result.error);
      setTipBusy(false);
    }
  };

  const heading =
    showLogin && showTip
      ? "Settling into Hearth Meadow?"
      : showLogin
        ? "Keep your meadow safe"
        : "Enjoying Hearth Meadow?";

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-[var(--ink)]/35 px-[max(var(--safe-left),var(--safe-right))] sm:items-center sm:px-[max(1rem,var(--safe-left),var(--safe-right))] sm:py-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-sheet animate-sheet-in font-ui flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl text-[var(--ink)] sm:rounded-3xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 px-4 pb-2 pt-4 sm:px-5">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--ink-soft)]">
              Five minutes on the farm
            </p>
            <h2 id={titleId} className="font-serif-cozy mt-0.5 text-xl leading-tight sm:text-2xl">
              {heading}
            </h2>
          </div>
          <button
            type="button"
            className="ink-btn touch-target flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--cream)]"
            onClick={onDismiss}
            aria-label="Close"
          >
            <X className="size-4" strokeWidth={2.5} aria-hidden />
          </button>
        </header>

        <div className="cozy-scroll flex flex-col gap-3 overflow-y-auto px-4 pb-[max(1rem,var(--safe-bottom))] pt-2 sm:px-5 sm:pb-5">
          {showLogin && (
            <section className="ink-card flex flex-col gap-2.5 rounded-2xl p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--forest)] text-[var(--cream)]">
                  <Cloud className="size-4" strokeWidth={2.25} aria-hidden />
                </span>
                <div className="min-w-0">
                  <h3 className="font-serif-cozy text-base font-semibold leading-tight">
                    Sign in with Google
                  </h3>
                  <p className="pt-0.5 text-xs leading-snug text-[var(--ink-soft)]">
                    Sync your farm to the cloud so you can pick up right where you left off on any device, and share your meadow with neighbors.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleSignIn()}
                className="ink-btn touch-target inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--forest)] px-4 py-2 text-xs font-semibold text-[var(--cream)] disabled:opacity-50"
              >
                <LogIn className="size-4" strokeWidth={2.25} aria-hidden />
                {authBusy ? "Opening Google…" : "Sign in with Google"}
              </button>
            </section>
          )}

          {showTip && (
            <section className="ink-card flex flex-col gap-2.5 rounded-2xl bg-[var(--wheat-soft)]/70! p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--wheat)] text-[var(--ink)]">
                  <Coffee className="size-4" strokeWidth={2.25} aria-hidden />
                </span>
                <div className="min-w-0">
                  <h3 className="font-serif-cozy text-base font-semibold leading-tight">
                    Buy the meadow a coffee
                  </h3>
                  <p className="pt-0.5 text-xs leading-snug text-[var(--ink-soft)]">
                    Hearth Meadow is free and cozy with no ads. If it brought a calm moment to your day, a small tip helps keep it growing.
                  </p>
                </div>
              </div>

              {options.length > 1 && (
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tip amount">
                  {options.map((cents) => {
                    const active = selectedCents === cents;
                    return (
                      <button
                        key={cents}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setSelectedCents(cents)}
                        className={`ink-btn touch-target min-h-9 flex-1 rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${
                          active
                            ? "bg-[var(--ink)] text-[var(--cream)]"
                            : "bg-[var(--cream)] text-[var(--ink)]"
                        }`}
                      >
                        {formatAmount(cents, currency)}
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                disabled={tipBusy}
                onClick={() => void handleTip()}
                className="ink-btn touch-target inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--wheat)] px-4 py-2 text-xs font-semibold text-[var(--ink)] disabled:opacity-50"
              >
                <Coffee className="size-4" strokeWidth={2.25} aria-hidden />
                {tipBusy ? "Opening checkout…" : `Leave a ${formatAmount(selectedCents, currency)} tip`}
              </button>
            </section>
          )}

          {error && (
            <p role="alert" className="text-center text-xs font-semibold text-[var(--terracotta)]">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={onDismiss}
            className="touch-target mx-auto inline-flex min-h-10 items-center justify-center rounded-full px-4 py-1.5 text-xs font-semibold text-[var(--ink-soft)] hover:text-[var(--ink)]"
          >
            Maybe later
          </button>
        </div>
      </div>
    </div>
  );
}
