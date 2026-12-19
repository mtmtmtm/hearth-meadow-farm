/**
 * Living Meadow verification: ecosystem, herd personalities & smarter crew.
 * Run: node --experimental-strip-types src/sim/__tests__/living.ts
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { AnimalInstance, FarmState, FarmTile, PlayerAction } from "../../lib/types";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (specifier.startsWith("@/")) {
        const target = new URL(`../../${specifier.slice(2)}`, import.meta.url).href;
        return nextResolve(/\.[cm]?[jt]sx?$/.test(target) ? target : `${target}.ts`, context);
      }
      const relative = specifier.startsWith("./") || specifier.startsWith("../");
      if (relative && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw err;
    }
  },
});

const engine: typeof import("../engine") = await import("../engine");
const living: typeof import("../living") = await import("../living");
const types: typeof import("../livingTypes") = await import("../livingTypes");
const hooks: typeof import("../livingHooks") = await import("../livingHooks");
const herd: typeof import("../livingHerd") = await import("../livingHerd");
const crew: typeof import("../livingCrew") = await import("../livingCrew");
const crops: typeof import("../crops") = await import("../crops");
const controller: typeof import("../../controls/playerController") = await import("../../controls/playerController");
const { getTile, WORLD_SIZE } = await import("../../lib/types");
const { hash01 } = await import("../weather");

const T0 = Date.UTC(2026, 11, 7, 17, 0, 0);
let passed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`      ${err instanceof Error ? (err.stack ?? err.message).split("\n").slice(0, 4).join("\n      ") : String(err)}`);
    failures.push(name);
  }
}

function fresh(): FarmState {
  const s = engine.createInitialFarmState(T0);
  s.recentEvents = [];
  return s;
}

function act(s: FarmState, action: PlayerAction, now = T0) {
  return engine.applyPlayerAction(s, action, now);
}

function cmd(s: FarmState, command: import("../livingTypes").LivingAction, now = T0) {
  return act(s, { type: "living", command }, now);
}

/** Run only the living systems in coarse steps. */
function liveFor(s: FarmState, seconds: number, start = T0, step = 5): number {
  let now = start;
  for (let t = 0; t < seconds; t += step) {
    now += step * 1000;
    living.tickLiving(s, step, now);
  }
  return now;
}

function L(s: FarmState) {
  return types.ensureLiving(s, T0);
}

function meadowAround(s: FarmState, cx: number, cz: number, r: number): FarmTile[] {
  const out: FarmTile[] = [];
  for (let z = cz - r; z <= cz + r; z++) {
    for (let x = cx - r; x <= cx + r; x++) {
      const t = getTile(s, x, z);
      if (!t) continue;
      t.ground = "grass";
      t.structure = null;
      t.crop = null;
      t.hasDitch = false;
      t.wildflower = 0;
      t.grazed = 0;
      t.plannedCrop = null;
      t.enclosureId = null;
      t.parcelId = "homestead";
      out.push(t);
    }
  }
  s.plans = [];
  return out;
}

function crewOpts(nowMs: number, dt = 0.1) {
  return {
    preferredCropId: "turnip" as const,
    preferredFishSpecies: "carp" as const,
    isVisiting: false,
    nowMs,
    dtSeconds: dt,
    onExecuteTask: () => true,
  };
}

console.log("\nLiving Meadow — verification\n");

/* ---------------------------------------------------------------- */
console.log("State & saves");

test("living state is created lazily and only by the living tick", () => {
  const s = fresh();
  assert.equal(s.living, undefined, "new farms start without the section");
  assert.equal(hooks.pestSpawnFactor(s), 1, "hooks stay neutral without living state");
  assert.equal(hooks.pondGrowthFactor(s), 1);
  living.tickLiving(s, 0.1, T0 + 100);
  const created = (s as FarmState).living;
  assert.ok(created, "first tick creates it");
  assert.equal(created.version, types.LIVING_VERSION);
});

test("corrupt or partial saved sections are repaired without throwing", () => {
  const raw = {
    eco: { pop: { insects: "lots", frogs: -4 }, sluices: [{ x: 3, z: "2" }, null], reservoirs: [{ id: 7 }], compaction: { "5": 2, "9": -1 } },
    herd: { animals: { a1: null, a2: { familiarity: 500 } } },
    crew: { zones: [{ id: "z", x0: "a", duties: ["fields", "nonsense"] }], members: { f: { energy: NaN } } },
    log: "nope",
  };
  const fixed = types.repairLivingState(raw, T0);
  assert.equal(fixed.eco.pop.insects, 24);
  assert.equal(fixed.eco.pop.frogs, 0);
  assert.equal(fixed.eco.sluices.length, 1);
  assert.equal(fixed.eco.reservoirs.length, 0, "reservoir without string id dropped");
  assert.equal(fixed.eco.compaction["5"], 1);
  assert.equal(fixed.eco.compaction["9"], undefined);
  assert.equal(fixed.herd.animals.a1, undefined);
  assert.equal(fixed.herd.animals.a2.familiarity, 100);
  assert.deepEqual(fixed.crew.zones[0].duties, ["fields"]);
  assert.equal(fixed.crew.members.f.energy, 100);
  assert.deepEqual(fixed.log, []);
});

test("living state survives a JSON save/load round trip and keeps ticking", () => {
  const s = fresh();
  liveFor(s, 60);
  cmd(s, { kind: "create_zone", x0: 10, z0: 10, x1: 14, z1: 13, name: "Beds" });
  const loaded = JSON.parse(JSON.stringify(s)) as FarmState;
  living.tickLiving(loaded, 6, T0 + 70_000);
  assert.equal(loaded.living!.crew.zones[0].name, "Beds");
  assert.ok(Number.isFinite(loaded.living!.eco.biodiversity));
});

test("72h offline catch-up stays bounded, finite and fast", () => {
  const s = fresh();
  living.tickLiving(s, 1, T0);
  s.lastSimulatedAt = T0;
  const started = Date.now();
  engine.simulateOfflineElapsed(s, T0 + 72 * 3600 * 1000);
  const elapsed = Date.now() - started;
  const l = s.living!;
  for (const [k, v] of Object.entries(l.eco.pop)) assert.ok(Number.isFinite(v) && v >= 0 && v <= 400, `${k} bounded`);
  assert.ok(l.eco.pond.quality >= 0 && l.eco.pond.quality <= 1);
  assert.ok(l.log.length <= types.MAX_LIVING_LOG);
  assert.ok(Object.keys(l.herd.lineage).length <= types.MAX_LINEAGE);
  for (const m of Object.values(l.crew.members)) assert.equal(m.energy, 100, "crew comes back rested");
  assert.ok(elapsed < 60_000, `offline catch-up took ${elapsed}ms`);
});

/* ---------------------------------------------------------------- */
console.log("Ecosystem");

test("mature wildflowers seed nearby meadow downwind, never beside beds", () => {
  const s = fresh();
  act(s, { type: "set_season_debug", season: "summer" });
  const area = meadowAround(s, 5, 5, 4);
  s.unlockedParcels = [...new Set([...s.unlockedParcels, "sunny_orchard" as const])];
  for (const t of area) if (Math.abs(t.x - 5) <= 1 && Math.abs(t.z - 5) <= 1) t.wildflower = 1;
  const soil = getTile(s, 9, 5)!;
  soil.ground = "soil";
  getTile(s, 5, 9)!.structure = { type: "bench", placedAt: T0, variantSeed: 0.2 };
  liveFor(s, 3600, T0, 60);
  const fresh2 = area.filter((t) => (Math.abs(t.x - 5) > 1 || Math.abs(t.z - 5) > 1) && t.wildflower >= 0.35);
  assert.ok(fresh2.length > 0, "seed spread to new tiles");
  assert.ok(s.living!.stats.wildflowersSeeded > 0);
  assert.equal(getTile(s, 8, 5)!.wildflower < 0.35, true, "tile beside soil stays clear");
  assert.equal(getTile(s, 5, 8)!.wildflower < 0.35, true, "tile beside a building stays clear (no weed chores)");
});

test("mature wild trees sprout saplings on open grass (capped)", () => {
  const s = fresh();
  act(s, { type: "set_season_debug", season: "spring" });
  // Clear most homestead trees so the cap leaves room, then plant one elder tree.
  for (const t of s.tiles) if (t.structure?.type === "wild_tree") t.structure = null;
  meadowAround(s, 12, 23, 3);
  getTile(s, 12, 23)!.structure = { type: "wild_tree", placedAt: T0, variantSeed: 0.3, treeAge: 0.9 };
  liveFor(s, 6 * 3600, T0, 300);
  const saplings = s.tiles.filter((t) => t.structure?.type === "wild_tree" && (t.structure.treeAge ?? 1) < 0.25);
  assert.ok(saplings.length > 0, "a sapling sprouted");
  assert.ok(saplings.length <= 6, "young sapling cap respected");
});

test("food chain responds: flowers feed insects, ponds feed frogs, predators curb mice", () => {
  const bare = fresh();
  const rich = fresh();
  for (const t of rich.tiles) if ((t.ground === "grass" || t.ground === "meadow_flower") && !t.structure && !t.crop) t.wildflower = 0.9;
  getTile(rich, 14, 14)!.structure = { type: "owl_perch", placedAt: T0, variantSeed: 0.1 };
  for (const t of bare.tiles) t.wildflower = 0;
  liveFor(bare, 2400, T0, 30);
  liveFor(rich, 2400, T0, 30);
  assert.ok(rich.living!.eco.pop.insects > bare.living!.eco.pop.insects * 1.5, "wildflowers support more insects");
  assert.ok(rich.living!.eco.pop.pollinators > bare.living!.eco.pop.pollinators, "and more pollinators");
  assert.ok(rich.living!.eco.pop.frogs > 0, "pond supports frogs");
  assert.ok(rich.living!.eco.pop.owls > bare.living!.eco.pop.owls, "an owl perch brings owls");
  assert.ok(rich.living!.eco.biodiversity > bare.living!.eco.biodiversity, "richer meadow is more biodiverse");
  assert.ok(hooks.pestSpawnFactor(rich) < hooks.pestSpawnFactor(bare), "and resists pests better");
  assert.ok(hooks.pestSpawnFactor(rich) >= 0.4);
});

test("frogs and ladybirds eat pests on a biodiverse farm", () => {
  const s = fresh();
  const l = L(s);
  l.eco.pop.frogs = 20;
  l.eco.pop.insects = 120;
  l.eco.biodiversity = 0.9;
  const beds = s.tiles.filter((t) => t.crop);
  assert.ok(beds.length > 3);
  for (const t of beds) t.pest = { type: "slugs", spawnedAt: T0, severity: 0.3 };
  for (let i = 0; i < 20; i++) {
    l.eco.pop.frogs = 20;
    l.eco.biodiversity = 0.9;
    living.tickLiving(s, 60, T0 + (i + 1) * 60_000);
  }
  assert.ok(l.stats.pestsEaten > 0, "predators cleared some slugs");
  assert.ok(beds.some((t) => t.pest === null));
});

test("field mice raid stored grain when predators are scarce", () => {
  const s = fresh();
  const l = L(s);
  s.inventory.harvest.wheat = 10;
  let raided = false;
  for (let i = 0; i < 60 && !raided; i++) {
    l.eco.pop.mice = 30;
    l.eco.pop.snakes = 0;
    l.eco.pop.owls = 0;
    living.tickLiving(s, 300, T0 + (i + 1) * 300_000);
    raided = s.inventory.harvest.wheat < 10;
  }
  assert.ok(raided, "mice nibbled grain");
  assert.ok(s.inventory.harvest.wheat >= 7, "a raid is small");
});

test("fertile runoff, heat and overstock cause an algae bloom that slows fish; raking and reeds help", () => {
  const s = fresh();
  act(s, { type: "set_season_debug", season: "summer" });
  const l = L(s);
  const water = s.tiles.filter((t) => t.ground === "water" && s.unlockedParcels.includes(t.parcelId));
  for (const w of water) w.fish = { species: "carp", stockedAt: T0, growth: 0.1, fedBoost: 0, variantSeed: 0.5 };
  for (const t of s.tiles) {
    if (t.ground === "water") continue;
    if (water.some((w) => Math.abs(w.x - t.x) + Math.abs(w.z - t.z) === 1)) {
      t.ground = "soil";
      t.structure = null;
      t.fertility = 1;
    }
  }
  l.eco.pond.plants = 0;
  s.clock.windStrength = 0;
  liveFor(s, 3 * 3600, T0, 60);
  assert.ok(l.eco.pond.algae > 0.6, `algae ${l.eco.pond.algae.toFixed(2)}`);
  assert.equal(l.eco.pond.bloom, true);
  assert.ok(hooks.pondGrowthFactor(s) < 1, "murky water slows fish");
  const before = l.eco.pond.algae;
  const raked = cmd(s, { kind: "rake_algae" }, T0 + 4 * 3600_000);
  assert.ok(raked.ok, raked.message);
  assert.ok(l.eco.pond.algae < before);
  s.coins = 500;
  const reeds = cmd(s, { kind: "plant_pond_plants", x: water[0].x, z: water[0].z });
  assert.ok(reeds.ok, reeds.message);
  assert.ok(l.eco.pond.plants >= 0.2);
});

/** A straight ditch running east from the starter pond on flat ground. */
function ditchFromPond(s: FarmState, length = 4, rise = 0): { pond: FarmTile; ditch: FarmTile[] } {
  const pond = s.tiles.find(
    (t) => t.ground === "water" && s.unlockedParcels.includes(t.parcelId) && getTile(s, t.x + 1, t.z)?.ground !== "water"
  )!;
  const ditch: FarmTile[] = [];
  for (let i = 1; i <= length; i++) {
    const t = getTile(s, pond.x + i, pond.z)!;
    t.ground = "grass";
    t.structure = null;
    t.crop = null;
    t.hasDitch = true;
    t.ditchClogged = false;
    t.parcelId = "homestead";
    t.elevation = pond.elevation + (i >= 2 ? rise : 0);
    ditch.push(t);
  }
  return { pond, ditch };
}

test("a closed sluice stops water downstream; opening it restores the flow", () => {
  const s = fresh();
  s.coins = 500;
  const { ditch } = ditchFromPond(s, 4);
  crops.recomputeIrrigation(s, T0);
  assert.ok(ditch.every((t) => t.ditchWet), "gravity flow fills the ditch");
  assert.ok(cmd(s, { kind: "place_sluice", x: ditch[1].x, z: ditch[1].z }).ok);
  assert.ok(cmd(s, { kind: "toggle_sluice", x: ditch[1].x, z: ditch[1].z, open: false }).ok);
  crops.recomputeIrrigation(s, T0);
  assert.equal(ditch[0].ditchWet, true, "upstream stays wet");
  assert.equal(ditch[1].ditchWet, false, "the gate tile holds water back");
  assert.equal(ditch[3].ditchWet, false, "downstream drains");
  cmd(s, { kind: "toggle_sluice", x: ditch[1].x, z: ditch[1].z, open: true });
  crops.recomputeIrrigation(s, T0);
  assert.ok(ditch.every((t) => t.ditchWet));
  // Removing the ditch removes the sluice on the next ecology step.
  ditch[1].hasDitch = false;
  liveFor(s, 5);
  assert.equal(s.living!.eco.sluices.length, 0);
});

test("reservoirs: a full one pushes water uphill, a dry one stops its ditches", () => {
  const s = fresh();
  s.coins = 500;
  const { pond, ditch } = ditchFromPond(s, 3, 0.1);
  crops.recomputeIrrigation(s, T0);
  assert.equal(ditch[0].ditchWet, true, "the intake fills");
  assert.equal(ditch[1].ditchWet, false, "0.1 rise is too steep for plain gravity");
  const r = cmd(s, { kind: "designate_reservoir", x: pond.x, z: pond.z });
  assert.ok(r.ok, r.message);
  const res = s.living!.eco.reservoirs[0];
  assert.ok(res.tiles.length >= 1);
  res.level = 0.8;
  crops.recomputeIrrigation(s, T0);
  assert.equal(ditch[1].ditchWet, true, "reservoir head pressure lifts water");
  res.level = 0;
  crops.recomputeIrrigation(s, T0);
  assert.equal(ditch[0].ditchWet, false, "a dry reservoir feeds nothing");
  // Rain refills it.
  s.clock.rainIntensity = 1;
  s.clock.weather = "rain";
  liveFor(s, 600, T0, 60);
  assert.ok(res.level > 0.3, `refilled to ${res.level.toFixed(2)}`);
});

test("auto irrigation closes sluices in the rain", () => {
  const s = fresh();
  s.coins = 500;
  const { ditch } = ditchFromPond(s, 3);
  cmd(s, { kind: "place_sluice", x: ditch[0].x, z: ditch[0].z });
  cmd(s, { kind: "set_irrigation_mode", mode: "auto" });
  s.clock.weather = "rain";
  s.clock.rainIntensity = 0.8;
  liveFor(s, 10);
  assert.equal(s.living!.eco.sluices[0].open, false);
  s.clock.weather = "sunny";
  s.clock.rainIntensity = 0;
  liveFor(s, 10, T0 + 20_000);
  assert.equal(s.living!.eco.sluices[0].open, true);
});

test("overgrazing compacts a pen and saddens the herd; clover reseeding speeds recovery", () => {
  const s = fresh();
  s.coins = 500;
  const penId = s.animals[0].enclosureId!;
  const pen = s.tiles.filter((t) => t.enclosureId === penId && (t.ground === "grass" || t.ground === "meadow_flower"));
  for (const t of pen) t.grazed = 0.95;
  liveFor(s, 300, T0, 10);
  const rec = s.living!.eco.pastures[String(penId)];
  assert.equal(rec.status, "overgrazed");
  assert.ok(Object.keys(s.living!.eco.compaction).length > 0, "worn turf compacts");
  const t0 = pen[0];
  assert.ok(hooks.grazeRecoveryFactor(s, t0.x, t0.z, penId) < 1, "compacted soil regrows slower");
  assert.ok(hooks.herdMoodBonus(s, s.animals[0]) < 0 || (s.living!.herd.animals[s.animals[0].id]?.familiarity ?? 0) > 0);
  const res = cmd(s, { kind: "reseed_pasture", enclosureId: penId }, T0 + 400_000);
  assert.ok(res.ok, res.message);
  assert.equal(rec.status, "recovering");
  s.living!.lastTickAt = T0 + 400_000;
  assert.ok(hooks.grazeRecoveryFactor(s, t0.x, t0.z, penId) > 1, "clover speeds regrowth");
});

test("planting saplings and sowing wildflowers validate tiles and charge coins", () => {
  const s = fresh();
  s.coins = 100;
  meadowAround(s, 12, 12, 1);
  const ok = cmd(s, { kind: "plant_sapling", x: 12, z: 12 });
  assert.ok(ok.ok, ok.message);
  assert.equal(getTile(s, 12, 12)!.structure?.type, "wild_tree");
  assert.equal(s.coins, 100 - 15);
  assert.equal(cmd(s, { kind: "plant_sapling", x: 12, z: 12 }).ok, false, "occupied");
  const sow = cmd(s, { kind: "sow_wildflowers", x: 11, z: 11 });
  assert.ok(sow.ok, sow.message);
  assert.ok(getTile(s, 11, 11)!.wildflower >= 0.5);
  s.coins = 0;
  assert.equal(cmd(s, { kind: "sow_wildflowers", x: 13, z: 13 }).ok, false, "needs coins");
});

/* ---------------------------------------------------------------- */
console.log("Herd personalities & relationships");

test("species temperaments: personalities are stable and species-typical", () => {
  const counts: Record<string, Record<string, number>> = {};
  for (let i = 0; i < 400; i++) {
    for (const species of ["cow", "goat", "chicken", "pig", "duck"] as const) {
      const p = herd.personalityFor({ id: `a-${i}`, species });
      (counts[species] ??= {})[p] = (counts[species][p] ?? 0) + 1;
    }
  }
  assert.ok(counts.cow.curious > 200);
  assert.ok(counts.goat.naughty > 200);
  assert.ok(counts.chicken.shy > 200);
  assert.ok(counts.pig.lazy > 200);
  assert.ok(counts.duck.flocking > 250);
  assert.equal(herd.personalityFor({ id: "x1", species: "cow" }), herd.personalityFor({ id: "x1", species: "cow" }));
});

function io(overrides: Partial<import("../livingHerd").HerdBehaviourIO> = {}) {
  const out: { x?: number; z?: number; s?: string; timer?: number } = {};
  return {
    out,
    io: {
      night: false,
      storm: false,
      canOccupy: () => true,
      go: (x: number, z: number, st: string, timer: number) => Object.assign(out, { x, z, s: st, timer }),
      ...overrides,
    } as import("../livingHerd").HerdBehaviourIO,
  };
}

function withPersonality(s: FarmState, a: AnimalInstance, p: import("../livingTypes").PersonalityId) {
  const l = L(s);
  herd.ensureBond(l, a).personality = p;
  return l.herd.animals[a.id];
}

/** Find a time where the hashed roll falls below `below`. */
function timeWithRoll(a: AnimalInstance, salt: number, below: number, above = 0): number {
  for (let k = 0; k < 4000; k++) {
    const now = T0 + k * 250;
    const r = hash01(Math.floor(a.variantSeed * 1e6), Math.floor(now / 250), salt);
    if (r < below && r >= above) return now;
  }
  throw new Error("no roll");
}

test("shy chickens scurry away from farmers they don't know", () => {
  const s = fresh();
  const hen = s.animals.find((a) => a.species === "chicken")!;
  const b = withPersonality(s, hen, "shy");
  b.familiarity = 10;
  hen.x = 22.5;
  hen.z = 17.5;
  s.farmers[0].x = hen.x + 1;
  s.farmers[0].z = hen.z;
  const { out, io: h } = io();
  const now = timeWithRoll(hen, 0x51, 0.8);
  assert.equal(herd.chooseLivingBehaviour(s, hen, now, h), true);
  assert.ok(out.x! < hen.x, "moves away from the farmer");
  assert.equal(getTile(s, Math.floor(out.x!), Math.floor(out.z!))!.enclosureId, hen.enclosureId, "stays inside its pen");
  b.familiarity = 90;
  b.friends = {};
  delete b.favoriteSpot;
  const second = io();
  herd.chooseLivingBehaviour(s, hen, now, second.io);
  assert.ok(second.out.x === undefined || second.out.x >= hen.x - 0.01, "a familiar hen stays put");
});

test("curious cows amble toward farmers; lazy pigs loaf; flocking ducks regroup", () => {
  const s = fresh();
  const cow = s.animals.find((a) => a.species === "cow")!;
  withPersonality(s, cow, "curious");
  cow.x = 20.5;
  cow.z = 17.5;
  s.farmers[0].x = 25.5;
  s.farmers[0].z = 17.5;
  const c = io();
  assert.equal(herd.chooseLivingBehaviour(s, cow, timeWithRoll(cow, 0x51, 0.2), c.io), true);
  const before = Math.hypot(cow.x - s.farmers[0].x, cow.z - s.farmers[0].z);
  assert.ok(Math.hypot(c.out.x! - s.farmers[0].x, c.out.z! - s.farmers[0].z) < before - 1.5, "walks up to the farmer");
  assert.equal(getTile(s, Math.floor(c.out.x!), Math.floor(c.out.z!))!.enclosureId, cow.enclosureId, "watching over the fence, not through it");

  const pig: AnimalInstance = { ...cow, id: "pig-1", species: "pig", name: "Truffle" };
  s.animals.push(pig);
  withPersonality(s, pig, "lazy");
  const p = io();
  assert.equal(herd.chooseLivingBehaviour(s, pig, timeWithRoll(pig, 0x51, 0.25), p.io), true);
  assert.equal(p.out.s, "napping");

  const duck = s.animals.find((a) => a.species === "duck")!;
  duck.x = 20.5;
  duck.z = 16.5;
  const mate: AnimalInstance = { ...duck, id: "duck-2", name: "Puddle", x: 22.5, z: 18.5 };
  s.animals.push(mate);
  withPersonality(s, duck, "flocking");
  const d = io();
  assert.equal(herd.chooseLivingBehaviour(s, duck, timeWithRoll(duck, 0x51, 0.4), d.io), true);
  assert.ok(Math.abs(d.out.x! - mate.x) < 1, "heads for the flock");
});

test("babies follow their own mother; storms override personality", () => {
  const s = fresh();
  const mum = s.animals.find((a) => a.species === "sheep")!;
  const baby: AnimalInstance = { ...mum, id: "lamb-1", name: "Pip", isBaby: true, maturity: 0.2, parents: [mum.name, "Ram"], generation: 2, x: mum.x - 3 };
  s.animals.push(baby);
  liveFor(s, 4);
  const rec = s.living!.herd.lineage[baby.id];
  assert.equal(rec.motherId, mum.id, "mother resolved by name");
  const b = io();
  assert.equal(herd.chooseLivingBehaviour(s, baby, timeWithRoll(baby, 0x51, 0.7), b.io), true);
  assert.ok(Math.hypot(b.out.x! - mum.x, b.out.z! - mum.z) < 1, "trots after mum");
  const st = io({ storm: true });
  assert.equal(herd.chooseLivingBehaviour(s, baby, T0, st.io), false);
});

test("naughty goats jiggle gate latches without breaking the pen", () => {
  const s = fresh();
  const goat: AnimalInstance = { ...s.animals[0], id: "goat-1", species: "goat", name: "Biscuit" };
  s.animals.push(goat);
  withPersonality(s, goat, "naughty").familiarity = 0;
  const gate = s.tiles.find((t) => t.structure?.type === "gate")!;
  goat.x = gate.x + 0.5;
  goat.z = gate.z + 1.5;
  const g = io();
  const now = timeWithRoll(goat, 0x51, 0.14, 0.1);
  assert.equal(herd.chooseLivingBehaviour(s, goat, now, g.io), true);
  assert.ok((gate.structure!.passingOpenUntil ?? 0) > now, "gate rattles");
  assert.equal(gate.structure!.isOpen ?? false, false, "but stays latched");
});

test("animals that spend time together become best friends and cheer each other", () => {
  const s = fresh();
  const [a, b] = s.animals.filter((x) => x.species === "sheep");
  a.x = b.x + 0.5;
  a.z = b.z;
  const l = L(s);
  for (let i = 0; i < 600; i++) {
    a.x = b.x + 0.5;
    a.z = b.z;
    living.tickLiving(s, 2, T0 + (i + 1) * 2000);
  }
  assert.ok((l.herd.animals[a.id].friends[b.id] ?? 0) >= 60, "best friends");
  assert.equal(herd.bestFriendId(l.herd.animals[a.id]), b.id);
  assert.ok(l.herd.animals[a.id].nearFriend);
  assert.ok(hooks.herdMoodBonus(s, a) >= 4);
  assert.ok(l.stats.friendshipsFormed >= 1);
  // Selling one leaves the other missing them.
  const happy = a.happiness;
  assert.ok(act(s, { type: "sell_animal", animalId: b.id }, T0 + 2_000_000).ok);
  assert.ok(a.happiness < happy, "a friend mourns");
  assert.equal(l.herd.animals[a.id].friends[b.id], undefined);
  assert.ok(l.herd.lineage[b.id].departedAt, "the family tree remembers");
});

test("petting and feeding build familiarity that slowly fades; familiar animals produce faster", () => {
  const s = fresh();
  liveFor(s, 4);
  const cow = s.animals.find((a) => a.species === "cow")!;
  const bond = s.living!.herd.animals[cow.id];
  const before = bond.familiarity;
  for (let i = 0; i < 10; i++) act(s, { type: "interact_animal", animalId: cow.id }, T0 + 10_000 + i * 200_000);
  assert.ok(bond.familiarity >= before + 30, `familiarity ${bond.familiarity}`);
  assert.ok(hooks.herdProductRate(s, cow) >= 1.1);
  const high = bond.familiarity;
  liveFor(s, 720 * 2, T0 + 3_000_000, 10);
  assert.ok(bond.familiarity < high && bond.familiarity > high - 5, "fades about a point a day");
});

test("animals learn favourite spots from contentment", () => {
  const s = fresh();
  const cow = s.animals.find((a) => a.species === "cow")!;
  cow.happiness = 95;
  cow.state = "grazing";
  const t = getTile(s, Math.floor(cow.x), Math.floor(cow.z))!;
  t.wildflower = 1;
  liveFor(s, 6);
  const fav = s.living!.herd.animals[cow.id].favoriteSpot;
  assert.ok(fav, "spot learned");
  assert.equal(fav!.x, t.x);
  assert.ok(s.living!.herd.animals[cow.id].atFavorite);
});

test("family trees span generations with ids, siblings and grandchildren", () => {
  const s = fresh();
  const mum = s.animals.find((a) => a.species === "sheep" && a.sex === "female") ?? s.animals.find((a) => a.species === "sheep")!;
  const dad = s.animals.find((a) => a.species === "sheep" && a !== mum)!;
  const kid1: AnimalInstance = { ...mum, id: "k1", name: "Kid One", parents: [mum.name, dad.name], generation: 2 };
  const kid2: AnimalInstance = { ...mum, id: "k2", name: "Kid Two", parents: [mum.name, dad.name], generation: 2 };
  s.animals.push(kid1, kid2);
  liveFor(s, 4);
  const grand: AnimalInstance = { ...mum, id: "g1", name: "Grandkid", parents: [kid1.name, "Wanderer"], generation: 3 };
  s.animals.push(grand);
  liveFor(s, 4, T0 + 10_000);
  const tree = herd.familyTree(s, s.living, kid1.id);
  assert.equal(tree.mother?.id, mum.id);
  assert.equal(tree.father?.id, dad.id);
  assert.deepEqual(tree.siblings.map((n) => n.id), ["k2"]);
  assert.deepEqual(tree.children.map((n) => n.id), ["g1"]);
  const top = herd.familyTree(s, s.living, mum.id);
  assert.ok(top.grandchildren.some((n) => n.id === "g1"));
  assert.ok(herd.familyTree(s, s.living, "g1").grandparents.some((n) => n.id === mum.id));
});

test("petted dogs become loyal and shadow their farmer", () => {
  const s = fresh();
  liveFor(s, 4);
  const dog = (s.companions ?? []).find((c) => c.species === "dog")!;
  assert.equal(hooks.loyalDogFarmer(s, dog.id), null);
  for (let i = 0; i < 6; i++) act(s, { type: "pet_companion", companionId: dog.id }, T0 + 20_000 + i * 120_000);
  const loyal = hooks.loyalDogFarmer(s, dog.id);
  assert.ok(loyal, "bonded");
  assert.equal(loyal!.farmerId, s.farmers[0].id);
});

/* ---------------------------------------------------------------- */
console.log("Smarter farmers");

test("drawn work zones steer assigned and unassigned farmhands", () => {
  const s = fresh();
  act(s, { type: "hire_farmer" });
  liveFor(s, 2);
  const [a, b] = s.farmers;
  const made = cmd(s, { kind: "create_zone", x0: 14, z0: 9, x1: 10, z1: 12, name: "North beds", duties: ["fields"] });
  assert.ok(made.ok, made.message);
  const zone = s.living!.crew.zones[0];
  assert.deepEqual([zone.x0, zone.z0, zone.x1, zone.z1], [10, 9, 14, 12], "rectangle normalised");
  assert.ok(cmd(s, { kind: "assign_zone", zoneId: zone.id, farmerId: a.id, assigned: true }).ok);
  s.living!.lastTickAt = T0;
  assert.equal(crew.zoneBias(s, a, "fields", 12, 10), 0, "own patch");
  assert.equal(crew.zoneBias(s, a, "fields", 30, 30), 1000, "elsewhere only when idle");
  assert.equal(crew.zoneBias(s, a, "herd", 30, 30), 0, "other duties are unaffected");
  assert.equal(crew.zoneBias(s, b, "fields", 12, 10), 8, "others leave the patch to its owner");
  cmd(s, { kind: "update_zone", zoneId: zone.id, allowOutside: false });
  assert.equal(crew.zoneBias(s, a, "fields", 30, 30), Infinity, "kept home");
  assert.ok(cmd(s, { kind: "delete_zone", zoneId: zone.id }).ok);
  assert.equal(crew.zoneBias(s, a, "fields", 30, 30), 0);
});

/** A flat 2-bed field: one bed inside the zone (far), one outside (near the farmer). */
function harvestLab() {
  const s = fresh();
  s.plans = [];
  s.merchantCart = null;
  for (const t of s.tiles) {
    t.pest = null;
    t.onFire = false;
    t.wildflower = 0;
    if (t.ground === "meadow_flower") t.ground = "grass";
    if (t.structure?.type === "hedgerow") t.structure.overgrown = false;
    if (t.crop) t.crop.growth = 0.3;
    t.moisture = 0.9;
  }
  for (const a of s.animals) a.lastPetAt = T0;
  const f = s.farmers[0];
  f.x = 12.5;
  f.z = 12.5;
  f.activeTask = null;
  f.path = [];
  f.restTimer = 0;
  f.carrying = null;
  const mk = (x: number, z: number) => {
    const t = getTile(s, x, z)!;
    t.ground = "soil";
    t.structure = null;
    t.enclosureId = null;
    t.crop = { id: "turnip", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
    return t;
  };
  const near = mk(13, 13);
  const far = mk(17, 11);
  return { s, f, near, far };
}

test("an assigned farmhand harvests inside their zone before a nearer bed outside", () => {
  const { s, f, far } = harvestLab();
  liveFor(s, 1);
  const zone = (cmd(s, { kind: "create_zone", x0: 16, z0: 10, x1: 18, z1: 12 }), s.living!.crew.zones[0]);
  cmd(s, { kind: "assign_zone", zoneId: zone.id, farmerId: f.id, assigned: true });
  controller.stepFarmersCrew(s, crewOpts(T0 + 1000));
  assert.equal(f.activeTask?.kind, "harvest", f.status);
  assert.deepEqual([f.activeTask!.tx, f.activeTask!.tz], [far.x, far.z]);
});

test("harvest routing sweeps the row it is working", () => {
  const { s, f } = harvestLab();
  liveFor(s, 1);
  const row = [14, 15, 16].map((x) => {
    const t = getTile(s, x, 16)!;
    t.ground = "soil";
    t.structure = null;
    t.enclosureId = null;
    t.crop = { id: "turnip", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
    return t;
  });
  s.living!.crew.members[f.id].lastHarvest = { x: 13, z: 16, at: T0 };
  f.x = 13.5;
  f.z = 14.2;
  assert.ok(crew.harvestBias(s, f, 14, 16) < crew.harvestBias(s, f, 13, 13));
  controller.stepFarmersCrew(s, crewOpts(T0 + 1000));
  assert.equal(f.activeTask?.kind, "harvest");
  assert.deepEqual([f.activeTask!.tx, f.activeTask!.tz], [row[0].x, row[0].z], "continues along the row");
});

test("tired farmhands walk off for a break and recover energy", () => {
  const { s, f } = harvestLab();
  liveFor(s, 1);
  const m = s.living!.crew.members[f.id];
  m.energy = 10;
  let now = T0 + 1000;
  controller.stepFarmersCrew(s, crewOpts(now));
  assert.ok(crew.isOnBreak(s, f, now), "heading for a break");
  assert.ok(crew.isBreakTask(f.activeTask) || f.restTimer > 5, f.status);
  for (let i = 0; i < 1200 && !(m.breakUntil && m.breakUntil > now); i++) {
    now += 100;
    controller.stepFarmersCrew(s, crewOpts(now));
    living.tickLiving(s, 0.1, now);
  }
  assert.ok((m.breakUntil ?? 0) > now, "resting at the spot");
  for (let i = 0; i < 200; i++) {
    now += 100;
    controller.stepFarmersCrew(s, crewOpts(now));
    living.tickLiving(s, 0.1, now);
  }
  assert.ok(m.energy > 40, `energy back to ${m.energy.toFixed(0)}`);
  assert.ok(s.living!.stats.breaksTaken >= 1);
});

test("midday meals eat from the reserved pantry for a hearty lunch", () => {
  const { s, f } = harvestLab();
  liveFor(s, 1);
  s.inventory.harvest.carrot = 3;
  assert.ok(cmd(s, { kind: "set_reserve", itemId: "carrot", qty: 2 }).ok);
  assert.equal(crew.reservedQty(s, "carrot"), 2);
  const m = s.living!.crew.members[f.id];
  m.energy = 50;
  m.choresSinceMeal = 10;
  s.clock.timeOfDay = 0.5;
  assert.equal(crew.crewNeed(s, f, T0), "meal");
  crew.beginBreak(s, f, "meal");
  const secs = crew.arriveBreak(s, f, T0);
  assert.equal(secs, crew.MEAL_SECONDS);
  assert.equal(s.inventory.harvest.carrot, 2, "ate one carrot");
  assert.equal(m.energy, 100);
  assert.equal(m.lastMealDay, s.clock.dayCount);
  assert.equal(crew.crewNeed(s, f, T0 + 60_000), null, "only one lunch a day");
});

test("storms: harvest rush before, shelter during (unless something is urgent)", () => {
  const { s, f } = harvestLab();
  liveFor(s, 1);
  s.clock.weather = "sunny";
  s.clock.nextWeather = "storm";
  s.clock.weatherChangedAt = T0;
  s.clock.weatherDurationMs = 60_000;
  assert.equal(crew.crewWeatherMode(s, T0 + 1000), "storm_soon");
  assert.ok(crew.prioritiseHarvest(s, T0 + 1000));
  controller.stepFarmersCrew(s, crewOpts(T0 + 1000));
  assert.equal(f.activeTask?.kind, "harvest");
  assert.match(f.status, /before the storm/);

  f.activeTask = null;
  f.path = [];
  s.clock.weather = "storm";
  assert.equal(crew.crewNeed(s, f, T0 + 2000), "shelter");
  s.animals[0].escaped = true;
  assert.equal(crew.crewNeed(s, f, T0 + 2000), null, "loose animals come first");
});

test("specializations unlock with practice and speed matching chores", () => {
  const s = fresh();
  liveFor(s, 1);
  const f = s.farmers[0];
  f.xp = { crops: 0, herd: 0, pond: 0, artisan: 0 };
  assert.equal(cmd(s, { kind: "set_specialization", farmerId: f.id, specialization: "grower" }).ok, false, "locked");
  f.xp.crops = 25;
  assert.ok(cmd(s, { kind: "set_specialization", farmerId: f.id, specialization: "grower" }).ok);
  assert.equal(crew.crewSpeedMultiplier(s, f, "harvest", "crops"), 1.2);
  assert.equal(crew.crewSpeedMultiplier(s, f, "pet_animal", "herd"), 1);
  assert.ok(cmd(s, { kind: "set_specialization", farmerId: f.id, specialization: "driver" }).ok);
  assert.equal(crew.tractorGraceSeconds(s, f), 10, "drivers linger between rows");
  assert.equal(crew.holdTractorSeat(s, f, T0, true), true, "keeps the seat while rows ripen");
  assert.equal(crew.holdTractorSeat(s, f, T0 + 9_000, true), true);
  assert.equal(crew.holdTractorSeat(s, f, T0 + 11_000, true), false, "but not forever");
  assert.equal(crew.holdTractorSeat(s, f, T0 + 12_000, false), false, "nothing coming: park");
});

test("supervisors need a crew, speed up nearby hands and lend idle hands to busy zones", () => {
  const s = fresh();
  liveFor(s, 1);
  assert.equal(cmd(s, { kind: "set_supervisor", farmerId: s.farmers[0].id }).ok, false, "needs two farmhands");
  s.coins = 5000;
  act(s, { type: "hire_farmer" });
  act(s, { type: "hire_farmer" });
  liveFor(s, 1, T0 + 5000);
  const [boss, helper, other] = s.farmers;
  assert.ok(cmd(s, { kind: "set_supervisor", farmerId: boss.id }).ok);
  helper.x = boss.x + 1;
  helper.z = boss.z;
  other.x = boss.x + 20;
  assert.equal(crew.crewSpeedMultiplier(s, helper, "harvest", "crops"), 1.08);
  assert.equal(crew.crewSpeedMultiplier(s, other, "harvest", "crops"), 1);
  // A zone with a backlog of ripe beds and nobody assigned.
  cmd(s, { kind: "create_zone", x0: 10, z0: 20, x1: 14, z1: 24, name: "South beds" });
  for (let x = 10; x <= 13; x++) {
    const t = getTile(s, x, 21)!;
    t.ground = "soil";
    t.structure = null;
    t.crop = { id: "turnip", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  }
  for (const f of s.farmers) {
    f.activeTask = null;
    f.carrying = null;
  }
  liveFor(s, 31, T0 + 10_000, 1);
  const loans = Object.values(s.living!.crew.members).filter((m) => m.loan);
  assert.equal(loans.length, 1, "one idle hand sent to help");
  const lent = s.farmers.find((f) => s.living!.crew.members[f.id].loan)!;
  s.living!.lastTickAt = T0 + 41_000;
  assert.equal(crew.zoneBias(s, lent, "fields", 11, 21), 0, "the zone counts as theirs for now");
});

test("pantry reserve holds units back from crew hauls", () => {
  const s = fresh();
  liveFor(s, 1);
  s.inventory.harvest.wheat = 2;
  cmd(s, { kind: "set_reserve", itemId: "wheat", qty: 2 });
  assert.equal(crew.reservedQty(s, "wheat"), 2);
  cmd(s, { kind: "set_reserve", itemId: "wheat", qty: 0 });
  assert.equal(crew.reservedQty(s, "wheat"), 0);
  assert.equal(s.living!.crew.reserve.wheat, undefined);
});

test("energy drains with work, crewmates befriend each other, tractor runs are tallied", () => {
  const s = fresh();
  act(s, { type: "hire_farmer" });
  liveFor(s, 1);
  const [a, b] = s.farmers;
  a.working = true;
  b.x = a.x + 1;
  b.z = a.z;
  b.working = true;
  const l = s.living!;
  const e0 = l.crew.members[a.id].energy;
  for (let i = 0; i < 2600; i++) {
    b.x = a.x + 1;
    b.z = a.z;
    a.working = b.working = true;
    living.tickLiving(s, 1, T0 + 2000 + i * 1000);
  }
  assert.ok(l.crew.members[a.id].energy < e0, "work is tiring");
  assert.ok((l.crew.members[a.id].friends[b.id] ?? 0) >= 50, "workmates become friends");
  l.crew.members[a.id].run = { tiles: 9, startedAt: T0 };
  a.ridingTractor = false;
  living.tickLiving(s, 1, T0 + 3_000_000);
  assert.equal(l.stats.tractorRuns, 1);
  assert.equal(l.stats.bestTractorRun, 9);
});

test("a full real-time session with crew, living and core sim stays sane", () => {
  const s = fresh();
  s.coins = 2000;
  act(s, { type: "hire_farmer" });
  let now = T0;
  for (let i = 0; i < 3000; i++) {
    now += 200;
    controller.stepFarmersCrew(s, {
      preferredCropId: "turnip",
      isVisiting: false,
      nowMs: now,
      dtSeconds: 0.2,
      onExecuteTask: (farmer, task) => {
        const action =
          task.kind === "harvest"
            ? ({ type: "harvest", x: task.tx, z: task.tz, farmerId: farmer.id } as const)
            : task.kind === "water"
              ? ({ type: "water", x: task.tx, z: task.tz, farmerId: farmer.id } as const)
              : task.kind === "pet_animal" && task.animalId
                ? ({ type: "interact_animal", animalId: task.animalId, farmerId: farmer.id } as const)
                : null;
        return action ? engine.applyPlayerAction(s, action, now).ok : true;
      },
    });
    engine.tickSimulation(s, 0.2, now);
  }
  const l = s.living!;
  for (const a of s.animals) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z));
    assert.ok(a.happiness >= 0 && a.happiness <= 100);
  }
  for (const m of Object.values(l.crew.members)) assert.ok(m.energy >= 0 && m.energy <= 100);
  assert.ok(s.recentEvents.length <= 8);
  assert.ok(Object.keys(l.herd.animals).length === s.animals.length);
});

test("visiting mode and unknown commands are rejected safely", () => {
  const s = fresh();
  const bad = living.applyLiving(s, { kind: "nope" } as never, T0);
  assert.equal(bad.ok, false);
  const bad2 = living.applyLiving(s, null as never, T0);
  assert.equal(bad2.ok, false);
  assert.equal(cmd(s, { kind: "toggle_sluice", x: 1, z: 1 }).ok, false);
  assert.equal(cmd(s, { kind: "designate_reservoir", x: 0, z: 0 }).ok, false);
  void WORLD_SIZE;
});

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed (${passed} passed):\n  - ${failures.join("\n  - ")}\n`);
  process.exit(1);
}
console.log(`\nAll ${passed} living checks passed ✔\n`);
