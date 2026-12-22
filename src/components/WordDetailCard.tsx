"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Loader2,
  Pin,
  Radio,
  RefreshCw,
  Sparkles,
  Volume2,
} from "lucide-react";
import { isTtsSupported, speakText } from "@/lib/tts";
import type { SourceLanguage, SubtitleCue, VocabEntry } from "@/lib/types";

interface WordDetailCardProps {
  selectedVocab: VocabEntry | null;
  selectedCue: SubtitleCue | null;
  vocabInActiveCue: VocabEntry[];
  activeCue: SubtitleCue | null;
  sourceLang: SourceLanguage;
  isSaved: boolean;
  liveSync: boolean;
  onToggleLiveSync: () => void;
  lookingUpWord: string | null;
  lookupError: string | null;
  onRetryLookup?: () => void;
  onToggleSave: (vocab: VocabEntry, cueText: string) => void;
  onPickVocab: (vocab: VocabEntry, cue: SubtitleCue) => void;
}

export function WordDetailCard({
  selectedVocab,
  selectedCue,
  vocabInActiveCue,
  activeCue,
  sourceLang,
  isSaved,
  liveSync,
  onToggleLiveSync,
  lookingUpWord,
  lookupError,
  onRetryLookup,
  onToggleSave,
  onPickVocab,
}: WordDetailCardProps) {
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const ttsAvailable = isTtsSupported();

  function handleSpeak(text: string, rate: number, key: string) {
    setSpeakingKey(key);
    const ok = speakText(text, sourceLang, {
      rate,
      onEnd: () => setSpeakingKey((cur) => (cur === key ? null : cur)),
    });
    if (!ok) setSpeakingKey(null);
  }

  if (lookingUpWord) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#38BDF8]" />
        <div>
          <p className="text-sm font-medium text-[var(--text)]">
            Analyzing &ldquo;{lookingUpWord}&rdquo; in context...
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Asking Gemini for contextual meaning, reading &amp; example
          </p>
        </div>
      </div>
    );
  }

  if (lookupError) {
    return (
      <div className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 p-4 text-xs text-[#FFE4E6]">
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FB7185]" />
          <div className="space-y-2">
            <p className="font-medium">Word lookup failed</p>
            <p className="text-[#FFE4E6]/85">{lookupError}</p>
            {onRetryLookup && (
              <button
                type="button"
                onClick={onRetryLookup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FB7185]/50 bg-[#1A1525] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#251E35] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Lookup
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!selectedVocab) {
    return (
      <div className="space-y-4 py-4">
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--elevated)]/50 p-5 text-center">
          <Sparkles className="mx-auto mb-2 h-6 w-6 text-[#FB7185]" />
          <p className="text-sm font-medium text-[var(--text)]">
            Click any word in the subtitle
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
            <span className="text-[#38BDF8]">Sky</span> highlights are vocabulary words,{" "}
            <span className="text-[#FB7185]">Rose</span> highlights are idioms &amp; phrasal verbs. You can also click any unhighlighted word for instant AI lookup.
          </p>
        </div>

        {activeCue && vocabInActiveCue.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              Highlighted in current line
            </div>
            <div className="space-y-1.5">
              {vocabInActiveCue.map((v) => {
                const isIdiom = v.category === "idiom";
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onPickVocab(v, activeCue)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-3 py-2 text-left transition-colors hover:border-[#534377] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span
                        className={`text-sm font-semibold ${
                          isIdiom ? "text-[#FB7185]" : "text-[#38BDF8]"
                        }`}
                      >
                        {v.lemma}
                      </span>
                      <p className="truncate text-xs text-[var(--muted)]">
                        {v.contextualMeaning}
                      </p>
                    </div>
                    <span className="shrink-0 rounded bg-[var(--card)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                      {v.cefrLevel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  const isIdiom = selectedVocab.category === "idiom";
  const cueText = selectedCue?.text || activeCue?.text || selectedVocab.surfaceForm;

  return (
    <div className="space-y-4">
      {/* Sticky Live Sync Bar + Current Line Terms Strip (stays pinned while scrolling Details) */}
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 border-b border-[var(--border)] bg-[var(--card)]/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            <span
              className={`h-2 w-2 rounded-full ${
                liveSync ? "bg-[#4ADE80]" : "bg-[var(--muted)]/60"
              }`}
            />
            {activeCue && vocabInActiveCue.length > 0
              ? `In Line #${activeCue.id}`
              : liveSync
                ? "Live Sync On"
                : "Pinned"}
          </span>

          <button
            type="button"
            onClick={onToggleLiveSync}
            title={
              liveSync
                ? "Auto-updates to new highlighted words while playing (click to pin current word)"
                : "Current word is pinned (click to auto-follow new words while playing)"
            }
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
              liveSync
                ? "border-[#4ADE80]/40 bg-[#4ADE80]/12 text-[#4ADE80]"
                : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            {liveSync ? (
              <>
                <Radio className="h-3 w-3" />
                <span>Auto-follow</span>
              </>
            ) : (
              <>
                <Pin className="h-3 w-3" />
                <span>Pinned</span>
              </>
            )}
          </button>
        </div>

        {activeCue && vocabInActiveCue.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {vocabInActiveCue.map((v) => {
              const vIsIdiom = v.category === "idiom";
              const isCurrent = v.id === selectedVocab.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onPickVocab(v, activeCue)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold transition-colors cursor-pointer ${
                    isCurrent
                      ? vIsIdiom
                        ? "border-[#FB7185] bg-[#FB7185]/25 text-[#FFE4E6]"
                        : "border-[#38BDF8] bg-[#38BDF8]/25 text-[#E0F2FE]"
                      : vIsIdiom
                        ? "border-[#FB7185]/35 bg-[#FB7185]/10 text-[#FB7185] hover:bg-[#FB7185]/20"
                        : "border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8] hover:bg-[#38BDF8]/20"
                  }`}
                >
                  <span>{v.lemma}</span>
                  <span className="text-[10px] opacity-75">{v.cefrLevel}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Headword + Badges */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-bold text-[var(--text)]">
              {selectedVocab.lemma}
            </h3>
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                isIdiom
                  ? "bg-[#FB7185]/20 text-[#FB7185]"
                  : "bg-[#38BDF8]/20 text-[#38BDF8]"
              }`}
            >
              {isIdiom ? "Idiom / Phrase" : "Word"} · {selectedVocab.cefrLevel}
            </span>
          </div>

          {selectedVocab.surfaceForm.toLowerCase() !==
            selectedVocab.lemma.toLowerCase() && (
            <div className="mt-1 text-xs text-[var(--muted)]">
              In subtitle:{" "}
              <span className="rounded bg-[var(--elevated)] px-1.5 py-0.5 text-[var(--text)]">
                {selectedVocab.surfaceForm}
              </span>
            </div>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
            {selectedVocab.reading && (
              <span className="font-mono text-[#E0F2FE]">
                {selectedVocab.reading}
              </span>
            )}
            <span>·</span>
            <span>{selectedVocab.partOfSpeech}</span>
          </div>
        </div>

        {/* Save Button */}
        <button
          type="button"
          onClick={() => onToggleSave(selectedVocab, cueText)}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            isSaved
              ? "border-[#4ADE80]/40 bg-[#4ADE80]/15 text-[#4ADE80]"
              : "border-[var(--border)] bg-[var(--elevated)] text-[var(--text)] hover:border-[#4ADE80]/50"
          }`}
        >
          {isSaved ? (
            <>
              <BookmarkCheck className="h-3.5 w-3.5" />
              Saved
            </>
          ) : (
            <>
              <Bookmark className="h-3.5 w-3.5" />
              Save
            </>
          )}
        </button>
      </div>

      {/* TTS Audio Controls for Headword */}
      {ttsAvailable && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleSpeak(selectedVocab.lemma, 1.0, "word-1x")}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              speakingKey === "word-1x"
                ? "border-[#38BDF8] bg-[#38BDF8]/20 text-[#E0F2FE]"
                : "border-[var(--border)] bg-[var(--elevated)] text-[var(--text)] hover:border-[#534377]"
            }`}
          >
            <Volume2 className="h-3.5 w-3.5 text-[#38BDF8]" />
            Pronounce (1x)
          </button>
          <button
            type="button"
            onClick={() => handleSpeak(selectedVocab.lemma, 0.72, "word-slow")}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              speakingKey === "word-slow"
                ? "border-[#38BDF8] bg-[#38BDF8]/20 text-[#E0F2FE]"
                : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            <Volume2 className="h-3.5 w-3.5" />
            Slow (0.75x)
          </button>
        </div>
      )}

      {/* Contextual Meaning */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--elevated)] p-3.5">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
          Contextual Meaning
        </div>
        <p className="text-sm leading-relaxed text-[var(--text)]">
          {selectedVocab.contextualMeaning}
        </p>

        {selectedVocab.burmeseMeaning && (
          <div className="mt-2.5 border-t border-[var(--border)] pt-2.5">
            <span className="mb-0.5 inline-block rounded bg-[#FBBF24]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[#FDE68A]">
              မြန်မာ (Burmese)
            </span>
            <p className="myanmar-text mt-1 text-sm text-[#FEF3C7]">
              {selectedVocab.burmeseMeaning}
            </p>
          </div>
        )}

        {selectedVocab.literalMeaning && (
          <div className="mt-2.5 border-t border-[var(--border)] pt-2 text-xs text-[var(--muted)]">
            <span className="font-semibold text-[#FFE4E6]">Literal:</span>{" "}
            {selectedVocab.literalMeaning}
          </div>
        )}

        {selectedVocab.usageNote && (
          <div className="mt-2 border-t border-[var(--border)] pt-2 text-xs text-[var(--muted)]">
            <span className="font-semibold text-[#E0F2FE]">Usage note:</span>{" "}
            {selectedVocab.usageNote}
          </div>
        )}
      </div>

      {/* Example Sentence */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--elevated)]/60 p-3.5 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            Example Sentence
          </span>
          {ttsAvailable && (
            <button
              type="button"
              onClick={() =>
                handleSpeak(selectedVocab.exampleSentence.target, 0.95, "ex")
              }
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs text-[#38BDF8] hover:bg-[var(--elevated)] cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" />
              Listen
            </button>
          )}
        </div>
        <p className="text-sm font-medium leading-relaxed text-[var(--text)]">
          {selectedVocab.exampleSentence.target}
        </p>
        {selectedVocab.exampleSentence.reading && (
          <p className="font-mono text-xs text-[var(--muted)]">
            {selectedVocab.exampleSentence.reading}
          </p>
        )}
        {selectedVocab.exampleSentence.english && (
          <p className="text-xs leading-relaxed text-[#C9C1DC]">
            {selectedVocab.exampleSentence.english}
          </p>
        )}
        {selectedVocab.exampleSentence.burmese && (
          <p className="myanmar-text text-xs text-[#FDE68A]">
            {selectedVocab.exampleSentence.burmese}
          </p>
        )}
      </div>

      {/* Source Line Context */}
      {selectedCue && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 px-3 py-2.5 text-xs">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            From Subtitle Line #{selectedCue.id}
          </div>
          <p className="text-[var(--text)]/90">{selectedCue.text}</p>
        </div>
      )}
    </div>
  );
}
