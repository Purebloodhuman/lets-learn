"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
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
  onLookupWord: (
    word: string,
    cue: SubtitleCue,
    options?: { exactSelection?: boolean }
  ) => void;
  onPauseForSelection?: () => void;
}

const FONT_SIZE_CLASS: Record<"sm" | "md" | "lg", string> = {
  sm: "text-base sm:text-lg",
  md: "text-lg sm:text-xl",
  lg: "text-xl sm:text-2xl",
};

function sanitizeSelectedText(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function isLookupableSelection(text: string): boolean {
  return text.length > 0 && text.length <= 120 && /[\p{L}\p{N}]/u.test(text);
}

function hasNonEmptyBrowserSelection(): boolean {
  if (typeof window === "undefined") return false;
  const sel = window.getSelection();
  return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
}

export const SubtitleOverlay = React.memo(function SubtitleOverlay({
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
  onPauseForSelection,
}: SubtitleOverlayProps) {
  const lineRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const [selectedPhrase, setSelectedPhrase] = useState<string | null>(null);

  const segments = useMemo(() => {
    if (!cue) return [];
    return tokenizeSubtitleLine(cue.text, vocabForCue, sourceLang);
  }, [cue, vocabForCue, sourceLang]);

  const readSelectionInLine = useCallback((): string | null => {
    if (typeof window === "undefined" || !lineRef.current) return null;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

    const anchor = sel.anchorNode;
    const focus = sel.focusNode;
    if (
      !anchor ||
      !focus ||
      !lineRef.current.contains(anchor) ||
      !lineRef.current.contains(focus)
    ) {
      return null;
    }

    const cleaned = sanitizeSelectedText(sel.toString());
    return isLookupableSelection(cleaned) ? cleaned : null;
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedPhrase(null);
    if (typeof window !== "undefined") {
      window.getSelection()?.removeAllRanges();
    }
  }, []);

  const finalizeSelection = useCallback(() => {
    const picked = readSelectionInLine();
    setSelectedPhrase((prev) => (prev === picked ? prev : picked));
    if (picked) {
      onPauseForSelection?.();
    }
  }, [onPauseForSelection, readSelectionInLine]);

  // Listen on window for mouseup/touchend so releasing the pointer outside the line still finalizes smoothly
  useEffect(() => {
    function handlePointerRelease() {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      // Read selection on the next frame after browser finishes updating the range
      requestAnimationFrame(() => {
        finalizeSelection();
      });
    }

    window.addEventListener("mouseup", handlePointerRelease);
    window.addEventListener("touchend", handlePointerRelease);
    window.addEventListener("touchcancel", handlePointerRelease);
    return () => {
      window.removeEventListener("mouseup", handlePointerRelease);
      window.removeEventListener("touchend", handlePointerRelease);
      window.removeEventListener("touchcancel", handlePointerRelease);
    };
  }, [finalizeSelection]);

  // Clear custom selection when the active subtitle cue changes
  useEffect(() => {
    setSelectedPhrase(null);
  }, [cue?.id]);

  // Only clear or sync on selectionchange when NOT actively dragging (prevents mid-drag re-renders/jitter)
  useEffect(() => {
    function onSelectionChange() {
      if (isDraggingRef.current) return;
      const picked = readSelectionInLine();
      setSelectedPhrase((prev) => (prev === picked ? prev : picked));
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [readSelectionInLine]);

  const handleLookupSelection = useCallback(() => {
    if (!cue || !selectedPhrase) return;
    const phrase = selectedPhrase;
    clearSelection();
    onLookupWord(phrase, cue, { exactSelection: true });
  }, [clearSelection, cue, onLookupWord, selectedPhrase]);

  // Allow Enter to translate active selection and Escape to dismiss it
  useEffect(() => {
    if (!selectedPhrase) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        handleLookupSelection();
      } else if (e.key === "Escape") {
        e.preventDefault();
        clearSelection();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearSelection, handleLookupSelection, selectedPhrase]);

  if (!cue) return null;

  // English dual line is shown for zh/ja only; Burmese dual line is shown when includeBurmese is enabled (including for English videos)
  const shouldShowEnglishDual =
    sourceLang !== "en" && showDualSubtitles && Boolean(dualTranslation);
  const shouldShowBurmeseDual =
    includeBurmese && showDualSubtitles && Boolean(burmeseTranslation);

  const previewPhrase =
    selectedPhrase && selectedPhrase.length > 28
      ? `${selectedPhrase.slice(0, 28)}…`
      : selectedPhrase;

  return (
    <div
      className="pointer-events-auto relative mx-auto max-w-[94%] rounded-xl border border-white/10 bg-[#0B0812]/88 px-4 py-2.5 text-center shadow-2xl backdrop-blur-md"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Floating Custom-Selection Action Bar (position: absolute so it NEVER shifts subtitle text) */}
      {selectedPhrase && (
        <div className="absolute bottom-full left-1/2 z-30 mb-2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleLookupSelection}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xl shadow-black/50 ring-1 ring-white/15 transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>Translate &ldquo;{previewPhrase}&rdquo;</span>
            <kbd className="hidden rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white/90 sm:inline">
              Enter
            </kbd>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clearSelection}
            title="Clear selection (Esc)"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-[#1A1525]/95 text-[var(--muted)] shadow-lg transition-colors hover:bg-[#251E35] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Primary Interactive Subtitle Line (inline selectable text for both 1-click & custom drag-select) */}
      <div
        ref={lineRef}
        onMouseDown={() => {
          isDraggingRef.current = true;
        }}
        onTouchStart={() => {
          isDraggingRef.current = true;
        }}
        className={`select-text text-center leading-[1.85] font-medium text-[#F8F7FC] selection:bg-[#E11D48]/60 selection:text-white ${FONT_SIZE_CLASS[fontSize]}`}
      >
        {segments.map((seg, idx) => {
          if (seg.vocab) {
            const vocab = seg.vocab;
            const isIdiom = vocab.category === "idiom";
            const isSelected = vocab.id === selectedVocabId;

            return (
              <span
                key={`${cue.id}-v-${idx}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (hasNonEmptyBrowserSelection()) return;
                  onSelectVocab(vocab, cue);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectVocab(vocab, cue);
                  }
                }}
                title="Click for meaning, or drag to highlight any custom text"
                className={`mx-0.5 inline rounded-md px-1.5 py-0.5 font-semibold transition-colors cursor-pointer ${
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
              </span>
            );
          }

          if (seg.isWordLike) {
            const isLoading = lookingUpWord === seg.text;
            return (
              <span
                key={`${cue.id}-w-${idx}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (hasNonEmptyBrowserSelection()) return;
                  onLookupWord(seg.text, cue);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onLookupWord(seg.text, cue);
                  }
                }}
                title="Click for meaning, or drag across any text to translate custom selection"
                className="inline rounded px-0.5 transition-colors hover:bg-white/15 hover:text-white hover:underline hover:decoration-white/50 hover:underline-offset-4 cursor-pointer"
              >
                {seg.text}
                {isLoading && (
                  <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
                )}
              </span>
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
});
