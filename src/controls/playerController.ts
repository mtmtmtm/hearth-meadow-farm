import { findPath, isTileWalkableForPlayer } from "@/controls/pathfinding";
import { getTile, type FarmState, type FarmTile, type PlayerState, type QueuedTask } from "@/lib/types";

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
