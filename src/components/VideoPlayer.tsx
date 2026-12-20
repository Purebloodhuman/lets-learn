"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Subtitles,
  Type,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { formatTime } from "@/lib/srt";
import type { SourceLanguage, SubtitleCue, VocabEntry } from "@/lib/types";
import { SubtitleOverlay } from "./SubtitleOverlay";

const SPEED_OPTIONS = [0.5, 0.75, 1.0, 1.25, 1.5];
const VOLUME_STORAGE_KEY = "lets-learn-volume";

interface VideoPlayerProps {
  videoUrl?: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cues: SubtitleCue[];
  activeCue: SubtitleCue | null;
  vocabForActiveCue: VocabEntry[];
  dualTranslation?: string;
  burmeseTranslation?: string;
  sourceLang: SourceLanguage;
  includeBurmese: boolean;
  currentTimeMs: number;
  durationMs: number;
  isPlaying: boolean;
  subtitleOffsetMs: number;
  autoPauseOnClick: boolean;
  showDualSubtitles: boolean;
  blurDualSubtitles: boolean;
  subtitleFontSize: "sm" | "md" | "lg";
  selectedVocabId: string | null;
  lookingUpWord: string | null;
  onTogglePlay: () => void;
  onSeekMs: (ms: number) => void;
  onPrevCue: () => void;
  onNextCue: () => void;
  onReplayCue: () => void;
  onChangeOffsetMs: (delta: number) => void;
  onResetOffsetMs: () => void;
  onToggleAutoPause: () => void;
  onToggleDualSubtitles: () => void;
  onToggleBlurDual: () => void;
  onCycleFontSize: () => void;
  onSelectVocab: (vocab: VocabEntry, cue: SubtitleCue) => void;
  onLookupWord: (
    word: string,
    cue: SubtitleCue,
    options?: { exactSelection?: boolean }
  ) => void;
  onPauseForSelection?: () => void;
}

export function VideoPlayer({
  videoUrl,
  videoRef,
  activeCue,
  vocabForActiveCue,
  dualTranslation,
  burmeseTranslation,
  sourceLang,
  includeBurmese,
  currentTimeMs,
  durationMs,
  isPlaying,
  subtitleOffsetMs,
  autoPauseOnClick,
  showDualSubtitles,
  blurDualSubtitles,
  subtitleFontSize,
  selectedVocabId,
  lookingUpWord,
  onTogglePlay,
  onSeekMs,
  onPrevCue,
  onNextCue,
  onReplayCue,
  onChangeOffsetMs,
  onResetOffsetMs,
  onToggleAutoPause,
  onToggleDualSubtitles,
  onToggleBlurDual,
  onCycleFontSize,
  onSelectVocab,
  onLookupWord,
  onPauseForSelection,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastVolumeRef = useRef(100);
  const [speed, setSpeed] = useState(1.0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(100);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Math.max(0, Math.min(100, Math.round(Number(raw))));
        if (Number.isFinite(parsed)) {
          setVolume(parsed);
          if (parsed > 0) lastVolumeRef.current = parsed;
          if (parsed === 0) setMuted(true);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, videoRef]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume / 100;
      videoRef.current.muted = muted || volume === 0;
    }
  }, [muted, videoRef, videoUrl, volume]);

  function handleCycleSpeed() {
    const idx = SPEED_OPTIONS.indexOf(speed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setSpeed(next);
  }

  function persistVolume(val: number) {
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(val));
    } catch {
      // Ignore storage errors
    }
  }

  function handleVolumeChange(nextVol: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
    setVolume(clamped);
    persistVolume(clamped);
    if (clamped === 0) {
      setMuted(true);
    } else {
      lastVolumeRef.current = clamped;
      setMuted(false);
    }
    if (videoRef.current) {
      videoRef.current.volume = clamped / 100;
      videoRef.current.muted = clamped === 0;
    }
  }

  function handleToggleMute() {
    const actuallyMuted = muted || volume === 0;
    if (actuallyMuted) {
      const restoreVol = lastVolumeRef.current > 0 ? lastVolumeRef.current : 100;
      setVolume(restoreVol);
      setMuted(false);
      persistVolume(restoreVol);
      if (videoRef.current) {
        videoRef.current.volume = restoreVol / 100;
        videoRef.current.muted = false;
      }
    } else {
      if (volume > 0) lastVolumeRef.current = volume;
      setMuted(true);
      if (videoRef.current) {
        videoRef.current.muted = true;
      }
    }
  }

  function handleFullscreen() {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void el.requestFullscreen();
    }
  }

  const progressPct = durationMs > 0 ? Math.min(100, (currentTimeMs / durationMs) * 100) : 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Video Container + Custom Interactive Subtitle Overlay */}
      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-black shadow-2xl"
      >
        <video
          ref={videoRef}
          src={videoUrl || undefined}
          playsInline
          onClick={onTogglePlay}
          className="aspect-video w-full cursor-pointer bg-black object-contain"
        />

        {/* Subtle paused status pill */}
        {!isPlaying && activeCue && (
          <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-xs font-medium text-[#F8F7FC] backdrop-blur-sm">
            <span className="h-2 w-2 rounded-full bg-[#FB7185]" />
            <span>Paused</span>
          </div>
        )}

        {/* Interactive Subtitle Overlay */}
        <div className="pointer-events-none absolute inset-x-3 bottom-4 z-10">
          <SubtitleOverlay
            cue={activeCue}
            vocabForCue={vocabForActiveCue}
            dualTranslation={dualTranslation}
            burmeseTranslation={burmeseTranslation}
            sourceLang={sourceLang}
            includeBurmese={includeBurmese}
            showDualSubtitles={showDualSubtitles}
            blurDualSubtitles={blurDualSubtitles}
            fontSize={subtitleFontSize}
            selectedVocabId={selectedVocabId}
            lookingUpWord={lookingUpWord}
            onSelectVocab={onSelectVocab}
            onLookupWord={onLookupWord}
            onPauseForSelection={onPauseForSelection}
          />
        </div>
      </div>

      {/* Controls Bar */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3">
        {/* Progress Scrubber */}
        <div className="mb-2.5 flex items-center gap-3">
          <span className="w-12 font-mono text-xs tabular-nums text-[var(--muted)]">
            {formatTime(currentTimeMs)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(1, durationMs)}
            value={Math.min(currentTimeMs, durationMs)}
            onChange={(e) => onSeekMs(Number(e.target.value))}
            aria-label="Video timeline"
            className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-[var(--elevated)] accent-[#E11D48]"
            style={{
              background: `linear-gradient(to right, #E11D48 ${progressPct}%, #251E35 ${progressPct}%)`,
            }}
          />
          <span className="w-12 text-right font-mono text-xs tabular-nums text-[var(--muted)]">
            {formatTime(durationMs)}
          </span>
        </div>

        {/* Buttons Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Playback Transport */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePlay}
              title="Play / Pause (Space)"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)] text-white transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
            </button>

            <button
              type="button"
              onClick={onPrevCue}
              title="Previous subtitle (Left Arrow)"
              className="inline-flex h-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-2.5 text-xs text-[var(--text)] hover:border-[#534377] cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onReplayCue}
              title="Replay current subtitle (R)"
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-2.5 text-xs font-medium text-[var(--text)] hover:border-[#534377] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span className="hidden sm:inline">Replay</span>
            </button>

            <button
              type="button"
              onClick={onNextCue}
              title="Next subtitle (Right Arrow)"
              className="inline-flex h-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-2.5 text-xs text-[var(--text)] hover:border-[#534377] cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleCycleSpeed}
              title="Cycle playback speed"
              className="inline-flex h-9 items-center rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-2.5 font-mono text-xs font-medium text-[var(--text)] hover:border-[#534377] cursor-pointer"
            >
              {speed.toFixed(2).replace(/\.00$/, ".0")}x
            </button>

            <div className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-2.5">
              <button
                type="button"
                onClick={handleToggleMute}
                title={muted || volume === 0 ? "Unmute" : "Mute"}
                className="text-[var(--muted)] transition-colors hover:text-[var(--text)] cursor-pointer"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4 text-[#FB7185]" />
                ) : volume <= 50 ? (
                  <Volume1 className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="Volume"
                title={`Volume: ${muted ? 0 : volume}%`}
                className="h-1.5 w-16 cursor-pointer appearance-none rounded-full bg-[#1A1525] accent-[#E11D48] sm:w-20"
                style={{
                  background: `linear-gradient(to right, #E11D48 ${muted ? 0 : volume}%, #1A1525 ${muted ? 0 : volume}%)`,
                }}
              />
            </div>
          </div>

          {/* Learning & Subtitle Toggles */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleAutoPause}
              title="Automatically pause video when clicking a word"
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                autoPauseOnClick
                  ? "border-[#FB7185]/60 bg-[#FB7185]/15 text-[#FFE4E6]"
                  : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)]"
              }`}
            >
              Auto-pause
            </button>

            {/* Dual subtitle controls: shown for zh/ja or whenever Burmese is enabled */}
            {(sourceLang !== "en" || includeBurmese) && (
              <>
                <button
                  type="button"
                  onClick={onToggleDualSubtitles}
                  title="Toggle dual subtitle (D)"
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    showDualSubtitles
                      ? "border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#E0F2FE]"
                      : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)]"
                  }`}
                >
                  <Subtitles className="h-3.5 w-3.5" />
                  Dual
                </button>

                {showDualSubtitles && (
                  <button
                    type="button"
                    onClick={onToggleBlurDual}
                    title="Blur English subtitle until hovered"
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
                      blurDualSubtitles
                        ? "border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#E0F2FE]"
                        : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)]"
                    }`}
                  >
                    {blurDualSubtitles ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden md:inline">Blur</span>
                  </button>
                )}
              </>
            )}

            {/* Font size */}
            <button
              type="button"
              onClick={onCycleFontSize}
              title="Cycle subtitle font size"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--elevated)] px-2 text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              <Type className="h-3.5 w-3.5" />
              <span className="uppercase">{subtitleFontSize}</span>
            </button>

            {/* Subtitle Timing Offset */}
            <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--elevated)] text-xs">
              <button
                type="button"
                onClick={() => onChangeOffsetMs(-500)}
                title="Shift subtitles -0.5s"
                className="px-2 py-1 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] cursor-pointer"
              >
                -0.5s
              </button>
              <button
                type="button"
                onClick={onResetOffsetMs}
                title="Reset subtitle offset"
                className="border-x border-[var(--border)] px-2 py-1 font-mono text-[11px] text-[var(--text)] hover:bg-[var(--card)] cursor-pointer"
              >
                {subtitleOffsetMs >= 0 ? "+" : ""}
                {(subtitleOffsetMs / 1000).toFixed(1)}s
              </button>
              <button
                type="button"
                onClick={() => onChangeOffsetMs(500)}
                title="Shift subtitles +0.5s"
                className="px-2 py-1 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] cursor-pointer"
              >
                +0.5s
              </button>
            </div>

            <button
              type="button"
              onClick={handleFullscreen}
              title="Fullscreen"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
