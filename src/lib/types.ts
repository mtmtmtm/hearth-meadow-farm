import type { LivingAction, LivingState } from "../sim/living";
import type { VillageAction, VillageState } from "../sim/village";
import type { ChronicleAction, ChronicleState } from "../sim/chronicle";

export const WORLD_SIZE = 36;
export const HOMESTEAD_MIN = 9;
export const HOMESTEAD_MAX = 26;

export type ParcelId =
  | "homestead"
  | "sunny_orchard"
  | "duck_creek"
  | "golden_valley"
  | "whispering_pines";

export type GroundType = "grass" | "soil" | "path" | "water" | "meadow_flower";

export type Season = "spring" | "summer" | "autumn" | "winter";

export type QualityTier = "common" | "fine" | "heirloom";

export type CropId =
  | "turnip"
  | "carrot"
  | "wheat"
  | "cabbage"
  | "sunflower"
  | "tomato"
  | "strawberry"
  | "pumpkin"
  | "apple_tree"
  | "peach_tree"
  | "sweet_corn"
  | "lavender"
  | "blueberry"
  | "potato"
  | "honeydew"
  | "cherry_tree";

export type AnimalSpecies = "cow" | "sheep" | "chicken" | "duck" | "pig" | "goat" | "horse" | "goose";

export type CompanionSpecies = "dog" | "cat";

export type CompanionBehaviorState =
  | "roaming"
  | "napping"
  | "herding"
  | "chasing_pest"
  | "watching_pond"
  | "following_farmer"
  | "playing";

export interface CompanionInstance {
  id: string;
  species: CompanionSpecies;
  name: string;
  x: number;
  z: number;
  facing: -1 | 1;
  targetX: number;
  targetZ: number;
  state: CompanionBehaviorState;
  statusText: string;
  happiness: number; // 0..100
  lastPetAt: number;
  stateTimer: number;
  variantSeed: number;
  /** Epoch ms when a fence/gate/hedgerow hop ends; omit when grounded. */
  hopUntil?: number;
  /** Status text restored after the hop lands. */
  hopStatusBefore?: string;
}

export type FarmEventType =
  | "rainbow_bloom"
  | "butterfly_swarm"
  | "market_festival"
  | "firefly_night"
  | "morning_dew"
  | "meadow_visitor"
  | "blossom_picnic"
  | "firefly_concert"
  | "harvest_bonfire"
  | "solstice_lanterns"
  | "double_rainbow"
  /** Thrilling pest surge — many crop pests arrive at once */
  | "pest_raid"
  /** Night fox scare — herds get jumpy / escape risk rises */
  | "fox_scare"
  /** Crow flock — orchard & grain beds take a hit until shooed */
  | "crow_flock";

/** Biological sex for livestock (companions stay unsexed). */
export type AnimalSex = "male" | "female";

export interface FarmWorldEvent {
  type: FarmEventType;
  title: string;
  description: string;
  startedAt: number;
  endsAt: number;
}

export type AnimalProductId =
  | "milk"
  | "wool"
  | "egg"
  | "duck_egg"
  | "goat_milk"
  | "truffle"
  | "goose_egg";

export type FishSpecies = "carp" | "trout" | "koi";

export type ArtisanProductId = "flour" | "jam" | "cheese" | "smoked_fish" | "honey";

export type HarvestItemId = CropId | AnimalProductId | FishSpecies | ArtisanProductId;

export type BuildingId =
  | "warehouse"
  | "coop"
  | "fishing_booth"
  | "windmill"
  | "water_tower"
  | "greenhouse"
  | "preserves_kitchen"
  | "creamery"
  | "smokehouse"
  | "farm_stand";

export type MachineryId =
  | BuildingId
  | "sprinkler"
  | "water_pump"
  | "beehive"
  | "compost_bin"
  | "trough"
  | "scarecrow"
  | "tractor"
  | "ladybug_box"
  | "owl_perch"
  | "lantern"
  | "bench";

export type StructureType =
  | "fence"
  | "gate"
  | "hedgerow"
  | "barn"
  | "wild_tree"
  | "rock"
  | MachineryId;

export type PestType = "crow" | "aphids" | "slugs";

export type WeatherType =
  | "sunny"
  | "breezy"
  | "rain"
  | "storm"
  | "fog"
  | "blizzard"
  | "flood"
  | "brushfire"
  | "rainbow";

export type WindDirection = "N" | "E" | "S" | "W";

export type MapLensMode = "none" | "moisture" | "fertility" | "elevation" | "enclosure" | "logistics";

export type TractorImplementId = "plow" | "seed_drill" | "reaper" | "duster";

export type AnimalTraitId = "fluffy" | "rich_milk" | "hardy" | "calm" | "prolific" | "golden_egg";

export type HoneyVariety = "meadow" | "sunflower" | "blossom" | "lavender";

export type WildlifeSpecies = "frog" | "hedgehog" | "songbird" | "fox";

export type HearthMealId = "pancakes" | "autumn_pie" | "pond_stew" | "berry_tart";

export type CultivarId = "moonlit_pumpkin" | "ruby_carrot" | "golden_sunwheat" | "striped_tomato";

export type TransitKind = "barge" | "train";

export type ToolMode =
  | "none"
  | "till"
  | "plant"
  | "water"
  | "harvest"
  | "fish"
  | "fence"
  | "gate"
  | "ditch"
  | "dig_pond"
  | "fill_pond"
  | "hedgerow"
  | "building"
  | "herd"
  | "spray"
  | "machinery"
  | "demolish";

export type PlanKind =
  | "till"
  | "plant"
  | "water"
  | "harvest"
  | "stock_fish"
  | "fence"
  | "gate"
  | "ditch"
  | "dig_pond"
  | "fill_pond"
  | "hedgerow"
  | "herd"
  | "spray"
  | "place_machinery"
  | "operate_machine"
  | "demolish";

export interface FarmPlan {
  id: string;
  kind: PlanKind;
  x: number;
  z: number;
  cropId?: CropId;
  fishSpecies?: FishSpecies;
  machineryId?: MachineryId;
  createdAt: number;
  claimedByFarmerId?: string | null;
}

export interface CropInstance {
  id: CropId;
  plantedAt: number;
  /** 0..1 where 1 means ripe and ready to harvest */
  growth: number;
  regrowHarvests: number;
  variantSeed: number;
  nibbled: boolean;
  /** Quality earned from organic environment & tending */
  quality?: QualityTier;
  /** Oversized prize crop (pumpkin/cabbage) worth 3x Heirloom yield */
  isGiant?: boolean;
  /** True when boosted by nearby bees/pollinators */
  pollinated?: boolean;
  /** Rare cross-pollinated heirloom cultivar discovered in rich pollinated beds */
  cultivar?: CultivarId;
}

export interface PondFishInstance {
  species: FishSpecies;
  stockedAt: number;
  /** 0..1 where 1 means mature & ready to net/harvest */
  growth: number;
  /** 0..1 fed boost from warehouse fish feed */
  fedBoost: number;
  variantSeed: number;
}

export type WorkshopBatchState = "idle" | "inputs_waiting" | "processing" | "ready";

export interface BasketLine {
  enabled: boolean;
  ingredient: HarvestItemId | null;
  reserve: number;
  /** Stop dispatching at this warehouse stock. Zero means unlimited. */
  target: number;
  delivered: number;
  /** Outbound ingredients leave inventory immediately. Returning goods stay in the batch until arrival. */
  trip?: {
    direction: "supply" | "return";
    progress: number;
    item: HarvestItemId;
    quality: QualityTier;
    hubX: number;
    hubZ: number;
  };
}

export interface StructureInstance {
  /** Borrowed equipment keeps this marker when a tractor changes parking spot. */
  rentalId?: string;
  type: StructureType;
  placedAt: number;
  /** Gates can be opened/closed; open gate breaks pen enclosure */
  isOpen?: boolean;
  /** Transient pass-through window (ms timestamp) while a farmer swings a closed gate open without breaking enclosure */
  passingOpenUntil?: number;
  /** Swing direction (+1 or -1) when a farmer pushes through a closed gate */
  passingSwingDir?: 1 | -1;
  /** Fences can be loosened by severe storms, creating a gap */
  damaged?: boolean;
  variantSeed: number;
  /** Operational boost window (ms timestamp) for operated machines */
  activeUntil?: number;
  /** 0..1 feed level for Hay & Water Trough (filled by farmers from Warehouse) */
  feedLevel?: number;
  /** 0..1 operational charge/freshness (sprinkler pressure, eco-guardian charge, windmill) */
  charge?: number;
  /** Last timestamp (ms) a farmer operated or tended this machine */
  lastOperatedAt?: number;
  /** Assigned animal types for Animal House (coop) — supports multiple species */
  assignedSpecies?: AnimalSpecies[];
  /** Diegetic artisan workshop batch state (Preserves Kitchen / Creamery / Smokehouse) */
  batchState?: WorkshopBatchState;
  /** Wild tree maturity 0..1 (sapling → elder). Fruit trees use crop growth instead. */
  treeAge?: number;
  /** Wild tree died (winter kill / age) — renderer shows bare trunk / stump */
  treeDead?: boolean;
  /** 0..1 progress while workshop batch is cooking/aging/smoking */
  batchProgress?: number;
  /** Output item waiting on the workshop sill */
  batchOutput?: HarvestItemId;
  /** Output quantity ready for farmer pickup */
  batchQty?: number;
  /** Quality of the artisan batch */
  batchQuality?: QualityTier;
  batchInput?: { item: HarvestItemId; quality: QualityTier };
  line?: BasketLine;
  /** True on secondary tiles of a multi-tile building; the anchor tile holds primary state */
  isPart?: boolean;
  /** Anchor tile X coordinate for secondary tiles of a multi-tile building */
  anchorX?: number;
  /** Anchor tile Z coordinate for secondary tiles of a multi-tile building */
  anchorZ?: number;
  /** Building footprint width along X in tiles (defaults to 1 on legacy saves) */
  footprintW?: number;
  /** Building footprint depth along Z in tiles (defaults to 1 on legacy saves) */
  footprintH?: number;
  /** True when a hedgerow has grown wild and could use a light trim chore */
  overgrown?: boolean;
  /** 0..1 honey fill progress on a Cedar Apiary (`beehive`) */
  honeyProgress?: number;
  /** Floral variety of the honey currently brewing in a Cedar Apiary */
  honeyVariety?: HoneyVariety;
  /** 0..1 organic compost maturity inside a Compost Tumbler (`compost_bin`) */
  compostCharge?: number;
}

export interface PestInstance {
  type: PestType;
  spawnedAt: number;
  severity: number; // 0..1
}

export interface FarmTile {
  x: number;
  z: number;
  parcelId: ParcelId;
  ground: GroundType;
  elevation: number;
  moisture: number; // 0..1
  grazed: number; // 0..1
  wildflower: number; // 0..1
  /** Living soil fertility (0..1, default 0.72); hungry crops drain it, rotation/compost restores it */
  fertility?: number;
  /** Most recent crop harvested on this bed (for organic crop rotation bonus) */
  lastCropId?: CropId | null;
  crop: CropInstance | null;
  /** Persistent crop plan assigned to a field tile ("anything" = plant any owned seed) */
  plannedCrop?: CropId | "anything" | null;
  /** Persistent fry species for a pond tile (null/undefined = no standing restock plan) */
  plannedFish?: FishSpecies | null;
  /** Optional standing crop rotation sequence (SimFarm Bed Recipe) */
  rotationPlan?: CropId[] | null;
  /** Current step index within rotationPlan */
  rotationIndex?: number;
  /** Pond-fed gravity irrigation ditch carved across this tile */
  hasDitch?: boolean;
  /** True when connected downhill to a pond or boosted by a Shoreline Pump */
  ditchWet?: boolean;
  /** True when autumn leaves or storm silt partially clog the ditch until cleared */
  ditchClogged?: boolean;
  /** 0..1 organic lane wear from repeated farmer & tractor foot traffic */
  footTraffic?: number;
  /** Active meadow brushfire ember on dry grass (bucket-brigade / sprinkler extinguishes) */
  onFire?: boolean;
  /** Shallow storm flood puddle on low-elevation tiles (fertile silt when it recedes) */
  flooded?: boolean;
  /** Pond fish growing on water tiles */
  fish?: PondFishInstance | null;
  structure: StructureInstance | null;
  pest: PestInstance | null;
  /** null means open to farm border; >= 1 means enclosed pasture region id */
  enclosureId: number | null;
}

export type AnimalBehaviorState =
  | "grazing"
  | "wandering"
  | "napping"
  | "escaping"
  | "nibbling"
  | "huddling"
  | "splashing"
  | "following_farmer"
  | "rooting"
  | "honking"
  | "prancing";

export interface AnimalInstance {
  id: string;
  species: AnimalSpecies;
  name: string;
  /** Male / female — milk & births only from females where the species produces milk. Optional on old saves until upgraded. */
  sex?: AnimalSex;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: -1 | 1;
  targetX: number;
  targetZ: number;
  state: AnimalBehaviorState;
  happiness: number; // 0..100
  hunger: number; // 0..100 (100 = full)
  productProgress: number; // 0..1
  productReady: boolean;
  enclosed: boolean;
  enclosureId: number | null;
  escaped: boolean;
  lastPetAt: number;
  stateTimer: number;
  variantSeed: number;
  /** True while this animal is a baby growing up */
  isBaby?: boolean;
  /** 0..1 maturity progress; 1 = mature adult */
  maturity?: number;
  /** Timestamp (ms) after which this mature adult may give birth again */
  breedReadyAt?: number;
  /** Cozy inherited lineage traits (SimFarm gentle herd genetics) */
  traits?: AnimalTraitId[];
  /** Parent names for multi-generation family lineage display */
  parents?: [string, string];
  /** Lineage generation number (1 = starter/purchased, 2+ = born on farm) */
  generation?: number;
  /**
   * Oxygen Not Included–style overcrowding misery timer (seconds).
   * Accumulates while the pen is packed and the animal is miserable; relief decays it.
   */
  crowdMiserySec?: number;
}

export interface ForecastDay {
  dayOffset: number;
  season: Season;
  weather: WeatherType;
  drySpell?: boolean;
  gustyFrost?: boolean;
  /** Brushfire risk (hot summer dry spell ember chance) */
  brushfireRisk?: boolean;
  /** Lowland flooding risk after heavy storms */
  floodRisk?: boolean;
  note: string;
}

export interface WorldClock {
  dayCount: number;
  /** 0..1 where 0=midnight, 0.25=sunrise, 0.5=noon, 0.72=golden hour, 0.9=night */
  timeOfDay: number;
  /** Four living seasons (cycles every 4 days or via peek switcher) */
  season?: Season;
  /** 1..4 within the current season */
  dayInSeason?: number;
  weather: WeatherType;
  nextWeather: WeatherType;
  weatherChangedAt: number;
  weatherDurationMs: number;
  windStrength: number; // 0..1
  rainIntensity: number; // 0..1
  lightningFlash: number; // 0..1 transient flash
  /** Prevailing wind direction for hedgerow windbreak shelter */
  windDirection?: WindDirection;
  /** Gentle summer dry spell (extra moisture drain unless irrigated/sheltered) */
  drySpell?: boolean;
  /** Gentle autumn/winter gusty frost (slowdown unless sheltered/lantern-lit) */
  gustyFrost?: boolean;
  /** Active meadow brushfire hazard (embers on dry grass away from water) */
  brushfire?: boolean;
  /** Active lowland flooding from swollen storms / pond banks */
  flooding?: boolean;
  /** Deterministic 5-day SimFarm Almanac weather forecast */
  weatherForecast?: ForecastDay[];
}

export type FarmerCarry =
  | { kind: "harvest"; itemId: HarvestItemId; quantity: number; quality?: QualityTier; isGiant?: boolean }
  | { kind: "feed"; quantity: number }
  | { kind: "wheat_to_mill"; quantity: number; grain?: "sweet_corn"; quality?: QualityTier }
  | { kind: "workshop_input"; itemId: HarvestItemId; quantity: number; targetType: BuildingId; quality?: QualityTier }
  | { kind: "merchant_trade"; itemId: HarvestItemId; quantity: number };

export type FarmerLeaning = "balanced" | "crops" | "herd" | "pond" | "artisan";

export type FarmerSkillKey = "crops" | "herd" | "pond" | "artisan";

export interface QueuedTask {
  id: string;
  kind:
    | "interact"
    | "till"
    | "plant"
    | "water"
    | "harvest"
    | "stock_fish"
    | "harvest_fish"
    | "feed_fish"
    | "fence"
    | "gate"
    | "ditch"
    | "dig_pond"
    | "fill_pond"
    | "hedgerow"
    | "clear_ditch"
    | "trim_hedgerow"
    | "clear_weeds"
    | "douse_fire"
    | "herd"
    | "spray"
    | "place_machinery"
    | "operate_machine"
    | "fill_trough"
    | "deposit_warehouse"
    | "pickup_feed"
    | "pickup_wheat_for_mill"
    | "pickup_workshop_input"
    | "deliver_workshop_input"
    | "collect_workshop_output"
    | "collect_honey"
    | "apply_compost"
    | "pickup_merchant_trade"
    | "deliver_merchant_trade"
    | "rest_bench"
    | "feed_animal"
    | "demolish"
    | "pet_animal"
    | "move";
  tx: number;
  tz: number;
  sourceX?: number;
  sourceZ?: number;
  cropId?: CropId;
  fishSpecies?: FishSpecies;
  machineryId?: MachineryId;
  itemId?: HarvestItemId;
  animalId?: string;
  planId?: string;
}

export type FarmerWorkKind =
  | "till"
  | "water"
  | "plant"
  | "harvest"
  | "fish"
  | "build"
  | "spray"
  | "feed"
  | "bell"
  | "operate";

export interface FarmerAgent {
  id: string;
  name: string;
  accentColor: string;
  x: number;
  z: number;
  facing: -1 | 1;
  moving: boolean;
  working: boolean;
  workAnimTimer: number;
  workKind?: FarmerWorkKind;
  /** Seconds elapsed on the current chore while in reach of the target */
  workElapsed?: number;
  /** Total seconds required to finish the current chore (varies by task type, skill & tractor) */
  workDuration?: number;
  /** Normalized 0..1 progress on the current timed chore */
  workProgress?: number;
  ridingTractor: boolean;
  /** Currently hitched SimFarm Vintage Tractor implement (auto-hitched by crew) */
  hitchedImplement?: TractorImplementId | null;
  activeTask: QueuedTask | null;
  path: Array<{ x: number; z: number }>;
  status: string;
  restTimer: number;
  /** Physical cargo carried in the farmer's hands between fields/pens/ponds and Warehouse */
  carrying?: FarmerCarry | null;
  /** Soft chore preference set in the Farmer Inspector */
  leaning?: FarmerLeaning;
  /** Organic skill affinity earned by doing chores (0..100 each) */
  xp?: Record<FarmerSkillKey, number>;
  /** 0..100 crew mood; boosted by bench company, pets & rainbows */
  mood?: number;
  /** Cozy one-line bubble when chatting at a bench or carrying a giant crop */
  chatter?: string;
  chatterUntil?: number;
  /** Next payday timestamp (ms). Hired hands expect periodic wages. */
  nextPaydayAt?: number;
  /** Consecutive missed payday count; high values tank mood / cause a walkout */
  missedPaydays?: number;
}

export interface PlayerState {
  x: number;
  z: number;
  facing: -1 | 1;
  moving: boolean;
  working: boolean;
  workAnimTimer: number;
  ridingTractor: boolean;
  controlMode: "direct" | "mouse";
  autonomous?: boolean;
  autonomousStatus?: string;
  activeTask: QueuedTask | null;
  taskQueue: QueuedTask[];
  path: Array<{ x: number; z: number }>;
}

export interface QualityBreakdown {
  fine: number;
  heirloom: number;
}

export interface Inventory {
  seeds: Record<CropId, number>;
  fishFry: Record<FishSpecies, number>;
  harvest: Record<HarvestItemId, number>;
  /** Tracks how many units of each harvest item are Fine or Heirloom quality */
  quality?: Partial<Record<HarvestItemId, QualityBreakdown>>;
  machinery: Record<MachineryId, number>;
  /** Owned Vintage Tractor implements (SimFarm Hitch Rack) */
  implements?: Partial<Record<TractorImplementId, boolean>>;
  /** Animal & pond fish feed sacks stored in Warehouse */
  feed: number;
}

export interface MarketState {
  multipliers: Record<HarvestItemId, number>;
  featuredItem: HarvestItemId;
  refreshesAt: number;
  /** Recent sales volume per item (gently shifts local village demand) */
  recentSales?: Partial<Record<HarvestItemId, number>>;
}

export type MerchantPhase = "arriving" | "trading" | "leaving";

export interface MerchantCartState {
  id: string;
  traderName: string;
  x: number;
  z: number;
  /** Walk-in start at the map edge (renderer lerps from here) */
  enterX?: number;
  enterZ?: number;
  /** Walk-out target at the map edge */
  exitX?: number;
  exitZ?: number;
  phase?: MerchantPhase;
  arrivedAt: number;
  departsAt: number;
  requestItem: HarvestItemId;
  requestQty: number;
  rewardCoins: number;
  rewardSeed?: CropId;
  rewardSeedQty?: number;
  rewardFeed?: number;
  /** Player queued a farmer to deliver goods to the cart */
  tradeQueued?: boolean;
  fulfilled: boolean;
}

export interface VillageOrder {
  id: string;
  title: string;
  requester: string;
  items: Array<{ itemId: HarvestItemId; qty: number }>;
  rewardCoins: number;
  rewardReputation: number;
  expiresAt: number;
  completed: boolean;
}

export type WishKind =
  | "harvest_crops"
  | "earn_coins"
  | "craft_artisan"
  | "grow_fish"
  | "happy_herd"
  | "build_structure";

export interface FarmWish {
  id: string;
  kind: WishKind;
  title: string;
  description: string;
  target: number;
  progress: number;
  rewardCoins: number;
  pinned: boolean;
  completed: boolean;
  claimed: boolean;
  movedBy?: string;
}

export interface ScrapbookEntry {
  id: string;
  title: string;
  description: string;
  category: "harvest" | "herd" | "pond" | "artisan" | "world";
  unlockedAt?: number;
  passiveLabel: string;
}

export interface VillagerVisitor {
  id: string;
  name: string;
  accentColor: string;
  x: number;
  z: number;
  facing: -1 | 1;
  state: "arriving" | "browsing" | "leaving";
  standX: number;
  standZ: number;
  timer: number;
  boughtLabel?: string;
}

export interface EnclosureSummary {
  closedPenCount: number;
  totalPenTiles: number;
  openGaps: Array<{ x: number; z: number }>;
  escapedAnimalIds: string[];
  damagedFences: Array<{ x: number; z: number }>;
}

export interface GuestbookEntry {
  id: string;
  visitorName: string;
  message: string;
  helpedWaterCount: number;
  timestamp: number;
}

export interface ActivityToast {
  id: string;
  text: string;
  tone: "info" | "success" | "warn";
  createdAt: number;
}

export interface FarmStats {
  totalHarvested: number;
  totalCoinsEarned: number;
  animalsCollected: number;
  pestsCleared: number;
  visitorsHelped: number;
  artisanCrafted?: number;
  giantCropsHarvested?: number;
  ordersCompleted?: number;
}

export interface FairEntry {
  id: string;
  kind: "harvest" | "animal";
  itemId?: HarvestItemId;
  animalId?: string;
  label: string;
}

export interface FairRibbon {
  id: string;
  season: Season;
  dayCount: number;
  tier: "blue" | "red" | "white";
  category: string;
  entryLabel: string;
  /** Winning item earns a permanent +8% Blue-Ribbon market bonus */
  bonusItemId?: HarvestItemId;
  awardedAt: number;
}

export interface CountyFairState {
  entries: FairEntry[];
  ribbons: FairRibbon[];
  lastFairSeasonKey?: string;
  fairWeekActive?: boolean;
  /** Permanent Blue-Ribbon bonus multipliers per item (e.g. +0.08) */
  ribbonBonuses?: Partial<Record<HarvestItemId, number>>;
}

export interface SeasonLedgerState {
  /** Standing sell rule: minimum price multiplier before auto-shipping surplus (0.9..1.35) */
  sellPriceThreshold: number;
  /** Standing pantry cushion: units kept per item for Village Orders & Merchant trades */
  pantryCushion: number;
  /** When enabled, farmers/stand auto-ship surplus clearing both dials */
  autoSellEnabled: boolean;
  seasonIncome: {
    market: number;
    stand: number;
    orders: number;
    fair: number;
  };
  seasonExpenses: {
    seeds: number;
    animals: number;
    buildings: number;
    crew: number;
  };
}

export interface WildlifeInstance {
  id: string;
  species: WildlifeSpecies;
  x: number;
  z: number;
  facing: -1 | 1;
  state: "idle" | "hop" | "forage" | "flee";
  stateTimer: number;
  variantSeed: number;
}

export interface HearthKitchenState {
  standingMeal: HearthMealId | null;
  activeBuff?: {
    mealId: HearthMealId;
    expiresAt: number;
  } | null;
  lastCookedDay?: number;
  mealsCooked: number;
}

export interface TransitOrderState {
  kind: TransitKind;
  title: string;
  arrivedAt: number;
  departsAt: number;
  items: Array<{ itemId: HarvestItemId; qty: number }>;
  rewardCoins: number;
  rewardReputation: number;
  rewardSeed?: CropId;
  rewardSeedQty?: number;
  fulfilled: boolean;
  x: number;
  z: number;
}

export interface FarmTransitState {
  wharfRestored: boolean;
  railRestored: boolean;
  activeOrder: TransitOrderState | null;
  nextArrivalAt: number;
  completedCount: number;
}

export interface FarmState {
  /** Older saves acquire these sections during play, without resetting the farm. */
  living?: LivingState;
  village?: VillageState;
  chronicle?: ChronicleState;
  version: number;
  id: string;
  name: string;
  ownerName: string;
  seed: number;
  createdAt: number;
  lastSimulatedAt: number;
  coins: number;
  reputation?: number;
  unlockedParcels: ParcelId[];
  tiles: FarmTile[]; // row-major: index = z * WORLD_SIZE + x
  animals: AnimalInstance[];
  /** Free-roaming farm dogs & cats (never need fences!) */
  companions?: CompanionInstance[];
  /** Strolling village customers visiting your Roadside Farm Stand */
  visitors?: VillagerVisitor[];
  /** Traveling Merchant Cart parked outside the south gate */
  merchantCart?: MerchantCartState | null;
  /** Rotating Village Delivery Orders */
  villageOrders?: VillageOrder[];
  /** Farmhouse Slate soft wishes */
  wishes?: FarmWish[];
  /** Pocket Scrapbook collectible keepsakes */
  scrapbook?: ScrapbookEntry[];
  /** Seasonal County Fair showcase entries & won ribbons */
  countyFair?: CountyFairState;
  /** Season financial ledger & standing Warehouse sell/cushion rules */
  ledger?: SeasonLedgerState;
  /** Evolving Farmhouse landmark tier (1 = Cottage, 2 = Porch & Vane, 3 = Storybook Sunroom) */
  farmhouseTier?: 1 | 2 | 3;
  /** Growing neighboring Village horizon tier (0..3) */
  townTier?: 0 | 1 | 2 | 3;
  /** Organic meadow wildlife visitors (frogs, hedgehogs, songbirds, foxes) */
  wildlife?: WildlifeInstance[];
  /** Farmhouse Hearth Kitchen standing daily crew meals & active buff */
  hearthKitchen?: HearthKitchenState;
  /** Rare cross-pollinated heirloom cultivars discovered on this farm */
  discoveredCultivars?: CultivarId[];
  /** Duck Creek Canal Barge & Golden Valley Steam Train bulk transit */
  transit?: FarmTransitState;
  /** Active cozy dynamic farm world event */
  activeEvent?: FarmWorldEvent | null;
  /** Timestamp (ms) after which the next organic world event may roll */
  nextEventAt?: number;
  /** Timestamp (ms) when this player tipped — suppresses future tip prompts */
  supporterTippedAt?: number;
  /** Always-hands-off farmer crew (farmers[0] is synced to player) */
  farmers: FarmerAgent[];
  /** Blueprints placed by the user for farmers to walk over and finish */
  plans: FarmPlan[];
  player: PlayerState;
  clock: WorldClock;
  inventory: Inventory;
  market: MarketState;
  enclosure: EnclosureSummary;
  guestbook: GuestbookEntry[];
  stats: FarmStats;
  /** Transient floating alerts (capped to last 8) */
  recentEvents: ActivityToast[];
}

export interface WelcomeBackSummary {
  chronicleStory?: string;
  basketDeliveries?: number;
  elapsedMs: number;
  cropsRipened: number;
  productsReady: number;
  rainEvents: number;
  pestsArrived: number;
  animalsEscaped: number;
  wildflowersGrown: number;
  coinsFromWindmill: number;
  babiesBorn: number;
  fishGrown: number;
  /** Signed postcard details for Away Letters */
  letterAuthor?: string;
  letterNote?: string;
  letterSuggestion?: { label: string; cropId?: CropId; fishSpecies?: FishSpecies };
  scrapbookUnlocked?: string[];
  standCoinsEarned?: number;
}

export interface NeighborFarmSummary {
  id: string;
  name: string;
  ownerName: string;
  tagline: string;
  isCurated: boolean;
  cropCount: number;
  animalCount: number;
  unlockedParcelCount: number;
  weather: WeatherType;
  updatedAt: number;
}

export type PlayerAction =
  | { type: "living"; command: LivingAction }
  | { type: "village"; command: VillageAction }
  | { type: "chronicle"; command: ChronicleAction }
  | { type: "set_basket_line"; x: number; z: number; enabled?: boolean; ingredient?: HarvestItemId | null; reserve?: number; target?: number }
  | { type: "till"; x: number; z: number; farmerId?: string }
  | { type: "plant"; x: number; z: number; cropId: CropId; farmerId?: string }
  | { type: "water"; x: number; z: number; farmerId?: string }
  | { type: "harvest"; x: number; z: number; farmerId?: string }
  | { type: "stock_fish"; x: number; z: number; species: FishSpecies }
  | { type: "harvest_fish"; x: number; z: number; farmerId?: string }
  | { type: "feed_fish"; x: number; z: number; farmerId?: string }
  | { type: "place_fence"; x: number; z: number }
  | { type: "place_gate"; x: number; z: number }
  | { type: "dig_ditch"; x: number; z: number }
  | { type: "clear_ditch"; x: number; z: number }
  | { type: "dig_pond"; x: number; z: number }
  | { type: "fill_pond"; x: number; z: number }
  | { type: "place_hedgerow"; x: number; z: number }
  | { type: "trim_hedgerow"; x: number; z: number }
  | { type: "clear_weeds"; x: number; z: number }
  | { type: "douse_fire"; x: number; z: number }
  | { type: "buy_implement"; implementId: TractorImplementId }
  | { type: "set_ledger_rules"; sellPriceThreshold?: number; pantryCushion?: number; autoSellEnabled?: boolean }
  | { type: "set_rotation_recipe"; tiles: Array<{ x: number; z: number }>; recipe: CropId[] | null }
  | { type: "pin_fair_entry"; kind: "harvest" | "animal"; itemId?: HarvestItemId; animalId?: string }
  | { type: "unpin_fair_entry"; entryId: string }
  | { type: "hold_fair_now" }
  | { type: "toggle_gate"; x: number; z: number }
  | { type: "repair_fence"; x: number; z: number }
  | { type: "remove_structure"; x: number; z: number }
  | { type: "demolish"; x: number; z: number }
  | { type: "place_machinery"; x: number; z: number; machineryId: MachineryId }
  | { type: "operate_machine"; x: number; z: number; farmerId?: string }
  | { type: "fill_trough"; x: number; z: number; farmerId?: string }
  | { type: "deposit_warehouse"; farmerId: string }
  | { type: "pickup_feed"; farmerId: string }
  | { type: "pickup_wheat_for_mill"; farmerId: string }
  | { type: "pickup_workshop_input"; farmerId: string; targetType: BuildingId; itemId: HarvestItemId }
  | { type: "deliver_workshop_input"; x: number; z: number; farmerId: string }
  | { type: "collect_workshop_output"; x: number; z: number; farmerId: string }
  | { type: "collect_honey"; x: number; z: number; farmerId?: string }
  | { type: "apply_compost"; binX: number; binZ: number; targetX: number; targetZ: number; farmerId?: string }
  | { type: "set_standing_meal"; mealId: HearthMealId | null }
  | { type: "cook_hearth_meal"; mealId: HearthMealId }
  | { type: "restore_transit"; kind: TransitKind }
  | { type: "fulfill_transit_order" }
  | { type: "spawn_transit_debug"; kind: TransitKind }
  | { type: "queue_merchant_trade" }
  | { type: "pickup_merchant_trade"; farmerId: string }
  | { type: "deliver_merchant_trade"; farmerId: string }
  | { type: "complete_village_order"; orderId: string }
  | { type: "pin_wish"; wishId: string }
  | { type: "claim_wish"; wishId: string }
  | { type: "set_farmer_leaning"; farmerId: string; leaning: FarmerLeaning }
  | { type: "rest_at_bench"; farmerId: string; x: number; z: number }
  | { type: "feed_animal"; animalId: string; farmerId?: string }
  | { type: "move_animal"; animalId: string; x: number; z: number }
  | { type: "move_warehouse"; toX: number; toZ: number }
  | { type: "sell_pond_fish"; x: number; z: number }
  | { type: "set_coop_species"; x: number; z: number; species: AnimalSpecies[] }
  | { type: "set_field_crop"; tiles: Array<{ x: number; z: number }>; crop: CropId | "anything" }
  | { type: "set_pond_fish"; tiles: Array<{ x: number; z: number }>; species: FishSpecies | null }
  | { type: "spray_pest"; x: number; z: number }
  | { type: "interact_animal"; animalId: string; farmerId?: string }
  | { type: "herd_bell"; x: number; z: number }
  | { type: "auto_interact"; x: number; z: number; preferredCropId?: CropId }
  | { type: "add_plans"; plans: Array<Omit<FarmPlan, "id" | "createdAt" | "claimedByFarmerId">> }
  | { type: "cancel_plan"; x: number; z: number }
  | { type: "clear_all_plans" }
  | { type: "hire_farmer" }
  | { type: "buy_seed"; cropId: CropId; quantity: number }
  | { type: "buy_fish_fry"; species: FishSpecies; quantity: number }
  | { type: "buy_feed"; quantity: number }
  | { type: "craft_feed"; cropId: CropId }
  | { type: "buy_animal"; species: AnimalSpecies; x?: number; z?: number }
  | { type: "adopt_companion"; species: CompanionSpecies }
  | { type: "pet_companion"; companionId: string }
  | { type: "trigger_event_debug"; eventType: FarmEventType }
  | { type: "set_season_debug"; season: Season }
  | { type: "spawn_merchant_debug" }
  | { type: "sell_animal"; animalId: string }
  | { type: "buy_machinery"; machineryId: MachineryId }
  | { type: "buy_parcel"; parcelId: ParcelId }
  | { type: "sell_harvest"; itemId: HarvestItemId; quantity: number }
  | { type: "sell_all_harvest" }
  | { type: "toggle_tractor" }
  | { type: "set_farm_name"; name: string; ownerName?: string }
  | { type: "set_weather_debug"; weather: WeatherType }
  | { type: "set_time_debug"; timeOfDay: number }
  | { type: "visitor_water"; x: number; z: number; visitorName: string }
  | { type: "visitor_pet"; animalId: string; visitorName: string }
  | { type: "visitor_guestbook"; visitorName: string; message: string };

export interface ActionResult {
  ok: boolean;
  message?: string;
  sound?:
    | "till"
    | "plant"
    | "water"
    | "harvest"
    | "coin"
    | "fence"
    | "gate"
    | "spray"
    | "bell"
    | "cow"
    | "sheep"
    | "chicken"
    | "duck"
    | "pig"
    | "goat"
    | "horse"
    | "goose"
    | "dog"
    | "cat"
    | "event"
    | "expand"
    | "error";
  coinsDelta?: number;
}

export type SelectedTarget =
  | { kind: "animal"; id: string }
  | { kind: "companion"; id: string }
  | { kind: "farmer"; id: string }
  | { kind: "building"; x: number; z: number }
  | { kind: "field"; x: number; z: number }
  | { kind: "merchant" };

export function tileIndex(x: number, z: number): number {
  return z * WORLD_SIZE + x;
}

export function inBounds(x: number, z: number): boolean {
  return x >= 0 && z >= 0 && x < WORLD_SIZE && z < WORLD_SIZE;
}

export function getTile(state: FarmState, x: number, z: number): FarmTile | null {
  if (!inBounds(x, z)) return null;
  return state.tiles[tileIndex(x, z)] ?? null;
}

/** Resolves any tile belonging to a multi-tile building back to its primary anchor tile. */
export function resolveStructureAnchor(state: FarmState, x: number, z: number): FarmTile | null {
  const tile = getTile(state, x, z);
  if (!tile?.structure) return tile;
  if (tile.structure.isPart && typeof tile.structure.anchorX === "number" && typeof tile.structure.anchorZ === "number") {
    return getTile(state, tile.structure.anchorX, tile.structure.anchorZ) ?? tile;
  }
  return tile;
}

export function getParcelForCoord(x: number, z: number): ParcelId {
  if (x >= HOMESTEAD_MIN && x <= HOMESTEAD_MAX && z >= HOMESTEAD_MIN && z <= HOMESTEAD_MAX) {
    return "homestead";
  }
  if (z < HOMESTEAD_MIN && x <= HOMESTEAD_MAX) return "sunny_orchard";
  if (x > HOMESTEAD_MAX && z <= HOMESTEAD_MAX) return "duck_creek";
  if (z > HOMESTEAD_MAX && x >= HOMESTEAD_MIN) return "golden_valley";
  return "whispering_pines";
}
