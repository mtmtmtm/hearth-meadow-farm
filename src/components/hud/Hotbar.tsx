"use client";

import { connection, LINE_RANGE, logisticsSites, travelSeconds } from "@/sim/logistics";

import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  animalProducesMilk,
  BABY_LABELS,
  BUILDING_IDS,
  CROP_CATALOG,
  CROP_IDS,
  CULTIVAR_CATALOG,
  DIG_POND_COST,
  DITCH_COST,
  EQUIPMENT_IDS,
  FARMER_PAY_PERIOD_MS,
  FENCE_COST,
  FILL_POND_COST,
  FISH_CATALOG,
  FISH_SPECIES_LIST,
  GATE_COST,
  getStructureFootprint,
  HARVEST_ITEM_IDS,
  HEDGEROW_COST,
  MACHINERY_CATALOG,
  PARCEL_CATALOG,
  SPRAY_COST,
  TRACTOR_IMPLEMENTS,
} from "@/lib/catalog";
import {
  getTile,
  resolveStructureAnchor,
  WORLD_SIZE,
  type AnimalSex,
  type AnimalSpecies,
  type HoneyVariety,
  type CropId,
  type FarmPlan,
  type FarmerAgent,
  type FarmState,
  type FarmTile,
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
  Mountain,
  ShoppingBasket,
  Shovel,
  SprayCan,
  Sprout,
  Tractor,
  Trees,
  Users,
  Warehouse,
  Waves,
  X,
} from "lucide-react";
import { FootprintStamp } from "@/components/hud/FootprintStamp";
import { getStyleBPreviewUrl } from "@/renderer/styleBPreviews";
import { useDeviceLayout } from "@/components/hud/useDeviceLayout";
import { animalEmotion, animalEmotionLabel, isAnimalNeglected, type AnimalEmotion } from "@/sim/animals";
import { isDitchFedTile, isParchedBed } from "@/sim/crops";
import { farmerWageBreakdown } from "@/sim/progression";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/** Map mouse-wheel / trackpad input onto horizontal overflow (scrollbar is hidden). */
function useWheelScrollX(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.stopPropagation();
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 1) return;
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (delta === 0) return;
      const next = Math.max(0, Math.min(max, el.scrollLeft + delta));
      if (next === el.scrollLeft) return;
      el.scrollLeft = next;
      event.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref]);
}

/** Edge fades for a horizontally scrolling dock whose scrollbar is hidden. */
function useScrollEdges(ref: RefObject<HTMLElement | null>, watch?: unknown) {
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const next = {
        left: el.scrollLeft > 8,
        right: max - el.scrollLeft > 8,
      };
      setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };
    update();
    const raf = requestAnimationFrame(update);
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    ro?.observe(el);
    for (const child of Array.from(el.children)) ro?.observe(child);
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ro?.disconnect();
      mo.disconnect();
    };
  }, [ref, watch]);
  return edges;
}

const SPECIES_SHORT: Record<AnimalSpecies, string> = {
  cow: "Cow",
  sheep: "Sheep",
  chicken: "Hen",
  duck: "Duck",
  pig: "Pig",
  goat: "Goat",
  horse: "Horse",
  goose: "Goose",
};

/** Old saves omit sex; an odd scaled variant seed reads as male. */
function animalSex(animal: { sex?: AnimalSex; variantSeed: number }): AnimalSex {
  if (animal.sex === "male" || animal.sex === "female") return animal.sex;
  const scaled = Math.abs(Math.trunc(animal.variantSeed * 1_000_000));
  return scaled % 2 === 1 ? "male" : "female";
}

function formatPayRemain(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

function crewPayLine(state: FarmState, farmer: FarmerAgent, now = Date.now()): { line: string; warning: boolean } {
  const { wage, reasons } = farmerWageBreakdown(state, farmer);
  if (wage <= 0) return { line: "No wage — your own hand on the meadow", warning: false };
  const stress = reasons.length > 0 ? ` · ${reasons.join(" · ")}` : "";
  const missed = Math.max(0, Math.floor(farmer.missedPaydays ?? 0));
  const next = farmer.nextPaydayAt;
  const due = typeof next === "number" && next <= now;
  const wait = typeof next === "number" && next > now ? formatPayRemain(next - now) : null;
  if (missed > 0) {
    const times = missed === 1 ? "1 payday" : `${missed} paydays`;
    const when = wait ? ` · next try in ${wait}` : due ? " · payday is due" : "";
    return { line: `Unpaid — missed ${times} · ${wage}c still due${when}${stress}`, warning: true };
  }
  if (due) return { line: `Payday due · ${wage}c${stress}`, warning: true };
  if (wait) return { line: `Next payday in ${wait} · ${wage}c${stress}`, warning: false };
  const every = Math.round(FARMER_PAY_PERIOD_MS / 60_000);
  return { line: `Wage ${wage}c · payday every ${every} min${stress}`, warning: false };
}

function milkBlockedReason(species: AnimalSpecies, sex: AnimalSex): string | null {
  if (sex !== "male" || !animalProducesMilk(species)) return null;
  if (species === "cow") return "Bulls don't give milk";
  if (species === "goat") return "Bucks don't give milk";
  return "Males of this herd don't give milk";
}

const PRODUCT_READY: Partial<Record<AnimalSpecies, string>> = {
  sheep: "Wool Ready!",
  cow: "Milk Ready!",
  chicken: "Egg Ready!",
  duck: "Duck Egg Ready!",
  pig: "Truffle Ready!",
  goat: "Goat Milk Ready!",
  goose: "Goose Egg Ready!",
};

interface ToolButton {
  mode: ToolMode;
  label: string;
  /** Compact face when the full label would overflow a phone dock. */
  short?: string;
  shortcut: string;
  key: string;
  cost?: string;
  icon: typeof Shovel;
}

const TOOL_GROUPS: Array<{ id: string; label: string; tools: ToolButton[] }> = [
  {
    id: "crops",
    label: "Crops",
    tools: [
      { mode: "till", label: "Field", shortcut: "1", key: "1", icon: Shovel },
      { mode: "plant", label: "Plant", shortcut: "2", key: "2", icon: Sprout },
      { mode: "water", label: "Water", shortcut: "3", key: "3", icon: Droplets },
      { mode: "harvest", label: "Harvest", shortcut: "4", key: "4", icon: ShoppingBasket },
    ],
  },
  {
    id: "pond",
    label: "Pond & Herd",
    tools: [
      { mode: "fish", label: "Fish", shortcut: "5", key: "5", icon: Fish },
      { mode: "dig_pond", label: "Dig Pond", short: "Pond", shortcut: "P", key: "p", cost: `${DIG_POND_COST}c`, icon: Waves },
      { mode: "fill_pond", label: "Landfill", short: "Fill", shortcut: "L", key: "l", cost: `${FILL_POND_COST}c`, icon: Mountain },
      { mode: "herd", label: "Herd", shortcut: "6", key: "6", icon: Bell },
      { mode: "spray", label: "Spray", shortcut: "7", key: "7", cost: `${SPRAY_COST}c`, icon: SprayCan },
    ],
  },
  {
    id: "build",
    label: "Build",
    tools: [
      { mode: "fence", label: "Fence", shortcut: "8", key: "8", cost: `${FENCE_COST}c`, icon: Fence },
      { mode: "gate", label: "Gate", shortcut: "9", key: "9", cost: `${GATE_COST}c`, icon: DoorOpen },
      { mode: "ditch", label: "Ditch", shortcut: "D", key: "d", cost: `${DITCH_COST}c`, icon: Waves },
      { mode: "hedgerow", label: "Hedgerow", short: "Hedge", shortcut: "H", key: "h", cost: `${HEDGEROW_COST}c`, icon: Trees },
      { mode: "building", label: "Buildings", short: "Build", shortcut: "B", key: "b", icon: Warehouse },
    ],
  },
  {
    id: "machinery",
    label: "Machinery",
    tools: [{ mode: "machinery", label: "Machinery", short: "Gear", shortcut: "M", key: "m", icon: Tractor }],
  },
  {
    id: "clear",
    label: "Clear",
    tools: [{ mode: "demolish", label: "Demolish", short: "Clear", shortcut: "0", key: "0", icon: Hammer }],
  },
];

const HOME_TOOLS: ToolButton[] = TOOL_GROUPS.flatMap((group) => group.tools);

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
  /** Crop plan painted onto a Field-tool drag. Omitted means Anything. */
  selectedFieldCrop?: CropId | "anything";
  onSelectedFieldCropChange?: (crop: CropId | "anything") => void;
  hoveredTile: { x: number; z: number } | null;
  isVisiting: boolean;
  shortcutsEnabled: boolean;
  onOpenShop: () => void;
  /** Opens the shop on pond fry and warehouse feed. Falls back to onOpenShop. */
  onOpenSupply?: () => void;
  /** Opens the Buildings shop tab. Falls back to onOpenShop. */
  onOpenBuildings?: () => void;
  /** Opens the Machinery shop tab. Falls back to onOpenShop. */
  onOpenMachinery?: () => void;
  onAction: (action: PlayerAction) => void;
}

function fieldPlanLabel(tile: FarmTile): string {
  const plan = tile.plannedCrop;
  if (plan && plan !== "anything") return `Plan: ${CROP_CATALOG[plan].name}`;
  return "Plan: Anything";
}

function withFieldPlan(tile: FarmTile, text: string): string {
  if (tile.ground !== "soil") return text;
  return `${text} · ${fieldPlanLabel(tile)}`;
}

function moistureWord(moisture: number): string {
  if (moisture >= 0.55) return "Moist";
  if (moisture >= 0.3) return "Damp";
  if (moisture >= 0.18) return "Dry";
  return "Parched";
}

const POLLINATOR_CROPS = new Set<CropId>(["sunflower", "apple_tree", "peach_tree", "lavender", "cherry_tree"]);

/** Lightweight crop-environment badges from the tile and its neighborhood. */
function cropClimateBadges(state: FarmState, tile: FarmTile): string[] {
  const badges = [isParchedBed(tile) ? "Parched" : moistureWord(tile.moisture)];
  if (tile.parcelId === "golden_valley") badges.push("Golden Valley");
  const windmillReach = MACHINERY_CATALOG.windmill.radius;
  let nearPond = false;
  let windmill = false;
  let pollinators = tile.crop ? POLLINATOR_CROPS.has(tile.crop.id) : false;
  const x0 = Math.max(0, tile.x - windmillReach);
  const x1 = Math.min(WORLD_SIZE - 1, tile.x + windmillReach);
  const z0 = Math.max(0, tile.z - windmillReach);
  const z1 = Math.min(WORLD_SIZE - 1, tile.z + windmillReach);
  for (let z = z0; z <= z1; z += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (x === tile.x && z === tile.z) continue;
      const other = getTile(state, x, z);
      if (!other) continue;
      const reach = Math.max(Math.abs(x - tile.x), Math.abs(z - tile.z));
      if (reach <= 2 && other.ground === "water") nearPond = true;
      if (other.structure?.type === "windmill") windmill = true;
      if (reach <= 2 && other.crop && POLLINATOR_CROPS.has(other.crop.id)) pollinators = true;
    }
  }
  if (nearPond) badges.push("Near Pond");
  if (windmill) badges.push("Windmill");
  if (pollinators) badges.push("Pollinators");
  return badges;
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
    case "ditch":
      return "Ditch";
    case "dig_pond":
      return "Dig Pond";
    case "fill_pond":
      return "Landfill";
    case "hedgerow":
      return "Hedgerow";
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

function ditchPhrase(tile: FarmTile): string | null {
  if (!tile.hasDitch) return null;
  const across = tile.crop ? "Cuts across the planted bed" : "Can cut across planted soil";
  if (tile.ditchClogged) return `Irrigation Ditch · ${across} · Clogged — Ditch tool clears the silt`;
  if (tile.ditchWet) return `Irrigation Ditch · ${across} · Flowing · Feeds Brass Sprinklers`;
  return `Irrigation Ditch · ${across} · Dry — pond, Shoreline Pump, or Cedar Water Tower feeds Brass Sprinklers`;
}

function toolBanner(mode: ToolMode, touch: boolean): string {
  const gesture = touch ? "Tap" : "Click or drag";
  switch (mode) {
    case "dig_pond":
      return `${gesture} open meadow to dig a pond (${DIG_POND_COST}c a tile)`;
    case "fill_pond":
      return `${gesture} pond tiles to landfill them (${FILL_POND_COST}c). Clear the fish first.`;
    case "ditch":
      return `${gesture} a ditch across grass or planted soil — the crop stays. Flowing ditches feed Brass Sprinklers. A clogged ditch clears instead. Dry ditches need a pond, Shoreline Pump, or Cedar Water Tower.`;
    case "demolish":
      return `${gesture} to remove. Demolish fills a ditch in and refunds half the cost.`;
    default:
      return touch ? "Tap or drag the meadow" : "Click or drag · right-click cancels";
  }
}

function rotationPhrase(tile: FarmTile): string | null {
  const plan = tile.rotationPlan;
  if (!plan || plan.length === 0) return null;
  const length = plan.length;
  const index = ((tile.rotationIndex ?? 0) % length + length) % length;
  const cropId = plan[index];
  const name = cropId ? CROP_CATALOG[cropId].name : "Next crop";
  return `Rotation · Step ${index + 1} of ${length} · ${name}`;
}

function hazardPhrase(tile: FarmTile): string | null {
  if (tile.onFire && tile.flooded) return "On Fire · Flooded";
  if (tile.onFire) return "On Fire";
  if (tile.flooded) return "Flooded";
  return null;
}

function withLandNotes(tile: FarmTile, text: string): string {
  const notes = [hazardPhrase(tile), ditchPhrase(tile), rotationPhrase(tile)].filter((note): note is string => !!note);
  if (notes.length === 0) return text;
  return `${text} · ${notes.join(" · ")}`;
}

function honeyVarietyWord(variety: HoneyVariety | undefined): string {
  switch (variety) {
    case "sunflower":
      return "Sunflower";
    case "blossom":
      return "Blossom";
    case "lavender":
      return "Lavender";
    default:
      return "Meadow";
  }
}

function meadowHazardLine(state: FarmState): string | null {
  let fires = 0;
  let floods = 0;
  for (const tile of state.tiles) {
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (tile.onFire) fires += 1;
    if (tile.flooded) floods += 1;
  }
  if (fires === 0 && floods === 0 && !state.clock.brushfire && !state.clock.flooding) return null;
  const parts: string[] = [];
  if (fires > 0) parts.push(fires === 1 ? "1 ember on the meadow" : `${fires} embers on the meadow`);
  else if (state.clock.brushfire) parts.push("Brushfire weather");
  if (floods > 0) parts.push(floods === 1 ? "1 flooded tile" : `${floods} flooded tiles`);
  else if (state.clock.flooding) parts.push("Flood weather");
  return parts.join(" · ");
}

function withFootprint(structure: StructureInstance, text: string): string {
  const fp = getStructureFootprint(structure.type, structure);
  if (fp.w <= 1 && fp.h <= 1) return text;
  const mark = `${fp.w}×${fp.h}`;
  if (text.includes(mark)) return text;
  return `${text} · ${mark}`;
}

function describeHover(
  state: FarmState,
  hovered: { x: number; z: number }
): { text: string; emotion: AnimalEmotion | null; happiness: number | null } {
  const line = (text: string, emotion: AnimalEmotion | null = null, happiness: number | null = null) => ({
    text,
    emotion,
    happiness,
  });
  const tile = getTile(state, hovered.x, hovered.z);
  if (!tile) return line("Beyond the meadow");
  if (!state.unlockedParcels.includes(tile.parcelId)) {
    return line(`${PARCEL_CATALOG[tile.parcelId].name} · Locked meadow`);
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
    return line(`${animal.name} · Baby ${BABY_LABELS[animal.species]} (${grown}% grown)`);
  }
  if (animal) {
    const pen = animal.enclosed ? "Enclosed" : animal.escaped ? "Escaped" : "Roaming";
    const sex = animalSex(animal);
    const milkBlock = milkBlockedReason(animal.species, sex);
    const emotion = animalEmotion(animal);
    let trailing: string | null = null;
    let pill: AnimalEmotion | null = emotion;
    if (milkBlock) {
      trailing = milkBlock;
      pill = null;
    } else if (animal.productReady && ANIMAL_CATALOG[animal.species].productId) {
      trailing = PRODUCT_READY[animal.species] ?? `${ANIMAL_CATALOG[animal.species].productName ?? "Goods"} Ready!`;
      pill = null;
    } else if (animal.escaped) {
      trailing = "Slipped the pen";
      pill = null;
    } else if (isAnimalNeglected(animal) || animal.hunger < 28) {
      trailing = "Hungry";
      pill = null;
    }
    const sexWord = sex === "female" ? "Female" : "Male";
    const text = `${animal.name} (${SPECIES_SHORT[animal.species]} · ${sexWord}) · ${pen}${trailing ? ` · ${trailing}` : ""}`;
    return line(text, pill, pill ? Math.round(animal.happiness ?? 0) : null);
  }

  const plan = state.plans.find((candidate) => candidate.x === tile.x && candidate.z === tile.z);
  if (plan) return line(withFieldPlan(tile, describePlan(state, plan)));

  if (tile.crop) {
    const crop = CROP_CATALOG[tile.crop.id];
    const ripe = tile.crop.growth >= 0.999;
    const pct = Math.round(tile.crop.growth * 100);
    const growth = ripe ? `${pct}% · Ripe` : `${pct}% grown`;
    const cultivar = ripe && tile.crop.cultivar ? CULTIVAR_CATALOG[tile.crop.cultivar] : undefined;
    const title = cultivar ? `✦ ${cultivar.name}` : crop.name;
    const pest =
      tile.pest?.type === "crow" ? "Crow" : tile.pest?.type === "aphids" ? "Aphids" : tile.pest ? "Slugs" : "";
    const extras = [tile.crop.nibbled ? "Nibbled" : "", pest].filter(Boolean);
    return line(
      withLandNotes(
        tile,
        withFieldPlan(tile, [`${title} · ${growth}`, ...cropClimateBadges(state, tile), ...extras].join(" · "))
      )
    );
  }

  if (tile.pest) {
    const label = tile.pest.type === "crow" ? "Crow" : tile.pest.type === "aphids" ? "Aphids" : "Slugs";
    return line(withLandNotes(tile, withFieldPlan(tile, `${label} · Pestering this patch`)));
  }

  const anchor = resolveStructureAnchor(state, hovered.x, hovered.z);
  const structure = tile.structure ? (anchor?.structure ?? tile.structure) : null;
  if (structure?.type === "fence") {
    return line(withFootprint(structure, structure.damaged ? "Damaged Fence · Needs a repair" : "Wooden Fence"));
  }
  if (structure?.type === "gate") {
    return line(withFootprint(structure, structure.isOpen ? "Wooden Gate · Open" : "Wooden Gate · Closed"));
  }
  if (structure?.type === "hedgerow") {
    return line(
      structure.overgrown
        ? "Hedgerow Windbreak · Shelters 4 tiles downwind · Overgrown"
        : "Hedgerow Windbreak · Shelters 4 tiles downwind"
    );
  }
  if (structure?.type === "barn") return line(withFootprint(structure, "Timber Barn"));
  if (structure?.type === "coop") {
    const assigned = structure.assignedSpecies;
    const species =
      assigned && assigned.length > 0
        ? assigned.map((id) => SPECIES_SHORT[id]).join(", ")
        : "All meadow animals";
    return line(withFootprint(structure, `Animal House · ${species}`));
  }
  if (structure?.type === "wild_tree") return line(withFootprint(structure, "Wild Tree"));
  if (structure?.type === "rock") return line(withFootprint(structure, "Field Stone"));
  if (structure && structure.type in MACHINERY_CATALOG) {
    return line(withFootprint(structure, machineReadout(state, tile, structure)));
  }

  if (state.enclosure.openGaps.some((gap) => gap.x === tile.x && gap.z === tile.z)) {
    return line("Fence Gap · The herd can slip out");
  }

  if (tile.fish) {
    const fish = FISH_CATALOG[tile.fish.species];
    if (tile.fish.growth >= 1) return line(`${fish.name} · Ready to net!`);
    const grown = Math.round(tile.fish.growth * 100);
    const fed = tile.fish.fedBoost >= 0.25 ? "Fed" : "Hungry";
    return line(`${fish.name} · ${grown}% grown · ${fed}`);
  }

  if (tile.ground === "water") return line("Pond Water · Stock fish fry here");
  if (tile.ground === "soil") return line(withLandNotes(tile, withFieldPlan(tile, "Tilled Soil")));
  if (tile.ground === "path") return line(withLandNotes(tile, "Dirt Path"));
  if (tile.ground === "meadow_flower") return line(withLandNotes(tile, "Wildflowers"));
  return line(withLandNotes(tile, "Meadow Grass"));
}

function storedGoods(state: FarmState): number {
  let total = 0;
  for (const id of HARVEST_ITEM_IDS) total += state.inventory.harvest[id] ?? 0;
  return total;
}

function machineReadout(state: FarmState, tile: FarmTile, structure: StructureInstance): string {
  const machineryId = structure.type as MachineryId;
  const name = MACHINERY_CATALOG[machineryId].name;
  const active = (structure.activeUntil ?? 0) > Date.now();
  switch (structure.type) {
    case "warehouse":
      return `${name} · ${storedGoods(state)} goods · ${state.inventory.feed ?? 0} feed`;
    case "fishing_booth":
      return `${name} · ${active ? "+55% fish growth" : "+35% fish growth"} · Click to send a farmer`;
    case "trough":
      return `${name} · ${Math.round((structure.feedLevel ?? 0) * 100)}% full · Click to refill`;
    case "windmill":
      return `${name} · ${active ? "Active milling" : "Idle"} · Click to operate`;
    case "preserves_kitchen":
    case "creamery":
    case "smokehouse": {
      const batch = structure.batchState ?? "idle";
      const pct = Math.round((structure.batchProgress ?? 0) * 100);
      const batchLabel =
        batch === "ready"
          ? "Ready on the sill"
          : batch === "processing"
            ? `Simmering ${pct}%`
            : batch === "inputs_waiting"
              ? "Ingredients waiting"
              : "Idle";
      return `${name} · ${batchLabel}`;
    }
    case "farm_stand":
      return `${name} · Villagers browse & buy at +15%`;
    case "bench":
      return `${name} · Farmhands & pets gather here`;
    case "water_tower": {
      const live =
        structure.isPart && typeof structure.anchorX === "number" && typeof structure.anchorZ === "number"
          ? (getTile(state, structure.anchorX, structure.anchorZ)?.structure ?? structure)
          : structure;
      const tank = Math.round((live.charge ?? 1) * 100);
      const pressurized = (live.activeUntil ?? 0) > Date.now();
      return `${name} · 2×2 · ${tank}% tank · ${pressurized ? "Pressurized" : "Steady flow · Click to pump"}`;
    }
    case "sprinkler":
      if (!isDitchFedTile(state, tile)) {
        return `${name} · Needs a flowing ditch · Ditches can cross planted soil and feed this Brass Sprinkler`;
      }
      return `${name} · ${Math.round((structure.charge ?? 0.5) * 100)}% pressure${active ? " · Boosted" : ""} · Fed by a ditch that can cross planted soil`;
    case "water_pump":
      return `${name} · ${active ? "Irrigation boost on" : "Pressurizes ditches from the pond"}`;
    case "tractor":
      return `${name} · ${state.farmers.some((farmer) => farmer.ridingTractor) ? "In the field" : "Parked"} · Auto-used by farmers for open fields (stays outside fences)`;
    case "lantern":
      return `${name} · ${active ? "Lit" : "Unlit"} · Click to operate`;
    case "beehive": {
      const fill = Math.round(Math.max(0, Math.min(1, structure.honeyProgress ?? 0)) * 100);
      if ((structure.honeyProgress ?? 0) >= 1) return `${name} · Honey ready to collect!`;
      return `${name} · ${honeyVarietyWord(structure.honeyVariety)} Honey · ${fill}% full`;
    }
    case "greenhouse":
      return `${name} · 2×2 · Frost-free warmth (+20%)`;
    case "compost_bin": {
      const cured = Math.round(Math.max(0, Math.min(1, structure.compostCharge ?? 0)) * 100);
      const ready = (structure.compostCharge ?? 0) >= 0.5;
      return `${name} · ${cured}% cured · ${ready ? "Ready to enrich soil" : "Still curing"}`;
    }
    default:
      return `${name} · ${active ? "Tended" : "Needs a farmer"} · Click to operate`;
  }
}

function ownedOrCost(state: FarmState, id: MachineryId): string {
  const owned = state.inventory.machinery[id] ?? 0;
  if (owned > 0) return `${owned} stored`;
  return `${MACHINERY_CATALOG[id].cost}c`;
}

function preferOwned(ids: readonly MachineryId[], state: FarmState, selected: MachineryId): MachineryId {
  if (ids.some((id) => id === selected)) return selected;
  return ids.find((id) => (state.inventory.machinery[id] ?? 0) > 0) ?? ids[0] ?? selected;
}

function GearThumb({ id }: { id: MachineryId }) {
  const item = MACHINERY_CATALOG[id];
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    try {
      setUrl(getStyleBPreviewUrl({ kind: "machinery", id }));
    } catch {
      setUrl(null);
    }
  }, [id]);
  return (
    <span className="ink-well inline-flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg">
      {url ? (
        <img src={url} alt="" width={26} height={26} draggable={false} className="h-[26px] w-[26px] object-contain" />
      ) : (
        <span className="h-2.5 w-2.5 rounded-full border border-[var(--ink)]" style={{ background: item.accentColor }} />
      )}
    </span>
  );
}

function CropThumb({ id }: { id: CropId }) {
  const crop = CROP_CATALOG[id];
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    try {
      setUrl(getStyleBPreviewUrl({ kind: "crop", id }));
    } catch {
      setUrl(null);
    }
  }, [id]);
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--ink)]/20 bg-[var(--parchment)]">
      {url ? (
        <img src={url} alt="" width={26} height={26} draggable={false} className="h-[26px] w-[26px] object-contain" />
      ) : (
        <span className="h-2.5 w-2.5 rounded-full border border-[var(--ink)]" style={{ background: crop.accentColor }} />
      )}
    </span>
  );
}

function AnimalThumb({ species }: { species: AnimalSpecies }) {
  const animal = ANIMAL_CATALOG[species];
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    try {
      setUrl(getStyleBPreviewUrl({ kind: "animal", species }));
    } catch {
      setUrl(null);
    }
  }, [species]);
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--ink)]/20 bg-[var(--parchment)]">
      {url ? (
        <img src={url} alt="" width={26} height={26} draggable={false} className="h-[26px] w-[26px] object-contain" />
      ) : (
        <span className="h-2.5 w-2.5 rounded-full border border-[var(--ink)]" style={{ background: animal.accentColor }} />
      )}
    </span>
  );
}

function FishThumb({ species }: { species: FishSpecies }) {
  const fish = FISH_CATALOG[species];
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    try {
      setUrl(getStyleBPreviewUrl({ kind: "fish", species }));
    } catch {
      setUrl(null);
    }
  }, [species]);
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--ink)]/20 bg-[var(--parchment)]">
      {url ? (
        <img src={url} alt="" width={26} height={26} draggable={false} className="h-[26px] w-[26px] object-contain" />
      ) : (
        <span className="h-2.5 w-2.5 rounded-full border border-[var(--ink)]" style={{ background: fish.accentColor }} />
      )}
    </span>
  );
}

function ScrollEdges({ left, right }: { left: boolean; right: boolean }) {
  if (!left && !right) return null;
  return (
    <>
      {left && (
        <span
          className="dock-edge-left pointer-events-none absolute bottom-1 left-1 top-1 z-10 flex w-7 items-center rounded-l-2xl pl-1 text-sm leading-none text-[var(--ink)]"
          aria-hidden
        >
          ‹
        </span>
      )}
      {right && (
        <span
          className="dock-edge-right pointer-events-none absolute bottom-1 right-1 top-1 z-10 flex w-7 items-center justify-end rounded-r-2xl pr-1 text-sm leading-none text-[var(--ink)]"
          aria-hidden
        >
          ›
        </span>
      )}
    </>
  );
}

function HorizontalStrip({
  className,
  children,
  role,
  ariaLabel,
  watch,
  stripRef,
}: {
  className: string;
  children: ReactNode;
  role?: string;
  ariaLabel?: string;
  watch?: unknown;
  stripRef?: RefObject<HTMLDivElement | null>;
}) {
  const localRef = useRef<HTMLDivElement>(null);
  const ref = stripRef ?? localRef;
  useWheelScrollX(ref);
  const edges = useScrollEdges(ref, watch);
  return (
    <div className="relative w-full min-w-0">
      <div ref={ref} role={role} aria-label={ariaLabel} className={className}>
        {children}
      </div>
      <ScrollEdges left={edges.left} right={edges.right} />
    </div>
  );
}

function PaletteRow({ children }: { children: ReactNode }) {
  return (
    <HorizontalStrip className="ink-panel no-scrollbar flex w-full flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain rounded-2xl px-1.5 py-1">
      {children}
    </HorizontalStrip>
  );
}

function PaletteLabel({ children }: { children: ReactNode }) {
  return (
    <span className="sticky left-0 z-10 shrink-0 bg-[var(--parchment)] px-1.5 py-1 text-[10px] font-semibold text-[var(--ink)]">
      {children}
    </span>
  );
}

function ShopChip({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="ink-btn touch-target shrink-0 whitespace-nowrap rounded-xl bg-[var(--wheat)] px-2.5 py-1.5 text-[10px] font-semibold"
    >
      Shop
    </button>
  );
}

function CountBadge({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      className={`tabular-nums whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] ${
        active ? "bg-white/25 text-[var(--cream)]" : "bg-[var(--parchment-deep)] text-[var(--ink-soft)]"
      }`}
    >
      {children}
    </span>
  );
}

interface DockTool {
  mode: ToolMode;
  label: string;
  short?: string;
  shortcut: string;
  key: string;
  cost?: string;
  icon: typeof Shovel;
}

function ToolFace({
  tool,
  active,
  showKeys,
  compact,
  sizeClass,
  onChoose,
}: {
  tool: DockTool;
  active: boolean;
  showKeys: boolean;
  compact: boolean;
  sizeClass: string;
  onChoose: (mode: ToolMode) => void;
}) {
  const Icon = tool.icon;
  const demolishing = active && tool.mode === "demolish";
  const face = compact ? (tool.short ?? tool.label) : tool.label;
  const detail = [tool.label, tool.shortcut, tool.cost, active ? "Selected — tap again to pan" : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      data-tool={tool.mode}
      aria-pressed={active}
      aria-keyshortcuts={showKeys ? tool.shortcut : undefined}
      title={detail}
      onClick={() => onChoose(tool.mode)}
      className={`ink-btn flex shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl leading-none ${sizeClass} ${
        active ? "dock-tool-on text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
      }`}
      style={
        demolishing
          ? { background: "var(--terracotta)", color: "var(--cream)" }
          : active
            ? { background: "var(--forest)", color: "var(--cream)" }
            : undefined
      }
    >
      <Icon className="h-4 w-4 shrink-0" strokeWidth={2.25} />
      <span className="whitespace-nowrap text-center">{face}</span>
      {showKeys && (
        <span className={active ? "text-[var(--parchment)]" : "text-[var(--ink-soft)]"}>
          {tool.shortcut}
          {tool.cost ? ` · ${tool.cost}` : ""}
        </span>
      )}
    </button>
  );
}

function GroupRule() {
  return (
    <div className="mx-0.5 flex w-2 shrink-0 self-stretch py-1" aria-hidden>
      <span
        className="mx-auto w-[2px] rounded-full"
        style={{
          backgroundImage: "repeating-linear-gradient(to bottom, var(--ink) 0 3px, transparent 3px 6px)",
          opacity: 0.45,
        }}
      />
    </div>
  );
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
  selectedFieldCrop = "anything",
  onSelectedFieldCropChange,
  hoveredTile,
  isVisiting,
  shortcutsEnabled,
  onOpenShop,
  onOpenSupply,
  onOpenBuildings,
  onOpenMachinery,
  onAction,
}: HotbarProps) {
  const chooseTool = (mode: ToolMode) => {
    if (toolMode === mode) {
      onToolModeChange("none");
      return;
    }
    if (mode === "building") {
      onSelectedMachineryChange(preferOwned(BUILDING_IDS, state, selectedMachinery));
    } else if (mode === "machinery") {
      onSelectedMachineryChange(preferOwned(EQUIPMENT_IDS, state, selectedMachinery));
    }
    onToolModeChange(mode);
  };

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
      const match = tools.find((tool) => tool.key === event.key.toLowerCase());
      if (!match) return;
      event.preventDefault();
      chooseTool(match.mode);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    isVisiting,
    onSelectedMachineryChange,
    onToolModeChange,
    selectedMachinery,
    shortcutsEnabled,
    state,
    toolMode,
  ]);

  const layout = useDeviceLayout();
  const [crewOpen, setCrewOpen] = useState(false);
  const crewRef = useRef<HTMLDivElement>(null);
  const showKeys = !layout.isTouch && !layout.isMobile && !layout.isShortLandscape;
  const compactLabels = layout.isMobile || layout.isShortLandscape;
  const toolSize = layout.isShortLandscape
    ? "min-h-[42px] min-w-[42px] px-1 py-0.5 text-[10px]"
    : layout.isTouch || layout.isMobile
      ? "min-h-[46px] min-w-[48px] px-1.5 py-1 text-[10px]"
      : "min-w-[2.85rem] px-1.5 py-1 text-[10px]";

  useEffect(() => {
    if (!crewOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!crewRef.current?.contains(event.target as Node)) setCrewOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [crewOpen]);

  const hover = hoveredTile ? describeHover(state, hoveredTile) : null;
  const hazardLine = meadowHazardLine(state);
  const selectedSeed = CROP_CATALOG[selectedCrop];
  const selectedFry = FISH_CATALOG[selectedFish];
  const openSupply = onOpenSupply ?? onOpenShop;
  const planCount = state.plans.length;
  const crewCount = state.farmers.length;
  const unpaidCrew =
    !isVisiting &&
    state.farmers.some(
      (farmer) => farmerWageBreakdown(state, farmer).wage > 0 && Math.max(0, Math.floor(farmer.missedPaydays ?? 0)) > 0
    );
  const activeTool = (isVisiting ? VISITOR_TOOLS : HOME_TOOLS).find((tool) => tool.mode === toolMode);
  const ActiveIcon = activeTool?.icon;
  const placingGear = !isVisiting && (toolMode === "building" || toolMode === "machinery");
  const placingItem = placingGear ? MACHINERY_CATALOG[selectedMachinery] : null;
  const placingFootprint = placingItem
    ? (placingItem.footprint ?? getStructureFootprint(selectedMachinery))
    : null;
  const placingOwned = placingItem ? (state.inventory.machinery[placingItem.id] ?? 0) : 0;
  const placingCostLabel = placingItem
    ? placingOwned > 0
      ? `${placingOwned} stored · free`
      : `${placingItem.cost}c on build`
    : "";
  const placingCopy =
    placingItem && placingFootprint
      ? `${placingItem.name} · ${placingFootprint.w}×${placingFootprint.h} · ${placingCostLabel}`
      : null;
  const preview = placingItem && hoveredTile && ["preserves_kitchen", "creamery", "smokehouse"].includes(placingItem.id)
    ? connection(logisticsSites(state), hoveredTile) : null;
  const toolbarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = toolbarRef.current;
    if (!root || toolMode === "none") return;
    const btn = root.querySelector<HTMLElement>(`[data-tool="${toolMode}"]`);
    if (!btn) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    btn.scrollIntoView({ inline: "nearest", block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [toolMode]);

  return (
    <div
      className="pointer-events-auto relative mx-auto flex w-full max-w-[min(52rem,calc(100vw-5.5rem))] flex-col items-center gap-1.5 pb-1"
      onWheel={(event) => event.stopPropagation()}
    >
      {crewCount > 0 && (
        <div className="relative" ref={crewRef}>
          <div
            className={`ink-pill flex items-center gap-1.5 rounded-full px-1.5 py-1 text-xs text-[var(--ink)] ${
              unpaidCrew ? "bg-[var(--terracotta-soft)]" : "bg-[var(--wheat)]"
            }`}
          >
            <button
              type="button"
              className="touch-target inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 font-semibold"
              aria-expanded={crewOpen}
              title={unpaidCrew ? "A hired hand is unpaid. Open the crew before someone walks off." : "Farm crew"}
              onClick={() => setCrewOpen((open) => !open)}
            >
              <Users className={`h-3.5 w-3.5 ${unpaidCrew ? "text-[var(--terracotta)]" : ""}`} strokeWidth={2.25} />
              <span className="tabular-nums">{crewCount === 1 ? "1 Farmer" : `${crewCount} Farmers`}</span>
            </button>
            {!isVisiting && planCount > 0 && (
              <>
                <span className="tabular-nums rounded-full bg-[var(--forest)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cream)]">
                  {planCount === 1 ? "1 queued" : `${planCount} queued`}
                </span>
                <button
                  type="button"
                  className="ink-btn touch-target rounded-full bg-[var(--cream)] px-2.5 py-1 text-[10px] font-semibold leading-none"
                  onClick={() => onAction({ type: "clear_all_plans" })}
                >
                  Clear
                </button>
              </>
            )}
          </div>
          {crewOpen && (
            <div className="ink-sheet cozy-scroll absolute bottom-[calc(100%+0.4rem)] left-1/2 z-50 flex max-h-[min(16rem,42dvh)] w-[min(18rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col gap-1 overflow-y-auto rounded-2xl p-2">
              {state.farmers.map((farmer) => {
                const pay = crewPayLine(state, farmer);
                return (
                <div key={farmer.id} className="ink-card flex items-start gap-2 rounded-xl px-2 py-1.5">
                  <span
                    className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--ink)]"
                    style={{ background: farmer.accentColor }}
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">{farmer.name}</p>
                    <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
                      {farmer.status?.trim() || "Tending the farm"}
                    </p>
                    <p className={`text-[11px] leading-snug ${pay.warning ? "font-semibold text-[var(--terracotta)]" : "text-[var(--ink-soft)]"}`}>
                      {pay.line}
                    </p>
                    {farmer.ridingTractor && farmer.hitchedImplement && (
                      <p className="text-[11px] font-semibold text-[var(--forest)]">
                        Hitched: {TRACTOR_IMPLEMENTS[farmer.hitchedImplement].name}
                      </p>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {hazardLine && (
        <p className="ink-panel max-w-[min(32rem,calc(100vw-1.5rem))] rounded-2xl px-3 py-1 text-center text-[11px] font-semibold text-[#8a3b32]">
          {hazardLine}
        </p>
      )}

      {!layout.isTouch && hover && (
        <div className="ink-panel line-clamp-2 max-w-[min(32rem,calc(100vw-1.5rem))] rounded-2xl px-3 py-1 text-center text-[11px] leading-snug">
          {hover.text}
          {hover.emotion && (
            <span
              className={`ink-pill emotion-${hover.emotion} ml-1.5 inline-flex items-center rounded-full px-1.5 py-0 align-middle text-[10px] font-semibold`}
              title={`${animalEmotionLabel(hover.emotion)}${hover.happiness != null ? ` · happiness ${hover.happiness}` : ""}`}
            >
              {animalEmotionLabel(hover.emotion)}
            </span>
          )}
        </div>
      )}

      {showKeys && toolMode === "none" && (
        <p className="max-w-[min(36rem,calc(100vw-2rem))] truncate text-center text-[11px] text-[var(--ink-soft)]">
          {isVisiting
            ? "Right-click cancels · WASD pans · Q/E rotates · scroll to zoom"
            : "Right-click or Esc cancels · WASD pans · Q/E rotates · 1–9 shortcuts"}
        </p>
      )}

      {!isVisiting && toolMode === "till" && (
        <PaletteRow>
          <PaletteLabel>Field plan</PaletteLabel>
          <ShopChip title="Buy seeds in the Shop" onClick={onOpenShop} />
          <button
            type="button"
            aria-pressed={selectedFieldCrop === "anything"}
            onClick={() => onSelectedFieldCropChange?.("anything")}
            className="ink-btn inline-flex h-10 shrink-0 items-center rounded-xl px-2.5 text-[11px] font-medium"
            style={
              selectedFieldCrop === "anything"
                ? { background: "var(--forest)", color: "var(--cream)" }
                : { background: "var(--cream)" }
            }
          >
            Anything
          </button>
          {CROP_IDS.map((id) => {
            const crop = CROP_CATALOG[id];
            const owned = state.inventory.seeds[id] ?? 0;
            const active = selectedFieldCrop === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectedFieldCropChange?.(id)}
                title={`${crop.description} · best in ${crop.bestSeasons.join(" & ")} · hold and drag a range`}
                className="ink-btn inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-1.5 text-[11px] font-medium"
                style={active ? { background: "var(--forest)", color: "var(--cream)" } : { background: "var(--cream)" }}
              >
                <CropThumb id={id} />
                <span className="whitespace-nowrap">{crop.name}</span>
                <CountBadge active={active}>{owned} owned</CountBadge>
              </button>
            );
          })}
        </PaletteRow>
      )}

      {!isVisiting && toolMode === "plant" && (
        <PaletteRow>
          <PaletteLabel>Seeds</PaletteLabel>
          <ShopChip
            title={
              state.inventory.seeds[selectedCrop] > 0
                ? `${selectedSeed.name} selected`
                : `Buy ${selectedSeed.name} in the Shop · ${selectedSeed.seedCost}c`
            }
            onClick={onOpenShop}
          />
          {CROP_IDS.map((id) => {
            const crop = CROP_CATALOG[id];
            const owned = state.inventory.seeds[id] ?? 0;
            const active = selectedCrop === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectedCropChange(id)}
                title={`${crop.description} · best in ${crop.bestSeasons.join(" & ")}`}
                className="ink-btn inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-1.5 text-[11px] font-medium"
                style={active ? { background: "var(--forest)", color: "var(--cream)" } : { background: "var(--cream)" }}
              >
                <CropThumb id={id} />
                <span className="whitespace-nowrap">{crop.name}</span>
                <CountBadge active={active}>
                  {owned} · {crop.seedCost}c
                </CountBadge>
              </button>
            );
          })}
        </PaletteRow>
      )}

      {!isVisiting && toolMode === "fish" && (
        <PaletteRow>
          <PaletteLabel>Fry</PaletteLabel>
          <ShopChip
            title={
              (state.inventory.fishFry?.[selectedFish] ?? 0) > 0
                ? `${selectedFry.name} selected`
                : `Buy ${selectedFry.name} fry in the Shop · ${selectedFry.fryCost}c`
            }
            onClick={openSupply}
          />
          {FISH_SPECIES_LIST.map((species) => {
            const fish = FISH_CATALOG[species];
            const owned = state.inventory.fishFry?.[species] ?? 0;
            const active = selectedFish === species;
            return (
              <button
                key={species}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectedFishChange(species)}
                title={fish.description}
                className="ink-btn inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-1.5 text-[11px] font-medium"
                style={active ? { background: "var(--forest)", color: "var(--cream)" } : { background: "var(--cream)" }}
              >
                <FishThumb species={species} />
                <span className="whitespace-nowrap">{fish.name}</span>
                <CountBadge active={active}>
                  {owned} · {fish.fryCost}c
                </CountBadge>
              </button>
            );
          })}
        </PaletteRow>
      )}

      {!isVisiting && toolMode === "herd" && (
        <PaletteRow>
          <PaletteLabel>Animals</PaletteLabel>
          <ShopChip title="Buy livestock in the Shop" onClick={onOpenShop} />
          {ANIMAL_SPECIES_LIST.map((species) => {
            const animal = ANIMAL_CATALOG[species];
            const owned = state.animals.filter((candidate) => candidate.species === species).length;
            const affordable = state.coins >= animal.buyPrice;
            const goods = animal.productName ?? "Fair landmark";
            return (
              <button
                key={species}
                type="button"
                title={
                  affordable
                    ? `${animal.description} · ${goods}`
                    : `Need ${animal.buyPrice}c to buy a ${animal.name}. You have ${state.coins}c.`
                }
                disabled={!affordable}
                onClick={() =>
                  onAction({
                    type: "buy_animal",
                    species,
                    x: Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(state.player.x))),
                    z: Math.min(WORLD_SIZE - 1, Math.max(0, Math.floor(state.player.z))),
                  })
                }
                className={`ink-btn inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--cream)] px-1.5 text-[11px] font-medium ${
                  affordable ? "" : "opacity-65"
                }`}
              >
                <AnimalThumb species={species} />
                <span className="whitespace-nowrap">{animal.name}</span>
                <CountBadge active={false}>
                  {owned} · {animal.buyPrice}c
                </CountBadge>
              </button>
            );
          })}
        </PaletteRow>
      )}

      {!isVisiting && toolMode === "building" && (
        <PaletteRow>
          <PaletteLabel>Buildings</PaletteLabel>
          {BUILDING_IDS.map((id) => {
            const item = MACHINERY_CATALOG[id];
            const fp = item.footprint ?? getStructureFootprint(id);
            const active = selectedMachinery === id;
            const affordable = (state.inventory.machinery[id] ?? 0) > 0 || state.coins >= item.cost;
            return (
              <button
                key={id}
                type="button"
                title={item.description}
                onClick={() => {
                  onSelectedMachineryChange(id);
                  if (toolMode !== "building") onToolModeChange("building");
                }}
                className={`ink-btn inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-1.5 text-[11px] font-medium ${
                  !affordable && !active ? "opacity-65" : ""
                }`}
                style={active ? { background: "var(--forest)", color: "var(--cream)" } : { background: "var(--cream)" }}
              >
                <GearThumb id={id} />
                <FootprintStamp w={fp.w} h={fp.h} compact inverted={active} />
                <span className="whitespace-nowrap">{item.name}</span>
                <CountBadge active={active}>{ownedOrCost(state, id)}</CountBadge>
              </button>
            );
          })}
        </PaletteRow>
      )}

      {!isVisiting && toolMode === "machinery" && (
        <PaletteRow>
          <PaletteLabel>Machinery</PaletteLabel>
          {EQUIPMENT_IDS.map((id) => {
            const item = MACHINERY_CATALOG[id];
            const active = selectedMachinery === id;
            const affordable = (state.inventory.machinery[id] ?? 0) > 0 || state.coins >= item.cost;
            return (
              <button
                key={id}
                type="button"
                title={item.description}
                onClick={() => {
                  onSelectedMachineryChange(id);
                  if (toolMode !== "machinery") onToolModeChange("machinery");
                }}
                className={`ink-btn inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-1.5 text-[11px] font-medium ${
                  !affordable && !active ? "opacity-65" : ""
                }`}
                style={active ? { background: "var(--forest)", color: "var(--cream)" } : { background: "var(--cream)" }}
              >
                <GearThumb id={id} />
                <span className="whitespace-nowrap">{item.name}</span>
                <CountBadge active={active}>{ownedOrCost(state, id)}</CountBadge>
              </button>
            );
          })}
        </PaletteRow>
      )}

      {toolMode !== "none" && (
        <div
          className="ink-panel flex w-full items-center gap-2 rounded-full px-2 py-1 text-xs"
          style={
            toolMode === "demolish"
              ? { borderColor: "var(--terracotta)" }
              : placingGear
                ? { borderColor: "var(--wheat)" }
                : undefined
          }
          role="status"
        >
          {placingGear && placingItem && placingFootprint ? (
            <>
              <GearThumb id={placingItem.id} />
              <FootprintStamp w={placingFootprint.w} h={placingFootprint.h} compact />
              <span className="min-w-0 flex-1 font-semibold">
                <span className="block truncate">{placingCopy}</span>
                {preview && <span className={`block truncate text-[11px] ${preview.hub ? "text-[var(--forest)]" : "text-[#893c26]"}`}>
                  {preview.hub
                    ? `Basket line · ~${Math.ceil(travelSeconds(preview.span, preview.boosted, state.clock.windStrength, 1))}s solo${preview.boosted ? " · Windmill ×2" : ""}`
                    : `Crew only · no warehouse within ${LINE_RANGE} tiles`}
                </span>}
              </span>
            </>
          ) : (
            <>
              {ActiveIcon && <ActiveIcon className="h-4 w-4 shrink-0" strokeWidth={2.25} />}
              <span className="shrink-0 font-semibold">{activeTool?.label ?? "Tool"}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--ink-soft)]">
                {toolBanner(toolMode, layout.isTouch || layout.isMobile)}
              </span>
            </>
          )}
          <button
            type="button"
            onClick={() => onToolModeChange("none")}
            className="ink-btn touch-target ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--cream)] px-3 py-1 text-xs font-semibold"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2.5} />
            Done
          </button>
        </div>
      )}

      <HorizontalStrip
        stripRef={toolbarRef}
        watch={`${toolMode}:${isVisiting ? "visit" : "home"}`}
        role="toolbar"
        ariaLabel="Farm tools"
        className="ink-panel no-scrollbar flex w-full flex-nowrap items-stretch overflow-x-auto overscroll-x-contain rounded-2xl px-1 py-1"
      >
        {isVisiting
          ? VISITOR_TOOLS.map((tool) => (
              <ToolFace
                key={tool.mode}
                tool={tool}
                active={toolMode === tool.mode}
                showKeys={showKeys}
                compact={compactLabels}
                sizeClass={toolSize}
                onChoose={chooseTool}
              />
            ))
          : TOOL_GROUPS.map((group, index) => (
              <div key={group.id} className="flex shrink-0 items-stretch">
                {index > 0 && <GroupRule />}
                <div className="flex flex-col items-center justify-center px-0.5">
                  {!compactLabels && (
                    <span className="pb-0.5 text-[8px] font-semibold uppercase leading-none tracking-[0.16em] text-[var(--ink-soft)]">
                      {group.label}
                    </span>
                  )}
                  <div className="flex gap-0.5">
                    {group.tools.map((tool) => (
                      <ToolFace
                        key={tool.mode}
                        tool={tool}
                        active={toolMode === tool.mode}
                        showKeys={showKeys}
                        compact={compactLabels}
                        sizeClass={toolSize}
                        onChoose={chooseTool}
                      />
                    ))}
                  </div>
                </div>
              </div>
            ))}
      </HorizontalStrip>
    </div>
  );
}
