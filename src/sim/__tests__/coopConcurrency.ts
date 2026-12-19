import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && context.parentURL?.endsWith(".ts") && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(specifier + ".ts", context);
    return nextResolve(specifier, context);
  },
});
const { createBlobCoopStore } = await import("../../lib/coopStore");

// Independent adapters model two serverless functions sharing only the blob.
// Both must read the same revision before either writes.
let saved: string | null = null;
let version = 0;
let unavailable = false;
let release!: () => void;
const started = new Promise<void>((resolve) => { release = resolve; });
let reads = 0;
const blob = {
  async get() {
    if (unavailable) throw new Error("offline");
    if (saved == null) return null;
    const result = { statusCode: 200, blob: { etag: String(version) }, stream: new Response(saved).body };
    if (++reads === 2) release();
    await started;
    return result;
  },
  async put(_path: string, payload: string, options: { allowOverwrite?: boolean; ifMatch?: string }) {
    if (saved == null) assert.equal(options.allowOverwrite, false);
    else if (options.ifMatch !== String(version)) throw new Error("stale revision");
    saved = payload;
    version++;
  },
} as unknown as NonNullable<Parameters<typeof createBlobCoopStore>[0]>;

const first = createBlobCoopStore(blob);
const second = createBlobCoopStore(blob);
const stock = () => ({ remaining: 1, paid: 0 });
await first.mutate("market", stock, () => undefined);
const results = await Promise.allSettled([first, second].map((store) =>
  store.mutate("market", stock, (market) => {
    assert.equal(market.remaining, 1);
    market.remaining--;
    market.paid += 20;
  })
));
assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
assert.deepEqual((await second.read("market"))?.data, { remaining: 0, paid: 20 });
unavailable = true;
await assert.rejects(first.mutate("market", stock, () => {}), /offline/);
assert.equal(version, 2, "unavailable storage must never reset the market");
const { createMemoryCoopStore } = await import("../../lib/coopStore");
const { withSettlement } = await import("../../lib/coopSettlement");
const { getCoopOverview, handleMarketAction, handleMailAction, handleTradesAction } = await import("../../lib/coopService");
const { createInitialFarmState, applyPlayerAction } = await import("../engine");
const board = createMemoryCoopStore();
const seller = { userId: "owner1", farmId: "g-owner1", displayName: "May" };
const buyer = { userId: "owner2", farmId: "g-owner2", displayName: "Fern" };
const farm = createInitialFarmState();
farm.id = seller.farmId;
farm.inventory.harvest.wheat = 3;
const sellerStore = withSettlement(board, seller, farm);
const offer = { action: "create_listing", itemId: "wheat", qty: 4, totalPrice: 120, opId: "listing-1" };
await assert.rejects(handleMarketAction(seller, offer, sellerStore), /too little produce/);
assert.equal((await getCoopOverview(buyer, board)).marketListings.length, 0);
offer.qty = 3;
await handleMarketAction(seller, offer, sellerStore);
// Simulate losing the network response before the farm applied the debit.
const recovery = await getCoopOverview(seller, board);
const receipt = recovery.pendingReceipts![0];
assert.equal(receipt.harvestDelta![0].qty, -3);
assert.deepEqual((await getCoopOverview(buyer, board)).pendingReceipts, []);
assert.deepEqual((await getCoopOverview(null, board)).pendingReceipts, []);
assert.equal((await handleMarketAction(seller, offer, sellerStore)).replayed, true);
for (let i = 0; i < 2; i++) {
  assert.ok(applyPlayerAction(farm, { type: "village", command: { kind: "apply_coop_receipt", ...receipt } }).ok);
}
assert.equal(farm.inventory.harvest.wheat, 0);
const { applyVillage } = await import("../village");
for (let i = 0; i < 260; i++) {
  applyVillage(farm, { kind: "apply_coop_receipt", board: "mail", opId: "letter-" + i, label: "Postcard" }, Date.now());
}
assert.ok(farm.village?.processedCoopOps.includes(receipt.opId), "mail cannot evict an outstanding market receipt");
assert.equal(farm.village?.processedCoopOps.length, 250);
const buyerFarm = createInitialFarmState();
buyerFarm.id = buyer.farmId;
buyerFarm.coins = 1;
const buyerStore = withSettlement(board, buyer, buyerFarm);
const purchase = { action: "buy_listing", listingId: recovery.marketListings[0].id, opId: "buy-1" };
await assert.rejects(handleMarketAction(buyer, purchase, buyerStore), /more coins/);
assert.equal((await getCoopOverview(seller, board)).marketListings[0].status, "open");
buyerFarm.coins = 120;
assert.ok((await handleMarketAction(buyer, purchase, buyerStore)).ok);
const claim = { action: "claim_payout", listingId: purchase.listingId, opId: "payout-1" };
assert.equal((await handleMarketAction(seller, claim, sellerStore)).receipt?.coinsDelta, 120);
assert.equal((await handleMarketAction(seller, { ...claim, opId: "payout-2" }, sellerStore)).ok, false);
const help = await handleMailAction(seller, { action: "help_harvest", targetFarmId: buyerFarm.id, bedsHelped: 4, opId: "offer-help" }, sellerStore);
assert.ok(help.ok);
const voucherId = (await getCoopOverview(buyer, board)).harvestHelpVouchers[0].id;
const beds = buyerFarm.tiles.filter(t => t.parcelId === "homestead" && !t.structure && t.ground !== "water").slice(0, 5);
for (const t of buyerFarm.tiles) t.crop = null;
for (const t of beds) {
  t.ground = "soil";
  t.crop = { id: "turnip", plantedAt: 0, growth: 1, regrowHarvests: 0, variantSeed: 0.5, nibbled: false };
}
const redeemed = await handleMailAction(buyer, { action: "claim_harvest_help", voucherId, opId: "redeem-help" }, buyerStore);
assert.equal(redeemed.receipt?.harvestBeds, 4);
for (let i = 0; i < 2; i++) {
  assert.ok(applyPlayerAction(buyerFarm, { type: "village", command: { kind: "apply_coop_receipt", ...redeemed.receipt! } }).ok);
  assert.equal(beds.filter(t => t.crop).length, 1);
}
assert.ok(buyerFarm.inventory.harvest.turnip >= 4);
const swap = { action: "create_trade", opId: "trade-1", offer: { kind: "breeding_animal", species: "cow", generation: 12 }, want: { kind: "seed", cropId: "wheat", qty: 2 } };
assert.equal((await handleTradesAction({ ...seller, herd: [] }, swap, board)).ok, false);
const lineage = await handleTradesAction({ ...seller, herd: [{ species: "cow", name: "Daisy", escaped: false, generation: 3, traits: ["calm"] }] }, swap, board);
assert.ok(lineage.ok);
const posted = (await getCoopOverview(buyer, board)).trades[0].offer;
assert.ok(posted.kind === "breeding_animal");
assert.equal(posted.generation, 4);
assert.deepEqual(posted.traits, ["calm"]);
console.log("Co-op concurrency, recovery, privacy, stock, funds, payout, harvest and lineage checks passed.");
