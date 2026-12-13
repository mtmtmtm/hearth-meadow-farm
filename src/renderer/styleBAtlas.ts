import * as THREE from "three";
import { CROP_CATALOG, CULTIVAR_CATALOG, FISH_CATALOG } from "@/lib/catalog";
import type {
  AnimalProductId, AnimalSpecies, ArtisanProductId, CompanionSpecies, CropId, CultivarId, FarmerWorkKind, FishSpecies,
  HarvestItemId, PestType, Season, StructureType, TractorImplementId, WildlifeInstance, WildlifeSpecies,
} from "@/lib/types";

export const STYLE_B = {
  meadow: "#a0a54f", meadowDark: "#657a43", meadowLight: "#c3bc5c", grassEdge: "#50603a",
  path: "#cf9460", pathLight: "#edba78", bed: "#945a40", furrow: "#5e4031",
  earth: "#a26448", clay: "#bc7e52", base: "#68483d", stone: "#d3a66f",
  pond: "#6faaa0", deep: "#3b6e69", foam: "#d4d5a1",
  leaf: "#648740", shade: "#355137", shoot: "#aab74e", blossom: "#ef9d85",
  wood: "#ab7348", woodLight: "#d39b61", woodDark: "#704a35",
  red: "#b84b3d", brightRed: "#e9704d", wheat: "#e6a83a", cream: "#ffebbc",
  ink: "#49332b", cast: "#51362b", paper: "#ffe6b4",
} as const;

export const TAU = Math.PI * 2;

export function seededInk(seed: number) {
  let value = seed | 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) | 0;
    return (value >>> 0) / 4294967296;
  };
}

function artist(g: CanvasRenderingContext2D) {
  const p = STYLE_B;
  const path = (d: string | Path2D) => typeof d === "string" ? new Path2D(d) : d;

  function shape(d: string | Path2D, paint: string, shade: string | null = null, from = -55, to = 0, outline = 1.25) {
    const silhouette = path(d);
    if (outline) {
      g.lineWidth = outline * 2;
      g.strokeStyle = p.ink;
      g.stroke(silhouette);
    }
    if (shade) {
      const pigment = g.createLinearGradient(-12, from, 14, to);
      pigment.addColorStop(0, paint);
      pigment.addColorStop(1, shade);
      g.fillStyle = pigment;
    } else {
      g.fillStyle = paint;
    }
    g.fill(silhouette);
  }

  function line(d: string, paint: string, width = 1, alpha = 1) {
    g.globalAlpha = alpha;
    g.strokeStyle = paint;
    g.lineWidth = width;
    g.stroke(path(d));
    g.globalAlpha = 1;
  }

  function oval(x: number, y: number, rx: number, ry: number, paint: string, angle = 0, outline = 0) {
    const silhouette = new Path2D();
    silhouette.ellipse(x, y, rx, ry, angle, 0, TAU);
    shape(silhouette, paint, null, 0, 0, outline);
  }

  function leaf(x: number, y: number, length: number, angle: number, paint: string, vein: string = p.shoot, outline = .47) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    const w = length * .29;
    const lobe = new Path2D();
    lobe.moveTo(0, 0);
    lobe.bezierCurveTo(-w * 1.52, -length * .34, -w * .60, -length * .72, w * .17, -length);
    lobe.bezierCurveTo(w * .93, -length * .68, w * 1.40, -length * .29, 0, 0);
    shape(lobe, paint, null, -length, 3, outline);
    if (length > 7) line("M 0 -1 Q " + w * .28 + " " + -length * .5 + " " + w * .17 + " " + -length * .84, vein, .62, .71);
    g.restore();
  }

  function eye(x: number, y: number, size = 1, closed = false) {
    if (closed) {
      line("M" + (x - 2 * size) + " " + y + " q" + 2 * size + " " + 2 * size + " " + 4 * size + " 0", p.ink, size * .7);
      return;
    }
    oval(x, y, size * 1.42, size * 1.75, p.ink, -.08);
    oval(x - size * .32, y - size * .42, size * .31, size * .33, p.cream);
  }

  return { g, p, shape, line, oval, leaf, eye };
}

type Artist = ReturnType<typeof artist>;
export type GrowthStage = 0 | 1 | 2 | 3;
type FarmerWorkPose = `work_${FarmerWorkKind}`;
export type FarmerPose = "idle" | "walk" | "walk1" | "walk2" | "walkA" | "walkB" | "hoe" | "water" | "tend" | "work" | "riding" | FarmerWorkPose;
export type AnimalPose = "idle" | "walk1" | "walk2" | "nap" | "rooting" | "prancing" | "honking" | "splashing";
export type CompanionPose = "idle" | "walk" | "nap" | "active" | "hop";
export type CarryKind = "harvest_crop" | "harvest_fish" | "harvest_animal" | "harvest_flour" | "feed" | "wheat_to_mill";
export const WAREHOUSE_LANTERN = [47, -51] as const;
const LANTERN_SIZE = [43, 54, 7] as const;
const WAREHOUSE_SIZE = [176, 150, 5] as const;
export const WATER_TOWER_OUTLET = [39, -62] as const;
export const FISHING_BOOTH_LANTERN = [37, -59] as const;
export const WORKSHOP_FLUES = {
  preserves_kitchen: [50, -140],
  creamery: [4, -121],
  smokehouse: [21, -134],
} as const;
export const WINDMILL_HUB = 75;
export const WINDMILL_SPAN = 122;
/** Pixel rise from the sprinkler footing to the spinning brass head hub. */
export const SPRINKLER_HUB = 22;
export const SPRINKLER_SPAN = 48;
const STAND_LANTERN = [46, -52] as const;
const WORKSHOP_SIZES = {
  preserves_kitchen: [170, 156, 10],
  creamery: [168, 148, 10],
  smokehouse: [156, 152, 11],
  farm_stand: [148, 130, 10],
} as const;
export type WorkshopArt = Exclude<keyof typeof WORKSHOP_SIZES, "farm_stand">;
const DEFAULT_FARMER_ACCENT = "#B84B3D";
type Decoration = "wildflowers" | "grass" | "butterfly" | "firefly" | "glow" | "windmill_sails" | "sprinkler_arm"
  | "ripple" | "pond_surface" | "fish_shimmer" | "feed_ripple" | "mist" | "dew" | "flour_dust" | "hearth_smoke" | "workshop_steam" | "machine_sparkle"
  | "bee" | "petal" | "autumn_leaf" | "snow" | "frost_haze" | "fog_haze" | "snow_wisp"
  | "flood_pool" | "brush_flame" | "brush_smoke" | "brush_embers" | "splash";
type Status = AnimalProductId | "alert" | "heart" | "coin" | "zzz";

function hatch(a: Artist, x: number, y: number, count: number, spread = 2.6) {
  for (let i = 0; i < count; i++) {
    a.line("M" + (x + i * spread) + " " + (y + i % 3) + " l4 -5", a.p.ink, i % 3 === 0 ? .8 : .48, .52);
  }
  a.line("M" + (x + spread) + " " + (y - 4) + " l" + (count * spread - 4) + " 4", a.p.ink, .55, .34);
}



const CANOPY_PIGMENTS: Record<Season, readonly [light: string, mid: string, shade: string]> = {
  spring: ["#b4bd63", "#7a9956", "#435e3e"],
  summer: ["#9bac53", "#568347", STYLE_B.shade],
  autumn: [STYLE_B.wheat, "#bd793f", "#874c37"],
  winter: ["#d6d7ae", "#97a37c", "#516349"],
};

type TreeFruit = "apple_tree" | "peach_tree" | "cherry_tree";
type WildTreeForm = "stump" | "sapling" | "young" | "mature";

export function wildTreeForm(age = 1, dead = false): WildTreeForm {
  if (dead) return "stump";
  return age < .2 ? "sapling" : age < .55 ? "young" : "mature";
}

function paintTreeFruit(a: Artist, fruit: TreeFruit, x: number, y: number, i: number) {
  const { g, p, line, oval } = a;
  if (fruit === "cherry_tree") {
    g.save();
    g.translate(x, y + 4);
    g.scale(.64, .64);
    paintCherries(a);
    g.restore();
    return;
  }
  const r = 3.2 + (i % 3) * .6;
  line(`M${x} ${y - 2} l1 -4`, p.woodDark, .85);
  oval(x, y, r, r * .91, fruit === "peach_tree" ? "#E88B6A" : i % 3 === 0 ? p.brightRed : p.red, .17, .55);
  oval(x - 1, y - 1.4, 1.2, .68, p.blossom, -.5);
}

function paintTree(a: Artist, stage: GrowthStage, fruit: TreeFruit | null, variant: number, season: Season, bare = false) {
  const { g, p, shape, line, oval, leaf } = a;
  const cherryBlossom = fruit === "cherry_tree" && season === "spring";
  const [crownLight, crownMid, crownShade] = cherryBlossom
    ? ["#f0c0c3", "#cd8f9c", "#8c606f"] : CANOPY_PIGMENTS[season];
  shape('M-20 0 Q-8-5 -10-17 C-10-29 -5-53 -12-72 L-26-87 L-21-95 L-4-75 Q-1-65 0-65 Q8-76 16-87 L32-102 L35-95 L15-71 C10-52 11-32 10-16 Q12-6 23-1 Q14 2 5 0 Q0-4 -4-1 Q-10 2 -20 0Z',
    p.woodLight, p.woodDark, -101, 0, 1.5);
  shape('M-14-1 Q-4-8 -4-20 Q-3-43 1-62 L4-63 Q2-37 5-17 Q5-8 11-2 Q6-3 3-5 Q-1-2 -3-5 Q-8-2 -14-1Z', p.wood, null, 0, 0, 0);
  line('M-12-4 Q-5-10 -5-27 Q-5-47 -3-57 M1-49 Q5-41 2-25 M13-4 Q7-13 9-30 M14-74 Q18-84 26-89', p.woodDark, 1.25, .76);
  line('M-1-61 Q-7-72 -17-83 M4-33 Q4-18 6-11 M-7-25 Q-9-16 -8-11', p.pathLight, 1.2, .73);
  line('M-7-17 l10 -8 M-7-21 l10 -8 M-7-26 l9 -8 M-6-31 l9 -8 M-4-36 l7 -4', p.ink, .68, .58);

  if (season === "winter" || bare) {
    shape("M-11-66 Q-18-79-25-86 L-44-97 L-55-114 L-52-115 L-41-101 L-29-96 L-38-117 L-37-127 L-34-129 L-34-117 L-22-98 L-10-78Z",
      p.woodLight, p.woodDark, -125, -73, .83);
    shape("M-1-67 Q3-87 1-102 L-10-121 L-10-136 L-7-136 L-6-123 L4-110 L13-126 L12-142 L15-143 L17-126 L8-101 Q11-81 5-68Z",
      p.woodLight, p.wood, -139, -70, .83);
    shape("M11-70 Q18-85 31-95 L39-110 L39-123 L42-124 L44-110 L37-98 L51-104 L60-116 L63-116 L55-102 L34-91 Q24-83 18-72Z",
      p.woodLight, p.woodDark, -119, -76, .83);
    line("M-42-101 l-11-3 -9-8 M-34-117 l5-14 M-9-123 l-9-8 M15-135 l7-8 M42-113 l9-10 M53-104 l13-1 6-5 M23-86 l15 0 9-6",
      p.woodDark, 1.3, .92);
    if (season === "winter") {
      line("M-45-103 l12 6 M-30-96 l7 6 M3-108 l6-11 M37-100 l13-5 M-14-1 q6-4 11-2 M9-3 l7 2",
        p.cream, 1.6, .83);
    }
    if (fruit && stage === 3) {
      for (const [i, [x, y]] of [[-40, -95], [6, -113], [43, -98]].entries()) paintTreeFruit(a, fruit, x, y, i);
    }
    return;
  }

  const summer = season === "summer";
  const crown = summer
    ? "M-70-87 C-83-95-82-111-69-120 C-76-131-57-146-43-141 C-39-154-19-161-6-151 C6-163 30-159 38-147 C54-151 69-139 66-127 C82-123 87-103 73-94 C80-80 62-71 49-76 C44-64 22-62 11-72 C-1-61-17-64-26-73 C-38-65-58-69-60-81 Q-67-81-70-87Z"
    : "M-66-91 C-81-101-73-116-62-120 C-65-132-48-143-34-138 C-29-151-10-155 0-146 C13-157 31-149 35-141 C50-143 61-132 59-125 C75-123 79-107 68-98 C73-86 59-76 47-80 C39-69 23-66 13-74 C1-65-13-69-23-75 C-36-68-53-75-54-83 Q-63-82-66-91Z";
  shape(crown, crownMid, crownShade, -149, -68, 1.5);
  const clusters = [
    ['M-63-92 C-73-101 -64-122 -50-118 C-51-133 -37-141 -22-133 C-15-122 -26-108 -37-108 Q-40-88 -63-92Z', crownMid, crownShade],
    ['M-44-115 C-49-127 -31-143 -20-133 C-13-149 7-149 13-139 C29-144 35-135 31-124 C22-111 4-112 -5-116 C-15-106 -37-105 -44-115Z', crownLight, crownMid],
    ['M3-126 C9-141 28-143 38-136 C52-137 60-123 54-118 C69-119 73-107 62-99 C51-93 36-97 32-104 C17-101 4-109 3-126Z', crownMid, crownShade],
    ['M-18-105 C-31-113 -34-98 -34-92 C-37-78 -21-76 -14-81 C-2-73 14-76 18-86 C28-96 18-106 11-107 C2-115 -11-113 -18-105Z', crownMid, crownShade],
    ['M15-97 C23-113 36-111 44-102 C54-109 68-97 61-88 C55-82 47-84 42-83 C30-74 17-76 15-97Z', crownLight, crownMid]
  ];
  for (const [d, lit, shade] of clusters) shape(d, lit, shade, -140, -81, .65);
  g.save();
  g.clip(new Path2D(crown));
  const rand = seededInk(921 + variant * 383);
  for (let i = 0; i < (summer ? 62 : 42); i++) {
    const x = rand() * (summer ? 154 : 134) - (summer ? 77 : 67), y = rand() * 87 - 154, r = rand();
    leaf(x, y, 3 + r * 6, (r - .5) * 2.6, i % 3 === 0 ? crownShade : crownLight, crownMid, .25);
  }
  const fruits = [[-51,-112],[-31,-94],[-13,-121],[2,-94],[15,-132],[24,-107],[42,-115],[51,-94],[-1,-84]];
  if (fruit && stage === 3) {
    for (const [i, [x, y]] of fruits.entries()) paintTreeFruit(a, fruit, x, y, i);
  }
  const blossoms = [[-46,-128],[-37,-113],[-20,-100],[9,-113],[28,-124],[42,-99],[-52,-99],[9,-138]];
  for (const [x, y] of season === "spring" || (fruit && stage === 2 && season === "summer") ? blossoms : []) {
    if (cherryBlossom) {
      flower(a, x, y, 3.6, "#f6d7cd", "#cf7985", 5);
      flower(a, x + 6, y + 5, 2.1, "#ecacae", p.cream, 5);
      continue;
    }
    for (let i = 0; i < 5; i++) oval(x + 2.15 * Math.cos(i * TAU / 5), y + 1.8 * Math.sin(i * TAU / 5), 1.55, 1.23, p.blossom);
    oval(x, y, .92, .92, p.wheat);
  }
  g.restore();
}

function paintWildTree(a: Artist, form: WildTreeForm, season: Season, variant: number) {
  const { g, p, shape, line } = a;
  if (form === "stump") {
    shape("M-23 1 Q-11-3-12-11 L-14-25 Q-6-32 10-28 L14-24 L11-10 Q12-4 22-1 L13 1 L4-2 L-5 2 L-11-1Z",
      p.woodLight, p.woodDark, -30, 1, 1.2);
    shape("M-14-25 Q-8-31 3-30 Q12-30 14-24 Q12-20 4-20 Q-7-20-14-25Z", p.pathLight, p.woodLight, -29, -20, .74);
    line("M-9-25 Q-3-28 4-27 Q10-26 7-24 Q2-22-4-24 M-8-19 Q-6-9-9-5 M4-17 L5-8 M10-12 l3 8", p.woodDark, .9, .8);
    if (season === "winter") line("M-13-27 Q-7-31 3-31 M-18-1 l7-3", p.cream, 1.7, .8);
    return;
  }
  g.save();
  const size = form === "sapling" ? .43 : form === "young" ? .72 : 1;
  g.scale(size, size);
  paintTree(a, 3, null, variant, season, form === "sapling");
  g.restore();
}

const FARMER_SKIN = "#e9a064", FARMER_SKIN_SHADE = "#bd775d";
const FARMER_SHIRT = "#829c91", FARMER_DENIM = "#4b7180";
const FARMER_WALK_FRAMES = 12;
export const FARMER_WALK_CYCLE = .98;
export const FARMER_CARRY_ANCHOR = [27, 17] as const;

const FARMER_WORK_STANCE: Record<FarmerWorkKind, readonly [lean: number, crouch: number, leanMotion: number, crouchMotion: number]> = {
  till: [.015, 1, .21, 5],
  water: [.025, 0, .15, 2],
  plant: [.09, 2, .31, 9],
  harvest: [.045, 1, .31, 7],
  fish: [0, 0, .18, 3],
  build: [-.02, 0, .18, 4],
  spray: [.06, 0, .10, 2],
  feed: [.035, 0, .18, 3],
  bell: [-.035, 0, .11, 1],
  operate: [.08, 1, .09, 2],
};
const FARMER_WORK_BOUNDS: Record<FarmerWorkKind, readonly [width: number, height: number, bottom: number]> = {
  till: [152, 128, 17],
  water: [160, 112, 17],
  plant: [136, 108, 15],
  harvest: [142, 112, 19],
  fish: [188, 116, 17],
  build: [162, 124, 15],
  spray: [158, 108, 15],
  feed: [136, 108, 15],
  bell: [136, 108, 15],
  operate: [142, 108, 15],
};

function farmerWorkKind(pose: FarmerPose) {
  return pose.startsWith("work_") ? pose.slice(5) as FarmerWorkKind : null;
}

function farmerWorkPulse(phase: number, start: number, peak: number, end: number) {
  return THREE.MathUtils.smoothstep(phase, start, peak) * (1 - THREE.MathUtils.smoothstep(phase, peak, end));
}

export function farmerWorkStroke(kind: FarmerWorkKind, phase: number) {
  const pulse = (start: number, peak: number, end: number) => farmerWorkPulse(phase, start, peak, end);
  switch (kind) {
    case "till": return pulse(.28, .56, 1) - .7 * pulse(0, .27, .53);
    case "build": return pulse(.30, .55, 1) - .9 * pulse(0, .28, .51);
    case "water": return THREE.MathUtils.smoothstep(phase, 0, .42) * (1 - THREE.MathUtils.smoothstep(phase, .67, 1));
    case "plant": return pulse(0, .57, 1);
    case "harvest": return pulse(0, .44, .83);
    case "fish": return pulse(.29, .57, 1) - .7 * pulse(0, .28, .55);
    case "spray": return pulse(.12, .38, .58) + .84 * pulse(.51, .69, .94);
    case "feed": return pulse(.20, .53, 1) - .45 * pulse(0, .19, .47);
    case "bell": return Math.sin(TAU * 2 * phase) * Math.sin(Math.PI * phase);
    case "operate": return Math.sin(TAU * phase) * .64;
  }
}

function paintFarmerArm(a: Artist, shoulder: number, elbowX: number, elbowY: number, handX: number, handY: number, open = false) {
  const { p, line, oval } = a;
  const shoulderY = -42;
  const arm = `M${shoulder} ${shoulderY} Q${elbowX} ${elbowY} ${handX} ${handY}`;
  line(arm, p.ink, 8.6);
  line(arm, FARMER_SKIN_SHADE, 6.6);
  line(`M${shoulder + .35} ${shoulderY - .7} Q${elbowX + .4} ${elbowY - 1} ${handX} ${handY - 1}`, FARMER_SKIN, 4.7);
  const sleeve = `M${shoulder} ${shoulderY} Q${shoulder + (elbowX - shoulder) * .31} ${shoulderY + (elbowY - shoulderY) * .31} ${shoulder + (elbowX - shoulder) * .61} ${shoulderY + (elbowY - shoulderY) * .61}`;
  line(sleeve, p.ink, 12);
  line(sleeve, FARMER_SHIRT, 9.7);
  oval(handX, handY, open ? 5.3 : 3.8, open ? 2.8 : 3.25, FARMER_SKIN, open ? -.29 : 0, .72);
  line(`M${handX + .2} ${handY + 1.2} q2 .3 2.1 -1.6`, FARMER_SKIN_SHADE, .76);
}

function paintFarmer(a: Artist, pose: FarmerPose, accentColor: string, carrying = false, phase = 0) {
  const { g, p, shape, line, oval, eye } = a;
  const accent = new THREE.Color(accentColor);
  const scarfShade = "#" + accent.clone().multiplyScalar(.60).getHexString();
  const scarfLight = "#" + accent.lerp(new THREE.Color(p.cream), .28).getHexString();
  const skin = FARMER_SKIN, shade = FARMER_SKIN_SHADE;
  const work = farmerWorkKind(pose);
  const riding = pose === "riding";
  const walking = pose === "walk";
  const stroke = work ? farmerWorkStroke(work, phase) : 0;
  const [lean, crouch, leanMotion, crouchMotion] = work ? FARMER_WORK_STANCE[work] : [0, 0, 0, 0];
  const swing = walking ? Math.cos(phase * TAU) : 0;
  const hipY = -29 + (riding ? 16 : crouch + crouchMotion * stroke) - (walking && !carrying ? 1.6 * swing ** 2 : 0);
  const hipX = riding ? -3 : carrying ? 0 : (hipY + 29) * .26;
  const bend = riding ? .12 : work ? lean + leanMotion * stroke : walking && !carrying ? .085 + swing * .035 : 0;

  // Each boot travels back at constant speed through contact, then lifts to pass the other foot.
  for (const far of [true, false]) {
    const step = (phase + (far ? .5 : 0)) % 1;
    const contact = step < .5;
    const swingPhase = (step - .5) * 2;
    const sweep = contact ? 1 - 4 * step : -1 + 2 * THREE.MathUtils.smoothstep(swingPhase, 0, 1);
    const stance = far ? 4 : -8;
    const x = riding ? (far ? 15 : 7) : walking ? (far ? 2 : -3) + sweep * 8 : stance + (work ? (far ? 4 : -3) : 0);
    const y = riding ? (far ? -9 : -3) : (far ? -3 : 0) - (walking && !contact ? Math.sin(Math.PI * swingPhase) * 6.4 : 0);
    const hip = hipX + (far ? 4 : -7);
    const kneeX = riding ? x + 1 : hip * .35 + x * .65 + (walking && !contact ? 4 : 2);
    const kneeY = riding ? hipY - 1 : (hipY + y) * .5 - 1;
    shape(`M${hip - 5} ${hipY - 4} Q${kneeX - 5} ${kneeY} ${x - 4} ${y - 6}
      Q${x} ${y - 3} ${x + 5} ${y - 7} Q${kneeX + 5} ${kneeY} ${hip + 7} ${hipY - 3}Z`,
      far ? "#557683" : "#73939b", far ? "#394f58" : FARMER_DENIM, hipY - 7, y, .95);
    line(`M${hip + 2} ${hipY + 1} Q${kneeX + 2} ${kneeY} ${x + 1} ${y - 8}`, "#c3c9b0", .9, far ? .4 : .71);
    g.save();
    g.translate(x, y);
    shape("M-4-9 Q0-7 5-9 L5-5 Q10-5 11-1 Q9 1 1 1 L-5 0 Q-7-3-4-9Z",
      far ? "#8a624c" : "#af7954", "#65483b", -9, 1, 1.04);
    line("M-4-1 Q1 1 10-1 M4-5 l4 1", far ? "#ac8562" : "#dec391", .87, .84);
    g.restore();
  }

  g.save();
  g.translate(hipX, hipY);
  g.rotate(bend);
  g.translate(0, 29);

  if (!work) {
    if (riding) paintFarmerArm(a, 7, 14, -37, 17, -34);
    else if (carrying) paintFarmerArm(a, 7, 14, -32, 24, -23);
    else paintFarmerArm(a, 7, 10 + swing * 5, -31, 13 + swing * 8, -24 - swing * 2);
  }

  shape("M-13-46 Q-4-51 5-47 Q12-44 13-39 L10-31 Q7-27 9-23 Q-3-20-15-24 Q-17-30-18-38 Q-18-43-13-46Z",
    "#adbd9f", "#5d807d", -48, -22, 1.26);
  shape("M-15-44 L-10-45 L-7-37 Q0-39 6-37 L7-44 L10-41 L9-34 Q8-30 11-24 Q3-20-12-23 L-15-29 L-13-36Z",
    "#7496a1", "#395e6c", -43, -21, .79);
  shape("M-9-34 Q-3-33 3-35 L3-29 Q-3-26-8-29Z", scarfLight, scarfShade, -35, -27, .5);
  line("M-8-33 Q-2-32 2-33 M-11-26 Q-3-23 6-25", p.cream, .67, .75);
  oval(-9, -37.5, 1.35, 1.24, p.wheat, 0, .27);
  oval(6.3, -37.3, 1.22, 1.14, p.wheat, 0, .26);

  if (work) paintFarmerWork(a, work, phase, stroke);
  else if (riding) paintFarmerArm(a, -13, -4, -31, 15, -32);
  else if (carrying) paintFarmerArm(a, -13, -4, -21, 13, -22);
  else paintFarmerArm(a, -14, -17 - swing * 5, -32, -14 - swing * 9, -22 + swing * 2);

  const tail = walking ? swing * 1.7 - 1 : -Math.max(0, stroke) * 2.7;
  shape(`M-13-46 Q-4-49 7-47 L9-43 Q3-39-5-42 L${-11 + tail} -37 L${-12 + tail} -41
    L${-19 + tail} -39 L-15-44Z`, accentColor, scarfShade, -48, -38, .87);
  line("M-12-45 Q-3-42 6-45", scarfLight, 1.02, .92);
  oval(-11.5, -44.2, 2.5, 2.1, scarfLight, -.2, .53);

  g.save();
  g.translate(1, -47);
  g.rotate(-bend * .38 + (walking ? -.028 * swing : 0));
  shape("M-15-11 Q-17-21-7-25 Q4-29 12-21 Q15-18 14-12 Q19-12 18-8 L14-6 Q10 0 2 1 Q-7 1-12-5 Q-17-3-19-8 Q-20-12-15-11Z",
    "#f6bc81", shade, -26, 1, 1.14);
  shape("M-16-9 Q-19-19-12-23 Q-3-27 5-24 Q4-20-3-17 Q-4-11-10-9 L-12-12 Q-14-12-16-9Z",
    "#9b6549", "#644231", -24, -9, .72);
  oval(-15, -8.5, 2.2, 2.6, skin, -.24, .28);
  line("M5-15 q3-2 5 0", p.woodDark, 1);
  eye(8.5, -11.3, 1.38);
  oval(5, -5.9, 3.9, 1.85, p.blossom, -.2);
  line("M10-4 Q12-3 13-4.8", "#894a43", .89);

  shape("M-23-22 Q-22-26-14-27 Q-15-35-10-38 Q-3-42 7-39 Q11-37 13-29 Q22-30 28-27 Q33-24 26-21 "
    + "Q14-17-2-18 Q-15-17-23-19 Q-27-20-23-22Z", "#f3cb75", p.woodLight, -40, -17, 1.27);
  shape("M-14-30 Q-2-28 12-33 L14-28 Q0-24-14-26Z", accentColor, scarfShade, -33, -24, .48);
  line("M-23-21 Q-6-18 13-22 Q23-23 27-26 M-10-36 l-.8 4 M-6-38 l.4 5 M-2-38 l.6 4 M2-37 l.7 2",
    p.cream, .97, .76);
  shape("M8-31 Q9-37 16-38 Q15-33 8-31Z", p.shoot, p.leaf, -38, -31, .63);
  g.restore();
  g.restore();
}


function paintFarmerWork(a: Artist, kind: FarmerWorkKind, phase: number, stroke: number) {
  const { g, p, shape, line, oval, leaf } = a;
  const brassLight = "#f4cf77", brassShade = "#a8753f";
  const aqua = "#afe8d9";
  const arm = paintFarmerArm.bind(null, a);

  function inHand(x: number, y: number, angle: number, draw: () => void) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    draw();
    g.restore();
  }

  function shaft(path: string, width: number, light: string = p.woodLight) {
    line(path, p.ink, width + 1.9);
    line(path, light, width);
  }

  switch (kind) {
    case "till": {
      const x = 25 + 7 * stroke, y = -43 + 2 * stroke, angle = -.61 + .91 * stroke;
      inHand(x, y, angle, () => {
        shaft("M-23 0 Q3 -1 36 0", 3.2);
        line("M-20 -1 Q2 -2 32 -1", p.cream, .65, .68);
        shape("M32-1 L37-1 L38 5 Q36 10 30 13 L26 9 Q32 5 32-1Z", "#a4ada1", "#55615b", -3, 13, .9);
        line("M28 9 Q34 6 35 2", "#e1d9ae", .9);
      });
      arm(7, 13, -32, x, y);
      arm(-14, -3, -34, x - 13 * Math.cos(angle), y - 13 * Math.sin(angle));
      if (phase >= .5 && phase < .81) {
        const travel = (phase - .5) / .31;
        const tipX = x + Math.cos(angle) * 32, tipY = y + Math.sin(angle) * 32 + 8;
        for (let i = 0; i < 4; i++) {
          const dx = (i - 1) * (3 + 9 * travel);
          const lift = Math.sin(Math.PI * travel);
          oval(tipX + dx, tipY - (7 + i * 2.2) * lift, (2 - i * .28) * (1 - travel), .5 + lift,
            i % 2 ? p.earth : p.clay, i * .6);
        }
      }
      break;
    }
    case "water": {
      const x = 23 + 5 * stroke, y = -39 + 3 * stroke, angle = -.19 + .74 * stroke;
      inHand(x, y, angle, () => {
        shaft("M-8 2 C-13 -12 7 -13 8 1 M-9 4 C-22 -1 -23 14 -7 15", 2, brassLight);
        shape("M-12 3 Q-2-1 13 3 L13 18 Q2 23 -11 17Z M11 10 Q19 4 26-2 L29 2 L13 16Z",
          "#88aea0", p.deep, 0, 22, 1.1);
        oval(26.5, -.3, 3.4, 2.3, brassLight, -.5, .72);
        line("M-9 7 Q1 3 10 6 M-9 16 Q0 20 10 17 M-7 9 L-7 14", "#e0e8c6", 1.03);
      });
      arm(7, 13, -36, x + 5 * Math.sin(angle), y - 5 * Math.cos(angle));
      arm(-14, -8, -22, x - 15 * Math.cos(angle) - 8 * Math.sin(angle), y - 15 * Math.sin(angle) + 8 * Math.cos(angle));
      const spoutX = x + 28 * Math.cos(angle), spoutY = y + 28 * Math.sin(angle);
      if (stroke > .43) {
        const flow = THREE.MathUtils.smoothstep(stroke, .43, .88);
        for (let i = 0; i < 7; i++) {
          const fall = (phase * 2 + i / 7) % 1;
          const dx = 1 + fall * (10 + i % 3 * 2) * flow;
          const dy = 14 * fall ** 2;
          oval(spoutX + dx, spoutY + dy, .94 * flow, 2.1 * flow, i % 2 ? aqua : "#d8f4dd", -.55 + fall * .5);
        }
        line(`M${spoutX} ${spoutY} q${5 * flow} 1 ${9 * flow} ${7 * flow}`, aqua, 1.25, flow);
      }
      break;
    }
    case "plant": {
      shape("M-22-31 Q-15-34 -10-29 L-11-17 Q-18-13 -24-18Z", p.woodLight, p.wood, -32, -15, .8);
      line("M-22-28 Q-17-25 -11-28 M-22-23 Q-18-21 -12-23 M-22-19 L-14-19 M-19-27 L-20-19 M-15-27 L-16-18", p.woodDark, .73);
      oval(-17, -28, 1.2, .76, p.wheat, -.2);
      arm(-16, -23, -32, -18, -29);
      const x = 13 + stroke * 14, y = -34 + stroke * 13;
      arm(8, 16, -30, x, y, stroke > .72);
      const tuck = farmerWorkPulse(phase, .36, .59, .77);
      if (tuck > .1) {
        for (let i = 0; i < 3; i++) {
          oval(x + 3 + i * 2.8, y + 2 + tuck * (3 + i * 1.3), 1.3 * tuck, .94, i % 2 ? brassLight : p.wheat, -.28);
        }
      }
      break;
    }
    case "harvest": {
      const x = 17 + stroke * 16, y = -35 + stroke * 6;
      const pull = THREE.MathUtils.smoothstep(phase, .45, .78);
      const bunchX = 10 + stroke * 17 + pull * 3, bunchY = -26 + stroke * 10 - pull * 9;
      inHand(x, y, -.61 + stroke * .67, () => {
        shaft("M-5 0 L13 0", 3.7);
        shape("M10-2 C26-6 33 5 27 14 Q26 4 12 2Z", "#c2c7ac", "#687571", -4, 13, .92);
        line("M15-1 Q27-1 28 9", "#fff1ce", 1);
      });
      arm(9, 19, -32, x, y);
      arm(-15, -6, -22, bunchX, bunchY);
      if (phase >= .42) {
        shape(`M${bunchX + 1} ${bunchY - 1} q-2 -4 3 -6 q5 0 7 3 q3 4 -3 9Z`,
          p.brightRed, p.red, bunchY - 7, bunchY + 5, .67);
        leaf(bunchX + 5, bunchY - 6, 9, -.46, p.leaf);
        leaf(bunchX + 6, bunchY - 7, 7, .69, p.shoot);
      }
      break;
    }
    case "fish": {
      const x = 21 + stroke * 8, y = -38 + stroke * 3, angle = -.58 + stroke * .68;
      const tipX = x + 43 * Math.cos(angle) + 8 * Math.sin(angle);
      const tipY = y + 43 * Math.sin(angle) - 8 * Math.cos(angle);
      const cast = THREE.MathUtils.smoothstep(phase, .32, .66) * (1 - THREE.MathUtils.smoothstep(phase, .71, 1));
      const floatX = tipX + 3 + cast * 13, floatY = tipY + 12 + cast * 8;
      line(`M${tipX} ${tipY} Q${(tipX + floatX) * .5 + cast * 6} ${tipY + cast * 8} ${floatX} ${floatY}`, p.ink, .9, .81);
      oval(floatX, floatY, 1.8, 2.7, p.brightRed, .29, .58);
      const splash = farmerWorkPulse(phase, .56, .7, .86);
      if (splash > .05) {
        line(`M${floatX - 8 * splash} ${floatY + 3} q${9 * splash} 2 ${16 * splash} 0`, aqua, 1.35, splash);
        oval(floatX + 4, floatY - 9 * splash, .9 * splash, 1.9 * splash, aqua, .55);
      }
      inHand(x, y, angle, () => {
        shape("M-15-2 Q17-2 43-8 Q32-2 15 1 L-15 2Z", "#e1bc7b", p.woodDark, -9, 2, .72);
        shaft("M-16 0 L4 0", 3.4);
        oval(5, 3.4, 4.2, 3.6, brassShade, .22, .77);
        oval(5, 2.7, 2.15, 1.75, brassLight, .22);
      });
      arm(8, 15, -32, x, y);
      arm(-14, -5, -27, x - 12 * Math.cos(angle), y - 12 * Math.sin(angle));
      break;
    }
    case "build": {
      const x = 27 + stroke * 5, y = -51 + stroke * 17, angle = -.63 + stroke * 1.30;
      shape("M23-19 L48-20 L54-16 L52-10 L27-8 L21-12Z", p.woodLight, p.woodDark, -21, -8, .87);
      line("M23-18 L28-14 L53-16 M27-13 L27-9 M33-12 l14-1", p.woodDark, 1.04);
      line("M45-19 v-5 m-2 0 h4", p.ink, 1.45);
      inHand(x, y, angle, () => {
        shaft("M-9 0 L19 0", 3.7);
        shape("M15-10 Q21-12 26-9 L27 10 Q21 13 14 9Z", p.woodLight, p.woodDark, -12, 12, 1.08);
        shape("M14-10 L17-10 L17 10 L14 9Z M23-10 L27-8 L28 9 L24 11Z", brassLight, brassShade, -11, 11, .55);
        line("M20-7 L19 6 M22-5 L22 3", p.woodDark, .91);
      });
      arm(8, 24, -43 - (1 - stroke) * 4, x, y);
      arm(-14, -4, -23, 24, -18);
      if (stroke > .6) {
        line("M50-24 l7-5 M52-22 l8-1 M52-19 l6 2", brassLight, 1.5, stroke);
      }
      break;
    }
    case "spray": {
      const x = 19 + 2 * stroke, y = -31 - stroke * 3, angle = -.14 - stroke * .10;
      const pump = -19 + stroke * 10;
      inHand(x, y, angle, () => {
        shape("M-8-5 Q0-8 8-4 L9 13 Q7 20 -2 17 Q-9 16 -10 11Z", brassLight, brassShade, -7, 18, 1.05);
        shape("M-8 1 Q0-2 8 1 L8 7 Q1 10 -9 7Z", p.shoot, p.shade, 0, 8, .52);
        shaft("M-7-5 Q-2-10 24-8", 3.4, brassLight);
        shape("M21-10 L27-11 L29-7 L22-5Z", brassLight, brassShade, -11, -4, .67);
        shaft(`M-6-7 L${pump} -8`, 2.6, p.woodLight);
        line(`M${pump} -11 v6`, p.woodDark, 2.8);
      });
      arm(7, 12, -25, x, y + 2);
      arm(-14, -7, -34, x + pump * Math.cos(angle) + 8 * Math.sin(angle), y + pump * Math.sin(angle) - 8 * Math.cos(angle));
      const nozzleX = x + 27 * Math.cos(angle) + 8 * Math.sin(angle);
      const nozzleY = y + 27 * Math.sin(angle) - 8 * Math.cos(angle);
      const mist = Math.max(farmerWorkPulse(phase, .28, .47, .64), farmerWorkPulse(phase, .60, .78, .98));
      if (mist > .05) {
        for (let i = 0; i < 4; i++) {
          const drift = (phase * 2 + i / 4) % 1;
          oval(nozzleX + 5 + 18 * drift, nozzleY - 4 - 2 * drift + i * 2.9,
            (2.8 + 4 * drift) * mist, (1.8 + 2.7 * drift) * mist, i % 2 ? "#dbe8a870" : "#b8cf847d", -.23);
        }
        line(`M${nozzleX} ${nozzleY} q7 -3 12 -1`, "#e1efbc", .9, mist);
      }
      break;
    }
    case "feed": {
      const x = 14 + stroke * 23, y = -27 - stroke * 8;
      shape("M-23-25 L-12-25 Q-8-18-10-14 Q-19-10-26-16 Q-27-21-23-25Z", p.stone, p.wood, -25, -12, .87);
      line("M-24-23 Q-18-21-12-23 M-22-20 l-1 4", p.woodDark, 1);
      arm(8, 15, -31, x, y, stroke > .54);
      arm(-14, -20, -32, -19, -24);
      const toss = (phase - .47) / .53;
      if (toss >= 0 && toss < 1) {
        for (let i = 0; i < 6; i++) {
          const dx = toss * (12 + i * 2.4);
          const dy = -Math.sin(Math.PI * toss) * (6 + i * 1.5) + toss ** 2 * (18 + i);
          oval(34 + dx, -35 + dy + i * 1.15, 1.8 * (1 - toss * .75), 1.15, i % 2 ? brassLight : p.wheat, toss);
        }
      }
      break;
    }
    case "bell": {
      const lift = Math.sin(Math.PI * phase);
      const x = 33 + 5 * stroke, y = -34 - 28 * lift;
      arm(-14, -20, -29, -16, -23);
      inHand(x, y + 1, stroke * .57 - .15, () => {
        line("M0 -1 v4 M0 15 v5", p.ink, 2.5);
        oval(0, 19, 2.1, 2.3, brassShade, 0, .58);
        shape("M-4 1 Q0-2 4 1 Q7 4 7 10 Q8 13 11 15 Q11 19 0 18 Q-11 18 -11 15 Q-8 13 -7 9 Q-7 4 -4 1Z",
          brassLight, brassShade, 0, 18, .99);
        line("M-6 10 Q-5 3 -2 3 M-9 15 Q0 18 9 15", p.cream, 1.14);
      });
      arm(8, 26, -42 + 5 * stroke, x, y);
      const ring = Math.abs(stroke);
      const arcX = x + 13 + ring * 5;
      if (ring > .16) {
        line(`M${arcX} ${y + 3} q5 4 2 9 M${arcX + 5} ${y + 1} q7 6 3 14`, brassShade, 1.15, ring);
      }
      break;
    }
    case "operate": {
      const angle = (THREE.MathUtils.smoothstep(phase, 0, 1) + .5) * TAU;
      const x = 35 + 9 * Math.cos(angle), y = -32 + 10 * Math.sin(angle);
      shape("M35-34 Q41-37 46-33 L46-10 Q41-7 34-10Z", p.woodLight, p.woodDark, -35, -8, .95);
      line("M44-29 L43-11 M36-13 L40-13", p.woodDark, .81);
      oval(35, -32, 5, 6, brassShade, -.12, .87);
      shaft(`M35-32 L${x} ${y} l-5 2`, 2.8, brassLight);
      arm(8, 18, -33, x - 3, y + 1);
      arm(-14, -4, -24, 31, -28);
      break;
    }
  }
}

function paintCow(a: Artist, pose: AnimalPose, variant: number, baby: boolean) {
  const { g, p, shape, line, oval, eye } = a;
  const sleeping = pose === "nap";
  const stride = pose === "walk1" ? -3 : pose === "walk2" ? 3 : 0;
  g.save();
  if (sleeping) g.scale(1.08, .71);
  const coat = '#f1dfc3', shade = '#d9bda6', markings = variant % 2 === 0 ? '#5f504a' : '#836359';
  for (const [i, x] of [-19, -5, 16].entries()) {
    shape('M' + (x + (i % 2 ? stride : -stride)) + ' -13 q7 -1 8 1 l-2 12 q-3 2 -6 0Z', shade, markings, -14, 0, .8);
  }
  line('M-32-26 Q-42-29 -41-16 Q-39-12 -43-9', p.woodDark, 2);
  shape('M-43-15 Q-49-12 -46-6 Q-39-6 -41-13Z', markings, p.ink, -14, -7, .65);
  shape('M-32-28 Q-26-40 -9-37 C1-39 14-34 19-29 L26-22 Q29-10 15-7 Q3-4 -10-8 C-21-4 -36-11 -35-20 Q-35-25 -32-28Z',
    coat, shade, -39, -4, 1.25);
  shape('M-30-30 Q-22-38 -12-36 Q-11-32 -14-27 Q-19-22 -15-19 Q-14-14 -21-14 Q-24-10 -28-14 Q-32-17 -32-24Z', markings, p.ink, -37, -14, .35);
  shape('M-1-37 Q12-35 17-30 Q16-25 12-24 Q10-21 5-23 Q-2-24 0-27 Q-3-31 -1-37Z', markings, p.ink, -37, -23, .35);
  for (const x of [-24 + stride, 11 - stride]) {
    g.save();
    g.translate(x, 0);
    shape("M-2-11 L6-9 L5 1 Q0 3 -3 0Z", coat, shade, -12, 1, .75);
    shape("M-3-3 Q0-3 6-4 L5 1 Q0 3 -3 0Z", markings, p.ink, -4, 2, .32);
    g.restore();
  }
  if (!baby) shape('M19-33 Q13-42 17-44 Q18-40 25-38 L25-33Z M33-37 Q37-41 37-46 Q43-43 39-36Z', p.cream, shade, -45, -34, .9);
  shape('M18-35 Q8-40 8-34 Q10-28 20-29Z M35-35 Q46-40 46-35 Q45-28 37-29Z', markings, '#52443e', -38, -29, .9);
  line('M10-35 Q13-32 18-33 M38-33 Q41-35 44-35', p.blossom, 1.4, .74);
  shape('M18-37 Q25-41 35-38 Q42-35 41-25 Q45-20 40-14 Q32-9 21-13 Q14-15 16-24 Q15-30 18-37Z', coat, shade, -40, -11, 1.02);
  shape('M20-37 Q25-40 29-38 Q30-31 26-28 Q21-25 17-29 Q16-34 20-37Z', markings, p.ink, -39, -27, .35);
  shape('M17-24 Q23-27 31-25 Q39-26 42-21 Q44-14 35-12 Q25-9 19-14 Q15-17 17-24Z', '#e8a99c', '#ce897c', -26, -11, .76);
  eye(22,-30,baby ? 2.7 : 2.25, sleeping);
  eye(35,-31,baby ? 2.65 : 2.2, sleeping);
  oval(24,-20,1.67,1.21,'#a45e54',.44);
  oval(35,-20,1.67,1.21,'#a45e54',-.4);
  line('M26-16 Q30-14 33-16', '#a45e54', .87);
  if (!baby) {
    shape('M22-12 L29-12 L28-8 Q26-5 23-8Z', p.wheat, p.wood, -13, -6, .56);
    oval(25.5,-8.2,.71,.81,p.cream);
  }
  g.restore();
}

function paintSheep(a: Artist, pose: AnimalPose, variant: number, baby: boolean) {
  const { g, p, shape, line, oval, eye } = a;
  const sleeping = pose === "nap";
  const stride = pose === "walk1" ? -3 : pose === "walk2" ? 3 : 0;
  g.save();
  if (sleeping) g.scale(1.08, .71);
  const fleece = '#f8e6bf', shade = '#d4b69c';
  for (const x of [-16 + stride, 2 - stride, 13 + stride]) {
    g.save();
    g.translate(x, 0);
    shape("M0-10 L5-10 L5 0 Q2 2 -2 0Z", "#8b7466", "#624f4b", -10, 1, .8);
    g.restore();
  }
  shape('M-22-15 Q-28-18 -24-24 Q-28-30 -21-32 Q-20-40 -13-40 Q-9-45 -1-41 Q5-45 11-40 Q20-42 22-35 Q30-32 27-24 Q31-17 23-14 Q22-8 14-8 Q11-3 5-7 Q-1-4 -6-8 Q-12-4 -16-9 Q-22-8 -22-15Z',
    fleece, shade, -43, -6, 1.3);
  const rand = seededInk(613 + variant * 347);
  for (let i = 0; i < 21; i++) {
    const x = rand() * 34 - 19, y = rand() * 25 - 37, r = 2 + rand() * 2.7;
    line('M' + (x-r) + ' ' + y + ' q' + r + ' ' + (-r-2) + ' ' + (r*2) + ' -1 q0 2 -2 2', p.wood, .82, .81);
  }
  shape('M13-30 Q9-36 5-35 Q2-33 7-29 Q12-27 14-28Z M25-30 Q33-36 36-32 Q35-27 28-27Z', '#aa8777', '#6f6059', -36, -26, .8);
  shape('M11-30 Q17-35 24-33 Q29-33 30-26 L30-19 Q27-13 21-13 Q13-14 12-20Z', '#aa8874', '#77625c', -34, -13, 1.02);
  shape('M11-31 Q11-37 16-35 Q18-39 23-35 Q28-36 29-31 Q26-27 23-30 Q22-26 18-29 Q15-27 11-31Z', fleece, shade, -38, -28, .62);
  const eyeSize = baby ? 2.35 : 1.85;
  eye(16,-25,eyeSize, sleeping);
  eye(25,-25,eyeSize, sleeping);
  oval(20.6,-18.5,1.9,1.14,p.ink);
  line('M20.6-18 L20.6-16 M18-16 Q20-14 22.5-16', p.ink, .64);
  g.restore();
}

function paintCompanionPaws(a: Artist, pose: CompanionPose, dog: boolean, step: number, coat: string) {
  const { g, p, shape, line } = a;
  const paw = (x: number, kick: number, height: number, near: boolean) => {
    g.save();
    g.translate(x, height);
    shape(`M-3-15 Q1-17 4-14 L${kick + 2} -4 Q${kick + 7} -3 ${kick + 6} 0
      Q${kick + 2} 2 ${kick - 3} 0 L-4-10Z`,
      near ? p.cream : p.stone, near ? p.pathLight : coat, -15, 1, near ? .9 : .75);
    if (near) line(`M${kick + 2} -1 l1 1 M${kick + 4} -1 l1 1`, p.woodDark, .6, .7);
    g.restore();
  };
  if (pose === "walk") {
    const stride = step ? 1 : -1;
    paw(-13, stride * -6, -3, false);
    paw(12, stride * 6, -3, false);
    paw(-17, stride * (dog ? 9 : 7), stride > 0 ? -3 : 0, true);
    paw(9, stride * (dog ? -9 : -8), stride < 0 ? -3 : 0, true);
  } else if (pose === "hop") {
    paw(-13, -2, dog ? -7 : -5, false);
    paw(12, 3, dog ? -10 : -6, false);
    paw(-18, 2, dog ? -5 : -3, true);
    paw(10, 6, dog ? -7 : -4, true);
  } else if (pose === "active") {
    paw(-13, -9, dog ? -6 : -2, false);
    paw(12, 11, dog ? -7 : -1, false);
    paw(-18, -12, dog ? -3 : 0, true);
    paw(10, 12, dog ? -1 : 0, true);
  } else {
    paw(8, 1, -2, false);
    paw(13, 0, 0, true);
  }
}

function paintDog(a: Artist, pose: CompanionPose, variant: number, step: number) {
  const { g, p, shape, line, oval, eye } = a;
  const gold = variant === 1 ? p.pathLight : "#e2a65e";
  const russet = variant === 2 ? "#a96140" : p.wood;
  const scarf = variant === 1 ? p.leaf : p.brightRed;
  const scarfShade = variant === 1 ? p.shade : p.red;
  const sleeping = pose === "nap";
  const seated = pose === "idle";
  const bounding = pose === "active" || pose === "hop";
  if (sleeping) {
    shape("M-29-9 Q-36-24-21-31 C-12-36 8-33 17-26 Q30-21 29-10 Q28 1 11 1 L-17 1 Q-27 0-29-9Z",
      gold, russet, -33, 2, 1.35);
    shape("M-28-13 Q-20-5-8-8 L5-10 Q10-8 8-4 Q3 2-12 2 Q-26 1-31-7 L-35-8 Q-33-13-28-13Z",
      p.cream, p.stone, -13, 2, 1.0);
    shape("M3-5 Q6-10 14-9 Q26-8 23-3 Q20 1 9 1 Q4 0 3-5Z", p.cream, p.pathLight, -9, 1, .82);
    line("M-25-20 Q-18-27-8-27 M-24-17 Q-21-20-17-21 M14-2 l2 2", p.woodDark, .82, .72);
  } else {
    const tail = seated
      ? (step ? "M-19-13 Q-33-5-42-16 Q-43-6-32-3 Q-23 0-16-7Z" : "M-19-13 Q-34-4-41-10 Q-43-2-32 0 Q-22 2-16-7Z")
      : "M-21-21 Q-34-24-38-37 L-40-34 L-45-41 Q-48-31-42-24 Q-38-17-25-16Z";
    shape(tail, gold, russet, -39, -3, 1.24);
    if (seated) {
      g.save();
      g.translate(0, step ? -3 : 0);
      shape("M-33-6 Q-39-7-41-11 Q-45-6-39-3 Q-36-1-33-1Z", p.cream, p.stone, -11, 0, .4);
      g.restore();
    } else {
      shape("M-42-25 Q-47-32-45-41 L-40-34 L-38-37 Q-38-31-35-28 L-38-29 L-38-25Z",
        p.cream, p.stone, -40, -24, .5);
    }
    paintCompanionPaws(a, pose, true, step, russet);
    shape(seated
      ? "M-21-19 Q-15-30 2-26 Q5-35 14-35 Q25-30 20-17 Q16-9 11-7 Q9-2 3-1 L-19 0 Q-29-2-27-9 Q-25-16-21-19Z"
      : bounding
        ? "M-27-19 Q-27-28-16-29 Q-3-27 5-34 Q12-43 21-39 Q26-34 21-25 Q17-15 7-13 Q-6-11-20-12 Q-27-11-27-19Z"
        : "M-27-20 Q-27-29-14-30 Q-5-28 5-31 Q9-36 18-35 Q25-30 20-22 Q14-11 4-12 L-14-11 Q-25-11-27-20Z",
      gold, russet, -36, -2, 1.32);
    shape(seated
      ? "M9-31 Q16-34 21-28 Q19-16 12-10 L10-13 L7-9 Q4-15 6-20Z"
      : "M10-34 Q16-37 21-32 Q19-21 11-15 L11-19 L6-16 Q5-21 8-25Z",
      p.cream, p.stone, -35, -11, .58);
    if (seated) {
      shape("M-4-15 Q0-9-3-4 Q6-4 5 0 Q2 3-9 1", gold, russet, -14, 2, .9);
      line("M-20-7 Q-20-12-15-14 M-17-6 Q-17-9-14-11", p.woodDark, .8, .76);
    } else {
      line("M-21-22 Q-14-26-7-24 M-18-19 l5-2 M-10-14 l4-1", p.woodDark, .85, .74);
    }
  }

  g.save();
  g.translate(sleeping ? 8 : bounding ? 16 : 13, sleeping ? -13 : bounding ? -37 : -34);
  if (sleeping) g.rotate(.23);
  shape("M-7 2 Q-12 8-6 13 L-2 8 L3 11 Q5 8 0 4Z", scarf, scarfShade, 1, 13, .8);
  shape("M-11 0 Q-2 5 10 0 L8 6 L3 11 Q-4 10-10 6Z", scarf, scarfShade, 0, 10, .96);
  line("M-7 5 Q-2 8 3 8", p.paper, .75, .73);
  shape("M4-7 Q7-18 12-17 Q17-15 14-10 L10-4Z", gold, russet, -17, -3, .98);
  shape("M-10-6 Q-6-15 5-13 Q13-12 14-5 L20-3 Q24-1 20 3 Q14 8 6 6"
    + " L1 8 L-2 5 L-6 6 Q-13 2-10-6Z", gold, russet, -13, 8, 1.22);
  shape("M-10-6 Q-13-13-10-18 Q-7-20-4-16 Q1-16-1-11 L-5-5Z",
    gold, russet, -19, -5, 1.12);
  line("M-9-15 Q-8-13-8-10 M-8-3 l2-2", p.woodDark, .95, .85);
  shape("M9-10 Q13-7 13-4 Q16-3 20-3 Q24 0 19 3 Q12 8 5 5 Q1 4 4 1"
    + " Q8-1 8-4 Q8-7 9-10Z", p.cream, p.stone, -9, 7, .43);
  eye(6, -5.5, sleeping ? 1.35 : 1.55, sleeping);
  line("M2-8 Q4-9 6-9", p.woodDark, .8, .78);
  oval(20.5, -2.2, 2.75, 1.8, p.ink, .24);
  oval(20, -2.9, .72, .39, p.paper, -.2);
  if (bounding) {
    shape("M11 2 Q15 4 20 1 Q19 8 14 7 Q11 6 11 2Z", p.ink, null, 0, 0, .42);
    oval(15, 5.2, 2.15, 1.08, p.blossom, .24);
  } else {
    line("M20 0 Q17 4 13 2", p.ink, .78);
  }
  g.restore();
}

function paintCat(a: Artist, pose: CompanionPose, variant: number, step: number) {
  const { g, p, shape, line, oval } = a;
  const ginger = variant === 1 ? p.pathLight : "#e4a069";
  const stripe = variant === 2 ? p.woodDark : "#a66140";
  const sleeping = pose === "nap";
  const seated = pose === "idle";
  const pounce = pose === "active" || pose === "hop";
  if (sleeping) {
    shape("M-25-7 Q-32-14-23-23 Q-15-31 0-27 Q12-27 18-18 Q25-16 25-8"
      + " Q21 0 9 1 L-13 1 Q-21 0-25-7Z", ginger, p.wood, -28, 1, 1.3);
    shape("M-25-12 Q-18-2-4-5 Q4-9 11-6 Q16-3 12 0 Q9 3 2 2"
      + " Q-10 5-20 1 Q-29-3-25-12Z", ginger, stripe, -11, 4, .95);
    shape("M1-5 Q6-8 11-6 Q16-3 12 0 Q8 3 4 2Z", p.cream, p.stone, -6, 2, .35);
    line("M-19-7 q-2 3-2 5 m8-2 l-1 3 M-15-25 q-1 5 2 8 m5-9 q-1 4 1 7",
      stripe, 1.5, .88);
  } else {
    shape(seated
      ? "M-17-10 Q-29-4-35-15 Q-37-20-40-18 Q-44-15-38-7 Q-28 4-14-3Z"
      : "M-21-14 Q-29-15-32-29 Q-35-40-43-37 Q-47-34-44-32 Q-40-35-37-28 Q-33-11-24-9Z",
      ginger, stripe, -38, 0, 1.03);
    line(seated ? "M-39-16 l3-1 m-2 7 l4-2 m1 7 l3-3" : "M-43-36 l1 3 m6 2 l-3 2 m5 5 l-4 2 m7 5 l-4 2", p.woodDark, 1.12, .86);
    paintCompanionPaws(a, pose, false, step, stripe);
    shape(seated
      ? "M-20-14 Q-14-27 1-25 Q7-29 15-24 Q18-17 14-11 Q7-8 4-2 Q-4 2-16 0 Q-25-1-23-7Z"
      : pounce
        ? "M-26-17 Q-25-29-13-29 Q-3-28 1-21 Q6-17 13-20 Q19-20 21-15 Q18-8 8-7 Q-7-5-19-9 Q-25-10-26-17Z"
        : "M-27-16 Q-25-27-12-27 Q-4-28 5-25 Q11-31 17-26 Q22-20 18-14 Q11-9 5-9 Q-9-12-16-9 Q-26-9-27-16Z",
      ginger, p.wood, -30, 1, 1.18);
    shape(seated ? "M8-27 Q18-29 16-20 Q16-13 10-9 Q6-8 6-13 Q9-18 8-27Z"
      : "M7-23 Q14-27 19-22 Q19-12 11-10 Q5-10 3-14 Q8-16 7-23Z", p.cream, p.stone, -28, -9, .54);
    line("M-17-23 Q-15-20-16-17 M-12-25 Q-10-22-11-19 M-6-25 Q-4-22-5-20", stripe, 1.8, .9);
    if (seated) {
      shape("M-12-11 Q-3-10-7-4 Q1-4 1 0 Q-4 2-13 0", ginger, p.wood, -10, 1, .82);
      line("M-10-1 l1 1 m2-1 l1 1", p.woodDark, .7);
    }
  }

  g.save();
  g.translate(sleeping ? 10 : pounce ? 19 : 14, sleeping ? -10 : pounce ? -16 : seated ? -29 : -24);
  if (sleeping || pounce) g.rotate(sleeping ? .3 : .18);
  shape("M-10-5 L-11-17 Q-7-17-2-11 Q3-13 8-11 L14-16 Q16-14 15-5"
    + " Q21-1 16 5 L13 5 L13 7 Q7 11 0 8 L-4 8 L-5 6 Q-13 5-12 0Z",
    ginger, p.wood, -17, 8, 1.16);
  shape("M-9-13 L-7-7 L-4-10Z M11-10 L14-13 L13-7Z", p.blossom, p.red, -14, -7, .38);
  shape("M-6 4 Q0-1 4 2 Q7 2 9-1 Q13-2 17 2 Q16 8 10 8 Q5 11-1 8 Q-4 8-6 4Z",
    p.cream, p.stone, -2, 9, .32);
  line("M-1-10 l1 4 m3-4 l.5 3 m4-3 l-.5 3 M-9-3 l3 1 m-3 2 l2 1", stripe, 1.25, .92);
  for (const [x, y, size] of [[3, -2, 1.75], [13, -3, 1.42]]) {
    if (sleeping) {
      a.eye(x, y, size, true);
    } else {
      oval(x, y, size + .2, size * 1.17, p.shoot, .08, .68);
      oval(x + .38, y, .75, size * .86, p.ink, -.08);
      oval(x - .42, y - .61, .48, .43, p.cream);
    }
  }
  shape("M8 2 Q10 1 12 2 L10 4Z", p.blossom, p.red, 1, 4, .55);
  line("M10 4 L10 5 Q8 7 6 6 M10 5 Q12 7 14 5", p.ink, .72);
  line("M5 4 Q0 2-5 2 M5 5 Q0 5-4 7 M14 3 Q19 0 23 0 M14 5 Q19 3 23 4",
    p.ink, .65, .84);
  g.restore();
}

function paintBird(a: Artist, duck: boolean, pose: AnimalPose, baby: boolean) {
  const { g, p, shape, line, oval, eye } = a;
  const sleeping = pose === "nap";
  const splashing = duck && pose === "splashing";
  const stride = pose === "walk1" ? -3 : pose === "walk2" ? 3 : 0;
  g.save();
  if (sleeping) g.scale(1.08, .71);
  const light = baby ? "#ffe79c" : duck ? p.cream : '#f7dfb1';
  const shade = baby ? "#dfa94d" : duck ? '#ddb995' : '#c98961';
  if (!sleeping && !splashing) {
    line("M-5-9 L" + (-4 + stride) + " -1 l-4 .4 m4-.4 l2 1 M1-9 L" + (4 - stride) + " -1 l-4 1 m4-1 l3 1", p.woodDark, 1.25);
  }
  shape(duck
    ? 'M-17-13 Q-10-10 -4-15 Q0-17 1-22 Q-1-30 6-32 Q13-34 16-28 Q18-23 12-20 Q10-17 11-15 Q15-9 8-6 Q3-2 -6-5 Q-15-5 -17-13Z'
    : 'M-16-21 Q-12-22 -11-16 Q-12-22 -8-22 Q-5-22 -5-15 Q0-16 2-22 Q1-29 8-29 Q16-29 16-23 L14-14 Q17-7 9-5 Q1-2 -7-6 Q-15-7 -16-21Z',
    light, shade, -29, -4, 1);
  shape(splashing ? "M-11-15 Q-18-22-18-27 Q-8-27 0-21 Q11-19 6-12 Q-2-8-11-15Z"
    : "M-11-15 Q-7-12 0-15 Q6-17 8-12 Q9-9 4-7 Q-2-5-7-8Z", baby ? light : duck ? "#e7cdac" : "#e5ae7b", shade, -21, -6, .62);
  line('M-7-13 Q-3-10 1-10 M-6-10 Q-2-7 2-8', p.woodDark, .72, .55);
  if (baby) {
    const crown = duck ? -32 : -29;
    g.save();
    g.translate(0, crown);
    shape("M4 1 Q2-2 4-4 Q6-4 8-1 Q9-5 12-4 Q12-2 13 1 Q9 3 4 1Z", light, shade, -5, 3, .55);
    g.restore();
  }
  if (duck) {
    shape('M13-26 Q22-27 24-24 Q23-21 13-22Z', p.wheat, p.woodLight, -27, -22, .68);
    oval(17.5,-25.2,.7,.35,p.woodDark);
  } else {
    if (!baby) shape('M4-28 Q1-33 5-34 Q8-35 8-32 Q12-36 13-32 Q16-33 15-29 Q10-27 4-28Z M14-21 Q19-22 17-17 Q14-16 13-19Z',
      p.red, '#a2423c', -33, -16, .58);
    shape('M15-25 L21-23 Q20-21 15-21Z', p.wheat, p.woodLight, -26, -20, .6);
  }
  eye(10,-26,baby ? 2.15 : 1.75, sleeping);
  oval(12,-22,1.66,.78,p.blossom);
  g.restore();
}


function hoofSteps(a: Artist, pose: AnimalPose, joints: readonly (readonly [number, number])[], leg: string, feather?: string) {
  const stride = pose === "walk1" ? -5 : pose === "walk2" ? 5 : pose === "prancing" ? 7 : 0;
  for (const [i, [x, y]] of joints.entries()) {
    const step = i % 2 ? stride : -stride;
    const hoof = pose === "prancing" && i === 3 ? -10 : Math.min(0, 1 - Math.abs(step) * .36);
    a.shape(`M${x - 3} ${y} Q${x} ${y + 7} ${x + step - 2} ${hoof - 2} L${x + step + 4} ${hoof - 2} Q${x + 4} ${y + 7} ${x + 5} ${y}Z`,
      leg, a.p.woodDark, y, hoof, .77);
    if (feather) {
      a.shape(`M${x + step - 2} ${hoof - 7} q2 1 4-1 l4 7 q-5 2-10 0Z`, feather, "#bcaa94", hoof - 8, hoof, .46);
    }
    a.shape(`M${x + step - 3} ${hoof - 2} q4-1 7 0 l1 2 q-4 2-8 0Z`, "#624940", null, 0, 0, .55);
  }
}

function paintPig(a: Artist, pose: AnimalPose, variant: number, baby: boolean) {
  const { g, p, shape, line, oval, eye } = a;
  const nap = pose === "nap", rooting = pose === "rooting";
  const splash = pose === "splashing";
  const light = baby ? "#efb4a0" : "#e3aa98", shade = "#b8766c";
  g.save();
  if (nap) {
    g.translate(0, 5);
    g.scale(1, .76);
  }
  line("M-30-25 C-43-18-42-36-36-33 Q-31-30-35-28", shade, 2.2);
  if (!nap) hoofSteps(a, splash ? "walk2" : pose, [[-22,-15], [14,-15], [-16,-13], [19,-13]], "#c99182");
  shape("M-31-20 C-34-34-23-43-7-42 Q13-43 23-32 Q30-22 20-12 Q10-6-12-8 Q-32-9-31-20Z",
    light, shade, -43, -7, 1.2);
  if (variant % 2) shape("M-30-24 Q-28-34-22-34 Q-15-35-13-28 Q-15-17-22-16 Q-30-15-30-24Z", "#bc8276", null, 0, 0, 0);
  line("M-25-27 Q-21-36-11-37 M-24-21 l2-3 m4 3 l2-2", "#f7c8ab", 1.1, .84);
  g.save();
  g.translate(17, rooting ? -18 : -24);
  if (rooting) g.rotate(.61);
  if (splash) g.rotate(-.2);
  if (nap) g.translate(1, 7);
  shape("M-7-6 Q-9-16-5-17 Q2-17 7-10 M9-10 Q13-20 17-14 L17-6Z", light, shade, -18, -6, .87);
  shape("M-5-8 Q4-14 13-8 Q19-3 17 3 Q16 11 5 11 Q-9 9-8 1Z", light, shade, -12, 10, 1);
  oval(15, 4, 7.2, 4.6, "#edb294", -.19, .8);
  oval(13, 4, .75, 1.2, p.woodDark);
  oval(17, 3.5, .75, 1.2, p.woodDark);
  eye(8, -3, baby ? 1.9 : 1.5, nap);
  oval(4, 3, 2.4, 1.15, "#d7897e", -.2);
  g.restore();
  g.restore();
}

function paintGoat(a: Artist, pose: AnimalPose, variant: number, baby: boolean) {
  const { g, p, shape, line, oval, eye } = a;
  const nap = pose === "nap", prancing = pose === "prancing";
  const light = variant % 2 ? "#e6d3b2" : "#f0dfc0", shade = variant % 2 ? "#aa8c72" : "#b9a68e";
  g.save();
  if (nap) {
    g.translate(0, 8);
    g.scale(1, .75);
  }
  shape("M-26-27 Q-36-27-36-38 Q-29-36-25-31Z", light, shade, -38, -27, .75);
  if (!nap) hoofSteps(a, pose, [[-23,-19], [10,-19], [-18,-16], [15,-17]], shade);
  shape("M-28-22 Q-33-34-20-38 Q-12-39-2-34 Q8-33 14-40 Q23-41 24-31 Q22-18 10-14 L-3-12 L-9-14 L-15-11 L-18-15 Q-25-14-28-22Z",
    light, shade, -39, -12, 1.13);
  line("M-25-29 Q-22-35-13-33 M-20-23 l3-3 m1 8 l3-3 m10 2 l3-2", "#f7e8cd", 1.2);
  g.save();
  g.translate(15, nap ? -29 : -38);
  if (prancing) g.rotate(-.16);
  shape(baby ? "M-5-5 Q-10-16-4-13 Q-1-11 0-6 M4-6 Q5-17 8-12 L9-6Z"
    : "M-6-6 Q-15-16-9-25 Q-9-17-1-9 M3-8 Q0-19 6-25 Q5-16 9-9Z", "#c2af8c", "#7b685a", -25, -7, .72);
  shape("M0-7 Q-12-12-17-5 Q-13 2-2-1Z", shade, "#927665", -10, 0, .76);
  shape("M-4-7 Q5-15 11-8 Q15-3 19 2 Q20 8 11 9 Q3 10-4 3Z", light, shade, -10, 9, .94);
  if (!baby) shape("M9 7 Q9 13 5 16 L5 10 L2 12 Q0 8 4 6Z", "#c4ad8c", shade, 5, 16, .57);
  line("M1-8 Q4-2 10 3 M14 3 l2 .3", p.woodDark, .87, .69);
  eye(7, -4, baby ? 1.7 : 1.43, nap);
  oval(9, 1, 2, .9, "#c0907a", .07);
  g.restore();
  g.restore();
}

function paintHorse(a: Artist, pose: AnimalPose, variant: number, baby: boolean) {
  const { g, p, shape, line, oval, eye } = a;
  const nap = pose === "nap", prancing = pose === "prancing";
  const light = variant % 2 ? "#b1795c" : "#bd865c", shade = variant % 2 ? "#734f49" : "#8b563f";
  const mane = variant % 2 ? "#66504a" : "#594238";
  g.save();
  if (nap) {
    g.translate(0, 15);
    g.scale(1.02, .67);
  }
  g.save();
  if (nap) g.translate(0, -8);
  shape("M-32-44 Q-45-40-43-28 Q-44-16-52-10 Q-39-9-35-23 L-37-20 Q-34-23-32-33Z", mane, "#a07a63", -45, -10, .9);
  line("M-37-39 Q-41-35-40-29 M-42-22 l-4 7", "#ae8a72", .8, .8);
  g.restore();
  if (!nap) {
    hoofSteps(a, pose, [[-25,-30], [15,-34], [-18,-28], [22,-31]], shade, "#e9dbc2");
  }
  shape("M-37-35 Q-44-52-25-54 Q-12-55-1-52 Q10-53 13-66 Q17-77 28-74 Q36-71 32-56 L29-38 Q25-27 14-25 Q4-22-14-26 Q-34-21-37-35Z",
    light, shade, -73, -25, 1.28);
  shape("M-2-52 Q8-59 10-70 Q14-81 26-81 Q22-75 25-70 Q16-68 17-60 L13-60 L12-55 L8-54 L7-49 L4-51 L-1-47Z",
    mane, shade, -80, -50, .77);
  line("M-32-43 Q-26-51-17-48 M-26-36 Q-14-42-5-38 M13-60 l3-9", "#e2a57a", 1.25, .69);
  g.save();
  g.translate(24, nap ? -61 : -73);
  if (prancing) g.rotate(-.18);
  const face = baby ? "M-6-4 Q2-10 11-3 L20 6 Q25 14 13 17 Q7 16 1 9 Q-5 6-6-4Z"
    : "M-6-4 Q2-10 11-3 L23 9 Q27 17 16 20 Q7 20 2 12 Q-6 7-6-4Z";
  shape("M-3-3 Q-7-21-1-18 L4-8 Q8-20 12-14 L10-3Z", light, shade, -18, -3, .8);
  shape(face, light, shade, -8, 20, 1.06);
  g.save();
  g.clip(new Path2D(face));
  shape("M4-9 Q10-8 11-3 Q8 1 15 6 L25 11 Q27 24 16 20 Q9 13 7 5 Q3 0 4-9Z", "#f1dfc5", "#cbb299", -9, 20, 0);
  g.restore();
  eye(7, 1, baby ? 1.9 : 1.65, nap);
  oval(20, 12, 1.5, .8, p.woodDark, .35);
  line("M17 16 q3 1 5-1", p.woodDark, .8);
  g.restore();
  g.restore();
}

function paintGoose(a: Artist, pose: AnimalPose, variant: number, baby: boolean) {
  const { g, p, shape, line, oval, eye } = a;
  const nap = pose === "nap", honk = pose === "honking", splash = pose === "splashing";
  const stride = pose === "walk1" ? -3 : pose === "walk2" ? 3 : 0;
  const light = baby ? "#ead4a3" : "#f6eed9", shade = baby ? "#b4a184" : "#c6baa5";
  const neck = nap ? "Q15-19 16-23 Q24-31 14-34 Q5-35 4-27 L1-17"
    : honk ? "Q16-22 15-38 Q27-39 27-45 Q23-53 15-51 Q5-51 6-42 Q8-28 1-19"
      : "Q15-22 14-35 Q22-37 22-43 Q21-51 12-51 Q4-50 6-41 Q10-29 1-19";
  if (!nap && !splash) {
    for (const [x, step] of [[-7, stride], [3, -stride]]) {
      line(`M${x}-10 l${step} 8`, "#b77948", 1.8);
      shape(`M${x + step}-2 l6 .4 q2 2-2 2 l-6 .2Z`, "#d99a57", null, 0, 0, .55);
    }
  }
  g.save();
  if (nap) g.translate(0, 3);
  if (splash) g.translate(0, 2);
  shape(`M-24-19 Q-16-15-7-20 Q0-23 3-19 Q11-14 11-17 ${neck} Q0-17-7-19 Q-16-14-24-19Z`, light, shade, -50, -16, .95);
  shape("M-24-19 Q-16-16-9-20 Q4-26 15-17 Q25-5 11-4 Q-5 0-16-8 Q-20-11-24-19Z", light, shade, -23, -3, 1.06);
  shape(splash ? "M-15-15 Q-17-22-20-29 Q-6-30 1-23 Q7-16 5-12 Q-6-7-15-15Z"
    : "M-17-14 Q-10-12-4-18 Q2-21 10-17 Q13-9 3-8 Q-4-6-17-14Z",
    variant % 2 || baby ? "#ded1b9" : "#e9ddc5", shade, -24, -7, .67);
  line("M-12-14 Q-4-12 2-15 M-7-11 q5 2 10-1", p.woodDark, .7, .5);
  const [headX, headY] = nap ? [16,-29] : honk ? [23,-46] : [17,-45];
  if (baby && !nap) shape(`M${headX - 11} ${headY - 3} q-1-6 3-7 l3 4 q2-5 4-2 l1 3Z`, light, shade, headY - 9, headY, .55);
  g.translate(headX, headY);
  shape(honk ? "M1-2 Q9-6 14-5 L10-1 L5 1 L13 3 Q11 6 1 2Z" : "M1-2 Q7-4 12-1 Q11 2 1 3Z",
    "#e8b16a", "#bf7e4f", -5, 5, .7);
  eye(-1.5, -1.5, baby ? 1.75 : 1.38, nap);
  oval(-1, 3, 1.55, .72, "#dca78c");
  if (honk) line("M16-7 Q20-6 21-3 M18-11 Q24-10 26-6", p.woodLight, 1.05, .86);
  g.restore();
}

type InkPoint = readonly [number, number];

const FARMHOUSE_SIZE = [230, 195, 12] as const;
const ANIMAL_HOUSE_SIZE = [168, 148, 12] as const;
const FISHING_BOOTH_SIZE = [160, 142, 9] as const;
export const FARMHOUSE_FLUE = [-44, -170] as const;
const PORCH_AWNING = "M-73-77 L-23-61 L-34-45 L-88-61Z";
const FARMHOUSE_WINDOWS = [
  { x: -88, y: -78, slope: .30, width: 18, height: 23, shutters: true },
  { x: 8, y: -65, slope: -.51, width: 15, height: 20, shutters: true },
  { x: -7, y: -109, slope: -.53, width: 16, height: 19, shutters: false },
  { x: 79, y: -101, slope: -.52, width: 15, height: 16, shutters: false },
  { x: -53, y: -47, slope: .30, width: 13, height: 8, shutters: false },
];

function tiledRoof(a: Artist, ridge: InkPoint, crest: InkPoint, eave: InkPoint, verge: InkPoint, rows: number, columns: number, seed: number, cedar = false) {
  const { g, p, shape, line, oval } = a;
  const rand = seededInk(seed);
  const path = new Path2D(`M${ridge} L${crest} L${verge} L${eave}Z`);
  const point = (u: number, v: number): InkPoint => [
    THREE.MathUtils.lerp(ridge[0] + (crest[0] - ridge[0]) * u, eave[0] + (verge[0] - eave[0]) * u, v),
    THREE.MathUtils.lerp(ridge[1] + (crest[1] - ridge[1]) * u, eave[1] + (verge[1] - eave[1]) * u, v),
  ];
  shape(path, cedar ? p.woodLight : "#ca7151", cedar ? p.woodDark : "#8d453d", ridge[1], verge[1], cedar ? 1.4 : 1.6);
  g.save();
  g.clip(path);
  const glaze = cedar ? ["#987051", "#ac7953", "#b6865b", "#bb9062", "#c39668", "#a47755"]
    : ["#a75144", "#b45b47", "#c4674d", "#ce7656", "#d88460", "#be644f"];
  for (let row = 0; row < rows; row++) for (let col = -1; col < columns; col++) {
    const u = (col + (row % 2) * .49) / columns, next = u + 1 / columns;
    const v = row / rows, bottom = (row + 1) / rows;
    const left = point(u, v), right = point(next, v);
    const lip = point(next, bottom), sole = point(u, bottom), curve = point((u + next) / 2, bottom + .085 / rows);
    shape(`M${left} L${right} L${lip} Q${curve} ${sole}Z`, glaze[Math.floor(rand() * glaze.length)], null, 0, 0, 0);
    line(`M${right} Q${point(next - .012, v + .45 / rows)} ${lip} Q${curve} ${sole}`, "#65382f", .64, .72);
    if (rand() < .72) line(`M${point(u + .022, bottom - .28 / rows)} L${point(next - .027, bottom - .13 / rows)}`, "#f1a474", .54, .53);
    if (rand() < .15) {
      const [x, y] = point(u + .04, bottom - .17 / rows);
      oval(x, y, 1.7 + rand() * 2.2, .77, "#777247", .30);
      oval(x - .7, y - .55, 1.2, .58, "#a59a5a", .28);
    }
  }
  g.restore();
  line(`M${eave} L${verge}`, p.ink, 4.4);
  line(`M${eave} L${verge}`, "#975d3e", 2.2);
  line(`M${ridge} L${crest}`, "#f1a37b", 1.7);
}

function farmhouseStone(a: Artist, outline: string, x: number, y: number, width: number, height: number, slope: number, seed: number, cool = false) {
  const { g, shape, line, oval } = a;
  const path = new Path2D(outline), rand = seededInk(seed);
  const stone = cool ? ["#8c9080", "#a6a48c", "#767a6d", "#b6b4a0", "#969486", "#a0a58e"]
    : ["#9a8a70", "#b5a17c", "#816e60", "#c2b495", "#a18b76", "#b1a084"];
  shape(path, cool ? "#68695e" : "#6e5c50", null, 0, 0, .96);
  g.save();
  g.clip(path);
  g.transform(1, slope, 0, 1, x, y);
  for (let row = 0; row * 6 < height; row++) {
    let left = row % 2 ? -6 : -2;
    while (left < width) {
      const w = 5 + rand() * 6, top = row * 6 + rand() * .8, right = left + w;
      shape(`M${left} ${top + 2} l2 -2 L${right - 1} ${top + .3} L${right} ${top + 3} l-2 2.2 L${left + 1} ${top + 5.3}Z`,
        stone[Math.floor(rand() * stone.length)], null, 0, 0, 0);
      line(`M${left + 2} ${top + 1.4} l${w * .43} -.48`, "#dbccaa", .66, .69);
      if (rand() < .22) oval(left + w * .6, top + 4.4, w * .30, .7, "#777a4d", -.11);
      left += w + .58;
    }
  }
  g.restore();
}

function farmhouseWindow(a: Artist, window: typeof FARMHOUSE_WINDOWS[number], lit: boolean) {
  const { g, p, shape, line } = a;
  const { x, y, slope, width: w, height: h, shutters } = window;
  g.save();
  g.transform(1, slope, 0, 1, x, y);
  if (lit) {
    const glow = g.createLinearGradient(0, 0, 0, h);
    glow.addColorStop(0, "#ffd38995");
    glow.addColorStop(.60, "#ffae52ad");
    glow.addColorStop(1, "#ffdc9699");
    g.fillStyle = glow;
    for (const left of [1, w / 2 + .7]) for (const top of [1, h / 2 + .7]) {
      g.fillRect(left, top, w / 2 - 1.7, h / 2 - 1.7);
    }
    g.restore();
    return;
  }
  if (shutters) for (const left of [-7.2, w + 1.3]) {
    shape(`M${left} -1 l5.5 1 v${h - 1} l-5.5 1Z`, "#73816a", "#435745", -1, h, .73);
    for (let j = 4; j < h; j += 3) line(`M${left + 1} ${j} l3.5 -.5`, "#b0ae81", .62, .78);
  }
  shape(`M-1 -1 H${w + 1} V${h + 1} H-1Z`, "#533b30", null, 0, 0, 1.06);
  shape(`M0 0 H${w} V${h} H0Z`, "#82979a", "#3e5860", 0, h, .48);
  line(`M3 ${h * .42} l4 ${-h * .27} M${w * .66} ${h * .88} l3 ${-h * .24}`, "#d8d9b6", .84, .61);
  line(`M${w / 2} 0 V${h} M0 ${h / 2} H${w}`, "#dcc394", 1.24);
  line(`M-1 -1 H${w + 1} M-2 ${h + 1.6} H${w + 2}`, p.woodLight, 1.4);
  g.restore();
}

function farmhouseFlowers(a: Artist, x: number, y: number, slope: number, seed: number) {
  const { g, p, shape, line, leaf } = a;
  const rand = seededInk(seed);
  g.save();
  g.transform(1, slope, 0, 1, x, y);
  shape("M-2 0 H24 L21 7 H1Z", "#af7054", "#6f4539", 0, 7, .86);
  line("M-2 1 H23 M3 5 l16 -.4", "#d7a179", .7, .75);
  for (let i = 0; i < 10; i++) {
    const u = i * 2.8 - 2, top = -2.6 - rand() * 5;
    leaf(u, 2, 5 + rand() * 4, (i - 5) * .16, i % 3 ? p.leaf : p.shoot, p.shoot, .31);
    if (i % 3 !== 0) flower(a, u, top, 1.2 + rand() * .48, i % 2 ? "#edaa9c" : "#f8dfae", "#b97443", 5);
  }
  g.restore();
}

function farmhouseIvy(a: Artist) {
  a.line("M4-15 C1-31 13-32 6-44 Q-1-60 5-74 M7-40 Q21-43 29-53", "#4f5a39", 1.35);
  for (const [x, y, angle] of [[4,-18,-.8],[5,-23,.84],[7,-29,-.77],[8,-34,.92],[7,-40,-.79],[13,-43,1.05],[20,-47,.66],[24,-50,1.48],[29,-53,1],[4,-46,-.7],[3,-52,.84],[2,-57,-.61],[3,-63,.6],[4,-69,.45]]) {
    a.leaf(x, y, 5 + (x % 4), angle, x % 2 ? "#748545" : "#9c9c56", "#b3ae6d", .38);
  }
}

function paintFarmhouse(a: Artist) {
  const { g, p, shape, line, oval } = a;

  // The lower barn wing sits behind the plaster cottage along the same ridge axis.
  shape("M9-91 L64-71 L108-94 L109-39 L65-14 L10-32Z", "#b9624c", "#884037", -94, -16, 1.75);
  shape("M64-70 L85-128 L108-95 L109-39 L65-14Z", "#aa4d40", "#723a35", -128, -14, 1.2);
  const boards = new Path2D("M9-91 L64-71 L85-128 L108-95 L109-39 L65-14 L10-32Z");
  g.save();
  g.clip(boards);
  for (let x = 13; x < 111; x += 5) {
    line(`M${x} -132 q1 63 0 126`, "#623632", .86, .73);
    line(`M${x + 1.3} -131 v108`, "#e9956a", .55, .54);
  }
  g.restore();
  farmhouseStone(a, "M10-38 L65-21 L109-46 L109-39 L65-13 L10-31Z", 10, -39, 57, 11, .32, 367);
  farmhouseStone(a, "M65-21 L109-46 L109-39 L65-13Z", 65, -22, 45, 11, -.56, 237);
  line("M65-69 L65-20 M106-93 L107-45 M65-73 L108-96", "#633c32", 3.2);
  line("M66-69 L67-24 M65-72 L105-94", "#d09a70", 1.25);
  shape("M74-24 L74-54 Q75-63 86-71 L101-77 L102-40Z", "#d0a477", "#895c45", -77, -25, 1.19);
  shape("M77-27 L77-55 Q78-62 87-68 L98-73 L99-40Z", "#9e503e", "#662f2f", -74, -25, .65);
  line("M77-54 L88-47 L98-68 M77-33 L88-57 L98-45 M88-68 V-33", "#ddb080", 2);
  line("M79-56 L98-67 M78-35 L98-46", "#b17c5b", .84);
  oval(85.6, -46, 1.5, 1.2, p.ink, -.3);
  oval(90, -48, 1.5, 1.2, p.ink, -.3);
  farmhouseWindow(a, FARMHOUSE_WINDOWS[3], false);
  tiledRoof(a, [23, -149], [85, -130], [4, -95], [64, -72], 9, 9, 617);
  shape("M63-72 L84-132 Q94-124 111-95 L109-91 L85-123 L68-72 L65-68Z", "#a15d43", "#633b34", -132, -68, 1.17);
  line("M65-73 L85-130 Q99-116 109-96", "#e0a47b", 1.3);
  line("M72-81 L85-114 L100-98 M86-125 L86-111", "#ddb48a", 1.18);
  line("M85-131 L85-147 M78-143 L91-144 L88-147 M80-143 L77-146", p.ink, 1.32);
  shape("M83-146 Q79-151 81-154 L85-151 Q89-153 89-149 L87-145Z", "#c48253", null, 0, 0, .6);

  // Plaster, exposed oak framing, and the cut-stone plinth.
  shape("M-102-104 L-22-81 L-22-2 L-102-27Z", "#f1d6a0", "#c9a274", -105, -1, 1.61);
  shape("M-22-81 L4-136 L34-105 L34-33 L-22-2Z", "#e8c994", "#ad8567", -135, -5, 1.47);
  shape("M-99-102 L-22-79 L-22-68 L-99-93Z M-21-78 L34-106 L34-98 L-21-69Z", "#92624c66", null, 0, 0, 0);
  const flecks = seededInk(922);
  for (let i = 0; i < 82; i++) {
    const x = -97 + flecks() * 125, slope = x < -22 ? (x + 97) * .28 : 20 - (x + 22) * .52;
    const y = -89 + slope + flecks() * 47;
    line(`M${x} ${y} l${.7 + flecks() * 1.9} -.5`, i % 4 ? "#a48161" : "#fff1c8", .56, .39);
  }
  farmhouseStone(a, "M-102-38 L-22-13 L-22-2 L-102-27Z", -102, -39, 81, 14, .312, 295);
  farmhouseStone(a, "M-22-13 L34-44 L34-33 L-22-2Z", -22, -14, 57, 14, -.553, 83);
  line("M-101-102 L-101-38 M-23-80 L-23-13 M33-103 L33-44 M-101-48 L-23-23 L34-53", "#6e4634", 3.1);
  line("M-100-98 L-100-47 M-22-78 L-22-20 M32-98 L32-53 M-98-48 L-25-25 L31-54", "#c48a61", .95);
  line("M-92-93 L-99-80 M-25-68 L-36-84 M-20-65 L-10-84 M25-96 L32-86", "#80523a", 2.4);
  hatch(a, -99, -41, 5, 2.4);
  hatch(a, 18, -52, 5, 2.1);

  tiledRoof(a, [-76, -158], [4, -137], [-107, -104], [-23, -79], 10, 11, 395);
  shape("M-25-81 L4-140 Q14-134 37-106 L36-101 L5-130 L-18-81 L-22-75Z", "#a56543", "#663b30", -141, -75, 1.38);
  line("M-23-81 L5-138 Q18-128 34-107", "#eaa47b", 1.5);
  line("M-16-89 L5-125 L28-104 M5-130 L5-112 M-18-82 L31-106", "#8c5539", 1.74);
  for (let i = 0; i < 8; i++) {
    const x = -99 + i * 10, y = -102 + i * 3;
    line(`M${x} ${y} l-.1 3.8`, "#653e31", 1.8);
  }
  farmhouseStone(a, "M-55-137 L-56-169 L-35-174 L-33-140 L-41-131Z", -56, -177, 25, 51, -.24, 538);
  shape("M-41-165 L-35-170 L-33-140 L-41-131Z", "#5d494447", null, 0, 0, 0);
  shape("M-58-171 L-48-177 L-34-174 L-32-170 L-42-164 L-58-167Z", "#bba285", "#826c60", -178, -164, 1.14);
  shape("M-54-171 L-47-175 L-38-173 L-45-169Z", "#50433d", null, 0, 0, .51);
  line("M-56-166 L-42-163 L-34-169 M-53-142 L-44-139", "#e0c698", .91);

  for (const window of FARMHOUSE_WINDOWS.slice(0, 3)) farmhouseWindow(a, window, false);
  farmhouseFlowers(a, -90, -55, .30, 54);
  farmhouseFlowers(a, 5, -44, -.52, 93);

  // The porch overlaps the stone base, with a recessed front door behind its posts.
  shape("M-71-31 L-23-16 L-34 1 L-82-14Z", "#c09162", "#9d6745", -31, 3, 1.18);
  shape("M-82-14 L-34 1 L-34 6 L-82-9Z", "#896044", null, 0, 0, 1);
  line("M-79-13 L-34 1 M-72-20 L-28-5 M-66-26 L-24-13", "#6e4535", .91);
  shape("M-59-28 L-59-53 Q-58-59-48-56 Q-36-53-35-47 L-35-21Z", "#9d7953", "#644434", -59, -22, 1.55);
  shape("M-56-28 L-56-51 Q-47-54-38-47 L-38-23Z", "#a16b47", "#694133", -55, -23, .88);
  line("M-53-38 L-53-29 M-48-37 L-48-27 M-43-37 L-43-25", "#d3a473", .66);
  farmhouseWindow(a, FARMHOUSE_WINDOWS[4], false);
  oval(-42, -32, 1.5, 1.52, "#e4b366", -.15, .5);
  tiledRoof(a, [-73, -77], [-23, -61], [-88, -61], [-34, -45], 4, 8, 634);
  line("M-86-60 L-34-44 M-33-45 L-23-59", "#d19264", 1.46);
  for (const [x, y] of [[-81, -57], [-37, -44]]) {
    shape(`M${x} ${y} l4 1 v42 l-4 -1Z`, "#b38358", "#774e38", y, y + 41, .89);
    line(`M${x + 1} ${y + 2} v37 m3 -32 l6 -5`, "#e0ad75", .89);
  }
  shape("M-64-9 L-46-3 L-54 9 L-73 3Z", "#b48357", "#845337", -8, 8, .97);
  line("M-67-5 L-49 1 M-70-1 L-52 5 M-73 2 L-54 8", "#53392f", 1.05);
  line("M-67-4 L-50 2 M-70 0 L-53 6", "#e3b181", .91);

  // Firewood, a coopered rain barrel, and ivy leaning out over the wall.
  shape("M-100-31 L-84-27 L-84-17 L-101-21Z", "#72503b", null, 0, 0, .85);
  for (const [x, y] of [[-97, -24], [-91, -22], [-86, -20], [-95, -29], [-89, -27], [-92, -33]]) {
    line(`M${x - 4} ${y - 2} l4 2`, "#865939", 4.4);
    oval(x, y, 2.65, 2.44, "#d2a26c", .12, .52);
    oval(x + .05, y, .93, .87, "#8d5d41", .12, 0);
  }
  shape("M35-44 Q49-47 54-38 L52-23 Q44-17 37-24 Q33-34 35-44Z", "#bd915f", "#785538", -46, -20, .92);
  oval(44.4, -42, 8.8, 4.25, "#654838", .15, .77);
  oval(44.5, -42.2, 6.6, 2.5, "#697a70", .16);
  line("M39-38 Q38-30 40-24 M44-37 L44-22 M49-37 Q50-31 48-23", "#684b37", .77);
  line("M35-36 Q44-31 54-35 M37-26 Q43-21 52-26", "#514641", 1.65);
  farmhouseIvy(a);
  hatch(a, -79, -10, 3, 2.25);
  hatch(a, 65, -18, 3, 2.5);
}

const ANIMAL_HOUSE_DOOR = "M-43-25 L-43-54 Q-42-68-24-64 Q-6-60-5-44 L-5-15Z";
const ANIMAL_HOUSE_LANTERN = [7, -51] as const;
const LANTERN_GLASS = "M-3.4-4.1 L3.4-4.8 L2.5 3.5 L-2.7 4Z";

function cedarCourses(a: Artist, outline: string, x: number, y: number, width: number, height: number, slope: number, shaded: boolean, seed: number) {
  const { g, p, shape, line, oval } = a;
  const face = new Path2D(outline), rand = seededInk(seed);
  const colors = shaded ? ["#896249", "#957055", "#8f654a", "#9e7654"] : ["#b38358", "#c08c60", "#bb895f", "#ce9d6a"];
  shape(face, colors[1], p.woodDark, y, y + height, 1.25);
  g.save();
  g.clip(face);
  g.transform(1, slope, 0, 1, x, y);
  for (let row = 0; row < height; row += 7) {
    const lip = row + 6.6;
    shape(`M-2 ${row} Q${width * .53} ${row - .7} ${width + 3} ${row} L${width + 3} ${lip} Q${width * .56} ${lip + .5} -2 ${lip}Z`,
      colors[Math.floor(rand() * colors.length)], null, 0, 0, 0);
    line(`M-2 ${lip} Q${width * .56} ${lip + .5} ${width + 3} ${lip}`, p.woodDark, .88, .8);
    const seam = 5 + rand() * (width - 10);
    line(`M${seam} ${row + .7} l-.5 5 M${seam - 16} ${row + 3.2} q7 -1 13 -.35`, p.woodDark, .63, .74);
    line(`M${seam + 3} ${row + 2} q12 -.7 25 -.25`, p.paper, .65, shaded ? .24 : .46);
    if (row % 14 === 0) oval(rand() * width, row + 3.3, 2.45, .68, p.woodDark, -.1);
  }
  g.restore();
}

function timberPost(a: Artist, x: number, top: number, bottom: number, shaded = false) {
  const { g, p, shape, line, oval } = a;
  const outline = new Path2D(`M${x - 4} ${top + 2} l4 -3 5 1 -1 7 1 2 -1 3 1 5 L${x + 4} ${bottom - 1} l-4 2 -5 -1Z`);
  shape(outline, shaded ? p.wood : p.woodLight, p.woodDark, top, bottom, 1.1);
  g.save();
  g.clip(outline);
  line(`M${x - 1} ${top + 2} Q${x + 1} ${(top + bottom) / 2} ${x - 2} ${bottom - 2}`, p.paper, .72, shaded ? .29 : .48);
  line(`M${x + 2} ${top + 13} q-2 9 -1 17 m-4 5 q2 6 1 14`, p.woodDark, .8, .81);
  oval(x + .3, top + 10, 1.05, 1.36, p.ink);
  hatch(a, x - 3, bottom - 3, 3, 1.25);
  g.restore();
}

function hangingLantern(a: Artist, [x, y]: InkPoint, lit = false) {
  const { g, p, shape, line, oval } = a;
  g.save();
  g.translate(x, y);
  if (!lit) {
    line("M-4-11 Q0-13 1-8 l-.5 2", p.ink, 1.15);
    shape("M-5-4 L-.5-8 L5-5 L4 5 Q0 7-4 5Z", "#a8814c", p.woodDark, -8, 7, .92);
  }
  if (lit) g.clip(new Path2D(LANTERN_GLASS));
  const glass = lit ? "M-2.9-3.8 L-.4-4.6 V-.6 L-2.6-.5Z M.6-4.6 L3.1-3.8 L2.9-.6 H.6Z M-2.6 .6 L-.4 .5 V3.7 L-2.4 3.1Z M.6 .5 H2.8 L2.5 3.1 L.6 3.7Z"
    : LANTERN_GLASS;
  shape(glass, lit ? p.cream : "#efba6d", lit ? "#db8c41" : "#ae7747", -5, 4, 0);
  if (!lit) oval(-.46, .4, 1.35, 2.55, "#f4d292", .13);
  if (!lit) line("M.1-4.3 L.1 3.7 M-3.1.5 L3 .1", p.woodDark, .66, .76);
  g.restore();
}

function paintHayBale(a: Artist, x: number, y: number, scale: number) {
  const { g, p, shape, line } = a;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  shape("M-14-10 Q-11-16 4-15 L14-11 L16-3 Q15 1 9 2 L-12-1 Q-16-3-14-10Z", "#e1b258", "#aa713c", -14, 3, .85);
  shape("M-14-10 Q-12-15 4-15 Q11-15 14-11 Q10-7 2-7Z", "#edc56f", p.wheat, -15, -7, .4);
  line("M-8-14 Q-4-12-3-8 L-4 0 M4-15 Q9-13 10-9 L9 1", "#78563b", 1.05);
  line("M-11-8 q3 2 5 1 m4 2 l7 2 m-18-1 l7 1 m9-8 l4 1 m-9-4 l4 1 m6 10 l5-2", p.cream, .74, .79);
  line("M-14-5 l-3 1 m3-4 l-3-1 M12-6 l6-2 m-5 5 l4-.5", "#ab773c", .68);
  g.restore();
}

function paintAnimalHouse(a: Artist) {
  const { g, p, shape, line, oval } = a;
  cedarCourses(a, "M-70-88 L22-62 L22-8 L-70-33Z", -70, -88, 92, 57, .282, false, 67);
  cedarCourses(a, "M22-62 L47-103 L68-91 L68-35 L22-8Z", 22, -91, 46, 85, -.58, true, 109);
  farmhouseStone(a, "M-70-41 L22-15 L22-5 L-70-31Z", -71, -42, 95, 12, .282, 336);
  farmhouseStone(a, "M22-15 L68-42 L68-32 L22-5Z", 21, -15, 49, 13, -.585, 969);
  line("M-68-39 L21-14 L67-41", p.paper, .85, .43);
  timberPost(a, -68, -89, -30);
  timberPost(a, 22, -65, -6);
  timberPost(a, 67, -92, -32, true);
  line("M-65-82 l15 17 M23-57 l-14 8 M26-56 l15-17 M64-84 l-12 25", p.woodDark, 2.65);
  hatch(a, -61, -76, 4, 2.1);
  hatch(a, 28, -44, 5, 2.2);

  shape("M-50-27 L-50-54 Q-50-76-25-72 Q3-67 2-44 L2-13Z", p.woodLight, "#976244", -71, -13, 1.28);
  shape(ANIMAL_HOUSE_DOOR, "#49332b", "#765135", -66, -12, .9);
  g.save();
  g.clip(new Path2D(ANIMAL_HOUSE_DOOR));
  line("M-37-69 L-38-38 M-28-65 L-29-37 M-19-63 L-19-35 M-10-56 L-10-31", "#9e6e48", .8, .65);
  shape("M-47-36 Q-38-42-26-36 Q-15-37-6-28 L-3-14 L-48-21Z", "#c58a40", "#e0ad55", -40, -19, 0);
  const straw = seededInk(817);
  for (let i = 0; i < 42; i++) {
    const x = -46 + straw() * 44, y = -38 + (x + 45) * .23 + straw() * 18;
    line(`M${x} ${y} q2 -2 ${2 + straw() * 5} ${1 - straw() * 3}`, i % 4 ? "#efc475" : p.woodDark, .65, .84);
  }
  g.restore();
  line("M-48-30 L-47-53 Q-46-72-27-69 M-28-71 l-2 6 M-44-61 l4 3 M-11-62 l-3 5 M-48-41 l5 1 M-3-36 l5 1",
    p.ink, .85, .68);
  line("M-44-25 L-5-14", "#e3aa64", 1.2);
  hangingLantern(a, ANIMAL_HOUSE_LANTERN);

  g.save();
  g.translate(47, -76);
  g.rotate(-.48);
  oval(0, 0, 8.6, 8, "#a87b54", 0, 1.2);
  oval(0, 0, 6.15, 6.1, p.woodDark, 0, .66);
  line("M-4-3 L4-3 M-5 0 L5 0 M-4 3 L4 3", p.woodLight, 1.15);
  line("M-5-5 Q0-9 5-5", p.paper, .74, .65);
  g.restore();

  tiledRoof(a, [-45, -130], [48, -104], [-76, -89], [22, -61], 7, 11, 272, true);
  shape("M47-105 L72-95 L70-89 L49-98 L24-58 L18-61Z", "#b35f48", "#86483a", -105, -59, 1.23);
  shape("M-76-89 Q-34-79 22-62 L23-58 Q-25-71-76-85Z", p.red, "#985140", -90, -57, .94);
  line("M-74-89 Q-20-75 21-62 M22-61 L48-102 L68-93", "#dfa075", 1.15, .92);
  line("M-47-131 Q-2-119 49-104", p.ink, 4.3);
  line("M-47-131 Q-2-119 49-104", "#b78559", 2.3);
  line("M-46-132 Q-1-120 48-105", "#e0b180", .8);
  hatch(a, 27, -63, 3, 2);

  shape("M-8-17 L10-12 L8-7 L4-6 L3-2 L1-1 L0 3 L-4 8 L-25 3 L-23 0 L-19-2 L-18-5 L-14-7 L-13-11Z",
    p.woodLight, p.wood, -18, 8, 1.12);
  line("M-11-10 L7-5 M-15-5 L4 0 M-20 0 L0 5 M-16 3 Q-10-2-5-8", p.woodDark, .95);
  line("M-9-11 L5-7 M-13-6 L1-2 M-18-1 L-3 3", p.paper, .65, .6);
  paintHayBale(a, -59, -22, .91);
  paintHayBale(a, -63, -29, .68);
  g.save();
  g.translate(-39, -15);
  shape("M-8-11 Q-1-13 8-11 L6-1 Q0 2-6-1Z", p.woodLight, p.woodDark, -12, 0, .75);
  oval(0, -10.8, 7.5, 2.7, p.woodDark, 0, .72);
  oval(.3, -10.7, 5.5, 1.42, p.deep);
  line("M-5-10 Q-9-24 4-19 Q9-17 7-10 M-7-6 Q0-3 7-6 M-5-2 Q0 0 5-2", p.ink, .86);
  line("M-3-11 Q0-12 3-11.2", p.pond, .72);
  g.restore();
}

function paintAnimalHouseLights(a: Artist) {
  const { g, shape } = a;
  g.save();
  const door = new Path2D(ANIMAL_HOUSE_DOOR);
  g.clip(door);
  const amber = g.createRadialGradient(-24, -34, 2, -24, -34, 29);
  amber.addColorStop(0, "#ffb45491");
  amber.addColorStop(.58, "#ee8d4254");
  amber.addColorStop(1, "#c7742b00");
  g.fillStyle = amber;
  g.fill(door);
  shape("M-43-26 Q-37-35-28-32 Q-18-31-6-23 L-6-16Z", "#edaf6649", null, 0, 0, 0);
  g.restore();
  hangingLantern(a, ANIMAL_HOUSE_LANTERN, true);
}

function paintCrate(a: Artist) {
  const { p, shape, line } = a;
  shape("M-14-16 L-7-21 L14-20 L18-15 L15-2 L8 1 L-13-1Z", p.woodLight, p.wood, -21, 1, 1);
  shape("M11-15 L18-15 L15-2 L8 1Z", p.wood, p.woodDark, -15, 1, .55);
  line("M-13-16 L11-15 M-13-10 L10-9 M-12-5 L9-4 M-9-15 L-8-2 M7-14 L5-2 M-6-13 L4-4", p.woodDark, .9);
  line("M-12-14 L8-13 M-7-20 L12-19", p.cream, .85, .75);
}

function paintFishingBooth(a: Artist) {
  const { g, p, shape, line, oval } = a;
  timberPost(a, -65, -44, -14);
  timberPost(a, -12, -35, -5, true);
  timberPost(a, 27, -19, 6);
  timberPost(a, 65, -38, -15, true);
  line("M-58-29 l30 19 M33-8 l24-17", p.woodDark, 2.8);
  const deck = new Path2D("M-75-32 L-35-58 L72-33 L31-10 Q-18-17-75-32Z");
  shape(deck, "#c39c70", "#9a7354", -56, -9, 1.22);
  g.save();
  g.clip(deck);
  for (let i = 0; i < 13; i++) {
    const x = -78 + i * 10, y = -32 + i * 2.08;
    line(`M${x} ${y} q17 -12 40 -26`, p.woodDark, .83, .78);
    line(`M${x + 3} ${y - 1} q20 -14 33 -21`, p.paper, .76, .48);
    line(`M${x + 9} ${y - 7} q7 -4 12 -8`, p.woodDark, .52, .7);
    oval(x + 2.5, y - 1, .9, .65, p.ink, -.45);
  }
  g.restore();
  shape("M-75-32 Q-14-18 31-10 L72-33 L71-27 L31-4 Q-16-11-74-26Z", "#ab8157", p.woodDark, -33, -4, 1);
  line("M-72-30 Q-16-18 30-9 L68-30 M-69-27 l29 7 M-23-15 l27 6 M33-7 l31-17", p.paper, .66, .57);
  hatch(a, 37, -10, 5, 2.2);

  shape("M-64-96 L-32-117 L68-92 L68-35 L33-17 L-64-40Z", "#8a654d", "#5b4438", -117, -17, 1.35);
  cedarCourses(a, "M33-76 L68-96 L68-35 L33-17Z", 33, -76, 35, 63, -.56, true, 421);
  cedarCourses(a, "M-63-58 L32-36 L32-17 L-63-40Z", -63, -58, 95, 21, .233, false, 43);
  shape("M-60-93 L30-70 L30-39 L-60-61Z", "#6f503f", "#574137", -94, -37, 1.05);
  line("M-54-91 l-.5 31 M-43-88 l-.4 33 M-32-85 v32 M-10-79 l-.6 32 M9-75 l-.4 32",
    "#a17a55", .72, .74);
  line("M-51-72 L18-54 M-53-69 L17-51", p.woodLight, 1.24, .73);
  shape("M-36-66 l5-2 6 2 -1 4 -9-1Z M-13-61 l2-6 5 1 1 6 -4 2Z", "#9da48a", p.deep, -69, -58, .55);
  shape("M-64-62 L32-40 L36-37 L32-33 L-64-55Z", "#c59463", p.wood, -62, -34, 1.1);
  line("M-62-60 L30-39", p.cream, .83, .73);
  timberPost(a, -64, -96, -32);
  timberPost(a, 32, -74, -12);
  timberPost(a, 68, -93, -33, true);
  line("M-61-89 l16 18 M30-66 l-15 9 M36-68 l12-15 M65-85 l-13 23", p.woodDark, 2.2);

  const net = new Path2D("M48-50 Q51-61 59-59 Q65-57 62-49 Q59-39 52-40 Q45-41 48-50Z");
  line("M57-59 Q59-67 64-79", p.ink, 2.3);
  line("M57-59 Q59-67 64-79", "#bf915e", 1.2);
  shape(net, "#896c53", null, 0, 0, .85);
  g.save();
  g.clip(net);
  for (let i = -1; i < 6; i++) {
    line(`M${47 + i * 3} -61 l13 24 M${58 + i * 3} -62 l-15 24`, "#d1b285", .63, .79);
  }
  g.restore();
  line("M48-50 Q52-61 59-59 Q64-58 62-52", "#d6af77", 1.22);

  shape("M-51-109 L-31-130 L73-103 L68-88 L47-82Z", "#9b7555", "#725743", -130, -83, 1.25);
  line("M-29-129 Q19-117 71-102 M-33-125 Q18-113 68-99 M-20-125 l-8 11 M4-119 l-8 11 M28-113 l-7 11 M51-107 l-7 11",
    p.woodDark, .9, .8);
  const awning = (u: number, v: number): InkPoint => [
    -52 + 103 * u - v * (22 - 3 * u),
    -112 + 28 * u + v * (18 + 2 * u),
  ];
  shape(`M${awning(0, 0)} L${awning(1, 0)} L${awning(1, 1)} L${awning(0, 1)}Z`, p.cream, "#b7a078", -112, -62, 1.4);
  for (let i = 0; i < 9; i++) {
    const u = i / 9, next = (i + 1) / 9;
    const top = awning(u, 0), nextTop = awning(next, 0);
    const left = awning(u, 1), right = awning(next, 1), middle = awning((u + next) / 2, 1);
    const jade = i % 2 === 0;
    shape(`M${top} L${nextTop} L${right} l-.4 5 Q${middle[0]} ${middle[1] + 8} ${left[0] - .4} ${left[1] + 4} L${left}Z`,
      jade ? "#85b3a0" : "#f3e1b1", jade ? "#568478" : "#cbb48a", top[1], right[1] + 6, 0);
    line(`M${top} Q${awning(u + .016, .5)} ${left} l-.4 4 M${left[0] - .4} ${left[1] + 4} Q${middle[0]} ${middle[1] + 8} ${right[0] - .4} ${right[1] + 5}`,
      p.ink, .69, .68);
    line(`M${awning(u + .045, .12)} Q${awning(u + .07, .4)} ${awning(u + .063, .69)}`, p.paper, .7, .57);
  }
  line("M-53-112 Q-4-100 51-84 L32-64", p.ink, 1.25);
  line("M-73-94 Q-21-82 32-64", "#675f4b", 1.06);

  line("M-44-83 l-.4 9 M-26-79 l-.5 10", p.ink, .99);
  shape("M-49-76 Q-37-76-22-70 L-23-58 Q-36-58-49-64Z", "#d5aa73", "#ab7d52", -77, -58, .95);
  shape("M-43-69 Q-35-73-30-65 L-25-67 L-26-61 L-31-64 Q-38-62-43-69Z", p.deep, "#537d68", -71, -61, .36);
  oval(-39, -68, .85, .74, p.cream);
  line("M-47-74 Q-34-72-24-69", p.paper, .72, .61);
  hangingLantern(a, FISHING_BOOTH_LANTERN);

  g.save();
  g.translate(-46, -23);
  g.scale(.64, .64);
  paintCrate(a);
  line("M-7-8 l5 .5 1 2 -5-.3Z", p.cream, 1.15);
  g.restore();
  const creel = new Path2D("M-19-31 Q-10-36-1-30 Q3-22-2-17 Q-13-13-19-20 Q-21-26-19-31Z");
  shape(creel, "#d7aa6b", "#966339", -34, -17, .88);
  g.save();
  g.clip(creel);
  for (let y = -32; y < -15; y += 2.4) {
    line(`M-21 ${y} Q-11 ${y + 5} 2 ${y - 1}`, "#805a3b", .73, .87);
  }
  for (let x = -19; x < 1; x += 3) {
    line(`M${x} -33 q-2 6 1 15`, p.cream, .68, .61);
  }
  g.restore();
  oval(-10.1, -30.8, 9.1, 3.2, "#cfa46e", .15, .64);
  line("M-16-31 Q-19-43-11-43 Q-4-43-4-31", p.ink, 1.55);
  line("M-16-32 Q-18-43-11-42 Q-5-42-4-32", "#d4ad77", .78);
  line("M-11-29 l-.4 6", p.woodDark, 1.22);

  for (let i = 0; i < 4; i++) {
    const knot = new Path2D();
    knot.ellipse(8, -15, 9.7 - i * 1.65, 3.75 - i * .65, -.28, 0, TAU);
    g.strokeStyle = p.woodDark;
    g.lineWidth = 1.65;
    g.stroke(knot);
    g.strokeStyle = "#d8b784";
    g.lineWidth = .78;
    g.stroke(knot);
  }
  line("M13-14 q9-2 9 2 q-1 3-6 3", p.ink, 1.65);
  line("M13-14 q9-2 9 2 q-1 3-6 3", "#d8b784", .89);

  for (const [rod, thread, grip, reelX, reelY] of [
    ["M24-12 Q18-40 12-72", "M12-72 Q10-57 14-48", "M24-12 l-3-12", 20, -29],
    ["M34-16 Q29-51 25-79", "M25-79 Q32-61 28-48", "M34-16 l-2-12", 31, -34],
  ] as const) {
    line(rod, p.ink, 2.05);
    line(rod, "#d3b775", 1.16);
    line(thread, "#e2cb96", .57, .83);
    line(grip, p.woodDark, 2.48);
    oval(reelX, reelY, 2.75, 2.3, "#a98050", -.18, .76);
    oval(reelX, reelY, .83, .76, p.cream);
  }
}

function paintSack(a: Artist, flour = false) {
  const { p, shape, line, g } = a;
  const cloth = flour ? "#fff1cf" : "#dbab67";
  const shade = flour ? "#cab088" : "#9b6b43";
  shape("M-3-25 Q-9-28-9-33 Q2-30 9-34 Q10-30 5-25 Q8-21 12-17 Q19-10 14-3 Q11 2-2 1 Q-18 1-16-8 Q-16-15-8-22Z",
    cloth, shade, -34, 1, 1);
  line("M-6-25 Q1-23 6-26 M5-25 Q13-25 11-18 M3-24 l3 6 M-12-7 Q-10-14-5-16 M10-4 Q4-1-4-2", p.woodDark, .9, .86);
  g.save();
  g.translate(-10, -4);
  hatch(a, 0, 0, 4, 1.7);
  g.restore();
  if (flour) {
    shape("M-7-14 Q0-17 7-14 L7-7 Q0-4-7-8Z", "#f8e3ad", null, 0, 0, .45);
    line("M0-7 L1-14 m-1 5 l-3-3 m4 1 l3-2", "#98744d", .9);
  } else {
    line("M-8-10 Q0-8 8-11 M-8-8 Q0-6 8-9", "#8c6642", .6, .69);
  }
}

function paintWaterTower({ g, shape, line, oval }: Artist) {
  const p = STYLE_B;

  // The four footings follow the projected foundation diamond.
  for (const [x, y] of [[1, -14], [-38, 1], [38, 1], [1, 17]]) {
    shape(`M${x - 9} ${y}l9 -4l10 4v3l-10 4l-9 -4Z`, p.woodDark, null, 0, 0, .9);
    shape(`M${x - 9} ${y}l9 -4l10 4l-10 4Z`, p.woodLight, null, 0, 0, .8);
  }
  shape("M-7 -76L1 -77L7 -15L0 -12L-5 -15Z", p.woodDark);
  shape("M-37 -65L29 -19L28 -13L-39 -58Z", p.woodDark);
  shape("M33 -65L-30 -17L-32 -11L35 -58Z", p.wood);
  shape("M-31 -71L-22 -69L-34 1L-42 2L-44 -1Z", p.woodLight, p.wood, -70, 2);
  shape("M24 -69L33 -71L44 -2L40 2L33 1Z", p.wood, p.woodDark, -71, 2);
  shape("M-28 -64L31 -10L31 -3L-32 -57Z", p.wood);
  shape("M28 -62L-31 -6L-30 1L32 -55Z", p.woodLight, p.woodDark, -62, 1);
  shape("M-7 -65L3 -65L8 15L2 19L-5 16Z", p.wood, p.woodDark, -65, 19);
  line("M-4 -49L0 13M-36 -25L-40 -1M35 -28L39 -5", p.woodLight, .85, .75);
  shape("M-43 -75Q-1 -64 42 -75L43 -65Q1 -53 -43 -66Z", p.woodDark);

  const tank = new Path2D("M-47 -101Q-46 -111 0 -111Q46 -111 47 -101L45 -73Q44 -62 0 -61Q-45 -62 -46 -73Z");
  const cedar = g.createLinearGradient(-47, 0, 47, 0);
  cedar.addColorStop(0, p.wood);
  cedar.addColorStop(.28, p.woodLight);
  cedar.addColorStop(.60, p.wood);
  cedar.addColorStop(1, p.woodDark);
  shape(tank, p.wood, null, 0, 0, 1.5);
  g.save();
  g.clip(tank);
  g.fillStyle = cedar;
  g.fillRect(-49, -113, 98, 54);
  const rand = seededInk(1839);
  for (let x = -42; x <= 42; x += 7) {
    line(`M${x} -108q-1 21 0 49`, p.woodDark, .85, .68);
    const y = -94 + rand() * 24;
    line(`M${x + 2} ${y}l.6 6`, p.paper, .75, .42);
  }
  for (const y of [-96, -72]) {
    line(`M-47 ${y}C-32 ${y + 12} 32 ${y + 12} 47 ${y}`, p.ink, 4.8);
    line(`M-47 ${y - 1}C-32 ${y + 11} 32 ${y + 11} 47 ${y - 1}`, p.woodLight, .8, .53);
  }
  g.restore();

  const roof = new Path2D("M0 -131Q-22 -111 -54 -99Q-50 -94 -30 -91Q12 -84 53 -97Q54 -99 49 -101Q23 -111 0 -131Z");
  shape(roof, p.woodLight, p.woodDark, -131, -91, 1.5);
  g.save();
  g.clip(roof);
  for (let course = 0; course < 4; course++) {
    const y = -124 + course * 8;
    const span = 10 + course * 15;
    line(`M${-span} ${y - 2}Q-12 ${y + 7} 0 ${y + 6}Q24 ${y + 7} ${span} ${y - 3}`, p.ink, .9, .66);
    for (let x = -span + 4 + (course % 2) * 4; x < span; x += 8) {
      const lip = y + 5 - 5 * (x / span) ** 2 + rand() * 1.8;
      line(`M${x * .71} ${lip - 7}L${x} ${lip}l2 -.4`, p.woodDark, .82, .76);
      line(`M${x - 3} ${lip + 1}l2 .25`, p.woodLight, .78, .65);
    }
  }
  g.restore();
  oval(0, -131, 3.6, 2.1, p.woodDark, 0, .85);
  oval(-.5, -133, 1.6, 2.4, p.woodLight, 0, .85);

  shape("M-32 -66L-29 -66L-42 6L-45 7ZM-24 -64L-21 -64L-34 9L-37 9Z", p.woodLight, null, 0, 0, .86);
  for (let i = 0; i < 11; i++) {
    const x = -32 - i * 1.15, y = -61 + i * 6.15;
    line(`M${x} ${y}l8 2`, p.ink, 2.7);
    line(`M${x} ${y - .25}l8 2`, p.woodLight, 1.3);
  }
  shape("M30 -88Q33 -90 35 -87L35 -72L31 -71Z", "#c39a54", null, 0, 0, .85);
  line("M32.5 -86L33 -75", p.pond, 1.45);
  shape("M31 -73L37 -74L40 -70L41 -65L37 -64L36 -69L31 -69Z", "#bd9250", null, 0, 0, .85);
  oval(...WATER_TOWER_OUTLET, 1.25, 1.8, p.pond, .14, .75);
}

function paintWarehouse(a: Artist) {
  const { g, p, shape, line, oval } = a;
  shape("M-62-27 L-20-51 L78-37 L78-16 L34 1 L-62-8Z", "#c5a381", "#82776a", -48, 1, 1.5);
  shape("M-62-20 L34-3 L78-22 L78-15 L34 2 L-62-8Z", "#a6927c", "#73645a", -22, 2, .86);
  line("M-61-15 L34 0 M-49-18 l-1 7 M-31-15 v7 M-11-11 l-1 7 M9-9 v7 M27-5 v5 M37-4 l39-16 M54-11 v5 M66-17 v6",
    "#5f564d", .92, .85);
  shape("M-59-101 L-18-121 L74-96 L75-24 L34-7 L-59-25Z", "#d4aa76", "#96704f", -118, -6, 1.32);
  shape("M-59-101 L-16-118 L-16-49 L-59-25Z", "#b68e65", "#815d47", -111, -25, .88);
  shape("M34-89 L74-97 L75-24 L34-7Z", "#bc925f", "#8c674b", -96, -7, .98);
  for (let i = 0; i < 7; i++) {
    const x = 38 + 5 * i;
    line("M" + x + " " + (-91 - i) + " l1 63", "#77533f", .74 + (i % 3) * .16, .77);
  }
  line("M37-14 L72-29 M37-81 L71-92 M43-20 l26-60 M-58-31 l36-60", "#795341", 2.3);
  shape("M-55-78 L31-62 L31-10 L-55-27Z", "#4f3b33", "#302a28", -78, -11, 1.09);
  line("M-54-77 L29-62 M-50-30 L31-14", "#8a6145", 2.2);
  g.save();
  g.translate(-5, -26);
  g.scale(.58, .58);
  paintSack(a);
  g.translate(18, -14);
  paintSack(a, true);
  g.translate(-10, 22);
  paintCrate(a);
  g.restore();
  for (const [left, top, width] of [[-57, -77, 39], [11, -65, 23]]) {
    const right = left + width, edge = width * .18;
    shape(`M${left} ${top} l${width} ${edge} v47 l${-width} ${-edge}Z`,
      "#b58356", "#865a40", top, top + 50, 1.14);
    for (let x = left + 5; x < right - 2; x += 6) {
      line(`M${x} ${top + (x - left) * .18 + 1} v44`, p.woodDark, .77, .76);
    }
    line(`M${left + 2} ${top + 4} l${width - 4} ${edge} m${4 - width} 32 l${width - 4} ${edge} M${left + 3} ${top + 37} L${right - 3} ${top + 7 + edge}`,
      "#674736", 2.05);
    oval(right - 5, top + 25 + edge, 1.15, 1.8, p.ink);
  }
  shape("M-61-85 L37-67 L37-62 L-61-80Z", p.woodLight, p.woodDark, -85, -62, 1.15);
  line("M-58-82 L34-65", "#513c33", 1.5);
  for (const [x, y] of [[-49, -80], [-26, -76], [15, -69], [29, -67]]) oval(x, y, 1.4, 1.25, "#473a34");

  shape("M-70-100 L-31-137 L11-142 L82-107 L38-92 L-25-105Z", "#776c5d", "#524a47", -142, -92, 1.55);
  shape("M-31-137 L11-142 L82-107 L43-101Z", "#8b8170", "#625652", -142, -101, .78);
  shape("M-70-100 L-31-137 L43-101 L38-92 L-25-105Z", "#7f7769", "#514946", -138, -92, .8);
  line("M-60-110 L-20-121 L56-98 M-49-120 L-26-130 L70-104 M-64-103 Q-20-115 44-96 M-18-139 L56-105 M-1-141 L68-108",
    "#443f3e", 1.1, .77);
  line("M-69-101 L-32-136 L42-101 L79-107 M-26-132 L8-138", "#c5ae86", 1.22, .82);
  g.save();
  g.clip(new Path2D("M-67-102 L-31-136 L11-141 L80-107 L38-93 L-25-105Z"));
  for (let row = 0; row < 5; row++) {
    for (let x = -62 + (row % 2) * 6; x < 84; x += 12) {
      const y = -134 + row * 7 + Math.max(0, x + 12) * .26;
      line(`M${x} ${y} l-3 5 l9 2`, p.ink, .81, .64);
      line(`M${x + 1} ${y + 1} l-2 3`, "#c5ae86", .72, .62);
    }
  }
  g.restore();
  shape("M-30-108 L-14-125 L4-105 L4-88 L-30-94Z", "#c69968", p.wood, -125, -88, 1.12);
  shape("M-23-96 L-23-110 L-10-117 L-3-106 L-3-92Z", "#695043", "#453731", -117, -92, .85);
  line("M-19-108 v11 M-15-111 v15 M-10-112 v17 M-6-107 v13", "#a27a54", .75);
  shape("M-24-118 L-4-114 L-13-108 L-33-111Z", p.woodLight, p.woodDark, -118, -107, .75);
  line("M-30-112 L-30-99 M-30-94 v7 m-2 0 q0 4 3 3 q2-1 1-3", "#4c403b", 1.1);
  oval(-30, -98, 2.7, 3.4, "#a99b81", 0, .64);

  shape("M-63-75 L35-59 L46-64 L46-58 L35-53 L-63-69Z", p.woodLight, p.woodDark, -75, -53, 1.2);
  line("M11-62 V-43 q4 5 7 0 l-1-3 M-47-71 L-58-51 M32-58 L24-39", p.ink, 1.2);
  shape("M-75-32 L-57-35 L50-17 L51-9 L28 3 L-75-15Z", p.woodLight, p.wood, -35, -1, 1.3);
  shape("M-75-20 L28-3 L51-13 L51-9 L28 3 L-75-15Z", p.wood, p.woodDark, -20, 0, .67);
  line("M-65-26 L25-11 M-68-23 L24-8 M-54-27 l9-5 M-25-22 l9-5 M7-16 l9-5 M24-12 l10-6", p.woodDark, .84, .85);
  for (const [x, y, scale] of [[-51, -20, .61], [-64, -20, .66]]) {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    paintSack(a);
    g.restore();
  }
  g.save();
  g.translate(38, -5);
  g.scale(.67, .67);
  paintCrate(a);
  g.restore();
  for (const [x, y, scale] of [[69, -17, .87], [57, -11, 1]]) {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    shape("M-9-18 Q0-22 9-18 Q13-10 8-1 Q0 2-8-1 Q-13-10-9-18Z", "#b58657", "#865740", -20, 0, .94);
    oval(0, -18, 9, 3.4, "#624534", 0, .68);
    for (const [cx, cy] of [[-4, -19], [0, -21], [4, -18]]) oval(cx, cy, 2.7, 2.1, p.brightRed, 0, .4);
    line("M-10-13 Q0-9 10-13 M-9-5 Q0-1 9-5", "#635952", 1.65);
    line("M-5-14 Q-6-9-4-3 M1-14 v12 M5-14 Q6-8 4-3", p.woodDark, .61);
    g.restore();
  }
  const [lampX, lampY] = WAREHOUSE_LANTERN;
  g.save();
  g.translate(lampX, lampY);
  line("M-6-7 Q-6-12 1-12 Q3-11 1-7", p.ink, 1.55);
  shape("M-5-5 L0-9 L5-5 L4 5 L-4 5Z", "#5c5044", "#453830", -9, 5, .91);
  shape("M-3-4 L3-4 L2 3 L-2 3Z", "#ffc578", "#ce9252", -4, 3, 0);
  line("M0-4 v7 M-3 0 h6", p.woodDark, .69);
  g.restore();
  hatch(a, -33, -17, 7, 2.9);
  hatch(a, 45, -19, 4, 3.2);
}

function paintLantern(a: Artist) {
  const { p, shape, line, oval } = a;
  shape('M-6 1 L-4-37 Q-2-41 9-41 L13-38 L13-35 Q4-37 1-34 L0 1Z',
    p.woodLight, p.woodDark, -42, 1, 1);
  line('M-3-1 L-1-34 Q2-39 8-39', p.pathLight, .91);
  line('M10-35 Q11-31 10-28', p.ink, 1.35);
  shape('M4-26 L10-31 L16-26 L14-14 L6-14Z', p.woodDark, p.ink, -31, -13, .82);
  shape('M6-25 L14-25 L13-16 L7-16Z', '#e9be80', '#be8b58', -26, -15, 0);
  oval(10,-20,2.02,3.12,p.paper);
  line('M10-25 L10-16 M6-20 L14-20',p.wood,.7,.72);
}

function paintFish(a: Artist, species: FishSpecies, stroke: number) {
  const { g, p, shape, line, oval } = a;
  const koi = species === "koi", trout = species === "trout";
  const color = FISH_CATALOG[species].accentColor;
  const flank = koi ? "#FFF4D8" : trout ? "#acd3ce" : color;
  const shade = koi ? "#c4bba2" : trout ? "#477d82" : "#a86740";
  const waist = trout ? 8 : 10;
  const tip = stroke * 2.8;
  shape(`M-15 0 Q-23 ${tip * .5} -32 ${tip - 11} Q-32 ${tip - 4} -29 ${tip} Q-29 ${tip + 4} -34 ${tip + (koi ? 13 : 10)} Q-25 ${tip + 8} -15 2Z`,
    koi ? "#fff1cf" : color, shade, tip - 12, tip + 12, .95);
  line(`M-18 1 Q-25 ${tip} -31 ${tip - 7} M-19 2 Q-26 ${tip + 4} -31 ${tip + 7}`, p.cream, .65, .82);
  shape("M3-5 Q-9-13-15-14 Q-14-7-9-3Z M5 5 Q-3 14-17 16 Q-10 9-8 3Z",
    koi ? "#f6e2c1" : color, shade, -14, 16, .75);
  line("M-5-6 l-8-6 M-3 7 l-10 6 M-6 7 l-5 2", p.cream, .64, .68);
  const body = new Path2D(`M-21 2 Q-12 ${-waist} 3 ${-waist} C13 ${-waist - 1} 23-6 25-1 Q27 3 20 7 Q2 ${waist + 5} -21 2Z`);
  shape(body, flank, shade, -7, 12, 1.22);
  g.save();
  g.clip(body);
  if (koi) {
    shape("M16-13 Q21-10 19-7 Q13-3 17 3 Q17 7 7 6 Q6 1 7-2 Q12-10 8-12Z M-6-13 Q3-8-3-3 Q-7 0-3 5 Q-2 10-9 10 Q-14 6-13 1 Q-16-3-14-7Z",
      color, "#b24e40", -9, 8, 0);
    shape("M-19-2 Q-13 0-17 4 L-24 5Z", "#d87653", null, 0, 0, 0);
  } else if (trout) {
    const rand = seededInk(520);
    line("M-20 3 Q-2-3 16 2", "#e4ebcb", 1.1, .78);
    for (let i = 0; i < 25; i++) {
      const x = rand() * 38 - 20, y = rand() * 15 - 8;
      oval(x, y, .53 + rand() * .62, .67, i % 3 ? "#d9ece0" : "#3c6f70", -.3);
    }
  } else {
    for (let row = 0; row < 3; row++) {
      for (let x = -14 + row % 2 * 2; x < 12; x += 4.2) {
        line(`M${x} ${row * 3.6 - 4.7} q-2.9 1.3 0 2.9`, "#754838", .61, .5);
      }
    }
  }
  line("M-16 0 Q-2-8 12-6", "#fff4d8", 1.1, .71);
  g.restore();
  line("M13-5 Q10-2 13 3 M21 2 l3-.4", p.ink, .65, .85);
  oval(19, -2.3, 1.5, 1.25, p.ink, .1);
  oval(19.4, -2.8, .48, .42, "#fff8dc");
  if (!trout) line("M22 3 q4 2 6 .4 M23-3 q3-.7 4-2", shade, .65);
}

function paintCarry(a: Artist, kind: CarryKind) {
  const { g, p, shape, line, oval, leaf } = a;
  switch (kind) {
    case "harvest_crop":
      line("M-15-13 Q-11-37 5-33 Q15-32 17-13", p.ink, 2.7);
      line("M-15-13 Q-11-36 5-33 Q15-32 17-13", p.woodLight, 1.38);
      oval(0, -15, 20, 6, p.woodDark, 0, .85);
      for (const [x, y, color] of [[-11, -19, p.brightRed], [0, -16, p.blossom], [12, -18, "#f19f42"]] as const) {
        oval(x, y, 6, 5.5, color, -.29, .61);
        leaf(x, y - 3, 6, .59, p.leaf);
      }
      leaf(4, -15, 16, -.37, p.shoot);
      shape("M-20-14 Q1-9 20-15 L15-3 Q-1 3-15-3Z", "#dca667", "#aa764c", -14, 1, 1);
      line("M-20-13 Q1-8 20-14 M-16-8 Q0-4 17-9 M-14-4 Q1 0 14-5", p.woodDark, 1.1);
      for (let x = -14; x < 17; x += 4) line(`M${x} -11 l2 8`, p.cream, .8, .77);
      break;
    case "harvest_fish":
      oval(0, -20, 15, 5, p.deep, 0, .91);
      shape("M1-20 Q7-25 10-33 Q11-36 21-36 Q20-31 16-29 L22-26 Q17-24 10-26 L7-19Z",
        "#bde2d0", "#629897", -37, -19, .94);
      line("M9-26 L18-33 M10-26 L19-26", "#f3f2d6", .97);
      shape("M-15-20 Q0-13 15-20 L11-2 Q0 3-11-2Z", p.woodLight, p.wood, -20, 1, 1);
      line("M-15-19 Q-23-13-16-8 Q-12-6-8-10 M-14-16 Q0-10 14-16 M-12-5 Q0 0 12-5", "#68665b", 1.7);
      line("M-8-15 l2 11 M0-13 v12 M8-15 l-2 12", p.woodDark, .84);
      break;
    case "harvest_animal":
      shape("M-10-15 Q-15-19-9-23 Q-8-30-4-28 Q0-36 7-29 Q13-32 16-25 Q22-24 19-17Z",
        "#f7efdb", "#c6bba4", -33, -15, .68);
      shape("M-12-18 Q-18-20-16-26 Q-16-28-12-30 L-12-35 L-6-35 L-6-30 Q0-29 0-22 L-1-17Z",
        "#fff8e1", "#b5c0b0", -35, -17, .83);
      line("M-13-34 h8 M-10-24 Q-7-27-4-24", "#528184", 1.15);
      paintCrate(a);
      oval(8, -19, 3.5, 4.1, "#f6dfb1", .4, .55);
      oval(3, -19, 3.4, 3.2, "#b2d5c7", -.15, .53);
      break;
    case "wheat_to_mill":
      g.save();
      g.rotate(.38);
      for (let i = 0; i < 5; i++) {
        const x = (i - 2) * 4.4, y = -36 + Math.abs(i - 2) * 3;
        line(`M${x * .8} 1 Q0-12 ${x} ${y + 3}`, p.woodDark, 1.8);
        line(`M${x * .8 - .5} 0 Q-1-12 ${x - .5} ${y + 3}`, p.wheat, 1.06);
        for (let j = 0; j < 3; j++) {
          oval(x - 1.6, y + j * 3 + 1, 1.31, 2.61, "#f7c75b", -.56, .49);
          oval(x + 1.5, y + j * 3 + 2, 1.17, 2.48, "#e4a23b", .57, .45);
        }
      }
      line("M-7-12 Q-1-10 7-13 M-7-10 Q1-9 7-11 M1-10 q8-1 5 5 m-5-5 l-4 6", "#98644a", 1.65);
      g.restore();
      break;
    case "harvest_flour":
    case "feed":
      paintSack(a, kind === "harvest_flour");
      break;
  }
}

function flower(a: Artist, x: number, y: number, r: number, color: string, center: string, petals = 7) {
  for (let i = 0; i < petals; i++) {
    const angle = TAU * i / petals;
    a.oval(x + Math.cos(angle) * r, y + Math.sin(angle) * r, r * .92, r * .48, color, angle, .48);
  }
  a.oval(x, y, r * .8, r * .76, center, 0, .5);
}

function paintCornEar(a: Artist) {
  const { p, shape, line, oval } = a;
  shape("M-4-7 Q-8-16-5-27 Q-3-34 3-31 Q9-27 8-16 Q7-7 2-4Z", "#efcd75", "#c38c3c", -32, -6, .85);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
    oval(j * 3 - 2 + (i % 2) * .6, -27 + i * 2.75, 1.13, 1.14, j === 0 ? "#f6db8c" : "#d8a850");
  }
  shape("M1-3 Q-7-6-8-15 L-10-22 Q-4-20 1-10 Q6-20 11-22 Q10-6 1-3Z", "#a5a855", p.shade, -22, -3, .64);
  line("M-1-5 Q-4-11-6-16 M2-5 L7-16 M0-31 Q-4-35-6-34 M2-31 l2-5", p.woodDark, .69);
}

function paintCorn(a: Artist, stage: GrowthStage, variant: number) {
  const { g, p, line, shape } = a;
  const rand = seededInk(82 + variant * 923);
  const height = [14, 32, 58, 68][stage];
  const count = stage < 1 ? 1 : stage < 3 ? 2 : 3;
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * 12;
    const h = height * (i === count - 1 ? 1 : .81 + rand() * .13);
    const tip = x + (rand() - .5) * 8;
    line(`M${x} 0 Q${x - 1} ${-h * .53} ${tip} ${-h}`, p.shade, stage >= 2 ? 2.5 : 1.75);
    for (let j = 1; j <= stage + 2; j++) {
      const side = j % 2 ? -1 : 1;
      const y = -h * (j / (stage + 3) * .91);
      const span = 5 + stage * 3 + rand() * 5, arch = 4 + stage * 2;
      shape(`M${x} ${y} Q${x + side * 4} ${y - arch} ${x + side * span} ${y - arch * .7} Q${x + side * span * .62} ${y - arch * .29} ${x} ${y + 2}Z`,
        j % 2 ? "#a5ad58" : "#7a914e", p.shade, y - arch, y, .51);
    }
    if (stage < 2) continue;
    line(`M${tip - 5} ${-h - 3} q4 0 5 5 q2-7 6-7 m-6 5 l1-9`, stage === 3 ? p.wheat : p.shoot, 1.15);
    if (stage === 3) {
      g.save();
      g.translate(x + (i % 2 ? 5 : -5), -h * .3);
      g.rotate(i % 2 ? .43 : -.43);
      g.scale(.48, .54);
      paintCornEar(a);
      g.restore();
    }
  }
}

function paintLavender(a: Artist, stage: GrowthStage, tied = false) {
  const { p, leaf, line, oval } = a;
  const count = [3, 5, 7, 9][stage];
  for (let i = 0; i < count; i++) {
    const fan = i - (count - 1) / 2;
    const x = fan * (tied ? 2.8 : 4.9);
    const h = [9, 16, 28, 45][stage] - Math.abs(fan) * 3 + (i % 3) * 2;
    const root = fan * (tied ? -.8 : 1.4);
    line(`M${root} 0 Q${x * .72} ${-h * .33} ${x} ${-h}`, "#576b52", .92);
    leaf(x * .49, -h * .32, 4 + stage, -.93, "#8c9d72", "#b7ba8e", .33);
    leaf(x * .67, -h * .49, 3.8 + stage, .74, "#768867", "#a7ad86", .33);
    if (stage < 2) continue;
    for (let j = 0; j < (stage === 3 ? 5 : 3); j++) {
      const y = -h - j * 2.2;
      const pigment = stage === 2 ? "#a79baf" : j % 2 ? "#a28ab8" : "#8876a7";
      oval(x - 1.35, y, 1.8, 1.35, pigment, -.5, .32);
      oval(x + 1.1, y - .8, 1.65, 1.25, stage === 2 ? "#b4a7bb" : "#bfa5c7", .46, .31);
    }
  }
  if (tied) line("M-3-5 Q2-3 5-5 M-3-4 Q1-2 4-4 M0-3 q-8 2-7-4 q4-1 7 4 q8-5 8-1 q-2 3-8 1", p.woodDark, .8);
}

function paintBlueberries(a: Artist, berries: readonly (readonly [number, number, number])[]) {
  const { oval, line } = a;
  for (const [x, y, r] of berries) {
    oval(x, y, r, r * .92, "#5d72a0", -.13, .72);
    oval(x - r * .25, y - r * .27, r * .5, r * .34, "#9aa8bc", -.28);
    line(`M${x + r * .15} ${y - r * .58} l1 1.4 1.4-.8`, "#454864", .73);
  }
}

function paintBlueberry(a: Artist, stage: GrowthStage, variant: number, season: Season) {
  const { p, leaf, line } = a;
  const rand = seededInk(312 + variant * 532);
  const [light, shade] = season === "autumn" ? ["#bf756e", "#90515d"] : ["#91aa68", "#5d7f55"];
  const count = [3, 5, 9, 11][stage];
  for (let i = 0; i < count; i++) {
    const fan = i / (count - 1) * 2 - 1;
    const x = fan * (6 + stage * 6), y = -(6 + stage * 7) * (1 - .52 * fan ** 2) + rand() * 4;
    line(`M${fan * 4} 0 Q${x * .3} ${y * .73} ${x} ${y}`, p.woodDark, 1.15);
    for (const angle of [-.83, .18, .97]) {
      leaf(x, y, 4 + stage + rand() * 5, angle + fan * .33, rand() > .43 ? light : shade, light, .45);
    }
    if (stage === 2 && i % 2 === 0) flower(a, x + 1, y + 2, 1.6, "#e5c9cc", "#ad957a", 5);
    if (stage === 3 && i % 3 !== 1) paintBlueberries(a, [[x, y + 3, 3], [x + 4, y + 6, 2.6]]);
  }
}

function paintPotatoes(a: Artist, tubers: readonly (readonly [number, number, number, number])[]) {
  const { g, p, shape, line, oval } = a;
  for (const [x, y, size, angle] of tubers) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.scale(size, size);
    shape("M-9-3 Q-10-10-3-12 Q6-15 10-8 Q13-2 6 2 Q-5 5-9-3Z", "#d6b182", "#a68160", -13, 3, .82);
    line("M-6-7 q2-3 5-2 m2 6 q3-1 4 0", "#efd0a1", .88);
    for (const [px, py] of [[3,-9],[-4,-4],[7,-4],[-1,0]]) oval(px, py, .84, .65, p.woodDark, -.35);
    g.restore();
  }
}

function paintPotato(a: Artist, stage: GrowthStage) {
  const { p, leaf, line } = a;
  if (stage === 3) paintPotatoes(a, [[-10,-1,.85,-.2], [9,0,1,.2], [-1,1,.65,-.05]]);
  const count = [2, 3, 5, 5][stage];
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * (3 + stage * 1.8);
    const h = 8 + stage * 6 + (i % 3) * 2;
    line(`M${x * .19} 0 Q${x * .41} ${-h * .75} ${x} ${-h}`, p.shade, 1.25);
    for (const angle of [-1.05, .02, .92]) {
      leaf(x, -h, 5 + stage * 1.35, angle + x * .028, i % 2 ? p.shoot : "#75965b", "#a4af67", .45);
    }
    if (stage === 2 && i % 2 === 0) flower(a, x, -h - 7, 2.2, "#c7b8cd", "#dfb778", 5);
  }
}

function paintMelon(a: Artist, giant = false) {
  const { g, p, shape, line, oval } = a;
  g.save();
  if (giant) g.scale(1.65, 1.44);
  const rind = "M-19-12 C-19-22-12-27-2-27 C8-29 17-25 20-16 Q24-8 17-2 Q8 4-5 1 Q-17-1-19-12Z";
  shape(rind, "#d4d89a", "#89a367", -27, 2, 1.03);
  g.save();
  g.clip(new Path2D(rind));
  shape("M-20-15 Q-6-4 19-12 Q16 4-5 1 Q-16 1-20-10Z", "#a8b77e", "#79965d", -17, 2, 0);
  line("M-14-16 Q-12-23-4-24 M-7-20 Q1-26 11-22 M-12-7 Q-2-3 8-6", "#ede4ab", 1.05, .68);
  for (const [x, y] of [[-10,-15],[-4,-14],[4,-23],[9,-12],[12,-18],[-8,-8],[-1,-10],[13,-5]]) {
    oval(x, y, 1.25, .54, "#b8c184", -.38);
  }
  g.restore();
  line("M3-26 Q2-30 8-32 Q15-34 14-29", p.shade, 1.5);
  g.restore();
}

function paintHoneydew(a: Artist, stage: GrowthStage, giant: boolean) {
  const { g, p, line, leaf } = a;
  const spread = [6, 12, 24, 27][stage] * (giant ? 1.34 : 1);
  line(`M${-spread} -3 Q${-spread * .53} 2-6-5 Q4-14 11-7 Q${spread * .75} -2 ${spread} -7 q4-5-1-6`, p.shade, 1.48);
  for (const factor of [-1, -.58, -.14, .49, .88]) {
    const x = factor * spread;
    leaf(x, -2 - (1 - Math.abs(factor)) * 7, 6 + stage * 2.5, factor * .95, factor > 0 ? "#95a258" : p.leaf);
  }
  if (stage === 2) flower(a, 2, -8, 3.3, "#eac473", "#ac844b", 6);
  if (stage !== 3) return;
  if (!giant) {
    g.save();
    g.translate(14, -4);
    g.scale(.55, .56);
    paintMelon(a);
    g.restore();
  }
  paintMelon(a, giant);
}

function paintCherries(a: Artist) {
  const { p, line, leaf, oval } = a;
  line("M-7-5 Q-7-17 1-23 Q3-13 9-8", p.shade, 1.35);
  leaf(1, -22, 9, .91, "#92a462", "#bcc382", .4);
  oval(-7, -5, 5, 4.45, "#c75e66", .19, .76);
  oval(8, -6, 5.3, 4.85, "#a74355", -.19, .76);
  oval(-8.4, -6.7, 1.6, .76, "#eca492", -.55);
  oval(6.4, -7.4, 1.7, .75, "#dc8a82", -.55);
}

function paintCrop(a: Artist, id: CropId, stage: GrowthStage, variant: number, season: Season, cultivar?: CultivarId, giant = false) {
  const { g, p, line, leaf, oval, shape } = a;
  const rand = seededInk(145 + variant * 523);
  const ripe = stage === 3;
  const variety = ripe && cultivar ? CULTIVAR_CATALOG[cultivar] : undefined;
  const tint = variety?.tintHex;
  const accent = variety?.accentColor ?? CROP_CATALOG[id].accentColor;
  if ((id === "apple_tree" || id === "peach_tree" || id === "cherry_tree") && stage >= 2) {
    paintTree(a, stage, id, variant, season);
    return;
  }
  switch (id) {
    case "sweet_corn": return paintCorn(a, stage, variant);
    case "lavender": return paintLavender(a, stage);
    case "blueberry": return paintBlueberry(a, stage, variant, season);
    case "potato": return paintPotato(a, stage);
    case "honeydew": return paintHoneydew(a, stage, giant);
  }

  if (stage < 2) {
    const sapling = CROP_CATALOG[id].isTree;
    const broad = id === "cabbage" || id === "pumpkin" || id === "turnip";
    const stalk = id === "wheat" || id === "sunflower" || id === "tomato";
    const h = sapling ? (stage ? 65 : 28) : 9 + stage * (broad ? 7 : stalk ? 14 : 10);
    line("M0 0 Q-3 " + -h * .55 + " 0 " + -h, sapling ? p.woodDark : p.shade, sapling ? 3 : 1.6);
    if (sapling && season === "winter") {
      line(`M-1 ${-h * .33} q-4 ${-h * .19} -9 ${-h * .29} M-1 ${-h * .51} q6 ${-h * .12} 8 ${-h * .27} M-1 ${-h * .69} l-5 ${-h * .15}`,
        p.woodDark, 1.65);
      line(`M0 -1 Q-2 ${-h * .32} 0 ${-h * .55}`, p.woodLight, .74);
      return;
    }
    for (let i = 0; i < (stage ? 6 : 3); i++) {
      const y = -h * (.37 + i * (stage ? .105 : .22));
      const angle = (i % 2 ? 1 : -1) * ((broad ? .9 : stalk ? .18 : .47) + rand() * .65);
      leaf(-1, y, (sapling ? 12 : broad ? 8 : 6) + rand() * 4, angle, i % 3 ? p.leaf : p.shoot);
      if (id === "cherry_tree" && season === "spring" && i % 2 === 0) {
        flower(a, Math.sin(angle) * 8, y - 7, 1.8 + stage * .6, "#eab9bd", "#bf7781", 5);
      }
    }
    oval(-5, -.5, 2.2, 1.1, stage ? p.woodLight : accent);
    return;
  }

  switch (id) {
    case "wheat":
      for (let i = 0; i < 9; i++) {
        const bottom = (rand() - .5) * 19;
        const x = bottom * 1.6, h = 23 + rand() * 20;
        line("M" + bottom + " 0 Q" + bottom + " " + -h * .42 + " " + x + " " + -h, ripe ? p.woodDark : p.shade, 1.45);
        leaf(bottom, -h * .28, 12 + rand() * 4, i % 2 ? -.7 : .73, ripe ? p.wheat : p.shoot);
        for (let j = 0; j < 4; j++) {
          const y = -h + j * 3.2;
          oval(x - 2, y, 1.45, 3, ripe ? tint ?? p.wheat : p.shoot, -.6, .34);
          oval(x + 1.8, y - .65, 1.42, 3.2, ripe ? tint ?? p.pathLight : p.leaf, .55, .33);
        }
        line("M" + x + " " + (-h - 1) + " l1 -6", ripe ? p.wheat : p.leaf, .9);
      }
      break;
    case "sunflower":
      for (const [x, h, scale] of [[-12, 36, .63], [12, 30, .59], [1, 48, 1]]) {
        line("M0 0 Q" + x * .47 + " " + -h * .38 + " " + x + " " + -h, p.shade, 2.1);
        for (let i = 1; i <= 3; i++) leaf(x * i / 4, -i * h / 5, 11, i % 2 ? -1.2 : 1.3, i % 2 ? p.leaf : p.shoot);
        if (ripe) {
          flower(a, x, -h, 7.2 * scale, p.wheat, p.woodDark, 13);
          for (let i = 0; i < 13; i++) {
            const r = Math.sqrt(i / 13) * 5.6 * scale;
            oval(x + Math.cos(i * 2.4) * r, -h + Math.sin(i * 2.4) * r, .62, .46, i % 3 ? p.ink : p.wheat);
          }
        } else {
          oval(x, -h, 4 * scale, 5 * scale, p.shoot, .22, .75);
          leaf(x, -h + 3, 8 * scale, 1.1, p.leaf);
        }
      }
      break;
    case "tomato":
      line("M2 1 Q4-24 3-52", p.woodDark, 3.8);
      line("M1.5-1 L2.65-51", p.woodLight, 1);
      line("M0 0 Q-4-11 1-21 Q3-29 -2-43", p.shade, 2.3);
      for (let i = 0; i < 10; i++) {
        const side = i % 2 ? -1 : 1, y = -5 - i * 4.1, x = side * (9 + rand() * 7);
        line("M1 " + y + " Q" + x * .5 + " " + (y + 1) + " " + x + " " + (y - 4), p.shade, 1);
        leaf(x * .5, y - 1, 8, side * .82, p.leaf);
        leaf(x, y - 3, 8, side * 1.2, p.shoot);
        if (i % 3 !== 2 && i < 8) {
          oval(x * .8, y + 2, ripe ? 4.5 : 2.6, ripe ? 4.1 : 2.3, ripe ? tint ?? p.red : p.shoot, .16, .65);
          oval(x * .8 - 1.2, y + .6, 1.35, .83, ripe ? p.brightRed : p.cream, -.4);
          if (ripe && cultivar === "striped_tomato") {
            line(`M${x*.8-1} ${y-1} q2 3 0 6 m3-6 q2 3 0 5`, accent, .75);
          }
          line("M" + (x * .8 - 2) + " " + (y - 2) + " q2 -2 4 .2", p.shade, 1.05);
        }
      }
      line("M-2-25 q5 2 7-1 m-7 1 l-1 3 m5-3 l1 2", p.cream, 1.1);
      break;
    case "strawberry":
      for (let i = 0; i < 9; i++) {
        const x = (i - 4) * 4, y = -10 - rand() * 11;
        line("M0 0 Q" + x * .6 + " -8 " + x + " " + y, p.shade, 1.2);
        for (const angle of [-.7, 0, .65]) leaf(x, y, 5 + rand() * 3, angle + x * .038, i % 3 ? p.leaf : p.shoot);
        if (i % 2 === 0) {
          if (ripe) {
            g.save();
            g.translate(x, y + 3);
            shape("M-4-2 Q-2-4 0-2 Q4-5 5-1 Q4 5 0 7 Q-3 5-4-2Z", "#e97062", accent, -4, 7, .65);
            line("M-3-2 L0-4 L3-2 M-1 1 l.2 .8 M2 1 l.2 .8 M0 4 l.2 .8", p.cream, .67);
            g.restore();
          } else flower(a, x, y + 1, 2, p.cream, p.wheat, 5);
        }
      }
      break;
    case "pumpkin":
      line("M-25-3 Q-13 4-8-4 Q1-11 11-5 Q21 2 25-5 Q29-8 24-10", p.shade, 1.6);
      for (const x of [-23, -15, 16, 23]) leaf(x, -1, 13, x * .052, x % 2 ? p.leaf : p.shoot);
      if (ripe) {
        oval(1, -11, 15, 10.8, tint ? accent : "#ad4c29", .02, 1.2);
        for (const x of [-8, -2, 5, 11]) oval(x, -11, 6.9, 10.2, x < 1 ? tint ?? "#ee9a45" : accent, x * .014, .5);
        line("M1-19 Q.5-25 6-26 M-4-16 Q-6-13-5-9", p.woodDark, 1.55);
        line("M-9-16 Q-12-12-10-8", tint ? p.cream : p.pathLight, .95);
      } else flower(a, 1, -6, 4.7, p.wheat, p.woodDark, 6);
      break;
    case "cabbage":
      for (let i = 0; i < 9; i++) leaf(0, -1, 15 + rand() * 6, (i - 4) * .34, i % 2 ? p.leaf : p.shoot);
      if (ripe) {
        oval(0, -11, 14, 11, accent, -.14, 1);
        shape("M-12-11 Q-14-18-4-21 Q4-25 12-17 Q16-10 6-7 Q-4-5-12-11Z", "#aac772", accent, -21, -6, .5);
        line("M-12-14 Q-6-15-1-7 Q-3-16 2-21 M-1-7 Q5-14 11-15 M-9-10 Q-5-6 0-6", p.shade, .85, .85);
      }
      break;
    case "turnip":
    case "carrot":
      if (ripe) {
        if (id === "carrot") {
          shape("M-9-5 Q-11-11-2-12 Q7-13 8-8 Q7-3 3 1 L0 3 Q-6-2-9-5Z", tint ?? "#f5a558", tint ? "#863b40" : accent, -13, 3, .8);
          line("M-7-6 l5-1 m3 3 l4-1", p.woodDark, .82, .8);
        } else {
          shape("M-10-8 Q-9-16 0-16 Q10-16 11-8 Q11-1 2 1 L0 3 L-1 1 Q-11-1-10-8Z", accent, "#f5dcbd", -15, 0, .86);
          line("M-7-9 Q-3-12 2-11 M4-4 q2-.3 3-1", p.cream, .95);
        }
      }
      for (let i = 0; i < 7; i++) {
        const angle = (i - 3) * .26 + (rand() - .5) * .23;
        const h = 14 + rand() * 12;
        g.save();
        g.translate(0, ripe ? -11 : -1);
        g.rotate(angle);
        if (id === "carrot") {
          line("M0 0 Q-1-8 0 " + -h, p.shade, 1.1);
          for (let j = 0; j < 5; j++) {
            leaf(0, -5 - j * 2.8, 6 - j * .6, -1, p.leaf, p.shoot, .31);
            leaf(0, -5 - j * 2.8, 6 - j * .6, 1, p.shoot, p.leaf, .31);
          }
        } else leaf(0, 0, h, 0, i % 3 ? p.leaf : p.shoot);
        g.restore();
      }
      break;
  }
}

function paintTractor(a: Artist, riderAccent?: string) {
  const { g, p, line, oval, shape } = a;
  shape("M-35-17 L38-17 L36-8 L-34-8Z", p.woodDark, p.ink, -17, -8, 1.4);
  if (riderAccent !== undefined) {
    shape("M-29-40 Q-26-42-24-38 L-23-32 Q-19-31-13-33 L-10-30 Q-17-26-26-29Z",
      "#af7954", p.woodDark, -42, -26, .91);
    g.save();
    g.translate(-16, -21);
    g.scale(.74, .74);
    paintFarmer(a, "riding", riderAccent);
    g.restore();
  }
  line("M3-13 L-4-34 M-10-35 L3-33 M26-20 L26-44 Q27-47 31-47", p.ink, 3);
  shape("M3-30 Q22-34 36-28 L38-16 Q31-10 4-13 L-5-16Z", p.brightRed, p.red, -31, -12, 1.2);
  shape("M33-28 L39-25 L39-16 L35-14Z", "#c4a88a", "#84614e", -26, -14, .7);
  line("M35-24 L39-23 M35-21 L39-20 M35-18 L39-17 M10-26 L27-26 M9-24 L19-24", p.ink, .78, .8);
  oval(32, -28, 3.3, 2.7, p.cream, .2, .6);
  shape("M-34-20 Q-33-35-18-34 Q-6-34-4-21 L-9-19 Q-18-32-29-19Z", p.brightRed, p.red, -34, -18, 1);
  for (const [x, r] of [[-20, 15], [29, 9]]) {
    const y = -r;
    oval(x, y, r * 1.1, r, "#5c4a43", .05, 1.1);
    for (let i = 0; i < 12; i++) {
      const angle = TAU * i / 12;
      const dx = Math.cos(angle), dy = Math.sin(angle);
      line("M" + (x + dx * r) + " " + (y + dy * r) + " l" + (-dx * 2 - dy) + " " + (-dy * 2 + dx), p.woodLight, .78, .85);
    }
    oval(x, y, r * .55, r * .52, p.woodLight, -.14, .9);
    oval(x, y, r * .24, r * .22, p.red, 0, .7);
    oval(x - .7, y - .8, 1, 1, p.cream);
  }
}

function paintFence(a: Artist, damaged: boolean) {
  const { p, shape, oval, line } = a;
  shape(damaged ? "M-8 1 L-5-23 L0-18 L2-23 L8-26 L3 1Z" : "M-8 1 L-6-42 L-1-47 L8-44 L6 1Z", p.woodLight, p.woodDark, -47, 1, 1.15);
  line(damaged ? "M-4-1 L-2-17 M1-18 L2-7" : "M-4-1 L-3-40 M1-36 Q3-25 1-12 M3-40 L6-42", p.ink, .8, .7);
  hatch(a, -5, -7, 3, 2.3);
  oval(1, damaged ? -15 : -31, 1.2, 1.75, p.woodDark, .05, .26);
  if (damaged) shape("M3-4 L21-11 L26-10 L23-6 L28-5 L6 1Z", p.woodLight, p.woodDark, -10, 1, .7);
}

function paintRails(a: Artist, gate: boolean, broken: boolean) {
  const { p, shape, line, oval } = a;
  if (broken) {
    shape("M-46-14 L-6-19 L-10-16 L-3-14 L-10-10 L-45-8Z M10-24 L47-32 L46-25 L12-19 L15-22Z", p.woodLight, p.wood, -32, -8, 1);
    line("M-42-11 Q-26-15-10-15 M17-23 L45-29", p.woodDark, .9);
    return;
  }
  for (const y of [-30, -14]) {
    a.g.save();
    a.g.translate(0, y);
    shape("M-47-3 Q-8-4 47-3 L47 4 Q-7 3-47 4Z", p.woodLight, p.wood, -5, 4, 1);
    line("M-43-1 Q-11-3 6-1 T43-1 M-39 1 Q-27 0-22 1 M14 1 Q28 0 40 2", p.woodDark, .69, .7);
    for (const x of [-42, 42]) oval(x, 0, 1.4, 1.4, p.ink);
    a.g.restore();
  }
  if (gate) {
    shape("M-46-9 L40-34 L45-30 L-44-6Z M-47-35 L-41-36 L-41-8 L-47-7Z M40-37 L46-38 L46-8 L40-8Z", p.woodLight, p.woodDark, -38, -6, 1);
    line("M-36-10 L35-31", p.pathLight, 1, .8);
    oval(36, -29, 2.4, 1.8, p.ink);
  }
}

function paintJam(a: Artist) {
  const { g, p, shape, line, oval } = a;
  shape("M-10-23 Q-10-19-14-16 L-14-5 Q-13 1-2 1 Q12 1 14-5 L14-16 Q13-20 10-23Z",
    "#aa4548", "#733637", -23, 0, 1.18);
  line("M-10-16 Q-11-9-10-5 M-12-17 Q-7-18-5-17", p.blossom, 1.05, .78);
  shape("M-6-13 Q1-14 8-12 L8-5 Q2-2-6-4Z", p.paper, p.pathLight, -13, -3, .4);
  oval(1, -8, 2.9, 2.25, p.red, .24);
  line("M1-10 q2-2 3-1", p.shade, .7);
  const lid = new Path2D("M-14-23 Q-10-28 1-28 Q12-28 15-23 L13-18 Q10-21 6-18 Q2-20-2-18 Q-7-20-9-18 L-15-20Z");
  shape(lid, p.cream, "#e9be97", -28, -18, .9);
  g.save();
  g.clip(lid);
  for (let x = -17; x <= 18; x += 5) line(`M${x} -29 l4 13`, p.red, 2, .73);
  for (let y = -28; y < -18; y += 4) line(`M-15 ${y} Q0 ${y + 4} 16 ${y}`, p.red, 2, .64);
  g.restore();
  line("M-14-21 Q1-17 14-22 m-3 1 q6 0 7 4 m-7-4 q3 4 1 5", p.ink, .72);
}

function paintCheese(a: Artist) {
  const { p, shape, line, oval } = a;
  shape("M-18-14 C-18-22 11-25 18-16 L18-7 C16 2-15 4-18-5Z",
    p.wheat, "#b66c39", -18, 1, 1.15);
  shape("M-18-14 Q-18-21-4-22 Q12-24 18-16 L7-12 L16-7 Q-1-1-15-9 Q-18-11-18-14Z",
    "#f1cb65", "#d99738", -23, -6, .6);
  shape("M7-12 L16-7 L16 0 L7-4Z", "#edc35e", "#cd8c3d", -12, 0, .65);
  line("M-14-15 Q-12-20-3-20 M-14-5 Q-6-1 4-2", p.cream, .82, .74);
  for (const [x, y, r] of [[-9,-13,1.7],[-2,-17,1.35],[4,-9,1.1],[11,-6,1.1]]) {
    oval(x, y, r, r * .63, "#b5783e", -.18);
    line(`M${x - r * .6} ${y + .4} l${r} .15`, p.cream, .48, .7);
  }
}

function paintSmokedFish(a: Artist, plank: boolean) {
  const { p, shape, line, oval } = a;
  if (plank) {
    shape("M-24-13 Q-19-18 10-20 L25-14 L24-8 L-13 2 L-24-6Z", p.woodLight, p.wood, -20, 2, 1);
    line("M-21-8 L-13-2 L23-11 M-14-8 Q-2-11 11-13 M-10-5 L9-9 M15-10 l6-2", p.woodDark, .78);
  }
  shape("M-12-10 Q-20-8-23-10 L-19-15 L-22-20 Q-15-20-11-15 Q0-23 13-21 Q20-20 22-16 Q19-10 9-9 Q-5-6-12-10Z",
    "#cf945e", "#955338", -23, -6, 1.05);
  shape("M-9-10 Q0-15 19-17 Q16-11 8-10 Q-2-8-9-10Z", p.clay, p.woodDark, -17, -8, 0);
  line("M-18-17 l5 4 M-10-14 Q1-21 13-19 M12-19 Q9-15 13-12 M-6-14 q2-3 4-1 m1 0 q2-3 4-1 m1 0 q2-3 4-1",
    p.cream, .78, .68);
  oval(16, -17, 1.45, 1.18, p.ink);
  oval(16, -17.4, .47, .39, p.paper);
}

function paintArtisan(a: Artist, id: ArtisanProductId) {
  switch (id) {
    case "flour": paintSack(a, true); break;
    case "jam": paintJam(a); break;
    case "honey": {
      const { p, shape, oval, line } = a;
      shape("M-11-29 Q-10-23-15-20 Q-20-12-15-4 Q-10 3 11 0 Q20-4 17-15 Q16-22 11-25 L12-29Z", p.cream, p.wheat,-30,1);
      shape("M-15-17 Q0-14 16-18 Q20-6 11-2 Q-2 1-12-3 Q-17-7-15-17Z", "#f1be56", "#b76c2c",-18,0,0);
      oval(3,-9,5,6,p.wheat,-.1);
      line("M-12-18 Q-15-13-12-7 M-8-3 q8 2 14 0",p.cream,1.35,.92);
      shape("M-14-32 Q-3-36 12-33 L16-26 L12-25 L10-21 L6-24 L2-22 L-4-25 L-9-22 L-12-25 L-17-24Z",p.cream,p.stone,-35,-21,.95);
      line("M-13-27 Q0-25 13-27 M4-26 q-10-6-7-1 q2 3 7 1 q5-6 8-3 q2 4-8 3 m0 0 l-3 6 m3-6 l5 5",p.woodDark,1.1);
      break;
    }
    case "cheese": paintCheese(a); break;
    case "smoked_fish": paintSmokedFish(a, true); break;
  }
}

function paintFruit(a: Artist, peach: boolean) {
  const { p, shape, line, leaf } = a;
  shape("M0-22 Q-13-29-15-16 Q-17-5-7-1 Q-3 1 0-1 Q7 2 12-4 Q19-14 12-21 Q7-25 0-22Z",
    peach ? p.blossom : p.brightRed, peach ? "#c77255" : p.red, -24, 0, 1);
  line("M0-21 Q0-25 3-28", p.woodDark, 1.45);
  leaf(1, -24, 9, -.8, p.leaf);
  line("M-11-15 Q-12-19-8-20", p.cream, .9, .8);
  if (peach) line("M1-20 Q6-13 3-5", "#bc6855", .84, .77);
}

function paintWorkshopWindow(a: Artist, lit: boolean) {
  const { g, p, shape, line } = a;
  g.save();
  g.transform(1, .28, 0, 1, -50, -66);
  if (!lit) shape("M-2-2 Q20-4 46-2 L47 24 L-3 24Z", p.woodLight, p.wood, -3, 24, 1.25);
  for (const x of [0, 15, 30]) {
    for (const y of [0, 11]) {
      if (lit) {
        // Keep the glow off the jars that sit in front of the lower panes.
        const height = y ? 3.4 : 7.6;
        shape(`M${x + .5} ${y + .6} h12 v${height} h-12Z`, y ? "#eabc69" : p.cream, "#d38141", y, y + height, 0);
      } else {
        shape(`M${x} ${y} h13 v9 h-13Z`, "#85999a", "#4d696b", y, y + 9, 0);
        line(`M${x + 3} ${y + 5} l4-3`, "#c1c7a9", .8, .67);
      }
    }
  }
  if (!lit) {
    line("M-1-1 H44 M-1 21 H44 M14-1 V21 M29-1 V21 M-1 10 H44", p.woodDark, 1.25);
    shape("M-4 22 Q21 23 47 22 L49 26 L-5 26Z", p.woodLight, p.wood, 22, 26, .97);
  }
  g.restore();
}

function paintCreameryArch(a: Artist, lit: boolean) {
  const { g, p, shape, line } = a;
  if (lit) {
    g.save();
    g.clip(new Path2D("M-40-25 L-40-51 Q-39-65-26-62 Q-14-59-14-47 L-14-17Z"));
    shape("M-41-66 H-36 V-48 Q-39-49-41-50Z M-34-66 H-24 V-46 Q-29-47-34-48Z M-22-66 H-13 V-42 Q-17-44-22-45.5Z",
      p.cream, "#eab15f", -64, -42, 0);
    shape("M-41-48 L-36-46 V-17 H-41Z M-34-46 L-24-44 V-17 H-34Z M-22-43.5 L-13-40 V-16 H-22Z",
      "#f0bb69", "#ae632e", -48, -20, 0);
    g.restore();
    return;
  }
  shape("M-47-20 L-47-52 Q-47-72-25-68 Q-5-64-6-46 L-6-9Z", p.woodLight, p.wood, -69, -11, 1.4);
  shape("M-43-23 L-43-52 Q-42-67-25-64 Q-10-61-10-46 L-10-13Z", p.wood, p.ink, -65, -13, 0);
  line("M-42-49 Q-24-48-11-41 M-35-62 L-35-24 M-23-63 L-23-17 M-14-55 V-16", p.woodDark, .8, .8);
  line("M-44-50 Q-41-68-26-66 M-46-23 L-8-12", p.paper, 1, .7);
}

function paintWorkshop(a: Artist, type: WorkshopArt) {
  const { g, p, shape, line, oval } = a;
  if (type === "smokehouse") {
    paintAlderSmokehouse(a);
    return;
  }
  const front = "M-65-82 L20-58 L20 1 L-65-23Z";
  const side = type === "creamery" ? "M20-58 L34-87 L52-94 L66-85 L66-26 L20 1Z"
    : "M20-58 L43-104 L66-85 L66-26 L20 1Z";
  const creamery = type === "creamery";
  shape(front, p.paper, creamery ? "#e0d3b0" : "#dcc092", -82, 1, 1.5);
  shape(side, creamery ? "#c9c1a7" : "#d0ad80", "#a78367", -100, 1, 1.3);
  const stoneTop = creamery ? -76 : -33;
  farmhouseStone(a, `M-65 ${stoneTop} L20 ${stoneTop + 24} L20 1 L-65-23Z`,
    -65, stoneTop, 86, -23 - stoneTop, .28, 416, creamery);
  farmhouseStone(a, `M20 ${stoneTop + 24} L66 ${stoneTop - 3} L66-26 L20 1Z`,
    20, stoneTop + 24, 47, -23 - stoneTop, -.585, 28, creamery);
  line("M-60-65 l10 3 M-19-53 l6 2 M31-36 l11-6 M61-62 l-3 2", p.wood, .82, .54);
  timberPost(a, -64, -81, -23);
  timberPost(a, 20, -59, 1);
  timberPost(a, 65, -85, -27, true);
  line("M-62-77 l12 18 M19-53 l-10 9 M23-51 l13-15 M62-80 l-8 24", p.woodDark, 2.1);
  hatch(a, 26, -42, 4, 2);

  if (type === "preserves_kitchen") {
    shape("M-55-65 L-7-52 L-5-37 L-54-49Z", p.wood, p.woodDark, -65, -37, 1.2);
    paintWorkshopWindow(a, false);
    for (const [x,y] of [[-45,-41],[-32,-37],[-20,-34]]) {
      g.save();
      g.translate(x,y);
      g.scale(.33,.33);
      paintJam(a);
      g.restore();
    }
    shape("M30-40 L30-60 L55-74 L55-54Z", "#667b74", p.deep, -74, -40, 1.1);
    line("M42-67 L42-47 M30-50 L55-64 M28-38 L57-54", p.woodLight, 1.55);
    g.save();
    g.translate(48, -28);
    g.scale(.68, .68);
    paintCarry(a, "harvest_crop");
    g.restore();
    line("M33-26 L60-42 l3 3 -30 16Z M37-25 v7 m18-18 v7", p.woodDark, 1.4);
  } else if (creamery) {
    paintCreameryArch(a, false);
    shape("M30-45 L30-64 L52-77 L53-57Z", "#73908b", p.deep, -77, -45, 1.15);
    line("M41-70 V-51 M31-55 L52-67 M28-44 L55-59", p.woodLight, 1.6);
    shape("M-3-10 L25-2 L15 7 L-17-2Z", p.woodLight, p.wood, -11, 7, .95);
    line("M-11-4 L19 3 M-6-7 L23 1", p.woodDark, .75);
    shape("M-9-25 Q-6-31 0-30 Q7-30 10-24 L8-5 Q1-1-7-6Z", p.woodLight, p.wood, -30, -4, 1);
    oval(.4, -26, 9, 3.25, p.wood, .08, .8);
    line("M-1-40 Q2-41 3-39 L2-26 M-7-20 Q0-17 9-20 M-7-10 Q1-7 9-10 M-3-18 L-2-12 M4-15 v5",
      p.woodDark, 1.25);
    shape("M38-30 Q40-34 41-35 L41-40 L49-40 L49-35 Q53-34 54-29 L53-20 Q47-16 39-20Z",
      "#c5c4a4", "#7d8a78", -41, -17, .96);
    line("M41-39 L50-39 M41-26 Q46-23 53-27 M41-36 q-7-1-4 6 l3 1 m5-2 l-1 5", p.deep, 1);
    shape("M25-61 L65-83 L74-74 L25-45Z", p.woodLight, p.woodDark, -83, -45, 1.1);
    line("M28-47 L28-5 M69-72 L69-28 M29-50 L67-72 M39-55 l-5 12 M52-65 l-5 14", p.woodDark, 1.35);
    tiledRoof(a, [-47,-111], [34,-93], [-65,-96], [17,-74], 3, 10, 581);
    tiledRoof(a, [-65,-96], [17,-74], [-73,-83], [20,-57], 3, 10, 582);
    shape("M18-57 L17-74 L34-93 L52-97 L71-86 L69-81 L51-91 L35-87 L24-73 L23-56Z",
      p.woodLight, p.woodDark, -97, -56, 1.3);
    shape("M-6-104 L-6-115 Q4-123 13-115 L13-104 Q4-98-6-104Z", p.woodLight, p.woodDark, -120, -100, 1);
    oval(4, -115, 11, 5, p.woodDark, -.07, 1);
    shape("M-8-115 Q-3-125 4-124 Q11-124 16-115 Q5-118-8-115Z", p.red, p.woodDark, -124, -115, 1.1);
    line("M-2-113 v8 M3-112 v9 M8-113 v8", p.woodDark, .95);
  }
  if (!creamery) {
    tiledRoof(a, [-37,-138], [43,-110], [-72,-83], [20,-57], 8, 10, 751);
    shape("M17-57 L43-112 L72-86 L68-81 L44-102 L23-57 L22-53Z", p.wood, p.woodDark, -112, -53, 1.25);
    line("M21-57 L43-110 L68-86 M28-63 L44-100 L61-84", p.woodLight, 1.2);
    shape("M39-107 L39-136 L46-142 L59-139 L59-114 L50-105Z", "#c38360", "#8c4b3b", -142, -105, 1.2);
    line("M40-131 L50-128 L58-132 M40-124 L50-121 L58-125 M40-117 L50-114 L58-118 M45-129 v6 M53-128 v5 M45-115 v5", p.pathLight, .85);
    shape("M37-136 L46-143 L61-140 L61-136 L51-129 L37-133Z", p.woodDark, p.ink, -143, -129, 1);
    oval(50, -139, 5, 1.7, p.ink);
    shape("M-57-17 L-31-10 L-35-1 L-55-6Z", p.woodLight, p.woodDark, -17, -1, 1.1);
    for (const [x, y] of [[-53,-16],[-48,-15],[-42,-13],[-36,-11]]) {
      line(`M${x} ${y} q1-7 4-10 m-4 8 q-4-6-6-5 m6 3 q3-3 5-2`, p.shade, 1.25);
    }
  }
}

function paintAlderSmokehouse(a: Artist) {
  const { g, p, shape, line, oval } = a;
  const front = "M-42-99 L19-82 L19 0 L-42-16Z";
  const side = "M19-82 L58-104 L58-21 L19 0Z";
  cedarCourses(a, front, -42, -101, 61, 88, .28, false, 335);
  cedarCourses(a, side, 19, -103, 39, 107, -.56, true, 132);
  timberPost(a, -42, -99, -16);
  timberPost(a, 19, -82, 0);
  timberPost(a, 57, -102, -22, true);
  shape("M-31-20 V-71 L3-62 V-11Z", p.woodDark, p.ink, -71, -11, 1.3);
  line("M-27-67 V-21 M-20-66 V-18 M-13-64 V-17 M-6-63 V-15 M-30-59 L2-50 M-30-33 L2-24", p.woodLight, .9);
  oval(-5, -36, 1.8, 1.6, p.wheat, -.2, .6);
  shape("M27-61 L50-74 L50-42 L27-29Z", "#765038", p.ink, -74, -29, 1.1);
  for (const [x, y] of [[29,-61],[35,-64],[41,-67]]) {
    line(`M${x} ${y} v5 q4 7 .5 16 l-3 2`, p.pathLight, 1.65);
  }
  line("M27-53 L50-66 M27-47 L50-60 M27-41 L50-54 M27-35 L50-48", p.woodDark, 1.45);
  for (const [x,y] of [[-38,-14],[-29,-11],[-20,-8],[-33,-20],[-24,-17],[-28,-24]]) {
    shape(`M${x} ${y} l12-6 7 3-12 7Z`, p.wood, p.woodDark, y-6, y+3, .75);
    oval(x+4,y+2,4.6,2.6,p.pathLight,.48,.65);
  }
  tiledRoof(a, [-25,-123], [20,-110], [-49,-99], [20,-81], 5, 7, 751, true);
  shape("M20-110 L64-104 L20-81Z", p.woodDark, p.ink, -112, -81, 1.2);
  shape("M-25-123 L20-110 L64-104 L33-127Z", p.red, p.woodDark, -127, -104, 1.1);
  line("M23-106 L54-103 M24-102 L46-99 M24-96 L37-95", p.woodLight, .95);
  shape("M9-124 L9-134 L30-131 L32-119Z", p.woodLight, p.ink, -135, -119, 1);
  line("M10-131 L29-127 M10-128 L30-124 M10-125 L30-121", p.woodDark, .95);
  shape("M6-135 L20-139 L34-133 L31-130 L7-132Z", p.red, p.woodDark, -139, -130, .95);
  g.save();
  g.translate(47, -20);
  g.scale(.36,.36);
  paintSack(a);
  g.restore();
}

function paintWorkshopOutput(a: Artist, type: WorkshopArt) {
  const { g, p, shape, line } = a;
  if (type === "preserves_kitchen") {
    g.save();
    g.translate(0, -2);
    for (const [x, y] of [[-16,-13],[1,-19],[16,-12]]) {
      g.save();
      g.translate(x, y);
      g.scale(.7, .7);
      paintJam(a);
      g.restore();
    }
    shape("M-28-14 L27-12 L24-2 L-23 0Z", p.woodLight, p.woodDark, -14, 0, 1.4);
    line("M-23-10 L23-9 M-22-5 L22-5", p.woodDark, 1);
    g.restore();
  } else if (type === "creamery") {
    shape("M-28-6 L22-10 L29-3 L-22 0Z", p.woodLight, p.woodDark, -11, 0, 1.2);
    g.save();
    g.translate(0,-5);
    g.scale(1.26,1.26);
    paintCheese(a);
    g.restore();
  } else {
    line("M-25-1 V-43 M25-1 V-43 M-27-41 Q0-45 27-41 M-25-2 H25", p.ink, 3.3);
    line("M-25-1 V-43 M25-1 V-43 M-27-41 Q0-45 27-41", p.woodLight, 1.55);
    for (const x of [-14,0,14]) {
      line(`M${x} -42 v8`, p.paper, .9);
      g.save();
      g.translate(x-10,-19);
      g.rotate(-Math.PI/2);
      g.scale(.61,.61);
      paintSmokedFish(a, false);
      g.restore();
    }
  }
}

function paintAwning(a: Artist, ridge: InkPoint, crest: InkPoint, eave: InkPoint, verge: InkPoint, bays: number, stripe: string) {
  const { p, shape, line } = a;
  const point = (left: InkPoint, right: InkPoint, i: number): InkPoint => [
    THREE.MathUtils.lerp(left[0], right[0], i / bays),
    THREE.MathUtils.lerp(left[1], right[1], i / bays),
  ];
  shape(`M${ridge} L${crest} L${verge} L${eave}Z`, p.cream, "#dcb583", ridge[1], verge[1], 1.34);
  for (let i = 0; i < bays; i++) {
    const left = point(ridge, crest, i), right = point(ridge, crest, i + 1);
    const lip = point(eave, verge, i + 1), hem = point(eave, verge, i);
    const sag = point(eave, verge, i + .47);
    const red = i % 2 === 0;
    shape(`M${left} L${right} Q${right[0] - 1} ${right[1] + 8} ${lip} L${lip[0]} ${lip[1] + 4} Q${sag[0]} ${sag[1] + 9} ${hem[0]} ${hem[1] + 4} L${hem}Z`,
      red ? stripe : p.cream, red ? p.red : "#d7ad80", ridge[1], verge[1] + 5, .54);
    line(`M${left[0] + 1} ${left[1] + 1} Q${left[0] + 1} ${left[1] + 9} ${hem[0] + 1} ${hem[1] - 1}`, p.paper, .69, .61);
  }
  line(`M${ridge} L${crest}`, p.woodDark, 1.3);
}

function paintFarmStand(a: Artist) {
  const { g, p, shape, line, oval, leaf } = a;
  timberPost(a, -49, -108, -26, true);
  timberPost(a, 54, -80, -15, true);
  timberPost(a, -63, -89, -24);
  timberPost(a, 34, -61, 2);
  line("M-61-76 L-47-50 M32-48 l-17 14 M35-55 L51-71", p.woodDark, 2.7);
  const front = "M-64-46 L33-18 L33-3 L-64-30Z";
  const side = "M33-18 L56-32 L56-17 L33-3Z";
  cedarCourses(a, front, -64, -46, 98, 18, .283, false, 135);
  cedarCourses(a, side, 33, -18, 23, 16, -.59, true, 12);

  for (const [x, y, scale, row] of [[-38,-53,.57,0],[-9,-45,.57,1],[17,-37,.57,2],[-48,-39,.65,3],[-18,-31,.65,4],[12,-23,.65,5]]) {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    paintCrate(a);
    for (let i = 0; i < 3; i++) {
      const px = i * 10 - 10, py = -23 + i * .6;
      if (row === 2 || row === 5) {
        g.save();
        g.translate(px, py + 3);
        g.scale(.35, .35);
        paintJam(a);
        g.restore();
      } else {
        oval(px, py, 5.5, 4.4, [p.red, p.shoot, p.brightRed, p.wheat, p.leaf][row], .22, .68);
        leaf(px, py - 2, 5.9, i % 2 ? -.61 : .92, p.leaf);
        line(`M${px - 3} ${py - 1} l2-1.3`, p.cream, .67, .74);
      }
    }
    g.restore();
  }
  shape("M27-79 L56-96 L68-77 L43-60Z", "#bd8158", p.red, -95, -61, 1.15);
  line("M52-91 L61-73 M58-91 L66-78 M44-84 L53-68", p.paper, .85, .65);
  paintAwning(a, [-49,-115], [56,-86], [-67,-90], [43,-60], 9, "#ca674e");
  line("M44-61 L47-64 v5", p.ink, 1.05);
  hangingLantern(a, STAND_LANTERN);

  shape("M-67-17 L-62-45 L-44-41 L-38-11 L-43-10 L-50-34 L-61-36 L-63-16Z",
    p.woodLight, p.wood, -45, -10, .95);
  shape("M-65-43 L-42-37 L-45-15 L-69-21Z", p.woodLight, p.wood, -43, -15, 1);
  shape("M-63-39 L-46-35 L-48-19 L-66-23Z", p.grassEdge, p.ink, -40, -19, .63);
  line("M-61-33 l3-2 2 4 3-1 M-61-27 l8 2 m2 .5 l2 .4 M-60-30 l2 .5", p.cream, .8, .9);
}

function paintBench(a: Artist) {
  const { p, shape, line, oval } = a;
  shape("M-25-28 Q-25-18-18-13 Q-23-6-23-1 L-30-1 Q-30-10-26-16 L-31-27Z M29-18 Q25-12 26-8 Q33-3 33 3 L26 5 Q24-3 20-7 Q16-12 22-20Z",
    "#755e4b", p.ink, -28, 5, 1);
  line("M-28-24 Q-26-17-22-15 Q-27-8-27-3 M25-17 Q20-12 23-8 Q29-2 29 1", p.woodLight, .73);
  shape("M-33-39 Q-14-41 35-26 L34-20 Q-4-31-31-31Z", p.woodLight, p.wood, -41, -20, 1.26);
  shape("M-31-29 Q-13-31 34-18 L33-13 Q-5-24-29-23Z", p.woodLight, p.wood, -31, -13, 1.02);
  shape("M-29-22 Q-10-21 33-10 Q28-4 22-2 Q-5-9-37-15 L-36-18Z",
    p.woodLight, p.wood, -22, -1, 1.26);
  line("M-34-16 Q-8-14 24-5 M-30-18 Q0-17 28-8 M-28-35 Q-12-36 5-32 m8 2 q11 3 17 4 M-27-26 q15 0 29 3",
    p.woodDark, .9, .81);
  line("M-35-16 Q-19-14-8-12 M-28-38 Q-9-38 0-35 M6-21 q11 2 14 4", p.paper, .71, .66);
  line("M-33-17 Q-35-24-29-25 l6 2 M25-5 Q24-14 27-14 l7 2", p.ink, 1.4);
  oval(-27, -35, 1.32, 1.08, p.woodDark); oval(29, -25, 1.11, 1.34, p.woodDark);
}

type ExpansionCrop = "sweet_corn" | "lavender" | "blueberry" | "potato" | "honeydew" | "cherry_tree";

function paintCropHarvest(a: Artist, id: ExpansionCrop) {
  switch (id) {
    case "sweet_corn": return paintCornEar(a);
    case "lavender": return paintLavender(a, 3, true);
    case "blueberry": return paintBlueberries(a, [[-10,-10,6],[4,-16,7.4],[12,-8,6.1],[-1,-5,6.5]]);
    case "potato": return paintPotatoes(a, [[-8,-8,1,-.36], [9,-7,1,.25], [0,-1,.83,-.13]]);
    case "honeydew": return paintMelon(a);
    case "cherry_tree": return paintCherries(a);
  }
}

function paintItemMark(a: Artist, id: HarvestItemId) {
  const { g } = a;
  g.save();
  switch (id) {
    case "apple_tree":
    case "peach_tree":
      paintFruit(a, id === "peach_tree");
      break;
    case "sweet_corn":
    case "lavender":
    case "blueberry":
    case "potato":
    case "honeydew":
    case "cherry_tree":
      g.scale(.78, id === "lavender" ? .47 : .76);
      paintCropHarvest(a, id);
      break;
    case "jam":
    case "cheese":
    case "smoked_fish":
    case "flour":
    case "honey":
      paintArtisan(a, id);
      break;
    case "milk":
    case "wool":
    case "egg":
    case "duck_egg":
    case "goat_milk":
    case "truffle":
    case "goose_egg":
      paintStatus(a, id);
      break;
    case "carp":
    case "trout":
    case "koi":
      g.translate(1, -12);
      g.scale(.68, .68);
      paintFish(a, id, 0);
      break;
    default:
      g.scale(.68, .49);
      paintCrop(a, id, 3, 0, "summer");
  }
  g.restore();
}

function paintItemParcel(a: Artist, id: HarvestItemId) {
  const { g, p, shape, line, oval } = a;
  oval(0, -13, 17.5, 4.5, p.woodDark, .04, 1);
  g.save();
  g.translate(0, -12);
  g.scale(.63, .63);
  paintItemMark(a, id);
  g.restore();
  shape("M-17-13 Q-1-9 18-14 L13-2 Q0 3-13-2Z", p.woodLight, p.wood, -14, 1, .96);
  line("M-16-11 Q0-6 16-12 M-14-6 Q2-2 15-7 M-10-10 l1 8 m7-8 l1 9 m7-10 l1 8 m6-9 l-1 7", p.woodDark, .78, .84);
}

function paintCartWheel(a: Artist, x: number, y: number, scale: number, turn: number) {
  const { g, p, oval, line } = a;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  g.rotate(.23);
  const rim = new Path2D();
  rim.ellipse(0, 0, 14, 19, 0, 0, TAU);
  g.strokeStyle = p.ink;
  g.lineWidth = 5.8;
  g.stroke(rim);
  g.strokeStyle = p.wood;
  g.lineWidth = 3.2;
  g.stroke(rim);
  for (let i = 0; i < 8; i++) {
    const angle = (i + turn) * TAU / 8;
    line(`M0 0 L${Math.cos(angle) * 13} ${Math.sin(angle) * 17.5}`, p.woodDark, 2);
    line(`M1 0 L${1 + Math.cos(angle) * 13} ${Math.sin(angle) * 17.5}`, p.woodLight, .78);
  }
  line("M-12-4 Q-12-12-7-15 M8 14 Q12 9 13 5", p.pathLight, .84, .77);
  oval(0, 0, 4.55, 4.1, p.woodLight, 0, .86);
  oval(.7, -.43, 1.25, 1.28, p.ink);
  g.restore();
}

/** Seated trader on the cart bench — reins in hand so the cart never ghosts alone. */
function paintMerchantDriver(a: Artist) {
  const { g, p, shape, line, oval, eye } = a;
  const coat = "#6d8f78";
  const coatShade = "#40584a";
  const skin = "#e0a574";
  const skinShade = "#b07852";
  g.save();
  g.translate(6, -62);
  g.scale(.88, .88);
  // Seated legs tucked under the bench rail.
  shape("M-10-8 Q-14 2-6 6 Q2 4 4-2 L2-10Z", "#5a6f78", "#3a4a52", -10, 6, .9);
  shape("M6-6 Q14 0 10 8 Q2 10-2 4 L2-8Z", "#6a838c", "#44555c", -8, 8, .9);
  shape("M-8-4 Q-2 1 6-2 L5 4 Q-1 7-8 3Z", "#8a624c", "#65483b", -4, 7, .85);
  // Coat torso + scarf.
  shape("M-14-42 Q-6-48 8-45 Q16-42 15-30 L12-14 Q2-10-12-14 Q-18-22-16-34Z",
    coat, coatShade, -48, -10, 1.2);
  shape("M-8-36 Q0-34 8-37 L7-30 Q0-28-7-30Z", "#c45c4a", "#8a3a32", -37, -28, .55);
  line("M-7-34 Q0-32 7-35 M-10-26 Q-1-23 8-26", p.cream, .7, .75);
  // Far arm holding the reins forward.
  shape("M10-34 Q18-30 22-22 Q24-16 18-16 Q14-20 10-26Z", coat, coatShade, -34, -16, .9);
  oval(19, -16, 3.1, 2.6, skin, .05, .8);
  line("M18-18 Q28-20 36-17 Q42-14 40-12", p.ink, 1.05, .85);
  line("M19-16 Q30-18 38-15", p.woodLight, .7, .7);
  // Near arm resting on the rail.
  shape("M-12-32 Q-20-28-18-18 Q-14-14-10-18 Q-12-24-10-30Z", coat, coatShade, -32, -14, .9);
  oval(-16, -16, 3, 2.5, skin, .05, .8);
  // Head + wide trader hat.
  shape("M-10-58 Q-12-70 0-72 Q14-71 13-58 L14-52 Q8-48-2-49 Q-12-50-10-58Z",
    skin, skinShade, -72, -48, 1.05);
  shape("M-18-62 Q-16-70-4-74 Q10-76 18-70 Q24-66 20-60 Q8-56-10-58 Q-20-58-18-62Z",
    "#c9a05a", "#8a6a38", -76, -56, 1.15);
  shape("M-6-72 Q0-78 8-74 Q6-70-1-70Z", "#d4b06a", "#9a7840", -78, -70, .7);
  line("M-16-62 Q2-58 18-64", p.cream, .85, .7);
  eye(2.5, -58, 1.15);
  eye(9.2, -58.5, 1.05);
  oval(1, -53.5, 2.4, 1.2, p.blossom);
  line("M6-52 Q9-50 11-52", p.woodDark, .75);
  // Satchel strap.
  line("M-8-40 Q2-28 12-36", "#8a624c", 1.4, .85);
  oval(11, -34, 4.5, 3.2, "#a6764e", .1, .75);
  g.restore();
}

function paintMerchantCart(a: Artist, request: HarvestItemId, turn: number) {
  const { g, p, shape, line, oval } = a;
  paintCartWheel(a, 34, -21, .74, turn);
  line("M-16-26 L38-20 L64-29 M21-23 L53-20 Q59-21 68-25", p.ink, 4);
  line("M-16-27 L38-21 L64-30 M21-24 L53-21 Q59-22 68-26", p.woodLight, 2);
  timberPost(a, 45, -90, -34, true);
  timberPost(a, -48, -95, -48, true);
  shape("M-54-52 L24-30 L49-43 L48-30 L25-17 L-54-39Z", p.wood, p.woodDark, -51, -17, 1.3);
  shape("M-54-58 L25-36 L49-50 L49-44 L25-30 L-54-52Z", p.woodLight, p.wood, -57, -29, 1.2);
  line("M-52-43 L24-21 L46-33 M-52-56 L24-34 L46-48", p.paper, .83, .53);
  for (const [i, x] of [-41, -24, -5, 14, 33].entries()) {
    const y = x > 18 ? -42 : -51 + i * 4.3;
    const pigment = [p.pond, p.clay, "#cbb690", p.red, p.meadowDark][i];
    g.save();
    g.translate(x, y);
    g.scale(i % 3 === 0 ? .82 : 1, i % 2 ? 1.16 : .9);
    shape("M-5-17 Q-2-19 4-17 L4-13 Q10-11 8-4 Q7 2-1 1 Q-10 0-9-7 Q-8-12-5-13Z",
      pigment, p.woodDark, -17, 1, .91);
    oval(-.4, -16.7, 5.6, 1.95, p.woodDark, .09, .63);
    line("M-7-7 Q0-3 7-7 M-6-5 Q-2-3 4-4 M-7-10 l2-2", p.paper, .73, .77);
    g.restore();
  }
  timberPost(a, -50, -91, -39);
  timberPost(a, 23, -67, -26);
  paintCartWheel(a, -22, -18, 1, turn);
  // Driver sits on the bench before the awning so the canopy still shades them.
  paintMerchantDriver(a);
  paintAwning(a, [-40,-106], [45,-82], [-60,-91], [27,-64], 7, "#ba7654");
  line("M24-68 L38-64 l1 9 M30-64 v11", p.ink, 1.12);
  g.save();
  g.translate(35, -47);
  g.transform(1, .22, 0, 1, 0, 0);
  shape("M-11-11 Q-2-13 11-11 L11 10 Q0 12-11 10Z", p.woodDark, p.ink, -12, 11, 1);
  shape("M-9-9 H9 V9 H-9Z", p.paper, p.pathLight, -9, 9, .5);
  g.translate(0, 7.6);
  g.scale(.43, .43);
  paintItemMark(a, request);
  g.restore();
}

function paintVillager(a: Artist, accent: string, variant: number, step: -1 | 0 | 1) {
  const { g, p, shape, line, oval, eye } = a;
  const muted = new THREE.Color(p.woodLight).lerp(new THREE.Color(accent), .65);
  const wool = "#" + muted.getHexString();
  const hem = "#" + muted.lerp(new THREE.Color(p.woodDark), .45).getHexString();
  const height = variant === 1 ? 3 : variant === 2 ? -4 : 0;
  const skin = ["#e8ad7a", "#b78059", "#d69468"][variant];
  const hair = [p.woodDark, p.ink, "#aea485"][variant];
  for (const [x, side] of [[-8, 1], [7, -1]]) {
    g.save();
    g.translate(x + step * side * 4.2, step * side < 0 ? -2.2 : 0);
    shape("M-4-15 L4-15 L3-6 Q7-4 7-1 Q3 2-5 0Z", "#7a6450", p.woodDark, -14, 0, .92);
    line("M-3-3 q4 1 8 0", p.woodLight, .79);
    g.restore();
  }
  g.save();
  g.translate(step * .7, -height - Math.abs(step) * .65);
  shape("M-12-39 Q-6-46 8-43 Q17-41 17-30 L22-13 Q15-9 7-11 Q-1-6-8-12 Q-16-10-21-15 Q-17-31-12-39Z",
    wool, hem, -43, -8, 1.3);
  line("M-11-34 Q-12-23-15-16 M3-40 Q1-23 5-12 M11-34 Q11-26 17-17", p.ink, .83, .62);
  line("M-17-16 Q-13-13-8-15 Q-2-10 4-14 M8-14 q6 2 11-1", p.paper, .72, .77);
  for (const y of [-32, -27, -22]) oval(3, y, 1.1, 1.08, p.wheat, -.2, .35);
  shape("M-14-34 Q-20-34-20-28 L-19-21 Q-16-17-14-21 L-13-27Z", wool, hem, -35, -21, .94);
  oval(-17, -20, 3.1, 2.8, skin, .05, .74);
  if (variant === 1) {
    shape("M14-24 Q18-34 25-29 Q29-25 29-20 L26-12 Q21-7 15-12Z", p.woodLight, p.wood, -30, -9, .95);
    line("M16-21 Q21-15 27-20 M17-15 Q21-12 26-15 M17-22 l.8 9 m4-7 l.8 7 m3-7 l-1 6", p.woodDark, .8);
  } else {
    shape("M9-29 Q13-32 17-29 L22-25 Q23-20 18-21 L13-24Z", skin, "#ae7357", -31, -20, .8);
  }
  shape("M-13-51 Q-14-64 0-66 Q15-65 15-54 L17-50 Q18-46 13-46 Q7-38-3-42 Q-13-44-13-51Z",
    skin, "#bc7f60", -66, -41, 1.1);
  shape("M-14-51 Q-17-64-4-66 L10-63 Q5-56 1-57 Q-5-52-7-50 L-11-47Z", hair, p.woodDark, -66, -46, .75);
  if (variant === 2) {
    shape("M-11-49 Q-4-46 2-48 Q7-44 14-48 Q12-36 1-38 Q-9-39-11-49Z", "#d2c5a6", "#a59073", -49, -38, .7);
    line("M-6-45 l4 4 m5-4 l1 4", p.cream, .69);
  }
  eye(2.2, -52, 1.18);
  eye(11.1, -52.9, 1.06);
  oval(-1, -48, 2.6, 1.25, p.blossom);
  line("M5-46 Q8-44 10-47", p.woodDark, .79);
  if (variant === 0) {
    shape("M-18-61 Q-21-65-14-67 Q-10-79 4-77 Q14-77 16-67 Q24-66 22-61 Q7-56-18-61Z",
      p.woodLight, "#a9774f", -78, -59, 1.22);
    line("M-13-66 Q2-62 16-67", wool, 2.8);
    line("M-15-62 Q-1-58 14-62 M-8-73 q5-4 11-3", p.cream, .86, .78);
  } else if (variant === 1) {
    shape("M-16-59 Q-18-76-5-76 Q4-80 14-70 L17-58 Q13-62 8-62 Q5-69-1-65 Q-8-66-11-55Z",
      wool, hem, -78, -55, 1.2);
    line("M-14-58 Q-11-71-1-70 Q9-71 13-63 M-9-43 q1 6 8 5", p.paper, .76, .8);
  } else {
    shape("M-17-61 Q-17-74-6-76 Q7-79 15-69 L15-66 Q24-67 24-62 Q18-57 8-60 Q-3-57-17-61Z",
      wool, hem, -77, -59, 1.25);
    line("M-14-63 Q1-60 15-65 M-8-72 q7-3 13-1", p.paper, 1, .75);
  }
  g.restore();
}

function paintShorelinePump(a: Artist) {
  const { p, shape, line } = a;
  shape("M-24-9 L7-17 L25-9 L24-3 L-7 3 L-24-3Z", p.woodLight, p.woodDark, -15, 3);
  line("M-15-7 l15 5 M-6-10 l15 5 M5-13 l15 5", p.woodDark, .95);
  shape("M-10-7 L-11-30 Q-13-39-2-41 Q8-42 10-31 L8-10 Q0-4-10-7Z",
    "#77847a", "#50564b", -40, -7);
  line("M-8-27 Q-1-23 8-27 M-7-30 v16 M-5-40 l24-8 M16-48 l8 3", p.ink, 2);
  line("M-4-38 L17-46 M-6-29 v12", "#baa987", 1.1);
  shape("M5-29 Q15-33 21-27 Q25-23 23-16 L18-16 Q20-23 14-24 L6-22Z",
    "#849991", "#4e655e", -32, -16);
  shape("M21-14 Q16-8 21-8 Q26-8 21-14Z", p.pond, p.deep, -14, -8, .5);
  line("M19-6 q4-1 7 0", p.paper, .9);
}

function paintHedgerow(a: Artist, links: number, overgrown: boolean) {
  const { p, g, shape, line, leaf } = a;
  const rand = seededInk(289);
  const shrub = (x: number, y: number, scaleX: number, scaleY: number) => {
    g.save();
    g.translate(x, y);
    g.scale(scaleX, scaleY);
    shape("M-23-4 Q-30-10-23-17 Q-25-24-16-25 Q-14-35-5-30 Q1-39 9-31 Q19-34 19-24 Q30-21 24-13 Q30-6 21-2 Q0 5-23-4Z",
      "#8fa653", p.shade, -34, 2, .85);
    for (let i = 0; i < 15; i++) {
      const px = (rand() - .5) * 38, py = -7 - rand() * 17;
      leaf(px, py, 3 + rand() * 6, rand() * 2.4 - 1.2, i % 3 ? p.leaf : p.shoot, p.shoot, .24);
      if (i % 6 === 0) flower(a, px, py - 2, 1.5, i % 2 ? p.cream : p.blossom, p.wheat, 5);
    }
    g.restore();
  };
  if (links & 2) shrub(-16, -8, .94, .78);
  if (links & 8) shrub(16, -8, .94, .78);
  if (links & 4) shrub(-16, 0, .94, .86);
  if (links & 1) shrub(16, 0, .94, .86);
  if (overgrown) {
    for (const x of [-14, 1, 12]) {
      line(`M${x} -18 q3 -15 0 -28`, p.shade, 1.45);
      leaf(x, -32, 13, x * .059, p.leaf);
      leaf(x + 1, -38, 11, x * -.066, p.shoot);
    }
  }
  shrub(0, 0, .99, 1);
}

function paintFarmhouseUpgrade(a: Artist, tier: 1 | 2 | 3) {
  const { p, shape, line, oval } = a;
  if (tier < 2) return;
  line("M-10-141 v-28 M-25-159 h30 M-25-159 l6-3 m-6 3 l6 3", p.ink, 1.9);
  shape("M-10-163 Q-20-165-20-172 Q-15-173-13-169 Q-9-166-6-171 L-6-175 L-3-179 L-1-176 L3-175 L0-173 Q0-164-6-163Z",
    "#e5bf62", "#9e6f38", -179, -163, .8);
  line("M-5-172 q1-2 3-2", p.cream, .85);
  farmhouseFlowers(a, -47, -19, .30, 92);
  farmhouseFlowers(a, 71, -30, -.55, 441);
  hangingLantern(a, [-79, -36]);
  if (tier < 3) return;
  shape("M-45-117 L-25-136 L-4-119 L-4-95 L-26-88 L-45-98Z", p.woodLight, p.wood, -136, -90);
  shape("M-50-116 L-27-142 L-2-123 L-4-116 L-27-134 L-47-112Z", "#bc775c", p.red, -141, -113);
  shape("M-39-114 L-27-122 L-12-113 L-12-100 L-27-95 L-39-101Z", "#809789", "#4c6a61", -122, -95, .9);
  line("M-27-121 v25 M-39-107 l12 4 15-5", p.woodDark, 1.45);
  line("M-37-113 l5-3 M-24-117 l5 3", p.paper, .7, .69);
  for (const [x, y] of [[-65, -46], [-34, -39]]) {
    line(`M${x} ${y-15} l-5 12 h10Z`, p.woodDark, .8);
    oval(x, y - 2, 7, 4, p.leaf, 0, .5);
    shape(`M${x-7} ${y} q7 3 14 0 q-3 8-7 7 q-4 0-7-7Z`, p.woodLight, p.wood, y, y+7, .54);
    flower(a, x - 3, y - 4, 1.8, p.blossom, p.wheat, 5);
    flower(a, x + 3, y - 3, 1.7, p.cream, p.wheat, 5);
  }
}

function pennants(a: Artist, left: number, top: number, right: number, bottom: number) {
  const { p, shape, line } = a;
  const sag = (t: number) => top + (bottom - top) * t + 36 * t * (1 - t);
  line(`M${left} ${top} Q${(left+right)/2} ${(top+bottom)/2+18} ${right} ${bottom}`, p.woodDark, 1.1);
  for (let i = 1; i <= 6; i++) {
    const t = i / 7, x = left + (right - left) * t, y = sag(t);
    shape(`M${x-4} ${y-1} L${x+4} ${y+1} L${x+1} ${y+9}Z`,
      [p.red, p.wheat, p.pond, "#75899c"][i % 4], null, 0, 0, .44);
  }
}

function paintFairStand(a: Artist) {
  const { g, p, shape, oval, line } = a;
  pennants(a, -63, -86, 39, -58);
  g.save();
  g.translate(18, -17);
  g.scale(.6, .6);
  paintCrate(a);
  shape("M-6-13 l-3 13 8-4 6 4 2-13Z", "#52778a", "#355a77", -13, 0, .75);
  oval(0, -13, 8, 7, "#628da5", 0, 1);
  oval(0, -13, 4.6, 4.4, p.wheat, 0, .6);
  line("M-3-15 l2-1 M6-21 v-5 m-3 2 h6", p.cream, 1.1);
  g.restore();
}

function paintVillage(a: Artist, tier: 0 | 1 | 2 | 3) {
  const { g, p, shape, line, oval } = a;
  const cottage = (x: number, y: number, scale: number) => {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    shape("M-36-22 L-15-47 L23-34 L34-26 L32-5 L2 1 L-36-10Z", "#c5a785", "#a9947a", -40, 0, .8);
    shape("M-41-23 L-16-53 L20-46 L39-28 L8-34 L-17-47 L-34-21Z", "#a27367", "#8e6960", -53, -22, .8);
    line("M-26-22 v13 M-8-29 v25 M15-30 v25 M-35-14 L2-3 L32-10", "#856b5b", 1.2);
    shape("M-21-25 l8 1 v9 l-8-1Z M16-24 l8-2 v9 l-8 2Z", "#8c9a8a", null, 0, 0, .56);
    g.restore();
  };
  oval(0, 1, tier === 0 ? 34 : tier === 1 ? 79 : 84, 5, "#8a8d657d", -.025);
  if (tier >= 1) {
    cottage(-43, -9, 1);
    shape("M-57-53 l-1-14 8-2 2 14Z", "#9a8173", null, 0, 0, .7);
    line("M-58-66 l8-2", "#b7a08b", 1.1);
  }
  if (tier >= 2) {
    cottage(12, -10, .96);
    shape("M2-26 L33-20 L29-9 L-4-15Z", "#b79272", null, 0, 0, .65);
    line("M4-25 l-5 11 M13-23 l-4 11 M23-22 l-4 11", p.paper, 2.2, .58);
    line("M-3-14 v10 M28-10 v7", "#776957", 1.8);
  }
  if (tier >= 3) {
    shape("M45-67 L64-70 L72-62 L71-10 L48-7Z", "#c5b393", "#a3917e", -70, -7, .8);
    shape("M40-65 L54-96 L76-64 Q59-59 40-65Z", "#8e887e", "#746f67", -96, -64, .85);
    oval(57, -51, 7, 7, "#daceac", 0, .75);
    line("M57-56 v5 l4 1 M54-97 v-5", "#746454", 1.2);
    pennants(a, 30, -24, 70, -32);
  }
  shape("M-27-1 L-29-8 Q-28-15-23-16 Q-17-15-17-7 L-16 0Z", "#c4b299", "#ab9d83", -17, 0, .84);
  line("M-24-9 h2 M-24-6 h3 M-12 0 v-24", "#796b5b", 1.65);
  shape("M-23-23 l19 2 5 4-7 3-17-2Z", "#b29471", "#9a795f", -24, -14, .65);
  line("M-20-20 l11 1", p.paper, .66);
}

function paintHitch(a: Artist, implement: TractorImplementId) {
  const { p, line, shape, oval } = a;
  line("M15-9 L-2-8 L-9-5", p.ink, 2.6);
  line("M14-10 L0-9", p.woodLight, 1.1);
  if (implement === "plow") {
    shape("M1-9 Q-5-1-20 0 Q-16-9-7-12Z", "#a4a393", "#686c63", -12, 0, .9);
    line("M-16-3 q8-1 14-6", p.paper, 1);
  } else if (implement === "seed_drill") {
    shape("M-18-16 L0-15 L-3-7 L-15-6Z", "#8fa361", p.leaf, -16, -6, .85);
    line("M-16-15 l13 1 M-13-7 v5 M-8-7 v5", p.paper, .85);
    oval(-14, -4, 4, 4, p.woodDark, 0, .68);
  } else if (implement === "reaper") {
    oval(-10, -10, 8, 6, p.wheat, 0, .86);
    line("M-10-15 v10 M-17-10 h14 M-16-13 l12 6", p.woodDark, .92);
    shape("M-22-5 L2-6 L-2-1 L-20 1Z", "#a39a7b", null, 0, 0, .74);
  } else {
    shape("M-16-13 Q-18-19-9-19 Q2-20 2-13 L0-6 L-15-5Z", p.pond, p.deep, -19, -5, .83);
    line("M-13-9 Q-18-8-21-4 M-12-16 l7-1", p.paper, 1.15);
    oval(-23, -3, 3, 1, "#c9d5a2", -.27);
  }
}

const CONSERVATORY_SIZE = [146, 132, 12] as const;
const GLASS_PANES = [
  "M-58-17 V-59 Q-57-83-46-90 L-46-12Z",
  "M-43-11 V-91 Q-35-95-29-89 V-6Z",
  "M-26-5 V-87 Q-15-80-13-57 V-1Z",
  "M-10-2 V-57 L10-65 V-10Z",
  "M13-11 V-66 L33-75 V-20Z",
  "M36-21 V-76 L56-85 V-29Z",
  "M-10-61 Q-12-82-28-91 L-9-99 Q6-96 10-69Z",
  "M13-70 Q9-94-6-100 L14-108 Q30-104 33-79Z",
  "M36-80 Q32-101 17-109 Q44-116 56-89Z",
] as const;

function paintConservatory(a: Artist, lit: boolean) {
  const { g, p, shape, line, leaf } = a;
  if (!lit) {
    shape("M-66-15 L13-52 L65-31 L-11 5 L-66-12Z", p.stone, p.base, -49, 6);
    shape("M-62-17 V-59 Q-60-85-46-93 L12-111 Q44-124 60-89 V-29 L-13 1Z",
      p.woodLight, p.woodDark, -111, 0, 1.5);
  }
  for (const [i, pane] of GLASS_PANES.entries()) {
    shape(pane, lit ? p.cream : i < 6 ? p.pond : "#a8c4a0",
      lit ? "#dc9147" : i < 6 ? p.deep : p.pond, -99, -4, 0);
    if (i >= 6) continue;
    g.save();
    g.clip(new Path2D(pane));
    const x = (i - 2) * 18;
    const floor = i < 3 ? -9 : -6 - (i - 2) * 7;
    for (let j = -1; j <= 1; j++) {
      leaf(x + j * 8, floor, 21 + (i % 3) * 5, j * .45, lit ? "#b9773d" : p.shade, lit ? p.wheat : p.shoot, 0);
      leaf(x + j * 8, floor - 6, 15, -.95 + j * .25, lit ? "#cb9046" : p.leaf, p.shoot, 0);
    }
    if (!lit) {
      line(`M${x-16} -54 l31 -23 m-23 24 l18 -13`, p.cream, 1.15, .62);
      line(`M${x-17} ${floor-28} l34 ${i < 3 ? 9 : -13}`, p.woodDark, 1.8);
    } else {
      g.globalCompositeOperation = "destination-out";
      g.fill(new Path2D(`M${x-17} ${floor-29} l34 ${i < 3 ? 9 : -13} v2 l-34 ${i < 3 ? -9 : 13}Z`));
    }
    g.restore();
  }
  if (!lit) {
    line("M-60-18 L-12-2 L59-30 M-60-57 Q-57-89-43-93 M-43-93 L16-113 M-12-59 L57-89", p.cream, 1.15, .66);
    line("M-37-41 L-37-37 M-53-11 l8 3 m12 3 l8 2 m33 2 l10-4 m13-7 l8-4", p.ink, 1.15);
  }
}

function paintEcologyMachine(a: Artist, type: "beehive" | "compost_bin") {
  const { p, shape, line, oval, leaf } = a;
  if (type === "beehive") {
    for (const x of [-17, 13, 22]) {
      shape(`M${x} -12 l5-2 v13 l-5 2Z`, p.wood, p.woodDark, -14, 1, .85);
    }
    for (const y of [-34, -25, -16]) {
      shape(`M-20 ${y} l17 5 l26-10 v9 l-26 10 l-17-5Z`, p.woodLight, p.wood, y - 5, y + 14, .9);
      line(`M-17 ${y+4} l11 3 m8 1 l15-6`, p.woodDark, .7, .7);
    }
    shape("M-24-36 Q-19-43-7-46 L15-52 Q22-51 27-43 L-1-32Z", p.stone, p.wood, -51, -31);
    line("M-21-37 L-1-33 L24-43 M-8-44 l9 4", p.cream, 1.1, .8);
    shape("M3-13 Q3-20 9-21 Q14-22 15-17Z", p.ink, null, 0, 0, .7);
    shape("M1-12 L16-18 L22-14 L7-8Z", p.woodLight, p.wood, -18, -8, .73);
  } else {
    shape("M-22 1 L-14-32 L-7-31 L-15 0Z M17-1 L10-34 L16-36 L24-4Z", p.woodDark, p.base, -34, 1);
    shape("M-25-27 Q-23-36-12-38 L16-45 Q27-43 29-34 L3-21Z", p.furrow, p.base, -44, -21);
    shape("M-25-27 L3-21 L29-34 Q32-21 23-13 L1-4 Q-19-6-25-15Z", p.woodLight, p.woodDark, -34, -3);
    for (let i = 0; i < 4; i++) line(`M${-24+i} ${-25+i*4} Q-10 ${-21+i*4} 3 ${-19+i*3} L${28-i} ${-31+i*4}`, p.ink, .85, .79);
    shape("M-12-24 L-6-22 Q-4-11-10-7 L-15-9 Q-10-15-12-24Z M13-26 L18-28 Q22-19 16-11 L11-9 Q17-19 13-26Z", p.base, null, 0, 0, .7);
    for (const [x,y] of [[-17,-29],[-5,-31],[6,-35],[16,-37],[23,-35]]) oval(x,y,2,1,p.earth,-.3);
    leaf(2,-30,8,.7,p.leaf);
    line("M27-25 l7-2 v7 l5-2", p.ink, 1.9);
  }
}

function paintWildlife(a: Artist, species: WildlifeSpecies, state: WildlifeInstance["state"]) {
  const { g, p, shape, line, oval, eye } = a;
  const hop = state === "hop" || state === "flee";
  if (species === "frog") {
    oval(-7, -7, 11, 7, p.leaf, -.35, .95);
    oval(6, -8, 9, 7, p.shoot, -.1, .85);
    oval(4, -14, 5, 5, p.leaf, 0, .75);
    oval(12, -13, 4, 4, p.shoot, 0, .75);
    line(hop ? "M-9-5 Q-17-6-20 0 M9-5 L17 0" : "M-13-2 q5 2 9 0 m10 0 q5 2 9 0", p.shade, 2);
    eye(11,-13,1.1);
    line("M10-8 q4 2 7-1", p.ink, .8);
    oval(-6,-9,2,1,p.shade,.3);
  } else if (species === "hedgehog") {
    shape("M-19-4 L-21-9 L-17-10 L-20-14 L-15-15 L-16-20 L-10-19 L-9-23 L-4-21 L0-24 L4-20 L9-21 L12-16 L17-15 L17-5 Q2 2-19-4Z", p.wood, p.woodDark,-24,-2);
    g.save();
    if (state === "forage") g.rotate(.10);
    shape("M4-6 Q4-15 11-15 Q16-14 24-6 Q22-2 11-3Z", p.paper,p.stone,-15,-3,.85);
    oval(22,-6,2.7,1.9,p.ink);
    oval(10,-15,2.8,3,p.woodLight,0,.6);
    eye(16,-9,1);
    g.restore();
    line("M-13-16 l4 4 m3-7 l3 4 m-9 0 l4 4 m7-7 l3 3 m-15 9 l2 1 m18-1 l3 1", p.ink,.95);
  } else if (species === "songbird") {
    line(hop ? "M1-6 l-6 5 m11-5 l6 5" : "M1-6 v5 h4 m4-6 v5 h4", p.woodDark,1.55);
    shape("M-7-8 L-21-11 L-14-15 L-4-13Z", p.shade, p.woodDark,-16,-7,.75);
    oval(1,-10,12,8,p.wheat,-.12,.93);
    oval(8,-17,6,6,p.brightRed,0,.8);
    shape("M2-14 Q4-20 11-20 Q16-17 12-11 Q10-5 5-5 Q8-10 2-14Z", p.red,p.blossom,-20,-5,0);
    shape(hop ? "M-4-10 Q-18-15-16-24 Q-9-24 1-14Z" : "M-10-12 Q-4-17 3-13 Q4-8-6-7Z", p.wood,p.shade,-22,-7,.85);
    shape("M13-17 l6 2 l-6 1Z",p.wheat,null,0,0,.65);
    eye(10,-18,1);
  } else {
    shape("M-9-9 Q-24-2-36-7 Q-37-14-25-17 Q-14-18-8-13Z",p.brightRed,p.red,-18,-5);
    shape("M-36-7 Q-38-13-28-16 L-29-13 L-25-12 L-30-10 L-27-8 Q-32-5-36-7Z",p.cream,p.stone,-16,-5,0);
    shape(hop ? "M-18-11 L-25-1 h5 l12-8 M7-10 L21-1 h-5 l-13-5Z" : "M-16-10 l1 9 h5 l1-10 M6-10 v9 h5 l4-13Z",p.woodDark,null,0,0,.85);
    oval(-3,-12,16,8,p.brightRed,-.15,1.1);
    shape("M8-11 Q7-22 12-25 L14-32 L19-25 L25-29 L26-20 L34-14 L23-10 Q16-6 8-11Z",p.brightRed,p.red,-31,-8,1.1);
    shape("M13-16 Q19-18 23-15 L32-14 L23-10 Q18-8 13-10Z",p.cream,p.stone,-18,-8,0);
    line("M14-28 l2 5 m8-3 l-1 5",p.blossom,1.2);
    oval(33,-14,2.1,1.6,p.ink);
    eye(23,-19,1.16);
  }
}

type IllustratedBuilding = "beehive" | "compost_bin" | "greenhouse" | "barn" | "warehouse" | "water_tower" | "coop" | "fishing_booth" | keyof typeof WORKSHOP_SIZES | "bench" | "water_pump" | "hedgerow";

function paintStructure(a: Artist, type: Exclude<StructureType, IllustratedBuilding | "wild_tree" | "lantern">, damaged: boolean, lowFeed: boolean) {
  const { g, p, shape, line, oval } = a;
  switch (type) {
    case "fence":
    case "gate":
      paintFence(a, damaged);
      break;
    case "rock":
      shape("M-27-5 L-21-16 L-9-24 L8-26 L24-15 L30-5 L19 0 L-13 2Z", "#b2aaa0", "#746a62", -24, 1, 1.3);
      shape("M-21-15 L-9-24 L8-26 L17-20 L-3-12 L-21-13Z", "#d9c7ac", "#a09a81", -26, -12, .54);
      line("M-3-12 L3-6 L20-8 M-13-12 l-3 5", p.ink, 1, .75);
      hatch(a, 2, -3, 6);
      break;
    case "sprinkler":
      // Pedestal only — the brass head spins as a separate decoration.
      oval(0, -2, 16, 4.5, p.woodDark, 0, 1);
      shape("M-7-2 L-5-18 L5-18 L8-2Z", p.wheat, p.woodDark, -18, -2, 1);
      oval(0, -19, 4.2, 3.4, p.pathLight, 0, .85);
      oval(0, -19, 2.1, 1.7, p.pond, -.15, .7);
      line("M-4-16 L4-16", p.cream, .9, .75);
      break;
    case "trough":
      shape("M-31-10 L-29 1 L-24 .5 L-22-13Z M21-12 L22 1 L27 1 L30-12Z", p.wood, p.woodDark, -12, 1, 1);
      shape("M-37-18 L-23-30 Q0-31 36-27 L39-17 L28-6 L-28-5Z", p.woodLight, p.woodDark, -31, -5, 1.25);
      shape("M-31-18 L-22-26 L32-23 L34-18 L26-11 L-26-10Z", p.pond, p.deep, -26, -11, .8);
      line("M5-18 Q14-21 21-18 M15-14 Q22-17 29-16", "#c3d9b7", .9, .8);
      if (lowFeed) {
        line("M-28-17 l7-4 m-5 6 l9-4 m-4 5 l5-2", p.wheat, 1.25, .92);
      } else {
        shape("M-31-21 Q-30-27-24-28 L-25-30 L-17-28 L-18-32 L-11-31 L-4-34 L-4-29 L5-30 L4-26 L10-25 Q11-18 5-14 Q-12-8-27-12Z",
          "#f4ca57", "#b47739", -33, -12, .61);
        line("M-31-18 l11-11 m-8 13 l18-14 m-12 16 l17-10 m-12 11 l19-13 m-14 13 l19-10 m-10 10 l9-7", p.cream, .91, .87);
        line("M-27-14 l10 3 m-8-6 l14 5 m-5-6 l8 4 M-33-18 l-7 4 m6-6 l-5 1", p.wheat, 1.05);
      }
      hatch(a, -21, -6, 7, 4);
      break;
    case "scarecrow":
      line("M0 1 Q-2-30 1-63 M-29-42 L30-45", p.woodDark, 4.8);
      line("M-1 0 L0-31 M-28-43 L25-45", p.woodLight, 1.3);
      shape("M-28-48 L-11-48 L-6-53 L9-52 L17-47 L30-45 L25-39 L13-41 L11-22 Q-2-18-13-24 L-14-41 L-24-40Z", p.brightRed, p.red, -52, -20, 1.1);
      line("M-29-46 l-6-2 m6 4 l-9 2 M27-45 l7-3 m-5 4 l8 1 M-8-22 l-4 6 m8-7 l-1 8 m7-7 l2 5", p.wheat, 1.6);
      oval(1, -58, 10, 11, p.pathLight, -.14, 1);
      a.eye(-2, -58, 1);
      a.eye(5, -59, .96);
      line("M-2-53 Q1-51 5-54", p.ink, 1.15);
      shape("M-17-62 Q-9-66-8-65 L-6-74 L4-76 L12-67 Q20-67 20-63 Q5-59-17-62Z", p.wheat, p.wood, -76, -62, 1);
      break;
    case "tractor":
      paintTractor(a);
      break;
    case "windmill":
      shape("M-49-16 Q-49-33-32-44 Q0-56 33-44 Q51-34 50-14 L48-4 Q9 12-47-3Z",
        p.stone, p.base, -53, 5, 1.5);
      shape("M-41-34 L-31-76 Q-4-88 26-77 L40-35 Q19-20-41-34Z", "#e2c79a", "#aa896c", -83, -27, 1.45);
      farmhouseStone(a, "M-49-16 Q-49-33-32-44 Q0-56 33-44 Q51-34 50-14 L48-4 Q9 12-47-3Z",
        -49, -47, 98, 52, .12, 190, true);
      shape("M-39-74 Q-34-89-10-99 Q12-109 39-76 Q32-68 18-70 L-27-69Z",
        p.red, p.woodDark, -105, -69, 1.4);
      line("M-34-76 Q-19-97-10-96 M-18-78 Q2-84 28-78 M9-96 Q21-90 32-78", p.pathLight, 1.1);
      shape("M-13-3 V-23 Q-11-38 2-37 Q15-36 15-23 V0Z", p.wood, p.woodDark, -37, 0, 1.25);
      line("M-9-5 V-24 Q-8-33 0-34 M-2-33 V-3 M5-32 V-2 M12-27 V-1", p.woodDark, .94);
      oval(8,-16,1.45,1.7,p.wheat);
      for (const [x,y,size] of [[-29,-5,.69],[28,-4,.67],[36,-5,.53]]) {
        g.save();
        g.translate(x,y);
        g.scale(size,size);
        paintSack(a,true);
        g.restore();
      }
      break;
    case "ladybug_box":
      shape("M-23 0 L-21-29 L18-31 L22 0Z", p.woodLight, p.wood, -31, 0, 1.15);
      shape("M-27-27 L-7-43 L22-37 L26-28 L-6-32 L-24-24Z", p.brightRed, p.red, -43, -24, 1);
      for (let x = -14; x <= 14; x += 8) {
        line("M" + x + " -28 v24", p.woodDark, .8);
        oval(x + 3, -12 - Math.abs(x) % 5, 2, 2.6, p.ink, .2);
      }
      g.save();
      g.translate(-9, -34);
      g.rotate(-.25);
      oval(0, 0, 6, 6.4, p.red, 0, .72);
      oval(0, -5, 3.15, 2.4, p.ink);
      line("M0-4 L0 6", p.ink, .82);
      for (const [x, y] of [[-3,-1],[3,-1],[-2,3],[2,3]]) oval(x, y, .9, .9, p.ink);
      g.restore();
      break;
    case "owl_perch":
      shape("M-6 0 L-3-48 L3-49 L5 0Z", p.woodLight, p.woodDark, -49, 0, 1);
      hatch(a, -3, -9, 3, 2.2);
      shape("M-20-49 L19-51 L19-46 L-20-44Z", p.woodLight, p.wood, -51, -44, 1);
      shape("M-14-54 Q-18-66-12-71 L-13-78 L-5-73 L5-74 L12-79 L13-71 Q20-63 12-54 Q1-48-14-54Z", "#a2836c", p.woodDark, -78, -51, 1.05);
      for (const x of [-6, 6]) {
        oval(x, -65, 5.9, 6.7, p.cream, x * .03, .52);
        a.eye(x, -65, 1.7);
      }
      shape("M-3-61 L3-61 L0-57Z", p.wheat, p.woodLight, -62, -57, .45);
      line("M-7-57 q2 3 4 0 m5 1 q2 3 4 0 M-6-52 v4 m10-4 v4", p.woodDark, .93);
      break;
  }
}

function paintPest(a: Artist, type: PestType) {
  const { p, shape, oval, line } = a;
  if (type === "crow") {
    shape("M-24-8 L-17-15 L-8-18 Q-1-24 4-30 Q15-36 20-28 Q24-23 17-17 Q17-5 5-4 Q-4-2-12-8 L-21-5Z", "#61545b", "#332e35", -34, -4, 1);
    shape("M-8-15 Q2-23 12-19 Q10-10-4-8 L-14-9Z", "#7e6264", "#3d323a", -22, -8, .62);
    line("M-9-12 Q0-13 7-17 M-3-10 L8-14 M0-5 L-2 0 l-4 .5 M8-5 L7 0 l4 .5", p.ink, .9);
    shape("M18-25 L27-22 L18-20Z", p.woodLight, p.woodDark, -25, -19, .65);
    a.eye(14, -26, 1.55);
  } else if (type === "aphids") {
    for (const [x, y, r] of [[-10,-6,4], [1,-10,5],[11,-5,3.5]]) {
      line("M" + (x - 5) + " " + (y + 4) + " l3-5 m8 1 l3 5 M" + x + " " + (y - 3) + " l-2-5 m3 4 l4-3", p.ink, .8);
      oval(x, y, r, r * .81, p.shoot, .37, .59);
      oval(x + 2, y - 1, r * .5, r * .54, p.leaf, .3, .4);
      a.eye(x + 2.6, y - 1.8, .6);
    }
  } else {
    shape("M-19-2 Q-8-2-6-7 Q0-12 7-5 Q12-4 15-11 Q21-16 23-7 Q27 1 18 1 L-15 1Z", "#a29868", p.wood, -13, 0, .8);
    line("M17-10 l-2-7 m6 7 l2-9 M-13-1 Q1 2 15-1", p.ink, 1);
    oval(15, -17, 1.25, 1.45, p.woodLight, .3, .45);
    oval(23, -19, 1.3, 1.38, p.woodLight, -.3, .45);
    a.eye(19, -8, .8);
    line("M19-5 q2 2 4 0", p.woodDark, .75);
  }
}

function paintStatus(a: Artist, icon: Status) {
  const { p, shape, oval, line } = a;
  switch (icon) {
    case "zzz":
      shape("M-21-8 Q-18-9-14-9 L-14-7 L-18-2 L-14-3 L-13-1 Q-17 0-21 0 L-21-2 L-17-7 L-21-6Z",
        p.cream, p.paper, -9, 0, .78);
      shape("M-11-17 Q-6-19 1-19 L2-16 L-5-8 L2-10 L3-7 Q-4-5-10-5 L-11-8 L-3-16 L-10-14Z",
        p.cream, p.paper, -19, -5, .95);
      shape("M6-26 Q12-29 21-30 L22-26 L13-16 L22-19 L23-15 Q15-12 7-11 L6-15 L15-25 L7-22Z",
        p.cream, p.paper, -30, -11, 1.15);
      break;
    case "heart":
      shape("M0 0 C-18-11-14-22-7-22 Q-2-22 0-17 Q5-25 12-20 Q20-14 0 0Z", "#f19a84", p.red, -22, 0, 1);
      line("M-9-15 Q-7-19-4-17", p.cream, 1.7);
      break;
    case "coin":
      oval(-1, -11, 8, 10, p.wheat, .23, 1);
      oval(-2, -12, 5.4, 7.3, "#f1c86e", .23, .62);
      line("M-4-17 l4 5-4 4 M11-19 v7 m-3-3 h6", p.cream, 1.15);
      break;
    case "alert":
      shape("M0 3 Q-3-2-10-7 Q-18-12-12-21 Q-7-28 2-27 Q16-26 16-16 Q16-7 5-3Z", p.pathLight, p.wheat, -27, 3, 1.1);
      line("M1-21 Q-1-17 0-13", p.ink, 3.3);
      oval(0, -8, 1.7, 1.7, p.ink);
      break;
    case "milk":
      shape("M-8-7 L-7-15 L-4-19 L-4-24 L4-24 L4-19 L8-15 L9-4 Q1 0-8-4Z", "#fff9ed", "#d9ddc7", -23, 0, .9);
      shape("M-5-25 L5-25 L6-21 L-5-21Z", p.pond, p.deep, -25, -21, .73);
      line("M-7-9 Q0-11 8-9", p.pond, 3.4);
      break;
    case "goat_milk":
      shape("M-9-6 Q-11-11-8-15 L-5-18 L-5-24 L4-24 L5-18 Q10-14 10-6 Q9 0 0 0 Q-8 0-9-6Z",
        "#fbf2dd", "#d4bb9b", -24, 0, .89);
      shape("M-6-25 Q0-26 5-25 L6-21 Q0-19-6-22Z", "#a99bb5", "#807291", -25, -20, .62);
      shape("M-8-13 Q0-11 8-14 L9-7 Q0-4-8-7Z", "#b6a4bf", "#a28bac", -13, -6, 0);
      line("M-2-8 q2-6 6-3 q-1 4-6 3Z", "#f0e6d2", .8);
      break;
    case "truffle":
      shape("M-14-7 Q-17-12-12-16 Q-11-21-5-20 Q0-25 6-21 Q12-23 13-16 Q18-12 14-8 Q16-3 9-2 Q3 2-2-1 Q-11 2-14-7Z",
        "#94715b", "#57423d", -22, -1, 1);
      for (const [x, y] of [[-10,-12],[-5,-15],[1,-19],[8,-16],[-1,-10],[6,-11],[-9,-6],[-3,-4],[8,-5]]) {
        shape(`M${x} ${y} q1-3 4-2 q0 3-2 4Z`, "#866b59", "#624a43", y - 3, y + 2, .41);
      }
      line("M-8-17 l3-1 M-11-11 l1-2 M3-16 l3-1", "#c6a286", .84, .79);
      break;
    case "wool":
      for (const [x, y, r] of [[-7,-8,7],[2,-7,7],[7,-13,6],[-6,-15,6],[0,-17,6],[0,-11,6]]) oval(x, y, r, r * .83, "#f7e8c4", -.19, .61);
      line("M-9-9 Q-5-13-2-9 M3-15 Q7-18 10-14 M-5-19 Q-1-22 2-19", p.wood, .95);
      break;
    case "egg":
    case "duck_egg":
      shape("M0-25 C6-25 12-13 10-7 Q8 0 0 0 Q-11 0-11-9 Q-11-19 0-25Z", icon === "egg" ? "#fff0d1" : "#bfe2cf", icon === "egg" ? "#d5ad8d" : p.pond, -25, 0, 1);
      oval(-4, -17, 2.5, 4, "#fff9ec", .33);
      for (const [x,y,r] of [[-3,-9,1],[5,-7,.95],[1,-5,.65],[6,-12,.76],[-6,-5,.65]]) oval(x, y, r, r * .8, icon === "egg" ? p.woodLight : p.deep, .3);
      break;
    case "goose_egg":
      shape("M2-28 C9-29 15-17 13-8 Q11 1 1 1 Q-11 1-13-8 Q-15-21 2-28Z", "#fbefd8", "#d6c1a3", -29, 1, 1);
      oval(-5, -19, 2.85, 4.35, "#fffae9", .48);
      for (const [x,y,r] of [[-5,-8,.65],[8,-7,.85],[1,-4,.68],[8,-14,.56],[-7,-11,.57],[-4,-4,.58]]) {
        oval(x, y, r, r * .69, "#b49a82", .32);
      }
      break;
  }
}

function paintDecoration(a: Artist, type: Decoration, variant: number, season: Season) {
  const { g, p, line, oval, shape, leaf } = a;
  if (type === "grass" || type === "wildflowers") {
    const rand = seededInk(999 + variant * 373);
    if (season === "winter") {
      line("M-4 0 Q-6-3-7-6 M0 0 Q1-2 1-5 M3 0 l3-3", p.woodDark, .86, .72);
      shape("M-13 1 Q-10-2-7-1 Q-4-4 0-1 Q3-2 5 1 Q0 3-5 2 Q-9 4-13 1Z", p.cream, "#d8caa7", -3, 3, 0);
      oval(8, 1, 3.4, 1.3, p.paper, .08);
      return;
    }
    const autumn = season === "autumn";
    const [light, mid, shade] = autumn ? ["#c3a574", "#977a50", p.woodDark] : CANOPY_PIGMENTS[season];
    const blades = autumn ? 3 + variant % 2 : season === "summer" ? 10 : 8;
    for (let i = 0; i < blades; i++) {
      const fan = i / (blades - 1) - .5;
      leaf(fan * 10 + (rand() - .5) * 4, 0, (6 + rand() * 12) * (autumn ? .68 : 1),
        fan * 1.65, i % 3 ? mid : light, shade, .28);
    }
    if (type === "wildflowers") {
      const count = autumn ? 2 : 4 + variant % 2;
      for (let i = 0; i < count; i++) {
        const x = (i / (count - 1) - .5) * 23 + (rand() - .5) * 3;
        const y = -(autumn ? 6 + rand() * 7 : 10 + rand() * 12);
        line(`M${x * .30} 0 Q${x * .72} -5 ${x} ${y}`, shade, .92);
        flower(a, x, y, autumn ? 1.8 : 2.4 + rand() * .55,
          autumn ? p.wheat : i % 3 === variant ? p.blossom : p.cream, p.wheat, 5);
      }
    }
  } else if (type === "bee") {
    const wingY = variant ? -5 : -7;
    shape(`M-2-1 Q-9 ${wingY + 2}-5 ${wingY - 1} Q-1 ${wingY - 3} 0-2 Q0 ${wingY - 2} 4 ${wingY - 1} Q8 ${wingY + 1} 3-1Z`,
      p.cream, "#cabf9e", wingY - 3, 0, .55);
    shape("M-7 1 Q-5-3 0-3 Q7-3 7 1 Q6 6 0 6 Q-5 6-7 1Z", p.wheat, "#b6793c", -3, 6, .8);
    line("M-3-2 Q-4 1-2 5 M1-2 Q0 2 2 5 M6-1 l2-2 m-2 2 l3 .2", p.ink, 1.25);
    oval(5.7, 0, .8, .8, p.ink);
  } else if (type === "petal") {
    shape("M-6 0 Q-6-4-1-6 Q2-6 2-3 Q6-4 7-1 Q4 5-3 5Z", p.blossom, "#c7796d", -6, 5, .46);
    line("M-4 3 Q1 1 3-3", p.cream, .75, .76);
  } else if (type === "autumn_leaf") {
    shape("M-7 6 Q-7 1-5-1 L-6-3 L-2-4 L0-7 L2-5 L7-8 L6-3 L8-1 L5 0 L5 3 Q0 8-7 6Z",
      variant ? p.brightRed : p.wheat, variant ? p.red : p.wood, -8, 7, .65);
    line("M-9 8 Q-3 4 5-5 M-2 1 l-2-2 m5-1 l3 .7", p.woodDark, .73, .83);
  } else if (type === "snow") {
    line("M-5-3 L5 3 M-5 3 L5-3 M0-6 V6 M-4-1 l2-1 -1-2 M3 1 l1 1 -.5 2", "#e8e5c8", 1.4, .91);
    oval(0, 0, 1.35, 1.2, p.cream);
  } else if (type === "frost_haze" || type === "fog_haze" || type === "brush_smoke") {
    const smoke = type === "brush_smoke";
    const fog = type === "fog_haze";
    const lobes = smoke ? [[-12,4,16],[0,-4,23],[13,-8,17]] : [[-21,1,18],[0,-2,25],[21,1,18]];
    for (const [x, y, r] of lobes) {
      g.save();
      g.translate(x, y);
      g.scale(1, smoke ? .61 : fog ? .39 : .32);
      const veil = g.createRadialGradient(0, 0, 0, 0, 0, r);
      veil.addColorStop(0, smoke ? "#bdb1a8ae" : fog ? "#eee8dbb6" : p.cream + "a3");
      veil.addColorStop(.55, smoke ? "#c4b9af55" : fog ? "#dfe4df78" : "#efe3c35a");
      veil.addColorStop(1, "#ede6da00");
      g.fillStyle = veil;
      g.fillRect(-r, -r, r * 2, r * 2);
      g.restore();
    }
  } else if (type === "snow_wisp") {
    const glaze = g.createLinearGradient(-30, 0, 30, 0);
    glaze.addColorStop(0, "#e5ece900");
    glaze.addColorStop(.46, "#edf1edac");
    glaze.addColorStop(1, "#edf1ed00");
    g.fillStyle = glaze;
    g.fill(new Path2D("M-30 5 C-13-7 2 7 29-6 C17 7 0 5-12 4 Q-21 3-30 5Z M-22 9 Q-10 5 6 9 Q-10 8-22 9Z"));
    oval(13, -8, 1.3, .7, "#f4f0e3");
    oval(-18, 2, .8, .58, "#e4ebea");
  } else if (type === "flood_pool") {
    g.save();
    g.rotate(variant * .8);
    const pool = "M-31-4 C-31-17-17-24-8-22 Q1-23 11-27 C22-27 31-18 29-8 C29 0 34 8 24 17 Q15 26 4 23 Q-9 28-18 20 C-31 16-33 7-31-4Z";
    shape(pool, "#9ec4b496", "#638d82bc", -28, 26, 0);
    g.clip(new Path2D(pool));
    shape("M-31 3 Q-15 16 3 12 Q16 10 34-3 L34 24 L-31 30Z", "#d0c8a662", "#adc3a884", 2, 23, 0);
    shape("M-24-5 C-15-16 1-13 10-21 Q24-23 25-12 Q20 2 5 3 Q-11 9-24-5Z", "#bad5c4aa", "#81afa382", -22, 9, 0);
    line("M-30 4 Q-28 14-19 17 M-22-10 Q-13-18-3-16 M-4 20 Q7 20 14 17 M20-14 Q26-12 28-5", "#e6deb788", 1.4);
    line("M-22 1 q8-4 16-3 M4-8 q7-3 13-2 M-8 9 q6-1 12-2", "#f3efd1", .95, .65);
    g.restore();
  } else if (type === "brush_flame") {
    const tip = variant ? 7 : -5;
    oval(0, 19, 19, 5, "#8f664870", -.05);
    shape(`M-14 16 Q-22 8-16-3 Q-13 4-7 2 Q-12-11 ${tip}-26 Q${tip - 3}-16 8-8 Q13-2 12 4 Q17-1 17-7 Q24 8 13 17 Q4 24-14 16Z`,
      "#e6ae69", "#be6650", -24, 22, .57);
    shape("M-8 16 Q-9 6-3 2 Q0-2 1-8 Q6-3 9 4 Q14 18 3 19 Q-4 20-8 16Z", "#f9d899", "#e79866", -10, 20, 0);
    line("M-2 14 Q-4 10 1 6 M-21 17 l-6-4 M16 17 l5-3", "#f8db9e", 1.05, .8);
  } else if (type === "brush_embers") {
    for (const [x,y,r] of [[-14,5,1.8],[0,-13,2.1],[12,-4,1.6],[-3,10,1.05],[17,9,1.35]]) {
      oval(x, y, r * 1.7, r * 1.5, "#d9996760", -.31);
      oval(x, y, r, r * .72, "#ebbd80", -.32);
    }
  } else if (type === "splash") {
    line("M-19 7 Q-12 2-6 8 M4 8 Q10 4 20 7 M-15 13 Q0 17 16 12", "#e5dfb8", 1.25, .76);
    for (const [x,y,angle] of [[-15,-1,-.65],[-9,-7,-.42],[10,-4,.65],[19,1,.9]]) {
      oval(x, y, 1.55, 2.95, "#c9e2d0", angle, .34);
    }
  } else if (type === "butterfly") {
    const golden = variant >= 2;
    g.save();
    g.scale(variant % 2 ? .6 : 1, 1);
    shape("M0 0 C-11-2-17-14-10-16 Q-5-18 0-9 Q6-18 11-15 C17-13 12-2 0 0Z",
      golden ? p.cream : p.pathLight, golden ? p.wheat : p.brightRed, -17, 1, .75);
    line("M0-7 L0 1 M0-7 l-3-4 m3 4 l3-4", p.ink, .8);
    oval(-7, -10, 1.5, 1.6, p.ink);
    oval(7, -10, 1.5, 1.6, p.ink);
    if (golden) line("M-12-12 Q-11-16-7-14 M8-14 Q11-15 12-11", p.cream, 1.28);
    g.restore();
  } else if (type === "windmill_sails") {
    for (let i = 0; i < 4; i++) {
      g.save();
      g.rotate(i * Math.PI / 2);
      shape("M-2 3 L-3-54 L1-55 L3 2Z", p.woodLight, p.woodDark, -54, 1, .9);
      shape("M-2-18 L-2-53 L15-50 L12-19Z", "#fff1cb", "#d5b38c", -54, -20, .9);
      line("M3-51 L3-20 M9-50 L8-20 M-1-44 L14-43 M-1-36 L13-35 M-1-29 L12-28", p.woodDark, .72, .73);
      g.restore();
    }
    oval(0, 0, 5.5, 5.5, p.woodDark, 0, .9);
    oval(0, 0, 2.1, 2.1, p.wheat, 0, .5);
  } else if (type === "sprinkler_arm") {
    // Two opposite brass arms with nozzle tips — spins in screen space like windmill sails.
    for (let i = 0; i < 2; i++) {
      g.save();
      g.rotate(i * Math.PI);
      shape("M-1.5 2 L-2-18 L2-18 L2 2Z", "#c9b07a", "#7a5a3d", -18, 2, .85);
      shape("M-2-12 L-1.5-20 L14-19 L13-12Z", "#e8d4a0", "#9a7348", -20, -11, .9);
      oval(14, -16, 3.2, 2.6, p.pond, -.1, .75);
      oval(14, -16, 1.4, 1.1, "#d7ebe3", -.2, .55);
      line("M1-15 L12-15", p.cream, .85, .7);
      g.restore();
    }
    oval(0, 0, 4.2, 4.2, "#8a6a42", 0, .9);
    oval(0, 0, 2.2, 2.2, p.pond, -.15, .7);
    oval(0, 0, 1.1, 1.1, p.cream, 0, .5);
  } else if (type === "ripple") {
    line("M-26 0 C-17-13 21-13 28-1 C31 9-11 13-22 6", "#e7f0ca", 1.4, .8);
    line("M-20 0 C-12-6 13-8 22-1", "#aee0d1", .9, .73);
  } else if (type === "pond_surface") {
    line("M-27 3 Q-10-4 7-1 M12-1 Q20-1 25 2 M-15 8 Q-5 5 6 6", p.deep, 2.1, .7);
    line("M-26 2 Q-11-4 6-2 M12-2 Q18-2 24 1", p.foam, 1.9, .85);
    line("M-23-3 Q-18-6-12-6 M-13 7 Q-5 5 3 5 M15-7 Q19-7 22-6", p.cream, 1.65, .84);
    shape("M-3-5 Q3-6.2 5-9 Q6-6.1 10-5 Q6-4.4 5-2 Q3-4.4-3-5Z", p.cream, p.foam, -9, -2, 0);
  } else if (type === "fish_shimmer") {
    line("M-28 2 C-25-12 20-14 28-3 C34 10-16 17-26 7 M-19 1 C-14-6 13-10 22-4", "#b6eee2", 2.1, .69);
    line("M-27 1 Q-24-7-10-8 M14 9 Q27 6 29 0 M18-8 l8 2 M22-11 l-1 8", "#ffedb2", 1.65);
    oval(-21, 9, 1.8, 1.25, "#fff5c8", -.25);
  } else if (type === "feed_ripple") {
    line("M-26 1 C-23-15 22-15 27-2 C32 11-11 18-23 9", "#d2edd5", 2, .75);
    for (const [x, y, r] of [[-5, -2, 4], [5, 3, 3.5], [8, -4, 2]]) {
      oval(x, y, r, r * .7, "#deb477", -.22, .65);
      line(`M${x - 1} ${y - 1} l2-.5`, p.cream, .94);
    }
  } else if (type === "dew") {
    for (const [x, y, width, height] of [[-14, 3, 17, 8], [2, -2, 23, 12], [14, 4, 15, 7]]) {
      g.save();
      g.translate(x, y);
      g.scale(1, height / width);
      const haze = g.createRadialGradient(0, 0, 0, 0, 0, width);
      haze.addColorStop(0, "#e7efcf8c");
      haze.addColorStop(.44, "#bddec65e");
      haze.addColorStop(1, "#b9d8cf00");
      g.fillStyle = haze;
      g.fillRect(-width, -width, width * 2, width * 2);
      g.restore();
    }
    line("M-22 3 Q-16 1-8 1 M-2-4 Q7-7 17-5 M7 5 Q15 4 22 5", "#e7efd6", 1.1, .58);
    for (const [x, y] of [[-17, -2], [-6, 4], [5, -3], [16, 2]]) {
      oval(x, y, 1.1, .68, "#d5e9d3", -.25);
      oval(x - .28, y - .15, .48, .39, p.cream);
    }
  } else if (type === "mist") {
    shape("M0-23 Q20-4 14 8 Q8 21-6 16 Q-24 11-13-5Z", "#eff9d3c9", "#9edbcc8a", -21, 15, 0);
    line("M-6-12 Q-15 1-8 8", "#fffeedb9", 2.4);
  } else if (type === "machine_sparkle") {
    shape("M0-16 Q2-3 14 0 Q2 3 0 16 Q-3 3-14 0 Q-3-2 0-16Z", "#fff4c4", "#ecb254ad", -16, 16, 0);
    oval(-18, 9, 2.25, 2.1, "#ffdb98");
    oval(13, -12, 2.1, 1.8, "#fff2c1");
  } else if (type === "flour_dust") {
    for (const [x, y, r] of [[-12, 3, 12], [0, -2, 17], [12, 4, 11]]) {
      const puff = g.createRadialGradient(x, y, 1, x, y, r);
      puff.addColorStop(0, "#fff2ccad");
      puff.addColorStop(.5, "#efc68670");
      puff.addColorStop(1, "#e1b97400");
      g.fillStyle = puff;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (const [x, y, r] of [[-18, -6, 1.2], [-7, 8, 1.5], [3, -16, 1.4], [18, -5, 1], [20, 9, 1.3]]) {
      oval(x, y, r, r * .88, "#fff4d1bc");
    }
  } else if (type === "workshop_steam") {
    line("M-12 13 C-19 3 2 1-1-7 S-10-14-3-23 M5 15 C-4 7 16 0 13-8 S8-14 13-19", "#e8dfc6", 5.1, .55);
    line("M-12 13 C-19 3 2 1-1-7 S-10-14-3-23 M5 15 C-4 7 16 0 13-8 S8-14 13-19", "#fff3d8", 2.2, .9);
  } else if (type === "hearth_smoke") {
    for (const [x, y, radius] of [[-9, 9, 13], [1, 2, 17], [4, -8, 14], [-3, -13, 11]]) {
      const wisp = g.createRadialGradient(x, y, 1, x, y, radius);
      wisp.addColorStop(0, "#eee0c793");
      wisp.addColorStop(.51, "#d8cbb478");
      wisp.addColorStop(1, "#c4bfd100");
      g.fillStyle = wisp;
      g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    line("M-11 12 C-11 4 14 2 12-8 Q11-15 1-15 Q-5-15-4-10", "#f6ebd4", 2.1, .23);
  } else {
    const gradient = g.createRadialGradient(0, 0, 0, 0, 0, 31);
    gradient.addColorStop(0, "#fff6b7ff");
    gradient.addColorStop(.27, "#ffc35bd1");
    gradient.addColorStop(.66, "#f59a3545");
    gradient.addColorStop(1, "#f59a3500");
    g.fillStyle = gradient;
    g.fillRect(-31, -31, 62, 62);
    if (type === "firefly") oval(0, 0, 4.5, 4.1, "#fff8c2");
  }
}

export interface StyleBSprite {
  texture: THREE.CanvasTexture;
  pixelWidth: number;
  pixelHeight: number;
  pivotY: number;
  pixels?: Uint8ClampedArray;
}

type Draw = (artist: Artist) => void;

const ANIMAL_ART: Record<AnimalSpecies, {
  bounds: readonly [width: number, height: number];
  draw: (a: Artist, pose: AnimalPose, variant: number, baby: boolean) => void;
}> = {
  cow: { bounds: [105, 59], draw: paintCow },
  sheep: { bounds: [78, 54], draw: paintSheep },
  chicken: { bounds: [55, 43], draw: (a, pose, _variant, baby) => paintBird(a, false, pose, baby) },
  duck: { bounds: [55, 43], draw: (a, pose, _variant, baby) => paintBird(a, true, pose, baby) },
  pig: { bounds: [94, 55], draw: paintPig },
  goat: { bounds: [82, 73], draw: paintGoat },
  horse: { bounds: [124, 101], draw: paintHorse },
  goose: { bounds: [104, 65], draw: paintGoose },
};

const MATURE_CROP_BOUNDS: Partial<Record<CropId, readonly [width: number, height: number]>> = {
  sweet_corn: [82, 91], blueberry: [78, 65], lavender: [62, 68], honeydew: [82, 56],
};

export class StyleBAtlas {
  private readonly cache = new Map<string, StyleBSprite>();

  private sprite(key: string, width: number, height: number, bottom: number, draw: Draw, textureGrain = true, density = 3) {
    const cached = this.cache.get(key);
    if (cached) return cached;
    const canvas = document.createElement("canvas");
    canvas.width = width * density;
    canvas.height = height * density;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("Unable to create the farm illustration canvas.");
    g.scale(density, density);
    g.translate(width / 2, height - bottom);
    g.lineCap = "round";
    g.lineJoin = "round";
    draw(artist(g));
    if (textureGrain) {
      const rand = seededInk(width * 1121 + height);
      g.globalCompositeOperation = "source-atop";
      for (let i = 0; i < width * height / 12; i++) {
        const x = rand() * width - width / 2;
        const y = rand() * height + bottom - height;
        g.fillStyle = i % 3 ? "#fff0bd29" : "#49332b23";
        g.fillRect(x, y, .27 + rand() * .9, .33 + rand() * .56);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 4;
    const result = { texture, pixelWidth: width, pixelHeight: height, pivotY: bottom / height };
    this.cache.set(key, result);
    return result;
  }

  farmer(pose: FarmerPose, accentColor = DEFAULT_FARMER_ACCENT, carrying = false, phase = .5) {
    if (pose === "walkA" || pose === "walk1") {
      pose = "walk";
      phase = 0;
    } else if (pose === "walkB" || pose === "walk2") {
      pose = "walk";
      phase = .5;
    }
    if (!carrying) {
      if (pose === "work" || pose === "hoe") pose = "work_till";
      else if (pose === "water") pose = "work_water";
      else if (pose === "tend") pose = "work_plant";
    }
    const work = farmerWorkKind(pose);
    if (work) {
      // Sample a bounded set of ink frames and share them across repeat chores.
      const intervals = 12;
      const frame = Math.round(THREE.MathUtils.clamp(phase, 0, 1) * intervals);
      const [width, height, bottom] = FARMER_WORK_BOUNDS[work];
      return this.sprite(`farmer/${pose}/${accentColor}/${frame}`, width, height, bottom,
        a => paintFarmer(a, pose, accentColor, false, frame / intervals), true, 2);
    }
    if (pose === "riding") return this.sprite(`farmer/riding/${accentColor}`, 106, 100, 7, a => paintTractor(a, accentColor));
    const frame = pose === "walk" ? THREE.MathUtils.euclideanModulo(Math.round(phase * FARMER_WALK_FRAMES), FARMER_WALK_FRAMES) : 0;
    return this.sprite(`farmer/${pose}/${accentColor}/${carrying}/${frame}`, 80, 100, 7,
      a => paintFarmer(a, pose, accentColor, carrying, frame / FARMER_WALK_FRAMES), true, 2);
  }

  crop(id: CropId, stage: GrowthStage, variant: number, season: Season = "spring", cultivar?: CultivarId, giant = false) {
    const tree = CROP_CATALOG[id].isTree;
    const prizeMelon = id === "honeydew" && stage === 3 && giant;
    const mature = stage >= 2;
    const [width, height] = tree ? (mature ? [166, 170] : [45, 85])
      : prizeMelon ? [96, 61]
        : mature ? MATURE_CROP_BOUNDS[id] ?? [66, 76] : [id === "blueberry" ? 50 : 42, 42];
    const canopy = tree || id === "blueberry" ? season : "";
    return this.sprite(`crop/${id}/${stage}/${variant}/${canopy}/${cultivar ?? ""}/${prizeMelon}`, width, height, 6,
      a => paintCrop(a, id, stage, variant, season, cultivar, prizeMelon));
  }

  cropHarvest(id: ExpansionCrop) {
    return this.sprite("crop_harvest/" + id, 53, id === "lavender" ? 69 : 64, 7, a => paintCropHarvest(a, id));
  }

  animal(species: AnimalSpecies, pose: AnimalPose, variant: number, baby = false) {
    const { bounds: [width, height], draw } = ANIMAL_ART[species];
    return this.sprite(`animal/${species}/${pose}/${variant}/${baby}`, width, height, 5, a => draw(a, pose, variant, baby));
  }

  companion(species: CompanionSpecies, pose: CompanionPose, variant: number, step: 0 | 1 = 0) {
    const frame = pose === "walk" || (species === "dog" && pose === "idle") ? step : 0;
    const [width, height] = species === "dog" ? [106, 65] : [98, 55];
    return this.sprite(`companion/${species}/${pose}/${variant}/${frame}`, width, height, 5, a => {
      if (species === "dog") paintDog(a, pose, variant, frame);
      else paintCat(a, pose, variant, frame);
    });
  }

  fish(species: FishSpecies, stroke = 0) {
    return this.sprite("fish/" + species + "/" + stroke, 76, 52, 26, a => paintFish(a, species, stroke));
  }

  carry(kind: CarryKind) {
    return this.sprite("carry/" + kind, 62, 48, 6, a => paintCarry(a, kind));
  }

  artisan(id: ArtisanProductId) {
    return this.sprite("artisan/" + id, 56, 45, 6, a => paintArtisan(a, id));
  }

  itemParcel(id: HarvestItemId) {
    return this.sprite("item_parcel/" + id, 62, 48, 6, a => paintItemParcel(a, id));
  }

  merchantCart(request: HarvestItemId, wheelPhase = 0) {
    // Only the repeating interval between two spokes needs to animate.
    const frames = 4;
    const frame = THREE.MathUtils.euclideanModulo(Math.round(wheelPhase * frames), frames);
    return this.sprite(`merchant_cart/${request}/${frame}`, 146, 122, 8, a => paintMerchantCart(a, request, frame / frames));
  }

  villager(accent: string, variant: number, step: -1 | 0 | 1) {
    return this.sprite(`villager/${accent}/${variant}/${step}`, 68, 91, 7, a => paintVillager(a, accent, variant, step));
  }

  planFrame(kind: "default" | "demolish" | "stock_fish" | "operate_machine") {
    return this.sprite("plan_frame/" + kind, 96, 96, 48, ({ g, p, line, oval }) => {
      const demolish = kind === "demolish", fish = kind === "stock_fish", machine = kind === "operate_machine";
      const outline = new Path2D(fish || machine
        ? "M-38 0 C-39-26-20-39 1-38 C25-39 40-20 38 1 C39 21 23 38-1 38 C-23 39-38 22-38 0Z"
        : "M-38-29 Q-38-39 -29-38 L31-39 Q39-38 38-29 L39 30 Q39 38 29 38 L-30 37 Q-39 38 -38 29Z");
      const color = demolish ? p.red : fish ? "#9cf3dd" : "#F6D377";
      g.fillStyle = demolish ? "#F4AD8538" : fish ? "#58c8b733" : "#F6D37738";
      g.fill(outline);
      g.setLineDash([10, 6, 8, 5]);
      g.strokeStyle = demolish ? p.paper : p.ink;
      g.lineWidth = 5.2;
      g.stroke(outline);
      g.strokeStyle = color;
      g.lineWidth = 3;
      g.stroke(outline);
      g.setLineDash([]);
      if (demolish) {
        const cross = "M-20-20 Q-3-5 20 20 M19-20 Q3-3 -20 20";
        line(cross, p.paper, 7);
        line(cross, color, 4.5);
      } else if (machine) {
        for (let i = 0; i < 8; i++) {
          g.save();
          g.rotate(i * TAU / 8);
          line("M-3-40 L-3-44 L3-44 L3-40", color, 2.1);
          g.restore();
        }
      } else if (fish) {
        oval(-27, -18, 2, 2, "#d7fff2");
        oval(24, 22, 1.8, 1.8, "#d7fff2");
      } else {
        line("M-26-28 L-30-28 L-30-22 M26 28 L30 28 L30 22", p.paper, 1.8);
      }
    });
  }

  status(icon: Status) {
    if (icon === "zzz") return this.sprite("status/zzz", 52, 38, 5, a => paintStatus(a, icon));
    return this.sprite("status/" + icon, 40, 37, 5, a => paintStatus(a, icon));
  }

  structure(type: StructureType, damaged = false, lowFeed = false, season: Season = "spring",
    variants: { farmhouseTier?: 1 | 2 | 3; fair?: boolean; hedgeLinks?: number; overgrown?: boolean;
      treeForm?: WildTreeForm; treeVariant?: number } = {}) {
    const { farmhouseTier = 1, fair = false, hedgeLinks = 0, overgrown = false, treeForm = "mature", treeVariant = 0 } = variants;
    if (type === "wild_tree") return this.sprite(`structure/wild_tree/${season}/${treeForm}/${treeVariant}`, 166, 170, 7,
      a => paintWildTree(a, treeForm, season, treeVariant));
    if (type === "barn") return this.sprite(`structure/barn/${farmhouseTier}`, ...FARMHOUSE_SIZE, a => {
      paintFarmhouse(a);
      paintFarmhouseUpgrade(a, farmhouseTier);
    });
    if (type === "greenhouse") return this.sprite("structure/greenhouse", ...CONSERVATORY_SIZE, a => paintConservatory(a, false));
    if (type === "beehive" || type === "compost_bin") {
      return this.sprite("structure/" + type, 86, 67, 8, a => paintEcologyMachine(a, type));
    }
    if (type === "water_pump") return this.sprite("structure/water_pump", 58, 61, 7, paintShorelinePump);
    if (type === "hedgerow") return this.sprite(`structure/hedgerow/${hedgeLinks}/${overgrown}`, 92, 62, 9,
      a => paintHedgerow(a, hedgeLinks, overgrown));
    if (type === "warehouse") return this.sprite("structure/warehouse", ...WAREHOUSE_SIZE, paintWarehouse);
    if (type === "lantern") return this.sprite("structure/lantern", ...LANTERN_SIZE, paintLantern);
    if (type === "water_tower") return this.sprite("structure/water_tower", 116, 162, 24, paintWaterTower);
    if (type === "coop") return this.sprite("structure/coop", ...ANIMAL_HOUSE_SIZE, paintAnimalHouse);
    if (type === "fishing_booth") return this.sprite("structure/fishing_booth", ...FISHING_BOOTH_SIZE, paintFishingBooth);
    if (type === "farm_stand") return this.sprite(`structure/farm_stand/${fair}`, ...WORKSHOP_SIZES.farm_stand, a => {
      paintFarmStand(a);
      if (fair) paintFairStand(a);
    });
    if (type === "bench") return this.sprite("structure/bench", 84, 54, 8, paintBench);
    if (type === "preserves_kitchen" || type === "creamery" || type === "smokehouse") {
      const [width, height, bottom] = WORKSHOP_SIZES[type];
      return this.sprite("structure/" + type, width, height, bottom, a => paintWorkshop(a, type));
    }
    const dimensions: Record<Exclude<StructureType, IllustratedBuilding | "wild_tree" | "lantern">, [number, number]> = {
      fence: [66, 57], gate: [66, 57],
      rock: [71, 38], sprinkler: [52, 38], trough: [87, 44], scarecrow: [88, 87], tractor: [92, 56],
      windmill: [112, 117], ladybug_box: [62, 58], owl_perch: [54, 90],
    };
    const [width, height] = dimensions[type];
    return this.sprite(`structure/${type}/${damaged}/${lowFeed}`, width, height, 7, a => paintStructure(a, type, damaged, lowFeed));
  }

  ecologyProp(kind: "honey_drop" | "note" | "ember" | "frost" | "blanket" | "bonfire" | "floating_lantern") {
    return this.sprite("ecology/" + kind, 80, 70, kind === "blanket" ? 35 : 8, a => {
      const { g, p, shape, oval, line } = a;
      switch (kind) {
        case "honey_drop":
          shape("M-1-56 Q4-41 14-30 Q27-10 8-4 Q-11 3-17-11 Q-21-21-11-32 Q-4-40-1-56Z",p.wheat,"#bd722d",-53,-4,1.2);
          line("M-10-23 Q-16-13-8-10",p.cream,2.2);
          break;
        case "note":
          line("M-7-16 Q-4-30-7-46 Q1-35 18-38 Q17-28 9-26",p.wheat,4);
          oval(-14,-13,10,7,p.cream,-.35,.7);
          break;
        case "ember":
        case "frost":
          shape("M0-48 Q4-31 22-27 Q4-23 0-7 Q-4-23-22-27 Q-4-31 0-48Z",p.cream,kind === "ember" ? p.brightRed : p.foam,-48,-7,0);
          break;
        case "blanket":
          shape("M-35-29 Q0-32 35-29 L36 28 Q1 31-35 28Z",p.cream,p.paper,-26,28,1.3);
          for (let y=-28; y<28; y+=8) for (let x=-34; x<34; x+=8) {
            if (((x+34+y+28)/8)%2 === 0) shape(`M${x} ${y} h${Math.min(8,34-x)} v8 h-${Math.min(8,34-x)}Z`,p.blossom,null,0,0,0);
          }
          for (let x=-32; x<=32; x+=5) line(`M${x} -29 l1 -4 m0 63 l-1 3`,p.woodDark,.6);
          shape("M-15-9 Q-14-19-3-18 Q5-16 5-7 L2 1 L-11 2Z",p.woodLight,p.wood,-20,1,.9);
          line("M-13-10 Q-9-21 0-10 M-12-5 h16 m-15 3 h12",p.woodDark,.85);
          break;
        case "bonfire":
          for (let j=0;j<9;j++) {
            const angle=j*TAU/9;
            oval(Math.cos(angle)*28,-2+Math.sin(angle)*6,6,3,p.stone,angle,.75);
          }
          shape("M-23-5 L17-16 L23-10 L-16 0Z M-22-15 L21-6 L15 0 L-25-9Z",p.wood,p.furrow,-16,0,1.15);
          shape("M-17-7 Q-29-23-13-32 Q-16-23-6-23 Q6-33 2-57 Q21-47 16-30 Q23-32 23-38 Q34-13 13-7Z",p.brightRed,p.red,-55,-6,1);
          shape("M-11-7 Q-19-20-5-26 Q-7-18-1-18 Q9-27 9-38 Q23-26 14-8Z",p.wheat,"#f4c861",-38,-8,0);
          shape("M-6-7 Q-7-17 4-23 Q13-15 8-7Z",p.cream,p.wheat,-23,-7,0);
          break;
        case "floating_lantern": {
          const halo = g.createRadialGradient(0,-23,3,0,-23,35);
          halo.addColorStop(0,"#ffc560ba");
          halo.addColorStop(1,"#ffc56000");
          g.fillStyle = halo;
          g.fillRect(-39,-60,78,66);
          shape("M-18-40 Q0-45 18-40 L15-10 Q1-4-15-10Z",p.cream,p.wheat,-39,-7,1.2);
          shape("M-22-9 Q0-5 22-9 L16-3 Q0 1-16-3Z",p.wood,p.woodDark,-9,0,.95);
          line("M-17-38 Q0-34 17-38 M-8-38 L-7-9 M8-38 L7-9",p.wood,.9);
          oval(0,-16,4,7,p.cream);
          break;
        }
      }
    });
  }

  transit(kind: "wharf" | "rail" | "platform" | "barge" | "train", restored = true) {
    const [width, height, bottom] = kind === "rail" ? [72,72,36] : kind === "train" ? [226,91,8]
      : kind === "wharf" ? [142,105,26] : kind === "barge" ? [170,92,13] : [120,70,8];
    return this.sprite(`transit/${kind}/${restored}`, width, height, bottom, a => {
      const { p, shape, line, oval, leaf } = a;
      const cedar = restored ? p.woodLight : "#927855";
      const crate = (x: number, y: number) => {
        shape(`M${x} ${y} l12-6 l21 7 v16 l-12 6 l-21-7Z`,cedar,p.woodDark,y-7,y+24,.95);
        line(`M${x} ${y} l21 7 l12-6 m-12 6 v16 m-18-18 l14 13`,p.woodDark,.92);
      };
      switch (kind) {
        case "rail":
          for (const x of [-29,-10,10,29]) {
            shape(`M${x-4}-28 l8 1 l1 55 l-10 1Z`,cedar,p.woodDark,-30,29,.85);
            line(`M${x} -24 l1 8 m-1 31 l-1 7`,p.woodDark,.9);
          }
          for (const y of [-18,18]) {
            line(`M-36 ${y} H36`,p.ink,5);
            line(`M-36 ${y-1} H36`,restored ? p.stone : p.base,1.8);
          }
          if (!restored) for (const x of [-22,3,20]) leaf(x,24,17,x/19,p.leaf);
          break;
        case "wharf":
          for (const [x,y] of [[-54,-22],[-22,-3],[23,8],[54,-11]]) {
            shape(`M${x-3} ${y-25} l7-3 v36 l-7 2Z`,cedar,p.woodDark,y-29,y+10,.9);
            line(`M${x-3} ${y-20} l7-3`,p.ink,2.1);
          }
          for (let i=0;i<9;i++) {
            const x=-58+i*10, y=-25+i*2.7;
            if (!restored && i===4) continue;
            shape(`M${x} ${y} l32-16 l10 3 l-32 17Z`,i%2 ? cedar : p.wood,p.woodDark,y-17,y+5,.75);
            oval(x+7,y-.5,1.1,.75,p.ink);
            line(`M${x+12} ${y-2} l12-7`,p.cream,.69,.45);
          }
          shape("M22 6 L25-31 L30-33 L29 4Z",cedar,p.woodDark,-34,6,.95);
          if (restored) hangingLantern(a,[36,-23],false);
          else line("M17-17 Q29-6 37-21",p.ink,1.6);
          break;
        case "platform":
          shape("M-52-8 L-7-30 L53-11 L9 9Z",cedar,p.woodDark,-28,9,1.25);
          for (let i=-42;i<40;i+=11) line(`M${i} ${-6+(i+42)*.28} l39-19`,p.woodDark,.85);
          shape("M13-8 v-41 l5-2 v42Z",p.wood,p.woodDark,-50,-8,.85);
          hangingLantern(a,[23,-43],false);
          break;
        case "barge":
          shape("M-76-17 L-47-35 L58-33 Q70-30 78-23 L54-7 L-50 0Z",p.wood,p.woodDark,-35,-1,1.55);
          shape("M-76-17 L-47-20 L78-23 Q69-3 46 0 L-46 3 Q-68-1-76-17Z",p.woodLight,p.woodDark,-22,3,1.35);
          line("M-70-13 Q-32-9 69-18 M-64-8 Q-17-4 64-12",p.cream,1.1,.7);
          crate(-45,-37); crate(-23,-43); crate(8,-41); crate(38,-38); crate(-7,-58);
          line("M-60-18 v-16 m119 12 v-16",p.ink,2.6);
          break;
        case "train":
          shape("M-105-18 H102 V-11 H-105Z",p.woodDark,p.ink,-18,-11,.9);
          shape("M-104-43 L-27-41 V-17 H-104Z",p.red,p.woodDark,-43,-17,1.2);
          crate(-98,-54); crate(-64,-53);
          shape("M-17-19 V-64 H17 V-17Z",p.leaf,p.shade,-64,-18,1.32);
          shape("M-22-65 Q0-76 23-67 L20-61 L-20-61Z",p.red,p.woodDark,-75,-60);
          shape("M-9-58 H8 V-39 H-9Z",p.cream,p.wheat,-58,-39,.85);
          shape("M18-49 H80 Q94-48 93-34 Q93-19 80-18 H18Z",p.leaf,p.shade,-51,-18,1.2);
          shape("M64-49 L62-70 L76-70 L74-49Z",p.woodDark,p.ink,-70,-48,.95);
          shape("M58-72 h22 v6 H58Z",p.base,p.ink,-72,-66,.9);
          oval(89,-34,7,7,p.wheat,0,.9);
          oval(91,-35,3.6,3.4,p.cream);
          line("M23-45 H76 M38-49 v28 m24-28 v26",p.woodLight,1.45,.86);
          for (const x of [-89,-43,1,28,53,78]) {
            oval(x,-10,10,10,p.ink,0,1);
            oval(x,-10,6,6,p.red,0,.65);
            line(`M${x-5}-10 h10 m-5-5 v10`,p.woodLight,.9);
          }
          line("M28-9 H79",p.woodLight,2.5);
          break;
      }
    });
  }

  greenhouseLights() {
    return this.sprite("lights/greenhouse", ...CONSERVATORY_SIZE, a => paintConservatory(a, true), false);
  }

  wildlife(species: WildlifeSpecies, state: WildlifeInstance["state"]) {
    return this.sprite(`wildlife/${species}/${state}`, 82, 43, 6, a => paintWildlife(a, species, state));
  }

  workshopOutput(type: WorkshopArt) {
    return this.sprite("output/" + type, 62, 50, 4, a => paintWorkshopOutput(a, type));
  }

  placementBuilding(type: StructureType) {
    if (type !== "windmill") return this.structure(type);
    const tower = this.structure(type);
    const sails = this.decoration("windmill_sails");
    return this.sprite("placement/windmill", 164, 162, 8, ({ g }) => {
      g.drawImage(tower.texture.image, -tower.pixelWidth / 2, -tower.pixelHeight * (1 - tower.pivotY),
        tower.pixelWidth, tower.pixelHeight);
      g.translate(0, -WINDMILL_HUB);
      g.rotate(Math.PI / 6);
      g.drawImage(sails.texture.image, -WINDMILL_SPAN / 2, -WINDMILL_SPAN / 2, WINDMILL_SPAN, WINDMILL_SPAN);
    }, false);
  }

  placementCell(valid: boolean, edges: number) {
    return this.sprite(`placement/cell/${valid}/${edges}`, 64, 64, 32, ({ g }) => {
      g.fillStyle = valid ? "#78b99776" : "#b84b3d91";
      g.fillRect(-32, -32, 64, 64);
      g.strokeStyle = valid ? "#fff0bb5c" : "#773f35a8";
      g.lineWidth = 1.4;
      g.strokeRect(-31, -31, 62, 62);
      if (!valid) {
        g.beginPath();
        for (let offset = -60; offset < 64; offset += 9) {
          g.moveTo(-32, offset);
          g.lineTo(32, offset + 53);
        }
        g.stroke();
        g.beginPath();
        g.moveTo(-8,-8);
        g.lineTo(8,8);
        g.moveTo(8,-8);
        g.lineTo(-8,8);
        g.strokeStyle = "#ffdfaf";
        g.lineWidth = 3;
        g.stroke();
      }
      const sides = [[-31,-31,-31,31],[31,-31,31,31],[-31,-31,31,-31],[-31,31,31,31]];
      g.beginPath();
      sides.forEach(([x0,y0,x1,y1], i) => {
        if (edges & (1 << i)) {
          g.moveTo(x0,y0);
          g.lineTo(x1,y1);
        }
      });
      g.strokeStyle = valid ? "#386a52" : "#784032";
      g.lineWidth = 4;
      g.stroke();
      g.strokeStyle = valid ? "#fff0bc" : "#efad80";
      g.lineWidth = 1.35;
      g.stroke();
    }, false);
  }

  cropGlint(quality: "fine" | "heirloom") {
    return this.sprite("crop/glint/" + quality, 52, 52, 26, ({ g, line, shape }) => {
      if (quality === "heirloom") {
        const glow = g.createRadialGradient(0,0,7,0,0,25);
        glow.addColorStop(0,"#ffd58000");
        glow.addColorStop(.65,"#f5c2677e");
        glow.addColorStop(1,"#f5c26700");
        g.fillStyle = glow;
        g.fillRect(-26,-26,52,52);
        line("M-21 5 Q-23-8-11-14 M-12 15 Q4 23 20 8 M13-14 Q19-13 22-6", "#ffdc86", 1.5);
      }
      shape("M6-16 Q8-8 15-7 Q8-6 6 2 Q4-6-2-7 Q4-8 6-16Z", "#fff1c7", "#efc379", -16, 2, 0);
      shape("M-9 1 Q-8 6-3 7 Q-8 8-9 13 Q-10 8-15 7 Q-10 6-9 1Z", "#fff1c7", null, 0, 0, 0);
    }, false);
  }

  lanternLights(type: "lantern" | "warehouse") {
    const [width, height, bottom] = type === "warehouse" ? WAREHOUSE_SIZE : LANTERN_SIZE;
    return this.sprite("lights/" + type, width, height, bottom, ({ g, p, shape }) => {
      const [x, y] = type === "warehouse" ? WAREHOUSE_LANTERN : [10, -20];
      const warehouse = type === "warehouse";
      g.translate(x, y);
      const panes = warehouse
        ? "M-2.7-3.8 H-.5 V-.4 H-2.4Z M.5-3.8 H2.7 L2.4-.4 H.5Z M-2.3 .5 H-.5 V2.7 H-1.8Z M.5 .5 H2.3 L1.8 2.7 H.5Z"
        : "M-3.6-4.5 H-.5 V-.5 H-3.1Z M.5-4.5 H3.6 L3.1-.5 H.5Z M-3 .5 H-.5 V3.6 H-2.6Z M.5 .5 H3 L2.6 3.6 H.5Z";
      shape(panes, p.cream, "#e5a252", -4.5, 4, 0);
    }, false);
  }

  workshopLights(type: WorkshopArt | "farm_stand") {
    const [width, height, bottom] = WORKSHOP_SIZES[type];
    return this.sprite("lights/" + type, width, height, bottom, a => {
      if (type === "preserves_kitchen") paintWorkshopWindow(a, true);
      else if (type === "creamery") paintCreameryArch(a, true);
      else if (type === "smokehouse") {
        // Ember light peeks between louvers and through the jamb of the closed cedar door.
        a.line("M12-130 L27-127 M12-127 L28-124 M13-124 L28-121", a.p.wheat, 1.15, .69);
        a.line("M.5-48 L.5-30 M.5-22 L.5-13 M-15-15 L.5-11", a.p.pathLight, 1.3, .9);
      }
      else {
        hangingLantern(a, STAND_LANTERN, true);
        a.line("M35-17 L51-27", a.p.wheat, 1.8, .37);
      }
    }, false);
  }

  villageHorizon(tier: 0 | 1 | 2 | 3) {
    return this.sprite(`village/${tier}`, 174, 117, 8, a => paintVillage(a, tier));
  }

  rainbow() {
    return this.sprite("weather/rainbow", 160, 86, 43, ({ g }) => {
      // Feather the pigment across the bow and fade its feet into the meadow.
      g.save();
      g.translate(0, 34);
      g.scale(1, .72);
      const pigment = g.createRadialGradient(0, 0, 59, 0, 0, 76);
      pigment.addColorStop(0, "#bcadd500");
      pigment.addColorStop(.19, "#bcadd577");
      pigment.addColorStop(.34, "#a9c8cf8a");
      pigment.addColorStop(.48, "#c3d3a998");
      pigment.addColorStop(.63, "#f4d99fa6");
      pigment.addColorStop(.80, "#edb2999c");
      pigment.addColorStop(1, "#edb29900");
      g.fillStyle = pigment;
      g.fillRect(-80, -77, 160, 77);
      g.restore();

      const fade = g.createLinearGradient(0, -22, 0, 32);
      fade.addColorStop(0, "#fff");
      fade.addColorStop(.45, "#ffffff99");
      fade.addColorStop(1, "#ffffff00");
      g.globalCompositeOperation = "destination-in";
      g.fillStyle = fade;
      g.fillRect(-80, -43, 160, 86);
      g.globalCompositeOperation = "source-over";
    }, false);
  }

  hitch(implement: TractorImplementId) {
    return this.sprite(`hitch/${implement}`, 62, 30, 5, a => paintHitch(a, implement));
  }

  ditchBlueprint(links: number) {
    return this.sprite(`ditch/blueprint/${links}`, 64, 64, 32, ({ g, p, line, oval }) => {
      const ends = [[32, 0], [-32, 0], [0, 32], [0, -32]];
      g.setLineDash([4, 2]);
      for (const [i, [x, y]] of ends.entries()) {
        if (links & (1 << i)) line(`M0 0 L${x} ${y}`, p.deep, 6);
      }
      if (!links) line("M-14 0 Q0 4 14 0", p.deep, 6);
      g.setLineDash([]);
      oval(0, 0, 3, 3, p.pond);
    }, false);
  }

  pondBlueprint(tool: "dig_pond" | "fill_pond") {
    return this.sprite(`pond/blueprint/${tool}`, 64, 64, 32, ({ p, shape, line }) => {
      const rim = "M-28-15 Q-29-26-17-27 Q-1-30 11-27 Q28-29 28-12 L29 15 Q29 27 15 28 Q0 30-15 27 Q-29 27-28 14Z";
      const surface = "M-24-12 Q-24-22-15-23 Q-2-25 10-23 Q24-25 24-11 L25 12 Q25 23 14 24 Q-1 26-14 23 Q-25 23-24 13Z";
      if (tool === "dig_pond") {
        shape(rim, p.earth, p.stone, -28, 28, 0);
        shape(surface, p.deep, p.pond, -24, 24, 0);
        line("M-20-15 Q-15-22-5-21 M2-21 Q14-22 19-17", p.deep, 2.6, .8);
        line("M-17-1 Q-10-4-2-2 M2 10 Q10 7 17 9 M-9 16 Q-4 14 1 15", p.foam, 1.6, .82);
      } else {
        shape(rim, p.stone, p.earth, -28, 28, 0);
        shape(surface, p.meadowLight, p.meadowDark, -24, 24, 0);
        line("M-17-6 l-3-5 M-17-6 l2-7 M7-9 l-1-6 M7-9 l4-4 M-6 13 l-3-6 M-6 13 l3-8 M14 10 l4-6",
          p.grassEdge, 1.55, .8);
        line("M-21 15 l5-1 M0-16 l5-1 M9 16 l6-2", p.cream, 1.5, .72);
      }
    });
  }

  farmhouseLights(tier: 1 | 2 | 3 = 1) {
    return this.sprite(`farmhouse_lights/${tier}`, ...FARMHOUSE_SIZE, a => {
      for (const window of FARMHOUSE_WINDOWS) farmhouseWindow(a, window, true);
      // Mask the trim and plants painted in front of the glass in the base sprite.
      a.g.save();
      a.g.globalCompositeOperation = "destination-out";
      a.shape(PORCH_AWNING, "#000", null, 0, 0, 2.1);
      a.shape("M-81-57 l4 1 v42 l-4 -1Z", "#000", null, 0, 0, .89);
      farmhouseFlowers(a, -90, -55, .30, 54);
      farmhouseFlowers(a, 5, -44, -.52, 93);
      farmhouseIvy(a);
      if (tier >= 2) paintFarmhouseUpgrade(a, tier);
      a.g.restore();
      if (tier >= 2) hangingLantern(a, [-79, -36], true);
      if (tier === 3) {
        a.shape("M-38-113 L-28-120 V-104 L-38-108Z M-38-106 L-28-102 V-97 L-38-102Z M-26-120 L-13-112 V-109 L-26-104Z M-26-102 L-13-107 V-101 L-26-97Z",
          "#ffc879", null, 0, 0, 0);
      }
    }, false);
  }

  shelterLights(type: "coop" | "fishing_booth") {
    return type === "coop"
      ? this.sprite("lights/coop", ...ANIMAL_HOUSE_SIZE, paintAnimalHouseLights, false)
      : this.sprite("lights/fishing_booth", ...FISHING_BOOTH_SIZE, a => hangingLantern(a, FISHING_BOOTH_LANTERN, true), false);
  }

  rails(gate = false, broken = false) {
    return this.sprite("rails/" + gate + "/" + broken, 98, 49, 4, a => paintRails(a, gate, broken));
  }

  pest(type: PestType) {
    return this.sprite("pest/" + type, 64, 45, 6, a => paintPest(a, type));
  }

  decoration(type: Decoration, variant = 0, season: Season = "spring") {
    const centered = type !== "wildflowers" && type !== "grass" && type !== "butterfly";
    const tiny = type === "bee" || type === "petal" || type === "autumn_leaf" || type === "snow";
    const size = type === "windmill_sails" ? 122 : type === "sprinkler_arm" ? 48
      : tiny ? 22 : type === "fog_haze" ? 86 : centered ? 64 : 38;
    const height = type === "fog_haze" ? 38 : centered ? size : 32;
    const foliage = type === "wildflowers" || type === "grass";
    const transparentPivot = !centered || tiny || type === "windmill_sails" || type === "sprinkler_arm";
    return this.sprite("decor/" + type + "/" + variant + "/" + (foliage ? season : ""), size, height,
      centered ? height / 2 : 5, a => paintDecoration(a, type, variant, season), transparentPivot);
  }

  dispose() {
    for (const { texture } of this.cache.values()) texture.dispose();
    this.cache.clear();
  }
}

