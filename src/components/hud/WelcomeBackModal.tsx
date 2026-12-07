"use client";

import type { WelcomeBackSummary } from "@/lib/types";
import {
  ArrowRight,
  Baby,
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

interface AwayStat {
  key: string;
  icon: LucideIcon;
  value: string;
  label: string;
  tone: string;
  wide?: boolean;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

export function WelcomeBackModal({ summary, onDismiss, onAcceptSuggestion }: WelcomeBackModalProps) {
  const titleId = useId();
  const author = summary.letterAuthor ?? "Rowan";
  const suggestion = summary.letterSuggestion;
  const keepsakes = summary.scrapbookUnlocked ?? [];

  const stats: AwayStat[] = [];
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

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-[rgba(73,51,43,0.36)] p-0 sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="animate-sheet-in font-ui relative flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[1.75rem] border-2 border-b-0 border-[#8a6230] bg-[#f6ead2] text-[var(--ink)] shadow-[0_-6px_24px_rgba(73,51,43,0.18)] sm:rotate-[-0.6deg] sm:rounded-[1.6rem] sm:border-b-2 sm:shadow-[0_10px_0_rgba(73,51,43,0.16),0_18px_42px_rgba(73,51,43,0.22)]"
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

        <div className="cozy-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-3 pt-4 sm:px-7 sm:pt-6">
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#8a6230]">Away Letter</p>
          <h2 id={titleId} className="font-serif-cozy pr-14 pt-1 text-2xl leading-snug">
            A Letter from {author}
          </h2>
          <p className="font-serif-cozy pt-2 text-sm italic text-[var(--ink-soft)]">
            While you were away for {formatAway(summary.elapsedMs)}...
          </p>
          {summary.letterNote && (
            <p className="font-serif-cozy mt-3 border-l-2 border-[#c4a882] pl-3 text-[15px] leading-relaxed">{summary.letterNote}</p>
          )}

          {stats.length > 0 ? (
            <ul className="mt-4 grid grid-cols-2 gap-2">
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
          ) : (
            <p className="font-serif-cozy mt-4 text-sm">The meadow stayed peaceful while you were gone.</p>
          )}

          {summary.animalsEscaped > 0 && (
            <div className="mt-3 flex items-start gap-2 rounded-2xl border-2 border-[var(--ink)] bg-[var(--terracotta)] px-3 py-2.5 text-sm text-[var(--cream)] shadow-[0_2px_0_rgba(73,51,43,0.3)]">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden />
              <p>
                <strong className="tabular-nums">
                  {summary.animalsEscaped} animal{summary.animalsEscaped === 1 ? "" : "s"}
                </strong>{" "}
                slipped a fence gap. Herd them home before night.
              </p>
            </div>
          )}

          <p className="font-serif-cozy pt-4 text-right text-base italic text-[#8a6230]">— {author}</p>
        </div>

        <footer className="relative flex flex-col gap-2 border-t border-dashed border-[#c4a882] bg-[#f2e1be]/80 px-6 pb-[max(1rem,var(--safe-bottom))] pt-3 sm:flex-row-reverse sm:px-7 sm:pb-5">
          <button
            type="button"
            className="ink-btn touch-target inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[var(--wheat)] px-4 py-2.5 text-sm font-bold"
            onClick={onDismiss}
            autoFocus
          >
            Step back outside
            <ArrowRight className="h-4 w-4" strokeWidth={2.5} aria-hidden />
          </button>
          {suggestion && (
            <button
              type="button"
              className="ink-btn touch-target inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--forest)] px-4 py-2.5 text-sm font-semibold text-[var(--cream)]"
              onClick={() => onAcceptSuggestion?.(suggestion)}
            >
              <Wand2 className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
              <span className="min-w-0">
                Accept Plan Suggestion{suggestion.label ? ` · ${suggestion.label}` : ""}
              </span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
