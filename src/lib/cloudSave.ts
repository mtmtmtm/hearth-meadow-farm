import { get, put } from "@vercel/blob";
import { farmIdFromGoogleSub } from "@/lib/farmId";
import type { FarmState } from "@/lib/types";

export interface CloudFarmRecord {
  farm: FarmState;
  updatedAt: number;
  ownerUserId: string;
}

function cloudPath(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "unknown";
  return `cloud-saves/${safe}.json`;
}

function blobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.VERCEL);
}

/** Load the Google-linked cloud farm for this account, if any. */
export async function loadCloudFarm(userId: string): Promise<CloudFarmRecord | null> {
  if (!userId || !blobConfigured()) return null;
  try {
    const result = await get(cloudPath(userId), { access: "private", useCache: false });
    if (!result || result.statusCode !== 200) return null;
    const text = await new Response(result.stream).text();
    const parsed = JSON.parse(text) as CloudFarmRecord;
    if (!parsed?.farm || !Array.isArray(parsed.farm.tiles) || parsed.farm.tiles.length === 0) return null;
    return {
      farm: parsed.farm,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      ownerUserId: parsed.ownerUserId || userId,
    };
  } catch {
    return null;
  }
}

/** Persist the player's home farm under their Google account. */
export async function saveCloudFarm(
  userId: string,
  farm: FarmState,
  options?: { ownerName?: string }
): Promise<CloudFarmRecord> {
  const preferredId = farmIdFromGoogleSub(userId);
  const nextFarm: FarmState = {
    ...farm,
    id: preferredId,
    ownerName: options?.ownerName?.trim() || farm.ownerName,
  };
  const record: CloudFarmRecord = {
    farm: nextFarm,
    updatedAt: Date.now(),
    ownerUserId: userId,
  };

  if (!blobConfigured()) {
    throw new Error("Cloud storage is not configured on this deploy.");
  }

  await put(cloudPath(userId), JSON.stringify(record), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  });

  return record;
}

/** Pick whichever save is newer; prefer cloud when timestamps are equal. */
export function preferCloudOrLocal(
  local: FarmState | null,
  cloud: CloudFarmRecord | null
): { farm: FarmState | null; source: "cloud" | "local" | "none"; cloudUpdatedAt?: number } {
  if (!local && !cloud) return { farm: null, source: "none" };
  if (!local && cloud) return { farm: cloud.farm, source: "cloud", cloudUpdatedAt: cloud.updatedAt };
  if (local && !cloud) return { farm: local, source: "local" };
  const localAt = Math.max(local!.lastSimulatedAt || 0, 0);
  const cloudAt = cloud!.updatedAt || 0;
  if (cloudAt >= localAt) {
    return { farm: cloud!.farm, source: "cloud", cloudUpdatedAt: cloudAt };
  }
  return { farm: local!, source: "local", cloudUpdatedAt: cloudAt };
}
