import { HARVEST_ITEMS } from "../lib/catalog";
import type { FarmState, HarvestItemId, QualityBreakdown, Season } from "../lib/types";
import { batchQualityValue, peekWarehouseBreakdown } from "./villageHelpers";
import type { SpecializationProfile } from "./villageSpecializations";
import { clamp, currentSeason, hash01 } from "./weather";

/* ------------------------------------------------------------------ */
/* Regional Towns & Transport                                          */
/* ------------------------------------------------------------------ */

export type RegionalTownId = "hearth_village" | "riverport" | "highcrest" | "pinehold";

export interface RegionalTownDefinition {
  id: RegionalTownId;
  name: string;
  tagline: string;
  distanceLabel: string;
  baseFlatTransport: number;
  transportPerUnit: number;
  basePriceMult: number;
  preferredItems: HarvestItemId[];
  preferredBonus: number;
  transitDiscountKind?: "barge" | "train";
  accentColor: string;
}

export const REGIONAL_TOWN_IDS: RegionalTownId[] = [
  "hearth_village",
  "riverport",
  "highcrest",
  "pinehold",
];

export const REGIONAL_TOWNS: Record<RegionalTownId, RegionalTownDefinition> = {
  hearth_village: {
    id: "hearth_village",
    name: "Hearth Meadow Village",
    tagline: "Just down the lane — zero freight cost, loves daily bakery, dairy & cottage staples.",
    distanceLabel: "Local lane",
    baseFlatTransport: 0,
    transportPerUnit: 0,
    basePriceMult: 1.0,
    preferredItems: ["wheat", "flour", "milk", "egg", "turnip", "carrot", "apple_tree", "jam"],
    preferredBonus: 0.08,
    accentColor: "#4e7350",
  },
  riverport: {
    id: "riverport",
    name: "Riverport Harbor",
    tagline: "Canal port hungry for pond fish, smoked fillets, wool, duck eggs & orchard preserves.",
    distanceLabel: "14 mi via canal",
    baseFlatTransport: 18,
    transportPerUnit: 4,
    basePriceMult: 1.08,
    preferredItems: ["carp", "trout", "koi", "smoked_fish", "duck_egg", "wool", "jam", "cheese"],
    preferredBonus: 0.2,
    transitDiscountKind: "barge",
    accentColor: "#5E9FA3",
  },
  highcrest: {
    id: "highcrest",
    name: "Highcrest City",
    tagline: "Upland metropolis paying top coin for truffles, artisan cheeses, honey, koi & heirloom fruit.",
    distanceLabel: "32 mi by rail",
    baseFlatTransport: 36,
    transportPerUnit: 7,
    basePriceMult: 1.14,
    preferredItems: ["truffle", "cheese", "honey", "smoked_fish", "koi", "peach_tree", "cherry_tree", "lavender", "honeydew"],
    preferredBonus: 0.24,
    transitDiscountKind: "train",
    accentColor: "#B84B3D",
  },
  pinehold: {
    id: "pinehold",
    name: "Pinehold Mountain Town",
    tagline: "Timber highland town paying premiums for flour, cheese, wool, roots & warm autumn/winter fare.",
    distanceLabel: "22 mi uphill",
    baseFlatTransport: 24,
    transportPerUnit: 5,
    basePriceMult: 1.09,
    preferredItems: ["flour", "potato", "pumpkin", "cabbage", "wool", "cheese", "goat_milk", "apple_tree"],
    preferredBonus: 0.2,
    accentColor: "#8C6245",
  },
};

/* ------------------------------------------------------------------ */
/* Cold Storage                                                        */
/* ------------------------------------------------------------------ */

export interface ColdStorageTierDef {
  tier: 0 | 1 | 2 | 3;
  name: string;
  capacity: number;
  upgradeCost: number;
  shortageBonus: number;
  description: string;
}

export const COLD_STORAGE_TIERS: Record<0 | 1 | 2 | 3, ColdStorageTierDef> = {
  0: {
    tier: 0,
    name: "No Cold Cellar",
    capacity: 0,
    upgradeCost: 0,
    shortageBonus: 0,
    description: "Build a Root Cellar to preserve peak harvests for off-season shortages.",
  },
  1: {
    tier: 1,
    name: "Stone Root Cellar",
    capacity: 40,
    upgradeCost: 240,
    shortageBonus: 0.06,
    description: "Holds 40 goods safe from auto-sell; +6% peak-freshness bonus during shortages.",
  },
  2: {
    tier: 2,
    name: "Sawdust Icehouse Vault",
    capacity: 100,
    upgradeCost: 620,
    shortageBonus: 0.1,
    description: "Holds 100 goods chilled year-round; +10% freshness bonus during shortages.",
  },
  3: {
    tier: 3,
    name: "Grand Cold-Chain Granary",
    capacity: 220,
    upgradeCost: 1350,
    shortageBonus: 0.14,
    description: "Holds 220 goods with frost-free vaults; +14% freshness bonus during shortages.",
  },
};

export interface ColdStorageState {
  tier: 0 | 1 | 2 | 3;
  items: Partial<Record<HarvestItemId, number>>;
  quality: Partial<Record<HarvestItemId, QualityBreakdown>>;
  storedSeason: Partial<Record<HarvestItemId, Season>>;
}

/* ------------------------------------------------------------------ */
/* Competing Simulated Farms                                           */
/* ------------------------------------------------------------------ */

export interface CompetingFarmState {
  id: string;
  name: string;
  specialtyLabel: string;
  focusItems: HarvestItemId[];
  lastShippedItem: HarvestItemId | null;
  lastShippedQty: number;
  statusNote: string;
  outputScale: number; // 0.7..1.35
}

export const COMPETING_FARM_BLUEPRINTS: Array<{
  id: string;
  name: string;
  specialtyLabel: string;
  focusItems: HarvestItemId[];
}> = [
  {
    id: "rival_coppermill",
    name: "Coppermill Co-op",
    specialtyLabel: "Bulk Grain & Roots",
    focusItems: ["wheat", "sweet_corn", "potato", "flour", "turnip"],
  },
  {
    id: "rival_briarbrook",
    name: "Briarbrook Pastures",
    specialtyLabel: "Dairy & Fleece",
    focusItems: ["milk", "wool", "egg", "cheese", "goat_milk"],
  },
  {
    id: "rival_silverfin",
    name: "Silverfin Fisheries",
    specialtyLabel: "River & Pond Catch",
    focusItems: ["carp", "trout", "smoked_fish", "duck_egg"],
  },
  {
    id: "rival_suncrest",
    name: "Suncrest Terraces",
    specialtyLabel: "Orchard & Preserves",
    focusItems: ["apple_tree", "peach_tree", "strawberry", "tomato", "jam"],
  },
];

/* ------------------------------------------------------------------ */
/* Recurring Restaurant Contracts & Negotiated Wholesale               */
/* ------------------------------------------------------------------ */

export type NegotiationStance = "fair" | "premium_quality" | "bulk_volume" | "firm_push";

export interface RestaurantContract {
  id: string;
  clientName: string;
  townId: RegionalTownId;
  kind: "restaurant" | "wholesale";
  itemId: HarvestItemId;
  qtyPerCycle: number;
  unitPrice: number;
  cyclesTotal: number;
  cyclesCompleted: number;
  completionBonus: number;
  reputationReward: number;
  status: "offer" | "active" | "completed" | "cancelled";
  negotiated: boolean;
  negotiationNote?: string;
  acceptedAt?: number;
  nextDueAt?: number;
  expiresAt: number;
}

export interface EconomyNewsItem {
  id: string;
  dayCount: number;
  text: string;
  tone: "shortage" | "surplus" | "rival" | "contract";
}

export interface RegionalEconomyState {
  /** 0..1 regional oversupply from player surplus sales & rival bumper crops */
  regionalSaturation: Partial<Record<HarvestItemId, number>>;
  /** Active seasonal shortage items (fetch +22%..+38% bonus) */
  shortageItems: HarvestItemId[];
  /** Season key for which shortages were rolled (e.g. "spring-1") */
  shortageSeasonKey: string;
  /** Simulated competing farms */
  competingFarms: CompetingFarmState[];
  /** Last day competing farms pushed shipments */
  lastRivalTickDay: number;
  /** Cold storage vault */
  coldStorage: ColdStorageState;
  /** Available + active restaurant & wholesale contracts */
  contracts: RestaurantContract[];
  /** Last contract board refresh timestamp */
  contractsRefreshedAt: number;
  /** Total town shipments completed */
  townShipmentsCompleted: number;
  /** Total contracts completed */
  contractsCompleted: number;
  /** Recent market ticker entries (capped to 8) */
  ticker: EconomyNewsItem[];
}

/* ------------------------------------------------------------------ */
/* Seasonal Shortage Rolling                                           */
/* ------------------------------------------------------------------ */

const SEASON_SHORTAGE_POOLS: Record<Season, HarvestItemId[]> = {
  spring: ["pumpkin", "smoked_fish", "wool", "cheese", "sweet_corn", "peach_tree"],
  summer: ["cabbage", "potato", "wool", "apple_tree", "cheese", "truffle"],
  autumn: ["strawberry", "tomato", "honeydew", "trout", "peach_tree", "cherry_tree"],
  winter: ["tomato", "strawberry", "sweet_corn", "honey", "milk", "lavender", "blueberry"],
};

export function seasonCycleKey(state: FarmState): string {
  const season = currentSeason(state);
  const year = Math.floor(Math.max(0, (state.clock?.dayCount ?? 1) - 1) / 16) + 1;
  return `${season}-y${year}`;
}

export function rollSeasonalShortages(state: FarmState, key: string): HarvestItemId[] {
  const season = currentSeason(state);
  const pool = [...SEASON_SHORTAGE_POOLS[season]];
  const seedNum = (state.seed ?? 1337) + key.split("").reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
  const picked: HarvestItemId[] = [];
  for (let i = 0; i < 3 && pool.length > 0; i++) {
    const idx = Math.floor(hash01(seedNum, i, 0x51a7) * pool.length);
    const [chosen] = pool.splice(idx, 1);
    if (chosen) picked.push(chosen);
  }
  return picked;
}

export function createInitialEconomyState(state: FarmState, nowMs: number): RegionalEconomyState {
  const key = seasonCycleKey(state);
  const shortageItems = rollSeasonalShortages(state, key);
  const competingFarms: CompetingFarmState[] = COMPETING_FARM_BLUEPRINTS.map((bp) => ({
    id: bp.id,
    name: bp.name,
    specialtyLabel: bp.specialtyLabel,
    focusItems: [...bp.focusItems],
    lastShippedItem: null,
    lastShippedQty: 0,
    statusNote: "Preparing seasonal wagons.",
    outputScale: 1,
  }));

  const econ: RegionalEconomyState = {
    regionalSaturation: {},
    shortageItems,
    shortageSeasonKey: key,
    competingFarms,
    lastRivalTickDay: state.clock?.dayCount ?? 1,
    coldStorage: {
      tier: 0,
      items: {},
      quality: {},
      storedSeason: {},
    },
    contracts: [],
    contractsRefreshedAt: nowMs,
    townShipmentsCompleted: 0,
    contractsCompleted: 0,
    ticker: [
      {
        id: `init-shortage-${key}`,
        dayCount: state.clock?.dayCount ?? 1,
        text: `Seasonal shortages reported in ${shortageItems.map((id) => HARVEST_ITEMS[id]?.name ?? id).join(", ")}.`,
        tone: "shortage",
      },
    ],
  };

  ensureContractOffers(state, econ, nowMs);
  return econ;
}

export function pushEconomyNews(
  econ: RegionalEconomyState,
  dayCount: number,
  text: string,
  tone: EconomyNewsItem["tone"],
  idHint: string
): void {
  econ.ticker.unshift({
    id: `${idHint}-${dayCount}-${econ.ticker.length}`,
    dayCount,
    text,
    tone,
  });
  if (econ.ticker.length > 8) econ.ticker.length = 8;
}

/* ------------------------------------------------------------------ */
/* Supply / Demand & Pricing                                           */
/* ------------------------------------------------------------------ */

export function recordRegionalSurplus(econ: RegionalEconomyState, itemId: HarvestItemId, qty: number): void {
  if (!(qty > 0)) return;
  const current = Number(econ.regionalSaturation[itemId]) || 0;
  // Bulk sales visibly soften regional demand; capped at 1.0 (~-30% pressure)
  const delta = qty * 0.022;
  econ.regionalSaturation[itemId] = clamp(current + delta, 0, 1);
}

/** Multiplier from regional saturation & seasonal shortages (baseline ~1.0). */
export function regionalItemMultiplier(econ: RegionalEconomyState, itemId: HarvestItemId): number {
  const sat = clamp(Number(econ.regionalSaturation[itemId]) || 0, 0, 1);
  // Saturation drops multiplier up to -30% (0.70x)
  let mult = 1 - sat * 0.3;
  // Seasonal shortage lifts multiplier by +26% (dampened if heavily saturated)
  if (econ.shortageItems.includes(itemId)) {
    mult *= 1.26 - sat * 0.08;
  }
  return clamp(mult, 0.68, 1.45);
}

export function tickRegionalEconomy(
  state: FarmState,
  econ: RegionalEconomyState,
  dtSeconds: number,
  nowMs: number
): void {
  const dt = clamp(dtSeconds, 0, 120);
  // 1. Decay regional saturation gradually (~20 min half-life)
  const satKeys = Object.keys(econ.regionalSaturation) as HarvestItemId[];
  if (satKeys.length > 0) {
    const decay = Math.exp(-dt / 1200);
    for (const id of satKeys) {
      const val = Number(econ.regionalSaturation[id]) || 0;
      if (val <= 0) {
        delete econ.regionalSaturation[id];
        continue;
      }
      const next = val * decay;
      if (next < 0.01) delete econ.regionalSaturation[id];
      else econ.regionalSaturation[id] = next;
    }
  }

  // 2. Roll new seasonal shortages when season/year shifts
  const key = seasonCycleKey(state);
  if (econ.shortageSeasonKey !== key) {
    econ.shortageSeasonKey = key;
    econ.shortageItems = rollSeasonalShortages(state, key);
    pushEconomyNews(
      econ,
      state.clock?.dayCount ?? 1,
      `New seasonal shortages: ${econ.shortageItems.map((id) => HARVEST_ITEMS[id]?.name ?? id).join(", ")}.`,
      "shortage",
      `shortage-${key}`
    );
  }

  // 3. Competing simulated farms ship once per in-game day
  const day = state.clock?.dayCount ?? 1;
  if (day > econ.lastRivalTickDay) {
    const daysToSim = Math.min(4, day - econ.lastRivalTickDay);
    for (let step = 0; step < daysToSim; step++) {
      const simDay = econ.lastRivalTickDay + step + 1;
      simulateCompetingFarmsDay(state, econ, simDay);
    }
    econ.lastRivalTickDay = day;
  }

  // 4. Expire stale unaccepted offers and replenish contract board
  let changed = false;
  for (const c of econ.contracts) {
    if (c.status === "offer" && c.expiresAt <= nowMs) {
      c.status = "cancelled";
      changed = true;
    }
  }
  if (changed || nowMs - econ.contractsRefreshedAt > 18 * 60_000) {
    econ.contracts = econ.contracts.filter((c) => c.status === "active" || (c.status === "offer" && c.expiresAt > nowMs));
    ensureContractOffers(state, econ, nowMs);
  }
}

export function simulateCompetingFarmsDay(
  state: FarmState,
  econ: RegionalEconomyState,
  dayCount: number
): void {
  const weather = state.clock?.weather ?? "sunny";
  const harshWeather = weather === "storm" || weather === "blizzard" || weather === "flood" || weather === "brushfire";
  for (let i = 0; i < econ.competingFarms.length; i++) {
    const rival = econ.competingFarms[i];
    const roll = hash01(state.seed ?? 101, dayCount, i, 0x71fa);
    const itemIdx = Math.floor(hash01(state.seed ?? 101, dayCount, i, 0x22cc) * rival.focusItems.length);
    const itemId = rival.focusItems[itemIdx] ?? "wheat";
    const itemLabel = HARVEST_ITEMS[itemId]?.name ?? itemId;

    if (harshWeather && roll < 0.45) {
      // Rival suffered a weather setback — supply tightens!
      const cur = Number(econ.regionalSaturation[itemId]) || 0;
      econ.regionalSaturation[itemId] = Math.max(0, cur - 0.14);
      rival.lastShippedItem = itemId;
      rival.lastShippedQty = 0;
      rival.outputScale = clamp(rival.outputScale * 0.92, 0.7, 1.35);
      rival.statusNote = `Weather slowed ${itemLabel} shipments — prices firmed up.`;
      if (i === dayCount % econ.competingFarms.length) {
        pushEconomyNews(econ, dayCount, `${rival.name} delayed ${itemLabel} wagons in ${weather}.`, "rival", `rival-${rival.id}`);
      }
    } else {
      const bumper = roll > 0.72;
      const qty = Math.round((bumper ? 9 : 4) * rival.outputScale);
      // Rival supply softens regional price gently (never crashes solo play)
      const cur = Number(econ.regionalSaturation[itemId]) || 0;
      econ.regionalSaturation[itemId] = clamp(cur + (bumper ? 0.12 : 0.05), 0, 0.85);
      rival.lastShippedItem = itemId;
      rival.lastShippedQty = qty;
      rival.outputScale = clamp(rival.outputScale * (bumper ? 1.04 : 0.99), 0.75, 1.35);
      rival.statusNote = bumper
        ? `Bumper haul: shipped ${qty} ${itemLabel} to regional markets.`
        : `Steady shipment of ${qty} ${itemLabel}.`;
      if (bumper && i === dayCount % econ.competingFarms.length) {
        pushEconomyNews(econ, dayCount, `${rival.name} flooded regional stalls with ${qty} ${itemLabel}.`, "surplus", `rival-${rival.id}`);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Cold Storage Helpers                                                */
/* ------------------------------------------------------------------ */

export function getColdStorageUsed(cold: ColdStorageState): number {
  let sum = 0;
  for (const qty of Object.values(cold.items)) {
    sum += Math.max(0, Math.floor(Number(qty) || 0));
  }
  return sum;
}

export function getColdStorageSummary(cold: ColdStorageState): {
  tier: 0 | 1 | 2 | 3;
  name: string;
  used: number;
  capacity: number;
  shortageBonus: number;
  nextTier: ColdStorageTierDef | null;
} {
  const def = COLD_STORAGE_TIERS[cold.tier];
  const next = cold.tier < 3 ? COLD_STORAGE_TIERS[(cold.tier + 1) as 1 | 2 | 3] : null;
  return {
    tier: cold.tier,
    name: def.name,
    used: getColdStorageUsed(cold),
    capacity: def.capacity,
    shortageBonus: def.shortageBonus,
    nextTier: next,
  };
}

export function coldStorageFreshnessBonus(
  state: FarmState,
  econ: RegionalEconomyState,
  itemId: HarvestItemId
): number {
  const cold = econ.coldStorage;
  if (cold.tier <= 0) return 0;
  const storedQty = Math.max(0, Math.floor(cold.items[itemId] ?? 0));
  if (storedQty <= 0) return 0;
  const isShortage = econ.shortageItems.includes(itemId);
  const storedSeason = cold.storedSeason[itemId];
  const crossSeason = Boolean(storedSeason && storedSeason !== currentSeason(state));
  if (!isShortage && !crossSeason) return 0;
  return COLD_STORAGE_TIERS[cold.tier].shortageBonus;
}

/* ------------------------------------------------------------------ */
/* Town Shipping Quote                                                 */
/* ------------------------------------------------------------------ */

export interface TownSaleQuote {
  townId: RegionalTownId;
  itemId: HarvestItemId;
  qty: number;
  unitPriceCommon: number;
  grossCoins: number;
  transportCost: number;
  netCoins: number;
  effectiveMultiplier: number;
  isPreferred: boolean;
  isShortage: boolean;
  transportDiscountPct: number;
}

export function computeTownSaleQuote(
  state: FarmState,
  econ: RegionalEconomyState,
  profile: SpecializationProfile,
  villagePriceMult: number,
  townId: RegionalTownId,
  itemId: HarvestItemId,
  qty: number
): TownSaleQuote {
  const town = REGIONAL_TOWNS[townId];
  const item = HARVEST_ITEMS[itemId];
  const safeQty = Math.max(1, Math.floor(qty));
  const isPreferred = town.preferredItems.includes(itemId);
  const isShortage = econ.shortageItems.includes(itemId);

  let townMult = town.basePriceMult + (isPreferred ? town.preferredBonus : 0);
  // Pinehold loves winter/autumn goods
  const season = currentSeason(state);
  if (townId === "pinehold" && (season === "autumn" || season === "winter")) {
    townMult += 0.08;
  }
  // Aquaculture perk in Riverport
  if (townId === "riverport" && profile.effectiveWeights.aquaculture >= 0.5 && (item.kind === "fish" || itemId === "smoked_fish")) {
    townMult += 0.1;
  }

  const marketMult = state.market?.multipliers?.[itemId] ?? 1;
  const ribbonMult = 1 + Math.min(0.24, Number(state.countyFair?.ribbonBonuses?.[itemId]) || 0);
  const totalMult = marketMult * ribbonMult * villagePriceMult * townMult;
  const unitCommon = Math.max(1, Math.round(item.basePrice * totalMult));

  // Quote exact warehouse quality tiers if player holds stock, otherwise common estimate
  const avail = Math.max(0, Math.floor(state.inventory?.harvest?.[itemId] ?? 0));
  let grossCoins: number;
  if (avail >= safeQty) {
    const batch = peekWarehouseBreakdown(state, itemId, safeQty, "best");
    grossCoins = batchQualityValue(unitCommon, batch);
  } else {
    grossCoins = unitCommon * safeQty;
  }

  let discount = profile.transportDiscount;
  if (town.transitDiscountKind === "barge" && state.transit?.wharfRestored) {
    discount = clamp(discount + 0.35, 0, 0.72);
  } else if (town.transitDiscountKind === "train" && state.transit?.railRestored) {
    discount = clamp(discount + 0.4, 0, 0.75);
  }

  const rawTransport = town.baseFlatTransport + town.transportPerUnit * safeQty;
  const transportCost = Math.max(0, Math.round(rawTransport * (1 - discount)));
  const netCoins = grossCoins - transportCost;

  return {
    townId,
    itemId,
    qty: safeQty,
    unitPriceCommon: unitCommon,
    grossCoins,
    transportCost,
    netCoins,
    effectiveMultiplier: Number(totalMult.toFixed(2)),
    isPreferred,
    isShortage,
    transportDiscountPct: Math.round(discount * 100),
  };
}

/* ------------------------------------------------------------------ */
/* Recurring Restaurant Contracts & Negotiated Wholesale               */
/* ------------------------------------------------------------------ */

const CONTRACT_TEMPLATES: Array<{
  clientName: string;
  townId: RegionalTownId;
  kind: "restaurant" | "wholesale";
  items: HarvestItemId[];
  cycles: number;
  qtyRange: [number, number];
  priceMult: number;
}> = [
  {
    clientName: "Creekside Chowder House",
    townId: "hearth_village",
    kind: "restaurant",
    items: ["carp", "trout", "smoked_fish", "potato", "carrot"],
    cycles: 3,
    qtyRange: [2, 4],
    priceMult: 1.28,
  },
  {
    clientName: "Hearthstone Bakery Table",
    townId: "hearth_village",
    kind: "restaurant",
    items: ["wheat", "flour", "egg", "strawberry", "honey", "pumpkin"],
    cycles: 3,
    qtyRange: [3, 5],
    priceMult: 1.24,
  },
  {
    clientName: "Riverport Pier Wholesalers",
    townId: "riverport",
    kind: "wholesale",
    items: ["smoked_fish", "trout", "jam", "wool", "duck_egg"],
    cycles: 2,
    qtyRange: [4, 7],
    priceMult: 1.32,
  },
  {
    clientName: "Highcrest Grand Bistro",
    townId: "highcrest",
    kind: "restaurant",
    items: ["cheese", "truffle", "honey", "peach_tree", "koi", "cherry_tree"],
    cycles: 3,
    qtyRange: [2, 3],
    priceMult: 1.38,
  },
  {
    clientName: "Pinehold Alpine Lodge",
    townId: "pinehold",
    kind: "restaurant",
    items: ["cheese", "milk", "goat_milk", "apple_tree", "cabbage", "flour"],
    cycles: 3,
    qtyRange: [3, 5],
    priceMult: 1.3,
  },
  {
    clientName: "Valley Grain & Dairy Exchange",
    townId: "highcrest",
    kind: "wholesale",
    items: ["wheat", "sweet_corn", "milk", "egg", "potato", "cabbage"],
    cycles: 2,
    qtyRange: [5, 8],
    priceMult: 1.26,
  },
];

let contractSeq = 0;

export function ensureContractOffers(
  state: FarmState,
  econ: RegionalEconomyState,
  nowMs: number,
  forceRefresh = false
): void {
  if (forceRefresh) {
    econ.contracts = econ.contracts.filter((c) => c.status === "active");
  }
  const openOffers = econ.contracts.filter((c) => c.status === "offer");
  const targetOffers = 3;
  const activeClients = new Set(econ.contracts.filter((c) => c.status === "active" || c.status === "offer").map((c) => c.clientName));

  let slot = 0;
  while (openOffers.length + slot < targetOffers) {
    contractSeq = (contractSeq + 1) % 1_000_000;
    const pool = CONTRACT_TEMPLATES.filter((t) => !activeClients.has(t.clientName));
    const list = pool.length > 0 ? pool : CONTRACT_TEMPLATES;
    const tpl = list[Math.floor(hash01(state.seed ?? 99, Math.floor(nowMs / 1000), contractSeq, slot, 0xc07a) * list.length)];
    activeClients.add(tpl.clientName);

    // Prefer a shortage or owned item occasionally to make contracts exciting
    const itemIdx = Math.floor(hash01(state.seed ?? 99, Math.floor(nowMs / 1000), contractSeq, 0x19) * tpl.items.length);
    const itemId = tpl.items[itemIdx] ?? "wheat";
    const [minQ, maxQ] = tpl.qtyRange;
    const qtyPerCycle = minQ + Math.floor(hash01(state.seed ?? 99, contractSeq, slot, 0x42) * (maxQ - minQ + 1));
    const base = HARVEST_ITEMS[itemId]?.basePrice ?? 40;
    const shortageLift = econ.shortageItems.includes(itemId) ? 1.15 : 1.0;
    const unitPrice = Math.max(10, Math.round(base * tpl.priceMult * shortageLift));
    const completionBonus = Math.round(unitPrice * qtyPerCycle * 0.45 + 35);

    econ.contracts.push({
      id: `ctr-${Math.floor(nowMs).toString(36)}-${contractSeq.toString(36)}`,
      clientName: tpl.clientName,
      townId: tpl.townId,
      kind: tpl.kind,
      itemId,
      qtyPerCycle,
      unitPrice,
      cyclesTotal: tpl.cycles,
      cyclesCompleted: 0,
      completionBonus,
      reputationReward: 3 + tpl.cycles,
      status: "offer",
      negotiated: false,
      expiresAt: nowMs + 30 * 60_000,
    });
    slot++;
  }
  econ.contractsRefreshedAt = nowMs;
}

export function negotiateContractOffer(
  state: FarmState,
  contract: RestaurantContract,
  stance: NegotiationStance,
  profile: SpecializationProfile,
  avgVillagerTrust: number,
  nowMs: number
): { ok: boolean; accepted: boolean; message: string } {
  if (contract.status !== "offer") {
    return { ok: false, accepted: false, message: "Only open contract offers can be negotiated." };
  }
  if (contract.negotiated) {
    return { ok: false, accepted: false, message: `${contract.clientName} already gave their final offer.` };
  }
  contract.negotiated = true;

  const repFactor = clamp((state.reputation ?? 0) / 80, 0, 0.25);
  const trustFactor = clamp(avgVillagerTrust / 200, 0, 0.2);
  const specBonus = profile.contractBonus;

  if (stance === "fair") {
    const bump = Math.round(contract.unitPrice * 0.08);
    contract.unitPrice += Math.max(2, bump);
    contract.negotiationNote = "Agreed on a warm +8% neighborly rate.";
    return { ok: true, accepted: true, message: `${contract.clientName} agreed to +8% (${contract.unitPrice}c each)!` };
  }

  if (stance === "bulk_volume") {
    const extraQty = Math.max(1, Math.round(contract.qtyPerCycle * 0.35));
    const bump = Math.max(3, Math.round(contract.unitPrice * (0.12 + specBonus * 0.4)));
    contract.qtyPerCycle += extraQty;
    contract.unitPrice += bump;
    contract.completionBonus = Math.round(contract.completionBonus * 1.25);
    contract.negotiationNote = `Expanded wholesale lot (+${extraQty}/cycle) at ${contract.unitPrice}c each.`;
    return {
      ok: true,
      accepted: true,
      message: `${contract.clientName} loves the wholesale volume: ${contract.qtyPerCycle}/cycle at ${contract.unitPrice}c each!`,
    };
  }

  if (stance === "premium_quality") {
    const chance = clamp(0.55 + repFactor + trustFactor + profile.effectiveWeights.organic * 0.15, 0.35, 0.92);
    const roll = hash01(state.seed ?? 7, Math.floor(nowMs / 1000), contract.unitPrice, 0x99);
    if (roll <= chance) {
      const bump = Math.max(4, Math.round(contract.unitPrice * 0.16));
      contract.unitPrice += bump;
      contract.negotiationNote = `Secured +16% artisan quality rate (${contract.unitPrice}c each).`;
      return {
        ok: true,
        accepted: true,
        message: `${contract.clientName} accepted your quality pitch: ${contract.unitPrice}c each!`,
      };
    }
    const counter = Math.max(2, Math.round(contract.unitPrice * 0.06));
    contract.unitPrice += counter;
    contract.negotiationNote = `Met halfway at +6% (${contract.unitPrice}c each).`;
    return {
      ok: true,
      accepted: true,
      message: `${contract.clientName} countered halfway at ${contract.unitPrice}c each.`,
    };
  }

  // firm_push: high reward (+22% price & -1 qty if > 2), moderate walk-away risk
  const chance = clamp(0.4 + repFactor + trustFactor + specBonus * 0.5, 0.25, 0.85);
  const roll = hash01(state.seed ?? 7, Math.floor(nowMs / 1000), contract.qtyPerCycle, 0xf1a);
  if (roll <= chance) {
    const bump = Math.max(5, Math.round(contract.unitPrice * 0.22));
    contract.unitPrice += bump;
    if (contract.qtyPerCycle > 2) contract.qtyPerCycle -= 1;
    contract.negotiationNote = `Firm deal locked: ${contract.unitPrice}c each!`;
    return {
      ok: true,
      accepted: true,
      message: `Tough bargain paid off! ${contract.clientName} raised to ${contract.unitPrice}c each.`,
    };
  }

  // Walked away / cooled offer slightly (-6% rate)
  contract.unitPrice = Math.max(5, Math.round(contract.unitPrice * 0.94));
  contract.negotiationNote = "Pushed too hard — buyer cooled offer by 6%.";
  return {
    ok: true,
    accepted: false,
    message: `${contract.clientName} balked at the hard push and trimmed the offer to ${contract.unitPrice}c each.`,
  };
}
