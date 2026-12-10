"use client";

import { fetchNeighborDirectory } from "@/lib/persistence";
import type { FarmState, NeighborFarmSummary, WeatherType } from "@/lib/types";
import {
  Check,
  CloudLightning,
  CloudRain,
  Copy,
  Home,
  LogIn,
  LogOut,
  MessageCircle,
  PawPrint,
  Share2,
  Sprout,
  Sun,
  Wind,
  X,
} from "lucide-react";
import { signIn, signOut, useSession } from "next-auth/react";
import { useEffect, useId, useState } from "react";

export interface NeighborsModalProps {
  open: boolean;
  state: FarmState;
  onClose: () => void;
  onVisitFarm: (farmId: string) => Promise<void>;
  onPublishFarm: () => Promise<{ ok: boolean; shareUrl?: string; error?: string }>;
  cloudSyncNote?: string | null;
}

const btn =
  "ink-btn touch-target inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--cream)] px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40";

function weatherWord(weather: WeatherType): string {
  if (weather === "sunny") return "Sunny";
  if (weather === "breezy") return "Breezy";
  if (weather === "rain") return "Rain";
  return "Storm";
}

function WeatherBadge({ weather }: { weather: WeatherType }) {
  const Icon = weather === "sunny" ? Sun : weather === "breezy" ? Wind : weather === "rain" ? CloudRain : CloudLightning;
  const tone =
    weather === "sunny"
      ? "bg-[var(--wheat-soft)]"
      : weather === "breezy"
        ? "bg-[var(--jade)]/25"
        : weather === "rain"
          ? "bg-[#cfe1e3]"
          : "bg-[var(--terracotta-soft)]";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border border-[var(--ink)]/20 px-2 py-0.5 text-[11px] ${tone}`}>
      <Icon className="h-3 w-3" strokeWidth={2.25} aria-hidden />
      {weatherWord(weather)}
    </span>
  );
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

export function NeighborsModal({ open, state, onClose, onVisitFarm, onPublishFarm, cloudSyncNote = null }: NeighborsModalProps) {
  const titleId = useId();
  const { data: session, status } = useSession();
  const [farms, setFarms] = useState<NeighborFarmSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [visitCode, setVisitCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState(true);

  const signedIn = status === "authenticated" && !!session?.user;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      fetchNeighborDirectory(),
      fetch("/api/auth/session-status", { cache: "no-store" })
        .then((res) => res.json() as Promise<{ googleConfigured?: boolean }>)
        .catch(() => ({ googleConfigured: false })),
    ]).then(([list, authStatus]) => {
      if (cancelled) return;
      setFarms(list);
      setGoogleConfigured(authStatus.googleConfigured !== false);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, signedIn]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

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
    if (!signedIn) {
      setShareError("Sign in with Google first so neighbors know whose meadow to visit.");
      return;
    }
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

  const googleSignIn = async () => {
    setAuthBusy(true);
    setShareError(null);
    try {
      await signIn("google", { callbackUrl: "/?neighbors=1" });
    } catch {
      setShareError("Google sign-in failed. Check that OAuth credentials are configured.");
      setAuthBusy(false);
    }
  };

  const googleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOut({ callbackUrl: "/" });
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-end justify-center bg-[rgba(73,51,43,0.32)] p-0 sm:items-center sm:p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-sheet animate-sheet-in font-ui flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:max-h-[min(84dvh,46rem)] sm:rounded-3xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden>
          <span className="h-1.5 w-11 rounded-full bg-[var(--ink)]/25" />
        </div>
        <header className="flex items-start justify-between gap-3 border-b border-[var(--ink)]/15 px-4 pb-3 pt-2 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[var(--ink-muted)]">Down the lane</p>
            <h2 id={titleId} className="font-serif-cozy text-xl leading-tight sm:text-2xl">
              Visit Other Farms
            </h2>
            <p className="pt-0.5 text-xs text-[var(--ink-soft)]">Sign in with Google, share your meadow, and visit friends</p>
          </div>
          <button
            type="button"
            className="ink-btn touch-target flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--cream)]"
            onClick={onClose}
            aria-label="Close neighbors"
          >
            <X className="h-4.5 w-4.5" strokeWidth={2.5} />
          </button>
        </header>

        <div className="cozy-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,var(--safe-bottom))] pt-3 sm:px-5 sm:pb-5">
          <section className="ink-card animate-pop-in rounded-2xl bg-[var(--jade)]/20! p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="font-serif-cozy text-base leading-tight">Google Neighbor Pass</h3>
                {signedIn ? (
                  <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">
                    Signed in as <span className="font-semibold text-[var(--ink)]">{session?.user?.name ?? session?.user?.email}</span>
                    . Your meadow cloud-saves to this account on any device.
                  </p>
                ) : (
                  <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">
                    Sign in to cloud-save your farm and visit the same meadow from any computer.
                  </p>
                )}
                {signedIn && cloudSyncNote && (
                  <p className="pt-1 text-[11px] font-semibold text-[var(--forest)]">{cloudSyncNote}</p>
                )}
                {!googleConfigured && (
                  <p className="pt-1 text-[11px] font-semibold text-[var(--terracotta)]">
                    Google OAuth is not configured on this deploy yet (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET).
                  </p>
                )}
              </div>
              {signedIn ? (
                <button
                  type="button"
                  className={`${btn} w-full sm:w-auto`}
                  disabled={authBusy}
                  onClick={() => void googleSignOut()}
                >
                  {session?.user?.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={session.user.image} alt="" className="h-5 w-5 rounded-full" />
                  ) : (
                    <LogOut className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                  )}
                  {authBusy ? "Signing out…" : "Sign out"}
                </button>
              ) : (
                <button
                  type="button"
                  className={`${btn} w-full bg-[var(--forest)] text-[var(--cream)] sm:w-auto`}
                  disabled={authBusy || !googleConfigured || status === "loading"}
                  onClick={() => void googleSignIn()}
                >
                  <LogIn className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                  {authBusy || status === "loading" ? "Opening Google…" : "Sign in with Google"}
                </button>
              )}
            </div>
          </section>

          <section className="ink-card animate-pop-in rounded-2xl bg-[var(--wheat-soft)]/60! p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="font-serif-cozy text-base leading-tight">Share Your Farm</h3>
                <p className="pt-0.5 text-[11px] text-[var(--ink-soft)]">
                  {signedIn
                    ? "Publish a live snapshot friends can visit with your link or farm code."
                    : "Sign in with Google first, then publish your meadow to the neighbor directory."}
                </p>
                <span className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--ink)]/25 bg-[var(--cream)] px-2.5 py-0.5 text-[11px]">
                  <span className="text-[var(--ink-soft)]">Farm code</span>
                  <code className="select-text truncate font-semibold tabular-nums">{state.id}</code>
                </span>
              </div>
              <button
                type="button"
                className={`${btn} w-full bg-[var(--wheat)] text-sm sm:w-auto`}
                disabled={publishing || !signedIn}
                onClick={() => void publish()}
              >
                <Share2 className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                {publishing ? "Sharing…" : "Share Your Farm"}
              </button>
            </div>
            {shareUrl && (
              <div className="mt-3 flex items-center gap-1.5">
                <input
                  readOnly
                  value={shareUrl}
                  aria-label="Shareable farm URL"
                  onFocus={(event) => event.currentTarget.select()}
                  className="select-text min-w-0 flex-1 rounded-full border-2 border-[var(--ink)] bg-[var(--parchment)] px-3 py-2 text-xs outline-none"
                />
                <button
                  type="button"
                  className={`${btn} shrink-0 ${copied ? "bg-[var(--forest)] text-[var(--cream)]" : ""}`}
                  aria-live="polite"
                  onClick={() => {
                    void copyText(shareUrl).then((ok) => {
                      setCopied(ok);
                      window.setTimeout(() => setCopied(false), 1600);
                    });
                  }}
                >
                  {copied ? <Check className="h-3.5 w-3.5" strokeWidth={2.75} /> : <Copy className="h-3.5 w-3.5" strokeWidth={2.25} />}
                  {copied ? "Copied!" : "Copy Link"}
                </button>
              </div>
            )}
            {shareError && <p className="pt-2 text-xs font-semibold text-[var(--terracotta)]">{shareError}</p>}
          </section>

          <form
            className="ink-card flex flex-col gap-2 rounded-2xl p-3 sm:flex-row sm:items-center"
            onSubmit={(event) => {
              event.preventDefault();
              void visit(visitCode);
            }}
          >
            <label className="text-sm font-semibold sm:shrink-0" htmlFor="farm-code">
              Visit by Farm Code / ID
            </label>
            <div className="flex min-w-0 flex-1 gap-1.5">
              <input
                id="farm-code"
                value={visitCode}
                onChange={(event) => setVisitCode(event.target.value)}
                placeholder="friend's farm id"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                className="select-text min-w-0 flex-1 rounded-full border-2 border-[var(--ink)] bg-[var(--cream)] px-3 py-2 text-base outline-none sm:text-sm"
              />
              <button
                type="submit"
                className={`${btn} shrink-0 bg-[var(--forest)] text-[var(--cream)]`}
                disabled={!visitCode.trim() || busyId !== null}
              >
                {busyId !== null && busyId === visitCode.trim() ? "Visiting…" : "Visit"}
              </button>
            </div>
          </form>
          {error && <p className="-mt-2 text-xs font-semibold text-[var(--terracotta)]">{error}</p>}

          <section className="flex flex-col gap-2">
            <h3 className="font-serif-cozy text-base leading-tight">Neighbor Directory</h3>
            {loading && <p className="text-sm text-[var(--ink-soft)]">Looking down the lane…</p>}
            {!loading && farms.length === 0 && (
              <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 px-3 py-3 text-sm text-[var(--ink-soft)]">
                No published meadows yet. Sign in, share yours, or try a friend&apos;s farm code.
              </p>
            )}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {farms.map((farm) => {
                const mine = farm.id === state.id;
                return (
                  <article key={farm.id} className="ink-card animate-pop-in flex flex-col gap-2 rounded-2xl p-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                        <span className="truncate">{farm.name}</span>
                        {farm.isCurated && (
                          <span className="rounded-full bg-[var(--jade)] px-1.5 py-0.5 text-[10px] leading-none">Neighbor</span>
                        )}
                        {mine && (
                          <span className="rounded-full bg-[var(--wheat)] px-1.5 py-0.5 text-[10px] leading-none">Yours</span>
                        )}
                      </p>
                      <p className="pt-0.5 text-[11px] leading-snug text-[var(--ink-soft)]">
                        {farm.ownerName} · {farm.tagline}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ink)]/20 bg-[var(--parchment)] px-2 py-0.5 text-[11px] tabular-nums">
                        <Sprout className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                        {farm.cropCount} crops
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ink)]/20 bg-[var(--parchment)] px-2 py-0.5 text-[11px] tabular-nums">
                        <PawPrint className="h-3 w-3" strokeWidth={2.25} aria-hidden />
                        {farm.animalCount} animals
                      </span>
                      <WeatherBadge weather={farm.weather} />
                    </div>
                    <button
                      type="button"
                      className={`${btn} mt-auto w-full bg-[var(--wheat)] text-sm`}
                      disabled={busyId !== null || mine}
                      onClick={() => void visit(farm.id)}
                    >
                      <Home className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                      {mine ? "This meadow" : busyId === farm.id ? "Visiting…" : "Visit Farm"}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="font-serif-cozy text-base leading-tight">Guestbook Notes</h3>
            {notes.length === 0 && (
              <p className="rounded-2xl border border-dashed border-[var(--ink)]/30 px-3 py-3 text-sm text-[var(--ink-soft)]">
                No notes yet. Visitors will leave kind words here.
              </p>
            )}
            {notes.length > 0 && (
              <ol className="relative flex flex-col gap-2.5 border-l-2 border-dashed border-[var(--ink)]/20 pl-4">
                {notes.map((note) => (
                  <li key={note.id} className="relative rounded-2xl bg-[var(--parchment-deep)] px-3 py-2.5">
                    <span
                      className="absolute -left-[1.6rem] top-3 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--cream)]"
                      aria-hidden
                    >
                      <MessageCircle className="h-2.5 w-2.5" strokeWidth={2.75} />
                    </span>
                    <p className="font-serif-cozy text-sm italic leading-snug">“{note.message}”</p>
                    <p className="pt-1 text-[11px] text-[var(--ink-soft)]">
                      <span className="font-semibold text-[var(--ink)]">{note.visitorName}</span> · {formatWhen(note.timestamp)}
                      {note.helpedWaterCount > 0
                        ? ` · Watered ${note.helpedWaterCount} crop${note.helpedWaterCount === 1 ? "" : "s"}`
                        : ""}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
