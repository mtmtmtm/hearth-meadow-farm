/**
 * Self-contained simulation verification.
 * Run: node --experimental-strip-types src/sim/__tests__/verify.ts
 *
 * The app's sources use extensionless relative imports (bundler resolution),
 * so we register a tiny resolve hook that retries "./foo" as "./foo.ts"
 * before dynamically importing the engine.
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { AnimalInstance, FarmState, PlayerAction } from "../../lib/types";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      // The app's "@/…" path alias (src/…), so the crew controller can be exercised too.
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
const { applyPlayerAction, createInitialFarmState, ensureFarmStateUpgraded, recomputeEnclosures, simulateOfflineElapsed, tickSimulation } = engine;
const catalog: typeof import("../../lib/catalog") = await import("../../lib/catalog");
const { BABY_GROW_SECONDS, FARMER_ROSTER, MAX_FARMERS } = catalog;
/** Every species (new Animal Houses & legacy coops welcome them all by default). */
const ALL_SPECIES_SORTED = [...catalog.ANIMAL_SPECIES_LIST].sort();
const typesMod: typeof import("../../lib/types") = await import("../../lib/types");
const { getTile } = typesMod;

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
    console.error(`      ${err instanceof Error ? err.message.split("\n").join("\n      ") : String(err)}`);
    failures.push(name);
  }
}

function act(state: FarmState, action: PlayerAction, nowMs = T0) {
  return applyPlayerAction(state, action, nowMs);
}

/** First anchor tile where a `type` building's whole footprint is free (optionally filtered). */
function siteFor(
  state: FarmState,
  type: Parameters<typeof engine.canPlaceStructureAt>[3],
  filter: (t: FarmState["tiles"][number]) => boolean = () => true
): FarmState["tiles"][number] {
  const t = state.tiles.find((n) => filter(n) && engine.canPlaceStructureAt(state, n.x, n.z, type));
  assert.ok(t, `found an open site for ${type}`);
  return t;
}

function runFor(state: FarmState, seconds: number, startMs: number, dt = 0.1): number {
  let now = startMs;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    now += dt * 1000;
    tickSimulation(state, dt, now);
  }
  return now;
}

function insidePen(a: AnimalInstance): boolean {
  return a.x > 20 && a.x < 24 && a.z > 16 && a.z < 20;
}

function assertSane(state: FarmState): void {
  for (const a of state.animals) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z), `${a.name} position finite`);
    assert.ok(a.happiness >= 0 && a.happiness <= 100, `${a.name} happiness in range`);
    assert.ok(a.hunger >= 0 && a.hunger <= 100, `${a.name} hunger in range`);
    const t = getTile(state, Math.floor(a.x), Math.floor(a.z));
    assert.ok(t, `${a.name} on map`);
    if (t.ground !== "water") {
      const s = t.structure;
      const blocked = (s?.type === "fence" && !s.damaged) || (s?.type === "gate" && !s.isOpen) || s?.type === "barn" || s?.type === "coop";
      assert.ok(!blocked, `${a.name} never stands inside a closed fence/gate/building`);
    }
  }
  for (const t of state.tiles) {
    assert.ok(t.moisture >= 0 && t.moisture <= 1, "moisture in range");
    if (t.crop) assert.ok(t.crop.growth >= 0 && t.crop.growth <= 1, "growth in range");
  }
  assert.ok(state.recentEvents.length <= 8, "toasts capped at 8");
}

console.log("\nOrganic Farm Simulation — verification\n");

/* ---------------------------------------------------------------- */
console.log("Initial farm");
test("starter homestead layout", () => {
  const s = createInitialFarmState(T0);
  assert.equal(s.coins, 240);
  assert.deepEqual(s.unlockedParcels, ["homestead"]);
  assert.equal(s.tiles.length, 36 * 36);
  assert.equal(getTile(s, 17, 10)?.structure?.type, "barn");
  assert.equal(getTile(s, 23, 16)?.structure?.type, "coop");
  assert.equal(getTile(s, 21, 20)?.structure?.type, "gate");
  assert.equal(getTile(s, 21, 20)?.structure?.isOpen, false);
  assert.equal(getTile(s, 16, 15)?.structure?.type, "lantern");
  assert.equal(getTile(s, 22, 23)?.ground, "water");
  assert.equal(getTile(s, 30, 17)?.ground, "water", "duck creek pond");
  assert.equal(getTile(s, 11, 11)?.crop?.id, "apple_tree");
  assert.equal(getTile(s, 11, 11)?.crop?.growth, 1);
  assert.equal(getTile(s, 11, 13)?.crop?.growth, 1, "ripe turnip ready to pick");
  assert.equal(getTile(s, 13, 16)?.ground, "soil");
  assert.equal(getTile(s, 13, 16)?.crop, null, "fresh open soil");
  assert.deepEqual(
    { turnip: s.inventory.seeds.turnip, carrot: s.inventory.seeds.carrot, wheat: s.inventory.seeds.wheat, sunflower: s.inventory.seeds.sunflower, tomato: s.inventory.seeds.tomato },
    { turnip: 6, carrot: 4, wheat: 4, sunflower: 2, tomato: 2 }
  );
  assert.equal(s.player.x, 16.5);
  assert.equal(s.player.z, 17.5);
  assert.equal(s.clock.timeOfDay, 0.68);
  assert.equal(s.clock.weather, "sunny");
  assert.equal(s.lastSimulatedAt, T0);
  assert.ok(s.tiles.every((t) => Number.isFinite(t.elevation)));
});

test("closed starter pen encloses all 5 animals", () => {
  const s = createInitialFarmState(T0);
  assert.ok(s.enclosure.closedPenCount >= 1);
  assert.equal(s.enclosure.totalPenTiles, 14, "4x4 interior minus the 2×1 coop");
  assert.deepEqual(s.animals.map((a) => a.name).sort(), ["Clover", "Ginger", "Pippin", "Puddle", "Woolly"]);
  assert.deepEqual(s.animals.map((a) => a.species).sort(), ["chicken", "cow", "duck", "sheep", "sheep"]);
  for (const a of s.animals) {
    assert.equal(a.enclosed, true, `${a.name} enclosed`);
    assert.ok(a.enclosureId !== null);
    assert.equal(a.escaped, false);
  }
  assert.equal(s.enclosure.openGaps.length, 0);
  assert.equal(getTile(s, 16, 16)?.enclosureId, null, "outside the pen is open");
});

test("enclosed animals stay inside the closed pen", () => {
  const s = createInitialFarmState(T0);
  runFor(s, 180, T0, 0.1);
  for (const a of s.animals) {
    assert.ok(insidePen(a), `${a.name} still inside pen at (${a.x.toFixed(2)}, ${a.z.toFixed(2)})`);
    assert.equal(a.escaped, false);
  }
  assertSane(s);
});

/* ---------------------------------------------------------------- */
console.log("\nOpen fence escape mechanic");
test("opening the gate breaks the enclosure and animals escape", () => {
  const s = createInitialFarmState(T0);
  const r = act(s, { type: "toggle_gate", x: 21, z: 20 });
  assert.ok(r.ok);
  assert.equal(getTile(s, 21, 20)?.structure?.isOpen, true);
  assert.equal(s.enclosure.closedPenCount, 0);
  for (const a of s.animals) assert.equal(a.enclosed, false, `${a.name} no longer enclosed`);
  assert.ok(s.enclosure.openGaps.some((g) => g.x === 21 && g.z === 20), "open gate is a gap");

  runFor(s, 90, T0, 0.1);
  const escaped = s.animals.filter((a) => a.escaped);
  assert.ok(escaped.length >= 1, "at least one animal escaped");
  assert.ok(s.enclosure.escapedAnimalIds.length >= 1);
  assert.ok(escaped.some((a) => !insidePen(a)), "an escapee left the pen");
  assert.ok(s.recentEvents.some((e) => e.text.includes("slipped through")), "escape toast");
  assertSane(s);
});

test("closing the gate restores the enclosure", () => {
  const s = createInitialFarmState(T0);
  act(s, { type: "toggle_gate", x: 21, z: 20 });
  assert.ok(s.animals.every((a) => !a.enclosed));
  const r = act(s, { type: "toggle_gate", x: 21, z: 20 });
  assert.ok(r.ok);
  assert.match(r.message ?? "", /Pen enclosed/);
  assert.equal(s.enclosure.closedPenCount, 1);
  for (const a of s.animals) assert.equal(a.enclosed, true, `${a.name} re-enclosed`);
});

test("removing a fence post opens the pen; replacing it closes it", () => {
  const s = createInitialFarmState(T0);
  const r1 = act(s, { type: "remove_structure", x: 19, z: 17 });
  assert.ok(r1.ok);
  assert.equal(s.enclosure.closedPenCount, 0);
  assert.ok(s.enclosure.openGaps.some((g) => g.x === 19 && g.z === 17), "missing post is a gap");
  assert.ok(s.animals.every((a) => !a.enclosed));
  runFor(s, 90, T0, 0.1);
  assert.ok(s.animals.some((a) => a.escaped), "an animal slipped through the missing post");

  const s2 = createInitialFarmState(T0);
  act(s2, { type: "remove_structure", x: 19, z: 17 });
  const r2 = act(s2, { type: "place_fence", x: 19, z: 17 });
  assert.ok(r2.ok);
  assert.match(r2.message ?? "", /Pen enclosed! Animals are safe\./);
  assert.ok(s2.animals.every((a) => a.enclosed));
});

test("diagonal fence corners still seal a pen (no corner leaks)", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  // 3x3 ring of posts with its south-east corner post missing
  for (const [x, z] of [[11, 19], [12, 19], [13, 19], [11, 20], [13, 20], [11, 21], [12, 21]]) {
    assert.ok(act(s, { type: "place_fence", x, z }).ok, `fence ${x},${z}`);
  }
  const before = s.enclosure.closedPenCount;
  // Gap at (13,21): only diagonal neighbours (12,21)/(13,20) are fenced -> sealed in 4-connectivity
  assert.equal(getTile(s, 12, 20)?.enclosureId !== null, true, "inner tile enclosed even with open diagonal corner");
  assert.ok(before >= 2);
});

test("damaged fence (storm) opens the pen and repair closes it", () => {
  const s = createInitialFarmState(T0);
  const post = getTile(s, 24, 18)!;
  post.structure!.damaged = true;
  recomputeEnclosures(s);
  assert.equal(s.enclosure.closedPenCount, 0);
  assert.deepEqual(s.enclosure.damagedFences, [{ x: 24, z: 18 }]);
  assert.ok(s.enclosure.openGaps.some((g) => g.x === 24 && g.z === 18));
  const auto = act(s, { type: "auto_interact", x: 24, z: 18 });
  assert.ok(auto.ok, auto.message);
  assert.equal(post.structure!.damaged, false);
  assert.equal(s.enclosure.closedPenCount, 1);
  assert.ok(s.animals.every((a) => a.enclosed));
});

test("herd bell makes loose animals follow the farmer", () => {
  const s = createInitialFarmState(T0);
  act(s, { type: "toggle_gate", x: 21, z: 20 });
  const now = runFor(s, 60, T0, 0.1);
  const loose = s.animals.filter((a) => !a.enclosed);
  assert.ok(loose.length > 0);
  const target = loose[0];
  s.player.x = target.x;
  s.player.z = target.z + 0.5;
  const r = act(s, { type: "herd_bell", x: s.player.x, z: s.player.z }, now);
  assert.ok(r.ok);
  assert.equal(target.state, "following_farmer");
  // Lead it into the (open) pen, then close the gate behind it.
  s.player.x = 21.5;
  s.player.z = 18;
  runFor(s, 10, now, 0.1);
  assertSane(s);
});

test("escaped animals nibble crops without destroying them", () => {
  const s = createInitialFarmState(T0);
  const cow = s.animals.find((a) => a.species === "cow")!;
  // Put the cow out in the garden as a loose escapee.
  act(s, { type: "toggle_gate", x: 21, z: 20 });
  cow.x = 12.5;
  cow.z = 14.5;
  cow.escaped = true;
  cow.state = "wandering";
  cow.stateTimer = 5;
  recomputeEnclosures(s);
  const crop = getTile(s, 12, 14)!.crop!;
  const before = crop.growth;
  tickSimulation(s, 0.1, T0 + 100);
  assert.equal(crop.nibbled, true);
  assert.ok(crop.growth < before && crop.growth >= before - 0.16);
  assert.ok(getTile(s, 12, 14)!.crop, "crop is never deleted");
  assert.equal(cow.state, "nibbling");
});

/* ---------------------------------------------------------------- */
console.log("\nOffline catch-up");
test("20 minutes offline ripens crops, makes products, updates clock", () => {
  const s = createInitialFarmState(T0);
  const later = T0 + 20 * 60_000;
  const day = s.clock.dayCount;
  const summary = simulateOfflineElapsed(s, later);
  assert.equal(summary.elapsedMs, 20 * 60_000);
  assert.ok(summary.cropsRipened > 0, `cropsRipened=${summary.cropsRipened}`);
  assert.ok(summary.productsReady > 0, `productsReady=${summary.productsReady}`);
  assert.equal(s.lastSimulatedAt, later);
  assert.ok(s.clock.dayCount > day || s.clock.timeOfDay !== 0.68, "clock advanced");
  assert.ok(s.animals.some((a) => a.productReady));
  assert.ok(getTile(s, 11, 14)!.crop!.growth === 1, "growing turnip ripened");
  console.log("    summary:", JSON.stringify(summary));
  assertSane(s);
});

test("very long absence is capped at 72h and stays stable", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  act(s, { type: "buy_machinery", machineryId: "windmill" });
  // (14..15,10..11) is the starter 2×2 Warehouse now; the 2×2 windmill goes just west of it (12..13, 11..12).
  assert.ok(act(s, { type: "place_machinery", x: 12, z: 11, machineryId: "windmill" }).ok);
  act(s, { type: "buy_machinery", machineryId: "trough" });
  act(s, { type: "place_machinery", x: 21, z: 17, machineryId: "trough" });
  const coins = s.coins;
  const later = T0 + 100 * 3600_000;
  const t = Date.now();
  const summary = simulateOfflineElapsed(s, later);
  const took = Date.now() - t;
  assert.equal(summary.elapsedMs, 100 * 3600_000);
  assert.equal(s.lastSimulatedAt, later);
  assert.ok(summary.coinsFromWindmill > 0, "windmill milled coins offline");
  assert.ok(s.coins >= coins + summary.coinsFromWindmill);
  assert.ok(summary.rainEvents > 0, "weather played out");
  assert.ok(took < 30_000, `offline sim took ${took}ms`);
  const extra = JSON.stringify([s.living, s.chronicle, s.village]);
  assert.ok(Buffer.byteLength(extra) < 512 * 1024, "a long absence must not produce an unbounded save");
  console.log(`    72h catch-up in ${took}ms:`, JSON.stringify(summary));
  assertSane(s);
});

test("weather is deterministic and storms loosen at most one post", () => {
  const a = createInitialFarmState(T0);
  const b = createInitialFarmState(T0);
  simulateOfflineElapsed(a, T0 + 3 * 3600_000);
  simulateOfflineElapsed(b, T0 + 3 * 3600_000);
  assert.equal(a.clock.weather, b.clock.weather);
  assert.equal(a.clock.weatherChangedAt, b.clock.weatherChangedAt);

  // Run many full storms; each loosens at most one post.
  let storms = 0;
  let maxDamage = 0;
  for (let k = 0; k < 20; k++) {
    const s = createInitialFarmState(T0 + k * 7919);
    act(s, { type: "set_weather_debug", weather: "storm" }, T0);
    const dur = s.clock.weatherDurationMs / 1000;
    s.clock.nextWeather = "sunny";
    runFor(s, dur - 1, T0, 0.5);
    storms++;
    const damaged = s.tiles.filter((t) => t.structure?.damaged).length;
    maxDamage = Math.max(maxDamage, damaged);
    assert.ok(s.clock.windStrength > 0.6, "storm wind ramps up");
    assert.ok(s.clock.rainIntensity > 0.6, "storm rain ramps up");
  }
  assert.ok(maxDamage <= 1, `max posts loosened in one storm = ${maxDamage}`);
  console.log(`    ${storms} storms simulated, max posts loosened per storm: ${maxDamage}`);
});

test("day/night clock: ~720s per day", () => {
  const s = createInitialFarmState(T0);
  s.clock.timeOfDay = 0.9;
  tickSimulation(s, 1, T0 + 1000);
  runFor(s, 72, T0 + 1000, 0.5);
  assert.equal(s.clock.dayCount, 2);
  assert.ok(Math.abs(s.clock.timeOfDay - ((0.9 + 73 / 720) % 1)) < 1e-6);
});

/* ---------------------------------------------------------------- */
console.log("\nEconomy & actions");
test("till, plant, water, harvest, sell", () => {
  const s = createInitialFarmState(T0);
  const x = 10;
  const z = 21;
  assert.ok(act(s, { type: "till", x, z }).ok);
  assert.equal(getTile(s, x, z)!.ground, "soil");
  assert.equal(act(s, { type: "till", x: 22, z: 23 }).ok, false, "can't till pond");
  assert.ok(act(s, { type: "plant", x, z, cropId: "turnip" }).ok);
  assert.equal(s.inventory.seeds.turnip, 5);
  assert.equal(act(s, { type: "plant", x, z, cropId: "turnip" }).ok, false, "occupied");
  assert.equal(act(s, { type: "plant", x: 13, z: 16, cropId: "pumpkin" }).ok, false, "no pumpkin seeds");
  getTile(s, x, z)!.moisture = 0.2;
  assert.ok(act(s, { type: "water", x, z }).ok);
  // A watering can is a stopgap: it soaks an unirrigated bed to 0.78 (ditch-fed beds reach 0.95).
  assert.equal(getTile(s, x, z)!.moisture, engine.HAND_WATER_MOISTURE);
  assert.equal(act(s, { type: "harvest", x, z }).ok, false, "not ripe yet");
  getTile(s, x, z)!.crop!.growth = 1;
  const h = act(s, { type: "harvest", x, z });
  assert.ok(h.ok, h.message);
  assert.ok(s.inventory.harvest.turnip >= 1);
  assert.equal(getTile(s, x, z)!.crop, null);
  assert.equal(getTile(s, x, z)!.ground, "soil", "fertile soil remains");

  const coins = s.coins;
  const sold = act(s, { type: "sell_harvest", itemId: "turnip", quantity: 99 });
  assert.ok(sold.ok);
  assert.ok(s.coins > coins);
  assert.equal(s.inventory.harvest.turnip, 0);
  assert.equal(sold.coinsDelta, s.coins - coins);
  assert.equal(act(s, { type: "sell_harvest", itemId: "turnip", quantity: 1 }).ok, false);
});

test("regrowing crops reset to 0.52 after harvest", () => {
  const s = createInitialFarmState(T0);
  const r = act(s, { type: "harvest", x: 11, z: 11 });
  assert.ok(r.ok);
  const tree = getTile(s, 11, 11)!.crop!;
  assert.equal(tree.growth, 0.52);
  assert.equal(tree.regrowHarvests, 2);
  assert.ok(s.inventory.harvest.apple_tree >= 2);
});

test("growth modifiers: watered vs dry, pests slow growth", () => {
  const s = createInitialFarmState(T0);
  const wet = getTile(s, 13, 16)!;
  const dry = getTile(s, 14, 16)!;
  const pest = getTile(s, 13, 14)!; // growing turnip
  s.inventory.seeds.cabbage = 2;
  act(s, { type: "plant", x: 13, z: 16, cropId: "cabbage" });
  act(s, { type: "plant", x: 14, z: 16, cropId: "cabbage" });
  const parched = getTile(s, 12, 16)!; // the starter wheat bed, re-sown with the same cabbage
  parched.crop = { ...dry.crop! };
  wet.moisture = 0.9;
  dry.moisture = 0.25;
  parched.moisture = 0.1;
  pest.pest = { type: "aphids", spawnedAt: T0, severity: 0.5 };
  const p0 = pest.crop!.growth;
  tickSimulation(s, 1, T0 + 1000);
  const wetG = wet.crop!.growth;
  const dryG = dry.crop!.growth;
  const parchedG = parched.crop!.growth;
  assert.ok(wetG > dryG, "watered grows faster");
  assert.ok(Math.abs(wetG / dryG - 1.35 / 0.55) < 0.01, `ratio ${wetG / dryG}`);
  assert.ok(dryG > 0, "dry crops still grow");
  // Neglect: a parched bed nearly stalls, but never stops outright.
  assert.ok(parchedG > 0 && parchedG < dryG, `parched ${parchedG} < dry ${dryG}`);
  assert.ok(Math.abs(dryG / parchedG - 0.55 / 0.35) < 0.01, `dry/parched ${dryG / parchedG}`);
  assert.ok(pest.crop!.growth > p0);
});

test("buy & sell animals", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  const r = act(s, { type: "buy_animal", species: "sheep" });
  assert.ok(r.ok, r.message);
  assert.equal(s.coins, 1000 - 145);
  assert.equal(s.animals.length, 6);
  const lamb = s.animals[5];
  assert.equal(lamb.enclosed, true, "new animal placed into the pen");
  assert.ok(!["Woolly", "Pippin"].includes(lamb.name), "unique name");
  const coins = s.coins;
  const sell = act(s, { type: "sell_animal", animalId: lamb.id });
  assert.ok(sell.ok);
  assert.equal(s.animals.length, 5);
  assert.ok(s.coins - coins >= Math.round(115 * 0.85) && s.coins - coins <= Math.round(115 * 1.15));
  const poor = createInitialFarmState(T0);
  assert.equal(act(poor, { type: "buy_animal", species: "cow" }).ok, true, "240 coins buys a cow (210)");
  assert.equal(act(poor, { type: "buy_animal", species: "cow" }).ok, false, "can't afford a second");
});

test("animal products: collect & pet", () => {
  const s = createInitialFarmState(T0);
  const cow = s.animals.find((a) => a.species === "cow")!;
  cow.productReady = true;
  const r = act(s, { type: "interact_animal", animalId: cow.id });
  assert.ok(r.ok);
  assert.equal(r.sound, "cow");
  assert.equal(s.inventory.harvest.milk, 1);
  assert.equal(cow.productReady, false);
  assert.equal(cow.lastPetAt, T0);
  assert.equal(s.stats.animalsCollected, 1);
  const sale = act(s, { type: "sell_all_harvest" });
  assert.ok(sale.ok);
  assert.equal(s.inventory.harvest.milk, 0);
});

test("products fill only over time; enclosed well-fed animals produce", () => {
  const s = createInitialFarmState(T0);
  const hen = s.animals.find((a) => a.species === "chicken")!;
  hen.productProgress = 0.99;
  runFor(s, 5, T0, 0.1);
  assert.equal(hen.productReady, true);
});

test("buy & place machinery; sprinkler mists nearby soil", () => {
  const s = createInitialFarmState(T0);
  s.coins = 10;
  const broke = act(s, { type: "place_machinery", x: 15, z: 18, machineryId: "sprinkler" });
  assert.equal(broke.ok, false, "need to buy first (or afford it)");
  assert.match(broke.message ?? "", /costs \d+ coins/);
  s.coins = 2000;
  assert.ok(act(s, { type: "buy_machinery", machineryId: "sprinkler" }).ok);
  assert.equal(s.inventory.machinery.sprinkler, 1);
  // Dig a pond-fed ditch, then plant the sprinkler beside it (sprinklers need flowing water).
  bare(s, 20, 24, "grass", 0.06);
  assert.ok(act(s, { type: "dig_ditch", x: 20, z: 24 }).ok);
  bare(s, 20, 25);
  assert.ok(act(s, { type: "place_machinery", x: 20, z: 25, machineryId: "sprinkler" }).ok);
  assert.equal(getTile(s, 20, 25)!.structure!.type, "sprinkler");
  assert.equal(s.inventory.machinery.sprinkler, 0);
  const near = bare(s, 20, 26, "soil");
  const far = bare(s, 20, 30, "soil");
  near.moisture = far.moisture = 0.1;
  runFor(s, 10, T0, 0.5);
  assert.ok(near.moisture > 0.5, "sprinkler watered nearby crop");
  assert.ok(far.moisture < 0.2, "far crop unaffected");
  const rm = act(s, { type: "remove_structure", x: 20, z: 25 });
  assert.ok(rm.ok);
  assert.equal(s.inventory.machinery.sprinkler, 1, "machinery returns to storage");
  assert.equal(act(s, { type: "remove_structure", x: 17, z: 10 }).ok, false, "barn is permanent");
});

test("tractor tills & harvests a wider swath", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  assert.equal(act(s, { type: "toggle_tractor" }).ok, false);
  act(s, { type: "buy_machinery", machineryId: "tractor" });
  assert.ok(act(s, { type: "toggle_tractor" }).ok);
  assert.equal(s.player.ridingTractor, true);
  // Unmarked neighbours stay meadow: the tractor never tills outside the player's selection.
  assert.ok(act(s, { type: "till", x: 12, z: 24 }).ok);
  assert.equal(getTile(s, 11, 24)!.ground, "grass", "unselected west tile left alone");
  assert.equal(getTile(s, 13, 24)!.ground, "grass", "unselected east tile left alone");
  getTile(s, 11, 22)!.plannedCrop = "anything";
  act(s, { type: "add_plans", plans: [{ kind: "till", x: 13, z: 22 }] });
  assert.ok(act(s, { type: "till", x: 12, z: 22 }).ok);
  assert.equal(getTile(s, 11, 22)!.ground, "soil");
  assert.equal(getTile(s, 13, 22)!.ground, "soil");
  assert.ok(!s.plans.some((p) => p.kind === "till" && p.x === 13 && p.z === 22), "swath consumes the till plan");
  const before = s.inventory.harvest.turnip;
  act(s, { type: "harvest", x: 12, z: 13 }); // turnip, flanked by ripe turnip + ripe carrot
  assert.equal(getTile(s, 11, 13)!.crop, null);
  assert.equal(getTile(s, 13, 13)!.crop, null);
  assert.ok(s.inventory.harvest.turnip >= before + 2);
  assert.ok(s.inventory.harvest.carrot >= 1);
});

test("buy expansion parcel", () => {
  const s = createInitialFarmState(T0);
  assert.equal(act(s, { type: "till", x: 20, z: 30 }).ok, false, "locked land");
  assert.equal(act(s, { type: "buy_parcel", parcelId: "golden_valley" }).ok, false, "too expensive");
  s.coins = 1000;
  const r = act(s, { type: "buy_parcel", parcelId: "golden_valley" });
  assert.ok(r.ok);
  assert.equal(r.sound, "expand");
  assert.ok(s.unlockedParcels.includes("golden_valley"));
  assert.equal(s.coins, 540);
  assert.ok(s.enclosure.closedPenCount >= 1, "starter pen still enclosed");
  assert.ok(s.animals.every((a) => a.enclosed));
  assert.equal(act(s, { type: "buy_parcel", parcelId: "golden_valley" }).ok, false, "already owned");
  assert.ok(s.recentEvents.some((e) => e.text.includes("Golden River Valley")));
  // +25% growth bonus applies on the new land
  const t = s.tiles.find((x) => x.parcelId === "golden_valley" && x.ground !== "water" && !x.structure)!;
  act(s, { type: "till", x: t.x, z: t.z });
  act(s, { type: "plant", x: t.x, z: t.z, cropId: "turnip" });
  const home = getTile(s, 13, 16)!;
  act(s, { type: "plant", x: 13, z: 16, cropId: "turnip" });
  t.moisture = 0.9;
  home.moisture = 0.9;
  tickSimulation(s, 1, T0 + 1000);
  assert.ok(Math.abs(t.crop!.growth / home.crop!.growth - 1.25) < 0.01);
});

test("pests: spray, auto-clear, and eco-control prevention", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const tile = getTile(s, 12, 14)!;
  tile.pest = { type: "crow", spawnedAt: T0, severity: 0.4 };
  const r = act(s, { type: "spray_pest", x: 12, z: 14 });
  assert.ok(r.ok);
  assert.equal(tile.pest, null);
  assert.equal(r.coinsDelta, -3);
  tile.pest = { type: "aphids", spawnedAt: T0, severity: 0.4 };
  assert.ok(act(s, { type: "auto_interact", x: 12, z: 14 }).ok);
  assert.equal(tile.pest, null, "auto_interact clears pest first");
  assert.equal(act(s, { type: "spray_pest", x: 12, z: 14 }).ok, false);

  // A ladybug habitat naturally clears aphids nearby.
  act(s, { type: "buy_machinery", machineryId: "ladybug_box" });
  act(s, { type: "place_machinery", x: 15, z: 13, machineryId: "ladybug_box" });
  tile.pest = { type: "aphids", spawnedAt: T0, severity: 0.4 };
  runFor(s, 10, T0, 0.5);
  assert.equal(tile.pest, null, "ladybugs ate the aphids");
  assert.ok(s.stats.pestsCleared >= 3);
});

test("auto_interact: till -> plant -> water -> harvest flow & gate toggle", () => {
  const s = createInitialFarmState(T0);
  const x = 12;
  const z = 24;
  const r1 = act(s, { type: "auto_interact", x, z, preferredCropId: "carrot" });
  assert.ok(r1.ok);
  assert.equal(r1.sound, "till");
  const r2 = act(s, { type: "auto_interact", x, z, preferredCropId: "carrot" });
  assert.equal(r2.sound, "plant");
  assert.equal(getTile(s, x, z)!.crop!.id, "carrot");
  getTile(s, x, z)!.moisture = 0.2;
  const r3 = act(s, { type: "auto_interact", x, z });
  assert.equal(r3.sound, "water");
  getTile(s, x, z)!.crop!.growth = 1;
  assert.equal(act(s, { type: "auto_interact", x, z }).sound, "harvest");
  assert.equal(act(s, { type: "auto_interact", x: 21, z: 20 }).sound, "gate");
  assert.equal(getTile(s, 21, 20)!.structure!.isOpen, true);
});

test("fences & gates: cost, placement, gate install", () => {
  const s = createInitialFarmState(T0);
  const coins = s.coins;
  assert.ok(act(s, { type: "place_fence", x: 12, z: 26 }).ok);
  assert.equal(s.coins, coins - 4);
  assert.equal(act(s, { type: "place_fence", x: 12, z: 26 }).ok, false, "occupied");
  assert.equal(act(s, { type: "place_fence", x: 22, z: 23 }).ok, false, "pond");
  const g = act(s, { type: "place_gate", x: 12, z: 26 });
  assert.ok(g.ok, "fence upgraded to gate");
  assert.equal(getTile(s, 12, 26)!.structure!.type, "gate");
  assert.equal(act(s, { type: "repair_fence", x: 19, z: 17 }).ok, false, "not damaged");
  const clover = s.animals[0];
  assert.equal(
    act(s, { type: "place_fence", x: Math.floor(clover.x), z: Math.floor(clover.z) }).ok,
    false,
    "can't fence on an animal"
  );
});

test("buy seeds, name farm, debug weather/time", () => {
  const s = createInitialFarmState(T0);
  const r = act(s, { type: "buy_seed", cropId: "pumpkin", quantity: 2 });
  assert.ok(r.ok);
  assert.equal(s.inventory.seeds.pumpkin, 2);
  assert.equal(s.coins, 240 - 110);
  assert.equal(act(s, { type: "buy_seed", cropId: "peach_tree", quantity: 5 }).ok, false);
  assert.ok(act(s, { type: "set_farm_name", name: "  Willow Bend  ", ownerName: "Ash" }).ok);
  assert.equal(s.name, "Willow Bend");
  assert.equal(s.ownerName, "Ash");
  assert.ok(act(s, { type: "set_weather_debug", weather: "rain" }).ok);
  assert.equal(s.clock.weather, "rain");
  runFor(s, 60, T0, 0.5);
  assert.ok(s.clock.rainIntensity > 0.4, "rain ramps in");
  assert.ok(getTile(s, 13, 16)!.moisture > 0.9, "rain waters soil");
  assert.ok(act(s, { type: "set_time_debug", timeOfDay: 1.25 }).ok);
  assert.equal(s.clock.timeOfDay, 0.25);
});

test("storms send animals to huddle by shelter", () => {
  const s = createInitialFarmState(T0);
  act(s, { type: "set_weather_debug", weather: "storm" });
  runFor(s, 4, T0, 0.1);
  assert.ok(s.animals.every((a) => a.state === "huddling"), s.animals.map((a) => a.state).join(","));
  for (const a of s.animals) assert.ok(insidePen(a), "huddling inside their pen");
});

test("ducks splash in water when free", () => {
  const s = createInitialFarmState(T0);
  const duck = s.animals.find((a) => a.species === "duck")!;
  act(s, { type: "toggle_gate", x: 21, z: 20 });
  duck.x = 20.5;
  duck.z = 22.5; // pond shore (pond is 21..23)
  duck.escaped = true;
  duck.stateTimer = 0;
  recomputeEnclosures(s);
  let splashed = false;
  let now = T0;
  for (let i = 0; i < 600 && !splashed; i++) {
    now += 100;
    tickSimulation(s, 0.1, now);
    if (duck.state === "splashing") splashed = true;
  }
  assert.ok(splashed, "duck went splashing");
});

test("visitors: water, pet, guestbook", () => {
  const s = createInitialFarmState(T0);
  const tile = getTile(s, 11, 15)!; // dry tomato
  const w = act(s, { type: "visitor_water", x: 11, z: 15, visitorName: "Maren" });
  assert.ok(w.ok);
  assert.equal(tile.moisture, 1);
  act(s, { type: "visitor_water", x: 12, z: 15, visitorName: "Maren" });
  assert.equal(s.guestbook.length, 1);
  assert.equal(s.guestbook[0].helpedWaterCount, 2);
  const sheep = s.animals.find((a) => a.species === "sheep")!;
  const h0 = sheep.happiness;
  const p = act(s, { type: "visitor_pet", animalId: sheep.id, visitorName: "Sora" });
  assert.ok(p.ok);
  assert.equal(p.sound, "sheep");
  assert.ok(sheep.happiness > h0);
  const g = act(s, { type: "visitor_guestbook", visitorName: "Maren", message: "Lovely ducks!" });
  assert.ok(g.ok);
  assert.equal(s.guestbook.length, 2);
  assert.equal(s.guestbook[0].message, "Lovely ducks!");
  assert.equal(s.guestbook[0].helpedWaterCount, 2);
  assert.equal(act(s, { type: "visitor_guestbook", visitorName: "X", message: "   " }).ok, false);
  assert.equal(s.stats.visitorsHelped, 3);
});

test("wildflowers sprout & grazed grass recovers", () => {
  const s = createInitialFarmState(T0);
  const g = getTile(s, 10, 25)!;
  g.grazed = 1;
  const summary = simulateOfflineElapsed(s, T0 + 3 * 3600_000);
  assert.ok(g.grazed < 0.1, "grass recovered");
  assert.ok(summary.wildflowersGrown > 0);
});

test("farmers clear weeds beside beds and buildings", () => {
  const s = createInitialFarmState(T0);
  // Bed at starter garden (~13,16); put tall weeds on the grass beside it.
  const bed = getTile(s, 13, 16)!;
  bed.ground = "soil";
  bed.crop = null;
  const weed = getTile(s, 14, 16)!;
  weed.ground = "meadow_flower";
  weed.structure = null;
  weed.crop = null;
  weed.wildflower = 0.9;
  weed.grazed = 0;
  assert.ok(engine.isClearableWeedTile(s, weed), "margin meadow counts as clearable weeds");
  const open = getTile(s, 2, 2)!;
  open.ground = "meadow_flower";
  open.wildflower = 1;
  open.structure = null;
  open.crop = null;
  assert.equal(engine.isClearableWeedTile(s, open), false, "far meadow stays wild");
  assert.ok(act(s, { type: "clear_weeds", x: 14, z: 16 }).ok);
  assert.equal(weed.ground, "grass");
  assert.equal(weed.wildflower, 0);
  assert.equal(act(s, { type: "clear_weeds", x: 14, z: 16 }).ok, false, "already tidy");
  assert.equal(act(s, { type: "clear_weeds", x: 2, z: 2 }).ok, false, "won't scythe open meadow");

  // Weeds beside the barn also clear.
  const barnWeed = getTile(s, 16, 10)!;
  barnWeed.ground = "grass";
  barnWeed.structure = null;
  barnWeed.crop = null;
  barnWeed.wildflower = 0.8;
  assert.ok(engine.isBesideFarmMargin(s, barnWeed.x, barnWeed.z));
  assert.ok(act(s, { type: "clear_weeds", x: barnWeed.x, z: barnWeed.z }).ok);
  assert.ok(barnWeed.wildflower <= engine.WEED_WILDFLOWER);
});

test("state round-trips through JSON", () => {
  const s = createInitialFarmState(T0);
  simulateOfflineElapsed(s, T0 + 5 * 60_000);
  const copy = JSON.parse(JSON.stringify(s)) as FarmState;
  tickSimulation(copy, 0.1, T0 + 5 * 60_000 + 100);
  simulateOfflineElapsed(copy, T0 + 15 * 60_000);
  assertSane(copy);
});

/* ---------------------------------------------------------------- */
console.log("\nFarm crew & save upgrades");
test("starter farm: one farmer (Rowan), no plans, hands-off, 2 breed-ready sheep", () => {
  const s = createInitialFarmState(T0);
  assert.equal(s.farmers.length, 1);
  assert.equal(s.farmers[0].name, "Rowan");
  assert.equal(s.farmers[0].accentColor, FARMER_ROSTER[0].accentColor);
  assert.equal(s.farmers[0].x, 16.5);
  assert.equal(s.farmers[0].z, 17.5);
  assert.equal(s.farmers[0].status, "Tending the farm");
  assert.equal(s.plans.length, 0);
  assert.equal(s.player.autonomous, true);
  const sheep = s.animals.filter((a) => a.species === "sheep");
  assert.deepEqual(sheep.map((a) => a.name).sort(), ["Pippin", "Woolly"]);
  for (const a of sheep) {
    assert.equal(a.isBaby, false);
    assert.equal(a.maturity, 1);
    assert.ok((a.breedReadyAt ?? 0) <= T0, `${a.name} ready to breed`);
    assert.ok(a.enclosed && a.enclosureId === sheep[0].enclosureId);
  }
});

test("ensureFarmStateUpgraded migrates an older save", () => {
  const s = createInitialFarmState(T0);
  const old = JSON.parse(JSON.stringify(s)) as Record<string, unknown> & FarmState;
  delete (old as Partial<FarmState>).farmers;
  delete (old as Partial<FarmState>).plans;
  old.player.x = 13.5;
  for (const a of old.animals) {
    delete a.isBaby;
    delete a.maturity;
  }
  ensureFarmStateUpgraded(old);
  assert.deepEqual(old.plans, []);
  assert.equal(old.farmers.length, 1);
  assert.equal(old.farmers[0].name, "Rowan");
  assert.equal(old.farmers[0].accentColor, "#B84B3D");
  assert.equal(old.farmers[0].x, 13.5, "seeded from player position");
  assert.ok(old.animals.every((a) => a.isBaby === false && a.maturity === 1));
  // A tick on a legacy save also upgrades it.
  const legacy = JSON.parse(JSON.stringify(s)) as FarmState;
  delete (legacy as Partial<FarmState>).farmers;
  tickSimulation(legacy, 0.1, T0 + 100);
  assert.equal(legacy.farmers.length, 1);
});

test("hire_farmer grows the crew, costs coins, respects MAX_FARMERS", () => {
  const poor = createInitialFarmState(T0);
  poor.coins = 50;
  assert.equal(act(poor, { type: "hire_farmer" }).ok, false, "can't afford Clara");
  assert.equal(poor.farmers.length, 1);

  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const r = act(s, { type: "hire_farmer" });
  assert.ok(r.ok, r.message);
  assert.equal(r.sound, "expand");
  assert.equal(r.coinsDelta, -FARMER_ROSTER[1].hireCost);
  assert.equal(s.coins, 5000 - FARMER_ROSTER[1].hireCost);
  assert.equal(s.farmers.length, 2);
  const clara = s.farmers[1];
  assert.equal(clara.name, "Clara");
  assert.equal(clara.accentColor, FARMER_ROSTER[1].accentColor);
  assert.ok(Math.hypot(clara.x - 17.5, clara.z - 12.5) < 2, "spawned by the barn footpath");
  const t = getTile(s, Math.floor(clara.x), Math.floor(clara.z))!;
  assert.ok(t.ground !== "water" && !t.structure, "spawned on walkable ground");
  assert.ok(s.recentEvents.some((e) => e.text.startsWith("Clara joined your farm crew!")));
  while (s.farmers.length < MAX_FARMERS) assert.ok(act(s, { type: "hire_farmer" }).ok);
  assert.equal(new Set(s.farmers.map((f) => f.id)).size, MAX_FARMERS, "unique farmer ids");
  const coins = s.coins;
  const full = act(s, { type: "hire_farmer" });
  assert.equal(full.ok, false);
  assert.equal(full.message, "Your farm crew is full!");
  assert.equal(s.coins, coins);
});

test("toggle_tractor syncs the head farmer and player", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  act(s, { type: "buy_machinery", machineryId: "tractor" });
  assert.ok(act(s, { type: "toggle_tractor" }).ok);
  assert.equal(s.farmers[0].ridingTractor, true);
  assert.equal(s.player.ridingTractor, true);
  assert.ok(act(s, { type: "toggle_tractor" }).ok);
  assert.equal(s.farmers[0].ridingTractor, false);
  assert.equal(s.player.ridingTractor, false);
});

/* ---------------------------------------------------------------- */
console.log("\nBlueprint plans & demolish");
test("add_plans dedupes by tile and skips water / locked land", () => {
  const s = createInitialFarmState(T0);
  const r = act(s, {
    type: "add_plans",
    plans: [
      { kind: "till", x: 10, z: 21 },
      { kind: "till", x: 11, z: 21 },
      { kind: "till", x: 22, z: 23 }, // pond
      { kind: "till", x: 20, z: 30 }, // locked valley
      { kind: "till", x: -1, z: 4 }, // off the map
    ],
  });
  assert.ok(r.ok, r.message);
  assert.equal(s.plans.length, 2);
  for (const p of s.plans) {
    assert.ok(p.id);
    assert.equal(p.createdAt, T0);
    assert.equal(p.claimedByFarmerId, null);
  }
  const replaced = act(s, { type: "add_plans", plans: [{ kind: "plant", x: 10, z: 21, cropId: "carrot" }] });
  assert.ok(replaced.ok);
  assert.equal(s.plans.length, 2, "replaces instead of stacking");
  const p = s.plans.find((q) => q.x === 10 && q.z === 21)!;
  assert.equal(p.kind, "plant");
  assert.equal(p.cropId, "carrot");
  assert.equal(new Set(s.plans.map((q) => q.id)).size, 2, "unique ids");
  assert.equal(act(s, { type: "add_plans", plans: [{ kind: "till", x: 22, z: 23 }] }).ok, false, "only invalid tiles");
});

test("demolish plans: cancel unbuilt plans, skip empty tiles & barn/coop", () => {
  const s = createInitialFarmState(T0);
  act(s, { type: "add_plans", plans: [{ kind: "fence", x: 12, z: 26 }] });
  const cancel = act(s, { type: "add_plans", plans: [{ kind: "demolish", x: 12, z: 26 }] });
  assert.ok(cancel.ok, cancel.message);
  assert.equal(s.plans.length, 0, "demolish over an unbuilt plan cancels it");

  assert.equal(act(s, { type: "add_plans", plans: [{ kind: "demolish", x: 12, z: 24 }] }).ok, false, "plain grass");
  assert.equal(act(s, { type: "add_plans", plans: [{ kind: "demolish", x: 17, z: 10 }] }).ok, false, "barn");
  assert.equal(act(s, { type: "add_plans", plans: [{ kind: "demolish", x: 23, z: 16 }] }).ok, false, "coop");
  assert.equal(s.plans.length, 0);

  const ok = act(s, {
    type: "add_plans",
    plans: [
      { kind: "demolish", x: 19, z: 17 }, // fence
      { kind: "demolish", x: 13, z: 16 }, // tilled soil
      { kind: "demolish", x: 11, z: 13 }, // turnip
      { kind: "demolish", x: 16, z: 15 }, // lantern
    ],
  });
  assert.ok(ok.ok);
  assert.equal(s.plans.length, 4);
  assert.ok(s.plans.every((p) => p.kind === "demolish"));
});

test("cancel_plan & clear_all_plans release farmer tasks", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  act(s, { type: "hire_farmer" });
  act(s, {
    type: "add_plans",
    plans: [
      { kind: "till", x: 10, z: 21 },
      { kind: "till", x: 11, z: 21 },
      { kind: "water", x: 13, z: 16 },
    ],
  });
  const [p1, p2] = s.plans;
  s.farmers[0].activeTask = { id: "t1", kind: "till", tx: p1.x, tz: p1.z, planId: p1.id };
  s.farmers[0].path = [{ x: 10.5, z: 21.5 }];
  s.farmers[1].activeTask = { id: "t2", kind: "till", tx: p2.x, tz: p2.z, planId: p2.id };
  s.player.activeTask = { id: "t1", kind: "till", tx: p1.x, tz: p1.z, planId: p1.id };

  const c = act(s, { type: "cancel_plan", x: 10, z: 21 });
  assert.ok(c.ok);
  assert.equal(s.plans.length, 2);
  assert.equal(s.farmers[0].activeTask, null);
  assert.deepEqual(s.farmers[0].path, []);
  assert.equal(s.player.activeTask, null);
  assert.equal(s.farmers[1].activeTask?.planId, p2.id, "other farmer keeps working");
  assert.equal(act(s, { type: "cancel_plan", x: 10, z: 21 }).ok, false, "nothing left there");

  const clr = act(s, { type: "clear_all_plans" });
  assert.ok(clr.ok);
  assert.equal(s.plans.length, 0);
  assert.equal(s.farmers[1].activeTask, null);
});

test("demolish: fences/machinery removed & refunded, soil back to meadow, barn/coop protected", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  assert.equal(act(s, { type: "demolish", x: 17, z: 10 }).message, "The farmhouse and coop stay put.");
  assert.equal(act(s, { type: "demolish", x: 23, z: 16 }).ok, false);
  assert.equal(getTile(s, 17, 10)!.structure!.type, "barn");
  assert.equal(getTile(s, 23, 16)!.structure!.type, "coop");

  const f = act(s, { type: "demolish", x: 19, z: 17 });
  assert.ok(f.ok);
  assert.equal(f.sound, "fence");
  assert.equal(getTile(s, 19, 17)!.structure, null);
  assert.equal(s.enclosure.closedPenCount, 0, "pen recomputed: now open");

  act(s, { type: "buy_machinery", machineryId: "sprinkler" });
  act(s, { type: "place_machinery", x: 15, z: 16, machineryId: "sprinkler" });
  assert.equal(s.inventory.machinery.sprinkler, 0);
  const m = act(s, { type: "demolish", x: 15, z: 16 });
  assert.ok(m.ok);
  assert.equal(getTile(s, 15, 16)!.structure, null);
  assert.equal(s.inventory.machinery.sprinkler, 1, "machinery refunded to storage");
  assert.equal(act(s, { type: "demolish", x: 16, z: 15 }).ok, true, "starter lantern too");
  assert.equal(s.inventory.machinery.lantern, 1);

  const soil = getTile(s, 13, 16)!;
  const d = act(s, { type: "demolish", x: 13, z: 16 });
  assert.ok(d.ok);
  assert.equal(d.sound, "till");
  assert.equal(d.message, "Cleared plot back to meadow.");
  assert.equal(soil.ground, "grass");
  assert.equal(soil.moisture, 0.25);

  const crop = getTile(s, 11, 13)!;
  crop.pest = { type: "aphids", spawnedAt: T0, severity: 0.3 };
  assert.ok(act(s, { type: "demolish", x: 11, z: 13 }).ok);
  assert.equal(crop.crop, null);
  assert.equal(crop.pest, null);
  assert.equal(crop.ground, "grass");

  assert.equal(act(s, { type: "demolish", x: 12, z: 24 }).message, "Nothing to demolish here.");
  assert.equal(act(s, { type: "demolish", x: 20, z: 30 }).ok, false, "locked land");
});

/* ---------------------------------------------------------------- */
console.log("\nAnimal births & babies");
test("happy pen-mates welcome a newborn baby that grows up", () => {
  const s = createInitialFarmState(T0);
  let now = T0;
  let baby: AnimalInstance | undefined;
  for (let i = 0; i < 30 * 60 && !baby; i++) {
    now += 1000;
    tickSimulation(s, 1, now);
    baby = s.animals.find((a) => a.isBaby);
  }
  assert.ok(baby, "a baby was born within 30 minutes of live play");
  console.log(`    ${baby.name} the ${baby.species} born after ${Math.round((now - T0) / 1000)}s`);
  assert.equal(baby.species, "sheep", "only the sheep have a breeding pair");
  assert.ok(baby.maturity! < 1);
  assert.equal(baby.enclosed, true);
  assert.equal(baby.productReady, false);
  assert.ok(insidePen(baby), "born inside the pen");
  assert.ok(!["Woolly", "Pippin"].includes(baby.name), "fresh name");
  assert.ok(s.recentEvents.some((e) => e.tone === "success" && e.text.includes(`newborn lamb named ${baby!.name}`)));
  const parents = s.animals.filter((a) => a.species === "sheep" && !a.isBaby);
  assert.ok(parents.every((p) => (p.breedReadyAt ?? 0) >= now + 300_000), "parents rest before breeding again");

  // Babies never produce while growing.
  now = runFor(s, 60, now, 0.5);
  assert.equal(baby.productProgress, 0);
  assert.ok(baby.maturity! > 0 && baby.maturity! < 1);
  assertSane(s);

  const summary = simulateOfflineElapsed(s, now + (BABY_GROW_SECONDS.sheep + 60) * 1000);
  assert.equal(baby.isBaby, false, "grew up");
  assert.equal(baby.maturity, 1);
  assert.ok((baby.breedReadyAt ?? 0) > now, "young adult waits before breeding");
  assert.equal(s.animals.length, 6, "pen capacity respected (15 tiles -> max 6 residents)");
  assert.equal(summary.babiesBorn, 0, "no extra births past pen capacity");
  assertSane(s);
});

test("offline catch-up reports babiesBorn", () => {
  const s = createInitialFarmState(T0);
  const summary = simulateOfflineElapsed(s, T0 + 25 * 60_000);
  assert.ok(summary.babiesBorn >= 1, `babiesBorn=${summary.babiesBorn}`);
  assert.equal(s.animals.length, 5 + summary.babiesBorn);
  const babies = s.animals.filter((a) => a.id.startsWith("animal-baby"));
  assert.equal(babies.length, summary.babiesBorn);
  assertSane(s);
});

test("no births without a ready pair, on cooldown, in a full pen, or outside a closed pen", () => {
  const solo = createInitialFarmState(T0);
  solo.animals = solo.animals.filter((a) => a.name !== "Pippin");
  assert.equal(simulateOfflineElapsed(solo, T0 + 30 * 60_000).babiesBorn, 0, "a lone sheep can't breed");

  const cooling = createInitialFarmState(T0);
  for (const a of cooling.animals) a.breedReadyAt = T0 + 3600_000;
  assert.equal(simulateOfflineElapsed(cooling, T0 + 30 * 60_000).babiesBorn, 0, "cooldown respected");

  const full = createInitialFarmState(T0);
  assert.ok(act(full, { type: "buy_animal", species: "chicken" }).ok);
  assert.equal(full.animals.length, 6);
  assert.equal(simulateOfflineElapsed(full, T0 + 30 * 60_000).babiesBorn, 0, "pen at capacity");

  const open = createInitialFarmState(T0);
  act(open, { type: "toggle_gate", x: 21, z: 20 });
  assert.equal(simulateOfflineElapsed(open, T0 + 10 * 60_000).babiesBorn, 0, "no births outside a closed pen");
});

/* ---------------------------------------------------------------- */
const fishMod: typeof import("../fish") = await import("../fish");
const cropsMod: typeof import("../crops") = await import("../crops");
const enclosureMod: typeof import("../enclosure") = await import("../enclosure");
const { FEED_BUNDLE_COST, FEED_BUNDLE_SIZE, FISH_CATALOG } = catalog;
const ROWAN = "farmer-rowan";

function rowan(s: FarmState) {
  return s.farmers.find((f) => f.id === ROWAN)!;
}

console.log("\nPond fish farming");
test("starter farm: Warehouse, stocked trough, pond fish, fry & feed", () => {
  const s = createInitialFarmState(T0);
  const wh = getTile(s, 15, 11)!;
  assert.equal(wh.structure?.type, "warehouse");
  assert.equal(wh.structure?.placedAt, T0 - 86_400_000);
  assert.ok(enclosureMod.isAnimalBarrier(wh), "warehouse walls block animals");
  assert.equal(wh.enclosureId, null);
  const trough = getTile(s, 20, 16)!.structure!;
  assert.equal(trough.type, "trough");
  assert.equal(trough.feedLevel, 0.55);
  assert.equal(getTile(s, 20, 16)!.enclosureId, s.animals[0].enclosureId, "trough sits inside the starter pen");
  const carp = getTile(s, 22, 23)!.fish!;
  const trout = getTile(s, 21, 23)!.fish!;
  assert.deepEqual([carp.species, carp.growth, trout.species, trout.growth], ["carp", 0.72, "trout", 0.35]);
  assert.deepEqual(s.inventory.fishFry, { carp: 3, trout: 1, koi: 0 });
  assert.equal(s.inventory.feed, 24);
  for (const id of ["carp", "trout", "koi", "flour"] as const) {
    assert.equal(s.inventory.harvest[id], 0);
    assert.equal(typeof s.market.multipliers[id], "number");
  }
  assert.equal(s.inventory.machinery.warehouse, 0);
});

test("buy fry -> stock pond -> feed from Warehouse -> net -> carry -> deposit", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  const buy = act(s, { type: "buy_fish_fry", species: "koi", quantity: 2 });
  assert.ok(buy.ok, buy.message);
  assert.equal(buy.coinsDelta, -2 * FISH_CATALOG.koi.fryCost);
  assert.equal(s.coins, 1000 - 2 * FISH_CATALOG.koi.fryCost);
  assert.equal(s.inventory.fishFry.koi, 2);
  assert.equal(act(s, { type: "buy_fish_fry", species: "koi", quantity: 0 }).ok, false);
  const poor = createInitialFarmState(T0);
  poor.coins = 10;
  assert.equal(act(poor, { type: "buy_fish_fry", species: "koi", quantity: 1 }).ok, false, "can't afford");

  const st = act(s, { type: "stock_fish", x: 23, z: 24, species: "koi" });
  assert.ok(st.ok, st.message);
  assert.equal(st.sound, "water");
  assert.equal(s.inventory.fishFry.koi, 1);
  const koi = getTile(s, 23, 24)!.fish!;
  assert.deepEqual([koi.species, koi.stockedAt, koi.growth, koi.fedBoost], ["koi", T0, 0.05, 0.4]);
  assert.equal(act(s, { type: "stock_fish", x: 23, z: 24, species: "koi" }).ok, false, "already stocked");
  assert.equal(act(s, { type: "stock_fish", x: 12, z: 24, species: "koi" }).ok, false, "dry land");
  assert.equal(act(s, { type: "stock_fish", x: 30, z: 17, species: "koi" }).ok, false, "locked creek");
  assert.ok(act(s, { type: "stock_fish", x: 21, z: 22, species: "trout" }).ok);
  assert.equal(act(s, { type: "stock_fish", x: 22, z: 22, species: "trout" }).ok, false, "out of trout fry");

  // Farmer hauls a feed sack from the Warehouse to the pond.
  const f = rowan(s);
  const pick = act(s, { type: "pickup_feed", farmerId: ROWAN });
  assert.ok(pick.ok);
  assert.equal(pick.sound, "plant");
  assert.equal(s.inventory.feed, 23);
  assert.deepEqual(f.carrying, { kind: "feed", quantity: 1 });
  const fed = act(s, { type: "feed_fish", x: 23, z: 24, farmerId: ROWAN });
  assert.ok(fed.ok);
  assert.equal(fed.sound, "water");
  assert.equal(koi.fedBoost, 1);
  assert.equal(f.carrying, null, "sack used up");
  assert.equal(s.inventory.feed, 23, "carried sack, not stock");
  assert.equal(act(s, { type: "feed_fish", x: 12, z: 24 }).ok, false, "no fish there");

  // Fed fish grow faster than unfed fish.
  const unfed = getTile(s, 21, 22)!.fish!;
  unfed.fedBoost = 0;
  const k0 = koi.growth;
  const u0 = unfed.growth;
  runFor(s, 10, T0, 0.5);
  const kd = (koi.growth - k0) * FISH_CATALOG.koi.growSeconds;
  const ud = (unfed.growth - u0) * FISH_CATALOG.trout.growSeconds;
  assert.ok(kd > ud * 1.4, `fed ${kd.toFixed(3)} vs unfed ${ud.toFixed(3)}`);
  assert.ok(koi.fedBoost < 1 && koi.fedBoost > 0.9, "fed boost slowly fades");

  assert.equal(act(s, { type: "harvest_fish", x: 23, z: 24, farmerId: ROWAN }).ok, false, "not grown yet");
  koi.growth = 1;
  const harvested = s.stats.totalHarvested;
  const net = act(s, { type: "harvest_fish", x: 23, z: 24, farmerId: ROWAN });
  assert.ok(net.ok, net.message);
  assert.equal(net.sound, "harvest");
  assert.equal(getTile(s, 23, 24)!.fish, null);
  // Re-read through rowan(): strict asserts above narrowed `f.carrying` to null.
  const cargo = rowan(s).carrying;
  const carried = cargo?.kind === "harvest" ? cargo : null;
  assert.ok(carried && carried.itemId === "koi" && carried.quantity >= 1 && carried.quantity <= 2);
  assert.equal(s.inventory.harvest.koi, 0, "still in the farmer's arms");
  assert.equal(s.stats.totalHarvested, harvested + carried!.quantity);

  const dep = act(s, { type: "deposit_warehouse", farmerId: ROWAN });
  assert.ok(dep.ok);
  assert.equal(dep.sound, "coin");
  assert.equal(dep.message, `Rowan stored ${carried!.quantity} Sunburst Koi in the Warehouse.`);
  assert.equal(s.inventory.harvest.koi, carried!.quantity);
  assert.equal(f.carrying, null);
  assert.equal(act(s, { type: "deposit_warehouse", farmerId: ROWAN }).ok, false, "empty hands");
  assert.equal(act(s, { type: "deposit_warehouse", farmerId: "nobody" }).ok, false);

  // Without a farmer the catch goes straight to the Warehouse.
  getTile(s, 22, 23)!.fish!.growth = 1;
  assert.ok(act(s, { type: "harvest_fish", x: 22, z: 23 }).ok);
  assert.ok(s.inventory.harvest.carp >= 1);
  const sale = act(s, { type: "sell_all_harvest" });
  assert.ok(sale.ok, "fish sell at market");
});

test("rain speeds pond fish growth (x1.25), storm x1.15, capped at 1", () => {
  const mk = (weather: "sunny" | "rain" | "storm") => {
    const s = createInitialFarmState(T0);
    s.clock.weather = weather;
    const fish = getTile(s, 21, 23)!.fish!;
    fish.fedBoost = 0;
    fish.growth = 0.1;
    fishMod.tickPondFish(s, 10, T0);
    return fish.growth - 0.1;
  };
  const sunny = mk("sunny");
  assert.ok(Math.abs(sunny - 10 / FISH_CATALOG.trout.growSeconds) < 1e-9);
  assert.ok(Math.abs(mk("rain") / sunny - 1.25) < 1e-9);
  assert.ok(Math.abs(mk("storm") / sunny - 1.15) < 1e-9);
  const s = createInitialFarmState(T0);
  const r = fishMod.tickPondFish(s, 10_000, T0);
  assert.equal(r.fishGrown, 2);
  assert.equal(getTile(s, 22, 23)!.fish!.growth, 1);
  assert.equal(fishMod.tickPondFish(s, 10, T0).fishGrown, 0, "already mature fish aren't recounted");
});

test("pond fish grow live and offline (WelcomeBackSummary.fishGrown)", () => {
  const live = createInitialFarmState(T0);
  runFor(live, 75, T0, 0.5);
  assert.equal(getTile(live, 22, 23)!.fish!.growth, 1, "carp matured within ~a minute");
  assert.ok(getTile(live, 21, 23)!.fish!.growth < 1, "trout still growing");

  const s = createInitialFarmState(T0);
  const summary = simulateOfflineElapsed(s, T0 + 20 * 60_000);
  assert.equal(summary.fishGrown, 2, JSON.stringify(summary));
  assert.equal(getTile(s, 21, 23)!.fish!.growth, 1);
  const none = simulateOfflineElapsed(s, T0 + 30 * 60_000);
  assert.equal(none.fishGrown, 0);
  assertSane(s);
});

/* ---------------------------------------------------------------- */
console.log("\nWarehouse logistics");
test("farmer harvests go into their arms; deposit stores them; nothing is lost", () => {
  const s = createInitialFarmState(T0);
  const f = rowan(s);
  assert.equal(f.carrying ?? null, null);
  const h1 = act(s, { type: "harvest", x: 11, z: 13, farmerId: ROWAN });
  assert.ok(h1.ok, h1.message);
  assert.match(h1.message ?? "", /Rowan is carrying it to the Warehouse/);
  assert.equal(s.inventory.harvest.turnip, 0, "not stored yet");
  assert.equal(f.carrying?.kind, "harvest");
  const q1 = f.carrying!.quantity;
  act(s, { type: "harvest", x: 12, z: 13, farmerId: ROWAN }); // another turnip stacks
  assert.equal(f.carrying!.kind === "harvest" && f.carrying!.itemId, "turnip");
  const turnips = f.carrying!.quantity;
  assert.ok(turnips > q1);
  act(s, { type: "harvest", x: 13, z: 13, farmerId: ROWAN }); // carrot: turnips dropped in stock first
  assert.equal(s.inventory.harvest.turnip, turnips);
  assert.equal(f.carrying!.kind === "harvest" && f.carrying!.itemId, "carrot");
  const dep = act(s, { type: "deposit_warehouse", farmerId: ROWAN });
  assert.ok(dep.ok);
  assert.match(dep.message ?? "", /^Rowan stored \d Honey Carrot in the Warehouse\.$/);
  assert.equal(s.inventory.harvest.turnip + s.inventory.harvest.carrot, s.stats.totalHarvested, "every item accounted for");

  // Unknown farmer id => legacy direct-to-Warehouse behaviour.
  assert.ok(act(s, { type: "harvest", x: 14, z: 13, farmerId: "ghost" }).ok);
  assert.equal(f.carrying, null);
  assert.equal(s.inventory.harvest.turnip + s.inventory.harvest.carrot, s.stats.totalHarvested);

  // A farmer hauling feed sends fresh produce straight to stock and keeps the sack.
  act(s, { type: "pickup_feed", farmerId: ROWAN });
  s.inventory.harvest.apple_tree = 0;
  assert.ok(act(s, { type: "harvest", x: 11, z: 11, farmerId: ROWAN }).ok);
  assert.deepEqual(f.carrying, { kind: "feed", quantity: 1 });
  assert.ok(s.inventory.harvest.apple_tree >= 2);
});

test("animal products ride in the farmer's arms to the Warehouse", () => {
  const s = createInitialFarmState(T0);
  const f = rowan(s);
  const cow = s.animals.find((a) => a.species === "cow")!;
  const sheep = s.animals.find((a) => a.species === "sheep")!;
  cow.productReady = true;
  sheep.productReady = true;
  const r = act(s, { type: "interact_animal", animalId: cow.id, farmerId: ROWAN });
  assert.ok(r.ok);
  assert.deepEqual(f.carrying, { kind: "harvest", itemId: "milk", quantity: 1 });
  assert.equal(s.inventory.harvest.milk, 0);
  assert.equal(s.stats.animalsCollected, 1);
  act(s, { type: "interact_animal", animalId: sheep.id, farmerId: ROWAN });
  assert.equal(s.inventory.harvest.milk, 1, "milk dropped off before carrying wool");
  assert.deepEqual(f.carrying, { kind: "harvest", itemId: "wool", quantity: 1 });
  assert.ok(act(s, { type: "operate_machine", x: 15, z: 11, farmerId: ROWAN }).ok, "warehouse accepts deposits");
  assert.equal(s.inventory.harvest.wool, 1);
  assert.equal(f.carrying, null);
});

test("pickup_feed -> fill_trough / feed_animal; out of feed fails cleanly", () => {
  const s = createInitialFarmState(T0);
  const f = rowan(s);
  const trough = getTile(s, 20, 16)!.structure!;
  const hen = s.animals.find((a) => a.species === "chicken")!;
  hen.happiness = 50;
  assert.ok(act(s, { type: "pickup_feed", farmerId: ROWAN }).ok);
  const again = act(s, { type: "pickup_feed", farmerId: ROWAN });
  assert.ok(again.ok, "already holding a sack");
  assert.equal(s.inventory.feed, 23, "only one sack taken");
  const fill = act(s, { type: "fill_trough", x: 20, z: 16, farmerId: ROWAN });
  assert.ok(fill.ok);
  assert.equal(fill.message, "Refilled the Hay & Water Trough!");
  assert.equal(fill.sound, "plant");
  assert.equal(trough.feedLevel, 1);
  assert.equal(trough.lastOperatedAt, T0);
  assert.equal(trough.activeUntil, T0 + 240_000);
  assert.equal(f.carrying, null);
  assert.equal(s.inventory.feed, 23);
  assert.ok(hen.happiness > 50, "nearby animals perk up");
  assert.ok(act(s, { type: "fill_trough", x: 20, z: 16 }).ok, "direct fill uses Warehouse stock");
  assert.equal(s.inventory.feed, 22);
  assert.equal(act(s, { type: "fill_trough", x: 12, z: 24 }).ok, false, "no trough there");
  assert.ok(act(s, { type: "operate_machine", x: 20, z: 16 }).ok, "operating a trough refills it");
  assert.equal(s.inventory.feed, 21);

  const cow = s.animals.find((a) => a.species === "cow")!;
  cow.hunger = 20;
  cow.happiness = 50;
  act(s, { type: "pickup_feed", farmerId: ROWAN });
  const feed = act(s, { type: "feed_animal", animalId: cow.id, farmerId: ROWAN });
  assert.ok(feed.ok);
  assert.equal(feed.sound, "cow");
  assert.equal(cow.hunger, 100);
  assert.equal(cow.happiness, 60);
  assert.equal(f.carrying, null);
  assert.equal(s.inventory.feed, 20);
  assert.equal(act(s, { type: "feed_animal", animalId: "nope" }).ok, false);

  s.inventory.feed = 0;
  assert.equal(act(s, { type: "pickup_feed", farmerId: ROWAN }).ok, false);
  assert.equal(act(s, { type: "fill_trough", x: 20, z: 16, farmerId: ROWAN }).ok, false);
  assert.equal(act(s, { type: "feed_animal", animalId: cow.id }).ok, false);
  assert.equal(act(s, { type: "feed_fish", x: 22, z: 23 }).ok, false);
  assert.equal(s.inventory.feed, 0);
});

test("buy_feed bundles, craft_feed from crops", () => {
  const s = createInitialFarmState(T0);
  const b = act(s, { type: "buy_feed", quantity: 2 });
  assert.ok(b.ok);
  assert.equal(s.inventory.feed, 24 + 2 * FEED_BUNDLE_SIZE);
  assert.equal(s.coins, 240 - 2 * FEED_BUNDLE_COST);
  assert.equal(b.coinsDelta, -2 * FEED_BUNDLE_COST);
  assert.equal(act(s, { type: "buy_feed", quantity: 0 }).ok, false);
  assert.equal(act(s, { type: "buy_feed", quantity: 99 }).ok, false, "too expensive");
  assert.equal(act(s, { type: "craft_feed", cropId: "turnip" }).ok, false, "no turnips stored");
  s.inventory.harvest.turnip = 1;
  s.inventory.harvest.pumpkin = 1;
  const c = act(s, { type: "craft_feed", cropId: "turnip" });
  assert.ok(c.ok);
  assert.equal(s.inventory.harvest.turnip, 0);
  assert.equal(s.inventory.feed, 24 + 2 * FEED_BUNDLE_SIZE + 3);
  assert.equal(act(s, { type: "craft_feed", cropId: "pumpkin" }).ok, false, "pumpkins aren't feed");
});

test("troughs feed animals only while stocked, and drain as they eat", () => {
  const run = (feedLevel: number | undefined) => {
    const s = createInitialFarmState(T0);
    for (const t of s.tiles) if (t.enclosureId !== null) t.grazed = 1; // pen grass eaten down
    const trough = getTile(s, 20, 16)!.structure!;
    trough.feedLevel = feedLevel;
    for (const a of s.animals) a.hunger = 30;
    runFor(s, 20, T0, 0.5);
    return { s, trough, hunger: s.animals.map((a) => a.hunger) };
  };
  const full = run(1);
  assert.ok(full.hunger.every((h) => h > 35), `stocked trough fed everyone: ${full.hunger.map(Math.round)}`);
  assert.ok(full.trough.feedLevel! < 1 && full.trough.feedLevel! > 0.3, `trough drained to ${full.trough.feedLevel}`);
  const empty = run(0);
  assert.ok(empty.hunger.every((h) => h < 30), `empty trough feeds nobody: ${empty.hunger.map(Math.round)}`);
  assert.equal(empty.trough.feedLevel, 0);
  const legacy = run(undefined);
  assert.ok(legacy.hunger.every((h) => h < 30), "an unfilled (legacy) trough is empty");
  assertSane(full.s);
});

test("Warehouse: animal barrier, buildable, old saves gain one, demolish packs it away", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  assert.ok(act(s, { type: "buy_machinery", machineryId: "warehouse" }).ok);
  assert.ok(act(s, { type: "place_machinery", x: 12, z: 24, machineryId: "warehouse" }).ok);
  const anchors = (st: FarmState) => st.tiles.filter((t) => t.structure?.type === "warehouse" && !t.structure.isPart);
  assert.equal(anchors(s).length, 2, "two Warehouses (anchor tiles)");
  assert.equal(s.tiles.filter((t) => t.structure?.type === "warehouse").length, 8, "each 2×2 Warehouse covers 4 tiles");

  const clearStarterWarehouse = (st: FarmState) => {
    for (const [x, z] of [[14, 10], [15, 10], [14, 11], [15, 11]]) getTile(st, x, z)!.structure = null;
  };
  const old = JSON.parse(JSON.stringify(createInitialFarmState(T0))) as FarmState;
  clearStarterWarehouse(old);
  const inv = old.inventory as unknown as Record<string, unknown>;
  delete inv.feed;
  delete inv.fishFry;
  delete (old.inventory.harvest as Partial<FarmState["inventory"]["harvest"]>).carp;
  delete (old.inventory.harvest as Partial<FarmState["inventory"]["harvest"]>).flour;
  delete (old.inventory.machinery as Partial<FarmState["inventory"]["machinery"]>).warehouse;
  delete (old.market.multipliers as Partial<FarmState["market"]["multipliers"]>).koi;
  ensureFarmStateUpgraded(old);
  assert.equal(getTile(old, 14, 10)!.structure?.type, "warehouse");
  assert.equal(getTile(old, 14, 10)!.structure?.footprintW, 2, "restored as a full 2×2 at the starter anchor");
  assert.equal(getTile(old, 15, 11)!.structure?.type, "warehouse");
  assert.equal(old.inventory.feed, 18);
  assert.deepEqual(old.inventory.fishFry, { carp: 0, trout: 0, koi: 0 });
  assert.equal(old.inventory.harvest.carp, 0);
  assert.equal(old.inventory.harvest.flour, 0);
  assert.equal(old.inventory.machinery.warehouse, 0);
  assert.equal(old.market.multipliers.koi, 1);
  ensureFarmStateUpgraded(old);
  assert.equal(anchors(old).length, 1, "idempotent");

  // An old save with a rock on the starter spot gets a full 2×2 Warehouse nearby.
  const blocked = JSON.parse(JSON.stringify(createInitialFarmState(T0))) as FarmState;
  clearStarterWarehouse(blocked);
  getTile(blocked, 15, 11)!.structure = { type: "rock", placedAt: T0, variantSeed: 0.5 };
  ensureFarmStateUpgraded(blocked);
  const spot = anchors(blocked)[0];
  assert.ok(spot, "placed nearby instead");
  assert.equal(spot.parcelId, "homestead");
  assert.equal(spot.structure!.footprintW, 2);
  assert.equal(getTile(blocked, 15, 11)!.structure!.type, "rock", "the rock is untouched");
  assert.ok(Math.max(Math.abs(spot.x - 14), Math.abs(spot.z - 10)) <= 3, `at ${spot.x},${spot.z}`);
  for (const t of blocked.tiles) if (t.structure?.isPart && t.structure.type === "warehouse") {
    assert.deepEqual([t.structure.anchorX, t.structure.anchorZ], [spot.x, spot.z]);
  }

  // A homestead too crowded for any 2×2 site falls back to a legacy 1×1 Warehouse.
  const crowded = JSON.parse(JSON.stringify(createInitialFarmState(T0))) as FarmState;
  clearStarterWarehouse(crowded);
  for (const t of crowded.tiles) {
    if (t.parcelId !== "homestead" || t.structure || t.crop || t.ground === "water" || t.enclosureId !== null) continue;
    if (t.x === 16 && t.z === 10) continue;
    t.structure = { type: "rock", placedAt: T0, variantSeed: 0.5 };
  }
  ensureFarmStateUpgraded(crowded);
  const tiny = getTile(crowded, 16, 10)!.structure!;
  assert.equal(tiny.type, "warehouse");
  assert.deepEqual([tiny.footprintW, tiny.footprintH], [1, 1]);
  assert.equal(crowded.tiles.filter((t) => t.structure?.type === "warehouse").length, 1);

  // Demolishing a secondary tile clears the whole 2×2 Warehouse and refunds it once.
  const d = createInitialFarmState(T0);
  assert.ok(act(d, { type: "demolish", x: 15, z: 11 }).ok);
  assert.equal(d.inventory.machinery.warehouse, 1);
  tickSimulation(d, 0.1, T0 + 100);
  assert.equal(d.tiles.some((t) => t.structure?.type === "warehouse"), false, "not auto-respawned while in storage");
  assert.ok(act(d, { type: "place_machinery", x: 14, z: 10, machineryId: "warehouse" }).ok);
});

/* ---------------------------------------------------------------- */
console.log("\nFarmer-operated machines");
test("sprinkler: valve boost waters a 7×7 patch; needs a flowing ditch; dry without one", () => {
  const dry = createInitialFarmState(T0);
  dry.coins = 1000;
  act(dry, { type: "buy_machinery", machineryId: "sprinkler" });
  bare(dry, 20, 25);
  assert.ok(act(dry, { type: "place_machinery", x: 20, z: 25, machineryId: "sprinkler" }).ok);
  const dryNear = bare(dry, 20, 27, "soil");
  dryNear.moisture = 0.1;
  let now = runFor(dry, 5, T0, 0.5);
  assert.ok(dryNear.moisture < 0.2, "no ditch → no mist");
  assert.ok(Math.abs(getTile(dry, 20, 25)!.structure!.charge! - (0.6 - 5 / 300)) < 1e-6, "untended pressure drains");
  assert.equal(act(dry, { type: "operate_machine", x: 20, z: 25, farmerId: ROWAN }, now).ok, false, "valve needs ditch");

  const s = createInitialFarmState(T0);
  s.coins = 1000;
  sunnyNoon(s);
  act(s, { type: "buy_machinery", machineryId: "sprinkler" });
  bare(s, 20, 24, "grass", 0.06);
  assert.ok(act(s, { type: "dig_ditch", x: 20, z: 24 }).ok);
  bare(s, 20, 25);
  assert.ok(act(s, { type: "place_machinery", x: 20, z: 25, machineryId: "sprinkler" }).ok);
  const sp = getTile(s, 20, 25)!.structure!;
  assert.ok(engine.isDitchFedTile(s, getTile(s, 20, 25)!), "sprinkler sits beside flowing ditch");
  const near = bare(s, 18, 25, "soil"); // 2 tiles west
  const edge = bare(s, 17, 25, "soil"); // 3 tiles west
  near.moisture = edge.moisture = 0.1;
  now = runFor(s, 10, T0, 0.5);
  assert.ok(near.moisture > 0.5, `passive 5×5 mist once ditch-fed (${near.moisture})`);
  assert.ok(edge.moisture < 0.2, "edge outside passive range");
  assert.equal(sp.charge, 1, "ditch keeps full pressure");

  for (const t of s.tiles) if (t.ground === "soil") t.moisture = 0.1;
  const op = act(s, { type: "operate_machine", x: 20, z: 25, farmerId: ROWAN }, now);
  assert.ok(op.ok, op.message);
  assert.equal(op.sound, "water");
  assert.equal(sp.charge, 1);
  assert.equal(sp.activeUntil, now + 150_000);
  assert.equal(sp.lastOperatedAt, now);
  for (const t of s.tiles) {
    if (t.ground !== "soil") continue;
    const inRange = Math.abs(t.x - 20) <= 3 && Math.abs(t.z - 25) <= 3;
    assert.equal(t.moisture >= 0.95, inRange, `soil ${t.x},${t.z} watered=${inRange}`);
  }
  edge.moisture = 0.1;
  now = runFor(s, 5, now, 0.5);
  assert.ok(edge.moisture > 0.3, "boosted 7×7 spray while active");
});

test("windmill grinds carried wheat into 2 Artisan Flour for the Warehouse", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  const f = rowan(s);
  act(s, { type: "buy_machinery", machineryId: "windmill" });
  assert.ok(act(s, { type: "place_machinery", x: 12, z: 11, machineryId: "windmill" }).ok);
  const mill = getTile(s, 12, 11)!.structure!;
  assert.equal(act(s, { type: "pickup_wheat_for_mill", farmerId: ROWAN }).ok, false, "no wheat yet");
  s.inventory.harvest.wheat = 2;
  const pick = act(s, { type: "pickup_wheat_for_mill", farmerId: ROWAN });
  assert.ok(pick.ok);
  assert.equal(pick.sound, "plant");
  assert.equal(s.inventory.harvest.wheat, 1);
  assert.deepEqual(f.carrying, { kind: "wheat_to_mill", quantity: 1 });
  const op = act(s, { type: "operate_machine", x: 12, z: 11, farmerId: ROWAN });
  assert.ok(op.ok, op.message);
  assert.equal(op.sound, "harvest");
  assert.deepEqual(f.carrying, { kind: "harvest", itemId: "flour", quantity: 2 });
  assert.equal(mill.charge, 1);
  assert.equal(mill.activeUntil, T0 + 120_000);
  assert.equal(mill.lastOperatedAt, T0);
  assert.ok(act(s, { type: "deposit_warehouse", farmerId: ROWAN }).ok);
  assert.equal(s.inventory.harvest.flour, 2);
  assert.ok(act(s, { type: "operate_machine", x: 12, z: 11 }).ok, "direct milling uses stored wheat");
  assert.equal(s.inventory.harvest.wheat, 0);
  assert.equal(s.inventory.harvest.flour, 4);
  const tune = act(s, { type: "operate_machine", x: 12, z: 11, farmerId: ROWAN });
  assert.ok(tune.ok);
  assert.match(tune.message ?? "", /\+35%/);
  assert.equal(s.inventory.harvest.flour, 4);
  const sold = act(s, { type: "sell_harvest", itemId: "flour", quantity: 4 });
  assert.ok(sold.ok && (sold.coinsDelta ?? 0) > 0);
});

test("windmill growth aura: +25% passive, +35% while tended", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  act(s, { type: "buy_machinery", machineryId: "windmill" });
  act(s, { type: "place_machinery", x: 12, z: 11, machineryId: "windmill" });
  const near = getTile(s, 13, 16)!; // within 6
  act(s, { type: "till", x: 12, z: 24 });
  const far = getTile(s, 12, 24)!; // 13 away
  act(s, { type: "plant", x: 13, z: 16, cropId: "turnip" });
  act(s, { type: "plant", x: 12, z: 24, cropId: "turnip" });
  near.moisture = far.moisture = 0.9;
  tickSimulation(s, 1, T0 + 1000);
  assert.ok(Math.abs(near.crop!.growth / far.crop!.growth - 1.25) < 0.01, `passive ${near.crop!.growth / far.crop!.growth}`);
  near.crop!.growth = far.crop!.growth = 0;
  act(s, { type: "operate_machine", x: 12, z: 11 }, T0 + 1000);
  tickSimulation(s, 1, T0 + 2000);
  assert.ok(Math.abs(near.crop!.growth / far.crop!.growth - 1.35) < 0.01, `active ${near.crop!.growth / far.crop!.growth}`);
});

test("tractor: farmers board it via operate_machine; swath follows the driver", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  act(s, { type: "buy_machinery", machineryId: "tractor" });
  assert.ok(act(s, { type: "place_machinery", x: 14, z: 22, machineryId: "tractor" }).ok);
  act(s, { type: "hire_farmer" });
  const clara = s.farmers[1];
  const op = act(s, { type: "operate_machine", x: 14, z: 22, farmerId: clara.id });
  assert.ok(op.ok);
  assert.equal(op.sound, "till");
  assert.equal(clara.ridingTractor, true);
  assert.equal(s.player.ridingTractor, false, "player synced only to the head farmer");
  const tr = getTile(s, 14, 22)!.structure!;
  assert.equal(tr.activeUntil, T0 + 180_000);
  assert.equal(tr.lastOperatedAt, T0);
  // Head farmer boarding transfers the seat — Clara is parked so only one rider exists.
  assert.ok(act(s, { type: "operate_machine", x: 14, z: 22 }).ok);
  assert.equal(clara.ridingTractor, false, "previous rider yields the seat");
  assert.equal(s.farmers[0].ridingTractor, true, "defaults to the head farmer");
  assert.equal(s.player.ridingTractor, true);

  // Head farmer harvests a 3-tile swath while driving.
  const lead = s.farmers[0];
  const h = act(s, { type: "harvest", x: 12, z: 13, farmerId: lead.id });
  assert.ok(h.ok);
  assert.equal(getTile(s, 11, 13)!.crop, null);
  assert.equal(getTile(s, 13, 13)!.crop, null);
  assert.ok(lead.carrying?.kind === "harvest" && lead.carrying.itemId === "turnip" && lead.carrying.quantity >= 2);
  assert.ok(s.inventory.harvest.carrot >= 1);
  assert.ok(act(s, { type: "operate_machine", x: 14, z: 22, farmerId: ROWAN }).ok);
  assert.equal(s.farmers[0].ridingTractor, false, "second operate parks it");
  assert.equal(s.player.ridingTractor, false);
});

test("parking the tractor leaves it where the driver got off, not at the shop pad", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  act(s, { type: "buy_machinery", machineryId: "tractor" });
  assert.ok(act(s, { type: "place_machinery", x: 14, z: 22, machineryId: "tractor" }).ok);
  const lead = s.farmers[0];
  assert.ok(act(s, { type: "operate_machine", x: 14, z: 22, farmerId: lead.id }).ok);
  assert.equal(lead.ridingTractor, true);
  // Drive out to open meadow and park.
  lead.x = 10.4;
  lead.z = 20.6;
  for (const [x, z] of [[10, 20], [9, 20], [11, 20], [10, 19], [10, 21]] as const) {
    const t = getTile(s, x, z)!;
    t.ground = "grass";
    t.structure = null;
    t.crop = null;
    t.hasDitch = false;
    t.enclosureId = null;
  }
  assert.ok(act(s, { type: "toggle_tractor" }).ok);
  assert.equal(lead.ridingTractor, false);
  assert.equal(getTile(s, 14, 22)!.structure, null, "old pad is empty");
  assert.equal(getTile(s, 10, 20)!.structure?.type, "tractor", "tractor stays under the driver");
  // Boarding again uses the new pad.
  assert.ok(act(s, { type: "operate_machine", x: 10, z: 20, farmerId: lead.id }).ok);
  assert.equal(lead.ridingTractor, true);
  // Parking from a soil bed steps onto the nearest clear grass.
  lead.x = 12.2;
  lead.z = 13.2;
  getTile(s, 12, 13)!.ground = "soil";
  getTile(s, 12, 13)!.crop = null;
  getTile(s, 12, 13)!.structure = null;
  for (const [x, z] of [[11, 13], [13, 13], [12, 12], [12, 14]] as const) {
    const t = getTile(s, x, z)!;
    t.ground = "grass";
    t.structure = null;
    t.crop = null;
    t.hasDitch = false;
    t.enclosureId = null;
  }
  assert.ok(act(s, { type: "toggle_tractor" }).ok);
  assert.equal(getTile(s, 10, 20)!.structure, null, "previous field pad cleared");
  assert.equal(getTile(s, 12, 13)!.structure, null, "not left on tilled soil");
  const parked = engine.findTractorTile(s);
  assert.ok(parked && parked.structure?.type === "tractor");
  assert.ok(
    Math.hypot(parked.x - 12, parked.z - 13) <= Math.SQRT2 + 1e-9,
    `parked beside the bed at ${parked.x},${parked.z}`
  );
});

test("eco-guardians: tending clears pests in radius+2 and widens protection", () => {
  for (const id of ["scarecrow", "ladybug_box", "owl_perch"] as const) {
    const s = createInitialFarmState(T0);
    s.coins = 1000;
    act(s, { type: "buy_machinery", machineryId: id });
    assert.ok(act(s, { type: "place_machinery", x: 15, z: 17, machineryId: id }).ok);
    const r = catalog.MACHINERY_CATALOG[id].radius;
    const inside = getTile(s, 15, 17 + r + 2)!;
    const outside = getTile(s, 15, 17 + r + 3)!;
    const east = getTile(s, 15 + r + 2, 17)!; // west would reach locked land for the owl
    for (const t of [inside, outside, east]) t.pest = { type: "crow", spawnedAt: T0, severity: 0.5 };
    const op = act(s, { type: "operate_machine", x: 15, z: 17, farmerId: ROWAN });
    assert.ok(op.ok, op.message);
    assert.equal(op.sound, "spray");
    assert.equal(inside.pest, null, `${id} cleared r+2`);
    assert.equal(east.pest, null);
    assert.ok(outside.pest, `${id} leaves pests beyond r+2`);
    assert.equal(s.stats.pestsCleared, 2);
    const st = getTile(s, 15, 17)!.structure!;
    assert.deepEqual([st.charge, st.activeUntil, st.lastOperatedAt], [1, T0 + 300_000, T0]);
  }
  const base = new Map([["scarecrow", [[15, 17] as const]]]) as Map<import("../../lib/types").StructureType, Array<readonly [number, number]>>;
  assert.equal(cropsMod.isPestGuarded(base, "crow", 15, 23, false), false, "beyond base radius 4");
  assert.equal(cropsMod.isPestGuarded(base, "crow", 15, 23, false, base), true, "tended: radius 6");
  assert.equal(cropsMod.isPestGuarded(base, "crow", 15, 24, false, base), false);
});

test("lantern lights up; warehouse/other tiles; invalid operate targets", () => {
  const s = createInitialFarmState(T0);
  const op = act(s, { type: "operate_machine", x: 16, z: 15, farmerId: ROWAN });
  assert.ok(op.ok);
  assert.equal(op.sound, "coin");
  const lamp = getTile(s, 16, 15)!.structure!;
  assert.deepEqual([lamp.charge, lamp.activeUntil, lamp.lastOperatedAt], [1, T0 + 360_000, T0]);
  const wh = act(s, { type: "operate_machine", x: 15, z: 11 });
  assert.ok(wh.ok, "empty-handed warehouse visit is fine");
  assert.equal(act(s, { type: "operate_machine", x: 19, z: 17 }).ok, false, "fence");
  assert.equal(act(s, { type: "operate_machine", x: 12, z: 24 }).ok, false, "empty grass");
  assert.equal(act(s, { type: "operate_machine", x: 17, z: 10 }).ok, false, "barn");
});

test("add_plans: stock_fish only on open pond water, operate_machine only on machines", () => {
  const s = createInitialFarmState(T0);
  const r = act(s, {
    type: "add_plans",
    plans: [
      { kind: "stock_fish", x: 23, z: 24, fishSpecies: "carp" },
      { kind: "stock_fish", x: 22, z: 23, fishSpecies: "carp" }, // already has fish
      { kind: "stock_fish", x: 12, z: 24, fishSpecies: "carp" }, // dry land
      { kind: "stock_fish", x: 30, z: 17, fishSpecies: "carp" }, // locked creek
      { kind: "operate_machine", x: 16, z: 15 }, // lantern
      { kind: "operate_machine", x: 15, z: 11 }, // warehouse (2×2 part tile → plan targets its anchor 14,10)
      { kind: "operate_machine", x: 19, z: 17 }, // fence
      { kind: "operate_machine", x: 12, z: 24 }, // grass
      { kind: "water", x: 21, z: 22 }, // pond: still rejected for other kinds
    ],
  });
  assert.ok(r.ok, r.message);
  assert.deepEqual(
    s.plans.map((p) => `${p.kind}@${p.x},${p.z}`).sort(),
    ["operate_machine@14,10", "operate_machine@16,15", "stock_fish@23,24"]
  );
  assert.equal(s.plans.find((p) => p.kind === "stock_fish")!.fishSpecies, "carp");
});

test("auto_interact nets mature fish, stocks empty water, operates machines", () => {
  const s = createInitialFarmState(T0);
  getTile(s, 22, 23)!.fish!.growth = 1;
  assert.equal(act(s, { type: "auto_interact", x: 22, z: 23 }).sound, "harvest");
  assert.ok(s.inventory.harvest.carp >= 1);
  assert.equal(act(s, { type: "auto_interact", x: 22, z: 23 }).sound, "water", "restocks with fry");
  assert.equal(getTile(s, 22, 23)!.fish!.species, "carp");
  assert.equal(act(s, { type: "auto_interact", x: 16, z: 15 }).sound, "coin", "lights the lantern");
  const copy = JSON.parse(JSON.stringify(s)) as FarmState;
  act(copy, { type: "pickup_feed", farmerId: ROWAN });
  simulateOfflineElapsed(copy, T0 + 10 * 60_000);
  assert.deepEqual(rowan(copy).carrying, { kind: "feed", quantity: 1 }, "carried cargo survives save/offline");
  assertSane(copy);
});


/* ---------------------------------------------------------------- */
console.log("\nPick & drop animals, Animal House assignments");

function lockedLandTile(s: FarmState) {
  const t = s.tiles.find((q) => !s.unlockedParcels.includes(q.parcelId) && q.ground !== "water" && !q.structure);
  assert.ok(t, "a locked land tile exists");
  return t;
}

test("move_animal: drop an escaped animal back into the pen; refuse fences, buildings & locked land", () => {
  const s = createInitialFarmState(T0);
  const clover = s.animals.find((a) => a.name === "Clover")!;
  const penId = getTile(s, 21, 18)!.enclosureId;
  assert.ok(penId !== null);

  // Clover has wandered out onto the meadow and is flagged escaped.
  clover.x = clover.targetX = 12.5;
  clover.z = clover.targetZ = 24.5;
  clover.state = "escaping";
  clover.vx = 0.4;
  recomputeEnclosures(s);
  clover.escaped = true;
  s.enclosure.escapedAnimalIds = [clover.id];
  assert.equal(clover.enclosed, false);
  const happy = clover.happiness;

  const fenceDrop = act(s, { type: "move_animal", animalId: clover.id, x: 19.5, z: 17.5 });
  assert.equal(fenceDrop.ok, false, "fence post");
  assert.equal(fenceDrop.message, "Drop the animal on open unlocked ground or inside a fenced pen.");
  assert.equal(act(s, { type: "move_animal", animalId: clover.id, x: 23.2, z: 16.7 }).ok, false, "coop");
  assert.equal(act(s, { type: "move_animal", animalId: clover.id, x: 17.5, z: 10.5 }).ok, false, "barn");
  assert.equal(act(s, { type: "move_animal", animalId: clover.id, x: 22.5, z: 23.5 }).ok, false, "cows can't be dropped in the pond");
  const locked = lockedLandTile(s);
  assert.equal(act(s, { type: "move_animal", animalId: clover.id, x: locked.x + 0.5, z: locked.z + 0.5 }).ok, false, "locked parcel");
  assert.equal(act(s, { type: "move_animal", animalId: clover.id, x: -3, z: 4 }).ok, false, "off the map");
  assert.equal(act(s, { type: "move_animal", animalId: "animal-nobody", x: 21.5, z: 18.5 }).ok, false, "unknown animal");
  assert.equal(clover.x, 12.5, "failed drops leave the animal where it was");
  assert.equal(clover.escaped, true);

  const r = act(s, { type: "move_animal", animalId: clover.id, x: 21.7, z: 18.2 });
  assert.ok(r.ok, r.message);
  assert.equal(r.sound, "cow");
  assert.equal(r.message, "Placed Clover safely inside the pen!");
  assert.equal(clover.x, 21.5);
  assert.equal(clover.z, 18.5);
  assert.equal(clover.targetX, 21.5);
  assert.equal(clover.targetZ, 18.5);
  assert.equal(clover.vx, 0);
  assert.equal(clover.vz, 0);
  assert.equal(clover.state, "grazing");
  assert.equal(clover.stateTimer, 2.5);
  assert.equal(clover.enclosed, true);
  assert.equal(clover.enclosureId, penId);
  assert.equal(clover.escaped, false);
  assert.equal(clover.happiness, Math.min(100, happy + 4));
  assert.ok(!s.enclosure.escapedAnimalIds.includes(clover.id));

  // Lift Ginger out of the pen onto open meadow.
  const ginger = s.animals.find((a) => a.name === "Ginger")!;
  const out = act(s, { type: "move_animal", animalId: ginger.id, x: 12.5, z: 24.5 });
  assert.ok(out.ok, out.message);
  assert.equal(out.message, "Moved Ginger to the meadow (unenclosed).");
  assert.equal(ginger.enclosed, false);
  assert.equal(ginger.enclosureId, null);
  assert.equal(ginger.escaped, false);

  // Ducks may be dropped onto pond water.
  const puddle = s.animals.find((a) => a.name === "Puddle")!;
  const splash = act(s, { type: "move_animal", animalId: puddle.id, x: 21.5, z: 23.5 });
  assert.ok(splash.ok, splash.message);
  assert.equal(splash.sound, "duck");

  runFor(s, 20, T0);
  assert.ok(insidePen(clover), "Clover stays in the pen after the drop");
  assert.equal(clover.enclosed, true);
  assertSane(s);
});

test("set_coop_species: dedupes/validates, allows empty, only on an Animal House", () => {
  const s = createInitialFarmState(T0);
  // The 2×1 starter house is anchored at (22,16); (23,16) is its secondary tile and
  // every set_coop_species below clicks that secondary tile.
  const coop = getTile(s, 22, 16)!.structure!;
  assert.equal(getTile(s, 23, 16)!.structure!.isPart, true);
  assert.deepEqual([...coop.assignedSpecies!].sort(), ALL_SPECIES_SORTED, "starter coop welcomes all");

  const r = act(s, { type: "set_coop_species", x: 23, z: 16, species: ["duck", "chicken", "duck"] });
  assert.ok(r.ok, r.message);
  assert.equal(r.sound, "fence");
  assert.deepEqual([...coop.assignedSpecies!].sort(), ["chicken", "duck"]);

  const junk = ["sheep", "dragon", "sheep"] as unknown as ("sheep")[];
  assert.ok(act(s, { type: "set_coop_species", x: 23, z: 16, species: junk }).ok);
  assert.deepEqual(coop.assignedSpecies, ["sheep"]);

  assert.ok(act(s, { type: "set_coop_species", x: 23, z: 16, species: [] }).ok, "empty = unassigned");
  assert.deepEqual(coop.assignedSpecies, []);

  assert.equal(act(s, { type: "set_coop_species", x: 17, z: 10, species: ["cow"] }).ok, false, "barn");
  assert.equal(act(s, { type: "set_coop_species", x: 12, z: 24, species: ["cow"] }).ok, false, "grass");

  // Legacy saves: coops without an assignment default to every species.
  delete coop.assignedSpecies;
  delete (s.inventory.machinery as Partial<Record<string, number>>).coop;
  ensureFarmStateUpgraded(s);
  assert.deepEqual([...coop.assignedSpecies!].sort(), ALL_SPECIES_SORTED);
  assert.equal(s.inventory.machinery.coop, 0);
});

test("Animal Houses route new animals: ducks to the duck pen, cows to the cow pen; extra houses demolishable", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const starterPen = getTile(s, 21, 18)!.enclosureId!;

  // Starter house: ducks & chickens only.
  assert.ok(act(s, { type: "set_coop_species", x: 23, z: 16, species: ["duck", "chicken"] }).ok);

  // Build a second pen (posts 10..14 x 19..23) whose east wall includes a new Animal House.
  assert.ok(act(s, { type: "buy_machinery", machineryId: "coop" }).ok);
  assert.equal(s.inventory.machinery.coop, 1);
  for (let z = 19; z <= 23; z++) {
    for (let x = 10; x <= 14; x++) {
      const edge = x === 10 || x === 14 || z === 19 || z === 23;
      if (!edge || (x === 14 && z === 21)) continue;
      assert.ok(act(s, { type: "place_fence", x, z }).ok, `fence ${x},${z}`);
    }
  }
  const placed = act(s, { type: "place_machinery", x: 14, z: 21, machineryId: "coop" });
  assert.ok(placed.ok, placed.message);
  const house2 = getTile(s, 14, 21)!.structure!;
  assert.equal(house2.type, "coop");
  assert.deepEqual([...house2.assignedSpecies!].sort(), ALL_SPECIES_SORTED, "new houses welcome all by default");
  const cowPen = getTile(s, 12, 21)!.enclosureId!;
  assert.ok(cowPen !== null && cowPen !== starterPen, "second closed pen");
  assert.ok(act(s, { type: "set_coop_species", x: 14, z: 21, species: ["cow"] }).ok);

  const cowHome = engine.findMatchingCoop(s, "cow", 21.5, 18.5)!;
  assert.deepEqual([cowHome.x, cowHome.z], [14, 21], "cows home to the cow house even from the starter pen");
  const duckHome = engine.findMatchingCoop(s, "duck", 12.5, 21.5)!;
  assert.deepEqual([duckHome.x, duckHome.z], [22, 16], "the 2×1 starter house's anchor");
  const sheepHome = engine.findMatchingCoop(s, "sheep", 12.5, 21.5)!;
  assert.deepEqual([sheepHome.x, sheepHome.z], [14, 21], "unassigned species fall back to the nearest house");

  for (let i = 0; i < 3; i++) {
    const now = T0 + i * 1000;
    const before = s.animals.length;
    assert.ok(act(s, { type: "buy_animal", species: "duck" }, now).ok);
    const duck = s.animals[before];
    assert.equal(duck.species, "duck");
    assert.equal(duck.enclosureId, starterPen, "new duck lands in the duck-house pen");
    assert.ok(duck.enclosed);

    assert.ok(act(s, { type: "buy_animal", species: "cow" }, now + 500).ok);
    const cow = s.animals[before + 1];
    assert.equal(cow.species, "cow");
    assert.equal(cow.enclosureId, cowPen, "new cow lands in the cow-house pen");
    assert.ok(cow.x > 10 && cow.x < 14 && cow.z > 19 && cow.z < 23);
  }

  // Animals in the cow pen huddle beside their own house in a storm.
  s.clock.weather = "storm";
  runFor(s, 25, T0 + 10_000);
  for (const a of s.animals.filter((q) => q.enclosureId === cowPen)) {
    assert.ok(Math.hypot(a.x - 14.5, a.z - 21.5) < 2.6, `${a.name} huddles by the cow house`);
  }
  assertSane(s);

  // With two houses, the extra one can be demolished and refunded; the last one stays.
  const d = act(s, { type: "demolish", x: 14, z: 21 });
  assert.ok(d.ok, d.message);
  assert.equal(getTile(s, 14, 21)!.structure, null);
  assert.equal(s.inventory.machinery.coop, 1, "refunded to storage");
  const last = act(s, { type: "demolish", x: 23, z: 16 });
  assert.equal(last.ok, false, "last Animal House is protected");
  assert.equal(getTile(s, 23, 16)!.structure!.type, "coop");
  assert.equal(act(s, { type: "demolish", x: 17, z: 10 }).ok, false, "barn protected");
});

/* ---------------------------------------------------------------- */
console.log("\nRich organic crop environment");
const { computeCropEnvironment } = engine;
const { MACHINERY_CATALOG: MACH, PARCEL_CATALOG: PARCELS } = catalog;

type Tile = FarmState["tiles"][number];
function chebyshevNear(state: FarmState, t: Tile, r: number, pred: (n: Tile) => boolean): boolean {
  return state.tiles.some((n) => n !== t && Math.abs(n.x - t.x) <= r && Math.abs(n.z - t.z) <= r && pred(n));
}
function isOpenLand(t: Tile): boolean {
  return t.ground !== "water" && !t.structure && !t.crop;
}
function plantDirect(t: Tile, id: "turnip" | "carrot" = "turnip"): void {
  t.ground = "soil";
  t.crop = { id, plantedAt: T0, growth: 0, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  t.pest = null;
}

test("computeCropEnvironment: rich organic plot outpaces dry bare soil (>2.2×)", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  assert.ok(act(s, { type: "buy_parcel", parcelId: "golden_valley" }).ok);
  s.clock.weather = "breezy"; // neutral weather for both plots
  s.clock.season = "summer"; // turnips are off-season in summer: no seasonal factor

  // Rich plot: golden valley land beside pond water.
  const rich = s.tiles.find(
    (t) => t.parcelId === "golden_valley" && isOpenLand(t) && chebyshevNear(s, t, 3, (n) => n.ground === "water") &&
      s.tiles.some((n) => n.parcelId === "golden_valley" && isOpenLand(n) && Math.max(Math.abs(n.x - t.x), Math.abs(n.z - t.z)) === 1)
  )!;
  assert.ok(rich, "found a valley plot near water");
  plantDirect(rich);
  rich.moisture = 0.9;
  const neighbors = s.tiles.filter(
    (n) => n.parcelId === "golden_valley" && isOpenLand(n) && Math.max(Math.abs(n.x - rich.x), Math.abs(n.z - rich.z)) === 1
  );
  neighbors[0].wildflower = 0.9; // pollinator meadow
  // The 2×2 windmill needs a clear footprint near the plot that leaves the pollinator meadow alone.
  const millSite = siteFor(
    s,
    "windmill",
    (n) =>
      n.parcelId === "golden_valley" &&
      Math.max(Math.abs(n.x - rich.x), Math.abs(n.z - rich.z)) <= 4 &&
      !(neighbors[0].x - n.x >= 0 && neighbors[0].x - n.x <= 1 && neighbors[0].z - n.z >= 0 && neighbors[0].z - n.z <= 1)
  );
  assert.ok(act(s, { type: "place_machinery", x: millSite.x, z: millSite.z, machineryId: "windmill" }).ok, "windmill built");

  // Dry plot: bare homestead land away from ponds, with the meadow around it mown flat.
  const dry = s.tiles.find((t) => {
    if (t.parcelId !== "homestead" || !isOpenLand(t)) return false;
    if (chebyshevNear(s, t, 3, (n) => n.ground === "water" || (!!n.crop && ["sunflower", "apple_tree", "peach_tree"].includes(n.crop.id)))) return false;
    const saved = t.moisture;
    t.moisture = 0.25;
    const f = computeCropEnvironment(s, t, T0).factors.filter((l) => l !== "Pollinators");
    t.moisture = saved;
    return f.length === 1 && f[0] === "Dry Soil";
  })!;
  assert.ok(dry, "found a bare dry plot");
  for (const n of s.tiles) if (Math.abs(n.x - dry.x) <= 3 && Math.abs(n.z - dry.z) <= 3) n.wildflower = 0;
  plantDirect(dry);
  dry.moisture = 0.25;

  const richEnv = computeCropEnvironment(s, rich, T0);
  const dryEnv = computeCropEnvironment(s, dry, T0);
  for (const f of ["Moist Soil", "Pollinators", "Pond Groundwater", "Windmill Breeze", `${PARCELS.golden_valley.name} +25%`]) {
    assert.ok(richEnv.factors.includes(f), `rich has ${f}: ${richEnv.factors.join(", ")}`);
  }
  assert.deepEqual(dryEnv.factors, ["Dry Soil"]);
  assert.ok(Math.abs(dryEnv.multiplier - 0.55) < 1e-9);
  const expected = 1.35 * 1.15 * 1.15 * 1.25 * 1.25;
  assert.ok(Math.abs(richEnv.multiplier - expected) < 1e-9, `rich mult ${richEnv.multiplier}`);
  assert.ok(richEnv.multiplier / dryEnv.multiplier > 2.2, `ratio ${richEnv.multiplier / dryEnv.multiplier}`);

  // The live tick uses the same multiplier.
  tickSimulation(s, 1, T0 + 1000);
  const ratio = rich.crop!.growth / dry.crop!.growth;
  assert.ok(ratio > 2.2, `live growth ratio ${ratio}`);
  assert.ok(Math.abs(ratio - richEnv.multiplier / dryEnv.multiplier) < 0.02, `live ratio ${ratio} matches env`);
  assert.ok(dry.crop!.growth > 0, "dry crops still grow, just slowly");
});

test("computeCropEnvironment: sprinkler, weather, ladybugs, operated windmill & pests", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const t = s.tiles.find((x) => {
    if (x.parcelId !== "homestead" || !isOpenLand(x)) return false;
    if (chebyshevNear(s, x, 6, (n) => !!n.structure && ["sprinkler", "ladybug_box", "windmill"].includes(n.structure.type))) return false;
    if (chebyshevNear(s, x, 3, (n) => n.ground === "water" || (!!n.crop && ["sunflower", "apple_tree", "peach_tree"].includes(n.crop.id)))) return false;
    return s.tiles.filter((n) => isOpenLand(n) && n.parcelId === "homestead" && Math.max(Math.abs(n.x - x.x), Math.abs(n.z - x.z)) === 1).length >= 3;
  })!;
  for (const n of s.tiles) if (t && Math.abs(n.x - t.x) <= 3 && Math.abs(n.z - t.z) <= 3) n.wildflower = 0;
  assert.ok(t, "found a plain moist plot");
  plantDirect(t);
  t.moisture = 0.9;
  const spots = s.tiles.filter((n) => isOpenLand(n) && n.parcelId === "homestead" && Math.max(Math.abs(n.x - t.x), Math.abs(n.z - t.z)) === 1);
  const base = () => computeCropEnvironment(s, t, T0 + 2000);
  s.clock.season = "summer"; // neutral season for turnips

  s.clock.weather = "sunny";
  s.clock.timeOfDay = 0.5;
  assert.ok(base().factors.includes("Warm Sun"));
  s.clock.timeOfDay = 0.95;
  assert.ok(!base().factors.includes("Warm Sun"), "no warm sun at night");
  s.clock.weather = "rain";
  assert.ok(base().factors.includes("Nourishing Rain"));
  s.clock.weather = "storm";
  assert.ok(base().factors.includes("Storm Wind"));
  s.clock.weather = "breezy";
  const plain = base().multiplier;
  assert.ok(Math.abs(plain - 1.35) < 1e-9, `plain ${plain}`);

  assert.ok(act(s, { type: "place_machinery", x: spots[0].x, z: spots[0].z, machineryId: "sprinkler" }).ok);
  const sprinklerTile = getTile(s, spots[0].x, spots[0].z)!;
  const reserved = new Set(spots.map((n) => `${n.x},${n.z}`));
  reserved.add(`${t.x},${t.z}`);
  const ditchSpot = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dz]) => getTile(s, sprinklerTile.x + dx, sprinklerTile.z + dz))
    .find((n) => n && !n.structure && !reserved.has(`${n.x},${n.z}`))!;
  const feedSprinkler = () => Object.assign(ditchSpot, { hasDitch: true, ditchWet: true, ditchClogged: false });
  feedSprinkler();
  sprinklerTile.structure!.charge = 1;
  assert.ok(base().factors.includes("Sprinkler Mist"));
  assert.ok(act(s, { type: "place_machinery", x: spots[1].x, z: spots[1].z, machineryId: "ladybug_box" }).ok);
  feedSprinkler(); // placement recomputes irrigation and would dry a stub ditch
  assert.ok(base().factors.includes("Ladybug Soil"));
  const mill = siteFor(s, "windmill", (n) => n.parcelId === "homestead" && Math.max(Math.abs(n.x - t.x), Math.abs(n.z - t.z)) <= 3);
  assert.ok(act(s, { type: "place_machinery", x: mill.x, z: mill.z, machineryId: "windmill" }).ok);
  feedSprinkler();
  assert.ok(base().factors.includes("Windmill Breeze"));
  act(s, { type: "operate_machine", x: mill.x, z: mill.z }, T0 + 1000);
  feedSprinkler();
  const tuned = base();
  assert.ok(tuned.factors.includes("Windmill Breeze+") && !tuned.factors.includes("Windmill Breeze"));
  assert.ok(Math.abs(tuned.multiplier - 1.35 * 1.18 * 1.1 * 1.35) < 1e-9, `tuned ${tuned.multiplier}`);
  t.pest = { type: "aphids", spawnedAt: T0, severity: 0.5 };
  const pests = base();
  assert.ok(pests.factors.includes("Pests!"));
  assert.ok(Math.abs(pests.multiplier / tuned.multiplier - 0.35) < 1e-9);
});

/* ---------------------------------------------------------------- */
console.log("\nFishing Booth");

function boothSite(state: FarmState): Tile {
  const pond = getTile(state, 22, 23)!;
  const site = state.tiles.find(
    (t) => state.unlockedParcels.includes(t.parcelId) && isOpenLand(t) && t.enclosureId === null &&
      Math.abs(t.x - pond.x) <= 5 && Math.abs(t.z - pond.z) <= 5 && Math.abs(t.x - 21) <= 5 && Math.abs(t.z - 23) <= 5
  )!;
  assert.ok(site, "found lakeside land for a booth");
  return site;
}

const livingMod: typeof import("../living") = await import("../living");

function fishDelta(state: FarmState, nowMs: number, quality = 0.5): number {
  const fish = getTile(state, 21, 23)!.fish!;
  fish.growth = 0.1;
  fish.fedBoost = 0;
  state.clock.weather = "breezy";
  // Isolate the booth from changes in algae/oxygen and feeding while time advances.
  livingMod.ensureLiving(state, nowMs).eco.pond.quality = quality;
  fishMod.tickPondFish(state, 10, nowMs);
  return fish.growth - 0.1;
}

test("pond ecology slows growth in poor water and rewards healthy ponds", () => {
  const s = createInitialFarmState(T0);
  const neutral = fishDelta(s, T0);
  assert.ok(fishDelta(s, T0, 0.1) < neutral);
  assert.ok(fishDelta(s, T0, 0.9) > neutral);
});

test("fishing booth: +35% pond fish growth passively, +55% when operated", () => {
  const control = createInitialFarmState(T0);
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  const site = boothSite(s);
  const placed = act(s, { type: "place_machinery", x: site.x, z: site.z, machineryId: "fishing_booth" });
  assert.ok(placed.ok, placed.message);
  const base = fishDelta(control, T0 + 10_000);
  assert.ok(Math.abs(base - 10 / FISH_CATALOG.trout.growSeconds) < 1e-9);
  const passive = fishDelta(s, T0 + 10_000);
  assert.ok(Math.abs(passive / base - 1.35) < 1e-9, `passive ${passive / base}`);

  const r = act(s, { type: "operate_machine", x: site.x, z: site.z }, T0 + 20_000);
  assert.ok(r.ok, r.message);
  const booth = getTile(s, site.x, site.z)!.structure!;
  assert.equal(booth.activeUntil, T0 + 20_000 + 180_000);
  assert.equal(booth.lastOperatedAt, T0 + 20_000);
  assert.equal(booth.charge, 1);
  assert.ok(getTile(s, 21, 23)!.fish!.fedBoost >= 0.85, "booth fed nearby pond fish");
  assert.ok(getTile(s, 22, 23)!.fish!.fedBoost >= 0.85);
  const active = fishDelta(s, T0 + 30_000);
  assert.ok(Math.abs(active / base - 1.55) < 1e-9, `active ${active / base}`);
  // The tended boost wears off back to the passive +35%.
  const later = fishDelta(s, T0 + 20_000 + 190_000);
  assert.ok(Math.abs(later / base - 1.35) < 1e-9, `faded ${later / base}`);
  // Far-away fish get nothing: control pond has no booth.
  assert.equal(engine.fishingBoothMultiplier(control, 21, 23, T0), 1);
  assert.equal(engine.fishingBoothMultiplier(s, 21, 23, T0 + 30_000), 1.55);
});

test("fishing booth: operate catches a fresh wild fish into the farmer's arms for the Warehouse", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  const site = boothSite(s);
  assert.ok(act(s, { type: "place_machinery", x: site.x, z: site.z, machineryId: "fishing_booth" }).ok);
  const farmer = s.farmers[0];
  farmer.carrying = null;
  const harvested = s.stats.totalHarvested;
  const stock = { ...s.inventory.harvest };
  const r = act(s, { type: "operate_machine", x: site.x, z: site.z, farmerId: farmer.id }, T0 + 5000);
  assert.ok(r.ok, r.message);
  assert.equal(r.sound, "harvest");
  const c = farmer.carrying!;
  assert.ok(c && c.kind === "harvest", "farmer holds the catch");
  assert.ok(c.kind === "harvest" && ["carp", "trout", "koi"].includes(c.itemId));
  assert.equal(c.quantity, 1);
  assert.equal(s.stats.totalHarvested, harvested + 1);
  const caught = (c as { itemId: "carp" | "trout" | "koi" }).itemId;
  assert.deepEqual(s.inventory.harvest, stock, "nothing stored until delivered");
  assert.ok(
    s.recentEvents.some((e) => e.text === `${farmer.name} caught a fresh ${FISH_CATALOG[caught].name} at the Fishing Booth!`),
    "cozy toast"
  );
  const dep = act(s, { type: "deposit_warehouse", farmerId: farmer.id }, T0 + 6000);
  assert.ok(dep.ok, dep.message);
  assert.equal(farmer.carrying, null);
  assert.equal(s.inventory.harvest[caught], stock[caught] + 1, "delivered to the Warehouse");

  // Without a farmer the catch goes straight into stock; weighted species mix.
  const counts = { carp: 0, trout: 0, koi: 0 };
  for (let i = 0; i < 400; i++) {
    const before = { carp: s.inventory.harvest.carp, trout: s.inventory.harvest.trout, koi: s.inventory.harvest.koi };
    assert.ok(act(s, { type: "operate_machine", x: site.x, z: site.z }, T0 + 10_000 + i * 7919).ok);
    for (const sp of ["carp", "trout", "koi"] as const) counts[sp] += s.inventory.harvest[sp] - before[sp];
  }
  assert.equal(counts.carp + counts.trout + counts.koi, 400);
  assert.ok(counts.carp > counts.trout && counts.trout > counts.koi && counts.koi > 0, JSON.stringify(counts));
  assert.ok(counts.carp > 170 && counts.carp < 270, `carp ~55%: ${counts.carp}`);
});

test("fishing booth: away from water it only tends gear; animal barrier; demolish refunds", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  const dryLand = s.tiles.find(
    (t) => t.parcelId === "homestead" && isOpenLand(t) && t.enclosureId === null && !chebyshevNear(s, t, 5, (n) => n.ground === "water")
  )!;
  assert.ok(dryLand, "found land far from ponds");
  assert.ok(act(s, { type: "place_machinery", x: dryLand.x, z: dryLand.z, machineryId: "fishing_booth" }).ok);
  const farmer = s.farmers[0];
  farmer.carrying = null;
  const harvested = s.stats.totalHarvested;
  const r = act(s, { type: "operate_machine", x: dryLand.x, z: dryLand.z, farmerId: farmer.id }, T0 + 1000);
  assert.ok(r.ok);
  assert.match(r.message ?? "", /pond water/);
  assert.equal(farmer.carrying, null, "no catch without a pond");
  assert.equal(s.stats.totalHarvested, harvested);
  assert.equal(getTile(s, dryLand.x, dryLand.z)!.structure!.activeUntil, T0 + 1000 + 180_000);
  assert.equal(enclosureMod.isAnimalBarrier(getTile(s, dryLand.x, dryLand.z)), true, "booth walls stop animals");

  const d = act(s, { type: "demolish", x: dryLand.x, z: dryLand.z });
  assert.ok(d.ok, d.message);
  assert.equal(getTile(s, dryLand.x, dryLand.z)!.structure, null);
  assert.equal(s.inventory.machinery.fishing_booth, 1, "refunded to storage");

  const old = JSON.parse(JSON.stringify(createInitialFarmState(T0))) as FarmState;
  delete (old.inventory.machinery as Partial<Record<string, number>>).fishing_booth;
  ensureFarmStateUpgraded(old);
  assert.equal(old.inventory.machinery.fishing_booth, 0, "old saves gain a booth slot");
});

/* ---------------------------------------------------------------- */
console.log("\nDirect building & tractor fence rule");
test("place_machinery: spends owned stock first, else builds directly with coins", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  const home = (t: Tile) => t.parcelId === "homestead" && t.enclosureId === null;
  const open: Tile[] = [siteFor(s, "fishing_booth", home)];
  assert.equal(s.inventory.machinery.fishing_booth, 0);
  const direct = act(s, { type: "place_machinery", x: open[0].x, z: open[0].z, machineryId: "fishing_booth" });
  assert.ok(direct.ok, direct.message);
  assert.equal(direct.coinsDelta, -MACH.fishing_booth.cost);
  assert.equal(s.coins, 1000 - MACH.fishing_booth.cost);
  assert.equal(s.inventory.machinery.fishing_booth, 0, "inventory untouched");
  assert.equal(getTile(s, open[0].x, open[0].z)!.structure!.type, "fishing_booth");

  // Owned stock is used before coins.
  open.push(siteFor(s, "windmill", home));
  assert.ok(act(s, { type: "buy_machinery", machineryId: "windmill" }).ok);
  const coins = s.coins;
  const owned = act(s, { type: "place_machinery", x: open[1].x, z: open[1].z, machineryId: "windmill" });
  assert.ok(owned.ok);
  assert.equal(owned.coinsDelta, undefined);
  assert.equal(s.coins, coins);
  assert.equal(s.inventory.machinery.windmill, 0);

  // Too poor and nothing owned: clean failure, nothing built.
  open.push(siteFor(s, "warehouse", home));
  s.coins = 50;
  const poor = act(s, { type: "place_machinery", x: open[2].x, z: open[2].z, machineryId: "warehouse" });
  assert.equal(poor.ok, false);
  assert.equal(poor.message, `${MACH.warehouse.name} costs ${MACH.warehouse.cost} coins.`);
  assert.equal(getTile(s, open[2].x, open[2].z)!.structure, null);
  assert.equal(s.coins, 50);

  // Animal House built straight from the bar gets its default residents.
  open.push(siteFor(s, "coop", home));
  s.coins = 500;
  assert.ok(act(s, { type: "place_machinery", x: open[3].x, z: open[3].z, machineryId: "coop" }).ok);
  assert.ok(Array.isArray(getTile(s, open[3].x, open[3].z)!.structure!.assignedSpecies));
  assert.equal(s.coins, 500 - MACH.coop.cost);
});

test("place_machinery: tractors refused inside fenced animal pens", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const pen = s.tiles.find((t) => t.enclosureId !== null && isOpenLand(t))!;
  assert.ok(pen, "found open land inside the starter pen");
  const r = act(s, { type: "place_machinery", x: pen.x, z: pen.z, machineryId: "tractor" });
  assert.equal(r.ok, false);
  assert.equal(r.message, "Tractors stay outside fenced animal pens.");
  assert.equal(s.coins, 2000, "no coins spent");
  assert.ok(act(s, { type: "buy_machinery", machineryId: "tractor" }).ok);
  assert.equal(act(s, { type: "place_machinery", x: pen.x, z: pen.z, machineryId: "tractor" }).ok, false);
  assert.equal(s.inventory.machinery.tractor, 1, "owned tractor stays in storage");
  assert.equal(pen.structure, null);
  const field = s.tiles.find((t) => t.parcelId === "homestead" && isOpenLand(t) && t.enclosureId === null)!;
  assert.ok(act(s, { type: "place_machinery", x: field.x, z: field.z, machineryId: "tractor" }).ok, "open field is fine");
  // Other machines may still go inside pens.
  assert.ok(act(s, { type: "place_machinery", x: pen.x, z: pen.z, machineryId: "lantern" }).ok);
});

/* ---------------------------------------------------------------- */
const companionsMod: typeof import("../companions") = await import("../companions");
const eventsMod: typeof import("../events") = await import("../events");
const animalsMod: typeof import("../animals") = await import("../animals");
const { COMPANION_CATALOG, CROP_CATALOG: CROPS } = catalog;

function companion(s: FarmState, name: string) {
  const c = (s.companions ?? []).find((x) => x.name === name);
  assert.ok(c, `${name} is on the farm`);
  return c;
}
/** Keep it a sunny afternoon so companions stay on their daytime jobs. */
function sunnyDay(s: FarmState, tod = 0.5): void {
  s.clock.timeOfDay = tod;
  s.clock.weather = "sunny";
  s.clock.rainIntensity = 0;
  s.clock.weatherChangedAt = T0;
  s.clock.weatherDurationMs = 10 * 3600_000;
}
function clearPests(s: FarmState): void {
  for (const t of s.tiles) t.pest = null;
}

console.log("\nFree-roaming farm dogs & cats");
test("starter farm: Scout the dog by the porch & Miso the cat by the Warehouse; old saves get them too", () => {
  const s = createInitialFarmState(T0);
  assert.equal(s.companions?.length, 2);
  const scout = companion(s, "Scout");
  const miso = companion(s, "Miso");
  assert.deepEqual([scout.species, scout.x, scout.z], ["dog", 16.5, 11.8]);
  assert.deepEqual([miso.species, miso.x, miso.z], ["cat", 15.6, 12.6]);
  assert.equal(s.activeEvent, null);
  assert.ok((s.nextEventAt ?? 0) >= T0 + eventsMod.EVENT_MIN_GAP_MS);

  const old = JSON.parse(JSON.stringify(s)) as FarmState;
  delete old.companions;
  delete old.activeEvent;
  delete old.nextEventAt;
  ensureFarmStateUpgraded(old);
  assert.deepEqual(old.companions!.map((c) => c.name), ["Scout", "Miso"]);
  assert.equal(old.activeEvent, null);
  assert.equal(typeof old.nextEventAt, "number");
  // Idempotent: never duplicates companions.
  ensureFarmStateUpgraded(old);
  assert.equal(old.companions!.length, 2);
  const round = JSON.parse(JSON.stringify(s)) as FarmState;
  assert.deepEqual(round.companions, s.companions, "companions round-trip through JSON");
});

test("companions roam freely, hop fences & gates, and never trigger escape alerts", () => {
  const s = createInitialFarmState(T0);
  sunnyDay(s);
  clearPests(s);
  const scout = companion(s, "Scout");
  // Drop Scout inside the closed pen and send him out west past the fence.
  scout.x = 21.5;
  scout.z = 17.5;
  scout.state = "roaming";
  scout.targetX = 15.5;
  scout.targetZ = 17.5;
  scout.stateTimer = 60;
  let now = T0;
  const start = s.companions!.map((c) => [c.x, c.z]);
  let maxMove = 0;
  for (let i = 0; i < 1200; i++) {
    now += 100;
    sunnyDay(s);
    tickSimulation(s, 0.1, now);
    for (const c of s.companions!) {
      assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z), `${c.name} position finite`);
      const t = getTile(s, Math.floor(c.x), Math.floor(c.z))!;
      assert.ok(t && t.ground !== "water", `${c.name} stays on dry land`);
      assert.ok(companionsMod.canCompanionOccupy(s, t.x, t.z), `${c.name} never inside a building`);
      assert.ok(c.happiness >= 0 && c.happiness <= 100);
    }
    s.companions!.forEach((c, j) => (maxMove = Math.max(maxMove, Math.hypot(c.x - start[j][0], c.z - start[j][1]))));
    if (i === 60) assert.ok(scout.x < 19, `Scout hopped the pen fence (x=${scout.x.toFixed(2)})`);
  }
  assert.ok(maxMove > 2, "companions actually roam");
  assert.ok(!s.recentEvents.some((e) => e.id.startsWith("escape-")), "no escape alerts from dogs & cats");
  assert.equal(s.enclosure.escapedAnimalIds.length, 0);
});

test("adopt_companion: 2nd dog & cat join with unique names; max count & coins enforced; petting", () => {
  const s = createInitialFarmState(T0);
  s.coins = 100;
  const poor = act(s, { type: "adopt_companion", species: "dog" });
  assert.equal(poor.ok, false);
  assert.equal(s.companions!.length, 2);
  s.coins = 1000;
  const dog = act(s, { type: "adopt_companion", species: "dog" });
  assert.ok(dog.ok, dog.message);
  assert.equal(dog.sound, "dog");
  assert.equal(dog.coinsDelta, -COMPANION_CATALOG.dog.adoptCost);
  assert.equal(s.coins, 1000 - COMPANION_CATALOG.dog.adoptCost);
  const dogs = s.companions!.filter((c) => c.species === "dog");
  assert.equal(dogs.length, 2);
  assert.notEqual(dogs[1].name, "Scout");
  assert.ok(catalog.COMPANION_NAMES.dog.includes(dogs[1].name));
  assert.ok(Math.hypot(dogs[1].x - 16.5, dogs[1].z - 11.8) < 3, "spawns near the farmhouse porch");
  const full = act(s, { type: "adopt_companion", species: "dog" });
  assert.equal(full.ok, false, "max 2 dogs");
  const coins = s.coins;
  const cat = act(s, { type: "adopt_companion", species: "cat" });
  assert.ok(cat.ok);
  assert.equal(cat.sound, "cat");
  assert.equal(s.coins, coins - COMPANION_CATALOG.cat.adoptCost);
  assert.equal(act(s, { type: "adopt_companion", species: "cat" }).ok, false, "max 2 cats");
  assert.equal(new Set(s.companions!.map((c) => c.id)).size, 4, "unique ids");

  const miso = companion(s, "Miso");
  miso.happiness = 50;
  const pet = act(s, { type: "pet_companion", companionId: miso.id }, T0 + 5000);
  assert.ok(pet.ok);
  assert.equal(pet.sound, "cat");
  assert.ok(pet.message?.includes("Miso"));
  assert.equal(miso.lastPetAt, T0 + 5000);
  assert.equal(miso.happiness, 60);
  assert.equal(act(s, { type: "pet_companion", companionId: "nope" }).ok, false);
});

test("dog dashes over and chases a crow off the crops", () => {
  const s = createInitialFarmState(T0);
  sunnyDay(s);
  clearPests(s);
  const scout = companion(s, "Scout");
  const tile = getTile(s, 13, 13)!;
  tile.pest = { type: "crow", spawnedAt: T0, severity: 0.4 };
  const before = s.stats.pestsCleared;
  tickSimulation(s, 0.1, T0 + 100);
  assert.equal(scout.state, "chasing_pest");
  assert.equal(scout.statusText, `Chasing crow off ${CROPS[tile.crop!.id].name}`);
  let now = T0 + 100;
  for (let i = 0; i < 200 && tile.pest; i++) {
    now += 100;
    sunnyDay(s);
    tickSimulation(s, 0.1, now);
  }
  assert.equal(tile.pest, null, "crow shooed away");
  assert.ok(s.stats.pestsCleared > before);
  assert.notEqual(companion(s, "Miso").state, "chasing_pest", "cats leave crows to the dog");
});

test("dog shepherds an escaped cow back home into her pen", () => {
  const s = createInitialFarmState(T0);
  sunnyDay(s);
  clearPests(s);
  const clover = s.animals.find((a) => a.name === "Clover")!;
  const spot = s.tiles.find((t) => t.parcelId === "homestead" && t.x <= 13 && t.z >= 19 && isOpenLand(t) && t.enclosureId === null)!;
  assert.ok(act(s, { type: "move_animal", animalId: clover.id, x: spot.x, z: spot.z }).ok);
  clover.escaped = true;
  s.enclosure.escapedAnimalIds = [clover.id];
  const scout = companion(s, "Scout");
  tickSimulation(s, 0.1, T0 + 100);
  assert.equal(scout.state, "herding");
  assert.equal(scout.statusText, "Shepherding Clover home");
  let now = T0 + 100;
  let wasHerded = false;
  for (let i = 0; i < 1200 && clover.escaped; i++) {
    now += 100;
    sunnyDay(s);
    tickSimulation(s, 0.1, now);
    wasHerded ||= animalsMod.isAnimalHerded(clover, now);
  }
  assert.ok(wasHerded, "Scout nudged Clover along");
  assert.equal(clover.escaped, false, "Clover is no longer escaped");
  assert.ok(clover.enclosed && insidePen(clover), `Clover back inside the pen (${clover.x.toFixed(1)}, ${clover.z.toFixed(1)})`);
  assert.ok(s.recentEvents.some((e) => e.text.includes("Scout herded Clover")));
  assertSane(s);
});

test("cat hunts aphids & slugs in the garden", () => {
  const s = createInitialFarmState(T0);
  sunnyDay(s);
  clearPests(s);
  const miso = companion(s, "Miso");
  const a = getTile(s, 12, 14)!;
  const b = getTile(s, 14, 15)!;
  a.pest = { type: "aphids", spawnedAt: T0, severity: 0.3 };
  b.pest = { type: "slugs", spawnedAt: T0, severity: 0.3 };
  const before = s.stats.pestsCleared;
  tickSimulation(s, 0.1, T0 + 100);
  assert.equal(miso.state, "chasing_pest");
  assert.ok(/^Hunting (aphids|slugs) in garden$/.test(miso.statusText), miso.statusText);
  let now = T0 + 100;
  for (let i = 0; i < 400 && (a.pest || b.pest); i++) {
    now += 100;
    sunnyDay(s);
    tickSimulation(s, 0.1, now);
  }
  assert.equal(a.pest, null);
  assert.equal(b.pest, null);
  assert.ok(s.stats.pestsCleared >= before + 2);
});

test("cat sits on the pond bank watching fish; calm cats soothe nearby animals", () => {
  const s = createInitialFarmState(T0);
  clearPests(s);
  const miso = companion(s, "Miso");
  let now = T0;
  let watched = false;
  for (let i = 0; i < 4000 && !watched; i++) {
    now += 250;
    sunnyDay(s);
    tickSimulation(s, 0.25, now);
    if (miso.state === "watching_pond" && Math.hypot(miso.targetX - miso.x, miso.targetZ - miso.z) < 0.1) watched = true;
  }
  assert.ok(watched, "Miso settled down to watch the pond");
  assert.equal(miso.statusText, "Watching pond fish swim");
  const besideFish = s.tiles.some((t) => t.fish && Math.hypot(t.x + 0.5 - miso.x, t.z + 0.5 - miso.z) < 1.3);
  assert.ok(besideFish, "sitting right beside swimming fish");

  // Calming aura (direct tick so only the cat acts).
  const s2 = createInitialFarmState(T0);
  sunnyDay(s2);
  clearPests(s2);
  const cat = companion(s2, "Miso");
  const near = s2.animals[0];
  const far = s2.animals[1];
  cat.x = cat.targetX = near.x + 1;
  cat.z = cat.targetZ = near.z;
  cat.state = "napping";
  cat.stateTimer = 100;
  far.x = cat.x + companionsMod.CAT_CALM_RADIUS + 1; // out of purring range
  far.z = cat.z;
  near.happiness = 40;
  far.happiness = 40;
  companionsMod.tickCompanions(s2, 10, T0 + 10_000);
  assert.ok(Math.abs(near.happiness - (40 + 10 * companionsMod.CAT_CALM_HAPPINESS_PER_SECOND)) < 1e-9, `calmed ${near.happiness}`);
  assert.equal(far.happiness, 40, "animals out of range are unaffected");
});

console.log("\nEmergent cross-entity interactions");
test("splashing duck aerates every fish in the pond beside it", () => {
  const s = createInitialFarmState(T0);
  const duck = s.animals.find((a) => a.species === "duck")!;
  for (const t of s.tiles) if (t.fish) t.fish.fedBoost = 0;
  duck.x = duck.targetX = 20.5;
  duck.z = duck.targetZ = 23.5;
  duck.enclosed = false;
  duck.enclosureId = null;
  duck.escaped = true;
  duck.state = "splashing";
  duck.stateTimer = 30;
  duck.happiness = 60;
  animalsMod.tickAnimals(s, 2, T0 + 2000);
  const carp = getTile(s, 22, 23)!.fish!;
  const trout = getTile(s, 21, 23)!.fish!;
  assert.ok(Math.abs(trout.fedBoost - 0.16) < 1e-9, `beside fish aerated ${trout.fedBoost}`);
  assert.ok(Math.abs(carp.fedBoost - 0.16) < 1e-9, `connected pond fish aerated ${carp.fedBoost}`);
  assert.ok(animalsMod.aeratePondNear(s, duck, 0));
  // A duck far from water aerates nothing.
  duck.x = 13.5;
  duck.z = 19.5;
  assert.equal(animalsMod.aeratePondNear(s, duck, 1), false);
});

test("chickens peck up nearby aphids & slugs", () => {
  const s = createInitialFarmState(T0);
  clearPests(s);
  const hen = s.animals.find((a) => a.species === "chicken")!;
  hen.x = hen.targetX = 13.5;
  hen.z = hen.targetZ = 17.5;
  hen.enclosed = false;
  hen.enclosureId = null;
  hen.escaped = true;
  hen.state = "grazing";
  hen.stateTimer = 30;
  hen.hunger = 50;
  getTile(s, 12, 15)!.pest = { type: "aphids", spawnedAt: T0, severity: 0.3 };
  getTile(s, 14, 16)!.pest = { type: "slugs", spawnedAt: T0, severity: 0.3 };
  const crow = getTile(s, 11, 13)!;
  crow.pest = { type: "crow", spawnedAt: T0, severity: 0.3 };
  const before = s.stats.pestsCleared;
  animalsMod.tickAnimals(s, 0.1, T0 + 100);
  assert.equal(getTile(s, 12, 15)!.pest, null);
  assert.equal(getTile(s, 14, 16)!.pest, null);
  assert.equal(crow.pest?.type, "crow", "out of reach (and not a bug)");
  assert.equal(s.stats.pestsCleared, before + 2);
  assert.ok(hen.hunger > 57.9, `pest snacks fill her up (${hen.hunger})`);
});

test("happy cows & sheep nearby grant ×1.12 Pasture Compost", () => {
  const s = createInitialFarmState(T0);
  const t = getTile(s, 25, 18)!;
  plantDirect(t, "carrot");
  t.moisture = 0.6;
  const happy = cropsMod.computeCropEnvironment(s, t, T0);
  assert.ok(happy.factors.includes("Pasture Compost"), happy.factors.join(", "));
  for (const a of s.animals) if (a.species === "cow" || a.species === "sheep") a.happiness = 40;
  const grumpy = cropsMod.computeCropEnvironment(s, t, T0);
  assert.ok(!grumpy.factors.includes("Pasture Compost"));
  assert.ok(Math.abs(happy.multiplier / grumpy.multiplier - 1.12) < 1e-9);
  // Too far away: garden beds across the farm get no compost.
  for (const a of s.animals) a.happiness = 90;
  const garden = getTile(s, 11, 13)!;
  assert.ok(!cropsMod.computeCropEnvironment(s, garden, T0).factors.includes("Pasture Compost"));
});

console.log("\nCozy dynamic farm world events");
test("rainbow_bloom: +40% crops & pond fish; debug trigger action", () => {
  const s = createInitialFarmState(T0);
  const tile = getTile(s, 12, 14)!;
  const plain = cropsMod.computeCropEnvironment(s, tile, T0 + 1000);
  const r = act(s, { type: "trigger_event_debug", eventType: "rainbow_bloom" }, T0);
  assert.ok(r.ok);
  assert.equal(r.sound, "event");
  assert.equal(s.activeEvent?.type, "rainbow_bloom");
  assert.equal(s.activeEvent?.endsAt, T0 + catalog.FARM_EVENTS_CATALOG.rainbow_bloom.durationMs);
  const rainbow = cropsMod.computeCropEnvironment(s, tile, T0 + 1000);
  assert.ok(rainbow.factors.includes("Sunbreak Rainbow"));
  assert.ok(Math.abs(rainbow.multiplier / plain.multiplier - 1.4) < 1e-9);

  const base = createInitialFarmState(T0);
  const boosted = JSON.parse(JSON.stringify(base)) as FarmState;
  eventsMod.triggerWorldEvent(boosted, "rainbow_bloom", T0);
  for (const st of [base, boosted]) for (const t of st.tiles) if (t.fish) t.fish.fedBoost = 0;
  const g0 = getTile(base, 21, 23)!.fish!.growth;
  fishMod.tickPondFish(base, 10, T0 + 10_000);
  fishMod.tickPondFish(boosted, 10, T0 + 10_000);
  const ratio = (getTile(boosted, 21, 23)!.fish!.growth - g0) / (getTile(base, 21, 23)!.fish!.growth - g0);
  assert.ok(Math.abs(ratio - 1.4) < 1e-6, `fish ratio ${ratio}`);
  assert.equal(act(s, { type: "trigger_event_debug", eventType: "bogus" as never }).ok, false);
});

test("butterfly_swarm grants Butterfly Drift ×1.3", () => {
  const s = createInitialFarmState(T0);
  const tile = getTile(s, 12, 14)!;
  const plain = cropsMod.computeCropEnvironment(s, tile, T0);
  eventsMod.triggerWorldEvent(s, "butterfly_swarm", T0);
  const swarm = cropsMod.computeCropEnvironment(s, tile, T0);
  assert.ok(swarm.factors.includes("Butterfly Drift"));
  assert.ok(Math.abs(swarm.multiplier / plain.multiplier - 1.3) < 1e-9);
});

test("market_festival: +35% on sell_harvest & sell_all_harvest", () => {
  const plain = createInitialFarmState(T0);
  plain.inventory.harvest.turnip = 20;
  plain.inventory.harvest.carrot = 20;
  const fest = JSON.parse(JSON.stringify(plain)) as FarmState;
  eventsMod.triggerWorldEvent(fest, "market_festival", T0);
  const a = act(plain, { type: "sell_harvest", itemId: "turnip", quantity: 20 });
  const b = act(fest, { type: "sell_harvest", itemId: "turnip", quantity: 20 });
  assert.ok(a.ok && b.ok);
  assert.ok(Math.abs(b.coinsDelta! / a.coinsDelta! - 1.35) < 0.06, `${b.coinsDelta} vs ${a.coinsDelta}`);
  const c = act(plain, { type: "sell_all_harvest" });
  const d = act(fest, { type: "sell_all_harvest" });
  assert.ok(Math.abs(d.coinsDelta! / c.coinsDelta! - 1.35) < 0.06, `${d.coinsDelta} vs ${c.coinsDelta}`);
  // Compare identical sales histories. Both farms now also have regional supply and building bonuses.
  fest.inventory.harvest.turnip = 20;
  plain.inventory.harvest.turnip = 20;
  const later = fest.activeEvent!.endsAt + 1;
  const normal = applyPlayerAction(plain, { type: "sell_harvest", itemId: "turnip", quantity: 20 }, later);
  const after = applyPlayerAction(fest, { type: "sell_harvest", itemId: "turnip", quantity: 20 }, later);
  assert.ok(normal.ok && after.ok);
  assert.equal(after.coinsDelta, normal.coinsDelta);
});

test("morning_dew refreshes soil & fish; meadow_visitor gifts seeds & feed", () => {
  const s = createInitialFarmState(T0);
  const dry = getTile(s, 11, 15)!;
  dry.moisture = 0.1;
  const wet = getTile(s, 12, 13)!;
  wet.moisture = 0.95;
  for (const t of s.tiles) if (t.fish) t.fish.fedBoost = 0.1;
  eventsMod.triggerWorldEvent(s, "morning_dew", T0);
  assert.equal(dry.moisture, 0.8);
  assert.equal(wet.moisture, 0.95, "never dries anything out");
  for (const t of s.tiles) if (t.fish) assert.equal(t.fish.fedBoost, 0.7);

  const seeds = Object.values(s.inventory.seeds).reduce((n, v) => n + v, 0);
  const feed = s.inventory.feed;
  eventsMod.triggerWorldEvent(s, "meadow_visitor", T0 + 1000);
  assert.equal(Object.values(s.inventory.seeds).reduce((n, v) => n + v, 0), seeds + 2);
  assert.equal(s.inventory.feed, feed + 3);
  assert.ok(s.recentEvents.some((e) => e.id.startsWith("visitorgift-")), "joyful toast");
});

test("world events: expire & reschedule, rainbows after rain, contextual natural rolls", () => {
  const s = createInitialFarmState(T0);
  eventsMod.triggerWorldEvent(s, "firefly_night", T0);
  const end = s.activeEvent!.endsAt;
  eventsMod.tickWorldEvents(s, "sunny", 0.1, end - 1);
  assert.equal(s.activeEvent?.type, "firefly_night");
  assert.ok(eventsMod.isWorldEventActive(s, "firefly_night", end - 1));
  eventsMod.tickWorldEvents(s, "sunny", 0.1, end);
  assert.equal(s.activeEvent, null);
  assert.ok(s.nextEventAt! >= end + 180_000 && s.nextEventAt! <= end + 320_000, `next ${s.nextEventAt! - end}`);
  eventsMod.tickWorldEvents(s, "sunny", 0.1, end + 1000);
  assert.equal(s.activeEvent, null, "quiet gap before the next event");

  // Rain → sunny paints a rainbow ~65% of the time.
  let rainbows = 0;
  for (let i = 0; i < 60; i++) {
    const r = createInitialFarmState(T0);
    r.clock.weather = "sunny";
    eventsMod.tickWorldEvents(r, i % 2 ? "rain" : "storm", 0.1, T0 + 1000 + i * 7919);
    if (r.activeEvent?.type === "rainbow_bloom") rainbows++;
  }
  assert.ok(rainbows >= 25 && rainbows <= 55, `rainbows ${rainbows}/60`);
  const noRain = createInitialFarmState(T0);
  eventsMod.tickWorldEvents(noRain, "breezy", 0.1, T0 + 1000);
  assert.equal(noRain.activeEvent, null, "no rainbow without rain");

  // Natural rolls fit the hour.
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const n = createInitialFarmState(T0);
    n.clock.timeOfDay = 0.95;
    n.nextEventAt = T0;
    eventsMod.tickWorldEvents(n, "sunny", 0.1, T0 + 1000 + i * 104_729);
    assert.ok(n.activeEvent, "an event rolled once due");
    seen.add(n.activeEvent!.type);
  }
  // Night rolls: cozy night events, plus the occasional thrilling fox scare / pest raid.
  for (const t of seen) assert.ok(["firefly_night", "market_festival", "meadow_visitor", "fox_scare", "pest_raid"].includes(t), `night event ${t}`);
  assert.ok(seen.has("firefly_night"));
  const morning = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const n = createInitialFarmState(T0);
    n.clock.timeOfDay = 0.3;
    n.nextEventAt = T0;
    eventsMod.tickWorldEvents(n, "sunny", 0.1, T0 + 1000 + i * 104_729);
    morning.add(n.activeEvent!.type);
  }
  assert.ok(morning.has("morning_dew"));
  assert.ok(!morning.has("firefly_night"));

  // Long offline catch-up chunks don't spam natural events.
  const off = createInitialFarmState(T0);
  off.nextEventAt = T0;
  eventsMod.tickWorldEvents(off, "sunny", 120, T0 + 1000);
  assert.equal(off.activeEvent, null);
});

test("long offline catch-up with companions & events stays sane", () => {
  const s = createInitialFarmState(T0);
  const summary = simulateOfflineElapsed(s, T0 + 6 * 3600_000);
  assert.ok(summary.elapsedMs > 0);
  for (const c of s.companions!) {
    assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z));
    assert.ok(companionsMod.canCompanionOccupy(s, Math.floor(c.x), Math.floor(c.z)));
  }
  assertSane(s);
});

/* ---------------------------------------------------------------- */
/* Waves A + B + C                                                   */
/* ---------------------------------------------------------------- */
const progressionMod: typeof import("../progression") = await import("../progression");
const weatherMod: typeof import("../weather") = await import("../weather");
const { ARTISAN_RECIPES, HARVEST_ITEMS: ITEMS, QUALITY_MULTIPLIER, SCRAPBOOK_CATALOG } = catalog;

/** Open homestead grass outside any pen, nearest to (cx, cz). */
function openSpot(s: FarmState, cx: number, cz: number, avoid: Tile[] = []): Tile {
  let best: Tile | null = null;
  let bestD = Infinity;
  for (const t of s.tiles) {
    if (t.parcelId !== "homestead" || !isOpenLand(t) || t.enclosureId !== null) continue;
    if (t.ground !== "grass" && t.ground !== "meadow_flower") continue;
    if (s.animals.some((a) => Math.floor(a.x) === t.x && Math.floor(a.z) === t.z)) continue;
    if (avoid.includes(t)) continue;
    const d = Math.max(Math.abs(t.x - cx), Math.abs(t.z - cz));
    if (d < bestD) {
      best = t;
      bestD = d;
    }
  }
  assert.ok(best, "found an open spot");
  return best!;
}

function unlocked(s: FarmState, id: string): boolean {
  return typeof s.scrapbook!.find((e) => e.id === id)?.unlockedAt === "number";
}

console.log("\nFour seasons");
test("farm starts in Spring day 1; days advance dayInSeason and roll into the next season", () => {
  const s = createInitialFarmState(T0);
  assert.equal(s.clock.season, "spring");
  assert.equal(s.clock.dayInSeason, 1);
  s.clock.timeOfDay = 0.9995;
  tickSimulation(s, 1, T0 + 1000);
  assert.equal(s.clock.dayCount, 2);
  assert.equal(s.clock.dayInSeason, 2);
  assert.equal(s.clock.season, "spring");

  s.clock.dayInSeason = 4;
  s.clock.timeOfDay = 0.9995;
  tickSimulation(s, 1, T0 + 2000);
  assert.equal(s.clock.season, "summer");
  assert.equal(s.clock.dayInSeason, 1);
  assert.ok(s.recentEvents.some((e) => e.text === "Summer has arrived across Hearth Meadow!"));

  // Winter wraps back to Spring; Autumn gets its cozy toast.
  const order: string[] = [];
  for (let i = 0; i < 4; i++) {
    s.clock.dayInSeason = 4;
    weatherMod.advanceSeasonDay(s, T0 + 3000 + i);
    order.push(s.clock.season!);
  }
  assert.deepEqual(order, ["autumn", "winter", "spring", "summer"]);
  assert.ok(s.recentEvents.some((e) => e.text === "Autumn has arrived across Hearth Meadow!"));

  // A full in-game season is four 12-minute days.
  const t = createInitialFarmState(T0);
  t.clock.timeOfDay = 0;
  runFor(t, 4 * 720 + 5, T0, 5);
  assert.equal(t.clock.season, "summer");
});

test("set_season_debug & old saves default to Spring", () => {
  const s = createInitialFarmState(T0);
  const r = act(s, { type: "set_season_debug", season: "winter" });
  assert.ok(r.ok, r.message);
  assert.equal(s.clock.season, "winter");
  assert.equal(s.clock.dayInSeason, 1);
  assert.equal(act(s, { type: "set_season_debug", season: "monsoon" as never }).ok, false);
  const old = createInitialFarmState(T0);
  delete old.clock.season;
  delete old.clock.dayInSeason;
  ensureFarmStateUpgraded(old);
  assert.equal(old.clock.season, "spring");
  assert.equal(old.clock.dayInSeason, 1);
});

console.log("\nLiving soil, rotation & seasonal affinity");
test("fresh land starts at 0.75 fertility; old saves default to 0.72", () => {
  const s = createInitialFarmState(T0);
  assert.equal(getTile(s, 13, 16)!.fertility, 0.75, "garden soil");
  assert.equal(getTile(s, 5, 5)!.fertility, 0.75, "meadow grass");
  assert.equal(getTile(s, 22, 23)!.fertility, undefined, "pond water has no soil");
  const old = createInitialFarmState(T0);
  for (const t of old.tiles) delete t.fertility;
  ensureFarmStateUpgraded(old);
  assert.equal(getTile(old, 13, 16)!.fertility, 0.72);
  assert.equal(cropsMod.fertilityOf({ ...getTile(old, 13, 16)!, fertility: undefined }), 0.72);
});

test("Rich Soil ×1.18, Tired Soil ×0.78, Crop Rotation ×1.15", () => {
  const s = createInitialFarmState(T0);
  s.clock.season = "summer";
  s.clock.weather = "breezy";
  const t = getTile(s, 13, 16)!;
  plantDirect(t, "turnip");
  t.moisture = 0.9;
  const env = () => computeCropEnvironment(s, t, T0);
  const base = env();
  assert.ok(!base.factors.some((f) => f === "Rich Soil" || f === "Tired Soil" || f === "Crop Rotation"), base.factors.join());
  t.fertility = 0.85;
  assert.ok(env().factors.includes("Rich Soil"));
  assert.ok(Math.abs(env().multiplier / base.multiplier - 1.18) < 1e-9);
  t.fertility = 0.2;
  assert.ok(env().factors.includes("Tired Soil"));
  assert.ok(Math.abs(env().multiplier / base.multiplier - 0.78) < 1e-9);
  t.fertility = 0.75;
  t.lastCropId = "carrot";
  assert.ok(env().factors.includes("Crop Rotation"));
  assert.ok(Math.abs(env().multiplier / base.multiplier - 1.15) < 1e-9);
  t.lastCropId = "turnip";
  assert.ok(!env().factors.includes("Crop Rotation"), "same crop twice: no rotation bonus");
});

test("Seasonal Affinity ×1.2; Winter Frost ×0.65 unless a lantern is within 3 tiles", () => {
  const s = createInitialFarmState(T0);
  s.clock.weather = "breezy";
  const far = getTile(s, 11, 13)!; // turnip, 5 tiles from the (16,15) lantern
  const near = getTile(s, 14, 14)!; // carrot beside the lantern
  far.crop!.growth = 0.5;
  far.moisture = 0.9;
  near.moisture = 0.9;
  s.clock.season = "spring";
  const spring = computeCropEnvironment(s, far, T0);
  assert.ok(spring.factors.includes("Spring Affinity"), spring.factors.join());
  s.clock.season = "summer";
  const summer = computeCropEnvironment(s, far, T0);
  assert.ok(!summer.factors.some((f) => f.endsWith("Affinity")));
  assert.ok(Math.abs(spring.multiplier / summer.multiplier - 1.2) < 1e-9);
  s.clock.season = "autumn";
  assert.ok(computeCropEnvironment(s, far, T0).factors.includes("Autumn Affinity"));

  s.clock.season = "winter";
  const frost = computeCropEnvironment(s, far, T0);
  assert.ok(frost.factors.includes("Winter Frost"));
  assert.ok(Math.abs(frost.multiplier / summer.multiplier - 0.65) < 1e-9);
  const warm = computeCropEnvironment(s, near, T0);
  assert.ok(warm.factors.includes("Lantern Warmth") && !warm.factors.includes("Winter Frost"), warm.factors.join());
});

test("harvest drains/rests soil by soilDelta (clamped 0.15..1) and remembers the crop", () => {
  const s = createInitialFarmState(T0);
  const turnip = getTile(s, 11, 13)!;
  assert.ok(act(s, { type: "harvest", x: 11, z: 13 }).ok);
  assert.ok(Math.abs(turnip.fertility! - 0.87) < 1e-9, `turnip rests soil ${turnip.fertility}`);
  assert.equal(turnip.lastCropId, "turnip");

  const bed = getTile(s, 13, 16)!;
  bed.crop = { id: "pumpkin", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  assert.ok(act(s, { type: "harvest", x: 13, z: 16 }).ok);
  assert.ok(Math.abs(bed.fertility! - 0.57) < 1e-9, `hungry pumpkin ${bed.fertility}`);
  assert.equal(bed.lastCropId, "pumpkin");
  bed.fertility = 0.2;
  bed.crop = { id: "pumpkin", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  assert.ok(act(s, { type: "harvest", x: 13, z: 16 }).ok);
  assert.equal(bed.fertility, 0.15, "never below 0.15");
  bed.fertility = 0.98;
  bed.crop = { id: "turnip", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  assert.ok(act(s, { type: "harvest", x: 13, z: 16 }).ok);
  assert.equal(bed.fertility, 1, "never above 1");
});

test("rain, pasture compost & pond water slowly restore tired soil", () => {
  const s = createInitialFarmState(T0);
  s.clock.weather = "sunny";
  s.clock.rainIntensity = 0;
  s.clock.timeOfDay = 0.5;
  for (const a of s.animals) a.happiness = 95;
  const compost = getTile(s, 18, 17)!; // within 4 tiles of the happy pen
  const control = getTile(s, 12, 11)!; // far from pen & pond
  const pond = getTile(s, 20, 24)!; // pond-side
  for (const t of [compost, control, pond]) {
    t.ground = "soil";
    t.structure = null;
    t.crop = null;
    t.fertility = 0.5;
  }
  cropsMod.tickCropsAndFlora(s, 100, T0 + 100_000);
  assert.ok(compost.fertility! > 0.5, `compost ${compost.fertility}`);
  assert.equal(control.fertility, 0.5, "bare dry soil far from helpers stays put");
  s.clock.rainIntensity = 1;
  cropsMod.tickCropsAndFlora(s, 100, T0 + 200_000);
  assert.ok(control.fertility! > 0.5, `rain restores ${control.fertility}`);
  assert.ok(pond.fertility! > control.fertility!, "pond-side soil recovers faster");
});

console.log("\nQuality tiers, pollinators & Giant Prize Crops");
test("rollCropQuality: rich environments favour Heirloom/Fine, poor ones Common", () => {
  const s = createInitialFarmState(T0);
  const tally = (env: number) => {
    const out = { common: 0, fine: 0, heirloom: 0 };
    for (let i = 0; i < 200; i++) out[cropsMod.rollCropQuality(s, env, (i + 0.5) / 200, false)]++;
    return out;
  };
  const rich = tally(2.3);
  const good = tally(1.6);
  const poor = tally(0.9);
  assert.ok(rich.heirloom >= 100, `rich heirloom ${rich.heirloom}`);
  assert.ok(good.fine > good.heirloom && good.fine >= 100, `good ${JSON.stringify(good)}`);
  assert.ok(poor.common >= 180, `poor ${JSON.stringify(poor)}`);
  // Scrapbook keepsake and seasoned crop hands improve the odds.
  progressionMod.unlockScrapbook(s, "first_heirloom", T0);
  s.farmers[0].xp!.crops = 100;
  const boosted = tally(1.6);
  assert.ok(boosted.heirloom > good.heirloom && boosted.common < good.common, JSON.stringify(boosted));
});

test("ripening in the live tick sets quality and pollination near blooms", () => {
  const s = createInitialFarmState(T0);
  s.clock.weather = "breezy";
  const t = getTile(s, 14, 16)!; // next to the sunflowers at (13,15)/(14,15)
  t.crop = { id: "turnip", plantedAt: T0 - 1000, growth: 0.9999, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  t.moisture = 0.9;
  getTile(s, 14, 15)!.crop!.growth = 0.8;
  tickSimulation(s, 1, T0 + 1000);
  assert.equal(t.crop!.growth, 1);
  assert.ok(["common", "fine", "heirloom"].includes(t.crop!.quality!), `quality ${t.crop!.quality}`);
  assert.equal(t.crop!.pollinated, true);
});

test("Giant pumpkins/cabbages: ~28% in very rich soil, never for others or poor soil", () => {
  const s = createInitialFarmState(T0);
  const t = getTile(s, 13, 16)!;
  t.ground = "soil";
  let giants = 0;
  let turnipGiants = 0;
  let poorGiants = 0;
  for (let i = 0; i < 200; i++) {
    const plantedAt = T0 + i * 7919_000;
    const mk = (id: "pumpkin" | "turnip" | "cabbage"): import("../../lib/types").CropInstance => ({
      id,
      plantedAt,
      growth: 1,
      regrowHarvests: 0,
      variantSeed: 0.5,
      nibbled: false,
    });
    const pumpkin = mk(i % 2 ? "pumpkin" : "cabbage");
    cropsMod.finalizeRipeCrop(s, t, pumpkin, 2.2, T0);
    if (pumpkin.isGiant) {
      giants++;
      assert.equal(pumpkin.quality, "heirloom");
    }
    const turnip = mk("turnip");
    cropsMod.finalizeRipeCrop(s, t, turnip, 3, T0);
    if (turnip.isGiant) turnipGiants++;
    const poor = mk("pumpkin");
    cropsMod.finalizeRipeCrop(s, t, poor, 1.5, T0);
    if (poor.isGiant) poorGiants++;
  }
  assert.ok(giants >= 35 && giants <= 80, `giants ${giants}/200`);
  assert.equal(turnipGiants, 0);
  assert.equal(poorGiants, 0);
  assert.ok(s.recentEvents.some((e) => e.text === "A Giant Hearth Pumpkin grew in your field!" || e.text === "A Giant Meadow Cabbage grew in your field!"));
  // The Two-Farmer Prize Ribbon keepsake boosts giant luck.
  let lucky = 0;
  progressionMod.unlockScrapbook(s, "giant_prize", T0);
  for (let i = 0; i < 200; i++) {
    const c: import("../../lib/types").CropInstance = {
      id: "pumpkin",
      plantedAt: T0 + i * 7919_000,
      growth: 1,
      regrowHarvests: 0,
      variantSeed: 0.5,
      nibbled: false,
    };
    cropsMod.finalizeRipeCrop(s, t, c, 2.2, T0);
    if (c.isGiant) lucky++;
  }
  assert.ok(lucky > giants, `lucky ${lucky} vs ${giants}`);
});

test("harvesting a Giant: triple yield, Heirloom, stats, keepsake & farmer chatter", () => {
  const s = createInitialFarmState(T0);
  const bed = getTile(s, 13, 16)!;
  bed.crop = { id: "pumpkin", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false, isGiant: true, quality: "heirloom" };
  const r = act(s, { type: "harvest", x: 13, z: 16, farmerId: ROWAN });
  assert.ok(r.ok, r.message);
  assert.match(r.message!, /GIANT Hearth Pumpkin/);
  const c = rowan(s).carrying!;
  assert.equal(c.kind, "harvest");
  if (c.kind !== "harvest") return;
  assert.ok(c.quantity >= 3 && c.quantity <= 6 && c.quantity % 3 === 0, `giant qty ${c.quantity}`);
  assert.equal(c.quality, "heirloom");
  assert.equal(c.isGiant, true);
  assert.equal(s.stats.giantCropsHarvested, 1);
  assert.ok(unlocked(s, "giant_prize"));
  assert.ok(unlocked(s, "first_heirloom"));
  assert.equal(rowan(s).chatter, "What a giant!");
  assert.equal(rowan(s).xp!.crops, 3);
  assert.ok(act(s, { type: "deposit_warehouse", farmerId: ROWAN }).ok);
  assert.equal(s.inventory.harvest.pumpkin, c.quantity);
  assert.equal(s.inventory.quality!.pumpkin!.heirloom, c.quantity);
});

test("Fine/Heirloom harvests tracked in the Warehouse; quality sells first at 2.35× / 1.5×", () => {
  const s = createInitialFarmState(T0);
  getTile(s, 11, 13)!.crop!.quality = "fine";
  assert.ok(act(s, { type: "harvest", x: 11, z: 13 }).ok, "no farmer: straight to the Warehouse");
  const fineQty = s.inventory.harvest.turnip;
  assert.equal(s.inventory.quality!.turnip!.fine, fineQty);
  assert.ok(!unlocked(s, "first_heirloom"), "fine isn't heirloom");

  s.inventory.harvest.turnip = 5;
  s.inventory.quality = { turnip: { fine: 2, heirloom: 1 } };
  const m = s.market.multipliers.turnip;
  const before = s.coins;
  const sold = act(s, { type: "sell_harvest", itemId: "turnip", quantity: 3 });
  assert.ok(sold.ok, sold.message);
  const expected =
    Math.round(ITEMS.turnip.basePrice * m * QUALITY_MULTIPLIER.heirloom) + 2 * Math.round(ITEMS.turnip.basePrice * m * QUALITY_MULTIPLIER.fine);
  assert.equal(sold.coinsDelta, expected);
  assert.equal(s.coins - before, expected);
  assert.equal(s.inventory.harvest.turnip, 2);
  assert.equal(s.inventory.quality!.turnip, undefined, "prized units sold first");
  assert.match(sold.message!, /Heirloom/);

  // Chores use common units first so prized goods stay for market.
  s.inventory.harvest.carrot = 3;
  s.inventory.quality!.carrot = { fine: 0, heirloom: 1 };
  assert.ok(act(s, { type: "craft_feed", cropId: "carrot" }).ok);
  assert.equal(s.inventory.quality!.carrot!.heirloom, 1);
  // External stock edits never leave phantom quality behind.
  s.inventory.harvest.carrot = 0;
  assert.equal(progressionMod.takeFromWarehouse(s, "carrot", 1, "best"), null);
  progressionMod.sanitizeQuality(s, "carrot");
  assert.equal(s.inventory.quality!.carrot, undefined);
});

test("market demand: flooding softens prices (≥0.78×), scarce items drift up", () => {
  const s = createInitialFarmState(T0);
  assert.equal(progressionMod.demandMultiplier(s, "turnip"), 1);
  s.inventory.harvest.turnip = 30;
  const first = act(s, { type: "sell_harvest", itemId: "turnip", quantity: 10 }).coinsDelta!;
  const second = act(s, { type: "sell_harvest", itemId: "turnip", quantity: 10 }).coinsDelta!;
  assert.ok(second < first, `${second} < ${first}`);
  s.inventory.harvest.turnip = 200;
  act(s, { type: "sell_harvest", itemId: "turnip", quantity: 200 });
  assert.equal(progressionMod.demandMultiplier(s, "turnip"), 0.78, "price floor");
  // Demand recovers as time passes.
  s.inventory.harvest.turnip = 5;
  progressionMod.tickMarketDemand(s, 3600);
  assert.ok(progressionMod.demandMultiplier(s, "turnip") > 0.9);
  // Items the farm hasn't sold or stocked become scarce and pricier (≤ 1.08×).
  s.inventory.harvest.koi = 0;
  progressionMod.tickMarketDemand(s, 3600);
  assert.ok(progressionMod.demandMultiplier(s, "koi") > 1.05, `koi ${progressionMod.demandMultiplier(s, "koi")}`);
  assert.ok(progressionMod.demandMultiplier(s, "koi") <= 1.08);
});

console.log("\nArtisan workshops");
test("Preserves Kitchen: pickup → deliver → simmer → ready → collect → Warehouse", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const site = openSpot(s, 13, 18);
  assert.ok(act(s, { type: "place_machinery", x: site.x, z: site.z, machineryId: "preserves_kitchen" }).ok);
  const ws = site.structure!;
  assert.equal(ws.batchState, "idle");
  assert.ok(enclosureMod.isAnimalBarrier(site), "workshops are solid walls for animals");
  s.inventory.harvest.strawberry = 2;
  s.inventory.harvest.milk = 1;
  assert.equal(act(s, { type: "pickup_workshop_input", farmerId: ROWAN, targetType: "preserves_kitchen", itemId: "milk" }).ok, false, "milk isn't jam");
  const pick = act(s, { type: "pickup_workshop_input", farmerId: ROWAN, targetType: "preserves_kitchen", itemId: "strawberry" });
  assert.ok(pick.ok, pick.message);
  assert.deepEqual(rowan(s).carrying, { kind: "workshop_input", itemId: "strawberry", quantity: 1, targetType: "preserves_kitchen" });
  assert.equal(s.inventory.harvest.strawberry, 1);
  const del = act(s, { type: "deliver_workshop_input", x: site.x, z: site.z, farmerId: ROWAN });
  assert.ok(del.ok, del.message);
  assert.equal(rowan(s).carrying, null);
  assert.equal(ws.batchState, "processing");
  assert.equal(ws.batchProgress, 0);
  assert.equal(ws.batchOutput, "jam");
  assert.equal(ws.batchQty, ARTISAN_RECIPES.preserves_kitchen.outputQty);
  assert.equal(ws.batchQuality, "common");
  assert.equal(act(s, { type: "collect_workshop_output", x: site.x, z: site.z, farmerId: ROWAN }).ok, false, "still simmering");

  runFor(s, 20, T0, 1);
  assert.ok(Math.abs(ws.batchProgress! - 20 / 45) < 0.01, `progress ${ws.batchProgress}`);
  runFor(s, 26, T0 + 20_000, 1);
  assert.equal(ws.batchState, "ready");
  assert.equal(ws.batchProgress, 1);

  const col = act(s, { type: "collect_workshop_output", x: site.x, z: site.z, farmerId: ROWAN }, T0 + 47_000);
  assert.ok(col.ok, col.message);
  assert.equal(ws.batchState, "idle");
  assert.equal(ws.batchOutput, undefined);
  assert.deepEqual(rowan(s).carrying, { kind: "harvest", itemId: "jam", quantity: 2 });
  assert.equal(s.stats.artisanCrafted, 2);
  assert.equal(rowan(s).xp!.artisan, 4);
  assert.ok(unlocked(s, "artisan_kettle"));
  assert.ok(act(s, { type: "deposit_warehouse", farmerId: ROWAN }).ok);
  assert.equal(s.inventory.harvest.jam, 2);
  assert.ok(act(s, { type: "sell_harvest", itemId: "jam", quantity: 2 }).ok);
});

test("Creamery & Smokehouse batches; tending +20%; artisan XP raises batch quality; Kettle Seal +8% speed", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const a = openSpot(s, 13, 18);
  const b = openSpot(s, 13, 18, [a]);
  assert.ok(act(s, { type: "place_machinery", x: a.x, z: a.z, machineryId: "creamery" }).ok);
  assert.ok(act(s, { type: "place_machinery", x: b.x, z: b.z, machineryId: "smokehouse" }).ok);
  s.inventory.harvest.milk = 1;
  s.inventory.harvest.carp = 1;
  const f = rowan(s);
  f.xp!.artisan = 80;
  assert.ok(act(s, { type: "pickup_workshop_input", farmerId: ROWAN, targetType: "creamery", itemId: "milk" }).ok);
  assert.equal(act(s, { type: "deliver_workshop_input", x: b.x, z: b.z, farmerId: ROWAN }).ok, false, "smokehouse won't take milk");
  assert.ok(act(s, { type: "deliver_workshop_input", x: a.x, z: a.z, farmerId: ROWAN }).ok);
  assert.equal(a.structure!.batchOutput, "cheese");
  assert.equal(a.structure!.batchQuality, "heirloom", "seasoned artisan");
  f.xp!.artisan = 0;
  f.leaning = "artisan";
  assert.ok(act(s, { type: "pickup_workshop_input", farmerId: ROWAN, targetType: "smokehouse", itemId: "carp" }).ok);
  assert.ok(act(s, { type: "operate_machine", x: b.x, z: b.z, farmerId: ROWAN }).ok, "operate delivers carried input");
  assert.equal(b.structure!.batchState, "processing");
  assert.equal(b.structure!.batchOutput, "smoked_fish");
  assert.equal(b.structure!.batchQuality, "common");

  const tend = act(s, { type: "operate_machine", x: a.x, z: a.z, farmerId: ROWAN });
  assert.ok(tend.ok && Math.abs(a.structure!.batchProgress! - 0.2) < 1e-9, tend.message);
  a.structure!.batchProgress = 0.95;
  act(s, { type: "operate_machine", x: a.x, z: a.z, farmerId: ROWAN });
  assert.equal(a.structure!.batchState, "ready");
  const col = act(s, { type: "operate_machine", x: a.x, z: a.z, farmerId: ROWAN });
  assert.ok(col.ok, col.message);
  assert.deepEqual(rowan(s).carrying, { kind: "harvest", itemId: "cheese", quantity: 2, quality: "heirloom" });
  act(s, { type: "deposit_warehouse", farmerId: ROWAN });
  assert.equal(s.inventory.quality!.cheese!.heirloom, 2);

  // Artisan Kettle Seal (now unlocked) speeds batches by 8%.
  b.structure!.batchProgress = 0;
  progressionMod.tickWorkshops(s, 10, T0);
  assert.ok(Math.abs(b.structure!.batchProgress! - (10 / 48) * 1.08) < 1e-9);
});

test("workshop batches keep cooking while you're away", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const site = openSpot(s, 13, 18);
  act(s, { type: "place_machinery", x: site.x, z: site.z, machineryId: "preserves_kitchen" });
  s.inventory.harvest.tomato = 1;
  act(s, { type: "pickup_workshop_input", farmerId: ROWAN, targetType: "preserves_kitchen", itemId: "tomato" });
  act(s, { type: "deliver_workshop_input", x: site.x, z: site.z, farmerId: ROWAN });
  simulateOfflineElapsed(s, T0 + 10 * 60_000);
  assert.equal(site.structure!.batchState, "ready");
});

console.log("\nTraveling Merchant Cart");
test("traveling merchant cart is retired from live play", () => {
  const s = createInitialFarmState(T0);
  assert.equal(s.merchantCart, null);
  const spawn = act(s, { type: "spawn_merchant_debug" });
  assert.equal(spawn.ok, false);
  assert.equal(s.merchantCart, null);
  assert.equal(act(s, { type: "queue_merchant_trade" }).ok, false);
  progressionMod.tickMerchant(s, T0, T0 + progressionMod.MERCHANT_PERIOD_MS * 3);
  assert.equal(s.merchantCart, null, "tickMerchant never spawns a cart");
});

console.log("\nVillage orders, wishes & scrapbook");
test("three village orders; completing one pays coins & reputation and spawns a replacement", () => {
  const s = createInitialFarmState(T0);
  assert.equal(s.villageOrders!.length, 3);
  assert.equal(new Set(s.villageOrders!.map((o) => o.title)).size, 3, "distinct themes");
  const order = s.villageOrders![0];
  for (const it of order.items) s.inventory.harvest[it.itemId] = 0;
  assert.equal(act(s, { type: "complete_village_order", orderId: order.id }).ok, false, "needs goods");
  for (const it of order.items) s.inventory.harvest[it.itemId] = it.qty + 1;
  const coins = s.coins;
  const r = act(s, { type: "complete_village_order", orderId: order.id });
  assert.ok(r.ok, r.message);
  assert.equal(s.coins - coins, order.rewardCoins);
  assert.equal(s.reputation, order.rewardReputation);
  assert.equal(s.stats.ordersCompleted, 1);
  for (const it of order.items) assert.equal(s.inventory.harvest[it.itemId], 1);
  assert.equal(s.villageOrders!.length, 3);
  assert.ok(!s.villageOrders!.some((o) => o.id === order.id));
  assert.equal(act(s, { type: "complete_village_order", orderId: order.id }).ok, false, "already done");
  // Expired orders are refreshed by the tick.
  const stale = s.villageOrders![1];
  stale.expiresAt = T0 + 500;
  tickSimulation(s, 1, T0 + 1000);
  assert.equal(s.villageOrders!.length, 3);
  assert.ok(!s.villageOrders!.some((o) => o.id === stale.id));
});

test("farm wishes advance from play, pin exclusively, and claim for coins + a fresh wish", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  assert.deepEqual(s.wishes!.map((w) => w.kind), ["harvest_crops", "happy_herd", "build_structure"]);
  const harvestWish = s.wishes!.find((w) => w.kind === "harvest_crops")!;
  act(s, { type: "harvest", x: 11, z: 13 });
  assert.ok(harvestWish.progress >= 1);
  const build = s.wishes!.find((w) => w.kind === "build_structure")!;
  assert.equal(act(s, { type: "claim_wish", wishId: build.id }).ok, false, "not complete yet");
  const a = openSpot(s, 13, 18);
  const b = openSpot(s, 13, 18, [a]);
  act(s, { type: "place_machinery", x: a.x, z: a.z, machineryId: "lantern" });
  act(s, { type: "place_machinery", x: b.x, z: b.z, machineryId: "bench" });
  assert.equal(build.completed, true);

  assert.ok(act(s, { type: "pin_wish", wishId: build.id }).ok);
  assert.ok(act(s, { type: "pin_wish", wishId: harvestWish.id }).ok);
  assert.deepEqual(s.wishes!.filter((w) => w.pinned).map((w) => w.id), [harvestWish.id], "one pinned wish at a time");

  const coins = s.coins;
  const claim = act(s, { type: "claim_wish", wishId: build.id });
  assert.ok(claim.ok, claim.message);
  assert.equal(s.coins - coins, build.rewardCoins);
  assert.equal(s.wishes!.length, 3);
  assert.ok(!s.wishes!.some((w) => w.id === build.id));
  assert.ok(s.wishes!.every((w) => !w.claimed));
  assert.equal(act(s, { type: "claim_wish", wishId: build.id }).ok, false);

  // Happy herd is state-based.
  for (const an of s.animals) an.happiness = 95;
  tickSimulation(s, 0.1, T0 + 100);
  const herd = s.wishes!.find((w) => w.kind === "happy_herd")!;
  assert.equal(herd.completed, true);
});

test("pocket scrapbook mirrors the catalog, keeps unlock dates, and unlocks from milestones", () => {
  const s = createInitialFarmState(T0);
  assert.deepEqual(s.scrapbook!.map((e) => e.id), SCRAPBOOK_CATALOG.map((e) => e.id));
  assert.ok(s.scrapbook!.every((e) => e.unlockedAt === undefined));
  const old = createInitialFarmState(T0);
  old.scrapbook = [{ ...SCRAPBOOK_CATALOG[1], unlockedAt: 1234 }];
  ensureFarmStateUpgraded(old);
  assert.equal(old.scrapbook!.length, SCRAPBOOK_CATALOG.length);
  assert.equal(old.scrapbook!.find((e) => e.id === "giant_prize")!.unlockedAt, 1234);
  assert.equal(progressionMod.unlockScrapbook(old, "giant_prize", T0), false, "only once");

  getTile(s, 22, 23)!.fish!.growth = 1;
  assert.ok(act(s, { type: "harvest_fish", x: 22, z: 23, farmerId: ROWAN }).ok);
  assert.ok(unlocked(s, "golden_koi_scale"));
  assert.ok(rowan(s).xp!.pond >= 2);
  eventsMod.triggerWorldEvent(s, "rainbow_bloom", T0 + 10);
  tickSimulation(s, 0.1, T0 + 100);
  assert.ok(unlocked(s, "rainbow_harvest"));
  assert.ok(s.recentEvents.some((e) => e.text.startsWith("New Scrapbook keepsake")));
});

console.log("\nFarmhand leanings, mood & bench company");
test("set_farmer_leaning updates the leaning; XP grows faster in the leaned chore", () => {
  const s = createInitialFarmState(T0);
  const f = rowan(s);
  assert.equal(f.leaning, "balanced");
  assert.deepEqual(f.xp, { crops: 0, herd: 0, pond: 0, artisan: 0 });
  assert.ok(act(s, { type: "set_farmer_leaning", farmerId: ROWAN, leaning: "crops" }).ok);
  assert.equal(f.leaning, "crops");
  assert.equal(act(s, { type: "set_farmer_leaning", farmerId: ROWAN, leaning: "fishing" as never }).ok, false);
  assert.equal(act(s, { type: "set_farmer_leaning", farmerId: "nobody", leaning: "crops" }).ok, false);
  act(s, { type: "harvest", x: 11, z: 13, farmerId: ROWAN });
  assert.equal(f.xp!.crops, 3.75, "leaning bonus ×1.25");
  assert.ok(progressionMod.farmerWorkSpeedMultiplier(f, "crops") > progressionMod.farmerWorkSpeedMultiplier(f, "herd"));
});

test("rest_at_bench: +18 mood, chatter bubble; company nearby lifts everyone & unlocks Cozy Company", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const spot = openSpot(s, 13, 19);
  assert.ok(act(s, { type: "place_machinery", x: spot.x, z: spot.z, machineryId: "bench" }).ok);
  const f = rowan(s);
  // Send the pets far away first.
  for (const c of s.companions!) {
    c.x = 2.5;
    c.z = 2.5;
  }
  f.x = spot.x + 0.5;
  f.z = spot.z + 0.5;
  f.mood = 50;
  assert.equal(act(s, { type: "rest_at_bench", farmerId: ROWAN, x: 0, z: 0 }).ok, false, "no bench there");
  const solo = act(s, { type: "rest_at_bench", farmerId: ROWAN, x: spot.x, z: spot.z });
  assert.ok(solo.ok, solo.message);
  assert.equal(f.mood, 68);
  assert.ok(f.chatter && f.chatterUntil === T0 + 5000);
  assert.ok(!unlocked(s, "cozy_company"));

  assert.ok(act(s, { type: "hire_farmer" }).ok);
  const clara = s.farmers[1];
  clara.x = spot.x + 2.5;
  clara.z = spot.z + 0.5;
  clara.mood = 40;
  const scout = s.companions![0];
  scout.x = spot.x - 1.5;
  scout.z = spot.z + 0.5;
  scout.happiness = 50;
  const shared = act(s, { type: "rest_at_bench", farmerId: ROWAN, x: spot.x, z: spot.z });
  assert.ok(shared.ok, shared.message);
  assert.match(shared.message!, /Clara/);
  assert.ok(clara.mood! > 40 && clara.chatter);
  assert.ok(scout.happiness > 50);
  assert.ok(unlocked(s, "cozy_company"));
  // Chatter bubbles fade after ~5 seconds.
  tickSimulation(s, 0.1, T0 + 6000);
  assert.equal(f.chatter, undefined);
  // Operating a bench with a farmer is a rest too.
  assert.ok(act(s, { type: "operate_machine", x: spot.x, z: spot.z, farmerId: clara.id }).ok);
});

console.log("\nRoadside Farm Stand villagers");
test("villagers stroll to the Farm Stand, browse, buy at +15%, and stroll home", () => {
  const none = createInitialFarmState(T0);
  runFor(none, 300, T0, 1);
  assert.equal(none.visitors!.length, 0, "no stand, no strolling customers");

  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const site = openSpot(s, 15, 19);
  assert.ok(act(s, { type: "place_machinery", x: site.x, z: site.z, machineryId: "farm_stand" }).ok);
  assert.ok(enclosureMod.isAnimalBarrier(site));
  for (const k of Object.keys(s.inventory.harvest) as Array<keyof typeof s.inventory.harvest>) s.inventory.harvest[k] = 0;
  s.inventory.harvest.carrot = 40;
  const earned0 = s.stats.totalCoinsEarned;
  let maxVisitors = 0;
  let sawBrowsing = false;
  const labels = new Set<string>();
  let now = T0;
  for (let i = 0; i < 400; i++) {
    now += 1000;
    tickSimulation(s, 1, now);
    maxVisitors = Math.max(maxVisitors, s.visitors!.length);
    for (const v of s.visitors!) {
      assert.ok(Number.isFinite(v.x) && Number.isFinite(v.z));
      if (v.state === "browsing") {
        sawBrowsing = true;
        assert.ok(Math.hypot(v.x - v.standX, v.z - v.standZ) < 1e-6, "browsing at the stand");
      }
      if (v.boughtLabel) labels.add(v.boughtLabel);
    }
  }
  assert.ok(maxVisitors >= 1 && maxVisitors <= progressionMod.MAX_STAND_VISITORS);
  assert.ok(sawBrowsing);
  const sold = 40 - s.inventory.harvest.carrot;
  assert.ok(sold >= 3, `villagers bought ${sold} carrots`);
  const earned = s.stats.totalCoinsEarned - earned0;
  const unit = ITEMS.carrot.basePrice * s.market.multipliers.carrot;
  assert.ok(earned >= sold * unit * 1.15 * 0.7, `earned ${earned} for ${sold}`);
  assert.ok([...labels].some((l) => l.includes("Carrot")), [...labels].join(" | "));
});

test("farm-stand guests spawn and despawn off the south map edge", () => {
  const W = typesMod.WORLD_SIZE;
  const laneZ = progressionMod.VILLAGE_ENTRANCE.z;
  assert.ok(laneZ > W, `lane sits off-map (z=${laneZ})`);
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const site = openSpot(s, 15, 19);
  assert.ok(act(s, { type: "place_machinery", x: site.x, z: site.z, machineryId: "farm_stand" }).ok);
  s.inventory.harvest.carrot = 20;
  let sawSpawnOffMap = false;
  let sawDespawnOffMap = false;
  let now = T0;
  for (let i = 0; i < 600; i++) {
    now += 500;
    const beforeIds = new Set((s.visitors ?? []).map((v) => v.id));
    const beforePos = new Map((s.visitors ?? []).map((v) => [v.id, { x: v.x, z: v.z, state: v.state }]));
    tickSimulation(s, 1, now);
    for (const v of s.visitors ?? []) {
      if (!beforeIds.has(v.id) && v.z >= W) sawSpawnOffMap = true;
    }
    for (const [id, prev] of beforePos) {
      if ((s.visitors ?? []).some((v) => v.id === id)) continue;
      assert.ok(prev.z >= W - 0.05, `guest ${id} despawned on-map at z=${prev.z}`);
      sawDespawnOffMap = true;
    }
  }
  assert.ok(sawSpawnOffMap, "a guest spawned south of the map");
  assert.ok(sawDespawnOffMap, "a guest walked off the south edge before despawn");
});

console.log("\nAway Letters");
test("welcome-back summary carries a signed letter, a seasonal suggestion, keepsakes & stand coins", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const site = openSpot(s, 15, 19);
  act(s, { type: "place_machinery", x: site.x, z: site.z, machineryId: "farm_stand" });
  s.inventory.harvest.carrot = 30;
  s.farmers[0].mood = 90;
  const sum = simulateOfflineElapsed(s, T0 + 2 * 3600_000);
  assert.equal(sum.letterAuthor, "Rowan");
  assert.ok(sum.letterNote && sum.letterNote.length > 40, sum.letterNote);
  assert.match(sum.letterNote!, /hours you were away/);
  assert.ok(sum.letterSuggestion?.label);
  const season = s.clock.season!;
  if (sum.letterSuggestion!.cropId) assert.ok(CROPS[sum.letterSuggestion!.cropId].bestSeasons.includes(season));
  else assert.ok(sum.letterSuggestion!.fishSpecies);
  assert.ok(Array.isArray(sum.scrapbookUnlocked));
  assert.ok((sum.standCoinsEarned ?? 0) > 0, `stand coins ${sum.standCoinsEarned}`);
  assert.match(sum.letterNote!, /Farm Stand/);
  assertSane(s);

  const winter = createInitialFarmState(T0);
  winter.clock.season = "winter";
  winter.clock.dayInSeason = 1;
  const w = simulateOfflineElapsed(winter, T0 + 60_000);
  assert.ok(w.letterSuggestion!.fishSpecies, "winter suggests pond fish");
  assert.equal(w.standCoinsEarned, 0);
});

test("long offline catch-up with every A+B+C system stays sane", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const a = openSpot(s, 13, 18);
  const b = openSpot(s, 13, 18, [a]);
  act(s, { type: "place_machinery", x: a.x, z: a.z, machineryId: "creamery" });
  act(s, { type: "place_machinery", x: b.x, z: b.z, machineryId: "farm_stand" });
  s.inventory.harvest.milk = 3;
  act(s, { type: "pickup_workshop_input", farmerId: ROWAN, targetType: "creamery", itemId: "milk" });
  act(s, { type: "deliver_workshop_input", x: a.x, z: a.z, farmerId: ROWAN });
  const sum = simulateOfflineElapsed(s, T0 + 30 * 3600_000);
  assert.ok(sum.elapsedMs > 0);
  assert.equal(a.structure!.batchState, "ready");
  assert.equal(s.villageOrders!.length, 3);
  assert.equal(s.wishes!.length, 3);
  assert.ok(["spring", "summer", "autumn", "winter"].includes(s.clock.season!));
  assert.ok(s.clock.dayInSeason! >= 1 && s.clock.dayInSeason! <= 4);
  for (const t of s.tiles) if (t.fertility !== undefined) assert.ok(t.fertility >= 0 && t.fertility <= 1);
  for (const f of s.farmers) assert.ok(f.mood! >= 0 && f.mood! <= 100);
  for (const [id, q] of Object.entries(s.inventory.quality ?? {})) {
    assert.ok(q!.fine + q!.heirloom <= s.inventory.harvest[id as keyof typeof s.inventory.harvest]);
  }
  assertSane(s);
});

/* ---------------------------------------------------------------- */
console.log("\nMulti-tile building footprints");
const { resolveStructureAnchor } = typesMod;

/** Tiles holding a `type` structure (anchor + parts). */
function cellsOf(state: FarmState, type: string): string[] {
  return state.tiles.filter((t) => t.structure?.type === type).map((t) => `${t.x},${t.z}`).sort();
}

test("starter barn (2×2), Warehouse (2×2) & Animal House (2×1) footprints resolve to their anchors", () => {
  const s = createInitialFarmState(T0);
  const expectFootprint = (type: string, ax: number, az: number, w: number, h: number) => {
    const anchor = getTile(s, ax, az)!;
    assert.equal(anchor.structure!.type, type);
    assert.equal(anchor.structure!.isPart, undefined, `${type} anchor is not a part`);
    assert.deepEqual([anchor.structure!.footprintW, anchor.structure!.footprintH], [w, h]);
    const cells: string[] = [];
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        cells.push(`${ax + dx},${az + dz}`);
        if (dx === 0 && dz === 0) continue;
        const part = getTile(s, ax + dx, az + dz)!;
        assert.equal(part.structure!.type, type);
        assert.equal(part.structure!.isPart, true);
        assert.deepEqual([part.structure!.anchorX, part.structure!.anchorZ], [ax, az]);
        assert.deepEqual([part.structure!.footprintW, part.structure!.footprintH], [w, h]);
        assert.equal(resolveStructureAnchor(s, ax + dx, az + dz), anchor, `${type} part resolves to anchor`);
      }
    }
    assert.deepEqual(cellsOf(s, type), cells.sort(), `${type} covers exactly its footprint`);
  };
  expectFootprint("barn", 17, 10, 2, 2);
  expectFootprint("warehouse", 14, 10, 2, 2);
  expectFootprint("coop", 22, 16, 2, 1);
  assert.equal(getTile(s, 23, 16)!.structure!.assignedSpecies, undefined, "parts carry no house state");
  // The footpath meets the barn's south door; a 1-tile breezeway separates Warehouse and Barn.
  assert.equal(getTile(s, 17, 12)!.ground, "path");
  assert.equal(getTile(s, 16, 10)!.structure, null);
  assert.equal(getTile(s, 16, 11)!.structure, null);
  assert.equal(s.enclosure.openGaps.length, 0, "the breezeway is not a fence gap");
  assert.ok(engine.STARTER_WAREHOUSE.x === 14 && engine.STARTER_WAREHOUSE.z === 10);
  // Garden & apple tree untouched.
  assert.equal(getTile(s, 11, 11)!.crop!.id, "apple_tree");
  for (let x = 11; x <= 14; x++) assert.equal(getTile(s, x, 13)!.structure, null);
});

test("place_machinery stamps every footprint cell; any blocked cell rejects the whole building", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const free = (t: Tile) => t.parcelId === "homestead" && t.enclosureId === null;
  const mill = siteFor(s, "windmill", free);
  const r = act(s, { type: "place_machinery", x: mill.x, z: mill.z, machineryId: "windmill" });
  assert.ok(r.ok, r.message);
  assert.deepEqual(cellsOf(s, "windmill"), [`${mill.x},${mill.z}`, `${mill.x + 1},${mill.z}`, `${mill.x},${mill.z + 1}`, `${mill.x + 1},${mill.z + 1}`].sort());
  assert.equal(getTile(s, mill.x + 1, mill.z + 1)!.structure!.isPart, true);

  const smoke = siteFor(s, "smokehouse", free);
  assert.ok(act(s, { type: "place_machinery", x: smoke.x, z: smoke.z, machineryId: "smokehouse" }).ok);
  assert.deepEqual(cellsOf(s, "smokehouse"), [`${smoke.x},${smoke.z}`, `${smoke.x + 1},${smoke.z}`].sort());
  assert.equal(getTile(s, smoke.x, smoke.z)!.structure!.batchState, "idle", "anchor holds the workshop state");
  assert.equal(getTile(s, smoke.x + 1, smoke.z)!.structure!.batchState, undefined);

  const coins = s.coins;
  const reject = (x: number, z: number, why: string, pattern: RegExp) => {
    const before = JSON.stringify(s.tiles.map((t) => t.structure));
    const res = act(s, { type: "place_machinery", x, z, machineryId: "windmill" });
    assert.equal(res.ok, false, why);
    assert.match(res.message ?? "", pattern, `${why}: ${res.message}`);
    assert.equal(engine.canPlaceStructureAt(s, x, z, "windmill"), false, why);
    assert.equal(JSON.stringify(s.tiles.map((t) => t.structure)), before, `${why}: nothing stamped`);
    assert.equal(s.coins, coins, `${why}: nothing spent`);
  };
  reject(20, 21, "one cell is pond water", /pond/);
  reject(16, 9, "one cell is the barn", /clear 2×2 site/);
  reject(13, 12, "one cell has a crop", /crop/);
  reject(26, 12, "one cell is on a locked parcel", /isn't unlocked/);
  reject(mill.x + 1, mill.z + 1, "overlapping another windmill", /clear 2×2 site/);
  assert.equal(engine.canPlaceStructureAt(s, 35, 12, "windmill"), false, "off the map edge");
});

test("add_plans: building plans need a clear footprint and may not overlap queued buildings", () => {
  const s = createInitialFarmState(T0);
  const free = (t: Tile) => t.parcelId === "homestead" && t.enclosureId === null;
  const a = siteFor(s, "windmill", free);
  const r = act(s, {
    type: "add_plans",
    plans: [
      { kind: "place_machinery", x: a.x, z: a.z, machineryId: "windmill" },
      { kind: "place_machinery", x: a.x + 1, z: a.z + 1, machineryId: "creamery" }, // overlaps the queued windmill
      { kind: "place_machinery", x: a.x - 1, z: a.z, machineryId: "smokehouse" }, // overlaps at (a.x, a.z)
      { kind: "place_machinery", x: 16, z: 9, machineryId: "windmill" }, // barn in the way
      { kind: "place_machinery", x: 20, z: 21, machineryId: "windmill" }, // pond in the way
    ],
  });
  assert.ok(r.ok, r.message);
  assert.deepEqual(s.plans.map((p) => `${p.machineryId}@${p.x},${p.z}`), [`windmill@${a.x},${a.z}`]);
  // Re-planning the same anchor simply replaces that plan.
  assert.ok(act(s, { type: "add_plans", plans: [{ kind: "place_machinery", x: a.x, z: a.z, machineryId: "creamery" }] }).ok);
  assert.deepEqual(s.plans.map((p) => `${p.machineryId}@${p.x},${p.z}`), [`creamery@${a.x},${a.z}`]);
  // Demolish plans on a secondary tile target the building's anchor.
  assert.ok(act(s, { type: "add_plans", plans: [{ kind: "demolish", x: 15, z: 11 }] }).ok);
  assert.ok(s.plans.some((p) => p.kind === "demolish" && p.x === 14 && p.z === 10));
  assert.equal(act(s, { type: "add_plans", plans: [{ kind: "demolish", x: 18, z: 11 }] }).ok, false, "barn part is protected");
});

test("clicking a secondary tile operates / assigns the anchor", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const mill = siteFor(s, "windmill", (t) => t.parcelId === "homestead" && t.enclosureId === null);
  act(s, { type: "place_machinery", x: mill.x, z: mill.z, machineryId: "windmill" });
  const op = act(s, { type: "operate_machine", x: mill.x + 1, z: mill.z + 1 }, T0 + 500);
  assert.ok(op.ok, op.message);
  const anchor = getTile(s, mill.x, mill.z)!.structure!;
  assert.equal(anchor.activeUntil, T0 + 500 + 120_000, "anchor windmill was tuned");
  assert.equal(getTile(s, mill.x + 1, mill.z + 1)!.structure!.activeUntil, undefined, "part stays stateless");
  assert.ok(act(s, { type: "auto_interact", x: mill.x + 1, z: mill.z }, T0 + 900).ok, "auto_interact on a part works too");

  // Warehouse deposit via any tile of the 2×2.
  rowan(s).carrying = { kind: "harvest", itemId: "turnip", quantity: 2 };
  const before = s.inventory.harvest.turnip;
  assert.ok(act(s, { type: "operate_machine", x: 15, z: 11, farmerId: ROWAN }).ok);
  assert.equal(s.inventory.harvest.turnip, before + 2);

  // Species assignment through the coop's east (secondary) tile.
  assert.ok(act(s, { type: "set_coop_species", x: 23, z: 16, species: ["duck"] }).ok);
  assert.deepEqual(getTile(s, 22, 16)!.structure!.assignedSpecies, ["duck"]);
  assert.equal(getTile(s, 23, 16)!.structure!.assignedSpecies, undefined);

  // Artisan workshop: deliver + collect through a part tile.
  const creamery = siteFor(s, "creamery", (t) => t.parcelId === "homestead" && t.enclosureId === null);
  assert.ok(act(s, { type: "place_machinery", x: creamery.x, z: creamery.z, machineryId: "creamery" }).ok);
  s.inventory.harvest.milk = 1;
  assert.ok(act(s, { type: "pickup_workshop_input", farmerId: ROWAN, targetType: "creamery", itemId: "milk" }).ok);
  const del = act(s, { type: "deliver_workshop_input", x: creamery.x + 1, z: creamery.z + 1, farmerId: ROWAN });
  assert.ok(del.ok, del.message);
  const cs = getTile(s, creamery.x, creamery.z)!.structure!;
  assert.equal(cs.batchState, "processing");
  cs.batchProgress = 1;
  cs.batchState = "ready";
  const col = act(s, { type: "collect_workshop_output", x: creamery.x, z: creamery.z + 1, farmerId: ROWAN });
  assert.ok(col.ok, col.message);
  assert.equal(cs.batchState, "idle");
});

test("demolishing any secondary tile clears the whole footprint and refunds once", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const free = (t: Tile) => t.parcelId === "homestead" && t.enclosureId === null;
  const mill = siteFor(s, "windmill", free);
  act(s, { type: "place_machinery", x: mill.x, z: mill.z, machineryId: "windmill" });
  const coins = s.coins;
  const d = act(s, { type: "demolish", x: mill.x + 1, z: mill.z + 1 });
  assert.ok(d.ok, d.message);
  assert.deepEqual(cellsOf(s, "windmill"), []);
  assert.equal(s.inventory.machinery.windmill, 1, "refunded exactly once");
  assert.equal(s.coins, coins);

  const smoke = siteFor(s, "smokehouse", free);
  act(s, { type: "place_machinery", x: smoke.x, z: smoke.z, machineryId: "smokehouse" });
  assert.ok(act(s, { type: "remove_structure", x: smoke.x + 1, z: smoke.z }).ok);
  assert.deepEqual(cellsOf(s, "smokehouse"), []);
  assert.equal(s.inventory.machinery.smokehouse, 1);

  // Barn (any tile) and the last Animal House (any tile) stay put.
  assert.equal(act(s, { type: "demolish", x: 18, z: 11 }).ok, false);
  assert.equal(act(s, { type: "demolish", x: 23, z: 16 }).ok, false);
  assert.deepEqual(cellsOf(s, "barn").length, 4);
  assert.deepEqual(cellsOf(s, "coop"), ["22,16", "23,16"]);

  // A second 2×1 Animal House counts as ONE more house: the starter one becomes demolishable, then the last is protected again.
  const house = siteFor(s, "coop", free);
  assert.ok(act(s, { type: "place_machinery", x: house.x, z: house.z, machineryId: "coop" }).ok);
  assert.ok(act(s, { type: "demolish", x: 23, z: 16 }).ok, "two houses: starter one can go");
  assert.deepEqual(cellsOf(s, "coop"), [`${house.x},${house.z}`, `${house.x + 1},${house.z}`].sort());
  assert.equal(act(s, { type: "demolish", x: house.x + 1, z: house.z }).ok, false, "a 2×1 house counts once — it is the last one");

  // Two Warehouses (8 tiles) count as two; demolishing one via a part tile leaves the other whole.
  const wh = siteFor(s, "warehouse", free);
  assert.ok(act(s, { type: "place_machinery", x: wh.x, z: wh.z, machineryId: "warehouse" }).ok);
  assert.equal(cellsOf(s, "warehouse").length, 8);
  assert.ok(act(s, { type: "demolish", x: 15, z: 10 }).ok);
  assert.equal(cellsOf(s, "warehouse").length, 4);
  assert.equal(s.inventory.machinery.warehouse, 1);
});

test("multi-tile windmills & workshops never double-tick or double-count", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const free = (t: Tile) => t.parcelId === "homestead" && t.enclosureId === null;
  const mill = siteFor(s, "windmill", free);
  act(s, { type: "place_machinery", x: mill.x, z: mill.z, machineryId: "windmill" });
  assert.equal(cellsOf(s, "windmill").length, 4);
  assert.equal(cropsMod.countBuildings(s, "windmill"), 1, "one windmill building");

  // Windmill coin income: identical to a legacy 1×1 windmill under the same seed.
  const legacy = JSON.parse(JSON.stringify(s)) as FarmState;
  for (const t of legacy.tiles) if (t.structure?.type === "windmill" && t.structure.isPart) t.structure = null;
  Object.assign(getTile(legacy, mill.x, mill.z)!.structure!, { footprintW: 1, footprintH: 1 });
  const big = cropsMod.tickCropsAndFlora(s, 600, T0 + 600_000);
  const small = cropsMod.tickCropsAndFlora(legacy, 600, T0 + 600_000);
  assert.ok(big.coinsFromWindmill > 0);
  assert.equal(big.coinsFromWindmill, small.coinsFromWindmill, "2×2 windmill earns like one windmill");

  // Artisan batch advances once per tick.
  const cr = siteFor(s, "creamery", free);
  act(s, { type: "place_machinery", x: cr.x, z: cr.z, machineryId: "creamery" });
  const anchor = getTile(s, cr.x, cr.z)!.structure!;
  anchor.batchState = "processing";
  anchor.batchProgress = 0;
  // Even a part tile carrying stray batch fields (e.g. from a bad import) must not tick.
  Object.assign(getTile(s, cr.x + 1, cr.z)!.structure!, { batchState: "processing", batchProgress: 0 });
  const twin = JSON.parse(JSON.stringify(s)) as FarmState;
  for (const t of twin.tiles) if (t.structure?.type === "creamery" && t.structure.isPart) t.structure = null;
  progressionMod.tickWorkshops(s, 5, T0);
  progressionMod.tickWorkshops(twin, 5, T0);
  const p = anchor.batchProgress!;
  assert.ok(p > 0 && p < 1);
  assert.equal(p, getTile(twin, cr.x, cr.z)!.structure!.batchProgress, "same progress as a single-tile creamery");
  assert.equal(getTile(s, cr.x + 1, cr.z)!.structure!.batchProgress, 0, "part never ticks");

  // The farm stand & Animal House lookups return each building once, by anchor.
  const home = engine.findMatchingCoop(s, "duck", 23.9, 17.2)!;
  assert.deepEqual([home.x, home.z], [22, 16]);
});

test("multi-tile building walls seal a pen along their full length", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  // Fence ring 10..14 × 19..23 with a 2-tile hole on the north wall at (11..12, 19).
  for (let z = 19; z <= 23; z++) {
    for (let x = 10; x <= 14; x++) {
      const edge = x === 10 || x === 14 || z === 19 || z === 23;
      if (!edge || (z === 19 && (x === 11 || x === 12))) continue;
      assert.ok(act(s, { type: "place_fence", x, z }).ok, `fence ${x},${z}`);
    }
  }
  assert.equal(getTile(s, 12, 21)!.enclosureId, null, "open before the smokehouse");
  const r = act(s, { type: "place_machinery", x: 11, z: 19, machineryId: "smokehouse" });
  assert.ok(r.ok, r.message);
  assert.match(r.message ?? "", /Built|placed/);
  assert.ok(getTile(s, 12, 21)!.enclosureId !== null, "2×1 smokehouse seals the 2-tile gap");
  // An animal dropped inside the pen stays enclosed; a part tile is a solid barrier.
  const animal = s.animals[0];
  assert.ok(act(s, { type: "move_animal", animalId: animal.id, x: 12.5, z: 21.5 }).ok);
  assert.ok(animal.enclosed);
  assert.equal(engine.canAnimalOccupy(s, animal, 12, 19), false, "part tile is a wall");
  // Taking it down through the part tile re-opens the pen.
  assert.ok(act(s, { type: "demolish", x: 12, z: 19 }).ok);
  assert.equal(getTile(s, 12, 21)!.enclosureId, null);
});

test("legacy 1×1 saves grow buildings into free footprints and keep tightly packed ones 1×1", () => {
  const base = createInitialFarmState(T0);
  const legacy = JSON.parse(JSON.stringify(base)) as FarmState;
  // Rebuild the pre-footprint layout: every building a single tile, coop at (23,16), path from (17,11).
  for (const t of legacy.tiles) {
    if (t.structure?.isPart) t.structure = null;
    if (t.structure) {
      delete t.structure.footprintW;
      delete t.structure.footprintH;
    }
  }
  const coopState = getTile(legacy, 22, 16)!.structure!;
  getTile(legacy, 22, 16)!.structure = null;
  getTile(legacy, 23, 16)!.structure = coopState; // (24,16) is a pen fence → no room for 2×1
  const wh = getTile(legacy, 14, 10)!.structure!;
  getTile(legacy, 14, 10)!.structure = null;
  getTile(legacy, 15, 11)!.structure = wh;
  getTile(legacy, 17, 11)!.ground = "path";
  // A windmill packed beside a rock stays 1×1; one with room grows to 2×2.
  getTile(legacy, 10, 20)!.structure = { type: "windmill", placedAt: T0, variantSeed: 0.3 };
  getTile(legacy, 11, 20)!.structure = { type: "rock", placedAt: T0, variantSeed: 0.4 };
  getTile(legacy, 10, 23)!.structure = { type: "windmill", placedAt: T0, variantSeed: 0.6 };
  const fenceBefore = JSON.stringify(getTile(legacy, 24, 16)!.structure);

  ensureFarmStateUpgraded(legacy);

  const barn = getTile(legacy, 17, 10)!.structure!;
  assert.deepEqual([barn.footprintW, barn.footprintH], [2, 2], "barn grew into free tiles");
  for (const [x, z] of [[18, 10], [17, 11], [18, 11]]) {
    const p = getTile(legacy, x, z)!.structure!;
    assert.equal(p.type, "barn");
    assert.deepEqual([p.isPart, p.anchorX, p.anchorZ], [true, 17, 10]);
  }
  const house = getTile(legacy, 23, 16)!.structure!;
  assert.deepEqual([house.footprintW, house.footprintH], [1, 1], "boxed-in coop stays 1×1");
  assert.equal(JSON.stringify(getTile(legacy, 24, 16)!.structure), fenceBefore, "the fence is untouched");
  assert.deepEqual([...house.assignedSpecies!].sort(), ALL_SPECIES_SORTED);
  const w = getTile(legacy, 15, 11)!.structure!;
  assert.deepEqual([w.footprintW, w.footprintH], [2, 2], "legacy Warehouse grew to 2×2");
  assert.equal(getTile(legacy, 16, 12)!.structure!.isPart, true);
  assert.equal(legacy.tiles.filter((t) => t.structure?.type === "warehouse" && !t.structure.isPart).length, 1, "no extra Warehouse spawned");
  const packed = getTile(legacy, 10, 20)!.structure!;
  assert.deepEqual([packed.footprintW, packed.footprintH], [1, 1]);
  assert.equal(getTile(legacy, 11, 20)!.structure!.type, "rock", "rock preserved");
  assert.equal(getTile(legacy, 10, 21)!.structure, null, "nothing stamped around a packed building");
  const roomy = getTile(legacy, 10, 23)!.structure!;
  assert.deepEqual([roomy.footprintW, roomy.footprintH], [2, 2]);
  assert.equal(cropsMod.countBuildings(legacy, "windmill"), 2);

  // Idempotent: a second upgrade changes nothing.
  const snap = JSON.stringify(legacy.tiles);
  ensureFarmStateUpgraded(legacy);
  assert.equal(JSON.stringify(legacy.tiles), snap);
  // The legacy coop still works from its single tile.
  assert.ok(act(legacy, { type: "set_coop_species", x: 23, z: 16, species: ["cow"] }).ok);
  assertSane(legacy);
});

/* ------------------------------------------------------------------ */
/* SimFarm (1993) Waves 1 + 2 + 3                                       */
/* ------------------------------------------------------------------ */

const { DITCH_COST, HEDGEROW_COST, TRACTOR_IMPLEMENTS, seasonalPriceMultiplier } = catalog;

/** Reset a tile to bare open ground for a focused scenario. */
function bare(s: FarmState, x: number, z: number, ground: "grass" | "soil" | "path" = "grass", elevation?: number): Tile {
  const t = getTile(s, x, z)!;
  t.ground = ground;
  t.structure = null;
  t.crop = null;
  t.pest = null;
  t.wildflower = 0;
  if (elevation !== undefined) t.elevation = elevation;
  return t;
}

function sunnyNoon(s: FarmState): void {
  s.clock.weather = "sunny";
  s.clock.nextWeather = "sunny";
  s.clock.weatherChangedAt = T0;
  s.clock.weatherDurationMs = 3_600_000;
  s.clock.rainIntensity = 0;
  s.clock.timeOfDay = 0.5;
}

console.log("\nSimFarm Wave 1 — Almanac, price calendar & standing ledger");
test("5-day almanac is deterministic, rolls forward each day and survives legacy upgrades", () => {
  const s = createInitialFarmState(T0);
  const f = s.clock.weatherForecast!;
  assert.equal(f.length, 5);
  assert.deepEqual(f.map((d) => d.dayOffset), [0, 1, 2, 3, 4]);
  assert.deepEqual(f.map((d) => d.season), ["spring", "spring", "spring", "spring", "summer"], "day 5 ahead crosses into summer");
  assert.ok(f.every((d) => typeof d.note === "string" && d.note.length > 0));
  assert.equal(s.clock.windDirection, "E", "spring easterlies");
  assert.equal(!!s.clock.drySpell, !!f[0].drySpell);
  assert.equal(!!s.clock.gustyFrost, !!f[0].gustyFrost);
  assert.deepEqual(engine.buildWeatherForecast(s.seed, 1, "spring", 1), f, "same seed + day → same almanac");

  // Rolling into day 2 shifts the almanac by one day.
  s.clock.timeOfDay = 0.9995;
  tickSimulation(s, 1, T0 + 1000);
  assert.equal(s.clock.dayCount, 2);
  assert.deepEqual({ ...s.clock.weatherForecast![0], dayOffset: 1 }, f[1], "tomorrow's forecast became today's");

  // Gentle hazards are seasonal: dry spells only in summer, gusty frost only autumn/winter.
  const span = (season: "spring" | "summer" | "autumn" | "winter") =>
    Array.from({ length: 60 }, (_, d) => weatherMod.forecastForDay(s.seed, d + 1, season));
  assert.ok(span("summer").some((d) => d.drySpell) && span("summer").every((d) => !d.gustyFrost));
  assert.ok(span("autumn").some((d) => d.gustyFrost) && span("winter").some((d) => d.gustyFrost));
  assert.ok(span("spring").every((d) => !d.drySpell && !d.gustyFrost), "spring is hazard-free");
  assert.ok(span("summer").filter((d) => d.drySpell).every((d) => d.weather === "sunny"));

  const old = createInitialFarmState(T0);
  delete old.clock.weatherForecast;
  delete old.clock.windDirection;
  delete old.clock.drySpell;
  ensureFarmStateUpgraded(old);
  assert.equal(old.clock.weatherForecast!.length, 5);
  assert.equal(old.clock.windDirection, "E");
  // Changing season re-reads the almanac and the prevailing wind.
  assert.ok(act(old, { type: "set_season_debug", season: "autumn" }).ok);
  assert.equal(old.clock.windDirection, "W");
  assert.equal(old.clock.weatherForecast![0].season, "autumn");
});

test("seasonal price calendar: in-season gluts, off-season premiums, Blue-Ribbon bonus on top", () => {
  const s = createInitialFarmState(T0);
  const spring = engine.rollMarket(s.seed, T0, "spring");
  const winter = engine.rollMarket(s.seed, T0, "winter");
  const summer = engine.rollMarket(s.seed, T0, "summer");
  for (const [season, m] of [["spring", spring], ["winter", winter], ["summer", summer]] as const) {
    for (const id of catalog.HARVEST_ITEM_IDS) {
      if (id === m.featuredItem) {
        assert.ok(m.multipliers[id] >= 1.4, "featured item still shines");
        continue;
      }
      const base = seasonalPriceMultiplier(id, season);
      assert.ok(m.multipliers[id] >= base * 0.92 - 0.011 && m.multipliers[id] <= base * 1.08 + 0.011, `${id} ${season} ${m.multipliers[id]} vs ${base}`);
    }
  }
  if (spring.featuredItem !== "turnip" && winter.featuredItem !== "turnip") {
    assert.ok(spring.multipliers.turnip < winter.multipliers.turnip, "turnips are cheap in their spring glut");
  }
  if (spring.featuredItem !== "wheat" && summer.featuredItem !== "wheat") {
    assert.ok(summer.multipliers.wheat < spring.multipliers.wheat, "wheat is cheapest in summer");
  }
  // Season change re-prices today's board along the calendar.
  assert.ok(act(s, { type: "set_season_debug", season: "summer" }).ok);
  const want = engine.rollMarket(s.seed, s.market.refreshesAt - 3_600_000, "summer");
  assert.deepEqual(s.market.multipliers, want.multipliers);

  // A Blue Ribbon permanently lifts that item's price by +8% (capped at +24%).
  const before = progressionMod.unitPrice(s, "pumpkin", "common", 1);
  s.countyFair!.ribbonBonuses = { pumpkin: 0.08 };
  const after = progressionMod.unitPrice(s, "pumpkin", "common", 1);
  assert.ok(after > before, `${after} > ${before}`);
  s.countyFair!.ribbonBonuses = { pumpkin: 5 };
  assert.equal(progressionMod.ribbonBonus(s, "pumpkin"), 0.24);
  assert.ok(Math.abs(engine.effectivePriceMultiplier(s, "pumpkin") - s.market.multipliers.pumpkin * 1.24 * progressionMod.demandMultiplier(s, "pumpkin")) < 1e-9);
});

test("standing ledger: defaults, clamped rules, season income & expenses booked by category", () => {
  const s = createInitialFarmState(T0);
  const l = s.ledger!;
  assert.deepEqual(
    { t: l.sellPriceThreshold, c: l.pantryCushion, a: l.autoSellEnabled, inc: l.seasonIncome, exp: l.seasonExpenses },
    { t: 1.05, c: 2, a: false, inc: { market: 0, stand: 0, orders: 0, fair: 0 }, exp: { seeds: 0, animals: 0, buildings: 0, crew: 0 } }
  );
  s.coins = 5000;
  assert.ok(act(s, { type: "buy_seed", cropId: "turnip", quantity: 2 }).ok);
  assert.equal(l.seasonExpenses.seeds, 16);
  assert.ok(act(s, { type: "buy_animal", species: "chicken" }).ok);
  assert.equal(l.seasonExpenses.animals, catalog.ANIMAL_CATALOG.chicken.buyPrice);
  const hire = act(s, { type: "hire_farmer" });
  assert.ok(hire.ok);
  assert.equal(l.seasonExpenses.crew, -hire.coinsDelta!);
  bare(s, 10, 22);
  assert.ok(act(s, { type: "place_fence", x: 10, z: 22 }).ok);
  bare(s, 10, 24);
  assert.ok(act(s, { type: "dig_ditch", x: 10, z: 24 }).ok);
  assert.equal(l.seasonExpenses.buildings, 4 + DITCH_COST);
  assert.ok(act(s, { type: "harvest", x: 11, z: 13 }).ok);
  const sale = act(s, { type: "sell_all_harvest" });
  assert.ok(sale.ok);
  assert.equal(l.seasonIncome.market, sale.coinsDelta);

  const r = act(s, { type: "set_ledger_rules", sellPriceThreshold: 9, pantryCushion: -4, autoSellEnabled: true });
  assert.ok(r.ok, r.message);
  assert.deepEqual([l.sellPriceThreshold, l.pantryCushion, l.autoSellEnabled], [1.35, 0, true]);
  assert.ok(act(s, { type: "set_ledger_rules", sellPriceThreshold: 0.2 }).ok);
  assert.equal(l.sellPriceThreshold, 0.9);
  assert.equal(l.autoSellEnabled, true, "untouched dials keep their value");

  // Legacy saves gain a ledger.
  const old = createInitialFarmState(T0);
  delete old.ledger;
  ensureFarmStateUpgraded(old);
  assert.equal(old.ledger!.pantryCushion, 2);
});

test("ledger auto-ships surplus above the cushion only when prices clear the threshold", () => {
  const s = createInitialFarmState(T0);
  s.inventory.harvest.turnip = 10;
  s.inventory.harvest.carrot = 10;
  s.market.multipliers.turnip = 1.3;
  s.market.multipliers.carrot = 0.8;
  // Disabled: nothing moves.
  tickSimulation(s, 0.5, T0 + 20_100);
  assert.equal(s.inventory.harvest.turnip, 10);
  assert.ok(act(s, { type: "set_ledger_rules", sellPriceThreshold: 1.05, pantryCushion: 2, autoSellEnabled: true }, T0 + 20_200).ok);
  const coins0 = s.coins;
  tickSimulation(s, 0.5, T0 + 20_700); // same 20 s window → no check yet
  assert.equal(s.inventory.harvest.turnip, 10);
  tickSimulation(s, 0.5, T0 + 40_100);
  assert.equal(s.inventory.harvest.turnip, 2, "surplus turnips shipped, cushion kept");
  assert.equal(s.inventory.harvest.carrot, 10, "cheap carrots held for a better season");
  assert.ok(s.coins > coins0);
  assert.equal(s.ledger!.seasonIncome.market, s.coins - coins0);
  assert.ok(s.recentEvents.some((e) => e.id.startsWith("autosell-") && e.text.includes("8 surplus")));
});

console.log("\nSimFarm Wave 2 — Irrigation ditches & hedgerow windbreaks");
test("pond-fed gravity ditches flow downhill; a Shoreline Pump pushes water uphill", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const g = [bare(s, 20, 24, "grass", 0.06), bare(s, 19, 24, "grass", 0.09), bare(s, 18, 24, "grass", 0.2)];
  for (const t of g) {
    const r = act(s, { type: "dig_ditch", x: t.x, z: t.z });
    assert.ok(r.ok, r.message);
    assert.equal(r.coinsDelta, -DITCH_COST);
  }
  assert.deepEqual(g.map((t) => !!t.ditchWet), [true, true, false], "gravity reaches only gently rising ditches");
  assert.equal(act(s, { type: "dig_ditch", x: 20, z: 24 }).ok, false, "already dug");
  assert.equal(act(s, { type: "dig_ditch", x: 22, z: 23 }).ok, false, "not in the pond");
  // Planted beds take a ditch too: the crop stays and the furrow waters it.
  const planted = getTile(s, 13, 13)!;
  const plantedCrop = planted.crop;
  assert.ok(plantedCrop, "starter bed is planted");
  assert.ok(act(s, { type: "dig_ditch", x: 13, z: 13 }).ok, "ditch beside a growing crop");
  assert.equal(planted.crop, plantedCrop, "crop kept");
  assert.equal(planted.hasDitch, true);
  assert.equal(act(s, { type: "demolish", x: 13, z: 13 }).ok, true, "fill the bed ditch back in");
  assert.equal(planted.crop, plantedCrop, "filling the ditch keeps the crop");
  assert.equal(act(s, { type: "dig_ditch", x: 19, z: 15 }).ok, false, "not through a fence");

  // Uphill run one step back from the shore stays dry until a pump pressurizes it.
  const up = [bare(s, 19, 22, "path", 0.2), bare(s, 18, 22, "grass", 0.3), bare(s, 18, 23, "grass", 0.45)];
  for (const t of up) assert.ok(act(s, { type: "dig_ditch", x: t.x, z: t.z }).ok);
  assert.deepEqual(up.map((t) => !!t.ditchWet), [false, false, false]);
  bare(s, 20, 22, "path");
  assert.ok(act(s, { type: "place_machinery", x: 20, z: 22, machineryId: "water_pump" }).ok);
  assert.deepEqual(up.map((t) => !!t.ditchWet), [true, true, true], "pump lifts water +0.22 per ditch");
  assert.equal(g[2].ditchWet, true, "the pressurized network also reaches the high gravity ditch");
  assert.ok(act(s, { type: "demolish", x: 20, z: 22 }).ok);
  assert.deepEqual(up.map((t) => !!t.ditchWet), [false, false, false], "no pump, no pressure");

  // Demolishing a ditch refunds half and re-flows the network.
  const coins = s.coins;
  const d = act(s, { type: "demolish", x: 19, z: 24 });
  assert.ok(d.ok, d.message);
  assert.equal(s.coins - coins, Math.floor(DITCH_COST / 2));
  assert.equal(getTile(s, 19, 24)!.hasDitch, false);
  assert.equal(g[0].ditchWet, true);
  // Ditch plans are accepted on diggable ground only.
  bare(s, 10, 25);
  assert.ok(act(s, { type: "add_plans", plans: [{ kind: "ditch", x: 10, z: 25 }, { kind: "ditch", x: 20, z: 24 }] }).ok);
  assert.equal(s.plans.filter((p) => p.kind === "ditch").length, 1);
  assertSane(s);
});

test("ditch-fed beds refill toward 0.8, shrug off dry spells and keep sprinklers charged; leaves clog & clearing restores", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  sunnyNoon(s);
  for (const [x, e] of [[20, 0.06], [19, 0.09]] as const) {
    bare(s, x, 24, "grass", e);
    assert.ok(act(s, { type: "dig_ditch", x, z: 24 }).ok);
  }
  const fed = bare(s, 19, 25, "soil");
  const dry = bare(s, 10, 24, "soil");
  fed.moisture = 0.3;
  dry.moisture = 0.3;
  bare(s, 20, 25);
  assert.ok(act(s, { type: "place_machinery", x: 20, z: 25, machineryId: "sprinkler" }).ok);
  const sprinkler = getTile(s, 20, 25)!.structure!;
  sprinkler.charge = 0.2;
  s.clock.drySpell = true;
  let now = T0;
  for (let i = 0; i < 4; i++) cropsMod.tickCropsAndFlora(s, 15, (now += 15_000));
  assert.ok(fed.moisture >= 0.79, `ditch-fed bed ${fed.moisture}`);
  assert.ok(dry.moisture < 0.3, `exposed bed dries ${dry.moisture}`);
  assert.equal(sprinkler.charge, 1, "ditch-fed sprinkler keeps full pressure");
  assert.ok(engine.isDitchFedTile(s, fed) && !engine.isDitchFedTile(s, dry));

  // Autumn leaves clog one wet ditch (never more than one at a time) until cleared.
  s.clock.season = "autumn";
  cropsMod.tickCropsAndFlora(s, 900, (now += 900_000));
  const clogged = s.tiles.filter((t) => t.ditchClogged);
  assert.equal(clogged.length, 1);
  assert.equal(clogged[0].ditchWet, false, "a clogged ditch stops carrying water");
  cropsMod.tickCropsAndFlora(s, 900, (now += 900_000));
  assert.equal(s.tiles.filter((t) => t.ditchClogged).length, 1, "one chore at a time");
  assert.ok(s.recentEvents.some((e) => e.id.startsWith("ditch-clog-")));
  assert.equal(act(s, { type: "clear_ditch", x: 10, z: 24 }).ok, false, "no ditch there");
  const c = act(s, { type: "clear_ditch", x: clogged[0].x, z: clogged[0].z });
  assert.ok(c.ok, c.message);
  assert.equal(clogged[0].ditchClogged, false);
  assert.equal(getTile(s, 20, 24)!.ditchWet && getTile(s, 19, 24)!.ditchWet, true, "water flows again");
  assert.equal(act(s, { type: "clear_ditch", x: 20, z: 24 }).ok, false, "already clear");
});

test("hedgerows shelter beds downwind from dry spells & gusty frost, host pollinators, and need trimming", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  sunnyNoon(s);
  bare(s, 10, 20);
  const r = act(s, { type: "place_hedgerow", x: 10, z: 20 });
  assert.ok(r.ok, r.message);
  assert.equal(r.coinsDelta, -HEDGEROW_COST);
  assert.equal(getTile(s, 10, 20)!.structure!.type, "hedgerow");
  assert.equal(act(s, { type: "place_hedgerow", x: 10, z: 20 }).ok, false);
  assert.equal(act(s, { type: "place_hedgerow", x: 13, z: 13 }).ok, false, "not on a crop");

  // Spring easterlies: the 4 tiles east of the hedge (wind blowing toward E) are sheltered.
  assert.equal(s.clock.windDirection, "E");
  assert.ok(engine.isWindbreakSheltered(s, 12, 20) && engine.isWindbreakSheltered(s, 14, 20));
  assert.ok(!engine.isWindbreakSheltered(s, 15, 20), "beyond 4 tiles");
  assert.ok(!engine.isWindbreakSheltered(s, 8, 20), "the upwind side is exposed");
  s.clock.windDirection = "W";
  assert.ok(engine.isWindbreakSheltered(s, 8, 20) && !engine.isWindbreakSheltered(s, 12, 20));
  s.clock.windDirection = "E";

  const sheltered = bare(s, 12, 20, "soil");
  const exposed = bare(s, 12, 23, "soil");
  sheltered.moisture = exposed.moisture = 0.6;
  s.clock.drySpell = true;
  cropsMod.tickCropsAndFlora(s, 20, T0 + 20_000);
  const ratio = (0.6 - exposed.moisture) / (0.6 - sheltered.moisture);
  assert.ok(ratio > 1.7 && ratio < 1.9, `exposed beds dry 1.8× faster (${ratio.toFixed(3)})`);
  s.clock.drySpell = false;

  s.clock.gustyFrost = true;
  const fs = computeCropEnvironment(s, sheltered, T0);
  const fe = computeCropEnvironment(s, exposed, T0);
  assert.ok(fs.factors.includes("Hedgerow Shelter") && !fs.factors.includes("Gusty Frost"));
  assert.ok(fe.factors.includes("Gusty Frost"));
  s.clock.gustyFrost = false;
  const calm = computeCropEnvironment(s, exposed, T0);
  assert.ok(Math.abs(fe.multiplier / calm.multiplier - cropsMod.GUSTY_FROST_GROWTH) < 1e-9);

  // Pollinator habitat within 2 tiles.
  for (let z = 19; z <= 25; z++) for (let x = 8; x <= 14; x++) getTile(s, x, z)!.wildflower = 0;
  const bed = bare(s, 11, 23, "soil");
  assert.ok(!computeCropEnvironment(s, bed, T0).factors.includes("Pollinators"));
  bare(s, 13, 23);
  assert.ok(act(s, { type: "place_hedgerow", x: 13, z: 23 }).ok);
  assert.ok(computeCropEnvironment(s, bed, T0).factors.includes("Pollinators"));

  // Spring growth makes a hedge overgrown for a light trim chore.
  assert.equal(act(s, { type: "trim_hedgerow", x: 10, z: 20 }).ok, false, "already tidy");
  cropsMod.tickCropsAndFlora(s, 7200 * 30, T0 + 60_000);
  assert.ok(s.tiles.some((t) => t.structure?.type === "hedgerow" && t.structure.overgrown), "a hedge grew wild");
  getTile(s, 10, 20)!.structure!.overgrown = true;
  assert.ok(act(s, { type: "trim_hedgerow", x: 10, z: 20 }).ok);
  assert.equal(getTile(s, 10, 20)!.structure!.overgrown, false);

  // Demolish refunds half; hedgerow plans need open ground.
  const coins = s.coins;
  assert.ok(act(s, { type: "demolish", x: 13, z: 23 }).ok);
  assert.equal(s.coins - coins, Math.floor(HEDGEROW_COST / 2));
  assert.equal(getTile(s, 13, 23)!.structure, null);
  assert.ok(act(s, { type: "add_plans", plans: [{ kind: "hedgerow", x: 13, z: 23 }, { kind: "hedgerow", x: 10, z: 20 }] }).ok);
  assert.deepEqual(s.plans.filter((p) => p.kind === "hedgerow").map((p) => [p.x, p.z]), [[13, 23]]);
});

console.log("\nSimFarm Wave 3 — Fair, landmarks, hitch rack, rotations & lineage");
test("County Fair: pin up to 3 entries, judge ribbons, Blue-Ribbon bonus & keepsake, once per season", () => {
  const s = createInitialFarmState(T0);
  s.inventory.harvest.pumpkin = 10;
  s.inventory.quality = { pumpkin: { fine: 0, heirloom: 10 } };
  s.inventory.harvest.carrot = 1;
  const clover = s.animals.find((a) => a.name === "Clover")!;
  assert.ok(act(s, { type: "pin_fair_entry", kind: "harvest", itemId: "pumpkin" }).ok);
  assert.equal(act(s, { type: "pin_fair_entry", kind: "harvest", itemId: "pumpkin" }).ok, false, "unique entries");
  assert.equal(act(s, { type: "pin_fair_entry", kind: "harvest", itemId: "turnip" }).ok, false, "needs Warehouse stock");
  assert.ok(act(s, { type: "pin_fair_entry", kind: "animal", animalId: clover.id }).ok);
  assert.ok(act(s, { type: "pin_fair_entry", kind: "harvest", itemId: "carrot" }).ok);
  assert.equal(act(s, { type: "pin_fair_entry", kind: "harvest", itemId: "milk" }).ok, false, "max 3");
  const carrotEntry = s.countyFair!.entries.find((e) => e.itemId === "carrot")!;
  assert.ok(act(s, { type: "unpin_fair_entry", entryId: carrotEntry.id }).ok);
  assert.equal(act(s, { type: "unpin_fair_entry", entryId: carrotEntry.id }).ok, false);
  assert.equal(s.countyFair!.entries.length, 2);

  const coins = s.coins;
  const rep = s.reputation ?? 0;
  const r = act(s, { type: "hold_fair_now" });
  assert.ok(r.ok, r.message);
  const ribbons = s.countyFair!.ribbons;
  assert.equal(ribbons.length, 2);
  const blue = ribbons.find((x) => x.entryLabel === catalog.HARVEST_ITEMS.pumpkin.name)!;
  assert.equal(blue.tier, "blue", "a heap of heirloom pumpkins wins blue");
  assert.equal(blue.bonusItemId, "pumpkin");
  assert.equal(s.countyFair!.ribbonBonuses!.pumpkin, 0.08);
  assert.ok(unlocked(s, "blue_ribbon"));
  const prize = ribbons.reduce((n, x) => n + progressionMod.FAIR_PRIZES[x.tier].coins, 0);
  const stars = ribbons.reduce((n, x) => n + progressionMod.FAIR_PRIZES[x.tier].reputation, 0);
  assert.equal(s.coins - coins, prize);
  assert.equal(r.coinsDelta, prize);
  assert.equal((s.reputation ?? 0) - rep, stars);
  assert.equal(s.ledger!.seasonIncome.fair, prize);
  assert.equal(s.countyFair!.entries.length, 0, "entries clear after judging");
  assert.equal(s.inventory.harvest.pumpkin, 10, "entries are shown, not sold");
  assert.equal(act(s, { type: "hold_fair_now" }).ok, false, "once per season");

  // Later seasons: bonuses stack +8% to a +24% cap.
  for (let i = 1; i <= 3; i++) {
    s.clock.dayCount += 4;
    assert.ok(act(s, { type: "pin_fair_entry", kind: "harvest", itemId: "pumpkin" }).ok);
    assert.ok(act(s, { type: "hold_fair_now" }).ok);
  }
  assert.equal(s.countyFair!.ribbonBonuses!.pumpkin, 0.24);

  // Nothing pinned: the judges pick the best Warehouse harvest & happiest animal.
  const auto = createInitialFarmState(T0);
  assert.ok(act(auto, { type: "hold_fair_now" }).ok);
  assert.equal(auto.countyFair!.ribbons.length, 1, "only the herd has an entry");
  assert.match(auto.countyFair!.ribbons[0].category, /Livestock/);
  for (let i = 0; i < 20; i++) {
    auto.clock.dayCount += 4;
    act(auto, { type: "hold_fair_now" });
  }
  assert.equal(auto.countyFair!.ribbons.length, progressionMod.MAX_FAIR_RIBBONS, "newest 16 ribbons kept");
});

test("fair week on day 4; season close auto-holds the fair and opens a fresh ledger page", () => {
  const s = createInitialFarmState(T0);
  assert.equal(s.countyFair!.fairWeekActive, false);
  s.clock.dayInSeason = 4;
  tickSimulation(s, 0.1, T0 + 100);
  assert.equal(s.countyFair!.fairWeekActive, true);
  s.ledger!.seasonIncome.market = 55;
  s.ledger!.seasonExpenses.seeds = 20;
  const key = progressionMod.fairSeasonKey(s);
  s.clock.timeOfDay = 0.9995;
  tickSimulation(s, 1, T0 + 1100);
  assert.equal(s.clock.season, "summer");
  assert.equal(s.countyFair!.lastFairSeasonKey, key);
  assert.ok(s.countyFair!.ribbons.length >= 1, "the closing season's fair was judged");
  assert.equal(s.countyFair!.ribbons[0].season, "spring");
  assert.deepEqual(s.ledger!.seasonIncome, { market: 0, stand: 0, orders: 0, fair: 0 });
  assert.deepEqual(s.ledger!.seasonExpenses, { seeds: 0, animals: 0, buildings: 0, crew: 0 });
  assert.equal(s.countyFair!.fairWeekActive, false);
  // Already held fairs aren't re-judged at season close.
  const held = createInitialFarmState(T0);
  held.clock.dayInSeason = 4;
  held.clock.dayCount += 3;
  assert.ok(act(held, { type: "hold_fair_now" }).ok);
  const n = held.countyFair!.ribbons.length;
  held.clock.timeOfDay = 0.9995;
  tickSimulation(held, 1, T0 + 1000);
  assert.equal(held.clock.season, "summer");
  assert.equal(held.countyFair!.ribbons.length, n);
});

test("Farmhouse & village horizon tiers grow (never shrink) with a joyful toast", () => {
  const s = createInitialFarmState(T0);
  assert.equal(s.farmhouseTier, 1);
  assert.equal(s.townTier, 0);
  s.stats.totalCoinsEarned = 950;
  tickSimulation(s, 0.1, T0 + 100);
  assert.equal(s.farmhouseTier, 2);
  assert.equal(s.townTier, 1);
  assert.ok(s.recentEvents.some((e) => e.id.startsWith("farmhouse-") && e.text.includes("Porch")));
  assert.ok(s.recentEvents.some((e) => e.id.startsWith("town-")));
  s.stats.totalCoinsEarned = 0;
  tickSimulation(s, 0.1, T0 + 200);
  assert.equal(s.farmhouseTier, 2, "landmarks never shrink");
  // Actions sync tiers too.
  s.unlockedParcels.push("sunny_orchard", "duck_creek");
  assert.ok(act(s, { type: "set_farm_name", name: "Tier Farm" }).ok);
  assert.equal(s.farmhouseTier, 3);
  const old = createInitialFarmState(T0);
  delete old.farmhouseTier;
  delete old.townTier;
  ensureFarmStateUpgraded(old);
  assert.deepEqual([old.farmhouseTier, old.townTier], [1, 0]);
});

test("Tractor Hitch Rack: plow enriches tilled soil, seed drill pre-moistens, reaper lifts quality", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const r = act(s, { type: "buy_implement", implementId: "plow" });
  assert.ok(r.ok, r.message);
  assert.equal(r.coinsDelta, -TRACTOR_IMPLEMENTS.plow.cost);
  assert.equal(s.inventory.implements!.plow, true);
  assert.equal(act(s, { type: "buy_implement", implementId: "plow" }).ok, false, "already owned");
  assert.equal(s.ledger!.seasonExpenses.buildings, TRACTOR_IMPLEMENTS.plow.cost);

  const walk = bare(s, 10, 22);
  walk.fertility = 0.75;
  assert.ok(act(s, { type: "till", x: 10, z: 22 }).ok);
  assert.equal(walk.fertility, 0.75, "no tractor, no plow bonus");
  s.player.ridingTractor = true;
  s.farmers[0].ridingTractor = true;
  for (const x of [9, 10, 11]) {
    bare(s, x, 25).fertility = 0.75;
    getTile(s, x, 25)!.plannedCrop = "anything";
  }
  const t = act(s, { type: "till", x: 10, z: 25 });
  assert.ok(t.ok && /Plow/.test(t.message!), t.message);
  for (const x of [9, 10, 11]) assert.ok(Math.abs(getTile(s, x, 25)!.fertility! - 0.83) < 1e-9, `plowed ${x}`);
  assert.equal(s.farmers[0].hitchedImplement, "plow");

  assert.ok(act(s, { type: "buy_implement", implementId: "seed_drill" }).ok);
  const bed = getTile(s, 10, 25)!;
  bed.moisture = 0.2;
  assert.ok(act(s, { type: "plant", x: 10, z: 25, cropId: "turnip" }).ok);
  assert.equal(bed.moisture, cropsMod.SEED_DRILL_MOISTURE);
  assert.equal(s.farmers[0].hitchedImplement, "seed_drill");

  assert.equal(cropsMod.reaperQualityBoost("common", 0.05), "fine");
  assert.equal(cropsMod.reaperQualityBoost("fine", 0.05), "heirloom");
  assert.equal(cropsMod.reaperQualityBoost("heirloom", 0.05), "heirloom");
  assert.equal(cropsMod.reaperQualityBoost("common", 0.5), "common");
  // Riding with the reaper over many ripe beds lifts some harvests a tier.
  assert.ok(act(s, { type: "buy_implement", implementId: "reaper" }).ok);
  let lifted = 0;
  for (let i = 0; i < 60; i++) {
    const x = 9 + (i % 5) * 3;
    const tile = bare(s, x, 21, "soil");
    getTile(s, x - 1, 21)!.crop = null;
    getTile(s, x + 1, 21)!.crop = null;
    tile.crop = { id: "turnip", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false, quality: "common" };
    s.inventory.quality = {};
    s.inventory.harvest.turnip = 0;
    assert.ok(act(s, { type: "harvest", x, z: 21 }, T0 + i * 1000).ok);
    const q = s.inventory.quality!.turnip;
    if (q && q.fine > 0) lifted++;
  }
  assert.ok(lifted > 0 && lifted < 30, `reaper lifted ${lifted}/60 harvests`);
  assert.equal(s.farmers[0].hitchedImplement, "reaper");
});

test("assigning a field crop auto-buys missing seeds", () => {
  const s = createInitialFarmState(T0);
  s.coins = 500;
  s.inventory.seeds.carrot = 0;
  const beds = [
    { x: 10, z: 21 },
    { x: 11, z: 21 },
    { x: 12, z: 21 },
  ];
  for (const b of beds) {
    const t = getTile(s, b.x, b.z)!;
    t.ground = "soil";
    t.crop = null;
    t.structure = null;
  }
  const before = s.coins;
  const r = act(s, { type: "set_field_crop", tiles: beds, crop: "carrot" });
  assert.ok(r.ok, r.message);
  assert.equal(getTile(s, 10, 21)!.plannedCrop, "carrot");
  assert.equal(s.inventory.seeds.carrot, 3);
  assert.equal(s.coins, before - catalog.CROP_CATALOG.carrot.seedCost * 3);
  assert.match(r.message!, /Bought 3/);
});

test("pond tiles accept a standing fish plan and auto-buy fry", () => {
  const s = createInitialFarmState(T0);
  s.coins = 400;
  s.inventory.fishFry.koi = 0;
  // Clear one starter pond tile so it's empty and assignable.
  const pond = getTile(s, 23, 24)!;
  assert.equal(pond.ground, "water");
  pond.fish = null;
  const before = s.coins;
  const r = act(s, { type: "set_pond_fish", tiles: [{ x: 23, z: 24 }], species: "koi" });
  assert.ok(r.ok, r.message);
  assert.equal(pond.plannedFish, "koi");
  assert.equal(s.inventory.fishFry.koi, 1);
  assert.equal(s.coins, before - catalog.FISH_CATALOG.koi.fryCost);
  assert.ok(act(s, { type: "stock_fish", x: 23, z: 24, species: "koi" }).ok);
  assert.equal(pond.fish!.species, "koi");
  assert.equal(s.inventory.fishFry.koi, 0);
  // Restock after netting still auto-buys for the standing plan.
  pond.fish = null;
  s.coins = 400;
  assert.ok(act(s, { type: "stock_fish", x: 23, z: 24, species: "koi" }).ok);
  assert.equal(pond.fish!.species, "koi");
  assert.ok(act(s, { type: "set_pond_fish", tiles: [{ x: 23, z: 24 }], species: null }).ok);
  assert.equal(pond.plannedFish, null);
});

test("Bed Rotation Recipes advance on harvest and rest tired soil with a restoring crop", () => {
  const s = createInitialFarmState(T0);
  const tile = getTile(s, 13, 16)!;
  const r = act(s, { type: "set_rotation_recipe", tiles: [{ x: 13, z: 16 }, { x: 5, z: 5 }], recipe: ["wheat", "turnip", "tomato"] });
  assert.ok(r.ok, r.message);
  assert.match(r.message!, /^1 bed/);
  assert.deepEqual(tile.rotationPlan, ["wheat", "turnip", "tomato"]);
  assert.equal(tile.rotationIndex, 0);
  assert.equal(tile.plannedCrop, "wheat");
  assert.equal(getTile(s, 5, 5)!.rotationPlan, undefined, "grass isn't a bed");

  const ripe = (id: "wheat" | "turnip") => {
    tile.crop = { id, plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  };
  ripe("wheat");
  tile.fertility = 0.75;
  assert.ok(act(s, { type: "harvest", x: 13, z: 16 }).ok);
  assert.equal(tile.rotationIndex, 1);
  assert.equal(tile.plannedCrop, "turnip");
  ripe("turnip");
  tile.fertility = 0.9;
  assert.ok(act(s, { type: "harvest", x: 13, z: 16 }).ok);
  assert.equal(tile.plannedCrop, "tomato", "healthy soil follows the recipe");
  tile.rotationIndex = 0;
  ripe("wheat");
  tile.fertility = 0.4; // wheat drains to 0.26 → tired
  assert.ok(act(s, { type: "harvest", x: 13, z: 16 }).ok);
  assert.equal(tile.plannedCrop, "turnip", "tired soil rests with the soil-restoring turnip");
  tile.rotationIndex = 1;
  ripe("turnip");
  tile.fertility = 0.2; // turnip restores to 0.32, still tired → rest again
  assert.ok(act(s, { type: "harvest", x: 13, z: 16 }).ok);
  assert.equal(tile.rotationIndex, 1);
  assert.equal(tile.plannedCrop, "turnip");

  assert.equal(act(s, { type: "set_rotation_recipe", tiles: [{ x: 13, z: 16 }], recipe: [] }).ok, false);
  assert.ok(act(s, { type: "set_rotation_recipe", tiles: [{ x: 13, z: 16 }], recipe: null }).ok);
  assert.equal(tile.rotationPlan, null);
  assert.equal(tile.plannedCrop, "anything");
});

test("Herd lineage: starter & purchased traits, newborns inherit from both parents", () => {
  const s = createInitialFarmState(T0);
  const by = (n: string) => s.animals.find((a) => a.name === n)!;
  assert.deepEqual(by("Clover").traits, ["rich_milk"]);
  assert.deepEqual(by("Woolly").traits, ["fluffy"]);
  assert.deepEqual(by("Pippin").traits, ["hardy"]);
  assert.deepEqual(by("Ginger").traits, ["golden_egg"]);
  assert.deepEqual(by("Puddle").traits, ["calm"]);
  assert.ok(s.animals.every((a) => a.generation === 1));

  const summary = simulateOfflineElapsed(s, T0 + 30 * 60_000);
  assert.ok(summary.babiesBorn >= 1);
  const lamb = s.animals.find((a) => a.species === "sheep" && a.generation === 2)!;
  assert.ok(lamb, "a second-generation lamb");
  assert.deepEqual([...lamb.parents!].sort(), ["Pippin", "Woolly"]);
  assert.ok(lamb.traits!.length >= 1 && lamb.traits!.length <= 3);
  assert.ok(lamb.traits!.some((t) => t === "fluffy" || t === "hardy"), `inherited ${lamb.traits}`);
  assert.equal(new Set(lamb.traits).size, lamb.traits!.length, "deduped");

  const shop = createInitialFarmState(T0);
  shop.coins = 1000;
  assert.ok(act(shop, { type: "buy_animal", species: "chicken" }).ok);
  const chick = shop.animals[shop.animals.length - 1];
  assert.equal(chick.traits!.length, 1);
  assert.ok(animalsMod.fittingTraits("chicken").includes(chick.traits![0]));
  assert.ok(!animalsMod.fittingTraits("chicken").includes("fluffy"), "no fluffy hens");
  assert.equal(chick.generation, 1);

  // inheritTraits: one from each parent, deduped, occasional fresh trait.
  const p1 = { ...by("Woolly"), traits: ["fluffy", "calm"] } as AnimalInstance;
  const p2 = { ...by("Pippin"), traits: ["calm"] } as AnimalInstance;
  let fresh = 0;
  for (let i = 0; i < 200; i++) {
    const kids = animalsMod.inheritTraits(p1, p2, "sheep", weatherMod.createRng(i + 1));
    assert.ok(kids.includes("calm"), "every lamb carries the shared calm trait");
    assert.equal(new Set(kids).size, kids.length);
    if (kids.some((k) => k !== "calm" && k !== "fluffy")) fresh++;
  }
  assert.ok(fresh > 10 && fresh < 80, `~20% fresh traits (${fresh}/200)`);

  // Legacy saves gain lineage.
  const old = createInitialFarmState(T0);
  for (const a of old.animals) {
    delete a.traits;
    delete a.generation;
  }
  ensureFarmStateUpgraded(old);
  assert.deepEqual(old.animals.find((a) => a.name === "Clover")!.traits, ["rich_milk"]);
  assert.ok(old.animals.every((a) => a.generation === 1 && a.traits!.length === 1));
});

test("animal traits: quality goods, hardy winters, calm moods, prolific producers", () => {
  const s = createInitialFarmState(T0);
  const clover = s.animals.find((a) => a.name === "Clover")!;
  const pippin = s.animals.find((a) => a.name === "Pippin")!;
  clover.happiness = 90;
  assert.equal(animalsMod.rollAnimalProductQuality(clover, 0.1), "heirloom");
  assert.equal(animalsMod.rollAnimalProductQuality(clover, 0.5), "fine");
  assert.equal(animalsMod.rollAnimalProductQuality(clover, 0.95), "common");
  clover.happiness = 80;
  assert.equal(animalsMod.rollAnimalProductQuality(clover, 0.1), "common", "needs a content animal");
  pippin.happiness = 99;
  assert.equal(animalsMod.rollAnimalProductQuality(pippin, 0.01), "common", "hardy isn't a wool trait");

  for (let i = 0; i < 12; i++) {
    clover.happiness = 97;
    clover.productReady = true;
    assert.ok(act(s, { type: "interact_animal", animalId: clover.id }, T0 + i * 40_000).ok);
  }
  assert.equal(s.inventory.harvest.milk, 12);
  const q = s.inventory.quality!.milk!;
  assert.ok(q.fine + q.heirloom >= 3, `rich milk favours prized jugs (${q.fine} fine, ${q.heirloom} heirloom)`);

  const variant = (season: "spring" | "winter", mine: AnimalInstance["traits"], other: AnimalInstance["traits"], setup?: (x: FarmState) => void) => {
    const base = createInitialFarmState(T0);
    base.clock.season = season;
    setup?.(base);
    const a = structuredClone(base);
    const b = structuredClone(base);
    a.animals.find((x) => x.name === "Pippin")!.traits = mine;
    b.animals.find((x) => x.name === "Pippin")!.traits = other;
    runFor(a, 30, T0, 0.5);
    runFor(b, 30, T0, 0.5);
    return [a.animals.find((x) => x.name === "Pippin")!, b.animals.find((x) => x.name === "Pippin")!];
  };
  const [hardy, soft] = variant("winter", ["hardy"], ["fluffy"]);
  assert.ok(hardy.happiness > soft.happiness, `hardy ${hardy.happiness} > ${soft.happiness} in winter`);
  const [calm, plain] = variant("spring", ["calm"], ["fluffy"], (x) => {
    x.animals.find((a) => a.name === "Pippin")!.happiness = 100;
  });
  assert.ok(calm.happiness > plain.happiness, `calm ${calm.happiness} > ${plain.happiness}`);
  const [busy, idle] = variant("spring", ["prolific"], ["fluffy"]);
  assert.ok(busy.productProgress > idle.productProgress, `prolific ${busy.productProgress} > ${idle.productProgress}`);
  assert.equal(animalsMod.breedCooldownFor(busy), Math.round(animalsMod.BIRTH_COOLDOWN_MS * 0.75));
  assert.equal(animalsMod.breedCooldownFor(idle), animalsMod.BIRTH_COOLDOWN_MS);
});

test("SimFarm systems stay sane through a long offline stretch", () => {
  const s = createInitialFarmState(T0);
  s.coins = 3000;
  for (const [x, e] of [[20, 0.06], [19, 0.09]] as const) {
    bare(s, x, 24, "grass", e);
    act(s, { type: "dig_ditch", x, z: 24 });
  }
  bare(s, 10, 20);
  act(s, { type: "place_hedgerow", x: 10, z: 20 });
  act(s, { type: "set_ledger_rules", autoSellEnabled: true, sellPriceThreshold: 0.9 });
  simulateOfflineElapsed(s, T0 + 72 * 3600 * 1000);
  assertSane(s);
  assert.equal(s.clock.weatherForecast!.length, 5);
  assert.equal(s.clock.windDirection, catalog.SEASONAL_WIND_DIRECTION[s.clock.season!]);
  assert.ok(s.countyFair!.ribbons.length > 0, "fairs were held while away");
  assert.ok(s.countyFair!.ribbons.length <= 16);
  for (const v of Object.values(s.countyFair!.ribbonBonuses ?? {})) assert.ok(v! > 0 && v! <= 0.24);
  assert.ok(Number.isFinite(s.coins) && s.coins >= 0);
  assert.ok(s.farmhouseTier! >= 1 && s.townTier! >= 0);
});

console.log("\nSimFarm irrigation upgrades — shoreline intakes & the Cedar Water Tower");
test("a plain gravity ditch dug from a normal pond bank fills at the shore and stops at a steep climb", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  // Pond spans x 21–23, z 22–24; (21,25) is a meadow bank well above the 0.04 pond floor.
  const run = [
    bare(s, 21, 25, "grass", 0.24), // shoreline intake
    bare(s, 20, 25, "grass", 0.27), // +0.03
    bare(s, 19, 25, "grass", 0.31), // +0.04
    bare(s, 18, 25, "grass", 0.4), //  +0.09 — too steep for gravity
    bare(s, 17, 25, "grass", 0.3), //  only reachable past the steep step
  ];
  for (const t of run) assert.ok(act(s, { type: "dig_ditch", x: t.x, z: t.z }).ok);
  assert.ok(run[0].elevation > 0.04 + cropsMod.DITCH_GRAVITY_RISE, "bank sits above the old pond-floor limit");
  assert.deepEqual(run.map((t) => !!t.ditchWet), [true, true, true, false, false]);
  // A lone ditch at bank height that never touches the pond stays dry.
  const lone = bare(s, 16, 22, "grass", 0.24);
  assert.ok(act(s, { type: "dig_ditch", x: lone.x, z: lone.z }).ok);
  assert.equal(lone.ditchWet, false);
  // A clogged intake blocks the whole run until cleared.
  run[0].ditchClogged = true;
  cropsMod.recomputeIrrigation(s, T0);
  assert.deepEqual(run.slice(0, 3).map((t) => !!t.ditchWet), [false, false, false]);
  assert.ok(act(s, { type: "clear_ditch", x: 21, z: 25 }).ok);
  assert.deepEqual(run.slice(0, 3).map((t) => !!t.ditchWet), [true, true, true]);
  assertSane(s);
});

/** A 2×2 Cedar Water Tower at (14,24) with ditches on three sides, far from the pond. */
function towerFarm() {
  const s = createInitialFarmState(T0);
  s.coins = 3000;
  sunnyNoon(s);
  for (let z = 22; z <= 27; z++) for (let x = 14; x <= 19; x++) if (getTile(s, x, z)) bare(s, x, z, "grass", 0.5);
  assert.equal(s.inventory.machinery.water_tower, 0);
  const placed = act(s, { type: "place_machinery", x: 14, z: 24, machineryId: "water_tower" });
  assert.ok(placed.ok, placed.message);
  const anchor = getTile(s, 14, 24)!;
  assert.equal(anchor.structure?.type, "water_tower");
  assert.equal(anchor.structure?.charge, 1);
  assert.equal(getTile(s, 15, 25)!.structure?.isPart, true, "2×2 footprint stamped");
  const east = [bare(s, 16, 24, "grass", 0.5), bare(s, 17, 24, "grass", 0.6), bare(s, 18, 24, "grass", 0.8)];
  const north = bare(s, 14, 23, "grass", 0.5);
  const south = bare(s, 15, 26, "grass", 0.55);
  for (const t of [...east, north, south]) assert.ok(act(s, { type: "dig_ditch", x: t.x, z: t.z }).ok);
  return { s, anchor, east, north, south };
}

test("a 2×2 Cedar Water Tower far from the pond feeds ditches on every side; sprinklers need those ditches", () => {
  const { s, anchor, east, north, south } = towerFarm();
  assert.equal(enclosureMod.isAnimalBarrier(getTile(s, 15, 24)), true, "tower base blocks animals");
  assert.equal(north.ditchWet, true, "north edge ditch fills");
  assert.equal(south.ditchWet, true, "south edge ditch fills");
  assert.deepEqual(east.map((t) => !!t.ditchWet), [true, true, false], "passive cistern lifts +0.14 per tile, not +0.2");

  const near = bare(s, 19, 21); // 4 tiles from the footprint, no ditch beside it
  assert.ok(act(s, { type: "place_machinery", x: near.x, z: near.z, machineryId: "sprinkler" }).ok);
  const ditchSide = bare(s, east[0].x, east[0].z - 1); // beside the wet tower ditch
  assert.ok(act(s, { type: "place_machinery", x: ditchSide.x, z: ditchSide.z, machineryId: "sprinkler" }).ok);
  near.structure!.charge = 0.2;
  ditchSide.structure!.charge = 0.2;
  const seep = bare(s, 17, 26, "soil"); // 2 tiles from the tower, not beside any ditch
  seep.moisture = 0.3;
  s.clock.drySpell = true;
  let now = T0;
  for (let i = 0; i < 4; i++) cropsMod.tickCropsAndFlora(s, 15, (now += 15_000));
  assert.ok(near.structure!.charge! < 0.2, "tower proximity alone does not charge a dry sprinkler");
  assert.equal(ditchSide.structure!.charge, 1, "sprinkler beside a tower-fed ditch stays pressurized");
  assert.ok(!engine.isDitchFedTile(s, seep));
  assert.ok(seep.moisture >= 0.79, `tower groundwater (with a wet ditch) refills the bed ${seep.moisture}`);

  // Without any wet ditch the groundwater buffer settles at a gentler 0.62.
  for (const t of [...east, north, south]) assert.ok(act(s, { type: "demolish", x: t.x, z: t.z }, now).ok);
  seep.moisture = 0.3;
  for (let i = 0; i < 6; i++) cropsMod.tickCropsAndFlora(s, 15, (now += 15_000));
  assert.ok(Math.abs(seep.moisture - cropsMod.TOWER_GROUNDWATER_TARGET) < 0.01, `buffer ${seep.moisture}`);

  // Demolishing any tile removes the whole footprint & refunds it to storage.
  assert.ok(act(s, { type: "demolish", x: 15, z: 25 }, now).ok);
  assert.equal(anchor.structure, null);
  assert.equal(getTile(s, 15, 25)!.structure, null);
  assert.equal(s.inventory.machinery.water_tower, 1);
  assertSane(s);
});

test("pumping the Cedar Water Tower refills its cistern and lifts ditch water +0.22 per tile for a while", () => {
  const { s, anchor, east } = towerFarm();
  const tower = anchor.structure!;
  // The cistern drains over ~15 min but never below its passive floor.
  cropsMod.tickCropsAndFlora(s, 450, T0 + 450_000);
  assert.ok(tower.charge! < cropsMod.TOWER_REFILL_THRESHOLD && tower.charge! > cropsMod.TOWER_CISTERN_MIN, `half-drained ${tower.charge}`);
  cropsMod.tickCropsAndFlora(s, 3600, T0 + 4_050_000);
  assert.equal(tower.charge, cropsMod.TOWER_CISTERN_MIN);
  assert.equal(east[2].ditchWet, false);

  const now = T0 + 4_100_000;
  const op = act(s, { type: "operate_machine", x: 15, z: 25 }, now);
  assert.ok(op.ok, op.message);
  assert.equal(op.message, "Pumped the Cedar Water Tower to full pressure!");
  assert.equal(op.sound, "water");
  assert.equal(tower.charge, 1);
  assert.equal(tower.activeUntil, now + 360_000);
  assert.deepEqual(east.map((t) => !!t.ditchWet), [true, true, true], "pump pressure climbs the +0.2 step");
  // Old one-argument callers still work.
  cropsMod.recomputeIrrigation(s);
  // When the pumping wears off, the tower falls back to passive cistern pressure.
  cropsMod.tickCropsAndFlora(s, 1, now + 361_000);
  assert.equal(tower.activeUntil, undefined);
  assert.deepEqual(east.map((t) => !!t.ditchWet), [true, true, false]);
  assertSane(s);
});

/* ---------------------------------------------------------------- */
console.log("\nCozy ecology & world life");

/** A clean, flower-free lab corner of the homestead (west/south of the pond). */
function ecoLab(): FarmState {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  for (let z = 16; z <= 27; z++) for (let x = 8; x <= 17; x++) bare(s, x, z);
  sunnyNoon(s);
  s.clock.gustyFrost = false;
  s.clock.drySpell = false;
  return s;
}
function plantCrop(t: Tile, id: import("../../lib/types").CropId, growth = 0.2, fertility = 0.75): void {
  t.ground = "soil";
  t.moisture = 0.9;
  t.fertility = fertility;
  t.crop = { id, plantedAt: T0, growth, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  t.pest = null;
}
const clone = (s: FarmState): FarmState => JSON.parse(JSON.stringify(s));

test("Cedar Apiary: bees pollinate beds within 4 tiles & lift Fine/Heirloom luck", () => {
  const s = ecoLab();
  const bed = getTile(s, 12, 24)!;
  plantCrop(bed, "turnip");
  assert.ok(!computeCropEnvironment(s, bed, T0).factors.includes("Pollinators"), "no pollinators on the bare lab bed");
  const placed = act(s, { type: "place_machinery", x: 10, z: 20, machineryId: "beehive" });
  assert.ok(placed.ok, placed.message);
  const hive = getTile(s, 10, 20)!.structure!;
  assert.equal(hive.honeyProgress, 0);
  assert.ok(enclosureMod.SOLID_BUILDING_TYPES.has("beehive") && enclosureMod.SOLID_BUILDING_TYPES.has("greenhouse") && enclosureMod.SOLID_BUILDING_TYPES.has("compost_bin"));
  assert.ok(computeCropEnvironment(s, bed, T0).factors.includes("Pollinators"), "beehive pollinates within 4");
  assert.ok(engine.isNearBeehive(s, 12, 24) && !engine.isNearBeehive(s, 16, 26));
  const lucky = { plain: 0, bees: 0 };
  for (let i = 0; i < 400; i++) {
    const r = (i + 0.5) / 400;
    if (cropsMod.rollCropQuality(s, 1.2, r, false) !== "common") lucky.plain++;
    if (cropsMod.rollCropQuality(s, 1.2, r, false, { beePollinated: true }) !== "common") lucky.bees++;
  }
  assert.ok(lucky.bees - lucky.plain >= 0.1 * 400, `bees lift quality ${lucky.plain} → ${lucky.bees}`);
  // Ripening beside the hive marks the crop as pollinated.
  bed.crop!.growth = 1;
  cropsMod.finalizeRipeCrop(s, bed, bed.crop!, 1.2, T0);
  assert.equal(bed.crop!.pollinated, true);
});

test("Cedar Apiary: honey fills over ~140s, detects its floral variety & is collected as cargo or stock", () => {
  const s = ecoLab();
  assert.ok(act(s, { type: "place_machinery", x: 10, z: 20, machineryId: "beehive" }).ok);
  const hive = getTile(s, 10, 20)!.structure!;
  assert.equal(act(s, { type: "collect_honey", x: 10, z: 20 }).ok, false, "not ready yet");
  cropsMod.tickCropsAndFlora(s, 40, T0 + 40_000);
  assert.ok(hive.honeyProgress! > 0.2 && hive.honeyProgress! < 1, `filling ${hive.honeyProgress}`);
  assert.equal(hive.honeyVariety, "meadow");
  plantCrop(getTile(s, 11, 21)!, "sunflower", 1);
  cropsMod.tickCropsAndFlora(s, 120, T0 + 160_000);
  assert.equal(hive.honeyProgress, 1);
  assert.equal(hive.honeyVariety, "sunflower");
  const f = s.farmers[0];
  f.carrying = null;
  const res = act(s, { type: "collect_honey", x: 10, z: 20, farmerId: f.id }, T0 + 160_000);
  assert.ok(res.ok, res.message);
  assert.match(res.message!, /^Collected (Heirloom |Fine )?Sunflower Honey!/);
  assert.equal(hive.honeyProgress, 0);
  const cargo = s.farmers[0].carrying;
  assert.equal(cargo?.kind, "harvest");
  assert.equal(cargo?.itemId, "honey");
  assert.equal(cargo?.quantity, 1);
  // Without a farmer the jar goes straight into the Warehouse.
  hive.honeyProgress = 1;
  const before = s.inventory.harvest.honey;
  assert.ok(act(s, { type: "collect_honey", x: 10, z: 20 }, T0 + 170_000).ok);
  assert.equal(s.inventory.harvest.honey, before + 1);
  // Fruit-tree blossoms make Blossom honey; operating a ready hive collects it.
  getTile(s, 11, 21)!.crop = null;
  plantCrop(getTile(s, 12, 21)!, "apple_tree", 1);
  hive.honeyProgress = 1;
  const op = act(s, { type: "operate_machine", x: 10, z: 20 }, T0 + 180_000);
  assert.match(op.message!, /Blossom Honey!/);
  // Rich blooms + the songbird sketch favor Heirloom jars.
  const scan = cropsMod.scanHiveBlooms(s, 10, 20);
  const rich = { ...scan, blooms: 12 };
  progressionMod.unlockScrapbook(s, "sketch_songbird", T0);
  let heir = 0;
  for (let i = 0; i < 100; i++) if (cropsMod.rollHoneyQuality(s, rich, (i + 0.5) / 100, T0) === "heirloom") heir++;
  assert.ok(heir >= 45, `heirloom jars ${heir}`);
});

test("Glass Conservatory: frost-free, year-round Best Season warmth & vented Conservatory Warmth", () => {
  const s = ecoLab();
  const offSeason = catalog.CROP_IDS.find((id) => !catalog.CROP_CATALOG[id].isTree && !(catalog.CROP_CATALOG[id].bestSeasons ?? []).includes("winter"))!;
  assert.ok(offSeason, "found a crop that dislikes winter");
  const placed = act(s, { type: "place_machinery", x: 10, z: 18, machineryId: "greenhouse" });
  assert.ok(placed.ok, placed.message);
  assert.equal(getTile(s, 11, 19)!.structure?.isPart, true, "2×2 footprint");
  const near = getTile(s, 14, 22)!;
  const far = getTile(s, 16, 26)!;
  plantCrop(near, offSeason);
  plantCrop(far, offSeason);
  assert.ok(engine.isGreenhouseWarmed(s, 14, 22) && !engine.isGreenhouseWarmed(s, 16, 26));
  s.clock.season = "winter";
  s.clock.gustyFrost = true;
  const warm = computeCropEnvironment(s, near, T0).factors;
  const cold = computeCropEnvironment(s, far, T0).factors;
  assert.ok(warm.includes("Greenhouse Warmth") && warm.includes("Greenhouse Shelter"), warm.join(","));
  assert.ok(!warm.includes("Winter Frost") && !warm.includes("Gusty Frost"), warm.join(","));
  assert.ok(cold.includes("Winter Frost") && cold.includes("Gusty Frost"), cold.join(","));
  const before = computeCropEnvironment(s, near, T0 + 1000).multiplier;
  const op = act(s, { type: "operate_machine", x: 11, z: 19 }, T0 + 1000);
  assert.ok(op.ok, op.message);
  assert.equal(getTile(s, 10, 18)!.structure!.activeUntil, T0 + 1000 + 300_000);
  const vented = computeCropEnvironment(s, near, T0 + 2000);
  assert.ok(vented.factors.includes("Conservatory Warmth"));
  assert.ok(Math.abs(vented.multiplier / before - 1.15) < 1e-9, `×${vented.multiplier / before}`);
  assert.ok(!computeCropEnvironment(s, near, T0 + 400_000).factors.includes("Conservatory Warmth"), "venting wears off");
});

test("Compost Tumbler: cures over ~180s, hedge trims add +0.25, and compost enriches soil by +0.30", () => {
  const s = ecoLab();
  assert.ok(act(s, { type: "place_machinery", x: 12, z: 25, machineryId: "compost_bin" }).ok);
  const bin = getTile(s, 12, 25)!.structure!;
  assert.equal(bin.compostCharge, 0);
  cropsMod.tickCropsAndFlora(s, 60, T0 + 60_000);
  assert.ok(Math.abs(bin.compostCharge! - 60 / 180) < 1e-6, `curing ${bin.compostCharge}`);
  const target = bare(s, 13, 23, "soil");
  target.fertility = 0.4;
  assert.equal(act(s, { type: "apply_compost", binX: 12, binZ: 25, targetX: 13, targetZ: 23 }, T0 + 60_000).ok, false, "not cured enough");
  // Hedge clippings feed the nearest tumbler.
  const hedge = getTile(s, 9, 26)!;
  hedge.structure = { type: "hedgerow", placedAt: T0, variantSeed: 0.3, overgrown: true };
  const trim = act(s, { type: "trim_hedgerow", x: 9, z: 26 }, T0 + 60_000);
  assert.ok(trim.ok && /Compost Tumbler/.test(trim.message!), trim.message);
  assert.ok(Math.abs(bin.compostCharge! - (60 / 180 + 0.25)) < 1e-6);
  const res = act(s, { type: "apply_compost", binX: 12, binZ: 25, targetX: 13, targetZ: 23, farmerId: s.farmers[0].id }, T0 + 60_000);
  assert.ok(res.ok, res.message);
  assert.equal(res.message, "Spread Black Gold Compost onto the soil bed!");
  assert.equal(res.sound, "plant");
  assert.ok(Math.abs(target.fertility! - 0.7) < 1e-9, `fertility ${target.fertility}`);
  assert.ok(Math.abs(bin.compostCharge! - (60 / 180 + 0.25 - 0.5)) < 1e-6);
  cropsMod.tickCropsAndFlora(s, 400, T0 + 460_000);
  assert.equal(bin.compostCharge, 1, "fully cured & clamped");
  target.fertility = 0.85;
  assert.ok(act(s, { type: "apply_compost", binX: 12, binZ: 25, targetX: 13, targetZ: 23 }, T0 + 460_000).ok);
  assert.equal(target.fertility, 1, "fertility clamps at 1");
});

test("Seasonal celebrations: Day-3 signature parties & their +25% / frost-shield effects", () => {
  // Day 3 favors each season's signature celebration.
  for (const season of ["spring", "summer", "autumn", "winter"] as const) {
    const sig = eventsMod.SEASON_CELEBRATIONS[season];
    let hits = 0;
    for (let i = 0; i < 30; i++) {
      const n = createInitialFarmState(T0);
      n.clock.season = season;
      n.clock.dayInSeason = 3;
      n.clock.timeOfDay = 0.95;
      n.nextEventAt = T0;
      eventsMod.tickWorldEvents(n, "sunny", 0.1, T0 + 1000 + i * 104_729);
      if (n.activeEvent?.type === sig) hits++;
    }
    assert.ok(hits >= 12, `${season} → ${sig} rolled ${hits}/30`);
  }
  const s = ecoLab();
  const bed = getTile(s, 12, 24)!;
  plantCrop(bed, "turnip");
  const base = computeCropEnvironment(s, bed, T0 + 1).multiplier;
  eventsMod.triggerWorldEvent(s, "blossom_picnic", T0);
  const picnic = computeCropEnvironment(s, bed, T0 + 1);
  assert.ok(picnic.factors.includes("Blossom Picnic") && Math.abs(picnic.multiplier / base - 1.25) < 1e-9);
  // Picnic animals beam with joy.
  const calm = createInitialFarmState(T0);
  for (const a of calm.animals) a.happiness = 40;
  const party = clone(calm);
  eventsMod.triggerWorldEvent(party, "blossom_picnic", T0);
  runFor(calm, 5, T0, 0.5);
  runFor(party, 5, T0, 0.5);
  const joy = (st: FarmState) => st.animals.reduce((n, a) => n + a.happiness, 0);
  assert.ok(joy(party) > joy(calm), `picnic happiness ${joy(party)} > ${joy(calm)}`);
  // Firefly Concert: +25% crew XP & a mood lift.
  const f = s.farmers[0];
  f.leaning = "balanced";
  f.xp = { crops: 0, herd: 0, pond: 0, artisan: 0 };
  eventsMod.triggerWorldEvent(s, "firefly_concert", T0);
  progressionMod.refreshCrewBuffs(s, T0 + 1);
  progressionMod.awardXp(f, "crops", 4);
  assert.ok(Math.abs(f.xp!.crops - 5) < 1e-9, `concert xp ${f.xp!.crops}`);
  f.mood = 50;
  progressionMod.tickProgression(s, 10, T0 + 10_000, 0);
  assert.ok(f.mood! > 50.5, `concert mood ${f.mood}`);
  // Harvest Bonfire: workshops simmer +25% faster.
  const w = ecoLab();
  assert.ok(act(w, { type: "place_machinery", x: 10, z: 18, machineryId: "preserves_kitchen" }).ok);
  const kitchen = getTile(w, 10, 18)!.structure!;
  kitchen.batchState = "processing";
  kitchen.batchProgress = 0;
  const lit = clone(w);
  eventsMod.triggerWorldEvent(lit, "harvest_bonfire", T0);
  progressionMod.tickWorkshops(w, 5, T0 + 1);
  progressionMod.tickWorkshops(lit, 5, T0 + 1);
  const litProgress = getTile(lit, 10, 18)!.structure!.batchProgress!;
  assert.ok(Math.abs(litProgress / kitchen.batchProgress! - 1.25) < 1e-9, `bonfire ×${litProgress / kitchen.batchProgress!}`);
  // Solstice Lanterns shield every field from winter & gusty frost.
  const cold = ecoLab();
  const far = getTile(cold, 16, 26)!;
  plantCrop(far, "turnip");
  cold.clock.season = "winter";
  cold.clock.gustyFrost = true;
  assert.ok(computeCropEnvironment(cold, far, T0 + 1).factors.includes("Winter Frost"));
  eventsMod.triggerWorldEvent(cold, "solstice_lanterns", T0);
  const shielded = computeCropEnvironment(cold, far, T0 + 1).factors;
  assert.ok(shielded.includes("Solstice Lanterns") && !shielded.includes("Winter Frost") && !shielded.includes("Gusty Frost"), shielded.join(","));
});

test("Meadow wildlife: gentle spawning near habitat, Field Sketches, playful fox & slug-snacking hedgehog", () => {
  const s = createInitialFarmState(T0);
  sunnyNoon(s);
  // Natural arrivals: never more than 4 critters, and first sightings unlock sketches.
  let now = T0;
  for (let i = 0; i < 900; i++) {
    now += 1000;
    engine.tickWildlife(s, 1, now);
    assert.ok(s.wildlife!.length <= engine.MAX_WILDLIFE, "at most 4 critters");
    for (const w of s.wildlife!) assert.ok(Number.isFinite(w.x) && Number.isFinite(w.z), "finite critter");
  }
  assert.ok(unlocked(s, "sketch_frog"), "frog sketched near the pond");
  assert.ok(unlocked(s, "sketch_hedgehog"), "hedgehog sketched by the beds");
  assert.ok(!unlocked(s, "sketch_fox"), "no fox without hedgerows");

  const rng = weatherMod.createRng(7);
  const lab = ecoLab();
  lab.wildlife = [];
  const frog = engine.spawnWildlife(lab, "frog", T0, rng)!;
  assert.ok(frog, "frog spawned");
  const ft = getTile(lab, Math.floor(frog.x), Math.floor(frog.z))!;
  assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => getTile(lab, ft.x + dx, ft.z + dz)?.ground === "water"), "frog on the pond bank");
  assert.ok(unlocked(lab, "sketch_frog"));
  assert.ok(lab.recentEvents.some((e) => /spotted a Lilypad Frog/.test(e.text)), "joyful sighting toast");
  assert.equal(engine.spawnWildlife(lab, "fox", T0, rng), null, "fox needs hedgerows");
  for (const t of lab.tiles) if (t.crop && catalog.CROP_CATALOG[t.crop.id].isTree) t.crop = null;
  assert.equal(engine.spawnWildlife(lab, "songbird", T0, rng), null, "songbird needs mature fruit trees");
  plantCrop(getTile(lab, 12, 22)!, "peach_tree", 1);
  assert.ok(engine.spawnWildlife(lab, "songbird", T0, rng), "songbird nests in the mature peach tree");
  // Fox by the hedgerow flees when Scout trots over.
  getTile(lab, 12, 25)!.structure = { type: "hedgerow", placedAt: T0, variantSeed: 0.4 };
  const fox = engine.spawnWildlife(lab, "fox", T0, rng)!;
  assert.ok(fox && unlocked(lab, "sketch_fox"));
  const scout = companion(lab, "Scout");
  scout.x = fox.x + 1;
  scout.z = fox.z;
  engine.tickWildlife(lab, 0.1, T0 + 100);
  assert.equal(fox.state, "flee");
  assert.equal(fox.facing, -1, "runs away from the dog");
  for (let i = 1; i <= 60; i++) engine.tickWildlife(lab, 0.1, T0 + 100 + i * 100);
  assert.ok(!lab.wildlife!.includes(fox), "the fox scampered off");
  // Hedgehog snacks on a slug while foraging.
  lab.wildlife = [];
  plantCrop(getTile(lab, 14, 20)!, "cabbage");
  const hog = engine.spawnWildlife(lab, "hedgehog", T0, rng)!;
  const bed = getTile(lab, Math.floor(hog.x), Math.floor(hog.z))!;
  bed.pest = { type: "slugs", spawnedAt: T0, severity: 0.4 };
  hog.state = "forage";
  hog.stateTimer = 5;
  const cleared = lab.stats.pestsCleared;
  engine.tickWildlife(lab, 0.1, T0 + 200);
  assert.equal(bed.pest, null, "slug eaten");
  assert.equal(lab.stats.pestsCleared, cleared + 1);
  // Field Sketch passives.
  lab.clock.weather = "rain";
  const fishBefore = eventsMod.eventFishGrowthMultiplier(clone(createInitialFarmState(T0)), T0);
  assert.equal(fishBefore, 1);
  assert.ok(Math.abs(eventsMod.eventFishGrowthMultiplier(lab, T0) - 1.05) < 1e-9, "frog sketch: +5% rain fish growth");
});

test("Hearth Kitchen: cooking consumes Warehouse ingredients, feeds the crew & buffs speed / XP / Heirloom luck", () => {
  const s = createInitialFarmState(T0);
  assert.deepEqual({ ...s.hearthKitchen, activeBuff: s.hearthKitchen!.activeBuff ?? null }, { standingMeal: null, activeBuff: null, mealsCooked: 0 });
  for (const id of ["flour", "milk", "egg"] as const) {
    s.inventory.harvest[id] = 0;
    delete s.inventory.quality?.[id];
  }
  assert.equal(act(s, { type: "cook_hearth_meal", mealId: "pancakes" }).ok, false, "missing ingredients");
  progressionMod.addToWarehouse(s, "flour", 1, "fine");
  progressionMod.addToWarehouse(s, "flour", 1);
  progressionMod.addToWarehouse(s, "milk", 2);
  progressionMod.addToWarehouse(s, "egg", 2);
  const f = s.farmers[0];
  f.mood = 50;
  const baseSpeed = engine.farmerWorkSpeedMultiplier(f, "crops");
  const res = act(s, { type: "cook_hearth_meal", mealId: "pancakes" }, T0);
  assert.ok(res.ok, res.message);
  assert.equal(s.inventory.harvest.flour, 1);
  assert.equal(s.inventory.quality?.flour?.fine, 1, "keeps the Fine flour, uses the common one");
  assert.equal(s.inventory.harvest.milk, 1);
  assert.equal(s.inventory.harvest.egg, 1);
  assert.deepEqual(s.hearthKitchen!.activeBuff, { mealId: "pancakes", expiresAt: T0 + catalog.HEARTH_MEALS.pancakes.buffDurationMs });
  assert.equal(s.hearthKitchen!.mealsCooked, 1);
  assert.equal(f.mood, 66);
  assert.equal(f.chatter, catalog.HEARTH_MEALS.pancakes.chatter);
  assert.equal(engine.activeHearthMeal(s, T0 + 1000)?.id, "pancakes");
  assert.equal(engine.activeHearthMeal(s, T0 + 720_001), null);
  const buffed = engine.farmerWorkSpeedMultiplier(f, "crops");
  assert.ok(buffed / engine.farmerWorkSpeedMultiplier(f, "crops", s, T0 + 720_001) > 1.17, `speed ${baseSpeed} → ${buffed}`);
  assert.ok(Math.abs(engine.farmerWorkSpeedMultiplier(f, "crops", s, T0 + 1000) / engine.farmerWorkSpeedMultiplier(f, "crops", s, T0 + 720_001) - 1.18) < 1e-9);
  f.xp = { crops: 0, herd: 0, pond: 0, artisan: 0 };
  f.leaning = "balanced";
  progressionMod.awardXp(f, "herd", 10);
  assert.ok(Math.abs(f.xp!.herd - 11) < 1e-9, `meal xp ${f.xp!.herd}`);
  // Orchard Honey Tart: +18% Heirloom luck on ripening crops.
  progressionMod.addToWarehouse(s, "strawberry", 1);
  progressionMod.addToWarehouse(s, "honey", 1);
  assert.ok(act(s, { type: "cook_hearth_meal", mealId: "berry_tart" }, T0 + 2000).ok);
  let plain = 0;
  let tart = 0;
  for (let i = 0; i < 200; i++) {
    const r = (i + 0.5) / 200;
    if (cropsMod.rollCropQuality(s, 1.2, r, false) === "heirloom") plain++;
    if (cropsMod.rollCropQuality(s, 1.2, r, false, { nowMs: T0 + 3000 }) === "heirloom") tart++;
  }
  assert.ok(tart - plain >= 30, `tart heirloom ${plain} → ${tart}`);
});

test("Hearth Kitchen: the standing meal is auto-cooked once at dawn each new day", () => {
  const s = createInitialFarmState(T0);
  assert.equal(act(s, { type: "set_standing_meal", mealId: "pond_stew" }).ok, true);
  assert.equal(s.hearthKitchen!.standingMeal, "pond_stew");
  s.inventory.harvest.carp = 0;
  s.inventory.harvest.carrot = 0;
  s.clock.dayCount = 5;
  s.clock.timeOfDay = 0.3;
  progressionMod.tickHearthKitchen(s, T0);
  assert.equal(s.hearthKitchen!.mealsCooked, 0, "no ingredients, no stew");
  progressionMod.addToWarehouse(s, "carp", 2);
  progressionMod.addToWarehouse(s, "carrot", 2);
  s.clock.timeOfDay = 0.1;
  progressionMod.tickHearthKitchen(s, T0);
  assert.equal(s.hearthKitchen!.mealsCooked, 0, "waits for dawn");
  s.clock.timeOfDay = 0.3;
  progressionMod.tickHearthKitchen(s, T0 + 1000);
  assert.equal(s.hearthKitchen!.mealsCooked, 1);
  assert.equal(s.hearthKitchen!.lastCookedDay, 5);
  assert.equal(s.inventory.harvest.carp, 1);
  progressionMod.tickHearthKitchen(s, T0 + 2000);
  assert.equal(s.hearthKitchen!.mealsCooked, 1, "once per day");
  // The live simulation cooks it on the next morning too.
  s.clock.dayCount = 6;
  s.clock.timeOfDay = 0.3;
  runFor(s, 1, T0 + 3000, 0.5);
  assert.equal(s.hearthKitchen!.mealsCooked, 2);
  assert.equal(s.hearthKitchen!.activeBuff?.mealId, "pond_stew");
  assert.equal(act(s, { type: "set_standing_meal", mealId: null }).ok, true);
  assert.equal(s.hearthKitchen!.standingMeal, null);
});

test("Rare cultivars: rich bee-pollinated beds beside a companion cross-pollinate & harvest as Heirloom", () => {
  const s = ecoLab();
  assert.deepEqual(s.discoveredCultivars, []);
  assert.ok(act(s, { type: "place_machinery", x: 10, z: 20, machineryId: "beehive" }).ok);
  const bed = getTile(s, 12, 22)!;
  plantCrop(getTile(s, 13, 22)!, "sunflower", 1);
  // Tired soil never cross-pollinates.
  for (let k = 0; k < 40; k++) {
    plantCrop(bed, "pumpkin", 1, 0.6);
    bed.crop!.plantedAt = T0 + k * 1000;
    cropsMod.finalizeRipeCrop(s, bed, bed.crop!, 1.2, T0);
    assert.equal(bed.crop!.cultivar, undefined);
  }
  let found = false;
  for (let k = 0; k < 60 && !found; k++) {
    plantCrop(bed, "pumpkin", 1, 0.9);
    bed.crop!.plantedAt = T0 + k * 1000;
    cropsMod.finalizeRipeCrop(s, bed, bed.crop!, 1.2, T0);
    found = bed.crop!.cultivar === "moonlit_pumpkin";
  }
  assert.ok(found, "a Moonlit White Pumpkin cross-pollinated");
  assert.equal(bed.crop!.quality, "heirloom");
  const before = s.inventory.quality?.pumpkin?.heirloom ?? 0;
  const res = act(s, { type: "harvest", x: 12, z: 22 }, T0 + 5000);
  assert.ok(res.ok, res.message);
  assert.match(res.message!, /Harvested rare Moonlit White Pumpkin!/);
  assert.deepEqual(s.discoveredCultivars, ["moonlit_pumpkin"]);
  assert.ok(unlocked(s, "rare_cultivar"));
  const def = catalog.CROP_CATALOG.pumpkin;
  const gained = (s.inventory.quality?.pumpkin?.heirloom ?? 0) - before;
  assert.ok(gained >= def.yieldMin + 1 && gained <= def.yieldMax + 1, `heirloom pumpkins +${gained}`);
  // Chance tracks the bees & the keepsake.
  assert.ok(Math.abs(cropsMod.CULTIVAR_BASE_CHANCE + cropsMod.CULTIVAR_BEE_BONUS + cropsMod.CULTIVAR_KEEPSAKE_BONUS - 0.38) < 1e-9);
});

test("Duck Creek Barge & Golden Valley Train: restore, arrive, fulfill bulk shipments & depart", () => {
  const s = createInitialFarmState(T0);
  assert.deepEqual({ ...s.transit }, { wharfRestored: false, railRestored: false, activeOrder: null, nextArrivalAt: T0 + 240_000, completedCount: 0 });
  s.coins = 2000;
  assert.equal(act(s, { type: "restore_transit", kind: "barge" }).ok, false, "Duck Creek still locked");
  engine.tickSimulation(s, 0.1, T0 + 250_000);
  assert.equal(s.transit!.activeOrder, null, "nothing arrives before restoration");
  s.unlockedParcels.push("duck_creek");
  const now = T0 + 300_000;
  const res = act(s, { type: "restore_transit", kind: "barge" }, now);
  assert.ok(res.ok, res.message);
  assert.equal(res.sound, "expand");
  assert.equal(s.coins, 2000 - catalog.TRANSIT_RESTORE_COST.barge.cost);
  assert.equal(s.transit!.wharfRestored, true);
  assert.equal(s.transit!.nextArrivalAt, now + 15_000);
  assert.equal(act(s, { type: "restore_transit", kind: "barge" }, now).ok, false, "already restored");
  progressionMod.tickTransit(s, now + 15_000);
  const order = s.transit!.activeOrder!;
  assert.ok(order, "inaugural barge arrived");
  assert.equal(order.kind, "barge");
  assert.deepEqual([order.x, order.z], [29, 18]);
  assert.equal(order.departsAt, now + 15_000 + 210_000);
  assert.ok(order.items.length >= 2 && order.items.length <= 3, `items ${order.items.length}`);
  assert.ok(order.rewardCoins >= 240 && order.rewardCoins <= 420, `reward ${order.rewardCoins}`);
  assert.equal(order.rewardReputation, 5);
  assert.ok(order.rewardSeed && order.rewardSeedQty! > 0, "rare seeds aboard");
  for (const it of order.items) s.inventory.harvest[it.itemId] = 0;
  assert.equal(act(s, { type: "fulfill_transit_order" }, now + 20_000).ok, false, "Warehouse short");
  for (const it of order.items) progressionMod.addToWarehouse(s, it.itemId, it.qty);
  const coins = s.coins;
  const rep = s.reputation ?? 0;
  const seeds = s.inventory.seeds[order.rewardSeed!];
  const ordersIncome = s.ledger!.seasonIncome.orders;
  const done = act(s, { type: "fulfill_transit_order" }, now + 20_000);
  assert.ok(done.ok, done.message);
  assert.equal(done.sound, "coin");
  assert.equal(s.coins, coins + order.rewardCoins);
  assert.equal(s.reputation, rep + 5);
  assert.equal(s.inventory.seeds[order.rewardSeed!], seeds + order.rewardSeedQty!);
  assert.equal(s.ledger!.seasonIncome.orders, ordersIncome + order.rewardCoins);
  for (const it of order.items) assert.equal(s.inventory.harvest[it.itemId], 0);
  assert.equal(s.transit!.completedCount, 1);
  assert.equal(s.transit!.activeOrder, null);
  assert.equal(s.transit!.nextArrivalAt, now + 20_000 + 240_000);
  assert.ok(unlocked(s, "transit_captain"));
  // The Wharf & Rail Charter keepsake pays +10% on later shipments.
  const dbg = act(s, { type: "spawn_transit_debug", kind: "train" }, now + 30_000);
  assert.ok(dbg.ok, dbg.message);
  const train = s.transit!.activeOrder!;
  assert.deepEqual([train.kind, train.x, train.z], ["train", 20, 33]);
  for (const it of train.items) progressionMod.addToWarehouse(s, it.itemId, it.qty);
  const c2 = s.coins;
  assert.ok(act(s, { type: "fulfill_transit_order" }, now + 31_000).ok);
  assert.equal(s.coins, c2 + Math.round(train.rewardCoins * 1.1));
  assert.equal(s.transit!.completedCount, 2);
  // Unloaded shipments depart on schedule; the organic tick brings the next one.
  progressionMod.spawnTransitOrder(s, "barge", now + 40_000);
  progressionMod.tickTransit(s, now + 40_000 + 210_000);
  assert.equal(s.transit!.activeOrder, null, "departed unloaded");
  assert.equal(act(s, { type: "fulfill_transit_order" }, now + 260_000).ok, false);
  const next = s.transit!.nextArrivalAt;
  engine.tickSimulation(s, 0.1, next + 100);
  const transitNow = (st: FarmState) => st.transit!;
  assert.equal(transitNow(s).activeOrder?.kind, "barge", "the restored wharf welcomes the next barge");
  assertSane(s);
});

test("ecology state upgrades older saves and round-trips through JSON", () => {
  const s = createInitialFarmState(T0);
  const legacy = JSON.parse(JSON.stringify(s)) as FarmState;
  delete legacy.wildlife;
  delete legacy.hearthKitchen;
  delete legacy.discoveredCultivars;
  delete legacy.transit;
  delete (legacy.inventory.harvest as Partial<Record<string, number>>).honey;
  delete (legacy.inventory.machinery as Partial<Record<string, number>>).beehive;
  delete (legacy.inventory.machinery as Partial<Record<string, number>>).greenhouse;
  delete (legacy.inventory.machinery as Partial<Record<string, number>>).compost_bin;
  ensureFarmStateUpgraded(legacy);
  assert.deepEqual(legacy.wildlife, []);
  assert.equal(legacy.hearthKitchen!.standingMeal, null);
  assert.equal(legacy.hearthKitchen!.mealsCooked, 0);
  assert.deepEqual(legacy.discoveredCultivars, []);
  assert.equal(legacy.transit!.wharfRestored, false);
  assert.ok(Number.isFinite(legacy.transit!.nextArrivalAt));
  assert.equal(legacy.inventory.harvest.honey, 0);
  assert.equal(legacy.inventory.machinery.beehive, 0);
  assert.equal(legacy.inventory.machinery.greenhouse, 0);
  assert.equal(legacy.inventory.machinery.compost_bin, 0);
  // A living ecology farm survives a JSON round-trip and keeps ticking.
  const live = ecoLab();
  assert.ok(act(live, { type: "place_machinery", x: 10, z: 20, machineryId: "beehive" }).ok);
  assert.ok(act(live, { type: "place_machinery", x: 12, z: 25, machineryId: "compost_bin" }).ok);
  assert.ok(act(live, { type: "place_machinery", x: 14, z: 18, machineryId: "greenhouse" }).ok);
  const end = runFor(live, 20, T0, 0.5);
  const copy = JSON.parse(JSON.stringify(live)) as FarmState;
  assert.equal(JSON.stringify(copy), JSON.stringify(live));
  runFor(copy, 20, end, 0.5);
  assert.ok(getTile(copy, 10, 20)!.structure!.honeyProgress! > getTile(live, 10, 20)!.structure!.honeyProgress!);
  assertSane(copy);
});

/* ------------------------------------------------------------------ */
/* Weather + Animals + Crops expansion                                 */
/* ------------------------------------------------------------------ */

console.log("\nWeather + Animals + Crops — fog, blizzard, flood, brushfire, rainbows, new livestock & crops");

/** A calm lab farm with every grass tile at `moisture`, long-lasting weather and the clock at noon. */
function wxLab(weather: import("../../lib/types").WeatherType = "sunny", season?: "spring" | "summer" | "autumn" | "winter"): FarmState {
  const s = ecoLab();
  if (season) assert.ok(act(s, { type: "set_season_debug", season }).ok);
  s.clock.weather = weather;
  s.clock.nextWeather = weather;
  s.clock.weatherChangedAt = T0;
  s.clock.weatherDurationMs = 3_600_000;
  s.clock.rainIntensity = 0;
  s.clock.timeOfDay = 0.5;
  s.clock.drySpell = false;
  s.clock.gustyFrost = false;
  return s;
}

test("almanac & live sky include fog, blizzard, flood, brushfire & rainbow (seasonal, deterministic, with risk flags)", () => {
  const s = createInitialFarmState(T0);
  const span = (season: "spring" | "summer" | "autumn" | "winter") =>
    Array.from({ length: 240 }, (_, d) => weatherMod.forecastForDay(s.seed, d + 1, season));
  const has = (season: Parameters<typeof span>[0], w: string) => span(season).some((d) => d.weather === w);
  assert.ok(has("spring", "fog") && has("autumn", "fog"), "misty-season fog");
  assert.ok(has("winter", "blizzard") && !has("spring", "blizzard") && !has("summer", "blizzard"), "blizzards only in winter");
  assert.ok(has("summer", "brushfire") && !has("winter", "brushfire") && !has("spring", "brushfire"), "brushfire haze only in summer");
  assert.ok(has("spring", "flood") && has("spring", "rainbow"), "storms flood, rain clears to rainbows");
  assert.ok(span("summer").some((d) => d.brushfireRisk) && span("summer").filter((d) => d.weather === "brushfire").every((d) => d.brushfireRisk));
  assert.ok(span("winter").every((d) => !d.brushfireRisk), "no ember risk in winter");
  assert.ok(span("spring").some((d) => d.floodRisk) && span("spring").filter((d) => d.weather === "flood").every((d) => d.floodRisk));
  assert.ok(span("summer").every((d) => d.note.length > 0));
  assert.deepEqual(span("autumn"), span("autumn"), "deterministic");
  // Live sky: classic four without a season, the seasonal palette with one.
  const live = (prev: import("../../lib/types").WeatherType | undefined, ctx?: Parameters<typeof weatherMod.pickWeather>[3]) =>
    Array.from({ length: 400 }, (_, i) => weatherMod.pickWeather(s.seed, T0 + i * 300_000, prev, ctx));
  assert.ok(live("sunny").every((w) => ["sunny", "breezy", "rain", "storm"].includes(w)), "legacy picker unchanged");
  assert.ok(live("sunny", { season: "winter" }).includes("blizzard"));
  assert.ok(!live("sunny", { season: "spring" }).includes("blizzard"));
  const springMornings = live("sunny", { season: "spring", timeOfDay: 0.25 }).filter((w) => w === "fog").length;
  const springAfternoons = live("sunny", { season: "spring", timeOfDay: 0.65 }).filter((w) => w === "fog").length;
  assert.ok(springMornings > springAfternoons * 2, `fog favors mornings (${springMornings} vs ${springAfternoons})`);
  assert.ok(live("storm", { season: "spring" }).includes("flood"), "storms hand over to lowland flooding");
  assert.ok(live("rain", { season: "spring" }).includes("rainbow") && live("flood", { season: "autumn" }).includes("rainbow"));
  assert.ok(live("sunny", { season: "summer", drySpell: true }).includes("brushfire"));
  assert.ok(!live("sunny", { season: "autumn", drySpell: true }).includes("brushfire"));
  assert.ok(!live("flood", { season: "spring" }).includes("flood"), "floods only follow storms");
});

test("set_weather_debug accepts every WeatherType and rejects junk", () => {
  const s = createInitialFarmState(T0);
  for (const w of engine.ALL_WEATHER_TYPES) {
    const r = act(s, { type: "set_weather_debug", weather: w });
    assert.ok(r.ok, r.message);
    assert.equal(s.clock.weather, w);
    assert.ok(engine.ALL_WEATHER_TYPES.includes(s.clock.nextWeather));
  }
  assert.equal(engine.ALL_WEATHER_TYPES.length, 9);
  assert.equal(act(s, { type: "set_weather_debug", weather: "hail" as never }).ok, false);
  runFor(s, 30, T0, 0.5);
  assertSane(s);
});

test("Morning Meadow Fog slows soil drying (and frogs love it)", () => {
  const drop = (weather: "sunny" | "fog") => {
    const s = wxLab(weather);
    const bed = getTile(s, 10, 22)!;
    bed.ground = "soil";
    bed.moisture = 0.7;
    runFor(s, 60, T0, 0.5);
    return 0.7 - bed.moisture;
  };
  const sunny = drop("sunny");
  const fog = drop("fog");
  assert.ok(sunny > 0.05, `sun dries the bed (${sunny.toFixed(3)})`);
  assert.ok(fog < sunny * 0.45, `fog keeps it damp (${fog.toFixed(3)} vs ${sunny.toFixed(3)})`);
  const s = wxLab("fog");
  const bed = getTile(s, 12, 24)!;
  plantCrop(bed, "turnip");
  assert.ok(cropsMod.computeCropEnvironment(s, bed, T0).factors.includes("Meadow Fog"));
});

test("Winter Blizzard chills exposed beds; conservatory, lanterns & hedgerows shelter them; potatoes are frost-hardy", () => {
  const s = wxLab("blizzard", "winter");
  const exposed = getTile(s, 17, 26)!;
  plantCrop(exposed, "turnip");
  const env = (t: Tile) => cropsMod.computeCropEnvironment(s, t, T0);
  assert.ok(env(exposed).factors.includes("Blizzard Chill"));
  assert.equal(cropsMod.blizzardShelter(s, exposed.x, exposed.z), null);
  // Glass Conservatory.
  assert.ok(act(s, { type: "place_machinery", x: 14, z: 17, machineryId: "greenhouse" }).ok);
  const warm = getTile(s, 13, 19)!;
  plantCrop(warm, "turnip");
  assert.equal(cropsMod.blizzardShelter(s, warm.x, warm.z), "Conservatory Shelter");
  assert.ok(env(warm).factors.includes("Conservatory Shelter") && !env(warm).factors.includes("Blizzard Chill"));
  assert.ok(env(warm).multiplier > env(exposed).multiplier);
  // Lantern glow.
  const lit = getTile(s, 9, 22)!;
  plantCrop(lit, "turnip");
  assert.ok(act(s, { type: "place_machinery", x: 9, z: 23, machineryId: "lantern" }).ok);
  assert.equal(cropsMod.blizzardShelter(s, lit.x, lit.z), "Lantern Glow");
  // Hedgerow windbreak upwind.
  const [wx, wz] = cropsMod.WIND_VECTORS[s.clock.windDirection!];
  const lee = getTile(s, 13, 26)!;
  plantCrop(lee, "turnip");
  const hedge = getTile(s, lee.x - wx, lee.z - wz)!;
  hedge.structure = { type: "hedgerow" } as never;
  assert.equal(cropsMod.blizzardShelter(s, lee.x, lee.z), "Hedgerow Shelter");
  // Frost-hardy potatoes barely mind.
  const spud = getTile(s, 16, 26)!;
  plantCrop(spud, "potato");
  assert.ok(env(spud).factors.includes("Frost-Hardy Roots"));
  assert.ok(env(spud).multiplier > env(exposed).multiplier * 1.4, "potatoes shrug off the chill");
  // Animals huddle & births pause through the blizzard; the farm stays sane.
  runFor(s, 20, T0, 0.5);
  assertSane(s);
});

test("Lowland Flooding puddles low tiles & pond banks after storms, delights puddle-lovers, then recedes into fertile silt", () => {
  const s = wxLab("flood", "spring");
  runFor(s, 120, T0, 0.5);
  const flooded = s.tiles.filter((t) => t.flooded);
  assert.ok(flooded.length > 5, `puddles spread (${flooded.length})`);
  assert.ok(flooded.length <= cropsMod.MAX_FLOODED_TILES);
  assert.equal(s.clock.flooding, true);
  assert.ok(flooded.every((t) => t.ground !== "water" && !t.structure && !t.hasDitch));
  assert.ok(
    flooded.every((t) => t.elevation <= cropsMod.FLOOD_LOWLAND_ELEVATION || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => getTile(s, t.x + dx, t.z + dz)?.ground === "water")),
    "only lowlands & pond banks flood"
  );
  assert.ok(flooded.every((t) => t.moisture >= 0.99), "puddles are soaked");
  // The flood passes: puddles soak away, leaving +0.15 fertile silt.
  const before = new Map(flooded.map((t) => [t, cropsMod.fertilityOf(t)]));
  s.clock.weather = "sunny";
  s.clock.nextWeather = "sunny";
  s.clock.rainIntensity = 0;
  let now = T0 + 120_000;
  for (let i = 0; i < 200 && s.tiles.some((t) => t.flooded); i++) now = runFor(s, 10, now, 1);
  assert.ok(!s.tiles.some((t) => t.flooded), "every puddle receded");
  assert.equal(s.clock.flooding, undefined);
  for (const [t, f] of before) assert.ok(cropsMod.fertilityOf(t) >= Math.min(1, f + cropsMod.FLOOD_SILT_FERTILITY) - 1e-9, `silt on ${t.x},${t.z}`);
  // Direct recede helper + wet ditches drain puddles faster.
  const t = getTile(s, 12, 20)!;
  t.flooded = true;
  t.fertility = 0.5;
  cropsMod.recedeFloodTile(t);
  assert.ok(!t.flooded && Math.abs(t.fertility - 0.65) < 1e-9);
  assert.ok(cropsMod.FLOOD_DITCH_DRAIN > 1);
  const drainRace = (ditch: boolean) => {
    const r = wxLab("sunny", "spring");
    for (let i = 0; i < 6; i++) {
      const p = getTile(r, 9 + i, 18)!;
      p.flooded = true;
      if (ditch) Object.assign(getTile(r, 9 + i, 19)!, { hasDitch: true, ditchWet: true, ditchClogged: false });
    }
    let n = 0;
    for (let k = 0; k < 120; k++) {
      cropsMod.tickWeatherHazards(r, 0.5, T0 + k * 500);
      n += [0, 1, 2, 3, 4, 5].filter((i) => !getTile(r, 9 + i, 18)!.flooded).length;
    }
    return n;
  };
  assert.ok(drainRace(true) > drainRace(false), "ditch-side puddles drain sooner");
  // Pigs (and ducks & geese) love puddles.
  const mood = (puddles: boolean) => {
    const r = wxLab("rain", "spring");
    r.clock.rainIntensity = 0.7;
    const pig = act(r, { type: "buy_animal", species: "pig", x: 21, z: 18 });
    assert.ok(pig.ok, pig.message);
    if (puddles) for (const p of r.tiles) if (p.enclosureId !== null && !p.structure && p.ground !== "water") p.flooded = true;
    const a = r.animals.find((x) => x.species === "pig")!;
    a.happiness = 60;
    runFor(r, 30, T0, 0.5);
    return a.happiness;
  };
  assert.ok(mood(true) > mood(false) + 1, "the pig is happier in the mud");
  assertSane(s);
});

test("Meadow Brushfire: embers spark on dry summer grass away from water; douse_fire, sprinklers, wet ditches, rain & the crew put them out", () => {
  const dryLab = () => {
    const s = wxLab("brushfire", "summer");
    for (const t of s.tiles) if (t.ground === "grass" || t.ground === "meadow_flower") t.moisture = 0.15;
    return s;
  };
  const s = dryLab();
  // Pond banks never catch.
  const bank = getTile(s, 20, 23)!;
  if (bank.ground !== "water") {
    bank.ground = "grass";
    bank.structure = null;
    bank.crop = null;
    bank.moisture = 0.1;
    assert.equal(cropsMod.isEmberTinder(s, bank), false, "water nearby keeps the bank safe");
  }
  // Natural sparks under brushfire haze.
  let sparked = 0;
  for (let k = 0; k < 300; k++) sparked += cropsMod.tickWeatherHazards(s, 1, T0 + k * 1000).embersSparked;
  assert.ok(sparked > 0, "brushfire haze sparks embers");
  // A fresh ember via the debug sky + douse_fire action.
  const d = dryLab();
  d.farmers = [];
  assert.ok(act(d, { type: "set_weather_debug", weather: "brushfire" }).ok);
  let fire = d.tiles.find((t) => t.onFire)!;
  assert.ok(fire, "debug brushfire sparks an ember");
  assert.equal(d.clock.brushfire, true);
  for (let dz = -cropsMod.FIRE_WATER_SAFE_RADIUS; dz <= cropsMod.FIRE_WATER_SAFE_RADIUS; dz++)
    for (let dx = -cropsMod.FIRE_WATER_SAFE_RADIUS; dx <= cropsMod.FIRE_WATER_SAFE_RADIUS; dx++)
      assert.notEqual(getTile(d, fire.x + dx, fire.z + dz)?.ground, "water", "embers spark away from the pond");
  const chores = cropsMod.planDouseFireChores(d);
  assert.equal(chores.length, 1);
  assert.equal(chores[0].kind, "douse_fire");
  assert.equal(getTile(d, chores[0].sourceX!, chores[0].sourceZ!)!.ground, "water", "bucket filled at the pond");
  assert.equal(act(d, { type: "douse_fire", x: 12, z: 12 }).ok || getTile(d, 12, 12)!.onFire === true, false, "nothing burning there");
  const doused = act(d, { type: "douse_fire", x: fire.x, z: fire.z });
  assert.ok(doused.ok, doused.message);
  assert.equal(doused.sound, "water");
  assert.ok(!fire.onFire && fire.moisture >= 0.5);
  assert.equal(d.clock.brushfire, undefined);
  // A misting sprinkler auto-extinguishes once ditch-fed.
  fire = cropsMod.sparkEmber(d, T0)!;
  assert.ok(fire);
  const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => getTile(d, fire.x + dx, fire.z + dz)!).find((n) => n && !n.structure && !n.crop && n.ground !== "water")!;
  assert.ok(act(d, { type: "place_machinery", x: spot.x, z: spot.z, machineryId: "sprinkler" }).ok);
  const feed = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dz]) => getTile(d, spot.x + dx, spot.z + dz))
    .find((n) => n && n !== fire && !n.structure && n.ground !== "water")!;
  Object.assign(feed, { hasDitch: true, ditchWet: true, ditchClogged: false });
  assert.ok(cropsMod.tickWeatherHazards(d, 0.5, T0 + 1000).embersDoused >= 1);
  assert.ok(!fire.onFire, "sprinkler misted it out");
  // A wet irrigation ditch nearby quenches it.
  const e = dryLab();
  e.farmers = [];
  const f2 = cropsMod.sparkEmber(e, T0)!;
  Object.assign(getTile(e, f2.x + 1, f2.z) ?? getTile(e, f2.x - 1, f2.z)!, { hasDitch: true, ditchWet: true, ditchClogged: false });
  cropsMod.tickWeatherHazards(e, 0.5, T0 + 1000);
  assert.ok(!f2.onFire, "wet ditch quenched it");
  // Rain quenches every ember.
  const r = dryLab();
  r.farmers = [];
  const f3 = cropsMod.sparkEmber(r, T0)!;
  r.clock.weather = "rain";
  cropsMod.tickWeatherHazards(r, 0.5, T0 + 1000);
  assert.ok(!f3.onFire);
  // The crew bucket brigade handles embers on its own (also while you're away).
  const c = dryLab();
  assert.ok(act(c, { type: "set_season_debug", season: "spring" }).ok);
  c.clock.weather = "sunny";
  cropsMod.sparkEmber(c, T0);
  let now = T0;
  for (let k = 0; k < 900 && c.tiles.some((t) => t.onFire); k++) {
    now += 1000;
    cropsMod.tickWeatherHazards(c, 1, now);
  }
  assert.ok(!c.tiles.some((t) => t.onFire), "embers never linger forever");
  assert.equal(c.clock.brushfire, undefined);
  assert.ok(c.recentEvents.some((ev) => ev.id.startsWith("douse-") || ev.id.startsWith("brushfire-")));
  runFor(s, 20, T0 + 300_000, 0.5);
  assertSane(s);
});

/** Current world event type (read through a function so TS doesn't narrow after `activeEvent = null`). */
const eventType = (st: FarmState) => st.activeEvent?.type;

test("Rainbow skies & the Double Rainbow world event (brighter than the Sunbreak Rainbow)", () => {
  const s = wxLab("rainbow", "spring");
  const bed = getTile(s, 12, 24)!;
  plantCrop(bed, "turnip");
  assert.ok(cropsMod.computeCropEnvironment(s, bed, T0).factors.includes("Rainbow Glow"));
  // A flood clearing into a rainbow sky always doubles up.
  s.activeEvent = null;
  eventsMod.tickWorldEvents(s, "flood", 0.1, T0);
  assert.equal(eventType(s), "double_rainbow");
  assert.ok(catalog.FARM_EVENTS_CATALOG.double_rainbow, "event catalog entry");
  const env = cropsMod.computeCropEnvironment(s, bed, T0 + 1000);
  assert.ok(env.factors.includes("Double Rainbow"));
  assert.ok(eventsMod.DOUBLE_RAINBOW_CROP_GROWTH > eventsMod.RAINBOW_CROP_GROWTH, "brighter than rainbow_bloom");
  assert.ok(eventsMod.eventFishGrowthMultiplier(s, T0 + 1000) >= eventsMod.DOUBLE_RAINBOW_FISH_GROWTH);
  assert.ok(eventsMod.isRainbowEventActive(s, T0 + 1000));
  // The crew & herd beam under it.
  const crew = s.farmers[0];
  crew.mood = 50;
  runFor(s, 20, T0 + 1000, 0.5);
  assert.ok(crew.mood! > 50);
  // The last flood puddle soaking away can crown the meadow with a Double Rainbow.
  let crowned = false;
  for (let i = 0; i < 30 && !crowned; i++) {
    const r = wxLab("sunny", "spring");
    r.activeEvent = null;
    eventsMod.tickWorldEvents(r, "sunny", 0.1, T0 + i * 7919, { floodReceded: true });
    crowned = eventType(r) === "double_rainbow";
  }
  assert.ok(crowned);
  // Plain rain clearing to a rainbow sky paints a rainbow (single or double).
  const p = wxLab("rainbow", "spring");
  p.activeEvent = null;
  eventsMod.tickWorldEvents(p, "rain", 0.1, T0);
  assert.ok(eventType(p) === "rainbow_bloom" || eventType(p) === "double_rainbow");
});

test("new livestock: buy pig / goat / goose / horse with their own sounds, products & behaviours", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const expected = { pig: "truffle", goat: "goat_milk", goose: "goose_egg" } as const;
  for (const species of ["pig", "goat", "goose", "horse"] as const) {
    const r = act(s, { type: "buy_animal", species, x: 21, z: 18 });
    assert.ok(r.ok, r.message);
    assert.equal(r.sound, species);
    assert.equal(r.coinsDelta, -catalog.ANIMAL_CATALOG[species].buyPrice);
  }
  for (const [species, product] of Object.entries(expected) as Array<[keyof typeof expected, (typeof expected)[keyof typeof expected]]>) {
    const a = s.animals.find((x) => x.species === species)!;
    assert.ok(a.enclosed, `${species} settled into the pen`);
    assert.ok(engine.speciesHasProduct(species));
    a.productReady = true;
    const before = s.inventory.harvest[product] ?? 0;
    const res = act(s, { type: "interact_animal", animalId: a.id });
    assert.ok(res.ok, res.message);
    assert.match(res.message!, new RegExp(catalog.ANIMAL_CATALOG[species].productName!));
    assert.equal(s.inventory.harvest[product], before + 1, `${product} into the Warehouse`);
    assert.ok(catalog.HARVEST_ITEMS[product], `${product} is a market item`);
    const sold = act(s, { type: "sell_harvest", itemId: product, quantity: 1 });
    assert.ok(sold.ok, sold.message);
  }
  // Natural production: a fed, happy goose lays within a few minutes.
  const goose = s.animals.find((x) => x.species === "goose")!;
  goose.productReady = false;
  goose.productProgress = 0;
  let now = T0;
  for (let i = 0; i < 60 && !goose.productReady; i++) {
    goose.hunger = 90;
    now = runFor(s, 10, now, 1);
  }
  assert.ok(goose.productReady, "the goose laid a Large Goose Egg");
  // Behaviours: pigs root, geese honk, horses prance.
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    for (const a of s.animals) {
      a.hunger = 90;
      seen.add(`${a.species}:${a.state}`);
    }
    s.clock.timeOfDay = 0.5;
    s.clock.weather = "sunny";
    now = runFor(s, 5, now, 0.5);
  }
  assert.ok(seen.has("pig:rooting"), "pigs root for truffles");
  assert.ok(seen.has("goose:honking"), "geese honk");
  assert.ok(seen.has("horse:prancing"), "the Clydesdale prances");
  // Geese swim like ducks.
  const water = s.tiles.find((t) => t.ground === "water" && t.enclosureId === null && s.unlockedParcels.includes(t.parcelId))!;
  const loose = { ...goose, enclosureId: null };
  assert.ok(animalsMod.canAnimalOccupy(s, loose, water.x, water.z));
  assert.ok(!animalsMod.canAnimalOccupy(s, { ...loose, species: "pig" }, water.x, water.z), "pigs stay on the bank");
  // Babies inherit lineage like everyone else.
  assert.equal(catalog.BABY_LABELS.goose, "Gosling");
  assert.ok(animalsMod.fittingTraits("goat").length > 0);
  assertSane(s);
});

test("guard geese honk crows off fields & shoo foxes; goats tidy hedgerows; pigs compost soil", () => {
  const s = ecoLab();
  const r = act(s, { type: "buy_animal", species: "goose", x: 12, z: 20 });
  assert.ok(r.ok, r.message);
  const goose = s.animals.find((a) => a.species === "goose")!;
  goose.x = 12.5;
  goose.z = 20.5;
  const bed = getTile(s, 13, 21)!;
  plantCrop(bed, "wheat", 0.7);
  bed.pest = { type: "crow", spawnedAt: T0, severity: 0.5 };
  assert.ok(cropsMod.isGooseGuarded(s, 13, 21));
  assert.equal(animalsMod.honkAwayCrows(s, goose, T0), 1);
  assert.equal(bed.pest, null, "crow chased off");
  // Foxes scamper from a guard goose.
  s.wildlife = [{ id: "fox-1", species: "fox", x: 13.5, z: 21.5, facing: 1, state: "idle", stateTimer: 5, variantSeed: 0.3 }];
  s.companions = [];
  engine.tickWildlife(s, 0.2, T0 + 500);
  assert.equal(s.wildlife.find((w) => w.id === "fox-1")?.state ?? "flee", "flee");
  // Goats nibble overgrown hedgerows tidy.
  assert.ok(act(s, { type: "buy_animal", species: "goat", x: 15, z: 25 }).ok);
  const goat = s.animals.find((a) => a.species === "goat")!;
  goat.x = 15.5;
  goat.z = 25.5;
  const hedge = getTile(s, 16, 25)!;
  hedge.structure = { type: "hedgerow", overgrown: true } as never;
  assert.ok(animalsMod.tidyHedgerows(s, goat, animalsMod.GOAT_TIDY_SECONDS, T0));
  assert.equal((hedge.structure as { overgrown?: boolean }).overgrown, false);
  // Happy pigs compost nearby soil (Pasture Compost).
  assert.ok(act(s, { type: "buy_animal", species: "pig", x: 9, z: 26 }).ok);
  const pig = s.animals.find((a) => a.species === "pig")!;
  pig.happiness = 90;
  assert.ok(cropsMod.collectPastureAnimals(s).some(([x, z]) => x === Math.floor(pig.x) && z === Math.floor(pig.z)));
});

test("Clydesdale horse: no market product, but lifts nearby crew morale & work speed and shines at the fair", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  assert.equal(catalog.ANIMAL_CATALOG.horse.productId, undefined);
  assert.equal(engine.speciesHasProduct("horse"), false);
  const farmer = s.farmers[0];
  farmer.x = 21.5;
  farmer.z = 14.5;
  const base = engine.farmerWorkSpeedMultiplier(farmer, "crops", s, T0);
  assert.ok(act(s, { type: "buy_animal", species: "horse", x: 21, z: 17 }).ok);
  const horse = s.animals.find((a) => a.species === "horse")!;
  assert.ok(progressionMod.isNearMoraleHorse(s, farmer));
  const boosted = engine.farmerWorkSpeedMultiplier(farmer, "crops", s, T0);
  assert.ok(Math.abs(boosted / base - (1 + progressionMod.HORSE_MORALE_SPEED)) < 1e-9, `+8% work speed (${base} → ${boosted})`);
  // The live crew-buff path (used by the farmer controller without state) agrees.
  progressionMod.refreshCrewBuffs(s, T0);
  assert.ok(Math.abs(engine.farmerWorkSpeedMultiplier(farmer, "crops") - boosted) < 1e-9);
  // Far away, no buff.
  farmer.x = 10.5;
  farmer.z = 25.5;
  assert.ok(!progressionMod.isNearMoraleHorse(s, farmer));
  // Crew mood drifts higher beside the horse.
  farmer.x = 21.5;
  farmer.z = 14.5;
  farmer.mood = 62;
  s.activeEvent = null;
  progressionMod.tickProgression(s, 60, T0 + 60_000, 0);
  assert.ok(farmer.mood > 62, "happier crew");
  // No product ever accrues; petting works without a harvest.
  runFor(s, 120, T0, 1);
  assert.equal(horse.productReady, false);
  assert.equal(horse.productProgress, 0);
  const pet = act(s, { type: "interact_animal", animalId: horse.id });
  assert.ok(pet.ok, pet.message);
  assert.equal(pet.sound, "horse");
  assert.doesNotMatch(pet.message!, /Collected/);
  // County Fair show-stopper.
  const cow = s.animals.find((a) => a.species === "cow")!;
  const twin = { ...cow, species: "horse" as const, traits: cow.traits, generation: cow.generation, happiness: cow.happiness, isBaby: false };
  assert.equal(progressionMod.scoreAnimalEntry(twin, 0.5) - progressionMod.scoreAnimalEntry({ ...cow, isBaby: false }, 0.5), progressionMod.HORSE_SHOW_BONUS);
  assertSane(s);
});

test("new crops: plant & harvest sweet corn, lavender, blueberry, potato, honeydew & cherry trees", () => {
  const s = ecoLab();
  const crops = ["sweet_corn", "lavender", "blueberry", "potato", "honeydew", "cherry_tree"] as const;
  crops.forEach((id, i) => {
    s.inventory.seeds[id] = 1;
    const t = getTile(s, 9 + i, 26)!;
    t.ground = "soil";
    t.moisture = 0.8;
    const p = act(s, { type: "plant", x: t.x, z: t.z, cropId: id });
    assert.ok(p.ok, p.message);
    assert.equal(t.crop!.id, id);
  });
  // Everything grows in the living environment.
  const growthBefore = crops.map((_, i) => getTile(s, 9 + i, 26)!.crop!.growth);
  runFor(s, 60, T0, 1);
  crops.forEach((_, i) => assert.ok(getTile(s, 9 + i, 26)!.crop!.growth > growthBefore[i]));
  crops.forEach((id, i) => {
    const t = getTile(s, 9 + i, 26)!;
    t.crop!.growth = 1;
    t.crop!.quality = "common";
    const before = (s.inventory.harvest[id] ?? 0) + (s.farmers[0].carrying?.kind === "harvest" && s.farmers[0].carrying.itemId === id ? s.farmers[0].carrying.quantity : 0);
    const h = act(s, { type: "harvest", x: t.x, z: t.z });
    assert.ok(h.ok, h.message);
    const def = catalog.CROP_CATALOG[id];
    const gained = s.inventory.harvest[id] - before;
    assert.ok(gained >= def.yieldMin && gained <= def.yieldMax, `${id} +${gained}`);
    if (def.regrows) assert.ok(t.crop && t.crop.growth < 1, `${id} regrows`);
    else assert.equal(t.crop, null);
  });
  // Cherry trees are orchard trees; blueberries & cherries make jam; goat milk makes cheese.
  assert.ok(catalog.CROP_CATALOG.cherry_tree.isTree);
  assert.equal(progressionMod.workshopForInput("blueberry"), "preserves_kitchen");
  assert.equal(progressionMod.workshopForInput("cherry_tree"), "preserves_kitchen");
  assert.equal(progressionMod.workshopForInput("goat_milk"), "creamery");
  // Sweet corn & potatoes grind into feed; sweet corn mills into flour like wheat.
  s.inventory.harvest.sweet_corn = 2;
  s.inventory.harvest.potato = 1;
  const feed = s.inventory.feed;
  assert.ok(act(s, { type: "craft_feed", cropId: "sweet_corn" }).ok);
  assert.ok(act(s, { type: "craft_feed", cropId: "potato" }).ok);
  assert.equal(s.inventory.feed, feed + 2 * engine.FEED_PER_CRAFTED_CROP);
  s.inventory.harvest.wheat = 0;
  const pick = act(s, { type: "pickup_wheat_for_mill", farmerId: ROWAN });
  assert.ok(pick.ok, pick.message);
  assert.match(pick.message!, /sweet corn/);
  assert.equal(s.inventory.harvest.sweet_corn, 0);
});

test("giant honeydew can swell into a Giant Prize Melon (×3 Heirloom harvest)", () => {
  const s = ecoLab();
  assert.ok(catalog.CROP_CATALOG.honeydew.canGrowGiant);
  let giant: Tile | null = null;
  for (let i = 0; i < 40 && !giant; i++) {
    const t = getTile(s, 8 + (i % 10), 16 + Math.floor(i / 10))!;
    plantCrop(t, "honeydew", 1);
    t.crop!.plantedAt = T0 + i * 1000;
    cropsMod.finalizeRipeCrop(s, t, t.crop!, cropsMod.GIANT_ENV_THRESHOLD + 1, T0);
    if (t.crop!.isGiant) giant = t;
  }
  assert.ok(giant, "a giant honeydew grew");
  assert.equal(giant!.crop!.quality, "heirloom");
  const before = s.inventory.quality?.honeydew?.heirloom ?? 0;
  const h = act(s, { type: "harvest", x: giant!.x, z: giant!.z });
  assert.ok(h.ok, h.message);
  const gained = (s.inventory.quality?.honeydew?.heirloom ?? 0) - before;
  const def = catalog.CROP_CATALOG.honeydew;
  assert.ok(gained >= def.yieldMin * 3 && gained <= def.yieldMax * 3, `giant melon ×3 (${gained})`);
});

test("lavender beside a Cedar Apiary makes Lavender honey (and calms nearby livestock)", () => {
  const s = ecoLab();
  assert.ok(act(s, { type: "place_machinery", x: 10, z: 20, machineryId: "beehive" }).ok);
  const lav = getTile(s, 12, 21)!;
  plantCrop(lav, "lavender", 0.8);
  const scan = cropsMod.scanHiveBlooms(s, 10, 20);
  assert.equal(scan.lavender, true);
  assert.equal(cropsMod.honeyVarietyFor(scan), "lavender");
  // Lavender is the top variety even next to sunflowers.
  assert.equal(cropsMod.honeyVarietyFor({ ...scan, sunflower: true }), "lavender");
  const hive = getTile(s, 10, 20)!.structure!;
  hive.honeyProgress = 1;
  const res = act(s, { type: "collect_honey", x: 10, z: 20 });
  assert.ok(res.ok, res.message);
  assert.match(res.message!, /Lavender Honey/);
  assert.equal(hive.honeyVariety, "lavender");
  // Lavender is a pollinator for nearby beds.
  const bed = getTile(s, 14, 22)!;
  plantCrop(bed, "turnip");
  const far = ecoLab();
  const lav2 = getTile(far, 15, 22)!;
  plantCrop(lav2, "lavender", 0.8);
  const b2 = getTile(far, 13, 22)!;
  plantCrop(b2, "turnip");
  assert.ok(cropsMod.computeCropEnvironment(far, b2, T0).factors.includes("Pollinators"));
});

test("weather-wave state round-trips through JSON & legacy saves gain new seeds/products", () => {
  const s = wxLab("flood", "spring");
  runFor(s, 60, T0, 0.5);
  const copy = JSON.parse(JSON.stringify(s)) as FarmState;
  assert.equal(JSON.stringify(copy), JSON.stringify(s));
  runFor(copy, 20, T0 + 60_000, 0.5);
  assertSane(copy);
  const legacy = JSON.parse(JSON.stringify(createInitialFarmState(T0))) as FarmState;
  delete (legacy.inventory.seeds as Partial<Record<string, number>>).honeydew;
  delete (legacy.inventory.harvest as Partial<Record<string, number>>).goat_milk;
  ensureFarmStateUpgraded(legacy);
  assert.equal(legacy.inventory.seeds.honeydew, 0);
  assert.equal(legacy.inventory.harvest.goat_milk, 0);
  // Offline catch-up across a stormy summer stays sane.
  const off = createInitialFarmState(T0);
  assert.ok(act(off, { type: "set_season_debug", season: "summer" }).ok);
  off.lastSimulatedAt = T0;
  simulateOfflineElapsed(off, T0 + 6 * 3600_000);
  assertSane(off);
  assert.ok(off.tiles.filter((t) => t.onFire).length <= cropsMod.MAX_ACTIVE_FIRES);
});

console.log("\nDig pond & landfill");

test("dig_pond scoops a sunken water tile; fill_pond restores meadow (and needs fish cleared)", () => {
  const s = createInitialFarmState(T0);
  s.coins = 500;
  // Find an unlocked dry grass tile away from starter structures.
  const spot = s.tiles.find(
    (t) =>
      t.parcelId === "homestead" &&
      t.ground === "grass" &&
      !t.structure &&
      !t.crop &&
      !t.hasDitch &&
      t.enclosureId === null
  );
  assert.ok(spot, "need a clear grass tile");
  const { x, z } = spot!;
  const ground = spot!.elevation;
  const dig = act(s, { type: "dig_pond", x, z });
  assert.ok(dig.ok, dig.message);
  const nextToPond = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => getTile(s, x + dx, z + dz)?.ground === "water");
  const pond = getTile(s, x, z)!;
  assert.equal(pond.ground, "water");
  assert.ok(pond.elevation <= ground && (ground === 0 || pond.elevation < ground), `a dug pond sits below its ground (${pond.elevation} vs ${ground})`);
  if (!nextToPond && ground > engine.POND_MIN_ELEVATION + engine.POND_DIG_DEPTH) {
    assert.ok(Math.abs(pond.elevation - (ground - engine.POND_DIG_DEPTH)) < 1e-9);
  }
  assert.equal(act(s, { type: "dig_pond", x, z }).ok, false, "already water");
  // A fish in the tile blocks landfill until removed.
  pond.fish = { species: "carp", stockedAt: T0, growth: 1, fedBoost: 0, variantSeed: 0.4 };
  assert.equal(act(s, { type: "fill_pond", x, z }).ok, false, "fish blocks landfill");
  pond.fish = null;
  const fill = act(s, { type: "fill_pond", x, z });
  assert.ok(fill.ok, fill.message);
  const land = getTile(s, x, z)!;
  assert.equal(land.ground, "grass");
  assert.ok(land.elevation > 0.05);
});

console.log("\nSim sanity pass — tractor drivers, swath heading, hillside ponds, hand watering");

/** Tractor placed at (14,22) and boarded by a freshly hired second farmer. */
function crewDriverFarm(): { s: FarmState; clara: FarmState["farmers"][number] } {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  act(s, { type: "buy_machinery", machineryId: "tractor" });
  assert.ok(act(s, { type: "place_machinery", x: 14, z: 22, machineryId: "tractor" }).ok);
  act(s, { type: "hire_farmer" });
  const clara = s.farmers[1];
  assert.ok(act(s, { type: "operate_machine", x: 14, z: 22, farmerId: clara.id }).ok);
  assert.equal(clara.ridingTractor, true);
  assert.equal(s.player.ridingTractor, false);
  return { s, clara };
}

test("till: a non-lead driver gets the tractor swath and implements via farmerId", () => {
  const { s, clara } = crewDriverFarm();
  assert.ok(act(s, { type: "buy_implement", implementId: "plow" }).ok);
  for (const x of [9, 10, 11]) {
    bare(s, x, 25).fertility = 0.75;
    getTile(s, x, 25)!.plannedCrop = "anything";
  }
  clara.x = 30;
  clara.z = 30; // far away → legacy east–west strip
  const t = act(s, { type: "till", x: 10, z: 25, farmerId: clara.id });
  assert.ok(t.ok && /Tractor tilled 3 rows/.test(t.message!) && /Plow/.test(t.message!), t.message);
  for (const x of [9, 10, 11]) {
    assert.equal(getTile(s, x, 25)!.ground, "soil");
    assert.ok(Math.abs(getTile(s, x, 25)!.fertility! - 0.83) < 1e-9, `plowed ${x}`);
  }
  assert.equal(clara.hitchedImplement, "plow", "implement hitched to the actual driver");
  // The walking head farmer (no farmerId → lead) still tills a single tile with no plow.
  for (const x of [9, 10, 11]) bare(s, x, 23).fertility = 0.75;
  const w = act(s, { type: "till", x: 10, z: 23 });
  assert.ok(w.ok);
  assert.equal(getTile(s, 9, 23)!.ground, "grass");
  assert.equal(getTile(s, 11, 23)!.ground, "grass");
  assert.equal(getTile(s, 10, 23)!.fertility, 0.75);
});

test("tractor swath lies across the direction of travel", () => {
  assert.deepEqual(engine.tractorSwath(false, 10, 10, { x: 9.5, z: 10.5 }), []);
  // Rolling in from the west (along x) → north–south implement bar.
  assert.deepEqual(engine.tractorSwath(true, 10, 10, { x: 9.4, z: 10.5 }), [[10, 9], [10, 11]]);
  // Rolling in from the north (along z) → east–west bar.
  assert.deepEqual(engine.tractorSwath(true, 10, 10, { x: 10.5, z: 9.3 }), [[9, 10], [11, 10]]);
  // No usable heading (parked on the tile, or far off) → legacy east–west strip.
  assert.deepEqual(engine.tractorSwath(true, 10, 10, { x: 10.5, z: 10.5 }), [[9, 10], [11, 10]]);
  assert.deepEqual(engine.tractorSwath(true, 10, 10), [[9, 10], [11, 10]]);

  const { s, clara } = crewDriverFarm();
  for (let x = 9; x <= 11; x++) for (let z = 24; z <= 26; z++) bare(s, x, z).plannedCrop = "anything";
  clara.x = 9.3; // just west of (10,25), driving east
  clara.z = 25.5;
  assert.ok(act(s, { type: "till", x: 10, z: 25, farmerId: clara.id }).ok);
  assert.equal(getTile(s, 10, 24)!.ground, "soil");
  assert.equal(getTile(s, 10, 26)!.ground, "soil");
  assert.equal(getTile(s, 9, 25)!.ground, "grass", "nothing tilled behind the tractor");
  assert.equal(getTile(s, 11, 25)!.ground, "grass", "nothing tilled ahead of the tractor");
  // Crew harvest follows the same heading.
  for (const z of [24, 25, 26]) {
    getTile(s, 10, z)!.crop = { id: "turnip", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  }
  assert.ok(act(s, { type: "harvest", x: 10, z: 25, farmerId: clara.id }).ok);
  for (const z of [24, 25, 26]) assert.equal(getTile(s, 10, z)!.crop, null, `harvested 10,${z}`);
});

test("tractor plant sows the swath, one seed per bed, while seed lasts", () => {
  const { s, clara } = crewDriverFarm();
  for (const x of [9, 10, 11]) bare(s, x, 25, "soil").moisture = 0.2;
  bare(s, 13, 25, "soil");
  clara.x = 30;
  clara.z = 30;
  s.inventory.seeds.turnip = 10;
  const p = act(s, { type: "plant", x: 10, z: 25, cropId: "turnip", farmerId: clara.id });
  assert.ok(p.ok && /3 rows of /.test(p.message!), p.message);
  for (const x of [9, 10, 11]) assert.equal(getTile(s, x, 25)!.crop?.id, "turnip", `sown ${x}`);
  assert.equal(s.inventory.seeds.turnip, 7);
  // Seed Drill moistens every furrow in the swath.
  assert.ok(act(s, { type: "buy_implement", implementId: "seed_drill" }).ok);
  for (const x of [9, 10, 11]) bare(s, x, 21, "soil").moisture = 0.2;
  getTile(s, 11, 21)!.crop = { id: "carrot", plantedAt: T0, growth: 0.2, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  s.inventory.seeds.turnip = 2;
  const d = act(s, { type: "plant", x: 10, z: 21, cropId: "turnip", farmerId: clara.id });
  assert.ok(d.ok && /Seed Drill sowed 2 rows/.test(d.message!), d.message);
  assert.equal(getTile(s, 9, 21)!.moisture, cropsMod.SEED_DRILL_MOISTURE);
  assert.equal(getTile(s, 11, 21)!.crop?.id, "carrot", "occupied beds are skipped");
  assert.equal(s.inventory.seeds.turnip, 0);
  assert.equal(clara.hitchedImplement, "seed_drill");
  // Running out mid-swath stops cleanly.
  for (const x of [9, 10, 11]) bare(s, x, 23, "soil");
  s.inventory.seeds.turnip = 1;
  assert.ok(act(s, { type: "plant", x: 10, z: 23, cropId: "turnip", farmerId: clara.id }).ok);
  assert.equal(getTile(s, 9, 23)!.crop, null);
  assert.equal(getTile(s, 11, 23)!.crop, null);
  assert.equal(s.inventory.seeds.turnip, 0);
  // On foot, planting stays single-tile.
  for (const x of [9, 10, 11]) bare(s, x, 19, "soil");
  s.inventory.seeds.turnip = 5;
  assert.ok(act(s, { type: "plant", x: 10, z: 19, cropId: "turnip" }).ok);
  assert.equal(getTile(s, 9, 19)!.crop, null);
  assert.equal(s.inventory.seeds.turnip, 4);
});

test("dig_pond: a hillside dugout sits just below its slope; extending a pond joins its level", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  s.animals = [];
  for (let x = 9; x <= 13; x++) for (let z = 24; z <= 26; z++) {
    const t = bare(s, x, z, "grass", 0.5);
    t.hasDitch = false;
  }
  const hill = act(s, { type: "dig_pond", x: 10, z: 25 });
  assert.ok(hill.ok && /hillside/i.test(hill.message!), hill.message);
  const pond = getTile(s, 10, 25)!;
  assert.ok(Math.abs(pond.elevation - (0.5 - engine.POND_DIG_DEPTH)) < 1e-9, `hill pond level ${pond.elevation}`);
  // Extending it keeps one connected surface.
  const ext = act(s, { type: "dig_pond", x: 9, z: 25 });
  assert.ok(ext.ok && /Extended the pond/.test(ext.message!), ext.message);
  assert.equal(getTile(s, 9, 25)!.elevation, pond.elevation);
  // Valley-floor digs never sink below the water table.
  bare(s, 12, 20, "grass", 0.1);
  assert.ok(act(s, { type: "dig_pond", x: 12, z: 20 }).ok);
  assert.equal(getTile(s, 12, 20)!.elevation, engine.POND_MIN_ELEVATION);
  // Shoreline intake still works: a ditch on the bank fills and runs downhill, not uphill.
  assert.ok(act(s, { type: "dig_ditch", x: 11, z: 25 }).ok);
  assert.equal(getTile(s, 11, 25)!.ditchWet, true, "bank ditch draws from the hillside pond");
  getTile(s, 12, 25)!.elevation = 0.7;
  assert.ok(act(s, { type: "dig_ditch", x: 12, z: 25 }).ok);
  assert.equal(getTile(s, 12, 25)!.ditchWet, false, "water won't climb a steep rise");
  // Hand-watering a bed beside the wet ditch soaks it fully; an unirrigated bed only to 0.78.
  const fed = bare(s, 11, 24, "soil");
  fed.moisture = 0.2;
  assert.ok(act(s, { type: "water", x: 11, z: 24 }).ok);
  assert.equal(fed.moisture, engine.DITCH_FED_WATER_MOISTURE);
  const dry = bare(s, 13, 26, "soil");
  dry.moisture = 0.2;
  assert.ok(act(s, { type: "water", x: 13, z: 26 }).ok);
  assert.equal(dry.moisture, engine.HAND_WATER_MOISTURE);
  // Watering never dries out a bed that rain already soaked.
  dry.moisture = 0.9;
  assert.ok(act(s, { type: "water", x: 13, z: 26 }).ok);
  assert.equal(dry.moisture, 0.9);
  // auto_interact doesn't keep re-watering a can-soaked crop.
  dry.moisture = engine.HAND_WATER_MOISTURE;
  dry.crop = { id: "turnip", plantedAt: T0, growth: 0.3, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
  const ai = act(s, { type: "auto_interact", x: 13, z: 26 });
  assert.ok(ai.ok && /growing happily/.test(ai.message!), ai.message);
});

/* ---------------------------------------------------------------- */
console.log("\nLiving world wave — sex, wages, ditches, merchant walk, thrills, trees, dog hops");

test("animal sex: starter herd, males never milk, balanced purchases, legacy upgrade", () => {
  const s = createInitialFarmState(T0);
  const by = (n: string) => s.animals.find((a) => a.name === n)!;
  assert.equal(by("Clover").sex, "female", "Clover the dairy cow");
  assert.equal(by("Woolly").sex, "female");
  assert.equal(by("Pippin").sex, "male", "the sheep are a breeding pair");
  assert.ok(s.animals.every((a) => a.sex === "male" || a.sex === "female"));

  // A bull never gains milk progress; the cow next to him does.
  const bull = structuredClone(by("Clover"));
  bull.id = "animal-bull";
  bull.name = "Ferdinand";
  bull.sex = "male";
  bull.productProgress = 0.99;
  s.animals.push(bull);
  const clover = by("Clover");
  clover.productProgress = 0.2;
  clover.productReady = false;
  runFor(s, 30, T0, 0.5);
  assert.equal(bull.productReady, false, "males never fill a milk pail");
  assert.equal(bull.productProgress, 0);
  assert.ok(clover.productProgress > 0.2 || clover.productReady, "the cow still milks");
  bull.productReady = true; // even a corrupted save can't collect milk from a bull
  const milk = s.inventory.harvest.milk;
  act(s, { type: "interact_animal", animalId: bull.id }, T0 + 40_000);
  assert.equal(s.inventory.harvest.milk, milk, "no milk from a male cow");
  assert.equal(animalsMod.canAnimalGiveProduct(bull), false);
  // Eggs, wool & truffles come from either sex.
  const ram = by("Pippin");
  assert.equal(animalsMod.canAnimalGiveProduct(ram), true, "rams still grow wool");

  // Purchases balance the herd; a farm's first cow is always a milker.
  const shop = createInitialFarmState(T0);
  shop.coins = 5000;
  shop.animals = shop.animals.filter((a) => a.species !== "cow");
  assert.ok(act(shop, { type: "buy_animal", species: "cow" }).ok);
  assert.equal(shop.animals[shop.animals.length - 1].sex, "female", "first cow milks");
  assert.ok(act(shop, { type: "buy_animal", species: "cow" }).ok);
  assert.equal(shop.animals[shop.animals.length - 1].sex, "male", "second cow balances the herd");
  assert.ok(act(shop, { type: "buy_animal", species: "goat", x: 15, z: 25 }).ok);
  assert.equal(shop.animals[shop.animals.length - 1].sex, "female", "first goat milks");

  // Legacy saves: starter names keep their sexes, others alternate female → male per species.
  const old = createInitialFarmState(T0);
  const extra = structuredClone(old.animals.find((a) => a.name === "Clover")!);
  extra.id = "animal-extra";
  extra.name = "Bessie";
  extra.productReady = true;
  old.animals.push(extra);
  for (const a of old.animals) delete a.sex;
  ensureFarmStateUpgraded(old);
  assert.equal(old.animals.find((a) => a.name === "Clover")!.sex, "female");
  assert.equal(old.animals.find((a) => a.name === "Pippin")!.sex, "male");
  assert.equal(extra.sex, "male", "second legacy cow becomes the bull");
  assert.equal(extra.productReady, false, "legacy bull's milk pail is emptied");
  ensureFarmStateUpgraded(old);
  assert.equal(extra.sex, "male", "idempotent");
});

test("births need a mother and a sire; newborns get a sex", () => {
  const ewes = createInitialFarmState(T0);
  ewes.animals.find((a) => a.name === "Pippin")!.sex = "female";
  assert.equal(simulateOfflineElapsed(ewes, T0 + 30 * 60_000).babiesBorn, 0, "two ewes can't breed");

  const s = createInitialFarmState(T0);
  const summary = simulateOfflineElapsed(s, T0 + 30 * 60_000);
  assert.ok(summary.babiesBorn >= 1);
  const lamb = s.animals.find((a) => a.isBaby || a.generation === 2)!;
  assert.ok(lamb.sex === "male" || lamb.sex === "female", "newborn has a sex");
  assert.deepEqual([...lamb.parents!].sort(), ["Pippin", "Woolly"]);
});

test("farmer wages: paydays charge hired hands, missed pay sours mood, 3 misses = walkout", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  const P = catalog.FARMER_PAY_PERIOD_MS;
  assert.ok(act(s, { type: "hire_farmer" }).ok);
  const clara = s.farmers[1];
  const wage = catalog.farmerWageCoins(1);
  assert.equal(clara.nextPaydayAt, T0 + P);
  assert.equal(clara.missedPaydays, 0);
  const rowanAgent = s.farmers[0];

  // Not yet due.
  let r = progressionMod.tickFarmerWages(s, T0 + P - 1);
  assert.equal(r.paid, 0);
  // Payday.
  const coins = s.coins;
  r = progressionMod.tickFarmerWages(s, T0 + P);
  assert.equal(r.paid, wage);
  assert.equal(s.coins, coins - wage);
  assert.equal(clara.nextPaydayAt, T0 + 2 * P);
  assert.equal(s.ledger!.seasonExpenses.crew >= wage, true, "wages land in the ledger");
  assert.equal(rowanAgent.nextPaydayAt, undefined, "Rowan (the owner) is never paid");
  assert.ok(s.recentEvents.some((e) => e.text.startsWith("Payday!")));

  // Broke: missed paydays drop mood, then the hand walks off.
  s.coins = 0;
  clara.mood = 70;
  progressionMod.tickFarmerWages(s, T0 + 2 * P);
  assert.equal(clara.missedPaydays, 1);
  assert.ok(clara.mood! < 70, "unpaid hands get grumpy");
  progressionMod.tickFarmerWages(s, T0 + 3 * P);
  assert.equal(clara.missedPaydays, 2);
  assert.equal(s.farmers.length, 2, "still hanging on");
  clara.carrying = { kind: "feed", quantity: 2 };
  const feed = s.inventory.feed;
  r = progressionMod.tickFarmerWages(s, T0 + 4 * P);
  assert.equal(r.walkedOut.length, 1);
  assert.equal(s.farmers.length, 1, "Clara walked off");
  assert.equal(s.farmers[0].id, ROWAN);
  assert.equal(s.inventory.feed, feed + 2, "her armload was left at the Warehouse");
  assert.ok(s.recentEvents.some((e) => e.tone === "warn" && e.text.includes("walked off the farm")));

  // Rehiring never duplicates a crew member.
  s.coins = 5000;
  assert.ok(act(s, { type: "hire_farmer" }).ok);
  assert.ok(act(s, { type: "hire_farmer" }).ok);
  const names = s.farmers.map((f) => f.name);
  assert.equal(new Set(names).size, names.length, `unique crew ${names}`);
  assert.equal(new Set(s.farmers.map((f) => f.id)).size, s.farmers.length);

  // Paying on time resets the missed count; the engine tick runs paydays too (offline catch-up).
  const live = createInitialFarmState(T0);
  live.coins = 5000;
  act(live, { type: "hire_farmer" });
  const crewBefore = live.ledger!.seasonExpenses.crew;
  simulateOfflineElapsed(live, T0 + 3 * P + 5_000);
  assert.equal(live.ledger!.seasonExpenses.crew - crewBefore, 3 * wage, "three paydays caught up offline");
  assert.equal(live.farmers[1].missedPaydays, 0);
});

test("dig_ditch on a planted bed keeps the crop and waters it", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const bed = bare(s, 20, 24, "soil");
  plantCrop(bed, "carrot", 0.3);
  const crop = bed.crop;
  const r = act(s, { type: "dig_ditch", x: 20, z: 24 });
  assert.ok(r.ok, r.message);
  assert.equal(bed.crop, crop, "crop kept");
  assert.equal(bed.ground, "soil");
  assert.equal(bed.hasDitch, true);
  assert.equal(bed.ditchWet, true, "pond water flows beside the plants");
  assert.ok(engine.isDitchFedTile(s, bed));
  bed.moisture = 0.2;
  cropsMod.tickCropsAndFlora(s, 30, T0 + 30_000);
  assert.ok(bed.moisture > 0.2, `ditch irrigates the planted bed (${bed.moisture})`);
  // Still blocked: duplicate ditch, pond water, structures.
  assert.equal(act(s, { type: "dig_ditch", x: 20, z: 24 }).ok, false);
  assert.equal(act(s, { type: "dig_ditch", x: 22, z: 23 }).ok, false);
  assert.equal(act(s, { type: "dig_ditch", x: 19, z: 17 }).ok, false, "fence");
});

test("dig_ditch can run under a Brass Sprinkler (and sprinklers can sit on a ditch)", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  bare(s, 20, 24, "grass", 0.06);
  assert.ok(act(s, { type: "buy_machinery", machineryId: "sprinkler" }).ok);
  assert.ok(act(s, { type: "place_machinery", x: 20, z: 24, machineryId: "sprinkler" }).ok);
  const pad = getTile(s, 20, 24)!;
  assert.equal(pad.structure?.type, "sprinkler");
  const dug = act(s, { type: "dig_ditch", x: 20, z: 24 });
  assert.ok(dug.ok, dug.message);
  assert.equal(pad.hasDitch, true);
  assert.equal(pad.ditchWet, true);
  assert.equal(pad.structure?.type, "sprinkler", "sprinkler stays put");
  assert.ok(engine.isDitchFedTile(s, pad), "sprinkler on the furrow is ditch-fed");
  assert.ok((dug.message ?? "").includes("Sprinkler"));

  // Reverse order: ditch first, then place the sprinkler on the same shore tile.
  const t = createInitialFarmState(T0);
  t.coins = 2000;
  bare(t, 20, 24, "grass", 0.06);
  assert.ok(act(t, { type: "dig_ditch", x: 20, z: 24 }).ok);
  assert.ok(act(t, { type: "buy_machinery", machineryId: "sprinkler" }).ok);
  assert.ok(act(t, { type: "place_machinery", x: 20, z: 24, machineryId: "sprinkler" }).ok);
  const over = getTile(t, 20, 24)!;
  assert.equal(over.hasDitch, true);
  assert.equal(over.ditchWet, true, "shore ditch stays wet under the sprinkler");
  assert.equal(over.structure?.type, "sprinkler");
  assert.ok(engine.isDitchFedTile(t, over));

  // Other structures still block (fence).
  assert.equal(act(s, { type: "dig_ditch", x: 19, z: 17 }).ok, false, "fence still blocks");
});

test("merchant walk helpers remain for legacy saves but live tick clears carts", () => {
  const s = createInitialFarmState(T0);
  const cart = progressionMod.spawnMerchantCart(s, T0, 7);
  assert.ok(cart);
  assert.equal(s.merchantCart?.id, cart.id);
  progressionMod.tickMerchant(s, T0, T0 + 1000);
  assert.equal(s.merchantCart, null, "retired tick clears leftover carts");
});

test("thrilling events: pest raid & crow flock swarm the beds, fox scare spooks the herd", () => {
  for (const t of ["pest_raid", "fox_scare", "crow_flock"] as const) {
    assert.ok(catalog.FARM_EVENT_TYPES.includes(t), `${t} in catalog`);
    assert.ok(eventsMod.isThrillEvent(t));
  }
  assert.equal(eventsMod.isThrillEvent("market_festival"), false);

  // Pest Raid: a wave of pests at once…
  const raid = ecoLab();
  const beds: Tile[] = [];
  for (let z = 20; z <= 23; z++) for (let x = 10; x <= 12; x++) {
    const t = getTile(raid, x, z)!;
    plantCrop(t, "cabbage", 0.3);
    beds.push(t);
  }
  eventsMod.triggerWorldEvent(raid, "pest_raid", T0);
  assert.equal(raid.activeEvent?.type, "pest_raid");
  const swarm = raid.tiles.filter((t) => t.pest).length;
  assert.ok(swarm >= 6, `raid swarmed ${swarm} beds across the farm`);
  // …and pests keep arriving far faster while it runs.
  const arrivals = (st: FarmState) => {
    let n = 0;
    for (let i = 0; i < 200; i++) {
      for (const t of beds) getTile(st, t.x, t.z)!.pest = null;
      n += cropsMod.tickCropsAndFlora(st, 10, T0 + 1000 + i * 10_000).pestsArrived;
    }
    return n;
  };
  const calm = clone(raid);
  calm.activeEvent = null;
  const surging = clone(raid);
  surging.activeEvent!.endsAt = T0 + 10_000_000;
  const base = arrivals(calm);
  const amped = arrivals(surging);
  assert.ok(base >= 1, `everyday pests still arrive (${base})`);
  assert.ok(amped > base * 2.5, `raid amplifies pest arrivals (${base} → ${amped})`);

  // Crow Flock: crows land on grain & orchard beds.
  const flock = ecoLab();
  const grain: Tile[] = [];
  for (let x = 9; x <= 16; x++) {
    const t = getTile(flock, x, 22)!;
    plantCrop(t, "wheat", 0.3);
    grain.push(t);
  }
  eventsMod.triggerWorldEvent(flock, "crow_flock", T0);
  const crows = flock.tiles.filter((t) => t.pest);
  assert.ok(crows.length >= 4, `${crows.length} crows landed`);
  assert.ok(crows.every((t) => t.pest!.type === "crow" && cropsMod.isCrowBait(t)), "only crows, only on grain / orchard / ripening beds");
  assert.ok(grain.some((t) => t.pest), "the young wheat drew crows");

  // Fox Scare: the herd startles, a fox appears and a pen post may be knocked loose.
  let knocked = 0;
  for (let i = 0; i < 12; i++) {
    const f = createInitialFarmState(T0);
    f.wildlife = [];
    const before = new Map(f.animals.map((a) => [a.id, a.happiness]));
    eventsMod.triggerWorldEvent(f, "fox_scare", T0 + i * 7919);
    for (const a of f.animals) assert.ok(a.happiness <= before.get(a.id)! - eventsMod.FOX_SCARE_STARTLE + 1e-9, `${a.name} startled`);
    assert.ok(f.wildlife!.some((w) => w.species === "fox"), "a red fox prowls near the pen");
    const loose = f.tiles.filter((t) => t.structure?.type === "fence" && t.structure.damaged);
    assert.ok(loose.length <= 1, "never more than one loose post");
    if (loose.length === 1) knocked++;
  }
  assert.ok(knocked >= 3, `fox scares sometimes open an escape gap (${knocked}/12)`);
  // The jumpy herd's mood sinks while the fox prowls.
  const jumpy = createInitialFarmState(T0);
  const calmHerd = createInitialFarmState(T0);
  sunnyNoon(jumpy);
  sunnyNoon(calmHerd);
  eventsMod.triggerWorldEvent(jumpy, "fox_scare", T0);
  for (const a of jumpy.animals) a.happiness = calmHerd.animals.find((b) => b.id === a.id)!.happiness;
  for (const t of jumpy.tiles) if (t.structure?.type === "fence") t.structure.damaged = false;
  jumpy.wildlife = [];
  runFor(jumpy, 60, T0, 0.5);
  runFor(calmHerd, 60, T0, 0.5);
  const avg = (st: FarmState) => st.animals.reduce((n, a) => n + a.happiness, 0) / st.animals.length;
  assert.ok(avg(jumpy) < avg(calmHerd), `jumpy ${avg(jumpy).toFixed(1)} < calm ${avg(calmHerd).toFixed(1)}`);
});

test("world event scheduler occasionally rolls thrilling events", () => {
  const night = new Set<string>();
  const day = new Set<string>();
  for (let i = 0; i < 120; i++) {
    const n = createInitialFarmState(T0);
    n.clock.timeOfDay = 0.95;
    n.nextEventAt = T0;
    eventsMod.tickWorldEvents(n, "sunny", 0.1, T0 + 1000 + i * 104_729);
    night.add(n.activeEvent!.type);
    const d = createInitialFarmState(T0);
    d.clock.timeOfDay = 0.5;
    d.nextEventAt = T0;
    eventsMod.tickWorldEvents(d, "sunny", 0.1, T0 + 1000 + i * 104_729);
    day.add(d.activeEvent!.type);
  }
  assert.ok(night.has("fox_scare"), `night rolls ${[...night]}`);
  assert.ok(day.has("crow_flock") || day.has("pest_raid"), `day rolls ${[...day]}`);
  assert.ok(!day.has("fox_scare"), "foxes prowl at dusk & night");
  assert.ok(!night.has("crow_flock"), "crows roost at night");
  // No beds, no herd → no trouble to roll.
  const empty = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const e = createInitialFarmState(T0);
    for (const t of e.tiles) t.crop = null;
    e.animals = [];
    e.clock.timeOfDay = 0.95;
    e.nextEventAt = T0;
    eventsMod.tickWorldEvents(e, "sunny", 0.1, T0 + 1000 + i * 104_729);
    empty.add(e.activeEvent!.type);
  }
  for (const t of empty) assert.ok(!eventsMod.isThrillEvent(t as never), `no ${t} on an empty farm`);
});

test("wild trees age, can die in a harsh winter blizzard, and stumps crumble away", () => {
  const s = createInitialFarmState(T0);
  for (const t of s.tiles) if (t.structure?.type === "wild_tree") t.structure = null;
  const site = bare(s, 12, 22);
  site.structure = { type: "wild_tree", placedAt: T0, variantSeed: 0.4 };
  // Legacy trees get a maturity on first tick.
  cropsMod.tickCropsAndFlora(s, 1, T0 + 1000);
  const age0 = site.structure!.treeAge!;
  assert.ok(age0 >= 0.35 && age0 <= 0.95, `initial age ${age0}`);
  // Summer: grows older, never dies.
  s.clock.season = "summer";
  s.clock.weather = "storm";
  for (let i = 0; i < 50; i++) cropsMod.tickCropsAndFlora(s, 100, T0 + 2000 + i * 100_000);
  assert.ok(site.structure!.treeAge! > age0, "tree aged");
  assert.ok(!site.structure!.treeDead, "summer storms don't kill trees");
  // A young sapling bends with the snow.
  const sap = bare(s, 14, 22);
  sap.structure = { type: "wild_tree", placedAt: T0, variantSeed: 0.6, treeAge: 0.05 };
  // Harsh winter blizzard: an elder tree eventually dies.
  s.clock.season = "winter";
  s.clock.weather = "blizzard";
  site.structure!.treeAge = 0.95;
  let now = T0 + 10_000_000;
  for (let i = 0; i < 3000 && !site.structure!.treeDead; i++) {
    now += 30_000;
    cropsMod.tickCropsAndFlora(s, 30, now);
  }
  assert.equal(site.structure?.treeDead, true, "the old tree died in the blizzard");
  assert.ok(!sap.structure?.treeDead, "young sapling survived");
  assert.ok(s.recentEvents.some((e) => e.text.includes("harsh winter")));
  // The dead trunk stands a while, then crumbles back to meadow.
  s.clock.weather = "sunny";
  for (let i = 0; i < 3000 && site.structure; i++) {
    now += 30_000;
    cropsMod.tickCropsAndFlora(s, 30, now);
  }
  assert.equal(site.structure, null, "stump crumbled away");
  // A dead tree still clears with demolish like any wild tree.
  const dead = bare(s, 13, 23);
  dead.structure = { type: "wild_tree", placedAt: T0, variantSeed: 0.2, treeAge: 1, treeDead: true };
  assert.ok(act(s, { type: "demolish", x: 13, z: 23 }, now).ok);
  assert.equal(dead.structure, null);
});

test("farm dog hops fences instead of ghosting through rails", () => {
  const s = createInitialFarmState(T0);
  sunnyNoon(s);
  for (const t of s.tiles) t.pest = null;
  const scout = s.companions!.find((c) => c.species === "dog")!;
  s.companions = [scout];
  assert.ok(companionsMod.isCompanionHurdle(s, 19, 17), "pen fence is a hurdle");
  scout.x = 18.5;
  scout.z = 17.5;
  scout.state = "roaming";
  let now = T0;
  let hopped = false;
  let maxHeight = 0;
  for (let i = 0; i < 200 && Math.floor(scout.x) < 20; i++) {
    scout.targetX = 20.5;
    scout.targetZ = 17.5;
    scout.stateTimer = 99;
    now += 50;
    companionsMod.tickCompanions(s, 0.05, now);
    if (Math.floor(scout.x) === 19) {
      assert.ok(companionsMod.isCompanionHopping(scout, now), "airborne over the rail tile");
      hopped = true;
      maxHeight = Math.max(maxHeight, companionsMod.companionHopHeight(scout, now));
    }
  }
  assert.ok(hopped, "crossed the fence tile");
  assert.ok(Math.floor(scout.x) >= 20, "landed inside the pen");
  assert.ok(maxHeight > 0.2, `visible hop arc (${maxHeight.toFixed(2)})`);
  // The hop cue clears after landing.
  for (let i = 0; i < 40; i++) {
    scout.targetX = 21.5;
    scout.targetZ = 17.5;
    scout.stateTimer = 99;
    now += 50;
    companionsMod.tickCompanions(s, 0.05, now);
  }
  assert.equal(companionsMod.isCompanionHopping(scout, now), false);
  assert.notEqual(scout.statusText, companionsMod.COMPANION_HOP_STATUS);
  // Open gates & broken posts are just walked through.
  getTile(s, 19, 17)!.structure!.damaged = true;
  assert.equal(companionsMod.isCompanionHurdle(s, 19, 17), false);
});


/* ------------------------------------------------------------------ */
/* Fun polish wave — challenge & aliveness                             */
/* ------------------------------------------------------------------ */
console.log("\nFun polish wave — thriving thrills, wage stress, neglect, crew urgency");

const controllerMod: typeof import("../../controls/playerController") = await import("../../controls/playerController");

function plantBeds(s: FarmState, n: number, id: import("../../lib/types").CropId = "cabbage", growth = 0.3): Tile[] {
  const out: Tile[] = [];
  for (let z = 16; z <= 27 && out.length < n; z++) {
    for (let x = 8; x <= 17 && out.length < n; x++) {
      const t = getTile(s, x, z)!;
      plantCrop(t, id, growth);
      out.push(t);
    }
  }
  return out;
}

test("thriving farms draw thrills more often and sharper; empty farms still never do", () => {
  const modest = ecoLab();
  for (const t of modest.tiles) t.crop = null;
  plantBeds(modest, 4);
  const rich = ecoLab();
  for (const t of rich.tiles) t.crop = null;
  plantBeds(rich, eventsMod.THRIVING_BEDS + 4);
  const pm = eventsMod.farmThrillPressure(modest);
  const pr = eventsMod.farmThrillPressure(rich);
  assert.equal(pm.bedsThriving, false);
  assert.equal(pr.bedsThriving, true);
  const wm = eventsMod.thrillEventWeight(modest, "pest_raid");
  const wr = eventsMod.thrillEventWeight(rich, "pest_raid");
  assert.ok(wm > 0, "a modest farm can still be raided");
  assert.ok(Math.abs(wr / wm - eventsMod.THRIVING_THRILL_WEIGHT_MULT) < 1e-9, `weight ${wm} → ${wr}`);
  // Winter still shelters beds from raids, however rich.
  const winter = clone(rich);
  winter.clock.season = "winter";
  assert.equal(eventsMod.thrillEventWeight(winter, "pest_raid"), 0);

  // The scheduler really rolls thrills more often on the thriving farm.
  const countThrills = (base: FarmState) => {
    let n = 0;
    for (let i = 0; i < 200; i++) {
      const st = clone(base);
      st.activeEvent = null;
      st.nextEventAt = T0;
      eventsMod.tickWorldEvents(st, "sunny", 0.1, T0 + 1000 + i * 104_729);
      const rolled = st.activeEvent as FarmState["activeEvent"];
      if (eventsMod.isThrillEvent(rolled?.type)) n++;
    }
    return n;
  };
  const tm = countThrills(modest);
  const tr = countThrills(rich);
  assert.ok(tr > tm, `thriving ${tr} > modest ${tm} thrills in 200 rolls`);

  // A thriving raid lands a bigger swarm than a modest raid ever could.
  const raid = clone(rich);
  for (const t of raid.tiles) t.pest = null;
  eventsMod.triggerWorldEvent(raid, "pest_raid", T0);
  const swarm = raid.tiles.filter((t) => t.pest).length;
  assert.ok(swarm > cropsMod.PEST_RAID_INITIAL_PESTS, `thriving raid swarmed ${swarm}`);
  assert.ok(swarm <= cropsMod.PEST_RAID_INITIAL_PESTS + eventsMod.THRIVING_EXTRA_PESTS, "still a bounded wave");
  assert.ok(raid.recentEvents.some((e) => e.text.includes("thriving beds drew a big swarm")), "clear thriving-raid copy");
  // Guards still help: every bed under a guard goose's honk stays crow-free in a flock.
  const flock = clone(rich);
  for (const t of flock.tiles) t.pest = null;
  for (const t of flock.tiles) if (t.crop) t.crop.growth = 0.7;
  const guarded = clone(flock);
  const goose = guarded.animals[0];
  goose.species = "goose";
  goose.isBaby = false;
  goose.x = 12.5;
  goose.z = 21.5;
  eventsMod.triggerWorldEvent(flock, "crow_flock", T0);
  eventsMod.triggerWorldEvent(guarded, "crow_flock", T0);
  const crowsOpen = flock.tiles.filter((t) => t.pest?.type === "crow").length;
  const crowsNear = guarded.tiles.filter((t) => t.pest?.type === "crow" && Math.abs(t.x - 12) <= 1 && Math.abs(t.z - 21) <= 1).length;
  assert.ok(crowsOpen > cropsMod.CROW_FLOCK_INITIAL_CROWS, `thriving flock ${crowsOpen}`);
  assert.equal(crowsNear, 0, "the goose keeps crows off the beds right beside it");

  // A big penned herd startles harder when the fox comes.
  const herd = createInitialFarmState(T0);
  herd.coins = 5000;
  while (eventsMod.farmThrillPressure(herd).herd < eventsMod.THRIVING_HERD) {
    assert.ok(act(herd, { type: "buy_animal", species: "sheep" }).ok);
  }
  herd.wildlife = [];
  const before = new Map(herd.animals.map((a) => [a.id, a.happiness]));
  eventsMod.triggerWorldEvent(herd, "fox_scare", T0);
  const startle = eventsMod.FOX_SCARE_STARTLE + eventsMod.THRIVING_FOX_STARTLE;
  for (const a of herd.animals) {
    if (a.isBaby) continue;
    assert.ok(a.happiness <= Math.max(0, before.get(a.id)! - startle) + 1e-9, `${a.name} startled harder`);
  }
  assert.ok(herd.recentEvents.some((e) => e.text.includes("big herd caught a fox's eye")));
});

test("wage stress: grumbling hands & the harvest rush cost more; paying on time wins them back", () => {
  const s = createInitialFarmState(T0);
  s.coins = 5000;
  assert.ok(act(s, { type: "hire_farmer" }).ok);
  const clara = s.farmers[1];
  const base = catalog.farmerWageCoins(1);
  clara.mood = 70;
  assert.deepEqual(progressionMod.farmerWageBreakdown(s, clara), { base, wage: base, reasons: [] });
  assert.equal(progressionMod.farmerWageFor(s, s.farmers[0]), 0, "Rowan is never paid");

  clara.mood = progressionMod.LOW_MOOD_WAGE_THRESHOLD - 5;
  const grumble = progressionMod.farmerWageBreakdown(s, clara);
  assert.equal(grumble.wage, Math.round(base * progressionMod.LOW_MOOD_WAGE_MULT));
  assert.ok(grumble.wage > base);
  assert.ok(grumble.reasons.some((r) => r.startsWith("Grumbling")));
  s.clock.season = "autumn";
  const rush = progressionMod.farmerWageBreakdown(s, clara);
  assert.equal(rush.wage, Math.round(base * (progressionMod.LOW_MOOD_WAGE_MULT * progressionMod.HARVEST_RUSH_WAGE_MULT)));
  assert.ok(rush.reasons.some((r) => r.startsWith("Harvest rush")));
  assert.equal(progressionMod.farmerWageFor(s, s.farmers[0]), 0, "Rowan is never paid, even in the rush");

  // Payday charges the stressed wage, and a grumbling hand perks up fast.
  const coins = s.coins;
  const r = progressionMod.tickFarmerWages(s, clara.nextPaydayAt!);
  assert.equal(r.paid, rush.wage);
  assert.equal(s.coins, coins - rush.wage);
  assert.equal(clara.mood, progressionMod.LOW_MOOD_WAGE_THRESHOLD - 5 + progressionMod.PAYDAY_RECOVERY_LIFT);
  assert.ok(s.recentEvents.some((e) => e.text.includes("perked up")));
  assert.equal(s.farmers[0].nextPaydayAt, undefined, "Rowan has no payday");

  // Missing pay explains the shortfall and the walk-out countdown.
  s.clock.season = "spring";
  clara.mood = 45;
  s.coins = 10;
  progressionMod.tickFarmerWages(s, clara.nextPaydayAt!);
  const miss = s.recentEvents.filter((e) => e.text.startsWith(`Couldn't pay ${clara.name}`)).pop();
  assert.ok(miss, "missed-pay toast");
  assert.ok(miss!.text.includes(`${base - 10} short`), miss!.text);
  assert.ok(miss!.text.includes("2 more and they walk"), miss!.text);
  assert.ok(miss!.text.includes("grumbling now"), "the miss tipped Clara into grumbling");
});

test("neglect: hungry animals sulk fast, then bounce back quickly with food and a pet", () => {
  const s = createInitialFarmState(T0);
  sunnyNoon(s);
  for (const t of s.tiles) if (t.structure?.type === "trough") t.structure.feedLevel = 0;
  const fed = clone(s);
  const starving = clone(s);
  for (const a of fed.animals) {
    a.happiness = 80;
    a.hunger = 22;
  }
  for (const a of starving.animals) {
    a.happiness = 80;
    a.hunger = 3;
  }
  let now = T0;
  for (let i = 0; i < 40; i++) {
    now += 500;
    animalsMod.tickAnimals(fed, 0.5, now);
    animalsMod.tickAnimals(starving, 0.5, now);
  }
  const avg = (st: FarmState) => st.animals.reduce((n, a) => n + a.happiness, 0) / st.animals.length;
  assert.ok(starving.animals.some((a) => animalsMod.isAnimalNeglected(a)), "still going hungry");
  assert.ok(avg(starving) < avg(fed) - 3, `neglected ${avg(starving).toFixed(1)} sulk faster than peckish ${avg(fed).toFixed(1)}`);
  assert.ok(starving.recentEvents.some((e) => e.text.includes("going hungry")), "a clear heads-up toast");
  assert.equal(starving.recentEvents.filter((e) => e.text.includes("going hungry")).length, 1, "one toast, not one per animal");

  // Care: a full belly + a fresh pet recovers faster than a full belly alone.
  const cared = clone(starving);
  const plain = clone(starving);
  for (const a of cared.animals) {
    a.hunger = 95;
    a.lastPetAt = now;
  }
  for (const a of plain.animals) {
    a.hunger = 95;
    a.lastPetAt = 0;
  }
  const low = avg(cared);
  for (let i = 0; i < 40; i++) {
    now += 500;
    animalsMod.tickAnimals(cared, 0.5, now);
    animalsMod.tickAnimals(plain, 0.5, now);
  }
  assert.ok(avg(cared) > low + 5, `cared-for herd perks up (${low.toFixed(1)} → ${avg(cared).toFixed(1)})`);
  assert.ok(avg(cared) > avg(plain), "petting speeds the bounce-back");
});

test("neglect: parched beds nearly stall and toast once; watering brings them right back", () => {
  const s = ecoLab();
  s.clock.weather = "sunny";
  const beds = plantBeds(s, 4, "cabbage", 0.3);
  for (const t of beds) t.moisture = 0.1;
  assert.ok(beds.every((t) => cropsMod.isParchedBed(t)));
  const env = cropsMod.computeCropEnvironment(s, beds[0], T0);
  assert.ok(env.factors.includes("Parched Soil"), env.factors.join(", "));
  cropsMod.tickCropsAndFlora(s, 1, T0 + 1000);
  cropsMod.tickCropsAndFlora(s, 1, T0 + 2000);
  const toasts = s.recentEvents.filter((e) => e.text.includes("beds are parched"));
  assert.equal(toasts.length, 1, "one heads-up, not one per tick");
  // Water them: the very next growth step is back to moist-soil speed.
  for (const t of beds) t.moisture = 0.9;
  assert.ok(!cropsMod.isParchedBed(beds[0]));
  const wet = cropsMod.computeCropEnvironment(s, beds[0], T0 + 3000);
  assert.ok(wet.factors.includes("Moist Soil"));
  assert.ok(wet.multiplier / env.multiplier > 3.5, `recovery ×${(wet.multiplier / env.multiplier).toFixed(2)}`);
});

test("crew: thrill fallout outranks leanings, and urgent chores interrupt idle strolls", () => {
  const opts = (nowMs: number) => ({
    preferredCropId: "turnip" as const,
    isVisiting: false,
    nowMs,
    dtSeconds: 0.1,
    onExecuteTask: () => true,
  });
  const setup = () => {
    const s = ecoLab();
    for (const t of s.tiles) {
      t.pest = null;
      t.onFire = false;
    }
    s.merchantCart = null;
    s.plans = [];
    s.farmers = [s.farmers[0]];
    const f = s.farmers[0];
    f.activeTask = null;
    f.path = [];
    f.restTimer = 0;
    f.carrying = null;
    f.ridingTractor = false;
    f.x = 12.5;
    f.z = 19.5;
    const bed = getTile(s, 14, 22)!;
    plantCrop(bed, "cabbage", 0.4);
    bed.pest = { type: "aphids", spawnedAt: T0, severity: 0.3 };
    return { s, f };
  };

  // A pond-leaning farmer drops the pond to spray during a Pest Raid…
  const raid = setup();
  raid.f.leaning = "herd";
  for (const a of raid.s.animals) a.lastPetAt = 0;
  raid.s.activeEvent = { type: "pest_raid", title: "Pest Raid", description: "", startedAt: T0, endsAt: T0 + 600_000 };
  controllerMod.stepFarmersCrew(raid.s, opts(T0 + 1000));
  assert.equal(raid.f.activeTask?.kind, "spray", `raid pick ${raid.f.activeTask?.kind}`);
  // …but with no thrill running, the herd leaning still comes first.
  const calm = setup();
  calm.f.leaning = "herd";
  for (const a of calm.s.animals) a.lastPetAt = 0;
  controllerMod.stepFarmersCrew(calm.s, opts(T0 + 1000));
  assert.equal(calm.f.activeTask?.kind, "pet_animal", `calm pick ${calm.f.activeTask?.kind}`);

  // A strolling farmer notices the pests and goes to spray instead of finishing the stroll.
  const stroll = setup();
  stroll.f.leaning = "balanced";
  stroll.f.activeTask = { id: "stroll-test", kind: "move", tx: 9, tz: 26 };
  stroll.f.path = [{ x: 9.5, z: 26.5 }];
  controllerMod.stepFarmersCrew(stroll.s, opts(T0 + 5_000_000));
  assert.equal(stroll.f.activeTask?.kind, "spray", `stroll interrupted by ${stroll.f.activeTask?.kind}`);
  // A resting (stroll-paused) farmer is nudged too.
  const rest = setup();
  rest.f.restTimer = 4;
  controllerMod.stepFarmersCrew(rest.s, opts(T0 + 6_000_000));
  assert.ok(rest.f.activeTask && rest.f.activeTask.kind !== "move", `rest cut short for ${rest.f.activeTask?.kind}`);
  // Assigned pond restock alone is urgent enough to end a stroll.
  const pond = setup();
  for (const t of pond.s.tiles) t.pest = null;
  for (const t of pond.s.tiles) if (t.ground === "water") t.fish = null;
  const water = pond.s.tiles.find((t) => t.ground === "water" && t.parcelId === "homestead");
  assert.ok(water, "starter pond");
  {
    for (const t of pond.s.tiles) {
      t.wildflower = 0;
      if (t.ground === "meadow_flower") t.ground = "grass";
      t.crop = null; // nothing ripe to harvest first
    }
    water.plannedFish = "carp";
    pond.s.inventory.fishFry = { ...(pond.s.inventory.fishFry ?? {}), carp: 2 } as typeof pond.s.inventory.fishFry;
    pond.f.activeTask = { id: "stroll-pond", kind: "move", tx: 9, tz: 26 };
    pond.f.path = [{ x: 9.5, z: 26.5 }];
    controllerMod.stepFarmersCrew(pond.s, opts(T0 + 7_000_000));
    assert.equal(pond.f.activeTask?.kind, "stock_fish", `pond stroll interrupted by ${pond.f.activeTask?.kind}`);
  }
});


console.log("\nOvercrowding — ONI-style space stress");
test("packed pens stress animals, block births, and can eventually kill", () => {
  const s = createInitialFarmState(T0);
  const sheep = s.animals.find((a) => a.species === "sheep" && a.enclosureId !== null);
  assert.ok(sheep, "starter sheep");
  const enclosureId = sheep!.enclosureId!;
  const occ = animalsMod.buildPenOccupancy(s);
  const capacity = animalsMod.penCapacityForTiles(occ.walkable.get(enclosureId) ?? 0);
  assert.ok(capacity >= 4);
  const need = Math.ceil(capacity * animalsMod.PACKED_RATIO) + 2;
  let n = s.animals.filter((a) => a.enclosureId === enclosureId).length;
  while (n < need) {
    const clone = structuredClone(sheep!);
    clone.id = `crowd-${n}`;
    clone.name = `Crowd${n}`;
    clone.isBaby = false;
    clone.maturity = 1;
    clone.happiness = 70;
    clone.hunger = 80;
    clone.crowdMiserySec = 0;
    s.animals.push(clone);
    n++;
  }
  const after = animalsMod.buildPenOccupancy(s);
  assert.equal(animalsMod.crowdingTier(after.residents.get(enclosureId)!, capacity), "packed");
  tickSimulation(s, 120, T0 + 120_000);
  const stressed = s.animals.find((a) => a.id === sheep!.id)!;
  assert.ok(stressed.happiness < 55, `happiness ${stressed.happiness}`);
  assert.ok(["unhappy", "miserable"].includes(animalsMod.animalEmotion(stressed)));
  const before = s.animals.length;
  tickSimulation(s, 60, T0 + 180_000);
  assert.equal(s.animals.length, before, "no births in a packed pen");
  const victim = s.animals.find((a) => a.enclosureId === enclosureId && !a.isBaby)!;
  victim.happiness = 5;
  victim.crowdMiserySec = animalsMod.CROWD_DEATH_SECONDS;
  const id = victim.id;
  tickSimulation(s, 1, T0 + 181_000);
  assert.ok(!s.animals.some((a) => a.id === id), "miserable packed adult can die");
  assert.ok(s.recentEvents.some((e) => e.id.startsWith("crowd-death-")));
});

console.log("\nField assign planting");
test("crew does not freeze when demolish plans sit on assigned beds", () => {
  const opts = (nowMs: number) => ({
    preferredCropId: "turnip" as const,
    preferredFishSpecies: "carp" as const,
    isVisiting: false,
    nowMs,
    dtSeconds: 0.1,
    onExecuteTask: () => true,
  });
  const s = ecoLab();
  s.plans = [];
  s.merchantCart = null;
  s.farmers = [s.farmers[0]];
  const f = s.farmers[0];
  f.activeTask = null;
  f.path = [];
  f.restTimer = 0;
  f.carrying = null;
  f.ridingTractor = false;
  f.leaning = "balanced";
  f.x = 12.5;
  f.z = 19.5;
  const bed = getTile(s, 11, 21)!;
  bed.ground = "soil";
  bed.crop = null;
  bed.structure = null;
  bed.pest = null;
  bed.plannedCrop = "tomato";
  s.inventory.seeds.tomato = 0;
  s.coins = 500;
  // Queued Clear/demolish on the same bed used to make plant tasks thrash invalid forever.
  act(s, { type: "add_plans", plans: [{ kind: "demolish", x: 11, z: 21 }] });
  assert.equal(s.plans.length, 1);
  controllerMod.stepFarmersCrew(s, opts(T0 + 1000));
  const task = s.farmers[0]?.activeTask ?? null;
  assert.equal(task?.kind, "demolish", `expected demolish, got ${task?.kind}`);
  assert.equal(task?.tx, 11);
  assert.equal(task?.tz, 21);
});

test("crew plants player-assigned beds before leanings and machine tend loops", () => {
  const opts = (nowMs: number) => ({
    preferredCropId: "turnip" as const,
    preferredFishSpecies: "carp" as const,
    isVisiting: false,
    nowMs,
    dtSeconds: 0.1,
    onExecuteTask: () => true,
  });
  const s = ecoLab();
  s.plans = [];
  s.merchantCart = null;
  s.farmers = [s.farmers[0]];
  const f = s.farmers[0];
  f.activeTask = null;
  f.path = [];
  f.restTimer = 0;
  f.carrying = null;
  f.ridingTractor = false;
  f.leaning = "herd";
  f.x = 12.5;
  f.z = 19.5;
  // A scarecrow due for tending would previously steal every tick from planting.
  const scare = siteFor(s, "scarecrow", (t) => t.ground !== "water" && !t.crop && !t.structure);
  scare.structure = {
    type: "scarecrow",
    placedAt: T0,
    variantSeed: 0.4,
    lastOperatedAt: 0,
    activeUntil: 0,
  };
  // Empty assigned tomato beds (Field tool / inspector assign).
  const beds = [
    { x: 10, z: 21 },
    { x: 11, z: 21 },
    { x: 12, z: 21 },
  ];
  for (const b of beds) {
    const t = getTile(s, b.x, b.z)!;
    t.ground = "soil";
    t.crop = null;
    t.structure = null;
    t.pest = null;
    t.plannedCrop = "tomato";
  }
  s.inventory.seeds.tomato = 3;
  s.coins = 200;
  // Herd leaning also has pets available — assigned sowing must still win.
  for (const a of s.animals) a.lastPetAt = 0;

  controllerMod.stepFarmersCrew(s, opts(T0 + 1000));
  const task = s.farmers[0]?.activeTask ?? null;
  assert.equal(task?.kind, "plant", `expected plant, got ${task?.kind}`);
  assert.equal(task?.cropId, "tomato");
  assert.ok(task && beds.some((b) => task.tx === b.x && task.tz === b.z));
});

test("crew restocks player-assigned pond tiles before leanings and routine chores", () => {
  const s = createInitialFarmState(T0);
  s.farmers = [s.farmers[0]];
  const f = s.farmers[0];
  f.activeTask = null;
  f.path = [];
  f.leaning = "herd";
  for (const a of s.animals) a.lastPetAt = 0; // herd leaning has pets waiting
  const pond = s.tiles.filter((t) => t.ground === "water" && s.unlockedParcels.includes(t.parcelId));
  for (const t of pond) t.fish = null;
  assert.ok(act(s, { type: "set_pond_fish", tiles: pond.map((t) => ({ x: t.x, z: t.z })), species: "carp" }).ok);
  type StockTask = { kind: string; fishSpecies?: string; tx: number; tz: number };
  let task = null as StockTask | null;
  for (let i = 1; i <= 40 && !task; i++) {
    controllerMod.stepFarmersCrew(s, {
      preferredCropId: "turnip",
      preferredFishSpecies: "carp",
      isVisiting: false,
      nowMs: T0 + i * 100,
      dtSeconds: 0.1,
      onExecuteTask: () => true,
    });
    task = f.activeTask as StockTask | null;
  }
  assert.equal(task?.kind, "stock_fish", `expected stock_fish, got ${task?.kind}`);
  assert.equal(task?.fishSpecies, "carp");
  assert.ok(task && pond.some((t) => t.x === task.tx && t.z === task.tz));
});

test("farmers gather up to 5 of the same crop before hauling to the Warehouse", () => {
  const s = createInitialFarmState(T0);
  s.farmers = [s.farmers[0]];
  s.plans = [];
  const f = s.farmers[0];
  f.activeTask = null;
  f.path = [];
  f.x = 10.5;
  f.z = 22.5;
  for (const x of [11, 12, 13]) {
    const t = bare(s, x, 22, "soil");
    t.crop = { id: "turnip", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.4, nibbled: false };
  }
  const firstTask = (): { kind: string } | null => {
    for (let i = 1; i <= 40; i++) {
      controllerMod.stepFarmersCrew(s, {
        preferredCropId: "turnip",
        preferredFishSpecies: "carp",
        isVisiting: false,
        nowMs: T0 + i * 100,
        dtSeconds: 0.1,
        onExecuteTask: () => true,
      });
      if (f.activeTask) return f.activeTask as { kind: string };
    }
    return null;
  };
  f.carrying = { kind: "harvest", itemId: "turnip", quantity: 1 };
  assert.equal(firstTask()?.kind, "harvest", "room in arms → gather another turnip");
  f.activeTask = null;
  f.path = [];
  f.carrying = { kind: "harvest", itemId: "turnip", quantity: controllerMod.CARRY_CAPACITY };
  assert.equal(firstTask()?.kind, "deposit_warehouse", "full arms → off to the Warehouse");
});

test("tractor driver keeps harvesting into the hopper instead of hopping off to haul", () => {
  const { s, clara } = crewDriverFarm();
  s.plans = [];
  for (let x = 8; x <= 12; x++) {
    for (let z = 24; z <= 26; z++) {
      const t = bare(s, x, z, "soil");
      t.crop = { id: "turnip", plantedAt: T0, growth: 1, regrowHarvests: 0, variantSeed: 0.3, nibbled: false };
    }
  }
  assert.equal(clara.x, 14.5, "boarding seats the driver on the pad");
  assert.equal(clara.z, 22.5);
  clara.activeTask = null;
  clara.path = [];
  clara.carrying = { kind: "harvest", itemId: "turnip", quantity: controllerMod.CARRY_CAPACITY + 1 };
  let kind: string | undefined;
  for (let i = 1; i <= 40 && !kind; i++) {
    controllerMod.stepFarmersCrew(s, {
      preferredCropId: "turnip",
      preferredFishSpecies: "carp",
      isVisiting: false,
      nowMs: T0 + i * 100,
      dtSeconds: 0.1,
      onExecuteTask: () => true,
    });
    kind = (clara.activeTask as { kind: string } | null)?.kind;
  }
  assert.equal(kind, "harvest", `expected another tractor harvest, got ${kind}`);
  assert.equal(clara.ridingTractor, true, "still riding with crops in the hopper");
});

console.log("\nPlanned builds clear rocks & wild trees");

test("planned builds sit on rocks / wild trees; the crew clears them on arrival", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  const rock = bare(s, 10, 22);
  rock.structure = { type: "rock", placedAt: T0, variantSeed: 0.3 };
  const tree = bare(s, 11, 22);
  tree.structure = { type: "wild_tree", placedAt: T0, variantSeed: 0.6 };
  // Unplanned actions still refuse the rock.
  assert.equal(act(s, { type: "till", x: 10, z: 22 }).ok, false, "rock blocks unplanned till");
  const added = act(s, { type: "add_plans", plans: [{ kind: "till", x: 10, z: 22 }, { kind: "fence", x: 11, z: 22 }] });
  assert.ok(added.ok, added.message);
  assert.equal(s.plans.filter((p) => (p.x === 10 || p.x === 11) && p.z === 22).length, 2, "both plans queued over nature");
  assert.equal(rock.structure?.type, "rock", "planning alone leaves the rock");
  const till = act(s, { type: "till", x: 10, z: 22 });
  assert.ok(till.ok && /rock/.test(till.message!), till.message);
  assert.equal(rock.ground, "soil");
  assert.equal(rock.structure, null);
  const fence = act(s, { type: "place_fence", x: 11, z: 22 });
  assert.ok(fence.ok && /wild tree/.test(fence.message!), fence.message);
  assert.equal(tree.structure?.type, "fence");
  // Built-up structures (not nature) still block a plan.
  const shed = bare(s, 12, 22);
  shed.structure = { type: "lantern", placedAt: T0, variantSeed: 0.1 };
  act(s, { type: "add_plans", plans: [{ kind: "till", x: 12, z: 22 }] });
  assert.equal(act(s, { type: "till", x: 12, z: 22 }).ok, false, "lantern still blocks the till");
  assert.equal(shed.structure?.type, "lantern", "crew never clears built structures");
});

console.log("\nBasket lines");
const logistics: typeof import("../logistics") = await import("../logistics");

function addLine(s: FarmState, type: "creamery" | "preserves_kitchen" | "smokehouse" = "creamery") {
  s.coins += 500;
  const sites = logistics.logisticsSites(s);
  const tile = siteFor(s, type, t => !!logistics.connection(sites, t).hub);
  const { x, z } = tile;
  assert.ok(act(s, { type: "place_machinery", machineryId: type, x, z }).ok);
  assert.equal(tile.structure!.line, undefined, "defaults to crew");
  assert.ok(act(s, { type: "set_basket_line", x: x + 1, z, enabled: true }).ok);
  assert.ok(getTile(s, x, z)!.structure!.line?.enabled, "secondary tile configures anchor");
  return tile;
}

test("basket line filters, reserves, limits, resumes after sales and counts offline deliveries", () => {
  const s = createInitialFarmState(T0);
  const { x, z } = addLine(s);
  const update = { type: "set_basket_line", x, z } as const;
  for (const bad of [{ ingredient: "wheat" }, { reserve: -1 }, { reserve: 1.5 }, { target: 3 }, { target: NaN }] as const) {
    assert.equal(act(s, { ...update, ...bad }).ok, false);
  }
  assert.equal(act(s, { ...update, ...engine.STARTER_WAREHOUSE }).ok, false);
  assert.ok(act(s, { ...update, ingredient: "goat_milk", reserve: 1, target: 2 }).ok);
  Object.assign(s.inventory.harvest, { milk: 4, goat_milk: 3 });
  assert.equal(simulateOfflineElapsed(s, T0 + 300000).basketDeliveries, 2);
  assert.equal(s.inventory.harvest.milk, 4);
  assert.equal(s.inventory.harvest.goat_milk, 2);
  assert.equal(s.inventory.harvest.cheese, 2);
  assert.equal(s.stats.artisanCrafted, 2);
  assert.ok(act(s, { type: "sell_harvest", itemId: "cheese", quantity: 2 }, T0 + 300000).ok);
  assert.equal(simulateOfflineElapsed(s, T0 + 600000).basketDeliveries, 2);
  assert.ok(act(s, { ...update, target: 0 }).ok);
  progressionMod.tickWorkshops(s, 120, T0 + 720000);
  assert.equal(s.inventory.harvest.goat_milk, 1);
  assert.equal(s.inventory.harvest.cheese, 2);
});

test("a shared winch divides speed, a mill doubles pull and concurrent targets include goods in flight", () => {
  const s = createInitialFarmState(T0);
  const a = addLine(s);
  const b = addLine(s);
  s.inventory.harvest.milk = 4;
  const solo = clone(s);
  act(solo, { type: "set_basket_line", x: b.x, z: b.z, enabled: false });
  const limited = clone(s);
  for (const { x, z } of [a, b]) act(limited, { type: "set_basket_line", x, z, target: 2 });
  for (const f of [s, solo, limited]) progressionMod.tickWorkshops(f, .5, T0);
  assert.equal(s.inventory.harvest.milk, 2);
  assert.equal(limited.inventory.harvest.milk, 3);
  const progress = (f: FarmState) => getTile(f, a.x, a.z)!.structure!.line!.trip!.progress;
  assert.equal(progress(solo), 2 * progress(s));
  const mill = siteFor(s, "windmill", t => Math.hypot(t.x - a.x, t.z - a.z) <= logistics.MILL_RANGE);
  assert.ok(act(s, { type: "place_machinery", x: mill.x, z: mill.z, machineryId: "windmill" }).ok);
  const before = progress(s);
  progressionMod.tickWorkshops(s, .5, T0 + 500);
  assert.ok(Math.abs(progress(s) - 3 * before) < 1e-8);
  assert.ok(logistics.travelSeconds(5, false, 0, 1) > logistics.travelSeconds(5, false, 1, 1));
});

test("supply interruption returns the exact ingredient and quality, even after a reload", () => {
  const s = createInitialFarmState(T0);
  const { x, z } = addLine(s, "preserves_kitchen");
  progressionMod.addToWarehouse(s, "strawberry", 1, "heirloom");
  progressionMod.tickWorkshops(s, 1, T0);
  assert.equal(s.inventory.harvest.strawberry, 0);
  for (const interrupt of [
    { type: "set_basket_line", x, z, enabled: false },
    { type: "demolish", ...engine.STARTER_WAREHOUSE },
    { type: "remove_structure", x: x + 1, z },
  ] as const) {
    const f = clone(s);
    ensureFarmStateUpgraded(f);
    assert.ok(act(f, interrupt).ok);
    progressionMod.tickWorkshops(f, 120, T0 + 120000);
    assert.equal(f.inventory.harvest.strawberry, 1);
    assert.equal(f.inventory.quality?.strawberry?.heirloom, 1);
    assert.equal(f.inventory.harvest.jam, 0);
  }
  progressionMod.tickWorkshops(s, 120, T0 + 120000);
  assert.equal(s.inventory.quality?.jam?.fine, 2);
});

test("return baskets cannot be collected twice and packing a workshop saves the goods", () => {
  const s = createInitialFarmState(T0);
  const { x, z, structure } = addLine(s, "smokehouse");
  s.inventory.harvest.carp = 1;
  for (let i = 0; i < 200 && structure!.line?.trip?.direction !== "return"; i++) {
    progressionMod.tickWorkshops(s, .5, T0 + i * 500);
  }
  assert.equal(structure!.line?.trip?.direction, "return");
  assert.equal(s.inventory.harvest.smoked_fish, 0);
  assert.equal(act(s, { type: "collect_workshop_output", farmerId: ROWAN, x, z }).ok, false);
  const packed = clone(s);
  assert.ok(act(packed, { type: "demolish", x, z }).ok);
  for (const f of [packed, clone(s)]) {
    progressionMod.tickWorkshops(f, 120, T0 + 180000);
    assert.equal(f.inventory.harvest.smoked_fish, 2);
    assert.equal(f.stats.artisanCrafted, 2);
    assert.equal(f.inventory.harvest.carp, 0);
  }
});

test("interrupted grain and workshop hauls preserve item identity and quality", () => {
  const s = createInitialFarmState(T0);
  progressionMod.addToWarehouse(s, "sweet_corn", 1, "fine");
  progressionMod.addToWarehouse(s, "milk", 1, "heirloom");
  assert.ok(act(s, { type: "pickup_wheat_for_mill", farmerId: ROWAN }).ok);
  assert.ok(act(s, { type: "deposit_warehouse", farmerId: ROWAN }).ok);
  assert.equal(s.inventory.harvest.wheat, 0);
  assert.equal(s.inventory.harvest.sweet_corn, 1);
  assert.equal(s.inventory.quality?.sweet_corn?.fine, 1);
  assert.ok(act(s, { type: "pickup_workshop_input", farmerId: ROWAN, targetType: "creamery", itemId: "milk" }).ok);
  const shop = addLine(s);
  assert.equal(act(s, { type: "deliver_workshop_input", farmerId: ROWAN, x: shop.x, z: shop.z }).ok, false);
  assert.ok(act(s, { type: "deposit_warehouse", farmerId: ROWAN }).ok);
  assert.equal(s.inventory.quality?.milk?.heirloom, 1);
  progressionMod.tickWorkshops(s, 30, T0 + 30000);
  assert.equal(shop.structure!.batchState, "processing");
  assert.ok(act(s, { type: "demolish", x: shop.x, z: shop.z }).ok);
  assert.equal(s.inventory.quality?.milk?.heirloom, 1);
  assert.equal(s.inventory.harvest.cheese, 0);
});

test("pen health reports actual stress, minimum expansion and a safe transfer to a second pen", () => {
  const s = createInitialFarmState(T0);
  s.coins = 2000;
  for (let x = 10; x <= 14; x++) for (let z = 19; z <= 23; z++) {
    if (x === 10 || x === 14 || z === 19 || z === 23) assert.ok(act(s, { type: "place_fence", x, z }).ok);
  }
  const [starter, spare] = animalsMod.penReports(s);
  assert.equal(spare.residents, 0);
  while (s.animals.length <= starter.capacity * animalsMod.PACKED_RATIO) {
    s.animals.push({ ...s.animals[0], id: "extra-" + s.animals.length });
  }
  const victim = s.animals.at(-1)!;
  victim.happiness = 8;
  victim.crowdMiserySec = 473;
  const report = animalsMod.penReports(s)[0];
  assert.equal(report.tier, "packed");
  assert.equal(report.first.id, victim.id);
  assert.equal(report.dangerSeconds, 7);
  assert.equal(animalsMod.penCapacityForTiles(report.tiles + report.extra), report.residents);
  assert.ok(animalsMod.penCapacityForTiles(report.tiles + report.extra - 1) < report.residents);
  assert.equal(animalsMod.penLanding(s, starter.id, victim), null);
  const landing = animalsMod.penLanding(s, spare.id, victim)!;
  assert.ok(act(s, { type: "move_animal", animalId: victim.id, x: landing.x, z: landing.z }).ok);
  assert.equal(victim.enclosureId, spare.id);
  assert.equal(animalsMod.penReports(s).find(p => p.id === spare.id)!.residents, 1);
  tickSimulation(s, 1, T0 + 1000);
  assert.ok(victim.crowdMiserySec < 473);
});

test("basket timing is independent of frame size under steady wind, including shared arrivals", () => {
  const s = createInitialFarmState(T0);
  const a = addLine(s);
  const b = addLine(s, "smokehouse");
  s.inventory.harvest.milk = 9;
  s.inventory.harvest.trout = 9;
  s.clock.windStrength = .37;
  const live = clone(s);
  progressionMod.tickWorkshops(s, 231, T0 + 231000);
  for (let i = 1; i <= 2310; i++) progressionMod.tickWorkshops(live, .1, T0 + i * 100);
  assert.deepEqual(s.inventory, live.inventory);
  for (const { x, z } of [a, b]) {
    const before = getTile(s, x, z)!.structure!;
    const after = getTile(live, x, z)!.structure!;
    assert.equal(before.line!.delivered, after.line!.delivered);
    assert.ok(before.line!.delivered > 0);
    assert.equal(before.batchState, after.batchState);
    assert.ok(Math.abs((before.batchProgress ?? 0) - (after.batchProgress ?? 0)) < 1e-6);
    assert.equal(before.line!.trip?.direction, after.line!.trip?.direction);
    assert.ok(Math.abs((before.line!.trip?.progress ?? 0) - (after.line!.trip?.progress ?? 0)) < 1e-6);
  }
});

test("crew respects a reserved basket workshop and resumes hauling after switching back", () => {
  const s = createInitialFarmState(T0);
  const shop = addLine(s);
  const f = s.farmers[0];
  s.inventory.harvest.milk = 1;
  f.leaning = "artisan";
  const step = (nowMs: number) => {
    f.restTimer = 0;
    f.activeTask = null;
    f.path = [];
    controllerMod.stepFarmersCrew(s, {
      preferredCropId: "turnip", preferredFishSpecies: "carp", isVisiting: false,
      nowMs, dtSeconds: .1, onExecuteTask: () => true,
    });
    return rowan(s).activeTask?.kind;
  };
  assert.notEqual(step(T0 + 8000000), "pickup_workshop_input");
  act(s, { type: "set_basket_line", x: shop.x, z: shop.z, enabled: false });
  assert.equal(step(T0 + 8001000), "pickup_workshop_input");
});

test("pond fish: harvest plan queues on mature water tiles & sell_pond_fish sells directly", () => {
  const s = createInitialFarmState(T0);
  const pond = s.tiles.find((t) => t.ground === "water" && s.unlockedParcels.includes(t.parcelId))!;
  pond.fish = { species: "carp", growth: 0.4, stockedAt: T0, fedBoost: 0, variantSeed: 0.5 };
  // Immature fish cannot be queued for netting yet.
  const immPlan = act(s, { type: "add_plans", plans: [{ kind: "harvest", x: pond.x, z: pond.z }] });
  assert.equal(immPlan.ok, false);
  // Immature fish can still be sold directly (below fry cost at 0%, prorated at 40%).
  const beforeYoung = s.coins;
  const youngRes = act(s, { type: "sell_pond_fish", x: pond.x, z: pond.z });
  assert.ok(youngRes.ok, youngRes.message);
  assert.equal(pond.fish, null);
  assert.ok(s.coins > beforeYoung);
  assert.ok((youngRes.coinsDelta ?? 0) < FISH_CATALOG.carp.sellPrice);

  // Mature fish can be queued via add_plans OR sold directly for full market price.
  pond.fish = { species: "koi", growth: 1, stockedAt: T0, fedBoost: 0, variantSeed: 0.5 };
  const matPlan = act(s, { type: "add_plans", plans: [{ kind: "harvest", x: pond.x, z: pond.z }] });
  assert.ok(matPlan.ok, matPlan.message);
  assert.ok(s.plans.some((p) => p.kind === "harvest" && p.x === pond.x && p.z === pond.z));

  const beforeMat = s.coins;
  const matRes = act(s, { type: "sell_pond_fish", x: pond.x, z: pond.z });
  assert.ok(matRes.ok, matRes.message);
  assert.equal(pond.fish, null);
  assert.equal(s.coins - beforeMat, matRes.coinsDelta);
  assert.ok((matRes.coinsDelta ?? 0) >= Math.round(FISH_CATALOG.koi.sellPrice * 0.78));
});

test("move_warehouse: relocates 2x2 Warehouse, allows 1-tile nudge, preserves stock, rejects blocked spots", () => {
  const s = createInitialFarmState(T0);
  s.inventory.harvest.turnip = 7;
  s.inventory.feed = 12;
  const orig = s.tiles.find((t) => t.structure?.type === "warehouse" && !t.structure.isPart)!;
  assert.equal(orig.x, engine.STARTER_WAREHOUSE.x);
  assert.equal(orig.z, engine.STARTER_WAREHOUSE.z);

  // Reject moving onto the farmhouse (blocked).
  const barn = s.tiles.find((t) => t.structure?.type === "barn" && !t.structure.isPart)!;
  assert.equal(engine.canMoveWarehouseTo(s, barn.x, barn.z), false);
  const blocked = act(s, { type: "move_warehouse", toX: barn.x, toZ: barn.z });
  assert.equal(blocked.ok, false);
  assert.equal(getTile(s, orig.x, orig.z)?.structure?.type, "warehouse", "failed move leaves original intact");

  // Clear a spot overlapping the old warehouse by 1 tile to test nudging.
  const nudgeX = orig.x - 1;
  const nudgeZ = orig.z;
  for (let dz = 0; dz < 2; dz++) {
    const t = getTile(s, nudgeX, nudgeZ + dz)!;
    t.structure = null;
    t.crop = null;
    t.ground = "grass";
  }
  assert.equal(engine.canMoveWarehouseTo(s, nudgeX, nudgeZ), true);
  const moved = act(s, { type: "move_warehouse", toX: nudgeX, toZ: nudgeZ });
  assert.ok(moved.ok, moved.message);
  assert.equal(getTile(s, nudgeX, nudgeZ)?.structure?.type, "warehouse");
  assert.equal(getTile(s, nudgeX, nudgeZ)?.structure?.isPart, undefined);
  assert.equal(getTile(s, nudgeX + 1, nudgeZ + 1)?.structure?.type, "warehouse");
  assert.equal(getTile(s, nudgeX + 1, nudgeZ + 1)?.structure?.isPart, true);
  assert.equal(getTile(s, orig.x + 1, orig.z)?.structure, null, "old east column cleared");
  assert.equal(s.inventory.harvest.turnip, 7, "stored harvest preserved");
  assert.equal(s.inventory.feed, 12, "stored feed preserved");
});

test("a short offline replay pauses story choices and a resolved story cannot pay twice", () => {
  const s = createInitialFarmState(T0);
  tickSimulation(s, 1, T0 + 1000);
  s.chronicle!.activeStory = {
    id: "lost-ewe", kind: "stray_sheep", title: "Stray ewe", body: "A sheep arrived.",
    startedAt: T0, expiresAt: T0 + 5000,
  };
  const later = T0 + 301_000;
  const summary = simulateOfflineElapsed(s, later);
  assert.ok(summary.chronicleStory);
  assert.equal(s.chronicle!.activeStory?.expiresAt, later + 4000);
  const choice: PlayerAction = {
    type: "chronicle", command: { kind: "choose_story", storyId: "lost-ewe", choiceId: "return_sheep" },
  };
  assert.ok(act(s, choice, later).ok);
  const balance = s.coins;
  assert.equal(act(s, choice, later).ok, false);
  assert.equal(s.coins, balance);
});

test("a whisperseed reserves its bed against planting, digging and construction", () => {
  const s = createInitialFarmState(T0);
  const { x, z } = siteFor(s, "lantern", (tile) => tile.ground === "grass" && !tile.hasDitch);
  assert.ok(act(s, { type: "till", x, z }).ok);
  s.chronicle!.mysterySeeds = 1;
  assert.ok(act(s, { type: "chronicle", command: { kind: "plant_mystery_seed", x, z } }).ok);
  const seeds = s.inventory.seeds.turnip;
  assert.equal(act(s, { type: "plant", x, z, cropId: "turnip" }).ok, false);
  assert.equal(s.inventory.seeds.turnip, seeds);
  assert.equal(act(s, { type: "dig_pond", x, z }).ok, false);
  assert.equal(act(s, { type: "demolish", x, z }).ok, false);
  assert.equal(engine.canPlaceStructureAt(s, x, z, "lantern"), false);
  assert.equal(engine.canMoveWarehouseTo(s, x, z), false);
  assert.equal(s.chronicle!.mysteryPlots.length, 1);
});

test("a legacy farm acquires all three Journal sections and survives a save and offline replay", () => {
  const s = createInitialFarmState(T0);
  delete s.living;
  delete s.village;
  delete s.chronicle;
  s.name = "Juniper Hill";
  s.inventory.harvest.turnip = 13;
  const initialId = s.id;
  tickSimulation(s, 1, T0 + 1000);
  assert.ok(s.living && s.village && s.chronicle);
  const restored: FarmState = JSON.parse(JSON.stringify(s));
  ensureFarmStateUpgraded(restored);
  const later = T0 + 20 * 60_000;
  simulateOfflineElapsed(restored, later);
  assert.equal(restored.id, initialId);
  assert.equal(restored.name, "Juniper Hill");
  assert.equal(restored.inventory.harvest.turnip, 13);
  assert.ok(restored.living && restored.village && restored.chronicle);
  assertSane(restored);
  const before = JSON.stringify([restored.living, restored.village, restored.chronicle]);
  simulateOfflineElapsed(restored, later);
  assert.equal(JSON.stringify([restored.living, restored.village, restored.chronicle]), before, "no duplicate stories, trades or ecology progress");
});

test("regional prices agree across the market, automatic shipping and mature pond sales", () => {
  const s = createInitialFarmState(T0);
  tickSimulation(s, 1, T0 + 1000);
  const now = T0 + 1000;
  const festival = engine.eventSellMultiplier(s, now);
  for (const id of catalog.HARVEST_ITEM_IDS) {
    const multiplier = engine.effectivePriceMultiplier(s, id, festival);
    assert.ok(Number.isFinite(multiplier) && multiplier > 0, id);
    const quote = Math.max(1, Math.round(catalog.HARVEST_ITEMS[id].basePrice * multiplier));
    assert.equal(engine.unitPrice(s, id, "common", festival), quote, id);
  }
  assert.equal(engine.pondFishSellPrice(s, "carp", 1, festival), engine.unitPrice(s, "carp", "common", festival));
  s.inventory.harvest.turnip = 6;
  const unit = engine.unitPrice(s, "turnip", "common", festival);
  const auto = structuredClone(s);
  const sale = act(s, { type: "sell_harvest", itemId: "turnip", quantity: 4 }, now);
  assert.equal(sale.coinsDelta, unit * 4);
  const ledger = auto.ledger!;
  ledger.autoSellEnabled = true;
  ledger.pantryCushion = 2;
  ledger.sellPriceThreshold = engine.effectivePriceMultiplier(auto, "turnip", festival);
  assert.equal(progressionMod.tickLedgerAutoSell(auto, now - 20_000, now, festival), sale.coinsDelta);
  assert.equal(auto.inventory.harvest.turnip, 2);
});

test("a rental receipt gives one usable machine and expiry returns only that machine", () => {
  const s = createInitialFarmState(T0);
  s.inventory.machinery.windmill = 1;
  const receipt: PlayerAction = { type: "village", command: {
    kind: "apply_coop_receipt", farmId: s.id, opId: "borrow-001", label: "Rent windmill",
    coinsDelta: -20, grantRental: { id: "loan", machineryId: "windmill", ownerName: "June", durationMs: 60_000 },
  }};
  const before = s.coins;
  assert.ok(act(s, receipt).ok);
  assert.ok(act(s, receipt).ok);
  assert.equal(s.coins, before - 20);
  assert.equal(s.inventory.machinery.windmill, 2);
  const { x, z } = siteFor(s, "windmill", (t) => !t.structure);
  assert.ok(act(s, { type: "place_machinery", machineryId: "windmill", x, z }).ok);
  assert.equal(getTile(s, x, z)?.structure?.rentalId, "loan");
  simulateOfflineElapsed(s, T0 + 61_000);
  assert.equal(getTile(s, x, z)?.structure, null);
  assert.equal(getTile(s, x + 1, z + 1)?.structure, null);
  assert.equal(s.inventory.machinery.windmill, 1);
  assert.equal(s.village?.activeRentals.length, 0);
});

test("the crew food reserve survives automatic sales, and village deliveries use real sale quantities", () => {
  const s = createInitialFarmState(T0);
  tickSimulation(s, 1, T0 + 1000);
  s.inventory.harvest.wheat = 9;
  assert.ok(act(s, { type: "living", command: { kind: "set_reserve", itemId: "wheat", qty: 7 } }).ok);
  Object.assign(s.ledger!, { autoSellEnabled: true, sellPriceThreshold: 0.1, pantryCushion: 0 });
  progressionMod.tickLedgerAutoSell(s, T0, T0 + 20_000);
  assert.equal(s.inventory.harvest.wheat, 7);
  const delivered = s.village!.buildings.bakery.deliveries;
  assert.ok(act(s, { type: "sell_harvest", itemId: "wheat", quantity: 9999 }).ok);
  assert.equal(s.village!.buildings.bakery.deliveries - delivered, 3);
});

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed (${passed} passed):\n  - ${failures.join("\n  - ")}\n`);
  process.exit(1);
}
console.log(`\nAll ${passed} checks passed ✔\n`);
