import type { CoopActor, CoopFarmReceipt } from "./coopTypes";
import type { CoopServiceResult } from "./coopService";
import type { CoopStorageAdapter } from "./coopStore";
import type { FarmState } from "./types";

export class SettlementError extends Error {}

interface Receipts {
  pendingReceipts?: Record<string, CoopFarmReceipt>;
}

export function receiptFor(shard: object, actor: CoopActor): CoopFarmReceipt | undefined {
  return (shard as Receipts).pendingReceipts?.[actor.farmId];
}

/** Run inside the same conditional write as the listing, gift or claim.
 * Throwing here discards the draft, including any payout for the counterparty.
 * A receipt survives a lost response until the owner's cloud save acknowledges it.
 */
export function withSettlement(store: CoopStorageAdapter, actor: CoopActor, farm: FarmState): CoopStorageAdapter {
  if (actor.farmId !== farm.id) throw new SettlementError("Switch to your signed-in farm to trade.");
  return {
    ...store,
    async mutate<T, R>(key: string, initial: () => T, update: (data: T) => R | Promise<R>) {
      return store.mutate(key, initial, async (data) => {
        const result = await update(data);
        const response = result as CoopServiceResult;
        if (!response.ok || response.replayed) return result;
        const pending = ((data as Receipts).pendingReceipts ??= {});
        const previous = pending[actor.farmId];
        if (previous && !farm.village?.processedCoopOps?.includes(previous.opId)) {
          throw new SettlementError("Reopen the village to collect your last trade, then save and try again.");
        }
        delete pending[actor.farmId];
        const r = response.receipt;
        if (!r) return result;
        if ((r.coinsDelta ?? 0) < 0 && !(farm.coins >= -r.coinsDelta!)) {
          throw new SettlementError("Your saved farm needs more coins for this trade.");
        }
        for (const h of r.harvestDelta ?? []) {
          if (h.qty < 0 && !(farm.inventory.harvest[h.itemId] >= -h.qty)) {
            throw new SettlementError("Your saved warehouse has too little produce for this trade.");
          }
        }
        for (const s of r.seedDelta ?? []) {
          if (s.qty < 0 && !(farm.inventory.seeds[s.cropId] >= -s.qty)) {
            throw new SettlementError("Your saved farm has too few seeds for this trade.");
          }
        }
        r.board = key;
        pending[actor.farmId] = r;
        return result;
      });
    },
  };
}
