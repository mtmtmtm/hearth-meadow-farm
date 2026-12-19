"use client";

import { HARVEST_ITEM_IDS, HARVEST_ITEMS } from "@/lib/catalog";
import type { FarmState, HarvestItemId, PlayerAction } from "@/lib/types";
import {
  COLD_STORAGE_TIERS,
  computeSpecializationForFarm,
  computeTownQuoteForFarm,
  ensureVillageState,
  getColdStorageSummary,
  REGIONAL_TOWNS,
  SPECIALIZATION_CATALOG,
  SPECIALIZATION_ORDER,
  toVillagePlayerAction,
  VILLAGE_BUILDING_IDS,
  VILLAGE_BUILDINGS,
  VILLAGER_CATALOG,
  VILLAGER_IDS,
  villagerLoyaltyTier,
  type NegotiationStance,
  type RegionalTownId,
  type SpecializationId,
  type VillageAction,
} from "@/sim/village";
import { REGIONAL_TOWN_IDS } from "@/sim/villageEconomy";
import {
  Building2,
  Coins,
  Compass,
  FileSignature,
  Gift,
  Globe,
  Heart,
  RefreshCw,
  Snowflake,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { CoopHubSection } from "./CoopHubSection";

export interface VillagePanelProps {
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}

type VillageTab = "village" | "economy" | "contracts" | "identity" | "coop";

const SUB_TABS: Array<{ id: VillageTab; label: string; icon: LucideIcon }> = [
  { id: "village", label: "Village", icon: Building2 },
  { id: "economy", label: "Economy", icon: Truck },
  { id: "contracts", label: "Contracts", icon: FileSignature },
  { id: "identity", label: "Identity", icon: Compass },
  { id: "coop", label: "Co-op", icon: Globe },
];

const btnBase =
  "ink-btn touch-target inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums disabled:cursor-not-allowed disabled:opacity-40";
const btnCream = `${btnBase} bg-[var(--cream)] text-[var(--ink)]`;
const btnWheat = `${btnBase} bg-[var(--wheat)] text-[var(--ink)]`;
const btnForest = `${btnBase} bg-[var(--forest)] text-[var(--cream)]`;
const fieldCls =
  "select-text min-h-10 rounded-xl border-2 border-[var(--ink)]/50 bg-[var(--cream)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--forest)]";

function Bar({ pct, tone = "wheat" }: { pct: number; tone?: "wheat" | "forest" | "jade" }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const fill =
    tone === "forest" ? "bg-[var(--forest-soft)]" : tone === "jade" ? "bg-[var(--jade)]" : "bg-[var(--wheat)]";
  return (
    <div className="h-2 overflow-hidden rounded-full border border-[var(--ink)]/20 bg-[var(--parchment-deep)]">
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function VillagePanel({ state, isVisiting, onAction }: VillagePanelProps) {
  const [tab, setTab] = useState<VillageTab>("village");
  const village = ensureVillageState(state);
  const specProfile = computeSpecializationForFarm(state);
  const coldSummary = getColdStorageSummary(village.economy.coldStorage);

  // Inventory records are mutated in place between HUD refreshes.
  const ownedHarvest = HARVEST_ITEM_IDS.filter((id) => (state.inventory.harvest[id] ?? 0) > 0);
  const coldItems = HARVEST_ITEM_IDS.filter((id) => (village.economy.coldStorage.items[id] ?? 0) > 0);

  // Economy shipping selectors
  const [shipTown, setShipTown] = useState<RegionalTownId>("riverport");
  const [shipFromCold, setShipFromCold] = useState(false);
  const [shipItem, setShipItem] = useState<HarvestItemId>(ownedHarvest[0] ?? "wheat");
  const [shipQty, setShipQty] = useState(4);

  // Cold storage selectors
  const [coldItem, setColdItem] = useState<HarvestItemId>(ownedHarvest[0] ?? "turnip");
  const [coldQty, setColdQty] = useState(4);

  // Villager gift selector
  const [giftItem, setGiftItem] = useState<HarvestItemId>(ownedHarvest[0] ?? "turnip");

  const dispatch = (command: VillageAction) => {
    onAction(toVillagePlayerAction(command));
  };

  const activeShipList = shipFromCold ? coldItems : ownedHarvest;
  const effectiveShipItem: HarvestItemId = activeShipList.includes(shipItem)
    ? shipItem
    : (activeShipList[0] ?? "wheat");
  const maxShipQty = shipFromCold
    ? (village.economy.coldStorage.items[effectiveShipItem] ?? 0)
    : (state.inventory.harvest[effectiveShipItem] ?? 0);
  const clampedShipQty = Math.max(1, Math.min(Math.max(1, maxShipQty), shipQty));
  const shipQuote = computeTownQuoteForFarm(state, shipTown, effectiveShipItem, clampedShipQty);

  const activeContracts = village.economy.contracts.filter((c) => c.status === "active");
  const openContracts = village.economy.contracts.filter((c) => c.status === "offer");

  return (
    <div className="space-y-4">
      {/* Header Identity & Tourism Strip */}
      <section className="ink-card rounded-2xl bg-[var(--wheat-soft)]/60! p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8a6230]">
              Living Village &amp; Regional Trade
            </p>
            <h3 className="font-serif-cozy text-lg leading-tight">{specProfile.identityTitle}</h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="ink-pill rounded-full bg-[var(--cream)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums">
              Tourism {village.tourismFlow}/100
            </span>
            <span className="ink-pill rounded-full bg-[var(--cream)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums">
              {village.touristsVisited} visitors · {village.touristCoinsEarned}c
            </span>
          </div>
        </div>
        {village.economy.shortageItems.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-semibold text-[var(--terracotta)]">Seasonal Shortages (+26%):</span>
            {village.economy.shortageItems.map((id) => (
              <span
                key={id}
                className="rounded-full border border-[var(--terracotta)]/45 bg-[var(--terracotta-soft)] px-2 py-0.5 font-semibold text-[var(--ink)]"
              >
                {HARVEST_ITEMS[id]?.name ?? id}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Secondary Sub-tabs */}
      <nav className="grid grid-cols-3 gap-1.5 sm:grid-cols-5" role="tablist" aria-label="Village & regional sections">
        {SUB_TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`ink-btn touch-target flex min-h-10 items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold ${
                active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* ==================== TAB 1: VILLAGE & VILLAGERS ==================== */}
      {tab === "village" && (
        <div className="space-y-5">
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="font-serif-cozy text-base font-semibold leading-tight">Growing Village Landmarks</h4>
              <span className="text-[11px] text-[var(--ink-soft)]">Regular deliveries grow each building from Tier 0 → 3</span>
            </div>
            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {VILLAGE_BUILDING_IDS.map((bId) => {
                const def = VILLAGE_BUILDINGS[bId];
                const prog = village.buildings[bId];
                const nextThreshold =
                  prog.tier === 0
                    ? def.tierThresholds[0]
                    : prog.tier === 1
                      ? def.tierThresholds[1]
                      : def.tierThresholds[2];
                const score = prog.deliveries + Math.floor(prog.streakDays * 1.5);
                const pct = prog.tier >= 3 ? 100 : Math.min(100, Math.round((score / Math.max(1, nextThreshold)) * 100));
                const deliverable = def.acceptedItems.find((id) => (state.inventory.harvest[id] ?? 0) > 0);
                const availQty = deliverable ? (state.inventory.harvest[deliverable] ?? 0) : 0;
                const sendQty = Math.min(availQty, 3);

                return (
                  <li
                    key={bId}
                    className="ink-card flex flex-col gap-2 rounded-2xl p-3"
                    style={{ boxShadow: `inset 4px 0 0 ${def.accentColor}, 0 2px 0 rgba(73,51,43,0.14)` }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-serif-cozy text-sm font-semibold leading-tight">{def.name}</p>
                        <p className="text-[11px] font-semibold text-[var(--forest)]">
                          Tier {prog.tier} · {def.tierTitles[prog.tier]}
                        </p>
                      </div>
                      <span className="rounded-full border border-[var(--ink)]/20 bg-[var(--parchment)] px-2 py-0.5 text-[10px] font-semibold tabular-nums">
                        {prog.deliveries} delivered
                      </span>
                    </div>
                    <p className="text-[11px] leading-snug text-[var(--ink-soft)]">{def.tierPerks[prog.tier]}</p>
                    <Bar pct={pct} tone={prog.tier >= 2 ? "forest" : "wheat"} />
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                      <span className="text-[10px] text-[var(--ink-soft)]">
                        Accepts: {def.acceptedItems.slice(0, 4).map((id) => HARVEST_ITEMS[id].name).join(", ")}
                      </span>
                      {deliverable ? (
                        <button
                          type="button"
                          className={btnForest}
                          disabled={isVisiting || sendQty <= 0}
                          onClick={() =>
                            dispatch({
                              kind: "deliver_to_building",
                              buildingId: bId,
                              itemId: deliverable,
                              qty: sendQty,
                            })
                          }
                        >
                          Deliver {sendQty} {HARVEST_ITEMS[deliverable].name}
                        </button>
                      ) : (
                        <span className="text-[10px] italic text-[var(--ink-soft)]">Harvest matching goods</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Villagers with Memory & Regular Purchases */}
          <section className="space-y-2.5 border-t border-[var(--ink)]/20 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-serif-cozy flex items-center gap-1.5 text-base font-semibold leading-tight">
                  <Users className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                  Villagers, Preferences &amp; Memory
                </h4>
                <p className="text-[11px] text-[var(--ink-soft)]">
                  Villagers remember your deliveries, crave favorites, and make regular porch purchases above your reserve.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                <label className="text-[11px] font-semibold text-[var(--ink-soft)]" htmlFor="pantry-reserve-sel">
                  Keep reserve
                </label>
                <select
                  id="pantry-reserve-sel"
                  className={fieldCls}
                  disabled={isVisiting}
                  value={village.villagerPantryReserve}
                  onChange={(e) => dispatch({ kind: "set_villager_reserve", reserve: Number(e.target.value) })}
                >
                  {[0, 2, 4, 8, 12].map((n) => (
                    <option key={n} value={n}>
                      {n} units
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {ownedHarvest.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--ink)]/15 bg-[var(--parchment-deep)]/60 px-3 py-2 text-xs">
                <Gift className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
                <span className="font-semibold">Quick gift item:</span>
                <select
                  aria-label="Choose gift item for villagers"
                  className={fieldCls}
                  value={ownedHarvest.includes(giftItem) ? giftItem : ownedHarvest[0]}
                  onChange={(e) => setGiftItem(e.target.value as HarvestItemId)}
                >
                  {ownedHarvest.map((id) => (
                    <option key={id} value={id}>
                      {HARVEST_ITEMS[id].name} (×{state.inventory.harvest[id] ?? 0})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {VILLAGER_IDS.map((vId) => {
                const def = VILLAGER_CATALOG[vId];
                const vs = village.villagers[vId];
                const craving = vs.craving;
                const haveCraving = state.inventory.harvest[craving.itemId] ?? 0;
                const canFulfill = haveCraving >= craving.qty;
                const chosenGift = ownedHarvest.includes(giftItem) ? giftItem : ownedHarvest[0];

                return (
                  <li key={vId} className="ink-card flex flex-col gap-2 rounded-2xl p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-serif-cozy text-sm font-semibold leading-tight">{def.name}</p>
                        <p className="text-[11px] text-[var(--ink-soft)]">
                          {def.role} · {villagerLoyaltyTier(vs.trust)}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ink)]/20 bg-[var(--wheat-soft)] px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                        <Heart className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                        {vs.trust}
                      </span>
                    </div>

                    <div className="rounded-xl border border-[var(--ink)]/15 bg-[var(--parchment)] px-2.5 py-2 text-xs">
                      <p className="font-semibold">
                        Craving: {craving.qty} {HARVEST_ITEMS[craving.itemId]?.name} ({haveCraving}/{craving.qty})
                      </p>
                      <p className="pt-0.5 text-[10px] text-[var(--ink-soft)]">
                        Loves: {def.favoriteItems.slice(0, 4).map((id) => HARVEST_ITEMS[id].name).join(", ")}
                      </p>
                      <p className="text-[10px] text-[var(--ink-soft)]">
                        Regular purchases: {vs.totalPurchases} goods ({vs.totalSpent}c)
                      </p>
                    </div>

                    {vs.memory.length > 0 && (
                      <div className="space-y-0.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-soft)]">
                          Recent Memory
                        </p>
                        {vs.memory.slice(0, 2).map((m, i) => (
                          <p key={i} className="text-[11px] leading-snug text-[var(--ink-soft)]">
                            • Day {m.dayCount}: {m.text}
                          </p>
                        ))}
                      </div>
                    )}

                    <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        className={canFulfill ? btnForest : btnCream}
                        disabled={isVisiting || !canFulfill}
                        onClick={() => dispatch({ kind: "fulfill_villager_craving", villagerId: vId })}
                      >
                        Fulfill Craving
                      </button>
                      {chosenGift && (
                        <button
                          type="button"
                          className={btnWheat}
                          disabled={isVisiting}
                          onClick={() => dispatch({ kind: "gift_villager", villagerId: vId, itemId: chosenGift })}
                        >
                          Gift 1
                        </button>
                      )}
                      <button
                        type="button"
                        className="ml-auto rounded-full border border-[var(--ink)]/25 bg-[var(--cream)] px-2.5 py-1 text-[10px] font-semibold disabled:opacity-40"
                        disabled={isVisiting}
                        onClick={() =>
                          dispatch({
                            kind: "toggle_villager_autobuy",
                            villagerId: vId,
                            enabled: !vs.autoBuyEnabled,
                          })
                        }
                      >
                        Auto-buy: {vs.autoBuyEnabled ? "On" : "Off"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}

      {/* ==================== TAB 2: REGIONAL ECONOMY ==================== */}
      {tab === "economy" && (
        <div className="space-y-4">
          {/* Regional Towns & Transport Shipping */}
          <section className="ink-card rounded-2xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-serif-cozy flex items-center gap-1.5 text-base font-semibold leading-tight">
                  <Truck className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                  Ship to Regional Towns
                </h4>
                <p className="text-[11px] text-[var(--ink-soft)]">
                  Compare distant town premiums against freight costs. Restore Wharf/Rail or mix Industrial to slash freight!
                </p>
              </div>
              {coldItems.length > 0 && (
                <button
                  type="button"
                  className={shipFromCold ? btnForest : btnCream}
                  onClick={() => setShipFromCold((prev) => !prev)}
                >
                  <Snowflake className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                  {shipFromCold ? "Shipping: Cold Vault" : "Shipping: Warehouse"}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {REGIONAL_TOWN_IDS.map((tId) => {
                const town = REGIONAL_TOWNS[tId];
                const active = shipTown === tId;
                return (
                  <button
                    key={tId}
                    type="button"
                    onClick={() => setShipTown(tId)}
                    className={`ink-btn rounded-xl px-2.5 py-2 text-left text-xs ${
                      active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                    }`}
                  >
                    <p className="font-semibold leading-tight">{town.name}</p>
                    <p className={`text-[10px] ${active ? "text-[var(--cream)]/85" : "text-[var(--ink-soft)]"}`}>
                      {town.distanceLabel} · {town.baseFlatTransport}c+{town.transportPerUnit}c/u
                    </p>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-[var(--ink-soft)]">{REGIONAL_TOWNS[shipTown].tagline}</p>

            {activeShipList.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--ink)]/30 bg-[var(--parchment-deep)]/50 px-3 py-2 text-xs text-[var(--ink-soft)]">
                No goods available in {shipFromCold ? "Cold Storage" : "Warehouse"} to ship right now.
              </p>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    aria-label="Goods to ship"
                    className={fieldCls}
                    value={effectiveShipItem}
                    onChange={(e) => setShipItem(e.target.value as HarvestItemId)}
                  >
                    {activeShipList.map((id) => {
                      const count = shipFromCold
                        ? (village.economy.coldStorage.items[id] ?? 0)
                        : (state.inventory.harvest[id] ?? 0);
                      const sat = village.economy.regionalSaturation[id] ?? 0;
                      const tag = village.economy.shortageItems.includes(id)
                        ? " [SHORTAGE!]"
                        : sat >= 0.35
                          ? " [Surplus]"
                          : "";
                      return (
                        <option key={id} value={id}>
                          {HARVEST_ITEMS[id].name} ×{count}
                          {tag}
                        </option>
                      );
                    })}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, maxShipQty)}
                    value={clampedShipQty}
                    onChange={(e) => setShipQty(Math.max(1, Number(e.target.value) || 1))}
                    className={fieldCls}
                    aria-label="Quantity to ship"
                  />
                  <button
                    type="button"
                    className={btnWheat}
                    disabled={isVisiting || maxShipQty <= 0 || shipQuote.netCoins <= 0}
                    onClick={() =>
                      dispatch({
                        kind: "ship_to_town",
                        townId: shipTown,
                        itemId: effectiveShipItem,
                        qty: clampedShipQty,
                        fromColdStorage: shipFromCold,
                      })
                    }
                  >
                    <Coins className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                    Ship · +{Math.max(0, shipQuote.netCoins)}c net
                  </button>
                </div>

                <div className="flex flex-wrap gap-2 rounded-xl border border-[var(--ink)]/15 bg-[var(--parchment)] px-3 py-2 text-[11px]">
                  <span>Gross: <strong>{shipQuote.grossCoins}c</strong></span>
                  <span>
                    Freight: <strong>-{shipQuote.transportCost}c</strong>
                    {shipQuote.transportDiscountPct > 0 ? ` (-${shipQuote.transportDiscountPct}% transit/spec)` : ""}
                  </span>
                  <span>
                    Net: <strong className={shipQuote.netCoins > 0 ? "text-[var(--forest)]" : "text-[var(--terracotta)]"}>{shipQuote.netCoins}c</strong>
                  </span>
                  {shipQuote.isPreferred && <span className="font-semibold text-[var(--forest)]">★ Town favorite</span>}
                  {shipQuote.isShortage && <span className="font-semibold text-[var(--terracotta)]">🔥 Seasonal Shortage</span>}
                </div>
              </div>
            )}
          </section>

          {/* Cold Storage Vault */}
          <section className="ink-card rounded-2xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-serif-cozy flex items-center gap-1.5 text-base font-semibold leading-tight">
                  <Snowflake className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                  Cold Storage · {coldSummary.name}
                </h4>
                <p className="text-[11px] text-[var(--ink-soft)]">
                  {COLD_STORAGE_TIERS[coldSummary.tier].description}
                </p>
              </div>
              {coldSummary.nextTier && (
                <button
                  type="button"
                  className={btnWheat}
                  disabled={isVisiting || state.coins < coldSummary.nextTier.upgradeCost}
                  onClick={() => dispatch({ kind: "upgrade_cold_storage" })}
                >
                  Build {coldSummary.nextTier.name} · {coldSummary.nextTier.upgradeCost}c
                </button>
              )}
            </div>

            {coldSummary.capacity > 0 && (
              <>
                <div className="flex items-center justify-between text-[11px]">
                  <span>Chilled Capacity</span>
                  <span className="font-semibold tabular-nums">
                    {coldSummary.used}/{coldSummary.capacity} goods (+{Math.round(coldSummary.shortageBonus * 100)}% off-season bonus)
                  </span>
                </div>
                <Bar pct={(coldSummary.used / coldSummary.capacity) * 100} tone="jade" />

                {ownedHarvest.length > 0 && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      aria-label="Item to chill"
                      className={fieldCls}
                      value={ownedHarvest.includes(coldItem) ? coldItem : ownedHarvest[0]}
                      onChange={(e) => setColdItem(e.target.value as HarvestItemId)}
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
                      max={99}
                      value={coldQty}
                      onChange={(e) => setColdQty(Math.max(1, Number(e.target.value) || 1))}
                      className={fieldCls}
                    />
                    <button
                      type="button"
                      className={btnForest}
                      disabled={isVisiting || coldSummary.used >= coldSummary.capacity}
                      onClick={() =>
                        dispatch({
                          kind: "store_cold_storage",
                          itemId: ownedHarvest.includes(coldItem) ? coldItem : ownedHarvest[0],
                          qty: Math.min(
                            coldQty,
                            state.inventory.harvest[ownedHarvest.includes(coldItem) ? coldItem : ownedHarvest[0]] ?? 0,
                            coldSummary.capacity - coldSummary.used
                          ),
                        })
                      }
                    >
                      Store in Cold Vault
                    </button>
                  </div>
                )}

                {coldItems.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {coldItems.map((id) => {
                      const qty = village.economy.coldStorage.items[id] ?? 0;
                      return (
                        <li
                          key={id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ink)]/25 bg-[var(--cream)] py-0.5 pl-2.5 pr-1 text-xs"
                        >
                          <span>
                            {HARVEST_ITEMS[id].name} ×{qty}
                          </span>
                          <button
                            type="button"
                            className="rounded-full bg-[var(--parchment-deep)] px-2 py-0.5 text-[10px] font-semibold"
                            disabled={isVisiting}
                            onClick={() => dispatch({ kind: "withdraw_cold_storage", itemId: id, qty })}
                          >
                            Withdraw
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </section>

          {/* Competing Simulated Farms & Market Ticker */}
          <section className="space-y-2">
            <h4 className="font-serif-cozy text-base font-semibold leading-tight">
              Competing Regional Farms &amp; Supply Ticker
            </h4>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {village.economy.competingFarms.map((rival) => (
                <li key={rival.id} className="ink-card rounded-2xl p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold">{rival.name}</p>
                    <span className="rounded-full bg-[var(--parchment-deep)] px-2 py-0.5 text-[10px] font-semibold">
                      {rival.specialtyLabel}
                    </span>
                  </div>
                  <p className="pt-1 text-[11px] text-[var(--ink-soft)]">{rival.statusNote}</p>
                </li>
              ))}
            </ul>
            {village.economy.ticker.length > 0 && (
              <ul className="space-y-1 rounded-2xl border border-[var(--ink)]/15 bg-[var(--parchment-deep)]/50 p-2.5 text-[11px]">
                {village.economy.ticker.slice(0, 5).map((item) => (
                  <li key={item.id} className="flex items-center gap-1.5">
                    {item.tone === "shortage" ? (
                      <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[var(--forest)]" aria-hidden />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5 shrink-0 text-[var(--terracotta)]" aria-hidden />
                    )}
                    <span>
                      <strong>Day {item.dayCount}:</strong> {item.text}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 3: RESTAURANT CONTRACTS & WHOLESALE ==================== */}
      {tab === "contracts" && (
        <div className="space-y-4">
          <section className="space-y-2">
            <h4 className="font-serif-cozy text-base font-semibold leading-tight">
              Active Recurring Contracts ({activeContracts.length}/3)
            </h4>
            {activeContracts.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 bg-[var(--parchment-deep)]/50 px-3 py-3 text-xs text-[var(--ink-soft)]">
                No signed contracts yet. Negotiate and sign a restaurant or wholesale deal below!
              </p>
            ) : (
              <ul className="space-y-2">
                {activeContracts.map((c) => {
                  const have = state.inventory.harvest[c.itemId] ?? 0;
                  const ready = have >= c.qtyPerCycle;
                  const pct = Math.round((c.cyclesCompleted / Math.max(1, c.cyclesTotal)) * 100);
                  return (
                    <li key={c.id} className="ink-card rounded-2xl p-3 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-serif-cozy text-sm font-semibold">
                            {c.clientName}{" "}
                            <span className="rounded-full bg-[var(--parchment-deep)] px-2 py-0.5 text-[10px] uppercase">
                              {c.kind}
                            </span>
                          </p>
                          <p className="text-xs text-[var(--ink-soft)]">
                            Deliver {c.qtyPerCycle} {HARVEST_ITEMS[c.itemId]?.name} @ {c.unitPrice}c each · Cycle{" "}
                            {c.cyclesCompleted}/{c.cyclesTotal} · Bonus +{c.completionBonus}c
                          </p>
                        </div>
                        <span className="text-xs font-semibold tabular-nums">
                          Have {have}/{c.qtyPerCycle}
                        </span>
                      </div>
                      <Bar pct={pct} tone="forest" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          className={btnCream}
                          disabled={isVisiting}
                          onClick={() => dispatch({ kind: "cancel_contract", contractId: c.id })}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className={btnForest}
                          disabled={isVisiting || !ready}
                          onClick={() => dispatch({ kind: "deliver_contract", contractId: c.id })}
                        >
                          Deliver Cycle ({c.qtyPerCycle * c.unitPrice}c+)
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="space-y-2 border-t border-[var(--ink)]/20 pt-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-serif-cozy text-base font-semibold leading-tight">
                Negotiable Restaurant &amp; Wholesale Offers
              </h4>
              <button
                type="button"
                className={btnCream}
                disabled={isVisiting}
                onClick={() => dispatch({ kind: "refresh_contracts" })}
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                New Offers
              </button>
            </div>
            <ul className="space-y-2.5">
              {openContracts.map((c) => (
                <li key={c.id} className="ink-card rounded-2xl p-3 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-serif-cozy text-sm font-semibold">
                        {c.clientName} · {REGIONAL_TOWNS[c.townId].name}
                      </p>
                      <p className="text-xs text-[var(--ink-soft)]">
                        {c.qtyPerCycle} {HARVEST_ITEMS[c.itemId]?.name} × {c.cyclesTotal} cycles @{" "}
                        <strong>{c.unitPrice}c</strong> each · Completion bonus +{c.completionBonus}c
                      </p>
                      {c.negotiationNote && (
                        <p className="pt-0.5 text-[11px] font-semibold text-[var(--forest)]">{c.negotiationNote}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      className={btnForest}
                      disabled={isVisiting || activeContracts.length >= 3}
                      onClick={() => dispatch({ kind: "accept_contract", contractId: c.id })}
                    >
                      Sign Contract
                    </button>
                  </div>
                  {!c.negotiated && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(
                        [
                          { id: "fair", label: "Fair (+8%)" },
                          { id: "premium_quality", label: "Quality Pitch (+16%)" },
                          { id: "bulk_volume", label: "Bulk Wholesale (+qty & rate)" },
                          { id: "firm_push", label: "Firm Push (+22% / risk)" },
                        ] as Array<{ id: NegotiationStance; label: string }>
                      ).map((stance) => (
                        <button
                          key={stance.id}
                          type="button"
                          className="ink-btn rounded-full bg-[var(--wheat-soft)] px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40"
                          disabled={isVisiting}
                          onClick={() =>
                            dispatch({ kind: "negotiate_contract", contractId: c.id, stance: stance.id })
                          }
                        >
                          {stance.label}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* ==================== TAB 4: MIXABLE FARM SPECIALIZATIONS ==================== */}
      {tab === "identity" && (
        <div className="space-y-4">
          <section className="ink-card rounded-2xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8a6230]">Farm Identity</p>
                <h4 className="font-serif-cozy text-lg font-semibold leading-tight">{specProfile.identityTitle}</h4>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {village.specialization.conservationGrantsEarned > 0 && (
                  <span className="rounded-full bg-[var(--jade)]/30 px-2 py-0.5 font-semibold">
                    Grants: {village.specialization.conservationGrantsEarned}c
                  </span>
                )}
                {village.specialization.agritourismIncomeEarned > 0 && (
                  <span className="rounded-full bg-[var(--wheat-soft)] px-2 py-0.5 font-semibold">
                    Hospitality: {village.specialization.agritourismIncomeEarned}c
                  </span>
                )}
              </div>
            </div>
            <p className="text-xs text-[var(--ink-soft)]">
              Mix any Primary Focus (100% power) with a Secondary Specialization (65% power). Your real crops, herds, ponds,
              buildings &amp; wildflowers deepen your affinity bonus up to +25%!
            </p>
            {specProfile.activePerks.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-[var(--ink)]/15 bg-[var(--parchment)] p-2.5 text-xs">
                {specProfile.activePerks.map((perk) => (
                  <li key={perk} className="flex items-start gap-1.5">
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--forest)]" aria-hidden />
                    <span>{perk}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {SPECIALIZATION_ORDER.map((id: SpecializationId) => {
              const def = SPECIALIZATION_CATALOG[id];
              const isPrimary = specProfile.primary === id;
              const isSecondary = specProfile.secondary === id;
              const affinity = specProfile.affinities[id] ?? 0;

              return (
                <li
                  key={id}
                  className={`ink-card flex flex-col gap-2 rounded-2xl p-3 ${
                    isPrimary ? "border-[var(--forest)]! bg-[var(--cream)]!" : ""
                  }`}
                  style={{ boxShadow: `inset 4px 0 0 ${def.accentColor}, 0 2px 0 rgba(73,51,43,0.14)` }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-serif-cozy text-sm font-semibold leading-tight">{def.name}</p>
                      <p className="text-[11px] text-[var(--ink-soft)]">{def.tagline}</p>
                    </div>
                    <span className="shrink-0 rounded-full border border-[var(--ink)]/20 bg-[var(--parchment)] px-2 py-0.5 text-[10px] font-semibold tabular-nums">
                      Affinity {affinity}%
                    </span>
                  </div>
                  <Bar pct={affinity} tone={isPrimary ? "forest" : isSecondary ? "jade" : "wheat"} />
                  <p className="text-[11px] leading-snug text-[var(--ink)]">{def.benefitSummary}</p>
                  <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      className={isPrimary ? btnForest : btnCream}
                      disabled={isVisiting}
                      onClick={() =>
                        dispatch({
                          kind: "set_specialization",
                          primary: isPrimary ? null : id,
                          secondary: specProfile.secondary === id ? null : specProfile.secondary,
                        })
                      }
                    >
                      {isPrimary ? "Primary Active" : "Set Primary"}
                    </button>
                    <button
                      type="button"
                      className={isSecondary ? btnWheat : btnCream}
                      disabled={isVisiting || isPrimary}
                      onClick={() =>
                        dispatch({
                          kind: "set_specialization",
                          primary: specProfile.primary,
                          secondary: isSecondary ? null : id,
                        })
                      }
                    >
                      {isSecondary ? "Secondary Mix" : "Mix Secondary"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* ==================== TAB 5: ASYNC CO-OP EXCHANGE ==================== */}
      {tab === "coop" && <CoopHubSection state={state} isVisiting={isVisiting} onAction={onAction} />}
    </div>
  );
}
