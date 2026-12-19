import { findFootprintApproachPath, findPath, findPondShorePath, isTileWalkableForPlayer, pondShoreTiles } from "@/controls/pathfinding";
import {
  farmerWorkSpeedMultiplier,
  isClearableWeedTile,
  isDitchFedTile,
  relocateParkedTractor,
  structureBlocksDitch,
  isClearableNature,
  hasMysteryPlant,
} from "@/sim/engine";
import { isThrillEvent } from "@/sim/events";
import {
  arriveBreak,
  beginBreak,
  BREAK_TASK_PREFIX,
  cancelBreak,
  clearTractorIdle,
  crewNeed,
  crewSpeedMultiplier,
  harvestBias,
  holdTractorSeat,
  isBreakTask,
  isOnBreak,
  noteChoreDone,
  prioritiseHarvest,
  reservedQty,
  specialistFocus,
  zoneBias,
} from "@/sim/livingCrew";
import type { CrewBreakKind, ZoneDuty } from "@/sim/livingTypes";
import {
  ARTISAN_RECIPES,
  BUILDING_IDS,
  ANIMAL_CATALOG,
  CROP_CATALOG,
  CROP_IDS,
  DIG_POND_COST,
  DITCH_COST,
  FILL_POND_COST,
  FENCE_COST,
  FENCE_REPAIR_COST,
  FISH_CATALOG,
  GATE_COST,
  getStructureFootprint,
  HARVEST_ITEMS,
  HEDGEROW_COST,
  HEARTH_MEALS,
  MACHINERY_CATALOG,
  SPRAY_COST,
} from "@/lib/catalog";
import {
  getTile,
  inBounds,
  resolveStructureAnchor,
  WORLD_SIZE,
  type AnimalInstance,
  type BuildingId,
  type CropId,
  type FarmerAgent,
  type FarmerCarry,
  type FarmerSkillKey,
  type FarmerWorkKind,
  type FarmPlan,
  type FarmState,
  type FarmTile,
  type FishSpecies,
  type HarvestItemId,
  type MachineryId,
  type QueuedTask,
  type TractorImplementId,
} from "@/lib/types";

const WALK_SPEED = 3.4;
const TRACTOR_SPEED = 6.2;
const WORK_REACH = 1.45;
const ANIMAL_WORK_REACH = WORK_REACH + 0.65;
const WORK_DURATION_MIN = 0.45;
const WORK_DURATION_MAX = 4.2;
const TRACTOR_FIELD_SPEEDUP = 0.55;
/** Matching hitched implement shortens that chore by 30%. */
const IMPLEMENT_CHORE_SPEEDUP = 0.7;
/** Tomorrow's rain lets crew skip watering while moisture is still acceptable. */
const RAIN_AHEAD_MOISTURE = 0.34;
const LANE_WEAR_PER_SECOND = 0.035;
/** After parking, wait before auto-boarding again (stops board/dismount thrashing). */
const TRACTOR_REBOARD_COOLDOWN_MS = 14_000;
/** Need this many tractor-worthy open-field jobs before anyone auto-boards. */
const TRACTOR_BOARD_MIN_JOBS = 3;

const tractorParkedAt = new Map<string, number>();
const CHORE_FOLLOW_THROUGH = 0.22;
const GATE_PASS_REACH = 1.25;
const GATE_PASS_HOLD_MS = 900;
const MOVE_REACH = 0.38;
const WAYPOINT_SNAP = 0.08;
const MAX_STEP = 0.35;
const THIRSTY_MOISTURE = 0.52;
const PET_COOLDOWN_MS = 90_000;
const TEND_GAP_MS = 180_000;
/** Farmers pump a Cedar Water Tower when its cistern drops below this. */
const WATER_TOWER_TEND_CHARGE = 0.72;
const FISHING_BOOTH_GAP_MS = 120_000;
const FISHING_BOOTH_WATER_RADIUS = 5;
const GUARDIAN_TYPES: ReadonlySet<string> = new Set(["scarecrow", "ladybug_box", "owl_perch"]);
const WORK_REST_MIN = 0.4;
const WORK_REST_SPAN = 0.45;
const STROLL_REST_MIN = 2.4;
const STROLL_REST_MAX = 4.5;
const PATH_ATTEMPTS = 12;
const CHORE_COOLDOWN_MS = 15_000;
const POND_BANK_REACH = 0.45;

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

interface CrewChoice {
  task: QueuedTask;
  status: string;
  path: Array<{ x: number; z: number }>;
  plan?: FarmPlan;
}

interface StrollSpot {
  tx: number;
  tz: number;
  key: string;
  tag: StrollTag;
}

export interface FarmerCrewOptions {
  preferredCropId: CropId;
  /** Fry species used when a stock-fish blueprint omits one. */
  preferredFishSpecies?: FishSpecies;
  isVisiting: boolean;
  nowMs: number;
  dtSeconds: number;
  /** Return `false` when the chore failed so this farmer waits before retrying it. */
  onExecuteTask: (farmer: FarmerAgent, task: QueuedTask) => boolean | void;
  /** Latch sound when a farmer swings a closed gate open long enough to step through. */
  onGatePass?: (x: number, z: number) => void;
}

let taskSeq = 0;
const lastStrollKey = new Map<string, string>();
/** Per-farmer (state:farmer) time of the next "is there urgent work?" peek while strolling or resting. */
const urgentRecheckAt = new Map<string, number>();
/** How often a strolling / resting farmer peeks for thrill fallout, weeds or pond restocks. */
const URGENT_RECHECK_MS = 1500;
/** Rest beats at least this long (stroll pauses) may be cut short by urgent work; shorter ones are chore follow-through. */
const URGENT_REST_CUT_MIN = 1.7;
/** Per-farmer chore target → timestamp when the 15s retry lock expires. */
const choreCooldownUntil = new Map<string, number>();

type WorkshopBuilding = "preserves_kitchen" | "creamery" | "smokehouse";

interface WorkshopHaul {
  tx: number;
  tz: number;
  targetType: BuildingId;
  itemId: HarvestItemId;
}

/** Remembers which workshop a farmer is fetching ingredients for. */
const workshopHaulByFarmer = new Map<string, WorkshopHaul>();

function asWorkshop(type: string | undefined): WorkshopBuilding | null {
  if (type === "preserves_kitchen" || type === "creamery" || type === "smokehouse") return type;
  return null;
}

const FIELD_TASK_KINDS: ReadonlySet<string> = new Set(["till", "plant", "water", "harvest"]);

function cooldownKey(farmerId: string, kind: string, tx: number, tz: number, animalId?: string): string {
  if (animalId) return `${farmerId}|${kind}|animal:${animalId}`;
  return `${farmerId}|${kind}|${tx},${tz}`;
}

function coolingDown(
  farmerId: string,
  kind: string,
  tx: number,
  tz: number,
  nowMs: number,
  animalId?: string
): boolean {
  const until = choreCooldownUntil.get(cooldownKey(farmerId, kind, tx, tz, animalId));
  return until != null && until > nowMs;
}

function rememberCooldown(farmerId: string, task: QueuedTask, nowMs: number): void {
  choreCooldownUntil.set(
    cooldownKey(farmerId, task.kind, task.tx, task.tz, task.animalId),
    nowMs + CHORE_COOLDOWN_MS
  );
  if (choreCooldownUntil.size <= 240) return;
  for (const [key, until] of choreCooldownUntil) {
    if (until <= nowMs) choreCooldownUntil.delete(key);
  }
}

function isFieldTaskKind(kind: string): boolean {
  return FIELD_TASK_KINDS.has(kind);
}

function dismountTractor(state: FarmState, farmer: FarmerAgent, nowMs = Date.now()): void {
  farmer.hitchedImplement = null;
  if (!farmer.ridingTractor) return;
  farmer.ridingTractor = false;
  if (state.farmers[0]?.id === farmer.id) state.player.ridingTractor = false;
  // Keep the pad under the farmer — otherwise the mesh pops back to the shop site.
  relocateParkedTractor(state, farmer.x, farmer.z);
  tractorParkedAt.set(farmer.id, nowMs);
}

function recentlyParkedTractor(farmerId: string, nowMs: number): boolean {
  const at = tractorParkedAt.get(farmerId);
  return typeof at === "number" && nowMs - at < TRACTOR_REBOARD_COOLDOWN_MS;
}

function ownsImplement(state: FarmState, id: TractorImplementId): boolean {
  return state.inventory.implements?.[id] === true;
}

function implementForKind(kind: string): TractorImplementId | null {
  if (kind === "till") return "plow";
  if (kind === "plant") return "seed_drill";
  if (kind === "harvest") return "reaper";
  if (kind === "spray") return "duster";
  return null;
}

function forecastRainAhead(state: FarmState): boolean {
  const tomorrow = state.clock.weatherForecast?.[1];
  return tomorrow?.weather === "rain" || tomorrow?.weather === "storm";
}

/** Skip a watering pass when rain is due and the bed is still damp enough. */
function cropWorthWatering(state: FarmState, tile: FarmTile): boolean {
  if (weatherSkipsWater(state)) return false;
  const crop = tile.crop;
  if (!crop || crop.growth >= 1) return false;
  if (forecastRainAhead(state) && tile.moisture >= RAIN_AHEAD_MOISTURE) return false;
  return tile.moisture < THIRSTY_MOISTURE;
}

/** Owned Botanical Duster lets the tractor dust open, unfenced beds without a dismount. */
function canSprayFromTractor(state: FarmState, task: QueuedTask): boolean {
  if (task.kind !== "spray" || !ownsImplement(state, "duster")) return false;
  const tile = getTile(state, task.tx, task.tz);
  if (!tile || tile.enclosureId !== null) return false;
  if (tile.structure?.type === "gate") return false;
  return true;
}

function tractorStaysForTask(state: FarmState, task: QueuedTask): boolean {
  return isOpenFieldTask(state, task) || canSprayFromTractor(state, task);
}

function syncHitch(state: FarmState, farmer: FarmerAgent): void {
  if (!farmer.ridingTractor) {
    farmer.hitchedImplement = null;
    return;
  }
  const task = farmer.activeTask;
  const wanted = task ? implementForKind(task.kind) : null;
  if (!wanted || !ownsImplement(state, wanted)) {
    farmer.hitchedImplement = null;
    return;
  }
  if (wanted === "duster" && task && !canSprayFromTractor(state, task)) {
    farmer.hitchedImplement = null;
    return;
  }
  farmer.hitchedImplement = wanted;
}

/** Gentle lane wear on dry grass and dirt paths. Wet weather and crops leave no track. */
function stampFootTraffic(state: FarmState, farmer: FarmerAgent, dt: number): void {
  if (dt <= 0) return;
  const tile = getTile(state, Math.floor(farmer.x), Math.floor(farmer.z));
  if (!tile || tile.crop) return;
  if (tile.ground !== "grass" && tile.ground !== "path") return;
  if (state.clock.weather === "rain" || state.clock.weather === "storm") return;
  if (tile.moisture >= 0.55) return;
  tile.footTraffic = Math.min(1, (tile.footTraffic ?? 0) + dt * LANE_WEAR_PER_SECOND);
}

function standingWhereTractorCannot(state: FarmState, farmer: FarmerAgent, task?: QueuedTask): boolean {
  const tile = getTile(state, Math.floor(farmer.x), Math.floor(farmer.z));
  if (!tile) return false;
  if (tile.enclosureId !== null || tile.structure?.type === "gate") return true;
  if (tile.crop === null) return false;
  // Harvest stays mounted on the bed, including a path across younger crops.
  if (task?.kind === "harvest") return false;
  return (tile.crop.growth ?? 0) < 1;
}

/** Open-field till / plant / water / harvest. Pens, gates, animals, ponds, and booths are on foot. */
function isOpenFieldTask(state: FarmState, task: QueuedTask): boolean {
  if (!isFieldTaskKind(task.kind)) return false;
  const tile = getTile(state, task.tx, task.tz);
  if (!tile || tile.enclosureId !== null) return false;
  if (tile.structure?.type === "gate") return false;
  return true;
}

function pathFitsTractor(state: FarmState, path: Array<{ x: number; z: number }>, allowPlanted = false): boolean {
  for (const point of path) {
    if (!isTileWalkableForPlayer(state, point.x, point.z, true, allowPlanted)) return false;
  }
  return true;
}

/**
 * Park the Vintage Tractor before a gate, a pen, an unripe crop, or any route it cannot drive.
 * Ripe beds stay mounted, and a harvest may cross younger crops. Anything else is on foot.
 */
function parkBeforeFence(
  state: FarmState,
  farmer: FarmerAgent,
  task: QueuedTask,
  path: Array<{ x: number; z: number }>,
  nowMs = Date.now()
): void {
  if (!farmer.ridingTractor) return;
  const harvestRide = task.kind === "harvest";
  if (
    standingWhereTractorCannot(state, farmer, task) ||
    !tractorStaysForTask(state, task) ||
    !pathFitsTractor(state, path, harvestRide)
  ) {
    dismountTractor(state, farmer, nowMs);
  }
}

/** Farmer is standing on, or within 0.45 tiles of, a walkable bank of this pond. */
function besidePond(state: FarmState, x: number, z: number, waterX: number, waterZ: number): boolean {
  const shores = pondShoreTiles(state, waterX, waterZ);
  for (const shore of shores) {
    const dx = x < shore.x ? shore.x - x : x > shore.x + 1 ? x - (shore.x + 1) : 0;
    const dz = z < shore.z ? shore.z - z : z > shore.z + 1 ? z - (shore.z + 1) : 0;
    if (Math.hypot(dx, dz) <= POND_BANK_REACH) return true;
  }
  return false;
}

function targetsWater(state: FarmState, task: QueuedTask): boolean {
  if (task.kind === "stock_fish" || task.kind === "harvest_fish" || task.kind === "feed_fish") return true;
  if (task.kind === "harvest") return getTile(state, task.tx, task.tz)?.ground === "water";
  return false;
}

interface DouseSource {
  kind: "pond" | "ditch" | "tower";
  x: number;
  z: number;
}

/** Water the bucket brigade is drawing from, keyed by chore id. Not a tile claim. */
const douseSourceByTask = new Map<string, DouseSource>();
const douseBucketReady = new Set<string>();

function forgetDouse(farmerId: string, taskId: string): void {
  douseSourceByTask.delete(taskId);
  douseBucketReady.delete(`${farmerId}:${taskId}`);
}

function hasDouseBucket(farmerId: string, taskId: string): boolean {
  return douseBucketReady.has(`${farmerId}:${taskId}`);
}

function waterSourceLive(state: FarmState, source: DouseSource): boolean {
  const tile = getTile(state, source.x, source.z);
  if (!tile || !state.unlockedParcels.includes(tile.parcelId)) return false;
  if (source.kind === "pond") return tile.ground === "water";
  if (source.kind === "ditch") return tile.hasDitch === true && tile.ditchWet === true && tile.ditchClogged !== true;
  const anchor = resolveStructureAnchor(state, source.x, source.z);
  return anchor?.structure?.type === "water_tower" && anchor.structure.isPart !== true;
}

function besideDouseWater(state: FarmState, farmer: FarmerAgent, task: QueuedTask): boolean {
  const source = douseSourceByTask.get(task.id);
  if (!source || !waterSourceLive(state, source)) return false;
  if (source.kind === "pond") return besidePond(state, farmer.x, farmer.z, source.x, source.z);
  if (source.kind === "tower") {
    const anchor = resolveStructureAnchor(state, source.x, source.z);
    if (!anchor?.structure) return false;
    const fp = getStructureFootprint(anchor.structure.type, anchor.structure);
    return footprintEdgeDistance(farmer.x, farmer.z, anchor.x, anchor.z, fp.w, fp.h) <= WORK_REACH;
  }
  return Math.hypot(farmer.x - (source.x + 0.5), farmer.z - (source.z + 0.5)) <= WORK_REACH;
}

function routeToDouseWater(
  state: FarmState,
  farmer: FarmerAgent,
  task: QueuedTask
): Array<{ x: number; z: number }> | null {
  const source = douseSourceByTask.get(task.id);
  if (!source || !waterSourceLive(state, source)) return null;
  if (source.kind === "pond") {
    if (besidePond(state, farmer.x, farmer.z, source.x, source.z)) return [];
    const riding = farmer.ridingTractor;
    let path = findPondShorePath(state, farmer.x, farmer.z, source.x, source.z, riding);
    if (path.length === 0 && riding) {
      path = findPondShorePath(state, farmer.x, farmer.z, source.x, source.z, false);
      if (path.length > 0) dismountTractor(state, farmer);
    }
    if (path.length > 0) return path;
    return besidePond(state, farmer.x, farmer.z, source.x, source.z) ? [] : null;
  }
  if (source.kind === "tower") {
    const anchor = resolveStructureAnchor(state, source.x, source.z);
    if (!anchor) return null;
    return approachStructure(state, farmer, anchor);
  }
  return approachPath(state, farmer, source.x + 0.5, source.z + 0.5, true);
}

/** "ready" once the bucket is full, "walking" toward water, "stuck" if no source can be reached. */
function ensureDouseBucket(
  state: FarmState,
  farmer: FarmerAgent,
  task: QueuedTask
): "ready" | "walking" | "stuck" {
  if (task.kind !== "douse_fire") return "ready";
  if (hasDouseBucket(farmer.id, task.id)) return "ready";
  if (besideDouseWater(state, farmer, task)) {
    douseBucketReady.add(`${farmer.id}:${task.id}`);
    farmer.path = [];
    farmer.status = "Dousing brushfire";
    abandonChoreMotion(farmer);
    return "ready";
  }
  if (farmer.path.length === 0) {
    const path = routeToDouseWater(state, farmer, task);
    if (path === null) return "stuck";
    if (path.length === 0) {
      douseBucketReady.add(`${farmer.id}:${task.id}`);
      farmer.status = "Dousing brushfire";
      return "ready";
    }
    farmer.path = path;
  }
  farmer.status = "Drawing water for the brushfire";
  return "walking";
}

function markPondBody(state: FarmState, seen: Uint8Array, x: number, z: number): void {
  const stack: Array<{ x: number; z: number }> = [{ x, z }];
  while (stack.length > 0) {
    const cell = stack.pop();
    if (!cell) break;
    const key = cell.z * WORLD_SIZE + cell.x;
    if (seen[key]) continue;
    const tile = getTile(state, cell.x, cell.z);
    if (!tile || tile.ground !== "water" || !state.unlockedParcels.includes(tile.parcelId)) continue;
    seen[key] = 1;
    stack.push({ x: cell.x + 1, z: cell.z }, { x: cell.x - 1, z: cell.z }, { x: cell.x, z: cell.z + 1 }, { x: cell.x, z: cell.z - 1 });
  }
}

function douseWaterCandidates(state: FarmState): DouseSource[] {
  const sources: DouseSource[] = [];
  const seenPond = new Uint8Array(WORLD_SIZE * WORLD_SIZE);
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (tile.ground === "water") {
      const key = tile.z * WORLD_SIZE + tile.x;
      if (seenPond[key]) continue;
      markPondBody(state, seenPond, tile.x, tile.z);
      sources.push({ kind: "pond", x: tile.x, z: tile.z });
      continue;
    }
    if (tile.hasDitch === true && tile.ditchWet === true && tile.ditchClogged !== true) {
      sources.push({ kind: "ditch", x: tile.x, z: tile.z });
    }
    if (tile.structure?.type === "water_tower" && tile.structure.isPart !== true) {
      sources.push({ kind: "tower", x: tile.x, z: tile.z });
    }
  }
  return sources;
}

function waterApproachDistance(state: FarmState, farmer: FarmerAgent, source: DouseSource): number {
  if (source.kind === "pond") {
    const shores = pondShoreTiles(state, source.x, source.z, false);
    let best = Math.hypot(farmer.x - (source.x + 0.5), farmer.z - (source.z + 0.5));
    for (const shore of shores) {
      const dist = Math.hypot(farmer.x - (shore.x + 0.5), farmer.z - (shore.z + 0.5));
      if (dist < best) best = dist;
    }
    return best;
  }
  if (source.kind === "tower") {
    const anchor = resolveStructureAnchor(state, source.x, source.z) ?? getTile(state, source.x, source.z);
    if (!anchor?.structure) return Number.POSITIVE_INFINITY;
    const fp = getStructureFootprint(anchor.structure.type, anchor.structure);
    return footprintEdgeDistance(farmer.x, farmer.z, anchor.x, anchor.z, fp.w, fp.h);
  }
  return Math.hypot(farmer.x - (source.x + 0.5), farmer.z - (source.z + 0.5));
}

/** Path preview that does not dismount a tractor while several sources are ranked. */
function previewDouseWaterPath(
  state: FarmState,
  farmer: FarmerAgent,
  source: DouseSource
): Array<{ x: number; z: number }> | null {
  const riding = farmer.ridingTractor;
  if (source.kind === "pond") {
    if (besidePond(state, farmer.x, farmer.z, source.x, source.z)) return [];
    const path = findPondShorePath(state, farmer.x, farmer.z, source.x, source.z, riding);
    if (path.length > 0) return path;
    if (!riding) return null;
    const onFoot = findPondShorePath(state, farmer.x, farmer.z, source.x, source.z, false);
    return onFoot.length > 0 ? onFoot : null;
  }
  if (source.kind === "tower") {
    const anchor = resolveStructureAnchor(state, source.x, source.z);
    if (!anchor?.structure) return null;
    const fp = getStructureFootprint(anchor.structure.type, anchor.structure);
    if (footprintEdgeDistance(farmer.x, farmer.z, anchor.x, anchor.z, fp.w, fp.h) <= WORK_REACH) return [];
    const path = findFootprintApproachPath(state, farmer.x, farmer.z, anchor.x, anchor.z, fp.w, fp.h, riding);
    if (path.length > 0) return path;
    if (!riding) return null;
    const onFoot = findFootprintApproachPath(state, farmer.x, farmer.z, anchor.x, anchor.z, fp.w, fp.h, false);
    return onFoot.length > 0 ? onFoot : null;
  }
  return approachPath(state, farmer, source.x + 0.5, source.z + 0.5, true);
}

function nearestDouseWater(
  state: FarmState,
  farmer: FarmerAgent,
  ember: FarmTile
): { source: DouseSource; path: Array<{ x: number; z: number }> } | null {
  const ranked = douseWaterCandidates(state)
    .map((source) => {
      const fromFarmer = waterApproachDistance(state, farmer, source);
      const fromEmber = Math.hypot(ember.x - source.x, ember.z - source.z);
      return { source, score: fromFarmer + fromEmber * 0.15 };
    })
    .sort((a, b) => a.score - b.score);
  const limit = Math.min(ranked.length, PATH_ATTEMPTS);
  for (let i = 0; i < limit; i += 1) {
    const spot = ranked[i];
    if (!spot) continue;
    const path = previewDouseWaterPath(state, farmer, spot.source);
    if (path) return { source: spot.source, path };
  }
  return null;
}

/** Active hearth-meal work bonus, or 0 when the buffet has cooled. */
function hearthWorkBonus(state: FarmState, nowMs: number): number {
  const buff = state.hearthKitchen?.activeBuff;
  if (!buff || buff.expiresAt <= nowMs) return 0;
  const bonus = HEARTH_MEALS[buff.mealId]?.workSpeedBonus ?? 0;
  return bonus > 0 ? bonus : 0;
}

/** Subtle pace lift from a nearby horse, or a happy horse resting in a closed pen. */
function horseMoraleBoost(state: FarmState, farmer: FarmerAgent): number {
  for (const animal of state.animals) {
    if (animal.species !== "horse" || animal.isBaby) continue;
    const dist = Math.hypot(animal.x - farmer.x, animal.z - farmer.z);
    const pennedHappy = animal.enclosed && !animal.escaped && animal.happiness >= 68 && dist <= 8;
    const nearbyHappy = dist <= 6 && animal.happiness >= 55;
    if (pennedHappy || nearbyHappy) return 0.06;
  }
  return 0;
}

function speedOf(state: FarmState, farmer: FarmerAgent, nowMs: number): number {
  if (farmer.ridingTractor) return TRACTOR_SPEED;
  const horse = farmer.activeTask ? horseMoraleBoost(state, farmer) : 0;
  return WALK_SPEED * (1 + hearthWorkBonus(state, nowMs) * 0.6 + horse);
}

function faceFromDelta(farmer: FarmerAgent, dx: number, dz: number): void {
  const screenHorizontal = dx - dz;
  if (screenHorizontal > 0.02) farmer.facing = 1;
  else if (screenHorizontal < -0.02) farmer.facing = -1;
}

function harvestRide(farmer: FarmerAgent): boolean {
  return farmer.ridingTractor && farmer.activeTask?.kind === "harvest";
}

function slideTo(state: FarmState, farmer: FarmerAgent, nx: number, nz: number): void {
  const riding = farmer.ridingTractor;
  const allowPlanted = harvestRide(farmer);
  if (isTileWalkableForPlayer(state, nx, farmer.z, riding, allowPlanted)) farmer.x = nx;
  if (isTileWalkableForPlayer(state, farmer.x, nz, riding, allowPlanted)) farmer.z = nz;
}

function followPath(state: FarmState, farmer: FarmerAgent, dt: number, nowMs: number): boolean {
  const speed = speedOf(state, farmer, nowMs);
  let budget = speed * Math.min(dt, 0.25);
  let moved = false;
  let hops = 0;

  while (budget > 0.0001 && farmer.path.length > 0 && hops < 10) {
    hops += 1;
    const waypoint = farmer.path[0];
    if (!waypoint) break;
    const dx = waypoint.x - farmer.x;
    const dz = waypoint.z - farmer.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= WAYPOINT_SNAP) {
      if (isTileWalkableForPlayer(state, waypoint.x, waypoint.z, farmer.ridingTractor, harvestRide(farmer))) {
        farmer.x = waypoint.x;
        farmer.z = waypoint.z;
        moved = true;
      }
      farmer.path.shift();
      continue;
    }

    const step = Math.min(budget, dist, MAX_STEP);
    const beforeX = farmer.x;
    const beforeZ = farmer.z;
    slideTo(state, farmer, farmer.x + (dx / dist) * step, farmer.z + (dz / dist) * step);
    const travel = Math.hypot(farmer.x - beforeX, farmer.z - beforeZ);
    if (travel < 1e-5) {
      if (dist < 0.45) {
        farmer.path.shift();
        continue;
      }
      break;
    }
    moved = true;
    faceFromDelta(farmer, dx, dz);
    budget -= travel;
  }

  return moved;
}

function taskTarget(state: FarmState, task: QueuedTask): { x: number; z: number } | null {
  if (task.kind === "deliver_merchant_trade") {
    const cart = state.merchantCart;
    if (!cart || !Number.isFinite(cart.x) || !Number.isFinite(cart.z)) return null;
    return { x: cart.x, z: cart.z };
  }
  if (task.animalId) {
    const animal = state.animals.find((candidate) => candidate.id === task.animalId);
    if (!animal || !Number.isFinite(animal.x) || !Number.isFinite(animal.z)) return null;
    return { x: animal.x, z: animal.z };
  }
  if (!Number.isFinite(task.tx) || !Number.isFinite(task.tz)) return null;
  return { x: task.tx + 0.5, z: task.tz + 0.5 };
}

function tileKey(tx: number, tz: number): string {
  return `tile:${tx},${tz}`;
}

function planKey(planId: string): string {
  return `plan:${planId}`;
}

function animalKey(animalId: string): string {
  return `animal:${animalId}`;
}

function rememberTask(claimed: Set<string>, task: QueuedTask): void {
  if (task.planId) claimed.add(planKey(task.planId));
  claimed.add(tileKey(task.tx, task.tz));
  if (task.animalId) claimed.add(animalKey(task.animalId));
  if (typeof task.sourceX === "number" && typeof task.sourceZ === "number") {
    claimed.add(tileKey(task.sourceX, task.sourceZ));
  }
}

function dropTask(state: FarmState, farmer: FarmerAgent, claimed: Set<string>): void {
  const task = farmer.activeTask;
  farmer.activeTask = null;
  farmer.path = [];
  farmer.moving = false;
  abandonChoreMotion(farmer);
  if (!task) return;
  if (task.planId) {
    const plan = state.plans.find((candidate) => candidate.id === task.planId);
    if (plan && plan.claimedByFarmerId === farmer.id) plan.claimedByFarmerId = null;
    claimed.delete(planKey(task.planId));
  }
  claimed.delete(tileKey(task.tx, task.tz));
  if (task.animalId) claimed.delete(animalKey(task.animalId));
  if (typeof task.sourceX === "number" && typeof task.sourceZ === "number") {
    claimed.delete(tileKey(task.sourceX, task.sourceZ));
  }
  if (task.kind === "douse_fire") forgetDouse(farmer.id, task.id);
}

function releaseStalePlanClaims(state: FarmState): void {
  const farmers = state.farmers;
  for (const plan of state.plans) {
    const ownerId = plan.claimedByFarmerId;
    if (!ownerId) continue;
    const owner = farmers.find((farmer) => farmer.id === ownerId);
    if (!owner || owner.activeTask?.planId !== plan.id) plan.claimedByFarmerId = null;
  }
}

function buildClaimedKeys(state: FarmState): Set<string> {
  const claimed = new Set<string>();
  for (const farmer of state.farmers) {
    const task = farmer.activeTask;
    if (!task) continue;
    rememberTask(claimed, task);
  }
  for (const plan of state.plans) {
    if (plan.claimedByFarmerId) claimed.add(planKey(plan.id));
  }
  return claimed;
}

function makeTask(nowMs: number, fields: Omit<QueuedTask, "id">): QueuedTask {
  taskSeq += 1;
  const task: QueuedTask = {
    id: `crew-${Math.floor(nowMs).toString(36)}-${taskSeq.toString(36)}`,
    kind: fields.kind,
    tx: fields.tx,
    tz: fields.tz,
  };
  if (fields.cropId) task.cropId = fields.cropId;
  if (fields.fishSpecies) task.fishSpecies = fields.fishSpecies;
  if (fields.machineryId) task.machineryId = fields.machineryId;
  if (fields.animalId) task.animalId = fields.animalId;
  if (fields.planId) task.planId = fields.planId;
  if (fields.itemId) task.itemId = fields.itemId;
  if (typeof fields.sourceX === "number") task.sourceX = fields.sourceX;
  if (typeof fields.sourceZ === "number") task.sourceZ = fields.sourceZ;
  return task;
}

function approachPath(
  state: FarmState,
  farmer: FarmerAgent,
  x: number,
  z: number,
  allowAdjacent: boolean,
  allowPlanted = false
): Array<{ x: number; z: number }> | null {
  const gx = Math.floor(x);
  const gz = Math.floor(z);
  const tile = getTile(state, gx, gz);
  const riding = farmer.ridingTractor;
  if (allowAdjacent && tile?.ground === "water") {
    if (besidePond(state, farmer.x, farmer.z, gx, gz)) return [];
    const shorePath = findPondShorePath(state, farmer.x, farmer.z, gx, gz, riding);
    if (shorePath.length > 0) return shorePath;
    if (riding) {
      const onFoot = findPondShorePath(state, farmer.x, farmer.z, gx, gz, false);
      if (onFoot.length > 0) return onFoot;
    }
    return null;
  }
  const reach = allowAdjacent ? WORK_REACH : MOVE_REACH;
  if (Math.hypot(farmer.x - x, farmer.z - z) <= reach) return [];
  const path = findPath(state, farmer.x, farmer.z, x, z, allowAdjacent, riding, allowPlanted && riding);
  if (path.length > 0) return path;
  if (!riding) return null;
  const onFoot = findPath(state, farmer.x, farmer.z, x, z, allowAdjacent, false);
  return onFoot.length > 0 ? onFoot : null;
}

function footprintEdgeDistance(x: number, z: number, ax: number, az: number, w: number, h: number): number {
  const dx = x < ax ? ax - x : x > ax + w ? x - (ax + w) : 0;
  const dz = z < az ? az - z : z > az + h ? z - (az + h) : 0;
  return Math.hypot(dx, dz);
}

function clearChoreClock(farmer: FarmerAgent): void {
  farmer.workElapsed = undefined;
  farmer.workDuration = undefined;
  farmer.workProgress = undefined;
}

function abandonChoreMotion(farmer: FarmerAgent): void {
  clearChoreClock(farmer);
  farmer.workKind = undefined;
  farmer.working = false;
  farmer.workAnimTimer = 0;
}

function workKindForTask(task: QueuedTask): FarmerWorkKind {
  switch (task.kind) {
    case "till":
      return "till";
    case "water":
    case "douse_fire":
      return "water";
    case "plant":
      return "plant";
    case "harvest":
      return "harvest";
    case "stock_fish":
    case "harvest_fish":
      return "fish";
    case "fence":
    case "gate":
    case "ditch":
    case "hedgerow":
    case "clear_ditch":
    case "trim_hedgerow":
    case "clear_weeds":
    case "place_machinery":
    case "demolish":
      return "build";
    case "spray":
      return "spray";
    case "feed_animal":
    case "feed_fish":
    case "fill_trough":
    case "pet_animal":
      return "feed";
    case "herd":
      return "bell";
    case "operate_machine":
      return task.machineryId === "fishing_booth" ? "fish" : "operate";
    case "deposit_warehouse":
    case "pickup_feed":
    case "pickup_wheat_for_mill":
    case "pickup_workshop_input":
    case "deliver_workshop_input":
    case "collect_workshop_output":
    case "collect_honey":
    case "pickup_merchant_trade":
    case "deliver_merchant_trade":
      return "operate";
    case "apply_compost":
      return "plant";
    case "rest_bench":
      return "feed";
    default:
      return "till";
  }
}

function isTreeCrop(cropId: CropId | undefined): boolean {
  return !!cropId && cropId.endsWith("_tree");
}

function skillForTask(state: FarmState, task: QueuedTask): FarmerSkillKey {
  switch (task.kind) {
    case "feed_animal":
    case "herd":
    case "pet_animal":
    case "fill_trough":
      return "herd";
    case "stock_fish":
    case "harvest_fish":
    case "feed_fish":
      return "pond";
    case "operate_machine":
      return task.machineryId === "fishing_booth" ? "pond" : "artisan";
    case "pickup_workshop_input":
    case "deliver_workshop_input":
    case "collect_workshop_output":
    case "collect_honey":
    case "pickup_wheat_for_mill":
      return "artisan";
    case "apply_compost":
      return "crops";
    case "harvest":
      return getTile(state, task.tx, task.tz)?.ground === "water" ? "pond" : "crops";
    default:
      return "crops";
  }
}

function baseChoreSeconds(state: FarmState, task: QueuedTask): number {
  switch (task.kind) {
    case "deposit_warehouse":
    case "pickup_feed":
    case "pickup_wheat_for_mill":
    case "pickup_workshop_input":
    case "deliver_workshop_input":
    case "collect_workshop_output":
    case "pickup_merchant_trade":
    case "deliver_merchant_trade":
      return 0.75;
    case "gate":
      return getTile(state, task.tx, task.tz)?.structure?.type === "gate" ? 0.65 : 2.5;
    case "pet_animal":
      return 0.85;
    case "water":
      return 0.95;
    case "douse_fire":
      return 1.15;
    case "herd":
      return 1;
    case "feed_animal":
    case "feed_fish":
      return 1.05;
    case "spray":
      return 1.25;
    case "fill_trough":
      return 1.45;
    case "plant":
      return isTreeCrop(task.cropId) ? 2.15 : 1.55;
    case "harvest": {
      const tile = getTile(state, task.tx, task.tz);
      if (tile?.ground === "water" || tile?.fish) return 2.65;
      if (tile?.crop?.isGiant) return 2.4;
      if (isTreeCrop(tile?.crop?.id)) return 1.9;
      return 1.65;
    }
    case "collect_honey":
      return 1.4;
    case "apply_compost":
      return 1.6;
    case "operate_machine": {
      const id = task.machineryId ?? getTile(state, task.tx, task.tz)?.structure?.type;
      if (id === "water_tower") return 2;
      if (id === "greenhouse") return 1.8;
      return id === "windmill" || id === "fishing_booth" ? 2.15 : 1.75;
    }
    case "stock_fish":
      return 2.1;
    case "till":
      return 2.3;
    case "fence": {
      const tile = getTile(state, task.tx, task.tz);
      return tile?.structure?.type === "fence" && tile.structure.damaged ? 1.85 : 2.35;
    }
    case "ditch":
      return 1.8;
    case "hedgerow":
      return 1.9;
    case "clear_ditch":
      return 1.3;
    case "trim_hedgerow":
      return 1.4;
    case "clear_weeds":
      return 1.15;
    case "demolish":
      return 2.65;
    case "harvest_fish":
      return 2.65;
    case "place_machinery": {
      const fp = task.machineryId
        ? (MACHINERY_CATALOG[task.machineryId].footprint ?? getStructureFootprint(task.machineryId))
        : { w: 1, h: 1 };
      return fp.w > 1 || fp.h > 1 ? 3.25 : 2.2;
    }
    case "rest_bench":
      return 3.2;
    default:
      return 0.85;
  }
}

function scaledChoreDuration(state: FarmState, farmer: FarmerAgent, task: QueuedTask, nowMs: number): number {
  syncHitch(state, farmer);
  const speed = farmerWorkSpeedMultiplier(farmer, skillForTask(state, task));
  const living = crewSpeedMultiplier(state, farmer, task.kind, skillForTask(state, task));
  let duration = baseChoreSeconds(state, task) / Math.max(0.25, speed * living);
  const mealBonus = hearthWorkBonus(state, nowMs);
  if (mealBonus > 0) duration /= 1 + mealBonus;
  const horse = horseMoraleBoost(state, farmer);
  if (horse > 0) duration /= 1 + horse;
  if (farmer.ridingTractor && isOpenFieldTask(state, task)) duration *= TRACTOR_FIELD_SPEEDUP;
  if (farmer.hitchedImplement && implementForKind(task.kind) === farmer.hitchedImplement) {
    duration *= IMPLEMENT_CHORE_SPEEDUP;
  }
  if (!Number.isFinite(duration)) return WORK_DURATION_MIN;
  return Math.min(WORK_DURATION_MAX, Math.max(WORK_DURATION_MIN, duration));
}

interface FootprintTarget {
  ax: number;
  az: number;
  w: number;
  h: number;
}

function taskFootprint(state: FarmState, task: QueuedTask): FootprintTarget | null {
  if (task.kind === "place_machinery") {
    const fp = task.machineryId
      ? (MACHINERY_CATALOG[task.machineryId].footprint ?? getStructureFootprint(task.machineryId))
      : { w: 1, h: 1 };
    return { ax: task.tx, az: task.tz, w: Math.max(1, fp.w), h: Math.max(1, fp.h) };
  }
  if (task.animalId || task.kind === "move" || targetsWater(state, task)) return null;
  const tile = resolveStructureAnchor(state, task.tx, task.tz) ?? getTile(state, task.tx, task.tz);
  const structure = tile?.structure;
  if (!tile || !structure || structure.isPart) return null;
  const fp = getStructureFootprint(structure.type, structure);
  if (fp.w <= 1 && fp.h <= 1) return null;
  return { ax: tile.x, az: tile.z, w: fp.w, h: fp.h };
}

function approachFootprint(
  state: FarmState,
  farmer: FarmerAgent,
  ax: number,
  az: number,
  w: number,
  h: number
): Array<{ x: number; z: number }> | null {
  if (footprintEdgeDistance(farmer.x, farmer.z, ax, az, w, h) <= WORK_REACH) return [];
  const riding = farmer.ridingTractor;
  const path = findFootprintApproachPath(state, farmer.x, farmer.z, ax, az, w, h, riding);
  if (path.length > 0) return path;
  if (!riding) return null;
  const onFoot = findFootprintApproachPath(state, farmer.x, farmer.z, ax, az, w, h, false);
  if (onFoot.length === 0) return null;
  dismountTractor(state, farmer);
  return onFoot;
}

function approachStructure(
  state: FarmState,
  farmer: FarmerAgent,
  tile: FarmTile
): Array<{ x: number; z: number }> | null {
  const anchor = resolveStructureAnchor(state, tile.x, tile.z) ?? tile;
  const structure = anchor.structure ?? tile.structure;
  if (!structure) return approachPath(state, farmer, tile.x + 0.5, tile.z + 0.5, true);
  const fp = getStructureFootprint(structure.type, structure);
  if (fp.w > 1 || fp.h > 1) return approachFootprint(state, farmer, anchor.x, anchor.z, fp.w, fp.h);
  return approachPath(state, farmer, anchor.x + 0.5, anchor.z + 0.5, true);
}

function routeToTask(
  state: FarmState,
  farmer: FarmerAgent,
  task: QueuedTask,
  target: { x: number; z: number }
): Array<{ x: number; z: number }> {
  const riding = farmer.ridingTractor;
  if (targetsWater(state, task)) {
    const shore = findPondShorePath(state, farmer.x, farmer.z, task.tx, task.tz, riding);
    if (shore.length > 0) return shore;
    if (!riding) return shore;
    const onFoot = findPondShorePath(state, farmer.x, farmer.z, task.tx, task.tz, false);
    if (onFoot.length === 0) return onFoot;
    dismountTractor(state, farmer);
    return onFoot;
  }
  const footprint = taskFootprint(state, task);
  if (footprint) {
    // null = unreachable (caller should fail); [] = already close enough to work.
    return approachFootprint(state, farmer, footprint.ax, footprint.az, footprint.w, footprint.h) ?? [];
  }
  const allowAdjacent = task.kind !== "move";
  const allowPlanted = riding && task.kind === "harvest";
  const path = findPath(state, farmer.x, farmer.z, target.x, target.z, allowAdjacent, riding, allowPlanted);
  if (path.length > 0) return path;
  // Already standing in work reach — empty path is success for pursue's in-reach branch.
  if (Math.hypot(farmer.x - target.x, farmer.z - target.z) <= WORK_REACH) return [];
  if (!riding) return path;
  const onFoot = findPath(state, farmer.x, farmer.z, target.x, target.z, allowAdjacent, false);
  if (onFoot.length === 0) {
    if (Math.hypot(farmer.x - target.x, farmer.z - target.z) <= WORK_REACH) return [];
    return onFoot;
  }
  dismountTractor(state, farmer);
  return onFoot;
}

function weatherSkipsWater(state: FarmState): boolean {
  const weather = state.clock.weather;
  if (weather === "rain" || weather === "storm" || weather === "flood") return true;
  return state.clock.flooding === true;
}

function isBaby(animal: AnimalInstance): boolean {
  return animal.isBaby === true;
}

function tileHasPlan(state: FarmState, x: number, z: number): boolean {
  return state.plans.some((plan) => plan.x === x && plan.z === z);
}

function carrierOf(state: FarmState, task: QueuedTask): FarmerAgent | undefined {
  return state.farmers.find((farmer) => farmer.activeTask?.id === task.id);
}

function taskStillValid(state: FarmState, task: QueuedTask): boolean {
  if (task.kind === "douse_fire") {
    const ember = getTile(state, task.tx, task.tz);
    if (!ember || !state.unlockedParcels.includes(ember.parcelId) || !ember.onFire || ember.ground === "water") {
      return false;
    }
    const source = douseSourceByTask.get(task.id);
    return !!source && waterSourceLive(state, source);
  }
  if (task.kind === "water") {
    const bed = getTile(state, task.tx, task.tz);
    if (!bed || !cropWorthWatering(state, bed)) return false;
    if (task.planId) return state.plans.some((plan) => plan.id === task.planId);
    return true;
  }
  if (task.planId) return state.plans.some((plan) => plan.id === task.planId);
  if (task.kind === "move") return true;

  const owner = carrierOf(state, task);
  const carrying = owner?.carrying ?? null;

  if (task.kind === "deposit_warehouse") {
    const kind = carrying?.kind;
    return (
      kind === "harvest" ||
      kind === "feed" ||
      kind === "wheat_to_mill" ||
      kind === "workshop_input" ||
      kind === "merchant_trade"
    );
  }
  if (task.kind === "pickup_workshop_input") {
    if (carrying || !task.itemId) return false;
    if (harvestAvailable(state, task.itemId, owner?.id) < 1) return false;
    const reserved = owner ? workshopHaulByFarmer.get(owner.id) : undefined;
    if (!reserved) return asWorkshop(task.machineryId) !== null;
    const tile = getTile(state, reserved.tx, reserved.tz);
    const batch = tile?.structure?.batchState;
    return !!tile?.structure && !tile.structure.line?.enabled && tile.structure.type === task.machineryId && (!batch || batch === "idle");
  }
  if (task.kind === "deliver_workshop_input") {
    if (carrying?.kind !== "workshop_input") return false;
    const tile = getTile(state, task.tx, task.tz);
    if (!tile?.structure || tile.structure.line?.enabled || tile.structure.type !== carrying.targetType) return false;
    const batch = tile.structure.batchState;
    return !batch || batch === "idle";
  }
  if (task.kind === "collect_workshop_output") {
    const tile = getTile(state, task.tx, task.tz);
    return tile?.structure?.batchState === "ready" && !tile.structure.line?.enabled && asWorkshop(tile.structure.type) !== null;
  }
  if (task.kind === "pickup_merchant_trade") {
    const cart = state.merchantCart;
    if (!cart || cart.fulfilled || !cart.tradeQueued || carrying) return false;
    return harvestAvailable(state, cart.requestItem, owner?.id) >= cart.requestQty;
  }
  if (task.kind === "deliver_merchant_trade") {
    return carrying?.kind === "merchant_trade" && !!state.merchantCart && !state.merchantCart.fulfilled;
  }
  if (task.kind === "rest_bench") {
    return getTile(state, task.tx, task.tz)?.structure?.type === "bench";
  }
  if (task.kind === "pickup_feed") {
    return (state.inventory.feed ?? 0) > 0 && !carrying;
  }
  if (task.kind === "pickup_wheat_for_mill") {
    return (state.inventory.harvest.wheat ?? 0) >= 2 && !carrying;
  }
  if (task.kind === "fill_trough") {
    if (carrying?.kind !== "feed") return false;
    const trough = getTile(state, task.tx, task.tz);
    return trough?.structure?.type === "trough" && (trough.structure.feedLevel ?? 0) < 0.75;
  }
  if (task.kind === "feed_fish") {
    if (carrying?.kind !== "feed") return false;
    const pond = getTile(state, task.tx, task.tz);
    const fish = pond?.fish;
    return !!fish && fish.growth < 1 && fish.fedBoost < 0.55;
  }
  if (task.kind === "feed_animal") {
    if (carrying?.kind !== "feed") return false;
    const animal = state.animals.find((candidate) => candidate.id === task.animalId);
    return !!animal && animal.hunger < 78;
  }
  if (task.kind === "harvest_fish") {
    const pond = getTile(state, task.tx, task.tz);
    if (!pond || !state.unlockedParcels.includes(pond.parcelId)) return false;
    return (pond.fish?.growth ?? 0) >= 1;
  }
  if (task.kind === "operate_machine") {
    const machineTile = getTile(state, task.tx, task.tz);
    if (!machineTile?.structure) return false;
    if (carrying?.kind === "wheat_to_mill") return machineTile.structure.type === "windmill";
    return true;
  }
  if (task.kind === "collect_honey") {
    if (carrying) return false;
    const hive = getTile(state, task.tx, task.tz);
    return (
      hive?.structure?.type === "beehive" &&
      !hive.structure.isPart &&
      (hive.structure.honeyProgress ?? 0) >= 1
    );
  }
  if (task.kind === "apply_compost") {
    if (carrying) return false;
    const bin = getTile(state, task.sourceX ?? -1, task.sourceZ ?? -1);
    if (!bin?.structure || bin.structure.isPart || bin.structure.type !== "compost_bin") return false;
    if ((bin.structure.compostCharge ?? 0) < 0.5) return false;
    const soil = getTile(state, task.tx, task.tz);
    if (!soil || !state.unlockedParcels.includes(soil.parcelId) || soil.ground !== "soil") return false;
    if (tileHasPlan(state, soil.x, soil.z)) return false;
    return (soil.fertility ?? 0.72) < 0.65;
  }

  if (!task.animalId && tileHasPlan(state, task.tx, task.tz)) return false;

  if (task.animalId) {
    const animal = state.animals.find((candidate) => candidate.id === task.animalId);
    if (!animal) return false;
    if (task.kind === "herd") return animal.escaped && animal.state !== "following_farmer";
    if (task.kind === "pet_animal") return true;
  }

  const tile = getTile(state, task.tx, task.tz);
  if (!tile || !state.unlockedParcels.includes(tile.parcelId)) return false;
  if (task.kind === "spray") return state.coins >= SPRAY_COST && tile.pest !== null;
  if (task.kind === "fence") {
    return state.coins >= FENCE_REPAIR_COST && tile.structure?.type === "fence" && tile.structure.damaged === true;
  }
  if (task.kind === "harvest") return (tile.crop?.growth ?? 0) >= 1;
  if (task.kind === "clear_ditch") return tile.hasDitch === true && tile.ditchClogged === true;
  if (task.kind === "trim_hedgerow") {
    return tile.structure?.type === "hedgerow" && tile.structure.overgrown === true;
  }
  if (task.kind === "clear_weeds") {
    return isClearableWeedTile(state, tile);
  }
  if (task.kind === "ditch") {
    return state.coins >= DITCH_COST && tile.hasDitch !== true && !structureBlocksDitch(tile);
  }
  if (task.kind === "dig_pond") {
    return state.coins >= DIG_POND_COST && tile.ground !== "water" && !tile.structure && !tile.crop && !tile.hasDitch;
  }
  if (task.kind === "fill_pond") {
    return state.coins >= FILL_POND_COST && tile.ground === "water" && !tile.fish && !tile.structure;
  }
  if (task.kind === "hedgerow") return state.coins >= HEDGEROW_COST && !tile.structure;
  if (task.kind === "plant") {
    if (!task.cropId) return false;
    if (tile.ground !== "soil" || tile.crop || tile.structure || hasMysteryPlant(state, tile)) return false;
    if ((state.inventory.seeds[task.cropId] ?? 0) > 0) return true;
    // Match engine plant auto-buy: assigned beds / plant blueprints may spend coins at the bed.
    const assigned = tile.plannedCrop === task.cropId;
    const planned =
      !!task.planId ||
      (state.plans ?? []).some(
        (p) => p.x === tile.x && p.z === tile.z && p.kind === "plant" && p.cropId === task.cropId
      );
    const cost = CROP_CATALOG[task.cropId]?.seedCost ?? Infinity;
    return (assigned || planned) && state.coins >= cost;
  }
  return true;
}

function workRest(): number {
  return WORK_REST_MIN + Math.random() * WORK_REST_SPAN;
}

function strollRest(): number {
  return STROLL_REST_MIN + Math.random() * (STROLL_REST_MAX - STROLL_REST_MIN);
}

type PursueOutcome = "done" | "walking" | "working" | "dropped";

function failChore(state: FarmState, farmer: FarmerAgent, task: QueuedTask, claimed: Set<string>, nowMs: number): PursueOutcome {
  rememberCooldown(farmer.id, task, nowMs);
  dropTask(state, farmer, claimed);
  // Pause before the next pick — otherwise status thrashs every frame while standing still.
  farmer.restTimer = Math.max(farmer.restTimer, 0.9 + Math.random() * 0.7);
  farmer.status = "Finding another way…";
  farmer.moving = false;
  return "dropped";
}

/** Nudge a farmer off a tile they can no longer stand on (structure, locked parcel, water). */
function unstickIfStranded(state: FarmState, farmer: FarmerAgent): boolean {
  const riding = farmer.ridingTractor;
  const allowPlanted = harvestRide(farmer);
  if (isTileWalkableForPlayer(state, farmer.x, farmer.z, riding, allowPlanted)) return false;
  const cx = Math.floor(farmer.x);
  const cz = Math.floor(farmer.z);
  for (let radius = 1; radius <= 2; radius++) {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        const nx = cx + dx + 0.5;
        const nz = cz + dz + 0.5;
        if (!isTileWalkableForPlayer(state, nx, nz, riding, allowPlanted)) continue;
        farmer.x = nx;
        farmer.z = nz;
        farmer.path = [];
        return true;
      }
    }
  }
  if (riding) {
    dismountTractor(state, farmer);
    if (isTileWalkableForPlayer(state, farmer.x, farmer.z, false, false)) return true;
  }
  return false;
}

function farmerInReach(
  state: FarmState,
  farmer: FarmerAgent,
  task: QueuedTask,
  target: { x: number; z: number }
): boolean {
  if (targetsWater(state, task)) return besidePond(state, farmer.x, farmer.z, task.tx, task.tz);
  const footprint = taskFootprint(state, task);
  if (footprint) {
    const reach = task.kind === "move" ? MOVE_REACH : WORK_REACH;
    return footprintEdgeDistance(farmer.x, farmer.z, footprint.ax, footprint.az, footprint.w, footprint.h) <= reach;
  }
  const dist = Math.hypot(farmer.x - target.x, farmer.z - target.z);
  if (task.kind === "move") return dist <= MOVE_REACH;
  const reach = task.animalId && (farmer.workElapsed ?? 0) > 0 ? ANIMAL_WORK_REACH : WORK_REACH;
  return dist <= reach;
}

function holdForChore(state: FarmState, farmer: FarmerAgent, task: QueuedTask, dt: number, nowMs: number): "working" | "finished" {
  if (!(farmer.workDuration && farmer.workDuration > 0)) {
    farmer.workDuration = scaledChoreDuration(state, farmer, task, nowMs);
    farmer.workElapsed = 0;
  }
  const duration = farmer.workDuration;
  farmer.workElapsed = (farmer.workElapsed ?? 0) + Math.max(0, dt);
  farmer.workProgress = Math.min(1, farmer.workElapsed / duration);
  farmer.workKind = workKindForTask(task);
  farmer.working = true;
  farmer.moving = false;
  farmer.path = [];
  farmer.workAnimTimer = Math.max(0.2, duration - farmer.workElapsed);
  if (farmer.workElapsed + 1e-4 < duration) return "working";
  return "finished";
}

function pursue(
  state: FarmState,
  farmer: FarmerAgent,
  dt: number,
  claimed: Set<string>,
  onExecuteTask: (farmer: FarmerAgent, task: QueuedTask) => boolean | void,
  nowMs: number
): PursueOutcome {
  const task = farmer.activeTask;
  if (!task) return "dropped";
  if (!taskStillValid(state, task)) {
    dropTask(state, farmer, claimed);
    return "dropped";
  }

  if (task.kind === "douse_fire") {
    const bucket = ensureDouseBucket(state, farmer, task);
    if (bucket === "stuck") return failChore(state, farmer, task, claimed, nowMs);
    if (bucket === "walking") {
      parkBeforeFence(state, farmer, task, farmer.path);
      if ((farmer.workElapsed ?? 0) > 0) abandonChoreMotion(farmer);
      if (dt <= 0) {
        farmer.moving = true;
        return "walking";
      }
      let walked = followPath(state, farmer, dt, nowMs);
      if (!walked) {
        const next = routeToDouseWater(state, farmer, task);
        farmer.path = next ?? [];
        walked = farmer.path.length > 0 && followPath(state, farmer, dt, nowMs);
        if (!walked) return failChore(state, farmer, task, claimed, nowMs);
      }
      farmer.moving = true;
      return "walking";
    }
  }

  const target = taskTarget(state, task);
  if (!target) {
    dropTask(state, farmer, claimed);
    return "dropped";
  }

  parkBeforeFence(state, farmer, task, farmer.path);

  const water = targetsWater(state, task);
  if (farmerInReach(state, farmer, task, target)) {
    faceFromDelta(farmer, target.x - farmer.x, target.z - farmer.z);
    if (task.kind === "move") {
      abandonChoreMotion(farmer);
      farmer.moving = false;
      farmer.activeTask = null;
      farmer.path = [];
      farmer.restTimer = strollRest();
      if (isBreakTask(task)) {
        const rest = arriveBreak(state, farmer, nowMs);
        if (rest > 0) {
          farmer.restTimer = rest;
          farmer.status = breakStatus(state, farmer);
        }
      }
      onExecuteTask(farmer, task);
      return "done";
    }
    if (holdForChore(state, farmer, task, dt, nowMs) === "working") return "working";
    clearChoreClock(farmer);
    farmer.working = true;
    farmer.workAnimTimer = CHORE_FOLLOW_THROUGH;
    farmer.moving = false;
    farmer.activeTask = null;
    farmer.path = [];
    farmer.restTimer = workRest();
    if (task.kind === "douse_fire") forgetDouse(farmer.id, task.id);
    const executed = onExecuteTask(farmer, task);
    if (task.kind === "herd" || executed === false) rememberCooldown(farmer.id, task, nowMs);
    if (executed !== false) noteChoreDone(state, farmer, task, nowMs);
    return "done";
  }

  if ((farmer.workElapsed ?? 0) > 0) abandonChoreMotion(farmer);

  if (task.animalId && !water && farmer.path.length > 0) {
    const end = farmer.path[farmer.path.length - 1];
    if (end && Math.hypot(end.x - target.x, end.z - target.z) > 1.35) farmer.path = [];
  }

  if (farmer.path.length === 0) {
    farmer.path = routeToTask(state, farmer, task, target);
    if (farmer.path.length === 0) return failChore(state, farmer, task, claimed, nowMs);
  }

  if (dt <= 0) {
    farmer.moving = true;
    return "walking";
  }

  let walked = followPath(state, farmer, dt, nowMs);
  if (!walked) {
    farmer.path = routeToTask(state, farmer, task, target);
    walked = farmer.path.length > 0 && followPath(state, farmer, dt, nowMs);
    if (!walked) return failChore(state, farmer, task, claimed, nowMs);
  }
  farmer.moving = true;
  return "walking";
}

/** An operate plan on a Water Tower or Conservatory approaches any edge of its 2×2 anchor. */
function footprintOperateApproach(
  state: FarmState,
  plan: FarmPlan
): { ax: number; az: number; w: number; h: number; machineryId: MachineryId; status: string } | null {
  if (plan.kind !== "operate_machine") return null;
  const anchor = resolveStructureAnchor(state, plan.x, plan.z);
  const structure = anchor?.structure;
  if (!anchor || !structure || structure.isPart) return null;
  if (structure.type !== "water_tower" && structure.type !== "greenhouse") return null;
  const fp = getStructureFootprint(structure.type, structure);
  if (structure.type === "greenhouse") {
    return {
      ax: anchor.x,
      az: anchor.z,
      w: fp.w,
      h: fp.h,
      machineryId: "greenhouse",
      status: "Misting the Conservatory",
    };
  }
  return {
    ax: anchor.x,
    az: anchor.z,
    w: fp.w,
    h: fp.h,
    machineryId: "water_tower",
    status: "Pumping the Water Tower",
  };
}

function planStatus(plan: FarmPlan): string {
  switch (plan.kind) {
    case "till":
      return "Tilling new field";
    case "plant":
      return plan.cropId ? `Planting ${CROP_CATALOG[plan.cropId].name}` : "Planting seeds";
    case "water":
      return "Watering crops";
    case "harvest":
      return "Harvesting crops";
    case "stock_fish":
      return plan.fishSpecies ? `Stocking ${FISH_CATALOG[plan.fishSpecies].name}` : "Stocking the pond";
    case "fence":
      return "Building fence";
    case "gate":
      return "Building a gate";
    case "ditch":
      return "Digging an irrigation ditch";
    case "dig_pond":
      return "Digging a pond";
    case "fill_pond":
      return "Filling in a pond";
    case "hedgerow":
      return "Planting a hedgerow";
    case "herd":
      return "Calling the herd home";
    case "spray":
      return "Spraying pests";
    case "place_machinery":
      return plan.machineryId ? `Installing ${MACHINERY_CATALOG[plan.machineryId].name}` : "Installing machinery";
    case "operate_machine":
      return "Tending the machines";
    case "demolish":
      return "Demolishing plot";
    default:
      return "Working the plan";
  }
}

function planAvailable(plan: FarmPlan, claimed: Set<string>): boolean {
  if (plan.claimedByFarmerId) return false;
  if (claimed.has(planKey(plan.id))) return false;
  if (claimed.has(tileKey(plan.x, plan.z))) return false;
  return true;
}

/** Skip blueprints the crew cannot finish yet, so a broke fence or building plan does not stall the farm. */
function planIsFunded(state: FarmState, plan: FarmPlan): boolean {
  let coinHold = 0;
  let seedHold = 0;
  let fryHold = 0;
  const machineHoldById = new Map<MachineryId, number>();
  for (const farmer of state.farmers) {
    const task = farmer.activeTask;
    if (!task) continue;
    if (task.planId) {
      if (task.kind === "fence") coinHold += FENCE_COST;
      else if (task.kind === "gate") coinHold += GATE_COST;
      else if (task.kind === "ditch") coinHold += DITCH_COST;
      else if (task.kind === "dig_pond") coinHold += DIG_POND_COST;
      else if (task.kind === "fill_pond") coinHold += FILL_POND_COST;
      else if (task.kind === "hedgerow") coinHold += HEDGEROW_COST;
      else if (task.kind === "spray") coinHold += SPRAY_COST;
      else if (task.kind === "place_machinery" && task.machineryId) {
        const used = machineHoldById.get(task.machineryId) ?? 0;
        const owned = state.inventory.machinery[task.machineryId] ?? 0;
        if (used < owned) machineHoldById.set(task.machineryId, used + 1);
        else coinHold += MACHINERY_CATALOG[task.machineryId]?.cost ?? 0;
      }
    }
    if (plan.kind === "plant" && plan.cropId && task.kind === "plant" && task.cropId === plan.cropId) seedHold += 1;
    if (plan.kind === "stock_fish" && plan.fishSpecies && task.kind === "stock_fish" && task.fishSpecies === plan.fishSpecies) {
      fryHold += 1;
    }
  }
  if (plan.kind === "fence") return state.coins >= FENCE_COST + coinHold;
  if (plan.kind === "gate") return state.coins >= GATE_COST + coinHold;
  if (plan.kind === "ditch") return state.coins >= DITCH_COST + coinHold;
  if (plan.kind === "dig_pond") return state.coins >= DIG_POND_COST + coinHold;
  if (plan.kind === "fill_pond") return state.coins >= FILL_POND_COST + coinHold;
  if (plan.kind === "hedgerow") return state.coins >= HEDGEROW_COST + coinHold;
  if (plan.kind === "spray") return state.coins >= SPRAY_COST + coinHold;
  if (plan.kind === "plant") {
    if (!plan.cropId) return false;
    if ((state.inventory.seeds[plan.cropId] ?? 0) > seedHold) return true;
    const cost = CROP_CATALOG[plan.cropId]?.seedCost ?? Infinity;
    return state.coins >= cost + coinHold;
  }
  if (plan.kind === "place_machinery") {
    if (!plan.machineryId) return false;
    const owned = state.inventory.machinery[plan.machineryId] ?? 0;
    const used = machineHoldById.get(plan.machineryId) ?? 0;
    if (owned > used) return true;
    const cost = MACHINERY_CATALOG[plan.machineryId]?.cost ?? 0;
    return state.coins >= cost + coinHold;
  }
  if (plan.kind === "stock_fish") {
    if (!plan.fishSpecies) return false;
    if ((state.inventory.fishFry?.[plan.fishSpecies] ?? 0) > fryHold) return true;
    const cost = FISH_CATALOG[plan.fishSpecies]?.fryCost ?? Infinity;
    return state.coins >= cost + coinHold;
  }
  return true;
}

function hasOpenPlan(state: FarmState, claimed: Set<string>): boolean {
  return state.plans.some((plan) => planAvailable(plan, claimed));
}

function pickPlan(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  nowMs: number,
  preferredFishSpecies: FishSpecies,
  accept?: (plan: FarmPlan) => boolean
): CrewChoice | null {
  const ranked = state.plans
    .filter(
      (plan) => {
        if (plan.kind === "water") {
          const bed = getTile(state, plan.x, plan.z);
          if (!bed || !cropWorthWatering(state, bed)) return false;
        }
        return (
          (!accept || accept(plan)) &&
          planAvailable(plan, claimed) &&
          planIsFunded(state, plan) &&
          !coolingDown(farmer.id, plan.kind, plan.x, plan.z, nowMs)
        );
      }
    )
    .map((plan) => {
      const footprintJob = footprintOperateApproach(state, plan);
      const fp = footprintJob
        ? { w: footprintJob.w, h: footprintJob.h }
        : plan.kind === "place_machinery"
          ? (plan.machineryId
              ? (MACHINERY_CATALOG[plan.machineryId].footprint ?? getStructureFootprint(plan.machineryId))
              : { w: 1, h: 1 })
          : null;
      const ax = footprintJob?.ax ?? plan.x;
      const az = footprintJob?.az ?? plan.z;
      const dist = fp
        ? footprintEdgeDistance(farmer.x, farmer.z, ax, az, fp.w, fp.h)
        : Math.hypot(farmer.x - (plan.x + 0.5), farmer.z - (plan.z + 0.5));
      return { plan, dist, fp, ax, az, footprintJob };
    })
    .sort((a, b) => a.dist - b.dist);

  for (const spot of ranked) {
    const path = spot.fp
      ? approachFootprint(state, farmer, spot.ax, spot.az, spot.fp.w, spot.fp.h)
      : approachPath(
          state,
          farmer,
          spot.plan.x + 0.5,
          spot.plan.z + 0.5,
          true,
          spot.plan.kind === "harvest" && farmer.ridingTractor
        );
    if (!path) continue;
    return {
      plan: spot.plan,
      path,
      status: spot.footprintJob?.status ?? planStatus(spot.plan),
      task: makeTask(nowMs, {
        kind: spot.plan.kind,
        tx: spot.footprintJob ? spot.ax : spot.plan.x,
        tz: spot.footprintJob ? spot.az : spot.plan.z,
        planId: spot.plan.id,
        cropId: spot.plan.cropId,
        fishSpecies:
          spot.plan.kind === "stock_fish" ? (spot.plan.fishSpecies ?? preferredFishSpecies) : spot.plan.fishSpecies,
        machineryId: spot.footprintJob?.machineryId ?? spot.plan.machineryId,
      }),
    };
  }
  return null;
}

function committedCost(state: FarmState, kind: "spray" | "fence"): number {
  const cost = kind === "spray" ? SPRAY_COST : FENCE_REPAIR_COST;
  let count = 0;
  for (const farmer of state.farmers) {
    const task = farmer.activeTask;
    if (task && !task.planId && task.kind === kind) count += 1;
  }
  return count * cost;
}

function seedsReserved(state: FarmState, cropId: CropId): number {
  let count = 0;
  for (const plan of state.plans) {
    if (plan.kind === "plant" && plan.cropId === cropId) count += 1;
  }
  for (const farmer of state.farmers) {
    const task = farmer.activeTask;
    if (task && !task.planId && task.kind === "plant" && task.cropId === cropId) count += 1;
  }
  return count;
}

function ownedSeed(state: FarmState, preferred: CropId): CropId | null {
  const available = (id: CropId) => (state.inventory.seeds[id] ?? 0) - seedsReserved(state, id);
  if (available(preferred) > 0) return preferred;
  for (const id of CROP_IDS) {
    if (available(id) > 0) return id;
  }
  return null;
}

/** Specific field plans only accept that crop. "anything" and unset tiles take any owned seed. */
function plantableSeed(state: FarmState, tile: FarmTile, preferredCropId: CropId): CropId | null {
  if (hasMysteryPlant(state, tile)) return null;
  const plan = tile.plannedCrop;
  if (plan && plan !== "anything") {
    const available = (state.inventory.seeds[plan] ?? 0) - seedsReserved(state, plan);
    if (available >= 1) return plan;
    // Plant action will auto-buy one seed for assigned beds when coins allow.
    const cost = CROP_CATALOG[plan]?.seedCost ?? Infinity;
    return state.coins >= cost ? plan : null;
  }
  return ownedSeed(state, preferredCropId);
}

/**
 * Living Meadow ranking: a farmer's work zones (by duty) and, for harvests,
 * a row-by-row sweep. Returns a distance bias; Infinity rules a tile out.
 */
function livingRank(state: FarmState, farmer: FarmerAgent, duty: ZoneDuty, sweep = false): (x: number, z: number) => number {
  return (x, z) => zoneBias(state, farmer, duty, x, z) + (sweep ? harvestBias(state, farmer, x, z) : 0);
}

function nearestTile(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  accept: (tile: FarmTile) => boolean,
  allowPlanted = false,
  rank?: (x: number, z: number) => number
): { tile: FarmTile; path: Array<{ x: number; z: number }> } | null {
  const ranked: Array<{ tile: FarmTile; dist: number }> = [];
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (claimed.has(tileKey(tile.x, tile.z))) continue;
    if (tileHasPlan(state, tile.x, tile.z)) continue;
    if (!accept(tile)) continue;
    const bias = rank ? rank(tile.x, tile.z) : 0;
    if (bias === Infinity) continue;
    ranked.push({
      tile,
      dist: Math.hypot(farmer.x - (tile.x + 0.5), farmer.z - (tile.z + 0.5)) + bias,
    });
  }
  ranked.sort((a, b) => a.dist - b.dist);
  const limit = Math.min(ranked.length, PATH_ATTEMPTS);
  for (let i = 0; i < limit; i += 1) {
    const spot = ranked[i];
    if (!spot) continue;
    const path = approachPath(state, farmer, spot.tile.x + 0.5, spot.tile.z + 0.5, true, allowPlanted);
    if (path) return { tile: spot.tile, path };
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

function nearestAnimal(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  accept: (animal: AnimalInstance) => boolean,
  rank?: (x: number, z: number) => number
): { animal: AnimalInstance; stand: { x: number; z: number; tx: number; tz: number }; path: Array<{ x: number; z: number }> } | null {
  const ranked: Array<{ animal: AnimalInstance; stand: { x: number; z: number; tx: number; tz: number }; dist: number }> = [];
  for (const animal of state.animals) {
    if (!accept(animal)) continue;
    if (claimed.has(animalKey(animal.id))) continue;
    const stand = animalStand(animal);
    if (!stand) continue;
    if (claimed.has(tileKey(stand.tx, stand.tz))) continue;
    const bias = rank ? rank(stand.tx, stand.tz) : 0;
    if (bias === Infinity) continue;
    ranked.push({
      animal,
      stand,
      dist: Math.hypot(farmer.x - stand.x, farmer.z - stand.z) + bias,
    });
  }
  ranked.sort((a, b) => a.dist - b.dist);
  const limit = Math.min(ranked.length, PATH_ATTEMPTS);
  for (let i = 0; i < limit; i += 1) {
    const spot = ranked[i];
    if (!spot) continue;
    const path = approachPath(state, farmer, spot.stand.x, spot.stand.z, true);
    if (path) return { animal: spot.animal, stand: spot.stand, path };
  }
  return null;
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
  farmer: FarmerAgent,
  claimed: Set<string>,
  into: StrollSpot[],
  minDist: number,
  maxDist: number
): void {
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (claimed.has(tileKey(tile.x, tile.z))) continue;
    if (!isTileWalkableForPlayer(state, tile.x + 0.5, tile.z + 0.5)) continue;
    const dist = Math.hypot(farmer.x - (tile.x + 0.5), farmer.z - (tile.z + 0.5));
    if (dist < minDist || dist > maxDist) continue;
    const tag = strollTag(state, tile);
    if (!tag) continue;
    into.push({ tx: tile.x, tz: tile.z, key: `${tile.x},${tile.z}`, tag });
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

function pickStroll(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  isVisiting: boolean,
  nowMs: number
): CrewChoice | null {
  const spots: StrollSpot[] = [];
  collectStrollSpots(state, farmer, claimed, spots, 2.4, 14);
  if (spots.length === 0) collectStrollSpots(state, farmer, claimed, spots, 0.9, 30);
  shuffleInPlace(spots);
  const memoryId = `${state.id}:${farmer.id}`;
  const previous = lastStrollKey.get(memoryId) ?? null;
  const ordered = previous ? [...spots.filter((spot) => spot.key !== previous), ...spots.filter((spot) => spot.key === previous)] : spots;
  const tries = Math.min(ordered.length, PATH_ATTEMPTS);
  for (let i = 0; i < tries; i += 1) {
    const spot = ordered[i];
    if (!spot) continue;
    const x = spot.tx + 0.5;
    const z = spot.tz + 0.5;
    if (Math.hypot(farmer.x - x, farmer.z - z) <= 0.5) continue;
    const path = approachPath(state, farmer, x, z, false);
    if (!path) continue;
    lastStrollKey.set(memoryId, spot.key);
    return {
      path,
      status: strollStatus(spot.tag, isVisiting),
      task: makeTask(nowMs, { kind: "move", tx: spot.tx, tz: spot.tz }),
    };
  }
  return null;
}

/** Shared hubs ignore tile claims so several farmers can queue at one warehouse. */
function nearestStructure(
  state: FarmState,
  farmer: FarmerAgent,
  type: string,
  accept?: (tile: FarmTile) => boolean,
  claimed?: Set<string>
): { tile: FarmTile; path: Array<{ x: number; z: number }> } | null {
  const ranked: Array<{ tile: FarmTile; dist: number }> = [];
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (tile.structure?.type !== type || tile.structure.isPart) continue;
    if (claimed?.has(tileKey(tile.x, tile.z))) continue;
    if (accept && !accept(tile)) continue;
    const fp = getStructureFootprint(tile.structure.type, tile.structure);
    const dist =
      fp.w > 1 || fp.h > 1
        ? footprintEdgeDistance(farmer.x, farmer.z, tile.x, tile.z, fp.w, fp.h)
        : Math.hypot(farmer.x - (tile.x + 0.5), farmer.z - (tile.z + 0.5));
    ranked.push({ tile, dist });
  }
  ranked.sort((a, b) => a.dist - b.dist);
  const limit = Math.min(ranked.length, PATH_ATTEMPTS);
  for (let i = 0; i < limit; i += 1) {
    const spot = ranked[i];
    if (!spot) continue;
    const path = approachStructure(state, farmer, spot.tile);
    if (path) return { tile: spot.tile, path };
  }
  return null;
}

function nearestDropoff(
  state: FarmState,
  farmer: FarmerAgent
): { tile: FarmTile; path: Array<{ x: number; z: number }> } | null {
  return nearestStructure(state, farmer, "warehouse") ?? nearestStructure(state, farmer, "barn");
}

function feedRunInProgress(state: FarmState): boolean {
  return state.farmers.some(
    (farmer) => farmer.carrying?.kind === "feed" || farmer.activeTask?.kind === "pickup_feed"
  );
}

function wheatRunInProgress(state: FarmState): boolean {
  return state.farmers.some(
    (farmer) => farmer.carrying?.kind === "wheat_to_mill" || farmer.activeTask?.kind === "pickup_wheat_for_mill"
  );
}

function barnNeedsFeed(state: FarmState, farmer: FarmerAgent, nowMs: number): boolean {
  const open = new Set<string>();
  const troughLow = state.tiles.some(
    (tile) =>
      state.unlockedParcels.includes(tile.parcelId) &&
      tile.structure?.type === "trough" &&
      (tile.structure.feedLevel ?? 0) < 0.45
  );
  if (
    troughLow &&
    nearestTile(
      state,
      farmer,
      open,
      (tile) =>
        tile.structure?.type === "trough" &&
        (tile.structure.feedLevel ?? 0) < 0.45 &&
        !coolingDown(farmer.id, "fill_trough", tile.x, tile.z, nowMs)
    )
  ) {
    return true;
  }
  return (
    state.animals.some((animal) => animal.hunger < 65) &&
    nearestAnimal(
      state,
      farmer,
      open,
      (animal) =>
        animal.hunger < 65 &&
        !coolingDown(farmer.id, "feed_animal", Math.floor(animal.x), Math.floor(animal.z), nowMs, animal.id)
    ) !== null
  );
}

function pondNeedsFeed(state: FarmState, farmer: FarmerAgent, nowMs: number): boolean {
  const open = new Set<string>();
  const unfedPond = state.tiles.some(
    (tile) =>
      state.unlockedParcels.includes(tile.parcelId) &&
      !!tile.fish &&
      tile.fish.growth < 1 &&
      tile.fish.fedBoost < 0.25
  );
  return (
    unfedPond &&
    nearestTile(
      state,
      farmer,
      open,
      (tile) =>
        !!tile.fish &&
        tile.fish.growth < 1 &&
        tile.fish.fedBoost < 0.25 &&
        !coolingDown(farmer.id, "feed_fish", tile.x, tile.z, nowMs)
    ) !== null
  );
}

function herdNeedsFeed(state: FarmState, farmer: FarmerAgent, nowMs: number): boolean {
  return barnNeedsFeed(state, farmer, nowMs) || pondNeedsFeed(state, farmer, nowMs);
}

function harvestReservedByOthers(state: FarmState, itemId: HarvestItemId, exceptFarmerId?: string): number {
  let reserved = 0;
  for (const farmer of state.farmers) {
    if (farmer.id === exceptFarmerId) continue;
    const task = farmer.activeTask;
    if (!task || farmer.carrying) continue;
    if (task.kind === "pickup_workshop_input" && task.itemId === itemId) reserved += 1;
    if (task.kind === "pickup_merchant_trade" && task.itemId === itemId) {
      reserved += state.merchantCart?.requestQty ?? 0;
    }
    if (task.kind === "pickup_wheat_for_mill" && itemId === "wheat") reserved += 2;
  }
  return reserved;
}

function harvestAvailable(state: FarmState, itemId: HarvestItemId, exceptFarmerId?: string): number {
  // Living Meadow pantry: units held back for crew meals & recipes never leave on hauls.
  return (state.inventory.harvest[itemId] ?? 0) - harvestReservedByOthers(state, itemId, exceptFarmerId) - reservedQty(state, itemId);
}

function merchantHaulInProgress(state: FarmState): boolean {
  return state.farmers.some(
    (farmer) =>
      farmer.carrying?.kind === "merchant_trade" ||
      farmer.activeTask?.kind === "pickup_merchant_trade" ||
      farmer.activeTask?.kind === "deliver_merchant_trade"
  );
}

function workshopInputHaulInProgress(state: FarmState, tx: number, tz: number, exceptFarmerId?: string): boolean {
  for (const other of state.farmers) {
    if (other.id === exceptFarmerId) continue;
    const task = other.activeTask;
    if (task?.kind === "deliver_workshop_input" && task.tx === tx && task.tz === tz) return true;
    if (task?.kind === "pickup_workshop_input" || other.carrying?.kind === "workshop_input") {
      const reserved = workshopHaulByFarmer.get(other.id);
      if (reserved && reserved.tx === tx && reserved.tz === tz) return true;
    }
  }
  return false;
}

function reconcileWorkshopHauls(state: FarmState): void {
  const live = new Set(state.farmers.map((farmer) => farmer.id));
  for (const id of workshopHaulByFarmer.keys()) {
    if (!live.has(id)) workshopHaulByFarmer.delete(id);
  }
  for (const farmer of state.farmers) {
    const task = farmer.activeTask;
    const hauling =
      farmer.carrying?.kind === "workshop_input" ||
      task?.kind === "pickup_workshop_input" ||
      task?.kind === "deliver_workshop_input";
    if (!hauling) workshopHaulByFarmer.delete(farmer.id);
  }
}

function fieldPlansWaiting(state: FarmState): number {
  let count = 0;
  for (const plan of state.plans) {
    if (!isFieldTaskKind(plan.kind)) continue;
    const tile = getTile(state, plan.x, plan.z);
    if (!tile || tile.enclosureId !== null) continue;
    count += 1;
  }
  return count;
}

/** Jobs where the Vintage Tractor actually helps (open beds — not every bare soil tile). */
function tractorJobCount(state: FarmState): number {
  let count = fieldPlansWaiting(state);
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (tile.enclosureId !== null) continue;
    if (tile.structure?.type === "gate") continue;
    if ((tile.crop?.growth ?? 0) >= 1) {
      count += 1;
      continue;
    }
    if (cropWorthWatering(state, tile)) count += 1;
  }
  return count;
}

function tractorWorkWaiting(state: FarmState): boolean {
  return tractorJobCount(state) >= TRACTOR_BOARD_MIN_JOBS;
}

function parkTractor(state: FarmState, farmer: FarmerAgent, nowMs: number): void {
  if (!farmer.ridingTractor) return;
  if (tractorJobCount(state) > 0) return;
  const kind = farmer.activeTask?.kind;
  if (kind && isFieldTaskKind(kind)) return;
  if (kind === "spray" && ownsImplement(state, "duster")) return;
  dismountTractor(state, farmer, nowMs);
}

function tractorIsFree(state: FarmState): boolean {
  if (state.farmers.some((farmer) => farmer.ridingTractor) || state.player.ridingTractor) return false;
  for (const farmer of state.farmers) {
    const task = farmer.activeTask;
    if (task?.kind !== "operate_machine") continue;
    if (getTile(state, task.tx, task.tz)?.structure?.type === "tractor") return false;
  }
  return true;
}

/** Preview a tractor-safe approach to an open-field job from the tractor pad. */
function tractorCanReachFieldJob(
  state: FarmState,
  fromX: number,
  fromZ: number,
  tile: FarmTile,
  kind: "harvest" | "water" | "plant" | "till"
): boolean {
  if (tile.enclosureId !== null || tile.structure?.type === "gate") return false;
  if (kind === "harvest" && (tile.crop?.growth ?? 0) < 1) return false;
  if (kind === "water" && !cropWorthWatering(state, tile)) return false;
  if (kind === "plant" && (tile.ground !== "soil" || !!tile.crop || !!tile.structure || hasMysteryPlant(state, tile))) return false;
  if (kind === "till" && (tile.ground === "soil" || tile.ground === "water" || !!tile.crop || (!!tile.structure && !isClearableNature(tile)))) return false;
  const path = findPath(state, fromX, fromZ, tile.x + 0.5, tile.z + 0.5, true, true, kind === "harvest");
  return path.length > 0 || Math.hypot(fromX - (tile.x + 0.5), fromZ - (tile.z + 0.5)) <= WORK_REACH;
}

function hasTractorReachableJob(state: FarmState, padX: number, padZ: number): boolean {
  let found = 0;
  for (const plan of state.plans) {
    if (!isFieldTaskKind(plan.kind)) continue;
    const tile = getTile(state, plan.x, plan.z);
    if (!tile) continue;
    const kind =
      plan.kind === "harvest" || plan.kind === "water" || plan.kind === "plant" || plan.kind === "till"
        ? plan.kind
        : null;
    if (!kind) continue;
    if (tractorCanReachFieldJob(state, padX + 0.5, padZ + 0.5, tile, kind)) {
      found += 1;
      if (found >= 1) return true;
    }
  }
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if ((tile.crop?.growth ?? 0) >= 1 && tractorCanReachFieldJob(state, padX + 0.5, padZ + 0.5, tile, "harvest")) {
      return true;
    }
    if (cropWorthWatering(state, tile) && tractorCanReachFieldJob(state, padX + 0.5, padZ + 0.5, tile, "water")) {
      return true;
    }
  }
  return false;
}

function tractorBoardingChoice(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  nowMs: number
): CrewChoice | null {
  if (farmer.ridingTractor || !tractorIsFree(state) || !tractorWorkWaiting(state)) return null;
  if (recentlyParkedTractor(farmer.id, nowMs)) return null;
  const tractor = nearestTile(
    state,
    farmer,
    claimed,
    (tile) => tile.structure?.type === "tractor" && !coolingDown(farmer.id, "operate_machine", tile.x, tile.z, nowMs)
  );
  if (!tractor) return null;
  // Only board when a real open-field job is reachable from the pad (avoids mount → instantly park).
  if (!hasTractorReachableJob(state, tractor.tile.x, tractor.tile.z)) return null;
  return {
    path: tractor.path,
    status: "Boarding Vintage Tractor",
    task: makeTask(nowMs, {
      kind: "operate_machine",
      tx: tractor.tile.x,
      tz: tractor.tile.z,
      machineryId: "tractor",
    }),
  };
}

function standHere(farmer: FarmerAgent, nowMs: number, status: string, kind: QueuedTask["kind"]): CrewChoice {
  const tx = Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(Number.isFinite(farmer.x) ? farmer.x : 0)));
  const tz = Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(Number.isFinite(farmer.z) ? farmer.z : 0)));
  return {
    path: [],
    status,
    task: makeTask(nowMs, { kind, tx, tz }),
  };
}

function nearestWorkshop(
  state: FarmState,
  farmer: FarmerAgent,
  accept: (tile: FarmTile) => boolean
): { tile: FarmTile; path: Array<{ x: number; z: number }> } | null {
  const ranked: Array<{ tile: FarmTile; dist: number }> = [];
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (!tile.structure || tile.structure.isPart || !asWorkshop(tile.structure.type)) continue;
    if (!accept(tile)) continue;
    const fp = getStructureFootprint(tile.structure.type, tile.structure);
    ranked.push({
      tile,
      dist: footprintEdgeDistance(farmer.x, farmer.z, tile.x, tile.z, fp.w, fp.h),
    });
  }
  ranked.sort((a, b) => a.dist - b.dist);
  const limit = Math.min(ranked.length, PATH_ATTEMPTS);
  for (let i = 0; i < limit; i += 1) {
    const spot = ranked[i];
    if (!spot) continue;
    const path = approachStructure(state, farmer, spot.tile);
    if (path) return { tile: spot.tile, path };
  }
  return null;
}

function feedLeg(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  nowMs: number,
  kind: "trough" | "animal" | "pond"
): CrewChoice | null {
  if (kind === "trough") {
    const trough = nearestTile(
      state,
      farmer,
      claimed,
      (tile) =>
        tile.structure?.type === "trough" &&
        (tile.structure.feedLevel ?? 0) < 0.75 &&
        !coolingDown(farmer.id, "fill_trough", tile.x, tile.z, nowMs)
    );
    if (!trough) return null;
    return {
      path: trough.path,
      status: "Refilling Hay Trough",
      task: makeTask(nowMs, { kind: "fill_trough", tx: trough.tile.x, tz: trough.tile.z }),
    };
  }
  if (kind === "animal") {
    const hungry = nearestAnimal(
      state,
      farmer,
      claimed,
      (animal) =>
        animal.hunger < 78 &&
        !coolingDown(farmer.id, "feed_animal", Math.floor(animal.x), Math.floor(animal.z), nowMs, animal.id)
    );
    if (!hungry) return null;
    return {
      path: hungry.path,
      status: `Feeding ${hungry.animal.name}`,
      task: makeTask(nowMs, {
        kind: "feed_animal",
        tx: hungry.stand.tx,
        tz: hungry.stand.tz,
        animalId: hungry.animal.id,
      }),
    };
  }
  const pond = nearestTile(
    state,
    farmer,
    claimed,
    (tile) =>
      !!tile.fish &&
      tile.fish.growth < 1 &&
      tile.fish.fedBoost < 0.55 &&
      !coolingDown(farmer.id, "feed_fish", tile.x, tile.z, nowMs)
  );
  if (!pond) return null;
  return {
    path: pond.path,
    status: "Feeding pond fish",
    task: makeTask(nowMs, { kind: "feed_fish", tx: pond.tile.x, tz: pond.tile.z }),
  };
}

/** A farmer's arms hold this many crops / fish before the Warehouse trip. */
export const CARRY_CAPACITY = 5;
/** The Vintage Tractor's hopper holds a whole field run before the Warehouse trip. */
export const TRACTOR_HOPPER = 24;
/** Only top up from ripe goods this close by — never wander the whole farm with full arms. */
const CARRY_TOP_UP_RANGE = 9;

/** With room in their arms, gather one more ripe crop / fish of the same kind on the way. */
function pickCarryTopUp(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  nowMs: number,
  carrying: Extract<FarmerCarry, { kind: "harvest" }>
): CrewChoice | null {
  if (carrying.isGiant || carrying.quantity >= CARRY_CAPACITY) return null;
  const itemId: string = carrying.itemId;
  const near = (tile: FarmTile) => Math.hypot(farmer.x - (tile.x + 0.5), farmer.z - (tile.z + 0.5)) <= CARRY_TOP_UP_RANGE;
  const spot = nearestTile(
    state,
    farmer,
    claimed,
    (tile) => {
      if (!near(tile)) return false;
      if (tile.crop) {
        return tile.crop.id === itemId && tile.crop.growth >= 1 && !coolingDown(farmer.id, "harvest", tile.x, tile.z, nowMs);
      }
      if (tile.fish) {
        return tile.fish.species === itemId && tile.fish.growth >= 1 && !coolingDown(farmer.id, "harvest_fish", tile.x, tile.z, nowMs);
      }
      return false;
    },
    farmer.ridingTractor
  );
  if (!spot) return null;
  const load = `(${carrying.quantity}/${CARRY_CAPACITY})`;
  if (spot.tile.fish && !spot.tile.crop) {
    return {
      path: spot.path,
      status: `Netting more ${FISH_CATALOG[spot.tile.fish.species].name} ${load}`,
      task: makeTask(nowMs, { kind: "harvest_fish", tx: spot.tile.x, tz: spot.tile.z, fishSpecies: spot.tile.fish.species }),
    };
  }
  if (!spot.tile.crop) return null;
  return {
    path: spot.path,
    status: `Gathering more ${CROP_CATALOG[spot.tile.crop.id].name} ${load}`,
    task: makeTask(nowMs, { kind: "harvest", tx: spot.tile.x, tz: spot.tile.z }),
  };
}

function pickDelivery(state: FarmState, farmer: FarmerAgent, claimed: Set<string>, nowMs: number): CrewChoice | null {
  const carrying = farmer.carrying;
  if (!carrying) return null;

  if (carrying.kind === "harvest") {
    const topUp = pickCarryTopUp(state, farmer, claimed, nowMs, carrying);
    if (topUp) return topUp;
    const name = HARVEST_ITEMS[carrying.itemId].name;
    const status = `Hauling ${name} to Warehouse`;
    const hub = nearestDropoff(state, farmer);
    if (!hub) return standHere(farmer, nowMs, status, "deposit_warehouse");
    if (coolingDown(farmer.id, "deposit_warehouse", hub.tile.x, hub.tile.z, nowMs)) return null;
    return {
      path: hub.path,
      status,
      task: makeTask(nowMs, { kind: "deposit_warehouse", tx: hub.tile.x, tz: hub.tile.z }),
    };
  }

  if (carrying.kind === "feed") {
    const leaning = farmer.leaning ?? "balanced";
    const order: Array<"trough" | "animal" | "pond"> =
      leaning === "pond" ? ["pond", "trough", "animal"] : ["trough", "animal", "pond"];
    for (const kind of order) {
      const choice = feedLeg(state, farmer, claimed, nowMs, kind);
      if (choice) return choice;
    }
    const hub = nearestDropoff(state, farmer);
    if (!hub) return standHere(farmer, nowMs, "Returning feed", "deposit_warehouse");
    return {
      path: hub.path,
      status: "Returning feed to Warehouse",
      task: makeTask(nowMs, { kind: "deposit_warehouse", tx: hub.tile.x, tz: hub.tile.z }),
    };
  }

  if (carrying.kind === "wheat_to_mill") {
    const mill = nearestStructure(state, farmer, "windmill");
    if (mill) {
      return {
        path: mill.path,
        status: carrying.grain ? "Milling Sweet Corn into Flour" : "Milling Wheat into Flour",
        task: makeTask(nowMs, { kind: "operate_machine", tx: mill.tile.x, tz: mill.tile.z, machineryId: "windmill" }),
      };
    }
    const hub = nearestDropoff(state, farmer);
    if (!hub) return standHere(farmer, nowMs, "Returning grain", "deposit_warehouse");
    return {
      path: hub.path,
      status: "Returning grain to Warehouse",
      task: makeTask(nowMs, { kind: "deposit_warehouse", tx: hub.tile.x, tz: hub.tile.z }),
    };
  }

  if (carrying.kind === "workshop_input") {
    const targetType = carrying.targetType;
    const workshopName = MACHINERY_CATALOG[targetType]?.name ?? "workshop";
    const reserved = workshopHaulByFarmer.get(farmer.id);
    const idleWorkshop = (tile: FarmTile) => {
      if (tile.structure?.type !== targetType || tile.structure.line?.enabled) return false;
      const batch = tile.structure.batchState;
      return !batch || batch === "idle";
    };
    let chosen: { tile: FarmTile; path: Array<{ x: number; z: number }> } | null = null;
    if (reserved) {
      const tile = resolveStructureAnchor(state, reserved.tx, reserved.tz) ?? getTile(state, reserved.tx, reserved.tz);
      if (tile && !tile.structure?.isPart && idleWorkshop(tile)) {
        const path = approachStructure(state, farmer, tile);
        if (path) chosen = { tile, path };
      }
    }
    if (!chosen) {
      chosen = nearestWorkshop(
        state,
        farmer,
        (tile) => idleWorkshop(tile) && !workshopInputHaulInProgress(state, tile.x, tile.z, farmer.id)
      );
    }
    if (chosen) {
      workshopHaulByFarmer.set(farmer.id, {
        tx: chosen.tile.x,
        tz: chosen.tile.z,
        targetType,
        itemId: carrying.itemId,
      });
      return {
        path: chosen.path,
        status: `Delivering ingredients to ${workshopName}`,
        task: makeTask(nowMs, {
          kind: "deliver_workshop_input",
          tx: chosen.tile.x,
          tz: chosen.tile.z,
          machineryId: targetType,
          itemId: carrying.itemId,
        }),
      };
    }
    const hub = nearestDropoff(state, farmer);
    if (!hub) return standHere(farmer, nowMs, "Returning ingredients", "deposit_warehouse");
    return {
      path: hub.path,
      status: "Returning ingredients to Warehouse",
      task: makeTask(nowMs, {
        kind: "deposit_warehouse",
        tx: hub.tile.x,
        tz: hub.tile.z,
        itemId: carrying.itemId,
      }),
    };
  }

  if (carrying.kind === "merchant_trade") {
    const cart = state.merchantCart;
    const itemName = HARVEST_ITEMS[carrying.itemId]?.name ?? "goods";
    if (cart && !cart.fulfilled && Number.isFinite(cart.x) && Number.isFinite(cart.z)) {
      const path = approachPath(state, farmer, cart.x, cart.z, true);
      if (path) {
        return {
          path,
          status: `Delivering ${itemName} to ${cart.traderName}`,
          task: makeTask(nowMs, {
            kind: "deliver_merchant_trade",
            tx: Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(cart.x))),
            tz: Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(cart.z))),
            itemId: carrying.itemId,
          }),
        };
      }
    }
    const hub = nearestDropoff(state, farmer);
    if (!hub) return standHere(farmer, nowMs, "Returning trade goods", "deposit_warehouse");
    return {
      path: hub.path,
      status: "Returning trade goods to Warehouse",
      task: makeTask(nowMs, {
        kind: "deposit_warehouse",
        tx: hub.tile.x,
        tz: hub.tile.z,
        itemId: carrying.itemId,
      }),
    };
  }

  return null;
}

function fishingBoothByWater(state: FarmState, x: number, z: number): boolean {
  for (let dz = -FISHING_BOOTH_WATER_RADIUS; dz <= FISHING_BOOTH_WATER_RADIUS; dz += 1) {
    for (let dx = -FISHING_BOOTH_WATER_RADIUS; dx <= FISHING_BOOTH_WATER_RADIUS; dx += 1) {
      const tile = getTile(state, x + dx, z + dz);
      if (tile?.ground === "water" && state.unlockedParcels.includes(tile.parcelId)) return true;
    }
  }
  return false;
}

function collectStatus(animal: AnimalInstance): string {
  switch (animal.species) {
    case "sheep":
      return "Collecting Wool";
    case "cow":
      return "Collecting Milk";
    case "chicken":
      return "Collecting Eggs";
    case "duck":
      return "Collecting Duck Eggs";
    case "pig":
      return "Collecting Truffles";
    case "goat":
      return "Collecting Goat Milk";
    case "goose":
      return "Collecting Goose Eggs";
    case "horse":
      return `Visiting ${animal.name}`;
  }
}

function pickWindmillHaul(state: FarmState, farmer: FarmerAgent, nowMs: number): CrewChoice | null {
  if (wheatRunInProgress(state) || harvestAvailable(state, "wheat", farmer.id) < 2) return null;
  const mill = nearestStructure(state, farmer, "windmill", (tile) => (tile.structure?.activeUntil ?? 0) <= nowMs);
  if (!mill) return null;
  const hub = nearestDropoff(state, farmer);
  if (!hub || coolingDown(farmer.id, "pickup_wheat_for_mill", hub.tile.x, hub.tile.z, nowMs)) return null;
  return {
    path: hub.path,
    status: "Fetching Wheat for Windmill",
    task: makeTask(nowMs, { kind: "pickup_wheat_for_mill", tx: hub.tile.x, tz: hub.tile.z }),
  };
}

function pickFishingBooth(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  nowMs: number
): CrewChoice | null {
  const booth = nearestStructure(
    state,
    farmer,
    "fishing_booth",
    (tile) => {
      const structure = tile.structure;
      if (!structure || structure.isPart || structure.type !== "fishing_booth") return false;
      if (tileHasPlan(state, tile.x, tile.z)) return false;
      if ((structure.activeUntil ?? 0) > nowMs) return false;
      if (nowMs - (structure.lastOperatedAt ?? 0) <= FISHING_BOOTH_GAP_MS) return false;
      if (coolingDown(farmer.id, "operate_machine", tile.x, tile.z, nowMs)) return false;
      return fishingBoothByWater(state, tile.x, tile.z);
    },
    claimed
  );
  if (!booth) return null;
  return {
    path: booth.path,
    status: "Fishing at Fishing Booth",
    task: makeTask(nowMs, {
      kind: "operate_machine",
      tx: booth.tile.x,
      tz: booth.tile.z,
      machineryId: "fishing_booth",
    }),
  };
}

function pickMerchantTrade(state: FarmState, farmer: FarmerAgent, nowMs: number): CrewChoice | null {
  const cart = state.merchantCart;
  if (!cart || !cart.tradeQueued || cart.fulfilled) return null;
  if (merchantHaulInProgress(state)) return null;
  if (harvestAvailable(state, cart.requestItem, farmer.id) < cart.requestQty) return null;
  const hub = nearestDropoff(state, farmer);
  if (!hub || coolingDown(farmer.id, "pickup_merchant_trade", hub.tile.x, hub.tile.z, nowMs)) return null;
  return {
    path: hub.path,
    status: `Packing trade for ${cart.traderName}`,
    task: makeTask(nowMs, {
      kind: "pickup_merchant_trade",
      tx: hub.tile.x,
      tz: hub.tile.z,
      itemId: cart.requestItem,
    }),
  };
}

function pickWorkshopCollect(state: FarmState, farmer: FarmerAgent, nowMs: number): CrewChoice | null {
  const spot = nearestWorkshop(state, farmer, (tile) => {
    if (tile.structure?.batchState !== "ready" || !tile.structure.batchOutput || tile.structure.line?.enabled) return false;
    if (!HARVEST_ITEMS[tile.structure.batchOutput]) return false;
    if (coolingDown(farmer.id, "collect_workshop_output", tile.x, tile.z, nowMs)) return false;
    return !state.farmers.some(
      (other) =>
        other.id !== farmer.id &&
        other.activeTask?.kind === "collect_workshop_output" &&
        other.activeTask.tx === tile.x &&
        other.activeTask.tz === tile.z
    );
  });
  const output = spot?.tile.structure?.batchOutput;
  const workshop = asWorkshop(spot?.tile.structure?.type);
  if (!spot || !output || !workshop) return null;
  return {
    path: spot.path,
    status: `Collecting ${HARVEST_ITEMS[output].name}`,
    task: makeTask(nowMs, {
      kind: "collect_workshop_output",
      tx: spot.tile.x,
      tz: spot.tile.z,
      machineryId: workshop,
      itemId: output,
    }),
  };
}

function pickWorkshopSupply(state: FarmState, farmer: FarmerAgent, nowMs: number): CrewChoice | null {
  const spot = nearestWorkshop(state, farmer, (tile) => {
    const workshop = asWorkshop(tile.structure?.type);
    if (!workshop || tile.structure?.line?.enabled) return false;
    const batch = tile.structure?.batchState;
    if (batch && batch !== "idle") return false;
    if (workshopInputHaulInProgress(state, tile.x, tile.z, farmer.id)) return false;
    return ARTISAN_RECIPES[workshop].inputs.some((itemId) => harvestAvailable(state, itemId, farmer.id) >= 1);
  });
  const workshop = asWorkshop(spot?.tile.structure?.type);
  if (!spot || !workshop) return null;
  const itemId = ARTISAN_RECIPES[workshop].inputs.find((id) => harvestAvailable(state, id, farmer.id) >= 1);
  if (!itemId) return null;
  const hub = nearestDropoff(state, farmer);
  if (!hub || coolingDown(farmer.id, "pickup_workshop_input", hub.tile.x, hub.tile.z, nowMs)) return null;
  workshopHaulByFarmer.set(farmer.id, {
    tx: spot.tile.x,
    tz: spot.tile.z,
    targetType: workshop,
    itemId,
  });
  return {
    path: hub.path,
    status: `Fetching ingredients for ${MACHINERY_CATALOG[workshop].name}`,
    task: makeTask(nowMs, {
      kind: "pickup_workshop_input",
      tx: hub.tile.x,
      tz: hub.tile.z,
      machineryId: workshop,
      itemId,
    }),
  };
}

function pickHoneyCollect(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  nowMs: number
): CrewChoice | null {
  if (farmer.carrying) return null;
  const hive = nearestStructure(
    state,
    farmer,
    "beehive",
    (tile) => {
      const structure = tile.structure;
      if (!structure || structure.isPart || structure.type !== "beehive") return false;
      if ((structure.honeyProgress ?? 0) < 1) return false;
      return !coolingDown(farmer.id, "collect_honey", tile.x, tile.z, nowMs);
    },
    claimed
  );
  if (!hive) return null;
  return {
    path: hive.path,
    status: "Collecting varietal honey",
    task: makeTask(nowMs, {
      kind: "collect_honey",
      tx: hive.tile.x,
      tz: hive.tile.z,
      machineryId: "beehive",
      itemId: "honey",
    }),
  };
}

function pickCompostSpread(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  nowMs: number
): CrewChoice | null {
  if (farmer.carrying) return null;
  const bins: FarmTile[] = [];
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    const structure = tile.structure;
    if (!structure || structure.isPart || structure.type !== "compost_bin") continue;
    if ((structure.compostCharge ?? 0) < 0.5) continue;
    if (claimed.has(tileKey(tile.x, tile.z))) continue;
    bins.push(tile);
  }
  if (bins.length === 0) return null;

  const tired: FarmTile[] = [];
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (tile.ground !== "soil" || tile.structure) continue;
    if (claimed.has(tileKey(tile.x, tile.z))) continue;
    if (tileHasPlan(state, tile.x, tile.z)) continue;
    if ((tile.fertility ?? 0.72) >= 0.65) continue;
    if (coolingDown(farmer.id, "apply_compost", tile.x, tile.z, nowMs)) continue;
    tired.push(tile);
  }
  tired.sort((a, b) => {
    const fertility = (a.fertility ?? 0.72) - (b.fertility ?? 0.72);
    if (Math.abs(fertility) > 0.0001) return fertility;
    const da = Math.hypot(farmer.x - (a.x + 0.5), farmer.z - (a.z + 0.5));
    const db = Math.hypot(farmer.x - (b.x + 0.5), farmer.z - (b.z + 0.5));
    return da - db;
  });

  const limit = Math.min(tired.length, PATH_ATTEMPTS);
  for (let i = 0; i < limit; i += 1) {
    const soil = tired[i];
    if (!soil) continue;
    const path = approachPath(state, farmer, soil.x + 0.5, soil.z + 0.5, true);
    if (!path) continue;
    let bin = bins[0];
    if (!bin) return null;
    let best = Math.hypot(soil.x - bin.x, soil.z - bin.z);
    for (const candidate of bins) {
      const dist = Math.hypot(soil.x - candidate.x, soil.z - candidate.z);
      if (dist < best) {
        best = dist;
        bin = candidate;
      }
    }
    return {
      path,
      status: "Spreading Black Gold Compost",
      task: makeTask(nowMs, {
        kind: "apply_compost",
        tx: soil.x,
        tz: soil.z,
        sourceX: bin.x,
        sourceZ: bin.z,
      }),
    };
  }
  return null;
}

function pickBenchRest(state: FarmState, farmer: FarmerAgent, nowMs: number): CrewChoice | null {
  if ((farmer.mood ?? 70) >= 85) return null;
  const bench = nearestStructure(
    state,
    farmer,
    "bench",
    (tile) => !coolingDown(farmer.id, "rest_bench", tile.x, tile.z, nowMs)
  );
  if (!bench) return null;
  return {
    path: bench.path,
    status: "Resting by the bench",
    task: makeTask(nowMs, { kind: "rest_bench", tx: bench.tile.x, tz: bench.tile.z, machineryId: "bench" }),
  };
}

function pickMachine(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  nowMs: number
): CrewChoice | null {
  const milling = pickWindmillHaul(state, farmer, nowMs);
  if (milling) return milling;

  const sprinkler = nearestTile(state, farmer, claimed, (tile) => {
    const structure = tile.structure;
    return (
      structure?.type === "sprinkler" &&
      !structure.isPart &&
      isDitchFedTile(state, tile) &&
      (structure.charge ?? 0.5) < 0.35 &&
      (structure.activeUntil ?? 0) <= nowMs &&
      !coolingDown(farmer.id, "operate_machine", tile.x, tile.z, nowMs)
    );
  });
  if (sprinkler) {
    return {
      path: sprinkler.path,
      status: "Operating Brass Sprinkler",
      task: makeTask(nowMs, {
        kind: "operate_machine",
        tx: sprinkler.tile.x,
        tz: sprinkler.tile.z,
        machineryId: "sprinkler",
      }),
    };
  }

  const tower = nearestStructure(
    state,
    farmer,
    "water_tower",
    (tile) => {
      const structure = tile.structure;
      if (!structure || structure.isPart || structure.type !== "water_tower") return false;
      if (tileHasPlan(state, tile.x, tile.z)) return false;
      if (coolingDown(farmer.id, "operate_machine", tile.x, tile.z, nowMs)) return false;
      const low = (structure.charge ?? 1) < WATER_TOWER_TEND_CHARGE;
      const stale = nowMs - (structure.lastOperatedAt ?? 0) > TEND_GAP_MS;
      return low || stale;
    },
    claimed
  );
  if (tower) {
    return {
      path: tower.path,
      status: "Pumping the Water Tower",
      task: makeTask(nowMs, {
        kind: "operate_machine",
        tx: tower.tile.x,
        tz: tower.tile.z,
        machineryId: "water_tower",
      }),
    };
  }

  const greenhouse = nearestStructure(
    state,
    farmer,
    "greenhouse",
    (tile) => {
      const structure = tile.structure;
      if (!structure || structure.isPart || structure.type !== "greenhouse") return false;
      if (tileHasPlan(state, tile.x, tile.z)) return false;
      if (coolingDown(farmer.id, "operate_machine", tile.x, tile.z, nowMs)) return false;
      if ((structure.activeUntil ?? 0) > nowMs) return false;
      return nowMs - (structure.lastOperatedAt ?? 0) > TEND_GAP_MS;
    },
    claimed
  );
  if (greenhouse) {
    return {
      path: greenhouse.path,
      status: "Misting the Conservatory",
      task: makeTask(nowMs, {
        kind: "operate_machine",
        tx: greenhouse.tile.x,
        tz: greenhouse.tile.z,
        machineryId: "greenhouse",
      }),
    };
  }

  const guardian = nearestTile(state, farmer, claimed, (tile) => {
    const structure = tile.structure;
    if (!structure || structure.isPart || !GUARDIAN_TYPES.has(structure.type)) return false;
    if ((structure.activeUntil ?? 0) > nowMs) return false;
    if (coolingDown(farmer.id, "operate_machine", tile.x, tile.z, nowMs)) return false;
    return nowMs - (structure.lastOperatedAt ?? 0) > TEND_GAP_MS;
  });
  if (guardian?.tile.structure && GUARDIAN_TYPES.has(guardian.tile.structure.type)) {
    const machineryId = guardian.tile.structure.type as MachineryId;
    return {
      path: guardian.path,
      status: `Tending ${MACHINERY_CATALOG[machineryId].name}`,
      task: makeTask(nowMs, {
        kind: "operate_machine",
        tx: guardian.tile.x,
        tz: guardian.tile.z,
        machineryId,
      }),
    };
  }

  const timeOfDay = state.clock.timeOfDay;
  const dusk = timeOfDay >= 0.78 || timeOfDay < 0.22;
  if (dusk) {
    const lantern = nearestTile(state, farmer, claimed, (tile) => {
      const structure = tile.structure;
      return (
        structure?.type === "lantern" &&
        !structure.isPart &&
        (structure.activeUntil ?? 0) <= nowMs &&
        !coolingDown(farmer.id, "operate_machine", tile.x, tile.z, nowMs)
      );
    });
    if (lantern) {
      return {
        path: lantern.path,
        status: "Lighting Post Lantern",
        task: makeTask(nowMs, {
          kind: "operate_machine",
          tx: lantern.tile.x,
          tz: lantern.tile.z,
          machineryId: "lantern",
        }),
      };
    }
  }

  return pickFishingBooth(state, farmer, claimed, nowMs);
}

function firstChoice(steps: Array<() => CrewChoice | null>): CrewChoice | null {
  for (const step of steps) {
    const choice = step();
    if (choice) return choice;
  }
  return null;
}

function pickChore(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  options: { preferredCropId: CropId; preferredFishSpecies: FishSpecies; isVisiting: boolean; nowMs: number }
): CrewChoice | null {
  const { preferredCropId, preferredFishSpecies, isVisiting, nowMs } = options;

  // On the tractor, harvests fill its hopper — keep driving the field instead of
  // hopping off for a Warehouse walk after every couple of rows.
  const load = farmer.carrying;
  const hopperRun =
    !isVisiting &&
    farmer.ridingTractor &&
    load?.kind === "harvest" &&
    !load.isGiant &&
    load.quantity < TRACTOR_HOPPER &&
    tractorJobCount(state) > 0;
  if (!hopperRun) {
    const delivery = pickDelivery(state, farmer, claimed, nowMs);
    if (delivery) return delivery;
  }

  /** The open-field job a mounted driver would take next, if the tractor can actually drive it. */
  const mountedJob = (): CrewChoice | null => {
    const mounted = firstChoice([
      () => tryPlans(true),
      tryHarvest,
      tryWater,
      tryPlant,
      trySpray,
    ]);
    if (
      mounted &&
      tractorStaysForTask(state, mounted.task) &&
      pathFitsTractor(state, mounted.path, mounted.task.kind === "harvest")
    ) {
      return mounted;
    }
    return null;
  };
  /** Board only when, seated on the pad, the driver would really have a drivable job — no 1-second rides. */
  const tryTractor = (): CrewChoice | null => {
    const boarding = tractorBoardingChoice(state, farmer, claimed, nowMs);
    if (!boarding) return null;
    const saved = { x: farmer.x, z: farmer.z, riding: farmer.ridingTractor };
    farmer.x = boarding.task.tx + 0.5;
    farmer.z = boarding.task.tz + 0.5;
    farmer.ridingTractor = true;
    let firstJob: CrewChoice | null = null;
    try {
      firstJob = mountedJob();
    } finally {
      farmer.x = saved.x;
      farmer.z = saved.z;
      farmer.ridingTractor = saved.riding;
    }
    return firstJob ? boarding : null;
  };
  const tryPlans = (fieldOnly: boolean) =>
    pickPlan(
      state,
      farmer,
      claimed,
      nowMs,
      preferredFishSpecies,
      fieldOnly ? (plan) => isFieldTaskKind(plan.kind) : undefined
    );
  const trySpray = (): CrewChoice | null => {
    if (state.coins < SPRAY_COST + committedCost(state, "spray")) return null;
    const pest = nearestTile(
      state,
      farmer,
      claimed,
      (tile) => tile.pest !== null && !coolingDown(farmer.id, "spray", tile.x, tile.z, nowMs),
      false,
      livingRank(state, farmer, "fields")
    );
    if (!pest) return null;
    const cropName = pest.tile.crop ? CROP_CATALOG[pest.tile.crop.id].name : "the patch";
    return {
      path: pest.path,
      status: `Clearing pests on ${cropName}`,
      task: makeTask(nowMs, { kind: "spray", tx: pest.tile.x, tz: pest.tile.z }),
    };
  };
  const tryFence = (): CrewChoice | null => {
    if (state.coins < FENCE_REPAIR_COST + committedCost(state, "fence")) return null;
    const fence = nearestTile(
      state,
      farmer,
      claimed,
      (tile) =>
        tile.structure?.type === "fence" &&
        tile.structure.damaged === true &&
        !coolingDown(farmer.id, "fence", tile.x, tile.z, nowMs),
      false,
      livingRank(state, farmer, "upkeep")
    );
    if (!fence) return null;
    return {
      path: fence.path,
      status: "Repairing the fence",
      task: makeTask(nowMs, { kind: "fence", tx: fence.tile.x, tz: fence.tile.z }),
    };
  };
  const tryEscape = (): CrewChoice | null => {
    const escaped = nearestAnimal(
      state,
      farmer,
      claimed,
      (animal) =>
        animal.escaped &&
        animal.state !== "following_farmer" &&
        !coolingDown(farmer.id, "herd", Math.floor(animal.x), Math.floor(animal.z), nowMs, animal.id),
      livingRank(state, farmer, "herd")
    );
    if (!escaped) return null;
    return {
      path: escaped.path,
      status: `Herding ${escaped.animal.name} home`,
      task: makeTask(nowMs, {
        kind: "herd",
        tx: escaped.stand.tx,
        tz: escaped.stand.tz,
        animalId: escaped.animal.id,
      }),
    };
  };
  const tryFeed = (scope: "all" | "barn" | "pond"): CrewChoice | null => {
    const needed =
      scope === "barn"
        ? barnNeedsFeed(state, farmer, nowMs)
        : scope === "pond"
          ? pondNeedsFeed(state, farmer, nowMs)
          : herdNeedsFeed(state, farmer, nowMs);
    if ((state.inventory.feed ?? 0) <= 0 || !needed || feedRunInProgress(state)) return null;
    const hub = nearestDropoff(state, farmer);
    if (!hub || coolingDown(farmer.id, "pickup_feed", hub.tile.x, hub.tile.z, nowMs)) return null;
    return {
      path: hub.path,
      status: "Fetching feed from Warehouse",
      task: makeTask(nowMs, { kind: "pickup_feed", tx: hub.tile.x, tz: hub.tile.z }),
    };
  };
  const tryHarvest = (): CrewChoice | null => {
    const ripe = nearestTile(
      state,
      farmer,
      claimed,
      (tile) => (tile.crop?.growth ?? 0) >= 1 && !coolingDown(farmer.id, "harvest", tile.x, tile.z, nowMs),
      farmer.ridingTractor,
      livingRank(state, farmer, "fields", true)
    );
    if (!ripe?.tile.crop) return null;
    return {
      path: ripe.path,
      status: `Harvesting ${CROP_CATALOG[ripe.tile.crop.id].name}`,
      task: makeTask(nowMs, { kind: "harvest", tx: ripe.tile.x, tz: ripe.tile.z }),
    };
  };
  const tryFish = (): CrewChoice | null => {
    const matureFish = nearestTile(
      state,
      farmer,
      claimed,
      (tile) => !!tile.fish && tile.fish.growth >= 1 && !coolingDown(farmer.id, "harvest_fish", tile.x, tile.z, nowMs),
      false,
      livingRank(state, farmer, "pond")
    );
    if (!matureFish?.tile.fish) return null;
    return {
      path: matureFish.path,
      status: `Netting ${FISH_CATALOG[matureFish.tile.fish.species].name}`,
      task: makeTask(nowMs, {
        kind: "harvest_fish",
        tx: matureFish.tile.x,
        tz: matureFish.tile.z,
        fishSpecies: matureFish.tile.fish.species,
      }),
    };
  };
  const tryStockAssigned = (): CrewChoice | null => {
    const open = nearestTile(state, farmer, claimed, (tile) => {
      if (tile.ground !== "water" || tile.fish) return false;
      const species = tile.plannedFish;
      if (!species || !FISH_CATALOG[species]) return false;
      if (coolingDown(farmer.id, "stock_fish", tile.x, tile.z, nowMs)) return false;
      const have = state.inventory.fishFry?.[species] ?? 0;
      return have > 0 || state.coins >= FISH_CATALOG[species].fryCost;
    }, false, livingRank(state, farmer, "pond"));
    if (!open?.tile.plannedFish) return null;
    const species = open.tile.plannedFish;
    return {
      path: open.path,
      status: `Stocking ${FISH_CATALOG[species].name}`,
      task: makeTask(nowMs, {
        kind: "stock_fish",
        tx: open.tile.x,
        tz: open.tile.z,
        fishSpecies: species,
      }),
    };
  };
  const tryProduct = (): CrewChoice | null => {
    const product = nearestAnimal(
      state,
      farmer,
      claimed,
      (animal) =>
        !isBaby(animal) &&
        !!ANIMAL_CATALOG[animal.species].productId &&
        animal.productReady &&
        !coolingDown(farmer.id, "pet_animal", Math.floor(animal.x), Math.floor(animal.z), nowMs, animal.id),
      livingRank(state, farmer, "herd")
    );
    if (!product) return null;
    return {
      path: product.path,
      status: collectStatus(product.animal),
      task: makeTask(nowMs, {
        kind: "pet_animal",
        tx: product.stand.tx,
        tz: product.stand.tz,
        animalId: product.animal.id,
      }),
    };
  };
  const tryDouse = (): CrewChoice | null => {
    const ember = nearestTile(state, farmer, claimed, (tile) => {
      if (tile.onFire !== true || tile.ground === "water") return false;
      return !coolingDown(farmer.id, "douse_fire", tile.x, tile.z, nowMs);
    });
    if (!ember) return null;
    const water = nearestDouseWater(state, farmer, ember.tile);
    if (!water) return null;
    const task = makeTask(nowMs, { kind: "douse_fire", tx: ember.tile.x, tz: ember.tile.z });
    douseSourceByTask.set(task.id, water.source);
    const alreadyThere = besideDouseWater(state, farmer, task);
    if (alreadyThere) douseBucketReady.add(`${farmer.id}:${task.id}`);
    return {
      path: alreadyThere ? ember.path : water.path,
      status: alreadyThere ? "Dousing brushfire" : "Drawing water for the brushfire",
      task,
    };
  };
  const tryClearDitch = (): CrewChoice | null => {
    const spot = nearestTile(
      state,
      farmer,
      claimed,
      (tile) =>
        tile.hasDitch === true &&
        tile.ditchClogged === true &&
        !coolingDown(farmer.id, "clear_ditch", tile.x, tile.z, nowMs),
      false,
      livingRank(state, farmer, "upkeep")
    );
    if (!spot) return null;
    return {
      path: spot.path,
      status: "Clearing irrigation ditch",
      task: makeTask(nowMs, { kind: "clear_ditch", tx: spot.tile.x, tz: spot.tile.z }),
    };
  };
  const tryTrimHedgerow = (): CrewChoice | null => {
    const spot = nearestTile(
      state,
      farmer,
      claimed,
      (tile) =>
        tile.structure?.type === "hedgerow" &&
        tile.structure.overgrown === true &&
        !coolingDown(farmer.id, "trim_hedgerow", tile.x, tile.z, nowMs),
      false,
      livingRank(state, farmer, "upkeep")
    );
    if (!spot) return null;
    return {
      path: spot.path,
      status: "Trimming hedgerow",
      task: makeTask(nowMs, { kind: "trim_hedgerow", tx: spot.tile.x, tz: spot.tile.z }),
    };
  };
  const tryClearWeeds = (): CrewChoice | null => {
    const spot = nearestTile(
      state,
      farmer,
      claimed,
      (tile) => isClearableWeedTile(state, tile) && !coolingDown(farmer.id, "clear_weeds", tile.x, tile.z, nowMs),
      false,
      livingRank(state, farmer, "fields")
    );
    if (!spot) return null;
    return {
      path: spot.path,
      status: "Clearing weeds",
      task: makeTask(nowMs, { kind: "clear_weeds", tx: spot.tile.x, tz: spot.tile.z }),
    };
  };
  const tryWater = (): CrewChoice | null => {
    const thirsty = nearestTile(state, farmer, claimed, (tile) => {
      if (coolingDown(farmer.id, "water", tile.x, tile.z, nowMs)) return false;
      return cropWorthWatering(state, tile);
    }, false, livingRank(state, farmer, "fields"));
    if (!thirsty?.tile.crop) return null;
    return {
      path: thirsty.path,
      status: `Watering ${CROP_CATALOG[thirsty.tile.crop.id].name}`,
      task: makeTask(nowMs, { kind: "water", tx: thirsty.tile.x, tz: thirsty.tile.z }),
    };
  };
  /** Beds the player explicitly assigned to a crop (not "anything") — sow these before leanings / machines. */
  const tryPlantAssigned = (): CrewChoice | null => {
    const soil = nearestTile(
      state,
      farmer,
      claimed,
      (tile) => {
        const plan = tile.plannedCrop;
        if (!plan || plan === "anything") return false;
        // Blueprint markers (demolish / till / …) own the tile — freestyle plant would thrash invalid.
        if (tileHasPlan(state, tile.x, tile.z)) return false;
        return (
          tile.ground === "soil" &&
          !tile.crop &&
          !tile.structure &&
          !tile.pest &&
          !coolingDown(farmer.id, "plant", tile.x, tile.z, nowMs) &&
          plantableSeed(state, tile, preferredCropId) !== null
        );
      },
      false,
      livingRank(state, farmer, "fields")
    );
    const seed = soil ? plantableSeed(state, soil.tile, preferredCropId) : null;
    if (!soil || !seed) return null;
    return {
      path: soil.path,
      status: `Planting ${CROP_CATALOG[seed].name}`,
      task: makeTask(nowMs, { kind: "plant", tx: soil.tile.x, tz: soil.tile.z, cropId: seed }),
    };
  };
  /** Till grass the Field tool already marked with a crop plan, so sowing can follow. */
  const tryTillAssigned = (): CrewChoice | null =>
    pickPlan(state, farmer, claimed, nowMs, preferredFishSpecies, (plan) => {
      if (plan.kind !== "till") return false;
      const tile = getTile(state, plan.x, plan.z);
      return !!tile?.plannedCrop && tile.plannedCrop !== "anything";
    });
  const tryPlant = (): CrewChoice | null => {
    const soil = nearestTile(
      state,
      farmer,
      claimed,
      (tile) =>
        tile.ground === "soil" &&
        !tile.crop &&
        !tile.structure &&
        !tile.pest &&
        !tileHasPlan(state, tile.x, tile.z) &&
        !coolingDown(farmer.id, "plant", tile.x, tile.z, nowMs) &&
        plantableSeed(state, tile, preferredCropId) !== null,
      false,
      livingRank(state, farmer, "fields")
    );
    const seed = soil ? plantableSeed(state, soil.tile, preferredCropId) : null;
    if (!soil || !seed) return null;
    return {
      path: soil.path,
      status: `Planting ${CROP_CATALOG[seed].name}`,
      task: makeTask(nowMs, { kind: "plant", tx: soil.tile.x, tz: soil.tile.z, cropId: seed }),
    };
  };
  const tryPet = (): CrewChoice | null => {
    const affectionate = nearestAnimal(
      state,
      farmer,
      claimed,
      (animal) =>
        nowMs - animal.lastPetAt > PET_COOLDOWN_MS &&
        !coolingDown(farmer.id, "pet_animal", Math.floor(animal.x), Math.floor(animal.z), nowMs, animal.id),
      livingRank(state, farmer, "herd")
    );
    if (!affectionate) return null;
    return {
      path: affectionate.path,
      status: isBaby(affectionate.animal) ? `Petting baby ${affectionate.animal.name}` : `Petting ${affectionate.animal.name}`,
      task: makeTask(nowMs, {
        kind: "pet_animal",
        tx: affectionate.stand.tx,
        tz: affectionate.stand.tz,
        animalId: affectionate.animal.id,
      }),
    };
  };

  // While aboard, only take open-field work the tractor can keep — never board→pet→dismount loops.
  if (!isVisiting && farmer.ridingTractor) {
    const mounted = mountedJob();
    if (mounted) {
      clearTractorIdle(state, farmer);
      return mounted;
    }
    // Sustained runs: wait at the headland a few seconds when more rows are about to ripen.
    if (holdTractorSeat(state, farmer, nowMs, tractorWorkSoon(state, claimed))) {
      heldOnTractor.add(farmer);
      return null;
    }
    // No more tractor-worthy jobs — park and continue on foot this tick.
    dismountTractor(state, farmer, nowMs);
  }

  if (!isVisiting) {
    const douse = tryDouse();
    if (douse) return douse;

    // Thrill fallout (pest raid, crow flock, fox scare) outranks leanings & trades:
    // spray the swarm, mend the knocked post, bring bolted animals home.
    if (thrillRunning(state, nowMs)) {
      const fallout = firstChoice([trySpray, tryFence, tryEscape]);
      if (fallout) return fallout;
    }

    // Living Meadow: a storm is about to break — bring the ripe crops in first.
    if (prioritiseHarvest(state, nowMs)) {
      const rush = tryHarvest();
      if (rush) {
        rush.status = `${rush.status} before the storm`;
        return rush;
      }
    }

    // Player-assigned field crops and pond fish outrank leanings & machine loops — otherwise
    // herd/artisan hands (and scarecrow tenders) never sow marked beds or restock marked ponds.
    const fieldAssign = firstChoice([tryTillAssigned, tryPlantAssigned, tryStockAssigned]);
    if (fieldAssign) return fieldAssign;

    const trade = pickMerchantTrade(state, farmer, nowMs);
    if (trade) return trade;

    // Living Meadow specializations: a specialist reaches for their trade first.
    const focus = specialistFocus(state, farmer);
    const specialist: Array<() => CrewChoice | null> =
      focus === "driver"
        ? [tryTractor]
        : focus === "handyman"
          ? [tryFence, tryClearDitch, tryTrimHedgerow, tryClearWeeds]
          : focus === "grower"
            ? [() => tryPlans(true), tryHarvest, tryWater, tryPlant]
            : focus === "herder"
              ? [tryEscape, () => tryFeed("barn"), tryProduct]
              : focus === "angler"
                ? [() => pickFishingBooth(state, farmer, claimed, nowMs), tryFish, tryStockAssigned]
                : focus === "artisan"
                  ? [() => pickWorkshopCollect(state, farmer, nowMs), () => pickWorkshopSupply(state, farmer, nowMs)]
                  : [];
    const special = firstChoice(specialist);
    if (special) return special;

    const leaning = farmer.leaning ?? "balanced";
    const preferred: Array<() => CrewChoice | null> =
      leaning === "crops"
        ? [tryTractor, () => tryPlans(true), tryHarvest, tryWater, () => pickCompostSpread(state, farmer, claimed, nowMs), tryPlant, tryClearWeeds]
        : leaning === "herd"
          ? [tryEscape, () => tryFeed("barn"), tryProduct, tryPet]
          : leaning === "pond"
            ? [() => pickFishingBooth(state, farmer, claimed, nowMs), tryFish, tryStockAssigned, () => tryFeed("pond")]
            : leaning === "artisan"
              ? [
                  () => pickWorkshopCollect(state, farmer, nowMs),
                  () => pickHoneyCollect(state, farmer, claimed, nowMs),
                  () => pickWorkshopSupply(state, farmer, nowMs),
                  () => pickWindmillHaul(state, farmer, nowMs),
                ]
              : [];
    const favored = firstChoice(preferred);
    if (favored) return favored;

    // Board only when the next useful work is open-field — after deliveries/leaning, before blueprints.
    const boarding = tryTractor();
    if (boarding) return boarding;
  }

  const blueprint = tryPlans(false);
  if (blueprint) return blueprint;

  if (isVisiting) {
    const thirsty = nearestTile(state, farmer, claimed, (tile) => cropWorthWatering(state, tile));
    if (thirsty?.tile.crop) {
      const name = CROP_CATALOG[thirsty.tile.crop.id].name;
      return {
        path: thirsty.path,
        status: `Watering ${name}`,
        task: makeTask(nowMs, { kind: "water", tx: thirsty.tile.x, tz: thirsty.tile.z }),
      };
    }
    const pet = nearestAnimal(state, farmer, claimed, (animal) => nowMs - animal.lastPetAt > PET_COOLDOWN_MS);
    if (pet) {
      return {
        path: pet.path,
        status: isBaby(pet.animal) ? `Petting baby ${pet.animal.name}` : `Petting ${pet.animal.name}`,
        task: makeTask(nowMs, {
          kind: "pet_animal",
          tx: pet.stand.tx,
          tz: pet.stand.tz,
          animalId: pet.animal.id,
        }),
      };
    }
    return pickStroll(state, farmer, claimed, true, nowMs);
  }

  return firstChoice([
    tryDouse,
    trySpray,
    tryFence,
    tryClearDitch,
    tryTrimHedgerow,
    tryClearWeeds,
    tryEscape,
    () => tryFeed("all"),
    tryHarvest,
    tryFish,
    tryStockAssigned,
    tryPlantAssigned,
    tryPlant,
    tryWater,
    () => pickCompostSpread(state, farmer, claimed, nowMs),
    tryProduct,
    () => pickWorkshopCollect(state, farmer, nowMs),
    () => pickHoneyCollect(state, farmer, claimed, nowMs),
    () => pickMachine(state, farmer, claimed, nowMs),
    () => pickWorkshopSupply(state, farmer, nowMs),
    tryPet,
    () => pickBenchRest(state, farmer, nowMs),
    () => pickStroll(state, farmer, claimed, false, nowMs),
  ]);
}

/** Is a thrilling world event (pest raid / crow flock / fox scare) running? */
function thrillRunning(state: FarmState, nowMs: number): boolean {
  const e = state.activeEvent;
  return !!e && isThrillEvent(e.type) && nowMs < e.endsAt;
}

/**
 * Cheap scan: is there work that should pull a farmer out of an idle stroll —
 * thrill fallout (pests, a loose post, bolted animals), a brushfire, weeds,
 * or an assigned pond waiting for its restock?
 */
function urgentChoreWaiting(state: FarmState, claimed: Set<string>): boolean {
  for (const a of state.animals ?? []) {
    if (a.escaped && a.state !== "following_farmer" && !claimed.has(animalKey(a.id))) return true;
  }
  const sprayOk = state.coins >= SPRAY_COST + committedCost(state, "spray");
  const fenceOk = state.coins >= FENCE_REPAIR_COST + committedCost(state, "fence");
  for (const t of state.tiles) {
    let urgent = false;
    if (t.onFire === true && t.ground !== "water") urgent = true;
    else if (sprayOk && t.pest) urgent = true;
    else if (fenceOk && t.structure?.type === "fence" && t.structure.damaged === true) urgent = true;
    else if (t.ground === "water" && !t.fish && t.plannedFish && FISH_CATALOG[t.plannedFish]) {
      urgent = (state.inventory.fishFry?.[t.plannedFish] ?? 0) > 0 || state.coins >= FISH_CATALOG[t.plannedFish].fryCost;
    } else if (!t.crop && !t.structure && (t.ground === "grass" || t.ground === "meadow_flower")) {
      urgent = isClearableWeedTile(state, t);
    }
    if (urgent && !claimed.has(tileKey(t.x, t.z))) return true;
  }
  return false;
}

/**
 * While a farmer strolls or takes a stroll pause, peek (throttled) for urgent
 * work. Only a real chore interrupts — never another stroll — so a farmer
 * whose only options are cooling down keeps strolling instead of thrashing.
 */
function urgentInterrupt(
  state: FarmState,
  farmer: FarmerAgent,
  claimed: Set<string>,
  options: FarmerCrewOptions,
  nowMs: number,
  urgent: () => boolean
): CrewChoice | null {
  if (options.isVisiting) return null;
  const key = `${state.id}:${farmer.id}`;
  const due = urgentRecheckAt.get(key);
  // Unknown or stale (clock went backwards, e.g. a fresh test state) → check now.
  if (due !== undefined && nowMs < due && due - nowMs <= URGENT_RECHECK_MS) return null;
  urgentRecheckAt.set(key, nowMs + URGENT_RECHECK_MS);
  if (!urgent()) return null;
  const choice = pickChore(state, farmer, claimed, {
    preferredCropId: options.preferredCropId,
    preferredFishSpecies: options.preferredFishSpecies ?? "carp",
    isVisiting: false,
    nowMs,
  });
  heldOnTractor.delete(farmer);
  return choice && choice.task.kind !== "move" ? choice : null;
}

function claimChoice(
  state: FarmState,
  farmer: FarmerAgent,
  choice: CrewChoice,
  claimed: Set<string>,
  nowMs = Date.now()
): boolean {
  abandonChoreMotion(farmer);
  parkBeforeFence(state, farmer, choice.task, choice.path, nowMs);
  const target = taskTarget(state, choice.task);
  // Empty path is only valid when already close enough to work; otherwise we'd thrash in place.
  if (choice.path.length === 0 && target && !farmerInReach(state, farmer, choice.task, target)) {
    rememberCooldown(farmer.id, choice.task, nowMs);
    farmer.restTimer = Math.max(farmer.restTimer, 0.75);
    farmer.status = "Finding another way…";
    farmer.moving = false;
    return false;
  }
  if (choice.plan) choice.plan.claimedByFarmerId = farmer.id;
  farmer.activeTask = choice.task;
  farmer.path = choice.path;
  farmer.status = choice.status;
  farmer.moving = choice.path.length > 0;
  rememberTask(claimed, choice.task);
  return true;
}

function gateSwingAway(farmerX: number, farmerZ: number, gx: number, gz: number): 1 | -1 {
  const dx = farmerX - (gx + 0.5);
  const dz = farmerZ - (gz + 0.5);
  const side = Math.abs(dx) >= Math.abs(dz) ? dx : dz;
  return side <= 0 ? 1 : -1;
}

function farmerEngagesGate(farmer: FarmerAgent, gx: number, gz: number): boolean {
  if (Math.floor(farmer.x) === gx && Math.floor(farmer.z) === gz) return true;
  const ahead = Math.min(2, farmer.path.length);
  for (let i = 0; i < ahead; i += 1) {
    const waypoint = farmer.path[i];
    if (waypoint && Math.floor(waypoint.x) === gx && Math.floor(waypoint.z) === gz) return true;
  }
  const toGateX = gx + 0.5 - farmer.x;
  const toGateZ = gz + 0.5 - farmer.z;
  const gateDist = Math.hypot(toGateX, toGateZ);
  const waypoint = farmer.path[0];
  if (!farmer.moving || !waypoint) return gateDist <= 0.35;
  const vx = waypoint.x - farmer.x;
  const vz = waypoint.z - farmer.z;
  const vlen = Math.hypot(vx, vz);
  if (vlen < 0.01 || gateDist < 0.01) return gateDist <= 0.35;
  const cos = (vx * toGateX + vz * toGateZ) / (vlen * gateDist);
  if (cos > 0.55) return true;
  return cos < -0.35 && gateDist <= 0.85;
}

/** Swing a closed gate aside as a farmer steps through. Pens stay sealed (`isOpen` is untouched). */
function sweepFarmerGates(
  state: FarmState,
  farmer: FarmerAgent,
  nowMs: number,
  onGatePass?: (x: number, z: number) => void
): void {
  const seen = new Set<number>();
  const consider = (tx: number, tz: number): void => {
    if (!inBounds(tx, tz)) return;
    const key = tz * WORLD_SIZE + tx;
    if (seen.has(key)) return;
    seen.add(key);
    const structure = getTile(state, tx, tz)?.structure;
    if (!structure || structure.type !== "gate" || structure.isOpen) return;
    const dist = Math.hypot(farmer.x - (tx + 0.5), farmer.z - (tz + 0.5));
    if (dist > GATE_PASS_REACH) return;
    if (!farmerEngagesGate(farmer, tx, tz)) return;
    if ((structure.passingOpenUntil ?? 0) > nowMs) return;
    structure.passingSwingDir = gateSwingAway(farmer.x, farmer.z, tx, tz);
    structure.passingOpenUntil = nowMs + GATE_PASS_HOLD_MS;
    onGatePass?.(tx, tz);
  };

  const fx = Math.floor(farmer.x);
  const fz = Math.floor(farmer.z);
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) consider(fx + dx, fz + dz);
  }
  const hops = Math.min(2, farmer.path.length);
  for (let i = 0; i < hops; i += 1) {
    const waypoint = farmer.path[i];
    if (!waypoint) continue;
    consider(Math.floor(waypoint.x), Math.floor(waypoint.z));
  }
}

/** Drivers told to keep their seat this frame (pickChore → stepFarmersCrew hand-off). */
const heldOnTractor = new WeakSet<FarmerAgent>();

/** More open-field work is about to appear: a crop nearly ripe or a field blueprint waiting. */
function tractorWorkSoon(state: FarmState, claimed: Set<string>): boolean {
  if (fieldPlansWaiting(state) > 0) return true;
  for (const tile of state.tiles) {
    const g = tile.crop?.growth ?? 0;
    if (g >= 0.9 && tile.enclosureId === null && !claimed.has(tileKey(tile.x, tile.z))) return true;
  }
  return false;
}

const BREAK_SPOTS: Record<CrewBreakKind, readonly string[]> = {
  rest: ["bench", "warehouse", "barn"],
  meal: ["warehouse", "bench", "barn"],
  shelter: ["barn", "coop", "warehouse", "greenhouse", "preserves_kitchen", "creamery", "smokehouse", "fishing_booth"],
};

const BREAK_LABEL: Record<CrewBreakKind, string> = {
  rest: "Heading off for a short break",
  meal: "Heading in for a midday meal",
  shelter: "Running for shelter from the storm",
};

function breakStatus(state: FarmState, farmer: FarmerAgent): string {
  const kind = state.living?.crew.members[farmer.id]?.breakKind ?? "rest";
  return kind === "meal" ? "Eating a midday meal" : kind === "shelter" ? "Sheltering from the storm" : "Resting for a moment";
}

/**
 * A rest, meal or shelter is due: walk to the nearest suitable spot (or rest
 * right here when there is nowhere to go). Shelter is skipped when no
 * building can be reached, so farmhands never freeze in the open.
 */
function planCrewBreak(state: FarmState, farmer: FarmerAgent, nowMs: number): CrewChoice | "rested" | null {
  const need = crewNeed(state, farmer, nowMs);
  if (!need) return null;
  let best: { tile: FarmTile; path: Array<{ x: number; z: number }> } | null = null;
  for (const type of BREAK_SPOTS[need]) {
    const spot = nearestStructure(state, farmer, type);
    if (spot && (!best || spot.path.length < best.path.length)) best = spot;
    if (best && best.path.length <= 2) break;
  }
  if (!best && need === "shelter") return null;
  beginBreak(state, farmer, need);
  const end = best && best.path.length > 0 ? best.path[best.path.length - 1] : null;
  if (!end) {
    const rest = arriveBreak(state, farmer, nowMs);
    farmer.restTimer = Math.max(farmer.restTimer, rest);
    farmer.moving = false;
    farmer.path = [];
    farmer.status = breakStatus(state, farmer);
    return "rested";
  }
  const task = makeTask(nowMs, { kind: "move", tx: Math.floor(end.x), tz: Math.floor(end.z) });
  task.id = `${BREAK_TASK_PREFIX}${task.id}`;
  return { path: best!.path, status: BREAK_LABEL[need], task };
}

function syncLeadFarmer(state: FarmState): void {
  const lead = state.farmers[0];
  if (!lead) return;
  const player = state.player;
  player.x = lead.x;
  player.z = lead.z;
  player.facing = lead.facing;
  player.moving = lead.moving;
  player.working = lead.working;
  player.workAnimTimer = lead.workAnimTimer;
  player.ridingTractor = lead.ridingTractor;
  player.autonomous = true;
  player.autonomousStatus = lead.status || "Tending the farm";
  player.activeTask = lead.activeTask;
  player.path = lead.path;
  player.controlMode = "mouse";
}

/**
 * Always-hands-off crew. Carried goods are delivered first, then blueprints,
 * then farm life (feed, harvest, machines). The lead farmer is mirrored onto the player.
 */
export function stepFarmersCrew(state: FarmState, options: FarmerCrewOptions): void {
  const farmers = state.farmers;
  if (!farmers || farmers.length === 0) return;
  if (!state.plans) state.plans = [];

  const dt = Number.isFinite(options.dtSeconds) ? Math.min(0.25, Math.max(0, options.dtSeconds)) : 0;
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : 0;

  releaseStalePlanClaims(state);
  reconcileWorkshopHauls(state);
  const claimed = buildClaimedKeys(state);
  let urgentCache: boolean | null = null;
  const urgent = () => (urgentCache ??= urgentChoreWaiting(state, claimed));

  for (const farmer of farmers) {
    const stepX = farmer.x;
    const stepZ = farmer.z;
    try {
    if (!Number.isFinite(farmer.workAnimTimer)) farmer.workAnimTimer = 0;
    if (!Number.isFinite(farmer.restTimer)) farmer.restTimer = 0;
    if (!Array.isArray(farmer.path)) farmer.path = [];

    farmer.workAnimTimer = Math.max(0, farmer.workAnimTimer - dt);
    farmer.working = farmer.workAnimTimer > 0;

    if (standingWhereTractorCannot(state, farmer)) dismountTractor(state, farmer, nowMs);
    unstickIfStranded(state, farmer);
    parkTractor(state, farmer, nowMs);
    syncHitch(state, farmer);

    // Idle strolls give way to urgent work (thrill fallout, weeds, assigned pond restocks).
    // A break walk only gives way to a brushfire.
    const breakWalk = isBreakTask(farmer.activeTask) && !state.tiles.some((t) => t.onFire === true);
    if (farmer.activeTask?.kind === "move" && !farmer.carrying && !breakWalk) {
      const nudge = urgentInterrupt(state, farmer, claimed, options, nowMs, urgent);
      if (nudge) {
        dropTask(state, farmer, claimed);
        urgentCache = null;
        if (claimChoice(state, farmer, nudge, claimed, nowMs)) pursue(state, farmer, dt, claimed, options.onExecuteTask, nowMs);
        continue;
      }
    }

    if (farmer.activeTask) {
      const outcome = pursue(state, farmer, dt, claimed, options.onExecuteTask, nowMs);
      if (outcome !== "dropped") continue;
      // Path/chore failure already set a rest beat — don't instantly swap jobs this frame.
      if (farmer.restTimer > 0) {
        farmer.moving = false;
        continue;
      }
    }

    const hauling = !!farmer.carrying;
    if (hauling && farmer.restTimer > 0.2) farmer.restTimer = 0.2;

    if (farmer.working && !hauling) {
      farmer.moving = false;
      continue;
    }

    if (farmer.restTimer > 0) {
      const onBreak = !options.isVisiting && isOnBreak(state, farmer, nowMs) && !state.tiles.some((t) => t.onFire === true);
      if (!hauling && !onBreak && hasOpenPlan(state, claimed) && farmer.restTimer > 0.3) farmer.restTimer = 0.3;
      if (!hauling && !onBreak && farmer.restTimer >= URGENT_REST_CUT_MIN) {
        const nudge = urgentInterrupt(state, farmer, claimed, options, nowMs, urgent);
        if (nudge) {
          farmer.restTimer = 0;
          urgentCache = null;
          if (claimChoice(state, farmer, nudge, claimed, nowMs)) pursue(state, farmer, dt, claimed, options.onExecuteTask, nowMs);
          continue;
        }
      }
      farmer.restTimer -= dt;
      if (farmer.restTimer > 0) {
        farmer.moving = false;
        continue;
      }
    }

    // Living Meadow: rests, midday meals and storm shelter come before the next chore.
    if (!options.isVisiting && !hauling) {
      const brk = planCrewBreak(state, farmer, nowMs);
      if (brk === "rested") continue;
      if (brk) {
        if (claimChoice(state, farmer, brk, claimed, nowMs)) pursue(state, farmer, dt, claimed, options.onExecuteTask, nowMs);
        else cancelBreak(state, farmer);
        continue;
      }
    }

    const choice = pickChore(state, farmer, claimed, {
      preferredCropId: options.preferredCropId,
      preferredFishSpecies: options.preferredFishSpecies ?? "carp",
      isVisiting: options.isVisiting,
      nowMs,
    });
    if (!choice) {
      farmer.moving = false;
      if (heldOnTractor.delete(farmer)) {
        // Sustained tractor run: wait at the headland for the next row to ripen.
        farmer.status = "Idling the tractor at the headland";
        farmer.restTimer = 1;
        continue;
      }
      farmer.status = options.isVisiting ? "Exploring neighbor's farm" : "Strolling the meadow";
      farmer.restTimer = strollRest();
      continue;
    }

    if (!claimChoice(state, farmer, choice, claimed, nowMs)) continue;
    pursue(state, farmer, dt, claimed, options.onExecuteTask, nowMs);
    } finally {
      if (Math.hypot(farmer.x - stepX, farmer.z - stepZ) > 1e-4) stampFootTraffic(state, farmer, dt);
      sweepFarmerGates(state, farmer, nowMs, options.onGatePass);
    }
  }

  syncLeadFarmer(state);
}
