import type { ActionResult, AnimalSpecies, WeatherType } from "@/lib/types";

type EffectName = NonNullable<ActionResult["sound"]>;
type AnimalVoice = Extract<
  EffectName,
  "cow" | "sheep" | "chicken" | "duck" | "pig" | "goat" | "horse" | "goose" | "dog" | "cat"
>;
type Bus = "sfx" | "ambient";

/** Soft celebration motifs layered on toasts (birth, crew recovery, thrill cleared). */
export type CelebrateKind = "birth" | "recover" | "clear";

/**
 * Pasture mood fed from the sim every second or so: shares (0..1) of awake livestock that are
 * unhappy, miserable, or standing in a packed pen. Drives softer, sadder chatter — never an alarm.
 */
export interface HerdMood {
  unhappyShare: number;
  miserableShare: number;
  packedShare: number;
}

interface ToneOpts {
  pan?: number;
  attack?: number;
  bus?: Bus;
  /** Random detune spread in cents, so repeated effects don't sound machine-stamped. */
  detune?: number;
}

interface NoiseOpts {
  pan?: number;
  attack?: number;
  bus?: Bus;
  q?: number;
}

/** Cozy overall loudness: the bus compressor catches crew bursts before they clip. */
const MASTER_LEVEL = 0.82;
/** Background music playlist (served from /public/music), shuffled and looped under the meadow bed. */
const MUSIC_TRACKS = [
  "/music/whispering-willows.m4a",
  "/music/hand-to-hand.m4a",
  "/music/big-belly.m4a",
  "/music/reptilian-moves.m4a",
] as const;
/** Music sits under the ambience and effects — present, never loud. */
const MUSIC_LEVEL = 0.3;
/** Quiet breath between tracks so the playlist feels unhurried. */
const MUSIC_GAP_MS = 2500;
const SFX_LEVEL = 0.92;
const AMBIENT_LEVEL = 1;

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
const HERD_VOICES: readonly AnimalSpecies[] = [
  "cow",
  "sheep",
  "chicken",
  "duck",
  "pig",
  "goat",
  "horse",
  "goose",
];

/** Mixkit free SFX previews (bundled under /public/sfx/animals). */
const ANIMAL_SAMPLE_URL: Record<AnimalVoice, string> = {
  cow: "/sfx/animals/cow.mp3",
  sheep: "/sfx/animals/sheep.mp3",
  chicken: "/sfx/animals/chicken.mp3",
  duck: "/sfx/animals/duck.mp3",
  pig: "/sfx/animals/pig.mp3",
  goat: "/sfx/animals/goat.mp3",
  horse: "/sfx/animals/horse.mp3",
  goose: "/sfx/animals/goose.mp3",
  dog: "/sfx/animals/dog.mp3",
  cat: "/sfx/animals/cat.mp3",
};

/** Minimum seconds between two plays of the same effect (crew bursts stay musical, not machine-gun). */
const EFFECT_GAP: Partial<Record<EffectName, number>> = {
  till: 0.09,
  plant: 0.07,
  water: 0.12,
  harvest: 0.11,
  coin: 0.08,
  spray: 0.2,
  fence: 0.08,
  gate: 0.3,
  bell: 0.4,
  event: 1.5,
  expand: 0.6,
  error: 0.25,
};
const DEFAULT_EFFECT_GAP = 0.35;
/** At most this many effects may start inside one ~0.5s window. */
const EFFECT_BURST_LIMIT = 7;

function audioCtor(): (new () => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const legacy = window as Window & { webkitAudioContext?: new () => AudioContext };
  return window.AudioContext ?? legacy.webkitAudioContext ?? null;
}

/** True once the page has seen a real user gesture (or when the browser can't tell us). */
function hasUserGesture(): boolean {
  if (typeof navigator === "undefined") return false;
  const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  return activation ? activation.hasBeenActive : true;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function rand(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}

function fillPink(data: Float32Array): void {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < data.length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    data[i] = Math.max(-1, Math.min(1, pink * 0.11));
  }
}

/** Brown-ish noise: a deep, soft body for heavy rain and distant thunder. */
function fillBrown(data: Float32Array): void {
  let last = 0;
  for (let i = 0; i < data.length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = Math.max(-1, Math.min(1, last * 3.2));
  }
}

function dayAmount(timeOfDay: number): number {
  const t = ((timeOfDay % 1) + 1) % 1;
  if (t < 0.18 || t > 0.9) return 0;
  if (t < 0.28) return (t - 0.18) / 0.1;
  if (t > 0.78) return Math.max(0, (0.9 - t) / 0.12);
  return 1;
}

/** 0..1 bump around sunrise, when the birds sing loudest. */
function dawnAmount(timeOfDay: number): number {
  const t = ((timeOfDay % 1) + 1) % 1;
  if (t < 0.2 || t > 0.36) return 0;
  return t < 0.26 ? (t - 0.2) / 0.06 : (0.36 - t) / 0.1;
}

/**
 * Procedural meadow bed and tiny farm effects.
 * Silent during SSR, when the browser has no AudioContext, and until a real user gesture.
 */
export class FarmSoundscape {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambientBus: GainNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeSwell: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rainBodyGain: GainNode | null = null;
  private loopSources: AudioScheduledSourceNode[] = [];
  private burstBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;
  private muted = false;
  private disposed = false;
  private unlocked = false;
  private scheduled = false;
  private nextBird = 0;
  private nextCricket = 0;
  private nextOwl = 0;
  private nextThunder = 0;
  private nextDrip = 0;
  private nextHazard = 0;
  private nextHerd = 0;
  private nextUnease = 0;
  private lastUneaseMotif = -1e9;
  private lastCelebrate = -1e9;
  private festiveUntil = 0;
  private nextFestiveChime = 0;
  private lastWeather: WeatherType | null = null;
  private pending: { weather: WeatherType; timeOfDay: number; windStrength: number } | null = null;
  private herd: Partial<Record<AnimalSpecies, number>> = {};
  private pets: Partial<Record<"dog" | "cat", number>> = {};
  private unease = 0;
  private uneaseTarget = 0;
  private queuedEffect: EffectName | null = null;
  private readonly lastEffectAt = new Map<EffectName, number>();
  private recentEffectStarts: number[] = [];
  private readonly sampleBuffers = new Map<AnimalVoice, AudioBuffer>();
  private samplesLoading: Promise<void> | null = null;
  private music: HTMLAudioElement | null = null;
  private musicOrder: string[] = [];
  private musicIndex = -1;
  private musicFailures = 0;
  private musicTimer: ReturnType<typeof setTimeout> | null = null;

  /** Call from a real user gesture. Before the first gesture this is a no-op (no autoplay). */
  unlock(): void {
    if (this.disposed || !hasUserGesture()) return;
    const ctx = this.ensure();
    if (!ctx) return;
    this.unlocked = true;
    this.resumeContext();
    void this.prefetchSamples();
    this.startMusic();
    if (this.pending) this.applyAmbient(this.pending.weather, this.pending.timeOfDay, this.pending.windStrength);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.queuedEffect = null;
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, this.ctx.currentTime, 0.08);
    if (this.music) {
      if (muted) this.music.pause();
      else if (this.music.src) void this.music.play().catch(() => undefined);
    }
    if (this.pending) this.applyAmbient(this.pending.weather, this.pending.timeOfDay, this.pending.windStrength);
  }

  isMuted(): boolean {
    return this.muted;
  }

  updateAmbient(weather: WeatherType, timeOfDay: number, windStrength: number): void {
    this.pending = { weather, timeOfDay, windStrength };
    if (!this.ctx || !this.unlocked) return;
    this.applyAmbient(weather, timeOfDay, windStrength);
  }

  /** Pasture chatter from awake livestock + dog/cat companions (napping ones stay quiet). */
  updateHerd(
    animals: ReadonlyArray<{ species: AnimalSpecies; state?: string }>,
    companions: ReadonlyArray<{ species: "dog" | "cat"; state?: string }> = []
  ): void {
    const next: Partial<Record<AnimalSpecies, number>> = {};
    for (const animal of animals) {
      if (animal.state === "napping") continue;
      next[animal.species] = (next[animal.species] ?? 0) + 1;
    }
    this.herd = next;
    const pets: Partial<Record<"dog" | "cat", number>> = {};
    for (const companion of companions) {
      if (companion.state === "napping") continue;
      pets[companion.species] = (pets[companion.species] ?? 0) + 1;
    }
    this.pets = pets;
  }

  /** Soft herd mood: unhappy / miserable / packed shares nudge chatter quieter and sadder. */
  setHerdMood(mood: HerdMood): void {
    this.uneaseTarget = clamp01(
      clamp01(mood.unhappyShare) * 0.5 + clamp01(mood.miserableShare) * 1.0 + clamp01(mood.packedShare) * 0.6
    );
  }

  playEffect(sound: EffectName): void {
    if (this.muted || this.disposed || !hasUserGesture()) return;
    const ctx = this.ensure();
    if (!ctx) return;
    this.unlocked = true;
    if (ctx.state !== "running") {
      this.queuedEffect = sound;
      this.resumeContext();
      return;
    }
    this.queuedEffect = null;
    if (!this.admitEffect(sound, ctx.currentTime)) return;
    this.dispatchEffect(sound);
  }

  /** Little music-box motif for births, crew recovering on payday, and thrills that pass. */
  playCelebrate(kind: CelebrateKind): void {
    if (!this.canPlay() || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCelebrate < 2.5) return;
    this.lastCelebrate = now;
    switch (kind) {
      case "birth": {
        // Rising music-box arpeggio with a warm root underneath.
        this.tone(261.63, 1.1, "sine", 0.012, 0, undefined, { attack: 0.06 });
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          const pan = -0.3 + i * 0.2;
          this.tone(freq, 0.55, "triangle", 0.016, i * 0.1, undefined, { pan, detune: 4 });
          this.tone(freq * 2, 0.3, "sine", 0.0035, i * 0.1 + 0.02, undefined, { pan });
        });
        this.tone(1318.51, 0.8, "sine", 0.006, 0.46, undefined, { attack: 0.03 });
        break;
      }
      case "recover": {
        // A relieved "phew": IV → I, soft and low.
        [349.23, 440].forEach((freq) => this.tone(freq, 0.55, "sine", 0.012, 0, undefined, { attack: 0.05 }));
        [392, 523.25, 659.25].forEach((freq) =>
          this.tone(freq, 0.85, "triangle", 0.011, 0.24, undefined, { attack: 0.04 })
        );
        this.tone(1046.5, 0.4, "sine", 0.004, 0.3);
        break;
      }
      case "clear": {
        // Exhale after a thrill: a gently resolving fifth and a single high sparkle.
        this.tone(587.33, 0.4, "triangle", 0.013, 0, undefined, { pan: -0.15 });
        this.tone(440, 0.75, "sine", 0.012, 0.16, undefined, { attack: 0.04 });
        this.tone(659.25, 0.75, "triangle", 0.01, 0.18, undefined, { attack: 0.04, pan: 0.15 });
        this.tone(1318.51, 0.35, "sine", 0.0045, 0.3);
        break;
      }
    }
  }

  /** A rare, soft sigh for sad herd news (crowding loss, hungry neglect). Never an alarm. */
  playUnease(): void {
    if (!this.canPlay() || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastUneaseMotif < 18) return;
    this.lastUneaseMotif = now;
    this.uneaseMotif(0.9);
  }

  /** Thrill world event starting (pest raid / fox scare / crow flock): low, curious, a touch tense. */
  playThrill(): void {
    if (!this.canPlay()) return;
    this.tone(98, 0.22, "sine", 0.03, 0, 64);
    this.tone(98, 0.22, "sine", 0.022, 0.26, 62);
    this.tone(293.66, 0.5, "triangle", 0.012, 0.08, undefined, { attack: 0.05 });
    this.tone(277.18, 0.6, "triangle", 0.011, 0.42, undefined, { attack: 0.05 });
    this.tone(349.23, 0.55, "sine", 0.008, 0.78, 329.63, { attack: 0.06 });
  }

  /**
   * Gentle two-note steam whistle. Used when a barge or train arrives,
   * and folded into the festive `"event"` fanfare.
   */
  playWhistle(): void {
    if (!this.canPlay()) return;
    this.whistle(0);
  }

  /**
   * Soft wood-and-parchment UI tick. No-ops while muted, disposed, or before the
   * meadow AudioContext has been unlocked by a user gesture.
   */
  playUiClick(kind: "tap" | "open" | "close" = "tap"): void {
    if (this.muted || this.disposed || !this.unlocked) return;
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== "running") return;
    if (kind === "open") {
      this.noiseBurst(0.11, 740, 0.01, "bandpass");
      this.tone(220, 0.16, "triangle", 0.018, 0, 360);
      this.tone(466, 0.1, "sine", 0.007, 0.045);
      return;
    }
    if (kind === "close") {
      this.noiseBurst(0.08, 420, 0.009, "lowpass");
      this.tone(310, 0.14, "triangle", 0.015, 0, 150);
      return;
    }
    this.noiseBurst(0.05, 480, 0.012, "bandpass");
    this.tone(186, 0.09, "triangle", 0.016, 0, 124);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const src of this.loopSources) {
      try {
        src.stop();
      } catch {
        // Source may already have stopped.
      }
    }
    this.loopSources = [];
    if (this.musicTimer) clearTimeout(this.musicTimer);
    this.musicTimer = null;
    if (this.music) {
      this.music.pause();
      this.music.removeAttribute("src");
      this.music.load();
      this.music = null;
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.ambientBus = null;
    this.breezeGain = null;
    this.breezeSwell = null;
    this.rainGain = null;
    this.rainBodyGain = null;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
  }

  private admitEffect(sound: EffectName, now: number): boolean {
    const gap = EFFECT_GAP[sound] ?? DEFAULT_EFFECT_GAP;
    const last = this.lastEffectAt.get(sound) ?? -1e9;
    if (now - last < gap) return false;
    this.recentEffectStarts = this.recentEffectStarts.filter((t) => now - t < 0.5);
    if (this.recentEffectStarts.length >= EFFECT_BURST_LIMIT) return false;
    this.recentEffectStarts.push(now);
    this.lastEffectAt.set(sound, now);
    return true;
  }

  private dispatchEffect(sound: EffectName): void {
    switch (sound) {
      case "till": {
        // Earthy spade thump + crumbly soil.
        this.tone(118, 0.2, "sine", 0.05, 0, 54, { detune: 30 });
        this.noiseBurst(0.18, 300, 0.04, "lowpass", 0, { attack: 0.006 });
        for (let i = 0; i < 3; i += 1) {
          this.noiseBurst(0.05, rand(700, 1300), 0.012, "bandpass", 0.06 + i * 0.045, { pan: rand(-0.4, 0.4), q: 1.4 });
        }
        break;
      }
      case "plant":
        // Soft seed "pop" into soil, a pat, and a tiny sprout sparkle.
        this.tone(420, 0.09, "sine", 0.03, 0, 780, { detune: 40 });
        this.noiseBurst(0.04, 2200, 0.008, "bandpass", 0.02, { q: 2 });
        this.noiseBurst(0.06, 380, 0.018, "lowpass", 0.09);
        this.tone(1046.5, 0.14, "triangle", 0.007, 0.08, undefined, { detune: 15 });
        break;
      case "water": {
        // Can pour, then upward-sliding droplets scattered across the stereo field.
        this.noiseBurst(0.34, 1250, 0.018, "bandpass", 0, { attack: 0.05, q: 0.8 });
        this.noiseBurst(0.26, 3600, 0.006, "highpass", 0.03, { attack: 0.04 });
        const drops = 3 + Math.floor(Math.random() * 2);
        for (let i = 0; i < drops; i += 1) {
          const f = rand(680, 1080);
          this.tone(f, 0.07, "sine", 0.016, 0.1 + i * rand(0.05, 0.09), f * 1.4, { pan: rand(-0.5, 0.5) });
        }
        break;
      }
      case "harvest": {
        // Leafy rustle + bright plucked arpeggio with an octave sparkle.
        this.noiseBurst(0.14, 1500, 0.012, "bandpass", 0, { q: 0.9 });
        [392, 493.88, 587.33, 783.99].forEach((freq, i) => {
          const pan = -0.25 + i * 0.17;
          this.tone(freq, 0.3, "triangle", 0.024, 0.02 + i * 0.055, undefined, { pan, detune: 6 });
          this.tone(freq * 2, 0.16, "sine", 0.0055, 0.03 + i * 0.055, undefined, { pan });
        });
        break;
      }
      case "coin": {
        // Two-step bell: E6 → A6 with a soft inharmonic shimmer.
        const bell = (freq: number, delay: number, gain: number) => {
          this.tone(freq, 0.5, "sine", gain, delay, undefined, { detune: 8, attack: 0.004 });
          this.tone(freq * 2.76, 0.18, "sine", gain * 0.18, delay, undefined, { attack: 0.003 });
        };
        bell(1318.51, 0, 0.026);
        bell(1760, 0.075, 0.022);
        this.noiseBurst(0.03, 5200, 0.006, "highpass", 0.075);
        break;
      }
      case "fence":
        // Wooden mallet knock-knock.
        this.tone(220, 0.08, "sine", 0.034, 0, 168, { detune: 25 });
        this.noiseBurst(0.045, 900, 0.02, "bandpass", 0, { q: 1.6 });
        this.tone(196, 0.09, "sine", 0.028, 0.11, 150, { detune: 25 });
        this.noiseBurst(0.045, 820, 0.016, "bandpass", 0.11, { q: 1.6 });
        break;
      case "gate":
        // Soft hinge creak, then a little iron latch click.
        this.tone(310, 0.28, "triangle", 0.009, 0, 460, { attack: 0.06 });
        this.noiseBurst(0.24, 700, 0.008, "bandpass", 0, { attack: 0.06, q: 3 });
        this.noiseBurst(0.03, 2400, 0.018, "bandpass", 0.27, { q: 2 });
        this.tone(1240, 0.05, "sine", 0.008, 0.27);
        break;
      case "spray":
        // Pump click, then a hiss that breathes in rather than snapping on.
        this.noiseBurst(0.03, 420, 0.016, "lowpass");
        this.noiseBurst(0.4, 3200, 0.013, "highpass", 0.03, { attack: 0.06 });
        this.noiseBurst(0.32, 5400, 0.006, "bandpass", 0.05, { attack: 0.05, q: 0.7 });
        break;
      case "bell":
        this.tone(784, 0.8, "sine", 0.034, 0, undefined, { attack: 0.004 });
        this.tone(1175, 0.5, "sine", 0.013, 0.01);
        this.tone(784 * 2.76, 0.22, "sine", 0.005, 0);
        break;
      case "cow":
      case "sheep":
      case "chicken":
      case "duck":
      case "pig":
      case "goat":
      case "horse":
      case "goose":
      case "dog":
      case "cat":
        void this.prefetchSamples().then(() => this.animalVoice(sound, 1.3, "sfx"));
        break;
      case "event":
        this.playFestiveEvent();
        break;
      case "expand":
        [261.63, 329.63, 392, 523.25].forEach((freq, i) => {
          this.tone(freq, 0.5, "triangle", 0.024, i * 0.07, undefined, { pan: -0.3 + i * 0.2 });
        });
        this.tone(1046.5, 0.4, "sine", 0.006, 0.3);
        break;
      case "error":
        // A gentle wooden "bonk", not a buzzer.
        this.tone(220, 0.14, "sine", 0.026, 0, 160);
        this.noiseBurst(0.06, 300, 0.014, "lowpass");
        break;
      default:
        break;
    }
  }

  /** Start the background playlist once audio is unlocked; routed through master so mute applies. */
  private startMusic(): void {
    if (this.music || this.disposed || !this.ctx || !this.master || typeof Audio === "undefined") return;
    const el = new Audio();
    el.preload = "auto";
    try {
      const source = this.ctx.createMediaElementSource(el);
      const gain = this.ctx.createGain();
      gain.gain.value = MUSIC_LEVEL;
      source.connect(gain);
      gain.connect(this.master);
    } catch {
      el.volume = MUSIC_LEVEL * MASTER_LEVEL;
    }
    el.addEventListener("ended", () => {
      this.musicFailures = 0;
      this.queueNextTrack(MUSIC_GAP_MS);
    });
    el.addEventListener("error", () => {
      // Skip a missing / undecodable file, but stop retrying if every track fails.
      this.musicFailures += 1;
      if (this.musicFailures < MUSIC_TRACKS.length) this.queueNextTrack(0);
    });
    this.music = el;
    this.queueNextTrack(0);
  }

  private queueNextTrack(delayMs: number): void {
    if (this.musicTimer) clearTimeout(this.musicTimer);
    this.musicTimer = setTimeout(() => {
      this.musicTimer = null;
      const el = this.music;
      if (!el || this.disposed) return;
      this.musicIndex += 1;
      if (this.musicIndex >= this.musicOrder.length) {
        // Reshuffle each lap, never repeating the track that just played.
        const last = this.musicOrder[this.musicOrder.length - 1];
        const order = [...MUSIC_TRACKS] as string[];
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        if (order.length > 1 && order[0] === last) [order[0], order[1]] = [order[1], order[0]];
        this.musicOrder = order;
        this.musicIndex = 0;
      }
      el.src = this.musicOrder[this.musicIndex];
      if (!this.muted) void el.play().catch(() => undefined);
    }, delayMs);
  }

  private ensure(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;
    const Ctor = audioCtor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 12;
      compressor.ratio.value = 3.5;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.25;
      compressor.connect(ctx.destination);
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : MASTER_LEVEL;
      master.connect(compressor);
      const sfxBus = ctx.createGain();
      sfxBus.gain.value = SFX_LEVEL;
      sfxBus.connect(master);
      const ambientBus = ctx.createGain();
      ambientBus.gain.value = AMBIENT_LEVEL;
      ambientBus.connect(master);

      const pink = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      fillPink(pink.getChannelData(0));
      const white = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const whiteData = white.getChannelData(0);
      for (let i = 0; i < whiteData.length; i += 1) whiteData[i] = Math.random() * 2 - 1;
      const brown = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      fillBrown(brown.getChannelData(0));
      this.burstBuffer = white;
      this.brownBuffer = brown;
      const loops: AudioScheduledSourceNode[] = [];

      // Soft wind: pink noise, lowpass that slowly breathes, gain that swells.
      const breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = "lowpass";
      breezeFilter.frequency.value = 760;
      breezeFilter.Q.value = 0.5;
      const breezeGain = ctx.createGain();
      breezeGain.gain.value = 0;
      const breezeSrc = ctx.createBufferSource();
      breezeSrc.buffer = pink;
      breezeSrc.loop = true;
      breezeSrc.connect(breezeFilter).connect(breezeGain).connect(ambientBus);
      breezeSrc.start();
      loops.push(breezeSrc);

      const filterLfo = ctx.createOscillator();
      filterLfo.frequency.value = 0.047;
      const filterDepth = ctx.createGain();
      filterDepth.gain.value = 260;
      filterLfo.connect(filterDepth).connect(breezeFilter.frequency);
      filterLfo.start();
      loops.push(filterLfo);

      const swellLfo = ctx.createOscillator();
      swellLfo.frequency.value = 0.083;
      const breezeSwell = ctx.createGain();
      breezeSwell.gain.value = 0;
      swellLfo.connect(breezeSwell).connect(breezeGain.gain);
      swellLfo.start();
      loops.push(swellLfo);

      // Rain hiss (light patter) — white noise through a soft bandpass.
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = "bandpass";
      rainFilter.frequency.value = 2400;
      rainFilter.Q.value = 0.6;
      const rainShelf = ctx.createBiquadFilter();
      rainShelf.type = "highshelf";
      rainShelf.frequency.value = 6000;
      rainShelf.gain.value = -8;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = white;
      rainSrc.loop = true;
      rainSrc.connect(rainFilter).connect(rainShelf).connect(rainGain).connect(ambientBus);
      rainSrc.start();
      loops.push(rainSrc);

      // Rain body (heavy rain / storm wash) — deep brown noise.
      const bodyFilter = ctx.createBiquadFilter();
      bodyFilter.type = "lowpass";
      bodyFilter.frequency.value = 520;
      bodyFilter.Q.value = 0.4;
      const rainBodyGain = ctx.createGain();
      rainBodyGain.gain.value = 0;
      const bodySrc = ctx.createBufferSource();
      bodySrc.buffer = brown;
      bodySrc.loop = true;
      bodySrc.connect(bodyFilter).connect(rainBodyGain).connect(ambientBus);
      bodySrc.start();
      loops.push(bodySrc);

      this.ctx = ctx;
      this.master = master;
      this.sfxBus = sfxBus;
      this.ambientBus = ambientBus;
      this.breezeGain = breezeGain;
      this.breezeSwell = breezeSwell;
      this.rainGain = rainGain;
      this.rainBodyGain = rainBodyGain;
      this.loopSources = loops;
      void this.prefetchSamples();
      return ctx;
    } catch {
      return null;
    }
  }

  private canPlay(): boolean {
    return Boolean(this.ctx && this.master && this.unlocked && !this.muted && !this.disposed && this.ctx.state === "running");
  }

  private busNode(bus: Bus | undefined): AudioNode | null {
    return (bus === "ambient" ? this.ambientBus : this.sfxBus) ?? this.master;
  }

  /** Routes a voice through an optional stereo panner. */
  private connectOut(node: AudioNode, bus: Bus | undefined, pan: number | undefined): void {
    const ctx = this.ctx;
    const out = this.busNode(bus);
    if (!ctx || !out) return;
    if (pan && typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner).connect(out);
      return;
    }
    node.connect(out);
  }

  private prefetchSamples(): Promise<void> {
    if (this.samplesLoading) return this.samplesLoading;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    this.samplesLoading = Promise.all(
      (Object.entries(ANIMAL_SAMPLE_URL) as Array<[AnimalVoice, string]>).map(async ([kind, url]) => {
        if (this.sampleBuffers.has(kind)) return;
        try {
          const response = await fetch(url);
          if (!response.ok) return;
          const bytes = await response.arrayBuffer();
          const decoded = await ctx.decodeAudioData(bytes.slice(0));
          this.sampleBuffers.set(kind, decoded);
        } catch {
          // Keep the procedural fallback voice for this animal.
        }
      })
    ).then(() => undefined);
    return this.samplesLoading;
  }

  private playSample(kind: AnimalVoice, volume: number, bus: Bus, rate: number, pan: number): boolean {
    const ctx = this.ctx;
    const buffer = this.sampleBuffers.get(kind);
    if (!ctx || !buffer || !this.canPlay()) return false;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const amp = ctx.createGain();
    const gain = Math.min(1.1, Math.max(0.15, 0.85 * volume));
    const start = ctx.currentTime;
    const maxDur = kind === "pig" || kind === "goose" ? 1.85 : kind === "cow" ? 2.6 : 2.2;
    const dur = Math.min(buffer.duration / rate, maxDur);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.025);
    amp.gain.setValueAtTime(gain, start + Math.max(0.08, dur - 0.3));
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(amp);
    this.connectOut(amp, bus, pan);
    src.start(start);
    src.stop(start + dur + 0.03);
    return true;
  }

  private resumeContext(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "running") {
      this.flushQueuedEffect();
      return;
    }
    if (!hasUserGesture()) return;
    void ctx.resume().then(() => this.flushQueuedEffect()).catch(() => undefined);
  }

  private flushQueuedEffect(): void {
    const sound = this.queuedEffect;
    if (!sound || !this.canPlay() || !this.ctx) return;
    this.queuedEffect = null;
    if (!this.admitEffect(sound, this.ctx.currentTime)) return;
    this.dispatchEffect(sound);
  }

  private applyAmbient(weather: WeatherType, timeOfDay: number, windStrength: number): void {
    const ctx = this.ctx;
    const breezeGain = this.breezeGain;
    const breezeSwell = this.breezeSwell;
    const rainGain = this.rainGain;
    const rainBodyGain = this.rainBodyGain;
    if (!ctx || !breezeGain || !breezeSwell || !rainGain || !rainBodyGain) return;

    // Ease herd mood so a single sad moment doesn't snap the pasture quiet.
    this.unease += (this.uneaseTarget - this.unease) * 0.004;

    const wind = clamp01(windStrength);
    const day = dayAmount(timeOfDay);
    const dawn = dawnAmount(timeOfDay);
    const storm = weather === "storm";
    const lightRain = weather === "rain";
    const raining = lightRain || storm;
    const fog = weather === "fog";
    const blizzard = weather === "blizzard";
    const flood = weather === "flood";
    const brushfire = weather === "brushfire";
    const rainbow = weather === "rainbow";
    const breeze = fog
      ? 0.01
      : blizzard
        ? 0.058
        : brushfire
          ? 0.02
          : flood
            ? 0.016
            : rainbow
              ? 0.014
              : 0.012 + wind * 0.034 + (storm ? 0.016 : weather === "breezy" ? 0.012 : 0);
    const breezeLevel = Math.min(0.065, breeze);
    const rain = storm ? 0.034 : lightRain ? 0.022 : flood ? 0.026 : blizzard ? 0.01 : 0;
    const rainBody = storm ? 0.05 : flood ? 0.032 : lightRain ? 0.014 : 0;
    const now = ctx.currentTime;
    breezeGain.gain.setTargetAtTime(this.muted ? 0 : breezeLevel, now, 0.6);
    breezeSwell.gain.setTargetAtTime(this.muted ? 0 : breezeLevel * (0.35 + wind * 0.25), now, 0.8);
    rainGain.gain.setTargetAtTime(this.muted ? 0 : rain, now, 0.6);
    rainBodyGain.gain.setTargetAtTime(this.muted ? 0 : rainBody, now, 0.8);

    if (!this.scheduled) {
      this.nextBird = now + 1.5;
      this.nextCricket = now + 1;
      this.nextOwl = now + 18;
      this.nextThunder = now + 4;
      this.nextDrip = now + 0.4;
      this.nextHerd = now + 1.1;
      this.nextUnease = now + 40;
      this.scheduled = true;
    }
    if (storm && this.lastWeather !== "storm") this.nextThunder = Math.min(this.nextThunder, now + 2.2);
    if (this.lastWeather !== weather) this.nextHazard = Math.min(this.nextHazard, now + 0.35);
    this.lastWeather = weather;

    if (!this.canPlay()) {
      this.resumeContext();
      return;
    }

    const moodSoften = 1 - this.unease * 0.3;

    // Day birds: louder and busier at dawn, hushed in heavy weather.
    const hushBirds = fog || blizzard || brushfire;
    if (!hushBirds && day > 0.35 && now >= this.nextBird) {
      this.birdSong((0.008 + day * 0.004 + dawn * 0.004) * moodSoften);
      const gap = storm ? 16 : lightRain ? 11 : rainbow ? 6.5 : 6.5 - dawn * 3.5;
      this.nextBird = now + gap + Math.random() * (storm ? 10 : 6);
    }
    // Night crickets (rain quiets them); a rare owl in the deep night.
    if (day < 0.55 && now >= this.nextCricket) {
      const hush = storm ? 0.35 : lightRain ? 0.6 : blizzard ? 0 : 1;
      if (hush > 0) this.cricket((1 - day) * 0.011 * hush);
      this.nextCricket = now + 0.9 + Math.random() * 2.2;
    }
    if (day < 0.08 && !storm && !blizzard && now >= this.nextOwl) {
      this.owl(0.011);
      this.nextOwl = now + 28 + Math.random() * 32;
    }

    const wet = raining || flood || blizzard;
    if (wet && now >= this.nextDrip) {
      const f = rand(820, 1500);
      this.tone(f, 0.035, "sine", storm || blizzard ? 0.009 : 0.007, 0, f * 1.25, { bus: "ambient", pan: rand(-0.8, 0.8) });
      this.nextDrip = now + (storm ? 0.08 : flood ? 0.22 : 0.16) + Math.random() * 0.22;
    }
    if ((fog || blizzard || flood || brushfire || rainbow) && now >= this.nextHazard) {
      if (fog) this.tone(210, 0.9, "sine", 0.006, 0, 140, { bus: "ambient", attack: 0.2 });
      if (blizzard) {
        this.tone(1480, 0.16, "sine", 0.007, 0, 980, { bus: "ambient" });
        this.noiseBurst(0.5, 2600, 0.009, "highpass", 0, { bus: "ambient", attack: 0.15, pan: rand(-0.6, 0.6) });
      }
      if (flood) this.tone(168, 0.55, "sine", 0.011, 0, 90, { bus: "ambient", attack: 0.08 });
      if (brushfire) {
        this.noiseBurst(0.16, 880, 0.016, "bandpass", 0, { bus: "ambient", pan: rand(-0.5, 0.5) });
        this.tone(92, 0.12, "triangle", 0.012, 0, undefined, { bus: "ambient" });
      }
      if (rainbow) {
        this.tone(523.25, 0.4, "sine", 0.008, 0, undefined, { bus: "ambient", attack: 0.04 });
        this.tone(659.25, 0.32, "triangle", 0.006, 0.12, undefined, { bus: "ambient" });
        this.tone(783.99, 0.3, "sine", 0.004, 0.24, undefined, { bus: "ambient" });
      }
      const gap = brushfire ? 0.85 : blizzard ? 2.4 : rainbow ? 5.5 : fog ? 7 : 3.2;
      this.nextHazard = now + gap + Math.random() * 2.4;
    }
    if (storm && now >= this.nextThunder) {
      this.thunder();
      this.nextThunder = now + 9 + Math.random() * 11;
    }
    if (now < this.festiveUntil && now >= this.nextFestiveChime) {
      this.tone(392, 0.42, "sine", 0.007, 0, undefined, { bus: "ambient" });
      this.tone(523.25, 0.32, "triangle", 0.005, 0.08, undefined, { bus: "ambient" });
      this.nextFestiveChime = now + 4.2 + Math.random() * 2.8;
    }

    // Weight dog/cat higher so porch pets aren't drowned out by the herd.
    const voices: AnimalVoice[] = [
      ...HERD_VOICES.filter((species) => (this.herd[species] ?? 0) > 0),
      ...((this.pets.dog ?? 0) > 0 ? (["dog", "dog"] as const) : []),
      ...((this.pets.cat ?? 0) > 0 ? (["cat", "cat", "cat"] as const) : []),
    ];
    // Pasture animals keep calling day and night (quieter at night, softer + sparser when the herd is unhappy).
    if (voices.length > 0 && !blizzard && now >= this.nextHerd) {
      const voice = voices[Math.floor(Math.random() * voices.length)]!;
      const night = day < 0.2 ? 0.72 : 1;
      const pet = voice === "cat" || voice === "dog";
      const petBoost = pet ? 1.2 : 1;
      const mood = pet ? 1 : 1 - this.unease * 0.4;
      this.animalVoice(voice, (storm || brushfire ? 0.9 : 1.1) * night * petBoost * mood, "ambient");
      const heads = voices.reduce((n, species) => {
        if (species === "dog" || species === "cat") return n + (this.pets[species] ?? 0);
        return n + (this.herd[species] ?? 0);
      }, 0);
      const gap = (storm ? 4.2 : heads >= 6 ? 1.8 : 2.6) * (1 + this.unease * 0.9);
      this.nextHerd = now + gap + Math.random() * 2.2;
    }

    // Rare soft unease motif when the herd has been unhappy or packed for a while.
    if (this.unease >= 0.4 && now >= this.nextUnease) {
      if (now - this.lastUneaseMotif >= 30) {
        this.lastUneaseMotif = now;
        this.uneaseMotif(0.6 + this.unease * 0.4);
      }
      this.nextUnease = now + 55 + Math.random() * 40 - this.unease * 15;
    }
  }

  /** Real Mixkit samples when loaded; otherwise a procedural fallback voice. */
  private animalVoice(kind: AnimalVoice, volume = 1, bus: Bus = "ambient"): void {
    const v = Math.max(0.3, Math.min(1.6, volume));
    const pet = kind === "dog" || kind === "cat";
    // Unhappy herds sound a little lower and droopier.
    const rate = (pet ? 1 : 1 - this.unease * 0.07) * rand(0.97, 1.03);
    const pan = bus === "ambient" ? rand(-0.55, 0.55) : rand(-0.15, 0.15);
    if (this.playSample(kind, v, bus, rate, pan)) return;
    const o: ToneOpts = { bus, pan };
    const n: NoiseOpts = { bus, pan };
    // Fallbacks share the same scale as before but run through the compressed bus.
    const s = 0.8 * v * rate;
    switch (kind) {
      case "cow":
        this.tone(260 * rate, 0.85, "sine", 0.2 * s, 0, 118 * rate, { ...o, attack: 0.05 });
        this.tone(260 * rate, 0.8, "triangle", 0.1 * s, 0.02, 122 * rate, o);
        this.tone(390 * rate, 0.55, "sine", 0.08 * s, 0.04, 180 * rate, o);
        this.noiseBurst(0.35, 320, 0.04 * s, "lowpass", 0.08, n);
        break;
      case "sheep":
        this.tone(420, 0.16, "triangle", 0.14 * s, 0, 520, o);
        this.tone(500, 0.2, "sine", 0.1 * s, 0.09, 320, o);
        this.tone(360, 0.14, "triangle", 0.07 * s, 0.2, 280, o);
        this.noiseBurst(0.12, 980, 0.03 * s, "bandpass", 0.04, n);
        break;
      case "chicken":
        this.tone(980, 0.07, "sine", 0.12 * s, 0, undefined, o);
        this.tone(740, 0.08, "triangle", 0.1 * s, 0.05, undefined, o);
        this.tone(1120, 0.06, "sine", 0.08 * s, 0.11, undefined, o);
        this.tone(820, 0.06, "sine", 0.06 * s, 0.17, undefined, o);
        break;
      case "duck":
        this.tone(560, 0.16, "triangle", 0.14 * s, 0, 300, o);
        this.tone(510, 0.14, "sine", 0.1 * s, 0.11, 260, o);
        this.noiseBurst(0.1, 720, 0.04 * s, "bandpass", 0.03, n);
        break;
      case "pig":
        this.tone(180, 0.18, "triangle", 0.14 * s, 0, 120, o);
        this.tone(140, 0.26, "sine", 0.12 * s, 0.1, 90, o);
        this.noiseBurst(0.14, 280, 0.06 * s, "lowpass", 0.04, n);
        break;
      case "goat":
        this.tone(450, 0.1, "triangle", 0.12 * s, 0, 600, o);
        this.tone(540, 0.14, "sine", 0.1 * s, 0.08, 360, o);
        this.tone(360, 0.16, "triangle", 0.08 * s, 0.18, 250, o);
        break;
      case "horse":
        this.tone(230, 0.16, "sine", 0.12 * s, 0, 170, o);
        this.tone(280, 0.22, "triangle", 0.1 * s, 0.12, 200, o);
        this.noiseBurst(0.1, 540, 0.04 * s, "bandpass", 0.05, n);
        break;
      case "goose":
        this.tone(600, 0.14, "triangle", 0.14 * s, 0, 380, o);
        this.tone(440, 0.18, "sine", 0.1 * s, 0.09, 290, o);
        this.tone(560, 0.1, "triangle", 0.08 * s, 0.2, undefined, o);
        break;
      case "dog":
        this.tone(340, 0.14, "triangle", 0.16 * s, 0, 150, o);
        this.noiseBurst(0.12, 520, 0.07 * s, "bandpass", 0, n);
        this.tone(290, 0.16, "triangle", 0.14 * s, 0.13, 130, o);
        this.noiseBurst(0.11, 430, 0.06 * s, "bandpass", 0.13, n);
        break;
      case "cat":
        this.tone(500, 0.28, "sine", 0.1 * s, 0, 820, o);
        this.tone(760, 0.36, "triangle", 0.08 * s, 0.12, 400, o);
        this.tone(360, 0.42, "sine", 0.06 * s, 0.28, 230, o);
        break;
    }
  }

  /** Warm hearth fanfare for seasonal celebrations and transit arrivals. */
  private playFestiveEvent(): void {
    this.tone(196, 1.2, "sine", 0.016, 0, 164, { attack: 0.05 });
    this.tone(294, 1.05, "triangle", 0.011, 0.05, undefined, { attack: 0.05 });
    const festive = [392, 493.88, 587.33, 659.25, 783.99];
    festive.forEach((freq, i) => {
      const pan = -0.35 + i * 0.17;
      this.tone(freq, 0.72, "triangle", 0.018, i * 0.11, undefined, { pan, detune: 5 });
      this.tone(freq * 2, 0.26, "sine", 0.005, i * 0.11 + 0.04, undefined, { pan });
    });
    this.whistle(0.62);
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.festiveUntil = now + 22;
      this.nextFestiveChime = now + 1.4;
    }
  }

  private whistle(delay: number): void {
    this.tone(740, 0.22, "sine", 0.013, delay, 880, { attack: 0.04 });
    this.tone(988, 0.3, "triangle", 0.008, delay + 0.16, 740, { attack: 0.04 });
  }

  /** Soft descending minor sigh — sad, never alarming. */
  private uneaseMotif(scale: number): void {
    const g = 0.011 * scale;
    const o: ToneOpts = { bus: "ambient", attack: 0.12 };
    this.tone(329.63, 0.9, "sine", g, 0, undefined, o);
    this.tone(293.66, 0.9, "sine", g * 0.9, 0.55, undefined, o);
    this.tone(261.63, 1.4, "triangle", g * 0.8, 1.1, 246.94, o);
    this.tone(130.81, 2.2, "sine", g * 0.6, 0.2, undefined, { bus: "ambient", attack: 0.4 });
  }

  /** Three songbird phrases: a two-note call, a quick trill, and a sliding warble. */
  private birdSong(gain: number): void {
    const pan = rand(-0.75, 0.75);
    const o: ToneOpts = { bus: "ambient", pan };
    const pick = () => PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)] ?? 659.25;
    const roll = Math.random();
    if (roll < 0.45) {
      const a = pick();
      const b = pick();
      this.tone(a, 0.11, "sine", gain, 0, b, o);
      this.tone(b, 0.16, "sine", gain * 0.8, 0.1, undefined, o);
      return;
    }
    if (roll < 0.75) {
      const base = pick() * 1.5;
      const notes = 4 + Math.floor(Math.random() * 3);
      for (let i = 0; i < notes; i += 1) {
        this.tone(base * (1 + i * 0.03), 0.04, "sine", gain * (0.9 - i * 0.08), i * 0.055, base * 1.12, o);
      }
      return;
    }
    const start = pick();
    this.tone(start, 0.26, "sine", gain * 0.9, 0, start * 1.5, o);
    this.tone(start * 1.5, 0.18, "sine", gain * 0.7, 0.24, start * 1.2, o);
  }

  private cricket(gain: number): void {
    if (gain <= 0.0002) return;
    const pan = rand(-0.8, 0.8);
    const base = 3200 + Math.random() * 500;
    const pulses = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < pulses; i += 1) {
      this.tone(base + (i % 2) * 140, 0.028, "sine", gain, i * 0.048, undefined, { bus: "ambient", pan, attack: 0.006 });
    }
  }

  private owl(gain: number): void {
    const o: ToneOpts = { bus: "ambient", pan: rand(-0.7, 0.7), attack: 0.05 };
    this.tone(392, 0.32, "sine", gain, 0, 360, o);
    this.tone(370, 0.5, "sine", gain * 0.85, 0.5, 330, o);
  }

  private thunder(): void {
    const close = Math.random() < 0.3;
    const pan = rand(-0.6, 0.6);
    if (close) this.noiseBurst(0.2, 1100, 0.01, "bandpass", 0, { bus: "ambient", pan, q: 0.6 });
    const delay = close ? 0.08 : 0.3;
    this.brownSwell(3.2, 160, close ? 0.11 : 0.08, delay, pan);
    this.tone(52, 2, "sine", 0.026, delay, 34, { bus: "ambient", attack: 0.25 });
  }

  /** Long, slow-attack rumble from the brown-noise buffer. */
  private brownSwell(dur: number, cutoff: number, gain: number, delay: number, pan: number): void {
    const ctx = this.ctx;
    const buffer = this.brownBuffer;
    if (!ctx || !buffer || !this.canPlay()) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    const amp = ctx.createGain();
    const start = ctx.currentTime + delay;
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.35);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter).connect(amp);
    this.connectOut(amp, "ambient", pan);
    src.start(start, Math.random() * Math.max(0, buffer.duration - dur));
    src.stop(start + dur + 0.05);
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    gain: number,
    delay = 0,
    slideTo?: number,
    opts: ToneOpts = {}
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.canPlay()) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    if (opts.detune) osc.detune.value = rand(-opts.detune, opts.detune);
    osc.frequency.setValueAtTime(Math.max(40, freq), start);
    if (slideTo && slideTo > 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), start + dur);
    }
    const attack = Math.min(opts.attack ?? 0.012, dur * 0.5);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), start + Math.max(0.003, attack));
    amp.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.03, dur));
    osc.connect(amp);
    this.connectOut(amp, opts.bus, opts.pan);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  }

  private noiseBurst(
    dur: number,
    filterFreq: number,
    gain: number,
    type: BiquadFilterType,
    delay = 0,
    opts: NoiseOpts = {}
  ): void {
    const ctx = this.ctx;
    const buffer = this.burstBuffer;
    if (!ctx || !this.master || !buffer || !this.canPlay()) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    if (opts.q) filter.Q.value = opts.q;
    const amp = ctx.createGain();
    const start = ctx.currentTime + delay;
    const g = Math.max(0.0001, gain);
    const span = Math.max(0.04, dur);
    if (opts.attack && opts.attack > 0) {
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.exponentialRampToValueAtTime(g, start + Math.min(opts.attack, span * 0.6));
    } else {
      amp.gain.setValueAtTime(g, start);
    }
    amp.gain.exponentialRampToValueAtTime(0.0001, start + span);
    src.connect(filter).connect(amp);
    this.connectOut(amp, opts.bus, opts.pan);
    // Random offset keeps repeated bursts from sounding identical.
    src.start(start, Math.random() * Math.max(0, buffer.duration - span - 0.05));
    src.stop(start + dur + 0.02);
  }
}
