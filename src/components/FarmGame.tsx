"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { FarmSoundscape } from "@/audio/soundscape";
import FarmCanvas from "@/components/FarmCanvas";
import FarmHUD from "@/components/hud/FarmHUD";
import { stepFarmersCrew } from "@/controls/playerController";
import {
  fetchRemoteFarm,
  loadFarmFromLocal,
  publishFarmSnapshot,
  saveFarmToLocal,
  submitVisitorInteraction,
} from "@/lib/persistence";
import {
  getTile,
  type CropId,
  type FarmerAgent,
  type FarmPlan,
  type FarmState,
  type FishSpecies,
  type MachineryId,
  type PlanKind,
  type PlayerAction,
  type QueuedTask,
  type ToolMode,
  type WelcomeBackSummary,
} from "@/lib/types";
import {
  applyPlayerAction,
  createInitialFarmState,
  ensureFarmStateUpgraded,
  recomputeEnclosures,
  simulateOfflineElapsed,
  tickSimulation,
} from "@/sim/engine";

interface FarmGameProps {
  initialVisitId?: string;
}

const OPERABLE_MACHINES = new Set<string>([
  "warehouse",
  "sprinkler",
  "trough",
  "scarecrow",
  "tractor",
  "windmill",
  "ladybug_box",
  "owl_perch",
  "lantern",
]);

function toolToPlanKind(mode: ToolMode): PlanKind | null {
  switch (mode) {
    case "till":
      return "till";
    case "plant":
      return "plant";
    case "water":
      return "water";
    case "harvest":
      return "harvest";
    case "fish":
      return "stock_fish";
    case "fence":
      return "fence";
    case "gate":
      return "gate";
    case "herd":
      return "herd";
    case "spray":
      return "spray";
    case "machinery":
      return "place_machinery";
    case "demolish":
      return "demolish";
    default:
      return null;
  }
}

export default function FarmGame({ initialVisitId }: FarmGameProps): React.JSX.Element {
  const [ready, setReady] = useState(false);
  const [toolMode, setToolMode] = useState<ToolMode>("none");
  const [selectedCrop, setSelectedCrop] = useState<CropId>("turnip");
  const [selectedFish, setSelectedFish] = useState<FishSpecies>("carp");
  const [selectedMachinery, setSelectedMachinery] = useState<MachineryId>("sprinkler");
  const [hoveredTile, setHoveredTile] = useState<{ x: number; z: number } | null>(null);
  const [muted, setMuted] = useState(false);
  const [isVisiting, setIsVisiting] = useState(false);
  const [visitingFarmLabel, setVisitingFarmLabel] = useState<string | undefined>(undefined);
  const [welcomeBack, setWelcomeBack] = useState<WelcomeBackSummary | null>(null);
  const [cameraResetSignal, setCameraResetSignal] = useState(0);
  const [focusTargetSignal, setFocusTargetSignal] = useState<{
    x: number;
    z: number;
    seq: number;
  } | null>(null);
  const [, setHudVersion] = useState(0);

  const homeStateRef = useRef<FarmState>(createInitialFarmState());
  const activeStateRef = useRef<FarmState>(homeStateRef.current);
  const isVisitingRef = useRef(false);
  const visitingFarmIdRef = useRef<string | null>(null);
  const visitorWateredRef = useRef(0);
  const soundscapeRef = useRef<FarmSoundscape | null>(null);
  const toolModeRef = useRef<ToolMode>(toolMode);
  const selectedCropRef = useRef<CropId>(selectedCrop);
  const selectedFishRef = useRef<FishSpecies>(selectedFish);
  const selectedMachineryRef = useRef<MachineryId>(selectedMachinery);

  toolModeRef.current = toolMode;
  selectedCropRef.current = selectedCrop;
  selectedFishRef.current = selectedFish;
  selectedMachineryRef.current = selectedMachinery;
  isVisitingRef.current = isVisiting;

  const bumpHud = useCallback(() => {
    setHudVersion((v) => (v + 1) % 1_000_000);
  }, []);

  const ensureAudioUnlocked = useCallback(() => {
    soundscapeRef.current?.unlock();
  }, []);

  const handleAction = useCallback(
    (action: PlayerAction) => {
      ensureAudioUnlocked();
      const state = activeStateRef.current;
      const result = applyPlayerAction(state, action, Date.now());
      if (result.sound) {
        soundscapeRef.current?.playEffect(result.sound);
      }
      if (isVisitingRef.current && visitingFarmIdRef.current) {
        if (action.type === "visitor_water" && result.ok) {
          visitorWateredRef.current += 1;
        }
        if (action.type === "visitor_guestbook" && result.ok) {
          void submitVisitorInteraction(visitingFarmIdRef.current, {
            visitorName: action.visitorName || homeStateRef.current.ownerName || "Neighbor",
            message: action.message,
            helpedWaterCount: visitorWateredRef.current,
          });
        }
      } else {
        saveFarmToLocal(homeStateRef.current);
      }
      bumpHud();
      return result;
    },
    [bumpHud, ensureAudioUnlocked]
  );

  const handleExecuteTask = useCallback(
    (farmer: FarmerAgent, task: QueuedTask) => {
      const state = activeStateRef.current;
      const visitorName = homeStateRef.current.ownerName || "Neighbor";

      // Remove fulfilled blueprint plan right away so another farmer never re-claims it
      if (task.planId) {
        const idx = state.plans.findIndex((p) => p.id === task.planId);
        if (idx >= 0) {
          state.plans.splice(idx, 1);
        }
      }

      if (isVisitingRef.current) {
        if (task.kind === "pet_animal" && task.animalId) {
          handleAction({ type: "visitor_pet", animalId: task.animalId, visitorName });
        } else if (task.kind === "water") {
          handleAction({ type: "visitor_water", x: task.tx, z: task.tz, visitorName });
        } else if (task.kind === "interact") {
          if (task.animalId) {
            handleAction({ type: "visitor_pet", animalId: task.animalId, visitorName });
          } else {
            const tile = getTile(state, task.tx, task.tz);
            if (tile?.crop) {
              handleAction({ type: "visitor_water", x: task.tx, z: task.tz, visitorName });
            }
          }
        }
        return;
      }

      switch (task.kind) {
        case "move":
          break;
        case "pet_animal":
          if (task.animalId) {
            handleAction({ type: "interact_animal", animalId: task.animalId, farmerId: farmer.id });
          }
          break;
        case "interact":
          if (task.animalId) {
            handleAction({ type: "interact_animal", animalId: task.animalId, farmerId: farmer.id });
          } else {
            handleAction({
              type: "auto_interact",
              x: task.tx,
              z: task.tz,
              preferredCropId: task.cropId ?? selectedCropRef.current,
            });
          }
          break;
        case "till":
          handleAction({ type: "till", x: task.tx, z: task.tz });
          break;
        case "plant":
          handleAction({
            type: "plant",
            x: task.tx,
            z: task.tz,
            cropId: task.cropId ?? selectedCropRef.current,
          });
          break;
        case "water":
          handleAction({ type: "water", x: task.tx, z: task.tz });
          break;
        case "harvest": {
          const tile = getTile(state, task.tx, task.tz);
          if (tile?.fish && tile.fish.growth >= 1) {
            handleAction({ type: "harvest_fish", x: task.tx, z: task.tz, farmerId: farmer.id });
          } else {
            handleAction({ type: "harvest", x: task.tx, z: task.tz, farmerId: farmer.id });
          }
          break;
        }
        case "stock_fish":
          handleAction({
            type: "stock_fish",
            x: task.tx,
            z: task.tz,
            species: task.fishSpecies ?? selectedFishRef.current,
          });
          break;
        case "harvest_fish":
          handleAction({ type: "harvest_fish", x: task.tx, z: task.tz, farmerId: farmer.id });
          break;
        case "feed_fish":
          handleAction({ type: "feed_fish", x: task.tx, z: task.tz, farmerId: farmer.id });
          break;
        case "fence": {
          const tile = getTile(state, task.tx, task.tz);
          if (tile?.structure?.type === "fence" && tile.structure.damaged) {
            handleAction({ type: "repair_fence", x: task.tx, z: task.tz });
          } else {
            handleAction({ type: "place_fence", x: task.tx, z: task.tz });
          }
          break;
        }
        case "gate": {
          const tile = getTile(state, task.tx, task.tz);
          if (tile?.structure?.type === "gate") {
            handleAction({ type: "toggle_gate", x: task.tx, z: task.tz });
          } else {
            handleAction({ type: "place_gate", x: task.tx, z: task.tz });
          }
          break;
        }
        case "herd":
          if (task.animalId) {
            handleAction({ type: "interact_animal", animalId: task.animalId, farmerId: farmer.id });
          } else {
            handleAction({ type: "herd_bell", x: task.tx, z: task.tz });
          }
          break;
        case "spray":
          handleAction({ type: "spray_pest", x: task.tx, z: task.tz });
          break;
        case "place_machinery":
          handleAction({
            type: "place_machinery",
            x: task.tx,
            z: task.tz,
            machineryId: task.machineryId ?? selectedMachineryRef.current,
          });
          break;
        case "operate_machine":
          handleAction({ type: "operate_machine", x: task.tx, z: task.tz, farmerId: farmer.id });
          break;
        case "fill_trough":
          handleAction({ type: "fill_trough", x: task.tx, z: task.tz, farmerId: farmer.id });
          break;
        case "deposit_warehouse":
          handleAction({ type: "deposit_warehouse", farmerId: farmer.id });
          break;
        case "pickup_feed":
          handleAction({ type: "pickup_feed", farmerId: farmer.id });
          break;
        case "pickup_wheat_for_mill":
          handleAction({ type: "pickup_wheat_for_mill", farmerId: farmer.id });
          break;
        case "feed_animal":
          if (task.animalId) {
            handleAction({ type: "feed_animal", animalId: task.animalId, farmerId: farmer.id });
          }
          break;
        case "demolish":
          handleAction({ type: "demolish", x: task.tx, z: task.tz });
          break;
      }
    },
    [handleAction]
  );

  const buildPlanSpec = useCallback(
    (x: number, z: number): Omit<FarmPlan, "id" | "createdAt" | "claimedByFarmerId"> | null => {
      const kind = toolToPlanKind(toolModeRef.current);
      if (!kind) return null;
      return {
        kind,
        x,
        z,
        cropId: kind === "plant" ? selectedCropRef.current : undefined,
        fishSpecies: kind === "stock_fish" ? selectedFishRef.current : undefined,
        machineryId: kind === "place_machinery" ? selectedMachineryRef.current : undefined,
      };
    },
    []
  );

  const handleTileClick = useCallback(
    (x: number, z: number, animalId?: string) => {
      ensureAudioUnlocked();
      const state = activeStateRef.current;
      const mode = toolModeRef.current;
      const visitorName = homeStateRef.current.ownerName || "Neighbor";

      if (isVisitingRef.current) {
        if (animalId || mode === "herd") {
          if (animalId) {
            handleAction({ type: "visitor_pet", animalId, visitorName });
          }
          return;
        }
        if (mode === "water") {
          handleAction({ type: "add_plans", plans: [{ kind: "water", x, z }] });
          return;
        }
        const tile = getTile(state, x, z);
        if (tile?.crop) {
          handleAction({ type: "add_plans", plans: [{ kind: "water", x, z }] });
        }
        return;
      }

      // When no planning tool is selected, clicking directly interacts with gates, machines, or ripe fish
      if (mode === "none") {
        const tile = getTile(state, x, z);
        if (tile?.structure?.type === "gate") {
          handleAction({ type: "toggle_gate", x, z });
          return;
        }
        if (tile?.structure && OPERABLE_MACHINES.has(tile.structure.type)) {
          handleAction({ type: "add_plans", plans: [{ kind: "operate_machine", x, z }] });
          return;
        }
        if (tile?.structure?.type === "fence" && tile.structure.damaged) {
          handleAction({ type: "add_plans", plans: [{ kind: "fence", x, z }] });
          return;
        }
        if (tile?.fish && tile.fish.growth >= 1) {
          handleAction({ type: "add_plans", plans: [{ kind: "harvest", x, z }] });
          return;
        }
        if (animalId) {
          handleAction({ type: "interact_animal", animalId });
          return;
        }
        return;
      }

      const plan = buildPlanSpec(x, z);
      if (plan) {
        handleAction({ type: "add_plans", plans: [plan] });
      }
    },
    [buildPlanSpec, ensureAudioUnlocked, handleAction]
  );

  const handleRightClick = useCallback(
    (tile: { x: number; z: number } | null) => {
      ensureAudioUnlocked();
      if (toolModeRef.current !== "none") {
        setToolMode("none");
        return;
      }
      if (tile && !isVisitingRef.current) {
        const hasPlan = activeStateRef.current.plans.some((p) => p.x === tile.x && p.z === tile.z);
        if (hasPlan) {
          handleAction({ type: "cancel_plan", x: tile.x, z: tile.z });
        }
      }
    },
    [ensureAudioUnlocked, handleAction]
  );

  const handleTileDragPaint = useCallback(
    (tiles: Array<{ x: number; z: number }>) => {
      ensureAudioUnlocked();
      if (tiles.length === 0) return;

      if (isVisitingRef.current) {
        if (toolModeRef.current === "water") {
          handleAction({
            type: "add_plans",
            plans: tiles.map((pt) => ({ kind: "water" as const, x: pt.x, z: pt.z })),
          });
        }
        return;
      }

      const plans: Array<Omit<FarmPlan, "id" | "createdAt" | "claimedByFarmerId">> = [];
      for (const pt of tiles) {
        const plan = buildPlanSpec(pt.x, pt.z);
        if (plan) plans.push(plan);
      }
      if (plans.length > 0) {
        handleAction({ type: "add_plans", plans });
      }
    },
    [buildPlanSpec, ensureAudioUnlocked, handleAction]
  );

  const handleVisitFarm = useCallback(
    async (farmId: string) => {
      ensureAudioUnlocked();
      saveFarmToLocal(homeStateRef.current);

      const remote = await fetchRemoteFarm(farmId);
      if (!remote) return;

      ensureFarmStateUpgraded(remote);
      simulateOfflineElapsed(remote, Date.now());
      recomputeEnclosures(remote);

      if (remote.farmers.length > 0) {
        remote.farmers[0].x = 17.5;
        remote.farmers[0].z = 19.5;
        remote.farmers[0].activeTask = null;
        remote.farmers[0].path = [];
        remote.farmers[0].carrying = null;
      }

      activeStateRef.current = remote;
      visitingFarmIdRef.current = farmId;
      visitorWateredRef.current = 0;
      setIsVisiting(true);
      setVisitingFarmLabel(`${remote.name} · by ${remote.ownerName}`);
      setToolMode("none");
      setCameraResetSignal((n) => n + 1);
      bumpHud();
    },
    [bumpHud, ensureAudioUnlocked]
  );

  const handleReturnHome = useCallback(() => {
    ensureAudioUnlocked();
    const home = homeStateRef.current;
    ensureFarmStateUpgraded(home);
    simulateOfflineElapsed(home, Date.now());
    recomputeEnclosures(home);

    activeStateRef.current = home;
    visitingFarmIdRef.current = null;
    visitorWateredRef.current = 0;
    setIsVisiting(false);
    setVisitingFarmLabel(undefined);
    setToolMode("none");
    setCameraResetSignal((n) => n + 1);
    saveFarmToLocal(home);
    bumpHud();
  }, [bumpHud, ensureAudioUnlocked]);

  const handlePublishFarm = useCallback(async () => {
    saveFarmToLocal(homeStateRef.current);
    return publishFarmSnapshot(homeStateRef.current);
  }, []);

  const handleToggleMute = useCallback(() => {
    const soundscape = soundscapeRef.current;
    if (!soundscape) return;
    soundscape.unlock();
    const next = !soundscape.isMuted();
    soundscape.setMuted(next);
    setMuted(next);
  }, []);

  const handleCenterCamera = useCallback(() => {
    setCameraResetSignal((n) => n + 1);
  }, []);

  const handleFocusCoord = useCallback((x: number, z: number) => {
    setFocusTargetSignal((prev) => ({ x, z, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  // Initialize farm state, offline catch-up, URL ?visit param, and soundscape
  useEffect(() => {
    const now = Date.now();
    const loaded = loadFarmFromLocal();
    if (loaded) {
      ensureFarmStateUpgraded(loaded);
      const summary = simulateOfflineElapsed(loaded, now);
      recomputeEnclosures(loaded);
      homeStateRef.current = loaded;
      const meaningful =
        summary.elapsedMs >= 60_000 &&
        (summary.cropsRipened > 0 ||
          summary.productsReady > 0 ||
          summary.fishGrown > 0 ||
          summary.babiesBorn > 0 ||
          summary.rainEvents > 0 ||
          summary.pestsArrived > 0 ||
          summary.animalsEscaped > 0 ||
          summary.coinsFromWindmill > 0 ||
          summary.elapsedMs >= 180_000);
      if (meaningful) {
        setWelcomeBack(summary);
      }
    } else {
      const fresh = createInitialFarmState(now);
      recomputeEnclosures(fresh);
      homeStateRef.current = fresh;
      saveFarmToLocal(fresh);
    }

    activeStateRef.current = homeStateRef.current;
    soundscapeRef.current = new FarmSoundscape();
    setReady(true);
    bumpHud();

    const params = new URLSearchParams(window.location.search);
    const visitParam = initialVisitId || params.get("visit");
    if (visitParam) {
      void handleVisitFarm(visitParam);
    }

    return () => {
      saveFarmToLocal(homeStateRef.current);
      soundscapeRef.current?.dispose();
      soundscapeRef.current = null;
    };
  }, [bumpHud, handleVisitFarm, initialVisitId]);

  // Save on page hide / unload, and catch up when returning to tab
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        homeStateRef.current.lastSimulatedAt = Date.now();
        saveFarmToLocal(homeStateRef.current);
      } else if (document.visibilityState === "visible") {
        const now = Date.now();
        const elapsed = now - activeStateRef.current.lastSimulatedAt;
        if (elapsed > 15_000) {
          const summary = simulateOfflineElapsed(activeStateRef.current, now);
          if (!isVisitingRef.current && summary.elapsedMs >= 90_000) {
            setWelcomeBack(summary);
          }
          bumpHud();
        }
      }
    };
    const onBeforeUnload = () => {
      homeStateRef.current.lastSimulatedAt = Date.now();
      saveFarmToLocal(homeStateRef.current);
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [bumpHud]);

  // Main 60fps simulation + cooperative multi-farmer crew + ambient sound loop
  useEffect(() => {
    if (!ready) return;

    let rafId = 0;
    let lastTime = performance.now();
    let lastHudSync = lastTime;
    let lastSave = lastTime;

    const frame = (nowPerf: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (nowPerf - lastTime) / 1000));
      lastTime = nowPerf;
      const nowMs = Date.now();

      const state = activeStateRef.current;
      stepFarmersCrew(state, {
        preferredCropId: selectedCropRef.current,
        preferredFishSpecies: selectedFishRef.current,
        isVisiting: isVisitingRef.current,
        nowMs,
        dtSeconds: dt,
        onExecuteTask: handleExecuteTask,
      });
      tickSimulation(state, dt, nowMs);

      soundscapeRef.current?.updateAmbient(
        state.clock.weather,
        state.clock.timeOfDay,
        state.clock.windStrength
      );

      if (nowPerf - lastHudSync >= 220) {
        lastHudSync = nowPerf;
        bumpHud();
      }

      if (!isVisitingRef.current && nowPerf - lastSave >= 5000) {
        lastSave = nowPerf;
        saveFarmToLocal(homeStateRef.current);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [bumpHud, handleExecuteTask, ready]);

  if (!ready) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#d8c69e] text-[#49332b]">
        <div className="ink-panel rounded-2xl px-6 py-4 text-center">
          <div className="font-serif-cozy text-xl font-semibold">Hearth Meadow</div>
          <div className="mt-1 text-sm text-[#6e5549]">Waking the meadow…</div>
        </div>
      </div>
    );
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#d8c69e]">
      <FarmCanvas
        stateRef={activeStateRef}
        toolMode={toolMode}
        selectedCrop={selectedCrop}
        selectedFish={selectedFish}
        selectedMachinery={selectedMachinery}
        isVisiting={isVisiting}
        hoveredTile={hoveredTile}
        onHoverTile={setHoveredTile}
        onTileClick={handleTileClick}
        onRightClick={handleRightClick}
        onTileDragPaint={handleTileDragPaint}
        cameraResetSignal={cameraResetSignal}
        focusTargetSignal={focusTargetSignal}
      />

      <FarmHUD
        state={activeStateRef.current}
        toolMode={toolMode}
        onToolModeChange={setToolMode}
        selectedCrop={selectedCrop}
        onSelectedCropChange={setSelectedCrop}
        selectedFish={selectedFish}
        onSelectedFishChange={setSelectedFish}
        selectedMachinery={selectedMachinery}
        onSelectedMachineryChange={setSelectedMachinery}
        hoveredTile={hoveredTile}
        muted={muted}
        onToggleMute={handleToggleMute}
        onAction={handleAction}
        isVisiting={isVisiting}
        visitingFarmLabel={visitingFarmLabel}
        onVisitFarm={handleVisitFarm}
        onReturnHome={handleReturnHome}
        onPublishFarm={handlePublishFarm}
        onCenterCamera={handleCenterCamera}
        onFocusCoord={handleFocusCoord}
        welcomeBack={welcomeBack}
        onDismissWelcomeBack={() => setWelcomeBack(null)}
      />
    </main>
  );
}
