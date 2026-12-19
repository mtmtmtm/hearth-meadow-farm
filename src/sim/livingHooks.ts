/**
 * Read-only Living Meadow hooks used by the core sim modules (crops, fish,
 * animals, companions). They never create state: on a farm without a living
 * section every hook returns the neutral value, so legacy behaviour is exact.
 */
import type { AnimalInstance, FarmState } from "../lib/types";
import { WORLD_SIZE } from "../lib/types";
import type { LivingState } from "./livingTypes";

export function livingOf(state: FarmState): LivingState | undefined {
  const l = state.living;
  return l && typeof l === "object" && l.eco && l.herd && l.crew ? l : undefined;
}

/* ---------------- Irrigation ---------------- */

/** Is a closed sluice gate sitting on this ditch tile? */
export function isSluiceClosed(state: FarmState, x: number, z: number): boolean {
  const l = livingOf(state);
  if (!l || l.eco.sluices.length === 0) return false;
  for (const s of l.eco.sluices) if (s.x === x && s.z === z) return !s.open;
  return false;
}

/** Reservoir water below this level stops feeding ditches. */
export const RESERVOIR_DRY_LEVEL = 0.03;
/** Reservoir water at or above this level adds head pressure (reaches higher ditches). */
export const RESERVOIR_PRESSURE_LEVEL = 0.3;

/** Reservoir that owns this water tile, if any. */
export function reservoirAt(state: FarmState, x: number, z: number) {
  const l = livingOf(state);
  if (!l || l.eco.reservoirs.length === 0) return null;
  const idx = z * WORLD_SIZE + x;
  for (const r of l.eco.reservoirs) if (r.tiles.includes(idx)) return r;
  return null;
}

/** May this pond tile act as an irrigation intake? (A drained reservoir cannot.) */
export function isIntakeWater(state: FarmState, x: number, z: number): boolean {
  const r = reservoirAt(state, x, z);
  return !r || r.level > RESERVOIR_DRY_LEVEL;
}

/** Does this pond tile belong to a full-enough reservoir to pressurise its ditches? */
export function isPressurisedReservoir(state: FarmState, x: number, z: number): boolean {
  const r = reservoirAt(state, x, z);
  return !!r && r.level >= RESERVOIR_PRESSURE_LEVEL;
}

/* ---------------- Pests & pasture ---------------- */

/** Multiplier on new crop-pest spawns: a biodiverse meadow keeps pests in check. */
export function pestSpawnFactor(state: FarmState): number {
  const l = livingOf(state);
  if (!l) return 1;
  return Math.max(0.4, 1 - l.eco.pestResistance);
}

/** Multiplier on grass regrowth for a tile (compaction slows, clover speeds). */
export function grazeRecoveryFactor(state: FarmState, x: number, z: number, enclosureId: number | null): number {
  const l = livingOf(state);
  if (!l) return 1;
  const c = l.eco.compaction[String(z * WORLD_SIZE + x)] ?? 0;
  let f = 1 - 0.7 * Math.max(0, Math.min(1, c));
  if (enclosureId !== null) {
    const p = l.eco.pastures[String(enclosureId)];
    if (p?.cloverUntil && p.cloverUntil > (l.lastTickAt || 0)) f *= 2.5;
  }
  return f;
}

/* ---------------- Pond ---------------- */

/** Fish growth multiplier from pond water quality (neutral at 0.5 quality). */
export function pondGrowthFactor(state: FarmState): number {
  const l = livingOf(state);
  if (!l) return 1;
  const q = Math.max(0, Math.min(1, l.eco.pond.quality));
  return q >= 0.5 ? 1 + (q - 0.5) * 0.3 : 0.6 + q * 0.8;
}

/* ---------------- Herd ---------------- */

/** Extra happiness target for an animal from bonds, favourite spots and pasture health. */
export function herdMoodBonus(state: FarmState, a: AnimalInstance): number {
  const l = livingOf(state);
  if (!l) return 0;
  const b = l.herd.animals[a.id];
  let bonus = 0;
  if (b) {
    bonus += Math.min(6, b.familiarity / 15);
    if (b.nearFriend) bonus += 4;
    if (b.atFavorite) bonus += 3;
  }
  if (a.enclosureId !== null) {
    const p = l.eco.pastures[String(a.enclosureId)];
    if (p?.status === "overgrazed") bonus -= 6;
  }
  return bonus;
}

/** Product rate multiplier from familiarity & friendship. */
export function herdProductRate(state: FarmState, a: AnimalInstance): number {
  const l = livingOf(state);
  const b = l?.herd.animals[a.id];
  if (!b) return 1;
  let r = 1;
  if (b.familiarity >= 60) r *= 1.1;
  if (b.nearFriend) r *= 1.05;
  return r;
}

/** Bonded farmer a loyal dog prefers to shadow, with its loyalty. */
export function loyalDogFarmer(state: FarmState, companionId: string): { farmerId: string; loyalty: number } | null {
  const l = livingOf(state);
  const b = l?.herd.companions[companionId];
  if (!b || !b.farmerId || b.loyalty < 40) return null;
  if (!(state.farmers ?? []).some((f) => f.id === b.farmerId)) return null;
  return { farmerId: b.farmerId, loyalty: b.loyalty };
}
