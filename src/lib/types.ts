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
  | "peach_tree";

export type AnimalSpecies = "cow" | "sheep" | "chicken" | "duck";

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
}

export type FarmEventType =
  | "rainbow_bloom"
  | "butterfly_swarm"
  | "market_festival"
  | "firefly_night"
  | "morning_dew"
  | "meadow_visitor";

export interface FarmWorldEvent {
  type: FarmEventType;
  title: string;
  description: string;
  startedAt: number;
  endsAt: number;
}

export type AnimalProductId = "milk" | "wool" | "egg" | "duck_egg";

export type FishSpecies = "carp" | "trout" | "koi";

export type ArtisanProductId = "flour";

export type HarvestItemId = CropId | AnimalProductId | FishSpecies | ArtisanProductId;

export type BuildingId = "warehouse" | "coop" | "fishing_booth" | "windmill";

export type MachineryId =
  | BuildingId
  | "sprinkler"
  | "trough"
  | "scarecrow"
  | "tractor"
  | "ladybug_box"
  | "owl_perch"
  | "lantern";

export type StructureType =
  | "fence"
  | "gate"
  | "barn"
  | "wild_tree"
  | "rock"
  | MachineryId;

export type PestType = "crow" | "aphids" | "slugs";

export type WeatherType = "sunny" | "breezy" | "rain" | "storm";

export type ToolMode =
  | "none"
  | "till"
  | "plant"
  | "water"
  | "harvest"
  | "fish"
  | "fence"
  | "gate"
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

export interface StructureInstance {
  type: StructureType;
  placedAt: number;
  /** Gates can be opened/closed; open gate breaks pen enclosure */
  isOpen?: boolean;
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
  crop: CropInstance | null;
  /** Persistent crop plan assigned to a field tile ("anything" = plant any owned seed) */
  plannedCrop?: CropId | "anything" | null;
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
  | "following_farmer";

export interface AnimalInstance {
  id: string;
  species: AnimalSpecies;
  name: string;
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
}

export interface WorldClock {
  dayCount: number;
  /** 0..1 where 0=midnight, 0.25=sunrise, 0.5=noon, 0.72=golden hour, 0.9=night */
  timeOfDay: number;
  weather: WeatherType;
  nextWeather: WeatherType;
  weatherChangedAt: number;
  weatherDurationMs: number;
  windStrength: number; // 0..1
  rainIntensity: number; // 0..1
  lightningFlash: number; // 0..1 transient flash
}

export type FarmerCarry =
  | { kind: "harvest"; itemId: HarvestItemId; quantity: number }
  | { kind: "feed"; quantity: number }
  | { kind: "wheat_to_mill"; quantity: number };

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
    | "herd"
    | "spray"
    | "place_machinery"
    | "operate_machine"
    | "fill_trough"
    | "deposit_warehouse"
    | "pickup_feed"
    | "pickup_wheat_for_mill"
    | "feed_animal"
    | "demolish"
    | "pet_animal"
    | "move";
  tx: number;
  tz: number;
  cropId?: CropId;
  fishSpecies?: FishSpecies;
  machineryId?: MachineryId;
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
  ridingTractor: boolean;
  activeTask: QueuedTask | null;
  path: Array<{ x: number; z: number }>;
  status: string;
  restTimer: number;
  /** Physical cargo carried in the farmer's hands between fields/pens/ponds and Warehouse */
  carrying?: FarmerCarry | null;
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

export interface Inventory {
  seeds: Record<CropId, number>;
  fishFry: Record<FishSpecies, number>;
  harvest: Record<HarvestItemId, number>;
  machinery: Record<MachineryId, number>;
  /** Animal & pond fish feed sacks stored in Warehouse */
  feed: number;
}

export interface MarketState {
  multipliers: Record<HarvestItemId, number>;
  featuredItem: HarvestItemId;
  refreshesAt: number;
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
}

export interface FarmState {
  version: number;
  id: string;
  name: string;
  ownerName: string;
  seed: number;
  createdAt: number;
  lastSimulatedAt: number;
  coins: number;
  unlockedParcels: ParcelId[];
  tiles: FarmTile[]; // row-major: index = z * WORLD_SIZE + x
  animals: AnimalInstance[];
  /** Free-roaming farm dogs & cats (never need fences!) */
  companions?: CompanionInstance[];
  /** Active cozy dynamic farm world event */
  activeEvent?: FarmWorldEvent | null;
  /** Timestamp (ms) after which the next organic world event may roll */
  nextEventAt?: number;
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
  | { type: "till"; x: number; z: number }
  | { type: "plant"; x: number; z: number; cropId: CropId }
  | { type: "water"; x: number; z: number }
  | { type: "harvest"; x: number; z: number; farmerId?: string }
  | { type: "stock_fish"; x: number; z: number; species: FishSpecies }
  | { type: "harvest_fish"; x: number; z: number; farmerId?: string }
  | { type: "feed_fish"; x: number; z: number; farmerId?: string }
  | { type: "place_fence"; x: number; z: number }
  | { type: "place_gate"; x: number; z: number }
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
  | { type: "feed_animal"; animalId: string; farmerId?: string }
  | { type: "move_animal"; animalId: string; x: number; z: number }
  | { type: "set_coop_species"; x: number; z: number; species: AnimalSpecies[] }
  | { type: "set_field_crop"; tiles: Array<{ x: number; z: number }>; crop: CropId | "anything" }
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
  | { kind: "field"; x: number; z: number };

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

export function getParcelForCoord(x: number, z: number): ParcelId {
  if (x >= HOMESTEAD_MIN && x <= HOMESTEAD_MAX && z >= HOMESTEAD_MIN && z <= HOMESTEAD_MAX) {
    return "homestead";
  }
  if (z < HOMESTEAD_MIN && x <= HOMESTEAD_MAX) return "sunny_orchard";
  if (x > HOMESTEAD_MAX && z <= HOMESTEAD_MAX) return "duck_creek";
  if (z > HOMESTEAD_MAX && x >= HOMESTEAD_MIN) return "golden_valley";
  return "whispering_pines";
}
