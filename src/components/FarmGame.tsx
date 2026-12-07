"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { FarmSoundscape } from "@/audio/soundscape";
import FarmCanvas from "@/components/FarmCanvas";
import FarmHUD from "@/components/hud/FarmHUD";
import {
  enqueueMouseTasks,
  findNearestInteractable,
  stepAutonomousFarmer,
  stepPlayerController,
  type InputKeys,
} from "@/controls/playerController";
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
  type FarmState,
  type MachineryId,
  type PlayerAction,
  type QueuedTask,
  type ToolMode,
  type WelcomeBackSummary,
} from "@/lib/types";
import {
  applyPlayerAction,
  createInitialFarmState,
  recomputeEnclosures,
  simulateOfflineElapsed,
  tickSimulation,
} from "@/sim/engine";

interface FarmGameProps {
  initialVisitId?: string;
}

function makeTaskId(): string {
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export default function FarmGame({ initialVisitId }: FarmGameProps): React.JSX.Element {
  const [ready, setReady] = useState(false);
  const [toolMode, setToolMode] = useState<ToolMode>("auto");
  const [selectedCrop, setSelectedCrop] = useState<CropId>("turnip");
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
  const keysRef = useRef<InputKeys>({ up: false, down: false, left: false, right: false });
  const toolModeRef = useRef<ToolMode>(toolMode);
  const selectedCropRef = useRef<CropId>(selectedCrop);
  const selectedMachineryRef = useRef<MachineryId>(selectedMachinery);

  toolModeRef.current = toolMode;
  selectedCropRef.current = selectedCrop;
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
    },
    [bumpHud, ensureAudioUnlocked]
  );

  const handleExecuteTask = useCallback(
    (task: QueuedTask) => {
      const state = activeStateRef.current;
      const visitorName = homeStateRef.current.ownerName || "Neighbor";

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
            handleAction({ type: "interact_animal", animalId: task.animalId });
          }
          break;
        case "interact":
          if (task.animalId) {
            handleAction({ type: "interact_animal", animalId: task.animalId });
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
        case "harvest":
          handleAction({ type: "harvest", x: task.tx, z: task.tz });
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
            handleAction({ type: "interact_animal", animalId: task.animalId });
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
        case "remove":
          handleAction({ type: "remove_structure", x: task.tx, z: task.tz });
          break;
      }
    },
    [handleAction]
  );

  const buildTaskForTool = useCallback(
    (x: number, z: number, animalId?: string): QueuedTask => {
      const mode = toolModeRef.current;

      if (isVisitingRef.current) {
        if (animalId || mode === "herd") {
          if (animalId) {
            return { id: makeTaskId(), kind: "pet_animal", tx: x, tz: z, animalId };
          }
          return { id: makeTaskId(), kind: "move", tx: x, tz: z };
        }
        if (mode === "water") {
          return { id: makeTaskId(), kind: "water", tx: x, tz: z };
        }
        const tile = getTile(activeStateRef.current, x, z);
        if (tile?.crop && tile.moisture < 0.8) {
          return { id: makeTaskId(), kind: "water", tx: x, tz: z };
        }
        return { id: makeTaskId(), kind: "move", tx: x, tz: z };
      }

      if (animalId && (mode === "auto" || mode === "herd")) {
        return { id: makeTaskId(), kind: "pet_animal", tx: x, tz: z, animalId };
      }

      switch (mode) {
        case "auto": {
          const tile = getTile(activeStateRef.current, x, z);
          if (tile && tile.ground === "path" && !tile.structure && !tile.pest && !tile.crop) {
            return { id: makeTaskId(), kind: "move", tx: x, tz: z };
          }
          return {
            id: makeTaskId(),
            kind: "interact",
            tx: x,
            tz: z,
            cropId: selectedCropRef.current,
          };
        }
        case "till":
          return { id: makeTaskId(), kind: "till", tx: x, tz: z };
        case "plant":
          return { id: makeTaskId(), kind: "plant", tx: x, tz: z, cropId: selectedCropRef.current };
        case "water":
          return { id: makeTaskId(), kind: "water", tx: x, tz: z };
        case "harvest":
          return { id: makeTaskId(), kind: "harvest", tx: x, tz: z };
        case "fence":
          return { id: makeTaskId(), kind: "fence", tx: x, tz: z };
        case "gate":
          return { id: makeTaskId(), kind: "gate", tx: x, tz: z };
        case "herd":
          return { id: makeTaskId(), kind: "herd", tx: x, tz: z };
        case "spray":
          return { id: makeTaskId(), kind: "spray", tx: x, tz: z };
        case "machinery":
          return {
            id: makeTaskId(),
            kind: "place_machinery",
            tx: x,
            tz: z,
            machineryId: selectedMachineryRef.current,
          };
        case "remove":
          return { id: makeTaskId(), kind: "remove", tx: x, tz: z };
      }
    },
    []
  );

  const handleTileClick = useCallback(
    (x: number, z: number, animalId?: string) => {
      ensureAudioUnlocked();
      const task = buildTaskForTool(x, z, animalId);
      enqueueMouseTasks(activeStateRef.current, [task], true);
      bumpHud();
    },
    [buildTaskForTool, bumpHud, ensureAudioUnlocked]
  );

  const handleTileDragPaint = useCallback(
    (tiles: Array<{ x: number; z: number }>) => {
      ensureAudioUnlocked();
      if (tiles.length === 0) return;
      const tasks = tiles.map((pt) => buildTaskForTool(pt.x, pt.z));
      enqueueMouseTasks(activeStateRef.current, tasks, true);
      bumpHud();
    },
    [buildTaskForTool, bumpHud, ensureAudioUnlocked]
  );

  const handleVisitFarm = useCallback(
    async (farmId: string) => {
      ensureAudioUnlocked();
      saveFarmToLocal(homeStateRef.current);

      const remote = await fetchRemoteFarm(farmId);
      if (!remote) return;

      simulateOfflineElapsed(remote, Date.now());
      recomputeEnclosures(remote);
      remote.player = {
        ...remote.player,
        x: 17.5,
        z: 19.5,
        moving: false,
        working: false,
        workAnimTimer: 0,
        ridingTractor: false,
        activeTask: null,
        taskQueue: [],
        path: [],
      };

      activeStateRef.current = remote;
      visitingFarmIdRef.current = farmId;
      visitorWateredRef.current = 0;
      setIsVisiting(true);
      setVisitingFarmLabel(`${remote.name} · by ${remote.ownerName}`);
      setToolMode("auto");
      setCameraResetSignal((n) => n + 1);
      bumpHud();
    },
    [bumpHud, ensureAudioUnlocked]
  );

  const handleReturnHome = useCallback(() => {
    ensureAudioUnlocked();
    const home = homeStateRef.current;
    simulateOfflineElapsed(home, Date.now());
    recomputeEnclosures(home);

    activeStateRef.current = home;
    visitingFarmIdRef.current = null;
    visitorWateredRef.current = 0;
    setIsVisiting(false);
    setVisitingFarmLabel(undefined);
    setToolMode("auto");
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

  const handleToggleAutonomous = useCallback(() => {
    ensureAudioUnlocked();
    const state = activeStateRef.current;
    const next = !Boolean(state.player.autonomous);
    state.player.autonomous = next;
    if (!next) {
      state.player.autonomousStatus = undefined;
      state.player.activeTask = null;
      state.player.taskQueue = [];
      state.player.path = [];
      state.player.moving = false;
    } else {
      state.player.controlMode = "mouse";
      state.player.autonomousStatus = "Looking around the farm";
    }
    if (!isVisitingRef.current) {
      saveFarmToLocal(homeStateRef.current);
    }
    bumpHud();
  }, [bumpHud, ensureAudioUnlocked]);

  // Initialize farm state, offline catch-up, URL ?visit param, and soundscape
  useEffect(() => {
    const now = Date.now();
    const loaded = loadFarmFromLocal();
    if (loaded) {
      const summary = simulateOfflineElapsed(loaded, now);
      recomputeEnclosures(loaded);
      homeStateRef.current = loaded;
      const meaningful =
        summary.elapsedMs >= 60_000 &&
        (summary.cropsRipened > 0 ||
          summary.productsReady > 0 ||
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

    // Support direct visit link (/?visit=id or /visit/[id])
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

  // Keyboard controls (WASD / Arrows + Space/E interact)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      ensureAudioUnlocked();

      const key = e.key.toLowerCase();
      if (key === "w" || e.key === "ArrowUp") keysRef.current.up = true;
      else if (key === "s" || e.key === "ArrowDown") keysRef.current.down = true;
      else if (key === "a" || e.key === "ArrowLeft") keysRef.current.left = true;
      else if (key === "d" || e.key === "ArrowRight") keysRef.current.right = true;
      else if (key === " " || key === "e") {
        e.preventDefault();
        const state = activeStateRef.current;
        const target = findNearestInteractable(state);
        if (target) {
          const task = buildTaskForTool(target.x, target.z, target.animalId);
          handleExecuteTask(task);
          state.player.working = true;
          state.player.workAnimTimer = 0.32;
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === "w" || e.key === "ArrowUp") keysRef.current.up = false;
      else if (key === "s" || e.key === "ArrowDown") keysRef.current.down = false;
      else if (key === "a" || e.key === "ArrowLeft") keysRef.current.left = false;
      else if (key === "d" || e.key === "ArrowRight") keysRef.current.right = false;
    };

    const onBlur = () => {
      keysRef.current = { up: false, down: false, left: false, right: false };
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [buildTaskForTool, ensureAudioUnlocked, handleExecuteTask]);

  // Main 60fps simulation + player controller + ambient sound loop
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
      stepPlayerController(state, keysRef.current, dt, handleExecuteTask);
      stepAutonomousFarmer(state, {
        preferredCropId: selectedCropRef.current,
        isVisiting: isVisitingRef.current,
        nowMs,
        dtSeconds: dt,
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
        selectedMachinery={selectedMachinery}
        isVisiting={isVisiting}
        hoveredTile={hoveredTile}
        onHoverTile={setHoveredTile}
        onTileClick={handleTileClick}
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
        autonomous={Boolean(activeStateRef.current.player.autonomous)}
        onToggleAutonomous={handleToggleAutonomous}
      />
    </main>
  );
}
