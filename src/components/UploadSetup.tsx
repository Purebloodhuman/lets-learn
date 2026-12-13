"use client";

import React, { useRef, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  GraduationCap,
  KeyRound,
  Play,
  Sparkles,
  Trash2,
  Upload,
  AlertCircle,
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
import { detectLanguageFromCues, parseSrt } from "@/lib/srt";

interface UploadSetupProps {
  apiKeySet: boolean;
  modelName: string;
  recentAnalyses: CachedAnalysis[];
  savedVocabCount: number;
  onOpenSettings: () => void;
  onOpenReview: () => void;
  onDeleteCache: (cacheKey: string) => void;
  onStartSession: (params: {
    videoFile: File;
    srtFile: File;
    srtText: string;
    cues: SubtitleCue[];
    sourceLang: SourceLanguage;
    cefrLevel: CefrLevel;
  }) => void;
}

export function UploadSetup({
  apiKeySet,
  modelName,
  recentAnalyses,
  savedVocabCount,
  onOpenSettings,
  onOpenReview,
  onDeleteCache,
  onStartSession,
}: UploadSetupProps) {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [srtFile, setSrtFile] = useState<File | null>(null);
  const [srtText, setSrtText] = useState<string>("");
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [sourceLang, setSourceLang] = useState<SourceLanguage>("ja");
  const [detectedLang, setDetectedLang] = useState<SourceLanguage | null>(null);
  const [cefrLevel, setCefrLevel] = useState<CefrLevel>("B1");
  const [error, setError] = useState<string | null>(null);

  const videoInputRef = useRef<HTMLInputElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);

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
    if (!videoFile || !srtFile || cues.length === 0) {
      setError("Please select both a video file and a valid .srt subtitle file.");
      return;
    }
    if (!apiKeySet) {
      onOpenSettings();
      return;
    }
    onStartSession({
      videoFile,
      srtFile,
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
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary)] text-white shadow-lg shadow-[#E11D48]/25">
            <Play className="h-5 w-5 fill-current" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text)]">
              Let&apos;s Learn
            </h1>
            <p className="text-xs text-[var(--muted)]">
              Interactive language immersion with Gemini-powered subtitles
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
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
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[var(--text)]">
              Load Video &amp; Subtitles
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Video plays 100% locally in your browser — only the .srt text is analyzed by Gemini.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--elevated)] px-3 py-1 text-xs text-[var(--muted)]">
            <Upload className="h-3.5 w-3.5 text-[#38BDF8]" />
            Drop both files anywhere here
          </span>
        </div>

        {/* File Pickers */}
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
                ? "English meanings & IPA readings · Single subtitle mode (no dual translation needed)."
                : `English meanings, ${
                    sourceLang === "zh" ? "Pinyin" : "Furigana + Romaji"
                  } readings & toggleable English dual subtitles.`}
            </p>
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
                    onClick={() => setCefrLevel(opt.level)}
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
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Clock className="h-4 w-4 text-[#38BDF8]" />
            <span>Cached Subtitle Analyses (Instant Reload)</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {recentAnalyses.map((item) => (
              <div
                key={item.cacheKey}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[var(--text)]">
                    {item.videoTitle}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                    <span className="uppercase">{item.sourceLang}</span>
                    <span>·</span>
                    <span>{item.cefrLevel}</span>
                    <span>·</span>
                    <span>{item.vocabulary.length} terms</span>
                    <span>·</span>
                    <span className="font-mono text-[11px]">{item.modelName}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteCache(item.cacheKey)}
                  title="Clear cached analysis"
                  className="rounded-lg p-1.5 text-[var(--muted)] transition-colors hover:bg-[var(--elevated)] hover:text-[#FB7185] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <BookOpen className="h-3.5 w-3.5" />
            Re-selecting the same .srt file with the same settings loads instantly from IndexedDB with zero API calls.
          </p>
        </section>
      )}
    </div>
  );
}
