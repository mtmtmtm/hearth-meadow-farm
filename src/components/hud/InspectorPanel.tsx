"use client";

import { WorkshopLine } from "./BasketLines";
import { AnimalHousing } from "./PenHealth";
import { LINE_RANGE, logisticsSites, connection } from "@/sim/logistics";

import {
  ANIMAL_CATALOG,
  ANIMAL_SPECIES_LIST,
  ANIMAL_TRAIT_CATALOG,
  animalProducesMilk,
  BABY_LABELS,
  COMPANION_CATALOG,
  computeFarmhouseTier,
  FARMER_PAY_PERIOD_MS,
  CROP_CATALOG,
  CROP_IDS,
  CULTIVAR_CATALOG,
  FARMHOUSE_TIERS,
  FISH_CATALOG,
  FISH_SPECIES_LIST,
  HEARTH_MEAL_IDS,
  HEARTH_MEALS,
  getStructureFootprint,
  HARVEST_ITEM_IDS,
  HARVEST_ITEMS,
  MACHINERY_CATALOG,
  ROTATION_RECIPES,
  TRACTOR_IMPLEMENTS,
} from "@/lib/catalog";
import {
  getTile,
  resolveStructureAnchor,
  type AnimalBehaviorState,
  type AnimalInstance,
  type AnimalSex,
  type AnimalSpecies,
  type HoneyVariety,
  type CompanionInstance,
  type CompanionSpecies,
  type CropId,
  type FarmerLeaning,
  type FarmState,
  type FishSpecies,
  type HearthMealId,
  type FarmTile,
  type FarmerAgent,
  type FarmerSkillKey,
  type MachineryId,
  type PlayerAction,
  type SelectedTarget,
  type StructureInstance,
  type WindDirection,
} from "@/lib/types";
import { FootprintStamp } from "@/components/hud/FootprintStamp";
import { LivingAnimalNotes, LivingCompanionNotes, LivingFarmerNotes, LivingTileNotes } from "@/components/hud/LivingPanel";
import { useDeviceLayout } from "@/components/hud/useDeviceLayout";
import { getStyleBPreviewUrl } from "@/renderer/styleBPreviews";
import { animalEmotion, animalEmotionLabel, isAnimalNeglected } from "@/sim/animals";
import { computeCropEnvironment, isDitchFedTile, isParchedBed } from "@/sim/crops";
import { pondFishSellPrice } from "@/sim/engine";
import { eventSellMultiplier } from "@/sim/events";
import { farmerWageBreakdown } from "@/sim/progression";
import { X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

const SPECIES_PILL_LABEL: Record<AnimalSpecies, string> = {
  cow: "Cow",
  sheep: "Sheep",
  chicken: "Chicken",
  duck: "Duck",
  pig: "Pig",
  goat: "Goat",
  horse: "Horse",
  goose: "Goose",
};

const SPECIES_PILLS: Array<{ id: AnimalSpecies; label: string }> = ANIMAL_SPECIES_LIST.map((id) => ({
  id,
  label: SPECIES_PILL_LABEL[id],
}));

/** Old saves omit sex; an odd scaled variant seed reads as male. */
function animalSex(animal: AnimalInstance): AnimalSex {
  if (animal.sex === "male" || animal.sex === "female") return animal.sex;
  const scaled = Math.abs(Math.trunc(animal.variantSeed * 1_000_000));
  return scaled % 2 === 1 ? "male" : "female";
}

function milkBlockedReason(species: AnimalSpecies, sex: AnimalSex): string | null {
  if (sex !== "male" || !animalProducesMilk(species)) return null;
  if (species === "cow") return "Bulls don't give milk.";
  if (species === "goat") return "Bucks don't give milk.";
  return "Males of this herd don't give milk.";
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

const PASSIVE_BOOST_COPY = {
  soil: "Roots nearby beds and composts the soil.",
  calm: "A calm presence that steadies the nearby herd.",
  morale: "Lifts nearby crew morale and quickens their chores.",
  pest_guard: "Honks crows and curious foxes away from the pen.",
} as const;

const OPERABLE_MACHINES: ReadonlySet<string> = new Set([
  "sprinkler",
  "scarecrow",
  "tractor",
  "windmill",
  "ladybug_box",
  "owl_perch",
  "lantern",
  "water_tower",
  "greenhouse",
]);

const statusPill = "ink-pill inline-flex w-fit items-center rounded-full px-2 py-0.5 text-[10px] font-semibold";

const primaryAction =
  "ink-btn touch-target w-full rounded-full bg-[var(--forest)] px-3.5 py-2 text-xs font-semibold text-[var(--cream)] disabled:cursor-not-allowed disabled:opacity-40";
const shopAction =
  "ink-btn touch-target w-full rounded-full bg-[var(--wheat)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)]";
const secondaryAction =
  "ink-btn touch-target flex-1 rounded-full bg-[var(--cream)] px-2.5 py-2 text-xs font-medium text-[var(--ink)]";
const sellAction =
  "ink-btn touch-target flex-1 rounded-full bg-[var(--cream)] px-2.5 py-2 text-xs font-medium text-[var(--terracotta)]";

function Quiet({ text }: { text: string }) {
  return (
    <p className="line-clamp-2 text-[11px] leading-snug text-[var(--ink-soft)]" title={text}>
      {text}
    </p>
  );
}

const BEHAVIOR_LABEL: Record<AnimalBehaviorState, string> = {
  grazing: "Grazing",
  wandering: "Wandering",
  napping: "Napping",
  escaping: "Escaped",
  nibbling: "Nibbling",
  huddling: "Huddling",
  splashing: "Splashing",
  following_farmer: "Following Farmer",
  rooting: "Rooting",
  honking: "Honking",
  prancing: "Prancing",
};

export interface InspectorPanelProps {
  state: FarmState;
  selectedTarget: SelectedTarget;
  onSelectTarget: (target: SelectedTarget | null) => void;
  carryingAnimalId?: string | null;
  onStartCarryAnimal?: (animalId: string) => void;
  movingWarehouse?: boolean;
  onToggleMoveWarehouse?: () => void;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
  onOpenShop?: () => void;
  onOpenMarketFeed?: () => void;
}

const COMPANION_TITLE: Record<CompanionSpecies, string> = {
  dog: "Free-Roaming Farm Dog",
  cat: "Free-Roaming Farm Cat",
};

function CompanionPortrait({ species, alt }: { species: CompanionSpecies; alt: string }) {
  const resolved = useMemo(() => {
    try {
      return getStyleBPreviewUrl({ kind: "companion", species });
    } catch {
      return null;
    }
  }, [species]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(resolved);
  }, [resolved]);
  return (
    <span className="ink-well inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl p-0.5">
      {url ? (
        <img src={url} alt={alt} width={40} height={40} draggable={false} className="h-10 w-10 object-contain" />
      ) : (
        <span className="h-10 w-10" aria-hidden />
      )}
    </span>
  );
}

function CompanionCard({
  companion,
  isVisiting,
  onAction,
}: {
  companion: CompanionInstance;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const title = COMPANION_TITLE[companion.species];
  const accent = COMPANION_CATALOG[companion.species].accentColor;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <CompanionPortrait species={companion.species} alt={title} />
        <div className="min-w-0">
          <p className="font-serif-cozy truncate text-base font-semibold">{companion.name}</p>
          <span
            className="mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[10px] text-[var(--cream)]"
            style={{ background: accent }}
          >
            {title}
          </span>
        </div>
      </div>
      <CardSection>
        <Quiet text={companion.statusText} />
        <Meter label="Happiness" value={companion.happiness} tone={accent} />
      </CardSection>
      {!isVisiting && (
        <button
          type="button"
          className={primaryAction}
          onClick={() => onAction({ type: "pet_companion", companionId: companion.id })}
        >
          Pet {companion.name}
        </button>
      )}
    </div>
  );
}

function Meter({ label, value, tone }: { label: string; value: number; tone: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span>{label}</span>
        <span className="tabular-nums text-[var(--ink-soft)]">{pct}%</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full border border-[var(--ink)]/15 bg-[var(--parchment-deep)]">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: tone }} />
      </div>
    </div>
  );
}

function CardSection({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`ink-card flex flex-col gap-1.5 rounded-2xl p-2.5 ${className}`}>{children}</div>;
}

const LEANING_PILLS: Array<{ id: FarmerLeaning; label: string }> = [
  { id: "balanced", label: "Balanced" },
  { id: "crops", label: "Crops" },
  { id: "herd", label: "Herd" },
  { id: "pond", label: "Pond" },
  { id: "artisan", label: "Artisan" },
];

const SKILL_LABEL: Record<FarmerSkillKey, string> = {
  crops: "Crops",
  herd: "Herd",
  pond: "Pond",
  artisan: "Artisan",
};

function specialtyBadge(farmer: FarmerAgent): string {
  const keys: FarmerSkillKey[] = ["crops", "herd", "pond", "artisan"];
  let best: FarmerSkillKey = "crops";
  let bestXp = -1;
  for (const key of keys) {
    const value = farmer.xp?.[key] ?? 0;
    if (value > bestXp) {
      best = key;
      bestXp = value;
    }
  }
  const level = Math.max(1, Math.min(5, Math.floor(Math.max(0, bestXp) / 20) + 1));
  return `${SKILL_LABEL[best]} Lv ${level}`;
}

function carryLabel(farmer: FarmerAgent): string {
  const carrying = farmer.carrying;
  if (!carrying) return "Hands free";
  if (carrying.kind === "feed") return "Carrying Feed Sack";
  if (carrying.kind === "wheat_to_mill") return `Carrying ${carrying.grain ? "Sweet Corn" : "Wheat"} → Windmill`;
  if (carrying.kind === "workshop_input") {
    const item = HARVEST_ITEMS[carrying.itemId];
    const shop = MACHINERY_CATALOG[carrying.targetType]?.name ?? "workshop";
    return `Carrying ${item?.name ?? "ingredients"} -> ${shop}`;
  }
  if (carrying.kind === "merchant_trade") {
    const item = HARVEST_ITEMS[carrying.itemId];
    return `Carrying ${item?.name ?? "goods"} -> Merchant Cart`;
  }
  const item = HARVEST_ITEMS[carrying.itemId];
  return `Carrying ${carrying.quantity} ${item?.name ?? "Goods"} -> Warehouse`;
}

function PreviewWell({ url, alt }: { url: string | null; alt: string }) {
  return (
    <span className="ink-well inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl p-0.5">
      {url ? (
        <img src={url} alt={alt} width={40} height={40} draggable={false} className="h-10 w-10 object-contain" />
      ) : (
        <span className="h-10 w-10" aria-hidden />
      )}
    </span>
  );
}

function FarmerPortrait({ accent, alt }: { accent: string; alt: string }) {
  const resolved = useMemo(() => {
    try {
      return getStyleBPreviewUrl({ kind: "farmer", accentColor: accent });
    } catch {
      return null;
    }
  }, [accent]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(resolved);
  }, [resolved]);
  return <PreviewWell url={url} alt={alt} />;
}

function AnimalPortrait({ species, alt }: { species: AnimalSpecies; alt: string }) {
  const resolved = useMemo(() => {
    try {
      return getStyleBPreviewUrl({ kind: "animal", species });
    } catch {
      return null;
    }
  }, [species]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(resolved);
  }, [resolved]);
  return <PreviewWell url={url} alt={alt} />;
}

function MachineryPortrait({ id, alt }: { id: MachineryId; alt: string }) {
  const resolved = useMemo(() => {
    try {
      return getStyleBPreviewUrl({ kind: "machinery", id });
    } catch {
      return null;
    }
  }, [id]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(resolved);
  }, [resolved]);
  return <PreviewWell url={url} alt={alt} />;
}

function StructureFace({
  structure,
  title,
  children,
}: {
  structure: StructureInstance;
  title: string;
  children?: ReactNode;
}) {
  const fp = getStructureFootprint(structure.type, structure);
  const tiles = fp.w * fp.h;
  const machineryId = structure.type in MACHINERY_CATALOG ? (structure.type as MachineryId) : null;
  return (
    <div className="flex items-start gap-2">
      {machineryId ? <MachineryPortrait id={machineryId} alt={title} /> : null}
      <div className="min-w-0 flex-1">
        <p className="font-serif-cozy text-base font-semibold">{title}</p>
        <span className={`${statusPill} mt-0.5 bg-[var(--cream)] text-[var(--ink)]`}>
          <FootprintStamp w={fp.w} h={fp.h} compact showLabel={false} />
          <span className="tabular-nums">
            {fp.w}×{fp.h} · {tiles} {tiles === 1 ? "tile" : "tiles"}
          </span>
        </span>
        {children}
      </div>
    </div>
  );
}

function behaviorLabel(animal: AnimalInstance): string {
  if (animal.escaped && animal.state !== "following_farmer") return "Escaped";
  return BEHAVIOR_LABEL[animal.state];
}

function FarmerCard({
  farmer,
  state,
  isVisiting,
  onAction,
}: {
  farmer: FarmerAgent;
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const leaning = farmer.leaning ?? "balanced";
  const mood = Math.max(0, Math.min(100, Math.round(farmer.mood ?? 70)));
  const pay = crewPayLine(state, farmer);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <FarmerPortrait accent={farmer.accentColor} alt={farmer.name} />
        <div className="min-w-0">
          <p className="font-serif-cozy truncate text-base font-semibold">{farmer.name}</p>
          <div className="mt-0.5 flex flex-wrap gap-1">
            <span className={`${statusPill} bg-[var(--forest)] text-[var(--cream)]`}>Farmhand</span>
            <span className={`${statusPill} bg-[var(--stone)] text-[var(--ink)]`}>{specialtyBadge(farmer)}</span>
          </div>
        </div>
      </div>
      <Quiet text={farmer.status || "Tending the farm"} />
      {farmer.working && (farmer.workDuration ?? 0) > 0 && (
        <div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-soft)]">
            <span className="tabular-nums">
              Chore progress · {Math.max(0, (farmer.workDuration ?? 0) * (1 - (farmer.workProgress ?? 0))).toFixed(1)}s left
            </span>
            <span className="tabular-nums">{Math.round((farmer.workProgress ?? 0) * 100)}%</span>
          </div>
          <div
            className="mt-1 h-1.5 overflow-hidden rounded-full border border-[var(--ink)]/15 bg-[var(--parchment-deep)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((farmer.workProgress ?? 0) * 100)}
            aria-label={`Chore progress, ${Math.max(0, (farmer.workDuration ?? 0) * (1 - (farmer.workProgress ?? 0))).toFixed(1)} seconds left`}
          >
            <div
              className="h-full rounded-full bg-[var(--forest)]"
              style={{ width: `${Math.round((farmer.workProgress ?? 0) * 100)}%` }}
            />
          </div>
        </div>
      )}
      {farmer.ridingTractor && (
        <p className="text-xs font-semibold text-[var(--forest)]">Driving Vintage Tractor</p>
      )}
      {farmer.ridingTractor && farmer.hitchedImplement && (
        <span className={`${statusPill} bg-[var(--wheat)] text-[var(--ink)]`}>
          Hitched: {TRACTOR_IMPLEMENTS[farmer.hitchedImplement].name}
        </span>
      )}
      <CardSection>
        <span className={`${statusPill} max-w-full bg-[var(--wheat)] text-[var(--ink)]`}>{carryLabel(farmer)}</span>
        <p className={`text-[11px] leading-snug ${pay.warning ? "font-semibold text-[var(--terracotta)]" : "text-[var(--ink-soft)]"}`}>
          {pay.line}
        </p>
        <Meter label="Mood" value={mood} tone="#e6a83a" />
      </CardSection>
      <div className="ink-card flex flex-col gap-1.5 rounded-2xl p-2.5">
        <p className="text-[11px] font-semibold">Leaning</p>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Farmer leaning">
          {LEANING_PILLS.map((pill) => {
            const on = leaning === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={on}
                disabled={isVisiting}
                className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
                  on ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
                onClick={() => onAction({ type: "set_farmer_leaning", farmerId: farmer.id, leaning: pill.id })}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>
      {state.living && <LivingFarmerNotes state={state} farmer={farmer} isVisiting={isVisiting} onAction={onAction} />}
    </div>
  );
}

function AnimalCard({
  state,
  animal,
  carryingAnimalId,
  isVisiting,
  onAction,
  onStartCarryAnimal,
}: {
  state: FarmState;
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
  const sex = animalSex(animal);
  const milkBlock = milkBlockedReason(animal.species, sex);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <AnimalPortrait species={animal.species} alt={animal.name} />
        <div className="min-w-0">
        <p className="font-serif-cozy text-base font-semibold">{animal.name}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          <p className="text-[11px] text-[var(--ink-soft)]">{def.name}</p>
          <span
            className={`${statusPill} ${
              sex === "female" ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--wheat)] text-[var(--ink)]"
            }`}
          >
            {sex === "female" ? "Female" : "Male"}
          </span>
          {isAnimalNeglected(animal) && (
            <span className={`${statusPill} bg-[var(--terracotta)] text-[var(--cream)]`}>Hungry</span>
          )}
          {(() => {
            const emotion = animalEmotion(animal);
            return (
              <span
                className={`${statusPill} emotion-${emotion}`}
                title={`${animalEmotionLabel(emotion)} · happiness ${Math.round(animal.happiness ?? 0)}`}
              >
                {animalEmotionLabel(emotion)}
              </span>
            );
          })()}
        </div>
        {(animal.traits?.length ?? 0) > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {animal.traits?.map((trait) => {
              const info = ANIMAL_TRAIT_CATALOG[trait];
              return (
                <span
                  key={trait}
                  className="ink-pill rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{ background: info.accentColor }}
                  title={info.description}
                >
                  {info.label}
                </span>
              );
            })}
          </div>
        )}
        <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">
          Gen <span className="tabular-nums">{animal.generation ?? 1}</span>
          {animal.parents ? ` · Parents: ${animal.parents[0]} & ${animal.parents[1]}` : ""}
        </p>
        {animal.isBaby && (
          <div className="mt-1">
            <span className={`${statusPill} bg-[var(--wheat)] text-[var(--ink)]`}>
              Baby {BABY_LABELS[animal.species]} · {grown}% grown
            </span>
            <div className="mt-1">
              <Meter label="Growing up" value={grown} tone={def.accentColor} />
            </div>
          </div>
        )}
        </div>
      </div>

      {!inside && <span className={`${statusPill} bg-[var(--terracotta)] text-[var(--cream)]`}>Outside Pen — can escape!</span>}
      <AnimalHousing state={state} animal={animal} onAction={isVisiting || carryingAnimalId ? undefined : onAction} />

      <CardSection>
        <Meter label="Happiness" value={animal.happiness} tone="#6ea45e" />
        <Meter label="Hunger / Fed" value={animal.hunger} tone="#e6a83a" />
        {!animal.isBaby && milkBlock && (
          <div className="flex flex-col gap-1">
            <span className={`${statusPill} bg-[var(--parchment-deep)] text-[var(--ink)]`}>Collect milk unavailable</span>
            <Quiet text={milkBlock} />
          </div>
        )}
        {!animal.isBaby && !milkBlock && def.productId && (
          <div>
            <Meter
              label={animal.productReady ? "Ready to collect!" : `${def.productName ?? "Goods"}: ${productPct}%`}
              value={animal.productReady ? 100 : productPct}
              tone={def.accentColor}
            />
          </div>
        )}
        {def.passiveBoost && <Quiet text={PASSIVE_BOOST_COPY[def.passiveBoost]} />}
      </CardSection>

      <p className="text-xs font-medium">{behaviorLabel(animal)}</p>
      <LivingAnimalNotes state={state} animal={animal} />

      {!isVisiting && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            className={`ink-btn touch-target rounded-full px-3.5 py-2 text-xs font-semibold ${
              carryingThis ? "text-[var(--forest)]" : "text-[var(--cream)]"
            }`}
            style={{ background: carryingThis ? "var(--wheat)" : "var(--forest)", color: carryingThis ? "var(--forest)" : "var(--cream)" }}
            onClick={() => onStartCarryAnimal?.(animal.id)}
          >
            {carryingThis ? "Click inside a pen to drop… (Cancel)" : "Pick Up & Move"}
          </button>
          <div className="flex gap-1.5">
            <button
              type="button"
              className={secondaryAction}
              onClick={() => onAction({ type: "interact_animal", animalId: animal.id })}
            >
              Pet
            </button>
            <button
              type="button"
              className={sellAction}
              title={`Sell ${animal.name}`}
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

const SOIL_NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function contiguousGroundTiles(
  state: FarmState,
  x: number,
  z: number,
  ground: FarmTile["ground"]
): Array<{ x: number; z: number }> {
  const origin = getTile(state, x, z);
  if (!origin || origin.ground !== ground) return [{ x, z }];
  const tiles: Array<{ x: number; z: number }> = [];
  const seen = new Set<string>();
  const queue: Array<{ x: number; z: number }> = [{ x, z }];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (!current) continue;
    const key = `${current.x},${current.z}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const tile = getTile(state, current.x, current.z);
    if (!tile || tile.ground !== ground || !state.unlockedParcels.includes(tile.parcelId)) continue;
    tiles.push(current);
    for (const [dx, dz] of SOIL_NEIGHBORS) {
      queue.push({ x: current.x + dx, z: current.z + dz });
    }
  }
  return tiles.length > 0 ? tiles : [{ x, z }];
}

function contiguousSoilTiles(state: FarmState, x: number, z: number): Array<{ x: number; z: number }> {
  return contiguousGroundTiles(state, x, z, "soil");
}

function contiguousPondTiles(state: FarmState, x: number, z: number): Array<{ x: number; z: number }> {
  return contiguousGroundTiles(state, x, z, "water");
}

const WIND_STEP: Record<WindDirection, readonly [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

const WIND_WORD: Record<WindDirection, string> = {
  N: "north",
  E: "east",
  S: "south",
  W: "west",
};

/** Chebyshev aura from every tile of a placed machine, including a 2×2 footprint. */
function auraNear(state: FarmState, x: number, z: number, type: "greenhouse" | "beehive"): boolean {
  const radius = MACHINERY_CATALOG[type].radius;
  for (const tile of state.tiles) {
    if (tile.structure?.type !== type) continue;
    if (!state.unlockedParcels.includes(tile.parcelId)) continue;
    if (Math.max(Math.abs(tile.x - x), Math.abs(tile.z - z)) <= radius) return true;
  }
  return false;
}

const HONEY_VARIETY_LABEL: Record<HoneyVariety, string> = {
  meadow: "Meadow",
  sunflower: "Sunflower",
  blossom: "Blossom",
  lavender: "Lavender",
};

function mealIngredients(mealId: HearthMealId): string {
  return HEARTH_MEALS[mealId].ingredients
    .map((item) => `${item.qty} ${HARVEST_ITEMS[item.itemId]?.name ?? "goods"}`)
    .join(" · ");
}

function mealStocked(state: FarmState, mealId: HearthMealId): boolean {
  return HEARTH_MEALS[mealId].ingredients.every((item) => (state.inventory.harvest[item.itemId] ?? 0) >= item.qty);
}

/** A hedgerow shelters the four tiles on its downwind side. */
function tileIsWindbreakSheltered(state: FarmState, x: number, z: number): boolean {
  const wind = state.clock.windDirection ?? "E";
  const step = WIND_STEP[wind];
  const dx = step[0];
  const dz = step[1];
  for (let stepIndex = 1; stepIndex <= 4; stepIndex += 1) {
    const hedge = getTile(state, x - dx * stepIndex, z - dz * stepIndex);
    if (hedge?.structure?.type === "hedgerow") return true;
  }
  return false;
}

function fieldCropStatus(tile: FarmTile): string {
  if (tile.onFire && !tile.crop) return "On Fire";
  if (!tile.crop && tile.flooded && tile.ground !== "soil") return "Flooded Ground";
  if (!tile.crop && tile.ground === "grass") return "Meadow Grass";
  if (!tile.crop && tile.ground === "meadow_flower") return "Wildflowers";
  if (!tile.crop) return "Empty Tilled Field";
  const name = CROP_CATALOG[tile.crop.id].name;
  const pct = Math.round(tile.crop.growth * 100);
  const ripe = tile.crop.growth >= 0.999 ? " · Ripe" : "";
  return `${name} · ${pct}% grown${ripe}`;
}

function FieldCard({
  state,
  x,
  z,
  isVisiting,
  onAction,
}: {
  state: FarmState;
  x: number;
  z: number;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const tile = getTile(state, x, z);
  const spotKey = `${x},${z}`;
  const [tileOnly, setTileOnly] = useState(false);
  const [syncedSpot, setSyncedSpot] = useState(spotKey);
  if (syncedSpot !== spotKey) {
    setSyncedSpot(spotKey);
    setTileOnly(false);
  }

  if (!tile) return <p className="text-sm">That field has slipped out of the meadow.</p>;

  if (tile.ground === "water") {
    return (
      <PondCard state={state} x={x} z={z} isVisiting={isVisiting} onAction={onAction} tileOnly={tileOnly} setTileOnly={setTileOnly} />
    );
  }

  if (tile.ground !== "soil") {
    return (
      <div className="flex flex-col gap-1">
        <p className="font-serif-cozy text-base font-semibold">{fieldCropStatus(tile)}</p>
        <p className="text-[11px] text-[var(--ink-soft)]">
          Meadow tile · <span className="tabular-nums">{x}, {z}</span>
        </p>
        {(tile.ground === "grass" || tile.ground === "meadow_flower") && !tile.crop && (
          <p className="text-[11px] leading-snug text-[var(--ink)]">
            Till this spot with the Field tool and it becomes a bed you can assign.
          </p>
        )}
        {tile.flooded && (
          <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
            Storm water is standing here. It should leave a little fertile silt when it soaks away.
          </p>
        )}
        <DitchNote tile={tile} />
      </div>
    );
  }

  const environment = computeCropEnvironment(state, tile, Date.now());
  const speed = Number.isFinite(environment.multiplier) ? environment.multiplier.toFixed(1) : "1.0";
  const assigned: CropId | "anything" = tile.plannedCrop && tile.plannedCrop !== "anything" ? tile.plannedCrop : "anything";
  const moisture = Math.round(Math.max(0, Math.min(1, tile.moisture)) * 100);
  const rotation = tile.rotationPlan ?? null;
  const rotationLength = rotation?.length ?? 0;
  const rotationIndex = rotationLength > 0 ? ((tile.rotationIndex ?? 0) % rotationLength + rotationLength) % rotationLength : 0;
  const rotationStep = rotation?.[rotationIndex];
  const activeRecipe =
    ROTATION_RECIPES.find(
      (recipe) =>
        !!rotation && recipe.steps.length === rotation.length && recipe.steps.every((cropId, index) => rotation[index] === cropId)
    )?.id ?? "none";
  const irrigated = isDitchFedTile(state, tile);
  const sheltered = tileIsWindbreakSheltered(state, x, z);
  const cultivar = tile.crop?.cultivar ? CULTIVAR_CATALOG[tile.crop.cultivar] : undefined;
  const conservatory = auraNear(state, x, z, "greenhouse");
  const apiary = auraNear(state, x, z, "beehive");
  const parched = isParchedBed(tile);
  const fieldPills = irrigated || sheltered || !!cultivar || conservatory || apiary || parched;

  const recipeTiles = () => (tileOnly ? [{ x, z }] : contiguousSoilTiles(state, x, z));

  const assign = (crop: CropId | "anything") => {
    if (isVisiting) return;
    const tiles = tileOnly ? [{ x, z }] : contiguousSoilTiles(state, x, z);
    onAction({ type: "set_field_crop", tiles, crop });
  };

  const openBed = !tile.crop;
  return (
    <div className="flex flex-col gap-2">
      <div className={openBed ? "order-1" : undefined}>
        <p className="font-serif-cozy text-base font-semibold">{openBed ? "Open tilled bed" : fieldCropStatus(tile)}</p>
        <p className="text-[11px] text-[var(--ink-soft)]">
          Field plot · <span className="tabular-nums">{x}, {z}</span>
        </p>
        {openBed && (
          <p className="pt-1 text-[11px] leading-snug text-[var(--ink)]">
            Choose a crop in Field assign. Drag the Field tool and the crew plants it.
          </p>
        )}
        {tile.crop && <Quiet text={CROP_CATALOG[tile.crop.id].description} />}
        <DitchNote tile={tile} />
        {fieldPills && (
          <div className="mt-1 flex flex-wrap gap-1">
            {cultivar && (
              <span className="ink-pill rounded-full bg-[#f3d48a] px-2 py-0.5 text-[10px] font-semibold text-[#6a4a12]">
                ✦ {cultivar.name}
              </span>
            )}
            {conservatory && (
              <span className="ink-pill rounded-full bg-[#7FA96B] px-2 py-0.5 text-[10px] font-semibold text-[var(--cream)]">
                Conservatory Warmth
              </span>
            )}
            {apiary && (
              <span className="ink-pill rounded-full bg-[#E6A83A] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink)]">
                Apiary Pollinated
              </span>
            )}
            {irrigated && <span className="ink-pill rounded-full bg-[#6FAAA0] px-2 py-0.5 text-[10px] font-semibold">Irrigated</span>}
            {sheltered && (
              <span className="ink-pill rounded-full bg-[var(--forest)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cream)]">
                Windbreak Sheltered
              </span>
            )}
            {parched && (
              <span className="ink-pill rounded-full bg-[var(--terracotta)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cream)]">
                Parched
              </span>
            )}
          </div>
        )}
      </div>
      <CardSection className={openBed ? "order-3" : ""}>
        <Meter label="Soil Moisture" value={moisture} tone="#6faaa0" />
        <FieldSoil tile={tile} />
      </CardSection>
      <div className={`ink-card rounded-2xl p-2.5 ${openBed ? "order-4" : ""}`}>
        <p className="text-xs font-semibold">
          Growth Speed: <span className="tabular-nums">{speed}×</span>
        </p>
        {environment.factors.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {environment.factors.map((factor) => (
              <span key={factor} className="rounded-full bg-[var(--wheat)] px-2 py-0.5 text-[10px]">
                {factor}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className={`ink-card flex flex-col gap-1.5 rounded-2xl p-2.5 ${openBed ? "order-2" : ""}`}>
        <p className="font-serif-cozy text-sm font-semibold">Field assign</p>
        <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
          {assigned === "anything" ? "Anything the crew has seed for." : `Crew plants ${CROP_CATALOG[assigned].name}.`}
          {tileOnly ? " This tile only." : " The whole connected patch."}
        </p>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Field assign">
          <button
            type="button"
            aria-pressed={assigned === "anything"}
            disabled={isVisiting}
            className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
              assigned === "anything" ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
            }`}
            onClick={() => assign("anything")}
          >
            Anything
          </button>
          {CROP_IDS.map((id) => {
            const crop = CROP_CATALOG[id];
            const on = assigned === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                disabled={isVisiting}
                title={`${crop.name} · ${state.inventory.seeds[id] ?? 0} seeds`}
                className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
                  on ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
                onClick={() => assign(id)}
              >
                {crop.name}
              </button>
            );
          })}
        </div>
        <div className="flex gap-1" role="group" aria-label="Where the plan applies">
          <button
            type="button"
            aria-pressed={!tileOnly}
            disabled={isVisiting}
            title="Changes the whole connected tilled patch"
            className={`ink-btn touch-target flex-1 rounded-full px-2.5 py-1 text-xs ${
              !tileOnly ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
            }`}
            onClick={() => setTileOnly(false)}
          >
            Whole patch
          </button>
          <button
            type="button"
            aria-pressed={tileOnly}
            disabled={isVisiting}
            title="Changes this plot alone"
            className={`ink-btn touch-target flex-1 rounded-full px-2.5 py-1 text-xs ${
              tileOnly ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
            }`}
            onClick={() => setTileOnly(true)}
          >
            This tile
          </button>
        </div>
      </div>
      <div className={`ink-card flex flex-col gap-1.5 rounded-2xl p-2.5 ${openBed ? "order-5" : ""}`}>
        <p className="text-[11px] font-semibold">Crop Rotation Recipe</p>
        {rotationLength > 0 && (
          <p className="text-[11px] text-[var(--ink-soft)]">
            Step <span className="tabular-nums">{rotationIndex + 1}</span> of{" "}
            <span className="tabular-nums">{rotationLength}</span>
            {rotationStep ? ` · ${CROP_CATALOG[rotationStep].name}` : ""}
          </p>
        )}
        <div className="flex flex-wrap gap-1" role="group" aria-label="Crop rotation recipe">
          <button
            type="button"
            aria-pressed={activeRecipe === "none"}
            disabled={isVisiting}
            className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
              activeRecipe === "none" ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
            }`}
            onClick={() => onAction({ type: "set_rotation_recipe", tiles: recipeTiles(), recipe: null })}
          >
            None
          </button>
          {ROTATION_RECIPES.map((recipe) => {
            const on = activeRecipe === recipe.id;
            return (
              <button
                key={recipe.id}
                type="button"
                aria-pressed={on}
                disabled={isVisiting}
                title={recipe.tagline}
                className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
                  on ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
                onClick={() => onAction({ type: "set_rotation_recipe", tiles: recipeTiles(), recipe: recipe.steps })}
              >
                {recipe.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function PondCard({
  state,
  x,
  z,
  isVisiting,
  onAction,
  tileOnly,
  setTileOnly,
}: {
  state: FarmState;
  x: number;
  z: number;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
  tileOnly: boolean;
  setTileOnly: (value: boolean) => void;
}) {
  const tile = getTile(state, x, z);
  if (!tile || tile.ground !== "water") return <p className="text-sm">That pond has dried up.</p>;
  const fish = tile.fish;
  const assigned: FishSpecies | null = tile.plannedFish && FISH_CATALOG[tile.plannedFish] ? tile.plannedFish : null;
  const ready = !!fish && fish.growth >= 0.999;
  const title = fish
    ? `${FISH_CATALOG[fish.species].name} · ${Math.round(fish.growth * 100)}% grown${ready ? " · Ready to net" : ""}`
    : "Open pond water";
  const assign = (species: FishSpecies | null) => {
    if (isVisiting) return;
    const tiles = tileOnly ? [{ x, z }] : contiguousPondTiles(state, x, z);
    onAction({ type: "set_pond_fish", tiles, species });
  };
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="font-serif-cozy text-base font-semibold">{title}</p>
        <p className="text-[11px] text-[var(--ink-soft)]">
          Pond · <span className="tabular-nums">{x}, {z}</span>
        </p>
        {fish && <Quiet text={FISH_CATALOG[fish.species].description} />}
        {!fish && (
          <p className="pt-1 text-[11px] leading-snug text-[var(--ink)]">
            Pick a fish below. The crew restocks this water and buys the fry for you.
          </p>
        )}
        {ready && (
          <p className="pt-1 text-[11px] leading-snug text-[var(--ink)]">
            It&apos;s ready. Send a farmer to net it, or switch to the Fish tool.
          </p>
        )}
      </div>
      {fish && (
        <CardSection>
          <Meter label="Growth" value={Math.round(Math.max(0, Math.min(1, fish.growth)) * 100)} tone="#6faaa0" />
          <Meter label="Fed" value={Math.round(Math.max(0, Math.min(1, fish.fedBoost ?? 0)) * 100)} tone="#e6a83a" />
          {!isVisiting && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {ready && (
                <button
                  type="button"
                  className={primaryAction}
                  onClick={() => onAction({ type: "add_plans", plans: [{ kind: "harvest", x, z }] })}
                >
                  Send farmer to net
                </button>
              )}
              <button
                type="button"
                className={sellAction}
                onClick={() => onAction({ type: "sell_pond_fish", x, z })}
              >
                Sell · {pondFishSellPrice(state, fish.species, fish.growth, eventSellMultiplier(state, Date.now()))}c
              </button>
            </div>
          )}
        </CardSection>
      )}
      <div className="ink-card flex flex-col gap-1.5 rounded-2xl p-2.5">
        <p className="font-serif-cozy text-sm font-semibold">Farm which fish?</p>
        <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
          {assigned ? `Crew restocks ${FISH_CATALOG[assigned].name}.` : "No fry planned yet."}
          {tileOnly ? " This tile only." : " The whole pond."}
        </p>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Assigned Fish Plan">
          <button
            type="button"
            aria-pressed={assigned === null}
            disabled={isVisiting}
            className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
              assigned === null ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
            }`}
            onClick={() => assign(null)}
          >
            None
          </button>
          {FISH_SPECIES_LIST.map((species) => {
            const fishDef = FISH_CATALOG[species];
            const on = assigned === species;
            return (
              <button
                key={species}
                type="button"
                aria-pressed={on}
                disabled={isVisiting}
                title={`${fishDef.name} · ${state.inventory.fishFry?.[species] ?? 0} fry · ${fishDef.fryCost}c`}
                className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
                  on ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
                onClick={() => assign(species)}
              >
                {fishDef.name}
              </button>
            );
          })}
        </div>
        <div className="flex gap-1" role="group" aria-label="Where the fish plan applies">
          <button
            type="button"
            aria-pressed={!tileOnly}
            disabled={isVisiting}
            title="Changes the whole connected pond"
            className={`ink-btn touch-target flex-1 rounded-full px-2.5 py-1 text-xs ${
              !tileOnly ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
            }`}
            onClick={() => setTileOnly(false)}
          >
            Whole pond
          </button>
          <button
            type="button"
            aria-pressed={tileOnly}
            disabled={isVisiting}
            title="Changes this water tile alone"
            className={`ink-btn touch-target flex-1 rounded-full px-2.5 py-1 text-xs ${
              tileOnly ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
            }`}
            onClick={() => setTileOnly(true)}
          >
            This tile
          </button>
        </div>
      </div>
    </div>
  );
}

function DitchNote({ tile }: { tile: FarmTile }) {
  if (!tile.hasDitch) return null;
  if (tile.ditchClogged) {
    return (
      <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
        This ditch cuts across the bed, crop and all. Silt has clogged it — the Ditch tool clears it so Brass Sprinklers can drink again.
      </p>
    );
  }
  if (tile.ditchWet) {
    return (
      <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
        {tile.crop
          ? "This ditch cuts across the planted bed. The crop stays, and the flow feeds nearby Brass Sprinklers."
          : "A flowing ditch. It can cut across planted soil, and it feeds nearby Brass Sprinklers."}
      </p>
    );
  }
  return (
    <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
      A dry ditch can still cut across planted soil. Connect it to a pond, Shoreline Pump, or Cedar Water Tower so Brass Sprinklers can mist.
    </p>
  );
}

function FieldSoil({ tile }: { tile: FarmTile }) {
  const fertility = Math.max(0, Math.min(1, tile.fertility ?? 0.72));
  const fertWord = fertility >= 0.75 ? "Rich" : fertility >= 0.45 ? "Healthy" : "Tired";
  const tone = fertility >= 0.75 ? "#355137" : fertility >= 0.45 ? "#6ea45e" : "#b84b3d";
  const rotated = !!tile.lastCropId && !!tile.crop && tile.lastCropId !== tile.crop.id;
  return (
    <div className="flex flex-col gap-1.5">
      <Meter label={`Soil Fertility · ${fertWord}`} value={Math.round(fertility * 100)} tone={tone} />
      {rotated && (
        <span className="inline-flex w-fit rounded-full bg-[var(--wheat)] px-2 py-0.5 text-[10px]">Rotated (+15%)</span>
      )}
      {tile.crop?.isGiant && (
        <p className="rounded-xl bg-[#f3d48a] px-2 py-1 text-center text-xs font-semibold tracking-wide text-[#6a4a12]">
          GIANT PRIZE CROP!
        </p>
      )}
    </div>
  );
}

function workshopBatchLabel(structure: StructureInstance): string {
  const batch = structure.batchState ?? "idle";
  if (batch === "processing") {
    const pct = Math.round(Math.max(0, Math.min(1, structure.batchProgress ?? 0)) * 100);
    const verb = structure.type === "creamery" ? "Aging" : structure.type === "smokehouse" ? "Smoking" : "Simmering";
    return `${verb} · ${pct}%`;
  }
  if (batch === "ready") return "Ready on the sill!";
  if (batch === "inputs_waiting") return "Ingredients waiting";
  return "Idle";
}

function scheduleOperate(onAction: (action: PlayerAction) => void, x: number, z: number) {
  onAction({ type: "add_plans", plans: [{ kind: "operate_machine", x, z }] });
}

/** Wet ditches orthogonally touching a building footprint, outside the footprint itself. */
function wetDitchesAroundFootprint(state: FarmState, ax: number, az: number, w: number, h: number): number {
  const seen = new Set<string>();
  let count = 0;
  const steps: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let dz = 0; dz < h; dz += 1) {
    for (let dx = 0; dx < w; dx += 1) {
      for (const [ox, oz] of steps) {
        const nx = ax + dx + ox;
        const nz = az + dz + oz;
        if (nx >= ax && nx < ax + w && nz >= az && nz < az + h) continue;
        const id = `${nx},${nz}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const tile = getTile(state, nx, nz);
        if (tile?.hasDitch && tile.ditchWet && !tile.ditchClogged) count += 1;
      }
    }
  }
  return count;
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
        className={`${statusPill} ${
          active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--parchment-deep)] text-[var(--ink)]"
        }`}
      >
        {active ? `Active / Boosted · ${seconds}s` : "Ready / Idle"}
      </span>
      {charge != null && <Meter label="Charge" value={charge} tone="#6faaa0" />}
      <Quiet text={description} />
    </div>
  );
}

function FarmhouseTierNote({ state }: { state: FarmState }) {
  const tier = state.farmhouseTier ?? computeFarmhouseTier(state);
  const current = FARMHOUSE_TIERS.find((entry) => entry.tier === tier);
  const next = FARMHOUSE_TIERS.find((entry) => entry.tier > tier);
  return (
    <p className="text-[11px]">
      <span className="font-semibold">{current?.name ?? "Timber Cottage"}</span>
      <span className="text-[var(--ink-soft)]">{next ? ` · Next: ${next.name}` : " · Fully grown"}</span>
    </p>
  );
}

function BuildingCard({
  state,
  x: hitX,
  z: hitZ,
  isVisiting,
  onAction,
  onOpenShop,
  onOpenMarketFeed,
  movingWarehouse,
  onToggleMoveWarehouse,
}: {
  state: FarmState;
  x: number;
  z: number;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
  onOpenShop?: () => void;
  onOpenMarketFeed?: () => void;
  movingWarehouse?: boolean;
  onToggleMoveWarehouse?: () => void;
}) {
  const anchorTile = resolveStructureAnchor(state, hitX, hitZ);
  const x = anchorTile?.x ?? hitX;
  const z = anchorTile?.z ?? hitZ;
  const tile = getTile(state, x, z);
  const structure = tile?.structure;
  if (!tile || !structure) {
    return <p className="text-sm">Nothing built here.</p>;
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
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Animal House">
          <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">
            {sheltered} {sheltered === 1 ? "animal" : "animals"} sheltered nearby
          </p>
        </StructureFace>
        <p className="text-[11px] font-semibold">
          Assigned species:{" "}
          {assigned.length === 0
            ? "None"
            : assigned.map((id) => SPECIES_PILLS.find((pill) => pill.id === id)?.label ?? id).join(", ")}
        </p>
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
                className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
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
    const sites = logisticsSites(state);
    const lines = sites.shops.filter(shop => shop.structure?.line?.enabled && connection(sites, shop).hub === tile);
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
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Farm Warehouse">
          <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">{total} stored goods</p>
          <p className="text-[11px]">Feed sacks: {state.inventory.feed ?? 0}</p>
        </StructureFace>
        <p className="rounded-xl bg-[var(--parchment-deep)] p-2 text-xs">
          <strong>Basket lines · {lines.length} connected</strong><br />
          Select a kitchen, creamery or smokehouse within {LINE_RANGE} tiles to automate hauling. Check Map lenses → Logistics for coverage.
        </p>
        {top.length > 0 ? (
          <ul className="flex flex-col gap-0.5 text-[11px]">
            {top.map((item) => (
              <li key={item.id}>
                {item.name} · {item.qty}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] leading-snug text-[var(--ink)]">
            The shelves are bare. Harvest one ripe bed and the first sack lands here.
          </p>
        )}
        {!isVisiting && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className={shopAction}
              onClick={() => onOpenMarketFeed?.()}
            >
              Open Market &amp; Feed
            </button>
            {onToggleMoveWarehouse && (
              <button
                type="button"
                className={movingWarehouse ? primaryAction : secondaryAction}
                onClick={() => onToggleMoveWarehouse()}
              >
                {movingWarehouse ? "Cancel Move" : "Move Warehouse"}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (structure.type === "fishing_booth") {
    const now = Date.now();
    const until = structure.activeUntil ?? 0;
    const active = until > now;
    const seconds = active ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
    let fishCount = 0;
    for (let dz = -5; dz <= 5; dz += 1) {
      for (let dx = -5; dx <= 5; dx += 1) {
        const nearby = getTile(state, x + dx, z + dz);
        if (nearby?.ground === "water" && nearby.fish) fishCount += 1;
      }
    }
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Fishing Booth">
          <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">Nearby pond fish: {fishCount}</p>
        </StructureFace>
        <span
          className={`${statusPill} ${
            active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--parchment-deep)] text-[var(--ink)]"
          }`}
        >
          {active ? `+55% Fish Growth (Active) · ${seconds}s` : "+35% Fish Growth (Passive)"}
        </span>
        <Quiet text={MACHINERY_CATALOG.fishing_booth.description} />
        {!isVisiting && (
          <button
            type="button"
            className={primaryAction}
            onClick={() => scheduleOperate(onAction, x, z)}
          >
            Send Farmer to Fish
          </button>
        )}
      </div>
    );
  }

  if (structure.type === "trough") {
    const fill = Math.round((structure.feedLevel ?? 0) * 100);
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Hay & Water Trough" />
        <Meter label={`${fill}% full`} value={fill} tone="#d69e52" />
        {!isVisiting && (
          <button
            type="button"
            className={primaryAction}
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
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Farmhouse">
          <p className="pt-0.5 text-[11px]">{state.name}</p>
          <FarmhouseTierNote state={state} />
          <p className="text-[11px] text-[var(--ink-soft)]">
            {state.farmers.length} {state.farmers.length === 1 ? "farmhand" : "farmhands"} · {state.unlockedParcels.length}{" "}
            unlocked {state.unlockedParcels.length === 1 ? "parcel" : "parcels"}
          </p>
        </StructureFace>
        <HearthKitchen state={state} isVisiting={isVisiting} onAction={onAction} />
        {!isVisiting && (
          <button type="button" className={shopAction} onClick={() => onOpenShop?.()}>
            Open Shop
          </button>
        )}
      </div>
    );
  }

  if (structure.type === "hedgerow") {
    const wind = state.clock.windDirection ?? "E";
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Hedgerow Windbreak" />
        <p className="text-[11px] leading-snug">Shelters 4 tiles {WIND_WORD[wind]}.</p>
        <span
          className={`${statusPill} ${
            structure.overgrown ? "bg-[var(--wheat)] text-[var(--ink)]" : "bg-[var(--forest)] text-[var(--cream)]"
          }`}
        >
          {structure.overgrown ? "Overgrown — needs a trim" : "Neatly trimmed"}
        </span>
      </div>
    );
  }

  if (structure.type === "water_pump") {
    const pumping = (structure.activeUntil ?? 0) > Date.now() || (structure.charge ?? 0) > 0.2;
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Shoreline Pump" />
        <span
          className={`${statusPill} ${
            pumping ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--parchment-deep)] text-[var(--ink)]"
          }`}
        >
          {pumping ? "Irrigation boost on" : "Ready beside the pond"}
        </span>
        <Quiet text={MACHINERY_CATALOG.water_pump.description} />
      </div>
    );
  }

  if (structure.type === "gate") {
    const open = structure.isOpen === true;
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Gate" />
        <Quiet
          text={
            open
              ? "Open gate. This pen is unsealed and the herd can wander out."
              : "Closed gate. This pen stays sealed."
          }
        />
        {!isVisiting && (
          <button
            type="button"
            className={primaryAction}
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
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Fence" />
        <span
          className={`${statusPill} ${
            damaged ? "bg-[var(--terracotta)] text-[var(--cream)]" : "bg-[var(--forest)] text-[var(--cream)]"
          }`}
        >
          {damaged ? "Loosened by storm!" : "Intact"}
        </span>
        {!isVisiting && damaged && (
          <button
            type="button"
            className={primaryAction}
            onClick={() => onAction({ type: "add_plans", plans: [{ kind: "fence", x, z }] })}
          >
            Schedule Repair
          </button>
        )}
      </div>
    );
  }

  if (
    (structure.type === "preserves_kitchen" || structure.type === "creamery" || structure.type === "smokehouse") &&
    structure.type in MACHINERY_CATALOG
  ) {
    const def = MACHINERY_CATALOG[structure.type];
    const batch = structure.batchState ?? "idle";
    const progress = Math.round(Math.max(0, Math.min(1, structure.batchProgress ?? 0)) * 100);
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title={def.name} />
        {!structure.line?.enabled && <span
          className={`${statusPill} ${
            batch === "ready"
              ? "bg-[var(--wheat)] text-[var(--ink)]"
              : batch === "processing"
                ? "bg-[var(--forest)] text-[var(--cream)]"
                : "bg-[var(--parchment-deep)] text-[var(--ink)]"
          }`}
        >
          {workshopBatchLabel(structure)}
        </span>}
        {batch === "processing" && <Meter label="Batch" value={progress} tone={def.accentColor} />}
        <WorkshopLine state={state} shop={tile} readOnly={isVisiting} onAction={onAction} />
        {!isVisiting && (!structure.line?.enabled || batch === "processing") && (
          <button
            type="button"
            className={primaryAction}
            onClick={() => scheduleOperate(onAction, x, z)}
          >
            Send Farmer to Tend
          </button>
        )}
      </div>
    );
  }

  if (structure.type === "farm_stand") {
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Roadside Farm Stand" />
        <p className="text-[11px] leading-snug">Villagers browse and buy at +15%.</p>
      </div>
    );
  }

  if (structure.type === "bench") {
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Cozy Timber Bench" />
        <p className="text-[11px] leading-snug">Farmhands and pets gather here.</p>
      </div>
    );
  }

  if (structure.type === "beehive") {
    const fill = Math.round(Math.max(0, Math.min(1, structure.honeyProgress ?? 0)) * 100);
    const ready = (structure.honeyProgress ?? 0) >= 1;
    const variety = HONEY_VARIETY_LABEL[structure.honeyVariety ?? "meadow"];
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Cedar Apiary" />
        <span className={`${statusPill} bg-[#E6A83A] text-[var(--ink)]`}>{variety}</span>
        <Meter label="Honey" value={fill} tone="#E6A83A" />
        <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
          {ready ? "Honey ready to collect!" : "The bees are still filling the frames."}
        </p>
        {!isVisiting && ready && (
          <button
            type="button"
            className={primaryAction}
            onClick={() => onAction({ type: "collect_honey", x, z })}
          >
            Collect Honey
          </button>
        )}
      </div>
    );
  }

  if (structure.type === "compost_bin") {
    const cured = Math.round(Math.max(0, Math.min(1, structure.compostCharge ?? 0)) * 100);
    const ready = (structure.compostCharge ?? 0) >= 0.5;
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title="Compost Tumbler" />
        <Meter label="Compost maturity" value={cured} tone="#68483D" />
        <span
          className={`${statusPill} ${
            ready ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--parchment-deep)] text-[var(--ink)]"
          }`}
        >
          {ready ? "Ready to enrich soil" : "Still curing"}
        </span>
        <Quiet text={MACHINERY_CATALOG.compost_bin.description} />
      </div>
    );
  }

  if (OPERABLE_MACHINES.has(structure.type) && structure.type in MACHINERY_CATALOG) {
    const def = MACHINERY_CATALOG[structure.type as MachineryId];
    if (structure.type === "water_tower") {
      const pressurized = (structure.activeUntil ?? 0) > Date.now();
      const tank = Math.round((structure.charge ?? 1) * 100);
      const fp = getStructureFootprint(structure.type, structure);
      const ditches = wetDitchesAroundFootprint(state, x, z, fp.w, fp.h);
      return (
        <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
          <StructureFace structure={structure} title={def.name} />
          <Meter label="Cistern tank" value={tank} tone={def.accentColor} />
          <span
            className={`${statusPill} ${
              pressurized ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--parchment-deep)] text-[var(--ink)]"
            }`}
          >
            {pressurized ? "Full Pressure" : "Steady Flow"}
          </span>
          <p className="text-[11px]">
            {ditches} connected wet {ditches === 1 ? "ditch" : "ditches"} around the tower
          </p>
          <Quiet text="Feeds ditches anywhere on the farm — even ones cut across planted soil — so Brass Sprinklers can mist." />
          {!isVisiting && (
            <button
              type="button"
              className={primaryAction}
              onClick={() => scheduleOperate(onAction, x, z)}
            >
              Pump Water Tower
            </button>
          )}
        </div>
      );
    }
    if (structure.type === "greenhouse") {
      return (
        <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
          <StructureFace structure={structure} title={def.name} />
          <span className={`${statusPill} bg-[#7FA96B] text-[var(--cream)]`}>Frost-free warmth (+20%)</span>
          <Quiet text={def.description} />
          {!isVisiting && (
            <button
              type="button"
              className={primaryAction}
              onClick={() => scheduleOperate(onAction, x, z)}
            >
              Mist Conservatory
            </button>
          )}
        </div>
      );
    }
    return (
      <div className="ink-card flex flex-col gap-2 rounded-2xl p-2.5">
        <StructureFace structure={structure} title={def.name} />
        <MachineStatus structure={structure} description={def.description} />
        {structure.type === "sprinkler" && (
          <Quiet
            text={
              isDitchFedTile(state, tile)
                ? "A flowing ditch feeds this Brass Sprinkler, even when the ditch cuts across a planted field."
                : "Dig a ditch beside it. Ditches can cut across planted soil and still feed this Brass Sprinkler."
            }
          />
        )}
        {structure.type === "tractor" && (
          <Quiet text="Farmers use this on open fields. It stays outside fences." />
        )}
        {!isVisiting && (
          <button
            type="button"
            className={primaryAction}
            onClick={() => scheduleOperate(onAction, x, z)}
          >
            Send Farmer to Operate
          </button>
        )}
      </div>
    );
  }

  return (
    <StructureFace structure={structure} title={structure.type.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())} />
  );
}

function HearthKitchen({
  state,
  isVisiting,
  onAction,
}: {
  state: FarmState;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const standing = state.hearthKitchen?.standingMeal ?? null;
  const buff = state.hearthKitchen?.activeBuff;
  const buffLive = buff && buff.expiresAt > Date.now() ? buff : null;
  const canCook = !!standing && mealStocked(state, standing);
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl bg-[var(--cream)] px-2.5 py-2">
      <p className="text-[11px] font-semibold">Hearth Kitchen</p>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Standing daily meal">
        <button
          type="button"
          aria-pressed={standing === null}
          disabled={isVisiting}
          className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
            standing === null ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--parchment)] text-[var(--ink)]"
          }`}
          onClick={() => onAction({ type: "set_standing_meal", mealId: null })}
        >
          None
        </button>
        {HEARTH_MEAL_IDS.map((mealId) => {
          const meal = HEARTH_MEALS[mealId];
          const on = standing === mealId;
          return (
            <button
              key={mealId}
              type="button"
              aria-pressed={on}
              disabled={isVisiting}
              title={`${mealIngredients(mealId)} · ${meal.buffLabel}`}
              className={`ink-btn touch-target rounded-full px-2.5 py-1 text-xs ${
                on ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--parchment)] text-[var(--ink)]"
              }`}
              onClick={() => onAction({ type: "set_standing_meal", mealId })}
            >
              {meal.name}
            </button>
          );
        })}
      </div>
      {standing ? (
        <p className="text-[10px] leading-snug text-[var(--ink-soft)]">
          {mealIngredients(standing)} · {HEARTH_MEALS[standing].buffLabel}
        </p>
      ) : (
        <p className="text-[10px] leading-snug text-[var(--ink-soft)]">Choose a standing daily meal for the crew.</p>
      )}
      {buffLive && (
        <span className="ink-pill inline-flex w-fit rounded-full bg-[#f3d48a] px-2 py-0.5 text-[10px] font-semibold text-[#6a4a12]">
          {HEARTH_MEALS[buffLive.mealId].name} · {formatRemain(buffLive.expiresAt - Date.now())}
        </span>
      )}
      {!isVisiting && (
        <button
          type="button"
          className={primaryAction}
          disabled={!canCook}
          title={canCook ? "Cook the standing meal now" : "Choose a meal and stock its ingredients first"}
          onClick={() => standing && onAction({ type: "cook_hearth_meal", mealId: standing })}
        >
          Cook Meal Now
        </button>
      )}
    </div>
  );
}

function formatRemain(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds}s`;
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

function MerchantCard() {
  return <p className="text-sm">The traveling merchant no longer visits the meadow.</p>;
}

function TileHazardStrip({
  state,
  x,
  z,
  isVisiting,
  onAction,
}: {
  state: FarmState;
  x: number;
  z: number;
  isVisiting: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const tile = getTile(state, x, z);
  const anchor = resolveStructureAnchor(state, x, z);
  const onFire = tile?.onFire === true || anchor?.onFire === true;
  const flooded = tile?.flooded === true || anchor?.flooded === true;
  if (!onFire && !flooded) return null;
  const ember = tile?.onFire ? tile : anchor?.onFire ? anchor : null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-1">
        {onFire && (
          <span className={`${statusPill} bg-[#b84b3d] text-[var(--cream)]`}>On Fire</span>
        )}
        {flooded && <span className={`${statusPill} bg-[#6faaa0] text-[var(--ink)]`}>Flooded</span>}
      </div>
      {onFire && (
        <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
          A meadow ember is licking this tile. A bucket from the pond, a wet ditch, or the water tower will put it out.
        </p>
      )}
      {flooded && !onFire && (
        <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
          Storm water is standing here. It should leave a little fertile silt when it soaks away.
        </p>
      )}
      {ember && !isVisiting && (
        <button
          type="button"
          className="ink-btn touch-target w-full rounded-full bg-[var(--terracotta)] px-3.5 py-2 text-xs font-semibold text-[var(--cream)]"
          onClick={() => onAction({ type: "douse_fire", x: ember.x, z: ember.z })}
        >
          Douse
        </button>
      )}
    </div>
  );
}

function inspectorEyebrow(state: FarmState, target: SelectedTarget): string {
  switch (target.kind) {
    case "farmer":
      return "Farmhand";
    case "companion":
      return "Companion";
    case "animal": {
      const animal = state.animals.find((candidate) => candidate.id === target.id);
      return animal ? ANIMAL_CATALOG[animal.species].name : "Animal";
    }
    case "field": {
      const tile = getTile(state, target.x, target.z);
      return tile?.ground === "water" ? "Pond" : "Field";
    }
    case "merchant":
      return "Visitor";
    case "building":
      return "Building";
    default:
      return "Details";
  }
}

export function InspectorPanel({
  state,
  selectedTarget,
  onSelectTarget,
  carryingAnimalId,
  onStartCarryAnimal,
  movingWarehouse,
  onToggleMoveWarehouse,
  isVisiting,
  onAction,
  onOpenShop,
  onOpenMarketFeed,
}: InspectorPanelProps) {
  const layout = useDeviceLayout();
  const sheet = layout.isMobile || layout.isShortLandscape;
  let body: ReactNode = null;
  if (selectedTarget.kind === "farmer") {
    const farmer = state.farmers.find((candidate) => candidate.id === selectedTarget.id);
    body = farmer ? (
      <FarmerCard
        farmer={farmer}
        state={state}
        isVisiting={isVisiting}
        onAction={onAction}
      />
    ) : (
      <p className="text-sm">That farmhand has headed home.</p>
    );
  } else if (selectedTarget.kind === "companion") {
    const companion = (state.companions ?? []).find((candidate) => candidate.id === selectedTarget.id);
    body = companion ? (
      <>
        <CompanionCard companion={companion} isVisiting={isVisiting} onAction={onAction} />
        <LivingCompanionNotes state={state} companion={companion} />
      </>
    ) : (
      <p className="text-sm">That companion has wandered off.</p>
    );
  } else if (selectedTarget.kind === "animal") {
    const animal = state.animals.find((candidate) => candidate.id === selectedTarget.id);
    body = animal ? (
      <AnimalCard
        state={state}
        animal={animal}
        carryingAnimalId={carryingAnimalId}
        isVisiting={isVisiting}
        onAction={onAction}
        onStartCarryAnimal={onStartCarryAnimal}
      />
    ) : (
      <p className="text-sm">That animal is no longer here.</p>
    );
  } else if (selectedTarget.kind === "field") {
    body = (
      <>
        <TileHazardStrip state={state} x={selectedTarget.x} z={selectedTarget.z} isVisiting={isVisiting} onAction={onAction} />
        <FieldCard state={state} x={selectedTarget.x} z={selectedTarget.z} isVisiting={isVisiting} onAction={onAction} />
        <LivingTileNotes state={state} x={selectedTarget.x} z={selectedTarget.z} isVisiting={isVisiting} onAction={onAction} />
      </>
    );
  } else if (selectedTarget.kind === "merchant") {
    body = <MerchantCard />;
  } else if (selectedTarget.kind === "building") {
    body = (
      <>
        <TileHazardStrip state={state} x={selectedTarget.x} z={selectedTarget.z} isVisiting={isVisiting} onAction={onAction} />
        <BuildingCard
          state={state}
          x={selectedTarget.x}
          z={selectedTarget.z}
          isVisiting={isVisiting}
          onAction={onAction}
          onOpenShop={onOpenShop}
          onOpenMarketFeed={onOpenMarketFeed}
          movingWarehouse={movingWarehouse}
          onToggleMoveWarehouse={onToggleMoveWarehouse}
        />
      </>
    );
  }

  const sheetHeight = layout.isShortLandscape
    ? "max-h-[min(46dvh,15.5rem)]"
    : "max-h-[min(62dvh,calc(100dvh-var(--safe-top)-3.25rem))]";

  return (
    <aside
      className={
        sheet
          ? `ink-sheet animate-sheet-in cozy-scroll pointer-events-auto fixed inset-x-0 bottom-0 z-40 flex flex-col overflow-y-auto overscroll-y-contain rounded-t-[1.75rem] rounded-b-none border-b-0 ${sheetHeight}`
          : "ink-sheet animate-pop-in cozy-scroll pointer-events-auto absolute bottom-[7.25rem] right-[4.75rem] z-40 flex w-[min(20rem,calc(100vw-6.5rem))] max-h-[min(35rem,calc(100dvh-12.5rem))] flex-col overflow-y-auto overscroll-y-contain rounded-3xl"
      }
      aria-label="Entity inspector"
    >
      <div
        className={`sticky top-0 z-10 shrink-0 border-b border-[var(--ink)]/15 bg-[var(--parchment)] px-3.5 ${
          sheet ? "pt-1.5" : "rounded-t-3xl pt-3"
        }`}
      >
        {sheet && <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-[var(--ink)]/25" aria-hidden />}
        <div className="flex items-center gap-2 pb-2">
          <p className="min-w-0 flex-1 truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-soft)]">
            {inspectorEyebrow(state, selectedTarget)}
          </p>
          <button
            type="button"
            className={`ink-btn touch-target flex shrink-0 items-center justify-center rounded-full bg-[var(--cream)] ${
              sheet ? "h-11 w-11" : "h-9 w-9"
            }`}
            aria-label="Close inspector"
            onClick={() => onSelectTarget(null)}
          >
            <X className="h-4 w-4" strokeWidth={2.25} />
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-2 px-3.5 pt-2.5 pb-[max(0.85rem,var(--safe-bottom))]">
        {isVisiting && (
          <p className="text-[11px] leading-snug text-[var(--ink-soft)]">
            You&apos;re visiting. You can look around, but not change this meadow.
          </p>
        )}
        {body}
      </div>
    </aside>
  );
}
