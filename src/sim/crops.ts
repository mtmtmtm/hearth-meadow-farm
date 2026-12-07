import type {
  CropId,
  CropInstance,
  FarmState,
  FarmTile,
  MachineryId,
  PestType,
  QualityTier,
  StructureInstance,
  StructureType,
} from "../lib/types";
import { CROP_CATALOG, MACHINERY_CATALOG, PARCEL_CATALOG, SEASON_META } from "../lib/catalog";
import { getTile, resolveStructureAnchor } from "../lib/types";
import { clamp, createRng, currentSeason, hash01, hash32, isNightTime, isRainy, pushFarmEvent } from "./weather";
import { BUTTERFLY_CROP_GROWTH, isWorldEventActive, RAINBOW_CROP_GROWTH } from "./events";
import { crewSkill, hasScrapbook } from "./progression";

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
}

/** Drain sprinkler pressure and gather which machines are currently boosted. */
function prepareMachines(state: FarmState, dt: number, nowMs: number, unlocked: Set<string>): MachineContext {
  const ctx: MachineContext = { sprinklers: [], activeWindmills: [], boostedGuardians: new Map() };
  for (const t of state.tiles) {
    const own = t.structure;
    if (!own || !unlocked.has(t.parcelId)) continue;
    // Secondary tiles of a multi-tile building read (never mutate) their anchor's live state.
    const s = liveStructureOf(state, t) ?? own;
    switch (own.type) {
      case "sprinkler": {
        if (own.isPart) break;
        const charge = Math.max(0, (typeof s.charge === "number" ? s.charge : SPRINKLER_DEFAULT_CHARGE) - dt / SPRINKLER_DRAIN_SECONDS);
        s.charge = charge;
        if (isMachineActive(s, nowMs)) ctx.sprinklers.push({ x: t.x, z: t.z, r: SPRINKLER_BOOSTED_RADIUS });
        else if (charge > SPRINKLER_MIN_CHARGE) ctx.sprinklers.push({ x: t.x, z: t.z, r: radiusOf("sprinkler") });
        break;
      }
      case "windmill":
        if (isMachineActive(s, nowMs)) ctx.activeWindmills.push([t.x, t.z]);
        break;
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
export function rollCropQuality(state: FarmState, env: number, roll: number, pollinated: boolean): QualityTier {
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
  if (roll < heirloom) return "heirloom";
  if (roll < heirloom + fine) return "fine";
  return "common";
}

/** Ripening bookkeeping: pollination, quality tier and (rarely) a Giant Prize Crop. */
export function finalizeRipeCrop(state: FarmState, tile: FarmTile, crop: CropInstance, env: number, nowMs: number): void {
  const def = CROP_CATALOG[crop.id];
  crop.pollinated = scanEcoNeighbors(state, tile).pollinators;
  const seedKey = Math.floor((crop.plantedAt ?? 0) / 1000);
  const roll = hash01(state.seed, tile.x, tile.z, seedKey, crop.regrowHarvests, 0x9a11);
  crop.quality = rollCropQuality(state, env, roll, crop.pollinated);
  crop.isGiant = false;
  if (def?.canGrowGiant && env >= GIANT_ENV_THRESHOLD) {
    const chance = GIANT_BASE_CHANCE + (hasScrapbook(state, "giant_prize") ? GIANT_SCRAPBOOK_BONUS : 0);
    if (hash01(state.seed, tile.x, tile.z, seedKey, 0x61a7) < chance) {
      crop.isGiant = true;
      crop.quality = "heirloom";
      pushFarmEvent(state, `A Giant ${def.name} grew in your field!`, "success", nowMs, "giant");
    }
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
  if (eco.pollinators) apply(POLLINATOR_GROWTH, "Pollinators");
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
  if (tile.crop && CROP_CATALOG[tile.crop.id]?.bestSeasons?.includes(season)) {
    apply(SEASON_AFFINITY_GROWTH, `${SEASON_META[season].label} Affinity`);
  }
  if (season === "winter") {
    if (withinRadius(env.structures.get("lantern"), tile.x, tile.z, LANTERN_WARMTH_RADIUS)) apply(1, "Lantern Warmth");
    else apply(WINTER_FROST_GROWTH, "Winter Frost");
  }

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

  // 11. Pests
  if (tile.pest) apply(PEST_GROWTH_PENALTY, "Pests!");

  return { multiplier: mult, factors };
}

function choosePest(tile: FarmTile, rng: () => number): PestType | null {
  const crop = tile.crop;
  if (!crop) return null;
  const def = CROP_CATALOG[crop.id];
  const options: PestType[] = [];
  if (crop.growth >= 0.55 || def.isTree || def.category === "grain") options.push("crow");
  if (LEAFY_CROPS.has(crop.id)) options.push("aphids");
  if (tile.moisture > 0.6 && !def.isTree) options.push("slugs");
  if (options.length === 0) return null;
  return options[Math.floor(rng() * options.length)];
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
  const machines = prepareMachines(state, dt, nowMs, unlocked);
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

  const envCtx: CropEnvironmentContext = {
    structures,
    sprinklers: machines.sprinklers,
    activeWindmills: machines.activeWindmills,
    pastureAnimals: collectPastureAnimals(state),
  };

  for (const tile of state.tiles) {
    if (!unlocked.has(tile.parcelId)) continue;
    if (tile.ground === "water") {
      tile.moisture = 1;
      continue;
    }

    // ---- Moisture ----
    let m = tile.moisture;
    if (clock.rainIntensity > 0.05) m += clock.rainIntensity * dt * 0.02;
    else m -= dryRate * dt;
    if (m < 0.92 && machines.sprinklers.length > 0 && inSprinklerSpray(machines.sprinklers, tile.x, tile.z)) {
      m = Math.min(0.92, m + dt * 0.06);
    }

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
          const type = choosePest(tile, rng);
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
