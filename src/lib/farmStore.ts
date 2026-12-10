import { buildCuratedNeighborFarm, getCuratedNeighborSummaries } from "./neighbors";
import type { FarmState, GuestbookEntry, NeighborFarmSummary } from "./types";

interface StoredFarmRecord {
  farm: FarmState;
  updatedAt: number;
  /** Google account subject that published this meadow */
  ownerUserId?: string;
}

// In-memory fallback store (persists across requests in a single Node/serverless instance)
const globalStore = globalThis as unknown as {
  __hearthMeadowFarms?: Map<string, StoredFarmRecord>;
};

function getMemoryMap(): Map<string, StoredFarmRecord> {
  if (!globalStore.__hearthMeadowFarms) {
    globalStore.__hearthMeadowFarms = new Map();
  }
  return globalStore.__hearthMeadowFarms;
}

function getKvConfig(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url, token };
}

async function kvCommand(args: string[]): Promise<unknown> {
  const cfg = getKvConfig();
  if (!cfg) return null;
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { result?: unknown };
  return json.result ?? null;
}

function summarizeFarm(farm: FarmState, updatedAt: number): NeighborFarmSummary {
  const cropCount = farm.tiles.filter((t) => t.crop !== null).length;
  return {
    id: farm.id,
    name: farm.name,
    ownerName: farm.ownerName,
    tagline: `${cropCount} crops · ${farm.animals.length} animals · ${farm.unlockedParcels.length} parcels`,
    isCurated: false,
    cropCount,
    animalCount: farm.animals.length,
    unlockedParcelCount: farm.unlockedParcels.length,
    weather: farm.clock.weather,
    updatedAt,
  };
}

export async function listNeighborFarms(): Promise<NeighborFarmSummary[]> {
  const curated = getCuratedNeighborSummaries();
  const community: NeighborFarmSummary[] = [];

  const cfg = getKvConfig();
  if (cfg) {
    try {
      const ids = (await kvCommand(["SMEMBERS", "hearth:farms:index"])) as string[] | null;
      if (Array.isArray(ids)) {
        for (const id of ids.slice(0, 24)) {
          const raw = (await kvCommand(["GET", `hearth:farm:${id}`])) as string | null;
          if (!raw) continue;
          const parsed = JSON.parse(raw) as StoredFarmRecord;
          if (parsed?.farm) {
            community.push(summarizeFarm(parsed.farm, parsed.updatedAt));
          }
        }
      }
    } catch {
      // Fall back to memory map
    }
  }

  for (const [, rec] of getMemoryMap()) {
    if (!community.some((c) => c.id === rec.farm.id)) {
      community.push(summarizeFarm(rec.farm, rec.updatedAt));
    }
  }

  community.sort((a, b) => b.updatedAt - a.updatedAt);
  return [...community, ...curated];
}

export async function saveSharedFarm(
  farm: FarmState,
  options?: { ownerUserId?: string; preferredId?: string }
): Promise<string> {
  const preferred = options?.preferredId?.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  const safeId =
    preferred || farm.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || `farm-${Date.now()}`;
  const record: StoredFarmRecord = {
    farm: { ...farm, id: safeId },
    updatedAt: Date.now(),
    ownerUserId: options?.ownerUserId,
  };

  getMemoryMap().set(safeId, record);

  const cfg = getKvConfig();
  if (cfg) {
    try {
      await kvCommand(["SET", `hearth:farm:${safeId}`, JSON.stringify(record)]);
      await kvCommand(["SADD", "hearth:farms:index", safeId]);
      if (options?.ownerUserId) {
        await kvCommand(["SET", `hearth:user:${options.ownerUserId}:farm`, safeId]);
      }
    } catch {
      // Memory fallback already updated
    }
  }

  return safeId;
}

export async function loadSharedFarm(farmId: string): Promise<FarmState | null> {
  const curated = buildCuratedNeighborFarm(farmId);
  if (curated) {
    // Merge any guestbook notes left in memory for curated farms
    const mem = getMemoryMap().get(farmId);
    if (mem?.farm?.guestbook?.length) {
      curated.guestbook = mem.farm.guestbook;
    }
    return curated;
  }

  const mem = getMemoryMap().get(farmId);
  if (mem) return mem.farm;

  const cfg = getKvConfig();
  if (cfg) {
    try {
      const raw = (await kvCommand(["GET", `hearth:farm:${farmId}`])) as string | null;
      if (raw) {
        const parsed = JSON.parse(raw) as StoredFarmRecord;
        if (parsed?.farm) return parsed.farm;
      }
    } catch {
      // Ignore
    }
  }

  return null;
}

export async function recordVisitorHelp(
  farmId: string,
  entry: Omit<GuestbookEntry, "id" | "timestamp">
): Promise<boolean> {
  const farm = await loadSharedFarm(farmId);
  if (!farm) return false;

  const newEntry: GuestbookEntry = {
    id: `gb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    visitorName: entry.visitorName.slice(0, 32) || "Friendly Neighbor",
    message: entry.message.slice(0, 160),
    helpedWaterCount: Math.max(0, Math.min(99, entry.helpedWaterCount || 0)),
    timestamp: Date.now(),
  };

  farm.guestbook = [newEntry, ...(farm.guestbook ?? [])].slice(0, 20);
  farm.stats.visitorsHelped = (farm.stats.visitorsHelped ?? 0) + 1;
  await saveSharedFarm(farm);
  return true;
}
