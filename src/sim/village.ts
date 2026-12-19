import {
  ANIMAL_CATALOG,
  ANIMAL_NAMES,
  CROP_CATALOG,
  HARVEST_ITEM_IDS,
  HARVEST_ITEMS,
  MACHINERY_CATALOG,
} from "../lib/catalog";
import type {
  ActionResult,
  AnimalSex,
  AnimalSpecies,
  AnimalTraitId,
  CropId,
  FarmState,
  HarvestItemId,
  MachineryId,
  PlayerAction,
} from "../lib/types";
import {
  COLD_STORAGE_TIERS,
  computeTownSaleQuote,
  createInitialEconomyState,
  ensureContractOffers,
  getColdStorageSummary,
  getColdStorageUsed,
  negotiateContractOffer,
  pushEconomyNews,
  recordRegionalSurplus,
  REGIONAL_TOWNS,
  regionalItemMultiplier,
  tickRegionalEconomy,
  coldStorageFreshnessBonus,
  type ColdStorageState,
  type CompetingFarmState,
  type EconomyNewsItem,
  type NegotiationStance,
  type RegionalEconomyState,
  type RegionalTownId,
  type RestaurantContract,
  type TownSaleQuote,
} from "./villageEconomy";
import {
  addReputation,
  addWarehouseStock,
  batchQualityValue,
  creditVillageCoins,
  harvestItemName,
  spendVillageCoins,
  takeWarehouseStock,
  villageFail,
} from "./villageHelpers";
import {
  applySpecializationTickPerks,
  createInitialSpecializationState,
  evaluateSpecializationProfile,
  invalidateAffinityCache,
  SPECIALIZATION_CATALOG,
  SPECIALIZATION_ORDER,
  specializationPriceMultiplier,
  type SpecializationId,
  type SpecializationProfile,
  type SpecializationState,
} from "./villageSpecializations";
import { clamp, currentSeason, hash01, pushFarmEvent } from "./weather";

/* ------------------------------------------------------------------ */
/* Re-exports for UI & tests                                           */
/* ------------------------------------------------------------------ */

export {
  COLD_STORAGE_TIERS,
  REGIONAL_TOWNS,
  SPECIALIZATION_CATALOG,
  SPECIALIZATION_ORDER,
  getColdStorageSummary,
  getColdStorageUsed,
};
export type {
  ColdStorageState,
  CompetingFarmState,
  EconomyNewsItem,
  NegotiationStance,
  RegionalEconomyState,
  RegionalTownId,
  RestaurantContract,
  SpecializationId,
  SpecializationProfile,
  SpecializationState,
  TownSaleQuote,
};

/* ------------------------------------------------------------------ */
/* Pillar 1: Growing Village Buildings & Villagers with Memory         */
/* ------------------------------------------------------------------ */

export type VillageBuildingId =
  | "bakery"
  | "dairy"
  | "seafood_restaurant"
  | "houses"
  | "cider_house"
  | "tourists";

export interface VillageBuildingDefinition {
  id: VillageBuildingId;
  name: string;
  tagline: string;
  acceptedItems: HarvestItemId[];
  /** Cumulative weighted deliveries needed for Tier 1, 2, 3 */
  tierThresholds: [number, number, number];
  tierTitles: [string, string, string, string];
  tierPerks: [string, string, string, string];
  accentColor: string;
}

export const VILLAGE_BUILDING_IDS: VillageBuildingId[] = [
  "bakery",
  "dairy",
  "seafood_restaurant",
  "houses",
  "cider_house",
  "tourists",
];

export const VILLAGE_BUILDINGS: Record<VillageBuildingId, VillageBuildingDefinition> = {
  bakery: {
    id: "bakery",
    name: "Hearthstone Bakery",
    tagline: "Stone ovens rise when you regularly supply grain, flour, eggs & honey.",
    acceptedItems: ["wheat", "flour", "egg", "honey", "pumpkin", "strawberry", "sweet_corn"],
    tierThresholds: [8, 22, 48],
    tierTitles: ["Empty Lot", "Brick Oven Stall", "Corner Bakery", "Grand Hearth Patisserie"],
    tierPerks: [
      "Deliver grain, flour or eggs to open the ovens.",
      "+4% bakery goods demand · Hazel starts regular purchases",
      "+8% bakery goods demand · Unlocks Pastry Table contracts",
      "+12% bakery goods demand · Draws morning village tourists",
    ],
    accentColor: "#E6A83A",
  },
  dairy: {
    id: "dairy",
    name: "Cloverleaf Dairy",
    tagline: "Grows from steady milk, goat milk, cheese & fleece deliveries.",
    acceptedItems: ["milk", "goat_milk", "cheese", "wool", "egg"],
    tierThresholds: [6, 18, 40],
    tierTitles: ["Milk Churn Bench", "Coolhouse Dairy", "Village Creamery Hall", "Valley Cheese Guild"],
    tierPerks: [
      "Deliver milk, cheese or wool to establish the dairy.",
      "+4% dairy & wool demand · Maren places regular milk runs",
      "+8% dairy & wool demand · Boosts regional cheese contracts",
      "+12% dairy & wool demand · Draws artisan tasting tourists",
    ],
    accentColor: "#D3A66F",
  },
  seafood_restaurant: {
    id: "seafood_restaurant",
    name: "Creekside Chowder House",
    tagline: "Pond fish, smoked fillets & root vegetables turn a pier shack into a destination.",
    acceptedItems: ["carp", "trout", "koi", "smoked_fish", "potato", "carrot", "duck_egg"],
    tierThresholds: [6, 16, 36],
    tierTitles: ["Riverside Pier", "Fisherman's Shanty", "Creekside Bistro", "Lantern Seafood Hall"],
    tierPerks: [
      "Deliver pond fish or smoked fillets to open the kitchen.",
      "+4% fish & root demand · Chef Odo starts regular fish orders",
      "+8% fish & root demand · Boosts Riverport Harbor payouts",
      "+12% fish & root demand · Famous weekend seafood crowds",
    ],
    accentColor: "#5E9FA3",
  },
  houses: {
    id: "houses",
    name: "Meadow Cottages",
    tagline: "Reliable vegetable baskets and food staples invite new families to settle.",
    acceptedItems: ["turnip", "carrot", "cabbage", "potato", "tomato", "sweet_corn", "egg", "milk", "wheat"],
    tierThresholds: [10, 26, 56],
    tierTitles: ["Two Farmhouses", "Lane of 6 Cottages", "Meadow Green Hamlet", "Thriving Valley Village"],
    tierPerks: [
      "Deliver staple vegetables & eggs to welcome new households.",
      "+15% regular villager purchase volume · 6 settled households",
      "+30% regular villager purchase volume · 14 settled households",
      "+45% regular villager purchase volume · 24 settled households",
    ],
    accentColor: "#4e7350",
  },
  cider_house: {
    id: "cider_house",
    name: "Amber Cider House",
    tagline: "Pressed apples, peaches, cherries, berries & jam ferment into village fame.",
    acceptedItems: ["apple_tree", "peach_tree", "cherry_tree", "strawberry", "blueberry", "honeydew", "jam", "honey"],
    tierThresholds: [6, 18, 42],
    tierTitles: ["Orchard Press Cart", "Timber Cider Shed", "Amber Cider House", "Festival Cellar & Taproom"],
    tierPerks: [
      "Deliver orchard fruit, berries or jam to set up the press.",
      "+4% fruit & jam demand · Fern runs seasonal pressing orders",
      "+8% fruit & jam demand · Autumn & spring cider tourism boost",
      "+12% fruit & jam demand · Regional festival visitors flock in",
    ],
    accentColor: "#B84B3D",
  },
  tourists: {
    id: "tourists",
    name: "Meadowview Inn & Promenade",
    tagline: "Blooms, honey, specialty crafts & a lively village attract paying tourists.",
    acceptedItems: ["lavender", "sunflower", "honey", "truffle", "jam", "cheese", "koi"],
    tierThresholds: [6, 18, 42],
    tierTitles: ["Wayfarer Signpost", "Creekside Tea Porch", "Meadowview Country Inn", "Grand Valley Resort"],
    tierPerks: [
      "Deliver flowers, honey or specialties to welcome travelers.",
      "Periodic tourist parties arrive & pay hospitality coins",
      "Larger tourist waves + specialty goods demand lift",
      "Peak regional tourism + generous seasonal festival income",
    ],
    accentColor: "#8B7BB8",
  },
};

export interface VillageBuildingProgress {
  id: VillageBuildingId;
  tier: 0 | 1 | 2 | 3;
  deliveries: number;
  /** Decaying recent-delivery momentum showing regular supply */
  recentDeliveries: number;
  streakDays: number;
  lastDeliveredDay: number;
  unlockedAt?: number;
}

export type VillagerId = "hazel" | "maren" | "odo" | "bram" | "fern" | "pippa";

export interface VillagerMemoryEntry {
  dayCount: number;
  text: string;
  sentiment: "delighted" | "pleased" | "cool";
}

export interface VillagerCraving {
  itemId: HarvestItemId;
  qty: number;
  bonusMult: number;
  expiresAt: number;
}

export interface VillagerProfileDef {
  id: VillagerId;
  name: string;
  role: string;
  buildingId: VillageBuildingId;
  accentColor: string;
  favoriteItems: HarvestItemId[];
  dislikedItems: HarvestItemId[];
  bio: string;
}

export const VILLAGER_IDS: VillagerId[] = ["hazel", "maren", "odo", "bram", "fern", "pippa"];

export const VILLAGER_CATALOG: Record<VillagerId, VillagerProfileDef> = {
  hazel: {
    id: "hazel",
    name: "Baker Hazel",
    role: "Head Baker",
    buildingId: "bakery",
    accentColor: "#E6A83A",
    favoriteItems: ["flour", "wheat", "egg", "strawberry", "honey"],
    dislikedItems: ["carp", "smoked_fish"],
    bio: "Remembers every sweet loaf you helped her bake at dawn.",
  },
  maren: {
    id: "maren",
    name: "Cheesemaker Maren",
    role: "Dairy Steward",
    buildingId: "dairy",
    accentColor: "#D3A66F",
    favoriteItems: ["milk", "goat_milk", "cheese", "wool"],
    dislikedItems: ["turnip", "carp"],
    bio: "Tracks milk richness season by season for the cellar wheels.",
  },
  odo: {
    id: "odo",
    name: "Chef Odo",
    role: "Chowder House Chef",
    buildingId: "seafood_restaurant",
    accentColor: "#5E9FA3",
    favoriteItems: ["trout", "smoked_fish", "carp", "truffle", "potato"],
    dislikedItems: ["wool", "sunflower"],
    bio: "Fiercely loyal to farms that keep his seafood kettle fresh.",
  },
  bram: {
    id: "bram",
    name: "Carpenter Bram",
    role: "Cottage Builder",
    buildingId: "houses",
    accentColor: "#4e7350",
    favoriteItems: ["potato", "carrot", "cabbage", "tomato", "sweet_corn"],
    dislikedItems: ["lavender"],
    bio: "Raises new cottages along the lane whenever local pantries stay full.",
  },
  fern: {
    id: "fern",
    name: "Cidermaker Fern",
    role: "Orchard Pressmaster",
    buildingId: "cider_house",
    accentColor: "#B84B3D",
    favoriteItems: ["apple_tree", "peach_tree", "cherry_tree", "blueberry", "jam"],
    dislikedItems: ["truffle", "carp"],
    bio: "Notes which harvest gave the sweetest autumn pressing.",
  },
  pippa: {
    id: "pippa",
    name: "Innkeeper Pippa",
    role: "Meadowview Host",
    buildingId: "tourists",
    accentColor: "#8B7BB8",
    favoriteItems: ["honey", "lavender", "sunflower", "koi", "cheese"],
    dislikedItems: ["turnip", "cabbage"],
    bio: "Shares stories of your farm with every traveler staying at the Inn.",
  },
};

export interface VillagerState {
  id: VillagerId;
  trust: number; // 0..100
  memory: VillagerMemoryEntry[];
  craving: VillagerCraving;
  autoBuyEnabled: boolean;
  nextPurchaseAt: number;
  totalPurchases: number;
  totalSpent: number;
  favoritesDelivered: number;
}

export interface ActiveMachineRental {
  id: string;
  machineryId: MachineryId;
  ownerName: string;
  startedAt: number;
  expiresAt: number;
}

/* ------------------------------------------------------------------ */
/* Main VillageState & VillageAction                                   */
/* ------------------------------------------------------------------ */

export interface VillageState {
  version: number;
  buildings: Record<VillageBuildingId, VillageBuildingProgress>;
  villagers: Record<VillagerId, VillagerState>;
  /** 0..100 live tourist attraction score */
  tourismFlow: number;
  touristsVisited: number;
  touristCoinsEarned: number;
  lastTouristWaveAt: number;
  /** Minimum warehouse units kept before villagers auto-buy regular orders */
  villagerPantryReserve: number;
  /** Last in-game day daily perks (conservation grants / streak check) ran */
  lastDailyPerkDay: number;
  /** Regional economy state */
  economy: RegionalEconomyState;
  /** Mixable farm specializations */
  specialization: SpecializationState;
  /** Active async multiplayer rented machines */
  activeRentals: ActiveMachineRental[];
  /** Bounded set of processed coop operation IDs to prevent local double-claim/replay */
  processedCoopOps: string[];
  /** An infrequently used board can still be returning its last receipt. */
  lastBoardReceipts?: Record<string, string>;
}

export type VillageAction =
  | { kind: "deliver_to_building"; buildingId: VillageBuildingId; itemId: HarvestItemId; qty: number }
  | { kind: "fulfill_villager_craving"; villagerId: VillagerId }
  | { kind: "gift_villager"; villagerId: VillagerId; itemId: HarvestItemId }
  | { kind: "toggle_villager_autobuy"; villagerId: VillagerId; enabled: boolean }
  | { kind: "set_villager_reserve"; reserve: number }
  | { kind: "ship_to_town"; townId: RegionalTownId; itemId: HarvestItemId; qty: number; fromColdStorage?: boolean }
  | { kind: "upgrade_cold_storage" }
  | { kind: "store_cold_storage"; itemId: HarvestItemId; qty: number }
  | { kind: "withdraw_cold_storage"; itemId: HarvestItemId; qty: number }
  | { kind: "negotiate_contract"; contractId: string; stance: NegotiationStance }
  | { kind: "accept_contract"; contractId: string }
  | { kind: "deliver_contract"; contractId: string }
  | { kind: "cancel_contract"; contractId: string }
  | { kind: "refresh_contracts" }
  | { kind: "set_specialization"; primary: SpecializationId | null; secondary: SpecializationId | null }
  | {
      kind: "apply_coop_receipt";
      board?: string;
      farmId?: string;
      opId: string;
      label: string;
      coinsDelta?: number;
      harvestBeds?: number;
      reputationDelta?: number;
      harvestDelta?: Array<{ itemId: HarvestItemId; qty: number }>;
      seedDelta?: Array<{ cropId: CropId; qty: number }>;
      grantAnimal?: { species: AnimalSpecies; name?: string; traits?: AnimalTraitId[]; generation?: number };
      grantRental?: { id: string; machineryId: MachineryId; ownerName: string; durationMs: number; expiresAt?: number };
    };

export type FarmStateWithVillage = FarmState & { village?: VillageState };

export function getVillageState(state: FarmState): VillageState | undefined {
  return (state as FarmStateWithVillage).village;
}

export function toVillagePlayerAction(command: VillageAction): PlayerAction {
  return { type: "village", command } as unknown as PlayerAction;
}

/* ------------------------------------------------------------------ */
/* Helpers & Lazy Initialization                                       */
/* ------------------------------------------------------------------ */

const VILLAGER_PURCHASE_PERIOD_MS = 4 * 60_000;
const TOURIST_WAVE_PERIOD_MS = 5 * 60_000;
const MAX_PROCESSED_COOP_OPS = 250;

export function villagerLoyaltyTier(trust: number): string {
  if (trust >= 80) return "Town Champion";
  if (trust >= 50) return "Devoted Patron";
  if (trust >= 22) return "Regular Customer";
  return "Acquaintance";
}

function rollVillagerCraving(state: FarmState, villagerId: VillagerId, nowMs: number, salt = 0): VillagerCraving {
  const def = VILLAGER_CATALOG[villagerId];
  const idx = Math.floor(
    hash01(state.seed ?? 17, Math.floor(nowMs / 1000), villagerId.length * 31 + salt, 0xc4a7) * def.favoriteItems.length
  );
  const itemId = def.favoriteItems[idx] ?? def.favoriteItems[0];
  const artisan = HARVEST_ITEMS[itemId]?.kind === "artisan";
  const qty = artisan ? 1 + Math.floor(hash01(state.seed ?? 17, salt, 0x11) * 2) : 2 + Math.floor(hash01(state.seed ?? 17, salt, 0x12) * 2);
  return {
    itemId,
    qty,
    bonusMult: 1.28,
    expiresAt: nowMs + 22 * 60_000,
  };
}

function addVillagerMemory(v: VillagerState, dayCount: number, text: string, sentiment: VillagerMemoryEntry["sentiment"]): void {
  v.memory.unshift({ dayCount, text, sentiment });
  if (v.memory.length > 6) v.memory.length = 6;
}

export function ensureVillageState(state: FarmState, nowMs = Date.now()): VillageState {
  const holder = state as FarmStateWithVillage;
  if (!holder.village || typeof holder.village !== "object") {
    const buildings = {} as Record<VillageBuildingId, VillageBuildingProgress>;
    for (const id of VILLAGE_BUILDING_IDS) {
      buildings[id] = {
        id,
        tier: 0,
        deliveries: 0,
        recentDeliveries: 0,
        streakDays: 0,
        lastDeliveredDay: 0,
      };
    }

    const villagers = {} as Record<VillagerId, VillagerState>;
    for (let i = 0; i < VILLAGER_IDS.length; i++) {
      const id = VILLAGER_IDS[i];
      villagers[id] = {
        id,
        trust: 10,
        memory: [
          {
            dayCount: state.clock?.dayCount ?? 1,
            text: `Welcomed ${state.ownerName || "your farm"} to Hearth Meadow.`,
            sentiment: "pleased",
          },
        ],
        craving: rollVillagerCraving(state, id, nowMs, i),
        autoBuyEnabled: true,
        nextPurchaseAt: nowMs + VILLAGER_PURCHASE_PERIOD_MS + i * 25_000,
        totalPurchases: 0,
        totalSpent: 0,
        favoritesDelivered: 0,
      };
    }

    holder.village = {
      version: 1,
      buildings,
      villagers,
      tourismFlow: 12,
      touristsVisited: 0,
      touristCoinsEarned: 0,
      lastTouristWaveAt: nowMs,
      villagerPantryReserve: 2,
      lastDailyPerkDay: state.clock?.dayCount ?? 1,
      economy: createInitialEconomyState(state, nowMs),
      specialization: createInitialSpecializationState(nowMs),
      activeRentals: [],
      processedCoopOps: [],
    };
  }

  // Defensive repair for partial/older saves
  const v = holder.village;
  if (!v.buildings) v.buildings = {} as Record<VillageBuildingId, VillageBuildingProgress>;
  for (const id of VILLAGE_BUILDING_IDS) {
    if (!v.buildings[id]) {
      v.buildings[id] = { id, tier: 0, deliveries: 0, recentDeliveries: 0, streakDays: 0, lastDeliveredDay: 0 };
    }
  }
  if (!v.villagers) v.villagers = {} as Record<VillagerId, VillagerState>;
  for (let i = 0; i < VILLAGER_IDS.length; i++) {
    const id = VILLAGER_IDS[i];
    if (!v.villagers[id]) {
      v.villagers[id] = {
        id,
        trust: 10,
        memory: [],
        craving: rollVillagerCraving(state, id, nowMs, i),
        autoBuyEnabled: true,
        nextPurchaseAt: nowMs + VILLAGER_PURCHASE_PERIOD_MS,
        totalPurchases: 0,
        totalSpent: 0,
        favoritesDelivered: 0,
      };
    }
  }
  if (!v.economy) v.economy = createInitialEconomyState(state, nowMs);
  if (!v.specialization) v.specialization = createInitialSpecializationState(nowMs);
  if (!Array.isArray(v.activeRentals)) v.activeRentals = [];
  if (!Array.isArray(v.processedCoopOps)) v.processedCoopOps = [];
  if (typeof v.villagerPantryReserve !== "number" || !Number.isFinite(v.villagerPantryReserve)) {
    v.villagerPantryReserve = 2;
  }

  return v;
}

function updateBuildingTier(
  state: FarmState,
  b: VillageBuildingProgress,
  nowMs: number
): boolean {
  const def = VILLAGE_BUILDINGS[b.id];
  const prevTier = b.tier;
  const effectiveScore = b.deliveries + Math.floor(b.streakDays * 1.5);
  let nextTier: 0 | 1 | 2 | 3 = 0;
  if (effectiveScore >= def.tierThresholds[2]) nextTier = 3;
  else if (effectiveScore >= def.tierThresholds[1]) nextTier = 2;
  else if (effectiveScore >= def.tierThresholds[0]) nextTier = 1;

  if (nextTier > prevTier) {
    b.tier = nextTier;
    if (!b.unlockedAt) b.unlockedAt = nowMs;
    pushFarmEvent(
      state,
      `${def.name} grew to ${def.tierTitles[nextTier]} (Tier ${nextTier})!`,
      "success",
      nowMs,
      `village-grow-${b.id}`
    );
    // Sync village growth into townTier when multiple buildings thrive
    const v = getVillageState(state);
    if (v) {
      const totalTiers = VILLAGE_BUILDING_IDS.reduce((sum, id) => sum + v.buildings[id].tier, 0);
      const derivedTown = (totalTiers >= 10 ? 3 : totalTiers >= 5 ? 2 : totalTiers >= 2 ? 1 : 0) as 0 | 1 | 2 | 3;
      state.townTier = Math.max(state.townTier ?? 0, derivedTown) as 0 | 1 | 2 | 3;
    }
    return true;
  }
  return false;
}

function creditBuildingDelivery(
  state: FarmState,
  v: VillageState,
  buildingId: VillageBuildingId,
  units: number,
  nowMs: number
): boolean {
  const b = v.buildings[buildingId];
  const day = state.clock?.dayCount ?? 1;
  b.deliveries += units;
  b.recentDeliveries = clamp(b.recentDeliveries + units, 0, 120);
  if (day > b.lastDeliveredDay) {
    b.streakDays = day - b.lastDeliveredDay <= 2 ? b.streakDays + 1 : 1;
    b.lastDeliveredDay = day;
  }
  return updateBuildingTier(state, b, nowMs);
}

function computeTourismFlow(state: FarmState, v: VillageState, profile: SpecializationProfile): number {
  const innTier = v.buildings.tourists.tier;
  const otherTiers =
    v.buildings.bakery.tier +
    v.buildings.dairy.tier +
    v.buildings.seafood_restaurant.tier +
    v.buildings.cider_house.tier +
    v.buildings.houses.tier;
  const seasonBonus = currentSeason(state) === "winter" ? -6 : currentSeason(state) === "autumn" ? 8 : 4;
  const raw = (10 + innTier * 18 + otherTiers * 4.5 + (state.countyFair?.ribbons?.length ?? 0) * 4 + seasonBonus) * profile.tourismBoost;
  return clamp(Math.round(raw), 5, 100);
}

function averageVillagerTrust(v: VillageState): number {
  let sum = 0;
  for (const id of VILLAGER_IDS) sum += v.villagers[id]?.trust ?? 0;
  return sum / VILLAGER_IDS.length;
}

/* ------------------------------------------------------------------ */
/* Required Export: villagePriceMultiplier                             */
/* ------------------------------------------------------------------ */

/**
 * Multiplier applied on top of effectivePriceMultiplier (baseline 1.0).
 * Combines regional supply/demand saturation, seasonal shortages,
 * grown village building demand, mixable farm specializations,
 * and active cooperative machine rentals.
 */
export function villagePriceMultiplier(state: FarmState, id: HarvestItemId): number {
  const v = getVillageState(state);
  if (!v) return 1;

  // 1. Regional supply saturation & seasonal shortage
  let mult = regionalItemMultiplier(v.economy, id);

  // 2. Village building demand boost (grown bakery, dairy, seafood, cider, inn)
  let buildingLift = 0;
  for (const bId of VILLAGE_BUILDING_IDS) {
    const b = v.buildings[bId];
    if (!b || b.tier <= 0) continue;
    if (VILLAGE_BUILDINGS[bId].acceptedItems.includes(id)) {
      buildingLift = Math.max(buildingLift, b.tier * 0.04);
    }
  }
  mult *= 1 + buildingLift;

  // 3. Mixable farm specialization value bonus
  const profile = evaluateSpecializationProfile(state, v.specialization);
  mult *= specializationPriceMultiplier(profile, id);

  // 4. Cold-storage freshness bonus during shortages/off-season
  mult *= 1 + coldStorageFreshnessBonus(state, v.economy, id);

  return clamp(Number(mult.toFixed(4)), 0.65, 1.85);
}

/* ------------------------------------------------------------------ */
/* Required Export: tickVillage                                        */
/* ------------------------------------------------------------------ */

export function tickVillage(state: FarmState, dtSeconds: number, nowMs: number): void {
  const v = ensureVillageState(state, nowMs);
  const dt = clamp(dtSeconds, 0, 120);

  // 1. Evaluate specializations & apply live farm perks
  const profile = evaluateSpecializationProfile(state, v.specialization);
  applySpecializationTickPerks(state, profile, dt);

  // 2. Tick regional economy (saturation recovery, shortages, competing farms, contracts)
  tickRegionalEconomy(state, v.economy, dt, nowMs);

  // 3. Expire finished cooperative machine rentals
  if (v.activeRentals.length > 0) {
    v.activeRentals = v.activeRentals.filter((r) => r.expiresAt > nowMs);
  }

  // 4. Decay building recent delivery momentum gently
  const momentumDecay = Math.exp(-dt / 1800);
  for (const id of VILLAGE_BUILDING_IDS) {
    const b = v.buildings[id];
    if (b.recentDeliveries > 0) {
      b.recentDeliveries = b.recentDeliveries * momentumDecay;
      if (b.recentDeliveries < 0.05) b.recentDeliveries = 0;
    }
  }

  // 5. Villager cravings & regular autonomous purchases
  const day = state.clock?.dayCount ?? 1;
  const cottageBoost = 1 + v.buildings.houses.tier * 0.15;
  for (let i = 0; i < VILLAGER_IDS.length; i++) {
    const id = VILLAGER_IDS[i];
    const villager = v.villagers[id];
    const def = VILLAGER_CATALOG[id];
    if (!villager.craving || villager.craving.expiresAt <= nowMs) {
      villager.craving = rollVillagerCraving(state, id, nowMs, i + day);
    }

    if (villager.autoBuyEnabled && nowMs >= villager.nextPurchaseAt) {
      const buildingTier = v.buildings[def.buildingId].tier;
      // Villagers start regular porch purchases once trust >= 14 or their building is Tier 1+
      if (villager.trust >= 14 || buildingTier >= 1) {
        const reserve = (id: HarvestItemId) => Math.max(v.villagerPantryReserve, state.living?.crew?.reserve?.[id] ?? 0);
        const candidate = def.favoriteItems.find(
          (itemId) => Math.floor(state.inventory?.harvest?.[itemId] ?? 0) > reserve(itemId)
        );
        if (candidate) {
          const avail = Math.floor(state.inventory.harvest[candidate] ?? 0) - reserve(candidate);
          const desired = Math.min(avail, Math.max(1, Math.round((1 + (buildingTier >= 2 ? 1 : 0)) * (cottageBoost >= 1.3 ? 1.5 : 1))));
          const taken = takeWarehouseStock(state, candidate, desired, "best");
          if (taken) {
            const base = HARVEST_ITEMS[candidate]?.basePrice ?? 30;
            const trustMult = 1.06 + (villager.trust / 100) * 0.18;
            const unit = Math.max(1, Math.round(base * villagePriceMultiplier(state, candidate) * trustMult));
            const payout = batchQualityValue(unit, taken);
            creditVillageCoins(state, payout, "stand");
            villager.totalPurchases += taken.total;
            villager.totalSpent += payout;
            villager.trust = clamp(villager.trust + Math.round(2 * profile.trustGainMultiplier), 0, 100);
            addVillagerMemory(
              villager,
              day,
              `Bought ${taken.total} ${harvestItemName(candidate)} on regular round (${payout}c).`,
              "pleased"
            );
            creditBuildingDelivery(state, v, def.buildingId, Math.max(1, Math.round(taken.total * 0.6)), nowMs);
            pushFarmEvent(
              state,
              `${def.name} picked up ${taken.total} ${harvestItemName(candidate)} (+${payout}c).`,
              "info",
              nowMs,
              `villager-buy-${id}`
            );
          }
        }
      }
      villager.nextPurchaseAt = nowMs + Math.round(VILLAGER_PURCHASE_PERIOD_MS / cottageBoost);
    }
  }

  // 6. Tourism waves
  v.tourismFlow = computeTourismFlow(state, v, profile);
  if (nowMs - v.lastTouristWaveAt >= TOURIST_WAVE_PERIOD_MS) {
    v.lastTouristWaveAt = nowMs;
    const innTier = v.buildings.tourists.tier;
    if (innTier >= 1 || profile.effectiveWeights.agritourism >= 0.5 || v.tourismFlow >= 28) {
      const visitors = Math.max(1, Math.round((v.tourismFlow / 18) * (1 + innTier * 0.35)));
      const coinPerVisitor = Math.round(7 + innTier * 4 + profile.effectiveWeights.agritourism * 8);
      const totalCoins = visitors * coinPerVisitor;
      v.touristsVisited += visitors;
      v.touristCoinsEarned += totalCoins;
      v.specialization.agritourismIncomeEarned += totalCoins;
      creditVillageCoins(state, totalCoins, "stand");
      pushFarmEvent(
        state,
        `${visitors} village tourists strolled by (${v.specialization.identityTitle}) — +${totalCoins}c!`,
        "success",
        nowMs,
        "tourists"
      );
    }
  }

  // 7. Daily specialization grants (Wildlife Sanctuary conservation grant & Industrial logistics dividend)
  if (day > v.lastDailyPerkDay) {
    const daysElapsed = Math.min(4, day - v.lastDailyPerkDay);
    v.lastDailyPerkDay = day;
    if (profile.effectiveWeights.wildlife_sanctuary >= 0.45) {
      const grant = Math.round((32 + profile.affinities.wildlife_sanctuary * 0.6) * profile.effectiveWeights.wildlife_sanctuary) * daysElapsed;
      v.specialization.conservationGrantsEarned += grant;
      creditVillageCoins(state, grant, "orders");
      addReputation(state, daysElapsed);
      pushFarmEvent(
        state,
        `Wildlife Sanctuary conservation grant awarded: +${grant}c & +${daysElapsed}★!`,
        "success",
        nowMs,
        "sanctuary-grant"
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* Required Export: afterVillageAction                                 */
/* ------------------------------------------------------------------ */

/**
 * Reacts to successful core PlayerActions so normal farming, sales, and orders
 * seamlessly feed village growth, regional supply/demand, and villager memory.
 */
export function afterVillageAction(state: FarmState, action: PlayerAction, nowMs: number): void {
  if (!action || typeof action !== "object") return;
  const v = ensureVillageState(state, nowMs);
  const day = state.clock?.dayCount ?? 1;

  if (action.type === "sell_harvest") {
    const qty = Math.max(1, Math.floor(action.quantity || 1));
    recordRegionalSurplus(v.economy, action.itemId, qty);
    // Regular sales gently nourish matching village buildings
    for (const bId of VILLAGE_BUILDING_IDS) {
      if (VILLAGE_BUILDINGS[bId].acceptedItems.includes(action.itemId)) {
        creditBuildingDelivery(state, v, bId, Math.max(1, Math.floor(qty * 0.45)), nowMs);
        break;
      }
    }
    return;
  }

  if (action.type === "sell_all_harvest") {
    // Gentle broad surplus nudge when dumping the warehouse
    for (const id of HARVEST_ITEM_IDS) {
      const recent = Number(state.market?.recentSales?.[id]) || 0;
      if (recent >= 4) {
        recordRegionalSurplus(v.economy, id, Math.min(6, Math.round(recent * 0.3)));
      }
    }
    return;
  }

  if (action.type === "complete_village_order") {
    // Completing a village order lifts village houses & matching villager trust!
    creditBuildingDelivery(state, v, "houses", 2, nowMs);
    const villagerId = VILLAGER_IDS[day % VILLAGER_IDS.length];
    const villager = v.villagers[villagerId];
    if (villager) {
      villager.trust = clamp(villager.trust + 4, 0, 100);
      addVillagerMemory(villager, day, "Appreciated your timely village basket delivery.", "pleased");
    }
    return;
  }

  if (action.type === "fulfill_transit_order") {
    creditBuildingDelivery(state, v, "tourists", 2, nowMs);
    v.economy.townShipmentsCompleted += 1;
    return;
  }

  if (action.type === "hold_fair_now") {
    creditBuildingDelivery(state, v, "tourists", 3, nowMs);
    v.tourismFlow = clamp(v.tourismFlow + 8, 5, 100);
  }
}

/* ------------------------------------------------------------------ */
/* Required Export: applyVillage                                       */
/* ------------------------------------------------------------------ */

export function applyVillage(state: FarmState, action: VillageAction, nowMs: number): ActionResult {
  const v = ensureVillageState(state, nowMs);
  const profile = evaluateSpecializationProfile(state, v.specialization);
  const day = state.clock?.dayCount ?? 1;

  switch (action.kind) {
    /* -------------------- Pillar 1: Village & Villagers -------------------- */
    case "deliver_to_building": {
      const def = VILLAGE_BUILDINGS[action.buildingId];
      if (!def) return villageFail("Unknown village building.");
      if (!def.acceptedItems.includes(action.itemId)) {
        return villageFail(`${def.name} doesn't use ${harvestItemName(action.itemId)}.`);
      }
      const qty = Math.floor(action.qty);
      if (!(qty > 0)) return villageFail("Choose at least 1 unit to deliver.");
      const taken = takeWarehouseStock(state, action.itemId, qty, "common");
      if (!taken) {
        return villageFail(`Not enough ${harvestItemName(action.itemId)} in the Warehouse.`);
      }

      const base = HARVEST_ITEMS[action.itemId]?.basePrice ?? 30;
      const buildingBonus = 1.1 + v.buildings[action.buildingId].tier * 0.05;
      const unit = Math.max(1, Math.round(base * villagePriceMultiplier(state, action.itemId) * buildingBonus));
      const payout = batchQualityValue(unit, taken);
      creditVillageCoins(state, payout, "orders");
      const repGain = Math.max(1, Math.floor(qty / 2));
      addReputation(state, repGain);

      const grew = creditBuildingDelivery(state, v, action.buildingId, taken.total, nowMs);
      // Associated villager remembers the regular delivery
      const stewardId = VILLAGER_IDS.find((id) => VILLAGER_CATALOG[id].buildingId === action.buildingId);
      if (stewardId) {
        const steward = v.villagers[stewardId];
        const isFav = VILLAGER_CATALOG[stewardId].favoriteItems.includes(action.itemId);
        const trustBump = Math.round((isFav ? 6 : 3) * profile.trustGainMultiplier);
        steward.trust = clamp(steward.trust + trustBump, 0, 100);
        if (isFav) steward.favoritesDelivered += taken.total;
        addVillagerMemory(
          steward,
          day,
          `Delivered ${taken.total} ${harvestItemName(action.itemId)} to ${def.name}.`,
          isFav ? "delighted" : "pleased"
        );
      }

      v.tourismFlow = computeTourismFlow(state, v, profile);
      const tierLabel = def.tierTitles[v.buildings[action.buildingId].tier];
      return {
        ok: true,
        message: grew
          ? `Delivered ${taken.total} ${harvestItemName(action.itemId)} (+${payout}c)! ${def.name} grew to ${tierLabel}!`
          : `Delivered ${taken.total} ${harvestItemName(action.itemId)} to ${def.name} (+${payout}c, +${repGain}★).`,
        sound: grew ? "expand" : "coin",
        coinsDelta: payout,
      };
    }

    case "fulfill_villager_craving": {
      const villager = v.villagers[action.villagerId];
      const def = VILLAGER_CATALOG[action.villagerId];
      if (!villager || !def) return villageFail("That villager isn't in town.");
      const craving = villager.craving;
      if (!craving || craving.expiresAt <= nowMs) {
        villager.craving = rollVillagerCraving(state, action.villagerId, nowMs, day);
        return villageFail(`${def.name} just changed their mind — check their fresh craving!`);
      }
      const taken = takeWarehouseStock(state, craving.itemId, craving.qty, "best");
      if (!taken) {
        return villageFail(`${def.name} wants ${craving.qty} ${harvestItemName(craving.itemId)}.`);
      }

      const base = HARVEST_ITEMS[craving.itemId]?.basePrice ?? 35;
      const trustMult = 1 + (villager.trust / 100) * 0.2;
      const unit = Math.max(1, Math.round(base * villagePriceMultiplier(state, craving.itemId) * craving.bonusMult * trustMult));
      const payout = batchQualityValue(unit, taken);
      creditVillageCoins(state, payout, "orders");
      addReputation(state, 2);

      const trustGain = Math.round((8 + (taken.heirloom > 0 ? 4 : taken.fine > 0 ? 2 : 0)) * profile.trustGainMultiplier);
      villager.trust = clamp(villager.trust + trustGain, 0, 100);
      villager.totalPurchases += taken.total;
      villager.totalSpent += payout;
      villager.favoritesDelivered += taken.total;
      addVillagerMemory(
        villager,
        day,
        `Brought ${taken.total} ${harvestItemName(craving.itemId)}${taken.heirloom > 0 ? " (Heirloom!)" : ""} right when craved.`,
        "delighted"
      );
      creditBuildingDelivery(state, v, def.buildingId, taken.total, nowMs);
      villager.craving = rollVillagerCraving(state, action.villagerId, nowMs, villager.totalPurchases + 1);

      return {
        ok: true,
        message: `${def.name} beamed at your ${harvestItemName(craving.itemId)}! +${payout}c & +${trustGain} trust.`,
        sound: "coin",
        coinsDelta: payout,
      };
    }

    case "gift_villager": {
      const villager = v.villagers[action.villagerId];
      const def = VILLAGER_CATALOG[action.villagerId];
      if (!villager || !def) return villageFail("Unknown villager.");
      const taken = takeWarehouseStock(state, action.itemId, 1, "common");
      if (!taken) return villageFail(`You don't have any ${harvestItemName(action.itemId)} to gift.`);

      const isFav = def.favoriteItems.includes(action.itemId);
      const isDisliked = def.dislikedItems.includes(action.itemId);
      if (isDisliked) {
        villager.trust = clamp(villager.trust - 3, 0, 100);
        addVillagerMemory(villager, day, `Politely set aside your ${harvestItemName(action.itemId)} — not their taste.`, "cool");
        return {
          ok: true,
          message: `${def.name} thanked you politely, though they aren't fond of ${harvestItemName(action.itemId)}.`,
          sound: "plant",
        };
      }
      const gain = Math.round((isFav ? 10 : 4) * profile.trustGainMultiplier);
      villager.trust = clamp(villager.trust + gain, 0, 100);
      if (isFav) villager.favoritesDelivered += 1;
      addVillagerMemory(
        villager,
        day,
        isFav ? `Treasured your gift of ${harvestItemName(action.itemId)}!` : `Enjoyed your thoughtful gift of ${harvestItemName(action.itemId)}.`,
        isFav ? "delighted" : "pleased"
      );
      addReputation(state, isFav ? 2 : 1);
      return {
        ok: true,
        message: isFav
          ? `${def.name} LOVED the ${harvestItemName(action.itemId)}! (+${gain} trust)`
          : `${def.name} appreciated the ${harvestItemName(action.itemId)}. (+${gain} trust)`,
        sound: "event",
      };
    }

    case "toggle_villager_autobuy": {
      const villager = v.villagers[action.villagerId];
      const def = VILLAGER_CATALOG[action.villagerId];
      if (!villager || !def) return villageFail("Unknown villager.");
      villager.autoBuyEnabled = Boolean(action.enabled);
      return {
        ok: true,
        message: villager.autoBuyEnabled
          ? `${def.name} will resume regular porch purchases.`
          : `Paused regular porch purchases for ${def.name}.`,
        sound: "plant",
      };
    }

    case "set_villager_reserve": {
      v.villagerPantryReserve = clamp(Math.floor(action.reserve), 0, 50);
      return {
        ok: true,
        message: `Villager pantry reserve set to ${v.villagerPantryReserve} units.`,
        sound: "plant",
      };
    }

    /* -------------------- Pillar 2: Regional Economy -------------------- */
    case "ship_to_town": {
      const town = REGIONAL_TOWNS[action.townId];
      if (!town) return villageFail("Unknown regional town.");
      const qty = Math.floor(action.qty);
      if (!(qty > 0)) return villageFail("Choose at least 1 unit to ship.");

      const cold = v.economy.coldStorage;
      const fromCold = Boolean(action.fromColdStorage);
      let taken: { common: number; fine: number; heirloom: number; total: number } | null = null;
      let coldBonus = 0;

      if (fromCold) {
        const stored = Math.max(0, Math.floor(cold.items[action.itemId] ?? 0));
        if (stored < qty) return villageFail(`Only ${stored} ${harvestItemName(action.itemId)} in Cold Storage.`);
        coldBonus = coldStorageFreshnessBonus(state, v.economy, action.itemId);
        // Pull best quality from Cold Storage
        const q = cold.quality[action.itemId] ?? { fine: 0, heirloom: 0 };
        const heirloom = Math.min(q.heirloom, qty);
        const fine = Math.min(q.fine, qty - heirloom);
        const common = qty - heirloom - fine;
        taken = { common, fine, heirloom, total: qty };
        // Compute quote BEFORE committing
        const baseMult = villagePriceMultiplier(state, action.itemId);
        const quote = computeTownSaleQuote(state, v.economy, profile, baseMult, action.townId, action.itemId, qty);
        const gross = Math.round(batchQualityValue(quote.unitPriceCommon, taken) * (1 + coldBonus));
        const net = gross - quote.transportCost;
        if (net <= 0) {
          return villageFail(`Transport (${quote.transportCost}c) exceeds shipment value (${gross}c). Ship a larger or higher-value load!`);
        }
        // Commit deduction from cold storage
        const left = stored - qty;
        if (left <= 0) {
          delete cold.items[action.itemId];
          delete cold.quality[action.itemId];
          delete cold.storedSeason[action.itemId];
        } else {
          cold.items[action.itemId] = left;
          cold.quality[action.itemId] = { fine: q.fine - fine, heirloom: q.heirloom - heirloom };
        }
        creditVillageCoins(state, net, "market");
        recordRegionalSurplus(v.economy, action.itemId, qty);
        v.economy.townShipmentsCompleted += 1;
        return {
          ok: true,
          message: `Shipped ${qty} chilled ${harvestItemName(action.itemId)} to ${town.name}: +${net}c net (freight ${quote.transportCost}c).`,
          sound: "coin",
          coinsDelta: net,
        };
      }

      const mult = villagePriceMultiplier(state, action.itemId);
      const quote = computeTownSaleQuote(state, v.economy, profile, mult, action.townId, action.itemId, qty);
      if ((state.inventory.harvest[action.itemId] ?? 0) < qty) {
        return villageFail(`Not enough ${harvestItemName(action.itemId)} in the Warehouse.`);
      }
      if (quote.netCoins <= 0) {
        return villageFail(`Freight (${quote.transportCost}c) outweighs gross (${quote.grossCoins}c). Try a bigger or closer shipment!`);
      }
      taken = takeWarehouseStock(state, action.itemId, qty, "best");
      if (!taken) return villageFail(`Not enough ${harvestItemName(action.itemId)} in the Warehouse.`);
      const actualGross = batchQualityValue(quote.unitPriceCommon, taken);
      const net = Math.max(1, actualGross - quote.transportCost);
      creditVillageCoins(state, net, "market");
      recordRegionalSurplus(v.economy, action.itemId, qty);
      v.economy.townShipmentsCompleted += 1;
      if (action.townId === "hearth_village") {
        const matchB = VILLAGE_BUILDING_IDS.find((bId) => VILLAGE_BUILDINGS[bId].acceptedItems.includes(action.itemId));
        if (matchB) creditBuildingDelivery(state, v, matchB, Math.max(1, Math.floor(qty * 0.5)), nowMs);
      }
      return {
        ok: true,
        message: `Shipped ${qty} ${harvestItemName(action.itemId)} to ${town.name}: +${net}c net (freight ${quote.transportCost}c).`,
        sound: "coin",
        coinsDelta: net,
      };
    }

    case "upgrade_cold_storage": {
      const cold = v.economy.coldStorage;
      if (cold.tier >= 3) return villageFail("Cold Storage is already at maximum tier.");
      const nextTier = (cold.tier + 1) as 1 | 2 | 3;
      const def = COLD_STORAGE_TIERS[nextTier];
      if (!spendVillageCoins(state, def.upgradeCost)) {
        return villageFail(`Need ${def.upgradeCost} coins to build the ${def.name}.`);
      }
      cold.tier = nextTier;
      pushFarmEvent(state, `Upgraded Cold Storage to ${def.name} (capacity ${def.capacity})!`, "success", nowMs, "cold-storage");
      return {
        ok: true,
        message: `Built ${def.name}! Capacity is now ${def.capacity} goods.`,
        sound: "expand",
        coinsDelta: -def.upgradeCost,
      };
    }

    case "store_cold_storage": {
      const cold = v.economy.coldStorage;
      const cap = COLD_STORAGE_TIERS[cold.tier].capacity;
      if (cap <= 0) return villageFail("Build a Stone Root Cellar first to use Cold Storage.");
      const qty = Math.floor(action.qty);
      if (!(qty > 0)) return villageFail("Choose at least 1 unit to chill.");
      const used = getColdStorageUsed(cold);
      if (used + qty > cap) {
        return villageFail(`Cold Storage has room for ${Math.max(0, cap - used)} more goods.`);
      }
      const taken = takeWarehouseStock(state, action.itemId, qty, "best");
      if (!taken) return villageFail(`Not enough ${harvestItemName(action.itemId)} in the Warehouse.`);

      cold.items[action.itemId] = (cold.items[action.itemId] ?? 0) + taken.total;
      const existingQ = cold.quality[action.itemId] ?? { fine: 0, heirloom: 0 };
      cold.quality[action.itemId] = {
        fine: existingQ.fine + taken.fine,
        heirloom: existingQ.heirloom + taken.heirloom,
      };
      cold.storedSeason[action.itemId] = currentSeason(state);

      return {
        ok: true,
        message: `Stored ${taken.total} ${harvestItemName(action.itemId)} in Cold Storage (${used + taken.total}/${cap}).`,
        sound: "plant",
      };
    }

    case "withdraw_cold_storage": {
      const cold = v.economy.coldStorage;
      const qty = Math.floor(action.qty);
      if (!(qty > 0)) return villageFail("Choose at least 1 unit to withdraw.");
      const stored = Math.max(0, Math.floor(cold.items[action.itemId] ?? 0));
      if (stored < qty) return villageFail(`Only ${stored} ${harvestItemName(action.itemId)} in Cold Storage.`);

      const q = cold.quality[action.itemId] ?? { fine: 0, heirloom: 0 };
      const heirloom = Math.min(q.heirloom, qty);
      const fine = Math.min(q.fine, qty - heirloom);
      const left = stored - qty;
      if (left <= 0) {
        delete cold.items[action.itemId];
        delete cold.quality[action.itemId];
        delete cold.storedSeason[action.itemId];
      } else {
        cold.items[action.itemId] = left;
        cold.quality[action.itemId] = { fine: q.fine - fine, heirloom: q.heirloom - heirloom };
      }
      addWarehouseStock(state, action.itemId, qty, { fine, heirloom });
      return {
        ok: true,
        message: `Withdrew ${qty} ${harvestItemName(action.itemId)} to the Warehouse.`,
        sound: "plant",
      };
    }

    case "negotiate_contract": {
      const ctr = v.economy.contracts.find((c) => c.id === action.contractId);
      if (!ctr) return villageFail("That contract offer is no longer on the board.");
      const res = negotiateContractOffer(state, ctr, action.stance, profile, averageVillagerTrust(v), nowMs);
      if (!res.ok) return villageFail(res.message);
      return { ok: true, message: res.message, sound: res.accepted ? "event" : "plant" };
    }

    case "accept_contract": {
      const ctr = v.economy.contracts.find((c) => c.id === action.contractId);
      if (!ctr || ctr.status !== "offer") return villageFail("That contract offer isn't available.");
      const activeCount = v.economy.contracts.filter((c) => c.status === "active").length;
      if (activeCount >= 3) return villageFail("You already have 3 active contracts — complete or cancel one first.");
      ctr.status = "active";
      ctr.acceptedAt = nowMs;
      ctr.nextDueAt = nowMs + 10 * 60_000;
      ensureContractOffers(state, v.economy, nowMs);
      pushEconomyNews(
        v.economy,
        day,
        `Signed ${ctr.cyclesTotal}-cycle contract with ${ctr.clientName} for ${harvestItemName(ctr.itemId)}.`,
        "contract",
        `sign-${ctr.id}`
      );
      return {
        ok: true,
        message: `Signed recurring contract with ${ctr.clientName} (${ctr.qtyPerCycle} ${harvestItemName(ctr.itemId)} × ${ctr.cyclesTotal} cycles).`,
        sound: "expand",
      };
    }

    case "deliver_contract": {
      const ctr = v.economy.contracts.find((c) => c.id === action.contractId && c.status === "active");
      if (!ctr) return villageFail("That contract isn't active.");
      const taken = takeWarehouseStock(state, ctr.itemId, ctr.qtyPerCycle, "common");
      if (!taken) {
        return villageFail(`Need ${ctr.qtyPerCycle} ${harvestItemName(ctr.itemId)} in Warehouse for ${ctr.clientName}.`);
      }

      const specLift = 1 + profile.contractBonus;
      const cyclePay = Math.round(batchQualityValue(Math.round(ctr.unitPrice * specLift), taken));
      ctr.cyclesCompleted += 1;
      ctr.nextDueAt = nowMs + 10 * 60_000;

      let totalPay = cyclePay;
      const done = ctr.cyclesCompleted >= ctr.cyclesTotal;
      if (done) {
        ctr.status = "completed";
        totalPay += ctr.completionBonus;
        addReputation(state, ctr.reputationReward);
        v.economy.contractsCompleted += 1;
        // Completing a restaurant contract grows local seafood/bakery/dairy building too!
        const bId: VillageBuildingId =
          ctr.clientName.includes("Chowder")
            ? "seafood_restaurant"
            : ctr.clientName.includes("Bakery")
              ? "bakery"
              : ctr.clientName.includes("Dairy") || ctr.clientName.includes("Lodge")
                ? "dairy"
                : "tourists";
        creditBuildingDelivery(state, v, bId, Math.max(2, ctr.qtyPerCycle), nowMs);
      }

      creditVillageCoins(state, totalPay, "orders");
      recordRegionalSurplus(v.economy, ctr.itemId, Math.max(1, Math.floor(taken.total * 0.5)));

      if (done) {
        v.economy.contracts = v.economy.contracts.filter((c) => c.status === "active" || c.status === "offer");
        ensureContractOffers(state, v.economy, nowMs);
      }

      return {
        ok: true,
        message: done
          ? `Completed ${ctr.clientName} contract! +${totalPay}c (incl. ${ctr.completionBonus}c bonus) & +${ctr.reputationReward}★!`
          : `Delivered cycle ${ctr.cyclesCompleted}/${ctr.cyclesTotal} to ${ctr.clientName}: +${totalPay}c!`,
        sound: "coin",
        coinsDelta: totalPay,
      };
    }

    case "cancel_contract": {
      const idx = v.economy.contracts.findIndex((c) => c.id === action.contractId && c.status === "active");
      if (idx < 0) return villageFail("No active contract matches that id.");
      const [removed] = v.economy.contracts.splice(idx, 1);
      ensureContractOffers(state, v.economy, nowMs);
      return { ok: true, message: `Ended contract with ${removed.clientName}.`, sound: "plant" };
    }

    case "refresh_contracts": {
      ensureContractOffers(state, v.economy, nowMs, true);
      return { ok: true, message: "Refreshed regional restaurant & wholesale offers.", sound: "plant" };
    }

    /* -------------------- Pillar 3: Mixable Specializations -------------------- */
    case "set_specialization": {
      if (action.primary && !SPECIALIZATION_CATALOG[action.primary]) {
        return villageFail("Unknown primary specialization.");
      }
      if (action.secondary && !SPECIALIZATION_CATALOG[action.secondary]) {
        return villageFail("Unknown secondary specialization.");
      }
      const primary = action.primary;
      const secondary = action.secondary && action.secondary !== primary ? action.secondary : null;
      v.specialization.primary = primary;
      v.specialization.secondary = secondary;
      v.specialization.changedAt = nowMs;
      invalidateAffinityCache(state);
      const nextProfile = evaluateSpecializationProfile(state, v.specialization, true);
      v.tourismFlow = computeTourismFlow(state, v, nextProfile);
      pushFarmEvent(state, `Farm identity set: ${nextProfile.identityTitle}!`, "success", nowMs, "spec");
      return {
        ok: true,
        message: `Farm identity updated to ${nextProfile.identityTitle}!`,
        sound: "expand",
      };
    }

    /* -------------------- Pillar 4: Async Coop Receipt Sync -------------------- */
    case "apply_coop_receipt": {
      if (action.farmId && action.farmId !== state.id) return villageFail("Reopen the co-op on your home farm.");
      const opId = (action.opId ?? "").trim();
      if (!opId) return villageFail("Missing coop operation id.");
      if (v.processedCoopOps.includes(opId)) {
        return { ok: true, message: `Already applied: ${action.label}.`, sound: "plant" };
      }

      // Pre-validate negative deltas so receipt application is atomic on FarmState
      const coinsDelta = Math.trunc(action.coinsDelta ?? 0);
      if (coinsDelta < 0 && state.coins < -coinsDelta) {
        return villageFail(`Need ${-coinsDelta} coins for ${action.label}.`);
      }
      for (const h of action.harvestDelta ?? []) {
        if (h.qty < 0 && (state.inventory.harvest[h.itemId] ?? 0) < -h.qty) {
          return villageFail(`Need ${-h.qty} ${harvestItemName(h.itemId)} in Warehouse.`);
        }
      }
      for (const s of action.seedDelta ?? []) {
        if (s.qty < 0 && (state.inventory.seeds[s.cropId] ?? 0) < -s.qty) {
          return villageFail(`Need ${-s.qty} ${CROP_CATALOG[s.cropId]?.name ?? s.cropId} seeds.`);
        }
      }

      // Commit changes atomically
      if (coinsDelta > 0) creditVillageCoins(state, coinsDelta, "market");
      else if (coinsDelta < 0) spendVillageCoins(state, -coinsDelta);

      if ((action.reputationDelta ?? 0) > 0) {
        addReputation(state, action.reputationDelta!);
      }

      for (const h of action.harvestDelta ?? []) {
        if (h.qty > 0) addWarehouseStock(state, h.itemId, h.qty);
        else if (h.qty < 0) takeWarehouseStock(state, h.itemId, -h.qty, "common");
      }

      for (const s of action.seedDelta ?? []) {
        const cur = Math.max(0, Math.floor(state.inventory.seeds[s.cropId] ?? 0));
        state.inventory.seeds[s.cropId] = Math.max(0, cur + Math.trunc(s.qty));
      }

      if (action.grantAnimal && ANIMAL_CATALOG[action.grantAnimal.species]) {
        const sp = action.grantAnimal.species;
        const pool = ANIMAL_NAMES[sp] ?? ["Clover"];
        const name = action.grantAnimal.name?.trim() || `${pool[state.animals.length % pool.length]}`;
        const sex: AnimalSex = state.animals.length % 2 === 0 ? "female" : "male";
        state.animals.push({
          id: `coop-${sp}-${Math.floor(nowMs).toString(36)}-${state.animals.length}`,
          species: sp,
          name,
          sex,
          x: 21.5,
          z: 17.5,
          vx: 0,
          vz: 0,
          facing: 1,
          targetX: 21.5,
          targetZ: 17.5,
          state: "grazing",
          happiness: 86,
          hunger: 88,
          productProgress: 0,
          productReady: false,
          enclosed: state.enclosure.closedPenCount > 0,
          enclosureId: state.enclosure.closedPenCount > 0 ? 1 : null,
          escaped: false,
          lastPetAt: nowMs,
          stateTimer: 2,
          variantSeed: hash01(state.seed ?? 1, nowMs, state.animals.length),
          isBaby: true,
          maturity: 0,
          breedReadyAt: nowMs,
          traits: action.grantAnimal.traits?.slice(0, 3),
          generation: Math.max(1, Math.floor(action.grantAnimal.generation ?? 2)),
        });
      }

      if (action.grantRental && MACHINERY_CATALOG[action.grantRental.machineryId]) {
        const duration = clamp(action.grantRental.durationMs, 60_000, 48 * 3600_000);
        const expiresAt = action.grantRental.expiresAt ?? nowMs + duration;
        const machine = action.grantRental.machineryId;
        state.inventory.machinery[machine] = (state.inventory.machinery[machine] ?? 0) + 1;
        v.activeRentals.push({
          id: action.grantRental.id,
          machineryId: action.grantRental.machineryId,
          ownerName: action.grantRental.ownerName,
          startedAt: expiresAt - duration,
          expiresAt,
        });
      }

      v.processedCoopOps.push(opId);
      if (action.board && ["market", "mail", "trades", "projects"].includes(action.board)) {
        (v.lastBoardReceipts ??= {})[action.board] = opId;
      }
      if (v.processedCoopOps.length > MAX_PROCESSED_COOP_OPS) {
        const pinned = new Set(Object.values(v.lastBoardReceipts ?? {}));
        const oldest = v.processedCoopOps.findIndex(id => !pinned.has(id));
        if (oldest >= 0) v.processedCoopOps.splice(oldest, 1);
      }

      pushFarmEvent(state, action.label, "success", nowMs, "coop");
      return {
        ok: true,
        message: action.label,
        sound: coinsDelta > 0 ? "coin" : "event",
        coinsDelta: coinsDelta !== 0 ? coinsDelta : undefined,
      };
    }
  }
}

/* ------------------------------------------------------------------ */
/* UI Quote & Summary Convenience Exports                              */
/* ------------------------------------------------------------------ */

export function computeTownQuoteForFarm(
  state: FarmState,
  townId: RegionalTownId,
  itemId: HarvestItemId,
  qty: number,
  nowMs = Date.now()
): TownSaleQuote {
  const v = ensureVillageState(state, nowMs);
  const profile = evaluateSpecializationProfile(state, v.specialization);
  const mult = villagePriceMultiplier(state, itemId);
  return computeTownSaleQuote(state, v.economy, profile, mult, townId, itemId, qty);
}

export function computeSpecializationForFarm(state: FarmState, nowMs = Date.now()): SpecializationProfile {
  const v = ensureVillageState(state, nowMs);
  return evaluateSpecializationProfile(state, v.specialization);
}
