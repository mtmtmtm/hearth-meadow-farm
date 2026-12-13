import type {
  AnimalProductId,
  AnimalSpecies,
  AnimalTraitId,
  BuildingId,
  CompanionSpecies,
  CropId,
  CultivarId,
  FarmEventType,
  FarmState,
  FishSpecies,
  HarvestItemId,
  HearthMealId,
  MachineryId,
  ParcelId,
  QualityTier,
  ScrapbookEntry,
  Season,
  StructureInstance,
  StructureType,
  TractorImplementId,
  TransitKind,
  WildlifeSpecies,
  WindDirection,
} from "./types";

export interface CropDefinition {
  id: CropId;
  name: string;
  category: "vegetable" | "grain" | "fruit";
  seedCost: number;
  sellPrice: number;
  /** Full real-time base growth duration in seconds (a rich environment speeds this up significantly) */
  growSeconds: number;
  /** If true, returns to 52% growth after harvest instead of disappearing */
  regrows: boolean;
  regrowSeconds?: number;
  isTree?: boolean;
  /** Seasons where this crop thrives (+20% seasonal bonus) */
  bestSeasons: Season[];
  /** Soil nitrogen impact on harvest: negative drains fertility, positive rests/restores it */
  soilDelta: number;
  /** Can occasionally grow into a two-farmer Giant Prize Crop */
  canGrowGiant?: boolean;
  yieldMin: number;
  yieldMax: number;
  accentColor: string;
  description: string;
}

export interface FishDefinition {
  species: FishSpecies;
  name: string;
  fryCost: number;
  sellPrice: number;
  growSeconds: number;
  yieldMin: number;
  yieldMax: number;
  accentColor: string;
  description: string;
}

export interface AnimalDefinition {
  species: AnimalSpecies;
  name: string;
  buyPrice: number;
  sellPrice: number;
  /** Market product; omit for landmark animals like the Clydesdale Horse */
  productId?: AnimalProductId;
  productName?: string;
  productSellPrice?: number;
  /** Seconds to produce one product when fed and reasonably happy (ignored if no productId) */
  produceSeconds: number;
  speed: number;
  lovesWater: boolean;
  /** Soft passive: compost nearby soil, calm livestock, boost crew morale, or guard pests */
  passiveBoost?: "soil" | "calm" | "morale" | "pest_guard";
  accentColor: string;
  description: string;
}

export interface StructureFootprint {
  w: number;
  h: number;
}

export interface MachineryDefinition {
  id: MachineryId;
  name: string;
  category: "building" | "machinery" | "pest_control" | "decor";
  cost: number;
  radius: number;
  /** Tile footprint (w along X, h along Z). Defaults to 1×1 for equipment & decor. */
  footprint?: StructureFootprint;
  accentColor: string;
  description: string;
}

export interface ParcelDefinition {
  id: ParcelId;
  name: string;
  cost: number;
  growthBonus: number;
  accentColor: string;
  description: string;
}

export interface ArtisanRecipe {
  building: "preserves_kitchen" | "creamery" | "smokehouse";
  inputs: HarvestItemId[];
  output: HarvestItemId;
  outputQty: number;
  processSeconds: number;
  label: string;
}

export const ARTISAN_RECIPES: Record<"preserves_kitchen" | "creamery" | "smokehouse", ArtisanRecipe> = {
  preserves_kitchen: {
    building: "preserves_kitchen",
    inputs: ["strawberry", "apple_tree", "peach_tree", "tomato", "blueberry", "cherry_tree"],
    output: "jam",
    outputQty: 2,
    processSeconds: 45,
    label: "Simmering Orchard Jam",
  },
  creamery: {
    building: "creamery",
    inputs: ["milk", "goat_milk"],
    output: "cheese",
    outputQty: 2,
    processSeconds: 50,
    label: "Aging Farmhouse Cheese",
  },
  smokehouse: {
    building: "smokehouse",
    inputs: ["carp", "trout", "koi"],
    output: "smoked_fish",
    outputQty: 2,
    processSeconds: 48,
    label: "Alder-Smoking Pond Fish",
  },
};

export const QUALITY_MULTIPLIER: Record<QualityTier, number> = {
  common: 1,
  fine: 1.5,
  heirloom: 2.35,
};

export const SEASON_ORDER: Season[] = ["spring", "summer", "autumn", "winter"];

export const SEASON_META: Record<Season, { label: string; tagline: string; accentColor: string }> = {
  spring: { label: "Spring", tagline: "Blossoms & thawing dew — roots and berries thrive", accentColor: "#A0A54F" },
  summer: { label: "Summer", tagline: "Long warm sun — tomatoes, sunflowers & peaches soar", accentColor: "#E6A83A" },
  autumn: { label: "Autumn", tagline: "Amber leaves — pumpkins, cabbages & apples shine", accentColor: "#B84B3D" },
  winter: { label: "Winter", tagline: "Crisp frost & hearth smoke — workshops & lanterns shine", accentColor: "#D3A66F" },
};

export const CROP_CATALOG: Record<CropId, CropDefinition> = {
  turnip: {
    id: "turnip",
    name: "Sweet Turnip",
    category: "vegetable",
    seedCost: 8,
    sellPrice: 22,
    growSeconds: 360,
    regrows: false,
    bestSeasons: ["spring", "autumn"],
    soilDelta: 0.12,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#B76E9A",
    description: "Crisp starter root that gently rests soil fertility between heavy crops.",
  },
  carrot: {
    id: "carrot",
    name: "Honey Carrot",
    category: "vegetable",
    seedCost: 14,
    sellPrice: 36,
    growSeconds: 720,
    regrows: false,
    bestSeasons: ["spring", "autumn"],
    soilDelta: 0.1,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#E07A38",
    description: "Sweet orange roots that enrich soil and love damp pond-side loam.",
  },
  wheat: {
    id: "wheat",
    name: "Sunburst Wheat",
    category: "grain",
    seedCost: 16,
    sellPrice: 40,
    growSeconds: 960,
    regrows: false,
    bestSeasons: ["summer", "autumn"],
    soilDelta: -0.14,
    yieldMin: 2,
    yieldMax: 3,
    accentColor: "#E6A83A",
    description: "Golden stalks that catch windmill breezes and mill into prized Artisan Flour.",
  },
  cabbage: {
    id: "cabbage",
    name: "Meadow Cabbage",
    category: "vegetable",
    seedCost: 22,
    sellPrice: 62,
    growSeconds: 1500,
    regrows: false,
    bestSeasons: ["spring", "autumn"],
    soilDelta: 0.08,
    canGrowGiant: true,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#6EA45E",
    description: "Plump leafy heads that rest soil and can occasionally grow GIANT!",
  },
  sunflower: {
    id: "sunflower",
    name: "Golden Sunflower",
    category: "grain",
    seedCost: 28,
    sellPrice: 78,
    growSeconds: 1800,
    regrows: false,
    bestSeasons: ["summer"],
    soilDelta: -0.06,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#F0BA38",
    description: "Tall blooms that draw visible golden bees and butterflies to nearby crops!",
  },
  tomato: {
    id: "tomato",
    name: "Heirloom Tomato",
    category: "vegetable",
    seedCost: 34,
    sellPrice: 68,
    growSeconds: 2100,
    regrows: true,
    regrowSeconds: 900,
    bestSeasons: ["summer"],
    soilDelta: -0.1,
    yieldMin: 2,
    yieldMax: 3,
    accentColor: "#B84B3D",
    description: "Staked ruby vines that love summer sun and cook into Orchard Jam.",
  },
  strawberry: {
    id: "strawberry",
    name: "Wild Strawberry",
    category: "fruit",
    seedCost: 42,
    sellPrice: 78,
    growSeconds: 2700,
    regrows: true,
    regrowSeconds: 1200,
    bestSeasons: ["spring", "summer"],
    soilDelta: -0.04,
    yieldMin: 2,
    yieldMax: 3,
    accentColor: "#D85258",
    description: "Fragrant berry bushes that regrow sweet clusters for the Preserves Kitchen.",
  },
  pumpkin: {
    id: "pumpkin",
    name: "Hearth Pumpkin",
    category: "vegetable",
    seedCost: 55,
    sellPrice: 185,
    growSeconds: 4200,
    regrows: false,
    bestSeasons: ["autumn"],
    soilDelta: -0.18,
    canGrowGiant: true,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#D96F28",
    description: "Hungry autumn squash—in rich soil it can become a Giant Prize Pumpkin!",
  },
  apple_tree: {
    id: "apple_tree",
    name: "Orchard Apple Tree",
    category: "fruit",
    seedCost: 110,
    sellPrice: 110,
    growSeconds: 6000,
    regrows: true,
    regrowSeconds: 2400,
    isTree: true,
    bestSeasons: ["spring", "autumn"],
    soilDelta: 0.04,
    yieldMin: 2,
    yieldMax: 4,
    accentColor: "#C84B3E",
    description: "Blossoms in Spring, attracts bees, and drops crisp apples for jam or market.",
  },
  peach_tree: {
    id: "peach_tree",
    name: "Sunbeam Peach Tree",
    category: "fruit",
    seedCost: 150,
    sellPrice: 148,
    growSeconds: 7800,
    regrows: true,
    regrowSeconds: 3000,
    isTree: true,
    bestSeasons: ["spring", "summer"],
    soilDelta: 0.04,
    yieldMin: 2,
    yieldMax: 4,
    accentColor: "#E88B6A",
    description: "Pink-blossomed orchard tree prized for velvet summer peaches and preserves.",
  },
  sweet_corn: {
    id: "sweet_corn",
    name: "Golden Sweet Corn",
    category: "grain",
    seedCost: 26,
    sellPrice: 58,
    growSeconds: 1680,
    regrows: true,
    regrowSeconds: 780,
    bestSeasons: ["summer"],
    soilDelta: -0.12,
    yieldMin: 2,
    yieldMax: 4,
    accentColor: "#E8C04A",
    description: "Tall summer stalks that regrow sweet ears for Warehouse feed & Windmill flour.",
  },
  lavender: {
    id: "lavender",
    name: "Meadow Lavender",
    category: "fruit",
    seedCost: 36,
    sellPrice: 72,
    growSeconds: 2100,
    regrows: true,
    regrowSeconds: 1100,
    bestSeasons: ["spring", "summer"],
    soilDelta: 0.06,
    yieldMin: 1,
    yieldMax: 3,
    accentColor: "#8B7BB8",
    description: "Fragrant purple perennial that supercharges Cedar Apiary honey and calms nearby livestock.",
  },
  blueberry: {
    id: "blueberry",
    name: "Crimson Blueberry Bush",
    category: "fruit",
    seedCost: 44,
    sellPrice: 82,
    growSeconds: 2400,
    regrows: true,
    regrowSeconds: 1050,
    bestSeasons: ["summer", "autumn"],
    soilDelta: -0.03,
    yieldMin: 2,
    yieldMax: 3,
    accentColor: "#4A5FA8",
    description: "Regrowing berry bush that blushes crimson in autumn and simmers into Orchard Jam.",
  },
  potato: {
    id: "potato",
    name: "Russet Potato",
    category: "vegetable",
    seedCost: 18,
    sellPrice: 42,
    growSeconds: 1320,
    regrows: false,
    bestSeasons: ["spring", "autumn"],
    soilDelta: 0.08,
    yieldMin: 2,
    yieldMax: 4,
    accentColor: "#C4A06A",
    description: "Hardy cool-weather root that shrugs off light frost and rests tired beds.",
  },
  honeydew: {
    id: "honeydew",
    name: "Honeydew Melon",
    category: "fruit",
    seedCost: 48,
    sellPrice: 128,
    growSeconds: 3000,
    regrows: false,
    bestSeasons: ["summer"],
    soilDelta: -0.14,
    canGrowGiant: true,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#A8D47A",
    description: "Sun-loving vine capable of swelling into a Giant Prize Melon for the County Fair!",
  },
  cherry_tree: {
    id: "cherry_tree",
    name: "Blush Cherry Tree",
    category: "fruit",
    seedCost: 130,
    sellPrice: 126,
    growSeconds: 6600,
    regrows: true,
    regrowSeconds: 2700,
    isTree: true,
    bestSeasons: ["spring", "summer"],
    soilDelta: 0.04,
    yieldMin: 2,
    yieldMax: 4,
    accentColor: "#D45A78",
    description: "Orchard landmark bursting with pink spring blossoms and ruby cherries for jam.",
  },
};

export const CROP_IDS = Object.keys(CROP_CATALOG) as CropId[];

export const FISH_CATALOG: Record<FishSpecies, FishDefinition> = {
  carp: {
    species: "carp",
    name: "Golden Carp",
    fryCost: 22,
    sellPrice: 64,
    growSeconds: 240,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#E39B3B",
    description: "Hardy pond carp that thrive in calm waters and smoke richly.",
  },
  trout: {
    species: "trout",
    name: "Brook Trout",
    fryCost: 38,
    sellPrice: 112,
    growSeconds: 420,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#5E9FA3",
    description: "Shimmering creek trout—grows faster in rain and near Fishing Booths.",
  },
  koi: {
    species: "koi",
    name: "Sunburst Koi",
    fryCost: 65,
    sellPrice: 198,
    growSeconds: 660,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#D95F43",
    description: "Prized calico pond koi that brings calm beauty and top market coin.",
  },
};

export const FISH_SPECIES_LIST = Object.keys(FISH_CATALOG) as FishSpecies[];

export const ANIMAL_CATALOG: Record<AnimalSpecies, AnimalDefinition> = {
  chicken: {
    species: "chicken",
    name: "Hen",
    buyPrice: 75,
    sellPrice: 55,
    productId: "egg",
    productName: "Farm Egg",
    productSellPrice: 24,
    produceSeconds: 180,
    speed: 1.55,
    lovesWater: false,
    accentColor: "#D98642",
    description: "Bustling backyard forager that pecks pests and lays warm speckled eggs.",
  },
  duck: {
    species: "duck",
    name: "Puddle Duck",
    buyPrice: 95,
    sellPrice: 70,
    productId: "duck_egg",
    productName: "Blue Duck Egg",
    productSellPrice: 34,
    produceSeconds: 230,
    speed: 1.4,
    lovesWater: true,
    accentColor: "#6FAAA0",
    description: "Splashes in ponds (aerating pond fish!) and lays prized duck eggs.",
  },
  sheep: {
    species: "sheep",
    name: "Meadow Sheep",
    buyPrice: 145,
    sellPrice: 115,
    productId: "wool",
    productName: "Soft Wool",
    productSellPrice: 58,
    produceSeconds: 340,
    speed: 1.15,
    lovesWater: false,
    accentColor: "#EFE6D2",
    description: "Fluffy grazer that enriches nearby soil with Pasture Compost.",
  },
  cow: {
    species: "cow",
    name: "Dairy Cow",
    buyPrice: 210,
    sellPrice: 170,
    productId: "milk",
    productName: "Fresh Milk",
    productSellPrice: 82,
    produceSeconds: 420,
    speed: 0.88,
    lovesWater: false,
    accentColor: "#5C473C",
    description: "Gentle spotted grazer producing fresh milk for the Creamery or Market.",
  },
  pig: {
    species: "pig",
    name: "Pasture Pig",
    buyPrice: 165,
    sellPrice: 130,
    productId: "truffle",
    productName: "Black Truffle",
    productSellPrice: 168,
    produceSeconds: 520,
    speed: 1.05,
    lovesWater: true,
    passiveBoost: "soil",
    accentColor: "#D4A08A",
    description: "Loves mud puddles, roots prized Black Truffles, and naturally composts nearby soil!",
  },
  goat: {
    species: "goat",
    name: "Meadow Goat",
    buyPrice: 155,
    sellPrice: 120,
    productId: "goat_milk",
    productName: "Goat Milk",
    productSellPrice: 74,
    produceSeconds: 380,
    speed: 1.35,
    lovesWater: false,
    passiveBoost: "calm",
    accentColor: "#C9B8A0",
    description: "Spry pasture tidier producing rich Goat Milk for the Stone Creamery.",
  },
  horse: {
    species: "horse",
    name: "Clydesdale Horse",
    buyPrice: 380,
    sellPrice: 290,
    produceSeconds: 9999,
    speed: 1.6,
    lovesWater: false,
    passiveBoost: "morale",
    accentColor: "#8B5A3C",
    description: "Regal pasture landmark that lifts nearby crew morale & speed and shines at the County Fair.",
  },
  goose: {
    species: "goose",
    name: "Guard Goose",
    buyPrice: 110,
    sellPrice: 85,
    productId: "goose_egg",
    productName: "Large Goose Egg",
    productSellPrice: 48,
    produceSeconds: 280,
    speed: 1.45,
    lovesWater: true,
    passiveBoost: "pest_guard",
    accentColor: "#E8E2D4",
    description: "Patrols pens beside ducks, honks away crows & curious foxes, and lays Large Goose Eggs.",
  },
};

export const ANIMAL_SPECIES_LIST = Object.keys(ANIMAL_CATALOG) as AnimalSpecies[];

export const ANIMAL_PRODUCTS: Record<
  AnimalProductId,
  { id: AnimalProductId; name: string; sellPrice: number; accentColor: string }
> = {
  egg: { id: "egg", name: "Farm Egg", sellPrice: 24, accentColor: "#F2DEC2" },
  duck_egg: { id: "duck_egg", name: "Blue Duck Egg", sellPrice: 34, accentColor: "#A8D2CC" },
  wool: { id: "wool", name: "Soft Wool", sellPrice: 58, accentColor: "#F7F1E3" },
  milk: { id: "milk", name: "Fresh Milk", sellPrice: 82, accentColor: "#FFF9ED" },
  goat_milk: { id: "goat_milk", name: "Goat Milk", sellPrice: 74, accentColor: "#F4F0E4" },
  truffle: { id: "truffle", name: "Black Truffle", sellPrice: 168, accentColor: "#4A3A32" },
  goose_egg: { id: "goose_egg", name: "Large Goose Egg", sellPrice: 48, accentColor: "#F0E8D4" },
};

export const HARVEST_ITEMS: Record<
  HarvestItemId,
  { id: HarvestItemId; name: string; basePrice: number; accentColor: string; kind: "crop" | "animal" | "fish" | "artisan" }
> = {
  ...(Object.fromEntries(
    CROP_IDS.map((id) => [
      id,
      {
        id,
        name: CROP_CATALOG[id].name,
        basePrice: CROP_CATALOG[id].sellPrice,
        accentColor: CROP_CATALOG[id].accentColor,
        kind: "crop" as const,
      },
    ])
  ) as Record<CropId, { id: CropId; name: string; basePrice: number; accentColor: string; kind: "crop" }>),
  egg: { id: "egg", name: "Farm Egg", basePrice: 24, accentColor: "#F2DEC2", kind: "animal" },
  duck_egg: { id: "duck_egg", name: "Blue Duck Egg", basePrice: 34, accentColor: "#A8D2CC", kind: "animal" },
  wool: { id: "wool", name: "Soft Wool", basePrice: 58, accentColor: "#F7F1E3", kind: "animal" },
  milk: { id: "milk", name: "Fresh Milk", basePrice: 82, accentColor: "#FFF9ED", kind: "animal" },
  goat_milk: { id: "goat_milk", name: "Goat Milk", basePrice: 74, accentColor: "#F4F0E4", kind: "animal" },
  truffle: { id: "truffle", name: "Black Truffle", basePrice: 168, accentColor: "#4A3A32", kind: "animal" },
  goose_egg: { id: "goose_egg", name: "Large Goose Egg", basePrice: 48, accentColor: "#F0E8D4", kind: "animal" },
  carp: { id: "carp", name: "Golden Carp", basePrice: 64, accentColor: "#E39B3B", kind: "fish" },
  trout: { id: "trout", name: "Brook Trout", basePrice: 112, accentColor: "#5E9FA3", kind: "fish" },
  koi: { id: "koi", name: "Sunburst Koi", basePrice: 198, accentColor: "#D95F43", kind: "fish" },
  flour: { id: "flour", name: "Artisan Flour", basePrice: 96, accentColor: "#F5E4BE", kind: "artisan" },
  jam: { id: "jam", name: "Orchard Jam", basePrice: 145, accentColor: "#C84B52", kind: "artisan" },
  cheese: { id: "cheese", name: "Farmhouse Cheese", basePrice: 165, accentColor: "#E8B949", kind: "artisan" },
  smoked_fish: { id: "smoked_fish", name: "Smoked Fish", basePrice: 190, accentColor: "#A8663C", kind: "artisan" },
  honey: { id: "honey", name: "Wildflower Honey", basePrice: 130, accentColor: "#E6A83A", kind: "artisan" },
};

export const HARVEST_ITEM_IDS = Object.keys(HARVEST_ITEMS) as HarvestItemId[];

export const STRUCTURE_FOOTPRINTS: Partial<Record<StructureType, StructureFootprint>> = {
  barn: { w: 2, h: 2 },
  warehouse: { w: 2, h: 2 },
  windmill: { w: 2, h: 2 },
  water_tower: { w: 2, h: 2 },
  greenhouse: { w: 2, h: 2 },
  preserves_kitchen: { w: 2, h: 2 },
  creamery: { w: 2, h: 2 },
  coop: { w: 2, h: 1 },
  smokehouse: { w: 2, h: 1 },
  fishing_booth: { w: 2, h: 1 },
  farm_stand: { w: 2, h: 1 },
};

const ONE_BY_ONE: StructureFootprint = { w: 1, h: 1 };

/** Returns the footprint of a structure type or placed instance (respects legacy 1×1 saves). */
export function getStructureFootprint(
  type: StructureType,
  instance?: Pick<StructureInstance, "footprintW" | "footprintH"> | null
): StructureFootprint {
  if (instance && typeof instance.footprintW === "number" && typeof instance.footprintH === "number") {
    return { w: Math.max(1, instance.footprintW), h: Math.max(1, instance.footprintH) };
  }
  return STRUCTURE_FOOTPRINTS[type] ?? ONE_BY_ONE;
}

/** Lists all tile coordinates occupied by a footprint anchored at (anchorX, anchorZ). */
export function getFootprintTiles(anchorX: number, anchorZ: number, w: number, h: number): Array<{ x: number; z: number }> {
  const out: Array<{ x: number; z: number }> = [];
  for (let dz = 0; dz < h; dz++) {
    for (let dx = 0; dx < w; dx++) {
      out.push({ x: anchorX + dx, z: anchorZ + dz });
    }
  }
  return out;
}

export const MACHINERY_CATALOG: Record<MachineryId, MachineryDefinition> = {
  warehouse: {
    id: "warehouse",
    name: "Farm Warehouse",
    category: "building",
    cost: 240,
    radius: 2,
    footprint: { w: 2, h: 2 },
    accentColor: "#9E6A42",
    description: "Stores harvested crops, fish & animal feed. Build extra hubs near new fields!",
  },
  coop: {
    id: "coop",
    name: "Animal House",
    category: "building",
    cost: 140,
    radius: 4,
    footprint: { w: 2, h: 1 },
    accentColor: "#B84B3D",
    description: "Timber pasture shelter—select it to assign which animal species live here!",
  },
  fishing_booth: {
    id: "fishing_booth",
    name: "Fishing Booth",
    category: "building",
    cost: 180,
    radius: 5,
    footprint: { w: 2, h: 1 },
    accentColor: "#5E9FA3",
    description: "Lakeside angler's hut! Boosts pond fish growth (+35%/+55%) & lets farmers fish.",
  },
  windmill: {
    id: "windmill",
    name: "Timber Windmill",
    category: "building",
    cost: 320,
    radius: 6,
    footprint: { w: 2, h: 2 },
    accentColor: "#E6A83A",
    description: "Grinds grain into flour, boosts crops and doubles basket speed for workshops within 6 tiles.",
  },
  water_tower: {
    id: "water_tower",
    name: "Cedar Water Tower",
    category: "building",
    cost: 260,
    radius: 5,
    footprint: { w: 2, h: 2 },
    accentColor: "#6FAAA0",
    description: "Elevated timber cistern — feeds connected irrigation ditches anywhere on the farm so ditch-side sprinklers can mist!",
  },
  greenhouse: {
    id: "greenhouse",
    name: "Glass Conservatory",
    category: "building",
    cost: 360,
    radius: 4,
    footprint: { w: 2, h: 2 },
    accentColor: "#7FA96B",
    description: "Warm sunlit conservatory — shields nearby beds from winter & gusty frost and grants year-round Best Season warmth!",
  },
  preserves_kitchen: {
    id: "preserves_kitchen",
    name: "Preserves Kitchen",
    category: "building",
    cost: 280,
    radius: 2,
    footprint: { w: 2, h: 2 },
    accentColor: "#C84B52",
    description: "Farmers bring fruit & tomatoes to simmer into prized Orchard Jam jars on the sill!",
  },
  creamery: {
    id: "creamery",
    name: "Stone Creamery",
    category: "building",
    cost: 300,
    radius: 2,
    footprint: { w: 2, h: 2 },
    accentColor: "#E8B949",
    description: "Farmers bring Fresh Milk to age into golden Farmhouse Cheese wheels!",
  },
  smokehouse: {
    id: "smokehouse",
    name: "Alder Smokehouse",
    category: "building",
    cost: 310,
    radius: 2,
    footprint: { w: 2, h: 1 },
    accentColor: "#8C583A",
    description: "Farmers bring pond fish to alder-smoke into high-value Smoked Fish!",
  },
  farm_stand: {
    id: "farm_stand",
    name: "Roadside Farm Stand",
    category: "building",
    cost: 190,
    radius: 3,
    footprint: { w: 2, h: 1 },
    accentColor: "#B84B3D",
    description: "Invites strolling villagers to visit and buy Warehouse goods directly at +15% coin!",
  },
  sprinkler: {
    id: "sprinkler",
    name: "Brass Sprinkler",
    category: "machinery",
    cost: 120,
    radius: 2,
    accentColor: "#6FAAA0",
    description: "Needs a flowing irrigation ditch beside it to mist a 5×5 patch; farmers open the valve to boost range to 7×7!",
  },
  water_pump: {
    id: "water_pump",
    name: "Shoreline Pump",
    category: "machinery",
    cost: 145,
    radius: 4,
    accentColor: "#5E9FA3",
    description: "Set beside pond water to pressurize irrigation ditches uphill across higher beds!",
  },
  beehive: {
    id: "beehive",
    name: "Cedar Apiary",
    category: "machinery",
    cost: 135,
    radius: 4,
    accentColor: "#E6A83A",
    description: "Pollinates beds within 4 tiles (+Heirloom & rare cultivars!) and brews jars of varietal Wildflower Honey!",
  },
  compost_bin: {
    id: "compost_bin",
    name: "Compost Tumbler",
    category: "machinery",
    cost: 115,
    radius: 5,
    accentColor: "#68483D",
    description: "Turns hedge clippings, ditch silt & pasture waste into Black Gold Compost — farmers enrich tired soil automatically!",
  },
  trough: {
    id: "trough",
    name: "Hay & Water Trough",
    category: "machinery",
    cost: 110,
    radius: 4,
    accentColor: "#D69E52",
    description: "Farmers haul feed sacks from the Warehouse to fill it and keep enclosed herds fed.",
  },
  scarecrow: {
    id: "scarecrow",
    name: "Straw Scarecrow",
    category: "pest_control",
    cost: 85,
    radius: 4,
    accentColor: "#C86A3B",
    description: "Wards off hungry crows; farmers tend it to widen its protective reach.",
  },
  ladybug_box: {
    id: "ladybug_box",
    name: "Ladybug Habitat",
    category: "pest_control",
    cost: 130,
    radius: 4,
    accentColor: "#C84B3E",
    description: "Eco-friendly box clearing aphids & slugs while enriching nearby soil growth (+10%)!",
  },
  owl_perch: {
    id: "owl_perch",
    name: "Barn Owl Perch",
    category: "pest_control",
    cost: 165,
    radius: 5,
    accentColor: "#7F6B5D",
    description: "Nocturnal guardian protecting crops; farmers bait it to expand night watch.",
  },
  tractor: {
    id: "tractor",
    name: "Vintage Tractor",
    category: "machinery",
    cost: 420,
    radius: 1,
    accentColor: "#B84B3D",
    description: "Farmers board it for open-field work. Parking leaves it where they got off (not crops or pens).",
  },
  lantern: {
    id: "lantern",
    name: "Post Lantern",
    category: "decor",
    cost: 35,
    radius: 3,
    accentColor: "#F5C05A",
    description: "Farmers trim and light it at dusk for warm glow and winter frost protection!",
  },
  bench: {
    id: "bench",
    name: "Cozy Timber Bench",
    category: "decor",
    cost: 45,
    radius: 3,
    accentColor: "#A6764E",
    description: "Resting farmhands & pets gather here to chat and recover mood & work spirit!",
  },
};

export const MACHINERY_IDS = Object.keys(MACHINERY_CATALOG) as MachineryId[];

export const BUILDING_IDS: BuildingId[] = [
  "warehouse",
  "coop",
  "fishing_booth",
  "windmill",
  "water_tower",
  "greenhouse",
  "preserves_kitchen",
  "creamery",
  "smokehouse",
  "farm_stand",
];

export const EQUIPMENT_IDS: MachineryId[] = MACHINERY_IDS.filter(
  (id) => MACHINERY_CATALOG[id].category !== "building"
);

export const PARCEL_CATALOG: Record<ParcelId, ParcelDefinition> = {
  homestead: {
    id: "homestead",
    name: "Home Homestead",
    cost: 0,
    growthBonus: 0,
    accentColor: "#8EA65A",
    description: "Your cozy starter meadow with farmhouse, warehouse, pond, and apple tree.",
  },
  duck_creek: {
    id: "duck_creek",
    name: "Duck Creek Meadow",
    cost: 280,
    growthBonus: 0.08,
    accentColor: "#6FAAA0",
    description: "Eastern creekside with large ponds ideal for ducks and Fishing Booths.",
  },
  sunny_orchard: {
    id: "sunny_orchard",
    name: "Sunny Orchard Slope",
    cost: 360,
    growthBonus: 0.15,
    accentColor: "#D98A4E",
    description: "Sun-warmed northern terrace ideal for fruit trees and tomatoes (+15% growth).",
  },
  golden_valley: {
    id: "golden_valley",
    name: "Golden River Valley",
    cost: 460,
    growthBonus: 0.25,
    accentColor: "#E6A83A",
    description: "Rich dark loam along the south bank (+25% crop growth speed!).",
  },
  whispering_pines: {
    id: "whispering_pines",
    name: "Whispering Pines Pasture",
    cost: 520,
    growthBonus: 0.1,
    accentColor: "#355137",
    description: "Wide rolling western pasture perfect for sprawling livestock pens.",
  },
};

export const PARCEL_IDS = Object.keys(PARCEL_CATALOG) as ParcelId[];

export const FENCE_COST = 4;
export const GATE_COST = 10;
export const DITCH_COST = 8;
/** Dig a new pond tile (sunken water) on unlocked dry land. */
export const DIG_POND_COST = 12;
/** Landfill / fill in a pond tile back to meadow grass. */
export const FILL_POND_COST = 6;
export const HEDGEROW_COST = 18;
export const FENCE_REPAIR_COST = 2;
export const SPRAY_COST = 3;
export const FEED_BUNDLE_SIZE = 5;
export const FEED_BUNDLE_COST = 12;

export const MAX_FARMERS = 6;

export interface FarmerRosterEntry {
  name: string;
  accentColor: string;
  bio: string;
  hireCost: number;
}

export const FARMER_ROSTER: FarmerRosterEntry[] = [
  {
    name: "Rowan",
    accentColor: "#B84B3D",
    bio: "Your trusty head farmer—loves sunlit mornings and tidy rows.",
    hireCost: 0,
  },
  {
    name: "Clara",
    accentColor: "#6FAAA0",
    bio: "Quick with a watering can and gentle with newborn lambs.",
    hireCost: 160,
  },
  {
    name: "Milo",
    accentColor: "#E6A83A",
    bio: "Sturdy fence-builder who spots loose posts before storms hit.",
    hireCost: 260,
  },
  {
    name: "Juniper",
    accentColor: "#4E7A52",
    bio: "Orchard caretaker with a green thumb for heirloom vegetables.",
    hireCost: 390,
  },
  {
    name: "Pip",
    accentColor: "#A65D82",
    bio: "Nimble harvester who keeps warehouse baskets full while you plan ahead.",
    hireCost: 540,
  },
  {
    name: "Bram",
    accentColor: "#C87338",
    bio: "Seasoned herdsman who brings wandering animals right home.",
    hireCost: 720,
  },
];

export function getNextFarmerHireCost(currentFarmerCount: number): number | null {
  if (currentFarmerCount >= MAX_FARMERS) return null;
  return FARMER_ROSTER[currentFarmerCount]?.hireCost ?? null;
}

/** Periodic wage for hired hands (Rowan / index 0 is unpaid owner). */
export const FARMER_PAY_PERIOD_MS = 8 * 60_000;
/** Base wage coins per payday; scales lightly with roster index. */
export const FARMER_BASE_WAGE = 28;
export function farmerWageCoins(rosterIndex: number): number {
  if (rosterIndex <= 0) return 0;
  return FARMER_BASE_WAGE + rosterIndex * 12;
}

/** Species that only produce milk when female. */
export const MILK_SPECIES = new Set<AnimalSpecies>(["cow", "goat"]);
export function animalProducesMilk(species: AnimalSpecies): boolean {
  return MILK_SPECIES.has(species);
}

export const BABY_LABELS: Record<AnimalSpecies, string> = {
  cow: "Calf",
  sheep: "Lamb",
  chicken: "Chick",
  duck: "Duckling",
  pig: "Piglet",
  goat: "Kid",
  horse: "Foal",
  goose: "Gosling",
};

/** Real-time seconds for a newborn baby animal to grow into a mature adult */
export const BABY_GROW_SECONDS: Record<AnimalSpecies, number> = {
  chicken: 300,
  duck: 360,
  sheep: 480,
  cow: 600,
  pig: 420,
  goat: 400,
  horse: 720,
  goose: 340,
};

export const ANIMAL_NAMES: Record<AnimalSpecies, string[]> = {
  cow: ["Clover", "Buttercup", "Maple", "Daisy", "Hazel", "Mochi", "Bramble", "Pebble", "Acorn", "Fern"],
  sheep: ["Woolly", "Pippin", "Cloud", "Nutmeg", "Floss", "Biscuit", "Thistle", "Tuft", "Linen", "Wisp"],
  chicken: ["Nugget", "Ginger", "Peep", "Saffron", "Tilly", "Pip", "Cinnamon", "Cluck", "Dot", "Sunny"],
  duck: ["Puddle", "Waddles", "Reed", "Quackers", "Willow", "Mallow", "Splash", "Ripple", "Breeze", "Dew"],
  pig: ["Truffle", "Mudpie", "Porkchop", "Petunia", "Hamlet", "Rosie", "Spud", "Button", "Clover", "Peony"],
  goat: ["Pepper", "Nibble", "Juniper", "Skip", "Bramble", "Miso", "Caper", "Thistle", "Pip", "Moss"],
  horse: ["Chestnut", "Cinder", "Maple", "Storm", "Barley", "Amber", "River", "Scout", "Honey", "Oak"],
  goose: ["Honk", "Gander", "Pearl", "Warden", "Sleet", "Quill", "Marsh", "Nettle", "Gale", "Frost"],
};

export interface CompanionDefinition {
  species: CompanionSpecies;
  name: string;
  adoptCost: number;
  maxCount: number;
  speed: number;
  accentColor: string;
  description: string;
}

export const COMPANION_CATALOG: Record<CompanionSpecies, CompanionDefinition> = {
  dog: {
    species: "dog",
    name: "Farm Dog",
    adoptCost: 130,
    maxCount: 2,
    speed: 2.35,
    accentColor: "#C87A3B",
    description: "Roams freely! Shepherds escaped animals home, chases off crows, and naps by the porch.",
  },
  cat: {
    species: "cat",
    name: "Farm Cat",
    adoptCost: 110,
    maxCount: 2,
    speed: 1.95,
    accentColor: "#D99252",
    description: "Roams freely! Hunts aphids & slugs, watches pond fish swim, and calms nearby animals.",
  },
};

export const COMPANION_SPECIES_LIST: CompanionSpecies[] = ["dog", "cat"];

export const COMPANION_NAMES: Record<CompanionSpecies, string[]> = {
  dog: ["Scout", "Barnaby", "Rusty", "Biscuit", "Oakley"],
  cat: ["Miso", "Mochi", "Pebble", "Nori", "Ginger"],
};

export const FARM_EVENTS_CATALOG: Record<
  FarmEventType,
  { type: FarmEventType; title: string; description: string; durationMs: number; accentColor: string }
> = {
  rainbow_bloom: {
    type: "rainbow_bloom",
    title: "Sunbreak Rainbow",
    description: "A shimmering rainbow arches over the valley — crops & pond fish grow +40% faster!",
    durationMs: 150_000,
    accentColor: "#6FAAA0",
  },
  butterfly_swarm: {
    type: "butterfly_swarm",
    title: "Golden Butterfly Drift",
    description: "Warm meadow butterflies dance across the beds — +30% pollinator crop speedup!",
    durationMs: 150_000,
    accentColor: "#E6A83A",
  },
  market_festival: {
    type: "market_festival",
    title: "Harvest Market Festival",
    description: "Village peddlers are visiting — Warehouse goods sell for +35% coins!",
    durationMs: 160_000,
    accentColor: "#B84B3D",
  },
  firefly_night: {
    type: "firefly_night",
    title: "Lantern & Firefly Night",
    description: "Glowing fireflies drift over the meadow — herds stay extra calm & cozy!",
    durationMs: 150_000,
    accentColor: "#F2C15A",
  },
  morning_dew: {
    type: "morning_dew",
    title: "Lush Morning Dew",
    description: "Fresh morning dew blankets every field bed and invigorates pond fish!",
    durationMs: 120_000,
    accentColor: "#5E9FA3",
  },
  meadow_visitor: {
    type: "meadow_visitor",
    title: "Friendly Meadow Visitor",
    description: "A cheerful wandering critter dropped off gift seeds & feed sacks at the Warehouse!",
    durationMs: 90_000,
    accentColor: "#6EA45E",
  },
  blossom_picnic: {
    type: "blossom_picnic",
    title: "Spring Blossom Picnic",
    description: "Pink orchard petals drift over picnic blankets — crops & animals beam with joy (+25%)!",
    durationMs: 160_000,
    accentColor: "#EF9D85",
  },
  firefly_concert: {
    type: "firefly_concert",
    title: "Summer Firefly Gathering",
    description: "Warm strings and swirling fireflies around the benches — crew mood & XP soar (+25%)!",
    durationMs: 160_000,
    accentColor: "#E6A83A",
  },
  harvest_bonfire: {
    type: "harvest_bonfire",
    title: "Autumn Harvest Bonfire",
    description: "A crackling hearth fire glows by the Farmhouse — artisan workshops simmer +25% faster!",
    durationMs: 160_000,
    accentColor: "#B84B3D",
  },
  solstice_lanterns: {
    type: "solstice_lanterns",
    title: "Winter Solstice Lanterns",
    description: "Floating paper lanterns drift across the pond — gentle warmth shields every field from frost!",
    durationMs: 160_000,
    accentColor: "#D3A66F",
  },
  double_rainbow: {
    type: "double_rainbow",
    title: "Double Meadow Rainbow",
    description: "Twin watercolor arcs bloom after rain or flood — crops, fish & spirits lift even higher!",
    durationMs: 170_000,
    accentColor: "#7EC8B8",
  },
  pest_raid: {
    type: "pest_raid",
    title: "Sudden Pest Raid",
    description: "A thrilling wave of aphids, slugs, and beetles swarms the beds — spray, send pets, or tend eco-guardians!",
    durationMs: 140_000,
    accentColor: "#B84B3D",
  },
  fox_scare: {
    type: "fox_scare",
    title: "Fox at the Fence",
    description: "A sly fox prowls the lane — herds get jumpy and escape risk rises until the scare passes!",
    durationMs: 130_000,
    accentColor: "#C87338",
  },
  crow_flock: {
    type: "crow_flock",
    title: "Crow Flock Overhead",
    description: "A noisy crow flock circles grain and orchard beds — shoo them with Scout or a quick spray!",
    durationMs: 130_000,
    accentColor: "#6e5549",
  },
};

export const FARM_EVENT_TYPES = Object.keys(FARM_EVENTS_CATALOG) as FarmEventType[];

export const SCRAPBOOK_CATALOG: ScrapbookEntry[] = [
  {
    id: "first_heirloom",
    title: "Pressed Heirloom Bloom",
    description: "Harvested a gleaming Heirloom-quality crop grown in rich organic soil.",
    category: "harvest",
    passiveLabel: "+5% Fine/Heirloom harvest chance",
  },
  {
    id: "giant_prize",
    title: "Two-Farmer Prize Ribbon",
    description: "Grew and harvested an oversized Giant Pumpkin or Giant Cabbage!",
    category: "harvest",
    passiveLabel: "+10% Giant crop growth luck",
  },
  {
    id: "newborn_meadow",
    title: "First Meadow Birth",
    description: "Welcomed a newborn calf, lamb, chick, or duckling in a closed pasture.",
    category: "herd",
    passiveLabel: "+8% animal happiness gain",
  },
  {
    id: "golden_koi_scale",
    title: "Iridescent Koi Scale",
    description: "Raised and netted a mature pond fish from your homestead waters.",
    category: "pond",
    passiveLabel: "+10% pond fish growth speed",
  },
  {
    id: "artisan_kettle",
    title: "Warm Kettle Seal",
    description: "Crafted your first batch of Orchard Jam, Farmhouse Cheese, Smoked Fish, or Flour.",
    category: "artisan",
    passiveLabel: "+8% artisan batch speed",
  },
  {
    id: "merchant_friend",
    title: "Potter's Painted Tile",
    description: "Completed a trade with the Traveling Merchant Cart at your farm gate.",
    category: "world",
    passiveLabel: "+10% Merchant coin rewards",
  },
  {
    id: "rainbow_harvest",
    title: "Rainbow Dewdrop",
    description: "Witnessed a Sunbreak Rainbow arching across Hearth Meadow.",
    category: "world",
    passiveLabel: "Longer Rainbow blooms",
  },
  {
    id: "cozy_company",
    title: "Lantern Bench Sketch",
    description: "Farmhands shared a peaceful rest together at a Cozy Timber Bench.",
    category: "world",
    passiveLabel: "+15% bench mood recovery",
  },
  {
    id: "blue_ribbon",
    title: "County Fair Blue Ribbon",
    description: "Won a coveted Blue Ribbon at the seasonal Hearth Meadow County Fair!",
    category: "world",
    passiveLabel: "+8% Blue-Ribbon prize bonus on winning goods",
  },
  {
    id: "sketch_frog",
    title: "Field Sketch · Pond Frog",
    description: "Spotted a singing lilypad frog enjoying your pond during meadow weather.",
    category: "pond",
    passiveLabel: "+5% rain pond fish boost",
  },
  {
    id: "sketch_hedgehog",
    title: "Field Sketch · Dusk Hedgehog",
    description: "Spotted a friendly hedgehog foraging slugs beside the garden beds.",
    category: "harvest",
    passiveLabel: "Fewer garden slugs",
  },
  {
    id: "sketch_songbird",
    title: "Field Sketch · Orchard Songbird",
    description: "Spotted a bright songbird nesting in your mature fruit trees.",
    category: "harvest",
    passiveLabel: "+5% orchard & honey luck",
  },
  {
    id: "sketch_fox",
    title: "Field Sketch · Shy Red Fox",
    description: "Spotted a curious red fox peeking past your hedgerows (and Scout giving a friendly bark!).",
    category: "world",
    passiveLabel: "Happier companions",
  },
  {
    id: "rare_cultivar",
    title: "Pressed Heirloom Cultivar",
    description: "Cross-pollinated a rare Moonlit Pumpkin, Ruby Carrot, Golden Sun-Wheat, or Striped Tomato!",
    category: "harvest",
    passiveLabel: "+6% rare cultivar discovery luck",
  },
  {
    id: "transit_captain",
    title: "Wharf & Rail Charter",
    description: "Dispatched your first bulk shipment aboard the Duck Creek Barge or Golden Valley Steam Train!",
    category: "world",
    passiveLabel: "+10% Barge & Train coin payouts",
  },
];

/* ------------------------------------------------------------------ */
/*  SimFarm (1993) Waves 1 + 2 + 3 Catalogs & Curves                  */
/* ------------------------------------------------------------------ */

export const SEASONAL_WIND_DIRECTION: Record<Season, WindDirection> = {
  spring: "E",
  summer: "S",
  autumn: "W",
  winter: "N",
};

export interface TractorImplementDefinition {
  id: TractorImplementId;
  name: string;
  cost: number;
  accentColor: string;
  effectBadge: string;
  description: string;
}

export const TRACTOR_IMPLEMENTS: Record<TractorImplementId, TractorImplementDefinition> = {
  plow: {
    id: "plow",
    name: "Moldboard Plow",
    cost: 160,
    accentColor: "#9E6A42",
    effectBadge: "Till -30% · +8% soil",
    description: "Auto-hitched when tilling open beds: turns deeper loam faster and enriches fresh soil.",
  },
  seed_drill: {
    id: "seed_drill",
    name: "Seed Drill",
    cost: 195,
    accentColor: "#648740",
    effectBadge: "Plant -30% · Pre-moistens",
    description: "Auto-hitched for sowing: plants briskly and gently waters freshly sown furrows.",
  },
  reaper: {
    id: "reaper",
    name: "Gentle Reaper",
    cost: 240,
    accentColor: "#E6A83A",
    effectBadge: "Harvest -30% · +Heirloom",
    description: "Auto-hitched for ripe fields: sweeps harvests cleanly while preserving Fine & Heirloom quality.",
  },
  duster: {
    id: "duster",
    name: "Botanical Duster",
    cost: 175,
    accentColor: "#6FAAA0",
    effectBadge: "Clears pests on pass",
    description: "Auto-hitched when pests appear on open beds: dusts crows, aphids & slugs cleanly from the tractor.",
  },
};

export const TRACTOR_IMPLEMENT_IDS = Object.keys(TRACTOR_IMPLEMENTS) as TractorImplementId[];

export interface AnimalTraitDefinition {
  id: AnimalTraitId;
  label: string;
  accentColor: string;
  speciesHint?: AnimalSpecies[];
  description: string;
}

export const ANIMAL_TRAIT_CATALOG: Record<AnimalTraitId, AnimalTraitDefinition> = {
  fluffy: {
    id: "fluffy",
    label: "Fluffy",
    accentColor: "#D3A66F",
    speciesHint: ["sheep"],
    description: "Silky fleece with higher Fine & Heirloom wool quality.",
  },
  rich_milk: {
    id: "rich_milk",
    label: "Rich Milk",
    accentColor: "#E6A83A",
    speciesHint: ["cow"],
    description: "Creamy pasture milk that favors Fine & Heirloom jugs.",
  },
  golden_egg: {
    id: "golden_egg",
    label: "Golden Clutch",
    accentColor: "#D9923B",
    speciesHint: ["chicken", "duck"],
    description: "Bright yolks and glossy shells favoring Fine & Heirloom eggs.",
  },
  hardy: {
    id: "hardy",
    label: "Hardy",
    accentColor: "#4E7350",
    description: "Thrives comfortably through winter frost & stormy weather.",
  },
  calm: {
    id: "calm",
    label: "Calm",
    accentColor: "#6FAAA0",
    description: "Steady temperament — happiness stays high longer.",
  },
  prolific: {
    id: "prolific",
    label: "Prolific",
    accentColor: "#B84B3D",
    description: "Produces slightly faster and welcomes newborn babies sooner.",
  },
};

export const ANIMAL_TRAIT_IDS = Object.keys(ANIMAL_TRAIT_CATALOG) as AnimalTraitId[];

export interface RotationRecipeDefinition {
  id: string;
  name: string;
  steps: CropId[];
  tagline: string;
}

export const ROTATION_RECIPES: RotationRecipeDefinition[] = [
  {
    id: "three_field",
    name: "Three-Field Classic",
    steps: ["wheat", "turnip", "tomato"],
    tagline: "Drain → Rest → Summer Basket",
  },
  {
    id: "hearth_harvest",
    name: "Hearth & Root",
    steps: ["pumpkin", "carrot", "cabbage"],
    tagline: "Prize Squash → Sweet Root → Soil Rest",
  },
  {
    id: "sun_meadow",
    name: "Sun & Berry",
    steps: ["sunflower", "strawberry", "turnip"],
    tagline: "Pollinator Bloom → Berries → Soil Rest",
  },
  {
    id: "lavender_lane",
    name: "Lavender Lane",
    steps: ["lavender", "sweet_corn", "potato"],
    tagline: "Apiary Bloom → Tall Corn → Frosty Root Rest",
  },
];

export const FARMHOUSE_TIERS: Array<{ tier: 1 | 2 | 3; name: string; requirement: string }> = [
  { tier: 1, name: "Timber Cottage", requirement: "Starting homestead" },
  { tier: 2, name: "Porch & Weathervane", requirement: "900+ coins earned or 2+ parcels or 1 ribbon" },
  { tier: 3, name: "Storybook Sunroom", requirement: "2,800+ coins earned or 3+ parcels or 3 ribbons" },
];

export const TOWN_TIERS: Array<{ tier: 0 | 1 | 2 | 3; name: string; requirement: string }> = [
  { tier: 0, name: "Quiet Country Lane", requirement: "Starting village edge" },
  { tier: 1, name: "Creekside Cottage", requirement: "2+ orders or 1+ ribbon or 600+ coins earned" },
  { tier: 2, name: "Market Hamlet", requirement: "5+ orders or 2+ ribbons or 1,800+ coins earned" },
  { tier: 3, name: "Bustling Fair Town", requirement: "9+ orders or 4+ ribbons or 4,000+ coins earned" },
];

/** Predictable seasonal market multiplier (SimFarm commodity calendar). */
export function seasonalPriceMultiplier(itemId: HarvestItemId, season: Season): number {
  const idx = SEASON_ORDER.indexOf(season);
  const safeIdx = idx >= 0 ? idx : 0;
  if (itemId in CROP_CATALOG) {
    const best = CROP_CATALOG[itemId as CropId].bestSeasons;
    if (best.includes(season)) return 0.88;
    const prevSeason = SEASON_ORDER[(safeIdx + 3) % 4]!;
    if (best.includes(prevSeason)) return 1.06;
    const nextSeason = SEASON_ORDER[(safeIdx + 1) % 4]!;
    if (best.includes(nextSeason)) return 1.2;
    return 1.34;
  }
  // Animal, fish & artisan seasonal demand cycles
  const curves: Partial<Record<HarvestItemId, [number, number, number, number]>> = {
    milk: [1.0, 0.94, 1.08, 1.24],
    wool: [0.92, 0.88, 1.18, 1.32],
    egg: [1.14, 0.96, 1.04, 1.16],
    duck_egg: [1.12, 1.02, 1.06, 1.18],
    goat_milk: [1.02, 0.96, 1.1, 1.26],
    truffle: [1.22, 1.08, 1.28, 1.4],
    goose_egg: [1.1, 1.0, 1.08, 1.2],
    carp: [0.96, 0.92, 1.12, 1.26],
    trout: [1.04, 0.95, 1.15, 1.28],
    koi: [1.18, 1.08, 1.12, 1.22],
    flour: [1.06, 0.95, 1.1, 1.28],
    jam: [1.15, 0.96, 1.08, 1.32],
    cheese: [1.08, 1.0, 1.16, 1.3],
    smoked_fish: [1.12, 0.98, 1.18, 1.34],
    honey: [1.14, 1.04, 1.12, 1.32],
  };
  return curves[itemId]?.[safeIdx] ?? 1.05;
}

/** Four-season sparkline values starting from the current season for Market UI. */
export function getSeasonalPriceTrend(state: FarmState, itemId: HarvestItemId): Array<{ season: Season; mult: number }> {
  const current = state.clock.season ?? "spring";
  const start = Math.max(0, SEASON_ORDER.indexOf(current));
  const out: Array<{ season: Season; mult: number }> = [];
  for (let i = 0; i < 4; i++) {
    const s = SEASON_ORDER[(start + i) % 4]!;
    const ribbonBonus = state.countyFair?.ribbonBonuses?.[itemId] ?? 0;
    out.push({ season: s, mult: Number((seasonalPriceMultiplier(itemId, s) + ribbonBonus).toFixed(2)) });
  }
  return out;
}

export function computeFarmhouseTier(state: FarmState): 1 | 2 | 3 {
  const earned = state.stats?.totalCoinsEarned ?? 0;
  const parcels = state.unlockedParcels?.length ?? 1;
  const ribbons = state.countyFair?.ribbons?.length ?? 0;
  if (earned >= 2800 || parcels >= 3 || ribbons >= 3) return 3;
  if (earned >= 900 || parcels >= 2 || ribbons >= 1) return 2;
  return 1;
}

export function computeTownTier(state: FarmState): 0 | 1 | 2 | 3 {
  const earned = state.stats?.totalCoinsEarned ?? 0;
  const orders = state.stats?.ordersCompleted ?? 0;
  const ribbons = state.countyFair?.ribbons?.length ?? 0;
  const transitDone = state.transit?.completedCount ?? 0;
  if (orders + transitDone * 2 >= 9 || ribbons >= 4 || earned >= 4000) return 3;
  if (orders + transitDone * 2 >= 5 || ribbons >= 2 || earned >= 1800) return 2;
  if (orders + transitDone * 2 >= 2 || ribbons >= 1 || earned >= 600) return 1;
  return 0;
}

/* ------------------------------------------------------------------ */
/*  Ecology, Wildlife, Hearth Kitchen, Cultivars & Transit Catalogs   */
/* ------------------------------------------------------------------ */

export interface HearthMealDefinition {
  id: HearthMealId;
  name: string;
  ingredients: Array<{ itemId: HarvestItemId; qty: number }>;
  buffDurationMs: number;
  workSpeedBonus: number;
  xpBonus: number;
  heirloomBonus: number;
  moodGain: number;
  buffLabel: string;
  chatter: string;
}

export const HEARTH_MEALS: Record<HearthMealId, HearthMealDefinition> = {
  pancakes: {
    id: "pancakes",
    name: "Morning Pancakes",
    ingredients: [
      { itemId: "flour", qty: 1 },
      { itemId: "milk", qty: 1 },
      { itemId: "egg", qty: 1 },
    ],
    buffDurationMs: 720_000,
    workSpeedBonus: 0.18,
    xpBonus: 0.1,
    heirloomBonus: 0,
    moodGain: 16,
    buffLabel: "+18% crew speed · +16 mood",
    chatter: "Warm pancakes before the sunrise!",
  },
  autumn_pie: {
    id: "autumn_pie",
    name: "Hearth Pumpkin Pie",
    ingredients: [
      { itemId: "pumpkin", qty: 1 },
      { itemId: "cheese", qty: 1 },
    ],
    buffDurationMs: 720_000,
    workSpeedBonus: 0.12,
    xpBonus: 0.25,
    heirloomBonus: 0.05,
    moodGain: 20,
    buffLabel: "+25% crew XP · +20 mood",
    chatter: "Best hearth pie in the whole valley!",
  },
  pond_stew: {
    id: "pond_stew",
    name: "Creekside Pond Stew",
    ingredients: [
      { itemId: "carp", qty: 1 },
      { itemId: "carrot", qty: 1 },
    ],
    buffDurationMs: 720_000,
    workSpeedBonus: 0.22,
    xpBonus: 0.12,
    heirloomBonus: 0,
    moodGain: 18,
    buffLabel: "+22% chore speed · +18 mood",
    chatter: "Savory stew keeps boots lively!",
  },
  berry_tart: {
    id: "berry_tart",
    name: "Orchard Honey Tart",
    ingredients: [
      { itemId: "strawberry", qty: 1 },
      { itemId: "honey", qty: 1 },
    ],
    buffDurationMs: 720_000,
    workSpeedBonus: 0.14,
    xpBonus: 0.15,
    heirloomBonus: 0.18,
    moodGain: 24,
    buffLabel: "+18% Heirloom luck · +24 mood",
    chatter: "Sweet honey tart — everyone's beaming!",
  },
};

export const HEARTH_MEAL_IDS = Object.keys(HEARTH_MEALS) as HearthMealId[];

export interface CultivarDefinition {
  id: CultivarId;
  name: string;
  parentCrop: CropId;
  companionCrop: CropId;
  tintHex: string;
  accentColor: string;
  description: string;
}

export const CULTIVAR_CATALOG: Record<CultivarId, CultivarDefinition> = {
  moonlit_pumpkin: {
    id: "moonlit_pumpkin",
    name: "Moonlit White Pumpkin",
    parentCrop: "pumpkin",
    companionCrop: "sunflower",
    tintHex: "#F4ECD8",
    accentColor: "#E8D5A8",
    description: "Cross-pollinate Pumpkin beside Sunflower in rich bee-pollinated soil.",
  },
  ruby_carrot: {
    id: "ruby_carrot",
    name: "Ruby Heirloom Carrot",
    parentCrop: "carrot",
    companionCrop: "strawberry",
    tintHex: "#C84B52",
    accentColor: "#C84B52",
    description: "Cross-pollinate Carrot beside Strawberry in rich bee-pollinated soil.",
  },
  golden_sunwheat: {
    id: "golden_sunwheat",
    name: "Golden Sun-Wheat",
    parentCrop: "wheat",
    companionCrop: "sunflower",
    tintHex: "#F5C84C",
    accentColor: "#E6A83A",
    description: "Cross-pollinate Wheat beside Sunflower in rich bee-pollinated soil.",
  },
  striped_tomato: {
    id: "striped_tomato",
    name: "Striped Tiger Tomato",
    parentCrop: "tomato",
    companionCrop: "cabbage",
    tintHex: "#D97A38",
    accentColor: "#B84B3D",
    description: "Cross-pollinate Tomato beside Cabbage in rich bee-pollinated soil.",
  },
};

export const CULTIVAR_IDS = Object.keys(CULTIVAR_CATALOG) as CultivarId[];

export const WILDLIFE_CATALOG: Record<WildlifeSpecies, { species: WildlifeSpecies; name: string; habitat: string; scrapbookId: string; accentColor: string }> = {
  frog: {
    species: "frog",
    name: "Lilypad Frog",
    habitat: "Pond banks & rain showers",
    scrapbookId: "sketch_frog",
    accentColor: "#648740",
  },
  hedgehog: {
    species: "hedgehog",
    name: "Dusk Hedgehog",
    habitat: "Garden beds & slug hunting",
    scrapbookId: "sketch_hedgehog",
    accentColor: "#8C6245",
  },
  songbird: {
    species: "songbird",
    name: "Orchard Songbird",
    habitat: "Mature fruit trees & blooms",
    scrapbookId: "sketch_songbird",
    accentColor: "#E6A83A",
  },
  fox: {
    species: "fox",
    name: "Shy Red Fox",
    habitat: "Hedgerow edges & dusk meadows",
    scrapbookId: "sketch_fox",
    accentColor: "#C85A32",
  },
};

export const TRANSIT_RESTORE_COST: Record<TransitKind, { parcel: ParcelId; cost: number; name: string; dockX: number; dockZ: number }> = {
  barge: {
    parcel: "duck_creek",
    cost: 220,
    name: "Duck Creek Wharf",
    dockX: 29,
    dockZ: 18,
  },
  train: {
    parcel: "golden_valley",
    cost: 260,
    name: "Golden Valley Rail Siding",
    dockX: 20,
    dockZ: 33,
  },
};
