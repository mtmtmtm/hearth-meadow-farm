import { get, put } from "@vercel/blob";
import { farmIdFromGoogleSub } from "@/lib/farmId";
import { loadSharedFarm } from "@/lib/farmStore";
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

/** Rough progress score so we can recover a richer shared snapshot after a bad overwrite. */
export function farmProgressScore(farm: FarmState): number {
  const crops = farm.tiles.filter((tile) => tile.crop !== null).length;
  const animals = farm.animals?.length ?? 0;
  const coins = Math.max(0, farm.coins ?? 0);
  const parcels = farm.unlockedParcels?.length ?? 0;
  const guestbook = farm.guestbook?.length ?? 0;
  return crops * 12 + animals * 25 + parcels * 40 + guestbook * 5 + Math.min(coins, 50_000) * 0.01;
}

function isUsableFarm(farm: FarmState | null | undefined): farm is FarmState {
  return Boolean(farm && Array.isArray(farm.tiles) && farm.tiles.length > 0);
}

/** Load the Google-linked cloud farm for this account, if any. */
export async function loadCloudFarm(userId: string): Promise<CloudFarmRecord | null> {
  if (!userId || !blobConfigured()) return null;

  let blobRecord: CloudFarmRecord | null = null;
  try {
    const result = await get(cloudPath(userId), { access: "private", useCache: false });
    if (result && result.statusCode === 200) {
      const text = await new Response(result.stream).text();
      const parsed = JSON.parse(text) as CloudFarmRecord;
      if (isUsableFarm(parsed?.farm)) {
        blobRecord = {
          farm: parsed.farm,
          updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
          ownerUserId: parsed.ownerUserId || userId,
        };
      }
    }
  } catch {
    blobRecord = null;
  }

  // Neighbor/public snapshot is a durable fallback when private cloud-save is missing
  // or was accidentally overwritten by a fresh local starter on another device.
  let sharedRecord: CloudFarmRecord | null = null;
  try {
    const shared = await loadSharedFarm(farmIdFromGoogleSub(userId));
    if (isUsableFarm(shared)) {
      sharedRecord = {
        farm: shared,
        updatedAt: Math.max(shared.lastSimulatedAt || 0, shared.createdAt || 0, Date.now() - 1),
        ownerUserId: userId,
      };
    }
  } catch {
    sharedRecord = null;
  }

  if (blobRecord && sharedRecord) {
    const blobScore = farmProgressScore(blobRecord.farm);
    const sharedScore = farmProgressScore(sharedRecord.farm);
    // Prefer the richer meadow when the private save looks wiped/starter-like.
    if (sharedScore > blobScore * 1.35 + 20) return sharedRecord;
    return blobRecord;
  }

  return blobRecord ?? sharedRecord;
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

/**
 * Decide whether to restore cloud over this device's local save.
 * Never use live lastSimulatedAt alone — a ticking new device always looks "newer".
 */
export function shouldRestoreCloudFarm(options: {
  local: FarmState;
  cloud: CloudFarmRecord;
  userId: string;
  localCloudPushedAt?: number | null;
}): boolean {
  const { local, cloud, userId } = options;
  const expectedId = farmIdFromGoogleSub(userId);
  const localLinked = local.id === expectedId || local.id === cloud.farm.id;
  if (!localLinked) return true;

  const localPushAt = Math.max(0, options.localCloudPushedAt ?? 0);
  if (cloud.updatedAt > localPushAt + 1_000) return true;

  // Same linked farm with no push marker yet: take the richer snapshot.
  if (localPushAt <= 0 && farmProgressScore(cloud.farm) >= farmProgressScore(local)) return true;
  return false;
}

/** Pick whichever save is newer; prefer cloud when timestamps are equal. */
export function preferCloudOrLocal(
  local: FarmState | null,
  cloud: CloudFarmRecord | null,
  options?: { userId?: string; localCloudPushedAt?: number | null }
): { farm: FarmState | null; source: "cloud" | "local" | "none"; cloudUpdatedAt?: number } {
  if (!local && !cloud) return { farm: null, source: "none" };
  if (!local && cloud) return { farm: cloud.farm, source: "cloud", cloudUpdatedAt: cloud.updatedAt };
  if (local && !cloud) return { farm: local, source: "local" };
  if (
    options?.userId &&
    shouldRestoreCloudFarm({
      local: local!,
      cloud: cloud!,
      userId: options.userId,
      localCloudPushedAt: options.localCloudPushedAt,
    })
  ) {
    return { farm: cloud!.farm, source: "cloud", cloudUpdatedAt: cloud!.updatedAt };
  }
  return { farm: local!, source: "local", cloudUpdatedAt: cloud!.updatedAt };
}
