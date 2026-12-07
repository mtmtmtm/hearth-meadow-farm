import type { AnimalBehaviorState, AnimalInstance, FarmState, FarmTile, StructureType } from "../lib/types";
import { getTile, tileIndex, WORLD_SIZE } from "../lib/types";
import { ANIMAL_CATALOG, MACHINERY_CATALOG } from "../lib/catalog";
import { DIRS4, isAnimalBarrier, isShoreWaterFor } from "./enclosure";
import { collectStructures, withinRadius } from "./crops";
import { clamp, createRng, hash32, hasRecentEvent, isNightTime, pushFarmEvent } from "./weather";

/** Seconds a herd bell keeps animals following the farmer. */
export const HERD_FOLLOW_SECONDS = 12;
/** Distance from the nearest coop/barn beyond which a loose animal counts as escaped. */
const HOME_RADIUS = 5.5;
const MAX_MOVE_SECONDS_PER_TICK = 6;
const MOVE_SUBSTEP = 0.25;

const STATE_SPEED: Record<AnimalBehaviorState, number> = {
  grazing: 0.18,
  wandering: 0.55,
  napping: 0,
  escaping: 0.95,
  nibbling: 0,
  huddling: 1,
  splashing: 0.45,
  following_farmer: 1.35,
};

type Point = readonly [number, number];

interface TickContext {
  state: FarmState;
  nowMs: number;
  structures: Map<StructureType, Point[]>;
  shelters: Point[];
  gapSet: Set<number>;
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
    if (a.species === "duck" && tile.ground === "water" && !tile.structure) {
      return a.enclosureId === null ? true : isShoreWaterFor(state, x, z, a.enclosureId);
    }
    return false;
  }
  return a.enclosureId === null ? tile.enclosureId === null : tile.enclosureId === a.enclosureId;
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
  const shelter = nearestShelter(ctx, a);
  if (!shelter) return false;
  const d = Math.hypot(shelter[0] + 0.5 - a.x, shelter[1] + 0.5 - a.z);
  if (d > 12) return false;
  // Aim for a walkable tile hugging the shelter wall.
  let best: { x: number; z: number; d: number } | null = null;
  for (const [dx, dz] of [...DIRS4, [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const nx = shelter[0] + dx;
    const nz = shelter[1] + dz;
    if (!canAnimalOccupy(ctx.state, a, nx, nz)) continue;
    const dd = Math.hypot(nx + 0.5 - a.x, nz + 0.5 - a.z);
    if (!best || dd < best.d) best = { x: nx + 0.5, z: nz + 0.5, d: dd };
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

  switch (a.species) {
    case "duck": {
      if (state.clock.rainIntensity > 0.4 && r < 0.6) {
        // Splash about in rain puddles right where we are.
        setTarget(a, a.x + (ctx.rng() - 0.5) * 0.6, a.z + (ctx.rng() - 0.5) * 0.6);
        if (!canAnimalOccupy(state, a, Math.floor(a.targetX), Math.floor(a.targetZ))) setTarget(a, a.x, a.z);
        enterState(a, "splashing", 4 + ctx.rng() * 5);
        return;
      }
      if (r < 0.65) {
        const res = bfs(state, a, Math.floor(a.x), Math.floor(a.z), (_i, t) => t.ground === "water", 7);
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
        const s = nearestShelter(ctx, a);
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
              const s = getTile(state, t.x + dx, t.z + dz)?.structure?.type;
              return s === "wild_tree" || s === "barn" || s === "coop";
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

function decide(ctx: TickContext, a: AnimalInstance, dt: number): void {
  a.stateTimer -= dt;

  if (a.state === "following_farmer") {
    if (a.stateTimer > 0) {
      const p = ctx.state.player;
      const ang = a.variantSeed * Math.PI * 2;
      setTarget(a, p.x + Math.cos(ang) * 1.1, p.z + Math.sin(ang) * 1.1);
      return;
    }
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
    const graze = { cow: 0.22, sheep: 0.24, chicken: 0.18, duck: 0.16 }[a.species];
    const wear = { cow: 0.0035, sheep: 0.003, chicken: 0.0012, duck: 0.001 }[a.species];
    a.hunger += dt * graze;
    tile.grazed = clamp(tile.grazed + dt * wear, 0, 1);
  }
  const nearTrough = withinRadius(
    ctx.structures.get("trough"),
    Math.floor(a.x),
    Math.floor(a.z),
    MACHINERY_CATALOG.trough.radius
  );
  if (nearTrough) a.hunger += dt * 0.5;
  a.hunger = clamp(a.hunger, 0, 100);

  // Happiness drifts toward a mood target.
  let target = 62;
  if (a.hunger > 60) target += 14;
  else if (a.hunger < 25) target -= 22;
  if (a.enclosed) target += 10;
  if (nearTrough) target += 6;
  if (ctx.nowMs - a.lastPetAt < 600_000) target += 10;
  if (ctx.storm && a.state !== "huddling") target -= 12;
  if (a.species === "duck" && a.state === "splashing") target += 8;
  if (a.escaped) target -= 4;
  a.happiness = clamp(a.happiness + (clamp(target, 0, 100) - a.happiness) * (1 - Math.exp(-dt / 90)), 0, 100);

  // Product generation.
  if (a.productReady) return 0;
  let rate = a.hunger > 55 && a.happiness > 45 ? 1 : a.hunger > 25 ? 0.6 : 0.2;
  if (!a.enclosed) rate *= 0.4; // distracted wanderers produce slowly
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
): { productsReady: number; animalsEscaped: number } {
  const dt = Math.max(0, dtSeconds);
  const out = { productsReady: 0, animalsEscaped: 0 };
  if (dt === 0 || state.animals.length === 0) return out;

  const structures = collectStructures(state);
  const shelters = [...(structures.get("coop") ?? []), ...(structures.get("barn") ?? [])];
  const gapSet = new Set<number>(state.enclosure.openGaps.map((g) => tileIndex(g.x, g.z)));
  const counters = { escaped: 0 };

  state.animals.forEach((a, i) => {
    const ctx: TickContext = {
      state,
      nowMs,
      structures,
      shelters,
      gapSet,
      night: isNightTime(state.clock.timeOfDay),
      storm: state.clock.weather === "storm",
      rng: createRng(hash32(state.seed, Math.floor(nowMs), i, Math.floor(a.variantSeed * 1e6))),
    };
    if (!Number.isFinite(a.x) || !Number.isFinite(a.z)) {
      a.x = a.targetX = 17.5;
      a.z = a.targetZ = 17.5;
    }

    out.productsReady += updateNeeds(ctx, a, dt);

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
  });

  out.animalsEscaped = counters.escaped;
  state.enclosure.escapedAnimalIds = state.animals.filter((a) => a.escaped).map((a) => a.id);
  return out;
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
