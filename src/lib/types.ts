export type SourceLanguage = "en" | "zh" | "ja";

export type CefrLevel = "A1" | "A2" | "B1" | "B2" | "C1" | "C2";

export const CEFR_ORDER: readonly CefrLevel[] = [
  "A1",
  "A2",
  "B1",
  "B2",
  "C1",
  "C2",
];

export function isAtOrAboveCefr(level: CefrLevel, minLevel: CefrLevel): boolean {
  return CEFR_ORDER.indexOf(level) >= CEFR_ORDER.indexOf(minLevel);
}

export function getCefrLevelsAtOrAbove(minLevel: CefrLevel): CefrLevel[] {
  const idx = CEFR_ORDER.indexOf(minLevel);
  return idx >= 0 ? [...CEFR_ORDER.slice(idx)] : [...CEFR_ORDER];
}

/**
 * Canonical normalized key for deduplicating words/phrases across chunks & sessions.
 */
export function normalizeLemmaKey(lemma: string): string {
  return lemma
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Strips stray HTML/XML tags (such as <i>, </i>, <b>, <br>) that LLMs occasionally
 * hallucinate inside JSON strings, while preserving math comparisons like "x < 5".
 */
export function stripHtmlTags(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*\b[^>]*\/?>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeVocabEntry<T extends VocabEntry>(entry: T): T {
  const cleanOptional = (val?: string): string | undefined => {
    if (!val) return undefined;
    const cleaned = stripHtmlTags(val);
    return cleaned || undefined;
  };
  const cleanSurface = stripHtmlTags(entry.surfaceForm);
  const cleanForms = entry.surfaceForms
    ? Array.from(new Set(entry.surfaceForms.map((f) => stripHtmlTags(f)).filter(Boolean)))
    : undefined;

  return {
    ...entry,
    surfaceForm: cleanSurface || entry.surfaceForm,
    surfaceForms: cleanForms && cleanForms.length > 0 ? cleanForms : undefined,
    lemma: stripHtmlTags(entry.lemma) || entry.lemma,
    reading: stripHtmlTags(entry.reading),
    partOfSpeech: stripHtmlTags(entry.partOfSpeech),
    contextualMeaning: stripHtmlTags(entry.contextualMeaning),
    burmeseMeaning: cleanOptional(entry.burmeseMeaning),
    literalMeaning: cleanOptional(entry.literalMeaning),
    usageNote: cleanOptional(entry.usageNote),
    exampleSentence: {
      target: stripHtmlTags(entry.exampleSentence?.target ?? "") || cleanSurface,
      reading: cleanOptional(entry.exampleSentence?.reading),
      english: cleanOptional(entry.exampleSentence?.english),
      burmese: cleanOptional(entry.exampleSentence?.burmese),
    },
  };
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const PRESET_GEMINI_MODELS = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    note: "Default · Fast & cost-effective",
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    note: "Higher reasoning & nuance",
  },
  {
    id: "gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash-Lite",
    note: "Lightweight alternative",
  },
] as const;

export const CEFR_OPTIONS: Array<{
  level: CefrLevel;
  label: string;
  zhHint: string;
  jaHint: string;
  description: string;
}> = [
  {
    level: "A1",
    label: "Beginner",
    zhHint: "HSK 1",
    jaHint: "JLPT N5",
    description: "Core everyday words & basic expressions",
  },
  {
    level: "A2",
    label: "Elementary",
    zhHint: "HSK 2",
    jaHint: "JLPT N4",
    description: "Common conversation phrases & daily vocab",
  },
  {
    level: "B1",
    label: "Intermediate",
    zhHint: "HSK 3–4",
    jaHint: "JLPT N3",
    description: "Useful collocations, phrasal verbs & nuances",
  },
  {
    level: "B2",
    label: "Upper-Intermediate",
    zhHint: "HSK 4–5",
    jaHint: "JLPT N2",
    description: "Idioms, abstract vocabulary & natural phrasing",
  },
  {
    level: "C1",
    label: "Advanced",
    zhHint: "HSK 5–6",
    jaHint: "JLPT N1",
    description: "Subtle idioms, literary/formal terms & slang",
  },
  {
    level: "C2",
    label: "Mastery",
    zhHint: "HSK 6+",
    jaHint: "JLPT N1+",
    description: "Rare expressions, cultural idioms & nuance",
  },
];

export const LANGUAGE_OPTIONS: Array<{
  code: SourceLanguage;
  label: string;
  nativeLabel: string;
  bcp47: string;
  readingLabel: string;
}> = [
  {
    code: "en",
    label: "English",
    nativeLabel: "English",
    bcp47: "en-US",
    readingLabel: "IPA",
  },
  {
    code: "zh",
    label: "Chinese",
    nativeLabel: "中文",
    bcp47: "zh-CN",
    readingLabel: "Pinyin",
  },
  {
    code: "ja",
    label: "Japanese",
    nativeLabel: "日本語",
    bcp47: "ja-JP",
    readingLabel: "Furigana / Romaji",
  },
];

export interface SubtitleCue {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
}

export interface CueTranslation {
  cueId: number;
  englishTranslation?: string;
  burmeseTranslation?: string;
}

export interface ExampleSentence {
  target: string;
  reading?: string;
  english?: string;
  burmese?: string;
}

export interface VocabEntry {
  id: string;
  cueIds: number[];
  surfaceForm: string;
  surfaceForms?: string[];
  lemma: string;
  reading: string;
  partOfSpeech: string;
  category: "word" | "idiom";
  cefrLevel: CefrLevel;
  contextualMeaning: string;
  burmeseMeaning?: string;
  literalMeaning?: string;
  usageNote?: string;
  exampleSentence: ExampleSentence;
  isOnDemand?: boolean;
}

export interface ChunkAnalysisResult {
  translations?: CueTranslation[];
  vocabulary: VocabEntry[];
}

export interface CachedAnalysis {
  cacheKey: string;
  srtHash: string;
  videoTitle: string;
  sourceKind?: "local" | "youtube";
  youtubeVideoId?: string;
  trackLabel?: string;
  hasStoredVideo?: boolean;
  srtText?: string;
  cues?: SubtitleCue[];
  lastTimeMs?: number;
  sourceLang: SourceLanguage;
  cefrLevel: CefrLevel;
  modelName: string;
  includeBurmese?: boolean;
  totalCues: number;
  completedChunkIndices: number[];
  totalChunks: number;
  translations: Record<number, string>;
  burmeseTranslations?: Record<number, string>;
  vocabulary: VocabEntry[];
  updatedAt: number;
}

export interface ReviewStats {
  seenCount: number;
  correctCount: number;
  mastery: "new" | "learning" | "known";
  lastReviewedAt?: number;
}

export interface SavedVocabItem extends VocabEntry {
  sourceLang: SourceLanguage;
  videoTitle: string;
  sourceSubtitleLine: string;
  savedAt: number;
  reviewStats: ReviewStats;
}

export type ChunkStatus = "pending" | "analyzing" | "retrying" | "done" | "failed";

export interface ChunkState {
  index: number;
  cues: SubtitleCue[];
  status: ChunkStatus;
  attempt: number;
  error?: string;
}

export interface AppSettings {
  apiKey: string;
  modelName: string;
  defaultCefrLevel: CefrLevel;
  includeBurmese: boolean;
  autoPauseOnClick: boolean;
  showDualSubtitles: boolean;
  blurDualSubtitles: boolean;
  subtitleFontSize: "sm" | "md" | "lg";
}
