import type { SourceLanguage, VocabEntry } from "./types";

export interface SubtitleSegment {
  text: string;
  isWordLike: boolean;
  vocab?: VocabEntry;
}

function isAsciiWordChar(ch: string): boolean {
  return /[A-Za-z0-9']/.test(ch);
}

/**
 * Find non-overlapping highlight matches for a cue's text, prioritizing longer
 * surface forms (e.g., idioms and phrasal verbs) before shorter words.
 */
function findHighlightSpans(
  text: string,
  vocabList: VocabEntry[],
  lang: SourceLanguage
): Array<{ start: number; end: number; vocab: VocabEntry }> {
  if (!text || vocabList.length === 0) return [];

  // Collect all candidate surface forms (supporting merged inflections) sorted longest-first
  const candidates: Array<{ needle: string; vocab: VocabEntry }> = [];
  for (const vocab of vocabList) {
    const forms =
      vocab.surfaceForms && vocab.surfaceForms.length > 0
        ? vocab.surfaceForms
        : [vocab.surfaceForm];
    for (const raw of forms) {
      const needle = raw?.trim();
      if (needle) candidates.push({ needle, vocab });
    }
  }
  candidates.sort((a, b) => b.needle.length - a.needle.length);

  const occupied = new Array<boolean>(text.length).fill(false);
  const spans: Array<{ start: number; end: number; vocab: VocabEntry }> = [];
  const lowerText = text.toLowerCase();

  for (const { needle, vocab } of candidates) {
    const searchNeedle = lang === "en" ? needle.toLowerCase() : needle;
    const haystack = lang === "en" ? lowerText : text;

    let fromIndex = 0;
    while (fromIndex < haystack.length) {
      const idx = haystack.indexOf(searchNeedle, fromIndex);
      if (idx === -1) break;

      const end = idx + needle.length;
      fromIndex = idx + 1;

      // For English, enforce word boundaries so "run" doesn't match inside "running" or "crunch"
      if (lang === "en") {
        const beforeChar = idx > 0 ? text[idx - 1] : "";
        const afterChar = end < text.length ? text[end] : "";
        if (
          (beforeChar && isAsciiWordChar(beforeChar) && isAsciiWordChar(needle[0])) ||
          (afterChar && isAsciiWordChar(afterChar) && isAsciiWordChar(needle[needle.length - 1]))
        ) {
          continue;
        }
      }

      // Check overlap
      let overlaps = false;
      for (let i = idx; i < end; i++) {
        if (occupied[i]) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      for (let i = idx; i < end; i++) {
        occupied[i] = true;
      }
      spans.push({ start: idx, end, vocab });
    }
  }

  spans.sort((a, b) => a.start - b.start);
  return spans;
}

const segmenterCache = new Map<string, Intl.Segmenter>();

function getWordSegmenter(locale: string): Intl.Segmenter | null {
  if (typeof Intl === "undefined" || !("Segmenter" in Intl)) return null;
  let seg = segmenterCache.get(locale);
  if (!seg) {
    seg = new Intl.Segmenter(locale, { granularity: "word" });
    segmenterCache.set(locale, seg);
  }
  return seg;
}

/**
 * Segment unhighlighted plain text into clickable word tokens using Intl.Segmenter
 * (cached per locale for fast rendering on large transcripts).
 */
function segmentPlainText(text: string, lang: SourceLanguage): SubtitleSegment[] {
  if (!text) return [];

  const locale = lang === "zh" ? "zh-CN" : lang === "ja" ? "ja-JP" : "en-US";
  const segmenter = getWordSegmenter(locale);
  if (segmenter) {
    const out: SubtitleSegment[] = [];
    for (const seg of segmenter.segment(text)) {
      out.push({
        text: seg.segment,
        isWordLike: Boolean(seg.isWordLike),
      });
    }
    return out;
  }

  // Fallback regex tokenizer
  const parts = text.split(/(\s+|[.,!?;:"()[\]{}—–…、。！？「」『』（）]+)/);
  return parts
    .filter((p) => p.length > 0)
    .map((p) => ({
      text: p,
      isWordLike: /[\p{L}\p{N}]/u.test(p),
    }));
}

/**
 * Tokenize a subtitle cue into interleaved highlighted VocabEntry spans
 * and Intl.Segmenter-split clickable plain words.
 */
export function tokenizeSubtitleLine(
  text: string,
  vocabList: VocabEntry[],
  lang: SourceLanguage
): SubtitleSegment[] {
  const spans = findHighlightSpans(text, vocabList, lang);
  if (spans.length === 0) {
    return segmentPlainText(text, lang);
  }

  const segments: SubtitleSegment[] = [];
  let cursor = 0;

  for (const span of spans) {
    if (span.start > cursor) {
      segments.push(...segmentPlainText(text.slice(cursor, span.start), lang));
    }
    segments.push({
      text: text.slice(span.start, span.end),
      isWordLike: true,
      vocab: span.vocab,
    });
    cursor = span.end;
  }

  if (cursor < text.length) {
    segments.push(...segmentPlainText(text.slice(cursor), lang));
  }

  return segments;
}
