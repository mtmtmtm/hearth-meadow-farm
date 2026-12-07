"use client";

import { FARM_EVENTS_CATALOG, MAX_FARMERS, SEASON_META, SEASON_ORDER } from "@/lib/catalog";
import type { FarmEventType, FarmState, PlayerAction, VillageOrder, WeatherType } from "@/lib/types";
import { useDeviceLayout } from "@/components/hud/useDeviceLayout";
import {
  BookOpen,
  CloudLightning,
  CloudRain,
  Coins,
  House,
  Locate,
  PenLine,
  SlidersHorizontal,
  Star,
  Store,
  Sun,
  Users,
  Volume2,
  VolumeX,
  Wheat,
  Wind,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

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
  const className = "h-3.5 w-3.5 shrink-0";
  if (weather === "rain") return <CloudRain className={className} strokeWidth={2.25} />;
  if (weather === "storm") return <CloudLightning className={className} strokeWidth={2.25} />;
  if (weather === "breezy") return <Wind className={className} strokeWidth={2.25} />;
  return <Sun className={className} strokeWidth={2.25} />;
}

interface PopoverPos {
  left: number;
  top: number;
  width: number;
}

function clampPopover(anchor: DOMRect, preferredWidth: number, align: "start" | "end"): PopoverPos {
  const margin = 8;
  const width = Math.min(preferredWidth, window.innerWidth - margin * 2);
  let left = align === "end" ? anchor.right - width : anchor.left;
  left = Math.max(margin, Math.min(left, window.innerWidth - margin - width));
  return { left, top: anchor.bottom + 6, width };
}

const chip =
  "ink-btn touch-target inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--cream)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]";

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
  const layout = useDeviceLayout();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(state.name);
  const [peekOpen, setPeekOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [peekPos, setPeekPos] = useState<PopoverPos | null>(null);
  const [menuPos, setMenuPos] = useState<PopoverPos | null>(null);
  const peekRef = useRef<HTMLDivElement>(null);
  const peekBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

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
  const seasonAccent = SEASON_META[season].accentColor;
  const seasonLabel = SEASON_META[season].label;
  const seasonDay = state.clock.dayInSeason ?? state.clock.dayCount;
  const reputation = state.reputation ?? 0;
  const journalAlert = journalNeedsAttention(state, now);
  const merchant = state.merchantCart && !state.merchantCart.fulfilled ? state.merchantCart : null;
  const enclosureUrgent = alarm || damaged > 0;

  useEffect(() => {
    if (!editing) setDraft(state.name);
  }, [editing, state.name]);

  useEffect(() => {
    if (!peekOpen && !menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (peekOpen && !peekRef.current?.contains(target)) setPeekOpen(false);
      if (menuOpen && !menuRef.current?.contains(target)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPeekOpen(false);
      setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, peekOpen]);

  useLayoutEffect(() => {
    if (!peekOpen && !menuOpen) return;
    const place = () => {
      if (peekOpen && peekBtnRef.current) {
        setPeekPos(clampPopover(peekBtnRef.current.getBoundingClientRect(), 272, "start"));
      }
      if (menuOpen && menuBtnRef.current) {
        setMenuPos(clampPopover(menuBtnRef.current.getBoundingClientRect(), 292, "end"));
      }
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [menuOpen, peekOpen, layout.width, layout.height]);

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

  const penClass = enclosureUrgent
    ? "bg-[var(--terracotta)] text-[var(--cream)]"
    : secure
      ? "bg-[var(--forest)] text-[var(--cream)]"
      : "bg-[var(--cream)] text-[var(--ink)]";

  const nameControl = editing && !isVisiting ? (
    <input
      autoFocus
      value={draft}
      maxLength={32}
      aria-label="Farm name"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commitName}
      onKeyDown={(event) => {
        if (event.key === "Enter") commitName();
        if (event.key === "Escape") {
          event.stopPropagation();
          setEditing(false);
        }
      }}
      className="ink-panel select-text font-serif-cozy w-36 rounded-full bg-[var(--cream)] px-3 py-1 text-sm outline-none"
    />
  ) : isVisiting ? (
    <span className={`${chip} max-w-[11rem] font-serif-cozy`}>
      <span className="truncate">{state.name}</span>
    </span>
  ) : (
    <button type="button" className={`${chip} font-serif-cozy max-w-[11rem]`} onClick={() => setEditing(true)} title="Rename the farm">
      <span className="truncate">{state.name}</span>
      <PenLine className="h-3 w-3 shrink-0 opacity-70" strokeWidth={2.25} />
    </button>
  );

  const journalButton = (compact: boolean) => (
    <button
      type="button"
      className={`${chip} relative`}
      onClick={onOpenJournal}
      title="Farm Journal"
      aria-label={journalAlert ? "Farm Journal, needs attention" : "Farm Journal"}
    >
      <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
      <span className={compact ? "max-[380px]:sr-only" : undefined}>Journal</span>
      {journalAlert && (
        <span
          className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-[var(--cream)] bg-[var(--terracotta)]"
          aria-hidden
        />
      )}
    </button>
  );

  const seasonControl = (
    <div className="relative shrink-0" ref={peekRef}>
      <button
        ref={peekBtnRef}
        type="button"
        className={chip}
        style={{ backgroundColor: seasonAccent, color: "#49332B", borderColor: "#49332B" }}
        aria-expanded={peekOpen}
        aria-haspopup="dialog"
        onClick={() => {
          setMenuOpen(false);
          setPeekOpen((open) => !open);
        }}
        title="Peek at the time, weather, and world events"
      >
        <WeatherGlyph weather={state.clock.weather} />
        {layout.isMobile || layout.isCompact ? (
          <span className="tabular-nums">
            {seasonLabel.slice(0, 3)} {seasonDay}
          </span>
        ) : (
          <>
            <span>
              {seasonLabel} · Day <span className="tabular-nums">{seasonDay}</span> · {clock.name}{" "}
              <span className="tabular-nums">{clock.clock}</span>
            </span>
            <span style={{ color: "#49332B" }}>{weatherWord(state.clock.weather)}</span>
          </>
        )}
      </button>
      {peekOpen && peekPos && (
        <div
          role="dialog"
          aria-label="Time, season, and weather"
          className="ink-panel cozy-scroll pointer-events-auto fixed z-50 max-h-[min(70dvh,26rem)] overflow-y-auto rounded-2xl p-2.5"
          style={{ left: peekPos.left, top: peekPos.top, width: peekPos.width }}
        >
          <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Time of day</p>
          <div className="flex flex-wrap gap-1">
            {TIME_PRESETS.map((preset) => {
              const active = Math.abs(state.clock.timeOfDay - preset.time) < 0.045;
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={chip}
                  style={active ? { background: "var(--forest)", color: "var(--cream)" } : undefined}
                  onClick={() => onAction({ type: "set_time_debug", timeOfDay: preset.time })}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <p className="px-1 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Season</p>
          <div className="flex flex-wrap gap-1">
            {SEASON_ORDER.map((id) => {
              const active = season === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={chip}
                  style={active ? { background: "var(--forest)", color: "var(--cream)" } : undefined}
                  onClick={() => onAction({ type: "set_season_debug", season: id })}
                >
                  {SEASON_META[id].label}
                </button>
              );
            })}
          </div>
          <p className="px-1 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Weather</p>
          <div className="flex flex-wrap gap-1">
            {WEATHER_PRESETS.map((preset) => {
              const active = state.clock.weather === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={chip}
                  style={active ? { background: "var(--forest)", color: "var(--cream)" } : undefined}
                  onClick={() => onAction({ type: "set_weather_debug", weather: preset.id })}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <p className="px-1 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">World Events</p>
          <div className="flex flex-wrap gap-1">
            {WORLD_EVENT_PEEKS.map((preset) => {
              const active = state.activeEvent?.type === preset.id && Date.now() < state.activeEvent.endsAt;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`${chip} px-2 py-0.5 text-[10px]`}
                  style={active ? { background: "var(--forest)", color: "var(--cream)" } : undefined}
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
  );

  const purse = (
    <span className="ink-pill inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--wheat)] px-2.5 py-1 text-sm font-semibold text-[var(--ink)]">
      <Coins className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
      <span className="tabular-nums">{state.coins.toLocaleString()}</span>
    </span>
  );

  const eventPill = activeEvent ? (
    <div className="ink-panel pointer-events-none inline-flex max-w-full shrink-0 items-center gap-2 rounded-full px-3 py-1 text-xs text-[var(--ink)]">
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
          · {EVENT_PILL_EFFECT[activeEvent.type]} · <span className="tabular-nums">{formatEventRemaining(eventRemaining)}</span>
        </span>
      </span>
    </div>
  ) : null;

  const visitingBar = isVisiting ? (
    <div className="ink-panel pointer-events-auto flex w-fit max-w-full shrink-0 flex-wrap items-center gap-1.5 rounded-full px-2.5 py-1 text-xs">
      <span className="font-medium">Visiting {ownerLabel}&apos;s Farm</span>
      <button type="button" className={chip} onClick={onLeaveNote}>
        Leave Guestbook Note
      </button>
      <button type="button" className={`${chip} bg-[var(--wheat)]`} onClick={onReturnHome}>
        <House className="h-3.5 w-3.5" strokeWidth={2.25} />
        Return Home
      </button>
    </div>
  ) : null;

  const menuRow =
    "ink-btn touch-target flex w-full items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2 text-left text-xs font-medium";

  if (layout.isMobile) {
    return (
      <div className="safe-top safe-x pointer-events-none absolute inset-x-0 top-0 z-30">
        <div className="no-scrollbar pointer-events-auto flex items-center gap-1 overflow-x-auto">
          <div className="flex min-w-0 items-center gap-1">
            {purse}
            {seasonControl}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {journalButton(true)}
            {!isVisiting && (
              <button type="button" className={chip} onClick={onOpenShop} aria-label="Shop">
                <Store className="h-3.5 w-3.5" strokeWidth={2.25} />
                <span className="max-[380px]:sr-only">Shop</span>
              </button>
            )}
            <div className="relative shrink-0" ref={menuRef}>
              <button
                ref={menuBtnRef}
                type="button"
                className="ink-btn touch-target inline-flex items-center justify-center rounded-full bg-[var(--parchment)] px-2.5 text-[var(--ink)]"
                aria-expanded={menuOpen}
                aria-haspopup="dialog"
                aria-label="Farm Menu"
                title="Farm Menu"
                onClick={() => {
                  setPeekOpen(false);
                  setMenuOpen((open) => !open);
                }}
              >
                <SlidersHorizontal className="h-4 w-4" strokeWidth={2.25} />
              </button>
              {menuOpen && menuPos && (
                <div
                  role="dialog"
                  aria-label="Farm Menu"
                  className="ink-sheet cozy-scroll pointer-events-auto fixed z-50 flex max-h-[min(72dvh,28rem)] flex-col gap-1.5 overflow-y-auto rounded-3xl p-2.5"
                  style={{ left: menuPos.left, top: menuPos.top, width: menuPos.width }}
                >
                  <p className="font-serif-cozy px-1 text-sm font-semibold">Farm Menu</p>
                  <div className="ink-card rounded-2xl px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Farm Name</p>
                    <div className="mt-1">{nameControl}</div>
                  </div>
                  <div className="ink-card flex items-center justify-between rounded-2xl px-3 py-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Star className="h-3.5 w-3.5 fill-[#e6a83a] text-[#8a6230]" strokeWidth={2.25} />
                      Reputation
                    </span>
                    <span className="tabular-nums font-semibold">{reputation}</span>
                  </div>
                  {!isVisiting && (
                    <button
                      type="button"
                      className={menuRow}
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenFarmers();
                      }}
                      title={crewCount < MAX_FARMERS ? "Open Farmhands and hire help" : "Your farm crew"}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5" strokeWidth={2.25} />
                        <span className="tabular-nums">{crewLabel}</span>
                      </span>
                      {crewCount < MAX_FARMERS && <span className="font-semibold text-[var(--forest)]">Hire</span>}
                    </button>
                  )}
                  {!isVisiting && (
                    <button
                      type="button"
                      className={menuRow}
                      style={feedLow ? { background: "#f6c453" } : undefined}
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenFeed();
                      }}
                      title="Buy or craft warehouse feed"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Wheat className="h-3.5 w-3.5" strokeWidth={2.25} />
                        <span className="tabular-nums">{feedCount} Feed</span>
                      </span>
                      <span className="font-semibold text-[var(--forest)]">Supply</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={menuRow}
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenNeighbors();
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" strokeWidth={2.25} />
                      Neighbors / Visit
                    </span>
                  </button>
                  <button
                    type="button"
                    className={menuRow}
                    onClick={onToggleMute}
                    aria-pressed={muted}
                    aria-label={muted ? "Unmute meadow sounds" : "Audio Mute"}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {muted ? (
                        <VolumeX className="h-3.5 w-3.5" strokeWidth={2.25} />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" strokeWidth={2.25} />
                      )}
                      {muted ? "Unmute" : "Audio Mute"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={menuRow}
                    onClick={() => {
                      setMenuOpen(false);
                      onCenterCamera();
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Locate className="h-3.5 w-3.5" strokeWidth={2.25} />
                      Center Camera
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`${menuRow} ${penClass}`}
                    style={enclosureUrgent ? { animation: "fence-gap-pulse 1.6s ease-out infinite" } : undefined}
                    onClick={() => {
                      setMenuOpen(false);
                      focusAlarm();
                    }}
                    title={alarm ? "Center on the gap or escaped animal" : "Enclosure"}
                  >
                    <span>{penLabel}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {(enclosureUrgent || merchant || activeEvent || isVisiting) && (
          <div className="no-scrollbar pointer-events-auto mt-1.5 flex max-w-[calc(100%-2.75rem)] items-center gap-1.5 overflow-x-auto">
            {enclosureUrgent && (
              <button
                type="button"
                onClick={focusAlarm}
                className={`ink-btn pointer-events-auto inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ${penClass}`}
                style={{ animation: "fence-gap-pulse 1.6s ease-out infinite" }}
                title="Center on the gap or escaped animal"
              >
                {penLabel}
              </button>
            )}
            {merchant && (
              <button
                type="button"
                className="ink-btn pointer-events-auto inline-flex shrink-0 items-center rounded-full bg-[var(--terracotta)] px-2.5 py-1 text-xs font-semibold text-[var(--wheat)]"
                onClick={() => {
                  onFocusCoord?.(merchant.x, merchant.z);
                  onOpenJournal();
                }}
              >
                Merchant at Gate
              </button>
            )}
            {eventPill}
            {visitingBar}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="safe-top safe-x pointer-events-none absolute inset-x-0 top-0 z-30">
      <div className="ink-panel no-scrollbar pointer-events-auto flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full px-1.5 py-1">
        {nameControl}
        {purse}
        <span className={chip} title="Village reputation">
          <Star className="h-3.5 w-3.5 fill-[#e6a83a] text-[#8a6230]" strokeWidth={2.25} />
          <span className="tabular-nums">{reputation}</span>
        </span>
        {seasonControl}
        <button
          type="button"
          onClick={focusAlarm}
          className={`ink-btn touch-target inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium ${penClass}`}
          style={enclosureUrgent ? { animation: "fence-gap-pulse 1.6s ease-out infinite" } : undefined}
          title={alarm ? "Center on the gap or escaped animal" : "Enclosure"}
        >
          {penLabel}
        </button>
        {merchant && (
          <button
            type="button"
            className="ink-btn touch-target inline-flex shrink-0 items-center rounded-full bg-[var(--terracotta)] px-2.5 py-1 text-xs font-semibold text-[var(--wheat)]"
            onClick={() => {
              onFocusCoord?.(merchant.x, merchant.z);
              onOpenJournal();
            }}
          >
            Merchant
          </button>
        )}
        <span className="mx-0.5 h-5 w-px shrink-0 bg-[var(--ink)]/20" aria-hidden />
        {!isVisiting && (
          <button
            type="button"
            className="ink-btn touch-target inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--wheat)] px-2.5 py-1 text-xs font-medium"
            onClick={onOpenFarmers}
            title={crewCount < MAX_FARMERS ? "Open Farmhands and hire help" : "Your farm crew"}
          >
            <Users className="h-3.5 w-3.5" strokeWidth={2.25} />
            <span className="tabular-nums">{crewLabel}</span>
            {crewCount < MAX_FARMERS && <span className="text-[10px] font-semibold text-[var(--forest)]">Hire</span>}
          </button>
        )}
        {!isVisiting && (
          <button
            type="button"
            className="ink-btn touch-target inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
            style={{ background: feedLow ? "#f6c453" : "var(--cream)" }}
            onClick={onOpenFeed}
            title="Buy or craft warehouse feed"
          >
            <Wheat className="h-3.5 w-3.5" strokeWidth={2.25} />
            <span className="tabular-nums">{feedCount} Feed</span>
          </button>
        )}
        {journalButton(false)}
        {!isVisiting && (
          <button type="button" className={chip} onClick={onOpenShop}>
            <Store className="h-3.5 w-3.5" strokeWidth={2.25} />
            Shop
          </button>
        )}
        <button type="button" className={chip} onClick={onOpenNeighbors}>
          <Users className="h-3.5 w-3.5" strokeWidth={2.25} />
          Neighbors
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
      </div>

      {(activeEvent || isVisiting) && (
        <div className="mt-1.5 flex max-w-[calc(100%-3.25rem)] flex-col items-start gap-1.5">
          {eventPill}
          {visitingBar}
        </div>
      )}
    </div>
  );
}
