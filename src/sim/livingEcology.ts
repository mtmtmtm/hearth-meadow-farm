/**
 * Living ecosystem: wildflower seed spread, a meadow food chain
 * (insects → frogs, mice → snakes & owls), pond water quality / algae /
 * plants, wild-tree saplings, overgrazing & recovery, reservoir + sluice
 * irrigation control and biodiversity-driven pest resistance.
 *
 * Runs on coarse steps (≥ 5 s); each step is capped so long offline
 * catch-up stays bounded and numerically stable (exponential approach).
 */
import type { ActionResult, FarmState, FarmTile } from "../lib/types";
import { getTile, inBounds, tileIndex, WORLD_SIZE } from "../lib/types";
import { CROP_CATALOG } from "../lib/catalog";
import { clamp, createRng, currentSeason, hash32, isNightTime, isRainy, pushFarmEvent } from "./weather";
import { RESERVOIR_DRY_LEVEL, RESERVOIR_PRESSURE_LEVEL } from "./livingHooks";
import {
  MAX_RESERVOIRS,
  MAX_SLUICES,
  mayNote,
  pushLivingLog,
  type LivingState,
  type PastureRecord,
  type Reservoir,
} from "./livingTypes";

/** Coarse ecology step length (s). */
export const ECO_STEP_SECONDS = 5;
/** Longest single ecology step (s); offline time beyond this per sim chunk is folded in. */
export const ECO_MAX_STEP_SECONDS = 600;

export const RESERVOIR_COST = 40;
export const SLUICE_COST = 20;
export const POND_PLANT_COST = 18;
export const SAPLING_COST = 15;
export const WILDFLOWER_SOW_COST = 8;
export const CLOVER_RESEED_COST = 30;
export const CLOVER_BOOST_MS = 720_000;

const MAX_WILD_TREES = 34;
const MAX_YOUNG_SAPLINGS = 6;
const MAX_SEEDS_PER_STEP = 6;
const RESERVOIR_MAX_TILES = 256;

const DIRS4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIRS8: ReadonlyArray<readonly [number, number]> = [
  ...DIRS4,
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const WIND: Record<string, readonly [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

const sat = (v: number, k: number) => 1 - Math.exp(-Math.max(0, v) / Math.max(1e-6, k));
const approach = (cur: number, target: number, step: number, tau: number) => cur + (target - cur) * (1 - Math.exp(-step / tau));

function isMeadow(t: FarmTile): boolean {
  return t.ground === "grass" || t.ground === "meadow_flower";
}

function besideSoil(state: FarmState, x: number, z: number): boolean {
  for (const [dx, dz] of DIRS4) if (getTile(state, x + dx, z + dz)?.ground === "soil") return true;
  return false;
}

/** Beside beds or buildings, where tall flowers count as weeds the crew must scythe. */
function besideFarmMargin(state: FarmState, x: number, z: number): boolean {
  for (const [dx, dz] of DIRS8) {
    const n = getTile(state, x + dx, z + dz);
    if (!n) continue;
    if (n.ground === "soil") return true;
    const st = n.structure;
    if (st && st.type !== "fence" && st.type !== "gate") return true;
  }
  return false;
}

function planTiles(state: FarmState): Set<number> {
  const s = new Set<number>();
  for (const p of state.plans ?? []) if (inBounds(p.x, p.z)) s.add(tileIndex(p.x, p.z));
  return s;
}

/** Bare meadow a wild seed (flower or tree) may take root on. */
function isWildSeedBed(state: FarmState, t: FarmTile | null, unlocked: Set<string>, plans: Set<number>): t is FarmTile {
  return (
    !!t &&
    unlocked.has(t.parcelId) &&
    isMeadow(t) &&
    !t.structure &&
    !t.crop &&
    !t.hasDitch &&
    !t.flooded &&
    !t.onFire &&
    !t.plannedCrop &&
    !plans.has(tileIndex(t.x, t.z)) &&
    !besideSoil(state, t.x, t.z)
  );
}

/** Flood-fill a pond body from a water tile (bounded). */
export function pondBody(state: FarmState, x: number, z: number, limit = RESERVOIR_MAX_TILES): number[] {
  const start = getTile(state, x, z);
  if (!start || start.ground !== "water") return [];
  const seen = new Set<number>([tileIndex(x, z)]);
  const queue: FarmTile[] = [start];
  for (let h = 0; h < queue.length && seen.size < limit; h++) {
    const u = queue[h];
    for (const [dx, dz] of DIRS4) {
      const v = getTile(state, u.x + dx, u.z + dz);
      if (!v || v.ground !== "water") continue;
      const i = tileIndex(v.x, v.z);
      if (seen.has(i)) continue;
      seen.add(i);
      queue.push(v);
      if (seen.size >= limit) break;
    }
  }
  return [...seen];
}

interface EcoScan {
  water: number;
  waterTiles: FarmTile[];
  flowerTiles: number;
  matureFlowers: FarmTile[];
  trees: number;
  matureTrees: FarmTile[];
  saplings: number;
  hedgerows: number;
  rocks: number;
  beehives: number;
  owlPerches: number;
  ladybugBoxes: number;
  pumps: number;
  crops: number;
  grain: number;
  bloomCrops: number;
  cropKinds: Set<string>;
  grass: number;
  pests: FarmTile[];
  fertileShore: number;
  flooded: number;
  fish: number;
  wetDitches: number;
  ditchFedMoisture: number;
  ditchFedCount: number;
}

function scan(state: FarmState, unlocked: Set<string>): EcoScan {
  const s: EcoScan = {
    water: 0,
    waterTiles: [],
    flowerTiles: 0,
    matureFlowers: [],
    trees: 0,
    matureTrees: [],
    saplings: 0,
    hedgerows: 0,
    rocks: 0,
    beehives: 0,
    owlPerches: 0,
    ladybugBoxes: 0,
    pumps: 0,
    crops: 0,
    grain: 0,
    bloomCrops: 0,
    cropKinds: new Set(),
    grass: 0,
    pests: [],
    fertileShore: 0,
    flooded: 0,
    fish: 0,
    wetDitches: 0,
    ditchFedMoisture: 0,
    ditchFedCount: 0,
  };
  for (const t of state.tiles) {
    if (!unlocked.has(t.parcelId)) continue;
    if (t.ground === "water") {
      s.water++;
      s.waterTiles.push(t);
      if (t.fish) s.fish++;
      continue;
    }
    if (t.flooded) s.flooded++;
    if (isMeadow(t)) {
      s.grass++;
      if (t.wildflower >= 0.35) s.flowerTiles++;
      if (t.wildflower >= 0.7 && !t.structure && !t.crop && s.matureFlowers.length < 400) s.matureFlowers.push(t);
    }
    if (t.hasDitch && t.ditchWet) s.wetDitches++;
    const st = t.structure;
    if (st && !st.isPart) {
      if (st.type === "wild_tree" && !st.treeDead) {
        s.trees++;
        const age = st.treeAge ?? 0.6;
        if (age >= 0.7) s.matureTrees.push(t);
        if (age < 0.25) s.saplings++;
      } else if (st.type === "hedgerow") s.hedgerows++;
      else if (st.type === "rock") s.rocks++;
      else if (st.type === "beehive") s.beehives++;
      else if (st.type === "owl_perch") s.owlPerches++;
      else if (st.type === "ladybug_box") s.ladybugBoxes++;
      else if (st.type === "water_pump") s.pumps++;
    }
    if (t.crop) {
      s.crops++;
      s.cropKinds.add(t.crop.id);
      const def = CROP_CATALOG[t.crop.id];
      if (def?.category === "grain") s.grain++;
      if (t.crop.id === "sunflower" || t.crop.id === "lavender" || def?.isTree) s.bloomCrops++;
    }
    if (t.pest) s.pests.push(t);
    if (t.ground === "soil") {
      let shore = false;
      for (const [dx, dz] of DIRS4) if (getTile(state, t.x + dx, t.z + dz)?.ground === "water") shore = true;
      if (shore && (t.fertility ?? 0.72) > 0.8) s.fertileShore++;
      if (t.crop) {
        // Beds beside a flowing ditch tell auto-irrigation how soaked the fields are.
        for (const [dx, dz] of DIRS4) {
          const n = getTile(state, t.x + dx, t.z + dz);
          if (n?.hasDitch && n.ditchWet) {
            s.ditchFedMoisture += t.moisture;
            s.ditchFedCount++;
            break;
          }
        }
      }
    }
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* Step                                                                */
/* ------------------------------------------------------------------ */

export function stepEcology(state: FarmState, living: LivingState, step: number, nowMs: number): void {
  const eco = living.eco;
  const unlocked = new Set(state.unlockedParcels);
  const rng = createRng(hash32(state.seed ?? 0, Math.floor(nowMs), 0x11e0));
  const season = currentSeason(state);
  const clock = state.clock;
  const rainy = isRainy(clock.weather) || clock.rainIntensity > 0.15;
  const night = isNightTime(clock.timeOfDay);
  const s = scan(state, unlocked);
  const plans = planTiles(state);

  cleanupIrrigation(state, living);

  /* ---- Food chain ---- */
  const winter = season === "winter";
  const p = eco.pop;
  let insectsK = (12 + s.flowerTiles * 1.5 + s.crops * 0.4 + s.hedgerows * 2 + s.ladybugBoxes * 8) * (winter ? 0.3 : 1);
  const pollK = (4 + s.flowerTiles * 1.2 + s.beehives * 12 + s.bloomCrops) * (winter ? 0.25 : 1);
  insectsK /= 1 + p.frogs * 0.02;
  const frogK =
    s.water > 0
      ? s.water * 0.6 * (0.4 + eco.pond.quality * 0.6) * (0.5 + eco.pond.plants) * Math.min(1.2, p.insects / 30) * (winter ? 0.4 : 1)
      : 0;
  let miceK = 3 + s.grain * 0.5 + s.grass * 0.03 + ((state.inventory.harvest.wheat ?? 0) + (state.inventory.harvest.sweet_corn ?? 0) > 0 ? 3 : 0);
  miceK /= 1 + p.snakes * 0.08 + p.owls * 0.12;
  const snakeK = (0.5 + s.hedgerows * 0.15 + s.rocks * 0.25) * Math.min(1.5, p.mice / 8) * (winter ? 0.3 : 1);
  const owlK = (Math.min(s.trees, 20) * 0.08 + s.owlPerches * 1.5) * Math.min(1.5, p.mice / 8);
  p.insects = clamp(approach(p.insects, insectsK, step, 300), 0, 400);
  p.pollinators = clamp(approach(p.pollinators, pollK, step, 300), 0, 400);
  p.frogs = clamp(approach(p.frogs, frogK, step, 600), 0, 200);
  p.mice = clamp(approach(p.mice, miceK, step, 600), 0, 200);
  p.snakes = clamp(approach(p.snakes, snakeK, step, 900), 0, 60);
  p.owls = clamp(approach(p.owls, owlK, step, 900), 0, 30);

  /* ---- Biodiversity & pest resistance ---- */
  const animalKinds = new Set(state.animals.map((a) => a.species)).size;
  const wildlife = (state.wildlife ?? []).length;
  const terms = [
    sat(s.flowerTiles, 25),
    sat(s.trees, 10),
    sat(s.hedgerows, 8),
    sat(s.water, 8) * eco.pond.quality,
    sat(p.insects, 60),
    sat(p.pollinators, 40),
    sat(p.frogs, 8),
    sat(p.snakes, 3),
    sat(p.owls, 2),
    sat(s.cropKinds.size, 5),
    sat(animalKinds, 4),
    sat(wildlife, 4),
  ];
  const bioTarget = terms.reduce((a, b) => a + b, 0) / terms.length;
  eco.biodiversity = clamp(approach(eco.biodiversity, bioTarget, step, 300), 0, 1);
  eco.pestResistance = clamp(0.6 * Math.pow(eco.biodiversity, 1.2), 0, 0.6);

  /* ---- Predators eat pests ---- */
  const hedgehogs = (state.wildlife ?? []).filter((w) => w.species === "hedgehog").length;
  let eaten = 0;
  let eatenLabel = "";
  for (const t of s.pests) {
    const pest = t.pest;
    if (!pest) continue;
    let pressure = 0;
    let who = "";
    if (pest.type === "aphids") {
      pressure = p.insects / 60;
      who = "Ladybirds";
    } else if (pest.type === "slugs") {
      pressure = p.frogs / 8 + hedgehogs * 0.5;
      who = "Pond frogs";
    } else if (pest.type === "crow") {
      pressure = night ? p.owls / 3 : p.owls / 10;
      who = "A barn owl";
    }
    const chance = clamp((step / 900) * pressure * (0.5 + eco.biodiversity), 0, 0.9);
    if (chance > 0 && rng() < chance) {
      t.pest = null;
      state.stats.pestsCleared++;
      eaten++;
      if (!eatenLabel) eatenLabel = `${who} cleared ${pest.type === "crow" ? "crows" : pest.type} from the ${t.crop ? CROP_CATALOG[t.crop.id]?.name ?? "beds" : "beds"}.`;
    }
  }
  if (eaten > 0) {
    living.stats.pestsEaten += eaten;
    if (mayNote(living, "pest-eaten", 90_000, nowMs)) pushLivingLog(living, "eco", eatenLabel, "success", nowMs);
  }

  /* ---- Field mice raid the grain store when predators are scarce ---- */
  if (p.mice > 10 && p.snakes + p.owls < 1.5 && mayNote(living, "mice-check", 60_000, nowMs)) {
    const grainId = (state.inventory.harvest.wheat ?? 0) > 0 ? "wheat" : (state.inventory.harvest.sweet_corn ?? 0) > 0 ? "sweet_corn" : null;
    if (grainId && rng() < 0.25 && mayNote(living, "mice-raid", 1_440_000, nowMs)) {
      const lost = Math.min(state.inventory.harvest[grainId], 1 + Math.floor(rng() * 2));
      state.inventory.harvest[grainId] -= lost;
      const name = CROP_CATALOG[grainId].name;
      const text = `Field mice nibbled ${lost} ${name} in the Warehouse — trees, hedgerows and an Owl Perch bring owls and snakes to keep them in check.`;
      pushLivingLog(living, "eco", text, "warn", nowMs);
      pushFarmEvent(state, text, "warn", nowMs, "living-mice");
    }
  }

  /* ---- Wildflower seed spread (downwind, pollinator-assisted) ---- */
  if (!winter && s.matureFlowers.length > 0) {
    const wind = WIND[clock.windDirection ?? "E"] ?? WIND.E;
    const perFlower = (step / 1200) * (0.6 + Math.min(1, p.pollinators / 30)) * (rainy ? 1.2 : 1);
    let seeded = 0;
    const tries = Math.min(s.matureFlowers.length, 60);
    for (let i = 0; i < tries && seeded < MAX_SEEDS_PER_STEP; i++) {
      const src = s.matureFlowers[Math.floor(rng() * s.matureFlowers.length)];
      if (rng() >= perFlower * (s.matureFlowers.length / tries)) continue;
      const [dx, dz] = rng() < 0.6 ? wind : DIRS8[Math.floor(rng() * DIRS8.length)];
      const t = getTile(state, src.x + dx, src.z + dz);
      if (!isWildSeedBed(state, t, unlocked, plans) || t.wildflower >= 0.3 || t.grazed >= 0.4 || besideFarmMargin(state, t.x, t.z)) continue;
      t.wildflower = 0.36;
      seeded++;
    }
    if (seeded > 0) {
      living.stats.wildflowersSeeded += seeded;
      if (mayNote(living, "seed-spread", 240_000, nowMs)) {
        pushLivingLog(living, "eco", `The breeze carried wildflower seed to ${seeded} new patch${seeded === 1 ? "" : "es"} of meadow.`, "info", nowMs);
      }
    }
  }

  /* ---- Tree saplings ---- */
  if (!winter && s.matureTrees.length > 0 && s.trees < MAX_WILD_TREES && s.saplings < MAX_YOUNG_SAPLINGS) {
    const per = step / (720 * 3);
    for (const tree of s.matureTrees) {
      if (rng() >= per) continue;
      const dx = Math.round((rng() - 0.5) * 4);
      const dz = Math.round((rng() - 0.5) * 4);
      if (dx === 0 && dz === 0) continue;
      const t = getTile(state, tree.x + dx, tree.z + dz);
      if (!isWildSeedBed(state, t, unlocked, plans) || t.enclosureId !== null || t.ground !== "grass") continue;
      if (state.animals.some((a) => Math.floor(a.x) === t.x && Math.floor(a.z) === t.z)) continue;
      t.structure = { type: "wild_tree", placedAt: nowMs, variantSeed: rng(), treeAge: 0.02 };
      living.stats.saplingsSprouted++;
      pushLivingLog(living, "eco", `A wild sapling sprouted at (${t.x}, ${t.z}) from a nearby tree's seed.`, "success", nowMs);
      break;
    }
  }
  // Young saplings in a worn pen get trampled.
  for (const t of state.tiles) {
    const st = t.structure;
    if (st?.type !== "wild_tree" || st.isPart || st.treeDead || (st.treeAge ?? 1) >= 0.12 || t.enclosureId === null) continue;
    const pen = eco.pastures[String(t.enclosureId)];
    if (pen?.status === "overgrazed" && rng() < step / 600) {
      t.structure = null;
      pushLivingLog(living, "eco", `Hungry hooves trampled a young sapling in an overgrazed pen.`, "warn", nowMs);
    }
  }

  /* ---- Pond water quality ---- */
  if (s.water > 0) {
    const pond = eco.pond;
    const waterfowl = state.animals.filter(
      (a) => (a.species === "duck" || a.species === "goose") && s.waterTiles.some((w) => Math.abs(w.x + 0.5 - a.x) < 2.5 && Math.abs(w.z + 0.5 - a.z) < 2.5)
    ).length;
    const splashing = state.animals.filter((a) => a.state === "splashing").length;
    const nutrients = (s.fertileShore + s.flooded * 0.5 + waterfowl + s.fish * 0.4) / Math.max(4, s.water);
    const heat = season === "summer" ? 0.12 : season === "spring" ? 0.05 : season === "winter" ? -0.1 : 0;
    const aeration = s.pumps * 0.1 + splashing * 0.05 + clock.windStrength * 0.05 + (rainy ? 0.05 : 0);
    const algaeTarget = clamp(0.08 + nutrients * 0.9 + heat - pond.plants * 0.45 - aeration, 0, 1);
    pond.algae = clamp(approach(pond.algae, algaeTarget, step, 900), 0, 1);
    const plantTarget = pond.quality > 0.35 && !winter ? 0.65 : 0.15;
    pond.plants = clamp(approach(pond.plants, Math.max(Math.min(pond.plants, 0.65), plantTarget), step, 1800), 0, 1);
    const overstock = Math.max(0, s.fish / s.water - 0.7);
    const qualityTarget = clamp(1 - pond.algae * 0.85 + pond.plants * 0.15 - overstock * 0.5, 0, 1);
    pond.quality = clamp(approach(pond.quality, qualityTarget, step, 300), 0, 1);
    if (!pond.bloom && pond.algae > 0.6) {
      pond.bloom = true;
      living.stats.algaeBlooms++;
      const text = "An algae bloom is clouding the pond — fish grow slowly. Rake the algae, plant reeds or add a Shoreline Pump.";
      pushLivingLog(living, "water", text, "warn", nowMs);
      if (mayNote(living, "bloom-toast", 600_000, nowMs)) pushFarmEvent(state, text, "warn", nowMs, "living-bloom");
    } else if (pond.bloom && pond.algae < 0.45) {
      pond.bloom = false;
      pushLivingLog(living, "water", "The pond has cleared — fish are thriving again.", "success", nowMs);
    }
  }

  /* ---- Reservoirs ---- */
  if (eco.reservoirs.length > 0) {
    const share = s.wetDitches / eco.reservoirs.length;
    for (const r of eco.reservoirs) {
      const before = r.level;
      const fill = (clock.rainIntensity > 0.05 ? clock.rainIntensity * 0.004 : 0) + 0.00015;
      const drain = (0.00012 * share) / Math.sqrt(Math.max(1, r.tiles.length));
      r.level = clamp(r.level + step * (fill - drain), 0, 1);
      if (before > 0.15 && r.level <= 0.15 && mayNote(living, `res-low-${r.id}`, 300_000, nowMs)) {
        pushLivingLog(living, "water", `${r.name} is running low — close sluices on fields that don't need water.`, "warn", nowMs);
      }
      if (before > RESERVOIR_DRY_LEVEL && r.level <= RESERVOIR_DRY_LEVEL) {
        pushLivingLog(living, "water", `${r.name} ran dry — its ditches stop until rain refills it.`, "warn", nowMs);
        pushFarmEvent(state, `${r.name} ran dry — its ditches stop until rain refills it.`, "warn", nowMs, "living-reservoir");
      }
      if (before < RESERVOIR_PRESSURE_LEVEL && r.level >= RESERVOIR_PRESSURE_LEVEL && mayNote(living, `res-full-${r.id}`, 300_000, nowMs)) {
        pushLivingLog(living, "water", `${r.name} has filled up — its head pressure pushes water to higher ditches.`, "success", nowMs);
      }
    }
  }

  /* ---- Automatic sluice control ---- */
  if (eco.irrigationMode === "auto" && eco.sluices.length > 0) {
    const soaked = s.ditchFedCount > 0 && s.ditchFedMoisture / s.ditchFedCount > 0.82;
    const lowStore = eco.reservoirs.length > 0 && eco.reservoirs.every((r) => r.level < 0.1);
    const wantOpen = !rainy && !soaked && !lowStore;
    let changed = 0;
    for (const sl of eco.sluices) {
      if (sl.open !== wantOpen) {
        sl.open = wantOpen;
        changed++;
      }
    }
    if (changed > 0 && mayNote(living, "auto-sluice", 60_000, nowMs)) {
      const why = rainy ? "rain is falling" : soaked ? "the beds are soaked" : lowStore ? "the reservoirs are low" : "the beds are drying";
      pushLivingLog(living, "water", `Auto irrigation ${wantOpen ? "opened" : "closed"} ${changed} sluice${changed === 1 ? "" : "s"} — ${why}.`, "info", nowMs);
    }
  }

  /* ---- Pastures: overgrazing & recovery ---- */
  stepPastures(state, living, step, nowMs, rainy);
}

function stepPastures(state: FarmState, living: LivingState, step: number, nowMs: number, rainy: boolean): void {
  const eco = living.eco;
  const pens = new Map<number, { grass: number; wear: number; tiles: number; worn: FarmTile[] }>();
  for (const t of state.tiles) {
    if (t.enclosureId === null || t.ground === "water" || t.structure) continue;
    let pen = pens.get(t.enclosureId);
    if (!pen) pens.set(t.enclosureId, (pen = { grass: 0, wear: 0, tiles: 0, worn: [] }));
    pen.tiles++;
    if (isMeadow(t)) {
      pen.grass++;
      pen.wear += t.grazed;
    }
  }
  const residents = new Map<number, number>();
  for (const a of state.animals) if (a.enclosureId !== null) residents.set(a.enclosureId, (residents.get(a.enclosureId) ?? 0) + 1);

  for (const key of Object.keys(eco.pastures)) if (!pens.has(Number(key))) delete eco.pastures[key];
  for (const [id, pen] of pens) {
    const rec: PastureRecord = (eco.pastures[String(id)] ??= { enclosureId: id, status: "lush", wear: 0, density: 0, overgrazedSec: 0 });
    rec.wear = pen.grass > 0 ? pen.wear / pen.grass : 0;
    rec.density = (residents.get(id) ?? 0) / Math.max(1, pen.tiles);
    if (rec.cloverUntil && rec.cloverUntil <= nowMs) delete rec.cloverUntil;
    const prev = rec.status;
    if (rec.wear >= 0.6 && (residents.get(id) ?? 0) > 0) {
      rec.overgrazedSec = Math.min(3600, rec.overgrazedSec + step);
      if (rec.overgrazedSec >= 120) rec.status = "overgrazed";
      else if (prev !== "overgrazed") rec.status = "grazed";
    } else {
      rec.overgrazedSec = Math.max(0, rec.overgrazedSec - step * 2);
      rec.status = prev === "overgrazed" || prev === "recovering" ? (rec.wear < 0.3 ? "lush" : "recovering") : rec.wear < 0.35 ? "lush" : "grazed";
    }
    if (prev !== "overgrazed" && rec.status === "overgrazed") {
      const text = `Pen ${id} is overgrazed — the grass is worn to dirt. Fewer animals, a stocked trough or a clover reseed will let it recover.`;
      pushLivingLog(living, "eco", text, "warn", nowMs);
      if (mayNote(living, "overgrazed-toast", 600_000, nowMs)) pushFarmEvent(state, text, "warn", nowMs, "living-overgrazed");
    } else if (prev === "recovering" && rec.status === "lush") {
      pushLivingLog(living, "eco", `Pen ${id}'s pasture has fully recovered.`, "success", nowMs);
    }
  }

  // Soil compaction: worn turf compacts, rested & rained-on turf loosens.
  for (const t of state.tiles) {
    if (!isMeadow(t)) continue;
    const key = String(tileIndex(t.x, t.z));
    const cur = eco.compaction[key] ?? 0;
    let next = cur;
    if (t.grazed > 0.8 && t.enclosureId !== null) next = cur + step / 1500;
    else if (cur > 0 && t.grazed < 0.5) {
      const clover = t.enclosureId !== null && (eco.pastures[String(t.enclosureId)]?.cloverUntil ?? 0) > nowMs;
      next = cur - (step / 900) * (rainy ? 2 : 1) * (clover ? 3 : 1);
    }
    next = clamp(next, 0, 1);
    if (next <= 0.001) delete eco.compaction[key];
    else eco.compaction[key] = Math.round(next * 1000) / 1000;
  }
}

/** Drop sluices off lost ditches and reservoir tiles that are no longer water. */
function cleanupIrrigation(state: FarmState, living: LivingState): void {
  const eco = living.eco;
  eco.sluices = eco.sluices.filter((s) => getTile(state, s.x, s.z)?.hasDitch === true);
  eco.reservoirs = eco.reservoirs.filter((r) => {
    r.tiles = r.tiles.filter((i) => state.tiles[i]?.ground === "water");
    return r.tiles.length > 0;
  });
}

/* ------------------------------------------------------------------ */
/* Player commands                                                     */
/* ------------------------------------------------------------------ */

const ok = (message: string, coinsDelta?: number): ActionResult => ({ ok: true, message, sound: "plant", coinsDelta });
const no = (message: string): ActionResult => ({ ok: false, message, sound: "error" });

function pay(state: FarmState, cost: number): boolean {
  if (state.coins < cost) return false;
  state.coins -= cost;
  return true;
}

function openTile(state: FarmState, x: number, z: number): FarmTile | null {
  if (!Number.isInteger(x) || !Number.isInteger(z)) return null;
  const t = getTile(state, x, z);
  if (!t || !state.unlockedParcels.includes(t.parcelId)) return null;
  return t;
}

export function designateReservoir(state: FarmState, living: LivingState, x: number, z: number, nowMs: number): ActionResult {
  const t = openTile(state, x, z);
  if (!t || t.ground !== "water") return no("Pick a pond tile to turn into a reservoir.");
  const idx = tileIndex(x, z);
  if (living.eco.reservoirs.some((r) => r.tiles.includes(idx))) return no("That pond is already a reservoir.");
  if (living.eco.reservoirs.length >= MAX_RESERVOIRS) return no(`You can keep up to ${MAX_RESERVOIRS} reservoirs.`);
  if (!pay(state, RESERVOIR_COST)) return no(`A reservoir weir costs ${RESERVOIR_COST} coins.`);
  const tiles = pondBody(state, x, z);
  const r: Reservoir = { id: `res-${Math.floor(nowMs)}-${idx}`, name: `Reservoir ${living.eco.reservoirs.length + 1}`, x, z, tiles, level: 0.6 };
  living.eco.reservoirs.push(r);
  pushLivingLog(living, "water", `${r.name} built: ${tiles.length} pond tiles now store rain for the ditches.`, "success", nowMs);
  return ok(`${r.name} stores rain water; while it's over 30% full its ditches reach higher ground.`, -RESERVOIR_COST);
}

export function removeReservoir(living: LivingState, id: string, nowMs: number): ActionResult {
  const before = living.eco.reservoirs.length;
  const r = living.eco.reservoirs.find((x) => x.id === id);
  living.eco.reservoirs = living.eco.reservoirs.filter((x) => x.id !== id);
  if (living.eco.reservoirs.length === before || !r) return no("That reservoir is already gone.");
  pushLivingLog(living, "water", `${r.name}'s weir was opened; the pond feeds ditches freely again.`, "info", nowMs);
  return ok(`${r.name} returned to an ordinary pond.`);
}

export function placeSluice(state: FarmState, living: LivingState, x: number, z: number, nowMs: number): ActionResult {
  const t = openTile(state, x, z);
  if (!t?.hasDitch) return no("Sluice gates go on irrigation ditch tiles.");
  if (living.eco.sluices.some((s) => s.x === x && s.z === z)) return no("There's already a sluice there.");
  if (living.eco.sluices.length >= MAX_SLUICES) return no(`Up to ${MAX_SLUICES} sluices.`);
  if (!pay(state, SLUICE_COST)) return no(`A sluice gate costs ${SLUICE_COST} coins.`);
  living.eco.sluices.push({ x, z, open: true });
  pushLivingLog(living, "water", `Sluice gate fitted at (${x}, ${z}).`, "success", nowMs);
  return ok("Sluice fitted — close it to stop water flowing past this ditch.", -SLUICE_COST);
}

export function toggleSluice(living: LivingState, x: number, z: number, open: boolean | undefined, nowMs: number): ActionResult {
  const s = living.eco.sluices.find((v) => v.x === x && v.z === z);
  if (!s) return no("No sluice there.");
  s.open = typeof open === "boolean" ? open : !s.open;
  if (living.eco.irrigationMode === "auto") living.eco.irrigationMode = "manual";
  pushLivingLog(living, "water", `Sluice (${x}, ${z}) ${s.open ? "opened" : "closed"}.`, "info", nowMs);
  return { ok: true, message: s.open ? "Sluice opened — water flows on." : "Sluice closed — downstream ditches will drain.", sound: "gate" };
}

export function removeSluice(living: LivingState, x: number, z: number): ActionResult {
  const n = living.eco.sluices.length;
  living.eco.sluices = living.eco.sluices.filter((v) => !(v.x === x && v.z === z));
  return n === living.eco.sluices.length ? no("No sluice there.") : { ok: true, message: "Sluice removed.", sound: "fence" };
}

export function plantPondPlants(state: FarmState, living: LivingState, x: number, z: number, nowMs: number): ActionResult {
  const t = openTile(state, x, z);
  if (!t || t.ground !== "water") return no("Reeds and lilies go in pond water.");
  if (living.eco.pond.plants >= 0.95) return no("The pond is already lush with reeds.");
  if (!pay(state, POND_PLANT_COST)) return no(`Reeds & lilies cost ${POND_PLANT_COST} coins.`);
  living.eco.pond.plants = clamp(living.eco.pond.plants + 0.2, 0, 1);
  living.eco.pond.quality = clamp(living.eco.pond.quality + 0.03, 0, 1);
  pushLivingLog(living, "water", "Planted reeds and water lilies — they soak up nutrients and shelter frogs.", "success", nowMs);
  return ok("Reeds & lilies planted: less algae, more frogs.", -POND_PLANT_COST);
}

export function rakeAlgae(state: FarmState, living: LivingState, nowMs: number): ActionResult {
  const pond = living.eco.pond;
  if (!state.tiles.some((t) => t.ground === "water")) return no("There's no pond to rake.");
  if (pond.algae < 0.1) return no("The pond is already clear.");
  if (!mayNote(living, "rake", 60_000, nowMs)) return no("The rake needs a minute to drip dry.");
  pond.algae = clamp(pond.algae - 0.3, 0, 1);
  pond.quality = clamp(pond.quality + 0.12, 0, 1);
  pushLivingLog(living, "water", "Raked a mat of algae off the pond — it makes a fine compost.", "success", nowMs);
  return { ok: true, message: "Algae raked out of the pond.", sound: "water" };
}

export function plantSapling(state: FarmState, living: LivingState, x: number, z: number, nowMs: number): ActionResult {
  const t = openTile(state, x, z);
  if (!t || !isMeadow(t) || t.structure || t.crop || t.hasDitch) return no("Saplings need open grass with nothing built on it.");
  if ((state.plans ?? []).some((p) => p.x === x && p.z === z)) return no("A blueprint is waiting on that tile.");
  if (state.animals.some((a) => Math.floor(a.x) === x && Math.floor(a.z) === z)) return no("An animal is standing there.");
  if (!pay(state, SAPLING_COST)) return no(`A sapling costs ${SAPLING_COST} coins.`);
  t.structure = { type: "wild_tree", placedAt: nowMs, variantSeed: hash32(x, z, Math.floor(nowMs)) / 4294967296, treeAge: 0.04 };
  t.wildflower = Math.min(t.wildflower, 0.3);
  living.stats.saplingsSprouted++;
  pushLivingLog(living, "eco", `Planted a sapling at (${x}, ${z}). In time it will shade the herd and shelter owls.`, "success", nowMs);
  return ok("Sapling planted — trees shelter owls and spread their own seedlings.", -SAPLING_COST);
}

export function sowWildflowers(state: FarmState, living: LivingState, x: number, z: number, nowMs: number): ActionResult {
  const t = openTile(state, x, z);
  if (!t || !isMeadow(t) || t.structure || t.crop) return no("Scatter wildflower seed on open meadow.");
  if (!pay(state, WILDFLOWER_SOW_COST)) return no(`A seed bag costs ${WILDFLOWER_SOW_COST} coins.`);
  let n = 0;
  for (const [dx, dz] of [[0, 0], ...DIRS4] as Array<readonly [number, number]>) {
    const v = getTile(state, x + dx, z + dz);
    if (!v || !state.unlockedParcels.includes(v.parcelId) || !isMeadow(v) || v.structure || v.crop) continue;
    v.wildflower = Math.max(v.wildflower, 0.5);
    v.grazed = Math.min(v.grazed, 0.3);
    n++;
  }
  living.stats.wildflowersSeeded += n;
  pushLivingLog(living, "eco", `Scattered wildflower seed over ${n} tiles — pollinators will follow.`, "success", nowMs);
  return ok(`Sowed wildflowers on ${n} tiles.`, -WILDFLOWER_SOW_COST);
}

export function reseedPasture(state: FarmState, living: LivingState, enclosureId: number, nowMs: number): ActionResult {
  if (!Number.isInteger(enclosureId) || !state.tiles.some((t) => t.enclosureId === enclosureId)) return no("That pen no longer exists.");
  if (!pay(state, CLOVER_RESEED_COST)) return no(`Clover seed costs ${CLOVER_RESEED_COST} coins.`);
  for (const t of state.tiles) {
    if (t.enclosureId !== enclosureId || !isMeadow(t)) continue;
    t.grazed = t.grazed * 0.5;
    const key = String(tileIndex(t.x, t.z));
    const c = living.eco.compaction[key];
    if (c !== undefined) {
      const next = c * 0.4;
      if (next <= 0.001) delete living.eco.compaction[key];
      else living.eco.compaction[key] = next;
    }
  }
  const rec = (living.eco.pastures[String(enclosureId)] ??= { enclosureId, status: "recovering", wear: 0, density: 0, overgrazedSec: 0 });
  rec.cloverUntil = nowMs + CLOVER_BOOST_MS;
  rec.overgrazedSec = 0;
  if (rec.status === "overgrazed") rec.status = "recovering";
  pushLivingLog(living, "eco", `Reseeded pen ${enclosureId} with clover — the turf will knit back quickly for a day.`, "success", nowMs);
  return ok("Clover sown: pasture regrows 2.5× faster for a day.", -CLOVER_RESEED_COST);
}

/** Tile classification for the parchment mini-map. */
export function miniMapColor(t: FarmTile): string {
  if (t.ground === "water") return "#6f9fb8";
  if (t.structure) {
    const ty = t.structure.type;
    if (ty === "wild_tree") return t.structure.treeDead ? "#8a7a5c" : (t.structure.treeAge ?? 1) < 0.25 ? "#8fb86a" : "#4f7d45";
    if (ty === "fence" || ty === "gate") return "#8b6a43";
    if (ty === "hedgerow") return "#5e8a47";
    if (ty === "rock") return "#9b968a";
    return "#b07a4f";
  }
  if (t.crop) return "#c9a54a";
  if (t.ground === "soil") return "#9a7650";
  if (t.ground === "path") return "#d4c39b";
  if (t.wildflower >= 0.35) return "#c6a9cf";
  if (t.grazed > 0.6) return "#c2b27a";
  return "#a9c48a";
}

export function worldSize(): number {
  return WORLD_SIZE;
}
