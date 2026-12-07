"use client";

import {
  ANIMAL_CATALOG,
  CROP_CATALOG,
  CROP_IDS,
  FENCE_COST,
  GATE_COST,
  MACHINERY_CATALOG,
  MACHINERY_IDS,
  PARCEL_CATALOG,
  SPRAY_COST,
} from "@/lib/catalog";
import { getTile, type AnimalSpecies, type CropId, type FarmState, type MachineryId, type ToolMode } from "@/lib/types";
import {
  Bell,
  DoorOpen,
  Droplets,
  Fence,
  Footprints,
  Heart,
  MousePointer2,
  ShoppingBasket,
  Shovel,
  SprayCan,
  Sprout,
  Tractor,
  Trash2,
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
  icon: typeof MousePointer2;
}> = [
  { mode: "auto", label: "Smart Work", shortcut: "1", key: "1", icon: MousePointer2 },
  { mode: "till", label: "Hoe", shortcut: "2", key: "2", icon: Shovel },
  { mode: "plant", label: "Seeds", shortcut: "3", key: "3", icon: Sprout },
  { mode: "water", label: "Water", shortcut: "4", key: "4", icon: Droplets },
  { mode: "harvest", label: "Basket", shortcut: "5", key: "5", icon: ShoppingBasket },
  { mode: "fence", label: "Fence", shortcut: "6", key: "6", cost: `${FENCE_COST}c`, icon: Fence },
  { mode: "gate", label: "Gate", shortcut: "7", key: "7", cost: `${GATE_COST}c`, icon: DoorOpen },
  { mode: "herd", label: "Herd Bell", shortcut: "8", key: "8", icon: Bell },
  { mode: "spray", label: "Sprayer", shortcut: "9", key: "9", cost: `${SPRAY_COST}c`, icon: SprayCan },
  { mode: "machinery", label: "Machines", shortcut: "0", key: "0", icon: Tractor },
  { mode: "remove", label: "Clear", shortcut: "⌫", key: "Backspace", icon: Trash2 },
];

const VISITOR_TOOLS: Array<{ mode: ToolMode; label: string; shortcut: string; key: string; icon: typeof Footprints }> = [
  { mode: "auto", label: "Walk / Inspect", shortcut: "1", key: "1", icon: Footprints },
  { mode: "water", label: "Help Water Crops", shortcut: "2", key: "2", icon: Droplets },
  { mode: "herd", label: "Pet Animals", shortcut: "3", key: "3", icon: Heart },
];

export interface HotbarProps {
  state: FarmState;
  toolMode: ToolMode;
  onToolModeChange: (mode: ToolMode) => void;
  selectedCrop: CropId;
  onSelectedCropChange: (crop: CropId) => void;
  selectedMachinery: MachineryId;
  onSelectedMachineryChange: (machinery: MachineryId) => void;
  hoveredTile: { x: number; z: number } | null;
  isVisiting: boolean;
  shortcutsEnabled: boolean;
  onOpenShop: () => void;
  autonomous?: boolean;
  onToggleAutonomous?: () => void;
}

function moistureWord(moisture: number): string {
  if (moisture >= 0.55) return "Moist";
  if (moisture >= 0.3) return "Damp";
  return "Dry";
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
    return MACHINERY_CATALOG[structure.type as MachineryId].name;
  }

  if (state.enclosure.openGaps.some((gap) => gap.x === tile.x && gap.z === tile.z)) {
    return "Fence Gap · The herd can slip out";
  }

  if (tile.ground === "water") return "Creek water";
  if (tile.ground === "soil") return "Tilled Soil";
  if (tile.ground === "path") return "Dirt Path";
  if (tile.ground === "meadow_flower") return "Wildflowers";
  return "Meadow Grass";
}

export function Hotbar({
  state,
  toolMode,
  onToolModeChange,
  selectedCrop,
  onSelectedCropChange,
  selectedMachinery,
  onSelectedMachineryChange,
  hoveredTile,
  isVisiting,
  shortcutsEnabled,
  onOpenShop,
  autonomous = false,
  onToggleAutonomous,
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
      if (event.key.toLowerCase() === "h") {
        if (!onToggleAutonomous) return;
        event.preventDefault();
        onToggleAutonomous();
        return;
      }
      const tools = isVisiting ? VISITOR_TOOLS : HOME_TOOLS;
      const match = tools.find((tool) => tool.key === event.key);
      if (!match) return;
      event.preventDefault();
      onToolModeChange(match.mode);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isVisiting, onToggleAutonomous, onToolModeChange, shortcutsEnabled]);

  const hoverText = hoveredTile ? describeHover(state, hoveredTile) : null;
  const hint = isVisiting
    ? "Wander the meadow · Water a thirsty crop · Pet the animals · H for Hands-Off · Right-drag to pan · Scroll to zoom"
    : "WASD to walk · Space to interact · Click/Drag to auto-work · H for Hands-Off · Right-drag to pan · Scroll to zoom";
  const liveStatus =
    state.player.autonomousStatus?.trim() ||
    (isVisiting ? "Exploring neighbor's farm" : "Looking over the meadow");
  const ownedMachines = MACHINERY_IDS.filter((id) => state.inventory.machinery[id] > 0);
  const selectedSeed = CROP_CATALOG[selectedCrop];

  return (
    <div
      className="pointer-events-auto relative mx-auto flex w-fit max-w-[96vw] flex-col items-center gap-1 pb-3"
      onWheel={(event) => event.stopPropagation()}
    >
      {autonomous && (
        <div className="max-w-[min(44rem,94vw)] rounded-full border-2 border-[var(--ink)] bg-[var(--forest)] px-3 py-1 text-center text-[11px] leading-snug text-[var(--cream)] shadow-[0_2px_0_rgba(73,51,43,0.3)]">
          <span className="mr-1.5 inline-block h-1.5 w-1.5 translate-y-[-1px] animate-pulse rounded-full bg-[var(--wheat)] align-middle" />
          ✦ Auto-farming: {liveStatus} · Press WASD or click Hands-Off to take over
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
          return (
            <button
              key={tool.mode}
              type="button"
              aria-pressed={active}
              title={tool.label}
              onClick={() => onToolModeChange(tool.mode)}
              className={`ink-btn flex min-w-[3.4rem] flex-col items-center rounded-xl px-2 py-1 text-[10px] leading-tight ${
                active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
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
