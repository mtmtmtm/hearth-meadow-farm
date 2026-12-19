/**
 * Discoveries, branching meadow stories, and farm history.
 *
 * Lazy-inits `FarmState.chronicle`. The integrator ticks and routes actions;
 * this module mutates farm coins, inventory, animals, and tiles only through
 * its own helpers so old saves stay compatible.
 */
import type {
  ActionResult,
  AnimalInstance,
  FarmState,
  FarmTile,
  ParcelId,
  PlayerAction,
  Season,
} from "../lib/types";
import { getTile, WORLD_SIZE } from "../lib/types";
import { clamp, currentSeason, hash01, isNightTime, pushFarmEvent } from "./weather";
import { DAY_LENGTH_SECONDS } from "./weather";
import { earnCoins, recordIncome, takeFromWarehouse } from "./progression";
import {
  CIRCUS_PUMPKIN_QTY,
  CIRCUS_REWARD_COINS,
  ELDER_AGE_DAYS,
  ENCYCLOPEDIA,
  ENCYCLOPEDIA_BY_ID,
  FOOTPRINT_LIFE_MS,
  MAX_ACTIVE_DISCOVERIES,
  MAX_ALBUM,
  MAX_FOOTPRINTS,
  MAX_MEMORIES,
  MAX_SNAPSHOTS,
  MOSS_FULL_DAYS,
  PARCEL_RUIN_SITES,
  SNAPSHOT_MIN_GAP_MS,
  STORIES,
  STORY_KINDS,
  STORY_LIVE_DT,
  UNIQUE_PLANTS,
  fogMerchantReady,
  meteorSeasonOk,
  type DiscoveryKind,
  type StoryKind,
  type UniquePlantId,
} from "./chronicleCatalog";

export type { DiscoveryKind, StoryKind, UniquePlantId };

const CHRONICLE_VERSION = 1;
const fail = (message: string): ActionResult => ({ ok: false, message, sound: "error" });
const ok = (message: string, sound: ActionResult["sound"] = "event", coinsDelta?: number): ActionResult => ({
  ok: true,
  message,
  sound,
  coinsDelta,
});

export interface ChronicleDiscovery {
  id: string;
  entryId: string;
  x: number;
  z: number;
  spawnedAt: number;
  collected: boolean;
}

export interface MysteryPlot {
  x: number;
  z: number;
  plantId: UniquePlantId;
  plantedAt: number;
  growth: number;
}

export interface FogMerchantOffer {
  id: string;
  label: string;
  costCoins: number;
  giveSeed?: boolean;
  giveCoins?: number;
}

export interface FogMerchantState {
  x: number;
  z: number;
  arrivesAt: number;
  departsAt: number;
  offers: FogMerchantOffer[];
}

export interface MeteorShowerState {
  startedAt: number;
  endsAt: number;
}

export interface WhiteDeerState {
  x: number;
  z: number;
  seenAt: number;
}

export interface GoldenFishState {
  x: number;
  z: number;
  seenAt: number;
}

export interface RuinSite {
  parcelId: ParcelId;
  x: number;
  z: number;
  explored: boolean;
}

export interface StoryChoiceRecord {
  storyId: string;
  kind: StoryKind;
  choiceId: string;
  at: number;
  note: string;
}

export interface ActiveStory {
  id: string;
  kind: StoryKind;
  title: string;
  body: string;
  startedAt: number;
  /** Soft deadline; paused/extended while the player is away. */
  expiresAt: number;
  contractPumpkins?: number;
  contractAccepted?: boolean;
}

export interface ChronicleSnapshot {
  /** Row-major terrain at capture time, independent of subsequent farm edits. */
  map?: string;
  herd?: number[];
  dayCount: number;
  season: Season;
  coins: number;
  crops: number;
  animals: number;
  trees: number;
  buildings: number;
  parcels: number;
  discoveries: number;
  at: number;
}

export interface FootprintMark {
  x: number;
  z: number;
  kind: "mud" | "snow";
  bornAt: number;
}

export interface FarmerMemory {
  id: string;
  farmerName: string;
  text: string;
  at: number;
}

export interface AlbumPage {
  id: string;
  title: string;
  caption: string;
  dayCount: number;
  at: number;
  illustration: "first_day" | "discovery" | "parcel" | "elder" | "story" | "season" | "bloom";
}

export interface ResidentRecord {
  animalId: string;
  name: string;
  firstSeenAt: number;
}

export interface ChronicleClueState {
  entryId: string;
  stage: 0 | 1 | 2 | 3;
}

export interface ChronicleState {
  version: number;
  discovered: string[];
  clues: ChronicleClueState[];
  activeDiscoveries: ChronicleDiscovery[];
  mysterySeeds: number;
  mysteryPlots: MysteryPlot[];
  fogMerchant: FogMerchantState | null;
  meteorShower: MeteorShowerState | null;
  whiteDeer: WhiteDeerState | null;
  goldenFish: GoldenFishState | null;
  ruins: RuinSite[];
  nextDiscoveryAt: number;
  nextStoryAt: number;
  nextMeteorAt: number;
  activeStory: ActiveStory | null;
  storyLog: StoryChoiceRecord[];
  snapshots: ChronicleSnapshot[];
  lastSnapshotAt: number;
  lastSnapshotDay: number;
  footprints: FootprintMark[];
  memories: FarmerMemory[];
  album: AlbumPage[];
  residents: ResidentRecord[];
  lastWelcomeStory: string;
  wetlandKept: boolean;
  irrigationCleared: boolean;
  pendingSheepGiftAt: number;
  circusDueAt: number;
  farmAgeDays: number;
}

export type ChronicleAction =
  | { kind: "collect_discovery"; discoveryId: string }
  | { kind: "inspect_clue"; entryId: string }
  | { kind: "plant_mystery_seed"; x: number; z: number }
  | { kind: "harvest_unique_plant"; x: number; z: number }
  | { kind: "trade_fog_merchant"; offerId: string }
  | { kind: "dismiss_fog_merchant" }
  | { kind: "choose_story"; storyId: string; choiceId: string }
  | { kind: "fulfill_circus_contract" }
  | { kind: "observe_white_deer" }
  | { kind: "net_golden_fish" }
  | { kind: "explore_ruin"; parcelId: ParcelId }
  | { kind: "meet_fog_merchant" };

type FarmHost = FarmState & { chronicle?: ChronicleState };

export function farmChronicle(state: FarmState): ChronicleState | undefined {
  return state.chronicle;
}

function host(state: FarmState): FarmHost {
  return state;
}

function dayMs(): number {
  return DAY_LENGTH_SECONDS * 1000;
}

function inGameDays(fromMs: number, nowMs: number): number {
  return Math.max(0, (nowMs - fromMs) / dayMs());
}

function unlocked(state: FarmState, tile: FarmTile): boolean {
  return state.unlockedParcels.includes(tile.parcelId);
}

function countCrops(state: FarmState): number {
  let n = 0;
  for (const tile of state.tiles) if (tile.crop) n++;
  return n;
}

function countTrees(state: FarmState, matureOnly = false): number {
  let n = 0;
  for (const tile of state.tiles) {
    const s = tile.structure;
    if (s?.type === "wild_tree" && !s.isPart && !s.treeDead) {
      if (!matureOnly || (s.treeAge ?? 0.5) >= 0.7) n++;
    }
  }
  return n;
}

function countBuildings(state: FarmState): number {
  let n = 0;
  for (const tile of state.tiles) {
    const t = tile.structure?.type;
    if (t && t !== "wild_tree" && t !== "rock" && t !== "fence" && t !== "gate" && t !== "hedgerow" && !tile.structure?.isPart) n++;
  }
  return n;
}

function matureForestTiles(state: FarmState): FarmTile[] {
  return state.tiles.filter((tile) => {
    if (!unlocked(state, tile)) return false;
    const s = tile.structure;
    return s?.type === "wild_tree" && !s.treeDead && (s.treeAge ?? 0.5) >= 0.7;
  });
}

function pondHealth(state: FarmState): { healthy: boolean; tiles: FarmTile[] } {
  const water = state.tiles.filter((t) => t.ground === "water" && unlocked(state, t));
  const fish = water.filter((t) => t.fish);
  const pond = state.living?.eco?.pond;
  const clear = !pond || (!pond.bloom && pond.quality >= 0.55);
  const healthy = clear && water.length >= 4 && fish.some((t) => (t.fish?.growth ?? 0) >= 0.35);
  return { healthy, tiles: water };
}

function emptySoil(state: FarmState): FarmTile[] {
  return state.tiles.filter(
    (t) => unlocked(state, t) && t.ground === "soil" && !t.crop && !t.structure && !t.fish
  );
}

function pickTile(state: FarmState, tiles: FarmTile[], salt: number, nowMs: number): FarmTile | null {
  if (tiles.length === 0) return null;
  const i = Math.floor(hash01(state.seed, salt, Math.floor(nowMs / 1000), tiles.length) * tiles.length);
  return tiles[Math.min(tiles.length - 1, i)] ?? null;
}

function remember(c: ChronicleState, farmerName: string, text: string, nowMs: number): void {
  c.memories.push({
    id: `mem-${Math.floor(nowMs)}-${c.memories.length}`,
    farmerName,
    text,
    at: nowMs,
  });
  if (c.memories.length > MAX_MEMORIES) c.memories.splice(0, c.memories.length - MAX_MEMORIES);
}

function albumAdd(c: ChronicleState, page: AlbumPage): void {
  if (c.album.some((p) => p.id === page.id)) return;
  c.album.push(page);
  if (c.album.length > MAX_ALBUM) c.album.splice(0, c.album.length - MAX_ALBUM);
}

function unlockEntry(state: FarmState, c: ChronicleState, entryId: string, nowMs: number, note: string): void {
  if (!c.discovered.includes(entryId)) c.discovered.push(entryId);
  const clue = c.clues.find((x) => x.entryId === entryId);
  if (clue) clue.stage = 3;
  const entry = ENCYCLOPEDIA_BY_ID[entryId];
  if (entry) {
    state.coins += entry.rewardCoins;
    pushFarmEvent(state, `${entry.title} noted in the Meadow Encyclopedia. ${note}`, "success", nowMs, `ency-${entryId}`);
    albumAdd(c, {
      id: `album-${entryId}`,
      title: entry.title,
      caption: entry.summary,
      dayCount: state.clock.dayCount,
      at: nowMs,
      illustration: entry.kind === "plant" ? "bloom" : "discovery",
    });
  }
  remember(c, state.farmers[0]?.name ?? "Rowan", note, nowMs);
}

function bumpClue(c: ChronicleState, entryId: string, stage: 0 | 1 | 2 | 3): void {
  const clue = c.clues.find((x) => x.entryId === entryId);
  if (!clue) c.clues.push({ entryId, stage });
  else if (stage > clue.stage) clue.stage = stage;
}

function spawnDiscovery(
  c: ChronicleState,
  entryId: string,
  x: number,
  z: number,
  nowMs: number
): ChronicleDiscovery | null {
  if (c.discovered.includes(entryId) && entryId !== "meteor_shard" && entryId !== "mystery_seed") return null;
  if (c.activeDiscoveries.some((d) => !d.collected && d.entryId === entryId && d.x === x && d.z === z)) return null;
  if (c.activeDiscoveries.filter((d) => !d.collected).length >= MAX_ACTIVE_DISCOVERIES) return null;
  const d: ChronicleDiscovery = {
    id: `disc-${entryId}-${x}-${z}-${Math.floor(nowMs)}`,
    entryId,
    x,
    z,
    spawnedAt: nowMs,
    collected: false,
  };
  c.activeDiscoveries.push(d);
  return d;
}

function createChronicleState(state: FarmState, nowMs: number): ChronicleState {
  const clues: ChronicleClueState[] = ENCYCLOPEDIA.map((e) => ({ entryId: e.id, stage: 0 as const }));
  const c: ChronicleState = {
    version: CHRONICLE_VERSION,
    discovered: [],
    clues,
    activeDiscoveries: [],
    mysterySeeds: 0,
    mysteryPlots: [],
    fogMerchant: null,
    meteorShower: null,
    whiteDeer: null,
    goldenFish: null,
    ruins: [],
    nextDiscoveryAt: nowMs + 20_000,
    nextStoryAt: nowMs + 50_000,
    nextMeteorAt: nowMs + 80_000,
    activeStory: null,
    storyLog: [],
    snapshots: [],
    lastSnapshotAt: 0,
    lastSnapshotDay: -1,
    footprints: [],
    memories: [],
    album: [],
    residents: [],
    lastWelcomeStory: "",
    wetlandKept: false,
    irrigationCleared: false,
    pendingSheepGiftAt: 0,
    circusDueAt: 0,
    farmAgeDays: state.clock?.dayCount ?? 0,
  };
  albumAdd(c, {
    id: "album-first-day",
    title: "The first page",
    caption: `${state.name} begins under ${currentSeason(state)} light.`,
    dayCount: state.clock?.dayCount ?? 0,
    at: nowMs,
    illustration: "first_day",
  });
  remember(c, state.farmers?.[0]?.name ?? "Rowan", "We opened the gate on a quiet meadow.", nowMs);
  return c;
}

export function ensureChronicle(state: FarmState, nowMs: number): ChronicleState {
  const farm = host(state);
  if (!farm.chronicle || farm.chronicle.version !== CHRONICLE_VERSION) {
    farm.chronicle = createChronicleState(state, nowMs);
  }
  const c = farm.chronicle;
  if (!Array.isArray(c.discovered)) c.discovered = [];
  if (!Array.isArray(c.clues) || c.clues.length === 0) {
    c.clues = ENCYCLOPEDIA.map((e) => ({ entryId: e.id, stage: 0 as const }));
  }
  for (const entry of ENCYCLOPEDIA) {
    if (!c.clues.some((x) => x.entryId === entry.id)) c.clues.push({ entryId: entry.id, stage: 0 });
  }
  c.activeDiscoveries ??= [];
  c.mysteryPlots ??= [];
  c.ruins ??= [];
  c.storyLog ??= [];
  c.snapshots ??= [];
  c.footprints ??= [];
  c.memories ??= [];
  c.album ??= [];
  c.residents ??= [];
  if (typeof c.mysterySeeds !== "number") c.mysterySeeds = 0;
  return c;
}

function refreshClues(state: FarmState, c: ChronicleState): void {
  const night = isNightTime(state.clock.timeOfDay);
  const season = currentSeason(state);
  const weather = state.clock.weather;
  bumpClue(c, "fossil_ammonite", state.tiles.some((t) => t.ground === "soil") ? 1 : 0);
  bumpClue(c, "gem_moonstone", night || weather === "fog" ? 1 : 0);
  bumpClue(c, "antique_button", countBuildings(state) >= 2 ? 1 : 0);
  bumpClue(c, "fog_merchant", weather === "fog" ? 1 : 0);
  if (fogMerchantReady(weather, night)) bumpClue(c, "fog_merchant", 2);
  bumpClue(c, "meteor_shard", meteorSeasonOk(season) ? 1 : 0);
  if (c.meteorShower) bumpClue(c, "meteor_shard", 2);
  const mature = countTrees(state, true);
  bumpClue(c, "white_deer", mature >= 3 ? 1 : 0);
  if (state.unlockedParcels.includes("whispering_pines") && mature >= 4) bumpClue(c, "white_deer", 2);
  const pond = pondHealth(state);
  bumpClue(c, "golden_fish", pond.tiles.length >= 4 ? 1 : 0);
  if (pond.healthy) bumpClue(c, "golden_fish", 2);
  bumpClue(c, "parcel_ruins", state.unlockedParcels.length > 1 ? 1 : 0);
  bumpClue(c, "mystery_seed", c.mysterySeeds > 0 || c.mysteryPlots.length > 0 ? 2 : 0);
  bumpClue(c, "firefly_jar", season === "summer" ? 1 : 0);
  if (season === "summer" && night) bumpClue(c, "firefly_jar", 2);
  bumpClue(c, "frost_crystal", season === "winter" ? 1 : 0);
  if (weather === "blizzard") bumpClue(c, "frost_crystal", 2);
  bumpClue(c, "rainbow_glass", weather === "rainbow" || state.activeEvent?.type === "rainbow_bloom" ? 2 : 0);
}

function maybeDigFind(state: FarmState, c: ChronicleState, x: number, z: number, nowMs: number, pond: boolean): void {
  const tile = getTile(state, x, z);
  if (!tile || !unlocked(state, tile)) return;
  const night = isNightTime(state.clock.timeOfDay);
  const roll = hash01(state.seed, x, z, Math.floor(nowMs / 4000), pond ? 91 : 17);
  const nearBuilding = DIRECTIONS.some(([dx, dz]) => {
    const n = getTile(state, x + dx, z + dz);
    const t = n?.structure?.type;
    return t && t !== "wild_tree" && t !== "rock";
  });
  if (roll < 0.07) {
    spawnDiscovery(c, "fossil_ammonite", x, z, nowMs);
    bumpClue(c, "fossil_ammonite", 2);
    pushFarmEvent(state, "The soil turned up a pale spiral — a fossil, maybe.", "info", nowMs, "clue-fossil");
  } else if (roll < 0.11 && (night || state.clock.weather === "fog" || tile.moisture > 0.55)) {
    spawnDiscovery(c, "gem_moonstone", x, z, nowMs);
    bumpClue(c, "gem_moonstone", 2);
    pushFarmEvent(state, "Something milky glints in the damp earth.", "info", nowMs, "clue-gem");
  } else if (roll < 0.15 && (nearBuilding || pond)) {
    spawnDiscovery(c, "antique_button", x, z, nowMs);
    bumpClue(c, "antique_button", 2);
    pushFarmEvent(state, "A brass edge winks from the dirt near the yard.", "info", nowMs, "clue-antique");
  } else if (roll < 0.18) {
    c.mysterySeeds += 1;
    spawnDiscovery(c, "mystery_seed", x, z, nowMs);
    bumpClue(c, "mystery_seed", 2);
    pushFarmEvent(state, "A forgotten seed, wrapped in root-fiber, came up with the soil.", "success", nowMs, "clue-seed");
  }
}

const DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function tickFogMerchant(state: FarmState, c: ChronicleState, dt: number, nowMs: number, live: boolean): void {
  const night = isNightTime(state.clock.timeOfDay);
  const ready = fogMerchantReady(state.clock.weather, night);
  if (c.fogMerchant) {
    if (!live) c.fogMerchant.departsAt += dt * 1000;
    if (nowMs >= c.fogMerchant.departsAt || (!ready && live && nowMs > c.fogMerchant.arrivesAt + 8_000)) {
      c.fogMerchant = null;
    }
    return;
  }
  if (!live || !ready) return;
  if (hash01(state.seed, Math.floor(nowMs / 15_000), 44) > 0.22) return;
  c.fogMerchant = {
    x: 17.5,
    z: 26.2,
    arrivesAt: nowMs,
    departsAt: nowMs + 75_000,
    offers: [
      { id: "buy_seed", label: "Buy a whisperseed (22c)", costCoins: 22, giveSeed: true },
      { id: "sell_story", label: "Trade a meadow story for 18c", costCoins: 0, giveCoins: 18 },
      { id: "warm_tea", label: "Share tea (no trade)", costCoins: 0 },
    ],
  };
  bumpClue(c, "fog_merchant", 2);
  spawnDiscovery(c, "fog_merchant", 17, 26, nowMs);
  pushFarmEvent(state, "A lantern peddler waits in the fog by the south lane.", "info", nowMs, "fog-merchant");
}

function tickMeteors(state: FarmState, c: ChronicleState, nowMs: number, live: boolean): void {
  if (c.meteorShower) {
    if (nowMs >= c.meteorShower.endsAt) {
      c.meteorShower = null;
      const meadow = state.tiles.filter((t) => unlocked(state, t) && (t.ground === "grass" || t.ground === "meadow_flower") && !t.structure);
      for (let i = 0; i < 3; i++) {
        const tile = pickTile(state, meadow, 70 + i, nowMs);
        if (tile) spawnDiscovery(c, "meteor_shard", tile.x, tile.z, nowMs);
      }
      bumpClue(c, "meteor_shard", 2);
      pushFarmEvent(state, "The shower is over. Warm shards cool in the open grass.", "success", nowMs, "meteor-end");
    }
    return;
  }
  if (!live || nowMs < c.nextMeteorAt) return;
  const season = currentSeason(state);
  const night = isNightTime(state.clock.timeOfDay);
  c.nextMeteorAt = nowMs + 140_000;
  if (!night || !meteorSeasonOk(season)) return;
  if (state.clock.weather !== "sunny" && state.clock.weather !== "breezy") return;
  if (hash01(state.seed, state.clock.dayCount, 55) > 0.45) return;
  c.meteorShower = { startedAt: nowMs, endsAt: nowMs + 28_000 };
  bumpClue(c, "meteor_shard", 2);
  pushFarmEvent(state, "Stars are falling over Hearth Meadow — watch the sky, then the grass.", "info", nowMs, "meteor-start");
}

function tickWildlifeFinds(state: FarmState, c: ChronicleState, nowMs: number, live: boolean): void {
  const forest = matureForestTiles(state);
  if (!c.whiteDeer && forest.length >= 3) {
    const pines = forest.filter((t) => t.parcelId === "whispering_pines");
    const pool = pines.length > 0 ? pines : forest;
    const dawn = state.clock.timeOfDay > 0.22 && state.clock.timeOfDay < 0.38;
    if (live && (dawn || state.clock.weather === "fog") && hash01(state.seed, Math.floor(nowMs / 20_000), 12) < 0.2) {
      const tile = pickTile(state, pool, 19, nowMs);
      if (tile) {
        c.whiteDeer = { x: tile.x + 0.5, z: tile.z + 0.5, seenAt: nowMs };
        spawnDiscovery(c, "white_deer", tile.x, tile.z, nowMs);
        bumpClue(c, "white_deer", 2);
        pushFarmEvent(state, "A pale deer stands at the edge of the old wood.", "info", nowMs, "white-deer");
      }
    }
  } else if (c.whiteDeer && nowMs - c.whiteDeer.seenAt > 80_000) {
    c.whiteDeer = null;
  }

  const pond = pondHealth(state);
  if (!c.goldenFish && pond.healthy) {
    if (live && hash01(state.seed, Math.floor(nowMs / 18_000), 77) < 0.16) {
      const stocked = pond.tiles.filter((t) => t.fish);
      const tile = pickTile(state, stocked, 23, nowMs);
      if (tile) {
        c.goldenFish = { x: tile.x + 0.5, z: tile.z + 0.5, seenAt: nowMs };
        spawnDiscovery(c, "golden_fish", tile.x, tile.z, nowMs);
        bumpClue(c, "golden_fish", 2);
        pushFarmEvent(state, "A gold-sided fish rolls once in the healthy pond.", "info", nowMs, "golden-fish");
      }
    }
  } else if (c.goldenFish && nowMs - c.goldenFish.seenAt > 70_000) {
    c.goldenFish = null;
  }
}

function tickRuins(state: FarmState, c: ChronicleState, nowMs: number): void {
  for (const parcelId of state.unlockedParcels) {
    if (parcelId === "homestead") continue;
    if (c.ruins.some((r) => r.parcelId === parcelId)) continue;
    const site = PARCEL_RUIN_SITES[parcelId];
    const tile = getTile(state, site.x, site.z);
    if (!tile) continue;
    c.ruins.push({ parcelId, x: site.x, z: site.z, explored: false });
    spawnDiscovery(c, "parcel_ruins", site.x, site.z, nowMs);
    bumpClue(c, "parcel_ruins", 2);
    pushFarmEvent(state, `Old stones show through the grass on ${parcelId.replace("_", " ")}.`, "info", nowMs, `ruin-${parcelId}`);
    albumAdd(c, {
      id: `album-parcel-${parcelId}`,
      title: "New ground",
      caption: `The ${parcelId.replace("_", " ")} parcel joined the farm.`,
      dayCount: state.clock.dayCount,
      at: nowMs,
      illustration: "parcel",
    });
  }
}

function tickOmens(state: FarmState, c: ChronicleState, nowMs: number, live: boolean): void {
  if (!live) return;
  const season = currentSeason(state);
  const night = isNightTime(state.clock.timeOfDay);
  const weather = state.clock.weather;
  if (season === "summer" && night && !c.discovered.includes("firefly_jar") && hash01(state.seed, Math.floor(nowMs / 25_000), 3) < 0.12) {
    const tile = pickTile(
      state,
      state.tiles.filter((t) => unlocked(state, t) && t.ground !== "water"),
      8,
      nowMs
    );
    if (tile) {
      spawnDiscovery(c, "firefly_jar", tile.x, tile.z, nowMs);
      bumpClue(c, "firefly_jar", 2);
    }
  }
  if (weather === "blizzard" && !c.discovered.includes("frost_crystal") && hash01(state.seed, Math.floor(nowMs / 22_000), 4) < 0.18) {
    const tile = pickTile(
      state,
      state.tiles.filter((t) => unlocked(state, t)),
      9,
      nowMs
    );
    if (tile) {
      spawnDiscovery(c, "frost_crystal", tile.x, tile.z, nowMs);
      bumpClue(c, "frost_crystal", 2);
    }
  }
  if (
    (weather === "rainbow" || state.activeEvent?.type === "rainbow_bloom" || state.activeEvent?.type === "double_rainbow") &&
    !c.discovered.includes("rainbow_glass") &&
    hash01(state.seed, Math.floor(nowMs / 16_000), 5) < 0.28
  ) {
    const tile = pickTile(
      state,
      state.tiles.filter((t) => unlocked(state, t) && t.moisture > 0.4),
      10,
      nowMs
    );
    if (tile) {
      spawnDiscovery(c, "rainbow_glass", tile.x, tile.z, nowMs);
      bumpClue(c, "rainbow_glass", 2);
    }
  }
}

function tickMysteryPlots(c: ChronicleState, dt: number): void {
  for (const plot of c.mysteryPlots) {
    const def = UNIQUE_PLANTS[plot.plantId];
    plot.growth = clamp(plot.growth + dt / def.growSeconds, 0, 1);
  }
}

function forecastStorm(state: FarmState): boolean {
  if (state.clock.weather === "storm" || state.clock.weather === "blizzard") return true;
  return (state.clock.weatherForecast ?? []).some((d) => d.dayOffset <= 1 && (d.weather === "storm" || d.weather === "blizzard"));
}

function pickStoryKind(state: FarmState, c: ChronicleState, nowMs: number): StoryKind | null {
  const recent = new Set(c.storyLog.slice(-4).map((s) => s.kind));
  const candidates: StoryKind[] = [];
  if (forecastStorm(state) && !recent.has("storm_prep")) candidates.push("storm_prep");
  if (!recent.has("stray_sheep")) candidates.push("stray_sheep");
  if (state.tiles.some((t) => t.hasDitch || t.ground === "water") && !recent.has("beaver_dam")) candidates.push("beaver_dam");
  if ((state.inventory.harvest.pumpkin ?? 0) >= 2 && !recent.has("circus_pumpkins")) candidates.push("circus_pumpkins");
  if (state.clock.weather === "fog" && !recent.has("lantern_fog")) candidates.push("lantern_fog");
  if (!recent.has("harvest_fiddler")) candidates.push("harvest_fiddler");
  const pool = candidates.length > 0 ? candidates : STORY_KINDS.filter((k) => !recent.has(k));
  if (pool.length === 0) return STORY_KINDS[Math.floor(hash01(state.seed, nowMs, 2) * STORY_KINDS.length)] ?? "harvest_fiddler";
  return pool[Math.floor(hash01(state.seed, Math.floor(nowMs / 1000), 6) * pool.length)] ?? pool[0]!;
}

function tickStories(state: FarmState, c: ChronicleState, dt: number, nowMs: number, live: boolean): void {
  if (c.activeStory) {
    if (!live) c.activeStory.expiresAt += dt * 1000;
    if (c.circusDueAt && !live) c.circusDueAt += dt * 1000;
    if (c.activeStory.contractAccepted && nowMs >= c.circusDueAt) {
      remember(c, state.farmers[0]?.name ?? "Rowan", "The circus wagon left. We kept our pumpkins.", nowMs);
      c.activeStory = null;
      c.circusDueAt = 0;
      return;
    }
    if (nowMs >= c.activeStory.expiresAt && !c.activeStory.contractAccepted) {
      remember(c, state.farmers[0]?.name ?? "Rowan", `${c.activeStory.title} passed without a hard choice — the meadow waited.`, nowMs);
      c.activeStory = null;
    }
    return;
  }
  if (c.circusDueAt && nowMs >= c.circusDueAt) {
    // Contract window closed with no punishment.
    remember(c, state.farmers[0]?.name ?? "Rowan", "The circus wagon left; no coin was taken for a missed promise.", nowMs);
    c.circusDueAt = 0;
  }
  if (!live || nowMs < c.nextStoryAt) return;
  c.nextStoryAt = nowMs + 95_000;
  if (hash01(state.seed, Math.floor(nowMs / 30_000), 31) > 0.55) return;
  const kind = pickStoryKind(state, c, nowMs);
  if (!kind) return;
  const def = STORIES[kind];
  c.activeStory = {
    id: `story-${kind}-${Math.floor(nowMs)}`,
    kind,
    title: def.title,
    body: def.body,
    startedAt: nowMs,
    expiresAt: nowMs + 180_000,
    contractPumpkins: kind === "circus_pumpkins" ? CIRCUS_PUMPKIN_QTY : undefined,
  };
  pushFarmEvent(state, def.title, "info", nowMs, `story-${kind}`);
}

function takeSnapshot(state: FarmState, c: ChronicleState, nowMs: number): void {
  const day = state.clock.dayCount;
  if (c.lastSnapshotDay === day && nowMs - c.lastSnapshotAt < SNAPSHOT_MIN_GAP_MS) return;
  if (nowMs - c.lastSnapshotAt < SNAPSHOT_MIN_GAP_MS && c.snapshots.length > 0) return;
  c.snapshots.push({
    map: state.tiles.map((tile) => {
      if (!unlocked(state, tile)) return "-";
      const type = tile.structure?.type;
      if (type === "wild_tree") return tile.structure?.treeDead ? "t" : "T";
      if (type === "rock") return "r";
      if (type === "gate" || type === "fence") return "f";
      if (type === "hedgerow") return "h";
      if (type) return tile.structure?.isPart ? "b" : "B";
      if (tile.ground === "water") return "~";
      if (tile.crop) return tile.crop.growth >= 1 ? "*" : "+";
      if (tile.hasDitch) return "=";
      if (tile.ground === "soil") return "#";
      if (tile.ground === "path") return ":";
      return tile.wildflower > 0.5 ? "w" : ".";
    }).join(""),
    herd: state.animals.slice(0, 96).map((a) => Math.floor(a.z) * WORLD_SIZE + Math.floor(a.x)),
    dayCount: day,
    season: currentSeason(state),
    coins: state.coins,
    crops: countCrops(state),
    animals: state.animals.length,
    trees: countTrees(state),
    buildings: countBuildings(state),
    parcels: state.unlockedParcels.length,
    discoveries: c.discovered.length,
    at: nowMs,
  });
  // Keep the first view and thin older history first, so a single long
  // absence cannot replace the whole album with the last hour of replay.
  if (c.snapshots.length > MAX_SNAPSHOTS) {
    let drop = 1;
    for (let i = 2; i < MAX_SNAPSHOTS - 8; i++) {
      if (c.snapshots[i + 1].at - c.snapshots[i - 1].at < c.snapshots[drop + 1].at - c.snapshots[drop - 1].at) drop = i;
    }
    c.snapshots.splice(drop, 1);
  }
  c.lastSnapshotAt = nowMs;
  c.lastSnapshotDay = day;
}

function tickFootprints(state: FarmState, c: ChronicleState, nowMs: number): void {
  c.footprints = c.footprints.filter((p) => nowMs - p.bornAt < FOOTPRINT_LIFE_MS);
  const winter = currentSeason(state) === "winter" || state.clock.weather === "blizzard";
  const wet = state.clock.weather === "rain" || state.clock.weather === "storm" || state.clock.weather === "flood" || state.clock.rainIntensity > 0.3;
  if (!winter && !wet) return;
  const kind: FootprintMark["kind"] = winter ? "snow" : "mud";
  const actors = [
    ...state.farmers.map((f) => ({ x: f.x, z: f.z })),
    ...state.animals.slice(0, 8).map((a) => ({ x: a.x, z: a.z })),
  ];
  for (const actor of actors) {
    const x = Math.floor(actor.x);
    const z = Math.floor(actor.z);
    const tile = getTile(state, x, z);
    if (!tile || tile.ground === "water") continue;
    if (c.footprints.some((p) => p.x === x && p.z === z && nowMs - p.bornAt < 4_000)) continue;
    c.footprints.push({ x, z, kind, bornAt: nowMs });
  }
  if (c.footprints.length > MAX_FOOTPRINTS) c.footprints.splice(0, c.footprints.length - MAX_FOOTPRINTS);
}

function tickResidents(state: FarmState, c: ChronicleState, nowMs: number): void {
  for (const animal of state.animals) {
    if (!c.residents.some((r) => r.animalId === animal.id)) {
      c.residents.push({ animalId: animal.id, name: animal.name, firstSeenAt: nowMs });
    }
  }
  const living = new Set(state.animals.map((a) => a.id));
  c.residents = c.residents.filter((r) => living.has(r.animalId));
  for (const resident of c.residents) {
    if (inGameDays(resident.firstSeenAt, nowMs) >= ELDER_AGE_DAYS) {
      albumAdd(c, {
        id: `album-elder-${resident.animalId}`,
        title: `${resident.name}, elder`,
        caption: `${resident.name} has become a beloved farm resident.`,
        dayCount: state.clock.dayCount,
        at: nowMs,
        illustration: "elder",
      });
    }
  }
}

function tickSheepGift(state: FarmState, c: ChronicleState, nowMs: number): void {
  if (!c.pendingSheepGiftAt || nowMs < c.pendingSheepGiftAt) return;
  earnCoins(state, 20, nowMs);
  recordIncome(state, "orders", 20);
  state.inventory.feed += 2;
  remember(c, state.farmers[0]?.name ?? "Rowan", "The neighbor fetched the boarded sheep and left feed and thanks.", nowMs);
  pushFarmEvent(state, "The neighbor collected the stray sheep and left a thank-you basket.", "success", nowMs, "sheep-gift");
  c.pendingSheepGiftAt = 0;
}

export function buildWelcomeBackStory(state: FarmState, nowMs: number = Date.now()): string {
  const c = ensureChronicle(state, nowMs);
  const bits: string[] = [];
  const babies = state.animals.filter((a) => a.isBaby);
  if (babies[0]) {
    const tree = state.tiles.find((t) => t.structure?.type === "wild_tree" && !t.structure.treeDead);
    const under = tree ? " beneath an old tree" : "";
    bits.push(`${babies[0].name} is a little one now${under}. ${state.farmers[0]?.name ?? "Rowan"} has been keeping watch.`);
  }
  const ducks = state.animals.filter((a) => a.species === "duck" || a.species === "goose");
  const pond = state.tiles.some((t) => t.ground === "water");
  if (ducks.length > 0 && pond) bits.push("The ducks have been paddling the pond as if they dug it themselves.");
  if ((state.wildlife ?? []).some((w) => w.species === "frog")) bits.push("A family of frogs has settled along the banks.");
  if (c.activeDiscoveries.some((d) => !d.collected)) bits.push("Something new is glinting in the meadow, waiting to be named.");
  if (c.activeStory) bits.push(`A choice is still open: ${c.activeStory.title}.`);
  if (c.fogMerchant) bits.push("The lantern peddler kept a place in the fog until you returned.");
  const elders = elderlyResidents(state, nowMs);
  if (elders[0]) bits.push(`${elders[0].name} dozed in the sun, older and perfectly at home.`);
  if (c.mysteryPlots.some((p) => p.growth >= 1)) bits.push("A strange bloom is ready to pick.");
  if (bits.length === 0) bits.push("The meadow kept its small routines: grass, weather, and the sound of the gate.");
  const story = bits.slice(0, 3).join(" ");
  c.lastWelcomeStory = story;
  return story;
}

export function elderlyResidents(state: FarmState, nowMs: number): ResidentRecord[] {
  const c = farmChronicle(state);
  if (!c) return [];
  return c.residents.filter((r) => inGameDays(r.firstSeenAt, nowMs) >= ELDER_AGE_DAYS);
}

export function buildingMoss(placedAt: number, nowMs: number): number {
  return clamp(inGameDays(placedAt, nowMs) / MOSS_FULL_DAYS, 0, 1);
}

export function chronicleAction(command: ChronicleAction): PlayerAction {
  return { type: "chronicle", command };
}

export function tickChronicle(state: FarmState, dtSeconds: number, nowMs: number, offline = false): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
  const c = ensureChronicle(state, nowMs);
  const live = !offline && dtSeconds <= STORY_LIVE_DT;
  c.farmAgeDays = state.clock.dayCount;
  // Habitat searches scan the whole map. Keep them off the frame-rate path.
  const survey = !c.snapshots.length || !live || Math.floor(nowMs / 1000) !== Math.floor(nowMs / 1000 - dtSeconds);
  if (survey) {
    refreshClues(state, c);
    tickWildlifeFinds(state, c, nowMs, live);
    tickRuins(state, c, nowMs);
    tickOmens(state, c, nowMs, live);
    tickResidents(state, c, nowMs);
  }
  tickMysteryPlots(c, dtSeconds);
  tickFogMerchant(state, c, dtSeconds, nowMs, live);
  tickMeteors(state, c, nowMs, live);
  tickStories(state, c, dtSeconds, nowMs, live);
  tickFootprints(state, c, nowMs);
  tickSheepGift(state, c, nowMs);
  takeSnapshot(state, c, nowMs);
  c.activeDiscoveries = c.activeDiscoveries.filter((d) => {
    if (d.collected) return false;
    if (d.entryId === "fog_merchant") return !!c.fogMerchant;
    if (d.entryId === "white_deer") return !!c.whiteDeer;
    if (d.entryId === "golden_fish") return !!c.goldenFish;
    if (d.entryId === "parcel_ruins") return c.ruins.some((r) => r.x === d.x && r.z === d.z && !r.explored);
    return true;
  });
}

function collectDiscovery(state: FarmState, c: ChronicleState, discoveryId: string, nowMs: number): ActionResult {
  const found = c.activeDiscoveries.find((d) => d.id === discoveryId && !d.collected);
  if (!found) return fail("That find is no longer waiting.");
  found.collected = true;
  if (found.entryId === "mystery_seed") {
    unlockEntry(state, c, "mystery_seed", nowMs, "The whisperseed is safe in the journal.");
    return ok("Whisperseed catalogued. Plant it from the journal on empty tilled soil.", "harvest", ENCYCLOPEDIA_BY_ID.mystery_seed?.rewardCoins);
  }
  if (found.entryId === "fog_merchant") {
    return meetFogMerchant(state, c, nowMs);
  }
  if (found.entryId === "white_deer") return observeWhiteDeer(state, c, nowMs);
  if (found.entryId === "golden_fish") return netGoldenFish(state, c, nowMs);
  if (found.entryId === "parcel_ruins") {
    const ruin = c.ruins.find((r) => r.x === found.x && r.z === found.z);
    if (ruin) return exploreRuin(state, c, ruin.parcelId, nowMs);
  }
  unlockEntry(state, c, found.entryId, nowMs, ENCYCLOPEDIA_BY_ID[found.entryId]?.summary ?? "A rare meadow find.");
  return ok(`Collected ${ENCYCLOPEDIA_BY_ID[found.entryId]?.title ?? "a find"}.`, "coin", ENCYCLOPEDIA_BY_ID[found.entryId]?.rewardCoins);
}

function plantMysterySeed(state: FarmState, c: ChronicleState, x: number, z: number, nowMs: number): ActionResult {
  if (c.mysterySeeds <= 0) return fail("No whisperseed is waiting in the journal.");
  const tile = getTile(state, Math.floor(x), Math.floor(z));
  if (!tile || !unlocked(state, tile)) return fail("That bed is not on open land.");
  if (tile.ground !== "soil" || tile.crop || tile.structure) return fail("Whisperseeds need empty tilled soil.");
  if (c.mysteryPlots.some((p) => p.x === tile.x && p.z === tile.z)) return fail("A strange plant already grows there.");
  const roll = hash01(state.seed, tile.x, tile.z, c.mysterySeeds, 101);
  const plantId: UniquePlantId = roll < 0.45 ? "moonpetal" : roll < 0.82 ? "starlace" : "hearthvine";
  c.mysterySeeds -= 1;
  c.mysteryPlots.push({ x: tile.x, z: tile.z, plantId, plantedAt: nowMs, growth: 0.04 });
  bumpClue(c, plantId, 2);
  remember(c, state.farmers[0]?.name ?? "Rowan", `We sowed a whisperseed at ${tile.x},${tile.z}.`, nowMs);
  pushFarmEvent(state, "The whisperseed is in the ground. It will keep its own time.", "success", nowMs, "plant-mystery");
  return ok("Whisperseed planted.", "plant");
}

function harvestUniquePlant(state: FarmState, c: ChronicleState, x: number, z: number, nowMs: number): ActionResult {
  const idx = c.mysteryPlots.findIndex((p) => p.x === Math.floor(x) && p.z === Math.floor(z));
  if (idx < 0) return fail("No strange plant grows there.");
  const plot = c.mysteryPlots[idx]!;
  if (plot.growth < 1) return fail("The strange bloom is not ready yet.");
  c.mysteryPlots.splice(idx, 1);
  unlockEntry(state, c, plot.plantId, nowMs, `${UNIQUE_PLANTS[plot.plantId].title} pressed into the encyclopedia.`);
  return ok(`${UNIQUE_PLANTS[plot.plantId].title} harvested.`, "harvest", ENCYCLOPEDIA_BY_ID[plot.plantId]?.rewardCoins);
}

function meetFogMerchant(state: FarmState, c: ChronicleState, nowMs: number): ActionResult {
  if (!c.fogMerchant) return fail("The lantern peddler has gone.");
  if (!c.discovered.includes("fog_merchant")) {
    unlockEntry(state, c, "fog_merchant", nowMs, "The peddler nodded and opened the lantern hatch.");
  }
  return ok("The lantern peddler is ready to trade.", "event");
}

function tradeFogMerchant(state: FarmState, c: ChronicleState, offerId: string, nowMs: number): ActionResult {
  if (!c.fogMerchant) return fail("The lantern peddler has gone.");
  const offer = c.fogMerchant.offers.find((o) => o.id === offerId);
  if (!offer) return fail("That trade is not on the hatch.");
  if (offer.costCoins > 0 && state.coins < offer.costCoins) return fail("Not enough coins for that trade.");
  if (offer.costCoins > 0) state.coins -= offer.costCoins;
  if (offer.giveSeed) c.mysterySeeds += 1;
  if (offer.giveCoins) {
    state.coins += offer.giveCoins;
    c.fogMerchant.offers = c.fogMerchant.offers.filter((item) => item.id !== offerId);
  }
  if (!c.discovered.includes("fog_merchant")) unlockEntry(state, c, "fog_merchant", nowMs, "A fog-night bargain.");
  remember(c, state.farmers[0]?.name ?? "Rowan", `We traded with the lantern peddler: ${offer.label}.`, nowMs);
  const delta = (offer.giveCoins ?? 0) - offer.costCoins;
  return ok(offer.label, offer.giveCoins ? "coin" : "event", delta);
}

function observeWhiteDeer(state: FarmState, c: ChronicleState, nowMs: number): ActionResult {
  if (!c.whiteDeer) return fail("The pale deer is not in sight.");
  c.whiteDeer = null;
  if (!c.discovered.includes("white_deer")) unlockEntry(state, c, "white_deer", nowMs, "The pale stag held still, then slipped into the trees.");
  return ok("The pale deer is noted.", "event", ENCYCLOPEDIA_BY_ID.white_deer?.rewardCoins);
}

function netGoldenFish(state: FarmState, c: ChronicleState, nowMs: number): ActionResult {
  if (!c.goldenFish) return fail("No golden fish is showing.");
  c.goldenFish = null;
  if (!c.discovered.includes("golden_fish")) unlockEntry(state, c, "golden_fish", nowMs, "The gilded carp was admired and released.");
  return ok("Gilded carp noted and released.", "coin", ENCYCLOPEDIA_BY_ID.golden_fish?.rewardCoins);
}

function exploreRuin(state: FarmState, c: ChronicleState, parcelId: ParcelId, nowMs: number): ActionResult {
  const ruin = c.ruins.find((r) => r.parcelId === parcelId);
  if (!ruin) return fail("No foundation is marked on that parcel.");
  if (ruin.explored && c.discovered.includes("parcel_ruins")) return fail("Those stones have already been read.");
  ruin.explored = true;
  if (!c.discovered.includes("parcel_ruins")) unlockEntry(state, c, "parcel_ruins", nowMs, "The old footing still holds a square of shade.");
  else {
    state.coins += 12;
    pushFarmEvent(state, "Another parcel footing yielded a few old coins.", "success", nowMs, "ruin-again");
  }
  return ok("Old foundation explored.", "expand", 12);
}

function makeBoughtSheep(state: FarmState, nowMs: number): AnimalInstance {
  const n = state.animals.length + 1;
  return {
    id: `sheep-stray-${Math.floor(nowMs)}`,
    species: "sheep",
    name: n % 2 === 0 ? "Nettle" : "Bramble",
    sex: "female",
    x: 17.5,
    z: 24.5,
    vx: 0,
    vz: 0,
    facing: 1,
    targetX: 17.5,
    targetZ: 24.5,
    state: "wandering",
    happiness: 72,
    hunger: 70,
    productProgress: 0.1,
    productReady: false,
    enclosed: false,
    enclosureId: null,
    escaped: false,
    lastPetAt: 0,
    stateTimer: 2,
    variantSeed: hash01(state.seed, nowMs, 8),
    isBaby: false,
    maturity: 1,
    generation: 1,
  };
}

function applyStoryChoice(state: FarmState, c: ChronicleState, storyId: string, choiceId: string, nowMs: number): ActionResult {
  const story = c.activeStory;
  if (!story || story.id !== storyId) return fail("That story is no longer waiting.");
  if (story.contractAccepted) return fail("The contract is already signed.");
  const def = STORIES[story.kind];
  if (!def.choices.some((ch) => ch.id === choiceId)) return fail("That is not one of the offered choices.");
  let note = "";
  let coinsDelta = 0;

  if (story.kind === "storm_prep") {
    if (choiceId === "harvest_early") {
      let gained = 0;
      for (const tile of state.tiles) {
        if (tile.crop && tile.crop.growth >= 1 && gained < 4) {
          const id = tile.crop.id;
          state.inventory.harvest[id] = (state.inventory.harvest[id] ?? 0) + 1;
          tile.crop = null;
          gained++;
        }
      }
      note = gained > 0 ? `Brought in ${gained} ripe crop${gained === 1 ? "" : "s"} ahead of the weather.` : "The beds were not ready, but the crew walked them anyway.";
    } else if (choiceId === "reinforce_fences") {
      if (state.coins < 18) return fail("Need 18 coins for spare posts.");
      state.coins -= 18;
      coinsDelta = -18;
      for (const tile of state.tiles) if (tile.structure?.type === "fence") tile.structure.damaged = false;
      note = "Spare posts went into the fence line.";
    } else if (choiceId === "prepare_drainage") {
      if (state.coins < 14) return fail("Need 14 coins for ditch work.");
      state.coins -= 14;
      coinsDelta = -14;
      for (const tile of state.tiles) {
        if (tile.hasDitch) tile.ditchClogged = false;
        if (tile.ground === "soil") tile.moisture = clamp(tile.moisture + 0.08, 0, 1);
      }
      note = "Ditches ran clear before the rain.";
    } else {
      note = "We let the meadow take the weather, same as any other storm.";
    }
  } else if (story.kind === "stray_sheep") {
    if (choiceId === "return_sheep") {
      state.coins += 16;
      state.reputation = (state.reputation ?? 0) + 1;
      coinsDelta = 16;
      note = "The stray sheep went home, and a neighbor paid thanks.";
    } else if (choiceId === "care_sheep") {
      if (state.inventory.feed < 2) return fail("Need 2 feed to board the sheep.");
      state.inventory.feed -= 2;
      c.pendingSheepGiftAt = nowMs + 40_000;
      note = "We boarded the stray. Her people will come with thanks.";
    } else {
      if (state.coins < 40) return fail("Need 40 coins to buy the sheep.");
      state.coins -= 40;
      coinsDelta = -40;
      state.animals.push(makeBoughtSheep(state, nowMs));
      note = "The stray ewe joined the flock.";
    }
  } else if (story.kind === "beaver_dam") {
    if (choiceId === "remove_dam") {
      c.irrigationCleared = true;
      c.wetlandKept = false;
      for (const tile of state.tiles) {
        if (tile.hasDitch) {
          tile.ditchWet = true;
          tile.ditchClogged = false;
        }
        if (tile.ground === "soil") tile.moisture = clamp(tile.moisture + 0.12, 0, 1);
      }
      note = "The dam came out and the ditches ran again.";
    } else {
      c.wetlandKept = true;
      c.irrigationCleared = false;
      let painted = 0;
      for (const tile of state.tiles) {
        if (painted >= 6) break;
        if (!unlocked(state, tile) || tile.ground !== "grass" || tile.structure || tile.crop) continue;
        if (!state.tiles.some((n) => Math.abs(n.x - tile.x) + Math.abs(n.z - tile.z) === 1 && n.ground === "water")) continue;
        tile.ground = "meadow_flower";
        tile.wildflower = clamp(tile.wildflower + 0.4, 0, 1);
        tile.moisture = clamp(tile.moisture + 0.2, 0, 1);
        painted++;
      }
      note = "The dam stayed, and a small wetland took the bank.";
    }
  } else if (story.kind === "circus_pumpkins") {
    if (choiceId === "decline_contract") {
      note = "We kept the pumpkins. The wagon rolled on with no hard feelings.";
    } else {
      story.contractAccepted = true;
      c.circusDueAt = nowMs + 150_000;
      note = `Contract accepted: ${CIRCUS_PUMPKIN_QTY} pumpkins for ${CIRCUS_REWARD_COINS} coins.`;
      c.storyLog.push({ storyId, kind: story.kind, choiceId, at: nowMs, note });
      remember(c, state.farmers[0]?.name ?? "Rowan", note, nowMs);
      return ok(note, "event");
    }
  } else if (story.kind === "lantern_fog") {
    if (choiceId === "take_lantern") {
      state.coins += 10;
      coinsDelta = 10;
      note = "The lantern's handle hid a few coins.";
    } else if (choiceId === "leave_lantern") {
      state.reputation = (state.reputation ?? 0) + 1;
      note = "The walker found the lantern and left a kind word.";
    } else {
      note = "The lantern was snuffed safe.";
    }
  } else if (story.kind === "harvest_fiddler") {
    if (choiceId === "feed_fiddler") {
      const crop = (["carrot", "turnip", "wheat", "cabbage"] as const).find((id) => (state.inventory.harvest[id] ?? 0) > 0);
      if (!crop) return fail("Need a spare crop to share supper.");
      takeFromWarehouse(state, crop, 1, "common");
      for (const f of state.farmers) f.mood = clamp((f.mood ?? 60) + 8, 0, 100);
      note = "Supper and a tune. The crew hummed through chores.";
    } else if (choiceId === "pay_fiddler") {
      if (state.coins < 12) return fail("Need 12 coins for a song.");
      state.coins -= 12;
      coinsDelta = -12;
      for (const f of state.farmers) f.mood = clamp((f.mood ?? 60) + 6, 0, 100);
      note = "A paid song drifted over the farmhouse.";
    } else {
      note = "The fiddler tipped a hat and took the lane.";
    }
  }

  c.storyLog.push({ storyId, kind: story.kind, choiceId, at: nowMs, note });
  remember(c, state.farmers[0]?.name ?? "Rowan", note, nowMs);
  albumAdd(c, {
    id: `album-story-${story.id}`,
    title: story.title,
    caption: note,
    dayCount: state.clock.dayCount,
    at: nowMs,
    illustration: "story",
  });
  pushFarmEvent(state, note, "success", nowMs, `story-choice-${story.kind}`);
  if (!(story.kind === "circus_pumpkins" && story.contractAccepted)) c.activeStory = null;
  return ok(note, coinsDelta > 0 ? "coin" : "event", coinsDelta);
}

function fulfillCircus(state: FarmState, c: ChronicleState, nowMs: number): ActionResult {
  const story = c.activeStory;
  if (!story || story.kind !== "circus_pumpkins" || !story.contractAccepted) return fail("No circus contract is open.");
  const need = story.contractPumpkins ?? CIRCUS_PUMPKIN_QTY;
  if ((state.inventory.harvest.pumpkin ?? 0) < need) return fail(`Need ${need} pumpkins in the warehouse.`);
  if (nowMs >= c.circusDueAt) return fail("The circus wagon has left.");
  takeFromWarehouse(state, "pumpkin", need, "common");
  state.coins += CIRCUS_REWARD_COINS;
  const note = `The circus took ${need} pumpkins and paid ${CIRCUS_REWARD_COINS} coins.`;
  remember(c, state.farmers[0]?.name ?? "Rowan", note, nowMs);
  c.storyLog.push({ storyId: story.id, kind: story.kind, choiceId: "fulfill", at: nowMs, note });
  c.activeStory = null;
  c.circusDueAt = 0;
  pushFarmEvent(state, note, "success", nowMs, "circus-paid");
  return ok(note, "coin", CIRCUS_REWARD_COINS);
}

export function applyChronicle(state: FarmState, action: ChronicleAction, nowMs: number): ActionResult {
  const c = ensureChronicle(state, nowMs);
  switch (action.kind) {
    case "collect_discovery":
      return collectDiscovery(state, c, action.discoveryId, nowMs);
    case "inspect_clue": {
      const entry = ENCYCLOPEDIA_BY_ID[action.entryId];
      if (!entry) return fail("That encyclopedia page is blank.");
      const clue = c.clues.find((x) => x.entryId === action.entryId);
      const stage = clue?.stage ?? 0;
      const text = stage <= 0 ? entry.clues[0] : entry.clues[Math.min(2, stage - 1)]!;
      bumpClue(c, action.entryId, Math.min(2, (stage + 1) as 0 | 1 | 2) as 0 | 1 | 2);
      return ok(text, "event");
    }
    case "plant_mystery_seed":
      return plantMysterySeed(state, c, action.x, action.z, nowMs);
    case "harvest_unique_plant":
      return harvestUniquePlant(state, c, action.x, action.z, nowMs);
    case "trade_fog_merchant":
      return tradeFogMerchant(state, c, action.offerId, nowMs);
    case "dismiss_fog_merchant":
      c.fogMerchant = null;
      return ok("The peddler tipped the lantern and went.", "event");
    case "choose_story":
      return applyStoryChoice(state, c, action.storyId, action.choiceId, nowMs);
    case "fulfill_circus_contract":
      return fulfillCircus(state, c, nowMs);
    case "observe_white_deer":
      return observeWhiteDeer(state, c, nowMs);
    case "net_golden_fish":
      return netGoldenFish(state, c, nowMs);
    case "explore_ruin":
      return exploreRuin(state, c, action.parcelId, nowMs);
    case "meet_fog_merchant":
      return meetFogMerchant(state, c, nowMs);
    default:
      return fail("Unknown chronicle command.");
  }
}

export function afterChronicleAction(state: FarmState, action: PlayerAction, nowMs: number): void {
  const c = ensureChronicle(state, nowMs);
  if (c.storyLog.length > 48) c.storyLog.splice(0, c.storyLog.length - 48);
  const type = action.type as string;
  if (type === "till" && "x" in action && "z" in action) {
    maybeDigFind(state, c, Number(action.x), Number(action.z), nowMs, false);
  } else if ((type === "dig_pond" || type === "fill_pond") && "x" in action && "z" in action) {
    maybeDigFind(state, c, Number(action.x), Number(action.z), nowMs, true);
  } else if (type === "buy_parcel") {
    tickRuins(state, c, nowMs);
  } else if (type === "harvest_fish" && "x" in action && "z" in action) {
    if (pondHealth(state).healthy && hash01(state.seed, Number(action.x), Number(action.z), Math.floor(nowMs / 5000), 61) < 0.12) {
      c.goldenFish = { x: Number(action.x) + 0.5, z: Number(action.z) + 0.5, seenAt: nowMs };
      spawnDiscovery(c, "golden_fish", Number(action.x), Number(action.z), nowMs);
      bumpClue(c, "golden_fish", 2);
    }
  } else if (type === "buy_animal" || type === "hire_farmer") {
    tickResidents(state, c, nowMs);
  }
  refreshClues(state, c);
}

export interface EncyclopediaPageView {
  id: string;
  title: string;
  kind: DiscoveryKind;
  summary: string;
  unlocked: boolean;
  clue: string;
  stage: number;
}

export function encyclopediaPages(state: FarmState, nowMs: number = Date.now()): EncyclopediaPageView[] {
  const c = farmChronicle(state);
  void nowMs;
  return ENCYCLOPEDIA.map((entry) => {
    const unlockedPage = Boolean(c?.discovered.includes(entry.id));
    const stage = c?.clues.find((x) => x.entryId === entry.id)?.stage ?? 0;
    const clue = unlockedPage ? entry.summary : entry.clues[Math.max(0, Math.min(2, stage === 0 ? 0 : stage - 1))]!;
    return { id: entry.id, title: entry.title, kind: entry.kind, summary: entry.summary, unlocked: unlockedPage, clue, stage };
  });
}

export function pendingDiscoveries(state: FarmState, nowMs: number = Date.now()): ChronicleDiscovery[] {
  void nowMs;
  return farmChronicle(state)?.activeDiscoveries.filter((d) => !d.collected) ?? [];
}

export function chronicleHudBadge(state: FarmState, nowMs: number = Date.now()): number {
  const c = farmChronicle(state);
  if (!c) return 0;
  let n = c.activeDiscoveries.filter((d) => !d.collected).length;
  if (c.activeStory) n++;
  if (c.fogMerchant && !c.activeDiscoveries.some((d) => !d.collected && d.entryId === "fog_merchant")) n++;
  if (c.mysteryPlots.some((p) => p.growth >= 1)) n++;
  void nowMs;
  return n;
}

export { ENCYCLOPEDIA, STORIES, UNIQUE_PLANTS };
