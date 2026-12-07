"use client";

import type { AnimalSpecies, CompanionSpecies, CropId, FishSpecies, HarvestItemId, MachineryId } from "@/lib/types";
import { StyleBAtlas, type StyleBSprite } from "./styleBAtlas";

export type ShopPreviewKey =
  | { kind: "crop"; id: CropId }
  | { kind: "animal"; species: AnimalSpecies }
  | { kind: "companion"; species: CompanionSpecies }
  | { kind: "fish"; species: FishSpecies }
  | { kind: "machinery"; id: MachineryId }
  | { kind: "harvest"; id: HarvestItemId }
  | { kind: "feed" }
  | { kind: "farmer"; accentColor: string };

const SIZE = 96;
const PADDING = 9;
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
      return atlas.status(id);
    case "flour":
    case "jam":
    case "cheese":
    case "smoked_fish":
      return atlas.artisan(id);
    default:
      return atlas.crop(id, 3, 0);
  }
}

function windmillCanvas(atlas: StyleBAtlas, tower: StyleBSprite): HTMLCanvasElement {
  const base = tower.texture.image as HTMLCanvasElement;
  const sails = atlas.decoration("windmill_sails").texture.image as HTMLCanvasElement;
  const density = base.width / tower.pixelWidth;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 144 * density;
  const context = canvas.getContext("2d");
  if (!context) return base;

  const center = canvas.width / 2;
  const ground = 138 * density;
  context.drawImage(base, center - base.width / 2, ground - base.height * (1 - tower.pivotY));
  context.translate(center, ground - 71 * density);
  context.rotate(Math.PI / 6);
  const span = sails.width * .95;
  context.drawImage(sails, -span / 2, -span / 2, span, span);
  return canvas;
}

function sourceCanvas(atlas: StyleBAtlas, key: ShopPreviewKey): HTMLCanvasElement {
  let sprite: StyleBSprite;
  switch (key.kind) {
    case "crop":
      sprite = atlas.crop(key.id, 3, 0);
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
      sprite = atlas.structure(key.id, false);
      if (key.id === "windmill") return windmillCanvas(atlas, sprite);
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
  return sprite.texture.image as HTMLCanvasElement;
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

  const atlas = new StyleBAtlas();
  try {
    const source = sourceCanvas(atlas, key);
    const bounds = inkBounds(source);
    if (!bounds) return null;
    const scale = (SIZE - PADDING * 2) / Math.max(bounds.width, bounds.height);
    const width = bounds.width * scale, height = bounds.height * scale;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, bounds.left, bounds.top, bounds.width, bounds.height,
      (SIZE - width) / 2, (SIZE - height) / 2, width, height);
    const url = canvas.toDataURL("image/png");
    previewUrls.set(cacheKey, url);
    return url;
  } finally {
    atlas.dispose();
  }
}
