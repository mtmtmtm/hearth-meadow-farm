import { ArrowRight, CableCar, ChevronRight, Hammer, Package, Wind, X } from "lucide-react";
import { HARVEST_ITEMS, MACHINERY_CATALOG } from "@/lib/catalog";
import type { FarmState, FarmTile, HarvestItemId, MachineryId, PlayerAction } from "@/lib/types";
import { committed, LINE_RANGE, lineInfo, logisticsSites, MILL_RANGE, recipeAt } from "@/sim/logistics";

const control = "ink-btn min-h-9 rounded-xl bg-[var(--cream)] px-2 text-xs font-semibold";
const workshopIds = ["preserves_kitchen", "creamery", "smokehouse"] as const;

export function WorkshopLine({ state, shop, readOnly, onAction }: {
  state: FarmState;
  shop: FarmTile;
  readOnly: boolean;
  onAction: (action: PlayerAction) => void;
}) {
  const sites = logisticsSites(state);
  const { hub, span, boosted, moving, seconds, status, rule } = lineInfo(state, sites, shop);
  const recipe = recipeAt(shop)!;
  const output = HARVEST_ITEMS[recipe.output];
  const currentInput = shop.structure?.batchInput?.item ?? (rule.trip?.direction === "supply" ? rule.trip.item : null);
  const input = currentInput ?? (rule.enabled ? rule.ingredient : null);
  const update = (changes: Partial<Pick<typeof rule, "enabled" | "ingredient" | "reserve" | "target">>) =>
    onAction({ type: "set_basket_line", x: shop.x, z: shop.z, ...changes });
  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-1 border-t border-[var(--ink)]/20 pt-2 font-semibold">
        <span>1 {input ? HARVEST_ITEMS[input].name : "ingredient"}</span>
        <ArrowRight size={14} className="shrink-0" />
        <span>{recipe.outputQty} {output.name}</span>
        <span className="text-[var(--ink-soft)]">{recipe.processSeconds}s</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Workshop delivery">
        {[false, true].map(enabled => (
          <button type="button" key={String(enabled)} aria-pressed={enabled === rule.enabled}
            disabled={readOnly} onClick={() => update({ enabled })}
            className={control + " flex items-center justify-center gap-1 aria-pressed:bg-[var(--forest)] aria-pressed:text-[var(--cream)]"}>
            {enabled ? <CableCar size={15} /> : <Package size={15} />}
            {enabled ? "Basket line" : "Crew"}
          </button>
        ))}
      </div>
      {!rule.enabled ? (
        <p className="text-[11px] leading-snug">Farmhands carry {recipe.inputs.map(id => HARVEST_ITEMS[id].name).join(", ")}. Switch to a wind-driven basket for automatic trips, even while away.</p>
      ) : (
        <>
          <div className="rounded-xl bg-[var(--parchment-deep)] p-2">
            <p className="font-bold">{shop.structure?.batchState === "processing" && hub ? recipe.label : status}</p>
            {rule.trip && <progress aria-label="Basket trip" className="mt-1 block h-1.5 w-full accent-[var(--forest)]" value={rule.trip.progress} max={1} />}
            {hub && <p className="mt-1 text-[11px]">Warehouse · {span.toFixed(1)} tiles · ~{Math.ceil(seconds)}s each way</p>}
            {hub && <p className="text-[11px]">{boosted ? "Windmill ×2" : `Wind ${Math.round(state.clock.windStrength * 100)}%`} · {moving > (rule.trip ? 1 : 0) ? `${moving} moving on winch` : "Full pull"} · {rule.delivered} delivered</p>}
          </div>
          <label className="grid grid-cols-[4.5rem_1fr] items-center gap-1">
            Use
            <select className={control + " min-w-0"} disabled={readOnly} value={rule.ingredient ?? ""}
              onChange={e => update({ ingredient: (e.target.value || null) as HarvestItemId | null })}>
              <option value="">Any ingredient</option>
              {recipe.inputs.map(id => <option key={id} value={id}>{HARVEST_ITEMS[id].name} ({state.inventory.harvest[id]})</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>Keep per input
              <select className={control + " mt-1 w-full"} disabled={readOnly} value={rule.reserve} onChange={e => update({ reserve: Number(e.target.value) })}>
                {Array.from({ length: 21 }, (_, i) => <option key={i}>{i}</option>)}
              </select>
            </label>
            <label>Output limit
              <select className={control + " mt-1 w-full"} disabled={readOnly} value={rule.target} onChange={e => update({ target: Number(e.target.value) })}>
                <option value={0}>Unlimited</option>
                {Array.from({ length: 50 / recipe.outputQty }, (_, i) => <option key={i}>{(i + 1) * recipe.outputQty}</option>)}
              </select>
            </label>
          </div>
          <p className="text-[11px] leading-snug">{committed(state, sites, recipe.output)} stored or underway. Rules apply to the next batch.</p>
        </>
      )}
      {!hub && <p className="font-semibold text-[#913f2c]">Build a warehouse within {LINE_RANGE} tiles for basket trips.</p>}
    </div>
  );
}

export function LogisticsBoard({ state, onClose, inspect, build }: {
  state: FarmState;
  onClose: () => void;
  inspect: (tile: FarmTile) => void;
  build?: (id: MachineryId) => void;
}) {
  const sites = logisticsSites(state);
  return (
    <section aria-label="Basket lines" className="ink-sheet cozy-scroll pointer-events-auto absolute bottom-1 right-[3.5rem] flex max-h-full w-[min(17rem,calc(100vw-5rem))] flex-col gap-2 overflow-y-auto overscroll-contain rounded-2xl p-3 text-xs">
      <div className="flex items-center gap-2">
        <CableCar size={22} />
        <h2 className="font-serif-cozy grow text-lg font-bold">Basket lines</h2>
        <button type="button" className="ink-btn grid size-9 shrink-0 place-items-center rounded-full bg-[var(--cream)]" aria-label="Close logistics lens" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="flex flex-col gap-1 rounded-xl bg-[var(--cream)]/85 p-2">
        <div className="flex items-center gap-2"><span className="size-3 rounded-sm border border-[#326253] bg-[#63c4a9]" />Warehouse reach · {LINE_RANGE} tiles</div>
        <div className="flex items-center gap-2"><span className="size-3 rounded-sm border border-[#915b24] bg-[#efb44d]" />Windmill ×2 · within {MILL_RANGE} tiles</div>
        <div className="flex items-center gap-1 text-[11px] font-semibold"><Wind size={15} /> Wind {Math.round(state.clock.windStrength * 100)}% · {sites.hubs.length} warehouse{sites.hubs.length === 1 ? "" : "s"}</div>
      </div>
      <p className="leading-snug">{sites.shops.length ? "Select a workshop to set delivery rules. Moving baskets share the nearest warehouse winch." : "Build a workshop in the shaded area. Select it and choose Basket line to send ingredients out and bring goods home."}</p>
      {sites.shops.map(shop => {
        const info = lineInfo(state, sites, shop);
        return (
          <button key={shop.x + "/" + shop.z} type="button" onClick={() => inspect(shop)}
            className={control + " flex shrink-0 items-center justify-between py-1.5 text-left"}>
            <span>{MACHINERY_CATALOG[recipeAt(shop)!.building].name}
              <span className="block text-[11px] font-normal">{info.status}</span>
            </span>
            <ChevronRight size={16} />
          </button>
        );
      })}
      {build && <div className="flex flex-col gap-1.5 border-t border-[var(--ink)]/20 pt-2">
        {([...workshopIds, "warehouse", "windmill"] as const).map(id => (
          <button key={id} type="button" className={control + " flex items-center gap-2"} onClick={() => build(id)}>
            <Hammer size={14} /><span className="grow text-left">{MACHINERY_CATALOG[id].name}</span>
            <span>{state.inventory.machinery[id] ? "Owned" : MACHINERY_CATALOG[id].cost + "c"}</span>
          </button>
        ))}
      </div>}
    </section>
  );
}
