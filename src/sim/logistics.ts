import { ARTISAN_RECIPES, HARVEST_ITEMS, MACHINERY_CATALOG } from "../lib/catalog";
import type { BasketLine, FarmState, FarmTile, HarvestItemId } from "../lib/types";

export const LINE_RANGE = 10;
export const MILL_RANGE = MACHINERY_CATALOG.windmill.radius;
export const EMPTY_LINE: Readonly<BasketLine> = {
  enabled: false, ingredient: null, reserve: 0, target: 0, delivered: 0,
};

type Point = Pick<FarmTile, "x" | "z">;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

export function logisticsSites(state: FarmState) {
  const hubs: FarmTile[] = [], mills: FarmTile[] = [], shops: FarmTile[] = [];
  for (const tile of state.tiles) {
    const s = tile.structure;
    if (!s || s.isPart || !state.unlockedParcels.includes(tile.parcelId)) continue;
    if (s.type === "warehouse") hubs.push(tile);
    else if (s.type === "windmill") mills.push(tile);
    else if (Object.hasOwn(ARTISAN_RECIPES, s.type)) shops.push(tile);
  }
  return { hubs, mills, shops };
}

export type Sites = ReturnType<typeof logisticsSites>;

export function connection(sites: Sites, shop: Point) {
  let hub: FarmTile | undefined;
  let span = Infinity;
  for (const candidate of sites.hubs) {
    const d = distance(shop, candidate);
    if (d < span && d <= LINE_RANGE) {
      hub = candidate;
      span = d;
    }
  }
  const boosted = sites.mills.some(m => distance(m, shop) <= MILL_RANGE);
  return { hub, span, boosted };
}

export function recipeAt(tile: FarmTile) {
  const type = tile.structure?.type;
  return type && Object.hasOwn(ARTISAN_RECIPES, type) ? ARTISAN_RECIPES[type as keyof typeof ARTISAN_RECIPES] : null;
}

/** Committed stock includes every batch on a sill or in flight, even at a second workshop. */
export function committed(state: FarmState, sites: Sites, output: HarvestItemId) {
  let units = state.inventory.harvest[output] ?? 0;
  for (const shop of sites.shops) {
    const s = shop.structure!;
    const recipe = recipeAt(shop)!;
    if (recipe.output !== output) continue;
    if (s.batchState === "ready" || s.batchState === "processing") units += s.batchQty ?? recipe.outputQty;
    else if (s.line?.trip?.direction === "supply") units += recipe.outputQty;
  }
  for (const { carrying } of state.farmers) {
    if (carrying?.kind === "harvest" && carrying.itemId === output) units += carrying.quantity;
  }
  return units;
}

export function dispatchStatus(state: FarmState, sites: Sites, shop: FarmTile) {
  const s = shop.structure!;
  const rule = s.line ?? EMPTY_LINE;
  const recipe = recipeAt(shop)!;
  if (rule.target && committed(state, sites, recipe.output) + recipe.outputQty > rule.target)
    return { reason: "Stock limit reached" };
  const inputs = rule.ingredient ? [rule.ingredient] : recipe.inputs;
  const item = inputs.find(id => {
    const claimed = state.farmers.filter(f => f.activeTask?.kind === "pickup_workshop_input" && f.activeTask.itemId === id).length;
    return recipe.inputs.includes(id) && state.inventory.harvest[id] - claimed > rule.reserve;
  });
  if (item) return { item, reason: "Ready to load" };
  const label = rule.ingredient ? HARVEST_ITEMS[rule.ingredient].name : "ingredients";
  return { reason: rule.reserve ? `Need more than ${rule.reserve} of one input` : `Waiting for ${label}` };
}

/** A warehouse winch splits its pull between moving baskets. A nearby mill doubles the pull. */
export function travelSeconds(span: number, boosted: boolean, wind: number, moving: number) {
  const breeze = Number.isFinite(wind) ? Math.min(1, Math.max(0, wind)) : 0;
  return (3 + span) * Math.max(1, moving) / ((0.5 + breeze * 1.5) * (boosted ? 2 : 1));
}

export function lineInfo(state: FarmState, sites: Sites, shop: FarmTile) {
  const s = shop.structure!;
  const rule = s.line ?? EMPTY_LINE;
  const { hub, span, boosted } = connection(sites, shop);
  const moving = hub ? sites.shops.filter(other => {
    const trip = other.structure?.line?.trip;
    return trip && trip.hubX === hub.x && trip.hubZ === hub.z;
  }).length : 0;
  const trip = rule.trip;
  const seconds = travelSeconds(span, boosted, state.clock.windStrength, moving + (trip ? 0 : 1));
  let status = "Crew hauling";
  if (rule.enabled && !hub) status = "Out of range";
  else if (trip) status = `${trip.direction === "supply" ? "Sending" : "Returning"} ${HARVEST_ITEMS[trip.item].name} · ${Math.ceil(seconds * (1 - trip.progress))}s`;
  else if (s.batchState === "processing") status = `Processing · ${Math.floor(100 * (s.batchProgress ?? 0))}%`;
  else if (s.batchState === "ready") status = rule.enabled ? "Loading goods" : "Ready for pickup";
  else if (rule.enabled) status = dispatchStatus(state, sites, shop).reason;
  return { hub, span, boosted, moving, seconds, status, rule };
}
