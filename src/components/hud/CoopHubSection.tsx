"use client";

import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  CROP_CATALOG,
  CROP_IDS,
  HARVEST_ITEM_IDS,
  HARVEST_ITEMS,
  MACHINERY_CATALOG,
} from "@/lib/catalog";
import { RENTABLE_MACHINES, type CoopFarmReceipt, type CoopOverviewPayload } from "@/lib/coopTypes";
import type { AnimalSpecies, CropId, FarmState, HarvestItemId, MachineryId, PlayerAction } from "@/lib/types";
import { toVillagePlayerAction } from "@/sim/village";
import { pushCloudFarm } from "@/lib/persistence";
import { farmIdFromGoogleSub } from "@/lib/farmId";
import {
  Award,
  Check,
  Coins,
  Gift,
  Hammer,
  Handshake,
  Mail,
  RefreshCw,
  Repeat,
  Send,
  ShoppingBag,
  Sparkles,
  Store,
  Tractor,
} from "lucide-react";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";

export type CoopSubTab = "market" | "mail" | "trades" | "projects";

export interface CoopHubSectionProps {
  state: FarmState;
  isVisiting?: boolean;
  onAction?: (action: PlayerAction) => void;
  initialTab?: CoopSubTab;
  hideTabs?: boolean;
  knownNeighbors?: Array<{ id: string; name: string; ownerName: string }>;
}

const btnBase =
  "ink-btn touch-target inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums disabled:cursor-not-allowed disabled:opacity-40";
const btnCream = `${btnBase} bg-[var(--cream)] text-[var(--ink)]`;
const btnWheat = `${btnBase} bg-[var(--wheat)] text-[var(--ink)]`;
const btnForest = `${btnBase} bg-[var(--forest)] text-[var(--cream)]`;
const fieldCls =
  "select-text min-h-10 rounded-xl border-2 border-[var(--ink)]/55 bg-[var(--cream)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--forest)]";

function makeClientOpId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function CoopHubSection({
  state,
  isVisiting = false,
  onAction,
  initialTab = "market",
  hideTabs = false,
  knownNeighbors = [],
}: CoopHubSectionProps) {
  const { status, data: session } = useSession();
  const owner = session?.user?.id;
  const signedIn = status === "authenticated";
  const [subTab, setSubTab] = useState<CoopSubTab>(initialTab);
  const [overview, setOverview] = useState<CoopOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  // Market listing form
  const ownedHarvest = HARVEST_ITEM_IDS.filter((id) => (state.inventory.harvest[id] ?? 0) > 0);
  const ownedSeeds = CROP_IDS.filter((id) => (state.inventory.seeds[id] ?? 0) > 0);

  const [listItem, setListItem] = useState<HarvestItemId>(ownedHarvest[0] ?? "wheat");
  const [listQty, setListQty] = useState(3);
  const [listPrice, setListPrice] = useState(140);
  const [listNote, setListNote] = useState("Freshly harvested from our meadow!");

  // Mail & help form
  const [targetFarmId, setTargetFarmId] = useState(knownNeighbors[0]?.id ?? "");
  const [postcardMsg, setPostcardMsg] = useState("Warm wishes from across the valley!");
  const [giftKind, setGiftKind] = useState<"none" | "harvest" | "seed">("seed");
  const [giftHarvestId, setGiftHarvestId] = useState<HarvestItemId>(ownedHarvest[0] ?? "turnip");
  const [giftSeedId, setGiftSeedId] = useState<CropId>(ownedSeeds[0] ?? "turnip");
  const [giftQty, setGiftQty] = useState(2);

  // Trade form
  const [tradeMode, setTradeMode] = useState<"seed" | "breeding_animal">("seed");
  const [offerSeed, setOfferSeed] = useState<CropId>(ownedSeeds[0] ?? "turnip");
  const [offerSeedQty, setOfferSeedQty] = useState(3);
  const [wantSeed, setWantSeed] = useState<CropId>("pumpkin");
  const [wantSeedQty, setWantSeedQty] = useState(2);
  const [offerSpecies, setOfferSpecies] = useState<AnimalSpecies>("sheep");
  const [wantSpecies, setWantSpecies] = useState<AnimalSpecies>("goat");

  // Rental form
  const [rentalMachine, setRentalMachine] = useState<MachineryId>("tractor");
  const [rentalFee, setRentalFee] = useState(60);
  const [rentalHours, setRentalHours] = useState(6);

  // Supply agreement form
  const [agrBuyerFarmId, setAgrBuyerFarmId] = useState(knownNeighbors[0]?.id ?? "");
  const [agrItem, setAgrItem] = useState<HarvestItemId>("milk");
  const [agrQty, setAgrQty] = useState(3);
  const [agrPrice, setAgrPrice] = useState(260);
  const [agrCycles, setAgrCycles] = useState(3);

  // Exhibition form
  const [exhKind, setExhKind] = useState<"harvest" | "animal">("harvest");
  const [exhItem, setExhItem] = useState<HarvestItemId>(ownedHarvest[0] ?? "pumpkin");
  const [exhAnimalId, setExhAnimalId] = useState<string>(state.animals[0]?.id ?? "");

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/coop/overview", { cache: "no-store" });
      const json = (await res.json()) as { ok?: boolean; overview?: CoopOverviewPayload; error?: string };
      if (json.ok && json.overview) {
        setOverview(json.overview);
      } else {
        setNotice({ tone: "err", text: json.error ?? "Could not load the co-op." });
      }
    } catch {
      setNotice({ tone: "err", text: "The co-op is offline. You can keep playing on your farm." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, signedIn]);

  const applyReceipt = useCallback(
    (receipt?: CoopFarmReceipt) => {
      if (!receipt || !onAction || isVisiting || !owner || state.id !== farmIdFromGoogleSub(owner)) return;
      if (state.village?.processedCoopOps.includes(receipt.opId)) return;
      onAction(
        toVillagePlayerAction({
          kind: "apply_coop_receipt",
          board: receipt.board,
          farmId: state.id,
          opId: receipt.opId,
          label: receipt.label,
          coinsDelta: receipt.coinsDelta,
          reputationDelta: receipt.reputationDelta,
          harvestDelta: receipt.harvestDelta,
          harvestBeds: receipt.harvestBeds,
          seedDelta: receipt.seedDelta,
          grantAnimal: receipt.grantAnimal,
          grantRental: receipt.grantRental,
        })
      );
    },
    [onAction, isVisiting, owner, state]
  );

  useEffect(() => {
    if (overview?.myFarmId !== state.id) return;
    for (const receipt of overview.pendingReceipts ?? []) applyReceipt(receipt);
  }, [overview, applyReceipt, state.id]);

  const postCoop = useCallback(
    async (endpoint: string, payload: Record<string, unknown>) => {
      if (!signedIn || !owner || !onAction || isVisiting || state.id !== farmIdFromGoogleSub(owner)) {
        setNotice({ tone: "err", text: "Return to your signed-in farm to trade." });
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        const saved = await pushCloudFarm(state, { ownerUserId: owner });
        if (!saved.ok) {
          setNotice({ tone: "err", text: saved.error ?? "Could not save before trading." });
          return;
        }
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, opId: makeClientOpId(String(payload.action ?? "op")) }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          error?: string;
          receipt?: CoopFarmReceipt;
        };
        if (!res.ok || !json.ok) {
          setNotice({ tone: "err", text: json.error ?? "Could not complete co-op action." });
        } else {
          applyReceipt(json.receipt);
          const settled = !json.receipt || state.village?.processedCoopOps.includes(json.receipt.opId);
          setNotice({
            tone: settled ? "ok" : "err",
            text: settled ? json.message ?? "Trade completed." : "Receipt waiting. Reopen the co-op when you have the required stock or coins.",
          });
          await loadOverview();
        }
      } catch {
        setNotice({ tone: "err", text: "Connection lost. Refresh the board to recover any completed trade before retrying." });
      } finally {
        setBusy(false);
      }
    },
    [signedIn, owner, state, isVisiting, applyReceipt, loadOverview, onAction]
  );

  const canWrite = signedIn && !!owner && state.id === farmIdFromGoogleSub(owner) && !!onAction && !isVisiting && !busy;

  return (
    <div className="space-y-3.5">
      <div className="ink-card flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--wheat-soft)]/55! px-3 py-2.5">
        <div className="min-w-0">
          <p className="font-serif-cozy text-sm font-semibold leading-tight">
            Valley Co-op Exchange
            {overview && overview.pendingPayoutCount > 0 && (
              <span className="ml-1.5 inline-flex items-center rounded-full bg-[var(--forest)] px-2 py-0.5 text-[10px] text-[var(--cream)] tabular-nums">
                {overview.pendingPayoutCount} ready to claim
              </span>
            )}
          </p>
          <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">
            {signedIn
              ? `Farm code ${overview?.myFarmId ?? state.id} · Your farm saves before each trade.`
              : "Browse regional listings & projects below. Sign in with Google to post, buy, gift, or claim."}
          </p>
        </div>
        <button type="button" className={btnCream} disabled={loading} onClick={() => void loadOverview()}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={2.25} aria-hidden />
          Refresh
        </button>
      </div>

      {!hideTabs && (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="tablist" aria-label="Co-op exchange sections">
          {(
            [
              { id: "market", label: "Farmers' Market", icon: Store },
              { id: "mail", label: "Postcards & Help", icon: Mail },
              { id: "trades", label: "Trades & Rentals", icon: Handshake },
              { id: "projects", label: "Co-op & Show", icon: Award },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(t.id)}
                className={`ink-btn touch-target flex min-h-10 items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold ${
                  active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {notice && (
        <p
          role="status"
          className={`rounded-2xl border px-3 py-2 text-xs font-semibold ${
            notice.tone === "ok"
              ? "border-[var(--forest)] bg-[var(--forest)]/10 text-[var(--forest)]"
              : "border-[var(--terracotta)] bg-[var(--terracotta-soft)]/50 text-[var(--terracotta)]"
          }`}
        >
          {notice.text}
        </p>
      )}

      {loading && !overview && (
        <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 bg-[var(--parchment-deep)]/50 px-3 py-3 text-xs text-[var(--ink-soft)]">
          Checking the regional notice board…
        </p>
      )}

      {/* ---------------- 1. FARMERS' MARKET ---------------- */}
      {subTab === "market" && overview && (
        <div className="space-y-3">
          <section className="ink-card rounded-2xl p-3 space-y-2">
            <h4 className="font-serif-cozy flex items-center gap-1.5 text-base leading-tight">
              <ShoppingBag className="h-4 w-4" strokeWidth={2.25} aria-hidden />
              Post an offline Farmers&apos; Market stall
            </h4>
            {ownedHarvest.length === 0 ? (
              <p className="text-xs text-[var(--ink-soft)]">
                Harvest crops, milk, fish or artisan goods into your Warehouse to list them for neighbors.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <select
                  aria-label="Harvest item to list"
                  className={fieldCls}
                  value={listItem}
                  onChange={(e) => setListItem(e.target.value as HarvestItemId)}
                >
                  {ownedHarvest.map((id) => (
                    <option key={id} value={id}>
                      {HARVEST_ITEMS[id].name} (×{state.inventory.harvest[id] ?? 0})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, state.inventory.harvest[listItem] ?? 1)}
                  value={listQty}
                  onChange={(e) => setListQty(Math.max(1, Number(e.target.value) || 1))}
                  aria-label="Quantity"
                  placeholder="Qty"
                  className={fieldCls}
                />
                <input
                  type="number"
                  min={5}
                  max={50000}
                  value={listPrice}
                  onChange={(e) => setListPrice(Math.max(5, Number(e.target.value) || 5))}
                  aria-label="Total price in coins"
                  placeholder="Total coins"
                  className={fieldCls}
                />
                <button
                  type="button"
                  className={btnWheat}
                  disabled={!canWrite || (state.inventory.harvest[listItem] ?? 0) < listQty}
                  onClick={() =>
                    void postCoop("/api/coop/market", {
                      action: "create_listing",
                      itemId: listItem,
                      qty: listQty,
                      totalPrice: listPrice,
                      note: listNote,
                    })
                  }
                >
                  List for {listPrice}c
                </button>
              </div>
            )}
            <input
              type="text"
              maxLength={80}
              value={listNote}
              onChange={(e) => setListNote(e.target.value)}
              placeholder="Chalkboard note for shoppers"
              className={`${fieldCls} w-full`}
            />
          </section>

          <section className="space-y-2">
            <h4 className="font-serif-cozy text-base leading-tight">
              Open stalls &amp; seller payouts ({overview.marketListings.length})
            </h4>
            {overview.marketListings.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 bg-[var(--parchment-deep)]/50 px-3 py-3 text-xs text-[var(--ink-soft)]">
                No regional stalls posted yet. List a basket above so offline neighbors can browse and buy!
              </p>
            ) : (
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {overview.marketListings.map((l) => (
                  <li key={l.id} className="ink-card flex flex-col gap-1.5 rounded-2xl p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">
                          {HARVEST_ITEMS[l.itemId]?.name ?? l.itemId} ×{l.qty}
                        </p>
                        <p className="text-[11px] text-[var(--ink-soft)]">
                          by {l.sellerName} · {l.unitPrice}c each
                        </p>
                      </div>
                      <span className="ink-pill shrink-0 rounded-full bg-[var(--wheat-soft)] px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                        {l.totalPrice}c
                      </span>
                    </div>
                    {l.note && <p className="text-[11px] italic text-[var(--ink-soft)]">“{l.note}”</p>}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 pt-1">
                      <span className="text-[10px] uppercase tracking-wider text-[var(--ink-soft)]">{l.status}</span>
                      {l.status === "open" && !l.isMine && (
                        <button
                          type="button"
                          className={btnForest}
                          disabled={!canWrite || state.coins < l.totalPrice}
                          onClick={() => void postCoop("/api/coop/market", { action: "buy_listing", listingId: l.id })}
                        >
                          Buy · {l.totalPrice}c
                        </button>
                      )}
                      {l.status === "open" && l.isMine && (
                        <button
                          type="button"
                          className={btnCream}
                          disabled={!canWrite}
                          onClick={() => void postCoop("/api/coop/market", { action: "cancel_listing", listingId: l.id })}
                        >
                          Cancel &amp; Refund
                        </button>
                      )}
                      {l.canClaimPayout && (
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={!canWrite}
                          onClick={() => void postCoop("/api/coop/market", { action: "claim_payout", listingId: l.id })}
                        >
                          <Coins className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                          Claim {l.totalPrice}c Payout
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ---------------- 2. POSTCARDS, GIFTS & HARVEST HELP ---------------- */}
      {subTab === "mail" && overview && (
        <div className="space-y-3">
          <section className="ink-card rounded-2xl p-3 space-y-2">
            <h4 className="font-serif-cozy flex items-center gap-1.5 text-base leading-tight">
              <Send className="h-4 w-4" strokeWidth={2.25} aria-hidden />
              Send a Postcard, Gift, or Harvest Help
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={targetFarmId}
                onChange={(e) => setTargetFarmId(e.target.value)}
                placeholder="Neighbor farm code (e.g. g-...)"
                className={fieldCls}
              />
              {knownNeighbors.length > 0 && (
                <select
                  aria-label="Pick a neighbor farm"
                  className={fieldCls}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setTargetFarmId(e.target.value);
                  }}
                >
                  <option value="">Pick from directory…</option>
                  {knownNeighbors.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name} ({n.ownerName})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <input
              type="text"
              maxLength={180}
              value={postcardMsg}
              onChange={(e) => setPostcardMsg(e.target.value)}
              placeholder="Write a kind postcard note…"
              className={`${fieldCls} w-full`}
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Gift type"
                className={fieldCls}
                value={giftKind}
                onChange={(e) => setGiftKind(e.target.value as "none" | "harvest" | "seed")}
              >
                <option value="none">Postcard only</option>
                <option value="seed">Attach seeds</option>
                <option value="harvest">Attach harvest</option>
              </select>
              {giftKind === "seed" && (
                <select
                  aria-label="Seed to gift"
                  className={fieldCls}
                  value={giftSeedId}
                  onChange={(e) => setGiftSeedId(e.target.value as CropId)}
                >
                  {CROP_IDS.map((id) => (
                    <option key={id} value={id}>
                      {CROP_CATALOG[id].name} (owned {state.inventory.seeds[id] ?? 0})
                    </option>
                  ))}
                </select>
              )}
              {giftKind === "harvest" && (
                <select
                  aria-label="Harvest to gift"
                  className={fieldCls}
                  value={giftHarvestId}
                  onChange={(e) => setGiftHarvestId(e.target.value as HarvestItemId)}
                >
                  {HARVEST_ITEM_IDS.map((id) => (
                    <option key={id} value={id}>
                      {HARVEST_ITEMS[id].name} (owned {state.inventory.harvest[id] ?? 0})
                    </option>
                  ))}
                </select>
              )}
              {giftKind !== "none" && (
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={giftQty}
                  onChange={(e) => setGiftQty(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className={`${fieldCls} w-20`}
                />
              )}
              <button
                type="button"
                className={btnWheat}
                disabled={
                  !canWrite ||
                  !targetFarmId.trim() ||
                  (giftKind === "seed" && (state.inventory.seeds[giftSeedId] ?? 0) < giftQty) ||
                  (giftKind === "harvest" && (state.inventory.harvest[giftHarvestId] ?? 0) < giftQty)
                }
                onClick={() =>
                  void postCoop("/api/coop/mail", {
                    action: "send_postcard",
                    toFarmId: targetFarmId.trim(),
                    message: postcardMsg,
                    giftSeed: giftKind === "seed" ? { cropId: giftSeedId, qty: giftQty } : undefined,
                    giftHarvest: giftKind === "harvest" ? { itemId: giftHarvestId, qty: giftQty } : undefined,
                  })
                }
              >
                <Gift className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                Send Postcard
              </button>
              <button
                type="button"
                className={btnForest}
                disabled={!canWrite || !targetFarmId.trim()}
                onClick={() =>
                  void postCoop("/api/coop/mail", {
                    action: "help_harvest",
                    targetFarmId: targetFarmId.trim(),
                    bedsHelped: 4,
                    note: "Happy to gather a few baskets when your crops are ripe!",
                  })
                }
              >
                <Sparkles className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                Help Harvest (+44c)
              </button>
            </div>
          </section>

          <section className="space-y-2">
            <h4 className="font-serif-cozy text-base leading-tight">
              Mailbox &amp; Harvest Help Vouchers ({overview.inboxGifts.length + overview.harvestHelpVouchers.length})
            </h4>
            {overview.inboxGifts.length === 0 && overview.harvestHelpVouchers.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 bg-[var(--parchment-deep)]/50 px-3 py-3 text-xs text-[var(--ink-soft)]">
                Your mailbox is quiet. Share your farm code so neighbors can send postcards, seed gifts, or harvest help!
              </p>
            ) : (
              <ul className="space-y-2">
                {overview.harvestHelpVouchers.map((v) => (
                  <li key={v.id} className="ink-card flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {v.helperName} offered to harvest up to {v.bedsHelped} ripe beds.
                      </p>
                      <p className="text-[11px] text-[var(--ink-soft)]">“{v.note}”</p>
                    </div>
                    {v.canClaim ? (
                      <button
                        type="button"
                        className={btnWheat}
                        disabled={!canWrite}
                        onClick={() => void postCoop("/api/coop/mail", { action: "claim_harvest_help", voucherId: v.id })}
                      >
                        Gather now · +{v.bonusCoins}c
                      </button>
                    ) : (
                      <span className="text-[11px] font-semibold text-[var(--forest)]">Claimed</span>
                    )}
                  </li>
                ))}
                {overview.inboxGifts.map((g) => (
                  <li key={g.id} className="ink-card flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">Postcard from {g.fromName}</p>
                      <p className="text-xs italic text-[var(--ink-soft)]">“{g.message}”</p>
                      {(g.giftSeed || g.giftHarvest) && (
                        <p className="pt-0.5 text-[11px] font-semibold text-[var(--forest)]">
                          Gift:{" "}
                          {g.giftSeed
                            ? `${g.giftSeed.qty} ${CROP_CATALOG[g.giftSeed.cropId]?.name ?? g.giftSeed.cropId} seeds`
                            : `${g.giftHarvest!.qty} ${HARVEST_ITEMS[g.giftHarvest!.itemId]?.name ?? g.giftHarvest!.itemId}`}
                        </p>
                      )}
                    </div>
                    {g.canClaim ? (
                      <button
                        type="button"
                        className={btnForest}
                        disabled={!canWrite}
                        onClick={() => void postCoop("/api/coop/mail", { action: "claim_gift", giftId: g.id })}
                      >
                        Claim Gift
                      </button>
                    ) : (
                      <span className="text-[11px] font-semibold text-[var(--forest)]">Claimed</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ---------------- 3. TRADES, MACHINE RENTALS & SUPPLY AGREEMENTS ---------------- */}
      {subTab === "trades" && overview && (
        <div className="space-y-4">
          {/* Seed & Breeding Animal Swap */}
          <section className="ink-card rounded-2xl p-3 space-y-2">
            <h4 className="font-serif-cozy flex items-center gap-1.5 text-base leading-tight">
              <Handshake className="h-4 w-4" strokeWidth={2.25} aria-hidden />
              Seed &amp; Breeding Animal Swaps
            </h4>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={tradeMode === "seed" ? btnForest : btnCream}
                onClick={() => setTradeMode("seed")}
              >
                Seed Swap
              </button>
              <button
                type="button"
                className={tradeMode === "breeding_animal" ? btnForest : btnCream}
                onClick={() => setTradeMode("breeding_animal")}
              >
                Breeding Animal Lineage
              </button>
            </div>
            {tradeMode === "seed" ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                <select className={fieldCls} value={offerSeed} onChange={(e) => setOfferSeed(e.target.value as CropId)}>
                  {CROP_IDS.map((id) => (
                    <option key={id} value={id}>
                      Give {CROP_CATALOG[id].name} ({state.inventory.seeds[id] ?? 0})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={offerSeedQty}
                  onChange={(e) => setOfferSeedQty(Math.max(1, Number(e.target.value) || 1))}
                  className={fieldCls}
                />
                <select className={fieldCls} value={wantSeed} onChange={(e) => setWantSeed(e.target.value as CropId)}>
                  {CROP_IDS.map((id) => (
                    <option key={id} value={id}>
                      Want {CROP_CATALOG[id].name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={wantSeedQty}
                  onChange={(e) => setWantSeedQty(Math.max(1, Number(e.target.value) || 1))}
                  className={fieldCls}
                />
                <button
                  type="button"
                  className={btnWheat}
                  disabled={!canWrite || (state.inventory.seeds[offerSeed] ?? 0) < offerSeedQty}
                  onClick={() =>
                    void postCoop("/api/coop/trades", {
                      action: "create_trade",
                      offer: { kind: "seed", cropId: offerSeed, qty: offerSeedQty },
                      want: { kind: "seed", cropId: wantSeed, qty: wantSeedQty },
                    })
                  }
                >
                  Post Swap
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  className={fieldCls}
                  value={offerSpecies}
                  onChange={(e) => setOfferSpecies(e.target.value as AnimalSpecies)}
                >
                  {ANIMAL_SPECIES_LIST.map((sp) => (
                    <option key={sp} value={sp}>
                      Offer {ANIMAL_CATALOG[sp].name} offspring
                    </option>
                  ))}
                </select>
                <select
                  className={fieldCls}
                  value={wantSpecies}
                  onChange={(e) => setWantSpecies(e.target.value as AnimalSpecies)}
                >
                  {ANIMAL_SPECIES_LIST.map((sp) => (
                    <option key={sp} value={sp}>
                      Want {ANIMAL_CATALOG[sp].name} offspring
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={btnWheat}
                  disabled={!canWrite || state.coins < 25}
                  onClick={() =>
                    void postCoop("/api/coop/trades", {
                      action: "create_trade",
                      offer: {
                        kind: "breeding_animal",
                        species: offerSpecies,
                      },
                      want: {
                        kind: "breeding_animal",
                        species: wantSpecies,
                      },
                    })
                  }
                >
                  Post Lineage (25c prep)
                </button>
              </div>
            )}
            {overview.trades.length > 0 && (
              <ul className="space-y-1.5 pt-1">
                {overview.trades.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ink)]/15 bg-[var(--parchment)] px-2.5 py-2 text-xs">
                    <span>
                      <strong>{t.proposerName}</strong> offers{" "}
                      {t.offer.kind === "seed"
                        ? `${t.offer.qty} ${CROP_CATALOG[t.offer.cropId]?.name} seeds`
                        : `Gen ${t.offer.generation} ${ANIMAL_CATALOG[t.offer.species]?.name}`}{" "}
                      for{" "}
                      {t.want.kind === "seed"
                        ? `${t.want.qty} ${CROP_CATALOG[t.want.cropId]?.name} seeds`
                        : `Gen ${t.want.generation} ${ANIMAL_CATALOG[t.want.species]?.name}`}
                    </span>
                    <div className="flex gap-1.5">
                      {t.canAccept && (
                        <button
                          type="button"
                          className={btnForest}
                          disabled={!canWrite}
                          onClick={() => void postCoop("/api/coop/trades", { action: "accept_trade", tradeId: t.id })}
                        >
                          Accept Swap
                        </button>
                      )}
                      {t.canClaim && (
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={!canWrite}
                          onClick={() => void postCoop("/api/coop/trades", { action: "claim_trade", tradeId: t.id })}
                        >
                          Claim Trade
                        </button>
                      )}
                      {t.isMine && t.status === "open" && (
                        <button
                          type="button"
                          className={btnCream}
                          disabled={!canWrite}
                          onClick={() => void postCoop("/api/coop/trades", { action: "cancel_trade", tradeId: t.id })}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Machine Rental */}
          <section className="ink-card rounded-2xl p-3 space-y-2">
            <h4 className="font-serif-cozy flex items-center gap-1.5 text-base leading-tight">
              <Tractor className="h-4 w-4" strokeWidth={2.25} aria-hidden />
              Machine Rental Yard
            </h4>
            <p className="text-xs">Place rented equipment from the shop like owned stock. Borrowed machines are used first and return automatically.</p>
            {state.village?.activeRentals.map((r) => (
              <p key={r.id} className="text-xs font-semibold">
                {MACHINERY_CATALOG[r.machineryId].name} from {r.ownerName} · {Math.max(0, Math.ceil((r.expiresAt - Date.now()) / 60000))} min left
              </p>
            ))}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <select
                className={fieldCls}
                value={rentalMachine}
                onChange={(e) => setRentalMachine(e.target.value as MachineryId)}
              >
                {RENTABLE_MACHINES.map((id) => (
                  <option key={id} value={id}>
                    {MACHINERY_CATALOG[id].name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={15}
                max={2000}
                value={rentalFee}
                onChange={(e) => setRentalFee(Math.max(15, Number(e.target.value) || 15))}
                className={fieldCls}
                placeholder="Fee (coins)"
              />
              <input
                type="number"
                min={1}
                max={24}
                value={rentalHours}
                onChange={(e) => setRentalHours(Math.max(1, Math.min(24, Number(e.target.value) || 6)))}
                className={fieldCls}
                placeholder="Hours"
              />
              <button
                type="button"
                className={btnWheat}
                disabled={!canWrite}
                onClick={() =>
                  void postCoop("/api/coop/trades", {
                    action: "list_rental",
                    machineryId: rentalMachine,
                    feeCoins: rentalFee,
                    durationHours: rentalHours,
                  })
                }
              >
                List for Rent
              </button>
            </div>
            {overview.rentals.length > 0 && (
              <ul className="space-y-1.5 pt-1">
                {overview.rentals.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ink)]/15 bg-[var(--parchment)] px-2.5 py-2 text-xs">
                    <span>
                      <strong>{MACHINERY_CATALOG[r.machineryId]?.name ?? r.machineryId}</strong> by {r.ownerName} ·{" "}
                      {r.feeCoins}c for {r.durationHours}h ({r.status})
                    </span>
                    <div className="flex gap-1.5">
                      {r.canRent && (
                        <button
                          type="button"
                          className={btnForest}
                          disabled={!canWrite || state.coins < r.feeCoins}
                          onClick={() => void postCoop("/api/coop/trades", { action: "rent_machine", rentalId: r.id })}
                        >
                          Rent · {r.feeCoins}c
                        </button>
                      )}
                      {r.isMine && r.status === "open" && (
                        <button type="button" className={btnCream} disabled={!canWrite}
                          onClick={() => void postCoop("/api/coop/trades", { action: "cancel_rental", rentalId: r.id })}>
                          Withdraw
                        </button>
                      )}
                      {r.canClaimPayout && (
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={!canWrite}
                          onClick={() =>
                            void postCoop("/api/coop/trades", { action: "claim_rental_payout", rentalId: r.id })
                          }
                        >
                          Claim {r.feeCoins}c
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Recurring Supply Agreements */}
          <section className="ink-card rounded-2xl p-3 space-y-2">
            <h4 className="font-serif-cozy flex items-center gap-1.5 text-base leading-tight">
              <Repeat className="h-4 w-4" strokeWidth={2.25} aria-hidden />
              Recurring Neighbor Supply Agreements
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              <input
                type="text"
                value={agrBuyerFarmId}
                onChange={(e) => setAgrBuyerFarmId(e.target.value)}
                placeholder="Buyer farm code"
                className={fieldCls}
              />
              <select className={fieldCls} value={agrItem} onChange={(e) => setAgrItem(e.target.value as HarvestItemId)}>
                {HARVEST_ITEM_IDS.map((id) => (
                  <option key={id} value={id}>
                    {HARVEST_ITEMS[id].name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={40}
                value={agrQty}
                onChange={(e) => setAgrQty(Math.max(1, Number(e.target.value) || 1))}
                className={fieldCls}
                placeholder="Qty/cycle"
              />
              <input
                type="number"
                min={10}
                max={20000}
                value={agrPrice}
                onChange={(e) => setAgrPrice(Math.max(10, Number(e.target.value) || 10))}
                className={fieldCls}
                placeholder="Coins/cycle"
              />
              <button
                type="button"
                className={btnWheat}
                disabled={!canWrite || !agrBuyerFarmId.trim()}
                onClick={() =>
                  void postCoop("/api/coop/trades", {
                    action: "propose_agreement",
                    buyerFarmId: agrBuyerFarmId.trim(),
                    itemId: agrItem,
                    qtyPerCycle: agrQty,
                    pricePerCycle: agrPrice,
                    cyclesTotal: agrCycles,
                  })
                }
              >
                Propose ({agrCycles}×)
              </button>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[var(--ink-soft)]">
              <span>Cycles:</span>
              {[2, 3, 4, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setAgrCycles(n)}
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    agrCycles === n ? "border-[var(--forest)] bg-[var(--forest)] text-[var(--cream)]" : "border-[var(--ink)]/25 bg-[var(--cream)]"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            {overview.agreements.length > 0 && (
              <ul className="space-y-1.5 pt-1">
                {overview.agreements.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ink)]/15 bg-[var(--parchment)] px-2.5 py-2 text-xs">
                    <div>
                      <p className="font-semibold">
                        {a.qtyPerCycle} {HARVEST_ITEMS[a.itemId]?.name} · {a.pricePerCycle}c/cycle ({a.cyclesDelivered}/{a.cyclesTotal})
                      </p>
                      <p className="text-[11px] text-[var(--ink-soft)]">
                        {a.supplierName} → {a.buyerName} · {a.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {a.status === "proposed" && a.role === "buyer" && (
                        <button
                          type="button"
                          className={btnForest}
                          disabled={!canWrite || state.coins < a.pricePerCycle * a.cyclesTotal}
                          onClick={() => void postCoop("/api/coop/trades", { action: "accept_agreement", agreementId: a.id })}
                        >
                          Accept ({a.pricePerCycle * a.cyclesTotal}c escrow)
                        </button>
                      )}
                      {(a.status === "proposed" || (a.status === "active" && a.role === "buyer")) && (
                        <button type="button" className={btnCream} disabled={!canWrite}
                          onClick={() => void postCoop("/api/coop/trades", { action: "cancel_agreement", agreementId: a.id })}>
                          {a.status === "active" ? `End · refund ${(a.cyclesTotal - a.cyclesDelivered) * a.pricePerCycle}c` :
                            a.role === "buyer" ? "Decline" : "Withdraw"}
                        </button>
                      )}
                      {a.status === "active" && a.role === "supplier" && (
                        <button
                          type="button"
                          className={btnForest}
                          disabled={!canWrite || (state.inventory.harvest[a.itemId] ?? 0) < a.qtyPerCycle}
                          onClick={() => void postCoop("/api/coop/trades", { action: "deliver_agreement", agreementId: a.id })}
                        >
                          Deliver Cycle
                        </button>
                      )}
                      {((a.role === "supplier" && a.pendingSupplierCoins > 0) ||
                        (a.role === "buyer" && a.pendingBuyerClaims > 0)) && (
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={!canWrite}
                          onClick={() => void postCoop("/api/coop/trades", { action: "claim_agreement", agreementId: a.id })}
                        >
                          {a.role === "supplier"
                            ? `Claim +${a.pendingSupplierCoins}c`
                            : `Claim ×${a.pendingBuyerClaims} goods`}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ---------------- 4. COOPERATIVE CONSTRUCTION & WEEKLY EXHIBITIONS ---------------- */}
      {subTab === "projects" && overview && (
        <div className="space-y-4">
          <section className="space-y-2">
            <h4 className="font-serif-cozy flex items-center gap-1.5 text-base leading-tight">
              <Hammer className="h-4 w-4" strokeWidth={2.25} aria-hidden />
              Cooperative Valley Construction
            </h4>
            <ul className="space-y-2">
              {overview.projects.map((p) => {
                const coinPct = Math.min(100, Math.round((p.currentCoins / Math.max(1, p.targetCoins)) * 100));
                const matPct = Math.min(100, Math.round((p.currentMaterials / Math.max(1, p.targetMaterials)) * 100));
                const matchOwned = p.acceptedItems.find((id) => (state.inventory.harvest[id] ?? 0) >= 2);
                return (
                  <li key={p.id} className="ink-card rounded-2xl p-3 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-serif-cozy text-base font-semibold leading-tight">{p.title}</p>
                        <p className="pt-0.5 text-xs text-[var(--ink-soft)]">{p.description}</p>
                      </div>
                      <span className="ink-pill rounded-full bg-[var(--wheat-soft)] px-2 py-0.5 text-[10px] font-semibold">
                        Reward {p.rewardCoins}c · +{p.rewardReputation}★
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2">
                      <div>
                        <div className="flex justify-between">
                          <span>Funds</span>
                          <span className="tabular-nums font-semibold">
                            {p.currentCoins}/{p.targetCoins}c ({coinPct}%)
                          </span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full border border-[var(--ink)]/20 bg-[var(--parchment-deep)]">
                          <div className="h-full bg-[var(--wheat)]" style={{ width: `${coinPct}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between">
                          <span>Materials ({p.acceptedItems.slice(0, 3).map((id) => HARVEST_ITEMS[id].name).join(", ")})</span>
                          <span className="tabular-nums font-semibold">
                            {p.currentMaterials}/{p.targetMaterials} ({matPct}%)
                          </span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full border border-[var(--ink)]/20 bg-[var(--parchment-deep)]">
                          <div className="h-full bg-[var(--forest-soft)]" style={{ width: `${matPct}%` }} />
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[var(--ink-soft)]">
                        {p.contributorCount} farms contributing · Your share {p.myContribution}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {!p.completed && (
                          <>
                            <button
                              type="button"
                              className={btnCream}
                              disabled={!canWrite || state.coins < 100 || p.currentCoins >= p.targetCoins}
                              onClick={() =>
                                void postCoop("/api/coop/projects", {
                                  action: "contribute_project",
                                  projectId: p.id,
                                  coins: 100,
                                })
                              }
                            >
                              Donate 100c
                            </button>
                            {matchOwned && (
                              <button
                                type="button"
                                className={btnForest}
                                disabled={!canWrite || p.currentMaterials >= p.targetMaterials}
                                onClick={() =>
                                  void postCoop("/api/coop/projects", {
                                    action: "contribute_project",
                                    projectId: p.id,
                                    itemId: matchOwned,
                                    itemQty: 2,
                                  })
                                }
                              >
                                Donate 2 {HARVEST_ITEMS[matchOwned].name}
                              </button>
                            )}
                          </>
                        )}
                        {p.canClaimReward && (
                          <button
                            type="button"
                            className={btnWheat}
                            disabled={!canWrite}
                            onClick={() =>
                              void postCoop("/api/coop/projects", {
                                action: "claim_project_reward",
                                projectId: p.id,
                              })
                            }
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
                            Claim Completion Reward
                          </button>
                        )}
                        {p.rewardClaimed && (
                          <span className="text-xs font-semibold text-[var(--forest)]">Reward claimed</span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Weekly Exhibition */}
          <section className="ink-card rounded-2xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8a6230]">
                  Weekly Regional Exhibition · {overview.exhibition.weekKey}
                </p>
                <h4 className="font-serif-cozy text-base font-semibold leading-tight">
                  {overview.exhibition.themeTitle}
                </h4>
                <p className="pt-0.5 text-xs text-[var(--ink-soft)]">{overview.exhibition.themeDescription}</p>
              </div>
              {overview.exhibition.myRank && (
                <span className="ink-pill rounded-full bg-[var(--wheat)] px-2.5 py-0.5 text-xs font-semibold">
                  Rank #{overview.exhibition.myRank}
                </span>
              )}
            </div>

            {!overview.exhibition.myEntry ? (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className={fieldCls}
                  value={exhKind}
                  onChange={(e) => setExhKind(e.target.value as "harvest" | "animal")}
                >
                  <option value="harvest">Showcase Harvest</option>
                  <option value="animal">Showcase Animal</option>
                </select>
                {exhKind === "harvest" ? (
                  <select
                    className={fieldCls}
                    value={exhItem}
                    onChange={(e) => setExhItem(e.target.value as HarvestItemId)}
                  >
                    {HARVEST_ITEM_IDS.map((id) => (
                      <option key={id} value={id}>
                        {HARVEST_ITEMS[id].name} (×{state.inventory.harvest[id] ?? 0})
                      </option>
                    ))}
                  </select>
                ) : (
                  <select className={fieldCls} value={exhAnimalId} onChange={(e) => setExhAnimalId(e.target.value)}>
                    {state.animals.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({ANIMAL_CATALOG[a.species].name})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className={btnForest}
                  disabled={
                    !canWrite ||
                    (exhKind === "harvest" && (state.inventory.harvest[exhItem] ?? 0) < 1) ||
                    (exhKind === "animal" && !state.animals.some((a) => a.id === exhAnimalId))
                  }
                  onClick={() => {
                    if (exhKind === "harvest") {
                      const q = state.inventory.quality?.[exhItem];
                      const qualityTier = (q?.heirloom ?? 0) > 0 ? "heirloom" : (q?.fine ?? 0) > 0 ? "fine" : "common";
                      void postCoop("/api/coop/projects", {
                        action: "submit_exhibition",
                        entryKind: "harvest",
                        itemId: exhItem,
                        entryLabel: HARVEST_ITEMS[exhItem].name,
                        qualityTier,
                      });
                    } else {
                      const animal = state.animals.find((a) => a.id === exhAnimalId);
                      if (!animal) return;
                      void postCoop("/api/coop/projects", {
                        action: "submit_exhibition",
                        entryKind: "animal",
                        animalSpecies: animal.species,
                        entryLabel: `${animal.name} (${ANIMAL_CATALOG[animal.species].name})`,
                        happiness: Math.round(animal.happiness),
                      });
                    }
                  }}
                >
                  <Award className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                  Submit Entry
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ink)]/20 bg-[var(--wheat-soft)]/50 px-3 py-2 text-xs">
                <span>
                  Your entry: <strong>{overview.exhibition.myEntry.entryLabel}</strong> · Score{" "}
                  <strong>{overview.exhibition.myEntry.score}</strong>
                </span>
                {overview.exhibition.canClaimReward ? (
                  <button
                    type="button"
                    className={btnWheat}
                    disabled={!canWrite}
                    onClick={() =>
                      void postCoop("/api/coop/projects", { action: "claim_exhibition_reward" })
                    }
                  >
                    Claim Ribbon Prize (+{overview.exhibition.estimatedRewardCoins}c)
                  </button>
                ) : (
                  <span className="font-semibold text-[var(--forest)]">Weekly prize claimed</span>
                )}
              </div>
            )}

            {overview.exhibition.entries.length > 0 && (
              <ol className="space-y-1">
                {overview.exhibition.entries.slice(0, 8).map((entry, idx) => (
                  <li
                    key={entry.id}
                    className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs ${
                      entry.isMine ? "border border-[var(--forest)] bg-[var(--forest)]/10 font-semibold" : "bg-[var(--parchment)]"
                    }`}
                  >
                    <span className="truncate">
                      #{idx + 1} · {entry.farmerName} — {entry.entryLabel}
                    </span>
                    <span className="shrink-0 tabular-nums font-semibold">{entry.score} pts</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
