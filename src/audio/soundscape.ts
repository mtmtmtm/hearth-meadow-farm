import type { ActionResult, AnimalSpecies, WeatherType } from "@/lib/types";

type EffectName = NonNullable<ActionResult["sound"]>;
type AnimalVoice = Extract<
  EffectName,
  "cow" | "sheep" | "chicken" | "duck" | "pig" | "goat" | "horse" | "goose" | "dog" | "cat"
>;

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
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

function audioCtor(): (new () => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const legacy = window as Window & { webkitAudioContext?: new () => AudioContext };
  return window.AudioContext ?? legacy.webkitAudioContext ?? null;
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

function dayAmount(timeOfDay: number): number {
  const t = ((timeOfDay % 1) + 1) % 1;
  if (t < 0.18 || t > 0.9) return 0;
  if (t < 0.28) return (t - 0.18) / 0.1;
  if (t > 0.78) return Math.max(0, (0.9 - t) / 0.12);
  return 1;
}

/**
 * Procedural meadow bed and tiny farm effects.
 * Silent during SSR and when the browser has no AudioContext.
 */
export class FarmSoundscape {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private breezeGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private breezeSrc: AudioBufferSourceNode | null = null;
  private rainSrc: AudioBufferSourceNode | null = null;
  private burstBuffer: AudioBuffer | null = null;
  private muted = false;
  private disposed = false;
  private unlocked = false;
  private scheduled = false;
  private nextBird = 0;
  private nextCricket = 0;
  private nextThunder = 0;
  private nextDrip = 0;
  private nextHazard = 0;
  private nextHerd = 0;
  private festiveUntil = 0;
  private nextFestiveChime = 0;
  private lastWeather: WeatherType | null = null;
  private pending: { weather: WeatherType; timeOfDay: number; windStrength: number } | null = null;
  private herd: Partial<Record<AnimalSpecies, number>> = {};

  unlock(): void {
    if (this.disposed) return;
    const ctx = this.ensure();
    if (!ctx) return;
    this.unlocked = true;
    if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
    if (this.pending) this.applyAmbient(this.pending.weather, this.pending.timeOfDay, this.pending.windStrength);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.08);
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

  /** Soft pasture chatter from animals currently on the farm. */
  updateHerd(animals: ReadonlyArray<{ species: AnimalSpecies }>): void {
    const next: Partial<Record<AnimalSpecies, number>> = {};
    for (const animal of animals) next[animal.species] = (next[animal.species] ?? 0) + 1;
    this.herd = next;
  }

  playEffect(sound: EffectName): void {
    if (!this.canPlay()) return;
    switch (sound) {
      case "till":
        this.noiseBurst(0.14, 180, 0.045, "lowpass");
        this.tone(96, 0.18, "sine", 0.04, 0, 58);
        break;
      case "plant":
        this.tone(640, 0.09, "sine", 0.035, 0, 920);
        this.tone(780, 0.07, "triangle", 0.018, 0.045);
        break;
      case "water":
        this.noiseBurst(0.2, 1600, 0.02, "bandpass");
        for (let i = 0; i < 4; i += 1) {
          this.tone(540 + Math.random() * 360, 0.07, "sine", 0.022, i * 0.042, 760);
        }
        break;
      case "harvest":
        [392, 493.88, 587.33].forEach((freq, i) => {
          this.tone(freq, 0.24, "triangle", 0.03, i * 0.028, freq * 0.72);
        });
        break;
      case "coin":
        this.tone(880, 0.42, "sine", 0.035);
        this.tone(1318.5, 0.32, "triangle", 0.016, 0.012);
        this.tone(1760, 0.22, "sine", 0.01, 0.02);
        break;
      case "fence":
        this.noiseBurst(0.07, 420, 0.04, "bandpass");
        this.tone(186, 0.09, "triangle", 0.03, 0, 140);
        break;
      case "gate":
        this.noiseBurst(0.16, 360, 0.028, "bandpass");
        this.tone(240, 0.28, "triangle", 0.03, 0, 150);
        break;
      case "spray":
        this.noiseBurst(0.28, 2400, 0.018, "highpass");
        this.noiseBurst(0.22, 1800, 0.016, "bandpass");
        break;
      case "bell":
        this.tone(784, 0.7, "sine", 0.04);
        this.tone(1175, 0.48, "sine", 0.016, 0.01);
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
        this.animalVoice(sound, 1);
        break;
      case "event":
        this.playFestiveEvent();
        break;
      case "expand":
        [261.63, 329.63, 392, 523.25].forEach((freq, i) => {
          this.tone(freq, 0.48, "triangle", 0.028, i * 0.07);
        });
        break;
      case "error":
        this.tone(148, 0.12, "sine", 0.03, 0, 110);
        this.noiseBurst(0.08, 280, 0.02, "lowpass");
        break;
      default:
        break;
    }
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
    try {
      this.breezeSrc?.stop();
    } catch {
      // Source may already have stopped.
    }
    try {
      this.rainSrc?.stop();
    } catch {
      // Source may already have stopped.
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.breezeGain = null;
    this.rainGain = null;
    this.breezeSrc = null;
    this.rainSrc = null;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
  }

  private ensure(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;
    const Ctor = audioCtor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 1;
      master.connect(ctx.destination);

      const pink = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      fillPink(pink.getChannelData(0));
      const white = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const whiteData = white.getChannelData(0);
      for (let i = 0; i < whiteData.length; i += 1) whiteData[i] = Math.random() * 2 - 1;
      this.burstBuffer = white;

      const breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = "lowpass";
      breezeFilter.frequency.value = 780;
      breezeFilter.Q.value = 0.4;
      const breezeGain = ctx.createGain();
      breezeGain.gain.value = 0;
      const breezeSrc = ctx.createBufferSource();
      breezeSrc.buffer = pink;
      breezeSrc.loop = true;
      breezeSrc.connect(breezeFilter).connect(breezeGain).connect(master);
      breezeSrc.start();

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = "bandpass";
      rainFilter.frequency.value = 1900;
      rainFilter.Q.value = 0.7;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = white;
      rainSrc.loop = true;
      rainSrc.connect(rainFilter).connect(rainGain).connect(master);
      rainSrc.start();

      this.ctx = ctx;
      this.master = master;
      this.breezeGain = breezeGain;
      this.rainGain = rainGain;
      this.breezeSrc = breezeSrc;
      this.rainSrc = rainSrc;
      return ctx;
    } catch {
      return null;
    }
  }

  private canPlay(): boolean {
    return Boolean(this.ctx && this.master && this.unlocked && !this.muted && !this.disposed && this.ctx.state === "running");
  }

  private applyAmbient(weather: WeatherType, timeOfDay: number, windStrength: number): void {
    const ctx = this.ctx;
    const breezeGain = this.breezeGain;
    const rainGain = this.rainGain;
    if (!ctx || !breezeGain || !rainGain) return;

    const wind = Math.min(1, Math.max(0, windStrength));
    const day = dayAmount(timeOfDay);
    const storm = weather === "storm";
    const raining = weather === "rain" || storm;
    const fog = weather === "fog";
    const blizzard = weather === "blizzard";
    const flood = weather === "flood";
    const brushfire = weather === "brushfire";
    const rainbow = weather === "rainbow";
    const breeze = fog
      ? 0.01
      : blizzard
        ? 0.062
        : brushfire
          ? 0.02
          : flood
            ? 0.016
            : rainbow
              ? 0.014
              : 0.012 + wind * 0.038 + (storm ? 0.018 : weather === "breezy" ? 0.012 : 0);
    const rain = storm ? 0.04 : weather === "rain" ? 0.026 : flood ? 0.032 : blizzard ? 0.014 : 0;
    const now = ctx.currentTime;
    breezeGain.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.07, breeze), now, 0.45);
    rainGain.gain.setTargetAtTime(this.muted ? 0 : rain, now, 0.4);

    if (!this.scheduled) {
      this.nextBird = now + 1.5;
      this.nextCricket = now + 1;
      this.nextThunder = now + 4;
      this.nextDrip = now + 0.4;
      this.nextHerd = now + 2.4;
      this.scheduled = true;
    }
    if (storm && this.lastWeather !== "storm") this.nextThunder = Math.min(this.nextThunder, now + 2.2);
    if (this.lastWeather !== weather) this.nextHazard = Math.min(this.nextHazard, now + 0.35);
    this.lastWeather = weather;

    if (!this.canPlay()) return;

    const hushBirds = fog || blizzard || brushfire;
    if (!hushBirds && day > 0.35 && now >= this.nextBird) {
      this.chirp(0.02 + day * 0.012);
      const gap = storm ? 10 : weather === "rain" ? 6.5 : rainbow ? 4.2 : 3.4;
      this.nextBird = now + gap + Math.random() * 5;
    }
    if (day < 0.55 && now >= this.nextCricket) {
      this.cricket((1 - day) * 0.012);
      this.nextCricket = now + 1.1 + Math.random() * 2.4;
    }
    const wet = raining || flood || blizzard;
    if (wet && now >= this.nextDrip) {
      this.tone(860 + Math.random() * 520, 0.035, "sine", storm || blizzard ? 0.012 : 0.008);
      this.nextDrip = now + (storm ? 0.08 : flood ? 0.22 : 0.16) + Math.random() * 0.22;
    }
    if ((fog || blizzard || flood || brushfire || rainbow) && now >= this.nextHazard) {
      if (fog) this.tone(210, 0.9, "sine", 0.006, 0, 140);
      if (blizzard) {
        this.tone(1480, 0.16, "sine", 0.008, 0, 980);
        this.noiseBurst(0.35, 2600, 0.01, "highpass");
      }
      if (flood) this.tone(168, 0.55, "sine", 0.012, 0, 90);
      if (brushfire) {
        this.noiseBurst(0.16, 880, 0.018, "bandpass");
        this.tone(92, 0.12, "triangle", 0.014);
      }
      if (rainbow) {
        this.tone(523.25, 0.36, "sine", 0.008);
        this.tone(659.25, 0.28, "triangle", 0.006, 0.12);
      }
      const gap = brushfire ? 0.85 : blizzard ? 2.4 : rainbow ? 5.5 : fog ? 7 : 3.2;
      this.nextHazard = now + gap + Math.random() * 2.4;
    }
    if (storm && now >= this.nextThunder) {
      this.tone(54, 1.5, "sine", 0.03, 0, 34);
      this.noiseBurst(1.3, 110, 0.02, "lowpass");
      this.nextThunder = now + 9 + Math.random() * 11;
    }
    if (this.canPlay() && now < this.festiveUntil && now >= this.nextFestiveChime) {
      this.tone(392, 0.42, "sine", 0.007);
      this.tone(523.25, 0.32, "triangle", 0.005, 0.08);
      this.nextFestiveChime = now + 4.2 + Math.random() * 2.8;
    }

    const voices = HERD_VOICES.filter((species) => (this.herd[species] ?? 0) > 0);
    if (voices.length > 0 && day > 0.12 && !blizzard && now >= this.nextHerd) {
      const voice = voices[Math.floor(Math.random() * voices.length)]!;
      this.animalVoice(voice as AnimalVoice, storm || brushfire ? 0.42 : 0.58);
      const crowded = voices.reduce((n, species) => n + (this.herd[species] ?? 0), 0);
      const gap = storm ? 7.5 : crowded >= 6 ? 3.6 : 5.2;
      this.nextHerd = now + gap + Math.random() * 4.5;
    }
  }

  /** Recognizable meadow animal calls (moo, baa, cluck…). */
  private animalVoice(kind: AnimalVoice, volume = 1): void {
    const v = Math.max(0.2, Math.min(1.35, volume));
    switch (kind) {
      case "cow":
        // Long falling moo with a little nasal overtone.
        this.tone(235, 0.72, "sine", 0.07 * v, 0, 108);
        this.tone(235, 0.68, "triangle", 0.034 * v, 0.02, 112);
        this.tone(470, 0.42, "sine", 0.018 * v, 0.06, 190);
        this.noiseBurst(0.28, 240, 0.016 * v, "lowpass", 0.1);
        break;
      case "sheep":
        this.tone(390, 0.14, "triangle", 0.045 * v, 0, 470);
        this.tone(455, 0.18, "sine", 0.032 * v, 0.1, 310);
        this.noiseBurst(0.1, 900, 0.012 * v, "bandpass", 0.05);
        break;
      case "chicken":
        this.tone(920, 0.055, "sine", 0.034 * v);
        this.tone(700, 0.06, "triangle", 0.028 * v, 0.055);
        this.tone(1040, 0.05, "sine", 0.022 * v, 0.12);
        this.tone(780, 0.045, "sine", 0.016 * v, 0.18);
        break;
      case "duck":
        this.tone(540, 0.14, "triangle", 0.045 * v, 0, 320);
        this.tone(500, 0.12, "sine", 0.03 * v, 0.12, 280);
        this.noiseBurst(0.08, 700, 0.014 * v, "bandpass", 0.04);
        break;
      case "pig":
        this.tone(160, 0.16, "triangle", 0.05 * v, 0, 110);
        this.tone(128, 0.24, "sine", 0.036 * v, 0.1, 86);
        this.noiseBurst(0.12, 260, 0.028 * v, "lowpass", 0.05);
        break;
      case "goat":
        this.tone(420, 0.09, "triangle", 0.04 * v, 0, 560);
        this.tone(500, 0.12, "sine", 0.03 * v, 0.08, 360);
        this.tone(340, 0.14, "triangle", 0.022 * v, 0.18, 260);
        break;
      case "horse":
        this.tone(210, 0.14, "sine", 0.04 * v, 0, 160);
        this.tone(255, 0.2, "triangle", 0.028 * v, 0.12, 190);
        this.noiseBurst(0.08, 520, 0.016 * v, "bandpass", 0.06);
        break;
      case "goose":
        this.tone(560, 0.12, "triangle", 0.045 * v, 0, 380);
        this.tone(410, 0.16, "sine", 0.03 * v, 0.09, 290);
        this.tone(520, 0.08, "triangle", 0.02 * v, 0.2);
        break;
      case "dog":
        this.tone(320, 0.12, "triangle", 0.05 * v, 0, 150);
        this.noiseBurst(0.1, 480, 0.03 * v, "bandpass");
        this.tone(275, 0.14, "triangle", 0.042 * v, 0.14, 130);
        this.noiseBurst(0.09, 400, 0.024 * v, "bandpass", 0.14);
        break;
      case "cat":
        this.tone(460, 0.26, "sine", 0.034 * v, 0, 760);
        this.tone(720, 0.34, "triangle", 0.024 * v, 0.12, 380);
        this.tone(340, 0.4, "sine", 0.016 * v, 0.28, 220);
        break;
    }
  }

  /** Warm hearth fanfare for seasonal celebrations and transit arrivals. */
  private playFestiveEvent(): void {
    this.tone(196, 1.2, "sine", 0.018, 0, 164);
    this.tone(294, 1.05, "triangle", 0.012, 0.05);
    const festive = [392, 493.88, 587.33, 659.25, 783.99];
    festive.forEach((freq, i) => {
      this.tone(freq, 0.72, "triangle", 0.02, i * 0.11);
      this.tone(freq * 2, 0.26, "sine", 0.006, i * 0.11 + 0.04);
    });
    this.whistle(0.62);
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.festiveUntil = now + 22;
      this.nextFestiveChime = now + 1.4;
    }
  }

  private whistle(delay: number): void {
    this.tone(740, 0.22, "sine", 0.015, delay, 880);
    this.tone(988, 0.3, "triangle", 0.009, delay + 0.16, 740);
  }

  private chirp(gain: number): void {
    const a = PENTATONIC[Math.floor(Math.random() * (PENTATONIC.length - 1))] ?? 523;
    const b = PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)] ?? 659;
    this.tone(a, 0.11, "sine", gain, 0, b);
    this.tone(b, 0.16, "sine", gain * 0.8, 0.1);
  }

  private cricket(gain: number): void {
    for (let i = 0; i < 5; i += 1) {
      this.tone(3380 + (i % 2) * 160, 0.03, "sine", gain, i * 0.046);
    }
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    gain: number,
    delay = 0,
    slideTo?: number
  ): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || !this.canPlay()) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freq), start);
    if (slideTo && slideTo > 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), start + dur);
    }
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), start + Math.min(0.02, dur * 0.4));
    amp.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.03, dur));
    osc.connect(amp).connect(master);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  }

  private noiseBurst(dur: number, filterFreq: number, gain: number, type: BiquadFilterType, delay = 0): void {
    const ctx = this.ctx;
    const master = this.master;
    const buffer = this.burstBuffer;
    if (!ctx || !master || !buffer || !this.canPlay()) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const amp = ctx.createGain();
    const start = ctx.currentTime + delay;
    amp.gain.setValueAtTime(Math.max(0.0001, gain), start);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.04, dur));
    src.connect(filter).connect(amp).connect(master);
    src.start(start);
    src.stop(start + dur + 0.02);
  }
}
