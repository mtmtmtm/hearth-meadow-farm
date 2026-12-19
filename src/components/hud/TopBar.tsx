"use client";

import { FARM_EVENTS_CATALOG, FISH_CATALOG, HEARTH_MEALS, MAX_FARMERS, SEASON_META, SEASON_ORDER } from "@/lib/catalog";
import type { FarmEventType, FarmState, ForecastDay, PlayerAction, SeasonLedgerState, VillageOrder, WeatherType } from "@/lib/types";
import { farmerWageBreakdown } from "@/sim/progression";
import { chronicleHudBadge } from "@/sim/chronicle";
import { useDeviceLayout } from "@/components/hud/useDeviceLayout";
import {
  BookOpen,
  CloudFog,
  CloudLightning,
  CloudRain,
  Coffee,
  Coins,
  Flame,
  House,
  Locate,
  LogIn,
  LogOut,
  PenLine,
  Rainbow,
  SlidersHorizontal,
  Snowflake,
  Star,
  Store,
  Sun,
  Users,
  Volume2,
  VolumeX,
  Waves,
  Wheat,
  Wind,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import { startBuyMeACoffee } from "@/lib/buyCoffee";

const TIME_PRESETS = [
  { label: "Morning", time: 0.32 },
  { label: "Golden", time: 0.72 },
  { label: "Night", time: 0.9 },
] as const;

const WEATHER_WORD: Record<WeatherType, string> = {
  sunny: "Sunny",
  breezy: "Breezy",
  rain: "Rain",
  storm: "Storm",
  fog: "Fog",
  blizzard: "Blizzard",
  flood: "Flood",
  brushfire: "Brushfire",
  rainbow: "Rainbow",
};

const WEATHER_PRESETS: Array<{ id: WeatherType; label: string }> = (Object.keys(WEATHER_WORD) as WeatherType[]).map(
  (id) => ({ id, label: WEATHER_WORD[id] })
);

const WORLD_EVENT_PEEKS: Array<{ id: FarmEventType; label: string }> = [
  { id: "rainbow_bloom", label: "Rainbow" },
  { id: "butterfly_swarm", label: "Butterflies" },
  { id: "market_festival", label: "Festival" },
  { id: "firefly_night", label: "Fireflies" },
  { id: "morning_dew", label: "Dew" },
  { id: "meadow_visitor", label: "Visitor" },
  { id: "blossom_picnic", label: "Picnic" },
  { id: "firefly_concert", label: "Concert" },
  { id: "harvest_bonfire", label: "Bonfire" },
  { id: "solstice_lanterns", label: "Lanterns" },
  { id: "double_rainbow", label: "Double Rainbow" },
  { id: "pest_raid", label: "Pest Raid" },
  { id: "fox_scare", label: "Fox Scare" },
  { id: "crow_flock", label: "Crow Flock" },
];

/** Short face for a live thrill. The longer effect stays on the tooltip. */
const THRILL_FACE: Partial<Record<FarmEventType, string>> = {
  pest_raid: "Pest raid — spray the beds",
  fox_scare: "Fox at the fence — mind the pen",
  crow_flock: "Crows overhead — shoo the grain",
};

const EVENT_PILL_EFFECT: Record<FarmEventType, string> = {
  rainbow_bloom: "Crops & pond fish grow +40% faster",
  butterfly_swarm: "+30% pollinator crop speedup",
  market_festival: "Warehouse goods sell for +35%",
  firefly_night: "Herds stay extra calm & cozy",
  morning_dew: "Fresh dew on every field & pond",
  meadow_visitor: "Gift seeds & feed at the Warehouse",
  blossom_picnic: "Crops & animals beam with joy (+25%)",
  firefly_concert: "Crew mood & XP soar (+25%)",
  harvest_bonfire: "Artisan workshops simmer +25% faster",
  solstice_lanterns: "Gentle warmth shields every field from frost",
  double_rainbow: "Two arches over the valley — crops, fish & crew all glow",
  pest_raid: "A thrilling swarm of aphids, slugs & beetles hits the beds",
  fox_scare: "A sly fox prowls the fence — the herd may bolt",
  crow_flock: "A noisy crow flock dives the grain and orchard",
};

export interface NextBeat {
  kind: "unpaid" | "payday" | "story" | "fish";
  label: string;
  title: string;
  /** World-space point to frame, when the beat lives on the meadow. */
  focus?: { x: number; z: number };
}

/**
 * One next beat, highest urgency first, so the bar never stacks a dashboard of chips.
 * Wages take priority over a waiting story choice or a pond fish ready to net.
 * Merchant phase and live thrills stay on their own existing controls.
 */
export function readNextBeat(state: FarmState, now = Date.now()): NextBeat | null {
  const hired = state.farmers
    .map((farmer) => ({ farmer, wage: farmerWageBreakdown(state, farmer).wage }))
    .filter((row) => row.wage > 0);
  const unpaid = hired.filter((row) => Math.max(0, Math.floor(row.farmer.missedPaydays ?? 0)) > 0);
  if (unpaid.length > 0) {
    const label = unpaid.length === 1 ? `${unpaid[0].farmer.name} unpaid` : `${unpaid.length} hands unpaid`;
    return {
      kind: "unpaid",
      label,
      title: "Wages were missed. Open the crew and keep coins ready before someone walks off.",
    };
  }
  const due = hired.filter((row) => typeof row.farmer.nextPaydayAt === "number" && row.farmer.nextPaydayAt <= now);
  if (due.length > 0) {
    const coins = due.reduce((sum, row) => sum + row.wage, 0);
    return {
      kind: "payday",
      label: due.length === 1 ? `Payday due · ${due[0].wage}c` : `Payday due · ${coins}c`,
      title: "A wage is due. Open the crew so the purse can cover it.",
    };
  }
  const story = state.chronicle?.activeStory;
  if (story && !story.contractAccepted) {
    return { kind: "story", label: "Story choice", title: story.title };
  }
  const unlocked = new Set(state.unlockedParcels);
  let ripe = 0;
  let focus: { x: number; z: number } | undefined;
  let name = "Fish";
  for (const tile of state.tiles) {
    if (!tile.fish || tile.fish.growth < 0.999 || !unlocked.has(tile.parcelId)) continue;
    ripe += 1;
    if (!focus) {
      focus = { x: tile.x + 0.5, z: tile.z + 0.5 };
      name = FISH_CATALOG[tile.fish.species]?.name ?? "Fish";
    }
  }
  if (ripe > 0 && focus) {
    return {
      kind: "fish",
      label: ripe === 1 ? `${name} ready to net` : `${ripe} fish ready to net`,
      title: "Center on a pond tile that is ready to net.",
      focus,
    };
  }
  return null;
}

function formatEventRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export interface TopBarProps {
  penWarning?: string;
  onInspectPens?: () => void;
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
  onOpenJournal: (section?: import("./JournalModal").JournalTab) => void;
  /** When true, show Buy Me a Coffee (Stripe configured). */
  coffeeEnabled?: boolean;
  onCoffeeNotice?: (message: string) => void;
  cloudSyncNote?: string | null;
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
  if (chronicleHudBadge(state, now)) return true;
  if ((state.wishes ?? []).some((wish) => wish.completed && !wish.claimed)) return true;
  return (state.villageOrders ?? []).some((order) => orderCanDeliver(state, order, now));
}

function weatherWord(weather: WeatherType): string {
  return WEATHER_WORD[weather];
}

function WeatherGlyph({ weather }: { weather: WeatherType }) {
  const className = "h-3.5 w-3.5 shrink-0";
  switch (weather) {
    case "rain":
      return <CloudRain className={className} strokeWidth={2.25} />;
    case "storm":
      return <CloudLightning className={className} strokeWidth={2.25} />;
    case "breezy":
      return <Wind className={className} strokeWidth={2.25} />;
    case "fog":
      return <CloudFog className={className} strokeWidth={2.25} />;
    case "blizzard":
      return <Snowflake className={className} strokeWidth={2.25} />;
    case "flood":
      return <Waves className={className} strokeWidth={2.25} />;
    case "brushfire":
      return <Flame className={className} strokeWidth={2.25} />;
    case "rainbow":
      return <Rainbow className={className} strokeWidth={2.25} />;
    case "sunny":
      return <Sun className={className} strokeWidth={2.25} />;
  }
}

interface PopoverPos {
  left: number;
  top: number;
  width: number;
}

const SELL_THRESHOLDS = [0.95, 1.1, 1.25] as const;
const PANTRY_CUSHIONS = [0, 2, 4, 6] as const;

const EMPTY_LEDGER: SeasonLedgerState = {
  sellPriceThreshold: 1.1,
  pantryCushion: 2,
  autoSellEnabled: false,
  seasonIncome: { market: 0, stand: 0, orders: 0, fair: 0 },
  seasonExpenses: { seeds: 0, animals: 0, buildings: 0, crew: 0 },
};

function forecastDayLabel(offset: number): string {
  if (offset <= 0) return "Today";
  if (offset === 1) return "Tmrw";
  return `+${offset}`;
}

function AlmanacStrip({ forecast, wind }: { forecast: ForecastDay[]; wind: string }) {
  const days = forecast.slice(0, 5);
  return (
    <div className="mt-2">
      <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">5-Day Almanac</p>
      <div className="no-scrollbar flex gap-1 overflow-x-auto pb-0.5">
        {days.length === 0 && <p className="px-1 text-[10px] text-[var(--ink-soft)]">Forecast is settling.</p>}
        {days.map((day) => (
          <div
            key={day.dayOffset}
            className="ink-card flex w-[4.6rem] shrink-0 flex-col gap-0.5 rounded-xl px-1.5 py-1"
          >
            <span className="text-[9px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">
              {forecastDayLabel(day.dayOffset)}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-medium">
              <WeatherGlyph weather={day.weather} />
              {(day.drySpell || day.gustyFrost || day.brushfireRisk || day.floodRisk) && (
                <span className="inline-flex flex-wrap items-center gap-0.5">
                  {day.drySpell && <span className="h-1.5 w-1.5 rounded-full bg-[#e6a83a]" title="Dry spell" />}
                  {day.gustyFrost && <span className="h-1.5 w-1.5 rounded-full bg-[#6faaa0]" title="Frost" />}
                  {day.brushfireRisk && (
                    <span className="rounded-full bg-[#b84b3d] px-1 text-[8px] font-semibold text-[var(--cream)]" title="Brushfire risk">
                      Ember
                    </span>
                  )}
                  {day.floodRisk && (
                    <span className="rounded-full bg-[#6faaa0] px-1 text-[8px] font-semibold text-[var(--ink)]" title="Flood risk">
                      Flood
                    </span>
                  )}
                </span>
              )}
            </span>
            <span className="line-clamp-2 text-[9px] leading-tight text-[var(--ink-soft)]">{day.note}</span>
          </div>
        ))}
      </div>
      <span className="ink-pill mt-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--cream)] px-2 py-0.5 text-[10px] font-semibold">
        <Wind className="h-3 w-3" strokeWidth={2.25} />
        Wind: {wind}
      </span>
    </div>
  );
}

function ledgerMoney(value: number): string {
  return value.toLocaleString();
}

function SeasonLedgerPanel({
  state,
  isVisiting,
  onAction,
}: {
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const ledger = state.ledger ?? EMPTY_LEDGER;
  const income = ledger.seasonIncome;
  const expenses = ledger.seasonExpenses;
  const incomeRows: Array<[string, number]> = [
    ["Market", income.market],
    ["Farm Stand", income.stand],
    ["Orders", income.orders],
    ["Fair", income.fair],
  ];
  const expenseRows: Array<[string, number]> = [
    ["Seeds", expenses.seeds],
    ["Animals", expenses.animals],
    ["Buildings", expenses.buildings],
    ["Crew", expenses.crew],
  ];
  const threshold = ledger.sellPriceThreshold;
  const cushion = ledger.pantryCushion;
  return (
    <div className="flex flex-col gap-2">
      <p className="font-serif-cozy px-1 text-sm font-semibold">Season Ledger</p>
      <div className="grid grid-cols-2 gap-1.5">
        <div className="ink-card rounded-xl px-2 py-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Income</p>
          <ul className="mt-1 flex flex-col gap-0.5 text-[11px]">
            {incomeRows.map(([label, value]) => (
              <li key={label} className="flex items-center justify-between gap-2">
                <span>{label}</span>
                <span className="tabular-nums font-semibold">{ledgerMoney(value)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="ink-card rounded-xl px-2 py-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Expenses</p>
          <ul className="mt-1 flex flex-col gap-0.5 text-[11px]">
            {expenseRows.map(([label, value]) => (
              <li key={label} className="flex items-center justify-between gap-2">
                <span>{label}</span>
                <span className="tabular-nums font-semibold">{ledgerMoney(value)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div>
        <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Sell Price Threshold</p>
        <div className="flex flex-wrap gap-1">
          {SELL_THRESHOLDS.map((value) => {
            const active = Math.abs(threshold - value) < 0.02;
            return (
              <button
                key={value}
                type="button"
                disabled={isVisiting}
                className={chip}
                style={active ? { background: "var(--forest)", color: "var(--cream)" } : undefined}
                onClick={() => onAction({ type: "set_ledger_rules", sellPriceThreshold: value })}
              >
                <span className="tabular-nums">{value.toFixed(2)}×</span>
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Pantry Cushion</p>
        <div className="flex flex-wrap gap-1">
          {PANTRY_CUSHIONS.map((value) => {
            const active = cushion === value;
            return (
              <button
                key={value}
                type="button"
                disabled={isVisiting}
                className={chip}
                style={active ? { background: "var(--forest)", color: "var(--cream)" } : undefined}
                onClick={() => onAction({ type: "set_ledger_rules", pantryCushion: value })}
              >
                <span className="tabular-nums">{value}</span>
              </button>
            );
          })}
        </div>
        <p className="px-1 pt-1 text-[10px] text-[var(--ink-soft)]">Kept for village orders</p>
      </div>
      <button
        type="button"
        disabled={isVisiting}
        aria-pressed={ledger.autoSellEnabled}
        className={`${chip} w-full justify-center`}
        style={ledger.autoSellEnabled ? { background: "var(--forest)", color: "var(--cream)" } : undefined}
        onClick={() => onAction({ type: "set_ledger_rules", autoSellEnabled: !ledger.autoSellEnabled })}
      >
        Auto-Ship Surplus {ledger.autoSellEnabled ? "On" : "Off"}
      </button>
    </div>
  );
}

function clampPopover(anchor: DOMRect, preferredWidth: number, align: "start" | "end"): PopoverPos {
  const margin = 8;
  const width = Math.min(preferredWidth, window.innerWidth - margin * 2);
  let left = align === "end" ? anchor.right - width : anchor.left;
  left = Math.max(margin, Math.min(left, window.innerWidth - margin - width));
  return { left, top: anchor.bottom + 6, width };
}

/** Chip shape without a fill, so variants can set their own background without class conflicts. */
const chipBase =
  "ink-btn touch-target inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--ink)]";
const chip = `${chipBase} bg-[var(--cream)]`;

/** Fence-gap pulse, only when the player allows motion. */
const alarmPulse = "motion-safe:animate-[fence-gap-pulse_1.6s_ease-out_infinite]";

/** Tertiary, deliberately quiet control (e.g. the coffee tip): no ink border until hovered. */
const quietBtn =
  "touch-target inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-transparent px-1.5 py-1 text-[11px] text-[var(--ink-muted)] transition-colors hover:border-[var(--ink)]/25 hover:bg-[var(--cream)] hover:text-[var(--ink)] disabled:opacity-60 motion-reduce:transition-none";

const sectionLabel = "px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-soft)]";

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
  penWarning,
  onInspectPens,
  onReturnHome,
  onLeaveNote,
  onOpenFarmers,
  onOpenFeed,
  onOpenJournal,
  coffeeEnabled = false,
  onCoffeeNotice,
  cloudSyncNote = null,
}: TopBarProps) {
  const layout = useDeviceLayout();
  const { data: session, status: authStatus } = useSession();
  const signedIn = authStatus === "authenticated" && !!session?.user;
  const [googleConfigured, setGoogleConfigured] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountPos, setAccountPos] = useState<PopoverPos | null>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const accountBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/auth/session-status", { cache: "no-store" })
      .then((res) => res.json() as Promise<{ googleConfigured?: boolean }>)
      .then((data) => {
        if (!cancelled) setGoogleConfigured(data.googleConfigured !== false);
      })
      .catch(() => {
        if (!cancelled) setGoogleConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleSignIn = async () => {
    if (authBusy || !googleConfigured) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signIn("google", { callbackUrl: "/" });
    } catch {
      setAuthError("Could not open Google sign-in.");
      setAuthBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOut({ callbackUrl: "/" });
    } catch {
      setAuthError("Could not sign out.");
      setAuthBusy(false);
    }
  };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(state.name);
  const [peekOpen, setPeekOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [coffeeBusy, setCoffeeBusy] = useState(false);
  const [helping, setHelping] = useState(false);
  async function offerHarvestHelp() {
    if (helping || !isVisiting || !signedIn) return;
    setHelping(true);
    try {
      const response = await fetch("/api/coop/mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "help_harvest", opId: crypto.randomUUID(), targetFarmId: state.id, bedsHelped: 4,
          note: "I stopped by your farm and can help with the next harvest!",
        }),
      });
      const result = await response.json();
      onCoffeeNotice?.(result.message ?? result.error ?? "Check your home co-op for updates.");
    } catch {
      onCoffeeNotice?.("Couldn’t confirm your offer. Check the co-op when you get home.");
    } finally {
      setHelping(false);
    }
  }

  const buyCoffee = async () => {
    if (coffeeBusy) return;
    setCoffeeBusy(true);
    const result = await startBuyMeACoffee();
    if (!result.ok) {
      onCoffeeNotice?.(result.error);
      setCoffeeBusy(false);
    }
  };
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [peekPos, setPeekPos] = useState<PopoverPos | null>(null);
  const [menuPos, setMenuPos] = useState<PopoverPos | null>(null);
  const [ledgerPos, setLedgerPos] = useState<PopoverPos | null>(null);
  const peekRef = useRef<HTMLDivElement>(null);
  const peekBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const ledgerRef = useRef<HTMLDivElement>(null);
  const ledgerBtnRef = useRef<HTMLButtonElement>(null);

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
  const beat = isVisiting ? null : readNextBeat(state, now);
  const enclosureUrgent = alarm || damaged > 0 || !!penWarning;
  const fairWeek = state.countyFair?.fairWeekActive === true;
  const windLabel = state.clock.windDirection ?? "E";
  const hearthBuff = state.hearthKitchen?.activeBuff;
  const mealLive = hearthBuff && hearthBuff.expiresAt > now ? hearthBuff : null;
  const transitOrder = state.transit?.activeOrder;
  const transitLive = transitOrder && !transitOrder.fulfilled && transitOrder.departsAt > now ? transitOrder : null;

  useEffect(() => {
    if (!editing) setDraft(state.name);
  }, [editing, state.name]);

  useEffect(() => {
    if (!peekOpen && !menuOpen && !ledgerOpen && !accountOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (peekOpen && !peekRef.current?.contains(target)) setPeekOpen(false);
      if (menuOpen && !menuRef.current?.contains(target)) setMenuOpen(false);
      if (ledgerOpen && !ledgerRef.current?.contains(target)) setLedgerOpen(false);
      if (accountOpen && !accountRef.current?.contains(target)) setAccountOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPeekOpen(false);
      setMenuOpen(false);
      setLedgerOpen(false);
      setAccountOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [accountOpen, ledgerOpen, menuOpen, peekOpen]);

  useLayoutEffect(() => {
    if (!peekOpen && !menuOpen && !ledgerOpen && !accountOpen) return;
    const place = () => {
      if (peekOpen && peekBtnRef.current) {
        setPeekPos(clampPopover(peekBtnRef.current.getBoundingClientRect(), 320, "start"));
      }
      if (menuOpen && menuBtnRef.current) {
        setMenuPos(clampPopover(menuBtnRef.current.getBoundingClientRect(), 292, "end"));
      }
      if (ledgerOpen && ledgerBtnRef.current) {
        setLedgerPos(clampPopover(ledgerBtnRef.current.getBoundingClientRect(), 300, "start"));
      }
      if (accountOpen && accountBtnRef.current) {
        setAccountPos(clampPopover(accountBtnRef.current.getBoundingClientRect(), 256, "end"));
      }
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [accountOpen, ledgerOpen, menuOpen, peekOpen, layout.width, layout.height]);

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
    else onInspectPens?.();
  };

  let penLabel = "Open Meadow";
  if (escaped > 0 && (gaps > 0 || damaged > 0)) penLabel = `Fence Gap / ${escaped} Escaped!`;
  else if (escaped > 0) penLabel = `${escaped} Escaped!`;
  else if (gaps > 0) penLabel = "Fence Gap";
  else if (damaged > 0) penLabel = "Damaged Fence";
  else if (penWarning) penLabel = penWarning;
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
      onClick={() => onOpenJournal()}
      title="Farm Journal · Meadow, village, trade and stories"
      aria-label={journalAlert ? "Farm Journal, needs attention" : "Farm Journal"}
    >
      <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
      <span className={compact ? "sr-only" : undefined}>Journal</span>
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
          setLedgerOpen(false);
          setPeekOpen((open) => !open);
        }}
        title={`${seasonLabel} · Day ${seasonDay} · ${clock.name} ${clock.clock} · ${weatherWord(state.clock.weather)}`}
      >
        <WeatherGlyph weather={state.clock.weather} />
        {layout.isMobile ? (
          <span className="whitespace-nowrap">
            <span className="tabular-nums">
              {seasonLabel.slice(0, 3)} {seasonDay}
            </span>
            <span className="opacity-60" aria-hidden>
              {" · "}
            </span>
            <span className="font-semibold">{clock.name}</span>
            <span className="sr-only">, {weatherWord(state.clock.weather)}</span>
          </span>
        ) : layout.isCompact ? (
          <span className="whitespace-nowrap">
            <span className="tabular-nums">
              {seasonLabel.slice(0, 3)} {seasonDay}
            </span>
            <span className="opacity-60" aria-hidden>
              {" · "}
            </span>
            {clock.name}
            <span className="ml-1 font-semibold">{weatherWord(state.clock.weather)}</span>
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
          <AlmanacStrip forecast={state.clock.weatherForecast ?? []} wind={windLabel} />
          <p className="px-1 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">World Events</p>
          <div className="flex flex-wrap gap-1">
            {WORLD_EVENT_PEEKS.map((preset) => {
              const active = state.activeEvent?.type === preset.id && Date.now() < state.activeEvent.endsAt;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`${chipBase} bg-[var(--cream)] px-2 py-0.5 text-[10px]`}
                  style={active ? { background: "var(--forest)", color: "var(--cream)" } : undefined}
                  onClick={() => onAction({ type: "trigger_event_debug", eventType: preset.id })}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: FARM_EVENTS_CATALOG[preset.id]?.accentColor ?? "#8ec5e8" }}
                    aria-hidden
                  />
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1">
            <button
              type="button"
              className={`${chipBase} flex-1 justify-center bg-[var(--wheat)] px-2 text-[10px]`}
              onClick={() => onAction({ type: "spawn_transit_debug", kind: "barge" })}
            >
              Call Barge
            </button>
            <button
              type="button"
              className={`${chipBase} flex-1 justify-center bg-[var(--wheat)] px-2 text-[10px]`}
              onClick={() => onAction({ type: "spawn_transit_debug", kind: "train" })}
            >
              Call Train
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const purse = (
    <div className="relative shrink-0" ref={ledgerRef}>
      <button
        ref={ledgerBtnRef}
        type="button"
        className="ink-pill ink-btn touch-target inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--wheat)] px-2.5 py-1 text-sm font-semibold text-[var(--ink)]"
        aria-expanded={ledgerOpen}
        aria-haspopup="dialog"
        title="Season ledger"
        onClick={() => {
          setPeekOpen(false);
          setMenuOpen(false);
          setLedgerOpen((open) => !open);
        }}
      >
        <Coins className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
        <span className="tabular-nums">{state.coins.toLocaleString()}</span>
      </button>
      {ledgerOpen && ledgerPos && (
        <div
          role="dialog"
          aria-label="Season ledger"
          className="ink-panel cozy-scroll pointer-events-auto fixed z-50 max-h-[min(70dvh,28rem)] overflow-y-auto rounded-2xl p-2.5"
          style={{ left: ledgerPos.left, top: ledgerPos.top, width: ledgerPos.width }}
        >
          <SeasonLedgerPanel state={state} isVisiting={isVisiting} onAction={onAction} />
        </div>
      )}
    </div>
  );

  const mealPill = mealLive ? (
    <span
      className="ink-pill inline-flex shrink-0 items-center rounded-full bg-[#f3d48a] px-2.5 py-1 text-xs font-semibold text-[#6a4a12]"
      title={`${HEARTH_MEALS[mealLive.mealId].buffLabel} · ${formatEventRemaining(mealLive.expiresAt - now)}`}
    >
      Meal: {HEARTH_MEALS[mealLive.mealId].name}
    </span>
  ) : null;

  const transitPill = transitLive ? (
    <button
      type="button"
      className="ink-btn touch-target inline-flex shrink-0 items-center rounded-full bg-[#6FAAA0] px-2.5 py-1 text-xs font-semibold text-[var(--wheat)]"
      title="Focus the dock and open the Journal"
      onClick={() => {
        onFocusCoord?.(transitLive.x, transitLive.z);
        onOpenJournal("orders");
      }}
    >
      {transitLive.kind === "train" ? "Steam Train In!" : "Barge at Wharf!"}
    </button>
  ) : null;

  const fairPill = fairWeek ? (
    <button
      type="button"
      className="ink-btn touch-target inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--wheat)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]"
      onClick={() => onOpenJournal("fair")}
      title="Open the County Fair in the Journal"
    >
      <Wheat className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
      County Fair Day!
    </button>
  ) : null;

  const thrillFace = activeEvent ? THRILL_FACE[activeEvent.type] : undefined;
  const eventPill = activeEvent ? (
    <div
      className="ink-panel pointer-events-none inline-flex max-w-[16rem] shrink-0 items-center gap-2 rounded-full px-3 py-1 text-xs text-[var(--ink)]"
      title={EVENT_PILL_EFFECT[activeEvent.type]}
      style={thrillFace ? { borderColor: "var(--terracotta)" } : undefined}
    >
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--ink)]/40"
        style={{ background: FARM_EVENTS_CATALOG[activeEvent.type].accentColor }}
        aria-hidden
      />
      <span className="min-w-0 truncate font-semibold leading-tight">
        {thrillFace ?? (activeEvent.title || FARM_EVENTS_CATALOG[activeEvent.type].title)}
      </span>
      <span className="shrink-0 tabular-nums text-[var(--ink-soft)]">{formatEventRemaining(eventRemaining)}</span>
    </div>
  ) : null;

  const beatButton = beat ? (
    <button
      type="button"
      className={`ink-btn touch-target pointer-events-auto inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
        beat.kind === "unpaid"
          ? "bg-[var(--terracotta)] text-[var(--cream)]"
          : beat.kind === "payday"
            ? "bg-[var(--wheat)] text-[var(--ink)]"
            : "bg-[#6FAAA0] text-[var(--ink)]"
      }`}
      title={beat.title}
      onClick={() => {
        if (beat.kind === "story") {
          onOpenJournal("chronicle");
          return;
        }
        if (beat.focus) {
          onFocusCoord?.(beat.focus.x, beat.focus.z);
          return;
        }
        onOpenFarmers();
      }}
    >
      {beat.label}
    </button>
  ) : null;

  /**
   * Visiting banner — the single primary chrome element while on a neighbor's farm.
   * Forest ink plate so it cannot be mistaken for an ordinary status chip.
   */
  const visitingBar = isVisiting ? (
    <div
      role="region"
      aria-label={`Visiting ${ownerLabel}'s farm`}
      className="animate-pop-in pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-2xl border-2 border-[var(--ink)] bg-[var(--forest)] py-1.5 pl-1.5 pr-1.5 text-[var(--cream)] shadow-[inset_0_1px_0_rgba(255,235,188,0.22),0_3px_0_rgba(81,54,43,0.3),0_10px_24px_rgba(81,54,43,0.18)]"
    >
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--ink)] bg-[var(--wheat)] text-[var(--ink)]"
        aria-hidden
      >
        <Users className="h-4 w-4" strokeWidth={2.25} />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--wheat-soft)]">Visiting</span>
        <span className="font-serif-cozy block truncate text-sm font-semibold">{ownerLabel}&apos;s Farm</span>
      </span>
      {signedIn && state.id.startsWith("g-") && (
        <button type="button" disabled={helping} onClick={offerHarvestHelp}
          title="Offer to harvest up to four beds when your neighbor accepts"
          className="ink-btn touch-target shrink-0 rounded-full bg-[var(--wheat)] px-2 py-1 text-xs font-semibold text-[var(--ink)]">
          {helping ? "Sending…" : "Help"}<span className="max-[500px]:sr-only"> harvest</span>
        </button>
      )}
      <button
        type="button"
        className="ink-btn touch-target inline-flex shrink-0 items-center justify-center gap-1 rounded-full bg-[var(--cream)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
        onClick={onLeaveNote}
        title="Leave Guestbook Note"
        aria-label="Leave Guestbook Note"
      >
        <PenLine className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
        <span className="max-[400px]:sr-only">Note</span>
      </button>
      <button
        type="button"
        className="ink-btn touch-target inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--wheat)] px-3 py-1 text-xs font-bold text-[var(--ink)]"
        onClick={onReturnHome}
      >
        <House className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
        Return Home
      </button>
    </div>
  ) : null;

  const coffeeQuiet = coffeeEnabled ? (
    <button
      type="button"
      className={quietBtn}
      disabled={coffeeBusy}
      onClick={() => void buyCoffee()}
      title="Enjoying the meadow? Tip the maker a coffee (Stripe)"
      aria-label={coffeeBusy ? "Opening coffee checkout" : "Buy me a coffee"}
    >
      <Coffee className="h-3.5 w-3.5" strokeWidth={2} />
      {coffeeBusy && <span aria-hidden>…</span>}
    </button>
  ) : null;

  const menuRowBase =
    "ink-btn touch-target flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left text-xs font-medium";
  const menuRow = `${menuRowBase} justify-between bg-[var(--cream)]`;

  const muteIcon = muted ? (
    <VolumeX className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
  ) : (
    <Volume2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
  );
  const musicLabel = muted ? "Music off" : "Music on";
  const musicTitle = muted ? "Music bed off" : "Music bed on";
  const musicAria = muted ? "Music bed off. Turn meadow music on" : "Music bed on. Turn meadow music off";
  const musicChip = muted ? `${chipBase} bg-[var(--terracotta-soft)]` : chip;

  const userDisplayName = session?.user?.name?.trim() || session?.user?.email?.trim() || "Account";
  const userShortName = userDisplayName.split(/\s+/)[0] || "Account";

  const accountControl = (compact: boolean) => {
    if (signedIn) {
      return (
        <div className="relative shrink-0" ref={accountRef}>
          <button
            ref={accountBtnRef}
            type="button"
            className={`${chip} max-w-[9rem]`}
            aria-expanded={accountOpen}
            aria-haspopup="dialog"
            aria-label={`Signed in as ${userDisplayName}`}
            title={cloudSyncNote ? `${userDisplayName} · ${cloudSyncNote}` : `Signed in as ${userDisplayName}`}
            onClick={() => {
              setPeekOpen(false);
              setLedgerOpen(false);
              setMenuOpen(false);
              setAccountOpen((open) => !open);
            }}
          >
            {session?.user?.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={session.user.image} alt="" className="h-4 w-4 shrink-0 rounded-full" />
            ) : (
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--forest)] text-[9px] font-bold text-[var(--cream)]">
                {userShortName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className={compact ? "max-[440px]:sr-only truncate" : "truncate"}>{userShortName}</span>
          </button>
          {accountOpen && accountPos && (
            <div
              role="dialog"
              aria-label="Account"
              className="ink-sheet animate-pop-in pointer-events-auto fixed z-50 flex flex-col gap-2 rounded-3xl p-3 text-[var(--ink)]"
              style={{ left: accountPos.left, top: accountPos.top, width: accountPos.width }}
            >
              <div className="flex items-center gap-2">
                {session?.user?.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={session.user.image} alt="" className="h-8 w-8 shrink-0 rounded-full border border-[var(--ink)]/25" />
                ) : (
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--forest)] text-xs font-bold text-[var(--cream)]">
                    {userShortName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">{session?.user?.name ?? "Google user"}</p>
                  {session?.user?.email && (
                    <p className="truncate text-[10px] text-[var(--ink-soft)]">{session.user.email}</p>
                  )}
                </div>
              </div>
              {cloudSyncNote && <p className="text-[11px] font-semibold text-[var(--forest)]">{cloudSyncNote}</p>}
              {authError && <p className="text-[11px] font-semibold text-[var(--terracotta)]">{authError}</p>}
              <button
                type="button"
                className={`${menuRow} justify-center font-semibold`}
                disabled={authBusy}
                onClick={() => void handleGoogleSignOut()}
              >
                <span className="inline-flex items-center gap-1.5">
                  <LogOut className="h-3.5 w-3.5" strokeWidth={2.25} />
                  {authBusy ? "Signing out…" : "Sign out"}
                </span>
              </button>
            </div>
          )}
        </div>
      );
    }

    return (
      <button
        type="button"
        className={`${chipBase} bg-[var(--forest)] font-semibold text-[var(--cream)] disabled:opacity-50`}
        disabled={authBusy || !googleConfigured || authStatus === "loading"}
        title={
          !googleConfigured
            ? "Google sign-in is currently unavailable"
            : "Sign in with Google to save your farm across devices"
        }
        onClick={() => void handleGoogleSignIn()}
      >
        <LogIn className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
        <span className={compact ? "max-[380px]:sr-only" : undefined}>
          {authBusy ? "Signing in…" : "Sign in"}
        </span>
      </button>
    );
  };

  if (layout.isMobile) {
    const menuNeedsLook = !isVisiting && (feedLow || beat?.kind === "unpaid" || beat?.kind === "payday");
    const hasStatusStrip = enclosureUrgent || activeEvent || fairWeek || transitLive || beat !== null;
    return (
      <div className="safe-top safe-x pointer-events-none absolute inset-x-0 top-0 z-30">
        {/* Row 1 — vital status left, primary actions right */}
        <div className="no-scrollbar pointer-events-auto flex items-center gap-1 overflow-x-auto">
          <div className="flex min-w-0 items-center gap-1">
            {purse}
            {seasonControl}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {accountControl(true)}
            {journalButton(true)}
            {!isVisiting && (
              <button
                type="button"
                className={`${chipBase} bg-[var(--wheat)] font-semibold`}
                onClick={onOpenShop}
                aria-label="Shop"
              >
                <Store className="h-3.5 w-3.5" strokeWidth={2.25} />
                <span className="max-[400px]:sr-only">Shop</span>
              </button>
            )}
            <div className="relative shrink-0" ref={menuRef}>
              <button
                ref={menuBtnRef}
                type="button"
                className="ink-btn touch-target relative inline-flex items-center justify-center rounded-full bg-[var(--parchment)] px-2.5 py-1 text-[var(--ink)]"
                aria-expanded={menuOpen}
                aria-haspopup="dialog"
                aria-label={
                  beat?.kind === "unpaid" || beat?.kind === "payday"
                    ? "Farm Menu, a wage needs attention"
                    : feedLow
                      ? "Farm Menu, feed is running low"
                      : "Farm Menu"
                }
                title="Farm Menu"
                onClick={() => {
                  setPeekOpen(false);
                  setLedgerOpen(false);
                  setMenuOpen((open) => !open);
                }}
              >
                <SlidersHorizontal className="h-4 w-4" strokeWidth={2.25} />
                {menuNeedsLook && (
                  <span
                    className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-[var(--cream)] ${
                      beat?.kind === "unpaid" || beat?.kind === "payday" ? "bg-[var(--terracotta)]" : "bg-[var(--wheat)]"
                    }`}
                    aria-hidden
                  />
                )}
              </button>
              {menuOpen && menuPos && (
                <div
                  role="dialog"
                  aria-label="Farm Menu"
                  className="ink-sheet animate-pop-in cozy-scroll pointer-events-auto fixed z-50 flex max-h-[min(72dvh,30rem)] flex-col gap-2.5 overflow-y-auto overscroll-contain rounded-3xl p-2.5"
                  style={{ left: menuPos.left, top: menuPos.top, width: menuPos.width }}
                >
                  {/* Farm */}
                  <section className="flex flex-col gap-1" aria-label="Farm">
                    <p className={sectionLabel}>Farm</p>
                    <div className="ink-card rounded-2xl px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">{nameControl}</div>
                        <span
                          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold"
                          title="Village reputation"
                          aria-label={`Reputation ${reputation}`}
                        >
                          <Star className="h-3.5 w-3.5 fill-[#e6a83a] text-[#8a6230]" strokeWidth={2.25} />
                          <span className="tabular-nums">{reputation}</span>
                        </span>
                      </div>
                      {mealPill && <div className="mt-1.5">{mealPill}</div>}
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
                          {feedLow && <span className="text-[10px] font-semibold">· running low</span>}
                        </span>
                        <span className="font-semibold text-[var(--forest)]">Supply</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${menuRowBase} justify-between ${penClass} ${enclosureUrgent ? alarmPulse : ""}`}
                      onClick={() => {
                        setMenuOpen(false);
                        focusAlarm();
                      }}
                      title={alarm ? "Center on the gap or escaped animal" : "Enclosure"}
                    >
                      <span>{penLabel}</span>
                      {(alarm || damaged > 0) && <Locate className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />}
                    </button>
                  </section>

                  {/* Social */}
                  <section className="flex flex-col gap-1" aria-label="Social">
                    <p className={sectionLabel}>Social</p>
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
                  </section>

                  {/* Audio + Camera, side by side */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <section className="flex min-w-0 flex-col gap-1" aria-label="Music bed">
                      <p className={sectionLabel}>Music</p>
                      <button
                        type="button"
                        className={`${menuRowBase} justify-start ${muted ? "bg-[var(--terracotta-soft)]" : "bg-[var(--cream)]"}`}
                        onClick={onToggleMute}
                        aria-pressed={muted}
                        aria-label={musicAria}
                        title={musicTitle}
                      >
                        {muteIcon}
                        <span className="truncate">{musicLabel}</span>
                      </button>
                    </section>
                    <section className="flex min-w-0 flex-col gap-1" aria-label="Camera">
                      <p className={sectionLabel}>Camera</p>
                      <button
                        type="button"
                        className={`${menuRowBase} justify-start bg-[var(--cream)]`}
                        onClick={() => {
                          setMenuOpen(false);
                          onCenterCamera();
                        }}
                      >
                        <Locate className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
                        <span className="truncate">Center</span>
                      </button>
                    </section>
                  </div>

                  {coffeeEnabled && (
                    <button
                      type="button"
                      className="touch-target inline-flex w-full items-center justify-center gap-1.5 rounded-2xl border border-transparent px-3 py-1.5 text-[11px] text-[var(--ink-muted)] transition-colors hover:border-[var(--ink)]/25 hover:bg-[var(--cream)] hover:text-[var(--ink)] disabled:opacity-60 motion-reduce:transition-none"
                      disabled={coffeeBusy}
                      onClick={() => {
                        setMenuOpen(false);
                        void buyCoffee();
                      }}
                      title="Tip the meadow via Stripe"
                    >
                      <Coffee className="h-3.5 w-3.5" strokeWidth={2} />
                      {coffeeBusy ? "Opening checkout…" : "Enjoying the meadow? Buy me a coffee"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2 — visiting banner owns its own line, always first */}
        {visitingBar && <div className="mt-1.5 flex max-w-[calc(100%-2.75rem)]">{visitingBar}</div>}

        {/* Row 3 — transient status (alarms, visitors, events) */}
        {hasStatusStrip && (
          <div className="no-scrollbar pointer-events-auto mt-1.5 flex max-w-[calc(100%-2.75rem)] items-center gap-1.5 overflow-x-auto">
            {enclosureUrgent && (
              <button
                type="button"
                onClick={focusAlarm}
                className={`ink-btn touch-target pointer-events-auto inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ${penClass} ${alarmPulse}`}
                title={alarm ? "Center on the gap or escaped animal" : "Inspect pen health"}
              >
                {penLabel}
              </button>
            )}
            {beatButton}
            {transitPill}
            {eventPill}
            {fairPill}
          </div>
        )}
      </div>
    );
  }

  const divider = <span className="mx-0.5 h-5 w-px shrink-0 bg-[var(--ink)]/20" aria-hidden />;

  return (
    <div className="safe-top safe-x pointer-events-none absolute inset-x-0 top-0 z-30">
      <div className="ink-panel no-scrollbar pointer-events-auto flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full px-1.5 py-1">
        {/* Status */}
        {nameControl}
        {purse}
        <span className={chip} title="Village reputation" aria-label={`Reputation ${reputation}`}>
          <Star className="h-3.5 w-3.5 fill-[#e6a83a] text-[#8a6230]" strokeWidth={2.25} />
          <span className="tabular-nums">{reputation}</span>
        </span>
        {mealPill}
        {seasonControl}
        <button
          type="button"
          onClick={focusAlarm}
          className={`ink-btn touch-target inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium ${penClass} ${
            enclosureUrgent ? alarmPulse : ""
          }`}
          title={alarm ? "Center on the gap or escaped animal" : "Enclosure"}
        >
          {penLabel}
        </button>
        {beatButton}
        {transitPill}
        {fairPill}

        {divider}

        {/* Farm & social actions — Shop is the one primary */}
        {!isVisiting && (
          <button
            type="button"
            className={chip}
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
            className={chip}
            style={feedLow ? { background: "#f6c453" } : undefined}
            onClick={onOpenFeed}
            title={feedLow ? "Feed is running low — buy or craft more" : "Buy or craft warehouse feed"}
          >
            <Wheat className="h-3.5 w-3.5" strokeWidth={2.25} />
            <span className="tabular-nums">{feedCount} Feed</span>
          </button>
        )}
        {journalButton(false)}
        <button type="button" className={chip} onClick={onOpenNeighbors}>
          <Users className="h-3.5 w-3.5" strokeWidth={2.25} />
          Neighbors
        </button>
        {!isVisiting && (
          <button type="button" className={`${chipBase} bg-[var(--wheat)] font-semibold`} onClick={onOpenShop}>
            <Store className="h-3.5 w-3.5" strokeWidth={2.25} />
            Shop
          </button>
        )}

        {divider}

        {/* Utilities & Account */}
        {accountControl(false)}
        <button
          type="button"
          className={musicChip}
          onClick={onToggleMute}
          aria-pressed={muted}
          aria-label={musicAria}
          title={musicTitle}
        >
          {muteIcon}
          <span>{musicLabel}</span>
        </button>
        {coffeeQuiet}
      </div>

      {(activeEvent || isVisiting) && (
        <div className="mt-1.5 flex max-w-[calc(100%-3.25rem)] flex-col items-start gap-1.5">
          {visitingBar}
          {eventPill}
        </div>
      )}
    </div>
  );
}
