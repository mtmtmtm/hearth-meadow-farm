import { HARVEST_ITEMS, QUALITY_MULTIPLIER } from "../lib/catalog";
import type {
  ActionResult,
  FarmState,
  HarvestItemId,
  QualityBreakdown,
  QualityTier,
} from "../lib/types";

export interface TakenBatch {
  common: number;
  fine: number;
  heirloom: number;
  total: number;
}

export function villageFail(message: string): ActionResult {
  return { ok: false, message, sound: "error" };
}

export function harvestItemName(id: HarvestItemId): string {
  return HARVEST_ITEMS[id]?.name ?? id;
}

function qualityMap(state: FarmState): Partial<Record<HarvestItemId, QualityBreakdown>> {
  if (!state.inventory.quality || typeof state.inventory.quality !== "object") {
    state.inventory.quality = {};
  }
  return state.inventory.quality;
}

export function sanitizeWarehouseQuality(state: FarmState, id: HarvestItemId): QualityBreakdown {
  const book = qualityMap(state);
  const stock = Math.max(0, Math.floor(state.inventory.harvest[id] ?? 0));
  const raw = book[id] ?? { fine: 0, heirloom: 0 };
  const q: QualityBreakdown = {
    fine: Math.max(0, Math.floor(Number(raw.fine) || 0)),
    heirloom: Math.max(0, Math.floor(Number(raw.heirloom) || 0)),
  };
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

export function addWarehouseStock(
  state: FarmState,
  id: HarvestItemId,
  qty: number,
  breakdown?: Partial<Pick<TakenBatch, "fine" | "heirloom">>
): void {
  const n = Math.floor(qty);
  if (!(n > 0)) return;
  state.inventory.harvest[id] = Math.max(0, Math.floor(state.inventory.harvest[id] ?? 0)) + n;
  const addFine = Math.max(0, Math.floor(breakdown?.fine ?? 0));
  const addHeirloom = Math.max(0, Math.floor(breakdown?.heirloom ?? 0));
  if (addFine > 0 || addHeirloom > 0) {
    const q = sanitizeWarehouseQuality(state, id);
    q.fine += addFine;
    q.heirloom += addHeirloom;
    qualityMap(state)[id] = q;
    sanitizeWarehouseQuality(state, id);
  }
}

export function takeWarehouseStock(
  state: FarmState,
  id: HarvestItemId,
  qty: number,
  prefer: "best" | "common" = "common"
): TakenBatch | null {
  const n = Math.floor(qty);
  const stock = Math.max(0, Math.floor(state.inventory.harvest[id] ?? 0));
  if (!(n > 0) || stock < n) return null;
  const q = sanitizeWarehouseQuality(state, id);
  const common = Math.max(0, stock - q.fine - q.heirloom);
  const out: TakenBatch = { common: 0, fine: 0, heirloom: 0, total: n };
  let left = n;
  const order: Array<"common" | "fine" | "heirloom"> =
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
  qualityMap(state)[id] = q;
  sanitizeWarehouseQuality(state, id);
  return out;
}

export function peekWarehouseBreakdown(
  state: FarmState,
  id: HarvestItemId,
  qty: number,
  prefer: "best" | "common" = "best"
): TakenBatch {
  const stock = Math.max(0, Math.floor(state.inventory.harvest[id] ?? 0));
  const n = Math.min(stock, Math.max(0, Math.floor(qty)));
  const raw = state.inventory.quality?.[id];
  const heirloomAvail = Math.min(stock, Math.max(0, Math.floor(raw?.heirloom ?? 0)));
  const fineAvail = Math.min(stock - heirloomAvail, Math.max(0, Math.floor(raw?.fine ?? 0)));
  const commonAvail = Math.max(0, stock - heirloomAvail - fineAvail);
  const out: TakenBatch = { common: 0, fine: 0, heirloom: 0, total: n };
  let left = n;
  const order: Array<"common" | "fine" | "heirloom"> =
    prefer === "best" ? ["heirloom", "fine", "common"] : ["common", "fine", "heirloom"];
  for (const tier of order) {
    const avail = tier === "common" ? commonAvail : tier === "fine" ? fineAvail : heirloomAvail;
    const take = Math.min(avail, left);
    out[tier] = take;
    left -= take;
  }
  return out;
}

export function batchQualityValue(baseUnit: number, batch: Pick<TakenBatch, "common" | "fine" | "heirloom">): number {
  const tiers: QualityTier[] = ["common", "fine", "heirloom"];
  let total = 0;
  for (const tier of tiers) {
    const count = batch[tier];
    if (count > 0) {
      total += Math.max(1, Math.round(baseUnit * QUALITY_MULTIPLIER[tier])) * count;
    }
  }
  return total;
}

export function creditVillageCoins(
  state: FarmState,
  amount: number,
  channel: "market" | "stand" | "orders" | "fair" = "orders"
): void {
  const coins = Math.max(0, Math.round(amount));
  if (coins <= 0) return;
  state.coins += coins;
  state.stats.totalCoinsEarned = (state.stats.totalCoinsEarned ?? 0) + coins;
  if (state.ledger?.seasonIncome) {
    state.ledger.seasonIncome[channel] = (state.ledger.seasonIncome[channel] ?? 0) + coins;
  }
  if (Array.isArray(state.wishes)) {
    for (const w of state.wishes) {
      if (w.kind === "earn_coins" && !w.completed && !w.claimed) {
        w.progress = Math.min(w.target, w.progress + coins);
        if (w.progress >= w.target) w.completed = true;
      }
    }
  }
}

export function spendVillageCoins(state: FarmState, amount: number): boolean {
  const cost = Math.max(0, Math.round(amount));
  if (cost === 0) return true;
  if (state.coins < cost) return false;
  state.coins -= cost;
  return true;
}

export function addReputation(state: FarmState, amount: number): void {
  const rep = Math.max(0, Math.round(amount));
  if (rep <= 0) return;
  state.reputation = (state.reputation ?? 0) + rep;
}
