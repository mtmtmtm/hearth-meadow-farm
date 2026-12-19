/**
 * Living Meadow — public entry point.
 *
 *  1. Living ecosystem (livingEcology.ts)
 *  2. Animal personalities & relationships (livingHerd.ts)
 *  3. Smarter farmers (livingCrew.ts + controls/playerController.ts hooks)
 *
 * Integration contract:
 *  - `tickLiving(state, dt, nowMs)` once per simulation step (real-time and
 *    chunked offline catch-up). Lazy-initialises `state.living`.
 *  - `applyLiving(state, action, nowMs)` for `{ type: "living", command }`.
 *  - `afterLivingAction(state, action, nowMs)` after any successful action.
 */
import type { ActionResult, FarmState, PlayerAction } from "../lib/types";
import { ANIMAL_CATALOG } from "../lib/catalog";
import {
  designateReservoir,
  ECO_MAX_STEP_SECONDS,
  ECO_STEP_SECONDS,
  placeSluice,
  plantPondPlants,
  plantSapling,
  rakeAlgae,
  removeReservoir,
  removeSluice,
  reseedPasture,
  sowWildflowers,
  stepEcology,
  toggleSluice,
} from "./livingEcology";
import { bondCompanion, bumpFamiliarity, HERD_STEP_SECONDS, mournAnimal, stepHerd } from "./livingHerd";
import {
  assignZone,
  callBreak,
  createZone,
  CREW_STEP_SECONDS,
  deleteZone,
  ensureMember,
  setReserve,
  setSpecialization,
  setSupervisor,
  stepCrew,
  updateZone,
} from "./livingCrew";
import { ensureLiving, pushLivingLog, type LivingAction, type LivingState } from "./livingTypes";

export type {
  AnimalBond,
  CompanionBond,
  CrewBreakKind,
  CrewMember,
  CrewState,
  CrewWeatherMode,
  EcologyState,
  FoodChainPopulations,
  HerdState,
  IrrigationMode,
  LineageRecord,
  LivingAction,
  LivingLogEntry,
  LivingState,
  PastureRecord,
  PersonalityId,
  PondHealth,
  Reservoir,
  Sluice,
  Specialization,
  WorkZone,
  ZoneDuty,
} from "./livingTypes";
export { ensureLiving } from "./livingTypes";

/** Longest crew/herd step folded into one call (keeps offline catch-up bounded). */
const MAX_FAST_STEP_SECONDS = 120;

/** Advance the living systems by `dtSeconds` ending at `nowMs`. Bounded & safe for offline chunks. */
export function tickLiving(state: FarmState, dtSeconds: number, nowMs: number): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0 || !Number.isFinite(nowMs)) return;
  if (!Array.isArray(state.tiles) || state.tiles.length === 0) return;
  const living = ensureLiving(state, nowMs);
  const dt = Math.min(dtSeconds, 3600);
  const c = living.clocks;

  c.crew += dt;
  if (c.crew >= CREW_STEP_SECONDS) {
    stepCrew(state, living, Math.min(c.crew, MAX_FAST_STEP_SECONDS), nowMs);
    c.crew = 0;
  }
  c.herd += dt;
  if (c.herd >= HERD_STEP_SECONDS) {
    stepHerd(state, living, Math.min(c.herd, MAX_FAST_STEP_SECONDS), nowMs);
    c.herd = 0;
  }
  c.eco += dt;
  if (c.eco >= ECO_STEP_SECONDS) {
    stepEcology(state, living, Math.min(c.eco, ECO_MAX_STEP_SECONDS), nowMs);
    c.eco = 0;
  }
  living.lastTickAt = nowMs;
}

function fail(message: string): ActionResult {
  return { ok: false, message, sound: "error" };
}

/** Handle a `{ type: "living", command }` player action. */
export function applyLiving(state: FarmState, action: LivingAction, nowMs: number): ActionResult {
  if (!action || typeof action !== "object" || typeof (action as { kind?: unknown }).kind !== "string") return fail("Unknown meadow command.");
  const living = ensureLiving(state, nowMs);
  const before = state.coins;
  const result = dispatch(state, living, action, nowMs);
  if (result.ok && result.coinsDelta === undefined && state.coins !== before) result.coinsDelta = state.coins - before;
  return result;
}

function dispatch(state: FarmState, living: LivingState, a: LivingAction, nowMs: number): ActionResult {
  switch (a.kind) {
    case "designate_reservoir":
      return designateReservoir(state, living, a.x, a.z, nowMs);
    case "remove_reservoir":
      return removeReservoir(living, a.id, nowMs);
    case "place_sluice":
      return placeSluice(state, living, a.x, a.z, nowMs);
    case "toggle_sluice":
      return toggleSluice(living, a.x, a.z, a.open, nowMs);
    case "remove_sluice":
      return removeSluice(living, a.x, a.z);
    case "set_irrigation_mode":
      if (a.mode !== "auto" && a.mode !== "manual") return fail("Unknown irrigation mode.");
      living.eco.irrigationMode = a.mode;
      pushLivingLog(living, "water", a.mode === "auto" ? "Sluices now open and close themselves with the weather." : "Sluices are back under your hand.", "info", nowMs);
      return { ok: true, message: a.mode === "auto" ? "Auto irrigation on: sluices follow rain and soil moisture." : "Manual irrigation: you control every sluice." };
    case "plant_pond_plants":
      return plantPondPlants(state, living, a.x, a.z, nowMs);
    case "rake_algae":
      return rakeAlgae(state, living, nowMs);
    case "plant_sapling":
      return plantSapling(state, living, a.x, a.z, nowMs);
    case "sow_wildflowers":
      return sowWildflowers(state, living, a.x, a.z, nowMs);
    case "reseed_pasture":
      return reseedPasture(state, living, a.enclosureId, nowMs);
    case "create_zone":
      return createZone(state, living, a, a.name, a.duties, nowMs);
    case "update_zone":
      return updateZone(living, a.zoneId, a);
    case "delete_zone":
      return deleteZone(living, a.zoneId, nowMs);
    case "assign_zone":
      return assignZone(state, living, a.zoneId, a.farmerId, a.assigned);
    case "set_specialization":
      return setSpecialization(state, living, a.farmerId, a.specialization, nowMs);
    case "set_supervisor":
      return setSupervisor(state, living, a.farmerId, nowMs);
    case "set_reserve":
      return setReserve(living, a.itemId, a.qty);
    case "call_break":
      return callBreak(state, living, a.farmerId);
    default:
      return fail("Unknown meadow command.");
  }
}

/**
 * Reactions to ordinary successful player actions: petting & feeding build
 * familiarity, petting dogs builds loyalty, selling an animal leaves its
 * friends missing it, new hires join the crew roster.
 */
export function afterLivingAction(state: FarmState, action: PlayerAction, nowMs: number): void {
  if (!action || action.type === "living") return;
  const living = state.living;
  if (!living) return;
  const l = ensureLiving(state, nowMs);
  switch (action.type) {
    case "interact_animal":
      bumpFamiliarity(l, action.animalId, 6);
      break;
    case "feed_animal":
      bumpFamiliarity(l, action.animalId, 4);
      break;
    case "visitor_pet":
      bumpFamiliarity(l, action.animalId, 1);
      break;
    case "pet_companion":
      bondCompanion(state, l, action.companionId, 8);
      break;
    case "sell_animal": {
      const rec = l.herd.lineage[action.animalId];
      if (rec) {
        rec.departedAt = nowMs;
        mournAnimal(state, l, action.animalId, rec.name, nowMs);
        pushLivingLog(l, "herd", `${rec.name} the ${ANIMAL_CATALOG[rec.species]?.name.toLowerCase() ?? "animal"} left for a new farm; the family tree remembers them.`, "info", nowMs);
      }
      delete l.herd.animals[action.animalId];
      break;
    }
    case "hire_farmer": {
      const f = state.farmers[state.farmers.length - 1];
      if (f) ensureMember(l, f);
      break;
    }
    case "herd_bell":
      for (const a of state.animals) if (a.state === "following_farmer") bumpFamiliarity(l, a.id, 0.5);
      break;
    default:
      break;
  }
}
