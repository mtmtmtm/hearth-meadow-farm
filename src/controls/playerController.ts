import { findPath, isTileWalkableForPlayer } from "@/controls/pathfinding";
import { ANIMAL_CATALOG, CROP_CATALOG, CROP_IDS, FENCE_REPAIR_COST, SPRAY_COST } from "@/lib/catalog";
import {
  getTile,
  inBounds,
  type AnimalInstance,
  type CropId,
  type FarmState,
  type FarmTile,
  type PlayerState,
  type QueuedTask,
} from "@/lib/types";

export interface InputKeys {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

const WALK_SPEED = 3.4;
const TRACTOR_SPEED = 6.2;
const WORK_REACH = 1.45;
const MOVE_REACH = 0.35;
const WAYPOINT_SNAP = 0.08;
const MAX_STEP = 0.35;

function sameTask(a: QueuedTask, b: QueuedTask): boolean {
  return a.kind === b.kind && a.tx === b.tx && a.tz === b.tz;
}

function speedOf(player: PlayerState): number {
  return player.ridingTractor ? TRACTOR_SPEED : WALK_SPEED;
}

function slideTo(state: FarmState, nx: number, nz: number): void {
  const player = state.player;
  if (isTileWalkableForPlayer(state, nx, player.z)) player.x = nx;
  if (isTileWalkableForPlayer(state, player.x, nz)) player.z = nz;
}

function faceFromDelta(player: PlayerState, dx: number, dz: number): void {
  const screenHorizontal = dx - dz;
  if (screenHorizontal > 0.02) player.facing = 1;
  else if (screenHorizontal < -0.02) player.facing = -1;
}

/** Isometric wish vector: camera sits at (+1, +1.05, +1), so screen axes run on the diagonals. */
function wishVector(keys: InputKeys): { x: number; z: number } {
  let x = 0;
  let z = 0;
  if (keys.up) {
    x += -1;
    z += -1;
  }
  if (keys.down) {
    x += 1;
    z += 1;
  }
  if (keys.left) {
    x += -1;
    z += 1;
  }
  if (keys.right) {
    x += 1;
    z += -1;
  }
  const length = Math.hypot(x, z);
  if (length < 1e-6) return { x: 0, z: 0 };
  return { x: x / length, z: z / length };
}

function taskTarget(state: FarmState, task: QueuedTask): { x: number; z: number } | null {
  if (task.animalId) {
    const animal = state.animals.find((candidate) => candidate.id === task.animalId);
    if (!animal) return null;
    return { x: animal.x, z: animal.z };
  }
  return { x: task.tx + 0.5, z: task.tz + 0.5 };
}

function dropTask(player: PlayerState): void {
  player.activeTask = null;
  player.path = [];
  player.moving = false;
}

function followPath(state: FarmState, dt: number): boolean {
  const player = state.player;
  const speed = speedOf(player);
  let budget = speed * Math.min(dt, 0.25);
  let moved = false;
  let hops = 0;

  while (budget > 0.0001 && player.path.length > 0 && hops < 10) {
    hops += 1;
    const waypoint = player.path[0];
    if (!waypoint) break;
    const dx = waypoint.x - player.x;
    const dz = waypoint.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= WAYPOINT_SNAP) {
      if (isTileWalkableForPlayer(state, waypoint.x, waypoint.z)) {
        player.x = waypoint.x;
        player.z = waypoint.z;
        moved = true;
      }
      player.path.shift();
      continue;
    }

    const step = Math.min(budget, dist, MAX_STEP);
    const beforeX = player.x;
    const beforeZ = player.z;
    slideTo(state, player.x + (dx / dist) * step, player.z + (dz / dist) * step);
    const travel = Math.hypot(player.x - beforeX, player.z - beforeZ);
    if (travel < 1e-5) {
      if (dist < 0.45) {
        player.path.shift();
        continue;
      }
      break;
    }
    moved = true;
    faceFromDelta(player, dx, dz);
    budget -= travel;
  }

  return moved;
}

export function enqueueMouseTasks(state: FarmState, tasks: QueuedTask[], replaceQueue = false): void {
  const player = state.player;
  player.controlMode = "mouse";

  if (replaceQueue) {
    const next: QueuedTask[] = [];
    for (const task of tasks) {
      if (next.some((existing) => sameTask(existing, task))) continue;
      next.push({ ...task });
    }
    player.taskQueue = next;
    player.activeTask = null;
    player.path = [];
    return;
  }

  for (const task of tasks) {
    if (player.activeTask && sameTask(player.activeTask, task)) continue;
    if (player.taskQueue.some((existing) => sameTask(existing, task))) continue;
    player.taskQueue.push({ ...task });
  }
}

export function stepPlayerController(
  state: FarmState,
  keys: InputKeys,
  dtSeconds: number,
  onExecuteTask: (task: QueuedTask) => void
): void {
  const dt = Number.isFinite(dtSeconds) ? Math.max(0, dtSeconds) : 0;
  const player = state.player;
  const keyHeld = keys.up || keys.down || keys.left || keys.right;

  if (keyHeld) {
    // Keyboard movement always wins, instantly, over hands-off mode.
    player.autonomous = false;
    player.autonomousStatus = undefined;
    player.controlMode = "direct";
    player.activeTask = null;
    player.taskQueue = [];
    player.path = [];

    const wish = wishVector(keys);
    if (wish.x === 0 && wish.z === 0) {
      player.moving = false;
    } else {
      faceFromDelta(player, wish.x, wish.z);
      player.moving = true;
      const speed = speedOf(player);
      let left = Math.min(dt, 0.2);
      const slice = Math.min(0.05, 0.45 / speed);
      while (left > 0) {
        const stepDt = Math.min(left, slice);
        slideTo(state, player.x + wish.x * speed * stepDt, player.z + wish.z * speed * stepDt);
        left -= stepDt;
      }
    }
  } else if (player.activeTask || player.taskQueue.length > 0) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (!player.activeTask) {
        player.activeTask = player.taskQueue.shift() ?? null;
        player.path = [];
      }
      const task = player.activeTask;
      if (!task) {
        player.moving = false;
        break;
      }

      const target = taskTarget(state, task);
      if (!target) {
        dropTask(player);
        continue;
      }

      const dist = Math.hypot(player.x - target.x, player.z - target.z);
      const reach = task.kind === "move" ? MOVE_REACH : WORK_REACH;
      if (dist <= reach) {
        faceFromDelta(player, target.x - player.x, target.z - player.z);
        player.working = true;
        player.workAnimTimer = 0.34;
        player.moving = false;
        player.activeTask = null;
        player.path = [];
        onExecuteTask(task);
        break;
      }

      if (task.animalId && player.path.length > 0) {
        const end = player.path[player.path.length - 1];
        if (end && Math.hypot(end.x - target.x, end.z - target.z) > 1.35) {
          player.path = [];
        }
      }

      if (player.path.length === 0) {
        player.path = findPath(state, player.x, player.z, target.x, target.z, task.kind !== "move");
        if (player.path.length === 0) {
          dropTask(player);
          continue;
        }
      }

      if (dt <= 0) {
        player.moving = true;
        break;
      }

      const walked = followPath(state, dt);
      if (!walked) {
        player.path = findPath(state, player.x, player.z, target.x, target.z, task.kind !== "move");
        const retried = player.path.length > 0 && followPath(state, dt);
        if (!retried) {
          dropTask(player);
          continue;
        }
      }
      player.moving = true;
      break;
    }
  } else {
    player.moving = false;
  }

  player.workAnimTimer = Math.max(0, player.workAnimTimer - dt);
  player.working = player.workAnimTimer > 0;
}

const TILE_SCAN = 2;

function tilePriority(tile: FarmTile): number | null {
  if (tile.crop && tile.crop.growth >= 0.999) return 0;
  if (tile.pest) return 1;
  if (tile.structure?.type === "gate") return 2;
  if (tile.structure?.type === "fence" && tile.structure.damaged) return 3;
  if (tile.crop && tile.moisture < 0.45) return 4;
  if ((tile.ground === "soil" || tile.ground === "grass") && !tile.crop && !tile.pest && !tile.structure) {
    return 5;
  }
  return null;
}

/**
 * Space / E helper for direct control.
 * A nearby animal wins; otherwise the most urgent tile in front of or around the farmer.
 */
export function findNearestInteractable(
  state: FarmState
): { x: number; z: number; animalId?: string } | null {
  const player = state.player;
  let bestAnimal: { x: number; z: number; animalId: string } | null = null;
  let bestAnimalDist = 1.9;

  for (const animal of state.animals) {
    const dist = Math.hypot(animal.x - player.x, animal.z - player.z);
    if (dist <= bestAnimalDist) {
      bestAnimalDist = dist;
      bestAnimal = { x: animal.x, z: animal.z, animalId: animal.id };
    }
  }
  if (bestAnimal) return bestAnimal;

  const faceX = player.facing === 1 ? 1 : -1;
  const faceZ = player.facing === 1 ? -1 : 1;
  const originX = Math.floor(player.x);
  const originZ = Math.floor(player.z);

  let best: { x: number; z: number; priority: number; dist: number; inFront: boolean } | null = null;

  for (let dz = -TILE_SCAN; dz <= TILE_SCAN; dz += 1) {
    for (let dx = -TILE_SCAN; dx <= TILE_SCAN; dx += 1) {
      const x = originX + dx;
      const z = originZ + dz;
      const tile = getTile(state, x, z);
      if (!tile) continue;
      const priority = tilePriority(tile);
      if (priority == null) continue;
      const cx = x + 0.5;
      const cz = z + 0.5;
      const dist = Math.hypot(cx - player.x, cz - player.z);
      if (dist > 1.5) continue;
      const inFront = (cx - player.x) * faceX + (cz - player.z) * faceZ > 0.12;
      if (
        !best ||
        priority < best.priority ||
        (priority === best.priority && inFront !== best.inFront && inFront) ||
        (priority === best.priority && inFront === best.inFront && dist < best.dist)
      ) {
        best = { x, z, priority, dist, inFront };
      }
    }
  }

  if (!best) return null;
  return { x: best.x, z: best.z };
}

const CHORE_REST_MIN = 0.55;
const CHORE_REST_MAX = 1.1;
const STROLL_REST_MIN = 2.5;
const STROLL_REST_MAX = 4.5;
const PET_COOLDOWN_MS = 90_000;
const THIRSTY_MOISTURE = 0.52;

const STROLL_NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

type StrollTag = "pond" | "orchard" | "meadow";

interface AutoChoice {
  task: QueuedTask;
  status: string;
}

interface StrollSpot {
  tx: number;
  tz: number;
  key: string;
}

interface AutoMemory {
  farmId: string;
  wasAutonomous: boolean;
  pendingRest: boolean;
  restRemaining: number;
  lastKind: QueuedTask["kind"] | null;
  lastTaskId: string | null;
  lastStrollKey: string | null;
}

const autoMemory: AutoMemory = {
  farmId: "",
  wasAutonomous: false,
  pendingRest: false,
  restRemaining: 0,
  lastKind: null,
  lastTaskId: null,
  lastStrollKey: null,
};

let autoSeq = 0;

function restLength(afterStroll: boolean): number {
  if (afterStroll) return STROLL_REST_MIN + Math.random() * (STROLL_REST_MAX - STROLL_REST_MIN);
  return CHORE_REST_MIN + Math.random() * (CHORE_REST_MAX - CHORE_REST_MIN);
}

function makeAutoTask(
  nowMs: number,
  kind: QueuedTask["kind"],
  tx: number,
  tz: number,
  extra?: { cropId?: CropId; animalId?: string }
): QueuedTask {
  autoSeq += 1;
  return {
    id: `auto-${Math.floor(nowMs).toString(36)}-${autoSeq.toString(36)}`,
    kind,
    tx,
    tz,
    ...extra,
  };
}

function ownedSeed(state: FarmState, preferred: CropId): CropId | null {
  if ((state.inventory.seeds[preferred] ?? 0) > 0) return preferred;
  for (const id of CROP_IDS) {
    if ((state.inventory.seeds[id] ?? 0) > 0) return id;
  }
  return null;
}

function canReachWorld(state: FarmState, x: number, z: number, allowAdjacent: boolean): boolean {
  const dist = Math.hypot(state.player.x - x, state.player.z - z);
  if (dist <= (allowAdjacent ? WORK_REACH : MOVE_REACH)) return true;
  return findPath(state, state.player.x, state.player.z, x, z, allowAdjacent).length > 0;
}

function closestTile(
  state: FarmState,
  allowAdjacent: boolean,
  accept: (tile: FarmTile) => boolean
): FarmTile | null {
  const ranked: Array<{ tile: FarmTile; dist: number; x: number; z: number }> = [];
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (!accept(tile)) continue;
    const x = tile.x + 0.5;
    const z = tile.z + 0.5;
    ranked.push({ tile, x, z, dist: Math.hypot(state.player.x - x, state.player.z - z) });
  }
  ranked.sort((a, b) => a.dist - b.dist);
  for (const spot of ranked) {
    if (canReachWorld(state, spot.x, spot.z, allowAdjacent)) return spot.tile;
  }
  return null;
}

function closestAnimal(
  state: FarmState,
  accept: (animal: AnimalInstance) => boolean,
  pointOf: (animal: AnimalInstance) => { x: number; z: number } | null
): AnimalInstance | null {
  const ranked: Array<{ animal: AnimalInstance; dist: number; x: number; z: number }> = [];
  for (const animal of state.animals) {
    if (!accept(animal)) continue;
    const point = pointOf(animal);
    if (!point) continue;
    ranked.push({
      animal,
      x: point.x,
      z: point.z,
      dist: Math.hypot(state.player.x - point.x, state.player.z - point.z),
    });
  }
  ranked.sort((a, b) => a.dist - b.dist);
  for (const spot of ranked) {
    if (canReachWorld(state, spot.x, spot.z, true)) return spot.animal;
  }
  return null;
}

function animalStand(animal: AnimalInstance): { x: number; z: number; tx: number; tz: number } | null {
  if (!Number.isFinite(animal.x) || !Number.isFinite(animal.z)) return null;
  const tx = Math.floor(animal.x);
  const tz = Math.floor(animal.z);
  if (!inBounds(tx, tz)) return null;
  return { x: animal.x, z: animal.z, tx, tz };
}

function herdStand(animal: AnimalInstance): { x: number; z: number; tx: number; tz: number } | null {
  const stand = animalStand(animal);
  if (!stand) return null;
  return { x: stand.tx + 0.5, z: stand.tz + 0.5, tx: stand.tx, tz: stand.tz };
}

function neighborMatches(state: FarmState, x: number, z: number, pred: (tile: FarmTile) => boolean): boolean {
  for (const [dx, dz] of STROLL_NEIGHBORS) {
    const tile = getTile(state, x + dx, z + dz);
    if (tile && pred(tile)) return true;
  }
  return false;
}

function strollTag(state: FarmState, tile: FarmTile): StrollTag | null {
  if (neighborMatches(state, tile.x, tile.z, (next) => next.ground === "water")) return "pond";
  const fruitHere = tile.crop?.id === "apple_tree" || tile.crop?.id === "peach_tree";
  const nearFruit = neighborMatches(
    state,
    tile.x,
    tile.z,
    (next) => next.crop?.id === "apple_tree" || next.crop?.id === "peach_tree"
  );
  const orchardGround = tile.ground === "path" || tile.ground === "meadow_flower" || tile.ground === "grass";
  if (fruitHere || nearFruit || (tile.parcelId === "sunny_orchard" && orchardGround)) return "orchard";
  if (tile.ground === "path" || tile.ground === "meadow_flower") return "meadow";
  if (neighborMatches(state, tile.x, tile.z, (next) => next.structure?.type === "barn")) return "meadow";
  return null;
}

function collectStrollSpots(
  state: FarmState,
  buckets: Record<StrollTag, StrollSpot[]>,
  minDist: number,
  maxDist: number
): void {
  const px = state.player.x;
  const pz = state.player.z;
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (!isTileWalkableForPlayer(state, tile.x + 0.5, tile.z + 0.5)) continue;
    const dist = Math.hypot(px - (tile.x + 0.5), pz - (tile.z + 0.5));
    if (dist < minDist || dist > maxDist) continue;
    const tag = strollTag(state, tile);
    if (!tag) continue;
    buckets[tag].push({ tx: tile.x, tz: tile.z, key: `${tile.x},${tile.z}` });
  }
}

function shuffleInPlace<T>(items: T[]): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const swap = items[i];
    items[i] = items[j] as T;
    items[j] = swap as T;
  }
}

function strollStatus(tag: StrollTag, isVisiting: boolean): string {
  if (isVisiting) return "Exploring neighbor's farm";
  if (tag === "pond") return "Checking the pond";
  if (tag === "orchard") return "Admiring the orchard";
  return "Strolling the meadow";
}

function pickStroll(state: FarmState, isVisiting: boolean, nowMs: number): AutoChoice | null {
  const buckets: Record<StrollTag, StrollSpot[]> = { pond: [], orchard: [], meadow: [] };
  collectStrollSpots(state, buckets, 2.4, 14);
  const nearby = buckets.pond.length + buckets.orchard.length + buckets.meadow.length;
  if (nearby === 0) collectStrollSpots(state, buckets, 0.9, 30);

  const tags: StrollTag[] = ["pond", "orchard", "meadow"];
  shuffleInPlace(tags);

  const trySpots = (skipLast: boolean): AutoChoice | null => {
    for (const tag of tags) {
      const spots = buckets[tag].filter((spot) => !skipLast || spot.key !== autoMemory.lastStrollKey);
      shuffleInPlace(spots);
      const attempts = Math.min(spots.length, 8);
      for (let i = 0; i < attempts; i += 1) {
        const spot = spots[i];
        if (!spot) continue;
        const x = spot.tx + 0.5;
        const z = spot.tz + 0.5;
        if (!canReachWorld(state, x, z, false)) continue;
        if (Math.hypot(state.player.x - x, state.player.z - z) <= MOVE_REACH) continue;
        return {
          task: makeAutoTask(nowMs, "move", spot.tx, spot.tz),
          status: strollStatus(tag, isVisiting),
        };
      }
    }
    return null;
  };

  return trySpots(true) ?? trySpots(false);
}

function hasUrgentChore(state: FarmState): boolean {
  for (const animal of state.animals) {
    if (animal.escaped && animal.state !== "following_farmer") return true;
    if (animal.productReady) return true;
  }
  const canSpray = state.coins >= SPRAY_COST;
  const canRepair = state.coins >= FENCE_REPAIR_COST;
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (canSpray && tile.pest) return true;
    if (canRepair && tile.structure?.type === "fence" && tile.structure.damaged) return true;
    if (tile.crop && tile.crop.growth >= 1) return true;
  }
  return false;
}

function weatherSkipsWater(state: FarmState): boolean {
  return state.clock.weather === "rain" || state.clock.weather === "storm";
}

function chooseAutonomousChore(
  state: FarmState,
  options: { preferredCropId: CropId; isVisiting: boolean; nowMs: number }
): AutoChoice | null {
  const { preferredCropId, isVisiting, nowMs } = options;

  if (isVisiting) {
    if (!weatherSkipsWater(state)) {
      const thirsty = closestTile(state, true, (tile) => {
        if (!tile.crop) return false;
        return tile.moisture < THIRSTY_MOISTURE;
      });
      if (thirsty?.crop) {
        return {
          task: makeAutoTask(nowMs, "water", thirsty.x, thirsty.z),
          status: `Helping water ${CROP_CATALOG[thirsty.crop.id].name}`,
        };
      }
    }
    const pet = closestAnimal(
      state,
      (animal) => nowMs - animal.lastPetAt > PET_COOLDOWN_MS,
      (animal) => {
        const stand = animalStand(animal);
        return stand ? { x: stand.x, z: stand.z } : null;
      }
    );
    const petStand = pet ? animalStand(pet) : null;
    if (pet && petStand) {
      return {
        task: makeAutoTask(nowMs, "pet_animal", petStand.tx, petStand.tz, { animalId: pet.id }),
        status: `Petting ${pet.name}`,
      };
    }
    return pickStroll(state, true, nowMs);
  }

  if (state.coins >= SPRAY_COST) {
    const pest = closestTile(state, true, (tile) => tile.pest !== null);
    if (pest) {
      const cropName = pest.crop ? CROP_CATALOG[pest.crop.id].name : "the patch";
      return {
        task: makeAutoTask(nowMs, "spray", pest.x, pest.z),
        status: `Clearing pests on ${cropName}`,
      };
    }
  }

  if (state.coins >= FENCE_REPAIR_COST) {
    const fence = closestTile(
      state,
      true,
      (tile) => tile.structure?.type === "fence" && tile.structure.damaged === true
    );
    if (fence) {
      return {
        task: makeAutoTask(nowMs, "fence", fence.x, fence.z),
        status: "Repairing loose fence post",
      };
    }
  }

  const escaped = closestAnimal(
    state,
    (animal) => animal.escaped && animal.state !== "following_farmer",
    (animal) => {
      const stand = herdStand(animal);
      return stand ? { x: stand.x, z: stand.z } : null;
    }
  );
  const escapedStand = escaped ? herdStand(escaped) : null;
  if (escaped && escapedStand) {
    return {
      task: makeAutoTask(nowMs, "herd", escapedStand.tx, escapedStand.tz),
      status: `Herding ${escaped.name} back`,
    };
  }

  const ripe = closestTile(state, true, (tile) => {
    const crop = tile.crop;
    return crop !== null && crop.growth >= 1;
  });
  if (ripe?.crop) {
    return {
      task: makeAutoTask(nowMs, "harvest", ripe.x, ripe.z),
      status: `Harvesting ${CROP_CATALOG[ripe.crop.id].name}`,
    };
  }

  const product = closestAnimal(
    state,
    (animal) => animal.productReady,
    (animal) => {
      const stand = animalStand(animal);
      return stand ? { x: stand.x, z: stand.z } : null;
    }
  );
  const productStand = product ? animalStand(product) : null;
  if (product && productStand) {
    const productName = ANIMAL_CATALOG[product.species].productName;
    return {
      task: makeAutoTask(nowMs, "pet_animal", productStand.tx, productStand.tz, { animalId: product.id }),
      status: `Collecting ${productName} from ${product.name}`,
    };
  }

  if (!weatherSkipsWater(state)) {
    const thirsty = closestTile(state, true, (tile) => {
      const crop = tile.crop;
      if (!crop || crop.growth >= 1) return false;
      return tile.moisture < THIRSTY_MOISTURE;
    });
    if (thirsty?.crop) {
      return {
        task: makeAutoTask(nowMs, "water", thirsty.x, thirsty.z),
        status: `Watering ${CROP_CATALOG[thirsty.crop.id].name}`,
      };
    }
  }

  const seed = ownedSeed(state, preferredCropId);
  if (seed) {
    const soil = closestTile(state, true, (tile) => tile.ground === "soil" && !tile.crop && !tile.structure);
    if (soil) {
      return {
        task: makeAutoTask(nowMs, "plant", soil.x, soil.z, { cropId: seed }),
        status: `Planting ${CROP_CATALOG[seed].name}`,
      };
    }
  }

  const affectionate = closestAnimal(
    state,
    (animal) => nowMs - animal.lastPetAt > PET_COOLDOWN_MS,
    (animal) => {
      const stand = animalStand(animal);
      return stand ? { x: stand.x, z: stand.z } : null;
    }
  );
  const affectionateStand = affectionate ? animalStand(affectionate) : null;
  if (affectionate && affectionateStand) {
    return {
      task: makeAutoTask(nowMs, "pet_animal", affectionateStand.tx, affectionateStand.tz, {
        animalId: affectionate.id,
      }),
      status: `Petting ${affectionate.name}`,
    };
  }

  return pickStroll(state, false, nowMs);
}

function commitChoice(state: FarmState, choice: AutoChoice): void {
  enqueueMouseTasks(state, [choice.task], false);
  state.player.autonomousStatus = choice.status;
  autoMemory.lastKind = choice.task.kind;
  autoMemory.lastTaskId = choice.task.id;
  if (choice.task.kind === "move") autoMemory.lastStrollKey = `${choice.task.tx},${choice.task.tz}`;
}

function notePlayerBusy(state: FarmState): void {
  autoMemory.pendingRest = true;
  const current = state.player.activeTask ?? state.player.taskQueue[0];
  if (!current || current.id === autoMemory.lastTaskId) return;
  autoMemory.lastTaskId = current.id;
  autoMemory.lastKind = current.kind;
  state.player.autonomousStatus = "Finishing your chores";
}

/**
 * Hands-off farmer. Finishes whatever the player already queued, rests a beat,
 * then walks the next reachable chore. WASD inside `stepPlayerController`
 * clears autonomous mode and the queue, so keyboard movement never fights it.
 */
export function stepAutonomousFarmer(
  state: FarmState,
  options: { preferredCropId: CropId; isVisiting: boolean; nowMs: number; dtSeconds: number }
): void {
  const player = state.player;
  if (!player.autonomous) {
    player.autonomousStatus = undefined;
    autoMemory.farmId = state.id;
    autoMemory.wasAutonomous = false;
    autoMemory.pendingRest = false;
    autoMemory.restRemaining = 0;
    autoMemory.lastKind = null;
    autoMemory.lastTaskId = null;
    return;
  }

  if (autoMemory.farmId !== state.id) {
    autoMemory.farmId = state.id;
    autoMemory.wasAutonomous = false;
    autoMemory.pendingRest = false;
    autoMemory.restRemaining = 0;
    autoMemory.lastKind = null;
    autoMemory.lastTaskId = null;
    autoMemory.lastStrollKey = null;
  }

  if (!autoMemory.wasAutonomous) {
    autoMemory.wasAutonomous = true;
    autoMemory.pendingRest = true;
    autoMemory.lastKind = null;
  }

  const dt = Number.isFinite(options.dtSeconds) ? Math.min(0.25, Math.max(0, options.dtSeconds)) : 0;
  const busy = player.activeTask !== null || player.taskQueue.length > 0 || player.working || player.workAnimTimer > 0;
  if (busy) {
    notePlayerBusy(state);
    return;
  }

  if (autoMemory.pendingRest) {
    autoMemory.pendingRest = false;
    autoMemory.restRemaining = restLength(autoMemory.lastKind === "move");
  }

  if (autoMemory.restRemaining > 0) {
    if (!options.isVisiting && autoMemory.restRemaining > CHORE_REST_MAX && hasUrgentChore(state)) {
      autoMemory.restRemaining = CHORE_REST_MAX;
    }
    autoMemory.restRemaining -= dt;
    if (autoMemory.restRemaining > 0) return;
  }

  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : 0;
  const choice = chooseAutonomousChore(state, {
    preferredCropId: options.preferredCropId,
    isVisiting: options.isVisiting,
    nowMs,
  });
  if (!choice) {
    autoMemory.restRemaining = 1.25;
    if (!player.autonomousStatus) {
      player.autonomousStatus = options.isVisiting ? "Exploring neighbor's farm" : "Looking over the meadow";
    }
    return;
  }
  commitChoice(state, choice);
}
