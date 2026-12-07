"use client";

import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  BABY_LABELS,
  BUILDING_IDS,
  COMPANION_CATALOG,
  COMPANION_SPECIES_LIST,
  CROP_CATALOG,
  CROP_IDS,
  EQUIPMENT_IDS,
  FARMER_ROSTER,
  FEED_BUNDLE_COST,
  FEED_BUNDLE_SIZE,
  FISH_CATALOG,
  FISH_SPECIES_LIST,
  getNextFarmerHireCost,
  getSeasonalPriceTrend,
  getStructureFootprint,
  HARVEST_ITEMS,
  HARVEST_ITEM_IDS,
  MACHINERY_CATALOG,
  QUALITY_MULTIPLIER,
  MAX_FARMERS,
  PARCEL_CATALOG,
  TRACTOR_IMPLEMENT_IDS,
  TRACTOR_IMPLEMENTS,
} from "@/lib/catalog";
import {
  WORLD_SIZE,
  type AnimalSpecies,
  type CompanionSpecies,
  type CropId,
  type FarmState,
  type FishSpecies,
  type HarvestItemId,
  type MachineryId,
  type QualityTier,
  type ParcelId,
  type PlayerAction,
  type Season,
} from "@/lib/types";
import { FootprintStamp } from "@/components/hud/FootprintStamp";
import { getStyleBPreviewUrl, type ShopPreviewKey } from "@/renderer/styleBPreviews";
import {
  Check,
  Coins,
  Info,
  Map as MapIcon,
  PartyPopper,
  PawPrint,
  Sprout,
  Store,
  Tractor,
  Users,
  Warehouse,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";

export type ShopTab = "market" | "seeds" | "animals" | "buildings" | "machinery" | "expand" | "farmers";

const TABS: Array<{ id: ShopTab; label: string; short: string; icon: LucideIcon }> = [
  { id: "market", label: "Market / Sell", short: "Market", icon: Store },
  { id: "seeds", label: "Seeds", short: "Seeds", icon: Sprout },
  { id: "animals", label: "Animals", short: "Animals", icon: PawPrint },
  { id: "buildings", label: "Buildings", short: "Buildings", icon: Warehouse },
  { id: "machinery", label: "Machinery & Pest Control", short: "Machinery", icon: Tractor },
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
const btn =
  "ink-btn touch-target inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--cream)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] tabular-nums disabled:cursor-not-allowed disabled:opacity-40";
const btnWheat = `${btn} bg-[var(--wheat)]`;
const btnForest = `${btn} bg-[var(--forest)] text-[var(--cream)]`;

const tag = "inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none";

function formatGrow(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} hr`;
}

const FESTIVAL_SELL_BONUS = 1.35;

function marketFestivalOn(state: FarmState, now = Date.now()): boolean {
  const event = state.activeEvent;
  return !!event && event.type === "market_festival" && now < event.endsAt;
}

function unitPrice(state: FarmState, id: HarvestItemId, festival: boolean): number {
  const base = HARVEST_ITEMS[id].basePrice;
  const multiplier = (state.market.multipliers[id] ?? 1) * (festival ? FESTIVAL_SELL_BONUS : 1);
  return Math.max(0, Math.round(base * multiplier));
}

function qualityUnitPrice(base: number, tier: QualityTier): number {
  return Math.max(0, Math.round(base * QUALITY_MULTIPLIER[tier]));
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

function ItemPicture({ preview, alt, size = 44 }: { preview: ShopPreviewKey; alt: string; size?: number }) {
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
  accent,
  as: Tag = "li",
}: {
  picture?: ReactNode;
  title: ReactNode;
  badges?: ReactNode;
  description?: ReactNode;
  pills?: ReactNode;
  actions?: ReactNode;
  accent?: string;
  as?: "li" | "article" | "div";
}) {
  return (
    <Tag
      className="ink-card animate-pop-in flex flex-col gap-2 rounded-2xl p-3"
      style={accent ? { boxShadow: `inset 4px 0 0 ${accent}, inset 0 1px 0 rgba(255,255,255,0.72), 0 2px 0 rgba(73,51,43,0.14)` } : undefined}
    >
      <div className="flex items-start gap-2.5">
        {picture}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold leading-tight">
            <span>{title}</span>
            {badges}
          </p>
          {description && <div className="pt-0.5 text-[11px] leading-snug text-[var(--ink-soft)]">{description}</div>}
        </div>
      </div>
      {(pills || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">{pills}</div>
          {actions && <div className="ml-auto flex flex-wrap items-center gap-1.5">{actions}</div>}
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

const grid = "grid grid-cols-1 gap-2.5 sm:grid-cols-2";

export function ShopModal({ open, state, onClose, onAction, initialTab }: ShopModalProps) {
  const requested = initialTab ?? "market";
  const [tab, setTab] = useState<ShopTab>(requested);
  const [syncedRequest, setSyncedRequest] = useState(requested);
  if (requested !== syncedRequest) {
    setSyncedRequest(requested);
    setTab(requested);
  }
  const titleId = useId();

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
  const festival = marketFestivalOn(state);
  const sellAllTotal = harvestRows.reduce((sum, id) => sum + unitPrice(state, id, festival) * (state.inventory.harvest[id] ?? 0), 0);

  const badgeFor = (id: ShopTab): string | null => {
    if (id === "market") return stockCount > 0 ? stockCount.toLocaleString() : null;
    if (id === "farmers") return `${state.farmers.length}/${MAX_FARMERS}`;
    return null;
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-end justify-center bg-[rgba(73,51,43,0.32)] p-0 sm:items-center sm:p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-sheet animate-sheet-in font-ui flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:max-h-[min(84dvh,48rem)] sm:rounded-3xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden>
          <span className="h-1.5 w-11 rounded-full bg-[var(--ink)]/25" />
        </div>

        <header className="flex items-start justify-between gap-3 px-4 pb-2 pt-2 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[var(--ink-muted)]">Village market</p>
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
                  Festival +35%
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="ink-btn touch-target flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--cream)]"
            onClick={onClose}
            aria-label="Close shop"
          >
            <X className="h-4.5 w-4.5" strokeWidth={2.5} />
          </button>
        </header>

        <nav
          className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto border-b border-[var(--ink)]/15 px-4 pb-2.5 pt-1 sm:px-5"
          role="tablist"
          aria-label="Shop sections"
        >
          {TABS.map((item) => {
            const active = tab === item.id;
            const Icon = item.icon;
            const badge = badgeFor(item.id);
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={item.label}
                className={`ink-btn touch-target inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${
                  active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
                onClick={() => setTab(item.id)}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                <span className="sm:hidden">{item.short}</span>
                <span className="hidden sm:inline">{item.label}</span>
                {badge && (
                  <span
                    className={`rounded-full px-1.5 text-[10px] leading-4 tabular-nums ${
                      active ? "bg-[var(--cream)]/25 text-[var(--cream)]" : "bg-[var(--wheat-soft)] text-[var(--ink)]"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="cozy-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,var(--safe-bottom))] pt-3 sm:px-5 sm:pb-5">
          {tab === "market" && (
            <div className="flex flex-col gap-3">
              <section className="ink-card flex flex-col gap-3 rounded-2xl bg-[var(--wheat-soft)]/70! p-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <ItemPicture preview={{ kind: "harvest", id: state.market.featuredItem }} alt={featured.name} size={40} />
                  <div className="min-w-0 text-sm leading-snug">
                    <p className="text-[10px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">Today&apos;s favorite</p>
                    <p>
                      The market is sweet on <strong>{featured.name}</strong>{" "}
                      <span className={`${tag} bg-[var(--terracotta)] text-[var(--cream)]`}>1.35×</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="ink-btn touch-target inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--wheat)] px-4 py-2.5 text-sm font-bold tabular-nums disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
                  disabled={harvestRows.length === 0}
                  onClick={() => onAction({ type: "sell_all_harvest" })}
                >
                  <Coins className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                  Sell All
                  {sellAllTotal > 0 ? ` · ${sellAllTotal.toLocaleString()}c` : ""}
                  {festival && sellAllTotal > 0 ? " · +35%" : ""}
                </button>
              </section>

              <SellGroup title="Harvest" rows={cropRows} state={state} festival={festival} onAction={onAction} />
              <SellGroup title="Milk, wool & eggs" rows={goodsRows} state={state} festival={festival} onAction={onAction} />
              <SellGroup title="Pond fish" rows={fishRows} state={state} festival={festival} onAction={onAction} />
              <SellGroup title="Artisan goods" rows={artisanRows} state={state} festival={festival} onAction={onAction} />
              {harvestRows.length === 0 && (
                <Notice>The larder is empty. Ripen a crop or collect from the herd.</Notice>
              )}

              <SectionHeading>Raised livestock</SectionHeading>
              {state.animals.length === 0 && <p className="text-sm text-[var(--ink-soft)]">No animals in the meadow yet.</p>}
              <ul className={grid}>
                {state.animals.map((animal) => {
                  const def = ANIMAL_CATALOG[animal.species];
                  const kind = animal.isBaby ? `Baby ${BABY_LABELS[animal.species]}` : def.name;
                  return (
                    <ShopCard
                      key={animal.id}
                      picture={<ItemPicture preview={{ kind: "animal", species: animal.species }} alt={animal.name} />}
                      title={animal.name}
                      description={kind}
                      pills={
                        <>
                          <StatPill>
                            <Coins className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                            {def.sellPrice}c
                          </StatPill>
                          {animal.isBaby ? (
                            <StatPill>still growing</StatPill>
                          ) : animal.productReady ? (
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
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Notice>Build a closed fence pen before the herd arrives. An open gap and they will wander off.</Notice>
                <Notice>Keep 2+ happy adults of the same species in a closed pen—they can give birth to baby animals!</Notice>
              </div>
              <ul className={grid}>
                {ANIMAL_SPECIES_LIST.map((species: AnimalSpecies) => {
                  const animal = ANIMAL_CATALOG[species];
                  return (
                    <ShopCard
                      key={species}
                      picture={<ItemPicture preview={{ kind: "animal", species }} alt={animal.name} />}
                      title={animal.name}
                      description={animal.description}
                      pills={
                        <>
                          <PricePill cost={animal.buyPrice} coins={coins} />
                          <StatPill>{animal.productName}</StatPill>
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
                          {full ? "Family full" : "Adopt"}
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
                        {owned > 0 ? <span className="font-normal text-[var(--ink-soft)]"> · {owned} owned</span> : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "buildings" && (
            <div className="flex flex-col gap-3">
              <Notice>You can also build directly from the Build group in the bottom bar!</Notice>
              <GearList ids={BUILDING_IDS} state={state} onAction={onAction} />
            </div>
          )}

          {tab === "machinery" && (
            <div className="flex flex-col gap-3">
              <HitchRack state={state} onAction={onAction} />
              <GearList ids={EQUIPMENT_IDS} state={state} onAction={onAction} />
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
                <p className="text-sm text-[var(--ink-soft)]">The meadow is waiting for its first farmhand.</p>
              ) : (
                <ul className={grid}>
                  {state.farmers.map((farmer) => (
                    <ShopCard
                      key={farmer.id}
                      accent={farmer.accentColor}
                      picture={<ItemPicture preview={{ kind: "farmer", accentColor: farmer.accentColor }} alt={farmer.name} size={40} />}
                      title={farmer.name}
                      description={farmer.status?.trim() || "Tending the farm"}
                    />
                  ))}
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
                      pills={hireCost === 0 ? <StatPill tone="jade">Ready to start</StatPill> : <PricePill cost={hireCost} coins={coins} />}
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
              pills={<PricePill cost={item.cost} coins={state.coins} />}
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

function GearList({
  ids,
  state,
  onAction,
}: {
  ids: readonly MachineryId[];
  state: FarmState;
  onAction: (action: PlayerAction) => void;
}) {
  return (
    <ul className={grid}>
      {ids.map((id) => {
        const item = MACHINERY_CATALOG[id];
        const owned = state.inventory.machinery[id] ?? 0;
        return (
          <ShopCard
            key={id}
            picture={<ItemPicture preview={{ kind: "machinery", id }} alt={item.name} />}
            title={item.name}
            badges={
              <>
                {item.category === "building" && (
                  <span className="ink-pill inline-flex items-center gap-1 rounded-full bg-[var(--cream)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink)]">
                    <FootprintStamp
                      w={item.footprint?.w ?? getStructureFootprint(id).w}
                      h={item.footprint?.h ?? getStructureFootprint(id).h}
                      compact
                    />
                  </span>
                )}
                {id === "warehouse" ? (
                  <span className={`${tag} ink-pill bg-[var(--wheat)] text-[var(--ink)]`}>Harvest drop-off &amp; feed hub</span>
                ) : null}
              </>
            }
            description={item.description}
            pills={
              <>
                <PricePill cost={item.cost} coins={state.coins} />
                <StatPill tone={owned > 0 ? "jade" : "neutral"}>owned {owned}</StatPill>
              </>
            }
            actions={
              <button
                type="button"
                className={btnWheat}
                disabled={state.coins < item.cost}
                onClick={() => onAction({ type: "buy_machinery", machineryId: id })}
              >
                Buy
              </button>
            }
          />
        );
      })}
    </ul>
  );
}

function SellGroup({
  title,
  rows,
  state,
  festival,
  onAction,
}: {
  title: string;
  rows: HarvestItemId[];
  state: FarmState;
  festival: boolean;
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
          const price = unitPrice(state, id, festival);
          const featured = state.market.featuredItem === id;
          const trend = getSeasonalPriceTrend(state, id);
          const ribbonBonus = state.countyFair?.ribbonBonuses?.[id] ?? 0;
          const storedQuality = state.inventory.quality?.[id];
          const heirloom = Math.max(0, Math.min(count, storedQuality?.heirloom ?? 0));
          const fine = Math.max(0, Math.min(count - heirloom, storedQuality?.fine ?? 0));
          const common = Math.max(0, count - fine - heirloom);
          const showCommon = common > 0 || (fine === 0 && heirloom === 0);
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
                      ★ Fine ×{fine} · {qualityUnitPrice(price, "fine")}c
                    </span>
                  )}
                  {heirloom > 0 && (
                    <span className="ink-pill inline-flex items-center gap-1 rounded-full bg-[var(--stone)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ink)]">
                      ★★★ Heirloom ×{heirloom} · {qualityUnitPrice(price, "heirloom")}c
                    </span>
                  )}
                </>
              }
              actions={
                <>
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
