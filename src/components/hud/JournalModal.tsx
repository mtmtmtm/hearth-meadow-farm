"use client";

import { CROP_CATALOG, HARVEST_ITEMS, SCRAPBOOK_CATALOG } from "@/lib/catalog";
import type {
  FarmState,
  FarmWish,
  HarvestItemId,
  PlayerAction,
  ScrapbookEntry,
  VillageOrder,
} from "@/lib/types";
import { getStyleBPreviewUrl } from "@/renderer/styleBPreviews";
import { X } from "lucide-react";
import { useEffect, useId, useState } from "react";

export interface JournalModalProps {
  open: boolean;
  state: FarmState;
  isVisiting?: boolean;
  onClose: () => void;
  onAction: (action: PlayerAction) => void;
}

type JournalTab = "orders" | "wishes" | "scrapbook";

const TABS: Array<{ id: JournalTab; label: string }> = [
  { id: "orders", label: "Orders & Merchant" },
  { id: "wishes", label: "Pinned Wishes" },
  { id: "scrapbook", label: "Pocket Scrapbook" },
];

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

  return (
    <div className="flex flex-col gap-3">
      {cart && (
        <article className="rounded-2xl border-2 border-[var(--ink)] bg-[#f6e2cf] px-3 py-3">
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#8a4638]">Traveling Merchant at the Gate</p>
          <h3 className="pt-0.5 text-base">{cart.traderName}</h3>
          <div className="mt-2 flex items-center gap-2">
            <HarvestThumb id={cart.requestItem} alt={HARVEST_ITEMS[cart.requestItem]?.name ?? "Goods"} />
            <div className="min-w-0 text-sm">
              <p>
                {HARVEST_ITEMS[cart.requestItem]?.name ?? "Goods"} · {owned}/{cart.requestQty}
              </p>
              <p className="text-[11px] text-[var(--ink-soft)]">
                {rewards.join(" · ")} · {formatRemain(cart.departsAt - now)}
              </p>
            </div>
          </div>
          {cart.tradeQueued && <p className="mt-2 text-[11px] text-[var(--forest)]">A farmhand is packing this trade.</p>}
          <button
            type="button"
            className="ink-btn mt-2 rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
            disabled={isVisiting || cart.tradeQueued || owned < cart.requestQty}
            onClick={() => onAction({ type: "queue_merchant_trade" })}
          >
            Send Farmer to Trade
          </button>
        </article>
      )}

      {orders.length === 0 ? (
        <p className="text-sm text-[var(--ink-soft)]">The village slate is quiet. New baskets will be chalked in soon.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {orders.map((order, index) => {
            const ready = orderCanDeliver(state, order, now);
            const expired = !order.completed && order.expiresAt <= now;
            return (
              <li
                key={order.id}
                className="rounded-2xl border border-[var(--ink)]/30 px-3 py-2.5"
                style={{ background: BASKET_WASH[index % BASKET_WASH.length] }}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm">{order.title}</h3>
                  <span className="text-[10px] text-[var(--ink-soft)]">{order.requester}</span>
                </div>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {order.items.map((item) => {
                    const have = state.inventory.harvest[item.itemId] ?? 0;
                    const name = HARVEST_ITEMS[item.itemId]?.name ?? "Goods";
                    return (
                      <li key={`${order.id}-${item.itemId}`} className="flex items-center gap-2 text-xs">
                        <HarvestThumb id={item.itemId} alt={name} size={28} />
                        <span>
                          {name} · {have}/{item.qty}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-[11px] text-[var(--ink-soft)]">
                  {order.rewardCoins} coins · {order.rewardReputation} ★
                  {expired ? " · expired" : order.completed ? " · delivered" : ` · ${formatRemain(order.expiresAt - now)}`}
                </p>
                <button
                  type="button"
                  className="ink-btn mt-2 rounded-full bg-[var(--forest)] px-3 py-1.5 text-xs text-[var(--cream)] disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={isVisiting || !ready}
                  onClick={() => onAction({ type: "complete_village_order", orderId: order.id })}
                >
                  Deliver Basket
                </button>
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
    return <p className="text-sm text-[var(--ink-soft)]">The farmhouse slate is blank. Wishes will be chalked here.</p>;
  }
  return (
    <ul className="flex flex-col gap-2">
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
    <li className="rounded-2xl border border-[var(--ink)]/25 bg-[#f7f0df] px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm">{wish.title}</h3>
          <p className="text-[11px] text-[var(--ink-soft)]">{wish.description}</p>
        </div>
        <button
          type="button"
          aria-pressed={wish.pinned}
          disabled={isVisiting}
          className={`ink-btn shrink-0 rounded-full px-2 py-0.5 text-[10px] ${
            wish.pinned ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)]"
          }`}
          onClick={() => onAction({ type: "pin_wish", wishId: wish.id })}
        >
          {wish.pinned ? "Pinned" : "Pin"}
        </button>
      </div>
      <div className="mt-2">
        <div className="flex items-center justify-between text-[10px] text-[var(--ink-soft)]">
          <span>
            {Math.min(wish.progress, wish.target)}/{wish.target}
            {wish.movedBy ? ` · moved by ${wish.movedBy}` : ""}
          </span>
          <span>{wish.rewardCoins} coins</span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--parchment-deep)]">
          <div className="h-full rounded-full bg-[var(--wheat)]" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {claimable && (
        <button
          type="button"
          className="ink-btn mt-2 rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs disabled:opacity-40"
          disabled={isVisiting}
          onClick={() => onAction({ type: "claim_wish", wishId: wish.id })}
        >
          Claim Reward
        </button>
      )}
      {wish.claimed && <p className="mt-2 text-[11px] text-[var(--forest)]">Reward claimed.</p>}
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

function ScrapbookTab({ state }: { state: FarmState }) {
  const pages = scrapbookPages(state);
  const unlocked = pages.filter((entry) => entry.unlockedAt != null);
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl bg-[#f8efd0] px-3 py-2">
        <p className="text-[10px] uppercase tracking-[0.16em] text-[#8a6230]">Cozy passive bonuses</p>
        {unlocked.length === 0 ? (
          <p className="pt-1 text-sm text-[var(--ink-soft)]">No keepsakes open yet. The meadow is still keeping its secrets.</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-0.5 text-sm text-[#6a4a12]">
            {unlocked.map((entry) => (
              <li key={entry.id}>{entry.passiveLabel}</li>
            ))}
          </ul>
        )}
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {pages.map((entry) => {
          const open = entry.unlockedAt != null;
          return (
            <li
              key={entry.id}
              className={`flex gap-2 rounded-2xl border px-3 py-2 ${
                open ? "border-[#c5963a] bg-[#fff8e8] text-[#6a4a12]" : "border-[var(--ink)]/15 bg-[var(--parchment-deep)]/60 text-[var(--ink-soft)]"
              }`}
            >
              <span
                className={`mt-0.5 h-8 w-8 shrink-0 rounded-full ${open ? "bg-[#e6a83a]" : "bg-[#49332b]/80"}`}
                aria-hidden
              />
              <span className="min-w-0">
                <p className={`text-sm ${open ? "text-[#6a4a12]" : "opacity-70"}`}>{open ? entry.title : "Locked keepsake"}</p>
                <p className={`pt-0.5 text-[11px] leading-snug ${open ? "" : "italic"}`}>{entry.description}</p>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function JournalModal({ open, state, isVisiting = false, onClose, onAction }: JournalModalProps) {
  const titleId = useId();
  const [tab, setTab] = useState<JournalTab>("orders");
  if (!open) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[rgba(73,51,43,0.32)] p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[min(36rem,calc(100vh-2rem))] w-full max-w-lg flex-col rounded-3xl border-2 border-[var(--ink)] bg-[#f4e7cc] px-4 py-4 text-[var(--ink)] shadow-[0_8px_0_rgba(73,51,43,0.18)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#8a6230]">Farmhouse journal</p>
            <h2 id={titleId} className="text-xl leading-tight">
              Hearth notes
            </h2>
          </div>
          <button
            type="button"
            className="ink-btn flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cream)]"
            aria-label="Close journal"
            onClick={onClose}
          >
            <X className="h-4 w-4" strokeWidth={2.25} />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Journal sections">
          {TABS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`ink-btn rounded-full px-3 py-1 text-xs ${
                  active ? "bg-[var(--ink)] text-[var(--parchment)]" : "bg-[var(--cream)]"
                }`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="cozy-scroll mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
          {tab === "orders" && <OrdersTab state={state} isVisiting={isVisiting} onAction={onAction} />}
          {tab === "wishes" && <WishesTab state={state} isVisiting={isVisiting} onAction={onAction} />}
          {tab === "scrapbook" && <ScrapbookTab state={state} />}
        </div>
      </div>
    </div>
  );
}
