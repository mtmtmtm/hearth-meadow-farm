/**
 * Meadow Encyclopedia, story beats, unique plants, and album captions.
 * Kept data-only so chronicle.ts stays the simulation owner.
 */
import type { ParcelId, Season, WeatherType } from "../lib/types";

export type DiscoveryKind =
  | "fossil"
  | "gemstone"
  | "antique"
  | "merchant"
  | "meteor"
  | "wildlife"
  | "fish"
  | "ruin"
  | "seed"
  | "plant"
  | "omen";

export type UniquePlantId = "moonpetal" | "starlace" | "hearthvine";

export type StoryKind = "storm_prep" | "stray_sheep" | "beaver_dam" | "circus_pumpkins" | "lantern_fog" | "harvest_fiddler";

export interface EncyclopediaEntry {
  id: string;
  title: string;
  kind: DiscoveryKind;
  summary: string;
  clues: [string, string, string];
  rewardCoins: number;
}

export interface StoryChoiceDef {
  id: string;
  label: string;
  hint: string;
}

export interface StoryDef {
  kind: StoryKind;
  title: string;
  body: string;
  choices: StoryChoiceDef[];
}

export const ENCYCLOPEDIA: readonly EncyclopediaEntry[] = [
  {
    id: "fossil_ammonite",
    title: "Meadow Ammonite",
    kind: "fossil",
    summary: "A spiral shell older than the hedgerows, turned up in fresh soil.",
    clues: [
      "Till unused grass after a dry spell — old beds hide harder things than roots.",
      "Fossils favor homestead soil that has never been a path.",
      "A pale spiral sometimes glints in the furrow just after the plow.",
    ],
    rewardCoins: 28,
  },
  {
    id: "gem_moonstone",
    title: "Moonstone Chip",
    kind: "gemstone",
    summary: "A cool pebble that keeps a little night-light even at noon.",
    clues: [
      "Night digging and foggy mornings loosen brighter stones.",
      "Moonstone likes damp soil near the pond bank.",
      "Look for a milky chip when the meadow is quiet and dark.",
    ],
    rewardCoins: 36,
  },
  {
    id: "antique_button",
    title: "Brass Farm Button",
    kind: "antique",
    summary: "A coat button from someone who farmed this rise before you.",
    clues: [
      "Antiques hide near old buildings and well-walked yards.",
      "Digging a pond or turning soil beside the barn can uncover brass.",
      "A dull gleam in the dirt is often a button, not a beetle.",
    ],
    rewardCoins: 22,
  },
  {
    id: "fog_merchant",
    title: "Lantern Peddler",
    kind: "merchant",
    summary: "A fog-night trader who deals in seeds, stories, and oddments.",
    clues: [
      "Fog after dusk draws a lantern to the south lane.",
      "The peddler will not bargain in clear noon sun.",
      "When the meadow goes milk-white at night, watch the gate.",
    ],
    rewardCoins: 18,
  },
  {
    id: "meteor_shard",
    title: "Star-iron Shard",
    kind: "meteor",
    summary: "A warm black flake left where a falling star kissed the grass.",
    clues: [
      "Clear nights sometimes streak; fragments cool in open meadow.",
      "Showers prefer late summer and early autumn dark.",
      "Search the grass after a meteor night — shards do not stay forever.",
    ],
    rewardCoins: 40,
  },
  {
    id: "white_deer",
    title: "Pale Stag",
    kind: "wildlife",
    summary: "A white deer that only trusts mature woods.",
    clues: [
      "Old trees make a quiet edge the pale deer will visit.",
      "Whispering Pines, once opened, is the surest wood.",
      "Stand still at dawn near elder trunks — white coats show in mist.",
    ],
    rewardCoins: 24,
  },
  {
    id: "golden_fish",
    title: "Gilded Carp",
    kind: "fish",
    summary: "A gold-sided fish that rises only in a clean, living pond.",
    clues: [
      "Healthy ponds with growing fish sometimes flash gold.",
      "Keep water stocked and the banks calm; neglect dulls the chance.",
      "Net gently when a coin-bright back rolls at dusk.",
    ],
    rewardCoins: 44,
  },
  {
    id: "parcel_ruins",
    title: "Old Foundation",
    kind: "ruin",
    summary: "Stone footings from a farm that stood on an outer parcel.",
    clues: [
      "Bought land still remembers walls under the grass.",
      "Clear brush on a new parcel and look for square stones.",
      "Each expansion can hide one forgotten footing.",
    ],
    rewardCoins: 30,
  },
  {
    id: "mystery_seed",
    title: "Whisperseed",
    kind: "seed",
    summary: "A forgotten seed that grows a plant the catalog never named.",
    clues: [
      "Deep digging sometimes lifts a seed wrapped in root-fiber.",
      "Plant it in empty tilled soil; it will not share a catalog bed.",
      "The sprout keeps its own clock, then offers a strange bloom.",
    ],
    rewardCoins: 16,
  },
  {
    id: "moonpetal",
    title: "Moonpetal",
    kind: "plant",
    summary: "A night-pale bloom grown from a whisperseed.",
    clues: [
      "Moonpetal opens fully only after the seed has been sown.",
      "It grows without catalog seasons, slowly and surely.",
      "Harvest the bloom to press it into the encyclopedia.",
    ],
    rewardCoins: 34,
  },
  {
    id: "starlace",
    title: "Starlace",
    kind: "plant",
    summary: "A silver-threaded flower that hums faintly in wind.",
    clues: [
      "Some whisperseeds wake as starlace instead of moonpetal.",
      "Give it empty soil and patience.",
      "The lace is ready when the threads catch the light.",
    ],
    rewardCoins: 34,
  },
  {
    id: "hearthvine",
    title: "Hearthvine",
    kind: "plant",
    summary: "A warm-leafed vine that smells faintly of the kitchen fire.",
    clues: [
      "Hearthvine is the rarest whisperseed waking.",
      "It likes soil near the farmhouse rise.",
      "Pick the vine when the leaves bronze at the tips.",
    ],
    rewardCoins: 38,
  },
  {
    id: "firefly_jar",
    title: "Summer Firefly Jar",
    kind: "omen",
    summary: "A dusk gathering thick enough to cup in glass.",
    clues: [
      "Summer nights after a warm day fill the lanes with sparks.",
      "Wait until true night; dusk alone is not enough.",
      "A still summer dark is the jar's only lid.",
    ],
    rewardCoins: 14,
  },
  {
    id: "frost_crystal",
    title: "Frost Crystal",
    kind: "omen",
    summary: "A six-sided ice bloom found only in a winter whiteout.",
    clues: [
      "Blizzards lay crystals on fence posts and quiet stones.",
      "Winter must already be in the bones of the meadow.",
      "Look while the snow is still falling, not after the thaw.",
    ],
    rewardCoins: 20,
  },
  {
    id: "rainbow_glass",
    title: "Rainbow Glass",
    kind: "omen",
    summary: "A rain-polished shard that holds a stripe of the bow.",
    clues: [
      "Rainbow weather leaves glass in wet grass.",
      "The shard fades if you wait for ordinary sun.",
      "Walk the meadow while the bow is still painted.",
    ],
    rewardCoins: 26,
  },
];

export const ENCYCLOPEDIA_BY_ID: Record<string, EncyclopediaEntry> = Object.fromEntries(
  ENCYCLOPEDIA.map((entry) => [entry.id, entry])
);

export const UNIQUE_PLANTS: Record<UniquePlantId, { title: string; growSeconds: number }> = {
  moonpetal: { title: "Moonpetal", growSeconds: 180 },
  starlace: { title: "Starlace", growSeconds: 210 },
  hearthvine: { title: "Hearthvine", growSeconds: 240 },
};

export const STORIES: Record<StoryKind, StoryDef> = {
  storm_prep: {
    kind: "storm_prep",
    title: "A heavy sky is coming",
    body: "The almanac and the ache in the barn boards agree: rough weather is on the way. The crew can harvest what is ripe, spend a little on fence work, clear the ditches, or let the meadow take it.",
    choices: [
      { id: "harvest_early", label: "Harvest early", hint: "Bring in ripe beds now for a small bonus." },
      { id: "reinforce_fences", label: "Reinforce fences", hint: "Spend coins so the pens feel safer." },
      { id: "prepare_drainage", label: "Prepare drainage", hint: "Spend coins; wet tiles drink a little better." },
      { id: "accept_risk", label: "Accept the risk", hint: "No spend. The existing storm still runs its course." },
    ],
  },
  stray_sheep: {
    kind: "stray_sheep",
    title: "A sheep at the lane",
    body: "A woolly stranger is cropping your verge. A neighbor will want her back — or you can board her, or buy her outright.",
    choices: [
      { id: "return_sheep", label: "Return her home", hint: "Friendship and a thank-you purse." },
      { id: "care_sheep", label: "Care for her a while", hint: "Spend feed; she leaves a gift later." },
      { id: "buy_sheep", label: "Offer to buy her", hint: "Spend coins and welcome a ewe onto the farm." },
    ],
  },
  beaver_dam: {
    kind: "beaver_dam",
    title: "A beaver has been busy",
    body: "A new dam sits where the ditch wants to run. Break it and the water hurries to the beds, or keep it and let a small wetland settle.",
    choices: [
      { id: "remove_dam", label: "Remove the dam", hint: "Irrigation first: nearby soil drinks deeper." },
      { id: "keep_wetland", label: "Keep the wetland", hint: "Wildflowers and frogs thank you; ditches stay slower." },
    ],
  },
  circus_pumpkins: {
    kind: "circus_pumpkins",
    title: "The circus wants pumpkins",
    body: "A ringmaster's wagon needs a heap of prize pumpkins. Fill the contract from the warehouse, or keep the harvest for the village.",
    choices: [
      { id: "accept_contract", label: "Accept the contract", hint: "Promise pumpkins for a generous purse." },
      { id: "decline_contract", label: "Keep the harvest", hint: "No penalty. The wagon rolls on." },
    ],
  },
  lantern_fog: {
    kind: "lantern_fog",
    title: "A lantern in the fog",
    body: "Someone left a lit lantern on the path. You can carry it to the porch, leave it for the walker, or snuff it safe.",
    choices: [
      { id: "take_lantern", label: "Carry it to the porch", hint: "A small coin find tucked in the handle." },
      { id: "leave_lantern", label: "Leave it burning", hint: "The walker returns with thanks." },
      { id: "snuff_lantern", label: "Snuff it safe", hint: "Quiet care. Reputation, no fuss." },
    ],
  },
  harvest_fiddler: {
    kind: "harvest_fiddler",
    title: "A fiddler at the gate",
    body: "A traveling fiddler offers a tune for supper or a coin. The crew would like the music.",
    choices: [
      { id: "feed_fiddler", label: "Share a harvest supper", hint: "Spend a little produce; mood and memory rise." },
      { id: "pay_fiddler", label: "Pay for a song", hint: "Coins for a farmhouse tune." },
      { id: "wave_fiddler", label: "Wave them on", hint: "No cost. They tip their hat anyway." },
    ],
  },
};

export const STORY_KINDS = Object.keys(STORIES) as StoryKind[];

export const CIRCUS_PUMPKIN_QTY = 8;
export const CIRCUS_REWARD_COINS = 96;
export const STORY_LIVE_DT = 10;
export const MAX_ACTIVE_DISCOVERIES = 6;
export const MAX_SNAPSHOTS = 48;
export const MAX_FOOTPRINTS = 36;
export const MAX_MEMORIES = 24;
export const MAX_ALBUM = 20;
export const FOOTPRINT_LIFE_MS = 90_000;
export const SNAPSHOT_MIN_GAP_MS = 45_000;
export const ELDER_AGE_DAYS = 8;
export const MOSS_FULL_DAYS = 16;

export const PARCEL_RUIN_SITES: Record<Exclude<ParcelId, "homestead">, { x: number; z: number }> = {
  sunny_orchard: { x: 14, z: 4 },
  duck_creek: { x: 31, z: 12 },
  golden_valley: { x: 16, z: 31 },
  whispering_pines: { x: 4, z: 14 },
};

export function meteorSeasonOk(season: Season): boolean {
  return season === "summer" || season === "autumn";
}

export function fogMerchantReady(weather: WeatherType, night: boolean): boolean {
  return weather === "fog" && night;
}
