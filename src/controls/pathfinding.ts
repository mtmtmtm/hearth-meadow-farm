import { getTile, inBounds, WORLD_SIZE, type FarmState } from "@/lib/types";

/**
 * Structures the farmer cannot pass through.
 * Wooden gates stay walkable on foot. Crops, soil, grass, and paths stay walkable on foot.
 * Irrigation ditches (`tile.hasDitch`) stay walkable on foot and crossable by a tractor.
 * Hedgerows and shoreline pumps are solid 1×1 obstacles.
 * A Cedar Water Tower and Glass Conservatory block every tile of their 2×2 footprints.
 * Cedar Apiaries and Compost Tumblers are solid 1×1 obstacles.
 * A riding Vintage Tractor refuses gates, fenced pens, and unripe crops.
 * Ripe beds (growth >= 1) stay driveable so a reaper can reach the middle of a field.
 * Harvest routing may also cross younger crops (`allowPlanted`).
 */
const BLOCKING_STRUCTURES: ReadonlySet<string> = new Set([
  "fence",
  "hedgerow",
  "barn",
  "coop",
  "fishing_booth",
  "wild_tree",
  "rock",
  "windmill",
  "water_tower",
  "warehouse",
  "sprinkler",
  "water_pump",
  "trough",
  "scarecrow",
  "ladybug_box",
  "owl_perch",
  "lantern",
  "preserves_kitchen",
  "creamery",
  "smokehouse",
  "farm_stand",
  "bench",
  "beehive",
  "greenhouse",
  "compost_bin",
]);

/** Diagonal neighbors sit ~1.41 tiles away, inside the farmer's 1.45 work reach. */
const ADJACENT_REACH = 1.45;

/**
 * Extra cost for stepping onto an ember. A short detour stays cheaper;
 * a long way around still crosses fire when it is the only easy route.
 */
const FIRE_AVOID_COST = 4;

const SQRT2 = Math.SQRT2;

const NEIGHBORS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

interface HeapNode {
  f: number;
  g: number;
  i: number;
}

function tileKey(x: number, z: number): number {
  return z * WORLD_SIZE + x;
}

function heapPush(heap: HeapNode[], node: HeapNode): void {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    const parentNode = heap[parent];
    const child = heap[i];
    if (!parentNode || !child || parentNode.f <= child.f) break;
    heap[parent] = child;
    heap[i] = parentNode;
    i = parent;
  }
}

function heapPop(heap: HeapNode[]): HeapNode | undefined {
  if (heap.length === 0) return undefined;
  const top = heap[0];
  const last = heap.pop();
  if (!top || heap.length === 0 || !last) return top;
  heap[0] = last;
  let i = 0;
  for (;;) {
    const left = i * 2 + 1;
    const right = left + 1;
    let smallest = i;
    const current = heap[smallest];
    const leftNode = heap[left];
    const rightNode = heap[right];
    if (left < heap.length && leftNode && current && leftNode.f < current.f) smallest = left;
    const best = heap[smallest];
    if (right < heap.length && rightNode && best && rightNode.f < best.f) smallest = right;
    if (smallest === i) break;
    const swapA = heap[i];
    const swapB = heap[smallest];
    if (!swapA || !swapB) break;
    heap[i] = swapB;
    heap[smallest] = swapA;
    i = smallest;
  }
  return top;
}

export function isTileWalkableForPlayer(
  state: FarmState,
  x: number,
  z: number,
  ridingTractor = false,
  allowPlanted = false
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const tx = Math.floor(x);
  const tz = Math.floor(z);
  if (!inBounds(tx, tz)) return false;
  const tile = getTile(state, tx, tz);
  if (!tile) return false;
  if (!state.unlockedParcels.includes(tile.parcelId)) return false;
  if (tile.ground === "water") return false;
  const structure = tile.structure;
  if (structure && BLOCKING_STRUCTURES.has(structure.type)) return false;
  if (ridingTractor) {
    if (structure?.type === "gate") return false;
    if (tile.enclosureId !== null) return false;
    // Ripe beds are a harvest swath. Younger crops block till and plant unless this is a harvest route.
    if (tile.crop !== null && !allowPlanted && (tile.crop.growth ?? 0) < 1) return false;
  }
  return true;
}

function canStep(
  state: FarmState,
  x: number,
  z: number,
  nx: number,
  nz: number,
  ridingTractor: boolean,
  allowPlanted = false
): boolean {
  if (!isTileWalkableForPlayer(state, nx, nz, ridingTractor, allowPlanted)) return false;
  const dx = nx - x;
  const dz = nz - z;
  if (dx !== 0 && dz !== 0) {
    // Both shoulders must be open so the farmer doesn't clip a fence corner.
    if (!isTileWalkableForPlayer(state, x + dx, z, ridingTractor, allowPlanted)) return false;
    if (!isTileWalkableForPlayer(state, x, z + dz, ridingTractor, allowPlanted)) return false;
  }
  return true;
}

const ORTHOGONAL: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Walkable land tiles that orthogonally touch the unlocked pond body
 * connected to `(waterX, waterZ)`. The pond center of a 3×3 pool has no
 * land inside work reach, so chores aim at this shoreline instead.
 */
export function pondShoreTiles(
  state: FarmState,
  waterX: number,
  waterZ: number,
  ridingTractor = false
): Array<{ x: number; z: number }> {
  const sx = Math.floor(waterX);
  const sz = Math.floor(waterZ);
  if (!inBounds(sx, sz)) return [];
  const origin = getTile(state, sx, sz);
  if (!origin || origin.ground !== "water") return [];
  if (!state.unlockedParcels.includes(origin.parcelId)) return [];

  const seen = new Uint8Array(WORLD_SIZE * WORLD_SIZE);
  const shoreSeen = new Uint8Array(WORLD_SIZE * WORLD_SIZE);
  const stack: number[] = [];
  const start = tileKey(sx, sz);
  seen[start] = 1;
  stack.push(start);
  const shores: Array<{ x: number; z: number }> = [];

  while (stack.length > 0) {
    const index = stack.pop();
    if (index == null) break;
    const x = index % WORLD_SIZE;
    const z = Math.floor(index / WORLD_SIZE);
    for (const [dx, dz] of ORTHOGONAL) {
      const nx = x + dx;
      const nz = z + dz;
      if (!inBounds(nx, nz)) continue;
      const tile = getTile(state, nx, nz);
      if (!tile || !state.unlockedParcels.includes(tile.parcelId)) continue;
      const key = tileKey(nx, nz);
      if (tile.ground === "water") {
        if (seen[key]) continue;
        seen[key] = 1;
        stack.push(key);
        continue;
      }
      if (shoreSeen[key]) continue;
      if (!isTileWalkableForPlayer(state, nx, nz, ridingTractor)) continue;
      shoreSeen[key] = 1;
      shores.push({ x: nx, z: nz });
    }
  }
  return shores;
}

function octile(ax: number, az: number, bx: number, bz: number): number {
  const dx = Math.abs(ax - bx);
  const dz = Math.abs(az - bz);
  return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
}

/** True when the grid segment stays on walkable tiles and doesn't cut corners. */
function segmentClear(
  state: FarmState,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  ridingTractor: boolean,
  allowPlanted = false
): boolean {
  let x = x0;
  let z = z0;
  const dx = Math.abs(x1 - x0);
  const dz = Math.abs(z1 - z0);
  const sx = x0 < x1 ? 1 : x0 > x1 ? -1 : 0;
  const sz = z0 < z1 ? 1 : z0 > z1 ? -1 : 0;
  let err = dx - dz;
  const maxSteps = dx + dz + 2;
  for (let n = 0; n < maxSteps; n += 1) {
    if (x === x1 && z === z1) return true;
    const e2 = 2 * err;
    const stepX = sx !== 0 && e2 > -dz;
    const stepZ = sz !== 0 && e2 < dx;
    if (!stepX && !stepZ) return false;
    if (stepX) {
      err -= dz;
      x += sx;
    }
    if (stepZ) {
      err += dx;
      z += sz;
    }
    if (!isTileWalkableForPlayer(state, x, z, ridingTractor, allowPlanted)) return false;
    // Don't shortcut across embers; the search already paid to walk around them.
    if (!(x === x1 && z === z1) && getTile(state, x, z)?.onFire) return false;
    if (stepX && stepZ) {
      if (!isTileWalkableForPlayer(state, x - sx, z, ridingTractor, allowPlanted)) return false;
      if (!isTileWalkableForPlayer(state, x, z - sz, ridingTractor, allowPlanted)) return false;
    }
  }
  return false;
}

function smoothTiles(
  state: FarmState,
  tiles: Array<{ x: number; z: number }>,
  ridingTractor: boolean,
  allowPlanted = false
): Array<{ x: number; z: number }> {
  if (tiles.length <= 2) return tiles;
  const smooth: Array<{ x: number; z: number }> = [];
  const first = tiles[0];
  if (!first) return tiles;
  smooth.push(first);
  let anchor = 0;
  while (anchor < tiles.length - 1) {
    let furthest = anchor + 1;
    const from = tiles[anchor];
    if (!from) break;
    for (let j = tiles.length - 1; j > anchor + 1; j -= 1) {
      const to = tiles[j];
      if (!to) continue;
      if (segmentClear(state, from.x, from.z, to.x, to.z, ridingTractor, allowPlanted)) {
        furthest = j;
        break;
      }
    }
    const next = tiles[furthest];
    if (!next) break;
    smooth.push(next);
    anchor = furthest;
  }
  return smooth;
}

function toCenters(tiles: Array<{ x: number; z: number }>, skipFirst: boolean): Array<{ x: number; z: number }> {
  const slice = skipFirst && tiles.length > 1 ? tiles.slice(1) : skipFirst ? [] : tiles;
  const points: Array<{ x: number; z: number }> = [];
  for (const tile of slice) {
    const point = { x: tile.x + 0.5, z: tile.z + 0.5 };
    const prev = points[points.length - 1];
    if (prev && Math.abs(prev.x - point.x) < 0.04 && Math.abs(prev.z - point.z) < 0.04) continue;
    points.push(point);
  }
  return points;
}

interface GoalSet {
  mask: Uint8Array;
  cells: Array<{ x: number; z: number }>;
}

function collectGoals(
  state: FarmState,
  gx: number,
  gz: number,
  allowAdjacentGoal: boolean,
  ridingTractor: boolean,
  allowPlanted = false
): GoalSet {
  const mask = new Uint8Array(WORLD_SIZE * WORLD_SIZE);
  const cells: Array<{ x: number; z: number }> = [];
  const consider = (tx: number, tz: number, dist: number): void => {
    if (!inBounds(tx, tz)) return;
    if (dist > (allowAdjacentGoal ? ADJACENT_REACH : 0)) return;
    if (!isTileWalkableForPlayer(state, tx, tz, ridingTractor, allowPlanted)) return;
    const key = tileKey(tx, tz);
    if (mask[key]) return;
    mask[key] = 1;
    cells.push({ x: tx, z: tz });
  };

  if (!inBounds(gx, gz) && !allowAdjacentGoal) return { mask, cells };

  if (allowAdjacentGoal) {
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        consider(gx + dx, gz + dz, Math.hypot(dx, dz));
      }
    }
  } else {
    consider(gx, gz, 0);
  }
  return { mask, cells };
}

function nearestGoalHeuristic(cells: Array<{ x: number; z: number }>, x: number, z: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (const cell of cells) {
    const h = octile(x, z, cell.x, cell.z);
    if (h < best) best = h;
  }
  return best;
}

/**
 * 8-directional A* across the 36×36 meadow.
 * Waypoints are tile centers. Corner cuts are rejected.
 * Stops on the nearest reachable cell in `goals`.
 */
function searchGoals(
  state: FarmState,
  startX: number,
  startZ: number,
  goals: GoalSet,
  ridingTractor: boolean,
  allowPlanted = false
): Array<{ x: number; z: number }> {
  const sx = Math.floor(startX);
  const sz = Math.floor(startZ);
  if (!inBounds(sx, sz)) return [];
  if (goals.cells.length === 0) return [];

  const startIndex = tileKey(sx, sz);
  if (goals.mask[startIndex]) {
    const center = { x: sx + 0.5, z: sz + 0.5 };
    if (Math.hypot(center.x - startX, center.z - startZ) <= 0.08) return [];
    return [center];
  }

  const cellCount = WORLD_SIZE * WORLD_SIZE;
  const gScore = new Float64Array(cellCount);
  gScore.fill(Number.POSITIVE_INFINITY);
  const parent = new Int16Array(cellCount);
  parent.fill(-1);
  const closed = new Uint8Array(cellCount);
  const heap: HeapNode[] = [];

  gScore[startIndex] = 0;
  heapPush(heap, { f: nearestGoalHeuristic(goals.cells, sx, sz), g: 0, i: startIndex });

  let found = -1;
  const maxPops = cellCount;
  let pops = 0;

  while (heap.length > 0 && pops < maxPops) {
    pops += 1;
    const node = heapPop(heap);
    if (!node) break;
    if (node.g > gScore[node.i] + 1e-6) continue;
    if (closed[node.i]) continue;
    closed[node.i] = 1;

    if (goals.mask[node.i]) {
      found = node.i;
      break;
    }

    const x = node.i % WORLD_SIZE;
    const z = Math.floor(node.i / WORLD_SIZE);

    for (const [dx, dz, cost] of NEIGHBORS) {
      const nx = x + dx;
      const nz = z + dz;
      if (!inBounds(nx, nz)) continue;
      if (!canStep(state, x, z, nx, nz, ridingTractor, allowPlanted)) continue;
      const ni = tileKey(nx, nz);
      if (closed[ni]) continue;
      const firePenalty = getTile(state, nx, nz)?.onFire ? FIRE_AVOID_COST : 0;
      const tentative = node.g + cost + firePenalty;
      if (tentative + 1e-6 >= gScore[ni]) continue;
      gScore[ni] = tentative;
      parent[ni] = node.i;
      const h = nearestGoalHeuristic(goals.cells, nx, nz);
      heapPush(heap, { f: tentative + h, g: tentative, i: ni });
    }
  }

  if (found < 0) return [];

  const reversed: Array<{ x: number; z: number }> = [];
  let cursor = found;
  const guard = cellCount;
  for (let n = 0; n < guard; n += 1) {
    reversed.push({ x: cursor % WORLD_SIZE, z: Math.floor(cursor / WORLD_SIZE) });
    if (cursor === startIndex) break;
    const prev = parent[cursor];
    if (prev == null || prev < 0) break;
    cursor = prev;
  }
  reversed.reverse();
  if (reversed.length === 0 || reversed[0]?.x !== sx || reversed[0]?.z !== sz) return [];

  const smooth = smoothTiles(state, reversed, ridingTractor, allowPlanted);
  const points = toCenters(smooth, true);

  while (points.length > 1) {
    const first = points[0];
    if (!first) break;
    if (Math.hypot(first.x - startX, first.z - startZ) >= 0.18) break;
    points.shift();
  }

  const capped = points.length > 96 ? points.slice(0, 95) : points;
  const last = points[points.length - 1];
  if (last && capped[capped.length - 1] !== last) capped.push(last);
  return capped;
}

/**
 * 8-directional A* across the 36×36 meadow.
 * Waypoints are tile centers. Corner cuts are rejected.
 * With `allowAdjacentGoal`, the search stops on the nearest walkable tile
 * within reach of the goal (the goal itself when it can be stood on).
 */
export function findPath(
  state: FarmState,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  allowAdjacentGoal = false,
  ridingTractor = false,
  allowPlanted = false
): Array<{ x: number; z: number }> {
  if (!Number.isFinite(startX) || !Number.isFinite(startZ) || !Number.isFinite(goalX) || !Number.isFinite(goalZ)) {
    return [];
  }

  const sx = Math.floor(startX);
  const sz = Math.floor(startZ);
  const gx = Math.floor(goalX);
  const gz = Math.floor(goalZ);
  if (!inBounds(sx, sz)) return [];

  return searchGoals(
    state,
    startX,
    startZ,
    collectGoals(state, gx, gz, allowAdjacentGoal, ridingTractor, allowPlanted),
    ridingTractor,
    allowPlanted
  );
}

/**
 * Walkable tiles that touch a `w × h` footprint, excluding the footprint itself.
 * Farmers can arrive on whichever side is closest instead of the anchor corner.
 */
function collectFootprintApproachGoals(
  state: FarmState,
  anchorX: number,
  anchorZ: number,
  w: number,
  h: number,
  ridingTractor: boolean
): GoalSet {
  const mask = new Uint8Array(WORLD_SIZE * WORLD_SIZE);
  const cells: Array<{ x: number; z: number }> = [];
  const width = Math.max(1, Math.min(WORLD_SIZE, Math.floor(w)));
  const height = Math.max(1, Math.min(WORLD_SIZE, Math.floor(h)));
  const ax = Math.floor(anchorX);
  const az = Math.floor(anchorZ);
  const inside = (tx: number, tz: number): boolean => tx >= ax && tx < ax + width && tz >= az && tz < az + height;

  for (let dz = -1; dz <= height; dz += 1) {
    for (let dx = -1; dx <= width; dx += 1) {
      const tx = ax + dx;
      const tz = az + dz;
      if (inside(tx, tz)) continue;
      if (!inBounds(tx, tz)) continue;
      if (!isTileWalkableForPlayer(state, tx, tz, ridingTractor)) continue;
      const key = tileKey(tx, tz);
      if (mask[key]) continue;
      mask[key] = 1;
      cells.push({ x: tx, z: tz });
    }
  }
  return { mask, cells };
}

/**
 * Route to the nearest walkable tile beside any cell of a building footprint.
 * A 2×2 warehouse or a 2×1 animal house can be approached from the closest side.
 */
export function findFootprintApproachPath(
  state: FarmState,
  fromX: number,
  fromZ: number,
  anchorX: number,
  anchorZ: number,
  w: number,
  h: number,
  ridingTractor = false
): Array<{ x: number; z: number }> {
  if (
    !Number.isFinite(fromX) ||
    !Number.isFinite(fromZ) ||
    !Number.isFinite(anchorX) ||
    !Number.isFinite(anchorZ) ||
    !Number.isFinite(w) ||
    !Number.isFinite(h)
  ) {
    return [];
  }
  if (!inBounds(Math.floor(fromX), Math.floor(fromZ))) return [];
  const goals = collectFootprintApproachGoals(state, anchorX, anchorZ, w, h, ridingTractor);
  return searchGoals(state, fromX, fromZ, goals, ridingTractor);
}

/**
 * Path to the nearest reachable shoreline of the pond that contains
 * `(waterX, waterZ)`. Empty when no shore can be reached, or when the
 * farmer is already standing on the nearest shore tile's center.
 */
export function findPondShorePath(
  state: FarmState,
  startX: number,
  startZ: number,
  waterX: number,
  waterZ: number,
  ridingTractor = false
): Array<{ x: number; z: number }> {
  if (!Number.isFinite(startX) || !Number.isFinite(startZ) || !Number.isFinite(waterX) || !Number.isFinite(waterZ)) {
    return [];
  }
  const shores = pondShoreTiles(state, waterX, waterZ, ridingTractor);
  if (shores.length === 0) return [];

  const ranked = shores
    .map((shore) => ({
      shore,
      dist: Math.hypot(startX - (shore.x + 0.5), startZ - (shore.z + 0.5)),
    }))
    .sort((a, b) => a.dist - b.dist);

  const sx = Math.floor(startX);
  const sz = Math.floor(startZ);
  const limit = Math.min(ranked.length, 16);
  for (let i = 0; i < limit; i += 1) {
    const shore = ranked[i]?.shore;
    if (!shore) continue;
    if (sx === shore.x && sz === shore.z) {
      const center = { x: shore.x + 0.5, z: shore.z + 0.5 };
      if (Math.hypot(center.x - startX, center.z - startZ) <= 0.08) return [];
      return [center];
    }
    const path = findPath(state, startX, startZ, shore.x + 0.5, shore.z + 0.5, false, ridingTractor);
    if (path.length > 0) return path;
  }
  return [];
}
