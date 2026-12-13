"use client";

import * as React from "react";
import type { CropId, FarmState, FishSpecies, MachineryId, MapLensMode, SelectedTarget, ToolMode } from "@/lib/types";
import { FarmScene } from "../renderer/FarmScene";

export interface FarmCanvasProps {
  stateRef: React.MutableRefObject<FarmState>;
  toolMode: ToolMode;
  selectedCrop: CropId;
  selectedFish?: FishSpecies;
  selectedMachinery: MachineryId;
  selectedTarget?: SelectedTarget | null;
  carryingAnimalId?: string | null;
  movingWarehouse?: boolean;
  isVisiting: boolean;
  hoveredTile: { x: number; z: number } | null;
  onHoverTile: (tile: { x: number; z: number } | null) => void;
  onTileClick: (x: number, z: number, animalId?: string, farmerId?: string, companionId?: string, merchantClicked?: boolean) => void;
  onAnimalDrop?: (animalId: string, x: number, z: number) => void;
  onRightClick?: (tile: { x: number; z: number } | null) => void;
  onTileDragPaint: (tiles: Array<{ x: number; z: number }>) => void;
  cameraResetSignal?: number;
  focusTargetSignal?: { x: number; z: number; seq: number } | null;
  cameraZoomSignal?: { factor: number; seq: number } | null;
  mapLens?: MapLensMode;
}

export default function FarmCanvas(props: FarmCanvasProps): React.JSX.Element {
  const host = React.useRef<HTMLDivElement>(null);
  const mountedScene = React.useRef<FarmScene | null>(null);
  const latest = React.useRef(props);
  const [unavailable, setUnavailable] = React.useState(false);

  React.useLayoutEffect(() => {
    latest.current = props;
  });

  React.useEffect(() => {
    if (!host.current) return;
    const container = host.current;
    let farm: FarmScene;
    try {
      farm = new FarmScene(container, {
        getState: () => latest.current.stateRef.current,
        getTool: () => latest.current.toolMode,
        getCrop: () => latest.current.selectedCrop,
        get selectedFish() { return latest.current.selectedFish; },
        getPlacementMachinery: () => latest.current.selectedMachinery,
        get selectedTarget() { return latest.current.selectedTarget; },
        get carryingAnimalId() { return latest.current.carryingAnimalId; },
        get movingWarehouse() { return latest.current.movingWarehouse; },
        isVisiting: () => latest.current.isVisiting,
        onHoverTile: tile => latest.current.onHoverTile(tile),
        onTileClick: (x, z, animalId, farmerId, companionId, merchantClicked) =>
          latest.current.onTileClick(x, z, animalId, farmerId, companionId, merchantClicked),
        onAnimalDrop: (animalId, x, z) => latest.current.onAnimalDrop?.(animalId, x, z),
        onRightClick: tile => latest.current.onRightClick?.(tile),
        onTileDragPaint: tiles => latest.current.onTileDragPaint(tiles),
      });
    } catch (error) {
      console.error("Unable to initialize the farm renderer.", error);
      setUnavailable(true);
      return;
    }
    mountedScene.current = farm;
    const resize = new ResizeObserver(() => farm.resize());
    resize.observe(container);
    return () => {
      resize.disconnect();
      mountedScene.current = null;
      farm.dispose();
    };
  }, []);

  React.useEffect(() => {
    mountedScene.current?.setHoveredTile(props.hoveredTile);
  }, [props.hoveredTile]);

  React.useEffect(() => {
    mountedScene.current?.setMapLens(props.mapLens ?? "none");
  }, [props.mapLens]);

  React.useEffect(() => {
    if (props.cameraResetSignal !== undefined) mountedScene.current?.resetCamera();
  }, [props.cameraResetSignal]);

  const focusX = props.focusTargetSignal?.x;
  const focusZ = props.focusTargetSignal?.z;
  const focusSequence = props.focusTargetSignal?.seq;
  React.useEffect(() => {
    if (focusX !== undefined && focusZ !== undefined) mountedScene.current?.focusOn(focusX, focusZ);
  }, [focusX, focusZ, focusSequence]);

  const zoomSequence = props.cameraZoomSignal?.seq;
  React.useEffect(() => {
    const zoom = latest.current.cameraZoomSignal;
    if (zoom) mountedScene.current?.zoomBy(zoom.factor);
  }, [zoomSequence]);

  return (
    <div
      ref={host}
      role="region"
      aria-label="Interactive farm"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        touchAction: "none",
        background: "#edc990",
      }}
    >
      {unavailable && (
        <div role="status" style={{ display: "grid", placeItems: "center", height: "100%", color: "#49332b", padding: 16 }}>
          The 3D farm is unavailable on this device.
        </div>
      )}
    </div>
  );
}
