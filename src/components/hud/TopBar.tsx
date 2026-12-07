"use client";

import { FARM_EVENTS_CATALOG, MAX_FARMERS, SEASON_META, SEASON_ORDER } from "@/lib/catalog";
import type { FarmEventType, FarmState, PlayerAction, VillageOrder, WeatherType } from "@/lib/types";
import {
  BookOpen,
  CloudLightning,
  CloudRain,
  Coins,
  House,
  Locate,
  PenLine,
  Star,
  Store,
  Sun,
  Users,
  Volume2,
  VolumeX,
  Wheat,
  Wind,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

const TIME_PRESETS = [
  { label: "Morning", time: 0.32 },
  { label: "Golden", time: 0.72 },
  { label: "Night", time: 0.9 },
] as const;

const WEATHER_PRESETS: Array<{ id: WeatherType; label: string }> = [
  { id: "sunny", label: "Sunny" },
  { id: "rain", label: "Rain" },
  { id: "storm", label: "Storm" },
];

const WORLD_EVENT_PEEKS: Array<{ id: FarmEventType; label: string }> = [
  { id: "rainbow_bloom", label: "Rainbow" },
  { id: "butterfly_swarm", label: "Butterflies" },
  { id: "market_festival", label: "Festival" },
  { id: "firefly_night", label: "Fireflies" },
  { id: "morning_dew", label: "Dew" },
  { id: "meadow_visitor", label: "Visitor" },
];

const EVENT_PILL_EFFECT: Record<FarmEventType, string> = {
  rainbow_bloom: "Crops & pond fish grow +40% faster",
  butterfly_swarm: "+30% pollinator crop speedup",
  market_festival: "Warehouse goods sell for +35%",
  firefly_night: "Herds stay extra calm & cozy",
  morning_dew: "Fresh dew on every field & pond",
  meadow_visitor: "Gift seeds & feed at the Warehouse",
};

function formatEventRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export interface TopBarProps {
  state: FarmState;
  muted: boolean;
  isVisiting: boolean;
  visitingFarmLabel?: string;
  onToggleMute: () => void;
  onAction: (action: PlayerAction) => void;
  onOpenShop: () => void;
  onOpenNeighbors: () => void;
  onCenterCamera: () => void;
  onFocusCoord?: (x: number, z: number) => void;
  onReturnHome: () => void;
  onLeaveNote: () => void;
  onOpenFarmers: () => void;
  onOpenFeed: () => void;
  onOpenJournal: () => void;
}

function clockParts(timeOfDay: number): { name: string; clock: string } {
  const t = ((timeOfDay % 1) + 1) % 1;
  const hours = t * 24;
  const hour = Math.floor(hours);
  const minute = Math.floor((hours - hour) * 60);
  const suffix = hour >= 12 ? "pm" : "am";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const clock = `${hour12}:${minute.toString().padStart(2, "0")} ${suffix}`;
  let name = "Night";
  if (t >= 0.22 && t < 0.3) name = "Dawn";
  else if (t >= 0.3 && t < 0.46) name = "Morning";
  else if (t >= 0.46 && t < 0.66) name = "Midday";
  else if (t >= 0.66 && t < 0.82) name = "Golden";
  else if (t >= 0.82 && t < 0.9) name = "Dusk";
  return { name, clock };
}

function orderCanDeliver(state: FarmState, order: VillageOrder, now: number): boolean {
  if (order.completed || order.expiresAt <= now) return false;
  return order.items.every((item) => (state.inventory.harvest[item.itemId] ?? 0) >= item.qty);
}

function journalNeedsAttention(state: FarmState, now: number): boolean {
  if ((state.wishes ?? []).some((wish) => wish.completed && !wish.claimed)) return true;
  return (state.villageOrders ?? []).some((order) => orderCanDeliver(state, order, now));
}

function weatherWord(weather: WeatherType): string {
  if (weather === "sunny") return "Sunny";
  if (weather === "breezy") return "Breezy";
  if (weather === "rain") return "Rain";
  return "Storm";
}

function WeatherGlyph({ weather }: { weather: WeatherType }) {
  const className = "h-3.5 w-3.5";
  if (weather === "rain") return <CloudRain className={className} strokeWidth={2.25} />;
  if (weather === "storm") return <CloudLightning className={className} strokeWidth={2.25} />;
  if (weather === "breezy") return <Wind className={className} strokeWidth={2.25} />;
  return <Sun className={className} strokeWidth={2.25} />;
}

const chip =
  "ink-btn inline-flex items-center gap-1.5 rounded-full bg-[var(--cream)] px-2.5 py-1 text-xs text-[var(--ink)]";

export function TopBar({
  state,
  muted,
  isVisiting,
  visitingFarmLabel,
  onToggleMute,
  onAction,
  onOpenShop,
  onOpenNeighbors,
  onCenterCamera,
  onFocusCoord,
  onReturnHome,
  onLeaveNote,
  onOpenFarmers,
  onOpenFeed,
  onOpenJournal,
}: TopBarProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(state.name);
  const [peekOpen, setPeekOpen] = useState(false);
  const peekRef = useRef<HTMLDivElement>(null);
  const clock = clockParts(state.clock.timeOfDay);
  const escaped = state.enclosure.escapedAnimalIds.length;
  const gaps = state.enclosure.openGaps.length;
  const damaged = state.enclosure.damagedFences.length;
  const alarm = escaped > 0 || gaps > 0;
  const secure = !alarm && state.enclosure.closedPenCount > 0 && damaged === 0;
  const ownerLabel = visitingFarmLabel?.trim() || "a neighbor";
  const crewCount = state.farmers.length;
  const crewLabel = crewCount === 1 ? "1 Farmer" : `${crewCount} Farmers`;
  const feedCount = state.inventory.feed ?? 0;
  const feedLow = feedCount <= 3;
  const now = Date.now();
  const activeEvent = state.activeEvent && now < state.activeEvent.endsAt ? state.activeEvent : null;
  const eventRemaining = activeEvent ? activeEvent.endsAt - now : 0;
  const season = state.clock.season ?? "spring";
  const seasonLabel = SEASON_META[season].label;
  const seasonDay = state.clock.dayInSeason ?? state.clock.dayCount;
  const reputation = state.reputation ?? 0;
  const journalAlert = journalNeedsAttention(state, now);
  const merchant = state.merchantCart && !state.merchantCart.fulfilled ? state.merchantCart : null;

  useEffect(() => {
    if (!editing) setDraft(state.name);
  }, [editing, state.name]);

  useEffect(() => {
    if (!peekOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!peekRef.current?.contains(event.target as Node)) setPeekOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [peekOpen]);

  const commitName = () => {
    const name = draft.trim();
    if (name && name !== state.name) onAction({ type: "set_farm_name", name, ownerName: state.ownerName });
    setEditing(false);
  };

  const focusAlarm = () => {
    const animal = state.animals.find((candidate) => state.enclosure.escapedAnimalIds.includes(candidate.id));
    if (animal) {
      onFocusCoord?.(animal.x, animal.z);
      return;
    }
    const spot = state.enclosure.openGaps[0] ?? state.enclosure.damagedFences[0];
    if (spot) onFocusCoord?.(spot.x + 0.5, spot.z + 0.5);
  };

  let penLabel = "Open Meadow";
  if (escaped > 0 && (gaps > 0 || damaged > 0)) penLabel = `Fence Gap / ${escaped} Escaped!`;
  else if (escaped > 0) penLabel = `${escaped} Escaped!`;
  else if (gaps > 0) penLabel = "Fence Gap";
  else if (damaged > 0) penLabel = "Damaged Fence";
  else if (secure) penLabel = "Pens Secure";

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-30 p-3">
      <style>{`@keyframes fence-gap-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(184, 75, 61, 0.45); } 70% { box-shadow: 0 0 0 8px rgba(184, 75, 61, 0); } }`}</style>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5">
          {editing && !isVisiting ? (
            <input
              autoFocus
              value={draft}
              maxLength={32}
              aria-label="Farm name"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commitName}
              onKeyDown={(event) => {
                if (event.key === "Enter") commitName();
                if (event.key === "Escape") setEditing(false);
              }}
              className="ink-panel select-text w-40 rounded-full bg-[var(--cream)] px-3 py-1 text-sm outline-none"
            />
          ) : isVisiting ? (
            <span className={`${chip} max-w-[12rem]`}>
              <span className="truncate text-sm">{state.name}</span>
            </span>
          ) : (
            <button type="button" className={chip} onClick={() => setEditing(true)} title="Rename the farm">
              <span className="max-w-[10rem] truncate text-sm">{state.name}</span>
              <PenLine className="h-3 w-3 opacity-70" strokeWidth={2.25} />
            </button>
          )}

          <span className="inline-flex items-center gap-1 rounded-full border-2 border-[var(--ink)] bg-[var(--wheat)] px-2.5 py-1 text-sm shadow-[0_2px_0_rgba(73,51,43,0.3)]">
            <Coins className="h-3.5 w-3.5" strokeWidth={2.25} />
            {state.coins.toLocaleString()}
          </span>

          {reputation > 0 && (
            <span className={chip} title="Village reputation">
              <Star className="h-3.5 w-3.5 fill-[#e6a83a] text-[#8a6230]" strokeWidth={2.25} />
              {reputation}
            </span>
          )}

          <div className="relative" ref={peekRef}>
            <button
              type="button"
              className={chip}
              aria-expanded={peekOpen}
              onClick={() => setPeekOpen((open) => !open)}
              title="Peek at the time, weather, and world events"
            >
              <WeatherGlyph weather={state.clock.weather} />
              <span>
                {seasonLabel} · Day {seasonDay} · {clock.name} {clock.clock}
              </span>
              <span className="text-[var(--ink-soft)]">{weatherWord(state.clock.weather)}</span>
            </button>
            {peekOpen && (
              <div className="ink-panel absolute left-0 top-[calc(100%+0.4rem)] z-40 w-60 rounded-2xl p-2.5">
                <p className="px-1 pb-1 text-[10px] uppercase tracking-wide text-[var(--ink-soft)]">Time of day</p>
                <div className="flex flex-wrap gap-1">
                  {TIME_PRESETS.map((preset) => {
                    const active = Math.abs(state.clock.timeOfDay - preset.time) < 0.045;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className={`${chip} ${active ? "bg-[var(--forest)] text-[var(--cream)]" : ""}`}
                        onClick={() => onAction({ type: "set_time_debug", timeOfDay: preset.time })}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <p className="px-1 pb-1 pt-2 text-[10px] uppercase tracking-wide text-[var(--ink-soft)]">Season</p>
                <div className="flex flex-wrap gap-1">
                  {SEASON_ORDER.map((id) => {
                    const active = season === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`${chip} ${active ? "bg-[var(--forest)] text-[var(--cream)]" : ""}`}
                        onClick={() => onAction({ type: "set_season_debug", season: id })}
                      >
                        {SEASON_META[id].label}
                      </button>
                    );
                  })}
                </div>
                <p className="px-1 pb-1 pt-2 text-[10px] uppercase tracking-wide text-[var(--ink-soft)]">Weather</p>
                <div className="flex flex-wrap gap-1">
                  {WEATHER_PRESETS.map((preset) => {
                    const active = state.clock.weather === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`${chip} ${active ? "bg-[var(--forest)] text-[var(--cream)]" : ""}`}
                        onClick={() => onAction({ type: "set_weather_debug", weather: preset.id })}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <p className="px-1 pb-1 pt-2 text-[10px] uppercase tracking-wide text-[var(--ink-soft)]">World Events</p>
                <div className="flex flex-wrap gap-1">
                  {WORLD_EVENT_PEEKS.map((preset) => {
                    const active = state.activeEvent?.type === preset.id && Date.now() < state.activeEvent.endsAt;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`${chip} px-2 py-0.5 text-[10px] ${active ? "bg-[var(--forest)] text-[var(--cream)]" : ""}`}
                        onClick={() => onAction({ type: "trigger_event_debug", eventType: preset.id })}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: FARM_EVENTS_CATALOG[preset.id].accentColor }}
                          aria-hidden
                        />
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className={`${chip} mt-2 w-full justify-center bg-[var(--wheat)]`}
                  onClick={() => onAction({ type: "spawn_merchant_debug" })}
                >
                  Call Merchant Cart
                </button>
              </div>
            )}
          </div>

          {merchant && (
            <button
              type="button"
              className="ink-btn inline-flex items-center gap-1.5 rounded-full border-2 border-[var(--ink)] bg-[var(--terracotta)] px-2.5 py-1 text-xs text-[var(--wheat)] shadow-[0_2px_0_rgba(73,51,43,0.3)]"
              onClick={() => {
                onFocusCoord?.(merchant.x, merchant.z);
                onOpenJournal();
              }}
            >
              Merchant at Gate!
            </button>
          )}

          <button
            type="button"
            onClick={focusAlarm}
            className={`ink-btn inline-flex items-center rounded-full px-2.5 py-1 text-xs ${
              alarm || damaged > 0
                ? "bg-[var(--terracotta)] text-[var(--cream)]"
                : secure
                  ? "bg-[var(--forest)] text-[var(--cream)]"
                  : "bg-[var(--cream)] text-[var(--ink)]"
            }`}
            style={alarm || damaged > 0 ? { animation: "fence-gap-pulse 1.6s ease-out infinite" } : undefined}
            title={alarm ? "Center on the gap or escaped animal" : "Enclosure"}
          >
            {penLabel}
          </button>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          {!isVisiting && (
            <button
              type="button"
              className="ink-btn inline-flex items-center gap-1.5 rounded-full bg-[var(--wheat)] px-2.5 py-1 text-xs"
              onClick={onOpenFarmers}
              title={crewCount < MAX_FARMERS ? "Open Farmhands and hire help" : "Your farm crew"}
            >
              <Users className="h-3.5 w-3.5" strokeWidth={2.25} />
              {crewLabel}
              {crewCount < MAX_FARMERS && <span className="text-[10px] text-[var(--forest)]">+ Hire</span>}
            </button>
          )}
          {!isVisiting && (
            <button
              type="button"
              className={`ink-btn inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${
                feedLow ? "bg-[#f6c453] text-[var(--ink)]" : "bg-[var(--cream)] text-[var(--ink)]"
              }`}
              onClick={onOpenFeed}
              title="Buy or craft warehouse feed"
            >
              <Wheat className="h-3.5 w-3.5" strokeWidth={2.25} />
              {feedCount} Feed
            </button>
          )}
          <button type="button" className={`${chip} relative`} onClick={onOpenJournal} title="Farm Journal">
            <BookOpen className="h-3.5 w-3.5" strokeWidth={2.25} />
            Journal
            {journalAlert && (
              <span
                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-[var(--cream)] bg-[var(--terracotta)]"
                aria-hidden
              />
            )}
          </button>
          {!isVisiting && (
            <button type="button" className={chip} onClick={onOpenShop}>
              <Store className="h-3.5 w-3.5" strokeWidth={2.25} />
              Shop & Market
            </button>
          )}
          <button type="button" className={chip} onClick={onOpenNeighbors}>
            <Users className="h-3.5 w-3.5" strokeWidth={2.25} />
            Neighbors / Visit
          </button>
          <button
            type="button"
            className={chip}
            onClick={onToggleMute}
            aria-pressed={muted}
            aria-label={muted ? "Unmute meadow sounds" : "Audio Mute"}
            title={muted ? "Unmute" : "Audio Mute"}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" strokeWidth={2.25} /> : <Volume2 className="h-3.5 w-3.5" strokeWidth={2.25} />}
          </button>
          <button type="button" className={chip} onClick={onCenterCamera} aria-label="Center Camera" title="Center Camera">
            <Locate className="h-3.5 w-3.5" strokeWidth={2.25} />
          </button>
        </div>
      </div>

      {activeEvent && (
        <div className="pointer-events-none mt-2 flex max-w-full">
          <div className="ink-panel inline-flex max-w-full items-center gap-2 rounded-full bg-[var(--cream)] px-3 py-1 text-xs text-[var(--ink)] shadow-[0_2px_0_rgba(73,51,43,0.18)]">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--ink)]/40"
              style={{ background: FARM_EVENTS_CATALOG[activeEvent.type].accentColor }}
              aria-hidden
            />
            <span className="min-w-0 leading-tight">
              <span aria-hidden>✦ </span>
              {activeEvent.title || FARM_EVENTS_CATALOG[activeEvent.type].title}
              <span className="text-[var(--ink-soft)]">
                {" "}
                · {EVENT_PILL_EFFECT[activeEvent.type]} · {formatEventRemaining(eventRemaining)}
              </span>
            </span>
          </div>
        </div>
      )}

      {isVisiting && (
        <div className="pointer-events-auto ink-panel mx-auto mt-2 flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-full px-3 py-1.5 text-sm">
          <span>Visiting {ownerLabel}&apos;s Farm</span>
          <button type="button" className={chip} onClick={onLeaveNote}>
            Leave Guestbook Note
          </button>
          <button type="button" className={`${chip} bg-[var(--wheat)]`} onClick={onReturnHome}>
            <House className="h-3.5 w-3.5" strokeWidth={2.25} />
            Return Home
          </button>
        </div>
      )}
    </div>
  );
}
