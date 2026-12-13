"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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

  const refresh = useCallback(async () => {
    try {
      const list = await getAllSavedVocab();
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
      if (savedIds.has(vocab.id)) {
        await deleteSavedVocab(vocab.id);
        setItems((prev) => prev.filter((i) => i.id !== vocab.id));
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
      setItems((prev) => [newItem, ...prev.filter((i) => i.id !== newItem.id)]);
      return true;
    },
    [savedIds]
  );

  const removeSaved = useCallback(async (id: string) => {
    await deleteSavedVocab(id);
    setItems((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const recordReviewResult = useCallback(
    async (id: string, knewIt: boolean) => {
      const target = items.find((i) => i.id === id);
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
      setItems((prev) =>
        prev.map((i) => (i.id === id ? { ...i, reviewStats: nextStats } : i))
      );
    },
    [items]
  );

  return {
    items,
    loaded,
    savedIds,
    toggleSave,
    removeSaved,
    recordReviewResult,
    refresh,
  };
}
