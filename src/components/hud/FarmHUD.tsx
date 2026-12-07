"use client";

import React, { useEffect, useState } from "react";
import type { CropId, FarmState, FishSpecies, MachineryId, PlayerAction, SelectedTarget, ToolMode, WelcomeBackSummary } from "@/lib/types";
import { Hotbar } from "@/components/hud/Hotbar";
import { InspectorPanel } from "@/components/hud/InspectorPanel";
import { JournalModal } from "@/components/hud/JournalModal";
import { NeighborsModal } from "@/components/hud/NeighborsModal";
import { ShopModal, type ShopTab } from "@/components/hud/ShopModal";
import { TopBar } from "@/components/hud/TopBar";
import { WelcomeBackModal } from "@/components/hud/WelcomeBackModal";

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
  onCenterCamera: () => void;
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
    onCenterCamera,
    onFocusCoord,
    welcomeBack,
    onDismissWelcomeBack,
    selectedTarget = null,
    onSelectTarget,
    carryingAnimalId = null,
    onSetCarryingAnimal,
  } = props;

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
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteName, setNoteName] = useState("");
  const [noteText, setNoteText] = useState("");

  const modalOpen = shopOpen || neighborsOpen || noteOpen || journalOpen || welcomeBack !== null;

  const acceptSuggestion = (suggestion: NonNullable<WelcomeBackSummary["letterSuggestion"]>) => {
    if (suggestion.cropId) onSelectedCropChange(suggestion.cropId);
    if (suggestion.fishSpecies) onSelectedFishChange(suggestion.fishSpecies);
    props.onAcceptSuggestion?.(suggestion);
    onDismissWelcomeBack();
  };

  const openShop = (tab: ShopTab) => {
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

  const freshEvents = state.recentEvents
    .filter((event) => !event.createdAt || Date.now() - event.createdAt < 7000)
    .slice(-4);

  return (
    <div className="pointer-events-none fixed inset-0 z-30 font-serif-cozy text-[var(--ink)]">
      <TopBar
        state={state}
        muted={muted}
        isVisiting={isVisiting}
        visitingFarmLabel={visitingFarmLabel}
        onToggleMute={onToggleMute}
        onAction={onAction}
        onOpenShop={() => openShop("market")}
        onOpenNeighbors={() => setNeighborsOpen(true)}
        onCenterCamera={onCenterCamera}
        onFocusCoord={onFocusCoord}
        onReturnHome={onReturnHome}
        onLeaveNote={() => setNoteOpen(true)}
        onOpenFarmers={() => openShop("farmers")}
        onOpenFeed={() => openShop("animals")}
        onOpenJournal={() => setJournalOpen(true)}
      />

      {carriedAnimal && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-40 max-w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 rounded-full border-2 border-[var(--ink)] bg-[var(--wheat)] px-3 py-1.5 text-center text-xs shadow-[0_2px_0_rgba(73,51,43,0.3)]">
          Holding {carriedAnimal.name} · Click inside a fenced pen to drop · Right-click or Esc to cancel
        </div>
      )}

      <div className="pointer-events-none absolute left-3 top-20 flex w-[min(18rem,80vw)] flex-col gap-1.5">
        {freshEvents.map((event) => (
          <div
            key={event.id}
            className="ink-panel rounded-2xl px-3 py-1.5 text-xs"
            style={{
              borderColor: event.tone === "warn" ? "var(--terracotta)" : event.tone === "success" ? "var(--forest)" : "var(--ink)",
            }}
          >
            {event.text}
          </div>
        ))}
      </div>

      <div className="absolute inset-x-0 bottom-0 flex justify-center">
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
        onClose={() => setShopOpen(false)}
        onAction={onAction}
        initialTab={shopTab}
      />
      <NeighborsModal
        open={neighborsOpen}
        state={state}
        onClose={() => setNeighborsOpen(false)}
        onVisitFarm={onVisitFarm}
        onPublishFarm={onPublishFarm}
      />
      <JournalModal
        open={journalOpen}
        state={state}
        isVisiting={isVisiting}
        onClose={() => setJournalOpen(false)}
        onAction={onAction}
      />
      {welcomeBack && (
        <WelcomeBackModal summary={welcomeBack} onDismiss={onDismissWelcomeBack} onAcceptSuggestion={acceptSuggestion} />
      )}

      {noteOpen && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[rgba(73,51,43,0.28)] p-4"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setNoteOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Leave a guestbook note"
            className="ink-panel w-full max-w-md rounded-3xl px-4 py-4"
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
            <h2 className="text-lg">Leave Guestbook Note</h2>
            <label className="mt-3 block text-xs text-[var(--ink-soft)]" htmlFor="guest-name">
              Your name
            </label>
            <input
              id="guest-name"
              value={noteName}
              onChange={(event) => setNoteName(event.target.value)}
              placeholder="A friend"
              maxLength={32}
              className="select-text mt-1 w-full rounded-xl border-2 border-[var(--ink)] bg-[var(--cream)] px-3 py-2 text-sm outline-none"
            />
            <label className="mt-3 block text-xs text-[var(--ink-soft)]" htmlFor="guest-note">
              A note for this meadow
            </label>
            <textarea
              id="guest-note"
              value={noteText}
              onChange={(event) => setNoteText(event.target.value)}
              maxLength={280}
              rows={4}
              required
              className="select-text mt-1 w-full resize-none rounded-xl border-2 border-[var(--ink)] bg-[var(--cream)] px-3 py-2 text-sm outline-none"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" className="ink-btn rounded-full bg-[var(--cream)] px-3 py-1.5 text-xs" onClick={() => setNoteOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="ink-btn rounded-full bg-[var(--wheat)] px-3 py-1.5 text-xs" disabled={!noteText.trim()}>
                Leave note
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
