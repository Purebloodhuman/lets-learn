"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Search, Sparkles } from "lucide-react";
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
}: TranscriptTabProps) {
  const [query, setQuery] = useState("");
  const [onlyHighlighted, setOnlyHighlighted] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const activeRowRef = useRef<HTMLDivElement>(null);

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
    <div className="flex h-full flex-col gap-2.5">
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

      {/* Scrollable Cue List */}
      <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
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

                <div className="leading-relaxed text-[var(--text)]">
                  {segments.map((seg, i) =>
                    seg.vocab ? (
                      <button
                        key={i}
                        type="button"
                        onClick={() => onSelectVocab(seg.vocab!, cue)}
                        className={`mx-0.5 rounded px-1 py-0.5 font-semibold cursor-pointer ${
                          seg.vocab.category === "idiom"
                            ? "bg-[#FB7185]/22 text-[#FFE4E6] underline decoration-[#FB7185]"
                            : "bg-[#38BDF8]/20 text-[#E0F2FE] underline decoration-[#38BDF8]"
                        }`}
                      >
                        {seg.text}
                      </button>
                    ) : (
                      <span
                        key={i}
                        onClick={() => onJumpToCue(cue)}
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
