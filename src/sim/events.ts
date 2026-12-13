import type { CropId, FarmEventType, FarmState, FarmWorldEvent, Season, WeatherType } from "../lib/types";
import { getTile, WORLD_SIZE } from "../lib/types";
import { CROP_CATALOG, CROP_IDS, FARM_EVENTS_CATALOG } from "../lib/catalog";
import { clamp, createRng, currentSeason, hash32, isNightTime, isRainy, pushFarmEvent } from "./weather";
import { hasScrapbook } from "./progression";
import { CROW_FLOCK_INITIAL_CROWS, isCrowBait, PEST_RAID_INITIAL_PESTS, spawnPestSurge } from "./crops";

/* ------------------------------------------------------------------ */
/* Cozy dynamic farm world events                                      */
/* ------------------------------------------------------------------ */

/** Quiet gap between the end of one world event and the next natural roll. */
export const EVENT_MIN_GAP_MS = 180_000;
export const EVENT_MAX_GAP_MS = 320_000;
/** Chance a rain/storm → sunny break paints a Sunbreak Rainbow. */
export const RAINBOW_CHANCE = 0.65;
/** Natural (non-rainbow) events only roll in live-play sized steps, never in long offline catch-up chunks. */
export const NATURAL_EVENT_MAX_DT = 10;

/** Sunbreak Rainbow: +40% crop growth. */
export const RAINBOW_CROP_GROWTH = 1.4;
/** Sunbreak Rainbow: +40% pond-fish growth. */
export const RAINBOW_FISH_GROWTH = 1.4;
/** Double Rainbow (brighter than the Sunbreak Rainbow): +60% crop & pond-fish growth. */
export const DOUBLE_RAINBOW_CROP_GROWTH = 1.6;
export const DOUBLE_RAINBOW_FISH_GROWTH = 1.6;
/** Rainbow sky (weather) gently boosts pond fish too. */
export const RAINBOW_SKY_FISH_GROWTH = 1.2;
/** Chance a fresh rainbow sky doubles into a Double Rainbow (always after a flood). */
export const DOUBLE_RAINBOW_CHANCE = 0.35;
/** Chance the last receding flood puddle is crowned by a Double Rainbow. */
export const FLOOD_RECEDE_DOUBLE_RAINBOW_CHANCE = 0.5;

/** Is any rainbow (Sunbreak or Double) brightening the meadow? */
export function isRainbowEventActive(state: FarmState, nowMs?: number): boolean {
  return isWorldEventActive(state, "rainbow_bloom", nowMs) || isWorldEventActive(state, "double_rainbow", nowMs);
}
/** Golden Butterfly Drift: +30% pollinated crop growth. */
export const BUTTERFLY_CROP_GROWTH = 1.3;
/** Harvest Market Festival: +35% sell price. */
export const MARKET_FESTIVAL_PRICE = 1.35;
/** Lush Morning Dew: soil moisture floor & pond-fish fed boost floor. */
export const MORNING_DEW_MOISTURE = 0.8;
export const MORNING_DEW_FISH_BOOST = 0.7;
/** Friendly Meadow Visitor gifts. */
export const MEADOW_VISITOR_SEEDS = 2;
export const MEADOW_VISITOR_FEED = 3;

/** Seasonal meadow celebrations: +25% to their signature boost. */
export const CELEBRATION_BOOST = 1.25;
/** Day within each season on which its signature celebration is favored. */
export const CELEBRATION_DAY = 3;
/** Each season's signature meadow celebration. */
export const SEASON_CELEBRATIONS: Record<Season, FarmEventType> = {
  spring: "blossom_picnic",
  summer: "firefly_concert",
  autumn: "harvest_bonfire",
  winter: "solstice_lanterns",
};
/** Field Sketch · Pond Frog: +5% pond-fish growth while it rains. */
export const FROG_SKETCH_RAIN_FISH = 1.05;

/* Thrilling events ------------------------------------------------------ */
/** The thrilling (non-cozy) world events: they bring trouble the crew must handle. */
export const THRILL_EVENTS: readonly FarmEventType[] = ["pest_raid", "fox_scare", "crow_flock"];
/** Scheduler weight for each thrilling event when it fits the farm. */
export const THRILL_EVENT_WEIGHT = 1.2;
/** Fox Scare: instant happiness hit for every penned grown animal. */
export const FOX_SCARE_STARTLE = 12;
/** Fox Scare: happiness target drop while the fox prowls (see animals.ts). */
export const FOX_SCARE_UNHAPPINESS = 10;
/** Fox Scare: the jumpy herd may knock a pen fence post loose (escape gap). */
export const FOX_SCARE_FENCE_KNOCK_CHANCE = 0.6;

/* Thriving farms draw sharper trouble -------------------------------- */
/** Planted beds at which the farm counts as "thriving" for pests & crows. */
export const THRIVING_BEDS = 12;
/** Grown, penned animals at which the herd counts as "thriving" for the fox. */
export const THRIVING_HERD = 6;
/** A thriving farm rolls each fitting thrill this many times more often. */
export const THRIVING_THRILL_WEIGHT_MULT = 1.75;
/** Extra pests (Pest Raid) / crows (Crow Flock) that swarm a thriving farm. */
export const THRIVING_EXTRA_PESTS = 4;
export const THRIVING_EXTRA_CROWS = 3;
/** Extra Fox Scare startle on a thriving herd, and a likelier knocked-loose post. */
export const THRIVING_FOX_STARTLE = 4;
export const THRIVING_FOX_FENCE_KNOCK_CHANCE = 0.8;

export interface ThrillPressure {
  /** Planted beds on unlocked parcels */
  beds: number;
  /** Beds crows love (grain, orchard, ripening) */
  bait: number;
  /** Grown animals inside a pen */
  herd: number;
  /** Many beds → bigger pest raids & crow flocks, rolled more often */
  bedsThriving: boolean;
  /** Big penned herd → sharper fox scares, rolled more often */
  herdThriving: boolean;
}

/** How tempting is this farm to pests, crows and foxes? */
export function farmThrillPressure(state: FarmState): ThrillPressure {
  const unlocked = new Set(state.unlockedParcels);
  let beds = 0;
  let bait = 0;
  for (const t of state.tiles) {
    if (!t.crop || !unlocked.has(t.parcelId)) continue;
    beds++;
    if (isCrowBait(t)) bait++;
  }
  let herd = 0;
  for (const a of state.animals ?? []) if (a.enclosed && !a.isBaby) herd++;
  return { beds, bait, herd, bedsThriving: beds >= THRIVING_BEDS, herdThriving: herd >= THRIVING_HERD };
}

/**
 * Scheduler weight for a thrilling event on this farm (0 = it doesn't fit).
 * Thriving farms draw trouble more often — still never on an empty farm.
 */
export function thrillEventWeight(state: FarmState, type: FarmEventType, pressure = farmThrillPressure(state)): number {
  const tod = state.clock.timeOfDay;
  if (type === "pest_raid") {
    if (pressure.beds < 3 || currentSeason(state) === "winter") return 0;
    return THRILL_EVENT_WEIGHT * (pressure.bedsThriving ? THRIVING_THRILL_WEIGHT_MULT : 1);
  }
  if (type === "crow_flock") {
    if (pressure.bait < 2 || isNightTime(tod)) return 0;
    return THRILL_EVENT_WEIGHT * (pressure.bedsThriving ? THRIVING_THRILL_WEIGHT_MULT : 1);
  }
  if (type === "fox_scare") {
    if (pressure.herd <= 0 || !(isNightTime(tod) || tod >= 0.72)) return 0;
    return THRILL_EVENT_WEIGHT * (pressure.herdThriving ? THRIVING_THRILL_WEIGHT_MULT : 1);
  }
  return 0;
}

export function isThrillEvent(type: FarmEventType | null | undefined): boolean {
  return !!type && THRILL_EVENTS.includes(type);
}

/** Is a fox prowling the lane (Fox Scare running)? */
export function isFoxScareActive(state: FarmState, nowMs?: number): boolean {
  return isWorldEventActive(state, "fox_scare", nowMs);
}

const VISITOR_CRITTERS = ["hedgehog", "fox kit", "badger", "bunny", "field mouse"] as const;

/** Is `type` the farm's running world event right now? */
export function isWorldEventActive(state: FarmState, type: FarmEventType, nowMs?: number): boolean {
  const e = state.activeEvent;
  if (!e || e.type !== type) return false;
  return nowMs === undefined || nowMs < e.endsAt;
}

/** Sell-price multiplier from world events (Harvest Market Festival = +35%). */
export function eventSellMultiplier(state: FarmState, nowMs?: number): number {
  return isWorldEventActive(state, "market_festival", nowMs) ? MARKET_FESTIVAL_PRICE : 1;
}

/** Pond-fish growth multiplier from world events (Sunbreak Rainbow = +40%). */
export function eventFishGrowthMultiplier(state: FarmState, nowMs?: number): number {
  let m = isWorldEventActive(state, "rainbow_bloom", nowMs) ? RAINBOW_FISH_GROWTH : isWorldEventActive(state, "double_rainbow", nowMs) ? DOUBLE_RAINBOW_FISH_GROWTH : 1;
  if (state.clock?.weather === "rainbow") m *= RAINBOW_SKY_FISH_GROWTH;
  if (state.clock && isRainy(state.clock.weather) && hasScrapbook(state, "sketch_frog")) m *= FROG_SKETCH_RAIN_FISH;
  return m;
}

/** Blossom Picnic: +25% crop growth (and happier animals). */
export function celebrationCropGrowth(state: FarmState, nowMs?: number): number {
  return isWorldEventActive(state, "blossom_picnic", nowMs) ? CELEBRATION_BOOST : 1;
}

/** Harvest Bonfire: artisan workshops simmer +25% faster. */
export function celebrationWorkshopSpeed(state: FarmState, nowMs?: number): number {
  return isWorldEventActive(state, "harvest_bonfire", nowMs) ? CELEBRATION_BOOST : 1;
}

/** Solstice Lanterns: every field across the meadow is shielded from frost. */
export function isFrostShieldedByLanterns(state: FarmState, nowMs?: number): boolean {
  return isWorldEventActive(state, "solstice_lanterns", nowMs);
}

function rollGap(rng: () => number): number {
  return Math.round(EVENT_MIN_GAP_MS + rng() * (EVENT_MAX_GAP_MS - EVENT_MIN_GAP_MS));
}

/** Morning dew: every unlocked soil bed gets a drink and pond fish perk up. */
function applyMorningDew(state: FarmState): void {
  const unlocked = new Set(state.unlockedParcels);
  for (const t of state.tiles) {
    if (!unlocked.has(t.parcelId)) continue;
    if (t.ground === "soil") t.moisture = Math.max(t.moisture, MORNING_DEW_MOISTURE);
    if (t.fish && t.ground === "water") t.fish.fedBoost = Math.max(t.fish.fedBoost ?? 0, MORNING_DEW_FISH_BOOST);
  }
}

/** A friendly critter drops gift seeds & feed sacks off at the Warehouse. */
function applyMeadowVisitor(state: FarmState, rng: () => number, nowMs: number): void {
  const inv = state.inventory;
  const gifts: CropId[] = [];
  for (let i = 0; i < MEADOW_VISITOR_SEEDS; i++) {
    const id = CROP_IDS[Math.floor(rng() * CROP_IDS.length)] ?? "turnip";
    inv.seeds[id] = (inv.seeds[id] ?? 0) + 1;
    gifts.push(id);
  }
  inv.feed = (inv.feed ?? 0) + MEADOW_VISITOR_FEED;
  const critter = VISITOR_CRITTERS[Math.floor(rng() * VISITOR_CRITTERS.length)];
  const seedNames = gifts.map((id) => CROP_CATALOG[id]?.name ?? id).join(" & ");
  pushFarmEvent(
    state,
    `A friendly ${critter} left ${seedNames} seeds and ${MEADOW_VISITOR_FEED} feed sacks at the Warehouse!`,
    "success",
    nowMs,
    "visitorgift"
  );
}

/** Pest Raid: a wave of aphids, slugs & crows lands across the beds at once. */
function applyPestRaid(state: FarmState, rng: () => number, nowMs: number): void {
  const thriving = farmThrillPressure(state).bedsThriving;
  const n = spawnPestSurge(state, nowMs, rng, { count: PEST_RAID_INITIAL_PESTS + (thriving ? THRIVING_EXTRA_PESTS : 0) });
  if (n <= 0) {
    pushFarmEvent(state, "A pest raid buzzed by — your scarecrows, owls & ladybugs turned it away!", "success", nowMs, "pest-raid");
    return;
  }
  const lead = thriving ? `Your thriving beds drew a big swarm: ${n} pests landed` : `${n} pests swarmed the beds`;
  pushFarmEvent(state, `${lead} — spray them or send Scout & Miso! Scarecrows & owls guard nearby beds.`, "warn", nowMs, "pest-raid");
}

/** Crow Flock: crows drop onto grain, orchard and ripening beds. */
function applyCrowFlock(state: FarmState, rng: () => number, nowMs: number): void {
  const thriving = farmThrillPressure(state).bedsThriving;
  const n = spawnPestSurge(state, nowMs, rng, { count: CROW_FLOCK_INITIAL_CROWS + (thriving ? THRIVING_EXTRA_CROWS : 0), crowsOnly: true });
  if (n <= 0) {
    pushFarmEvent(state, "A crow flock circled, but the scarecrows & geese kept them off the beds!", "success", nowMs, "crow-flock");
    return;
  }
  const lead = thriving ? `Your rich fields drew a big flock: ${n} crows landed` : `${n} crows landed on the beds`;
  pushFarmEvent(state, `${lead} — shoo them before they peck the harvest! Guard geese & scarecrows help.`, "warn", nowMs, "crow-flock");
}

/**
 * Fox Scare: the herd startles, a jumpy animal may knock a pen fence post
 * loose (an escape gap), and a red fox appears beside the pen.
 */
function applyFoxScare(state: FarmState, rng: () => number, nowMs: number): void {
  const thriving = farmThrillPressure(state).herdThriving;
  const startle = FOX_SCARE_STARTLE + (thriving ? THRIVING_FOX_STARTLE : 0);
  for (const a of state.animals ?? []) {
    if (a.isBaby) continue;
    a.happiness = clamp(a.happiness - startle, 0, 100);
  }
  if (thriving) pushFarmEvent(state, "Your big herd caught a fox's eye — it's circling the pen. Dogs & guard geese will chase it off!", "warn", nowMs, "fox-herd");
  const penned = (state.animals ?? []).filter((a) => a.enclosed && a.enclosureId !== null);
  // Cozy rule (as with storms): never more than one loose post at a time.
  const anyDamaged = state.tiles.some((t) => t.structure?.type === "fence" && t.structure.damaged);
  if (penned.length > 0 && !anyDamaged && rng() < (thriving ? THRIVING_FOX_FENCE_KNOCK_CHANCE : FOX_SCARE_FENCE_KNOCK_CHANCE)) {
    const unlocked = new Set(state.unlockedParcels);
    const posts = state.tiles.filter(
      (t) =>
        unlocked.has(t.parcelId) &&
        t.structure?.type === "fence" &&
        !t.structure.damaged &&
        [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => {
          const n = getTile(state, t.x + dx, t.z + dz);
          return !!n && n.enclosureId !== null && penned.some((a) => a.enclosureId === n.enclosureId);
        })
    );
    if (posts.length > 0) {
      const post = posts[Math.floor(rng() * posts.length)];
      post.structure!.damaged = true;
      pushFarmEvent(state, "A spooked animal bumped a fence post loose — mend it before the herd bolts!", "warn", nowMs, "fox-fence");
    }
  }
  // The culprit: a red fox slinking near the pen (dogs & geese chase it off).
  const list = (state.wildlife ??= []);
  if (!list.some((w) => w.species === "fox") && list.length < 6) {
    const anchor = penned[Math.floor(rng() * Math.max(1, penned.length))] ?? state.farmers?.[0];
    const ax = anchor ? Math.floor(anchor.x) : Math.floor(WORLD_SIZE / 2);
    const az = anchor ? Math.floor(anchor.z) : Math.floor(WORLD_SIZE / 2);
    const unlocked = new Set(state.unlockedParcels);
    for (let r = 3; r <= 6; r++) {
      const ring = state.tiles.filter(
        (t) =>
          Math.max(Math.abs(t.x - ax), Math.abs(t.z - az)) === r &&
          unlocked.has(t.parcelId) &&
          (t.ground === "grass" || t.ground === "meadow_flower") &&
          !t.structure &&
          t.enclosureId === null
      );
      if (ring.length === 0) continue;
      const t = ring[Math.floor(rng() * ring.length)];
      list.push({
        id: `wild-fox-scare-${Math.floor(nowMs)}`,
        species: "fox",
        x: t.x + 0.5,
        z: t.z + 0.5,
        facing: t.x >= ax ? -1 : 1,
        state: "idle",
        stateTimer: 8 + rng() * 6,
        variantSeed: rng(),
      });
      break;
    }
  }
}

/**
 * Start a world event right now (replacing any running one) and apply its
 * on-trigger effects. Returns the new event.
 */
export function triggerWorldEvent(state: FarmState, eventType: FarmEventType, nowMs: number): FarmWorldEvent {
  const def = FARM_EVENTS_CATALOG[eventType];
  const event: FarmWorldEvent = {
    type: eventType,
    title: def.title,
    description: def.description,
    startedAt: nowMs,
    endsAt: nowMs + def.durationMs,
  };
  state.activeEvent = event;
  // Never roll a new natural event while this one runs.
  state.nextEventAt = Math.max(state.nextEventAt ?? 0, event.endsAt);
  pushFarmEvent(state, `${def.title}! ${def.description}`, "success", nowMs, "worldevent");

  const rng = createRng(hash32(state.seed ?? 0, Math.floor(nowMs), 0x6e7e, eventType.length));
  if (eventType === "morning_dew") applyMorningDew(state);
  else if (eventType === "meadow_visitor") applyMeadowVisitor(state, rng, nowMs);
  else if (eventType === "pest_raid") applyPestRaid(state, rng, nowMs);
  else if (eventType === "crow_flock") applyCrowFlock(state, rng, nowMs);
  else if (eventType === "fox_scare") applyFoxScare(state, rng, nowMs);
  return event;
}

/** Pick a world event that suits the hour and the sky. */
function pickContextualEvent(state: FarmState, rng: () => number): FarmEventType {
  const tod = state.clock.timeOfDay;
  const weather = state.clock.weather;
  const options: Array<[FarmEventType, number]> = [];
  if (tod >= 0.22 && tod <= 0.44) options.push(["morning_dew", 3]);
  if (tod >= 0.78 || tod < 0.22) options.push(["firefly_night", 3]);
  if ((weather === "sunny" || weather === "breezy") && tod > 0.25 && tod < 0.78) options.push(["butterfly_swarm", 3]);
  options.push(["market_festival", 2], ["meadow_visitor", 2]);
  // Thrilling trouble, now and then — only when there is something to threaten;
  // a thriving farm (many beds / a big penned herd) tempts it more often.
  const pressure = farmThrillPressure(state);
  for (const type of THRILL_EVENTS) {
    const w = thrillEventWeight(state, type, pressure);
    if (w > 0) options.push([type, w]);
  }
  // Seasonal meadow celebrations: the season's signature party is strongly favored on Day 3.
  const signature = SEASON_CELEBRATIONS[currentSeason(state)];
  if (state.clock.dayInSeason === CELEBRATION_DAY) options.push([signature, 12]);
  const total = options.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng() * total;
  for (const [type, w] of options) {
    roll -= w;
    if (roll < 0) return type;
  }
  return options[options.length - 1][0];
}

/**
 * Expire finished events, paint rainbows when the rain breaks, and roll a
 * fitting cozy event once the quiet gap has passed.
 */
export function tickWorldEvents(
  state: FarmState,
  prevWeather: WeatherType,
  dtSeconds: number,
  nowMs: number,
  hazards?: { floodReceded?: boolean }
): void {
  const rng = createRng(hash32(state.seed ?? 0, Math.floor(nowMs), 0xe7e7));

  if (state.activeEvent && nowMs >= state.activeEvent.endsAt) {
    state.activeEvent = null;
    state.nextEventAt = nowMs + rollGap(rng);
  }
  if (state.activeEvent === undefined) state.activeEvent = null;
  if (typeof state.nextEventAt !== "number" || !Number.isFinite(state.nextEventAt)) {
    state.nextEventAt = nowMs + rollGap(rng);
  }

  const weather = state.clock.weather;
  const rainbowActive = isRainbowEventActive(state, nowMs);
  // A rainbow sky arrives: sometimes (always after a flood) it doubles up.
  if (weather === "rainbow" && prevWeather !== "rainbow" && state.activeEvent?.type !== "double_rainbow") {
    const doubled = prevWeather === "flood" || rng() < DOUBLE_RAINBOW_CHANCE;
    triggerWorldEvent(state, doubled ? "double_rainbow" : "rainbow_bloom", nowMs);
    return;
  }
  // The last flood puddle soaks away under a shimmering Double Rainbow.
  if (hazards?.floodReceded && !rainbowActive && rng() < FLOOD_RECEDE_DOUBLE_RAINBOW_CHANCE) {
    triggerWorldEvent(state, "double_rainbow", nowMs);
    return;
  }
  // Sunbreak Rainbow right as the rain clears.
  const rainBroke = (prevWeather === "rain" || prevWeather === "storm" || prevWeather === "flood") && weather === "sunny";
  if (rainBroke && !rainbowActive) {
    if (rng() < RAINBOW_CHANCE) {
      triggerWorldEvent(state, "rainbow_bloom", nowMs);
      return;
    }
  }

  if (dtSeconds > NATURAL_EVENT_MAX_DT) return;
  if (!state.activeEvent && nowMs >= state.nextEventAt) {
    triggerWorldEvent(state, pickContextualEvent(state, rng), nowMs);
  }
}
