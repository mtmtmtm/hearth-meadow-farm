import {
  ANIMAL_CATALOG,
  ANIMAL_TRAIT_IDS,
  CROP_CATALOG,
  HARVEST_ITEMS,
  MACHINERY_CATALOG,
} from "./catalog";
import { getDefaultCoopStore, type CoopStorageAdapter } from "./coopStore";
import { receiptFor } from "./coopSettlement";
import { RENTABLE_MACHINES } from "./coopTypes";
import type {
  CoopActor,
  CoopFarmReceipt,
  CoopOverviewPayload,
  CoopTradeAsset,
  PublicCoopProject,
  PublicCoopTrade,
  PublicExhibitionEntry,
  PublicHarvestHelpVoucher,
  PublicMachineRental,
  PublicMarketListing,
  PublicPostcardGift,
  PublicSupplyAgreement,
  PublicWeeklyExhibition,
} from "./coopTypes";
import type {
  AnimalSpecies,
  AnimalTraitId,
  CropId,
  HarvestItemId,
  MachineryId,
} from "./types";

/* ------------------------------------------------------------------ */
/* Service Result Type                                                 */
/* ------------------------------------------------------------------ */

export interface CoopServiceResult<T = unknown> {
  ok: boolean;
  status: number;
  error?: string;
  message?: string;
  data?: T;
  receipt?: CoopFarmReceipt;
  replayed?: boolean;
}

/* ------------------------------------------------------------------ */
/* Internal Stored Shard Schemas (never returned raw to clients)       */
/* ------------------------------------------------------------------ */

interface StoredOpRecord {
  actorUserId: string;
  result: CoopServiceResult;
  at: number;
}

interface StoredMarketListing {
  id: string;
  sellerUserId: string;
  sellerFarmId: string;
  sellerName: string;
  itemId: HarvestItemId;
  qty: number;
  totalPrice: number;
  note: string;
  status: "open" | "sold" | "cancelled";
  createdAt: number;
  soldAt?: number;
  buyerUserId?: string;
  buyerFarmId?: string;
  buyerName?: string;
  payoutClaimed: boolean;
  purchaseClaimed: boolean;
}

interface MarketShard {
  listings: StoredMarketListing[];
  ops: Record<string, StoredOpRecord>;
}

interface StoredPostcardGift {
  id: string;
  fromUserId: string;
  fromFarmId: string;
  fromName: string;
  toFarmId: string;
  toName: string;
  message: string;
  giftHarvest?: { itemId: HarvestItemId; qty: number };
  giftSeed?: { cropId: CropId; qty: number };
  createdAt: number;
  claimedByUserId?: string;
  claimedAt?: number;
}

interface StoredHarvestHelpVoucher {
  id: string;
  helperUserId: string;
  helperFarmId: string;
  helperName: string;
  targetFarmId: string;
  bedsHelped: number;
  bonusCoins: number;
  note: string;
  createdAt: number;
  claimedByUserId?: string;
  claimedAt?: number;
}

interface MailShard {
  gifts: StoredPostcardGift[];
  harvestHelps: StoredHarvestHelpVoucher[];
  /** key: `${helperUserId}:${targetFarmId}` -> last help timestamp */
  helpCooldowns: Record<string, number>;
  ops: Record<string, StoredOpRecord>;
}

interface StoredCoopTrade {
  id: string;
  proposerUserId: string;
  proposerFarmId: string;
  proposerName: string;
  targetFarmId?: string;
  offer: CoopTradeAsset;
  want: CoopTradeAsset;
  status: "open" | "accepted" | "cancelled";
  acceptedByUserId?: string;
  acceptedByFarmId?: string;
  acceptedByName?: string;
  createdAt: number;
  proposerClaimed: boolean;
  accepterClaimed: boolean;
}

interface StoredMachineRental {
  id: string;
  createdAt: number;
  ownerUserId: string;
  ownerFarmId: string;
  ownerName: string;
  machineryId: MachineryId;
  feeCoins: number;
  durationHours: number;
  status: "open" | "rented" | "cancelled";
  renterUserId?: string;
  renterFarmId?: string;
  renterName?: string;
  rentedAt?: number;
  expiresAt?: number;
  payoutClaimed: boolean;
}

interface StoredSupplyAgreement {
  id: string;
  supplierUserId: string;
  supplierFarmId: string;
  supplierName: string;
  buyerUserId?: string;
  buyerFarmId: string;
  buyerName: string;
  itemId: HarvestItemId;
  qtyPerCycle: number;
  pricePerCycle: number;
  cyclesTotal: number;
  cyclesDelivered: number;
  pendingBuyerClaims: number;
  pendingSupplierCoins: number;
  status: "proposed" | "active" | "completed" | "cancelled";
  createdAt: number;
}

interface TradesShard {
  trades: StoredCoopTrade[];
  rentals: StoredMachineRental[];
  agreements: StoredSupplyAgreement[];
  ops: Record<string, StoredOpRecord>;
}

interface StoredCoopProject {
  id: string;
  title: string;
  description: string;
  targetCoins: number;
  currentCoins: number;
  targetMaterials: number;
  currentMaterials: number;
  acceptedItems: HarvestItemId[];
  contributions: Record<string, number>; // key: farmId -> total contribution score
  claimedByFarmIds: string[];
  rewardCoins: number;
  rewardReputation: number;
}

interface StoredExhibitionEntry {
  id: string;
  userId: string;
  farmId: string;
  farmerName: string;
  entryKind: "harvest" | "animal";
  itemId?: HarvestItemId;
  animalSpecies?: AnimalSpecies;
  entryLabel: string;
  score: number;
  submittedAt: number;
}

interface StoredExhibitionWeek {
  weekKey: string;
  themeTitle: string;
  themeDescription: string;
  featuredItems: HarvestItemId[];
  featuredSpecies: AnimalSpecies[];
  entries: StoredExhibitionEntry[];
  claimedByFarmIds: string[];
}

interface ProjectsShard {
  projects: StoredCoopProject[];
  exhibitions: Record<string, StoredExhibitionWeek>;
  ops: Record<string, StoredOpRecord>;
}

/* ------------------------------------------------------------------ */
/* Validation & Sanitization Helpers                                   */
/* ------------------------------------------------------------------ */

const MAX_OPS_PER_SHARD = 400;
const HELP_COOLDOWN_MS = 4 * 3600_000;
const VALID_TRAITS = new Set<string>(ANIMAL_TRAIT_IDS);

function ok<T>(data: T, message: string, receipt?: CoopFarmReceipt): CoopServiceResult<T> {
  return { ok: true, status: 200, message, data, receipt };
}

function err(status: number, error: string): CoopServiceResult<never> {
  return { ok: false, status, error };
}

function cleanText(raw: unknown, maxLen: number, fallback = ""): string {
  if (typeof raw !== "string") return fallback;
  return raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen) || fallback;
}

function cleanFarmId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{3,48}$/.test(trimmed)) return null;
  return trimmed;
}

function cleanOpId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_.:-]{4,80}$/.test(trimmed)) return null;
  return trimmed;
}

function posInt(raw: unknown, min: number, max: number): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (n < min || n > max) return null;
  return n;
}

function isHarvestItemId(raw: unknown): raw is HarvestItemId {
  return typeof raw === "string" && Object.prototype.hasOwnProperty.call(HARVEST_ITEMS, raw);
}

function isCropId(raw: unknown): raw is CropId {
  return typeof raw === "string" && Object.prototype.hasOwnProperty.call(CROP_CATALOG, raw);
}

function isAnimalSpecies(raw: unknown): raw is AnimalSpecies {
  return typeof raw === "string" && Object.prototype.hasOwnProperty.call(ANIMAL_CATALOG, raw);
}

function isMachineryId(raw: unknown): raw is MachineryId {
  return typeof raw === "string" && Object.prototype.hasOwnProperty.call(MACHINERY_CATALOG, raw);
}

function validateTradeAsset(raw: unknown): CoopTradeAsset | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.kind === "seed") {
    if (!isCropId(obj.cropId)) return null;
    const qty = posInt(obj.qty, 1, 50);
    if (!qty) return null;
    return { kind: "seed", cropId: obj.cropId, qty };
  }
  if (obj.kind === "breeding_animal") {
    if (!isAnimalSpecies(obj.species)) return null;
    const animalName = cleanText(obj.animalName, 24, ANIMAL_CATALOG[obj.species].name);
    const generation = posInt(obj.generation ?? 2, 1, 20) ?? 2;
    const rawTraits = Array.isArray(obj.traits) ? obj.traits : [];
    const traits = rawTraits
      .filter((t): t is AnimalTraitId => typeof t === "string" && VALID_TRAITS.has(t))
      .slice(0, 3);
    return { kind: "breeding_animal", species: obj.species, animalName, traits, generation };
  }
  return null;
}

// The supplying farm determines the lineage, including on the accepting side.
function prepareOffspring(asset: CoopTradeAsset, actor: CoopActor): boolean {
  if (asset.kind !== "breeding_animal" || !actor.herd) return true;
  const parent = actor.herd.find(a => a.species === asset.species && !a.isBaby && !a.escaped);
  if (!parent) return false;
  asset.traits = (parent.traits ?? []).filter(t => VALID_TRAITS.has(t)).slice(0, 3);
  asset.generation = Math.max(1, Math.floor(parent.generation ?? 1)) + 1;
  asset.animalName = cleanText(parent.name, 16, ANIMAL_CATALOG[asset.species].name) + " Jr.";
  return true;
}

function checkReplay(
  ops: Record<string, StoredOpRecord>,
  actor: CoopActor,
  opId: string | null
): CoopServiceResult | null {
  if (!opId) return null;
  const key = `${actor.userId}:${opId}`;
  const prev = ops[key];
  if (!prev) return null;
  if (prev.actorUserId !== actor.userId) return err(403, "Operation key belongs to another account.");
  return { ...prev.result, replayed: true };
}

function recordOp(
  ops: Record<string, StoredOpRecord>,
  actor: CoopActor,
  opId: string | null,
  result: CoopServiceResult
): void {
  if (!opId || !result.ok) return;
  const key = `${actor.userId}:${opId}`;
  ops[key] = { actorUserId: actor.userId, result, at: Date.now() };
  const keys = Object.keys(ops);
  if (keys.length > MAX_OPS_PER_SHARD) {
    keys.sort((a, b) => ops[a].at - ops[b].at);
    for (const old of keys.slice(0, keys.length - MAX_OPS_PER_SHARD)) {
      delete ops[old];
    }
  }
}

function makeId(prefix: string, nowMs: number): string {
  return `${prefix}-${Math.floor(nowMs).toString(36)}-${crypto.randomUUID()}`;
}

/* ------------------------------------------------------------------ */
/* Default Shard Constructors & Weekly Exhibition Themes               */
/* ------------------------------------------------------------------ */

function defaultMarketShard(): MarketShard {
  return { listings: [], ops: {} };
}

function defaultMailShard(): MailShard {
  return { gifts: [], harvestHelps: [], helpCooldowns: {}, ops: {} };
}

function defaultTradesShard(): TradesShard {
  return { trades: [], rentals: [], agreements: [], ops: {} };
}

const DEFAULT_COOP_PROJECTS: Array<Omit<StoredCoopProject, "currentCoins" | "currentMaterials" | "contributions" | "claimedByFarmIds">> = [
  {
    id: "proj-covered-bridge",
    title: "Hearth Valley Covered Bridge",
    description: "Span the creek with cedar timbers so regional carts arrive faster and every farm earns a valley dividend.",
    targetCoins: 1800,
    targetMaterials: 45,
    acceptedItems: ["wheat", "flour", "carrot", "potato", "pumpkin", "wool"],
    rewardCoins: 320,
    rewardReputation: 8,
  },
  {
    id: "proj-market-pavilion",
    title: "Grand Farmers' Market Pavilion",
    description: "Raise a slate-roofed market hall for weekend tastings, preserves, cheeses & cider pressings.",
    targetCoins: 2400,
    targetMaterials: 60,
    acceptedItems: ["apple_tree", "peach_tree", "jam", "cheese", "honey", "milk"],
    rewardCoins: 420,
    rewardReputation: 10,
  },
  {
    id: "proj-cold-pier",
    title: "Riverport Cold-Chain Pier",
    description: "Build an iced harbor wharf together for smoked pond fish, trout & coastal trade.",
    targetCoins: 2100,
    targetMaterials: 50,
    acceptedItems: ["carp", "trout", "koi", "smoked_fish", "duck_egg", "goose_egg"],
    rewardCoins: 380,
    rewardReputation: 9,
  },
];

const EXHIBITION_THEMES: Array<{
  title: string;
  description: string;
  featuredItems: HarvestItemId[];
  featuredSpecies: AnimalSpecies[];
}> = [
  {
    title: "Artisan Hearth & Harvest Week",
    description: "Show off prized pumpkins, orchard jam, artisan flour & pasture cheeses.",
    featuredItems: ["pumpkin", "jam", "flour", "cheese", "honey"],
    featuredSpecies: ["cow", "sheep"],
  },
  {
    title: "Creekside Pond & Blossom Week",
    description: "Celebrate shimmering koi, brook trout, smoked fillets, lavender & peaches.",
    featuredItems: ["koi", "trout", "smoked_fish", "lavender", "peach_tree"],
    featuredSpecies: ["duck", "goose"],
  },
  {
    title: "Golden Meadow Livestock & Truffle Week",
    description: "Highlight black truffles, goat milk, Clydesdales & heirloom vegetables.",
    featuredItems: ["truffle", "goat_milk", "cheese", "tomato", "honeydew"],
    featuredSpecies: ["horse", "pig", "goat"],
  },
  {
    title: "Orchard Cider & Apiary Showcase",
    description: "Present blush cherries, apples, blueberries, wildflower honey & warm eggs.",
    featuredItems: ["cherry_tree", "apple_tree", "blueberry", "honey", "egg"],
    featuredSpecies: ["chicken", "sheep"],
  },
];

export function isoWeekKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function ensureExhibitionWeek(shard: ProjectsShard, nowMs: number): StoredExhibitionWeek {
  const weekKey = isoWeekKey(nowMs);
  if (!shard.exhibitions[weekKey]) {
    const hash = weekKey.split("").reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17);
    const theme = EXHIBITION_THEMES[Math.abs(hash) % EXHIBITION_THEMES.length];
    shard.exhibitions[weekKey] = {
      weekKey,
      themeTitle: theme.title,
      themeDescription: theme.description,
      featuredItems: [...theme.featuredItems],
      featuredSpecies: [...theme.featuredSpecies],
      entries: [],
      claimedByFarmIds: [],
    };
  }
  return shard.exhibitions[weekKey];
}

function defaultProjectsShard(nowMs = Date.now()): ProjectsShard {
  const shard: ProjectsShard = {
    projects: DEFAULT_COOP_PROJECTS.map((p) => ({
      ...p,
      currentCoins: 0,
      currentMaterials: 0,
      contributions: {},
      claimedByFarmIds: [],
    })),
    exhibitions: {},
    ops: {},
  };
  ensureExhibitionWeek(shard, nowMs);
  return shard;
}

/* ------------------------------------------------------------------ */
/* Sanitized View Builders (STRICTLY NO PRIVATE USER IDS OR EMAILS)    */
/* ------------------------------------------------------------------ */

function toPublicListing(item: StoredMarketListing, actor: CoopActor | null): PublicMarketListing {
  const isMine = Boolean(actor && item.sellerUserId === actor.userId);
  const isBuyer = Boolean(actor && item.buyerUserId === actor.userId);
  return {
    id: item.id,
    sellerFarmId: item.sellerFarmId,
    sellerName: item.sellerName,
    itemId: item.itemId,
    qty: item.qty,
    totalPrice: item.totalPrice,
    unitPrice: Math.max(1, Math.round(item.totalPrice / Math.max(1, item.qty))),
    note: item.note,
    status: item.status,
    createdAt: item.createdAt,
    soldAt: item.soldAt,
    buyerFarmId: item.buyerFarmId,
    buyerName: item.buyerName,
    isMine,
    canClaimPayout: isMine && item.status === "sold" && !item.payoutClaimed,
    canClaimPurchase: isBuyer && item.status === "sold" && !item.purchaseClaimed,
  };
}

function toPublicGift(g: StoredPostcardGift, actor: CoopActor | null): PublicPostcardGift {
  const isRecipient = Boolean(actor && g.toFarmId === actor.farmId);
  return {
    id: g.id,
    fromFarmId: g.fromFarmId,
    fromName: g.fromName,
    toFarmId: g.toFarmId,
    toName: g.toName,
    message: g.message,
    giftHarvest: g.giftHarvest ? { ...g.giftHarvest } : undefined,
    giftSeed: g.giftSeed ? { ...g.giftSeed } : undefined,
    createdAt: g.createdAt,
    claimedAt: g.claimedAt,
    canClaim: isRecipient && !g.claimedAt,
  };
}

function toPublicHarvestHelp(h: StoredHarvestHelpVoucher, actor: CoopActor | null): PublicHarvestHelpVoucher {
  const isTarget = Boolean(actor && h.targetFarmId === actor.farmId);
  return {
    id: h.id,
    helperFarmId: h.helperFarmId,
    helperName: h.helperName,
    targetFarmId: h.targetFarmId,
    bedsHelped: h.bedsHelped,
    bonusCoins: h.bonusCoins,
    note: h.note,
    createdAt: h.createdAt,
    claimedAt: h.claimedAt,
    canClaim: isTarget && !h.claimedAt,
  };
}

function toPublicTrade(t: StoredCoopTrade, actor: CoopActor | null): PublicCoopTrade {
  const isMine = Boolean(actor && t.proposerUserId === actor.userId);
  const isAccepter = Boolean(actor && t.acceptedByUserId === actor.userId);
  const targetOk = !t.targetFarmId || (actor && t.targetFarmId === actor.farmId);
  return {
    id: t.id,
    proposerFarmId: t.proposerFarmId,
    proposerName: t.proposerName,
    targetFarmId: t.targetFarmId,
    offer: { ...t.offer },
    want: { ...t.want },
    status: t.status,
    acceptedByFarmId: t.acceptedByFarmId,
    acceptedByName: t.acceptedByName,
    createdAt: t.createdAt,
    isMine,
    canAccept: Boolean(actor && t.status === "open" && !isMine && targetOk),
    canClaim:
      t.status === "accepted" &&
      ((isMine && !t.proposerClaimed) || (isAccepter && !t.accepterClaimed)),
  };
}

function toPublicRental(r: StoredMachineRental, actor: CoopActor | null): PublicMachineRental {
  const isMine = Boolean(actor && r.ownerUserId === actor.userId);
  return {
    id: r.id,
    ownerFarmId: r.ownerFarmId,
    ownerName: r.ownerName,
    machineryId: r.machineryId,
    feeCoins: r.feeCoins,
    durationHours: r.durationHours,
    status: r.status,
    renterFarmId: r.renterFarmId,
    renterName: r.renterName,
    rentedAt: r.rentedAt,
    expiresAt: r.expiresAt,
    isMine,
    canRent: Boolean(actor && r.status === "open" && !isMine),
    canClaimPayout: isMine && r.status === "rented" && !r.payoutClaimed,
  };
}

function toPublicAgreement(a: StoredSupplyAgreement, actor: CoopActor | null): PublicSupplyAgreement {
  const role: PublicSupplyAgreement["role"] =
    actor && a.supplierUserId === actor.userId
      ? "supplier"
      : actor && (a.buyerUserId === actor.userId || a.buyerFarmId === actor.farmId)
        ? "buyer"
        : "viewer";
  return {
    id: a.id,
    supplierFarmId: a.supplierFarmId,
    supplierName: a.supplierName,
    buyerFarmId: a.buyerFarmId,
    buyerName: a.buyerName,
    itemId: a.itemId,
    qtyPerCycle: a.qtyPerCycle,
    pricePerCycle: a.pricePerCycle,
    cyclesTotal: a.cyclesTotal,
    cyclesDelivered: a.cyclesDelivered,
    pendingBuyerClaims: a.pendingBuyerClaims,
    pendingSupplierCoins: a.pendingSupplierCoins,
    status: a.status,
    createdAt: a.createdAt,
    role,
  };
}

function toPublicProject(p: StoredCoopProject, actor: CoopActor | null): PublicCoopProject {
  const completed = p.currentCoins >= p.targetCoins && p.currentMaterials >= p.targetMaterials;
  const myContribution = actor ? (p.contributions[actor.farmId] ?? 0) : 0;
  const rewardClaimed = Boolean(actor && p.claimedByFarmIds.includes(actor.farmId));
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    targetCoins: p.targetCoins,
    currentCoins: p.currentCoins,
    targetMaterials: p.targetMaterials,
    currentMaterials: p.currentMaterials,
    acceptedItems: [...p.acceptedItems],
    contributorCount: Object.keys(p.contributions).length,
    myContribution,
    completed,
    rewardCoins: p.rewardCoins,
    rewardReputation: p.rewardReputation,
    canClaimReward: Boolean(actor && completed && myContribution > 0 && !rewardClaimed),
    rewardClaimed,
  };
}

function toPublicExhibition(week: StoredExhibitionWeek, actor: CoopActor | null): PublicWeeklyExhibition {
  const sorted = [...week.entries].sort((a, b) => b.score - a.score || a.submittedAt - b.submittedAt);
  const publicEntries: PublicExhibitionEntry[] = sorted.slice(0, 25).map((e) => ({
    id: e.id,
    farmId: e.farmId,
    farmerName: e.farmerName,
    entryKind: e.entryKind,
    itemId: e.itemId,
    animalSpecies: e.animalSpecies,
    entryLabel: e.entryLabel,
    score: e.score,
    submittedAt: e.submittedAt,
    isMine: Boolean(actor && e.userId === actor.userId),
  }));
  const myIndex = actor ? sorted.findIndex((e) => e.userId === actor.userId) : -1;
  const myEntry = myIndex >= 0 ? publicEntries[myIndex] ?? null : null;
  const myRank = myIndex >= 0 ? myIndex + 1 : null;
  const rewardClaimed = Boolean(actor && week.claimedByFarmIds.includes(actor.farmId));
  const estimatedRewardCoins =
    myRank === 1 ? 260 : myRank === 2 ? 190 : myRank === 3 ? 140 : myRank ? 95 : 0;

  return {
    weekKey: week.weekKey,
    themeTitle: week.themeTitle,
    themeDescription: week.themeDescription,
    featuredItems: [...week.featuredItems],
    featuredSpecies: [...week.featuredSpecies],
    entries: publicEntries,
    myEntry,
    myRank,
    canClaimReward: Boolean(actor && myEntry && !rewardClaimed),
    rewardClaimed,
    estimatedRewardCoins,
  };
}

/* ------------------------------------------------------------------ */
/* Overview Reader                                                     */
/* ------------------------------------------------------------------ */

export async function getCoopOverview(
  actor: CoopActor | null,
  store: CoopStorageAdapter = getDefaultCoopStore(),
  nowMs = Date.now()
): Promise<CoopOverviewPayload> {
  const [mEnv, mailEnv, tEnv, pEnv] = await Promise.all([
    store.read<MarketShard>("market"),
    store.read<MailShard>("mail"),
    store.read<TradesShard>("trades"),
    store.read<ProjectsShard>("projects"),
  ]);

  const market = mEnv?.data ?? defaultMarketShard();
  const mail = mailEnv?.data ?? defaultMailShard();
  const trades = tEnv?.data ?? defaultTradesShard();
  const projects = pEnv?.data ?? defaultProjectsShard(nowMs);
  const week = ensureExhibitionWeek(projects, nowMs);

  const marketListings = market.listings
    .filter((l) => l.status === "open" || (actor && (l.sellerUserId === actor.userId || l.buyerUserId === actor.userId)))
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter((l, i) => i < 60 || (l.sellerUserId === actor?.userId && (l.status === "open" || (l.status === "sold" && !l.payoutClaimed))))
    .map((l) => toPublicListing(l, actor));

  const inboxGifts = actor
    ? mail.gifts
        .filter((g) => g.toFarmId === actor.farmId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .filter((g, i) => i < 30 || !g.claimedAt)
        .map((g) => toPublicGift(g, actor))
    : [];

  const sentGifts = actor
    ? mail.gifts
        .filter((g) => g.fromUserId === actor.userId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 20)
        .map((g) => toPublicGift(g, actor))
    : [];

  const harvestHelpVouchers = actor
    ? mail.harvestHelps
        .filter((h) => h.targetFarmId === actor.farmId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .filter((h, i) => i < 20 || !h.claimedAt)
        .map((h) => toPublicHarvestHelp(h, actor))
    : [];

  const publicTrades = trades.trades
    .filter((t) => (t.status === "open" && (!t.targetFarmId || actor?.farmId === t.targetFarmId)) ||
      (actor && (t.proposerUserId === actor.userId || t.acceptedByUserId === actor.userId)))
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter((t, i) => i < 40 || (actor && (t.targetFarmId === actor.farmId || t.proposerUserId === actor.userId)))
    .map((t) => toPublicTrade(t, actor));

  const publicRentals = trades.rentals
    .filter((r) => r.status === "open" || (actor && (r.ownerUserId === actor.userId || r.renterUserId === actor.userId)))
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter((r, i) => i < 30 || r.ownerUserId === actor?.userId)
    .map((r) => toPublicRental(r, actor));

  const publicAgreements = actor
    ? trades.agreements
        .filter(
          (a) =>
            a.supplierUserId === actor.userId ||
            a.buyerUserId === actor.userId ||
            a.buyerFarmId === actor.farmId
        )
        .sort((a, b) => b.createdAt - a.createdAt)
        .filter((a, i) => i < 30 || a.status === "active" || a.status === "proposed" ||
          a.pendingBuyerClaims > 0 || a.pendingSupplierCoins > 0)
        .map((a) => toPublicAgreement(a, actor))
    : [];

  const publicProjects = projects.projects.map((p) => toPublicProject(p, actor));
  const publicExhibition = toPublicExhibition(week, actor);

  const pendingPayoutCount =
    marketListings.filter((l) => l.canClaimPayout || l.canClaimPurchase).length +
    inboxGifts.filter((g) => g.canClaim).length +
    harvestHelpVouchers.filter((h) => h.canClaim).length +
    publicTrades.filter((t) => t.canClaim).length +
    publicRentals.filter((r) => r.canClaimPayout).length +
    publicAgreements.filter(
      (a) =>
        (a.role === "supplier" && a.pendingSupplierCoins > 0) ||
        (a.role === "buyer" && a.pendingBuyerClaims > 0)
    ).length +
    publicProjects.filter((p) => p.canClaimReward).length +
    (publicExhibition.canClaimReward ? 1 : 0);

  return {
    signedIn: Boolean(actor),
    pendingReceipts: actor ? [market, mail, trades, projects]
      .map((shard) => receiptFor(shard, actor)).filter((receipt): receipt is CoopFarmReceipt => !!receipt) : [],
    myFarmId: actor?.farmId ?? null,
    myDisplayName: actor?.displayName ?? null,
    marketListings,
    inboxGifts,
    sentGifts,
    harvestHelpVouchers,
    trades: publicTrades,
    rentals: publicRentals,
    agreements: publicAgreements,
    projects: publicProjects,
    exhibition: publicExhibition,
    pendingPayoutCount,
  };
}

/* ------------------------------------------------------------------ */
/* 1. Farmers' Market Offline Listings, Purchases & Seller Payouts     */
/* ------------------------------------------------------------------ */

export async function handleMarketAction(
  actor: CoopActor,
  body: Record<string, unknown>,
  store: CoopStorageAdapter = getDefaultCoopStore(),
  nowMs = Date.now()
): Promise<CoopServiceResult> {
  const action = body.action;
  const opId = cleanOpId(body.opId);

  if (action === "create_listing") {
    if (!isHarvestItemId(body.itemId)) return err(400, "Invalid harvest item.");
    const qty = posInt(body.qty, 1, 99);
    const totalPrice = posInt(body.totalPrice, 5, 50_000);
    if (!qty || !totalPrice) return err(400, "Provide valid quantity (1-99) and total price (5-50,000c).");
    const note = cleanText(body.note, 80, "Fresh from the meadow!");

    const { result } = await store.mutate<MarketShard, CoopServiceResult>("market", defaultMarketShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const openCount = shard.listings.filter((l) => l.sellerUserId === actor.userId && l.status === "open").length;
      if (openCount >= 8) return err(400, "You can have at most 8 open farmers' market listings at once.");

      const listing: StoredMarketListing = {
        id: makeId("mkt", nowMs),
        sellerUserId: actor.userId,
        sellerFarmId: actor.farmId,
        sellerName: actor.displayName,
        itemId: body.itemId as HarvestItemId,
        qty,
        totalPrice,
        note,
        status: "open",
        createdAt: nowMs,
        payoutClaimed: false,
        purchaseClaimed: false,
      };
      shard.listings.unshift(listing);
      // Bound history without deleting an open offer or an unpaid neighbor's goods.
      shard.listings = shard.listings.filter((l, i) => i < 200 || l.status === "open" || (l.status === "sold" && !l.payoutClaimed));

      const res = ok(
        toPublicListing(listing, actor),
        `Listed ${qty} ${HARVEST_ITEMS[listing.itemId].name} for ${totalPrice}c.`,
        {
          opId: `escrow-${listing.id}`,
          label: `Listed ${qty} ${HARVEST_ITEMS[listing.itemId].name} at Farmers' Market`,
          harvestDelta: [{ itemId: listing.itemId, qty: -qty }],
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "buy_listing") {
    const listingId = cleanText(body.listingId, 64);
    if (!listingId) return err(400, "Missing listingId.");

    const { result } = await store.mutate<MarketShard, CoopServiceResult>("market", defaultMarketShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const listing = shard.listings.find((l) => l.id === listingId);
      if (!listing) return err(404, "Listing not found.");
      if (listing.status !== "open") return err(409, "That listing was already sold or cancelled.");
      if (listing.sellerUserId === actor.userId) return err(400, "You cannot buy your own listing.");

      listing.status = "sold";
      listing.soldAt = nowMs;
      listing.buyerUserId = actor.userId;
      listing.buyerFarmId = actor.farmId;
      listing.buyerName = actor.displayName;
      // Buyer receives immediate receipt so purchaseClaimed is marked true atomically!
      listing.purchaseClaimed = true;

      const itemName = HARVEST_ITEMS[listing.itemId].name;
      const res = ok(
        toPublicListing(listing, actor),
        `Bought ${listing.qty} ${itemName} from ${listing.sellerName} for ${listing.totalPrice}c!`,
        {
          opId: `buy-${listing.id}`,
          label: `Bought ${listing.qty} ${itemName} from ${listing.sellerName}`,
          coinsDelta: -listing.totalPrice,
          harvestDelta: [{ itemId: listing.itemId, qty: listing.qty }],
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "cancel_listing") {
    const listingId = cleanText(body.listingId, 64);
    if (!listingId) return err(400, "Missing listingId.");

    const { result } = await store.mutate<MarketShard, CoopServiceResult>("market", defaultMarketShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const listing = shard.listings.find((l) => l.id === listingId);
      if (!listing) return err(404, "Listing not found.");
      if (listing.sellerUserId !== actor.userId) return err(403, "Only the seller can cancel this listing.");
      if (listing.status !== "open") return err(409, "Listing is no longer open.");

      listing.status = "cancelled";
      const itemName = HARVEST_ITEMS[listing.itemId].name;
      const res = ok(
        toPublicListing(listing, actor),
        `Cancelled listing and returned ${listing.qty} ${itemName} from escrow.`,
        {
          opId: `cancel-${listing.id}`,
          label: `Returned ${listing.qty} ${itemName} from cancelled listing`,
          harvestDelta: [{ itemId: listing.itemId, qty: listing.qty }],
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "claim_payout") {
    const listingId = cleanText(body.listingId, 64);
    if (!listingId) return err(400, "Missing listingId.");

    const { result } = await store.mutate<MarketShard, CoopServiceResult>("market", defaultMarketShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const listing = shard.listings.find((l) => l.id === listingId);
      if (!listing) return err(404, "Listing not found.");
      if (listing.sellerUserId !== actor.userId) return err(403, "Only the seller can claim this payout.");
      if (listing.status !== "sold") return err(409, "This listing hasn't been sold yet.");
      if (listing.payoutClaimed) return err(409, "Seller payout was already claimed.");

      listing.payoutClaimed = true;
      const itemName = HARVEST_ITEMS[listing.itemId].name;
      const res = ok(
        toPublicListing(listing, actor),
        `Claimed ${listing.totalPrice}c payout for ${listing.qty} ${itemName}!`,
        {
          opId: `payout-${listing.id}`,
          label: `Farmers' Market payout: ${listing.qty} ${itemName} (+${listing.totalPrice}c)`,
          coinsDelta: listing.totalPrice,
          reputationDelta: 1,
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  return err(400, "Unknown market action.");
}

/* ------------------------------------------------------------------ */
/* 2. Gifts/Postcards & Helping Neighbors Harvest                      */
/* ------------------------------------------------------------------ */

export async function handleMailAction(
  actor: CoopActor,
  body: Record<string, unknown>,
  store: CoopStorageAdapter = getDefaultCoopStore(),
  nowMs = Date.now()
): Promise<CoopServiceResult> {
  const action = body.action;
  const opId = cleanOpId(body.opId);

  if (action === "send_postcard") {
    const toFarmId = cleanFarmId(body.toFarmId);
    if (!toFarmId) return err(400, "Enter a valid neighbor farm code.");
    if (toFarmId === actor.farmId) return err(400, "You cannot send a postcard gift to your own farm.");
    const toName = cleanText(body.toName, 32, toFarmId);
    const message = cleanText(body.message, 180);
    if (!message) return err(400, "Write a short postcard message first.");

    let giftHarvest: { itemId: HarvestItemId; qty: number } | undefined;
    let giftSeed: { cropId: CropId; qty: number } | undefined;

    if (body.giftHarvest && typeof body.giftHarvest === "object") {
      const gh = body.giftHarvest as Record<string, unknown>;
      if (!isHarvestItemId(gh.itemId)) return err(400, "Invalid harvest gift item.");
      const qty = posInt(gh.qty, 1, 10);
      if (!qty) return err(400, "Harvest gift quantity must be 1–10.");
      giftHarvest = { itemId: gh.itemId, qty };
    } else if (body.giftSeed && typeof body.giftSeed === "object") {
      const gs = body.giftSeed as Record<string, unknown>;
      if (!isCropId(gs.cropId)) return err(400, "Invalid seed gift item.");
      const qty = posInt(gs.qty, 1, 10);
      if (!qty) return err(400, "Seed gift quantity must be 1–10.");
      giftSeed = { cropId: gs.cropId, qty };
    }

    const { result } = await store.mutate<MailShard, CoopServiceResult>("mail", defaultMailShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const postcard: StoredPostcardGift = {
        id: makeId("gift", nowMs),
        fromUserId: actor.userId,
        fromFarmId: actor.farmId,
        fromName: actor.displayName,
        toFarmId,
        toName,
        message,
        giftHarvest,
        giftSeed,
        createdAt: nowMs,
      };
      shard.gifts.unshift(postcard);
      shard.gifts = shard.gifts.filter((g, i) => i < 250 || !g.claimedAt);

      const receipt: CoopFarmReceipt = {
        opId: `send-${postcard.id}`,
        label: `Sent postcard${giftHarvest || giftSeed ? " & gift" : ""} to ${toName}`,
        reputationDelta: 1,
        harvestDelta: giftHarvest ? [{ itemId: giftHarvest.itemId, qty: -giftHarvest.qty }] : undefined,
        seedDelta: giftSeed ? [{ cropId: giftSeed.cropId, qty: -giftSeed.qty }] : undefined,
      };
      const res = ok(toPublicGift(postcard, actor), `Postcard sent to ${toName}!`, receipt);
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "claim_gift") {
    const giftId = cleanText(body.giftId, 64);
    if (!giftId) return err(400, "Missing giftId.");

    const { result } = await store.mutate<MailShard, CoopServiceResult>("mail", defaultMailShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const gift = shard.gifts.find((g) => g.id === giftId);
      if (!gift) return err(404, "Postcard not found.");
      if (gift.toFarmId !== actor.farmId) return err(403, "That postcard is addressed to another farm.");
      if (gift.claimedAt) return err(409, "That postcard gift was already claimed.");

      gift.claimedAt = nowMs;
      gift.claimedByUserId = actor.userId;

      const receipt: CoopFarmReceipt = {
        opId: `claim-gift-${gift.id}`,
        label: `Claimed postcard gift from ${gift.fromName}`,
        harvestDelta: gift.giftHarvest ? [{ itemId: gift.giftHarvest.itemId, qty: gift.giftHarvest.qty }] : undefined,
        seedDelta: gift.giftSeed ? [{ cropId: gift.giftSeed.cropId, qty: gift.giftSeed.qty }] : undefined,
        coinsDelta: !gift.giftHarvest && !gift.giftSeed ? 15 : undefined,
      };
      const res = ok(toPublicGift(gift, actor), `Opened postcard from ${gift.fromName}!`, receipt);
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "help_harvest") {
    const targetFarmId = cleanFarmId(body.targetFarmId);
    if (!targetFarmId) return err(400, "Enter a valid neighbor farm code.");
    if (targetFarmId === actor.farmId) return err(400, "You cannot record neighbor harvest help on your own farm.");
    const bedsHelped = posInt(body.bedsHelped ?? 3, 1, 4) ?? 3;
    const note = cleanText(body.note, 100, "Helped gather ripe baskets along the lane!");

    const { result } = await store.mutate<MailShard, CoopServiceResult>("mail", defaultMailShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const cdKey = `${actor.userId}:${targetFarmId}`;
      const last = shard.helpCooldowns[cdKey] ?? 0;
      if (nowMs - last < HELP_COOLDOWN_MS) {
        const minsLeft = Math.ceil((HELP_COOLDOWN_MS - (nowMs - last)) / 60_000);
        return err(429, `You already helped this neighbor recently. Try again in ${minsLeft} min.`);
      }
      shard.helpCooldowns[cdKey] = nowMs;

      const bonusCoins = 25 + bedsHelped * 8;
      const voucher: StoredHarvestHelpVoucher = {
        id: makeId("help", nowMs),
        helperUserId: actor.userId,
        helperFarmId: actor.farmId,
        helperName: actor.displayName,
        targetFarmId,
        bedsHelped,
        bonusCoins,
        note,
        createdAt: nowMs,
      };
      shard.harvestHelps.unshift(voucher);
      shard.harvestHelps = shard.harvestHelps.filter((h, i) => i < 200 || !h.claimedAt);

      const helperCoins = 20 + bedsHelped * 6;
      const res = ok(
        toPublicHarvestHelp(voucher, actor),
        `Offered help with ${bedsHelped} beds! Collect +${helperCoins}c in your home co-op.`,
        {
          opId: `helped-${voucher.id}`,
          label: `Helped neighbor harvest (${bedsHelped} beds): +${helperCoins}c`,
          coinsDelta: helperCoins,
          reputationDelta: 2,
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "claim_harvest_help") {
    const voucherId = cleanText(body.voucherId, 64);
    if (!voucherId) return err(400, "Missing voucherId.");

    const { result } = await store.mutate<MailShard, CoopServiceResult>("mail", defaultMailShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const voucher = shard.harvestHelps.find((h) => h.id === voucherId);
      if (!voucher) return err(404, "Harvest help voucher not found.");
      if (voucher.targetFarmId !== actor.farmId) return err(403, "That voucher belongs to another farm.");
      if (voucher.claimedAt) return err(409, "That harvest help bonus was already claimed.");

      voucher.claimedAt = nowMs;
      voucher.claimedByUserId = actor.userId;

      const res = ok(
        toPublicHarvestHelp(voucher, actor),
        `Claimed +${voucher.bonusCoins}c from ${voucher.helperName}'s harvest help!`,
        {
          opId: `claim-help-${voucher.id}`,
          label: `${voucher.helperName} helped harvest ${voucher.bedsHelped} beds (+${voucher.bonusCoins}c)`,
          coinsDelta: voucher.bonusCoins,
          harvestBeds: voucher.bedsHelped,
          reputationDelta: 1,
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  return err(400, "Unknown mail action.");
}

/* ------------------------------------------------------------------ */
/* 3. Seed & Breeding Animal Trades, Machine Rentals & Supply Deals    */
/* ------------------------------------------------------------------ */

function assetToReceiptPatch(asset: CoopTradeAsset, sign: 1 | -1): Partial<CoopFarmReceipt> {
  if (asset.kind === "seed") {
    return { seedDelta: [{ cropId: asset.cropId, qty: asset.qty * sign }] };
  }
  if (sign === 1) {
    return {
      grantAnimal: {
        species: asset.species,
        name: asset.animalName,
        traits: asset.traits,
        generation: asset.generation,
      },
    };
  }
  // Offering a breeding lineage offspring charges a modest breeding prep fee instead of deleting a beloved herd animal
  return { coinsDelta: -25 };
}

export async function handleTradesAction(
  actor: CoopActor,
  body: Record<string, unknown>,
  store: CoopStorageAdapter = getDefaultCoopStore(),
  nowMs = Date.now()
): Promise<CoopServiceResult> {
  const action = body.action;
  const opId = cleanOpId(body.opId);

  /* --- Seed & Breeding Animal Trades --- */
  if (action === "create_trade") {
    const offer = validateTradeAsset(body.offer);
    const want = validateTradeAsset(body.want);
    if (!offer || !want) return err(400, "Provide valid seed or breeding-animal offer and want details.");
    const targetFarmId = body.targetFarmId ? cleanFarmId(body.targetFarmId) ?? undefined : undefined;
    if (targetFarmId && targetFarmId === actor.farmId) return err(400, "Cannot target a trade at yourself.");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const openCount = shard.trades.filter((t) => t.proposerUserId === actor.userId && t.status === "open").length;
      if (openCount >= 6) return err(400, "Limit of 6 open trade offers reached.");
      if (!prepareOffspring(offer, actor)) return err(409, "You need an adult of this species at home to offer offspring.");

      const trade: StoredCoopTrade = {
        id: makeId("trd", nowMs),
        proposerUserId: actor.userId,
        proposerFarmId: actor.farmId,
        proposerName: actor.displayName,
        targetFarmId,
        offer,
        want,
        status: "open",
        createdAt: nowMs,
        proposerClaimed: false,
        accepterClaimed: false,
      };
      shard.trades.unshift(trade);
      shard.trades = shard.trades.filter((t, i) => i < 150 || t.status === "open" || (t.status === "accepted" && !t.proposerClaimed));

      const patch = assetToReceiptPatch(offer, -1);
      const res = ok(toPublicTrade(trade, actor), "Posted trade offer to the regional board!", {
        opId: `escrow-trd-${trade.id}`,
        label: "Escrowed offer for neighbor trade",
        ...patch,
      });
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "accept_trade") {
    const tradeId = cleanText(body.tradeId, 64);
    if (!tradeId) return err(400, "Missing tradeId.");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const trade = shard.trades.find((t) => t.id === tradeId);
      if (!trade) return err(404, "Trade not found.");
      if (trade.status !== "open") return err(409, "Trade is no longer open.");
      if (trade.proposerUserId === actor.userId) return err(400, "Cannot accept your own trade.");
      if (trade.targetFarmId && trade.targetFarmId !== actor.farmId) {
        return err(403, "This trade offer is reserved for another neighbor.");
      }

      if (!prepareOffspring(trade.want, actor)) return err(409, "You need an adult of the requested species to trade offspring.");
      trade.status = "accepted";
      trade.acceptedByUserId = actor.userId;
      trade.acceptedByFarmId = actor.farmId;
      trade.acceptedByName = actor.displayName;
      trade.accepterClaimed = true;

      const givePatch = assetToReceiptPatch(trade.want, -1);
      const getPatch = assetToReceiptPatch(trade.offer, 1);
      const seedDelta = [...(givePatch.seedDelta ?? []), ...(getPatch.seedDelta ?? [])];
      const coinsDelta = (givePatch.coinsDelta ?? 0) + (getPatch.coinsDelta ?? 0);

      const res = ok(toPublicTrade(trade, actor), `Completed trade with ${trade.proposerName}!`, {
        opId: `accept-trd-${trade.id}`,
        label: `Traded with ${trade.proposerName}`,
        coinsDelta: coinsDelta !== 0 ? coinsDelta : undefined,
        seedDelta: seedDelta.length > 0 ? seedDelta : undefined,
        grantAnimal: getPatch.grantAnimal,
        reputationDelta: 2,
      });
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "cancel_trade") {
    const tradeId = cleanText(body.tradeId, 64);
    if (!tradeId) return err(400, "Missing tradeId.");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const trade = shard.trades.find((t) => t.id === tradeId);
      if (!trade) return err(404, "Trade not found.");
      if (trade.proposerUserId !== actor.userId) return err(403, "Only the proposer can cancel.");
      if (trade.status !== "open") return err(409, "Trade is already closed.");

      trade.status = "cancelled";
      const refund: CoopFarmReceipt =
        trade.offer.kind === "seed"
          ? {
              opId: `cancel-trd-${trade.id}`,
              label: "Returned escrowed seeds from cancelled trade",
              seedDelta: [{ cropId: trade.offer.cropId, qty: trade.offer.qty }],
            }
          : {
              opId: `cancel-trd-${trade.id}`,
              label: "Refunded breeding trade prep fee",
              coinsDelta: 25,
            };

      const res = ok(toPublicTrade(trade, actor), "Cancelled trade offer.", refund);
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "claim_trade") {
    const tradeId = cleanText(body.tradeId, 64);
    if (!tradeId) return err(400, "Missing tradeId.");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const trade = shard.trades.find((t) => t.id === tradeId);
      if (!trade) return err(404, "Trade not found.");
      if (trade.status !== "accepted") return err(409, "Trade has not been accepted yet.");
      if (trade.proposerUserId !== actor.userId) return err(403, "Only the proposer can claim this trade receipt.");
      if (trade.proposerClaimed) return err(409, "Trade receipt already claimed.");

      trade.proposerClaimed = true;
      const patch = assetToReceiptPatch(trade.want, 1);
      const res = ok(toPublicTrade(trade, actor), `Claimed trade goods from ${trade.acceptedByName}!`, {
        opId: `claim-trd-${trade.id}`,
        label: `Claimed neighbor trade from ${trade.acceptedByName}`,
        ...patch,
        reputationDelta: 1,
      });
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  /* --- Machine Rental --- */
  if (action === "list_rental") {
    if (!isMachineryId(body.machineryId) || !RENTABLE_MACHINES.includes(body.machineryId)) return err(400, "Invalid machine type.");
    const feeCoins = posInt(body.feeCoins, 15, 2000);
    const durationHours = posInt(body.durationHours ?? 6, 1, 24);
    if (!feeCoins || !durationHours) return err(400, "Provide valid fee (15–2000c) and duration (1–24h).");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const openMine = shard.rentals.filter((r) => r.ownerUserId === actor.userId && r.status === "open").length;
      if (openMine >= 4) return err(400, "At most 4 open machine rentals allowed.");

      const rental: StoredMachineRental = {
        id: makeId("rnt", nowMs),
        createdAt: nowMs,
        ownerUserId: actor.userId,
        ownerFarmId: actor.farmId,
        ownerName: actor.displayName,
        machineryId: body.machineryId as MachineryId,
        feeCoins,
        durationHours,
        status: "open",
        payoutClaimed: false,
      };
      shard.rentals.unshift(rental);
      shard.rentals = shard.rentals.filter((r, i) => i < 100 || r.status === "open" || (r.status === "rented" && !r.payoutClaimed));

      const res = ok(
        toPublicRental(rental, actor),
        `Listed ${MACHINERY_CATALOG[rental.machineryId].name} for rent (${feeCoins}c / ${durationHours}h).`
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "rent_machine") {
    const rentalId = cleanText(body.rentalId, 64);
    if (!rentalId) return err(400, "Missing rentalId.");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const rental = shard.rentals.find((r) => r.id === rentalId);
      if (!rental) return err(404, "Machine rental not found.");
      if (rental.status !== "open") return err(409, "Machine is no longer available.");
      if (rental.ownerUserId === actor.userId) return err(400, "Cannot rent your own machine.");

      rental.status = "rented";
      rental.renterUserId = actor.userId;
      rental.renterFarmId = actor.farmId;
      rental.renterName = actor.displayName;
      rental.rentedAt = nowMs;
      rental.expiresAt = nowMs + rental.durationHours * 3600_000;

      const machineName = MACHINERY_CATALOG[rental.machineryId].name;
      const res = ok(
        toPublicRental(rental, actor),
        `Rented ${rental.ownerName}'s ${machineName} for ${rental.durationHours}h (${rental.feeCoins}c)!`,
        {
          opId: `rent-${rental.id}`,
          label: `Rented ${machineName} from ${rental.ownerName}`,
          coinsDelta: -rental.feeCoins,
          grantRental: {
            id: rental.id,
            machineryId: rental.machineryId,
            ownerName: rental.ownerName,
            durationMs: rental.durationHours * 3600_000,
            expiresAt: rental.expiresAt,
          },
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "cancel_rental") {
    const rentalId = cleanText(body.rentalId, 64);
    if (!rentalId) return err(400, "Missing rentalId.");
    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const rental = shard.rentals.find((r) => r.id === rentalId);
      if (!rental) return err(404, "Rental not found.");
      if (rental.ownerUserId !== actor.userId) return err(403, "Only the owner can cancel.");
      if (rental.status !== "open") return err(409, "Cannot cancel an active rental.");
      rental.status = "cancelled";
      const res = ok(toPublicRental(rental, actor), "Cancelled machine rental listing.");
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "claim_rental_payout") {
    const rentalId = cleanText(body.rentalId, 64);
    if (!rentalId) return err(400, "Missing rentalId.");
    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const rental = shard.rentals.find((r) => r.id === rentalId);
      if (!rental) return err(404, "Rental not found.");
      if (rental.ownerUserId !== actor.userId) return err(403, "Only the machine owner can claim this payout.");
      if (rental.status !== "rented") return err(409, "Machine hasn't been rented yet.");
      if (rental.payoutClaimed) return err(409, "Rental payout already claimed.");

      rental.payoutClaimed = true;
      const machineName = MACHINERY_CATALOG[rental.machineryId].name;
      const res = ok(
        toPublicRental(rental, actor),
        `Claimed +${rental.feeCoins}c rental fee for ${machineName}!`,
        {
          opId: `rnt-pay-${rental.id}`,
          label: `Machine rental fee (${machineName}): +${rental.feeCoins}c`,
          coinsDelta: rental.feeCoins,
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  /* --- Player-to-Player Recurring Supply Agreements --- */
  if (action === "propose_agreement") {
    const buyerFarmId = cleanFarmId(body.buyerFarmId);
    if (!buyerFarmId) return err(400, "Enter a valid neighbor farm code.");
    if (buyerFarmId === actor.farmId) return err(400, "Cannot propose a supply agreement with yourself.");
    if (!isHarvestItemId(body.itemId)) return err(400, "Invalid harvest item.");
    const qtyPerCycle = posInt(body.qtyPerCycle, 1, 40);
    const pricePerCycle = posInt(body.pricePerCycle, 10, 20_000);
    const cyclesTotal = posInt(body.cyclesTotal ?? 3, 2, 8);
    if (!qtyPerCycle || !pricePerCycle || !cyclesTotal) return err(400, "Invalid agreement terms.");
    const buyerName = cleanText(body.buyerName, 32, buyerFarmId);

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const agreement: StoredSupplyAgreement = {
        id: makeId("agr", nowMs),
        supplierUserId: actor.userId,
        supplierFarmId: actor.farmId,
        supplierName: actor.displayName,
        buyerFarmId,
        buyerName,
        itemId: body.itemId as HarvestItemId,
        qtyPerCycle,
        pricePerCycle,
        cyclesTotal,
        cyclesDelivered: 0,
        pendingBuyerClaims: 0,
        pendingSupplierCoins: 0,
        status: "proposed",
        createdAt: nowMs,
      };
      shard.agreements.unshift(agreement);
      shard.agreements = shard.agreements.filter((a, i) => i < 150 || a.status === "active" || a.status === "proposed" || a.pendingBuyerClaims > 0 || a.pendingSupplierCoins > 0);

      const res = ok(
        toPublicAgreement(agreement, actor),
        `Proposed ${cyclesTotal}-cycle supply agreement to ${buyerName}.`
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "accept_agreement") {
    const agreementId = cleanText(body.agreementId, 64);
    if (!agreementId) return err(400, "Missing agreementId.");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const agr = shard.agreements.find((a) => a.id === agreementId);
      if (!agr) return err(404, "Supply agreement not found.");
      if (agr.buyerFarmId !== actor.farmId) return err(403, "Only the invited neighbor can accept.");
      if (agr.status !== "proposed") return err(409, "Agreement is no longer awaiting approval.");

      agr.buyerUserId = actor.userId;
      agr.buyerName = actor.displayName;
      agr.status = "active";
      const totalEscrow = agr.pricePerCycle * agr.cyclesTotal;
      const res = ok(
        toPublicAgreement(agr, actor),
        `Accepted recurring supply agreement with ${agr.supplierName} (escrowed ${totalEscrow}c).`,
        {
          opId: `accept-agr-${agr.id}`,
          label: `Escrowed ${totalEscrow}c for supply agreement with ${agr.supplierName}`,
          coinsDelta: -totalEscrow,
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "deliver_agreement") {
    const agreementId = cleanText(body.agreementId, 64);
    if (!agreementId) return err(400, "Missing agreementId.");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const agr = shard.agreements.find((a) => a.id === agreementId);
      if (!agr) return err(404, "Supply agreement not found.");
      if (agr.supplierUserId !== actor.userId) return err(403, "Only the supplier can deliver cycles.");
      if (agr.status !== "active") return err(409, "Agreement is not active.");
      if (agr.cyclesDelivered >= agr.cyclesTotal) return err(409, "All cycles are already delivered.");

      agr.cyclesDelivered += 1;
      agr.pendingBuyerClaims += agr.qtyPerCycle;
      agr.pendingSupplierCoins += agr.pricePerCycle;
      if (agr.cyclesDelivered >= agr.cyclesTotal) agr.status = "completed";

      const itemName = HARVEST_ITEMS[agr.itemId].name;
      const res = ok(
        toPublicAgreement(agr, actor),
        `Delivered cycle ${agr.cyclesDelivered}/${agr.cyclesTotal} (${agr.qtyPerCycle} ${itemName}) into escrow!`,
        {
          opId: `deliv-agr-${agr.id}-c${agr.cyclesDelivered}`,
          label: `Delivered ${agr.qtyPerCycle} ${itemName} for ${agr.buyerName}`,
          harvestDelta: [{ itemId: agr.itemId, qty: -agr.qtyPerCycle }],
          reputationDelta: 1,
        }
      );
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  if (action === "claim_agreement") {
    const agreementId = cleanText(body.agreementId, 64);
    if (!agreementId) return err(400, "Missing agreementId.");

    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const agr = shard.agreements.find((a) => a.id === agreementId);
      if (!agr) return err(404, "Supply agreement not found.");

      if (agr.supplierUserId === actor.userId) {
        if (agr.pendingSupplierCoins <= 0) return err(409, "No pending supplier payout to claim.");
        const payout = agr.pendingSupplierCoins;
        agr.pendingSupplierCoins = 0;
        const res = ok(toPublicAgreement(agr, actor), `Claimed +${payout}c from supply agreement!`, {
          opId: `claim-agr-pay-${agr.id}-${agr.cyclesDelivered}-${nowMs.toString(36)}`,
          label: `Supply agreement payout from ${agr.buyerName} (+${payout}c)`,
          coinsDelta: payout,
        });
        recordOp(shard.ops, actor, opId, res);
        return res;
      }

      if (agr.buyerUserId === actor.userId || agr.buyerFarmId === actor.farmId) {
        if (agr.pendingBuyerClaims <= 0) return err(409, "No delivered goods waiting to claim.");
        const qty = agr.pendingBuyerClaims;
        agr.pendingBuyerClaims = 0;
        const itemName = HARVEST_ITEMS[agr.itemId].name;
        const res = ok(toPublicAgreement(agr, actor), `Claimed ${qty} ${itemName} from ${agr.supplierName}!`, {
          opId: `claim-agr-goods-${agr.id}-${agr.cyclesDelivered}-${nowMs.toString(36)}`,
          label: `Received ${qty} ${itemName} from ${agr.supplierName}`,
          harvestDelta: [{ itemId: agr.itemId, qty }],
        });
        recordOp(shard.ops, actor, opId, res);
        return res;
      }

      return err(403, "You are not a party to this supply agreement.");
    });
    return result;
  }

  if (action === "cancel_agreement") {
    const agreementId = cleanText(body.agreementId, 64);
    if (!agreementId) return err(400, "Missing agreementId.");
    const { result } = await store.mutate<TradesShard, CoopServiceResult>("trades", defaultTradesShard, (shard) => {
      const replayed = checkReplay(shard.ops, actor, opId);
      if (replayed) return replayed;
      const agr = shard.agreements.find((a) => a.id === agreementId);
      if (!agr) return err(404, "Supply agreement not found.");
      const isSupplier = agr.supplierUserId === actor.userId;
      const isBuyer = agr.buyerUserId === actor.userId || agr.buyerFarmId === actor.farmId;
      if (!isSupplier && !isBuyer) return err(403, "Not authorized.");
      if (agr.status === "active" && isBuyer) {
        // Completed cycles remain payable and claimable by both parties.
        const refund = (agr.cyclesTotal - agr.cyclesDelivered) * agr.pricePerCycle;
        agr.status = "cancelled";
        const res = ok(toPublicAgreement(agr, actor), `Returned ${refund}c for undelivered cycles.`, {
          opId: `refund-agr-${agr.id}`, label: "Refunded undelivered supplies", coinsDelta: refund,
        });
        recordOp(shard.ops, actor, opId, res);
        return res;
      }
      if (agr.status !== "proposed") return err(409, "Only the buyer can end an active agreement.");
      agr.status = "cancelled";
      const res = ok(toPublicAgreement(agr, actor), "Cancelled supply agreement proposal.");
      recordOp(shard.ops, actor, opId, res);
      return res;
    });
    return result;
  }

  return err(400, "Unknown trades action.");
}

/* ------------------------------------------------------------------ */
/* 4. Cooperative Construction & Weekly Exhibitions                    */
/* ------------------------------------------------------------------ */

export async function handleProjectsAction(
  actor: CoopActor,
  body: Record<string, unknown>,
  store: CoopStorageAdapter = getDefaultCoopStore(),
  nowMs = Date.now()
): Promise<CoopServiceResult> {
  const action = body.action;
  const opId = cleanOpId(body.opId);

  if (action === "contribute_project") {
    const projectId = cleanText(body.projectId, 64);
    if (!projectId) return err(400, "Missing projectId.");
    const coins = body.coins !== undefined ? posInt(body.coins, 0, 5000) : 0;
    if (coins === null) return err(400, "Invalid coin contribution.");
    let itemId: HarvestItemId | undefined;
    let itemQty = 0;
    if (body.itemId !== undefined && body.itemQty !== undefined) {
      if (!isHarvestItemId(body.itemId)) return err(400, "Invalid material item.");
      const q = posInt(body.itemQty, 1, 50);
      if (!q) return err(400, "Material quantity must be 1–50.");
      itemId = body.itemId;
      itemQty = q;
    }
    if (coins <= 0 && itemQty <= 0) return err(400, "Contribute coins or accepted materials.");

    const { result } = await store.mutate<ProjectsShard, CoopServiceResult>(
      "projects",
      () => defaultProjectsShard(nowMs),
      (shard) => {
        const replayed = checkReplay(shard.ops, actor, opId);
        if (replayed) return replayed;
        const proj = shard.projects.find((p) => p.id === projectId);
        if (!proj) return err(404, "Cooperative project not found.");
        if (itemId && !proj.acceptedItems.includes(itemId)) {
          return err(400, `${proj.title} does not accept ${HARVEST_ITEMS[itemId].name}.`);
        }
        const alreadyDone = proj.currentCoins >= proj.targetCoins && proj.currentMaterials >= proj.targetMaterials;
        if (alreadyDone) return err(409, `${proj.title} is already complete! Claim your reward.`);

        const addCoins = Math.min(coins, Math.max(0, proj.targetCoins - proj.currentCoins));
        const addMats = Math.min(itemQty, Math.max(0, proj.targetMaterials - proj.currentMaterials));
        if (addCoins <= 0 && addMats <= 0) {
          return err(409, "That goal part is already full — contribute the remaining resource!");
        }

        proj.currentCoins += addCoins;
        proj.currentMaterials += addMats;
        proj.contributions[actor.farmId] = (proj.contributions[actor.farmId] ?? 0) + addCoins + addMats * 25;

        const parts: string[] = [];
        if (addCoins > 0) parts.push(`${addCoins}c`);
        if (addMats > 0 && itemId) parts.push(`${addMats} ${HARVEST_ITEMS[itemId].name}`);

        const receipt: CoopFarmReceipt = {
          opId: `contrib-${proj.id}-${actor.farmId}-${nowMs.toString(36)}`,
          label: `Contributed ${parts.join(" & ")} to ${proj.title}`,
          coinsDelta: addCoins > 0 ? -addCoins : undefined,
          harvestDelta: addMats > 0 && itemId ? [{ itemId, qty: -addMats }] : undefined,
          reputationDelta: 2,
        };
        const res = ok(toPublicProject(proj, actor), `Contributed ${parts.join(" & ")} to ${proj.title}!`, receipt);
        recordOp(shard.ops, actor, opId, res);
        return res;
      }
    );
    return result;
  }

  if (action === "claim_project_reward") {
    const projectId = cleanText(body.projectId, 64);
    if (!projectId) return err(400, "Missing projectId.");

    const { result } = await store.mutate<ProjectsShard, CoopServiceResult>(
      "projects",
      () => defaultProjectsShard(nowMs),
      (shard) => {
        const replayed = checkReplay(shard.ops, actor, opId);
        if (replayed) return replayed;
        const proj = shard.projects.find((p) => p.id === projectId);
        if (!proj) return err(404, "Cooperative project not found.");
        const completed = proj.currentCoins >= proj.targetCoins && proj.currentMaterials >= proj.targetMaterials;
        if (!completed) return err(409, `${proj.title} isn't complete yet.`);
        if ((proj.contributions[actor.farmId] ?? 0) <= 0) {
          return err(403, "Only farms that contributed can claim completion rewards.");
        }
        if (proj.claimedByFarmIds.includes(actor.farmId)) {
          return err(409, "You already claimed this project's completion reward.");
        }

        proj.claimedByFarmIds.push(actor.farmId);
        const res = ok(
          toPublicProject(proj, actor),
          `Claimed ${proj.rewardCoins}c & +${proj.rewardReputation}★ for completing ${proj.title}!`,
          {
            opId: `proj-reward-${proj.id}-${actor.farmId}`,
            label: `Co-op milestone complete: ${proj.title} (+${proj.rewardCoins}c)`,
            coinsDelta: proj.rewardCoins,
            reputationDelta: proj.rewardReputation,
          }
        );
        recordOp(shard.ops, actor, opId, res);
        return res;
      }
    );
    return result;
  }

  if (action === "submit_exhibition") {
    const entryKind = body.entryKind === "animal" ? "animal" : "harvest";
    let itemId: HarvestItemId | undefined;
    let animalSpecies: AnimalSpecies | undefined;
    let entryLabel = "";

    if (entryKind === "harvest") {
      if (!isHarvestItemId(body.itemId)) return err(400, "Pick a valid harvest item for the exhibition.");
      itemId = body.itemId;
      entryLabel = cleanText(body.entryLabel, 40, HARVEST_ITEMS[itemId].name);
    } else {
      if (!isAnimalSpecies(body.animalSpecies)) return err(400, "Pick a valid animal species.");
      animalSpecies = body.animalSpecies;
      entryLabel = cleanText(body.entryLabel, 40, ANIMAL_CATALOG[animalSpecies].name);
    }
    const qualityTier = body.qualityTier === "heirloom" ? "heirloom" : body.qualityTier === "fine" ? "fine" : "common";
    const happiness = posInt(body.happiness ?? 80, 1, 100) ?? 80;

    const { result } = await store.mutate<ProjectsShard, CoopServiceResult>(
      "projects",
      () => defaultProjectsShard(nowMs),
      (shard) => {
        const replayed = checkReplay(shard.ops, actor, opId);
        if (replayed) return replayed;
        const week = ensureExhibitionWeek(shard, nowMs);
        if (week.entries.some((e) => e.userId === actor.userId)) {
          return err(409, "You already submitted an entry for this week's exhibition.");
        }

        // Server-calculated score prevents client score spoofing
        let score = 50;
        if (entryKind === "harvest" && itemId) {
          const basePrice = HARVEST_ITEMS[itemId].basePrice;
          const themeMatch = week.featuredItems.includes(itemId) ? 24 : 0;
          const qualBonus = qualityTier === "heirloom" ? 26 : qualityTier === "fine" ? 14 : 4;
          score = Math.min(125, Math.round(36 + Math.min(34, basePrice * 0.18) + themeMatch + qualBonus));
        } else if (animalSpecies) {
          const themeMatch = week.featuredSpecies.includes(animalSpecies) ? 26 : 0;
          score = Math.min(125, Math.round(42 + happiness * 0.45 + themeMatch));
        }

        const entry: StoredExhibitionEntry = {
          id: makeId("exh", nowMs),
          userId: actor.userId,
          farmId: actor.farmId,
          farmerName: actor.displayName,
          entryKind,
          itemId,
          animalSpecies,
          entryLabel,
          score,
          submittedAt: nowMs,
        };
        week.entries.push(entry);

        const receipt: CoopFarmReceipt = {
          opId: `exh-sub-${week.weekKey}-${actor.farmId}`,
          label: `Entered ${entryLabel} in ${week.themeTitle} (score ${score})`,
          harvestDelta: entryKind === "harvest" && itemId ? [{ itemId, qty: -1 }] : undefined,
          reputationDelta: 2,
        };
        const res = ok(
          toPublicExhibition(week, actor),
          `Submitted ${entryLabel} to ${week.themeTitle} (score ${score})!`,
          receipt
        );
        recordOp(shard.ops, actor, opId, res);
        return res;
      }
    );
    return result;
  }

  if (action === "claim_exhibition_reward") {
    const { result } = await store.mutate<ProjectsShard, CoopServiceResult>(
      "projects",
      () => defaultProjectsShard(nowMs),
      (shard) => {
        const replayed = checkReplay(shard.ops, actor, opId);
        if (replayed) return replayed;
        const week = ensureExhibitionWeek(shard, nowMs);
        const pub = toPublicExhibition(week, actor);
        if (!pub.myEntry || !pub.myRank) return err(404, "Submit an entry this week before claiming a ribbon prize.");
        if (week.claimedByFarmIds.includes(actor.farmId)) {
          return err(409, "You already claimed this week's exhibition prize.");
        }

        week.claimedByFarmIds.push(actor.farmId);
        const coins = pub.estimatedRewardCoins;
        const rep = pub.myRank <= 3 ? 5 : 2;
        const res = ok(
          toPublicExhibition(week, actor),
          `Claimed Rank #${pub.myRank} exhibition prize: +${coins}c & +${rep}★!`,
          {
            opId: `exh-prize-${week.weekKey}-${actor.farmId}`,
            label: `Weekly Exhibition Rank #${pub.myRank} (+${coins}c)`,
            coinsDelta: coins,
            reputationDelta: rep,
          }
        );
        recordOp(shard.ops, actor, opId, res);
        return res;
      }
    );
    return result;
  }

  return err(400, "Unknown project/exhibition action.");
}
