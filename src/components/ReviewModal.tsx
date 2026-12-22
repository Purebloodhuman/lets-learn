"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Eye,
  Flame,
  GraduationCap,
  Headphones,
  Keyboard,
  Layers,
  ListChecks,
  RotateCcw,
  Shuffle,
  SkipForward,
  SlidersHorizontal,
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
type CardFrontMode = "term" | "meaning" | "audio";
type CardOutcome = "correct" | "missed" | "skipped";

type ReviewCard = {
  id: string;
  lemma: string;
  surfaceForm: string;
  reading: string;
  partOfSpeech: string;
  category: "word" | "idiom";
  cefrLevel: string;
  contextualMeaning: string;
  burmeseMeaning?: string;
  usageNote?: string;
  exampleTarget: string;
  exampleReading?: string;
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
      prevStreak: number;
      prevOutcomes: Record<number, CardOutcome>;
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
      prevOutcomes: Record<number, CardOutcome>;
    };

interface ScopeProgress {
  index: number;
  sprintOffset: number;
  correctCount: number;
  answeredCount: number;
  streak: number;
  outcomes: Record<number, CardOutcome>;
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
const AUTO_AUDIO_KEY = "lets_learn_review_auto_audio_v1";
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

function loadAutoAudio(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(AUTO_AUDIO_KEY) === "1";
  } catch {
    return false;
  }
}

function saveAutoAudio(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUTO_AUDIO_KEY, enabled ? "1" : "0");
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

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Highlights occurrences of the target word/phrase inside an example sentence.
 */
function renderHighlightedExample(
  sentence: string,
  candidates: string[],
  sourceLang: SourceLanguage,
  isIdiom: boolean
): React.ReactNode {
  const needles = Array.from(
    new Set(candidates.map((s) => s.trim()).filter((s) => s.length > 0))
  ).sort((a, b) => b.length - a.length);

  if (!sentence || needles.length === 0) return sentence;

  const pattern = needles.map(escapeRegExp).join("|");
  const flags = sourceLang === "en" ? "gi" : "g";
  const regex = new RegExp(`(${pattern})`, flags);
  const parts = sentence.split(regex);
  if (parts.length <= 1) return sentence;

  const highlightClass = isIdiom
    ? "rounded bg-[#FB7185]/22 px-1 font-semibold text-[#FFE4E6] underline decoration-[#FB7185]/80 decoration-2 underline-offset-4"
    : "rounded bg-[#38BDF8]/20 px-1 font-semibold text-[#E0F2FE] underline decoration-[#38BDF8]/80 decoration-2 underline-offset-4";

  return parts.map((part, idx) => {
    const matched = needles.some((n) =>
      sourceLang === "en" ? part.toLowerCase() === n.toLowerCase() : part === n
    );
    return matched ? (
      <mark key={idx} className={highlightClass}>
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    );
  });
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
  const [frontMode, setFrontMode] = useState<CardFrontMode>("term");
  const [autoAudio, setAutoAudio] = useState<boolean>(() => loadAutoAudio());
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [retrySubset, setRetrySubset] = useState<ReviewCard[] | null>(null);
  const [shuffledIds, setShuffledIds] = useState<string[] | null>(null);
  const [sprintOffset, setSprintOffset] = useState(0);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<number, CardOutcome>>({});
  const [missedCards, setMissedCards] = useState<ReviewCard[]>([]);
  const [finished, setFinished] = useState(false);
  const [ratingPulse, setRatingPulse] = useState<"good" | "again" | null>(null);

  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [toast, setToast] = useState<{ text: string; canUndo?: boolean } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Remember progress per scope so closing & reopening the modal resumes right where you left off
  const savedScopeStateRef = useRef<Partial<Record<"saved" | "video", ScopeProgress>>>({});
  const lastOpenTokenRef = useRef<number>(openToken);
  const ttsAvailable = isTtsSupported();

  const showToast = useCallback((text: string, canUndo = false) => {
    setToast({ text, canUndo });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 4500);
  }, []);

  const triggerPulse = useCallback((tone: "good" | "again") => {
    setRatingPulse(tone);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = setTimeout(() => {
      setRatingPulse(null);
    }, 240);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const saveCurrentScopeSnapshot = useCallback(
    (targetScope: "saved" | "video") => {
      savedScopeStateRef.current[targetScope] = {
        index,
        sprintOffset,
        correctCount,
        answeredCount,
        streak,
        outcomes,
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
      outcomes,
      retrySubset,
      shuffledIds,
      sprintOffset,
      streak,
    ]
  );

  const switchToScope = useCallback(
    (nextScope: "saved" | "video") => {
      if (nextScope === scope) return;
      saveCurrentScopeSnapshot(scope);
      const restored = savedScopeStateRef.current[nextScope];
      setScope(nextScope);
      setFlipped(false);
      setShowHint(false);
      setSelectedChoice(null);
      setUndoStack([]);
      setToast(null);
      if (restored) {
        setIndex(restored.index);
        setSprintOffset(restored.sprintOffset);
        setCorrectCount(restored.correctCount);
        setAnsweredCount(restored.answeredCount);
        setStreak(restored.streak);
        setOutcomes(restored.outcomes);
        setMissedCards(restored.missedCards);
        setFinished(restored.finished);
        setRetrySubset(restored.retrySubset);
        setShuffledIds(restored.shuffledIds);
      } else {
        setIndex(0);
        setSprintOffset(0);
        setCorrectCount(0);
        setAnsweredCount(0);
        setStreak(0);
        setOutcomes({});
        setMissedCards([]);
        setFinished(false);
        setRetrySubset(null);
        setShuffledIds(null);
      }
    },
    [saveCurrentScopeSnapshot, scope]
  );

  // Sync requested scope when modal re-opens from a different entry point
  useEffect(() => {
    if (!isOpen || openToken === lastOpenTokenRef.current) return;
    lastOpenTokenRef.current = openToken;
    setOptionsOpen(false);
    setShortcutsOpen(false);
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
            surfaceForm: item.surfaceForm,
            reading: item.reading,
            partOfSpeech: item.partOfSpeech,
            category: item.category,
            cefrLevel: item.cefrLevel,
            contextualMeaning: item.contextualMeaning,
            burmeseMeaning: item.burmeseMeaning,
            usageNote: item.usageNote,
            exampleTarget: item.exampleSentence.target,
            exampleReading: item.exampleSentence.reading,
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
            surfaceForm: item.surfaceForm,
            reading: item.reading,
            partOfSpeech: item.partOfSpeech,
            category: item.category,
            cefrLevel: item.cefrLevel,
            contextualMeaning: item.contextualMeaning,
            burmeseMeaning: item.burmeseMeaning,
            usageNote: item.usageNote,
            exampleTarget: item.exampleSentence.target,
            exampleReading: item.exampleSentence.reading,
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

  // Auto-play pronunciation when moving to a new card (if enabled or in Listening front mode)
  useEffect(() => {
    if (!isOpen || finished || !currentCard || !ttsAvailable) return;
    if (autoAudio || (mode === "flashcard" && frontMode === "audio" && !flipped)) {
      speakText(currentCard.lemma, currentCard.sourceLang, { rate: 1.0 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentCard?.id, safeIndex, finished, mode, frontMode, autoAudio]);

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
      setShowHint(false);
      setSelectedChoice(null);
      setCorrectCount(0);
      setAnsweredCount(0);
      setStreak(0);
      setOutcomes({});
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

  const handleToggleAutoAudio = useCallback(() => {
    setAutoAudio((prev) => {
      const next = !prev;
      saveAutoAudio(next);
      return next;
    });
  }, []);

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
          prevStreak: streak,
          prevOutcomes: outcomes,
          prevMissedCards: missedCards,
          prevFinished: finished,
        },
      ]);

      triggerPulse(knewIt ? "good" : "again");
      setAnsweredCount((n) => n + 1);
      setOutcomes((prev) => ({
        ...prev,
        [safeIndex]: knewIt ? "correct" : "missed",
      }));

      if (knewIt) {
        setCorrectCount((c) => c + 1);
        setStreak((s) => s + 1);
      } else {
        setStreak(0);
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
        setShowHint(false);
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
      outcomes,
      safeIndex,
      streak,
      triggerPulse,
    ]
  );

  const handlePrevCard = useCallback(() => {
    if (safeIndex <= 0) return;
    setIndex(safeIndex - 1);
    setFlipped(false);
    setShowHint(false);
    setSelectedChoice(null);
  }, [safeIndex]);

  const handleSkipCard = useCallback(() => {
    if (activeDeck.length <= 1) return;
    setOutcomes((prev) => (prev[safeIndex] ? prev : { ...prev, [safeIndex]: "skipped" }));
    if (safeIndex + 1 >= activeDeck.length) {
      setFinished(true);
    } else {
      setIndex(safeIndex + 1);
      setFlipped(false);
      setShowHint(false);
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
    showToast(
      willSave
        ? `Saved "${currentCard.lemma}" to deck`
        : `Removed "${currentCard.lemma}" from Saved`
    );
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
          prevOutcomes: outcomes,
        },
      ]);

      if (retrySubset) {
        setRetrySubset((prev) => (prev ? prev.filter((c) => c.id !== deletedId) : null));
      }
      setMissedCards((prev) => prev.filter((c) => c.id !== deletedId));
      setFlipped(false);
      setShowHint(false);
      setSelectedChoice(null);

      // Shift outcomes above deleted index down by 1
      setOutcomes((prev) => {
        const next: Record<number, CardOutcome> = {};
        for (const [k, v] of Object.entries(prev)) {
          const idxNum = Number(k);
          if (idxNum < safeIndex) next[idxNum] = v;
          else if (idxNum > safeIndex) next[idxNum - 1] = v;
        }
        return next;
      });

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
      outcomes,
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
      setStreak(last.prevStreak);
      setOutcomes(last.prevOutcomes);
      setMissedCards(last.prevMissedCards);
      setFinished(last.prevFinished);
      setFlipped(false);
      setShowHint(false);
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
      setOutcomes(last.prevOutcomes);
      setIndex(last.prevIndex);
      setFinished(last.prevFinished);
      setFlipped(false);
      setShowHint(false);
      setSelectedChoice(null);
      showToast(`Restored "${last.card.lemma}"`);
    }
  }, [onRestoreCard, showToast, sprintOffset, undoStack]);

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
        if (optionsOpen || shortcutsOpen) {
          setOptionsOpen(false);
          setShortcutsOpen(false);
          return;
        }
        onClose();
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        setOptionsOpen(false);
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

      if (e.key === "e" || e.key === "E") {
        e.preventDefault();
        if (ttsAvailable && currentCard.exampleTarget) {
          speakText(currentCard.exampleTarget, currentCard.sourceLang, { rate: 0.95 });
        }
        return;
      }

      if (e.key === "h" || e.key === "H") {
        if (mode === "flashcard" && !flipped) {
          e.preventDefault();
          setShowHint((v) => !v);
        }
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
    flipped,
    handleDeleteCurrentCard,
    handlePrevCard,
    handleSelectQuizOption,
    handleSkipCard,
    handleToggleBookmarkCurrent,
    handleUndo,
    isOpen,
    mode,
    onClose,
    optionsOpen,
    quizChoices,
    selectedChoice,
    shortcutsOpen,
    ttsAvailable,
    undoStack.length,
  ]);

  if (!isOpen) return null;

  const isCurrentSaved = currentCard ? savedIds.has(currentCard.id) : false;
  const isCurrentIdiom = currentCard?.category === "idiom";
  const missedCount = Math.max(0, answeredCount - correctCount);
  const remainingCount = Math.max(0, activeDeck.length - answeredCount);

  const optionsSummary = [
    sessionSize === "all" ? `All (${orderedDeck.length})` : `${sessionSize} cards`,
    categoryFilter === "all"
      ? null
      : categoryFilter === "word"
        ? "Words"
        : "Idioms",
    frontMode === "meaning"
      ? "Recall"
      : frontMode === "audio"
        ? "Listening"
        : null,
    autoAudio ? "Auto 🔊" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const cardRingStyle =
    ratingPulse === "good"
      ? "border-[#4ADE80]/80 shadow-[0_0_28px_rgba(74,222,128,0.2)]"
      : ratingPulse === "again"
        ? "border-[#FB7185]/80 shadow-[0_0_28px_rgba(251,113,133,0.22)]"
        : isCurrentIdiom
          ? "border-[#FB7185]/30 hover:border-[#FB7185]/55"
          : "border-[#38BDF8]/25 hover:border-[#38BDF8]/50";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-2 sm:p-3 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-modal-title"
    >
      <div
        style={{ height: "min(650px, 92vh)" }}
        className="relative flex w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--card)] shadow-2xl shadow-black/70"
      >
        {/* Streamlined Single-Row Header */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border)] bg-[#151120] px-4 py-2.5 sm:px-6">
          {/* Left: Brand + Mode & Deck Switchers */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 pr-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--primary)]/18 text-[#FB7185]">
                <GraduationCap className="h-4 w-4" aria-hidden="true" />
              </div>
              <h2
                id="review-modal-title"
                className="hidden text-sm font-bold tracking-tight text-[var(--text)] sm:block"
              >
                Review
              </h2>
            </div>

            <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode("flashcard");
                  setFlipped(false);
                  setShowHint(false);
                  setSelectedChoice(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                  mode === "flashcard"
                    ? "bg-[var(--primary)] text-white"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("quiz");
                  setFlipped(false);
                  setShowHint(false);
                  setSelectedChoice(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                  mode === "quiz"
                    ? "bg-[var(--primary)] text-white"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Quiz</span>
              </button>
            </div>

            <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs">
              {videoVocab.length > 0 && (
                <button
                  type="button"
                  onClick={() => switchToScope("video")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    scope === "video"
                      ? "bg-[#38BDF8]/20 text-[#E0F2FE]"
                      : "text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  Video ({videoVocab.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => switchToScope("saved")}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  scope === "saved"
                    ? "bg-[#38BDF8]/20 text-[#E0F2FE]"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                Saved ({savedItems.length})
              </button>
            </div>
          </div>

          {/* Right: Options Pill + Undo + Shortcuts + Close */}
          <div className="flex items-center gap-1.5">
            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                title="Undo last action (Z)"
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/12 px-2.5 text-xs font-semibold text-[#FEF3C7] transition-colors hover:bg-[#FBBF24]/22 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Undo</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setOptionsOpen((v) => !v);
                setShortcutsOpen(false);
              }}
              aria-expanded={optionsOpen}
              title="Deck filters, sprint size, study direction & audio options"
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                optionsOpen
                  ? "border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#E0F2FE]"
                  : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline max-w-[180px] truncate">
                {optionsSummary}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShortcutsOpen((v) => !v);
                setOptionsOpen(false);
              }}
              aria-expanded={shortcutsOpen}
              title="Keyboard shortcuts (?)"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                shortcutsOpen
                  ? "border-[#FB7185]/60 bg-[#FB7185]/15 text-[#FFE4E6]"
                  : "border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close review modal"
              title="Close (Esc)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--elevated)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Floating Study Options Overlay (never shifts modal height) */}
        {optionsOpen && (
          <div className="absolute inset-x-0 top-[53px] z-30 border-b border-[var(--border)] bg-[#120E1C]/98 px-4 py-3.5 text-xs shadow-2xl backdrop-blur-md sm:px-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Category Filter */}
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Category
                </div>
                <div className="flex flex-wrap gap-1.5">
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
                      className={`rounded-lg border px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                        categoryFilter === cat.id
                          ? "border-[#FB7185]/60 bg-[#FB7185]/15 text-[#FFE4E6]"
                          : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sprint Size + Shuffle */}
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Sprint Size &amp; Order
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--card)] p-0.5">
                    {SESSION_SIZES.map((sz) => (
                      <button
                        key={String(sz)}
                        type="button"
                        onClick={() => handleChangeSessionSize(sz)}
                        className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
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
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                      shuffledIds
                        ? "border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#E0F2FE]"
                        : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                    Shuffle
                  </button>
                </div>
              </div>

              {/* Card Front Mode */}
              {mode === "flashcard" && (
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Front of Card
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: "term", label: "Word → Meaning" },
                        { id: "meaning", label: "Meaning → Word" },
                        { id: "audio", label: "Listening Only" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setFrontMode(opt.id);
                          setFlipped(false);
                          setShowHint(false);
                        }}
                        className={`rounded-lg border px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                          frontMode === opt.id
                            ? "border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#E0F2FE]"
                            : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Auto-play Audio */}
              {ttsAvailable && (
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Audio Study
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleAutoAudio}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 font-medium transition-colors cursor-pointer ${
                      autoAudio
                        ? "border-[#4ADE80]/50 bg-[#4ADE80]/15 text-[#4ADE80]"
                        : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Auto-play pronunciation: {autoAudio ? "ON" : "OFF"}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Floating Keyboard Shortcuts Overlay */}
        {shortcutsOpen && (
          <div className="absolute inset-x-0 top-[53px] z-30 border-b border-[var(--border)] bg-[#120E1C]/98 px-4 py-3 text-xs shadow-2xl backdrop-blur-md sm:px-6">
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[var(--muted)]">
              {mode === "flashcard" ? (
                <>
                  <span>
                    <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                      Space
                    </kbd>{" "}
                    Flip card
                  </span>
                  <span>
                    <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                      H
                    </kbd>{" "}
                    Peek reading
                  </span>
                  <span>
                    <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                      ← / →
                    </kbd>{" "}
                    Rate card
                  </span>
                </>
              ) : (
                <>
                  <span>
                    <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                      1–4
                    </kbd>{" "}
                    Choose answer
                  </span>
                  <span>
                    <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                      Enter
                    </kbd>{" "}
                    Next
                  </span>
                </>
              )}
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  A / S
                </kbd>{" "}
                Word audio (1x / slow)
              </span>
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  E
                </kbd>{" "}
                Example audio
              </span>
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  B
                </kbd>{" "}
                Save
              </span>
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  [ / ]
                </kbd>{" "}
                Prev / Skip
              </span>
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  Del
                </kbd>{" "}
                Delete
              </span>
              <span>
                <kbd className="rounded bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
                  Z
                </kbd>{" "}
                Undo
              </span>
            </div>
          </div>
        )}

        {/* Fixed-Height Flex Body */}
        <div className="relative flex min-h-0 flex-1 flex-col px-4 py-3 sm:px-6 sm:py-3.5">
          {/* Floating Action / Undo Toast (never shifts layout) */}
          {toast && (
            <div className="pointer-events-auto absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-[var(--border)] bg-[#1A1525]/95 px-4 py-1.5 text-xs text-[var(--text)] shadow-xl backdrop-blur-md">
              <span>{toast.text}</span>
              {toast.canUndo && undoStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndo}
                  className="inline-flex items-center gap-1 rounded-full bg-[#FBBF24]/20 px-2.5 py-0.5 font-semibold text-[#FEF3C7] hover:bg-[#FBBF24]/30 cursor-pointer"
                >
                  <Undo2 className="h-3 w-3" aria-hidden="true" />
                  Undo (Z)
                </button>
              )}
            </div>
          )}

          {finished ? (
            <div className="my-auto space-y-6 py-8 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#4ADE80]/15 text-[#4ADE80]">
                <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-2xl font-bold text-[var(--text)]">
                  {sessionSize !== "all" && !retrySubset
                    ? "Sprint Complete!"
                    : "Session Complete!"}
                </h3>
                <p className="mt-2 text-base text-[var(--muted)]">
                  {answeredCount > 0 ? (
                    <>
                      You got{" "}
                      <strong className="text-[#4ADE80]">{correctCount}</strong> out of{" "}
                      <strong className="text-[var(--text)]">{answeredCount}</strong> right (
                      <strong className="text-[var(--text)]">
                        {Math.round((correctCount / answeredCount) * 100)}%
                      </strong>
                      ).
                    </>
                  ) : (
                    "All cards in this sprint were reviewed or removed."
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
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
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--primary-hover)] cursor-pointer"
                  >
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    Next {Math.min(sessionSize, remainingAfterSprint)} Cards (
                    {remainingAfterSprint} left)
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
                    className="inline-flex items-center gap-2 rounded-xl border border-[#FB7185]/50 bg-[#FB7185]/15 px-5 py-2.5 text-sm font-semibold text-[#FFE4E6] hover:bg-[#FB7185]/25 cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Retry {missedCards.length} Missed
                  </button>
                )}
                {orderedDeck.length > 0 && (
                  <button
                    type="button"
                    onClick={handleShuffleNow}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-5 py-2.5 text-sm font-medium text-[var(--text)] hover:border-[#534377] cursor-pointer"
                  >
                    <Shuffle className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                    Shuffle &amp; Restart
                  </button>
                )}
              </div>
            </div>
          ) : activeDeck.length === 0 ? (
            <div className="my-auto py-12 text-center text-sm text-[var(--muted)]">
              No vocabulary items match this filter yet.
            </div>
          ) : currentCard ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              {/* Rich Outcome Progress Strip */}
              <div className="shrink-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--text)]">
                      {safeIndex + 1} / {activeDeck.length}
                    </span>
                    <span className="text-[var(--muted)]">
                      {retrySubset
                        ? "Retry missed"
                        : sessionSize !== "all"
                          ? `Sprint ${Math.min(sprintOffset + 1, orderedDeck.length)}–${Math.min(
                              sprintOffset + activeDeck.length,
                              orderedDeck.length
                            )} of ${orderedDeck.length}`
                          : "Full deck"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 font-mono text-xs">
                    {streak >= 2 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FBBF24]/15 px-2 py-0.5 text-[11px] font-semibold text-[#FDE68A]">
                        <Flame className="h-3 w-3 text-[#FBBF24]" aria-hidden="true" />
                        {streak}
                      </span>
                    )}
                    <span className="text-[#4ADE80]">✓ {correctCount}</span>
                    {missedCount > 0 && (
                      <span className="text-[#FB7185]">↻ {missedCount}</span>
                    )}
                    <span className="text-[var(--muted)]">{remainingCount} left</span>
                  </div>
                </div>

                {/* Segmented Bar (<=40 cards) or Smooth Proportional Bar (>40 cards) */}
                {activeDeck.length <= 40 ? (
                  <div className="flex h-2 w-full gap-1">
                    {activeDeck.map((c, idx) => {
                      const out = outcomes[idx];
                      const isCurrent = idx === safeIndex;
                      let segColor = "bg-[var(--elevated)]";
                      if (out === "correct") segColor = "bg-[#4ADE80]";
                      else if (out === "missed") segColor = "bg-[#FB7185]";
                      else if (out === "skipped") segColor = "bg-[#534377]";
                      else if (isCurrent) segColor = "bg-[var(--primary)]";

                      return (
                        <div
                          key={c.id}
                          className={`h-full flex-1 rounded-full transition-colors ${segColor} ${
                            isCurrent ? "ring-1 ring-white/40" : ""
                          }`}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--elevated)]">
                    <div
                      className="h-full bg-[#4ADE80] transition-all duration-200"
                      style={{ width: `${(correctCount / activeDeck.length) * 100}%` }}
                    />
                    <div
                      className="h-full bg-[#FB7185] transition-all duration-200"
                      style={{ width: `${(missedCount / activeDeck.length) * 100}%` }}
                    />
                  </div>
                )}
              </div>

              {/* FLASHCARD MODE */}
              {mode === "flashcard" ? (
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                  {/* Hero Cinema Flashcard (fills fixed modal frame cleanly — 0px jump on flip) */}
                  <div
                    onClick={() => setFlipped((f) => !f)}
                    className={`relative flex min-h-0 flex-1 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border bg-gradient-to-b from-[#231C33] to-[#1A1526] px-5 py-4 sm:px-6 sm:py-5 transition-colors duration-200 ${cardRingStyle}`}
                  >
                    {/* Subtle category-tinted top rim highlight */}
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-0 top-0 h-0.5 ${
                        isCurrentIdiom
                          ? "bg-gradient-to-r from-transparent via-[#FB7185]/70 to-transparent"
                          : "bg-gradient-to-r from-transparent via-[#38BDF8]/70 to-transparent"
                      }`}
                    />

                    {/* Card Top Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          isCurrentIdiom
                            ? "bg-[#FB7185]/18 text-[#FFE4E6]"
                            : "bg-[#38BDF8]/18 text-[#E0F2FE]"
                        }`}
                      >
                        {currentCard.partOfSpeech} · {currentCard.cefrLevel}
                      </span>

                      <div className="flex items-center gap-1.5">
                        {ttsAvailable && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                speakText(currentCard.lemma, currentCard.sourceLang, {
                                  rate: 1.0,
                                });
                              }}
                              title="Pronounce 1x (A)"
                              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-2.5 text-xs font-medium text-[#38BDF8] transition-colors hover:border-[#38BDF8]/60 cursor-pointer"
                            >
                              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>1x</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                speakText(currentCard.lemma, currentCard.sourceLang, {
                                  rate: 0.72,
                                });
                              }}
                              title="Pronounce slow 0.75x (S)"
                              className="inline-flex h-8 items-center rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-2.5 text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--text)] cursor-pointer"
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
                            className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                              isCurrentSaved
                                ? "border-[#4ADE80]/45 bg-[#4ADE80]/15 text-[#4ADE80]"
                                : "border-[var(--border)] bg-[var(--card)]/90 text-[var(--muted)] hover:border-[#4ADE80]/50 hover:text-[var(--text)]"
                            }`}
                          >
                            {isCurrentSaved ? (
                              <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{isCurrentSaved ? "Saved" : "Save"}</span>
                          </button>
                        )}

                        {onDeleteCard && (
                          <>
                            <span
                              aria-hidden="true"
                              className="mx-0.5 h-4 w-px bg-[var(--border)]"
                            />
                            <button
                              type="button"
                              onClick={handleDeleteCurrentCard}
                              aria-label="Delete card"
                              title="Delete unwanted card (Delete)"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--muted)]/75 transition-colors hover:bg-[#FB7185]/15 hover:text-[#FB7185] cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Card Main Stage */}
                    {!flipped ? (
                      /* FRONT OF CARD */
                      <div className="my-auto flex flex-col items-center justify-center py-6 text-center">
                        {frontMode === "term" ? (
                          <>
                            <div className="text-balance text-4xl font-extrabold tracking-tight text-[var(--text)] sm:text-5xl">
                              {currentCard.lemma}
                            </div>

                            {currentCard.reading && (
                              <div className="mt-5">
                                {showHint ? (
                                  <div className="rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-4 py-1.5 font-mono text-base font-medium text-[#38BDF8] sm:text-lg">
                                    {currentCard.reading}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setShowHint(true);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)]/80 px-3.5 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[#38BDF8]/50 hover:text-[var(--text)] cursor-pointer"
                                  >
                                    <Eye className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                                    <span>Peek reading</span>
                                    <kbd className="rounded bg-black/25 px-1 font-mono text-[10px]">
                                      H
                                    </kbd>
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        ) : frontMode === "meaning" ? (
                          <div className="max-w-xl space-y-3">
                            <p className="text-balance text-xl font-semibold leading-snug text-[var(--text)] sm:text-2xl">
                              {currentCard.contextualMeaning}
                            </p>
                            {currentCard.burmeseMeaning && (
                              <p className="myanmar-text text-lg text-[#FDE68A]">
                                {currentCard.burmeseMeaning}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-4">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (ttsAvailable) {
                                  speakText(currentCard.lemma, currentCard.sourceLang, {
                                    rate: 1.0,
                                  });
                                }
                              }}
                              className="flex h-20 w-20 items-center justify-center rounded-full border border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#38BDF8] shadow-lg shadow-[#38BDF8]/15 transition-transform hover:scale-105 cursor-pointer"
                            >
                              <Volume2 className="h-9 w-9" aria-hidden="true" />
                            </button>
                            <p className="text-sm text-[var(--muted)]">
                              Listen and recall the word &amp; meaning
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      /* BACK OF CARD — Wide, Spacious, High-Contrast Layout (0px height jump) */
                      <div className="my-auto max-h-full space-y-3 overflow-y-auto py-1">
                        {/* Word + Reading inline on one clean baseline */}
                        <div className="flex flex-wrap items-baseline justify-center gap-x-3.5 gap-y-1 text-center">
                          <div className="text-3xl font-extrabold tracking-tight text-[var(--text)] sm:text-4xl">
                            {currentCard.lemma}
                          </div>
                          {currentCard.reading && (
                            <div className="font-mono text-base font-medium text-[#38BDF8] sm:text-lg">
                              {currentCard.reading}
                            </div>
                          )}
                        </div>

                        {/* Meaning Block */}
                        <div className="space-y-1.5 text-center">
                          <p className="mx-auto max-w-3xl text-lg font-semibold leading-snug text-[var(--text)] sm:text-xl">
                            {currentCard.contextualMeaning}
                          </p>
                          {currentCard.burmeseMeaning && (
                            <p className="myanmar-text mx-auto max-w-3xl text-lg font-medium text-[#FDE68A]">
                              {currentCard.burmeseMeaning}
                            </p>
                          )}
                          {currentCard.usageNote && (
                            <p className="mx-auto max-w-3xl text-xs leading-snug text-[var(--muted)] sm:text-sm">
                              {currentCard.usageNote}
                            </p>
                          )}
                        </div>

                        {/* Dedicated High-Legibility Example Card */}
                        {currentCard.exampleTarget && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="rounded-xl border border-[var(--border)]/90 bg-[#120E1D] px-4 py-3 text-left shadow-inner"
                          >
                            <div className="mb-1 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--muted)]">
                                Example
                              </span>
                              {ttsAvailable && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    speakText(
                                      currentCard.exampleTarget,
                                      currentCard.sourceLang,
                                      { rate: 0.95 }
                                    );
                                  }}
                                  title="Listen to example sentence (E)"
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] font-medium text-[#38BDF8] transition-colors hover:border-[#38BDF8]/50 cursor-pointer"
                                >
                                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                                  <span>Listen</span>
                                </button>
                              )}
                            </div>

                            <p className="text-lg font-medium leading-snug text-[#F8F7FC] sm:text-xl">
                              {renderHighlightedExample(
                                currentCard.exampleTarget,
                                [currentCard.surfaceForm, currentCard.lemma],
                                currentCard.sourceLang,
                                isCurrentIdiom
                              )}
                            </p>

                            {currentCard.exampleReading && (
                              <p className="mt-0.5 font-mono text-sm text-[var(--muted)]">
                                {currentCard.exampleReading}
                              </p>
                            )}

                            {currentCard.exampleEnglish && (
                              <p className="mt-1 text-sm leading-snug text-[#D4CCE6] sm:text-base">
                                {currentCard.exampleEnglish}
                              </p>
                            )}

                            {currentCard.exampleBurmese && (
                              <p className="myanmar-text mt-1 text-base text-[#FDE68A]">
                                {currentCard.exampleBurmese}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Subtle Flip Hint Footer (front only to keep back compact) */}
                    {!flipped && (
                      <div className="text-center text-xs text-[var(--muted)]/80">
                        Click card or press Space to reveal
                      </div>
                    )}
                  </div>

                  {/* Progressive Action Row: Prev | Primary Action(s) | Skip */}
                  <div className="shrink-0 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handlePrevCard}
                      disabled={safeIndex <= 0}
                      title="Previous card ([)"
                      className="inline-flex h-11 shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--elevated)]/80 px-3 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[#534377] hover:text-[var(--text)] disabled:opacity-30 cursor-pointer disabled:cursor-default"
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      <span className="hidden sm:inline">Prev</span>
                    </button>

                    {!flipped ? (
                      <button
                        type="button"
                        onClick={() => setFlipped(true)}
                        className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] text-sm font-semibold text-white shadow-lg shadow-[#E11D48]/25 transition-colors hover:bg-[var(--primary-hover)] cursor-pointer"
                      >
                        <span>Show Answer</span>
                        <kbd className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white/90">
                          Space
                        </kbd>
                      </button>
                    ) : (
                      <div className="grid flex-1 grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => advance(false)}
                          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#FB7185]/50 bg-[#FB7185]/14 text-sm font-semibold text-[#FFE4E6] transition-colors hover:bg-[#FB7185]/24 cursor-pointer"
                        >
                          <XCircle className="h-4 w-4 text-[#FB7185]" aria-hidden="true" />
                          <span>Needs Practice</span>
                          <kbd className="hidden rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] opacity-85 sm:inline">
                            ←
                          </kbd>
                        </button>
                        <button
                          type="button"
                          onClick={() => advance(true)}
                          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#4ADE80]/50 bg-[#4ADE80]/15 text-sm font-semibold text-[#4ADE80] transition-colors hover:bg-[#4ADE80]/25 cursor-pointer"
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>Got It</span>
                          <kbd className="hidden rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] opacity-85 sm:inline">
                            →
                          </kbd>
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleSkipCard}
                      disabled={activeDeck.length <= 1}
                      title="Skip card without rating (])"
                      className="inline-flex h-11 shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--elevated)]/80 px-3 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[#534377] hover:text-[var(--text)] disabled:opacity-30 cursor-pointer disabled:cursor-default"
                    >
                      <span className="hidden sm:inline">Skip</span>
                      <SkipForward className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                /* QUIZ MODE — Larger Typography & Highlighted Context */
                <div className="flex min-h-0 flex-1 flex-col justify-between gap-3 overflow-y-auto">
                  <div className="rounded-2xl border border-[var(--border)] bg-gradient-to-b from-[#231C33] to-[#1A1526] p-5 sm:p-6 text-center">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          isCurrentIdiom
                            ? "bg-[#FB7185]/18 text-[#FFE4E6]"
                            : "bg-[#38BDF8]/18 text-[#E0F2FE]"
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
                            className="inline-flex h-8 items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--card)] px-2.5 text-xs text-[#38BDF8] hover:border-[#38BDF8]/50 cursor-pointer"
                          >
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>1x</span>
                          </button>
                        )}
                        {onToggleSaveCard && currentCard.rawVocab && (
                          <button
                            type="button"
                            onClick={handleToggleBookmarkCurrent}
                            title="Save to permanent deck (B)"
                            className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-medium cursor-pointer ${
                              isCurrentSaved
                                ? "border-[#4ADE80]/45 bg-[#4ADE80]/15 text-[#4ADE80]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]"
                            }`}
                          >
                            {isCurrentSaved ? (
                              <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{isCurrentSaved ? "Saved" : "Save"}</span>
                          </button>
                        )}
                        {onDeleteCard && (
                          <button
                            type="button"
                            onClick={handleDeleteCurrentCard}
                            aria-label="Delete card"
                            title="Delete unwanted card (Delete)"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--muted)]/75 hover:bg-[#FB7185]/15 hover:text-[#FB7185] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-3xl font-extrabold text-[var(--text)] sm:text-4xl">
                      {currentCard.lemma}
                    </div>
                    {currentCard.reading && (
                      <div className="mt-1.5 font-mono text-base text-[#38BDF8]">
                        {currentCard.reading}
                      </div>
                    )}
                    {currentCard.exampleTarget && (
                      <p className="mt-3 rounded-xl border border-[var(--border)]/70 bg-[#120E1D] px-4 py-2.5 text-base leading-relaxed text-[#E5E0F2] sm:text-lg">
                        {renderHighlightedExample(
                          currentCard.exampleTarget,
                          [currentCard.surfaceForm, currentCard.lemma],
                          currentCard.sourceLang,
                          isCurrentIdiom
                        )}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2.5">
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
                            "border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)] opacity-55";
                        }
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={selectedChoice !== null}
                          onClick={() => handleSelectQuizOption(choice.en)}
                          className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left text-sm leading-snug transition-colors cursor-pointer disabled:cursor-default sm:text-base ${style}`}
                        >
                          <kbd className="mt-0.5 shrink-0 rounded bg-black/25 px-1.5 py-0.5 font-mono text-xs opacity-80">
                            {idx + 1}
                          </kbd>
                          <div className="min-w-0 flex-1">
                            <div className="font-medium">{choice.en}</div>
                            {choice.my && (
                              <div className="myanmar-text mt-1 text-sm text-[#FDE68A]">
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
                      className="h-12 w-full rounded-xl bg-[var(--primary)] text-sm font-semibold text-white shadow-lg shadow-[#E11D48]/25 hover:bg-[var(--primary-hover)] cursor-pointer"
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
      </div>
    </div>
  );
}
