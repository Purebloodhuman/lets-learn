"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookMarked,
  CheckCircle2,
  FileText,
  GraduationCap,
  KeyRound,
  Loader2,
  RefreshCw,
  Sparkles,
  Youtube,
} from "lucide-react";
import { useAnalysisQueue } from "@/hooks/useAnalysisQueue";
import { updateCachedLastTime } from "@/lib/db";
import { findActiveCueIndex } from "@/lib/srt";
import type {
  AppSettings,
  CefrLevel,
  SavedVocabItem,
  SourceLanguage,
  SubtitleCue,
  VocabEntry,
} from "@/lib/types";
import { SavedVocabTab } from "./SavedVocabTab";
import { TranscriptTab } from "./TranscriptTab";
import { VideoPlayer } from "./VideoPlayer";
import { WordDetailCard } from "./WordDetailCard";
import { YouTubePlayer, type YouTubePlayerHandle } from "./YouTubePlayer";

export type MediaSource =
  | { kind: "local"; videoFile: File }
  | { kind: "youtube"; videoId: string; title: string; trackLabel?: string };

interface VideoWorkspaceProps {
  mediaSource: MediaSource;
  srtText: string;
  cues: SubtitleCue[];
  sourceLang: SourceLanguage;
  cefrLevel: CefrLevel;
  initialTimeMs?: number;
  sessionModelName?: string;
  sessionIncludeBurmese?: boolean;
  isModalOpen?: boolean;
  settings: AppSettings;
  savedItems: SavedVocabItem[];
  savedIds: Set<string>;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onToggleSave: (
    vocab: VocabEntry,
    meta: {
      sourceLang: SourceLanguage;
      videoTitle: string;
      sourceSubtitleLine: string;
    }
  ) => void;
  onRemoveSaved: (id: string) => void;
  onOpenSettings: () => void;
  onOpenReview: (
    scope: "saved" | "video",
    videoVocab: VocabEntry[],
    actions: {
      onRemoveVideoVocab: (id: string) => void;
      onRestoreVideoVocab: (entry: VocabEntry) => void;
      onToggleSaveVideoVocab: (vocab: VocabEntry) => void;
    }
  ) => void;
  onBackToSetup: () => void;
}

export function VideoWorkspace({
  mediaSource,
  srtText,
  cues,
  sourceLang,
  cefrLevel,
  initialTimeMs,
  sessionModelName,
  sessionIncludeBurmese,
  isModalOpen = false,
  settings,
  savedItems,
  savedIds,
  onUpdateSettings,
  onToggleSave,
  onRemoveSaved,
  onOpenSettings,
  onOpenReview,
  onBackToSetup,
}: VideoWorkspaceProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytRef = useRef<YouTubePlayerHandle | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | undefined>(undefined);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [subtitleOffsetMs, setSubtitleOffsetMs] = useState(0);

  const [activeTab, setActiveTab] = useState<"details" | "transcript" | "saved">("details");
  const [selectedVocab, setSelectedVocab] = useState<VocabEntry | null>(null);
  const [selectedCue, setSelectedCue] = useState<SubtitleCue | null>(null);
  const [liveSyncDetails, setLiveSyncDetails] = useState(true);
  const lastAutoCueIdRef = useRef<number | null>(null);

  const [lookingUpWord, setLookingUpWord] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const lastLookupRef = useRef<{
    word: string;
    cue: SubtitleCue;
    exactSelection?: boolean;
  } | null>(null);

  const isYouTube = mediaSource.kind === "youtube";
  const effectiveModelName = sessionModelName ?? settings.modelName;
  const effectiveIncludeBurmese = sessionIncludeBurmese ?? settings.includeBurmese;
  const videoTitle =
    mediaSource.kind === "youtube"
      ? mediaSource.title
      : mediaSource.videoFile.name.replace(/\.[^.]+$/, "");

  // Create & clean up local ObjectURL for local video mode
  useEffect(() => {
    if (mediaSource.kind !== "local") {
      setVideoUrl(undefined);
      return;
    }
    const url = URL.createObjectURL(mediaSource.videoFile);
    setVideoUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [mediaSource]);

  // Run chunked Gemini analysis with IndexedDB cache + retry queue
  const {
    cacheKey,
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
  } = useAnalysisQueue({
    srtText,
    cues,
    videoTitle,
    sourceKind: mediaSource.kind,
    youtubeVideoId: mediaSource.kind === "youtube" ? mediaSource.videoId : undefined,
    trackLabel: mediaSource.kind === "youtube" ? mediaSource.trackLabel : undefined,
    localVideoFile: mediaSource.kind === "local" ? mediaSource.videoFile : undefined,
    sourceLang,
    cefrLevel,
    apiKey: settings.apiKey,
    modelName: effectiveModelName,
    includeBurmese: effectiveIncludeBurmese,
  });

  // Restore saved resume timestamp once when opening a cached session
  const restoredTimeRef = useRef(false);
  useEffect(() => {
    restoredTimeRef.current = false;
  }, [mediaSource]);

  useEffect(() => {
    if (!initialTimeMs || initialTimeMs < 1500 || restoredTimeRef.current) return;
    if (isYouTube) {
      if (durationMs > 0) {
        restoredTimeRef.current = true;
        ytRef.current?.seekMs(initialTimeMs);
      }
      return;
    }
    const video = videoRef.current;
    if (video && durationMs > 0) {
      restoredTimeRef.current = true;
      video.currentTime = initialTimeMs / 1000;
      setCurrentTimeMs(initialTimeMs);
    }
  }, [durationMs, initialTimeMs, isYouTube]);

  // Periodically save playback position to IndexedDB for 1-click resume
  const lastSavedPosRef = useRef(0);
  useEffect(() => {
    if (!cacheKey || currentTimeMs < 1000) return;
    if (Math.abs(currentTimeMs - lastSavedPosRef.current) < 4000) return;
    lastSavedPosRef.current = currentTimeMs;
    void updateCachedLastTime(cacheKey, currentTimeMs);
  }, [cacheKey, currentTimeMs]);

  // Track local HTML5 video playback events smoothly
  useEffect(() => {
    if (isYouTube) return;
    const video = videoRef.current;
    if (!video) return;

    const onTime = () => setCurrentTimeMs(video.currentTime * 1000);
    const onLoaded = () => setDurationMs((video.duration || 0) * 1000);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    video.addEventListener("timeupdate", onTime);
    video.addEventListener("loadedmetadata", onLoaded);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);

    return () => {
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
    };
  }, [isYouTube, videoUrl]);

  const effectiveTimeMs = currentTimeMs + subtitleOffsetMs;
  const activeCueIdx = useMemo(
    () => findActiveCueIndex(cues, effectiveTimeMs),
    [cues, effectiveTimeMs]
  );
  const activeCue = activeCueIdx >= 0 ? cues[activeCueIdx] : null;
  const vocabForActiveCue = useMemo(
    () => (activeCue ? vocabByCueId.get(activeCue.id) ?? [] : []),
    [activeCue, vocabByCueId]
  );

  const pauseMedia = useCallback(() => {
    if (isYouTube) {
      ytRef.current?.pause();
    } else if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
  }, [isYouTube]);

  const playMedia = useCallback(() => {
    if (isYouTube) {
      ytRef.current?.play();
    } else if (videoRef.current?.paused) {
      void videoRef.current.play();
    }
  }, [isYouTube]);

  const handleRemoveVideoVocab = useCallback(
    (vocabId: string) => {
      void removeVocab(vocabId);
      setSelectedVocab((cur) => (cur?.id === vocabId ? null : cur));
    },
    [removeVocab]
  );

  const handleRestoreVideoVocab = useCallback(
    (entry: VocabEntry) => {
      void restoreVocab(entry);
    },
    [restoreVocab]
  );

  const handleToggleSaveVideoVocab = useCallback(
    (vocab: VocabEntry) => {
      const matchingCue = cues.find((c) => vocab.cueIds.includes(c.id));
      onToggleSave(vocab, {
        sourceLang,
        videoTitle,
        sourceSubtitleLine: matchingCue?.text || vocab.surfaceForm,
      });
    },
    [cues, onToggleSave, sourceLang, videoTitle]
  );

  const reviewActions = useMemo(
    () => ({
      onRemoveVideoVocab: handleRemoveVideoVocab,
      onRestoreVideoVocab: handleRestoreVideoVocab,
      onToggleSaveVideoVocab: handleToggleSaveVideoVocab,
    }),
    [handleRemoveVideoVocab, handleRestoreVideoVocab, handleToggleSaveVideoVocab]
  );

  const seekMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, ms);
      if (isYouTube) {
        ytRef.current?.seekMs(clamped);
        return;
      }
      const video = videoRef.current;
      if (!video) return;
      video.currentTime = clamped / 1000;
      setCurrentTimeMs(clamped);
    },
    [isYouTube]
  );

  const togglePlay = useCallback(() => {
    if (isYouTube) {
      ytRef.current?.togglePlay();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play();
    } else {
      video.pause();
    }
  }, [isYouTube]);

  const jumpToCue = useCallback(
    (cue: SubtitleCue) => {
      seekMs(Math.max(0, cue.startMs - subtitleOffsetMs + 20));
    },
    [seekMs, subtitleOffsetMs]
  );

  const handlePrevCue = useCallback(() => {
    if (cues.length === 0) return;
    if (activeCueIdx > 0) {
      jumpToCue(cues[activeCueIdx - 1]);
      return;
    }
    const prev = [...cues].reverse().find((c) => c.startMs < effectiveTimeMs - 300);
    if (prev) jumpToCue(prev);
  }, [activeCueIdx, cues, effectiveTimeMs, jumpToCue]);

  const handleNextCue = useCallback(() => {
    if (cues.length === 0) return;
    if (activeCueIdx >= 0 && activeCueIdx + 1 < cues.length) {
      jumpToCue(cues[activeCueIdx + 1]);
      return;
    }
    const next = cues.find((c) => c.startMs > effectiveTimeMs + 50);
    if (next) jumpToCue(next);
  }, [activeCueIdx, cues, effectiveTimeMs, jumpToCue]);

  const handleReplayCue = useCallback(() => {
    if (activeCue) {
      jumpToCue(activeCue);
      playMedia();
      return;
    }
    const prev = [...cues].reverse().find((c) => c.startMs <= effectiveTimeMs);
    if (prev) {
      jumpToCue(prev);
      playMedia();
    }
  }, [activeCue, cues, effectiveTimeMs, jumpToCue, playMedia]);

  // Global keyboard shortcuts (disabled when typing in inputs or when a modal is open)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        handleReplayCue();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrevCue();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNextCue();
      } else if (
        (e.key === "d" || e.key === "D") &&
        (sourceLang !== "en" || effectiveIncludeBurmese)
      ) {
        e.preventDefault();
        onUpdateSettings({ showDualSubtitles: !settings.showDualSubtitles });
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    effectiveIncludeBurmese,
    handleNextCue,
    handlePrevCue,
    handleReplayCue,
    isModalOpen,
    onUpdateSettings,
    settings.showDualSubtitles,
    sourceLang,
    togglePlay,
  ]);

  const handleSelectVocab = useCallback(
    (vocab: VocabEntry, cue: SubtitleCue) => {
      if (settings.autoPauseOnClick) {
        pauseMedia();
      }
      lastAutoCueIdRef.current = cue.id;
      setLookupError(null);
      setLookingUpWord(null);
      setSelectedVocab(vocab);
      setSelectedCue(cue);
      setActiveTab("details");
    },
    [pauseMedia, settings.autoPauseOnClick]
  );

  // Auto-follow newly spoken highlighted words in Details while video is actively playing
  useEffect(() => {
    if (!liveSyncDetails || !isPlaying || lookingUpWord) return;
    if (!activeCue || vocabForActiveCue.length === 0) return;
    if (lastAutoCueIdRef.current === activeCue.id) return;

    lastAutoCueIdRef.current = activeCue.id;
    setLookupError(null);
    setSelectedVocab(vocabForActiveCue[0]);
    setSelectedCue(activeCue);
  }, [activeCue, isPlaying, liveSyncDetails, lookingUpWord, vocabForActiveCue]);

  const handleLookupWord = useCallback(
    async (
      word: string,
      cue: SubtitleCue,
      options?: { exactSelection?: boolean }
    ) => {
      if (settings.autoPauseOnClick) {
        pauseMedia();
      }
      lastLookupRef.current = {
        word,
        cue,
        exactSelection: options?.exactSelection,
      };
      setSelectedCue(cue);
      setActiveTab("details");
      setLookupError(null);
      setLookingUpWord(word);

      const idx = cues.findIndex((c) => c.id === cue.id);
      const prevCue = idx > 0 ? cues[idx - 1] : null;
      const nextCue = idx >= 0 && idx + 1 < cues.length ? cues[idx + 1] : null;

      try {
        const result = await lookupWord(word, cue, prevCue, nextCue, options);
        setSelectedVocab(result);
      } catch (err) {
        setLookupError(
          err instanceof Error ? err.message : "Failed to look up word."
        );
      } finally {
        setLookingUpWord(null);
      }
    },
    [cues, lookupWord, pauseMedia, settings.autoPauseOnClick]
  );

  const handlePauseForSelection = useCallback(() => {
    if (settings.autoPauseOnClick) {
      pauseMedia();
    }
  }, [pauseMedia, settings.autoPauseOnClick]);

  function handleCycleFontSize() {
    const order: Array<"sm" | "md" | "lg"> = ["sm", "md", "lg"];
    const next = order[(order.indexOf(settings.subtitleFontSize) + 1) % order.length];
    onUpdateSettings({ subtitleFontSize: next });
  }

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top Workspace Header */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)]/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBackToSetup}
            title="Load another video"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[#534377] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Change Video</span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {isYouTube && <Youtube className="h-4 w-4 shrink-0 text-[#FB7185]" />}
              <h1 className="truncate text-sm font-semibold text-[var(--text)]">
                {videoTitle}
              </h1>
              <span className="shrink-0 rounded bg-[var(--elevated)] px-1.5 py-0.5 text-[11px] font-semibold uppercase text-[#38BDF8]">
                {sourceLang} · {cefrLevel}+
              </span>
              {effectiveIncludeBurmese && (
                <span className="shrink-0 rounded bg-[#FBBF24]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[#FDE68A]">
                  +MY
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center/Right: Analysis Status + Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {loadedFromCache ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4ADE80]/30 bg-[#4ADE80]/10 px-2.5 py-1 text-xs text-[#4ADE80]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Cached · {vocabulary.length} terms
            </span>
          ) : progress.active ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-2.5 py-1 text-xs text-[#E0F2FE]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
              {progress.retrying
                ? `Retrying chunk (${progress.done}/${progress.total})...`
                : `Analyzing ${progress.done}/${progress.total} chunks · ${vocabulary.length} terms`}
            </span>
          ) : progress.failed > 0 ? (
            <button
              type="button"
              onClick={retryFailedChunks}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#FB7185]/50 bg-[#FB7185]/15 px-3 py-1 text-xs font-medium text-[#FFE4E6] hover:bg-[#FB7185]/25 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry {progress.failed} Failed {progress.failed === 1 ? "Chunk" : "Chunks"}
            </button>
          ) : progress.total > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4ADE80]/30 bg-[#4ADE80]/10 px-2.5 py-1 text-xs text-[#4ADE80]">
              <Sparkles className="h-3.5 w-3.5" />
              Ready · {vocabulary.length} terms
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => onOpenReview("video", vocabulary, reviewActions)}
            disabled={vocabulary.length === 0 && savedItems.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-40 cursor-pointer"
          >
            <GraduationCap className="h-3.5 w-3.5" />
            Review
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title="Gemini API & Model Settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--elevated)] px-2.5 py-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#FB7185]" />
            <span className="hidden md:inline font-mono text-[11px]">
              {effectiveModelName}
            </span>
          </button>
        </div>
      </header>

      {/* Fatal API Error Banner (401 / 403 / 404) */}
      {fatalError && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#FB7185]/40 bg-[#FB7185]/12 px-4 py-2.5 text-xs text-[#FFE4E6]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#FB7185]" />
            <span>{fatalError}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-lg bg-[var(--primary)] px-3 py-1 text-xs font-semibold text-white hover:bg-[var(--primary-hover)] cursor-pointer"
            >
              Open API Settings
            </button>
            <button
              type="button"
              onClick={retryFailedChunks}
              className="rounded-lg border border-[#FB7185]/40 px-3 py-1 text-xs font-medium text-white hover:bg-[#251E35] cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {rateLimited && progress.active && (
        <div className="border-b border-[#FBBF24]/30 bg-[#FBBF24]/10 px-4 py-1.5 text-xs text-[#FEF3C7]">
          Rate limit detected (429) — automatically backing off and pacing chunks cleanly.
        </div>
      )}

      {/* Main Split Workspace */}
      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Left: Local Video OR YouTube Player */}
        <section className="lg:col-span-8">
          {mediaSource.kind === "youtube" ? (
            <YouTubePlayer
              ref={ytRef}
              videoId={mediaSource.videoId}
              activeCue={activeCue}
              vocabForActiveCue={vocabForActiveCue}
              dualTranslation={
                activeCue && sourceLang !== "en" ? translations[activeCue.id] : undefined
              }
              burmeseTranslation={
                activeCue && effectiveIncludeBurmese
                  ? burmeseTranslations[activeCue.id]
                  : undefined
              }
              sourceLang={sourceLang}
              includeBurmese={effectiveIncludeBurmese}
              currentTimeMs={currentTimeMs}
              durationMs={durationMs}
              isPlaying={isPlaying}
              subtitleOffsetMs={subtitleOffsetMs}
              autoPauseOnClick={settings.autoPauseOnClick}
              showDualSubtitles={settings.showDualSubtitles}
              blurDualSubtitles={settings.blurDualSubtitles}
              subtitleFontSize={settings.subtitleFontSize}
              selectedVocabId={selectedVocab?.id ?? null}
              lookingUpWord={lookingUpWord}
              onTimeUpdateMs={setCurrentTimeMs}
              onDurationMs={setDurationMs}
              onPlayStateChange={setIsPlaying}
              onPrevCue={handlePrevCue}
              onNextCue={handleNextCue}
              onReplayCue={handleReplayCue}
              onChangeOffsetMs={(delta) => setSubtitleOffsetMs((o) => o + delta)}
              onResetOffsetMs={() => setSubtitleOffsetMs(0)}
              onToggleAutoPause={() =>
                onUpdateSettings({ autoPauseOnClick: !settings.autoPauseOnClick })
              }
              onToggleDualSubtitles={() =>
                onUpdateSettings({ showDualSubtitles: !settings.showDualSubtitles })
              }
              onToggleBlurDual={() =>
                onUpdateSettings({ blurDualSubtitles: !settings.blurDualSubtitles })
              }
              onCycleFontSize={handleCycleFontSize}
              onSelectVocab={handleSelectVocab}
              onLookupWord={handleLookupWord}
              onPauseForSelection={handlePauseForSelection}
            />
          ) : (
            <VideoPlayer
              videoUrl={videoUrl}
              videoRef={videoRef}
              cues={cues}
              activeCue={activeCue}
              vocabForActiveCue={vocabForActiveCue}
              dualTranslation={
                activeCue && sourceLang !== "en" ? translations[activeCue.id] : undefined
              }
              burmeseTranslation={
                activeCue && effectiveIncludeBurmese
                  ? burmeseTranslations[activeCue.id]
                  : undefined
              }
              sourceLang={sourceLang}
              includeBurmese={effectiveIncludeBurmese}
              currentTimeMs={currentTimeMs}
              durationMs={durationMs}
              isPlaying={isPlaying}
              subtitleOffsetMs={subtitleOffsetMs}
              autoPauseOnClick={settings.autoPauseOnClick}
              showDualSubtitles={settings.showDualSubtitles}
              blurDualSubtitles={settings.blurDualSubtitles}
              subtitleFontSize={settings.subtitleFontSize}
              selectedVocabId={selectedVocab?.id ?? null}
              lookingUpWord={lookingUpWord}
              onTogglePlay={togglePlay}
              onSeekMs={seekMs}
              onPrevCue={handlePrevCue}
              onNextCue={handleNextCue}
              onReplayCue={handleReplayCue}
              onChangeOffsetMs={(delta) => setSubtitleOffsetMs((o) => o + delta)}
              onResetOffsetMs={() => setSubtitleOffsetMs(0)}
              onToggleAutoPause={() =>
                onUpdateSettings({ autoPauseOnClick: !settings.autoPauseOnClick })
              }
              onToggleDualSubtitles={() =>
                onUpdateSettings({ showDualSubtitles: !settings.showDualSubtitles })
              }
              onToggleBlurDual={() =>
                onUpdateSettings({ blurDualSubtitles: !settings.blurDualSubtitles })
              }
              onCycleFontSize={handleCycleFontSize}
              onSelectVocab={handleSelectVocab}
              onLookupWord={handleLookupWord}
              onPauseForSelection={handlePauseForSelection}
            />
          )}

          {/* Subtle Keyboard Shortcut Bar */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--muted)]">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  Space
                </kbd>{" "}
                Play/Pause
              </span>
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  R
                </kbd>{" "}
                Replay line
              </span>
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  ← / →
                </kbd>{" "}
                Prev/Next line
              </span>
              {(sourceLang !== "en" || effectiveIncludeBurmese) && (
                <span>
                  <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                    D
                  </kbd>{" "}
                  Dual sub
                </span>
              )}
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  Drag sub
                </kbd>{" "}
                Custom translate
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#38BDF8]" /> Word
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#FB7185]" /> Idiom
              </span>
            </div>
          </div>
        </section>

        {/* Right: Tabbed Side Panel */}
        <aside className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] lg:col-span-4 lg:h-[calc(100vh-110px)]">
          {/* Tabs Header */}
          <div className="grid grid-cols-3 border-b border-[var(--border)] text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab("details")}
              className={`flex items-center justify-center gap-1.5 border-b-2 py-3 transition-colors cursor-pointer ${
                activeTab === "details"
                  ? "border-[var(--primary)] text-[var(--text)]"
                  : "border-transparent text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#FB7185]" />
              Details
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("transcript")}
              className={`flex items-center justify-center gap-1.5 border-b-2 py-3 transition-colors cursor-pointer ${
                activeTab === "transcript"
                  ? "border-[var(--primary)] text-[var(--text)]"
                  : "border-transparent text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              <FileText className="h-3.5 w-3.5 text-[#38BDF8]" />
              Transcript
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("saved")}
              className={`flex items-center justify-center gap-1.5 border-b-2 py-3 transition-colors cursor-pointer ${
                activeTab === "saved"
                  ? "border-[var(--primary)] text-[var(--text)]"
                  : "border-transparent text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              <BookMarked className="h-3.5 w-3.5 text-[#4ADE80]" />
              Saved ({savedItems.length})
            </button>
          </div>

          {/* Tab Content */}
          <div className="flex-1 overflow-y-auto p-4">
            {activeTab === "details" && (
              <WordDetailCard
                selectedVocab={selectedVocab}
                selectedCue={selectedCue}
                vocabInActiveCue={vocabForActiveCue}
                activeCue={activeCue}
                sourceLang={sourceLang}
                isSaved={selectedVocab ? savedIds.has(selectedVocab.id) : false}
                liveSync={liveSyncDetails}
                onToggleLiveSync={() => setLiveSyncDetails((v) => !v)}
                lookingUpWord={lookingUpWord}
                lookupError={lookupError}
                onRetryLookup={
                  lastLookupRef.current
                    ? () => {
                        const last = lastLookupRef.current;
                        if (last) {
                          void handleLookupWord(last.word, last.cue, {
                            exactSelection: last.exactSelection,
                          });
                        }
                      }
                    : undefined
                }
                onToggleSave={(vocab, cueText) =>
                  onToggleSave(vocab, {
                    sourceLang,
                    videoTitle,
                    sourceSubtitleLine: cueText,
                  })
                }
                onPickVocab={handleSelectVocab}
              />
            )}

            {activeTab === "transcript" && (
              <TranscriptTab
                cues={cues}
                activeCueId={activeCue?.id ?? null}
                vocabByCueId={vocabByCueId}
                translations={translations}
                burmeseTranslations={burmeseTranslations}
                sourceLang={sourceLang}
                includeBurmese={effectiveIncludeBurmese}
                onJumpToCue={jumpToCue}
                onSelectVocab={handleSelectVocab}
                onLookupWord={handleLookupWord}
              />
            )}

            {activeTab === "saved" && (
              <SavedVocabTab
                items={savedItems}
                currentVideoTitle={videoTitle}
                onRemove={onRemoveSaved}
                onSelectSaved={(item) => {
                  setSelectedVocab(item);
                  const matchingCue = cues.find((c) => item.cueIds.includes(c.id)) ?? null;
                  if (matchingCue) lastAutoCueIdRef.current = matchingCue.id;
                  setSelectedCue(matchingCue);
                  setActiveTab("details");
                  if (matchingCue) jumpToCue(matchingCue);
                }}
                onOpenReview={(scope) =>
                  onOpenReview(scope, vocabulary, reviewActions)
                }
                videoVocabCount={vocabulary.length}
              />
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
