"use client";

import {
  ANIMAL_CATALOG,
  BABY_LABELS,
  CROP_CATALOG,
  FISH_CATALOG,
  FISH_SPECIES_LIST,
  CROP_IDS,
  FENCE_COST,
  GATE_COST,
  HARVEST_ITEM_IDS,
  MACHINERY_CATALOG,
  MACHINERY_IDS,
  PARCEL_CATALOG,
  SPRAY_COST,
} from "@/lib/catalog";
import {
  getTile,
  type AnimalSpecies,
  type CropId,
  type FarmPlan,
  type FarmState,
  type FishSpecies,
  type MachineryId,
  type PlanKind,
  type PlayerAction,
  type StructureInstance,
  type ToolMode,
} from "@/lib/types";
import {
  Bell,
  DoorOpen,
  Droplets,
  Fence,
  Fish,
  Hammer,
  Heart,
  ShoppingBasket,
  Shovel,
  SprayCan,
  Sprout,
  Tractor,
} from "lucide-react";
import { useEffect } from "react";

const SPECIES_SHORT: Record<AnimalSpecies, string> = {
  cow: "Cow",
  sheep: "Sheep",
  chicken: "Hen",
  duck: "Duck",
};

const HOME_TOOLS: Array<{
  mode: ToolMode;
  label: string;
  shortcut: string;
  key: string;
  cost?: string;
  icon: typeof Shovel;
}> = [
  { mode: "till", label: "Field", shortcut: "1", key: "1", icon: Shovel },
  { mode: "plant", label: "Plant", shortcut: "2", key: "2", icon: Sprout },
  { mode: "water", label: "Water", shortcut: "3", key: "3", icon: Droplets },
  { mode: "harvest", label: "Harvest", shortcut: "4", key: "4", icon: ShoppingBasket },
  { mode: "fish", label: "Fish", shortcut: "F", key: "f", icon: Fish },
  { mode: "fence", label: "Fence", shortcut: "5", key: "5", cost: `${FENCE_COST}c`, icon: Fence },
  { mode: "gate", label: "Gate", shortcut: "6", key: "6", cost: `${GATE_COST}c`, icon: DoorOpen },
  { mode: "herd", label: "Herd Bell", shortcut: "7", key: "7", icon: Bell },
  { mode: "spray", label: "Spray", shortcut: "8", key: "8", cost: `${SPRAY_COST}c`, icon: SprayCan },
  { mode: "machinery", label: "Machinery", shortcut: "9", key: "9", icon: Tractor },
  { mode: "demolish", label: "Demolish", shortcut: "0", key: "0", icon: Hammer },
];

const VISITOR_TOOLS: Array<{ mode: ToolMode; label: string; shortcut: string; key: string; icon: typeof Droplets }> = [
  { mode: "water", label: "Water", shortcut: "1", key: "1", icon: Droplets },
  { mode: "herd", label: "Pet", shortcut: "2", key: "2", icon: Heart },
];

export interface HotbarProps {
  state: FarmState;
  toolMode: ToolMode;
  onToolModeChange: (mode: ToolMode) => void;
  selectedCrop: CropId;
  onSelectedCropChange: (crop: CropId) => void;
  selectedFish: FishSpecies;
  onSelectedFishChange: (species: FishSpecies) => void;
  selectedMachinery: MachineryId;
  onSelectedMachineryChange: (machinery: MachineryId) => void;
  hoveredTile: { x: number; z: number } | null;
  isVisiting: boolean;
  shortcutsEnabled: boolean;
  onOpenShop: () => void;
  /** Opens the shop on pond fry and warehouse feed. Falls back to onOpenShop. */
  onOpenSupply?: () => void;
  onAction: (action: PlayerAction) => void;
}

function moistureWord(moisture: number): string {
  if (moisture >= 0.55) return "Moist";
  if (moisture >= 0.3) return "Damp";
  return "Dry";
}

function planLabel(state: FarmState, plan: FarmPlan): string {
  switch (plan.kind as PlanKind) {
    case "till":
      return "Field";
    case "plant":
      return plan.cropId ? CROP_CATALOG[plan.cropId].name : "Plant";
    case "water":
      return "Water";
    case "harvest":
      return "Harvest";
    case "stock_fish":
      return plan.fishSpecies ? FISH_CATALOG[plan.fishSpecies].name : "Fish";
    case "fence":
      return "Fence";
    case "gate":
      return "Gate";
    case "herd":
      return "Herd Bell";
    case "spray":
      return "Spray";
    case "place_machinery":
      return plan.machineryId ? MACHINERY_CATALOG[plan.machineryId].name : "Machinery";
    case "operate_machine":
      return "Tend Machines";
    case "demolish":
      return "Demolish";
    default:
      return "Plan";
  }
}

function describePlan(state: FarmState, plan: FarmPlan): string {
  const farmer = plan.claimedByFarmerId
    ? state.farmers.find((candidate) => candidate.id === plan.claimedByFarmerId)
    : undefined;
  const who = farmer ? `${farmer.name} is on the way` : "waiting for farmer";
  return `Planned: ${planLabel(state, plan)} (${who})`;
}

function describeHover(state: FarmState, hovered: { x: number; z: number }): string {
  const tile = getTile(state, hovered.x, hovered.z);
  if (!tile) return "Beyond the meadow";
  if (!state.unlockedParcels.includes(tile.parcelId)) {
    return `${PARCEL_CATALOG[tile.parcelId].name} · Locked meadow`;
  }

  const cx = tile.x + 0.5;
  const cz = tile.z + 0.5;
  let animalDist = 0.78;
  let animal = null as (typeof state.animals)[number] | null;
  for (const candidate of state.animals) {
    const dist = Math.hypot(candidate.x - cx, candidate.z - cz);
    if (dist < animalDist) {
      animalDist = dist;
      animal = candidate;
    }
  }
  if (animal?.isBaby) {
    const grown = Math.round(Math.min(1, Math.max(0, animal.maturity ?? 0)) * 100);
    return `${animal.name} · Baby ${BABY_LABELS[animal.species]} (${grown}% grown)`;
  }
  if (animal) {
    const pen = animal.enclosed ? "Enclosed" : animal.escaped ? "Escaped" : "Roaming";
    let status = "Content";
    if (animal.productReady) {
      if (animal.species === "sheep") status = "Wool Ready!";
      else if (animal.species === "cow") status = "Milk Ready!";
      else if (animal.species === "chicken") status = "Egg Ready!";
      else status = `${ANIMAL_CATALOG[animal.species].productName} Ready!`;
    } else if (animal.escaped) status = "Slipped the pen";
    else if (animal.hunger < 28) status = "Hungry";
    return `${animal.name} (${SPECIES_SHORT[animal.species]}) · ${pen} · ${status}`;
  }

  const plan = state.plans.find((candidate) => candidate.x === tile.x && candidate.z === tile.z);
  if (plan) return describePlan(state, plan);

  if (tile.crop) {
    const crop = CROP_CATALOG[tile.crop.id];
    const ripe = tile.crop.growth >= 0.999;
    const growth = ripe ? "Ripe" : `${Math.round(tile.crop.growth * 100)}% grown`;
    const pest =
      tile.pest?.type === "crow" ? "Crow" : tile.pest?.type === "aphids" ? "Aphids" : tile.pest ? "Slugs" : "";
    const extras = [tile.crop.nibbled ? "Nibbled" : "", pest].filter(Boolean);
    return [`${crop.name} · ${growth} · ${moistureWord(tile.moisture)}`, ...extras].join(" · ");
  }

  if (tile.pest) {
    const label = tile.pest.type === "crow" ? "Crow" : tile.pest.type === "aphids" ? "Aphids" : "Slugs";
    return `${label} · Pestering this patch`;
  }

  const structure = tile.structure;
  if (structure?.type === "fence") return structure.damaged ? "Damaged Fence · Needs a repair" : "Wooden Fence";
  if (structure?.type === "gate") return structure.isOpen ? "Wooden Gate · Open" : "Wooden Gate · Closed";
  if (structure?.type === "barn") return "Timber Barn";
  if (structure?.type === "coop") return "Hen Coop";
  if (structure?.type === "wild_tree") return "Wild Tree";
  if (structure?.type === "rock") return "Field Stone";
  if (structure && structure.type in MACHINERY_CATALOG) {
    return machineReadout(state, structure);
  }

  if (state.enclosure.openGaps.some((gap) => gap.x === tile.x && gap.z === tile.z)) {
    return "Fence Gap · The herd can slip out";
  }

  if (tile.fish) {
    const fish = FISH_CATALOG[tile.fish.species];
    if (tile.fish.growth >= 1) return `${fish.name} · Ready to net!`;
    const grown = Math.round(tile.fish.growth * 100);
    const fed = tile.fish.fedBoost >= 0.25 ? "Fed" : "Hungry";
    return `${fish.name} · ${grown}% grown · ${fed}`;
  }

  if (tile.ground === "water") return "Pond Water · Stock fish fry here";
  if (tile.ground === "soil") return "Tilled Soil";
  if (tile.ground === "path") return "Dirt Path";
  if (tile.ground === "meadow_flower") return "Wildflowers";
  return "Meadow Grass";
}

function storedGoods(state: FarmState): number {
  let total = 0;
  for (const id of HARVEST_ITEM_IDS) total += state.inventory.harvest[id] ?? 0;
  return total;
}

function machineReadout(state: FarmState, structure: StructureInstance): string {
  const machineryId = structure.type as MachineryId;
  const name = MACHINERY_CATALOG[machineryId].name;
  const active = (structure.activeUntil ?? 0) > Date.now();
  switch (structure.type) {
    case "warehouse":
      return `${name} · ${storedGoods(state)} goods · ${state.inventory.feed ?? 0} feed`;
    case "trough":
      return `${name} · ${Math.round((structure.feedLevel ?? 0) * 100)}% full · Click to refill`;
    case "windmill":
      return `${name} · ${active ? "Active milling" : "Idle"} · Click to operate`;
    case "sprinkler":
      return `${name} · ${Math.round((structure.charge ?? 0.5) * 100)}% pressure${active ? " · Boosted" : ""} · Click to operate`;
    case "tractor":
      return `${name} · ${state.farmers.some((farmer) => farmer.ridingTractor) ? "In the field" : "Parked"} · Click to operate`;
    case "lantern":
      return `${name} · ${active ? "Lit" : "Unlit"} · Click to operate`;
    default:
      return `${name} · ${active ? "Tended" : "Needs a farmer"} · Click to operate`;
  }
}

function crewLine(state: FarmState): string {
  return state.farmers
    .map((farmer) => `${farmer.name}: ${farmer.status?.trim() || "Tending the farm"}`)
    .join(" · ");
}

export function Hotbar({
  state,
  toolMode,
  onToolModeChange,
  selectedCrop,
  onSelectedCropChange,
  selectedFish,
  onSelectedFishChange,
  selectedMachinery,
  onSelectedMachineryChange,
  hoveredTile,
  isVisiting,
  shortcutsEnabled,
  onOpenShop,
  onOpenSupply,
  onAction,
}: HotbarProps) {
  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)
      ) {
        return;
      }
      const tools = isVisiting ? VISITOR_TOOLS : HOME_TOOLS;
      const match = tools.find((tool) => tool.key === event.key);
      if (!match) return;
      event.preventDefault();
      onToolModeChange(toolMode === match.mode ? "none" : match.mode);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isVisiting, onToolModeChange, shortcutsEnabled, toolMode]);

  const hoverText = hoveredTile ? describeHover(state, hoveredTile) : null;
  const hint = isVisiting
    ? "Water a thirsty crop · Pet an animal · Or click nothing and watch the stroll · Right-drag or WASD to pan · Scroll to zoom"
    : "Click/Drag to plan · Right-click or Esc to deselect · Right-drag or WASD to pan · Scroll to zoom";
  const ownedMachines = MACHINERY_IDS.filter((id) => state.inventory.machinery[id] > 0);
  const selectedSeed = CROP_CATALOG[selectedCrop];
  const selectedFry = FISH_CATALOG[selectedFish];
  const openSupply = onOpenSupply ?? onOpenShop;
  const crew = state.farmers.length > 0 ? crewLine(state) : "";
  const planCount = state.plans.length;

  return (
    <div
      className="pointer-events-auto relative mx-auto flex w-fit max-w-[96vw] flex-col items-center gap-1 pb-3"
      onWheel={(event) => event.stopPropagation()}
    >
      {crew && (
        <div
          className="flex max-w-[min(52rem,94vw)] flex-wrap items-center justify-center gap-1.5 rounded-full border-2 border-[var(--ink)] bg-[var(--wheat)] px-3 py-1 text-center text-[11px] leading-snug text-[var(--ink)] shadow-[0_2px_0_rgba(73,51,43,0.3)]"
          title={crew}
        >
          <span>{crew}</span>
          {!isVisiting && planCount > 0 && (
            <>
              <span className="rounded-full bg-[var(--forest)] px-2 py-0.5 text-[10px] text-[var(--cream)]">
                {planCount === 1 ? "1 plan queued" : `${planCount} plans queued`}
              </span>
              <button
                type="button"
                className="ink-btn rounded-full bg-[var(--cream)] px-2 py-0.5 text-[10px] leading-none"
                onClick={() => onAction({ type: "clear_all_plans" })}
              >
                Clear
              </button>
            </>
          )}
        </div>
      )}
      {hoverText && (
        <div className="ink-panel max-w-[92vw] truncate rounded-full px-3 py-1 text-xs">{hoverText}</div>
      )}
      <p className="max-w-[92vw] truncate text-center text-[11px] text-[var(--ink-soft)]">{hint}</p>

      {!isVisiting && toolMode === "plant" && (
        <div className="ink-panel cozy-scroll flex max-w-[94vw] items-center gap-1 overflow-x-auto rounded-2xl px-2 py-1.5">
          {CROP_IDS.map((id) => {
            const crop = CROP_CATALOG[id];
            const owned = state.inventory.seeds[id] ?? 0;
            const active = selectedCrop === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectedCropChange(id)}
                className={`ink-btn flex shrink-0 flex-col rounded-xl px-2 py-1 text-left text-[10px] ${
                  active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)]"
                }`}
                title={crop.description}
              >
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full border border-[var(--ink)]" style={{ background: crop.accentColor }} />
                  {crop.name}
                </span>
                <span className={active ? "text-[var(--parchment)]" : "text-[var(--ink-soft)]"}>
                  {owned} owned · {crop.seedCost}c
                </span>
              </button>
            );
          })}
          <button type="button" className="ink-btn shrink-0 rounded-xl bg-[var(--wheat)] px-2 py-1 text-[10px]" onClick={onOpenShop}>
            {state.inventory.seeds[selectedCrop] > 0
              ? `${selectedSeed.name} selected`
              : `Buy ${selectedSeed.name} in the Shop · ${selectedSeed.seedCost}c`}
          </button>
        </div>
      )}

      {!isVisiting && toolMode === "fish" && (
        <div className="ink-panel cozy-scroll flex max-w-[94vw] items-center gap-1 overflow-x-auto rounded-2xl px-2 py-1.5">
          {FISH_SPECIES_LIST.map((species) => {
            const fish = FISH_CATALOG[species];
            const owned = state.inventory.fishFry?.[species] ?? 0;
            const active = selectedFish === species;
            return (
              <button
                key={species}
                type="button"
                onClick={() => onSelectedFishChange(species)}
                className={`ink-btn flex shrink-0 flex-col rounded-xl px-2 py-1 text-left text-[10px] ${
                  active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)]"
                }`}
                title={fish.description}
              >
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full border border-[var(--ink)]" style={{ background: fish.accentColor }} />
                  {fish.name}
                </span>
                <span className={active ? "text-[var(--parchment)]" : "text-[var(--ink-soft)]"}>
                  {owned} fry · {fish.fryCost}c
                </span>
              </button>
            );
          })}
          <button type="button" className="ink-btn shrink-0 rounded-xl bg-[var(--wheat)] px-2 py-1 text-[10px]" onClick={openSupply}>
            {(state.inventory.fishFry?.[selectedFish] ?? 0) > 0
              ? `${selectedFry.name} selected`
              : `Buy ${selectedFry.name} fry in the Shop · ${selectedFry.fryCost}c`}
          </button>
        </div>
      )}

      {!isVisiting && toolMode === "machinery" && (
        <div className="ink-panel cozy-scroll flex max-w-[94vw] items-center gap-1 overflow-x-auto rounded-2xl px-2 py-1.5">
          {ownedMachines.length === 0 && (
            <button type="button" className="ink-btn rounded-xl bg-[var(--wheat)] px-2 py-1 text-[10px]" onClick={onOpenShop}>
              Buy machinery in the Shop
            </button>
          )}
          {ownedMachines.map((id) => {
            const item = MACHINERY_CATALOG[id];
            const active = selectedMachinery === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectedMachineryChange(id)}
                className={`ink-btn shrink-0 rounded-xl px-2 py-1 text-[10px] ${
                  active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)]"
                }`}
              >
                {item.name} · {state.inventory.machinery[id]}
              </button>
            );
          })}
        </div>
      )}

      <div className="ink-panel cozy-scroll flex max-w-full gap-1 overflow-x-auto rounded-2xl p-1.5">
        {(isVisiting ? VISITOR_TOOLS : HOME_TOOLS).map((tool) => {
          const Icon = tool.icon;
          const active = toolMode === tool.mode;
          const cost = "cost" in tool ? tool.cost : undefined;
          const demolishing = active && tool.mode === "demolish";
          return (
            <button
              key={tool.mode}
              type="button"
              aria-pressed={active}
              title={active ? `${tool.label} · click to deselect` : tool.label}
              onClick={() => onToolModeChange(active ? "none" : tool.mode)}
              className={`ink-btn flex min-w-[3.4rem] flex-col items-center rounded-xl px-2 py-1 text-[10px] leading-tight ${
                demolishing
                  ? "bg-[var(--terracotta)] text-[var(--cream)]"
                  : active
                    ? "bg-[var(--forest)] text-[var(--cream)]"
                    : "bg-[var(--cream)] text-[var(--ink)]"
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={2.25} />
              <span>{tool.label}</span>
              <span className={active ? "text-[var(--parchment)]" : "text-[var(--ink-soft)]"}>
                {tool.shortcut}
                {cost ? ` · ${cost}` : ""}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
