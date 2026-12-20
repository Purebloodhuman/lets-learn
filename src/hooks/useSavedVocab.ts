"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteSavedVocab,
  getAllSavedVocab,
  putSavedVocab,
  updateSavedVocabStats,
} from "@/lib/db";
import type { SavedVocabItem, SourceLanguage, VocabEntry } from "@/lib/types";

export function useSavedVocab() {
  const [items, setItems] = useState<SavedVocabItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const itemsRef = useRef<SavedVocabItem[]>([]);

  const syncItems = useCallback((updater: (prev: SavedVocabItem[]) => SavedVocabItem[]) => {
    setItems((prev) => {
      const next = updater(prev);
      itemsRef.current = next;
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = await getAllSavedVocab();
      itemsRef.current = list;
      setItems(list);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const savedIds = useMemo(() => new Set(items.map((i) => i.id)), [items]);

  const toggleSave = useCallback(
    async (
      vocab: VocabEntry,
      meta: {
        sourceLang: SourceLanguage;
        videoTitle: string;
        sourceSubtitleLine: string;
      }
    ) => {
      if (itemsRef.current.some((i) => i.id === vocab.id)) {
        await deleteSavedVocab(vocab.id);
        syncItems((prev) => prev.filter((i) => i.id !== vocab.id));
        return false;
      }

      const newItem: SavedVocabItem = {
        ...vocab,
        sourceLang: meta.sourceLang,
        videoTitle: meta.videoTitle,
        sourceSubtitleLine: meta.sourceSubtitleLine,
        savedAt: Date.now(),
        reviewStats: {
          seenCount: 0,
          correctCount: 0,
          mastery: "new",
        },
      };
      await putSavedVocab(newItem);
      syncItems((prev) => [newItem, ...prev.filter((i) => i.id !== newItem.id)]);
      return true;
    },
    [syncItems]
  );

  const removeSaved = useCallback(
    async (id: string) => {
      await deleteSavedVocab(id);
      syncItems((prev) => prev.filter((i) => i.id !== id));
    },
    [syncItems]
  );

  const restoreSaved = useCallback(
    async (item: SavedVocabItem) => {
      await putSavedVocab(item);
      syncItems((prev) => [item, ...prev.filter((i) => i.id !== item.id)]);
    },
    [syncItems]
  );

  const recordReviewResult = useCallback(
    async (id: string, knewIt: boolean) => {
      const target = itemsRef.current.find((i) => i.id === id);
      if (!target) return;

      const seenCount = target.reviewStats.seenCount + 1;
      const correctCount = target.reviewStats.correctCount + (knewIt ? 1 : 0);
      const mastery: "new" | "learning" | "known" =
        knewIt && correctCount >= 2 ? "known" : "learning";

      const nextStats = {
        seenCount,
        correctCount,
        mastery,
        lastReviewedAt: Date.now(),
      };

      await updateSavedVocabStats(id, nextStats);
      syncItems((prev) =>
        prev.map((i) => (i.id === id ? { ...i, reviewStats: nextStats } : i))
      );
    },
    [syncItems]
  );

  return {
    items,
    loaded,
    savedIds,
    toggleSave,
    removeSaved,
    restoreSaved,
    recordReviewResult,
    refresh,
  };
}
