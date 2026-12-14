"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  GraduationCap,
  Layers,
  ListChecks,
  RotateCcw,
  Trash2,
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
};

interface ReviewModalProps {
  isOpen: boolean;
  initialScope: "saved" | "video";
  savedItems: SavedVocabItem[];
  videoVocab: VocabEntry[];
  videoSourceLang?: SourceLanguage;
  onRecordSavedResult: (id: string, knewIt: boolean) => void;
  onDeleteCard?: (id: string, isSavedDeck: boolean) => void;
  onClose: () => void;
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
  initialScope,
  savedItems,
  videoVocab,
  videoSourceLang = "en",
  onRecordSavedResult,
  onDeleteCard,
  onClose,
}: ReviewModalProps) {
  const [scope, setScope] = useState<"saved" | "video">(
    initialScope === "video" && videoVocab.length > 0
      ? "video"
      : savedItems.length > 0
        ? "saved"
        : "video"
  );
  const [mode, setMode] = useState<"flashcard" | "quiz">("flashcard");
  const [deckSubset, setDeckSubset] = useState<ReviewCard[] | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [missedCards, setMissedCards] = useState<ReviewCard[]>([]);
  const [finished, setFinished] = useState(false);
  const ttsAvailable = isTtsSupported();

  const fullDeck: ReviewCard[] = useMemo(() => {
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
          }));

    const seen = new Set<string>();
    return rawCards.filter((card) => {
      const key = `${card.sourceLang}::${normalizeLemmaKey(card.lemma)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [savedItems, scope, videoSourceLang, videoVocab]);

  const activeDeck = deckSubset ?? fullDeck;
  const currentCard = activeDeck[index] ?? null;

  // Build deterministic 4 choices per question for quiz mode
  const quizChoices = useMemo(() => {
    if (!currentCard || mode !== "quiz") return [];
    const distractors = shuffle(
      fullDeck
        .filter((c) => c.id !== currentCard.id && c.contextualMeaning !== currentCard.contextualMeaning)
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

  if (!isOpen) return null;

  function resetSession(nextSubset: ReviewCard[] | null = null) {
    setDeckSubset(nextSubset);
    setIndex(0);
    setFlipped(false);
    setSelectedChoice(null);
    setCorrectCount(0);
    setAnsweredCount(0);
    setMissedCards([]);
    setFinished(false);
  }

  function advance(knewIt: boolean) {
    if (!currentCard) return;
    setAnsweredCount((n) => n + 1);
    if (knewIt) {
      setCorrectCount((c) => c + 1);
    } else {
      setMissedCards((prev) => [...prev, currentCard]);
    }
    if (currentCard.isSavedDeck) {
      onRecordSavedResult(currentCard.id, knewIt);
    }

    if (index + 1 >= activeDeck.length) {
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
      setFlipped(false);
      setSelectedChoice(null);
    }
  }

  function handleSelectQuizOption(choice: string) {
    if (selectedChoice !== null || !currentCard) return;
    setSelectedChoice(choice);
  }

  function handleDeleteCurrentCard(e: React.MouseEvent) {
    e.stopPropagation();
    if (!currentCard) return;
    const deletedId = currentCard.id;
    const remainingCount = activeDeck.length - 1;

    if (deckSubset) {
      setDeckSubset((prev) => (prev ? prev.filter((c) => c.id !== deletedId) : null));
    }
    setMissedCards((prev) => prev.filter((c) => c.id !== deletedId));
    setFlipped(false);
    setSelectedChoice(null);

    if (remainingCount <= 0) {
      setIndex(0);
      if (answeredCount > 0) setFinished(true);
    } else if (index >= remainingCount) {
      // Deleted the final remaining card: finish session instead of jumping backward to an already-answered card
      setFinished(true);
    }

    onDeleteCard?.(deletedId, currentCard.isSavedDeck);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-modal-title"
    >
      <div className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)]/15 text-[#FB7185]">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <h2 id="review-modal-title" className="text-base font-semibold text-[var(--text)]">
                Flashcard &amp; Quiz Review
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Practice highlighted terms &amp; saved vocabulary
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--elevated)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode & Deck Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--elevated)]/40 px-5 py-2.5 text-xs">
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
            <button
              type="button"
              onClick={() => {
                setMode("flashcard");
                resetSession(null);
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
                resetSession(null);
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
                onClick={() => {
                  setScope("video");
                  resetSession(null);
                }}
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
              onClick={() => {
                setScope("saved");
                resetSession(null);
              }}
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

        {/* Body */}
        <div className="p-5">
          {finished ? (
            <div className="space-y-5 py-4 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#4ADE80]/15 text-[#4ADE80]">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[var(--text)]">
                  Session Complete!
                </h3>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {answeredCount > 0 ? (
                    <>
                      You got <strong className="text-[#4ADE80]">{correctCount}</strong> out of{" "}
                      <strong className="text-[var(--text)]">{answeredCount}</strong> right (
                      {Math.round((correctCount / answeredCount) * 100)}%).
                    </>
                  ) : (
                    "All cards in this session were reviewed or removed."
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {missedCards.length > 0 && (
                  <button
                    type="button"
                    onClick={() => resetSession(missedCards)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--primary-hover)] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry {missedCards.length} Missed
                  </button>
                )}
                {fullDeck.length > 0 && (
                  <button
                    type="button"
                    onClick={() => resetSession(shuffle(fullDeck))}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--elevated)] px-4 py-2 text-xs font-medium text-[var(--text)] hover:border-[#534377] cursor-pointer"
                  >
                    Shuffle &amp; Restart
                  </button>
                )}
              </div>
            </div>
          ) : activeDeck.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--muted)]">
              No vocabulary items available in this deck yet.
            </div>
          ) : currentCard ? (
            <div className="space-y-4">
              {/* Progress */}
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <span>
                  Card {index + 1} of {activeDeck.length}
                </span>
                <span className="font-mono text-[#4ADE80]">
                  Score: {correctCount}/{answeredCount}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--elevated)]">
                <div
                  className="h-full bg-[var(--primary)] transition-all"
                  style={{ width: `${((index + 1) / activeDeck.length) * 100}%` }}
                />
              </div>

              {/* FLASHCARD MODE */}
              {mode === "flashcard" ? (
                <div className="space-y-4">
                  <div
                    onClick={() => setFlipped((f) => !f)}
                    className="min-h-[220px] cursor-pointer rounded-2xl border border-[var(--border)] bg-[var(--elevated)] p-6 transition-colors hover:border-[#534377] flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between">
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
                            onClick={(e) => {
                              e.stopPropagation();
                              speakText(currentCard.lemma, currentCard.sourceLang);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs text-[#38BDF8] hover:border-[#38BDF8]/50 cursor-pointer"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            Listen
                          </button>
                        )}
                        {onDeleteCard && (
                          <button
                            type="button"
                            onClick={handleDeleteCurrentCard}
                            title="Delete unwanted card"
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--muted)] transition-colors hover:border-[#FB7185]/60 hover:text-[#FB7185] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>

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
                          Click card to reveal meaning &amp; example
                        </p>
                      )}
                    </div>

                    <div className="text-center text-[11px] text-[var(--muted)]">
                      {flipped ? "Rate how well you remembered this" : "Front"}
                    </div>
                  </div>

                  {flipped && (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => advance(false)}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/12 py-2.5 text-xs font-semibold text-[#FFE4E6] hover:bg-[#FB7185]/22 cursor-pointer"
                      >
                        <XCircle className="h-4 w-4 text-[#FB7185]" />
                        Needs Practice
                      </button>
                      <button
                        type="button"
                        onClick={() => advance(true)}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#4ADE80]/40 bg-[#4ADE80]/15 py-2.5 text-xs font-semibold text-[#4ADE80] hover:bg-[#4ADE80]/25 cursor-pointer"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Got It
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* QUIZ MODE */
                <div className="space-y-4">
                  <div className="relative rounded-2xl border border-[var(--border)] bg-[var(--elevated)] p-5 text-center">
                    {onDeleteCard && (
                      <button
                        type="button"
                        onClick={handleDeleteCurrentCard}
                        title="Delete unwanted card"
                        className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--muted)] transition-colors hover:border-[#FB7185]/60 hover:text-[#FB7185] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                    <div className="mb-2 flex items-center justify-center gap-2">
                      <span className="text-xl font-bold text-[var(--text)]">
                        {currentCard.lemma}
                      </span>
                      {ttsAvailable && (
                        <button
                          type="button"
                          onClick={() =>
                            speakText(currentCard.lemma, currentCard.sourceLang)
                          }
                          className="rounded-lg p-1.5 text-[#38BDF8] hover:bg-[var(--card)] cursor-pointer"
                        >
                          <Volume2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {currentCard.reading && (
                      <div className="font-mono text-xs text-[var(--muted)]">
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
                          className={`w-full rounded-xl border px-4 py-2.5 text-left text-xs leading-snug transition-colors cursor-pointer disabled:cursor-default ${style}`}
                        >
                          <div>{choice.en}</div>
                          {choice.my && (
                            <div className="myanmar-text mt-0.5 text-[11px] text-[#FDE68A]">
                              {choice.my}
                            </div>
                          )}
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
                      {index + 1 >= activeDeck.length ? "View Results" : "Next Question"}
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
