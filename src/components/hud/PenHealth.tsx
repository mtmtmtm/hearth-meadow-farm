import { Fence, Locate, X } from "lucide-react";
import type { AnimalInstance, FarmState, PlayerAction } from "@/lib/types";
import { CROWD_DEATH_SECONDS, penLanding, penReports, type PenReport } from "@/sim/animals";

function PenSpace({ pen }: { pen: PenReport }) {
  const { tier, residents, capacity, extra, dangerSeconds } = pen;
  const color = tier === "packed" ? "#ad432d" : tier === "crowded" ? "#eb9939" : "#51835a";
  return (
    <div className="space-y-1 text-xs">
      <div className="flex justify-between gap-2 font-bold">
        <span>Pen {pen.id} · {pen.label}</span>
        <span>{residents} / {capacity} animals</span>
      </div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-[#d2bd94]" aria-hidden>
        <div style={{ background: color, width: Math.min(100, 100 * residents / capacity) + "%" }} />
      </div>
      {dangerSeconds !== null && <p className="font-bold text-[#9c3625]">{pen.first.name} could die in {Math.floor(dangerSeconds / 60)}m {dangerSeconds % 60}s if stress continues.</p>}
      <p className="text-[11px] leading-snug">
        {pen.tiles} walkable tiles. {residents > capacity
          ? `Add ${extra} tiles or move ${residents - capacity} out to restore comfort.`
          : residents === capacity ? `Add ${extra} more to make room for a baby.` : `Space for ${capacity - residents} more.`}
      </p>
    </div>
  );
}

export function AnimalHousing({ state, animal, onAction }: {
  state: FarmState;
  animal: AnimalInstance;
  onAction?: (action: PlayerAction) => void;
}) {
  const reports = penReports(state);
  const home = reports.find(p => p.id === animal.enclosureId);
  const destinations = onAction && (!home || home.tier !== "ok")
    ? reports.filter(p => p.residents < p.capacity).map(p => ({ pen: p, tile: penLanding(state, p.id, animal) })) : [];
  if (!home && !destinations.length) return null;
  return (
    <div className="space-y-2 rounded-xl bg-[var(--parchment-deep)] p-2">
      {home && <PenSpace pen={home} />}
      {!!animal.crowdMiserySec && (
        <p className="text-[11px]">Space stress · {Math.floor(animal.crowdMiserySec)} / {CROWD_DEATH_SECONDS}s</p>
      )}
      {destinations.map(({ pen, tile }) => tile && (
        <button type="button" key={pen.id} className="ink-btn min-h-10 w-full rounded-xl bg-[var(--forest)] px-2 text-xs text-[var(--cream)]"
          onClick={() => onAction?.({ type: "move_animal", animalId: animal.id, x: tile.x, z: tile.z })}>
          Move to pen {pen.id} · {pen.capacity - pen.residents} free
        </button>
      ))}
    </div>
  );
}

export function PenBoard({ reports, onClose, inspect }: {
  reports: PenReport[];
  onClose: () => void;
  inspect: (pen: PenReport) => void;
}) {
  return (
    <section aria-label="Pen health" className="ink-sheet cozy-scroll pointer-events-auto absolute bottom-1 right-[3.5rem] flex max-h-full w-[min(17rem,calc(100vw-5rem))] flex-col gap-2 overflow-y-auto overscroll-contain rounded-2xl p-3 text-xs">
      <div className="flex items-center gap-2">
        <Fence size={20} />
        <h2 className="font-serif-cozy grow text-lg font-bold">Pen health</h2>
        <button type="button" className="ink-btn grid size-9 shrink-0 place-items-center rounded-full bg-[var(--cream)]" aria-label="Close pen lens" onClick={onClose}><X size={16} /></button>
      </div>
      {!reports.length && <p>Close a loop of fences and gates to make a pen. Check red gaps for open gates and damaged posts.</p>}
      {reports.map(p => (
        <div key={p.id} className="rounded-xl bg-[var(--cream)] p-2">
          <PenSpace pen={p} />
          <button type="button" className="ink-btn mt-2 flex min-h-9 w-full items-center justify-center gap-1 rounded-xl bg-[var(--parchment)] font-semibold" onClick={() => inspect(p)}>
            <Locate size={14} /> {p.first ? `Check ${p.first.name}` : "Locate pen"}
          </button>
        </div>
      ))}
      <p className="text-[11px] leading-snug">Full pens pause births. Crowding lowers happiness. In packed pens, prolonged misery can be fatal for adults.</p>
    </section>
  );
}
