import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { CachedAnalysis, ReviewStats, SavedVocabItem } from "./types";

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
}

const DB_NAME = "lets-learn-db";
const DB_VERSION = 1;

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
}): string {
  return `${params.srtHash}::${params.sourceLang}::${params.cefrLevel}::${params.modelName.trim()}`;
}

export async function getCachedAnalysis(cacheKey: string): Promise<CachedAnalysis | undefined> {
  const db = await getDb();
  return db.get("analyses", cacheKey);
}

export async function saveCachedAnalysis(analysis: CachedAnalysis): Promise<void> {
  const db = await getDb();
  await db.put("analyses", { ...analysis, updatedAt: Date.now() });
}

export async function listRecentAnalyses(limit = 8): Promise<CachedAnalysis[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("analyses", "by-updated");
  return all.reverse().slice(0, limit);
}

export async function deleteCachedAnalysis(cacheKey: string): Promise<void> {
  const db = await getDb();
  await db.delete("analyses", cacheKey);
}

export async function getAllSavedVocab(): Promise<SavedVocabItem[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("savedVocab", "by-saved");
  return all.reverse();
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
