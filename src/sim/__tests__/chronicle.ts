/**
 * Chronicle systems: discoveries, branching stories, farm history.
 * Run: node --experimental-strip-types src/sim/__tests__/chronicle.ts
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { FarmState } from "../../lib/types";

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
const chronicle: typeof import("../chronicle") = await import("../chronicle");
const types: typeof import("../../lib/types") = await import("../../lib/types");
const { createInitialFarmState, applyPlayerAction } = engine;
const {
  afterChronicleAction,
  applyChronicle,
  buildWelcomeBackStory,
  encyclopediaPages,
  ensureChronicle,
  farmChronicle,
  pendingDiscoveries,
  tickChronicle,
} = chronicle;
const { getTile } = types;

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

function farm(now = T0): FarmState {
  return createInitialFarmState(now);
}

function firstGrass(state: FarmState) {
  const tile = state.tiles.find((t) => t.parcelId === "homestead" && t.ground === "grass" && !t.structure && !t.crop);
  assert.ok(tile, "homestead grass");
  return tile;
}

console.log("chronicle systems\n");

test("lazy init writes a compact chronicle onto a fresh farm", () => {
  const s = farm();
  assert.equal(farmChronicle(s), undefined);
  const c = ensureChronicle(s, T0);
  assert.equal(c.version, 1);
  assert.ok(c.album.length >= 1);
  assert.ok(c.clues.length >= 10);
  assert.equal(farmChronicle(s)?.discovered.length, 0);
});

test("JSON save roundtrip keeps discoveries and snapshots", () => {
  const s = farm();
  tickChronicle(s, 1, T0 + 1000);
  const c = ensureChronicle(s, T0 + 1000);
  c.discovered.push("fossil_ammonite");
  const copy = JSON.parse(JSON.stringify(s)) as FarmState;
  const restored = ensureChronicle(copy, T0 + 2000);
  assert.ok(restored.discovered.includes("fossil_ammonite"));
  assert.ok(restored.snapshots.length >= 1);
});

test("tilling can uncover a dig find and encyclopedia clues advance", () => {
  const s = farm();
  const tile = firstGrass(s);
  const tilled = applyPlayerAction(s, { type: "till", x: tile.x, z: tile.z }, T0);
  assert.ok(tilled.ok, tilled.message);
  let found = false;
  for (let i = 0; i < 80; i++) {
    const t = s.tiles.find((n) => n.parcelId === "homestead" && n.ground === "grass" && !n.structure);
    if (!t) break;
    applyPlayerAction(s, { type: "till", x: t.x, z: t.z }, T0 + i * 5000);
    afterChronicleAction(s, { type: "till", x: t.x, z: t.z }, T0 + i * 5000);
    if (pendingDiscoveries(s, T0).length > 0 || (farmChronicle(s)?.mysterySeeds ?? 0) > 0) {
      found = true;
      break;
    }
  }
  assert.ok(found, "repeated tilling eventually turns up a chronicle find");
  const pages = encyclopediaPages(s, T0);
  assert.ok(pages.some((p) => p.stage > 0 || p.unlocked));
});

test("collecting a spawned fossil unlocks the encyclopedia page", () => {
  const s = farm();
  const c = ensureChronicle(s, T0);
  c.activeDiscoveries.push({
    id: "disc-fossil-test",
    entryId: "fossil_ammonite",
    x: 12,
    z: 12,
    spawnedAt: T0,
    collected: false,
  });
  const coins = s.coins;
  const result = applyChronicle(s, { kind: "collect_discovery", discoveryId: "disc-fossil-test" }, T0);
  assert.ok(result.ok, result.message);
  assert.ok(c.discovered.includes("fossil_ammonite"));
  assert.ok(s.coins > coins);
});

test("foggy night can host the lantern peddler; trades wait through long ticks", () => {
  const s = farm();
  s.clock.weather = "fog";
  s.clock.timeOfDay = 0.92;
  const c = ensureChronicle(s, T0);
  let seen = false;
  for (let i = 0; i < 40; i++) {
    tickChronicle(s, 1, T0 + i * 16_000);
    if (c.fogMerchant) {
      seen = true;
      break;
    }
  }
  assert.ok(seen, "fog + night eventually draws the peddler");
  const departs = c.fogMerchant!.departsAt;
  tickChronicle(s, 30, T0 + 50_000);
  assert.ok(c.fogMerchant, "merchant stays while the player is away");
  assert.ok(c.fogMerchant!.departsAt > departs);
  const trade = applyChronicle(s, { kind: "trade_fog_merchant", offerId: "sell_story" }, T0 + 51_000);
  assert.ok(trade.ok, trade.message);
  const balance = s.coins;
  assert.equal(applyChronicle(s, { kind: "trade_fog_merchant", offerId: "sell_story" }, T0 + 51_001).ok, false);
  assert.equal(s.coins, balance);
  assert.ok(c.discovered.includes("fog_merchant"));
});

test("meteor shower leaves collectible fragments", () => {
  const s = farm();
  s.clock.season = "summer";
  s.clock.timeOfDay = 0.93;
  s.clock.weather = "sunny";
  const c = ensureChronicle(s, T0);
  c.nextMeteorAt = T0;
  let shower = false;
  for (let i = 0; i < 16; i++) {
    tickChronicle(s, 1, T0 + i * 141_000);
    if (c.meteorShower) {
      shower = true;
      break;
    }
  }
  assert.ok(shower, "summer night can start a meteor shower");
  tickChronicle(s, 1, c.meteorShower!.endsAt + 10);
  assert.equal(c.meteorShower, null);
  assert.ok(c.activeDiscoveries.some((d) => d.entryId === "meteor_shard" && !d.collected));
});

test("white deer needs mature forest; golden fish needs a healthy pond", () => {
  const s = farm();
  const c = ensureChronicle(s, T0);
  for (const tile of s.tiles) {
    if (tile.structure?.type === "wild_tree") tile.structure.treeAge = 0.2;
  }
  s.clock.timeOfDay = 0.3;
  s.clock.weather = "fog";
  for (let i = 0; i < 8; i++) tickChronicle(s, 1, T0 + i * 21_000);
  assert.equal(c.whiteDeer, null);

  s.unlockedParcels = [...s.unlockedParcels, "whispering_pines"];
  let mature = 0;
  for (const tile of s.tiles) {
    if (tile.parcelId === "whispering_pines" && tile.structure?.type === "wild_tree") {
      tile.structure.treeAge = 0.9;
      mature++;
    }
  }
  assert.ok(mature >= 3, "pines parcel has trees");
  let deer = false;
  for (let i = 0; i < 20; i++) {
    tickChronicle(s, 1, T0 + 200_000 + i * 21_000);
    if (c.whiteDeer) {
      deer = true;
      break;
    }
  }
  assert.ok(deer, "mature pines can host the pale deer");
  const seen = applyChronicle(s, { kind: "observe_white_deer" }, T0 + 700_000);
  assert.ok(seen.ok, seen.message);

  for (const tile of s.tiles) {
    if (tile.ground === "water" && tile.parcelId === "homestead") {
      tile.fish = { species: "carp", stockedAt: T0, growth: 0.6, fedBoost: 0.4, variantSeed: 0.2 };
    }
  }
  let gold = false;
  for (let i = 0; i < 24; i++) {
    tickChronicle(s, 1, T0 + 800_000 + i * 19_000);
    if (c.goldenFish) {
      gold = true;
      break;
    }
  }
  assert.ok(gold, "healthy stocked pond can show a golden fish");
});

test("buying an outer parcel marks ruins", () => {
  const s = farm();
  s.coins = 50_000;
  const bought = applyPlayerAction(s, { type: "buy_parcel", parcelId: "sunny_orchard" }, T0);
  assert.ok(bought.ok, bought.message);
  afterChronicleAction(s, { type: "buy_parcel", parcelId: "sunny_orchard" }, T0);
  const c = ensureChronicle(s, T0);
  assert.ok(c.ruins.some((r) => r.parcelId === "sunny_orchard"));
  const explored = applyChronicle(s, { kind: "explore_ruin", parcelId: "sunny_orchard" }, T0 + 10);
  assert.ok(explored.ok, explored.message);
  assert.ok(c.discovered.includes("parcel_ruins"));
});

test("whisperseed plants and harvests a unique bloom", () => {
  const s = farm();
  const tile = firstGrass(s);
  applyPlayerAction(s, { type: "till", x: tile.x, z: tile.z }, T0);
  const c = ensureChronicle(s, T0);
  c.mysterySeeds = 1;
  const planted = applyChronicle(s, { kind: "plant_mystery_seed", x: tile.x, z: tile.z }, T0);
  assert.ok(planted.ok, planted.message);
  assert.equal(c.mysteryPlots.length, 1);
  tickChronicle(s, 8, T0 + 8_000);
  for (let i = 0; i < 40; i++) tickChronicle(s, 8, T0 + 16_000 + i * 8_000);
  assert.ok((c.mysteryPlots[0]?.growth ?? 0) >= 1, "unique plant ripens");
  const harvested = applyChronicle(s, { kind: "harvest_unique_plant", x: tile.x, z: tile.z }, T0 + 400_000);
  assert.ok(harvested.ok, harvested.message);
  assert.equal(c.mysteryPlots.length, 0);
  assert.ok(c.discovered.some((id) => id === "moonpetal" || id === "starlace" || id === "hearthvine"));
});

test("story choices branch and circus contracts pay without offline punishment", () => {
  const s = farm();
  const c = ensureChronicle(s, T0);
  c.activeStory = {
    id: "story-storm",
    kind: "storm_prep",
    title: "A heavy sky is coming",
    body: "Rough weather.",
    startedAt: T0,
    expiresAt: T0 + 180_000,
  };
  const risk = applyChronicle(s, { kind: "choose_story", storyId: "story-storm", choiceId: "accept_risk" }, T0 + 10);
  assert.ok(risk.ok, risk.message);
  assert.equal(c.activeStory, null);
  assert.equal(c.storyLog.at(-1)?.choiceId, "accept_risk");

  c.activeStory = {
    id: "story-sheep",
    kind: "stray_sheep",
    title: "A sheep at the lane",
    body: "Wool.",
    startedAt: T0,
    expiresAt: T0 + 180_000,
  };
  const animals = s.animals.length;
  s.coins = 80;
  const bought = applyChronicle(s, { kind: "choose_story", storyId: "story-sheep", choiceId: "buy_sheep" }, T0 + 20);
  assert.ok(bought.ok, bought.message);
  assert.equal(s.animals.length, animals + 1);

  c.activeStory = {
    id: "story-dam",
    kind: "beaver_dam",
    title: "A beaver has been busy",
    body: "Dam.",
    startedAt: T0,
    expiresAt: T0 + 180_000,
  };
  const wetland = applyChronicle(s, { kind: "choose_story", storyId: "story-dam", choiceId: "keep_wetland" }, T0 + 30);
  assert.ok(wetland.ok, wetland.message);
  assert.equal(c.wetlandKept, true);

  s.inventory.harvest.pumpkin = 8;
  c.activeStory = {
    id: "story-circus",
    kind: "circus_pumpkins",
    title: "The circus wants pumpkins",
    body: "Wagon.",
    startedAt: T0,
    expiresAt: T0 + 180_000,
    contractPumpkins: 8,
  };
  const accept = applyChronicle(s, { kind: "choose_story", storyId: "story-circus", choiceId: "accept_contract" }, T0 + 40);
  assert.ok(accept.ok, accept.message);
  const due = c.circusDueAt;
  tickChronicle(s, 40, T0 + 50_000);
  assert.ok(c.circusDueAt > due, "offline time does not eat the contract");
  const coins = s.coins;
  const paid = applyChronicle(s, { kind: "fulfill_circus_contract" }, T0 + 51_000);
  assert.ok(paid.ok, paid.message);
  assert.ok(s.coins > coins);
  assert.equal(s.inventory.harvest.pumpkin, 0);
});

test("unanswered stories expire gently and never drain coins", () => {
  const s = farm();
  const coins = s.coins;
  const c = ensureChronicle(s, T0);
  c.activeStory = {
    id: "story-wait",
    kind: "harvest_fiddler",
    title: "A fiddler at the gate",
    body: "Tune.",
    startedAt: T0,
    expiresAt: T0 + 1000,
  };
  tickChronicle(s, 1, T0 + 2000);
  assert.equal(c.activeStory, null);
  assert.equal(s.coins, coins);
});

test("history snapshots stay bounded; footprints expire; elders are remembered", () => {
  const s = farm();
  const c = ensureChronicle(s, T0);
  for (let i = 0; i < 60; i++) {
    s.clock.dayCount = i;
    tickChronicle(s, 1, T0 + i * 50_000);
  }
  assert.ok(c.snapshots.length <= 48);
  assert.equal(c.snapshots[0].map?.length, s.tiles.length);
  assert.ok(c.snapshots.length >= 2);

  s.clock.weather = "rain";
  s.clock.rainIntensity = 0.8;
  tickChronicle(s, 1, T0 + 4_000_000);
  assert.ok(c.footprints.length > 0);
  s.clock.weather = "sunny";
  s.clock.rainIntensity = 0;
  tickChronicle(s, 1, T0 + 4_000_000 + 120_000);
  assert.equal(c.footprints.length, 0);

  const animal = s.animals[0];
  assert.ok(animal);
  c.residents = [{ animalId: animal.id, name: animal.name, firstSeenAt: T0 }];
  tickChronicle(s, 1, T0 + 8 * 720_000 + 10);
  assert.ok(c.album.some((p) => p.illustration === "elder"));
});

test("welcome-back story mentions waiting finds and stays kind", () => {
  const s = farm();
  const c = ensureChronicle(s, T0);
  c.activeDiscoveries.push({
    id: "disc-wait",
    entryId: "antique_button",
    x: 11,
    z: 11,
    spawnedAt: T0,
    collected: false,
  });
  const story = buildWelcomeBackStory(s, T0 + 1000);
  assert.ok(story.length > 20);
  assert.match(story, /glinting|meadow|Rowan|duck|frog|choice|bloom|elder/i);
});

test("inspecting a clue never requires a discovery first", () => {
  const s = farm();
  const result = applyChronicle(s, { kind: "inspect_clue", entryId: "white_deer" }, T0);
  assert.ok(result.ok, result.message);
  assert.ok((result.message ?? "").length > 8);
});

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed (${passed} passed):\n  - ${failures.join("\n  - ")}\n`);
  process.exit(1);
}
console.log(`\nAll ${passed} chronicle checks passed ✔\n`);
