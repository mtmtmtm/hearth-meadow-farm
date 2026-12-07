"use client";

import { fetchNeighborDirectory } from "@/lib/persistence";
import type { FarmState, NeighborFarmSummary, WeatherType } from "@/lib/types";
import { Copy, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

export interface NeighborsModalProps {
  open: boolean;
  state: FarmState;
  onClose: () => void;
  onVisitFarm: (farmId: string) => Promise<void>;
  onPublishFarm: () => Promise<{ ok: boolean; shareUrl?: string; error?: string }>;
}

const btn =
  "ink-btn inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--cream)] px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40";

function weatherWord(weather: WeatherType): string {
  if (weather === "sunny") return "Sunny";
  if (weather === "breezy") return "Breezy";
  if (weather === "rain") return "Rain";
  return "Storm";
}

function formatWhen(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const field = document.createElement("textarea");
      field.value = text;
      field.setAttribute("readonly", "true");
      document.body.appendChild(field);
      field.select();
      const ok = document.execCommand("copy");
      field.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function NeighborsModal({ open, state, onClose, onVisitFarm, onPublishFarm }: NeighborsModalProps) {
  const titleId = useId();
  const [farms, setFarms] = useState<NeighborFarmSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [visitCode, setVisitCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    void fetchNeighborDirectory().then((list) => {
      if (cancelled) return;
      setFarms(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const notes = [...state.guestbook].sort((a, b) => b.timestamp - a.timestamp);

  const visit = async (farmId: string) => {
    const id = farmId.trim();
    if (!id) return;
    setBusyId(id);
    setError(null);
    try {
      await onVisitFarm(id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That farm could not be found.");
    } finally {
      setBusyId(null);
    }
  };

  const publish = async () => {
    setPublishing(true);
    setShareError(null);
    try {
      const result = await onPublishFarm();
      if (!result.ok || !result.shareUrl) {
        setShareError(result.error ?? "Could not share the farm.");
        return;
      }
      setShareUrl(result.shareUrl);
      const list = await fetchNeighborDirectory();
      setFarms(list);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : "Could not share the farm.");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[rgba(73,51,43,0.28)] p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-panel flex max-h-[78vh] w-full max-w-xl flex-col rounded-3xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-[rgba(73,51,43,0.15)] px-4 py-3">
          <div>
            <h2 id={titleId} className="text-lg leading-tight">
              Visit Other Farms
            </h2>
            <p className="text-xs text-[var(--ink-soft)]">Neighbor meadows and farms friends have shared</p>
          </div>
          <button type="button" className={btn} onClick={onClose} aria-label="Close neighbors">
            <X className="h-3.5 w-3.5" strokeWidth={2.25} />
          </button>
        </header>

        <div className="cozy-scroll flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
          <section className="rounded-2xl bg-[var(--cream)] px-3 py-3">
            <h3 className="text-sm">Share Your Farm</h3>
            <p className="pb-2 text-[11px] text-[var(--ink-soft)]">Farm code · {state.id}</p>
            <button type="button" className={`${btn} bg-[var(--wheat)]`} disabled={publishing} onClick={() => void publish()}>
              {publishing ? "Sharing…" : "Share Your Farm"}
            </button>
            {shareUrl && (
              <div className="mt-2 flex items-center gap-1">
                <input
                  readOnly
                  value={shareUrl}
                  aria-label="Shareable farm URL"
                  className="select-text min-w-0 flex-1 rounded-xl border-2 border-[var(--ink)] bg-[var(--parchment)] px-2 py-1 text-xs outline-none"
                />
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    void copyText(shareUrl).then((ok) => {
                      setCopied(ok);
                      window.setTimeout(() => setCopied(false), 1600);
                    });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" strokeWidth={2.25} />
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
            {shareError && <p className="pt-2 text-xs text-[var(--terracotta)]">{shareError}</p>}
          </section>

          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void visit(visitCode);
            }}
          >
            <label className="text-sm" htmlFor="farm-code">
              Visit by Farm Code / ID
            </label>
            <input
              id="farm-code"
              value={visitCode}
              onChange={(event) => setVisitCode(event.target.value)}
              placeholder="friend's farm id"
              className="select-text min-w-[12rem] flex-1 rounded-xl border-2 border-[var(--ink)] bg-[var(--cream)] px-3 py-1.5 text-sm outline-none"
            />
            <button type="submit" className={`${btn} bg-[var(--forest)] text-[var(--cream)]`} disabled={!visitCode.trim() || busyId !== null}>
              Visit
            </button>
          </form>
          {error && <p className="text-xs text-[var(--terracotta)]">{error}</p>}

          <section className="flex flex-col gap-2">
            {loading && <p className="text-sm text-[var(--ink-soft)]">Looking down the lane…</p>}
            {!loading && farms.length === 0 && (
              <p className="text-sm text-[var(--ink-soft)]">No published meadows yet. Share yours, or try a friend's farm code.</p>
            )}
            {farms.map((farm) => (
              <article key={farm.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--cream)] px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm">
                    {farm.name}
                    {farm.isCurated && (
                      <span className="ml-2 rounded-full bg-[var(--jade)] px-1.5 py-0.5 text-[10px]">Neighbor</span>
                    )}
                  </p>
                  <p className="text-[11px] text-[var(--ink-soft)]">
                    {farm.ownerName} · {farm.tagline}
                  </p>
                  <p className="text-[11px] text-[var(--ink-soft)]">
                    {farm.cropCount} crops · {farm.animalCount} animals · {weatherWord(farm.weather)}
                  </p>
                </div>
                <button
                  type="button"
                  className={`${btn} bg-[var(--wheat)] shrink-0`}
                  disabled={busyId !== null || farm.id === state.id}
                  onClick={() => void visit(farm.id)}
                >
                  {farm.id === state.id ? "This meadow" : busyId === farm.id ? "Visiting…" : "Visit Farm"}
                </button>
              </article>
            ))}
          </section>

          <section>
            <h3 className="pb-1 text-sm">Guestbook Notes</h3>
            {notes.length === 0 && <p className="text-sm text-[var(--ink-soft)]">No notes yet. Visitors will leave kind words here.</p>}
            <ul className="flex flex-col gap-2">
              {notes.map((note) => (
                <li key={note.id} className="rounded-2xl bg-[var(--parchment-deep)] px-3 py-2">
                  <p className="text-sm">“{note.message}”</p>
                  <p className="text-[11px] text-[var(--ink-soft)]">
                    {note.visitorName} · {formatWhen(note.timestamp)}
                    {note.helpedWaterCount > 0 ? ` · Watered ${note.helpedWaterCount} crop${note.helpedWaterCount === 1 ? "" : "s"}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
