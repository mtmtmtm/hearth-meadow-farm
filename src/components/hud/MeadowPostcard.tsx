"use client";

import { memo, useEffect, useRef } from "react";
import type { ChronicleSnapshot } from "@/sim/chronicle";
import { WORLD_SIZE } from "@/lib/types";

const grass = { spring: "#abc578", summer: "#97b560", autumn: "#cfaa60", winter: "#e3e5da" };
const ground: Record<string, string> = {
  "~": "#71aca9", "=": "#559697", "#": "#986345", "+": "#976347", "*": "#ab7046",
  ":": "#d9b87b", b: "#b09a70", B: "#b09a70", h: "#548155",
};

/** Draw from saved tile codes only. Scrubbing never rewinds the live farm. */
export const MeadowPostcard = memo(function MeadowPostcard({ shot }: { shot: ChronicleSnapshot }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !shot.map) return;
    ctx.clearRect(0, 0, 600, 320);
    const herd = new Set(shot.herd);
    const lozenge = (x: number, y: number, color: string, r = 8.5) => {
      ctx.beginPath();
      ctx.moveTo(x - r, y);
      ctx.lineTo(x, y - r / 2);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r / 2);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    const dot = (x: number, y: number, radius: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < WORLD_SIZE ** 2; i++) {
        const code = shot.map[i];
        if (!code || code === "-") continue;
        const u = i % WORLD_SIZE, v = Math.floor(i / WORLD_SIZE);
        const x = 300 + 8 * (u - v), y = 22 + 4 * (u + v);
        if (!pass) {
          lozenge(x, y + 3, "#856441");
          lozenge(x, y, ground[code] ?? grass[shot.season]);
          continue;
        }
        if (code === "B") {
          ctx.fillStyle = "#795037";
          ctx.fillRect(x - 6, y - 8, 12, 10);
          ctx.fillStyle = "#f2d59c";
          ctx.fillRect(x - 5, y - 7, 7, 8);
          lozenge(x, y - 8, "#a54e34", 9);
          lozenge(x - 2, y - 9, "#d88045", 6);
        } else if (code === "T" || code === "t") {
          ctx.fillStyle = "#64452d";
          ctx.fillRect(x - 1, y - 8, 2, 9);
          if (code === "T") {
            dot(x, y - 8, 5, "#395d45");
            dot(x - 1, y - 10, 4, shot.season === "autumn" ? "#d89037" : shot.season === "winter" ? "#c8dbce" : "#6e9247");
          }
        } else if (code === "f") {
          ctx.fillStyle = "#7d5030";
          ctx.fillRect(x - 1, y - 5, 3, 6);
        } else if (code === "*" || code === "+" || code === "w") {
          dot(x, y - 2, 3, "#547b3b");
          dot(x - 1, y - 3, 2, code === "*" ? "#f2b736" : code === "+" ? "#9fbf58" : "#fff2c5");
        } else if (code === "r") lozenge(x, y, "#938e82", 5);
        if (herd.has(i)) {
          dot(x, y - 2, 3.5, "#59422f");
          dot(x - 1, y - 3, 2.5, "#fff3ce");
        }
      }
    }
  }, [shot]);
  return <canvas ref={ref} width={600} height={320} role="img" aria-label={`Farm on day ${shot.dayCount}, ${shot.season}, with ${shot.crops} crops and ${shot.animals} animals`} className="mx-auto block w-full max-w-lg" />;
});
