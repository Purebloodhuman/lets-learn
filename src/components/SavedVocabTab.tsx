"use client";

import React, { useMemo, useState } from "react";
import {
  Download,
  GraduationCap,
  Trash2,
  Volume2,
} from "lucide-react";
import { exportVocabAnkiTsv, exportVocabCsv } from "@/lib/export";
import { isTtsSupported, speakText } from "@/lib/tts";
import type { SavedVocabItem } from "@/lib/types";

interface SavedVocabTabProps {
  items: SavedVocabItem[];
  currentVideoTitle: string;
  onRemove: (id: string) => void;
  onSelectSaved: (item: SavedVocabItem) => void;
  onOpenReview: (scope: "saved" | "video") => void;
  videoVocabCount: number;
}

export function SavedVocabTab({
  items,
  currentVideoTitle,
  onRemove,
  onSelectSaved,
  onOpenReview,
  videoVocabCount,
}: SavedVocabTabProps) {
  const [scope, setScope] = useState<"all" | "video">("all");
  const ttsAvailable = isTtsSupported();

  const filtered = useMemo(() => {
    if (scope === "video") {
      return items.filter((i) => i.videoTitle === currentVideoTitle);
    }
    return items;
  }, [currentVideoTitle, items, scope]);

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--elevated)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setScope("all")}
            className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
              scope === "all"
                ? "bg-[var(--primary)] text-white"
                : "text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            All ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setScope("video")}
            className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
              scope === "video"
                ? "bg-[var(--primary)] text-white"
                : "text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            This Video
          </button>
        </div>

        <button
          type="button"
          onClick={() => onOpenReview(items.length > 0 ? "saved" : "video")}
          disabled={items.length === 0 && videoVocabCount === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-40 cursor-pointer"
        >
          <GraduationCap className="h-3.5 w-3.5" />
          Review
        </button>
      </div>

      {/* Export Buttons */}
      {filtered.length > 0 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportVocabCsv(filtered)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[#38BDF8]/60 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#38BDF8]" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => exportVocabAnkiTsv(filtered)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[#FB7185]/60 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#FB7185]" />
            Anki TSV
          </button>
        </div>
      )}

      {/* List */}
      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--elevated)]/40 p-6 text-center text-xs text-[var(--muted)]">
            No saved words yet. Click any highlighted word and press{" "}
            <strong className="text-[var(--text)]">Save</strong> to build your personal deck.
          </div>
        ) : (
          filtered.map((item) => {
            const isIdiom = item.category === "idiom";
            return (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--elevated)]/60 p-3 transition-colors hover:border-[#534377]"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectSaved(item)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-sm font-bold ${
                          isIdiom ? "text-[#FB7185]" : "text-[#38BDF8]"
                        }`}
                      >
                        {item.lemma}
                      </span>
                      <span className="rounded bg-[var(--card)] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--muted)]">
                        {item.sourceLang} · {item.cefrLevel}
                      </span>
                      {item.reviewStats.mastery === "known" && (
                        <span className="rounded bg-[#4ADE80]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#4ADE80]">
                          Known
                        </span>
                      )}
                    </div>
                    {item.reading && (
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">
                        {item.reading}
                      </div>
                    )}
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text)]/90">
                      {item.contextualMeaning}
                    </p>
                    {item.burmeseMeaning && (
                      <p className="myanmar-text mt-0.5 line-clamp-2 text-xs text-[#FDE68A]">
                        {item.burmeseMeaning}
                      </p>
                    )}
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    {ttsAvailable && (
                      <button
                        type="button"
                        onClick={() => speakText(item.lemma, item.sourceLang)}
                        title="Pronounce"
                        className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[#38BDF8] cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemove(item.id)}
                      title="Remove from saved"
                      className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[#FB7185] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
