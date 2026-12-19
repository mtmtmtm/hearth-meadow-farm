import { get, put } from "@vercel/blob";

export interface CoopEnvelope<T> {
  rev: number;
  updatedAt: number;
  data: T;
}

export interface CoopStorageAdapter {
  readonly mode: "blob" | "memory";
  read<T>(key: string): Promise<CoopEnvelope<T> | null>;
  write<T>(key: string, envelope: CoopEnvelope<T>): Promise<void>;
  /** Serialized atomic read-modify-write on a shard key. */
  mutate<T, R>(
    key: string,
    defaultData: () => T,
    updater: (data: T) => R | Promise<R>
  ): Promise<{ result: R; envelope: CoopEnvelope<T> }>;
}

const COOP_PREFIX = "coop-v1/";

function sanitizeKey(key: string): string {
  const safe = key.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "shard";
  return `${COOP_PREFIX}${safe}.json`;
}

function isTestOrMemoryOnly(): boolean {
  return (
    process.env.NODE_ENV === "test" ||
    process.env.HEARTH_COOP_MEMORY_ONLY === "1" ||
    process.env.COOP_STORE_MODE === "memory"
  );
}

function isBlobConfigured(): boolean {
  if (isTestOrMemoryOnly()) return false;
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.VERCEL);
}

class KeyMutex {
  private tails = new Map<string, Promise<void>>();

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => next);
    this.tails.set(key, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === tail) {
        this.tails.delete(key);
      }
    }
  }
}

/**
 * Pure in-memory storage adapter for automated tests & local offline dev.
 * Never performs any network or Vercel Blob I/O.
 */
export function createMemoryCoopStore(): CoopStorageAdapter {
  const map = new Map<string, string>();
  const mutex = new KeyMutex();

  const adapter: CoopStorageAdapter = {
    mode: "memory",
    async read<T>(key: string): Promise<CoopEnvelope<T> | null> {
      const raw = map.get(sanitizeKey(key));
      if (!raw) return null;
      try {
        return JSON.parse(raw) as CoopEnvelope<T>;
      } catch {
        return null;
      }
    },
    async write<T>(key: string, envelope: CoopEnvelope<T>): Promise<void> {
      map.set(sanitizeKey(key), JSON.stringify(envelope));
    },
    async mutate<T, R>(
      key: string,
      defaultData: () => T,
      updater: (data: T) => R | Promise<R>
    ): Promise<{ result: R; envelope: CoopEnvelope<T> }> {
      return mutex.run(sanitizeKey(key), async () => {
        const existing = await adapter.read<T>(key);
        // Deep-clone on read so aborted mutations never corrupt stored state
        const working: T = existing ? (JSON.parse(JSON.stringify(existing.data)) as T) : defaultData();
        const result = await updater(working);
        const envelope: CoopEnvelope<T> = {
          rev: (existing?.rev ?? 0) + 1,
          updatedAt: Date.now(),
          data: working,
        };
        await adapter.write(key, envelope);
        return { result, envelope };
      });
    },
  };
  return adapter;
}

/** A process-local lock cannot serialize purchases handled by separate functions.
 * Read private blobs uncached and condition each write on the version we read.
 * Never treat an unavailable or corrupt ledger as a fresh market.
 */
export function createBlobCoopStore(blob = { get, put }): CoopStorageAdapter {
  async function load<T>(key: string) {
    const result = await blob.get(sanitizeKey(key), { access: "private", useCache: false });
    if (!result) return null;
    if (result.statusCode !== 200 || !result.blob.etag) throw new Error("Could not read the market version.");
    const envelope = await new Response(result.stream).json() as CoopEnvelope<T>;
    if (!Number.isSafeInteger(envelope?.rev) || envelope.rev < 1 || envelope.data == null) {
      throw new Error("Invalid market record.");
    }
    return { envelope, etag: result.blob.etag };
  }

  async function save<T>(key: string, envelope: CoopEnvelope<T>, etag?: string) {
    await blob.put(sanitizeKey(key), JSON.stringify(envelope), {
      access: "private",
      addRandomSuffix: false,
      ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
      contentType: "application/json",
      cacheControlMaxAge: 0,
    });
  }

  return {
    mode: "blob",
    async read<T>(key: string) {
      return (await load<T>(key))?.envelope ?? null;
    },
    async write<T>(key: string, envelope: CoopEnvelope<T>) {
      const current = await load<T>(key);
      if (envelope.rev !== (current?.envelope.rev ?? 0) + 1) throw new Error("Market has changed. Refresh and try again.");
      await save(key, envelope, current?.etag);
    },
    async mutate<T, R>(key: string, defaultData: () => T, updater: (data: T) => R | Promise<R>) {
      const current = await load<T>(key);
      const data = current?.envelope.data ?? defaultData();
      const result = await updater(data);
      const envelope = { rev: (current?.envelope.rev ?? 0) + 1, updatedAt: Date.now(), data };
      // Surface a conflict instead of re-running an updater with possible side effects.
      await save(key, envelope, current?.etag);
      return { result, envelope };
    },
  };
}

const defaultStore = isBlobConfigured() ? createBlobCoopStore() : createMemoryCoopStore();

export function getDefaultCoopStore(): CoopStorageAdapter {
  return defaultStore;
}
