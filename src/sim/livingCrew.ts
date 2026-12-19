/**
 * Smarter farmers: player-drawn rectangular work zones with duties,
 * weather anticipation (storm harvest-in, sheltering), harvest routing,
 * sustained tractor runs, breaks & midday meals from a reserved pantry,
 * specializations, crew friendships and a supervisor who rebalances work.
 *
 * Every controller hook is neutral when the farm has no living section.
 * Imported by controls/playerController.ts — must not import it back.
 */
import type { FarmerAgent, FarmerSkillKey, FarmState, HarvestItemId, QueuedTask } from "../lib/types";
import { HARVEST_ITEMS } from "../lib/catalog";
import { clamp, pushFarmEvent } from "./weather";
import { livingOf } from "./livingHooks";
import { bumpFamiliarity } from "./livingHerd";
import {
  MAX_ZONES,
  mayNote,
  pushLivingLog,
  SPECIALIZATIONS,
  zoneColor,
  ZONE_DUTIES,
  type CrewBreakKind,
  type CrewMember,
  type CrewWeatherMode,
  type LivingState,
  type Specialization,
  type WorkZone,
  type ZoneDuty,
} from "./livingTypes";

export const CREW_STEP_SECONDS = 1;
/** Below this energy a farmhand downs tools for a rest. */
export const BREAK_ENERGY = 25;
/** Chores done since the last meal before a midday meal is due. */
export const MEAL_CHORES = 6;
export const LUNCH_START = 0.45;
export const LUNCH_END = 0.6;
export const REST_SECONDS = 20;
export const MEAL_SECONDS = 18;
export const SHELTER_SECONDS = 12;
export const SUPERVISOR_RADIUS = 7;
export const REBALANCE_MS = 30_000;
export const LOAN_MS = 90_000;
/** A finished tractor run of at least this many tiles is celebrated. */
export const TRACTOR_RUN_MIN = 6;

export const SPECIALIZATION_LABEL: Record<Specialization, string> = {
  none: "Generalist",
  grower: "Grower",
  herder: "Herder",
  angler: "Angler",
  artisan: "Artisan",
  driver: "Tractor driver",
  handyman: "Handyman",
};

export const SPECIALIZATION_BLURB: Record<Specialization, string> = {
  none: "Turns a hand to anything.",
  grower: "Fields first; +20% speed on crop chores.",
  herder: "Animals first; +20% speed with the herd.",
  angler: "Pond first; +20% speed with fish.",
  artisan: "Workshops first; +20% speed on artisan hauls.",
  driver: "Takes the tractor, stays aboard between rows; +15% mounted speed.",
  handyman: "Fences, ditches & hedges first; +30% speed on upkeep.",
};

export const DUTY_LABEL: Record<ZoneDuty, string> = {
  fields: "Fields",
  herd: "Herd",
  pond: "Pond",
  upkeep: "Upkeep",
};

const SPEC_SKILL: Partial<Record<Specialization, FarmerSkillKey>> = {
  grower: "crops",
  herder: "herd",
  angler: "pond",
  artisan: "artisan",
};

/** XP needed before a farmhand can take a specialization. */
export function specializationRequirement(spec: Specialization): string {
  if (spec === "none") return "Always available";
  if (spec === "driver") return "Crops skill 20";
  if (spec === "handyman") return "30 total skill";
  return `${spec === "grower" ? "Crops" : spec === "herder" ? "Herd" : spec === "angler" ? "Pond" : "Artisan"} skill 10`;
}

export function specializationUnlocked(farmer: FarmerAgent, spec: Specialization): boolean {
  const xp = farmer.xp ?? { crops: 0, herd: 0, pond: 0, artisan: 0 };
  if (spec === "none") return true;
  if (spec === "driver") return (xp.crops ?? 0) >= 20;
  if (spec === "handyman") return (xp.crops ?? 0) + (xp.herd ?? 0) + (xp.pond ?? 0) + (xp.artisan ?? 0) >= 30;
  const skill = SPEC_SKILL[spec];
  return !!skill && (xp[skill] ?? 0) >= 10;
}

/* ------------------------------------------------------------------ */
/* Duties                                                              */
/* ------------------------------------------------------------------ */

const DUTY_OF_KIND: Partial<Record<QueuedTask["kind"], ZoneDuty>> = {
  till: "fields",
  plant: "fields",
  water: "fields",
  harvest: "fields",
  spray: "fields",
  clear_weeds: "fields",
  apply_compost: "fields",
  herd: "herd",
  feed_animal: "herd",
  pet_animal: "herd",
  fill_trough: "herd",
  harvest_fish: "pond",
  stock_fish: "pond",
  feed_fish: "pond",
  fence: "upkeep",
  clear_ditch: "upkeep",
  trim_hedgerow: "upkeep",
  douse_fire: "upkeep",
  hedgerow: "upkeep",
};

export function dutyOfTask(kind: QueuedTask["kind"]): ZoneDuty | null {
  return DUTY_OF_KIND[kind] ?? null;
}

export function inZone(z: WorkZone, x: number, zz: number): boolean {
  return x >= z.x0 && x <= z.x1 && zz >= z.z0 && zz <= z.z1;
}

function zonesFor(l: LivingState, farmerId: string, nowMs?: number): WorkZone[] {
  const m = l.crew.members[farmerId];
  const loanId = m?.loan && (nowMs === undefined || m.loan.until > nowMs) ? m.loan.zoneId : null;
  return l.crew.zones.filter((z) => z.farmerIds.includes(farmerId) || z.id === loanId);
}

/**
 * Ranking bias for a farmer considering a chore of `duty` on tile (x, z):
 * 0 = their patch, a large number = outside their zone (help only if idle),
 * Infinity = not allowed. Farmers without a zone keep away from tiles other
 * hands are responsible for.
 */
export function zoneBias(state: FarmState, farmer: FarmerAgent, duty: ZoneDuty, x: number, z: number): number {
  const l = livingOf(state);
  if (!l || l.crew.zones.length === 0) return 0;
  const mine = zonesFor(l, farmer.id, l.lastTickAt).filter((zone) => zone.duties.includes(duty));
  if (mine.length > 0) {
    if (mine.some((zone) => inZone(zone, x, z))) return 0;
    return mine.some((zone) => zone.allowOutside) ? 1000 : Infinity;
  }
  for (const zone of l.crew.zones) {
    if (zone.farmerIds.length > 0 && zone.duties.includes(duty) && inZone(zone, x, z)) return 8;
  }
  return 0;
}

/** Sweep a bed row by row: prefer ripe tiles touching the last one harvested. */
export function harvestBias(state: FarmState, farmer: FarmerAgent, x: number, z: number): number {
  const l = livingOf(state);
  const last = l?.crew.members[farmer.id]?.lastHarvest;
  if (!last) return 0;
  const dx = Math.abs(last.x - x);
  const dz = Math.abs(last.z - z);
  if (dx <= 1 && dz <= 1) return dz === 0 ? -3 : -2.2;
  if (dz === 0) return -0.8;
  return 0;
}

/* ------------------------------------------------------------------ */
/* Weather anticipation                                                */
/* ------------------------------------------------------------------ */

export function crewWeatherMode(state: FarmState, nowMs: number): CrewWeatherMode {
  const c = state.clock;
  if (c.weather === "storm" || c.weather === "blizzard") return "sheltering";
  const changeAt = (c.weatherChangedAt ?? 0) + (c.weatherDurationMs ?? 0);
  const soon = changeAt - nowMs < 120_000;
  if (soon && (c.nextWeather === "storm" || c.nextWeather === "blizzard")) return "storm_soon";
  if (soon && c.nextWeather === "rain") return "rain_soon";
  return "clear";
}

/** A storm is about to break: bring ripe crops in first. */
export function prioritiseHarvest(state: FarmState, nowMs: number): boolean {
  return !!livingOf(state) && crewWeatherMode(state, nowMs) === "storm_soon";
}

/** Work that must not wait for breaks or shelter. */
export function crewUrgent(state: FarmState, nowMs: number): boolean {
  if (state.animals.some((a) => a.escaped)) return true;
  const e = state.activeEvent;
  if (e && nowMs < e.endsAt && (e.type === "pest_raid" || e.type === "fox_scare" || e.type === "crow_flock")) return true;
  return state.tiles.some((t) => t.onFire === true);
}

/* ------------------------------------------------------------------ */
/* Members, breaks & meals                                             */
/* ------------------------------------------------------------------ */

export function ensureMember(living: LivingState, farmer: FarmerAgent): CrewMember {
  let m = living.crew.members[farmer.id];
  if (!m) {
    m = { energy: 100, specialization: "none", lastMealDay: -1, choresSinceMeal: 0, friends: {}, choresDone: 0 };
    living.crew.members[farmer.id] = m;
  }
  return m;
}

export function memberOf(state: FarmState, farmerId: string): CrewMember | undefined {
  return livingOf(state)?.crew.members[farmerId];
}

export function isOnBreak(state: FarmState, farmer: FarmerAgent, nowMs: number): boolean {
  const m = memberOf(state, farmer.id);
  return !!m && (!!m.breakPending || (m.breakUntil ?? 0) > nowMs);
}

/** Should this farmhand stop for a rest, a meal or shelter before the next chore? */
export function crewNeed(state: FarmState, farmer: FarmerAgent, nowMs: number): CrewBreakKind | null {
  const l = livingOf(state);
  const m = l?.crew.members[farmer.id];
  if (!l || !m || farmer.carrying || farmer.ridingTractor) return null;
  if ((m.breakUntil ?? 0) > nowMs) return null;
  const urgent = crewUrgent(state, nowMs);
  if (crewWeatherMode(state, nowMs) === "sheltering" && !urgent) return "shelter";
  if (urgent) return null;
  const crew = state.farmers.length;
  const resting = state.farmers.filter((f) => f.id !== farmer.id && isOnBreak(state, f, nowMs)).length;
  const staggered = l.crew.supervisorId && crew > 1 && resting >= Math.ceil(crew / 2);
  if (m.energy < BREAK_ENERGY && (!staggered || m.energy < 10)) return "rest";
  const t = state.clock.timeOfDay;
  if (t >= LUNCH_START && t <= LUNCH_END && m.lastMealDay !== state.clock.dayCount && m.choresSinceMeal >= MEAL_CHORES && !staggered) return "meal";
  return null;
}

export function beginBreak(state: FarmState, farmer: FarmerAgent, kind: CrewBreakKind): void {
  const l = livingOf(state);
  if (!l) return;
  const m = ensureMember(l, farmer);
  m.breakKind = kind;
  m.breakPending = true;
}

/** The task id prefix marking a break walk. */
export const BREAK_TASK_PREFIX = "living-break-";

export function isBreakTask(task: QueuedTask | null | undefined): boolean {
  return !!task && task.id.startsWith(BREAK_TASK_PREFIX);
}

function eatFromPantry(state: FarmState, l: LivingState): HarvestItemId | null {
  const reserve = l.crew.reserve;
  const inv = state.inventory.harvest;
  let pick: HarvestItemId | null = null;
  for (const [id, qty] of Object.entries(reserve) as Array<[HarvestItemId, number]>) {
    if ((qty ?? 0) > 0 && (inv[id] ?? 0) > 0 && HARVEST_ITEMS[id]?.kind !== "fish") {
      pick = id;
      break;
    }
  }
  if (!pick) return null;
  inv[pick] -= 1;
  const q = state.inventory.quality?.[pick];
  if (q) {
    let over = q.fine + q.heirloom - inv[pick];
    if (over > 0) {
      const f = Math.min(q.fine, over);
      q.fine -= f;
      over -= f;
      q.heirloom = Math.max(0, q.heirloom - over);
    }
  }
  return pick;
}

/** A farmhand arrived at a break spot: start the rest and return its length in seconds. */
export function arriveBreak(state: FarmState, farmer: FarmerAgent, nowMs: number): number {
  const l = livingOf(state);
  const m = l?.crew.members[farmer.id];
  if (!l || !m || !m.breakPending) return 0;
  m.breakPending = false;
  const kind = m.breakKind ?? "rest";
  const seconds = kind === "meal" ? MEAL_SECONDS : kind === "shelter" ? SHELTER_SECONDS : REST_SECONDS;
  m.breakUntil = nowMs + seconds * 1000;
  const mates = state.farmers.filter(
    (f) => f.id !== farmer.id && isOnBreak(state, f, nowMs) && Math.hypot(f.x - farmer.x, f.z - farmer.z) < 4
  );
  for (const f of mates) befriend(l, farmer, f, 8, nowMs);
  if (kind === "meal") {
    const food = eatFromPantry(state, l);
    m.lastMealDay = state.clock.dayCount;
    m.choresSinceMeal = 0;
    m.energy = food ? 100 : Math.max(m.energy, 85);
    farmer.mood = clamp((farmer.mood ?? 70) + (food ? 10 : 4) + (mates.length > 0 ? 4 : 0), 0, 100);
    const what = food ? `a hearty ${HARVEST_ITEMS[food].name.toLowerCase()} lunch` : "a packed lunch";
    farmer.chatter = mates.length > 0 ? `Sharing ${what} with ${mates[0].name}` : `Enjoying ${what}`;
    farmer.chatterUntil = nowMs + 5000;
    if (mates.length > 0) l.stats.mealsShared++;
    pushLivingLog(l, "crew", `${farmer.name} stopped for ${what}${mates.length > 0 ? ` with ${mates[0].name}` : ""}.`, "info", nowMs);
  } else if (kind === "rest") {
    farmer.chatter = mates.length > 0 ? `Catching our breath, ${mates[0].name}?` : "Catching my breath";
    farmer.chatterUntil = nowMs + 4000;
    pushLivingLog(l, "crew", `${farmer.name} is taking a short break to rest.`, "info", nowMs);
  } else {
    farmer.chatter = "Waiting out the storm";
    farmer.chatterUntil = nowMs + 4000;
  }
  l.stats.breaksTaken++;
  return seconds;
}

/** Called by the controller once a break spot can't be reached. */
export function cancelBreak(state: FarmState, farmer: FarmerAgent): void {
  const m = memberOf(state, farmer.id);
  if (m) {
    m.breakPending = false;
    delete m.breakKind;
  }
}

function befriend(l: LivingState, a: FarmerAgent, b: FarmerAgent, amount: number, nowMs: number): void {
  const ma = ensureMember(l, a);
  const mb = ensureMember(l, b);
  const prev = ma.friends[b.id] ?? 0;
  const next = clamp(prev + amount, 0, 100);
  ma.friends[b.id] = next;
  mb.friends[a.id] = next;
  if (prev < 50 && next >= 50) {
    l.stats.friendshipsFormed++;
    pushLivingLog(l, "crew", `${a.name} and ${b.name} have become good friends — they work a little happier side by side.`, "success", nowMs);
  }
}

/* ------------------------------------------------------------------ */
/* Speed, tractor runs & chore bookkeeping                             */
/* ------------------------------------------------------------------ */

/** Multiplier on a farmhand's chore speed (1 = unchanged). */
export function crewSpeedMultiplier(state: FarmState, farmer: FarmerAgent, kind: QueuedTask["kind"], skill: FarmerSkillKey): number {
  const l = livingOf(state);
  const m = l?.crew.members[farmer.id];
  if (!l || !m) return 1;
  let mult = 1;
  const spec = m.specialization;
  if (spec !== "none") {
    if (SPEC_SKILL[spec] === skill && spec !== "artisan") mult *= 1.2;
    else if (spec === "artisan" && skill === "artisan") mult *= 1.2;
    else if (spec === "driver" && farmer.ridingTractor) mult *= 1.15;
    else if (spec === "handyman" && dutyOfTask(kind) === "upkeep") mult *= 1.3;
  }
  if (m.energy < 15) mult *= 0.85;
  const sup = l.crew.supervisorId ? state.farmers.find((f) => f.id === l.crew.supervisorId) : undefined;
  if (sup && sup.id !== farmer.id && Math.hypot(sup.x - farmer.x, sup.z - farmer.z) <= SUPERVISOR_RADIUS) mult *= 1.08;
  for (const [fid, aff] of Object.entries(m.friends)) {
    if (aff < 50) continue;
    const f = state.farmers.find((x) => x.id === fid);
    if (f && Math.hypot(f.x - farmer.x, f.z - farmer.z) < 4) {
      mult *= 1.03;
      break;
    }
  }
  return mult;
}

/** Seconds a mounted driver idles at the headland waiting for the next ripe row. */
export function tractorGraceSeconds(state: FarmState, farmer: FarmerAgent): number {
  const m = memberOf(state, farmer.id);
  if (!m) return 0;
  return m.specialization === "driver" ? 10 : 4;
}

/** Track idle-mounted time; returns true while the driver should keep the seat. */
export function holdTractorSeat(state: FarmState, farmer: FarmerAgent, nowMs: number, workSoon: boolean): boolean {
  const m = memberOf(state, farmer.id);
  if (!m || !workSoon) {
    if (m) delete m.tractorIdleSince;
    return false;
  }
  if (m.tractorIdleSince === undefined || m.tractorIdleSince > nowMs) m.tractorIdleSince = nowMs;
  const keep = nowMs - m.tractorIdleSince < tractorGraceSeconds(state, farmer) * 1000;
  if (!keep) delete m.tractorIdleSince;
  return keep;
}

export function clearTractorIdle(state: FarmState, farmer: FarmerAgent): void {
  const m = memberOf(state, farmer.id);
  if (m) delete m.tractorIdleSince;
}

/** Which kind of work should a specialist look for first? */
export function specialistFocus(state: FarmState, farmer: FarmerAgent): Specialization {
  return memberOf(state, farmer.id)?.specialization ?? "none";
}

/** Units of an item held back in the crew pantry. */
export function reservedQty(state: FarmState, itemId: HarvestItemId): number {
  const q = livingOf(state)?.crew.reserve[itemId];
  return typeof q === "number" && q > 0 ? q : 0;
}

/** Bookkeeping after a farmhand finishes a chore. */
export function noteChoreDone(state: FarmState, farmer: FarmerAgent, task: QueuedTask, nowMs: number): void {
  const l = livingOf(state);
  if (!l || task.kind === "move") return;
  const m = ensureMember(l, farmer);
  m.choresDone++;
  m.choresSinceMeal++;
  m.energy = clamp(m.energy - (farmer.ridingTractor ? 0.6 : 1.2), 0, 100);
  if (task.kind === "harvest") m.lastHarvest = { x: task.tx, z: task.tz, at: nowMs };
  if (farmer.ridingTractor && dutyOfTask(task.kind) === "fields") {
    if (!m.run) m.run = { tiles: 0, startedAt: nowMs };
    m.run.tiles++;
  }
  if (task.animalId) {
    const amount = task.kind === "pet_animal" ? 5 : task.kind === "feed_animal" ? 4 : task.kind === "herd" ? 2 : 1;
    bumpFamiliarity(l, task.animalId, amount);
  } else if (task.kind === "fill_trough") {
    const pen = state.tiles[task.tz * 36 + task.tx]?.enclosureId;
    for (const a of state.animals) if (pen !== null && pen !== undefined && a.enclosureId === pen) bumpFamiliarity(l, a.id, 1);
  }
  for (const f of state.farmers) {
    if (f.id !== farmer.id && Math.hypot(f.x - farmer.x, f.z - farmer.z) < 3) befriend(l, farmer, f, 0.6, nowMs);
  }
}

/* ------------------------------------------------------------------ */
/* Crew step                                                           */
/* ------------------------------------------------------------------ */

function backlogIn(state: FarmState, zone: WorkZone): number {
  let n = 0;
  if (!zone.duties.includes("fields")) return 0;
  for (let z = zone.z0; z <= zone.z1; z++) {
    for (let x = zone.x0; x <= zone.x1; x++) {
      const t = state.tiles[z * 36 + x];
      if (!t?.crop) continue;
      if (t.crop.growth >= 1 || t.pest || t.moisture < 0.3) n++;
    }
  }
  return n;
}

export function stepCrew(state: FarmState, living: LivingState, step: number, nowMs: number): void {
  const crew = living.crew;
  const ids = new Set(state.farmers.map((f) => f.id));
  for (const id of Object.keys(crew.members)) if (!ids.has(id)) delete crew.members[id];
  for (const z of crew.zones) z.farmerIds = z.farmerIds.filter((id) => ids.has(id));
  if (crew.supervisorId && !ids.has(crew.supervisorId)) crew.supervisorId = null;

  const offline = step > 30;
  for (const f of state.farmers) {
    const m = ensureMember(living, f);
    for (const fid of Object.keys(m.friends)) if (!ids.has(fid)) delete m.friends[fid];
    if (m.loan && m.loan.until <= nowMs) delete m.loan;
    // A break walk that was dropped (blocked path, urgent work) is forgotten.
    if (m.breakPending && !isBreakTask(f.activeTask)) {
      m.breakPending = false;
      delete m.breakKind;
    }
    if (offline) {
      // Time away: everyone slept, ate and came back fresh.
      m.energy = 100;
      m.breakPending = false;
      delete m.breakUntil;
      delete m.breakKind;
      delete m.run;
      continue;
    }
    const resting = (m.breakUntil ?? 0) > nowMs;
    if (resting) {
      const rate = m.breakKind === "meal" ? 3 : m.breakKind === "shelter" ? 1.2 : 2.5;
      m.energy = clamp(m.energy + step * rate, 0, 100);
      if (m.breakKind !== "shelter") f.mood = clamp((f.mood ?? 70) + step * 0.15, 0, 100);
    } else {
      if (m.breakUntil !== undefined && !m.breakPending) {
        delete m.breakUntil;
        delete m.breakKind;
      }
      const sup = crew.supervisorId === f.id ? 0.9 : 1;
      let drain = 0;
      if (f.working) drain = 0.22;
      else if (f.moving) drain = f.ridingTractor ? 0.035 : 0.07;
      else if (!f.activeTask) drain = -0.3;
      m.energy = clamp(m.energy - step * drain * sup, 0, 100);
    }
    // Finished tractor runs.
    if (!f.ridingTractor && m.run) {
      const run = m.run;
      delete m.run;
      if (run.tiles >= TRACTOR_RUN_MIN) {
        living.stats.tractorRuns++;
        living.stats.bestTractorRun = Math.max(living.stats.bestTractorRun, run.tiles);
        pushLivingLog(living, "crew", `${f.name} finished a ${run.tiles}-tile tractor run without stepping down.`, "success", nowMs);
      }
    }
  }

  // Crewmates working side by side grow closer; friends lift each other's mood.
  if (!offline) {
    for (let i = 0; i < state.farmers.length; i++) {
      const a = state.farmers[i];
      for (let j = i + 1; j < state.farmers.length; j++) {
        const b = state.farmers[j];
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        const ma = crew.members[a.id];
        if (d < 3) befriend(living, a, b, step * 0.02, nowMs);
        else if ((ma.friends[b.id] ?? 0) > 0) {
          const v = clamp((ma.friends[b.id] ?? 0) - step * 0.0005, 0, 100);
          ma.friends[b.id] = v;
          crew.members[b.id].friends[a.id] = v;
        }
        if (d < 4 && (ma.friends[b.id] ?? 0) >= 50) {
          a.mood = clamp((a.mood ?? 70) + step * 0.02, 0, 100);
          b.mood = clamp((b.mood ?? 70) + step * 0.02, 0, 100);
        }
      }
    }
  }

  // Weather anticipation.
  const mode = crewWeatherMode(state, nowMs);
  if (mode !== crew.weatherMode) {
    if (mode === "storm_soon" && state.farmers.length > 0 && mayNote(living, "storm-prep", 600_000, nowMs)) {
      const ripe = state.tiles.some((t) => (t.crop?.growth ?? 0) >= 1);
      const text = ripe
        ? "Storm clouds gathering — the crew is bringing in ripe crops before it breaks."
        : "Storm clouds gathering — the crew will take shelter when it breaks.";
      pushLivingLog(living, "crew", text, "info", nowMs);
      pushFarmEvent(state, text, "info", nowMs, "living-storm-prep");
    } else if (mode === "sheltering" && mayNote(living, "shelter", 600_000, nowMs)) {
      pushLivingLog(living, "crew", "The crew is sheltering from the storm until urgent work calls.", "info", nowMs);
    } else if (mode === "rain_soon" && mayNote(living, "rain-soon", 600_000, nowMs)) {
      pushLivingLog(living, "crew", "Rain is on the way — the crew is skipping the watering can.", "info", nowMs);
    }
    crew.weatherMode = mode;
  }

  // Supervisor rebalances idle hands toward zones with a backlog.
  if (!offline && crew.supervisorId && nowMs - crew.lastRebalanceAt >= REBALANCE_MS) {
    crew.lastRebalanceAt = nowMs;
    const sup = state.farmers.find((f) => f.id === crew.supervisorId);
    const zones = crew.zones
      .map((z) => ({ z, backlog: backlogIn(state, z), hands: z.farmerIds.length }))
      .filter((e) => e.backlog >= 3 && e.backlog / Math.max(1, e.hands) > 3)
      .sort((a, b) => b.backlog - a.backlog);
    const idle = state.farmers.filter(
      (f) => f.id !== crew.supervisorId && !f.carrying && (!f.activeTask || f.activeTask.kind === "move") && !isOnBreak(state, f, nowMs) && !crew.members[f.id]?.loan
    );
    if (sup && zones.length > 0 && idle.length > 0) {
      const helper = idle[0];
      const target = zones[0].z;
      crew.members[helper.id].loan = { zoneId: target.id, until: nowMs + LOAN_MS };
      helper.chatter = `On my way to ${target.name}!`;
      helper.chatterUntil = nowMs + 4000;
      pushLivingLog(living, "crew", `${sup.name} sent ${helper.name} to help in ${target.name} (${zones[0].backlog} jobs waiting).`, "info", nowMs);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Player commands                                                     */
/* ------------------------------------------------------------------ */

type Result = { ok: boolean; message: string; sound?: "error" | "bell" | "plant" };
const no = (message: string): Result => ({ ok: false, message, sound: "error" });

export function createZone(
  state: FarmState,
  living: LivingState,
  rect: { x0: number; z0: number; x1: number; z1: number },
  name: string | undefined,
  duties: ZoneDuty[] | undefined,
  nowMs: number
): Result {
  if (living.crew.zones.length >= MAX_ZONES) return no(`Up to ${MAX_ZONES} work zones.`);
  const vals = [rect.x0, rect.z0, rect.x1, rect.z1];
  if (!vals.every((v) => Number.isFinite(v))) return no("Draw a rectangle on the map.");
  const x0 = clamp(Math.floor(Math.min(rect.x0, rect.x1)), 0, 35);
  const x1 = clamp(Math.floor(Math.max(rect.x0, rect.x1)), 0, 35);
  const z0 = clamp(Math.floor(Math.min(rect.z0, rect.z1)), 0, 35);
  const z1 = clamp(Math.floor(Math.max(rect.z0, rect.z1)), 0, 35);
  const d = (duties ?? ["fields"]).filter((v) => ZONE_DUTIES.includes(v));
  const used = new Set(living.crew.zones.map((z) => z.color));
  let colorIdx = 0;
  while (used.has(zoneColor(colorIdx)) && colorIdx < 16) colorIdx++;
  const zone: WorkZone = {
    id: `zone-${Math.floor(nowMs)}-${living.crew.zones.length}`,
    name: cleanName(name, `Zone ${living.crew.zones.length + 1}`),
    x0,
    z0,
    x1,
    z1,
    color: zoneColor(colorIdx),
    duties: d.length > 0 ? d : ["fields"],
    farmerIds: [],
    allowOutside: true,
    createdAt: nowMs,
  };
  living.crew.zones.push(zone);
  pushLivingLog(living, "crew", `Drew ${zone.name}: ${x1 - x0 + 1}×${z1 - z0 + 1} tiles.`, "info", nowMs);
  void state;
  return { ok: true, message: `${zone.name} drawn — assign farmhands to make it their patch.`, sound: "plant" };
}

function cleanName(name: string | undefined, fallback: string): string {
  const n = typeof name === "string" ? name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 32) : "";
  return n || fallback;
}

export function updateZone(living: LivingState, zoneId: string, patch: { name?: string; duties?: ZoneDuty[]; allowOutside?: boolean }): Result {
  const z = living.crew.zones.find((v) => v.id === zoneId);
  if (!z) return no("That zone is gone.");
  if (patch.name !== undefined) z.name = cleanName(patch.name, z.name);
  if (patch.duties) {
    const d = patch.duties.filter((v) => ZONE_DUTIES.includes(v));
    if (d.length === 0) return no("A zone needs at least one duty.");
    z.duties = [...new Set(d)];
  }
  if (typeof patch.allowOutside === "boolean") z.allowOutside = patch.allowOutside;
  return { ok: true, message: `${z.name} updated.` };
}

export function deleteZone(living: LivingState, zoneId: string, nowMs: number): Result {
  const z = living.crew.zones.find((v) => v.id === zoneId);
  if (!z) return no("That zone is gone.");
  living.crew.zones = living.crew.zones.filter((v) => v.id !== zoneId);
  for (const m of Object.values(living.crew.members)) if (m.loan?.zoneId === zoneId) delete m.loan;
  pushLivingLog(living, "crew", `Erased ${z.name}.`, "info", nowMs);
  return { ok: true, message: `${z.name} erased.` };
}

export function assignZone(state: FarmState, living: LivingState, zoneId: string, farmerId: string, assigned: boolean): Result {
  const z = living.crew.zones.find((v) => v.id === zoneId);
  const f = state.farmers.find((v) => v.id === farmerId);
  if (!z || !f) return no("Pick a zone and a farmhand.");
  z.farmerIds = z.farmerIds.filter((id) => id !== farmerId);
  if (assigned) z.farmerIds.push(farmerId);
  return { ok: true, message: assigned ? `${f.name} now looks after ${z.name}.` : `${f.name} left ${z.name}.`, sound: "bell" };
}

export function setSpecialization(state: FarmState, living: LivingState, farmerId: string, spec: Specialization, nowMs: number): Result {
  const f = state.farmers.find((v) => v.id === farmerId);
  if (!f) return no("That farmhand has gone home.");
  if (!SPECIALIZATIONS.includes(spec)) return no("Unknown specialization.");
  if (!specializationUnlocked(f, spec)) return no(`${f.name} needs more practice first (${specializationRequirement(spec)}).`);
  ensureMember(living, f).specialization = spec;
  pushLivingLog(living, "crew", `${f.name} is now the farm's ${SPECIALIZATION_LABEL[spec].toLowerCase()}.`, "success", nowMs);
  return { ok: true, message: `${f.name}: ${SPECIALIZATION_LABEL[spec]}. ${SPECIALIZATION_BLURB[spec]}`, sound: "bell" };
}

export function setSupervisor(state: FarmState, living: LivingState, farmerId: string | null, nowMs: number): Result {
  if (farmerId === null) {
    living.crew.supervisorId = null;
    return { ok: true, message: "The crew organises itself again." };
  }
  const f = state.farmers.find((v) => v.id === farmerId);
  if (!f) return no("That farmhand has gone home.");
  if (state.farmers.length < 2) return no("Hire a second farmhand before naming a supervisor.");
  living.crew.supervisorId = f.id;
  living.crew.lastRebalanceAt = nowMs;
  pushLivingLog(living, "crew", `${f.name} is the new crew supervisor — nearby hands work 8% faster and idle hands get sent where work piles up.`, "success", nowMs);
  return { ok: true, message: `${f.name} now supervises the crew.`, sound: "bell" };
}

export function setReserve(living: LivingState, itemId: HarvestItemId, qty: number): Result {
  if (!HARVEST_ITEMS[itemId]) return no("Unknown pantry item.");
  const n = Math.floor(clamp(Number.isFinite(qty) ? qty : 0, 0, 99));
  if (n === 0) delete living.crew.reserve[itemId];
  else living.crew.reserve[itemId] = n;
  return {
    ok: true,
    message: n === 0 ? `${HARVEST_ITEMS[itemId].name} is no longer reserved.` : `Keeping ${n} ${HARVEST_ITEMS[itemId].name} back for crew meals & recipes.`,
  };
}

export function callBreak(state: FarmState, living: LivingState, farmerId: string): Result {
  const f = state.farmers.find((v) => v.id === farmerId);
  if (!f) return no("That farmhand has gone home.");
  const m = ensureMember(living, f);
  m.energy = Math.min(m.energy, BREAK_ENERGY - 1);
  return { ok: true, message: `${f.name} will take a break after this chore.` };
}
