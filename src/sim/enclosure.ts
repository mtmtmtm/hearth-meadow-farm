import type { AnimalInstance, EnclosureSummary, FarmState, FarmTile, StructureType } from "../lib/types";
import { getTile, resolveStructureAnchor, tileIndex, WORLD_SIZE } from "../lib/types";

export const DIRS4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Solid farm buildings whose walls animals can't walk through (and that can close a pen). */
export const SOLID_BUILDING_TYPES: ReadonlySet<StructureType> = new Set<StructureType>([
  "barn",
  "coop",
  "warehouse",
  "fishing_booth",
  "water_tower",
  "greenhouse",
  "beehive",
  "compost_bin",
  "preserves_kitchen",
  "creamery",
  "smokehouse",
  "farm_stand",
]);

/**
 * Every tile occupied by the building at (x,z) — anchor and all `isPart`
 * tiles — or just (x,z) itself for a single-tile structure / empty tile.
 */
export function buildingFootprintTiles(state: FarmState, x: number, z: number): FarmTile[] {
  const anchor = resolveStructureAnchor(state, x, z);
  if (!anchor) return [];
  const s = anchor.structure;
  const w = Math.max(1, s?.footprintW ?? 1);
  const h = Math.max(1, s?.footprintH ?? 1);
  if (!s || w * h === 1) return [anchor];
  const out: FarmTile[] = [];
  for (let dz = 0; dz < h; dz++) {
    for (let dx = 0; dx < w; dx++) {
      const t = getTile(state, anchor.x + dx, anchor.z + dz);
      if (!t?.structure) continue;
      if (t === anchor || (t.structure.isPart && t.structure.anchorX === anchor.x && t.structure.anchorZ === anchor.z)) out.push(t);
    }
  }
  return out;
}

/**
 * A tile is an animal barrier if it is an intact fence, a closed gate,
 * a solid building wall (barn, Animal House, Warehouse, Fishing Booth, artisan
 * workshops, Roadside Farm Stand), or natural pond water (so players can build
 * cozy pond-edge pens; ducks may still splash along the shore). Every tile
` * of a multi-tile building (anchor and \`isPart\` tiles alike) is solid, so a
 * long building seals a pen along its full length.
 */
export function isAnimalBarrier(tile: FarmTile | null | undefined): boolean {
  if (!tile) return true;
  if (tile.ground === "water") return true;
  const s = tile.structure;
  if (!s) return false;
  if (s.type === "fence") return !s.damaged;
  if (s.type === "gate") return !s.isOpen;
  return SOLID_BUILDING_TYPES.has(s.type);
}

/** Fence/gate/building tiles that visually form a "wall" line (any state). */
export function isWallLike(tile: FarmTile | null | undefined): boolean {
  const t = tile?.structure?.type;
  return !!t && (t === "fence" || t === "gate" || SOLID_BUILDING_TYPES.has(t));
}

export function isUnlockedTile(state: FarmState, tile: FarmTile | null | undefined): boolean {
  return !!tile && state.unlockedParcels.includes(tile.parcelId);
}

/** Shore water tile a duck from enclosure `id` may splash into without leaving its pen. */
export function isShoreWaterFor(state: FarmState, x: number, z: number, id: number): boolean {
  const tile = getTile(state, x, z);
  if (!tile || tile.ground !== "water" || tile.structure) return false;
  for (const [dx, dz] of DIRS4) {
    const n = getTile(state, x + dx, z + dz);
    if (n && n.enclosureId === id) return true;
  }
  return false;
}

function resolveAnimalEnclosure(state: FarmState, a: AnimalInstance): void {
  let tx = Math.floor(a.x);
  let tz = Math.floor(a.z);
  let tile = getTile(state, tx, tz);

  if (!tile) {
    // Off the map — bring it back to the nearest valid in-bounds point.
    a.x = Math.min(WORLD_SIZE - 0.5, Math.max(0.5, a.x));
    a.z = Math.min(WORLD_SIZE - 0.5, Math.max(0.5, a.z));
    tx = Math.floor(a.x);
    tz = Math.floor(a.z);
    tile = getTile(state, tx, tz);
  }

  if (tile && isAnimalBarrier(tile)) {
    const swimmingDuck = a.species === "duck" && tile.ground === "water" && !tile.structure;
    if (swimmingDuck) {
      // A duck paddling along the shore keeps the pen it came from.
      const keep = a.enclosureId !== null && isShoreWaterFor(state, tx, tz, a.enclosureId);
      a.enclosureId = keep ? a.enclosureId : null;
      a.enclosed = a.enclosureId !== null;
      if (a.enclosed) a.escaped = false;
      return;
    }
    // Something was built on top of the animal (or a gate closed on it):
    // nudge it to the nearest walkable tile, preferring its own pen side.
    let best: { x: number; z: number; score: number } | null = null;
    for (let r = 1; r <= 3 && !best; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const n = getTile(state, tx + dx, tz + dz);
          if (!n || isAnimalBarrier(n) || !isUnlockedTile(state, n)) continue;
          let score = Math.abs(dx) + Math.abs(dz);
          if (n.enclosureId !== null) score -= 0.5;
          if (a.enclosureId !== null && n.enclosureId === a.enclosureId) score -= 1;
          if (!best || score < best.score) best = { x: n.x, z: n.z, score };
        }
      }
    }
    if (best) {
      a.x = best.x + 0.5;
      a.z = best.z + 0.5;
      a.targetX = a.x;
      a.targetZ = a.z;
      a.vx = 0;
      a.vz = 0;
      tile = getTile(state, best.x, best.z);
    }
  }

  const id = tile && !isAnimalBarrier(tile) && isUnlockedTile(state, tile) ? tile.enclosureId : null;
  a.enclosureId = id;
  a.enclosed = id !== null;
  if (a.enclosed) {
    a.escaped = false;
    if (a.state === "escaping") {
      a.state = "grazing";
      a.stateTimer = 2;
    }
  }
}

/**
 * True closed-fence loop detection.
 *
 * Flood-fills from every outer boundary of the unlocked land (map edge and
 * every locked parcel tile) through non-barrier tiles. Anything the flood
 * reaches is OPEN; every unreachable non-barrier unlocked tile is ENCLOSED,
 * grouped into 4-connected pens numbered 1, 2, 3, ...
 */
export function recomputeEnclosures(state: FarmState): EnclosureSummary {
  const N = WORLD_SIZE * WORLD_SIZE;
  const unlocked = new Set(state.unlockedParcels);
  const tiles = state.tiles;
  const reached = new Uint8Array(N);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;

  const passable = (t: FarmTile): boolean => !unlocked.has(t.parcelId) || !isAnimalBarrier(t);

  for (let i = 0; i < N; i++) {
    const t = tiles[i];
    if (!t) continue;
    t.enclosureId = null;
    const onEdge = t.x === 0 || t.z === 0 || t.x === WORLD_SIZE - 1 || t.z === WORLD_SIZE - 1;
    if (passable(t) && (onEdge || !unlocked.has(t.parcelId))) {
      reached[i] = 1;
      queue[tail++] = i;
    }
  }

  while (head < tail) {
    const i = queue[head++];
    const x = i % WORLD_SIZE;
    const z = (i - x) / WORLD_SIZE;
    for (const [dx, dz] of DIRS4) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= WORLD_SIZE || nz >= WORLD_SIZE) continue;
      const ni = tileIndex(nx, nz);
      if (reached[ni]) continue;
      const n = tiles[ni];
      if (!n || !passable(n)) continue;
      reached[ni] = 1;
      queue[tail++] = ni;
    }
  }

  // Label enclosed pens.
  let nextId = 1;
  let totalPenTiles = 0;
  for (let i = 0; i < N; i++) {
    const t = tiles[i];
    if (!t || reached[i] || t.enclosureId !== null) continue;
    if (!unlocked.has(t.parcelId) || isAnimalBarrier(t)) continue;
    const id = nextId++;
    head = 0;
    tail = 0;
    queue[tail++] = i;
    t.enclosureId = id;
    while (head < tail) {
      const ci = queue[head++];
      totalPenTiles++;
      const x = ci % WORLD_SIZE;
      const z = (ci - x) / WORLD_SIZE;
      for (const [dx, dz] of DIRS4) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= WORLD_SIZE || nz >= WORLD_SIZE) continue;
        const ni = tileIndex(nx, nz);
        const n = tiles[ni];
        if (!n || reached[ni] || n.enclosureId !== null) continue;
        if (!unlocked.has(n.parcelId) || isAnimalBarrier(n)) continue;
        n.enclosureId = id;
        queue[tail++] = ni;
      }
    }
  }

  // Open gaps & damaged fences.
  const openGaps: Array<{ x: number; z: number }> = [];
  const damagedFences: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < N; i++) {
    const t = tiles[i];
    if (!t || !unlocked.has(t.parcelId)) continue;
    const s = t.structure;
    if (s?.type === "fence" && s.damaged) damagedFences.push({ x: t.x, z: t.z });
    if (t.enclosureId !== null || isAnimalBarrier(t)) continue;

    if ((s?.type === "gate" && s.isOpen) || (s?.type === "fence" && s.damaged)) {
      openGaps.push({ x: t.x, z: t.z });
      continue;
    }
    const nE = getTile(state, t.x + 1, t.z);
    const nW = getTile(state, t.x - 1, t.z);
    const nS = getTile(state, t.x, t.z + 1);
    const nN = getTile(state, t.x, t.z - 1);
    const e = isWallLike(nE);
    const w = isWallLike(nW);
    const so = isWallLike(nS);
    const no = isWallLike(nN);
    const count = Number(e) + Number(w) + Number(so) + Number(no);
    // A walkway between two buildings (e.g. the breezeway between the 2×2
    // Warehouse and Barn) is not a fence gap: at least one fence/gate must border it.
    const fenced = [nE, nW, nS, nN].some((n) => n?.structure?.type === "fence" || n?.structure?.type === "gate");
    // A missing segment inside a fence line (walls on opposite sides) or a
    // notch surrounded on three sides is an escape gap animals will notice.
    if (fenced && ((e && w) || (so && no) || count >= 3)) openGaps.push({ x: t.x, z: t.z });
  }

  for (const a of state.animals) resolveAnimalEnclosure(state, a);

  const summary: EnclosureSummary = {
    closedPenCount: nextId - 1,
    totalPenTiles,
    openGaps,
    escapedAnimalIds: state.animals.filter((a) => a.escaped).map((a) => a.id),
    damagedFences,
  };
  state.enclosure = summary;
  return summary;
}
