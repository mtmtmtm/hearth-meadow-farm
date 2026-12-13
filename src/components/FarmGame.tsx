"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { FarmSoundscape, type HerdMood } from "@/audio/soundscape";
import { animalEmotion, buildPenOccupancy, crowdingForAnimal } from "@/sim/animals";
import FarmCanvas from "@/components/FarmCanvas";
import FarmHUD from "@/components/hud/FarmHUD";
import { stepFarmersCrew } from "@/controls/playerController";
import { farmIdFromGoogleSub } from "@/lib/farmId";
import { shouldRestoreCloudFarm } from "@/lib/cloudSave";
import {
  fetchCloudFarm,
  fetchRemoteFarm,
  getLocalCloudOwnerId,
  getLocalCloudPushedAt,
  loadFarmFromLocal,
  markLocalCloudPushed,
  publishFarmSnapshot,
  pushCloudFarm,
  saveFarmToLocal,
  submitVisitorInteraction,
} from "@/lib/persistence";
import { useSession } from "next-auth/react";
import {
  getTile,
  resolveStructureAnchor,
  type CropId,
  type FarmerAgent,
  type FarmerWorkKind,
  type FarmPlan,
  type FarmState,
  type FishSpecies,
  type MachineryId,
  type MapLensMode,
  type PlanKind,
  type PlayerAction,
  type QueuedTask,
  type SelectedTarget,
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
  isClearableNature,
} from "@/sim/engine";

interface FarmGameProps {
  initialVisitId?: string;
}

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
    case "ditch":
      return "ditch";
    case "dig_pond":
      return "dig_pond";
    case "fill_pond":
      return "fill_pond";
    case "hedgerow":
      return "hedgerow";
    case "herd":
      return "herd";
    case "spray":
      return "spray";
    case "building":
    case "machinery":
      return "place_machinery";
    case "demolish":
      return "demolish";
    default:
      return null;
  }
}

function cloggedDitchAt(state: FarmState, x: number, z: number): boolean {
  const tile = getTile(state, x, z);
  return tile?.hasDitch === true && tile.ditchClogged === true;
}

function workKindForTask(kind: QueuedTask["kind"], machineryId?: MachineryId): FarmerWorkKind {
  switch (kind) {
    case "till":
    case "ditch":
    case "dig_pond":
    case "fill_pond":
    case "clear_ditch":
      return "till";
    case "water":
    case "douse_fire":
      return "water";
    case "plant":
    case "hedgerow":
      return "plant";
    case "harvest":
    case "trim_hedgerow":
    case "clear_weeds":
      return "harvest";
    case "stock_fish":
    case "harvest_fish":
      return "fish";
    case "fence":
    case "gate":
    case "place_machinery":
    case "demolish":
      return "build";
    case "spray":
      return "spray";
    case "feed_animal":
    case "feed_fish":
    case "fill_trough":
    case "pet_animal":
      return "feed";
    case "herd":
      return "bell";
    case "operate_machine":
      return machineryId === "fishing_booth" ? "fish" : "operate";
    case "deposit_warehouse":
    case "pickup_feed":
    case "pickup_wheat_for_mill":
    case "pickup_workshop_input":
    case "deliver_workshop_input":
    case "collect_workshop_output":
    case "collect_honey":
    case "pickup_merchant_trade":
    case "deliver_merchant_trade":
      return "operate";
    case "apply_compost":
      return "plant";
    case "rest_bench":
      return "feed";
    default:
      return "till";
  }
}

/** Thrill world events get a low, curious cue instead of the festive fanfare. */
const THRILL_EVENT_TYPES: ReadonlySet<string> = new Set(["pest_raid", "fox_scare", "crow_flock"]);

/** Toast id → soft audio cue (celebrate / unease). Mirrors the HUD's kicker families. */
function toastAudioCue(
  event: { id: string; tone: string }
): "birth" | "recover" | "clear" | "unease" | null {
  const { id, tone } = event;
  if (id.startsWith("birth-")) return "birth";
  if (id.startsWith("payday-recover-")) return "recover";
  if (id.startsWith("crowd-death-") || id.startsWith("neglect-hungry-")) return "unease";
  if (
    tone === "success" &&
    (id.startsWith("pest-raid-") ||
      id.startsWith("crow-flock-") ||
      id.startsWith("honk-") ||
      id.startsWith("fire-out-") ||
      id.startsWith("fire-rain-") ||
      id.startsWith("silt-"))
  ) {
    return "clear";
  }
  return null;
}

/** Shares of awake livestock that are unhappy / miserable / in a packed pen, for the soundscape. */
function computeHerdMood(state: FarmState): HerdMood {
  const animals = state.animals ?? [];
  if (animals.length === 0) return { unhappyShare: 0, miserableShare: 0, packedShare: 0 };
  const occupancy = buildPenOccupancy(state);
  let unhappy = 0;
  let miserable = 0;
  let packed = 0;
  for (const a of animals) {
    const emotion = animalEmotion(a);
    if (emotion === "unhappy") unhappy += 1;
    else if (emotion === "miserable") miserable += 1;
    if (crowdingForAnimal(a, occupancy) === "packed") packed += 1;
  }
  const n = animals.length;
  return { unhappyShare: unhappy / n, miserableShare: miserable / n, packedShare: packed / n };
}

export default function FarmGame({ initialVisitId }: FarmGameProps): React.JSX.Element {
  const { data: session, status: authStatus } = useSession();
  const [ready, setReady] = useState(false);
  const [cloudSyncNote, setCloudSyncNote] = useState<string | null>(null);
  const [toolMode, setToolMode] = useState<ToolMode>("none");
  const [selectedCrop, setSelectedCrop] = useState<CropId>("turnip");
  const [selectedFieldCrop, setSelectedFieldCrop] = useState<CropId | "anything">("anything");
  const [selectedFish, setSelectedFish] = useState<FishSpecies>("carp");
  const [selectedMachinery, setSelectedMachinery] = useState<MachineryId>("sprinkler");
  const [hoveredTile, setHoveredTile] = useState<{ x: number; z: number } | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<SelectedTarget | null>(null);
  const [carryingAnimalId, setCarryingAnimalId] = useState<string | null>(null);
  const [movingWarehouse, setMovingWarehouse] = useState(false);
  const [mapLens, setMapLens] = useState<MapLensMode>("none");
  const [muted, setMuted] = useState(false);
  const [isVisiting, setIsVisiting] = useState(false);
  const [visitingFarmLabel, setVisitingFarmLabel] = useState<string | undefined>(undefined);
  const [welcomeBack, setWelcomeBack] = useState<WelcomeBackSummary | null>(null);
  const [cameraResetSignal, setCameraResetSignal] = useState(0);
  const [cameraZoomSignal, setCameraZoomSignal] = useState<{ factor: number; seq: number } | null>(null);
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
  const lastEventStartedAtRef = useRef<number>(0);
  const toolModeRef = useRef<ToolMode>(toolMode);
  const selectedCropRef = useRef<CropId>(selectedCrop);
  const selectedFieldCropRef = useRef<CropId | "anything">(selectedFieldCrop);
  const selectedFishRef = useRef<FishSpecies>(selectedFish);
  const selectedMachineryRef = useRef<MachineryId>(selectedMachinery);
  const selectedTargetRef = useRef<SelectedTarget | null>(selectedTarget);
  const carryingAnimalIdRef = useRef<string | null>(carryingAnimalId);
  const movingWarehouseRef = useRef<boolean>(movingWarehouse);
  const cloudSyncedForUserRef = useRef<string | null>(null);
  const cloudPushingRef = useRef(false);

  toolModeRef.current = toolMode;
  selectedCropRef.current = selectedCrop;
  selectedFieldCropRef.current = selectedFieldCrop;
  selectedFishRef.current = selectedFish;
  selectedMachineryRef.current = selectedMachinery;
  selectedTargetRef.current = selectedTarget;
  carryingAnimalIdRef.current = carryingAnimalId;
  movingWarehouseRef.current = movingWarehouse;
  isVisitingRef.current = isVisiting;

  const bumpHud = useCallback(() => {
    setHudVersion((v) => (v + 1) % 1_000_000);
  }, []);

  const ensureAudioUnlocked = useCallback(() => {
    soundscapeRef.current?.unlock();
  }, []);

  const playUiClick = useCallback((kind: "tap" | "open" | "close" = "tap") => {
    soundscapeRef.current?.unlock();
    soundscapeRef.current?.playUiClick(kind);
  }, []);

  const handleToolModeChange = useCallback(
    (mode: ToolMode) => {
      playUiClick(mode === "none" ? "close" : "tap");
      setToolMode(mode);
      if (mode !== "none") {
        setCarryingAnimalId(null);
        setMovingWarehouse(false);
        setSelectedTarget(null);
      }
    },
    [playUiClick]
  );

  const handleAction = useCallback(
    (action: PlayerAction) => {
      ensureAudioUnlocked();
      const state = activeStateRef.current;
      const result = applyPlayerAction(state, action, Date.now());
      if (result.sound) {
        soundscapeRef.current?.playEffect(result.sound);
      }
      if (action.type === "sell_animal" && result.ok) {
        if (selectedTargetRef.current?.kind === "animal" && selectedTargetRef.current.id === action.animalId) {
          setSelectedTarget(null);
        }
        if (carryingAnimalIdRef.current === action.animalId) {
          setCarryingAnimalId(null);
        }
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
    (farmer: FarmerAgent, task: QueuedTask): boolean => {
      const state = activeStateRef.current;
      const visitorName = homeStateRef.current.ownerName || "Neighbor";

      if (task.planId) {
        const idx = state.plans.findIndex((p) => p.id === task.planId);
        if (idx >= 0) {
          state.plans.splice(idx, 1);
        }
      }

      if (task.kind !== "move") {
        const targetTile = resolveStructureAnchor(state, task.tx, task.tz) ?? getTile(state, task.tx, task.tz);
        const structMachinery = targetTile?.structure?.type as MachineryId | undefined;
        farmer.workKind = workKindForTask(task.kind, task.machineryId ?? structMachinery);
        farmer.workAnimTimer = Math.max(farmer.workAnimTimer, 0.24);
        farmer.working = true;
      }

      if (isVisitingRef.current) {
        if (task.kind === "pet_animal" && task.animalId) {
          return handleAction({ type: "visitor_pet", animalId: task.animalId, visitorName }).ok;
        }
        if (task.kind === "water") {
          return handleAction({ type: "visitor_water", x: task.tx, z: task.tz, visitorName }).ok;
        }
        if (task.kind === "interact") {
          if (task.animalId) {
            return handleAction({ type: "visitor_pet", animalId: task.animalId, visitorName }).ok;
          }
          const tile = getTile(state, task.tx, task.tz);
          if (tile?.crop) {
            return handleAction({ type: "visitor_water", x: task.tx, z: task.tz, visitorName }).ok;
          }
        }
        return true;
      }

      switch (task.kind) {
        case "move":
          return true;
        case "pet_animal":
          return task.animalId
            ? handleAction({ type: "interact_animal", animalId: task.animalId, farmerId: farmer.id }).ok
            : false;
        case "interact":
          if (task.animalId) {
            return handleAction({ type: "interact_animal", animalId: task.animalId, farmerId: farmer.id }).ok;
          }
          return handleAction({
            type: "auto_interact",
            x: task.tx,
            z: task.tz,
            preferredCropId: task.cropId ?? selectedCropRef.current,
          }).ok;
        case "till":
          return handleAction({ type: "till", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "plant":
          return handleAction({
            type: "plant",
            x: task.tx,
            z: task.tz,
            cropId: task.cropId ?? selectedCropRef.current,
            farmerId: farmer.id,
          }).ok;
        case "water":
          return handleAction({ type: "water", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "harvest": {
          const tile = getTile(state, task.tx, task.tz);
          if (tile?.fish && tile.fish.growth >= 1) {
            farmer.workKind = "fish";
            return handleAction({ type: "harvest_fish", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
          }
          return handleAction({ type: "harvest", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        }
        case "stock_fish":
          return handleAction({
            type: "stock_fish",
            x: task.tx,
            z: task.tz,
            species: task.fishSpecies ?? selectedFishRef.current,
          }).ok;
        case "harvest_fish":
          return handleAction({ type: "harvest_fish", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "feed_fish":
          return handleAction({ type: "feed_fish", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "fence": {
          const tile = getTile(state, task.tx, task.tz);
          if (tile?.structure?.type === "fence" && tile.structure.damaged) {
            return handleAction({ type: "repair_fence", x: task.tx, z: task.tz }).ok;
          }
          return handleAction({ type: "place_fence", x: task.tx, z: task.tz }).ok;
        }
        case "gate": {
          const tile = getTile(state, task.tx, task.tz);
          if (tile?.structure?.type === "gate") {
            return handleAction({ type: "toggle_gate", x: task.tx, z: task.tz }).ok;
          }
          return handleAction({ type: "place_gate", x: task.tx, z: task.tz }).ok;
        }
        case "ditch":
          return handleAction({ type: "dig_ditch", x: task.tx, z: task.tz }).ok;
        case "dig_pond":
          return handleAction({ type: "dig_pond", x: task.tx, z: task.tz }).ok;
        case "fill_pond":
          return handleAction({ type: "fill_pond", x: task.tx, z: task.tz }).ok;
        case "clear_ditch":
          return handleAction({ type: "clear_ditch", x: task.tx, z: task.tz }).ok;
        case "hedgerow":
          return handleAction({ type: "place_hedgerow", x: task.tx, z: task.tz }).ok;
        case "trim_hedgerow":
          return handleAction({ type: "trim_hedgerow", x: task.tx, z: task.tz }).ok;
        case "clear_weeds":
          return handleAction({ type: "clear_weeds", x: task.tx, z: task.tz }).ok;
        case "herd":
          return handleAction({ type: "herd_bell", x: task.tx, z: task.tz }).ok;
        case "spray":
          return handleAction({ type: "spray_pest", x: task.tx, z: task.tz }).ok;
        case "place_machinery":
          return handleAction({
            type: "place_machinery",
            x: task.tx,
            z: task.tz,
            machineryId: task.machineryId ?? selectedMachineryRef.current,
          }).ok;
        case "operate_machine":
          return handleAction({ type: "operate_machine", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "fill_trough":
          return handleAction({ type: "fill_trough", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "deposit_warehouse":
          return handleAction({ type: "deposit_warehouse", farmerId: farmer.id }).ok;
        case "pickup_feed":
          return handleAction({ type: "pickup_feed", farmerId: farmer.id }).ok;
        case "pickup_wheat_for_mill":
          return handleAction({ type: "pickup_wheat_for_mill", farmerId: farmer.id }).ok;
        case "pickup_workshop_input":
          if (task.machineryId && task.itemId) {
            return handleAction({
              type: "pickup_workshop_input",
              farmerId: farmer.id,
              targetType: task.machineryId as import("@/lib/types").BuildingId,
              itemId: task.itemId,
            }).ok;
          }
          return false;
        case "deliver_workshop_input":
          return handleAction({ type: "deliver_workshop_input", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "collect_workshop_output":
          return handleAction({ type: "collect_workshop_output", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "collect_honey":
          return handleAction({ type: "collect_honey", x: task.tx, z: task.tz, farmerId: farmer.id }).ok;
        case "apply_compost":
          return handleAction({
            type: "apply_compost",
            binX: task.sourceX ?? task.tx,
            binZ: task.sourceZ ?? task.tz,
            targetX: task.tx,
            targetZ: task.tz,
            farmerId: farmer.id,
          }).ok;
        case "pickup_merchant_trade":
          return handleAction({ type: "pickup_merchant_trade", farmerId: farmer.id }).ok;
        case "deliver_merchant_trade":
          return handleAction({ type: "deliver_merchant_trade", farmerId: farmer.id }).ok;
        case "rest_bench":
          return handleAction({ type: "rest_at_bench", farmerId: farmer.id, x: task.tx, z: task.tz }).ok;
        case "feed_animal":
          return task.animalId
            ? handleAction({ type: "feed_animal", animalId: task.animalId, farmerId: farmer.id }).ok
            : false;
        case "demolish":
          return handleAction({ type: "demolish", x: task.tx, z: task.tz }).ok;
        case "douse_fire":
          return handleAction({ type: "douse_fire", x: task.tx, z: task.tz }).ok;
      }
    },
    [handleAction]
  );

  const handleAnimalDrop = useCallback(
    (animalId: string, x: number, z: number) => {
      ensureAudioUnlocked();
      if (isVisitingRef.current) return;
      const result = handleAction({ type: "move_animal", animalId, x, z });
      if (result.ok) {
        setCarryingAnimalId(null);
        setSelectedTarget({ kind: "animal", id: animalId });
      }
    },
    [ensureAudioUnlocked, handleAction]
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
    (
      x: number,
      z: number,
      animalId?: string,
      farmerId?: string,
      companionId?: string,
      merchantClicked?: boolean
    ) => {
      ensureAudioUnlocked();
      const state = activeStateRef.current;
      const mode = toolModeRef.current;
      const visitorName = homeStateRef.current.ownerName || "Neighbor";

      if (carryingAnimalIdRef.current && !isVisitingRef.current) {
        handleAnimalDrop(carryingAnimalIdRef.current, x, z);
        return;
      }

      if (movingWarehouseRef.current && !isVisitingRef.current) {
        const res = handleAction({ type: "move_warehouse", toX: x, toZ: z });
        if (res.ok) {
          setMovingWarehouse(false);
          setSelectedTarget({ kind: "building", x, z });
        }
        return;
      }

      if (merchantClicked && mode === "none" && !isVisitingRef.current) {
        // Merchant cart retired — ignore stale clicks.
        return;
      }

      if (isVisitingRef.current) {
        if (mode === "none") {
          if (companionId) {
            const companion = state.companions?.find((entry) => entry.id === companionId);
            if (companion && companion.state !== "napping") {
              soundscapeRef.current?.playEffect(companion.species === "dog" ? "dog" : "cat");
            }
            setSelectedTarget({ kind: "companion", id: companionId });
            return;
          }
          if (farmerId) {
            setSelectedTarget({ kind: "farmer", id: farmerId });
            return;
          }
          if (animalId) {
            const animal = state.animals.find((entry) => entry.id === animalId);
            if (animal && animal.state !== "napping") soundscapeRef.current?.playEffect(animal.species);
            setSelectedTarget({ kind: "animal", id: animalId });
            return;
          }
          const tile = getTile(state, x, z);
          if (tile?.structure) {
            const anchor = resolveStructureAnchor(state, x, z) ?? tile;
            setSelectedTarget({ kind: "building", x: anchor.x, z: anchor.z });
            return;
          }
          if (tile?.ground === "soil" || tile?.ground === "water" || tile?.onFire || tile?.flooded) {
            setSelectedTarget({ kind: "field", x, z });
            return;
          }
          setSelectedTarget(null);
          return;
        }
        if (animalId || mode === "herd") {
          if (animalId) {
            handleAction({ type: "visitor_pet", animalId, visitorName });
          }
          return;
        }
        if (mode === "water") {
          handleAction({ type: "add_plans", plans: [{ kind: "water", x, z }] });
        }
        return;
      }

      // Inspect / Select mode: select companions, farmers, animals, buildings, or field plots
      if (mode === "none") {
        if (companionId) {
          const companion = state.companions?.find((entry) => entry.id === companionId);
          if (companion && companion.state !== "napping") {
            soundscapeRef.current?.playEffect(companion.species === "dog" ? "dog" : "cat");
          }
          setSelectedTarget({ kind: "companion", id: companionId });
          return;
        }
        if (farmerId) {
          setSelectedTarget({ kind: "farmer", id: farmerId });
          return;
        }
        if (animalId) {
          const animal = state.animals.find((entry) => entry.id === animalId);
          if (animal && animal.state !== "napping") soundscapeRef.current?.playEffect(animal.species);
          setSelectedTarget({ kind: "animal", id: animalId });
          return;
        }
        const tile = getTile(state, x, z);
        if (tile?.structure) {
          const anchor = resolveStructureAnchor(state, x, z) ?? tile;
          setSelectedTarget({ kind: "building", x: anchor.x, z: anchor.z });
          return;
        }
        if (tile && cloggedDitchAt(state, x, z)) {
          handleAction({ type: "clear_ditch", x, z });
          return;
        }
        if (tile?.ground === "soil" || tile?.ground === "water" || tile?.onFire || tile?.flooded) {
          // Water opens the pond inspector so you can assign which fish to farm.
          setSelectedTarget({ kind: "field", x, z });
          return;
        }
        setSelectedTarget(null);
        return;
      }

      if (mode === "till") {
        const tile = getTile(state, x, z);
        handleAction({ type: "set_field_crop", tiles: [{ x, z }], crop: selectedFieldCropRef.current });
        if (tile && tile.ground !== "soil") {
          handleAction({ type: "add_plans", plans: [{ kind: "till", x, z }] });
        }
        return;
      }

      if (mode === "ditch" && cloggedDitchAt(state, x, z)) {
        handleAction({ type: "clear_ditch", x, z });
        return;
      }

      const plan = buildPlanSpec(x, z);
      if (plan) {
        handleAction({ type: "add_plans", plans: [plan] });
      }
    },
    [buildPlanSpec, ensureAudioUnlocked, handleAction, handleAnimalDrop]
  );

  const handleRightClick = useCallback(
    (tile: { x: number; z: number } | null) => {
      ensureAudioUnlocked();
      if (carryingAnimalIdRef.current) {
        setCarryingAnimalId(null);
        return;
      }
      if (movingWarehouseRef.current) {
        setMovingWarehouse(false);
        return;
      }
      if (toolModeRef.current !== "none") {
        setToolMode("none");
        return;
      }
      if (selectedTargetRef.current) {
        setSelectedTarget(null);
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
      if (tiles.length === 0 || carryingAnimalIdRef.current) return;

      if (isVisitingRef.current) {
        if (toolModeRef.current === "water") {
          handleAction({
            type: "add_plans",
            plans: tiles.map((pt) => ({ kind: "water" as const, x: pt.x, z: pt.z })),
          });
        }
        return;
      }

      if (toolModeRef.current === "till") {
        const state = activeStateRef.current;
        handleAction({ type: "set_field_crop", tiles, crop: selectedFieldCropRef.current });
        const tillPlans: Array<Omit<FarmPlan, "id" | "createdAt" | "claimedByFarmerId">> = [];
        for (const pt of tiles) {
          const tile = getTile(state, pt.x, pt.z);
          if (tile && tile.ground !== "soil" && tile.ground !== "water" && (!tile.structure || isClearableNature(tile))) {
            tillPlans.push({ kind: "till", x: pt.x, z: pt.z });
          }
        }
        if (tillPlans.length > 0) {
          handleAction({ type: "add_plans", plans: tillPlans });
        }
        return;
      }

      const plans: Array<Omit<FarmPlan, "id" | "createdAt" | "claimedByFarmerId">> = [];
      const state = activeStateRef.current;
      const clearingDitch = toolModeRef.current === "ditch";
      for (const pt of tiles) {
        if (clearingDitch && cloggedDitchAt(state, pt.x, pt.z)) {
          handleAction({ type: "clear_ditch", x: pt.x, z: pt.z });
          continue;
        }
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
      setSelectedTarget(null);
      setCarryingAnimalId(null);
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
    setSelectedTarget(null);
    setCarryingAnimalId(null);
    setCameraResetSignal((n) => n + 1);
    saveFarmToLocal(home);
    bumpHud();
  }, [bumpHud, ensureAudioUnlocked]);

  const pushHomeToCloud = useCallback(async (): Promise<boolean> => {
    if (authStatus !== "authenticated" || !session?.user?.id || cloudPushingRef.current || isVisitingRef.current) {
      return false;
    }
    cloudPushingRef.current = true;
    try {
      homeStateRef.current.lastSimulatedAt = Date.now();
      saveFarmToLocal(homeStateRef.current);
      const result = await pushCloudFarm(homeStateRef.current, { ownerUserId: session.user.id });
      if (result.ok && result.id) {
        homeStateRef.current.id = result.id;
        if (result.ownerName) homeStateRef.current.ownerName = result.ownerName;
        if (!isVisitingRef.current) {
          activeStateRef.current.id = result.id;
          if (result.ownerName) activeStateRef.current.ownerName = result.ownerName;
        }
        saveFarmToLocal(homeStateRef.current);
        setCloudSyncNote("Cloud farm saved");
        bumpHud();
        return true;
      }
      if (result.error) setCloudSyncNote(result.error);
      return false;
    } finally {
      cloudPushingRef.current = false;
    }
  }, [authStatus, bumpHud, session?.user?.id]);

  const handlePublishFarm = useCallback(async () => {
    saveFarmToLocal(homeStateRef.current);
    const cloudOk = await pushHomeToCloud();
    const result = await publishFarmSnapshot(homeStateRef.current);
    if (result.ok && result.id) {
      homeStateRef.current.id = result.id;
      if (result.ownerName) homeStateRef.current.ownerName = result.ownerName;
      if (!isVisitingRef.current) {
        activeStateRef.current.id = result.id;
        if (result.ownerName) activeStateRef.current.ownerName = result.ownerName;
      }
      saveFarmToLocal(homeStateRef.current);
      bumpHud();
    } else if (!result.ok && cloudOk) {
      // Cloud save succeeded even if the public neighbor index failed.
      return {
        ok: true,
        id: homeStateRef.current.id,
        shareUrl: `${window.location.origin}/?visit=${encodeURIComponent(homeStateRef.current.id)}`,
        ownerName: homeStateRef.current.ownerName,
      };
    }
    return result;
  }, [bumpHud, pushHomeToCloud]);

  const handleToggleMute = useCallback(() => {
    const soundscape = soundscapeRef.current;
    if (!soundscape) return;
    soundscape.unlock();
    const next = !soundscape.isMuted();
    soundscape.setMuted(next);
    setMuted(next);
  }, []);

  const handleCenterCamera = useCallback(() => {
    playUiClick("tap");
    setCameraResetSignal((n) => n + 1);
  }, [playUiClick]);

  const handleZoomIn = useCallback(() => {
    playUiClick("tap");
    setCameraZoomSignal((prev) => ({ factor: 0.78, seq: (prev?.seq ?? 0) + 1 }));
  }, [playUiClick]);

  const handleZoomOut = useCallback(() => {
    playUiClick("tap");
    setCameraZoomSignal((prev) => ({ factor: 1.28, seq: (prev?.seq ?? 0) + 1 }));
  }, [playUiClick]);

  const handleFocusCoord = useCallback((x: number, z: number) => {
    setFocusTargetSignal((prev) => ({ x, z, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleAcceptSuggestion = useCallback(
    (suggestion: NonNullable<WelcomeBackSummary["letterSuggestion"]>) => {
      if (suggestion.cropId) {
        setSelectedCrop(suggestion.cropId);
        setSelectedFieldCrop(suggestion.cropId);
        setToolMode("till");
      } else if (suggestion.fishSpecies) {
        setSelectedFish(suggestion.fishSpecies);
        setToolMode("fish");
      }
      setWelcomeBack(null);
    },
    []
  );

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
    lastEventStartedAtRef.current = activeStateRef.current.activeEvent?.startedAt ?? 0;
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

  // After Google sign-in: restore this account's cloud meadow onto a fresh/other-device local save.
  // Do NOT compare live lastSimulatedAt — a ticking starter farm always looks "newer" and used to overwrite cloud.
  useEffect(() => {
    if (!ready || authStatus !== "authenticated" || !session?.user?.id) {
      if (authStatus === "unauthenticated") {
        cloudSyncedForUserRef.current = null;
        setCloudSyncNote(null);
      }
      return;
    }
    const userId = session.user.id;
    if (cloudSyncedForUserRef.current === userId) return;
    cloudSyncedForUserRef.current = userId;

    let cancelled = false;
    void (async () => {
      const cloud = await fetchCloudFarm();
      if (cancelled) return;
      if (!cloud.ok) {
        setCloudSyncNote(cloud.error ?? "Cloud save unavailable");
        return;
      }

      const local = homeStateRef.current;
      const expectedId = farmIdFromGoogleSub(userId);
      const ownerMismatch = Boolean(getLocalCloudOwnerId() && getLocalCloudOwnerId() !== userId);
      const restore =
        Boolean(cloud.farm) &&
        (ownerMismatch ||
          shouldRestoreCloudFarm({
            local,
            cloud: {
              farm: cloud.farm!,
              updatedAt: cloud.updatedAt || 0,
              ownerUserId: userId,
            },
            userId,
            localCloudPushedAt: getLocalCloudPushedAt(),
          }));

      if (restore && cloud.farm) {
        const farm = cloud.farm;
        farm.id = expectedId;
        if (session.user?.name) farm.ownerName = session.user.name;
        ensureFarmStateUpgraded(farm);
        const summary = simulateOfflineElapsed(farm, Date.now());
        recomputeEnclosures(farm);
        homeStateRef.current = farm;
        if (!isVisitingRef.current) activeStateRef.current = farm;
        saveFarmToLocal(farm);
        markLocalCloudPushed(userId, cloud.updatedAt || Date.now());
        setCloudSyncNote("Restored cloud farm");
        if (
          summary.elapsedMs >= 60_000 &&
          (summary.cropsRipened > 0 ||
            summary.productsReady > 0 ||
            summary.fishGrown > 0 ||
            summary.babiesBorn > 0 ||
            summary.elapsedMs >= 180_000)
        ) {
          setWelcomeBack(summary);
        }
        bumpHud();
        // Re-publish the recovered snapshot so private cloud-save matches the restored meadow.
        void pushCloudFarm(farm, { ownerUserId: userId });
        return;
      }

      // Never upload a non-linked starter over an existing cloud meadow.
      if (cloud.farm && local.id !== expectedId && local.id !== cloud.farm.id) {
        setCloudSyncNote("Cloud farm kept — sign-in restore skipped unexpectedly");
        bumpHud();
        return;
      }

      if (session.user?.name) homeStateRef.current.ownerName = session.user.name;
      const pushed = await pushCloudFarm(homeStateRef.current, { ownerUserId: userId });
      if (cancelled) return;
      if (pushed.ok && pushed.id) {
        homeStateRef.current.id = pushed.id;
        if (pushed.ownerName) homeStateRef.current.ownerName = pushed.ownerName;
        if (!isVisitingRef.current) {
          activeStateRef.current.id = pushed.id;
          if (pushed.ownerName) activeStateRef.current.ownerName = pushed.ownerName;
        }
        saveFarmToLocal(homeStateRef.current);
        setCloudSyncNote(cloud.farm ? "Uploaded newer local farm" : "Cloud farm created");
        bumpHud();
      } else {
        setCloudSyncNote(pushed.error ?? "Could not upload cloud farm");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authStatus, bumpHud, ready, session?.user?.id, session?.user?.name]);

  // Keep the cloud copy fresh while signed in.
  useEffect(() => {
    if (!ready || authStatus !== "authenticated") return;
    const timer = window.setInterval(() => {
      void pushHomeToCloud();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [authStatus, pushHomeToCloud, ready]);

  // Save on page hide / unload, and catch up when returning to tab
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        homeStateRef.current.lastSimulatedAt = Date.now();
        saveFarmToLocal(homeStateRef.current);
        void pushHomeToCloud();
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
  }, [bumpHud, pushHomeToCloud]);

  // Wake the meadow bed on the first real gesture anywhere on the page (no autoplay before it).
  useEffect(() => {
    if (!ready) return;
    const wake = () => {
      soundscapeRef.current?.unlock();
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      window.removeEventListener("touchend", wake);
    };
    window.addEventListener("pointerdown", wake, { passive: true });
    window.addEventListener("keydown", wake);
    window.addEventListener("touchend", wake, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      window.removeEventListener("touchend", wake);
    };
  }, [ready]);

  // Main 60fps simulation + cooperative multi-farmer crew + ambient sound loop
  useEffect(() => {
    if (!ready) return;

    let rafId = 0;
    let lastTime = performance.now();
    let lastHudSync = lastTime;
    let lastSave = lastTime;
    let lastGateSoundAt = 0;
    let audioStateObj: FarmState | null = null;
    let seenToastIds = new Set<string>();
    let lastSeenToastId = "";
    let lastMoodAt = -Infinity;
    let thrillWasActive = false;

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
        onGatePass: () => {
          if (nowMs - lastGateSoundAt >= 350) {
            lastGateSoundAt = nowMs;
            soundscapeRef.current?.playEffect("gate");
          }
        },
      });
      tickSimulation(state, dt, nowMs);

      const soundscape = soundscapeRef.current;
      const activeEv = state.activeEvent;
      if (activeEv && activeEv.startedAt !== lastEventStartedAtRef.current) {
        lastEventStartedAtRef.current = activeEv.startedAt;
        if (THRILL_EVENT_TYPES.has(activeEv.type)) soundscape?.playThrill();
        else soundscape?.playEffect("event");
      }
      const thrillNow = Boolean(activeEv && THRILL_EVENT_TYPES.has(activeEv.type));
      if (audioStateObj === state && thrillWasActive && !thrillNow) soundscape?.playCelebrate("clear");
      thrillWasActive = thrillNow;

      // Toast-driven celebrate / unease motifs (only for toasts that arrive while playing).
      const events = state.recentEvents;
      const lastToastId = events.length > 0 ? events[events.length - 1]!.id : "";
      if (audioStateObj !== state) {
        audioStateObj = state;
        seenToastIds = new Set(events.map((e) => e.id));
        lastSeenToastId = lastToastId;
        lastMoodAt = -Infinity;
      } else if (lastToastId !== lastSeenToastId) {
        for (const e of events) {
          if (seenToastIds.has(e.id)) continue;
          const cue = toastAudioCue(e);
          if (cue === "unease") soundscape?.playUnease();
          else if (cue) soundscape?.playCelebrate(cue);
        }
        seenToastIds = new Set(events.map((e) => e.id));
        lastSeenToastId = lastToastId;
      }

      if (nowPerf - lastMoodAt >= 1200) {
        lastMoodAt = nowPerf;
        soundscape?.setHerdMood(computeHerdMood(state));
      }
      soundscape?.updateHerd(state.animals, state.companions ?? []);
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
      <div className="flex h-[100dvh] w-full items-center justify-center bg-[#d8c69e] px-4 text-[#49332b]">
        <div className="ink-sheet animate-pop-in w-full max-w-xs rounded-3xl px-6 py-5 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[var(--ink-soft)]">
            Organic Isometric Farm
          </p>
          <div className="font-serif-cozy mt-1 text-2xl font-semibold tracking-tight">Hearth Meadow</div>
          <div className="mx-auto mt-3 h-1.5 w-32 overflow-hidden rounded-full bg-[var(--parchment-deep)]">
            <div className="h-full w-2/3 animate-pulse rounded-full bg-[var(--forest)]" />
          </div>
          <div className="mt-2.5 text-xs text-[var(--ink-soft)]">Waking the meadow…</div>
        </div>
      </div>
    );
  }

  return (
    <main className="relative h-[100dvh] w-full overflow-hidden bg-[#d8c69e]">
      <FarmCanvas
        stateRef={activeStateRef}
        toolMode={toolMode}
        selectedCrop={selectedCrop}
        selectedFish={selectedFish}
        selectedMachinery={selectedMachinery}
        isVisiting={isVisiting}
        hoveredTile={hoveredTile}
        selectedTarget={selectedTarget}
        carryingAnimalId={carryingAnimalId}
        movingWarehouse={movingWarehouse}
        onHoverTile={setHoveredTile}
        onTileClick={handleTileClick}
        onRightClick={handleRightClick}
        onAnimalDrop={handleAnimalDrop}
        onTileDragPaint={handleTileDragPaint}
        cameraResetSignal={cameraResetSignal}
        cameraZoomSignal={cameraZoomSignal}
        focusTargetSignal={focusTargetSignal}
        mapLens={mapLens}
      />

      <FarmHUD
        state={activeStateRef.current}
        toolMode={toolMode}
        onToolModeChange={handleToolModeChange}
        mapLens={mapLens}
        onMapLensChange={(lens) => {
          playUiClick("tap");
          setMapLens(lens);
        }}
        selectedCrop={selectedCrop}
        onSelectedCropChange={setSelectedCrop}
        selectedFieldCrop={selectedFieldCrop}
        onSelectedFieldCropChange={setSelectedFieldCrop}
        selectedFish={selectedFish}
        onSelectedFishChange={setSelectedFish}
        selectedMachinery={selectedMachinery}
        onSelectedMachineryChange={setSelectedMachinery}
        hoveredTile={hoveredTile}
        selectedTarget={selectedTarget}
        onSelectTarget={setSelectedTarget}
        carryingAnimalId={carryingAnimalId}
        onSetCarryingAnimal={(id) => {
          if (id) setMovingWarehouse(false);
          setCarryingAnimalId(id);
        }}
        movingWarehouse={movingWarehouse}
        onSetMovingWarehouse={(next) => {
          if (next) {
            setCarryingAnimalId(null);
            setToolMode("none");
          }
          setMovingWarehouse(next);
        }}
        muted={muted}
        onToggleMute={handleToggleMute}
        onAction={handleAction}
        isVisiting={isVisiting}
        visitingFarmLabel={visitingFarmLabel}
        onVisitFarm={handleVisitFarm}
        onReturnHome={handleReturnHome}
        onPublishFarm={handlePublishFarm}
        cloudSyncNote={cloudSyncNote}
        onCenterCamera={handleCenterCamera}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onUiClick={playUiClick}
        onFocusCoord={handleFocusCoord}
        welcomeBack={welcomeBack}
        onDismissWelcomeBack={() => setWelcomeBack(null)}
        onAcceptSuggestion={handleAcceptSuggestion}
      />
    </main>
  );
}
