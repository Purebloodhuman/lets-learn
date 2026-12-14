import type { SourceLanguage, SubtitleCue } from "./types";

/**
 * Parse an SRT timestamp like "00:01:23,456" or "00:01:23.456" into milliseconds.
 */
export function parseSrtTimestamp(raw: string): number | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4].padEnd(3, "0"));
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

/**
 * Format milliseconds into MM:SS or H:MM:SS for display.
 */
export function formatTime(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Clean inline SRT/ASS styling tags (e.g. <i>, <b>, <font ...>, {\an8}) while keeping text intact.
 */
export function cleanSubtitleText(raw: string): string {
  return raw
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/<\/?(?:i|b|u|s|font|c|ruby|rt|rp)[^>]*>/gi, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Parse raw .srt file content into normalized SubtitleCue[].
 * Handles UTF-8 BOM, CRLF/LF, missing/duplicated sequence numbers, and multi-line cues.
 */
export function parseSrt(content: string): SubtitleCue[] {
  const normalized = content
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  if (!normalized) return [];

  const blocks = normalized.split(/\n[ \t]*\n+/);
  const cues: SubtitleCue[] = [];
  let nextId = 1;

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) continue;

    // Locate the timestamp line (usually index 1, or index 0 if cue number was omitted)
    const tsLineIndex = lines.findIndex((line) => line.includes("-->"));
    if (tsLineIndex === -1) continue;

    const tsLine = lines[tsLineIndex];
    const parts = tsLine.split("-->");
    if (parts.length < 2) continue;

    const startMs = parseSrtTimestamp(parts[0]);
    // Some SRTs append positioning info after end timestamp (e.g. "00:00:04,000 X1:0")
    const endRaw = parts[1].trim().split(/\s+/)[0];
    const endMs = parseSrtTimestamp(endRaw);

    if (startMs === null || endMs === null || endMs < startMs) continue;

    const textLines = lines.slice(tsLineIndex + 1);
    const text = cleanSubtitleText(textLines.join("\n"));
    if (!text) continue;

    cues.push({
      id: nextId++,
      startMs,
      endMs,
      text,
    });
  }

  // Ensure chronological sorting, merge simultaneous cues (within 50ms), and clamp overlaps for binary search
  cues.sort((a, b) => a.startMs - b.startMs);
  const merged: SubtitleCue[] = [];
  for (const cue of cues) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(cue.startMs - prev.startMs) <= 50) {
      if (!prev.text.includes(cue.text)) {
        prev.text = `${prev.text} / ${cue.text}`;
      }
      prev.endMs = Math.max(prev.endMs, cue.endMs);
    } else {
      merged.push({ ...cue });
    }
  }
  for (let i = 0; i < merged.length - 1; i++) {
    const cur = merged[i];
    const next = merged[i + 1];
    if (cur.endMs >= next.startMs) {
      cur.endMs = Math.max(cur.startMs, next.startMs - 1);
    }
  }
  return merged.map((cue, idx) => ({ ...cue, id: idx + 1 }));
}

/**
 * Detect whether subtitle content is primarily English, Chinese, or Japanese.
 */
export function detectLanguageFromCues(cues: SubtitleCue[]): SourceLanguage {
  const sample = cues
    .slice(0, 60)
    .map((c) => c.text)
    .join(" ");

  const kanaMatches = sample.match(/[\u3040-\u309F\u30A0-\u30FF]/g) ?? [];
  const cjkMatches = sample.match(/[\u4E00-\u9FFF]/g) ?? [];
  const latinMatches = sample.match(/[A-Za-z]/g) ?? [];

  if (kanaMatches.length >= 6) {
    return "ja";
  }
  if (cjkMatches.length >= 12 && cjkMatches.length > latinMatches.length * 0.4) {
    return "zh";
  }
  return "en";
}

/**
 * Split cues into chunks of a target size for progressive Gemini analysis.
 */
export function chunkCues(cues: SubtitleCue[], chunkSize = 40): SubtitleCue[][] {
  if (cues.length === 0) return [];
  const size = Math.max(1, chunkSize);
  const chunks: SubtitleCue[][] = [];
  for (let i = 0; i < cues.length; i += size) {
    chunks.push(cues.slice(i, i + size));
  }
  return chunks;
}

/**
 * Compute a deterministic SHA-256 hex digest (browser SubtleCrypto with pure-JS fallback).
 */
export async function hashText(text: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback FNV-1a 64-bit style hex string for non-WebCrypto environments
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}

/**
 * Find the currently active cue for a given playback time in ms (with binary search).
 */
export function findActiveCueIndex(cues: SubtitleCue[], timeMs: number): number {
  let low = 0;
  let high = cues.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const cue = cues[mid];
    if (timeMs < cue.startMs) {
      high = mid - 1;
    } else if (timeMs > cue.endMs) {
      low = mid + 1;
    } else {
      return mid;
    }
  }
  return -1;
}
