"use client";

import React, { useMemo } from "react";
import { Loader2 } from "lucide-react";
import { tokenizeSubtitleLine } from "@/lib/tokenizer";
import type { SourceLanguage, SubtitleCue, VocabEntry } from "@/lib/types";

interface SubtitleOverlayProps {
  cue: SubtitleCue | null;
  vocabForCue: VocabEntry[];
  dualTranslation?: string;
  burmeseTranslation?: string;
  sourceLang: SourceLanguage;
  includeBurmese: boolean;
  showDualSubtitles: boolean;
  blurDualSubtitles: boolean;
  fontSize: "sm" | "md" | "lg";
  selectedVocabId: string | null;
  lookingUpWord: string | null;
  onSelectVocab: (vocab: VocabEntry, cue: SubtitleCue) => void;
  onLookupWord: (word: string, cue: SubtitleCue) => void;
}

const FONT_SIZE_CLASS: Record<"sm" | "md" | "lg", string> = {
  sm: "text-base sm:text-lg",
  md: "text-lg sm:text-xl",
  lg: "text-xl sm:text-2xl",
};

export function SubtitleOverlay({
  cue,
  vocabForCue,
  dualTranslation,
  burmeseTranslation,
  sourceLang,
  includeBurmese,
  showDualSubtitles,
  blurDualSubtitles,
  fontSize,
  selectedVocabId,
  lookingUpWord,
  onSelectVocab,
  onLookupWord,
}: SubtitleOverlayProps) {
  const segments = useMemo(() => {
    if (!cue) return [];
    return tokenizeSubtitleLine(cue.text, vocabForCue, sourceLang);
  }, [cue, vocabForCue, sourceLang]);

  if (!cue) return null;

  // English dual line is shown for zh/ja only; Burmese dual line is shown when includeBurmese is enabled (including for English videos)
  const shouldShowEnglishDual =
    sourceLang !== "en" && showDualSubtitles && Boolean(dualTranslation);
  const shouldShowBurmeseDual =
    includeBurmese && showDualSubtitles && Boolean(burmeseTranslation);

  return (
    <div
      className="pointer-events-auto mx-auto max-w-[94%] rounded-xl border border-white/10 bg-[#0B0812]/88 px-4 py-2.5 text-center shadow-2xl backdrop-blur-md"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Primary Interactive Subtitle Line */}
      <div
        className={`flex flex-wrap items-center justify-center leading-relaxed font-medium text-[#F8F7FC] ${FONT_SIZE_CLASS[fontSize]}`}
      >
        {segments.map((seg, idx) => {
          if (seg.vocab) {
            const vocab = seg.vocab;
            const isIdiom = vocab.category === "idiom";
            const isSelected = vocab.id === selectedVocabId;

            return (
              <button
                key={`${cue.id}-v-${idx}`}
                type="button"
                onClick={() => onSelectVocab(vocab, cue)}
                className={`mx-0.5 rounded-md px-1.5 py-0.5 font-semibold transition-all cursor-pointer ${
                  isIdiom
                    ? "border-b-2 border-[#FB7185] bg-[#FB7185]/25 text-[#FFE4E6] hover:bg-[#FB7185]/38"
                    : "border-b-2 border-[#38BDF8] bg-[#38BDF8]/22 text-[#E0F2FE] hover:bg-[#38BDF8]/35"
                } ${
                  isSelected
                    ? isIdiom
                      ? "ring-2 ring-[#FB7185]"
                      : "ring-2 ring-[#38BDF8]"
                    : ""
                }`}
              >
                {seg.text}
              </button>
            );
          }

          if (seg.isWordLike) {
            const isLoading = lookingUpWord === seg.text;
            return (
              <button
                key={`${cue.id}-w-${idx}`}
                type="button"
                onClick={() => onLookupWord(seg.text, cue)}
                title="Click for AI contextual meaning"
                className="inline-flex items-center rounded px-0.5 transition-colors hover:bg-white/15 hover:text-white hover:underline hover:decoration-white/50 hover:underline-offset-4 cursor-pointer"
              >
                {seg.text}
                {isLoading && (
                  <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
                )}
              </button>
            );
          }

          return (
            <span key={`${cue.id}-p-${idx}`} className="whitespace-pre-wrap">
              {seg.text}
            </span>
          );
        })}
      </div>

      {/* Dual Subtitle Lines */}
      {(shouldShowEnglishDual || shouldShowBurmeseDual) && (
        <div
          className={`mt-1.5 space-y-0.5 ${
            blurDualSubtitles ? "dual-blur select-none" : ""
          }`}
          title={blurDualSubtitles ? "Hover to reveal translation" : undefined}
        >
          {shouldShowEnglishDual && (
            <div className="text-sm leading-snug text-[#C9C1DC]">
              {dualTranslation}
            </div>
          )}
          {shouldShowBurmeseDual && (
            <div className="myanmar-text text-sm text-[#FDE68A]">
              {burmeseTranslation}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
