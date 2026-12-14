import { get, put } from "@vercel/blob";

export interface SupporterRecord {
  userId: string;
  tippedAt: number;
  lastSessionId?: string;
  amountCents?: number;
}

const SUPPORTER_PREFIX = "supporters/";

const globalSupporters = globalThis as unknown as {
  __hearthMeadowSupporters?: Map<string, SupporterRecord>;
};

function memoryMap(): Map<string, SupporterRecord> {
  if (!globalSupporters.__hearthMeadowSupporters) {
    globalSupporters.__hearthMeadowSupporters = new Map();
  }
  return globalSupporters.__hearthMeadowSupporters;
}

function blobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.VERCEL);
}

function supporterPath(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "unknown";
  return `${SUPPORTER_PREFIX}${safe}.json`;
}

/** Check whether a Google-linked account has already tipped. */
export async function hasAccountTipped(userId: string): Promise<boolean> {
  if (!userId) return false;
  if (memoryMap().has(userId)) return true;
  if (!blobConfigured()) return false;
  try {
    const result = await get(supporterPath(userId), { access: "private", useCache: false });
    if (!result || result.statusCode !== 200) return false;
    const text = await new Response(result.stream).text();
    const parsed = JSON.parse(text) as Partial<SupporterRecord>;
    if (typeof parsed?.tippedAt === "number" && parsed.tippedAt > 0) {
      memoryMap().set(userId, {
        userId,
        tippedAt: parsed.tippedAt,
        lastSessionId: parsed.lastSessionId,
        amountCents: parsed.amountCents,
      });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Record that a Google-linked account has tipped so we never prompt them for tips again. */
export async function markAccountTipped(
  userId: string,
  meta?: { sessionId?: string; amountCents?: number; tippedAt?: number }
): Promise<SupporterRecord> {
  const record: SupporterRecord = {
    userId,
    tippedAt: meta?.tippedAt ?? Date.now(),
    ...(meta?.sessionId ? { lastSessionId: meta.sessionId } : {}),
    ...(typeof meta?.amountCents === "number" ? { amountCents: meta.amountCents } : {}),
  };
  memoryMap().set(userId, record);

  if (blobConfigured()) {
    await put(supporterPath(userId), JSON.stringify(record), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 0,
    });
  }

  return record;
}
