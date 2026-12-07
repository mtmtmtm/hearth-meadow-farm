"use client";

import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  BABY_LABELS,
  CROP_CATALOG,
  CROP_IDS,
  FARMER_ROSTER,
  FEED_BUNDLE_COST,
  FEED_BUNDLE_SIZE,
  FISH_CATALOG,
  FISH_SPECIES_LIST,
  getNextFarmerHireCost,
  HARVEST_ITEMS,
  HARVEST_ITEM_IDS,
  MACHINERY_CATALOG,
  MACHINERY_IDS,
  MAX_FARMERS,
  PARCEL_CATALOG,
} from "@/lib/catalog";
import {
  WORLD_SIZE,
  type AnimalSpecies,
  type CropId,
  type FarmState,
  type FishSpecies,
  type HarvestItemId,
  type ParcelId,
  type PlayerAction,
} from "@/lib/types";
import { X } from "lucide-react";
import { useId, useState } from "react";

export type ShopTab = "market" | "seeds" | "animals" | "machinery" | "expand" | "farmers";

const TABS: Array<{ id: ShopTab; label: string }> = [
  { id: "market", label: "Market / Sell" },
  { id: "seeds", label: "Seeds" },
  { id: "animals", label: "Animals" },
  { id: "machinery", label: "Machinery & Pest Control" },
  { id: "expand", label: "Expand Farm" },
  { id: "farmers", label: "Farmhands" },
];

const EXPAND_ORDER: ParcelId[] = ["duck_creek", "sunny_orchard", "golden_valley", "whispering_pines"];

const FEED_CROPS: CropId[] = ["turnip", "carrot", "wheat", "cabbage"];

export interface ShopModalProps {
  open: boolean;
  state: FarmState;
  onClose: () => void;
  onAction: (action: PlayerAction) => void;
  initialTab?: ShopTab;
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

function Scarf({ color, title }: { color: string; title: string }) {
  return (
    <span
      className="inline-block h-4 w-4 shrink-0 rounded-sm border-2 border-[var(--ink)]"
      style={{ background: color }}
      title={title}
      aria-hidden
    />
  );
}

export function ShopModal({ open, state, onClose, onAction, initialTab }: ShopModalProps) {
  const requested = initialTab ?? "market";
  const [tab, setTab] = useState<ShopTab>(requested);
  const [syncedRequest, setSyncedRequest] = useState(requested);
  if (requested !== syncedRequest) {
    setSyncedRequest(requested);
    setTab(requested);
  }
  const titleId = useId();
  if (!open) return null;

  const featured = HARVEST_ITEMS[state.market.featuredItem];
  const harvestRows = HARVEST_ITEM_IDS.filter((id) => (state.inventory.harvest[id] ?? 0) > 0);
  const cropRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "crop");
  const goodsRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "animal");
  const fishRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "fish");
  const artisanRows = harvestRows.filter((id) => HARVEST_ITEMS[id].kind === "artisan");
  const feedOnHand = state.inventory.feed ?? 0;
  const feedPackCost = FEED_BUNDLE_COST * 4;
  const feedPackSize = FEED_BUNDLE_SIZE * 4;
  const nextFarmer = FARMER_ROSTER[state.farmers.length];
  const hireCost = getNextFarmerHireCost(state.farmers.length);
  const crewFull = hireCost === null || !nextFarmer || state.farmers.length >= MAX_FARMERS;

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
          {tab === "market" && (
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
              <SellGroup title="Pond fish" rows={fishRows} state={state} onAction={onAction} />
              <SellGroup title="Artisan goods" rows={artisanRows} state={state} onAction={onAction} />
              {harvestRows.length === 0 && (
                <p className="text-sm text-[var(--ink-soft)]">The larder is empty. Ripen a crop or collect from the herd.</p>
              )}
              <h3 className="pt-1 text-sm">Raised livestock</h3>
              {state.animals.length === 0 && <p className="text-sm text-[var(--ink-soft)]">No animals in the meadow yet.</p>}
              <ul className="flex flex-col gap-2">
                {state.animals.map((animal) => {
                  const def = ANIMAL_CATALOG[animal.species];
                  const kind = animal.isBaby ? `Baby ${BABY_LABELS[animal.species]}` : def.name;
                  return (
                    <li key={animal.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2">
                      <div>
                        <p className="text-sm">
                          {animal.name} · {kind}
                        </p>
                        <p className="text-[11px] text-[var(--ink-soft)]">
                          Sells for {def.sellPrice}c
                          {animal.isBaby ? " · still growing" : animal.productReady ? ` · ${def.productName} ready` : ""}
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
              <p className="rounded-2xl bg-[var(--parchment-deep)] px-3 py-2 text-sm text-[var(--ink)]">
                Keep 2+ happy adults of the same species in a closed pen—they can give birth to baby animals!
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

              <h3 className="pt-2 text-sm">Pond Fish Fry</h3>
              <p className="text-[11px] text-[var(--ink-soft)]">
                Stock calm water with the Fish tool. Farmers net them when they grow full size and haul the catch to the Warehouse.
              </p>
              {FISH_SPECIES_LIST.map((species: FishSpecies) => {
                const fish = FISH_CATALOG[species];
                const owned = state.inventory.fishFry?.[species] ?? 0;
                return (
                  <article
                    key={species}
                    className="rounded-2xl bg-[var(--cream)] px-3 py-2"
                    style={{ boxShadow: `inset 3px 0 0 ${fish.accentColor}` }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm">{fish.name}</p>
                        <p className="text-[11px] text-[var(--ink-soft)]">
                          {formatGrow(fish.growSeconds)} · sells {fish.sellPrice}c · {owned} fry owned · {fish.fryCost}c
                        </p>
                      </div>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className={btn}
                          disabled={state.coins < fish.fryCost}
                          onClick={() => onAction({ type: "buy_fish_fry", species, quantity: 1 })}
                        >
                          Buy ×1
                        </button>
                        <button
                          type="button"
                          className={btn}
                          disabled={state.coins < fish.fryCost * 3}
                          onClick={() => onAction({ type: "buy_fish_fry", species, quantity: 3 })}
                        >
                          Buy ×3
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}

              <h3 className="pt-2 text-sm">Warehouse Animal & Fish Feed</h3>
              <p className="text-[11px] text-[var(--ink-soft)]">
                {feedOnHand} feed in the Warehouse. Farmers haul sacks to troughs, hungry animals, and pond fish.
              </p>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className={`${btn} bg-[var(--wheat)]`}
                  disabled={state.coins < FEED_BUNDLE_COST}
                  onClick={() => onAction({ type: "buy_feed", quantity: FEED_BUNDLE_SIZE })}
                >
                  Buy {FEED_BUNDLE_SIZE} Feed ({FEED_BUNDLE_COST}c)
                </button>
                <button
                  type="button"
                  className={btn}
                  disabled={state.coins < feedPackCost}
                  onClick={() => onAction({ type: "buy_feed", quantity: feedPackSize })}
                >
                  Buy {feedPackSize} Feed ({feedPackCost}c)
                </button>
              </div>
              <div className="flex flex-col gap-1">
                {FEED_CROPS.map((cropId) => {
                  const owned = state.inventory.harvest[cropId] ?? 0;
                  return (
                    <button
                      key={cropId}
                      type="button"
                      className={btn}
                      disabled={owned < 1}
                      onClick={() => onAction({ type: "craft_feed", cropId })}
                    >
                      Craft 3 Feed from 1 {CROP_CATALOG[cropId].name}
                      {owned > 0 ? ` · ${owned} owned` : ""}
                    </button>
                  );
                })}
              </div>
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
                      <p className="text-sm">
                        {item.name}
                        {id === "warehouse" && (
                          <span className="ml-2 rounded-full bg-[var(--wheat)] px-1.5 py-0.5 text-[10px] text-[var(--ink)]">
                            Harvest drop-off & feed hub
                          </span>
                        )}
                      </p>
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

          {tab === "farmers" && (
            <div className="flex flex-col gap-3">
              <div>
                <h3 className="pb-1 text-sm">Your crew</h3>
                {state.farmers.length === 0 ? (
                  <p className="text-sm text-[var(--ink-soft)]">The meadow is waiting for its first farmhand.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {state.farmers.map((farmer) => (
                      <li key={farmer.id} className="flex items-center gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2">
                        <Scarf color={farmer.accentColor} title={`${farmer.name}'s scarf`} />
                        <div>
                          <p className="text-sm">{farmer.name}</p>
                          <p className="text-[11px] text-[var(--ink-soft)]">{farmer.status?.trim() || "Tending the farm"}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {crewFull ? (
                <p className="rounded-2xl bg-[var(--forest)] px-3 py-2 text-sm text-[var(--cream)]">
                  Full Crew ({MAX_FARMERS}/{MAX_FARMERS})
                </p>
              ) : (
                nextFarmer &&
                hireCost !== null && (
                  <article
                    className="rounded-2xl bg-[var(--cream)] px-3 py-3"
                    style={{ boxShadow: `inset 3px 0 0 ${nextFarmer.accentColor}` }}
                  >
                    <div className="flex items-start gap-2">
                      <Scarf color={nextFarmer.accentColor} title={`${nextFarmer.name}'s scarf`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">{nextFarmer.name}</p>
                        <p className="text-[11px] text-[var(--ink-soft)]">{nextFarmer.bio}</p>
                        <p className="pt-1 text-[11px] text-[var(--ink-soft)]">
                          {hireCost === 0 ? "Ready to start" : `${hireCost.toLocaleString()}c to hire`}
                        </p>
                      </div>
                      <button
                        type="button"
                        className={`${btn} bg-[var(--wheat)] shrink-0`}
                        disabled={state.coins < hireCost}
                        onClick={() => onAction({ type: "hire_farmer" })}
                      >
                        Hire {nextFarmer.name}
                      </button>
                    </div>
                  </article>
                )
              )}
            </div>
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
                  {item.kind === "fish" && (
                    <span className="ml-2 rounded-full bg-[#5E9FA3] px-1.5 py-0.5 text-[10px] text-[var(--cream)]">Fish</span>
                  )}
                  {item.kind === "artisan" && (
                    <span className="ml-2 rounded-full bg-[var(--wheat)] px-1.5 py-0.5 text-[10px] text-[var(--ink)]">Artisan</span>
                  )}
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
