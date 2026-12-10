"use client";

import React, { useEffect, useState } from "react";
import { Droplets, Fence, Layers, Locate, Minus, Mountain, Plus, Sprout, X } from "lucide-react";
import type {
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
import { Hotbar } from "@/components/hud/Hotbar";
import { InspectorPanel } from "@/components/hud/InspectorPanel";
import { JournalModal } from "@/components/hud/JournalModal";
import { NeighborsModal } from "@/components/hud/NeighborsModal";
import { ShopModal, type ShopTab } from "@/components/hud/ShopModal";
import { TopBar } from "@/components/hud/TopBar";
import { WelcomeBackModal } from "@/components/hud/WelcomeBackModal";
import { useDeviceLayout } from "@/components/hud/useDeviceLayout";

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
  onAction: (action: PlayerAction) => void;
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
  } = props;

  const layout = useDeviceLayout();

  const [fallbackFish, setFallbackFish] = useState<FishSpecies>(props.selectedFish ?? "carp");
  const selectedFish = props.selectedFish ?? fallbackFish;
  const onSelectedFishChange = props.onSelectedFishChange ?? setFallbackFish;

  const [fallbackFieldCrop, setFallbackFieldCrop] = useState<CropId | "anything">(props.selectedFieldCrop ?? "anything");
  const selectedFieldCrop = props.selectedFieldCrop ?? fallbackFieldCrop;
  const onSelectedFieldCropChange = props.onSelectedFieldCropChange ?? setFallbackFieldCrop;

  const [journalOpen, setJournalOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopTab, setShopTab] = useState<ShopTab>("market");
  const [neighborsOpen, setNeighborsOpen] = useState(false);
  const [lensMenuOpen, setLensMenuOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteName, setNoteName] = useState("");
  const [noteText, setNoteText] = useState("");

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

  const modalOpen = shopOpen || neighborsOpen || noteOpen || journalOpen || welcomeBack !== null;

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
      if (selectedTarget) {
        onSelectTarget?.(null);
        return;
      }
      onToolModeChange("none");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    carryingAnimalId,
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
      onToolModeChange("none");
    };
    window.addEventListener("contextmenu", onContext);
    return () => window.removeEventListener("contextmenu", onContext);
  }, [carryingAnimalId, modalOpen, onSetCarryingAnimal, onToolModeChange]);

  const carriedAnimal = carryingAnimalId ? state.animals.find((animal) => animal.id === carryingAnimalId) : undefined;
  const startCarryAnimal = (animalId: string) => {
    if (!onSetCarryingAnimal) return;
    onSetCarryingAnimal(carryingAnimalId === animalId ? null : animalId);
  };

  const maxToasts = layout.isMobile || layout.isShortLandscape ? 1 : 3;
  const freshEvents = state.recentEvents
    .filter((event) => !event.createdAt || Date.now() - event.createdAt < 6500)
    .slice(-maxToasts);

  const hideBottomDockForMobileInspector = layout.isMobile && selectedTarget !== null;
  const showCameraRail = !modalOpen && !(layout.isMobile && selectedTarget !== null);

  return (
    <div className="pointer-events-none fixed inset-0 z-30 font-ui text-[var(--ink)]">
      <TopBar
        state={state}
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
        onOpenJournal={() => {
          onUiClick?.("open");
          setJournalOpen(true);
        }}
      />

      {carriedAnimal && (
        <div
          className="pointer-events-auto animate-pop-in absolute left-1/2 z-40 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--wheat)] px-3 py-1.5 text-xs font-medium shadow-[0_3px_0_rgba(73,51,43,0.3)]"
          style={{ top: layout.isMobile ? "calc(var(--safe-top) + 3.5rem)" : "4.25rem" }}
        >
          <span className="truncate">
            Holding <strong>{carriedAnimal.name}</strong> ·{" "}
            {layout.isTouch ? "Tap a fenced pen to drop" : "Click inside a fenced pen to drop"}
          </span>
          <button
            type="button"
            onClick={() => onSetCarryingAnimal?.(null)}
            className="ink-btn inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--cream)] px-2.5 py-1 text-[11px] font-semibold"
          >
            <X className="h-3 w-3" strokeWidth={2.5} />
            Cancel
          </button>
        </div>
      )}

      {!modalOpen && freshEvents.length > 0 && !(layout.isMobile && selectedTarget) && (
        <div
          className="pointer-events-none absolute left-2.5 z-20 flex max-w-[min(19rem,calc(100vw-4.5rem))] flex-col gap-1.5 sm:left-3"
          style={{
            top: carriedAnimal
              ? layout.isMobile
                ? "calc(var(--safe-top) + 6.5rem)"
                : "7.25rem"
              : layout.isMobile
                ? "calc(var(--safe-top) + 3.75rem)"
                : "4.75rem",
          }}
        >
          {freshEvents.map((event) => (
            <div
              key={event.id}
              className="ink-panel animate-pop-in rounded-2xl px-3 py-1.5 text-xs leading-snug"
              style={{
                borderColor:
                  event.tone === "warn" ? "var(--terracotta)" : event.tone === "success" ? "var(--forest)" : "var(--ink)",
              }}
            >
              {event.text}
            </div>
          ))}
        </div>
      )}

      {showCameraRail && (onZoomIn || onZoomOut || onMapLensChange) && (
        <div
          className="pointer-events-auto absolute right-2.5 z-20 flex flex-col items-end gap-1.5 sm:right-3"
          style={{
            top: layout.isShortLandscape ? "48%" : layout.isMobile ? "42%" : "50%",
            transform: "translateY(-50%)",
          }}
          role="group"
          aria-label="Camera and map lens controls"
        >
          {onMapLensChange && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setLensMenuOpen((open) => !open)}
                aria-expanded={lensMenuOpen}
                aria-label="Map lenses"
                title={mapLens === "none" ? "Map Lenses (Moisture, Soil, Flow, Pens)" : `Active lens: ${mapLens}`}
                className={`ink-btn touch-target flex h-9 w-9 items-center justify-center rounded-full ${
                  mapLens !== "none"
                    ? "bg-[var(--forest)] text-[var(--cream)]"
                    : "bg-[var(--wheat-soft)]/95 text-[var(--ink)]"
                }`}
              >
                <Layers className="h-4 w-4" strokeWidth={2.3} />
              </button>
              {lensMenuOpen && (
                <div className="ink-sheet animate-pop-in absolute right-[calc(100%+0.5rem)] top-0 z-30 flex w-44 flex-col gap-1 rounded-2xl p-2">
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
                      { id: "enclosure", label: "Pen Bounds", icon: Fence },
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
                          onMapLensChange(item.id);
                          setLensMenuOpen(false);
                        }}
                        className={`ink-btn flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium ${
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
              className="ink-btn touch-target flex h-9 w-9 items-center justify-center rounded-full bg-[var(--cream)]/95 text-[var(--ink)] sm:h-9 sm:w-9"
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
              className="ink-btn touch-target flex h-9 w-9 items-center justify-center rounded-full bg-[var(--cream)]/95 text-[var(--ink)] sm:h-9 sm:w-9"
            >
              <Minus className="h-4 w-4" strokeWidth={2.5} />
            </button>
          )}
          <button
            type="button"
            onClick={onCenterCamera}
            aria-label="Center camera"
            title="Center camera"
            className="ink-btn touch-target flex h-9 w-9 items-center justify-center rounded-full bg-[var(--parchment)]/95 text-[var(--ink)] sm:h-9 sm:w-9"
          >
            <Locate className="h-4 w-4" strokeWidth={2.3} />
          </button>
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
        state={state}
        isVisiting={isVisiting}
        onClose={() => {
          onUiClick?.("close");
          setJournalOpen(false);
        }}
        onAction={onAction}
      />
      {welcomeBack && (
        <WelcomeBackModal summary={welcomeBack} onDismiss={onDismissWelcomeBack} onAcceptSuggestion={acceptSuggestion} />
      )}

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
