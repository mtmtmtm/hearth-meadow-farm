import type { FarmState, NeighborFarmSummary } from "./types";

const STORAGE_KEY = "hearth_meadow_farm_v1";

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
  } catch {
    // Ignore
  }
}

export async function fetchNeighborDirectory(): Promise<NeighborFarmSummary[]> {
  try {
    const res = await fetch("/api/farms", { cache: "no-store" });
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
  state: FarmState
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
