"use client";

import React from "react";

export interface FootprintStampProps {
  w: number;
  h: number;
  /** Render lighter cream/wheat fills when placed inside a dark forest-green active chip. */
  inverted?: boolean;
  /** Show the compact numeral label (e.g. "2×2") beside the isometric cell diagram. */
  showLabel?: boolean;
  /** Compact mode for tight hotbar chips. */
  compact?: boolean;
  className?: string;
}

/**
 * Shared Style B isometric footprint stamp communicating 1×1, 2×1, or 2×2 tile
 * spans in Shop cards, Hotbar chips, placement hints, and the Building Inspector.
 */
export function FootprintStamp({
  w,
  h,
  inverted = false,
  showLabel = true,
  compact = false,
  className = "",
}: FootprintStampProps): React.JSX.Element {
  const cols = Math.max(1, Math.min(3, Math.round(w)));
  const rows = Math.max(1, Math.min(3, Math.round(h)));
  const cellHalfW = compact ? 4.4 : 5.4;
  const cellHalfH = compact ? 2.6 : 3.2;

  const diamonds: Array<{ key: string; points: string }> = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let dz = 0; dz < rows; dz++) {
    for (let dx = 0; dx < cols; dx++) {
      const cx = (dx - dz) * cellHalfW;
      const cy = (dx + dz) * cellHalfH;
      const pts: Array<[number, number]> = [
        [cx, cy - cellHalfH],
        [cx + cellHalfW, cy],
        [cx, cy + cellHalfH],
        [cx - cellHalfW, cy],
      ];
      for (const [px, py] of pts) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      diamonds.push({
        key: `${dx}-${dz}`,
        points: pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(" "),
      });
    }
  }

  const pad = 1.6;
  const vbW = maxX - minX + pad * 2;
  const vbH = maxY - minY + pad * 2;
  // Light cells with warm-charcoal seams in both modes: on cream chips the stone fill reads against the
  // paper, and on forest (inverted) chips the pale wheat fill carries the silhouette while the ink seams
  // keep each tile distinct (cream-on-wheat seams blurred together at compact sizes).
  const fill = inverted ? "#F5D88F" : "#D3A66F";
  const stroke = "#49332B";
  const strokeWidth = compact ? 1 : 1.15;
  const halo = inverted ? "#FFF3D2" : null;

  return (
    <span
      className={`inline-flex items-center gap-1 leading-none ${className}`}
      title={`${cols}×${rows} tile footprint (${cols * rows} ${cols * rows === 1 ? "tile" : "tiles"})`}
    >
      <svg
        width={Math.ceil(vbW)}
        height={Math.ceil(vbH)}
        viewBox={`${(minX - pad).toFixed(1)} ${(minY - pad).toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`}
        className="shrink-0 overflow-visible"
        aria-hidden
      >
        {halo &&
          diamonds.map((diamond) => (
            <polygon
              key={`halo-${diamond.key}`}
              points={diamond.points}
              fill="none"
              stroke={halo}
              strokeWidth={strokeWidth + 1.2}
              strokeLinejoin="round"
            />
          ))}
        {diamonds.map((diamond) => (
          <polygon
            key={diamond.key}
            points={diamond.points}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
            shapeRendering="geometricPrecision"
          />
        ))}
      </svg>
      {showLabel && (
        <span
          className={`tabular-nums font-bold tracking-tight ${
            compact ? "text-[9.5px]" : "text-[10px]"
          } ${inverted ? "text-[var(--cream)]" : "text-[var(--ink)]"}`}
        >
          {cols}×{rows}
        </span>
      )}
    </span>
  );
}
