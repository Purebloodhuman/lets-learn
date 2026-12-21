"use client";

import React, { useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  GraduationCap,
  KeyRound,
  Play,
  Puzzle,
  Sparkles,
  Trash2,
  Upload,
  Youtube,
} from "lucide-react";
import {
  CEFR_OPTIONS,
  LANGUAGE_OPTIONS,
  getCefrLevelsAtOrAbove,
  type CachedAnalysis,
  type CefrLevel,
  type SourceLanguage,
  type SubtitleCue,
} from "@/lib/types";
import { detectLanguageFromCues, formatTime, parseSrt } from "@/lib/srt";
import {
  extractYouTubeVideoId,
  serializeCuesForHash,
  type ExtensionYouTubePayload,
} from "@/lib/youtube";
import type { MediaSource } from "./VideoWorkspace";

interface UploadSetupProps {
  apiKeySet: boolean;
  modelName: string;
  cefrLevel: CefrLevel;
  includeBurmese: boolean;
  extensionConnected: boolean;
  pendingYouTubeImport: ExtensionYouTubePayload | null;
  recentAnalyses: CachedAnalysis[];
  savedVocabCount: number;
  onChangeCefrLevel: (level: CefrLevel) => void;
  onToggleBurmese: () => void;
  onOpenSettings: () => void;
  onOpenReview: () => void;
  onBackToLanding?: () => void;
  onDeleteCache: (cacheKey: string) => void;
  onOpenCachedSession: (cached: CachedAnalysis) => Promise<string | null>;
  onClearPendingImport: () => void;
  onStartSession: (params: {
    mediaSource: MediaSource;
    srtText: string;
    cues: SubtitleCue[];
    sourceLang: SourceLanguage;
    cefrLevel: CefrLevel;
    initialTimeMs?: number;
    modelName?: string;
    includeBurmese?: boolean;
    preserveGlobalSettings?: boolean;
  }) => void;
}

export function UploadSetup({
  apiKeySet,
  modelName,
  cefrLevel,
  includeBurmese,
  extensionConnected,
  pendingYouTubeImport,
  recentAnalyses,
  savedVocabCount,
  onChangeCefrLevel,
  onToggleBurmese,
  onOpenSettings,
  onOpenReview,
  onBackToLanding,
  onDeleteCache,
  onOpenCachedSession,
  onClearPendingImport,
  onStartSession,
}: UploadSetupProps) {
  const [sourceMode, setSourceMode] = useState<"local" | "youtube">(
    pendingYouTubeImport ? "youtube" : "youtube"
  );
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [srtFile, setSrtFile] = useState<File | null>(null);
  const [srtText, setSrtText] = useState<string>("");
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [ytUrlInput, setYtUrlInput] = useState<string>(
    pendingYouTubeImport
      ? `https://www.youtube.com/watch?v=${pendingYouTubeImport.videoId}`
      : ""
  );
  const [sourceLang, setSourceLang] = useState<SourceLanguage>(
    pendingYouTubeImport?.sourceLang ?? "ja"
  );
  const [detectedLang, setDetectedLang] = useState<SourceLanguage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openingCacheKey, setOpeningCacheKey] = useState<string | null>(null);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);

  const videoInputRef = useRef<HTMLInputElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const reattachVideoInputRef = useRef<HTMLInputElement>(null);
  const pendingReattachCacheRef = useRef<CachedAnalysis | null>(null);

  // Sync if extension delivers a pending import while on this screen
  React.useEffect(() => {
    if (!pendingYouTubeImport) return;
    setSourceMode("youtube");
    setYtUrlInput(`https://www.youtube.com/watch?v=${pendingYouTubeImport.videoId}`);
    setSourceLang(pendingYouTubeImport.sourceLang);
    if (pendingYouTubeImport.cefrLevel) {
      onChangeCefrLevel(pendingYouTubeImport.cefrLevel);
    }
    setError(null);
  }, [onChangeCefrLevel, pendingYouTubeImport]);

  async function handleSrtFile(file: File) {
    setError(null);
    try {
      const text = await file.text();
      const parsed = parseSrt(text);
      if (parsed.length === 0) {
        setError("Could not find valid subtitle cues in this .srt file.");
        return;
      }
      setSrtFile(file);
      setSrtText(text);
      setCues(parsed);
      const guessed = detectLanguageFromCues(parsed);
      setDetectedLang(guessed);
      setSourceLang(guessed);
    } catch {
      setError("Failed to read the selected .srt file.");
    }
  }

  function handleVideoFile(file: File) {
    setError(null);
    setSourceMode("local");
    setVideoFile(file);
  }

  function handleDropBoth(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".srt")) {
        void handleSrtFile(file);
      } else if (
        file.type.startsWith("video/") ||
        /\.(mp4|webm|mkv|mov|m4v)$/i.test(lower)
      ) {
        handleVideoFile(file);
      }
    }
  }

  function handleLaunch() {
    setError(null);

    if (sourceMode === "youtube") {
      // Case 1: Extension imported captions directly
      if (pendingYouTubeImport && pendingYouTubeImport.cues.length > 0) {
        if (!apiKeySet) {
          onOpenSettings();
          return;
        }
        onStartSession({
          mediaSource: {
            kind: "youtube",
            videoId: pendingYouTubeImport.videoId,
            title: pendingYouTubeImport.title,
            trackLabel: pendingYouTubeImport.trackLabel,
          },
          srtText: serializeCuesForHash(
            pendingYouTubeImport.videoId,
            pendingYouTubeImport.cues
          ),
          cues: pendingYouTubeImport.cues,
          sourceLang,
          cefrLevel,
        });
        return;
      }

      // Case 2: Manual YouTube URL + local .srt fallback
      const videoId = extractYouTubeVideoId(ytUrlInput);
      if (!videoId) {
        setError(
          "Use the Chrome/Edge Companion Extension on any YouTube video, or paste a valid YouTube URL + attach a local .srt file below."
        );
        return;
      }
      if (cues.length === 0) {
        setError(
          "Attach a .srt subtitle file for this YouTube URL, or click 'Open in Let's Learn' in the Chrome/Edge Companion Extension while watching on YouTube to auto-grab captions."
        );
        return;
      }
      if (!apiKeySet) {
        onOpenSettings();
        return;
      }
      onStartSession({
        mediaSource: {
          kind: "youtube",
          videoId,
          title: srtFile ? srtFile.name.replace(/\.[^.]+$/, "") : `YouTube (${videoId})`,
        },
        srtText: srtText || serializeCuesForHash(videoId, cues),
        cues,
        sourceLang,
        cefrLevel,
      });
      return;
    }

    // Local Video + SRT Mode
    if (!videoFile || !srtFile || cues.length === 0) {
      setError("Please select both a video file and a valid .srt subtitle file.");
      return;
    }
    if (!apiKeySet) {
      onOpenSettings();
      return;
    }
    onStartSession({
      mediaSource: { kind: "local", videoFile },
      srtText,
      cues,
      sourceLang,
      cefrLevel,
    });
  }

  return (
    <div
      className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-8 sm:px-6"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDropBoth}
    >
      {/* Header */}
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToLanding}
          title={onBackToLanding ? "Back to Let's Learn overview" : undefined}
          className={`flex items-center gap-3 text-left ${
            onBackToLanding ? "group cursor-pointer" : ""
          }`}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary)] text-white shadow-lg shadow-[#E11D48]/25 transition-transform group-hover:scale-[1.03]">
            <Play className="h-5 w-5 fill-current" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text)] group-hover:text-white">
              Let&apos;s Learn
            </h1>
            <p className="text-xs text-[var(--muted)]">
              Interactive language immersion with Gemini-powered subtitles
            </p>
          </div>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {savedVocabCount > 0 && (
            <button
              type="button"
              onClick={onOpenReview}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:border-[#38BDF8]/60 hover:bg-[var(--elevated)] cursor-pointer"
            >
              <GraduationCap className="h-4 w-4 text-[#38BDF8]" />
              Review Deck ({savedVocabCount})
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
              apiKeySet
                ? "border-[var(--border)] bg-[var(--card)] text-[var(--text)] hover:border-[#534377]"
                : "border-[var(--primary)] bg-[var(--primary)]/15 text-[#FFE4E6] hover:bg-[var(--primary)]/25"
            }`}
          >
            <KeyRound className="h-4 w-4 text-[#FB7185]" />
            <span>{apiKeySet ? modelName : "Set Gemini API Key"}</span>
          </button>
        </div>
      </header>

      {/* Main Setup Card */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-2xl shadow-black/40">
        {/* Source Mode Switcher */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setSourceMode("youtube");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition-colors cursor-pointer ${
                sourceMode === "youtube"
                  ? "bg-[var(--primary)] text-white"
                  : "text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              <Youtube className="h-4 w-4" />
              YouTube Video
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode("local");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition-colors cursor-pointer ${
                sourceMode === "local"
                  ? "bg-[var(--primary)] text-white"
                  : "text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              <Film className="h-4 w-4" />
              Local Video + SRT
            </button>
          </div>

          {sourceMode === "youtube" ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                extensionConnected
                  ? "border-[#4ADE80]/40 bg-[#4ADE80]/10 text-[#4ADE80]"
                  : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)]"
              }`}
            >
              <Puzzle className="h-3.5 w-3.5" />
              {extensionConnected
                ? "Companion Extension Connected"
                : "Extension Not Detected (Load extension/ unpacked)"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--elevated)] px-3 py-1 text-xs text-[var(--muted)]">
              <Upload className="h-3.5 w-3.5 text-[#38BDF8]" />
              Drop both files anywhere here
            </span>
          )}
        </div>

        {/* YOUTUBE SOURCE MODE */}
        {sourceMode === "youtube" ? (
          <div className="space-y-4">
            {pendingYouTubeImport ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#4ADE80]/50 bg-[#4ADE80]/10 p-4">
                <div className="flex items-start gap-3 min-w-0">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#4ADE80]" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[var(--text)]">
                      {pendingYouTubeImport.title}
                    </div>
                    <div className="mt-0.5 text-xs text-[#C9C1DC]">
                      Imported via Companion Extension ·{" "}
                      <strong>{pendingYouTubeImport.cues.length}</strong> subtitle lines
                      {pendingYouTubeImport.trackLabel
                        ? ` (${pendingYouTubeImport.trackLabel})`
                        : ""}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearPendingImport}
                  className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  Clear
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--elevated)]/60 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                      <Puzzle className="h-4 w-4 text-[#FB7185]" />
                      One-Click YouTube Import (Zero Rate-Limit Blocks)
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--muted)]">
                      Install the bundled <code className="text-[#E0F2FE]">extension/</code> folder in Chrome or Edge (
                      <code className="text-[#E0F2FE]">chrome://extensions</code> → Developer mode →{" "}
                      <strong>Load unpacked</strong>), then open any YouTube video and click{" "}
                      <strong className="text-[#FFE4E6]">Learn in Let&apos;s Learn</strong>. Captions are grabbed directly from your browser session and sent straight here!
                    </p>
                  </div>
                </div>

                {/* Manual YouTube URL + SRT Fallback */}
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-12">
                  <div className="sm:col-span-7">
                    <label
                      htmlFor="yt-url-input"
                      className="mb-1 block text-xs font-medium text-[var(--muted)]"
                    >
                      Or paste a YouTube URL (with local .srt fallback)
                    </label>
                    <input
                      id="yt-url-input"
                      type="text"
                      value={ytUrlInput}
                      onChange={(e) => {
                        setYtUrlInput(e.target.value);
                        setError(null);
                      }}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3.5 py-2.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)]/60 focus:border-[var(--primary)] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="mb-1 block text-xs font-medium text-[var(--muted)]">
                      Optional Local .SRT (for videos without YT captions)
                    </label>
                    <button
                      type="button"
                      onClick={() => srtInputRef.current?.click()}
                      className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                        srtFile
                          ? "border-[#38BDF8]/60 bg-[#38BDF8]/10 text-[#E0F2FE]"
                          : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5 text-[#38BDF8]" />
                      <span className="truncate">
                        {srtFile ? `${srtFile.name} (${cues.length} lines)` : "Attach .srt file"}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* LOCAL VIDEO + SRT MODE */
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Video Picker */}
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className={`group flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
                videoFile
                  ? "border-[#4ADE80]/50 bg-[#4ADE80]/5"
                  : "border-[var(--border)] bg-[var(--elevated)]/60 hover:border-[#FB7185]/70 hover:bg-[var(--elevated)]"
              }`}
            >
              <div
                className={`mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl ${
                  videoFile
                    ? "bg-[#4ADE80]/15 text-[#4ADE80]"
                    : "bg-[var(--card)] text-[#FB7185]"
                }`}
              >
                {videoFile ? <CheckCircle2 className="h-6 w-6" /> : <Film className="h-6 w-6" />}
              </div>
              <div className="text-sm font-semibold text-[var(--text)]">
                {videoFile ? videoFile.name : "Select Video File"}
              </div>
              <div className="mt-1 text-xs text-[var(--muted)]">
                {videoFile
                  ? `${(videoFile.size / (1024 * 1024)).toFixed(1)} MB · Ready locally`
                  : "MP4, WebM, MOV, or MKV"}
              </div>
            </button>

            {/* SRT Picker */}
            <button
              type="button"
              onClick={() => srtInputRef.current?.click()}
              className={`group flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
                srtFile
                  ? "border-[#38BDF8]/60 bg-[#38BDF8]/5"
                  : "border-[var(--border)] bg-[var(--elevated)]/60 hover:border-[#38BDF8]/70 hover:bg-[var(--elevated)]"
              }`}
            >
              <div
                className={`mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl ${
                  srtFile
                    ? "bg-[#38BDF8]/15 text-[#38BDF8]"
                    : "bg-[var(--card)] text-[#38BDF8]"
                }`}
              >
                {srtFile ? <CheckCircle2 className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
              </div>
              <div className="text-sm font-semibold text-[var(--text)]">
                {srtFile ? srtFile.name : "Select .SRT Subtitle"}
              </div>
              <div className="mt-1 text-xs text-[var(--muted)]">
                {srtFile
                  ? `${cues.length} subtitle lines parsed`
                  : "Standard UTF-8 .srt file"}
              </div>
            </button>
          </div>
        )}

        {/* Hidden Shared File Inputs */}
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*,.mp4,.webm,.mkv,.mov,.m4v"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleVideoFile(f);
          }}
        />
        <input
          ref={srtInputRef}
          type="file"
          accept=".srt,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleSrtFile(f);
          }}
        />

        {/* Language & Difficulty Controls */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Source Language */}
          <div className="space-y-2.5 lg:col-span-5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--text)]">
                Video Language
              </span>
              {detectedLang && (
                <span className="text-xs text-[#38BDF8]">
                  Auto-detected from .srt
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {LANGUAGE_OPTIONS.map((lang) => {
                const active = sourceLang === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => setSourceLang(lang.code)}
                    className={`rounded-xl border px-3 py-2.5 text-center transition-colors cursor-pointer ${
                      active
                        ? "border-[var(--primary)] bg-[var(--primary)]/15 text-white"
                        : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <div className="text-sm font-semibold">{lang.label}</div>
                    <div className="mt-0.5 text-xs opacity-80">{lang.nativeLabel}</div>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[var(--muted)]">
              {sourceLang === "en"
                ? includeBurmese
                  ? "English + Burmese meanings, IPA readings & toggleable Burmese dual subtitles."
                  : "English meanings & IPA readings · Single subtitle mode (no dual translation needed)."
                : `English${includeBurmese ? " + Burmese" : ""} meanings, ${
                    sourceLang === "zh" ? "Pinyin" : "Furigana + Romaji"
                  } readings & toggleable ${
                    includeBurmese ? "English + Burmese" : "English"
                  } dual subtitles.`}
            </p>

            {/* Optional Burmese Second Explanation Language Toggle */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--elevated)]/70 px-3 py-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text)]">
                  + Burmese (<span className="myanmar-text">မြန်မာ</span>) Meaning
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  Optional 2nd language alongside English (adapts tone to video context)
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={includeBurmese}
                onClick={onToggleBurmese}
                className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  includeBurmese ? "bg-[#FBBF24]" : "bg-[#342A4A]"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#100D16] transition-transform ${
                    includeBurmese ? "translate-x-5" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* CEFR Difficulty */}
          <div className="space-y-2.5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--text)]">
                Your Difficulty Level (CEFR)
              </span>
              <span className="text-xs text-[#38BDF8]">
                Includes {getCefrLevelsAtOrAbove(cefrLevel).join(", ")} (strict {cefrLevel}+)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CEFR_OPTIONS.map((opt) => {
                const active = cefrLevel === opt.level;
                const eqHint =
                  sourceLang === "zh"
                    ? opt.zhHint
                    : sourceLang === "ja"
                      ? opt.jaHint
                      : null;
                return (
                  <button
                    key={opt.level}
                    type="button"
                    onClick={() => onChangeCefrLevel(opt.level)}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? "border-[#38BDF8] bg-[#38BDF8]/15"
                        : "border-[var(--border)] bg-[var(--elevated)] hover:border-[#534377]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-bold text-[var(--text)]">
                        {opt.level}
                      </span>
                      {eqHint && (
                        <span className="rounded bg-[var(--card)] px-1.5 py-0.5 text-[11px] text-[var(--muted)]">
                          {eqHint}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-medium text-[#E0F2FE]">
                      {opt.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-4 py-2.5 text-xs text-[#FFE4E6]">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#FB7185]" />
            <span>{error}</span>
          </div>
        )}

        {/* Start CTA */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-5">
          <div className="flex items-center gap-4 text-xs text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#38BDF8]" />
              Vocabulary word
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#FB7185]" />
              Idiom / Phrasal verb
            </span>
          </div>

          <button
            type="button"
            onClick={handleLaunch}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#E11D48]/25 transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            {apiKeySet ? "Start Learning Session" : "Set API Key & Start"}
          </button>
        </div>
      </div>

      {/* Cached Analyses Section */}
      {recentAnalyses.length > 0 && (
        <section className="mt-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <Clock className="h-4 w-4 text-[#38BDF8]" />
              <span>Cached Videos (Click to Resume)</span>
            </div>
            <span className="text-xs text-[var(--muted)]">
              Instant reopen — no re-upload or Gemini calls needed
            </span>
          </div>

          {cacheNotice && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-3.5 py-2 text-xs text-[#FEF3C7]">
              <AlertCircle className="h-4 w-4 shrink-0 text-[#FBBF24]" />
              <span>{cacheNotice}</span>
            </div>
          )}

          <input
            ref={reattachVideoInputRef}
            type="file"
            accept="video/*,.mp4,.webm,.mkv,.mov,.m4v"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              const cached = pendingReattachCacheRef.current;
              e.target.value = "";
              if (!f || !cached || !cached.cues?.length) return;
              pendingReattachCacheRef.current = null;
              setCacheNotice(null);
              onStartSession({
                mediaSource: { kind: "local", videoFile: f },
                srtText: cached.srtText || "",
                cues: cached.cues,
                sourceLang: cached.sourceLang,
                cefrLevel: cached.cefrLevel,
                initialTimeMs: cached.lastTimeMs,
                modelName: cached.modelName,
                includeBurmese: Boolean(cached.includeBurmese),
                preserveGlobalSettings: true,
              });
            }}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {recentAnalyses.map((item) => {
              const isYouTube =
                item.sourceKind === "youtube" &&
                Boolean(item.youtubeVideoId) &&
                Boolean(item.cues?.length);
              const isLocalReady =
                item.sourceKind === "local" &&
                Boolean(item.hasStoredVideo) &&
                Boolean(item.cues?.length);
              const isOneClickReady = isYouTube || isLocalReady;
              const isOpening = openingCacheKey === item.cacheKey;

              return (
                <div
                  key={item.cacheKey}
                  className="group flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] transition-colors hover:border-[#38BDF8]/60 hover:bg-[var(--elevated)]/60"
                >
                  <button
                    type="button"
                    disabled={isOpening}
                    onClick={async () => {
                      setCacheNotice(null);
                      setOpeningCacheKey(item.cacheKey);
                      try {
                        const msg = await onOpenCachedSession(item);
                        if (msg === "NEEDS_LOCAL_VIDEO" && item.cues?.length) {
                          pendingReattachCacheRef.current = item;
                          setCacheNotice(
                            "This video was too large to cache locally — pick the video file to resume instantly with your cached subtitles."
                          );
                          reattachVideoInputRef.current?.click();
                        } else if (msg) {
                          setCacheNotice(msg);
                        }
                      } finally {
                        setOpeningCacheKey(null);
                      }
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left cursor-pointer disabled:opacity-60"
                  >
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        isOneClickReady
                          ? "bg-[var(--primary)]/15 text-[#FB7185] group-hover:bg-[var(--primary)] group-hover:text-white"
                          : "bg-[var(--elevated)] text-[var(--muted)]"
                      } transition-colors`}
                    >
                      {isYouTube ? (
                        <Youtube className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4 fill-current" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-[var(--text)]">
                        {item.videoTitle}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                        <span className="uppercase">{item.sourceLang}</span>
                        <span>·</span>
                        <span>{item.cefrLevel}+</span>
                        {item.includeBurmese && (
                          <>
                            <span>·</span>
                            <span className="text-[#FDE68A]">+MY</span>
                          </>
                        )}
                        <span>·</span>
                        <span>{item.vocabulary.length} terms</span>
                        {item.lastTimeMs && item.lastTimeMs > 2000 ? (
                          <>
                            <span>·</span>
                            <span className="text-[#38BDF8]">
                              {formatTime(item.lastTimeMs)}
                            </span>
                          </>
                        ) : null}
                        {!isOneClickReady && (
                          <>
                            <span>·</span>
                            <span className="text-[#FBBF24]">Re-load once to enable 1-click</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteCache(item.cacheKey);
                    }}
                    title="Delete cached video & analysis"
                    className="mr-2 rounded-lg p-1.5 text-[var(--muted)] transition-colors hover:bg-[var(--card)] hover:text-[#FB7185] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <BookOpen className="h-3.5 w-3.5" />
            Both YouTube videos and local videos (up to 500 MB) are cached in IndexedDB for 1-click resume.
          </p>
        </section>
      )}
    </div>
  );
}
