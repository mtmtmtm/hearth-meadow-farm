"use client";

import {
  CROP_CATALOG,
  CULTIVAR_CATALOG,
  CULTIVAR_IDS,
  computeFarmhouseTier,
  computeTownTier,
  FARMHOUSE_TIERS,
  HARVEST_ITEM_IDS,
  HARVEST_ITEMS,
  PARCEL_CATALOG,
  SCRAPBOOK_CATALOG,
  TOWN_TIERS,
  TRANSIT_RESTORE_COST,
} from "@/lib/catalog";
import type {
  FarmState,
  FarmWish,
  HarvestItemId,
  PlayerAction,
  ScrapbookEntry,
  TransitKind,
  VillageOrder,
} from "@/lib/types";
import { getStyleBPreviewUrl } from "@/renderer/styleBPreviews";
import { Award, BookOpen, Check, ClipboardList, Clock, Coins, Gift, Lock, Pin, Ship, Sparkles, Star, TrainFront, Truck, Wheat, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";

export interface JournalModalProps {
  open: boolean;
  state: FarmState;
  isVisiting?: boolean;
  onClose: () => void;
  onAction: (action: PlayerAction) => void;
}

type JournalTab = "orders" | "wishes" | "scrapbook" | "fair";

const TABS: Array<{ id: JournalTab; label: string; short: string; icon: LucideIcon }> = [
  { id: "orders", label: "Orders & Merchant", short: "Orders", icon: ClipboardList },
  { id: "wishes", label: "Pinned Wishes", short: "Wishes", icon: Star },
  { id: "scrapbook", label: "Pocket Scrapbook", short: "Scrapbook", icon: BookOpen },
  { id: "fair", label: "County Fair", short: "Fair", icon: Wheat },
];

const ctaBase =
  "ink-btn touch-target inline-flex w-full items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto";

function ProgressBar({ pct, tone = "wheat" }: { pct: number; tone?: "wheat" | "forest" }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div
      className="h-2 overflow-hidden rounded-full border border-[var(--ink)]/20 bg-[var(--parchment-deep)]"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${tone === "forest" ? "bg-[var(--forest-soft)]" : "bg-[var(--wheat)]"}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

const BASKET_WASH = ["#f6e2cf", "#e7f0df", "#f8efd0"];

function formatRemain(ms: number): string {
  if (ms <= 0) return "Leaving now";
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s left`;
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s left`;
}

function orderCanDeliver(state: FarmState, order: VillageOrder, now: number): boolean {
  if (order.completed || order.expiresAt <= now) return false;
  return order.items.every((item) => (state.inventory.harvest[item.itemId] ?? 0) >= item.qty);
}

function HarvestThumb({ id, alt, size = 32 }: { id: HarvestItemId; alt: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    try {
      setUrl(getStyleBPreviewUrl({ kind: "harvest", id }));
    } catch {
      setUrl(null);
    }
  }, [id]);
  const accent = HARVEST_ITEMS[id]?.accentColor ?? "#e6a83a";
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[var(--ink)]/20 bg-[var(--parchment)]"
      style={{ width: size + 8, height: size + 8 }}
    >
      {url ? (
        <img src={url} alt={alt} width={size} height={size} draggable={false} className="object-contain" style={{ width: size, height: size }} />
      ) : (
        <span className="rounded-full" style={{ width: size * 0.45, height: size * 0.45, background: accent }} aria-hidden />
      )}
    </span>
  );
}

function TransitCard({
  state,
  isVisiting,
  onAction,
}: {
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const now = Date.now();
  const transit = state.transit;
  const order = transit?.activeOrder && !transit.activeOrder.fulfilled && transit.activeOrder.departsAt > now ? transit.activeOrder : null;
  const canShip = !!order && order.items.every((item) => (state.inventory.harvest[item.itemId] ?? 0) >= item.qty);
  const stops: Array<{ kind: TransitKind; restore: string }> = [
    { kind: "barge", restore: "Restore Wharf" },
    { kind: "train", restore: "Restore Rail" },
  ];

  return (
    <article className="ink-card animate-pop-in rounded-2xl border-2! border-[#6FAAA0]! bg-[#f3f7f4]! p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.16em] text-[#3d6b64]">
            <Ship className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
            Barge & Steam Train Transit
          </p>
          <h3 className="font-serif-cozy pt-0.5 text-lg leading-tight">Bulk cargo from the valley</h3>
        </div>
        <span className="ink-pill rounded-full bg-[var(--cream)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums">
          {transit?.completedCount ?? 0} shipped
        </span>
      </div>
      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {stops.map(({ kind, restore }) => {
          const spec = TRANSIT_RESTORE_COST[kind];
          const unlocked = state.unlockedParcels.includes(spec.parcel);
          const restored = kind === "barge" ? transit?.wharfRestored === true : transit?.railRestored === true;
          const arriving = order?.kind === kind;
          const Icon = kind === "train" ? TrainFront : Ship;
          let status = `Requires ${PARCEL_CATALOG[spec.parcel].name}`;
          if (unlocked && !restored) status = `Ready to restore · ${spec.cost}c`;
          else if (restored && arriving && order) status = `Alongside · ${formatRemain(order.departsAt - now)}`;
          else if (restored && transit && transit.nextArrivalAt > now) status = `Next arrival · ${formatRemain(transit.nextArrivalAt - now)}`;
          else if (restored) status = kind === "train" ? "Siding open" : "Wharf open";
          return (
            <div key={kind} className="rounded-2xl border border-[var(--ink)]/15 bg-[var(--cream)] px-2.5 py-2">
              <p className="inline-flex items-center gap-1 text-[11px] font-semibold">
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
                {spec.name}
              </p>
              <p className="pt-0.5 text-[10px] text-[var(--ink-soft)]">
                {spec.cost}c · {status}
              </p>
              {unlocked && !restored && (
                <button
                  type="button"
                  className={`${ctaBase} mt-2 bg-[var(--wheat)]`}
                  disabled={isVisiting || state.coins < spec.cost}
                  onClick={() => onAction({ type: "restore_transit", kind })}
                >
                  {restore}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {order && (
        <div className="mt-3 rounded-2xl border border-[var(--ink)]/15 bg-[var(--wheat-soft)] p-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a6230]">Bulk Cargo Shipment</p>
              <h4 className="font-serif-cozy text-base leading-tight">{order.title}</h4>
            </div>
            <span className="ink-pill inline-flex items-center gap-1 rounded-full bg-[var(--cream)] px-2 py-0.5 text-[11px] font-semibold tabular-nums">
              <Clock className="h-3 w-3" strokeWidth={2.25} aria-hidden />
              {formatRemain(order.departsAt - now)}
            </span>
          </div>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {order.items.map((item) => {
              const have = state.inventory.harvest[item.itemId] ?? 0;
              const name = HARVEST_ITEMS[item.itemId]?.name ?? "Goods";
              const enough = have >= item.qty;
              return (
                <li
                  key={`${order.kind}-${item.itemId}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-xs ${
                    enough
                      ? "border-[var(--forest)] bg-[var(--forest)] text-[var(--cream)]"
                      : "border-[var(--ink)]/25 bg-[var(--cream)] text-[var(--ink)]"
                  }`}
                >
                  <HarvestThumb id={item.itemId} alt={name} size={20} />
                  <span>{name}</span>
                  <span className="tabular-nums font-semibold">
                    {have}/{item.qty}
                  </span>
                  {enough && <Check className="h-3 w-3" strokeWidth={2.75} aria-hidden />}
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[11px] text-[var(--ink-soft)]">
            Reward {order.rewardCoins} coins · {order.rewardReputation} ★
            {order.rewardSeed && (order.rewardSeedQty ?? 0) > 0
              ? ` · ${order.rewardSeedQty} ${CROP_CATALOG[order.rewardSeed].name} seeds`
              : ""}
          </p>
          <button
            type="button"
            className={`${ctaBase} mt-3 w-full bg-[var(--forest)] text-[var(--cream)] sm:w-full`}
            disabled={isVisiting || !canShip}
            onClick={() => onAction({ type: "fulfill_transit_order" })}
          >
            <Ship className="h-4 w-4" strokeWidth={2.25} aria-hidden />
            Ship Bulk Cargo
          </button>
        </div>
      )}
    </article>
  );
}

function OrdersTab({
  state,
  isVisiting,
  onAction,
}: {
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const now = Date.now();
  const cart = state.merchantCart && !state.merchantCart.fulfilled ? state.merchantCart : null;
  const orders = state.villageOrders ?? [];
  const owned = cart ? (state.inventory.harvest[cart.requestItem] ?? 0) : 0;
  const rewards: string[] = [];
  if (cart) {
    rewards.push(`${cart.rewardCoins} coins`);
    if (cart.rewardSeed && (cart.rewardSeedQty ?? 0) > 0) {
      rewards.push(`${cart.rewardSeedQty} ${CROP_CATALOG[cart.rewardSeed].name} seeds`);
    }
    if ((cart.rewardFeed ?? 0) > 0) rewards.push(`${cart.rewardFeed} feed`);
  }

  const cartPct = cart ? (Math.min(owned, cart.requestQty) / Math.max(1, cart.requestQty)) * 100 : 0;
  const cartReady = cart ? owned >= cart.requestQty : false;

  return (
    <div className="flex flex-col gap-3">
      <TransitCard state={state} isVisiting={isVisiting} onAction={onAction} />
      {cart && (
        <article className="ink-card animate-pop-in relative overflow-hidden rounded-2xl border-2! border-[var(--ink)]! bg-[#f6e2cf]! p-3 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.16em] text-[#8a4638]">
                <Truck className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                Traveling Merchant at the Gate
              </p>
              <h3 className="font-serif-cozy pt-0.5 text-lg leading-tight">{cart.traderName}</h3>
            </div>
            <span className="ink-pill inline-flex items-center gap-1 rounded-full bg-[var(--cream)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums">
              <Clock className="h-3 w-3" strokeWidth={2.25} aria-hidden />
              {formatRemain(cart.departsAt - now)}
            </span>
          </div>
          <div className="mt-2.5 flex items-center gap-2.5">
            <HarvestThumb id={cart.requestItem} alt={HARVEST_ITEMS[cart.requestItem]?.name ?? "Goods"} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate">Wants {HARVEST_ITEMS[cart.requestItem]?.name ?? "Goods"}</span>
                <span className={`tabular-nums font-semibold ${cartReady ? "text-[var(--forest)]" : ""}`}>
                  {owned}/{cart.requestQty}
                </span>
              </div>
              <div className="mt-1">
                <ProgressBar pct={cartPct} tone={cartReady ? "forest" : "wheat"} />
              </div>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {rewards.map((reward) => (
              <span
                key={reward}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--ink)]/20 bg-[var(--wheat-soft)] px-2 py-0.5 text-[11px] tabular-nums"
              >
                <Gift className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                {reward}
              </span>
            ))}
          </div>
          {cart.tradeQueued && <p className="mt-2 text-[11px] font-semibold text-[var(--forest)]">A farmhand is packing this trade.</p>}
          <button
            type="button"
            className={`${ctaBase} mt-3 bg-[var(--wheat)]`}
            disabled={isVisiting || cart.tradeQueued || owned < cart.requestQty}
            onClick={() => onAction({ type: "queue_merchant_trade" })}
          >
            <Truck className="h-4 w-4" strokeWidth={2.25} aria-hidden />
            Send Farmer to Trade
          </button>
        </article>
      )}

      <h3 className="font-serif-cozy pt-1 text-base">Village Orders</h3>
      {orders.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 px-3 py-3 text-sm text-[var(--ink-soft)]">
          The village slate is quiet. New baskets will be chalked in soon.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2.5">
          {orders.map((order, index) => {
            const ready = orderCanDeliver(state, order, now);
            const expired = !order.completed && order.expiresAt <= now;
            return (
              <li
                key={order.id}
                className={`ink-card animate-pop-in rounded-2xl p-3 ${ready ? "ring-2 ring-[var(--forest-soft)]/60" : ""} ${
                  expired || order.completed ? "opacity-70" : ""
                }`}
                style={{ background: BASKET_WASH[index % BASKET_WASH.length] }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-serif-cozy text-base leading-tight">{order.title}</h3>
                    <p className="text-[11px] text-[var(--ink-soft)]">for {order.requester}</p>
                  </div>
                  <span className="shrink-0 rounded-full border border-[var(--ink)]/20 bg-[var(--cream)] px-2 py-0.5 text-[10px] tabular-nums text-[var(--ink-soft)]">
                    {expired ? "Expired" : order.completed ? "Delivered" : formatRemain(order.expiresAt - now)}
                  </span>
                </div>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {order.items.map((item) => {
                    const have = state.inventory.harvest[item.itemId] ?? 0;
                    const name = HARVEST_ITEMS[item.itemId]?.name ?? "Goods";
                    const enough = have >= item.qty;
                    return (
                      <li
                        key={`${order.id}-${item.itemId}`}
                        className={`inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-xs ${
                          enough
                            ? "border-[var(--forest)] bg-[var(--forest)] text-[var(--cream)]"
                            : "border-[var(--ink)]/25 bg-[var(--cream)] text-[var(--ink)]"
                        }`}
                      >
                        <HarvestThumb id={item.itemId} alt={name} size={20} />
                        <span>{name}</span>
                        <span className="tabular-nums font-semibold">
                          {have}/{item.qty}
                        </span>
                        {enough && <Check className="h-3 w-3" strokeWidth={2.75} aria-hidden />}
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap gap-1">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ink)]/20 bg-[var(--wheat-soft)] px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                      <Coins className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                      {order.rewardCoins} coins
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ink)]/20 bg-[var(--cream)] px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                      {order.rewardReputation} ★
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`${ctaBase} bg-[var(--forest)] text-[var(--cream)]`}
                    disabled={isVisiting || !ready}
                    onClick={() => onAction({ type: "complete_village_order", orderId: order.id })}
                  >
                    Deliver Basket
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function WishesTab({
  state,
  isVisiting,
  onAction,
}: {
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const wishes = state.wishes ?? [];
  if (wishes.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 px-3 py-3 text-sm text-[var(--ink-soft)]">
        The farmhouse slate is blank. Wishes will be chalked here.
      </p>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-2.5">
      {wishes.map((wish) => (
        <WishRow key={wish.id} wish={wish} isVisiting={isVisiting} onAction={onAction} />
      ))}
    </ul>
  );
}

function WishRow({
  wish,
  isVisiting,
  onAction,
}: {
  wish: FarmWish;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const target = Math.max(1, wish.target);
  const pct = Math.max(0, Math.min(100, Math.round((wish.progress / target) * 100)));
  const claimable = wish.completed && !wish.claimed;
  return (
    <li
      className={`ink-card animate-pop-in rounded-2xl p-3 ${
        claimable ? "border-2! border-[var(--wheat)]! bg-[#fff4d6]!" : wish.pinned ? "bg-[#f7f0df]!" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-serif-cozy text-base leading-tight">{wish.title}</h3>
          <p className="pt-0.5 text-[11px] leading-snug text-[var(--ink-soft)]">{wish.description}</p>
        </div>
        <button
          type="button"
          aria-pressed={wish.pinned}
          disabled={isVisiting}
          className={`ink-btn touch-target inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40 ${
            wish.pinned ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)]"
          }`}
          onClick={() => onAction({ type: "pin_wish", wishId: wish.id })}
        >
          <Pin className="h-3 w-3" strokeWidth={2.5} aria-hidden />
          {wish.pinned ? "Pinned" : "Pin"}
        </button>
      </div>
      <div className="mt-2.5">
        <div className="flex items-center justify-between gap-2 pb-1 text-[11px] text-[var(--ink-soft)]">
          <span className="tabular-nums">
            {Math.min(wish.progress, wish.target)}/{wish.target}
            {wish.movedBy ? ` · moved by ${wish.movedBy}` : ""}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ink)]/20 bg-[var(--wheat-soft)] px-2 py-0.5 font-semibold tabular-nums text-[var(--ink)]">
            <Coins className="h-3 w-3" strokeWidth={2.25} aria-hidden />
            {wish.rewardCoins} coins
          </span>
        </div>
        <ProgressBar pct={pct} tone={wish.completed ? "forest" : "wheat"} />
      </div>
      {claimable && (
        <button
          type="button"
          className={`${ctaBase} mt-3 bg-[var(--wheat)] shadow-[0_0_0_3px_rgba(230,168,58,0.25)]`}
          disabled={isVisiting}
          onClick={() => onAction({ type: "claim_wish", wishId: wish.id })}
        >
          <Sparkles className="h-4 w-4" strokeWidth={2.25} aria-hidden />
          Claim Reward
        </button>
      )}
      {wish.claimed && (
        <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--forest)]">
          <Check className="h-3 w-3" strokeWidth={2.75} aria-hidden />
          Reward claimed.
        </p>
      )}
    </li>
  );
}

function scrapbookPages(state: FarmState): ScrapbookEntry[] {
  const owned = new Map((state.scrapbook ?? []).map((entry) => [entry.id, entry]));
  const pages = SCRAPBOOK_CATALOG.map((entry) => owned.get(entry.id) ?? entry);
  for (const entry of state.scrapbook ?? []) {
    if (!SCRAPBOOK_CATALOG.some((catalogEntry) => catalogEntry.id === entry.id)) pages.push(entry);
  }
  return pages;
}

function CultivarScrapbook({ state }: { state: FarmState }) {
  const found = new Set(state.discoveredCultivars ?? []);
  const discovered = CULTIVAR_IDS.filter((id) => found.has(id)).length;
  return (
    <section className="ink-card rounded-2xl bg-[#fff8e8]! p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-[0.16em] text-[#8a6230]">Rare Cultivars Discovered</p>
        <span className="rounded-full border border-[#c5963a] bg-[#f3d48a] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#6a4a12]">
          {discovered}/{CULTIVAR_IDS.length}
        </span>
      </div>
      <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {CULTIVAR_IDS.map((id) => {
          const cultivar = CULTIVAR_CATALOG[id];
          const open = found.has(id);
          return open ? (
            <li
              key={id}
              className="rounded-2xl border-2 border-[#c5963a] bg-[#fff8e8] p-2.5 text-[#6a4a12] shadow-[0_0_16px_rgba(243,212,138,0.85)]"
            >
              <p className="font-serif-cozy text-sm font-semibold leading-tight">✦ {cultivar.name}</p>
              <p className="pt-0.5 text-[11px] leading-snug">
                Grown from {CROP_CATALOG[cultivar.parentCrop].name}
              </p>
            </li>
          ) : (
            <li
              key={id}
              className="rounded-2xl border-2 border-dashed border-[var(--ink)]/25 bg-[var(--parchment-deep)]/50 p-2.5 text-[var(--ink-soft)]"
            >
              <p className="text-sm opacity-75">{cultivar.name}</p>
              <p className="pt-0.5 text-[11px] italic leading-snug">{cultivar.description}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ScrapbookTab({ state }: { state: FarmState }) {
  const pages = scrapbookPages(state);
  const unlocked = pages.filter((entry) => entry.unlockedAt != null);
  return (
    <div className="flex flex-col gap-3">
      <CultivarScrapbook state={state} />
      <div className="ink-card rounded-2xl bg-[#f8efd0]! p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#8a6230]">Cozy passive bonuses</p>
          <span className="rounded-full border border-[#c5963a] bg-[#fff8e8] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#6a4a12]">
            {unlocked.length}/{pages.length} keepsakes
          </span>
        </div>
        {unlocked.length === 0 ? (
          <p className="pt-1 text-sm text-[var(--ink-soft)]">No keepsakes open yet. The meadow is still keeping its secrets.</p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {unlocked.map((entry) => (
              <li
                key={entry.id}
                className="inline-flex items-center gap-1 rounded-full border border-[#c5963a] bg-[#f3d48a] px-2.5 py-0.5 text-[11px] font-semibold text-[#6a4a12]"
              >
                <Sparkles className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                {entry.passiveLabel}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="px-1 text-[10px] uppercase tracking-[0.16em] text-[var(--ink-soft)]">Keepsakes & wildlife field sketches</p>
      <p className="px-1 text-[11px] leading-snug text-[var(--ink-soft)]">
        New meadow goods — black truffles, goat milk, large goose eggs — can settle into these pages too.
      </p>
      <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {pages.map((entry) => {
          const open = entry.unlockedAt != null;
          return open ? (
            <li
              key={entry.id}
              className="ink-card animate-pop-in flex gap-2.5 rounded-2xl border-[#c5963a]! bg-[#fff8e8]! p-3 text-[#6a4a12]"
            >
              <span
                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--wheat)] shadow-[0_2px_0_rgba(73,51,43,0.25)]"
                aria-hidden
              >
                <Sparkles className="h-4 w-4 text-[var(--ink)]" strokeWidth={2.25} />
              </span>
              <span className="min-w-0">
                <p className="font-serif-cozy text-sm font-semibold leading-tight">{entry.title}</p>
                <p className="pt-0.5 text-[11px] leading-snug">{entry.description}</p>
                <span className="mt-1.5 inline-flex rounded-full bg-[#f3d48a] px-2 py-0.5 text-[10px] font-semibold">{entry.passiveLabel}</span>
              </span>
            </li>
          ) : (
            <li
              key={entry.id}
              className="flex gap-2.5 rounded-2xl border-2 border-dashed border-[var(--ink)]/25 bg-[var(--parchment-deep)]/50 p-3 text-[var(--ink-soft)]"
            >
              <span
                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-[var(--ink)]/40 bg-[var(--parchment)]"
                aria-hidden
              >
                <Lock className="h-4 w-4 opacity-60" strokeWidth={2.25} />
              </span>
              <span className="min-w-0">
                <p className="text-sm opacity-75">Locked keepsake</p>
                <p className="pt-0.5 text-[11px] italic leading-snug">{entry.description}</p>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function bestRatio(parts: number[]): number {
  const scored = parts.filter((part) => Number.isFinite(part));
  if (scored.length === 0) return 0;
  return Math.max(0, Math.min(100, Math.round(Math.max(...scored) * 100)));
}

function CountyFairTab({
  state,
  isVisiting,
  onAction,
}: {
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const fair = state.countyFair;
  const entries = fair?.entries ?? [];
  const ribbons = fair?.ribbons ?? [];
  const day = state.clock.dayInSeason ?? 1;
  const fairDay = fair?.fairWeekActive === true;
  const slotsLeft = Math.max(0, 3 - entries.length);
  const canHold = day >= 4 || entries.length >= 1;
  const pinnedItems = new Set(entries.filter((entry) => entry.kind === "harvest" && entry.itemId).map((entry) => entry.itemId));
  const pinnedAnimals = new Set(entries.filter((entry) => entry.kind === "animal" && entry.animalId).map((entry) => entry.animalId));
  const topGoods = HARVEST_ITEM_IDS.map((id) => ({
    id,
    name: HARVEST_ITEMS[id].name,
    qty: state.inventory.harvest[id] ?? 0,
  }))
    .filter((good) => good.qty > 0 && !pinnedItems.has(good.id))
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 3);
  const happyAnimals = [...state.animals]
    .filter((animal) => !animal.isBaby && animal.happiness >= 60 && !pinnedAnimals.has(animal.id))
    .sort((a, b) => b.happiness - a.happiness)
    .slice(0, 3);

  const houseTier = state.farmhouseTier ?? computeFarmhouseTier(state);
  const villageTier = state.townTier ?? computeTownTier(state);
  const house = FARMHOUSE_TIERS.find((tier) => tier.tier === houseTier) ?? FARMHOUSE_TIERS[0];
  const nextHouse = FARMHOUSE_TIERS.find((tier) => tier.tier === ((houseTier + 1) as 1 | 2 | 3));
  const village = TOWN_TIERS.find((tier) => tier.tier === villageTier) ?? TOWN_TIERS[0];
  const nextVillage = TOWN_TIERS.find((tier) => tier.tier === ((villageTier + 1) as 0 | 1 | 2 | 3));
  const earned = state.stats?.totalCoinsEarned ?? 0;
  const parcels = state.unlockedParcels.length;
  const ribbonCount = ribbons.length;
  const orders = state.stats?.ordersCompleted ?? 0;
  const housePct =
    houseTier >= 3
      ? 100
      : houseTier === 1
        ? bestRatio([earned / 900, parcels / 2, ribbonCount / 1])
        : bestRatio([earned / 2800, parcels / 3, ribbonCount / 3]);
  const townPct =
    villageTier >= 3
      ? 100
      : villageTier <= 0
        ? bestRatio([orders / 2, ribbonCount / 1, earned / 600])
        : villageTier === 1
          ? bestRatio([orders / 5, ribbonCount / 2, earned / 1800])
          : bestRatio([orders / 9, ribbonCount / 4, earned / 4000]);
  const bonuses = Object.entries(fair?.ribbonBonuses ?? {}).filter((entry): entry is [HarvestItemId, number] => {
    const [id, value] = entry;
    return value > 0 && id in HARVEST_ITEMS;
  });

  return (
    <div className="flex flex-col gap-3">
      <section
        className={`ink-card flex flex-col gap-2 rounded-2xl p-3 ${fairDay ? "bg-[var(--wheat)]!" : ""}`}
      >
        <p className="font-serif-cozy text-base font-semibold">{fairDay ? "County Fair Day!" : "Fair Countdown"}</p>
        <p className="text-xs">
          Day <span className="tabular-nums">{day}</span> of 4
          {fairDay ? " · The grounds are open" : " · Pin a showcase, then hold the fair"}
        </p>
        <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
          Truffles, goat milk, goose eggs, and a prancing Clydesdale all look right at home on the ribbon table.
        </p>
        <button
          type="button"
          className={`${ctaBase} bg-[var(--forest)] text-[var(--cream)]`}
          disabled={isVisiting || !canHold}
          onClick={() => onAction({ type: "hold_fair_now" })}
        >
          <Wheat className="h-4 w-4" strokeWidth={2.25} />
          Hold County Fair Now
        </button>
        {!canHold && <p className="text-[11px] text-[var(--ink-soft)]">Opens on Day 4, or as soon as one entry is pinned.</p>}
      </section>

      <section className="flex flex-col gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">
          Showcase Entries <span className="tabular-nums">({entries.length}/3)</span>
        </p>
        {entries.length === 0 ? (
          <p className="text-xs text-[var(--ink-soft)]">
            Pin up to three warehouse goods or happy animals — truffles, goat milk, and the horse included.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {entries.map((entry) => (
              <li key={entry.id} className="ink-card flex items-center justify-between gap-2 rounded-2xl px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{entry.label}</span>
                  <span className="text-[11px] text-[var(--ink-soft)]">{entry.kind === "animal" ? "Happy animal" : "Warehouse goods"}</span>
                </span>
                <button
                  type="button"
                  className="ink-btn touch-target shrink-0 rounded-full bg-[var(--cream)] px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
                  disabled={isVisiting}
                  onClick={() => onAction({ type: "unpin_fair_entry", entryId: entry.id })}
                >
                  Unpin
                </button>
              </li>
            ))}
          </ul>
        )}
        {slotsLeft > 0 && (
          <div className="flex flex-col gap-1.5">
            {topGoods.map((good) => (
              <button
                key={good.id}
                type="button"
                className="ink-btn touch-target flex items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2 text-left text-xs font-semibold disabled:opacity-40"
                disabled={isVisiting}
                onClick={() => onAction({ type: "pin_fair_entry", kind: "harvest", itemId: good.id })}
              >
                <span className="truncate">Pin {good.name}</span>
                <span className="tabular-nums text-[var(--ink-soft)]">×{good.qty}</span>
              </button>
            ))}
            {happyAnimals.map((animal) => (
              <button
                key={animal.id}
                type="button"
                className="ink-btn touch-target flex items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2 text-left text-xs font-semibold disabled:opacity-40"
                disabled={isVisiting}
                onClick={() => onAction({ type: "pin_fair_entry", kind: "animal", animalId: animal.id })}
              >
                <span className="truncate">Pin {animal.name}</span>
                <span className="tabular-nums text-[var(--ink-soft)]">{Math.round(animal.happiness)} happy</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">Ribbon Wall</p>
        {ribbons.length === 0 && bonuses.length === 0 ? (
          <p className="text-xs text-[var(--ink-soft)]">Blue, red, and white ribbons will hang here.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {ribbons.map((ribbon) => (
              <li key={ribbon.id} className="ink-card flex items-start gap-2 rounded-2xl px-3 py-2">
                <Award
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={2.25}
                  color={ribbon.tier === "blue" ? "#3d6f9a" : ribbon.tier === "red" ? "#b84b3d" : "#8a6230"}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold capitalize">
                    {ribbon.tier} ribbon · {ribbon.entryLabel}
                  </span>
                  <span className="text-[11px] text-[var(--ink-soft)]">
                    {ribbon.category}
                    {ribbon.bonusItemId ? ` · +8% ${HARVEST_ITEMS[ribbon.bonusItemId]?.name ?? "goods"}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {bonuses.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {bonuses.map(([id]) => (
              <span key={id} className="ink-pill rounded-full bg-[#6FAAA0] px-2 py-0.5 text-[10px] font-semibold">
                +8% {HARVEST_ITEMS[id].name}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="ink-card flex flex-col gap-2.5 rounded-2xl p-3">
        <p className="font-serif-cozy text-base font-semibold">Homestead & Village Growth</p>
        <div>
          <p className="text-xs font-semibold">{house?.name ?? "Timber Cottage"}</p>
          <p className="text-[11px] text-[var(--ink-soft)]">
            {nextHouse ? `Next: ${nextHouse.name} · ${nextHouse.requirement}` : "The farmhouse has reached its storybook peak."}
          </p>
          <div className="mt-1.5">
            <ProgressBar pct={housePct} tone="wheat" />
          </div>
        </div>
        <div>
          <p className="text-xs font-semibold">{village?.name ?? "Quiet Country Lane"}</p>
          <p className="text-[11px] text-[var(--ink-soft)]">
            {nextVillage ? `Next: ${nextVillage.name} · ${nextVillage.requirement}` : "The village is a bustling fair town."}
          </p>
          <div className="mt-1.5">
            <ProgressBar pct={townPct} tone="forest" />
          </div>
        </div>
      </section>
    </div>
  );
}

export function JournalModal({ open, state, isVisiting = false, onClose, onAction }: JournalModalProps) {
  const titleId = useId();
  const [tab, setTab] = useState<JournalTab>("orders");

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const now = Date.now();
  const readyOrders = (state.villageOrders ?? []).filter((order) => orderCanDeliver(state, order, now)).length;
  const cart = state.merchantCart && !state.merchantCart.fulfilled ? state.merchantCart : null;
  const cartReady = cart && !cart.tradeQueued && (state.inventory.harvest[cart.requestItem] ?? 0) >= cart.requestQty ? 1 : 0;
  const claimableWishes = (state.wishes ?? []).filter((wish) => wish.completed && !wish.claimed).length;
  const unlockedKeepsakes = scrapbookPages(state).filter((entry) => entry.unlockedAt != null).length;
  const badges: Record<JournalTab, { value: number; alert: boolean }> = {
    orders: { value: readyOrders + cartReady, alert: true },
    wishes: { value: claimableWishes, alert: true },
    scrapbook: { value: unlockedKeepsakes, alert: false },
    fair: { value: state.countyFair?.entries?.length ?? 0, alert: false },
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-[rgba(73,51,43,0.34)] p-0 sm:items-center sm:p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-sheet animate-sheet-in font-ui flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl text-[var(--ink)] sm:max-h-[min(84dvh,46rem)] sm:rounded-3xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden>
          <span className="h-1.5 w-11 rounded-full bg-[var(--ink)]/25" />
        </div>
        <header className="flex items-start justify-between gap-3 px-4 pb-2 pt-2 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#8a6230]">Farmhouse journal</p>
            <h2 id={titleId} className="font-serif-cozy text-xl leading-tight sm:text-2xl">
              Hearth notes
            </h2>
            {isVisiting && <p className="pt-0.5 text-[11px] italic text-[var(--ink-soft)]">Reading a neighbor&apos;s journal — actions are paused.</p>}
          </div>
          <button
            type="button"
            className="ink-btn touch-target flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--cream)]"
            aria-label="Close journal"
            onClick={onClose}
          >
            <X className="h-4.5 w-4.5" strokeWidth={2.5} />
          </button>
        </header>
        <div
          className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto border-b border-[var(--ink)]/15 px-4 pb-2.5 pt-1 sm:px-5"
          role="tablist"
          aria-label="Journal sections"
        >
          {TABS.map((item) => {
            const active = tab === item.id;
            const Icon = item.icon;
            const badge = badges[item.id];
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`ink-btn touch-target inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${
                  active ? "bg-[var(--ink)] text-[var(--parchment)]" : "bg-[var(--cream)]"
                }`}
                onClick={() => setTab(item.id)}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                {item.id === "fair" && state.countyFair?.fairWeekActive && (
                  <span className="relative h-2.5 w-2.5 shrink-0" aria-hidden>
                    <span className="absolute inset-0 rounded-full bg-[var(--wheat)]" />
                    <span className="absolute inset-[3px] rounded-full bg-[#3d6f9a]" />
                  </span>
                )}
                <span className="sm:hidden">{item.short}</span>
                <span className="hidden sm:inline">{item.label}</span>
                {badge.value > 0 && (
                  <span
                    className={`rounded-full px-1.5 text-[10px] leading-4 tabular-nums ${
                      badge.alert ? "bg-[var(--terracotta)] text-[var(--cream)]" : active ? "bg-[var(--parchment)]/25" : "bg-[var(--wheat-soft)]"
                    }`}
                    aria-label={badge.alert ? `${badge.value} ready` : `${badge.value} unlocked`}
                  >
                    {badge.value}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="cozy-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,var(--safe-bottom))] pt-3 sm:px-5 sm:pb-5">
          {tab === "orders" && <OrdersTab state={state} isVisiting={isVisiting} onAction={onAction} />}
          {tab === "wishes" && <WishesTab state={state} isVisiting={isVisiting} onAction={onAction} />}
          {tab === "scrapbook" && <ScrapbookTab state={state} />}
          {tab === "fair" && <CountyFairTab state={state} isVisiting={isVisiting} onAction={onAction} />}
        </div>
      </div>
    </div>
  );
}
