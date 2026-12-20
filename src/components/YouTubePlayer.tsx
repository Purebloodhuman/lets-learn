"use client";

import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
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
  getVolume?: () => number;
  setVolume?: (volume: number) => void;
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
          playerVars?: Record<string, string | number | undefined>;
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
  onLookupWord: (
    word: string,
    cue: SubtitleCue,
    options?: { exactSelection?: boolean }
  ) => void;
  onPauseForSelection?: () => void;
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
      onPauseForSelection,
    },
    ref
  ) {
    const cinemaRef = useRef<HTMLDivElement>(null);
    const mountRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const restoreOnInitRef = useRef<{ timeSec: number; wasPlaying: boolean } | null>(null);
    const prevVideoIdRef = useRef(videoId);
    const speedRef = useRef(1.0);
    const mutedRef = useRef(false);
    const volumeRef = useRef(100);
    const lastVolumeRef = useRef(100);

    const [ready, setReady] = useState(false);
    const [speed, setSpeed] = useState(1.0);
    const [muted, setMuted] = useState(false);
    const [volume, setVolume] = useState(100);
    const [showYtControls, setShowYtControls] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [embedError, setEmbedError] = useState<string | null>(null);

    useEffect(() => {
      try {
        const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
        if (raw !== null) {
          const parsed = Math.max(0, Math.min(100, Math.round(Number(raw))));
          if (Number.isFinite(parsed)) {
            setVolume(parsed);
            volumeRef.current = parsed;
            if (parsed > 0) lastVolumeRef.current = parsed;
            if (parsed === 0) {
              setMuted(true);
              mutedRef.current = true;
            }
          }
        }
      } catch {
        // Ignore storage errors
      }
    }, []);

    useEffect(() => {
      speedRef.current = speed;
    }, [speed]);

    useEffect(() => {
      mutedRef.current = muted;
    }, [muted]);

    useEffect(() => {
      volumeRef.current = volume;
      if (volume > 0) lastVolumeRef.current = volume;
    }, [volume]);

    useEffect(() => {
      const onFsChange = () => {
        setIsFullscreen(Boolean(document.fullscreenElement));
      };
      document.addEventListener("fullscreenchange", onFsChange);
      return () => document.removeEventListener("fullscreenchange", onFsChange);
    }, []);

    // Initialize official YouTube IFrame Player
    useEffect(() => {
      if (prevVideoIdRef.current !== videoId) {
        prevVideoIdRef.current = videoId;
        restoreOnInitRef.current = null;
      }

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
            controls: showYtControls ? 1 : 0,
            disablekb: showYtControls ? 0 : 1,
            fs: showYtControls ? 1 : 0,
            cc_load_policy: 0,
            modestbranding: 1,
            rel: 0,
            iv_load_policy: 3,
            playsinline: 1,
            mute: 0,
            enablejsapi: 1,
            origin:
              typeof window !== "undefined" ? window.location.origin : undefined,
          },
          events: {
            onReady: (ev) => {
              if (disposed) return;
              setReady(true);
              const dur = ev.target.getDuration();
              if (dur > 0) onDurationMs(dur * 1000);
              if (speedRef.current !== 1.0) {
                ev.target.setPlaybackRate(speedRef.current);
              }
              if (mutedRef.current || volumeRef.current === 0) {
                ev.target.mute();
              } else {
                ev.target.unMute();
                ev.target.setVolume?.(volumeRef.current);
              }
              const restore = restoreOnInitRef.current;
              if (restore) {
                restoreOnInitRef.current = null;
                if (restore.timeSec > 0.5) {
                  ev.target.seekTo(restore.timeSec, true);
                  onTimeUpdateMs(restore.timeSec * 1000);
                }
                if (restore.wasPlaying) {
                  if (!mutedRef.current) {
                    ev.target.unMute();
                  }
                  ev.target.playVideo();
                }
              }
            },
            onStateChange: (ev) => {
              if (disposed) return;
              const playing = ev.data === 1;
              onPlayStateChange(playing);
              if (playing && !mutedRef.current && volumeRef.current > 0) {
                try {
                  if (ev.target.isMuted?.()) {
                    ev.target.unMute();
                  }
                  ev.target.setVolume?.(volumeRef.current);
                } catch {
                  // Ignore transient player state errors
                }
                // If browser policy still forced mute, keep our UI icon accurate
                setTimeout(() => {
                  if (disposed) return;
                  try {
                    if (!mutedRef.current && volumeRef.current > 0 && ev.target.isMuted?.()) {
                      ev.target.unMute();
                      ev.target.setVolume?.(volumeRef.current);
                      if (ev.target.isMuted?.()) {
                        setMuted(true);
                      }
                    }
                  } catch {
                    // Ignore
                  }
                }, 200);
              }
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
    }, [onDurationMs, onPlayStateChange, onTimeUpdateMs, showYtControls, videoId]);

    // Poll current time cleanly every 120ms while playing for tight subtitle sync
    useEffect(() => {
      if (!ready || !isPlaying) return;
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
    }, [isPlaying, onTimeUpdateMs, ready]);

    function playWithAudio(p: YTPlayerInstance) {
      if (!mutedRef.current && volumeRef.current > 0) {
        try {
          p.unMute();
          p.setVolume?.(volumeRef.current);
        } catch {
          // Ignore
        }
      }
      p.playVideo();
      if (!mutedRef.current && volumeRef.current > 0) {
        try {
          p.unMute();
          p.setVolume?.(volumeRef.current);
        } catch {
          // Ignore
        }
      }
    }

    useImperativeHandle(
      ref,
      () => ({
        play: () => {
          const p = playerRef.current;
          if (p) playWithAudio(p);
        },
        pause: () => playerRef.current?.pauseVideo(),
        togglePlay: () => {
          const p = playerRef.current;
          if (!p) return;
          if (p.getPlayerState() === 1) {
            p.pauseVideo();
          } else {
            playWithAudio(p);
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
      volumeRef.current = clamped;
      persistVolume(clamped);

      const p = playerRef.current;
      if (clamped === 0) {
        setMuted(true);
        mutedRef.current = true;
        p?.setVolume?.(0);
        p?.mute();
      } else {
        lastVolumeRef.current = clamped;
        setMuted(false);
        mutedRef.current = false;
        p?.unMute();
        p?.setVolume?.(clamped);
      }
    }

    function handleToggleMute() {
      const p = playerRef.current;
      const actuallyMuted = muted || volume === 0 || Boolean(p?.isMuted?.());
      if (actuallyMuted) {
        const restoreVol = lastVolumeRef.current > 0 ? lastVolumeRef.current : 100;
        setVolume(restoreVol);
        volumeRef.current = restoreVol;
        setMuted(false);
        mutedRef.current = false;
        persistVolume(restoreVol);
        p?.unMute();
        p?.setVolume?.(restoreVol);
      } else {
        if (volume > 0) lastVolumeRef.current = volume;
        setMuted(true);
        mutedRef.current = true;
        p?.mute();
      }
    }

    function handleTogglePlay() {
      const p = playerRef.current;
      if (!p) return;
      if (p.getPlayerState() === 1) {
        p.pauseVideo();
      } else {
        playWithAudio(p);
      }
    }

    function handleFullscreen() {
      const el = cinemaRef.current;
      if (!el) return;
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        void el.requestFullscreen();
      }
    }

    function handleToggleYtControls() {
      const p = playerRef.current;
      if (p) {
        try {
          restoreOnInitRef.current = {
            timeSec: p.getCurrentTime() || 0,
            wasPlaying: p.getPlayerState() === 1,
          };
        } catch {
          restoreOnInitRef.current = {
            timeSec: currentTimeMs / 1000,
            wasPlaying: isPlaying,
          };
        }
      }
      setShowYtControls((prev) => !prev);
    }

    const progressPct =
      durationMs > 0 ? Math.min(100, (currentTimeMs / durationMs) * 100) : 0;

    return (
      <div className="flex flex-col gap-3">
        {/* Unified Cinema Frame: YouTube IFrame + Docked Interactive Subtitles */}
        <div
          ref={cinemaRef}
          className={`flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[#09070E] shadow-2xl ${
            isFullscreen ? "h-screen w-screen rounded-none border-0" : ""
          }`}
        >
          <div
            className={`relative w-full bg-black ${
              isFullscreen ? "min-h-0 flex-1" : "aspect-video"
            }`}
          >
            <div ref={mountRef} className="h-full w-full" />

            {/* Clean transparent click shield: prevents YouTube's hover/pause overlay buttons from covering the video and keeps Space/arrow keyboard shortcuts focused in the app */}
            {!showYtControls && !embedError && (
              <div
                onClick={handleTogglePlay}
                onDoubleClick={handleFullscreen}
                role="button"
                tabIndex={-1}
                aria-label={isPlaying ? "Pause video" : "Play video"}
                className="absolute inset-0 z-10 cursor-pointer bg-transparent"
              />
            )}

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
          <div className="relative z-20 flex min-h-[82px] items-center justify-center border-t border-[var(--border)] bg-[#0B0812] px-3 py-3">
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
                onPauseForSelection={onPauseForSelection}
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
                onClick={handleTogglePlay}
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

              <button
                type="button"
                onClick={handleFullscreen}
                title={isFullscreen ? "Exit fullscreen" : "Fullscreen (with interactive subtitles)"}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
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

              <button
                type="button"
                onClick={handleToggleYtControls}
                title={
                  showYtControls
                    ? "Hide YouTube's built-in overlay controls (Clean View)"
                    : "Temporarily show YouTube's native UI (e.g. for video quality settings)"
                }
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
                  showYtControls
                    ? "border-[#FB7185]/60 bg-[#FB7185]/15 text-[#FFE4E6]"
                    : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>YT UI</span>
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
