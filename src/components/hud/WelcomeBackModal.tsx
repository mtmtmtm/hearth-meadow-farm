"use client";

import type { WelcomeBackSummary } from "@/lib/types";
import { useId } from "react";

export interface WelcomeBackModalProps {
  summary: WelcomeBackSummary;
  onDismiss: () => void;
  onAcceptSuggestion?: (suggestion: NonNullable<WelcomeBackSummary["letterSuggestion"]>) => void;
}

function formatAway(elapsedMs: number): string {
  const safe = Math.max(0, elapsedMs);
  const minutes = Math.round(safe / 60000);
  if (minutes < 1) {
    const seconds = Math.max(1, Math.round(safe / 1000));
    return `${seconds} second${seconds === 1 ? "" : "s"}`;
  }
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours < 36) {
    if (remainder === 0) return `${hours} hour${hours === 1 ? "" : "s"}`;
    return `${hours} hour${hours === 1 ? "" : "s"} and ${remainder} minute${remainder === 1 ? "" : "s"}`;
  }
  const days = Math.max(1, Math.round(hours / 24));
  return `${days} day${days === 1 ? "" : "s"}`;
}

export function WelcomeBackModal({ summary, onDismiss, onAcceptSuggestion }: WelcomeBackModalProps) {
  const titleId = useId();
  const author = summary.letterAuthor ?? "Rowan";
  const suggestion = summary.letterSuggestion;
  const lines: string[] = [];
  if (summary.cropsRipened > 0) {
    lines.push(`${summary.cropsRipened} crop${summary.cropsRipened === 1 ? "" : "s"} ripened in the beds.`);
  }
  if (summary.babiesBorn > 0) {
    lines.push(`${summary.babiesBorn} baby animal${summary.babiesBorn === 1 ? "" : "s"} arrived in the pasture.`);
  }
  if ((summary.fishGrown ?? 0) > 0) {
    lines.push(`${summary.fishGrown} pond fish grew full size while you were away.`);
  }
  if ((summary.standCoinsEarned ?? 0) > 0) {
    lines.push(`The roadside stand earned ${summary.standCoinsEarned} coin${summary.standCoinsEarned === 1 ? "" : "s"}.`);
  }
  if ((summary.scrapbookUnlocked ?? []).length > 0) {
    lines.push(`New scrapbook keepsakes: ${summary.scrapbookUnlocked?.join(", ")}.`);
  }
  if (summary.productsReady > 0) {
    lines.push(`${summary.productsReady} milk, wool, or egg${summary.productsReady === 1 ? "" : "s"} came ready.`);
  }
  if (summary.rainEvents > 0) {
    lines.push(`${summary.rainEvents} rain shower${summary.rainEvents === 1 ? "" : "s"} passed over the meadow.`);
  }
  if (summary.pestsArrived > 0) {
    lines.push(`${summary.pestsArrived} pest${summary.pestsArrived === 1 ? "" : "s"} settled in while you were gone.`);
  }
  if (summary.wildflowersGrown > 0) {
    lines.push(`${summary.wildflowersGrown} patch${summary.wildflowersGrown === 1 ? "" : "es"} of wildflowers opened.`);
  }
  if (summary.coinsFromWindmill > 0) {
    lines.push(`The windmill milled ${summary.coinsFromWindmill} coin${summary.coinsFromWindmill === 1 ? "" : "s"}.`);
  }

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[rgba(73,51,43,0.32)] p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-md rotate-[-0.6deg] rounded-[1.6rem] border-2 border-[#8a6230] bg-[#f6ead2] px-5 py-5 text-[#49332b] shadow-[0_10px_0_rgba(73,51,43,0.16)]"
      >
        <div className="pointer-events-none absolute inset-3 rounded-[1.2rem] border border-dashed border-[#c4a882]" aria-hidden />
        <p className="text-[11px] uppercase tracking-[0.18em] text-[#8a6230]">Away Letter</p>
        <h2 id={titleId} className="pt-1 text-xl leading-snug">
          A Letter from {author}
        </h2>
        <p className="pt-2 text-sm italic text-[#6e5549]">While you were away for {formatAway(summary.elapsedMs)}...</p>
        {summary.letterNote && <p className="pt-2 text-sm leading-relaxed">{summary.letterNote}</p>}
        {lines.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1.5 text-sm">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm">The meadow stayed peaceful while you were gone.</p>
        )}
        {summary.animalsEscaped > 0 && (
          <p className="mt-3 rounded-2xl bg-[var(--terracotta)] px-3 py-2 text-sm text-[var(--cream)]">
            {summary.animalsEscaped} animal{summary.animalsEscaped === 1 ? "" : "s"} slipped a fence gap. Herd them home before night.
          </p>
        )}
        {suggestion && (
          <button
            type="button"
            className="ink-btn mt-4 rounded-full bg-[var(--forest)] px-4 py-2 text-sm text-[var(--cream)]"
            onClick={() => onAcceptSuggestion?.(suggestion)}
          >
            Accept Plan Suggestion{suggestion.label ? ` · ${suggestion.label}` : ""}
          </button>
        )}
        <p className="pt-4 text-right text-sm italic text-[#8a6230]">— {author}</p>
        <button type="button" className="ink-btn mt-2 rounded-full bg-[var(--wheat)] px-4 py-2 text-sm" onClick={onDismiss}>
          Step back outside
        </button>
      </div>
    </div>
  );
}
