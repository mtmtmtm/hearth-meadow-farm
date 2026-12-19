import * as THREE from "three";
import { BasketRoutes } from "./BasketRoutes";
import { ChronicleLayer } from "./ChronicleLayer";
import { logisticsSites, connection } from "@/sim/logistics";
import { penReports, type CrowdingTier } from "@/sim/animals";
import { ANIMAL_CATALOG, CROP_CATALOG, CULTIVAR_CATALOG, HARVEST_ITEMS, PARCEL_CATALOG, TRANSIT_RESTORE_COST, getFootprintTiles, getStructureFootprint } from "@/lib/catalog";
import {
  WORLD_SIZE, getTile, resolveStructureAnchor, tileIndex,
  type AnimalInstance, type AnimalSpecies, type CompanionInstance, type CropId, type FarmerWorkKind, type FarmPlan, type FarmState, type FarmTile, type FishSpecies,
  type MachineryId, type MapLensMode, type PondFishInstance, type Season, type SelectedTarget, type StructureInstance, type StructureType, type ToolMode, type TransitKind,
  type WeatherType,
} from "@/lib/types";
import { animalEmotion, buildPenOccupancy, canAnimalOccupy, crowdingForAnimal, type AnimalEmotion } from "@/sim/animals";
import { companionHopHeight } from "@/sim/companions";
import { isDitchFedTile } from "@/sim/crops";
import { isClearableNature, structureBlocksDitch } from "@/sim/engine";
import { isRainbowEventActive } from "@/sim/events";
import { VILLAGE_ENTRANCE } from "@/sim/progression";
import {
  FARMER_CARRY_ANCHOR, FARMER_WALK_CYCLE, FARMHOUSE_FLUE, FISHING_BOOTH_LANTERN, WORKSHOP_FLUES,
  WINDMILL_HUB, WINDMILL_SPAN, SPRINKLER_HUB, SPRINKLER_SPAN, WATER_TOWER_OUTLET, StyleBAtlas, STYLE_B, TAU,
  farmerWorkStroke, seededInk, wildTreeForm,
  type AnimalPose, type CarryKind, type FarmerPose, type GrowthStage, type StyleBSprite, type WorkshopArt,
} from "./styleBAtlas";

type TilePoint = { x: number; z: number };
type PondTool = "dig_pond" | "fill_pond";
type ActorPick = { animalId?: string; farmerId?: string; companionId?: string; merchantClicked?: boolean };
type Pick = { tile: TilePoint } & ActorPick;
type ArtMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
type GroundMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

export interface FarmSceneOptions {
  getState: () => FarmState;
  getTool: () => ToolMode;
  getCrop: () => CropId;
  selectedFish?: FishSpecies;
  getPlacementMachinery: () => MachineryId;
  selectedTarget?: SelectedTarget | null;
  carryingAnimalId?: string | null;
  movingWarehouse?: boolean;
  isVisiting: () => boolean;
  onHoverTile: (tile: TilePoint | null) => void;
  onTileClick: (x: number, z: number, animalId?: string, farmerId?: string, companionId?: string, merchantClicked?: boolean) => void;
  onAnimalDrop?: (animalId: string, x: number, z: number) => void;
  onRightClick?: (tile: TilePoint | null) => void;
  onTileDragPaint: (tiles: TilePoint[]) => void;
}

const CENTER = WORLD_SIZE / 2;
const EMPTY_TILE_SET: ReadonlySet<number> = new Set();
const DIAGONAL = new THREE.Vector3(1, 1.05, 1).normalize().multiplyScalar(90);
const CAMERA_TILT = DIAGONAL.y / DIAGONAL.length();
// Frame the farmhouse roof, starter pen and pond together.
const HOME_CENTER = new THREE.Vector3(17.5, 0, 15.5);
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const PAINT_TOOLS = new Set<ToolMode>([
  "till", "plant", "water", "harvest", "fish", "fence", "ditch", "dig_pond", "fill_pond", "hedgerow", "spray", "demolish",
]);
const CARRY_ART: Record<(typeof HARVEST_ITEMS)[keyof typeof HARVEST_ITEMS]["kind"], CarryKind> = {
  crop: "harvest_crop", fish: "harvest_fish", animal: "harvest_animal", artisan: "harvest_flour",
};
const FARMER_WORK_MOTION: Record<FarmerWorkKind, { bob: number; roll: number; stretch: number }> = {
  till: { bob: -.012, roll: -.023, stretch: -.019 },
  water: { bob: 0, roll: -.013, stretch: -.006 },
  plant: { bob: 0, roll: -.008, stretch: -.012 },
  harvest: { bob: -.006, roll: -.016, stretch: -.013 },
  fish: { bob: .008, roll: -.018, stretch: .014 },
  build: { bob: -.013, roll: -.027, stretch: -.017 },
  spray: { bob: 0, roll: -.008, stretch: .008 },
  feed: { bob: .005, roll: -.018, stretch: .011 },
  bell: { bob: 0, roll: .019, stretch: .012 },
  operate: { bob: 0, roll: -.009, stretch: .008 },
};
const DEFAULT_FISH: FishSpecies = "carp";
const FISH_SURFACE_HEIGHT = .032;
const CAMERA_KEYS = new Set(["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"]);

const RIGHT_DRAG_THRESHOLD = 6;
const MOUSE_DRAG_THRESHOLD = 7;
const TOUCH_DRAG_THRESHOLD = 9;
const MAX_PAINT_SIDE = 12;
const HEDGE_SCALE = .0215;
const BUILDING_SCALE: Partial<Record<StructureType, number>> = {
  // Calibrated against painted eaves, excluding transparent canvas margins.
  barn: .0145, warehouse: .020, coop: .015, fishing_booth: .0155, windmill: .025, water_tower: .027,
  greenhouse: .021, preserves_kitchen: .022, creamery: .022, smokehouse: .019, farm_stand: .016,
};
const ANIMAL_SCALE: Record<AnimalSpecies, number> = {
  cow: .023, sheep: .022, chicken: .021, duck: .021, pig: .020, goat: .019, horse: .022, goose: .017,
};
const ANIMAL_POSTURE: Record<AnimalEmotion, { height: number; lean: number; breath: number; pace: number }> = {
  blissful: { height: 1.06, lean: .038, breath: .026, pace: 3.4 },
  content: { height: 1, lean: 0, breath: .019, pace: 2.6 },
  unhappy: { height: .935, lean: -.044, breath: .013, pace: 2.15 },
  miserable: { height: .85, lean: -.082, breath: .009, pace: 1.55 },
};
const WIND_VECTOR = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const;
const STRUCTURE_SCALE: Partial<Record<StructureType, number>> = {
  ...BUILDING_SCALE, wild_tree: .019, rock: .018, tractor: .021, bench: .018, water_pump: .018, hedgerow: HEDGE_SCALE,
};
function placedFootprint(structure: StructureInstance) {
  // Original saves placed a single tile and have no recorded dimensions.
  return getStructureFootprint(structure.type, {
    footprintW: structure.footprintW ?? 1, footprintH: structure.footprintH ?? 1,
  });
}

function buildingScale(type: StructureType, w: number, h: number) {
  const nominal = getStructureFootprint(type);
  return (STRUCTURE_SCALE[type] ?? .019) * (w + h) / (nominal.w + nominal.h);
}

const GATE_SPAN = .96;
const GATE_SWING = 1.48;
const P = STYLE_B;

function ditchSource(tile: FarmTile | null) {
  return tile?.ground === "water" || tile?.structure?.type === "water_tower";
}

function isPondTool(kind: ToolMode | FarmPlan["kind"]): kind is PondTool {
  return kind === "dig_pond" || kind === "fill_pond";
}

function canShapePond(state: FarmState, tile: FarmTile, tool: PondTool) {
  if (!state.unlockedParcels.includes(tile.parcelId) || tile.structure || tile.hasDitch) return false;
  const suitable = tool === "fill_pond" ? tile.ground === "water" && !tile.fish
    : tile.ground !== "water" && !tile.crop && !tile.onFire;
  return suitable && !state.animals.some(animal => Math.floor(animal.x) === tile.x && Math.floor(animal.z) === tile.z);
}

function floodedBank(state: FarmState, tile: FarmTile) {
  return DIRECTIONS.findIndex(([dx, dz]) => getTile(state, tile.x + dx, tile.z + dz)?.ground === "water");
}
const GRID = WORLD_SIZE * 2;
const GROUND_RESOLUTION = 2048;
const CELEBRATIONS = ["blossom_picnic", "firefly_concert", "harvest_bonfire", "solstice_lanterns"] as const;
const VISUAL_EVENTS = ["butterfly_swarm", "firefly_night", "morning_dew", ...CELEBRATIONS] as const;
type Celebration = typeof CELEBRATIONS[number];
const MAX_DEW_PATCHES = 72;
const MAX_BEES = 16;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const damp = THREE.MathUtils.damp;

interface WeatherArt {
  rain?: number;
  storm?: boolean;
  fog?: number;
  snow?: boolean;
  flood?: boolean;
  warmHaze?: boolean;
  rainbow?: boolean;
}

function weatherArt(weather: WeatherType): WeatherArt {
  switch (weather) {
    case "sunny":
    case "breezy": return {};
    case "rainbow": return { rainbow: true };
    case "rain": return { rain: .29 };
    case "storm": return { rain: .29, storm: true };
    case "fog": return { fog: 1 };
    case "blizzard": return { snow: true, fog: .6 };
    case "flood": return { rain: .18, flood: true, fog: .19 };
    case "brushfire": return { warmHaze: true };
  }
}

const MEADOW_PIGMENTS: Record<Season, readonly [base: string, sun: string, hollow: string]> = {
  spring: ["#9da974", "#bbc990", "#718856"],
  summer: ["#9da35f", "#c8bd77", "#68794a"],
  autumn: ["#b29b72", "#d2b583", "#8e7554"],
  winter: ["#c5bda4", "#e9dfc4", "#9c8d77"],
};

const MEADOW_COVER: Record<Season, { grass: number; flowers: number; inkTufts: number; shoulderBlades: number; spriteScale: number }> = {
  spring: { grass: .38, flowers: .86, inkTufts: 1080, shoulderBlades: 2, spriteScale: 1.05 },
  summer: { grass: .45, flowers: .73, inkTufts: 1280, shoulderBlades: 2, spriteScale: 1.11 },
  autumn: { grass: .12, flowers: .26, inkTufts: 250, shoulderBlades: 1, spriteScale: .93 },
  winter: { grass: .021, flowers: 0, inkTufts: 0, shoulderBlades: 0, spriteScale: 1 },
};

function isWorkshop(type: string): type is WorkshopArt {
  return type === "preserves_kitchen" || type === "creamery" || type === "smokehouse";
}

function tileVariant(seed: number) {
  return Math.abs(Math.floor(seed * 997)) % 3;
}

function makeCanvas(width: number, height = width) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the farm terrain canvas.");
  context.lineCap = "round";
  context.lineJoin = "round";
  return { canvas, context };
}

function canvasTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function paintChatter(text: string) {
  const { canvas, context: g } = makeCanvas(384, 112);
  g.font = "600 24px Georgia, serif";
  const rows: string[] = [""];
  for (const word of text.split(/\s+/)) {
    const last = rows.length - 1;
    const next = rows[last] ? rows[last] + " " + word : word;
    if (rows[last] && g.measureText(next).width > 330) rows.push(word);
    else rows[last] = next;
  }
  if (rows.length > 2) {
    rows.length = 2;
    rows[1] += "…";
  }
  const w = Math.min(368, Math.max(86, ...rows.map(row => g.measureText(row).width + 34)));
  const left = (canvas.width - w) / 2, right = left + w, bottom = 90, top = bottom - 20 - rows.length * 28;
  const bubble = new Path2D(`M${left + 14} ${top + 1} Q192 ${top - 2} ${right - 14} ${top}
    Q${right} ${top + 1} ${right} ${top + 16} V${bottom - 14} Q${right - 1} ${bottom} ${right - 14} ${bottom}
    H205 Q200 98 186 105 Q190 98 187 ${bottom} H${left + 13}
    Q${left} ${bottom - 1} ${left} ${bottom - 14} V${top + 15} Q${left + 1} ${top + 1} ${left + 14} ${top + 1}Z`);
  g.fillStyle = P.cream;
  g.strokeStyle = P.ink;
  g.lineWidth = 2.8;
  g.fill(bubble);
  g.stroke(bubble);
  g.fillStyle = P.ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  rows.forEach((row, i) => g.fillText(row, 192, top + 25 + 28 * i, w - 30));
  return canvasTexture(canvas);
}

function wash(g: CanvasRenderingContext2D, x: number, z: number, radius: number, color: string, alpha: string) {
  const gradient = g.createRadialGradient(x, z, 0, x, z, radius);
  gradient.addColorStop(0, color + alpha);
  gradient.addColorStop(.58, color + alpha);
  gradient.addColorStop(1, color + "00");
  g.fillStyle = gradient;
  g.fillRect(x - radius, z - radius, radius * 2, radius * 2);
}

function inkStroke(g: CanvasRenderingContext2D, color: string, width: number, x: number, z: number, dx: number, dz: number) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, z);
  g.quadraticCurveTo(x + dx * .43, z + dz * .69, x + dx, z + dz);
  g.stroke();
}

function connectionMask(test: (dx: number, dz: number) => boolean) {
  return DIRECTIONS.reduce((mask, [dx, dz], i) => test(dx, dz) ? mask | (1 << i) : mask, 0);
}

function fairStand(state: FarmState) {
  return Boolean(state.countyFair?.fairWeekActive || state.countyFair?.ribbons?.length);
}

function laneAxis(edges: (FarmTile | null)[]) {
  const score = (tile: FarmTile | null) => (tile?.ground === "path" ? 2 : 0) + (tile?.footTraffic ?? 0);
  return score(edges[2]) + score(edges[3]) > score(edges[0]) + score(edges[1]);
}

function paintLaneWear(g: CanvasRenderingContext2D, traffic: number, vertical: boolean, rand: () => number) {
  g.save();
  if (vertical) {
    g.translate(1, 0);
    g.rotate(Math.PI / 2);
  }
  g.globalAlpha = .25 + .48 * traffic;
  for (const z of [.34, .65]) {
    for (let i = 0; i < 7; i++) {
      wash(g, i / 6, z + (rand() - .5) * .042, .075 + rand() * .036, "#76563d", "4b");
      wash(g, i / 6, z - .07, .07, "#eaca90", "40");
    }
  }
  if (traffic > .66 && rand() < .45) {
    for (const [x, z] of [[.21, .76], [.32, .81], [.26, .87]]) {
      g.fillStyle = "#9c7757";
      g.beginPath();
      g.ellipse(x, z, .044, .027, -.27, 0, TAU);
      g.fill();
      inkStroke(g, "#e8c895", .012, x - .023, z - .012, .041, -.005);
    }
  }
  g.restore();
}

function paintDitch(g: CanvasRenderingContext2D, tile: FarmTile, links: number, rand: () => number) {
  const wet = tile.ditchWet && !tile.ditchClogged;
  const channel = new Path2D();
  if (links) {
    DIRECTIONS.forEach(([dx, dz], i) => {
      if (!(links & (1 << i))) return;
      channel.moveTo(.5, .5);
      channel.quadraticCurveTo(.5 + dx * .27 + dz * .039, .5 + dz * .27 + dx * .039,
        .5 + dx * .59, .5 + dz * .59);
    });
  } else {
    channel.moveTo(.28, .5);
    channel.quadraticCurveTo(.47, .57, .72, .5);
  }
  g.save();
  g.lineCap = "round";
  for (const [color, width] of [["#ae805a", .24], ["#614a39", .177], [wet ? "#6faaa0" : "#8a6248", .128]] as const) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke(channel);
  }
  g.setLineDash([.085, .072, .041, .11]);
  g.lineWidth = .029;
  g.strokeStyle = wet ? "#c4d5ac" : "#b17b55";
  g.stroke(channel);
  g.setLineDash([]);
  for (let i = 0; i < 5; i++) {
    const [dx, dz] = DIRECTIONS[i % 4];
    if (!(links & (1 << (i % 4)))) continue;
    const r = .11 + rand() * .28;
    inkStroke(g, "#50392e9f", .018, .5 + dx * r - dz * .098, .5 + dz * r - dx * .098, dx * .073, dz * .073);
  }
  if (tile.ditchClogged) {
    for (let i = 0; i < 8; i++) {
      const x = .37 + rand() * .26, z = .43 + rand() * .14;
      g.fillStyle = ["#ad6744", "#c79552", "#77543a"][i % 3];
      g.beginPath();
      g.ellipse(x, z, .044, .024, rand() * 2, 0, TAU);
      g.fill();
      inkStroke(g, "#614636", .012, x - .025, z + .015, .046, -.025);
    }
    inkStroke(g, "#50392e", .024, .4, .42, .24, .11);
  }
  if (tile.ground === "path") {
    const alongZ = Number(Boolean(links & 4)) + Number(Boolean(links & 8))
      > Number(Boolean(links & 1)) + Number(Boolean(links & 2));
    g.translate(.5, .5);
    g.rotate(alongZ ? -.08 : Math.PI / 2 - .08);
    const offset = tile.ditchClogged ? .17 : 0;
    g.translate(0, offset);
    const plank = new Path2D("M-.23-.082 L.22-.071 L.23.074 L-.22.088Z");
    g.fillStyle = "#c49461";
    g.strokeStyle = "#53392c";
    g.lineWidth = .025;
    g.fill(plank);
    g.stroke(plank);
    inkStroke(g, "#855c44", .013, -.19, .025, .37, -.015);
    inkStroke(g, "#edc88c", .015, -.19, -.045, .37, .008);
  }
  g.restore();
}

function elevationBand(tile: FarmTile) {
  return Math.floor(tile.elevation / .075);
}

function paintMapLens(g: CanvasRenderingContext2D, mode: MapLensMode, tile: FarmTile,
  edges: (FarmTile | null)[], moisture: number, gap: boolean, rand: () => number,
  corners: readonly number[], crowd?: CrowdingTier) {
  switch (mode) {
    case "moisture": {
      const sheen = tile.ditchWet && !tile.ditchClogged;
      g.globalAlpha = .07 + moisture * .48 + (sheen ? .13 : 0);
      g.fillStyle = sheen ? "#9cc4ac" : "#6faaa0";
      g.fillRect(0, 0, 1, 1);
      g.globalAlpha = 1;
      if (sheen) wash(g, .52, .5, .52, "#d4e0aa", "5a");
      break;
    }
    case "fertility": {
      if (tile.ground === "water") break;
      const fertility = tile.fertility ?? .72;
      g.fillStyle = fertility >= .85 ? "#484f35a0" : fertility <= .45 ? "#dec1a492" : "#bd8d4f86";
      g.fillRect(0, 0, 1, 1);
      const ink = fertility >= .85 ? "#edcf926e" : "#74553c54";
      for (let i = 0; i < 13; i++) {
        inkStroke(g, ink, .016 + rand() * .009, .08 + rand() * .82, .08 + rand() * .82, .018 + rand() * .025, -.013);
      }
      break;
    }
    case "elevation": {
      const level = elevationBand(tile);
      g.fillStyle = tile.ground === "water" || (tile.ditchWet && !tile.ditchClogged) ? "#79b6ac80"
        : ["#8eaa7966", "#bab78655", "#be9d7755", "#a27a5b66"][clamp(Math.floor(level / 2), 0, 3)];
      g.fillRect(0, 0, 1, 1);
      const vertices = [[0, 0, corners[0]], [1, 0, corners[1]], [1, 1, corners[2]],
        [0, 1, corners[3]], [.5, .5, tile.elevation]];
      const low = Math.ceil(Math.min(tile.elevation, ...corners) / .075);
      const high = Math.floor(Math.max(tile.elevation, ...corners) / .075);
      for (let band = low; band <= high; band++) {
        const height = band * .075;
        for (let i = 0; i < 4; i++) {
          const triangle = [vertices[i], vertices[(i + 1) % 4], vertices[4]];
          const points: number[][] = [];
          for (let j = 0; j < 3; j++) {
            const [x, z, y] = triangle[j], [nx, nz, ny] = triangle[(j + 1) % 3];
            if ((y < height) === (ny < height)) continue;
            const fraction = (height - y) / (ny - y);
            points.push([lerp(x, nx, fraction), lerp(z, nz, fraction)]);
          }
          if (points.length === 2) {
            const [[x, z], [nx, nz]] = points;
            inkStroke(g, "#735e4999", band % 2 ? .018 : .031, x, z, nx - x, nz - z);
          }
        }
      }
      edges.forEach((edge, i) => {
        const [dx, dz] = DIRECTIONS[i];
        if (edge && (tile.ground === "water" || tile.structure?.type === "water_pump" || tile.ditchWet)
          && edge.hasDitch && edge.ditchWet && !edge.ditchClogged
          && (edge.elevation <= tile.elevation || tile.structure?.type === "water_pump")) {
          const x = .5 + dx * .36, z = .5 + dz * .36;
          inkStroke(g, "#365f56da", .029, x, z, -dx * .12 - dz * .065, -dz * .12 - dx * .065);
          inkStroke(g, "#365f56da", .029, x, z, -dx * .12 + dz * .065, -dz * .12 + dx * .065);
        }
      });
      break;
    }
    case "enclosure": {
      if (tile.enclosureId != null) {
        g.fillStyle = crowd === "packed" ? "#d6402abb" : crowd === "crowded" ? "#f6a22fa8" : "#4ba86699";
        g.fillRect(0, 0, 1, 1);
        g.save();
        g.setLineDash([.10, .065]);
        edges.forEach((edge, i) => {
          if (edge?.enclosureId === tile.enclosureId) return;
          const [dx, dz] = DIRECTIONS[i];
          inkStroke(g, "#543e30e2", .038, .5 + dx * .455 - Math.abs(dz) * .48,
            .5 + dz * .455 - Math.abs(dx) * .48, Math.abs(dz) * .96, Math.abs(dx) * .96);
        });
        g.restore();
      }
      if (gap) {
        g.fillStyle = "#cd5c3e80";
        g.fillRect(0, 0, 1, 1);
        g.save();
        g.strokeStyle = "#a23f2c";
        g.lineWidth = .047;
        g.setLineDash([.125, .055]);
        g.strokeRect(.08, .08, .84, .84);
        g.restore();
        inkStroke(g, "#ffe2ab", .038, .38, .36, .24, .28);
        inkStroke(g, "#ffe2ab", .038, .62, .36, -.24, .28);
      }
      break;
    }
    case "none":
      break;
  }
}

class GroundPaint {
  private readonly surface = makeCanvas(GROUND_RESOLUTION);
  private readonly meadow = makeCanvas(GROUND_RESOLUTION);
  readonly texture = canvasTexture(this.surface.canvas);
  private seed = Number.NaN;
  private season: Season = "spring";
  private readonly keys = new Map<number, string>();

  private paintMeadow(seed: number, season: Season) {
    this.seed = seed;
    this.season = season;
    this.keys.clear();
    const { context: g, canvas } = this.meadow;
    const scale = canvas.width / WORLD_SIZE;
    const rand = seededInk(seed);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    const [base, sun, hollow] = MEADOW_PIGMENTS[season];
    g.fillStyle = base;
    g.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);
    for (let i = 0; i < 330; i++) {
      wash(g, rand() * WORLD_SIZE, rand() * WORLD_SIZE, .28 + rand() * 3.2, i % 3 ? sun : hollow, i % 4 ? "38" : "60");
    }
    for (let i = 0; i < 4900; i++) {
      const x = rand() * WORLD_SIZE, z = rand() * WORLD_SIZE, r = rand();
      inkStroke(g, i % 3 ? hollow + "60" : P.cream + "45", .008 + r * .008, x, z, .026 + r * .081, -.018 - r * .053);
    }
    for (let i = 0; i < MEADOW_COVER[season].inkTufts; i++) {
      const x = rand() * WORLD_SIZE, z = rand() * WORLD_SIZE;
      const reach = (.07 + rand() * .11) * (season === "autumn" ? .70 : 1);
      inkStroke(g, hollow + "88", .021, x, z, -.40 * reach, -reach);
      inkStroke(g, sun + "a0", .018, x + .017, z, .55 * reach, -.78 * reach);
    }
    if (season === "winter") {
      for (let i = 0; i < 430; i++) {
        const x = rand() * WORLD_SIZE, z = rand() * WORLD_SIZE, reach = .06 + rand() * .16;
        if (i % 5 === 0) wash(g, x, z, .20 + reach * 2.4, sun, "ad");
        inkStroke(g, P.cream + "be", .032, x, z, reach, -.29 * reach);
        if (i % 3 === 0) inkStroke(g, sun + "d0", .024, x + .08, z + .055, .078, -.017);
      }
    }
  }

  update(state: FarmState, lens: MapLensMode) {
    const sites = lens === "logistics" ? logisticsSites(state) : null;
    const pens = lens === "enclosure" ? new Map(penReports(state).map(pen => [pen.id, pen.tier])) : null;
    const gaps = lens === "enclosure" ? new Set([...(state.enclosure.openGaps ?? []), ...(state.enclosure.damagedFences ?? [])]
      .map(({ x, z }) => tileIndex(x, z))) : null;
    const season = state.clock.season ?? "spring";
    if (this.seed !== state.seed || this.season !== season) this.paintMeadow(state.seed, season);
    const unlocked = new Set(state.unlockedParcels);
    let changed = false;
    for (const tile of state.tiles) {
      const { x, z, ground, parcelId } = tile;
      const id = tileIndex(x, z);
      const moisture = Math.round(tile.moisture * 7);
      const wet = tile.moisture > .5;
      const fertility = tile.fertility ?? .72;
      const soilTone = fertility >= .85 ? "rich" : fertility <= .45 ? "dry" : "balanced";
      const graze = Math.round(tile.grazed * 5);
      const locked = !unlocked.has(parcelId);
      const edges = DIRECTIONS.map(([dx, dz]) => getTile(state, x + dx, z + dz));
      const joins = edges.map(neighbor => neighbor?.ground === ground);
      const shoulders = ground === "grass" || ground === "meadow_flower"
        ? edges.map(neighbor => Boolean(neighbor?.ground === "path" || neighbor?.structure)) : [];
      const shore: TilePoint[] = [];
      if (ground === "water") {
        for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
          if (getTile(state, x + dx, z + dz)?.ground !== "water") shore.push({ x: dx, z: dz });
        }
      }
      const borders = edges.map(neighbor => Boolean(neighbor && !unlocked.has(neighbor.parcelId) !== locked));
      const ditchLinks = edges.reduce((mask, edge, i) => {
        const connected = ditchSource(tile) ? edge?.hasDitch
          : tile.hasDitch && (edge?.hasDitch || ditchSource(edge));
        return connected ? mask | (1 << i) : mask;
      }, 0);
      const wear = tile.footTraffic ?? 0;
      const traffic = (ground === "grass" || ground === "path") && wear > .35 ? Math.round(wear * 10) / 10 : 0;
      const vertical = traffic > 0 && laneAxis(edges);
      const gap = Boolean(gaps?.has(id) || (gaps && (tile.structure?.damaged
        || (tile.structure?.type === "gate" && tile.structure.isOpen))));
      const corners = lens === "elevation" ? [[-1,-1], [1,-1], [1,1], [-1,1]].map(([dx, dz]) => {
        const cornerTiles = [tile, getTile(state, x + dx, z), getTile(state, x, z + dz), getTile(state, x + dx, z + dz)];
        let sum = 0, count = 0;
        for (const corner of cornerTiles) {
          if (!corner) continue;
          sum += corner.elevation;
          count++;
        }
        return sum / count;
      }) : [];
      const route = sites && !locked ? connection(sites, tile) : null;
      const coverage = route?.hub ? (route.boosted ? 2 : 1) : 0;
      const crowd = tile.enclosureId === null ? undefined : pens?.get(tile.enclosureId);
      const lensKey = lens === "logistics" ? [coverage] : lens === "moisture" ? [moisture, tile.ditchWet, tile.ditchClogged]
        : lens === "fertility" ? [soilTone]
          : lens === "elevation" ? [tile.elevation, tile.ditchWet, tile.ditchClogged, tile.structure?.type, ...corners,
            ...edges.map(edge => edge && `${edge.elevation},${edge.hasDitch},${edge.ditchWet},${edge.ditchClogged},${edge.structure?.type === "water_tower"}`)]
            : lens === "enclosure" ? [gap, crowd, ...edges.map(edge => edge?.enclosureId)] : [];
      const key = [lens, ground, ground === "soil" && moisture, ground === "soil" && wet, ground === "soil" && soilTone, graze, locked, tile.enclosureId,
        tile.hasDitch, tile.hasDitch && tile.ditchWet, tile.hasDitch && tile.ditchClogged, ditchLinks, ditchSource(tile), traffic, vertical,
        ...lensKey, ...joins, ...borders, Boolean(tile.crop || tile.structure), ...shoulders, ...shore.map(cell => `${cell.x},${cell.z}`)].join("/");
      if (this.keys.get(id) === key) continue;
      this.keys.set(id, key);
      this.paintTile(tile, moisture / 7, wet, soilTone, graze / 5, locked, joins, borders, shoulders, shore,
        lens, edges, gap, ditchLinks, traffic, vertical, corners, coverage, crowd);
      changed = true;
    }
    if (changed) this.texture.needsUpdate = true;
  }

  private readonly pondWash = makeCanvas(18);

  private paintPondDepth(g: CanvasRenderingContext2D, shore: TilePoint[]) {
    const { canvas, context } = this.pondWash;
    const samples = canvas.width - 2;
    const image = context.createImageData(canvas.width, canvas.height);
    for (let j = 0; j < canvas.height; j++) for (let i = 0; i < canvas.width; i++) {
      const x = (i - .5) / samples, z = (j - .5) / samples;
      let distance = 1.76;
      for (const bank of shore) {
        const dx = x - clamp(x, bank.x, bank.x + 1);
        const dz = z - clamp(z, bank.z, bank.z + 1);
        distance = Math.min(distance, Math.hypot(dx, dz));
      }
      const depth = THREE.MathUtils.smoothstep(distance, .02, 1.71);
      const pixel = (j * canvas.width + i) * 4;
      image.data[pixel] = lerp(169, 61, depth);
      image.data[pixel + 1] = lerp(194, 112, depth);
      image.data[pixel + 2] = lerp(149, 105, depth);
      image.data[pixel + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    g.drawImage(canvas, -1 / samples, -1 / samples, canvas.width / samples, canvas.height / samples);
  }

  private paintTile(tile: FarmTile, moisture: number, wet: boolean, soilTone: "rich" | "dry" | "balanced",
    graze: number, locked: boolean, joins: boolean[], borders: boolean[], shoulders: boolean[], shore: TilePoint[],
    lens: MapLensMode, edges: (FarmTile | null)[], gap: boolean, ditchLinks: number, traffic: number, vertical: boolean, corners: readonly number[], coverage: number, crowd?: CrowdingTier) {
    const { context: g, canvas } = this.surface;
    const { x, z, ground } = tile;
    const scale = canvas.width / WORLD_SIZE;
    const sx = Math.round(x * scale), sz = Math.round(z * scale);
    const sw = Math.round((x + 1) * scale) - sx, sh = Math.round((z + 1) * scale) - sz;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.meadow.canvas, sx, sz, sw, sh, sx, sz, sw, sh);
    g.save();
    g.beginPath();
    g.rect(sx, sz, sw, sh);
    g.clip();
    g.setTransform(scale, 0, 0, scale, x * scale, z * scale);
    const rand = seededInk(x * 7221 + z * 3167 + this.seed);
    if (ground === "path" || ground === "soil" || ground === "water") {
      const [right, left, bottom, top] = joins;
      const inset = ground === "water" ? .018 : .06;
      const shape = new Path2D();
      const x0 = left ? -.22 : inset + rand() * .047;
      const x1 = right ? 1.22 : 1 - inset - rand() * .047;
      const z0 = top ? -.22 : inset + rand() * .048;
      const z1 = bottom ? 1.22 : 1 - inset - rand() * .048;
      const radius = ground === "soil" ? .16 : .28;
      if (ground === "path") {
        // Every connection crosses the shared tile edge at the same width and position.
        shape.moveTo(.16, .16);
        if (top) {
          shape.quadraticCurveTo(.23, .12, .23, -.15);
          shape.lineTo(.77, -.15);
          shape.quadraticCurveTo(.77, .12, .84, .16);
        } else shape.quadraticCurveTo(.5, .065, .84, .16);
        if (right) {
          shape.quadraticCurveTo(.88, .23, 1.15, .23);
          shape.lineTo(1.15, .77);
          shape.quadraticCurveTo(.88, .77, .84, .84);
        } else shape.quadraticCurveTo(.935, .5, .84, .84);
        if (bottom) {
          shape.quadraticCurveTo(.77, .88, .77, 1.15);
          shape.lineTo(.23, 1.15);
          shape.quadraticCurveTo(.23, .88, .16, .84);
        } else shape.quadraticCurveTo(.5, .935, .16, .84);
        if (left) {
          shape.quadraticCurveTo(.12, .77, -.15, .77);
          shape.lineTo(-.15, .23);
          shape.quadraticCurveTo(.12, .23, .16, .16);
        } else shape.quadraticCurveTo(.065, .5, .16, .16);
        shape.closePath();
      } else {
        shape.roundRect(x0, z0, x1 - x0, z1 - z0, [
          top && left ? 0 : radius, top && right ? 0 : radius,
          bottom && right ? 0 : radius, bottom && left ? 0 : radius,
        ]);
      }
      const soil = soilTone === "rich" ? (wet ? "#554038" : "#72523e")
        : soilTone === "dry" ? (wet ? "#847367" : "#aa9684") : (wet ? "#745043" : "#a66e49");
      const fill = ground === "water" ? P.pond : ground === "path" ? P.path : soil;
      // Feather the outside before placing the smaller ink contours and furrows.
      g.strokeStyle = ground === "water" ? "#53674779" : fill + "48";
      g.lineWidth = .14;
      g.stroke(shape);
      g.strokeStyle = ground === "water" ? "#3b6e69c5" : fill + "80";
      g.lineWidth = .073;
      g.stroke(shape);
      g.fillStyle = fill;
      g.fill(shape);
      g.save();
      g.clip(shape);
      if (ground === "water") {
        this.paintPondDepth(g, shore);
      } else if (ground === "path") {
        // Sample the same washes on either side of a tile boundary.
        for (let nz = z - 1; nz <= z + 1; nz++) for (let nx = x - 1; nx <= x + 1; nx++) {
          const noise = seededInk(nx * 4103 + nz * 7853 + this.seed);
          wash(g, nx - x + noise(), nz - z + noise(), .55 + noise() * .49,
            noise() < .53 ? P.pathLight : P.earth, "65");
        }
      } else {
        wash(g, .17, .2, .94, soilTone === "dry" ? "#ddcbbb" : P.pathLight,
          wet ? "20" : soilTone === "rich" ? "29" : "50");
        wash(g, .82, .91, .77, P.furrow, soilTone === "dry" ? "36" : "74");
        for (let i = 0; i < 4; i++) {
          const row = (u: number) => .19 + i * .195 + Math.sin((x + u) * 2.65 + z * 1.28 + i) * .027;
          const start = left ? -.01 : x0 + .045, end = right ? 1.01 : x1 - .04;
          for (const highlight of [false, true]) {
            const offset = highlight ? -.044 : 0;
            g.beginPath();
            g.moveTo(start, row(start) + offset);
            for (let j = 1; j <= 8; j++) {
              const u = lerp(start, end, j / 8);
              g.lineTo(u, row(u) + offset);
            }
            g.strokeStyle = highlight ? (soilTone === "dry" ? "#d7c6ac94" : "#edba7870")
              : soilTone === "dry" ? "#69584e91" : "#442e27b0";
            g.lineWidth = highlight ? .018 : .035;
            g.stroke();
          }
        }
        if (soilTone === "dry") {
          for (let i = 0; i < 8; i++) {
            const u = .16 + rand() * .68, v = .13 + rand() * .73;
            g.beginPath();
            g.moveTo(u-.06,v-.03);
            g.lineTo(u,v);
            g.lineTo(u+.021,v+.065);
            g.moveTo(u,v);
            g.lineTo(u+.084,v-.023);
            g.strokeStyle = "#685a518b";
            g.lineWidth = .014;
            g.stroke();
          }
        }
      }
      for (let i = 0; i < (ground === "water" ? 0 : soilTone === "rich" ? 44 : 24); i++) {
        const x1 = rand(), z1 = rand(), r = rand();
        inkStroke(g, i % 2 ? "#49332b56" : "#ffda9a71", .008 + r * .012, x1, z1, .028 + r * .047, -.023 - r * .038);
        if (i % 4 === 0) inkStroke(g, "#49332b53", .012, x1 - .01, z1 - .035, .056, .028);
      }
      if (ground === "soil" && wet) wash(g, .55, .61, .61, "#3e3334", moisture > .75 ? "41" : "24");
      g.restore();
      if (ground === "water") {
        DIRECTIONS.forEach(([dx, dz], i) => {
          if (joins[i]) return;
          const edgeX = dx > 0 ? x1 : dx < 0 ? x0 : 0;
          const edgeZ = dz > 0 ? z1 : dz < 0 ? z0 : 0;
          for (let j = 0; j < 4; j++) {
            const along = .15 + j * .22 + rand() * .045;
            if ((ditchLinks & (1 << i)) && along > .32 && along < .63) continue;
            const px = edgeX + Math.abs(dz) * along - dx * .031;
            const pz = edgeZ + Math.abs(dx) * along - dz * .031;
            const length = .058 + rand() * .11;
            inkStroke(g, "#e4dfb694", .016, px, pz, Math.abs(dz) * length, Math.abs(dx) * length);
            if (rand() < .32) {
              inkStroke(g, "#6c8250aa", .018, px + dx * .06, pz + dz * .06, -.02, -.11);
              inkStroke(g, "#96a36ba6", .014, px + dx * .06, pz + dz * .06, .05, -.075);
            }
          }
        });
      }
    } else if (graze > 0) {
      for (let i = 0; i < 5; i++) {
        wash(g, .27 + rand() * .5, .22 + rand() * .55, .17 + rand() * .23, i % 2 ? P.pathLight : P.grassEdge, graze > .5 ? "90" : "48");
      }
    }
    shoulders.forEach((shoulder, i) => {
      if (!shoulder || tile.crop || tile.structure) return;
      const [dx, dz] = DIRECTIONS[i];
      const along = .25 + rand() * .44;
      const px = .5 + dx * .38 + Math.abs(dz) * (along - .5);
      const pz = .5 + dz * .38 + Math.abs(dx) * (along - .5);
      for (let j = 0; j <= MEADOW_COVER[this.season].shoulderBlades; j++) {
        const u = px + (rand() - .5) * .17, v = pz + (rand() - .5) * .13;
        if (j === 0) {
          g.fillStyle = "#b69b767d";
          g.beginPath();
          g.ellipse(u, v, .047, .024, -.27, 0, TAU);
          g.fill();
        } else {
          const [, sun, hollow] = MEADOW_PIGMENTS[this.season];
          inkStroke(g, hollow + "a0", .014, u, v, -.028, -.075);
          inkStroke(g, sun + "b0", .013, u, v, .037, -.054);
        }
      }
    });
    if (traffic) paintLaneWear(g, traffic, vertical, rand);
    if (ditchSource(tile) && ditchLinks) {
      DIRECTIONS.forEach(([dx, dz], i) => {
        if (!(ditchLinks & (1 << i))) return;
        const startX = .5 + dx * .53, startZ = .5 + dz * .53;
        inkStroke(g, "#7e7255", .175, startX, startZ, -dx * .22, -dz * .22);
        inkStroke(g, "#6faaa0", .128, startX, startZ, -dx * .24, -dz * .24);
        wash(g, startX - dx * .25, startZ - dz * .25, .14, "#6faaa0", "86");
      });
    }
    if (lens === "logistics") {
      g.fillStyle = coverage === 2 ? "#ffb234aa" : coverage ? "#44cebab0" : "#342e405e";
      g.fillRect(0, 0, 1, 1);
      if (coverage) {
        g.strokeStyle = "#fff5ca75";
        g.lineWidth = .025;
        g.strokeRect(.02, .02, .96, .96);
      }
    } else if (lens !== "none") paintMapLens(g, lens, tile, edges, moisture, gap, rand, corners, crowd);
    if (tile.hasDitch) {
      paintDitch(g, tile, ditchLinks, seededInk(x * 7417 + z * 3137 + this.seed));
      if (lens === "elevation") edges.forEach((edge, i) => {
        if (edge?.structure?.type !== "water_tower") return;
        // The pad covers the source tile, so put the arrow on the receiving arm.
        const [dx, dz] = DIRECTIONS[i];
        const u = .5 + dx * .23, v = .5 + dz * .23;
        inkStroke(g, P.foam, .052, u + dx * .19, v + dz * .19, -dx * .19, -dz * .19);
        inkStroke(g, P.foam, .052, u, v, dx * .10 - dz * .061, dz * .10 - dx * .061);
        inkStroke(g, P.foam, .052, u, v, dx * .10 + dz * .061, dz * .10 + dx * .061);
      });
    }
    if (locked) {
      g.fillStyle = "#e4d6a34e";
      g.fillRect(0, 0, 1, 1);
      g.globalAlpha = .23;
      g.fillStyle = PARCEL_CATALOG[tile.parcelId].accentColor;
      g.fillRect(0, 0, 1, 1);
      g.globalAlpha = 1;
    }
    for (const [i, border] of borders.entries()) {
      if (!border) continue;
      const [dx, dz] = DIRECTIONS[i];
      const edge = [dx > 0 ? 1 : 0, dz > 0 ? 1 : 0];
      const mist = g.createLinearGradient(edge[0], edge[1], edge[0] - dx * .33, edge[1] - dz * .33);
      mist.addColorStop(0, locked ? "#f5dca88a" : "#fff2b649");
      mist.addColorStop(1, "#f5dca800");
      g.fillStyle = mist;
      g.fillRect(0, 0, 1, 1);
      inkStroke(g, "#594a3758", .019, edge[0] - dx * .018, edge[1] - dz * .018, Math.abs(dz), Math.abs(dx));
    }
    g.restore();
  }
}

class Terrain {
  readonly ground = new GroundPaint();
  readonly surface: GroundMesh;
  private readonly side: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly heights = new Float32Array((GRID + 1) ** 2);
  readonly heightMap = new THREE.DataTexture(this.heights, GRID + 1, GRID + 1, THREE.RedFormat, THREE.FloatType);
  private readonly elevations = new Float32Array(WORLD_SIZE ** 2).fill(Number.NaN);

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.BufferGeometry();
    const uv: number[] = [], index: number[] = [];
    for (let z = 0; z <= GRID; z++) for (let x = 0; x <= GRID; x++) {
      uv.push(x / GRID, 1 - z / GRID);
      if (x < GRID && z < GRID) {
        const v = z * (GRID + 1) + x;
        index.push(v, v + GRID + 1, v + 1, v + 1, v + GRID + 1, v + GRID + 2);
      }
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array((GRID + 1) ** 2 * 3), 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.surface = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uGround: { value: this.ground.texture }, uTint: { value: new THREE.Color(0xffffff) },
        uSun: { value: new THREE.Vector3(0, 1, 0) }, uRelief: { value: 0 },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        varying vec3 vNormal;
        #include <fog_pars_vertex>
        void main() {
          vUv = uv;
          vNormal = normal;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D uGround;
        uniform vec3 uTint;
        uniform vec3 uSun;
        uniform float uRelief;
        varying vec2 vUv;
        varying vec3 vNormal;
        #include <fog_pars_fragment>
        void main() {
          float slope = dot(normalize(vNormal), uSun) - uSun.y;
          float highlight = max(slope, 0.0) * uRelief;
          float shade = max(-slope, 0.0) * uRelief;
          vec3 relief = 1.0 + highlight * vec3(1.17, 0.96, 0.57) - shade * vec3(1.14, 0.99, 0.82);
          gl_FragColor = vec4(texture2D(uGround, vUv).rgb * uTint * relief, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }
      `,
      fog: true,
    }));
    this.side = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
      map: this.paintEdges(), vertexColors: true, side: THREE.DoubleSide,
    }));
    scene.add(this.surface, this.side);
  }

  private paintEdges() {
    const { canvas, context: g } = makeCanvas(1024, 128);
    const rand = seededInk(7320);
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 1400; i++) {
      const x = rand() * 1024, z = rand() * 128, r = rand();
      inkStroke(g, i % 3 ? "#4b302532" : "#553f0663", .4 + r * .8, x, z, 1 + r * 9, -1 - r * 5);
      if (i % 7 !== 0) continue;
      g.fillStyle = "#ffdf96b3";
      g.strokeStyle = "#5e4031aa";
      g.beginPath();
      g.ellipse(x, z, 1 + r * 5.8, 1 + r * 2.6, -.31, 0, TAU);
      g.fill();
      g.stroke();
    }
    const texture = canvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    return texture;
  }

  update(state: FarmState, lens: MapLensMode) {
    let reshaped = false;
    for (const tile of state.tiles) {
      const index = tileIndex(tile.x, tile.z), y = Math.fround(tile.elevation);
      if (this.elevations[index] === y) continue;
      this.elevations[index] = y;
      reshaped = true;
    }
    if (reshaped) this.reshape();
    this.ground.update(state, lens);
    return reshaped;
  }

  private elevation(x: number, z: number) {
    return this.elevations[tileIndex(clamp(x, 0, WORLD_SIZE - 1), clamp(z, 0, WORLD_SIZE - 1))] || 0;
  }

  private reshape() {
    const positions = this.surface.geometry.getAttribute("position");
    for (let z = 0; z <= GRID; z++) for (let x = 0; x <= GRID; x++) {
      const tx = x / 2 - .5, tz = z / 2 - .5;
      const x0 = Math.floor(tx), z0 = Math.floor(tz);
      const y = lerp(
        lerp(this.elevation(x0, z0), this.elevation(x0 + 1, z0), tx - x0),
        lerp(this.elevation(x0, z0 + 1), this.elevation(x0 + 1, z0 + 1), tx - x0),
        tz - z0,
      );
      const vertex = z * (GRID + 1) + x;
      this.heights[vertex] = y;
      positions.setXYZ(vertex, x * .5, y, z * .5);
    }
    positions.needsUpdate = true;
    this.heightMap.needsUpdate = true;
    this.surface.geometry.computeVertexNormals();
    this.surface.geometry.computeBoundingSphere();
    this.surface.geometry.computeBoundingBox();
    this.reshapeSides();
  }

  private reshapeSides() {
    const outline: TilePoint[] = [];
    for (let i = 0; i < GRID; i++) outline.push({ x: i * .5, z: 0 });
    for (let i = 0; i < GRID; i++) outline.push({ x: WORLD_SIZE, z: i * .5 });
    for (let i = GRID; i > 0; i--) outline.push({ x: i * .5, z: WORLD_SIZE });
    for (let i = GRID; i > 0; i--) outline.push({ x: 0, z: i * .5 });
    const positions: number[] = [], colors: number[] = [], uv: number[] = [];
    const strata = [
      { inset: 0, y: 0, color: P.ink },
      { inset: .11, y: .13, color: "#927353" },
      { inset: .17, y: .29, color: P.earth },
      { inset: .2, y: .69, color: P.clay },
      { inset: .13, y: 1.13, color: "#9c6047" },
      { inset: .06, y: 1.41, color: P.base },
    ];
    const vertex = (index: number, layer: number) => {
      const { x, z } = outline[index % outline.length], stratum = strata[layer];
      const rough = .045 * Math.sin(index * .45 + layer) + .021 * Math.cos(index * 2.1 + layer * .8);
      const bevelX = x + Math.sign(x - CENTER) * stratum.inset * Math.pow(Math.abs(x - CENTER) / CENTER, 18);
      const bevelZ = z + Math.sign(z - CENTER) * stratum.inset * Math.pow(Math.abs(z - CENTER) / CENTER, 18);
      positions.push(bevelX, this.height(x, z) - stratum.y + (layer ? rough : 0), bevelZ);
      const color = new THREE.Color(stratum.color).multiplyScalar(.84 + .16 * ((index % (GRID * 2)) < GRID ? 1 : .42));
      colors.push(color.r, color.g, color.b);
      uv.push(index / 27, 1 - layer / (strata.length - 1));
    };
    for (let i = 0; i < outline.length; i++) for (let layer = 0; layer < strata.length - 1; layer++) {
      vertex(i, layer); vertex(i + 1, layer + 1); vertex(i + 1, layer);
      vertex(i, layer); vertex(i, layer + 1); vertex(i + 1, layer + 1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    this.side.geometry.dispose();
    this.side.geometry = geometry;
  }

  height(x: number, z: number) {
    const sx = clamp(x * 2, 0, GRID), sz = clamp(z * 2, 0, GRID);
    const col = Math.min(Math.floor(sx), GRID - 1), row = Math.min(Math.floor(sz), GRID - 1);
    const fx = sx - col, fz = sz - row, i = row * (GRID + 1) + col;
    const a = this.heights[i], b = this.heights[i + 1];
    const c = this.heights[i + GRID + 1], d = this.heights[i + GRID + 2];
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  light(color: THREE.Color, sun: THREE.Vector3, relief: number) {
    const uniforms = this.surface.material.uniforms;
    uniforms.uTint.value.copy(color);
    uniforms.uSun.value.copy(sun);
    uniforms.uRelief.value = relief;
    this.side.material.color.copy(color);
  }

  dispose() {
    this.ground.texture.dispose();
    this.heightMap.dispose();
    this.side.material.map?.dispose();
    for (const mesh of [this.surface, this.side]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}


const LIGHT = [
  { at: 0, sky: "#1d283d", horizon: "#49516b", tint: "#8393b6", night: 1 },
  { at: .20, sky: "#44445e", horizon: "#a6747b", tint: "#ac95b0", night: .73 },
  { at: .27, sky: "#d88e7d", horizon: "#f3ca91", tint: "#ffceb0", night: .12 },
  { at: .40, sky: "#cdd69b", horizon: "#f4ddab", tint: "#fff7df", night: 0 },
  { at: .55, sky: "#ced6ab", horizon: "#f5dda9", tint: "#fff8e8", night: 0 },
  { at: .72, sky: "#d8ad70", horizon: "#fadd98", tint: "#ffdb9c", night: .04 },
  { at: .80, sky: "#9f7786", horizon: "#e5a371", tint: "#e5a794", night: .23 },
  { at: .89, sky: "#3e415a", horizon: "#796479", tint: "#a393b1", night: .79 },
  { at: 1, sky: "#1d283d", horizon: "#49516b", tint: "#8393b6", night: 1 },
].map(frame => ({ ...frame, sky: new THREE.Color(frame.sky), horizon: new THREE.Color(frame.horizon), tint: new THREE.Color(frame.tint) }));

const SUN_ARC = [
  { at: 0, bearing: -Math.PI, length: .57 },
  { at: .15, bearing: -Math.PI * .96, length: .56 },
  { at: .25, bearing: -Math.PI * .875, length: 1.36 },
  { at: .50, bearing: -Math.PI * .50, length: .44 },
  { at: .72, bearing: Math.PI * .125, length: 1.55 },
  { at: .83, bearing: Math.PI * .43, length: 1.30 },
  { at: .90, bearing: Math.PI * .70, length: .60 },
  { at: 1, bearing: Math.PI, length: .57 },
];

const SHADOW_COLORS = {
  daylight: new THREE.Color("#2c2a3a"), golden: new THREE.Color("#382628"),
  moon: new THREE.Color("#14192b"), overcast: new THREE.Color("#434653"),
};

// Each decal uses the same half-tile vertices and diagonals as the terrain it covers.
const GROUND_VERTEX = /* glsl */`
  uniform sampler2D uHeightMap;
  uniform float uLift;
  uniform vec4 uPad;
  uniform float uPadHeight;
  varying vec2 vGround;
  void main() {
    vGround = position.xz + modelMatrix[3].xz;
    float y = texture2D(uHeightMap, (vGround * 2.0 + 0.5) / ${GRID + 1}.0).r;
    if (all(greaterThanEqual(vGround, uPad.xy)) && all(lessThanEqual(vGround, uPad.zw))) {
      y = max(y, uPadHeight);
    }
    gl_Position = projectionMatrix * viewMatrix * vec4(vGround.x, y + uLift, vGround.y, 1.0);
  }
`;

const GROUND_MARK_FRAGMENT = /* glsl */`
  uniform sampler2D uMap;
  uniform vec4 uBounds;
  uniform float uOpacity;
  varying vec2 vGround;
  void main() {
    vec2 uv = (vGround - uBounds.xy) / uBounds.zw;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) discard;
    vec4 ink = texture2D(uMap, vec2(uv.x, 1.0 - uv.y));
    gl_FragColor = vec4(ink.rgb, ink.a * uOpacity);
    #include <colorspace_fragment>
  }
`;

const CAST_FRAGMENT = /* glsl */`
  uniform sampler2D uMap;
  uniform mat3 uShadowUv;
  uniform vec4 uContact;
  uniform vec4 uAnnexContact;
  uniform vec3 uShadowTint;
  uniform float uCastOpacity;
  uniform float uContactOpacity;
  uniform float uOpacity;
  uniform float uPenumbra;
  uniform float uFacing;
  uniform bool uHasCast;
  varying vec2 vGround;

  float alphaAt(vec2 p) {
    vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
    return texture2D(uMap, p).a * inside.x * inside.y;
  }

  float contactAt(vec4 footprint) {
    if (footprint.z == 0.0) return 0.0;
    vec2 offset = vGround - footprint.xy;
    vec2 ellipse = vec2(offset.x - offset.y, offset.x + offset.y) * 0.70710678 / footprint.zw;
    return 1.0 - smoothstep(0.15, 1.0, length(ellipse));
  }

  void main() {
    float silhouette = 0.0;
    if (uHasCast) {
      vec2 vUv = (uShadowUv * vec3(vGround, 1.0)).xy;
      if (uFacing < 0.0) vUv.x = 1.0 - vUv.x;
      float tip = clamp(vUv.y, 0.0, 1.0);
      float blur = mix(0.0015, uPenumbra, tip);
      vec2 tapX = vec2(blur, 0.0);
      vec2 tapY = vec2(0.0, blur * 0.72);
      float coverage = 0.36 * alphaAt(vUv) + 0.16 * (
        alphaAt(vUv + tapX) + alphaAt(vUv - tapX) + alphaAt(vUv + tapY) + alphaAt(vUv - tapY)
      );
      silhouette = coverage * mix(1.0, 0.38, tip) * uCastOpacity;
    }
    float contact = max(contactAt(uContact), contactAt(uAnnexContact)) * uContactOpacity;
    float opacity = (silhouette + contact * (1.0 - silhouette)) * uOpacity;
    if (opacity < 0.002) discard;
    gl_FragColor = vec4(uShadowTint * (1.0 - 0.42 * contact), opacity);
    #include <colorspace_fragment>
  }
`;

const SPILL_FRAGMENT = /* glsl */`
  uniform vec4 uPool;
  uniform float uIntensity;
  uniform vec3 uWarm;
  varying vec2 vGround;
  void main() {
    vec2 offset = vGround - uPool.xy;
    vec2 ellipse = vec2(offset.x - offset.y, offset.x + offset.y) * 0.70710678 / uPool.zw;
    float radius = length(ellipse);
    float falloff = 1.0 - smoothstep(0.0, 1.0, radius);
    gl_FragColor = vec4(uWarm, uIntensity * falloff * falloff);
    #include <colorspace_fragment>
  }
`;

interface Figure {
  mesh: ArtMesh;
  art: StyleBSprite;
  shadow: GroundMesh | null;
  fadeMaterial?: THREE.MeshBasicMaterial;
  pad?: FoundationArt;
  contact: "base" | "foundation" | "warehouse" | "shelter" | "pier" | "workshop" | "stand" | "bench" | "cart" | "giant" | "tree" | null;
  billboard: boolean;
  scale: number;
}

interface FoundationArt {
  w: number;
  h: number;
  height: number;
  bounds: THREE.Vector4;
  material: THREE.MeshBasicMaterial;
}

interface AnimatedFigure {
  figure: Figure;
  type: "fine" | "heirloom" | "foliage" | "windmill" | "water_tower" | "sprinkler" | "lantern" | "crow" | "farmhouse" | "warehouse" | "coop" | "fishing_booth"
    | "eco" | WorkshopArt | "farm_stand" | "giant" | "cultivar" | "greenhouse" | "beehive" | "compost_bin";
  x: number;
  z: number;
  phase: number;
  detail?: ArtMesh;
  rotor?: Figure;
  angle?: number;
  spill?: GroundMesh;
  shimmer?: ArtMesh;
  droplets?: ArtMesh[];
  output?: ArtMesh;
}

interface GateArt {
  leaf: Figure;
  hingeX: number;
  hingeY: number;
  hingeZ: number;
  heading: number;
  rise: number;
  placedAt: number;
}

/** Visual-only swim state: fish roam their whole connected pond while the sim keeps their home tile. */
interface FishSwim {
  key: string;
  x: number;
  z: number;
  tx: number;
  tz: number;
  heading: number;
  restUntil: number;
}

interface PondArt {
  swimmer: ArtMesh;
  shimmer: ArtMesh;
  feed: ArtMesh[];
}

interface TileArt {
  key: string;
  group: THREE.Group;
  animated: AnimatedFigure[];
  figures: Figure[];
  gate?: GateArt;
  pad?: FoundationArt;
  materials: THREE.Material[];
  pond?: PondArt;
  weather?: {
    x: number;
    z: number;
    phase: number;
    flood?: { pool: ArtMesh; shimmer: ArtMesh; bank: boolean; heading: number };
    fire?: { flame: ArtMesh; smoke: ArtMesh; embers: ArtMesh };
  };
}

interface AnimalArt {
  figure: Figure;
  postureHeight: number;
  postureLean: number;
  product?: ArtMesh;
  alert: ArtMesh;
  heart: ArtMesh;
  sleep: ArtMesh;
  ripple: ArtMesh;
  splash?: ArtMesh;
}

interface FarmerArt {
  figure: Figure;
  walkPhase: number;
  cargo?: ArtMesh;
  hitch?: Figure;
  chatter?: { text: string; mesh: ArtMesh };
  workRing?: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  work?: { kind: FarmerWorkKind; phase: number; countdown?: { remaining: number; duration: number; start: number } };
}

interface CompanionArt {
  figure: Figure;
  sleep: ArtMesh;
  x: number;
  z: number;
  lean: number;
  clearance: number;
}

interface VisitorArt {
  figure: Figure;
  reaction: ArtMesh;
  state: NonNullable<FarmState["visitors"]>[number]["state"];
  changedAt: number;
  stride: number;
}

interface BeeRoute {
  bloom: TilePoint;
  target: TilePoint;
  bloomHeight: number;
  targetHeight: number;
  phase: number;
}

const SEASONAL_FLAKES = { spring: "petal", autumn: "autumn_leaf", winter: "snow" } as const;

interface FlyingDot {
  mesh: ArtMesh;
  kind: "butterfly" | "firefly";
  eventOnly: boolean;
  anchor?: { kind: "soil" | "pond"; fraction: number };
  phase: number;
  x: number;
  z: number;
  altitude: number;
}

interface PaintDrag {
  anchor: TilePoint;
  end: TilePoint;
  tool: ToolMode;
  crossedTile: boolean;
}

interface Drag {
  id: number;
  start: THREE.Vector2;
  tile: Pick | null;
  moved: boolean;
  paint?: PaintDrag;
}

function growthStage(growth: number): GrowthStage {
  if (growth >= 1) return 3;
  if (growth >= .53) return 2;
  return growth >= .23 ? 1 : 0;
}

function isFence(tile: FarmTile | null) {
  return tile?.structure?.type === "fence" || tile?.structure?.type === "gate";
}

function gateAxis(state: FarmState, x: number, z: number) {
  const [east, west, south, north] = DIRECTIONS.map(([dx, dz]) => Number(isFence(getTile(state, x + dx, z + dz))));
  return east + west >= south + north ? 0 : 1;
}

function markerArt(base: string, kind: "tile" | "step" | "target" | "inspect" | "frame" | "ring" | "hover_ring" | "focus") {
  const { canvas, context: g } = makeCanvas(128);
  g.scale(128, 128);
  g.strokeStyle = base;
  g.fillStyle = base;
  g.lineCap = g.lineJoin = "round";
  const stroke = (path: Path2D, outer: number, inner: number, ink = base) => {
    g.strokeStyle = P.ink;
    g.lineWidth = outer;
    g.stroke(path);
    g.strokeStyle = ink;
    g.lineWidth = inner;
    g.stroke(path);
  };
  if (kind === "tile" || kind === "frame" || kind === "ring") {
    const outline = new Path2D(kind === "ring"
      ? "M.09 .51 C.09 .25 .29 .1 .51 .1 C.75 .1 .91 .27 .91 .51 C.91 .75 .72 .9 .49 .9 C.25 .9 .09 .75 .09 .51Z"
      : "M.07 .15 Q.08 .06 .17 .07 L.84 .06 Q.94 .07 .94 .17 L.93 .85 Q.9 .94 .82 .94 L.16 .92 Q.065 .91 .06 .83Z");
    g.globalAlpha = kind === "tile" ? .19 : .08;
    g.fill(outline);
    g.globalAlpha = 1;
    stroke(outline, kind === "tile" ? .075 : .089, kind === "tile" ? .035 : .047);
    if (kind === "ring") {
      const brush = new Path2D("M.11 .40 Q.15 .22 .33 .14 M.66 .87 Q.84 .80 .89 .62");
      stroke(brush, .091, .038, P.cream);
    } else {
      const corners = new Path2D("M.066 .26 L.07 .15 Q.08 .06 .17 .07 L.28 .068 M.74 .062 L.84 .06 Q.94 .07 .94 .17 L.939 .28 M.931 .74 L.93 .85 Q.9 .94 .82 .94 L.71 .937 M.27 .923 L.16 .92 Q.065 .91 .06 .83 L.061 .72");
      stroke(corners, .084, kind === "tile" ? .037 : .058, P.cream);
    }
  } else if (kind === "hover_ring") {
    const arcs = new Path2D("M.11 .55 C.09 .34 .24 .16 .43 .12 M.60 .13 Q.79 .16 .88 .36 M.88 .58 C.85 .77 .69 .87 .51 .88 M.34 .85 Q.18 .79 .13 .66");
    stroke(arcs, .088, .038);
  } else if (kind === "step") {
    for (const [x, z] of [[.37, .67], [.63, .38]]) {
      g.beginPath();
      g.ellipse(x, z, .105, .17, -.24, 0, TAU);
      g.fill();
      g.beginPath();
      g.ellipse(x - .02, z + .2, .067, .07, -.24, 0, TAU);
      g.fill();
    }
  } else if (kind === "inspect" || kind === "focus") {
    const corners = new Path2D(kind === "inspect"
      ? "M.10 .33 L.10 .18 Q.10 .10 .19 .10 L.34 .10 M.66 .10 H.81 Q.90 .10 .90 .19 V.34 M.90 .66 V.81 Q.90 .90 .81 .90 H.66 M.34 .90 H.19 Q.10 .90 .10 .81 V.66"
      : "M.19 .34 Q.24 .23 .35 .18 M.66 .18 Q.77 .23 .82 .34 M.82 .65 Q.77 .76 .65 .82 M.34 .82 Q.23 .77 .18 .65");
    stroke(corners, .085, .044);
    if (kind === "focus") {
      const ticks = new Path2D("M.50 .13 V.26 M.50 .74 V.87 M.13 .50 H.26 M.74 .50 H.87");
      stroke(ticks, .087, .043);
    }
  } else {
    g.lineWidth = .028;
    for (const radius of [.24, .42]) {
      g.beginPath();
      g.ellipse(.5, .5, radius, radius * .89, -.17, .27, TAU - .14);
      g.stroke();
    }
    g.beginPath();
    g.ellipse(.5, .5, .06, .052, -.17, 0, TAU);
    g.fill();
  }
  return { texture: canvasTexture(canvas), pixelWidth: 128, pixelHeight: 128, pivotY: .5 };
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  const editable = target.closest("[contenteditable]");
  return Boolean(target.closest("input, textarea, select") || (editable instanceof HTMLElement && editable.isContentEditable));
}

export class FarmScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 220);
  private readonly center = new THREE.Vector3(CENTER, 0, CENTER);
  private readonly target = this.center.clone();
  private readonly slopeAxisX = new THREE.Vector3(1, 0, 0);
  private readonly slopeAxisZ = new THREE.Vector3(0, 0, 1);
  private readonly cameraRight = new THREE.Vector3();
  private readonly cameraUp = new THREE.Vector3();
  private readonly cameraToward = DIAGONAL.clone().normalize();
  private readonly terrain: Terrain;
  private readonly atlas = new StyleBAtlas();
  private readonly tileArt = new Map<number, TileArt>();
  private readonly gateAngles = new Map<number, number>();
  private readonly fishSwims = new Map<number, FishSwim>();
  private readonly animalArt = new Map<string, AnimalArt>();
  private readonly farmers = new Map<string, FarmerArt>();
  private readonly companionArt = new Map<string, CompanionArt>();
  private readonly visitors = new Map<string, VisitorArt>();
  private merchant: Figure | null = null;
  private horizon: Figure | null = null;
  private readonly horizonSmoke: ArtMesh[] = [];
  private mapLens: MapLensMode = "none";
  private readonly figureRoot = new THREE.Group();
  private readonly overlayRoot = new THREE.Group();
  private readonly basketRoutes = new BasketRoutes();
  private readonly chronicleLayer = new ChronicleLayer();
  private readonly solidMaterials = new Map<THREE.Texture, THREE.MeshBasicMaterial>();
  private readonly effectMaterials = new Map<THREE.Texture, THREE.MeshBasicMaterial>();
  private readonly geometries = new Map<number, THREE.PlaneGeometry>();
  private readonly groundPatches = new Map<number, THREE.BufferGeometry>();
  private readonly sun = new THREE.Vector3();
  private readonly projection = new THREE.Vector2();
  private readonly projectedRight = new THREE.Vector3();
  private readonly projectedUp = new THREE.Vector3();
  private readonly shadowLight = {
    uShadowTint: { value: SHADOW_COLORS.daylight.clone() },
    uCastOpacity: { value: .42 }, uContactOpacity: { value: .46 }, uPenumbra: { value: .016 },
  };
  private readonly raycaster = new THREE.Raycaster();
  private readonly cursor = new THREE.Vector2();
  private readonly pointer = new THREE.Vector2();
  private readonly sky: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly rainbow: ArtMesh;
  private readonly tint = new THREE.Color(0xffffff);
  private readonly rainbowTint = new THREE.Color("#fffafb");
  private readonly winterTint = new THREE.Color("#e3e8d4");
  private readonly tintedWeather = new THREE.Color("#8695a0");
  private readonly skyWeather = new THREE.Color("#58697a");
  private readonly pearlHaze = new THREE.Color("#d4d6ce");
  private readonly emberHaze = new THREE.Color("#deb58b");
  private readonly snowTint = new THREE.Color("#b7c6cb");
  private readonly fog = new THREE.Fog("#d4d6ce", 180, 220);
  private readonly flashColor = new THREE.Color("#f6e5ff");
  private readonly rain: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly rainSeeds: { x: number; z: number; age: number; speed: number }[] = [];
  private readonly rainSplashes: ArtMesh[] = [];
  private readonly falling: { mesh: ArtMesh; x: number; z: number; phase: number; size: number }[] = [];
  private readonly frostPatches: { mesh: ArtMesh; tile: TilePoint }[] = [];
  private readonly bees: ArtMesh[] = [];
  private beeRoutes: BeeRoute[] = [];
  private beeKey = "";
  private readonly flies: FlyingDot[] = [];
  private readonly dewPatches: ArtMesh[] = [];
  private readonly soilTiles: TilePoint[] = [];
  private readonly waterTiles: TilePoint[] = [];
  private readonly eventAmount: Record<typeof VISUAL_EVENTS[number], number> = {
    butterfly_swarm: 0, firefly_night: 0, morning_dew: 0,
    blossom_picnic: 0, firefly_concert: 0, harvest_bonfire: 0, solstice_lanterns: 0,
  };
  private readonly wildlifeArt = new Map<string, { figure: Figure; x: number; z: number }>();
  private readonly celebrationArt = new Map<Celebration, { meshes: ArtMesh[]; anchors: TilePoint[]; light?: GroundMesh }>();
  private readonly transitStops = new Map<TransitKind, {
    restored: boolean; group: THREE.Group; pad: ArtMesh[]; figure?: Figure; light?: GroundMesh; glow?: ArtMesh;
  }>();
  private transitVehicle?: { kind: TransitKind; figure: Figure; trail: ArtMesh[]; along: number; exit?: { start: number; from: number } };
  private readonly pondRipples: (TilePoint & { mesh: ArtMesh; phase: number; narrow: boolean })[] = [];
  private readonly pointerPositions = new Map<number, THREE.Vector2>();
  private readonly touchPointers = new Set<number>();
  private readonly panVelocity = new THREE.Vector2();
  private readonly cameraKeys = new Set<string>();
  private readonly paintTiles: TilePoint[] = [];
  private readonly paintMarks: ArtMesh[] = [];
  private readonly paintGhosts: ArtMesh[] = [];
  private readonly pondGhosts: GroundMesh[] = [];
  private readonly taskMarks: ArtMesh[] = [];
  private readonly gapMarks: ArtMesh[] = [];
  private readonly placementFrames: GroundMesh[] = [];
  private readonly planFrames: GroundMesh[] = [];
  private readonly planGhosts: ArtMesh[] = [];
  private readonly hoverMark: GroundMesh;
  private readonly ghost: ArtMesh;
  private readonly selectionMark: GroundMesh;
  private readonly focusMark: GroundMesh;
  private readonly dropMark: GroundMesh;
  private readonly carriedAnimal: ArtMesh;
  private readonly carryShadow: GroundMesh;
  private readonly pathArt = markerArt("#fff2c2d9", "step");
  private readonly activeArt = markerArt("#ffeaa6f7", "target");
  private readonly hoverArt = markerArt(P.paper, "tile");
  private readonly inspectArt = markerArt(P.cream, "inspect");
  private readonly hoverRingArt = markerArt(P.cream, "hover_ring");
  private readonly dragArt = markerArt("#f8c962", "tile");
  private readonly gapArt = markerArt("#e9704d", "target");
  private readonly selectionRingArt = markerArt(P.wheat, "ring");
  private readonly selectionFrameArt = markerArt(P.wheat, "frame");
  private readonly focusArt = markerArt(P.cream, "focus");
  private readonly dropArt = {
    pen: markerArt("#4E8A52", "ring"),
    open: markerArt("#E6A83A", "ring"),
    invalid: markerArt("#B84B3D", "ring"),
  };
  private readonly penTint = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    color: "#f6e38b", transparent: true, opacity: .19, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  private readonly reducedMotion = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly lifecycle = new AbortController();
  private hoverTile: TilePoint | null = null;
  private hoverPick: Pick | null = null;
  private focusCue: (TilePoint & { startedAt: number; farm: string }) | null = null;
  private lastHoverId: number | null = null;
  private pointerOver = false;
  private lastHoverRefresh = 0;
  private drag: Drag | null = null;
  private rightDrag: { id: number; start: THREE.Vector2 } | null = null;
  private panning = false;
  private touchPan = false;
  private lastPanTime = 0;
  private width = 1;
  private height = 1;
  private span = 18;
  private targetSpan = 18;
  private rainAmount = 0;
  private stormAmount = 0;
  private fogAmount = 0;
  private blizzardAmount = 0;
  private floodAmount = 0;
  private warmHazeAmount = 0;
  private rainbowAmount = 0;
  private nightAmount = 0;
  private elapsed = 0;
  private worldKey = "";
  private penKey = "";
  private penOccupancy?: ReturnType<typeof buildPenOccupancy>;
  private previousTiles = new Set<number>();
  private previousTime = 0;
  private lastWorldUpdate = -1;
  private raf = 0;

  constructor(private readonly container: HTMLElement, private readonly options: FarmSceneOptions) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const canvas = this.renderer.domElement;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    canvas.style.touchAction = "none";
    canvas.setAttribute("aria-hidden", "true");
    container.appendChild(canvas);

    this.scene.fog = this.fog;
    this.sky = this.createSky();
    this.rainbow = this.effect(this.atlas.rainbow(), this.scene);
    // An upright bow over the far meadow stays in place as the camera pans and zooms.
    this.rainbow.position.set(WORLD_SIZE * .30, 1.9, WORLD_SIZE * .30);
    this.rainbow.scale.set(16, 7, 1);
    this.rainbow.rotation.y = Math.PI / 4;
    this.terrain = new Terrain(this.scene);
    this.scene.add(this.figureRoot, this.overlayRoot, this.penTint, this.basketRoutes);
    this.chronicleLayer.attach(this.scene);
    this.hoverMark = this.makeGroundMark(this.hoverArt, .053, 5);
    this.ghost = this.effect(this.atlas.crop("turnip", 0, 0), this.overlayRoot);
    this.ghost.material = new THREE.MeshBasicMaterial({
      map: this.ghost.material.map, transparent: true, opacity: .68, alphaTest: .13, depthWrite: false, side: THREE.DoubleSide,
    });
    this.ghost.renderOrder = 6;
    this.selectionMark = this.makeGroundMark(this.selectionRingArt, .065, 6);
    this.focusMark = this.makeGroundMark(this.focusArt, .082, 7);
    this.dropMark = this.makeGroundMark(this.dropArt.open, .075, 7);
    this.carriedAnimal = this.effect(this.atlas.animal("chicken", "idle", 0), this.overlayRoot);
    this.carriedAnimal.material = this.carriedAnimal.material.clone();
    this.carriedAnimal.material.alphaTest = .13;
    this.carriedAnimal.renderOrder = 8;
    this.carryShadow = this.groundDecal(this.overlayRoot, .026, -2, SPILL_FRAGMENT, {
      uPool: { value: new THREE.Vector4() },
      uIntensity: { value: .42 }, uWarm: { value: new THREE.Color("#392c28") },
    });

    const stormGeometry = new THREE.BufferGeometry();
    const count = 160;
    const stormPositions = new THREE.BufferAttribute(new Float32Array(count * 6), 3);
    stormPositions.setUsage(THREE.DynamicDrawUsage);
    stormGeometry.setAttribute("position", stormPositions);
    this.rain = new THREE.LineSegments(stormGeometry, new THREE.LineBasicMaterial({
      color: "#c2d5d3", opacity: .44, transparent: true, depthWrite: false,
    }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 7;
    this.scene.add(this.rain);
    const rand = seededInk(402);
    for (let i = 0; i < count; i++) {
      this.rainSeeds.push({ x: rand(), z: rand(), age: rand(), speed: .8 + rand() * .45 });
      if (i % 8 === 0) this.rainSplashes.push(this.effect(this.atlas.decoration("ripple"), this.overlayRoot));
    }
    const snow = this.atlas.decoration("snow");
    for (let i = 0; i < 128; i++) {
      this.falling.push({ mesh: this.effect(snow, this.figureRoot), x: rand(), z: rand(), phase: rand(), size: .75 + rand() * .60 });
    }
    this.seedFlights("butterfly", 11, 32, 12, rand);
    this.seedFlights("firefly", 24, 38, 12, rand);

    this.resize();
    this.bindControls();
    this.previousTime = performance.now();
    this.render(this.previousTime);
  }

  resize() {
    const previousHomeSpan = this.homeSpan();
    const firstResize = this.width === 1 && this.height === 1;
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    if (this.renderer.getPixelRatio() !== pixelRatio) this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    if (firstResize) {
      this.resetCamera();
      this.center.copy(this.target);
      this.span = this.targetSpan;
    } else {
      this.targetSpan = this.clampSpan(this.targetSpan * this.homeSpan() / previousHomeSpan);
      this.span = this.clampSpan(this.span);
    }
    this.placeCamera();
  }

  focusOn(x: number, z: number) {
    this.target.set(clamp(x, 0, WORLD_SIZE), 0, clamp(z, 0, WORLD_SIZE));
    this.panVelocity.set(0, 0);
    const state = this.options.getState();
    this.focusCue = { x: this.target.x, z: this.target.z, startedAt: this.elapsed, farm: state.id + "/" + state.seed };
  }

  resetCamera() {
    this.panVelocity.set(0, 0);
    this.focusCue = null;
    this.target.copy(HOME_CENTER);
    this.targetSpan = this.homeSpan();
  }

  zoomBy(factor: number) {
    if (Number.isFinite(factor) && factor > 0) this.targetSpan = this.clampSpan(this.targetSpan * factor);
  }

  setMapLens(mode: MapLensMode) {
    if (this.mapLens === mode) return;
    this.mapLens = mode;
    this.lastWorldUpdate = -Infinity;
  }

  setHoveredTile(tile: TilePoint | null) {
    if (tile?.x !== this.hoverTile?.x || tile?.z !== this.hoverTile?.z) this.hoverPick = null;
    this.hoverTile = tile;
  }

  private clampSpan(span: number) {
    const aspect = this.width / this.height;
    const worldDiagonal = WORLD_SIZE * Math.SQRT2;
    return clamp(span, Math.max(5.5, 5 / aspect),
      Math.max(worldDiagonal * CAMERA_TILT + 8, (worldDiagonal + 6) / aspect));
  }

  private homeSpan() {
    return this.clampSpan(Math.max(17, 16 * this.height / this.width));
  }

  private placeCamera() {
    const horizontal = this.span * this.width / this.height / 2;
    this.camera.left = -horizontal;
    this.camera.right = horizontal;
    this.camera.top = this.span / 2;
    this.camera.bottom = -this.span / 2;
    this.camera.position.copy(this.center).add(DIAGONAL);
    this.camera.lookAt(this.center);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.cameraRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.cameraUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
  }

  private createSky() {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
        stars: { value: 0 }, aspect: { value: 1 },
      },
      vertexShader: /* glsl */`
        varying vec2 skyUv;
        void main() { skyUv = uv; gl_Position = vec4(position.xy, .9999, 1.0); }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 top;
        uniform vec3 horizon;
        uniform float stars;
        uniform float aspect;
        varying vec2 skyUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(91.41, 37.19))) * 759.612); }
        void main() {
          vec3 color = mix(horizon, top, smoothstep(0., 1., skyUv.y));
          vec2 p = skyUv * vec2(30. * aspect, 30.);
          vec2 cell = floor(p);
          float seed = hash(cell);
          vec2 point = fract(p) - vec2(.2 + hash(cell + 3.) * .6, .2 + hash(cell - 9.) * .6);
          float star = (1. - smoothstep(.019, .054, length(point))) * step(.966, seed);
          color += vec3(.88, .76, .59) * star * stars * smoothstep(.37, .86, skyUv.y);
          color += (hash(gl_FragCoord.xy) - .5) * .011;
          gl_FragColor = vec4(color, 1.);
          #include <colorspace_fragment>
        }
      `,
      depthTest: false, depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -100;
    this.scene.add(mesh);
    return mesh;
  }

  private seedFlights(kind: FlyingDot["kind"], ambient: number, extra: number, anchored: number, rand: () => number) {
    const columns = kind === "butterfly" ? 5 : 6;
    const rows = Math.ceil((extra - anchored) / columns);
    const margin = kind === "butterfly" ? 7 : 1;
    const span = WORLD_SIZE - 2 * margin;
    for (let i = 0; i < ambient + extra; i++) {
      const eventOnly = i >= ambient;
      const slot = i - ambient;
      const anchor = slot >= extra - anchored
        ? { kind: kind === "butterfly" ? "soil" as const : "pond" as const,
          fraction: (slot - extra + anchored + rand()) / anchored }
        : undefined;
      const mesh = this.effect(this.atlas.decoration(kind, kind === "butterfly" && eventOnly ? 2 : 0), this.figureRoot);
      mesh.material = mesh.material.clone();
      mesh.renderOrder = 4;
      const x = eventOnly ? margin + ((slot % columns) + rand()) * span / columns : 9 + rand() * 17;
      const z = eventOnly ? margin + ((Math.floor(slot / columns) % rows) + rand()) * span / rows : 9 + rand() * 17;
      this.flies.push({ mesh, kind, eventOnly, anchor, x, z, phase: rand() * TAU, altitude: .29 + rand() * 1.15 });
    }
  }

  private geometry(pivotY: number) {
    let geometry = this.geometries.get(pivotY);
    if (!geometry) {
      geometry = new THREE.PlaneGeometry(1, 1);
      geometry.translate(0, .5 - pivotY, 0);
      this.geometries.set(pivotY, geometry);
    }
    return geometry;
  }

  private solidMaterial(art: StyleBSprite) {
    let material = this.solidMaterials.get(art.texture);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ map: art.texture, alphaTest: .34, side: THREE.DoubleSide, color: this.tint });
      this.solidMaterials.set(art.texture, material);
    }
    return material;
  }

  private effectMaterial(art: StyleBSprite) {
    let material = this.effectMaterials.get(art.texture);
    if (!material) {
      material = new THREE.MeshBasicMaterial({
        map: art.texture, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      this.effectMaterials.set(art.texture, material);
    }
    return material;
  }

  private effect(art: StyleBSprite, parent: THREE.Object3D) {
    const mesh = new THREE.Mesh(this.geometry(art.pivotY), this.effectMaterial(art));
    mesh.visible = false;
    parent.add(mesh);
    return mesh;
  }

  private makeFigure(art: StyleBSprite, scale: number, parent: THREE.Object3D, cast: boolean, contact: Figure["contact"] = "base", billboard = true): Figure {
    const mesh = new THREE.Mesh(this.geometry(art.pivotY), this.solidMaterial(art));
    mesh.scale.set(art.pixelWidth * scale, art.pixelHeight * scale, 1);
    mesh.quaternion.copy(this.camera.quaternion);
    parent.add(mesh);
    const shadow = cast ? this.groundDecal(parent, .014, -3, CAST_FRAGMENT, {
      ...this.shadowLight,
      uMap: { value: art.texture }, uShadowUv: { value: new THREE.Matrix3() },
      uContact: { value: new THREE.Vector4() }, uAnnexContact: { value: new THREE.Vector4() },
      uFacing: { value: 1 }, uHasCast: { value: false }, uOpacity: { value: 1 },
    }) : null;
    return { mesh, art, shadow, contact, billboard, scale };
  }

  private setArt(figure: Figure, art: StyleBSprite) {
    if (figure.art === art) return;
    figure.art = art;
    figure.mesh.material = this.solidMaterial(art);
    figure.mesh.geometry = this.geometry(art.pivotY);
    if (figure.shadow) figure.shadow.material.uniforms.uMap.value = art.texture;
  }

  private setFigureOpacity(figure: Figure, opacity: number) {
    const { mesh, art, shadow } = figure;
    mesh.visible = opacity > .02;
    if (opacity < 1) {
      const fade = figure.fadeMaterial ??= this.effectMaterial(art).clone();
      fade.map = art.texture;
      fade.color.copy(this.tint);
      fade.opacity = opacity;
      mesh.material = fade;
    } else {
      mesh.material = this.solidMaterial(art);
    }
    if (shadow) shadow.material.uniforms.uOpacity.value = opacity;
  }

  private removeFigure({ mesh, shadow, fadeMaterial }: Figure) {
    mesh.removeFromParent();
    shadow?.removeFromParent();
    shadow?.material.dispose();
    fadeMaterial?.dispose();
  }

  private removeFarmer({ figure, cargo, hitch, chatter, workRing }: FarmerArt) {
    this.removeFigure(figure);
    cargo?.removeFromParent();
    if (hitch) this.removeFigure(hitch);
    if (chatter) this.removeChatter(chatter.mesh);
    workRing?.removeFromParent();
    workRing?.material.dispose();
  }

  private makeWorkRing() {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uProgress: { value: 0 },
        uInk: { value: new THREE.Color("#49332b") },
        uCream: { value: new THREE.Color("#fff9eb") },
        uWheat: { value: new THREE.Color("#e6a83a") },
      },
      vertexShader: /* glsl */`
        varying vec2 ringUv;
        void main() {
          ringUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uProgress;
        uniform vec3 uInk;
        uniform vec3 uCream;
        uniform vec3 uWheat;
        varying vec2 ringUv;
        void main() {
          vec2 point = ringUv * 2. - 1.;
          float angle = atan(point.x, point.y);
          // Vary the outline slightly around the ring to suggest an inked stroke.
          float radius = length(point) + .016 * sin(3. * angle) + .012 * cos(5. * angle);
          float edge = fwidth(length(point)) * .5;
          float stroke = abs(radius - .69);
          float alpha = 1. - smoothstep(.23 - edge, .23 + edge, stroke);
          float paper = 1. - smoothstep(.15 - edge, .15 + edge, stroke);
          float arc = abs(fract(angle / 6.2831853 - uProgress * .5 + .5) - .5);
          float arcEdge = edge / 4.34;
          float fill = 1. - smoothstep(uProgress * .5 - arcEdge, uProgress * .5 + arcEdge, arc);
          gl_FragColor = vec4(mix(uInk, mix(uCream, uWheat, fill), paper), alpha);
          #include <colorspace_fragment>
        }
      `,
    });
    const ring = new THREE.Mesh(this.geometry(.5), material);
    ring.scale.set(.36, .36, 1);
    ring.renderOrder = 5;
    this.figureRoot.add(ring);
    return ring;
  }

  private removeCompanion({ figure, sleep }: CompanionArt) {
    this.removeFigure(figure);
    sleep.removeFromParent();
    sleep.material.dispose();
  }

  private removeVisitor({ figure, reaction }: VisitorArt) {
    this.removeFigure(figure);
    reaction.removeFromParent();
    reaction.material.dispose();
  }

  private removeChatter(mesh: ArtMesh) {
    mesh.removeFromParent();
    mesh.material.map?.dispose();
    mesh.material.dispose();
  }

  private groundDecal(parent: THREE.Object3D, lift: number, order: number, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, additive = false) {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uHeightMap: { value: this.terrain.heightMap }, uLift: { value: lift },
        uPad: { value: new THREE.Vector4(1, 1, 0, 0) }, uPadHeight: { value: 0 }, ...uniforms,
      },
      vertexShader: GROUND_VERTEX, fragmentShader, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(this.groundPatch(1, 1), material);
    mesh.renderOrder = order;
    mesh.visible = false;
    parent.add(mesh);
    return mesh;
  }

  private groundPatch(width: number, depth: number) {
    const key = width * (GRID + 1) + depth;
    let geometry = this.groundPatches.get(key);
    if (!geometry) {
      const stride = width + 1;
      const positions: number[] = [], indices: number[] = [];
      for (let z = 0; z <= depth; z++) for (let x = 0; x <= width; x++) {
        positions.push(x * .5, 0, z * .5);
        if (x < width && z < depth) {
          const i = z * stride + x;
          indices.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1);
        }
      }
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeBoundingSphere();
      // The vertex shader drapes the flat patch over elevations above and below its origin.
      geometry.boundingSphere!.radius += 2;
      this.groundPatches.set(key, geometry);
    }
    return geometry;
  }

  private placeGroundDecal(mesh: GroundMesh, minX: number, minZ: number, maxX: number, maxZ: number, outside = false) {
    const edge = (value: number) => outside ? value : clamp(value, 0, GRID);
    const x = edge(Math.floor(minX * 2)), z = edge(Math.floor(minZ * 2));
    const width = edge(Math.ceil(maxX * 2)) - x;
    const depth = edge(Math.ceil(maxZ * 2)) - z;
    mesh.visible = width > 0 && depth > 0;
    if (!mesh.visible) return;
    mesh.geometry = this.groundPatch(width, depth);
    mesh.position.set(x * .5, this.terrain.height(x * .5, z * .5), z * .5);
  }

  private makeGroundMark(art: StyleBSprite, lift: number, order: number) {
    return this.groundDecal(this.overlayRoot, lift, order, GROUND_MARK_FRAGMENT, {
      uMap: { value: art.texture }, uBounds: { value: new THREE.Vector4() }, uOpacity: { value: 1 },
    });
  }

  private placeGroundMark(mark: GroundMesh, art: StyleBSprite, x: number, z: number, width: number, opacity: number,
    outside = false, depth = width) {
    const left = x - width / 2, top = z - depth / 2;
    const uniforms = mark.material.uniforms;
    uniforms.uMap.value = art.texture;
    uniforms.uBounds.value.set(left, top, width, depth);
    uniforms.uOpacity.value = opacity;
    this.placeGroundDecal(mark, left, top, x + width / 2, z + depth / 2, outside);
  }

  private applyFoundation(mesh: GroundMesh, pad?: FoundationArt) {
    const { uPad, uPadHeight } = mesh.material.uniforms;
    if (pad) {
      uPad.value.copy(pad.bounds);
      uPadHeight.value = pad.height;
    } else {
      uPad.value.set(1, 1, 0, 0);
    }
  }

  private updateShadow(figure: Figure) {
    const { mesh, shadow, contact, art } = figure;
    if (!shadow) return;
    const uniforms = shadow.material.uniforms;
    const width = Math.abs(mesh.scale.x), height = mesh.scale.y;
    const right = this.projectedRight.set(1, 0, 0).applyQuaternion(mesh.quaternion);
    const up = this.projectedUp.set(0, 1, 0).applyQuaternion(mesh.quaternion);
    if (figure.billboard) {
      // Artwork faces the camera, but its ink silhouette casts as an upright object.
      for (const axis of [right, up]) {
        const vertical = axis.y / this.cameraUp.y;
        axis.addScaledVector(this.cameraUp, -vertical);
        axis.y = vertical;
      }
    }
    const ux = (right.x + right.y * this.projection.x) * width;
    const uz = (right.z + right.y * this.projection.y) * width;
    const vx = (up.x + up.y * this.projection.x) * height;
    const vz = (up.z + up.y * this.projection.y) * height;
    const { x, y, z } = mesh.position;
    const rise = y - this.terrain.height(x, z) - .037;
    const originX = x + rise * this.projection.x - ux * .5 - vx * art.pivotY;
    const originZ = z + rise * this.projection.y - uz * .5 - vz * art.pivotY;
    const determinant = ux * vz - uz * vx;
    const hasCast = Math.abs(determinant) > .004;
    uniforms.uFacing.value = Math.sign(mesh.scale.x);
    uniforms.uHasCast.value = hasCast;
    if (hasCast) {
      uniforms.uShadowUv.value.set(
        vz / determinant, -vx / determinant, (vx * originZ - vz * originX) / determinant,
        -uz / determinant, ux / determinant, (uz * originX - ux * originZ) / determinant,
        0, 0, 1,
      );
    }

    const foundation = contact === "foundation";
    const warehouse = contact === "warehouse";
    const shelter = contact === "shelter";
    const pier = contact === "pier";
    const contactX = figure.pad ? x : foundation ? x - .45 : warehouse ? x + .14 : pier ? x - .26 : x;
    const workshop = contact === "workshop";
    const wide = contact === "stand" || contact === "bench" || contact === "cart" || contact === "giant";
    const contactZ = figure.pad ? z : foundation ? z + .78 : warehouse ? z + .22 : pier ? z + .26 : shelter ? z + .35 : workshop ? z + .15 : z;
    const across = figure.pad ? (figure.pad.w + figure.pad.h) * .30 : contact === "tree" ? Math.min(.32, width * .29)
      : contact ? width * (pier ? .25 : workshop || wide ? .35 : .29) : 0;
    const along = figure.pad ? Math.min(figure.pad.w, figure.pad.h) * .52 : contact
      ? (foundation ? .91 : warehouse || workshop ? .68 : shelter ? .60
        : contact === "bench" ? .21 : contact === "giant" ? .52 : Math.min(contact === "tree" ? .24 : .44, width * .15 + .045))
      : 0;
    uniforms.uContact.value.set(contactX, contactZ, across, along);
    const reach = Math.hypot(across, along) * Math.SQRT1_2;
    const minX = hasCast ? originX + Math.min(0, ux) + Math.min(0, vx) : contactX;
    const minZ = hasCast ? originZ + Math.min(0, uz) + Math.min(0, vz) : contactZ;
    const maxX = hasCast ? originX + Math.max(0, ux) + Math.max(0, vx) : contactX;
    const maxZ = hasCast ? originZ + Math.max(0, uz) + Math.max(0, vz) : contactZ;
    if (!hasCast && !contact) {
      shadow.visible = false;
      return;
    }
    const padding = this.shadowLight.uPenumbra.value * Math.max(width, Math.hypot(vx, vz));
    let left = Math.min(minX - padding, contactX - reach), back = Math.min(minZ - padding, contactZ - reach);
    let rightEdge = Math.max(maxX + padding, contactX + reach), front = Math.max(maxZ + padding, contactZ + reach);
    if (foundation && !figure.pad) {
      const annexX = x + .40, annexZ = z - 1.30, annexWidth = width * .20, annexDepth = .64;
      uniforms.uAnnexContact.value.set(annexX, annexZ, annexWidth, annexDepth);
      const annexReach = Math.hypot(annexWidth, annexDepth) * Math.SQRT1_2;
      left = Math.min(left, annexX - annexReach);
      back = Math.min(back, annexZ - annexReach);
      rightEdge = Math.max(rightEdge, annexX + annexReach);
      front = Math.max(front, annexZ + annexReach);
    } else if (warehouse && !figure.pad) {
      const deckX = x + .48, deckZ = z + .43, deckWidth = width * .23, deckDepth = .34;
      uniforms.uAnnexContact.value.set(deckX, deckZ, deckWidth, deckDepth);
      const deckReach = Math.hypot(deckWidth, deckDepth) * Math.SQRT1_2;
      left = Math.min(left, deckX - deckReach);
      back = Math.min(back, deckZ - deckReach);
      rightEdge = Math.max(rightEdge, deckX + deckReach);
      front = Math.max(front, deckZ + deckReach);
    }
    this.placeGroundDecal(shadow, left, back, rightEdge, front);
  }

  private lightPool(parent: THREE.Object3D, x: number, z: number, width: number, depth: number, color: string, pad?: FoundationArt) {
    const pool = this.groundDecal(parent, .025, -2, SPILL_FRAGMENT, {
      uPool: { value: new THREE.Vector4(x, z, width, depth) },
      uIntensity: { value: 0 }, uWarm: { value: new THREE.Color(color) },
    }, true);
    const reach = Math.hypot(width, depth) * Math.SQRT1_2;
    this.placeGroundDecal(pool, x - reach, z - reach, x + reach, z + reach);
    this.applyFoundation(pool, pad);
    pool.visible = false;
    return pool;
  }

  private layFlat(mesh: ArtMesh, x: number, z: number, width: number, depth: number, height = .022, rotation = 0) {
    const y = this.terrain.height(x, z);
    mesh.position.set(x, y + height, z);
    mesh.rotation.set(-Math.PI / 2, 0, rotation);
    // Match the local slope where the decal meets the ground.
    const dx = this.terrain.height(x + .17, z) - this.terrain.height(x - .17, z);
    const dz = this.terrain.height(x, z + .17) - this.terrain.height(x, z - .17);
    mesh.rotateOnWorldAxis(this.slopeAxisZ, Math.atan2(dx, .34));
    mesh.rotateOnWorldAxis(this.slopeAxisX, -Math.atan2(dz, .34));
    mesh.scale.set(width, depth, 1);
    mesh.visible = true;
  }

  private placeFigure(figure: Figure, x: number, z: number, bob = 0, roll = 0, facing = 1, stretch = 1, size = 1) {
    const { mesh, art } = figure;
    const scale = figure.scale * size;
    mesh.position.set(x, this.terrain.height(x, z) + .037 + bob, z);
    mesh.quaternion.copy(this.camera.quaternion);
    mesh.rotateZ(roll);
    mesh.scale.set(art.pixelWidth * scale * facing, art.pixelHeight * scale * stretch, 1);
  }

  private placeBillboard(mesh: ArtMesh, x: number, y: number, z: number, width: number, height: number, roll = 0) {
    mesh.position.set(x, y, z);
    mesh.quaternion.copy(this.camera.quaternion);
    mesh.rotateZ(roll);
    mesh.scale.set(width, height, 1);
    mesh.visible = true;
  }


  private hedgeLinks(state: FarmState, x: number, z: number, pending?: ReadonlySet<number>) {
    return connectionMask((dx, dz) => {
      const tile = getTile(state, x + dx, z + dz);
      return Boolean(tile && (tile.structure?.type === "hedgerow" || pending?.has(tileIndex(tile.x, tile.z))));
    });
  }

  private ditchBlueprint(state: FarmState, x: number, z: number, pending: ReadonlySet<number>) {
    return this.atlas.ditchBlueprint(connectionMask((dx, dz) => {
      const tile = getTile(state, x + dx, z + dz);
      return Boolean(tile && (tile.hasDitch || ditchSource(tile) || pending.has(tileIndex(tile.x, tile.z))));
    }));
  }

  private tileSignature(state: FarmState, tile: FarmTile) {
    const { x, z, crop, structure, pest } = tile;
    const connections = isFence(tile) ? DIRECTIONS.map(([dx, dz]) => {
      const neighbor = getTile(state, x + dx, z + dz);
      if (!isFence(neighbor)) return "-";
      return neighbor?.structure?.type === "gate" ? "g" + gateAxis(state, x + dx, z + dz) : "f";
    }).join("") : "";
    const seasonal = structure?.type === "wild_tree" || crop?.id === "blueberry" || Boolean(crop && CROP_CATALOG[crop.id].isTree)
      || (!crop && !structure && (tile.ground === "grass" || tile.ground === "meadow_flower"));
    return [tile.ground, tile.elevation, tile.wildflower > .49, tile.grazed > .52, seasonal && (state.clock.season ?? "spring"),
      crop?.id, crop && growthStage(crop.growth), crop?.nibbled, crop?.variantSeed, crop?.isGiant,
      structure?.type, structure?.isPart, structure?.footprintW, structure?.footprintH, crop?.quality, crop?.cultivar, crop && crop.growth >= 1, structure?.type === "gate" ? structure.placedAt : null, structure?.damaged, structure?.variantSeed,
      structure?.type === "trough" && (structure.feedLevel ?? .5) < .25,
      structure?.type === "barn" && state.farmhouseTier, structure?.type === "farm_stand" && fairStand(state),
      structure?.type === "wild_tree" && wildTreeForm(structure.treeAge, structure.treeDead),
      structure?.type === "hedgerow" && this.hedgeLinks(state, x, z), structure?.overgrown,
      tile.ground === "water" && Boolean(tile.fish), connections, pest?.type,
      tile.onFire === true, tile.flooded === true ? floodedBank(state, tile) : ""].join("/");
  }

  private makeRail(parent: THREE.Group, x: number, z: number, dx: number, dz: number, broken: boolean) {
    const art = this.atlas.rails(false, broken);
    const figure = this.makeFigure(art, 1, parent, true, null, false);
    const { mesh } = figure;
    const start = this.terrain.height(x, z);
    const end = this.terrain.height(x + dx, z + dz);
    const distance = Math.hypot(dx, dz);
    mesh.position.set(x + dx / 2, (start + end) / 2 + .024, z + dz / 2);
    mesh.rotation.set(0, -Math.atan2(dz, dx), 0);
    mesh.rotateZ(Math.atan2(end - start, distance));
    mesh.scale.set(distance * 1.045, .70, 1);
    return figure;
  }

  private poseGate(gate: GateArt, amount: number) {
    const { leaf, hingeX, hingeY, hingeZ, rise } = gate;
    const heading = gate.heading + amount * GATE_SWING;
    const { mesh } = leaf;
    // The center traces a half-span arc and the height difference between the ends stays fixed.
    mesh.position.set(hingeX + Math.cos(heading) * GATE_SPAN / 2, hingeY + rise / 2,
      hingeZ + Math.sin(heading) * GATE_SPAN / 2);
    mesh.rotation.set(0, -heading, 0);
    mesh.rotateZ(Math.atan2(rise, GATE_SPAN));
    this.updateShadow(leaf);
  }

  private drawFence(state: FarmState, tile: FarmTile, group: THREE.Group, figures: Figure[]) {
    const structure = tile.structure;
    if (!structure) return;
    const x = tile.x + .5, z = tile.z + .5;
    const damaged = Boolean(structure.damaged);
    const post = this.atlas.structure(structure.type, damaged);
    if (structure.type === "gate") {
      const axis = gateAxis(state, tile.x, tile.z);
      const dx = axis === 0 ? 1 : 0, dz = 1 - dx;
      const hx = x - dx * GATE_SPAN / 2, hz = z - dz * GATE_SPAN / 2;
      const lx = hx + dx * GATE_SPAN, lz = hz + dz * GATE_SPAN;
      for (const [px, pz] of [[hx, hz], [lx, lz]]) {
        const figure = this.makeFigure(post, .014, group, true);
        this.placeFigure(figure, px, pz);
        figures.push(figure);
      }
      const leaf = this.makeFigure(this.atlas.rails(true, damaged), 1, group, true, null, false);
      const ground = this.terrain.height(hx, hz);
      const rise = this.terrain.height(lx, lz) - ground;
      // The painted leaf spans x = -47..47 with two pixels of transparent padding at each end.
      leaf.mesh.scale.set(Math.hypot(GATE_SPAN, rise) * leaf.art.pixelWidth / 94, .70, 1);
      const gate = { leaf, hingeX: hx, hingeY: ground + .037, hingeZ: hz, heading: axis * Math.PI / 2, rise, placedAt: structure.placedAt };
      const index = tileIndex(tile.x, tile.z);
      const amount = this.gateAngles.get(index) ?? Number(Boolean(structure.isOpen));
      this.gateAngles.set(index, amount);
      this.poseGate(gate, amount);
      figures.push(leaf);
      return gate;
    }
    const figure = this.makeFigure(post, .014, group, true);
    this.placeFigure(figure, x, z, 0, damaged ? -.21 : 0);
    figures.push(figure);
    for (const [dx, dz] of DIRECTIONS) {
      const neighbor = getTile(state, tile.x + dx, tile.z + dz);
      if (!isFence(neighbor)) continue;
      if (neighbor?.structure?.type === "gate" && gateAxis(state, neighbor.x, neighbor.z) !== (dx ? 0 : 1)) continue;
      figures.push(this.makeRail(group, x, z, dx * .5, dz * .5, damaged));
    }
  }

  private foundationHeight(x: number, z: number, w: number, h: number, pier: boolean) {
    let top = -Infinity;
    for (let dz = 0; dz <= h; dz += .5) {
      for (let dx = 0; dx <= w; dx += .5) top = Math.max(top, this.terrain.height(x + dx, z + dz));
    }
    return top + (pier ? .20 : .10);
  }

  private foundation(parent: THREE.Group, materials: THREE.Material[], x: number, z: number,
    w: number, h: number, type: StructureType) {
    const timber = h === 1;
    const pier = type === "fishing_booth";
    const inset = .026;
    const floor = (px: number, pz: number) => this.terrain.height(x + px, z + pz);
    const top = this.foundationHeight(x, z, w, h, pier);
    const positions: number[] = [], colors: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], tint: string, variation = 1) => {
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
      const color = new THREE.Color(tint).multiplyScalar(variation);
      for (let i = 0; i < 6; i++) colors.push(color.r, color.g, color.b);
    };
    const horizontal = (x0: number, z0: number, x1: number, z1: number, y: number, tint: string, variation = 1) =>
      quad([x0,y,z0], [x1,y,z0], [x1,y,z1], [x0,y,z1], tint, variation);
    const rand = seededInk(tileIndex(x, z) + 539);
    horizontal(inset, inset, w - inset, h - inset, -.01, P.base);
    const rows = timber ? 7 : h * 5, columns = timber ? 2 : w * 4;
    for (let row = 0; row < rows; row++) {
      const z0 = lerp(inset, h - inset, row / rows), z1 = lerp(inset, h - inset, (row + 1) / rows);
      const edge = (i: number) => lerp(inset, w - inset, clamp((i + (row % 2 ? .35 : 0)) / columns, 0, 1));
      for (let col = -1; col < columns; col++) {
        const x0 = edge(col), x1 = edge(col + 1);
        if (x1 - x0 < .025) continue;
        horizontal(x0 + .008, z0 + .007, x1 - .008, z1 - .007, 0,
          timber ? P.woodLight : P.stone, .82 + rand() * .28);
        if (rand() < .55) horizontal(x0 + .019, z0 + .019, x1 - .02, z0 + .028, .001, P.paper, .69);
      }
    }
    const wall = (ax: number, az: number, bx: number, bz: number, tint: string) => {
      const lowA = pier ? -.075 : floor(ax, az) - top - .022;
      const lowB = pier ? -.075 : floor(bx, bz) - top - .022;
      quad([ax,-.01,az], [bx,-.01,bz], [bx,lowB,bz], [ax,lowA,az], tint, .86 + rand() * .18);
    };
    for (let edge = 0; edge < 2; edge++) {
      const sideZ = edge ? h - inset : inset, sideX = edge ? w - inset : inset;
      for (let i = 0; i < w * 5; i++) {
        const a = lerp(inset, w - inset, i / (w * 5)), b = lerp(inset, w - inset, (i + 1) / (w * 5));
        wall(a, sideZ, b, sideZ, i % 2 ? P.base : P.woodDark);
      }
      for (let i = 0; i < h * 5; i++) {
        const a = lerp(inset, h - inset, i / (h * 5)), b = lerp(inset, h - inset, (i + 1) / (h * 5));
        wall(sideX, a, sideX, b, i % 2 ? P.base : P.woodDark);
      }
    }
    if (pier) {
      for (const px of [.13, w - .13]) for (const pz of [.12, h - .12]) {
        const bottom = floor(px, pz) - top - .025;
        quad([px-.065,-.065,pz+.06], [px+.065,-.065,pz+.06],
          [px+.065,bottom,pz+.06], [px-.065,bottom,pz+.06], P.wood);
        quad([px+.065,-.065,pz-.06], [px+.065,-.065,pz+.06],
          [px+.065,bottom,pz+.06], [px+.065,bottom,pz-.06], P.woodDark);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, top, z);
    mesh.userData = { foundation: true, buildingAnchor: { x, z } };
    parent.add(mesh);
    materials.push(material);
    return { w, h, height: top, bounds: new THREE.Vector4(x, z, x + w, z + h), material };
  }

  private drawTile(state: FarmState, tile: FarmTile, key: string): TileArt {
    const group = new THREE.Group(), animated: AnimatedFigure[] = [], figures: Figure[] = [];
    const materials: THREE.Material[] = [];
    const { crop, fish, structure, pest } = tile;
    const season = state.clock.season ?? "spring";
    const x = tile.x + .5, z = tile.z + .5;
    const rand = seededInk(state.seed + tileIndex(tile.x, tile.z) * 8819);
    const phase = rand() * TAU;
    const add = (art: StyleBSprite, scale: number, shadow: boolean, px = x, pz = z, rise = 0, contact: Figure["contact"] = "base") => {
      const figure = this.makeFigure(art, scale, group, shadow, contact);
      this.placeFigure(figure, px, pz, rise);
      if (figure.shadow) figures.push(figure);
      return figure;
    };
    const addEffect = (art: StyleBSprite, order: number, isolated = false) => {
      const mesh = this.effect(art, group);
      mesh.renderOrder = order;
      if (isolated) {
        mesh.material = mesh.material.clone();
        materials.push(mesh.material);
      }
      return mesh;
    };
    let weather: TileArt["weather"];
    if (tile.flooded || tile.onFire) {
      weather = { x, z, phase };
      if (tile.flooded && tile.ground !== "water") {
        const bank = floodedBank(state, tile);
        const [dx, dz] = DIRECTIONS[bank] ?? [0, 0];
        const pool = addEffect(this.atlas.decoration("flood_pool", bank < 0 ? Math.floor(phase) % 4 : 0), -2);
        const shimmer = addEffect(this.atlas.decoration("fish_shimmer"), -1, true);
        weather.flood = { pool, shimmer, bank: bank >= 0, heading: bank >= 0 ? Math.atan2(dz, dx) : 0 };
        const width = bank >= 0 ? 1.31 : 1.06;
        this.layFlat(pool, x + dx * .12, z + dz * .12, width, .94, .04, -weather.flood.heading);
      }
      if (tile.onFire) {
        weather.fire = {
          flame: addEffect(this.atlas.decoration("brush_flame", Math.floor(phase) % 2), 1, true),
          smoke: addEffect(this.atlas.decoration("brush_smoke"), 2, true),
          embers: addEffect(this.atlas.decoration("brush_embers"), 2, true),
        };
      }
    }
    if (structure?.isPart === true) {
      if (group.children.length) this.figureRoot.add(group);
      return { key, group, animated, figures, materials, weather };
    }
    let pond: PondArt | undefined;
    let gate: GateArt | undefined;
    let pad: FoundationArt | undefined;
    if (tile.ground === "water" && fish) {
      pond = {
        swimmer: addEffect(this.atlas.fish(fish.species), 0, true),
        shimmer: addEffect(this.atlas.decoration("fish_shimmer"), 1, true),
        feed: Array.from({ length: 2 }, () => addEffect(this.atlas.decoration("feed_ripple"), 1)),
      };
    }
    if (crop) {
      const giant = crop.isGiant === true;
      const stage = giant ? 3 : growthStage(crop.growth);
      const tree = CROP_CATALOG[crop.id].isTree === true;
      const cultivar = crop.growth >= 1 ? crop.cultivar : undefined;
      const art = this.atlas.crop(crop.id, stage, tileVariant(crop.variantSeed), season, cultivar, giant);
      const scale = (tree ? (stage === 2 ? .0165 : .020) : crop.id === "wheat" ? .0192 : .021)
        * (giant ? (crop.id === "honeydew" ? 1.23 : 1.72) : crop.nibbled ? .87 : 1);
      const figure = add(art, scale, stage >= 2 || (tree && stage === 1), x, z, 0, giant ? "giant" : tree ? "tree" : "base");
      const detail = giant ? addEffect(this.atlas.decoration("machine_sparkle"), 2, true) : undefined;
      animated.push({ figure, type: giant ? "giant" : "foliage", x, z, phase, detail });
      if (cultivar) {
        const glint = addEffect(this.atlas.cropGlint("heirloom"), 2, true);
        glint.material.color.set(CULTIVAR_CATALOG[cultivar].tintHex);
        glint.material.blending = THREE.AdditiveBlending;
        animated.push({ figure, type: "cultivar", x, z, phase, detail: glint });
      } else if (crop.growth >= 1 && (crop.quality === "fine" || crop.quality === "heirloom")) {
        const quality = crop.quality;
        const glint = addEffect(this.atlas.cropGlint(quality), 2, true);
        animated.push({ figure, type: quality, x, z, phase, detail: glint });
      }
    }
    if (structure) {
      if (isFence(tile)) {
        gate = this.drawFence(state, tile, group, figures);
      } else {
        const type = structure.type;
        const { w, h } = placedFootprint(structure);
        const x = tile.x + w / 2, z = tile.z + h / 2;
        const scale = buildingScale(type, w, h);
        if (w * h > 1) pad = this.foundation(group, materials, tile.x, tile.z, w, h, type);
        const rise = pad ? pad.height - this.terrain.height(x, z) : 0;
        const lowFeed = type === "trough" && (structure.feedLevel ?? .5) < .25;
        const contact = type === "barn" ? "foundation" : type === "warehouse" ? "warehouse"
          : type === "coop" ? "shelter" : type === "fishing_booth" ? "pier" : isWorkshop(type) ? "workshop"
            : type === "farm_stand" ? "stand" : type === "bench" ? "bench" : type === "wild_tree" ? "tree" : "base";
        const treeForm = type === "wild_tree" ? wildTreeForm(structure.treeAge, structure.treeDead) : undefined;
        const figure = add(this.atlas.structure(type, false, lowFeed, season, {
          farmhouseTier: state.farmhouseTier, fair: type === "farm_stand" && fairStand(state),
          hedgeLinks: type === "hedgerow" ? this.hedgeLinks(state, tile.x, tile.z) : 0,
          overgrown: structure.overgrown,
          treeForm, treeVariant: tileVariant(structure.variantSeed),
        }), scale * (type === "wild_tree" ? .86 + rand() * .23 : 1),
          true, x, z, rise, contact);
        if (BUILDING_SCALE[type]) {
          figure.mesh.userData.buildingAnchor = { x: tile.x, z: tile.z };
          if (pad) {
            figure.pad = pad;
            if (figure.shadow) this.applyFoundation(figure.shadow, pad);
          }
        }
        if (type === "wild_tree" && treeForm !== "stump") animated.push({ figure, type: "foliage", x, z, phase });
        if (type === "windmill") {
          const rotor = this.makeFigure(this.atlas.decoration("windmill_sails"), 1, group, true, null);
          if (pad && rotor.shadow) this.applyFoundation(rotor.shadow, pad);
          figures.push(rotor);
          const droplets = Array.from({ length: 4 }, () => addEffect(this.atlas.decoration("flour_dust"), 3, true));
          animated.push({ figure, type, x, z, phase, rotor, angle: phase, droplets });
        }
        if (type === "water_tower") {
          const droplets = Array.from({ length: 5 }, () => {
            const drop = addEffect(this.atlas.decoration("mist"), 3, true);
            drop.material.color.set(P.pond);
            drop.visible = false;
            return drop;
          });
          animated.push({ figure, type, x, z, phase, droplets });
        }
        if (type === "lantern" || type === "warehouse") {
          const detail = addEffect(this.atlas.lanternLights(type), 2, true);
          detail.material.blending = THREE.AdditiveBlending;
          const spill = type === "warehouse"
            ? this.lightPool(group, x + w * .26, z + h * .41, w * .97, h * .76, "#ffc078", pad)
            : this.lightPool(group, x + .23, z + .15, 1.86, 1.58, "#edb66d");
          materials.push(spill.material);
          animated.push({ figure, type, x, z, phase, detail, spill });
        }
        if (type === "scarecrow" || type === "ladybug_box" || type === "owl_perch") {
          const detail = addEffect(this.atlas.decoration("machine_sparkle"), 2, true);
          const spill = this.lightPool(group, x, z, .85, .76, "#edbb70");
          materials.push(spill.material);
          animated.push({ figure, type: "eco", x, z, phase, detail, spill });
        }
        if (type === "coop" || type === "fishing_booth") {
          const detail = addEffect(this.atlas.shelterLights(type), 2, true);
          detail.material.blending = THREE.AdditiveBlending;
          const coop = type === "coop";
          const spill = coop
            ? this.lightPool(group, x, z, w * .83, h * .77, "#ffc078", pad)
            : this.lightPool(group, x, z, w * .79, h * .80, "#f6b960", pad);
          materials.push(spill.material);
          const shimmer = coop ? undefined : addEffect(this.atlas.decoration("machine_sparkle"), 3, true);
          if (shimmer) shimmer.material.blending = THREE.AdditiveBlending;
          animated.push({ figure, type, x, z, phase, detail, spill, shimmer });
        }
        if (type === "barn") {
          const detail = this.effect(this.atlas.farmhouseLights(state.farmhouseTier ?? 1), group);
          detail.material.blending = THREE.AdditiveBlending;
          detail.renderOrder = 2;
          const spill = this.lightPool(group, x, z, w * .92, h * .82, "#ffc078", pad);
          const droplets = Array.from({ length: 9 }, () => {
            const smoke = this.effect(this.atlas.decoration("hearth_smoke"), group);
            smoke.material = smoke.material.clone();
            smoke.renderOrder = 3;
            materials.push(smoke.material);
            return smoke;
          });
          materials.push(spill.material);
          animated.push({ figure, type: "farmhouse", x, z, phase, detail, droplets, spill });
        }
        if (isWorkshop(type) || type === "farm_stand") {
          const workshop = isWorkshop(type);
          const output = workshop ? addEffect(this.atlas.workshopOutput(type), 3, true) : undefined;
          const droplets = workshop ? Array.from({ length: 6 }, () =>
            addEffect(this.atlas.decoration(type === "smokehouse" ? "hearth_smoke" : "workshop_steam"), 3, true)) : undefined;
          const detail = addEffect(this.atlas.workshopLights(type), 2, true);
          detail.material.blending = THREE.AdditiveBlending;
          const stand = type === "farm_stand", smokehouse = type === "smokehouse";
          const spill = this.lightPool(group, x + w * (stand || smokehouse ? .27 : -.13), z + h * .44,
            w * (smokehouse ? .62 : stand ? 1.02 : .92), Math.max(1.15, h * .84), "#f2b873", pad);
          materials.push(spill.material);
          animated.push({ figure, type, x, z, phase, detail, spill, output, droplets });
        }
        if (type === "greenhouse") {
          const detail = addEffect(this.atlas.greenhouseLights(), 2, true);
          detail.material.blending = THREE.AdditiveBlending;
          const spill = this.lightPool(group, x, z, w * 1.12, h * .98, "#ffc078", pad);
          materials.push(spill.material);
          animated.push({ figure, type, x, z, phase, detail, spill });
        }
        if (type === "beehive" || type === "compost_bin") {
          const hive = type === "beehive";
          const detail = hive ? addEffect(this.atlas.ecologyProp("honey_drop"), 3, true) : undefined;
          const droplets = Array.from({ length: 3 }, () =>
            addEffect(this.atlas.decoration(hive ? "bee" : "workshop_steam"), 3, !hive));
          animated.push({ figure, type, x, z, phase, detail, droplets });
        }
        if (type === "sprinkler") {
          const rotor = this.makeFigure(this.atlas.decoration("sprinkler_arm"), 1, group, true, null);
          figures.push(rotor);
          const droplets = Array.from({ length: 24 }, () => addEffect(this.atlas.decoration("mist"), 2));
          animated.push({ figure, type, x, z, phase, rotor, angle: phase, droplets });
        }
      }
    }
    if (!crop && !structure && tile.grazed <= .52 && (tile.ground === "grass" || tile.ground === "meadow_flower")) {
      const cover = MEADOW_COVER[season];
      const flowers = cover.flowers > 0 && (tile.ground === "meadow_flower" || tile.wildflower > .49);
      if (rand() < (flowers ? cover.flowers : cover.grass)) {
        const px = x + (rand() - .5) * .63, pz = z + (rand() - .5) * .63;
        const figure = add(this.atlas.decoration(flowers ? "wildflowers" : "grass", Math.floor(rand() * 3), season),
          (.012 + rand() * .005) * cover.spriteScale, false, px, pz);
        if (season !== "winter") animated.push({ figure, type: "foliage", x: px, z: pz, phase });
      }
    }
    if (pest) {
      const figure = add(this.atlas.pest(pest.type), pest.type === "crow" ? .0165 : .015, false, x + .21, z + .19, crop ? .27 : .045);
      if (pest.type === "crow") animated.push({ figure, type: "crow", x: x + .21, z: z + .19, phase });
    }
    if (group.children.length) this.figureRoot.add(group);
    for (const { shadow } of figures) if (shadow) materials.push(shadow.material);
    return { key, group, animated, figures, materials, pond, gate, pad, weather };
  }

  private removeTile({ group, materials }: TileArt) {
    group.removeFromParent();
    for (const child of group.children) {
      if (child instanceof THREE.Mesh && child.userData.foundation) child.geometry.dispose();
    }
    for (const material of materials) material.dispose();
  }

  private syncWorld(state: FarmState) {
    const identity = state.id + "/" + state.seed;
    const newFarm = this.worldKey !== identity;
    if (newFarm) {
      this.worldKey = identity;
      this.hoverPick = null;
      for (const tile of this.tileArt.values()) this.removeTile(tile);
      this.tileArt.clear();
      this.gateAngles.clear();
      for (const farmer of this.farmers.values()) this.removeFarmer(farmer);
      this.farmers.clear();
      for (const companion of this.companionArt.values()) this.removeCompanion(companion);
      this.companionArt.clear();
      for (const visitor of this.visitors.values()) this.removeVisitor(visitor);
      this.visitors.clear();
      if (this.merchant) {
        this.removeFigure(this.merchant);
        this.merchant = null;
      }
      this.beeKey = "";
      this.clearEcologyActors();
      for (const type of VISUAL_EVENTS) this.eventAmount[type] = 0;
      this.rainAmount = this.stormAmount = this.fogAmount = this.blizzardAmount = 0;
      this.floodAmount = this.warmHazeAmount = this.rainbowAmount = 0;
      this.previousTiles.clear();
      this.penKey = "";
    }
    const reshaped = this.terrain.update(state, this.mapLens);
    this.basketRoutes.sync(state, this.mapLens === "logistics", (x, z) => this.terrain.height(x, z));
    this.penOccupancy = state.animals.length ? buildPenOccupancy(state) : undefined;
    const present = new Set<number>();
    let rippleIndex = 0, pondCount = 0;
    this.soilTiles.length = this.waterTiles.length = 0;
    for (const tile of state.tiles) {
      const index = tileIndex(tile.x, tile.z);
      present.add(index);
      const key = this.tileSignature(state, tile);
      const existing = this.tileArt.get(index);
      if (reshaped || existing?.key !== key) {
        if (tile.structure?.type !== "gate" || existing?.gate?.placedAt !== tile.structure.placedAt) this.gateAngles.delete(index);
        if (existing) this.removeTile(existing);
        this.tileArt.set(index, this.drawTile(state, tile, key));
      }
      if (tile.ground === "soil") this.soilTiles.push(tile);
      if (tile.ground === "water") this.waterTiles.push(tile);
      const narrow = Boolean(tile.hasDitch && tile.ditchWet && !tile.ditchClogged);
      const pond = !narrow && tile.ground === "water" && !tile.fish && (tile.x + 2 * tile.z) % 5 === 0 && pondCount < 80;
      if (narrow || pond) {
        if (pond) pondCount++;
        const arm = narrow && tile.ground === "path" ? DIRECTIONS.find(([dx, dz]) => {
          const neighbor = getTile(state, tile.x + dx, tile.z + dz);
          return neighbor?.hasDitch || ditchSource(neighbor);
        }) : undefined;
        const x = tile.x + (narrow ? .5 + (arm?.[0] ?? 0) * .26 : .38 + .24 * ((index * .418) % 1));
        const z = tile.z + (narrow ? .5 + (arm?.[1] ?? 0) * .26 : .39 + .22 * ((index * .659) % 1));
        let entry = this.pondRipples[rippleIndex];
        if (!entry) {
          const art = this.atlas.decoration(narrow ? "ripple" : "pond_surface");
          entry = { x, z, mesh: this.effect(art, this.overlayRoot), phase: index * .387, narrow };
          if (!narrow) entry.mesh.material = entry.mesh.material.clone();
          this.pondRipples.push(entry);
        } else if (entry.narrow !== narrow) {
          if (!entry.narrow) entry.mesh.material.dispose();
          const material = this.effectMaterial(this.atlas.decoration(narrow ? "ripple" : "pond_surface"));
          entry.mesh.material = narrow ? material : material.clone();
        }
        entry.x = x;
        entry.z = z;
        entry.phase = index * .387;
        entry.narrow = narrow;
        rippleIndex++;
      }
    }
    for (const index of this.previousTiles) {
      if (present.has(index)) continue;
      const tile = this.tileArt.get(index);
      if (tile) this.removeTile(tile);
      this.tileArt.delete(index);
      this.gateAngles.delete(index);
    }
    this.previousTiles = present;
    while (this.pondRipples.length > rippleIndex) {
      const entry = this.pondRipples.pop()!;
      entry.mesh.removeFromParent();
      if (!entry.narrow) entry.mesh.material.dispose();
    }

    const penKey = state.tiles.flatMap(tile => tile.enclosureId == null ? [] : [tileIndex(tile.x, tile.z)]).join(",");
    if (reshaped || penKey !== this.penKey) {
      this.penKey = penKey;
      this.drawPasture(state);
    }
    this.syncBeeRoutes(state);
    if (newFarm || reshaped) this.syncFrostHollows(state);
  }

  private syncBeeRoutes(state: FarmState) {
    const season = state.clock.season ?? "spring";
    if (season === "winter") {
      this.beeRoutes = [];
      this.beeKey = "";
      return;
    }
    const blooms: { tile: FarmTile; height: number }[] = [];
    const wildflowers: typeof blooms = [];
    const targets: typeof blooms = [];
    const unlocked = new Set(state.unlockedParcels);
    for (const tile of state.tiles) {
      if (!unlocked.has(tile.parcelId)) continue;
      const { crop } = tile;
      if (crop && (crop.id === "sunflower" || crop.id === "lavender") && growthStage(crop.growth) >= 2) {
        blooms.push({ tile, height: crop.id === "lavender" ? .75 : .93 });
      }
      else if (!crop && !tile.structure && (tile.wildflower > .49 || tile.ground === "meadow_flower") && tile.grazed <= .52) {
        wildflowers.push({ tile, height: .28 });
      }
      if (crop && CROP_CATALOG[crop.id].isTree && growthStage(crop.growth) >= 2) targets.push({ tile, height: 1.82 });
      else if (crop?.pollinated && crop.growth >= .23) targets.push({ tile, height: crop.isGiant ? .83 : .52 });
    }
    blooms.push(...wildflowers);
    const key = [blooms, targets].map(group => group.map(({ tile, height }) => `${tile.x},${tile.z},${height}`).join("/")).join("|");
    if (key === this.beeKey) return;
    this.beeKey = key;
    this.beeRoutes = [];
    for (const { tile: bloom, height: bloomHeight } of blooms) {
      let match: (typeof targets)[number] | undefined;
      let closest = 6.25 ** 2;
      for (const target of targets) {
        if (target.tile === bloom) continue;
        const distance = (target.tile.x - bloom.x) ** 2 + (target.tile.z - bloom.z) ** 2;
        if (distance >= closest) continue;
        match = target;
        closest = distance;
      }
      if (match) {
        const phase = seededInk(state.seed + tileIndex(bloom.x, bloom.z) * 11831)() * TAU;
        this.beeRoutes.push({ bloom, target: match.tile, bloomHeight, targetHeight: match.height, phase });
        if (this.beeRoutes.length >= MAX_BEES) break;
      }
    }
  }

  private syncFrostHollows(state: FarmState) {
    const rand = seededInk(state.seed + 418);
    const patches = state.tiles
      .filter(tile => tile.ground !== "water" && !tile.structure
        && tile.x > 1 && tile.x < WORLD_SIZE - 2 && tile.z > 1 && tile.z < WORLD_SIZE - 2
        && (tile.x + 2 * tile.z) % 5 === 0)
      .map(tile => ({
        tile,
        score: tile.elevation + rand() * .18 - .5 * DIRECTIONS.reduce(
          (slope, [dx, dz]) => slope + Math.max(0, (getTile(state, tile.x + dx, tile.z + dz)?.elevation ?? tile.elevation) - tile.elevation), 0),
      }))
      .sort((a, b) => a.score - b.score);
    let count = 0;
    for (const { tile } of patches) {
      if (this.frostPatches.slice(0, count).some(other => Math.hypot(other.tile.x - tile.x, other.tile.z - tile.z) < 3)) continue;
      const patch = this.frostPatches[count] ?? { mesh: this.effect(this.atlas.decoration("frost_haze"), this.figureRoot), tile };
      patch.tile = tile;
      this.frostPatches[count] = patch;
      if (++count >= 18) break;
    }
    while (this.frostPatches.length > count) this.frostPatches.pop()?.mesh.removeFromParent();
  }

  private drawPasture(state: FarmState) {
    const positions: number[] = [];
    const vertex = (x: number, z: number) => positions.push(x, this.terrain.height(x, z) + .021, z);
    for (const tile of state.tiles) {
      if (tile.enclosureId == null) continue;
      for (let dz = 0; dz <= .5; dz += .5) for (let dx = 0; dx <= .5; dx += .5) {
        const x = tile.x + dx, z = tile.z + dz;
        vertex(x, z); vertex(x, z + .5); vertex(x + .5, z);
        vertex(x + .5, z); vertex(x, z + .5); vertex(x + .5, z + .5);
      }
    }
    this.penTint.geometry.dispose();
    this.penTint.geometry = new THREE.BufferGeometry();
    this.penTint.geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  }

  private animateTileWeather(weather: NonNullable<TileArt["weather"]>, t: number, wind: number, [dx, dz]: readonly [number, number]) {
    const { x, z, phase, flood, fire } = weather;
    if (flood) {
      const wave = .5 + .5 * Math.sin(t * 2.1 + phase);
      const width = (flood.bank ? .66 : .43) + wave * .12;
      const edge = flood.bank ? .15 : 0;
      this.layFlat(flood.shimmer, x + Math.cos(flood.heading) * edge, z + Math.sin(flood.heading) * edge,
        width, width * .58, .054, -flood.heading + phase * .14);
      flood.shimmer.material.opacity = (.22 + wave * .28) * (1 - this.nightAmount * .37);
    }
    if (fire) {
      const y = this.terrain.height(x, z);
      const flicker = this.reducedMotion ? .5 : .5 + .5 * Math.sin(t * 9.8 + phase) * Math.cos(t * 4.8 + phase);
      const age = this.reducedMotion ? .45 : (t * .56 + phase / TAU) % 1;
      const drift = age * (.22 + wind * .53);
      this.placeBillboard(fire.flame, x, y + .25, z, .70 + flicker * .045, .65 + flicker * .11, flicker * .12 - .06);
      fire.flame.material.opacity = .77 + flicker * .18;
      this.placeBillboard(fire.smoke, x + dx * drift, y + .42 + age * .78, z + dz * drift,
        .59 + age * .86, .45 + age * .46, -.13 + age * .29);
      fire.smoke.material.opacity = Math.sin(age * Math.PI) * (.52 - this.nightAmount * .13);
      fire.embers.visible = !this.reducedMotion;
      if (fire.embers.visible) {
        this.placeBillboard(fire.embers, x + dx * drift * .35, y + .28 + age * .41,
          z + dz * drift * .35, .58 + age * .17, .56);
        fire.embers.material.opacity = .61 * Math.sin(age * Math.PI);
      }
    }
  }

  private animateTiles(state: FarmState, t: number, dt: number) {
    const wind = clamp(state.clock.windStrength, 0, 1);
    const windVector = WIND_VECTOR[state.clock.windDirection ?? "E"];
    const winter = state.clock.season === "winter";
    const now = Date.now();
    const motion = this.reducedMotion ? .35 : 1;
    const crew = state.farmers?.length ? state.farmers : [state.player];
    const tractorOut = state.player.ridingTractor || crew.some(farmer => farmer.ridingTractor);
    for (const [index, { animated, figures, pond, gate, weather }] of this.tileArt) {
      const tile = state.tiles[index];
      if (weather) this.animateTileWeather(weather, t, wind, windVector);
      const structure = tile?.structure;
      const active = (structure?.activeUntil ?? 0) > now;
      const gateIsCurrent = gate && structure?.type === "gate" && structure.placedAt === gate.placedAt;
      if (gateIsCurrent) {
        const passing = (structure.passingOpenUntil ?? 0) > now || crew.some(farmer => {
          const dx = farmer.x - (tile.x + .5);
          const dz = farmer.z - (tile.z + .5);
          return (farmer.moving && dx * dx + dz * dz <= 1.15 ** 2)
            || (Math.floor(farmer.x) === tile.x && Math.floor(farmer.z) === tile.z);
        });
        const target = structure.isOpen ? 1 : passing ? (structure.passingSwingDir ?? 1) : 0;
        const eased = damp(this.gateAngles.get(index) ?? 0, target, target ? 14 : 6.5, dt);
        const amount = Math.abs(eased - target) < .002 ? target : eased;
        this.gateAngles.set(index, amount);
        this.poseGate(gate, amount);
      }
      if (pond) {
        const fish = tile?.ground === "water" ? tile.fish : null;
        if (fish) {
          const swim = this.swimFish(state, index, tile.x, tile.z, fish, t, dt);
          this.animateFish(pond, swim.x, swim.z, fish, t, swim.heading);
        } else {
          this.fishSwims.delete(index);
          for (const mesh of [pond.swimmer, pond.shimmer, ...pond.feed]) mesh.visible = false;
        }
      }
      for (const entry of animated) {
        const { figure, type, x, z, phase, detail, rotor, droplets, spill, output } = entry;
        if ((type === "fine" || type === "heirloom" || type === "cultivar") && detail) {
          const heirloom = type !== "fine";
          const pulse = this.reducedMotion ? .65 : .55 + .45 * Math.sin(t * 2.8 + phase);
          const size = heirloom ? .72 : .38;
          detail.position.copy(figure.mesh.position)
            .addScaledVector(this.cameraRight, heirloom ? .10 : .21)
            .addScaledVector(this.cameraUp, figure.mesh.scale.y * .68)
            .addScaledVector(this.cameraToward, .10);
          detail.quaternion.copy(this.camera.quaternion);
          detail.scale.set(size, size, 1);
          detail.material.opacity = type === "cultivar" ? .22 + .46 * pulse : .45 + .48 * pulse;
          detail.visible = true;
        } else if (type === "foliage" || type === "giant") {
          const lean = Math.sin(t * (1.15 + wind) + x * .39 + z * .16 + phase * .44)
            * (.009 + wind * .055) * (type === "giant" ? .32 : 1);
          figure.mesh.quaternion.copy(this.camera.quaternion);
          figure.mesh.rotateZ(lean);
          if (detail) {
            const pulse = .5 + .5 * Math.sin(t * 2.1 + phase);
            const size = .30 + pulse * .22;
            detail.position.copy(figure.mesh.position)
              .addScaledVector(this.cameraRight, .57 + .08 * pulse)
              .addScaledVector(this.cameraUp, figure.mesh.scale.y * .46 + .12 * pulse)
              .addScaledVector(this.cameraToward, .06);
            detail.quaternion.copy(this.camera.quaternion);
            detail.scale.set(size, size, 1);
            detail.material.opacity = (.14 + .66 * pulse ** 2) * (1 - this.rainAmount * .42);
            detail.visible = true;
          }
        } else if (type === "water_tower" && droplets) {
          const [outletX, outletY] = WATER_TOWER_OUTLET;
          for (const [i, drop] of droplets.entries()) {
            drop.visible = active;
            if (!active) continue;
            const age = (t * motion * 1.34 + i / droplets.length + phase) % 1;
            const size = .074 + age * .085;
            drop.position.copy(figure.mesh.position)
              .addScaledVector(this.cameraRight, outletX * figure.scale + age * (.11 + wind * .13))
              .addScaledVector(this.cameraUp, -outletY * figure.scale - .48 * age ** 2)
              .addScaledVector(this.cameraToward, .08);
            drop.quaternion.copy(this.camera.quaternion);
            drop.scale.set(size, size * (1.22 - .48 * age), 1);
            drop.material.opacity = Math.sin(age * Math.PI) * (.76 - .22 * age);
          }
        } else if (type === "windmill" && rotor && droplets) {
          entry.angle = ((entry.angle ?? phase) + dt * motion * (.24 + wind * 1.7) * (active ? 2.4 : 1)) % TAU;
          const span = WINDMILL_SPAN * figure.scale;
          rotor.mesh.position.copy(figure.mesh.position)
            .addScaledVector(this.cameraUp, WINDMILL_HUB * figure.scale)
            .addScaledVector(this.cameraToward, .075);
          rotor.mesh.quaternion.copy(this.camera.quaternion);
          rotor.mesh.rotateZ(entry.angle);
          rotor.mesh.scale.set(span, span, 1);
          for (const [i, puff] of droplets.entries()) {
            puff.visible = active;
            if (!active) continue;
            const age = (t * .88 + i / droplets.length + phase) % 1;
            const drift = age * (.51 + wind * .59);
            const size = .27 + age * .62;
            this.placeBillboard(puff, x + .24 + drift, figure.mesh.position.y + .38 + age * .52,
              z + .27 - drift * .26, size, size * .68, age * .33);
            puff.material.opacity = Math.sin(age * Math.PI) * (.65 - this.rainAmount * .22);
          }
        } else if ((type === "lantern" || type === "warehouse") && detail && spill) {
          const warehouse = type === "warehouse";
          const night = THREE.MathUtils.smoothstep(this.nightAmount + this.rainAmount * .07, winter ? .015 : .035, .54);
          const flicker = this.reducedMotion ? 1 : .97 + .03 * Math.sin(t * 4.7 + phase);
          const light = clamp(night + this.blizzardAmount * (warehouse ? .19 : .33) + (active ? .21 : 0), 0, 1);
          detail.visible = spill.visible = light > .008;
          if (detail.visible) {
            this.alignBuildingLight(figure, detail);
            detail.material.opacity = light * flicker;
            spill.material.uniforms.uIntensity.value = light * flicker * (warehouse ? .57 : active ? .82 : .74);
          }
        } else if (type === "eco" && detail && spill) {
          detail.visible = spill.visible = active;
          if (active) {
            const pulse = .5 + .5 * Math.sin(t * 2.6 + phase);
            const size = .29 + pulse * .11;
            this.placeBillboard(detail, x + .34, figure.mesh.position.y + figure.mesh.scale.y * .66, z + .12, size, size);
            detail.material.opacity = .34 + pulse * .39;
            spill.material.uniforms.uIntensity.value = .09 + this.nightAmount * .12 + pulse * .04;
          }
        } else if (type === "farmhouse" && detail && droplets && spill) {
          const light = THREE.MathUtils.smoothstep(this.nightAmount + this.rainAmount * .13, winter ? .025 : .07, winter ? .56 : .71);
          detail.visible = spill.visible = light > .008;
          if (detail.visible) {
            this.alignBuildingLight(figure, detail);
            detail.material.opacity = light * (winter ? 1 : .91);
            spill.material.uniforms.uIntensity.value = light * (winter ? .64 : .43);
          }
          this.animateSmoke(figure, droplets, FARMHOUSE_FLUE, t, phase, wind, winter ? 9 : 6, winter ? 1.18 : 1);
        } else if (isWorkshop(type) || type === "farm_stand") {
          const processing = structure?.batchState === "processing";
          if (output) {
            output.visible = structure?.batchState === "ready" && !structure.line?.trip;
            if (output.visible) {
              const size = .68;
              output.position.copy(figure.mesh.position)
                .addScaledVector(this.cameraRight, type === "creamery" ? .46 : -.37)
                .addScaledVector(this.cameraUp, .11 + (this.reducedMotion ? 0 : .044 * Math.sin(t * 2.8 + phase)))
                .addScaledVector(this.cameraToward, .17);
              output.quaternion.copy(this.camera.quaternion);
              output.scale.set(size, size * .76, 1);
              output.material.color.copy(this.tint);
            }
          }
          if (isWorkshop(type) && droplets) {
            this.animateSmoke(figure, droplets, WORKSHOP_FLUES[type], t, phase, wind,
              processing ? droplets.length : 0, type === "creamery" ? .61 : .82);
          }
          if (detail && spill) {
            const night = THREE.MathUtils.smoothstep(this.nightAmount + this.rainAmount * .06, winter ? .025 : .045, .57);
            const stand = type === "farm_stand";
            const smokehouse = type === "smokehouse";
            const flicker = this.reducedMotion ? 1 : .97 + .03 * Math.sin(t * 4.3 + phase);
            const light = smokehouse ? (processing ? lerp(.22, .83, night) : 0)
              : stand ? lerp(.13, 1, night) : processing ? lerp(.49, 1, night) : night * .87;
            detail.visible = spill.visible = light > .008;
            if (detail.visible) {
              this.alignBuildingLight(figure, detail);
              detail.material.opacity = light * flicker;
              spill.material.uniforms.uIntensity.value = light * flicker * (smokehouse ? .34 : stand ? .65 : .57) * lerp(.4, 1, night);
            }
          }
        } else if ((type === "coop" || type === "fishing_booth") && detail && spill) {
          const pulse = .5 + .5 * Math.sin(t * 3.8 + phase);
          const light = THREE.MathUtils.smoothstep(this.nightAmount, .07, .71);
          detail.visible = spill.visible = light > .008;
          if (detail.visible) {
            this.alignBuildingLight(figure, detail);
            detail.material.opacity = light * (.70 + pulse * .13);
            spill.material.uniforms.uIntensity.value = light * (.25 + pulse * .05);
          }
          const shimmer = entry.shimmer;
          if (shimmer) {
            shimmer.visible = active;
            if (active) {
              const [lampX, lampY] = FISHING_BOOTH_LANTERN;
              shimmer.position.copy(figure.mesh.position)
                .addScaledVector(this.cameraRight, (lampX + 6) * figure.scale)
                .addScaledVector(this.cameraUp, (-lampY + 3 + pulse * 2) * figure.scale)
                .addScaledVector(this.cameraToward, .045);
              shimmer.quaternion.copy(figure.mesh.quaternion);
              const size = .25 + pulse * .13;
              shimmer.scale.set(size, size, 1);
              shimmer.material.opacity = .18 + pulse * .22;
            }
          }
        } else if (type === "greenhouse" && detail && spill) {
          const light = THREE.MathUtils.smoothstep(this.nightAmount + Math.max(winter ? .25 : 0, this.blizzardAmount * .56), .035, .66);
          this.alignBuildingLight(figure, detail);
          detail.visible = spill.visible = light > .008;
          detail.material.opacity = light * .76;
          spill.material.uniforms.uIntensity.value = light * .49;
        } else if (type === "beehive" && detail && droplets) {
          detail.visible = (structure?.honeyProgress ?? 0) >= 1;
          if (detail.visible) {
            detail.position.copy(figure.mesh.position)
              .addScaledVector(this.cameraRight, .24)
              .addScaledVector(this.cameraUp, .15)
              .addScaledVector(this.cameraToward, .10);
            detail.quaternion.copy(this.camera.quaternion);
            detail.scale.set(.22, .24, 1);
            detail.material.opacity = .82 + .14 * Math.sin(t * 3 + phase);
          }
          for (const [i, bee] of droplets.entries()) {
            const orbit = t * (2.1 + i * .27) + phase + i * TAU / 3;
            const art = this.atlas.decoration("bee", Number(Math.sin(t * 50 + i) > 0));
            bee.material = this.effectMaterial(art);
            bee.material.color.copy(this.tint);
            this.placeBillboard(bee, x + Math.cos(orbit) * (.49 + i * .10),
              figure.mesh.position.y + .57 + Math.sin(orbit * 1.75) * .13,
              z + Math.sin(orbit) * .44, .24 * Math.sign(Math.cos(orbit)), .24);
          }
        } else if (type === "compost_bin" && droplets) {
          this.animateSmoke(figure, droplets, [1, -33], t, phase, wind,
            (structure?.compostCharge ?? 0) >= .5 ? droplets.length : 0, .43);
        } else if (type === "sprinkler" && droplets) {
          const misting = !!tile && isDitchFedTile(state, tile);
          const spinRate = misting ? (active ? 5.4 : 2.8) * motion : .35 * motion;
          entry.angle = (entry.angle ?? phase) + dt * spinRate;
          if (rotor) {
            const span = SPRINKLER_SPAN * figure.scale;
            rotor.mesh.position.copy(figure.mesh.position)
              .addScaledVector(this.cameraUp, SPRINKLER_HUB * figure.scale)
              .addScaledVector(this.cameraToward, .055);
            rotor.mesh.quaternion.copy(this.camera.quaternion);
            rotor.mesh.rotateZ(entry.angle);
            rotor.mesh.scale.set(span, span, 1);
            rotor.mesh.visible = true;
          }
          for (const [i, droplet] of droplets.entries()) {
            droplet.visible = misting && (active || i < 12);
            if (!droplet.visible) continue;
            const rate = active ? 1.32 : .81;
            const age = (t * rate + Math.floor(i / 3) * .132) % 1;
            // Mist jets trail the rotating brass arms (two arms → half-turn offset).
            const arm = entry.angle! + (i % 2) * Math.PI + (Math.floor(i / 2) % 3) * .18;
            const spin = arm - age * (active ? 1.1 : .7);
            const reach = age * (active ? 1.92 : 1.36);
            const dx = Math.cos(spin) * reach, dz = Math.sin(spin) * reach;
            const rise = age * (1 - age) * (active ? 2.32 : 1.12) - age * age * .26;
            this.placeBillboard(droplet, x + dx, figure.mesh.position.y + .39 + rise, z + dz,
              .065 + age * .12, .095 + age * .12, .5 + spin * .17);
          }
        } else if (type === "crow") {
          this.placeFigure(figure, x, z, .18 + Math.sin(t * 4.2 + phase) * .075, .09 * Math.sin(t * 2.3 + phase));
        }
      }
      for (const figure of figures) {
        if (structure?.type === "tractor") {
          figure.mesh.visible = !tractorOut;
          if (tractorOut) {
            if (figure.shadow) figure.shadow.visible = false;
            continue;
          }
        }
        if (!gateIsCurrent || figure !== gate.leaf) this.updateShadow(figure);
      }
    }
  }

  /** Is (x, z) open pond water? */
  private isWaterAt(state: FarmState, x: number, z: number) {
    return getTile(state, Math.floor(x), Math.floor(z))?.ground === "water";
  }

  /** A straight swim from a to b stays over water the whole way (with a small bank margin). */
  private swimLaneClear(state: FarmState, ax: number, az: number, bx: number, bz: number) {
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / .2));
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      if (!this.isWaterAt(state, ax + (bx - ax) * k, az + (bz - az) * k)) return false;
    }
    return true;
  }

  /** Pick a fresh spot somewhere in the fish's connected pond it can swim to directly. */
  private pickSwimTarget(state: FarmState, swim: FishSwim) {
    const start = { x: Math.floor(swim.x), z: Math.floor(swim.z) };
    const seen = new Set<number>([tileIndex(start.x, start.z)]);
    const queue = [start];
    for (let head = 0; head < queue.length && queue.length < 64; head++) {
      const cell = queue[head];
      for (const [dx, dz] of DIRECTIONS) {
        const nx = cell.x + dx, nz = cell.z + dz;
        const key = tileIndex(nx, nz);
        if (seen.has(key) || getTile(state, nx, nz)?.ground !== "water") continue;
        seen.add(key);
        queue.push({ x: nx, z: nz });
      }
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const cell = queue[Math.floor(Math.random() * queue.length)];
      const tx = cell.x + .22 + Math.random() * .56;
      const tz = cell.z + .22 + Math.random() * .56;
      if (this.swimLaneClear(state, swim.x, swim.z, tx, tz)) {
        swim.tx = tx;
        swim.tz = tz;
        return;
      }
    }
    // Nowhere clear: drift around the middle of the current tile.
    swim.tx = start.x + .3 + Math.random() * .4;
    swim.tz = start.z + .3 + Math.random() * .4;
  }

  private swimFish(state: FarmState, index: number, homeX: number, homeZ: number, fish: PondFishInstance, t: number, dt: number) {
    const key = `${fish.species}:${fish.stockedAt}:${fish.variantSeed}`;
    let swim = this.fishSwims.get(index);
    if (!swim || swim.key !== key || !this.isWaterAt(state, swim.x, swim.z)) {
      swim = { key, x: homeX + .5, z: homeZ + .5, tx: homeX + .5, tz: homeZ + .5, heading: fish.variantSeed * TAU, restUntil: 0 };
      this.fishSwims.set(index, swim);
    }
    if (this.reducedMotion) return swim;
    const dx = swim.tx - swim.x, dz = swim.tz - swim.z;
    const distance = Math.hypot(dx, dz);
    if (distance < .08) {
      if (!swim.restUntil) swim.restUntil = t + .6 + Math.random() * 2.2;
      if (t >= swim.restUntil) {
        swim.restUntil = 0;
        this.pickSwimTarget(state, swim);
      }
      return swim;
    }
    // Small fry dart quicker; grown fish cruise. Ease in as they arrive.
    const cruise = (fish.species === "trout" ? .62 : .46) * lerp(1.25, .85, clamp(fish.growth, 0, 1));
    const step = Math.min(distance, cruise * Math.min(1, distance / .35 + .35) * Math.min(dt, .1));
    const nx = swim.x + dx / distance * step, nz = swim.z + dz / distance * step;
    if (this.isWaterAt(state, nx, nz)) {
      swim.x = nx;
      swim.z = nz;
    } else {
      this.pickSwimTarget(state, swim);
    }
    // Turn smoothly toward the direction of travel (same convention as the old figure-eight).
    const want = Math.atan2(-dz, dx);
    let turn = want - swim.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    swim.heading += turn * Math.min(1, dt * 5);
    return swim;
  }

  private animateFish(pond: PondArt, x: number, z: number, fish: PondFishInstance, t: number, swimHeading: number) {
    const { swimmer, shimmer, feed } = pond;
    const time = t * (fish.species === "trout" ? 1.57 : 1.28) + fish.variantSeed * TAU;
    const dx = .03 * Math.sin(time), dz = .025 * Math.sin(time * 2);
    const heading = swimHeading + .10 * Math.sin(t * 8 + time);
    const size = lerp(.42, 1, clamp(fish.growth, 0, 1));
    const tail = Math.round(2 * Math.sin(t * 9 + time));
    swimmer.material.map = this.atlas.fish(fish.species, tail).texture;
    swimmer.material.color.copy(this.tint);
    swimmer.material.opacity = .88 + .035 * Math.sin(t * 2.4 + time);
    this.layFlat(swimmer, x + dx, z + dz, .61 * size, .42 * size, FISH_SURFACE_HEIGHT, heading);

    shimmer.visible = fish.growth >= 1;
    if (shimmer.visible) {
      const wave = .5 + .5 * Math.sin(t * 2.75 + fish.variantSeed * TAU);
      shimmer.material.opacity = (.47 + .44 * wave) * (1 - this.nightAmount * .23);
      this.layFlat(shimmer, x + dx * .44, z + dz * .42, .48 + wave * .24, .48 + wave * .24, .043, -.43);
    }
    for (const [i, crumb] of feed.entries()) {
      crumb.visible = fish.fedBoost > .5;
      if (!crumb.visible) continue;
      const phase = t * 2.4 + i * 2 + fish.variantSeed * TAU;
      const size = .15 + .05 * Math.sin(phase);
      this.layFlat(crumb, x + (i ? .24 : -.22) + .021 * Math.sin(phase), z + (i ? -.18 : .2), size, size, .044, i * .43);
    }
  }

  private alignBuildingLight(figure: Figure, detail: ArtMesh) {
    detail.position.copy(figure.mesh.position).addScaledVector(this.cameraToward, .018);
    detail.quaternion.copy(figure.mesh.quaternion);
    detail.scale.copy(figure.mesh.scale);
  }

  private animateSmoke(figure: Figure, smoke: ArtMesh[], flue: readonly [number, number], t: number,
    phase: number, wind: number, count: number, height: number) {
    const { mesh, scale } = figure;
    const flueX = flue[0] * scale, flueY = -flue[1] * scale;
    const driftSign = Math.sin(phase) < 0 ? -1 : 1;
    for (const [i, puff] of smoke.entries()) {
      puff.visible = i < count;
      if (!puff.visible) continue;
      const age = (t * .25 + i / count + phase) % 1;
      const drift = driftSign * (wind * 1.65 + .16) * age * age;
      const curl = Math.sin(age * 8.5 + phase) * age * .27;
      puff.position.copy(mesh.position)
        .addScaledVector(this.cameraRight, flueX + drift + curl)
        .addScaledVector(this.cameraUp, flueY + age * (1.42 - wind * .33) * height)
        .addScaledVector(this.cameraToward, .02 + age * .12);
      puff.quaternion.copy(this.camera.quaternion);
      puff.rotateZ(phase + age * 1.4 + drift * .4);
      puff.scale.set(.28 + age * .68, .34 + age * .72, 1);
      puff.material.opacity = (.51 - this.nightAmount * .20) * (1 - this.rainAmount * .33)
        * THREE.MathUtils.smoothstep(age, 0, .14) * (1 - THREE.MathUtils.smoothstep(age, .25, 1));
    }
  }

  private makeAnimal(animal: AnimalInstance): AnimalArt {
    const art = this.atlas.animal(animal.species, "idle", tileVariant(animal.variantSeed), animal.isBaby);
    const figure = this.makeFigure(art, ANIMAL_SCALE[animal.species], this.figureRoot, true);
    figure.mesh.userData.animalId = animal.id;
    const { productId, lovesWater } = ANIMAL_CATALOG[animal.species];
    const product = productId ? this.effect(this.atlas.status(productId), this.figureRoot) : undefined;
    const alert = this.effect(this.atlas.status("alert"), this.figureRoot);
    const heart = this.effect(this.atlas.status("heart"), this.figureRoot);
    const sleep = this.effect(this.atlas.status("zzz"), this.figureRoot);
    sleep.material = sleep.material.clone();
    const ripple = this.effect(this.atlas.decoration("ripple"), this.overlayRoot);
    const splash = lovesWater ? this.effect(this.atlas.decoration("splash"), this.overlayRoot) : undefined;
    for (const icon of [product, alert, heart, sleep]) if (icon) icon.renderOrder = 4;
    const posture = ANIMAL_POSTURE[animalEmotion(animal)];
    return { figure, postureHeight: posture.height, postureLean: posture.lean, product, alert, heart, sleep, ripple, splash };
  }

  private animateAnimals(state: FarmState, t: number, dt: number, carriedId: string | null) {
    const present = new Set<string>();
    const now = Date.now();
    for (const animal of state.animals) {
      present.add(animal.id);
      let art = this.animalArt.get(animal.id);
      if (!art) {
        art = this.makeAnimal(animal);
        this.animalArt.set(animal.id, art);
      }
      const { x, z } = animal;
      const species = animal.species;
      const y = this.terrain.height(x, z);
      const baby = animal.isBaby;
      const size = baby ? lerp(.56, .76, clamp(animal.maturity ?? 0, 0, 1)) : 1;
      const napping = animal.state === "napping";
      const moving = !napping && Math.hypot(animal.vx, animal.vz) > .10;
      const swimming = (species === "duck" || species === "goose") && getTile(state,
        clamp(Math.floor(x), 0, WORLD_SIZE - 1), clamp(Math.floor(z), 0, WORLD_SIZE - 1))?.ground === "water";
      const splashing = animal.state === "splashing";
      const prancing = animal.state === "prancing" && (species === "horse" || species === "goat");
      const emotion = animalEmotion(animal);
      const posture = ANIMAL_POSTURE[emotion];
      const crowding = this.penOccupancy ? crowdingForAnimal(animal, this.penOccupancy) : "ok";
      const tightness = crowding === "packed" ? 1 : crowding === "crowded" ? .55 : 0;
      const phase = t * (baby ? 11 : 8) + animal.variantSeed * TAU;
      const stride = Math.sin(phase);
      let pose: AnimalPose = "idle";
      if (napping) pose = "nap";
      else if (species === "pig" && animal.state === "rooting" && (this.reducedMotion || stride > -.59)) pose = "rooting";
      else if (species === "goose" && animal.state === "honking" && (this.reducedMotion || Math.sin(phase * .43) > -.34)) pose = "honking";
      else if (splashing && (species === "goose" || species === "pig" || species === "duck")) pose = "splashing";
      else if (prancing && (this.reducedMotion || stride > -.45)) pose = "prancing";
      else if (moving && !swimming) pose = stride > 0 ? "walk1" : "walk2";
      const usesPosture = !swimming && !napping && !splashing && !prancing && pose !== "rooting" && pose !== "honking";
      const shuffleAge = (t * lerp(.28, .46, tightness) + animal.variantSeed) % 1;
      const shuffling = !this.reducedMotion && tightness > 0 && usesPosture && !moving && shuffleAge < .28;
      const shuffle = shuffling ? Math.sin(shuffleAge / .28 * TAU) * tightness : 0;
      if (shuffling) pose = shuffle > 0 ? "walk1" : "walk2";
      this.setArt(art.figure, this.atlas.animal(species, pose, tileVariant(animal.variantSeed), baby));
      art.postureHeight = damp(art.postureHeight, usesPosture ? posture.height : 1, 8, dt);
      art.postureLean = damp(art.postureLean, usesPosture ? posture.lean : 0, 8, dt);
      const breathing = Math.sin(t * (usesPosture ? posture.pace : 2) + animal.variantSeed * TAU);
      const breath = art.postureHeight + (this.reducedMotion ? 0 : breathing * (usesPosture ? posture.breath : .018));
      const idleLift = emotion === "blissful"
        ? size * .072 * Math.max(0, breathing) ** 3 : emotion === "content" ? .009 * breathing : 0;
      const bob = prancing ? Math.max(0, stride) ** 1.5 * (baby ? .18 : .26)
        : moving || splashing ? Math.abs(stride) * (baby ? .14 : .09) * (usesPosture ? 1 - .48 * tightness : 1)
          : !this.reducedMotion && usesPosture ? idleLift * (1 - tightness) + .018 * Math.abs(shuffle) : 0;
      const screenDirection = animal.vx - animal.vz;
      const facing = Math.abs(screenDirection) > .045 ? Math.sign(screenDirection) : animal.facing;
      const rise = swimming ? -.074 * size + bob * .43 : bob;
      const actionLean = pose === "rooting" ? -.055 * facing : prancing ? -stride * .077
        : moving || splashing ? stride * .035 : shuffle * .07;
      this.placeFigure(art.figure, x, z, rise, art.postureLean * facing + actionLean, facing, breath, size);
      art.figure.mesh.visible = animal.id !== carriedId;
      if (!art.figure.mesh.visible) {
        if (art.figure.shadow) art.figure.shadow.visible = false;
        for (const mesh of [art.product, art.alert, art.heart, art.sleep, art.ripple, art.splash]) if (mesh) mesh.visible = false;
        continue;
      }
      if (!swimming) this.updateShadow(art.figure);
      else if (art.figure.shadow) art.figure.shadow.visible = false;
      const iconY = y + art.figure.mesh.scale.y * (napping ? .55 : .76) + .18 + rise;
      const idleBob = .07 * Math.sin(t * 3.3 + animal.variantSeed * 9);
      if (art.product) art.product.visible = animal.productReady;
      art.alert.visible = animal.escaped;
      art.sleep.visible = napping && !art.alert.visible;
      art.heart.visible = animal.lastPetAt > 0 && now - animal.lastPetAt < 4500;
      art.ripple.visible = swimming || splashing;
      if (art.product?.visible) this.placeBillboard(art.product, x, iconY + idleBob, z, .38, .35);
      if (art.alert.visible) this.placeBillboard(art.alert, x + (art.product?.visible ? .34 : 0), iconY + .11 + idleBob, z - .07, .46, .42);
      if (art.heart.visible) this.placeBillboard(art.heart, x - .16, iconY + (art.product?.visible ? .32 : .13) + idleBob, z + .08, .33, .32, -.12);
      if (art.sleep.visible) {
        const drift = this.reducedMotion ? .32 : (t * .29 + animal.variantSeed) % 1;
        const headOffset = art.figure.mesh.scale.x * (animal.species === "cow" || animal.species === "sheep" ? .30 : .21);
        const iconScale = 1 + .055 * Math.sin(drift * TAU);
        this.placeBillboard(art.sleep, x, y + .06 + rise, z, .68 * iconScale, .50 * iconScale);
        art.sleep.position
          .addScaledVector(this.cameraRight, headOffset + .16 * drift + .05 * Math.sin(drift * TAU))
          .addScaledVector(this.cameraUp, art.figure.mesh.scale.y * .64 + drift * .32);
        art.sleep.material.opacity = .94 * THREE.MathUtils.smoothstep(drift, 0, .16)
          * (1 - THREE.MathUtils.smoothstep(drift, .58, 1));
      }
      if (art.ripple.visible) {
        const radius = size * (.8 + .14 * Math.sin(t * 4 + animal.variantSeed));
        this.layFlat(art.ripple, x, z, radius, radius, .045, t * .65);
      }
      if (art.splash) {
        art.splash.visible = splashing && (this.reducedMotion || stride > -.34);
        if (art.splash.visible) {
          const spread = .8 + Math.max(0, stride) * .25;
          this.placeBillboard(art.splash, x, y + .095 + bob * .45, z, size * spread, size * .62, stride * .11);
          art.splash.position.addScaledVector(this.cameraToward, .17);
        }
      }
    }
    for (const [id, art] of this.animalArt) {
      if (present.has(id)) continue;
      this.removeFigure(art.figure);
      for (const mesh of [art.product, art.alert, art.heart, art.sleep, art.ripple, art.splash]) mesh?.removeFromParent();
      art.sleep.material.dispose();
      this.animalArt.delete(id);
    }
  }

  private makeCompanion(companion: CompanionInstance): CompanionArt {
    const dog = companion.species === "dog";
    const art = this.atlas.companion(companion.species, "idle", tileVariant(companion.variantSeed));
    const figure = this.makeFigure(art, dog ? .019 : .015, this.figureRoot, true);
    figure.mesh.userData.companionId = companion.id;
    const sleep = this.effect(this.atlas.status("zzz"), this.figureRoot);
    sleep.material = sleep.material.clone();
    sleep.renderOrder = 4;
    return { figure, sleep, x: companion.x, z: companion.z, lean: 0, clearance: 0 };
  }

  private companionClearance(state: FarmState, x: number, z: number, dx: number, dz: number) {
    const reach = .43;
    let clearance = 0;
    for (let tz = Math.floor(z - reach); tz <= Math.floor(z + reach); tz++) {
      for (let tx = Math.floor(x - reach); tx <= Math.floor(x + reach); tx++) {
        const tile = getTile(state, tx, tz);
        if (!isFence(tile)) continue;
        const art = this.tileArt.get(tileIndex(tx, tz));
        if (!art) continue;
        if (!art.gate) {
          // An isolated fence has a post but no rails to cross.
          const post = Math.hypot(x - tx - .5, z - tz - .5) / reach;
          clearance = Math.max(clearance, 1 - post * post);
        }
        for (const figure of art.figures) {
          if (figure.billboard) continue;
          const { position, quaternion, scale } = figure.mesh;
          const axis = this.projectedRight.set(1, 0, 0).applyQuaternion(quaternion);
          const normalSpeed = axis.x * dz - axis.z * dx;
          if (Math.abs(normalSpeed) < .13) continue;
          // Signed travel to the real rail keeps the apex above it in either direction.
          const travel = ((x - position.x) * axis.z - (z - position.z) * axis.x) / normalSpeed;
          if (Math.abs(travel) >= reach) continue;
          const along = (x + dx * travel - position.x) * axis.x + (z + dz * travel - position.z) * axis.z;
          if (Math.abs(along) <= scale.x * .5) clearance = Math.max(clearance, 1 - (travel / reach) ** 2);
        }
      }
    }
    return clearance;
  }

  private animateCompanions(state: FarmState, t: number, dt: number) {
    const present = new Set<string>();
    const now = Date.now();
    for (const companion of state.companions ?? []) {
      present.add(companion.id);
      let entry = this.companionArt.get(companion.id);
      if (!entry) {
        entry = this.makeCompanion(companion);
        this.companionArt.set(companion.id, entry);
      }
      const { figure, sleep } = entry;
      const { x, z, species, variantSeed } = companion;
      const dx = x - entry.x, dz = z - entry.z;
      const distance = Math.hypot(dx, dz);
      entry.x = distance > 2 ? x : damp(entry.x, x, 19, dt);
      entry.z = distance > 2 ? z : damp(entry.z, z, 19, dt);

      const dog = species === "dog";
      const moving = distance > .014 && distance <= 2;
      const railClearance = moving ? this.companionClearance(state, entry.x, entry.z, dx / distance, dz / distance) : 0;
      const clearance = Math.max(railClearance, companionHopHeight(companion, now));
      const lastClearance = entry.clearance;
      entry.clearance = distance > 2 ? 0 : damp(lastClearance, clearance, 38, dt);
      const jumping = entry.clearance > .06;
      // The simulation chooses a resting spot before the companion walks there.
      const approaching = moving && Math.hypot(x - companion.targetX, z - companion.targetZ) > .065;
      const napping = companion.state === "napping" && !approaching && !jumping;
      const watching = companion.state === "watching_pond" && !approaching && !jumping;
      const bounding = companion.state === "herding" || companion.state === "chasing_pest" || companion.state === "playing";
      const walking = moving && !napping && !watching;
      const pose = jumping ? "hop" : napping ? "nap" : bounding ? "active" : walking ? "walk" : "idle";
      const phase = t * (bounding ? 13 : walking ? 10 : 4.8) + variantSeed * TAU;
      const step = Math.sin(phase) >= 0 ? 0 : 1;
      this.setArt(figure, this.atlas.companion(species, pose, tileVariant(variantSeed), jumping || watching ? 0 : step));

      let bearing = moving ? dx - dz : 0;
      if (watching) {
        const bankX = Math.floor(x), bankZ = Math.floor(z);
        const pond = DIRECTIONS.find(([px, pz]) => getTile(state, bankX + px, bankZ + pz)?.fish);
        if (pond) bearing = pond[0] - pond[1];
      }
      const facing = Math.abs(bearing) > .025 ? Math.sign(bearing) : companion.facing;
      const hop = Math.abs(Math.sin(phase));
      const gaitBob = bounding ? (dog ? .245 : .18) * hop ** 1.5 : walking ? .067 * hop : 0;
      const bob = lerp(gaitBob, dog ? 1.04 : .98, entry.clearance);
      const tilt = jumping ? clamp((clearance - lastClearance) * .85, -.19, .19)
        : watching ? -.125 + Math.sin(phase * .48) * .025
        : bounding ? Math.cos(phase) * .12 : walking ? Math.sin(phase) * .037 : 0;
      entry.lean = damp(entry.lean, tilt * facing, 14, dt);
      const breath = Math.sin(t * (napping ? 2.2 : 3.5) + variantSeed * TAU);
      const stretch = 1 + breath * (napping ? .038 : .018);
      this.placeFigure(figure, entry.x, entry.z, bob, entry.lean, facing, stretch);
      this.updateShadow(figure);

      sleep.visible = napping;
      if (napping) {
        const drift = this.reducedMotion ? .32 : (t * .30 + variantSeed) % 1;
        const rise = (dog ? .53 : .42) + drift * .29;
        const sway = .06 * Math.sin(drift * TAU);
        const { x: px, y: py, z: pz } = figure.mesh.position;
        this.placeBillboard(sleep, px, py, pz, .58, .42);
        sleep.position.addScaledVector(this.cameraUp, rise)
          .addScaledVector(this.cameraRight, facing * (Math.abs(figure.mesh.scale.x) * .20 + sway));
        sleep.material.opacity = .94 * THREE.MathUtils.smoothstep(drift, 0, .17)
          * (1 - THREE.MathUtils.smoothstep(drift, .60, 1));
      }
    }
    for (const [id, entry] of this.companionArt) {
      if (present.has(id)) continue;
      this.removeCompanion(entry);
      this.companionArt.delete(id);
    }
  }

  private animateFarmers(state: FarmState, t: number, dt: number) {
    const crew = state.farmers?.length ? state.farmers : [state.player];
    const present = new Set<string>();
    const now = Date.now();
    for (const [index, farmer] of crew.entries()) {
      const id = "id" in farmer ? farmer.id : "";
      const accent = "accentColor" in farmer ? farmer.accentColor : undefined;
      present.add(id);
      const offset = index * 1.17;
      const riding = farmer.ridingTractor;
      let entry = this.farmers.get(id);
      const workKind = farmer.working && !riding
        ? (("workKind" in farmer ? farmer.workKind : undefined) ?? "till") : null;
      const progress = "id" in farmer ? farmer.workProgress : undefined;
      const duration = "id" in farmer ? (farmer.workDuration ?? 0) : 0;
      const previousWork = entry?.work?.kind === workKind ? entry.work : undefined;
      const remaining = farmer.workAnimTimer;
      const previousCountdown = previousWork?.countdown;
      const continuingCountdown = previousCountdown && remaining <= previousCountdown.remaining;
      // The controller clears progress before its final short timer. Finish the current gesture from there.
      const countdown = workKind && progress === undefined && Number.isFinite(remaining) && remaining > 0
        ? continuingCountdown ? { ...previousCountdown, remaining }
          : { remaining, duration: remaining, start: previousCountdown ? 0 : (previousWork?.phase ?? 0) }
        : undefined;
      const workPhase = progress !== undefined ? .92 * clamp(progress, 0, 1)
        : countdown ? lerp(countdown.start, 1, clamp(1 - remaining / countdown.duration, 0, 1))
        : (t * 1.45 + offset * .1) % 1;
      const paintedWorkPhase = this.reducedMotion ? (workKind === "build" ? .33 : .5) : workPhase;

      let { x, z } = farmer;
      let travel = 0, gap = 0, moveDx = 0, moveDz = 0;
      if (entry) {
        const previous = entry.figure.mesh.position;
        gap = Math.hypot(x - previous.x, z - previous.z);
        if (gap <= 3) {
          x = damp(previous.x, x, 23, dt);
          z = damp(previous.z, z, 23, dt);
          moveDx = x - previous.x;
          moveDz = z - previous.z;
          travel = Math.hypot(moveDx, moveDz);
        } else {
          entry.walkPhase = .25;
          gap = 0;
        }
      }
      const moving = farmer.moving || gap > .025;
      const walkPhase = ((entry?.walkPhase ?? .25) + (moving && !workKind ? travel / FARMER_WALK_CYCLE : 0)) % 1;

      let pose: FarmerPose = "idle";
      if (riding) pose = "riding";
      else if (workKind) pose = `work_${workKind}`;
      else if (moving && !this.reducedMotion) pose = "walk";

      const carrying = !workKind && "carrying" in farmer && farmer.carrying;
      const art = this.atlas.farmer(pose, accent, Boolean(carrying), workKind ? paintedWorkPhase : walkPhase);
      if (entry) {
        this.setArt(entry.figure, art);
      } else {
        entry = { figure: this.makeFigure(art, .0225, this.figureRoot, true), walkPhase };
        entry.figure.mesh.userData.farmerId = id;
        this.farmers.set(id, entry);
      }
      entry.walkPhase = walkPhase;
      entry.work = workKind ? { kind: workKind, phase: workPhase, countdown } : undefined;
      const { figure } = entry;
      const facing = farmer.facing;
      const motion = workKind ? FARMER_WORK_MOTION[workKind] : null;
      const stroke = workKind && !this.reducedMotion ? farmerWorkStroke(workKind, workPhase) : 0;
      const breath = pose === "idle" && !this.reducedMotion ? Math.sin(t * 2.3 + offset) : 0;
      const bounce = riding && moving && !this.reducedMotion ? .019 * Math.sin(walkPhase * TAU) ** 2 : 0;
      const bob = motion ? motion.bob * stroke : bounce;
      const roll = (motion ? motion.roll * stroke : breath * .013) * facing;
      const stretch = motion ? 1 + motion.stretch * stroke : 1 + breath * .013;
      this.placeFigure(figure, x, z, bob, roll, facing, stretch);
      this.updateShadow(figure);
      const implement = riding && "hitchedImplement" in farmer ? farmer.hitchedImplement : null;
      if (implement) {
        const attachment = this.atlas.hitch(implement);
        const hitch = entry.hitch ??= this.makeFigure(attachment, figure.scale, this.figureRoot, false);
        this.setArt(hitch, attachment);
        this.placeFigure(hitch, x, z, bob, 0, facing);
        hitch.mesh.position.addScaledVector(this.cameraRight, -1.04 * facing)
          .addScaledVector(this.cameraToward, -.025);
        hitch.mesh.visible = true;
      } else if (entry.hitch) {
        entry.hitch.mesh.visible = false;
      }
      if (farmer.working && duration >= .85 && progress !== undefined && progress > .02 && progress < .995) {
        const ring = entry.workRing ??= this.makeWorkRing();
        ring.visible = true;
        ring.material.uniforms.uProgress.value = progress;
        ring.position.copy(figure.mesh.position)
          .addScaledVector(this.cameraRight, .4)
          .addScaledVector(this.cameraUp, 89 * figure.scale * stretch)
          .addScaledVector(this.cameraToward, .12);
        ring.quaternion.copy(this.camera.quaternion);
      } else if (entry.workRing) {
        entry.workRing.visible = false;
      }
      if (carrying) {
        const cargoArt = carrying.kind === "workshop_input" || carrying.kind === "merchant_trade"
          || (carrying.kind === "harvest" && HARVEST_ITEMS[carrying.itemId].kind === "artisan" && carrying.itemId !== "flour")
          ? this.atlas.itemParcel(carrying.itemId)
          : this.atlas.carry(carrying.kind === "harvest" ? CARRY_ART[HARVEST_ITEMS[carrying.itemId].kind] : carrying.kind);
        const cargo = entry.cargo ??= new THREE.Mesh(this.geometry(cargoArt.pivotY), this.solidMaterial(cargoArt));
        if (!cargo.parent) this.figureRoot.add(cargo);
        cargo.material = this.solidMaterial(cargoArt);
        cargo.geometry = this.geometry(cargoArt.pivotY);
        const carryScale = figure.scale * (riding ? .68 : .83);
        const [handX, handY] = riding ? [3, 21] : FARMER_CARRY_ANCHOR;
        cargo.position.set(handX * figure.scale * facing, handY * figure.scale * stretch, .06)
          .applyQuaternion(figure.mesh.quaternion).add(figure.mesh.position);
        cargo.quaternion.copy(figure.mesh.quaternion);
        cargo.scale.set(cargoArt.pixelWidth * carryScale * facing, cargoArt.pixelHeight * carryScale, 1);
        cargo.visible = true;
      } else if (entry.cargo) {
        entry.cargo.visible = false;
      }
      const chatter = "chatter" in farmer ? farmer.chatter : undefined;
      const remainingChatter = ("chatterUntil" in farmer ? (farmer.chatterUntil ?? 0) : 0) - now;
      if (chatter && remainingChatter > 0) {
        if (entry.chatter?.text !== chatter) {
          if (entry.chatter) this.removeChatter(entry.chatter.mesh);
          const bubble = new THREE.Mesh(this.geometry(0), new THREE.MeshBasicMaterial({
            map: paintChatter(chatter), transparent: true, depthWrite: false,
          }));
          bubble.renderOrder = 5;
          this.figureRoot.add(bubble);
          entry.chatter = { text: chatter, mesh: bubble };
        }
        const bubble = entry.chatter.mesh;
        bubble.position.copy(figure.mesh.position)
          .addScaledVector(this.cameraUp, figure.mesh.scale.y * (farmer.ridingTractor ? .72 : .91))
          .addScaledVector(this.cameraToward, .12);
        bubble.quaternion.copy(this.camera.quaternion);
        bubble.scale.set(2.66, .78, 1);
        bubble.material.opacity = Math.min(1, remainingChatter / 600);
      } else if (entry.chatter) {
        this.removeChatter(entry.chatter.mesh);
        entry.chatter = undefined;
      }
    }
    for (const [id, farmer] of this.farmers) {
      if (present.has(id)) continue;
      this.removeFarmer(farmer);
      this.farmers.delete(id);
    }
  }

  private animateMerchant(_state: FarmState) {
    // Traveling merchant cart retired — clear any leftover figure.
    if (this.merchant) {
      this.removeFigure(this.merchant);
      this.merchant = null;
    }
  }

  private animateVillage(state: FarmState, t: number, dt: number) {
    // Town / village horizon backdrop removed — keep meadow edge clear.
    if (this.horizon) {
      this.removeFigure(this.horizon);
      this.horizon = null;
    }
    for (const puff of this.horizonSmoke) puff.visible = false;
    this.animateMerchant(state);

    const present = new Set<string>();
    for (const visitor of state.visitors ?? []) {
      present.add(visitor.id);
      const seed = Array.from(visitor.name).reduce((hash, letter) => hash * 31 + letter.charCodeAt(0), 0) >>> 0;
      const walking = visitor.state !== "browsing";
      const variation = Math.floor(seededInk(seed)() * 3);
      let entry = this.visitors.get(visitor.id);
      if (!entry) {
        const art = this.atlas.villager(visitor.accentColor, variation, 0);
        const reaction = this.effect(this.atlas.status("heart"), this.figureRoot);
        reaction.material = reaction.material.clone();
        reaction.renderOrder = 3;
        entry = { figure: this.makeFigure(art, .0205, this.figureRoot, true), reaction, state: visitor.state, changedAt: t, stride: 0 };
        this.placeFigure(entry.figure, visitor.x, visitor.z, 0, 0, visitor.state === "leaving" ? -1 : 1);
        this.visitors.set(visitor.id, entry);
      }
      if (entry.state !== visitor.state) {
        entry.state = visitor.state;
        entry.changedAt = t;
      }
      const { figure, reaction } = entry;
      const from = figure.mesh.position;
      const x = damp(from.x, visitor.x, 15, dt), z = damp(from.z, visitor.z, 15, dt);
      const dx = x - from.x, dz = z - from.z;
      const distance = Math.hypot(dx, dz);
      const moving = walking && distance > dt * .08;
      const facing = !walking ? 1 : moving && distance > dt * .08
        ? Math.sign(dx - dz) || Math.sign(figure.mesh.scale.x) || 1
        : Math.sign(figure.mesh.scale.x) || 1;
      if (moving) entry.stride = (entry.stride + distance * TAU / .84) % TAU;
      const gait = moving && !this.reducedMotion ? Math.sin(entry.stride) : 0;
      const art = this.atlas.villager(visitor.accentColor, variation, gait > .31 ? 1 : gait < -.31 ? -1 : 0);
      this.setArt(figure, art);
      this.placeFigure(figure, x, z, 0, 0, facing);
      const opacity = 1 - THREE.MathUtils.smoothstep(z, WORLD_SIZE - .15, VILLAGE_ENTRANCE.z);
      this.setFigureOpacity(figure, opacity);
      this.updateShadow(figure);

      const age = (t - entry.changedAt) / (this.reducedMotion ? .35 : 1);
      const coin = visitor.state === "leaving" && Boolean(visitor.boughtLabel?.includes("(+"));
      reaction.visible = opacity > 0.4 && (visitor.state === "browsing" || coin) && age < (coin ? 1.25 : 2.1);
      if (reaction.visible) {
        const pulse = clamp(age / (coin ? 1.25 : 2.1), 0, 1);
        reaction.material.map = this.atlas.status(coin ? "coin" : "heart").texture;
        reaction.material.opacity = .92 * Math.sin(pulse * Math.PI) * opacity;
        reaction.position.copy(figure.mesh.position)
          .addScaledVector(this.cameraRight, .29)
          .addScaledVector(this.cameraUp, 1.50 + .26 * pulse)
          .addScaledVector(this.cameraToward, .05);
        reaction.quaternion.copy(this.camera.quaternion);
        reaction.scale.set(.38, .35, 1);
      }
    }
    for (const [id, visitor] of this.visitors) {
      if (present.has(id)) continue;
      this.removeVisitor(visitor);
      this.visitors.delete(id);
    }
  }

  private animateLight(state: FarmState, dt: number, t: number) {
    const clock = state.clock;
    const time = Number.isFinite(clock.timeOfDay) ? ((clock.timeOfDay % 1) + 1) % 1 : .5;
    const index = LIGHT.findIndex(frame => frame.at > time);
    const first = LIGHT[index - 1], next = LIGHT[index];
    const fraction = THREE.MathUtils.smoothstep(time, first.at, next.at);
    const weather = weatherArt(clock.weather);
    const blendTime = this.elapsed === 0 ? 1 : dt;
    this.rainAmount = damp(this.rainAmount, weather.rain ? Math.max(weather.rain, clock.rainIntensity) : 0, 2.9, blendTime);
    this.stormAmount = damp(this.stormAmount, Number(Boolean(weather.storm)), 2.7, blendTime);
    this.fogAmount = damp(this.fogAmount, weather.fog ?? 0, 1.65, blendTime);
    this.blizzardAmount = damp(this.blizzardAmount, Number(Boolean(weather.snow)), 2.1, blendTime);
    this.floodAmount = damp(this.floodAmount, Number(Boolean(weather.flood || clock.flooding)), 1.45, blendTime);
    this.warmHazeAmount = damp(this.warmHazeAmount, Number(Boolean(weather.warmHaze || clock.brushfire)), 1.65, blendTime);
    const rainbow = weather.rainbow || isRainbowEventActive(state, Date.now());
    this.rainbowAmount = damp(this.rainbowAmount, Number(rainbow), 1.65, blendTime);
    const strength = clamp(this.rainAmount * .53 + this.stormAmount * .17, 0, 1);
    this.nightAmount = damp(this.nightAmount, lerp(first.night, next.night, fraction), 3.8, blendTime);
    const rainbowLight = this.rainbowAmount * (1 - .85 * this.nightAmount);
    this.rainbow.material.opacity = rainbowLight * .86;
    this.rainbow.visible = rainbowLight > .008;
    const simulatedFlash = ((t + state.seed * .17) % 19 + 19) % 19;
    const pulse = !this.reducedMotion && weather.storm
      ? Math.max(clock.lightningFlash || 0, .24 * Math.exp(-17 * simulatedFlash)) * .46 : 0;

    const uniforms = this.sky.material.uniforms;
    uniforms.top.value.copy(first.sky).lerp(next.sky, fraction).lerp(this.skyWeather, strength).lerp(this.flashColor, pulse);
    uniforms.horizon.value.copy(first.horizon).lerp(next.horizon, fraction).lerp(this.skyWeather, strength * .8).lerp(this.flashColor, pulse);
    uniforms.top.value.lerp(this.snowTint, this.blizzardAmount * .39).lerp(this.emberHaze, this.warmHazeAmount * .13);
    uniforms.horizon.value.lerp(this.pearlHaze, this.fogAmount * (.72 - .28 * this.nightAmount))
      .lerp(this.emberHaze, this.warmHazeAmount * .23);
    uniforms.stars.value = this.nightAmount * (1 - Math.min(1, this.rainAmount + this.stormAmount + this.fogAmount));
    uniforms.aspect.value = this.width / this.height;
    this.fog.color.copy(uniforms.horizon.value);
    this.fog.near = DIAGONAL.length() + this.span * lerp(3.8, -.13, this.fogAmount);
    this.fog.far = this.fog.near + this.span * lerp(2.6, .72, this.fogAmount);
    this.tint.copy(first.tint).lerp(next.tint, fraction);
    if (clock.season === "winter") this.tint.lerp(this.winterTint, .28 * (1 - this.nightAmount));
    this.tint.lerp(this.tintedWeather, strength).lerp(this.flashColor, pulse)
      .lerp(this.snowTint, this.blizzardAmount * .27).lerp(this.emberHaze, this.warmHazeAmount * .10)
      .lerp(this.rainbowTint, rainbowLight * .22);
    for (const material of this.solidMaterials.values()) material.color.copy(this.tint);
    for (const { pad } of this.tileArt.values()) pad?.material.color.copy(this.tint);
    const arcIndex = SUN_ARC.findIndex(frame => frame.at > time);
    const before = SUN_ARC[arcIndex - 1], after = SUN_ARC[arcIndex];
    const arc = THREE.MathUtils.smoothstep(time, before.at, after.at);
    const cloud = clamp(Math.sqrt(this.rainAmount) * 1.03 + this.stormAmount * .50 + this.fogAmount * .65
      + this.blizzardAmount * .32, 0, 1);
    const bearing = lerp(before.bearing, after.bearing, arc);
    const length = lerp(before.length, after.length, arc);
    this.projection.set(Math.cos(bearing) * length, Math.sin(bearing) * length);
    this.sun.set(-this.projection.x, 1, -this.projection.y).normalize();
    const golden = Math.max(0, 1 - Math.abs(time - .72) / .17);
    this.shadowLight.uShadowTint.value.copy(SHADOW_COLORS.daylight).lerp(SHADOW_COLORS.golden, golden)
      .lerp(SHADOW_COLORS.moon, this.nightAmount).lerp(SHADOW_COLORS.overcast, cloud * .77);
    this.shadowLight.uCastOpacity.value = lerp(.46, .18, this.nightAmount) * lerp(1, .19, cloud) + pulse * .07;
    this.shadowLight.uContactOpacity.value = lerp(clock.season === "winter" ? .57 : .48, .38, this.nightAmount) * lerp(1, .74, cloud);
    this.shadowLight.uPenumbra.value = .014 + this.nightAmount * .013 + cloud * .042;
    this.terrain.light(this.tint, this.sun, 1.45 * lerp(1, .30, this.nightAmount) * lerp(1, .25, cloud));
  }

  private animateWildlife(state: FarmState, t: number, dt: number) {
    const present = new Set<string>();
    for (const visitor of state.wildlife ?? []) {
      present.add(visitor.id);
      const phase = t * (visitor.state === "flee" ? 13 : 7.5) + visitor.variantSeed * TAU;
      const hopping = visitor.state === "hop" || visitor.state === "flee";
      const bounce = Math.abs(Math.sin(phase));
      const art = this.atlas.wildlife(visitor.species, hopping && bounce < .32 ? "idle" : visitor.state);
      const scale = visitor.species === "fox" ? .019 : .016;
      const entry = this.wildlifeArt.get(visitor.id) ?? {
        figure: this.makeFigure(art, scale, this.figureRoot, true),
        x: visitor.x, z: visitor.z,
      };
      this.wildlifeArt.set(visitor.id, entry);
      entry.x = damp(entry.x, visitor.x, 12, dt);
      entry.z = damp(entry.z, visitor.z, 12, dt);
      const bob = hopping ? bounce ** 2 * (visitor.species === "frog" ? .21 : .12) : .012 * bounce;
      const facing = this.cameraRight.x * visitor.facing < 0 ? -1 : 1;
      this.setArt(entry.figure, art);
      this.placeFigure(entry.figure, entry.x, entry.z, bob, hopping ? Math.cos(phase) * .09 * facing : 0, facing);
      this.updateShadow(entry.figure);
    }
    for (const [id, entry] of this.wildlifeArt) {
      if (present.has(id)) continue;
      this.removeFigure(entry.figure);
      this.wildlifeArt.delete(id);
    }
  }

  private clearEcologyActors() {
    for (const { figure } of this.wildlifeArt.values()) this.removeFigure(figure);
    this.wildlifeArt.clear();
    for (const { meshes, light } of this.celebrationArt.values()) {
      for (const mesh of meshes) {
        mesh.removeFromParent();
        mesh.material.dispose();
      }
      light?.removeFromParent();
      light?.material.dispose();
    }
    this.celebrationArt.clear();
    for (const stop of this.transitStops.values()) this.removeTransitStop(stop);
    this.transitStops.clear();
    this.removeTransitVehicle();
  }

  private removeTransitStop(stop: { group: THREE.Group; figure?: Figure; light?: GroundMesh; glow?: ArtMesh }) {
    if (stop.figure) this.removeFigure(stop.figure);
    stop.light?.material.dispose();
    stop.glow?.material.dispose();
    stop.group.removeFromParent();
  }

  private removeTransitVehicle() {
    if (this.transitVehicle) {
      const { figure, trail } = this.transitVehicle;
      this.removeFigure(figure);
      for (const mesh of trail) {
        mesh.removeFromParent();
        mesh.material.dispose();
      }
    }
    this.transitVehicle = undefined;
  }

  private animateTransit(state: FarmState, t: number) {
    // Golden Valley rail siding + steam train removed from the meadow.
    const trainStop = this.transitStops.get("train");
    if (trainStop) {
      this.removeTransitStop(trainStop);
      this.transitStops.delete("train");
    }
    if (this.transitVehicle?.kind === "train") this.removeTransitVehicle();

    for (const kind of ["barge"] as const) {
      const { parcel, dockX, dockZ } = TRANSIT_RESTORE_COST[kind];
      const barge = kind === "barge";
      const restored = (barge ? state.transit?.wharfRestored : state.transit?.railRestored) ?? false;
      let stop = this.transitStops.get(kind);
      if (stop && (stop.restored !== restored || !state.unlockedParcels.includes(parcel))) {
        this.removeTransitStop(stop);
        this.transitStops.delete(kind);
        stop = undefined;
      }
      if (!state.unlockedParcels.includes(parcel)) continue;
      if (!stop) {
        const group = new THREE.Group();
        this.figureRoot.add(group);
        const pad = barge ? [] : Array.from({ length: 13 }, () => this.effect(this.atlas.transit("rail", restored), group));
        const figure = barge || restored
          ? this.makeFigure(this.atlas.transit(barge ? "wharf" : "platform", restored), barge ? .017 : .016, group, true)
          : undefined;
        const light = restored ? this.lightPool(group, dockX + .5, dockZ + (barge ? .6 : 1.1), 1.14, .93, "#ffc078") : undefined;
        const glow = restored ? this.effect(this.atlas.decoration("glow"), group) : undefined;
        if (glow) {
          glow.material = glow.material.clone();
          glow.material.blending = THREE.AdditiveBlending;
          glow.renderOrder = 2;
        }
        stop = { restored, group, pad, figure, light, glow };
        this.transitStops.set(kind, stop);
      }
      for (const [i, rail] of stop.pad.entries()) {
        rail.material.color.copy(this.tint);
        this.layFlat(rail, 14.5 + i, dockZ + .5, 1.004, .80, .063);
      }
      if (stop.figure) {
        this.placeFigure(stop.figure, dockX + .5, dockZ + (barge ? .5 : 1.27), barge ? .12 : .025);
        this.updateShadow(stop.figure);
        if (stop.glow) {
          const [lanternX, lanternY] = barge ? [36, 23] : [23, 43];
          stop.glow.position.copy(stop.figure.mesh.position)
            .addScaledVector(this.cameraRight, lanternX * stop.figure.scale)
            .addScaledVector(this.cameraUp, lanternY * stop.figure.scale)
            .addScaledVector(this.cameraToward, .04);
          stop.glow.quaternion.copy(this.camera.quaternion);
          stop.glow.scale.set(.46, .46, 1);
          stop.glow.material.opacity = this.nightAmount * (.68 + .08 * Math.sin(t * 5));
          stop.glow.visible = this.nightAmount > .02;
        }
      }
      if (stop.light) stop.light.material.uniforms.uIntensity.value = this.nightAmount * .6;
    }

    const order = state.transit?.activeOrder;
    const kind = order?.kind ?? this.transitVehicle?.kind;
    if (!kind || !this.transitStops.has(kind)) {
      this.removeTransitVehicle();
      return;
    }
    const barge = kind === "barge";
    const { dockX, dockZ } = TRANSIT_RESTORE_COST[kind];
    const entryPoint = barge ? 20.03 : 14.5;
    const exitPoint = barge ? 14.65 : 26.5;
    const berth = barge ? dockZ + .85 : dockX + .5;
    if (this.transitVehicle?.kind !== kind) {
      this.removeTransitVehicle();
      const figure = this.makeFigure(this.atlas.transit(kind), barge ? .013 : .021, this.figureRoot, true);
      const trail = Array.from({ length: 5 }, () => {
        const mesh = this.effect(this.atlas.decoration(barge ? "feed_ripple" : "hearth_smoke"), this.figureRoot);
        mesh.material = mesh.material.clone();
        mesh.renderOrder = 3;
        return mesh;
      });
      this.transitVehicle = { kind, figure, trail, along: entryPoint };
    }
    const vehicle = this.transitVehicle;
    const now = Date.now();
    if (order) {
      vehicle.exit = undefined;
      const arrival = THREE.MathUtils.smoothstep(now, order.arrivedAt, order.arrivedAt + 4800);
      const departure = THREE.MathUtils.smoothstep(now, order.departsAt - 4800, order.departsAt);
      vehicle.along = lerp(lerp(entryPoint, berth, arrival), exitPoint, departure);
    } else {
      const exit = vehicle.exit ??= { start: now, from: vehicle.along };
      if (Math.abs(exit.from - exitPoint) < .04 || now - exit.start >= 4800) {
        this.removeTransitVehicle();
        return;
      }
      vehicle.along = lerp(exit.from, exitPoint, THREE.MathUtils.smoothstep(now, exit.start, exit.start + 4800));
    }
    const x = barge ? dockX + 1.65 : vehicle.along;
    const z = barge ? vehicle.along : dockZ + .5;
    const { figure, trail } = vehicle;
    this.placeFigure(figure, x, z, barge ? .027 + Math.sin(t * 2.7) * .025 : .02, barge ? Math.sin(t * 2.7) * .022 : 0);
    this.updateShadow(figure);
    if (barge) {
      for (const [i, wake] of trail.entries()) {
        const age = (t * .62 + i / trail.length) % 1;
        const wakeZ = Math.min(20.95, z + .11 + age * .85);
        this.layFlat(wake, x + Math.sin(i * 2.4) * age * .28, wakeZ, .42 + age * .58, .22 + age * .36, .054);
        wake.material.opacity = Math.sin(age * Math.PI) * (.30 + (Math.abs(vehicle.along - berth) > .08 ? .25 : 0));
      }
    } else {
      this.animateSmoke(figure, trail, [68, -72], t * 2, .64, state.clock.windStrength, trail.length, .75);
    }
  }

  private animateCelebrations(state: FarmState, t: number) {
    for (const type of CELEBRATIONS) {
      const intensity = this.eventAmount[type];
      let art = this.celebrationArt.get(type);
      if (intensity <= .008) {
        if (art) {
          for (const mesh of art.meshes) {
            mesh.removeFromParent();
            mesh.material.dispose();
          }
          art.light?.removeFromParent();
          art.light?.material.dispose();
          this.celebrationArt.delete(type);
        }
        continue;
      }
      const picnic = type === "blossom_picnic";
      const concert = type === "firefly_concert";
      const bonfire = type === "harvest_bonfire";
      if (!art) {
        const mesh = (sprite: StyleBSprite) => {
          const effect = this.effect(sprite, this.figureRoot);
          effect.material = effect.material.clone();
          effect.renderOrder = 3;
          return effect;
        };
        const openMeadow = (tile: FarmTile) => !tile.structure && !tile.crop
          && (tile.ground === "grass" || tile.ground === "meadow_flower");
        const home = state.tiles.filter(tile => tile.parcelId === "homestead");
        const pond = home.filter(tile => tile.ground === "water");
        const field = home.filter(openMeadow);
        const bench = state.tiles.filter(tile => tile.structure?.type === "bench" && state.unlockedParcels.includes(tile.parcelId));
        const near = (x: number, z: number) => field.reduce<TilePoint>((best, tile) =>
          (tile.x - x) ** 2 + (tile.z - z) ** 2 < (best.x - x) ** 2 + (best.z - z) ** 2 ? tile : best,
          { x: Number.POSITIVE_INFINITY, z: Number.POSITIVE_INFINITY });
        const prop = picnic ? near(20, 22) : near(18, 14);
        const hasProp = (picnic || bonfire) && Number.isFinite(prop.x);
        const anchors = picnic || bonfire
          ? [hasProp ? prop : { x: 18, z: 16 }, ...field]
          : concert ? [...bench, ...field.filter((_, i) => i % 9 === 0)] : pond;
        const meshes = hasProp ? [mesh(this.atlas.ecologyProp(picnic ? "blanket" : "bonfire"))] : [];
        const count = concert ? 42 : picnic ? 30 : bonfire ? 26 : 18;
        for (let i = 0; i < count && anchors.length; i++) {
          const sprite = picnic ? this.atlas.decoration("petal")
            : concert ? this.atlas.ecologyProp(i % 5 ? "ember" : "note")
            : bonfire ? (i % 3 ? this.atlas.ecologyProp("ember") : this.atlas.decoration("autumn_leaf"))
            : this.atlas.ecologyProp(i < 5 ? "floating_lantern" : "frost");
          meshes.push(mesh(sprite));
        }
        const light = bonfire && hasProp
          ? this.lightPool(this.figureRoot, prop.x + .5, prop.z + .5, 1.75, 1.57, "#ffc078") : undefined;
        art = { meshes, anchors, light };
        this.celebrationArt.set(type, art);
        if (hasProp) meshes[0].userData.celebrationProp = true;
      }
      if (art.light) {
        art.light.visible = true;
        art.light.material.uniforms.uIntensity.value = intensity * (.28 + .60 * this.nightAmount + .06 * Math.sin(t * 9));
      }
      const { anchors, meshes } = art;
      for (const [i, mesh] of meshes.entries()) {
        const center = anchors[0];
        if (mesh.userData.celebrationProp) {
          if (picnic) {
            this.layFlat(mesh, center.x + .5, center.z + .5, 1.24, 1.06, .078, .15);
            mesh.material.color.copy(this.tint);
          } else {
            this.placeBillboard(mesh, center.x + .5, this.terrain.height(center.x + .5, center.z + .5) + .052,
              center.z + .5, 1.15, 1.02 + .036 * Math.sin(t * 9));
          }
          mesh.material.opacity = intensity;
          continue;
        }
        const phase = i * 2.39996;
        const age = (t * (bonfire ? .60 : .22) + i * .618) % 1;
        const lantern = !picnic && !concert && !bonfire && i < 5;
        const note = concert && i % 5 === 0;
        const anchor = bonfire && i % 3 !== 1 ? center : anchors[(i * 7) % anchors.length];
        const reach = lantern ? .24 : bonfire ? .12 + age * .54 : .43 + i % 3 * .12;
        const x = anchor.x + .5 + Math.cos(phase + t * .8) * reach;
        const z = anchor.z + .5 + Math.sin(phase + t * .68) * reach;
        const rise = lantern ? .08 + .028 * Math.sin(t + phase)
          : bonfire ? .46 + age * 1.88 : note ? .44 + age * 1.46 : .30 + age * 1.19;
        const size = lantern ? .57 : note ? .30 : picnic ? .22 : .18 + .085 * Math.sin(t * 3.7 + phase);
        this.placeBillboard(mesh, x, this.terrain.height(x, z) + rise, z, size, size,
          lantern ? .045 * Math.sin(t + phase) : Math.sin(phase + t * 1.7) * .46);
        mesh.material.opacity = intensity * (lantern ? .96 : Math.sin(age * Math.PI) * (concert ? .94 : .78));
      }
    }
  }

  private animateWorldEvents(state: FarmState, t: number, dt: number) {
    for (const type of VISUAL_EVENTS) {
      const active = state.activeEvent?.type === type;
      this.eventAmount[type] = damp(this.eventAmount[type], Number(active), active ? 1.8 : 1.35, dt);
    }
    this.animateCelebrations(state, t);
    const { morning_dew } = this.eventAmount;

    const count = morning_dew > .008 ? Math.min(this.soilTiles.length, MAX_DEW_PATCHES) : 0;
    if (count) {
      const art = this.atlas.decoration("dew");
      this.effectMaterial(art).opacity = morning_dew * (.86 - .22 * this.nightAmount);
      for (let i = 0; i < count; i++) {
        const tile = this.soilTiles[Math.floor(i * this.soilTiles.length / count)];
        const phase = tile.x * 1.13 + tile.z * 2.29;
        let patch = this.dewPatches[i];
        if (!patch) {
          patch = this.effect(art, this.figureRoot);
          patch.renderOrder = -1;
          this.dewPatches.push(patch);
        }
        const drift = Math.sin(t * .85 + phase);
        const pulse = .5 + .5 * Math.cos(t * 1.4 + phase);
        this.layFlat(patch, tile.x + .5 + .16 * drift, tile.z + .5 - .09 * drift,
          1.1 + .43 * pulse, .63 + .14 * pulse, .060, -.33 + .18 * Math.sin(phase));
      }
    }
    for (let i = count; i < this.dewPatches.length; i++) this.dewPatches[i].visible = false;
  }

  private animateFlights(t: number) {
    for (const { mesh, kind, eventOnly, anchor, phase, x, z, altitude } of this.flies) {
      const butterfly = kind === "butterfly";
      const event = butterfly ? this.eventAmount.butterfly_swarm : this.eventAmount.firefly_night;
      const ambient = !this.reducedMotion && this.rainAmount < .25
        && (butterfly ? this.nightAmount < .35 : this.nightAmount > .56);
      const power = eventOnly ? event : ambient ? 1 : event;
      mesh.visible = power > .018;
      if (!mesh.visible) continue;

      const anchors = anchor?.kind === "pond" ? this.waterTiles : this.soilTiles;
      const tile = anchor && anchors[Math.floor(anchor.fraction * anchors.length)];
      const time = t * (butterfly ? .84 : .44) + phase;
      const motion = this.reducedMotion ? .38 : 1;
      const drift = (tile ? anchor.kind === "pond" ? .42 : .74 : 1.2 + .51 * event) * motion;
      const dx = clamp((tile ? tile.x + .5 : x) + Math.sin(time) * drift, .03, WORLD_SIZE - .03);
      const dz = clamp((tile ? tile.z + .5 : z) + Math.cos(time * .77 + phase) * drift * .81, .03, WORLD_SIZE - .03);
      const pulse = .5 + .5 * Math.sin(t * (butterfly ? 3.2 : 2.2) + phase * 3);
      const y = this.terrain.height(dx, dz) + altitude + Math.sin(time * 2) * .20 * motion;
      const size = butterfly ? .29 + event * (.075 + pulse * .055)
        : .15 + pulse * .17 + event * (.12 + pulse * .09);
      if (butterfly) {
        const fold = !this.reducedMotion && Math.sin(t * 26 + phase) > 0 ? 1 : 0;
        mesh.material.map = this.atlas.decoration(kind, (eventOnly ? 2 : 0) + fold).texture;
        mesh.material.color.setRGB(1, 1 + event * .13, 1 - event * .10);
        mesh.material.opacity = power * (1 - .15 * event * (1 - pulse));
      } else {
        mesh.material.color.setScalar(1 + .40 * event);
        mesh.material.opacity = power * lerp(pulse, .58 + .42 * pulse, event);
      }
      this.placeBillboard(mesh, dx, y, dz, size, size, Math.cos(time * 2.2) * .24 * motion);
    }
  }

  private animateWeather(state: FarmState, t: number) {
    const ripple = this.effectMaterial(this.atlas.decoration("ripple"));
    ripple.opacity = .56 + .2 * this.rainAmount - this.nightAmount * .19;
    const clearLight = (1 - this.nightAmount * .92) * (1 - this.rainAmount * .76);
    for (const { mesh, x, z, phase, narrow } of this.pondRipples) {
      const wave = .5 + .5 * Math.sin((this.reducedMotion ? 0 : t * (narrow ? 1.8 : .93)) + phase);
      const size = narrow ? .10 + wave * .064 : .53 + wave * .13 + this.floodAmount * .09;
      if (!narrow) {
        const glint = this.reducedMotion ? .28 : wave ** 4;
        mesh.material.opacity = .25 + clearLight * (.10 + .48 * glint);
      }
      this.layFlat(mesh, x, z, size, size * (narrow ? .58 : .95), narrow ? .018 : .035,
        narrow ? .25 * Math.sin(phase) : Math.PI / 4 + .16 * Math.sin(phase));
    }
    const count = Math.floor(this.rainSeeds.length * this.rainAmount);
    this.rain.visible = count > 0 && !this.reducedMotion && state.clock.season !== "winter";
    if (this.rain.visible) {
      const span = clamp(this.span * 1.44, 16, WORLD_SIZE + 5);
      const attributes = this.rain.geometry.getAttribute("position");
      const wind = clamp(state.clock.windStrength, 0, 1);
      const intensity = clamp(this.rainAmount + .26 * this.stormAmount, 0, 1);
      const anchorX = clamp(this.center.x - span / 2, -2, Math.max(-2, WORLD_SIZE + 2 - span));
      const anchorZ = clamp(this.center.z - span / 2, -2, Math.max(-2, WORLD_SIZE + 2 - span));
      const tilt = .12 + wind * .41;
      this.rain.material.opacity = intensity * .56;
      for (let i = 0; i < count; i++) {
        const drop = this.rainSeeds[i];
        const progress = (drop.age + t * drop.speed) % 1;
        const altitude = (1 - progress) * (6.7 + this.stormAmount * 2.4);
        const x = anchorX + drop.x * span - tilt * altitude;
        const z = anchorZ + drop.z * span + .09 * altitude;
        const floor = this.terrain.height(x, z);
        const length = .42 + intensity * .36;
        attributes.setXYZ(i * 2, x, floor + altitude, z);
        attributes.setXYZ(i * 2 + 1, x - tilt * length, floor + altitude + length, z + .09 * length);
      }
      this.rain.geometry.setDrawRange(0, count * 2);
      attributes.needsUpdate = true;
      for (const [i, mesh] of this.rainSplashes.entries()) {
        const drop = this.rainSeeds[i * 8];
        const progress = (drop.age + t * drop.speed) % 1;
        const x = anchorX + drop.x * span, z = anchorZ + drop.z * span;
        const age = progress / .23;
        mesh.visible = i * 8 < count && age < 1 && x >= 0 && x < WORLD_SIZE && z >= 0 && z < WORLD_SIZE;
        if (mesh.visible) this.layFlat(mesh, x, z, .12 + age * .37, .12 + age * .37, .047, i * 2);
      }
    } else {
      for (const ring of this.rainSplashes) ring.visible = false;
    }

    this.animateFlights(t);
    this.animateSeason(state, t);
    this.animateBees(state, t);
  }

  private animateSeason(state: FarmState, t: number) {
    const season = state.clock.season ?? "spring";
    const blowingSnow = this.blizzardAmount > .035;
    const winter = season === "winter" || blowingSnow;
    const wind = clamp(state.clock.windStrength, 0, 1);
    const [windX, windZ] = WIND_VECTOR[state.clock.windDirection ?? "E"];
    const time = state.clock.timeOfDay;
    const count = this.reducedMotion ? 0 : winter
      ? Math.round(48 + Math.max(this.rainAmount * 20, this.blizzardAmount * 80))
      : season === "summer" || this.rainAmount > .5 ? 0 : season === "spring" ? 30 : 42;
    if (count) {
      const art = winter ? "snow" : SEASONAL_FLAKES[season === "summer" ? "spring" : season];
      const span = clamp(this.span * 1.42, 14, WORLD_SIZE + 4);
      const spanX = this.center.x - span / 2, spanZ = this.center.z - span / 2;
      for (const [i, { mesh, x, z, phase, size }] of this.falling.entries()) {
        mesh.visible = i < count;
        if (!mesh.visible) continue;
        const wisp = blowingSnow && i >= 18 && i % 6 === 0;
        const rate = (winter ? .20 + this.blizzardAmount * (wisp ? .35 : .24) : season === "spring" ? .105 : .17) * size;
        const age = (phase + t * rate) % 1;
        const curl = t * (1.32 + this.blizzardAmount * 2.3) + phase * TAU + age * this.blizzardAmount * 3;
        const sway = Math.sin(curl) * (winter ? .32 : .57);
        const drift = (1.14 + wind * 2.7) * age;
        const gust = age * this.blizzardAmount * (4.4 + wind * 3.4);
        const swirl = Math.cos(curl) * this.blizzardAmount * .72;
        const px = spanX + x * span + drift + sway + gust * windX - swirl * windZ;
        const pz = spanZ + z * span - drift * .32 + sway * .27 + gust * windZ + swirl * windX;
        if (px < 0 || pz < 0 || px >= WORLD_SIZE || pz >= WORLD_SIZE) {
          mesh.visible = false;
          continue;
        }
        const sprite = this.atlas.decoration(wisp ? "snow_wisp" : art, !winter && season === "autumn" ? i % 2 : 0);
        mesh.material = this.effectMaterial(sprite);
        mesh.material.opacity = wisp ? this.blizzardAmount * (.76 - this.nightAmount * .18)
          : winter ? .84 - this.nightAmount * .20 : (.82 - this.rainAmount * .47) * (1 - this.nightAmount * .44);
        const height = (1 - age) * (winter ? 5.6 + this.blizzardAmount * 1.2 : 3.5);
        const width = size * (wisp ? 2.05 : winter ? .19 + this.blizzardAmount * .07 : season === "spring" ? .23 : .28);
        this.placeBillboard(mesh, px, this.terrain.height(px, pz) + .12 + height, pz, width, wisp ? width * .65 : width,
          wisp ? (windX - windZ) * -.19 + sway * .31 : phase * TAU + t * (winter ? .28 : .8));
      }
    } else {
      for (const { mesh } of this.falling) mesh.visible = false;
    }

    const dawn = season === "spring" && time < .34
      ? THREE.MathUtils.smoothstep(time, .185, .244) * (1 - THREE.MathUtils.smoothstep(time, .274, .34)) : 0;
    const fog = this.fogAmount;
    const mist = Math.max(fog, dawn * (1 - .54 * this.rainAmount));
    const haze = this.atlas.decoration(fog > .06 ? "fog_haze" : "frost_haze");
    for (const { mesh, tile } of this.frostPatches) {
      mesh.visible = mist > .008;
      if (!mesh.visible) continue;
      const phase = tile.x * .57 + tile.z * 1.69;
      const drift = (.27 + fog * .39) * Math.sin(t * .47 + phase);
      const x = tile.x + .5 + drift, z = tile.z + .5 - drift * .32;
      mesh.material = this.effectMaterial(haze);
      mesh.material.opacity = mist * (.66 - this.blizzardAmount * .13);
      this.placeBillboard(mesh, x, this.terrain.height(x, z) + .21 + fog * .17, z,
        3.9 + fog * 2.3 + Math.sin(phase) * .85, 1.18 + fog * .76);
    }
  }

  private animateBees(state: FarmState, t: number) {
    const time = state.clock.timeOfDay;
    const count = !this.reducedMotion && time >= .32 && time < .74 && this.rainAmount < .18 && this.nightAmount < .22
      && this.blizzardAmount < .15 && this.fogAmount < .65
      ? this.beeRoutes.length : 0;
    for (let i = 0; i < count; i++) {
      const { bloom, target, phase, bloomHeight, targetHeight } = this.beeRoutes[i];
      const hover = t * (1.21 + .09 * Math.sin(phase)) + phase;
      const progress = .5 - .5 * Math.cos(hover);
      const dx = target.x - bloom.x, dz = target.z - bloom.z;
      const length = Math.hypot(dx, dz);
      const loop = Math.sin(hover) * (.22 + .065 * length);
      const x = bloom.x + .5 + progress * dx - dz / length * loop + Math.sin(hover * 4) * .08;
      const z = bloom.z + .5 + progress * dz + dx / length * loop + Math.cos(hover * 5) * .08;
      const y = this.terrain.height(x, z) + lerp(bloomHeight, targetHeight, progress)
        + Math.sin(progress * Math.PI) * (.23 + .12 * length) + .08 * Math.cos(hover * 5);
      const art = this.atlas.decoration("bee", Math.sin(t * 56 + phase) > 0 ? 1 : 0);
      const bee = this.bees[i] ??= this.effect(art, this.figureRoot);
      bee.material = this.effectMaterial(art);
      bee.material.color.copy(this.tint);
      const facing = Math.sign((dx - dz) * Math.sin(hover) - (dx + dz) / length * Math.cos(hover));
      this.placeBillboard(bee, x, y, z, .24 * (facing || 1), .24, Math.sin(hover * 3) * .15);
    }
    for (let i = count; i < this.bees.length; i++) this.bees[i].visible = false;
  }

  private overlayMesh(pool: ArtMesh[], index: number, art: StyleBSprite) {
    let mesh = pool[index];
    if (!mesh) {
      mesh = this.effect(art, this.overlayRoot);
      mesh.renderOrder = 5;
      pool.push(mesh);
    }
    const material = this.effectMaterial(art);
    if (mesh.material !== material) mesh.material = material;
    mesh.geometry = this.geometry(art.pivotY);
    return mesh;
  }

  private planGhostArt(state: FarmState, plan: FarmPlan, ditches: ReadonlySet<number>, hedges: ReadonlySet<number>) {
    if (plan.kind === "ditch") return this.ditchBlueprint(state, plan.x, plan.z, ditches);
    if (plan.kind === "hedgerow") return this.atlas.structure("hedgerow", false, false, "spring", {
      hedgeLinks: this.hedgeLinks(state, plan.x, plan.z, hedges),
    });
    if (plan.kind === "fence") return this.atlas.structure("fence");
    if (plan.kind === "gate") return this.atlas.rails(true);
    if (plan.kind === "plant" && plan.cropId) return this.atlas.crop(plan.cropId, 0, 0);
    if (plan.kind === "place_machinery" && plan.machineryId) return this.atlas.structure(plan.machineryId);
    if (plan.kind === "stock_fish") return this.atlas.fish(plan.fishSpecies ?? DEFAULT_FISH);
    if (plan.kind === "operate_machine") return this.atlas.decoration("machine_sparkle");
    return null;
  }

  private fishBlueprint(mesh: ArtMesh, art: StyleBSprite, x: number, z: number, t: number, lift: number) {
    const phase = t * 1.9 + x * .81 + z * .64;
    mesh.material.map = art.texture;
    mesh.material.opacity = .52 + .06 * Math.sin(t * 1.9);
    mesh.material.color.set("#a5f3de");
    mesh.geometry = this.geometry(art.pivotY);
    this.layFlat(mesh, x + .09 * Math.sin(phase), z + .07 * Math.cos(phase * 2), .63, .43, lift,
      -.42 + .26 * Math.sin(phase));
  }

  private canStockFish(state: FarmState, tile: FarmTile | null) {
    return tile?.ground === "water" && !tile.fish && state.unlockedParcels.includes(tile.parcelId)
      && !(state.plans ?? []).some(plan => plan.x === tile.x && plan.z === tile.z && plan.kind === "stock_fish");
  }

  private placePondGhost(index: number, tool: PondTool, x: number, z: number, opacity: number) {
    const art = this.atlas.pondBlueprint(tool);
    const ghost = this.pondGhosts[index] ?? (this.pondGhosts[index] = this.makeGroundMark(art, .064, 2));
    this.placeGroundMark(ghost, art, x + .5, z + .5, 1, opacity);
  }

  private placementFootprint(state: FarmState, type: MachineryId | "warehouse", x: number, z: number,
    frames: GroundMesh[], index: number, lift: number) {
    const { w, h } = getStructureFootprint(type);
    let valid = true;
    for (const cell of getFootprintTiles(x, z, w, h)) {
      const tile = getTile(state, cell.x, cell.z);
      const structureOk = type === "warehouse"
        ? (!tile?.structure || tile.structure.type === "warehouse")
        : (!tile?.structure || isClearableNature(tile));
      const allowed = Boolean(tile && state.unlockedParcels.includes(tile.parcelId) && tile.ground !== "water"
        && !tile.crop && !tile.fish && structureOk && (type !== "tractor" || (tile.enclosureId == null && tile.ground !== "soil")));
      valid &&= allowed;
      const edges = Number(cell.x === x) | (Number(cell.x === x + w - 1) << 1)
        | (Number(cell.z === z) << 2) | (Number(cell.z === z + h - 1) << 3);
      const art = this.atlas.placementCell(allowed, edges);
      const frame = frames[index] ?? (frames[index] = this.makeGroundMark(art, lift, 4));
      const anchor = tile?.structure ? resolveStructureAnchor(state, cell.x, cell.z) : null;
      const pad = anchor ? this.tileArt.get(tileIndex(anchor.x, anchor.z))?.pad : undefined;
      this.applyFoundation(frame, pad);
      frame.renderOrder = lift > .05 ? 5 : 4;
      this.placeGroundMark(frame, art, cell.x + .5, cell.z + .5, 1, 1, true);
      index++;
    }
    return { w, h, valid, index };
  }

  private placeBuildingGhost(ghost: ArtMesh, type: MachineryId | "warehouse", x: number, z: number, w: number, h: number, valid: boolean) {
    const art = this.atlas.placementBuilding(type);
    const scale = buildingScale(type, w, h);
    const centerX = x + w / 2, centerZ = z + h / 2;
    ghost.material.map = art.texture;
    ghost.material.color.set(valid ? "#ffebbe" : "#e28169");
    ghost.material.opacity = valid ? .68 : .62;
    ghost.geometry = this.geometry(art.pivotY);
    const ground = w * h > 1 ? this.foundationHeight(x, z, w, h, type === "fishing_booth")
      : this.terrain.height(centerX, centerZ);
    this.placeBillboard(ghost, centerX, ground + .044, centerZ, art.pixelWidth * scale, art.pixelHeight * scale);
  }

  private updatePlans(state: FarmState, plans: FarmPlan[], t: number) {
    let frameIndex = 0;
    let ghostIndex = 0;
    let pondGhostIndex = 0;
    const ditches = new Set<number>(), hedges = new Set<number>();
    for (const { kind, x, z } of plans) {
      if (kind === "ditch") ditches.add(tileIndex(x, z));
      if (kind === "hedgerow") hedges.add(tileIndex(x, z));
    }
    for (const plan of plans) {
      const { x, z, kind } = plan;
      const fish = kind === "stock_fish", machine = kind === "operate_machine";
      const tile = fish || machine ? getTile(state, x, z) : null;
      if ((fish && tile?.ground !== "water") || (machine && !tile?.structure)) continue;
      const placement = kind === "place_machinery" && plan.machineryId
        ? this.placementFootprint(state, plan.machineryId, x, z, this.planFrames, frameIndex, .041) : null;
      if (placement) frameIndex = placement.index;
      else {
        const frameArt = this.atlas.planFrame(fish || machine || kind === "demolish" ? kind : "default");
        let frame = this.planFrames[frameIndex++];
        if (!frame) {
          frame = this.makeGroundMark(frameArt, .041, 1);
          this.planFrames.push(frame);
        }
        const opacity = plan.kind !== "demolish" && plan.claimedByFarmerId
          ? (this.reducedMotion ? .96 : .86 + .13 * Math.sin(t * 2.9 + x * .25 + z * .3))
          : .94;
        const anchor = resolveStructureAnchor(state, x, z);
        this.applyFoundation(frame, anchor ? this.tileArt.get(tileIndex(anchor.x, anchor.z))?.pad : undefined);
        frame.renderOrder = 1;
        this.placeGroundMark(frame, frameArt, x + .5, z + .5, 1, opacity);
      }

      if (isPondTool(kind)) {
        this.placePondGhost(pondGhostIndex++, kind, x, z, .48);
        continue;
      }
      const art = this.planGhostArt(state, plan, ditches, hedges);
      if (!art) continue;
      let ghost = this.planGhosts[ghostIndex++];
      if (!ghost) {
        ghost = this.effect(art, this.overlayRoot);
        ghost.material = ghost.material.clone();
        ghost.renderOrder = 3;
        this.planGhosts.push(ghost);
      }
      ghost.material.map = art.texture;
      ghost.geometry = this.geometry(art.pivotY);
      const scale = plan.kind === "gate" ? .012 : plan.kind === "fence" ? .014
        : plan.kind === "hedgerow" ? HEDGE_SCALE : .018;
      const { w, h } = tile?.structure ? placedFootprint(tile.structure) : { w: 1, h: 1 };
      const centerX = x + w / 2, centerZ = z + h / 2;
      const y = this.terrain.height(centerX, centerZ) + .05;
      if (placement && plan.machineryId) {
        this.placeBuildingGhost(ghost, plan.machineryId, x, z, placement.w, placement.h, placement.valid);
      } else if (kind === "ditch") {
        ghost.material.color.set("#bfe3ca");
        ghost.material.opacity = .74;
        this.layFlat(ghost, centerX, centerZ, 1, 1, .052);
      } else if (fish) {
        this.fishBlueprint(ghost, art, centerX, centerZ, t, .055);
      } else if (machine && tile?.structure) {
        const machineType = tile.structure.type;
        const height = (machineType === "windmill" ? 128 : this.atlas.structure(machineType).pixelHeight)
          * buildingScale(machineType, w, h);
        const pulse = .5 + .5 * Math.sin(t * 2.9 + x * .25 + z * .3);
        ghost.material.color.set("#ffdf96");
        ghost.material.opacity = .67 + .18 * pulse;
        const size = .43 + pulse * .11;
        this.placeBillboard(ghost, centerX + .21, y + height, centerZ + .21, size, size);
      } else {
        ghost.material.color.set("#ffe7b4");
        ghost.material.opacity = .58;
        this.placeBillboard(ghost, centerX, y, centerZ, art.pixelWidth * scale, art.pixelHeight * scale);
      }
    }
    for (let i = frameIndex; i < this.planFrames.length; i++) this.planFrames[i].visible = false;
    for (let i = ghostIndex; i < this.planGhosts.length; i++) this.planGhosts[i].visible = false;
    return pondGhostIndex;
  }

  private placeActorMark(mark: GroundMesh, art: StyleBSprite, mesh: ArtMesh, farmer: boolean, opacity: number) {
    const size = farmer ? 1.26 : Math.max(.88, .25 + Math.abs(mesh.scale.x) * .72);
    this.placeGroundMark(mark, art, mesh.position.x, mesh.position.z, size, opacity);
  }

  private updateSelection(state: FarmState) {
    this.selectionMark.visible = false;
    this.applyFoundation(this.selectionMark);
    const target = this.options.selectedTarget;
    if (!target) return;
    if (target.kind === "merchant") {
      const mesh = this.merchant?.mesh;
      if (mesh?.visible) {
        this.placeGroundMark(this.selectionMark, this.selectionRingArt, mesh.position.x, mesh.position.z,
          2.25, mesh.material.opacity);
      }
      return;
    }
    if (target.kind === "building" || target.kind === "field") {
      const tile = target.kind === "building"
        ? resolveStructureAnchor(state, target.x, target.z) : getTile(state, target.x, target.z);
      if (tile) {
        const { w, h } = target.kind === "building" && tile.structure ? placedFootprint(tile.structure) : { w: 1, h: 1 };
        this.applyFoundation(this.selectionMark, this.tileArt.get(tileIndex(tile.x, tile.z))?.pad);
        this.placeGroundMark(this.selectionMark, this.selectionFrameArt, tile.x + w / 2, tile.z + h / 2,
          w + .14, 1, false, h + .14);
      }
      return;
    }
    const figure = target.kind === "companion" ? this.companionArt.get(target.id)?.figure
      : target.kind === "animal" ? this.animalArt.get(target.id)?.figure : this.farmers.get(target.id)?.figure;
    if (figure?.mesh.visible) {
      this.placeActorMark(this.selectionMark, this.selectionRingArt, figure.mesh, target.kind === "farmer", 1);
    }
  }

  private updateFocusCue(state: FarmState) {
    this.focusMark.visible = false;
    const cue = this.focusCue;
    if (!cue) return;
    const age = this.elapsed - cue.startedAt;
    if (age >= 1.45 || cue.farm !== this.worldKey) {
      this.focusCue = null;
      return;
    }
    const tile = resolveStructureAnchor(state, Math.floor(cue.x), Math.floor(cue.z));
    const pad = tile && this.tileArt.get(tileIndex(tile.x, tile.z))?.pad;
    this.applyFoundation(this.focusMark, pad ?? undefined);
    const size = clamp(48 * this.span / this.height, 1.38, 2.8);
    const scale = this.reducedMotion ? 1 : 1 + .22 * (1 - THREE.MathUtils.smoothstep(age, 0, .34));
    const opacity = this.reducedMotion ? 1 : 1 - THREE.MathUtils.smoothstep(age, .77, 1.45);
    this.placeGroundMark(this.focusMark, this.focusArt, cue.x, cue.z, size * scale, opacity);
  }

  private updateCarryPreview(state: FarmState, carriedId: string | null, tile: FarmTile | null, t: number) {
    this.carriedAnimal.visible = this.carryShadow.visible = this.dropMark.visible = false;
    if (!carriedId || !tile) return;
    const animal = state.animals.find(item => item.id === carriedId);
    const figure = this.animalArt.get(carriedId)?.figure;
    if (!animal || !figure) return;

    const x = tile.x + .5, z = tile.z + .5;
    // Dropping moves the animal into the destination's enclosure, if it has one.
    const valid = canAnimalOccupy(state, { ...animal, enclosureId: tile.enclosureId }, tile.x, tile.z);
    const ring = !valid ? this.dropArt.invalid : tile.enclosureId != null ? this.dropArt.pen : this.dropArt.open;
    this.placeGroundMark(this.dropMark, ring, x, z, 1.13, 1);

    const bob = this.reducedMotion ? 0 : Math.sin(t * 4.2);
    const idle = this.atlas.animal(animal.species, "idle", tileVariant(animal.variantSeed), animal.isBaby);
    const size = Math.abs(figure.mesh.scale.x) / figure.art.pixelWidth;
    const width = idle.pixelWidth * size;
    const lift = tile.ground === "water" ? FISH_SURFACE_HEIGHT : 0;
    this.carriedAnimal.material.map = idle.texture;
    this.carriedAnimal.geometry = this.geometry(idle.pivotY);
    this.placeBillboard(this.carriedAnimal, x, this.terrain.height(x, z) + lift + .55 + .055 * bob, z,
      width * Math.sign(figure.mesh.scale.x), idle.pixelHeight * size);

    const shadowWidth = width * .39, shadowDepth = Math.max(.16, width * .17);
    this.carryShadow.material.uniforms.uPool.value.set(x, z, shadowWidth, shadowDepth);
    this.carryShadow.material.uniforms.uLift.value = .026 + lift;
    this.carryShadow.material.uniforms.uIntensity.value = .42 - .035 * bob;
    const reach = Math.hypot(shadowWidth, shadowDepth) * Math.SQRT1_2;
    this.placeGroundDecal(this.carryShadow, x - reach, z - reach, x + reach, z + reach);
  }

  private updateOverlays(state: FarmState, t: number, carriedId: string | null) {
    const hover = this.hoverTile;
    const tool = this.options.getTool();
    const plans = state.plans ?? [];
    let pondGhostIndex = this.updatePlans(state, plans, t);
    const pondTool = isPondTool(tool) ? tool : null;
    const plot = hover && getTile(state, hover.x, hover.z);
    this.updateSelection(state);
    this.updateFocusCue(state);
    this.updateCarryPreview(state, carriedId, plot, t);
    const stocking = tool === "fish";
    const fishArt = stocking ? this.atlas.fish(this.options.selectedFish ?? DEFAULT_FISH) : null;
    const fishFrame = stocking ? this.atlas.planFrame("stock_fish") : null;
    const paint = this.drag?.paint;
    const showingRange = paint?.crossedTile && paint.tool === tool && this.canPaint(tool);
    this.hoverMark.visible = Boolean(plot && !carriedId && !showingRange && (!stocking || plot.ground === "water"));
    this.ghost.visible = false;
    let footprintCount = 0;
    const placing = tool === "machinery" || tool === "building";
    const movingWarehouse = Boolean(this.options.movingWarehouse);
    if (hover && !carriedId && (movingWarehouse || placing) && !this.options.isVisiting()) {
      const type: MachineryId | "warehouse" = movingWarehouse ? "warehouse" : this.options.getPlacementMachinery();
      const footprint = this.placementFootprint(state, type, hover.x, hover.z, this.placementFrames, 0, .061);
      footprintCount = footprint.index;
      this.hoverMark.visible = false;
      this.placeBuildingGhost(this.ghost, type, hover.x, hover.z, footprint.w, footprint.h, footprint.valid);
    }
    for (let i = footprintCount; i < this.placementFrames.length; i++) this.placementFrames[i].visible = false;
    if (plot && this.hoverMark.visible) {
      const x = plot.x + .5, z = plot.z + .5;
      const inspecting = tool === "none";
      const target = this.options.selectedTarget;
      const pick = inspecting ? this.hoverPick : null;
      const actor = pick?.animalId ? this.animalArt.get(pick.animalId)
        : pick?.companionId ? this.companionArt.get(pick.companionId)
          : pick?.farmerId ? this.farmers.get(pick.farmerId) : undefined;
      const anchor = inspecting ? resolveStructureAnchor(state, plot.x, plot.z) ?? plot : plot;
      const { w, h } = inspecting && anchor.structure ? placedFootprint(anchor.structure) : { w: 1, h: 1 };
      if (actor?.figure.mesh.visible) {
        const alreadySelected = (target?.kind === "animal" && target.id === pick?.animalId)
          || (target?.kind === "companion" && target.id === pick?.companionId)
          || (target?.kind === "farmer" && target.id === pick?.farmerId);
        this.hoverMark.visible = !alreadySelected;
        if (this.hoverMark.visible) {
          this.applyFoundation(this.hoverMark);
          this.placeActorMark(this.hoverMark, this.hoverRingArt, actor.figure.mesh, Boolean(pick?.farmerId), .86);
        }
      } else if (inspecting && (target?.kind === "field" || target?.kind === "building") && target.x === anchor.x && target.z === anchor.z) {
        this.hoverMark.visible = false;
      } else {
        this.applyFoundation(this.hoverMark, this.tileArt.get(tileIndex(anchor.x, anchor.z))?.pad);
        this.placeGroundMark(this.hoverMark, fishFrame ?? (inspecting ? this.inspectArt : this.hoverArt),
          anchor.x + w / 2, anchor.z + h / 2, w, 1, false, h);
      }
      const unlocked = state.unlockedParcels.includes(plot.parcelId);
      if (fishArt && !this.options.isVisiting() && this.canStockFish(state, plot)) {
        this.fishBlueprint(this.ghost, fishArt, x, z, t, .061);
      } else if (pondTool && this.canPaint(pondTool) && canShapePond(state, plot, pondTool)) {
        this.placePondGhost(pondGhostIndex++, pondTool, plot.x, plot.z, .72);
      } else if ((tool === "ditch" || tool === "hedgerow") && !this.options.isVisiting() && unlocked
        && plot.ground !== "water"
        && (tool === "ditch" ? !plot.hasDitch && !structureBlocksDitch(plot) : !plot.structure && !plot.crop)) {
        const art = tool === "ditch" ? this.ditchBlueprint(state, plot.x, plot.z, EMPTY_TILE_SET)
          : this.atlas.structure("hedgerow", false, false, "spring", { hedgeLinks: this.hedgeLinks(state, plot.x, plot.z) });
        this.ghost.material.map = art.texture;
        this.ghost.material.color.set("#ffe8bb");
        this.ghost.material.opacity = .65;
        this.ghost.geometry = this.geometry(art.pivotY);
        if (tool === "ditch") this.layFlat(this.ghost, x, z, 1, 1, .064);
        else {
          const scale = HEDGE_SCALE;
          this.placeBillboard(this.ghost, x, this.terrain.height(x, z) + .045, z,
            art.pixelWidth * scale, art.pixelHeight * scale);
        }
      } else if (tool === "plant" && !this.options.isVisiting() && unlocked && plot.ground === "soil" && !plot.crop && !plot.structure
        && !plans.some(plan => plan.x === plot.x && plan.z === plot.z && plan.kind === "plant")) {
        const entry = this.atlas.crop(this.options.getCrop(), 0, 0);
        this.ghost.material.map = entry.texture;
        this.ghost.material.color.set("#fff");
        this.ghost.material.opacity = .68;
        this.ghost.geometry = this.geometry(entry.pivotY);
        this.placeBillboard(this.ghost, x, this.terrain.height(x, z) + .05, z, entry.pixelWidth * .018, entry.pixelHeight * .018);
      }
    }

    const lineTool = tool === "ditch" || tool === "hedgerow";
    const pendingLine = showingRange && lineTool
      ? new Set(this.paintTiles.map(tile => tileIndex(tile.x, tile.z))) : null;
    let index = 0;
    for (; showingRange && index < this.paintTiles.length; index++) {
      const tile = this.paintTiles[index];
      const mesh = this.overlayMesh(this.paintMarks, index, fishFrame ?? this.dragArt);
      this.layFlat(mesh, tile.x + .5, tile.z + .5, 1, 1, .058);
      if (fishArt) {
        const ghost = this.overlayMesh(this.paintGhosts, index, fishArt);
        this.fishBlueprint(ghost, fishArt, tile.x + .5, tile.z + .5, t, .064);
      } else if (pondTool) {
        this.placePondGhost(pondGhostIndex++, pondTool, tile.x, tile.z, .72);
      } else if (pendingLine) {
        const x = tile.x + .5, z = tile.z + .5;
        if (tool === "ditch") {
          const art = this.ditchBlueprint(state, tile.x, tile.z, pendingLine);
          this.layFlat(this.overlayMesh(this.paintGhosts, index, art), x, z, 1, 1, .067);
        } else {
          const art = this.atlas.structure("hedgerow", false, false, "spring", {
            hedgeLinks: this.hedgeLinks(state, tile.x, tile.z, pendingLine),
          });
          const scale = HEDGE_SCALE;
          this.placeBillboard(this.overlayMesh(this.paintGhosts, index, art), x, this.terrain.height(x, z) + .045, z,
            art.pixelWidth * scale, art.pixelHeight * scale);
        }
      }
    }
    for (let i = index; i < this.paintMarks.length; i++) this.paintMarks[i].visible = false;
    for (let i = fishArt || pendingLine ? index : 0; i < this.paintGhosts.length; i++) this.paintGhosts[i].visible = false;
    for (let i = pondGhostIndex; i < this.pondGhosts.length; i++) this.pondGhosts[i].visible = false;

    index = 0;
    for (const task of state.player.taskQueue) {
      const mesh = this.overlayMesh(this.taskMarks, index++, this.pathArt);
      this.layFlat(mesh, task.tx + .5, task.tz + .5, .35, .35, .062, .5);
    }
    const active = state.player.activeTask;
    if (active && !active.planId) {
      const mesh = this.overlayMesh(this.taskMarks, index++, this.activeArt);
      const size = .75 + .11 * Math.sin(t * 4.3);
      const animal = active.animalId && state.animals.find(item => item.id === active.animalId);
      this.layFlat(mesh, animal ? animal.x : active.tx + .5, animal ? animal.z : active.tz + .5, size, size, .066);
      for (let i = 0; i < state.player.path.length; i += 2) {
        const path = state.player.path[i];
        const next = state.player.path[i + 1];
        const heading = next ? Math.atan2(next.x - path.x, path.z - next.z) : .5;
        this.layFlat(this.overlayMesh(this.taskMarks, index++, this.pathArt), path.x, path.z, .25, .25, .062, heading);
      }
    }
    for (let i = index; i < this.taskMarks.length; i++) this.taskMarks[i].visible = false;

    this.penTint.visible = tool === "fence" || tool === "gate";
    const gaps = this.penTint.visible ? state.enclosure.openGaps : [];
    for (const [i, gap] of gaps.entries()) {
      const mesh = this.overlayMesh(this.gapMarks, i, this.gapArt);
      const size = .76 + .075 * Math.sin(t * 3 + i * .7);
      this.layFlat(mesh, gap.x + .5, gap.z + .5, size, size, .054);
    }
    for (let i = gaps.length; i < this.gapMarks.length; i++) this.gapMarks[i].visible = false;
  }

  private render = (now: number) => {
    const state = this.options.getState();
    const carriedId = this.carriedAnimalId();
    const dt = Math.min(.1, Math.max(0, (now - this.previousTime) / 1000));
    this.previousTime = now;
    this.elapsed += dt;
    const t = this.elapsed * (this.reducedMotion ? .35 : 1);
    if (this.elapsed - this.lastWorldUpdate > .09 || this.worldKey !== state.id + "/" + state.seed) {
      this.syncWorld(state);
      this.lastWorldUpdate = this.elapsed;
    }

    const cameraResponse = this.panning ? 21 : 12;
    this.span = damp(this.span, this.targetSpan, cameraResponse, dt);
    if (!this.panning && this.panVelocity.lengthSq() > 4) {
      this.pan(this.panVelocity.x * dt, this.panVelocity.y * dt);
      this.panVelocity.multiplyScalar(Math.exp(-dt * 9));
    }
    this.panWithKeys(dt);
    this.center.lerp(this.target, 1 - Math.exp(-dt * cameraResponse));
    this.placeCamera();
    this.animateLight(state, dt, t);
    this.animateTiles(state, t, dt);
    this.basketRoutes.animate(t, this.reducedMotion);
    this.chronicleLayer.sync(state, (x, z) => this.terrain.height(x, z), t, this.reducedMotion);
    this.animateAnimals(state, t, dt, carriedId);
    this.animateCompanions(state, t, dt);
    this.animateWildlife(state, t, dt);
    this.animateTransit(state, t);
    this.animateFarmers(state, t, dt);
    this.animateVillage(state, t, dt);
    this.animateWorldEvents(state, t, dt);
    this.animateWeather(state, t);
    if (this.pointerOver && (!this.drag || carriedId) && !this.panning && now - this.lastHoverRefresh >= 90) {
      this.lastHoverRefresh = now;
      const actors = !carriedId && this.options.getTool() !== "fish";
      if (actors) {
        for (const { figure } of this.farmers.values()) figure.mesh.updateWorldMatrix(true, false);
        for (const { figure } of this.animalArt.values()) figure.mesh.updateWorldMatrix(true, false);
        for (const { figure } of this.companionArt.values()) figure.mesh.updateWorldMatrix(true, false);
      }
      const picked = this.pick(this.pointer.x, this.pointer.y, actors);
      this.notifyHover(picked);
      this.renderer.domElement.style.cursor = picked ? (carriedId ? "grabbing" : "crosshair") : "";
    }
    this.updateOverlays(state, t, carriedId);
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.render);
  };

  private hitAlpha(art: StyleBSprite, uv: THREE.Vector2 | undefined, padding = 0) {
    if (!uv) return true;
    const canvas = art.texture.image as HTMLCanvasElement;
    art.pixels ??= canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
    const pixels = art.pixels;
    if (!pixels) return true;
    const x = clamp(Math.floor(uv.x * canvas.width), 0, canvas.width - 1);
    const y = clamp(Math.floor((1 - uv.y) * canvas.height), 0, canvas.height - 1);
    if (pixels[(x + y * canvas.width) * 4 + 3] >= 88) return true;
    if (!padding) return false;
    const right = Math.min(canvas.width - 1, x + padding), bottom = Math.min(canvas.height - 1, y + padding);
    for (let py = Math.max(0, y - padding); py <= bottom; py++) {
      for (let px = Math.max(0, x - padding); px <= right; px++) {
        if (pixels[(px + py * canvas.width) * 4 + 3] >= 88) return true;
      }
    }
    return false;
  }

  private pick(clientX: number, clientY: number, actors = true, touch = false): Pick | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
    this.cursor.set(2 * (clientX - rect.left) / rect.width - 1, -2 * (clientY - rect.top) / rect.height + 1);
    this.raycaster.setFromCamera(this.cursor, this.camera);
    const ground = this.raycaster.intersectObject(this.terrain.surface, false)[0];
    const state = this.options.getState();
    if (actors) {
      const hitboxes = [...this.farmers.values(), ...this.animalArt.values(), ...this.companionArt.values()]
        .map(({ figure }) => figure.mesh).filter(mesh => mesh.visible);
      if (this.merchant?.mesh.visible && state.merchantCart) {
        this.merchant.mesh.updateWorldMatrix(true, false);
        hitboxes.push(this.merchant.mesh);
      }
      for (const hit of this.raycaster.intersectObjects(hitboxes, false)) {
        if (ground && hit.distance > ground.distance + .06) break;
        if (this.merchant && hit.object === this.merchant.mesh && state.merchantCart) {
          if (this.hitAlpha(this.merchant.art, hit.uv, touch ? 16 : 3)) {
            const { x, z } = state.merchantCart;
            return { tile: { x, z }, merchantClicked: true };
          }
          continue;
        }
        const { farmerId, animalId, companionId } = hit.object.userData as ActorPick;
        const entry = farmerId ? this.farmers.get(farmerId)
          : companionId ? this.companionArt.get(companionId) : this.animalArt.get(animalId ?? "");
        if (!entry || !this.hitAlpha(entry.figure.art, hit.uv, touch ? 16 : farmerId ? 6 : companionId ? 4 : 0)) continue;
        const actor = farmerId ? state.farmers?.find(item => item.id === farmerId)
          : companionId ? state.companions?.find(item => item.id === companionId)
            : state.animals.find(item => item.id === animalId);
        if (!actor) continue;
        const x = clamp(Math.floor(actor.x), 0, WORLD_SIZE - 1), z = clamp(Math.floor(actor.z), 0, WORLD_SIZE - 1);
        const identity: ActorPick = farmerId ? { farmerId } : companionId ? { companionId } : { animalId: actor.id };
        return { tile: { x, z }, ...identity };
      }
    }
    if ((this.options.getTool() === "none" || this.options.getTool() === "demolish") && !this.carriedAnimalId()) {
      const surfaces = [...this.tileArt.values()].flatMap(({ group }) =>
        group.children.filter(child => child.userData.buildingAnchor));
      for (const surface of surfaces) surface.updateWorldMatrix(true, false);
      for (const hit of this.raycaster.intersectObjects(surfaces, false)) {
        if (ground && hit.distance > ground.distance + .06) break;
        const anchor = hit.object.userData.buildingAnchor as TilePoint;
        const type = getTile(state, anchor.x, anchor.z)?.structure?.type;
        if (hit.object.userData.foundation || (type && this.hitAlpha(this.atlas.structure(type), hit.uv, 0))) {
          return { tile: anchor };
        }
      }
    }
    if (!ground) return null;
    const x = Math.floor(ground.point.x), z = Math.floor(ground.point.z);
    const tool = this.options.getTool();
    const tile = tool === "none" || tool === "demolish" ? resolveStructureAnchor(state, x, z) : getTile(state, x, z);
    return tile ? { tile: { x: tile.x, z: tile.z } } : null;
  }

  private carriedAnimalId() {
    if (this.options.isVisiting()) return null;
    return this.options.carryingAnimalId ?? null;
  }

  private updateDragDistance(drag: Drag, event: PointerEvent) {
    const threshold = event.pointerType === "touch" ? TOUCH_DRAG_THRESHOLD : MOUSE_DRAG_THRESHOLD;
    drag.moved ||= Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) >= threshold;
  }

  private notifyHover(pick: Pick | null) {
    this.hoverPick = pick;
    const tile = pick?.tile ?? null;
    this.hoverTile = tile;
    const index = tile ? tileIndex(tile.x, tile.z) : null;
    if (this.lastHoverId === index) return;
    this.lastHoverId = index;
    this.options.onHoverTile(tile);
  }

  private pan(dx: number, dy: number, span = this.targetSpan) {
    const scale = span / this.height / Math.SQRT2;
    const vertical = dy * scale / CAMERA_TILT;
    this.panTo(this.target.x - dx * scale - vertical, this.target.z + dx * scale - vertical);
  }

  private panTo(x: number, z: number) {
    // Limit travel on each projected axis as more of the meadow comes into view.
    const horizontalLimit = Math.max(CENTER / 4, CENTER - this.targetSpan * this.width / this.height * Math.SQRT1_2 / 4);
    const depthLimit = Math.max(CENTER / 4, CENTER - this.targetSpan * Math.SQRT1_2 / CAMERA_TILT / 4);
    const across = clamp((x - z) / 2, -horizontalLimit, horizontalLimit);
    const depth = clamp((x + z) / 2 - CENTER, -depthLimit, depthLimit);
    this.focusCue = null;
    this.target.set(
      clamp(CENTER + depth + across, 0, WORLD_SIZE), 0, clamp(CENTER + depth - across, 0, WORLD_SIZE));
  }

  private zoomAt(clientX: number, clientY: number, factor: number) {
    const previous = this.targetSpan;
    this.zoomBy(factor);
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pan(clientX - rect.left - rect.width / 2, clientY - rect.top - rect.height / 2, this.targetSpan - previous);
  }

  private panWithKeys(dt: number) {
    const keys = this.cameraKeys;
    if (!keys.size || this.panning) return;
    const vertical = Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup"));
    const horizontal = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
    const length = Math.hypot(horizontal, vertical);
    if (!length) return;
    const step = this.span * .64 * Math.SQRT1_2 * dt / length;
    this.panTo(this.target.x + (vertical + horizontal) * step, this.target.z + (vertical - horizontal) * step);
  }

  private paintTo(paint: PaintDrag, tile: TilePoint | null) {
    if (tile) paint.end = tile;
    const { anchor, end, tool } = paint;
    paint.crossedTile ||= end.x !== anchor.x || end.z !== anchor.z;
    if (!paint.crossedTile) return;

    const maxOffset = MAX_PAINT_SIDE - 1;
    const endX = clamp(end.x, anchor.x - maxOffset, anchor.x + maxOffset);
    const endZ = clamp(end.z, anchor.z - maxOffset, anchor.z + maxOffset);
    const minX = Math.min(anchor.x, endX), maxX = Math.max(anchor.x, endX);
    const minZ = Math.min(anchor.z, endZ), maxZ = Math.max(anchor.z, endZ);
    const state = this.options.getState();
    this.paintTiles.length = 0;
    if (tool === "ditch" || tool === "hedgerow") {
      // A four-connected staircase gives diagonal drags continuous joints.
      const width = Math.abs(endX - anchor.x), depth = Math.abs(endZ - anchor.z);
      const dx = Math.sign(endX - anchor.x), dz = Math.sign(endZ - anchor.z);
      let col = 0, row = 0;
      for (;;) {
        const x = anchor.x + col * dx, z = anchor.z + row * dz;
        const plot = getTile(state, x, z);
        if (plot && state.unlockedParcels.includes(plot.parcelId) && plot.ground !== "water"
          && (tool === "ditch" ? !plot.hasDitch && !structureBlocksDitch(plot) : !plot.structure && !plot.crop)) {
          this.paintTiles.push({ x, z });
        }
        if (col === width && row === depth) break;
        if (col < width && (row === depth || (col + .5) * depth <= (row + .5) * width)) col++;
        else row++;
      }
      return;
    }
    const pondTool = isPondTool(tool) ? tool : null;
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        if (tool === "fence" && x > minX && x < maxX && z > minZ && z < maxZ) continue;
        const plot = getTile(state, x, z);
        if (!plot) continue;
        if (pondTool) {
          if (!canShapePond(state, plot, pondTool)) continue;
        } else {
          if (!state.unlockedParcels.includes(plot.parcelId)) continue;
          if (tool === "fish" ? !this.canStockFish(state, plot) : plot.ground === "water") continue;
        }
        this.paintTiles.push({ x, z });
      }
    }
  }

  private bindControls() {
    const canvas = this.renderer.domElement;
    const signal = this.lifecycle.signal;
    const clearDrag = () => {
      this.drag = null;
      this.paintTiles.length = 0;
    };
    const startPan = () => {
      this.panning = true;
      this.notifyHover(null);
      clearDrag();
      canvas.style.cursor = "grabbing";
    };
    window.addEventListener("keydown", event => {
      const key = event.key.toLowerCase();
      if (event.altKey || event.ctrlKey || event.metaKey || isEditableTarget(event.target)) return;
      if (!CAMERA_KEYS.has(key)) return;
      event.preventDefault();
      this.cameraKeys.add(key);
    }, { signal });
    window.addEventListener("keyup", event => this.cameraKeys.delete(event.key.toLowerCase()), { signal });
    window.addEventListener("blur", () => this.cameraKeys.clear(), { signal });
    window.addEventListener("focusin", event => {
      if (isEditableTarget(event.target)) this.cameraKeys.clear();
    }, { signal });

    canvas.addEventListener("contextmenu", event => event.preventDefault(), { signal });
    canvas.addEventListener("pointerdown", event => {
      if (event.button !== 0 && event.button !== 1 && event.button !== 2) return;
      const touch = event.pointerType === "touch";
      const position = new THREE.Vector2(event.clientX, event.clientY);
      this.pointerPositions.set(event.pointerId, position);
      if (touch) {
        this.touchPointers.add(event.pointerId);
        this.pointerOver = false;
      }
      this.panVelocity.set(0, 0);
      this.touchPan = false;
      canvas.setPointerCapture(event.pointerId);
      if (event.button === 2 && this.pointerPositions.size === 1) {
        event.preventDefault();
        clearDrag();
        this.rightDrag = { id: event.pointerId, start: position.clone() };
      } else if (event.button === 1 || this.pointerPositions.size > 1) {
        event.preventDefault();
        this.rightDrag = null;
        startPan();
      } else {
        const carrying = this.carriedAnimalId();
        const tool = this.options.getTool();
        const picked = this.pick(event.clientX, event.clientY, !carrying && tool !== "fish", touch);
        const anchor = !carrying && this.canPaint(tool) ? this.pick(event.clientX, event.clientY, false)?.tile : undefined;
        this.drag = { id: event.pointerId, start: position.clone(), moved: false, tile: picked,
          paint: anchor ? { anchor, end: anchor, tool, crossedTile: false } : undefined };
        if (carrying) this.notifyHover(picked);
      }
    }, { signal });

    canvas.addEventListener("pointermove", event => {
      const previous = this.pointerPositions.get(event.pointerId);
      const touch = event.pointerType === "touch";
      if (touch && !previous) return;
      const drag = this.drag?.id === event.pointerId ? this.drag : null;
      if (drag) this.updateDragDistance(drag, event);
      if (previous) {
        let panFrom = previous;
        const right = this.rightDrag;
        if (!this.panning && right?.id === event.pointerId
          && Math.hypot(event.clientX - right.start.x, event.clientY - right.start.y) >= RIGHT_DRAG_THRESHOLD) {
          panFrom = right.start;
          startPan();
        }
        if (!this.panning && drag?.moved && this.options.getTool() === "none" && !this.carriedAnimalId()) {
          panFrom = drag.start;
          startPan();
          this.touchPan = touch;
          this.lastPanTime = event.timeStamp;
        }
        if (this.panning) {
          const dx = event.clientX - panFrom.x, dy = event.clientY - panFrom.y;
          if (touch && this.touchPointers.size === 2) {
            const otherId = [...this.touchPointers].find(id => id !== event.pointerId)!;
            const other = this.pointerPositions.get(otherId)!;
            const before = previous.distanceTo(other);
            const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
            if (before >= 16 && after >= 16) {
              this.zoomAt((previous.x + other.x) / 2, (previous.y + other.y) / 2, before / after);
            }
            this.pan(dx / 2, dy / 2);
          } else if (this.pointerPositions.size === 1) {
            this.pan(dx, dy);
            if (this.touchPan) {
              const seconds = Math.max(.016, (event.timeStamp - this.lastPanTime) / 1000);
              this.panVelocity.lerp(this.cursor.set(clamp(dx / seconds, -750, 750), clamp(dy / seconds, -750, 750)), .4);
              this.lastPanTime = event.timeStamp;
            }
          }
        }
        previous.set(event.clientX, event.clientY);
      }
      this.pointerOver = !touch;
      this.pointer.set(event.clientX, event.clientY);
      if (this.panning) return;
      const carrying = this.carriedAnimalId();
      const tool = this.options.getTool();
      const paint = drag?.paint;
      const isPaint = paint && !carrying && paint.tool === tool && this.canPaint(tool);
      const picked = this.pick(event.clientX, event.clientY, !carrying && !isPaint && tool !== "fish", touch);
      this.notifyHover(picked);
      canvas.style.cursor = picked ? (carrying ? "grabbing" : "crosshair") : "";
      const tile = picked?.tile;
      if (isPaint && drag.moved && tile && (tile.x !== paint.end.x || tile.z !== paint.end.z)) this.paintTo(paint, tile);
    }, { signal });

    const end = (event: PointerEvent, commit: boolean) => {
      if (!this.pointerPositions.delete(event.pointerId)) return;
      const touch = this.touchPointers.delete(event.pointerId);
      if (touch) {
        this.pointerOver = false;
        this.notifyHover(null);
      }
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      const right = this.rightDrag?.id === event.pointerId ? this.rightDrag : null;
      if (right) this.rightDrag = null;
      if (this.panning) {
        if (this.pointerPositions.size === 0) {
          if (!commit || !this.touchPan || this.reducedMotion || event.timeStamp - this.lastPanTime > 85) this.panVelocity.set(0, 0);
          this.panning = false;
          this.touchPan = false;
          canvas.style.cursor = "";
          if (!touch && commit) {
            this.notifyHover(this.pick(event.clientX, event.clientY, !this.carriedAnimalId()));
          }
        }
        return;
      }
      if (right) {
        const dx = event.clientX - right.start.x, dy = event.clientY - right.start.y;
        if (commit && Math.hypot(dx, dy) < RIGHT_DRAG_THRESHOLD) {
          const pick = this.pick(event.clientX, event.clientY);
          this.options.onRightClick?.(pick?.tile ?? this.hoverTile);
        } else if (commit) {
          this.pan(dx, dy);
        }
        return;
      }
      if (this.drag?.id !== event.pointerId) return;
      const drag = this.drag;
      this.updateDragDistance(drag, event);
      const carrying = this.carriedAnimalId();
      const tool = this.options.getTool();
      if (commit) {
        if (carrying) {
          if (!drag.moved) {
            const picked = this.pick(event.clientX, event.clientY, false);
            const tile = picked?.tile;
            if (!touch) this.notifyHover(picked);
            if (tile) this.options.onAnimalDrop?.(carrying, tile.x, tile.z);
          }
        } else if (drag.paint) {
          if (drag.paint.tool === tool && this.canPaint(tool)) {
            if (drag.moved) this.paintTo(drag.paint, this.pick(event.clientX, event.clientY, false)?.tile ?? null);
            if (drag.paint.crossedTile) {
              this.options.onTileDragPaint(this.paintTiles.slice());
            } else {
              const target = this.pick(event.clientX, event.clientY, tool !== "fish", touch);
              if (target) this.options.onTileClick(target.tile.x, target.tile.z, target.animalId, target.farmerId, target.companionId, target.merchantClicked);
            }
          }
        } else if (!drag.moved && drag.tile) {
          const target = touch || drag.tile.animalId || drag.tile.companionId
            ? drag.tile : this.pick(event.clientX, event.clientY, tool !== "fish");
          if (target) this.options.onTileClick(target.tile.x, target.tile.z, target.animalId, target.farmerId, target.companionId, target.merchantClicked);
        }
      }
      clearDrag();
      if (!commit) this.notifyHover(null);
      canvas.style.cursor = this.hoverTile ? (this.carriedAnimalId() ? "grabbing" : "crosshair") : "";
    };
    canvas.addEventListener("pointerup", event => end(event, true), { signal });
    canvas.addEventListener("pointercancel", event => end(event, false), { signal });
    canvas.addEventListener("lostpointercapture", event => end(event, false), { signal });
    canvas.addEventListener("pointerleave", () => {
      this.pointerOver = false;
      if (!this.panning) this.notifyHover(null);
    }, { signal });
    canvas.addEventListener("wheel", event => {
      event.preventDefault();
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.height : 1;
      const delta = clamp(event.deltaY * multiplier, -330, 330);
      this.panVelocity.set(0, 0);
      this.zoomAt(event.clientX, event.clientY, Math.exp(delta * .0014));
    }, { signal, passive: false });
  }

  private canPaint(tool: ToolMode) {
    return PAINT_TOOLS.has(tool) && (!this.options.isVisiting() || tool === "water");
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.lifecycle.abort();
    for (const tile of this.tileArt.values()) this.removeTile(tile);
    this.tileArt.clear();
    this.gateAngles.clear();
    for (const { figure, sleep } of this.animalArt.values()) {
      figure.shadow?.material.dispose();
      sleep.material.dispose();
    }
    this.animalArt.clear();
    for (const companion of this.companionArt.values()) this.removeCompanion(companion);
    this.companionArt.clear();
    this.clearEcologyActors();
    for (const farmer of this.farmers.values()) this.removeFarmer(farmer);
    this.farmers.clear();
    for (const visitor of this.visitors.values()) this.removeVisitor(visitor);
    this.visitors.clear();
    if (this.merchant) this.removeFigure(this.merchant);
    if (this.horizon) this.removeFigure(this.horizon);
    for (const puff of this.horizonSmoke) {
      puff.removeFromParent();
      puff.material.dispose();
    }
    for (const mesh of [...this.placementFrames, ...this.planFrames, ...this.planGhosts, ...this.pondGhosts]) mesh.material.dispose();
    for (const { mesh } of this.flies) mesh.material.dispose();
    for (const { mesh, narrow } of this.pondRipples) if (!narrow) mesh.material.dispose();
    for (const mesh of [this.hoverMark, this.selectionMark, this.focusMark, this.dropMark, this.carriedAnimal, this.carryShadow]) mesh.material.dispose();
    this.terrain.dispose();
    this.basketRoutes.dispose();
    this.chronicleLayer.dispose();
    this.atlas.dispose();
    for (const geometry of this.geometries.values()) geometry.dispose();
    for (const patch of this.groundPatches.values()) patch.dispose();
    for (const material of this.solidMaterials.values()) material.dispose();
    for (const material of this.effectMaterials.values()) material.dispose();
    for (const art of [this.hoverArt, this.inspectArt, this.dragArt, this.pathArt, this.activeArt, this.gapArt,
      this.selectionRingArt, this.selectionFrameArt, this.hoverRingArt, this.focusArt, ...Object.values(this.dropArt)]) art.texture.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.penTint.geometry.dispose();
    this.penTint.material.dispose();
    this.rain.geometry.dispose();
    this.rain.material.dispose();
    this.ghost.material.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

