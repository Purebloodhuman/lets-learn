import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { ApiError, withRetry } from "./retry";
import {
  DEFAULT_GEMINI_MODEL,
  getCefrLevelsAtOrAbove,
  isAtOrAboveCefr,
  normalizeLemmaKey,
  stripHtmlTags,
  type CefrLevel,
  type ChunkAnalysisResult,
  type SourceLanguage,
  type SubtitleCue,
  type VocabEntry,
} from "./types";

const LANG_NAME: Record<SourceLanguage, string> = {
  en: "English",
  zh: "Chinese (Mandarin)",
  ja: "Japanese",
};

const READING_INSTRUCTION: Record<SourceLanguage, string> = {
  en: "IPA pronunciation (e.g. /æmˈbɪʃəs/)",
  zh: "Pinyin with tone marks (e.g. rěn bù zhù)",
  ja: "Hiragana reading followed by middle dot and Romaji (e.g. きにする · ki ni suru)",
};

const CEFR_GUIDE: Record<CefrLevel, string> = {
  A1: "A1 Beginner (core everyday vocabulary, basic verbs/nouns, essential phrases; HSK 1 / JLPT N5 equivalent)",
  A2: "A2 Elementary (daily conversation words, common expressions; skip absolute basics like 'the', 'yes', '的', 'は'; HSK 2 / JLPT N4 equivalent)",
  B1: "B1 Intermediate (useful intermediate words, phrasal verbs, common idioms, collocations; skip basic A1/A2 words; HSK 3-4 / JLPT N3 equivalent)",
  B2: "B2 Upper-Intermediate (expressive vocabulary, idioms, phrasal verbs, nuanced phrasing, chengyu/set phrases; skip A1-B1 everyday words; HSK 4-5 / JLPT N2 equivalent)",
  C1: "C1 Advanced (advanced vocabulary, subtle idioms, slang, formal/literary terms, cultural nuances; skip A1-B2 common words; HSK 5-6 / JLPT N1 equivalent)",
  C2: "C2 Mastery (rare or idiomatic expressions, sophisticated phrasing, nuanced register/cultural subtext; HSK 6+ / JLPT N1+ equivalent)",
};

function buildVocabItemSchema(
  sourceLang: SourceLanguage,
  includeBurmese = false
): Schema {
  const exampleProps: Record<string, Schema> = {
    target: {
      type: Type.STRING,
      description: `A natural, concise example sentence in ${LANG_NAME[sourceLang]} using the word/phrase.`,
    },
  };
  const exampleRequired = ["target"];

  if (sourceLang !== "en") {
    exampleProps.reading = {
      type: Type.STRING,
      description:
        sourceLang === "zh"
          ? "Pinyin with tone marks for the example sentence."
          : "Romaji or kana reading for the example sentence.",
    };
    exampleProps.english = {
      type: Type.STRING,
      description: "Natural English translation of the example sentence.",
    };
    exampleRequired.push("english");
  }

  if (includeBurmese) {
    exampleProps.burmese = {
      type: Type.STRING,
      description:
        "Natural Unicode Burmese (မြန်မာဘာသာ) translation of the example sentence, matching the tone/register of the dialogue context.",
    };
    exampleRequired.push("burmese");
  }

  const properties: Record<string, Schema> = {
    cueIds: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: "One or more cue IDs from the input where surfaceForm appears verbatim.",
    },
    surfaceForm: {
      type: Type.STRING,
      description:
        "Exact verbatim substring as it appears in the subtitle text (preserving exact casing/characters/inflection).",
    },
    lemma: {
      type: Type.STRING,
      description: "Base dictionary form of the word, idiom, or phrasal verb.",
    },
    reading: {
      type: Type.STRING,
      description: READING_INSTRUCTION[sourceLang],
    },
    partOfSpeech: {
      type: Type.STRING,
      description: "Part of speech or phrase type (e.g. noun, verb, adjective, phrasal verb, idiom, expression).",
    },
    category: {
      type: Type.STRING,
      enum: ["word", "idiom"],
      description: "Use 'idiom' for idioms, phrasal verbs, chengyu, slang phrases, or multi-word expressions; use 'word' for single vocabulary words.",
    },
    cefrLevel: {
      type: Type.STRING,
      enum: ["A1", "A2", "B1", "B2", "C1", "C2"],
      description: "Estimated CEFR difficulty level of this term.",
    },
    contextualMeaning: {
      type: Type.STRING,
      description: "Clear, concise English meaning tailored specifically to how it is used in this scene.",
    },
    literalMeaning: {
      type: Type.STRING,
      description: "Optional literal translation in English when helpful (especially for idioms, chengyu, or figurative expressions).",
    },
    usageNote: {
      type: Type.STRING,
      description: "Optional short English tip on tone, register (casual/formal/slang), or grammar pattern.",
    },
    exampleSentence: {
      type: Type.OBJECT,
      properties: exampleProps,
      required: exampleRequired,
    },
  };

  const required = [
    "cueIds",
    "surfaceForm",
    "lemma",
    "reading",
    "partOfSpeech",
    "category",
    "cefrLevel",
    "contextualMeaning",
    "exampleSentence",
  ];

  if (includeBurmese) {
    properties.burmeseMeaning = {
      type: Type.STRING,
      description:
        "Clear, contextual Unicode Burmese (မြန်မာဘာသာ) meaning matching the tone and register of the video context.",
    };
    required.push("burmeseMeaning");
  }

  return {
    type: Type.OBJECT,
    properties,
    required,
  };
}

function buildChunkSchema(
  sourceLang: SourceLanguage,
  includeBurmese = false
): Schema {
  const vocabSchema = buildVocabItemSchema(sourceLang, includeBurmese);
  const needEnglishLine = sourceLang !== "en";
  const needBurmeseLine = includeBurmese;

  if (!needEnglishLine && !needBurmeseLine) {
    return {
      type: Type.OBJECT,
      properties: {
        vocabulary: {
          type: Type.ARRAY,
          items: vocabSchema,
          description: "Difficulty-appropriate words, idioms, and phrasal verbs found in these cues.",
        },
      },
      required: ["vocabulary"],
    };
  }

  const transProps: Record<string, Schema> = {
    cueId: { type: Type.INTEGER },
  };
  const transRequired = ["cueId"];

  if (needEnglishLine) {
    transProps.englishTranslation = {
      type: Type.STRING,
      description: "Natural, idiomatic English translation of this subtitle line.",
    };
    transRequired.push("englishTranslation");
  }

  if (needBurmeseLine) {
    transProps.burmeseTranslation = {
      type: Type.STRING,
      description:
        "Natural Unicode Burmese (မြန်မာဘာသာ) translation of this subtitle line, matching the video's tone and register.",
    };
    transRequired.push("burmeseTranslation");
  }

  return {
    type: Type.OBJECT,
    properties: {
      translations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: transProps,
          required: transRequired,
        },
        description: "One translation entry for every cue ID provided in the input.",
      },
      vocabulary: {
        type: Type.ARRAY,
        items: vocabSchema,
        description: "Difficulty-appropriate words, idioms, and expressions found in these cues.",
      },
    },
    required: ["translations", "vocabulary"],
  };
}

export function normalizeVocabList(
  rawList: unknown,
  validCueIds: Set<number>,
  fallbackCefr: CefrLevel,
  options?: {
    sourceLang?: SourceLanguage;
    minCefr?: CefrLevel;
    excludeLemmas?: string[];
  }
): VocabEntry[] {
  if (!Array.isArray(rawList)) return [];

  const minCefr = options?.minCefr;
  const langPrefix = options?.sourceLang ?? "en";
  const excludedSet = new Set(
    (options?.excludeLemmas ?? []).map((l) => normalizeLemmaKey(l)).filter(Boolean)
  );

  const byLemma = new Map<string, VocabEntry>();
  const validLevels = new Set<CefrLevel>(["A1", "A2", "B1", "B2", "C1", "C2"]);

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const surfaceForm = stripHtmlTags(String(obj.surfaceForm ?? ""));
    const lemma = stripHtmlTags(String(obj.lemma ?? surfaceForm));
    const contextualMeaning = stripHtmlTags(String(obj.contextualMeaning ?? ""));
    if (!surfaceForm || !lemma || !contextualMeaning) continue;

    const rawCueIds = Array.isArray(obj.cueIds) ? obj.cueIds : [];
    const cueIds = rawCueIds
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && (validCueIds.size === 0 || validCueIds.has(n)));
    if (cueIds.length === 0) continue;

    const rawLevel = String(obj.cefrLevel ?? fallbackCefr).toUpperCase() as CefrLevel;
    const cefrLevel: CefrLevel = validLevels.has(rawLevel) ? rawLevel : fallbackCefr;

    // Strict inclusive-and-above filter (>= minCefr) when analyzing subtitles
    if (minCefr && !isAtOrAboveCefr(cefrLevel, minCefr)) {
      continue;
    }

    const lemmaKey = normalizeLemmaKey(lemma);
    if (!lemmaKey || excludedSet.has(lemmaKey)) {
      continue;
    }

    // Merge duplicate occurrences of the same lemma within the same chunk
    const existing = byLemma.get(lemmaKey);
    if (existing) {
      existing.cueIds = Array.from(new Set([...existing.cueIds, ...cueIds])).sort(
        (a, b) => a - b
      );
      const forms = new Set(existing.surfaceForms ?? [existing.surfaceForm]);
      forms.add(surfaceForm);
      existing.surfaceForms = Array.from(forms);
      continue;
    }

    const rawCategory = String(obj.category ?? "word").toLowerCase();
    const category: "word" | "idiom" = rawCategory === "idiom" ? "idiom" : "word";

    const ex = (obj.exampleSentence ?? {}) as Record<string, unknown>;
    const exTarget = stripHtmlTags(String(ex.target ?? ""));
    const cleanOpt = (v: unknown): string | undefined => {
      if (!v) return undefined;
      const cleaned = stripHtmlTags(String(v));
      return cleaned || undefined;
    };

    byLemma.set(lemmaKey, {
      id: `${langPrefix}::${lemmaKey.replace(/\s+/g, "_")}`,
      cueIds: Array.from(new Set(cueIds)).sort((a, b) => a - b),
      surfaceForm,
      surfaceForms: [surfaceForm],
      lemma,
      reading: stripHtmlTags(String(obj.reading ?? "")),
      partOfSpeech: stripHtmlTags(
        String(obj.partOfSpeech ?? (category === "idiom" ? "expression" : "word"))
      ),
      category,
      cefrLevel,
      contextualMeaning,
      burmeseMeaning: cleanOpt(obj.burmeseMeaning),
      literalMeaning: cleanOpt(obj.literalMeaning),
      usageNote: cleanOpt(obj.usageNote),
      exampleSentence: {
        target: exTarget || surfaceForm,
        reading: cleanOpt(ex.reading),
        english: cleanOpt(ex.english),
        burmese: cleanOpt(ex.burmese),
      },
    });
  }

  return Array.from(byLemma.values());
}

export function resolveModelName(modelName?: string): string {
  const cleaned = modelName?.trim();
  return cleaned && cleaned.length > 0 ? cleaned : DEFAULT_GEMINI_MODEL;
}

/**
 * Validate the user's BYOK Gemini API key and chosen model with a tiny generation call.
 */
export async function validateGeminiKeyAndModel(
  apiKey: string,
  modelName?: string
): Promise<{ ok: true; model: string }> {
  const model = resolveModelName(modelName);
  const ai = new GoogleGenAI({ apiKey });

  await withRetry(
    async () => {
      const response = await ai.models.generateContent({
        model,
        contents: 'Reply with OK.',
        config: {
          maxOutputTokens: 8,
          temperature: 0,
        },
      });
      if (!response.text) {
        throw new ApiError("Empty response from Gemini model.", {
          status: 502,
          retryable: true,
          code: "EMPTY_RESPONSE",
        });
      }
      return response.text;
    },
    { maxAttempts: 2, timeoutMs: 12_000, baseDelayMs: 800 }
  );

  return { ok: true, model };
}

/**
 * Analyze a chunk of SRT subtitle cues via Gemini with structured JSON output and retry rules.
 */
export async function analyzeSubtitleChunk(params: {
  apiKey: string;
  modelName?: string;
  cues: SubtitleCue[];
  sourceLang: SourceLanguage;
  cefrLevel: CefrLevel;
  knownLemmas?: string[];
  includeBurmese?: boolean;
}): Promise<ChunkAnalysisResult> {
  const {
    apiKey,
    cues,
    sourceLang,
    cefrLevel,
    knownLemmas = [],
    includeBurmese = false,
  } = params;
  const model = resolveModelName(params.modelName);
  const ai = new GoogleGenAI({ apiKey });

  const formattedCues = cues.map((c) => `[${c.id}] ${c.text}`).join("\n");
  const validCueIds = new Set(cues.map((c) => c.id));
  const cleanKnownLemmas = Array.from(
    new Set(knownLemmas.map((l) => l.trim()).filter(Boolean))
  ).slice(0, 250);

  let translationRule: string;
  if (sourceLang === "en" && !includeBurmese) {
    translationRule = "Do NOT include line translations (the video is already in English).";
  } else if (sourceLang === "en" && includeBurmese) {
    translationRule = `Provide a natural Unicode Burmese (မြန်မာဘာသာ) translation in 'translations' (burmeseTranslation) for EVERY cue ID listed (all ${cues.length} cues), adapting the Burmese tone/register to match the video context (e.g., casual spoken for vlogs/anime/conversation, formal/polite for news/lectures). Do NOT include English-to-English translations.`;
  } else if (includeBurmese) {
    translationRule = `Provide BOTH a natural English translation (englishTranslation) AND a natural Unicode Burmese translation (burmeseTranslation, matching the video's tone/register) in 'translations' for EVERY cue ID listed (all ${cues.length} cues).`;
  } else {
    translationRule = `Provide a natural English translation in 'translations' for EVERY cue ID listed (all ${cues.length} cues).`;
  }

  const burmeseVocabRule = includeBurmese
    ? `\n8. BURMESE SECOND LANGUAGE: For every vocabulary item, also provide 'burmeseMeaning' and 'exampleSentence.burmese' in clean Unicode Burmese (မြန်မာဘာသာ), adapting register/tone naturally to match the video's context (spoken/casual vs. formal/academic).`
    : "";

  const dedupeRule =
    cleanKnownLemmas.length > 0
      ? `NO DUPLICATES: Never repeat the same lemma twice in your output (group multiple occurrences into one entry with all matching cueIds). Also DO NOT generate entries for lemmas already analyzed in earlier chunks: ${cleanKnownLemmas.join(", ")}.`
      : `NO DUPLICATES: Never repeat the same lemma twice in your output. If a word or phrase appears in multiple cues, emit ONE entry containing all matching cueIds.`;

  const allowedLevels = getCefrLevelsAtOrAbove(cefrLevel).join(", ");
  const prompt = `You are an expert ${LANG_NAME[sourceLang]} language tutor creating interactive video subtitle annotations for a learner.

Target Minimum Difficulty: ${CEFR_GUIDE[cefrLevel]}
Allowed CEFR Levels (inclusive and above): ${allowedLevels}
Video Language: ${LANG_NAME[sourceLang]}
Explanation Languages: ${includeBurmese ? "English AND Burmese (မြန်မာဘာသာ, matching the video's tone and register)" : "English"}

Instructions:
1. ${translationRule}
2. STRICT DIFFICULTY RULE: Identify ONLY words, idioms, phrasal verbs, and expressions whose true CEFR level is ${cefrLevel} or higher (${allowedLevels}). Exclude ALL words strictly below ${cefrLevel}. Always assign each item its honest CEFR level (do not inflate easy words). Aim for roughly 1–3 standout items per 2–4 cues when present; return an empty list if no terms meet ${cefrLevel}+.
3. ${dedupeRule}
4. Prioritize idioms, phrasal verbs, and multi-word expressions (category: "idiom") alongside key vocabulary words (category: "word").
5. CRITICAL: 'surfaceForm' MUST be the EXACT verbatim substring from the subtitle cue text so the app can highlight it accurately.
6. Keep contextualMeaning concise (1–2 sentences) and specific to the dialogue context.
7. Provide accurate 'reading' as ${READING_INSTRUCTION[sourceLang]}. Plain text only — never include HTML or XML tags (such as <i>, </i>, <b>, or <br>).${burmeseVocabRule}

Subtitle Cues:
${formattedCues}`;

  return withRetry(
    async (attempt) => {
      const strictSuffix =
        attempt > 1
          ? "\n\nIMPORTANT: Return ONLY valid, complete JSON strictly matching the schema. Do not truncate."
          : "";

      const response = await ai.models.generateContent({
        model,
        contents: prompt + strictSuffix,
        config: {
          responseMimeType: "application/json",
          responseSchema: buildChunkSchema(sourceLang, includeBurmese),
          temperature: 0.2,
        },
      });

      const finishReason = response.candidates?.[0]?.finishReason;
      if (finishReason === "MAX_TOKENS") {
        throw new ApiError("Gemini output hit MAX_TOKENS limit and was truncated.", {
          status: 502,
          retryable: false,
          code: "MAX_TOKENS",
        });
      }

      const rawText = response.text?.trim();
      if (!rawText) {
        throw new ApiError("Gemini returned an empty response.", {
          status: 502,
          retryable: true,
          code: "EMPTY_RESPONSE",
        });
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        throw new ApiError("Gemini returned malformed JSON.", {
          status: 502,
          retryable: true,
          code: "INVALID_JSON",
        });
      }

      const vocabulary = normalizeVocabList(parsed.vocabulary, validCueIds, cefrLevel, {
        sourceLang,
        minCefr: cefrLevel,
        excludeLemmas: cleanKnownLemmas,
      });

      if (sourceLang === "en" && !includeBurmese) {
        return { vocabulary };
      }

      const rawTranslations = Array.isArray(parsed.translations) ? parsed.translations : [];
      const translations = rawTranslations
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
        .map((t) => ({
          cueId: Number(t.cueId),
          englishTranslation: t.englishTranslation
            ? stripHtmlTags(String(t.englishTranslation)) || undefined
            : undefined,
          burmeseTranslation: t.burmeseTranslation
            ? stripHtmlTags(String(t.burmeseTranslation)) || undefined
            : undefined,
        }))
        .filter(
          (t) =>
            validCueIds.has(t.cueId) &&
            (Boolean(t.englishTranslation) || Boolean(t.burmeseTranslation))
        );

      return { translations, vocabulary };
    },
    {
      // Only retry malformed/empty JSON once on the server; let the client queue own 429/5xx backoff to prevent 12x retry storms
      maxAttempts: 2,
      timeoutMs: 30_000,
      baseDelayMs: 600,
      maxDelayMs: 2_000,
      shouldRetry: (err) =>
        err.code === "INVALID_JSON" || err.code === "EMPTY_RESPONSE",
    }
  );
}

/**
 * On-demand contextual lookup for any non-highlighted word clicked by the user.
 */
export async function lookupSingleWord(params: {
  apiKey: string;
  modelName?: string;
  word: string;
  cueId: number;
  cueText: string;
  prevCueText?: string;
  nextCueText?: string;
  sourceLang: SourceLanguage;
  cefrLevel: CefrLevel;
  includeBurmese?: boolean;
  exactSelection?: boolean;
}): Promise<VocabEntry> {
  const {
    apiKey,
    word,
    cueId,
    cueText,
    prevCueText,
    nextCueText,
    sourceLang,
    cefrLevel,
    includeBurmese = false,
    exactSelection = false,
  } = params;
  const model = resolveModelName(params.modelName);
  const ai = new GoogleGenAI({ apiKey });

  const contextLines = [
    prevCueText ? `Previous line: ${prevCueText}` : null,
    `Current line [${cueId}]: ${cueText}`,
    nextCueText ? `Next line: ${nextCueText}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const burmeseLookupNote = includeBurmese
    ? `\n- Also provide 'burmeseMeaning' and 'exampleSentence.burmese' in natural Unicode Burmese (မြန်မာဘာသာ) matching the tone and register of the video dialogue.`
    : "";

  const prompt = exactSelection
    ? `You are a ${LANG_NAME[sourceLang]} language tutor. A ${cefrLevel} learner manually highlighted the exact selection "${word}" inside a video subtitle.

Context:
${contextLines}

Instructions:
- Translate and explain THIS EXACT highlighted text "${word}" as used in this line clearly in English. Do NOT expand or shrink it to a different word or phrase.
- Set 'cueIds' to [${cueId}].
- Set 'surfaceForm' to "${word}" verbatim.
- Set 'lemma' to the natural dictionary/base form of "${word}" (or "${word}" itself if it is a multi-word phrase or single character).
- Provide 'reading' as ${READING_INSTRUCTION[sourceLang]}. Plain text only — never include HTML or XML tags (such as <i>, </i>, <b>, or <br>).
- Provide a clear contextual English meaning, usage note if helpful (including a brief breakdown if "${word}" is a multi-word phrase or character inside a compound), and a natural example sentence.${burmeseLookupNote}`
    : `You are a ${LANG_NAME[sourceLang]} language tutor. A ${cefrLevel} learner clicked on the word/segment "${word}" inside a video subtitle.

Context:
${contextLines}

Instructions:
- Explain "${word}" (or the natural idiom/phrase immediately containing "${word}" in this line) clearly in English.
- Set 'cueIds' to [${cueId}].
- Set 'surfaceForm' to the exact verbatim substring in the current line (usually "${word}", or the full expression if "${word}" is part of a set phrase/idiom).
- Provide 'reading' as ${READING_INSTRUCTION[sourceLang]}. Plain text only — never include HTML or XML tags (such as <i>, </i>, <b>, or <br>).
- Provide a clear contextual English meaning, usage note if helpful, and a natural example sentence.${burmeseLookupNote}`;

  return withRetry(
    async () => {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: buildVocabItemSchema(sourceLang, includeBurmese),
          temperature: 0.2,
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        throw new ApiError("Gemini returned an empty lookup response.", {
          status: 502,
          retryable: true,
          code: "EMPTY_RESPONSE",
        });
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        throw new ApiError("Gemini returned malformed JSON for word lookup.", {
          status: 502,
          retryable: true,
          code: "INVALID_JSON",
        });
      }

      // Ensure cueId is attached, and preserve exact user-highlighted text when requested
      parsed.cueIds = [cueId];
      if (exactSelection || !parsed.surfaceForm) {
        parsed.surfaceForm = word;
      }

      const normalized = normalizeVocabList([parsed], new Set([cueId]), cefrLevel, {
        sourceLang,
      });
      if (normalized.length === 0) {
        throw new ApiError("Lookup result was missing required fields.", {
          status: 502,
          retryable: true,
          code: "INVALID_JSON",
        });
      }

      return { ...normalized[0], isOnDemand: true };
    },
    {
      // Only retry malformed/empty JSON once on the server; client handles transient network/429/5xx retries
      maxAttempts: 2,
      timeoutMs: 15_000,
      baseDelayMs: 500,
      maxDelayMs: 1_500,
      shouldRetry: (err) =>
        err.code === "INVALID_JSON" || err.code === "EMPTY_RESPONSE",
    }
  );
}
