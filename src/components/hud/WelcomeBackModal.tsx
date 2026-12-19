"use client";

import type { WelcomeBackSummary } from "@/lib/types";
import {
  ArrowRight,
  Baby,
  CableCar,
  BookOpen,
  Bug,
  CloudRain,
  Coins,
  Fan,
  Fish,
  Flower2,
  Mail,
  Milk,
  Sprout,
  Store,
  TriangleAlert,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId } from "react";

export interface WelcomeBackModalProps {
  summary: WelcomeBackSummary;
  onDismiss: () => void;
  onAcceptSuggestion?: (suggestion: NonNullable<WelcomeBackSummary["letterSuggestion"]>) => void;
  /** Optional chronicle postcard written by the farm's own memory. */
  chronicleStory?: string;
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

interface AwayStat {
  key: string;
  icon: LucideIcon;
  value: string;
  label: string;
  tone: string;
  wide?: boolean;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

function chronicleWelcomeStory(summary: WelcomeBackSummary, chronicleStory?: string): string {
  const given = chronicleStory?.trim();
  if (given) return given;
  const bits: string[] = [];
  if (summary.babiesBorn > 0) {
    bits.push(
      summary.babiesBorn === 1
        ? "A little one arrived while you were away, and the crew kept a quiet watch."
        : `${summary.babiesBorn} little ones arrived while you were away, and the crew kept a quiet watch.`
    );
  }
  if ((summary.fishGrown ?? 0) > 0) bits.push("The pond kept growing, and the ducks treated the banks like a second yard.");
  if (summary.wildflowersGrown > 0) bits.push("Wildflowers took a few unused corners, the way meadows do when nobody hurries them.");
  if ((summary.scrapbookUnlocked ?? []).length > 0) bits.push("A new keepsake found its way into the scrapbook.");
  if (summary.animalsEscaped > 0) bits.push("Someone slipped a fence — they will be glad to see you.");
  if (bits.length === 0) bits.push("The meadow kept its small routines: grass, weather, and the sound of the gate.");
  return bits.slice(0, 3).join(" ");
}

export function WelcomeBackModal({ summary, onDismiss, onAcceptSuggestion, chronicleStory }: WelcomeBackModalProps) {
  const titleId = useId();
  const bodyId = useId();

  // Escape behaves like Continue.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);
  const author = summary.letterAuthor ?? "Rowan";
  const suggestion = summary.letterSuggestion;
  const keepsakes = summary.scrapbookUnlocked ?? [];

  const stats: AwayStat[] = [];
  if (summary.basketDeliveries) {
    stats.push({
      key: "baskets",
      icon: CableCar,
      value: summary.basketDeliveries.toLocaleString(),
      label: "goods delivered by basket",
      tone: "bg-[#e7f0df]!",
    });
  }
  if (summary.cropsRipened > 0) {
    stats.push({
      key: "crops",
      icon: Sprout,
      value: summary.cropsRipened.toLocaleString(),
      label: plural(summary.cropsRipened, "crop ripened", "crops ripened"),
      tone: "bg-[#e7f0df]!",
    });
  }
  if (summary.babiesBorn > 0) {
    stats.push({
      key: "babies",
      icon: Baby,
      value: summary.babiesBorn.toLocaleString(),
      label: plural(summary.babiesBorn, "baby born", "babies born"),
      tone: "bg-[#f6e2cf]!",
    });
  }
  if ((summary.fishGrown ?? 0) > 0) {
    stats.push({
      key: "fish",
      icon: Fish,
      value: summary.fishGrown.toLocaleString(),
      label: plural(summary.fishGrown, "fish grown", "fish grown"),
      tone: "bg-[#dcecec]!",
    });
  }
  if ((summary.standCoinsEarned ?? 0) > 0) {
    stats.push({
      key: "stand",
      icon: Store,
      value: `${(summary.standCoinsEarned ?? 0).toLocaleString()}c`,
      label: "stand earnings",
      tone: "bg-[var(--wheat-soft)]!",
    });
  }
  if (summary.productsReady > 0) {
    stats.push({
      key: "products",
      icon: Milk,
      value: summary.productsReady.toLocaleString(),
      label: "milk, wool & eggs",
      tone: "bg-[var(--cream)]!",
    });
  }
  if (summary.coinsFromWindmill > 0) {
    stats.push({
      key: "windmill",
      icon: Fan,
      value: `${summary.coinsFromWindmill.toLocaleString()}c`,
      label: "windmill milled",
      tone: "bg-[var(--wheat-soft)]!",
    });
  }
  if (summary.wildflowersGrown > 0) {
    stats.push({
      key: "flowers",
      icon: Flower2,
      value: summary.wildflowersGrown.toLocaleString(),
      label: plural(summary.wildflowersGrown, "wildflower patch", "wildflower patches"),
      tone: "bg-[#f3e3ee]!",
    });
  }
  if (summary.rainEvents > 0) {
    stats.push({
      key: "rain",
      icon: CloudRain,
      value: summary.rainEvents.toLocaleString(),
      label: plural(summary.rainEvents, "rain shower", "rain showers"),
      tone: "bg-[#e2ecf0]!",
    });
  }
  if (summary.pestsArrived > 0) {
    stats.push({
      key: "pests",
      icon: Bug,
      value: summary.pestsArrived.toLocaleString(),
      label: plural(summary.pestsArrived, "pest settled in", "pests settled in"),
      tone: "bg-[var(--terracotta-soft)]!",
    });
  }
  if (keepsakes.length > 0) {
    stats.push({
      key: "scrapbook",
      icon: BookOpen,
      value: keepsakes.length.toLocaleString(),
      label: `new keepsake${keepsakes.length === 1 ? "" : "s"}: ${keepsakes.join(", ")}`,
      tone: "bg-[#fff4d6]!",
      wide: true,
    });
  }

  const away = formatAway(summary.elapsedMs);
  const story = chronicleWelcomeStory(summary, chronicleStory);
  const body = summary.letterNote?.trim() || story;
  const suggestionText = suggestion?.label ? `Try: ${suggestion.label}` : "Use my suggestion";

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-[rgba(73,51,43,0.36)] pt-[max(1rem,var(--safe-top))] sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="ink-sheet animate-sheet-in font-ui relative flex max-h-[min(88dvh,40rem)] w-full max-w-md flex-col overflow-hidden rounded-t-[1.75rem] border-b-0 text-[var(--ink)] sm:rotate-[-0.6deg] sm:rounded-[1.6rem] sm:border-b-2"
      >
        {/* Inked postcard border + postage stamp */}
        <div className="pointer-events-none absolute inset-2.5 rounded-[1.3rem] border border-dashed border-[#c4a882]" aria-hidden />
        <div
          className="pointer-events-none absolute right-5 top-5 flex h-12 w-10 rotate-[4deg] flex-col items-center justify-center rounded-[4px] border-2 border-dashed border-[#b84b3d]/70 bg-[#fff6e4] sm:right-6 sm:top-6"
          aria-hidden
        >
          <Mail className="h-4 w-4 text-[#b84b3d]" strokeWidth={2.25} />
          <span className="pt-0.5 text-[7px] font-bold uppercase tracking-wider text-[#b84b3d]">Meadow</span>
        </div>

        <div className="flex justify-center pt-2 sm:hidden" aria-hidden>
          <span className="h-1.5 w-11 rounded-full bg-[var(--ink)]/25" />
        </div>

        <div className="cozy-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3 pl-[max(1.5rem,calc(var(--safe-left)+1rem))] pr-[max(1.5rem,calc(var(--safe-right)+1rem))] pt-4 sm:px-7 sm:pt-6">
          {/* Eyebrow: who wrote, how long you were gone */}
          <p className="pr-14 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8a6230]">
            Letter from {author} <span aria-hidden>·</span> away {away}
          </p>
          {/* One headline */}
          <h2 id={titleId} className="font-serif-cozy pr-14 pt-1 text-[1.65rem] font-semibold leading-tight">
            Welcome back
          </h2>
          {/* One short body */}
          <p id={bodyId} className="font-serif-cozy mt-2 border-l-2 border-[#c4a882] pl-3 text-[15px] leading-relaxed">
            {body}
          </p>
          {summary.letterNote?.trim() && story !== summary.letterNote.trim() && (
            <p className="font-serif-cozy mt-2 text-[14px] leading-relaxed text-[var(--ink-soft)]">{story}</p>
          )}

          {summary.animalsEscaped > 0 && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-2xl border-2 border-[var(--ink)] bg-[var(--terracotta)] px-3 py-2.5 text-sm text-[var(--cream)] shadow-[0_2px_0_rgba(73,51,43,0.3)]"
            >
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden />
              <p>
                <strong className="tabular-nums">
                  {summary.animalsEscaped} animal{summary.animalsEscaped === 1 ? "" : "s"}
                </strong>{" "}
                slipped a fence gap. Herd them home before night.
              </p>
            </div>
          )}

          {stats.length > 0 && (
            <ul className="mt-4 grid grid-cols-2 gap-2" aria-label="While you were away">
              {stats.map((stat) => {
                const Icon = stat.icon;
                return (
                  <li
                    key={stat.key}
                    className={`ink-card animate-pop-in flex items-center gap-2 rounded-2xl px-2.5 py-2 ${stat.tone} ${stat.wide ? "col-span-2" : ""}`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--ink)] bg-[var(--cream)]">
                      <Icon className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                    </span>
                    <span className="min-w-0 leading-tight">
                      <span className="block text-base font-bold tabular-nums">{stat.value}</span>
                      <span className={`block text-[11px] text-[var(--ink-soft)] ${stat.wide ? "" : "truncate"}`}>{stat.label}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="font-serif-cozy pt-3 text-right text-sm italic text-[#8a6230]">— {author}</p>
        </div>

        <footer className="relative flex flex-col gap-2 border-t border-dashed border-[#c4a882] bg-[#f2e1be]/80 pb-[max(1rem,calc(var(--safe-bottom)+0.5rem))] pl-[max(1.5rem,calc(var(--safe-left)+1rem))] pr-[max(1.5rem,calc(var(--safe-right)+1rem))] pt-3 sm:flex-row-reverse sm:px-7 sm:pb-5">
          <button
            type="button"
            className="ink-btn touch-target inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--wheat)] px-4 py-2.5 text-sm font-bold"
            onClick={onDismiss}
            autoFocus
          >
            Continue
            <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
          </button>
          {suggestion && (
            <button
              type="button"
              className="ink-btn touch-target inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--cream)] px-4 py-2.5 text-sm font-semibold text-[var(--forest)]"
              onClick={() => onAcceptSuggestion?.(suggestion)}
              title={suggestion.label ? `Accept plan suggestion: ${suggestion.label}` : "Accept plan suggestion"}
            >
              <Wand2 className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
              <span className="min-w-0 truncate">{suggestionText}</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
