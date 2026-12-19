"use client";

import {
  STORIES,
  UNIQUE_PLANTS,
  chronicleAction,
  encyclopediaPages,
  farmChronicle,
  pendingDiscoveries,
  type ChronicleAction,
} from "@/sim/chronicle";
import type { FarmState, ParcelId, PlayerAction } from "@/lib/types";
import { BookOpen, Camera, Clock, Compass, Footprints, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { MeadowPostcard } from "./MeadowPostcard";

export interface ChroniclePanelProps {
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}

type ChronicleTab = "encyclopedia" | "stories" | "history" | "album";

const TABS: Array<{ id: ChronicleTab; label: string; icon: typeof BookOpen }> = [
  { id: "encyclopedia", label: "Encyclopedia", icon: Compass },
  { id: "stories", label: "Stories", icon: Sparkles },
  { id: "history", label: "History", icon: Clock },
  { id: "album", label: "Album", icon: Camera },
];

const cta =
  "ink-btn touch-target inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40";

function prefersReducedMotion(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ChroniclePanel({ state, isVisiting, onAction }: ChroniclePanelProps) {
  const now = Date.now();
  const chronicle = farmChronicle(state);
  const [tab, setTab] = useState<ChronicleTab>(chronicle?.activeStory ? "stories" : "encyclopedia");
  const [lapseIndex, setLapseIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const pages = useMemo(() => encyclopediaPages(state, now), [state, now, chronicle?.discovered.length, chronicle?.clues]);
  const finds = pendingDiscoveries(state, now);
  const snapshots = chronicle?.snapshots ?? [];
  const reduced = prefersReducedMotion();

  useEffect(() => {
    if (!playing) return;
    if (tab !== "history" || reduced || lapseIndex >= snapshots.length - 1) {
      setPlaying(false);
      return;
    }
    const id = window.setTimeout(() => setLapseIndex((i) => i + 1), 700);
    return () => window.clearTimeout(id);
  }, [playing, reduced, snapshots.length, lapseIndex, tab]);

  const send = (command: ChronicleAction) => {
    if (isVisiting) return;
    onAction(chronicleAction(command));
  };

  const emptySoil = state.tiles.find((t) =>
    state.unlockedParcels.includes(t.parcelId) && t.ground === "soil" && !t.crop && !t.structure &&
    !chronicle?.mysteryPlots.some((p) => p.x === t.x && p.z === t.z) &&
    !state.plans.some((p) => p.x === t.x && p.z === t.z)
  );
  const shot = snapshots[Math.min(lapseIndex, Math.max(0, snapshots.length - 1))];

  return (
    <section className="space-y-3" aria-label="Meadow chronicle">
      <header className="space-y-1">
        <h3 className="font-serif-cozy text-lg leading-tight">Meadow Chronicle</h3>
        <p className="text-sm leading-snug text-[var(--ink-soft)]">
          Rare finds, branching meadow stories, and the farm’s own memory. Choices wait if you step away.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="tablist" aria-label="Chronicle sections">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`ink-btn touch-target flex min-h-11 items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold ${
                active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
              }`}
              onClick={() => setTab(item.id)}
            >
              <Icon className="size-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "encyclopedia" && (
        <div className="space-y-3">
          {finds.length > 0 && (
            <ul className="space-y-2" aria-label="Finds waiting in the meadow">
              {finds.map((find) => (
                <li key={find.id} className="ink-card flex flex-col gap-2 rounded-2xl p-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm">
                    A find waits at tile {find.x},{find.z}.
                  </p>
                  <button type="button" className={`${cta} bg-[var(--wheat)]`} disabled={isVisiting} onClick={() => send({ kind: "collect_discovery", discoveryId: find.id })}>
                    Collect
                  </button>
                </li>
              ))}
            </ul>
          )}

          {chronicle?.fogMerchant && (
            <article className="ink-card space-y-2 rounded-2xl p-3">
              <h4 className="font-serif-cozy text-base">Lantern peddler</h4>
              <p className="text-sm text-[var(--ink-soft)]">Fog-night trades stay open until you return.</p>
              <div className="flex flex-col gap-2">
                {chronicle.fogMerchant.offers.map((offer) => (
                  <button
                    key={offer.id}
                    type="button"
                    className={`${cta} w-full bg-[var(--cream)]`}
                    disabled={isVisiting}
                    onClick={() => send({ kind: "trade_fog_merchant", offerId: offer.id })}
                  >
                    {offer.label}
                  </button>
                ))}
              </div>
            </article>
          )}

          {(chronicle?.mysterySeeds ?? 0) > 0 && (
            <article className="ink-card space-y-2 rounded-2xl p-3">
              <h4 className="font-serif-cozy text-base">Whisperseeds · {chronicle?.mysterySeeds}</h4>
              <p className="text-sm text-[var(--ink-soft)]">Plant on empty tilled soil. The bloom keeps its own clock.</p>
              <button
                type="button"
                className={`${cta} bg-[var(--forest)] text-[var(--cream)]`}
                disabled={isVisiting || !emptySoil}
                onClick={() => emptySoil && send({ kind: "plant_mystery_seed", x: emptySoil.x, z: emptySoil.z })}
              >
                {emptySoil ? `Plant at ${emptySoil.x},${emptySoil.z}` : "Till an empty bed first"}
              </button>
            </article>
          )}

          {(chronicle?.mysteryPlots ?? []).map((plot) => (
            <article key={`${plot.x}-${plot.z}`} className="ink-card space-y-2 rounded-2xl p-3">
              <h4 className="font-serif-cozy text-base">{UNIQUE_PLANTS[plot.plantId].title}</h4>
              <p className="text-sm tabular-nums text-[var(--ink-soft)]">{Math.round(plot.growth * 100)}% grown at {plot.x},{plot.z}</p>
              <button
                type="button"
                className={`${cta} bg-[var(--wheat)]`}
                disabled={isVisiting || plot.growth < 1}
                onClick={() => send({ kind: "harvest_unique_plant", x: plot.x, z: plot.z })}
              >
                Harvest bloom
              </button>
            </article>
          ))}

          {chronicle?.whiteDeer && (
            <button type="button" className={`${cta} w-full bg-[var(--cream)]`} disabled={isVisiting} onClick={() => send({ kind: "observe_white_deer" })}>
              Note the pale deer
            </button>
          )}
          {chronicle?.goldenFish && (
            <button type="button" className={`${cta} w-full bg-[var(--cream)]`} disabled={isVisiting} onClick={() => send({ kind: "net_golden_fish" })}>
              Admire the gilded carp
            </button>
          )}
          {(chronicle?.ruins ?? []).filter((r) => !r.explored).map((ruin) => (
            <button
              key={ruin.parcelId}
              type="button"
              className={`${cta} w-full bg-[var(--cream)]`}
              disabled={isVisiting}
              onClick={() => send({ kind: "explore_ruin", parcelId: ruin.parcelId as ParcelId })}
            >
              Read the {ruin.parcelId.replace("_", " ")} foundation
            </button>
          ))}

          <ul className="grid grid-cols-1 gap-2">
            {pages.map((page) => (
              <li key={page.id} className={`ink-card rounded-2xl p-3 ${page.unlocked ? "" : "bg-[var(--parchment-warm)]!"}`}>
                <div className="flex items-start justify-between gap-2">
                  <h4 className="font-serif-cozy text-base leading-tight">{page.unlocked ? page.title : "Unnamed find"}</h4>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-soft)]">{page.kind}</span>
                </div>
                <p className="mt-1 text-sm leading-snug text-[var(--ink-soft)]">{page.unlocked ? page.summary : page.clue}</p>
                {!page.unlocked && (
                  <button
                    type="button"
                    className={`${cta} mt-2 bg-[var(--cream)]`}
                    disabled={isVisiting}
                    onClick={() => send({ kind: "inspect_clue", entryId: page.id })}
                  >
                    Read next clue
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === "stories" && (
        <div className="space-y-3">
          {chronicle?.activeStory ? (
            <article className="ink-card space-y-2 rounded-2xl p-3">
              <h4 className="font-serif-cozy text-lg leading-tight">{chronicle.activeStory.title}</h4>
              <p className="font-serif-cozy text-[15px] leading-relaxed">{chronicle.activeStory.body}</p>
              {chronicle.activeStory.contractAccepted ? (
                <button
                  type="button"
                  className={`${cta} w-full bg-[var(--wheat)]`}
                  disabled={isVisiting}
                  onClick={() => send({ kind: "fulfill_circus_contract" })}
                >
                  Deliver {chronicle.activeStory.contractPumpkins ?? 8} pumpkins
                </button>
              ) : (
                <div className="flex flex-col gap-2">
                  {(STORIES[chronicle.activeStory.kind]?.choices ?? []).map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      className={`${cta} w-full flex-col items-start bg-[var(--cream)] px-3 py-2 text-left`}
                      disabled={isVisiting}
                      onClick={() => send({ kind: "choose_story", storyId: chronicle.activeStory!.id, choiceId: choice.id })}
                    >
                      <span>{choice.label}</span>
                      <span className="text-[11px] font-normal text-[var(--ink-soft)]">{choice.hint}</span>
                    </button>
                  ))}
                </div>
              )}
            </article>
          ) : (
            <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 bg-[var(--parchment-deep)]/50 px-3 py-3 text-sm leading-snug">
              No open story just now. Storms, stray sheep, beaver dams, and circus wagons arrive while you play — and wait if you leave.
            </p>
          )}
          {(chronicle?.storyLog.length ?? 0) > 0 && (
            <ol className="space-y-2">
              {[...(chronicle?.storyLog ?? [])].reverse().slice(0, 8).map((entry) => (
                <li key={`${entry.storyId}-${entry.at}`} className="ink-well rounded-2xl px-3 py-2 text-sm leading-snug">
                  {entry.note}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {tab === "history" && (
        <div className="space-y-3">
          <article className="ink-card space-y-2 rounded-2xl p-3">
            <h4 className="font-serif-cozy text-base">Time-lapse</h4>
            {snapshots.length === 0 ? (
              <p className="text-sm text-[var(--ink-soft)]">The album camera is still warming up.</p>
            ) : (
              <>
                {shot?.map && <MeadowPostcard shot={shot} />}
                <p className="text-sm tabular-nums">
                  Day {shot?.dayCount ?? 0} · {shot?.season} · {shot?.crops ?? 0} crops · {shot?.animals ?? 0} animals · {shot?.parcels ?? 1} parcels
                </p>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, snapshots.length - 1)}
                  value={Math.min(lapseIndex, snapshots.length - 1)}
                  aria-label="Time-lapse day"
                  className="w-full accent-[var(--forest)]"
                  onChange={(event) => {
                    setPlaying(false);
                    setLapseIndex(Number(event.target.value));
                  }}
                />
                <button
                  type="button"
                  className={`${cta} bg-[var(--forest)] text-[var(--cream)]`}
                  onClick={() => {
                    if (reduced) setLapseIndex((i) => (i + 1) % snapshots.length);
                    else {
                      if (lapseIndex >= snapshots.length - 1) setLapseIndex(0);
                      setPlaying(!playing);
                    }
                  }}
                >
                  {reduced ? "Next view" : playing ? "Pause time-lapse" : "Play time-lapse"}
                </button>
              </>
            )}
          </article>
          <article className="ink-card space-y-2 rounded-2xl p-3">
            <h4 className="flex items-center gap-1.5 font-serif-cozy text-base">
              <Footprints className="size-4" aria-hidden />
              Living traces
            </h4>
            <p className="text-sm text-[var(--ink-soft)]">
              {chronicle?.footprints.length ?? 0} fresh {chronicle?.footprints[0]?.kind ?? "mud"} prints · {chronicle?.memories.length ?? 0} farmer memories · farm day {chronicle?.farmAgeDays ?? state.clock.dayCount}
            </p>
            <ul className="space-y-1.5">
              {[...(chronicle?.memories ?? [])].reverse().slice(0, 6).map((memory) => (
                <li key={memory.id} className="text-sm leading-snug">
                  <strong>{memory.farmerName}:</strong> {memory.text}
                </li>
              ))}
            </ul>
          </article>
        </div>
      )}

      {tab === "album" && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(chronicle?.album ?? []).map((page) => {
            const view = snapshots.reduce<typeof shot | undefined>((best, frame) =>
              !best || Math.abs(frame.at - page.at) < Math.abs(best.at - page.at) ? frame : best, undefined);
            return (
            <li key={page.id} className="ink-card overflow-hidden rounded-2xl">
              <div className="relative bg-[var(--wheat-soft)] px-3 py-2">
                {view?.map && <MeadowPostcard shot={view} />}
                <span className="inline-block rounded-full border border-[var(--ink)]/30 bg-[var(--cream)]/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider">
                  {page.illustration.replace("_", " ")}
                </span>
              </div>
              <div className="space-y-1 p-3">
                <h4 className="font-serif-cozy text-base leading-tight">{page.title}</h4>
                <p className="text-sm leading-snug text-[var(--ink-soft)]">{page.caption}</p>
                <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">Day {page.dayCount}</p>
              </div>
            </li>
          );})}
        </ul>
      )}
    </section>
  );
}
