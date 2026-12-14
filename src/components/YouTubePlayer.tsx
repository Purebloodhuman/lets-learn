"use client";

import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  Subtitles,
  Type,
  Volume2,
  VolumeX,
} from "lucide-react";
import { formatTime } from "@/lib/srt";
import type { SourceLanguage, SubtitleCue, VocabEntry } from "@/lib/types";
import { SubtitleOverlay } from "./SubtitleOverlay";

const SPEED_OPTIONS = [0.5, 0.75, 1.0, 1.25, 1.5];

export interface YouTubePlayerHandle {
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  seekMs: (ms: number) => void;
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setPlaybackRate: (rate: number) => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement,
        options: {
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (ev: { target: YTPlayerInstance }) => void;
            onStateChange?: (ev: { data: number; target: YTPlayerInstance }) => void;
            onError?: (ev: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();

  if (!ytApiPromise) {
    ytApiPromise = new Promise<void>((resolve) => {
      const prevCallback = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevCallback?.();
        resolve();
      };
      const existing = document.querySelector(
        'script[src="https://www.youtube.com/iframe_api"]'
      );
      if (!existing) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        tag.async = true;
        document.head.appendChild(tag);
      }
    });
  }
  return ytApiPromise;
}

interface YouTubePlayerProps {
  videoId: string;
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
  onTimeUpdateMs: (ms: number) => void;
  onDurationMs: (ms: number) => void;
  onPlayStateChange: (playing: boolean) => void;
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
  onLookupWord: (word: string, cue: SubtitleCue) => void;
}

export const YouTubePlayer = React.forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(
  function YouTubePlayer(
    {
      videoId,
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
      onTimeUpdateMs,
      onDurationMs,
      onPlayStateChange,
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
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const [ready, setReady] = useState(false);
    const [speed, setSpeed] = useState(1.0);
    const [muted, setMuted] = useState(false);
    const [embedError, setEmbedError] = useState<string | null>(null);

    // Initialize official YouTube IFrame Player
    useEffect(() => {
      let disposed = false;
      setReady(false);
      setEmbedError(null);

      async function init() {
        await loadYouTubeIframeApi();
        if (disposed || !mountRef.current || !window.YT?.Player) return;

        // Fresh inner div for YT.Player to replace with an iframe
        mountRef.current.innerHTML = "";
        const target = document.createElement("div");
        target.className = "w-full h-full";
        mountRef.current.appendChild(target);

        playerRef.current = new window.YT.Player(target, {
          videoId,
          width: "100%",
          height: "100%",
          playerVars: {
            cc_load_policy: 0,
            modestbranding: 1,
            rel: 0,
            iv_load_policy: 3,
            playsinline: 1,
          },
          events: {
            onReady: (ev) => {
              if (disposed) return;
              setReady(true);
              const dur = ev.target.getDuration();
              if (dur > 0) onDurationMs(dur * 1000);
            },
            onStateChange: (ev) => {
              if (disposed) return;
              const playing = ev.data === 1;
              onPlayStateChange(playing);
              const t = ev.target.getCurrentTime();
              if (typeof t === "number") onTimeUpdateMs(t * 1000);
              const dur = ev.target.getDuration();
              if (dur > 0) onDurationMs(dur * 1000);
            },
            onError: (ev) => {
              if (disposed) return;
              if (ev.data === 101 || ev.data === 150) {
                setEmbedError(
                  "The video owner disabled playback on external websites (YouTube embed restriction)."
                );
              } else {
                setEmbedError(`YouTube player error (code ${ev.data}).`);
              }
            },
          },
        });
      }

      void init();

      return () => {
        disposed = true;
        try {
          playerRef.current?.destroy();
        } catch {
          // Ignore destroy errors
        }
        playerRef.current = null;
      };
    }, [onDurationMs, onPlayStateChange, onTimeUpdateMs, videoId]);

    // Poll current time cleanly every 120ms for tight subtitle sync
    useEffect(() => {
      if (!ready) return;
      const id = setInterval(() => {
        const p = playerRef.current;
        if (!p) return;
        try {
          const t = p.getCurrentTime();
          if (typeof t === "number" && !Number.isNaN(t)) {
            onTimeUpdateMs(t * 1000);
          }
        } catch {
          // Player not ready
        }
      }, 120);
      return () => clearInterval(id);
    }, [onTimeUpdateMs, ready]);

    useImperativeHandle(
      ref,
      () => ({
        play: () => playerRef.current?.playVideo(),
        pause: () => playerRef.current?.pauseVideo(),
        togglePlay: () => {
          const p = playerRef.current;
          if (!p) return;
          if (p.getPlayerState() === 1) {
            p.pauseVideo();
          } else {
            p.playVideo();
          }
        },
        seekMs: (ms: number) => {
          const clamped = Math.max(0, ms);
          playerRef.current?.seekTo(clamped / 1000, true);
          onTimeUpdateMs(clamped);
        },
      }),
      [onTimeUpdateMs]
    );

    function handleCycleSpeed() {
      const idx = SPEED_OPTIONS.indexOf(speed);
      const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
      setSpeed(next);
      playerRef.current?.setPlaybackRate(next);
    }

    function handleToggleMute() {
      const p = playerRef.current;
      if (!p) return;
      if (muted) {
        p.unMute();
        setMuted(false);
      } else {
        p.mute();
        setMuted(true);
      }
    }

    const progressPct =
      durationMs > 0 ? Math.min(100, (currentTimeMs / durationMs) * 100) : 0;

    return (
      <div className="flex flex-col gap-3">
        {/* Unified Cinema Frame: YouTube IFrame + Docked Interactive Subtitles */}
        <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[#09070E] shadow-2xl">
          <div className="relative aspect-video w-full bg-black">
            <div ref={mountRef} className="h-full w-full" />

            {embedError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#100D16]/95 p-6 text-center">
                <AlertTriangle className="h-8 w-8 text-[#FB7185]" />
                <p className="max-w-md text-sm text-[#FFE4E6]">{embedError}</p>
                <a
                  href={`https://www.youtube.com/watch?v=${videoId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--primary-hover)]"
                >
                  Open on YouTube
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </div>

          {/* Dedicated Interactive Subtitle Dock (never blocked by YouTube's hover bar) */}
          <div className="min-h-[82px] border-t border-[var(--border)] bg-[#0B0812] px-3 py-3 flex items-center justify-center">
            {activeCue ? (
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
              />
            ) : (
              <p className="text-xs text-[var(--muted)]">
                {ready
                  ? "Play the YouTube video to see interactive highlighted subtitles here..."
                  : "Loading YouTube player..."}
              </p>
            )}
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
              onChange={(e) => {
                const ms = Number(e.target.value);
                playerRef.current?.seekTo(ms / 1000, true);
                onTimeUpdateMs(ms);
              }}
              aria-label="YouTube timeline"
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-[var(--elevated)] accent-[#E11D48]"
              style={{
                background: `linear-gradient(to right, #E11D48 ${progressPct}%, #251E35 ${progressPct}%)`,
              }}
            />
            <span className="w-12 text-right font-mono text-xs tabular-nums text-[var(--muted)]">
              {formatTime(durationMs)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Transport */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const p = playerRef.current;
                  if (!p) return;
                  if (isPlaying) p.pauseVideo();
                  else p.playVideo();
                }}
                title="Play / Pause (Space)"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)] text-white transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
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

              <button
                type="button"
                onClick={handleToggleMute}
                title={muted ? "Unmute" : "Mute"}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>

            {/* Learning Toggles */}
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

              <button
                type="button"
                onClick={onCycleFontSize}
                title="Cycle subtitle font size"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--elevated)] px-2 text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <Type className="h-3.5 w-3.5" />
                <span className="uppercase">{subtitleFontSize}</span>
              </button>

              <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--elevated)] text-xs">
                <button
                  type="button"
                  onClick={() => onChangeOffsetMs(-500)}
                  className="px-2 py-1 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] cursor-pointer"
                >
                  -0.5s
                </button>
                <button
                  type="button"
                  onClick={onResetOffsetMs}
                  className="border-x border-[var(--border)] px-2 py-1 font-mono text-[11px] text-[var(--text)] hover:bg-[var(--card)] cursor-pointer"
                >
                  {subtitleOffsetMs >= 0 ? "+" : ""}
                  {(subtitleOffsetMs / 1000).toFixed(1)}s
                </button>
                <button
                  type="button"
                  onClick={() => onChangeOffsetMs(500)}
                  className="px-2 py-1 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] cursor-pointer"
                >
                  +0.5s
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
