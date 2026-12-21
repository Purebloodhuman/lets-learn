import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  sanitizeVocabEntry,
  stripHtmlTags,
  type CachedAnalysis,
  type ReviewStats,
  type SavedVocabItem,
} from "./types";

function sanitizeTranslationRecord(
  record?: Record<number, string>
): Record<number, string> | undefined {
  if (!record) return undefined;
  const cleaned: Record<number, string> = {};
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === "string") {
      cleaned[Number(k)] = stripHtmlTags(v);
    }
  }
  return cleaned;
}

function sanitizeCachedAnalysis(analysis: CachedAnalysis): CachedAnalysis {
  return {
    ...analysis,
    translations: sanitizeTranslationRecord(analysis.translations) ?? {},
    burmeseTranslations: sanitizeTranslationRecord(analysis.burmeseTranslations),
    vocabulary: Array.isArray(analysis.vocabulary)
      ? analysis.vocabulary.map((v) => sanitizeVocabEntry(v))
      : [],
  };
}

interface StoredVideoBlob {
  cacheKey: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  size: number;
  savedAt: number;
}

interface LetsLearnDB extends DBSchema {
  analyses: {
    key: string;
    value: CachedAnalysis;
    indexes: { "by-updated": number };
  };
  savedVocab: {
    key: string;
    value: SavedVocabItem;
    indexes: { "by-saved": number; "by-lang": string };
  };
  videoBlobs: {
    key: string;
    value: StoredVideoBlob;
  };
}

const DB_NAME = "lets-learn-db";
const DB_VERSION = 2;
const MAX_LOCAL_VIDEO_CACHE_BYTES = 500 * 1024 * 1024; // 500 MB cap per cached local video

let dbPromise: Promise<IDBPDatabase<LetsLearnDB>> | null = null;

function getDb(): Promise<IDBPDatabase<LetsLearnDB>> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("IndexedDB is only available in the browser."));
  }
  if (!dbPromise) {
    dbPromise = openDB<LetsLearnDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("analyses")) {
          const store = db.createObjectStore("analyses", { keyPath: "cacheKey" });
          store.createIndex("by-updated", "updatedAt");
        }
        if (!db.objectStoreNames.contains("savedVocab")) {
          const vocabStore = db.createObjectStore("savedVocab", { keyPath: "id" });
          vocabStore.createIndex("by-saved", "savedAt");
          vocabStore.createIndex("by-lang", "sourceLang");
        }
        if (!db.objectStoreNames.contains("videoBlobs")) {
          db.createObjectStore("videoBlobs", { keyPath: "cacheKey" });
        }
      },
    });
  }
  return dbPromise;
}

export function buildCacheKey(params: {
  srtHash: string;
  sourceLang: string;
  cefrLevel: string;
  modelName: string;
  includeBurmese?: boolean;
}): string {
  const base = `${params.srtHash}::${params.sourceLang}::${params.cefrLevel}::${params.modelName.trim()}`;
  return params.includeBurmese ? `${base}::my` : base;
}

export async function getCachedAnalysis(cacheKey: string): Promise<CachedAnalysis | undefined> {
  const db = await getDb();
  const found = await db.get("analyses", cacheKey);
  return found ? sanitizeCachedAnalysis(found) : undefined;
}

export async function saveCachedAnalysis(analysis: CachedAnalysis): Promise<void> {
  const db = await getDb();
  let lastTimeMs = analysis.lastTimeMs;
  if (lastTimeMs === undefined) {
    const existing = await db.get("analyses", analysis.cacheKey);
    if (existing?.lastTimeMs !== undefined) {
      lastTimeMs = existing.lastTimeMs;
    }
  }
  await db.put("analyses", {
    ...analysis,
    lastTimeMs,
    updatedAt: Date.now(),
  });
}

export async function listRecentAnalyses(limit = 8): Promise<CachedAnalysis[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("analyses", "by-updated");
  return all.reverse().slice(0, limit).map(sanitizeCachedAnalysis);
}

export async function deleteCachedAnalysis(cacheKey: string): Promise<void> {
  const db = await getDb();
  await db.delete("analyses", cacheKey);
  await db.delete("videoBlobs", cacheKey).catch(() => {});
}

export async function saveCachedVideoBlob(
  cacheKey: string,
  file: File
): Promise<boolean> {
  if (file.size > MAX_LOCAL_VIDEO_CACHE_BYTES) {
    return false;
  }
  try {
    const db = await getDb();
    await db.put("videoBlobs", {
      cacheKey,
      blob: file,
      fileName: file.name,
      mimeType: file.type || "video/mp4",
      size: file.size,
      savedAt: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function getCachedVideoBlob(cacheKey: string): Promise<File | null> {
  try {
    const db = await getDb();
    const record = await db.get("videoBlobs", cacheKey);
    if (!record) return null;
    return new File([record.blob], record.fileName, {
      type: record.mimeType || "video/mp4",
      lastModified: record.savedAt,
    });
  } catch {
    return null;
  }
}

export async function updateCachedLastTime(
  cacheKey: string,
  lastTimeMs: number
): Promise<void> {
  try {
    const db = await getDb();
    const existing = await db.get("analyses", cacheKey);
    if (!existing) return;
    await db.put("analyses", {
      ...existing,
      lastTimeMs: Math.max(0, Math.floor(lastTimeMs)),
    });
  } catch {
    // Non-fatal
  }
}

export async function getAllSavedVocab(): Promise<SavedVocabItem[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("savedVocab", "by-saved");
  return all.reverse().map((item) => ({
    ...sanitizeVocabEntry(item),
    sourceSubtitleLine: stripHtmlTags(item.sourceSubtitleLine),
  }));
}

export async function putSavedVocab(item: SavedVocabItem): Promise<void> {
  const db = await getDb();
  await db.put("savedVocab", item);
}

export async function deleteSavedVocab(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("savedVocab", id);
}

export async function updateSavedVocabStats(
  id: string,
  stats: ReviewStats
): Promise<void> {
  const db = await getDb();
  const existing = await db.get("savedVocab", id);
  if (!existing) return;
  await db.put("savedVocab", {
    ...existing,
    reviewStats: stats,
  });
}
