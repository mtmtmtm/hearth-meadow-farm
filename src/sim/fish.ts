import { resolveStructureAnchor, type FarmState } from "../lib/types";
import { FISH_CATALOG, MACHINERY_CATALOG } from "../lib/catalog";
import { eventFishGrowthMultiplier } from "./events";
import { pondGrowthFactor } from "./livingHooks";

/** Seconds for a full warehouse-feed boost (fedBoost = 1) to fade away. */
export const FISH_FED_BOOST_DECAY_SECONDS = 240;
/** Extra growth speed at a full fed boost (+60%). */
export const FISH_FED_GROWTH_BONUS = 0.6;
/** Passive pond-fish growth near a Fishing Booth (+35%). */
export const FISHING_BOOTH_PASSIVE_GROWTH = 1.35;
/** Pond-fish growth near a Fishing Booth a farmer recently operated (+55%). */
export const FISHING_BOOTH_ACTIVE_GROWTH = 1.55;

interface BoothSpot {
  x: number;
  z: number;
  active: boolean;
}

/** Fishing Booths on unlocked land, flagged by whether a farmer is tending them. */
function collectBooths(state: FarmState, unlocked: Set<string>, nowMs: number): BoothSpot[] {
  const out: BoothSpot[] = [];
  for (const t of state.tiles) {
    const s = t.structure;
    if (s?.type !== "fishing_booth" || !unlocked.has(t.parcelId)) continue;
    const anchorStruct = resolveStructureAnchor(state, t.x, t.z)?.structure ?? s;
    out.push({ x: t.x, z: t.z, active: typeof anchorStruct.activeUntil === "number" && anchorStruct.activeUntil > nowMs });
  }
  return out;
}

/** Best Fishing Booth growth multiplier for a pond tile at (x,z) (1 when none is in range). */
export function fishingBoothMultiplier(state: FarmState, x: number, z: number, nowMs: number): number {
  return boothMultFor(collectBooths(state, new Set(state.unlockedParcels), nowMs), x, z);
}

function boothMultFor(booths: BoothSpot[], x: number, z: number): number {
  const r = MACHINERY_CATALOG.fishing_booth.radius;
  let best = 1;
  for (const b of booths) {
    if (Math.abs(b.x - x) > r || Math.abs(b.z - z) > r) continue;
    best = Math.max(best, b.active ? FISHING_BOOTH_ACTIVE_GROWTH : FISHING_BOOTH_PASSIVE_GROWTH);
    if (best >= FISHING_BOOTH_ACTIVE_GROWTH) break;
  }
  return best;
}

/**
 * Pond fish farming: stocked fry grow on unlocked water tiles, faster when
 * recently fed from the Warehouse, during rain, and near a Fishing Booth
 * (+35% passive, +55% while a farmer tends it), and under a Sunbreak Rainbow
 * (+40%). Mature fish (growth = 1)
 * wait patiently to be netted — they never die or escape.
 */
export function tickPondFish(state: FarmState, dtSeconds: number, nowMs: number): { fishGrown: number } {
  const out = { fishGrown: 0 };
  const dt = Math.max(0, dtSeconds);
  if (dt === 0) return out;

  const unlocked = new Set(state.unlockedParcels);
  const weather = state.clock.weather;
  const weatherMult = weather === "rain" ? 1.25 : weather === "storm" ? 1.15 : 1.0;
  const booths = collectBooths(state, unlocked, nowMs);
  // Sunbreak Rainbow (+40%). Splashing ducks aerate ponds via fedBoost (animals.ts).
  const eventMult = eventFishGrowthMultiplier(state, nowMs) * pondGrowthFactor(state);

  for (const tile of state.tiles) {
    const fish = tile.fish;
    if (!fish || tile.ground !== "water" || !unlocked.has(tile.parcelId)) continue;
    const def = FISH_CATALOG[fish.species];
    if (!def) continue;

    // Growth uses the boost level at the start of this step, then it fades.
    const boost = Math.max(0, Math.min(1, fish.fedBoost ?? 0));
    fish.fedBoost = Math.max(0, boost - dt / FISH_FED_BOOST_DECAY_SECONDS);

    const prev = Math.max(0, Math.min(1, fish.growth ?? 0));
    if (prev >= 1) {
      fish.growth = 1;
      continue;
    }
    const rate = (dt / Math.max(1, def.growSeconds)) * (1 + boost * FISH_FED_GROWTH_BONUS) * weatherMult *
      (booths.length > 0 ? boothMultFor(booths, tile.x, tile.z) : 1) * eventMult;
    const next = Math.min(1, prev + rate);
    fish.growth = next;
    if (prev < 1 && next >= 1) out.fishGrown++;
  }
  return out;
}
