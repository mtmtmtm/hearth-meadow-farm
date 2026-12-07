"use client";

import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  CROP_CATALOG,
  CROP_IDS,
  HARVEST_ITEMS,
  HARVEST_ITEM_IDS,
  MACHINERY_CATALOG,
  MACHINERY_IDS,
  PARCEL_CATALOG,
} from "@/lib/catalog";
import {
  WORLD_SIZE,
  type AnimalSpecies,
  type FarmState,
  type HarvestItemId,
  type ParcelId,
  type PlayerAction,
} from "@/lib/types";
import { X } from "lucide-react";
import { useId, useState } from "react";

type ShopTab = "sell" | "seeds" | "animals" | "machinery" | "expand";

const TABS: Array<{ id: ShopTab; label: string }> = [
  { id: "sell", label: "Sell Harvest & Herd" },
  { id: "seeds", label: "Seeds" },
  { id: "animals", label: "Animals" },
  { id: "machinery", label: "Machinery & Pest Control" },
  { id: "expand", label: "Expand Farm" },
];

const EXPAND_ORDER: ParcelId[] = ["duck_creek", "sunny_orchard", "golden_valley", "whispering_pines"];

export interface ShopModalProps {
  open: boolean;
  state: FarmState;
  onClose: () => void;
  onAction: (action: PlayerAction) => void;
}

const btn =
  "ink-btn inline-flex items-center justify-center rounded-full bg-[var(--cream)] px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40";

function formatGrow(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} hr`;
}

function unitPrice(state: FarmState, id: HarvestItemId): number {
  const base = HARVEST_ITEMS[id].basePrice;
  const multiplier = state.market.multipliers[id] ?? 1;
  return Math.max(0, Math.round(base * multiplier));
}

export function ShopModal({ open, state, onClose, onAction }: ShopModalProps) {
  const [tab, setTab] = useState<ShopTab>("sell");
  const titleId = useId();
  if (!open) return null;

  const featured = HARVEST_ITEMS[state.market.featuredItem];
  const harvestRows = HARVEST_ITEM_IDS.filter((id) => (state.inventory.harvest[id] ?? 0) > 0);
  const cropRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "crop");
  const goodsRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "animal");

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[rgba(73,51,43,0.28)] p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-panel flex max-h-[78vh] w-full max-w-xl flex-col rounded-3xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-[rgba(73,51,43,0.15)] px-4 py-3">
          <div>
            <h2 id={titleId} className="text-lg leading-tight">
              Market & Farm Supply
            </h2>
            <p className="text-xs text-[var(--ink-soft)]">Purse · {state.coins.toLocaleString()}c</p>
          </div>
          <button type="button" className={btn} onClick={onClose} aria-label="Close shop">
            <X className="h-3.5 w-3.5" strokeWidth={2.25} />
          </button>
        </header>

        <div className="cozy-scroll flex gap-1 overflow-x-auto px-3 py-2">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`${btn} shrink-0 ${tab === item.id ? "bg-[var(--forest)] text-[var(--cream)]" : ""}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="cozy-scroll flex-1 overflow-y-auto px-4 pb-4">
          {tab === "sell" && (
            <div className="flex flex-col gap-3">
              <div className="rounded-2xl border-2 border-[var(--ink)] bg-[var(--parchment-deep)] px-3 py-2 text-sm">
                Today the market is sweet on <strong>{featured.name}</strong>
                <span className="ml-2 inline-flex rounded-full bg-[var(--terracotta)] px-2 py-0.5 text-[10px] text-[var(--cream)]">
                  1.35×
                </span>
              </div>
              <button
                type="button"
                className={`${btn} bg-[var(--wheat)] self-start`}
                disabled={harvestRows.length === 0}
                onClick={() => onAction({ type: "sell_all_harvest" })}
              >
                Sell All
              </button>
              <SellGroup title="Harvest" rows={cropRows} state={state} onAction={onAction} />
              <SellGroup title="Milk, wool & eggs" rows={goodsRows} state={state} onAction={onAction} />
              {harvestRows.length === 0 && (
                <p className="text-sm text-[var(--ink-soft)]">The larder is empty. Ripen a crop or collect from the herd.</p>
              )}
              <h3 className="pt-1 text-sm">Raised livestock</h3>
              {state.animals.length === 0 && <p className="text-sm text-[var(--ink-soft)]">No animals in the meadow yet.</p>}
              <ul className="flex flex-col gap-2">
                {state.animals.map((animal) => {
                  const def = ANIMAL_CATALOG[animal.species];
                  return (
                    <li key={animal.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2">
                      <div>
                        <p className="text-sm">
                          {animal.name} · {def.name}
                        </p>
                        <p className="text-[11px] text-[var(--ink-soft)]">
                          Sells for {def.sellPrice}c{animal.productReady ? ` · ${def.productName} ready` : ""}
                        </p>
                      </div>
                      <button type="button" className={btn} onClick={() => onAction({ type: "sell_animal", animalId: animal.id })}>
                        Sell
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {tab === "seeds" && (
            <ul className="flex flex-col gap-2">
              {CROP_IDS.map((id) => {
                const crop = CROP_CATALOG[id];
                const owned = state.inventory.seeds[id] ?? 0;
                return (
                  <li key={id} className="rounded-2xl bg-[var(--cream)] px-3 py-2" style={{ boxShadow: `inset 3px 0 0 ${crop.accentColor}` }}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm">
                          {crop.name}
                          {crop.regrows && (
                            <span className="ml-2 rounded-full bg-[var(--jade)] px-1.5 py-0.5 text-[10px] text-[var(--ink)]">Regrows</span>
                          )}
                        </p>
                        <p className="text-[11px] text-[var(--ink-soft)]">
                          {formatGrow(crop.growSeconds)} · owned {owned} · {crop.seedCost}c
                        </p>
                      </div>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className={btn}
                          disabled={state.coins < crop.seedCost}
                          onClick={() => onAction({ type: "buy_seed", cropId: id, quantity: 1 })}
                        >
                          Buy ×1
                        </button>
                        <button
                          type="button"
                          className={btn}
                          disabled={state.coins < crop.seedCost * 5}
                          onClick={() => onAction({ type: "buy_seed", cropId: id, quantity: 5 })}
                        >
                          Buy ×5
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {tab === "animals" && (
            <div className="flex flex-col gap-2">
              <p className="rounded-2xl bg-[var(--parchment-deep)] px-3 py-2 text-sm text-[var(--ink)]">
                Build a closed fence pen before the herd arrives. An open gap and they will wander off.
              </p>
              {ANIMAL_SPECIES_LIST.map((species: AnimalSpecies) => {
                const animal = ANIMAL_CATALOG[species];
                return (
                  <article key={species} className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2">
                    <div>
                      <p className="text-sm">{animal.name}</p>
                      <p className="text-[11px] text-[var(--ink-soft)]">
                        {animal.buyPrice}c · {animal.productName} · {animal.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={`${btn} bg-[var(--wheat)]`}
                      disabled={state.coins < animal.buyPrice}
                      onClick={() =>
                        onAction({
                          type: "buy_animal",
                          species,
                          x: Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(state.player.x))),
                          z: Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(state.player.z))),
                        })
                      }
                    >
                      Buy
                    </button>
                  </article>
                );
              })}
            </div>
          )}

          {tab === "machinery" && (
            <ul className="flex flex-col gap-2">
              {MACHINERY_IDS.map((id) => {
                const item = MACHINERY_CATALOG[id];
                const owned = state.inventory.machinery[id] ?? 0;
                return (
                  <li key={id} className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2">
                    <div>
                      <p className="text-sm">{item.name}</p>
                      <p className="text-[11px] text-[var(--ink-soft)]">
                        {item.cost}c · owned {owned} · {item.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={btn}
                      disabled={state.coins < item.cost}
                      onClick={() => onAction({ type: "buy_machinery", machineryId: id })}
                    >
                      Buy
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {tab === "expand" && (
            <ul className="flex flex-col gap-2">
              {EXPAND_ORDER.map((id) => {
                const parcel = PARCEL_CATALOG[id];
                const unlocked = state.unlockedParcels.includes(id);
                const bonus = Math.round(parcel.growthBonus * 100);
                return (
                  <li key={id} className="rounded-2xl bg-[var(--cream)] px-3 py-2" style={{ boxShadow: `inset 3px 0 0 ${parcel.accentColor}` }}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm">{parcel.name}</p>
                        <p className="text-[11px] text-[var(--ink-soft)]">
                          {parcel.description}
                          {bonus > 0 ? ` Perk: +${bonus}% growth.` : ""}
                        </p>
                      </div>
                      {unlocked ? (
                        <span className="rounded-full bg-[var(--jade)] px-2 py-1 text-[11px]">Unlocked</span>
                      ) : (
                        <button
                          type="button"
                          className={`${btn} bg-[var(--wheat)]`}
                          disabled={state.coins < parcel.cost}
                          onClick={() => onAction({ type: "buy_parcel", parcelId: id })}
                        >
                          Unlock · {parcel.cost}c
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function SellGroup({
  title,
  rows,
  state,
  onAction,
}: {
  title: string;
  rows: HarvestItemId[];
  state: FarmState;
  onAction: (action: PlayerAction) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="pb-1 text-sm">{title}</h3>
      <ul className="flex flex-col gap-2">
        {rows.map((id) => {
          const item = HARVEST_ITEMS[id];
          const count = state.inventory.harvest[id] ?? 0;
          const price = unitPrice(state, id);
          const featured = state.market.featuredItem === id;
          return (
            <li key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2">
              <div>
                <p className="text-sm">
                  {item.name}
                  <span className="text-[var(--ink-soft)]"> · {count}</span>
                  {featured && (
                    <span className="ml-2 rounded-full bg-[var(--terracotta)] px-1.5 py-0.5 text-[10px] text-[var(--cream)]">1.35×</span>
                  )}
                </p>
                <p className="text-[11px] text-[var(--ink-soft)]">{price}c each</p>
              </div>
              <div className="flex gap-1">
                <button type="button" className={btn} onClick={() => onAction({ type: "sell_harvest", itemId: id, quantity: 1 })}>
                  Sell 1
                </button>
                <button
                  type="button"
                  className={btn}
                  onClick={() => onAction({ type: "sell_harvest", itemId: id, quantity: count })}
                >
                  Sell stack
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
