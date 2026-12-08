import type {
  CropId,
  CropInstance,
  CultivarId,
  HoneyVariety,
  FarmState,
  FarmTile,
  MachineryId,
  PestType,
  QualityTier,
  StructureInstance,
  StructureType,
  WindDirection,
} from "../lib/types";
import { CROP_CATALOG, CULTIVAR_CATALOG, CULTIVAR_IDS, getStructureFootprint, MACHINERY_CATALOG, PARCEL_CATALOG, SEASON_META } from "../lib/catalog";
import { getTile, resolveStructureAnchor, tileIndex } from "../lib/types";
import { clamp, createRng, currentSeason, hash01, hash32, hasRecentEvent, isNightTime, isRainy, pushFarmEvent } from "./weather";
import { BUTTERFLY_CROP_GROWTH, celebrationCropGrowth, isFrostShieldedByLanterns, isWorldEventActive, RAINBOW_CROP_GROWTH } from "./events";
import { activeHearthMeal, crewSkill, hasScrapbook } from "./progression";

/** Moisture threshold above which soil counts as "watered". */
export const WATERED_THRESHOLD = 0.35;

/** Seconds for a fully-charged sprinkler (charge = 1) to run dry without a farmer opening its valve. */
export const SPRINKLER_DRAIN_SECONDS = 300;
/** Charge assumed for sprinklers placed before charge was tracked. */
export const SPRINKLER_DEFAULT_CHARGE = 0.6;
/** Below this charge an untended sprinkler stops misting. */
export const SPRINKLER_MIN_CHARGE = 0.1;
/** Radius of an operated (valve-boosted) sprinkler: 7×7. */
export const SPRINKLER_BOOSTED_RADIUS = 3;
/** Extra pest-guard radius while a farmer-tended eco-guardian is active. */
export const GUARDIAN_BOOST_RADIUS = 2;
export const WINDMILL_PASSIVE_GROWTH = 1.25;
export const WINDMILL_ACTIVE_GROWTH = 1.35;

/** True while a farmer-operated machine's boost window is running. */
export function isMachineActive(s: StructureInstance | null | undefined, nowMs: number): boolean {
  return !!s && typeof s.activeUntil === "number" && s.activeUntil > nowMs;
}

const LEAFY_CROPS: ReadonlySet<CropId> = new Set<CropId>([
  "turnip",
  "carrot",
  "cabbage",
  "tomato",
  "strawberry",
]);

type Point = readonly [number, number];

/**
 * The structure holding a building's live state: the anchor for secondary
 * tiles of a multi-tile building, otherwise the tile's own structure.
 */
export function liveStructureOf(state: FarmState, t: FarmTile): StructureInstance | null {
  const s = t.structure;
  if (!s?.isPart) return s;
  return resolveStructureAnchor(state, t.x, t.z)?.structure ?? s;
}

/**
 * Collect positions of each structure type within unlocked land. Every tile of
 * a multi-tile building is listed so radius auras reach out from its whole
 * footprint; use these only for boolean "within range" checks, never to count
 * buildings (see `countBuildings`).
 */
export function collectStructures(state: FarmState): Map<StructureType, Point[]> {
  const unlocked = new Set(state.unlockedParcels);
  const out = new Map<StructureType, Point[]>();
  for (const t of state.tiles) {
    if (!t.structure || !unlocked.has(t.parcelId)) continue;
    let list = out.get(t.structure.type);
    if (!list) {
      list = [];
      out.set(t.structure.type, list);
    }
    list.push([t.x, t.z]);
  }
  return out;
}

/** Number of placed buildings of `type` on unlocked land (anchor tiles only, so a 2×2 counts once). */
export function countBuildings(state: FarmState, type: StructureType): number {
  const unlocked = new Set(state.unlockedParcels);
  let n = 0;
  for (const t of state.tiles) {
    if (t.structure?.type === type && !t.structure.isPart && unlocked.has(t.parcelId)) n++;
  }
  return n;
}

/** Square (Chebyshev) radius check — a radius of 2 covers a 5×5 patch. */
export function withinRadius(list: Point[] | undefined, x: number, z: number, r: number): boolean {
  if (!list) return false;
  for (const [sx, sz] of list) {
    if (Math.abs(sx - x) <= r && Math.abs(sz - z) <= r) return true;
  }
  return false;
}

function radiusOf(id: MachineryId): number {
  return MACHINERY_CATALOG[id].radius;
}

/**
 * Is a pest of `type` at (x,z) kept away by eco-friendly pest control?
 * `boosted` holds eco-guardians a farmer recently tended (+2 radius).
 */
export function isPestGuarded(
  structures: Map<StructureType, Point[]>,
  type: PestType,
  x: number,
  z: number,
  night: boolean,
  boosted?: Map<StructureType, Point[]>
): boolean {
  const owlRadius = night ? radiusOf("owl_perch") : Math.ceil(radiusOf("owl_perch") * 0.6);
  if (withinRadius(structures.get("owl_perch"), x, z, owlRadius)) return true;
  if (boosted && withinRadius(boosted.get("owl_perch"), x, z, owlRadius + GUARDIAN_BOOST_RADIUS)) return true;
  const guard: MachineryId = type === "crow" ? "scarecrow" : "ladybug_box";
  if (withinRadius(structures.get(guard), x, z, radiusOf(guard))) return true;
  return !!boosted && withinRadius(boosted.get(guard), x, z, radiusOf(guard) + GUARDIAN_BOOST_RADIUS);
}

interface MachineContext {
  /** Sprinklers currently misting, with their effective radius. */
  sprinklers: Array<{ x: number; z: number; r: number }>;
  activeWindmills: Point[];
  boostedGuardians: Map<StructureType, Point[]>;
  /** Greenhouse tiles a farmer recently vented & misted. */
  activeGreenhouses: Point[];
}

/** Drain sprinkler pressure and gather which machines are currently boosted. */
function prepareMachines(
  state: FarmState,
  dt: number,
  nowMs: number,
  unlocked: Set<string>,
  towers: WaterTowerInfo[] = []
): MachineContext {
  const ctx: MachineContext = { sprinklers: [], activeWindmills: [], boostedGuardians: new Map(), activeGreenhouses: [] };
  const towerRadius = radiusOf("water_tower");
  for (const t of state.tiles) {
    const own = t.structure;
    if (!own || !unlocked.has(t.parcelId)) continue;
    // Secondary tiles of a multi-tile building read (never mutate) their anchor's live state.
    const s = liveStructureOf(state, t) ?? own;
    switch (own.type) {
      case "sprinkler": {
        if (own.isPart) break;
        // A sprinkler fed by a wet irrigation ditch or a nearby water tower never loses pressure.
        const charge = isDitchFedTile(state, t) || towers.some((tw) => distanceToTower(tw, t.x, t.z) <= towerRadius)
          ? 1
          : Math.max(0, (typeof s.charge === "number" ? s.charge : SPRINKLER_DEFAULT_CHARGE) - dt / SPRINKLER_DRAIN_SECONDS);
        s.charge = charge;
        if (isMachineActive(s, nowMs)) ctx.sprinklers.push({ x: t.x, z: t.z, r: SPRINKLER_BOOSTED_RADIUS });
        else if (charge > SPRINKLER_MIN_CHARGE) ctx.sprinklers.push({ x: t.x, z: t.z, r: radiusOf("sprinkler") });
        break;
      }
      case "windmill":
        if (isMachineActive(s, nowMs)) ctx.activeWindmills.push([t.x, t.z]);
        break;
      case "greenhouse":
        if (isMachineActive(s, nowMs)) ctx.activeGreenhouses.push([t.x, t.z]);
        break;
      case "water_tower": {
        if (own.isPart) break;
        // The cedar cistern slowly drains but never below its passive floor.
        const c = typeof s.charge === "number" ? s.charge : 1;
        s.charge = c <= TOWER_CISTERN_MIN ? c : Math.max(TOWER_CISTERN_MIN, c - (dt / TOWER_CISTERN_DRAIN_SECONDS) * (1 - TOWER_CISTERN_MIN));
        break;
      }
      case "scarecrow":
      case "ladybug_box":
      case "owl_perch":
        if (isMachineActive(s, nowMs)) {
          const list = ctx.boostedGuardians.get(s.type) ?? [];
          list.push([t.x, t.z]);
          ctx.boostedGuardians.set(s.type, list);
        }
        break;
      default:
        break;
    }
  }
  return ctx;
}

function inSprinklerSpray(sprinklers: MachineContext["sprinklers"], x: number, z: number): boolean {
  for (const sp of sprinklers) {
    if (Math.abs(sp.x - x) <= sp.r && Math.abs(sp.z - z) <= sp.r) return true;
  }
  return false;
}

/* Rich organic crop environment ------------------------------------ */

/** Soil above this moisture grows lush (×1.35); below it crops crawl (×0.55). */
export const MOIST_SOIL_GROWTH = 1.35;
export const DRY_SOIL_GROWTH = 0.55;
export const SPRINKLER_MIST_GROWTH = 1.18;
export const WARM_SUN_GROWTH = 1.2;
export const RAIN_GROWTH = 1.25;
export const STORM_GROWTH = 0.85;
export const POLLINATOR_GROWTH = 1.15;
export const POND_GROUNDWATER_GROWTH = 1.15;
export const LADYBUG_SOIL_GROWTH = 1.1;
export const PEST_GROWTH_PENALTY = 0.35;
/** Happy grazing livestock enrich nearby soil (×1.12 "Pasture Compost"). */
export const PASTURE_COMPOST_GROWTH = 1.12;
export const PASTURE_COMPOST_RADIUS = 4;
export const PASTURE_COMPOST_MIN_HAPPINESS = 65;
/** Chebyshev radius searched for pollinator blooms and pond groundwater. */
export const ECO_NEIGHBOR_RADIUS = 3;
/** A sunflower / fruit tree counts as a pollinator bloom from this growth on. */
export const POLLINATOR_BLOOM_GROWTH = 0.5;
/** Wildflowers above this bloom level attract pollinators. */
export const POLLINATOR_WILDFLOWER = 0.55;

const POLLINATOR_CROPS: ReadonlySet<CropId> = new Set<CropId>(["sunflower", "apple_tree", "peach_tree"]);

/* Living soil, rotation & seasons ---------------------------------- */

/** Fertility assumed for tiles from saves that predate living soil. */
export const DEFAULT_FERTILITY = 0.72;
/** Fertility of fresh meadow / soil on a brand-new farm. */
export const INITIAL_FERTILITY = 0.75;
export const RICH_SOIL_THRESHOLD = 0.8;
export const TIRED_SOIL_THRESHOLD = 0.35;
export const RICH_SOIL_GROWTH = 1.18;
export const TIRED_SOIL_GROWTH = 0.78;
export const CROP_ROTATION_GROWTH = 1.15;
export const SEASON_AFFINITY_GROWTH = 1.2;
export const WINTER_FROST_GROWTH = 0.65;
/** Chebyshev radius of a lantern's frost-protecting warmth. */
export const LANTERN_WARMTH_RADIUS = 3;
export const MIN_FERTILITY = 0.15;

/** Fertility restored per second (before scaling) by each organic source. */
export const FERTILITY_RAIN_RATE = 0.00012;
export const FERTILITY_DEW_RATE = 0.00008;
export const FERTILITY_COMPOST_RATE = 0.0001;
export const FERTILITY_POND_RATE = 0.00004;

/** Living soil fertility of a tile (0..1, defaults to 0.72 for old saves). */
export function fertilityOf(tile: FarmTile): number {
  const f = tile.fertility;
  return typeof f === "number" && Number.isFinite(f) ? clamp(f, 0, 1) : DEFAULT_FERTILITY;
}

/** Applies a harvested crop's soil impact and remembers it for rotation. */
export function applyHarvestToSoil(tile: FarmTile, cropId: CropId): void {
  const def = CROP_CATALOG[cropId];
  tile.fertility = clamp(fertilityOf(tile) + (def?.soilDelta ?? 0), MIN_FERTILITY, 1);
  tile.lastCropId = cropId;
}

/* Quality tiers & giant prize crops -------------------------------- */

/** Environment multiplier from which Heirloom quality becomes likely. */
export const HEIRLOOM_ENV_THRESHOLD = 2.1;
/** Environment multiplier from which Fine quality becomes likely. */
export const FINE_ENV_THRESHOLD = 1.45;
/** Environment multiplier a giant-capable crop needs to have a chance at growing Giant. */
export const GIANT_ENV_THRESHOLD = 1.6;
export const GIANT_BASE_CHANCE = 0.28;
export const GIANT_SCRAPBOOK_BONUS = 0.1;

/** Roll the quality tier for a crop ripening with environment multiplier `env`. */
export function rollCropQuality(
  state: FarmState,
  env: number,
  roll: number,
  pollinated: boolean,
  opts: { beePollinated?: boolean; orchard?: boolean; nowMs?: number } = {}
): QualityTier {
  let heirloom = env >= HEIRLOOM_ENV_THRESHOLD ? 0.55 : env >= FINE_ENV_THRESHOLD ? 0.12 : 0.02;
  let fine = env >= HEIRLOOM_ENV_THRESHOLD ? 0.4 : env >= FINE_ENV_THRESHOLD ? 0.6 : env >= 1.1 ? 0.2 : 0.05;
  if (hasScrapbook(state, "first_heirloom")) {
    heirloom += 0.05;
    fine += 0.05;
  }
  // Farmer affinity: a crew seasoned in crop work coaxes out finer harvests.
  const skill = crewSkill(state, "crops");
  heirloom += skill * 0.08;
  fine += skill * 0.05;
  if (pollinated) fine += 0.05;
  // Cedar Apiary bees: +12% Fine/Heirloom luck.
  if (opts.beePollinated) {
    heirloom += BEE_QUALITY_BOOST / 2;
    fine += BEE_QUALITY_BOOST / 2;
  }
  // Field Sketch · Orchard Songbird: +5% orchard luck.
  if (opts.orchard && hasScrapbook(state, "sketch_songbird")) heirloom += SONGBIRD_LUCK;
  // A warm Hearth meal (e.g. Orchard Honey Tart) coaxes out Heirloom harvests.
  if (typeof opts.nowMs === "number") heirloom += activeHearthMeal(state, opts.nowMs)?.heirloomBonus ?? 0;
  if (roll < heirloom) return "heirloom";
  if (roll < heirloom + fine) return "fine";
  return "common";
}

/** Ripening bookkeeping: pollination, quality tier and (rarely) a Giant Prize Crop. */
export function finalizeRipeCrop(state: FarmState, tile: FarmTile, crop: CropInstance, env: number, nowMs: number): void {
  const def = CROP_CATALOG[crop.id];
  const beeNear = isNearBeehive(state, tile.x, tile.z);
  crop.pollinated = scanEcoNeighbors(state, tile).pollinators || beeNear;
  const seedKey = Math.floor((crop.plantedAt ?? 0) / 1000);
  const roll = hash01(state.seed, tile.x, tile.z, seedKey, crop.regrowHarvests, 0x9a11);
  crop.quality = rollCropQuality(state, env, roll, crop.pollinated, { beePollinated: beeNear, orchard: !!def?.isTree, nowMs });
  crop.isGiant = false;
  delete crop.cultivar;
  if (def?.canGrowGiant && env >= GIANT_ENV_THRESHOLD) {
    const chance = GIANT_BASE_CHANCE + (hasScrapbook(state, "giant_prize") ? GIANT_SCRAPBOOK_BONUS : 0) + (beeNear ? BEE_QUALITY_BOOST : 0);
    if (hash01(state.seed, tile.x, tile.z, seedKey, 0x61a7) < chance) {
      crop.isGiant = true;
      crop.quality = "heirloom";
      pushFarmEvent(state, `A Giant ${def.name} grew in your field!`, "success", nowMs, "giant");
    }
  }
  if (!crop.isGiant && crop.pollinated) {
    const cultivar = rollCultivar(state, tile, crop, beeNear, seedKey);
    if (cultivar) {
      crop.cultivar = cultivar;
      crop.quality = "heirloom";
      pushFarmEvent(state, `A rare ${CULTIVAR_CATALOG[cultivar].name} cross-pollinated in your field!`, "success", nowMs, "cultivar");
    }
  }
}

/* Cozy ecology: Cedar Apiary, Glass Conservatory, Compost Tumbler & cultivars */

/** Chebyshev radius of a Cedar Apiary's pollinating bees. */
export const BEEHIVE_RADIUS = 4;
/** Bees add +12% Fine/Heirloom (and Giant) crop luck. */
export const BEE_QUALITY_BOOST = 0.12;
/** Field Sketch · Orchard Songbird: +5% orchard & honey luck. */
export const SONGBIRD_LUCK = 0.05;
/** Seconds for a hive to fill a jar of honey in neutral conditions. */
export const HONEY_FILL_SECONDS = 140;
/** Chebyshev radius of the Glass Conservatory's warmth. */
export const GREENHOUSE_RADIUS = 4;
/** Extra growth near a freshly vented & misted conservatory. */
export const CONSERVATORY_GROWTH = 1.15;
/** How long venting a conservatory keeps its +15% Conservatory Warmth. */
export const GREENHOUSE_ACTIVE_MS = 300_000;
/** Seconds for a Compost Tumbler to fully cure in neutral conditions. */
export const COMPOST_CURE_SECONDS = 180;
/** Hedge trimmings or ditch silt add this much compost charge. */
export const COMPOST_CHORE_BOOST = 0.25;
/** Spreading compost uses this much charge. */
export const COMPOST_APPLY_COST = 0.5;
/** Fertility one spread of compost adds to a soil bed. */
export const COMPOST_FERTILITY_BOOST = 0.3;
/** Cultivar cross-pollination needs this rich a soil bed. */
export const CULTIVAR_MIN_FERTILITY = 0.78;
export const CULTIVAR_BASE_CHANCE = 0.22;
export const CULTIVAR_BEE_BONUS = 0.1;
export const CULTIVAR_KEEPSAKE_BONUS = 0.06;
/** Companion crop search radius (widened to 4 near a beehive). */
export const CULTIVAR_COMPANION_RADIUS = 2;

/** Positions of every anchor tile of `type` on unlocked land. */
function anchorsOf(state: FarmState, type: StructureType): FarmTile[] {
  const unlocked = new Set(state.unlockedParcels);
  const out: FarmTile[] = [];
  for (const t of state.tiles) if (t.structure?.type === type && !t.structure.isPart && unlocked.has(t.parcelId)) out.push(t);
  return out;
}

/** Is (x, z) within reach of a Cedar Apiary's bees? */
export function isNearBeehive(state: FarmState, x: number, z: number, r = BEEHIVE_RADIUS): boolean {
  const unlocked = new Set(state.unlockedParcels);
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const t = getTile(state, x + dx, z + dz);
      if (t?.structure?.type === "beehive" && unlocked.has(t.parcelId)) return true;
    }
  }
  return false;
}

/** Is (x, z) warmed by an unlocked Glass Conservatory (any footprint tile within 4)? */
export function isGreenhouseWarmed(state: FarmState, x: number, z: number): boolean {
  const unlocked = new Set(state.unlockedParcels);
  const r = GREENHOUSE_RADIUS;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const t = getTile(state, x + dx, z + dz);
      if (t?.structure?.type === "greenhouse" && unlocked.has(t.parcelId)) return true;
    }
  }
  return false;
}

export interface HiveBloomScan {
  sunflower: boolean;
  blossom: boolean;
  /** Number of blooming flowers / sunflowers / fruit trees within reach. */
  blooms: number;
}

/** Blooms around a hive: drives honey speed, variety and quality. */
export function scanHiveBlooms(state: FarmState, x: number, z: number): HiveBloomScan {
  const out: HiveBloomScan = { sunflower: false, blossom: false, blooms: 0 };
  const r = BEEHIVE_RADIUS;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const n = getTile(state, x + dx, z + dz);
      if (!n) continue;
      const c = n.crop;
      if (c && c.growth >= POLLINATOR_BLOOM_GROWTH) {
        if (c.id === "sunflower") {
          out.sunflower = true;
          out.blooms++;
        } else if (c.id === "apple_tree" || c.id === "peach_tree") {
          out.blossom = true;
          out.blooms++;
        }
      } else if (n.wildflower > POLLINATOR_WILDFLOWER) out.blooms++;
    }
  }
  return out;
}

export function honeyVarietyFor(scan: HiveBloomScan): HoneyVariety {
  return scan.sunflower ? "sunflower" : scan.blossom ? "blossom" : "meadow";
}

/** Roll a jar's quality: rich blooms, the songbird sketch & hearth meals favor Fine/Heirloom. */
export function rollHoneyQuality(state: FarmState, scan: HiveBloomScan, roll: number, nowMs: number): QualityTier {
  const richness = Math.min(1, scan.blooms / 12);
  let heirloom = 0.06 + richness * 0.3 + (scan.sunflower || scan.blossom ? 0.08 : 0);
  let fine = 0.25 + richness * 0.25;
  if (hasScrapbook(state, "sketch_songbird")) heirloom += SONGBIRD_LUCK;
  heirloom += activeHearthMeal(state, nowMs)?.heirloomBonus ?? 0;
  fine += crewSkill(state, "artisan") * 0.05;
  if (roll < heirloom) return "heirloom";
  if (roll < heirloom + fine) return "fine";
  return "common";
}

/** Has `cropId` (growing) within `r` tiles of (x, z)? */
function hasCropNear(state: FarmState, x: number, z: number, cropId: CropId, r: number): boolean {
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx === 0 && dz === 0) continue;
      if (getTile(state, x + dx, z + dz)?.crop?.id === cropId) return true;
    }
  }
  return false;
}

/** Rare cross-pollinated heirloom cultivar roll for a ripening pollinated crop (null when none). */
export function rollCultivar(state: FarmState, tile: FarmTile, crop: CropInstance, beeNear: boolean, seedKey: number): CultivarId | null {
  if (fertilityOf(tile) < CULTIVAR_MIN_FERTILITY) return null;
  const radius = beeNear ? BEEHIVE_RADIUS : CULTIVAR_COMPANION_RADIUS;
  for (const id of CULTIVAR_IDS) {
    const def = CULTIVAR_CATALOG[id];
    if (def.parentCrop !== crop.id) continue;
    if (!hasCropNear(state, tile.x, tile.z, def.companionCrop, radius)) continue;
    const chance = CULTIVAR_BASE_CHANCE + (beeNear ? CULTIVAR_BEE_BONUS : 0) + (hasScrapbook(state, "rare_cultivar") ? CULTIVAR_KEEPSAKE_BONUS : 0);
    if (hash01(state.seed, tile.x, tile.z, seedKey, crop.regrowHarvests, 0xc017) < chance) return id;
  }
  return null;
}

/** Hives fill with varietal honey; compost tumblers slowly cure. */
function tickHivesAndCompost(state: FarmState, dt: number, nowMs: number, pasture: Point[]): void {
  const season = currentSeason(state);
  const seasonRate = season === "spring" || season === "summer" ? 1.3 : season === "winter" ? 0.6 : 1;
  for (const t of anchorsOf(state, "beehive")) {
    const s = t.structure!;
    const scan = scanHiveBlooms(state, t.x, t.z);
    s.honeyVariety = honeyVarietyFor(scan);
    const bloomRate = scan.sunflower || scan.blossom || scan.blooms > 0 ? 1.25 : 1;
    const p = typeof s.honeyProgress === "number" && Number.isFinite(s.honeyProgress) ? s.honeyProgress : 0;
    if (p < 1) {
      s.honeyProgress = Math.min(1, p + (dt / HONEY_FILL_SECONDS) * seasonRate * bloomRate);
      if (s.honeyProgress >= 1 && !hasRecentEvent(state, "honey", 120_000, nowMs)) {
        pushFarmEvent(state, "A Cedar Apiary is brimming with golden honey — ready to collect!", "success", nowMs, "honey");
      }
    }
  }
  const compostRadius = radiusOf("compost_bin");
  const structures = collectStructures(state);
  const animals: Point[] = [...pasture, ...(state.animals ?? []).map((a) => [Math.floor(a.x), Math.floor(a.z)] as const)];
  for (const t of anchorsOf(state, "compost_bin")) {
    const s = t.structure!;
    const c = typeof s.compostCharge === "number" && Number.isFinite(s.compostCharge) ? s.compostCharge : 0;
    if (c >= 1) continue;
    let rate = 1;
    if (withinRadius(animals, t.x, t.z, compostRadius)) rate *= 1.3;
    if (withinRadius(structures.get("hedgerow"), t.x, t.z, compostRadius)) rate *= 1.2;
    s.compostCharge = Math.min(1, c + (dt / COMPOST_CURE_SECONDS) * rate);
  }
}

export interface CropEnvironmentInfo {
  /** Combined growth-speed multiplier applied to the crop's base grow time. */
  multiplier: number;
  /** Human-readable factors in application order, e.g. "Moist Soil", "Pollinators". */
  factors: string[];
}

/** Pre-gathered machine positions so per-tile environment checks stay cheap. */
export interface CropEnvironmentContext {
  structures: Map<StructureType, Point[]>;
  /** Sprinklers currently misting, with their effective radius. */
  sprinklers: Array<{ x: number; z: number; r: number }>;
  /** Windmills a farmer recently operated. */
  activeWindmills: Point[];
  /** Tiles of happy cows & sheep (Pasture Compost); gathered on demand when omitted. */
  pastureAnimals?: Point[];
  /** Greenhouse tiles a farmer recently vented (Conservatory Warmth); gathered on demand when omitted. */
  activeGreenhouses?: Point[];
}

/** Tiles where a happy cow or sheep currently stands. */
export function collectPastureAnimals(state: FarmState): Point[] {
  const out: Point[] = [];
  for (const a of state.animals ?? []) {
    if (a.species !== "cow" && a.species !== "sheep") continue;
    if (a.happiness < PASTURE_COMPOST_MIN_HAPPINESS) continue;
    out.push([Math.floor(a.x), Math.floor(a.z)]);
  }
  return out;
}

/** Snapshot machines without mutating them (sprinkler pressure is not drained). */
function buildEnvironmentContext(state: FarmState, nowMs: number): CropEnvironmentContext {
  const unlocked = new Set(state.unlockedParcels);
  const ctx: CropEnvironmentContext = {
    structures: collectStructures(state),
    sprinklers: [],
    activeWindmills: [],
    pastureAnimals: collectPastureAnimals(state),
    activeGreenhouses: [],
  };
  for (const t of state.tiles) {
    const own = t.structure;
    if (!own || !unlocked.has(t.parcelId)) continue;
    const s = liveStructureOf(state, t) ?? own;
    if (s.type === "sprinkler" && !own.isPart) {
      const charge = typeof s.charge === "number" ? s.charge : SPRINKLER_DEFAULT_CHARGE;
      if (isMachineActive(s, nowMs)) ctx.sprinklers.push({ x: t.x, z: t.z, r: SPRINKLER_BOOSTED_RADIUS });
      else if (charge > SPRINKLER_MIN_CHARGE) ctx.sprinklers.push({ x: t.x, z: t.z, r: radiusOf("sprinkler") });
    } else if (s.type === "windmill" && isMachineActive(s, nowMs)) {
      ctx.activeWindmills.push([t.x, t.z]);
    } else if (s.type === "greenhouse" && isMachineActive(s, nowMs)) {
      ctx.activeGreenhouses!.push([t.x, t.z]);
    }
  }
  return ctx;
}

function scanEcoNeighbors(state: FarmState, tile: FarmTile): { pollinators: boolean; pond: boolean } {
  let pollinators = false;
  let pond = false;
  const r = ECO_NEIGHBOR_RADIUS;
  for (let dz = -r; dz <= r && !(pollinators && pond); dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx === 0 && dz === 0) continue;
      const n = getTile(state, tile.x + dx, tile.z + dz);
      if (!n) continue;
      if (n.ground === "water") pond = true;
      if (!pollinators) {
        const c = n.crop;
        if (c && POLLINATOR_CROPS.has(c.id) && c.growth >= POLLINATOR_BLOOM_GROWTH) pollinators = true;
        else if (n.wildflower > POLLINATOR_WILDFLOWER) pollinators = true;
        else if (n.structure?.type === "hedgerow" && Math.max(Math.abs(dx), Math.abs(dz)) <= HEDGEROW_POLLINATOR_RADIUS) pollinators = true;
      }
    }
  }
  return { pollinators, pond };
}

/**
 * How lush is this crop's organic environment? Returns the combined growth
 * multiplier plus the human-readable factors behind it (for the HUD).
 * Dry, bare soil crawls along at ×0.55, while a watered crop beside
 * pollinators, pond water, sprinklers, ladybugs, a windmill, happy grazing
 * livestock and cozy world events (rainbows, butterflies) can grow ~3–4× faster.
 */
export function computeCropEnvironment(
  state: FarmState,
  tile: FarmTile,
  nowMs: number,
  ctx?: CropEnvironmentContext
): CropEnvironmentInfo {
  const env = ctx ?? buildEnvironmentContext(state, nowMs);
  const factors: string[] = [];
  let mult = 1;
  const apply = (m: number, label: string) => {
    mult *= m;
    factors.push(label);
  };

  // 1. Soil moisture
  if (tile.moisture > WATERED_THRESHOLD) apply(MOIST_SOIL_GROWTH, "Moist Soil");
  else apply(DRY_SOIL_GROWTH, "Dry Soil");

  // 2. Sprinkler microclimate
  if (env.sprinklers.length > 0 && inSprinklerSpray(env.sprinklers, tile.x, tile.z)) apply(SPRINKLER_MIST_GROWTH, "Sprinkler Mist");

  // 3. Weather & sun
  const clock = state.clock;
  if (clock.weather === "sunny" && clock.timeOfDay >= 0.22 && clock.timeOfDay <= 0.82) apply(WARM_SUN_GROWTH, "Warm Sun");
  else if (clock.weather === "rain") apply(RAIN_GROWTH, "Nourishing Rain");
  else if (clock.weather === "storm") apply(STORM_GROWTH, "Storm Wind");

  // 4 & 5. Pollinators and pond groundwater
  const eco = scanEcoNeighbors(state, tile);
  if (eco.pollinators || withinRadius(env.structures.get("beehive"), tile.x, tile.z, BEEHIVE_RADIUS)) apply(POLLINATOR_GROWTH, "Pollinators");
  if (eco.pond) apply(POND_GROUNDWATER_GROWTH, "Pond Groundwater");

  // 6. Eco soil health
  if (withinRadius(env.structures.get("ladybug_box"), tile.x, tile.z, radiusOf("ladybug_box"))) apply(LADYBUG_SOIL_GROWTH, "Ladybug Soil");

  // 6b. Living soil fertility & organic crop rotation
  const fertility = fertilityOf(tile);
  if (fertility >= RICH_SOIL_THRESHOLD) apply(RICH_SOIL_GROWTH, "Rich Soil");
  else if (fertility < TIRED_SOIL_THRESHOLD) apply(TIRED_SOIL_GROWTH, "Tired Soil");
  if (tile.crop && tile.lastCropId && tile.lastCropId !== tile.crop.id) apply(CROP_ROTATION_GROWTH, "Crop Rotation");

  // 6c. Seasons: crops love their season; winter frost nips unprotected beds
  const season = currentSeason(state);
  // A Glass Conservatory keeps beds in Best Season warmth year-round, frost-free.
  const greenhouse = withinRadius(env.structures.get("greenhouse"), tile.x, tile.z, GREENHOUSE_RADIUS);
  if (tile.crop && CROP_CATALOG[tile.crop.id]?.bestSeasons?.includes(season)) {
    apply(SEASON_AFFINITY_GROWTH, `${SEASON_META[season].label} Affinity`);
  } else if (tile.crop && greenhouse) {
    apply(SEASON_AFFINITY_GROWTH, "Greenhouse Warmth");
  }
  const lanternLit = withinRadius(env.structures.get("lantern"), tile.x, tile.z, LANTERN_WARMTH_RADIUS);
  const solstice = isFrostShieldedByLanterns(state, nowMs);
  if (season === "winter") {
    if (greenhouse) apply(1, "Greenhouse Shelter");
    else if (solstice) apply(1, "Solstice Lanterns");
    else if (lanternLit) apply(1, "Lantern Warmth");
    else apply(WINTER_FROST_GROWTH, "Winter Frost");
  }
  // 6d. Gentle gusty frost: hedgerow windbreaks (or lantern warmth) keep beds cozy.
  if (clock.gustyFrost) {
    if (greenhouse) {
      if (season !== "winter") apply(1, "Greenhouse Shelter");
    } else if (solstice) {
      if (season !== "winter") apply(1, "Solstice Lanterns");
    } else if (isWindbreakSheltered(state, tile.x, tile.z)) apply(1, "Hedgerow Shelter");
    else if (!lanternLit) apply(GUSTY_FROST_GROWTH, "Gusty Frost");
  }
  // 6e. A freshly vented & misted conservatory adds Conservatory Warmth.
  const vented = env.activeGreenhouses ?? buildEnvironmentContext(state, nowMs).activeGreenhouses;
  if (vented && vented.length > 0 && withinRadius(vented, tile.x, tile.z, GREENHOUSE_RADIUS)) apply(CONSERVATORY_GROWTH, "Conservatory Warmth");

  // 7. Fertile parcel biome
  const parcel = PARCEL_CATALOG[tile.parcelId];
  const bonus = parcel?.growthBonus ?? 0;
  if (bonus > 0) apply(1 + bonus, `${parcel.name} +${Math.round(bonus * 100)}%`);

  // 8. Windmill breeze
  const windmillRadius = radiusOf("windmill");
  if (withinRadius(env.activeWindmills, tile.x, tile.z, windmillRadius)) apply(WINDMILL_ACTIVE_GROWTH, "Windmill Breeze+");
  else if (withinRadius(env.structures.get("windmill"), tile.x, tile.z, windmillRadius)) apply(WINDMILL_PASSIVE_GROWTH, "Windmill Breeze");

  // 9. Pasture compost from happy grazing livestock nearby
  const pasture = env.pastureAnimals ?? collectPastureAnimals(state);
  if (withinRadius(pasture, tile.x, tile.z, PASTURE_COMPOST_RADIUS)) apply(PASTURE_COMPOST_GROWTH, "Pasture Compost");

  // 10. Cozy world events
  if (isWorldEventActive(state, "rainbow_bloom", nowMs)) apply(RAINBOW_CROP_GROWTH, "Sunbreak Rainbow");
  if (isWorldEventActive(state, "butterfly_swarm", nowMs)) apply(BUTTERFLY_CROP_GROWTH, "Butterfly Drift");
  const picnic = celebrationCropGrowth(state, nowMs);
  if (picnic > 1) apply(picnic, "Blossom Picnic");

  // 11. Pests
  if (tile.pest) apply(PEST_GROWTH_PENALTY, "Pests!");

  return { multiplier: mult, factors };
}

function choosePest(tile: FarmTile, rng: () => number, hedgehogs = false): PestType | null {
  const crop = tile.crop;
  if (!crop) return null;
  const def = CROP_CATALOG[crop.id];
  const options: PestType[] = [];
  if (crop.growth >= 0.55 || def.isTree || def.category === "grain") options.push("crow");
  if (LEAFY_CROPS.has(crop.id)) options.push("aphids");
  if (tile.moisture > 0.6 && !def.isTree) options.push("slugs");
  if (options.length === 0) return null;
  const pick = options[Math.floor(rng() * options.length)];
  // Field Sketch · Dusk Hedgehog: friendly hedgehogs keep most slugs away.
  if (pick === "slugs" && hedgehogs && rng() < 0.6) return null;
  return pick;
}

/**
 * Living crops, soil moisture, machinery & organic pests.
 * Crops never die — dry soil just slows growth so offline time stays cozy.
 */
export function tickCropsAndFlora(
  state: FarmState,
  dtSeconds: number,
  nowMs: number
): { cropsRipened: number; pestsArrived: number; wildflowersGrown: number; coinsFromWindmill: number } {
  const dt = Math.max(0, dtSeconds);
  const result = { cropsRipened: 0, pestsArrived: 0, wildflowersGrown: 0, coinsFromWindmill: 0 };
  if (dt === 0) return result;

  const clock = state.clock;
  const unlocked = new Set(state.unlockedParcels);
  const structures = collectStructures(state);
  // Coins are earned per windmill building (anchor tiles), never per footprint tile.
  const windmillCount = countBuildings(state, "windmill");
  const towers = collectWaterTowers(state, unlocked);
  // A farmer's pumping wears off: drop back to passive cistern pressure.
  let pumpingEnded = false;
  for (const tw of towers) {
    const s = tw.anchor.structure;
    if (s && typeof s.activeUntil === "number" && s.activeUntil <= nowMs) {
      delete s.activeUntil;
      pumpingEnded = true;
    }
  }
  if (pumpingEnded) recomputeIrrigation(state, nowMs);
  const machines = prepareMachines(state, dt, nowMs, unlocked, towers);
  const towerFed = towers.map((tw) => towerFeedsWetDitch(state, tw));
  const boosted = machines.boostedGuardians;
  const rng = createRng(hash32(state.seed, Math.floor(nowMs), 0xc0ffee));
  const night = isNightTime(clock.timeOfDay);
  const rainy = isRainy(clock.weather) || clock.rainIntensity > 0.15;
  // Morning dew: the cozy world event, or the quiet dawn hours on any non-stormy day.
  const dew = isWorldEventActive(state, "morning_dew", nowMs) || (clock.timeOfDay >= 0.2 && clock.timeOfDay <= 0.3 && clock.weather !== "storm");

  let dryRate = 0;
  if (clock.weather === "sunny") dryRate = 0.0011;
  else if (clock.weather === "breezy") dryRate = 0.0016;
  dryRate *= (night ? 0.45 : 1) * (1 + clock.windStrength * 0.3);
  const drySpell = !!clock.drySpell;
  const season = currentSeason(state);
  let clogCandidates: FarmTile[] | null = null;
  let anyClogged = false;

  const envCtx: CropEnvironmentContext = {
    structures,
    sprinklers: machines.sprinklers,
    activeWindmills: machines.activeWindmills,
    pastureAnimals: collectPastureAnimals(state),
    activeGreenhouses: machines.activeGreenhouses,
  };
  const hedgehogSketch = hasScrapbook(state, "sketch_hedgehog");

  for (const tile of state.tiles) {
    if (!unlocked.has(tile.parcelId)) continue;
    if (tile.ground === "water") {
      tile.moisture = 1;
      continue;
    }

    // ---- Irrigation ditches & hedgerows bookkeeping ----
    if (tile.hasDitch) {
      if (tile.ditchClogged) anyClogged = true;
      else if (tile.ditchWet) (clogCandidates ??= []).push(tile);
    }
    if (tile.structure?.type === "hedgerow" && !tile.structure.isPart && !tile.structure.overgrown) {
      if ((season === "spring" || season === "summer") && rng() < dt / HEDGEROW_OVERGROW_SECONDS) {
        tile.structure.overgrown = true;
        if (!hasRecentEvent(state, "hedge", 120_000, nowMs)) {
          pushFarmEvent(state, "A hedgerow has grown a little wild — a light trim would tidy it.", "info", nowMs, "hedge");
        }
      }
    }

    // ---- Moisture ----
    let m = tile.moisture;
    const irrigated = tile.ground === "soil" && isDitchFedTile(state, tile);
    // Groundwater seeping from a nearby Cedar Water Tower (fuller when it feeds a wet ditch).
    let towerTarget = 0;
    if (tile.ground === "soil") {
      for (let i = 0; i < towers.length; i++) {
        if (distanceToTower(towers[i], tile.x, tile.z) > TOWER_GROUNDWATER_RADIUS) continue;
        towerTarget = Math.max(towerTarget, towerFed[i] ? DITCH_MOISTURE_TARGET : TOWER_GROUNDWATER_TARGET);
      }
    }
    if (clock.rainIntensity > 0.05) m += clock.rainIntensity * dt * 0.02;
    else {
      // Gentle summer dry spell: unirrigated, unsheltered beds dry out 1.8× faster.
      const spell = drySpell && tile.ground === "soil" && !irrigated && towerTarget === 0 && !isWindbreakSheltered(state, tile.x, tile.z);
      m -= dryRate * (spell ? DRY_SPELL_DRAIN : 1) * dt;
    }
    if (m < 0.92 && machines.sprinklers.length > 0 && inSprinklerSpray(machines.sprinklers, tile.x, tile.z)) {
      m = Math.min(0.92, m + dt * 0.06);
    }
    if (irrigated && m < DITCH_MOISTURE_TARGET) m = Math.min(DITCH_MOISTURE_TARGET, m + dt * DITCH_REFILL_RATE);
    if (towerTarget > 0 && m < towerTarget) m = Math.min(towerTarget, m + dt * DITCH_REFILL_RATE);

    // ---- Grass recovery & wildflowers ----
    if (tile.grazed > 0) {
      tile.grazed = clamp(tile.grazed - dt * 0.0018 * (rainy ? 1.6 : 1), 0, 1);
    }
    const meadow = tile.ground === "grass" || tile.ground === "meadow_flower";
    if (meadow && !tile.structure && !tile.crop) {
      if (tile.wildflower < 0.3) {
        if (tile.grazed < 0.3) {
          const chance =
            (dt / 5400) * (tile.ground === "meadow_flower" ? 3 : 1) * (rainy ? 1.5 : 1);
          if (rng() < chance) {
            tile.wildflower = 0.35 + rng() * 0.1;
            result.wildflowersGrown++;
          }
        }
      } else if (tile.wildflower < 1 && tile.grazed < 0.5) {
        tile.wildflower = Math.min(1, tile.wildflower + dt * 0.0006);
      }
      if (tile.grazed > 0.6) tile.wildflower = Math.max(0, tile.wildflower - dt * 0.002);
    }

    // ---- Living soil slowly restores itself ----
    if (tile.ground === "soil") {
      let restore = 0;
      if (clock.rainIntensity > 0.05) restore += FERTILITY_RAIN_RATE * clock.rainIntensity;
      if (dew) restore += FERTILITY_DEW_RATE;
      if (withinRadius(envCtx.pastureAnimals, tile.x, tile.z, PASTURE_COMPOST_RADIUS)) restore += FERTILITY_COMPOST_RATE;
      if (restore > 0 || tile.fertility === undefined) {
        const nearPond = scanEcoNeighbors(state, tile).pond;
        if (nearPond) restore += FERTILITY_POND_RATE;
        tile.fertility = clamp(fertilityOf(tile) + restore * dt, 0, 1);
      }
    }

    // ---- Crops ----
    const crop = tile.crop;
    if (crop) {
      const def = CROP_CATALOG[crop.id];

      // Pests: eco-control clears them, otherwise they linger and slow growth.
      if (tile.pest) {
        const p = tile.pest;
        if (isPestGuarded(structures, p.type, tile.x, tile.z, night, boosted)) {
          const owlBoost = withinRadius(structures.get("owl_perch"), tile.x, tile.z, radiusOf("owl_perch"));
          p.severity -= dt * (owlBoost && night ? 0.25 : 0.12);
          if (p.severity <= 0) {
            tile.pest = null;
            state.stats.pestsCleared++;
          }
        } else {
          p.severity = Math.min(1, p.severity + dt * 0.003);
        }
      } else {
        const chance = (dt / 5000) * (night ? 1.2 : 1);
        if (rng() < chance) {
          const type = choosePest(tile, rng, hedgehogSketch);
          if (type && !isPestGuarded(structures, type, tile.x, tile.z, night, boosted)) {
            tile.pest = { type, spawnedAt: nowMs, severity: 0.25 };
            result.pestsArrived++;
          }
        }
      }

      if (crop.growth < 1) {
        const duration =
          crop.regrowHarvests > 0 && def.regrowSeconds ? def.regrowSeconds : def.growSeconds;
        // Environment reads the freshly updated soil moisture for this step.
        tile.moisture = clamp(m, tile.ground === "soil" ? 0.08 : 0.12, 1);
        const mult = computeCropEnvironment(state, tile, nowMs, envCtx).multiplier;
        const prev = crop.growth;
        crop.growth = Math.min(1, prev + (dt / Math.max(1, duration)) * mult);
        if (prev < 1 && crop.growth >= 1) {
          result.cropsRipened++;
          finalizeRipeCrop(state, tile, crop, mult, nowMs);
        }
        // Thirsty growing plants drink a little from the soil.
        m -= dt * 0.0004;
      }
    }

    tile.moisture = clamp(m, tile.ground === "soil" ? 0.08 : 0.12, 1);
  }

  // ---- Autumn leaves & storm silt occasionally clog one wet ditch ----
  const candidates = clogCandidates as FarmTile[] | null;
  if (!anyClogged && candidates && candidates.length > 0 && (season === "autumn" || clock.weather === "storm")) {
    if (rng() < dt / DITCH_CLOG_SECONDS) {
      const t = candidates[Math.floor(rng() * candidates.length)];
      t.ditchClogged = true;
      recomputeIrrigation(state, nowMs);
      pushFarmEvent(
        state,
        season === "autumn" ? "Fallen leaves clogged an irrigation ditch — clear it to restore the flow." : "Storm silt clogged an irrigation ditch — clear it to restore the flow.",
        "warn",
        nowMs,
        "ditch-clog"
      );
    }
  }

  // ---- Cedar Apiary honey & Compost Tumbler curing ----
  tickHivesAndCompost(state, dt, nowMs, envCtx.pastureAnimals ?? []);

  // ---- Windmill artisan milling coins ----
  if (windmillCount > 0) {
    for (let i = 0; i < windmillCount; i++) {
      const expected = (dt / 120) * (0.5 + clock.windStrength); // ~30 coins/hour
      let coins = Math.floor(expected);
      if (rng() < expected - coins) coins++;
      result.coinsFromWindmill += coins;
    }
    if (result.coinsFromWindmill > 0) {
      state.coins += result.coinsFromWindmill;
      state.stats.totalCoinsEarned += result.coinsFromWindmill;
    }
  }

  return result;
}


/* ------------------------------------------------------------------ */
/* SimFarm Wave 2: pond-fed gravity irrigation & hedgerow windbreaks   */
/* ------------------------------------------------------------------ */

/** Water flows by gravity into a ditch at most this much higher than its source. */
export const DITCH_GRAVITY_RISE = 0.045;
/** A Shoreline Pump pushes ditch water up to this much higher per tile. */
export const PUMP_PRESSURE_RISE = 0.22;
/** Ditch-fed beds are gently topped up toward this moisture. */
export const DITCH_MOISTURE_TARGET = 0.8;
export const DITCH_REFILL_RATE = 0.05;
/** Mean seconds between ditch clogs while autumn leaves fall or a storm blows. */
export const DITCH_CLOG_SECONDS = 900;
/** Moisture drain multiplier on exposed beds during a dry spell. */
export const DRY_SPELL_DRAIN = 1.8;
/** Growth multiplier on exposed beds during gusty frost. */
export const GUSTY_FROST_GROWTH = 0.82;
/** Tiles upwind a hedgerow can shelter. */
export const WINDBREAK_REACH = 4;
/** Hedgerows within this Chebyshev radius count as pollinator habitat. */
export const HEDGEROW_POLLINATOR_RADIUS = 2;
/** Mean seconds before a hedgerow grows wild in spring/summer. */
export const HEDGEROW_OVERGROW_SECONDS = 7200;

const ORTHO: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Unit vector each prevailing wind blows toward. */
export const WIND_VECTORS: Record<WindDirection, readonly [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

/** A wet ditch that is not clogged carries water. */
function flowingDitch(t: FarmTile | null | undefined): boolean {
  return !!t && !!t.hasDitch && !!t.ditchWet && !t.ditchClogged;
}

/** Is this tile on (or orthogonally beside) a flowing irrigation ditch? */
export function isDitchFedTile(state: FarmState, tile: FarmTile): boolean {
  if (flowingDitch(tile)) return true;
  for (const [dx, dz] of ORTHO) if (flowingDitch(getTile(state, tile.x + dx, tile.z + dz))) return true;
  return false;
}

/** A passively standing Cedar Water Tower pushes ditch water up to this much higher per tile. */
export const TOWER_GRAVITY_RISE = 0.14;
/** Soil within this Chebyshev distance of a water tower's footprint gets a groundwater buffer. */
export const TOWER_GROUNDWATER_RADIUS = 3;
/** Groundwater buffer target near a water tower without a wet ditch. */
export const TOWER_GROUNDWATER_TARGET = 0.62;
/** Seconds for a full cistern to drain down to its passive floor. */
export const TOWER_CISTERN_DRAIN_SECONDS = 900;
/** The cistern never drains below this, so the tower keeps working passively. */
export const TOWER_CISTERN_MIN = 0.35;
/** Below this cistern charge farmers may top the tower up. */
export const TOWER_REFILL_THRESHOLD = 0.7;
/** How long a farmer's pumping keeps the tower at full pump pressure. */
export const TOWER_ACTIVE_MS = 360_000;

export interface WaterTowerInfo {
  anchor: FarmTile;
  /** Every tile of the tower's footprint. */
  tiles: FarmTile[];
}

/** Every unlocked water tower whose full footprint lies on unlocked land. */
export function collectWaterTowers(state: FarmState, unlocked?: Set<string>): WaterTowerInfo[] {
  const open = unlocked ?? new Set(state.unlockedParcels);
  const out: WaterTowerInfo[] = [];
  if (!Array.isArray(state.tiles)) return out;
  for (const t of state.tiles) {
    const s = t?.structure;
    if (s?.type !== "water_tower" || s.isPart) continue;
    const { w, h } = getStructureFootprint("water_tower", s);
    const fp: FarmTile[] = [];
    let ok = true;
    for (let dz = 0; dz < h && ok; dz++) {
      for (let dx = 0; dx < w; dx++) {
        const ft = getTile(state, t.x + dx, t.z + dz);
        if (!ft || !open.has(ft.parcelId)) {
          ok = false;
          break;
        }
        fp.push(ft);
      }
    }
    if (ok) out.push({ anchor: t, tiles: fp });
  }
  return out;
}

/** Chebyshev distance from (x, z) to the nearest tile of a tower footprint. */
export function distanceToTower(tower: WaterTowerInfo, x: number, z: number): number {
  let best = Infinity;
  for (const t of tower.tiles) best = Math.min(best, Math.max(Math.abs(t.x - x), Math.abs(t.z - z)));
  return best;
}

/** Tiles orthogonally adjacent to any edge of a tower footprint (outside it). */
function towerNeighbors(state: FarmState, tower: WaterTowerInfo): FarmTile[] {
  const inside = new Set(tower.tiles);
  const seen = new Set<FarmTile>();
  const out: FarmTile[] = [];
  for (const t of tower.tiles) {
    for (const [dx, dz] of ORTHO) {
      const n = getTile(state, t.x + dx, t.z + dz);
      if (!n || inside.has(n) || seen.has(n)) continue;
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

/** Does this tower feed at least one wet ditch along its footprint edge? */
export function towerFeedsWetDitch(state: FarmState, tower: WaterTowerInfo): boolean {
  return towerNeighbors(state, tower).some((n) => flowingDitch(n));
}

/**
 * Pond-fed gravity irrigation. Any unclogged ditch orthogonally beside unlocked
 * pond water is a shoreline intake and always fills; from there water spreads
 * along connected ditches that sit no more than +0.045 higher than the tile
 * feeding them. A Shoreline Pump beside pond water pressurizes the ditches it
 * feeds (+0.22 per tile). A Cedar Water Tower feeds every ditch touching its
 * footprint — no pond needed — at +0.14 per tile, or full pump pressure
 * (+0.22) while a farmer's pumping is still active. Marks `ditchWet` on every
 * ditch and returns how many ditches carry water.
 */
export function recomputeIrrigation(state: FarmState, nowMs: number = Date.now()): number {
  const tiles = state.tiles;
  if (!Array.isArray(tiles)) return 0;
  let anyDitch = false;
  for (const t of tiles) {
    if (!t) continue;
    if (t.hasDitch) anyDitch = true;
    else if (t.ditchWet !== undefined) delete t.ditchWet;
  }
  if (!anyDitch) return 0;
  const unlocked = new Set(state.unlockedParcels);
  const open = (t: FarmTile | null): t is FarmTile => !!t && unlocked.has(t.parcelId);
  const canCarry = (t: FarmTile) => !!t.hasDitch && !t.ditchClogged && t.ground !== "water";
  const idx = (t: FarmTile) => tileIndex(t.x, t.z);
  // 0 = dry, 1 = gravity-fed, 2 = passive tower pressure, 3 = pump pressure
  const mark = new Uint8Array(tiles.length);

  /** Breadth-first flow from `seeds` (already marked) allowing `rise` per step. */
  const flood = (seeds: FarmTile[], rise: number, level: number) => {
    for (let head = 0; head < seeds.length; head++) {
      const u = seeds[head];
      for (const [dx, dz] of ORTHO) {
        const v = getTile(state, u.x + dx, u.z + dz);
        if (!open(v) || !canCarry(v) || mark[idx(v)] >= level) continue;
        if (v.elevation > u.elevation + rise) continue;
        mark[idx(v)] = level;
        seeds.push(v);
      }
    }
  };
  const seed = (list: FarmTile[], t: FarmTile, level: number) => {
    if (mark[idx(t)] >= level) return;
    mark[idx(t)] = level;
    list.push(t);
  };

  // --- Pump-pressurized flow first (Shoreline Pumps & freshly pumped towers) ---
  const pumped: FarmTile[] = [];
  for (const t of tiles) {
    if (t?.structure?.type !== "water_pump" || t.structure.isPart || !open(t)) continue;
    const ns = ORTHO.map(([dx, dz]) => getTile(state, t.x + dx, t.z + dz)).filter(open);
    if (!ns.some((n) => n.ground === "water")) continue;
    for (const n of ns) if (n.ground === "water" || canCarry(n)) seed(pumped, n, 3);
  }
  const towers = collectWaterTowers(state, unlocked);
  const passive: FarmTile[] = [];
  for (const tower of towers) {
    const active = (tower.anchor.structure?.activeUntil ?? 0) > nowMs;
    for (const n of towerNeighbors(state, tower)) {
      if (!open(n) || !canCarry(n)) continue;
      if (active) seed(pumped, n, 3);
      else seed(passive, n, 2);
    }
  }
  flood(pumped, PUMP_PRESSURE_RISE, 3);
  // --- Passive water-tower cistern pressure ---
  flood(passive, TOWER_GRAVITY_RISE, 2);

  // --- Gravity flow from every shoreline intake ditch ---
  const queue: FarmTile[] = [];
  for (const t of tiles) {
    if (!t || !open(t) || !canCarry(t) || mark[idx(t)] !== 0) continue;
    for (const [dx, dz] of ORTHO) {
      const n = getTile(state, t.x + dx, t.z + dz);
      if (open(n) && n.ground === "water") {
        seed(queue, t, 1);
        break;
      }
    }
  }
  flood(queue, DITCH_GRAVITY_RISE, 1);

  let wet = 0;
  for (const t of tiles) {
    if (!t?.hasDitch) continue;
    t.ditchWet = !t.ditchClogged && mark[idx(t)] > 0 && open(t);
    if (t.ditchWet) wet++;
  }
  return wet;
}

/** Does a hedgerow stand within 4 tiles upwind of (x, z)? */
export function isWindbreakSheltered(state: FarmState, x: number, z: number): boolean {
  const [dx, dz] = WIND_VECTORS[state.clock?.windDirection ?? "E"] ?? WIND_VECTORS.E;
  for (let k = 1; k <= WINDBREAK_REACH; k++) {
    const t = getTile(state, x - dx * k, z - dz * k);
    if (t?.structure?.type === "hedgerow") return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* SimFarm Wave 3: tractor implements & bed rotation recipes           */
/* ------------------------------------------------------------------ */

/** Moldboard Plow: fresh soil turned from the tractor gains fertility. */
export const PLOW_FERTILITY_BOOST = 0.08;
/** Seed Drill: freshly sown furrows start pre-moistened. */
export const SEED_DRILL_MOISTURE = 0.72;
/** Gentle Reaper: chance to lift a harvest one quality tier. */
export const REAPER_QUALITY_BOOST = 0.12;
/** Below this fertility a rotation recipe rests the bed with its soil-restoring crop. */
export const ROTATION_REST_FERTILITY = 0.45;

/** Gentle Reaper quality lift (common → fine, fine → heirloom) for a roll in [0, 1). */
export function reaperQualityBoost(quality: QualityTier, roll: number): QualityTier {
  if (roll >= REAPER_QUALITY_BOOST) return quality;
  if (quality === "common") return "fine";
  if (quality === "fine") return "heirloom";
  return quality;
}

/**
 * After a non-regrowing harvest, step a bed's rotation recipe to its next crop
 * (or straight to a soil-restoring crop when the soil is tired). Returns the
 * newly planned crop, or null when the bed has no recipe.
 */
export function advanceRotation(tile: FarmTile): CropId | null {
  const plan = tile.rotationPlan;
  if (!Array.isArray(plan) || plan.length === 0) return null;
  const cur = Number.isFinite(tile.rotationIndex) ? Math.max(0, Math.floor(tile.rotationIndex!)) : 0;
  let next = (cur + 1) % plan.length;
  if (fertilityOf(tile) < ROTATION_REST_FERTILITY) {
    for (let i = 0; i < plan.length; i++) {
      const j = (next + i) % plan.length;
      if ((CROP_CATALOG[plan[j]]?.soilDelta ?? 0) > 0) {
        next = j;
        break;
      }
    }
  }
  tile.rotationIndex = next;
  tile.plannedCrop = plan[next];
  return plan[next];
}
