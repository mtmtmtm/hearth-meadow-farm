import type { FarmState, NeighborFarmSummary } from "./types";

const STORAGE_KEY = "hearth_meadow_farm_v1";
const CLOUD_PUSHED_AT_KEY = "hearth_meadow_cloud_pushed_at";
const CLOUD_OWNER_KEY = "hearth_meadow_cloud_owner";

export function saveFarmToLocal(state: FarmState): void {
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(state);
    window.localStorage.setItem(STORAGE_KEY, serialized);
  } catch {
    // Ignore quota / privacy mode errors gracefully
  }
}

export function loadFarmFromLocal(): FarmState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FarmState;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.tiles) || parsed.tiles.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearLocalFarm(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(CLOUD_PUSHED_AT_KEY);
    window.localStorage.removeItem(CLOUD_OWNER_KEY);
  } catch {
    // Ignore
  }
}

/** Last successful cloud upload time on this browser (not the live sim clock). */
export function getLocalCloudPushedAt(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(CLOUD_PUSHED_AT_KEY);
    const value = raw ? Number(raw) : 0;
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function markLocalCloudPushed(userId: string, pushedAt = Date.now()): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLOUD_PUSHED_AT_KEY, String(pushedAt));
    window.localStorage.setItem(CLOUD_OWNER_KEY, userId);
  } catch {
    // Ignore
  }
}

export function getLocalCloudOwnerId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(CLOUD_OWNER_KEY);
  } catch {
    return null;
  }
}

export async function fetchNeighborDirectory(): Promise<NeighborFarmSummary[]> {
  try {
    const res = await fetch("/api/farms", { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) return [];
    const data = (await res.json()) as { farms?: NeighborFarmSummary[] };
    return Array.isArray(data.farms) ? data.farms : [];
  } catch {
    return [];
  }
}

export async function publishFarmSnapshot(
  state: FarmState
): Promise<{ ok: boolean; id?: string; shareUrl?: string; ownerName?: string; error?: string }> {
  try {
    const res = await fetch("/api/farms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ farm: state }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      id?: string;
      ownerName?: string;
      error?: string;
    };
    if (res.status === 401) {
      return { ok: false, error: data.error ?? "Sign in with Google to share your farm." };
    }
    if (!res.ok || !data.id) {
      return { ok: false, error: data.error ?? "Could not publish farm." };
    }
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return {
      ok: true,
      id: data.id,
      ownerName: data.ownerName,
      shareUrl: `${origin}/?visit=${encodeURIComponent(data.id)}`,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

export async function fetchRemoteFarm(farmId: string): Promise<FarmState | null> {
  try {
    const res = await fetch(`/api/farms/${encodeURIComponent(farmId)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { farm?: FarmState };
    return data.farm ?? null;
  } catch {
    return null;
  }
}

export async function submitVisitorInteraction(
  farmId: string,
  payload: { visitorName: string; message?: string; helpedWaterCount?: number }
): Promise<boolean> {
  try {
    const res = await fetch(`/api/farms/${encodeURIComponent(farmId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchCloudFarm(): Promise<{
  ok: boolean;
  farm: FarmState | null;
  updatedAt: number | null;
  error?: string;
}> {
  try {
    const res = await fetch("/api/farms/cloud", { cache: "no-store", credentials: "same-origin" });
    const data = (await res.json()) as {
      ok?: boolean;
      farm?: FarmState | null;
      updatedAt?: number | null;
      error?: string;
    };
    if (res.status === 401) {
      return { ok: false, farm: null, updatedAt: null, error: data.error ?? "Not signed in." };
    }
    if (!res.ok) {
      return { ok: false, farm: null, updatedAt: null, error: data.error ?? "Could not load cloud farm." };
    }
    return {
      ok: true,
      farm: data.farm ?? null,
      updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : null,
    };
  } catch (err) {
    return {
      ok: false,
      farm: null,
      updatedAt: null,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

export async function pushCloudFarm(
  state: FarmState,
  options?: { ownerUserId?: string }
): Promise<{ ok: boolean; id?: string; updatedAt?: number; ownerName?: string; error?: string }> {
  try {
    const res = await fetch("/api/farms/cloud", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ farm: state }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      id?: string;
      updatedAt?: number;
      ownerName?: string;
      error?: string;
    };
    if (res.status === 401) {
      return { ok: false, error: data.error ?? "Sign in with Google to use cloud save." };
    }
    if (!res.ok) {
      return { ok: false, error: data.error ?? "Could not save cloud farm." };
    }
    if (options?.ownerUserId) {
      markLocalCloudPushed(options.ownerUserId, typeof data.updatedAt === "number" ? data.updatedAt : Date.now());
    }
    return {
      ok: true,
      id: data.id,
      updatedAt: data.updatedAt,
      ownerName: data.ownerName,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}
