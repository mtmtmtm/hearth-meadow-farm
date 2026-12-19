import type {
  AnimalInstance,
  CompanionBehaviorState,
  CompanionInstance,
  CompanionSpecies,
  FarmState,
  FarmTile,
  PestType,
  StructureType,
} from "../lib/types";
import { getTile, tileIndex, WORLD_SIZE } from "../lib/types";
import { COMPANION_CATALOG, COMPANION_NAMES, CROP_CATALOG } from "../lib/catalog";
import { guideAnimalHome, herdingDestination, settleHerdedAnimal } from "./animals";
import { DIRS4 } from "./enclosure";
import { clamp, createRng, hash32, hasRecentEvent, isNightTime, isRainy, pushFarmEvent } from "./weather";
import { loyalDogFarmer } from "./livingHooks";

/* ------------------------------------------------------------------ */
/* Free-roaming farm dogs & cats                                       */
/* ------------------------------------------------------------------ */

/** Scout's favourite spot: the barn (farmhouse) porch. */
export const SCOUT_SPAWN = { x: 16.5, z: 11.8 } as const;
/** Miso's favourite spot: between the Warehouse and the garden. */
export const MISO_SPAWN = { x: 15.6, z: 12.6 } as const;
/** Animals within this distance of a calm cat slowly cheer up. */
export const CAT_CALM_RADIUS = 3.5;
/** Happiness per second a calm cat's purring gives nearby animals. */
export const CAT_CALM_HAPPINESS_PER_SECOND = 0.12;
/** Within this distance a dog / cat catches the pest it is chasing. */
export const PEST_CATCH_DISTANCE = 0.75;
/** A dog this close behind an escapee steers it home. */
export const HERD_NUDGE_DISTANCE = 2.2;
/** An escapee this close to its home spot is ushered into the pen. */
export const HERD_SETTLE_DISTANCE = 1.6;
/** Seconds of shepherding after which the dog coaxes the escapee straight in. */
export const HERD_PATIENCE_SECONDS = 40;

const MOVE_SUBSTEP = 0.25;

/* Fence hop ---------------------------------------------------------- */
/** How long one fence / gate / hedgerow hop arc lasts (ms). */
export const COMPANION_HOP_MS = 650;
/** Companions bound across a hurdle tile this much faster than they trot. */
export const COMPANION_HOP_SPEED = 2.4;
/** Status shown while a dog / cat is mid-hop (the renderer may also read `hopUntil`). */
export const COMPANION_HOP_STATUS = "Hop!";

/**
 * @deprecated Prefer `CompanionInstance` — `hopUntil` / `hopStatusBefore` live on the type.
 * Kept as an alias so older call sites and tests keep compiling.
 */
export type HoppingCompanion = CompanionInstance;

/** Is (x,z) a tile a companion has to jump over (intact fence, closed gate, hedgerow)? */
export function isCompanionHurdle(state: FarmState, x: number, z: number): boolean {
  const s = getTile(state, x, z)?.structure;
  if (!s) return false;
  if (s.type === "fence") return !s.damaged;
  if (s.type === "gate") return !s.isOpen;
  return s.type === "hedgerow";
}

/** Is this companion mid-hop right now? */
export function isCompanionHopping(c: CompanionInstance, nowMs: number): boolean {
  return typeof c.hopUntil === "number" && nowMs < c.hopUntil;
}

/** Hop arc height 0..1 (sin curve) for rendering; 0 when on the ground. */
export function companionHopHeight(c: CompanionInstance, nowMs: number): number {
  const until = c.hopUntil;
  if (typeof until !== "number" || nowMs >= until) return 0;
  const t = clamp(1 - (until - nowMs) / COMPANION_HOP_MS, 0, 1);
  return Math.sin(Math.PI * t);
}

function startHop(c: CompanionInstance, nowMs: number): void {
  if (!isCompanionHopping(c, nowMs)) {
    c.hopUntil = nowMs + COMPANION_HOP_MS;
    if (c.statusText !== COMPANION_HOP_STATUS) c.hopStatusBefore = c.statusText;
    c.statusText = COMPANION_HOP_STATUS;
  }
}

function settleHop(c: CompanionInstance, nowMs: number): void {
  if (typeof c.hopUntil !== "number" || nowMs < c.hopUntil) return;
  delete c.hopUntil;
  if (c.statusText === COMPANION_HOP_STATUS) c.statusText = c.hopStatusBefore ?? "Roaming the meadow";
  delete c.hopStatusBefore;
}
const MAX_MOVE_SECONDS_PER_TICK = 6;

/** Solid buildings & wild scenery companions walk around (fences & gates are hopped freely). */
const BLOCKING: ReadonlySet<StructureType> = new Set<StructureType>([
  "barn",
  "coop",
  "warehouse",
  "fishing_booth",
  "windmill",
  "wild_tree",
  "rock",
]);

const STATE_SPEED: Record<CompanionBehaviorState, number> = {
  roaming: 0.55,
  napping: 0.75,
  herding: 1.15,
  chasing_pest: 1.35,
  watching_pond: 0.75,
  following_farmer: 1.0,
  playing: 1.2,
};

/** A dog or cat may stand on any unlocked dry tile that isn't a solid building or tree. */
export function canCompanionOccupy(state: FarmState, x: number, z: number): boolean {
  const t = getTile(state, x, z);
  if (!t || t.ground === "water" || !state.unlockedParcels.includes(t.parcelId)) return false;
  return !(t.structure && BLOCKING.has(t.structure.type));
}

/* ------------------------------------------------------------------ */
/* Creation                                                            */
/* ------------------------------------------------------------------ */

export function makeCompanion(
  id: string,
  species: CompanionSpecies,
  name: string,
  x: number,
  z: number,
  nowMs: number,
  variantSeed: number
): CompanionInstance {
  return {
    id,
    species,
    name,
    x,
    z,
    facing: variantSeed > 0.5 ? 1 : -1,
    targetX: x,
    targetZ: z,
    state: species === "cat" ? "napping" : "roaming",
    statusText: species === "cat" ? "Napping in a sunbeam" : "Roaming the meadow",
    happiness: 84,
    lastPetAt: nowMs - 3_600_000,
    stateTimer: 2 + variantSeed * 4,
    variantSeed,
  };
}

/** Every farm starts with Scout the farm dog and Miso the farm cat. */
export function createStarterCompanions(nowMs: number): CompanionInstance[] {
  return [
    makeCompanion("companion-scout", "dog", "Scout", SCOUT_SPAWN.x, SCOUT_SPAWN.z, nowMs, 0.37),
    makeCompanion("companion-miso", "cat", "Miso", MISO_SPAWN.x, MISO_SPAWN.z, nowMs, 0.71),
  ];
}

/** A fresh name from the species pool not already used on this farm. */
export function uniqueCompanionName(state: FarmState, species: CompanionSpecies, rng: () => number): string {
  const used = new Set((state.companions ?? []).map((c) => c.name));
  const pool = COMPANION_NAMES[species];
  const free = pool.filter((n) => !used.has(n));
  if (free.length > 0) return free[Math.floor(rng() * free.length)];
  let i = 2;
  while (used.has(`${pool[0]} ${i}`)) i++;
  return `${pool[0]} ${i}`;
}

/** A walkable spot near the farmhouse porch for a newly adopted companion. */
export function findCompanionSpawn(state: FarmState, rng: () => number): { x: number; z: number } {
  const cx = Math.floor(SCOUT_SPAWN.x);
  const cz = Math.floor(SCOUT_SPAWN.z);
  for (let r = 0; r <= WORLD_SIZE; r++) {
    const ring: Array<[number, number]> = [];
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (canCompanionOccupy(state, cx + dx, cz + dz)) ring.push([cx + dx, cz + dz]);
      }
    }
    if (ring.length > 0) {
      const [x, z] = ring[Math.floor(rng() * ring.length)];
      return { x: x + 0.25 + rng() * 0.5, z: z + 0.25 + rng() * 0.5 };
    }
  }
  return { x: SCOUT_SPAWN.x, z: SCOUT_SPAWN.z };
}

/* ------------------------------------------------------------------ */
/* Pathing                                                             */
/* ------------------------------------------------------------------ */

const waypointCache = new WeakMap<CompanionInstance, { key: string; x: number; z: number; ok: boolean }>();

/** Next waypoint on a 4-connected companion path toward the target (or `ok: false` if unreachable). */
function nextWaypoint(state: FarmState, c: CompanionInstance): { x: number; z: number; ok: boolean } {
  const sx = clamp(Math.floor(c.x), 0, WORLD_SIZE - 1);
  const sz = clamp(Math.floor(c.z), 0, WORLD_SIZE - 1);
  const tx = clamp(Math.floor(c.targetX), 0, WORLD_SIZE - 1);
  const tz = clamp(Math.floor(c.targetZ), 0, WORLD_SIZE - 1);
  if (sx === tx && sz === tz) return { x: c.targetX, z: c.targetZ, ok: true };
  const key = `${sx},${sz}>${tx},${tz}|${state.unlockedParcels.length}`;
  const cached = waypointCache.get(c);
  if (cached && cached.key === key) return cached;

  const N = WORLD_SIZE * WORLD_SIZE;
  const parent = new Int32Array(N).fill(-2);
  const queue = new Int32Array(N);
  const start = tileIndex(sx, sz);
  const goal = tileIndex(tx, tz);
  let head = 0;
  let tail = 0;
  parent[start] = -1;
  queue[tail++] = start;
  let found = false;
  while (head < tail) {
    const i = queue[head++];
    if (i === goal) {
      found = true;
      break;
    }
    const x = i % WORLD_SIZE;
    const z = (i - x) / WORLD_SIZE;
    for (const [dx, dz] of DIRS4) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= WORLD_SIZE || nz >= WORLD_SIZE) continue;
      const ni = tileIndex(nx, nz);
      if (parent[ni] !== -2 || !canCompanionOccupy(state, nx, nz)) continue;
      parent[ni] = i;
      queue[tail++] = ni;
    }
  }
  let wp = { x: c.targetX, z: c.targetZ, ok: found };
  if (found) {
    let step = goal;
    while (parent[step] !== start && parent[step] >= 0) step = parent[step];
    if (step !== goal) {
      const x = step % WORLD_SIZE;
      wp = { x: x + 0.5, z: (step - x) / WORLD_SIZE + 0.5, ok: true };
    }
  }
  waypointCache.set(c, { key, ...wp });
  return wp;
}

/* ------------------------------------------------------------------ */
/* Behaviour                                                           */
/* ------------------------------------------------------------------ */

interface CompanionContext {
  state: FarmState;
  nowMs: number;
  rng: () => number;
  night: boolean;
  wet: boolean;
  /** Unlocked tiles that held a pest at the start of this tick. */
  pestTiles: FarmTile[];
  escaped: AnimalInstance[];
  barn: { x: number; z: number } | null;
  warehouse: { x: number; z: number } | null;
  lanterns: Array<{ x: number; z: number }>;
}

function setTarget(c: CompanionInstance, x: number, z: number): void {
  c.targetX = clamp(x, 0.05, WORLD_SIZE - 0.05);
  c.targetZ = clamp(z, 0.05, WORLD_SIZE - 0.05);
}

function enter(c: CompanionInstance, s: CompanionBehaviorState, status: string, timer: number): void {
  c.state = s;
  c.statusText = status;
  c.stateTimer = timer;
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

/** Aim for (x,z) if walkable, else the nearest walkable neighbour tile around it. */
function targetNear(ctx: CompanionContext, c: CompanionInstance, x: number, z: number): boolean {
  const fx = Math.floor(x);
  const fz = Math.floor(z);
  if (canCompanionOccupy(ctx.state, fx, fz)) {
    setTarget(c, x, z);
    return true;
  }
  let best: { x: number; z: number; d: number } | null = null;
  for (let r = 1; r <= 2 && !best; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (!canCompanionOccupy(ctx.state, fx + dx, fz + dz)) continue;
        const d = dist(fx + dx + 0.5, fz + dz + 0.5, x, z);
        if (!best || d < best.d) best = { x: fx + dx + 0.5, z: fz + dz + 0.5, d };
      }
    }
  }
  if (!best) return false;
  setTarget(c, best.x, best.z);
  return true;
}

function pickRoamTarget(ctx: CompanionContext, c: CompanionInstance, radius: number, minRadius = 0): void {
  for (let attempt = 0; attempt < 10; attempt++) {
    const ang = ctx.rng() * Math.PI * 2;
    const d = minRadius + ctx.rng() * Math.max(0.1, radius - minRadius);
    const x = c.x + Math.cos(ang) * d;
    const z = c.z + Math.sin(ang) * d;
    if (canCompanionOccupy(ctx.state, Math.floor(x), Math.floor(z))) {
      setTarget(c, x, z);
      return;
    }
  }
  setTarget(c, c.x, c.z);
}

/** Pest tiles a companion found it can't reach (tile index → retry-after ms). */
const unreachablePests = new WeakMap<CompanionInstance, Map<number, number>>();

function nearestPest(ctx: CompanionContext, c: CompanionInstance, types: readonly PestType[]): FarmTile | null {
  let best: FarmTile | null = null;
  let bestD = Infinity;
  const skip = unreachablePests.get(c);
  for (const t of ctx.pestTiles) {
    if (!t.pest || !types.includes(t.pest.type)) continue;
    if (skip && (skip.get(tileIndex(t.x, t.z)) ?? 0) > ctx.nowMs) continue;
    const d = dist(t.x + 0.5, t.z + 0.5, c.x, c.z);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

function cropLabel(t: FarmTile): string {
  return t.crop ? CROP_CATALOG[t.crop.id]?.name ?? "the crops" : "the garden";
}

/** Dash to a pest and shoo / catch it on arrival. */
function chasePest(ctx: CompanionContext, c: CompanionInstance, t: FarmTile): void {
  const pest = t.pest;
  if (!pest) return;
  const status = c.species === "dog" ? `Chasing crow off ${cropLabel(t)}` : `Hunting ${pest.type} in garden`;
  if (c.state !== "chasing_pest" || c.statusText !== status) enter(c, "chasing_pest", status, 30);
  setTarget(c, t.x + 0.5, t.z + 0.5);
  if (dist(c.x, c.z, t.x + 0.5, t.z + 0.5) > PEST_CATCH_DISTANCE) return;
  t.pest = null;
  ctx.state.stats.pestsCleared++;
  c.happiness = clamp(c.happiness + 2, 0, 100);
  if (!hasRecentEvent(ctx.state, "companionpest", 15_000, ctx.nowMs)) {
    const text =
      c.species === "dog"
        ? `${c.name} chased a crow off the ${cropLabel(t)}! Woof!`
        : `${c.name} caught the ${pest.type} in the ${cropLabel(t)} bed!`;
    pushFarmEvent(ctx.state, text, "success", ctx.nowMs, "companionpest");
  }
  c.stateTimer = 0;
}

/** Pick the escapee this dog should shepherd (one not already claimed by another dog, if possible). */
function pickEscapee(ctx: CompanionContext, c: CompanionInstance): AnimalInstance | null {
  const claimed = new Set<string>();
  for (const o of ctx.state.companions ?? []) {
    if (o === c || o.species !== "dog" || o.state !== "herding") continue;
    const target = herdTargets.get(o);
    if (target) claimed.add(target);
  }
  let best: AnimalInstance | null = null;
  let bestScore = Infinity;
  const mine = herdTargets.get(c);
  for (const a of ctx.escaped) {
    if (!a.escaped) continue;
    let score = dist(a.x, a.z, c.x, c.z);
    if (claimed.has(a.id)) score += 50;
    if (a.id === mine) score -= 5;
    if (score < bestScore) {
      bestScore = score;
      best = a;
    }
  }
  return best;
}

/** Which animal each dog is shepherding (transient; re-derived from the escapee list if lost). */
const herdTargets = new WeakMap<CompanionInstance, string>();

function herd(ctx: CompanionContext, c: CompanionInstance, a: AnimalInstance): void {
  const status = `Shepherding ${a.name} home`;
  if (c.state !== "herding" || c.statusText !== status) {
    enter(c, "herding", status, HERD_PATIENCE_SECONDS);
    if (!hasRecentEvent(ctx.state, "herd", 20_000, ctx.nowMs)) {
      pushFarmEvent(ctx.state, `${c.name} barks gently and trots off to shepherd ${a.name} home!`, "info", ctx.nowMs, "herd");
    }
  }
  herdTargets.set(c, a.id);
  const dest = herdingDestination(ctx.state, a);
  const toHome = dist(a.x, a.z, dest.x, dest.z);

  // Arrived home (or the dog has been patient long enough): usher it into the pen.
  const near = dist(c.x, c.z, a.x, a.z) < HERD_NUDGE_DISTANCE;
  if (!dest.coop || toHome < HERD_SETTLE_DISTANCE || (near && c.stateTimer <= 0) || c.stateTimer < -HERD_PATIENCE_SECONDS) {
    const penned = settleHerdedAnimal(ctx.state, a);
    herdTargets.delete(c);
    c.happiness = clamp(c.happiness + 3, 0, 100);
    if (penned || !hasRecentEvent(ctx.state, "herded", 30_000, ctx.nowMs)) {
      pushFarmEvent(
        ctx.state,
        penned ? `${c.name} herded ${a.name} safely back into the pen!` : `${c.name} brought ${a.name} back home!`,
        "success",
        ctx.nowMs,
        "herded"
      );
    }
    enter(c, "roaming", "Proudly roaming the meadow", 2 + ctx.rng() * 3);
    pickRoamTarget(ctx, c, 2);
    return;
  }

  // Circle round behind the escapee (away from home) and nudge it along.
  const ux = toHome > 1e-3 ? (a.x - dest.x) / toHome : 0;
  const uz = toHome > 1e-3 ? (a.z - dest.z) / toHome : 0;
  if (!targetNear(ctx, c, a.x + ux * 0.9, a.z + uz * 0.9)) setTarget(c, a.x, a.z);
  if (near) guideAnimalHome(a, dest.x, dest.z, ctx.nowMs + 3000);
}

function porchSpot(ctx: CompanionContext): { x: number; z: number } {
  return ctx.barn ? { x: ctx.barn.x + 0.5, z: ctx.barn.z + 1.8 } : { ...SCOUT_SPAWN };
}

function nearestLantern(ctx: CompanionContext, c: CompanionInstance, maxD: number): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let bestD = maxD;
  for (const l of ctx.lanterns) {
    const d = dist(l.x + 0.5, l.z + 0.5, c.x, c.z);
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  return best;
}

/** Curl up somewhere cozy (night, rain, or a lazy afternoon). */
function goNap(ctx: CompanionContext, c: CompanionInstance): void {
  const jitter = (c.variantSeed - 0.5) * 0.8;
  const lantern = ctx.night ? nearestLantern(ctx, c, 12) : null;
  if (c.species === "dog") {
    if (lantern && !ctx.wet) {
      targetNear(ctx, c, lantern.x + 0.5 + 0.6, lantern.z + 0.5 + jitter * 0.5);
      enter(c, "napping", "Dozing by the warm lantern", 25 + ctx.rng() * 20);
    } else {
      const p = porchSpot(ctx);
      targetNear(ctx, c, p.x + jitter, p.z);
      enter(c, "napping", "Napping by the porch", 25 + ctx.rng() * 20);
    }
    return;
  }
  if (lantern) {
    targetNear(ctx, c, lantern.x + 0.5 - 0.6, lantern.z + 0.5 + jitter * 0.5);
    enter(c, "napping", "Purring by the lantern", 25 + ctx.rng() * 20);
    return;
  }
  const home = ctx.rng() < 0.5 && ctx.warehouse ? { x: ctx.warehouse.x + 0.5, z: ctx.warehouse.z + 1.6 } : porchSpot(ctx);
  targetNear(ctx, c, home.x + jitter, home.z);
  enter(c, "napping", ctx.wet ? "Curled up dry by the porch" : "Napping in a sunbeam", 18 + ctx.rng() * 18);
}

/** A dry bank tile beside a pond with fish swimming in it. */
function pondBankSpot(ctx: CompanionContext, c: CompanionInstance): { x: number; z: number } | null {
  let best: { x: number; z: number; d: number } | null = null;
  const unlocked = new Set(ctx.state.unlockedParcels);
  for (const t of ctx.state.tiles) {
    if (!t.fish || t.ground !== "water" || !unlocked.has(t.parcelId)) continue;
    for (const [dx, dz] of DIRS4) {
      if (!canCompanionOccupy(ctx.state, t.x + dx, t.z + dz)) continue;
      const x = t.x + dx + 0.5 - dx * 0.25;
      const z = t.z + dz + 0.5 - dz * 0.25;
      const d = dist(x, z, c.x, c.z) + ctx.rng() * 2;
      if (!best || d < best.d) best = { x, z, d };
    }
  }
  return best;
}

function busyFarmer(ctx: CompanionContext, c: CompanionInstance) {
  let best: FarmState["farmers"][number] | null = null;
  let bestD = 18;
  for (const f of ctx.state.farmers ?? []) {
    if (!f.activeTask && !f.working && !f.moving) continue;
    const d = dist(f.x, f.z, c.x, c.z);
    if (d < bestD && canCompanionOccupy(ctx.state, Math.floor(f.x), Math.floor(f.z))) {
      bestD = d;
      best = f;
    }
  }
  return best;
}

function chooseLeisure(ctx: CompanionContext, c: CompanionInstance): void {
  const r = ctx.rng();
  if (c.species === "dog") {
    // Living Meadow: a loyal dog shadows its bonded farmer much more often.
    const loyal = loyalDogFarmer(ctx.state, c.id);
    if (loyal && r < 0.3 + loyal.loyalty / 250) {
      const bonded = (ctx.state.farmers ?? []).find((f) => f.id === loyal.farmerId);
      if (bonded && canCompanionOccupy(ctx.state, Math.floor(bonded.x), Math.floor(bonded.z))) {
        followFarmers.set(c, bonded.id);
        enter(c, "following_farmer", `Loyally at ${bonded.name}'s heel`, 14 + ctx.rng() * 12);
        return;
      }
    }
    const farmer = r < 0.3 ? busyFarmer(ctx, c) : null;
    if (farmer) {
      followFarmers.set(c, farmer.id);
      enter(c, "following_farmer", `Trotting alongside ${farmer.name}`, 12 + ctx.rng() * 10);
      return;
    }
    if (r < 0.55) {
      pickRoamTarget(ctx, c, 2.2, 0.8);
      enter(c, "playing", "Chasing butterflies", 3 + ctx.rng() * 3);
      return;
    }
    if (r < 0.65) {
      goNap(ctx, c);
      return;
    }
    pickRoamTarget(ctx, c, 6, 1.5);
    enter(c, "roaming", "Roaming the meadow", 6 + ctx.rng() * 6);
    return;
  }
  // Cat
  if (r < 0.35) {
    const bank = pondBankSpot(ctx, c);
    if (bank) {
      setTarget(c, bank.x, bank.z);
      enter(c, "watching_pond", "Watching pond fish swim", 12 + ctx.rng() * 10);
      return;
    }
  }
  if (r < 0.7) {
    goNap(ctx, c);
    return;
  }
  if (r < 0.82) {
    pickRoamTarget(ctx, c, 1.6, 0.5);
    enter(c, "playing", "Pouncing on falling leaves", 2.5 + ctx.rng() * 2.5);
    return;
  }
  pickRoamTarget(ctx, c, 5, 1);
  enter(c, "roaming", "Prowling the meadow", 6 + ctx.rng() * 6);
}

/** Which farmer a dog is trotting alongside (transient). */
const followFarmers = new WeakMap<CompanionInstance, string>();

function decide(ctx: CompanionContext, c: CompanionInstance, dt: number): void {
  c.stateTimer -= dt;

  // 1. Jobs first: dogs shepherd escapees & shoo crows; cats hunt aphids & slugs.
  if (c.species === "dog") {
    const escapee = pickEscapee(ctx, c);
    if (escapee) {
      herd(ctx, c, escapee);
      return;
    }
    const crow = nearestPest(ctx, c, ["crow"]);
    if (crow) {
      chasePest(ctx, c, crow);
      return;
    }
  } else {
    const bug = nearestPest(ctx, c, ["aphids", "slugs"]);
    if (bug) {
      chasePest(ctx, c, bug);
      return;
    }
  }
  if (c.state === "herding" || c.state === "chasing_pest") {
    herdTargets.delete(c);
    c.stateTimer = 0;
  }

  // 2. Night, rain & storms: curl up somewhere cozy.
  if (ctx.night || ctx.wet) {
    if (c.state !== "napping" || c.stateTimer <= 0) goNap(ctx, c);
    return;
  }

  // 3. Daytime leisure.
  if (c.state === "following_farmer" && c.stateTimer > 0) {
    const id = followFarmers.get(c);
    const f = (ctx.state.farmers ?? []).find((x) => x.id === id);
    if (f) {
      const side = c.variantSeed > 0.5 ? 1 : -1;
      if (!targetNear(ctx, c, f.x - f.facing * 0.9, f.z + side * 0.5)) setTarget(c, c.x, c.z);
      return;
    }
    c.stateTimer = 0;
  }
  if (c.stateTimer <= 0) chooseLeisure(ctx, c);
}

/* ------------------------------------------------------------------ */
/* Movement                                                            */
/* ------------------------------------------------------------------ */

function moveCompanion(ctx: CompanionContext, c: CompanionInstance, h: number): void {
  const def = COMPANION_CATALOG[c.species];
  const wp = nextWaypoint(ctx.state, c);
  if (!wp.ok) {
    // Unreachable target: give up on it instead of getting stuck.
    if (c.state === "chasing_pest") {
      const skip = unreachablePests.get(c) ?? new Map<number, number>();
      skip.set(tileIndex(Math.floor(c.targetX), Math.floor(c.targetZ)), ctx.nowMs + 120_000);
      unreachablePests.set(c, skip);
    }
    setTarget(c, c.x, c.z);
    if (c.state !== "herding" && c.state !== "chasing_pest") c.stateTimer = Math.min(c.stateTimer, 0);
    return;
  }
  const dx = wp.x - c.x;
  const dz = wp.z - c.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.03) return;
  let speed = def.speed * STATE_SPEED[c.state];
  if (c.state === "chasing_pest" && c.species === "dog") speed *= 1.2; // a proper dash
  // Bounding over a fence rail: clear the hurdle tile quickly instead of strolling through it.
  const onHurdle = isCompanionHurdle(ctx.state, Math.floor(c.x), Math.floor(c.z));
  if (onHurdle) speed *= COMPANION_HOP_SPEED;
  if (c.state === "following_farmer" && dist(c.x, c.z, c.targetX, c.targetZ) < 0.6) speed *= 0.3;
  const step = Math.min(d, speed * h);
  const nx = c.x + (dx / d) * step;
  const nz = c.z + (dz / d) * step;
  const curX = Math.floor(c.x);
  const curZ = Math.floor(c.z);
  // Axis-separated so a companion never clips through a barn corner.
  if (Math.floor(nx) === curX || canCompanionOccupy(ctx.state, Math.floor(nx), curZ)) c.x = nx;
  if (Math.floor(nz) === curZ || canCompanionOccupy(ctx.state, Math.floor(c.x), Math.floor(nz))) c.z = nz;
  // Never ghost through rails: stepping onto (or still crossing) a hurdle tile is a visible hop.
  const fx = Math.floor(c.x);
  const fz = Math.floor(c.z);
  if ((fx !== curX || fz !== curZ || onHurdle) && isCompanionHurdle(ctx.state, fx, fz)) {
    startHop(c, ctx.nowMs);
    // Still airborne while over the rail tile.
    c.hopUntil = Math.max(c.hopUntil ?? 0, ctx.nowMs + COMPANION_HOP_MS * 0.4);
  }
  if (dx > 0.02) c.facing = 1;
  else if (dx < -0.02) c.facing = -1;
}

/** If a building was dropped on a companion (or a save put it in a pond), hop to the nearest dry tile. */
function unstick(state: FarmState, c: CompanionInstance): void {
  if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) {
    c.x = c.targetX = SCOUT_SPAWN.x;
    c.z = c.targetZ = SCOUT_SPAWN.z;
  }
  c.x = clamp(c.x, 0.05, WORLD_SIZE - 0.05);
  c.z = clamp(c.z, 0.05, WORLD_SIZE - 0.05);
  const fx = Math.floor(c.x);
  const fz = Math.floor(c.z);
  if (canCompanionOccupy(state, fx, fz)) return;
  for (let r = 1; r <= WORLD_SIZE; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (!canCompanionOccupy(state, fx + dx, fz + dz)) continue;
        c.x = c.targetX = fx + dx + 0.5;
        c.z = c.targetZ = fz + dz + 0.5;
        return;
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Tick                                                                */
/* ------------------------------------------------------------------ */

function calmAura(state: FarmState, cats: CompanionInstance[], dt: number): void {
  if (cats.length === 0) return;
  for (const a of state.animals) {
    for (const cat of cats) {
      if (dist(a.x, a.z, cat.x, cat.z) > CAT_CALM_RADIUS) continue;
      a.happiness = clamp(a.happiness + dt * CAT_CALM_HAPPINESS_PER_SECOND, 0, 100);
      break;
    }
  }
}

/**
 * Farm dogs & cats roam every unlocked dry tile (hopping fences and gates
 * freely), shepherd escapees, chase pests, watch the pond and nap cozily.
 * They never escape, never trigger alerts and never get stuck.
 */
export function tickCompanions(state: FarmState, dtSeconds: number, nowMs: number): void {
  const dt = Math.max(0, dtSeconds);
  const list = state.companions;
  if (dt === 0 || !Array.isArray(list) || list.length === 0) return;

  const unlocked = new Set(state.unlockedParcels);
  const pestTiles: FarmTile[] = [];
  let barn: { x: number; z: number } | null = null;
  let warehouse: { x: number; z: number } | null = null;
  const lanterns: Array<{ x: number; z: number }> = [];
  for (const t of state.tiles) {
    if (!unlocked.has(t.parcelId)) continue;
    if (t.pest) pestTiles.push(t);
    const type = t.structure?.type;
    if (type === "barn" && !barn) barn = { x: t.x, z: t.z };
    else if (type === "warehouse" && !warehouse) warehouse = { x: t.x, z: t.z };
    else if (type === "lantern") lanterns.push({ x: t.x, z: t.z });
  }
  const night = isNightTime(state.clock.timeOfDay);
  const wet = isRainy(state.clock.weather);
  const storm = state.clock.weather === "storm";

  list.forEach((c, i) => {
    const ctx: CompanionContext = {
      state,
      nowMs,
      rng: createRng(hash32(state.seed ?? 0, Math.floor(nowMs), i, Math.floor(c.variantSeed * 1e6), 0xd06)),
      night,
      wet,
      pestTiles,
      escaped: state.animals.filter((a) => a.escaped),
      barn,
      warehouse,
      lanterns,
    };
    unstick(state, c);
    settleHop(c, nowMs);

    // Mood: loves pets, sunny days and a job well done; storms are a bit scary.
    let target = 72;
    if (nowMs - c.lastPetAt < 600_000) target += 16;
    if (storm && c.state !== "napping") target -= 10;
    if (c.state === "playing" || c.state === "watching_pond") target += 6;
    c.happiness = clamp(c.happiness + (clamp(target, 0, 100) - c.happiness) * (1 - Math.exp(-dt / 120)), 0, 100);

    let remaining = Math.min(dt, MAX_MOVE_SECONDS_PER_TICK);
    let first = true;
    while (remaining > 1e-6) {
      const h = Math.min(MOVE_SUBSTEP, remaining);
      decide(ctx, c, first ? h + Math.max(0, dt - MAX_MOVE_SECONDS_PER_TICK) : h);
      first = false;
      moveCompanion(ctx, c, h);
      remaining -= h;
    }
  });

  // Calming aura: animals near a calm, purring cat cheer up.
  const calmCats = list.filter(
    (c) => c.species === "cat" && (c.state === "napping" || c.state === "watching_pond" || c.state === "roaming")
  );
  calmAura(state, calmCats, dt);
}
