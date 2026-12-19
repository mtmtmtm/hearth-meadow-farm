"use client";

import { ANIMAL_CATALOG, HARVEST_ITEM_IDS, HARVEST_ITEMS } from "@/lib/catalog";
import {
  getTile,
  WORLD_SIZE,
  type AnimalInstance,
  type CompanionInstance,
  type FarmerAgent,
  type FarmState,
  type HarvestItemId,
  type PlayerAction,
} from "@/lib/types";
import {
  CLOVER_RESEED_COST,
  miniMapColor,
  POND_PLANT_COST,
  RESERVOIR_COST,
  SAPLING_COST,
  SLUICE_COST,
  WILDFLOWER_SOW_COST,
} from "@/sim/livingEcology";
import { bestFriendId, familyTree, PERSONALITY_BLURB, PERSONALITY_LABEL, type FamilyNode } from "@/sim/livingHerd";
import {
  BREAK_ENERGY,
  crewWeatherMode,
  DUTY_LABEL,
  SPECIALIZATION_BLURB,
  SPECIALIZATION_LABEL,
  specializationRequirement,
  specializationUnlocked,
} from "@/sim/livingCrew";
import {
  SPECIALIZATIONS,
  ZONE_DUTIES,
  type LivingAction,
  type LivingLogKind,
  type LivingState,
  type Specialization,
  type ZoneDuty,
} from "@/sim/livingTypes";
import { Bird, Droplets, Flower2, HeartHandshake, Leaf, Users } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

type Send = (command: LivingAction) => void;

const pill = "ink-pill inline-flex w-fit items-center rounded-full px-2 py-0.5 text-[10px] font-semibold";
const smallBtn =
  "ink-btn touch-target inline-flex min-h-9 items-center justify-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40";
const card = "ink-card flex flex-col gap-2 rounded-2xl p-3";

function useSend(onAction: (action: PlayerAction) => void): Send {
  return (command) => onAction({ type: "living", command });
}

function Bar({ label, value, max = 100, tone = "var(--forest-soft)", suffix = "%" }: { label: string; value: number; max?: number; tone?: string; suffix?: string }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1e-6, max)) * 100));
  const shown = suffix === "%" ? `${Math.round(pct)}%` : `${Math.round(value)}${suffix}`;
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span>{label}</span>
        <span className="tabular-nums text-[var(--ink-soft)]">{shown}</span>
      </div>
      <div
        className="mt-1 h-2 overflow-hidden rounded-full border border-[var(--ink)]/15 bg-[var(--parchment-deep)]"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <div className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${pct}%`, background: tone }} />
      </div>
    </div>
  );
}

function Section({ title, icon, children, aside }: { title: string; icon?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif-cozy flex items-center gap-1.5 text-base leading-tight">
          {icon}
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-[11px] leading-snug text-[var(--ink-soft)]">{children}</p>;
}

/* ------------------------------------------------------------------ */
/* Parchment mini-map                                                  */
/* ------------------------------------------------------------------ */

type MapMode = { kind: "none" } | { kind: "rect" } | { kind: "pick"; valid: (x: number, z: number) => boolean };

interface MiniMapProps {
  state: FarmState;
  living: LivingState | undefined;
  mode: MapMode;
  label: string;
  showZones?: boolean;
  showWater?: boolean;
  draft?: { x0: number; z0: number; x1: number; z1: number } | null;
  picked?: { x: number; z: number } | null;
  onRect?: (r: { x0: number; z0: number; x1: number; z1: number }) => void;
  onPick?: (x: number, z: number) => void;
}

function MiniMap({ state, living, mode, label, showZones = true, showWater = true, draft, picked, onRect, onPick }: MiniMapProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; z: number } | null>(null);
  const [live, setLive] = useState<{ x0: number; z0: number; x1: number; z1: number } | null>(null);
  const [hover, setHover] = useState<{ x: number; z: number } | null>(null);
  const cell = 10;
  const size = WORLD_SIZE * cell;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const unlocked = new Set(state.unlockedParcels);
    ctx.clearRect(0, 0, size, size);
    for (const t of state.tiles) {
      ctx.fillStyle = miniMapColor(t);
      ctx.fillRect(t.x * cell, t.z * cell, cell, cell);
      if (showWater && t.hasDitch) {
        ctx.fillStyle = t.ditchWet && !t.ditchClogged ? "#3f86b3" : "#a58c66";
        ctx.fillRect(t.x * cell + 3, t.z * cell + 3, cell - 6, cell - 6);
      }
      if (!unlocked.has(t.parcelId)) {
        ctx.fillStyle = "rgba(73,51,43,0.42)";
        ctx.fillRect(t.x * cell, t.z * cell, cell, cell);
      }
      if (mode.kind === "pick" && unlocked.has(t.parcelId) && mode.valid(t.x, t.z)) {
        ctx.strokeStyle = "rgba(53,81,55,0.55)";
        ctx.lineWidth = 1;
        ctx.strokeRect(t.x * cell + 0.5, t.z * cell + 0.5, cell - 1, cell - 1);
      }
    }
    if (showWater && living) {
      for (const r of living.eco.reservoirs) {
        ctx.fillStyle = "rgba(30,70,120,0.35)";
        for (const i of r.tiles) ctx.fillRect((i % WORLD_SIZE) * cell, Math.floor(i / WORLD_SIZE) * cell, cell, cell);
      }
      for (const s of living.eco.sluices) {
        ctx.fillStyle = s.open ? "#4f7d45" : "#b84b3d";
        ctx.fillRect(s.x * cell + 1, s.z * cell + 1, cell - 2, cell - 2);
        ctx.fillStyle = "#fff3d2";
        ctx.fillRect(s.x * cell + 3, s.z * cell + (s.open ? 2 : 4), cell - 6, 2);
      }
    }
    if (showZones && living) {
      for (const z of living.crew.zones) {
        ctx.fillStyle = `${z.color}33`;
        ctx.fillRect(z.x0 * cell, z.z0 * cell, (z.x1 - z.x0 + 1) * cell, (z.z1 - z.z0 + 1) * cell);
        ctx.strokeStyle = z.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(z.x0 * cell + 1, z.z0 * cell + 1, (z.x1 - z.x0 + 1) * cell - 2, (z.z1 - z.z0 + 1) * cell - 2);
        ctx.fillStyle = z.color;
        ctx.font = "bold 9px sans-serif";
        ctx.fillText(z.name.slice(0, 14), z.x0 * cell + 3, z.z0 * cell + 10);
      }
    }
    for (const f of state.farmers) {
      ctx.fillStyle = f.accentColor || "#b84b3d";
      ctx.beginPath();
      ctx.arc(f.x * cell, f.z * cell, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const rect = live ?? draft;
    if (rect) {
      const x0 = Math.min(rect.x0, rect.x1);
      const z0 = Math.min(rect.z0, rect.z1);
      const w = Math.abs(rect.x1 - rect.x0) + 1;
      const h = Math.abs(rect.z1 - rect.z0) + 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = "#49332b";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 * cell + 1, z0 * cell + 1, w * cell - 2, h * cell - 2);
      ctx.setLineDash([]);
    }
    const mark = picked ?? (mode.kind === "pick" ? hover : null);
    if (mark) {
      ctx.strokeStyle = "#49332b";
      ctx.lineWidth = 2;
      ctx.strokeRect(mark.x * cell + 1, mark.z * cell + 1, cell - 2, cell - 2);
    }
  });

  const toTile = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * WORLD_SIZE);
    const z = Math.floor(((e.clientY - r.top) / r.height) * WORLD_SIZE);
    return { x: Math.max(0, Math.min(WORLD_SIZE - 1, x)), z: Math.max(0, Math.min(WORLD_SIZE - 1, z)) };
  };

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      role="img"
      aria-label={label}
      className={`block aspect-square w-full max-w-[22rem] touch-none select-none self-center rounded-xl border-2 border-[var(--ink)]/30 bg-[var(--parchment-deep)] ${
        mode.kind === "none" ? "" : "cursor-crosshair"
      }`}
      style={{ imageRendering: "pixelated" }}
      onPointerDown={(e) => {
        if (mode.kind === "none") return;
        const t = toTile(e);
        if (mode.kind === "rect") {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = t;
          setLive({ x0: t.x, z0: t.z, x1: t.x, z1: t.z });
        } else if (mode.valid(t.x, t.z)) onPick?.(t.x, t.z);
      }}
      onPointerMove={(e) => {
        const t = toTile(e);
        if (mode.kind === "pick") setHover(t);
        if (mode.kind === "rect" && drag.current) setLive({ x0: drag.current.x, z0: drag.current.z, x1: t.x, z1: t.z });
      }}
      onPointerLeave={() => setHover(null)}
      onPointerUp={(e) => {
        if (mode.kind !== "rect" || !drag.current) return;
        const t = toTile(e);
        const r = { x0: Math.min(drag.current.x, t.x), z0: Math.min(drag.current.z, t.z), x1: Math.max(drag.current.x, t.x), z1: Math.max(drag.current.z, t.z) };
        drag.current = null;
        setLive(null);
        onRect?.(r);
      }}
    />
  );
}

/** Keyboard-friendly coordinate entry beside the map. */
function CoordPicker({ onPick, label, disabled }: { onPick: (x: number, z: number) => void; label: string; disabled?: boolean }) {
  const id = useId();
  const [x, setX] = useState(18);
  const [z, setZ] = useState(18);
  return (
    <details className="text-[11px]">
      <summary className="cursor-pointer text-[var(--ink-soft)]">Type coordinates instead</summary>
      <div className="mt-1 flex flex-wrap items-end gap-2">
        <label htmlFor={`${id}-x`} className="flex flex-col">
          X
          <input id={`${id}-x`} type="number" min={0} max={WORLD_SIZE - 1} value={x} onChange={(e) => setX(Number(e.target.value))} className="w-16 rounded-lg border border-[var(--ink)]/30 bg-[var(--cream)] px-2 py-1" />
        </label>
        <label htmlFor={`${id}-z`} className="flex flex-col">
          Z
          <input id={`${id}-z`} type="number" min={0} max={WORLD_SIZE - 1} value={z} onChange={(e) => setZ(Number(e.target.value))} className="w-16 rounded-lg border border-[var(--ink)]/30 bg-[var(--cream)] px-2 py-1" />
        </label>
        <button type="button" disabled={disabled} className={`${smallBtn} bg-[var(--forest)] text-[var(--cream)]`} onClick={() => onPick(Math.floor(x), Math.floor(z))}>
          {label}
        </button>
      </div>
    </details>
  );
}

/* ------------------------------------------------------------------ */
/* Tile tools                                                          */
/* ------------------------------------------------------------------ */

type TileTool = "sapling" | "wildflowers" | "reservoir" | "sluice" | "reeds";

const TOOL_INFO: Record<TileTool, { label: string; cost: number; hint: string }> = {
  sapling: { label: "Plant sapling", cost: SAPLING_COST, hint: "Pick open grass." },
  wildflowers: { label: "Sow wildflowers", cost: WILDFLOWER_SOW_COST, hint: "Pick open meadow — seeds the tile and its neighbours." },
  reservoir: { label: "Make reservoir", cost: RESERVOIR_COST, hint: "Pick a pond tile — the whole pond stores rain." },
  sluice: { label: "Fit sluice", cost: SLUICE_COST, hint: "Pick an irrigation ditch tile." },
  reeds: { label: "Plant reeds", cost: POND_PLANT_COST, hint: "Pick any pond tile." },
};

function toolValid(state: FarmState, living: LivingState | undefined, tool: TileTool, x: number, z: number): boolean {
  const t = getTile(state, x, z);
  if (!t || !state.unlockedParcels.includes(t.parcelId)) return false;
  const meadow = t.ground === "grass" || t.ground === "meadow_flower";
  switch (tool) {
    case "sapling":
      return meadow && !t.structure && !t.crop && !t.hasDitch;
    case "wildflowers":
      return meadow && !t.structure && !t.crop;
    case "reservoir":
      return t.ground === "water" && !(living?.eco.reservoirs ?? []).some((r) => r.tiles.includes(z * WORLD_SIZE + x));
    case "sluice":
      return !!t.hasDitch && !(living?.eco.sluices ?? []).some((s) => s.x === x && s.z === z);
    case "reeds":
      return t.ground === "water";
  }
}

function sendTool(send: Send, tool: TileTool, x: number, z: number): void {
  if (tool === "sapling") send({ kind: "plant_sapling", x, z });
  else if (tool === "wildflowers") send({ kind: "sow_wildflowers", x, z });
  else if (tool === "reservoir") send({ kind: "designate_reservoir", x, z });
  else if (tool === "sluice") send({ kind: "place_sluice", x, z });
  else send({ kind: "plant_pond_plants", x, z });
}

function ToolMap({ state, living, tools, isVisiting, send, label }: { state: FarmState; living: LivingState | undefined; tools: TileTool[]; isVisiting: boolean; send: Send; label: string }) {
  const [tool, setTool] = useState<TileTool | null>(null);
  const mode: MapMode = tool && !isVisiting ? { kind: "pick", valid: (x, z) => toolValid(state, living, tool, x, z) } : { kind: "none" };
  return (
    <div className="flex flex-col gap-2">
      {!isVisiting && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Map tools">
          {tools.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tool === t}
              className={`${smallBtn} ${tool === t ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"}`}
              disabled={state.coins < TOOL_INFO[t].cost}
              onClick={() => setTool(tool === t ? null : t)}
            >
              {TOOL_INFO[t].label} · {TOOL_INFO[t].cost}c
            </button>
          ))}
        </div>
      )}
      {tool && <Note>{TOOL_INFO[tool].hint} Outlined tiles are valid.</Note>}
      <MiniMap state={state} living={living} mode={mode} label={label} showZones={false} onPick={(x, z) => tool && sendTool(send, tool, x, z)} />
      {tool && <CoordPicker label={TOOL_INFO[tool].label} onPick={(x, z) => sendTool(send, tool, x, z)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                */
/* ------------------------------------------------------------------ */

function LogList({ living, kinds }: { living: LivingState | undefined; kinds: LivingLogKind[] }) {
  const entries = (living?.log ?? []).filter((e) => kinds.includes(e.kind)).slice(-6).reverse();
  if (entries.length === 0) return null;
  return (
    <Section title="Field notes">
      <ul className="flex flex-col gap-1">
        {entries.map((e) => (
          <li key={e.id} className={`text-[11px] leading-snug ${e.tone === "warn" ? "text-[var(--terracotta)]" : e.tone === "success" ? "text-[var(--forest)]" : "text-[var(--ink-soft)]"}`}>
            {e.text}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function EcologyTab({ state, living, isVisiting, send }: { state: FarmState; living: LivingState | undefined; isVisiting: boolean; send: Send }) {
  const eco = living?.eco;
  const p = eco?.pop;
  const pens = Object.values(eco?.pastures ?? {}).sort((a, b) => a.enclosureId - b.enclosureId);
  const now = Date.now();
  return (
    <div className="flex flex-col gap-3">
      <Section title="Biodiversity" icon={<Leaf className="size-4" aria-hidden />} aside={<span className={`${pill} bg-[var(--wheat-soft)]`}>{Math.round((eco?.pestResistance ?? 0) * 100)}% pest resistance</span>}>
        <Bar label="Meadow biodiversity" value={(eco?.biodiversity ?? 0) * 100} />
        <Note>Wildflowers, trees, hedgerows, a healthy pond and a mix of crops and animals all raise it. A rich meadow&apos;s predators stop new pests before they settle.</Note>
      </Section>
      <Section title="Food chain" icon={<Bird className="size-4" aria-hidden />}>
        {p ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Bar label="Insects (eat aphids)" value={p.insects} max={120} suffix="" />
            <Bar label="Pollinators" value={p.pollinators} max={80} suffix="" tone="var(--wheat)" />
            <Bar label="Frogs (eat insects & slugs)" value={p.frogs} max={20} suffix="" tone="var(--jade)" />
            <Bar label="Field mice (raid grain)" value={p.mice} max={20} suffix="" tone="var(--stone)" />
            <Bar label="Grass snakes (eat mice)" value={p.snakes} max={6} suffix="" tone="var(--meadow)" />
            <Bar label="Barn owls (hunt rodents, scare crows)" value={p.owls} max={4} suffix="" tone="var(--ink-soft)" />
          </div>
        ) : (
          <Note>The meadow is waking up — check back in a moment.</Note>
        )}
        <Note>Insects → frogs · mice → snakes &amp; owls. Hedgerows and rocks shelter snakes; old trees and an Owl Perch bring owls.</Note>
      </Section>
      <Section title="Wild growth" icon={<Flower2 className="size-4" aria-hidden />}>
        <p className="text-xs">
          Wildflower patches seeded: <span className="tabular-nums font-semibold">{living?.stats.wildflowersSeeded ?? 0}</span> · Saplings sprouted:{" "}
          <span className="tabular-nums font-semibold">{living?.stats.saplingsSprouted ?? 0}</span> · Pests eaten: <span className="tabular-nums font-semibold">{living?.stats.pestsEaten ?? 0}</span>
        </p>
        <Note>Mature flowers seed downwind; mature trees drop seedlings nearby. Neither takes root beside your beds.</Note>
        <ToolMap state={state} living={living} tools={["sapling", "wildflowers"]} isVisiting={isVisiting} send={send} label="Meadow map for planting saplings and wildflowers" />
      </Section>
      <Section title="Pastures">
        {pens.length === 0 && <Note>No closed pens yet.</Note>}
        <ul className="flex flex-col gap-2">
          {pens.map((pen) => (
            <li key={pen.enclosureId} className="flex flex-col gap-1 rounded-xl border border-[var(--ink)]/15 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">Pen {pen.enclosureId}</span>
                <span
                  className={`${pill} ${
                    pen.status === "overgrazed" ? "bg-[var(--terracotta)] text-[var(--cream)]" : pen.status === "lush" ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--wheat-soft)]"
                  }`}
                >
                  {pen.status === "lush" ? "Lush" : pen.status === "grazed" ? "Grazed" : pen.status === "overgrazed" ? "Overgrazed" : "Recovering"}
                </span>
              </div>
              <Bar label="Grass wear" value={pen.wear * 100} tone={pen.wear > 0.6 ? "var(--terracotta)" : "var(--wheat)"} />
              <p className="text-[11px] text-[var(--ink-soft)]">
                {pen.density.toFixed(2)} animals per tile{pen.cloverUntil && pen.cloverUntil > now ? " · clover regrowing" : ""}
              </p>
              {!isVisiting && (
                <button
                  type="button"
                  className={`${smallBtn} self-start bg-[var(--cream)] text-[var(--ink)]`}
                  disabled={state.coins < CLOVER_RESEED_COST}
                  onClick={() => send({ kind: "reseed_pasture", enclosureId: pen.enclosureId })}
                >
                  Reseed with clover · {CLOVER_RESEED_COST}c
                </button>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <LogList living={living} kinds={["eco"]} />
    </div>
  );
}

function WaterTab({ state, living, isVisiting, send }: { state: FarmState; living: LivingState | undefined; isVisiting: boolean; send: Send }) {
  const eco = living?.eco;
  const pond = eco?.pond;
  const hasPond = state.tiles.some((t) => t.ground === "water");
  return (
    <div className="flex flex-col gap-3">
      <Section
        title="Pond health"
        icon={<Droplets className="size-4" aria-hidden />}
        aside={pond?.bloom ? <span className={`${pill} bg-[var(--terracotta)] text-[var(--cream)]`}>Algae bloom</span> : undefined}
      >
        {hasPond && pond ? (
          <>
            <Bar label="Water quality" value={pond.quality * 100} tone="var(--jade)" />
            <Bar label="Algae" value={pond.algae * 100} tone={pond.algae > 0.6 ? "var(--terracotta)" : "var(--meadow)"} />
            <Bar label="Reeds & lilies" value={pond.plants * 100} />
            <Note>Fertile runoff, crowded waterfowl, overstocked fish and summer heat feed algae. Reeds, pumps, wind and rain clear it. Clear water grows fish faster.</Note>
            {!isVisiting && (
              <button type="button" className={`${smallBtn} self-start bg-[var(--forest)] text-[var(--cream)]`} disabled={pond.algae < 0.1} onClick={() => send({ kind: "rake_algae" })}>
                Rake algae
              </button>
            )}
          </>
        ) : (
          <Note>Dig a pond to start a watery ecosystem.</Note>
        )}
      </Section>
      <Section
        title="Irrigation control"
        aside={
          !isVisiting && (
            <div className="flex gap-1" role="group" aria-label="Irrigation mode">
              {(["manual", "auto"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={eco?.irrigationMode === m}
                  className={`${smallBtn} ${eco?.irrigationMode === m ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"}`}
                  onClick={() => send({ kind: "set_irrigation_mode", mode: m })}
                >
                  {m === "auto" ? "Auto" : "Manual"}
                </button>
              ))}
            </div>
          )
        }
      >
        <Note>Sluice gates on ditches stop water flowing past them. Reservoirs store rain; over 30% full they push water to higher ditches, and when they run dry their ditches stop. Auto mode closes sluices in rain or when beds are soaked.</Note>
        <ul className="flex flex-col gap-2">
          {(eco?.reservoirs ?? []).map((r) => (
            <li key={r.id} className="flex flex-col gap-1 rounded-xl border border-[var(--ink)]/15 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">
                  {r.name} · {r.tiles.length} tiles
                </span>
                {!isVisiting && (
                  <button type="button" className={`${smallBtn} bg-[var(--cream)] text-[var(--terracotta)]`} onClick={() => send({ kind: "remove_reservoir", id: r.id })}>
                    Open weir
                  </button>
                )}
              </div>
              <Bar label="Stored water" value={r.level * 100} tone="var(--jade)" />
            </li>
          ))}
        </ul>
        {(eco?.sluices.length ?? 0) > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Sluice gates">
            {eco!.sluices.map((s) => (
              <li key={`${s.x},${s.z}`} className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={isVisiting}
                  aria-pressed={s.open}
                  className={`${smallBtn} ${s.open ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--terracotta)] text-[var(--cream)]"}`}
                  onClick={() => send({ kind: "toggle_sluice", x: s.x, z: s.z })}
                >
                  ({s.x}, {s.z}) {s.open ? "open" : "closed"}
                </button>
                {!isVisiting && (
                  <button type="button" aria-label={`Remove sluice at ${s.x}, ${s.z}`} className={`${smallBtn} bg-[var(--cream)] px-2 text-[var(--ink)]`} onClick={() => send({ kind: "remove_sluice", x: s.x, z: s.z })}>
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <ToolMap state={state} living={living} tools={["sluice", "reservoir", "reeds"]} isVisiting={isVisiting} send={send} label="Water map showing ditches, sluices and reservoirs" />
      </Section>
      <LogList living={living} kinds={["water"]} />
    </div>
  );
}

function FamilyChips({ title, nodes, onSelect }: { title: string; nodes: FamilyNode[]; onSelect: (id: string) => void }) {
  if (nodes.length === 0) return null;
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-soft)]">{title}</p>
      <div className="mt-0.5 flex flex-wrap gap-1">
        {nodes.map((n) => (
          <button
            key={n.id}
            type="button"
            className={`${pill} ink-btn ${n.alive ? "bg-[var(--cream)]" : "bg-[var(--parchment-deep)] opacity-70"}`}
            title={n.alive ? `Gen ${n.generation}` : `Gen ${n.generation} · moved on`}
            onClick={() => onSelect(n.id)}
          >
            {n.name}
            {!n.alive && " (moved on)"}
          </button>
        ))}
      </div>
    </div>
  );
}

function HerdTab({ state, living }: { state: FarmState; living: LivingState | undefined }) {
  const animals = [...state.animals].sort((a, b) => a.name.localeCompare(b.name));
  const [selected, setSelected] = useState<string | null>(null);
  const focusId = selected ?? animals[0]?.id ?? null;
  const tree = focusId ? familyTree(state, living, focusId) : null;
  const dogs = (state.companions ?? []).filter((c) => c.species === "dog");
  return (
    <div className="flex flex-col gap-3">
      <Section title="Personalities & friendships" icon={<HeartHandshake className="size-4" aria-hidden />}>
        {animals.length === 0 && <Note>No animals yet.</Note>}
        <ul className="flex flex-col gap-1.5">
          {animals.map((a) => {
            const b = living?.herd.animals[a.id];
            const friendId = b ? bestFriendId(b) : null;
            const friend = friendId ? state.animals.find((o) => o.id === friendId) : undefined;
            return (
              <li key={a.id}>
                <button
                  type="button"
                  aria-pressed={focusId === a.id}
                  className={`ink-btn flex w-full flex-col gap-1 rounded-xl p-2 text-left ${focusId === a.id ? "bg-[var(--wheat-soft)]" : "bg-[var(--cream)]"}`}
                  onClick={() => setSelected(a.id)}
                >
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold">{a.name}</span>
                    <span className="text-[var(--ink-soft)]">{ANIMAL_CATALOG[a.species].name}</span>
                    {b && <span className={`${pill} bg-[var(--parchment-deep)]`}>{PERSONALITY_LABEL[b.personality]}</span>}
                    {friend && <span className={`${pill} bg-[var(--forest)] text-[var(--cream)]`}>♥ {friend.name}</span>}
                  </span>
                  {b && <Bar label="Knows the farmers" value={b.familiarity} tone="var(--wheat)" />}
                  {b?.quirk && <span className="text-[11px] italic text-[var(--ink-soft)]">{b.quirk}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <Note>Pet and feed animals to build familiarity: familiar animals are calmer, shy ones stop fleeing, and they produce 10% faster.</Note>
      </Section>
      {tree?.self && (
        <Section title={`${tree.self.name}'s family tree`}>
          <FamilyChips title="Grandparents" nodes={tree.grandparents} onSelect={setSelected} />
          <FamilyChips title="Parents" nodes={[tree.mother, tree.father].filter((n): n is FamilyNode => !!n)} onSelect={setSelected} />
          <FamilyChips title="Siblings" nodes={tree.siblings} onSelect={setSelected} />
          <FamilyChips title="Children" nodes={tree.children} onSelect={setSelected} />
          <FamilyChips title="Grandchildren" nodes={tree.grandchildren} onSelect={setSelected} />
          {!tree.mother && !tree.father && tree.children.length === 0 && <Note>A founder of the farm&apos;s line — babies born here will branch from them.</Note>}
        </Section>
      )}
      {dogs.length > 0 && (
        <Section title="Loyal dogs">
          {dogs.map((d) => {
            const bond = living?.herd.companions[d.id];
            const farmer = bond?.farmerId ? state.farmers.find((f) => f.id === bond.farmerId) : undefined;
            return (
              <div key={d.id} className="flex flex-col gap-1">
                <Bar label={`${d.name}${farmer ? ` · bonded to ${farmer.name}` : ""}`} value={bond?.loyalty ?? 0} tone="var(--stone)" />
              </div>
            );
          })}
          <Note>Pet dogs and let them trot beside a farmhand: above 40 loyalty they shadow that farmer much more.</Note>
        </Section>
      )}
      <LogList living={living} kinds={["herd"]} />
    </div>
  );
}

const ITEM_IDS_SORTED = [...HARVEST_ITEM_IDS].sort((a, b) => HARVEST_ITEMS[a].name.localeCompare(HARVEST_ITEMS[b].name));

function CrewTab({ state, living, isVisiting, send }: { state: FarmState; living: LivingState | undefined; isVisiting: boolean; send: Send }) {
  const crew = living?.crew;
  const [draft, setDraft] = useState<{ x0: number; z0: number; x1: number; z1: number } | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftDuties, setDraftDuties] = useState<ZoneDuty[]>(["fields"]);
  const mode = crewWeatherMode(state, Date.now());
  const weatherText =
    mode === "storm_soon"
      ? "Storm coming — bringing ripe crops in first."
      : mode === "sheltering"
        ? "Storm overhead — farmhands shelter unless urgent work calls."
        : mode === "rain_soon"
          ? "Rain on the way — no watering needed."
          : "Clear skies — normal routine.";
  const pantryItems = ITEM_IDS_SORTED.filter((id) => (state.inventory.harvest[id] ?? 0) > 0 || (crew?.reserve[id] ?? 0) > 0);
  return (
    <div className="flex flex-col gap-3">
      <div className={`rounded-xl px-3 py-2 text-xs font-semibold ${mode === "clear" ? "bg-[var(--cream)]" : "bg-[var(--wheat-soft)]"}`} role="status">
        {weatherText}
      </div>
      <Section title="Work zones" icon={<Users className="size-4" aria-hidden />}>
        <Note>Drag a rectangle on the map to draw a zone, then assign farmhands. They tend their zone&apos;s duties first and only help elsewhere when it&apos;s quiet (unless you keep them home).</Note>
        <MiniMap
          state={state}
          living={living}
          mode={isVisiting ? { kind: "none" } : { kind: "rect" }}
          label="Farm map for drawing work zones"
          draft={draft}
          showWater={false}
          onRect={(r) => setDraft(r)}
        />
        {draft && !isVisiting && (
          <div className="flex flex-col gap-2 rounded-xl border border-dashed border-[var(--ink)]/40 p-2">
            <p className="text-xs font-semibold">
              New zone ({draft.x0},{draft.z0}) → ({draft.x1},{draft.z1}) · {(draft.x1 - draft.x0 + 1) * (draft.z1 - draft.z0 + 1)} tiles
            </p>
            <label className="flex flex-col text-[11px]">
              Name
              <input value={draftName} maxLength={32} placeholder="North beds" onChange={(e) => setDraftName(e.target.value)} className="rounded-lg border border-[var(--ink)]/30 bg-[var(--cream)] px-2 py-1 text-xs" />
            </label>
            <DutyToggles duties={draftDuties} onChange={setDraftDuties} />
            <div className="flex gap-1.5">
              <button
                type="button"
                className={`${smallBtn} bg-[var(--forest)] text-[var(--cream)]`}
                onClick={() => {
                  send({ kind: "create_zone", ...draft, name: draftName || undefined, duties: draftDuties });
                  setDraft(null);
                  setDraftName("");
                }}
              >
                Create zone
              </button>
              <button type="button" className={`${smallBtn} bg-[var(--cream)] text-[var(--ink)]`} onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <ul className="flex flex-col gap-2">
          {(crew?.zones ?? []).map((z) => (
            <li key={z.id} className="flex flex-col gap-1.5 rounded-xl border-2 p-2" style={{ borderColor: z.color }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  aria-label="Zone name"
                  defaultValue={z.name}
                  maxLength={32}
                  disabled={isVisiting}
                  onBlur={(e) => e.target.value !== z.name && send({ kind: "update_zone", zoneId: z.id, name: e.target.value })}
                  className="min-w-0 flex-1 rounded-lg border border-[var(--ink)]/20 bg-[var(--cream)] px-2 py-1 text-xs font-semibold"
                />
                <span className="text-[10px] tabular-nums text-[var(--ink-soft)]">
                  ({z.x0},{z.z0})–({z.x1},{z.z1})
                </span>
              </div>
              {!isVisiting && <DutyToggles duties={z.duties} onChange={(duties) => send({ kind: "update_zone", zoneId: z.id, duties })} />}
              <div className="flex flex-wrap gap-1" role="group" aria-label={`Farmhands in ${z.name}`}>
                {state.farmers.map((f) => {
                  const on = z.farmerIds.includes(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={on}
                      disabled={isVisiting}
                      className={`${smallBtn} ${on ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"}`}
                      onClick={() => send({ kind: "assign_zone", zoneId: z.id, farmerId: f.id, assigned: !on })}
                    >
                      {f.name}
                    </button>
                  );
                })}
              </div>
              {!isVisiting && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[11px]">
                    <input type="checkbox" checked={!z.allowOutside} onChange={(e) => send({ kind: "update_zone", zoneId: z.id, allowOutside: !e.target.checked })} />
                    Keep assigned hands inside this zone
                  </label>
                  <button type="button" className={`${smallBtn} ml-auto bg-[var(--cream)] text-[var(--terracotta)]`} onClick={() => send({ kind: "delete_zone", zoneId: z.id })}>
                    Erase
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Farmhands">
        <ul className="flex flex-col gap-2">
          {state.farmers.map((f) => (
            <li key={f.id}>
              <FarmhandRow state={state} living={living} farmer={f} isVisiting={isVisiting} send={send} />
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-[var(--ink-soft)]">
          Breaks taken: <span className="tabular-nums">{living?.stats.breaksTaken ?? 0}</span> · Meals shared: <span className="tabular-nums">{living?.stats.mealsShared ?? 0}</span> · Tractor runs:{" "}
          <span className="tabular-nums">{living?.stats.tractorRuns ?? 0}</span> (best {living?.stats.bestTractorRun ?? 0} tiles)
        </p>
      </Section>
      <Section title="Crew pantry reserve">
        <Note>Reserved units stay in the Warehouse: farmhands won&apos;t haul them to workshops, the mill or the merchant, and eat them for a hearty midday meal.</Note>
        {pantryItems.length === 0 && <Note>Harvest something first.</Note>}
        <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {pantryItems.map((id) => (
            <ReserveRow key={id} id={id} have={state.inventory.harvest[id] ?? 0} reserved={crew?.reserve[id] ?? 0} isVisiting={isVisiting} send={send} />
          ))}
        </ul>
      </Section>
      <LogList living={living} kinds={["crew"]} />
    </div>
  );
}

function DutyToggles({ duties, onChange }: { duties: ZoneDuty[]; onChange: (d: ZoneDuty[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Zone duties">
      {ZONE_DUTIES.map((d) => {
        const on = duties.includes(d);
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            className={`${smallBtn} ${on ? "bg-[var(--wheat)] text-[var(--ink)]" : "bg-[var(--cream)] text-[var(--ink-soft)]"}`}
            onClick={() => {
              const next = on ? duties.filter((x) => x !== d) : [...duties, d];
              if (next.length > 0) onChange(next);
            }}
          >
            {DUTY_LABEL[d]}
          </button>
        );
      })}
    </div>
  );
}

function ReserveRow({ id, have, reserved, isVisiting, send }: { id: HarvestItemId; have: number; reserved: number; isVisiting: boolean; send: Send }) {
  const name = HARVEST_ITEMS[id].name;
  return (
    <li className="flex items-center justify-between gap-2 rounded-xl bg-[var(--cream)] px-2 py-1">
      <span className="min-w-0 truncate text-xs">
        {name} <span className="text-[var(--ink-soft)] tabular-nums">({have})</span>
      </span>
      <span className="flex items-center gap-1">
        <button type="button" aria-label={`Reserve one less ${name}`} disabled={isVisiting || reserved <= 0} className={`${smallBtn} bg-[var(--parchment)] px-2`} onClick={() => send({ kind: "set_reserve", itemId: id, qty: reserved - 1 })}>
          −
        </button>
        <span className="w-6 text-center text-xs font-semibold tabular-nums">{reserved}</span>
        <button type="button" aria-label={`Reserve one more ${name}`} disabled={isVisiting || reserved >= 99} className={`${smallBtn} bg-[var(--parchment)] px-2`} onClick={() => send({ kind: "set_reserve", itemId: id, qty: reserved + 1 })}>
          +
        </button>
      </span>
    </li>
  );
}

function FarmhandRow({ state, living, farmer, isVisiting, send }: { state: FarmState; living: LivingState | undefined; farmer: FarmerAgent; isVisiting: boolean; send: Send }) {
  const m = living?.crew.members[farmer.id];
  const now = Date.now();
  const supervisor = living?.crew.supervisorId === farmer.id;
  const onBreak = !!m && (m.breakPending || (m.breakUntil ?? 0) > now);
  const friend = m ? Object.entries(m.friends).sort((a, b) => b[1] - a[1])[0] : undefined;
  const friendName = friend && friend[1] >= 20 ? state.farmers.find((f) => f.id === friend[0])?.name : undefined;
  const zones = (living?.crew.zones ?? []).filter((z) => z.farmerIds.includes(farmer.id));
  const loanZone = m?.loan && m.loan.until > now ? living?.crew.zones.find((z) => z.id === m.loan!.zoneId) : undefined;
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--ink)]/15 p-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="size-3 rounded-full border border-[var(--ink)]/30" style={{ background: farmer.accentColor }} aria-hidden />
        <span className="text-xs font-semibold">{farmer.name}</span>
        {supervisor && <span className={`${pill} bg-[var(--forest)] text-[var(--cream)]`}>Supervisor</span>}
        {m && m.specialization !== "none" && <span className={`${pill} bg-[var(--wheat-soft)]`}>{SPECIALIZATION_LABEL[m.specialization]}</span>}
        {onBreak && <span className={`${pill} bg-[var(--parchment-deep)]`}>{m?.breakKind === "meal" ? "At lunch" : m?.breakKind === "shelter" ? "Sheltering" : "On break"}</span>}
        {zones.map((z) => (
          <span key={z.id} className={pill} style={{ background: `${z.color}33`, borderColor: z.color }}>
            {z.name}
          </span>
        ))}
        {loanZone && <span className={`${pill} bg-[var(--cream)]`}>Helping in {loanZone.name}</span>}
      </div>
      <p className="text-[11px] text-[var(--ink-soft)]">{farmer.status || "Tending the farm"}</p>
      {m && <Bar label="Energy" value={m.energy} tone={m.energy < BREAK_ENERGY ? "var(--terracotta)" : "var(--forest-soft)"} />}
      {friendName && <p className="text-[11px]">Friends with {friendName}</p>}
      {!isVisiting && (
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="flex items-center gap-1 text-[11px]">
            Specialty
            <select
              value={m?.specialization ?? "none"}
              onChange={(e) => send({ kind: "set_specialization", farmerId: farmer.id, specialization: e.target.value as Specialization })}
              className="rounded-lg border border-[var(--ink)]/30 bg-[var(--cream)] px-1.5 py-1 text-xs"
            >
              {SPECIALIZATIONS.map((s) => {
                const unlocked = specializationUnlocked(farmer, s);
                return (
                  <option key={s} value={s} disabled={!unlocked} title={SPECIALIZATION_BLURB[s]}>
                    {SPECIALIZATION_LABEL[s]}
                    {unlocked ? "" : ` (needs ${specializationRequirement(s)})`}
                  </option>
                );
              })}
            </select>
          </label>
          <button
            type="button"
            aria-pressed={supervisor}
            disabled={!supervisor && state.farmers.length < 2}
            className={`${smallBtn} ${supervisor ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"}`}
            onClick={() => send({ kind: "set_supervisor", farmerId: supervisor ? null : farmer.id })}
          >
            {supervisor ? "Supervising" : "Make supervisor"}
          </button>
          <button type="button" disabled={onBreak} className={`${smallBtn} bg-[var(--cream)] text-[var(--ink)]`} onClick={() => send({ kind: "call_break", farmerId: farmer.id })}>
            Send on break
          </button>
        </div>
      )}
      {m && m.specialization !== "none" && <Note>{SPECIALIZATION_BLURB[m.specialization]}</Note>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

type SubTab = "meadow" | "water" | "herd" | "crew";

const SUB_TABS: Array<{ id: SubTab; label: string }> = [
  { id: "meadow", label: "Meadow" },
  { id: "water", label: "Water" },
  { id: "herd", label: "Herd" },
  { id: "crew", label: "Crew" },
];

export function LivingPanel({ state, isVisiting, onAction }: { state: FarmState; isVisiting: boolean; onAction: (action: PlayerAction) => void }) {
  const [tab, setTab] = useState<SubTab>("meadow");
  const id = useId();
  const send = useSend(onAction);
  const living = state.living;
  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Living meadow sections" className="grid grid-cols-4 gap-1">
        {SUB_TABS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${id}-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`${id}-panel`}
            tabIndex={tab === t.id ? 0 : -1}
            className={`ink-btn touch-target min-h-10 rounded-xl px-1 py-1.5 text-xs font-semibold ${tab === t.id ? "bg-[var(--wheat)] text-[var(--ink)]" : "bg-[var(--cream)] text-[var(--ink)]"}`}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              e.stopPropagation();
              const next = SUB_TABS[(i + (e.key === "ArrowRight" ? 1 : SUB_TABS.length - 1)) % SUB_TABS.length];
              setTab(next.id);
              (e.currentTarget.parentElement?.querySelectorAll("button")[SUB_TABS.indexOf(next)] as HTMLButtonElement | undefined)?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
        {tab === "meadow" && <EcologyTab state={state} living={living} isVisiting={isVisiting} send={send} />}
        {tab === "water" && <WaterTab state={state} living={living} isVisiting={isVisiting} send={send} />}
        {tab === "herd" && <HerdTab state={state} living={living} />}
        {tab === "crew" && <CrewTab state={state} living={living} isVisiting={isVisiting} send={send} />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Inspector notes (embedded by InspectorPanel)                        */
/* ------------------------------------------------------------------ */

const noteBox = "ink-card flex flex-col gap-1.5 rounded-2xl p-2.5";

export function LivingAnimalNotes({ state, animal }: { state: FarmState; animal: AnimalInstance }) {
  const living = state.living;
  const b = living?.herd.animals[animal.id];
  if (!b) return null;
  const friendId = bestFriendId(b);
  const friend = friendId ? state.animals.find((o) => o.id === friendId) : undefined;
  const tree = familyTree(state, living, animal.id);
  const kids = tree.children.filter((c) => c.alive).map((c) => c.name);
  return (
    <div className={noteBox}>
      <div className="flex flex-wrap items-center gap-1">
        <span className={`${pill} bg-[var(--parchment-deep)]`} title={PERSONALITY_BLURB[b.personality]}>
          {PERSONALITY_LABEL[b.personality]}
        </span>
        {friend && <span className={`${pill} bg-[var(--forest)] text-[var(--cream)]`}>Best friend: {friend.name}</span>}
      </div>
      <p className="text-[11px] text-[var(--ink-soft)]">{PERSONALITY_BLURB[b.personality]}</p>
      <Bar label="Knows the farmers" value={b.familiarity} tone="var(--wheat)" />
      {b.favoriteSpot && (
        <p className="text-[11px]">
          Favourite spot: ({b.favoriteSpot.x}, {b.favoriteSpot.z}){b.atFavorite ? " — there now" : ""}
        </p>
      )}
      {(tree.mother || kids.length > 0) && (
        <p className="text-[11px]">
          {tree.mother ? `Mother: ${tree.mother.name}${tree.mother.alive ? "" : " (moved on)"}` : ""}
          {tree.mother && kids.length > 0 ? " · " : ""}
          {kids.length > 0 ? `Young: ${kids.join(", ")}` : ""}
        </p>
      )}
      {b.quirk && <p className="text-[11px] italic text-[var(--ink-soft)]">{b.quirk}</p>}
    </div>
  );
}

export function LivingCompanionNotes({ state, companion }: { state: FarmState; companion: CompanionInstance }) {
  const bond = state.living?.herd.companions[companion.id];
  if (companion.species !== "dog") return null;
  const farmer = bond?.farmerId ? state.farmers.find((f) => f.id === bond.farmerId) : undefined;
  return (
    <div className={noteBox}>
      <Bar label={farmer ? `Loyal to ${farmer.name}` : "Loyalty"} value={bond?.loyalty ?? 0} tone="var(--stone)" />
      <p className="text-[11px] text-[var(--ink-soft)]">Pets and trotting beside a farmhand build loyalty; a loyal dog shadows its person.</p>
    </div>
  );
}

export function LivingFarmerNotes({ state, farmer, isVisiting, onAction }: { state: FarmState; farmer: FarmerAgent; isVisiting: boolean; onAction: (action: PlayerAction) => void }) {
  const send = useSend(onAction);
  return <FarmhandRow state={state} living={state.living} farmer={farmer} isVisiting={isVisiting} send={send} />;
}

export function LivingTileNotes({ state, x, z, isVisiting, onAction }: { state: FarmState; x: number; z: number; isVisiting: boolean; onAction: (action: PlayerAction) => void }) {
  const send = useSend(onAction);
  const living = state.living;
  const t = getTile(state, x, z);
  if (!t || !living) return null;
  const sluice = living.eco.sluices.find((s) => s.x === x && s.z === z);
  const reservoir = living.eco.reservoirs.find((r) => r.tiles.includes(z * WORLD_SIZE + x));
  const pen = t.enclosureId !== null ? living.eco.pastures[String(t.enclosureId)] : undefined;
  const compaction = living.eco.compaction[String(z * WORLD_SIZE + x)] ?? 0;
  const zones = living.crew.zones.filter((zone) => x >= zone.x0 && x <= zone.x1 && z >= zone.z0 && z <= zone.z1);
  const rows: ReactNode[] = [];
  if (t.hasDitch) {
    rows.push(
      <div key="sluice" className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px]">{sluice ? `Sluice gate: ${sluice.open ? "open" : "closed"}` : "No sluice gate"}</span>
        {!isVisiting &&
          (sluice ? (
            <button type="button" className={`${smallBtn} ${sluice.open ? "bg-[var(--terracotta)] text-[var(--cream)]" : "bg-[var(--forest)] text-[var(--cream)]"}`} onClick={() => send({ kind: "toggle_sluice", x, z })}>
              {sluice.open ? "Close sluice" : "Open sluice"}
            </button>
          ) : (
            <button type="button" disabled={state.coins < SLUICE_COST} className={`${smallBtn} bg-[var(--cream)] text-[var(--ink)]`} onClick={() => send({ kind: "place_sluice", x, z })}>
              Fit sluice · {SLUICE_COST}c
            </button>
          ))}
      </div>
    );
  }
  if (t.ground === "water") {
    rows.push(
      <div key="res" className="flex flex-col gap-1">
        {reservoir ? (
          <Bar label={`${reservoir.name} stored water`} value={reservoir.level * 100} tone="var(--jade)" />
        ) : (
          !isVisiting && (
            <button type="button" disabled={state.coins < RESERVOIR_COST} className={`${smallBtn} self-start bg-[var(--cream)] text-[var(--ink)]`} onClick={() => send({ kind: "designate_reservoir", x, z })}>
              Make this pond a reservoir · {RESERVOIR_COST}c
            </button>
          )
        )}
        <Bar label="Pond water quality" value={living.eco.pond.quality * 100} tone="var(--jade)" />
      </div>
    );
  }
  if (pen) {
    rows.push(
      <p key="pen" className="text-[11px]">
        Pasture: {pen.status} · wear {Math.round(pen.wear * 100)}%{compaction > 0.05 ? ` · soil ${Math.round(compaction * 100)}% compacted` : ""}
      </p>
    );
  }
  if (zones.length > 0) {
    rows.push(
      <p key="zones" className="text-[11px]">
        Work zone: {zones.map((zone) => zone.name).join(", ")}
      </p>
    );
  }
  if (rows.length === 0) return null;
  return <div className={noteBox}>{rows}</div>;
}
