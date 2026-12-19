import { HARVEST_ITEMS } from "../lib/catalog";
import type { CropId, FarmState, HarvestItemId } from "../lib/types";
import { clamp } from "./weather";

export type SpecializationId =
  | "organic"
  | "industrial"
  | "livestock"
  | "aquaculture"
  | "orchard"
  | "agritourism"
  | "wildlife_sanctuary";

export interface SpecializationDefinition {
  id: SpecializationId;
  name: string;
  shortName: string;
  titlePrefix: string;
  titleSuffix: string;
  accentColor: string;
  tagline: string;
  benefitSummary: string;
  keyItems: HarvestItemId[];
}

export const SPECIALIZATION_ORDER: SpecializationId[] = [
  "organic",
  "industrial",
  "livestock",
  "aquaculture",
  "orchard",
  "agritourism",
  "wildlife_sanctuary",
];

export const SPECIALIZATION_CATALOG: Record<SpecializationId, SpecializationDefinition> = {
  organic: {
    id: "organic",
    name: "Organic Heritage",
    shortName: "Organic",
    titlePrefix: "Organic",
    titleSuffix: "Heritage Farm",
    accentColor: "#4e7350",
    tagline: "Living soil, compost tumblers, hedgerows & heirloom harvests.",
    benefitSummary: "+14% organic market value, +10% Heirloom/Fine bonus, gentle soil fertility recovery.",
    keyItems: ["carrot", "tomato", "pumpkin", "lavender", "honey", "jam"],
  },
  industrial: {
    id: "industrial",
    name: "Modern Industrial",
    shortName: "Industrial",
    titlePrefix: "Mechanized",
    titleSuffix: "Agri-Works",
    accentColor: "#9E6A42",
    tagline: "Tractors, irrigation networks, windmills & bulk wholesale logistics.",
    benefitSummary: "-28% regional transport costs, +14% wholesale contract payouts, +10% grain/flour value.",
    keyItems: ["wheat", "sweet_corn", "potato", "flour", "sunflower"],
  },
  livestock: {
    id: "livestock",
    name: "Pastoral Livestock",
    shortName: "Livestock",
    titlePrefix: "Pastoral",
    titleSuffix: "Ranch & Dairy",
    accentColor: "#B84B3D",
    tagline: "Thriving herds, creamery wheels, warm coops & wool craft.",
    benefitSummary: "+16% dairy, egg, wool & truffle value, gentle herd comfort recovery, faster Dairy growth.",
    keyItems: ["milk", "goat_milk", "cheese", "wool", "egg", "duck_egg", "goose_egg", "truffle"],
  },
  aquaculture: {
    id: "aquaculture",
    name: "Pond Aquaculture",
    shortName: "Aquaculture",
    titlePrefix: "Creekside",
    titleSuffix: "Fishery",
    accentColor: "#5E9FA3",
    tagline: "Aerated ponds, lakeside booths, ducks & alder-smoked catches.",
    benefitSummary: "+18% fish & smoked fish value, bonus pond fish growth tick, +12% Harbor town deals.",
    keyItems: ["carp", "trout", "koi", "smoked_fish", "duck_egg"],
  },
  orchard: {
    id: "orchard",
    name: "Sunlit Orchard",
    shortName: "Orchard",
    titlePrefix: "Sunlit",
    titleSuffix: "Orchard Estate",
    accentColor: "#D85258",
    tagline: "Fruit trees, berry lanes, cedar apiaries & cider pressings.",
    benefitSummary: "+16% fruit, jam & honey value, passive orchard pollination, faster Cider House growth.",
    keyItems: ["apple_tree", "peach_tree", "cherry_tree", "strawberry", "blueberry", "honeydew", "jam", "honey"],
  },
  agritourism: {
    id: "agritourism",
    name: "Cozy Agritourism",
    shortName: "Agritourism",
    titlePrefix: "Storybook",
    titleSuffix: "Guest Meadow",
    accentColor: "#E6A83A",
    tagline: "Farm stands, benches, lantern walks, blooms & welcoming hospitality.",
    benefitSummary: "+38% tourist flow, periodic hospitality ticket income, +20% villager trust gains.",
    keyItems: ["sunflower", "lavender", "honey", "jam", "cheese", "koi"],
  },
  wildlife_sanctuary: {
    id: "wildlife_sanctuary",
    name: "Wildlife Sanctuary",
    shortName: "Sanctuary",
    titlePrefix: "Wildflower",
    titleSuffix: "Sanctuary",
    accentColor: "#6FAAA0",
    tagline: "Meadow wildflowers, ponds, owl perches, ladybug boxes & shy wildlife.",
    benefitSummary: "Daily conservation grant coins & reputation, natural pest suppression, eco-tourist boost.",
    keyItems: ["honey", "lavender", "blueberry", "truffle", "koi"],
  },
};

export interface SpecializationState {
  primary: SpecializationId | null;
  secondary: SpecializationId | null;
  affinities: Record<SpecializationId, number>; // 0..100 organic farm score
  identityTitle: string;
  changedAt: number;
  conservationGrantsEarned: number;
  agritourismIncomeEarned: number;
}

export interface SpecializationProfile {
  primary: SpecializationId | null;
  secondary: SpecializationId | null;
  effectiveWeights: Record<SpecializationId, number>; // 0..1.25
  affinities: Record<SpecializationId, number>;
  identityTitle: string;
  transportDiscount: number; // 0..0.42
  contractBonus: number; // 0..0.28
  tourismBoost: number; // 1..1.65
  trustGainMultiplier: number; // 1..1.35
  activePerks: string[];
}

const FRUIT_CROPS = new Set<CropId>(["apple_tree", "peach_tree", "cherry_tree", "strawberry", "blueberry", "honeydew"]);
const GRAIN_CROPS = new Set<CropId>(["wheat", "sweet_corn", "potato", "sunflower"]);

export function createInitialSpecializationState(nowMs: number): SpecializationState {
  return {
    primary: null,
    secondary: null,
    affinities: {
      organic: 10,
      industrial: 5,
      livestock: 15,
      aquaculture: 5,
      orchard: 10,
      agritourism: 8,
      wildlife_sanctuary: 12,
    },
    identityTitle: "Hearthside Homestead",
    changedAt: nowMs,
    conservationGrantsEarned: 0,
    agritourismIncomeEarned: 0,
  };
}

/** Measures how naturally a farm embodies each of the 7 specializations (0..100). */
export function computeFarmAffinities(state: FarmState): Record<SpecializationId, number> {
  let soilFertilitySum = 0;
  let soilCount = 0;
  let compostBins = 0;
  let beehives = 0;
  let hedgerows = 0;
  let sprinklers = 0;
  let waterTowers = 0;
  let windmills = 0;
  let warehouses = 0;
  let tractors = (state.inventory?.machinery?.tractor ?? 0) > 0 || state.player?.ridingTractor ? 1 : 0;
  let implementCount = Object.values(state.inventory?.implements ?? {}).filter(Boolean).length;
  let waterTiles = 0;
  let fishStocked = 0;
  let fishingBooths = 0;
  let smokehouses = 0;
  let fruitCrops = 0;
  let grainCrops = 0;
  let preservesKitchens = 0;
  let creameries = 0;
  let coops = 0;
  let farmStands = 0;
  let benches = 0;
  let lanterns = 0;
  let bloomCrops = 0;
  let wildflowers = 0;
  let wildTrees = 0;
  let ecoGuards = 0;

  for (const tile of state.tiles ?? []) {
    if (tile.ground === "soil") {
      soilCount++;
      soilFertilitySum += tile.fertility ?? 0.72;
    }
    if (tile.ground === "water") {
      waterTiles++;
      if (tile.fish) fishStocked++;
    }
    if (tile.ground === "meadow_flower" || tile.wildflower >= 0.55) {
      wildflowers++;
    }
    if (tile.crop) {
      if (FRUIT_CROPS.has(tile.crop.id)) fruitCrops++;
      if (GRAIN_CROPS.has(tile.crop.id)) grainCrops++;
      if (tile.crop.id === "sunflower" || tile.crop.id === "lavender") bloomCrops++;
    }
    const st = tile.structure;
    if (!st || st.isPart) continue;
    switch (st.type) {
      case "compost_bin":
        compostBins++;
        break;
      case "beehive":
        beehives++;
        break;
      case "hedgerow":
        hedgerows++;
        break;
      case "sprinkler":
      case "water_pump":
        sprinklers++;
        break;
      case "water_tower":
        waterTowers++;
        break;
      case "windmill":
        windmills++;
        break;
      case "warehouse":
        warehouses++;
        break;
      case "tractor":
        tractors++;
        break;
      case "fishing_booth":
        fishingBooths++;
        break;
      case "smokehouse":
        smokehouses++;
        break;
      case "preserves_kitchen":
        preservesKitchens++;
        break;
      case "creamery":
        creameries++;
        break;
      case "coop":
        coops++;
        break;
      case "farm_stand":
        farmStands++;
        break;
      case "bench":
        benches++;
        break;
      case "lantern":
        lanterns++;
        break;
      case "wild_tree":
        wildTrees++;
        break;
      case "ladybug_box":
      case "owl_perch":
        ecoGuards++;
        break;
    }
  }

  const avgFertility = soilCount > 0 ? soilFertilitySum / soilCount : 0.72;
  const animals = state.animals?.length ?? 0;
  const happyAnimals = (state.animals ?? []).filter((a) => a.happiness >= 75).length;
  const ducks = (state.animals ?? []).filter((a) => a.species === "duck" || a.species === "goose").length;
  const wildlife = state.wildlife?.length ?? 0;
  const parcels = new Set(state.unlockedParcels ?? []);

  const organic = clamp(
    Math.round(
      avgFertility * 24 +
        compostBins * 18 +
        beehives * 12 +
        Math.min(18, hedgerows * 2) +
        ecoGuards * 10 +
        (state.discoveredCultivars?.length ?? 0) * 10
    ),
    0,
    100
  );

  const industrial = clamp(
    Math.round(
      tractors * 22 +
        implementCount * 10 +
        sprinklers * 10 +
        waterTowers * 16 +
        windmills * 18 +
        Math.max(0, warehouses - 1) * 14 +
        Math.min(20, grainCrops * 2) +
        (state.transit?.railRestored ? 15 : 0)
    ),
    0,
    100
  );

  const livestock = clamp(
    Math.round(animals * 5 + happyAnimals * 2 + coops * 8 + creameries * 22),
    0,
    100
  );

  const aquaculture = clamp(
    Math.round(
      Math.min(24, waterTiles * 1.2) +
        fishStocked * 10 +
        fishingBooths * 20 +
        smokehouses * 22 +
        ducks * 6 +
        (parcels.has("duck_creek") ? 14 : 0) +
        (state.transit?.wharfRestored ? 12 : 0)
    ),
    0,
    100
  );

  const orchard = clamp(
    Math.round(
      fruitCrops * 8 +
        beehives * 10 +
        preservesKitchens * 22 +
        (parcels.has("sunny_orchard") ? 18 : 0)
    ),
    0,
    100
  );

  const agritourism = clamp(
    Math.round(
      farmStands * 24 +
        benches * 9 +
        lanterns * 5 +
        bloomCrops * 5 +
        happyAnimals * 3 +
        ((state.farmhouseTier ?? 1) - 1) * 14 +
        (state.guestbook?.length ?? 0) * 4 +
        (state.countyFair?.ribbons?.length ?? 0) * 6
    ),
    0,
    100
  );

  const wildlife_sanctuary = clamp(
    Math.round(
      Math.min(24, wildflowers * 0.45) +
        Math.min(20, wildTrees * 0.6) +
        ecoGuards * 16 +
        Math.min(18, hedgerows * 2) +
        wildlife * 12 +
        (parcels.has("whispering_pines") ? 18 : 0)
    ),
    0,
    100
  );

  return {
    organic,
    industrial,
    livestock,
    aquaculture,
    orchard,
    agritourism,
    wildlife_sanctuary,
  };
}

export function buildFarmIdentityTitle(
  primary: SpecializationId | null,
  secondary: SpecializationId | null,
  affinities: Record<SpecializationId, number>
): string {
  if (primary && secondary && primary !== secondary) {
    return `${SPECIALIZATION_CATALOG[primary].titlePrefix} ${SPECIALIZATION_CATALOG[secondary].titleSuffix}`;
  }
  if (primary) {
    return `${SPECIALIZATION_CATALOG[primary].titlePrefix} ${SPECIALIZATION_CATALOG[primary].titleSuffix}`;
  }
  // Auto-derive gentle identity from strongest natural affinity when no explicit mix is chosen yet.
  const ranked = [...SPECIALIZATION_ORDER].sort((a, b) => affinities[b] - affinities[a]);
  const top = ranked[0];
  if (top && affinities[top] >= 35) {
    return `Emerging ${SPECIALIZATION_CATALOG[top].name}`;
  }
  return "Hearthside Homestead";
}

const affinityCache = new WeakMap<
  FarmState,
  { simAt: number; affinities: Record<SpecializationId, number> }
>();

export function invalidateAffinityCache(state: FarmState): void {
  affinityCache.delete(state);
}

export function evaluateSpecializationProfile(
  state: FarmState,
  spec: SpecializationState,
  forceRefresh = false
): SpecializationProfile {
  const simAt = state.lastSimulatedAt ?? 0;
  const cached = affinityCache.get(state);
  let affinities: Record<SpecializationId, number>;
  if (!forceRefresh && cached && Math.abs(simAt - cached.simAt) < 15_000) {
    affinities = cached.affinities;
  } else {
    affinities = computeFarmAffinities(state);
    affinityCache.set(state, { simAt, affinities });
  }
  spec.affinities = affinities;
  spec.identityTitle = buildFarmIdentityTitle(spec.primary, spec.secondary, affinities);

  const effectiveWeights: Record<SpecializationId, number> = {
    organic: 0,
    industrial: 0,
    livestock: 0,
    aquaculture: 0,
    orchard: 0,
    agritourism: 0,
    wildlife_sanctuary: 0,
  };

  for (const id of SPECIALIZATION_ORDER) {
    const affinityBonus = (affinities[id] / 100) * 0.25;
    if (spec.primary === id) {
      effectiveWeights[id] = 1.0 + affinityBonus;
    } else if (spec.secondary === id) {
      effectiveWeights[id] = 0.65 + affinityBonus * 0.7;
    } else if (affinities[id] >= 65) {
      // Natural mastery gives a small organic edge even without slotting it.
      effectiveWeights[id] = ((affinities[id] - 55) / 100) * 0.35;
    }
  }

  const transportDiscount = clamp(
    effectiveWeights.industrial * 0.26 + effectiveWeights.aquaculture * 0.06,
    0,
    0.42
  );
  const contractBonus = clamp(
    effectiveWeights.industrial * 0.12 +
      effectiveWeights.organic * 0.08 +
      effectiveWeights.livestock * 0.06 +
      effectiveWeights.orchard * 0.06,
    0,
    0.28
  );
  const tourismBoost = clamp(
    1 + effectiveWeights.agritourism * 0.38 + effectiveWeights.wildlife_sanctuary * 0.18 + effectiveWeights.orchard * 0.08,
    1,
    1.65
  );
  const trustGainMultiplier = clamp(
    1 + effectiveWeights.agritourism * 0.2 + effectiveWeights.organic * 0.1,
    1,
    1.35
  );

  const activePerks: string[] = [];
  if (effectiveWeights.organic >= 0.5) activePerks.push(`Organic: +${Math.round(effectiveWeights.organic * 12)}% heirloom/craft value & living soil care`);
  if (effectiveWeights.industrial >= 0.5) activePerks.push(`Industrial: -${Math.round(transportDiscount * 100)}% transport & +${Math.round(effectiveWeights.industrial * 12)}% contracts`);
  if (effectiveWeights.livestock >= 0.5) activePerks.push(`Livestock: +${Math.round(effectiveWeights.livestock * 14)}% herd goods & calm pastures`);
  if (effectiveWeights.aquaculture >= 0.5) activePerks.push(`Aquaculture: +${Math.round(effectiveWeights.aquaculture * 16)}% fish value & pond growth boost`);
  if (effectiveWeights.orchard >= 0.5) activePerks.push(`Orchard: +${Math.round(effectiveWeights.orchard * 14)}% fruit/jam/honey & blossom pollination`);
  if (effectiveWeights.agritourism >= 0.5) activePerks.push(`Agritourism: +${Math.round((tourismBoost - 1) * 100)}% tourist visits & hospitality coins`);
  if (effectiveWeights.wildlife_sanctuary >= 0.5) activePerks.push(`Sanctuary: Daily conservation grants & natural pest deterrence`);

  return {
    primary: spec.primary,
    secondary: spec.secondary,
    effectiveWeights,
    affinities,
    identityTitle: spec.identityTitle,
    transportDiscount,
    contractBonus,
    tourismBoost,
    trustGainMultiplier,
    activePerks,
  };
}

/** Price multiplier contribution from the farm's mixable specializations (baseline 1.0). */
export function specializationPriceMultiplier(
  profile: SpecializationProfile,
  id: HarvestItemId
): number {
  const item = HARVEST_ITEMS[id];
  if (!item) return 1;
  let bonus = 0;

  // Organic lifts artisan, blooms, heirloom staples
  if (profile.effectiveWeights.organic > 0) {
    const isOrganicStar = SPECIALIZATION_CATALOG.organic.keyItems.includes(id);
    bonus += profile.effectiveWeights.organic * (isOrganicStar ? 0.12 : 0.04);
  }
  // Industrial lifts bulk grains & flour
  if (profile.effectiveWeights.industrial > 0 && SPECIALIZATION_CATALOG.industrial.keyItems.includes(id)) {
    bonus += profile.effectiveWeights.industrial * 0.09;
  }
  // Livestock lifts animal products & cheese
  if (profile.effectiveWeights.livestock > 0 && (item.kind === "animal" || id === "cheese")) {
    bonus += profile.effectiveWeights.livestock * 0.14;
  }
  // Aquaculture lifts fish & smoked fish
  if (profile.effectiveWeights.aquaculture > 0 && (item.kind === "fish" || id === "smoked_fish")) {
    bonus += profile.effectiveWeights.aquaculture * 0.16;
  }
  // Orchard lifts fruit, jam & honey
  if (profile.effectiveWeights.orchard > 0 && SPECIALIZATION_CATALOG.orchard.keyItems.includes(id)) {
    bonus += profile.effectiveWeights.orchard * 0.14;
  }
  // Agritourism lifts specialty visitor favorites
  if (profile.effectiveWeights.agritourism > 0 && SPECIALIZATION_CATALOG.agritourism.keyItems.includes(id)) {
    bonus += profile.effectiveWeights.agritourism * 0.08;
  }
  // Wildlife Sanctuary lifts wild honey, lavender, truffles, koi
  if (profile.effectiveWeights.wildlife_sanctuary > 0 && SPECIALIZATION_CATALOG.wildlife_sanctuary.keyItems.includes(id)) {
    bonus += profile.effectiveWeights.wildlife_sanctuary * 0.1;
  }

  return clamp(1 + bonus, 1, 1.32);
}

/** Gentle real-world gameplay perks applied during tickVillage. */
export function applySpecializationTickPerks(
  state: FarmState,
  profile: SpecializationProfile,
  dtSeconds: number
): void {
  const dt = clamp(dtSeconds, 0, 120);
  if (dt <= 0) return;

  // Organic: gently regenerates soil fertility on unlocked beds
  if (profile.effectiveWeights.organic >= 0.45) {
    const gain = 0.00045 * profile.effectiveWeights.organic * dt;
    for (const tile of state.tiles ?? []) {
      if (tile.ground === "soil" && typeof tile.fertility === "number" && tile.fertility < 0.96) {
        tile.fertility = clamp(tile.fertility + gain, 0, 0.96);
      }
    }
  }

  // Livestock: gentle herd happiness/calm maintenance
  if (profile.effectiveWeights.livestock >= 0.45) {
    const moodGain = 0.025 * profile.effectiveWeights.livestock * dt;
    for (const animal of state.animals ?? []) {
      if (animal.enclosed && animal.happiness < 96) {
        animal.happiness = clamp(animal.happiness + moodGain, 0, 100);
      }
    }
  }

  // Aquaculture: pond fish gain extra aeration/growth nudges
  if (profile.effectiveWeights.aquaculture >= 0.45) {
    const boost = 0.0005 * profile.effectiveWeights.aquaculture * dt;
    for (const tile of state.tiles ?? []) {
      if (tile.ground === "water" && tile.fish && tile.fish.growth < 1) {
        tile.fish.growth = clamp(tile.fish.growth + boost, 0, 1);
      }
    }
  }

  // Orchard: mature/growing fruit crops stay pollinated
  if (profile.effectiveWeights.orchard >= 0.45) {
    for (const tile of state.tiles ?? []) {
      if (tile.crop && FRUIT_CROPS.has(tile.crop.id) && !tile.crop.pollinated) {
        tile.crop.pollinated = true;
      }
    }
  }

  // Wildlife Sanctuary: natural predators weaken crop pests
  if (profile.effectiveWeights.wildlife_sanctuary >= 0.45) {
    const reduction = 0.009 * profile.effectiveWeights.wildlife_sanctuary * dt;
    for (const tile of state.tiles ?? []) {
      if (tile.pest) {
        tile.pest.severity = clamp(tile.pest.severity - reduction, 0, 1);
        if (tile.pest.severity <= 0.05) {
          tile.pest = null;
          state.stats.pestsCleared = (state.stats.pestsCleared ?? 0) + 1;
        }
      }
    }
  }
}
