import { get, list, put } from "@vercel/blob";
import { buildCuratedNeighborFarm, getCuratedNeighborSummaries } from "./neighbors";
import type { FarmState, GuestbookEntry, NeighborFarmSummary } from "./types";

interface StoredFarmRecord {
  farm: FarmState;
  updatedAt: number;
  /** Google account subject that published this meadow */
  ownerUserId?: string;
}

const SHARED_PREFIX = "shared-farms/";
const MAX_DIRECTORY = 48;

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

function blobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.VERCEL);
}

function sharedFarmPath(farmId: string): string {
  const safe = farmId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "farm";
  return `${SHARED_PREFIX}${safe}.json`;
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

function parseStoredRecord(raw: string): StoredFarmRecord | null {
  try {
    const parsed = JSON.parse(raw) as StoredFarmRecord;
    if (!parsed?.farm || !Array.isArray(parsed.farm.tiles) || parsed.farm.tiles.length === 0) return null;
    return {
      farm: parsed.farm,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      ownerUserId: parsed.ownerUserId,
    };
  } catch {
    return null;
  }
}

function isPlayerPublished(record: StoredFarmRecord): boolean {
  // Directory only lists Google-linked player meadows, not sample guestbook drafts.
  if (record.ownerUserId) return true;
  if (record.farm.id.startsWith("neighbor-")) return false;
  return Boolean(record.farm.ownerName?.trim());
}

async function loadBlobFarm(farmId: string): Promise<StoredFarmRecord | null> {
  if (!blobConfigured()) return null;
  try {
    const result = await get(sharedFarmPath(farmId), { access: "private", useCache: false });
    if (!result || result.statusCode !== 200) return null;
    const text = await new Response(result.stream).text();
    return parseStoredRecord(text);
  } catch {
    return null;
  }
}

async function saveBlobFarm(record: StoredFarmRecord): Promise<void> {
  if (!blobConfigured()) return;
  await put(sharedFarmPath(record.farm.id), JSON.stringify(record), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  });
}

export async function listNeighborFarms(options?: {
  /** Hide the caller's own meadow from the neighbor directory. */
  excludeFarmIds?: string[];
  excludeOwnerUserIds?: string[];
}): Promise<NeighborFarmSummary[]> {
  const excludeFarmIds = new Set((options?.excludeFarmIds ?? []).filter(Boolean));
  const excludeOwnerUserIds = new Set((options?.excludeOwnerUserIds ?? []).filter(Boolean));
  const community: NeighborFarmSummary[] = [];
  const seen = new Set<string>();

  const push = (summary: NeighborFarmSummary, ownerUserId?: string) => {
    if (seen.has(summary.id)) return;
    if (excludeFarmIds.has(summary.id)) return;
    if (ownerUserId && excludeOwnerUserIds.has(ownerUserId)) return;
    seen.add(summary.id);
    community.push(summary);
  };

  if (blobConfigured()) {
    try {
      let cursor: string | undefined;
      do {
        const page = await list({
          prefix: SHARED_PREFIX,
          cursor,
          limit: 100,
        });
        for (const blob of page.blobs) {
          if (!blob.pathname.endsWith(".json")) continue;
          try {
            const result = await get(blob.pathname, { access: "private", useCache: false });
            if (!result || result.statusCode !== 200) continue;
            const text = await new Response(result.stream).text();
            const parsed = parseStoredRecord(text);
            if (!parsed || !isPlayerPublished(parsed)) continue;
            push(summarizeFarm(parsed.farm, parsed.updatedAt), parsed.ownerUserId);
            if (community.length >= MAX_DIRECTORY) break;
          } catch {
            // Skip unreadable blobs
          }
        }
        if (community.length >= MAX_DIRECTORY) break;
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
    } catch {
      // Fall through to KV / memory
    }
  }

  const cfg = getKvConfig();
  if (cfg) {
    try {
      const ids = (await kvCommand(["SMEMBERS", "hearth:farms:index"])) as string[] | null;
      if (Array.isArray(ids)) {
        for (const id of ids.slice(0, MAX_DIRECTORY)) {
          const raw = (await kvCommand(["GET", `hearth:farm:${id}`])) as string | null;
          if (!raw) continue;
          const parsed = parseStoredRecord(raw);
          if (parsed?.farm) push(summarizeFarm(parsed.farm, parsed.updatedAt), parsed.ownerUserId);
        }
      }
    } catch {
      // Fall through to memory
    }
  }

  for (const [, rec] of getMemoryMap()) {
    if (!isPlayerPublished(rec) && !rec.farm.id.startsWith("neighbor-")) {
      // Keep non-sample memory farms (legacy publishes without ownerUserId).
      push(summarizeFarm(rec.farm, rec.updatedAt), rec.ownerUserId);
      continue;
    }
    if (isPlayerPublished(rec)) push(summarizeFarm(rec.farm, rec.updatedAt), rec.ownerUserId);
  }

  community.sort((a, b) => b.updatedAt - a.updatedAt);

  // Real player meadows take the directory; curated samples only fill an empty lane.
  if (community.length > 0) return community.slice(0, MAX_DIRECTORY);
  return getCuratedNeighborSummaries().filter((farm) => !excludeFarmIds.has(farm.id));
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

  try {
    await saveBlobFarm(record);
  } catch {
    // Memory / KV still hold the snapshot for this instance
  }

  const cfg = getKvConfig();
  if (cfg) {
    try {
      await kvCommand(["SET", `hearth:farm:${safeId}`, JSON.stringify(record)]);
      await kvCommand(["SADD", "hearth:farms:index", safeId]);
      if (options?.ownerUserId) {
        await kvCommand(["SET", `hearth:user:${options.ownerUserId}:farm`, safeId]);
      }
    } catch {
      // Memory / Blob already updated
    }
  }

  return safeId;
}

export async function loadSharedFarm(farmId: string): Promise<FarmState | null> {
  const curated = buildCuratedNeighborFarm(farmId);
  if (curated) {
    // Prefer a published real snapshot when one exists under the same id
    const blobOverride = await loadBlobFarm(farmId);
    if (blobOverride?.farm) return blobOverride.farm;
    const mem = getMemoryMap().get(farmId);
    if (mem?.farm?.guestbook?.length) {
      curated.guestbook = mem.farm.guestbook;
    }
    return curated;
  }

  const mem = getMemoryMap().get(farmId);
  if (mem) return mem.farm;

  const blob = await loadBlobFarm(farmId);
  if (blob?.farm) {
    getMemoryMap().set(farmId, blob);
    return blob.farm;
  }

  const cfg = getKvConfig();
  if (cfg) {
    try {
      const raw = (await kvCommand(["GET", `hearth:farm:${farmId}`])) as string | null;
      if (raw) {
        const parsed = parseStoredRecord(raw);
        if (parsed?.farm) {
          getMemoryMap().set(farmId, parsed);
          return parsed.farm;
        }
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
  const existing =
    getMemoryMap().get(farmId) ??
    (await loadBlobFarm(farmId)) ??
    null;
  const farm = existing?.farm ?? (await loadSharedFarm(farmId));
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
  await saveSharedFarm(farm, {
    ownerUserId: existing?.ownerUserId,
    preferredId: farm.id,
  });
  return true;
}
