"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildCacheKey,
  getCachedAnalysis,
  saveCachedAnalysis,
  saveCachedVideoBlob,
} from "@/lib/db";
import { ApiError, computeBackoffMs } from "@/lib/retry";
import { chunkCues, hashText } from "@/lib/srt";
import {
  normalizeLemmaKey,
  type CefrLevel,
  type ChunkAnalysisResult,
  type ChunkState,
  type SourceLanguage,
  type SubtitleCue,
  type VocabEntry,
} from "@/lib/types";

interface UseAnalysisQueueParams {
  srtText: string;
  cues: SubtitleCue[];
  videoTitle: string;
  sourceKind: "local" | "youtube";
  youtubeVideoId?: string;
  trackLabel?: string;
  localVideoFile?: File;
  sourceLang: SourceLanguage;
  cefrLevel: CefrLevel;
  apiKey: string;
  modelName: string;
  includeBurmese: boolean;
}

function mergeVocab(existing: VocabEntry[], incoming: VocabEntry[]): VocabEntry[] {
  const byLemma = new Map<string, VocabEntry>();

  const upsert = (item: VocabEntry) => {
    const key = normalizeLemmaKey(item.lemma || item.surfaceForm);
    if (!key) return;

    const prev = byLemma.get(key);
    const incomingForms =
      item.surfaceForms && item.surfaceForms.length > 0
        ? item.surfaceForms
        : [item.surfaceForm];

    if (prev) {
      const mergedCueIds = Array.from(new Set([...prev.cueIds, ...item.cueIds])).sort(
        (a, b) => a - b
      );
      const mergedForms = Array.from(
        new Set([...(prev.surfaceForms ?? [prev.surfaceForm]), ...incomingForms])
      );
      byLemma.set(key, {
        ...prev,
        cueIds: mergedCueIds,
        surfaceForms: mergedForms,
      });
    } else {
      byLemma.set(key, {
        ...item,
        cueIds: Array.from(new Set(item.cueIds)).sort((a, b) => a - b),
        surfaceForms: Array.from(new Set(incomingForms)),
      });
    }
  };

  for (const item of existing) upsert(item);
  for (const item of incoming) upsert(item);
  return Array.from(byLemma.values());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function useAnalysisQueue({
  srtText,
  cues,
  videoTitle,
  sourceKind,
  youtubeVideoId,
  trackLabel,
  localVideoFile,
  sourceLang,
  cefrLevel,
  apiKey,
  modelName,
  includeBurmese,
}: UseAnalysisQueueParams) {
  const [chunks, setChunks] = useState<ChunkState[]>([]);
  const [translations, setTranslations] = useState<Record<number, string>>({});
  const [burmeseTranslations, setBurmeseTranslations] = useState<Record<number, string>>({});
  const [vocabulary, setVocabulary] = useState<VocabEntry[]>([]);
  const [loadedFromCache, setLoadedFromCache] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [rateLimited, setRateLimited] = useState(false);
  const [activeCacheKey, setActiveCacheKey] = useState<string | null>(null);

  const cacheMetaRef = useRef<{ cacheKey: string; srtHash: string } | null>(null);
  const hasStoredVideoRef = useRef<boolean>(false);
  const translationsRef = useRef<Record<number, string>>({});
  const burmeseTranslationsRef = useRef<Record<number, string>>({});
  const vocabRef = useRef<VocabEntry[]>([]);
  const completedSetRef = useRef<Set<number>>(new Set());
  const totalChunksRef = useRef<number>(0);
  const runIdRef = useRef<number>(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const runningChunksRef = useRef<boolean>(false);
  const rateLimitedRef = useRef<boolean>(false);

  const persistCache = useCallback(async () => {
    const meta = cacheMetaRef.current;
    if (!meta) return;
    try {
      await saveCachedAnalysis({
        cacheKey: meta.cacheKey,
        srtHash: meta.srtHash,
        videoTitle,
        sourceKind,
        youtubeVideoId,
        trackLabel,
        hasStoredVideo: hasStoredVideoRef.current,
        srtText,
        cues,
        sourceLang,
        cefrLevel,
        modelName,
        includeBurmese,
        totalCues: cues.length,
        completedChunkIndices: Array.from(completedSetRef.current).sort((a, b) => a - b),
        totalChunks: totalChunksRef.current,
        translations: translationsRef.current,
        burmeseTranslations: burmeseTranslationsRef.current,
        vocabulary: vocabRef.current,
        updatedAt: Date.now(),
      });
    } catch {
      // Non-fatal IndexedDB persistence failure
    }
  }, [
    cefrLevel,
    cues,
    includeBurmese,
    modelName,
    sourceKind,
    sourceLang,
    srtText,
    trackLabel,
    videoTitle,
    youtubeVideoId,
  ]);

  const callAnalyzeChunkApi = useCallback(
    async (
      chunkCuesList: SubtitleCue[],
      signal: AbortSignal,
      onRetryAttempt?: (attempt: number) => void
    ): Promise<ChunkAnalysisResult> => {
      const maxAttempts = 4;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (signal.aborted) {
          throw new ApiError("Analysis aborted.", {
            status: 499,
            retryable: false,
            code: "ABORTED",
          });
        }

        let res: Response;
        try {
          res = await fetch("/api/analyze", {
            method: "POST",
            signal,
            headers: {
              "Content-Type": "application/json",
              "x-gemini-api-key": apiKey,
            },
            body: JSON.stringify({
              cues: chunkCuesList,
              sourceLang,
              cefrLevel,
              modelName,
              knownLemmas: vocabRef.current.map((v) => v.lemma),
              includeBurmese,
            }),
          });
        } catch (err) {
          if (signal.aborted) {
            throw new ApiError("Analysis aborted.", {
              status: 499,
              retryable: false,
              code: "ABORTED",
            });
          }
          if (attempt >= maxAttempts) {
            throw new ApiError(
              err instanceof Error ? err.message : "Network error while analyzing subtitles.",
              { status: 503, retryable: true, code: "NETWORK_ERROR" }
            );
          }
          onRetryAttempt?.(attempt + 1);
          await sleep(computeBackoffMs(attempt, 1200, 15_000));
          continue;
        }

        const data = (await res.json().catch(() => ({}))) as ChunkAnalysisResult & {
          error?: string;
          code?: string;
          retryable?: boolean;
          retryAfterMs?: number;
        };

        if (res.ok) {
          return {
            translations: data.translations,
            vocabulary: Array.isArray(data.vocabulary) ? data.vocabulary : [],
          };
        }

        // Adaptive chunk splitting when hitting MAX_TOKENS — returns directly without re-entering outer retry loop
        if (data.code === "MAX_TOKENS" && chunkCuesList.length >= 16) {
          const mid = Math.ceil(chunkCuesList.length / 2);
          const firstHalf = await callAnalyzeChunkApi(
            chunkCuesList.slice(0, mid),
            signal,
            onRetryAttempt
          );
          const secondHalf = await callAnalyzeChunkApi(
            chunkCuesList.slice(mid),
            signal,
            onRetryAttempt
          );
          return {
            translations: [
              ...(firstHalf.translations ?? []),
              ...(secondHalf.translations ?? []),
            ],
            vocabulary: mergeVocab(firstHalf.vocabulary, secondHalf.vocabulary),
          };
        }

        const isFatal =
          res.status === 400 ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 404 ||
          data.retryable === false;

        if (res.status === 429) {
          rateLimitedRef.current = true;
          setRateLimited(true);
        }

        const err = new ApiError(
          data.error || `Analysis failed with status ${res.status}`,
          {
            status: res.status,
            retryable: !isFatal,
            retryAfterMs: data.retryAfterMs,
            code: data.code,
          }
        );

        if (isFatal || attempt >= maxAttempts) {
          throw err;
        }

        onRetryAttempt?.(attempt + 1);
        const delay = computeBackoffMs(attempt, 1200, 15_000, data.retryAfterMs);
        await sleep(delay);
      }

      throw new ApiError("Chunk failed after retries.", {
        status: 500,
        retryable: true,
      });
    },
    [apiKey, cefrLevel, includeBurmese, modelName, sourceLang]
  );

  const runChunks = useCallback(
    async (
      chunkList: ChunkState[],
      targetIndices: number[],
      runId: number,
      signal: AbortSignal
    ) => {
      if (targetIndices.length === 0) return;

      const isStale = () => runId !== runIdRef.current || signal.aborted;
      runningChunksRef.current = true;

      let cursor = 0;
      let shouldStopAll = false;

      const processOne = async (chunkIdx: number) => {
        if (isStale() || shouldStopAll) return;
        const target = chunkList[chunkIdx];
        if (!target) return;

        setChunks((prev) =>
          prev.map((c) =>
            c.index === chunkIdx
              ? { ...c, status: "analyzing", attempt: 1, error: undefined }
              : c
          )
        );

        try {
          const result = await callAnalyzeChunkApi(
            target.cues,
            signal,
            (nextAttempt) => {
              if (isStale()) return;
              setChunks((prev) =>
                prev.map((c) =>
                  c.index === chunkIdx
                    ? { ...c, status: "retrying", attempt: nextAttempt }
                    : c
                )
              );
            }
          );

          if (isStale()) return;

          if (result.translations && result.translations.length > 0) {
            const nextEn = { ...translationsRef.current };
            const nextMy = { ...burmeseTranslationsRef.current };
            let enChanged = false;
            let myChanged = false;
            for (const tr of result.translations) {
              if (tr.englishTranslation) {
                nextEn[tr.cueId] = tr.englishTranslation;
                enChanged = true;
              }
              if (tr.burmeseTranslation) {
                nextMy[tr.cueId] = tr.burmeseTranslation;
                myChanged = true;
              }
            }
            if (enChanged) {
              translationsRef.current = nextEn;
              setTranslations(nextEn);
            }
            if (myChanged) {
              burmeseTranslationsRef.current = nextMy;
              setBurmeseTranslations(nextMy);
            }
          }

          if (result.vocabulary.length > 0) {
            const merged = mergeVocab(vocabRef.current, result.vocabulary);
            vocabRef.current = merged;
            setVocabulary(merged);
          }

          completedSetRef.current.add(chunkIdx);
          setChunks((prev) =>
            prev.map((c) =>
              c.index === chunkIdx ? { ...c, status: "done", error: undefined } : c
            )
          );
          await persistCache();
        } catch (err) {
          if (isStale()) return;
          const apiErr =
            err instanceof ApiError
              ? err
              : new ApiError("Failed to analyze subtitle chunk.", {
                  status: 500,
                  retryable: true,
                });

          if (!apiErr.retryable) {
            shouldStopAll = true;
            setFatalError(apiErr.message);
          }

          setChunks((prev) =>
            prev.map((c) =>
              c.index === chunkIdx
                ? { ...c, status: "failed", error: apiErr.message }
                : c
            )
          );
        }
      };

      try {
        // Priority: finish the very first target chunk immediately so playback starts fast
        const firstIdx = targetIndices[0];
        cursor = 1;
        await processOne(firstIdx);
        if (isStale() || shouldStopAll) return;

        // Remaining chunks: up to 2 in flight (throttles to 1 with cooldown if 429 occurred)
        const worker = async (workerId: number) => {
          while (cursor < targetIndices.length && !isStale() && !shouldStopAll) {
            if (workerId > 0 && rateLimitedRef.current) {
              return;
            }
            const idx = targetIndices[cursor++];
            await processOne(idx);
            if (rateLimitedRef.current && !isStale() && !shouldStopAll) {
              await sleep(2200);
            }
          }
        };

        const concurrency = Math.min(2, targetIndices.length - 1);
        if (concurrency <= 0) return;

        const workers = Array.from({ length: concurrency }, (_, wIdx) => worker(wIdx));
        await Promise.all(workers);
      } finally {
        if (runId === runIdRef.current) {
          runningChunksRef.current = false;
        }
      }
    },
    [callAnalyzeChunkApi, persistCache]
  );

  // Initialize & start analysis when session starts
  useEffect(() => {
    const myRunId = ++runIdRef.current;
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;
    const isStale = () => myRunId !== runIdRef.current || controller.signal.aborted;

    rateLimitedRef.current = false;
    runningChunksRef.current = false;
    setFatalError(null);
    setRateLimited(false);
    setLoadedFromCache(false);

    async function init() {
      const srtHash = await hashText(srtText);
      if (isStale()) return;

      const cacheKey = buildCacheKey({
        srtHash,
        sourceLang,
        cefrLevel,
        modelName,
        includeBurmese,
      });
      cacheMetaRef.current = { cacheKey, srtHash };
      setActiveCacheKey(cacheKey);

      const cueChunks = chunkCues(cues, 40);
      totalChunksRef.current = cueChunks.length;

      const cached = await getCachedAnalysis(cacheKey).catch(() => undefined);
      if (isStale()) return;

      hasStoredVideoRef.current = Boolean(cached?.hasStoredVideo);
      if (sourceKind === "local" && localVideoFile && !hasStoredVideoRef.current) {
        const savedBlob = await saveCachedVideoBlob(cacheKey, localVideoFile);
        if (isStale()) return;
        hasStoredVideoRef.current = savedBlob;
      }

      const initialCompleted = new Set<number>(cached?.completedChunkIndices ?? []);
      completedSetRef.current = initialCompleted;
      translationsRef.current = cached?.translations ?? {};
      burmeseTranslationsRef.current = cached?.burmeseTranslations ?? {};
      vocabRef.current = mergeVocab([], cached?.vocabulary ?? []);

      setTranslations(translationsRef.current);
      setBurmeseTranslations(burmeseTranslationsRef.current);
      setVocabulary(vocabRef.current);

      const initialChunkStates: ChunkState[] = cueChunks.map((c, index) => ({
        index,
        cues: c,
        status: initialCompleted.has(index) ? "done" : "pending",
        attempt: 0,
      }));
      setChunks(initialChunkStates);

      const pendingIndices = initialChunkStates
        .filter((c) => c.status !== "done")
        .map((c) => c.index);

      if (pendingIndices.length === 0 && cueChunks.length > 0) {
        setLoadedFromCache(true);
        // Backfill cues/video metadata into any legacy cached record so 1-click resume works next time
        if (!cached?.cues || !cached?.sourceKind || (sourceKind === "local" && !cached.hasStoredVideo && hasStoredVideoRef.current)) {
          await persistCache();
        }
        return;
      }

      // Persist session cues & video metadata immediately so 1-click reopen is ready even mid-analysis
      await persistCache();
      if (isStale()) return;

      if (!apiKey.trim()) {
        setFatalError("Missing Gemini API key. Open Settings to add your key.");
        return;
      }

      await runChunks(initialChunkStates, pendingIndices, myRunId, controller.signal);
    }

    void init();

    return () => {
      controller.abort();
      if (runIdRef.current === myRunId) {
        runIdRef.current++;
      }
    };
  }, [apiKey, cefrLevel, cues, includeBurmese, localVideoFile, modelName, persistCache, runChunks, sourceKind, sourceLang, srtText]);

  const retryFailedChunks = useCallback(() => {
    if (runningChunksRef.current) return;
    setFatalError(null);
    const failedIndices = chunks
      .filter((c) => c.status === "failed" || c.status === "pending")
      .map((c) => c.index);
    if (failedIndices.length === 0) return;
    const signal = activeAbortRef.current?.signal ?? new AbortController().signal;
    void runChunks(chunks, failedIndices, runIdRef.current, signal);
  }, [chunks, runChunks]);

  const lookupWord = useCallback(
    async (
      word: string,
      cue: SubtitleCue,
      prevCue?: SubtitleCue | null,
      nextCue?: SubtitleCue | null,
      options?: { exactSelection?: boolean }
    ): Promise<VocabEntry> => {
      if (!apiKey.trim()) {
        throw new ApiError("Please configure your Gemini API key in Settings first.", {
          status: 401,
          retryable: false,
        });
      }

      const myRunId = runIdRef.current;
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let res: Response;
        try {
          res = await fetch("/api/lookup", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-gemini-api-key": apiKey,
            },
            body: JSON.stringify({
              word,
              cueId: cue.id,
              cueText: cue.text,
              prevCueText: prevCue?.text,
              nextCueText: nextCue?.text,
              sourceLang,
              cefrLevel,
              modelName,
              includeBurmese,
              exactSelection: Boolean(options?.exactSelection),
            }),
          });
        } catch (err) {
          if (attempt >= maxAttempts) {
            throw new ApiError(
              err instanceof Error ? err.message : "Network error while looking up word.",
              { status: 503, retryable: true, code: "NETWORK_ERROR" }
            );
          }
          await sleep(computeBackoffMs(attempt, 800, 8_000));
          continue;
        }

        const data = (await res.json().catch(() => ({}))) as {
          vocab?: VocabEntry;
          error?: string;
          retryable?: boolean;
          retryAfterMs?: number;
        };

        if (res.ok && data.vocab) {
          if (myRunId === runIdRef.current) {
            const merged = mergeVocab(vocabRef.current, [data.vocab]);
            vocabRef.current = merged;
            setVocabulary(merged);
            await persistCache();
          }
          return data.vocab;
        }

        const isFatal =
          res.status === 400 ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 404 ||
          data.retryable === false;

        if (isFatal || attempt >= maxAttempts) {
          throw new ApiError(data.error || "Word lookup failed.", {
            status: res.status,
            retryable: !isFatal,
          });
        }

        await sleep(computeBackoffMs(attempt, 800, 8_000, data.retryAfterMs));
      }

      throw new ApiError("Word lookup failed after retries.", {
        status: 500,
        retryable: true,
      });
    },
    [apiKey, cefrLevel, includeBurmese, modelName, persistCache, sourceLang]
  );

  const removeVocab = useCallback(
    async (vocabId: string) => {
      const next = vocabRef.current.filter((v) => v.id !== vocabId);
      if (next.length === vocabRef.current.length) return;
      vocabRef.current = next;
      setVocabulary(next);
      await persistCache();
    },
    [persistCache]
  );

  const restoreVocab = useCallback(
    async (entry: VocabEntry) => {
      const merged = mergeVocab(vocabRef.current, [entry]);
      vocabRef.current = merged;
      setVocabulary(merged);
      await persistCache();
    },
    [persistCache]
  );

  // Map cueId -> VocabEntry[] for O(1) lookup during video playback
  const vocabByCueId = useMemo(() => {
    const map = new Map<number, VocabEntry[]>();
    for (const item of vocabulary) {
      for (const cueId of item.cueIds) {
        const arr = map.get(cueId);
        if (arr) {
          arr.push(item);
        } else {
          map.set(cueId, [item]);
        }
      }
    }
    return map;
  }, [vocabulary]);

  const progress = useMemo(() => {
    const total = chunks.length;
    const done = chunks.filter((c) => c.status === "done").length;
    const failed = chunks.filter((c) => c.status === "failed").length;
    const retrying = chunks.some((c) => c.status === "retrying");
    const active = chunks.some((c) => c.status === "analyzing" || c.status === "retrying");
    return { total, done, failed, retrying, active };
  }, [chunks]);

  return {
    cacheKey: activeCacheKey,
    chunks,
    translations,
    burmeseTranslations,
    vocabulary,
    vocabByCueId,
    loadedFromCache,
    fatalError,
    rateLimited,
    progress,
    retryFailedChunks,
    lookupWord,
    removeVocab,
    restoreVocab,
  };
}
