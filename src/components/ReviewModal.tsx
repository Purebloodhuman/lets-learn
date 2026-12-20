"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  GraduationCap,
  Layers,
  ListChecks,
  RotateCcw,
  Shuffle,
  SkipForward,
  Trash2,
  Undo2,
  Volume2,
  X,
  XCircle,
} from "lucide-react";
import { isTtsSupported, speakText } from "@/lib/tts";
import {
  normalizeLemmaKey,
  type SavedVocabItem,
  type SourceLanguage,
  type VocabEntry,
} from "@/lib/types";

type SessionSize = 10 | 20 | 30 | "all";
type CategoryFilter = "all" | "word" | "idiom";

type ReviewCard = {
  id: string;
  lemma: string;
  reading: string;
  partOfSpeech: string;
  category: "word" | "idiom";
  cefrLevel: string;
  contextualMeaning: string;
  burmeseMeaning?: string;
  usageNote?: string;
  exampleTarget: string;
  exampleEnglish?: string;
  exampleBurmese?: string;
  sourceLang: SourceLanguage;
  isSavedDeck: boolean;
  rawVocab?: VocabEntry;
  rawSaved?: SavedVocabItem;
};

type UndoEntry =
  | {
      kind: "rate";
      prevIndex: number;
      prevCorrectCount: number;
      prevAnsweredCount: number;
      prevMissedCards: ReviewCard[];
      prevFinished: boolean;
    }
  | {
      kind: "delete";
      card: ReviewCard;
      prevIndex: number;
      prevFinished: boolean;
      prevMissedCards: ReviewCard[];
      prevRetrySubset: ReviewCard[] | null;
      prevShuffledIds: string[] | null;
    };

interface ScopeProgress {
  index: number;
  sprintOffset: number;
  correctCount: number;
  answeredCount: number;
  missedCards: ReviewCard[];
  finished: boolean;
  retrySubset: ReviewCard[] | null;
  shuffledIds: string[] | null;
}

interface ReviewModalProps {
  isOpen: boolean;
  requestedScope: "saved" | "video";
  openToken: number;
  savedItems: SavedVocabItem[];
  savedIds: Set<string>;
  videoVocab: VocabEntry[];
  videoSourceLang?: SourceLanguage;
  onRecordSavedResult: (id: string, knewIt: boolean) => void;
  onToggleSaveCard?: (vocab: VocabEntry) => void;
  onDeleteCard?: (id: string, isSavedDeck: boolean) => void;
  onRestoreCard?: (
    card: { vocab?: VocabEntry; saved?: SavedVocabItem },
    isSavedDeck: boolean,
    insertAtIndex?: number
  ) => void;
  onClose: () => void;
}

const SESSION_SIZE_KEY = "lets_learn_review_size_v1";
const SESSION_SIZES: SessionSize[] = [10, 20, 30, "all"];

function loadSavedSessionSize(): SessionSize {
  if (typeof window === "undefined") return "all";
  try {
    const raw = window.localStorage.getItem(SESSION_SIZE_KEY);
    if (raw === "10") return 10;
    if (raw === "20") return 20;
    if (raw === "30") return 30;
    return "all";
  } catch {
    return "all";
  }
}

function saveSessionSize(size: SessionSize): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SESSION_SIZE_KEY, String(size));
  } catch {
    // Ignore storage errors
  }
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function ReviewModal({
  isOpen,
  requestedScope,
  openToken,
  savedItems,
  savedIds,
  videoVocab,
  videoSourceLang = "en",
  onRecordSavedResult,
  onToggleSaveCard,
  onDeleteCard,
  onRestoreCard,
  onClose,
}: ReviewModalProps) {
  const [scope, setScope] = useState<"saved" | "video">(
    requestedScope === "video" && videoVocab.length > 0
      ? "video"
      : savedItems.length > 0
        ? "saved"
        : "video"
  );
  const [mode, setMode] = useState<"flashcard" | "quiz">("flashcard");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [sessionSize, setSessionSize] = useState<SessionSize>(() => loadSavedSessionSize());

  const [retrySubset, setRetrySubset] = useState<ReviewCard[] | null>(null);
  const [shuffledIds, setShuffledIds] = useState<string[] | null>(null);
  const [sprintOffset, setSprintOffset] = useState(0);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [missedCards, setMissedCards] = useState<ReviewCard[]>([]);
  const [finished, setFinished] = useState(false);

  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [toast, setToast] = useState<{ text: string; canUndo?: boolean } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Remember progress per scope so closing & reopening the modal resumes right where you left off
  const savedScopeStateRef = useRef<Partial<Record<"saved" | "video", ScopeProgress>>>({});
  const lastOpenTokenRef = useRef<number>(openToken);
  const ttsAvailable = isTtsSupported();

  const showToast = useCallback((text: string, canUndo = false) => {
    setToast({ text, canUndo });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const saveCurrentScopeSnapshot = useCallback(
    (targetScope: "saved" | "video") => {
      savedScopeStateRef.current[targetScope] = {
        index,
        sprintOffset,
        correctCount,
        answeredCount,
        missedCards,
        finished,
        retrySubset,
        shuffledIds,
      };
    },
    [
      answeredCount,
      correctCount,
      finished,
      index,
      missedCards,
      retrySubset,
      shuffledIds,
      sprintOffset,
    ]
  );

  const switchToScope = useCallback(
    (nextScope: "saved" | "video") => {
      if (nextScope === scope) return;
      saveCurrentScopeSnapshot(scope);
      const restored = savedScopeStateRef.current[nextScope];
      setScope(nextScope);
      setFlipped(false);
      setSelectedChoice(null);
      setUndoStack([]);
      setToast(null);
      if (restored) {
        setIndex(restored.index);
        setSprintOffset(restored.sprintOffset);
        setCorrectCount(restored.correctCount);
        setAnsweredCount(restored.answeredCount);
        setMissedCards(restored.missedCards);
        setFinished(restored.finished);
        setRetrySubset(restored.retrySubset);
        setShuffledIds(restored.shuffledIds);
      } else {
        setIndex(0);
        setSprintOffset(0);
        setCorrectCount(0);
        setAnsweredCount(0);
        setMissedCards([]);
        setFinished(false);
        setRetrySubset(null);
        setShuffledIds(null);
      }
    },
    [saveCurrentScopeSnapshot, scope]
  );

  // Sync requested scope when modal re-opens from a different entry point (e.g. Saved tab vs Header)
  useEffect(() => {
    if (!isOpen || openToken === lastOpenTokenRef.current) return;
    lastOpenTokenRef.current = openToken;
    const resolved =
      requestedScope === "video" && videoVocab.length > 0
        ? "video"
        : requestedScope === "saved" && savedItems.length > 0
          ? "saved"
          : videoVocab.length > 0
            ? "video"
            : "saved";
    if (resolved !== scope) {
      switchToScope(resolved);
    }
  }, [isOpen, openToken, requestedScope, savedItems.length, scope, switchToScope, videoVocab.length]);

  // Base deduplicated deck for the active scope
  const baseDeck: ReviewCard[] = useMemo(() => {
    const rawCards: ReviewCard[] =
      scope === "saved"
        ? savedItems.map((item) => ({
            id: item.id,
            lemma: item.lemma,
            reading: item.reading,
            partOfSpeech: item.partOfSpeech,
            category: item.category,
            cefrLevel: item.cefrLevel,
            contextualMeaning: item.contextualMeaning,
            burmeseMeaning: item.burmeseMeaning,
            usageNote: item.usageNote,
            exampleTarget: item.exampleSentence.target,
            exampleEnglish: item.exampleSentence.english,
            exampleBurmese: item.exampleSentence.burmese,
            sourceLang: item.sourceLang,
            isSavedDeck: true,
            rawVocab: item,
            rawSaved: item,
          }))
        : videoVocab.map((item) => ({
            id: item.id,
            lemma: item.lemma,
            reading: item.reading,
            partOfSpeech: item.partOfSpeech,
            category: item.category,
            cefrLevel: item.cefrLevel,
            contextualMeaning: item.contextualMeaning,
            burmeseMeaning: item.burmeseMeaning,
            usageNote: item.usageNote,
            exampleTarget: item.exampleSentence.target,
            exampleEnglish: item.exampleSentence.english,
            exampleBurmese: item.exampleSentence.burmese,
            sourceLang: videoSourceLang,
            isSavedDeck: false,
            rawVocab: item,
          }));

    const seen = new Set<string>();
    return rawCards.filter((card) => {
      const key = `${card.sourceLang}::${normalizeLemmaKey(card.lemma)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [savedItems, scope, videoSourceLang, videoVocab]);

  const categoryCounts = useMemo(() => {
    let words = 0;
    let idioms = 0;
    for (const c of baseDeck) {
      if (c.category === "idiom") idioms++;
      else words++;
    }
    return { all: baseDeck.length, words, idioms };
  }, [baseDeck]);

  // Filtered + optionally shuffled full deck
  const orderedDeck: ReviewCard[] = useMemo(() => {
    const filtered =
      categoryFilter === "all"
        ? baseDeck
        : baseDeck.filter((c) => c.category === categoryFilter);

    if (!shuffledIds) return filtered;

    const map = new Map(filtered.map((c) => [c.id, c]));
    const ordered: ReviewCard[] = [];
    for (const id of shuffledIds) {
      const found = map.get(id);
      if (found) {
        ordered.push(found);
        map.delete(id);
      }
    }
    // Append any newly added/restored items not in shuffledIds
    for (const leftover of map.values()) {
      ordered.push(leftover);
    }
    return ordered;
  }, [baseDeck, categoryFilter, shuffledIds]);

  // Active sprint slice (or retryMissed subset)
  const activeDeck: ReviewCard[] = useMemo(() => {
    if (retrySubset) return retrySubset;
    if (sessionSize === "all") return orderedDeck;
    const safeOffset = sprintOffset < orderedDeck.length ? sprintOffset : 0;
    return orderedDeck.slice(safeOffset, safeOffset + sessionSize);
  }, [orderedDeck, retrySubset, sessionSize, sprintOffset]);

  const safeIndex =
    activeDeck.length === 0 ? 0 : Math.min(index, activeDeck.length - 1);
  const currentCard = activeDeck[safeIndex] ?? null;

  // Remaining cards in next sprint
  const nextSprintOffset =
    sessionSize === "all" ? orderedDeck.length : sprintOffset + sessionSize;
  const remainingAfterSprint =
    !retrySubset && sessionSize !== "all"
      ? Math.max(0, orderedDeck.length - nextSprintOffset)
      : 0;

  // Deterministic 4 choices per question for quiz mode
  const quizChoices = useMemo(() => {
    if (!currentCard || mode !== "quiz") return [];
    const distractors = shuffle(
      baseDeck
        .filter(
          (c) =>
            c.id !== currentCard.id &&
            c.contextualMeaning !== currentCard.contextualMeaning
        )
        .map((c) => ({ en: c.contextualMeaning, my: c.burmeseMeaning }))
    ).slice(0, 3);

    const fallbackMeanings = [
      { en: "To postpone a decision until later", my: undefined },
      { en: "A formal greeting used in written letters", my: undefined },
      { en: "To speak loudly in a crowded place", my: undefined },
    ];
    while (distractors.length < 3) {
      const fb = fallbackMeanings[distractors.length];
      if (fb && fb.en !== currentCard.contextualMeaning) {
        distractors.push(fb);
      } else {
        break;
      }
    }

    return shuffle([
      { en: currentCard.contextualMeaning, my: currentCard.burmeseMeaning },
      ...distractors,
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCard?.id, mode, scope]);

  const resetSprintState = useCallback(
    (opts?: {
      nextRetrySubset?: ReviewCard[] | null;
      nextShuffledIds?: string[] | null;
      nextSprintOffset?: number;
      keepShuffle?: boolean;
    }) => {
      setRetrySubset(opts?.nextRetrySubset ?? null);
      if (opts && "nextShuffledIds" in opts) {
        setShuffledIds(opts.nextShuffledIds ?? null);
      } else if (!opts?.keepShuffle) {
        setShuffledIds(null);
      }
      setSprintOffset(opts?.nextSprintOffset ?? 0);
      setIndex(0);
      setFlipped(false);
      setSelectedChoice(null);
      setCorrectCount(0);
      setAnsweredCount(0);
      setMissedCards([]);
      setFinished(false);
      setUndoStack([]);
    },
    []
  );

  const handleShuffleNow = useCallback(() => {
    const filtered =
      categoryFilter === "all"
        ? baseDeck
        : baseDeck.filter((c) => c.category === categoryFilter);
    const ids = shuffle(filtered.map((c) => c.id));
    resetSprintState({ nextRetrySubset: null, nextShuffledIds: ids, nextSprintOffset: 0 });
    showToast("Deck shuffled");
  }, [baseDeck, categoryFilter, resetSprintState, showToast]);

  const handleChangeSessionSize = useCallback(
    (size: SessionSize) => {
      setSessionSize(size);
      saveSessionSize(size);
      resetSprintState({
        nextRetrySubset: null,
        nextSprintOffset: 0,
        keepShuffle: true,
      });
    },
    [resetSprintState]
  );

  const handleChangeCategory = useCallback(
    (cat: CategoryFilter) => {
      setCategoryFilter(cat);
      resetSprintState({
        nextRetrySubset: null,
        nextSprintOffset: 0,
        keepShuffle: true,
      });
    },
    [resetSprintState]
  );

  const advance = useCallback(
    (knewIt: boolean) => {
      if (!currentCard) return;

      setUndoStack((prev) => [
        ...prev.slice(-19),
        {
          kind: "rate",
          prevIndex: safeIndex,
          prevCorrectCount: correctCount,
          prevAnsweredCount: answeredCount,
          prevMissedCards: missedCards,
          prevFinished: finished,
        },
      ]);

      setAnsweredCount((n) => n + 1);
      if (knewIt) {
        setCorrectCount((c) => c + 1);
      } else {
        setMissedCards((prev) =>
          prev.some((c) => c.id === currentCard.id) ? prev : [...prev, currentCard]
        );
      }
      if (currentCard.isSavedDeck) {
        onRecordSavedResult(currentCard.id, knewIt);
      }

      if (safeIndex + 1 >= activeDeck.length) {
        setFinished(true);
      } else {
        setIndex(safeIndex + 1);
        setFlipped(false);
        setSelectedChoice(null);
      }
    },
    [
      activeDeck.length,
      answeredCount,
      correctCount,
      currentCard,
      finished,
      missedCards,
      onRecordSavedResult,
      safeIndex,
    ]
  );

  const handlePrevCard = useCallback(() => {
    if (safeIndex <= 0) return;
    setIndex(safeIndex - 1);
    setFlipped(false);
    setSelectedChoice(null);
  }, [safeIndex]);

  const handleSkipCard = useCallback(() => {
    if (activeDeck.length <= 1) return;
    if (safeIndex + 1 >= activeDeck.length) {
      setFinished(true);
    } else {
      setIndex(safeIndex + 1);
      setFlipped(false);
      setSelectedChoice(null);
    }
  }, [activeDeck.length, safeIndex]);

  const handleSelectQuizOption = useCallback(
    (choice: string) => {
      if (selectedChoice !== null || !currentCard) return;
      setSelectedChoice(choice);
    },
    [currentCard, selectedChoice]
  );

  const handleToggleBookmarkCurrent = useCallback(() => {
    if (!currentCard?.rawVocab || !onToggleSaveCard) return;
    const willSave = !savedIds.has(currentCard.id);
    onToggleSaveCard(currentCard.rawVocab);
    showToast(willSave ? `Saved "${currentCard.lemma}" to deck` : `Removed "${currentCard.lemma}" from Saved`);
  }, [currentCard, onToggleSaveCard, savedIds, showToast]);

  const handleDeleteCurrentCard = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (!currentCard) return;
      const deletedCard = currentCard;
      const deletedId = currentCard.id;
      const remainingCount = activeDeck.length - 1;

      setUndoStack((prev) => [
        ...prev.slice(-19),
        {
          kind: "delete",
          card: deletedCard,
          prevIndex: safeIndex,
          prevFinished: finished,
          prevMissedCards: missedCards,
          prevRetrySubset: retrySubset,
          prevShuffledIds: shuffledIds,
        },
      ]);

      if (retrySubset) {
        setRetrySubset((prev) => (prev ? prev.filter((c) => c.id !== deletedId) : null));
      }
      setMissedCards((prev) => prev.filter((c) => c.id !== deletedId));
      setFlipped(false);
      setSelectedChoice(null);

      if (remainingCount <= 0) {
        setIndex(0);
        if (answeredCount > 0) setFinished(true);
      } else if (safeIndex >= remainingCount) {
        setFinished(true);
      }

      onDeleteCard?.(deletedId, deletedCard.isSavedDeck);
      showToast(`Deleted "${deletedCard.lemma}"`, true);
    },
    [
      activeDeck.length,
      answeredCount,
      currentCard,
      finished,
      missedCards,
      onDeleteCard,
      retrySubset,
      safeIndex,
      showToast,
      shuffledIds,
    ]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setToast(null);

    if (last.kind === "rate") {
      setIndex(last.prevIndex);
      setCorrectCount(last.prevCorrectCount);
      setAnsweredCount(last.prevAnsweredCount);
      setMissedCards(last.prevMissedCards);
      setFinished(last.prevFinished);
      setFlipped(false);
      setSelectedChoice(null);
      showToast("Undid last rating");
      return;
    }

    if (last.kind === "delete") {
      const globalInsertIdx =
        !last.prevShuffledIds && !last.prevRetrySubset
          ? sprintOffset + last.prevIndex
          : last.prevIndex;
      onRestoreCard?.(
        { vocab: last.card.rawVocab, saved: last.card.rawSaved },
        last.card.isSavedDeck,
        globalInsertIdx
      );
      setRetrySubset(last.prevRetrySubset);
      setShuffledIds(last.prevShuffledIds);
      setMissedCards(last.prevMissedCards);
      setIndex(last.prevIndex);
      setFinished(last.prevFinished);
      setFlipped(false);
      setSelectedChoice(null);
      showToast(`Restored "${last.card.lemma}"`);
    }
  }, [onRestoreCard, showToast, undoStack]);

  // Full keyboard shortcuts while modal is open
  useEffect(() => {
    if (!isOpen) return;

    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }

      if ((e.key === "z" || e.key === "Z") && (e.ctrlKey || e.metaKey || !e.altKey)) {
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }

      if (finished || !currentCard) return;

      if (e.key === "a" || e.key === "A") {
        e.preventDefault();
        if (ttsAvailable) speakText(currentCard.lemma, currentCard.sourceLang, { rate: 1.0 });
        return;
      }

      if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        if (ttsAvailable) speakText(currentCard.lemma, currentCard.sourceLang, { rate: 0.72 });
        return;
      }

      if (e.key === "b" || e.key === "B") {
        e.preventDefault();
        handleToggleBookmarkCurrent();
        return;
      }

      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        handleDeleteCurrentCard();
        return;
      }

      if (e.key === "[") {
        e.preventDefault();
        handlePrevCard();
        return;
      }

      if (e.key === "]") {
        e.preventDefault();
        handleSkipCard();
        return;
      }

      if (mode === "flashcard") {
        if (e.code === "Space" || e.key === "Enter") {
          e.preventDefault();
          setFlipped((f) => !f);
        } else if (e.key === "ArrowLeft" || e.key === "1") {
          e.preventDefault();
          advance(false);
        } else if (e.key === "ArrowRight" || e.key === "2") {
          e.preventDefault();
          advance(true);
        }
      } else {
        // Quiz mode
        if (selectedChoice === null && ["1", "2", "3", "4"].includes(e.key)) {
          const optIdx = Number(e.key) - 1;
          const picked = quizChoices[optIdx];
          if (picked) {
            e.preventDefault();
            handleSelectQuizOption(picked.en);
          }
        } else if (selectedChoice !== null && (e.code === "Space" || e.key === "Enter")) {
          e.preventDefault();
          advance(selectedChoice === currentCard.contextualMeaning);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    advance,
    currentCard,
    finished,
    handleDeleteCurrentCard,
    handlePrevCard,
    handleSelectQuizOption,
    handleSkipCard,
    handleToggleBookmarkCurrent,
    handleUndo,
    isOpen,
    mode,
    onClose,
    quizChoices,
    selectedChoice,
    ttsAvailable,
    undoStack.length,
  ]);

  if (!isOpen) return null;

  const isCurrentSaved = currentCard ? savedIds.has(currentCard.id) : false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)]/15 text-[#FB7185]">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <h2 id="review-modal-title" className="text-base font-semibold text-[var(--text)]">
                Flashcard &amp; Quiz Review
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {retrySubset
                  ? "Retrying missed cards"
                  : sessionSize === "all"
                    ? `Studying all ${orderedDeck.length} cards`
                    : `Sprint: cards ${Math.min(sprintOffset + 1, orderedDeck.length)}–${Math.min(
                        sprintOffset + activeDeck.length,
                        orderedDeck.length
                      )} of ${orderedDeck.length}`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                title="Undo last action (Z)"
                className="inline-flex items-center gap-1 rounded-lg border border-[#FBBF24]/40 bg-[#FBBF24]/12 px-2.5 py-1.5 text-xs font-medium text-[#FEF3C7] hover:bg-[#FBBF24]/20 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close review modal"
              title="Close (Esc)"
              className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--elevated)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Mode, Scope, Filters & Sprint Size Toolbar */}
        <div className="space-y-2 border-b border-[var(--border)] bg-[var(--elevated)]/40 px-5 py-2.5 text-xs">
          {/* Row 1: Mode + Scope */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setMode("flashcard");
                  setFlipped(false);
                  setSelectedChoice(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                  mode === "flashcard"
                    ? "bg-[var(--primary)] text-white"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Flashcards
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("quiz");
                  setFlipped(false);
                  setSelectedChoice(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                  mode === "quiz"
                    ? "bg-[var(--primary)] text-white"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <ListChecks className="h-3.5 w-3.5" />
                Quiz
              </button>
            </div>

            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
              {videoVocab.length > 0 && (
                <button
                  type="button"
                  onClick={() => switchToScope("video")}
                  className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                    scope === "video"
                      ? "bg-[#38BDF8]/20 text-[#E0F2FE]"
                      : "text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  This Video ({videoVocab.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => switchToScope("saved")}
                className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                  scope === "saved"
                    ? "bg-[#38BDF8]/20 text-[#E0F2FE]"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                Saved Deck ({savedItems.length})
              </button>
            </div>
          </div>

          {/* Row 2: Category Filter + Session Sprint Size + Shuffle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1">
              {(
                [
                  { id: "all", label: `All (${categoryCounts.all})` },
                  { id: "word", label: `Words (${categoryCounts.words})` },
                  { id: "idiom", label: `Idioms (${categoryCounts.idioms})` },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleChangeCategory(cat.id)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                    categoryFilter === cat.id
                      ? "border-[#FB7185]/60 bg-[#FB7185]/15 text-[#FFE4E6]"
                      : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <div
                className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-[11px]"
                title="Cards per sprint"
              >
                {SESSION_SIZES.map((sz) => (
                  <button
                    key={String(sz)}
                    type="button"
                    onClick={() => handleChangeSessionSize(sz)}
                    className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                      sessionSize === sz
                        ? "bg-[var(--elevated)] text-[#38BDF8]"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {sz === "all" ? "All" : sz}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleShuffleNow}
                disabled={orderedDeck.length < 2}
                title="Shuffle deck now"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                  shuffledIds
                    ? "border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#E0F2FE]"
                    : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <Shuffle className="h-3 w-3" />
                Shuffle
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-5">
          {/* Action / Undo Toast */}
          {toast && (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-3.5 py-2 text-xs text-[var(--text)]">
              <span>{toast.text}</span>
              {toast.canUndo && undoStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndo}
                  className="inline-flex items-center gap-1 rounded-md bg-[#FBBF24]/20 px-2 py-0.5 font-semibold text-[#FEF3C7] hover:bg-[#FBBF24]/30 cursor-pointer"
                >
                  <Undo2 className="h-3 w-3" />
                  Undo (Z)
                </button>
              )}
            </div>
          )}

          {finished ? (
            <div className="space-y-5 py-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#4ADE80]/15 text-[#4ADE80]">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[var(--text)]">
                  {sessionSize !== "all" && !retrySubset ? "Sprint Complete!" : "Session Complete!"}
                </h3>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {answeredCount > 0 ? (
                    <>
                      You got <strong className="text-[#4ADE80]">{correctCount}</strong> out of{" "}
                      <strong className="text-[var(--text)]">{answeredCount}</strong> right (
                      {Math.round((correctCount / answeredCount) * 100)}%).
                    </>
                  ) : (
                    "All cards in this sprint were reviewed or removed."
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {remainingAfterSprint > 0 && sessionSize !== "all" && (
                  <button
                    type="button"
                    onClick={() =>
                      resetSprintState({
                        nextRetrySubset: null,
                        nextSprintOffset: nextSprintOffset,
                        keepShuffle: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--primary-hover)] cursor-pointer"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    Next {Math.min(sessionSize, remainingAfterSprint)} Cards ({remainingAfterSprint} left)
                  </button>
                )}
                {missedCards.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      resetSprintState({
                        nextRetrySubset: missedCards,
                        keepShuffle: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#FB7185]/50 bg-[#FB7185]/15 px-4 py-2 text-xs font-semibold text-[#FFE4E6] hover:bg-[#FB7185]/25 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry {missedCards.length} Missed
                  </button>
                )}
                {orderedDeck.length > 0 && (
                  <button
                    type="button"
                    onClick={handleShuffleNow}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-4 py-2 text-xs font-medium text-[var(--text)] hover:border-[#534377] cursor-pointer"
                  >
                    <Shuffle className="h-3.5 w-3.5 text-[#38BDF8]" />
                    Shuffle &amp; Restart
                  </button>
                )}
              </div>
            </div>
          ) : activeDeck.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--muted)]">
              No vocabulary items match this filter yet.
            </div>
          ) : currentCard ? (
            <div className="space-y-4">
              {/* Progress */}
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <span>
                  Card {safeIndex + 1} of {activeDeck.length}
                </span>
                <span className="font-mono text-[#4ADE80]">
                  Score: {correctCount}/{answeredCount}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--elevated)]">
                <div
                  className="h-full bg-[var(--primary)] transition-all duration-200"
                  style={{ width: `${((safeIndex + 1) / activeDeck.length) * 100}%` }}
                />
              </div>

              {/* FLASHCARD MODE */}
              {mode === "flashcard" ? (
                <div className="space-y-3.5">
                  <div
                    onClick={() => setFlipped((f) => !f)}
                    className="min-h-[235px] cursor-pointer rounded-2xl border border-[var(--border)] bg-[var(--elevated)] p-5 transition-colors hover:border-[#534377] flex flex-col justify-between"
                  >
                    {/* Card Top Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                          currentCard.category === "idiom"
                            ? "bg-[#FB7185]/20 text-[#FB7185]"
                            : "bg-[#38BDF8]/20 text-[#38BDF8]"
                        }`}
                      >
                        {currentCard.partOfSpeech} · {currentCard.cefrLevel}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {ttsAvailable && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                speakText(currentCard.lemma, currentCard.sourceLang, { rate: 1.0 });
                              }}
                              title="Pronounce 1x (A)"
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[#38BDF8] hover:border-[#38BDF8]/50 cursor-pointer"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              1x
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                speakText(currentCard.lemma, currentCard.sourceLang, { rate: 0.72 });
                              }}
                              title="Pronounce slow 0.75x (S)"
                              className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                            >
                              0.75x
                            </button>
                          </>
                        )}

                        {onToggleSaveCard && currentCard.rawVocab && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleBookmarkCurrent();
                            }}
                            title="Save to permanent deck (B)"
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                              isCurrentSaved
                                ? "border-[#4ADE80]/40 bg-[#4ADE80]/15 text-[#4ADE80]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:border-[#4ADE80]/50 hover:text-[var(--text)]"
                            }`}
                          >
                            {isCurrentSaved ? (
                              <BookmarkCheck className="h-3.5 w-3.5" />
                            ) : (
                              <Bookmark className="h-3.5 w-3.5" />
                            )}
                            <span>{isCurrentSaved ? "Saved" : "Save"}</span>
                          </button>
                        )}

                        {onDeleteCard && (
                          <button
                            type="button"
                            onClick={handleDeleteCurrentCard}
                            title="Delete unwanted card (Delete / Backspace)"
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--muted)] transition-colors hover:border-[#FB7185]/60 hover:text-[#FB7185] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Card Content */}
                    <div className="my-5 text-center">
                      <div className="text-2xl font-bold text-[var(--text)]">
                        {currentCard.lemma}
                      </div>
                      {flipped ? (
                        <div className="mt-3 space-y-2">
                          {currentCard.reading && (
                            <div className="font-mono text-xs text-[#38BDF8]">
                              {currentCard.reading}
                            </div>
                          )}
                          <p className="text-sm font-medium text-[var(--text)]">
                            {currentCard.contextualMeaning}
                          </p>
                          {currentCard.burmeseMeaning && (
                            <p className="myanmar-text text-sm text-[#FDE68A]">
                              {currentCard.burmeseMeaning}
                            </p>
                          )}
                          <p className="text-xs text-[var(--muted)]">
                            {currentCard.exampleTarget}
                            {currentCard.exampleEnglish
                              ? ` — ${currentCard.exampleEnglish}`
                              : ""}
                          </p>
                          {currentCard.exampleBurmese && (
                            <p className="myanmar-text text-xs text-[#FDE68A]/85">
                              {currentCard.exampleBurmese}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="mt-3 text-xs text-[var(--muted)]">
                          Click card or press <kbd className="rounded bg-[var(--card)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">Space</kbd> to flip
                        </p>
                      )}
                    </div>

                    <div className="text-center text-[11px] text-[var(--muted)]">
                      {flipped ? "Rate how well you remembered this" : "Front"}
                    </div>
                  </div>

                  {/* Rating Buttons (always clickable for fast triage, highlighted after flip) */}
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => advance(false)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/12 py-2.5 text-xs font-semibold text-[#FFE4E6] hover:bg-[#FB7185]/22 cursor-pointer"
                    >
                      <XCircle className="h-4 w-4 text-[#FB7185]" />
                      Needs Practice
                      <kbd className="hidden sm:inline rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] opacity-80">
                        ←
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={() => advance(true)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#4ADE80]/40 bg-[#4ADE80]/15 py-2.5 text-xs font-semibold text-[#4ADE80] hover:bg-[#4ADE80]/25 cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Got It
                      <kbd className="hidden sm:inline rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] opacity-80">
                        →
                      </kbd>
                    </button>
                  </div>

                  {/* Prev / Skip Utility Row */}
                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={handlePrevCard}
                      disabled={safeIndex <= 0}
                      title="Previous card ([)"
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[var(--muted)] hover:bg-[var(--elevated)] hover:text-[var(--text)] disabled:opacity-35 cursor-pointer disabled:cursor-default"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      onClick={handleSkipCard}
                      disabled={activeDeck.length <= 1}
                      title="Skip card without rating (])"
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[var(--muted)] hover:bg-[var(--elevated)] hover:text-[var(--text)] disabled:opacity-35 cursor-pointer disabled:cursor-default"
                    >
                      Skip
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                /* QUIZ MODE */
                <div className="space-y-4">
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--elevated)] p-5 text-center">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                          currentCard.category === "idiom"
                            ? "bg-[#FB7185]/20 text-[#FB7185]"
                            : "bg-[#38BDF8]/20 text-[#38BDF8]"
                        }`}
                      >
                        {currentCard.partOfSpeech} · {currentCard.cefrLevel}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {ttsAvailable && (
                          <button
                            type="button"
                            onClick={() =>
                              speakText(currentCard.lemma, currentCard.sourceLang)
                            }
                            title="Pronounce (A)"
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[#38BDF8] hover:border-[#38BDF8]/50 cursor-pointer"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            1x
                          </button>
                        )}
                        {onToggleSaveCard && currentCard.rawVocab && (
                          <button
                            type="button"
                            onClick={handleToggleBookmarkCurrent}
                            title="Save to permanent deck (B)"
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium cursor-pointer ${
                              isCurrentSaved
                                ? "border-[#4ADE80]/40 bg-[#4ADE80]/15 text-[#4ADE80]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]"
                            }`}
                          >
                            {isCurrentSaved ? (
                              <BookmarkCheck className="h-3.5 w-3.5" />
                            ) : (
                              <Bookmark className="h-3.5 w-3.5" />
                            )}
                            {isCurrentSaved ? "Saved" : "Save"}
                          </button>
                        )}
                        {onDeleteCard && (
                          <button
                            type="button"
                            onClick={handleDeleteCurrentCard}
                            title="Delete unwanted card (Delete / Backspace)"
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--muted)] hover:border-[#FB7185]/60 hover:text-[#FB7185] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-xl font-bold text-[var(--text)]">
                      {currentCard.lemma}
                    </div>
                    {currentCard.reading && (
                      <div className="mt-1 font-mono text-xs text-[var(--muted)]">
                        {currentCard.reading}
                      </div>
                    )}
                    <p className="mt-2 text-xs text-[#C9C1DC]">
                      &ldquo;{currentCard.exampleTarget}&rdquo;
                    </p>
                  </div>

                  <div className="space-y-2">
                    {quizChoices.map((choice, idx) => {
                      const isCorrect = choice.en === currentCard.contextualMeaning;
                      const isPicked = selectedChoice === choice.en;
                      let style =
                        "border-[var(--border)] bg-[var(--elevated)]/60 text-[var(--text)] hover:border-[#534377]";
                      if (selectedChoice !== null) {
                        if (isCorrect) {
                          style =
                            "border-[#4ADE80] bg-[#4ADE80]/15 text-[#4ADE80]";
                        } else if (isPicked) {
                          style =
                            "border-[#FB7185] bg-[#FB7185]/15 text-[#FFE4E6]";
                        } else {
                          style =
                            "border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)] opacity-60";
                        }
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={selectedChoice !== null}
                          onClick={() => handleSelectQuizOption(choice.en)}
                          className={`flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-snug transition-colors cursor-pointer disabled:cursor-default ${style}`}
                        >
                          <kbd className="mt-0.5 shrink-0 rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px] opacity-80">
                            {idx + 1}
                          </kbd>
                          <div className="min-w-0 flex-1">
                            <div>{choice.en}</div>
                            {choice.my && (
                              <div className="myanmar-text mt-0.5 text-[11px] text-[#FDE68A]">
                                {choice.my}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {selectedChoice !== null && (
                    <button
                      type="button"
                      onClick={() =>
                        advance(selectedChoice === currentCard.contextualMeaning)
                      }
                      className="w-full rounded-xl bg-[var(--primary)] py-2.5 text-xs font-semibold text-white hover:bg-[var(--primary-hover)] cursor-pointer"
                    >
                      {safeIndex + 1 >= activeDeck.length
                        ? "View Results (Enter)"
                        : "Next Question (Enter)"}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Compact Keyboard Shortcut Footer */}
        <div className="hidden sm:flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-[var(--border)] bg-[var(--bg)]/60 px-4 py-2 text-[11px] text-[var(--muted)]">
          {mode === "flashcard" ? (
            <>
              <span><kbd className="font-mono text-[var(--text)]">Space</kbd> Flip</span>
              <span><kbd className="font-mono text-[var(--text)]">←/→</kbd> Rate</span>
            </>
          ) : (
            <>
              <span><kbd className="font-mono text-[var(--text)]">1-4</kbd> Answer</span>
              <span><kbd className="font-mono text-[var(--text)]">Enter</kbd> Next</span>
            </>
          )}
          <span><kbd className="font-mono text-[var(--text)]">A/S</kbd> Audio</span>
          <span><kbd className="font-mono text-[var(--text)]">B</kbd> Save</span>
          <span><kbd className="font-mono text-[var(--text)]">Del</kbd> Delete</span>
          <span><kbd className="font-mono text-[var(--text)]">Z</kbd> Undo</span>
          <span><kbd className="font-mono text-[var(--text)]">Esc</kbd> Close</span>
        </div>
      </div>
    </div>
  );
}
