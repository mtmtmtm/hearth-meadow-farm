import type { FarmState } from "../lib/types";
import { FISH_CATALOG } from "../lib/catalog";

/** Seconds for a full warehouse-feed boost (fedBoost = 1) to fade away. */
export const FISH_FED_BOOST_DECAY_SECONDS = 240;
/** Extra growth speed at a full fed boost (+60%). */
export const FISH_FED_GROWTH_BONUS = 0.6;

/**
 * Pond fish farming: stocked fry grow on unlocked water tiles, faster when
 * recently fed from the Warehouse and during rain. Mature fish (growth = 1)
 * wait patiently to be netted — they never die or escape.
 */
export function tickPondFish(state: FarmState, dtSeconds: number, nowMs: number): { fishGrown: number } {
  void nowMs;
  const out = { fishGrown: 0 };
  const dt = Math.max(0, dtSeconds);
  if (dt === 0) return out;

  const unlocked = new Set(state.unlockedParcels);
  const weather = state.clock.weather;
  const weatherMult = weather === "rain" ? 1.25 : weather === "storm" ? 1.15 : 1.0;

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
    const rate = (dt / Math.max(1, def.growSeconds)) * (1 + boost * FISH_FED_GROWTH_BONUS) * weatherMult;
    const next = Math.min(1, prev + rate);
    fish.growth = next;
    if (prev < 1 && next >= 1) out.fishGrown++;
  }
  return out;
}
