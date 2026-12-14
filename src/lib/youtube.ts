import type { CefrLevel, SourceLanguage, SubtitleCue } from "./types";

export interface ExtensionYouTubePayload {
  videoId: string;
  title: string;
  sourceLang: SourceLanguage;
  trackLabel?: string;
  cues: SubtitleCue[];
  cefrLevel?: CefrLevel;
  includeBurmese?: boolean;
}

/**
 * Extract an 11-character YouTube video ID from common URL formats or a bare ID.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtu.be") {
      const seg = url.pathname.split("/").filter(Boolean)[0];
      return seg && /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
    }

    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com"
    ) {
      const v = url.searchParams.get("v");
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;

      const parts = url.pathname.split("/").filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live")
      ) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Map a YouTube caption language code (e.g. "en-US", "zh-Hans", "ja")
 * to our supported v1 SourceLanguage ("en" | "zh" | "ja").
 */
export function mapYouTubeLangCode(code: string): SourceLanguage | null {
  const lower = code.trim().toLowerCase();
  if (lower === "en" || lower.startsWith("en-")) return "en";
  if (lower === "zh" || lower.startsWith("zh-")) return "zh";
  if (lower === "ja" || lower.startsWith("ja-")) return "ja";
  return null;
}

interface Json3Seg {
  utf8?: string;
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Json3Seg[];
}

/**
 * Parse YouTube's timedtext fmt=json3 response into clean, non-overlapping SubtitleCue[].
 * Merges consecutive tiny auto-caption fragments when needed and deduplicates rolling lines.
 */
export function parseYouTubeJson3(raw: unknown): SubtitleCue[] {
  if (!raw || typeof raw !== "object") return [];
  const events = (raw as { events?: Json3Event[] }).events;
  if (!Array.isArray(events)) return [];

  const extracted: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const ev of events) {
    if (typeof ev.tStartMs !== "number" || !Array.isArray(ev.segs)) continue;
    const text = ev.segs
      .map((s) => (typeof s.utf8 === "string" ? s.utf8 : ""))
      .join("")
      .replace(/\r?\n+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();

    if (!text) continue;

    const startMs = Math.max(0, Math.round(ev.tStartMs));
    const durMs =
      typeof ev.dDurationMs === "number" && ev.dDurationMs > 0
        ? Math.round(ev.dDurationMs)
        : 3000;
    const endMs = startMs + durMs;

    // Skip exact duplicate consecutive text (common in rolling ASR captions)
    const prev = extracted[extracted.length - 1];
    if (prev && prev.text === text && startMs - prev.startMs < 500) {
      prev.endMs = Math.max(prev.endMs, endMs);
      continue;
    }

    extracted.push({ startMs, endMs, text });
  }

  extracted.sort((a, b) => a.startMs - b.startMs);

  // Merge simultaneous lines (within 50ms) and clamp overlaps so binary search always matches cleanly
  const merged: Array<{ startMs: number; endMs: number; text: string }> = [];
  for (const item of extracted) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(item.startMs - prev.startMs) <= 50) {
      if (!prev.text.includes(item.text)) {
        prev.text = `${prev.text} ${item.text}`;
      }
      prev.endMs = Math.max(prev.endMs, item.endMs);
    } else {
      merged.push({ ...item });
    }
  }

  for (let i = 0; i < merged.length - 1; i++) {
    const cur = merged[i];
    const next = merged[i + 1];
    if (cur.endMs >= next.startMs) {
      cur.endMs = Math.max(cur.startMs, next.startMs - 1);
    }
  }

  return merged.map((c, idx) => ({
    id: idx + 1,
    startMs: c.startMs,
    endMs: c.endMs,
    text: c.text,
  }));
}

/**
 * Serialize cues to a stable canonical string for SHA-256 cache hashing.
 */
export function serializeCuesForHash(videoId: string, cues: SubtitleCue[]): string {
  return `yt:${videoId}\n` + cues.map((c) => `${c.startMs}-${c.endMs}:${c.text}`).join("\n");
}
