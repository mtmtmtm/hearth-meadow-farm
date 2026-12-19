"use client";

import { fetchNeighborDirectory } from "@/lib/persistence";
import type { FarmState, NeighborFarmSummary, PlayerAction, WeatherType } from "@/lib/types";
import {
  Award,
  Check,
  CloudLightning,
  CloudRain,
  Copy,
  Handshake,
  Home,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  PawPrint,
  Share2,
  Sprout,
  Store,
  Sun,
  Wind,
  X,
  type LucideIcon,
} from "lucide-react";
import { signIn, signOut, useSession } from "next-auth/react";
import { useEffect, useId, useRef, useState } from "react";
import { CoopHubSection } from "./CoopHubSection";

export interface NeighborsModalProps {
  open: boolean;
  state: FarmState;
  onClose: () => void;
  onVisitFarm: (farmId: string) => Promise<void>;
  onPublishFarm: () => Promise<{ ok: boolean; shareUrl?: string; error?: string }>;
  cloudSyncNote?: string | null;
  onAction?: (action: PlayerAction) => void;
}

type NeighborsTab = "directory" | "market" | "mail" | "trades" | "projects";

const NEIGHBOR_TABS: Array<{ id: NeighborsTab; label: string; icon: LucideIcon }> = [
  { id: "directory", label: "Directory", icon: Home },
  { id: "market", label: "Market", icon: Store },
  { id: "mail", label: "Postcards", icon: Mail },
  { id: "trades", label: "Trades", icon: Handshake },
  { id: "projects", label: "Co-op", icon: Award },
];

const btn =
  "ink-btn touch-target inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-[var(--cream)] px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40";
const input =
  "select-text min-h-11 min-w-0 flex-1 rounded-full border-2 border-[var(--ink)] px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--forest)]";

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
          ? "bg-[var(--jade)]/45"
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

export function NeighborsModal({
  open,
  state,
  onClose,
  onVisitFarm,
  onPublishFarm,
  cloudSyncNote = null,
  onAction,
}: NeighborsModalProps) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const codeId = `${titleId}-code`;
  const { data: session, status } = useSession();
  const [activeTab, setActiveTab] = useState<NeighborsTab>("directory");
  const [farms, setFarms] = useState<NeighborFarmSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [visitCode, setVisitCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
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
  }, [open, signedIn, state.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const visibleFarms = farms.filter((farm) => farm.id !== state.id);
  const hasPlayers = visibleFarms.some((farm) => !farm.isCurated);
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
    setAuthError(null);
    try {
      await signIn("google", { callbackUrl: "/?neighbors=1" });
    } catch {
      setAuthError("Could not open Google sign-in. Try again.");
      setAuthBusy(false);
    }
  };

  const googleSignOut = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOut({ callbackUrl: "/" });
    } catch {
      setAuthError("Could not sign out. Try again.");
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-end justify-center bg-[var(--ink)]/35 px-[max(var(--safe-left),var(--safe-right))] sm:items-center sm:px-[max(1rem,var(--safe-left),var(--safe-right))] sm:py-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ink-sheet animate-sheet-in font-ui flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl text-[var(--ink)] sm:max-h-[min(84dvh,48rem)] sm:rounded-3xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 justify-center sm:hidden" aria-hidden>
          <span
            className="flex h-5 w-20 touch-none items-center justify-center"
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              dragStartY.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId) || dragStartY.current === null) return;
              const offset = Math.max(0, event.clientY - dragStartY.current);
              sheetRef.current?.style.setProperty("translate", `0 ${offset}px`);
            }}
            onPointerUp={(event) => {
              if (!event.isPrimary || dragStartY.current === null) return;
              if (event.clientY - dragStartY.current >= 56) {
                dragStartY.current = null;
                onClose();
              }
            }}
            onLostPointerCapture={() => {
              dragStartY.current = null;
              sheetRef.current?.style.removeProperty("translate");
            }}
          >
            <span className="h-1 w-10 rounded-full bg-[var(--ink)]/30" />
          </span>
        </div>
        <header className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-2 sm:px-5 sm:pt-4">
          <div className="min-w-0">
            <h2 id={titleId} className="font-serif-cozy text-xl leading-tight sm:text-2xl">
              Neighbors &amp; Valley Co-op
            </h2>
          </div>
          <button
            type="button"
            className="ink-btn touch-target flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--cream)]"
            onClick={onClose}
            aria-label="Close neighbors"
          >
            <X className="size-[18px]" strokeWidth={2.5} aria-hidden />
          </button>
        </header>

        <nav
          className="grid shrink-0 grid-cols-3 gap-1.5 border-b border-[var(--ink)]/20 px-4 pb-3 pt-1 sm:grid-cols-5 sm:px-5"
          role="tablist"
          aria-label="Neighbors & Co-op sections"
        >
          {NEIGHBOR_TABS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(item.id)}
                className={`ink-btn touch-target flex min-h-10 items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold ${
                  active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="cozy-scroll min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-y-contain px-4 pb-[max(1rem,var(--safe-bottom))] pt-3 sm:px-5 sm:pb-5">
          {activeTab !== "directory" ? (
            <CoopHubSection
              state={state}
              onAction={onAction}
              initialTab={activeTab}
              hideTabs
              knownNeighbors={visibleFarms.filter(f => f.id.startsWith("g-") && !f.isCurated).map((f) => ({ id: f.id, name: f.name, ownerName: f.ownerName }))}
            />
          ) : (
            <>
          <section className="space-y-3">
            <h3 className="font-serif-cozy text-lg leading-tight">Neighbor directory</h3>
            <form
              className="flex flex-col gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                void visit(visitCode);
              }}
            >
              <label className="text-xs font-semibold" htmlFor={codeId}>
                Visit by farm code
              </label>
              <div className="flex min-w-0 gap-1.5">
                <input
                  id={codeId}
                  value={visitCode}
                  onChange={(event) => setVisitCode(event.target.value)}
                  placeholder="Enter a friend’s farm code"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className={`${input} bg-[var(--cream)] text-base sm:text-sm`}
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
            {error && <p role="alert" className="text-xs font-semibold text-[var(--terracotta)]">{error}</p>}
            {loading && <p role="status" className="text-sm text-[var(--ink-soft)]">Looking down the lane…</p>}
            {!loading && !hasPlayers && (
              <div className="rounded-2xl border border-dashed border-[var(--ink)]/35 bg-[var(--parchment-deep)]/50 px-3 py-3">
                <p className="font-serif-cozy text-base font-semibold">No player farms in the directory yet</p>
                <p className="mt-1 text-xs leading-snug text-[var(--ink-soft)]">
                  {visibleFarms.length > 0
                    ? "Visit a sample farm below or enter a friend’s farm code."
                    : "Enter a friend’s farm code or publish your own farm using the Share section below."}
                </p>
              </div>
            )}
            {visibleFarms.length > 0 && (
              <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {visibleFarms.map((farm) => (
                  <li key={farm.id} className="ink-card flex min-w-0 flex-col gap-2 rounded-2xl p-3">
                    <div>
                      <h4 className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                        <span className="[overflow-wrap:anywhere]">{farm.name}</span>
                        {farm.isCurated ? (
                          <span className="rounded-full bg-[var(--jade)] px-1.5 py-0.5 text-[10px] leading-none">Sample</span>
                        ) : (
                          <span className="rounded-full bg-[var(--forest)] px-1.5 py-0.5 text-[10px] leading-none text-[var(--cream)]">Player</span>
                        )}
                      </h4>
                      <p className="pt-1 text-xs leading-snug [overflow-wrap:anywhere] text-[var(--ink-soft)]">
                        {farm.ownerName} · {farm.tagline}
                      </p>
                    </div>
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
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
                        className={`${btn} ml-auto bg-[var(--wheat)]`}
                        aria-label={busyId === farm.id ? `Visiting ${farm.name}` : `Visit ${farm.name}`}
                        disabled={busyId !== null}
                        onClick={() => void visit(farm.id)}
                      >
                        <Home className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                        {busyId === farm.id ? "Visiting…" : "Visit farm"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="ink-card rounded-2xl p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="font-serif-cozy text-lg leading-tight">Google sign-in</h3>
                {signedIn ? (
                  <p className="pt-1 text-xs [overflow-wrap:anywhere] text-[var(--ink-soft)]">
                    Signed in as <span className="font-semibold text-[var(--ink)]">{session?.user?.name ?? session?.user?.email ?? "a Google user"}</span>.
                  </p>
                ) : (
                  <p className="pt-1 text-xs text-[var(--ink-soft)]">
                    Use your Google account to save your farm across devices.
                  </p>
                )}
                {signedIn && cloudSyncNote && (
                  <p className="pt-1 text-[11px] font-semibold text-[var(--forest)]">{cloudSyncNote}</p>
                )}
                {!googleConfigured && (
                  <p className="pt-1 text-[11px] font-semibold text-[var(--terracotta)]">
                    Google sign-in is currently unavailable.
                  </p>
                )}
              </div>
              {signedIn ? (
                <button
                  type="button"
                  className={`${btn} w-full sm:w-auto sm:shrink-0`}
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
                  className={`${btn} w-full bg-[var(--forest)] text-[var(--cream)] sm:w-auto sm:shrink-0`}
                  disabled={authBusy || !googleConfigured || status === "loading"}
                  onClick={() => void googleSignIn()}
                >
                  <LogIn className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                  {status === "loading" ? "Checking sign-in…" : authBusy ? "Opening Google…" : "Sign in with Google"}
                </button>
              )}
            </div>
            {authError && <p role="alert" className="pt-2 text-xs font-semibold text-[var(--terracotta)]">{authError}</p>}
          </section>

          <section className="ink-card rounded-2xl p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="font-serif-cozy text-lg leading-tight">Share your farm</h3>
                <p className="pt-1 text-xs text-[var(--ink-soft)]">
                  {signedIn
                    ? "Publish a snapshot friends can visit with your link or farm code."
                    : "Sign in with Google to publish your farm and get a shareable link."}
                </p>
                <span className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--ink)]/25 bg-[var(--cream)] px-2.5 py-0.5 text-[11px]">
                  <span className="shrink-0 text-[var(--ink-soft)]">Farm code</span>
                  <code className="select-text font-semibold tabular-nums [overflow-wrap:anywhere]">{state.id}</code>
                </span>
              </div>
              <button
                type="button"
                className={`${btn} w-full bg-[var(--wheat)] text-sm sm:w-auto sm:shrink-0`}
                disabled={publishing || !signedIn}
                onClick={() => void publish()}
              >
                <Share2 className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                {publishing ? "Publishing…" : "Publish farm"}
              </button>
            </div>
            {shareUrl && (
              <div className="mt-3 flex items-center gap-1.5">
                <input
                  readOnly
                  value={shareUrl}
                  aria-label="Shareable farm URL"
                  onFocus={(event) => event.currentTarget.select()}
                  className={`${input} bg-[var(--parchment)] text-base sm:text-sm`}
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
                  {copied ? "Copied!" : "Copy link"}
                </button>
              </div>
            )}
            {shareError && <p role="alert" className="pt-2 text-xs font-semibold text-[var(--terracotta)]">{shareError}</p>}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="font-serif-cozy text-lg leading-tight">Guestbook notes</h3>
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
                    <p className="font-serif-cozy text-sm italic leading-snug [overflow-wrap:anywhere]">“{note.message}”</p>
                    <p className="pt-1 text-[11px] [overflow-wrap:anywhere] text-[var(--ink-soft)]">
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
