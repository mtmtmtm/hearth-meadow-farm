"use client";

import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  animalProducesMilk,
  BABY_LABELS,
  COMPANION_CATALOG,
  COMPANION_SPECIES_LIST,
  CROP_CATALOG,
  CROP_IDS,
  FARMER_ROSTER,
  FARMER_PAY_PERIOD_MS,
  farmerWageCoins,
  FEED_BUNDLE_COST,
  FEED_BUNDLE_SIZE,
  FISH_CATALOG,
  FISH_SPECIES_LIST,
  getNextFarmerHireCost,
  getSeasonalPriceTrend,
  HARVEST_ITEMS,
  HARVEST_ITEM_IDS,
  MAX_FARMERS,
  PARCEL_CATALOG,
  TRACTOR_IMPLEMENT_IDS,
  TRACTOR_IMPLEMENTS,
} from "@/lib/catalog";
import {
  WORLD_SIZE,
  type AnimalSex,
  type AnimalSpecies,
  type FarmerAgent,
  type CompanionSpecies,
  type CropId,
  type FarmState,
  type FishSpecies,
  type HarvestItemId,
  type ParcelId,
  type PlayerAction,
  type Season,
} from "@/lib/types";
import { getStyleBPreviewUrl, type ShopPreviewKey } from "@/renderer/styleBPreviews";
import { pondFishSellPrice } from "@/sim/engine";
import { eventSellMultiplier } from "@/sim/events";
import { farmerWageBreakdown, HARVEST_RUSH_WAGE_MULT, unitPrice } from "@/sim/progression";
import {
  computeSpecializationForFarm,
  ensureVillageState,
  getColdStorageSummary,
  toVillagePlayerAction,
  villagePriceMultiplier,
} from "@/sim/village";
import { currentSeason } from "@/sim/weather";
import {
  Check,
  Coins,
  Info,
  Map as MapIcon,
  PartyPopper,
  PawPrint,
  Snowflake,
  Sprout,
  Store,
  Tractor,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

export type ShopTab = "market" | "seeds" | "animals" | "buildings" | "machinery" | "expand" | "farmers";

const TABS: Array<{ id: ShopTab; label: string; short: string; icon: LucideIcon }> = [
  { id: "market", label: "Market / Sell", short: "Market", icon: Store },
  { id: "seeds", label: "Seeds", short: "Seeds", icon: Sprout },
  { id: "animals", label: "Animals", short: "Animals", icon: PawPrint },
  { id: "machinery", label: "Tractor Gear", short: "Tractor Gear", icon: Tractor },
  { id: "expand", label: "Expand Farm", short: "Expand", icon: MapIcon },
  { id: "farmers", label: "Farmhands", short: "Farmhands", icon: Users },
];

const EXPAND_ORDER: ParcelId[] = ["duck_creek", "sunny_orchard", "golden_valley", "whispering_pines"];

const FEED_CROPS: CropId[] = ["turnip", "carrot", "wheat", "cabbage"];

export interface ShopModalProps {
  open: boolean;
  state: FarmState;
  onClose: () => void;
  onAction: (action: PlayerAction) => void;
  initialTab?: ShopTab;
}

/** Shared Style B tactile button base. */
const btnBase =
  "ink-btn touch-target inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums disabled:cursor-not-allowed disabled:opacity-40";
const btn = `${btnBase} bg-[var(--cream)] text-[var(--ink)]`;
const btnWheat = `${btnBase} bg-[var(--wheat)] text-[var(--ink)]`;
const btnForest = `${btnBase} bg-[var(--forest)] text-[var(--cream)]`;

const tag = "inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none";

/** Old saves omit sex; an odd scaled variant seed reads as male. */
function animalSex(animal: { sex?: AnimalSex; variantSeed: number }): AnimalSex {
  if (animal.sex === "male" || animal.sex === "female") return animal.sex;
  const scaled = Math.abs(Math.trunc(animal.variantSeed * 1_000_000));
  return scaled % 2 === 1 ? "male" : "female";
}

function milkBlockedReason(species: AnimalSpecies, sex: AnimalSex): string | null {
  if (sex !== "male" || !animalProducesMilk(species)) return null;
  if (species === "cow") return "Bulls don't give milk.";
  if (species === "goat") return "Bucks don't give milk.";
  return "Males of this herd don't give milk.";
}

function formatPayRemain(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

function crewPayLine(state: FarmState, farmer: FarmerAgent, now = Date.now()): { line: string; warning: boolean } {
  const { wage, reasons } = farmerWageBreakdown(state, farmer);
  if (wage <= 0) return { line: "No wage — your own hand on the meadow", warning: false };
  const stress = reasons.length > 0 ? ` · ${reasons.join(" · ")}` : "";
  const missed = Math.max(0, Math.floor(farmer.missedPaydays ?? 0));
  const next = farmer.nextPaydayAt;
  const due = typeof next === "number" && next <= now;
  const wait = typeof next === "number" && next > now ? formatPayRemain(next - now) : null;
  if (missed > 0) {
    const times = missed === 1 ? "1 payday" : `${missed} paydays`;
    const when = wait ? ` · next try in ${wait}` : due ? " · payday is due" : "";
    return { line: `Unpaid — missed ${times} · ${wage}c still due${when}${stress}`, warning: true };
  }
  if (due) return { line: `Payday due · ${wage}c${stress}`, warning: true };
  if (wait) return { line: `Next payday in ${wait} · ${wage}c${stress}`, warning: false };
  const every = Math.round(FARMER_PAY_PERIOD_MS / 60_000);
  return { line: `Wage ${wage}c · payday every ${every} min${stress}`, warning: false };
}

function formatGrow(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} hr`;
}

function coinShortfall(coins: number, cost: number, option?: string): string | undefined {
  if (coins >= cost) return;
  const amount = (cost - coins).toLocaleString();
  return option ? `${option} needs ${amount} more coins.` : `Need ${amount} more coins.`;
}

/** Same coin quote the warehouse uses: demand, Blue Ribbon, festival, and quality. */
function stockQuote(state: FarmState, id: HarvestItemId, festival: number): number {
  const count = state.inventory.harvest[id] ?? 0;
  const stored = state.inventory.quality?.[id];
  const heirloom = Math.max(0, Math.min(count, stored?.heirloom ?? 0));
  const fine = Math.max(0, Math.min(count - heirloom, stored?.fine ?? 0));
  const common = Math.max(0, count - fine - heirloom);
  return (
    unitPrice(state, id, "heirloom", festival) * heirloom +
    unitPrice(state, id, "fine", festival) * fine +
    unitPrice(state, id, "common", festival) * common
  );
}

function shopPreviewCacheKey(preview: ShopPreviewKey): string {
  switch (preview.kind) {
    case "crop":
      return `crop:${preview.id}`;
    case "animal":
      return `animal:${preview.species}`;
    case "companion":
      return `companion:${preview.species}`;
    case "fish":
      return `fish:${preview.species}`;
    case "machinery":
      return `machinery:${preview.id}`;
    case "harvest":
      return `harvest:${preview.id}`;
    case "feed":
      return "feed";
    case "farmer":
      return `farmer:${preview.accentColor}`;
  }
}

function ItemPicture({ preview, alt, size = 36 }: { preview: ShopPreviewKey; alt: string; size?: number }) {
  const cacheKey = shopPreviewCacheKey(preview);
  const resolved = useMemo(() => getStyleBPreviewUrl(preview), [cacheKey]); // cacheKey encodes preview
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(resolved);
  }, [resolved]);

  return (
    <span className="ink-well inline-flex shrink-0 items-center justify-center rounded-xl p-1">
      {url ? (
        <img
          src={url}
          alt={alt}
          width={size}
          height={size}
          draggable={false}
          className="object-contain"
          style={{ width: size, height: size }}
        />
      ) : (
        <span style={{ width: size, height: size }} aria-hidden />
      )}
    </span>
  );
}

/** Coin price pill: wheat when affordable, terracotta when the purse is short. */
function PricePill({ cost, coins, label }: { cost: number; coins: number; label?: string }) {
  const affordable = coins >= cost;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
        affordable
          ? "border-[var(--ink)]/30 bg-[var(--wheat-soft)] text-[var(--ink)]"
          : "border-[var(--terracotta)]/45 bg-[var(--terracotta-soft)] text-[var(--terracotta)]"
      }`}
      title={affordable ? undefined : `Short ${(cost - coins).toLocaleString()}c`}
    >
      <Coins className="h-3 w-3" strokeWidth={2.25} aria-hidden />
      {label ? `${label} ` : ""}
      {cost.toLocaleString()}c
    </span>
  );
}

function StatPill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "jade" | "forest" }) {
  const toneClass =
    tone === "jade"
      ? "border-[var(--jade)]/60 bg-[var(--jade)]/25 text-[var(--forest)]"
      : tone === "forest"
        ? "border-[var(--forest)] bg-[var(--forest)] text-[var(--cream)]"
        : "border-[var(--ink)]/20 bg-[var(--parchment)] text-[var(--ink-soft)]";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] tabular-nums ${toneClass}`}>
      {children}
    </span>
  );
}

/** Uniform shop card: picture + text block on top, pills + actions below. */
function ShopCard({
  picture,
  title,
  badges,
  description,
  pills,
  actions,
  disabledReason,
  accent,
  as: Tag = "li",
}: {
  picture?: ReactNode;
  title: ReactNode;
  badges?: ReactNode;
  description?: ReactNode;
  pills?: ReactNode;
  actions?: ReactNode;
  disabledReason?: string;
  accent?: string;
  as?: "li" | "article" | "div";
}) {
  return (
    <Tag
      className="ink-card animate-pop-in flex min-w-0 flex-col gap-1.5 rounded-2xl p-2.5 sm:gap-2 sm:p-3"
      style={accent ? { boxShadow: `inset 4px 0 0 ${accent}, inset 0 1px 0 rgba(255,255,255,0.72), 0 2px 0 rgba(73,51,43,0.14)` } : undefined}
    >
      <div className="flex items-start gap-2">
        {picture}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold leading-tight">
            <span>{title}</span>
            {badges}
          </p>
          {description && <div className="pt-0.5 text-xs leading-snug text-[var(--ink-soft)]">{description}</div>}
        </div>
      </div>
      {(pills || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          {pills && <div className="flex min-w-0 flex-wrap items-center gap-1">{pills}</div>}
          {actions && <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">{actions}</div>}
          {disabledReason && <p className="w-full text-right text-xs text-[var(--ink-soft)]">{disabledReason}</p>}
        </div>
      )}
    </Tag>
  );
}

function SectionHeading({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="pt-1">
      <h3 className="font-serif-cozy text-base leading-tight">{children}</h3>
      {hint && <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">{hint}</p>}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-2xl border border-dashed border-[var(--ink)]/30 bg-[var(--parchment-deep)]/70 px-3 py-2 text-xs leading-snug text-[var(--ink)]">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-soft)]" strokeWidth={2.25} aria-hidden />
      <span>{children}</span>
    </p>
  );
}

const grid = "grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-2.5";

export function ShopModal({ open, state, onClose, onAction, initialTab }: ShopModalProps) {
  const requested: ShopTab = initialTab === "buildings" ? "machinery" : (initialTab ?? "market");
  const [tab, setTab] = useState<ShopTab>(requested);
  const [syncedRequest, setSyncedRequest] = useState(requested);
  if (requested !== syncedRequest) {
    setSyncedRequest(requested);
    setTab(requested);
  }
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const panelId = `${titleId}-panel`;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const coins = state.coins;
  const featured = HARVEST_ITEMS[state.market.featuredItem];
  const harvestRows = HARVEST_ITEM_IDS.filter((id) => (state.inventory.harvest[id] ?? 0) > 0);
  const cropRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "crop");
  const goodsRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "animal");
  const fishRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "fish");
  const artisanRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "artisan");
  const stockCount = harvestRows.reduce((sum, id) => sum + (state.inventory.harvest[id] ?? 0), 0);
  const feedOnHand = state.inventory.feed ?? 0;
  const feedPackCost = FEED_BUNDLE_COST * 4;
  const feedPackSize = FEED_BUNDLE_SIZE * 4;
  const nextFarmer = FARMER_ROSTER[state.farmers.length];
  const hireCost = getNextFarmerHireCost(state.farmers.length);
  const crewFull = hireCost === null || !nextFarmer || state.farmers.length >= MAX_FARMERS;
  const festivalMult = eventSellMultiplier(state, Date.now());
  const festival = festivalMult > 1;
  const sellAllTotal = harvestRows.reduce((sum, id) => sum + stockQuote(state, id, festivalMult), 0);
  const unlockedSet = new Set(state.unlockedParcels);
  const livePondFish = state.tiles.filter(
    (tile): tile is typeof tile & { fish: NonNullable<typeof tile.fish> } =>
      tile.ground === "water" && !!tile.fish && unlockedSet.has(tile.parcelId)
  );

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-end justify-center bg-[var(--ink)]/35 px-[max(var(--safe-left),var(--safe-right))] sm:items-center sm:px-[max(1rem,var(--safe-left),var(--safe-right))] sm:py-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-sheet animate-sheet-in font-ui flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl text-[var(--ink)] sm:max-h-[min(84dvh,48rem)] sm:rounded-3xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 justify-center sm:hidden" aria-hidden>
          <span
            className="flex h-5 w-20 touch-none items-center justify-center"
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              dragStartY.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId) || dragStartY.current === null) return;
              const offset = Math.max(0, event.clientY - dragStartY.current);
              sheetRef.current?.style.setProperty("translate", `0 ${offset}px`);
            }}
            onPointerUp={(event) => {
              if (!event.isPrimary || dragStartY.current === null) return;
              if (event.clientY - dragStartY.current >= 56) {
                dragStartY.current = null;
                onClose();
              }
            }}
            onLostPointerCapture={() => {
              dragStartY.current = null;
              sheetRef.current?.style.removeProperty("translate");
            }}
          >
            <span className="h-1 w-10 rounded-full bg-[var(--ink)]/30" />
          </span>
        </div>

        <header className="flex shrink-0 items-start justify-between gap-3 px-4 pb-2 pt-2 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            <h2 id={titleId} className="font-serif-cozy text-xl leading-tight sm:text-2xl">
              Market &amp; Farm Supply
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="ink-pill inline-flex items-center gap-1 rounded-full bg-[var(--wheat-soft)] px-2.5 py-0.5 text-xs font-semibold tabular-nums">
                <Coins className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                <span className="sr-only">Purse </span>
                {coins.toLocaleString()}c
              </span>
              {festival && (
                <span className="ink-pill inline-flex items-center gap-1 rounded-full bg-[var(--terracotta)] px-2.5 py-0.5 text-xs font-semibold text-[var(--cream)]">
                  <PartyPopper className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                  Festival sales +35%
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="ink-btn touch-target flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--cream)]"
            onClick={onClose}
            aria-label="Close shop"
          >
            <X className="size-[18px]" strokeWidth={2.5} aria-hidden />
          </button>
        </header>

        <nav
          className="grid shrink-0 grid-cols-3 gap-1.5 border-b border-[var(--ink)]/20 px-4 pb-3 pt-1 sm:grid-cols-6 sm:px-5"
          role="tablist"
          aria-label="Shop sections"
          onKeyDown={(event) => {
            const index = TABS.findIndex((item) => item.id === tab);
            let next: number;
            switch (event.key) {
              case "ArrowLeft": next = (index + TABS.length - 1) % TABS.length; break;
              case "ArrowRight": next = (index + 1) % TABS.length; break;
              case "Home": next = 0; break;
              case "End": next = TABS.length - 1; break;
              default: return;
            }
            event.preventDefault();
            setTab(TABS[next].id);
            event.currentTarget.querySelectorAll("button")[next]?.focus();
          }}
        >
          {TABS.map((item) => {
            const active = tab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`${titleId}-${item.id}`}
                aria-selected={active}
                aria-controls={panelId}
                tabIndex={active ? 0 : -1}
                title={item.label}
                className={`ink-btn touch-target flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-xs font-semibold leading-tight ${
                  active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
                onClick={() => setTab(item.id)}
              >
                <Icon className="size-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
                <span>{item.short}</span>
              </button>
            );
          })}
        </nav>

        <div
          key={tab}
          id={panelId}
          role="tabpanel"
          aria-labelledby={`${titleId}-${tab}`}
          tabIndex={0}
          className={`cozy-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 pt-3 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--forest)] sm:px-5 sm:pb-5 ${
            tab === "market" ? "pb-4" : "pb-[max(1rem,var(--safe-bottom))]"
          }`}
        >
          {tab === "market" && (
            <div className="flex flex-col gap-3">
              <section className="ink-card flex items-center gap-2.5 rounded-2xl bg-[var(--wheat-soft)]/70! p-2.5 sm:p-3">
                <ItemPicture preview={{ kind: "harvest", id: state.market.featuredItem }} alt="" />
                <div className="min-w-0 flex-1">
                  <h3 className="font-serif-cozy text-base leading-tight">Today&apos;s favorite</h3>
                  <p className="text-xs text-[var(--ink-soft)]">{featured.name} sells for 1.35×</p>
                </div>
              </section>

              <RegionalEconomyMarketCard state={state} onAction={onAction} />

              <SellGroup title="Harvest" rows={cropRows} state={state} festival={festival} festivalMult={festivalMult} onAction={onAction} />
              <SellGroup title="Milk, wool, eggs & truffles" rows={goodsRows} state={state} festival={festival} festivalMult={festivalMult} onAction={onAction} />
              <SellGroup title="Pond fish (netted)" rows={fishRows} state={state} festival={festival} festivalMult={festivalMult} onAction={onAction} />
              <SellGroup title="Artisan goods" rows={artisanRows} state={state} festival={festival} festivalMult={festivalMult} onAction={onAction} />
              {harvestRows.length === 0 && livePondFish.length === 0 && (
                <Notice>Nothing to sell yet. Harvest one ripe bed or net a mature fish and it shows up in this list.</Notice>
              )}

              {livePondFish.length > 0 && (
                <section className="flex flex-col gap-2">
                  <SectionHeading hint="Sell live fish straight from your ponds, or let farmhands net them into the Warehouse.">
                    Swimming in ponds
                  </SectionHeading>
                  <ul className={grid}>
                    {livePondFish.map((tile) => {
                      const fish = tile.fish;
                      const def = FISH_CATALOG[fish.species];
                      const mature = fish.growth >= 0.999;
                      const pct = Math.round(Math.max(0, Math.min(1, fish.growth)) * 100);
                      const price = pondFishSellPrice(state, fish.species, fish.growth, festivalMult);
                      return (
                        <ShopCard
                          key={`${tile.x},${tile.z}`}
                          accent={def.accentColor}
                          picture={<ItemPicture preview={{ kind: "fish", species: fish.species }} alt={def.name} />}
                          title={def.name}
                          badges={
                            <>
                              <span className={`${tag} ink-pill bg-[#6FAAA0] text-[var(--ink)]`}>Fish</span>
                              {mature && <span className={`${tag} bg-[var(--forest)] text-[var(--cream)]`}>Mature</span>}
                            </>
                          }
                          description={`Pond (${tile.x}, ${tile.z}) · ${mature ? "Ready to sell or net" : `${pct}% grown`}`}
                          pills={
                            <StatPill>
                              <Coins className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                              {price}c
                            </StatPill>
                          }
                          actions={
                            <button
                              type="button"
                              className={mature ? btnForest : btn}
                              onClick={() => onAction({ type: "sell_pond_fish", x: tile.x, z: tile.z })}
                            >
                              Sell
                            </button>
                          }
                        />
                      );
                    })}
                  </ul>
                </section>
              )}

              <SectionHeading>Raised livestock</SectionHeading>
              {state.animals.length === 0 && (
                <Notice>No livestock yet. Open the Animals tab and bring home one hen.</Notice>
              )}
              <ul className={grid}>
                {state.animals.map((animal) => {
                  const def = ANIMAL_CATALOG[animal.species];
                  const kind = animal.isBaby ? `Baby ${BABY_LABELS[animal.species]}` : def.name;
                  const sex = animalSex(animal);
                  const milkBlock = milkBlockedReason(animal.species, sex);
                  return (
                    <ShopCard
                      key={animal.id}
                      picture={<ItemPicture preview={{ kind: "animal", species: animal.species }} alt={animal.name} />}
                      title={animal.name}
                      description={`${kind} · ${sex === "female" ? "Female" : "Male"}`}
                      pills={
                        <>
                          <StatPill>
                            <Coins className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                            {def.sellPrice}c
                          </StatPill>
                          {milkBlock ? (
                            <StatPill>{milkBlock}</StatPill>
                          ) : animal.isBaby ? (
                            <StatPill>still growing</StatPill>
                          ) : animal.productReady && def.productName ? (
                            <StatPill tone="jade">{def.productName} ready</StatPill>
                          ) : null}
                        </>
                      }
                      actions={
                        <button type="button" className={btn} onClick={() => onAction({ type: "sell_animal", animalId: animal.id })}>
                          Sell
                        </button>
                      }
                    />
                  );
                })}
              </ul>
            </div>
          )}

          {tab === "seeds" && (
            <ul className={grid}>
              {CROP_IDS.map((id) => {
                const crop = CROP_CATALOG[id];
                const owned = state.inventory.seeds[id] ?? 0;
                return (
                  <ShopCard
                    key={id}
                    accent={crop.accentColor}
                    picture={<ItemPicture preview={{ kind: "crop", id }} alt={crop.name} />}
                    title={crop.name}
                    badges={crop.regrows ? <span className={`${tag} bg-[var(--jade)] text-[var(--ink)]`}>Regrows</span> : null}
                    description={`Grows in ${formatGrow(crop.growSeconds)}`}
                    disabledReason={coinShortfall(coins, crop.seedCost) ?? coinShortfall(coins, crop.seedCost * 5, "Buy ×5")}
                    pills={
                      <>
                        <PricePill cost={crop.seedCost} coins={coins} />
                        <StatPill>owned {owned}</StatPill>
                      </>
                    }
                    actions={
                      <>
                        <button
                          type="button"
                          className={btn}
                          disabled={coins < crop.seedCost}
                          onClick={() => onAction({ type: "buy_seed", cropId: id, quantity: 1 })}
                        >
                          Buy ×1
                        </button>
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={coins < crop.seedCost * 5}
                          onClick={() => onAction({ type: "buy_seed", cropId: id, quantity: 5 })}
                        >
                          Buy ×5
                        </button>
                      </>
                    }
                  />
                );
              })}
            </ul>
          )}

          {tab === "animals" && (
            <div className="flex flex-col gap-3">
              <Notice>Build a closed pen before buying livestock. Two happy adults of the same species can raise babies.</Notice>
              <ul className={grid}>
                {ANIMAL_SPECIES_LIST.map((species: AnimalSpecies) => {
                  const animal = ANIMAL_CATALOG[species];
                  return (
                    <ShopCard
                      key={species}
                      picture={<ItemPicture preview={{ kind: "animal", species }} alt={animal.name} />}
                      title={animal.name}
                      description={animal.description}
                      disabledReason={coinShortfall(coins, animal.buyPrice)}
                      pills={
                        <>
                          <PricePill cost={animal.buyPrice} coins={coins} />
                          <StatPill>{animal.productName ?? "County Fair landmark"}</StatPill>
                        </>
                      }
                      actions={
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={coins < animal.buyPrice}
                          onClick={() =>
                            onAction({
                              type: "buy_animal",
                              species,
                              x: Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(state.player.x))),
                              z: Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(state.player.z))),
                            })
                          }
                        >
                          Buy
                        </button>
                      }
                    />
                  );
                })}
              </ul>

              <SectionHeading hint="Dogs and cats roam the whole meadow. No pen needed — they shepherd strays, chase pests, and nap in the sun.">
                Free-Roaming Farm Companions
              </SectionHeading>
              <ul className={grid}>
                {COMPANION_SPECIES_LIST.map((species: CompanionSpecies) => {
                  const companion = COMPANION_CATALOG[species];
                  const adopted = (state.companions ?? []).filter((candidate) => candidate.species === species).length;
                  const full = adopted >= companion.maxCount;
                  return (
                    <ShopCard
                      key={species}
                      accent={companion.accentColor}
                      picture={<ItemPicture preview={{ kind: "companion", species }} alt={companion.name} />}
                      title={companion.name}
                      description={companion.description}
                      disabledReason={full ? "Adoption limit reached." : coinShortfall(coins, companion.adoptCost)}
                      pills={
                        <>
                          <PricePill cost={companion.adoptCost} coins={coins} />
                          <StatPill tone={full ? "jade" : "neutral"}>
                            {adopted} / {companion.maxCount} adopted
                          </StatPill>
                        </>
                      }
                      actions={
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={full || coins < companion.adoptCost}
                          onClick={() => onAction({ type: "adopt_companion", species })}
                        >
                          Adopt
                        </button>
                      }
                    />
                  );
                })}
              </ul>

              <SectionHeading hint="Stock calm water with the Fish tool. Farmers net them when they grow full size and haul the catch to the Warehouse.">
                Pond Fish Fry
              </SectionHeading>
              <ul className={grid}>
                {FISH_SPECIES_LIST.map((species: FishSpecies) => {
                  const fish = FISH_CATALOG[species];
                  const owned = state.inventory.fishFry?.[species] ?? 0;
                  return (
                    <ShopCard
                      key={species}
                      accent={fish.accentColor}
                      picture={<ItemPicture preview={{ kind: "fish", species }} alt={fish.name} />}
                      title={fish.name}
                      description={`Grows in ${formatGrow(fish.growSeconds)} · sells ${fish.sellPrice}c`}
                      disabledReason={coinShortfall(coins, fish.fryCost) ?? coinShortfall(coins, fish.fryCost * 3, "Buy ×3")}
                      pills={
                        <>
                          <PricePill cost={fish.fryCost} coins={coins} />
                          <StatPill>{owned} fry owned</StatPill>
                        </>
                      }
                      actions={
                        <>
                          <button
                            type="button"
                            className={btn}
                            disabled={coins < fish.fryCost}
                            onClick={() => onAction({ type: "buy_fish_fry", species, quantity: 1 })}
                          >
                            Buy ×1
                          </button>
                          <button
                            type="button"
                            className={btnWheat}
                            disabled={coins < fish.fryCost * 3}
                            onClick={() => onAction({ type: "buy_fish_fry", species, quantity: 3 })}
                          >
                            Buy ×3
                          </button>
                        </>
                      }
                    />
                  );
                })}
              </ul>

              <SectionHeading>Warehouse Animal &amp; Fish Feed</SectionHeading>
              <ShopCard
                as="div"
                picture={<ItemPicture preview={{ kind: "feed" }} alt="Warehouse Feed" />}
                title="Feed sacks"
                badges={<StatPill tone="jade">{feedOnHand} in Warehouse</StatPill>}
                description="Farmers haul sacks to troughs, hungry animals, and pond fish."
                disabledReason={coinShortfall(coins, FEED_BUNDLE_COST) ?? coinShortfall(coins, feedPackCost, `The ${feedPackSize}-feed pack`)}
                actions={
                  <>
                    <button
                      type="button"
                      className={btnWheat}
                      disabled={coins < FEED_BUNDLE_COST}
                      onClick={() => onAction({ type: "buy_feed", quantity: FEED_BUNDLE_SIZE })}
                    >
                      Buy {FEED_BUNDLE_SIZE} Feed · {FEED_BUNDLE_COST}c
                    </button>
                    <button
                      type="button"
                      className={btn}
                      disabled={coins < feedPackCost}
                      onClick={() => onAction({ type: "buy_feed", quantity: feedPackSize })}
                    >
                      Buy {feedPackSize} Feed · {feedPackCost}c
                    </button>
                  </>
                }
              />
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {FEED_CROPS.map((cropId) => {
                  const owned = state.inventory.harvest[cropId] ?? 0;
                  return (
                    <button
                      key={cropId}
                      type="button"
                      className={`${btn} justify-start rounded-2xl text-left`}
                      disabled={owned < 1}
                      onClick={() => onAction({ type: "craft_feed", cropId })}
                    >
                      <ItemPicture preview={{ kind: "harvest", id: cropId }} alt="" size={22} />
                      <span className="min-w-0 flex-1">
                        Craft 3 Feed from 1 {CROP_CATALOG[cropId].name}
                        <span className="font-normal text-[var(--ink-soft)]"> · {owned} in Warehouse</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(tab === "machinery" || tab === "buildings") && (
            <div className="flex flex-col gap-3">
              <Notice>
                Buildings and field machinery are placed directly from the bottom toolbar — coins are deducted when placed!
              </Notice>
              <HitchRack state={state} onAction={onAction} />
            </div>
          )}

          {tab === "expand" && (
            <ul className={grid}>
              {EXPAND_ORDER.map((id) => {
                const parcel = PARCEL_CATALOG[id];
                const unlocked = state.unlockedParcels.includes(id);
                const bonus = Math.round(parcel.growthBonus * 100);
                return (
                  <ShopCard
                    key={id}
                    accent={parcel.accentColor}
                    picture={
                      <span
                        className="inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-xl border border-[var(--ink)]/25"
                        style={{ background: parcel.accentColor }}
                        aria-hidden
                      >
                        <MapIcon className="h-6 w-6 text-[var(--cream)]" strokeWidth={2} />
                      </span>
                    }
                    title={parcel.name}
                    description={parcel.description}
                    disabledReason={unlocked ? undefined : coinShortfall(coins, parcel.cost)}
                    pills={
                      <>
                        {!unlocked && <PricePill cost={parcel.cost} coins={coins} />}
                        {bonus > 0 && <StatPill tone="jade">Perk: +{bonus}% growth</StatPill>}
                      </>
                    }
                    actions={
                      unlocked ? (
                        <StatPill tone="forest">
                          <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden />
                          Unlocked
                        </StatPill>
                      ) : (
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={coins < parcel.cost}
                          onClick={() => onAction({ type: "buy_parcel", parcelId: id })}
                        >
                          Unlock · {parcel.cost.toLocaleString()}c
                        </button>
                      )
                    }
                  />
                );
              })}
            </ul>
          )}

          {tab === "farmers" && (
            <div className="flex flex-col gap-3">
              <SectionHeading hint={`${state.farmers.length} of ${MAX_FARMERS} farmhands on the crew`}>Your crew</SectionHeading>
              {state.farmers.length === 0 ? (
                <Notice>No one else is on the crew yet. Hire the hand below and they&apos;ll take the next chore.</Notice>
              ) : (
                <ul className={grid}>
                  {state.farmers.map((farmer) => {
                    const pay = crewPayLine(state, farmer);
                    return (
                      <ShopCard
                        key={farmer.id}
                        accent={farmer.accentColor}
                        picture={<ItemPicture preview={{ kind: "farmer", accentColor: farmer.accentColor }} alt={farmer.name} size={40} />}
                        title={farmer.name}
                        description={farmer.status?.trim() || "Tending the farm"}
                        pills={
                          <span
                            className={`text-[11px] leading-snug ${
                              pay.warning ? "font-semibold text-[var(--terracotta)]" : "text-[var(--ink-soft)]"
                            }`}
                          >
                            {pay.line}
                          </span>
                        }
                      />
                    );
                  })}
                </ul>
              )}

              {crewFull ? (
                <p className="ink-card flex items-center gap-2 rounded-2xl bg-[var(--forest)]! px-3 py-2.5 text-sm font-semibold text-[var(--cream)]">
                  <Users className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                  Full Crew ({MAX_FARMERS}/{MAX_FARMERS})
                </p>
              ) : (
                nextFarmer &&
                hireCost !== null && (
                  <>
                    <SectionHeading>Ready to hire</SectionHeading>
                    <ShopCard
                      as="article"
                      accent={nextFarmer.accentColor}
                      picture={<ItemPicture preview={{ kind: "farmer", accentColor: nextFarmer.accentColor }} alt={nextFarmer.name} />}
                      title={nextFarmer.name}
                      description={nextFarmer.bio}
                      disabledReason={coinShortfall(coins, hireCost)}
                      pills={
                        <>
                          {hireCost === 0 ? <StatPill tone="jade">Ready to start</StatPill> : <PricePill cost={hireCost} coins={coins} />}
                          <StatPill>
                            {(() => {
                              const base = farmerWageCoins(state.farmers.length);
                              if (base <= 0) return "No wage";
                              const autumn = currentSeason(state) === "autumn";
                              const wage = autumn ? Math.round(base * HARVEST_RUSH_WAGE_MULT) : base;
                              return autumn
                                ? `Wage ${wage}c · Harvest rush +${Math.round((HARVEST_RUSH_WAGE_MULT - 1) * 100)}%`
                                : `Wage ${wage}c each payday`;
                            })()}
                          </StatPill>
                        </>
                      }
                      actions={
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={coins < hireCost}
                          onClick={() => onAction({ type: "hire_farmer" })}
                        >
                          Hire {nextFarmer.name}
                        </button>
                      }
                    />
                  </>
                )
              )}
            </div>
          )}
        </div>
        {tab === "market" && (
          <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--ink)]/20 bg-[var(--parchment)] px-4 pb-[max(0.75rem,var(--safe-bottom))] pt-2.5 sm:px-5 sm:pb-3">
            <p className="min-w-0 text-xs leading-snug text-[var(--ink-soft)]">
              {stockCount > 0 ? `Warehouse stock · ${stockCount.toLocaleString()}` : "Warehouse is empty. Harvest a bed, then sell it here."}
            </p>
            <button
              type="button"
              className={`${btnWheat} shrink-0 px-4 text-sm font-bold`}
              disabled={stockCount === 0}
              onClick={() => onAction({ type: "sell_all_harvest" })}
            >
              <Coins className="size-4 shrink-0" strokeWidth={2.25} aria-hidden />
              Sell all{sellAllTotal > 0 ? ` · ${sellAllTotal.toLocaleString()}c` : ""}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}

function HitchRack({
  state,
  onAction,
}: {
  state: FarmState;
  onAction: (action: PlayerAction) => void;
}) {
  return (
    <section className="flex flex-col gap-2">
      <SectionHeading hint="Auto-hitches on the Vintage Tractor">Vintage Tractor Hitch Rack</SectionHeading>
      <ul className={grid}>
        {TRACTOR_IMPLEMENT_IDS.map((id) => {
          const item = TRACTOR_IMPLEMENTS[id];
          const owned = state.inventory.implements?.[id] === true;
          return (
            <ShopCard
              key={id}
              accent={item.accentColor}
              title={item.name}
              badges={
                <span className={`${tag} ink-pill text-[var(--ink)]`} style={{ background: item.accentColor }}>
                  {item.effectBadge}
                </span>
              }
              description={item.description}
              pills={owned ? undefined : <PricePill cost={item.cost} coins={state.coins} />}
              disabledReason={owned ? undefined : coinShortfall(state.coins, item.cost)}
              actions={
                owned ? (
                  <StatPill tone="forest">
                    <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden />
                    Owned
                  </StatPill>
                ) : (
                  <button
                    type="button"
                    className={btnWheat}
                    disabled={state.coins < item.cost}
                    onClick={() => onAction({ type: "buy_implement", implementId: id })}
                  >
                    Buy Implement
                  </button>
                )
              }
            />
          );
        })}
      </ul>
    </section>
  );
}

function PriceSparkline({ points }: { points: Array<{ season: Season; mult: number }> }) {
  if (points.length === 0) return null;
  const values = points.map((point) => point.mult);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(0.04, high - low);
  const width = 56;
  const height = 18;
  const coords = values
    .map((value, index) => {
      const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * (width - 4) + 2;
      const y = height - 3 - ((value - low) / span) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const now = values[0] ?? 1;
  const hint = now >= high - 0.001 ? "Sell!" : now <= low + 0.001 ? "Hold!" : "Steady";
  const stroke = hint === "Sell!" ? "#355137" : hint === "Hold!" ? "#b84b3d" : "#8a6230";
  return (
    <span
      className="inline-flex items-center gap-1"
      title={points.map((point) => `${point.season} ${point.mult.toFixed(2)}×`).join(" · ")}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
        <polyline fill="none" stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" points={coords} />
      </svg>
      <span className="text-[10px] font-semibold">{hint}</span>
    </span>
  );
}

function SellGroup({
  title,
  rows,
  state,
  festival,
  festivalMult,
  onAction,
}: {
  title: string;
  rows: HarvestItemId[];
  state: FarmState;
  festival: boolean;
  festivalMult: number;
  onAction: (action: PlayerAction) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <SectionHeading>{title}</SectionHeading>
      <ul className={grid}>
        {rows.map((id) => {
          const item = HARVEST_ITEMS[id];
          const count = state.inventory.harvest[id] ?? 0;
          const price = unitPrice(state, id, "common", festivalMult);
          const finePrice = unitPrice(state, id, "fine", festivalMult);
          const heirloomPrice = unitPrice(state, id, "heirloom", festivalMult);
          const featured = state.market.featuredItem === id;
          const trend = getSeasonalPriceTrend(state, id);
          const ribbonBonus = state.countyFair?.ribbonBonuses?.[id] ?? 0;
          const storedQuality = state.inventory.quality?.[id];
          const heirloom = Math.max(0, Math.min(count, storedQuality?.heirloom ?? 0));
          const fine = Math.max(0, Math.min(count - heirloom, storedQuality?.fine ?? 0));
          const common = Math.max(0, count - fine - heirloom);
          const showCommon = common > 0 || (fine === 0 && heirloom === 0);
          const village = ensureVillageState(state);
          const cold = getColdStorageSummary(village.economy.coldStorage);
          const canChill = cold.capacity > cold.used;
          const isShortage = village.economy.shortageItems.includes(id);
          const sat = village.economy.regionalSaturation[id] ?? 0;
          const regionalMult = villagePriceMultiplier(state, id);
          return (
            <ShopCard
              key={id}
              picture={<ItemPicture preview={{ kind: "harvest", id }} alt={item.name} />}
              title={
                <>
                  {item.name}
                  <span className="font-normal tabular-nums text-[var(--ink-soft)]"> ×{count}</span>
                </>
              }
              badges={
                <>
                  {item.kind === "fish" && (
                    <span className={`${tag} ink-pill bg-[#6FAAA0] text-[var(--ink)]`}>Fish</span>
                  )}
                  {item.kind === "artisan" && <span className={`${tag} bg-[var(--wheat)] text-[var(--ink)]`}>Artisan</span>}
                  {featured && <span className={`${tag} bg-[var(--terracotta)] text-[var(--cream)]`}>1.35×</span>}
                  {festival && <span className={`${tag} bg-[var(--terracotta)] text-[var(--cream)]`}>+35%</span>}
                  {isShortage && <span className={`${tag} bg-[var(--forest)] text-[var(--cream)]`}>Shortage!</span>}
                  {!isShortage && sat >= 0.35 && (
                    <span className={`${tag} bg-[var(--terracotta-soft)] text-[var(--ink)]`}>Surplus</span>
                  )}
                  {Math.abs(regionalMult - 1) >= 0.03 && (
                    <span className={`${tag} border border-[var(--ink)]/25 bg-[var(--parchment)] text-[var(--ink)]`}>
                      Region {regionalMult.toFixed(2)}×
                    </span>
                  )}
                  {ribbonBonus > 0 && (
                    <span className={`${tag} ink-pill bg-[#6FAAA0] text-[var(--ink)]`}>Blue-Ribbon +8%</span>
                  )}
                  <PriceSparkline points={trend} />
                </>
              }
              description={festival ? "Festival price" : undefined}
              pills={
                <>
                  {showCommon && (
                    <StatPill>
                      <Coins className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                      {price}c{fine === 0 && heirloom === 0 ? " each" : ""}
                    </StatPill>
                  )}
                  {fine > 0 && (
                    <span className="ink-pill inline-flex items-center gap-1 rounded-full bg-[var(--wheat-soft)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ink)]">
                      ★ Fine ×{fine} · {finePrice}c
                    </span>
                  )}
                  {heirloom > 0 && (
                    <span className="ink-pill inline-flex items-center gap-1 rounded-full bg-[var(--stone)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ink)]">
                      ★★★ Heirloom ×{heirloom} · {heirloomPrice}c
                    </span>
                  )}
                </>
              }
              actions={
                <>
                  {canChill && (
                    <button
                      type="button"
                      className={btn}
                      title="Tuck into Cold Storage to hold for seasonal shortages"
                      onClick={() =>
                        onAction(
                          toVillagePlayerAction({
                            kind: "store_cold_storage",
                            itemId: id,
                            qty: Math.min(count, cold.capacity - cold.used, 4),
                          })
                        )
                      }
                    >
                      <Snowflake className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                      Chill
                    </button>
                  )}
                  <button type="button" className={btn} onClick={() => onAction({ type: "sell_harvest", itemId: id, quantity: 1 })}>
                    Sell 1
                  </button>
                  <button
                    type="button"
                    className={btnForest}
                    onClick={() => onAction({ type: "sell_harvest", itemId: id, quantity: count })}
                  >
                    Sell stack
                  </button>
                </>
              }
            />
          );
        })}
      </ul>
    </section>
  );
}

function RegionalEconomyMarketCard({
  state,
  onAction,
}: {
  state: FarmState;
  onAction: (action: PlayerAction) => void;
}) {
  const village = ensureVillageState(state);
  const spec = computeSpecializationForFarm(state);
  const cold = getColdStorageSummary(village.economy.coldStorage);
  return (
    <section className="ink-card rounded-2xl p-2.5 sm:p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-soft)]">
            Regional Economy · {spec.identityTitle}
          </p>
          <p className="text-xs text-[var(--ink-soft)]">
            Selling big surpluses softens local prices — chill off-season harvests or ship to distant towns in Journal → Village.
          </p>
        </div>
        {cold.tier === 0 && cold.nextTier ? (
          <button
            type="button"
            className={btnWheat}
            disabled={state.coins < cold.nextTier.upgradeCost}
            onClick={() => onAction(toVillagePlayerAction({ kind: "upgrade_cold_storage" }))}
          >
            <Snowflake className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
            Build Cold Cellar · {cold.nextTier.upgradeCost}c
          </button>
        ) : (
          <StatPill tone="jade">
            <Snowflake className="h-3 w-3" strokeWidth={2.25} aria-hidden />
            Cold Vault {cold.used}/{cold.capacity}
          </StatPill>
        )}
      </div>
      {village.economy.shortageItems.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          <span className="font-semibold text-[var(--forest)]">Seasonal Shortages (+26%):</span>
          {village.economy.shortageItems.map((id) => (
            <span
              key={id}
              className="rounded-full border border-[var(--forest)]/30 bg-[var(--parchment)] px-2 py-0.5 font-semibold"
            >
              {HARVEST_ITEMS[id]?.name ?? id}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
