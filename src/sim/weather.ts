import type { ActivityToast, FarmState, ForecastDay, Season, WeatherType, WindDirection, WorldClock } from "../lib/types";
import { getTile } from "../lib/types";
import { SEASON_META, SEASON_ORDER, SEASONAL_WIND_DIRECTION } from "../lib/catalog";

/* ------------------------------------------------------------------ */
/* Shared deterministic helpers (used across the sim modules)          */
/* ------------------------------------------------------------------ */

/** Stable 32-bit hash of a list of numbers (order sensitive). */
export function hash32(...nums: number[]): number {
  let h = 0x811c9dc5 ^ nums.length;
  for (const raw of nums) {
    // Fold the number (which may exceed 32 bits, e.g. epoch ms) into two 32-bit halves.
    const n = Number.isFinite(raw) ? raw : 0;
    const lo = n >>> 0;
    const hi = Math.floor(n / 4294967296) >>> 0;
    h = Math.imul(h ^ lo, 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h ^ hi, 0x85ebca6b);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Stable pseudo-random value in [0, 1) for a list of numbers. */
export function hash01(...nums: number[]): number {
  return hash32(...nums) / 4294967296;
}

/** Small fast seeded PRNG (mulberry32). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const MAX_EVENTS = 8;
let eventCounter = 0;

/** Push a cozy toast into `state.recentEvents` (capped to the last 8). */
export function pushFarmEvent(
  state: FarmState,
  text: string,
  tone: ActivityToast["tone"],
  nowMs: number,
  key = "evt"
): void {
  eventCounter = (eventCounter + 1) % 1_000_000;
  state.recentEvents.push({
    id: `${key}-${Math.floor(nowMs)}-${eventCounter}`,
    text,
    tone,
    createdAt: nowMs,
  });
  if (state.recentEvents.length > MAX_EVENTS) {
    state.recentEvents.splice(0, state.recentEvents.length - MAX_EVENTS);
  }
}

/** True if a toast whose id starts with `key-` was pushed within `windowMs`. */
export function hasRecentEvent(state: FarmState, key: string, windowMs: number, nowMs: number): boolean {
  const prefix = `${key}-`;
  return state.recentEvents.some(
    (e) => e.id.startsWith(prefix) && nowMs - e.createdAt >= 0 && nowMs - e.createdAt < windowMs
  );
}

/* ------------------------------------------------------------------ */
/* Clock & weather                                                     */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Four living seasons                                                 */
/* ------------------------------------------------------------------ */

/** In-game days per season (a full year is 16 days ≈ 3.2 real hours). */
export const DAYS_PER_SEASON = 4;

function isSeason(v: unknown): v is Season {
  return typeof v === "string" && (SEASON_ORDER as string[]).includes(v);
}

/** Older saves predate seasons: start them in Spring, day 1. Idempotent. */
export function ensureSeasonClock(clock: WorldClock): void {
  if (!isSeason(clock.season)) clock.season = "spring";
  const d = clock.dayInSeason;
  if (typeof d !== "number" || !Number.isFinite(d) || d < 1) clock.dayInSeason = 1;
  else clock.dayInSeason = Math.min(DAYS_PER_SEASON, Math.floor(d));
}

/** Current season (defaults to Spring for unmigrated clocks). */
export function currentSeason(state: FarmState): Season {
  return isSeason(state.clock?.season) ? state.clock.season : "spring";
}

export function nextSeason(season: Season): Season {
  const i = SEASON_ORDER.indexOf(season);
  return SEASON_ORDER[(i + 1) % SEASON_ORDER.length];
}

/** Called once per new in-game day: step `dayInSeason`, rolling into the next season after day 4. */
export function advanceSeasonDay(state: FarmState, nowMs: number): void {
  const c = state.clock;
  ensureSeasonClock(c);
  const day = (c.dayInSeason ?? 1) + 1;
  if (day > DAYS_PER_SEASON) {
    c.dayInSeason = 1;
    c.season = nextSeason(c.season ?? "spring");
    pushFarmEvent(state, `${SEASON_META[c.season].label} has arrived across Hearth Meadow!`, "success", nowMs, "season");
  } else {
    c.dayInSeason = day;
  }
}

/** One full in-game day lasts ~12 real minutes. */
export const DAY_LENGTH_SECONDS = 720;

const MIN_WEATHER_MS = 180_000; // 3 minutes
const MAX_WEATHER_MS = 420_000; // 7 minutes

const WEATHER_WEIGHTS: Array<[WeatherType, number]> = [
  ["sunny", 0.45],
  ["breezy", 0.22],
  ["rain", 0.23],
  ["storm", 0.1],
];

/** Every weather the meadow sky can show (handy for debug menus & tests). */
export const ALL_WEATHER_TYPES: readonly WeatherType[] = ["sunny", "breezy", "rain", "storm", "fog", "blizzard", "flood", "brushfire", "rainbow"];

export function isWeatherType(v: unknown): v is WeatherType {
  return typeof v === "string" && (ALL_WEATHER_TYPES as readonly string[]).includes(v);
}

/** Target wind & precipitation per sky (blizzard "rain" is soft snowfall, flood is a lingering drizzle). */
const WEATHER_TARGETS: Record<WeatherType, { wind: number; rain: number }> = {
  sunny: { wind: 0.16, rain: 0 },
  breezy: { wind: 0.6, rain: 0 },
  rain: { wind: 0.4, rain: 0.72 },
  storm: { wind: 0.94, rain: 1 },
  fog: { wind: 0.05, rain: 0 },
  blizzard: { wind: 0.82, rain: 0.35 },
  flood: { wind: 0.28, rain: 0.18 },
  brushfire: { wind: 0.48, rain: 0 },
  rainbow: { wind: 0.14, rain: 0 },
};

/** Live-sky seasonal odds (live epochs are a few real minutes long). */
const LIVE_SEASON_WEIGHTS: Record<Season, Array<[WeatherType, number]>> = {
  spring: [["sunny", 0.36], ["breezy", 0.18], ["rain", 0.26], ["storm", 0.08], ["fog", 0.12]],
  summer: [["sunny", 0.55], ["breezy", 0.15], ["rain", 0.16], ["storm", 0.08], ["fog", 0.03], ["brushfire", 0.03]],
  autumn: [["sunny", 0.3], ["breezy", 0.27], ["rain", 0.22], ["storm", 0.07], ["fog", 0.14]],
  winter: [["sunny", 0.34], ["breezy", 0.26], ["rain", 0.1], ["storm", 0.04], ["fog", 0.08], ["blizzard", 0.18]],
};

/** Chance a storm hands over to Lowland Flooding. */
export const STORM_FLOOD_CHANCE = 0.4;
/** Chance clearing rain (or a receding flood) paints a rainbow sky. */
export const POST_RAIN_RAINBOW_CHANCE = 0.4;
/** Chance a sunny dry-spell epoch turns into a brushfire haze. */
export const DRY_SPELL_BRUSHFIRE_CHANCE = 0.22;

/** Optional seasonal context for the live weather picker. */
export interface WeatherPickContext {
  season?: Season;
  /** Approximate 0..1 time of day when the epoch begins (fog loves mornings). */
  timeOfDay?: number;
  drySpell?: boolean;
}

function weightedPick(table: Array<[WeatherType, number]>, r: number): WeatherType {
  const total = table.reduce((n, [, w]) => n + w, 0);
  let acc = 0;
  for (const [w, p] of table) {
    acc += p / total;
    if (r < acc) return w;
  }
  return table[table.length - 1][0];
}

/**
 * Deterministically choose the weather for the epoch that starts at `epochMs`.
 * Without a season this is the classic four-sky picker; with one, the meadow
 * gets fog mornings, winter blizzards, storm floods, dry-spell brushfire haze
 * and rainbows after the rain — all keyed on seed + epoch (offline-safe).
 */
export function pickWeather(seed: number, epochMs: number, previous?: WeatherType, ctx?: WeatherPickContext): WeatherType {
  const key = Math.floor(epochMs / 1000);
  const r = hash01(seed, key, 0x5eed);
  if (!ctx?.season) {
    let pick = weightedPick(WEATHER_WEIGHTS, r);
    // Two storms in a row feel punishing; soften the second into gentle rain.
    if (pick === "storm" && previous === "storm") pick = "rain";
    return pick;
  }
  const season = ctx.season;
  const tod = typeof ctx.timeOfDay === "number" ? ((ctx.timeOfDay % 1) + 1) % 1 : 0.5;
  const morning = tod >= 0.16 && tod <= 0.42;
  const table = LIVE_SEASON_WEIGHTS[season].map(([w, p]): [WeatherType, number] => {
    if (w !== "fog") return [w, p];
    // Morning Meadow Fog: spring & autumn dawns, rarely in the afternoon.
    const misty = season === "spring" || season === "autumn";
    return [w, p * (morning ? (misty ? 3 : 1.6) : 0.4)];
  });
  let pick = weightedPick(table, r);
  const r2 = hash01(seed, key, 0x7a1e);
  // Heavy storms swell the pond: lowland flooding follows.
  if (previous === "storm" && r2 < STORM_FLOOD_CHANCE) return "flood";
  // Clearing rain (or a receding flood) paints a rainbow.
  if (previous === "flood" && r2 < 0.6) return "rainbow";
  if (previous === "storm" && (pick === "sunny" || pick === "breezy") && r2 < STORM_FLOOD_CHANCE + POST_RAIN_RAINBOW_CHANCE) return "rainbow";
  if (previous === "rain" && (pick === "sunny" || pick === "breezy") && r2 < POST_RAIN_RAINBOW_CHANCE) return "rainbow";
  // Hot summer dry spells occasionally haze into brushfire weather.
  if (season === "summer" && ctx.drySpell && pick === "sunny" && hash01(seed, key, 0xf1e0) < DRY_SPELL_BRUSHFIRE_CHANCE) pick = "brushfire";
  if (pick === "brushfire" && season !== "summer") pick = "sunny";
  if (pick === "blizzard" && season !== "winter") pick = "storm";
  // Never two punishing skies in a row.
  if (pick === "storm" && previous === "storm") pick = "rain";
  if (pick === "blizzard" && previous === "blizzard") pick = "breezy";
  if (pick === "brushfire" && previous === "brushfire") pick = "sunny";
  if (pick === "rainbow" && previous === "rainbow") pick = "sunny";
  return pick;
}

/** Live picker context for the epoch starting at `epochMs`, seen from the current clock at `nowMs`. */
export function weatherContextFor(state: FarmState, epochMs: number, nowMs: number): WeatherPickContext {
  const c = state.clock;
  const ahead = (epochMs - nowMs) / 1000 / DAY_LENGTH_SECONDS;
  return { season: currentSeason(state), timeOfDay: (c?.timeOfDay ?? 0.5) + ahead, drySpell: !!c?.drySpell };
}

/** Deterministic realistic weather duration (3–7 real minutes). */
export function weatherDurationFor(seed: number, epochMs: number): number {
  const r = hash01(seed, Math.floor(epochMs / 1000), 0xd0e5);
  return Math.round(MIN_WEATHER_MS + r * (MAX_WEATHER_MS - MIN_WEATHER_MS));
}

export function isRainy(weather: WeatherType): boolean {
  return weather === "rain" || weather === "storm";
}

/** Skies that drench the meadow enough to quench embers (rain, storm, flood drizzle, snow, fog). */
export function isQuenchingWeather(weather: WeatherType): boolean {
  return weather === "rain" || weather === "storm" || weather === "flood" || weather === "blizzard" || weather === "fog";
}

/** Skies counted as "storm-like" for animal huddling (thunderstorms & blizzards). */
export function isStormy(weather: WeatherType): boolean {
  return weather === "storm" || weather === "blizzard";
}

export function isNightTime(timeOfDay: number): boolean {
  return timeOfDay < 0.23 || timeOfDay > 0.86;
}

const WEATHER_ANNOUNCE: Record<WeatherType, { text: string; tone: ActivityToast["tone"] }> = {
  sunny: { text: "The clouds part — warm sunshine over the meadow.", tone: "info" },
  breezy: { text: "A soft breeze ripples through the fields.", tone: "info" },
  rain: { text: "Gentle rain begins to water your crops.", tone: "info" },
  storm: { text: "A storm rolls in! Animals are heading for shelter.", tone: "warn" },
  fog: { text: "A soft morning fog drifts over the meadow — the soil stays cool and damp.", tone: "info" },
  blizzard: { text: "A winter blizzard swirls in! Snug the herd in the barn — conservatories & lanterns keep beds warm.", tone: "warn" },
  flood: { text: "The swollen pond spills into the lowlands — puddles everywhere! Ducks, geese & pigs are delighted.", tone: "warn" },
  brushfire: { text: "Hot dry haze over the meadow — watch the dry grass for embers. Keep ditches & sprinklers wet!", tone: "warn" },
  rainbow: { text: "A rainbow arches over Hearth Meadow — everything glows!", tone: "success" },
};

/**
 * Plan for a storm epoch: whether it loosens a single post, and when.
 * At most ONE post per storm, so a storm never wrecks a whole pen.
 */
function stormDamagePlan(seed: number, changedAt: number, durationMs: number): number | null {
  if (hash01(seed, Math.floor(changedAt / 1000), 0x57f0) >= 0.4) return null;
  const frac = 0.25 + 0.5 * hash01(seed, Math.floor(changedAt / 1000), 0x57f1);
  return changedAt + durationMs * frac;
}

function loosenOneFencePost(state: FarmState, nowMs: number): boolean {
  const unlocked = new Set(state.unlockedParcels);
  const pen: number[] = [];
  const any: number[] = [];
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i];
    if (!unlocked.has(t.parcelId)) continue;
    const s = t.structure;
    if (!s || s.type !== "fence") continue;
    // Cozy rule: never more than one loose post on the farm at a time.
    if (s.damaged) return false;
    any.push(i);
    // Prefer posts that actually guard a pen so the storm is meaningful.
    const bordersPen = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dz]) => {
      const n = getTile(state, t.x + dx, t.z + dz);
      return !!n && n.enclosureId !== null;
    });
    if (bordersPen) pen.push(i);
  }
  // Only a sizeable fence network gets loosened — a lone decorative post is left alone.
  if (any.length < 4) return false;
  const pool = pen.length > 0 ? pen : any;
  const idx = pool[Math.floor(hash01(state.seed, Math.floor(nowMs / 1000), 0x57f2) * pool.length)];
  const tile = state.tiles[idx];
  if (!tile.structure) return false;
  tile.structure.damaged = true;
  pushFarmEvent(state, "A gust of wind loosened a fence post!", "warn", nowMs, "storm-fence");
  return true;
}

/**
 * Advances the day/night clock and the deterministic weather timeline.
 * Weather epochs are keyed on `state.seed` + epoch start time, so offline
 * catch-up replays the same sky the player would have seen live.
 */
export function advanceClockAndWeather(
  state: FarmState,
  dtSeconds: number,
  nowMs: number
): { rainOccurred: boolean; stormDamagedFence: boolean } {
  const c = state.clock;
  const dt = Math.max(0, dtSeconds);
  let rainOccurred = false;
  let stormDamagedFence = false;

  // --- Day / night ---
  let t = c.timeOfDay + dt / DAY_LENGTH_SECONDS;
  if (!Number.isFinite(t)) t = 0.5;
  let dayRolled = false;
  while (t >= 1) {
    t -= 1;
    c.dayCount += 1;
    advanceSeasonDay(state, nowMs);
    dayRolled = true;
  }
  c.timeOfDay = t;
  if (dayRolled || !isAlmanacFresh(c)) {
    const before = { dry: !!c.drySpell, frost: !!c.gustyFrost };
    refreshAlmanac(state);
    if (dayRolled && c.drySpell && !before.dry) {
      pushFarmEvent(state, "A warm dry spell settles in — ditches & hedgerows keep beds from parching.", "info", nowMs, "dryspell");
    } else if (dayRolled && c.gustyFrost && !before.frost) {
      pushFarmEvent(state, "Gusty frost on the wind today — hedgerows shelter the beds behind them.", "info", nowMs, "gustyfrost");
    }
  }

  // --- Weather transitions ---
  let guard = 0;
  while (nowMs - c.weatherChangedAt >= c.weatherDurationMs && guard++ < 128) {
    const prevEnd = c.weatherChangedAt + c.weatherDurationMs;
    // If we are hopelessly behind (e.g. a very long absence), jump to now.
    const changedAt = nowMs - prevEnd > MAX_WEATHER_MS ? nowMs : prevEnd;
    const previous = c.weather;
    c.weather = c.nextWeather;
    c.weatherChangedAt = changedAt;
    c.weatherDurationMs = weatherDurationFor(state.seed, changedAt);
    const nextAt = changedAt + c.weatherDurationMs;
    c.nextWeather = pickWeather(state.seed, nextAt, c.weather, weatherContextFor(state, nextAt, nowMs));
    if (c.weather !== previous) {
      if (isRainy(c.weather)) rainOccurred = true;
      const a = WEATHER_ANNOUNCE[c.weather] ?? WEATHER_ANNOUNCE.sunny;
      pushFarmEvent(state, a.text, a.tone, nowMs, "weather");
    }
  }

  // --- Organic storm damage (rare, at most one post per storm) ---
  if (c.weather === "storm") {
    const trigger = stormDamagePlan(state.seed, c.weatherChangedAt, c.weatherDurationMs);
    const prevNow = nowMs - dt * 1000;
    if (trigger !== null && prevNow < trigger && nowMs >= trigger) {
      stormDamagedFence = loosenOneFencePost(state, nowMs);
    }
  }

  // --- Smooth wind / rain ramps ---
  const target = WEATHER_TARGETS[c.weather] ?? WEATHER_TARGETS.sunny;
  const k = 1 - Math.exp(-dt / 8);
  const gust =
    Math.sin(nowMs / 2300 + (state.seed % 97)) * 0.06 + Math.sin(nowMs / 5100 + 1.7) * 0.04;
  const windTarget = clamp(target.wind + gust * (c.weather === "sunny" ? 0.6 : 1), 0, 1);
  c.windStrength = clamp(c.windStrength + (windTarget - c.windStrength) * k, 0, 1);
  c.rainIntensity = clamp(c.rainIntensity + (target.rain - c.rainIntensity) * k, 0, 1);
  if (c.rainIntensity < 0.002) c.rainIntensity = 0;

  // --- Lightning pulses during storms ---
  c.lightningFlash = clamp(c.lightningFlash * Math.exp(-dt * 5), 0, 1);
  if (c.lightningFlash < 0.01) c.lightningFlash = 0;
  if (c.weather === "storm" && dt > 0 && dt < 5) {
    const roll = hash01(state.seed, Math.floor(nowMs / 100), 0x11a5);
    if (roll < 0.11 * dt) c.lightningFlash = 1;
  }

  return { rainOccurred, stormDamagedFence };
}


/* ------------------------------------------------------------------ */
/* SimFarm 5-day Almanac, prevailing wind & gentle seasonal hazards    */
/* ------------------------------------------------------------------ */

export const FORECAST_DAYS = 5;

/** Seasonal almanac weather odds (fog in misty seasons, blizzards in winter, brushfire haze in summer). */
const SEASON_WEATHER_WEIGHTS: Record<Season, Array<[WeatherType, number]>> = {
  spring: [["sunny", 0.36], ["breezy", 0.18], ["rain", 0.24], ["storm", 0.1], ["fog", 0.12]],
  summer: [["sunny", 0.54], ["breezy", 0.13], ["rain", 0.14], ["storm", 0.1], ["fog", 0.03], ["brushfire", 0.06]],
  autumn: [["sunny", 0.28], ["breezy", 0.3], ["rain", 0.22], ["storm", 0.08], ["fog", 0.12]],
  winter: [["sunny", 0.32], ["breezy", 0.28], ["rain", 0.1], ["storm", 0.06], ["fog", 0.06], ["blizzard", 0.18]],
};

function forecastNote(weather: WeatherType, drySpell: boolean, gustyFrost: boolean, brushfireRisk = false, floodRisk = false): string {
  if (drySpell) return brushfireRisk ? "Dry spell & ember risk — keep ditches & sprinklers wet" : "Dry spell — irrigation ditches keep beds moist";
  if (gustyFrost) return "Gusty frost — hedgerows shelter the beds";
  switch (weather) {
    case "sunny":
      return "Warm sunshine for growing";
    case "breezy":
      return "Soft breeze over the fields";
    case "rain":
      return "Gentle rain waters the crops";
    case "fog":
      return "Morning meadow fog — soil stays damp, frogs sing";
    case "blizzard":
      return "Blizzard — conservatories, lanterns & hedgerows shelter beds";
    case "flood":
      return "Lowland flooding — puddles leave fertile silt behind";
    case "brushfire":
      return "Brushfire haze — douse embers from the pond";
    case "rainbow":
      return "Rainbow skies after the rain";
    default:
      return floodRisk ? "Heavy storm — lowlands may flood" : "Storm — animals head for shelter";
  }
}

/** Base almanac weather draw for a day (no carry-over from yesterday). */
function baseForecastWeather(seed: number, day: number, season: Season): WeatherType {
  return weightedPick(SEASON_WEATHER_WEIGHTS[season], hash01(seed, day, 0xa1a7));
}

/** The season `offset` days after a clock at (season, dayInSeason). */
export function seasonAfterDays(season: Season, dayInSeason: number, offset: number): Season {
  const idx = Math.max(0, SEASON_ORDER.indexOf(season));
  const d = Math.max(0, dayInSeason - 1) + Math.max(0, offset);
  return SEASON_ORDER[(idx + Math.floor(d / DAYS_PER_SEASON)) % SEASON_ORDER.length];
}

/** Deterministic almanac entry for absolute in-game day `day` in `season`. */
export function forecastForDay(seed: number, day: number, season: Season, dayOffset = 0): ForecastDay {
  let weather = baseForecastWeather(seed, day, season);
  // Yesterday's sky carries over: storms flood the lowlands, rain clears to rainbows.
  const yesterday = baseForecastWeather(seed, day - 1, season);
  const carry = hash01(seed, day, 0xca77);
  if (yesterday === "storm" && season !== "winter" && weather !== "storm" && carry < 0.35) weather = "flood";
  else if ((yesterday === "rain" || yesterday === "storm") && weather === "sunny" && carry < 0.7) weather = "rainbow";
  const hazard = hash01(seed, day, 0xd5e1);
  const drySpell = season === "summer" && weather === "sunny" && hazard < 0.6;
  const gustyFrost =
    (season === "autumn" && weather === "breezy" && hazard < 0.65) ||
    (season === "winter" && (weather === "breezy" || weather === "sunny") && hazard < 0.55);
  const brushfireRisk = season === "summer" && (weather === "brushfire" || (drySpell && hash01(seed, day, 0xb0f1) < 0.45));
  const floodRisk = weather === "flood" || (weather === "storm" && season !== "winter" && hash01(seed, day, 0xf10d) < 0.5);
  const out: ForecastDay = { dayOffset, season, weather, note: forecastNote(weather, drySpell, gustyFrost, brushfireRisk, floodRisk) };
  if (drySpell) out.drySpell = true;
  if (gustyFrost) out.gustyFrost = true;
  if (brushfireRisk) out.brushfireRisk = true;
  if (floodRisk) out.floodRisk = true;
  return out;
}

/** Deterministic 5-day almanac starting today, keyed on the farm seed and day count. */
export function buildWeatherForecast(seed: number, dayCount: number, season: Season, dayInSeason: number): ForecastDay[] {
  const out: ForecastDay[] = [];
  for (let i = 0; i < FORECAST_DAYS; i++) {
    out.push(forecastForDay(seed, dayCount + i, seasonAfterDays(season, dayInSeason, i), i));
  }
  return out;
}

/** True when the stored almanac still describes today (right length, season & wind). */
export function isAlmanacFresh(c: WorldClock): boolean {
  const f = c.weatherForecast;
  return Array.isArray(f) && f.length === FORECAST_DAYS && f[0]?.season === (c.season ?? "spring") && !!c.windDirection;
}

/** Recompute the almanac, prevailing wind and today's gentle hazards. Idempotent. */
export function refreshAlmanac(state: FarmState): void {
  const c = state.clock;
  if (!c) return;
  ensureSeasonClock(c);
  const season = c.season ?? "spring";
  const dayCount = Number.isFinite(c.dayCount) ? c.dayCount : 1;
  c.weatherForecast = buildWeatherForecast(state.seed ?? 0, dayCount, season, c.dayInSeason ?? 1);
  c.windDirection = SEASONAL_WIND_DIRECTION[season] as WindDirection;
  const today = c.weatherForecast[0];
  c.drySpell = !!today?.drySpell;
  c.gustyFrost = !!today?.gustyFrost;
}
