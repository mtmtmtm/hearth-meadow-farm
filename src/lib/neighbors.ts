import {
  ANIMAL_NAMES,
  CROP_IDS,
  FISH_SPECIES_LIST,
  HARVEST_ITEM_IDS,
  MACHINERY_IDS,
} from "./catalog";
import {
  getParcelForCoord,
  HOMESTEAD_MAX,
  HOMESTEAD_MIN,
  tileIndex,
  WORLD_SIZE,
  type AnimalInstance,
  type AnimalSpecies,
  type CropId,
  type FarmState,
  type FarmTile,
  type FishSpecies,
  type HarvestItemId,
  type MachineryId,
  type NeighborFarmSummary,
  type ParcelId,
  type WeatherType,
} from "./types";

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function computeTerrainElevation(x: number, z: number, seed: number): number {
  const s = (seed % 997) * 0.013;
  const hill1 = Math.sin(x * 0.21 + s) * Math.cos(z * 0.19 - s) * 0.22;
  const hill2 = Math.sin((x + z) * 0.12 + s * 2) * 0.12;
  const northSlope = z < HOMESTEAD_MIN ? (HOMESTEAD_MIN - z) * 0.055 : 0;
  const eastDip = x > HOMESTEAD_MAX ? -0.08 : 0;
  return Math.max(0, 0.24 + hill1 + hill2 + northSlope + eastDip);
}

interface CuratedFarmBlueprint {
  id: string;
  name: string;
  ownerName: string;
  tagline: string;
  seed: number;
  weather: WeatherType;
  unlockedParcels: ParcelId[];
  crops: Array<{ x: number; z: number; id: CropId; growth: number }>;
  fences: Array<{ x: number; z: number; isGate?: boolean; isOpen?: boolean }>;
  machinery: Array<{ x: number; z: number; id: MachineryId }>;
  animals: Array<{ species: AnimalSpecies; x: number; z: number; name?: string }>;
}

const CURATED_BLUEPRINTS: CuratedFarmBlueprint[] = [
  {
    id: "neighbor-maren-orchard",
    name: "Maren's Willow Orchard",
    ownerName: "Maren",
    tagline: "Blossoming apple & peach terrace with brass sprinklers and grazing sheep.",
    seed: 4102,
    weather: "sunny",
    unlockedParcels: ["homestead", "sunny_orchard"],
    crops: [
      { x: 11, z: 11, id: "apple_tree", growth: 1 },
      { x: 14, z: 11, id: "peach_tree", growth: 0.92 },
      { x: 17, z: 11, id: "apple_tree", growth: 0.78 },
      { x: 11, z: 14, id: "tomato", growth: 1 },
      { x: 12, z: 14, id: "tomato", growth: 0.85 },
      { x: 13, z: 14, id: "strawberry", growth: 1 },
      { x: 14, z: 14, id: "strawberry", growth: 0.9 },
      { x: 11, z: 15, id: "sunflower", growth: 1 },
      { x: 12, z: 15, id: "sunflower", growth: 1 },
      { x: 13, z: 15, id: "carrot", growth: 0.7 },
      { x: 14, z: 15, id: "carrot", growth: 0.95 },
      { x: 12, z: 6, id: "peach_tree", growth: 1 },
      { x: 16, z: 6, id: "apple_tree", growth: 1 },
    ],
    fences: [
      // Closed 6x6 pen around x:19..24, z:15..20
      ...[19, 20, 21, 22, 23, 24].map((x) => ({ x, z: 15 })),
      ...[19, 20, 21, 22, 23, 24].map((x) => ({ x, z: 20, isGate: x === 21 })),
      ...[16, 17, 18, 19].map((z) => ({ x: 19, z })),
      ...[16, 17, 18, 19].map((z) => ({ x: 24, z })),
    ],
    machinery: [
      { x: 13, z: 13, id: "sprinkler" },
      { x: 15, z: 14, id: "scarecrow" },
      { x: 21, z: 17, id: "trough" },
      { x: 17, z: 14, id: "lantern" },
      { x: 18, z: 10, id: "windmill" },
      { x: 14, z: 11, id: "preserves_kitchen" },
      { x: 16, z: 20, id: "farm_stand" },
      { x: 18, z: 14, id: "bench" },
    ],
    animals: [
      { species: "sheep", x: 20.6, z: 17.2, name: "Cloud" },
      { species: "sheep", x: 22.3, z: 18.1, name: "Pippin" },
      { species: "chicken", x: 21.2, z: 18.7, name: "Saffron" },
      { species: "cow", x: 22.4, z: 16.6, name: "Clover" },
    ],
  },
  {
    id: "neighbor-sora-duck-creek",
    name: "Sora's Duck-Pond Terraces",
    ownerName: "Sora",
    tagline: "Rain-kissed creek meadow full of splashing ducks and heirloom veggies.",
    seed: 7819,
    weather: "rain",
    unlockedParcels: ["homestead", "duck_creek"],
    crops: [
      { x: 11, z: 13, id: "cabbage", growth: 1 },
      { x: 12, z: 13, id: "cabbage", growth: 0.9 },
      { x: 13, z: 13, id: "cabbage", growth: 0.65 },
      { x: 11, z: 14, id: "turnip", growth: 1 },
      { x: 12, z: 14, id: "turnip", growth: 1 },
      { x: 13, z: 14, id: "wheat", growth: 0.9 },
      { x: 14, z: 14, id: "wheat", growth: 1 },
      { x: 11, z: 16, id: "strawberry", growth: 1 },
      { x: 12, z: 16, id: "strawberry", growth: 0.8 },
    ],
    fences: [
      ...[18, 19, 20, 21, 22, 23, 24].map((x) => ({ x, z: 14 })),
      ...[18, 19, 20, 21, 22, 23, 24].map((x) => ({ x, z: 21, isGate: x === 20 })),
      ...[15, 16, 17, 18, 19, 20].map((z) => ({ x: 18, z })),
      ...[15, 16, 17, 18, 19, 20].map((z) => ({ x: 24, z })),
    ],
    machinery: [
      { x: 14, z: 13, id: "ladybug_box" },
      { x: 15, z: 16, id: "lantern" },
      { x: 20, z: 16, id: "trough" },
      { x: 20, z: 23, id: "fishing_booth" },
    ],
    animals: [
      { species: "duck", x: 21.4, z: 18.2, name: "Puddle" },
      { species: "duck", x: 22.1, z: 19.0, name: "Reed" },
      { species: "duck", x: 20.5, z: 19.3, name: "Waddles" },
      { species: "chicken", x: 19.6, z: 16.5, name: "Ginger" },
    ],
  },
  {
    id: "neighbor-bram-woolly-hollow",
    name: "Bram's Woolly Hollow",
    ownerName: "Bram",
    tagline: "Bustling ranch with cows, sheep, vintage tractor, and golden wheat fields.",
    seed: 9321,
    weather: "breezy",
    unlockedParcels: ["homestead", "whispering_pines"],
    crops: [
      ...[11, 12, 13, 14, 15].map((x) => ({ x, z: 13, id: "wheat" as CropId, growth: 1 })),
      ...[11, 12, 13, 14, 15].map((x) => ({ x, z: 14, id: "wheat" as CropId, growth: 0.85 })),
      ...[11, 12, 13, 14, 15].map((x) => ({ x, z: 16, id: "sunflower" as CropId, growth: 0.95 })),
    ],
    fences: [
      ...[18, 19, 20, 21, 22, 23, 24, 25].map((x) => ({ x, z: 13 })),
      ...[18, 19, 20, 21, 22, 23, 24, 25].map((x) => ({ x, z: 21, isGate: x === 21 })),
      ...[14, 15, 16, 17, 18, 19, 20].map((z) => ({ x: 18, z })),
      ...[14, 15, 16, 17, 18, 19, 20].map((z) => ({ x: 25, z })),
    ],
    machinery: [
      { x: 16, z: 15, id: "tractor" },
      { x: 14, z: 11, id: "windmill" },
      { x: 22, z: 16, id: "trough" },
      { x: 17, z: 17, id: "owl_perch" },
    ],
    animals: [
      { species: "cow", x: 20.5, z: 15.8, name: "Buttercup" },
      { species: "cow", x: 23.1, z: 18.2, name: "Maple" },
      { species: "sheep", x: 21.4, z: 19.2, name: "Woolly" },
      { species: "sheep", x: 19.7, z: 17.6, name: "Nutmeg" },
      { species: "sheep", x: 23.4, z: 15.4, name: "Thistle" },
    ],
  },
  {
    id: "neighbor-barnaby-pumpkin",
    name: "Old Barnaby's Pumpkin Patch",
    ownerName: "Barnaby",
    tagline: "Prize autumn pumpkins and lanterns—mind the cheeky sheep by the open gate!",
    seed: 2208,
    weather: "sunny",
    unlockedParcels: ["homestead", "golden_valley"],
    crops: [
      { x: 11, z: 13, id: "pumpkin", growth: 1 },
      { x: 13, z: 13, id: "pumpkin", growth: 0.92 },
      { x: 15, z: 13, id: "pumpkin", growth: 1 },
      { x: 11, z: 15, id: "pumpkin", growth: 0.8 },
      { x: 13, z: 15, id: "tomato", growth: 1 },
      { x: 15, z: 15, id: "sunflower", growth: 1 },
      { x: 12, z: 17, id: "carrot", growth: 1 },
      { x: 14, z: 17, id: "carrot", growth: 0.75 },
    ],
    fences: [
      // Deliberately leaves a charming open gate so visitors see the escape mechanic live!
      ...[19, 20, 21, 22, 23, 24].map((x) => ({ x, z: 15 })),
      ...[19, 20, 21, 22, 23, 24].map((x) => ({ x, z: 20, isGate: x === 21, isOpen: x === 21 })),
      ...[16, 17, 18, 19].map((z) => ({ x: 19, z })),
      ...[16, 17, 18, 19].map((z) => ({ x: 24, z })),
    ],
    machinery: [
      { x: 14, z: 14, id: "scarecrow" },
      { x: 16, z: 16, id: "lantern" },
      { x: 12, z: 14, id: "lantern" },
      { x: 21, z: 17, id: "trough" },
    ],
    animals: [
      { species: "sheep", x: 18.2, z: 19.6, name: "Biscuit" },
      { species: "chicken", x: 21.5, z: 18.0, name: "Nugget" },
      { species: "cow", x: 22.5, z: 17.1, name: "Daisy" },
    ],
  },
];

export function buildCuratedNeighborFarm(farmId: string, nowMs = Date.now()): FarmState | null {
  const bp = CURATED_BLUEPRINTS.find((b) => b.id === farmId);
  if (!bp) return null;

  const rand = seededRandom(bp.seed);
  const tiles: FarmTile[] = new Array(WORLD_SIZE * WORLD_SIZE);

  for (let z = 0; z < WORLD_SIZE; z++) {
    for (let x = 0; x < WORLD_SIZE; x++) {
      const parcelId = getParcelForCoord(x, z);
      const isPond =
        (x >= 21 && x <= 23 && z >= 22 && z <= 24) ||
        (parcelId === "duck_creek" && x >= 29 && x <= 32 && z >= 14 && z <= 20);
      const isPath =
        (x === 17 && z >= 12 && z <= 23) || (z === 19 && x >= 11 && x <= 18);

      let ground: FarmTile["ground"] = "grass";
      if (isPond) ground = "water";
      else if (isPath) ground = "path";
      else if (rand() < 0.14) ground = "meadow_flower";

      const isBorderTree =
        !isPond &&
        !isPath &&
        (x <= 1 || z <= 1 || x >= WORLD_SIZE - 2 || z >= WORLD_SIZE - 2) &&
        rand() < 0.45;

      tiles[tileIndex(x, z)] = {
        x,
        z,
        parcelId,
        ground,
        elevation: isPond ? 0.04 : computeTerrainElevation(x, z, bp.seed),
        moisture: isPond ? 1 : bp.weather === "rain" ? 0.85 : 0.32,
        grazed: 0,
        wildflower: ground === "meadow_flower" ? 0.5 + rand() * 0.5 : rand() * 0.25,
        crop: null,
        structure: isBorderTree
          ? { type: "wild_tree", placedAt: nowMs - 86400_000, variantSeed: rand() }
          : null,
        pest: null,
        enclosureId: null,
      };
    }
  }

  // Place farmhouse barn, warehouse & animal coop
  tiles[tileIndex(17, 10)].structure = { type: "barn", placedAt: nowMs - 86400_000, variantSeed: 0.4 };
  tiles[tileIndex(15, 11)].structure = { type: "warehouse", placedAt: nowMs - 86400_000, variantSeed: 0.5 };
  tiles[tileIndex(23, 16)].structure = { type: "coop", placedAt: nowMs - 86400_000, variantSeed: 0.7 };

  // Stock a couple of pond fish in neighbor ponds so visiting feels extra lively!
  tiles[tileIndex(22, 23)].fish = {
    species: bp.id === "neighbor-sora-duck-creek" ? "koi" : "carp",
    stockedAt: nowMs - 180_000,
    growth: 0.85,
    fedBoost: 0.6,
    variantSeed: 0.31,
  };
  tiles[tileIndex(21, 23)].fish = {
    species: "trout",
    stockedAt: nowMs - 140_000,
    growth: 0.55,
    fedBoost: 0.4,
    variantSeed: 0.77,
  };

  for (const c of bp.crops) {
    const t = tiles[tileIndex(c.x, c.z)];
    if (!t || t.ground === "water") continue;
    t.ground = "soil";
    t.moisture = 0.65;
    t.structure = null;
    t.crop = {
      id: c.id,
      plantedAt: nowMs - 180_000,
      growth: c.growth,
      regrowHarvests: 0,
      variantSeed: rand(),
      nibbled: false,
    };
  }

  for (const f of bp.fences) {
    const t = tiles[tileIndex(f.x, f.z)];
    if (!t || t.ground === "water") continue;
    t.structure = {
      type: f.isGate ? "gate" : "fence",
      isOpen: Boolean(f.isOpen),
      placedAt: nowMs - 86400_000,
      variantSeed: rand(),
    };
  }

  for (const m of bp.machinery) {
    const t = tiles[tileIndex(m.x, m.z)];
    if (!t || t.ground === "water") continue;
    t.structure = {
      type: m.id,
      placedAt: nowMs - 43200_000,
      variantSeed: rand(),
    };
  }

  const animals: AnimalInstance[] = bp.animals.map((a, idx) => ({
    id: `${bp.id}-animal-${idx}`,
    species: a.species,
    name: a.name ?? ANIMAL_NAMES[a.species][idx % ANIMAL_NAMES[a.species].length],
    x: a.x,
    z: a.z,
    vx: 0,
    vz: 0,
    facing: idx % 2 === 0 ? 1 : -1,
    targetX: a.x,
    targetZ: a.z,
    state: "grazing",
    happiness: 84,
    hunger: 82,
    productProgress: 0.6,
    productReady: idx % 2 === 0,
    enclosed: true,
    enclosureId: 1,
    escaped: bp.id === "neighbor-barnaby-pumpkin" && idx === 0,
    lastPetAt: 0,
    stateTimer: 2 + rand() * 3,
    variantSeed: rand(),
    isBaby: bp.id === "neighbor-maren-orchard" && idx === 1,
    maturity: bp.id === "neighbor-maren-orchard" && idx === 1 ? 0.35 : 1,
    breedReadyAt: 0,
  }));

  const seeds = Object.fromEntries(CROP_IDS.map((id) => [id, 4])) as Record<CropId, number>;
  const fishFry = Object.fromEntries(FISH_SPECIES_LIST.map((s) => [s, 2])) as Record<FishSpecies, number>;
  const harvest = Object.fromEntries(HARVEST_ITEM_IDS.map((id) => [id, 0])) as Record<
    HarvestItemId,
    number
  >;
  const machinery = Object.fromEntries(MACHINERY_IDS.map((id) => [id, 0])) as Record<
    MachineryId,
    number
  >;
  const multipliers = Object.fromEntries(HARVEST_ITEM_IDS.map((id) => [id, 1])) as Record<
    HarvestItemId,
    number
  >;

  return {
    version: 1,
    id: bp.id,
    name: bp.name,
    ownerName: bp.ownerName,
    seed: bp.seed,
    createdAt: nowMs - 86400_000 * 3,
    lastSimulatedAt: nowMs - 120_000,
    coins: 420,
    unlockedParcels: [...bp.unlockedParcels],
    tiles,
    animals,
    farmers: [
      {
        id: `${bp.id}-farmer-0`,
        name: bp.ownerName,
        accentColor: "#B84B3D",
        x: 17,
        z: 19,
        facing: 1,
        moving: false,
        working: false,
        workAnimTimer: 0,
        ridingTractor: false,
        activeTask: null,
        path: [],
        status: "Tending the farm",
        restTimer: 0.4,
      },
    ],
    plans: [],
    player: {
      x: 17,
      z: 19,
      facing: 1,
      moving: false,
      working: false,
      workAnimTimer: 0,
      ridingTractor: false,
      controlMode: "mouse",
      activeTask: null,
      taskQueue: [],
      path: [],
    },
    clock: {
      dayCount: 6,
      timeOfDay: 0.68,
      weather: bp.weather,
      nextWeather: "sunny",
      weatherChangedAt: nowMs - 60_000,
      weatherDurationMs: 360_000,
      windStrength: bp.weather === "breezy" ? 0.6 : bp.weather === "rain" ? 0.45 : 0.22,
      rainIntensity: bp.weather === "rain" ? 0.72 : 0,
      lightningFlash: 0,
    },
    inventory: { seeds, fishFry, harvest, machinery, feed: 20 },
    market: {
      multipliers,
      featuredItem: "tomato",
      refreshesAt: nowMs + 3_600_000,
    },
    enclosure: {
      closedPenCount: 1,
      totalPenTiles: 20,
      openGaps: [],
      escapedAnimalIds: animals.filter((a) => a.escaped).map((a) => a.id),
      damagedFences: [],
    },
    guestbook: [
      {
        id: `${bp.id}-gb-1`,
        visitorName: "Clara",
        message: "Love how peaceful the orchard feels at golden hour!",
        helpedWaterCount: 3,
        timestamp: nowMs - 7_200_000,
      },
    ],
    stats: {
      totalHarvested: 42,
      totalCoinsEarned: 1280,
      animalsCollected: 19,
      pestsCleared: 5,
      visitorsHelped: 4,
    },
    recentEvents: [],
  };
}

export function getCuratedNeighborSummaries(nowMs = Date.now()): NeighborFarmSummary[] {
  return CURATED_BLUEPRINTS.map((bp) => ({
    id: bp.id,
    name: bp.name,
    ownerName: bp.ownerName,
    tagline: bp.tagline,
    isCurated: true,
    cropCount: bp.crops.length,
    animalCount: bp.animals.length,
    unlockedParcelCount: bp.unlockedParcels.length,
    weather: bp.weather,
    updatedAt: nowMs,
  }));
}
