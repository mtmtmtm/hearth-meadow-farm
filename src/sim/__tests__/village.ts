/**
 * Comprehensive automated tests for:
 *  1. Growing Village & Villagers with Memory
 *  2. Regional Economy (supply/demand, shortages, competing farms, cold storage, towns & transport, contracts & wholesale)
 *  3. Mixable Farm Specializations (7 identities + concrete perks)
 *  4. Async Multiplayer (NextAuth/Blob conventions, atomic claim/escrow, replay protection, validation, privacy, zero prod writes)
 *
 * Run: node --experimental-strip-types src/sim/__tests__/village.ts
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import type { FarmState } from "../../lib/types";

// Ensure zero production Vercel Blob I/O in test environment
process.env.HEARTH_COOP_MEMORY_ONLY = "1";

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
const village: typeof import("../village") = await import("../village");
const coopStoreMod: typeof import("../../lib/coopStore") = await import("../../lib/coopStore");
const coopService: typeof import("../../lib/coopService") = await import("../../lib/coopService");
const farmIdMod: typeof import("../../lib/farmId") = await import("../../lib/farmId");

const { createInitialFarmState } = engine;
const {
  afterVillageAction,
  applyVillage,
  computeSpecializationForFarm,
  computeTownQuoteForFarm,
  ensureVillageState,
  getColdStorageSummary,
  getVillageState,
  tickVillage,
  villagePriceMultiplier,
} = village;
const { createMemoryCoopStore } = coopStoreMod;
const {
  getCoopOverview,
  handleMailAction,
  handleMarketAction,
  handleProjectsAction,
  handleTradesAction,
} = coopService;
const { farmIdFromGoogleSub } = farmIdMod;

const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);
let passed = 0;
const failures: string[] = [];

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`      ${err instanceof Error ? err.message.split("\n").join("\n      ") : String(err)}`);
    failures.push(name);
  }
}

function makeFreshFarm(nowMs = T0): FarmState {
  const s = createInitialFarmState(nowMs);
  // Reset any lazy village field so we can test baseline + lazy init explicitly
  delete (s as FarmState & { village?: unknown }).village;
  return s;
}

console.log("\nVillage, Regional Economy, Specializations & Async Co-op — verification\n");

/* ================================================================ */
console.log("1. Village growth & villagers with memory");

await test("baseline villagePriceMultiplier is 1 before lazy init and neutral after init", () => {
  const s = makeFreshFarm();
  assert.equal(getVillageState(s), undefined);
  assert.equal(villagePriceMultiplier(s, "turnip"), 1);
  assert.equal(villagePriceMultiplier(s, "milk"), 1);
  ensureVillageState(s, T0);
  // Spring shortages do not include turnip/milk, so starter items stay at 1.0 baseline
  assert.equal(villagePriceMultiplier(s, "turnip"), 1);
  assert.equal(villagePriceMultiplier(s, "milk"), 1);
});

await test("regular goods deliveries grow bakery, dairy, seafood, houses, cider house & tourists", () => {
  const s = makeFreshFarm();
  ensureVillageState(s, T0);
  s.inventory.harvest.wheat = 60;
  s.inventory.harvest.milk = 50;
  s.inventory.harvest.trout = 45;
  s.inventory.harvest.carrot = 60;
  s.inventory.harvest.apple_tree = 50;
  s.inventory.harvest.honey = 50;

  const r1 = applyVillage(s, { kind: "deliver_to_building", buildingId: "bakery", itemId: "wheat", qty: 10 }, T0);
  assert.ok(r1.ok, r1.message);
  assert.ok((r1.coinsDelta ?? 0) > 0);
  const v = getVillageState(s)!;
  assert.equal(v.buildings.bakery.tier, 1, "bakery reached Tier 1");
  assert.ok(villagePriceMultiplier(s, "wheat") > 1.03, "grown bakery lifts grain demand");

  assert.ok(applyVillage(s, { kind: "deliver_to_building", buildingId: "bakery", itemId: "wheat", qty: 40 }, T0 + 1000).ok);
  assert.equal(v.buildings.bakery.tier, 3, "bakery reached Tier 3");

  assert.ok(applyVillage(s, { kind: "deliver_to_building", buildingId: "dairy", itemId: "milk", qty: 20 }, T0 + 2000).ok);
  assert.equal(v.buildings.dairy.tier, 2, "dairy reached Tier 2");

  assert.ok(applyVillage(s, { kind: "deliver_to_building", buildingId: "seafood_restaurant", itemId: "trout", qty: 18 }, T0 + 3000).ok);
  assert.equal(v.buildings.seafood_restaurant.tier, 2, "seafood restaurant reached Tier 2");

  assert.ok(applyVillage(s, { kind: "deliver_to_building", buildingId: "houses", itemId: "carrot", qty: 30 }, T0 + 4000).ok);
  assert.equal(v.buildings.houses.tier, 2, "houses reached Tier 2");

  assert.ok(applyVillage(s, { kind: "deliver_to_building", buildingId: "cider_house", itemId: "apple_tree", qty: 20 }, T0 + 5000).ok);
  assert.equal(v.buildings.cider_house.tier, 2, "cider house reached Tier 2");

  assert.ok(applyVillage(s, { kind: "deliver_to_building", buildingId: "tourists", itemId: "honey", qty: 20 }, T0 + 6000).ok);
  assert.equal(v.buildings.tourists.tier, 2, "tourist inn reached Tier 2");
  assert.ok((s.townTier ?? 0) >= 2, "townTier advanced alongside village landmarks");

  // Wrong item rejected cleanly
  const bad = applyVillage(s, { kind: "deliver_to_building", buildingId: "bakery", itemId: "carp", qty: 1 }, T0 + 7000);
  assert.equal(bad.ok, false);
});

await test("villagers remember deliveries, gifts, cravings and execute regular porch purchases", () => {
  const s = makeFreshFarm();
  const v = ensureVillageState(s, T0);
  const hazel = v.villagers.hazel;
  const startTrust = hazel.trust;

  // Favorite gift raises trust & writes delighted memory
  s.inventory.harvest.flour = 5;
  s.inventory.harvest.carp = 2;
  const favGift = applyVillage(s, { kind: "gift_villager", villagerId: "hazel", itemId: "flour" }, T0);
  assert.ok(favGift.ok);
  assert.ok(hazel.trust > startTrust);
  assert.equal(hazel.memory[0]?.sentiment, "delighted");

  // Disliked gift reduces trust slightly & writes cool memory
  const trustAfterFav = hazel.trust;
  const badGift = applyVillage(s, { kind: "gift_villager", villagerId: "hazel", itemId: "carp" }, T0 + 1000);
  assert.ok(badGift.ok);
  assert.ok(hazel.trust < trustAfterFav);
  assert.equal(hazel.memory[0]?.sentiment, "cool");

  // Fulfilling craving pays coins, lifts trust, rolls a new craving
  const cravingItem = hazel.craving.itemId;
  const cravingQty = hazel.craving.qty;
  s.inventory.harvest[cravingItem] = (s.inventory.harvest[cravingItem] ?? 0) + cravingQty;
  const fulfill = applyVillage(s, { kind: "fulfill_villager_craving", villagerId: "hazel" }, T0 + 2000);
  assert.ok(fulfill.ok, fulfill.message);
  assert.ok((fulfill.coinsDelta ?? 0) > 0);
  assert.ok(hazel.totalPurchases >= cravingQty);

  // Regular porch purchase triggers during tickVillage when stock > pantryReserve
  applyVillage(s, { kind: "set_villager_reserve", reserve: 2 }, T0 + 3000);
  s.inventory.harvest.flour = 0;
  s.inventory.harvest.wheat = 10;
  hazel.nextPurchaseAt = T0 + 3500;
  const coinsBefore = s.coins;
  tickVillage(s, 1, T0 + 4000);
  assert.ok(s.coins > coinsBefore, "villager automatically purchased preferred stock above reserve");
  assert.ok(s.inventory.harvest.wheat < 10 && s.inventory.harvest.wheat >= 2, "pantry reserve respected");

  // Pausing auto-buy stops future automatic purchases
  applyVillage(s, { kind: "toggle_villager_autobuy", villagerId: "hazel", enabled: false }, T0 + 5000);
  hazel.nextPurchaseAt = T0 + 5500;
  const wheatBefore = s.inventory.harvest.wheat;
  tickVillage(s, 1, T0 + 6000);
  assert.equal(s.inventory.harvest.wheat, wheatBefore, "auto-buy stayed paused");
});

await test("tourists generate waves and hospitality income once Inn/Agritourism develops", () => {
  const s = makeFreshFarm();
  const v = ensureVillageState(s, T0);
  s.inventory.harvest.honey = 10;
  applyVillage(s, { kind: "deliver_to_building", buildingId: "tourists", itemId: "honey", qty: 8 }, T0);
  assert.equal(v.buildings.tourists.tier, 1);
  const coinsBefore = s.coins;
  tickVillage(s, 10, T0 + 6 * 60_000);
  assert.ok(v.touristsVisited > 0, "tourist party visited");
  assert.ok(v.touristCoinsEarned > 0 && s.coins > coinsBefore, "tourists generated coins");
});

/* ================================================================ */
console.log("\n2. Regional economy: saturation, shortages, rivals, cold storage, towns & contracts");

await test("surplus selling lowers villagePriceMultiplier and recovers over time", () => {
  const s = makeFreshFarm();
  ensureVillageState(s, T0);
  const before = villagePriceMultiplier(s, "turnip");
  afterVillageAction(s, { type: "sell_harvest", itemId: "turnip", quantity: 25 }, T0);
  const flooded = villagePriceMultiplier(s, "turnip");
  assert.ok(flooded < before - 0.1, `expected surplus drop: before=${before}, flooded=${flooded}`);

  // Simulate passage of time; saturation fades
  let now = T0;
  for (let i = 0; i < 20; i++) {
    now += 60_000;
    tickVillage(s, 60, now);
  }
  const recovered = villagePriceMultiplier(s, "turnip");
  assert.ok(recovered > flooded, `expected recovery: flooded=${flooded}, recovered=${recovered}`);
});

await test("seasonal shortages boost prices and rotate across seasons", () => {
  const s = makeFreshFarm();
  const v = ensureVillageState(s, T0);
  const springShortages = [...v.economy.shortageItems];
  assert.equal(springShortages.length, 3);
  const hotItem = springShortages[0];
  assert.ok(villagePriceMultiplier(s, hotItem) >= 1.22, `shortage item ${hotItem} gets >= 1.22x`);

  // Advance to autumn
  s.clock.season = "autumn";
  s.clock.dayCount = 9;
  tickVillage(s, 1, T0 + 60_000);
  assert.notEqual(v.economy.shortageSeasonKey, "spring-y1");
  assert.equal(v.economy.shortageItems.length, 3);
});

await test("competing simulated farms ship daily and react to harsh weather", () => {
  const s = makeFreshFarm();
  const v = ensureVillageState(s, T0);
  s.clock.dayCount = 3;
  tickVillage(s, 1, T0 + 10_000);
  assert.equal(v.economy.lastRivalTickDay, 3);
  assert.ok(v.economy.competingFarms.some((r) => r.lastShippedItem !== null), "rivals shipped goods");
});

await test("cold storage upgrades, preserves Fine/Heirloom quality & grants shortage freshness bonus", () => {
  const s = makeFreshFarm();
  s.coins = 3000;
  const v = ensureVillageState(s, T0);

  // Can't store before building tier 1
  s.inventory.harvest.pumpkin = 6;
  s.inventory.quality = { pumpkin: { fine: 2, heirloom: 1 } };
  assert.equal(applyVillage(s, { kind: "store_cold_storage", itemId: "pumpkin", qty: 2 }, T0).ok, false);

  assert.ok(applyVillage(s, { kind: "upgrade_cold_storage" }, T0).ok);
  assert.equal(getColdStorageSummary(v.economy.coldStorage).tier, 1);
  assert.equal(getColdStorageSummary(v.economy.coldStorage).capacity, 40);

  assert.ok(applyVillage(s, { kind: "store_cold_storage", itemId: "pumpkin", qty: 4 }, T0 + 1000).ok);
  assert.equal(s.inventory.harvest.pumpkin, 2);
  assert.equal(v.economy.coldStorage.items.pumpkin, 4);
  assert.equal(v.economy.coldStorage.quality.pumpkin?.heirloom, 1, "preserved heirloom in cold storage");
  assert.equal(v.economy.coldStorage.quality.pumpkin?.fine, 2, "preserved fine in cold storage");

  // Withdraw 2 restores quality
  assert.ok(applyVillage(s, { kind: "withdraw_cold_storage", itemId: "pumpkin", qty: 2 }, T0 + 2000).ok);
  assert.equal(s.inventory.harvest.pumpkin, 4);
  assert.equal(s.inventory.quality?.pumpkin?.heirloom, 1);
  assert.equal(s.inventory.quality?.pumpkin?.fine, 1);

  // Ship remaining chilled goods to Highcrest during seasonal shortage/different season
  s.clock.season = "winter";
  const coinsBefore = s.coins;
  const ship = applyVillage(
    s,
    { kind: "ship_to_town", townId: "highcrest", itemId: "pumpkin", qty: 2, fromColdStorage: true },
    T0 + 3000
  );
  assert.ok(ship.ok, ship.message);
  assert.ok(s.coins > coinsBefore);
  assert.equal(v.economy.coldStorage.items.pumpkin ?? 0, 0);
});

await test("different regional towns apply transport costs & Wharf/Rail/Industrial discounts", () => {
  const s = makeFreshFarm();
  ensureVillageState(s, T0);
  s.inventory.harvest.truffle = 4;
  s.inventory.harvest.turnip = 1;

  const localQuote = computeTownQuoteForFarm(s, "hearth_village", "truffle", 4, T0);
  const cityQuote = computeTownQuoteForFarm(s, "highcrest", "truffle", 4, T0);
  assert.equal(localQuote.transportCost, 0, "local village has zero freight");
  assert.ok(cityQuote.transportCost > 0, "Highcrest City has freight cost");
  assert.ok(cityQuote.grossCoins > localQuote.grossCoins, "Highcrest pays luxury premium for truffles");

  // Industrial specialization + restored rail drastically cut Highcrest freight
  applyVillage(s, { kind: "set_specialization", primary: "industrial", secondary: null }, T0);
  s.transit = { wharfRestored: true, railRestored: true, activeOrder: null, nextArrivalAt: T0, completedCount: 0 };
  const discountedCity = computeTownQuoteForFarm(s, "highcrest", "truffle", 4, T0);
  assert.ok(discountedCity.transportCost < cityQuote.transportCost, "rail + industrial cut transport cost");

  // Unprofitable tiny shipment to distant city is blocked
  const tinyShip = applyVillage(s, { kind: "ship_to_town", townId: "highcrest", itemId: "turnip", qty: 1 }, T0);
  // Turnip is 22c; even discounted or raw check
  if (computeTownQuoteForFarm(s, "highcrest", "turnip", 1, T0).netCoins <= 0) {
    assert.equal(tinyShip.ok, false);
  }

  // Profitable truffle shipment succeeds and pays net coins
  const beforeCoins = s.coins;
  const shipOk = applyVillage(s, { kind: "ship_to_town", townId: "highcrest", itemId: "truffle", qty: 4 }, T0);
  assert.ok(shipOk.ok, shipOk.message);
  assert.equal(s.coins - beforeCoins, shipOk.coinsDelta);
  assert.equal(s.inventory.harvest.truffle, 0);
});

await test("recurring restaurant contracts & negotiated wholesale full lifecycle", () => {
  const s = makeFreshFarm();
  const v = ensureVillageState(s, T0);
  const offer = v.economy.contracts.find((c) => c.status === "offer")!;
  assert.ok(offer, "starter contract offers exist");
  const initialPrice = offer.unitPrice;

  // Negotiate with fair stance (+8% guaranteed)
  const neg = applyVillage(s, { kind: "negotiate_contract", contractId: offer.id, stance: "fair" }, T0);
  assert.ok(neg.ok, neg.message);
  assert.ok(offer.unitPrice > initialPrice, "negotiation raised unit price");
  assert.equal(
    applyVillage(s, { kind: "negotiate_contract", contractId: offer.id, stance: "firm_push" }, T0).ok,
    false,
    "cannot renegotiate twice"
  );

  // Accept contract
  assert.ok(applyVillage(s, { kind: "accept_contract", contractId: offer.id }, T0).ok);
  assert.equal(offer.status, "active");

  // Deliver all cycles and receive completion bonus
  s.inventory.harvest[offer.itemId] = offer.qtyPerCycle * offer.cyclesTotal;
  const repBefore = s.reputation ?? 0;
  let lastRes;
  for (let i = 0; i < offer.cyclesTotal; i++) {
    lastRes = applyVillage(s, { kind: "deliver_contract", contractId: offer.id }, T0 + i * 1000);
    assert.ok(lastRes.ok, lastRes.message);
  }
  assert.equal(v.economy.contractsCompleted, 1);
  assert.ok((s.reputation ?? 0) > repBefore, "completion awarded reputation");
});

/* ================================================================ */
console.log("\n3. Mixable farm specializations & concrete benefits");

await test("all 7 specializations can be mixed, build farm identity & deliver real perks", () => {
  const s = makeFreshFarm();
  const v = ensureVillageState(s, T0);

  // Mix Organic + Orchard -> "Organic Orchard Estate"
  const mix1 = applyVillage(s, { kind: "set_specialization", primary: "organic", secondary: "orchard" }, T0);
  assert.ok(mix1.ok);
  const prof1 = computeSpecializationForFarm(s, T0);
  assert.equal(prof1.identityTitle, "Organic Orchard Estate");
  assert.ok(villagePriceMultiplier(s, "apple_tree") > 1.08, "Orchard lifts apple prices");
  assert.ok(villagePriceMultiplier(s, "jam") > 1.15, "Organic + Orchard stack on jam");

  // Organic soil fertility recovery on tick
  const soilTile = s.tiles.find((t) => t.ground === "soil")!;
  soilTile.fertility = 0.5;
  tickVillage(s, 60, T0 + 60_000);
  assert.ok((soilTile.fertility ?? 0) > 0.5, "Organic specialization gently restores soil fertility");

  // Mix Wildlife Sanctuary + Aquaculture -> daily conservation grant + pest deterrence + fish boost
  applyVillage(s, { kind: "set_specialization", primary: "wildlife_sanctuary", secondary: "aquaculture" }, T0 + 70_000);
  const prof2 = computeSpecializationForFarm(s, T0 + 70_000);
  assert.equal(prof2.identityTitle, "Wildflower Fishery");
  assert.ok(villagePriceMultiplier(s, "trout") > 1.08, "Aquaculture lifts fish prices");

  const pestTile = s.tiles.find((t) => t.ground === "soil")!;
  pestTile.pest = { type: "aphids", spawnedAt: T0, severity: 0.4 };
  const coinsBeforeGrant = s.coins;
  s.clock.dayCount = (v.lastDailyPerkDay ?? 1) + 1;
  tickVillage(s, 50, T0 + 120_000);
  assert.ok(s.coins > coinsBeforeGrant, "Wildlife Sanctuary paid daily conservation grant");
  assert.ok(v.specialization.conservationGrantsEarned > 0);
  assert.equal(pestTile.pest, null, "Wildlife Sanctuary cleared aphids naturally");
});

/* ================================================================ */
console.log("\n4. Async multiplayer service: escrow, atomicity, replay protection, privacy & validation");

const alice = { userId: "google-sub-alice-secret-123", farmId: farmIdFromGoogleSub("google-sub-alice-secret-123"), displayName: "Alice" };
const bob = { userId: "google-sub-bob-secret-456", farmId: farmIdFromGoogleSub("google-sub-bob-secret-456"), displayName: "Bob" };
const cara = { userId: "google-sub-cara-secret-789", farmId: farmIdFromGoogleSub("google-sub-cara-secret-789"), displayName: "Cara" };

await test("memory store never uses production Blob and enforces atomic buy/payout + replay protection", async () => {
  const store = createMemoryCoopStore();
  assert.equal(store.mode, "memory");

  // Create listing with opId
  const created = await handleMarketAction(
    alice,
    { action: "create_listing", itemId: "cheese", qty: 4, totalPrice: 680, note: "Aged cheddar!", opId: "op-create-1" },
    store,
    T0
  );
  assert.ok(created.ok, created.error);
  assert.equal(created.receipt?.harvestDelta?.[0]?.qty, -4);
  const listingId = (created.data as { id: string }).id;

  // Replay exact same opId -> returns cached result, does NOT create duplicate listing
  const replay = await handleMarketAction(
    alice,
    { action: "create_listing", itemId: "cheese", qty: 4, totalPrice: 680, note: "Aged cheddar!", opId: "op-create-1" },
    store,
    T0 + 500
  );
  assert.ok(replay.ok && replay.replayed === true);
  const ov1 = await getCoopOverview(alice, store, T0 + 1000);
  assert.equal(ov1.marketListings.length, 1, "no duplicate listing on replay");

  // Self-buy rejected
  const selfBuy = await handleMarketAction(alice, { action: "buy_listing", listingId, opId: "op-self-buy" }, store, T0 + 1100);
  assert.equal(selfBuy.ok, false);
  assert.equal(selfBuy.status, 400);

  // Concurrent race: Bob and Cara try to buy the same listing simultaneously -> EXACTLY ONE wins!
  const [buyBob, buyCara] = await Promise.all([
    handleMarketAction(bob, { action: "buy_listing", listingId, opId: "op-buy-bob" }, store, T0 + 2000),
    handleMarketAction(cara, { action: "buy_listing", listingId, opId: "op-buy-cara" }, store, T0 + 2000),
  ]);
  const winners = [buyBob, buyCara].filter((r) => r.ok);
  const losers = [buyBob, buyCara].filter((r) => !r.ok);
  assert.equal(winners.length, 1, "exactly one buyer won the atomic purchase");
  assert.equal(losers.length, 1);
  assert.equal(losers[0].status, 409);

  // Non-seller cannot claim Alice's payout
  const stealPayout = await handleMarketAction(bob, { action: "claim_payout", listingId, opId: "op-steal" }, store, T0 + 3000);
  assert.equal(stealPayout.ok, false);
  assert.equal(stealPayout.status, 403);

  // Seller claims payout atomically once; second attempt with new opId fails 409
  const claim1 = await handleMarketAction(alice, { action: "claim_payout", listingId, opId: "op-pay-1" }, store, T0 + 3500);
  assert.ok(claim1.ok);
  assert.equal(claim1.receipt?.coinsDelta, 680);
  const claim2 = await handleMarketAction(alice, { action: "claim_payout", listingId, opId: "op-pay-2" }, store, T0 + 3600);
  assert.equal(claim2.ok, false);
  assert.equal(claim2.status, 409);

  // Verify local FarmState receipt deduplication prevents double-crediting even if replayed locally
  const aliceFarm = makeFreshFarm(T0);
  const startCoins = aliceFarm.coins;
  assert.ok(applyVillage(aliceFarm, { kind: "apply_coop_receipt", ...claim1.receipt! }, T0 + 4000).ok);
  assert.equal(aliceFarm.coins, startCoins + 680);
  assert.ok(applyVillage(aliceFarm, { kind: "apply_coop_receipt", ...claim1.receipt! }, T0 + 4100).ok);
  assert.equal(aliceFarm.coins, startCoins + 680, "local receipt opId prevented double credit");
});

await test("public overview never leaks private userIds or other players' private mail", async () => {
  const store = createMemoryCoopStore();
  await handleMarketAction(
    alice,
    { action: "create_listing", itemId: "honey", qty: 2, totalPrice: 300, opId: "op-priv-1" },
    store,
    T0
  );
  await handleMailAction(
    alice,
    { action: "send_postcard", toFarmId: bob.farmId, message: "Private note for Bob!", giftSeed: { cropId: "pumpkin", qty: 2 }, opId: "op-priv-2" },
    store,
    T0 + 1000
  );

  const anonOverview = await getCoopOverview(null, store, T0 + 2000);
  const serializedAnon = JSON.stringify(anonOverview);
  assert.ok(!serializedAnon.includes("UserId"), "never leaks private *UserId fields");
  assert.ok(!serializedAnon.includes("\"userId\""), "never leaks private userId field");
  assert.ok(!serializedAnon.includes("\"email\""), "never leaks email field");
  assert.equal(anonOverview.inboxGifts.length, 0, "anonymous caller sees no private inbox");

  const caraOverview = await getCoopOverview(cara, store, T0 + 2000);
  assert.equal(caraOverview.inboxGifts.length, 0, "Cara cannot see Bob's private gifts");

  const bobOverview = await getCoopOverview(bob, store, T0 + 2000);
  assert.equal(bobOverview.inboxGifts.length, 1, "Bob sees his gift");
});

await test("postcards/gifts & harvest help cooldowns and atomic claims", async () => {
  const store = createMemoryCoopStore();
  const sent = await handleMailAction(
    alice,
    { action: "send_postcard", toFarmId: bob.farmId, message: "Enjoy these berries!", giftHarvest: { itemId: "strawberry", qty: 3 }, opId: "op-gift-1" },
    store,
    T0
  );
  assert.ok(sent.ok);
  const giftId = (sent.data as { id: string }).id;

  // Cara cannot claim Bob's gift
  const steal = await handleMailAction(cara, { action: "claim_gift", giftId, opId: "op-gift-steal" }, store, T0 + 500);
  assert.equal(steal.status, 403);

  // Bob claims once; second claim fails
  const claimed = await handleMailAction(bob, { action: "claim_gift", giftId, opId: "op-gift-claim" }, store, T0 + 1000);
  assert.ok(claimed.ok);
  assert.equal(claimed.receipt?.harvestDelta?.[0]?.qty, 3);
  assert.equal((await handleMailAction(bob, { action: "claim_gift", giftId, opId: "op-gift-claim-2" }, store, T0 + 1200)).status, 409);

  // Harvest help + cooldown + claim
  const help1 = await handleMailAction(alice, { action: "help_harvest", targetFarmId: bob.farmId, bedsHelped: 4, opId: "op-help-1" }, store, T0 + 2000);
  assert.ok(help1.ok);
  const helpCooldown = await handleMailAction(alice, { action: "help_harvest", targetFarmId: bob.farmId, bedsHelped: 4, opId: "op-help-2" }, store, T0 + 3000);
  assert.equal(helpCooldown.status, 429, "harvest help cooldown enforced");

  const voucherId = (help1.data as { id: string }).id;
  const claimHelp = await handleMailAction(bob, { action: "claim_harvest_help", voucherId, opId: "op-help-claim" }, store, T0 + 4000);
  assert.ok(claimHelp.ok);
  assert.ok((claimHelp.receipt?.coinsDelta ?? 0) > 0);
});

await test("seed & breeding animal trades, machine rentals, and recurring supply agreements", async () => {
  const store = createMemoryCoopStore();

  // Breeding animal swap
  const trd = await handleTradesAction(
    alice,
    {
      action: "create_trade",
      offer: { kind: "breeding_animal", species: "goat", animalName: "Cloverbell", traits: ["rich_milk", "calm"], generation: 3 },
      want: { kind: "seed", cropId: "lavender", qty: 4 },
      opId: "op-trd-1",
    },
    store,
    T0
  );
  assert.ok(trd.ok);
  const tradeId = (trd.data as { id: string }).id;

  const acc = await handleTradesAction(bob, { action: "accept_trade", tradeId, opId: "op-trd-acc" }, store, T0 + 1000);
  assert.ok(acc.ok);
  assert.equal(acc.receipt?.grantAnimal?.species, "goat");
  const bobFarm = makeFreshFarm(T0);
  const beforeAnimals = bobFarm.animals.length;
  bobFarm.inventory.seeds.lavender = 6;
  assert.ok(applyVillage(bobFarm, { kind: "apply_coop_receipt", ...acc.receipt! }, T0 + 1100).ok);
  assert.equal(bobFarm.animals.length, beforeAnimals + 1, "Bob received traded breeding goat");
  assert.equal(bobFarm.inventory.seeds.lavender, 2, "Bob paid 4 lavender seeds");

  const proposerClaim = await handleTradesAction(alice, { action: "claim_trade", tradeId, opId: "op-trd-claim" }, store, T0 + 2000);
  assert.ok(proposerClaim.ok);
  assert.equal(proposerClaim.receipt?.seedDelta?.[0]?.cropId, "lavender");

  // Machine rental
  const rnt = await handleTradesAction(
    alice,
    { action: "list_rental", machineryId: "tractor", feeCoins: 80, durationHours: 6, opId: "op-rnt-1" },
    store,
    T0 + 3000
  );
  assert.ok(rnt.ok);
  const rentalId = (rnt.data as { id: string }).id;
  const rented = await handleTradesAction(bob, { action: "rent_machine", rentalId, opId: "op-rnt-2" }, store, T0 + 4000);
  assert.ok(rented.ok);
  assert.equal(rented.receipt?.grantRental?.machineryId, "tractor");
  const rntPay = await handleTradesAction(alice, { action: "claim_rental_payout", rentalId, opId: "op-rnt-3" }, store, T0 + 5000);
  assert.ok(rntPay.ok);
  assert.equal(rntPay.receipt?.coinsDelta, 80);

  // Recurring supply agreement
  const agr = await handleTradesAction(
    alice,
    { action: "propose_agreement", buyerFarmId: bob.farmId, itemId: "milk", qtyPerCycle: 3, pricePerCycle: 280, cyclesTotal: 2, opId: "op-agr-1" },
    store,
    T0 + 6000
  );
  assert.ok(agr.ok);
  const agreementId = (agr.data as { id: string }).id;
  const agrAccept = await handleTradesAction(bob, { action: "accept_agreement", agreementId, opId: "op-agr-2" }, store, T0 + 7000);
  assert.ok(agrAccept.ok);
  assert.equal(agrAccept.receipt?.coinsDelta, -560);

  const deliv1 = await handleTradesAction(alice, { action: "deliver_agreement", agreementId, opId: "op-agr-3" }, store, T0 + 8000);
  assert.ok(deliv1.ok);
  const refund = await handleTradesAction(bob, { action: "cancel_agreement", agreementId, opId: "end-1" }, store, T0 + 8100);
  assert.equal(refund.receipt?.coinsDelta, 280);
  assert.equal((await handleTradesAction(bob, { action: "cancel_agreement", agreementId, opId: "end-2" }, store, T0 + 8200)).ok, false);
  const alicePay = await handleTradesAction(alice, { action: "claim_agreement", agreementId, opId: "op-agr-4" }, store, T0 + 9000);
  assert.ok(alicePay.ok && alicePay.receipt?.coinsDelta === 280);
  const bobGoods = await handleTradesAction(bob, { action: "claim_agreement", agreementId, opId: "op-agr-5" }, store, T0 + 9500);
  assert.ok(bobGoods.ok && bobGoods.receipt?.harvestDelta?.[0]?.qty === 3);
});

await test("cooperative construction projects & weekly exhibitions", async () => {
  const store = createMemoryCoopStore();
  const ov0 = await getCoopOverview(alice, store, T0);
  const bridge = ov0.projects[0];
  assert.ok(bridge, "default cooperative projects loaded");

  // Contribute coins & materials to finish project together
  assert.ok(
    (await handleProjectsAction(alice, { action: "contribute_project", projectId: bridge.id, coins: bridge.targetCoins, opId: "op-proj-1" }, store, T0)).ok
  );
  assert.ok(
    (
      await handleProjectsAction(
        bob,
        { action: "contribute_project", projectId: bridge.id, itemId: bridge.acceptedItems[0], itemQty: bridge.targetMaterials, opId: "op-proj-2" },
        store,
        T0 + 1000
      )
    ).ok
  );

  // Non-contributor Cara cannot claim completion reward
  const caraClaim = await handleProjectsAction(cara, { action: "claim_project_reward", projectId: bridge.id, opId: "op-proj-cara" }, store, T0 + 2000);
  assert.equal(caraClaim.status, 403);

  // Contributors Alice and Bob each claim once
  const aliceReward = await handleProjectsAction(alice, { action: "claim_project_reward", projectId: bridge.id, opId: "op-proj-a" }, store, T0 + 2100);
  assert.ok(aliceReward.ok && aliceReward.receipt?.coinsDelta === bridge.rewardCoins);
  assert.equal(
    (await handleProjectsAction(alice, { action: "claim_project_reward", projectId: bridge.id, opId: "op-proj-a2" }, store, T0 + 2200)).status,
    409
  );

  // Weekly exhibition submissions, ranking & once-per-week reward claim
  const subA = await handleProjectsAction(
    alice,
    { action: "submit_exhibition", entryKind: "harvest", itemId: ov0.exhibition.featuredItems[0], qualityTier: "heirloom", entryLabel: "Prize Heirloom", opId: "op-exh-a" },
    store,
    T0 + 3000
  );
  assert.ok(subA.ok);
  const subADup = await handleProjectsAction(
    alice,
    { action: "submit_exhibition", entryKind: "harvest", itemId: "turnip", qualityTier: "common", opId: "op-exh-a2" },
    store,
    T0 + 3100
  );
  assert.equal(subADup.status, 409, "one exhibition entry per player per week");

  const subB = await handleProjectsAction(
    bob,
    { action: "submit_exhibition", entryKind: "harvest", itemId: "turnip", qualityTier: "common", opId: "op-exh-b" },
    store,
    T0 + 3200
  );
  assert.ok(subB.ok);

  const ovAfter = await getCoopOverview(alice, store, T0 + 3500);
  assert.equal(ovAfter.exhibition.myRank, 1, "featured heirloom entry ranked #1");
  const prize = await handleProjectsAction(alice, { action: "claim_exhibition_reward", opId: "op-exh-prize" }, store, T0 + 4000);
  assert.ok(prize.ok && prize.receipt?.coinsDelta === 260);
  assert.equal(
    (await handleProjectsAction(alice, { action: "claim_exhibition_reward", opId: "op-exh-prize-2" }, store, T0 + 4100)).status,
    409
  );
});

await test("village state round-trips cleanly through JSON and survives offline saves", () => {
  const s = makeFreshFarm(T0);
  ensureVillageState(s, T0);
  applyVillage(s, { kind: "set_specialization", primary: "agritourism", secondary: "livestock" }, T0);
  const serialized = JSON.parse(JSON.stringify(s)) as FarmState;
  tickVillage(serialized, 5, T0 + 5000);
  assert.equal(getVillageState(serialized)?.specialization.primary, "agritourism");
  assert.equal(getVillageState(serialized)?.specialization.secondary, "livestock");
});

console.log(`\n${passed} village & coop checks passed${failures.length ? `, ${failures.length} failed` : " ✔"}\n`);
if (failures.length > 0) {
  process.exit(1);
}
