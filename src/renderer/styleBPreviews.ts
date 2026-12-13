"use client";

import { getStructureFootprint } from "@/lib/catalog";
import type { AnimalSpecies, CompanionSpecies, CropId, FishSpecies, HarvestItemId, MachineryId } from "@/lib/types";
import { STYLE_B, StyleBAtlas, WINDMILL_HUB, WINDMILL_SPAN, type StyleBSprite } from "./styleBAtlas";

export type ShopPreviewKey =
  | { kind: "crop"; id: CropId }
  | { kind: "animal"; species: AnimalSpecies }
  | { kind: "companion"; species: CompanionSpecies }
  | { kind: "fish"; species: FishSpecies }
  | { kind: "machinery"; id: MachineryId | "hedgerow" }
  | { kind: "harvest"; id: HarvestItemId }
  | { kind: "feed" }
  | { kind: "farmer"; accentColor: string };

const SIZE = 96;
const BASELINE = SIZE - 13;
let previewAtlas: StyleBAtlas | undefined;
const previewUrls = new Map<string, string>();

function harvestSprite(atlas: StyleBAtlas, id: HarvestItemId): StyleBSprite {
  switch (id) {
    case "carp":
    case "trout":
    case "koi":
      return atlas.fish(id);
    case "milk":
    case "wool":
    case "egg":
    case "duck_egg":
    case "goat_milk":
    case "truffle":
    case "goose_egg":
      return atlas.status(id);
    case "flour":
    case "jam":
    case "cheese":
    case "smoked_fish":
    case "honey":
      return atlas.artisan(id);
    case "sweet_corn":
    case "lavender":
    case "blueberry":
    case "potato":
    case "honeydew":
    case "cherry_tree":
      return atlas.cropHarvest(id);
    default:
      return atlas.crop(id, 3, 0);
  }
}

function previewSprite(atlas: StyleBAtlas, key: ShopPreviewKey): StyleBSprite {
  let sprite: StyleBSprite;
  switch (key.kind) {
    case "crop":
      sprite = atlas.crop(key.id, 3, 0, key.id === "blueberry" ? "autumn"
        : key.id === "apple_tree" || key.id === "peach_tree" ? "summer" : "spring");
      break;
    case "animal":
      sprite = atlas.animal(key.species, "idle", 0);
      break;
    case "companion":
      sprite = atlas.companion(key.species, "idle", 0);
      break;
    case "fish":
      sprite = atlas.fish(key.species);
      break;
    case "machinery":
      sprite = atlas.structure(key.id, false, false, "spring", { hedgeLinks: key.id === "hedgerow" ? 3 : 0 });
      break;
    case "harvest":
      sprite = harvestSprite(atlas, key.id);
      break;
    case "feed":
      sprite = atlas.carry("feed");
      break;
    case "farmer":
      sprite = atlas.farmer("idle", key.accentColor);
      break;
  }
  return sprite;
}

function inkBounds(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const { data } = context.getImageData(0, 0, width, height);
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export function getStyleBPreviewUrl(key: ShopPreviewKey): string | null {
  if (typeof document === "undefined") return null;
  const variant = "id" in key ? key.id : "species" in key ? key.species : key.kind === "farmer" ? key.accentColor : "";
  const cacheKey = `${key.kind}/${variant}`;
  const cached = previewUrls.get(cacheKey);
  if (cached !== undefined) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const atlas = previewAtlas ??= new StyleBAtlas();
  const sprite = previewSprite(atlas, key);
  const source = sprite.texture.image as HTMLCanvasElement;
  const footprint = key.kind === "machinery" ? getStructureFootprint(key.id) : { w: 1, h: 1 };
  const area = footprint.w * footprint.h;
  const windmill = key.kind === "machinery" && key.id === "windmill";
  const bounds = inkBounds(windmill ? atlas.placementBuilding("windmill").texture.image as HTMLCanvasElement : source);
  if (!bounds) return null;
  const limit = area >= 4 ? 76 : area === 2 ? 70 : 63;
  const scale = limit / Math.max(bounds.width, bounds.height);
  const shadowWidth = Math.min(limit * .49, Math.max(area >= 4 ? 29 : area === 2 ? 24 : 11, bounds.width * scale * .46));
  const shadowDepth = area >= 4 ? 6 : area === 2 ? 5 : 4;
  context.fillStyle = STYLE_B.cast + "20";
  context.beginPath();
  context.ellipse(SIZE / 2, BASELINE + 1, shadowWidth, shadowDepth, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = STYLE_B.ink + "25";
  context.beginPath();
  context.ellipse(SIZE / 2, BASELINE + .5, shadowWidth * .75, shadowDepth * .65, 0, 0, Math.PI * 2);
  context.fill();
  context.imageSmoothingQuality = key.kind === "machinery" && key.id === "water_tower" ? "high" : "low";

  if (windmill) {
    const logicalScale = scale * source.width / sprite.pixelWidth;
    const width = sprite.pixelWidth * logicalScale, height = sprite.pixelHeight * logicalScale;
    context.drawImage(source, (SIZE - width) / 2, BASELINE - height * (1 - sprite.pivotY), width, height);
    const sails = atlas.decoration("windmill_sails").texture.image as HTMLCanvasElement;
    const span = WINDMILL_SPAN * logicalScale;
    context.save();
    context.translate(SIZE / 2, BASELINE - WINDMILL_HUB * logicalScale);
    context.rotate(Math.PI / 6);
    context.drawImage(sails, -span / 2, -span / 2, span, span);
    context.restore();
  } else {
    const width = bounds.width * scale, height = bounds.height * scale;
    context.drawImage(source, bounds.left, bounds.top, bounds.width, bounds.height,
      (SIZE - width) / 2, BASELINE - height, width, height);
  }
  const url = canvas.toDataURL("image/png");
  previewUrls.set(cacheKey, url);
  return url;
}
