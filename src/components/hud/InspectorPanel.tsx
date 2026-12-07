"use client";

import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  BABY_LABELS,
  HARVEST_ITEM_IDS,
  HARVEST_ITEMS,
  MACHINERY_CATALOG,
} from "@/lib/catalog";
import {
  getTile,
  type AnimalBehaviorState,
  type AnimalInstance,
  type AnimalSpecies,
  type FarmState,
  type FarmerAgent,
  type MachineryId,
  type PlayerAction,
  type SelectedTarget,
  type StructureInstance,
} from "@/lib/types";
import { X } from "lucide-react";
import type { ReactNode } from "react";

const SPECIES_PILLS: Array<{ id: AnimalSpecies; label: string }> = [
  { id: "cow", label: "Cow" },
  { id: "sheep", label: "Sheep" },
  { id: "chicken", label: "Chicken" },
  { id: "duck", label: "Duck" },
];

const OPERABLE_MACHINES: ReadonlySet<string> = new Set([
  "sprinkler",
  "scarecrow",
  "tractor",
  "windmill",
  "ladybug_box",
  "owl_perch",
  "lantern",
]);

const BEHAVIOR_LABEL: Record<AnimalBehaviorState, string> = {
  grazing: "Grazing",
  wandering: "Wandering",
  napping: "Napping",
  escaping: "Escaped",
  nibbling: "Nibbling",
  huddling: "Huddling",
  splashing: "Splashing",
  following_farmer: "Following Farmer",
};

export interface InspectorPanelProps {
  state: FarmState;
  selectedTarget: SelectedTarget;
  onSelectTarget: (target: SelectedTarget | null) => void;
  carryingAnimalId?: string | null;
  onStartCarryAnimal?: (animalId: string) => void;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
  onOpenShop?: () => void;
  onOpenMarketFeed?: () => void;
}

function Meter({ label, value, tone }: { label: string; value: number; tone: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span>{label}</span>
        <span className="text-[var(--ink-soft)]">{pct}%</span>
      </div>
      <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-[var(--parchment-deep)]">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: tone }} />
      </div>
    </div>
  );
}

function carryLabel(farmer: FarmerAgent): string {
  const carrying = farmer.carrying;
  if (!carrying) return "Hands free";
  if (carrying.kind === "feed") return "Carrying Feed Sack";
  if (carrying.kind === "wheat_to_mill") return "Carrying Wheat -> Windmill";
  const item = HARVEST_ITEMS[carrying.itemId];
  return `Carrying ${carrying.quantity} ${item?.name ?? "Goods"} -> Warehouse`;
}

function behaviorLabel(animal: AnimalInstance): string {
  if (animal.escaped && animal.state !== "following_farmer") return "Escaped";
  return BEHAVIOR_LABEL[animal.state];
}

function FarmerCard({ farmer }: { farmer: FarmerAgent }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 pr-6">
        <span
          className="h-7 w-7 shrink-0 rounded-full border-2 border-[var(--ink)]"
          style={{ background: farmer.accentColor }}
          aria-hidden
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{farmer.name}</p>
          <span className="mt-0.5 inline-flex rounded-full bg-[var(--forest)] px-2 py-0.5 text-[10px] text-[var(--cream)]">
            Farmhand
          </span>
        </div>
      </div>
      <p className="text-xs text-[var(--ink-soft)]">{farmer.status || "Tending the farm"}</p>
      {farmer.ridingTractor && (
        <p className="text-xs font-semibold text-[var(--forest)]">Driving Vintage Tractor</p>
      )}
      <span className="inline-flex w-fit max-w-full rounded-full bg-[var(--wheat)] px-2 py-0.5 text-[10px]">
        {carryLabel(farmer)}
      </span>
    </div>
  );
}

function AnimalCard({
  animal,
  carryingAnimalId,
  isVisiting,
  onAction,
  onStartCarryAnimal,
}: {
  animal: AnimalInstance;
  carryingAnimalId?: string | null;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
  onStartCarryAnimal?: (animalId: string) => void;
}) {
  const def = ANIMAL_CATALOG[animal.species];
  const inside = animal.enclosed && !animal.escaped;
  const carryingThis = carryingAnimalId === animal.id;
  const grown = Math.round((animal.maturity ?? 0) * 100);
  const productPct = Math.round(animal.productProgress * 100);

  return (
    <div className="flex flex-col gap-2">
      <div className="pr-6">
        <p className="text-sm font-semibold">{animal.name}</p>
        <p className="text-[11px] text-[var(--ink-soft)]">{def.name}</p>
        {animal.isBaby && (
          <div className="mt-1">
            <span className="inline-flex rounded-full bg-[var(--wheat)] px-2 py-0.5 text-[10px]">
              Baby {BABY_LABELS[animal.species]} · {grown}% grown
            </span>
            <div className="mt-1">
              <Meter label="Growing up" value={grown} tone={def.accentColor} />
            </div>
          </div>
        )}
      </div>

      <span
        className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[10px] ${
          inside ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--terracotta)] text-[var(--cream)]"
        }`}
      >
        {inside ? "Inside Pen" : "Outside Pen — can escape!"}
      </span>

      <div className="flex flex-col gap-1.5">
        <Meter label="Happiness" value={animal.happiness} tone="#6ea45e" />
        <Meter label="Hunger / Fed" value={animal.hunger} tone="#e6a83a" />
        {!animal.isBaby && (
          <div>
            <Meter
              label={animal.productReady ? "Ready to collect!" : `${def.productName}: ${productPct}%`}
              value={animal.productReady ? 100 : productPct}
              tone={def.accentColor}
            />
          </div>
        )}
      </div>

      <p className="text-xs">{behaviorLabel(animal)}</p>

      {!isVisiting && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            className={`ink-btn rounded-full px-3 py-1.5 text-xs ${
              carryingThis ? "bg-[var(--wheat)] text-[var(--forest)]" : "bg-[var(--forest)] text-[var(--cream)]"
            }`}
            onClick={() => onStartCarryAnimal?.(animal.id)}
          >
            {carryingThis ? "Click inside a pen to drop… (Cancel)" : "Pick Up & Move"}
          </button>
          <div className="flex gap-1.5">
            <button
              type="button"
              className="ink-btn flex-1 rounded-full bg-[var(--cream)] px-2 py-1 text-[11px]"
              onClick={() => onAction({ type: "interact_animal", animalId: animal.id })}
            >
              Pet
            </button>
            <button
              type="button"
              className="ink-btn flex-1 rounded-full bg-[var(--cream)] px-2 py-1 text-[11px]"
              onClick={() => onAction({ type: "sell_animal", animalId: animal.id })}
            >
              Sell
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function scheduleOperate(onAction: (action: PlayerAction) => void, x: number, z: number) {
  onAction({ type: "add_plans", plans: [{ kind: "operate_machine", x, z }] });
}

function MachineStatus({ structure, description }: { structure: StructureInstance; description: string }) {
  const now = Date.now();
  const until = structure.activeUntil ?? 0;
  const active = until > now;
  const seconds = active ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
  const charge = typeof structure.charge === "number" ? Math.round(structure.charge * 100) : null;
  return (
    <div className="flex flex-col gap-2">
      <span
        className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[10px] ${
          active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--parchment-deep)] text-[var(--ink)]"
        }`}
      >
        {active ? `Active / Boosted · ${seconds}s` : "Ready / Idle"}
      </span>
      {charge != null && <Meter label="Charge" value={charge} tone="#6faaa0" />}
      <p className="text-[11px] leading-snug text-[var(--ink-soft)]">{description}</p>
    </div>
  );
}

function BuildingCard({
  state,
  x,
  z,
  isVisiting,
  onAction,
  onOpenShop,
  onOpenMarketFeed,
}: {
  state: FarmState;
  x: number;
  z: number;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
  onOpenShop?: () => void;
  onOpenMarketFeed?: () => void;
}) {
  const tile = getTile(state, x, z);
  const structure = tile?.structure;
  if (!tile || !structure) {
    return <p className="pr-6 text-sm">Nothing built here.</p>;
  }

  if (structure.type === "coop") {
    const radius = MACHINERY_CATALOG.coop.radius;
    const assigned = structure.assignedSpecies ?? [...ANIMAL_SPECIES_LIST];
    const welcomed = new Set(assigned);
    const sheltered = state.animals.filter((animal) => {
      if (!animal.enclosed || animal.escaped || !welcomed.has(animal.species)) return false;
      return Math.hypot(animal.x - (x + 0.5), animal.z - (z + 0.5)) <= radius + 0.75;
    }).length;
    const toggleSpecies = (species: AnimalSpecies) => {
      const current = structure.assignedSpecies ?? [...ANIMAL_SPECIES_LIST];
      const next = current.includes(species) ? current.filter((id) => id !== species) : [...current, species];
      const ordered = ANIMAL_SPECIES_LIST.filter((id) => next.includes(id));
      onAction({ type: "set_coop_species", x, z, species: ordered });
    };
    return (
      <div className="flex flex-col gap-2">
        <div className="pr-6">
          <p className="text-sm font-semibold">Animal House</p>
          <p className="text-[11px] text-[var(--ink-soft)]">
            {sheltered} {sheltered === 1 ? "animal" : "animals"} sheltered nearby
          </p>
        </div>
        <p className="text-[11px] text-[var(--ink-soft)]">Choose which animals belong in this house/pen (multiple allowed)</p>
        <div className="flex flex-wrap gap-1">
          {SPECIES_PILLS.map((pill) => {
            const on = assigned.includes(pill.id);
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={on}
                disabled={isVisiting}
                className={`ink-btn rounded-full px-2 py-0.5 text-[11px] ${
                  on ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
                onClick={() => toggleSpecies(pill.id)}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (structure.type === "warehouse") {
    const stored = HARVEST_ITEM_IDS.map((id) => ({
      id,
      name: HARVEST_ITEMS[id].name,
      qty: state.inventory.harvest[id] ?? 0,
    }))
      .filter((item) => item.qty > 0)
      .sort((a, b) => b.qty - a.qty);
    const total = stored.reduce((sum, item) => sum + item.qty, 0);
    const top = stored.slice(0, 3);
    return (
      <div className="flex flex-col gap-2">
        <div className="pr-6">
          <p className="text-sm font-semibold">Farm Warehouse</p>
          <p className="text-[11px] text-[var(--ink-soft)]">{total} stored goods</p>
          <p className="text-[11px]">Feed sacks: {state.inventory.feed ?? 0}</p>
        </div>
        {top.length > 0 ? (
          <ul className="flex flex-col gap-0.5 text-[11px]">
            {top.map((item) => (
              <li key={item.id}>
                {item.name} · {item.qty}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] text-[var(--ink-soft)]">The shelves are empty.</p>
        )}
        {!isVisiting && (
          <button
            type="button"
            className="ink-btn rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs"
            onClick={() => onOpenMarketFeed?.()}
          >
            Open Market & Feed
          </button>
        )}
      </div>
    );
  }

  if (structure.type === "trough") {
    const fill = Math.round((structure.feedLevel ?? 0) * 100);
    return (
      <div className="flex flex-col gap-2">
        <p className="pr-6 text-sm font-semibold">Hay & Water Trough</p>
        <Meter label={`${fill}% full`} value={fill} tone="#d69e52" />
        {!isVisiting && (
          <button
            type="button"
            className="ink-btn rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs"
            onClick={() => scheduleOperate(onAction, x, z)}
          >
            Send Farmer to Refill
          </button>
        )}
      </div>
    );
  }

  if (structure.type === "barn") {
    return (
      <div className="flex flex-col gap-2">
        <div className="pr-6">
          <p className="text-sm font-semibold">Farmhouse</p>
          <p className="text-[11px]">{state.name}</p>
          <p className="text-[11px] text-[var(--ink-soft)]">
            {state.farmers.length} {state.farmers.length === 1 ? "farmhand" : "farmhands"} · {state.unlockedParcels.length}{" "}
            unlocked {state.unlockedParcels.length === 1 ? "parcel" : "parcels"}
          </p>
        </div>
        {!isVisiting && (
          <button type="button" className="ink-btn rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs" onClick={() => onOpenShop?.()}>
            Open Shop
          </button>
        )}
      </div>
    );
  }

  if (structure.type === "gate") {
    const open = structure.isOpen === true;
    return (
      <div className="flex flex-col gap-2">
        <p className="pr-6 text-sm font-semibold">Gate</p>
        <p className="text-[11px] text-[var(--ink-soft)]">
          {open ? "Open gate — this pen is unsealed and the herd can wander out." : "Closed gate — this pen stays sealed."}
        </p>
        {!isVisiting && (
          <button
            type="button"
            className="ink-btn rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs"
            onClick={() => onAction({ type: "toggle_gate", x, z })}
          >
            {open ? "Close Gate" : "Open Gate"}
          </button>
        )}
      </div>
    );
  }

  if (structure.type === "fence") {
    const damaged = structure.damaged === true;
    return (
      <div className="flex flex-col gap-2">
        <p className="pr-6 text-sm font-semibold">Fence</p>
        <span
          className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[10px] ${
            damaged ? "bg-[var(--terracotta)] text-[var(--cream)]" : "bg-[var(--forest)] text-[var(--cream)]"
          }`}
        >
          {damaged ? "Loosened by storm!" : "Intact"}
        </span>
        {!isVisiting && damaged && (
          <button
            type="button"
            className="ink-btn rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs"
            onClick={() => onAction({ type: "add_plans", plans: [{ kind: "fence", x, z }] })}
          >
            Schedule Repair
          </button>
        )}
      </div>
    );
  }

  if (OPERABLE_MACHINES.has(structure.type) && structure.type in MACHINERY_CATALOG) {
    const def = MACHINERY_CATALOG[structure.type as MachineryId];
    return (
      <div className="flex flex-col gap-2">
        <p className="pr-6 text-sm font-semibold">{def.name}</p>
        <MachineStatus structure={structure} description={def.description} />
        {!isVisiting && (
          <button
            type="button"
            className="ink-btn rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs"
            onClick={() => scheduleOperate(onAction, x, z)}
          >
            Send Farmer to Operate
          </button>
        )}
      </div>
    );
  }

  return <p className="pr-6 text-sm font-semibold capitalize">{structure.type.replace(/_/g, " ")}</p>;
}

export function InspectorPanel({
  state,
  selectedTarget,
  onSelectTarget,
  carryingAnimalId,
  onStartCarryAnimal,
  isVisiting,
  onAction,
  onOpenShop,
  onOpenMarketFeed,
}: InspectorPanelProps) {
  let body: ReactNode = null;
  if (selectedTarget.kind === "farmer") {
    const farmer = state.farmers.find((candidate) => candidate.id === selectedTarget.id);
    body = farmer ? <FarmerCard farmer={farmer} /> : <p className="pr-6 text-sm">That farmhand has headed home.</p>;
  } else if (selectedTarget.kind === "animal") {
    const animal = state.animals.find((candidate) => candidate.id === selectedTarget.id);
    body = animal ? (
      <AnimalCard
        animal={animal}
        carryingAnimalId={carryingAnimalId}
        isVisiting={isVisiting}
        onAction={onAction}
        onStartCarryAnimal={onStartCarryAnimal}
      />
    ) : (
      <p className="pr-6 text-sm">That animal is no longer here.</p>
    );
  } else {
    body = (
      <BuildingCard
        state={state}
        x={selectedTarget.x}
        z={selectedTarget.z}
        isVisiting={isVisiting}
        onAction={onAction}
        onOpenShop={onOpenShop}
        onOpenMarketFeed={onOpenMarketFeed}
      />
    );
  }

  return (
    <aside
      className="pointer-events-auto ink-panel cozy-scroll absolute bottom-28 right-3 z-40 max-h-[min(28rem,calc(100vh-9rem))] w-[min(20rem,calc(100vw-1.5rem))] max-w-xs overflow-y-auto rounded-2xl p-3"
      aria-label="Entity inspector"
    >
      <button
        type="button"
        className="ink-btn absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--cream)]"
        aria-label="Close inspector"
        onClick={() => onSelectTarget(null)}
      >
        <X className="h-3.5 w-3.5" strokeWidth={2.25} />
      </button>
      {body}
    </aside>
  );
}
