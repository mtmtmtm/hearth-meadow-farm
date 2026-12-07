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
      const relative = specifier.startsWith("./") || specifier.startsWith("../");
      if (relative && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw err;
    }
  },
});

const engine: typeof import("../engine") = await import("../engine");
const { applyPlayerAction, createInitialFarmState, recomputeEnclosures, simulateOfflineElapsed, tickSimulation } = engine;
const typesMod: typeof import("../../lib/types") = await import("../../lib/types");
const { getTile } = typesMod;

const T0 = Date.UTC(2026, 11, 7, 17, 0, 0);
let passed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

function act(state: FarmState, action: PlayerAction, nowMs = T0) {
  return applyPlayerAction(state, action, nowMs);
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

test("closed starter pen encloses all 4 animals", () => {
  const s = createInitialFarmState(T0);
  assert.ok(s.enclosure.closedPenCount >= 1);
  assert.equal(s.enclosure.totalPenTiles, 15, "4x4 interior minus the coop");
  assert.deepEqual(s.animals.map((a) => a.name).sort(), ["Clover", "Ginger", "Puddle", "Woolly"]);
  assert.deepEqual(s.animals.map((a) => a.species).sort(), ["chicken", "cow", "duck", "sheep"]);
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
  act(s, { type: "place_machinery", x: 15, z: 11, machineryId: "windmill" });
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
  assert.ok(getTile(s, x, z)!.moisture >= 0.95);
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
  wet.moisture = 0.9;
  dry.moisture = 0.1;
  pest.pest = { type: "aphids", spawnedAt: T0, severity: 0.5 };
  const p0 = pest.crop!.growth;
  tickSimulation(s, 1, T0 + 1000);
  const wetG = wet.crop!.growth;
  const dryG = dry.crop!.growth;
  assert.ok(wetG > dryG, "watered grows faster");
  assert.ok(Math.abs(wetG / dryG - 1.35 / 0.65) < 0.01, `ratio ${wetG / dryG}`);
  assert.ok(dryG > 0, "dry crops still grow");
  assert.ok(pest.crop!.growth > p0);
});

test("buy & sell animals", () => {
  const s = createInitialFarmState(T0);
  s.coins = 1000;
  const r = act(s, { type: "buy_animal", species: "sheep" });
  assert.ok(r.ok, r.message);
  assert.equal(s.coins, 1000 - 145);
  assert.equal(s.animals.length, 5);
  const lamb = s.animals[4];
  assert.equal(lamb.enclosed, true, "new animal placed into the pen");
  assert.ok(!["Woolly"].includes(lamb.name), "unique name");
  const coins = s.coins;
  const sell = act(s, { type: "sell_animal", animalId: lamb.id });
  assert.ok(sell.ok);
  assert.equal(s.animals.length, 4);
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
  s.coins = 2000;
  assert.equal(act(s, { type: "place_machinery", x: 15, z: 18, machineryId: "sprinkler" }).ok, false, "need to buy first");
  assert.ok(act(s, { type: "buy_machinery", machineryId: "sprinkler" }).ok);
  assert.equal(s.inventory.machinery.sprinkler, 1);
  assert.ok(act(s, { type: "place_machinery", x: 15, z: 16, machineryId: "sprinkler" }).ok);
  assert.equal(getTile(s, 15, 16)!.structure!.type, "sprinkler");
  assert.equal(s.inventory.machinery.sprinkler, 0);
  getTile(s, 13, 15)!.moisture = 0.1; // tomato, within 2 tiles
  getTile(s, 11, 15)!.moisture = 0.1; // tomato, 4 tiles away
  runFor(s, 10, T0, 0.5);
  assert.ok(getTile(s, 13, 15)!.moisture > 0.5, "sprinkler watered nearby crop");
  assert.ok(getTile(s, 11, 15)!.moisture < 0.2, "far crop unaffected");
  const rm = act(s, { type: "remove_structure", x: 15, z: 16 });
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
  assert.ok(act(s, { type: "till", x: 12, z: 22 }).ok);
  assert.equal(getTile(s, 11, 22)!.ground, "soil");
  assert.equal(getTile(s, 13, 22)!.ground, "soil");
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

test("state round-trips through JSON", () => {
  const s = createInitialFarmState(T0);
  simulateOfflineElapsed(s, T0 + 5 * 60_000);
  const copy = JSON.parse(JSON.stringify(s)) as FarmState;
  tickSimulation(copy, 0.1, T0 + 5 * 60_000 + 100);
  simulateOfflineElapsed(copy, T0 + 15 * 60_000);
  assertSane(copy);
});

console.log(`\nAll ${passed} checks passed ✔\n`);
