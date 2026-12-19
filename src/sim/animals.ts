import type {
  AnimalBehaviorState,
  AnimalInstance,
  AnimalSex,
  AnimalSpecies,
  AnimalTraitId,
  FarmState,
  FarmTile,
  QualityTier,
  StructureInstance,
  StructureType,
} from "../lib/types";
import { getTile, resolveStructureAnchor, tileIndex, WORLD_SIZE } from "../lib/types";
import {
  ANIMAL_CATALOG,
  ANIMAL_NAMES,
  ANIMAL_SPECIES_LIST,
  ANIMAL_TRAIT_CATALOG,
  ANIMAL_TRAIT_IDS,
  BABY_GROW_SECONDS,
  BABY_LABELS,
  MACHINERY_CATALOG,
  MILK_SPECIES,
} from "../lib/catalog";
import { buildingFootprintTiles, DIRS4, isAnimalBarrier, isShoreWaterFor } from "./enclosure";
import { collectStructures } from "./crops";
import { FOX_SCARE_UNHAPPINESS, isFoxScareActive, isRainbowEventActive, isWorldEventActive } from "./events";
import { clamp, createRng, currentSeason, hash01, hash32, hasRecentEvent, isNightTime, isStormy, pushFarmEvent } from "./weather";
import { herdMoodBonus, herdProductRate } from "./livingHooks";
import { chooseLivingBehaviour } from "./livingHerd";

/* Animal sex ------------------------------------------------------- */
/** Starter herd sexes: Clover milks, Woolly & Pippin are the breeding pair. */
export const STARTER_ANIMAL_SEX: Readonly<Record<string, AnimalSex>> = {
  Clover: "female",
  Woolly: "female",
  Pippin: "male",
  Ginger: "female",
  Puddle: "female",
};

/** Undefined sex (pre-upgrade saves) counts as female so milk never vanishes mid-load. */
export function isFemale(a: AnimalInstance): boolean {
  return a.sex !== "male";
}

/** Milk (cow / goat) only flows from grown females; eggs, wool & truffles come from either sex. */
export function canAnimalGiveProduct(a: AnimalInstance): boolean {
  if (a.isBaby) return false;
  if (!ANIMAL_CATALOG[a.species]?.productId) return false;
  if (MILK_SPECIES.has(a.species) && !isFemale(a)) return false;
  return true;
}

/**
 * Sex for a newly bought animal: balance the herd of that species
 * (fewer of a sex → that sex). Ties lean female for milk species, else coin-flip.
 */
export function pickBalancedSex(state: FarmState, species: AnimalSpecies, roll: number): AnimalSex {
  let females = 0;
  let males = 0;
  for (const a of state.animals ?? []) {
    if (a.species !== species) continue;
    if (a.sex === "male") males++;
    else females++;
  }
  if (females < males) return "female";
  if (males < females) return "male";
  if (MILK_SPECIES.has(species)) {
    // A farm's first cow / goat is always a milker.
    if (females === 0) return "female";
    return roll < 0.7 ? "female" : "male";
  }
  return roll < 0.5 ? "female" : "male";
}

/**
 * Old saves predate animal sex. Starter names keep their story sexes; everyone
 * else alternates female → male per species (in herd order), so milk species
 * keep a dairy female and herds of two still pair up. Idempotent.
 */
export function ensureAnimalSexes(state: FarmState): void {
  const animals = state.animals ?? [];
  const counts = new Map<AnimalSpecies, { f: number; m: number }>();
  for (const a of animals) {
    if (!a || (a.sex !== "male" && a.sex !== "female")) continue;
    const c = counts.get(a.species) ?? { f: 0, m: 0 };
    if (a.sex === "male") c.m++;
    else c.f++;
    counts.set(a.species, c);
  }
  for (const a of animals) {
    if (!a || a.sex === "male" || a.sex === "female") continue;
    const c = counts.get(a.species) ?? { f: 0, m: 0 };
    const starter = STARTER_ANIMAL_SEX[a.name];
    const sex: AnimalSex = starter ?? (c.f <= c.m ? "female" : "male");
    a.sex = sex;
    if (sex === "male") c.m++;
    else c.f++;
    counts.set(a.species, c);
    if (MILK_SPECIES.has(a.species) && sex === "male") {
      a.productReady = false;
      a.productProgress = 0;
    }
  }
}

/** Seconds a herd bell keeps animals following the farmer. */
export const HERD_FOLLOW_SECONDS = 12;
/** Distance from the nearest coop/barn beyond which a loose animal counts as escaped. */
const HOME_RADIUS = 5.5;
const MAX_MOVE_SECONDS_PER_TICK = 6;

/* Organic birth tuning ------------------------------------------------ */
/** Farm-wide animal cap; births pause once the farm holds this many animals. */
export const MAX_FARM_ANIMALS = 24;
/** Mean seconds until an eligible breeding pair welcomes a newborn. */
export const BIRTH_MEAN_SECONDS_PER_PAIR = 240;
/** Cooldown after a birth before either parent can breed again. */
export const BIRTH_COOLDOWN_MS = 360_000;
/** A freshly grown-up adult waits this long before its first litter. */
export const GROWN_UP_BREED_DELAY_MS = 180_000;
const BREED_MIN_HAPPINESS = 68;

/* Pen overcrowding (Oxygen Not Included–style space stress) ----------- */
/** Walkable pen tiles each animal wants before the pen feels cramped. */
export const PEN_TILES_PER_ANIMAL = 2.2;
/** Above this multiple of capacity the pen is "packed" (severe stress). */
export const PACKED_RATIO = 1.35;
/** Happiness-target penalty while residents exceed comfortable capacity. */
export const CROWDED_UNHAPPINESS = 28;
/** Extra happiness-target penalty while the pen is packed. */
export const PACKED_UNHAPPINESS = 22;
/** Happiness at or below this while packed starts the misery death clock. */
export const CROWD_DEATH_HAPPINESS = 12;
/** Seconds of packed misery before an adult may die of overcrowding. */
export const CROWD_DEATH_SECONDS = 480;
/** How fast the misery timer fades once the pen has room again. */
export const CROWD_MISERY_DECAY = 2;

/** Cozy emotion face for the HUD — driven by happiness (crowding drains it). */
export type AnimalEmotion = "blissful" | "content" | "unhappy" | "miserable";

export function animalEmotion(a: AnimalInstance): AnimalEmotion {
  const h = a.happiness ?? 0;
  if (h >= 80) return "blissful";
  if (h >= 55) return "content";
  if (h >= 25) return "unhappy";
  return "miserable";
}

export function animalEmotionLabel(emotion: AnimalEmotion): string {
  switch (emotion) {
    case "blissful":
      return "Blissful";
    case "content":
      return "Content";
    case "unhappy":
      return "Unhappy";
    case "miserable":
      return "Miserable";
  }
}

/** Comfortable headcount for a pen of this many walkable tiles. */
export function penCapacityForTiles(walkableTiles: number): number {
  return Math.max(4, Math.floor(walkableTiles / PEN_TILES_PER_ANIMAL));
}

export type CrowdingTier = "ok" | "crowded" | "packed";

export function crowdingTier(residents: number, capacity: number): CrowdingTier {
  if (capacity <= 0) return residents > 0 ? "packed" : "ok";
  if (residents > capacity * PACKED_RATIO) return "packed";
  if (residents > capacity) return "crowded";
  return "ok";
}

/** Walkable tiles and resident counts per enclosure id. */
export function buildPenOccupancy(state: FarmState): {
  walkable: Map<number, number>;
  residents: Map<number, number>;
} {
  const walkable = new Map<number, number>();
  for (const t of state.tiles) {
    if (t.enclosureId === null || isAnimalBarrier(t)) continue;
    walkable.set(t.enclosureId, (walkable.get(t.enclosureId) ?? 0) + 1);
  }
  const residents = new Map<number, number>();
  for (const a of state.animals ?? []) {
    if (a.enclosureId === null) continue;
    residents.set(a.enclosureId, (residents.get(a.enclosureId) ?? 0) + 1);
  }
  return { walkable, residents };
}

export function crowdingForAnimal(
  a: AnimalInstance,
  occupancy: { walkable: Map<number, number>; residents: Map<number, number> }
): CrowdingTier {
  if (a.enclosureId === null || a.escaped || !a.enclosed) return "ok";
  const tiles = occupancy.walkable.get(a.enclosureId) ?? 0;
  const heads = occupancy.residents.get(a.enclosureId) ?? 0;
  return crowdingTier(heads, penCapacityForTiles(tiles));
}

/** Use the simulation's exact thresholds for the map, HUD warning and animal inspector. */
export function penReports(state: FarmState) {
  const occupancy = buildPenOccupancy(state);
  const reports = Array.from(occupancy.walkable, ([id, tiles]) => {
    const residents = occupancy.residents.get(id) ?? 0;
    const capacity = penCapacityForTiles(tiles);
    const tier = crowdingTier(residents, capacity);
    const risk = (a: AnimalInstance) => tier === "packed" && !a.isBaby && a.happiness <= CROWD_DEATH_HAPPINESS;
    const animals = state.animals.filter(a => a.enclosureId === id)
      .sort((a, b) => Number(risk(b)) - Number(risk(a)) || (b.crowdMiserySec ?? 0) - (a.crowdMiserySec ?? 0) || a.happiness - b.happiness);
    const first = animals[0];
    const dangerSeconds = first && risk(first) ? Math.max(0, Math.ceil(CROWD_DEATH_SECONDS - (first.crowdMiserySec ?? 0))) : null;
    // Find the smallest expansion that relieves stress, or makes room for one birth when full.
    let extra = 0;
    const goal = residents > capacity ? residents : residents + 1;
    while (penCapacityForTiles(tiles + extra) < goal) extra++;
    const label = tier === "packed" ? "Packed" : tier === "crowded" ? "Crowded" : residents === capacity ? "Full" : "Roomy";
    return { id, tiles, residents, capacity, tier, label, extra, first, dangerSeconds };
  });
  return reports.sort((a, b) => (a.dangerSeconds ?? Infinity) - (b.dangerSeconds ?? Infinity)
    || b.residents / b.capacity - a.residents / a.capacity || a.id - b.id);
}

export type PenReport = ReturnType<typeof penReports>[number];

/** Choose a dry, empty square for a player-requested transfer. Never drop onto another animal. */
export function penLanding(state: FarmState, id: number, animal: AnimalInstance) {
  if (animal.enclosureId === id) return null;
  const target = { ...animal, enclosureId: id };
  return state.tiles.find(t => t.enclosureId === id && !t.structure && !t.crop && !t.onFire && !t.flooded &&
    t.ground !== "water" && canAnimalOccupy(state, target, t.x, t.z) &&
    !state.animals.some(a => Math.floor(a.x) === t.x && Math.floor(a.z) === t.z)) ?? null;
}
/** Firefly Night makes the herd extra cozy: births arrive this much more often. */
export const FIREFLY_BIRTH_HARMONY = 1.5;

/* Emergent cross-entity interactions ----------------------------------- */
/** fedBoost per second a splashing duck adds to fish in the pond beside it. */
export const DUCK_AERATION_PER_SECOND = 0.08;
/** Chebyshev radius in which a chicken pecks up aphids & slugs. */
export const CHICKEN_PECK_RADIUS = 2;
/** Hunger points a chicken gains from a pest snack. */
export const CHICKEN_PECK_HUNGER = 4;
/** Herded animals trot a little faster in front of the farm dog. */
const HERDED_SPEED_BOOST = 1.7;
const BREED_MIN_HUNGER = 55;
const MOVE_SUBSTEP = 0.25;

/* Warehouse-fed troughs ------------------------------------------------ */
/** A trough below this feed level is empty and feeds nobody. */
export const TROUGH_EMPTY_LEVEL = 0.02;
/** Hunger points per second an animal eats from a stocked trough. */
const TROUGH_EAT_RATE = 0.5;
/** Trough feedLevel consumed per hunger point eaten (a full trough ≈ 200 hunger points). */
const TROUGH_FEED_PER_HUNGER = 0.005;

const STATE_SPEED: Record<AnimalBehaviorState, number> = {
  grazing: 0.18,
  wandering: 0.55,
  napping: 0,
  escaping: 0.95,
  nibbling: 0,
  huddling: 1,
  splashing: 0.45,
  following_farmer: 1.35,
  rooting: 0.12,
  honking: 0.7,
  prancing: 1.25,
};

/* Pig · Goat · Horse · Goose passives ---------------------------------- */
/** Species that paddle in pond water like ducks. */
export const SWIMMING_SPECIES: ReadonlySet<AnimalSpecies> = new Set<AnimalSpecies>(["duck", "goose"]);
/** Species that adore flood puddles & mud (happiness lift while on a puddle). */
export const PUDDLE_LOVERS: ReadonlySet<AnimalSpecies> = new Set<AnimalSpecies>(["duck", "goose", "pig"]);
export const PUDDLE_HAPPINESS = 8;
/** Calm goats (and fragrant lavender) settle nearby livestock. */
export const GOAT_CALM_RADIUS = 4;
export const GOAT_CALM_HAPPINESS = 4;
export const LAVENDER_CALM_RADIUS = 3;
export const LAVENDER_CALM_HAPPINESS = 4;
/** Truffles come quicker while a pig roots in mud or a puddle. */
export const PIG_MUD_TRUFFLE_RATE = 1.3;
/** Geese honk crows off crops within this radius as they patrol. */
export const GOOSE_HONK_RADIUS = 2;
/** Smoke from a brushfire ember within this radius unsettles animals. */
export const FIRE_SMOKE_RADIUS = 2;
export const FIRE_SMOKE_UNHAPPINESS = 8;
/** Blizzard chill for animals left out of the huddle. */
export const BLIZZARD_UNHAPPINESS = 4;

/** Does this species give a market product at all? (The Clydesdale is a landmark, not a producer.) */
export function speciesHasProduct(species: AnimalSpecies): boolean {
  return !!ANIMAL_CATALOG[species]?.productId;
}

function isMuddy(t: FarmTile | null | undefined): boolean {
  return !!t && t.ground !== "water" && (!!t.flooded || ((t.ground === "soil" || t.ground === "grass") && t.moisture > 0.75 && !t.crop));
}

type Point = readonly [number, number];

interface TroughRef {
  x: number;
  z: number;
  s: StructureInstance;
}

interface CoopRef {
  x: number;
  z: number;
  species: readonly AnimalSpecies[];
}

interface TickContext {
  state: FarmState;
  nowMs: number;
  /** Burning brushfire tiles (smoke). */
  fires: Point[];
  /** Grown-up goats (calm passive). */
  goats: Point[];
  /** Blooming lavender tiles (calm). */
  lavender: Point[];
  structures: Map<StructureType, Point[]>;
  troughs: TroughRef[];
  shelters: Point[];
  coops: CoopRef[];
  gapSet: Set<number>;
  /** Pen walkable tiles + headcounts for overcrowding stress. */
  occupancy: { walkable: Map<number, number>; residents: Map<number, number> };
  night: boolean;
  storm: boolean;
  rng: () => number;
}

/* ------------------------------------------------------------------ */
/* Walkability                                                         */
/* ------------------------------------------------------------------ */

/**
 * Can this animal stand on tile (x,z)? Enclosed animals stay strictly inside
 * tiles sharing their `enclosureId`; loose animals roam open unlocked land.
 * Closed fences / gates / buildings are never crossed.
 */
export function canAnimalOccupy(state: FarmState, a: AnimalInstance, x: number, z: number): boolean {
  const tile = getTile(state, x, z);
  if (!tile || !state.unlockedParcels.includes(tile.parcelId)) return false;
  if (isAnimalBarrier(tile)) {
    if (SWIMMING_SPECIES.has(a.species) && tile.ground === "water" && !tile.structure) {
      return a.enclosureId === null ? true : isShoreWaterFor(state, x, z, a.enclosureId);
    }
    return false;
  }
  return a.enclosureId === null ? tile.enclosureId === null : tile.enclosureId === a.enclosureId;
}

/* ------------------------------------------------------------------ */
/* Animal Houses (coops) & species assignment                          */
/* ------------------------------------------------------------------ */

/** Every species: the default assignment for a new or legacy Animal House. */
export const DEFAULT_COOP_SPECIES: readonly AnimalSpecies[] = ANIMAL_SPECIES_LIST;

/** Species an Animal House welcomes (legacy houses without an assignment welcome everyone). */
export function coopSpecies(s: StructureInstance | null | undefined): readonly AnimalSpecies[] {
  if (!s || s.type !== "coop") return [];
  return Array.isArray(s.assignedSpecies) ? s.assignedSpecies : DEFAULT_COOP_SPECIES;
}

/** Does this Animal House welcome `species`? */
export function coopAccepts(s: StructureInstance | null | undefined, species: AnimalSpecies): boolean {
  return coopSpecies(s).includes(species);
}

/**
 * Does the building at (x,z) border tiles of pen `enclosureId` (its wall is part
 * of that pen)? Multi-tile buildings are checked along their whole footprint.
 */
export function bordersPen(state: FarmState, x: number, z: number, enclosureId: number): boolean {
  const cells = getTile(state, x, z)?.structure ? buildingFootprintTiles(state, x, z) : [{ x, z }];
  for (const c of cells) {
    for (const [dx, dz] of DIRS4) {
      if (getTile(state, c.x + dx, c.z + dz)?.enclosureId === enclosureId) return true;
    }
  }
  return false;
}

/**
 * Nearest Animal House assigned to `species`; falls back to the nearest coop of
 * any assignment, then the barn. Null when the farm has no shelter at all.
 */
export function findMatchingCoop(state: FarmState, species: AnimalSpecies, fromX: number, fromZ: number): FarmTile | null {
  let matching: FarmTile | null = null;
  let matchingD = Infinity;
  let anyCoop: FarmTile | null = null;
  let anyCoopD = Infinity;
  let barn: FarmTile | null = null;
  let barnD = Infinity;
  for (const t of state.tiles) {
    const s = t?.structure;
    // Anchor tiles only: they hold the assignment, and each building is listed once.
    if (!s || s.isPart || (s.type !== "coop" && s.type !== "barn")) continue;
    // Distance to the nearest tile of the building's footprint.
    let d = Infinity;
    for (const c of buildingFootprintTiles(state, t.x, t.z)) d = Math.min(d, Math.hypot(c.x + 0.5 - fromX, c.z + 0.5 - fromZ));
    if (s.type === "barn") {
      if (d < barnD) [barn, barnD] = [t, d];
      continue;
    }
    if (d < anyCoopD) [anyCoop, anyCoopD] = [t, d];
    if (coopAccepts(s, species) && d < matchingD) [matching, matchingD] = [t, d];
  }
  return matching ?? anyCoop ?? barn;
}

/* ------------------------------------------------------------------ */
/* Grid search helpers                                                 */
/* ------------------------------------------------------------------ */

interface BfsResult {
  found: number; // tile index or -1
  parent: Int32Array;
}

function bfs(
  state: FarmState,
  a: AnimalInstance,
  startX: number,
  startZ: number,
  isGoal: (idx: number, tile: FarmTile) => boolean,
  maxSteps = Infinity
): BfsResult {
  const N = WORLD_SIZE * WORLD_SIZE;
  const parent = new Int32Array(N).fill(-2);
  const depth = new Int32Array(N);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  const start = tileIndex(startX, startZ);
  parent[start] = -1;
  queue[tail++] = start;
  while (head < tail) {
    const i = queue[head++];
    const t = state.tiles[i];
    if (i !== start && isGoal(i, t)) return { found: i, parent };
    if (depth[i] >= maxSteps) continue;
    const x = i % WORLD_SIZE;
    const z = (i - x) / WORLD_SIZE;
    for (const [dx, dz] of DIRS4) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= WORLD_SIZE || nz >= WORLD_SIZE) continue;
      const ni = tileIndex(nx, nz);
      if (parent[ni] !== -2) continue;
      if (!canAnimalOccupy(state, a, nx, nz)) continue;
      parent[ni] = i;
      depth[ni] = depth[i] + 1;
      queue[tail++] = ni;
    }
  }
  return { found: -1, parent };
}

const waypointCache = new WeakMap<AnimalInstance, { key: string; x: number; z: number }>();

/** Next point to steer toward on a 4-connected path from the animal to its target. */
function nextWaypoint(state: FarmState, a: AnimalInstance): { x: number; z: number } {
  const sx = Math.floor(a.x);
  const sz = Math.floor(a.z);
  const tx = Math.floor(a.targetX);
  const tz = Math.floor(a.targetZ);
  if (sx === tx && sz === tz) return { x: a.targetX, z: a.targetZ };
  const e = state.enclosure;
  const key = `${sx},${sz}>${tx},${tz}|${a.enclosureId}|${e.closedPenCount}:${e.totalPenTiles}:${e.openGaps.length}`;
  const cached = waypointCache.get(a);
  if (cached && cached.key === key) return cached;

  const target = tileIndex(tx, tz);
  const res = bfs(state, a, sx, sz, (idx) => idx === target);
  let wp = { x: a.targetX, z: a.targetZ };
  if (res.found >= 0) {
    const start = tileIndex(sx, sz);
    let step = res.found;
    while (res.parent[step] !== start && res.parent[step] >= 0) step = res.parent[step];
    if (step !== target) {
      const x = step % WORLD_SIZE;
      wp = { x: x + 0.5, z: (step - x) / WORLD_SIZE + 0.5 };
    }
  }
  waypointCache.set(a, { key, ...wp });
  return wp;
}

function setTarget(a: AnimalInstance, x: number, z: number): void {
  a.targetX = clamp(x, 0.05, WORLD_SIZE - 0.05);
  a.targetZ = clamp(z, 0.05, WORLD_SIZE - 0.05);
}

function pickNearbyTarget(ctx: TickContext, a: AnimalInstance, radius: number, minRadius = 0): boolean {
  for (let attempt = 0; attempt < 10; attempt++) {
    const ang = ctx.rng() * Math.PI * 2;
    const dist = minRadius + ctx.rng() * Math.max(0.05, radius - minRadius);
    const x = a.x + Math.cos(ang) * dist;
    const z = a.z + Math.sin(ang) * dist;
    if (canAnimalOccupy(ctx.state, a, Math.floor(x), Math.floor(z))) {
      setTarget(a, x, z);
      return true;
    }
  }
  setTarget(a, a.x, a.z);
  return false;
}

function nearestShelter(ctx: TickContext, a: AnimalInstance): Point | null {
  let best: Point | null = null;
  let bestD = Infinity;
  for (const p of ctx.shelters) {
    const d = Math.hypot(p[0] + 0.5 - a.x, p[1] + 0.5 - a.z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * The Animal House this animal calls home: an assigned coop bordering its own
 * pen first, then the nearest assigned coop, then any nearest shelter.
 */
function homeShelter(ctx: TickContext, a: AnimalInstance): Point | null {
  let best: Point | null = null;
  let bestScore = Infinity;
  for (const c of ctx.coops) {
    if (!c.species.includes(a.species)) continue;
    let score = Math.hypot(c.x + 0.5 - a.x, c.z + 0.5 - a.z);
    if (a.enclosureId !== null && !bordersPen(ctx.state, c.x, c.z, a.enclosureId)) score += 1000;
    if (score < bestScore) {
      bestScore = score;
      best = [c.x, c.z];
    }
  }
  return best ?? nearestShelter(ctx, a);
}

/** Pick a walkable tile hugging `shelter` (within `maxDist`), or null if none is reachable from here. */
function tileBesideShelter(ctx: TickContext, a: AnimalInstance, shelter: Point, maxDist: number): { x: number; z: number } | null {
  const d = Math.hypot(shelter[0] + 0.5 - a.x, shelter[1] + 0.5 - a.z);
  if (d > maxDist) return null;
  let best: { x: number; z: number; d: number } | null = null;
  for (const [dx, dz] of [...DIRS4, [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const nx = shelter[0] + dx;
    const nz = shelter[1] + dz;
    if (!canAnimalOccupy(ctx.state, a, nx, nz)) continue;
    const dd = Math.hypot(nx + 0.5 - a.x, nz + 0.5 - a.z);
    if (!best || dd < best.d) best = { x: nx + 0.5, z: nz + 0.5, d: dd };
  }
  return best;
}

/** Stroll back toward this animal's assigned Animal House (after following the farmer). */
function chooseHomeCoop(ctx: TickContext, a: AnimalInstance): boolean {
  const home = homeShelter(ctx, a);
  if (!home) return false;
  const spot = tileBesideShelter(ctx, a, home, 14);
  if (!spot) return false;
  setTarget(a, spot.x + (ctx.rng() - 0.5) * 0.6, spot.z + (ctx.rng() - 0.5) * 0.6);
  enterState(a, "wandering", 6 + ctx.rng() * 4);
  return true;
}

function distanceFromHome(ctx: TickContext, a: AnimalInstance): number {
  const s = nearestShelter(ctx, a);
  return s ? Math.hypot(s[0] + 0.5 - a.x, s[1] + 0.5 - a.z) : 0;
}

function tileCenterOf(idx: number): { x: number; z: number } {
  const x = idx % WORLD_SIZE;
  return { x: x + 0.5, z: (idx - x) / WORLD_SIZE + 0.5 };
}

function isTemptingCrop(tile: FarmTile): boolean {
  return !!tile.crop && tile.crop.growth > 0.25 && !tile.crop.nibbled;
}

/* ------------------------------------------------------------------ */
/* Behaviour                                                           */
/* ------------------------------------------------------------------ */

function enterState(a: AnimalInstance, s: AnimalBehaviorState, timer: number): void {
  a.state = s;
  a.stateTimer = timer;
}

function chooseShelterHuddle(ctx: TickContext, a: AnimalInstance): boolean {
  // Prefer the animal's assigned Animal House (inside its own pen when enclosed),
  // falling back to the nearest barn / coop it can actually reach.
  const home = homeShelter(ctx, a);
  const nearest = nearestShelter(ctx, a);
  let shelter: Point | null = null;
  let best: { x: number; z: number } | null = null;
  for (const cand of [home, nearest]) {
    if (!cand) continue;
    const spot = tileBesideShelter(ctx, a, cand, 12);
    if (spot) {
      shelter = cand;
      best = spot;
      break;
    }
  }
  if (!shelter) {
    if (!nearest || Math.hypot(nearest[0] + 0.5 - a.x, nearest[1] + 0.5 - a.z) > 12) return false;
    shelter = nearest;
  }
  if (best) {
    setTarget(a, best.x + (ctx.rng() - 0.5) * 0.5, best.z + (ctx.rng() - 0.5) * 0.5);
  } else {
    setTarget(a, shelter[0] + 0.5, shelter[1] + 0.5); // press toward it along the fence
  }
  enterState(a, "huddling", 6 + ctx.rng() * 5);
  return true;
}

function chooseEscapeRoute(ctx: TickContext, a: AnimalInstance): void {
  const sx = Math.floor(a.x);
  const sz = Math.floor(a.z);
  const res = bfs(
    ctx.state,
    a,
    sx,
    sz,
    (idx, tile) => ctx.gapSet.has(idx) || (isTemptingCrop(tile) && tile.enclosureId === null),
    30
  );
  if (res.found >= 0) {
    const c = tileCenterOf(res.found);
    setTarget(a, c.x, c.z);
  } else {
    // No gap in sight: amble away from home toward open farmland.
    const s = nearestShelter(ctx, a);
    if (s) {
      const ang = Math.atan2(a.z - (s[1] + 0.5), a.x - (s[0] + 0.5)) + (ctx.rng() - 0.5);
      const x = a.x + Math.cos(ang) * 5;
      const z = a.z + Math.sin(ang) * 5;
      if (canAnimalOccupy(ctx.state, a, Math.floor(x), Math.floor(z))) setTarget(a, x, z);
      else pickNearbyTarget(ctx, a, 5, 2);
    } else {
      pickNearbyTarget(ctx, a, 5, 2);
    }
  }
  enterState(a, "escaping", 18 + ctx.rng() * 8);
}

function chooseBeyondGap(ctx: TickContext, a: AnimalInstance): void {
  // Past the gap: head away from the pen, preferably toward tempting crops.
  const res = bfs(ctx.state, a, Math.floor(a.x), Math.floor(a.z), (_i, t) => isTemptingCrop(t), 14);
  if (res.found >= 0) {
    const c = tileCenterOf(res.found);
    setTarget(a, c.x, c.z);
    enterState(a, "escaping", 14 + ctx.rng() * 6);
    return;
  }
  const s = nearestShelter(ctx, a);
  if (s) {
    const ang = Math.atan2(a.z - (s[1] + 0.5), a.x - (s[0] + 0.5)) + (ctx.rng() - 0.5) * 0.8;
    for (let attempt = 0; attempt < 6; attempt++) {
      const dist = 2.5 + ctx.rng() * 3.5;
      const x = a.x + Math.cos(ang) * dist;
      const z = a.z + Math.sin(ang) * dist;
      if (canAnimalOccupy(ctx.state, a, Math.floor(x), Math.floor(z))) {
        setTarget(a, x, z);
        enterState(a, "wandering", 8 + ctx.rng() * 6);
        return;
      }
    }
  }
  pickNearbyTarget(ctx, a, 4, 1.5);
  enterState(a, "wandering", 6 + ctx.rng() * 6);
}

function chooseSpeciesBehaviour(ctx: TickContext, a: AnimalInstance): void {
  const r = ctx.rng();
  const { state } = ctx;

  // Loose animals are tempted by nearby crops.
  if (a.escaped && r < 0.55) {
    const res = bfs(state, a, Math.floor(a.x), Math.floor(a.z), (_i, t) => isTemptingCrop(t), 10);
    if (res.found >= 0) {
      const c = tileCenterOf(res.found);
      setTarget(a, c.x, c.z);
      enterState(a, "wandering", 10 + ctx.rng() * 6);
      return;
    }
  }

  // Living Meadow: personalities, mothers & young, friends and favourite spots.
  if (
    chooseLivingBehaviour(state, a, ctx.nowMs, {
      night: ctx.night,
      storm: ctx.storm,
      canOccupy: (x, z) => canAnimalOccupy(state, a, x, z),
      go: (x, z, s, timer) => {
        setTarget(a, x, z);
        enterState(a, s, timer);
      },
    })
  ) {
    return;
  }

  // Babies like to stay close to a grown-up of their own kind.
  if (a.isBaby && !a.escaped && r < 0.6 && chooseNearParent(ctx, a)) return;

  switch (a.species) {
    case "pig": {
      if (ctx.night && r < 0.6) {
        setTarget(a, a.x, a.z);
        enterState(a, "napping", 10 + ctx.rng() * 12);
        return;
      }
      // Pigs adore mud & flood puddles: trot over and root about.
      if (r < 0.6) {
        const res = bfs(state, a, Math.floor(a.x), Math.floor(a.z), (_i, t) => isMuddy(t), 6);
        if (res.found >= 0) {
          const c = tileCenterOf(res.found);
          setTarget(a, c.x + (ctx.rng() - 0.5) * 0.4, c.z + (ctx.rng() - 0.5) * 0.4);
          enterState(a, "rooting", 6 + ctx.rng() * 6);
          return;
        }
      }
      if (r < 0.75) {
        // Snuffle for truffles right here.
        setTarget(a, a.x + (ctx.rng() - 0.5) * 0.5, a.z + (ctx.rng() - 0.5) * 0.5);
        if (!canAnimalOccupy(state, a, Math.floor(a.targetX), Math.floor(a.targetZ))) setTarget(a, a.x, a.z);
        enterState(a, "rooting", 4 + ctx.rng() * 5);
        return;
      }
      pickNearbyTarget(ctx, a, 2.5);
      enterState(a, "wandering", 4 + ctx.rng() * 5);
      return;
    }
    case "goat": {
      if (ctx.night && r < 0.55) {
        setTarget(a, a.x, a.z);
        enterState(a, "napping", 8 + ctx.rng() * 10);
        return;
      }
      // Spry pasture tidier: nibble at overgrown hedgerows and tall grass.
      if (r < 0.35) {
        const res = bfs(
          state,
          a,
          Math.floor(a.x),
          Math.floor(a.z),
          (_i, t) => DIRS4.some(([dx, dz]) => getTile(state, t.x + dx, t.z + dz)?.structure?.overgrown === true),
          5
        );
        if (res.found >= 0) {
          const c = tileCenterOf(res.found);
          setTarget(a, c.x, c.z);
          enterState(a, "grazing", 5 + ctx.rng() * 5);
          return;
        }
      }
      if (r < 0.65) {
        pickNearbyTarget(ctx, a, 0.8);
        enterState(a, "grazing", 3 + ctx.rng() * 5);
        return;
      }
      // Hop-skip about the pasture.
      pickNearbyTarget(ctx, a, 3.5, 1);
      enterState(a, "wandering", 2 + ctx.rng() * 3);
      return;
    }
    case "horse": {
      if (ctx.night && r < 0.5) {
        setTarget(a, a.x, a.z);
        enterState(a, "napping", 12 + ctx.rng() * 12);
        return;
      }
      const fair = !ctx.storm && (state.clock.weather === "sunny" || state.clock.weather === "rainbow" || state.clock.weather === "breezy");
      if (fair && r < 0.3) {
        // A proud prance across the paddock.
        pickNearbyTarget(ctx, a, 4.5, 2);
        enterState(a, "prancing", 3 + ctx.rng() * 3);
        return;
      }
      if (r < 0.75) {
        pickNearbyTarget(ctx, a, 0.8);
        enterState(a, "grazing", 7 + ctx.rng() * 8);
        return;
      }
      pickNearbyTarget(ctx, a, 3);
      enterState(a, "wandering", 5 + ctx.rng() * 5);
      return;
    }
    case "goose": {
      // Guard geese honk at foxes & crows near the pen.
      const foxNear = (state.wildlife ?? []).some((w) => w.species === "fox" && Math.hypot(w.x - a.x, w.z - a.z) < 5);
      const crowNear = !foxNear && r < 0.5 && bfs(state, a, Math.floor(a.x), Math.floor(a.z), (_i, t) => t.pest?.type === "crow", 4).found >= 0;
      if (foxNear || crowNear) {
        const fox = (state.wildlife ?? []).find((w) => w.species === "fox" && Math.hypot(w.x - a.x, w.z - a.z) < 5);
        if (fox && canAnimalOccupy(state, a, Math.floor(fox.x), Math.floor(fox.z))) setTarget(a, fox.x, fox.z);
        else setTarget(a, a.x, a.z);
        enterState(a, "honking", 2.5 + ctx.rng() * 2.5);
        return;
      }
      if (r < 0.55) {
        const res = bfs(state, a, Math.floor(a.x), Math.floor(a.z), (_i, t) => t.ground === "water" || !!t.flooded, 7);
        if (res.found >= 0) {
          const c = tileCenterOf(res.found);
          setTarget(a, c.x + (ctx.rng() - 0.5) * 0.5, c.z + (ctx.rng() - 0.5) * 0.5);
          enterState(a, "splashing", 6 + ctx.rng() * 6);
          return;
        }
      }
      if (ctx.night && r < 0.85) {
        setTarget(a, a.x, a.z);
        enterState(a, "napping", 8 + ctx.rng() * 10);
        return;
      }
      if (r < 0.7) {
        setTarget(a, a.x, a.z);
        enterState(a, "honking", 1.5 + ctx.rng() * 1.5);
        return;
      }
      pickNearbyTarget(ctx, a, 2.5);
      enterState(a, r < 0.88 ? "wandering" : "grazing", 3 + ctx.rng() * 5);
      return;
    }
    case "duck": {
      if (state.clock.rainIntensity > 0.4 && r < 0.6) {
        // Splash about in rain puddles right where we are.
        setTarget(a, a.x + (ctx.rng() - 0.5) * 0.6, a.z + (ctx.rng() - 0.5) * 0.6);
        if (!canAnimalOccupy(state, a, Math.floor(a.targetX), Math.floor(a.targetZ))) setTarget(a, a.x, a.z);
        enterState(a, "splashing", 4 + ctx.rng() * 5);
        return;
      }
      if (r < 0.65) {
        const res = bfs(state, a, Math.floor(a.x), Math.floor(a.z), (_i, t) => t.ground === "water" || !!t.flooded, 7);
        if (res.found >= 0) {
          const c = tileCenterOf(res.found);
          setTarget(a, c.x + (ctx.rng() - 0.5) * 0.5, c.z + (ctx.rng() - 0.5) * 0.5);
          enterState(a, "splashing", 6 + ctx.rng() * 7);
          return;
        }
      }
      if (ctx.night && r < 0.8) {
        setTarget(a, a.x, a.z);
        enterState(a, "napping", 8 + ctx.rng() * 10);
        return;
      }
      pickNearbyTarget(ctx, a, 2.5);
      enterState(a, r < 0.85 ? "wandering" : "grazing", 3 + ctx.rng() * 5);
      return;
    }
    case "sheep": {
      if (ctx.night && r < 0.6) {
        setTarget(a, a.x, a.z);
        enterState(a, "napping", 10 + ctx.rng() * 14);
        return;
      }
      // Flocking: drift toward the centroid of nearby sheep.
      let cx = 0;
      let cz = 0;
      let n = 0;
      for (const o of state.animals) {
        if (o === a || o.species !== "sheep") continue;
        if (Math.hypot(o.x - a.x, o.z - a.z) > 7) continue;
        cx += o.x;
        cz += o.z;
        n++;
      }
      if (n > 0 && r < 0.7) {
        const tx = cx / n + (ctx.rng() - 0.5) * 2.2;
        const tz = cz / n + (ctx.rng() - 0.5) * 2.2;
        if (canAnimalOccupy(state, a, Math.floor(tx), Math.floor(tz))) setTarget(a, tx, tz);
        else pickNearbyTarget(ctx, a, 2);
        enterState(a, "wandering", 4 + ctx.rng() * 5);
        return;
      }
      pickNearbyTarget(ctx, a, 0.8);
      enterState(a, "grazing", 6 + ctx.rng() * 8);
      return;
    }
    case "chicken": {
      if (ctx.night && r < 0.75) {
        const s = homeShelter(ctx, a);
        if (s && Math.hypot(s[0] + 0.5 - a.x, s[1] + 0.5 - a.z) < 8) chooseShelterHuddle(ctx, a);
        else setTarget(a, a.x, a.z);
        enterState(a, "napping", 8 + ctx.rng() * 10);
        return;
      }
      if (r < 0.45) {
        // Peck peck peck.
        setTarget(a, a.x, a.z);
        enterState(a, "grazing", 1.2 + ctx.rng() * 1.8);
        return;
      }
      // Brisk short dart.
      pickNearbyTarget(ctx, a, 1.8, 0.5);
      enterState(a, "wandering", 1 + ctx.rng() * 1.5);
      return;
    }
    case "cow":
    default: {
      const midday = state.clock.timeOfDay > 0.45 && state.clock.timeOfDay < 0.62;
      if ((ctx.night && r < 0.65) || (midday && state.clock.weather === "sunny" && r < 0.4) || r < 0.12) {
        // Nap in the shade of a tree or building if one is close.
        const res = bfs(
          state,
          a,
          Math.floor(a.x),
          Math.floor(a.z),
          (_i, t) =>
            DIRS4.some(([dx, dz]) => {
              const st = getTile(state, t.x + dx, t.z + dz)?.structure;
              const s = st?.type;
              // A dead, leafless trunk gives no shade.
              return (s === "wild_tree" && !st?.treeDead) || s === "barn" || s === "coop" || s === "warehouse";
            }),
          5
        );
        if (res.found >= 0) {
          const c = tileCenterOf(res.found);
          setTarget(a, c.x, c.z);
        } else {
          setTarget(a, a.x, a.z);
        }
        enterState(a, "napping", 12 + ctx.rng() * 16);
        return;
      }
      if (r < 0.6) {
        pickNearbyTarget(ctx, a, 0.7);
        enterState(a, "grazing", 7 + ctx.rng() * 9);
        return;
      }
      pickNearbyTarget(ctx, a, 3);
      enterState(a, "wandering", 6 + ctx.rng() * 6);
    }
  }
}

/** Steer a baby gently toward the nearest adult of its species in the same pen. */
function chooseNearParent(ctx: TickContext, a: AnimalInstance): boolean {
  let best: AnimalInstance | null = null;
  let bestD = Infinity;
  for (const o of ctx.state.animals) {
    if (o === a || o.isBaby || o.species !== a.species || o.enclosureId !== a.enclosureId) continue;
    const d = Math.hypot(o.x - a.x, o.z - a.z);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  if (!best || bestD > 12) return false;
  if (bestD < 0.9) {
    // Already snuggled up: graze right here beside them.
    setTarget(a, a.x, a.z);
    enterState(a, "grazing", 2 + ctx.rng() * 3);
    return true;
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const ang = ctx.rng() * Math.PI * 2;
    const dist = 0.5 + ctx.rng() * 0.6;
    const tx = best.x + Math.cos(ang) * dist;
    const tz = best.z + Math.sin(ang) * dist;
    if (canAnimalOccupy(ctx.state, a, Math.floor(tx), Math.floor(tz))) {
      setTarget(a, tx, tz);
      enterState(a, "wandering", 2.5 + ctx.rng() * 3);
      return true;
    }
  }
  return false;
}

function decide(ctx: TickContext, a: AnimalInstance, dt: number): void {
  a.stateTimer -= dt;

  // A farm dog is gently shepherding this escapee home: follow its lead.
  const guide = herdGuides.get(a);
  if (guide) {
    if (guide.until > ctx.nowMs && a.escaped) {
      setTarget(a, guide.x, guide.z);
      if (a.state !== "wandering") a.state = "wandering";
      a.stateTimer = Math.max(a.stateTimer, 1.5);
      return;
    }
    herdGuides.delete(a);
  }

  if (a.state === "following_farmer") {
    if (a.stateTimer > 0) {
      const p = ctx.state.player;
      const ang = a.variantSeed * Math.PI * 2;
      setTarget(a, p.x + Math.cos(ang) * 1.1, p.z + Math.sin(ang) * 1.1);
      return;
    }
    // The bell's spell wears off: amble back toward their own Animal House.
    if (chooseHomeCoop(ctx, a)) return;
    enterState(a, a.enclosed ? "grazing" : "wandering", 0);
  }

  if (a.state === "nibbling" && a.stateTimer > 0) return;

  // Storm: head for the barn / coop.
  if (ctx.storm) {
    if (a.state !== "huddling" || a.stateTimer <= 0) {
      if (chooseShelterHuddle(ctx, a)) return;
    } else {
      return;
    }
  } else if (a.state === "huddling") {
    a.stateTimer = Math.min(a.stateTimer, 0);
  }

  // Not enclosed and hasn't bolted yet: notice the open gap and make a break for it.
  if (!a.enclosed && !a.escaped) {
    if (a.state === "escaping" && a.stateTimer > 0) return;
    const notice = 1 - Math.exp(-dt * 0.6);
    if (a.state === "escaping" || ctx.rng() < notice) {
      chooseEscapeRoute(ctx, a);
      return;
    }
  }

  if (a.escaped && a.state === "escaping") {
    const arrived = Math.hypot(a.targetX - a.x, a.targetZ - a.z) < 0.45;
    if (arrived || a.stateTimer <= 0) chooseBeyondGap(ctx, a);
    return;
  }

  if (a.stateTimer <= 0) chooseSpeciesBehaviour(ctx, a);
}

/* ------------------------------------------------------------------ */
/* Movement                                                            */
/* ------------------------------------------------------------------ */

function moveAnimal(ctx: TickContext, a: AnimalInstance, h: number, baseSpeed: number): void {
  const wp = nextWaypoint(ctx.state, a);
  const dx = wp.x - a.x;
  const dz = wp.z - a.z;
  const dist = Math.hypot(dx, dz);
  let speed = baseSpeed * STATE_SPEED[a.state];
  if (a.species === "chicken" && a.state === "wandering") speed *= 1.5;
  if (isAnimalHerded(a, ctx.nowMs)) speed *= HERDED_SPEED_BOOST;
  if (a.state === "following_farmer") {
    const toPlayer = Math.hypot(ctx.state.player.x - a.x, ctx.state.player.z - a.z);
    if (toPlayer < 1.3) speed *= 0.2;
  }
  let dvx = 0;
  let dvz = 0;
  if (dist > 0.04 && speed > 0) {
    const s = speed * Math.min(1, dist / 0.35);
    dvx = (dx / dist) * s;
    dvz = (dz / dist) * s;
  }
  const blend = Math.min(1, h * 5);
  a.vx += (dvx - a.vx) * blend;
  a.vz += (dvz - a.vz) * blend;
  if (Math.abs(a.vx) < 1e-4) a.vx = 0;
  if (Math.abs(a.vz) < 1e-4) a.vz = 0;

  // Axis-separated motion: never cuts across a fence corner or through a closed gate.
  const cz = Math.floor(a.z);
  const nx = a.x + a.vx * h;
  if (canAnimalOccupy(ctx.state, a, Math.floor(nx), cz)) a.x = nx;
  else a.vx = 0;
  const cx = Math.floor(a.x);
  const nz = a.z + a.vz * h;
  if (canAnimalOccupy(ctx.state, a, cx, Math.floor(nz))) a.z = nz;
  else a.vz = 0;

  // Keep a little breathing room from walls so models don't clip into fences.
  const tx = Math.floor(a.x);
  const tz = Math.floor(a.z);
  const margin = 0.18;
  if (a.x - tx < margin && !canAnimalOccupy(ctx.state, a, tx - 1, tz)) a.x = tx + margin;
  if (tx + 1 - a.x < margin && !canAnimalOccupy(ctx.state, a, tx + 1, tz)) a.x = tx + 1 - margin;
  if (a.z - tz < margin && !canAnimalOccupy(ctx.state, a, tx, tz - 1)) a.z = tz + margin;
  if (tz + 1 - a.z < margin && !canAnimalOccupy(ctx.state, a, tx, tz + 1)) a.z = tz + 1 - margin;

  if (a.vx > 0.03) a.facing = 1;
  else if (a.vx < -0.03) a.facing = -1;
}

function checkEscape(ctx: TickContext, a: AnimalInstance, counters: { escaped: number }): void {
  if (a.enclosed || a.escaped || a.enclosureId !== null) return;
  const idx = tileIndex(Math.floor(a.x), Math.floor(a.z));
  const throughGap = ctx.gapSet.has(idx);
  if (!throughGap && (ctx.shelters.length === 0 || distanceFromHome(ctx, a) <= HOME_RADIUS)) return;
  a.escaped = true;
  counters.escaped++;
  if (!hasRecentEvent(ctx.state, "escape", 15_000, ctx.nowMs)) {
    const text = throughGap
      ? `${a.name} slipped through an open fence gap!`
      : `${a.name} wandered off past the coop — build a closed pen!`;
    pushFarmEvent(ctx.state, text, "warn", ctx.nowMs, "escape");
  }
}

function checkNibble(ctx: TickContext, a: AnimalInstance): void {
  if (!a.escaped || a.state === "nibbling" || a.state === "following_farmer" || a.state === "huddling") return;
  if (isAnimalHerded(a, ctx.nowMs)) return; // the farm dog keeps it moving past the crops
  const tile = getTile(ctx.state, Math.floor(a.x), Math.floor(a.z));
  if (!tile?.crop || tile.crop.nibbled || tile.crop.growth <= 0.2) return;
  tile.crop.nibbled = true;
  tile.crop.growth = Math.max(0, tile.crop.growth - 0.15);
  setTarget(a, a.x, a.z);
  enterState(a, "nibbling", 3 + ctx.rng() * 3);
  if (!hasRecentEvent(ctx.state, "nibble", 20_000, ctx.nowMs)) {
    pushFarmEvent(ctx.state, `${a.name} is nibbling your crops! Ring the herd bell.`, "warn", ctx.nowMs, "nibble");
  }
}

/* ------------------------------------------------------------------ */
/* Needs & products                                                    */
/* ------------------------------------------------------------------ */

/** Nearest trough within reach that still holds feed (or null). */
function stockedTroughNear(ctx: TickContext, a: AnimalInstance): TroughRef | null {
  if (ctx.troughs.length === 0) return null;
  const ax = Math.floor(a.x);
  const az = Math.floor(a.z);
  const r = MACHINERY_CATALOG.trough.radius;
  let best: TroughRef | null = null;
  let bestD = Infinity;
  for (const t of ctx.troughs) {
    if ((t.s.feedLevel ?? 0) <= TROUGH_EMPTY_LEVEL) continue;
    if (Math.abs(t.x - ax) > r || Math.abs(t.z - az) > r) continue;
    const d = Math.abs(t.x - ax) + Math.abs(t.z - az);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

/* Neglect: sharp short-term downs that recover with care ------------- */
/** Below this hunger an animal is going hungry from neglect. */
export const NEGLECT_HUNGER = 15;
/** Extra mood target drop while going hungry (on top of the usual hungry dip). */
export const NEGLECT_UNHAPPINESS = 12;
/** Neglected animals sulk fast (mood time constant, seconds; normal is 90). */
export const NEGLECT_MOOD_TAU = 40;
/** Fed & recently petted animals bounce back fast (mood time constant, seconds). */
export const CARE_RECOVERY_TAU = 45;
/** Minimum hunger for the quick care bounce-back. */
export const CARE_RECOVERY_HUNGER = 55;
/** Window during which a pet still counts as fresh care (ms). */
export const CARE_PET_WINDOW_MS = 600_000;
/** Quiet window between "going hungry" toasts. */
export const NEGLECT_ALERT_WINDOW_MS = 300_000;

/** Is this animal going hungry from neglect (the HUD can flag it)? */
export function isAnimalNeglected(a: AnimalInstance): boolean {
  return a.hunger < NEGLECT_HUNGER;
}

function updateNeeds(ctx: TickContext, a: AnimalInstance, dt: number): number {
  const def = ANIMAL_CATALOG[a.species];
  const tile = getTile(ctx.state, Math.floor(a.x), Math.floor(a.z));

  // Hunger: 100 = full; drains over ~40 minutes without food.
  a.hunger -= dt * (100 / 2400) * (a.state === "napping" ? 0.6 : 1);
  const canGraze =
    !!tile &&
    (tile.ground === "grass" || tile.ground === "meadow_flower") &&
    tile.grazed < 0.85 &&
    a.state !== "escaping" &&
    a.state !== "following_farmer";
  if (canGraze && tile) {
    const graze = GRAZE_RATE[a.species] ?? 0.2;
    const wear = GRAZE_WEAR[a.species] ?? 0.002;
    a.hunger += dt * graze;
    tile.grazed = clamp(tile.grazed + dt * wear, 0, 1);
  }
  // Stocked troughs (refilled by farmers hauling feed from the Warehouse) top
  // animals up; every mouthful lowers the trough's feed level.
  const trough = stockedTroughNear(ctx, a);
  const nearTrough = trough !== null;
  a.hunger = clamp(a.hunger, 0, 100);
  if (trough) {
    const eaten = Math.min(dt * TROUGH_EAT_RATE, 100 - a.hunger);
    if (eaten > 0) {
      a.hunger += eaten;
      trough.s.feedLevel = Math.max(0, (trough.s.feedLevel ?? 0) - eaten * TROUGH_FEED_PER_HUNGER);
    }
  }
  a.hunger = clamp(a.hunger, 0, 100);
  const neglected = isAnimalNeglected(a);
  if (neglected && !hasRecentEvent(ctx.state, "neglect-hungry", NEGLECT_ALERT_WINDOW_MS, ctx.nowMs)) {
    pushFarmEvent(
      ctx.state,
      `${a.name} is going hungry and sulking fast — stock a trough or open fresh pasture. A meal and a pet win them right back.`,
      "warn",
      ctx.nowMs,
      "neglect-hungry"
    );
  }

  // Happiness drifts toward a mood target.
  const petRecently = ctx.nowMs - a.lastPetAt < CARE_PET_WINDOW_MS;
  let target = 62;
  if (a.hunger > 60) target += 14;
  else if (a.hunger < 25) target -= 22;
  if (neglected) target -= NEGLECT_UNHAPPINESS;
  if (a.enclosed) target += 10;
  if (nearTrough) target += 6;
  if (petRecently) target += 10;
  const hardy = hasTrait(a, "hardy");
  if (ctx.storm && a.state !== "huddling" && !hardy) target -= 12;
  if (!hardy && currentSeason(ctx.state) === "winter") target -= WINTER_HAPPINESS_DIP;
  if (SWIMMING_SPECIES.has(a.species) && a.state === "splashing") target += 8;
  if (SWIMMING_SPECIES.has(a.species) && a.state === "splashing" && aeratePondNear(ctx.state, a, dt)) target += 6;
  // Flood puddles & mud: ducks, geese & pigs are in heaven.
  if (PUDDLE_LOVERS.has(a.species) && isMuddy(tile)) target += PUDDLE_HAPPINESS;
  // Blizzard chill for anyone not snug in the huddle.
  if (ctx.state.clock.weather === "blizzard" && a.state !== "huddling" && !hardy) target -= BLIZZARD_UNHAPPINESS;
  // Brushfire smoke nearby is unsettling.
  if (ctx.fires.length > 0 && ctx.fires.some(([fx, fz]) => Math.abs(fx - a.x) <= FIRE_SMOKE_RADIUS + 0.5 && Math.abs(fz - a.z) <= FIRE_SMOKE_RADIUS + 0.5)) target -= FIRE_SMOKE_UNHAPPINESS;
  // Calm goats & fragrant lavender settle the herd.
  if (a.species !== "goat" && ctx.goats.some(([gx, gz]) => Math.abs(gx - a.x) <= GOAT_CALM_RADIUS && Math.abs(gz - a.z) <= GOAT_CALM_RADIUS)) target += GOAT_CALM_HAPPINESS;
  if (ctx.lavender.some(([lx, lz]) => Math.abs(lx - a.x) <= LAVENDER_CALM_RADIUS + 0.5 && Math.abs(lz - a.z) <= LAVENDER_CALM_RADIUS + 0.5)) target += LAVENDER_CALM_HAPPINESS;
  if (isWorldEventActive(ctx.state, "firefly_night", ctx.nowMs)) target += 8;
  if (isRainbowEventActive(ctx.state, ctx.nowMs)) target += isWorldEventActive(ctx.state, "double_rainbow", ctx.nowMs) ? 8 : 5;
  else if (ctx.state.clock.weather === "rainbow") target += 4;
  if (a.escaped) target -= 4;
  // Fox Scare: a fox prowling the lane leaves the grown herd jumpy.
  if (!a.isBaby && isFoxScareActive(ctx.state, ctx.nowMs)) target -= FOX_SCARE_UNHAPPINESS;
  // Overcrowding (ONI-style): too many bodies in a small pen drains morale hard.
  const crowd = crowdingForAnimal(a, ctx.occupancy);
  if (crowd === "crowded") target -= CROWDED_UNHAPPINESS;
  else if (crowd === "packed") target -= CROWDED_UNHAPPINESS + PACKED_UNHAPPINESS;
  // Living Meadow: familiarity, friends nearby, favourite spots, worn pastures.
  target += herdMoodBonus(ctx.state, a);
  const goal = clamp(target, 0, 100);
  // Calm animals keep their good mood twice as long.
  // Neglect bites quickly; fed + petted animals perk back up quickly.
  const falling = goal < a.happiness;
  const tau = falling
    ? neglected
      ? hasTrait(a, "calm") ? NEGLECT_MOOD_TAU * 2 : NEGLECT_MOOD_TAU
      : hasTrait(a, "calm") ? 180 : 90
    : a.hunger >= CARE_RECOVERY_HUNGER && petRecently
      ? CARE_RECOVERY_TAU
      : 90;
  a.happiness = clamp(a.happiness + (goal - a.happiness) * (1 - Math.exp(-dt / tau)), 0, 100);

  // Packed + miserable → misery clock (relief decays it). Adults only — babies don't die of space stress.
  if (!a.isBaby && crowd === "packed" && a.happiness <= CROWD_DEATH_HAPPINESS) {
    a.crowdMiserySec = (a.crowdMiserySec ?? 0) + dt;
  } else if ((a.crowdMiserySec ?? 0) > 0) {
    a.crowdMiserySec = Math.max(0, (a.crowdMiserySec ?? 0) - dt * CROWD_MISERY_DECAY);
  }

  // Product generation (babies are too young to give milk, wool or eggs).
  if (a.isBaby) {
    a.productReady = false;
    a.productProgress = 0;
    return 0;
  }
  // Landmark animals (the Clydesdale) give morale, not market goods;
  // bulls and billy goats never give milk.
  if (!def.productId || !canAnimalGiveProduct(a)) {
    a.productReady = false;
    a.productProgress = 0;
    return 0;
  }
  if (a.productReady) return 0;
  let rate = a.hunger > 55 && a.happiness > 45 ? 1 : a.hunger > 25 ? 0.6 : 0.2;
  if (!a.enclosed) rate *= 0.4; // distracted wanderers produce slowly
  if (hasTrait(a, "prolific")) rate *= PROLIFIC_PRODUCT_RATE;
  if (a.species === "pig" && (a.state === "rooting" || isMuddy(tile))) rate *= PIG_MUD_TRUFFLE_RATE;
  rate *= herdProductRate(ctx.state, a);
  a.productProgress = clamp(a.productProgress + (dt / def.produceSeconds) * rate, 0, 1);
  if (a.productProgress >= 1) {
    a.productProgress = 1;
    a.productReady = true;
    return 1;
  }
  return 0;
}

/* ------------------------------------------------------------------ */
/* Tick                                                                */
/* ------------------------------------------------------------------ */

export function tickAnimals(
  state: FarmState,
  dtSeconds: number,
  nowMs: number
): { productsReady: number; animalsEscaped: number; babiesBorn: number } {
  const dt = Math.max(0, dtSeconds);
  const out = { productsReady: 0, animalsEscaped: 0, babiesBorn: 0 };
  if (dt === 0 || state.animals.length === 0) return out;

  const structures = collectStructures(state);
  const shelters = [...(structures.get("coop") ?? []), ...(structures.get("barn") ?? [])];
  const coops: CoopRef[] = [];
  // Every footprint tile is listed (animals home to whichever side is nearest);
  // the species assignment always comes from the building's anchor.
  for (const [x, z] of structures.get("coop") ?? []) {
    coops.push({ x, z, species: coopSpecies(resolveStructureAnchor(state, x, z)?.structure) });
  }
  const troughs: TroughRef[] = [];
  for (const [x, z] of structures.get("trough") ?? []) {
    const s = getTile(state, x, z)?.structure;
    if (s?.type === "trough") troughs.push({ x, z, s });
  }
  const gapSet = new Set<number>(state.enclosure.openGaps.map((g) => tileIndex(g.x, g.z)));
  const counters = { escaped: 0 };
  const fires: Point[] = [];
  const lavender: Point[] = [];
  for (const t of state.tiles) {
    if (t.onFire) fires.push([t.x + 0.5, t.z + 0.5]);
    if (t.crop?.id === "lavender" && t.crop.growth >= 0.5) lavender.push([t.x + 0.5, t.z + 0.5]);
  }
  const goats: Point[] = state.animals.filter((o) => o.species === "goat" && !o.isBaby).map((o) => [o.x, o.z] as const);
  const occupancy = buildPenOccupancy(state);
  const died: string[] = [];

  state.animals.forEach((a, i) => {
    const ctx: TickContext = {
      state,
      nowMs,
      fires,
      goats,
      lavender,
      structures,
      troughs,
      shelters,
      coops,
      gapSet,
      occupancy,
      night: isNightTime(state.clock.timeOfDay),
      storm: isStormy(state.clock.weather),
      rng: createRng(hash32(state.seed, Math.floor(nowMs), i, Math.floor(a.variantSeed * 1e6))),
    };
    if (!Number.isFinite(a.x) || !Number.isFinite(a.z)) {
      a.x = a.targetX = 17.5;
      a.z = a.targetZ = 17.5;
    }

    out.productsReady += updateNeeds(ctx, a, dt);
    growBaby(state, a, dt, nowMs);

    if (!a.isBaby && (a.crowdMiserySec ?? 0) >= CROWD_DEATH_SECONDS) {
      died.push(a.id);
      return;
    }

    const speed = ANIMAL_CATALOG[a.species].speed;
    let remaining = Math.min(dt, MAX_MOVE_SECONDS_PER_TICK);
    let firstStep = true;
    while (remaining > 1e-6) {
      const h = Math.min(MOVE_SUBSTEP, remaining);
      // Behaviour decisions consume the full dt once; further substeps only steer.
      // The first decision absorbs any time beyond the movement cap so timers stay accurate.
      decide(ctx, a, firstStep ? h + Math.max(0, dt - MAX_MOVE_SECONDS_PER_TICK) : h);
      firstStep = false;
      moveAnimal(ctx, a, h, speed);
      checkEscape(ctx, a, counters);
      checkNibble(ctx, a);
      remaining -= h;
    }
    if (a.species === "chicken") peckNearbyPests(state, a, nowMs);
    else if (a.species === "goose") honkAwayCrows(state, a, nowMs);
    else if (a.species === "goat") tidyHedgerows(state, a, dt, nowMs);
  });

  if (died.length > 0) {
    const doomed = new Set(died);
    for (const a of state.animals) {
      if (!doomed.has(a.id)) continue;
      pushFarmEvent(
        state,
        `${a.name} couldn't bear the packed pen any longer — expand the yard or find a new home before more hearts break.`,
        "warn",
        nowMs,
        "crowd-death"
      );
    }
    state.animals = state.animals.filter((a) => !doomed.has(a.id));
  }

  out.animalsEscaped = counters.escaped;
  if (!isStormy(state.clock.weather)) out.babiesBorn = tickBirths(state, dt, nowMs);
  state.enclosure.escapedAnimalIds = state.animals.filter((a) => a.escaped).map((a) => a.id);
  return out;
}

/* ------------------------------------------------------------------ */
/* Babies & births                                                     */
/* ------------------------------------------------------------------ */

function growBaby(state: FarmState, a: AnimalInstance, dt: number, nowMs: number): void {
  if (!a.isBaby) return;
  a.maturity = clamp((a.maturity ?? 0) + dt / BABY_GROW_SECONDS[a.species], 0, 1);
  if (a.maturity >= 1) {
    a.isBaby = false;
    a.maturity = 1;
    a.breedReadyAt = nowMs + GROWN_UP_BREED_DELAY_MS;
    pushFarmEvent(state, `${a.name} grew up into a full-grown ${ANIMAL_CATALOG[a.species].name}!`, "success", nowMs, "grownup");
  }
}

/** A fresh name from the species pool not already used on this farm. */
export function uniqueAnimalName(state: FarmState, species: AnimalSpecies, rng: () => number): string {
  const used = new Set(state.animals.map((a) => a.name));
  const pool = ANIMAL_NAMES[species];
  const free = pool.filter((n) => !used.has(n));
  if (free.length > 0) return free[Math.floor(rng() * free.length)];
  let i = 2;
  while (used.has(`${pool[0]} ${i}`)) i++;
  return `${pool[0]} ${i}`;
}

function isBreedingReady(a: AnimalInstance, nowMs: number): boolean {
  return (
    !a.isBaby &&
    a.enclosed &&
    a.enclosureId !== null &&
    !a.escaped &&
    a.happiness >= BREED_MIN_HAPPINESS &&
    a.hunger >= BREED_MIN_HUNGER &&
    (a.breedReadyAt ?? 0) <= nowMs
  );
}

/** Walkable dry tile beside the parent inside the same pen. */
function findNurserySpot(state: FarmState, parent: AnimalInstance, rng: () => number): { x: number; z: number } | null {
  const px = Math.floor(parent.x);
  const pz = Math.floor(parent.z);
  const candidates: Array<[number, number]> = [];
  for (let r = 0; r <= 2 && candidates.length === 0; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const t = getTile(state, px + dx, pz + dz);
        if (!t || t.enclosureId !== parent.enclosureId || isAnimalBarrier(t)) continue;
        candidates.push([t.x, t.z]);
      }
    }
  }
  if (candidates.length === 0) return null;
  const [tx, tz] = candidates[Math.floor(rng() * candidates.length)];
  if (tx === px && tz === pz) {
    // Same tile: nestle a little to one side of the parent.
    const ang = rng() * Math.PI * 2;
    return {
      x: clamp(parent.x + Math.cos(ang) * 0.3, tx + 0.2, tx + 0.8),
      z: clamp(parent.z + Math.sin(ang) * 0.3, tz + 0.2, tz + 0.8),
    };
  }
  return { x: tx + 0.3 + rng() * 0.4, z: tz + 0.3 + rng() * 0.4 };
}

function tickBirths(state: FarmState, dt: number, nowMs: number): number {
  if (state.animals.length >= MAX_FARM_ANIMALS) return 0;
  const groups = new Map<string, AnimalInstance[]>();
  for (const a of state.animals) {
    if (!isBreedingReady(a, nowMs)) continue;
    const key = `${a.enclosureId}|${a.species}`;
    const list = groups.get(key);
    if (list) list.push(a);
    else groups.set(key, [a]);
  }
  if (groups.size === 0) return 0;

  const rng = createRng(hash32(state.seed, Math.floor(nowMs), state.animals.length, 0xb1a7));
  let born = 0;
  let penTileCounts: Map<number, number> | null = null;

  for (const parents of groups.values()) {
    if (parents.length < 2 || state.animals.length >= MAX_FARM_ANIMALS) continue;
    // Only a mother (female) with a male partner can welcome a baby.
    const mothers = parents.filter((p) => isFemale(p));
    const sires = parents.filter((p) => !isFemale(p));
    const pairs = Math.min(mothers.length, sires.length);
    if (pairs <= 0) continue;
    const harmony = isWorldEventActive(state, "firefly_night", nowMs) ? FIREFLY_BIRTH_HARMONY : 1;
    const chance = 1 - Math.exp(-(dt * pairs * harmony) / BIRTH_MEAN_SECONDS_PER_PAIR);
    if (rng() >= chance) continue;

    const enclosureId = parents[0].enclosureId as number;
    if (!penTileCounts) {
      penTileCounts = buildPenOccupancy(state).walkable;
    }
    const capacity = penCapacityForTiles(penTileCounts.get(enclosureId) ?? 0);
    const residents = state.animals.filter((a) => a.enclosureId === enclosureId).length;
    // Crowded pens never welcome new lives — expand the yard first (ONI space stress).
    if (crowdingTier(residents, capacity) !== "ok" || residents >= capacity) continue;

    const mother = mothers[Math.floor(rng() * mothers.length)];
    const partner = sires[Math.floor(rng() * sires.length)];
    const spot = findNurserySpot(state, mother, rng);
    if (!spot) continue;

    const species = mother.species;
    const babyName = uniqueAnimalName(state, species, rng);
    const variantSeed = rng();
    const babySex: AnimalSex = rng() < 0.5 ? "female" : "male";
    const baby: AnimalInstance = {
      id: `animal-baby-${Math.floor(nowMs).toString(36)}-${state.animals.length}-${Math.floor(rng() * 1e6).toString(36)}`,
      species,
      name: babyName,
      sex: babySex,
      x: spot.x,
      z: spot.z,
      vx: 0,
      vz: 0,
      facing: variantSeed > 0.5 ? 1 : -1,
      targetX: spot.x,
      targetZ: spot.z,
      state: "grazing",
      happiness: 85,
      hunger: 85,
      productProgress: 0,
      productReady: false,
      enclosed: true,
      enclosureId,
      escaped: false,
      lastPetAt: 0,
      stateTimer: 1 + variantSeed * 2,
      variantSeed,
      isBaby: true,
      maturity: 0,
      breedReadyAt: 0,
      traits: inheritTraits(mother, partner, species, rng),
      parents: [mother.name, partner.name],
      generation: Math.max(mother.generation ?? 1, partner.generation ?? 1) + 1,
    };
    state.animals.push(baby);
    mother.breedReadyAt = nowMs + breedCooldownFor(mother);
    partner.breedReadyAt = nowMs + breedCooldownFor(partner);
    born++;
    pushFarmEvent(
      state,
      `${mother.name} welcomed a newborn ${BABY_LABELS[species].toLowerCase()} named ${babyName}!`,
      "success",
      nowMs,
      "birth"
    );
  }
  return born;
}

/**
 * Herd bell: nearby loose animals follow the farmer for ~12 seconds.
 * Returns the animals that answered the bell.
 */
export function ringHerdBell(state: FarmState, x: number, z: number, radius = 8): AnimalInstance[] {
  const answered: AnimalInstance[] = [];
  for (const a of state.animals) {
    if (a.enclosed && !a.escaped) continue;
    if (Math.hypot(a.x - x, a.z - z) > radius) continue;
    a.state = "following_farmer";
    a.stateTimer = HERD_FOLLOW_SECONDS;
    answered.push(a);
  }
  return answered;
}

/* ------------------------------------------------------------------ */
/* Emergent cross-entity interactions                                  */
/* ------------------------------------------------------------------ */

/**
 * Ducks + pond fish symbiosis: a duck splashing beside (or in) a pond
 * aerates every fish in that connected pond. Returns true when it did.
 */
export function aeratePondNear(state: FarmState, a: AnimalInstance, dt: number): boolean {
  const ax = Math.floor(a.x);
  const az = Math.floor(a.z);
  const seen = new Set<number>();
  const queue: number[] = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = getTile(state, ax + dx, az + dz);
      if (!t || t.ground !== "water" || !state.unlockedParcels.includes(t.parcelId)) continue;
      const i = tileIndex(t.x, t.z);
      if (!seen.has(i)) {
        seen.add(i);
        queue.push(i);
      }
    }
  }
  if (queue.length === 0) return false;
  // Flood the connected pond (capped so a long river stays cheap).
  let aerated = false;
  for (let head = 0; head < queue.length && head < 160; head++) {
    const t = state.tiles[queue[head]];
    if (t.fish) {
      t.fish.fedBoost = Math.min(1, (t.fish.fedBoost ?? 0) + dt * DUCK_AERATION_PER_SECOND);
      aerated = true;
    }
    for (const [dx, dz] of DIRS4) {
      const n = getTile(state, t.x + dx, t.z + dz);
      if (!n || n.ground !== "water") continue;
      const ni = tileIndex(n.x, n.z);
      if (seen.has(ni)) continue;
      seen.add(ni);
      queue.push(ni);
    }
  }
  return aerated;
}

/** Hunger gained per second while grazing, per species. */
export const GRAZE_RATE: Record<AnimalSpecies, number> = {
  cow: 0.22,
  sheep: 0.24,
  chicken: 0.18,
  duck: 0.16,
  pig: 0.2,
  goat: 0.26,
  horse: 0.24,
  goose: 0.17,
};

/** Pasture wear per second of grazing, per species (goats nibble lightly & tidily). */
export const GRAZE_WEAR: Record<AnimalSpecies, number> = {
  cow: 0.0035,
  sheep: 0.003,
  chicken: 0.0012,
  duck: 0.001,
  pig: 0.0025,
  goat: 0.0018,
  horse: 0.004,
  goose: 0.0012,
};

/** Guard geese + crows: honk crows off crops within 2 tiles. Returns crows chased. */
export function honkAwayCrows(state: FarmState, a: AnimalInstance, nowMs: number): number {
  if (a.species !== "goose" || a.isBaby) return 0;
  const ax = Math.floor(a.x);
  const az = Math.floor(a.z);
  const r = GOOSE_HONK_RADIUS;
  let chased = 0;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const t = getTile(state, ax + dx, az + dz);
      if (!t || t.pest?.type !== "crow" || !state.unlockedParcels.includes(t.parcelId)) continue;
      t.pest = null;
      state.stats.pestsCleared++;
      chased++;
    }
  }
  if (chased > 0) {
    a.state = "honking";
    if (!hasRecentEvent(state, "honk", 20_000, nowMs)) {
      pushFarmEvent(state, `${a.name} honked the crows clean off the field!`, "success", nowMs, "honk");
    }
  }
  return chased;
}

/** Goats tidy the pasture: mean seconds for a nearby overgrown hedgerow to get nibbled neat. */
export const GOAT_TIDY_SECONDS = 90;

/** A goat beside an overgrown hedgerow slowly nibbles it tidy. Returns true when it did. */
export function tidyHedgerows(state: FarmState, a: AnimalInstance, dt: number, nowMs: number): boolean {
  if (a.species !== "goat" || a.isBaby) return false;
  const ax = Math.floor(a.x);
  const az = Math.floor(a.z);
  for (const [dx, dz] of [[0, 0], ...DIRS4] as const) {
    const t = getTile(state, ax + dx, az + dz);
    const s = t?.structure;
    if (s?.type !== "hedgerow" || !s.overgrown) continue;
    if (hash01(state.seed, Math.floor(nowMs / 250), t!.x, t!.z, 0x6a07) >= dt / GOAT_TIDY_SECONDS) return false;
    s.overgrown = false;
    a.hunger = clamp(a.hunger + 6, 0, 100);
    if (!hasRecentEvent(state, "goat-tidy", 60_000, nowMs)) {
      pushFarmEvent(state, `${a.name} nibbled an overgrown hedgerow neat and tidy!`, "success", nowMs, "goat-tidy");
    }
    return true;
  }
  return false;
}

/** Chickens + garden pests: peck up aphids & slugs within 2 tiles. Returns pests eaten. */
export function peckNearbyPests(state: FarmState, a: AnimalInstance, nowMs: number): number {
  if (a.species !== "chicken") return 0;
  const ax = Math.floor(a.x);
  const az = Math.floor(a.z);
  const r = CHICKEN_PECK_RADIUS;
  let eaten = 0;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const t = getTile(state, ax + dx, az + dz);
      const type = t?.pest?.type;
      if (!t || (type !== "aphids" && type !== "slugs")) continue;
      if (!state.unlockedParcels.includes(t.parcelId)) continue;
      t.pest = null;
      a.hunger = clamp(a.hunger + CHICKEN_PECK_HUNGER, 0, 100);
      state.stats.pestsCleared++;
      eaten++;
      if (!hasRecentEvent(state, "peck", 20_000, nowMs)) {
        pushFarmEvent(state, `${a.name} pecked up the ${type} — tasty garden patrol!`, "success", nowMs, "peck");
      }
    }
  }
  return eaten;
}

/* ------------------------------------------------------------------ */
/* Farm-dog herding hooks                                              */
/* ------------------------------------------------------------------ */

/** Transient shepherding guidance (refreshed every tick by a herding dog). */
const herdGuides = new WeakMap<AnimalInstance, { x: number; z: number; until: number }>();

/** A farm dog nudges this escaped animal toward (x,z) until `untilMs`. */
export function guideAnimalHome(a: AnimalInstance, x: number, z: number, untilMs: number): void {
  herdGuides.set(a, { x: clamp(x, 0.05, WORLD_SIZE - 0.05), z: clamp(z, 0.05, WORLD_SIZE - 0.05), until: untilMs });
}

/** Is a farm dog currently shepherding this animal? */
export function isAnimalHerded(a: AnimalInstance, nowMs: number): boolean {
  const g = herdGuides.get(a);
  return !!g && g.until > nowMs && a.escaped;
}

/**
 * Where a dog should steer an escaped animal: the open (unfenced) walkable
 * spot closest to its assigned Animal House. Falls back to the house itself.
 */
export function herdingDestination(state: FarmState, a: AnimalInstance): { x: number; z: number; coop: FarmTile | null } {
  const coop = findMatchingCoop(state, a.species, a.x, a.z);
  if (!coop) return { x: a.x, z: a.z, coop: null };
  const loose: AnimalInstance = { ...a, enclosureId: null };
  const s = coop.structure;
  const w = Math.max(1, s?.footprintW ?? 1);
  const h = Math.max(1, s?.footprintH ?? 1);
  let best: { t: FarmTile; score: number } | null = null;
  // Rings around the building's full w×h footprint.
  for (let r = 1; r <= 5 && !best; r++) {
    for (let z = coop.z - r; z <= coop.z + h - 1 + r; z++) {
      for (let x = coop.x - r; x <= coop.x + w - 1 + r; x++) {
        const ddx = x < coop.x ? coop.x - x : x > coop.x + w - 1 ? x - (coop.x + w - 1) : 0;
        const ddz = z < coop.z ? coop.z - z : z > coop.z + h - 1 ? z - (coop.z + h - 1) : 0;
        if (Math.max(ddx, ddz) !== r) continue;
        const t = getTile(state, x, z);
        if (!t || t.ground === "water" || t.enclosureId !== null) continue;
        if (!canAnimalOccupy(state, loose, t.x, t.z)) continue;
        const score = Math.hypot(ddx, ddz) + 0.1 * Math.hypot(t.x + 0.5 - a.x, t.z + 0.5 - a.z);
        if (!best || score < best.score) best = { t, score };
      }
    }
  }
  return best
    ? { x: best.t.x + 0.5, z: best.t.z + 0.5, coop }
    : { x: coop.x + 0.5, z: coop.z + 0.5, coop };
}

/**
 * The dog finishes the job: the animal is ushered through the gate into the
 * pen around its Animal House (or simply calms down beside an unfenced house).
 * Returns true when it was settled inside a pen.
 */
export function settleHerdedAnimal(state: FarmState, a: AnimalInstance): boolean {
  herdGuides.delete(a);
  const coop = findMatchingCoop(state, a.species, a.x, a.z);
  let pen: FarmTile | null = null;
  if (coop) {
    const penIds = new Set<number>();
    for (const c of buildingFootprintTiles(state, coop.x, coop.z)) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const n = getTile(state, c.x + dx, c.z + dz);
          if (n && n.enclosureId !== null && !isAnimalBarrier(n)) penIds.add(n.enclosureId);
        }
      }
    }
    if (penIds.size > 0) {
      let bestD = Infinity;
      for (const t of state.tiles) {
        if (t.enclosureId === null || !penIds.has(t.enclosureId) || isAnimalBarrier(t)) continue;
        if (!state.unlockedParcels.includes(t.parcelId)) continue;
        const d = Math.hypot(t.x + 0.5 - a.x, t.z + 0.5 - a.z);
        if (d < bestD) {
          bestD = d;
          pen = t;
        }
      }
    }
  }
  if (pen) {
    a.x = pen.x + 0.5;
    a.z = pen.z + 0.5;
    a.enclosureId = pen.enclosureId;
    a.enclosed = true;
  }
  a.vx = 0;
  a.vz = 0;
  a.targetX = a.x;
  a.targetZ = a.z;
  a.escaped = false;
  a.state = "grazing";
  a.stateTimer = 3;
  a.happiness = clamp(a.happiness + 3, 0, 100);
  state.enclosure.escapedAnimalIds = state.animals.filter((o) => o.escaped).map((o) => o.id);
  return pen !== null;
}


/* ------------------------------------------------------------------ */
/* SimFarm gentle herd lineage & inherited traits                      */
/* ------------------------------------------------------------------ */

/** Happiness dip non-hardy animals feel through the winter. */
export const WINTER_HAPPINESS_DIP = 4;
/** Product speed multiplier for prolific animals. */
export const PROLIFIC_PRODUCT_RATE = 1.15;
/** Breed cooldown multiplier for prolific animals. */
export const PROLIFIC_BREED_COOLDOWN = 0.75;
/** Animals this content (or happier) let their quality traits shine. */
export const TRAIT_QUALITY_MIN_HAPPINESS = 85;
/** Chance a newborn carries a fresh trait of its own. */
export const FRESH_TRAIT_CHANCE = 0.2;
export const MAX_ANIMAL_TRAITS = 3;

/** Charming first-generation traits of the five starter animals (by name). */
export const STARTER_ANIMAL_TRAITS: Readonly<Record<string, AnimalTraitId[]>> = {
  Clover: ["rich_milk"],
  Woolly: ["fluffy"],
  Pippin: ["hardy"],
  Ginger: ["golden_egg"],
  Puddle: ["calm"],
};

/** Product-quality traits and the species products they flavour. */
const QUALITY_TRAIT_FOR_SPECIES: Record<AnimalSpecies, AnimalTraitId> = {
  cow: "rich_milk",
  sheep: "fluffy",
  chicken: "golden_egg",
  duck: "golden_egg",
  // Universal traits flavour the new livestock's goods.
  pig: "hardy",
  goat: "calm",
  horse: "calm",
  goose: "prolific",
};

export function hasTrait(a: AnimalInstance, trait: AnimalTraitId): boolean {
  return Array.isArray(a.traits) && a.traits.includes(trait);
}

/** Traits that suit a species (species-specific hints, plus the universal ones). */
export function fittingTraits(species: AnimalSpecies): AnimalTraitId[] {
  return ANIMAL_TRAIT_IDS.filter((id) => {
    const hint = ANIMAL_TRAIT_CATALOG[id].speciesHint;
    return !hint || hint.includes(species);
  });
}

/** One fitting trait for a purchased (or legacy) animal, chosen by `roll` in [0, 1). */
export function rollPurchasedTrait(species: AnimalSpecies, roll: number): AnimalTraitId {
  const pool = fittingTraits(species);
  return pool[Math.min(pool.length - 1, Math.floor(clamp(roll, 0, 0.999999) * pool.length))];
}

/** A newborn inherits one trait from each parent (deduped) with a small chance of a fresh one. */
export function inheritTraits(p1: AnimalInstance, p2: AnimalInstance, species: AnimalSpecies, rng: () => number): AnimalTraitId[] {
  const out: AnimalTraitId[] = [];
  for (const p of [p1, p2]) {
    const list = (p.traits ?? []).filter((t) => (ANIMAL_TRAIT_IDS as string[]).includes(t));
    if (list.length === 0) continue;
    const pick = list[Math.floor(rng() * list.length)];
    if (!out.includes(pick)) out.push(pick);
  }
  if (rng() < FRESH_TRAIT_CHANCE && out.length < MAX_ANIMAL_TRAITS) {
    const fresh = fittingTraits(species).filter((t) => !out.includes(t));
    if (fresh.length > 0) out.push(fresh[Math.floor(rng() * fresh.length)]);
  }
  if (out.length === 0) out.push(rollPurchasedTrait(species, rng()));
  return out.slice(0, MAX_ANIMAL_TRAITS);
}

/** Breed cooldown after a birth (prolific parents are ready sooner). */
export function breedCooldownFor(a: AnimalInstance): number {
  return Math.round(BIRTH_COOLDOWN_MS * (hasTrait(a, "prolific") ? PROLIFIC_BREED_COOLDOWN : 1));
}

/**
 * Quality of a freshly collected milk / wool / egg. A matching quality trait
 * (Rich Milk, Fluffy, Golden Clutch) on a content animal favours Fine &
 * Heirloom; everything else is Common.
 */
export function rollAnimalProductQuality(a: AnimalInstance, roll: number): QualityTier {
  if (a.isBaby || !hasTrait(a, QUALITY_TRAIT_FOR_SPECIES[a.species])) return "common";
  if (a.happiness < TRAIT_QUALITY_MIN_HAPPINESS) return "common";
  const heirloom = a.happiness >= 95 ? 0.3 : 0.18;
  if (roll < heirloom) return "heirloom";
  if (roll < heirloom + 0.5) return "fine";
  return "common";
}

/** Older saves predate lineage: give every animal a generation and fitting traits. Idempotent. */
export function ensureAnimalLineage(state: FarmState): void {
  for (const a of state.animals ?? []) {
    if (!a) continue;
    if (!Array.isArray(a.traits)) {
      const starter = STARTER_ANIMAL_TRAITS[a.name];
      const fits = starter && starter.every((t) => fittingTraits(a.species).includes(t));
      a.traits = fits ? [...starter] : [rollPurchasedTrait(a.species, hash01(state.seed ?? 0, a.variantSeed * 1e6, a.id.length, 0x7a17))];
    } else {
      a.traits = a.traits.filter((t, i, arr) => (ANIMAL_TRAIT_IDS as string[]).includes(t) && arr.indexOf(t) === i).slice(0, MAX_ANIMAL_TRAITS);
    }
    if (typeof a.generation !== "number" || !Number.isFinite(a.generation) || a.generation < 1) a.generation = 1;
  }
  ensureAnimalSexes(state);
}
