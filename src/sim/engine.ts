import type {
  ActionResult,
  AnimalInstance,
  AnimalSpecies,
  CropId,
  EnclosureSummary,
  FarmState,
  FarmTile,
  GroundType,
  HarvestItemId,
  MachineryId,
  ParcelId,
  PlayerAction,
  StructureInstance,
  StructureType,
  WelcomeBackSummary,
} from "../lib/types";
import { getParcelForCoord, getTile, tileIndex, WORLD_SIZE } from "../lib/types";
import {
  ANIMAL_CATALOG,
  ANIMAL_NAMES,
  CROP_CATALOG,
  CROP_IDS,
  FENCE_COST,
  FENCE_REPAIR_COST,
  GATE_COST,
  HARVEST_ITEM_IDS,
  HARVEST_ITEMS,
  MACHINERY_CATALOG,
  MACHINERY_IDS,
  PARCEL_CATALOG,
  SPRAY_COST,
} from "../lib/catalog";
import { computeTerrainElevation } from "../lib/neighbors";
import { isAnimalBarrier, recomputeEnclosures } from "./enclosure";
import { advanceClockAndWeather, clamp, createRng, hash01, hash32, pickWeather, pushFarmEvent, weatherDurationFor } from "./weather";
import { tickCropsAndFlora, WATERED_THRESHOLD } from "./crops";
import { canAnimalOccupy, ringHerdBell, tickAnimals } from "./animals";

export { recomputeEnclosures } from "./enclosure";
export { DAY_LENGTH_SECONDS } from "./weather";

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

function rollMarket(seed: number, epochMs: number): { multipliers: Record<HarvestItemId, number>; featuredItem: HarvestItemId } {
  const multipliers = emptyRecord(HARVEST_ITEM_IDS, 1);
  for (let i = 0; i < HARVEST_ITEM_IDS.length; i++) {
    const r = hash01(seed, Math.floor(epochMs / 1000), i, 0x3a7);
    multipliers[HARVEST_ITEM_IDS[i]] = Math.round((0.85 + r * 0.35) * 100) / 100;
  }
  const featuredItem =
    HARVEST_ITEM_IDS[Math.floor(hash01(seed, Math.floor(epochMs / 1000), 0xfea7) * HARVEST_ITEM_IDS.length)];
  multipliers[featuredItem] = 1.4;
  return { multipliers, featuredItem };
}

const STARTER_PATH: Array<[number, number]> = [
  [17, 11], [17, 12], [17, 13], [17, 14], [17, 15], [17, 16], [17, 17], [17, 18], [17, 19],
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
  progress = 0
): AnimalInstance {
  return {
    id,
    species,
    name,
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
  };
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
    const t = tiles[tileIndex(x, z)];
    t.structure = { type, placedAt: nowMs - 86_400_000, variantSeed: rand(), ...extra };
    if (t.ground === "meadow_flower") t.ground = "grass";
  };

  place(17, 10, "barn");
  place(23, 16, "coop");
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
    makeAnimal("animal-clover", "cow", "Clover", 21.1, 18.4, rand(), 0.45),
    makeAnimal("animal-woolly", "sheep", "Woolly", 22.4, 18.7, rand(), 0.55),
    makeAnimal("animal-ginger", "chicken", "Ginger", 20.6, 16.7, rand(), 0.7),
    makeAnimal("animal-puddle", "duck", "Puddle", 22.5, 17.5, rand(), 0.6),
  ];

  const seeds = emptyRecord(CROP_IDS, 0);
  Object.assign(seeds, { turnip: 6, carrot: 4, wheat: 4, sunflower: 2, tomato: 2 });
  const firstDuration = 300_000;
  const market = rollMarket(seed, nowMs);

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
    player: {
      x: 16.5,
      z: 17.5,
      facing: 1,
      moving: false,
      working: false,
      workAnimTimer: 0,
      ridingTractor: false,
      controlMode: "mouse",
      activeTask: null,
      taskQueue: [],
      path: [],
    },
    clock: {
      dayCount: 1,
      timeOfDay: 0.68,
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
      harvest: emptyRecord(HARVEST_ITEM_IDS, 0),
      machinery: emptyRecord(MACHINERY_IDS, 0),
    },
    market: { ...market, refreshesAt: nowMs + MARKET_REFRESH_MS },
    enclosure: { closedPenCount: 0, totalPenTiles: 0, openGaps: [], escapedAnimalIds: [], damagedFences: [] },
    guestbook: [],
    stats: { totalHarvested: 0, totalCoinsEarned: 0, animalsCollected: 0, pestsCleared: 0, visitorsHelped: 0 },
    recentEvents: [],
  };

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
}

function emptyStats(): StepStats {
  return { rainEvents: 0, cropsRipened: 0, pestsArrived: 0, wildflowersGrown: 0, coinsFromWindmill: 0, productsReady: 0, animalsEscaped: 0 };
}

function refreshMarketIfDue(state: FarmState, nowMs: number): void {
  if (nowMs < state.market.refreshesAt) return;
  let epoch = state.market.refreshesAt;
  if (nowMs - epoch > MARKET_REFRESH_MS) epoch = nowMs - ((nowMs - epoch) % MARKET_REFRESH_MS);
  const m = rollMarket(state.seed, epoch);
  state.market.multipliers = m.multipliers;
  state.market.featuredItem = m.featuredItem;
  state.market.refreshesAt = epoch + MARKET_REFRESH_MS;
}

function stepSimulation(state: FarmState, dt: number, nowMs: number, acc: StepStats): void {
  const w = advanceClockAndWeather(state, dt, nowMs);
  if (w.rainOccurred) acc.rainEvents++;
  // Cheap BFS: keep pens exact every step (storms, actions & external edits).
  recomputeEnclosures(state);
  const c = tickCropsAndFlora(state, dt, nowMs);
  acc.cropsRipened += c.cropsRipened;
  acc.pestsArrived += c.pestsArrived;
  acc.wildflowersGrown += c.wildflowersGrown;
  acc.coinsFromWindmill += c.coinsFromWindmill;
  const a = tickAnimals(state, dt, nowMs);
  acc.productsReady += a.productsReady;
  acc.animalsEscaped += a.animalsEscaped;
  refreshMarketIfDue(state, nowMs);
  state.lastSimulatedAt = nowMs;
}

/** Advance `totalSeconds` ending at `endMs` using adaptive chunks. */
function advanceChunked(state: FarmState, totalSeconds: number, endMs: number, acc: StepStats): void {
  if (totalSeconds <= 0) return;
  const chunk = clamp(totalSeconds / 240, 1, 120);
  const startMs = endMs - totalSeconds * 1000;
  let simulated = 0;
  while (simulated < totalSeconds - 1e-6) {
    const dt = Math.min(chunk, totalSeconds - simulated);
    simulated += dt;
    stepSimulation(state, dt, startMs + simulated * 1000, acc);
  }
}

/** Real-time tick. Long hiccups (e.g. a backgrounded tab) are chunked for stability. */
export function tickSimulation(state: FarmState, dtSeconds: number, nowMs: number = Date.now()): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
  const acc = emptyStats();
  if (dtSeconds > 2) advanceChunked(state, Math.min(dtSeconds, MAX_OFFLINE_MS / 1000), nowMs, acc);
  else stepSimulation(state, dtSeconds, nowMs, acc);
}

/** Catch the farm up from `lastSimulatedAt` to now, organically. */
export function simulateOfflineElapsed(state: FarmState, nowMs: number = Date.now()): WelcomeBackSummary {
  const elapsedMs = Math.max(0, nowMs - (state.lastSimulatedAt || nowMs));
  const acc = emptyStats();
  const simulateMs = Math.min(elapsedMs, MAX_OFFLINE_MS);
  if (simulateMs > 0) {
    // Anything beyond the cap simply passes: start the replay at (now - cap).
    advanceChunked(state, simulateMs / 1000, nowMs, acc);
  }
  state.lastSimulatedAt = nowMs;
  recomputeEnclosures(state);
  return {
    elapsedMs,
    cropsRipened: acc.cropsRipened,
    productsReady: acc.productsReady,
    rainEvents: acc.rainEvents,
    pestsArrived: acc.pestsArrived,
    animalsEscaped: acc.animalsEscaped,
    wildflowersGrown: acc.wildflowersGrown,
    coinsFromWindmill: acc.coinsFromWindmill,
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

function earn(state: FarmState, amount: number): void {
  state.coins += amount;
  state.stats.totalCoinsEarned += amount;
}

/** Adjacent tiles affected by the tractor's wider swath (3-tile line). */
function tractorSwath(state: FarmState, x: number, z: number): Array<[number, number]> {
  if (!state.player.ridingTractor) return [];
  // The tractor works a 3-tile line centred on the target tile.
  return [
    [x - 1, z],
    [x + 1, z],
  ];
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

function harvestOne(state: FarmState, tile: FarmTile, rng: () => number): { qty: number; id: CropId } | string {
  const crop = tile.crop;
  if (!crop) return "Nothing to harvest here.";
  if (crop.growth < 1) return `${cropName(crop.id)} isn't ripe yet (${Math.floor(crop.growth * 100)}%).`;
  const def = CROP_CATALOG[crop.id];
  let qty = def.yieldMin + Math.floor(rng() * (def.yieldMax - def.yieldMin + 1));
  if (crop.nibbled) qty = Math.max(1, qty - 1);
  state.inventory.harvest[crop.id] = (state.inventory.harvest[crop.id] ?? 0) + qty;
  state.stats.totalHarvested += qty;
  const id = crop.id;
  if (def.regrows) {
    crop.growth = 0.52;
    crop.regrowHarvests += 1;
    crop.nibbled = false;
  } else {
    tile.crop = null;
    tile.pest = null;
  }
  return { qty, id };
}

function structureChanged(state: FarmState, before: EnclosureSummary, base: string): string {
  const after = recomputeEnclosures(state);
  const fb = penFeedback(before, after);
  return fb ? `${base} ${fb}` : base;
}

function findSpawnPoint(state: FarmState, species: AnimalSpecies, rng: () => number): { x: number; z: number } {
  // Prefer the largest closed pen.
  const sizes = new Map<number, FarmTile[]>();
  for (const t of state.tiles) {
    if (t.enclosureId === null || isAnimalBarrier(t)) continue;
    const list = sizes.get(t.enclosureId) ?? [];
    list.push(t);
    sizes.set(t.enclosureId, list);
  }
  let best: FarmTile[] | null = null;
  for (const list of sizes.values()) if (!best || list.length > best.length) best = list;
  if (best && best.length > 0) {
    const t = best[Math.floor(rng() * best.length)];
    return { x: t.x + 0.3 + rng() * 0.4, z: t.z + 0.3 + rng() * 0.4 };
  }
  // Otherwise beside the coop / barn.
  const shelter = state.tiles.find((t) => t.structure?.type === "coop") ?? state.tiles.find((t) => t.structure?.type === "barn");
  const cx = shelter ? shelter.x : 17;
  const cz = shelter ? shelter.z : 17;
  for (let r = 1; r < 6; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const t = getTile(state, cx + dx, cz + dz);
        if (!t || !isUnlocked(state, t) || isAnimalBarrier(t)) continue;
        if (species !== "duck" && t.ground === "water") continue;
        return { x: t.x + 0.5, z: t.z + 0.5 };
      }
    }
  }
  return { x: 17.5, z: 17.5 };
}

function uniqueAnimalName(state: FarmState, species: AnimalSpecies, rng: () => number): string {
  const used = new Set(state.animals.map((a) => a.name));
  const pool = ANIMAL_NAMES[species];
  const free = pool.filter((n) => !used.has(n));
  if (free.length > 0) return free[Math.floor(rng() * free.length)];
  let i = 2;
  while (used.has(`${pool[0]} ${i}`)) i++;
  return `${pool[0]} ${i}`;
}

const SPECIES_SOUND: Record<AnimalSpecies, NonNullable<ActionResult["sound"]>> = {
  cow: "cow",
  sheep: "sheep",
  chicken: "chicken",
  duck: "duck",
};

function guestbookId(nowMs: number, n: number): string {
  return `gb-${Math.floor(nowMs).toString(36)}-${n}`;
}

function cleanName(name: string, fallback: string, max: number): string {
  const n = (name ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return n.length > 0 ? n : fallback;
}

/** Applies one player action, mutating `state`. Every PlayerAction case is handled. */
export function applyPlayerAction(state: FarmState, action: PlayerAction, nowMs: number = Date.now()): ActionResult {
  const rng = createRng(hash32(state.seed, Math.floor(nowMs), state.stats.totalHarvested, state.coins));

  switch (action.type) {
    case "till": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const err = tillOne(tile);
      if (err) return fail(err);
      let extra = 0;
      for (const [x, z] of tractorSwath(state, tile.x, tile.z)) {
        const t = getTile(state, x, z);
        if (t && isUnlocked(state, t) && t.ground !== "soil" && !tillOne(t)) extra++;
      }
      return { ok: true, message: extra > 0 ? `Tractor tilled ${extra + 1} rows of soil!` : "Soil tilled and ready to plant.", sound: "till" };
    }

    case "plant": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const def = CROP_CATALOG[action.cropId];
      if (!def) return fail("Unknown seed.");
      if (tile.ground !== "soil") return fail("Till the ground before planting.");
      if (tile.crop) return fail("Something is already growing here.");
      if (tile.structure) return fail("There's something in the way.");
      if ((state.inventory.seeds[action.cropId] ?? 0) <= 0) return fail(`No ${def.name} seeds — buy some at the market.`);
      state.inventory.seeds[action.cropId] -= 1;
      tile.crop = { id: action.cropId, plantedAt: nowMs, growth: 0, regrowHarvests: 0, variantSeed: rng(), nibbled: false };
      tile.wildflower = 0;
      return { ok: true, message: `Planted ${def.name}.`, sound: "plant" };
    }

    case "water": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.ground !== "soil") return fail("Water tilled soil and crops.");
      tile.moisture = Math.max(tile.moisture, 0.95);
      return {
        ok: true,
        message: tile.crop ? `Watered the ${cropName(tile.crop.id)}.` : "Soil watered.",
        sound: "water",
      };
    }

    case "harvest": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const res = harvestOne(state, tile, rng);
      if (typeof res === "string") return fail(res);
      let total = res.qty;
      for (const [x, z] of tractorSwath(state, tile.x, tile.z)) {
        const t = getTile(state, x, z);
        if (!t || !isUnlocked(state, t) || !t.crop || t.crop.growth < 1) continue;
        const r = harvestOne(state, t, rng);
        if (typeof r !== "string") total += r.qty;
      }
      return { ok: true, message: `Harvested ${total} ${cropName(res.id)}${total > res.qty ? " and more" : ""}!`, sound: "harvest" };
    }

    case "place_fence": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      if (tile.ground === "water") return fail("Fences can't go in the pond.");
      if (tile.structure) return fail("Something is already built here.");
      if (tile.crop) return fail("Harvest or clear the crop first.");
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
      if (tile.crop) return fail("Harvest or clear the crop first.");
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
      const tile = landTile(state, action.x, action.z);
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
      if (s.type === "barn" || s.type === "coop") return fail(`The ${s.type} is a permanent farm landmark.`);
      const before = snapshotEnclosure(state);
      tile.structure = null;
      let base: string;
      if ((MACHINERY_IDS as string[]).includes(s.type)) {
        const id = s.type as MachineryId;
        state.inventory.machinery[id] = (state.inventory.machinery[id] ?? 0) + 1;
        base = `${MACHINERY_CATALOG[id].name} packed back into storage.`;
      } else if (s.type === "wild_tree") base = "Cleared the wild tree.";
      else if (s.type === "rock") base = "Hauled the rock away.";
      else base = s.type === "gate" ? "Gate removed." : "Fence post removed.";
      return { ok: true, message: structureChanged(state, before, base), sound: s.type === "gate" ? "gate" : "fence" };
    }

    case "place_machinery": {
      const tile = landTile(state, action.x, action.z);
      if (isResult(tile)) return tile;
      const def = MACHINERY_CATALOG[action.machineryId];
      if (!def) return fail("Unknown machinery.");
      if ((state.inventory.machinery[action.machineryId] ?? 0) <= 0) return fail(`Buy a ${def.name} first.`);
      if (tile.ground === "water") return fail("That would sink in the pond!");
      if (tile.structure) return fail("Something is already built here.");
      if (tile.crop) return fail("Harvest or clear the crop first.");
      state.inventory.machinery[action.machineryId] -= 1;
      if (action.machineryId === "tractor" && state.inventory.machinery.tractor <= 0) state.player.ridingTractor = false;
      tile.structure = { type: action.machineryId, placedAt: nowMs, variantSeed: rng() };
      if (tile.ground === "meadow_flower") tile.wildflower = Math.min(tile.wildflower, 0.4);
      recomputeEnclosures(state);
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

    case "interact_animal": {
      const a = state.animals.find((x) => x.id === action.animalId);
      if (!a) return fail("That animal isn't here.");
      const def = ANIMAL_CATALOG[a.species];
      const parts: string[] = [];
      if (a.productReady) {
        state.inventory.harvest[def.productId] = (state.inventory.harvest[def.productId] ?? 0) + 1;
        a.productReady = false;
        a.productProgress = 0;
        state.stats.animalsCollected++;
        parts.push(`Collected ${def.productName} from ${a.name}!`);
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
      if (tile.pest) return applyPlayerAction(state, { type: "spray_pest", x, z }, nowMs);
      if (tile.structure?.type === "gate") return applyPlayerAction(state, { type: "toggle_gate", x, z }, nowMs);
      if (tile.structure?.type === "fence" && tile.structure.damaged) return applyPlayerAction(state, { type: "repair_fence", x, z }, nowMs);
      if (tile.crop && tile.crop.growth >= 1) return applyPlayerAction(state, { type: "harvest", x, z }, nowMs);
      const ready = state.animals.find((a) => a.productReady && Math.floor(a.x) === x && Math.floor(a.z) === z);
      if (ready) return applyPlayerAction(state, { type: "interact_animal", animalId: ready.id }, nowMs);
      if (tile.crop) {
        if (tile.moisture <= WATERED_THRESHOLD || tile.moisture < 0.8) return applyPlayerAction(state, { type: "water", x, z }, nowMs);
        return { ok: true, message: `${cropName(tile.crop.id)} is growing happily (${Math.floor(tile.crop.growth * 100)}%).` };
      }
      if (tile.ground === "soil" && !tile.structure) {
        const pref = action.preferredCropId;
        const cropId =
          pref && (state.inventory.seeds[pref] ?? 0) > 0 ? pref : CROP_IDS.find((id) => (state.inventory.seeds[id] ?? 0) > 0);
        if (!cropId) return fail("You're out of seeds — visit the market.");
        return applyPlayerAction(state, { type: "plant", x, z, cropId }, nowMs);
      }
      if ((tile.ground === "grass" || tile.ground === "meadow_flower") && !tile.structure) {
        return applyPlayerAction(state, { type: "till", x, z }, nowMs);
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
      const animal = makeAnimal(id, action.species, name, spot.x, spot.z, rng(), 0.1);
      state.animals.push(animal);
      recomputeEnclosures(state);
      const home = animal.enclosed ? "settled into the pen" : "is waiting by the coop — fence them in!";
      pushFarmEvent(state, `Welcome ${name} the ${def.name}!`, "success", nowMs, "animal");
      return { ok: true, message: `${name} the ${def.name} ${home}`, sound: SPECIES_SOUND[action.species], coinsDelta: -def.buyPrice };
    }

    case "sell_animal": {
      const idx = state.animals.findIndex((a) => a.id === action.animalId);
      if (idx < 0) return fail("That animal isn't here.");
      const a = state.animals[idx];
      const def = ANIMAL_CATALOG[a.species];
      const price = Math.round(def.sellPrice * (0.85 + 0.3 * (a.happiness / 100)));
      state.animals.splice(idx, 1);
      earn(state, price);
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
      const qty = Math.min(have, Math.floor(Math.max(0, action.quantity)));
      if (qty <= 0) return fail(`You have no ${item.name} to sell.`);
      const unit = Math.max(1, Math.round(item.basePrice * (state.market.multipliers[action.itemId] ?? 1)));
      const total = unit * qty;
      state.inventory.harvest[action.itemId] = have - qty;
      earn(state, total);
      return { ok: true, message: `Sold ${qty} ${item.name} for ${total} coins.`, sound: "coin", coinsDelta: total };
    }

    case "sell_all_harvest": {
      let total = 0;
      let count = 0;
      for (const id of HARVEST_ITEM_IDS) {
        const qty = state.inventory.harvest[id] ?? 0;
        if (qty <= 0) continue;
        const unit = Math.max(1, Math.round(HARVEST_ITEMS[id].basePrice * (state.market.multipliers[id] ?? 1)));
        total += unit * qty;
        count += qty;
        state.inventory.harvest[id] = 0;
      }
      if (count === 0) return fail("Your basket is empty.");
      earn(state, total);
      return { ok: true, message: `Sold ${count} goods at the market for ${total} coins!`, sound: "coin", coinsDelta: total };
    }

    case "toggle_tractor": {
      const owns =
        (state.inventory.machinery.tractor ?? 0) > 0 || state.tiles.some((t) => t.structure?.type === "tractor");
      if (!state.player.ridingTractor && !owns) return fail("You need a Vintage Tractor first.");
      state.player.ridingTractor = !state.player.ridingTractor;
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
      const c = state.clock;
      c.weather = action.weather;
      c.weatherChangedAt = nowMs;
      c.weatherDurationMs = weatherDurationFor(state.seed, nowMs);
      c.nextWeather = pickWeather(state.seed, nowMs + c.weatherDurationMs, action.weather);
      return { ok: true, message: `Weather set to ${action.weather}.` };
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

    default: {
      const never: never = action;
      void never;
      return fail("Unknown action.");
    }
  }
}

/** Can the given animal stand on tile (x,z)? (Re-exported for the renderer / UI.) */
export { canAnimalOccupy };
