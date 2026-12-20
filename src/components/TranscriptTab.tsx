"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Sparkles, X } from "lucide-react";
import { formatTime } from "@/lib/srt";
import { tokenizeSubtitleLine } from "@/lib/tokenizer";
import type { SourceLanguage, SubtitleCue, VocabEntry } from "@/lib/types";

interface TranscriptTabProps {
  cues: SubtitleCue[];
  activeCueId: number | null;
  vocabByCueId: Map<number, VocabEntry[]>;
  translations: Record<number, string>;
  burmeseTranslations: Record<number, string>;
  sourceLang: SourceLanguage;
  includeBurmese: boolean;
  onJumpToCue: (cue: SubtitleCue) => void;
  onSelectVocab: (vocab: VocabEntry, cue: SubtitleCue) => void;
  onLookupWord: (
    word: string,
    cue: SubtitleCue,
    options?: { exactSelection?: boolean }
  ) => void;
}

function hasNonEmptySelection(): boolean {
  if (typeof window === "undefined") return false;
  const sel = window.getSelection();
  return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
}

function findCueIdFromNode(node: Node | null): number | null {
  let el: HTMLElement | null =
    node instanceof HTMLElement ? node : node?.parentElement ?? null;
  while (el) {
    const raw = el.getAttribute("data-cue-id");
    if (raw !== null) {
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    }
    el = el.parentElement;
  }
  return null;
}

export const TranscriptTab = React.memo(function TranscriptTab({
  cues,
  activeCueId,
  vocabByCueId,
  translations,
  burmeseTranslations,
  sourceLang,
  includeBurmese,
  onJumpToCue,
  onSelectVocab,
  onLookupWord,
}: TranscriptTabProps) {
  const [query, setQuery] = useState("");
  const [onlyHighlighted, setOnlyHighlighted] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [selectedSpan, setSelectedSpan] = useState<{
    text: string;
    cue: SubtitleCue;
  } | null>(null);
  const activeRowRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  const cuesById = useMemo(() => {
    const map = new Map<number, SubtitleCue>();
    for (const c of cues) map.set(c.id, c);
    return map;
  }, [cues]);

  const captureTranscriptSelection = useCallback(() => {
    if (typeof window === "undefined" || !listRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectedSpan(null);
      return;
    }
    if (
      !sel.anchorNode ||
      !sel.focusNode ||
      !listRef.current.contains(sel.anchorNode) ||
      !listRef.current.contains(sel.focusNode)
    ) {
      setSelectedSpan(null);
      return;
    }
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (!text || text.length > 120 || !/[\p{L}\p{N}]/u.test(text)) {
      setSelectedSpan(null);
      return;
    }
    const cueId =
      findCueIdFromNode(sel.anchorNode) ?? findCueIdFromNode(sel.focusNode);
    const cue = cueId !== null ? cuesById.get(cueId) : undefined;
    if (!cue) {
      setSelectedSpan(null);
      return;
    }
    setSelectedSpan({ text, cue });
  }, [cuesById]);

  const clearTranscriptSelection = useCallback(() => {
    setSelectedSpan(null);
    if (typeof window !== "undefined") {
      window.getSelection()?.removeAllRanges();
    }
  }, []);

  useEffect(() => {
    function handlePointerRelease() {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      requestAnimationFrame(() => {
        captureTranscriptSelection();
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
  }, [captureTranscriptSelection]);

  useEffect(() => {
    function onSelectionChange() {
      if (isDraggingRef.current) return;
      if (typeof window === "undefined" || !listRef.current) return;
      const sel = window.getSelection();
      if (
        !sel ||
        sel.isCollapsed ||
        !sel.anchorNode ||
        !sel.focusNode ||
        !listRef.current.contains(sel.anchorNode) ||
        !listRef.current.contains(sel.focusNode)
      ) {
        setSelectedSpan(null);
      }
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, []);

  useEffect(() => {
    if (!selectedSpan) return;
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
        const { text, cue } = selectedSpan!;
        clearTranscriptSelection();
        onLookupWord(text, cue, { exactSelection: true });
      } else if (e.key === "Escape") {
        e.preventDefault();
        clearTranscriptSelection();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearTranscriptSelection, onLookupWord, selectedSpan]);

  useEffect(() => {
    if (autoScroll && activeRowRef.current) {
      activeRowRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [activeCueId, autoScroll]);

  const filteredCues = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cues.filter((cue) => {
      const cueVocab = vocabByCueId.get(cue.id) ?? [];
      if (onlyHighlighted && cueVocab.length === 0) return false;
      if (!q) return true;
      const trans = translations[cue.id]?.toLowerCase() ?? "";
      const myTrans = burmeseTranslations[cue.id]?.toLowerCase() ?? "";
      return (
        cue.text.toLowerCase().includes(q) ||
        trans.includes(q) ||
        myTrans.includes(q)
      );
    });
  }, [burmeseTranslations, cues, onlyHighlighted, query, translations, vocabByCueId]);

  const tokenizedRows = useMemo(() => {
    return filteredCues.map((cue) => {
      const cueVocab = vocabByCueId.get(cue.id) ?? [];
      return {
        cue,
        cueVocab,
        segments: tokenizeSubtitleLine(cue.text, cueVocab, sourceLang),
        dual: sourceLang !== "en" ? translations[cue.id] : undefined,
        myDual: includeBurmese ? burmeseTranslations[cue.id] : undefined,
      };
    });
  }, [
    burmeseTranslations,
    filteredCues,
    includeBurmese,
    sourceLang,
    translations,
    vocabByCueId,
  ]);

  return (
    <div className="relative flex h-full flex-col gap-2.5">
      {/* Search & Filter Row */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search transcript..."
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--elevated)] py-2 pl-8 pr-3 text-xs text-[var(--text)] placeholder:text-[var(--muted)]/70 focus:border-[var(--primary)] focus:outline-none"
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => setOnlyHighlighted((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              onlyHighlighted
                ? "border-[#FB7185]/60 bg-[#FB7185]/15 text-[#FFE4E6]"
                : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)]"
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Highlighted only
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--muted)]">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-[#E11D48]"
            />
            Auto-scroll
          </label>
        </div>
      </div>

      {/* Floating Custom Selection Translate Bar (bottom overlay so the list never shifts under your cursor) */}
      {selectedSpan && (
        <div className="pointer-events-auto absolute inset-x-1 bottom-1 z-20 flex items-center justify-between gap-2 rounded-xl border border-[var(--primary)]/60 bg-[#1A1525]/96 px-3 py-2 text-xs shadow-xl shadow-black/50 backdrop-blur-md">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const { text, cue } = selectedSpan;
              clearTranscriptSelection();
              onLookupWord(text, cue, { exactSelection: true });
            }}
            className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left font-semibold text-[#FFE4E6] hover:text-white cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FB7185]" />
            <span className="truncate">
              Translate &ldquo;{selectedSpan.text}&rdquo;
            </span>
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clearTranscriptSelection}
            title="Clear selection"
            className="rounded p-0.5 text-[var(--muted)] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Scrollable Cue List */}
      <div
        ref={listRef}
        onMouseDown={() => {
          isDraggingRef.current = true;
        }}
        onTouchStart={() => {
          isDraggingRef.current = true;
        }}
        className="flex-1 space-y-1.5 overflow-y-auto pr-1"
      >
        {tokenizedRows.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--muted)]">
            No matching subtitle lines.
          </p>
        ) : (
          tokenizedRows.map(({ cue, cueVocab, segments, dual, myDual }) => {
            const isActive = cue.id === activeCueId;

            return (
              <div
                key={cue.id}
                ref={isActive ? activeRowRef : undefined}
                className={`rounded-xl border px-3 py-2 text-xs transition-colors ${
                  isActive
                    ? "border-[var(--primary)] bg-[var(--primary)]/12"
                    : "border-[var(--border)] bg-[var(--elevated)]/45 hover:bg-[var(--elevated)]"
                }`}
              >
                <div className="mb-1 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => onJumpToCue(cue)}
                    className="font-mono text-[11px] font-medium text-[#38BDF8] hover:underline cursor-pointer"
                  >
                    {formatTime(cue.startMs)}
                  </button>
                  {cueVocab.length > 0 && (
                    <span className="text-[11px] text-[var(--muted)]">
                      {cueVocab.length} {cueVocab.length === 1 ? "term" : "terms"}
                    </span>
                  )}
                </div>

                <div
                  data-cue-id={cue.id}
                  className="select-text leading-relaxed text-[var(--text)] selection:bg-[#E11D48]/60 selection:text-white"
                >
                  {segments.map((seg, i) =>
                    seg.vocab ? (
                      <span
                        key={i}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (hasNonEmptySelection()) return;
                          onSelectVocab(seg.vocab!, cue);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectVocab(seg.vocab!, cue);
                          }
                        }}
                        className={`mx-0.5 inline rounded px-1 py-0.5 font-semibold cursor-pointer ${
                          seg.vocab.category === "idiom"
                            ? "bg-[#FB7185]/22 text-[#FFE4E6] underline decoration-[#FB7185]"
                            : "bg-[#38BDF8]/20 text-[#E0F2FE] underline decoration-[#38BDF8]"
                        }`}
                      >
                        {seg.text}
                      </span>
                    ) : (
                      <span
                        key={i}
                        onClick={() => {
                          if (hasNonEmptySelection()) return;
                          onJumpToCue(cue);
                        }}
                        className="cursor-pointer"
                      >
                        {seg.text}
                      </span>
                    )
                  )}
                </div>

                {dual && (
                  <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">
                    {dual}
                  </p>
                )}
                {myDual && (
                  <p className="myanmar-text mt-0.5 text-[11px] text-[#FDE68A]/90">
                    {myDual}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
});
