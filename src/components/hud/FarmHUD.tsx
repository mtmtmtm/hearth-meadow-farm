"use client";

import React, { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { CableCar, Droplets, Fence, Layers, Locate, Minus, Mountain, Plus, Sprout, X } from "lucide-react";
import { LogisticsBoard } from "./BasketLines";
import { PenBoard } from "./PenHealth";
import { penReports } from "@/sim/animals";
import type {
  ActionResult,
  ActivityToast,
  CropId,
  FarmState,
  FishSpecies,
  MachineryId,
  MapLensMode,
  PlayerAction,
  SelectedTarget,
  ToolMode,
  WelcomeBackSummary,
} from "@/lib/types";
import { FiveMinPromptModal } from "@/components/hud/FiveMinPromptModal";
import { Hotbar } from "@/components/hud/Hotbar";
import { InspectorPanel } from "@/components/hud/InspectorPanel";
import { JournalModal, type JournalTab } from "@/components/hud/JournalModal";
import { NeighborsModal } from "@/components/hud/NeighborsModal";
import { ShopModal, type ShopTab } from "@/components/hud/ShopModal";
import { readNextBeat, TopBar } from "@/components/hud/TopBar";
import { WelcomeBackModal } from "@/components/hud/WelcomeBackModal";
import { useDeviceLayout, type DeviceLayout } from "@/components/hud/useDeviceLayout";

export interface FarmHUDProps {
  state: FarmState;
  toolMode: ToolMode;
  onToolModeChange: (mode: ToolMode) => void;
  selectedCrop: CropId;
  onSelectedCropChange: (crop: CropId) => void;
  /** Crop plan applied when the Field tool paints a range. Omitted means Anything. */
  selectedFieldCrop?: CropId | "anything";
  onSelectedFieldCropChange?: (crop: CropId | "anything") => void;
  selectedFish?: FishSpecies;
  onSelectedFishChange?: (species: FishSpecies) => void;
  selectedMachinery: MachineryId;
  onSelectedMachineryChange: (machinery: MachineryId) => void;
  hoveredTile: { x: number; z: number } | null;
  muted: boolean;
  onToggleMute: () => void;
  onAction: (action: PlayerAction) => ActionResult;
  isVisiting: boolean;
  visitingFarmLabel?: string;
  onVisitFarm: (farmId: string) => Promise<void>;
  onReturnHome: () => void;
  onPublishFarm: () => Promise<{ ok: boolean; shareUrl?: string; error?: string }>;
  cloudSyncNote?: string | null;
  onCenterCamera: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onUiClick?: (kind?: "tap" | "open" | "close") => void;
  mapLens?: MapLensMode;
  onMapLensChange?: (lens: MapLensMode) => void;
  onFocusCoord?: (x: number, z: number) => void;
  welcomeBack: WelcomeBackSummary | null;
  onDismissWelcomeBack: () => void;
  onAcceptSuggestion?: (suggestion: NonNullable<WelcomeBackSummary["letterSuggestion"]>) => void;
  autonomous?: boolean;
  onToggleAutonomous?: () => void;
  selectedTarget?: SelectedTarget | null;
  onSelectTarget?: (target: SelectedTarget | null) => void;
  carryingAnimalId?: string | null;
  onSetCarryingAnimal?: (animalId: string | null) => void;
  movingWarehouse?: boolean;
  onSetMovingWarehouse?: (moving: boolean) => void;
}

/** Extra top-bar row that notices must clear (mirrors TopBar's status strip). */
function topStatusRow(state: FarmState, isVisiting: boolean, mobile: boolean): boolean {
  const now = Date.now();
  if (isVisiting) return true;
  if (state.activeEvent && now < state.activeEvent.endsAt) return true;
  if (!mobile) return false;
  if (readNextBeat(state, now)) return true;
  if (state.countyFair?.fairWeekActive) return true;
  const enclosure = state.enclosure;
  if (enclosure.escapedAnimalIds.length > 0 || enclosure.openGaps.length > 0 || enclosure.damagedFences.length > 0) {
    return true;
  }
  const transit = state.transit?.activeOrder;
  return Boolean(transit && !transit.fulfilled && transit.departsAt > now);
}

function noticeOffsetRem(layout: DeviceLayout, statusRow: boolean): number {
  const base = layout.isShortLandscape ? 3.2 : layout.isMobile ? 3.95 : 4.25;
  return base + (statusRow ? (layout.isShortLandscape ? 1.9 : 2.25) : 0);
}

function namedCart(text: string): string | undefined {
  return text.match(/^(.+?)'s cart/)?.[1];
}

/** Calm, slightly juicier faces for thrills, recoveries, and the merchant's walk. Other toasts stay as the sim wrote them. */
function presentToast(event: ActivityToast): { kicker: string | null; text: string } {
  const { id, text } = event;
  if (id.startsWith("merchant-arrive-")) {
    const name = namedCart(text);
    return {
      kicker: "Cart",
      text: name
        ? `${name}'s cart rolled up to the gate. Trade while the awning is up.`
        : "A cart rolled up to the gate. Trade while the awning is up.",
    };
  }
  if (id.startsWith("merchant-leave-")) {
    const name = namedCart(text);
    return {
      kicker: "Cart",
      text: name ? `${name}'s cart is walking out along the lane.` : "The cart is walking out along the lane.",
    };
  }
  if (id.startsWith("merchant-trade-")) {
    return { kicker: "Trade", text: text.replace(" traded with ", " shook hands with ").replace(/!$/, ".") };
  }
  if (id.startsWith("pest-raid-")) {
    if (event.tone === "success") {
      return { kicker: "All clear", text: "A pest raid buzzed by — your guards turned it away." };
    }
    return { kicker: "Thrill", text };
  }
  if (id.startsWith("crow-flock-")) {
    if (event.tone === "success") {
      return { kicker: "All clear", text: "A crow flock circled, but the guards kept them off the beds." };
    }
    return { kicker: "Thrill", text };
  }
  if (id.startsWith("fox-herd-") || id.startsWith("fox-fence-")) {
    return { kicker: "Thrill", text };
  }
  if (id.startsWith("payday-recover-")) {
    return { kicker: "Crew", text };
  }
  if (id.startsWith("neglect-hungry-")) {
    return { kicker: "Care", text };
  }
  if (id.startsWith("parched-")) {
    return { kicker: "Care", text };
  }
  if (id.startsWith("crowd-death-")) {
    return { kicker: "Crowded", text };
  }
  if (id.startsWith("worldevent-")) {
    if (text.startsWith("Sudden Pest Raid")) {
      return { kicker: "Thrill", text: "A pest raid is on the beds. Tend them and it passes." };
    }
    if (text.startsWith("Fox at the Fence")) {
      return { kicker: "Thrill", text: "A fox is at the fence. The herd stays jumpy until the scare passes." };
    }
    if (text.startsWith("Crow Flock")) {
      return { kicker: "Thrill", text: "A crow flock is overhead. Shoo the grain and the orchard." };
    }
  }
  if (id.startsWith("honk-")) {
    const name = text.match(/^(.+?) honked/)?.[1];
    return { kicker: "All clear", text: name ? `${name} honked the crows off. The beds are quiet.` : "The crows are off the beds." };
  }
  if (id.startsWith("companionpest-")) {
    return { kicker: "All clear", text: text.replace(/! Woof!$/, ".").replace(/!$/, ".") };
  }
  if (id.startsWith("peck-")) {
    return { kicker: "All clear", text: text.replace(" — tasty garden patrol!", ". The bed is clear.") };
  }
  if (id.startsWith("hedgehog-snack-")) {
    return { kicker: "All clear", text: "A hedgehog snuffled up a slug. The garden is a little safer." };
  }
  if (id.startsWith("douse-")) return { kicker: "All clear", text };
  if (id.startsWith("fire-out-")) return { kicker: "All clear", text: "The ember is out. The grass is quiet again." };
  if (id.startsWith("fire-rain-")) return { kicker: "All clear", text: "Rain settled the meadow embers." };
  if (id.startsWith("silt-")) return { kicker: "All clear", text: "The flood slipped away and left rich silt on the low ground." };
  if (id.startsWith("goat-tidy-")) {
    const name = text.match(/^(.+?) nibbled/)?.[1];
    return { kicker: "All clear", text: name ? `${name} nibbled the hedgerow tidy again.` : "The hedgerow is tidy again." };
  }
  return { kicker: null, text };
}

/** Calm entrance for every toast. Stress kickers also breathe; reduced motion strips both. */
function toastKickerClass(kicker: string): string {
  const tone =
    kicker === "Thrill"
      ? "toast-kicker-thrill"
      : kicker === "Care"
        ? "toast-kicker-care"
        : kicker === "Crowded"
          ? "toast-kicker-crowded"
          : kicker === "Crew"
            ? "toast-kicker-crew"
            : "toast-kicker-quiet";
  const pulse = kicker === "Thrill" || kicker === "Care" || kicker === "Crowded" || kicker === "Crew" ? " toast-kicker-pulse" : "";
  return `toast-kicker ${tone}${pulse}`;
}

function isGenericThrillToast(event: ActivityToast): boolean {
  if (!event.id.startsWith("worldevent-")) return false;
  return (
    event.text.startsWith("Sudden Pest Raid") ||
    event.text.startsWith("Fox at the Fence") ||
    event.text.startsWith("Crow Flock")
  );
}

export default function FarmHUD(props: FarmHUDProps): React.JSX.Element {
  const {
    state,
    toolMode,
    onToolModeChange,
    selectedCrop,
    onSelectedCropChange,
    selectedMachinery,
    onSelectedMachineryChange,
    hoveredTile,
    muted,
    onToggleMute,
    onAction,
    isVisiting,
    visitingFarmLabel,
    onVisitFarm,
    onReturnHome,
    onPublishFarm,
    cloudSyncNote = null,
    onCenterCamera,
    onZoomIn,
    onZoomOut,
    onUiClick,
    mapLens = "none",
    onMapLensChange,
    onFocusCoord,
    welcomeBack,
    onDismissWelcomeBack,
    selectedTarget = null,
    onSelectTarget,
    carryingAnimalId = null,
    onSetCarryingAnimal,
    movingWarehouse = false,
    onSetMovingWarehouse,
  } = props;

  const layout = useDeviceLayout();

  const [fallbackFish, setFallbackFish] = useState<FishSpecies>(props.selectedFish ?? "carp");
  const selectedFish = props.selectedFish ?? fallbackFish;
  const onSelectedFishChange = props.onSelectedFishChange ?? setFallbackFish;

  const [fallbackFieldCrop, setFallbackFieldCrop] = useState<CropId | "anything">(props.selectedFieldCrop ?? "anything");
  const selectedFieldCrop = props.selectedFieldCrop ?? fallbackFieldCrop;
  const onSelectedFieldCropChange = props.onSelectedFieldCropChange ?? setFallbackFieldCrop;

  const [journalOpen, setJournalOpen] = useState(false);
  const [journalTab, setJournalTab] = useState<JournalTab>("orders");
  const [shopOpen, setShopOpen] = useState(false);
  const [shopTab, setShopTab] = useState<ShopTab>("market");
  const [neighborsOpen, setNeighborsOpen] = useState(false);
  const [lensMenuOpen, setLensMenuOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteName, setNoteName] = useState("");
  const [noteText, setNoteText] = useState("");
  const [coffeeEnabled, setCoffeeEnabled] = useState(false);
  const [coffeeCurrency, setCoffeeCurrency] = useState("usd");
  const [coffeeDefaultCents, setCoffeeDefaultCents] = useState(500);
  const [coffeeOptionsCents, setCoffeeOptionsCents] = useState<number[]>([300, 500, 1000]);
  const [coffeeStatusLoaded, setCoffeeStatusLoaded] = useState(false);
  const [accountHasTipped, setAccountHasTipped] = useState(false);
  const [localTipped, setLocalTipped] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("hearth-meadow-tipped-v1") === "1";
    } catch {
      return false;
    }
  });
  const [googleConfigured, setGoogleConfigured] = useState(true);
  const [fiveMinPromptOpen, setFiveMinPromptOpen] = useState(false);
  const [fiveMinDismissed, setFiveMinDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("hearth-meadow-5min-prompt-dismissed-v1") === "1";
    } catch {
      return false;
    }
  });
  const [playtimeMs, setPlaytimeMs] = useState(() => {
    if (typeof window === "undefined") return 0;
    try {
      const saved = Number(window.localStorage.getItem("hearth-meadow-playtime-ms-v1") ?? "0");
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [coffeeNotice, setCoffeeNotice] = useState<string | null>(null);
  const { data: authSession, status: authStatus } = useSession();
  const signedIn = authStatus === "authenticated" && !!authSession?.user;

  // Return from Google OAuth with ?neighbors=1 and reopen the visit sheet.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("neighbors") !== "1") return;
    setNeighborsOpen(true);
    params.delete("neighbors");
    const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetch("/api/coffee/status", { cache: "no-store" })
        .then(
          (res) =>
            res.json() as Promise<{
              configured?: boolean;
              hasTipped?: boolean;
              currency?: string;
              defaultAmountCents?: number;
              amountOptionsCents?: number[];
            }>
        )
        .catch(() => ({ configured: false, hasTipped: false }) as {
          configured?: boolean;
          hasTipped?: boolean;
          currency?: string;
          defaultAmountCents?: number;
          amountOptionsCents?: number[];
        }),
      fetch("/api/auth/session-status", { cache: "no-store" })
        .then((res) => res.json() as Promise<{ googleConfigured?: boolean }>)
        .catch(() => ({ googleConfigured: false })),
    ]).then(([coffeeData, authData]) => {
      if (cancelled) return;
      setCoffeeEnabled(Boolean(coffeeData.configured));
      if (coffeeData.currency) setCoffeeCurrency(coffeeData.currency);
      if (typeof coffeeData.defaultAmountCents === "number") setCoffeeDefaultCents(coffeeData.defaultAmountCents);
      if (Array.isArray(coffeeData.amountOptionsCents) && coffeeData.amountOptionsCents.length > 0) {
        setCoffeeOptionsCents(coffeeData.amountOptionsCents);
      }
      if (coffeeData.hasTipped) {
        setAccountHasTipped(true);
        state.supporterTippedAt ||= Date.now();
        try {
          window.localStorage.setItem("hearth-meadow-tipped-v1", "1");
        } catch {
          // ignore storage errors
        }
      }
      setGoogleConfigured(authData.googleConfigured !== false);
      setCoffeeStatusLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [signedIn, state]);

  // Stripe Checkout return: thank-you / cancel banners + permanent tip recording.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const coffee = params.get("coffee");
    if (coffee !== "thanks" && coffee !== "cancel") return;
    const sessionId = params.get("session_id");
    setCoffeeNotice(
      coffee === "thanks"
        ? "Thank you for the coffee — the meadow appreciates you."
        : "Coffee checkout cancelled. The kettle stays warm."
    );
    if (coffee === "thanks") {
      setLocalTipped(true);
      setAccountHasTipped(true);
      setFiveMinPromptOpen(false);
      state.supporterTippedAt ||= Date.now();
      try {
        window.localStorage.setItem("hearth-meadow-tipped-v1", "1");
      } catch {
        // ignore storage errors
      }
      if (sessionId) {
        void fetch("/api/coffee/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId }),
        }).catch(() => undefined);
      }
    }
    params.delete("coffee");
    params.delete("session_id");
    const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", next);
  }, [state]);

  const hasTipped =
    accountHasTipped ||
    localTipped ||
    Boolean(typeof state.supporterTippedAt === "number" && state.supporterTippedAt > 0);

  // Track active playtime (5 min threshold for Google login & tips recommendation).
  useEffect(() => {
    if (typeof window === "undefined" || isVisiting) return;
    const FIVE_MIN_MS = 5 * 60 * 1000;
    if (playtimeMs >= FIVE_MIN_MS) return;
    const TICK_MS = 5000;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setPlaytimeMs((prev) => {
        const next = prev + TICK_MS;
        try {
          window.localStorage.setItem("hearth-meadow-playtime-ms-v1", String(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    }, TICK_MS);
    return () => window.clearInterval(interval);
  }, [isVisiting, playtimeMs]);

  useEffect(() => {
    if (!coffeeNotice) return;
    const timer = window.setTimeout(() => setCoffeeNotice(null), 5500);
    return () => window.clearTimeout(timer);
  }, [coffeeNotice]);

  const otherModalOpen = shopOpen || neighborsOpen || noteOpen || journalOpen || welcomeBack !== null;
  const modalOpen = otherModalOpen || fiveMinPromptOpen;

  const promptShowLogin = !signedIn && googleConfigured;
  const promptShowTip = coffeeEnabled && !hasTipped;

  useEffect(() => {
    const FIVE_MIN_MS = 5 * 60 * 1000;
    if (isVisiting || fiveMinDismissed || fiveMinPromptOpen || otherModalOpen) return;
    if (authStatus === "loading" || !coffeeStatusLoaded) return;
    if (playtimeMs < FIVE_MIN_MS) return;
    if (!promptShowLogin && !promptShowTip) return;
    setFiveMinPromptOpen(true);
  }, [
    authStatus,
    coffeeStatusLoaded,
    fiveMinDismissed,
    fiveMinPromptOpen,
    isVisiting,
    otherModalOpen,
    playtimeMs,
    promptShowLogin,
    promptShowTip,
  ]);

  const dismissFiveMinPrompt = () => {
    setFiveMinPromptOpen(false);
    setFiveMinDismissed(true);
    try {
      window.localStorage.setItem("hearth-meadow-5min-prompt-dismissed-v1", "1");
    } catch {
      // ignore storage errors
    }
  };

  const acceptSuggestion = (suggestion: NonNullable<WelcomeBackSummary["letterSuggestion"]>) => {
    if (suggestion.cropId) onSelectedCropChange(suggestion.cropId);
    if (suggestion.fishSpecies) onSelectedFishChange(suggestion.fishSpecies);
    props.onAcceptSuggestion?.(suggestion);
    onDismissWelcomeBack();
  };

  const openShop = (tab: ShopTab) => {
    onUiClick?.("open");
    setShopTab(tab);
    setShopOpen(true);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (lensMenuOpen) {
        setLensMenuOpen(false);
        return;
      }
      if (noteOpen) {
        setNoteOpen(false);
        return;
      }
      if (shopOpen) {
        setShopOpen(false);
        return;
      }
      if (journalOpen) {
        setJournalOpen(false);
        return;
      }
      if (neighborsOpen) {
        setNeighborsOpen(false);
        return;
      }
      if (welcomeBack) {
        onDismissWelcomeBack();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)
      ) {
        return;
      }
      if (carryingAnimalId) {
        onSetCarryingAnimal?.(null);
        return;
      }
      if (movingWarehouse) {
        onSetMovingWarehouse?.(false);
        return;
      }
      if (selectedTarget) {
        onSelectTarget?.(null);
        return;
      }
      if (toolMode === "none" && mapLens !== "none") onMapLensChange?.("none");
      onToolModeChange("none");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    carryingAnimalId,
    lensMenuOpen,
    mapLens,
    movingWarehouse,
    onMapLensChange,
    onSetMovingWarehouse,
    toolMode,
    journalOpen,
    neighborsOpen,
    noteOpen,
    onDismissWelcomeBack,
    onSelectTarget,
    onSetCarryingAnimal,
    onToolModeChange,
    selectedTarget,
    shopOpen,
    welcomeBack,
  ]);

  useEffect(() => {
    if (modalOpen) return;
    const onContext = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)
      ) {
        return;
      }
      if (carryingAnimalId) {
        event.preventDefault();
        onSetCarryingAnimal?.(null);
        return;
      }
      if (movingWarehouse) {
        event.preventDefault();
        onSetMovingWarehouse?.(false);
        return;
      }
      onToolModeChange("none");
    };
    window.addEventListener("contextmenu", onContext);
    return () => window.removeEventListener("contextmenu", onContext);
  }, [carryingAnimalId, modalOpen, movingWarehouse, onSetCarryingAnimal, onSetMovingWarehouse, onToolModeChange]);

  const carriedAnimal = carryingAnimalId ? state.animals.find((animal) => animal.id === carryingAnimalId) : undefined;
  const startCarryAnimal = (animalId: string) => {
    if (!onSetCarryingAnimal) return;
    onSetCarryingAnimal(carryingAnimalId === animalId ? null : animalId);
  };

  const maxToasts = layout.isMobile || layout.isShortLandscape ? 1 : 3;
  const freshPool = state.recentEvents.filter((event) => !event.createdAt || Date.now() - event.createdAt < 6500);
  const specificThrill = freshPool.some(
    (event) => event.id.startsWith("pest-raid-") || event.id.startsWith("crow-flock-") || event.id.startsWith("fox-fence-")
  );
  const freshEvents = freshPool
    .filter((event) => !(specificThrill && isGenericThrillToast(event)))
    .slice(-maxToasts);

  const sheetInspector = selectedTarget !== null && (layout.isMobile || layout.isShortLandscape);
  const hideBottomDockForMobileInspector = sheetInspector;
  const showCameraRail = !modalOpen && !sheetInspector;
  const pens = penReports(state);
  const stressed = pens.find(p => p.tier !== "ok");
  const statusRow = topStatusRow(state, isVisiting, layout.isMobile) || (layout.isMobile && !!stressed);
  const noticeTopRem = noticeOffsetRem(layout, statusRow);
  const bannerCount = (carriedAnimal ? 1 : 0) + (coffeeNotice ? 1 : 0);
  const noticeTop = `calc(var(--safe-top) + ${noticeTopRem}rem)`;
  const toastTop = `calc(var(--safe-top) + ${noticeTopRem + (bannerCount === 0 ? 0.4 : bannerCount * 2.75)}rem)`;
  const paletteOpen =
    toolMode === "till" ||
    toolMode === "plant" ||
    toolMode === "fish" ||
    toolMode === "herd" ||
    toolMode === "building" ||
    toolMode === "machinery";
  const dockRem = layout.isShortLandscape ? (paletteOpen ? 8 : 5.25) : paletteOpen ? 13 : layout.isMobile ? 9 : 8;
  const railBtn = layout.isTouch || layout.isMobile || layout.isShortLandscape ? "h-11 w-11" : "h-9 w-9";

  return (
    <div className="pointer-events-none fixed inset-0 z-30 font-ui text-[var(--ink)]">
      <TopBar
        state={state}
        penWarning={stressed ? `${stressed.label} pen · ${stressed.residents}/${stressed.capacity}` : undefined}
        onInspectPens={() => {
          setLensMenuOpen(false);
          onSelectTarget?.(null);
          onToolModeChange("none");
          onMapLensChange?.(mapLens === "enclosure" ? "none" : "enclosure");
          if (stressed?.first) onFocusCoord?.(stressed.first.x, stressed.first.z);
        }}
        muted={muted}
        isVisiting={isVisiting}
        visitingFarmLabel={visitingFarmLabel}
        onToggleMute={onToggleMute}
        onAction={onAction}
        onOpenShop={() => openShop("market")}
        onOpenNeighbors={() => {
          onUiClick?.("open");
          setNeighborsOpen(true);
        }}
        onCenterCamera={onCenterCamera}
        onFocusCoord={onFocusCoord}
        onReturnHome={onReturnHome}
        onLeaveNote={() => {
          onUiClick?.("open");
          setNoteOpen(true);
        }}
        onOpenFarmers={() => openShop("farmers")}
        onOpenFeed={() => openShop("animals")}
        onOpenJournal={(section) => {
          if (section) setJournalTab(section);
          onUiClick?.("open");
          setJournalOpen(true);
        }}
        coffeeEnabled={coffeeEnabled}
        onCoffeeNotice={setCoffeeNotice}
        cloudSyncNote={cloudSyncNote}
      />

      {(carriedAnimal || movingWarehouse || coffeeNotice) && (
        <div
          className="absolute left-1/2 z-40 flex w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col items-stretch gap-1.5"
          style={{ top: noticeTop }}
        >
          {carriedAnimal && (
            <div className="pointer-events-auto animate-pop-in flex items-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--wheat)] px-3 py-1.5 text-xs font-medium shadow-[0_3px_0_rgba(73,51,43,0.3)]">
              <span className="min-w-0 truncate">
                Holding <strong>{carriedAnimal.name}</strong> ·{" "}
                {layout.isTouch ? "Tap a fenced pen to drop" : "Click inside a fenced pen to drop"}
              </span>
              <button
                type="button"
                onClick={() => onSetCarryingAnimal?.(null)}
                className="ink-btn touch-target inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--cream)] px-2.5 py-1 text-[11px] font-semibold"
              >
                <X className="h-3 w-3" strokeWidth={2.5} />
                Cancel
              </button>
            </div>
          )}
          {movingWarehouse && (
            <div className="pointer-events-auto animate-pop-in flex items-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--wheat)] px-3 py-1.5 text-xs font-medium shadow-[0_3px_0_rgba(73,51,43,0.3)]">
              <span className="min-w-0 truncate">
                Moving <strong>Farm Warehouse</strong> ·{" "}
                {layout.isTouch ? "Tap an open 2×2 spot" : "Click an open 2×2 spot to place"}
              </span>
              <button
                type="button"
                onClick={() => onSetMovingWarehouse?.(false)}
                className="ink-btn touch-target inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--cream)] px-2.5 py-1 text-[11px] font-semibold"
              >
                <X className="h-3 w-3" strokeWidth={2.5} />
                Cancel
              </button>
            </div>
          )}
          {coffeeNotice && (
            <div
              role="status"
              className="pointer-events-none rounded-2xl border-2 border-[var(--ink)] bg-[var(--wheat)] px-3.5 py-2 text-center text-xs font-medium shadow-[0_3px_0_rgba(73,51,43,0.3)]"
            >
              {coffeeNotice}
            </div>
          )}
        </div>
      )}

      {!modalOpen && freshEvents.length > 0 && !sheetInspector && (
        <div
          className="pointer-events-none absolute z-20 flex max-w-[min(19rem,calc(100vw-5.5rem))] flex-col gap-1.5"
          style={{ top: toastTop, left: "max(0.625rem, var(--safe-left))" }}
        >
          {freshEvents.map((event) => {
            const face = presentToast(event);
            return (
              <div
                key={event.id}
                className="ink-panel toast-slide-in rounded-2xl px-3 py-1.5 text-xs leading-snug"
                style={{
                  borderColor:
                    event.tone === "warn" ? "var(--terracotta)" : event.tone === "success" ? "var(--forest)" : "var(--ink)",
                }}
              >
                {face.kicker && <p className={toastKickerClass(face.kicker)}>{face.kicker}</p>}
                <p>{face.text}</p>
              </div>
            );
          })}
        </div>
      )}

      {showCameraRail && (onZoomIn || onZoomOut || onMapLensChange) && (
        <div
          className="pointer-events-none absolute z-50 flex flex-col items-end justify-end pb-1"
          style={{
            top: noticeTop,
            bottom: `calc(var(--safe-bottom) + ${dockRem}rem)`,
            right: "max(0.625rem, var(--safe-right))",
          }}
        >
        {mapLens === "enclosure" && !lensMenuOpen && !selectedTarget && !carriedAnimal && toolMode === "none" && (
          <PenBoard reports={pens} onClose={() => onMapLensChange?.("none")}
            inspect={pen => {
              if (pen.first) {
                onFocusCoord?.(pen.first.x, pen.first.z);
                onSelectTarget?.({ kind: "animal", id: pen.first.id });
              } else {
                const tile = state.tiles.find(t => t.enclosureId === pen.id);
                if (tile) onFocusCoord?.(tile.x + .5, tile.z + .5);
              }
            }}
          />
        )}
        {mapLens === "logistics" && !lensMenuOpen && !selectedTarget && !carriedAnimal && toolMode === "none" && (
          <LogisticsBoard state={state} onClose={() => onMapLensChange?.("none")}
            inspect={({ x, z }) => {
              onFocusCoord?.(x, z);
              onSelectTarget?.({ kind: "building", x, z });
            }}
            build={isVisiting ? undefined : id => {
              onSelectedMachineryChange(id);
              onToolModeChange("building");
            }}
          />
        )}
        <div
          className="pointer-events-auto no-scrollbar flex max-h-full flex-col items-end gap-2 overflow-y-auto overscroll-y-contain"
          role="group"
          aria-label="Camera and map lens controls"
        >
          {onMapLensChange && (
            <div>
              <button
                type="button"
                onClick={() => setLensMenuOpen((open) => !open)}
                aria-expanded={lensMenuOpen}
                aria-label="Map lenses"
                title={mapLens === "none" ? "Map lenses · Moisture, Soil, Flow, Pens & Logistics" : `Active lens: ${mapLens}`}
                className={`ink-btn touch-target flex ${railBtn} items-center justify-center rounded-full ${
                  mapLens !== "none"
                    ? "bg-[var(--forest)] text-[var(--cream)]"
                    : "bg-[var(--wheat-soft)]/95 text-[var(--ink)]"
                }`}
              >
                <Layers className="h-4 w-4" strokeWidth={2.3} />
              </button>
              {lensMenuOpen && (
                <div className="ink-sheet animate-pop-in cozy-scroll absolute bottom-1 right-[calc(100%+0.5rem)] z-30 flex max-h-full w-44 flex-col gap-1 overflow-y-auto overscroll-contain rounded-2xl p-2">
                  <div className="flex items-center justify-between px-1 pb-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-soft)]">
                      Field Lenses
                    </span>
                    <button
                      type="button"
                      onClick={() => setLensMenuOpen(false)}
                      aria-label="Close lenses"
                      className="rounded-full p-0.5 text-[var(--ink-soft)] hover:text-[var(--ink)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {(
                    [
                      { id: "none", label: "Normal View", icon: Layers },
                      { id: "moisture", label: "Moisture", icon: Droplets },
                      { id: "fertility", label: "Soil Fertility", icon: Sprout },
                      { id: "elevation", label: "Slope & Flow", icon: Mountain },
                      { id: "enclosure", label: "Pen Health", icon: Fence },
                      { id: "logistics", label: "Logistics", icon: CableCar },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = mapLens === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          if (item.id === "logistics" || item.id === "enclosure") onSelectTarget?.(null);
                          onMapLensChange(item.id);
                          setLensMenuOpen(false);
                        }}
                        className={`ink-btn flex min-h-11 items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium ${
                          active ? "bg-[var(--forest)] text-[var(--cream)]" : "bg-[var(--cream)] text-[var(--ink)]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {onZoomIn && (
            <button
              type="button"
              onClick={onZoomIn}
              aria-label="Zoom in"
              title="Zoom in"
              className={`ink-btn touch-target flex ${railBtn} items-center justify-center rounded-full bg-[var(--cream)]/95 text-[var(--ink)]`}
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
            </button>
          )}
          {onZoomOut && (
            <button
              type="button"
              onClick={onZoomOut}
              aria-label="Zoom out"
              title="Zoom out"
              className={`ink-btn touch-target flex ${railBtn} items-center justify-center rounded-full bg-[var(--cream)]/95 text-[var(--ink)]`}
            >
              <Minus className="h-4 w-4" strokeWidth={2.5} />
            </button>
          )}
          <button
            type="button"
            onClick={onCenterCamera}
            aria-label="Center camera"
            title="Center camera"
            className={`ink-btn touch-target flex ${railBtn} items-center justify-center rounded-full bg-[var(--parchment)]/95 text-[var(--ink)]`}
          >
            <Locate className="h-4 w-4" strokeWidth={2.3} />
          </button>
        </div>
        </div>
      )}

      {!hideBottomDockForMobileInspector && (
        <div className="safe-bottom safe-x pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center">
          <Hotbar
            state={state}
            toolMode={toolMode}
            onToolModeChange={onToolModeChange}
            selectedCrop={selectedCrop}
            onSelectedCropChange={onSelectedCropChange}
            selectedFieldCrop={selectedFieldCrop}
            onSelectedFieldCropChange={onSelectedFieldCropChange}
            selectedFish={selectedFish}
            onSelectedFishChange={onSelectedFishChange}
            selectedMachinery={selectedMachinery}
            onSelectedMachineryChange={onSelectedMachineryChange}
            hoveredTile={hoveredTile}
            isVisiting={isVisiting}
            shortcutsEnabled={!modalOpen}
            onOpenShop={() => openShop("market")}
            onOpenSupply={() => openShop("animals")}
            onOpenBuildings={() => openShop("buildings")}
            onOpenMachinery={() => openShop("machinery")}
            onAction={onAction}
          />
        </div>
      )}

      {selectedTarget && (
        <InspectorPanel
          state={state}
          selectedTarget={selectedTarget}
          onSelectTarget={onSelectTarget ?? (() => undefined)}
          carryingAnimalId={carryingAnimalId}
          onStartCarryAnimal={startCarryAnimal}
          movingWarehouse={movingWarehouse}
          onToggleMoveWarehouse={
            onSetMovingWarehouse ? () => onSetMovingWarehouse(!movingWarehouse) : undefined
          }
          isVisiting={isVisiting}
          onAction={onAction}
          onOpenShop={() => openShop("market")}
          onOpenMarketFeed={() => openShop("animals")}
        />
      )}

      <ShopModal
        open={shopOpen}
        state={state}
        onClose={() => {
          onUiClick?.("close");
          setShopOpen(false);
        }}
        onAction={onAction}
        initialTab={shopTab}
      />
      <NeighborsModal
        open={neighborsOpen}
        state={state}
        onAction={isVisiting ? undefined : onAction}
        onClose={() => {
          onUiClick?.("close");
          setNeighborsOpen(false);
        }}
        onVisitFarm={onVisitFarm}
        onPublishFarm={onPublishFarm}
        cloudSyncNote={cloudSyncNote}
      />
      <JournalModal
        open={journalOpen}
        tab={journalTab}
        setTab={setJournalTab}
        state={state}
        isVisiting={isVisiting}
        onClose={() => {
          onUiClick?.("close");
          setJournalOpen(false);
        }}
        onAction={onAction}
      />
      {welcomeBack && (
        <WelcomeBackModal summary={welcomeBack} chronicleStory={welcomeBack.chronicleStory} onDismiss={onDismissWelcomeBack} onAcceptSuggestion={acceptSuggestion} />
      )}
      <FiveMinPromptModal
        open={fiveMinPromptOpen}
        showLogin={promptShowLogin}
        showTip={promptShowTip}
        currency={coffeeCurrency}
        amountOptionsCents={coffeeOptionsCents}
        defaultAmountCents={coffeeDefaultCents}
        onDismiss={dismissFiveMinPrompt}
      />

      {noteOpen && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-[rgba(73,51,43,0.34)] p-0 sm:items-center sm:p-4"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setNoteOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Leave a guestbook note"
            className="ink-sheet animate-sheet-in w-full max-w-md rounded-t-3xl px-5 pb-[max(1.25rem,var(--safe-bottom))] pt-3 sm:rounded-3xl sm:py-5"
            onSubmit={(event) => {
              event.preventDefault();
              const message = noteText.trim();
              if (!message) return;
              onAction({
                type: "visitor_guestbook",
                visitorName: noteName.trim() || "A friend",
                message,
              });
              setNoteText("");
              setNoteOpen(false);
            }}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--ink)]/25 sm:hidden" aria-hidden />
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif-cozy text-lg font-semibold">Leave Guestbook Note</h2>
              <button
                type="button"
                className="ink-btn touch-target flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cream)]"
                onClick={() => setNoteOpen(false)}
                aria-label="Close guestbook dialog"
              >
                <X className="h-4 w-4" strokeWidth={2.25} />
              </button>
            </div>
            <label className="mt-3 block text-xs font-medium text-[var(--ink-soft)]" htmlFor="guest-name">
              Your name
            </label>
            <input
              id="guest-name"
              value={noteName}
              onChange={(event) => setNoteName(event.target.value)}
              placeholder="A friend"
              maxLength={32}
              className="select-text mt-1 w-full rounded-xl border-2 border-[var(--ink)] bg-[var(--cream)] px-3 py-2.5 text-sm outline-none"
            />
            <label className="mt-3 block text-xs font-medium text-[var(--ink-soft)]" htmlFor="guest-note">
              A note for this meadow
            </label>
            <textarea
              id="guest-note"
              value={noteText}
              onChange={(event) => setNoteText(event.target.value)}
              maxLength={280}
              rows={3}
              required
              placeholder="Lovely orchard and cozy ducks!"
              className="select-text mt-1 w-full resize-none rounded-xl border-2 border-[var(--ink)] bg-[var(--cream)] px-3 py-2.5 text-sm outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="ink-btn touch-target rounded-full bg-[var(--cream)] px-4 py-2 text-xs font-medium"
                onClick={() => setNoteOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="ink-btn touch-target rounded-full bg-[var(--wheat)] px-5 py-2 text-xs font-semibold disabled:opacity-45"
                disabled={!noteText.trim()}
              >
                Leave note
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
