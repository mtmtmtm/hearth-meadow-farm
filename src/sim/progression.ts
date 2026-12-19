/**
 * Waves A + B + C progression systems:
 *  - quality-aware Warehouse stock, quality payouts & gentle village market demand
 *  - farmhand leanings, skill XP, mood & bench company
 *  - artisan workshops (Preserves Kitchen / Creamery / Smokehouse) batch loop
 *  - Traveling Merchant Cart, Village Delivery Orders, Farm Wishes & Pocket Scrapbook
 *  - Roadside Farm Stand strolling villagers
 *  - Away Letters for the Welcome Back postcard
 *
 * Everything is deterministic (keyed on `state.seed` + time) so offline
 * catch-up replays the same cozy story the player would have seen live.
 */
import { afterVillageAction, villagePriceMultiplier } from "./village";
import type {
  ActionResult,
  AnimalInstance,
  BuildingId,
  CountyFairState,
  FairEntry,
  FairRibbon,
  SeasonLedgerState,
  CropId,
  FarmerAgent,
  FarmerLeaning,
  FarmerSkillKey,
  FarmState,
  FarmTile,
  FarmWish,
  FarmTransitState,
  FishSpecies,
  HearthKitchenState,
  HearthMealId,
  TransitKind,
  TransitOrderState,
  HarvestItemId,
  MerchantCartState,
  MerchantPhase,
  QualityBreakdown,
  QualityTier,
  Season,
  VillageOrder,
  VillagerVisitor,
  WishKind,
} from "../lib/types";
import { resolveStructureAnchor, WORLD_SIZE } from "../lib/types";
import type { PlayerAction, StructureInstance } from "../lib/types";
import { connection, dispatchStatus, EMPTY_LINE, logisticsSites, travelSeconds } from "./logistics";
import {
  ANIMAL_CATALOG,
  ANIMAL_TRAIT_CATALOG,
  ARTISAN_RECIPES,
  computeFarmhouseTier,
  computeTownTier,
  CROP_CATALOG,
  FARMER_PAY_PERIOD_MS,
  FARMER_ROSTER,
  farmerWageCoins,
  FARMHOUSE_TIERS,
  TOWN_TIERS,
  FISH_CATALOG,
  HARVEST_ITEM_IDS,
  HARVEST_ITEMS,
  HEARTH_MEALS,
  TRANSIT_RESTORE_COST,
  QUALITY_MULTIPLIER,
  SCRAPBOOK_CATALOG,
  SEASON_META,
} from "../lib/catalog";
import type { ArtisanRecipe, HearthMealDefinition } from "../lib/catalog";
import { clamp, currentSeason, hash01, hasRecentEvent, isNightTime, pushFarmEvent } from "./weather";

const fail = (message: string): ActionResult => ({ ok: false, message, sound: "error" });

function itemName(id: HarvestItemId): string {
  return HARVEST_ITEMS[id]?.name ?? id;
}

function isUnlockedTile(state: FarmState, t: FarmTile): boolean {
  return state.unlockedParcels.includes(t.parcelId);
}

/* ------------------------------------------------------------------ */
/* Pocket Scrapbook                                                    */
/* ------------------------------------------------------------------ */

/** Builds `state.scrapbook` from the catalog, preserving unlock timestamps. Idempotent. */
export function ensureScrapbook(state: FarmState): void {
  const existing = Array.isArray(state.scrapbook) ? state.scrapbook : [];
  const inSync =
    existing.length === SCRAPBOOK_CATALOG.length && existing.every((e, i) => e?.id === SCRAPBOOK_CATALOG[i].id);
  if (inSync) return;
  const unlocked = new Map<string, number>();
  for (const e of existing) if (e && typeof e.unlockedAt === "number") unlocked.set(e.id, e.unlockedAt);
  state.scrapbook = SCRAPBOOK_CATALOG.map((entry) => {
    const at = unlocked.get(entry.id);
    return at === undefined ? { ...entry } : { ...entry, unlockedAt: at };
  });
}

export function hasScrapbook(state: FarmState, id: string): boolean {
  return !!state.scrapbook?.some((e) => e.id === id && typeof e.unlockedAt === "number");
}

/** Unlocks a keepsake (once) with a joyful toast. Returns true when newly unlocked. */
export function unlockScrapbook(state: FarmState, id: string, nowMs: number): boolean {
  ensureScrapbook(state);
  const entry = state.scrapbook!.find((e) => e.id === id);
  if (!entry || typeof entry.unlockedAt === "number") return false;
  entry.unlockedAt = nowMs;
  pushFarmEvent(state, `New Scrapbook keepsake: ${entry.title}! (${entry.passiveLabel})`, "success", nowMs, "scrapbook");
  return true;
}

export function unlockedScrapbookIds(state: FarmState): Set<string> {
  return new Set((state.scrapbook ?? []).filter((e) => typeof e.unlockedAt === "number").map((e) => e.id));
}

/* ------------------------------------------------------------------ */
/* Farmhands: leanings, XP, mood & chatter                             */
/* ------------------------------------------------------------------ */

export const FARMER_LEANINGS: readonly FarmerLeaning[] = ["balanced", "crops", "herd", "pond", "artisan"];
export const FARMER_SKILLS: readonly FarmerSkillKey[] = ["crops", "herd", "pond", "artisan"];
export const DEFAULT_FARMER_MOOD = 70;
/** Mood rest at a bench gives (before the Scrapbook bonus). */
export const BENCH_MOOD_BOOST = 18;
export const BENCH_COMPANY_BOOST = 10;
export const BENCH_COMPANY_RADIUS = 3;
export const CHATTER_MS = 5000;
export const MAX_SKILL_XP = 100;

export function ensureFarmerProgress(f: FarmerAgent): void {
  if (!f.leaning || !FARMER_LEANINGS.includes(f.leaning)) f.leaning = "balanced";
  const xp = (f.xp && typeof f.xp === "object" ? f.xp : {}) as Partial<Record<FarmerSkillKey, number>>;
  f.xp = {
    crops: clamp(Number(xp.crops) || 0, 0, MAX_SKILL_XP),
    herd: clamp(Number(xp.herd) || 0, 0, MAX_SKILL_XP),
    pond: clamp(Number(xp.pond) || 0, 0, MAX_SKILL_XP),
    artisan: clamp(Number(xp.artisan) || 0, 0, MAX_SKILL_XP),
  };
  if (typeof f.mood !== "number" || !Number.isFinite(f.mood)) f.mood = DEFAULT_FARMER_MOOD;
  f.mood = clamp(f.mood, 0, 100);
}

export function awardXp(farmer: FarmerAgent | undefined, skill: FarmerSkillKey, amount: number): void {
  if (!farmer) return;
  ensureFarmerProgress(farmer);
  // Farmhands leaning toward a chore learn it a little faster; hearth meals & firefly concerts add more.
  const bonus = (farmer.leaning === skill ? 1.25 : 1) * (1 + (crewBuffs.get(farmer)?.xp ?? 0));
  farmer.xp![skill] = clamp(farmer.xp![skill] + amount * bonus, 0, MAX_SKILL_XP);
}

/** 0..1 skill of the crew's most practised farmhand (with a small leaning bonus). */
export function crewSkill(state: FarmState, skill: FarmerSkillKey): number {
  let best = 0;
  for (const f of state.farmers ?? []) {
    const xp = Number(f.xp?.[skill]) || 0;
    const lean = f.leaning === skill ? 0.1 : 0;
    best = Math.max(best, clamp(xp / MAX_SKILL_XP + lean, 0, 1));
  }
  return best;
}

/**
 * Work-speed multiplier for a farmhand doing a chore of `skill`
 * (up to +25% from XP, +10% when it matches their leaning, mood ±8%).
 */
export function farmerWorkSpeedMultiplier(farmer: FarmerAgent, skill: FarmerSkillKey, state?: FarmState, nowMs?: number): number {
  const xp = Number(farmer.xp?.[skill]) || 0;
  const lean = farmer.leaning === skill ? 0.1 : 0;
  const mood = typeof farmer.mood === "number" ? farmer.mood : DEFAULT_FARMER_MOOD;
  const base = 1 + (xp / MAX_SKILL_XP) * 0.25 + lean + ((mood - 50) / 50) * 0.08;
  // A warm Hearth Kitchen meal keeps boots lively; a nearby Clydesdale lifts crew morale.
  const meal = state && typeof nowMs === "number" ? activeHearthMeal(state, nowMs)?.workSpeedBonus ?? 0 : crewBuffs.get(farmer)?.meal ?? 0;
  const horse = state ? horseMoraleBonus(state, farmer) : crewBuffs.get(farmer)?.horse ?? 0;
  return base * (1 + meal) * (1 + horse);
}

/* Clydesdale morale ------------------------------------------------ */
/** Farmhands within this many tiles of a content, grown Clydesdale work faster & happier. */
export const HORSE_MORALE_RADIUS = 6;
/** Work-speed bonus from a nearby Clydesdale (morale passive). */
export const HORSE_MORALE_SPEED = 0.08;
/** Crew mood target lift beside a Clydesdale. */
export const HORSE_MORALE_MOOD = 10;
export const HORSE_MORALE_MIN_HAPPINESS = 50;

/** True when a content, grown morale animal (the Clydesdale) is near this farmhand. */
export function isNearMoraleHorse(state: FarmState, farmer: FarmerAgent): boolean {
  for (const a of state.animals ?? []) {
    if (a.isBaby || a.happiness < HORSE_MORALE_MIN_HAPPINESS) continue;
    if (ANIMAL_CATALOG[a.species]?.passiveBoost !== "morale") continue;
    if (Math.abs(a.x - farmer.x) <= HORSE_MORALE_RADIUS && Math.abs(a.z - farmer.z) <= HORSE_MORALE_RADIUS) return true;
  }
  return false;
}

/** Work-speed bonus (0 or +8%) a farmhand enjoys from a nearby Clydesdale. */
export function horseMoraleBonus(state: FarmState, farmer: FarmerAgent): number {
  return isNearMoraleHorse(state, farmer) ? HORSE_MORALE_SPEED : 0;
}

/**
 * Live crew buffs (Hearth meal speed/XP & Firefly Concert XP), refreshed from
 * `state` every simulation step and action so callers that only hold a farmer
 * (chore timers, XP awards) still feel them. Never serialized.
 */
const crewBuffs = new WeakMap<FarmerAgent, { speed: number; xp: number; meal: number; horse: number }>();

/** Firefly Concert: +25% crew XP. */
export const FIREFLY_CONCERT_XP = 0.25;

export function refreshCrewBuffs(state: FarmState, nowMs: number): void {
  const meal = activeHearthMeal(state, nowMs);
  const e = state.activeEvent;
  const concert = !!e && e.type === "firefly_concert" && nowMs < e.endsAt;
  const mealSpeed = meal?.workSpeedBonus ?? 0;
  const xp = (meal?.xpBonus ?? 0) + (concert ? FIREFLY_CONCERT_XP : 0);
  for (const f of state.farmers ?? []) {
    const horse = horseMoraleBonus(state, f);
    const speed = (1 + mealSpeed) * (1 + horse) - 1;
    if (speed === 0 && xp === 0) crewBuffs.delete(f);
    else crewBuffs.set(f, { speed, xp, meal: mealSpeed, horse });
  }
}

export function setChatter(farmer: FarmerAgent, text: string, nowMs: number, ms = CHATTER_MS): void {
  farmer.chatter = text;
  farmer.chatterUntil = nowMs + ms;
}

const BENCH_CHATTER = [
  "Lovely day for a sit-down.",
  "Smell that fresh hay!",
  "My boots thank this bench.",
  "Did you see the bees on the sunflowers?",
  "Tea after the next row?",
  "Listen — the creek is singing.",
];

/* ------------------------------------------------------------------ */
/* Quality-aware Warehouse stock                                       */
/* ------------------------------------------------------------------ */

export interface TakenUnits {
  common: number;
  fine: number;
  heirloom: number;
  total: number;
}

function qualityBook(state: FarmState): Partial<Record<HarvestItemId, QualityBreakdown>> {
  const inv = state.inventory;
  if (!inv.quality || typeof inv.quality !== "object") inv.quality = {};
  return inv.quality;
}

/** Keeps the Fine/Heirloom tallies within the item's actual Warehouse stock. */
export function sanitizeQuality(state: FarmState, id: HarvestItemId): QualityBreakdown {
  const book = qualityBook(state);
  const stock = Math.max(0, Math.floor(state.inventory.harvest[id] ?? 0));
  const q = book[id] ?? { fine: 0, heirloom: 0 };
  q.fine = Math.max(0, Math.floor(Number(q.fine) || 0));
  q.heirloom = Math.max(0, Math.floor(Number(q.heirloom) || 0));
  let over = q.fine + q.heirloom - stock;
  if (over > 0) {
    const cut = Math.min(q.fine, over);
    q.fine -= cut;
    over -= cut;
    q.heirloom = Math.max(0, q.heirloom - over);
  }
  if (q.fine === 0 && q.heirloom === 0) delete book[id];
  else book[id] = q;
  return q;
}

/** Adds goods to Warehouse stock, tallying Fine/Heirloom units. */
export function addToWarehouse(state: FarmState, id: HarvestItemId, qty: number, quality?: QualityTier): void {
  if (!(qty > 0)) return;
  state.inventory.harvest[id] = (state.inventory.harvest[id] ?? 0) + qty;
  if (quality === "fine" || quality === "heirloom") {
    const q = sanitizeQuality(state, id);
    q[quality] += qty;
    qualityBook(state)[id] = q;
  }
}

/**
 * Removes `qty` units of an item from the Warehouse. "best" pulls Heirloom then
 * Fine units first (market sales); "common" keeps prized units for last (chores,
 * orders & trades). Returns null without touching stock when there isn't enough.
 */
export function takeFromWarehouse(
  state: FarmState,
  id: HarvestItemId,
  qty: number,
  prefer: "best" | "common"
): TakenUnits | null {
  const n = Math.floor(qty);
  const stock = state.inventory.harvest[id] ?? 0;
  if (!(n > 0) || stock < n) return null;
  const q = sanitizeQuality(state, id);
  const common = Math.max(0, stock - q.fine - q.heirloom);
  const out: TakenUnits = { common: 0, fine: 0, heirloom: 0, total: n };
  let left = n;
  const order: Array<keyof Omit<TakenUnits, "total">> =
    prefer === "best" ? ["heirloom", "fine", "common"] : ["common", "fine", "heirloom"];
  for (const tier of order) {
    const avail = tier === "common" ? common : q[tier];
    const take = Math.min(avail, left);
    out[tier] = take;
    left -= take;
  }
  q.fine -= out.fine;
  q.heirloom -= out.heirloom;
  state.inventory.harvest[id] = stock - n;
  qualityBook(state)[id] = q;
  sanitizeQuality(state, id);
  return out;
}

/** Best tier among a batch of taken units (an input's quality flavours its output). */
export function bestTier(t: TakenUnits): QualityTier {
  return t.heirloom > 0 ? "heirloom" : t.fine > 0 ? "fine" : "common";
}

/* ------------------------------------------------------------------ */
/* Coins & market demand                                               */
/* ------------------------------------------------------------------ */

/** Credit coins to the farm (stats + "earn coins" wish progress). */
export function earnCoins(state: FarmState, amount: number, nowMs: number): void {
  if (!(amount > 0)) return;
  state.coins += amount;
  state.stats.totalCoinsEarned += amount;
  advanceWish(state, "earn_coins", amount, nowMs);
}

export const DEMAND_FLOOR = 0.78;
export const DEMAND_CEIL = 1.08;
/** Price drop per recently-sold unit. */
const DEMAND_PER_UNIT = 0.011;
/** Lowest (scarcity) value recent sales drift toward when the farm holds none of an item. */
const SCARCITY_FLOOR = -6;

function recentSales(state: FarmState): Partial<Record<HarvestItemId, number>> {
  const m = state.market;
  if (!m.recentSales || typeof m.recentSales !== "object") m.recentSales = {};
  return m.recentSales;
}

/** Village demand multiplier: flooded items soften (≥ 0.78×), scarce ones drift up (≤ 1.08×). */
export function demandMultiplier(state: FarmState, id: HarvestItemId): number {
  const r = Number(state.market?.recentSales?.[id]) || 0;
  return clamp(1 - DEMAND_PER_UNIT * r, DEMAND_FLOOR, DEMAND_CEIL);
}

export function recordSale(state: FarmState, id: HarvestItemId, qty: number): void {
  const book = recentSales(state);
  book[id] = (Number(book[id]) || 0) + Math.max(0, qty);
}

/** Recent sales fade over ~15 minutes; items the farm holds none of slowly become scarce. */
export function tickMarketDemand(state: FarmState, dt: number): void {
  const book = recentSales(state);
  for (const id of HARVEST_ITEM_IDS) {
    let r = Number(book[id]) || 0;
    const target = (state.inventory.harvest[id] ?? 0) > 0 ? 0 : SCARCITY_FLOOR;
    if (r > 0) {
      r *= Math.exp(-dt / 900);
      if (r < 0.05) r = 0;
    } else if (r > target) r = Math.max(target, r - dt / 300);
    else if (r < target) r = Math.min(target, r + dt / 300);
    if (r === 0) delete book[id];
    else book[id] = r;
  }
}

/** Unit price for one item of a quality tier right now. */
export function unitPrice(state: FarmState, id: HarvestItemId, tier: QualityTier, festival: number): number {
  const base = HARVEST_ITEMS[id]?.basePrice ?? 0;
  return Math.max(1, Math.round(base * effectivePriceMultiplier(state, id, festival) * QUALITY_MULTIPLIER[tier]));
}

export interface SaleResult {
  total: number;
  qty: number;
  fine: number;
  heirloom: number;
}

/** Sells Heirloom & Fine units first (2.35× / 1.5×), then nudges village demand. */
export function sellFromWarehouse(state: FarmState, id: HarvestItemId, qty: number, festival: number, nowMs = state.lastSimulatedAt): SaleResult | null {
  const price = HARVEST_ITEMS[id].basePrice * effectivePriceMultiplier(state, id, festival);
  const taken = takeFromWarehouse(state, id, qty, "best");
  if (!taken) return null;
  const total = (["heirloom", "fine", "common"] as const).reduce((sum, tier) =>
    sum + Math.max(1, Math.round(price * QUALITY_MULTIPLIER[tier])) * taken[tier], 0);
  recordSale(state, id, taken.total);
  // Attribute the actual units shipped, including bulk sales and ledger shipments.
  afterVillageAction(state, { type: "sell_harvest", itemId: id, quantity: taken.total }, nowMs);
  return { total, qty: taken.total, fine: taken.fine, heirloom: taken.heirloom };
}

/* ------------------------------------------------------------------ */
/* Carried goods                                                       */
/* ------------------------------------------------------------------ */

/** Put whatever the farmer is carrying back into Warehouse stock (never loses goods). */
export function stashCarry(state: FarmState, farmer: FarmerAgent): { label: string; qty: number } | null {
  const c = farmer.carrying;
  farmer.carrying = null;
  if (!c || !(c.quantity > 0)) return null;
  switch (c.kind) {
    case "harvest":
      addToWarehouse(state, c.itemId, c.quantity, c.quality);
      return { label: itemName(c.itemId), qty: c.quantity };
    case "feed":
      state.inventory.feed = (state.inventory.feed ?? 0) + c.quantity;
      return { label: c.quantity === 1 ? "feed sack" : "feed sacks", qty: c.quantity };
    case "wheat_to_mill":
      addToWarehouse(state, c.grain ?? "wheat", c.quantity, c.quality);
      return { label: itemName(c.grain ?? "wheat"), qty: c.quantity };
    case "workshop_input":
      addToWarehouse(state, c.itemId, c.quantity, c.quality);
      return { label: itemName(c.itemId), qty: c.quantity };
    case "merchant_trade":
      addToWarehouse(state, c.itemId, c.quantity);
      return { label: itemName(c.itemId), qty: c.quantity };
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Farm Wishes                                                         */
/* ------------------------------------------------------------------ */

export const WISH_TEMPLATES: Record<WishKind, { title: string; description: string; target: number; rewardCoins: number }> = {
  harvest_crops: { title: "Bountiful Basket", description: "Harvest 12 crops from your fields.", target: 12, rewardCoins: 80 },
  earn_coins: { title: "Jingling Coin Jar", description: "Earn 400 coins from sales, trades & orders.", target: 400, rewardCoins: 90 },
  craft_artisan: { title: "Kettle & Crock", description: "Craft 4 artisan goods (jam, cheese, smoked fish or flour).", target: 4, rewardCoins: 120 },
  grow_fish: { title: "Pond Keeper", description: "Net 3 pond fish.", target: 3, rewardCoins: 90 },
  happy_herd: { title: "Contented Herd", description: "Have 4 animals at 80+ happiness at once.", target: 4, rewardCoins: 70 },
  build_structure: { title: "Homestead Builder", description: "Build 2 machines or buildings.", target: 2, rewardCoins: 75 },
};
export const WISH_KINDS = Object.keys(WISH_TEMPLATES) as WishKind[];
const STARTER_WISHES: WishKind[] = ["harvest_crops", "happy_herd", "build_structure"];
let wishCounter = 0;

export function makeWish(kind: WishKind, nowMs: number): FarmWish {
  const t = WISH_TEMPLATES[kind];
  wishCounter = (wishCounter + 1) % 1_000_000;
  return {
    id: `wish-${kind}-${Math.floor(nowMs).toString(36)}-${wishCounter.toString(36)}`,
    kind,
    title: t.title,
    description: t.description,
    target: t.target,
    progress: 0,
    rewardCoins: t.rewardCoins,
    pinned: false,
    completed: false,
    claimed: false,
  };
}

export function ensureWishes(state: FarmState, nowMs: number): void {
  if (!Array.isArray(state.wishes)) state.wishes = STARTER_WISHES.map((k) => makeWish(k, nowMs));
  state.wishes = state.wishes.filter((w) => w && WISH_TEMPLATES[w.kind] && !w.claimed);
  while (state.wishes.length < 3) state.wishes.push(makeWish(nextWishKind(state, nowMs), nowMs));
}

function nextWishKind(state: FarmState, nowMs: number): WishKind {
  const active = new Set((state.wishes ?? []).map((w) => w.kind));
  const free = WISH_KINDS.filter((k) => !active.has(k));
  const pool = free.length > 0 ? free : WISH_KINDS;
  return pool[Math.floor(hash01(state.seed, Math.floor(nowMs / 1000), pool.length, 0x3157) * pool.length)];
}

function completeWishIfDone(state: FarmState, w: FarmWish, nowMs: number): void {
  if (w.completed || w.progress < w.target) return;
  w.completed = true;
  pushFarmEvent(state, `Wish granted: ${w.title}! Claim your ${w.rewardCoins} coins on the Farmhouse Slate.`, "success", nowMs, "wish");
}

/** Add progress to every open wish of this kind. */
export function advanceWish(state: FarmState, kind: WishKind, amount: number, nowMs: number): void {
  if (!(amount > 0) || !Array.isArray(state.wishes)) return;
  for (const w of state.wishes) {
    if (w.kind !== kind || w.completed || w.claimed) continue;
    w.progress = Math.min(w.target, w.progress + amount);
    completeWishIfDone(state, w, nowMs);
  }
}

/** Set (not add) progress for state-based wishes like "happy herd". */
export function setWishProgress(state: FarmState, kind: WishKind, value: number, nowMs: number): void {
  if (!Array.isArray(state.wishes)) return;
  for (const w of state.wishes) {
    if (w.kind !== kind || w.completed || w.claimed) continue;
    w.progress = clamp(Math.floor(value), 0, w.target);
    completeWishIfDone(state, w, nowMs);
  }
}

export function pinWish(state: FarmState, wishId: string): ActionResult {
  const w = state.wishes?.find((x) => x.id === wishId);
  if (!w) return fail("That wish isn't on the Farmhouse Slate.");
  const pin = !w.pinned;
  for (const other of state.wishes!) other.pinned = false;
  w.pinned = pin;
  return { ok: true, message: pin ? `Pinned "${w.title}" to the Farmhouse Slate.` : `Unpinned "${w.title}".`, sound: "plant" };
}

export function claimWish(state: FarmState, wishId: string, nowMs: number): ActionResult {
  const idx = state.wishes?.findIndex((x) => x.id === wishId) ?? -1;
  if (idx < 0) return fail("That wish isn't on the Farmhouse Slate.");
  const w = state.wishes![idx];
  if (w.claimed) return fail("You already claimed that wish.");
  if (!w.completed) return fail(`"${w.title}" isn't complete yet (${Math.floor(w.progress)}/${w.target}).`);
  w.claimed = true;
  state.wishes!.splice(idx, 1);
  earnCoins(state, w.rewardCoins, nowMs);
  const fresh = makeWish(nextWishKind(state, nowMs), nowMs);
  fresh.pinned = w.pinned;
  state.wishes!.push(fresh);
  pushFarmEvent(state, `Wish claimed: ${w.title} (+${w.rewardCoins} coins). New wish: ${fresh.title}!`, "success", nowMs, "wish");
  return { ok: true, message: `Claimed "${w.title}" for ${w.rewardCoins} coins! New wish: ${fresh.title}.`, sound: "coin", coinsDelta: w.rewardCoins };
}

/* ------------------------------------------------------------------ */
/* Village Delivery Orders                                             */
/* ------------------------------------------------------------------ */

export const VILLAGE_ORDER_COUNT = 3;
export const VILLAGE_ORDER_LIFETIME_MS = 25 * 60_000;

const ORDER_TEMPLATES: Array<{ title: string; requester: string; items: Array<{ itemId: HarvestItemId; qty: number }> }> = [
  { title: "Harvest Soup Pot", requester: "Innkeeper Bram", items: [{ itemId: "turnip", qty: 3 }, { itemId: "carrot", qty: 2 }] },
  { title: "Baker's Morning Batch", requester: "Baker Hazel", items: [{ itemId: "wheat", qty: 3 }, { itemId: "egg", qty: 2 }] },
  { title: "Cozy Knitting Circle", requester: "Granny Pell", items: [{ itemId: "wool", qty: 2 }] },
  { title: "Pond-side Supper", requester: "Fisher Odo", items: [{ itemId: "carp", qty: 2 }] },
  { title: "Sunflower Festival Garland", requester: "Florist Fern", items: [{ itemId: "sunflower", qty: 3 }] },
  { title: "Schoolhouse Picnic", requester: "Teacher Wren", items: [{ itemId: "tomato", qty: 2 }, { itemId: "egg", qty: 1 }] },
  { title: "Creamy Porridge Pot", requester: "Miller Tansy", items: [{ itemId: "milk", qty: 2 }, { itemId: "wheat", qty: 2 }] },
  { title: "Jam Tart Social", requester: "Baker Hazel", items: [{ itemId: "jam", qty: 2 }] },
  { title: "Mayor's Cheese Board", requester: "Mayor Thistle", items: [{ itemId: "cheese", qty: 1 }, { itemId: "carrot", qty: 2 }] },
  { title: "Duck Egg Custard", requester: "Innkeeper Bram", items: [{ itemId: "duck_egg", qty: 2 }] },
];
let orderCounter = 0;

function orderReward(items: Array<{ itemId: HarvestItemId; qty: number }>): number {
  const value = items.reduce((n, it) => n + (HARVEST_ITEMS[it.itemId]?.basePrice ?? 0) * it.qty, 0);
  return Math.round(value * 1.35 + 20);
}

export function makeVillageOrder(state: FarmState, nowMs: number, slot: number): VillageOrder {
  const active = new Set((state.villageOrders ?? []).filter((o) => !o.completed).map((o) => o.title));
  const pool = ORDER_TEMPLATES.filter((t) => !active.has(t.title));
  const list = pool.length > 0 ? pool : ORDER_TEMPLATES;
  orderCounter = (orderCounter + 1) % 1_000_000;
  const tpl = list[Math.floor(hash01(state.seed, Math.floor(nowMs / 1000), slot, orderCounter, 0x0d3) * list.length)];
  const items = tpl.items.map((it) => ({ ...it }));
  return {
    id: `order-${Math.floor(nowMs).toString(36)}-${orderCounter.toString(36)}`,
    title: tpl.title,
    requester: tpl.requester,
    items,
    rewardCoins: orderReward(items),
    rewardReputation: 2 + items.length,
    expiresAt: nowMs + VILLAGE_ORDER_LIFETIME_MS,
    completed: false,
  };
}

/** Keeps three open orders: completed or expired ones are replaced. */
export function refreshVillageOrders(state: FarmState, nowMs: number): void {
  if (!Array.isArray(state.villageOrders)) state.villageOrders = [];
  state.villageOrders = state.villageOrders.filter((o) => o && !o.completed && o.expiresAt > nowMs);
  let slot = 0;
  while (state.villageOrders.length < VILLAGE_ORDER_COUNT) state.villageOrders.push(makeVillageOrder(state, nowMs, slot++));
}

export function completeVillageOrder(state: FarmState, orderId: string, nowMs: number): ActionResult {
  const order = state.villageOrders?.find((o) => o.id === orderId);
  if (!order || order.completed) return fail("That village order isn't open anymore.");
  if (order.expiresAt <= nowMs) return fail(`${order.requester}'s order has expired.`);
  const missing = order.items.filter((it) => (state.inventory.harvest[it.itemId] ?? 0) < it.qty);
  if (missing.length > 0) {
    const need = missing.map((it) => `${it.qty} ${itemName(it.itemId)}`).join(", ");
    return fail(`The Warehouse needs ${need} for "${order.title}".`);
  }
  for (const it of order.items) takeFromWarehouse(state, it.itemId, it.qty, "common");
  order.completed = true;
  earnCoins(state, order.rewardCoins, nowMs);
  recordIncome(state, "orders", order.rewardCoins);
  state.reputation = (state.reputation ?? 0) + order.rewardReputation;
  state.stats.ordersCompleted = (state.stats.ordersCompleted ?? 0) + 1;
  pushFarmEvent(state, `${order.requester} loved the "${order.title}" delivery! (+${order.rewardCoins} coins)`, "success", nowMs, "order");
  refreshVillageOrders(state, nowMs);
  return {
    ok: true,
    message: `Delivered "${order.title}" to ${order.requester}: +${order.rewardCoins} coins & +${order.rewardReputation} reputation!`,
    sound: "coin",
    coinsDelta: order.rewardCoins,
  };
}

/* ------------------------------------------------------------------ */
/* Traveling Merchant Cart                                             */
/* ------------------------------------------------------------------ */

/** The cart parks on the south footpath entrance. */
export const MERCHANT_SPOT = { x: 17, z: 25 } as const;
/** Traveling trader / shopper visits more often (was 18 min). */
export const MERCHANT_PERIOD_MS = 9 * 60_000;
export const MERCHANT_STAY_MS = 210_000;
/** Edge approach / exit walk duration for merchant cart. */
export const MERCHANT_APPROACH_MS = 14_000;
/** After a fulfilled trade the merchant waves goodbye within this long. */
const MERCHANT_FAREWELL_MS = 20_000;

const MERCHANT_NAMES = ["Old Tamsin the Potter", "Basil the Tinker", "Juniper the Spice Trader", "Wendell the Peddler"];
const MERCHANT_REQUESTS: HarvestItemId[] = [
  "turnip", "carrot", "wheat", "tomato", "sunflower", "strawberry", "egg", "milk", "wool", "duck_egg", "carp", "trout",
  "flour", "jam", "cheese",
];
const MERCHANT_SEEDS: CropId[] = ["pumpkin", "strawberry", "cabbage", "peach_tree", "apple_tree", "sunflower", "lavender", "blueberry", "honeydew"];

export function isMerchantActive(state: FarmState, nowMs: number): boolean {
  const c = state.merchantCart;
  return !!c && !c.fulfilled && nowMs >= c.arrivedAt && nowMs < c.departsAt;
}

export function spawnMerchantCart(state: FarmState, nowMs: number, key: number): MerchantCartState {
  const h = (salt: number) => hash01(state.seed, key, salt);
  // Half the time the merchant asks for something already in your Warehouse.
  const owned = MERCHANT_REQUESTS.filter((id) => (state.inventory.harvest[id] ?? 0) > 0);
  const pool = owned.length > 0 && h(1) < 0.5 ? owned : MERCHANT_REQUESTS;
  const requestItem = pool[Math.floor(h(2) * pool.length)];
  const artisan = HARVEST_ITEMS[requestItem]?.kind === "artisan";
  const requestQty = artisan ? 1 + Math.floor(h(3) * 2) : 2 + Math.floor(h(3) * 3);
  const friend = hasScrapbook(state, "merchant_friend") ? 1.1 : 1;
  const rewardCoins = Math.round((HARVEST_ITEMS[requestItem]?.basePrice ?? 40) * requestQty * 1.6 * friend);
  // Walk in from one map edge, park at the south gate, leave by a different edge.
  const edges = merchantEdges();
  const inIdx = Math.floor(h(9) * edges.length);
  const outIdx = (inIdx + 1 + Math.floor(h(10) * (edges.length - 1))) % edges.length;
  const arrivedAt = nowMs + MERCHANT_APPROACH_MS;
  const cart: MerchantCartState = {
    id: `merchant-${key}`,
    traderName: MERCHANT_NAMES[Math.floor(h(4) * MERCHANT_NAMES.length)],
    x: MERCHANT_SPOT.x,
    z: MERCHANT_SPOT.z,
    enterX: edges[inIdx].x,
    enterZ: edges[inIdx].z,
    exitX: edges[outIdx].x,
    exitZ: edges[outIdx].z,
    phase: "arriving",
    arrivedAt,
    departsAt: arrivedAt + MERCHANT_STAY_MS,
    requestItem,
    requestQty,
    rewardCoins,
    fulfilled: false,
    tradeQueued: false,
  };
  if (h(5) < 0.6) {
    cart.rewardSeed = MERCHANT_SEEDS[Math.floor(h(6) * MERCHANT_SEEDS.length)];
    cart.rewardSeedQty = 2 + Math.floor(h(7) * 2);
  } else {
    cart.rewardFeed = 4 + Math.floor(h(8) * 5);
  }
  state.merchantCart = cart;
  pushFarmEvent(
    state,
    `${cart.traderName}'s cart is rolling down the lane to the south gate — wants ${requestQty} ${itemName(requestItem)}!`,
    "success",
    nowMs,
    "merchant"
  );
  return cart;
}

function merchantArrival(state: FarmState, window: number): number {
  return window * MERCHANT_PERIOD_MS + hash01(state.seed, window, 0x3e7c) * (MERCHANT_PERIOD_MS - MERCHANT_STAY_MS - 60_000);
}

/** Map-edge tiles the merchant walks in from / out to (south lane, west & east roads). */
function merchantEdges(): Array<{ x: number; z: number }> {
  return [
    { x: MERCHANT_SPOT.x, z: WORLD_SIZE - 1 },
    { x: 0, z: MERCHANT_SPOT.z },
    { x: WORLD_SIZE - 1, z: MERCHANT_SPOT.z },
  ];
}

/** When the merchant has finished walking off the map. */
export function merchantGoneAt(cart: MerchantCartState): number {
  return cart.departsAt + MERCHANT_APPROACH_MS;
}

/** Phase from the cart's timeline: walk in → trade at the gate → walk out. */
export function merchantPhaseAt(cart: MerchantCartState, nowMs: number): MerchantPhase {
  if (nowMs < cart.arrivedAt) return "arriving";
  if (nowMs < cart.departsAt) return "trading";
  return "leaving";
}

/**
 * Where the merchant stands right now (tile coords, same space as `x`/`z`):
 * lerps from the map edge to the gate while arriving and back out while leaving.
 */
export function merchantPositionAt(cart: MerchantCartState, nowMs: number): { x: number; z: number } {
  const phase = merchantPhaseAt(cart, nowMs);
  if (phase === "trading") return { x: cart.x, z: cart.z };
  if (phase === "arriving") {
    const t = clamp(1 - (cart.arrivedAt - nowMs) / MERCHANT_APPROACH_MS, 0, 1);
    const ex = cart.enterX ?? cart.x;
    const ez = cart.enterZ ?? cart.z;
    return { x: ex + (cart.x - ex) * t, z: ez + (cart.z - ez) * t };
  }
  const t = clamp((nowMs - cart.departsAt) / MERCHANT_APPROACH_MS, 0, 1);
  const ox = cart.exitX ?? cart.x;
  const oz = cart.exitZ ?? cart.z;
  return { x: cart.x + (ox - cart.x) * t, z: cart.z + (oz - cart.z) * t };
}

/**
 * Merchant cart retired from live play — clear any leftover save state and
 * never spawn a new cart.
 */
export function tickMerchant(state: FarmState, _prevMs: number, _nowMs: number): void {
  if (state.merchantCart) state.merchantCart = null;
}

/** The cart is still walking in from the map edge (trades can be packed, not handed over yet). */
export function isMerchantApproaching(state: FarmState, nowMs: number): boolean {
  const c = state.merchantCart;
  return !!c && !c.fulfilled && nowMs < c.arrivedAt;
}

export function queueMerchantTrade(_state: FarmState, _nowMs: number): ActionResult {
  return { ok: false, message: "The traveling merchant no longer visits the meadow." };
}

export function pickupMerchantTrade(state: FarmState, farmer: FarmerAgent | undefined, nowMs: number): ActionResult {
  if (!farmer) return fail("That farmer isn't on the farm.");
  const cart = state.merchantCart;
  if (!cart || !(isMerchantActive(state, nowMs) || isMerchantApproaching(state, nowMs))) return fail("No Traveling Merchant is waiting at the gate.");
  const c = farmer.carrying;
  if (c?.kind === "merchant_trade" && c.itemId === cart.requestItem && c.quantity >= cart.requestQty) {
    return { ok: true, message: `${farmer.name} already has the merchant's goods.`, sound: "plant" };
  }
  stashCarry(state, farmer);
  const taken = takeFromWarehouse(state, cart.requestItem, cart.requestQty, "common");
  if (!taken) return fail(`The Warehouse needs ${cart.requestQty} ${itemName(cart.requestItem)} for this trade.`);
  farmer.carrying = { kind: "merchant_trade", itemId: cart.requestItem, quantity: cart.requestQty };
  return { ok: true, message: `${farmer.name} packed ${cart.requestQty} ${itemName(cart.requestItem)} for ${cart.traderName}.`, sound: "plant" };
}

export function deliverMerchantTrade(state: FarmState, farmer: FarmerAgent | undefined, nowMs: number): ActionResult {
  if (!farmer) return fail("That farmer isn't on the farm.");
  const cart = state.merchantCart;
  const c = farmer.carrying;
  if (c?.kind !== "merchant_trade") return fail(`${farmer.name} isn't carrying anything for the merchant.`);
  if (cart && isMerchantApproaching(state, nowMs)) return fail(`${cart.traderName} is still walking up the lane — wait at the south gate.`);
  if (!cart || !isMerchantActive(state, nowMs)) return fail("The merchant has already left — store the goods back in the Warehouse.");
  if (c.itemId !== cart.requestItem || c.quantity < cart.requestQty) return fail(`${cart.traderName} wants ${cart.requestQty} ${itemName(cart.requestItem)}.`);
  c.quantity -= cart.requestQty;
  if (c.quantity <= 0) farmer.carrying = null;
  cart.fulfilled = true;
  cart.tradeQueued = false;
  cart.departsAt = Math.min(cart.departsAt, nowMs + MERCHANT_FAREWELL_MS);
  earnCoins(state, cart.rewardCoins, nowMs);
  const extras: string[] = [];
  if (cart.rewardSeed && (cart.rewardSeedQty ?? 0) > 0) {
    state.inventory.seeds[cart.rewardSeed] = (state.inventory.seeds[cart.rewardSeed] ?? 0) + cart.rewardSeedQty!;
    extras.push(`${cart.rewardSeedQty} ${CROP_CATALOG[cart.rewardSeed].name} seeds`);
  }
  if ((cart.rewardFeed ?? 0) > 0) {
    state.inventory.feed = (state.inventory.feed ?? 0) + cart.rewardFeed!;
    extras.push(`${cart.rewardFeed} feed sacks`);
  }
  unlockScrapbook(state, "merchant_friend", nowMs);
  const bonus = extras.length > 0 ? ` plus ${extras.join(" & ")}` : "";
  pushFarmEvent(state, `${farmer.name} traded with ${cart.traderName}: +${cart.rewardCoins} coins${bonus}!`, "success", nowMs, "merchant-trade");
  return { ok: true, message: `${cart.traderName} beams: +${cart.rewardCoins} coins${bonus}!`, sound: "coin", coinsDelta: cart.rewardCoins };
}

/* ------------------------------------------------------------------ */
/* Artisan workshops                                                   */
/* ------------------------------------------------------------------ */

export type WorkshopType = keyof typeof ARTISAN_RECIPES;
export const WORKSHOP_TYPES = Object.keys(ARTISAN_RECIPES) as WorkshopType[];
/** Progress a farmer's stir / tend gives a processing batch. */
export const WORKSHOP_TEND_BOOST = 0.2;

export function isWorkshopType(type: string | undefined): type is WorkshopType {
  return !!type && (WORKSHOP_TYPES as string[]).includes(type);
}

export function recipeFor(type: string | undefined): ArtisanRecipe | null {
  return isWorkshopType(type) ? ARTISAN_RECIPES[type] : null;
}

/** Workshop accepting this item as input (first match), if any. */
export function workshopForInput(itemId: HarvestItemId): WorkshopType | null {
  return WORKSHOP_TYPES.find((w) => ARTISAN_RECIPES[w].inputs.includes(itemId)) ?? null;
}

/** Harvest Bonfire: artisan workshops simmer +25% faster. */
export const BONFIRE_WORKSHOP_SPEED = 1.25;

function workshopSpeed(state: FarmState, nowMs?: number): number {
  const e = state.activeEvent;
  const bonfire = !!e && e.type === "harvest_bonfire" && (nowMs === undefined || nowMs < e.endsAt);
  return (hasScrapbook(state, "artisan_kettle") ? 1.08 : 1) * (bonfire ? BONFIRE_WORKSHOP_SPEED : 1);
}

/** Batch quality from the delivering farmhand's artisan skill (and the input's quality). */
export function artisanBatchQuality(farmer: FarmerAgent | undefined, input: QualityTier = "common"): QualityTier {
  const xp = Number(farmer?.xp?.artisan) || 0;
  const score = xp + (farmer?.leaning === "artisan" ? 15 : 0) + (input === "heirloom" ? 40 : input === "fine" ? 20 : 0);
  return score >= 75 ? "heirloom" : score >= 30 ? "fine" : "common";
}

export function resetWorkshop(s: Pick<StructureInstance, "batchState" | "batchProgress" | "batchInput" | "batchOutput" | "batchQty" | "batchQuality">): void {
  delete s.batchInput;
  s.batchState = "idle";
  s.batchProgress = 0;
  delete s.batchOutput;
  delete s.batchQty;
  delete s.batchQuality;
}

function cancelTrip(state: FarmState, s: StructureInstance) {
  const trip = s.line?.trip;
  if (trip?.direction === "supply") addToWarehouse(state, trip.item, 1, trip.quality);
  if (s.line) delete s.line.trip;
}

export function packWorkshop(state: FarmState, tile: FarmTile, nowMs: number) {
  const s = tile.structure;
  if (!s || s.isPart || !isWorkshopType(s.type)) return;
  cancelTrip(state, s);
  if (s.batchState === "ready") collectWorkshopOutput(state, tile, undefined, nowMs);
  else if (s.batchInput) addToWarehouse(state, s.batchInput.item, 1, s.batchInput.quality);
}

export function setBasketLine(state: FarmState, tile: FarmTile, action: Extract<PlayerAction, { type: "set_basket_line" }>): ActionResult {
  const s = tile.structure;
  const recipe = recipeFor(s?.type);
  if (!s || !recipe || s.isPart) return fail("Select an artisan workshop.");
  const { enabled, ingredient, reserve, target } = action;
  if (enabled !== undefined && typeof enabled !== "boolean") return fail("Choose crew or basket delivery.");
  if (ingredient != null && !recipe.inputs.includes(ingredient)) return fail("That ingredient doesn't fit this recipe.");
  if (reserve !== undefined && (!Number.isInteger(reserve) || reserve < 0 || reserve > 20)) return fail("Keep 0–20 of each ingredient.");
  if (target !== undefined && (!Number.isInteger(target) || target < 0 || target > 50 || target % recipe.outputQty)) return fail("Choose a whole number of batches up to 50 units.");
  if (enabled === false) cancelTrip(state, s);
  const rule = s.line ??= { ...EMPTY_LINE };
  if (enabled !== undefined) rule.enabled = enabled;
  if (ingredient !== undefined) rule.ingredient = ingredient;
  if (reserve !== undefined) rule.reserve = reserve;
  if (target !== undefined) rule.target = target;
  return { ok: true, sound: "gate" };
}

function startBatch(s: StructureInstance, item: HarvestItemId, quality: QualityTier, nowMs: number, farmer?: FarmerAgent) {
  const recipe = recipeFor(s.type)!;
  s.batchInput = { item, quality };
  s.batchState = "processing";
  s.batchProgress = 0;
  s.batchOutput = recipe.output;
  s.batchQty = recipe.outputQty;
  s.batchQuality = artisanBatchQuality(farmer, quality);
  s.lastOperatedAt = nowMs;
}

/** Step to the next arrival or batch completion. Idle lines skip the rest of the offline tick. */
export function tickWorkshops(state: FarmState, dt: number, nowMs: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  const sites = logisticsSites(state);
  if (!sites.shops.length) return 0;
  let finished = 0;
  const routes = sites.shops.map(shop => ({
    shop, ...connection(sites, shop), recipe: recipeFor(shop.structure!.type)!, duration: 0,
  }));
  let remaining = dt;
  while (remaining > 1e-9) {
    const speed = workshopSpeed(state, nowMs - remaining * 1000);
    const loads = new Map<FarmTile, number>();
    for (const { shop, hub, recipe } of routes) {
      const s = shop.structure!;
      const line = s.line;
      if (!line?.enabled) continue;
      if (line.trip && (line.trip.hubX !== hub?.x || line.trip.hubZ !== hub?.z)) cancelTrip(state, s);
      if (!hub || s.batchState === "processing") continue;
      if (!line.trip) {
        const origin = { hubX: hub.x, hubZ: hub.z, progress: 0 };
        if (s.batchState === "ready") {
          line.trip = { ...origin, direction: "return", item: s.batchOutput ?? recipe.output, quality: s.batchQuality ?? "common" };
        } else {
          const { item } = dispatchStatus(state, sites, shop);
          if (!item) continue;
          const taken = takeFromWarehouse(state, item, 1, "common");
          if (!taken) continue;
          line.trip = { ...origin, direction: "supply", item, quality: bestTier(taken) };
        }
      }
      loads.set(hub, (loads.get(hub) ?? 0) + 1);
    }
    // Freeze winch loads for this step before moving any basket.
    let step = remaining;
    for (const route of routes) {
      const { shop, hub, span, boosted, recipe } = route;
      const s = shop.structure!;
      const trip = s.line?.trip;
      if (trip && hub) {
        route.duration = travelSeconds(span, boosted, state.clock.windStrength, loads.get(hub) ?? 1);
        step = Math.min(step, (1 - trip.progress) * route.duration);
      } else if (s.batchState === "processing") {
        route.duration = recipe.processSeconds / speed;
        step = Math.min(step, (1 - (s.batchProgress ?? 0)) * route.duration);
      }
    }
    step = Math.max(1e-9, step);
    remaining -= step;
    const at = nowMs - remaining * 1000;
    for (const { shop, hub, duration, recipe } of routes) {
      const s = shop.structure!;
      const trip = s.line?.trip;
      if (trip && hub) {
        trip.progress += step / duration;
        if (trip.progress < 1 - 1e-9) continue;
        delete s.line!.trip;
        if (trip.direction === "supply") startBatch(s, trip.item, trip.quality, at);
        else {
          const qty = s.batchQty ?? recipe.outputQty;
          if (collectWorkshopOutput(state, shop, undefined, at).ok) s.line!.delivered += qty;
        }
      } else if (s.batchState === "processing") {
        s.batchProgress = (s.batchProgress ?? 0) + step / duration;
        if (s.batchProgress < 1 - 1e-9) continue;
        s.batchProgress = 1;
        s.batchState = "ready";
        finished++;
        if (!s.line?.enabled) pushFarmEvent(state, `${s.batchQty ?? recipe.outputQty} ${itemName(s.batchOutput ?? recipe.output)} ready on the workshop sill!`, "success", at, "workshop");
      }
    }
  }
  return finished;
}

export function pickupWorkshopInput(
  state: FarmState,
  farmer: FarmerAgent | undefined,
  targetType: BuildingId,
  itemId: HarvestItemId
): ActionResult {
  if (!farmer) return fail("That farmer isn't on the farm.");
  const recipe = recipeFor(targetType);
  if (!recipe) return fail("That building doesn't take artisan ingredients.");
  if (!recipe.inputs.includes(itemId)) return fail(`The ${recipe.label} doesn't use ${itemName(itemId)}.`);
  const c = farmer.carrying;
  if (c?.kind === "workshop_input" && c.itemId === itemId && c.targetType === targetType) {
    return { ok: true, message: `${farmer.name} already has ${itemName(itemId)} for the workshop.`, sound: "plant" };
  }
  stashCarry(state, farmer);
  const taken = takeFromWarehouse(state, itemId, 1, "common");
  if (!taken) return fail(`No ${itemName(itemId)} in the Warehouse.`);
  const quality = bestTier(taken);
  farmer.carrying = { kind: "workshop_input", itemId, quantity: 1, targetType, ...(quality === "common" ? {} : { quality }) };
  return { ok: true, message: `${farmer.name} picked up ${itemName(itemId)} for the workshop.`, sound: "plant" };
}

export function deliverWorkshopInput(state: FarmState, tile: FarmTile, farmer: FarmerAgent | undefined, nowMs: number): ActionResult {
  tile = workshopAnchor(state, tile);
  if (!farmer) return fail("That farmer isn't on the farm.");
  const s = tile.structure;
  const recipe = recipeFor(s?.type);
  if (!s || !recipe) return fail("There's no artisan workshop here.");
  const c = farmer.carrying;
  if (s.line?.enabled) return fail("The basket line supplies this workshop.");
  if (c?.kind !== "workshop_input") return fail(`${farmer.name} isn't carrying any ingredients.`);
  if (!recipe.inputs.includes(c.itemId)) return fail(`The ${recipe.label} doesn't use ${itemName(c.itemId)}.`);
  const state0 = s.batchState ?? "idle";
  if (state0 === "processing") return fail(`A batch is already ${recipe.label.toLowerCase()} — check back soon!`);
  if (state0 === "ready") return fail("Collect the finished batch from the sill first.");
  c.quantity -= 1;
  if (c.quantity <= 0) farmer.carrying = null;
  startBatch(s, c.itemId, c.quality ?? "common", nowMs, farmer);
  const tierNote = s.batchQuality === "common" ? "" : ` (${s.batchQuality === "heirloom" ? "Heirloom" : "Fine"} batch!)`;
  return { ok: true, message: `${farmer.name} started ${recipe.label}${tierNote}.`, sound: "plant" };
}

export function collectWorkshopOutput(state: FarmState, tile: FarmTile, farmer: FarmerAgent | undefined, nowMs: number): ActionResult {
  tile = workshopAnchor(state, tile);
  const s = tile.structure;
  const recipe = recipeFor(s?.type);
  if (!s || !recipe) return fail("There's no artisan workshop here.");
  if (s.line?.trip || (s.line?.enabled && farmer)) return fail("The basket line handles pickup.");
  if (s.batchState !== "ready") {
    return fail(s.batchState === "processing" ? `Still ${recipe.label.toLowerCase()} (${Math.floor((s.batchProgress ?? 0) * 100)}%).` : "Nothing waiting on the sill.");
  }
  const itemId = s.batchOutput ?? recipe.output;
  const qty = Math.max(1, s.batchQty ?? recipe.outputQty);
  const quality = s.batchQuality ?? "common";
  resetWorkshop(s);
  s.lastOperatedAt = nowMs;
  if (farmer) {
    stashCarry(state, farmer);
    farmer.carrying = { kind: "harvest", itemId, quantity: qty, ...(quality !== "common" ? { quality } : {}) };
    awardXp(farmer, "artisan", 4);
  } else {
    addToWarehouse(state, itemId, qty, quality);
  }
  state.stats.artisanCrafted = (state.stats.artisanCrafted ?? 0) + qty;
  advanceWish(state, "craft_artisan", qty, nowMs);
  unlockScrapbook(state, "artisan_kettle", nowMs);
  const who = farmer?.name ?? (s.line?.enabled ? "Basket line" : "You");
  const tier = quality === "common" ? "" : `${quality === "heirloom" ? "Heirloom" : "Fine"} `;
  pushFarmEvent(state, `${who} collected ${qty} ${tier}${itemName(itemId)}!`, "success", nowMs, "artisan");
  return { ok: true, message: `${who} collected ${qty} ${tier}${itemName(itemId)} from the sill!`, sound: "harvest" };
}

/** Secondary tiles of a multi-tile workshop hand off to the anchor that holds the batch. */
function workshopAnchor(state: FarmState, tile: FarmTile): FarmTile {
  if (!tile.structure?.isPart) return tile;
  return resolveStructureAnchor(state, tile.x, tile.z) ?? tile;
}

/** A farmer stirring / tending a processing batch nudges it +20%. */
export function tendWorkshop(state: FarmState, tile: FarmTile, farmer: FarmerAgent | undefined, nowMs: number): ActionResult {
  tile = workshopAnchor(state, tile);
  const s = tile.structure;
  const recipe = recipeFor(s?.type);
  if (!s || !recipe) return fail("There's no artisan workshop here.");
  if (s.batchState === "ready") return collectWorkshopOutput(state, tile, farmer, nowMs);
  if (s.batchState === "processing") {
    s.batchProgress = Math.min(1, (s.batchProgress ?? 0) + WORKSHOP_TEND_BOOST);
    s.lastOperatedAt = nowMs;
    awardXp(farmer, "artisan", 1);
    if (s.batchProgress >= 1) {
      s.batchState = "ready";
      s.batchProgress = 1;
    }
    const who = farmer?.name ?? "You";
    const pct = Math.floor(s.batchProgress * 100);
    return { ok: true, message: `${who} tended the ${recipe.label.toLowerCase()} — ${pct}% done.`, sound: "plant" };
  }
  if (farmer?.carrying?.kind === "workshop_input") return deliverWorkshopInput(state, tile, farmer, nowMs);
  const inputs = recipe.inputs.map(itemName).join(" / ");
  return { ok: true, message: `The workshop is idle — bring ${inputs} to start ${recipe.label}.`, sound: "plant" };
}

/* ------------------------------------------------------------------ */
/* Bench company                                                       */
/* ------------------------------------------------------------------ */

export function restAtBench(state: FarmState, farmer: FarmerAgent | undefined, x: number, z: number, nowMs: number): ActionResult {
  if (!farmer) return fail("That farmer isn't on the farm.");
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  const tile = state.tiles.find((t) => t.x === bx && t.z === bz);
  if (!tile || tile.structure?.type !== "bench") return fail("There's no Cozy Timber Bench here.");
  ensureFarmerProgress(farmer);
  const cozy = hasScrapbook(state, "cozy_company") ? 1.15 : 1;
  farmer.mood = clamp((farmer.mood ?? DEFAULT_FARMER_MOOD) + BENCH_MOOD_BOOST * cozy, 0, 100);
  farmer.restTimer = Math.max(farmer.restTimer ?? 0, 2);
  const line = BENCH_CHATTER[Math.floor(hash01(state.seed, Math.floor(nowMs / 1000), bx, bz, 0xbe7c) * BENCH_CHATTER.length)];
  setChatter(farmer, line, nowMs);
  const near = (px: number, pz: number) => Math.abs(Math.floor(px) - bx) <= BENCH_COMPANY_RADIUS && Math.abs(Math.floor(pz) - bz) <= BENCH_COMPANY_RADIUS;
  const friends: string[] = [];
  for (const f of state.farmers) {
    if (f === farmer || !near(f.x, f.z)) continue;
    ensureFarmerProgress(f);
    f.mood = clamp((f.mood ?? DEFAULT_FARMER_MOOD) + BENCH_COMPANY_BOOST * cozy, 0, 100);
    setChatter(f, `Scoot over, ${farmer.name}!`, nowMs);
    friends.push(f.name);
  }
  for (const c of state.companions ?? []) {
    if (!near(c.x, c.z)) continue;
    c.happiness = clamp(c.happiness + 8, 0, 100);
    friends.push(c.name);
  }
  if (friends.length > 0) {
    farmer.mood = clamp(farmer.mood + BENCH_COMPANY_BOOST * cozy * 0.5, 0, 100);
    unlockScrapbook(state, "cozy_company", nowMs);
    return { ok: true, message: `${farmer.name} shared a cozy rest with ${friends.join(" & ")}.`, sound: "coin" };
  }
  return { ok: true, message: `${farmer.name} rests a moment on the bench: "${line}"`, sound: "coin" };
}

export function setFarmerLeaning(state: FarmState, farmer: FarmerAgent | undefined, leaning: FarmerLeaning): ActionResult {
  if (!farmer) return fail("That farmer isn't on the farm.");
  if (!FARMER_LEANINGS.includes(leaning)) return fail("Unknown chore leaning.");
  ensureFarmerProgress(farmer);
  farmer.leaning = leaning;
  const label = leaning === "balanced" ? "a bit of everything" : leaning === "herd" ? "the herd" : leaning === "pond" ? "the pond" : leaning === "artisan" ? "artisan workshops" : "the crops";
  return { ok: true, message: `${farmer.name} will lean toward ${label}.`, sound: "plant" };
}

/* ------------------------------------------------------------------ */
/* Roadside Farm Stand villagers                                       */
/* ------------------------------------------------------------------ */

/**
 * Off-map south lane point (beyond the last tile) so guests walk onto the farm
 * and only despawn after they've walked back off-camera — never mid-meadow.
 */
export const VILLAGE_ENTRANCE = { x: 17.5, z: WORLD_SIZE + 1.35 } as const;
export const VISITOR_PERIOD_MS = 90_000;
export const VISITOR_SPEED = 1.4;
export const VISITOR_BROWSE_SECONDS = 5;
export const MAX_STAND_VISITORS = 2;

/** South off-map spawn / exit, nudged toward the stand's lane when known. */
export function visitorLanePoint(standX?: number): { x: number; z: number } {
  const x = typeof standX === "number" && Number.isFinite(standX) ? standX : VILLAGE_ENTRANCE.x;
  return { x, z: VILLAGE_ENTRANCE.z };
}
/** Farm-fresh premium villagers pay at the stand. */
export const FARM_STAND_BONUS = 1.15;

const VILLAGERS: Array<{ name: string; accentColor: string }> = [
  { name: "Mabel", accentColor: "#C77DAA" },
  { name: "Tobias", accentColor: "#5E8FB8" },
  { name: "Posy", accentColor: "#E3A04B" },
  { name: "Hugo", accentColor: "#7A9A57" },
  { name: "Linnea", accentColor: "#B85C5C" },
  { name: "Barnaby", accentColor: "#8C6BB0" },
  { name: "Ivy", accentColor: "#4FA38C" },
  { name: "Otis", accentColor: "#A6764E" },
];

function findFarmStand(state: FarmState): FarmTile | null {
  let best: FarmTile | null = null;
  let bestD = Infinity;
  const lane = visitorLanePoint();
  for (const t of state.tiles) {
    if (t.structure?.type !== "farm_stand" || t.structure.isPart || !isUnlockedTile(state, t)) continue;
    const d = Math.hypot(t.x + 0.5 - lane.x, t.z + 0.5 - lane.z);
    if (d < bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

function visitorBuys(state: FarmState, v: VillagerVisitor, nowMs: number): number {
  const available = (id: HarvestItemId) => (state.inventory.harvest[id] ?? 0) - (state.living?.crew?.reserve?.[id] ?? 0);
  const stocked = HARVEST_ITEM_IDS.filter((id) => available(id) > 0);
  if (stocked.length === 0) {
    v.boughtLabel = "Just admiring!";
    return 0;
  }
  const r = hash01(state.seed, Math.floor(nowMs / 1000), v.id.length, 0x57a2);
  const id = stocked[Math.floor(r * stocked.length)];
  const want = 1 + (hash01(state.seed, Math.floor(nowMs / 1000), 0x57a3) < 0.5 ? 1 : 0);
  const qty = Math.min(want, available(id));
  const taken = takeFromWarehouse(state, id, qty, "common");
  if (!taken) return 0;
  const tiers: QualityTier[] = ["common", "fine", "heirloom"];
  let coins = 0;
  for (const tier of tiers) coins += Math.round(unitPrice(state, id, tier, 1) * FARM_STAND_BONUS) * taken[tier];
  earnCoins(state, coins, nowMs);
  recordIncome(state, "stand", coins);
  v.boughtLabel = `${taken.total} ${itemName(id)} (+${coins})`;
  pushFarmEvent(state, `${v.name} bought ${taken.total} ${itemName(id)} at your Farm Stand (+${coins} coins)!`, "success", nowMs, "stand");
  return coins;
}

/** Walk / browse / buy / leave, consuming `dt` seconds (so offline chunks resolve fully). */
function advanceVisitor(state: FarmState, v: VillagerVisitor, dt: number, nowMs: number): { coins: number; gone: boolean } {
  let left = dt;
  let coins = 0;
  // Extra iterations — the south off-map lane is farther than the old mid-map gate.
  for (let guard = 0; guard < 16 && left > 1e-6; guard++) {
    if (v.state === "browsing") {
      const use = Math.min(left, v.timer);
      v.timer -= use;
      left -= use;
      if (v.timer <= 1e-6) {
        coins += visitorBuys(state, v, nowMs);
        v.state = "leaving";
      }
      continue;
    }
    const lane = visitorLanePoint(v.standX);
    const tx = v.state === "arriving" ? v.standX : lane.x;
    const tz = v.state === "arriving" ? v.standZ : lane.z;
    const dx = tx - v.x;
    const dz = tz - v.z;
    const dist = Math.hypot(dx, dz);
    const step = VISITOR_SPEED * left;
    if (Math.abs(dx) > 0.01) v.facing = dx > 0 ? 1 : -1;
    if (dist <= step) {
      v.x = tx;
      v.z = tz;
      left -= dist / VISITOR_SPEED;
      if (v.state === "arriving") {
        v.state = "browsing";
        v.timer = VISITOR_BROWSE_SECONDS;
      } else {
        return { coins, gone: true };
      }
    } else {
      v.x += (dx / dist) * step;
      v.z += (dz / dist) * step;
      left = 0;
    }
  }
  return { coins, gone: false };
}

function visitorArrival(state: FarmState, window: number): number {
  return window * VISITOR_PERIOD_MS + hash01(state.seed, window, 0x71a5) * (VISITOR_PERIOD_MS - 20_000);
}

export function spawnVisitor(state: FarmState, stand: FarmTile, window: number): VillagerVisitor {
  const who = VILLAGERS[Math.floor(hash01(state.seed, window, 0x71a6) * VILLAGERS.length)];
  const standX = stand.x + 0.5;
  const lane = visitorLanePoint(standX);
  const v: VillagerVisitor = {
    id: `villager-${window}`,
    name: who.name,
    accentColor: who.accentColor,
    x: lane.x,
    z: lane.z,
    facing: 1,
    state: "arriving",
    standX,
    standZ: stand.z + 1.35,
    timer: 0,
  };
  (state.visitors ??= []).push(v);
  return v;
}

/** Strolling villagers visit any Roadside Farm Stand. Returns coins earned at the stand. */
export function tickVisitors(state: FarmState, dt: number, prevMs: number, nowMs: number): number {
  if (!Array.isArray(state.visitors)) state.visitors = [];
  let coins = 0;
  const keep: VillagerVisitor[] = [];
  for (const v of state.visitors) {
    const r = advanceVisitor(state, v, dt, nowMs);
    coins += r.coins;
    if (!r.gone) keep.push(v);
  }
  state.visitors = keep;
  const stand = findFarmStand(state);
  if (!stand) return coins;
  const first = Math.floor(prevMs / VISITOR_PERIOD_MS);
  const last = Math.floor(nowMs / VISITOR_PERIOD_MS);
  for (let w = first; w <= last; w++) {
    const at = visitorArrival(state, w);
    if (!(prevMs < at && at <= nowMs) || state.visitors.length >= MAX_STAND_VISITORS) continue;
    if (state.visitors.some((v) => v.id === `villager-${w}`)) continue;
    const v = spawnVisitor(state, stand, w);
    const r = advanceVisitor(state, v, (nowMs - at) / 1000, nowMs);
    coins += r.coins;
    if (r.gone) state.visitors = state.visitors.filter((x) => x !== v);
  }
  return coins;
}

/* ------------------------------------------------------------------ */
/* State bootstrap & per-step tick                                     */
/* ------------------------------------------------------------------ */

/** Brings any save up to the A+B+C progression shape. Idempotent and cheap. */
export function ensureProgressionState(state: FarmState, nowMs: number): void {
  if (typeof state.reputation !== "number" || !Number.isFinite(state.reputation)) state.reputation = 0;
  const st = state.stats;
  if (st) {
    st.artisanCrafted ??= 0;
    st.giantCropsHarvested ??= 0;
    st.ordersCompleted ??= 0;
  }
  if (state.inventory && (!state.inventory.quality || typeof state.inventory.quality !== "object")) state.inventory.quality = {};
  if (state.market && (!state.market.recentSales || typeof state.market.recentSales !== "object")) state.market.recentSales = {};
  if (state.merchantCart === undefined) state.merchantCart = null;
  if (!Array.isArray(state.visitors)) state.visitors = [];
  ensureScrapbook(state);
  if (state.inventory?.harvest) ensureWishes(state, nowMs);
  if (state.inventory?.harvest) refreshVillageOrders(state, nowMs);
  for (const f of state.farmers ?? []) ensureFarmerProgress(f);
  ensureSimFarmState(state);
  ensureEcologyState(state, nowMs);
}

export interface ProgressionStepResult {
  standCoins: number;
  batchesFinished: number;
}

/** Per-simulation-step upkeep for every progression system. */
export function tickProgression(state: FarmState, dt: number, nowMs: number, babiesBorn: number): ProgressionStepResult {
  const prevMs = nowMs - dt * 1000;
  refreshCrewBuffs(state, nowMs);
  const batchesFinished = tickWorkshops(state, dt, nowMs);
  tickMarketDemand(state, dt);
  tickMerchant(state, prevMs, nowMs);
  refreshVillageOrders(state, nowMs);
  const standCoins = tickVisitors(state, dt, prevMs, nowMs);

  // Crew mood drifts gently toward content; rainbows lift everyone's spirits.
  const rainbow = (state.activeEvent?.type === "rainbow_bloom" || state.activeEvent?.type === "double_rainbow") && nowMs < state.activeEvent.endsAt;
  // Firefly Concert: a gentle mood lift for the whole crew.
  const concert = state.activeEvent?.type === "firefly_concert" && nowMs < state.activeEvent.endsAt;
  for (const f of state.farmers ?? []) {
    const mood = typeof f.mood === "number" ? f.mood : DEFAULT_FARMER_MOOD;
    const horse = isNearMoraleHorse(state, f) ? HORSE_MORALE_MOOD : 0;
    const target = rainbow ? 100 : concert ? 85 : (isNightTime(state.clock.timeOfDay) ? 55 : 62) + horse;
    const rate = rainbow ? 0.3 : concert ? 0.08 : 0.02;
    f.mood = clamp(mood + clamp(target - mood, -rate * dt, rate * dt), 0, 100);
    if (f.chatter && typeof f.chatterUntil === "number" && nowMs >= f.chatterUntil) {
      delete f.chatter;
      delete f.chatterUntil;
    }
  }

  // Wishes & keepsakes from the living world.
  setWishProgress(state, "happy_herd", state.animals.filter((a) => a.happiness >= 80).length, nowMs);
  if (rainbow) unlockScrapbook(state, "rainbow_harvest", nowMs);
  if (babiesBorn > 0) unlockScrapbook(state, "newborn_meadow", nowMs);
  ensureWishes(state, nowMs);
  return { standCoins, batchesFinished };
}

/* ------------------------------------------------------------------ */
/* Farmer wages (paydays)                                              */
/* ------------------------------------------------------------------ */

/** Consecutive missed paydays after which a hired hand walks off the farm. */
export const MAX_MISSED_PAYDAYS = 3;
/** Mood hit for each missed payday. */
export const MISSED_PAYDAY_MOOD_DROP = 18;
/** Small mood lift when wages arrive on time. */
export const PAYDAY_MOOD_LIFT = 4;
/** Below this mood a hired hand grumbles for "hazard pay". */
export const LOW_MOOD_WAGE_THRESHOLD = 40;
/** Grumbling hands draw this much more per payday until their mood recovers. */
export const LOW_MOOD_WAGE_MULT = 1.25;
/** Autumn harvest rush: every hired hand draws a little more. */
export const HARVEST_RUSH_WAGE_MULT = 1.15;
/** Paying a grumbling hand on time wins them back faster than the usual lift. */
export const PAYDAY_RECOVERY_LIFT = 12;

/** Roster slot for a crew member (Rowan = 0, unpaid owner). Falls back to the crew index. */
export function farmerRosterIndex(f: FarmerAgent, crewIndex: number): number {
  if (f.id === "farmer-rowan" || crewIndex === 0) return 0;
  const idx = FARMER_ROSTER.findIndex((e) => e.name === f.name);
  return idx > 0 ? idx : Math.max(1, crewIndex);
}

export interface FarmerWageBreakdown {
  /** Roster base wage (catalog) */
  base: number;
  /** What the next payday will actually cost */
  wage: number;
  /** Short reasons for any surcharge ("Grumbling +25%", "Harvest rush +15%") */
  reasons: string[];
}

/**
 * The wage a crew member will draw at their next payday, with the stress
 * surcharges explained: a grumbling (low-mood) hand wants +25%, and the
 * autumn harvest rush costs +15%. Rowan (crew slot 0) is never paid.
 */
export function farmerWageBreakdown(state: FarmState, f: FarmerAgent): FarmerWageBreakdown {
  const crew = state.farmers ?? [];
  const i = crew.indexOf(f);
  const base = i <= 0 ? 0 : farmerWageCoins(farmerRosterIndex(f, i));
  if (base <= 0) return { base: 0, wage: 0, reasons: [] };
  let mult = 1;
  const reasons: string[] = [];
  const mood = typeof f.mood === "number" ? f.mood : DEFAULT_FARMER_MOOD;
  if (mood < LOW_MOOD_WAGE_THRESHOLD) {
    mult *= LOW_MOOD_WAGE_MULT;
    reasons.push(`Grumbling +${Math.round((LOW_MOOD_WAGE_MULT - 1) * 100)}%`);
  }
  if (state.clock && currentSeason(state) === "autumn") {
    mult *= HARVEST_RUSH_WAGE_MULT;
    reasons.push(`Harvest rush +${Math.round((HARVEST_RUSH_WAGE_MULT - 1) * 100)}%`);
  }
  return { base, wage: Math.round(base * mult), reasons };
}

/** Coins this crew member draws at the next payday, surcharges included (0 for Rowan). */
export function farmerWageFor(state: FarmState, f: FarmerAgent): number {
  return farmerWageBreakdown(state, f).wage;
}

export interface PaydayResult {
  /** Coins paid out this step */
  paid: number;
  /** Hired hands who walked off after too many missed paydays (already removed from the crew) */
  walkedOut: FarmerAgent[];
}

/**
 * Every FARMER_PAY_PERIOD_MS each hired hand (crew index > 0) draws
 * `farmerWageCoins`. Short on coins → `missedPaydays++` and mood drops; after
 * MAX_MISSED_PAYDAYS in a row they walk off (carried goods are stashed first).
 * Rowan, the owner, is never paid. Catches up multiple paydays offline.
 */
export function tickFarmerWages(state: FarmState, nowMs: number): PaydayResult {
  const out: PaydayResult = { paid: 0, walkedOut: [] };
  const crew = state.farmers ?? [];
  const paidNames: string[] = [];
  for (let i = 0; i < crew.length; i++) {
    const f = crew[i];
    if (i === 0 || farmerWageCoins(farmerRosterIndex(f, i)) <= 0) {
      delete f.nextPaydayAt;
      delete f.missedPaydays;
      continue;
    }
    if (typeof f.missedPaydays !== "number" || !Number.isFinite(f.missedPaydays)) f.missedPaydays = 0;
    if (typeof f.nextPaydayAt !== "number" || !Number.isFinite(f.nextPaydayAt)) {
      f.nextPaydayAt = nowMs + FARMER_PAY_PERIOD_MS;
      continue;
    }
    for (let guard = 0; nowMs >= f.nextPaydayAt && guard < 64; guard++) {
      f.nextPaydayAt += FARMER_PAY_PERIOD_MS;
      const mood = typeof f.mood === "number" ? f.mood : DEFAULT_FARMER_MOOD;
      // Re-read each payday: a missed payday can tip a hand into grumbling.
      const { base, wage, reasons } = farmerWageBreakdown(state, f);
      if (state.coins >= wage) {
        state.coins -= wage;
        out.paid += wage;
        recordExpense(state, "crew", wage);
        const grumbling = mood < LOW_MOOD_WAGE_THRESHOLD;
        f.missedPaydays = 0;
        f.mood = clamp(mood + (grumbling ? PAYDAY_RECOVERY_LIFT : PAYDAY_MOOD_LIFT), 0, 100);
        paidNames.push(wage > base ? `${f.name} (${reasons.join(", ")})` : f.name);
        if (grumbling) {
          pushFarmEvent(state, `${f.name} perked up — paid in full, the grumbling fades.`, "success", nowMs, `payday-recover-${f.id}`);
        }
        continue;
      }
      f.missedPaydays += 1;
      f.mood = clamp(mood - MISSED_PAYDAY_MOOD_DROP, 0, 100);
      if (f.missedPaydays >= MAX_MISSED_PAYDAYS) {
        out.walkedOut.push(f);
        pushFarmEvent(
          state,
          `${f.name} walked off the farm after ${f.missedPaydays} missed paydays. Keep ~${wage} coins handy for each hired hand!`,
          "warn",
          nowMs,
          `walkout-${f.id}`
        );
        break;
      }
      const short = Math.max(1, wage - Math.max(0, Math.floor(state.coins)));
      const left = MAX_MISSED_PAYDAYS - f.missedPaydays;
      const grumble = f.mood < LOW_MOOD_WAGE_THRESHOLD ? ` ${f.name} is grumbling now — next wage +${Math.round((LOW_MOOD_WAGE_MULT - 1) * 100)}%.` : "";
      pushFarmEvent(
        state,
        `Couldn't pay ${f.name}'s ${wage}-coin wage (${short} short; ${f.missedPaydays}/${MAX_MISSED_PAYDAYS} missed — ${left === 1 ? "one more and they walk" : `${left} more and they walk`}).${grumble} Sell a harvest to cover it!`,
        "warn",
        nowMs,
        `payday-miss-${f.id}`
      );
    }
  }
  if (paidNames.length > 0) {
    pushFarmEvent(state, `Payday! ${paidNames.join(", ")} collected ${out.paid} coins in wages.`, "info", nowMs, "payday");
  }
  if (out.walkedOut.length > 0) {
    const gone = new Set(out.walkedOut.map((f) => f.id));
    for (const f of out.walkedOut) {
      stashCarry(state, f);
      f.activeTask = null;
      f.path = [];
    }
    for (const p of state.plans ?? []) if (p.claimedByFarmerId && gone.has(p.claimedByFarmerId)) p.claimedByFarmerId = null;
    state.farmers = crew.filter((f) => !gone.has(f.id));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Away Letters                                                        */
/* ------------------------------------------------------------------ */

export interface AwayLetterInput {
  elapsedMs: number;
  cropsRipened: number;
  productsReady: number;
  babiesBorn: number;
  fishGrown: number;
  rainEvents: number;
  standCoins: number;
  scrapbookUnlocked: string[];
}

const SEASON_SUGGESTIONS: Record<Season, Array<{ cropId?: CropId; fishSpecies?: FishSpecies }>> = {
  spring: [{ cropId: "strawberry" }, { cropId: "carrot" }, { cropId: "cabbage" }],
  summer: [{ cropId: "tomato" }, { cropId: "sunflower" }, { cropId: "peach_tree" }],
  autumn: [{ cropId: "pumpkin" }, { cropId: "cabbage" }, { cropId: "apple_tree" }],
  winter: [{ fishSpecies: "trout" }, { fishSpecies: "koi" }, { fishSpecies: "carp" }],
};

export function buildAwayLetter(
  state: FarmState,
  input: AwayLetterInput,
  nowMs: number
): { letterAuthor: string; letterNote: string; letterSuggestion: { label: string; cropId?: CropId; fishSpecies?: FishSpecies } } {
  const crew = state.farmers ?? [];
  // The cheeriest farmhand writes the postcard.
  let author = crew[0];
  for (const f of crew) if ((f.mood ?? 0) > (author?.mood ?? -1)) author = f;
  const season = currentSeason(state);
  const seasonLabel = SEASON_META[season].label;
  const notes: string[] = [];
  const hours = input.elapsedMs / 3_600_000;
  const span = hours >= 1.5 ? `${Math.round(hours)} hours` : `${Math.max(1, Math.round(input.elapsedMs / 60_000))} minutes`;
  notes.push(`We kept the hearth warm for the ${span} you were away.`);
  if (input.babiesBorn > 0) notes.push(`A little one was born in the pasture — ${input.babiesBorn === 1 ? "a tiny new friend" : `${input.babiesBorn} tiny new friends`}!`);
  if (input.cropsRipened > 0) notes.push(`${input.cropsRipened} crop${input.cropsRipened === 1 ? " is" : "s are"} ripe and waiting for your basket.`);
  if (input.productsReady > 0) notes.push(`The animals left ${input.productsReady} fresh gift${input.productsReady === 1 ? "" : "s"} by the coop.`);
  if (input.fishGrown > 0) notes.push(`${input.fishGrown} pond fish grew plump and shiny.`);
  if (input.standCoins > 0) notes.push(`Villagers stopped by the Farm Stand and left ${input.standCoins} coins in the jar.`);
  if (input.rainEvents > 0) notes.push(`The rain gave the fields a good long drink.`);
  if (input.scrapbookUnlocked.length > 0) notes.push(`I tucked something special in your Scrapbook.`);
  notes.push(`The ${seasonLabel.toLowerCase()} air smells lovely today.`);
  const options = SEASON_SUGGESTIONS[season];
  const pick = options[Math.floor(hash01(state.seed, Math.floor(nowMs / 60_000), 0x1e77) * options.length)];
  const label = pick.cropId
    ? `Plant ${CROP_CATALOG[pick.cropId].name} — it loves ${seasonLabel}!`
    : `Stock ${FISH_CATALOG[pick.fishSpecies!].name} fry — the pond stays lively in ${seasonLabel}.`;
  return {
    letterAuthor: author?.name ?? "Rowan",
    letterNote: notes.join(" "),
    letterSuggestion: { label, ...pick },
  };
}


/* ------------------------------------------------------------------ */
/* SimFarm Wave 1: standing season ledger & seasonal prices            */
/* ------------------------------------------------------------------ */

export const DEFAULT_SELL_THRESHOLD = 1.05;
export const DEFAULT_PANTRY_CUSHION = 2;
export const SELL_THRESHOLD_MIN = 0.9;
export const SELL_THRESHOLD_MAX = 1.35;
export const PANTRY_CUSHION_MAX = 50;
/** The ledger checks standing sell rules this often (ms). */
export const AUTO_SELL_PERIOD_MS = 20_000;
/** Permanent Blue-Ribbon market bonus per win, and its cap. */
export const RIBBON_BONUS_STEP = 0.08;
export const RIBBON_BONUS_CAP = 0.24;

export type IncomeKind = keyof SeasonLedgerState["seasonIncome"];
export type ExpenseKind = keyof SeasonLedgerState["seasonExpenses"];

function zeroIncome(): SeasonLedgerState["seasonIncome"] {
  return { market: 0, stand: 0, orders: 0, fair: 0 };
}
function zeroExpenses(): SeasonLedgerState["seasonExpenses"] {
  return { seeds: 0, animals: 0, buildings: 0, crew: 0 };
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** Brings any save up to the SimFarm ledger / County Fair / landmark-tier shape. Idempotent. */
export function ensureSimFarmState(state: FarmState): void {
  const l = (state.ledger ??= {
    sellPriceThreshold: DEFAULT_SELL_THRESHOLD,
    pantryCushion: DEFAULT_PANTRY_CUSHION,
    autoSellEnabled: false,
    seasonIncome: zeroIncome(),
    seasonExpenses: zeroExpenses(),
  });
  l.sellPriceThreshold = clamp(finiteOr(l.sellPriceThreshold, DEFAULT_SELL_THRESHOLD), SELL_THRESHOLD_MIN, SELL_THRESHOLD_MAX);
  l.pantryCushion = Math.floor(clamp(finiteOr(l.pantryCushion, DEFAULT_PANTRY_CUSHION), 0, PANTRY_CUSHION_MAX));
  l.autoSellEnabled = !!l.autoSellEnabled;
  if (!l.seasonIncome || typeof l.seasonIncome !== "object") l.seasonIncome = zeroIncome();
  if (!l.seasonExpenses || typeof l.seasonExpenses !== "object") l.seasonExpenses = zeroExpenses();
  for (const k of Object.keys(zeroIncome()) as IncomeKind[]) l.seasonIncome[k] = finiteOr(l.seasonIncome[k], 0);
  for (const k of Object.keys(zeroExpenses()) as ExpenseKind[]) l.seasonExpenses[k] = finiteOr(l.seasonExpenses[k], 0);

  const fair = (state.countyFair ??= { entries: [], ribbons: [], fairWeekActive: false, ribbonBonuses: {} });
  if (!Array.isArray(fair.entries)) fair.entries = [];
  if (!Array.isArray(fair.ribbons)) fair.ribbons = [];
  if (!fair.ribbonBonuses || typeof fair.ribbonBonuses !== "object") fair.ribbonBonuses = {};
  fair.fairWeekActive = isFairDay(state);

  if (state.stats) {
    if (state.farmhouseTier === undefined) state.farmhouseTier = computeFarmhouseTier(state);
    if (state.townTier === undefined) state.townTier = computeTownTier(state);
  }
}

export function recordIncome(state: FarmState, kind: IncomeKind, amount: number): void {
  if (!(amount > 0) || !state.ledger) return;
  state.ledger.seasonIncome[kind] = (state.ledger.seasonIncome[kind] ?? 0) + Math.round(amount);
}

export function recordExpense(state: FarmState, kind: ExpenseKind, amount: number): void {
  if (!(amount > 0) || !state.ledger) return;
  state.ledger.seasonExpenses[kind] = (state.ledger.seasonExpenses[kind] ?? 0) + Math.round(amount);
}

/** A new season opens a fresh page in the ledger (standing rules are kept). */
export function resetSeasonLedger(state: FarmState): void {
  ensureSimFarmState(state);
  state.ledger!.seasonIncome = zeroIncome();
  state.ledger!.seasonExpenses = zeroExpenses();
}

export function setLedgerRules(
  state: FarmState,
  rules: { sellPriceThreshold?: number; pantryCushion?: number; autoSellEnabled?: boolean }
): ActionResult {
  ensureSimFarmState(state);
  const l = state.ledger!;
  if (rules.sellPriceThreshold !== undefined) {
    if (!Number.isFinite(rules.sellPriceThreshold)) return fail("Choose a sell price multiplier.");
    l.sellPriceThreshold = Math.round(clamp(rules.sellPriceThreshold, SELL_THRESHOLD_MIN, SELL_THRESHOLD_MAX) * 100) / 100;
  }
  if (rules.pantryCushion !== undefined) {
    if (!Number.isFinite(rules.pantryCushion)) return fail("Choose how many units to keep.");
    l.pantryCushion = Math.floor(clamp(rules.pantryCushion, 0, PANTRY_CUSHION_MAX));
  }
  if (rules.autoSellEnabled !== undefined) l.autoSellEnabled = !!rules.autoSellEnabled;
  const mode = l.autoSellEnabled ? "Auto-ship on" : "Auto-ship off";
  return {
    ok: true,
    sound: "coin",
    message: `Ledger rules saved: ship surplus at ≥${l.sellPriceThreshold.toFixed(2)}×, keep ${l.pantryCushion} of each item (${mode}).`,
  };
}

/** Permanent Blue-Ribbon market bonus for an item (0..0.24). */
export function ribbonBonus(state: FarmState, id: HarvestItemId): number {
  return clamp(Number(state.countyFair?.ribbonBonuses?.[id]) || 0, 0, RIBBON_BONUS_CAP);
}

/** The full price multiplier an item fetches right now (calendar × ribbons × village demand × festival). */
export function effectivePriceMultiplier(state: FarmState, id: HarvestItemId, festival = 1): number {
  const market = state.market?.multipliers?.[id] ?? 1;
  return market * (1 + ribbonBonus(state, id)) * demandMultiplier(state, id) * festival * villagePriceMultiplier(state, id);
}

/**
 * Standing sell rules: every ~20 s, ship each item's surplus above the pantry
 * cushion whenever its price multiplier clears the threshold. Returns coins earned.
 */
export function tickLedgerAutoSell(state: FarmState, prevMs: number, nowMs: number, festival = 1): number {
  const l = state.ledger;
  if (!l?.autoSellEnabled) return 0;
  if (Math.floor(prevMs / AUTO_SELL_PERIOD_MS) === Math.floor(nowMs / AUTO_SELL_PERIOD_MS)) return 0;
  let coins = 0;
  let units = 0;
  for (const id of HARVEST_ITEM_IDS) {
    const reserve = Math.max(l.pantryCushion, state.living?.crew?.reserve?.[id] ?? 0);
    const surplus = Math.floor(state.inventory.harvest[id] ?? 0) - reserve;
    if (surplus <= 0) continue;
    if (effectivePriceMultiplier(state, id, festival) < l.sellPriceThreshold) continue;
    const sale = sellFromWarehouse(state, id, surplus, festival, nowMs);
    if (!sale) continue;
    coins += sale.total;
    units += sale.qty;
  }
  if (coins > 0) {
    earnCoins(state, coins, nowMs);
    recordIncome(state, "market", coins);
    pushFarmEvent(state, `Ledger auto-shipped ${units} surplus goods for ${coins} coins.`, "info", nowMs, "autosell");
  }
  return coins;
}

/* ------------------------------------------------------------------ */
/* SimFarm Wave 3: Seasonal County Fair & Blue Ribbons                 */
/* ------------------------------------------------------------------ */

export const FAIR_DAY = 4;
export const MAX_FAIR_ENTRIES = 3;
export const MAX_FAIR_RIBBONS = 16;
export const FAIR_PRIZES: Record<FairRibbon["tier"], { coins: number; reputation: number; label: string }> = {
  blue: { coins: 120, reputation: 3, label: "Blue" },
  red: { coins: 70, reputation: 2, label: "Red" },
  white: { coins: 35, reputation: 1, label: "White" },
};
export const BLUE_RIBBON_SCORE = 75;
export const RED_RIBBON_SCORE = 55;

let fairCounter = 0;

/** The fair runs on the last day of every season. */
export function isFairDay(state: FarmState): boolean {
  return (state.clock?.dayInSeason ?? 1) === FAIR_DAY;
}

/** Unique key for the current season instance (season + the day it began). */
export function fairSeasonKey(state: FarmState): string {
  const c = state.clock;
  const start = (c?.dayCount ?? 1) - ((c?.dayInSeason ?? 1) - 1);
  return `${c?.season ?? "spring"}-${start}`;
}

function fairState(state: FarmState): CountyFairState {
  ensureSimFarmState(state);
  return state.countyFair!;
}

/** The product a show animal's Blue-Ribbon bonus applies to (undefined for the product-less Clydesdale). */
function animalProductItem(a: AnimalInstance): HarvestItemId | undefined {
  return ANIMAL_CATALOG[a.species].productId;
}

export function pinFairEntry(
  state: FarmState,
  kind: FairEntry["kind"],
  itemId: HarvestItemId | undefined,
  animalId: string | undefined,
  nowMs: number
): ActionResult {
  const fair = fairState(state);
  if (fair.entries.length >= MAX_FAIR_ENTRIES) return fail(`The fair takes up to ${MAX_FAIR_ENTRIES} entries — unpin one first.`);
  let entry: FairEntry;
  if (kind === "harvest") {
    if (!itemId || !HARVEST_ITEMS[itemId]) return fail("Choose a Warehouse harvest to enter.");
    if ((state.inventory.harvest[itemId] ?? 0) <= 0) return fail(`Stock some ${itemName(itemId)} in the Warehouse first.`);
    if (fair.entries.some((e) => e.kind === "harvest" && e.itemId === itemId)) return fail(`${itemName(itemId)} is already entered.`);
    entry = { id: "", kind, itemId, label: itemName(itemId) };
  } else if (kind === "animal") {
    const a = state.animals.find((x) => x.id === animalId);
    if (!a) return fail("Choose an animal from your herd to enter.");
    if (fair.entries.some((e) => e.kind === "animal" && e.animalId === a.id)) return fail(`${a.name} is already entered.`);
    entry = { id: "", kind, animalId: a.id, label: `${a.name} the ${ANIMAL_CATALOG[a.species].name}` };
  } else {
    return fail("Unknown fair category.");
  }
  fairCounter = (fairCounter + 1) % 1_000_000;
  entry.id = `fair-${Math.floor(nowMs).toString(36)}-${fairCounter.toString(36)}`;
  fair.entries.push(entry);
  return { ok: true, sound: "coin", message: `Pinned ${entry.label} for the County Fair (${fair.entries.length}/${MAX_FAIR_ENTRIES}).` };
}

export function unpinFairEntry(state: FarmState, entryId: string): ActionResult {
  const fair = fairState(state);
  const e = fair.entries.find((x) => x.id === entryId);
  if (!e) return fail("That fair entry isn't pinned.");
  fair.entries = fair.entries.filter((x) => x.id !== entryId);
  return { ok: true, sound: "fence", message: `Unpinned ${e.label} from the County Fair.` };
}

/** Judges' score for a Warehouse harvest (quality, Giant pedigree, seasonal environment). */
export function scoreHarvestEntry(state: FarmState, id: HarvestItemId, jitter: number): number {
  const qty = Math.floor(state.inventory.harvest[id] ?? 0);
  if (qty <= 0) return 0;
  const q = sanitizeQuality(state, id);
  let score = 30 + Math.min(qty, 10) * 1.5;
  if (q.heirloom > 0) score += 40;
  else if (q.fine > 0) score += 22;
  const crop = CROP_CATALOG[id as CropId];
  if (crop) {
    if (crop.bestSeasons?.includes(currentSeason(state))) score += 8;
    if (crop.canGrowGiant && (state.stats.giantCropsHarvested ?? 0) > 0) score += 10;
  }
  return score + jitter * 10;
}

/** Judges' score for an animal (happiness, lineage traits & generation). */
/** Livestock Show bonus for a grown Clydesdale. */
export const HORSE_SHOW_BONUS = 10;

export function scoreAnimalEntry(a: AnimalInstance, jitter: number): number {
  if (a.isBaby) return 20 + jitter * 10;
  const traits = (a.traits ?? []).filter((t) => ANIMAL_TRAIT_CATALOG[t]).length;
  // The regal Clydesdale is a natural show-stopper at the County Fair.
  const showy = a.species === "horse" ? HORSE_SHOW_BONUS : 0;
  return a.happiness * 0.6 + traits * 8 + Math.min(4, (a.generation ?? 1) - 1) * 3 + showy + jitter * 10;
}

export function ribbonTierFor(score: number): FairRibbon["tier"] {
  return score >= BLUE_RIBBON_SCORE ? "blue" : score >= RED_RIBBON_SCORE ? "red" : "white";
}

/** Best stocked Warehouse harvest and happiest grown animal, for an un-pinned fair. */
function autoFairEntries(state: FarmState): FairEntry[] {
  const out: FairEntry[] = [];
  let bestItem: HarvestItemId | null = null;
  let bestScore = 0;
  for (const id of HARVEST_ITEM_IDS) {
    const sc = scoreHarvestEntry(state, id, 0);
    if (sc > bestScore) {
      bestScore = sc;
      bestItem = id;
    }
  }
  if (bestItem) out.push({ id: "auto-harvest", kind: "harvest", itemId: bestItem, label: itemName(bestItem) });
  const grown = state.animals.filter((a) => !a.isBaby);
  if (grown.length > 0) {
    const best = grown.reduce((b, a) => (scoreAnimalEntry(a, 0) > scoreAnimalEntry(b, 0) ? a : b));
    out.push({ id: "auto-animal", kind: "animal", animalId: best.id, label: `${best.name} the ${ANIMAL_CATALOG[best.species].name}` });
  }
  return out;
}

export interface FairOutcome {
  ribbons: FairRibbon[];
  coins: number;
  reputation: number;
}

/**
 * Hold the County Fair for the season `key`: judge pinned entries (or the best
 * Warehouse harvest + happiest animal), award ribbons, prizes and permanent
 * Blue-Ribbon market bonuses. Returns null when there is nothing to judge.
 */
export function holdCountyFair(state: FarmState, nowMs: number, key = fairSeasonKey(state), season: Season = currentSeason(state)): FairOutcome | null {
  const fair = fairState(state);
  const valid = fair.entries.filter((e) =>
    e.kind === "harvest" ? !!e.itemId && (state.inventory.harvest[e.itemId] ?? 0) > 0 : state.animals.some((a) => a.id === e.animalId)
  );
  const entries = valid.length > 0 ? valid : autoFairEntries(state);
  fair.lastFairSeasonKey = key;
  fair.entries = [];
  if (entries.length === 0) return null;
  const outcome: FairOutcome = { ribbons: [], coins: 0, reputation: 0 };
  const bonuses = (fair.ribbonBonuses ??= {});
  entries.forEach((e, i) => {
    const jitter = hash01(state.seed, Math.floor(nowMs / 1000), i, e.label.length, 0xfa1e);
    let score: number;
    let bonusItemId: HarvestItemId | undefined;
    let category: string;
    if (e.kind === "harvest" && e.itemId) {
      score = scoreHarvestEntry(state, e.itemId, jitter);
      bonusItemId = e.itemId;
      category = CROP_CATALOG[e.itemId as CropId] ? "Prize Produce" : "Farm Goods";
    } else {
      const a = state.animals.find((x) => x.id === e.animalId)!;
      score = scoreAnimalEntry(a, jitter);
      bonusItemId = animalProductItem(a);
      category = "Livestock Show";
    }
    const tier = ribbonTierFor(score);
    const prize = FAIR_PRIZES[tier];
    fairCounter = (fairCounter + 1) % 1_000_000;
    const ribbon: FairRibbon = {
      id: `ribbon-${Math.floor(nowMs).toString(36)}-${fairCounter.toString(36)}`,
      season,
      dayCount: state.clock.dayCount,
      tier,
      category,
      entryLabel: e.label,
      awardedAt: nowMs,
    };
    if (tier === "blue" && bonusItemId) {
      ribbon.bonusItemId = bonusItemId;
      bonuses[bonusItemId] = Math.min(RIBBON_BONUS_CAP, Math.round(((Number(bonuses[bonusItemId]) || 0) + RIBBON_BONUS_STEP) * 100) / 100);
    }
    outcome.ribbons.push(ribbon);
    outcome.coins += prize.coins;
    outcome.reputation += prize.reputation;
  });
  fair.ribbons.push(...outcome.ribbons);
  if (fair.ribbons.length > MAX_FAIR_RIBBONS) fair.ribbons.splice(0, fair.ribbons.length - MAX_FAIR_RIBBONS);
  earnCoins(state, outcome.coins, nowMs);
  recordIncome(state, "fair", outcome.coins);
  state.reputation = (state.reputation ?? 0) + outcome.reputation;
  if (outcome.ribbons.some((r) => r.tier === "blue")) unlockScrapbook(state, "blue_ribbon", nowMs);
  const summary = outcome.ribbons.map((r) => `${FAIR_PRIZES[r.tier].label} for ${r.entryLabel}`).join(", ");
  pushFarmEvent(state, `County Fair results: ${summary}! (+${outcome.coins} coins)`, "success", nowMs, "fair");
  return outcome;
}

export function holdFairNow(state: FarmState, nowMs: number): ActionResult {
  const fair = fairState(state);
  if (fair.lastFairSeasonKey === fairSeasonKey(state)) return fail("This season's County Fair has already been held.");
  const out = holdCountyFair(state, nowMs);
  if (!out) return fail("Bring a Warehouse harvest or an animal to enter the County Fair.");
  const summary = out.ribbons.map((r) => `${FAIR_PRIZES[r.tier].label} Ribbon — ${r.entryLabel}`).join("; ");
  return { ok: true, sound: "event", message: `County Fair judged! ${summary}. +${out.coins} coins & +${out.reputation}★`, coinsDelta: out.coins };
}

/* ------------------------------------------------------------------ */
/* SimFarm Wave 3: evolving Farmhouse & growing village horizon        */
/* ------------------------------------------------------------------ */

/** Keep landmark tiers in sync, celebrating each upgrade. Returns true when a tier rose. */
export function syncLandmarkTiers(state: FarmState, nowMs: number): boolean {
  if (!state.stats) return false;
  const house = computeFarmhouseTier(state);
  const town = computeTownTier(state);
  let rose = false;
  const prevHouse = state.farmhouseTier;
  const prevTown = state.townTier;
  if (typeof prevHouse === "number" && house > prevHouse) {
    const name = FARMHOUSE_TIERS.find((t) => t.tier === house)?.name ?? "a cozier home";
    pushFarmEvent(state, `Your farmhouse grew into a ${name}!`, "success", nowMs, "farmhouse");
    rose = true;
  }
  if (typeof prevTown === "number" && town > prevTown) {
    const name = TOWN_TIERS.find((t) => t.tier === town)?.name ?? "a busier village";
    pushFarmEvent(state, `The village on the horizon blossomed into a ${name}!`, "success", nowMs, "town");
    rose = true;
  }
  // Landmarks never shrink back down.
  state.farmhouseTier = typeof prevHouse === "number" ? (Math.max(prevHouse, house) as 1 | 2 | 3) : house;
  state.townTier = typeof prevTown === "number" ? (Math.max(prevTown, town) as 0 | 1 | 2 | 3) : town;
  return rose;
}

/* ------------------------------------------------------------------ */
/* Cozy ecology: Hearth Kitchen meals & Duck Creek / Golden Valley     */
/* bulk transit (plus the bookkeeping for wildlife & cultivars)        */
/* ------------------------------------------------------------------ */

/** First Barge / Train arrival after a new farm (or an old save) starts tracking transit. */
export const TRANSIT_FIRST_ARRIVAL_MS = 240_000;
/** Inaugural arrival right after a wharf or rail siding is restored. */
export const TRANSIT_INAUGURAL_MS = 15_000;
/** How long a moored barge / waiting train stays before departing. */
export const TRANSIT_STAY_MS = 210_000;
/** Quiet gap before the next transit arrival. */
export const TRANSIT_GAP_MS = 240_000;
export const TRANSIT_REPUTATION = 5;
/** Wharf & Rail Charter keepsake: +10% transit coin payouts. */
export const TRANSIT_CAPTAIN_BONUS = 1.1;

const HEARTH_MEAL_ID_SET: ReadonlySet<string> = new Set(Object.keys(HEARTH_MEALS));

function isHearthMealId(id: unknown): id is HearthMealId {
  return typeof id === "string" && HEARTH_MEAL_ID_SET.has(id);
}

/** Brings any save up to the ecology / wildlife / hearth / cultivar / transit shape. Idempotent. */
export function ensureEcologyState(state: FarmState, nowMs: number): void {
  if (!Array.isArray(state.wildlife)) state.wildlife = [];
  const hk = state.hearthKitchen;
  if (!hk || typeof hk !== "object") {
    state.hearthKitchen = { standingMeal: null, activeBuff: null, mealsCooked: 0 };
  } else {
    if (!isHearthMealId(hk.standingMeal)) hk.standingMeal = null;
    if (hk.activeBuff && (!isHearthMealId(hk.activeBuff.mealId) || typeof hk.activeBuff.expiresAt !== "number")) hk.activeBuff = null;
    if (hk.activeBuff === undefined) hk.activeBuff = null;
    if (typeof hk.mealsCooked !== "number" || !Number.isFinite(hk.mealsCooked)) hk.mealsCooked = 0;
  }
  if (!Array.isArray(state.discoveredCultivars)) state.discoveredCultivars = [];
  const tr = state.transit;
  if (!tr || typeof tr !== "object") {
    state.transit = {
      wharfRestored: false,
      railRestored: false,
      activeOrder: null,
      nextArrivalAt: nowMs + TRANSIT_FIRST_ARRIVAL_MS,
      completedCount: 0,
    };
  } else {
    tr.wharfRestored = !!tr.wharfRestored;
    tr.railRestored = !!tr.railRestored;
    if (tr.activeOrder === undefined) tr.activeOrder = null;
    if (typeof tr.nextArrivalAt !== "number" || !Number.isFinite(tr.nextArrivalAt)) tr.nextArrivalAt = nowMs + TRANSIT_FIRST_ARRIVAL_MS;
    if (typeof tr.completedCount !== "number" || !Number.isFinite(tr.completedCount)) tr.completedCount = 0;
  }
}

/* Hearth Kitchen ---------------------------------------------------- */

function hearth(state: FarmState): HearthKitchenState {
  if (!state.hearthKitchen) ensureEcologyState(state, state.lastSimulatedAt ?? 0);
  return state.hearthKitchen!;
}

/** The crew's warm Hearth meal buff, while it lasts. */
export function activeHearthMeal(state: FarmState, nowMs: number): HearthMealDefinition | null {
  const b = state.hearthKitchen?.activeBuff;
  if (!b || !(b.expiresAt > nowMs)) return null;
  return HEARTH_MEALS[b.mealId] ?? null;
}

/** Which ingredients (if any) the Warehouse is short of for a meal. */
export function missingMealIngredients(state: FarmState, mealId: HearthMealId): Array<{ itemId: HarvestItemId; qty: number }> {
  const def = HEARTH_MEALS[mealId];
  if (!def) return [];
  return def.ingredients.filter((it) => (state.inventory.harvest[it.itemId] ?? 0) < it.qty);
}

export function setStandingMeal(state: FarmState, mealId: HearthMealId | null): ActionResult {
  const hk = hearth(state);
  if (mealId === null) {
    hk.standingMeal = null;
    return { ok: true, message: "The Hearth Kitchen will rest — no standing crew meal.", sound: "coin" };
  }
  if (!isHearthMealId(mealId)) return fail("Unknown hearth meal.");
  hk.standingMeal = mealId;
  const def = HEARTH_MEALS[mealId];
  return { ok: true, message: `${def.name} is now the crew's standing dawn meal (${def.buffLabel}).`, sound: "plant" };
}

/** Cook a Hearth meal from Warehouse ingredients and treat the whole crew. */
export function cookHearthMeal(state: FarmState, mealId: HearthMealId, nowMs: number, auto = false): ActionResult {
  if (!isHearthMealId(mealId)) return fail("Unknown hearth meal.");
  const def = HEARTH_MEALS[mealId];
  const missing = missingMealIngredients(state, mealId);
  if (missing.length > 0) {
    const need = missing.map((it) => `${it.qty} ${itemName(it.itemId)}`).join(", ");
    return fail(`The Hearth Kitchen needs ${need} from the Warehouse for ${def.name}.`);
  }
  for (const it of def.ingredients) takeFromWarehouse(state, it.itemId, it.qty, "common");
  const hk = hearth(state);
  hk.activeBuff = { mealId, expiresAt: nowMs + def.buffDurationMs };
  hk.mealsCooked = (hk.mealsCooked ?? 0) + 1;
  hk.lastCookedDay = state.clock?.dayCount ?? hk.lastCookedDay;
  for (const f of state.farmers ?? []) {
    ensureFarmerProgress(f);
    f.mood = clamp((f.mood ?? DEFAULT_FARMER_MOOD) + def.moodGain, 0, 100);
    setChatter(f, def.chatter, nowMs);
  }
  refreshCrewBuffs(state, nowMs);
  const lead = auto ? "Dawn at the Hearth" : "Hearth Kitchen";
  pushFarmEvent(state, `${lead}: the crew shared ${def.name}! (${def.buffLabel})`, "success", nowMs, "hearth");
  return { ok: true, message: `Cooked ${def.name} for the crew — ${def.buffLabel}!`, sound: "harvest" };
}

/** Dawn each new day: cook the standing meal when the Warehouse has its ingredients. */
export function tickHearthKitchen(state: FarmState, nowMs: number): void {
  const hk = state.hearthKitchen;
  if (!hk || !hk.standingMeal || !state.clock) return;
  if (hk.lastCookedDay === state.clock.dayCount) return;
  if (state.clock.timeOfDay < 0.22) return;
  if (missingMealIngredients(state, hk.standingMeal).length > 0) {
    if (!hasRecentEvent(state, "hearth-short", 600_000, nowMs)) {
      pushFarmEvent(state, `The Hearth Kitchen is short of ingredients for ${HEARTH_MEALS[hk.standingMeal].name}.`, "info", nowMs, "hearth-short");
    }
    return;
  }
  cookHearthMeal(state, hk.standingMeal, nowMs, true);
}

/* Duck Creek Barge & Golden Valley Steam Train ---------------------- */

function transit(state: FarmState): FarmTransitState {
  if (!state.transit) ensureEcologyState(state, state.lastSimulatedAt ?? 0);
  return state.transit!;
}

const TRANSIT_MANIFESTS: Record<TransitKind, Array<{ title: string; items: HarvestItemId[] }>> = {
  barge: [
    { title: "Duck Creek Mill Barge", items: ["wheat", "flour", "pumpkin"] },
    { title: "Canal Preserves Barge", items: ["jam", "strawberry", "apple_tree"] },
    { title: "Riverside Fishmonger Barge", items: ["carp", "trout", "smoked_fish"] },
    { title: "Lockkeeper's Pantry Barge", items: ["carrot", "cabbage", "honey"] },
  ],
  train: [
    { title: "Golden Valley Dairy Express", items: ["milk", "cheese", "egg"] },
    { title: "Harvest Line Freight", items: ["wheat", "pumpkin", "sunflower"] },
    { title: "Valley Bakery Special", items: ["flour", "egg", "honey"] },
    { title: "Woolen Mills Steam Freight", items: ["wool", "duck_egg", "tomato"] },
  ],
};
const TRANSIT_RARE_SEEDS: CropId[] = ["peach_tree", "apple_tree", "pumpkin", "sunflower", "strawberry", "cherry_tree", "honeydew", "lavender"];

/** A themed bulk shipment moors at the wharf (barge) or pulls into the siding (train). */
export function spawnTransitOrder(state: FarmState, kind: TransitKind, nowMs: number): TransitOrderState {
  const tr = transit(state);
  const key = Math.floor(nowMs / 1000) + tr.completedCount * 17;
  const roll = (salt: number) => hash01(state.seed, key, salt, kind === "barge" ? 0xba29e : 0x7a1a);
  const manifests = TRANSIT_MANIFESTS[kind];
  const m = manifests[Math.floor(roll(1) * manifests.length)] ?? manifests[0];
  const count = roll(2) < 0.5 ? 2 : 3;
  const items: TransitOrderState["items"] = [];
  for (let i = 0; i < count && i < m.items.length; i++) {
    const itemId = m.items[(i + Math.floor(roll(3) * m.items.length)) % m.items.length];
    if (items.some((it) => it.itemId === itemId)) continue;
    items.push({ itemId, qty: 3 + Math.floor(roll(10 + i) * 4) });
  }
  const dock = TRANSIT_RESTORE_COST[kind];
  const order: TransitOrderState = {
    kind,
    title: m.title,
    arrivedAt: nowMs,
    departsAt: nowMs + TRANSIT_STAY_MS,
    items,
    rewardCoins: 240 + Math.floor(roll(4) * 181),
    rewardReputation: TRANSIT_REPUTATION,
    rewardSeed: TRANSIT_RARE_SEEDS[Math.floor(roll(5) * TRANSIT_RARE_SEEDS.length)],
    rewardSeedQty: 2,
    fulfilled: false,
    x: dock.dockX,
    z: dock.dockZ,
  };
  tr.activeOrder = order;
  const need = items.map((it) => `${it.qty} ${itemName(it.itemId)}`).join(", ");
  const where = kind === "barge" ? "moored at Duck Creek Wharf" : "steamed into the Golden Valley siding";
  pushFarmEvent(state, `The ${m.title} ${where} — it wants ${need} (+${order.rewardCoins} coins)!`, "success", nowMs, "transit");
  return order;
}

export function restoreTransit(state: FarmState, kind: TransitKind, nowMs: number): ActionResult {
  const def = TRANSIT_RESTORE_COST[kind];
  if (!def) return fail("Unknown transit line.");
  const tr = transit(state);
  const already = kind === "barge" ? tr.wharfRestored : tr.railRestored;
  if (already) return fail(`The ${def.name} is already restored.`);
  if (!state.unlockedParcels.includes(def.parcel)) return fail(`Unlock ${def.parcel === "duck_creek" ? "Duck Creek" : "Golden Valley"} first to restore the ${def.name}.`);
  if (state.coins < def.cost) return fail(`Restoring the ${def.name} costs ${def.cost} coins.`);
  state.coins -= def.cost;
  if (kind === "barge") tr.wharfRestored = true;
  else tr.railRestored = true;
  if (!tr.activeOrder) tr.nextArrivalAt = nowMs + TRANSIT_INAUGURAL_MS;
  const arrival = kind === "barge" ? "the first Duck Creek Barge" : "the first Golden Valley Steam Train";
  pushFarmEvent(state, `The ${def.name} is restored — ${arrival} is on its way!`, "success", nowMs, "transit-restore");
  return { ok: true, message: `Restored the ${def.name} for ${def.cost} coins!`, sound: "expand", coinsDelta: -def.cost };
}

export function fulfillTransitOrder(state: FarmState, nowMs: number): ActionResult {
  const tr = transit(state);
  const order = tr.activeOrder;
  if (!order || order.fulfilled) return fail("No barge or train is waiting for a shipment.");
  if (order.departsAt <= nowMs) return fail(`The ${order.title} has already departed.`);
  const missing = order.items.filter((it) => (state.inventory.harvest[it.itemId] ?? 0) < it.qty);
  if (missing.length > 0) {
    const need = missing.map((it) => `${it.qty} ${itemName(it.itemId)}`).join(", ");
    return fail(`The Warehouse needs ${need} for the ${order.title}.`);
  }
  for (const it of order.items) takeFromWarehouse(state, it.itemId, it.qty, "common");
  const coins = Math.round(order.rewardCoins * (hasScrapbook(state, "transit_captain") ? TRANSIT_CAPTAIN_BONUS : 1));
  earnCoins(state, coins, nowMs);
  recordIncome(state, "orders", coins);
  state.reputation = (state.reputation ?? 0) + order.rewardReputation;
  if (order.rewardSeed) {
    state.inventory.seeds[order.rewardSeed] = (state.inventory.seeds[order.rewardSeed] ?? 0) + (order.rewardSeedQty ?? 1);
  }
  order.fulfilled = true;
  tr.completedCount += 1;
  tr.activeOrder = null;
  tr.nextArrivalAt = nowMs + TRANSIT_GAP_MS;
  unlockScrapbook(state, "transit_captain", nowMs);
  const seedNote = order.rewardSeed ? ` & ${order.rewardSeedQty ?? 1} rare ${CROP_CATALOG[order.rewardSeed]?.name ?? order.rewardSeed} seeds` : "";
  pushFarmEvent(state, `The ${order.title} departed fully loaded! (+${coins} coins)`, "success", nowMs, "transit");
  return {
    ok: true,
    message: `Loaded the ${order.title}: +${coins} coins, +${order.rewardReputation} reputation${seedNote}!`,
    sound: "coin",
    coinsDelta: coins,
  };
}

/** Arrivals & departures once the wharf or the rail siding is restored. */
export function tickTransit(state: FarmState, nowMs: number): void {
  const tr = state.transit;
  if (!tr) return;
  const order = tr.activeOrder;
  if (order && !order.fulfilled && nowMs >= order.departsAt) {
    tr.activeOrder = null;
    tr.nextArrivalAt = nowMs + TRANSIT_GAP_MS;
    pushFarmEvent(state, `The ${order.title} departed — another will call soon.`, "info", nowMs, "transit");
    return;
  }
  if (tr.activeOrder || !(tr.wharfRestored || tr.railRestored) || nowMs < tr.nextArrivalAt) return;
  let kind: TransitKind = tr.wharfRestored ? "barge" : "train";
  if (tr.wharfRestored && tr.railRestored) kind = hash01(state.seed, Math.floor(nowMs / 1000), 0x7e4) < 0.5 ? "barge" : "train";
  spawnTransitOrder(state, kind, nowMs);
}
