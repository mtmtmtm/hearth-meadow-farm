import type {
  ActionResult,
  AnimalInstance,
  AnimalSex,
  AnimalSpecies,
  CropId,
  CultivarId,
  EnclosureSummary,
  FarmerAgent,
  FishSpecies,
  FarmPlan,
  FarmState,
  FarmTile,
  GroundType,
  HarvestItemId,
  HoneyVariety,
  MachineryId,
  PlanKind,
  ParcelId,
  PlayerAction,
  QualityTier,
  Season,
  StructureInstance,
  StructureType,
  TractorImplementId,
  WelcomeBackSummary,
  WildlifeInstance,
  WildlifeSpecies,
} from "../lib/types";
import { getParcelForCoord, getTile, resolveStructureAnchor, tileIndex, WORLD_SIZE } from "../lib/types";
import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  COMPANION_CATALOG,
  CROP_CATALOG,
  CROP_IDS,
  CULTIVAR_CATALOG,
  DIG_POND_COST,
  DITCH_COST,
  FEED_BUNDLE_COST,
  FEED_BUNDLE_SIZE,
  FENCE_COST,
  FILL_POND_COST,
  FISH_CATALOG,
  FISH_SPECIES_LIST,
  FARMER_PAY_PERIOD_MS,
  FARMER_ROSTER,
  farmerWageCoins,
  FARM_EVENTS_CATALOG,
  FENCE_REPAIR_COST,
  GATE_COST,
  getFootprintTiles,
  getNextFarmerHireCost,
  getStructureFootprint,
  HARVEST_ITEM_IDS,
  HARVEST_ITEMS,
  HEDGEROW_COST,
  MACHINERY_CATALOG,
  MACHINERY_IDS,
  PARCEL_CATALOG,
  SEASON_META,
  SEASON_ORDER,
  seasonalPriceMultiplier,
  SPRAY_COST,
  TRACTOR_IMPLEMENTS,
  WILDLIFE_CATALOG,
} from "../lib/catalog";
import { computeTerrainElevation } from "../lib/neighbors";
import { isAnimalBarrier, recomputeEnclosures } from "./enclosure";
import {
  advanceClockAndWeather,
  clamp,
  createRng,
  currentSeason,
  ensureSeasonClock,
  hash01,
  hash32,
  hasRecentEvent,
  isAlmanacFresh,
  isWeatherType,
  pickWeather,
  pushFarmEvent,
  refreshAlmanac,
  weatherContextFor,
  weatherDurationFor,
} from "./weather";
import {
  COMPOST_APPLY_COST,
  COMPOST_CHORE_BOOST,
  COMPOST_FERTILITY_BOOST,
  GREENHOUSE_ACTIVE_MS,
  GREENHOUSE_RADIUS,
  honeyVarietyFor,
  rollHoneyQuality,
  scanHiveBlooms,
  advanceRotation,
  applyHarvestToSoil,
  DEFAULT_FERTILITY,
  fertilityOf,
  isDitchFedTile,
  PLOW_FERTILITY_BOOST,
  reaperQualityBoost,
  recomputeIrrigation,
  SEED_DRILL_MOISTURE,
  TOWER_ACTIVE_MS,
  GUARDIAN_BOOST_RADIUS,
  INITIAL_FERTILITY,
  SPRINKLER_BOOSTED_RADIUS,
  tickCropsAndFlora,
  tickWeatherHazards,
  douseFireTile,
  sparkEmber,
  WATERED_THRESHOLD,
} from "./crops";
import {
  addToWarehouse,
  bestTier,
  advanceWish,
  awardXp,
  buildAwayLetter,
  claimWish,
  collectWorkshopOutput,
  cookHearthMeal,
  ensureEcologyState,
  fulfillTransitOrder,
  hasScrapbook,
  refreshCrewBuffs,
  restoreTransit,
  setStandingMeal,
  spawnTransitOrder,
  tickHearthKitchen,
  tickTransit,
  completeVillageOrder,
  deliverMerchantTrade,
  deliverWorkshopInput,
  earnCoins,
  ensureFarmerProgress,
  ensureProgressionState,
  ensureSimFarmState,
  fairSeasonKey,
  holdCountyFair,
  holdFairNow,
  isFairDay,
  pinFairEntry,
  recordExpense,
  recordIncome,
  resetSeasonLedger,
  setLedgerRules,
  syncLandmarkTiers,
  tickLedgerAutoSell,
  unpinFairEntry,
  isWorkshopType,
  pickupMerchantTrade,
  pickupWorkshopInput,
  packWorkshop,
  setBasketLine,
  pinWish,
  queueMerchantTrade,
  restAtBench,
  sellFromWarehouse,
  setChatter,
  setFarmerLeaning,
  stashCarry,
  takeFromWarehouse,
  tendWorkshop,
  tickFarmerWages,
  tickProgression,
  unitPrice,
  unlockedScrapbookIds,
  unlockScrapbook,
} from "./progression";
import { tickPondFish } from "./fish";
import { afterLivingAction, applyLiving, tickLiving } from "./living";
import { afterVillageAction, applyVillage, tickVillage } from "./village";
import { afterChronicleAction, applyChronicle, buildWelcomeBackStory, tickChronicle } from "./chronicle";
import { createStarterCompanions, findCompanionSpawn, makeCompanion, tickCompanions, uniqueCompanionName } from "./companions";
import { EVENT_MIN_GAP_MS, eventSellMultiplier, tickWorldEvents, triggerWorldEvent } from "./events";
import {
  bordersPen,
  canAnimalGiveProduct,
  canAnimalOccupy,
  coopAccepts,
  coopSpecies,
  DEFAULT_COOP_SPECIES,
  ensureAnimalLineage,
  pickBalancedSex,
  ringHerdBell,
  rollAnimalProductQuality,
  rollPurchasedTrait,
  STARTER_ANIMAL_SEX,
  STARTER_ANIMAL_TRAITS,
  tickAnimals,
  uniqueAnimalName,
} from "./animals";

export { recomputeEnclosures } from "./enclosure";
export { findMatchingCoop } from "./animals";
export { DAY_LENGTH_SECONDS } from "./weather";
export { computeCropEnvironment } from "./crops";
export type { CropEnvironmentInfo } from "./crops";
export { fishingBoothMultiplier } from "./fish";
export { canCompanionOccupy, createStarterCompanions, tickCompanions } from "./companions";
export { eventSellMultiplier, isWorldEventActive, tickWorldEvents, triggerWorldEvent } from "./events";
export { currentSeason, DAYS_PER_SEASON } from "./weather";
export { fertilityOf, isDitchFedTile, isWindbreakSheltered, recomputeIrrigation } from "./crops";
export { isGreenhouseWarmed, isNearBeehive, scanHiveBlooms } from "./crops";
export { activeHearthMeal, missingMealIngredients } from "./progression";
export { buildWeatherForecast, refreshAlmanac } from "./weather";
export { ALL_WEATHER_TYPES, isWeatherType } from "./weather";
export {
  blizzardShelter,
  isEmberTinder,
  isFloodable,
  isGooseGuarded,
  nearestDouseWater,
  planDouseFireChores,
  tickWeatherHazards,
} from "./crops";
export { speciesHasProduct } from "./animals";
export {
  demandMultiplier,
  effectivePriceMultiplier,
  fairSeasonKey,
  farmerWorkSpeedMultiplier,
  ribbonBonus,
  hasScrapbook,
  isMerchantActive,
  MERCHANT_SPOT,
  recipeFor,
  unitPrice,
  VILLAGE_ENTRANCE,
  workshopForInput,
} from "./progression";

export const FARM_STATE_VERSION = 1;
/** Offline catch-up simulates at most this much time. */
export const MAX_OFFLINE_MS = 72 * 3600 * 1000;
const MARKET_REFRESH_MS = 3_600_000;

/* ------------------------------------------------------------------ */
/* Initial farm                                                        */
/* ------------------------------------------------------------------ */

function emptyRecord<K extends string>(keys: readonly K[], value: number): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, value])) as Record<K, number>;
}

/**
 * Hourly market board: the predictable SimFarm seasonal price calendar times a
 * little deterministic noise (±8%), plus one featured item. Village demand and
 * Blue-Ribbon bonuses are applied on top at sale time (see `unitPrice`).
 */
export function rollMarket(
  seed: number,
  epochMs: number,
  season: Season = "spring"
): { multipliers: Record<HarvestItemId, number>; featuredItem: HarvestItemId } {
  const multipliers = emptyRecord(HARVEST_ITEM_IDS, 1);
  for (let i = 0; i < HARVEST_ITEM_IDS.length; i++) {
    const id = HARVEST_ITEM_IDS[i];
    const r = hash01(seed, Math.floor(epochMs / 1000), i, 0x3a7);
    multipliers[id] = Math.round(seasonalPriceMultiplier(id, season) * (0.92 + r * 0.16) * 100) / 100;
  }
  const featuredItem =
    HARVEST_ITEM_IDS[Math.floor(hash01(seed, Math.floor(epochMs / 1000), 0xfea7) * HARVEST_ITEM_IDS.length)];
  multipliers[featuredItem] = Math.round(Math.max(1.4, multipliers[featuredItem] * 1.2) * 100) / 100;
  return { multipliers, featuredItem };
}

const STARTER_PATH: Array<[number, number]> = [
  [17, 12], [17, 13], [17, 14], [17, 15], [17, 16], [17, 17], [17, 18], [17, 19],
  [17, 20], [18, 20], [18, 21], [19, 21], [20, 21], [21, 21],
  // Little spur curving to the garden beds
  [16, 14], [15, 14], [15, 15],
  // Stepping stones down to the pond
  [20, 22], [20, 23],
];

const STARTER_GARDEN: Array<{ x: number; z: number; id: CropId | null; growth: number; moisture: number }> = [
  { x: 11, z: 13, id: "turnip", growth: 1, moisture: 0.6 },
  { x: 12, z: 13, id: "turnip", growth: 1, moisture: 0.6 },
  { x: 13, z: 13, id: "carrot", growth: 1, moisture: 0.55 },
  { x: 14, z: 13, id: "carrot", growth: 1, moisture: 0.55 },
  { x: 11, z: 14, id: "turnip", growth: 0.62, moisture: 0.6 },
  { x: 12, z: 14, id: "carrot", growth: 0.82, moisture: 0.58 },
  { x: 13, z: 14, id: "turnip", growth: 0.4, moisture: 0.62 },
  { x: 14, z: 14, id: "carrot", growth: 0.55, moisture: 0.6 },
  { x: 11, z: 15, id: "tomato", growth: 0.58, moisture: 0.28 },
  { x: 12, z: 15, id: "tomato", growth: 0.72, moisture: 0.3 },
  { x: 13, z: 15, id: "sunflower", growth: 0.44, moisture: 0.52 },
  { x: 14, z: 15, id: "sunflower", growth: 0.66, moisture: 0.5 },
  { x: 11, z: 16, id: "wheat", growth: 0.35, moisture: 0.5 },
  { x: 12, z: 16, id: "wheat", growth: 0.52, moisture: 0.5 },
  { x: 13, z: 16, id: null, growth: 0, moisture: 0.55 },
  { x: 14, z: 16, id: null, growth: 0, moisture: 0.55 },
];

const PEN_MIN_X = 19;
const PEN_MAX_X = 24;
const PEN_MIN_Z = 15;
const PEN_MAX_Z = 20;

function isPenPerimeter(x: number, z: number): boolean {
  const inX = x >= PEN_MIN_X && x <= PEN_MAX_X;
  const inZ = z >= PEN_MIN_Z && z <= PEN_MAX_Z;
  return inX && inZ && (x === PEN_MIN_X || x === PEN_MAX_X || z === PEN_MIN_Z || z === PEN_MAX_Z);
}

function makeAnimal(
  id: string,
  species: AnimalSpecies,
  name: string,
  x: number,
  z: number,
  variantSeed: number,
  progress = 0,
  traits: AnimalInstance["traits"] = [],
  sex: AnimalSex = STARTER_ANIMAL_SEX[name] ?? "female"
): AnimalInstance {
  return {
    id,
    species,
    name,
    sex,
    x,
    z,
    vx: 0,
    vz: 0,
    facing: variantSeed > 0.5 ? 1 : -1,
    targetX: x,
    targetZ: z,
    state: "grazing",
    happiness: 82,
    hunger: 86,
    productProgress: progress,
    productReady: false,
    enclosed: false,
    enclosureId: null,
    escaped: false,
    lastPetAt: 0,
    stateTimer: 1.5 + variantSeed * 3,
    variantSeed,
    isBaby: false,
    maturity: 1,
    breedReadyAt: 0,
    traits: [...(traits ?? [])],
    generation: 1,
  };
}

/** Where newly hired farmers step onto the farm (barn footpath). */
const FARMER_SPAWN = { x: 17.5, z: 12.5 };

function makeFarmer(index: number, x: number, z: number): FarmerAgent {
  const entry = FARMER_ROSTER[index] ?? FARMER_ROSTER[0];
  return {
    id: index === 0 ? "farmer-rowan" : `farmer-${entry.name.toLowerCase()}-${index}`,
    name: entry.name,
    accentColor: entry.accentColor,
    x,
    z,
    facing: 1,
    moving: false,
    working: false,
    workAnimTimer: 0,
    ridingTractor: false,
    activeTask: null,
    path: [],
    status: "Tending the farm",
    restTimer: 0.4,
    leaning: "balanced",
    xp: { crops: 0, herd: 0, pond: 0, artisan: 0 },
    mood: 70,
  };
}

/** Rowan, the head farmer every new farm starts with. */
export function makeStarterFarmer(): FarmerAgent {
  return makeFarmer(0, 16.5, 17.5);
}

/**
 * Brings older saves (and any partially-formed state) up to the current shape:
 * plans array, a non-empty farmer crew, and baby/maturity flags on animals.
 * Idempotent and cheap — safe to call on every load and tick.
 */
export function ensureFarmStateUpgraded(state: FarmState): void {
  if (!Array.isArray(state.plans)) state.plans = [];
  if (!Array.isArray(state.farmers) || state.farmers.length === 0) {
    const p = state.player;
    const rowan = makeFarmer(0, p?.x ?? 16.5, p?.z ?? 17.5);
    if (p) {
      rowan.facing = p.facing ?? 1;
      rowan.ridingTractor = !!p.ridingTractor;
    }
    state.farmers = [rowan];
  }
  for (const a of state.animals ?? []) {
    a.isBaby = Boolean(a.isBaby);
    a.maturity = a.isBaby ? clamp(a.maturity ?? 0, 0, 1) : 1;
  }
  for (const f of state.farmers) if (f.carrying === undefined) f.carrying = null;
  // Every farm has Scout the dog & Miso the cat; world-event bookkeeping.
  if (!Array.isArray(state.companions)) {
    state.companions = createStarterCompanions(state.lastSimulatedAt ?? state.createdAt ?? 0);
  }
  if (state.activeEvent === undefined) state.activeEvent = null;
  if (typeof state.nextEventAt !== "number" || !Number.isFinite(state.nextEventAt)) {
    state.nextEventAt = (state.lastSimulatedAt ?? state.createdAt ?? 0) + EVENT_MIN_GAP_MS;
  }
  for (const t of Array.isArray(state.tiles) ? state.tiles : []) {
    const st = t?.structure;
    if (st?.type === "coop" && !st.isPart && !Array.isArray(st.assignedSpecies)) st.assignedSpecies = [...DEFAULT_COOP_SPECIES];
    // Living soil: older saves start every non-water tile at the default fertility.
    if (t && t.ground !== "water" && (typeof t.fertility !== "number" || !Number.isFinite(t.fertility))) t.fertility = DEFAULT_FERTILITY;
  }
  if (state.clock) ensureSeasonClock(state.clock);
  for (const f of state.farmers) ensureFarmerProgress(f);

  const inv = state.inventory;
  if (inv) {
    if (!inv.fishFry || typeof inv.fishFry !== "object") inv.fishFry = emptyRecord(FISH_SPECIES_LIST, 0);
    for (const sp of FISH_SPECIES_LIST) if (typeof inv.fishFry[sp] !== "number") inv.fishFry[sp] = 0;
    if (typeof inv.feed !== "number" || !Number.isFinite(inv.feed)) inv.feed = 18;
    if (!inv.seeds || typeof inv.seeds !== "object") inv.seeds = emptyRecord(CROP_IDS, 0);
    for (const id of CROP_IDS) if (typeof inv.seeds[id] !== "number") inv.seeds[id] = 0;
    if (!inv.harvest || typeof inv.harvest !== "object") inv.harvest = emptyRecord(HARVEST_ITEM_IDS, 0);
    for (const id of HARVEST_ITEM_IDS) if (typeof inv.harvest[id] !== "number") inv.harvest[id] = 0;
    if (!inv.machinery || typeof inv.machinery !== "object") inv.machinery = emptyRecord(MACHINERY_IDS, 0);
    for (const id of MACHINERY_IDS) if (typeof inv.machinery[id] !== "number") inv.machinery[id] = 0;
    if (typeof inv.machinery.coop !== "number") inv.machinery.coop = 0;
    inv.machinery.fishing_booth ??= 0;
    inv.machinery.water_tower ??= 0;
    inv.machinery.beehive ??= 0;
    inv.machinery.greenhouse ??= 0;
    inv.machinery.compost_bin ??= 0;
    inv.harvest.honey ??= 0;
  }
  const market = state.market;
  if (market) {
    if (!market.multipliers || typeof market.multipliers !== "object") market.multipliers = emptyRecord(HARVEST_ITEM_IDS, 1);
    for (const id of HARVEST_ITEM_IDS) if (typeof market.multipliers[id] !== "number") market.multipliers[id] = 1;
  }
  migrateLegacyFootprints(state);
  ensureWarehouse(state);
  if (state.inventory && state.market && state.stats) {
    ensureProgressionState(state, state.lastSimulatedAt ?? state.createdAt ?? 0);
  }
  // SimFarm waves: implements, herd lineage, almanac, irrigation & landmarks.
  if (inv && (!inv.implements || typeof inv.implements !== "object")) inv.implements = {};
  if (Array.isArray(state.animals)) ensureAnimalLineage(state);
  if (state.clock && !isAlmanacFresh(state.clock)) refreshAlmanac(state);
  if (Array.isArray(state.tiles) && Array.isArray(state.unlockedParcels)) {
    for (const t of state.tiles) {
      if (!t) continue;
      if (t.hasDitch !== undefined && typeof t.hasDitch !== "boolean") t.hasDitch = !!t.hasDitch;
      if (t.rotationPlan && !Array.isArray(t.rotationPlan)) t.rotationPlan = null;
    }
    recomputeIrrigation(state);
  }
  if (state.stats && state.clock) ensureSimFarmState(state);
  // Cozy ecology: wildlife, Hearth Kitchen, cultivars & Barge / Train transit.
  ensureEcologyState(state, state.lastSimulatedAt ?? state.createdAt ?? 0);
}


/** Starter Warehouse anchor (2×2 just west of the barn, north of the garden). */
export const STARTER_WAREHOUSE = { x: 14, z: 10 } as const;
/** Starter Hay & Water Trough inside the starter pen. */
export const STARTER_TROUGH = { x: 20, z: 16 } as const;

function isOpenWarehouseSite(state: FarmState, t: FarmTile | null): t is FarmTile {
  if (!t || t.parcelId !== "homestead" || !isUnlocked(state, t)) return false;
  if (t.structure || t.crop || t.fish) return false;
  if (t.ground !== "grass" && t.ground !== "meadow_flower") return false;
  return !state.animals.some((a) => Math.floor(a.x) === t.x && Math.floor(a.z) === t.z);
}

/**
 * Old saves predate the Warehouse: give them one at the starter spot (or the
 * nearest open homestead site). A full 2×2 site is preferred; when the
 * homestead is too crowded a legacy 1×1 Warehouse is placed instead. Skipped
 * when a Warehouse is already placed or packed away in storage, so
 * demolishing one never respawns it.
 */
function ensureWarehouse(state: FarmState): void {
  if (!Array.isArray(state.tiles) || state.tiles.length === 0 || !state.inventory) return;
  if ((state.inventory.machinery?.warehouse ?? 0) > 0) return;
  for (const t of state.tiles) if (t?.structure?.type === "warehouse") return;
  const { w, h } = getStructureFootprint("warehouse");
  const { x: cx, z: cz } = STARTER_WAREHOUSE;
  const siteOk = (ax: number, az: number, fw: number, fh: number) =>
    getFootprintTiles(ax, az, fw, fh).every(({ x, z }) => {
      const t = getTile(state, x, z);
      // Never drop a building into an existing pen.
      return isOpenWarehouseSite(state, t) && t.enclosureId === null;
    });
  let found: { x: number; z: number; w: number; h: number } | null = null;
  for (const [fw, fh] of [[w, h], [1, 1]] as const) {
    for (let r = 0; r <= WORLD_SIZE && !found; r++) {
      for (let dz = -r; dz <= r && !found; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (siteOk(cx + dx, cz + dz, fw, fh)) {
            found = { x: cx + dx, z: cz + dz, w: fw, h: fh };
            break;
          }
        }
      }
    }
    if (found) break;
  }
  if (!found) return;
  const seed = hash01(state.seed ?? 0, found.x, found.z, 0x3a2e);
  const extra: Partial<StructureInstance> = found.w * found.h === 1 ? { footprintW: 1, footprintH: 1 } : {};
  stampStructure(state, found.x, found.z, "warehouse", extra, state.createdAt ?? state.lastSimulatedAt ?? 0, () => seed, {
    w: found.w,
    h: found.h,
  });
  for (const { x, z } of getFootprintTiles(found.x, found.z, found.w, found.h)) {
    const t = getTile(state, x, z)!;
    t.wildflower = Math.min(t.wildflower ?? 0, 0.2);
  }
  recomputeEnclosures(state);
}

/* Multi-tile building footprints ---------------------------------- */

/**
 * Stamps a structure anchored at (ax, az): the anchor holds the primary state
 * (and `footprintW`/`footprintH` for multi-tile buildings); every other tile
 * of the footprint gets a lightweight `isPart` pointer back to the anchor.
 * Wildflower ground under the footprint is trampled back to grass.
 * Callers validate the site first (see `canPlaceStructureAt`).
 */
export function stampStructure(
  state: Pick<FarmState, "tiles">,
  ax: number,
  az: number,
  type: StructureType,
  extra: Partial<StructureInstance> = {},
  nowMs: number,
  rng: () => number,
  footprint?: { w: number; h: number }
): StructureInstance | null {
  const fs = state as FarmState;
  const anchor = getTile(fs, ax, az);
  if (!anchor) return null;
  const { w, h } = footprint ?? getStructureFootprint(type);
  const variantSeed = rng();
  const multi = w * h > 1;
  const s: StructureInstance = {
    type,
    placedAt: nowMs,
    variantSeed,
    ...extra,
    ...(multi ? { footprintW: w, footprintH: h } : {}),
  };
  anchor.structure = s;
  if (anchor.ground === "meadow_flower") anchor.ground = "grass";
  if (!multi) return s;
  for (const { x, z } of getFootprintTiles(ax, az, w, h)) {
    if (x === ax && z === az) continue;
    const t = getTile(fs, x, z);
    if (!t) continue;
    t.structure = { type, placedAt: nowMs, variantSeed, isPart: true, anchorX: ax, anchorZ: az, footprintW: w, footprintH: h };
    if (t.ground === "meadow_flower") t.ground = "grass";
  }
  return s;
}

/** Footprint of the building whose anchor tile is `anchor` (1×1 for anything else). */
export function footprintOfAnchor(anchor: FarmTile): { w: number; h: number } {
  const s = anchor.structure;
  if (!s) return { w: 1, h: 1 };
  if (typeof s.footprintW === "number" && typeof s.footprintH === "number") {
    return { w: Math.max(1, s.footprintW), h: Math.max(1, s.footprintH) };
  }
  // Anchors without explicit dimensions are 1×1 (legacy or small equipment).
  return { w: 1, h: 1 };
}

/** All tiles covered by the building anchored at `anchor` (only tiles that actually belong to it). */
export function buildingTiles(state: FarmState, anchor: FarmTile): FarmTile[] {
  const { w, h } = footprintOfAnchor(anchor);
  const out: FarmTile[] = [];
  for (const { x, z } of getFootprintTiles(anchor.x, anchor.z, w, h)) {
    const t = getTile(state, x, z);
    if (!t?.structure) continue;
    const s = t.structure;
    const own = t === anchor || (s.isPart && s.anchorX === anchor.x && s.anchorZ === anchor.z);
    if (own) out.push(t);
  }
  return out;
}

/** Why a `type` footprint can't go at anchor (x,z), or null when every tile is free. */
/** Rocks and wild trees: natural clutter the crew clears on the way to a planned build. */
const CLEARABLE_NATURE: ReadonlySet<StructureType> = new Set<StructureType>(["rock", "wild_tree"]);

export function isClearableNature(tile: FarmTile | null | undefined): boolean {
  return !!tile?.structure && !tile.structure.isPart && CLEARABLE_NATURE.has(tile.structure.type);
}

/** Plan kinds that may sit on a rock / wild tree — the crew clears it first. */
const PLAN_CLEARS_NATURE: ReadonlySet<PlanKind> = new Set<PlanKind>([
  "till", "fence", "gate", "ditch", "dig_pond", "hedgerow", "place_machinery",
]);

/** Rock / wild-tree tiles under a plan's footprint, if that plan kind clears them. */
function natureUnderPlan(
  state: FarmState, kind: PlanKind, x: number, z: number, machineryId?: MachineryId | null,
): FarmTile[] {
  if (!PLAN_CLEARS_NATURE.has(kind)) return [];
  const fp = kind === "place_machinery" && machineryId ? getStructureFootprint(machineryId) : { w: 1, h: 1 };
  const out: FarmTile[] = [];
  for (const p of getFootprintTiles(x, z, fp.w, fp.h)) {
    const t = getTile(state, p.x, p.z);
    if (t && isUnlocked(state, t) && isClearableNature(t)) out.push(t);
  }
  return out;
}

/** Plan kind a crew action fulfils, for the planned-build nature clearing. */
const ACTION_PLAN_KIND: Partial<Record<PlayerAction["type"], PlanKind>> = {
  till: "till",
  place_fence: "fence",
  place_gate: "gate",
  dig_ditch: "ditch",
  dig_pond: "dig_pond",
  place_hedgerow: "hedgerow",
  place_machinery: "place_machinery",
};

/**
 * A crew action arriving at a planned build: haul away any rock / wild tree
 * in the way first. Unplanned actions never clear nature.
 */
function clearNatureForPlannedAction(state: FarmState, action: PlayerAction): string | null {
  const kind = ACTION_PLAN_KIND[action.type];
  if (!kind || !("x" in action) || !("z" in action)) return null;
  const x = Math.floor(action.x as number);
  const z = Math.floor(action.z as number);
  const plan = state.plans.find((p) => p.kind === kind && p.x === x && p.z === z);
  if (!plan) return null;
  const blocked = natureUnderPlan(state, kind, x, z, plan.machineryId);
  if (blocked.length === 0) return null;
  let rocks = 0;
  let trees = 0;
  for (const t of blocked) {
    if (t.structure?.type === "rock") rocks++;
    else trees++;
    clearBuilding(state, t);
    t.wildflower = 0;
  }
  const parts: string[] = [];
  if (trees) parts.push(trees === 1 ? "felled a wild tree" : `felled ${trees} wild trees`);
  if (rocks) parts.push(rocks === 1 ? "hauled a rock away" : `hauled ${rocks} rocks away`);
  return `Cleared the site — ${parts.join(" and ")}.`;
}

export function hasMysteryPlant(state: FarmState, tile: FarmTile): boolean {
  return state.chronicle?.mysteryPlots?.some((p) => p.x === tile.x && p.z === tile.z) ?? false;
}

function footprintBlocker(state: FarmState, x: number, z: number, type: StructureType): string | null {
  const { w, h } = getStructureFootprint(type);
  const big = w * h > 1;
  for (const p of getFootprintTiles(x, z, w, h)) {
    const t = getTile(state, p.x, p.z);
    if (!t) return big ? "The building would hang off the edge of the farm." : "That spot is off the edge of the farm.";
    if (!isUnlocked(state, t)) return `${PARCEL_CATALOG[t.parcelId].name} isn't unlocked yet.`;
    if (t.ground === "water") return "That would sink in the pond!";
    if (t.structure) return big ? `Not enough room — this building needs a clear ${w}×${h} site.` : "Something is already built here.";
    if (t.crop || hasMysteryPlant(state, t)) return "Harvest or clear the crop first.";
    if (type === "tractor" && t.enclosureId !== null) return "Tractors stay outside fenced animal pens.";
  }
  return null;
}

/** Can a `type` structure be anchored at (x,z)? Every footprint tile must be in bounds, unlocked, dry, and empty. */
export function canPlaceStructureAt(state: FarmState, x: number, z: number, type: StructureType): boolean {
  return footprintBlocker(state, Math.floor(x), Math.floor(z), type) === null;
}

/**
 * Checks whether the Farm Warehouse can be relocated to anchor (toX, toZ).
 * Tiles currently occupied by the Warehouse itself are allowed so the player
 * can nudge it by a single tile.
 */
export function canMoveWarehouseTo(state: FarmState, toX: number, toZ: number): boolean {
  const ax = Math.floor(toX);
  const az = Math.floor(toZ);
  const { w, h } = getStructureFootprint("warehouse");
  for (const { x, z } of getFootprintTiles(ax, az, w, h)) {
    const t = getTile(state, x, z);
    if (!t || !isUnlocked(state, t)) return false;
    if (t.ground === "water") return false;
    if (t.crop || t.fish || hasMysteryPlant(state, t)) return false;
    if (t.structure && t.structure.type !== "warehouse") return false;
  }
  return true;
}

/** Market payout for selling a live pond fish directly from the pond. */
export function pondFishSellPrice(
  state: FarmState,
  species: FishSpecies,
  growth: number,
  festival = 1
): number {
  const def = FISH_CATALOG[species];
  if (!def) return 0;
  const g = Math.max(0, Math.min(1, growth));
  if (g >= 0.999) {
    return unitPrice(state, species, "common", festival);
  }
  return Math.max(
    1,
    Math.round((def.fryCost * 0.7 + Math.max(0, def.sellPrice - def.fryCost) * g * 0.45) * festival)
  );
}

/**
 * Legacy saves stored every building as a single tile. Grow each one into its
 * catalog footprint when the extra tiles are free; otherwise pin it at 1×1 so
 * nothing already on the farm is overwritten.
 */
function migrateLegacyFootprints(state: FarmState): void {
  if (!Array.isArray(state.tiles) || !Array.isArray(state.unlockedParcels)) return;
  let grew = false;
  for (const t of state.tiles) {
    const s = t?.structure;
    if (!s || s.isPart) continue;
    if (typeof s.footprintW === "number" && typeof s.footprintH === "number") continue;
    const { w, h } = getStructureFootprint(s.type);
    if (w * h <= 1) continue;
    const free = getFootprintTiles(t.x, t.z, w, h).every(({ x, z }) => {
      if (x === t.x && z === t.z) return true;
      const n = getTile(state, x, z);
      return !!n && isUnlocked(state, n) && n.ground !== "water" && !n.structure && !n.crop && !n.fish;
    });
    if (!free) {
      s.footprintW = 1;
      s.footprintH = 1;
      continue;
    }
    s.footprintW = w;
    s.footprintH = h;
    for (const { x, z } of getFootprintTiles(t.x, t.z, w, h)) {
      if (x === t.x && z === t.z) continue;
      const n = getTile(state, x, z)!;
      n.structure = { type: s.type, placedAt: s.placedAt, variantSeed: s.variantSeed, isPart: true, anchorX: t.x, anchorZ: t.z, footprintW: w, footprintH: h };
      if (n.ground === "meadow_flower") n.ground = "grass";
      if (n.ground === "soil") n.plannedCrop = null;
    }
    grew = true;
  }
  if (grew && Array.isArray(state.animals)) recomputeEnclosures(state);
}

export function createInitialFarmState(nowMs: number = Date.now()): FarmState {
  const seed = hash32(Math.floor(nowMs), 0xfa12) % 1_000_000_007;
  const rand = createRng(seed);
  const tiles: FarmTile[] = new Array(WORLD_SIZE * WORLD_SIZE);
  const pathSet = new Set(STARTER_PATH.map(([x, z]) => tileIndex(x, z)));
  const riverPhase = rand() * Math.PI * 2;

  for (let z = 0; z < WORLD_SIZE; z++) {
    for (let x = 0; x < WORLD_SIZE; x++) {
      const parcelId = getParcelForCoord(x, z);
      const homestead = parcelId === "homestead";
      const homePond = x >= 21 && x <= 23 && z >= 22 && z <= 24;
      const creekPond = parcelId === "duck_creek" && x >= 29 && x <= 32 && z >= 14 && z <= 20;
      const riverZ = 31 + Math.round(Math.sin(x * 0.35 + riverPhase) * 1.3);
      const river = parcelId === "golden_valley" && (z === riverZ || (x % 5 === 0 && z === riverZ + 1));
      const water = homePond || creekPond || river;
      const isPath = pathSet.has(tileIndex(x, z));

      let ground: GroundType = "grass";
      if (water) ground = "water";
      else if (isPath) ground = "path";
      else if (rand() < (homestead ? 0.1 : 0.18)) ground = "meadow_flower";

      let structure: FarmTile["structure"] = null;
      if (!homestead && !water) {
        const treeChance = parcelId === "whispering_pines" ? 0.22 : parcelId === "sunny_orchard" ? 0.1 : 0.12;
        const r = rand();
        if (r < treeChance) structure = { type: "wild_tree", placedAt: nowMs - 86_400_000, variantSeed: rand() };
        else if (r < treeChance + 0.03) structure = { type: "rock", placedAt: nowMs - 86_400_000, variantSeed: rand() };
      }

      tiles[tileIndex(x, z)] = {
        x,
        z,
        parcelId,
        ground,
        elevation: water ? 0.04 : computeTerrainElevation(x, z, seed),
        moisture: water ? 1 : 0.42,
        fertility: water ? undefined : INITIAL_FERTILITY,
        grazed: 0,
        wildflower: ground === "meadow_flower" ? 0.55 + rand() * 0.45 : rand() * 0.2,
        crop: null,
        structure,
        pest: null,
        enclosureId: null,
      };
    }
  }

  const place = (x: number, z: number, type: StructureType, extra: Partial<StructureInstance> = {}) => {
    stampStructure({ tiles }, x, z, type, extra, nowMs - 86_400_000, rand);
  };

  // 2×2 barn; the footpath starts at its south front door (17,12).
  place(17, 10, "barn");
  // 2×1 Animal House along the pen's north wall (22..23, 16).
  place(22, 16, "coop", { assignedSpecies: [...DEFAULT_COOP_SPECIES] });
  place(16, 15, "lantern");
  // The second lantern sits just outside the pen's west fence (19,19 is a fence post).
  place(18, 19, "lantern");

  // Closed wooden starter pen with a closed gate.
  for (let z = PEN_MIN_Z; z <= PEN_MAX_Z; z++) {
    for (let x = PEN_MIN_X; x <= PEN_MAX_X; x++) {
      if (!isPenPerimeter(x, z)) continue;
      const gate = x === 21 && z === PEN_MAX_Z;
      place(x, z, gate ? "gate" : "fence", gate ? { isOpen: false } : { damaged: false });
    }
  }

  // Mature heirloom apple tree.
  {
    const t = tiles[tileIndex(11, 11)];
    t.ground = "soil";
    t.moisture = 0.6;
    t.wildflower = 0;
    t.crop = { id: "apple_tree", plantedAt: nowMs - 86_400_000 * 2, growth: 1, regrowHarvests: 1, variantSeed: rand(), nibbled: false };
  }

  // Organic garden beds.
  for (const g of STARTER_GARDEN) {
    const t = tiles[tileIndex(g.x, g.z)];
    t.ground = "soil";
    t.moisture = g.moisture;
    t.wildflower = 0;
    t.structure = null;
    t.crop = g.id
      ? {
          id: g.id,
          plantedAt: nowMs - Math.round(CROP_CATALOG[g.id].growSeconds * g.growth * 1000),
          growth: g.growth,
          regrowHarvests: 0,
          variantSeed: rand(),
          nibbled: false,
        }
      : null;
  }

  const animals: AnimalInstance[] = [
    makeAnimal("animal-clover", "cow", "Clover", 21.1, 18.4, rand(), 0.45, STARTER_ANIMAL_TRAITS.Clover),
    makeAnimal("animal-woolly", "sheep", "Woolly", 22.4, 18.7, rand(), 0.55, STARTER_ANIMAL_TRAITS.Woolly),
    makeAnimal("animal-pippin", "sheep", "Pippin", 21.6, 17.6, rand(), 0.35, STARTER_ANIMAL_TRAITS.Pippin),
    makeAnimal("animal-ginger", "chicken", "Ginger", 20.6, 16.7, rand(), 0.7, STARTER_ANIMAL_TRAITS.Ginger),
    makeAnimal("animal-puddle", "duck", "Puddle", 22.5, 17.5, rand(), 0.6, STARTER_ANIMAL_TRAITS.Puddle),
  ];

  // Farm Warehouse (2×2, 14..15 × 10..11): a 1-tile breezeway at x = 16 separates it from the barn.
  place(STARTER_WAREHOUSE.x, STARTER_WAREHOUSE.z, "warehouse");
  // A half-full trough in the pen so feed hauling starts right away.
  place(STARTER_TROUGH.x, STARTER_TROUGH.z, "trough", { feedLevel: 0.55, charge: 0.55, lastOperatedAt: nowMs - 600_000 });

  // Homestead pond fish, already swimming.
  const stock = (x: number, z: number, species: FishSpecies, growth: number) => {
    tiles[tileIndex(x, z)].fish = {
      species,
      stockedAt: nowMs - Math.round(FISH_CATALOG[species].growSeconds * growth * 1000),
      growth,
      fedBoost: 0.3,
      variantSeed: rand(),
    };
  };
  stock(22, 23, "carp", 0.72);
  stock(21, 23, "trout", 0.35);

  const seeds = emptyRecord(CROP_IDS, 0);
  Object.assign(seeds, { turnip: 6, carrot: 4, wheat: 4, sunflower: 2, tomato: 2 });
  const firstDuration = 300_000;
  const market = rollMarket(seed, nowMs, "spring");

  const state: FarmState = {
    version: FARM_STATE_VERSION,
    id: `farm-${seed.toString(36)}`,
    name: "Hearth Meadow Farm",
    ownerName: "Farmer",
    seed,
    createdAt: nowMs,
    lastSimulatedAt: nowMs,
    coins: 240,
    unlockedParcels: ["homestead"],
    tiles,
    animals,
    companions: createStarterCompanions(nowMs),
    activeEvent: null,
    nextEventAt: nowMs + EVENT_MIN_GAP_MS,
    farmers: [makeStarterFarmer()],
    plans: [],
    player: {
      x: 16.5,
      z: 17.5,
      facing: 1,
      moving: false,
      working: false,
      workAnimTimer: 0,
      ridingTractor: false,
      controlMode: "mouse",
      autonomous: true,
      activeTask: null,
      taskQueue: [],
      path: [],
    },
    clock: {
      dayCount: 1,
      timeOfDay: 0.68,
      season: "spring",
      dayInSeason: 1,
      weather: "sunny",
      nextWeather: pickWeather(seed, nowMs + firstDuration, "sunny"),
      weatherChangedAt: nowMs,
      weatherDurationMs: firstDuration,
      windStrength: 0.2,
      rainIntensity: 0,
      lightningFlash: 0,
    },
    inventory: {
      seeds,
      fishFry: { carp: 3, trout: 1, koi: 0 },
      harvest: emptyRecord(HARVEST_ITEM_IDS, 0),
      machinery: emptyRecord(MACHINERY_IDS, 0),
      implements: {},
      feed: 24,
    },
    market: { ...market, refreshesAt: nowMs + MARKET_REFRESH_MS },
    enclosure: { closedPenCount: 0, totalPenTiles: 0, openGaps: [], escapedAnimalIds: [], damagedFences: [] },
    guestbook: [],
    stats: {
      totalHarvested: 0,
      totalCoinsEarned: 0,
      animalsCollected: 0,
      pestsCleared: 0,
      visitorsHelped: 0,
      artisanCrafted: 0,
      giantCropsHarvested: 0,
      ordersCompleted: 0,
    },
    reputation: 0,
    visitors: [],
    merchantCart: null,
    recentEvents: [],
  };
  state.inventory.quality = {};
  state.market.recentSales = {};
  refreshAlmanac(state);
  ensureProgressionState(state, nowMs);

  recomputeEnclosures(state);
  pushFarmEvent(state, "Welcome home to Hearth Meadow! Your turnips and carrots are ready to pick.", "success", nowMs, "welcome");
  return state;
}

/* ------------------------------------------------------------------ */
/* Simulation loop                                                     */
/* ------------------------------------------------------------------ */

interface StepStats {
  rainEvents: number;
  cropsRipened: number;
  pestsArrived: number;
  wildflowersGrown: number;
  coinsFromWindmill: number;
  productsReady: number;
  animalsEscaped: number;
  babiesBorn: number;
  fishGrown: number;
  standCoins: number;
}

function emptyStats(): StepStats {
  return {
    rainEvents: 0,
    cropsRipened: 0,
    pestsArrived: 0,
    wildflowersGrown: 0,
    coinsFromWindmill: 0,
    productsReady: 0,
    animalsEscaped: 0,
    babiesBorn: 0,
    fishGrown: 0,
    standCoins: 0,
  };
}

function refreshMarketIfDue(state: FarmState, nowMs: number): void {
  if (nowMs < state.market.refreshesAt) return;
  let epoch = state.market.refreshesAt;
  if (nowMs - epoch > MARKET_REFRESH_MS) epoch = nowMs - ((nowMs - epoch) % MARKET_REFRESH_MS);
  const m = rollMarket(state.seed, epoch, currentSeason(state));
  state.market.multipliers = m.multipliers;
  state.market.featuredItem = m.featuredItem;
  state.market.refreshesAt = epoch + MARKET_REFRESH_MS;
}

/** Seasonal price calendar: re-price the current market board for the new season. */
function repriceMarketForSeason(state: FarmState): void {
  const epoch = state.market.refreshesAt - MARKET_REFRESH_MS;
  const m = rollMarket(state.seed, epoch, currentSeason(state));
  state.market.multipliers = m.multipliers;
  state.market.featuredItem = m.featuredItem;
}

/**
 * Season rollover bookkeeping: the County Fair closes the old season (if it
 * wasn't already held), the ledger opens a fresh page and prices follow the calendar.
 */
function onSeasonRollover(state: FarmState, prevSeason: Season, prevKey: string, nowMs: number): void {
  const fair = state.countyFair;
  if (fair && fair.lastFairSeasonKey !== prevKey) holdCountyFair(state, nowMs, prevKey, prevSeason);
  resetSeasonLedger(state);
  repriceMarketForSeason(state);
}

function returnDueMachinery(state: FarmState, nowMs: number): void {
  const rentals = state.village?.activeRentals;
  if (!rentals?.length) return;
  for (const rental of rentals) {
    if (rental.expiresAt > nowMs) continue;
    const anchor = state.tiles.find((tile) => tile.structure?.rentalId === rental.id);
    const id = rental.machineryId;
    if (anchor) {
      if (id === "tractor" && findTractorTile(state) === anchor) {
        state.player.ridingTractor = false;
        for (const driver of state.farmers) {
          if (!driver.ridingTractor) continue;
          driver.ridingTractor = false;
          driver.hitchedImplement = null;
        }
      }
      packWorkshop(state, anchor, nowMs);
      clearBuilding(state, anchor);
    } else {
      state.inventory.machinery[id] = Math.max(0, (state.inventory.machinery[id] ?? 0) - 1);
    }
    pushFarmEvent(state, `Returned the rented ${MACHINERY_CATALOG[id].name} to ${rental.ownerName}.`, "info", nowMs, "rental");
  }
  state.village!.activeRentals = rentals.filter((r) => r.expiresAt > nowMs);
}

function stepSimulation(state: FarmState, dt: number, nowMs: number, acc: StepStats, offline = false): void {
  returnDueMachinery(state, nowMs);
  const prevWeather = state.clock.weather;
  const prevSeason = currentSeason(state);
  const prevKey = fairSeasonKey(state);
  const w = advanceClockAndWeather(state, dt, nowMs);
  if (w.rainOccurred) acc.rainEvents++;
  if (currentSeason(state) !== prevSeason) onSeasonRollover(state, prevSeason, prevKey, nowMs);
  if (state.countyFair) state.countyFair.fairWeekActive = isFairDay(state);
  // Cheap BFS: keep pens exact every step (storms, actions & external edits).
  recomputeEnclosures(state);
  recomputeIrrigation(state, nowMs);
  const hz = tickWeatherHazards(state, dt, nowMs);
  tickLiving(state, dt, nowMs);
  const c = tickCropsAndFlora(state, dt, nowMs);
  acc.cropsRipened += c.cropsRipened;
  acc.pestsArrived += c.pestsArrived;
  acc.wildflowersGrown += c.wildflowersGrown;
  acc.coinsFromWindmill += c.coinsFromWindmill;
  if (c.coinsFromWindmill > 0) advanceWish(state, "earn_coins", c.coinsFromWindmill, nowMs);
  const a = tickAnimals(state, dt, nowMs);
  acc.productsReady += a.productsReady;
  acc.animalsEscaped += a.animalsEscaped;
  acc.babiesBorn += a.babiesBorn;
  acc.fishGrown += tickPondFish(state, dt, nowMs).fishGrown;
  tickCompanions(state, dt, nowMs);
  tickWildlife(state, dt, nowMs);
  tickWorldEvents(state, prevWeather, dt, nowMs, { floodReceded: hz.floodReceded });
  // Spring Blossom Picnic: grazing animals beam with joy.
  if (state.activeEvent?.type === "blossom_picnic" && nowMs < state.activeEvent.endsAt) {
    for (const an of state.animals) an.happiness = clamp(an.happiness + dt * PICNIC_HAPPINESS_RATE, 0, 100);
  }
  tickHearthKitchen(state, nowMs);
  acc.standCoins += tickProgression(state, dt, nowMs, a.babiesBorn).standCoins;
  // Paydays: hired hands draw wages; unpaid hands eventually walk off.
  for (const gone of tickFarmerWages(state, nowMs).walkedOut) {
    if (gone.ridingTractor) relocateParkedTractor(state, gone.x, gone.z);
  }
  tickTransit(state, nowMs);
  refreshMarketIfDue(state, nowMs);
  tickVillage(state, dt, nowMs);
  tickLedgerAutoSell(state, nowMs - dt * 1000, nowMs, eventSellMultiplier(state, nowMs));
  syncLandmarkTiers(state, nowMs);
  tickChronicle(state, dt, nowMs, offline);
  state.lastSimulatedAt = nowMs;
}

/** Advance `totalSeconds` ending at `endMs` using adaptive chunks. */
function advanceChunked(state: FarmState, totalSeconds: number, endMs: number, acc: StepStats, offline = false): void {
  if (totalSeconds <= 0) return;
  const chunk = clamp(totalSeconds / 240, 1, 120);
  const startMs = endMs - totalSeconds * 1000;
  let simulated = 0;
  while (simulated < totalSeconds - 1e-6) {
    const dt = Math.min(chunk, totalSeconds - simulated);
    simulated += dt;
    stepSimulation(state, dt, startMs + simulated * 1000, acc, offline);
  }
}

/** Real-time tick. Long hiccups (e.g. a backgrounded tab) are chunked for stability. */
export function tickSimulation(state: FarmState, dtSeconds: number, nowMs: number = Date.now()): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
  ensureFarmStateUpgraded(state);
  const acc = emptyStats();
  if (dtSeconds > 2) advanceChunked(state, Math.min(dtSeconds, MAX_OFFLINE_MS / 1000), nowMs, acc);
  else stepSimulation(state, dtSeconds, nowMs, acc);
}

/** Catch the farm up from `lastSimulatedAt` to now, organically. */
export function simulateOfflineElapsed(state: FarmState, nowMs: number = Date.now()): WelcomeBackSummary {
  ensureFarmStateUpgraded(state);
  const elapsedMs = Math.max(0, nowMs - (state.lastSimulatedAt || nowMs));
  const acc = emptyStats();
  const keepsakesBefore = unlockedScrapbookIds(state);
  const delivered = () => state.tiles.reduce((n, tile) => n + (tile.structure?.line?.delivered ?? 0), 0);
  const deliveredBefore = delivered();
  const simulateMs = Math.min(elapsedMs, MAX_OFFLINE_MS);
  if (simulateMs > 0) {
    // Anything beyond the cap simply passes: start the replay at (now - cap).
    // Preserve time left on player choices even when the absence exceeds the replay cap.
    const skipped = elapsedMs - simulateMs;
    if (skipped > 0 && state.chronicle?.activeStory) {
      state.chronicle.activeStory.expiresAt += skipped;
      if (state.chronicle.circusDueAt) state.chronicle.circusDueAt += skipped;
    }
    advanceChunked(state, simulateMs / 1000, nowMs, acc, true);
  }
  state.lastSimulatedAt = nowMs;
  recomputeEnclosures(state);
  const scrapbookUnlocked = (state.scrapbook ?? [])
    .filter((e) => typeof e.unlockedAt === "number" && !keepsakesBefore.has(e.id))
    .map((e) => e.title);
  const letter = buildAwayLetter(
    state,
    {
      elapsedMs,
      cropsRipened: acc.cropsRipened,
      productsReady: acc.productsReady,
      babiesBorn: acc.babiesBorn,
      fishGrown: acc.fishGrown,
      rainEvents: acc.rainEvents,
      standCoins: acc.standCoins,
      scrapbookUnlocked,
    },
    nowMs
  );
  return {
    ...letter,
    chronicleStory: elapsedMs >= 60_000 ? buildWelcomeBackStory(state, nowMs) : undefined,
    basketDeliveries: delivered() - deliveredBefore,
    scrapbookUnlocked,
    standCoinsEarned: acc.standCoins,
    elapsedMs,
    cropsRipened: acc.cropsRipened,
    productsReady: acc.productsReady,
    rainEvents: acc.rainEvents,
    pestsArrived: acc.pestsArrived,
    animalsEscaped: acc.animalsEscaped,
    wildflowersGrown: acc.wildflowersGrown,
    coinsFromWindmill: acc.coinsFromWindmill,
    babiesBorn: acc.babiesBorn,
    fishGrown: acc.fishGrown,
  };
}

/* ------------------------------------------------------------------ */
/* Player actions                                                      */
/* ------------------------------------------------------------------ */

const fail = (message: string): ActionResult => ({ ok: false, message, sound: "error" });

function isUnlocked(state: FarmState, tile: FarmTile): boolean {
  return state.unlockedParcels.includes(tile.parcelId);
}

function landTile(state: FarmState, x: number, z: number): FarmTile | ActionResult {
  const tile = getTile(state, Math.floor(x), Math.floor(z));
  if (!tile) return fail("That spot is off the edge of the farm.");
  if (!isUnlocked(state, tile)) return fail(`${PARCEL_CATALOG[tile.parcelId].name} isn't unlocked yet.`);
  return tile;
}

function isResult(v: FarmTile | ActionResult): v is ActionResult {
  return (v as ActionResult).ok !== undefined;
}

function cropName(id: CropId): string {
  return CROP_CATALOG[id].name;
}

function animalAt(state: FarmState, x: number, z: number): AnimalInstance | undefined {
  return state.animals.find((a) => Math.floor(a.x) === x && Math.floor(a.z) === z);
}

function spend(state: FarmState, cost: number): boolean {
  if (state.coins < cost) return false;
  state.coins -= cost;
  return true;
}

function earn(state: FarmState, amount: number, nowMs: number): void {
  earnCoins(state, amount, nowMs);
}

/** A driver this close to the target tile (but not on top of it) tells us which way the tractor is rolling. */
const SWATH_HEADING_MIN = 0.25;
const SWATH_HEADING_MAX = 2.2;

/** Where the tractor is coming from when it works a tile. */
export interface TractorHeading {
  x: number;
  z: number;
}

/**
 * Adjacent tiles affected by the tractor's wider swath (3-tile line centred on
 * the target). The implement bar sits across the direction of travel: a driver
 * rolling in along the x axis (east/west) works a north–south strip, one
 * rolling in along z works an east–west strip. Travel is read from where the
 * driver sits relative to the target tile; with no usable heading (driver far
 * away or parked right on the tile) the legacy east–west strip is used.
 */
export function tractorSwath(riding: boolean, x: number, z: number, from?: TractorHeading | null): Array<[number, number]> {
  if (!riding) return [];
  if (from) {
    const dx = x + 0.5 - from.x;
    const dz = z + 0.5 - from.z;
    const d = Math.hypot(dx, dz);
    if (d >= SWATH_HEADING_MIN && d <= SWATH_HEADING_MAX && Math.abs(dx) > Math.abs(dz)) {
      return [
        [x, z - 1],
        [x, z + 1],
      ];
    }
  }
  return [
    [x - 1, z],
    [x + 1, z],
  ];
}

/**
 * Who is actually at the wheel for a field action: the named crew member when
 * the action carries a `farmerId`, otherwise the head farmer / player (which
 * `state.player.ridingTractor` mirrors).
 */
function resolveDriver(
  state: FarmState,
  farmerId: string | undefined
): { farmer: FarmerAgent | undefined; riding: boolean; heading: TractorHeading } {
  const farmer = findFarmer(state, farmerId);
  if (farmer) return { farmer, riding: farmer.ridingTractor, heading: { x: farmer.x, z: farmer.z } };
  return { farmer: undefined, riding: state.player.ridingTractor, heading: { x: state.player.x, z: state.player.z } };
}

/** Hand-watering soaks a bed to this level; it can't match a ditch's steady soak. */
export const HAND_WATER_MOISTURE = 0.78;
/** A bed beside a flowing ditch soaks right up when hand-watered. */
export const DITCH_FED_WATER_MOISTURE = 0.95;

/** Moisture a watering can brings this bed to. */
export function handWaterTarget(state: FarmState, tile: FarmTile): number {
  return isDitchFedTile(state, tile) ? DITCH_FED_WATER_MOISTURE : HAND_WATER_MOISTURE;
}

/** A freshly dug pond sits this far below the local ground… */
export const POND_DIG_DEPTH = 0.08;
/** …but never below the valley-floor water table (unless the ground itself is lower). */
export const POND_MIN_ELEVATION = 0.04;

/**
 * Water surface for a newly dug pond tile: a little below the local ground
 * (a hillside dugout stays on the hillside), or level with any adjacent pond it
 * joins — one connected body of water shares one surface.
 */
export function dugPondElevation(state: FarmState, tile: FarmTile): { level: number; joined: boolean } {
  const ground = Number.isFinite(tile.elevation) ? tile.elevation : computeTerrainElevation(tile.x, tile.z, state.seed);
  // The valley water table is the floor — unless the ground is already lower, then just scoop a little.
  const floor = Math.max(0, Math.min(POND_MIN_ELEVATION, ground - 0.02));
  let level = Math.max(floor, ground - POND_DIG_DEPTH);
  let joined = false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const n = getTile(state, tile.x + dx, tile.z + dz);
    if (n?.ground !== "water") continue;
    joined = true;
    level = Math.min(level, Math.max(0, n.elevation));
  }
  return { level, joined };
}

/** Anchor tile holding the Vintage Tractor, if one is placed. */
export function findTractorTile(state: FarmState): FarmTile | null {
  for (const tile of state.tiles) {
    if (tile.structure?.type === "tractor" && !tile.structure.isPart) return tile;
  }
  return null;
}

/** Safe meadow pad for leaving the tractor (not soil, water, pens, crops, or other builds). */
export function canParkTractorOn(state: FarmState, tile: FarmTile): boolean {
  if (!isUnlocked(state, tile)) return false;
  if (tile.ground === "water" || tile.ground === "soil") return false;
  if (tile.crop || tile.fish || tile.hasDitch) return false;
  if (tile.enclosureId !== null) return false;
  if (tile.structure && tile.structure.type !== "tractor") return false;
  return true;
}

/** Prefer the driver's tile; otherwise the nearest clear grass/path within 4 tiles. */
export function chooseTractorParkTile(state: FarmState, x: number, z: number): FarmTile | null {
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  const under = getTile(state, cx, cz);
  if (under && canParkTractorOn(state, under)) return under;
  // Orthogonal first, then diagonals, then a wider ring — keeps the pad beside the driver.
  const rings: Array<Array<[number, number]>> = [
    [[1, 0], [-1, 0], [0, 1], [0, -1]],
    [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  ];
  for (const ring of rings) {
    for (const [dx, dz] of ring) {
      const tile = getTile(state, cx + dx, cz + dz);
      if (tile && canParkTractorOn(state, tile)) return tile;
    }
  }
  for (let radius = 2; radius <= 4; radius++) {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        const tile = getTile(state, cx + dx, cz + dz);
        if (tile && canParkTractorOn(state, tile)) return tile;
      }
    }
  }
  return findTractorTile(state);
}

/**
 * Leave the Vintage Tractor where the driver got off.
 * The ride flag alone used to hide the pad mesh, so parking made it snap back to the shop site.
 */
export function relocateParkedTractor(state: FarmState, x: number, z: number): FarmTile | null {
  const from = findTractorTile(state);
  if (!from?.structure) return null;
  const dest = chooseTractorParkTile(state, x, z);
  if (!dest || dest === from) return from;
  const parked = from.structure;
  from.structure = null;
  dest.structure = parked;
  if (dest.ground === "meadow_flower") dest.ground = "grass";
  return dest;
}

function penFeedback(before: EnclosureSummary, after: EnclosureSummary): string | null {
  if (after.closedPenCount > before.closedPenCount) return "Pen enclosed! Animals are safe.";
  if (after.closedPenCount < before.closedPenCount) return "Pen opened — animals may wander out!";
  if (after.totalPenTiles !== before.totalPenTiles && after.closedPenCount > 0) return "Pen reshaped — still fully enclosed.";
  return null;
}

function snapshotEnclosure(state: FarmState): EnclosureSummary {
  return { ...state.enclosure };
}

function tillOne(tile: FarmTile): string | null {
  if (tile.ground === "water") return "You can't till the pond!";
  if (tile.ground === "path") return "That's the footpath — till the grass instead.";
  if (tile.structure) return `Clear the ${tile.structure.type.replace("_", " ")} first.`;
  if (tile.crop) return "Something is already growing here.";
  if (tile.ground === "soil") return "This soil is already tilled.";
  tile.ground = "soil";
  tile.wildflower = 0;
  tile.grazed = 0;
  tile.moisture = Math.max(tile.moisture, 0.45);
  return null;
}

/** Giant Prize Crops yield triple. */
export const GIANT_YIELD_MULTIPLIER = 3;

interface HarvestedCrop {
  qty: number;
  id: CropId;
  quality: QualityTier;
  isGiant: boolean;
  cultivar?: CultivarId;
}

function harvestOne(state: FarmState, tile: FarmTile, rng: () => number): HarvestedCrop | string {
  const crop = tile.crop;
  if (!crop) return "Nothing to harvest here.";
  if (crop.growth < 1) return `${cropName(crop.id)} isn't ripe yet (${Math.floor(crop.growth * 100)}%).`;
  const def = CROP_CATALOG[crop.id];
  let qty = def.yieldMin + Math.floor(rng() * (def.yieldMax - def.yieldMin + 1));
  if (crop.nibbled) qty = Math.max(1, qty - 1);
  const isGiant = !!crop.isGiant;
  if (isGiant) qty *= GIANT_YIELD_MULTIPLIER;
  const cultivar = crop.cultivar && CULTIVAR_CATALOG[crop.cultivar] ? crop.cultivar : undefined;
  // A rare cross-pollinated cultivar yields an extra Heirloom.
  if (cultivar) qty += CULTIVAR_EXTRA_YIELD;
  const quality: QualityTier = isGiant || cultivar ? "heirloom" : crop.quality ?? "common";
  // The caller decides whether the goods go into a farmer's arms or the Warehouse.
  state.stats.totalHarvested += qty;
  const id = crop.id;
  // Living soil: hungry crops drain fertility, restful ones restore it; remember for rotation.
  applyHarvestToSoil(tile, id);
  if (def.regrows) {
    crop.growth = 0.52;
    crop.regrowHarvests += 1;
    crop.nibbled = false;
    delete crop.quality;
    delete crop.isGiant;
    delete crop.pollinated;
    delete crop.cultivar;
  } else {
    tile.crop = null;
    tile.pest = null;
    // Bed Rotation Recipe: plan the next crop in the sequence (resting tired soil first).
    advanceRotation(tile);
  }
  return cultivar ? { qty, id, quality, isGiant, cultivar } : { qty, id, quality, isGiant };
}

/** Extra Heirloom units a rare cultivar yields. */
export const CULTIVAR_EXTRA_YIELD = 1;

/** Record a harvested rare cultivar: discovery log, keepsake & a celebratory toast. */
function noteCultivarHarvest(state: FarmState, cultivar: CultivarId, nowMs: number): string {
  const def = CULTIVAR_CATALOG[cultivar];
  const found = (state.discoveredCultivars ??= []);
  if (!found.includes(cultivar)) found.push(cultivar);
  unlockScrapbook(state, "rare_cultivar", nowMs);
  const msg = `Harvested rare ${def.name}!`;
  pushFarmEvent(state, msg, "success", nowMs, "cultivar-harvest");
  return msg;
}

/* SimFarm Wave 2 + 3 helpers --------------------------------------- */

/** Ground a ditch can be carved across. */
const DITCH_GROUND: ReadonlySet<GroundType> = new Set<GroundType>(["grass", "meadow_flower", "soil", "path"]);

/** Brass Sprinklers sit over the furrow; every other structure still blocks digs. */
export function structureBlocksDitch(tile: FarmTile): boolean {
  return !!tile.structure && tile.structure.type !== "sprinkler";
}

function ditchBlocker(state: FarmState, tile: FarmTile): string | null {
  if (tile.ground === "water") return "The pond is already full of water!";
  if (!DITCH_GROUND.has(tile.ground)) return "Ditches are dug across grass, meadow, soil or path.";
  if (tile.hasDitch) return "There's already a ditch here.";
  if (structureBlocksDitch(tile)) return "Clear the structure before digging a ditch.";
  // Planted beds / sprinklers are fine: the furrow runs under the mist head and keeps beds watered.
  return null;
}

/** Dry ground that can be scooped into a new pond tile. */
const DIG_POND_GROUND: ReadonlySet<GroundType> = new Set<GroundType>(["grass", "meadow_flower", "path", "soil"]);

function digPondBlocker(state: FarmState, tile: FarmTile): string | null {
  if (tile.ground === "water") return "That's already pond water.";
  if (!DIG_POND_GROUND.has(tile.ground)) return "Dig ponds on grass, meadow, path, or cleared soil.";
  if (tile.hasDitch) return "Fill or demolish the ditch before digging a pond here.";
  if (tile.structure) return "Clear the structure before digging a pond.";
  if (tile.crop || hasMysteryPlant(state, tile)) return "Harvest or clear the crop first.";
  if (tile.onFire) return "Douse the brushfire before digging.";
  const occupant = animalAt(state, tile.x, tile.z);
  if (occupant) return `${occupant.name} is standing there!`;
  return null;
}

function fillPondBlocker(state: FarmState, tile: FarmTile): string | null {
  if (tile.ground !== "water") return "Landfill only works on pond water.";
  if (tile.fish) return "Net the fish before filling this pond tile.";
  if (tile.structure) return "Remove the structure before filling the pond.";
  if (tile.hasDitch) return "Clear the ditch first.";
  const occupant = animalAt(state, tile.x, tile.z);
  if (occupant) return `${occupant.name} is swimming there!`;
  return null;
}

function hedgerowBlocker(state: FarmState, tile: FarmTile): string | null {
  if (tile.ground === "water") return "Hedgerows can't grow in the pond.";
  if (tile.structure) return "Something is already built here.";
  if (tile.crop || hasMysteryPlant(state, tile)) return "Harvest or clear the crop first.";
  const occupant = animalAt(state, tile.x, tile.z);
  if (occupant) return `${occupant.name} is standing there!`;
  return null;
}

/** Matches the Style B wildflower draw threshold in FarmScene. */
export const WEED_WILDFLOWER = 0.49;

/** Fences & gates don't count as "buildings" for tidy margins. */
const WEED_MARGIN_SKIP: ReadonlySet<StructureType> = new Set<StructureType>(["fence", "gate"]);

/** Tall weeds / meadow flowers the crew will scythe. */
export function tileLooksWeedy(tile: FarmTile): boolean {
  if (tile.structure || tile.crop || tile.hasDitch) return false;
  if (tile.ground !== "grass" && tile.ground !== "meadow_flower") return false;
  return tile.ground === "meadow_flower" || (tile.wildflower ?? 0) > WEED_WILDFLOWER;
}

/** True when this tile sits beside a tilled bed or a building/machine. */
export function isBesideFarmMargin(state: FarmState, x: number, z: number): boolean {
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      const n = getTile(state, x + dx, z + dz);
      if (!n || !isUnlocked(state, n)) continue;
      if (n.ground === "soil") return true;
      const s = n.structure;
      if (s && !WEED_MARGIN_SKIP.has(s.type)) return true;
    }
  }
  return false;
}

/** Weedy grass beside beds or buildings that farmers will clear. */
export function isClearableWeedTile(state: FarmState, tile: FarmTile): boolean {
  return (
    isUnlocked(state, tile) &&
    tileLooksWeedy(tile) &&
    isBesideFarmMargin(state, tile.x, tile.z)
  );
}

function clearWeedTile(tile: FarmTile): void {
  if (tile.ground === "meadow_flower") tile.ground = "grass";
  tile.wildflower = 0;
  tile.grazed = Math.max(tile.grazed ?? 0, 0.35);
}

/** Is the acting farmer on the tractor with this implement owned? Hitches it for the renderer. */
function useImplement(state: FarmState, farmer: FarmerAgent | undefined, riding: boolean, id: TractorImplementId): boolean {
  if (!riding || !state.inventory.implements?.[id]) return false;
  const driver = farmer ?? state.farmers[0];
  if (driver) driver.hitchedImplement = id;
  return true;
}

/** Botanical Duster: shoo pests off a tile the tractor passes over. */
function dustTile(state: FarmState, tile: FarmTile): void {
  if (!tile.pest) return;
  tile.pest = null;
  state.stats.pestsCleared++;
}

function structureChanged(state: FarmState, before: EnclosureSummary, base: string): string {
  const after = recomputeEnclosures(state);
  const fb = penFeedback(before, after);
  return fb ? `${base} ${fb}` : base;
}

function randomSpotOn(t: FarmTile, rng: () => number): { x: number; z: number } {
  return { x: t.x + 0.3 + rng() * 0.4, z: t.z + 0.3 + rng() * 0.4 };
}

/** Can a new animal of `species` stand on this tile? (Ducks never spawn in the water.) */
function isSpawnableTile(state: FarmState, t: FarmTile | null): t is FarmTile {
  return !!t && isUnlocked(state, t) && !isAnimalBarrier(t);
}

/**
 * Where does a newly bought animal arrive?
 *  1. A closed pen that holds or borders an Animal House assigned to its species.
 *  2. Open ground right beside an Animal House assigned to its species.
 *  3. The largest closed pen.
 *  4. Beside any coop / the barn.
 */
function findSpawnPoint(state: FarmState, species: AnimalSpecies, rng: () => number): { x: number; z: number } {
  const pens = new Map<number, FarmTile[]>();
  for (const t of state.tiles) {
    if (t.enclosureId === null || isAnimalBarrier(t)) continue;
    const list = pens.get(t.enclosureId) ?? [];
    list.push(t);
    pens.set(t.enclosureId, list);
  }
  const assigned = state.tiles.filter((t) => t.structure?.type === "coop" && !t.structure.isPart && coopAccepts(t.structure, species));

  // 1. A pen with a matching Animal House inside or along its wall (largest such pen wins).
  let best: FarmTile[] | null = null;
  for (const [id, list] of pens) {
    if (!assigned.some((c) => c.enclosureId === id || bordersPen(state, c.x, c.z, id))) continue;
    if (!best || list.length > best.length) best = list;
  }
  if (best && best.length > 0) return randomSpotOn(best[Math.floor(rng() * best.length)], rng);

  // 2. Open ground right next to a matching Animal House (anywhere around its full footprint).
  for (const c of assigned) {
    for (const part of buildingTiles(state, c)) {
      for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
        const t = getTile(state, part.x + dx, part.z + dz);
        if (isSpawnableTile(state, t)) return { x: t.x + 0.5, z: t.z + 0.5 };
      }
    }
  }

  // 3. Any closed pen (the largest).
  best = null;
  for (const list of pens.values()) if (!best || list.length > best.length) best = list;
  if (best && best.length > 0) return randomSpotOn(best[Math.floor(rng() * best.length)], rng);

  // 4. Beside the coop / barn.
  const shelter =
    state.tiles.find((t) => t.structure?.type === "coop" && !t.structure.isPart) ??
    state.tiles.find((t) => t.structure?.type === "barn" && !t.structure.isPart);
  const cx = shelter ? shelter.x : 17;
  const cz = shelter ? shelter.z : 17;
  for (let r = 1; r < 6; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const t = getTile(state, cx + dx, cz + dz);
        if (isSpawnableTile(state, t)) return { x: t.x + 0.5, z: t.z + 0.5 };
      }
    }
  }
  return { x: 17.5, z: 17.5 };
}

/* Plans, demolition & crew helpers --------------------------------- */

/** The barn always stays; the last Animal House on the farm stays too. */
const PERMANENT_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>(["barn"]);
let planCounter = 0;

function isMachinery(type: StructureType): type is MachineryId {
  return (MACHINERY_IDS as string[]).includes(type);
}

function coopCount(state: FarmState): number {
  let n = 0;
  // Count buildings by their anchor tile only: a 2×1 Animal House is one house, not two.
  for (const t of state.tiles) if (t.structure?.type === "coop" && !t.structure.isPart) n++;
  return n;
}

/** Is this structure protected from demolition (the barn, or the farm's last Animal House)? */
function isProtectedStructure(state: FarmState, s: StructureInstance): boolean {
  if (PERMANENT_STRUCTURES.has(s.type)) return true;
  return s.type === "coop" && coopCount(state) <= 1;
}

/** Does the tile hold anything a demolish could clear (never the barn / last coop)? */
function hasDemolishable(state: FarmState, tile: FarmTile): boolean {
  if (tile.structure) return !isProtectedStructure(state, tile.structure);
  return tile.ground === "soil" || !!tile.crop || !!tile.pest || !!tile.hasDitch;
}

/** Release any farmer (and the synced player) working on one of these plans. */
function releasePlanTasks(state: FarmState, planIds: ReadonlySet<string> | null): void {
  const matches = (planId: string | undefined) => !!planId && (planIds === null || planIds.has(planId));
  for (const f of state.farmers ?? []) {
    if (!matches(f.activeTask?.planId)) continue;
    f.activeTask = null;
    f.path = [];
    f.working = false;
    f.status = "Tending the farm";
  }
  const p = state.player;
  if (matches(p.activeTask?.planId)) {
    p.activeTask = null;
    p.path = [];
    p.working = false;
  }
  p.taskQueue = p.taskQueue.filter((t) => !matches(t.planId));
}

/** Does a queued building plan (other than one anchored exactly at (x,z), which gets replaced) overlap this footprint? */
function plannedBuildingOverlaps(state: FarmState, x: number, z: number, type: StructureType): boolean {
  const { w, h } = getStructureFootprint(type);
  for (const p of state.plans) {
    if (p.kind !== "place_machinery" || !p.machineryId) continue;
    if (p.x === x && p.z === z) continue;
    const o = getStructureFootprint(p.machineryId);
    if (p.x < x + w && x < p.x + o.w && p.z < z + h && z < p.z + o.h) return true;
  }
  return false;
}

/** A tile the Field tool marked: it carries a till plan or an assigned crop. */
function markedForField(state: FarmState, tile: FarmTile): boolean {
  if (tile.plannedCrop) return true;
  return state.plans.some((p) => p.kind === "till" && p.x === tile.x && p.z === tile.z);
}

function removeTillPlansAt(state: FarmState, x: number, z: number): void {
  const removed = state.plans.filter((p) => p.kind === "till" && p.x === x && p.z === z);
  if (removed.length === 0) return;
  const ids = new Set(removed.map((p) => p.id));
  state.plans = state.plans.filter((p) => !ids.has(p.id));
  releasePlanTasks(state, ids);
}

function removePlansAt(state: FarmState, x: number, z: number): number {
  const removed = state.plans.filter((p) => p.x === x && p.z === z);
  if (removed.length === 0) return 0;
  state.plans = state.plans.filter((p) => !(p.x === x && p.z === z));
  releasePlanTasks(state, new Set(removed.map((p) => p.id)));
  return removed.length;
}

function isFarmerWalkable(state: FarmState, t: FarmTile | null): t is FarmTile {
  if (!t || !isUnlocked(state, t) || t.ground === "water") return false;
  const s = t.structure;
  return !s || (s.type === "gate" && !!s.isOpen) || (s.type === "fence" && !!s.damaged);
}

function findFarmerSpawn(state: FarmState): { x: number; z: number } {
  const cx = Math.floor(FARMER_SPAWN.x);
  const cz = Math.floor(FARMER_SPAWN.z);
  for (let r = 0; r < 10; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const t = getTile(state, cx + dx, cz + dz);
        if (isFarmerWalkable(state, t)) return { x: t.x + (FARMER_SPAWN.x - cx), z: t.z + (FARMER_SPAWN.z - cz) };
      }
    }
  }
  return { ...FARMER_SPAWN };
}

const SPECIES_SOUND: Record<AnimalSpecies, NonNullable<ActionResult["sound"]>> = {
  cow: "cow",
  sheep: "sheep",
  chicken: "chicken",
  duck: "duck",
  pig: "pig",
  goat: "goat",
  horse: "horse",
  goose: "goose",
};

function guestbookId(nowMs: number, n: number): string {
  return `gb-${Math.floor(nowMs).toString(36)}-${n}`;
}

function cleanName(name: string, fallback: string, max: number): string {
  const n = (name ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return n.length > 0 ? n : fallback;
}

/* Warehouse logistics helpers ------------------------------------- */

/** Crops a farmer can grind into feed sacks at the Warehouse. */
export const FEED_CRAFT_CROPS: ReadonlySet<CropId> = new Set<CropId>(["turnip", "carrot", "wheat", "cabbage", "sweet_corn", "potato"]);
/** Grains the windmill grinds into Artisan Flour (wheat first, then sweet corn). */
export const MILL_GRAINS: readonly CropId[] = ["wheat", "sweet_corn"];
/** Feed sacks made from one crop at the Warehouse. */
export const FEED_PER_CRAFTED_CROP = 3;
/** Flour milled from one wheat at the windmill. */
export const FLOUR_PER_WHEAT = 2;
const TROUGH_ACTIVE_MS = 240_000;
const SPRINKLER_ACTIVE_MS = 150_000;
const WINDMILL_ACTIVE_MS = 120_000;
const TRACTOR_ACTIVE_MS = 180_000;
const GUARDIAN_ACTIVE_MS = 300_000;
const LANTERN_ACTIVE_MS = 360_000;
const FISHING_BOOTH_ACTIVE_MS = 180_000;
/** Fed boost a Fishing Booth visit gives every pond fish in range. */
const FISHING_BOOTH_FED_BOOST = 0.85;
/** Weighted wild catch at a Fishing Booth: 55% carp, 32% trout, 13% koi. */
const WILD_CATCH_TABLE: ReadonlyArray<readonly [FishSpecies, number]> = [
  ["carp", 0.55],
  ["trout", 0.32],
  ["koi", 0.13],
];

function rollWildCatch(roll: number): FishSpecies {
  let acc = 0;
  for (const [sp, w] of WILD_CATCH_TABLE) {
    acc += w;
    if (roll < acc) return sp;
  }
  return WILD_CATCH_TABLE[WILD_CATCH_TABLE.length - 1][0];
}

function findFarmer(state: FarmState, farmerId: string | undefined): FarmerAgent | undefined {
  if (!farmerId) return undefined;
  return state.farmers.find((f) => f.id === farmerId);
}

function itemName(id: HarvestItemId): string {
  return HARVEST_ITEMS[id]?.name ?? id;
}

function qualityNote(heirloom: number, fine: number): string {
  const parts: string[] = [];
  if (heirloom > 0) parts.push(`${heirloom} Heirloom`);
  if (fine > 0) parts.push(`${fine} Fine`);
  return `${parts.join(" & ")} at premium prices`;
}

/** Artisan goods crafted outside the workshops (windmill flour). */
function noteArtisanCraft(state: FarmState, qty: number, nowMs: number): void {
  state.stats.artisanCrafted = (state.stats.artisanCrafted ?? 0) + qty;
  advanceWish(state, "craft_artisan", qty, nowMs);
  unlockScrapbook(state, "artisan_kettle", nowMs);
}

/** Store goods in the Warehouse (Fine/Heirloom units are tallied in `inventory.quality`). */
function addHarvest(state: FarmState, id: HarvestItemId, qty: number, quality?: QualityTier): void {
  addToWarehouse(state, id, qty, quality);
}

/**
 * Hand freshly gathered goods to a farmer to carry to the Warehouse.
 * Without a farmer they go straight into stock. Items are never lost: a farmer
 * already holding a different harvest drops it in stock first, and one holding
 * feed or wheat for the mill sends the new goods straight to stock.
 */
function giveHarvest(
  state: FarmState,
  farmer: FarmerAgent | undefined,
  itemId: HarvestItemId,
  qty: number,
  quality: QualityTier = "common",
  isGiant = false
): "carried" | "stored" {
  if (qty <= 0) return "stored";
  if (!farmer) {
    addHarvest(state, itemId, qty, quality);
    return "stored";
  }
  const c = farmer.carrying;
  // Same goods of the same quality simply pile up in the farmer's arms.
  if (c?.kind === "harvest" && c.itemId === itemId && (c.quality ?? "common") === quality && !isGiant && !c.isGiant) {
    c.quantity += qty;
    return "carried";
  }
  if (c && c.kind !== "harvest" && c.quantity > 0) {
    addHarvest(state, itemId, qty, quality);
    return "stored";
  }
  if (c) stashCarry(state, farmer);
  farmer.carrying = {
    kind: "harvest",
    itemId,
    quantity: qty,
    ...(quality !== "common" ? { quality } : {}),
    ...(isGiant ? { isGiant: true } : {}),
  };
  return "carried";
}

/** Use one feed sack: from the farmer's arms first, else straight from Warehouse stock. */
function consumeFeed(state: FarmState, farmer: FarmerAgent | undefined): "carried" | "stock" | null {
  const c = farmer?.carrying;
  if (farmer && c?.kind === "feed" && c.quantity > 0) {
    c.quantity -= 1;
    if (c.quantity <= 0) farmer.carrying = null;
    return "carried";
  }
  if ((state.inventory.feed ?? 0) >= 1) {
    state.inventory.feed -= 1;
    return "stock";
  }
  return null;
}

const NO_FEED = "No feed sacks — buy feed or grind crops into feed at the Warehouse.";

function forTilesInRadius(state: FarmState, cx: number, cz: number, r: number, fn: (t: FarmTile) => void): void {
  forTilesNearFootprint(state, cx, cz, 1, 1, r, fn);
}

/** Visits each unlocked tile within Chebyshev radius `r` of a w×h footprint anchored at (ax, az), once. */
function forTilesNearFootprint(state: FarmState, ax: number, az: number, w: number, h: number, r: number, fn: (t: FarmTile) => void): void {
  for (let z = az - r; z <= az + h - 1 + r; z++) {
    for (let x = ax - r; x <= ax + w - 1 + r; x++) {
      const t = getTile(state, x, z);
      if (t && isUnlocked(state, t)) fn(t);
    }
  }
}

/** Like `landTile`, but resolves any tile of a multi-tile building to its anchor. */
function anchorTile(state: FarmState, x: number, z: number): FarmTile | ActionResult {
  const tile = landTile(state, x, z);
  if (isResult(tile)) return tile;
  const anchor = resolveStructureAnchor(state, tile.x, tile.z) ?? tile;
  return isUnlocked(state, anchor) ? anchor : tile;
}

/** Remove a whole building (anchor + every part tile); returns the anchor's structure. */
function clearBuilding(state: FarmState, anchor: FarmTile): StructureInstance | null {
  const s = anchor.structure;
  for (const t of buildingTiles(state, anchor)) t.structure = null;
  anchor.structure = null;
  return s;
}

/** Season-ledger expense bucket for coins an action spends. */
function expenseKindFor(type: PlayerAction["type"]): "seeds" | "animals" | "buildings" | "crew" {
  switch (type) {
    case "buy_seed":
    case "buy_fish_fry":
    case "set_field_crop":
    case "set_pond_fish":
    case "plant":
    case "stock_fish":
      return "seeds";
    case "buy_animal":
    case "buy_feed":
    case "adopt_companion":
      return "animals";
    case "hire_farmer":
      return "crew";
    default:
      return "buildings";
  }
}

/**
 * Applies one player action, mutating `state`. Every PlayerAction case is
 * handled. Coins earned or spent are booked in the season ledger, and the
 * Farmhouse / village landmark tiers are kept in sync.
 */
export function applyPlayerAction(state: FarmState, action: PlayerAction, nowMs: number = Date.now()): ActionResult {
  ensureFarmStateUpgraded(state);
  const coinsBefore = state.coins;
  const herdBefore = state.animals.length;
  const help = action.type === "village" && action.command.kind === "apply_coop_receipt" &&
    !state.village?.processedCoopOps?.includes(action.command.opId.trim())
    ? Math.min(4, Math.trunc(action.command.harvestBeds ?? 0)) : 0;
  const cleared = clearNatureForPlannedAction(state, action);
  const result = applyPlayerActionInner(state, action, nowMs);
  if (result.ok) {
    // Only the owner can redeem a neighbor's offer. A retried receipt must
    // never pick a second crop, even if a different bed has ripened since.
    if (help > 0) {
      const rng = createRng(hash32(state.seed, nowMs, help));
      let gathered = 0;
      for (const tile of state.tiles) {
        if (!tile.crop || tile.crop.growth < 1 || !isUnlocked(state, tile)) continue;
        const crop = harvestOne(state, tile, rng);
        if (typeof crop === "string") continue;
        addHarvest(state, crop.id, crop.qty, crop.quality);
        advanceWish(state, "harvest_crops", crop.qty, nowMs);
        if (crop.cultivar) noteCultivarHarvest(state, crop.cultivar, nowMs);
        if (crop.quality === "heirloom") unlockScrapbook(state, "first_heirloom", nowMs);
        if (crop.isGiant) state.stats.giantCropsHarvested = (state.stats.giantCropsHarvested ?? 0) + 1;
        if (++gathered >= help) break;
      }
      result.message = `Gathered ${gathered} ripe beds for the warehouse. ${result.message ?? ""}`;
    }
    // A trade or a stray can arrive after the starter pen has been rebuilt.
    // Give new residents the same shelter selection as a shop purchase.
    if ((action.type === "village" || action.type === "chronicle") && state.animals.length > herdBefore) {
      const rng = createRng(hash32(state.seed, nowMs, herdBefore));
      for (const animal of state.animals.slice(herdBefore)) {
        const spot = findSpawnPoint(state, animal.species, rng);
        animal.x = animal.targetX = spot.x;
        animal.z = animal.targetZ = spot.z;
        animal.enclosureId = getTile(state, Math.floor(spot.x), Math.floor(spot.z))?.enclosureId ?? null;
        animal.enclosed = animal.enclosureId !== null;
      }
    }
    afterLivingAction(state, action, nowMs);
    if (action.type !== "sell_harvest" && action.type !== "sell_all_harvest") {
      afterVillageAction(state, action, nowMs);
    }
    afterChronicleAction(state, action, nowMs);
  }
  if (cleared && result.message) result.message = `${cleared} ${result.message}`;
  const delta = state.coins - coinsBefore;
  if (action.type === "chronicle" && result.ok) {
    result.coinsDelta = delta;
    if (delta > 0) {
      state.stats.totalCoinsEarned += delta;
      advanceWish(state, "earn_coins", delta, nowMs);
      recordIncome(state, "orders", delta);
    }
  }
  if (delta < 0) recordExpense(state, expenseKindFor(action.type), -delta);
  else if (
    delta > 0 &&
    (action.type === "sell_harvest" ||
      action.type === "sell_all_harvest" ||
      action.type === "sell_animal" ||
      action.type === "sell_pond_fish")
  ) {
    recordIncome(state, "market", delta);
  }
  // Pumps, ditches & demolitions all reshape the irrigation network.
  if (result.ok) recomputeIrrigation(state, nowMs);
  syncLandmarkTiers(state, nowMs);
  return result;
}

function applyPlayerActionInner(state: FarmState, action: PlayerAction, nowMs: number): ActionResult {
  ensureFarmStateUpgraded(state);
  refreshCrewBuffs(state, nowMs);
  const rng = createRng(hash32(state.seed, Math.floor(nowMs), state.stats.totalHarvested, state.coins));

  switch (action.type) {
    case "living":
      return applyLiving(state, action.command, nowMs);
    case "village":
      return applyVillage(state, action.command, nowMs);
    case "chronicle":
      return applyChronicle(state, action.command, nowMs);
    case "till": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const err = tillOne(tile);
      if (err) return fail(err);
      const { farmer, riding, heading } = resolveDriver(state, action.farmerId);
      const plow = useImplement(state, farmer, riding, "plow");
      const duster = useImplement(state, farmer, riding, "duster");
      const tilled = [tile];
      for (const [x, z] of tractorSwath(riding, tile.x, tile.z, heading)) {
        const t = getTile(state, x, z);
        // The tractor only widens into tiles the player marked as field — never stray grass.
        if (!t || !isUnlocked(state, t) || t.ground === "soil" || !markedForField(state, t)) continue;
        if (!tillOne(t)) {
          tilled.push(t);
          removeTillPlansAt(state, t.x, t.z);
        }
      }
      for (const t of tilled) {
        if (plow) t.fertility = clamp(fertilityOf(t) + PLOW_FERTILITY_BOOST, 0, 1);
        if (duster) dustTile(state, t);
      }
      const extra = tilled.length - 1;
      const plowNote = plow ? " The Moldboard Plow turned rich, fertile loam." : "";
      return {
        ok: true,
        message: (extra > 0 ? `Tractor tilled ${extra + 1} rows of soil!` : "Soil tilled and ready to plant.") + plowNote,
        sound: "till",
      };
    }

    case "plant": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const def = CROP_CATALOG[action.cropId];
      if (!def) return fail("Unknown seed.");
      if (tile.ground !== "soil") return fail("Till the ground before planting.");
      if (tile.crop || hasMysteryPlant(state, tile)) return fail("Something is already growing here.");
      if (tile.structure) return fail("There's something in the way.");
      // Assigned beds (or matching plant plans) quietly top up one seed so the crew keeps sowing.
      if ((state.inventory.seeds[action.cropId] ?? 0) <= 0) {
        const assigned = tile.plannedCrop === action.cropId;
        const planned = (state.plans ?? []).some(
          (p) => p.x === tile.x && p.z === tile.z && p.kind === "plant" && p.cropId === action.cropId
        );
        if ((assigned || planned) && state.coins >= def.seedCost) {
          spend(state, def.seedCost);
          state.inventory.seeds[action.cropId] = (state.inventory.seeds[action.cropId] ?? 0) + 1;
        }
      }
      if ((state.inventory.seeds[action.cropId] ?? 0) <= 0) return fail(`No ${def.name} seeds — buy some at the market.`);
      const { farmer, riding, heading } = resolveDriver(state, action.farmerId);
      const drill = useImplement(state, farmer, riding, "seed_drill");
      const duster = useImplement(state, farmer, riding, "duster");
      const sow = (t: FarmTile) => {
        state.inventory.seeds[action.cropId] -= 1;
        t.crop = { id: action.cropId, plantedAt: nowMs, growth: 0, regrowHarvests: 0, variantSeed: rng(), nibbled: false };
        t.wildflower = 0;
        if (drill) t.moisture = Math.max(t.moisture, SEED_DRILL_MOISTURE);
        if (duster) dustTile(state, t);
      };
      sow(tile);
      // The tractor sows the whole swath of open, tilled beds while seed lasts.
      let rows = 1;
      for (const [x, z] of tractorSwath(riding, tile.x, tile.z, heading)) {
        if ((state.inventory.seeds[action.cropId] ?? 0) <= 0) break;
        const t = getTile(state, x, z);
        if (!t || !isUnlocked(state, t) || t.ground !== "soil" || t.crop || t.structure || hasMysteryPlant(state, t)) continue;
        sow(t);
        rows++;
      }
      const what = rows > 1 ? `${rows} rows of ${def.name}` : def.name;
      return {
        ok: true,
        message: drill ? `Seed Drill sowed ${what} into moist furrows.` : rows > 1 ? `Tractor planted ${what}.` : `Planted ${def.name}.`,
        sound: "plant",
      };
    }

    case "water": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.ground !== "soil") return fail("Water tilled soil and crops.");
      // A can is a stopgap: it soaks a bed to 0.78, while a ditch-fed bed drinks right up to 0.95.
      tile.moisture = Math.max(tile.moisture, handWaterTarget(state, tile));
      return {
        ok: true,
        message: tile.crop ? `Watered the ${cropName(tile.crop.id)}.` : "Soil watered.",
        sound: "water",
      };
    }

    case "harvest": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (!tile.crop && tile.fish) return applyPlayerActionInner(state, { type: "harvest_fish", x: tile.x, z: tile.z, farmerId: action.farmerId }, nowMs);
      const { farmer, riding, heading } = resolveDriver(state, action.farmerId);
      const res = harvestOne(state, tile, rng);
      if (typeof res === "string") return fail(res);
      const reaper = useImplement(state, farmer, riding, "reaper");
      const reap = (r: HarvestedCrop, x: number, z: number) => {
        if (reaper && !r.isGiant) r.quality = reaperQualityBoost(r.quality, hash01(state.seed, x, z, Math.floor(nowMs / 1000), 0x4ea9));
      };
      reap(res, tile.x, tile.z);
      if (useImplement(state, farmer, riding, "duster")) dustTile(state, tile);
      let total = res.qty;
      let primary = res.qty;
      let heirloomHarvested = res.quality === "heirloom";
      for (const [x, z] of tractorSwath(riding, tile.x, tile.z, heading)) {
        const t = getTile(state, x, z);
        if (!t || !isUnlocked(state, t) || !t.crop || t.crop.growth < 1) continue;
        const r = harvestOne(state, t, rng);
        if (typeof r === "string") continue;
        reap(r, t.x, t.z);
        if (r.cultivar) noteCultivarHarvest(state, r.cultivar, nowMs);
        total += r.qty;
        if (r.quality === "heirloom") heirloomHarvested = true;
        if (r.isGiant) state.stats.giantCropsHarvested = (state.stats.giantCropsHarvested ?? 0) + 1;
        // Matching common crops ride along; everything else goes from the tractor hopper straight to the Warehouse.
        if (r.id === res.id && r.quality === res.quality && !r.isGiant && !res.isGiant) primary += r.qty;
        else addHarvest(state, r.id, r.qty, r.quality);
      }
      const where = giveHarvest(state, farmer, res.id, primary, res.quality, res.isGiant);
      awardXp(farmer, "crops", 3);
      advanceWish(state, "harvest_crops", total, nowMs);
      if (heirloomHarvested) unlockScrapbook(state, "first_heirloom", nowMs);
      const tierLabel = res.quality === "heirloom" ? "Heirloom " : res.quality === "fine" ? "Fine " : "";
      let base = `Harvested ${total} ${tierLabel}${cropName(res.id)}${total > res.qty ? " and more" : ""}!`;
      if (res.isGiant) {
        state.stats.giantCropsHarvested = (state.stats.giantCropsHarvested ?? 0) + 1;
        unlockScrapbook(state, "giant_prize", nowMs);
        if (farmer) setChatter(farmer, "What a giant!", nowMs);
        base = `Harvested a GIANT ${cropName(res.id)} — ${total} Heirloom ${cropName(res.id)}!`;
        pushFarmEvent(state, `${farmer?.name ?? "You"} hauled in a Giant ${cropName(res.id)}!`, "success", nowMs, "giant-harvest");
      }
      if (res.cultivar) {
        base = `${noteCultivarHarvest(state, res.cultivar, nowMs)} (${total} Heirloom)`;
        if (farmer) setChatter(farmer, "A rare cultivar!", nowMs);
      }
      return {
        ok: true,
        message: where === "carried" && farmer ? `${base} ${farmer.name} is carrying it to the Warehouse.` : base,
        sound: "harvest",
      };
    }

    case "stock_fish": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const def = FISH_CATALOG[action.species];
      if (!def) return fail("Unknown fish.");
      if (tile.ground !== "water") return fail("Fish fry need pond water.");
      if (tile.fish) return fail("Fish are already growing in this patch of pond.");
      // Standing pond plans (or matching stock plans) top up one fry so restocking keeps going.
      if ((state.inventory.fishFry[action.species] ?? 0) <= 0) {
        const assigned = tile.plannedFish === action.species;
        const planned = (state.plans ?? []).some(
          (p) => p.x === tile.x && p.z === tile.z && p.kind === "stock_fish" && p.fishSpecies === action.species
        );
        if ((assigned || planned) && state.coins >= def.fryCost) {
          spend(state, def.fryCost);
          state.inventory.fishFry[action.species] = (state.inventory.fishFry[action.species] ?? 0) + 1;
        }
      }
      if ((state.inventory.fishFry[action.species] ?? 0) <= 0) return fail(`No ${def.name} fry — buy some at the market.`);
      state.inventory.fishFry[action.species] -= 1;
      tile.fish = { species: action.species, stockedAt: nowMs, growth: 0.05, fedBoost: 0.4, variantSeed: rng() };
      return { ok: true, message: `Released ${def.name} fry into the pond.`, sound: "water" };
    }

    case "harvest_fish": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const fish = tile.fish;
      if (!fish) return fail("No fish swimming here.");
      const def = FISH_CATALOG[fish.species];
      if (fish.growth < 1) return fail(`${def.name} isn't fully grown yet (${Math.floor(fish.growth * 100)}%).`);
      const qty = def.yieldMin + Math.floor(rng() * (def.yieldMax - def.yieldMin + 1));
      tile.fish = null;
      state.stats.totalHarvested += qty;
      const farmer = findFarmer(state, action.farmerId);
      const where = giveHarvest(state, farmer, fish.species, qty);
      awardXp(farmer, "pond", 2);
      advanceWish(state, "grow_fish", qty, nowMs);
      unlockScrapbook(state, "golden_koi_scale", nowMs);
      const base = `Netted ${qty} ${def.name}!`;
      return {
        ok: true,
        message: where === "carried" && farmer ? `${base} ${farmer.name} is carrying the catch to the Warehouse.` : base,
        sound: "harvest",
      };
    }

    case "feed_fish": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (!tile.fish) return fail("No fish to feed here.");
      const used = consumeFeed(state, findFarmer(state, action.farmerId));
      if (!used) return fail(NO_FEED);
      tile.fish.fedBoost = 1;
      return { ok: true, message: `Scattered feed for the ${FISH_CATALOG[tile.fish.species].name}.`, sound: "water" };
    }

    case "fill_trough": {
      const tile = anchorTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const trough = tile.structure;
      if (trough?.type !== "trough") return fail("There's no trough here.");
      const used = consumeFeed(state, findFarmer(state, action.farmerId));
      if (!used) return fail(NO_FEED);
      trough.feedLevel = 1;
      trough.charge = 1;
      trough.lastOperatedAt = nowMs;
      trough.activeUntil = nowMs + TROUGH_ACTIVE_MS;
      const r = MACHINERY_CATALOG.trough.radius;
      for (const a of state.animals) {
        if (Math.abs(Math.floor(a.x) - tile.x) > r || Math.abs(Math.floor(a.z) - tile.z) > r) continue;
        a.happiness = clamp(a.happiness + 4, 0, 100);
      }
      return { ok: true, message: "Refilled the Hay & Water Trough!", sound: "plant" };
    }

    case "feed_animal": {
      const a = state.animals.find((x) => x.id === action.animalId);
      if (!a) return fail("That animal isn't here.");
      const feeder = findFarmer(state, action.farmerId);
      const used = consumeFeed(state, feeder);
      if (!used) return fail(NO_FEED);
      awardXp(feeder, "herd", 1);
      a.hunger = 100;
      a.happiness = clamp(a.happiness + 10, 0, 100);
      return { ok: true, message: `${a.name} munches happily on fresh feed.`, sound: SPECIES_SOUND[a.species] };
    }

    case "deposit_warehouse": {
      const farmer = findFarmer(state, action.farmerId);
      if (!farmer) return fail("That farmer isn't on the farm.");
      const stored = stashCarry(state, farmer);
      if (!stored) return fail(`${farmer.name} has nothing to store.`);
      return { ok: true, message: `${farmer.name} stored ${stored.qty} ${stored.label} in the Warehouse.`, sound: "coin" };
    }

    case "pickup_feed": {
      const farmer = findFarmer(state, action.farmerId);
      if (!farmer) return fail("That farmer isn't on the farm.");
      if (farmer.carrying?.kind === "feed" && farmer.carrying.quantity > 0) {
        return { ok: true, message: `${farmer.name} already has a feed sack.`, sound: "plant" };
      }
      if ((state.inventory.feed ?? 0) < 1) return fail(NO_FEED);
      stashCarry(state, farmer); // drop off any cargo while at the Warehouse
      state.inventory.feed -= 1;
      farmer.carrying = { kind: "feed", quantity: 1 };
      return { ok: true, message: `${farmer.name} shouldered a feed sack from the Warehouse.`, sound: "plant" };
    }

    case "pickup_wheat_for_mill": {
      const farmer = findFarmer(state, action.farmerId);
      if (!farmer) return fail("That farmer isn't on the farm.");
      if (farmer.carrying?.kind === "wheat_to_mill" && farmer.carrying.quantity > 0) {
        return { ok: true, message: `${farmer.name} is already carrying grain to the windmill.`, sound: "plant" };
      }
      stashCarry(state, farmer); // drop off any cargo first (may include wheat)
      const grain = MILL_GRAINS.find(g => state.inventory.harvest[g] > 0);
      const taken = grain && takeFromWarehouse(state, grain, 1, "common");
      if (!taken) return fail("No wheat or sweet corn in the Warehouse to mill.");
      const quality = bestTier(taken);
      farmer.carrying = { kind: "wheat_to_mill", quantity: 1,
        ...(grain === "sweet_corn" ? { grain } : {}), ...(quality === "common" ? {} : { quality }) };
      return { ok: true, message: `${farmer.name} picked up ${grain === "wheat" ? "wheat" : "sweet corn"} for the windmill.`, sound: "plant" };
    }

    case "operate_machine": {
      // Clicking any tile of a multi-tile building works its anchor.
      const tile = anchorTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const { w: fw, h: fh } = footprintOfAnchor(tile);
      const s = tile.structure;
      if (!s || !isMachinery(s.type)) return fail("There's no machine to operate here.");
      const farmer = findFarmer(state, action.farmerId);
      const def = MACHINERY_CATALOG[s.type];
      switch (s.type) {
        case "trough":
          return applyPlayerActionInner(state, { type: "fill_trough", x: tile.x, z: tile.z, farmerId: action.farmerId }, nowMs);
        case "warehouse": {
          s.lastOperatedAt = nowMs;
          if (farmer?.carrying) return applyPlayerActionInner(state, { type: "deposit_warehouse", farmerId: farmer.id }, nowMs);
          const stock = HARVEST_ITEM_IDS.reduce((n, id) => n + (state.inventory.harvest[id] ?? 0), 0);
          return { ok: true, message: `Warehouse tidy: ${stock} goods & ${state.inventory.feed} feed sacks in stock.`, sound: "coin" };
        }
        case "sprinkler": {
          if (!isDitchFedTile(state, tile)) {
            return fail("Connect the Brass Sprinkler to a flowing irrigation ditch before opening the valve.");
          }
          s.charge = 1;
          s.activeUntil = nowMs + SPRINKLER_ACTIVE_MS;
          s.lastOperatedAt = nowMs;
          let watered = 0;
          forTilesInRadius(state, tile.x, tile.z, SPRINKLER_BOOSTED_RADIUS, (t) => {
            if (t.ground !== "soil") return;
            t.moisture = Math.max(t.moisture, 0.95);
            watered++;
          });
          return { ok: true, message: `Opened the ${def.name} valve — misting ${watered} plots in a 7×7 spray!`, sound: "water" };
        }
        case "water_tower": {
          s.charge = 1;
          s.activeUntil = nowMs + TOWER_ACTIVE_MS;
          s.lastOperatedAt = nowMs;
          recomputeIrrigation(state, nowMs);
          return { ok: true, message: "Pumped the Cedar Water Tower to full pressure!", sound: "water" };
        }
        case "windmill": {
          s.charge = 1;
          s.activeUntil = nowMs + WINDMILL_ACTIVE_MS;
          s.lastOperatedAt = nowMs;
          const carried = farmer?.carrying?.kind === "wheat_to_mill" ? farmer.carrying.quantity : 0;
          if (farmer && carried > 0) {
            const flour = carried * FLOUR_PER_WHEAT;
            farmer.carrying = { kind: "harvest", itemId: "flour", quantity: flour };
            noteArtisanCraft(state, flour, nowMs);
            awardXp(farmer, "artisan", 2);
            pushFarmEvent(state, `${farmer.name} milled ${flour} Artisan Flour at the windmill!`, "success", nowMs, "mill");
            return { ok: true, message: `${farmer.name} milled ${flour} Artisan Flour — off to the Warehouse!`, sound: "harvest" };
          }
          const grain = farmer ? undefined : MILL_GRAINS.find((g) => takeFromWarehouse(state, g, 1, "common"));
          if (grain) {
            addHarvest(state, "flour", FLOUR_PER_WHEAT);
            noteArtisanCraft(state, FLOUR_PER_WHEAT, nowMs);
            return { ok: true, message: `Milled ${FLOUR_PER_WHEAT} Artisan Flour from fresh ${grain === "wheat" ? "wheat" : "sweet corn"}!`, sound: "harvest" };
          }
          return { ok: true, message: "Tuned the windmill sails: +35% growth for nearby crops.", sound: "harvest" };
        }
        case "tractor": {
          s.lastOperatedAt = nowMs;
          s.activeUntil = nowMs + TRACTOR_ACTIVE_MS;
          const driver = farmer ?? state.farmers[0];
          const alreadyRiding = driver ? driver.ridingTractor : state.player.ridingTractor;
          if (alreadyRiding) {
            // Same driver parks — leave the machine under their boots, not back at the old pad.
            if (driver) {
              driver.ridingTractor = false;
              driver.hitchedImplement = null;
              if (driver === state.farmers[0]) state.player.ridingTractor = false;
              relocateParkedTractor(state, driver.x, driver.z);
            } else {
              state.player.ridingTractor = false;
              relocateParkedTractor(state, state.player.x, state.player.z);
            }
            const who = driver?.name ?? "You";
            return { ok: true, message: `${who} parked the ${def.name}.`, sound: "till" };
          }
          // Only one rider — clear anyone else before boarding.
          for (const crew of state.farmers) {
            crew.ridingTractor = false;
            crew.hitchedImplement = null;
          }
          state.player.ridingTractor = false;
          // Climb into the seat: the driver now sits on the pad, not beside it on a bed or pen edge.
          const seat = driver ?? state.player;
          seat.x = tile.x + 0.5;
          seat.z = tile.z + 0.5;
          if (driver) {
            driver.ridingTractor = true;
            if (driver === state.farmers[0]) state.player.ridingTractor = true;
          } else {
            state.player.ridingTractor = true;
          }
          const who = driver?.name ?? "You";
          return {
            ok: true,
            message: `${who} boarded the ${def.name} — tilling & harvesting wider swaths!`,
            sound: "till",
          };
        }
        case "scarecrow":
        case "ladybug_box":
        case "owl_perch": {
          s.charge = 1;
          s.activeUntil = nowMs + GUARDIAN_ACTIVE_MS;
          s.lastOperatedAt = nowMs;
          let cleared = 0;
          forTilesInRadius(state, tile.x, tile.z, def.radius + GUARDIAN_BOOST_RADIUS, (t) => {
            if (!t.pest) return;
            t.pest = null;
            cleared++;
          });
          state.stats.pestsCleared += cleared;
          const tail = cleared > 0 ? ` Cleared ${cleared} pest${cleared === 1 ? "" : "s"}!` : "";
          return { ok: true, message: `Tended the ${def.name} — wider protection for a while.${tail}`, sound: "spray" };
        }
        case "coop": {
          s.lastOperatedAt = nowMs;
          const welcomed = coopSpecies(s);
          let cheered = 0;
          for (const a of state.animals) {
            if (!welcomed.includes(a.species) || Math.hypot(a.x - (tile.x + fw / 2), a.z - (tile.z + fh / 2)) > def.radius + 2) continue;
            a.happiness = clamp(a.happiness + 3, 0, 100);
            cheered++;
          }
          const who = welcomed.length === 0 ? "no one yet" : welcomed.map((sp) => ANIMAL_CATALOG[sp].name).join(", ");
          return { ok: true, message: `Fresh straw in the Animal House (home to ${who}) — ${cheered} residents perk up.`, sound: "fence" };
        }
        case "fishing_booth": {
          s.charge = 1;
          s.activeUntil = nowMs + FISHING_BOOTH_ACTIVE_MS;
          s.lastOperatedAt = nowMs;
          const r = def.radius;
          let pond = false;
          let fed = 0;
          forTilesNearFootprint(state, tile.x, tile.z, fw, fh, r, (t) => {
            if (t.ground !== "water") return;
            pond = true;
            if (!t.fish) return;
            t.fish.fedBoost = Math.max(t.fish.fedBoost ?? 0, FISHING_BOOTH_FED_BOOST);
            fed++;
          });
          if (!pond) {
            return {
              ok: true,
              message: `Tended the ${def.name} gear — place a Fishing Booth within ${r} tiles of pond water to fish!`,
              sound: "water",
            };
          }
          const caught = rollWildCatch(rng());
          const fishName = FISH_CATALOG[caught].name;
          const where = giveHarvest(state, farmer, caught, 1);
          state.stats.totalHarvested += 1;
          awardXp(farmer, "pond", 1);
          advanceWish(state, "grow_fish", 1, nowMs);
          const who = farmer?.name ?? "You";
          pushFarmEvent(state, `${who} caught a fresh ${fishName} at the Fishing Booth!`, "success", nowMs, "fishing_booth");
          const fedNote = fed > 0 ? ` Fed ${fed} pond fish nearby.` : "";
          const tail = where === "carried" ? " Off to the Warehouse!" : " Stored in the Warehouse.";
          return { ok: true, message: `${who} caught a fresh ${fishName} at the Fishing Booth!${tail}${fedNote}`, sound: "harvest" };
        }
        case "greenhouse": {
          s.charge = 1;
          s.activeUntil = nowMs + GREENHOUSE_ACTIVE_MS;
          s.lastOperatedAt = nowMs;
          let misted = 0;
          forTilesNearFootprint(state, tile.x, tile.z, fw, fh, GREENHOUSE_RADIUS, (t) => {
            if (t.ground !== "soil") return;
            t.moisture = Math.max(t.moisture, 0.8);
            misted++;
          });
          awardXp(farmer, "crops", 1);
          return { ok: true, message: `Vented & misted the ${def.name} — ${misted} beds bask in Conservatory Warmth (+15%)!`, sound: "water" };
        }
        case "beehive": {
          s.lastOperatedAt = nowMs;
          if ((s.honeyProgress ?? 0) >= 1) {
            return applyPlayerActionInner(state, { type: "collect_honey", x: tile.x, z: tile.z, farmerId: action.farmerId }, nowMs);
          }
          return { ok: true, message: `The bees are busy — honey is ${Math.floor((s.honeyProgress ?? 0) * 100)}% full.`, sound: "plant" };
        }
        case "compost_bin": {
          s.lastOperatedAt = nowMs;
          if ((s.compostCharge ?? 0) >= COMPOST_APPLY_COST) {
            // Spread onto the most tired soil bed nearby.
            let target: FarmTile | null = null;
            forTilesInRadius(state, tile.x, tile.z, def.radius, (t) => {
              if (t.ground !== "soil" || t.structure) return;
              if (fertilityOf(t) >= 1) return;
              if (!target || fertilityOf(t) < fertilityOf(target)) target = t;
            });
            const best = target as FarmTile | null;
            if (best) {
              return applyPlayerActionInner(
                state,
                { type: "apply_compost", binX: tile.x, binZ: tile.z, targetX: best.x, targetZ: best.z, farmerId: action.farmerId },
                nowMs
              );
            }
          }
          s.compostCharge = Math.min(1, (s.compostCharge ?? 0) + 0.05);
          return { ok: true, message: `Turned the ${def.name} — compost is ${Math.floor((s.compostCharge ?? 0) * 100)}% cured.`, sound: "plant" };
        }
        case "lantern": {
          s.charge = 1;
          s.activeUntil = nowMs + LANTERN_ACTIVE_MS;
          s.lastOperatedAt = nowMs;
          return { ok: true, message: "Trimmed the wick — the lantern glows warm and golden.", sound: "coin" };
        }
        case "preserves_kitchen":
        case "creamery":
        case "smokehouse":
          return tendWorkshop(state, tile, farmer, nowMs);
        case "farm_stand": {
          s.lastOperatedAt = nowMs;
          const stock = HARVEST_ITEM_IDS.reduce((n, id) => n + (state.inventory.harvest[id] ?? 0), 0);
          return {
            ok: true,
            message:
              stock > 0
                ? `Tidied the ${def.name} — ${stock} Warehouse goods on display for strolling villagers (+15%).`
                : `Swept the ${def.name} — stock the Warehouse so villagers have something to buy!`,
            sound: "coin",
          };
        }
        case "bench": {
          if (farmer) return restAtBench(state, farmer, tile.x, tile.z, nowMs);
          return { ok: true, message: `The ${def.name} waits for a weary farmhand.`, sound: "coin" };
        }
        default:
          return fail("That machine can't be operated.");
      }
    }

    case "place_fence": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.ground === "water") return fail("Fences can't go in the pond.");
      if (tile.structure) return fail("Something is already built here.");
      if (tile.crop || hasMysteryPlant(state, tile)) return fail("Harvest or clear the crop first.");
      const occupant = animalAt(state, tile.x, tile.z);
      if (occupant) return fail(`${occupant.name} is standing there!`);
      if (!spend(state, FENCE_COST)) return fail(`A fence post costs ${FENCE_COST} coins.`);
      const before = snapshotEnclosure(state);
      tile.structure = { type: "fence", placedAt: nowMs, damaged: false, variantSeed: rng() };
      return { ok: true, message: structureChanged(state, before, "Fence post placed."), sound: "fence", coinsDelta: -FENCE_COST };
    }

    case "place_gate": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.ground === "water") return fail("Gates can't go in the pond.");
      if (tile.crop || hasMysteryPlant(state, tile)) return fail("Harvest or clear the crop first.");
      if (tile.structure && tile.structure.type !== "fence") return fail("Something is already built here.");
      const occupant = animalAt(state, tile.x, tile.z);
      if (occupant) return fail(`${occupant.name} is standing there!`);
      if (!spend(state, GATE_COST)) return fail(`A gate costs ${GATE_COST} coins.`);
      const before = snapshotEnclosure(state);
      tile.structure = { type: "gate", placedAt: nowMs, isOpen: false, variantSeed: rng() };
      return { ok: true, message: structureChanged(state, before, "Gate installed (closed)."), sound: "gate", coinsDelta: -GATE_COST };
    }

    case "toggle_gate": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.structure?.type !== "gate") return fail("There's no gate here.");
      const before = snapshotEnclosure(state);
      tile.structure.isOpen = !tile.structure.isOpen;
      const base = tile.structure.isOpen ? "Gate opened." : "Gate closed.";
      let msg = structureChanged(state, before, base);
      if (tile.structure.isOpen && !msg.includes("animals may wander")) msg += " Animals may wander out!";
      return { ok: true, message: msg, sound: "gate" };
    }

    case "repair_fence": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.structure?.type !== "fence") return fail("There's no fence here.");
      if (!tile.structure.damaged) return fail("This fence is sturdy already.");
      if (!spend(state, FENCE_REPAIR_COST)) return fail(`Repairs cost ${FENCE_REPAIR_COST} coins.`);
      const before = snapshotEnclosure(state);
      tile.structure.damaged = false;
      return { ok: true, message: structureChanged(state, before, "Fence post repaired."), sound: "fence", coinsDelta: -FENCE_REPAIR_COST };
    }

    case "remove_structure": {
      const tile = anchorTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const s = tile.structure;
      if (!s) {
        if (tile.crop) {
          const name = cropName(tile.crop.id);
          tile.crop = null;
          tile.pest = null;
          return { ok: true, message: `Uprooted the ${name}.`, sound: "till" };
        }
        return fail("Nothing to remove here.");
      }
      if (s.type === "barn") return fail("The barn is a permanent farm landmark.");
      if (s.type === "coop" && coopCount(state) <= 1) return fail("Your last Animal House is a permanent farm landmark.");
      const before = snapshotEnclosure(state);
      packWorkshop(state, tile, nowMs);
      clearBuilding(state, tile);
      let base: string;
      if ((MACHINERY_IDS as string[]).includes(s.type)) {
        const id = s.type as MachineryId;
        state.inventory.machinery[id] = (state.inventory.machinery[id] ?? 0) + 1;
        base = `${MACHINERY_CATALOG[id].name} packed back into storage.`;
      } else if (s.type === "wild_tree") base = "Cleared the wild tree.";
      else if (s.type === "rock") base = "Hauled the rock away.";
      else if (s.type === "hedgerow") {
        const refund = Math.floor(HEDGEROW_COST / 2);
        earn(state, refund, nowMs);
        base = `Grubbed up the hedgerow (+${refund} coins).`;
      } else base = s.type === "gate" ? "Gate removed." : "Fence post removed.";
      return { ok: true, message: structureChanged(state, before, base), sound: s.type === "gate" ? "gate" : "fence" };
    }

    case "demolish": {
      // Any tile of a multi-tile building demolishes the whole footprint (refunded once).
      const tile = anchorTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const s = tile.structure;
      if (s && PERMANENT_STRUCTURES.has(s.type)) return fail("The farmhouse and coop stay put.");
      if (s && isProtectedStructure(state, s)) return fail("Keep at least one Animal House on the farm.");
      if (s) {
        const before = snapshotEnclosure(state);
        packWorkshop(state, tile, nowMs);
        clearBuilding(state, tile);
        let base: string;
        if (isMachinery(s.type)) {
          state.inventory.machinery[s.type] = (state.inventory.machinery[s.type] ?? 0) + 1;
          base = `${MACHINERY_CATALOG[s.type].name} packed back into storage.`;
        } else if (s.type === "wild_tree") base = "Cleared the wild tree.";
        else if (s.type === "rock") base = "Hauled the rock away.";
        else if (s.type === "hedgerow") {
          const refund = Math.floor(HEDGEROW_COST / 2);
          earn(state, refund, nowMs);
          base = `Grubbed up the hedgerow (+${refund} coins).`;
          return { ok: true, message: structureChanged(state, before, base), sound: "till", coinsDelta: refund };
        } else base = s.type === "gate" ? "Gate taken down." : "Fence post taken down.";
        return { ok: true, message: structureChanged(state, before, base), sound: "fence" };
      }
      if (tile.hasDitch) {
        const refund = Math.floor(DITCH_COST / 2);
        tile.hasDitch = false;
        delete tile.ditchWet;
        delete tile.ditchClogged;
        earn(state, refund, nowMs);
        recomputeIrrigation(state, nowMs);
        return { ok: true, message: `Filled in the irrigation ditch (+${refund} coins).`, sound: "till", coinsDelta: refund };
      }
      if (hasMysteryPlant(state, tile)) return fail("Pick the rare bloom in Journal → Stories first.");
      if (tile.crop || tile.ground === "soil" || tile.pest) {
        tile.crop = null;
        tile.pest = null;
        if (tile.ground === "soil") {
          tile.ground = "grass";
          tile.moisture = 0.25;
          tile.plannedCrop = null;
        }
        return { ok: true, message: "Cleared plot back to meadow.", sound: "till" };
      }
      return fail("Nothing to demolish here.");
    }

    case "add_plans": {
      let added = 0;
      let cancelled = 0;
      let pendingCostHint: string | null = null;
      for (const raw of action.plans ?? []) {
        let x = Math.floor(raw.x);
        let z = Math.floor(raw.z);
        let tile = getTile(state, x, z);
        if (!tile || !isUnlocked(state, tile)) continue;
        if (hasMysteryPlant(state, tile) && raw.kind !== "water") continue;
        // Demolish / operate plans on any tile of a multi-tile building target its anchor.
        if ((raw.kind === "demolish" || raw.kind === "operate_machine") && tile.structure?.isPart) {
          const anchor = resolveStructureAnchor(state, x, z);
          if (anchor && anchor !== tile && isUnlocked(state, anchor)) {
            tile = anchor;
            x = anchor.x;
            z = anchor.z;
          }
        }
        // Rocks / wild trees under a planned build don't block it — the crew clears them on arrival.
        const lifted = natureUnderPlan(state, raw.kind, x, z, raw.machineryId);
        const liftedStructures = lifted.map((t) => t.structure);
        for (const t of lifted) t.structure = null;
        try {
        if (raw.kind === "stock_fish") {
          // Fry only go into open pond water.
          if (tile.ground !== "water" || tile.fish) continue;
          if (raw.fishSpecies && !FISH_CATALOG[raw.fishSpecies]) continue;
        } else if (raw.kind === "fill_pond") {
          if (fillPondBlocker(state, tile)) continue;
        } else if (raw.kind === "harvest" && tile.ground === "water") {
          if (!tile.fish || tile.fish.growth < 0.999) continue;
        } else if (tile.ground === "water") {
          continue;
        }
        if (raw.kind === "operate_machine" && !(tile.structure && isMachinery(tile.structure.type))) continue;
        const hasPlan = state.plans.some((p) => p.x === x && p.z === z);
        if (raw.kind === "demolish") {
          if (hasPlan) {
            removePlansAt(state, x, z);
            cancelled++;
            continue;
          }
          if (!hasDemolishable(state, tile)) continue;
        }
        if (raw.kind === "plant" && raw.cropId && !CROP_CATALOG[raw.cropId]) continue;
        if (raw.kind === "ditch" && ditchBlocker(state, tile)) continue;
        if (raw.kind === "dig_pond" && digPondBlocker(state, tile)) continue;
        if (raw.kind === "hedgerow" && hedgerowBlocker(state, tile)) continue;
        if (raw.kind === "place_machinery") {
          if (!raw.machineryId || !MACHINERY_CATALOG[raw.machineryId]) continue;
          // Every footprint tile must be free now, and no other queued building may overlap it.
          if (!canPlaceStructureAt(state, x, z, raw.machineryId)) continue;
          if (plannedBuildingOverlaps(state, x, z, raw.machineryId)) continue;
          const def = MACHINERY_CATALOG[raw.machineryId];
          if ((state.inventory.machinery[raw.machineryId] ?? 0) <= 0 && state.coins < def.cost) {
            pendingCostHint = `Planned ${def.name} — farmers will build it once you have ${def.cost} coins.`;
          }
        }
        } finally {
          lifted.forEach((t, i) => { t.structure = liftedStructures[i]; });
        }
        removePlansAt(state, x, z);
        const plan: FarmPlan = {
          id: `plan-${Math.floor(nowMs).toString(36)}-${(planCounter = (planCounter + 1) % 1_000_000).toString(36)}-${Math.floor(rng() * 1e6).toString(36)}`,
          kind: raw.kind,
          x,
          z,
          createdAt: nowMs,
          claimedByFarmerId: null,
        };
        if (raw.cropId) plan.cropId = raw.cropId;
        if (raw.machineryId) plan.machineryId = raw.machineryId;
        if (raw.fishSpecies) plan.fishSpecies = raw.fishSpecies;
        state.plans.push(plan);
        added++;
      }
      if (added === 0 && cancelled === 0) return fail("No valid spots for those plans.");
      // Top up seeds / fry so every named plant & stock plan can actually run.
      const seedNeed = new Map<CropId, number>();
      const fryNeed = new Map<FishSpecies, number>();
      for (const p of state.plans) {
        if (p.kind === "plant" && p.cropId) seedNeed.set(p.cropId, (seedNeed.get(p.cropId) ?? 0) + 1);
        if (p.kind === "stock_fish" && p.fishSpecies) fryNeed.set(p.fishSpecies, (fryNeed.get(p.fishSpecies) ?? 0) + 1);
      }
      let autoBought = 0;
      for (const [cropId, need] of seedNeed) {
        const def = CROP_CATALOG[cropId];
        if (!def) continue;
        const have = state.inventory.seeds[cropId] ?? 0;
        const short = Math.max(0, need - have);
        const buy = def.seedCost > 0 ? Math.min(short, Math.floor(state.coins / def.seedCost)) : 0;
        if (buy <= 0) continue;
        spend(state, def.seedCost * buy);
        state.inventory.seeds[cropId] = have + buy;
        autoBought += buy;
      }
      for (const [species, need] of fryNeed) {
        const def = FISH_CATALOG[species];
        if (!def) continue;
        const have = state.inventory.fishFry[species] ?? 0;
        const short = Math.max(0, need - have);
        const buy = def.fryCost > 0 ? Math.min(short, Math.floor(state.coins / def.fryCost)) : 0;
        if (buy <= 0) continue;
        spend(state, def.fryCost * buy);
        state.inventory.fishFry[species] = have + buy;
        autoBought += buy;
      }
      if (pendingCostHint && added === 1 && cancelled === 0 && autoBought === 0) {
        return { ok: true, message: pendingCostHint, sound: "plant" };
      }
      const parts: string[] = [];
      if (added > 0) parts.push(`Added ${added} plan${added === 1 ? "" : "s"} for your farm crew.`);
      if (cancelled > 0) parts.push(`Cancelled ${cancelled} unbuilt plan${cancelled === 1 ? "" : "s"}.`);
      if (autoBought > 0) parts.push(`Auto-bought supplies for the queue.`);
      return {
        ok: true,
        message: parts.join(" "),
        sound: autoBought > 0 ? "coin" : cancelled > 0 && added === 0 ? "fence" : "plant",
      };
    }

    case "cancel_plan": {
      const removed = removePlansAt(state, Math.floor(action.x), Math.floor(action.z));
      if (removed === 0) return fail("There's no plan on that spot.");
      return { ok: true, message: "Plan cancelled." };
    }

    case "clear_all_plans": {
      const count = state.plans.length;
      state.plans = [];
      releasePlanTasks(state, null);
      return { ok: true, message: count > 0 ? `Cleared ${count} plan${count === 1 ? "" : "s"}.` : "No plans to clear." };
    }

    case "hire_farmer": {
      const count = state.farmers.length;
      const cost = getNextFarmerHireCost(count);
      // After a walkout, rehire the first roster hand who isn't on the crew (never a duplicate).
      const onCrew = new Set(state.farmers.map((f) => f.name));
      const rosterIndex = FARMER_ROSTER.findIndex((e, i) => i > 0 && !onCrew.has(e.name));
      const entry = rosterIndex > 0 ? FARMER_ROSTER[rosterIndex] : undefined;
      if (cost === null || !entry) return fail("Your farm crew is full!");
      if (!spend(state, cost)) return fail(`Hiring ${entry.name} costs ${cost} coins.`);
      const spot = findFarmerSpawn(state);
      const farmer = makeFarmer(rosterIndex, spot.x, spot.z);
      farmer.nextPaydayAt = nowMs + FARMER_PAY_PERIOD_MS;
      farmer.missedPaydays = 0;
      state.farmers.push(farmer);
      const wage = farmerWageCoins(rosterIndex);
      pushFarmEvent(state, `${entry.name} joined your farm crew! Wage: ${wage} coins every payday.`, "success", nowMs, "hire");
      return { ok: true, message: `${entry.name} joined your farm crew! (${wage} coins per payday)`, sound: "expand", coinsDelta: -cost };
    }

    case "place_machinery": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const def = MACHINERY_CATALOG[action.machineryId];
      if (!def) return fail("Unknown machinery.");
      // Validate every tile of the building's w×h footprint.
      const blocker = footprintBlocker(state, tile.x, tile.z, action.machineryId);
      if (blocker) return fail(blocker);
      if (action.machineryId === "tractor" && tile.ground === "soil") return fail("Park the tractor off tilled fields so crops stay safe.");
      // Spend owned stock first; otherwise build directly with coins.
      let coinsDelta = 0;
      if ((state.inventory.machinery[action.machineryId] ?? 0) > 0) {
        state.inventory.machinery[action.machineryId] -= 1;
      } else if (spend(state, def.cost)) {
        coinsDelta = -def.cost;
      } else {
        return fail(`${def.name} costs ${def.cost} coins.`);
      }
      if (action.machineryId === "tractor" && state.inventory.machinery.tractor <= 0) {
        state.player.ridingTractor = false;
        if (state.farmers[0]) state.farmers[0].ridingTractor = false;
      }
      const extra: Partial<StructureInstance> = {};
      const rental = state.village?.activeRentals?.find((r) =>
        r.machineryId === action.machineryId && !state.tiles.some((t) => t.structure?.rentalId === r.id));
      if (rental && coinsDelta === 0) extra.rentalId = rental.id;
      if (action.machineryId === "coop") extra.assignedSpecies = [...DEFAULT_COOP_SPECIES];
      if (isWorkshopType(action.machineryId)) extra.batchState = "idle";
      if (action.machineryId === "water_tower") extra.charge = 1;
      if (action.machineryId === "beehive") {
        extra.honeyProgress = 0;
        extra.honeyVariety = honeyVarietyFor(scanHiveBlooms(state, tile.x, tile.z));
      }
      if (action.machineryId === "compost_bin") extra.compostCharge = 0;
      const { w, h } = getStructureFootprint(action.machineryId);
      for (const p of getFootprintTiles(tile.x, tile.z, w, h)) {
        const t = getTile(state, p.x, p.z)!;
        if (t.ground === "meadow_flower") t.wildflower = Math.min(t.wildflower, 0.4);
      }
      stampStructure(state, tile.x, tile.z, action.machineryId, extra, nowMs, rng);
      // Nudges any animal standing inside the new footprint onto open ground nearby.
      recomputeEnclosures(state);
      advanceWish(state, "build_structure", 1, nowMs);
      if (coinsDelta !== 0) {
        return { ok: true, message: `Built a ${def.name} for ${def.cost} coins.`, sound: "fence", coinsDelta };
      }
      return { ok: true, message: `${def.name} placed.`, sound: "fence" };
    }

    case "spray_pest": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (!tile.pest) return fail("No pests here.");
      if (!spend(state, SPRAY_COST)) return fail(`Organic spray costs ${SPRAY_COST} coins.`);
      const type = tile.pest.type;
      tile.pest = null;
      state.stats.pestsCleared++;
      const label = type === "crow" ? "Shooed the crow away" : type === "aphids" ? "Cleared the aphids" : "Relocated the slugs";
      return { ok: true, message: `${label} with organic neem spray.`, sound: "spray", coinsDelta: -SPRAY_COST };
    }

    case "set_field_crop": {
      const crop = action.crop === "anything" || CROP_IDS.includes(action.crop) ? action.crop : "anything";
      let updated = 0;
      for (const pt of action.tiles) {
        const tile = getTile(state, Math.floor(pt.x), Math.floor(pt.z));
        if (!tile || !isUnlocked(state, tile) || tile.ground === "water") continue;
        tile.plannedCrop = crop;
        updated++;
      }
      if (updated === 0) return fail("Select unlocked farm tiles to assign a crop plan.");
      const label = crop === "anything" ? "Anything" : cropName(crop);
      let boughtNote = "";
      let coinsDelta = 0;
      if (crop !== "anything") {
        const def = CROP_CATALOG[crop];
        const have = state.inventory.seeds[crop] ?? 0;
        const short = Math.max(0, updated - have);
        const affordable = def.seedCost > 0 ? Math.min(short, Math.floor(state.coins / def.seedCost)) : 0;
        if (affordable > 0) {
          const cost = def.seedCost * affordable;
          spend(state, cost);
          state.inventory.seeds[crop] = have + affordable;
          coinsDelta = -cost;
          boughtNote = ` Bought ${affordable} ${def.name} seed${affordable === 1 ? "" : "s"} (−${cost}c).`;
        } else if (short > 0) {
          boughtNote = ` Need ${short} more ${def.name} seed${short === 1 ? "" : "s"} — visit the market when you can.`;
        }
      }
      return {
        ok: true,
        message: `Assigned ${updated} field plot${updated === 1 ? "" : "s"} to grow ${label}.${boughtNote}`,
        sound: coinsDelta < 0 ? "coin" : "plant",
        coinsDelta: coinsDelta || undefined,
      };
    }

    case "set_pond_fish": {
      const species = action.species && FISH_CATALOG[action.species] ? action.species : null;
      let updated = 0;
      let empty = 0;
      for (const pt of action.tiles) {
        const tile = getTile(state, Math.floor(pt.x), Math.floor(pt.z));
        if (!tile || !isUnlocked(state, tile) || tile.ground !== "water") continue;
        tile.plannedFish = species;
        updated++;
        if (!tile.fish) empty++;
      }
      if (updated === 0) return fail("Select unlocked pond tiles to assign a fish plan.");
      if (!species) {
        return {
          ok: true,
          message: `Cleared the fish plan on ${updated} pond tile${updated === 1 ? "" : "s"}.`,
          sound: "water",
        };
      }
      const def = FISH_CATALOG[species];
      const have = state.inventory.fishFry[species] ?? 0;
      const short = Math.max(0, empty - have);
      const affordable = def.fryCost > 0 ? Math.min(short, Math.floor(state.coins / def.fryCost)) : 0;
      let boughtNote = "";
      let coinsDelta = 0;
      if (affordable > 0) {
        const cost = def.fryCost * affordable;
        spend(state, cost);
        state.inventory.fishFry[species] = have + affordable;
        coinsDelta = -cost;
        boughtNote = ` Bought ${affordable} ${def.name} fry (−${cost}c).`;
      } else if (short > 0) {
        boughtNote = ` Need ${short} more ${def.name} fry — visit the market when you can.`;
      }
      return {
        ok: true,
        message: `Assigned ${updated} pond tile${updated === 1 ? "" : "s"} to raise ${def.name}.${boughtNote}`,
        sound: coinsDelta < 0 ? "coin" : "water",
        coinsDelta: coinsDelta || undefined,
      };
    }

    case "interact_animal": {
      const a = state.animals.find((x) => x.id === action.animalId);
      if (!a) return fail("That animal isn't here.");
      const def = ANIMAL_CATALOG[a.species];
      const parts: string[] = [];
      if (a.productReady && def.productId && canAnimalGiveProduct(a)) {
        const collector = findFarmer(state, action.farmerId);
        // Lineage traits (Rich Milk, Fluffy, Golden Clutch) favour Fine & Heirloom goods.
        const quality = rollAnimalProductQuality(a, hash01(state.seed, Math.floor(nowMs / 1000), Math.floor(a.variantSeed * 1e6), 0x9e11));
        giveHarvest(state, collector, def.productId, 1, quality);
        awardXp(collector, "herd", 2);
        a.productReady = false;
        a.productProgress = 0;
        state.stats.animalsCollected++;
        const tier = quality === "heirloom" ? "Heirloom " : quality === "fine" ? "Fine " : "";
        parts.push(`Collected ${tier}${def.productName} from ${a.name}!`);
        pushFarmEvent(state, `${a.name} gave you ${def.productName}!`, "success", nowMs, "collect");
      }
      const recentlyPet = nowMs - a.lastPetAt < 30_000;
      a.happiness = clamp(a.happiness + (recentlyPet ? 2 : 8), 0, 100);
      a.lastPetAt = nowMs;
      parts.push(`${a.name} ${recentlyPet ? "nuzzles you again" : "loves the pets"} (♥ ${Math.round(a.happiness)}).`);
      return { ok: true, message: parts.join(" "), sound: SPECIES_SOUND[a.species] };
    }

    case "herd_bell": {
      const answered = ringHerdBell(state, action.x, action.z);
      if (answered.length === 0) return { ok: true, message: "The bell rings out — no wandering animals nearby.", sound: "bell" };
      const names = answered.map((a) => a.name).join(", ");
      return { ok: true, message: `${names} ${answered.length === 1 ? "is" : "are"} following you — lead them home and close the gate!`, sound: "bell" };
    }

    case "auto_interact": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const { x, z } = tile;
      if (tile.pest) return applyPlayerActionInner(state, { type: "spray_pest", x, z }, nowMs);
      if (tile.structure?.type === "gate") return applyPlayerActionInner(state, { type: "toggle_gate", x, z }, nowMs);
      if (tile.structure?.type === "fence" && tile.structure.damaged) return applyPlayerActionInner(state, { type: "repair_fence", x, z }, nowMs);
      if (tile.crop && tile.crop.growth >= 1) return applyPlayerActionInner(state, { type: "harvest", x, z }, nowMs);
      if (tile.fish && tile.fish.growth >= 1) return applyPlayerActionInner(state, { type: "harvest_fish", x, z }, nowMs);
      const ready = state.animals.find((a) => a.productReady && Math.floor(a.x) === x && Math.floor(a.z) === z);
      if (ready) return applyPlayerActionInner(state, { type: "interact_animal", animalId: ready.id }, nowMs);
      if (tile.crop) {
        if (tile.moisture <= WATERED_THRESHOLD || tile.moisture < handWaterTarget(state, tile)) return applyPlayerActionInner(state, { type: "water", x, z }, nowMs);
        return { ok: true, message: `${cropName(tile.crop.id)} is growing happily (${Math.floor(tile.crop.growth * 100)}%).` };
      }
      if (tile.ground === "soil" && !tile.structure) {
        const pref = action.preferredCropId;
        const cropId =
          pref && (state.inventory.seeds[pref] ?? 0) > 0 ? pref : CROP_IDS.find((id) => (state.inventory.seeds[id] ?? 0) > 0);
        if (!cropId) return fail("You're out of seeds — visit the market.");
        return applyPlayerActionInner(state, { type: "plant", x, z, cropId }, nowMs);
      }
      if ((tile.ground === "grass" || tile.ground === "meadow_flower") && !tile.structure) {
        return applyPlayerActionInner(state, { type: "till", x, z }, nowMs);
      }
      if (tile.structure && isMachinery(tile.structure.type)) {
        return applyPlayerActionInner(state, { type: "operate_machine", x, z }, nowMs);
      }
      if (tile.fish) {
        if (tile.fish.fedBoost < 0.3 && (state.inventory.feed ?? 0) >= 1) return applyPlayerActionInner(state, { type: "feed_fish", x, z }, nowMs);
        return { ok: true, message: `${FISH_CATALOG[tile.fish.species].name} growing (${Math.floor(tile.fish.growth * 100)}%).` };
      }
      if (tile.ground === "water") {
        const species = FISH_SPECIES_LIST.find((sp) => (state.inventory.fishFry[sp] ?? 0) > 0);
        if (species) return applyPlayerActionInner(state, { type: "stock_fish", x, z, species }, nowMs);
      }
      return fail("Nothing to do here.");
    }

    case "buy_seed": {
      const def = CROP_CATALOG[action.cropId];
      if (!def) return fail("Unknown seed.");
      const qty = Math.floor(clamp(action.quantity, 0, 99));
      if (qty <= 0) return fail("Choose how many seeds to buy.");
      const cost = def.seedCost * qty;
      if (!spend(state, cost)) return fail(`You need ${cost} coins for ${qty} ${def.name} seeds.`);
      state.inventory.seeds[action.cropId] = (state.inventory.seeds[action.cropId] ?? 0) + qty;
      return { ok: true, message: `Bought ${qty} ${def.name} seed${qty > 1 ? "s" : ""}.`, sound: "coin", coinsDelta: -cost };
    }

    case "buy_fish_fry": {
      const def = FISH_CATALOG[action.species];
      if (!def) return fail("Unknown fish.");
      const qty = Math.floor(clamp(Number(action.quantity) || 0, 0, 99));
      if (qty <= 0) return fail("Choose how many fry to buy.");
      const cost = def.fryCost * qty;
      if (!spend(state, cost)) return fail(`You need ${cost} coins for ${qty} ${def.name} fry.`);
      state.inventory.fishFry[action.species] = (state.inventory.fishFry[action.species] ?? 0) + qty;
      return { ok: true, message: `Bought ${qty} ${def.name} fry.`, sound: "coin", coinsDelta: -cost };
    }

    case "buy_feed": {
      const bundles = Math.floor(clamp(Number(action.quantity) || 0, 0, 99));
      if (bundles <= 0) return fail("Choose how many feed bundles to buy.");
      const cost = FEED_BUNDLE_COST * bundles;
      if (!spend(state, cost)) return fail(`You need ${cost} coins for ${bundles} feed bundle${bundles > 1 ? "s" : ""}.`);
      const sacks = FEED_BUNDLE_SIZE * bundles;
      state.inventory.feed = (state.inventory.feed ?? 0) + sacks;
      return { ok: true, message: `Stocked ${sacks} feed sacks in the Warehouse.`, sound: "coin", coinsDelta: -cost };
    }

    case "craft_feed": {
      if (!FEED_CRAFT_CROPS.has(action.cropId)) return fail("Only turnips, carrots, wheat, cabbage, sweet corn or potatoes make good feed.");
      if (!takeFromWarehouse(state, action.cropId, 1, "common")) return fail(`No ${cropName(action.cropId)} in the Warehouse.`);
      state.inventory.feed = (state.inventory.feed ?? 0) + FEED_PER_CRAFTED_CROP;
      return { ok: true, message: `Ground ${cropName(action.cropId)} into ${FEED_PER_CRAFTED_CROP} feed sacks.`, sound: "plant" };
    }

    case "buy_animal": {
      const def = ANIMAL_CATALOG[action.species];
      if (!def) return fail("Unknown animal.");
      if (state.coins < def.buyPrice) return fail(`A ${def.name} costs ${def.buyPrice} coins.`);
      let spot: { x: number; z: number } | null = null;
      if (action.x !== undefined && action.z !== undefined) {
        const t = getTile(state, Math.floor(action.x), Math.floor(action.z));
        const ok = !!t && isUnlocked(state, t) && !isAnimalBarrier(t);
        if (!ok) return fail("Animals need open unlocked ground to stand on.");
        spot = { x: Math.floor(action.x) + 0.5, z: Math.floor(action.z) + 0.5 };
      }
      spot ??= findSpawnPoint(state, action.species, rng);
      spend(state, def.buyPrice);
      const name = uniqueAnimalName(state, action.species, rng);
      const id = `animal-${Math.floor(nowMs).toString(36)}-${state.animals.length}-${Math.floor(rng() * 1e6).toString(36)}`;
      const sex = pickBalancedSex(state, action.species, rng());
      const animal = makeAnimal(id, action.species, name, spot.x, spot.z, rng(), 0.1, [rollPurchasedTrait(action.species, rng())], sex);
      state.animals.push(animal);
      recomputeEnclosures(state);
      const home = animal.enclosed ? "settled into the pen" : "is waiting by the coop — fence them in!";
      pushFarmEvent(state, `Welcome ${name} the ${sex === "male" ? "male" : "female"} ${def.name}!`, "success", nowMs, "animal");
      return { ok: true, message: `${name} the ${def.name} ${home}`, sound: SPECIES_SOUND[action.species], coinsDelta: -def.buyPrice };
    }

    case "sell_animal": {
      const idx = state.animals.findIndex((a) => a.id === action.animalId);
      if (idx < 0) return fail("That animal isn't here.");
      const a = state.animals[idx];
      const def = ANIMAL_CATALOG[a.species];
      const price = Math.round(def.sellPrice * (0.85 + 0.3 * (a.happiness / 100)));
      state.animals.splice(idx, 1);
      earn(state, price, nowMs);
      recomputeEnclosures(state);
      return { ok: true, message: `${a.name} went to a loving neighbor farm for ${price} coins.`, sound: "coin", coinsDelta: price };
    }

    case "buy_machinery": {
      const def = MACHINERY_CATALOG[action.machineryId];
      if (!def) return fail("Unknown machinery.");
      if (!spend(state, def.cost)) return fail(`The ${def.name} costs ${def.cost} coins.`);
      state.inventory.machinery[action.machineryId] = (state.inventory.machinery[action.machineryId] ?? 0) + 1;
      return { ok: true, message: `Bought a ${def.name}!`, sound: "coin", coinsDelta: -def.cost };
    }

    case "buy_parcel": {
      const def = PARCEL_CATALOG[action.parcelId];
      if (!def) return fail("Unknown land parcel.");
      if (state.unlockedParcels.includes(action.parcelId)) return fail(`${def.name} is already yours.`);
      if (!spend(state, def.cost)) return fail(`${def.name} costs ${def.cost} coins.`);
      state.unlockedParcels.push(action.parcelId as ParcelId);
      recomputeEnclosures(state);
      const bonus = def.growthBonus > 0 ? ` (+${Math.round(def.growthBonus * 100)}% crop growth)` : "";
      pushFarmEvent(state, `${def.name} unlocked! Your farm grows${bonus}.`, "success", nowMs, "parcel");
      return { ok: true, message: `${def.name} unlocked!${bonus}`, sound: "expand", coinsDelta: -def.cost };
    }

    case "sell_harvest": {
      const item = HARVEST_ITEMS[action.itemId];
      if (!item) return fail("Unknown item.");
      const have = state.inventory.harvest[action.itemId] ?? 0;
      const qty = Math.min(have, Math.floor(Math.max(0, Number(action.quantity) || 0)));
      if (qty <= 0) return fail(`You have no ${item.name} to sell.`);
      const festival = eventSellMultiplier(state, nowMs);
      // Heirloom & Fine units sell first (2.35× / 1.5×); then village demand softly shifts.
      const sale = sellFromWarehouse(state, action.itemId, qty, festival, nowMs);
      if (!sale) return fail(`You have no ${item.name} to sell.`);
      earn(state, sale.total, nowMs);
      const bonus = festival > 1 ? " (Market Festival bonus!)" : "";
      const prized = sale.heirloom + sale.fine > 0 ? ` (${qualityNote(sale.heirloom, sale.fine)})` : "";
      return { ok: true, message: `Sold ${qty} ${item.name} for ${sale.total} coins${prized}${bonus}.`, sound: "coin", coinsDelta: sale.total };
    }

    case "sell_all_harvest": {
      let total = 0;
      let count = 0;
      const festival = eventSellMultiplier(state, nowMs);
      let heirloom = 0;
      let fine = 0;
      for (const id of HARVEST_ITEM_IDS) {
        const qty = Math.floor(state.inventory.harvest[id] ?? 0);
        if (qty <= 0) continue;
        const sale = sellFromWarehouse(state, id, qty, festival, nowMs);
        if (!sale) continue;
        total += sale.total;
        count += sale.qty;
        heirloom += sale.heirloom;
        fine += sale.fine;
      }
      if (count === 0) return fail("Your basket is empty.");
      earn(state, total, nowMs);
      const bonus = festival > 1 ? " Festival prices!" : "";
      const prized = heirloom + fine > 0 ? ` (${qualityNote(heirloom, fine)})` : "";
      return { ok: true, message: `Sold ${count} goods at the market for ${total} coins!${prized}${bonus}`, sound: "coin", coinsDelta: total };
    }

    case "sell_pond_fish": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const fish = tile.fish;
      if (tile.ground !== "water" || !fish) return fail("No fish swimming here.");
      const def = FISH_CATALOG[fish.species];
      if (!def) return fail("Unknown fish.");
      const festival = eventSellMultiplier(state, nowMs);
      const mature = fish.growth >= 0.999;
      const price = pondFishSellPrice(state, fish.species, fish.growth, festival);
      tile.fish = null;
      earn(state, price, nowMs);
      if (mature) {
        afterVillageAction(state, { type: "sell_harvest", itemId: fish.species, quantity: 1 }, nowMs);
        state.stats.totalHarvested += 1;
        advanceWish(state, "grow_fish", 1, nowMs);
        unlockScrapbook(state, "golden_koi_scale", nowMs);
      }
      const bonus = festival > 1 ? " (Market Festival bonus!)" : "";
      return {
        ok: true,
        message: `Sold ${mature ? def.name : `young ${def.name}`} for ${price} coins${bonus}.`,
        sound: "coin",
        coinsDelta: price,
      };
    }

    case "move_warehouse": {
      const toX = Math.floor(action.toX);
      const toZ = Math.floor(action.toZ);
      const anchor = state.tiles.find((t) => t.structure?.type === "warehouse" && !t.structure.isPart);
      if (!anchor || !anchor.structure) return fail("No Farm Warehouse found to move.");
      if (anchor.x === toX && anchor.z === toZ) {
        return { ok: true, message: "The Farm Warehouse is already here." };
      }
      const before = snapshotEnclosure(state);
      const savedTiles = buildingTiles(state, anchor).map((t) => ({ tile: t, structure: t.structure }));
      const origPlacedAt = anchor.structure.placedAt;
      const origVariant = anchor.structure.variantSeed;
      clearBuilding(state, anchor);
      const blocked = footprintBlocker(state, toX, toZ, "warehouse");
      if (blocked) {
        for (const entry of savedTiles) entry.tile.structure = entry.structure;
        return fail(blocked);
      }
      const { w, h } = getStructureFootprint("warehouse");
      stampStructure(
        state,
        toX,
        toZ,
        "warehouse",
        { placedAt: origPlacedAt },
        nowMs,
        () => origVariant
      );
      // Clear any stale plans under the new footprint.
      const footprintSet = new Set(getFootprintTiles(toX, toZ, w, h).map((p) => `${p.x},${p.z}`));
      state.plans = state.plans.filter((p) => !footprintSet.has(`${p.x},${p.z}`));
      // Gently step any farmer standing inside the new footprint onto a free neighbor tile.
      for (const farmer of state.farmers) {
        const fx = Math.floor(farmer.x);
        const fz = Math.floor(farmer.z);
        if (!footprintSet.has(`${fx},${fz}`)) continue;
        const exit = getFootprintTiles(toX - 1, toZ - 1, w + 2, h + 2).find(({ x, z }) => {
          if (footprintSet.has(`${x},${z}`)) return false;
          const n = getTile(state, x, z);
          return !!n && isUnlocked(state, n) && n.ground !== "water" && !n.structure;
        });
        if (exit) {
          farmer.x = exit.x + 0.5;
          farmer.z = exit.z + 0.5;
        }
      }
      return {
        ok: true,
        message: structureChanged(state, before, "Moved the Farm Warehouse!"),
        sound: "fence",
      };
    }

    case "adopt_companion": {
      const def = COMPANION_CATALOG[action.species];
      if (!def) return fail("Unknown companion.");
      const companions = (state.companions ??= []);
      const have = companions.filter((c) => c.species === action.species).length;
      if (have >= def.maxCount) return fail(`Your farm already has ${def.maxCount} ${def.name}s — that's a full, happy pack!`);
      if (!spend(state, def.adoptCost)) return fail(`Adopting a ${def.name} costs ${def.adoptCost} coins.`);
      const name = uniqueCompanionName(state, action.species, rng);
      const spot = findCompanionSpawn(state, rng);
      const id = `companion-${action.species}-${Math.floor(nowMs).toString(36)}-${companions.length}-${Math.floor(rng() * 1e6).toString(36)}`;
      companions.push(makeCompanion(id, action.species, name, spot.x, spot.z, nowMs, rng()));
      pushFarmEvent(state, `Welcome home, ${name} the ${def.name}!`, "success", nowMs, "companion");
      return { ok: true, message: `${name} the ${def.name} bounded onto the porch!`, sound: action.species, coinsDelta: -def.adoptCost };
    }

    case "pet_companion": {
      const c = (state.companions ?? []).find((x) => x.id === action.companionId);
      if (!c) return fail("That companion isn't here.");
      const recentlyPet = nowMs - c.lastPetAt < 30_000;
      c.happiness = clamp(c.happiness + (recentlyPet ? 3 : 10), 0, 100);
      c.lastPetAt = nowMs;
      const reaction =
        c.species === "dog"
          ? recentlyPet ? "wags happily again" : "rolls over for belly rubs"
          : recentlyPet ? "headbutts your hand again" : "purrs and kneads happily";
      return { ok: true, sound: c.species, message: `${c.name} ${reaction} (♥ ${Math.round(c.happiness)}).` };
    }

    case "trigger_event_debug": {
      if (!FARM_EVENTS_CATALOG[action.eventType]) return fail("Unknown world event.");
      const ev = triggerWorldEvent(state, action.eventType, nowMs);
      return { ok: true, sound: "event", message: `${ev.title}! ${ev.description}` };
    }

    case "toggle_tractor": {
      const owns =
        (state.inventory.machinery.tractor ?? 0) > 0 || state.tiles.some((t) => t.structure?.type === "tractor");
      const lead = state.farmers[0];
      const riding = lead ? lead.ridingTractor || state.player.ridingTractor : state.player.ridingTractor;
      if (!riding && !owns) return fail("You need a Vintage Tractor first.");
      state.player.ridingTractor = !riding;
      if (lead) lead.ridingTractor = state.player.ridingTractor;
      if (!state.player.ridingTractor) {
        const who = lead ?? state.player;
        relocateParkedTractor(state, who.x, who.z);
      }
      return {
        ok: true,
        message: state.player.ridingTractor ? "Hopped onto the tractor — tilling & harvesting a wider swath!" : "Parked the tractor.",
        sound: "till",
      };
    }

    case "set_farm_name": {
      state.name = cleanName(action.name, state.name, 40);
      if (action.ownerName !== undefined) state.ownerName = cleanName(action.ownerName, state.ownerName, 24);
      return { ok: true, message: `Welcome to ${state.name}!` };
    }

    case "set_weather_debug": {
      if (!isWeatherType(action.weather)) return fail("Unknown weather.");
      const c = state.clock;
      c.weather = action.weather;
      c.weatherChangedAt = nowMs;
      c.weatherDurationMs = weatherDurationFor(state.seed, nowMs);
      const nextAt = nowMs + c.weatherDurationMs;
      c.nextWeather = pickWeather(state.seed, nextAt, action.weather, weatherContextFor(state, nextAt, nowMs));
      // Debug brushfire haze sparks an ember right away if any dry grass is about.
      if (action.weather === "brushfire") sparkEmber(state, nowMs);
      return { ok: true, message: `Weather set to ${action.weather}.` };
    }

    case "douse_fire": {
      const tile = getTile(state, Math.floor(action.x), Math.floor(action.z));
      if (!tile || !isUnlocked(state, tile)) return fail("That land isn't part of the farm yet.");
      if (!tile.onFire) return fail("There's no ember burning here.");
      const src = douseFireTile(state, tile, nowMs, state.farmers?.[0]?.name);
      if (!src) return fail("No pond, wet ditch or water tower to fill a bucket from.");
      awardXp(state.farmers?.[0], "crops", 1);
      const where = src.kind === "pond" ? "the pond" : src.kind === "ditch" ? "an irrigation ditch" : "the Cedar Water Tower";
      return { ok: true, message: `Doused the ember with a bucket from ${where}.`, sound: "water" };
    }

    case "set_time_debug": {
      const t = Number.isFinite(action.timeOfDay) ? action.timeOfDay : 0.5;
      state.clock.timeOfDay = ((t % 1) + 1) % 1;
      return { ok: true, message: `Time set to ${state.clock.timeOfDay.toFixed(2)}.` };
    }

    case "visitor_water": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.ground !== "soil") return fail("Visitors can only water tilled soil and crops.");
      const visitor = cleanName(action.visitorName, "A kind visitor", 24);
      tile.moisture = 1;
      state.stats.visitorsHelped++;
      const existing = state.guestbook.find((g) => g.visitorName === visitor);
      if (existing) {
        existing.helpedWaterCount += 1;
        existing.timestamp = nowMs;
      } else {
        state.guestbook.unshift({
          id: guestbookId(nowMs, state.guestbook.length),
          visitorName: visitor,
          message: "Stopped by to water your crops!",
          helpedWaterCount: 1,
          timestamp: nowMs,
        });
      }
      const what = tile.crop ? `your ${cropName(tile.crop.id)}` : "a garden bed";
      pushFarmEvent(state, `${visitor} watered ${what}!`, "info", nowMs, "visitor");
      return { ok: true, message: `You watered ${what} for the farmer. Thank you!`, sound: "water" };
    }

    case "visitor_pet": {
      const a = state.animals.find((x) => x.id === action.animalId);
      if (!a) return fail("That animal isn't here.");
      const visitor = cleanName(action.visitorName, "A kind visitor", 24);
      a.happiness = clamp(a.happiness + 6, 0, 100);
      a.lastPetAt = nowMs;
      state.stats.visitorsHelped++;
      pushFarmEvent(state, `${visitor} gave ${a.name} some gentle pets.`, "info", nowMs, "visitor");
      return { ok: true, message: `${a.name} loves you!`, sound: SPECIES_SOUND[a.species] };
    }

    case "visitor_guestbook": {
      const visitor = cleanName(action.visitorName, "A kind visitor", 24);
      const message = cleanName(action.message, "", 200);
      if (!message) return fail("Write a little note first.");
      const prior = state.guestbook.find((g) => g.visitorName === visitor);
      state.guestbook.unshift({
        id: guestbookId(nowMs, state.guestbook.length),
        visitorName: visitor,
        message,
        helpedWaterCount: prior?.helpedWaterCount ?? 0,
        timestamp: nowMs,
      });
      if (state.guestbook.length > 50) state.guestbook.length = 50;
      pushFarmEvent(state, `${visitor} signed your guestbook.`, "success", nowMs, "visitor");
      return { ok: true, message: "Thanks for signing the guestbook!", sound: "coin" };
    }

    case "move_animal": {
      const animal = state.animals.find((a) => a.id === action.animalId);
      if (!animal) return fail("That animal isn't here.");
      const blocked = "Drop the animal on open unlocked ground or inside a fenced pen.";
      if (!Number.isFinite(action.x) || !Number.isFinite(action.z)) return fail(blocked);
      const tx = Math.floor(action.x);
      const tz = Math.floor(action.z);
      const tile = getTile(state, tx, tz);
      if (!tile || !isUnlocked(state, tile)) return fail(blocked);
      // Validate as if the animal already belonged to the destination's pen (or the open meadow).
      if (!canAnimalOccupy(state, { ...animal, enclosureId: tile.enclosureId }, tx, tz)) return fail(blocked);
      animal.x = tx + 0.5;
      animal.z = tz + 0.5;
      animal.vx = 0;
      animal.vz = 0;
      animal.targetX = animal.x;
      animal.targetZ = animal.z;
      animal.state = "grazing";
      animal.stateTimer = 2.5;
      // Re-resolve its pen from scratch at the drop spot.
      if (tile.ground !== "water") animal.enclosureId = tile.enclosureId;
      recomputeEnclosures(state);
      animal.escaped = false;
      state.enclosure.escapedAnimalIds = state.animals.filter((a) => a.escaped).map((a) => a.id);
      if (animal.enclosed) {
        animal.happiness = clamp(animal.happiness + 4, 0, 100);
        return { ok: true, sound: SPECIES_SOUND[animal.species], message: `Placed ${animal.name} safely inside the pen!` };
      }
      return { ok: true, sound: SPECIES_SOUND[animal.species], message: `Moved ${animal.name} to the meadow (unenclosed).` };
    }

    case "set_coop_species": {
      const tile = resolveStructureAnchor(state, Math.floor(action.x), Math.floor(action.z));
      const s = tile?.structure;
      if (!tile || s?.type !== "coop") return fail("Select an Animal House to assign its residents.");
      const requested = Array.isArray(action.species) ? action.species : [];
      const clean = ANIMAL_SPECIES_LIST.filter((sp) => requested.includes(sp));
      s.assignedSpecies = clean;
      const names = clean.map((sp) => ANIMAL_CATALOG[sp].name);
      const message =
        clean.length === 0
          ? "Animal House is now unassigned — no species call it home."
          : clean.length === ANIMAL_SPECIES_LIST.length
            ? "Animal House welcomes every species."
            : `Animal House is now home to: ${names.join(", ")}.`;
      return { ok: true, sound: "fence", message };
    }

    case "set_basket_line": {
      const tile = anchorTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      return setBasketLine(state, tile, action);
    }

    case "pickup_workshop_input":
      return pickupWorkshopInput(state, findFarmer(state, action.farmerId), action.targetType, action.itemId);

    case "deliver_workshop_input": {
      const tile = anchorTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      return deliverWorkshopInput(state, tile, findFarmer(state, action.farmerId), nowMs);
    }

    case "collect_workshop_output": {
      const tile = anchorTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      return collectWorkshopOutput(state, tile, findFarmer(state, action.farmerId), nowMs);
    }

    case "queue_merchant_trade":
      return queueMerchantTrade(state, nowMs);

    case "pickup_merchant_trade":
      return pickupMerchantTrade(state, findFarmer(state, action.farmerId), nowMs);

    case "deliver_merchant_trade":
      return deliverMerchantTrade(state, findFarmer(state, action.farmerId), nowMs);

    case "spawn_merchant_debug":
      state.merchantCart = null;
      return { ok: false, message: "The traveling merchant cart has been retired from the meadow." };

    case "complete_village_order":
      return completeVillageOrder(state, action.orderId, nowMs);

    case "pin_wish":
      return pinWish(state, action.wishId);

    case "claim_wish":
      return claimWish(state, action.wishId, nowMs);

    case "set_farmer_leaning":
      return setFarmerLeaning(state, findFarmer(state, action.farmerId), action.leaning);

    case "rest_at_bench":
      return restAtBench(state, findFarmer(state, action.farmerId), action.x, action.z, nowMs);

    case "set_season_debug": {
      if (!SEASON_ORDER.includes(action.season)) return fail("Unknown season.");
      state.clock.season = action.season;
      state.clock.dayInSeason = 1;
      refreshAlmanac(state);
      repriceMarketForSeason(state);
      if (state.countyFair) state.countyFair.fairWeekActive = isFairDay(state);
      const label = SEASON_META[action.season].label;
      pushFarmEvent(state, `${label} has arrived across Hearth Meadow!`, "success", nowMs, "season");
      return { ok: true, sound: "event", message: `Season set to ${label}.` };
    }

    case "dig_ditch": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const err = ditchBlocker(state, tile);
      if (err) return fail(err);
      if (!spend(state, DITCH_COST)) return fail(`Digging a ditch costs ${DITCH_COST} coins.`);
      tile.hasDitch = true;
      tile.ditchClogged = false;
      if (tile.ground === "meadow_flower") tile.ground = "grass";
      tile.wildflower = Math.min(tile.wildflower ?? 0, 0.1);
      recomputeIrrigation(state, nowMs);
      removePlansAt(state, tile.x, tile.z);
      const besideCrop = tile.crop ? ` The ${cropName(tile.crop.id)} keeps growing beside the furrow.` : "";
      const underSprinkler =
        tile.structure?.type === "sprinkler" ? " The Brass Sprinkler draws straight from the furrow." : "";
      const msg = (tile.ditchWet
        ? "Dug an irrigation ditch — pond water is flowing in!"
        : "Dug an irrigation ditch. Connect it downhill to the pond (or a Shoreline Pump) to fill it.") +
        besideCrop +
        underSprinkler;
      return { ok: true, message: msg, sound: "till", coinsDelta: -DITCH_COST };
    }

    case "dig_pond": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const err = digPondBlocker(state, tile);
      if (err) return fail(err);
      if (!spend(state, DIG_POND_COST)) return fail(`Digging a pond costs ${DIG_POND_COST} coins.`);
      const ground = tile.elevation;
      const { level, joined } = dugPondElevation(state, tile);
      tile.ground = "water";
      tile.elevation = level;
      tile.moisture = 1;
      tile.crop = null;
      tile.plannedCrop = null;
      tile.plannedFish = null;
      tile.pest = null;
      tile.flooded = false;
      tile.onFire = false;
      tile.wildflower = 0;
      delete tile.hasDitch;
      delete tile.ditchWet;
      delete tile.ditchClogged;
      recomputeIrrigation(state, nowMs);
      recomputeEnclosures(state);
      removePlansAt(state, tile.x, tile.z);
      const hillside = !joined && ground - level >= POND_DIG_DEPTH - 1e-9 && level > POND_MIN_ELEVATION + 0.05;
      return {
        ok: true,
        message: joined
          ? "Extended the pond — the new tile settles to the same water level. Ducks will love it, and ditches can draw from here!"
          : hillside
            ? "Dug a hillside dugout pond just below the slope — ditches beside it can carry water downhill!"
            : "Dug a sunken pond tile — ducks will love it, and ditches can draw from here!",
        sound: "water",
        coinsDelta: -DIG_POND_COST,
      };
    }

    case "fill_pond": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const err = fillPondBlocker(state, tile);
      if (err) return fail(err);
      if (!spend(state, FILL_POND_COST)) return fail(`Landfilling a pond costs ${FILL_POND_COST} coins.`);
      tile.ground = "grass";
      tile.elevation = computeTerrainElevation(tile.x, tile.z, state.seed);
      tile.moisture = 0.55;
      tile.fish = null;
      tile.plannedFish = null;
      tile.flooded = false;
      tile.fertility = Math.min(1, (tile.fertility ?? 0.72) + 0.08);
      recomputeIrrigation(state, nowMs);
      recomputeEnclosures(state);
      removePlansAt(state, tile.x, tile.z);
      return {
        ok: true,
        message: "Filled the pond tile back to meadow — a little silt enriched the soil.",
        sound: "till",
        coinsDelta: -FILL_POND_COST,
      };
    }

    case "clear_ditch": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (!tile.hasDitch) return fail("There's no ditch here.");
      if (!tile.ditchClogged) return fail("This ditch is already running clear.");
      tile.ditchClogged = false;
      recomputeIrrigation(state, nowMs);
      const silt = feedNearestCompost(state, tile.x, tile.z) ? " The silt went into the Compost Tumbler." : "";
      return { ok: true, message: (tile.ditchWet ? "Cleared the leaves & silt — water is flowing again!" : "Cleared the ditch.") + silt, sound: "water" };
    }

    case "place_hedgerow": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const err = hedgerowBlocker(state, tile);
      if (err) return fail(err);
      if (!spend(state, HEDGEROW_COST)) return fail(`A hedgerow costs ${HEDGEROW_COST} coins.`);
      const before = snapshotEnclosure(state);
      tile.structure = { type: "hedgerow", placedAt: nowMs, variantSeed: rng() };
      if (tile.ground === "meadow_flower") tile.ground = "grass";
      removePlansAt(state, tile.x, tile.z);
      advanceWish(state, "build_structure", 1, nowMs);
      return {
        ok: true,
        message: structureChanged(state, before, "Planted a hedgerow windbreak — beds downwind are sheltered."),
        sound: "plant",
        coinsDelta: -HEDGEROW_COST,
      };
    }

    case "trim_hedgerow": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.structure?.type !== "hedgerow") return fail("There's no hedgerow here.");
      if (!tile.structure.overgrown) return fail("This hedgerow is neat and tidy already.");
      tile.structure.overgrown = false;
      const clip = feedNearestCompost(state, tile.x, tile.z) ? " Clippings went into the Compost Tumbler." : "";
      return { ok: true, message: "Trimmed the hedgerow neat and tidy." + clip, sound: "plant" };
    }

    case "clear_weeds": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (!isClearableWeedTile(state, tile)) {
        return fail("Nothing weedy to clear beside the beds or buildings here.");
      }
      clearWeedTile(tile);
      const clip = feedNearestCompost(state, tile.x, tile.z) ? " Clippings went into the Compost Tumbler." : "";
      return { ok: true, message: "Cleared the weeds beside the farm." + clip, sound: "till" };
    }

    case "buy_implement": {
      const def = TRACTOR_IMPLEMENTS[action.implementId];
      if (!def) return fail("Unknown tractor implement.");
      const owned = (state.inventory.implements ??= {});
      if (owned[action.implementId]) return fail(`The ${def.name} is already on your Hitch Rack.`);
      if (!spend(state, def.cost)) return fail(`The ${def.name} costs ${def.cost} coins.`);
      owned[action.implementId] = true;
      pushFarmEvent(state, `The ${def.name} joined your tractor Hitch Rack!`, "success", nowMs, "implement");
      return { ok: true, message: `Bought the ${def.name} — ${def.effectBadge}.`, sound: "coin", coinsDelta: -def.cost };
    }

    case "set_ledger_rules":
      return setLedgerRules(state, action);

    case "set_rotation_recipe": {
      const recipe = Array.isArray(action.recipe)
        ? action.recipe.filter((id) => CROP_IDS.includes(id)).slice(0, 6)
        : null;
      if (Array.isArray(action.recipe) && (!recipe || recipe.length === 0)) return fail("Choose crops for the rotation recipe.");
      let updated = 0;
      for (const pt of action.tiles ?? []) {
        const tile = getTile(state, Math.floor(pt.x), Math.floor(pt.z));
        if (!tile || !isUnlocked(state, tile) || tile.ground !== "soil" || tile.structure) continue;
        tile.rotationPlan = recipe ? [...recipe] : null;
        tile.rotationIndex = 0;
        tile.plannedCrop = recipe?.[0] ?? "anything";
        updated++;
      }
      if (updated === 0) return fail("Select tilled soil beds to give a rotation recipe.");
      const label = recipe ? recipe.map(cropName).join(" → ") : "no recipe";
      return { ok: true, sound: "plant", message: `${updated} bed${updated === 1 ? "" : "s"} now follow ${label}.` };
    }

    case "collect_honey": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const s = tile.structure;
      if (s?.type !== "beehive") return fail("There's no Cedar Apiary here.");
      if ((s.honeyProgress ?? 0) < 1) return fail(`The honey isn't ready yet (${Math.floor((s.honeyProgress ?? 0) * 100)}%).`);
      const farmer = findFarmer(state, action.farmerId);
      const scan = scanHiveBlooms(state, tile.x, tile.z);
      const variety = honeyVarietyFor(scan);
      const roll = hash01(state.seed, tile.x, tile.z, Math.floor(nowMs / 1000), 0x40e7);
      const quality = rollHoneyQuality(state, scan, roll, nowMs);
      s.honeyProgress = 0;
      s.honeyVariety = variety;
      s.lastOperatedAt = nowMs;
      const where = giveHarvest(state, farmer, "honey", 1, quality);
      awardXp(farmer, "artisan", 2);
      noteArtisanCraft(state, 1, nowMs);
      const tier = quality === "heirloom" ? "Heirloom " : quality === "fine" ? "Fine " : "";
      const label = `Collected ${tier}${HONEY_VARIETY_LABEL[variety]} Honey!`;
      pushFarmEvent(state, label, "success", nowMs, "honey-collect");
      if (farmer) setChatter(farmer, "Sweet golden honey!", nowMs);
      return {
        ok: true,
        message: where === "carried" && farmer ? `${label} ${farmer.name} is carrying it to the Warehouse.` : label,
        sound: "harvest",
      };
    }

    case "apply_compost": {
      const bin = landTile(state, action.binX, action.binZ);
      if (isResult(bin)) return bin;
      const s = bin.structure;
      if (s?.type !== "compost_bin") return fail("There's no Compost Tumbler here.");
      if ((s.compostCharge ?? 0) < COMPOST_APPLY_COST) return fail(`The compost is still curing (${Math.floor((s.compostCharge ?? 0) * 100)}%).`);
      const target = landTile(state, action.targetX, action.targetZ);
      if (isResult(target)) return target;
      if (target.ground === "water") return fail("Compost belongs on the soil, not in the pond.");
      if (target.structure && !target.crop) return fail("Spread compost onto an open soil bed.");
      s.compostCharge = Math.max(0, (s.compostCharge ?? 0) - COMPOST_APPLY_COST);
      s.lastOperatedAt = nowMs;
      target.fertility = clamp(fertilityOf(target) + COMPOST_FERTILITY_BOOST, 0, 1);
      awardXp(findFarmer(state, action.farmerId), "crops", 2);
      const msg = "Spread Black Gold Compost onto the soil bed!";
      pushFarmEvent(state, msg, "success", nowMs, "compost");
      return { ok: true, message: msg, sound: "plant" };
    }

    case "set_standing_meal":
      return setStandingMeal(state, action.mealId);

    case "cook_hearth_meal":
      return cookHearthMeal(state, action.mealId, nowMs);

    case "restore_transit":
      return restoreTransit(state, action.kind, nowMs);

    case "fulfill_transit_order":
      return fulfillTransitOrder(state, nowMs);

    case "spawn_transit_debug": {
      if (action.kind !== "barge" && action.kind !== "train") return fail("Unknown transit line.");
      const order = spawnTransitOrder(state, action.kind, nowMs);
      return { ok: true, sound: "event", message: `The ${order.title} arrived for a bulk shipment!` };
    }

    case "pin_fair_entry":
      return pinFairEntry(state, action.kind, action.itemId, action.animalId, nowMs);

    case "unpin_fair_entry":
      return unpinFairEntry(state, action.entryId);

    case "hold_fair_now":
      return holdFairNow(state, nowMs);

    default: {
      const never: never = action;
      void never;
      return fail("Unknown action.");
    }
  }
}

/** Can the given animal stand on tile (x,z)? (Re-exported for the renderer / UI.) */
export { canAnimalOccupy };

/* ------------------------------------------------------------------ */
/* Cozy ecology helpers: compost feeding & meadow wildlife             */
/* ------------------------------------------------------------------ */

/** Spring Blossom Picnic: happiness per second for every animal. */
export const PICNIC_HAPPINESS_RATE = 0.12;

const HONEY_VARIETY_LABEL: Record<HoneyVariety, string> = { meadow: "Meadow", sunflower: "Sunflower", blossom: "Blossom", lavender: "Lavender" };

/** Hedge clippings or ditch silt boost the nearest Compost Tumbler (+0.25). Returns true when one was fed. */
function feedNearestCompost(state: FarmState, x: number, z: number): boolean {
  let best: FarmTile | null = null;
  let bestD = Infinity;
  for (const t of state.tiles) {
    if (t.structure?.type !== "compost_bin" || t.structure.isPart || !isUnlocked(state, t)) continue;
    const d = Math.max(Math.abs(t.x - x), Math.abs(t.z - z));
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  if (!best) return false;
  const s = best.structure!;
  s.compostCharge = Math.min(1, (s.compostCharge ?? 0) + COMPOST_CHORE_BOOST);
  return true;
}

export const MAX_WILDLIFE = 4;
/** Mean seconds before a species with habitat wanders in. */
export const WILDLIFE_SPAWN_SECONDS = 60;
/** A fox flees when a dog comes within this many tiles. */
export const FOX_FLEE_RADIUS = 3;
const WILDLIFE_SPECIES: WildlifeSpecies[] = ["frog", "hedgehog", "songbird", "fox"];
const WILDLIFE_SPEED: Record<WildlifeSpecies, number> = { frog: 1.6, hedgehog: 0.6, songbird: 2.2, fox: 1.4 };

function isWildlifeFootable(state: FarmState, species: WildlifeSpecies, x: number, z: number): boolean {
  const t = getTile(state, Math.floor(x), Math.floor(z));
  if (!t || !isUnlocked(state, t)) return false;
  if (species === "songbird") return true;
  if (t.ground === "water") return false;
  return !t.structure || t.structure.type === "hedgerow" || t.structure.type === "lantern" || t.structure.type === "bench";
}

/** Habitat tiles where `species` could appear right now. */
function wildlifeHabitat(state: FarmState, species: WildlifeSpecies): FarmTile[] {
  const out: FarmTile[] = [];
  const slugBeds: FarmTile[] = [];
  const ortho: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const t of state.tiles) {
    if (!isUnlocked(state, t)) continue;
    switch (species) {
      case "frog":
        if (isWildlifeFootable(state, species, t.x, t.z) && ortho.some(([dx, dz]) => getTile(state, t.x + dx, t.z + dz)?.ground === "water")) out.push(t);
        break;
      case "hedgehog":
        if (t.ground === "soil" && !t.structure) {
          out.push(t);
          if (t.pest?.type === "slugs") slugBeds.push(t);
        }
        break;
      case "songbird":
        if (t.crop && (t.crop.id === "apple_tree" || t.crop.id === "peach_tree" || t.crop.id === "cherry_tree") && t.crop.growth >= 0.8) out.push(t);
        break;
      case "fox":
        if (isWildlifeFootable(state, species, t.x, t.z) && t.structure?.type !== "hedgerow" && ortho.some(([dx, dz]) => getTile(state, t.x + dx, t.z + dz)?.structure?.type === "hedgerow")) out.push(t);
        break;
    }
  }
  return slugBeds.length > 0 ? slugBeds : out;
}

/** A critter wanders in; the first sighting of each species unlocks its Field Sketch. */
export function spawnWildlife(state: FarmState, species: WildlifeSpecies, nowMs: number, rng: () => number): WildlifeInstance | null {
  const list = (state.wildlife ??= []);
  if (list.length >= MAX_WILDLIFE) return null;
  const habitat = wildlifeHabitat(state, species);
  if (habitat.length === 0) return null;
  const t = habitat[Math.floor(rng() * habitat.length)];
  const w: WildlifeInstance = {
    id: `wild-${species}-${Math.floor(nowMs)}-${list.length}`,
    species,
    x: t.x + 0.25 + rng() * 0.5,
    z: t.z + 0.25 + rng() * 0.5,
    facing: rng() < 0.5 ? -1 : 1,
    state: "idle",
    stateTimer: 2 + rng() * 3,
    variantSeed: rng(),
  };
  list.push(w);
  const def = WILDLIFE_CATALOG[species];
  if (!hasScrapbook(state, def.scrapbookId)) {
    pushFarmEvent(state, `You spotted a ${def.name}! A new Field Sketch joins your Scrapbook.`, "success", nowMs, "wildlife");
    unlockScrapbook(state, def.scrapbookId, nowMs);
  }
  return w;
}

/** Organic meadow wildlife: gentle spawning, hopping, foraging & playful fleeing. */
export function tickWildlife(state: FarmState, dt: number, nowMs: number): void {
  const list = (state.wildlife ??= []);
  if (!(dt > 0)) return;
  const rng = createRng(hash32(state.seed, Math.floor(nowMs), 0x3117));
  const rainy = state.clock.weather === "rain" || state.clock.weather === "storm";

  // ---- Gentle arrivals where habitat exists ----
  if (list.length < MAX_WILDLIFE) {
    for (const species of WILDLIFE_SPECIES) {
      if (list.length >= MAX_WILDLIFE) break;
      if (list.some((w) => w.species === species)) continue;
      // Frogs love rain, morning fog & flood puddles.
      const w = state.clock.weather;
      const mult = species === "frog" && (rainy || w === "fog" || w === "flood" || state.clock.flooding) ? (w === "fog" ? 2.5 : 2) : 1;
      if (rng() < (dt / WILDLIFE_SPAWN_SECONDS) * mult) spawnWildlife(state, species, nowMs, rng);
    }
  }

  // ---- Movement & behaviour ----
  const step = Math.min(dt, 1);
  const dogs: Array<{ name: string; x: number; z: number; goose?: boolean }> = (state.companions ?? []).filter((c) => c.species === "dog");
  // Guard geese shoo curious foxes away too (pest_guard passive).
  for (const g of state.animals) if (g.species === "goose" && !g.isBaby) dogs.push({ name: g.name, x: g.x, z: g.z, goose: true });
  const gone = new Set<WildlifeInstance>();
  for (const w of list) {
    w.stateTimer -= dt;
    const speed = WILDLIFE_SPEED[w.species] ?? 1;
    if (w.species === "fox" && w.state !== "flee") {
      const dog = dogs.find((d) => Math.hypot(d.x - w.x, d.z - w.z) <= FOX_FLEE_RADIUS);
      if (dog) {
        w.state = "flee";
        w.facing = w.x >= dog.x ? 1 : -1;
        w.stateTimer = 4;
        if (!hasRecentEvent(state, "fox-flee", 120_000, nowMs)) {
          const text = dog.goose
            ? `${dog.name} the goose honked fiercely — the shy red fox scampered off!`
            : `${dog.name} gave a friendly bark — the shy red fox scampered off playfully!`;
          pushFarmEvent(state, text, "info", nowMs, "fox-flee");
        }
      }
    }
    switch (w.state) {
      case "hop": {
        const nx = w.x + w.facing * speed * step;
        const nz = w.z + Math.sin(nowMs / 700 + w.variantSeed * Math.PI * 2) * speed * 0.4 * step;
        if (isWildlifeFootable(state, w.species, nx, nz)) {
          w.x = nx;
          w.z = nz;
        } else w.facing = w.facing === 1 ? -1 : 1;
        break;
      }
      case "flee": {
        w.x += w.facing * speed * 2.2 * step;
        if (w.x < 0 || w.x >= WORLD_SIZE || w.stateTimer <= 0) gone.add(w);
        break;
      }
      case "forage": {
        if (w.species === "hedgehog") {
          const t = getTile(state, Math.floor(w.x), Math.floor(w.z));
          const near = [t, ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => getTile(state, Math.floor(w.x) + dx, Math.floor(w.z) + dz))].find(
            (n) => n?.pest?.type === "slugs"
          );
          if (near) {
            near.pest = null;
            state.stats.pestsCleared++;
            if (!hasRecentEvent(state, "hedgehog-snack", 90_000, nowMs)) {
              pushFarmEvent(state, "A dusk hedgehog snuffled up a garden slug — what a helper!", "success", nowMs, "hedgehog-snack");
            }
          }
        }
        break;
      }
      default:
        break;
    }
    if (gone.has(w) || w.stateTimer > 0) continue;
    // Pick the next little behaviour (and occasionally wander off for the day).
    if (w.state === "flee" || rng() < 0.06) {
      gone.add(w);
      continue;
    }
    const r = rng();
    if (r < 0.4) {
      w.state = "idle";
      w.stateTimer = 2 + rng() * 3;
    } else if (r < 0.75) {
      w.state = "hop";
      w.stateTimer = 1.5 + rng() * 1.5;
      if (rng() < 0.4) w.facing = w.facing === 1 ? -1 : 1;
    } else {
      w.state = "forage";
      w.stateTimer = 3 + rng() * 3;
    }
  }
  if (gone.size > 0) state.wildlife = list.filter((w) => !gone.has(w));
}
