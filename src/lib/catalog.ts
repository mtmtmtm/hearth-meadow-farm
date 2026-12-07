import type {
  AnimalProductId,
  AnimalSpecies,
  CropId,
  HarvestItemId,
  MachineryId,
  ParcelId,
} from "./types";

export interface CropDefinition {
  id: CropId;
  name: string;
  category: "vegetable" | "grain" | "fruit";
  seedCost: number;
  sellPrice: number;
  /** Full real-time growth duration in seconds (at neutral moisture/weather) */
  growSeconds: number;
  /** If true, returns to 55% growth after harvest instead of disappearing */
  regrows: boolean;
  regrowSeconds?: number;
  isTree?: boolean;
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
  productId: AnimalProductId;
  productName: string;
  productSellPrice: number;
  /** Seconds to produce one product when fed and reasonably happy */
  produceSeconds: number;
  speed: number;
  lovesWater: boolean;
  accentColor: string;
  description: string;
}

export interface MachineryDefinition {
  id: MachineryId;
  name: string;
  category: "machinery" | "pest_control" | "decor";
  cost: number;
  radius: number;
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

export const CROP_CATALOG: Record<CropId, CropDefinition> = {
  turnip: {
    id: "turnip",
    name: "Sweet Turnip",
    category: "vegetable",
    seedCost: 8,
    sellPrice: 18,
    growSeconds: 75,
    regrows: false,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#B76E9A",
    description: "Crisp starter root that pops up quickly between chores.",
  },
  carrot: {
    id: "carrot",
    name: "Honey Carrot",
    category: "vegetable",
    seedCost: 14,
    sellPrice: 30,
    growSeconds: 160,
    regrows: false,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#E07A38",
    description: "Sweet orange roots beloved by cows and villagers alike.",
  },
  wheat: {
    id: "wheat",
    name: "Sunburst Wheat",
    category: "grain",
    seedCost: 16,
    sellPrice: 34,
    growSeconds: 210,
    regrows: false,
    yieldMin: 2,
    yieldMax: 3,
    accentColor: "#E6A83A",
    description: "Golden stalks that ripple in the breeze and pair with windmills.",
  },
  cabbage: {
    id: "cabbage",
    name: "Meadow Cabbage",
    category: "vegetable",
    seedCost: 22,
    sellPrice: 52,
    growSeconds: 320,
    regrows: false,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#6EA45E",
    description: "Plump leafy heads; watch out for aphids on humid mornings.",
  },
  sunflower: {
    id: "sunflower",
    name: "Golden Sunflower",
    category: "grain",
    seedCost: 28,
    sellPrice: 68,
    growSeconds: 420,
    regrows: false,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#F0BA38",
    description: "Tall blooms that follow the sun and draw friendly butterflies.",
  },
  tomato: {
    id: "tomato",
    name: "Heirloom Tomato",
    category: "vegetable",
    seedCost: 34,
    sellPrice: 58,
    growSeconds: 480,
    regrows: true,
    regrowSeconds: 220,
    yieldMin: 2,
    yieldMax: 3,
    accentColor: "#B84B3D",
    description: "Staked ruby vines that keep fruiting harvest after harvest.",
  },
  strawberry: {
    id: "strawberry",
    name: "Wild Strawberry",
    category: "fruit",
    seedCost: 42,
    sellPrice: 66,
    growSeconds: 600,
    regrows: true,
    regrowSeconds: 260,
    yieldMin: 2,
    yieldMax: 3,
    accentColor: "#D85258",
    description: "Fragrant berry bushes that regrow sweet clusters all week.",
  },
  pumpkin: {
    id: "pumpkin",
    name: "Hearth Pumpkin",
    category: "vegetable",
    seedCost: 55,
    sellPrice: 155,
    growSeconds: 960,
    regrows: false,
    yieldMin: 1,
    yieldMax: 2,
    accentColor: "#D96F28",
    description: "Prize autumn squash that rewards patient offline growth.",
  },
  apple_tree: {
    id: "apple_tree",
    name: "Orchard Apple Tree",
    category: "fruit",
    seedCost: 110,
    sellPrice: 92,
    growSeconds: 1350,
    regrows: true,
    regrowSeconds: 600,
    isTree: true,
    yieldMin: 2,
    yieldMax: 4,
    accentColor: "#C84B3E",
    description: "Blossoms into a shady fruit tree that drops crisp apples regularly.",
  },
  peach_tree: {
    id: "peach_tree",
    name: "Sunbeam Peach Tree",
    category: "fruit",
    seedCost: 150,
    sellPrice: 125,
    growSeconds: 1800,
    regrows: true,
    regrowSeconds: 720,
    isTree: true,
    yieldMin: 2,
    yieldMax: 4,
    accentColor: "#E88B6A",
    description: "Pink-blossomed orchard tree prized for velvet summer peaches.",
  },
};

export const CROP_IDS = Object.keys(CROP_CATALOG) as CropId[];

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
    description: "Bustling backyard forager that lays warm speckled eggs.",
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
    description: "Loves splashing in ponds and rain puddles; lays prized duck eggs.",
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
    description: "Fluffy grazer that flocks with kin—watch for gaps in your fence!",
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
    description: "Gentle spotted grazer producing rich morning milk jugs.",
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
};

export const HARVEST_ITEMS: Record<
  HarvestItemId,
  { id: HarvestItemId; name: string; basePrice: number; accentColor: string; kind: "crop" | "animal" }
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
};

export const HARVEST_ITEM_IDS = Object.keys(HARVEST_ITEMS) as HarvestItemId[];

export const MACHINERY_CATALOG: Record<MachineryId, MachineryDefinition> = {
  sprinkler: {
    id: "sprinkler",
    name: "Brass Sprinkler",
    category: "machinery",
    cost: 120,
    radius: 2,
    accentColor: "#6FAAA0",
    description: "Gently mists a 5×5 patch of crops automatically—even while away.",
  },
  trough: {
    id: "trough",
    name: "Hay & Water Trough",
    category: "machinery",
    cost: 110,
    radius: 4,
    accentColor: "#D69E52",
    description: "Keeps nearby enclosed animals fed, happy, and producing offline.",
  },
  scarecrow: {
    id: "scarecrow",
    name: "Straw Scarecrow",
    category: "pest_control",
    cost: 85,
    radius: 4,
    accentColor: "#C86A3B",
    description: "Wards off hungry crows across nearby crop beds.",
  },
  ladybug_box: {
    id: "ladybug_box",
    name: "Ladybug Habitat",
    category: "pest_control",
    cost: 130,
    radius: 4,
    accentColor: "#C84B3E",
    description: "Eco-friendly wooden box that clears aphids and garden slugs naturally.",
  },
  owl_perch: {
    id: "owl_perch",
    name: "Barn Owl Perch",
    category: "pest_control",
    cost: 165,
    radius: 5,
    accentColor: "#7F6B5D",
    description: "Nocturnal guardian protecting crops and deterring night pests.",
  },
  windmill: {
    id: "windmill",
    name: "Timber Windmill",
    category: "machinery",
    cost: 320,
    radius: 6,
    accentColor: "#E6A83A",
    description: "Catches meadow breezes to speed nearby growth (+25%) & mill steady coin.",
  },
  tractor: {
    id: "tractor",
    name: "Vintage Tractor",
    category: "machinery",
    cost: 420,
    radius: 1,
    accentColor: "#B84B3D",
    description: "Rideable farm classic! Doubles speed and tills/harvests a wider swath.",
  },
  lantern: {
    id: "lantern",
    name: "Post Lantern",
    category: "decor",
    cost: 35,
    radius: 3,
    accentColor: "#F5C05A",
    description: "Casts a warm amber glow across paths and pens at dusk and night.",
  },
};

export const MACHINERY_IDS = Object.keys(MACHINERY_CATALOG) as MachineryId[];

export const PARCEL_CATALOG: Record<ParcelId, ParcelDefinition> = {
  homestead: {
    id: "homestead",
    name: "Home Homestead",
    cost: 0,
    growthBonus: 0,
    accentColor: "#8EA65A",
    description: "Your cozy starter meadow with farmhouse barn, pond, and heirloom apple tree.",
  },
  duck_creek: {
    id: "duck_creek",
    name: "Duck Creek Meadow",
    cost: 280,
    growthBonus: 0.08,
    accentColor: "#6FAAA0",
    description: "Eastern creekside with shimmering ponds that ducks adore.",
  },
  sunny_orchard: {
    id: "sunny_orchard",
    name: "Sunny Orchard Slope",
    cost: 360,
    growthBonus: 0.15,
    accentColor: "#D98A4E",
    description: "Sun-warmed northern terrace ideal for fruit trees and tomatoes.",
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
export const FENCE_REPAIR_COST = 2;
export const SPRAY_COST = 3;

export const ANIMAL_NAMES: Record<AnimalSpecies, string[]> = {
  cow: ["Clover", "Buttercup", "Maple", "Daisy", "Hazel", "Mochi", "Bramble"],
  sheep: ["Woolly", "Pippin", "Cloud", "Nutmeg", "Floss", "Biscuit", "Thistle"],
  chicken: ["Nugget", "Ginger", "Peep", "Saffron", "Tilly", "Pip", "Cinnamon"],
  duck: ["Puddle", "Waddles", "Reed", "Quackers", "Willow", "Mallow", "Splash"],
};
