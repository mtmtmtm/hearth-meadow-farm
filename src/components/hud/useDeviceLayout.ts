"use client";

import { useEffect, useState } from "react";

export interface DeviceLayout {
  width: number;
  height: number;
  /** Viewport narrower than 640px (phones in portrait or compact split-screen). */
  isMobile: boolean;
  /** Viewport narrower than 900px (phones + small tablets). */
  isCompact: boolean;
  /** Landscape phone or very short viewport height (< 480px). */
  isShortLandscape: boolean;
  /** Coarse pointer / touch primary input device. */
  isTouch: boolean;
}

const DEFAULT_LAYOUT: DeviceLayout = {
  width: 1280,
  height: 800,
  isMobile: false,
  isCompact: false,
  isShortLandscape: false,
  isTouch: false,
};

function readLayout(): DeviceLayout {
  if (typeof window === "undefined") return DEFAULT_LAYOUT;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const coarse =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(hover: none)").matches
      : false;
  const touchPoints = typeof navigator !== "undefined" ? navigator.maxTouchPoints > 0 : false;
  return {
    width,
    height,
    isMobile: width < 640,
    isCompact: width < 900,
    isShortLandscape: height < 480 && width > height,
    isTouch: coarse || (touchPoints && width < 1024),
  };
}

export function useDeviceLayout(): DeviceLayout {
  const [layout, setLayout] = useState<DeviceLayout>(DEFAULT_LAYOUT);

  useEffect(() => {
    const update = () => setLayout(readLayout());
    update();
    window.addEventListener("resize", update, { passive: true });
    window.addEventListener("orientationchange", update, { passive: true });
    const queries =
      typeof window.matchMedia === "function"
        ? [
            window.matchMedia("(pointer: coarse)"),
            window.matchMedia("(hover: none)"),
            window.matchMedia("(max-height: 479px) and (orientation: landscape)"),
          ]
        : [];
    for (const mq of queries) mq.addEventListener?.("change", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      for (const mq of queries) mq.removeEventListener?.("change", update);
    };
  }, []);

  return layout;
}
