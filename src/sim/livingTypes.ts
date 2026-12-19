/**
 * Living Meadow state: ecology, herd personalities & crew organisation.
 * Pure data + lazy, defensive (save-compatible) initialisation. No sim imports
 * beyond shared types so every other sim module can read it without cycles.
 */
import type { AnimalSpecies, FarmState, HarvestItemId } from "../lib/types";

export const LIVING_VERSION = 1;

/* ------------------------------------------------------------------ */
/* Ecology                                                             */
/* ------------------------------------------------------------------ */

export interface FoodChainPopulations {
  /** Beneficial meadow insects (ladybirds, beetles) — eat aphids, feed frogs. */
  insects: number;
  /** Bees, butterflies & hoverflies drawn by wildflowers. */
  pollinators: number;
  /** Pond frogs — eat insects and slugs. */
  frogs: number;
  /** Field mice — nibble stored grain when unchecked. */
  mice: number;
  /** Grass snakes — eat mice (and the odd frog). */
  snakes: number;
  /** Barn owls — hunt rodents at night, scare crows. */
  owls: number;
}

export interface PondHealth {
  /** 0..1 clarity & oxygen. */
  quality: number;
  /** 0..1 algae cover. */
  algae: number;
  /** 0..1 reeds & lily cover. */
  plants: number;
  /** Was the last ecology step an algae bloom? */
  bloom: boolean;
}

export interface Reservoir {
  id: string;
  name: string;
  /** Anchor water tile the player designated. */
  x: number;
  z: number;
  /** Tile indices of the pond body (bounded). */
  tiles: number[];
  /** 0..1 stored water. */
  level: number;
}

export interface Sluice {
  x: number;
  z: number;
  open: boolean;
}

export type IrrigationMode = "manual" | "auto";

export type PastureStatus = "lush" | "grazed" | "overgrazed" | "recovering";

export interface PastureRecord {
  enclosureId: number;
  status: PastureStatus;
  /** Average grazing wear (0..1) over the pen's grass. */
  wear: number;
  /** Animals per walkable tile. */
  density: number;
  /** Seconds the pen has been badly worn. */
  overgrazedSec: number;
  /** Clover reseed boost expires at this epoch ms. */
  cloverUntil?: number;
}

export interface EcologyState {
  pop: FoodChainPopulations;
  pond: PondHealth;
  /** 0..1 rolling biodiversity score. */
  biodiversity: number;
  /** 0..0.6 share of new pests the meadow's predators stop. */
  pestResistance: number;
  reservoirs: Reservoir[];
  sluices: Sluice[];
  irrigationMode: IrrigationMode;
  /** Pens keyed by enclosure id. */
  pastures: Record<string, PastureRecord>;
  /** Sparse soil compaction from overgrazing: tile index → 0..1. */
  compaction: Record<string, number>;
  /** Last ecology-wide notable message per key (epoch ms) to rate-limit notes. */
  notedAt: Record<string, number>;
}

/* ------------------------------------------------------------------ */
/* Herd personalities & relationships                                  */
/* ------------------------------------------------------------------ */

export type PersonalityId = "curious" | "naughty" | "shy" | "lazy" | "flocking" | "bold" | "gentle";

export interface AnimalBond {
  personality: PersonalityId;
  /** 0..100 how well the animal knows its farmers. */
  familiarity: number;
  /** Friend animal id → 0..100 affinity (at most 4 kept). */
  friends: Record<string, number>;
  favoriteSpot?: { x: number; z: number; score: number };
  /** Was a best friend within reach on the last herd step? */
  nearFriend?: boolean;
  /** Is the animal at (or beside) its favourite spot? */
  atFavorite?: boolean;
  /** Last cute behaviour line, shown in the inspector. */
  quirk?: string;
  quirkAt?: number;
}

export interface CompanionBond {
  /** 0..100 loyalty to `farmerId`. */
  loyalty: number;
  farmerId?: string;
}

export interface LineageRecord {
  id: string;
  name: string;
  species: AnimalSpecies;
  sex?: "male" | "female";
  generation: number;
  motherId?: string;
  fatherId?: string;
  parents?: [string, string];
  firstSeenAt: number;
  departedAt?: number;
}

export interface HerdState {
  animals: Record<string, AnimalBond>;
  companions: Record<string, CompanionBond>;
  lineage: Record<string, LineageRecord>;
}

/* ------------------------------------------------------------------ */
/* Crew                                                                */
/* ------------------------------------------------------------------ */

export type ZoneDuty = "fields" | "herd" | "pond" | "upkeep";

export const ZONE_DUTIES: readonly ZoneDuty[] = ["fields", "herd", "pond", "upkeep"];

export interface WorkZone {
  id: string;
  name: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  color: string;
  duties: ZoneDuty[];
  farmerIds: string[];
  /** When the zone has nothing left, may its hands help elsewhere? */
  allowOutside: boolean;
  createdAt: number;
}

export type Specialization = "none" | "grower" | "herder" | "angler" | "artisan" | "driver" | "handyman";

export const SPECIALIZATIONS: readonly Specialization[] = ["none", "grower", "herder", "angler", "artisan", "driver", "handyman"];

export type CrewBreakKind = "rest" | "meal" | "shelter";

export interface CrewMember {
  /** 0..100 stamina; low energy means a break. */
  energy: number;
  specialization: Specialization;
  /** Day count of the last midday meal. */
  lastMealDay: number;
  /** Chores finished since the last meal. */
  choresSinceMeal: number;
  breakKind?: CrewBreakKind;
  /** Break (or shelter) lasts until this epoch ms once the hand arrives. */
  breakUntil?: number;
  /** Break was requested and the hand is walking there. */
  breakPending?: boolean;
  /** Farmer id → 0..100 friendship. */
  friends: Record<string, number>;
  lastHarvest?: { x: number; z: number; at: number };
  /** Current sustained tractor run. */
  run?: { tiles: number; startedAt: number };
  /** Mounted with nothing to do since this epoch ms. */
  tractorIdleSince?: number;
  choresDone: number;
  /** Temporary supervisor loan to a zone. */
  loan?: { zoneId: string; until: number };
}

export type CrewWeatherMode = "clear" | "rain_soon" | "storm_soon" | "sheltering";

export interface CrewState {
  zones: WorkZone[];
  members: Record<string, CrewMember>;
  supervisorId: string | null;
  /** Pantry reserve: units the crew keeps back from workshops & merchant hauls (and eats at lunch). */
  reserve: Partial<Record<HarvestItemId, number>>;
  weatherMode: CrewWeatherMode;
  lastRebalanceAt: number;
}

/* ------------------------------------------------------------------ */
/* Root                                                                */
/* ------------------------------------------------------------------ */

export type LivingLogKind = "eco" | "water" | "herd" | "crew";

export interface LivingLogEntry {
  id: string;
  at: number;
  kind: LivingLogKind;
  text: string;
  tone: "info" | "success" | "warn";
}

export interface LivingStats {
  wildflowersSeeded: number;
  saplingsSprouted: number;
  pestsEaten: number;
  algaeBlooms: number;
  breaksTaken: number;
  mealsShared: number;
  tractorRuns: number;
  bestTractorRun: number;
  friendshipsFormed: number;
}

export interface LivingState {
  version: number;
  createdAt: number;
  lastTickAt: number;
  /** Seconds accumulated toward the next coarse ecology / herd / crew steps. */
  clocks: { eco: number; herd: number; crew: number };
  eco: EcologyState;
  herd: HerdState;
  crew: CrewState;
  log: LivingLogEntry[];
  stats: LivingStats;
}

/** Player commands handled by `applyLiving` (wrapped as `{ type: "living", command }`). */
export type LivingAction =
  | { kind: "designate_reservoir"; x: number; z: number }
  | { kind: "remove_reservoir"; id: string }
  | { kind: "place_sluice"; x: number; z: number }
  | { kind: "toggle_sluice"; x: number; z: number; open?: boolean }
  | { kind: "remove_sluice"; x: number; z: number }
  | { kind: "set_irrigation_mode"; mode: IrrigationMode }
  | { kind: "plant_pond_plants"; x: number; z: number }
  | { kind: "rake_algae" }
  | { kind: "plant_sapling"; x: number; z: number }
  | { kind: "sow_wildflowers"; x: number; z: number }
  | { kind: "reseed_pasture"; enclosureId: number }
  | { kind: "create_zone"; x0: number; z0: number; x1: number; z1: number; name?: string; duties?: ZoneDuty[] }
  | { kind: "update_zone"; zoneId: string; name?: string; duties?: ZoneDuty[]; allowOutside?: boolean }
  | { kind: "delete_zone"; zoneId: string }
  | { kind: "assign_zone"; zoneId: string; farmerId: string; assigned: boolean }
  | { kind: "set_specialization"; farmerId: string; specialization: Specialization }
  | { kind: "set_supervisor"; farmerId: string | null }
  | { kind: "set_reserve"; itemId: HarvestItemId; qty: number }
  | { kind: "call_break"; farmerId: string };

/* ------------------------------------------------------------------ */
/* Construction & save-compatible repair                               */
/* ------------------------------------------------------------------ */

export const MAX_LIVING_LOG = 24;
export const MAX_ZONES = 8;
export const MAX_SLUICES = 24;
export const MAX_RESERVOIRS = 4;
export const MAX_LINEAGE = 160;

const ZONE_COLORS = ["#c9772f", "#4f7d45", "#3d7aa6", "#9a5fa0", "#b8862f", "#a24b3c", "#5b8f8a", "#6d6a3a"];

export function zoneColor(i: number): string {
  return ZONE_COLORS[((i % ZONE_COLORS.length) + ZONE_COLORS.length) % ZONE_COLORS.length];
}

function num(v: unknown, fallback: number, lo = -Infinity, hi = Infinity): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return n < lo ? lo : n > hi ? hi : n;
}

function obj<T extends object>(v: unknown): T | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as T) : null;
}

export function createLivingState(nowMs: number): LivingState {
  return {
    version: LIVING_VERSION,
    createdAt: nowMs,
    lastTickAt: nowMs,
    clocks: { eco: 0, herd: 0, crew: 0 },
    eco: {
      pop: { insects: 24, pollinators: 10, frogs: 4, mice: 6, snakes: 1, owls: 1 },
      pond: { quality: 0.75, algae: 0.12, plants: 0.2, bloom: false },
      biodiversity: 0.35,
      pestResistance: 0.12,
      reservoirs: [],
      sluices: [],
      irrigationMode: "manual",
      pastures: {},
      compaction: {},
      notedAt: {},
    },
    herd: { animals: {}, companions: {}, lineage: {} },
    crew: { zones: [], members: {}, supervisorId: null, reserve: {}, weatherMode: "clear", lastRebalanceAt: nowMs },
    log: [],
    stats: {
      wildflowersSeeded: 0,
      saplingsSprouted: 0,
      pestsEaten: 0,
      algaeBlooms: 0,
      breaksTaken: 0,
      mealsShared: 0,
      tractorRuns: 0,
      bestTractorRun: 0,
      friendshipsFormed: 0,
    },
  };
}

/** Repair a loaded (possibly older, partial or hand-edited) living section in place. */
export function repairLivingState(raw: unknown, nowMs: number): LivingState {
  const fresh = createLivingState(nowMs);
  const src = obj<Partial<LivingState>>(raw);
  if (!src) return fresh;
  const out = src as LivingState;
  out.version = LIVING_VERSION;
  out.createdAt = num(src.createdAt, nowMs);
  out.lastTickAt = num(src.lastTickAt, nowMs);
  const clocks = obj<LivingState["clocks"]>(src.clocks);
  out.clocks = { eco: num(clocks?.eco, 0, 0, 3600), herd: num(clocks?.herd, 0, 0, 3600), crew: num(clocks?.crew, 0, 0, 3600) };

  const eco = obj<Partial<EcologyState>>(src.eco) ?? {};
  const pop = obj<Partial<FoodChainPopulations>>(eco.pop) ?? {};
  const pond = obj<Partial<PondHealth>>(eco.pond) ?? {};
  out.eco = {
    pop: {
      insects: num(pop.insects, fresh.eco.pop.insects, 0, 400),
      pollinators: num(pop.pollinators, fresh.eco.pop.pollinators, 0, 400),
      frogs: num(pop.frogs, fresh.eco.pop.frogs, 0, 200),
      mice: num(pop.mice, fresh.eco.pop.mice, 0, 200),
      snakes: num(pop.snakes, fresh.eco.pop.snakes, 0, 60),
      owls: num(pop.owls, fresh.eco.pop.owls, 0, 30),
    },
    pond: {
      quality: num(pond.quality, 0.75, 0, 1),
      algae: num(pond.algae, 0.12, 0, 1),
      plants: num(pond.plants, 0.2, 0, 1),
      bloom: pond.bloom === true,
    },
    biodiversity: num(eco.biodiversity, 0.35, 0, 1),
    pestResistance: num(eco.pestResistance, 0.12, 0, 0.6),
    reservoirs: (Array.isArray(eco.reservoirs) ? eco.reservoirs : [])
      .filter((r): r is Reservoir => !!obj(r) && typeof (r as Reservoir).id === "string")
      .slice(0, MAX_RESERVOIRS)
      .map((r, i) => ({
        id: r.id,
        name: typeof r.name === "string" && r.name ? r.name.slice(0, 32) : `Reservoir ${i + 1}`,
        x: Math.floor(num(r.x, 0)),
        z: Math.floor(num(r.z, 0)),
        tiles: Array.isArray(r.tiles) ? r.tiles.filter((t) => Number.isInteger(t)).slice(0, 256) : [],
        level: num(r.level, 0.6, 0, 1),
      })),
    sluices: (Array.isArray(eco.sluices) ? eco.sluices : [])
      .filter((s): s is Sluice => !!obj(s))
      .slice(0, MAX_SLUICES)
      .map((s) => ({ x: Math.floor(num(s.x, 0)), z: Math.floor(num(s.z, 0)), open: s.open !== false })),
    irrigationMode: eco.irrigationMode === "auto" ? "auto" : "manual",
    pastures: obj<Record<string, PastureRecord>>(eco.pastures) ?? {},
    compaction: obj<Record<string, number>>(eco.compaction) ?? {},
    notedAt: obj<Record<string, number>>(eco.notedAt) ?? {},
  };
  for (const [k, v] of Object.entries(out.eco.compaction)) {
    const n = num(v, 0, 0, 1);
    if (n <= 0.001) delete out.eco.compaction[k];
    else out.eco.compaction[k] = n;
  }

  const herd = obj<Partial<HerdState>>(src.herd) ?? {};
  out.herd = {
    animals: obj<Record<string, AnimalBond>>(herd.animals) ?? {},
    companions: obj<Record<string, CompanionBond>>(herd.companions) ?? {},
    lineage: obj<Record<string, LineageRecord>>(herd.lineage) ?? {},
  };
  for (const [id, b] of Object.entries(out.herd.animals)) {
    if (!obj(b)) {
      delete out.herd.animals[id];
      continue;
    }
    b.familiarity = num(b.familiarity, 10, 0, 100);
    b.friends = obj<Record<string, number>>(b.friends) ?? {};
    if (typeof b.personality !== "string") b.personality = "gentle";
  }
  for (const [id, b] of Object.entries(out.herd.companions)) {
    if (!obj(b)) delete out.herd.companions[id];
    else b.loyalty = num(b.loyalty, 0, 0, 100);
  }

  const crew = obj<Partial<CrewState>>(src.crew) ?? {};
  out.crew = {
    zones: (Array.isArray(crew.zones) ? crew.zones : [])
      .filter((z): z is WorkZone => !!obj(z) && typeof (z as WorkZone).id === "string")
      .slice(0, MAX_ZONES)
      .map((z, i) => ({
        id: z.id,
        name: typeof z.name === "string" && z.name ? z.name.slice(0, 32) : `Zone ${i + 1}`,
        x0: Math.floor(num(z.x0, 0)),
        z0: Math.floor(num(z.z0, 0)),
        x1: Math.floor(num(z.x1, 0)),
        z1: Math.floor(num(z.z1, 0)),
        color: typeof z.color === "string" ? z.color : zoneColor(i),
        duties: Array.isArray(z.duties) ? z.duties.filter((d) => ZONE_DUTIES.includes(d)) : ["fields"],
        farmerIds: Array.isArray(z.farmerIds) ? z.farmerIds.filter((f) => typeof f === "string") : [],
        allowOutside: z.allowOutside !== false,
        createdAt: num(z.createdAt, nowMs),
      })),
    members: obj<Record<string, CrewMember>>(crew.members) ?? {},
    supervisorId: typeof crew.supervisorId === "string" ? crew.supervisorId : null,
    reserve: obj<Partial<Record<HarvestItemId, number>>>(crew.reserve) ?? {},
    weatherMode: crew.weatherMode ?? "clear",
    lastRebalanceAt: num(crew.lastRebalanceAt, nowMs),
  };
  for (const [id, m] of Object.entries(out.crew.members)) {
    if (!obj(m)) {
      delete out.crew.members[id];
      continue;
    }
    m.energy = num(m.energy, 100, 0, 100);
    m.specialization = SPECIALIZATIONS.includes(m.specialization) ? m.specialization : "none";
    m.lastMealDay = num(m.lastMealDay, -1);
    m.choresSinceMeal = num(m.choresSinceMeal, 0, 0, 1000);
    m.choresDone = num(m.choresDone, 0, 0);
    m.friends = obj<Record<string, number>>(m.friends) ?? {};
  }

  out.log = (Array.isArray(src.log) ? src.log : []).filter((e) => !!obj(e) && typeof e.text === "string").slice(-MAX_LIVING_LOG);
  out.stats = { ...fresh.stats, ...(obj<Partial<LivingStats>>(src.stats) ?? {}) };
  return out;
}

const repaired = new WeakSet<object>();

/** Lazily create (or repair once per session) the farm's living state. */
export function ensureLiving(state: FarmState, nowMs: number): LivingState {
  const cur = state.living;
  if (cur && repaired.has(cur)) return cur;
  const fixed = repairLivingState(cur, nowMs);
  state.living = fixed;
  repaired.add(fixed);
  return fixed;
}

let logSeq = 0;

export function pushLivingLog(living: LivingState, kind: LivingLogKind, text: string, tone: LivingLogEntry["tone"], nowMs: number): void {
  logSeq = (logSeq + 1) % 1_000_000;
  living.log.push({ id: `lv-${Math.floor(nowMs)}-${logSeq}`, at: nowMs, kind, text, tone });
  if (living.log.length > MAX_LIVING_LOG) living.log.splice(0, living.log.length - MAX_LIVING_LOG);
}

/** Rate-limit helper keyed in `eco.notedAt`. Returns true (and stamps) when the key may speak again. */
export function mayNote(living: LivingState, key: string, windowMs: number, nowMs: number): boolean {
  const last = living.eco.notedAt[key];
  if (typeof last === "number" && nowMs - last >= 0 && nowMs - last < windowMs) return false;
  living.eco.notedAt[key] = nowMs;
  return true;
}

export function tileIdx(x: number, z: number, size: number): number {
  return z * size + x;
}
